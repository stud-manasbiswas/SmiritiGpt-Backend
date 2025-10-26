import { ChatGroq } from '@langchain/groq';
import { BufferMemory } from 'langchain/memory';
import { ConversationChain } from 'langchain/chains';
import { PromptTemplate } from '@langchain/core/prompts';
import { HumanMessage } from '@langchain/core/messages';
import redis from '../config/redis.js';

export class AIService {
  constructor() {
    this.model = new ChatGroq({
      modelName: 'llama-3.3-70b-versatile',
      temperature: 0.3,
      apiKey: process.env.GROQ_API_KEY,
      maxTokens: 500,
    });
  }

  async chat(conversationId, userId, userMessage, context = null) {
    try {
      const memoryKey = `memory:${userId}:${conversationId}`;
      const historyData = await redis.get(memoryKey);
      
      const memory = new BufferMemory({
        returnMessages: true,
        memoryKey: 'history'
      });

      if (historyData) {
        const history = JSON.parse(historyData);
        for (const msg of history) {
          if (msg.role === 'user') {
            await memory.chatHistory.addUserMessage(msg.content);
          } else {
            await memory.chatHistory.addAIChatMessage(msg.content);
          }
        }
      }

      const systemPrompt = `You are a helpful AI assistant. Follow these rules strictly:
1. Give CONCISE, DIRECT answers (2-4 sentences maximum)
2. No unnecessary explanations or verbose text
3. Get straight to the point
4. Use bullet points only when listing multiple items
5. If asked for code, provide minimal working examples
6. Avoid lengthy introductions or conclusions
7. Be conversational but brief`;

      let enhancedMessage = userMessage;
      if (context) {
        enhancedMessage = `Context from documents: ${context}\n\nUser's question: ${userMessage}\n\nProvide a brief, direct answer based on the context.`;
      }

      const promptTemplate = PromptTemplate.fromTemplate(
        `${systemPrompt}\n\n{history}\n\nHuman: {input}\nAI: `
      );

      const chain = new ConversationChain({
        llm: this.model,
        memory: memory,
        prompt: promptTemplate,
      });

      const response = await chain.call({ input: enhancedMessage });

      let cleanResponse = response.response.trim()
        .replace(/^(Sure|Of course|Absolutely|Certainly|Indeed)[,!]?\s*/i, '')
        .replace(/^(I'd be happy to|I can help|Let me explain|Here's what)[^\n]*:\s*/i, '')
        .replace(/\n\n+/g, '\n\n');

      await memory.chatHistory.addUserMessage(userMessage);
      await memory.chatHistory.addAIChatMessage(cleanResponse);
      
      const messages = await memory.chatHistory.getMessages();
      await redis.setex(
        memoryKey,
        3600 * 24 * 7,
        JSON.stringify(messages.map(m => ({ 
          role: m._getType(), 
          content: m.content 
        })))
      );

      return cleanResponse;
    } catch (error) {
      console.error('AI Service Error:', error);
      throw error;
    }
  }

  // FIXED: Generate conversation title based on first message
  async generateConversationTitle(firstMessage) {
    try {
      const prompt = `Generate a short, descriptive title (max 5 words) for a conversation that starts with: "${firstMessage}"

Rules:
- Only return the title, nothing else
- No quotes or punctuation at the end
- Make it concise and relevant
- Examples: "Python Tutorial", "Vacation Policy Questions", "Code Debug Help"

Title:`;

      console.log('🤖 Generating title with prompt:', prompt);

      // Use invoke with proper message format
      const response = await this.model.invoke([
        new HumanMessage(prompt)
      ]);

      console.log('📝 Raw title response:', response);

      // Extract content from response
      let title = response.content.trim()
        .replace(/^["']|["']$/g, '') // Remove quotes
        .replace(/\.$/, '') // Remove trailing period
        .replace(/^Title:\s*/i, ''); // Remove "Title:" prefix if present

      // Limit to 50 characters
      if (title.length > 50) {
        title = title.substring(0, 47) + '...';
      }

      // Fallback if title is empty or too short
      if (!title || title.length < 3) {
        console.log('⚠️ Generated title too short, using fallback');
        title = 'New Conversation';
      }

      console.log('✅ Final title:', title);

      return title;
    } catch (error) {
      console.error('Title Generation Error:', error);
      return 'New Conversation';
    }
  }

  async summarizeConversation(messages) {
    try {
      const conversationText = messages
        .map(m => `${m.role}: ${m.content}`)
        .join('\n');

      const summaryPrompt = `Summarize this conversation in 2-3 sentences. Be concise and capture only the main points:\n\n${conversationText}`;

      const response = await this.model.invoke([
        new HumanMessage(summaryPrompt)
      ]);

      return response.content.trim();
    } catch (error) {
      console.error('Summarization Error:', error);
      throw error;
    }
  }
}