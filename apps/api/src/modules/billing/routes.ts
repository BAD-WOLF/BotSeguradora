import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, invalidateTenantStatus, requireRole } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { hmacSign, safeEqual } from '../../lib/crypto.js';
import { webhookToken } from '../../lib/efi/settings.js';
import { AppError } from '../../lib/errors.js';
import { forgetPlan, getUsage, PLANS, type PlanId } from './plans.js';
import { methods, missingFields, ProfileInput, provider, readProfile, saveProfile } from './profile.js';
import * as billing from './service.js';

/**
 * Cobrança da assinatura (Efí Bank: Pix com vencimento ou boleto com Pix; ou manual).
 * Os avisos da Efí chegam em /api/billing/webhooks/efi/<token>/pix (Pix) e .../charges (boleto).
 */
export default async function billingRoutes(app: FastifyInstance) {
  // a Efí manda a notificação do boleto como formulário (notification=<token>)
  if (!app.hasContentTypeParser('application/x-www-form-urlencoded')) {
    app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(String(body))));
    });
  }

  app.get('/billing/plans', docs({ tags: ['billing'], summary: 'Planos disponíveis', security: false }), async () => Object.entries(PLANS).map(([id, p]) => ({ id, ...p })));

  app.get('/billing/usage', { preHandler: authenticate, ...docs({ tags: ['billing'], summary: 'Uso atual vs limites do plano' }) }, async (req) => getUsage(req.auth.tenantId));

  const owner = { preHandler: [authenticate, requireRole('owner', 'admin')] };

  // ---------- dados de quem paga ----------
  app.get('/billing/profile', { ...owner, ...docs({ tags: ['billing'], summary: 'Dados de cobrança (quem paga)' }) }, async (req) => {
    const p = await readProfile(req.auth.tenantId);
    return { profile: p, missing: await missingFields(p), methods: await methods(), provider: await provider() };
  });

  app.put('/billing/profile', { ...owner, ...docs({ tags: ['billing'], summary: 'Salvar dados de cobrança', body: ProfileInput }) }, async (req) => {
    const p = await saveProfile(req.auth.tenantId, parse(ProfileInput, req.body));
    const missing = await missingFields(p);
    if (missing.includes('phone')) throw new AppError(400, 'Para pagar com boleto, informe o telefone com DDD. Ex.: (11) 98888-7777.', 'phone_required');
    return { profile: p, missing, methods: await methods() };
  });

  // ---------- assinatura ----------
  app.get('/billing/subscription', { preHandler: authenticate, ...docs({ tags: ['billing'], summary: 'Assinatura atual e fatura em aberto' }) }, async (req) => {
    const [t] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, req.auth.tenantId));
    const recent = await db
      .select()
      .from(schema.invoices)
      .where(eq(schema.invoices.tenantId, req.auth.tenantId))
      .orderBy(desc(schema.invoices.createdAt))
      .limit(5);
    const openInvoice = recent.find((i) => i.status === 'open') ?? null;
    return {
      plan: t!.plan,
      status: t!.status,
      interval: t!.billingInterval,
      currentPeriodEnd: t!.currentPeriodEnd,
      pendingPlan: t!.pendingPlan,
      pendingInterval: t!.pendingInterval,
      cancelAtPeriodEnd: t!.cancelAtPeriodEnd,
      pastDueSince: t!.pastDueSince,
      trialEndsAt: t!.trialEndsAt,
      provider: await provider(),
      methods: await methods(),
      openInvoiceId: openInvoice?.id ?? null,
    };
  });

  const Checkout = z.object({
    plan: z.enum(['starter', 'pro', 'business', 'enterprise']),
    cycle: z.enum(['monthly', 'yearly']).default('monthly'),
  });

  app.post('/billing/checkout', { ...owner, ...docs({ tags: ['billing'], summary: 'Contratar ou mudar de plano: emite a fatura (Pix/boleto) ou agenda a troca', body: Checkout }) }, async (req) => {
    const b = parse(Checkout, req.body);
    if (b.plan === 'enterprise') return { action: 'contact', message: 'O plano Rede é montado sob medida: fale com a gente.', invoice: null };
    const r = await billing.subscribe(req.auth.tenantId, b.plan, b.cycle);
    return { ...r, invoice: r.invoice ? await billing.invoiceView(r.invoice) : null };
  });

  app.post('/billing/cancel', { ...owner, ...docs({ tags: ['billing'], summary: 'Cancelar no fim do período' }) }, async (req) => {
    await billing.cancelAtPeriodEnd(req.auth.tenantId, true);
    return { ok: true };
  });
  app.post('/billing/resume', { ...owner, ...docs({ tags: ['billing'], summary: 'Desistir do cancelamento' }) }, async (req) => {
    await billing.cancelAtPeriodEnd(req.auth.tenantId, false);
    return { ok: true };
  });

  // ---------- faturas ----------
  app.get('/billing/invoices', { preHandler: authenticate, ...docs({ tags: ['billing'], summary: 'Faturas da empresa' }) }, async (req) => {
    const rows = await db.select().from(schema.invoices).where(eq(schema.invoices.tenantId, req.auth.tenantId)).orderBy(desc(schema.invoices.createdAt)).limit(100);
    return rows.map((i) => ({
      id: i.id,
      number: i.number,
      description: billing.describe(i),
      amountCents: i.amountCents,
      status: i.status,
      dueDate: i.dueDate,
      paidAt: i.paidAt,
      overdue: i.status === 'open' && i.dueDate < new Date().toISOString().slice(0, 10),
    }));
  });

  const load = async (id: string, tenantId: string) => {
    const inv = await billing.getInvoice(id, tenantId);
    if (!inv) throw new AppError(404, 'Fatura não encontrada');
    return inv;
  };

  app.get('/billing/invoices/:id', { preHandler: authenticate, ...docs({ tags: ['billing'], summary: 'Fatura com Pix/boleto para pagar', params: IdParams }) }, async (req) =>
    billing.invoiceView(await load(parse(IdParams, req.params).id, req.auth.tenantId)),
  );

  // a tela de pagamento pergunta a cada poucos segundos; na Efí no máximo a cada 20 s
  app.post('/billing/invoices/:id/check', { preHandler: authenticate, config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, ...docs({ tags: ['billing'], summary: 'Conferir o pagamento na Efí', params: IdParams }) }, async (req) =>
    billing.invoiceView(await billing.checkFromScreen(await load(parse(IdParams, req.params).id, req.auth.tenantId))),
  );

  app.post('/billing/invoices/:id/reissue', { ...owner, ...docs({ tags: ['billing'], summary: 'Gerar nova cobrança (boleto vencido, trocar Pix/boleto)', params: IdParams }) }, async (req) =>
    billing.invoiceView(await billing.reissue(await load(parse(IdParams, req.params).id, req.auth.tenantId))),
  );

  app.post('/billing/invoices/:id/simulate', { ...owner, ...docs({ tags: ['billing'], summary: 'Simular pagamento (testes / homologação da Efí)', params: IdParams }) }, async (req) => {
    const inv = await load(parse(IdParams, req.params).id, req.auth.tenantId);
    await billing.simulatePayment(inv, req.auth.userId ?? null);
    return billing.invoiceView((await billing.getInvoice(inv.id))!);
  });

  // ---------- avisos da Efí (sem login: o token secreto da URL autentica; a cobrança é sempre relida) ----------
  const checkToken = async (token: string) => {
    if (!safeEqual(token, await webhookToken())) throw new AppError(404, 'Não encontrado');
  };
  const TokenParams = z.object({ token: z.string().min(10).max(200) });

  // a Efí testa o endereço ao registrar e manda os Pix pagos aqui
  app.post('/billing/webhooks/efi/:token/pix', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } }, ...docs({ tags: ['billing'], summary: 'Aviso de Pix da Efí', security: false }) }, async (req) => {
    await checkToken(parse(TokenParams, req.params).token);
    const n = await billing.handlePixWebhook(req.body);
    return { ok: true, invoices: n };
  });
  app.post('/billing/webhooks/efi/:token', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } }, ...docs({ tags: ['billing'], summary: 'Teste do endereço pela Efí', security: false }) }, async (req) => {
    await checkToken(parse(TokenParams, req.params).token);
    return { ok: true };
  });
  app.post('/billing/webhooks/efi/:token/charges', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } }, ...docs({ tags: ['billing'], summary: 'Notificação de boleto da Efí', security: false }) }, async (req) => {
    await checkToken(parse(TokenParams, req.params).token);
    const tokenValue = String((req.body as Record<string, unknown> | null)?.notification ?? '');
    if (!tokenValue) throw new AppError(400, 'notification ausente');
    const n = await billing.handleChargeNotification(tokenValue);
    return { ok: true, invoices: n };
  });

  // ---------- integração genérica (outros provedores, via adaptador assinado com HMAC) ----------
  const Event = z.object({
    tenantId: z.string().uuid(),
    plan: z.enum(Object.keys(PLANS) as [PlanId, ...PlanId[]]).optional(),
    status: z.enum(['active', 'past_due', 'suspended', 'cancelled']).optional(),
    customerId: z.string().optional(),
  });
  app.post('/billing/webhook', { ...docs({ tags: ['billing'], summary: 'Webhook genérico de outro provedor (HMAC)', body: Event, security: false }) }, async (req) => {
    const secret = process.env.BILLING_WEBHOOK_SECRET;
    if (!secret) throw new AppError(501, 'BILLING_WEBHOOK_SECRET não configurado');
    const sig = String(req.headers['x-signature'] ?? '');
    if (!safeEqual(sig, hmacSign(secret, JSON.stringify(req.body)))) throw new AppError(401, 'assinatura inválida');
    const ev = parse(Event, req.body);
    await db
      .update(schema.tenants)
      .set({ ...(ev.plan ? { plan: ev.plan, trialEndsAt: null } : {}), ...(ev.status ? { status: ev.status } : {}), ...(ev.customerId ? { billingCustomerId: ev.customerId } : {}) })
      .where(eq(schema.tenants.id, ev.tenantId));
    forgetPlan(ev.tenantId);
    await invalidateTenantStatus(ev.tenantId);
    return { ok: true };
  });
}
