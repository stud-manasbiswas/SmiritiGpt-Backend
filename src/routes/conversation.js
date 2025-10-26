import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import { protect } from '../middleware/auth.js';
import Conversation from '../models/Conversation.js';
import Message from '../models/Message.js';
import { AIService } from '../services/aiService.js';

const router = express.Router();
const aiService = new AIService();

// Create new conversation
router.post('/', protect, async (req, res) => {
  try {
    const { title } = req.body;

    const conversation = await Conversation.create({
      userId: req.user._id,
      title: title || 'New Conversation'
    });

    res.status(201).json(conversation);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Get all user conversations
router.get('/', protect, async (req, res) => {
  try {
    const conversations = await Conversation.find({ userId: req.user._id })
      .sort({ updatedAt: -1 })
      .limit(50);

    res.json(conversations);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Get conversation messages
router.get('/:id/messages', protect, async (req, res) => {
  try {
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      userId: req.user._id
    });

    if (!conversation) {
      return res.status(404).json({ message: 'Conversation not found' });
    }

    const messages = await Message.find({ conversationId: req.params.id })
      .sort({ createdAt: 1 });

    res.json(messages);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Delete conversation
router.delete('/:id', protect, async (req, res) => {
  try {
    const conversation = await Conversation.findOneAndDelete({
      _id: req.params.id,
      userId: req.user._id
    });

    if (!conversation) {
      return res.status(404).json({ message: 'Conversation not found' });
    }

    await Message.deleteMany({ conversationId: req.params.id });

    res.json({ message: 'Conversation deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Share conversation
router.post('/:id/share', protect, async (req, res) => {
  try {
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      userId: req.user._id
    });

    if (!conversation) {
      return res.status(404).json({ message: 'Conversation not found' });
    }

    conversation.isShared = true;
    conversation.shareToken = uuidv4();
    await conversation.save();

    res.json({
      shareUrl: `${process.env.FRONTEND_URL}/shared/${conversation.shareToken}`
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Get shared conversation (public)
router.get('/shared/:token', async (req, res) => {
  try {
    const conversation = await Conversation.findOne({
      shareToken: req.params.token,
      isShared: true
    }).populate('userId', 'name');

    if (!conversation) {
      return res.status(404).json({ message: 'Shared conversation not found' });
    }

    const messages = await Message.find({ conversationId: conversation._id })
      .sort({ createdAt: 1 });

    res.json({ conversation, messages });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Summarize conversation
router.get('/:id/summarize', protect, async (req, res) => {
  try {
    const conversation = await Conversation.findOne({
      _id: req.params.id,
      userId: req.user._id
    });

    if (!conversation) {
      return res.status(404).json({ message: 'Conversation not found' });
    }

    const messages = await Message.find({ conversationId: req.params.id })
      .sort({ createdAt: 1 });

    const summary = await aiService.summarizeConversation(messages);

    res.json({ summary });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

export default router;