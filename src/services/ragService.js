import { HuggingFaceInferenceEmbeddings } from '@langchain/community/embeddings/hf';
import { RecursiveCharacterTextSplitter } from 'langchain/text_splitter';
import { MemoryVectorStore } from 'langchain/vectorstores/memory';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse-fork';

export class RAGService {
  constructor() {
    this.embeddings = new HuggingFaceInferenceEmbeddings({
      apiKey: process.env.HUGGINGFACE_API_KEY,
      model: 'sentence-transformers/all-MiniLM-L6-v2'
    });
    this.userStores = new Map();
  }

  async getOrCreateStore(userId) {
    if (!this.userStores.has(userId)) {
      const store = new MemoryVectorStore(this.embeddings);
      this.userStores.set(userId, store);
      console.log(`✅ Created vector store for user: ${userId}`);
    }
    return this.userStores.get(userId);
  }

  // Parse PDF using pdf-parse-fork directly (no temp files needed!)
  async parsePDF(buffer) {
    try {
      console.log('📄 Parsing PDF...');
      const data = await pdfParse(buffer);
      
      if (!data.text || data.text.trim().length === 0) {
        throw new Error('No text found in PDF. It might be a scanned document or image-based PDF.');
      }
      
      console.log(`✅ Extracted ${data.text.length} characters from PDF (${data.numpages} pages)`);
      return data.text;
    } catch (error) {
      console.error('PDF Parse Error:', error.message);
      throw new Error('Failed to parse PDF: ' + error.message);
    }
  }

  // Parse DOCX file
  async parseDOCX(buffer) {
    try {
      console.log('📄 Parsing DOCX...');
      const result = await mammoth.extractRawText({ buffer });
      
      if (!result.value || result.value.trim().length === 0) {
        throw new Error('No text found in DOCX');
      }
      
      console.log(`✅ Extracted ${result.value.length} characters from DOCX`);
      return result.value;
    } catch (error) {
      console.error('DOCX Parse Error:', error.message);
      throw new Error('Failed to parse DOCX: ' + error.message);
    }
  }

  async addDocument(userId, document, metadata = {}) {
    try {
      const store = await this.getOrCreateStore(userId);

      const splitter = new RecursiveCharacterTextSplitter({
        chunkSize: 1000,
        chunkOverlap: 200
      });

      const chunks = await splitter.splitText(document);
      console.log(`📄 Split document into ${chunks.length} chunks`);

      await store.addDocuments(
        chunks.map((chunk, i) => ({
          pageContent: chunk,
          metadata: { 
            ...metadata, 
            chunkIndex: i,
            timestamp: Date.now(),
            userId
          }
        }))
      );

      console.log(`✅ Added ${chunks.length} chunks to vector store`);

      return { success: true, chunksAdded: chunks.length };
    } catch (error) {
      console.error('Add Document Error:', error.message);
      throw error;
    }
  }

  async query(userId, question, nResults = 3) {
    try {
      const store = await this.getOrCreateStore(userId);
      const results = await store.similaritySearch(question, nResults);

      if (results.length === 0) {
        console.log('📭 No relevant documents found');
        return null;
      }

      console.log(`📚 Found ${results.length} relevant chunks`);

      return results
        .map(doc => doc.pageContent)
        .join('\n\n');
    } catch (error) {
      console.error('Query Error:', error.message);
      return null;
    }
  }

  clearUserStore(userId) {
    this.userStores.delete(userId);
    console.log(`🗑️ Cleared vector store for user: ${userId}`);
  }
}