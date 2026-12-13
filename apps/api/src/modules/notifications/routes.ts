import { and, count, eq, gt, isNull, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { db, schema } from '../../db/client.js';
import { authenticate } from '../../http/auth.js';
import { docs } from '../../http/zod.js';

/** Contadores das bolinhas vermelhas da barra lateral. */
export async function notificationCounts(tenantId: string) {
  const [[agenda], [conversas]] = await Promise.all([
    db
      .select({ n: count() })
      .from(schema.appointments)
      .where(and(eq(schema.appointments.tenantId, tenantId), isNull(schema.appointments.seenAt), ne(schema.appointments.status, 'cancelled'))),
    db
      .select({ n: count() })
      .from(schema.conversations)
      .where(and(eq(schema.conversations.tenantId, tenantId), gt(schema.conversations.unread, 0))),
  ]);
  return { agenda: agenda?.n ?? 0, conversas: conversas?.n ?? 0 };
}

export default async function notificationRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get(
    '/notifications',
    docs({ tags: ['atendimento'], summary: 'Contadores: agendamentos não vistos e conversas com mensagens novas' }),
    async (req) => notificationCounts(req.auth.tenantId),
  );
}
