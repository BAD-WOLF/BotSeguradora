import { Redis } from 'ioredis';
import { env } from '../config/env.js';

/** conexão compartilhada para cache/contadores */
export const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });

/** BullMQ exige conexões com maxRetriesPerRequest: null */
export const newRedis = () => new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
