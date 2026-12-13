import { count, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, invalidateTenantStatus, requireSuperAdmin } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { audit } from '../../lib/audit.js';
import { forgetPlan, getUsage, PLANS, type PlanId } from '../billing/plans.js';
import * as billing from '../billing/service.js';
import { googleCredentials, googleRedirectUri } from '../google/google.js';
import { provider } from '../billing/profile.js';
import { lastCheck, runCheck } from '../../lib/efi/check.js';
import { EfiError } from '../../lib/efi/errors.js';
import { certificateInfo, credential, ENVIRONMENTS, environment, normalizeEnv, readCertificate, storeCredential, webhookUrl, type EfiEnvironment } from '../../lib/efi/settings.js';
import { getSetting, putSetting } from '../../lib/platform-settings.js';
import { AppError } from '../../lib/errors.js';
import { env } from '../../config/env.js';
import { sendWaCommand } from '../../lib/queues.js';
import { availableChannels, KEYS as verifyKeys, normalizePhone, sendSms, simulatedAllowed, verificationRequired } from '../verification/service.js';

/** Painel do dono do SaaS (você): gerencia todas as empresas clientes. */
export default async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requireSuperAdmin);

  app.get('/admin/tenants', docs({ tags: ['admin'], summary: 'Todas as empresas' }), async () => {
    const rows = await db.select().from(schema.tenants).orderBy(desc(schema.tenants.createdAt));
    const inst = await db.select({ tenantId: schema.waInstances.tenantId, n: count() }).from(schema.waInstances).groupBy(schema.waInstances.tenantId);
    const map = new Map(inst.map((i) => [i.tenantId, i.n]));
    return rows.map((t) => ({ ...t, instances: map.get(t.id) ?? 0 }));
  });

  app.get('/admin/tenants/:id/usage', docs({ tags: ['admin'], summary: 'Uso da empresa', params: IdParams }), async (req) => getUsage(parse(IdParams, req.params).id));

  const Patch = z.object({
    plan: z.enum(Object.keys(PLANS) as [PlanId, ...PlanId[]]).optional(),
    status: z.enum(['active', 'past_due', 'suspended', 'cancelled']).optional(),
    trialEndsAt: z.string().datetime({ offset: true }).nullable().optional(),
  });
  app.patch('/admin/tenants/:id', docs({ tags: ['admin'], summary: 'Alterar plano/status', params: IdParams, body: Patch }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(Patch, req.body);
    const [t] = await db
      .update(schema.tenants)
      .set({ ...(b.plan ? { plan: b.plan } : {}), ...(b.status ? { status: b.status } : {}), ...(b.trialEndsAt !== undefined ? { trialEndsAt: b.trialEndsAt ? new Date(b.trialEndsAt) : null } : {}) })
      .where(eq(schema.tenants.id, id))
      .returning();
    await invalidateTenantStatus(id);
    forgetPlan(id);
    await audit(id, req.auth.userId, 'admin.tenant.update', b);
    return t;
  });

  // ---------- cobrança: Efí Bank ----------
  const envState = async (e: EfiEnvironment) => {
    const id = await credential('client_id', e);
    return {
      clientId: id ? `${id.slice(0, 12)}…${id.slice(-4)}` : null,
      hasClientSecret: !!(await credential('client_secret', e)),
      pixKey: await credential('pix_key', e),
      certificate: await certificateInfo(e),
      lastCheck: await lastCheck(e),
      fromEnvVars: normalizeEnv(env.EFI_ENVIRONMENT) === e && !!env.EFI_CLIENT_ID,
    };
  };

  app.get('/admin/billing', docs({ tags: ['admin'], summary: 'Configuração da cobrança (Efí)' }), async () => ({
    provider: await provider(),
    manualInstructions: await billing.manualInstructions(),
    environment: await environment(),
    environments: { production: await envState('production'), sandbox: await envState('sandbox') },
    webhookUrl: (await webhookUrl()).replace(/\/[^/]+$/, '/•••'),
    lastWebhookAt: await getSetting('efi.last_webhook_at'),
    lastCycleAt: await getSetting('billing.last_cycle_at'),
    allowSimulated: env.BILLING_ALLOW_SIMULATED_PAYMENTS === 'true',
  }));

  const BillingPatch = z.object({
    provider: z.enum(['efi', 'manual']).optional(),
    manualInstructions: z.string().max(2000).optional(),
    environment: z.enum(['production', 'sandbox']).optional(),
    credentials: z
      .object({
        environment: z.enum(['production', 'sandbox']),
        clientId: z.string().trim().max(200).optional(),
        /** vazio = mantém o atual */
        clientSecret: z.string().trim().max(300).optional(),
        pixKey: z.string().trim().max(120).optional(),
      })
      .optional(),
  });
  app.put('/admin/billing', docs({ tags: ['admin'], summary: 'Salvar configuração da cobrança', body: BillingPatch }), async (req) => {
    const b = parse(BillingPatch, req.body);
    if (b.provider) await putSetting('billing.provider', b.provider);
    if (b.manualInstructions !== undefined) await putSetting('billing.manual_instructions', b.manualInstructions);
    if (b.environment) await putSetting('efi.environment', b.environment);
    if (b.credentials) {
      const c = b.credentials;
      if (c.clientId !== undefined) await storeCredential(c.environment, 'client_id', c.clientId || null);
      if (c.clientSecret) await storeCredential(c.environment, 'client_secret', c.clientSecret);
      if (c.pixKey !== undefined) await storeCredential(c.environment, 'pix_key', c.pixKey || null);
    }
    await audit(null, req.auth.userId, 'admin.billing.update', { provider: b.provider, environment: b.environment, credentials: b.credentials ? { environment: b.credentials.environment, fields: Object.keys(b.credentials).filter((k) => k !== 'environment') } : undefined });
    return { ok: true };
  });

  const Cert = z.object({ environment: z.enum(['production', 'sandbox']), fileBase64: z.string().min(10).max(200_000), password: z.string().max(200).optional().default('') });
  app.post('/admin/billing/certificate', docs({ tags: ['admin'], summary: 'Enviar o certificado (.p12 ou .pem) da aplicação da Efí', body: Cert }), async (req) => {
    const b = parse(Cert, req.body);
    try {
      const [cert, key] = await readCertificate(Buffer.from(b.fileBase64, 'base64'), b.password);
      await storeCredential(b.environment, 'certificate', cert);
      await storeCredential(b.environment, 'private_key', key);
    } catch (e) {
      if (e instanceof EfiError) throw new AppError(400, e.message, 'invalid_certificate');
      throw e;
    }
    await audit(null, req.auth.userId, 'admin.billing.certificate', { environment: b.environment });
    return { certificate: await certificateInfo(b.environment) };
  });

  app.delete('/admin/billing/certificate/:env', docs({ tags: ['admin'], summary: 'Remover o certificado de um ambiente' }), async (req) => {
    const e = normalizeEnv((req.params as { env?: string }).env);
    await storeCredential(e, 'certificate', null);
    await storeCredential(e, 'private_key', null);
    return { ok: true };
  });

  app.post('/admin/billing/test', docs({ tags: ['admin'], summary: 'Testar a conexão com a Efí e registrar os avisos de Pix' }), async () => runCheck());

  app.post('/admin/billing/cycle', docs({ tags: ['admin'], summary: 'Rodar agora o ciclo de cobrança (renovar, atrasos, conferir)' }), async () => billing.runCycle());

  app.get('/admin/invoices', docs({ tags: ['admin'], summary: 'Faturas de todas as empresas' }), async () => {
    const rows = await db
      .select({ i: schema.invoices, tenantName: schema.tenants.name })
      .from(schema.invoices)
      .innerJoin(schema.tenants, eq(schema.tenants.id, schema.invoices.tenantId))
      .orderBy(desc(schema.invoices.createdAt))
      .limit(300);
    return rows.map(({ i, tenantName }) => ({
      id: i.id, number: i.number, tenantId: i.tenantId, tenantName, description: billing.describe(i), amountCents: i.amountCents,
      status: i.status, providerStatus: i.providerStatus, provider: i.provider, dueDate: i.dueDate, paidAt: i.paidAt, paymentMethod: i.paymentMethod,
      issueError: ((i.metadata ?? {}) as Record<string, unknown>).issue_error ?? null,
    }));
  });

  const InvAction = z.object({ id: z.string().uuid(), action: z.enum(['mark-paid', 'cancel', 'reissue', 'sync']) });
  app.post('/admin/invoices/:id/:action', docs({ tags: ['admin'], summary: 'Ação numa fatura: marcar paga, cancelar, nova cobrança, conferir' }), async (req) => {
    const { id, action } = parse(InvAction, req.params);
    const inv = await billing.getInvoice(id);
    if (!inv) throw new AppError(404, 'Fatura não encontrada');
    if (action === 'mark-paid') await billing.markPaid(inv, inv.amountCents, 'MANUAL', new Date(), req.auth.userId ?? null);
    if (action === 'cancel') await billing.cancelInvoice(inv, req.auth.userId ?? null);
    if (action === 'reissue') await billing.reissue(inv);
    if (action === 'sync') await billing.sync(inv);
    return billing.invoiceView((await billing.getInvoice(id))!);
  });

  // ---------- Google Agenda (cliente OAuth da plataforma) ----------
  app.get('/admin/google', docs({ tags: ['admin'], summary: 'Cliente OAuth do Google Agenda' }), async () => {
    const c = await googleCredentials();
    return {
      configured: !!c,
      source: c?.source ?? null,
      clientId: c ? `${c.clientId.slice(0, 16)}…${c.clientId.slice(-28)}` : null,
      redirectUri: googleRedirectUri(),
    };
  });
  const GoogleBody = z.object({ clientId: z.string().trim().min(10).max(300), clientSecret: z.string().trim().min(6).max(300) });
  app.put('/admin/google', docs({ tags: ['admin'], summary: 'Salvar o cliente OAuth do Google Agenda (vale na hora)', body: GoogleBody }), async (req) => {
    const b = parse(GoogleBody, req.body);
    if (!b.clientId.endsWith('.apps.googleusercontent.com')) throw new AppError(400, 'O ID do cliente termina em .apps.googleusercontent.com. Confira se copiou o campo certo.');
    await putSetting('google.client_id', b.clientId);
    await putSetting('google.client_secret', b.clientSecret);
    await audit(null, req.auth.userId, 'admin.google.update', {});
    return { ok: true };
  });
  app.delete('/admin/google', docs({ tags: ['admin'], summary: 'Remover o cliente OAuth salvo (volta para as variáveis GOOGLE_*)' }), async () => {
    await putSetting('google.client_id', null);
    await putSetting('google.client_secret', null);
    return { ok: true };
  });

  // ---------- confirmação do número no teste grátis ----------
  app.get('/admin/verification', docs({ tags: ['admin'], summary: 'Como o código de confirmação do número é enviado' }), async () => {
    const instances = await db
      .select({ id: schema.waInstances.id, name: schema.waInstances.name, status: schema.waInstances.status, phone: schema.waInstances.phone, tenantId: schema.waInstances.tenantId })
      .from(schema.waInstances);
    const tenantIds = new Set((await db.select({ id: schema.tenants.id }).from(schema.tenants).where(eq(schema.tenants.billingExempt, true))).map((t) => t.id));
    return {
      required: (await getSetting(verifyKeys.required)) !== 'false',
      active: await verificationRequired(),
      channels: await availableChannels(),
      simulated: simulatedAllowed(),
      whatsappInstanceId: await getSetting(verifyKeys.instance),
      // números da própria plataforma (contas cortesia, como a da administração)
      instances: instances.filter((i) => tenantIds.has(i.tenantId)).map(({ tenantId: _t, ...i }) => i),
      sms: { url: await getSetting(verifyKeys.smsUrl), user: await getSetting(verifyKeys.smsUser), passwordSet: !!(await getSetting(verifyKeys.smsPassword)) },
    };
  });
  const VerifyBody = z.object({
    required: z.boolean().optional(),
    whatsappInstanceId: z.string().uuid().nullable().optional(),
    smsUrl: z.string().trim().url().max(300).nullable().optional(),
    smsUser: z.string().trim().max(120).nullable().optional(),
    smsPassword: z.string().max(200).nullable().optional(),
  });
  app.put('/admin/verification', docs({ tags: ['admin'], summary: 'Configurar o envio do código (WhatsApp da plataforma e/ou SMS por um celular Android)', body: VerifyBody }), async (req) => {
    const b = parse(VerifyBody, req.body);
    if (b.required !== undefined) await putSetting(verifyKeys.required, b.required ? 'true' : 'false');
    if (b.whatsappInstanceId !== undefined) await putSetting(verifyKeys.instance, b.whatsappInstanceId);
    if (b.smsUrl !== undefined) {
      if (b.smsUrl && !/^https:\/\/|^http:\/\/(10|127|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(b.smsUrl)) throw new AppError(400, 'Use https:// (modo nuvem) ou o endereço do celular na rede local (http://192.168...).');
      await putSetting(verifyKeys.smsUrl, b.smsUrl);
    }
    if (b.smsUser !== undefined) await putSetting(verifyKeys.smsUser, b.smsUser);
    if (b.smsPassword !== undefined && b.smsPassword !== '') await putSetting(verifyKeys.smsPassword, b.smsPassword);
    await audit(null, req.auth.userId, 'admin.verification.update', { required: b.required, whatsapp: b.whatsappInstanceId !== undefined ? !!b.whatsappInstanceId : undefined, sms: b.smsUrl !== undefined ? !!b.smsUrl : undefined });
    return { ok: true };
  });
  const VerifyTest = z.object({ phone: z.string().max(30), channel: z.enum(['whatsapp', 'sms']) });
  app.post('/admin/verification/test', docs({ tags: ['admin'], summary: 'Mandar uma mensagem de teste pelo canal escolhido', body: VerifyTest }), async (req) => {
    const b = parse(VerifyTest, req.body);
    const phone = normalizePhone(b.phone);
    if (!phone) throw new AppError(400, 'Confira o número, com DDD.');
    const text = 'Sempraberto: teste do envio de códigos. Se chegou, está funcionando.';
    if (b.channel === 'sms') {
      const [url, user, pass] = await Promise.all([getSetting(verifyKeys.smsUrl), getSetting(verifyKeys.smsUser), getSetting(verifyKeys.smsPassword)]);
      if (!url || !user || !pass) throw new AppError(400, 'Preencha e salve o endereço, o usuário e a senha do SMS Gateway primeiro.');
      await sendSms({ url, user, pass }, phone, text);
    } else {
      const instanceId = await getSetting(verifyKeys.instance);
      if (!instanceId) throw new AppError(400, 'Escolha e salve o número de WhatsApp da plataforma primeiro.');
      await sendWaCommand({ type: 'send', instanceId, to: phone, text, fromBot: true });
    }
    return { ok: true };
  });

  void ENVIRONMENTS;
}
