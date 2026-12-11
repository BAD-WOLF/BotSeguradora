import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../db/client.js';
import { logger } from '../../lib/logger.js';
import { webhookQueue, type WebhookJob } from '../../lib/queues.js';

export const WEBHOOK_EVENTS = [
  'message.received',
  'appointment.created',
  'appointment.updated',
  'appointment.cancelled',
  'submission.created',
  'handoff.requested',
  'instance.status',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

/** Enfileira a entrega para todos os webhooks ativos do tenant inscritos no evento. */
export async function emitWebhook(tenantId: string, event: WebhookEvent, payload: unknown) {
  try {
    const hooks = await db.select().from(schema.webhooks).where(and(eq(schema.webhooks.tenantId, tenantId), eq(schema.webhooks.active, true)));
    for (const h of hooks) {
      if (h.events.length && !h.events.includes(event)) continue;
      const job: WebhookJob = { webhookId: h.id, event, payload, deliveryId: randomUUID() };
      await webhookQueue.add(event, job, { attempts: 8, backoff: { type: 'exponential', delay: 10_000 }, removeOnComplete: 1000, removeOnFail: 5000 });
    }
  } catch (err) {
    logger.error({ err, tenantId, event }, 'falha ao enfileirar webhook');
  }
}
