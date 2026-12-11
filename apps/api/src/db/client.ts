import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '../config/env.js';
import * as schema from './schema.js';

export const sqlClient = postgres(env.DATABASE_URL, { max: env.DATABASE_POOL, onnotice: () => {} });
export const db = drizzle(sqlClient, { schema });
export type DB = typeof db;
export { schema };
