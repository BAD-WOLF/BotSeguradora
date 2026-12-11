import { and, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { assertFeature } from '../billing/plans.js';

export default async function apiKeyRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requireRole('owner', 'admin'));

  app.get('/api-keys', docs({ tags: ['api-keys'], summary: 'Chaves de API' }), async (req) =>
    db
      .select({ id: schema.apiKeys.id, name: schema.apiKeys.name, prefix: schema.apiKeys.prefix, lastUsedAt: schema.apiKeys.lastUsedAt, revokedAt: schema.apiKeys.revokedAt, createdAt: schema.apiKeys.createdAt })
      .from(schema.apiKeys)
      .where(eq(schema.apiKeys.tenantId, req.auth.tenantId)),
  );

  const Create = z.object({ name: z.string().min(1).max(60) });
  app.post('/api-keys', docs({ tags: ['api-keys'], summary: 'Criar chave (exibida uma única vez)', body: Create }), async (req, reply) => {
    await assertFeature(req.auth.tenantId, 'apiAccess');
    const b = parse(Create, req.body);
    const key = `ab_live_${randomToken(32)}`;
    const [k] = await db
      .insert(schema.apiKeys)
      .values({ tenantId: req.auth.tenantId, name: b.name, prefix: key.slice(0, 12), keyHash: sha256(key) })
      .returning({ id: schema.apiKeys.id, name: schema.apiKeys.name, prefix: schema.apiKeys.prefix });
    reply.code(201);
    return { ...k, key };
  });

  app.delete('/api-keys/:id', docs({ tags: ['api-keys'], summary: 'Revogar chave', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    await db.update(schema.apiKeys).set({ revokedAt: new Date() }).where(and(eq(schema.apiKeys.id, id), eq(schema.apiKeys.tenantId, req.auth.tenantId)));
    return { ok: true };
  });
}
