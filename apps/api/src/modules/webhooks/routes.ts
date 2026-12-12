import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { randomToken } from '../../lib/crypto.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { assertPublicUrl } from '../../lib/ssrf.js';
import { assertFeature } from '../billing/plans.js';
import { emitWebhook, WEBHOOK_EVENTS } from './dispatch.js';

const Body = z.object({
  url: z.string().url(),
  events: z.array(z.enum(WEBHOOK_EVENTS)).default([]),
  active: z.boolean().default(true),
});

export default async function webhookRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requireRole('owner', 'admin'));

  app.get('/webhooks/events', docs({ tags: ['webhooks'], summary: 'Eventos disponíveis' }), async () => WEBHOOK_EVENTS);

  app.get('/webhooks', docs({ tags: ['webhooks'], summary: 'Listar webhooks' }), async (req) =>
    db.select().from(schema.webhooks).where(eq(schema.webhooks.tenantId, req.auth.tenantId)),
  );

  app.post('/webhooks', docs({ tags: ['webhooks'], summary: 'Criar webhook (assinado com HMAC-SHA256 no header X-Sempraberto-Signature)', body: Body }), async (req, reply) => {
    await assertFeature(req.auth.tenantId, 'webhooks');
    const b = parse(Body, req.body);
    await assertPublicUrl(b.url).catch((e: Error) => {
      throw badRequest(e.message);
    });
    const [w] = await db.insert(schema.webhooks).values({ tenantId: req.auth.tenantId, url: b.url, events: b.events, active: b.active, secret: randomToken(24) }).returning();
    reply.code(201);
    return w;
  });

  app.patch('/webhooks/:id', docs({ tags: ['webhooks'], summary: 'Editar webhook', params: IdParams, body: Body.partial() }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(Body.partial(), req.body);
    if (b.url) await assertPublicUrl(b.url).catch((e: Error) => { throw badRequest(e.message); });
    const [w] = await db.update(schema.webhooks).set(b).where(and(eq(schema.webhooks.id, id), eq(schema.webhooks.tenantId, req.auth.tenantId))).returning();
    if (!w) throw notFound('Webhook');
    return w;
  });

  app.delete('/webhooks/:id', docs({ tags: ['webhooks'], summary: 'Remover webhook', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    await db.delete(schema.webhooks).where(and(eq(schema.webhooks.id, id), eq(schema.webhooks.tenantId, req.auth.tenantId)));
    return { ok: true };
  });

  app.post('/webhooks/test', docs({ tags: ['webhooks'], summary: 'Dispara um evento de teste' }), async (req) => {
    await emitWebhook(req.auth.tenantId, 'instance.status', { test: true, at: new Date().toISOString() });
    return { ok: true };
  });
}
