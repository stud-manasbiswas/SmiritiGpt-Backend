import Redis from 'ioredis';
import dotenv from 'dotenv';

dotenv.config();

const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: 3,
  enableReadyCheck: true,
  enableOfflineQueue: true,
  connectTimeout: 10000,
  retryStrategy(times) {
    if (times > 3) {
      console.log('❌ Redis connection failed after 3 attempts');
      return null;
    }
    const delay = Math.min(times * 200, 2000);
    return delay;
  },
  reconnectOnError(err) {
    const targetErrors = ['READONLY', 'ECONNRESET'];
    if (targetErrors.some(targetError => err.message.includes(targetError))) {
      return true;
    }
    return false;
  }
});

redis.on('connect', () => {
  console.log('✅ Redis Connected');
});

redis.on('error', (err) => {
  if (err.code === 'ECONNRESET' || err.code === 'ENOTFOUND') {
    console.error('❌ Redis Error:', err.message);
  }
});

redis.on('ready', () => {
  console.log('✅ Redis Ready');
});

export default redis;