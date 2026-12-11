import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { emailTransport } from '../../config/env.js';
import { OUTBOX_KEY } from '../../lib/mailer.js';
import { redis } from '../../lib/redis.js';

/**
 * Caixa de saída de desenvolvimento/testes automáticos. Só existe quando EMAIL_TRANSPORT=outbox
 * (nunca em produção de verdade): é como os testes pegam o link de confirmação sem enviar e-mail.
 */
export default async function devOutboxRoutes(app: FastifyInstance) {
  if (emailTransport !== 'outbox') return;
  app.get('/dev/outbox', { schema: { hide: true } }, async (req) => {
    const { to } = z.object({ to: z.string().optional() }).parse(req.query);
    const items = (await redis.lrange(OUTBOX_KEY, 0, 199)).map((x) => JSON.parse(x) as { to: string; subject: string; text: string; html: string; at: string });
    return to ? items.filter((m) => m.to.toLowerCase() === to.toLowerCase()) : items;
  });
}
