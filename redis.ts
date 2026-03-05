import Redis from 'ioredis';
import * as dotenv from 'dotenv';
dotenv.config();

// Default to localhost if url isn't provided
export const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');

redis.on('error', (err) => {
    console.error('Redis error', err);
});

export const STREAM_NAME = 'helius-stream';
export const CONSUMER_GROUP = 'parser-group';
