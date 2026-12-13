import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { docs, parse } from '../../http/zod.js';
import { audit } from '../../lib/audit.js';
import { badRequest } from '../../lib/errors.js';
import { availableChannels, checkCode, maskPhone, normalizePhone, sendCode, verificationRequired } from './service.js';

const Send = z.object({ phone: z.string().max(30), channel: z.enum(['whatsapp', 'sms', 'simulado']).optional() });
const Check = z.object({ code: z.string().trim().min(4).max(12) });

export default async function verificationRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  const owner = { preHandler: requireRole('owner', 'admin') };

  app.get('/verification', docs({ tags: ['auth'], summary: 'Situação da confirmação do número (teste grátis)' }), async (req) => {
    const [t] = await db.select({ phoneVerifiedAt: schema.tenants.phoneVerifiedAt, plan: schema.tenants.plan, trialEndsAt: schema.tenants.trialEndsAt }).from(schema.tenants).where(eq(schema.tenants.id, req.auth.tenantId));
    const [u] = req.auth.userId ? await db.select({ phone: schema.users.phone }).from(schema.users).where(eq(schema.users.id, req.auth.userId)) : [];
    return {
      required: await verificationRequired(),
      verified: !!t?.phoneVerifiedAt,
      channels: await availableChannels(),
      // o número digitado no cadastro, para já vir preenchido (inteiro só para o próprio dono)
      phone: u?.phone ?? null,
      phoneMasked: u?.phone ? maskPhone(u.phone) : null,
      plan: t?.plan,
      trialEndsAt: t?.trialEndsAt ?? null,
    };
  });

  app.post(
    '/verification/send',
    { ...owner, config: { rateLimit: { max: env.AUTH_RATE_LIMIT, timeWindow: '10 minutes' } }, ...docs({ tags: ['auth'], summary: 'Enviar o código para o número (WhatsApp ou SMS)', body: Send }) },
    async (req) => {
      const b = parse(Send, req.body);
      const phone = normalizePhone(b.phone);
      if (!phone) throw badRequest('Confira o número: coloque o DDD e o número do celular, como (71) 98405-6597.');
      const channels = await availableChannels();
      const channel = b.channel ?? channels[0];
      if (!channel) throw badRequest('Nenhum jeito de enviar o código está configurado.');
      const [u] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, req.auth.userId!));
      const r = await sendCode({ tenantId: req.auth.tenantId, userId: req.auth.userId!, email: u!.email, phone, channel });
      await db.update(schema.users).set({ phone }).where(eq(schema.users.id, req.auth.userId!));
      return r;
    },
  );

  app.post(
    '/verification/check',
    { ...owner, config: { rateLimit: { max: env.AUTH_RATE_LIMIT * 2, timeWindow: '10 minutes' } }, ...docs({ tags: ['auth'], summary: 'Conferir o código recebido', body: Check }) },
    async (req) => {
      const b = parse(Check, req.body);
      const r = await checkCode({ tenantId: req.auth.tenantId, userId: req.auth.userId!, code: b.code });
      await audit(req.auth.tenantId, req.auth.userId, 'phone.verified', { trial: r.trial });
      return r;
    },
  );
}
