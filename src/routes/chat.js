import express from 'express';
import multer from 'multer';
import { protect } from '../middleware/auth.js';
import { AIService } from '../services/aiService.js';
import { RAGService } from '../services/ragService.js';
import { CodeExecutionService } from '../services/codeExecutionService.js';
import Conversation from '../models/Conversation.js';
import Message from '../models/Message.js';

const router = express.Router();
const aiService = new AIService();
const ragService = new RAGService();
const codeService = new CodeExecutionService();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, DOCX, and TXT allowed.'));
    }
  }
});

// Send message
router.post('/message', protect, async (req, res) => {
  try {
    const { conversationId, message, useRAG } = req.body;

    const conversation = await Conversation.findOne({
      _id: conversationId,
      userId: req.user._id
    });

    if (!conversation) {
      return res.status(404).json({ message: 'Conversation not found' });
    }

    // Check if this is the first message and generate title
    const messageCount = await Message.countDocuments({ conversationId });
    let titleGenerated = false;
    
    if (messageCount === 0 && conversation.title === 'New Conversation') {
      console.log('📝 Generating title for first message...');
      const title = await aiService.generateConversationTitle(message);
      conversation.title = title;
      titleGenerated = true;
      console.log(`✨ Generated title: "${title}"`);
    }

    // Save user message
    await Message.create({
      conversationId,
      role: 'user',
      content: message
    });

    // Get RAG context if enabled
    let context = null;
    if (useRAG) {
      console.log('🔍 RAG enabled - searching documents...');
      context = await ragService.query(req.user._id.toString(), message);
      console.log('📄 Context found:', context ? 'Yes' : 'No');
    }

    // Get AI response
    const aiResponse = await aiService.chat(
      conversationId,
      req.user._id.toString(),
      message,
      context
    );

    // Save AI response
    const assistantMessage = await Message.create({
      conversationId,
      role: 'assistant',
      content: aiResponse,
      metadata: {
        usedRAG: !!context,
        contextLength: context ? context.length : 0
      }
    });

    conversation.updatedAt = new Date();
    await conversation.save();

    res.json({
      message: assistantMessage,
      ragUsed: !!context,
      conversationTitle: conversation.title,
      titleGenerated // Tell frontend that title was updated
    });
  } catch (error) {
    console.error('Chat Error:', error);
    res.status(500).json({ message: error.message });
  }
});

// Upload document (text)
router.post('/upload-document', protect, async (req, res) => {
  try {
    const { document, title } = req.body;

    if (!document || document.trim().length === 0) {
      return res.status(400).json({ message: 'Document content is required' });
    }

    console.log('📤 Uploading text document:', title);

    const result = await ragService.addDocument(
      req.user._id.toString(),
      document,
      { title: title || 'Uploaded Document', uploadedAt: new Date(), type: 'text' }
    );

    console.log('✅ Document uploaded:', result);

    res.json({
      ...result,
      message: `Document "${title || 'Uploaded Document'}" uploaded successfully with ${result.chunksAdded} chunks`
    });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ message: error.message });
  }
});

// Upload file (PDF/DOCX)
router.post('/upload-file', protect, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const { originalname, mimetype, buffer } = req.file;
    console.log(`📤 Uploading file: ${originalname} (${mimetype})`);

    let documentText = '';

    if (mimetype === 'application/pdf') {
      documentText = await ragService.parsePDF(buffer);
    } else if (mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      documentText = await ragService.parseDOCX(buffer);
    } else if (mimetype === 'text/plain') {
      documentText = buffer.toString('utf-8');
    } else {
      return res.status(400).json({ message: 'Unsupported file type' });
    }

    if (!documentText || documentText.trim().length === 0) {
      return res.status(400).json({ message: 'Could not extract text from file' });
    }

    console.log(`📄 Extracted ${documentText.length} characters from file`);

    const result = await ragService.addDocument(
      req.user._id.toString(),
      documentText,
      { 
        title: originalname, 
        uploadedAt: new Date(),
        type: mimetype,
        size: buffer.length
      }
    );

    console.log('✅ File processed and uploaded:', result);

    res.json({
      ...result,
      message: `File "${originalname}" uploaded successfully with ${result.chunksAdded} chunks`,
      filename: originalname,
      size: buffer.length,
      textLength: documentText.length
    });
  } catch (error) {
    console.error('File upload error:', error);
    res.status(500).json({ message: error.message });
  }
});

// Execute code
router.post('/execute-code', protect, async (req, res) => {
  try {
    const { code, language } = req.body;

    if (!code || !language) {
      return res.status(400).json({ message: 'Code and language are required' });
    }

    console.log(`🔧 Executing ${language} code...`);
    console.log('Code:', code);

    const result = await codeService.execute(code, language);

    console.log(`✅ Code execution result:`, result);

    res.json(result);
  } catch (error) {
    console.error('Code execution error:', error);
    res.status(500).json({ 
      success: false,
      error: error.message,
      language: req.body.language
    });
  }
});

export default router;