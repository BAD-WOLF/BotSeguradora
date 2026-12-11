import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, invalidateTenantStatus } from '../../http/auth.js';
import { docs, parse } from '../../http/zod.js';
import { hmacSign, safeEqual } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import { PLANS, getUsage, type PlanId } from './plans.js';

/**
 * Cobrança: o núcleo é agnóstico ao gateway de pagamento.
 * Conecte Asaas / Mercado Pago / Stripe / Iugu apontando o webhook deles para
 * POST /api/billing/webhook e traduzindo o evento para { tenantId, plan, status }.
 * Abaixo um formato genérico assinado com HMAC (header X-Signature) que você
 * pode usar com um pequeno adaptador (ex.: função serverless) na frente do provedor.
 */
export default async function billingRoutes(app: FastifyInstance) {
  app.get('/billing/plans', docs({ tags: ['billing'], summary: 'Planos disponíveis', security: false }), async () =>
    Object.entries(PLANS).map(([id, p]) => ({ id, ...p })),
  );

  app.get('/billing/usage', { preHandler: authenticate, ...docs({ tags: ['billing'], summary: 'Uso atual vs limites do plano' }) }, async (req) =>
    getUsage(req.auth.tenantId),
  );

  const Event = z.object({
    tenantId: z.string().uuid(),
    plan: z.enum(Object.keys(PLANS) as [PlanId, ...PlanId[]]).optional(),
    status: z.enum(['active', 'past_due', 'suspended', 'cancelled']).optional(),
    customerId: z.string().optional(),
  });

  app.post('/billing/webhook', { ...docs({ tags: ['billing'], summary: 'Webhook do provedor de pagamento', body: Event, security: false }) }, async (req) => {
    const secret = process.env.BILLING_WEBHOOK_SECRET;
    if (!secret) throw new AppError(501, 'BILLING_WEBHOOK_SECRET não configurado');
    const sig = String(req.headers['x-signature'] ?? '');
    const expected = hmacSign(secret, JSON.stringify(req.body));
    if (!safeEqual(sig, expected)) throw new AppError(401, 'assinatura inválida');
    const ev = parse(Event, req.body);
    await db
      .update(schema.tenants)
      .set({
        ...(ev.plan ? { plan: ev.plan, trialEndsAt: null } : {}),
        ...(ev.status ? { status: ev.status } : {}),
        ...(ev.customerId ? { billingCustomerId: ev.customerId } : {}),
      })
      .where(eq(schema.tenants.id, ev.tenantId));
    await invalidateTenantStatus(ev.tenantId);
    return { ok: true };
  });
}
