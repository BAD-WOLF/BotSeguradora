import { db, schema } from '../db/client.js';
import { logger } from './logger.js';

export async function audit(tenantId: string | null, userId: string | null | undefined, action: string, meta?: unknown) {
  try {
    await db.insert(schema.auditLogs).values({ tenantId, userId: userId ?? null, action, meta: meta ?? null });
  } catch (e) {
    logger.warn({ err: e }, 'falha ao gravar auditoria');
  }
}
