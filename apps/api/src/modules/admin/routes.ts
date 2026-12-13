import { and, count, desc, eq, gte, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, forgetUserState, invalidateTenantStatus, requireSuperAdmin, revokeUserSessions } from '../../http/auth.js';
import { sha256 } from '../../lib/crypto.js';
import { sendPasswordReset } from '../auth/email-flows.js';
import { COOKIE, IMPERSONATION_HOURS, issueSession } from '../auth/session.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { audit } from '../../lib/audit.js';
import { forgetPlan, getUsage, PLANS, type PlanId } from '../billing/plans.js';
import * as billing from '../billing/service.js';
import { googleCredentials, googleRedirectUri, googleStatus, removeTenantClient, saveTenantClient } from '../google/google.js';
import { provider } from '../billing/profile.js';
import { lastCheck, runCheck } from '../../lib/efi/check.js';
import { EfiError } from '../../lib/efi/errors.js';
import { certificateInfo, credential, ENVIRONMENTS, environment, normalizeEnv, readCertificate, storeCredential, webhookUrl, type EfiEnvironment } from '../../lib/efi/settings.js';
import { getSetting, putSetting } from '../../lib/platform-settings.js';
import { AppError } from '../../lib/errors.js';
import { env } from '../../config/env.js';
import { sendWaCommand } from '../../lib/queues.js';
import { adminTenantIds, availableChannels, KEYS as verifyKeys, normalizePhone, sendSms, simulatedAllowed, smsConfigured, smsEnabled, verificationInstance, verificationRequired } from '../verification/service.js';

/** Painel do dono do SaaS (você): gerencia todas as empresas clientes. */
export default async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requireSuperAdmin);

  const tenantRow = (t: typeof schema.tenants.$inferSelect) => {
    // os dados de cobrança ficam criptografados e não vão para a tela
    const { billingProfile: _p, ...rest } = t;
    return rest;
  };

  // ---------- visão geral ----------
  app.get('/admin/overview', docs({ tags: ['admin'], summary: 'Números da plataforma' }), async () => {
    const rows = await db.select({ plan: schema.tenants.plan, status: schema.tenants.status, exempt: schema.tenants.billingExempt, trialEndsAt: schema.tenants.trialEndsAt }).from(schema.tenants);
    const now = Date.now();
    const [[inst], [conn], [appts], [msgs]] = await Promise.all([
      db.select({ n: count() }).from(schema.waInstances),
      db.select({ n: count() }).from(schema.waInstances).where(eq(schema.waInstances.status, 'connected')),
      db.select({ n: count() }).from(schema.appointments).where(gte(schema.appointments.createdAt, new Date(now - 30 * 86400_000))),
      db.select({ n: count() }).from(schema.messages).where(gte(schema.messages.createdAt, new Date(now - 30 * 86400_000))),
    ]);
    return {
      tenants: rows.length,
      paying: rows.filter((t) => t.plan !== 'trial' && !t.exempt && t.status === 'active').length,
      trialActive: rows.filter((t) => t.plan === 'trial' && t.trialEndsAt && t.trialEndsAt.getTime() > now).length,
      trialEnded: rows.filter((t) => t.plan === 'trial' && (!t.trialEndsAt || t.trialEndsAt.getTime() <= now)).length,
      pastDue: rows.filter((t) => t.status === 'past_due').length,
      suspended: rows.filter((t) => t.status === 'suspended' || t.status === 'cancelled').length,
      courtesy: rows.filter((t) => t.exempt).length,
      byPlan: Object.fromEntries(Object.keys(PLANS).map((p) => [p, rows.filter((t) => t.plan === p).length])),
      whatsapps: inst?.n ?? 0,
      whatsappsConnected: conn?.n ?? 0,
      appointments30d: appts?.n ?? 0,
      messages30d: msgs?.n ?? 0,
    };
  });

  // ---------- empresas ----------
  app.get('/admin/tenants', docs({ tags: ['admin'], summary: 'Todas as empresas (busca por nome, e-mail ou telefone do dono)' }), async (req) => {
    const { q } = parse(z.object({ q: z.string().max(100).optional() }), req.query);
    const rows = await db.select().from(schema.tenants).orderBy(desc(schema.tenants.createdAt));
    const [inst, owners] = await Promise.all([
      db.select({ tenantId: schema.waInstances.tenantId, n: count() }).from(schema.waInstances).groupBy(schema.waInstances.tenantId),
      db.select({ tenantId: schema.users.tenantId, name: schema.users.name, email: schema.users.email, phone: schema.users.phone }).from(schema.users).where(eq(schema.users.role, 'owner')),
    ]);
    const map = new Map(inst.map((i) => [i.tenantId, i.n]));
    const owner = new Map(owners.map((o) => [o.tenantId, o]));
    const needle = q?.trim().toLowerCase();
    return rows
      .map((t) => ({ ...tenantRow(t), instances: map.get(t.id) ?? 0, owner: owner.get(t.id) ?? null }))
      .filter((t) => !needle || [t.name, t.slug, t.owner?.name, t.owner?.email, t.owner?.phone].some((v) => v?.toLowerCase().includes(needle)));
  });

  app.get('/admin/tenants/:id', docs({ tags: ['admin'], summary: 'Tudo de uma empresa: dados, equipe, WhatsApps, uso, faturas, Google e histórico', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const [t] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, id));
    if (!t) throw new AppError(404, 'Empresa não encontrada');
    const [users, instances, invoices, history, usage, google, [services], [resources], [appts]] = await Promise.all([
      db
        .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, phone: schema.users.phone, role: schema.users.role, active: schema.users.active, emailVerifiedAt: schema.users.emailVerifiedAt, createdAt: schema.users.createdAt, isSuperAdmin: schema.users.isSuperAdmin })
        .from(schema.users)
        .where(eq(schema.users.tenantId, id)),
      db.select({ id: schema.waInstances.id, name: schema.waInstances.name, phone: schema.waInstances.phone, status: schema.waInstances.status, lastSeenAt: schema.waInstances.lastSeenAt }).from(schema.waInstances).where(eq(schema.waInstances.tenantId, id)),
      db.select().from(schema.invoices).where(eq(schema.invoices.tenantId, id)).orderBy(desc(schema.invoices.createdAt)).limit(24),
      db.select().from(schema.auditLogs).where(eq(schema.auditLogs.tenantId, id)).orderBy(desc(schema.auditLogs.createdAt)).limit(60),
      getUsage(id),
      googleStatus(id),
      db.select({ n: count() }).from(schema.services).where(eq(schema.services.tenantId, id)),
      db.select({ n: count() }).from(schema.resources).where(eq(schema.resources.tenantId, id)),
      db.select({ n: count() }).from(schema.appointments).where(eq(schema.appointments.tenantId, id)),
    ]);
    return {
      tenant: tenantRow(t),
      users,
      instances,
      usage,
      google,
      counts: { services: services?.n ?? 0, resources: resources?.n ?? 0, appointments: appts?.n ?? 0 },
      invoices: invoices.map((i) => ({ id: i.id, number: i.number, description: billing.describe(i), amountCents: i.amountCents, status: i.status, dueDate: i.dueDate, paidAt: i.paidAt, paymentMethod: i.paymentMethod })),
      history: history.map((h) => ({ id: h.id, action: h.action, userId: h.userId, meta: h.meta, createdAt: h.createdAt })),
    };
  });

  app.get('/admin/tenants/:id/usage', docs({ tags: ['admin'], summary: 'Uso da empresa', params: IdParams }), async (req) => getUsage(parse(IdParams, req.params).id));

  const Patch = z.object({
    plan: z.enum(Object.keys(PLANS) as [PlanId, ...PlanId[]]).optional(),
    status: z.enum(['active', 'past_due', 'suspended', 'cancelled']).optional(),
    trialEndsAt: z.string().datetime({ offset: true }).nullable().optional(),
    name: z.string().trim().min(2).max(80).optional(),
    /** conta cortesia: renova sem cobrar */
    billingExempt: z.boolean().optional(),
    /** confirmar (ou desfazer) o número do dono à mão */
    phoneVerified: z.boolean().optional(),
  });
  app.patch('/admin/tenants/:id', docs({ tags: ['admin'], summary: 'Alterar plano/status', params: IdParams, body: Patch }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(Patch, req.body);
    const [t] = await db
      .update(schema.tenants)
      .set({
        ...(b.plan ? { plan: b.plan } : {}),
        // parar pelo Admin fica marcado: um pagamento não reativa; liberar pelo Admin limpa o motivo
        ...(b.status ? { status: b.status, suspensionReason: b.status === 'suspended' || b.status === 'cancelled' ? 'admin' : null } : {}),
        ...(b.trialEndsAt !== undefined ? { trialEndsAt: b.trialEndsAt ? new Date(b.trialEndsAt) : null } : {}),
        ...(b.name ? { name: b.name } : {}),
        ...(b.billingExempt !== undefined ? { billingExempt: b.billingExempt } : {}),
        ...(b.phoneVerified !== undefined ? { phoneVerifiedAt: b.phoneVerified ? new Date() : null } : {}),
      })
      .where(eq(schema.tenants.id, id))
      .returning();
    await invalidateTenantStatus(id);
    forgetPlan(id);
    if (!t) throw new AppError(404, 'Empresa não encontrada');
    await audit(id, req.auth.userId, 'admin.tenant.update', b);
    return tenantRow(t);
  });

  // ---------- "Entrar na conta" de um cliente (qualquer plano) ----------
  app.post('/admin/tenants/:id/impersonate', docs({ tags: ['admin'], summary: 'Entrar na conta da empresa como o dono dela, para configurar por ela', params: IdParams }), async (req, reply) => {
    const { id } = parse(IdParams, req.params);
    const people = await db.select().from(schema.users).where(and(eq(schema.users.tenantId, id), eq(schema.users.active, true)));
    const target = people.find((u) => u.role === 'owner') ?? people.find((u) => u.role === 'admin');
    if (!target) throw new AppError(404, 'Esta empresa não tem dono nem administrador ativo para entrar.');
    if (target.isSuperAdmin) throw new AppError(400, 'Esta é uma conta de Admin do SaaS: entre nela pelo login normal.');
    const [admin] = await db.select().from(schema.users).where(eq(schema.users.id, req.auth.userId!));
    // a sessão do Admin neste navegador dá lugar à da conta do cliente; "Voltar para o Admin" abre uma nova
    const cur = req.cookies[COOKIE];
    if (cur) await db.update(schema.refreshTokens).set({ revokedAt: new Date() }).where(eq(schema.refreshTokens.tokenHash, sha256(cur)));
    await audit(id, admin!.id, 'admin.impersonate.start', { userId: target.id, email: target.email });
    const session = await issueSession(reply, target, { impersonatorId: admin!.id, expiresAt: new Date(Date.now() + IMPERSONATION_HOURS * 3600_000) });
    return { ...session, impersonatedBy: { id: admin!.id, name: admin!.name, email: admin!.email } };
  });

  // ---------- Google Agenda de uma empresa ----------
  const GoogleClient = z.object({ clientId: z.string().trim().min(10).max(300), clientSecret: z.string().trim().min(6).max(300) });
  app.put('/admin/tenants/:id/google-client', docs({ tags: ['admin'], summary: 'Configurar o cliente OAuth do Google próprio da empresa', params: IdParams, body: GoogleClient }), async (req) => {
    const { id } = parse(IdParams, req.params);
    await saveTenantClient(id, parse(GoogleClient, req.body), req.auth.userId);
    await audit(id, req.auth.userId, 'admin.google.client.update', {});
    return googleStatus(id);
  });
  app.delete('/admin/tenants/:id/google-client', docs({ tags: ['admin'], summary: 'A empresa volta a usar o cliente OAuth da plataforma', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    await removeTenantClient(id);
    await audit(id, req.auth.userId, 'admin.google.client.remove', {});
    return googleStatus(id);
  });
  app.delete('/admin/tenants/:id/google', docs({ tags: ['admin'], summary: 'Desconectar o Google Agenda da empresa', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    await db.delete(schema.googleIntegrations).where(eq(schema.googleIntegrations.tenantId, id));
    await audit(id, req.auth.userId, 'admin.google.disconnect', {});
    return googleStatus(id);
  });

  // ---------- pessoas de qualquer empresa ----------
  const UserPatch = z.object({ active: z.boolean().optional(), emailVerified: z.literal(true).optional() });
  app.patch('/admin/users/:id', docs({ tags: ['admin'], summary: 'Ativar/desativar uma pessoa ou confirmar o e-mail dela à mão', params: IdParams, body: UserPatch }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(UserPatch, req.body);
    if (id === req.auth.userId && b.active === false) throw new AppError(400, 'Você não pode desativar a sua própria conta.');
    const [u] = await db
      .update(schema.users)
      .set({ ...(b.active !== undefined ? { active: b.active } : {}), ...(b.emailVerified ? { emailVerifiedAt: new Date() } : {}) })
      .where(eq(schema.users.id, id))
      .returning({ id: schema.users.id, tenantId: schema.users.tenantId, active: schema.users.active, emailVerifiedAt: schema.users.emailVerifiedAt });
    if (!u) throw new AppError(404, 'Pessoa não encontrada');
    if (b.active === false) await revokeUserSessions(id);
    else await forgetUserState(id);
    await audit(u.tenantId, req.auth.userId, 'admin.user.update', { userId: id, ...b });
    return u;
  });
  app.post('/admin/users/:id/password-reset', docs({ tags: ['admin'], summary: 'Mandar para a pessoa o e-mail de criar uma senha nova', params: IdParams }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, id));
    if (!u) throw new AppError(404, 'Pessoa não encontrada');
    await sendPasswordReset(u);
    await audit(u.tenantId, req.auth.userId, 'admin.user.password_reset', { userId: id });
    return { ok: true, email: u.email };
  });

  // ---------- histórico da plataforma ----------
  app.get('/admin/audit', docs({ tags: ['admin'], summary: 'Histórico (auditoria) de todas as empresas' }), async (req) => {
    const { tenantId, limit } = parse(z.object({ tenantId: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(500).default(150) }), req.query);
    const rows = await db
      .select({ a: schema.auditLogs, tenantName: schema.tenants.name, userName: schema.users.name, userEmail: schema.users.email })
      .from(schema.auditLogs)
      .leftJoin(schema.tenants, eq(schema.tenants.id, schema.auditLogs.tenantId))
      .leftJoin(schema.users, eq(schema.users.id, schema.auditLogs.userId))
      .where(tenantId ? eq(schema.auditLogs.tenantId, tenantId) : undefined)
      .orderBy(desc(schema.auditLogs.createdAt))
      .limit(limit);
    return rows.map((r) => ({ id: r.a.id, action: r.a.action, meta: r.a.meta, createdAt: r.a.createdAt, tenantId: r.a.tenantId, tenantName: r.tenantName, user: r.userName ? { name: r.userName, email: r.userEmail } : null }));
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
    // cada ambiente da Efí emite o próprio certificado: o mesmo nos dois não funciona em um deles
    sameCertificate: await (async () => {
      const [p, s] = await Promise.all([certificateInfo('production'), certificateInfo('sandbox')]);
      return !!p && !!s && p.fingerprint === s.fingerprint;
    })(),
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
      // pago também numa cobrança extra da mesma fatura: devolver um dos pagamentos
      doublePayments: (((i.metadata ?? {}) as Record<string, unknown>).double_payments as string[] | undefined) ?? [],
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
    const admins = await adminTenantIds();
    const instances = admins.length
      ? await db
          .select({ id: schema.waInstances.id, name: schema.waInstances.name, status: schema.waInstances.status, phone: schema.waInstances.phone })
          .from(schema.waInstances)
          .where(inArray(schema.waInstances.tenantId, admins))
      : [];
    const chosen = await verificationInstance();
    return {
      required: (await getSetting(verifyKeys.required)) !== 'false',
      active: await verificationRequired(),
      channels: await availableChannels(),
      simulated: simulatedAllowed(),
      // só os números conectados na conta de administração enviam os códigos
      whatsappInstanceId: chosen?.id ?? null,
      whatsappConnected: chosen?.status === 'connected',
      instances,
      sms: {
        url: await getSetting(verifyKeys.smsUrl),
        user: await getSetting(verifyKeys.smsUser),
        passwordSet: !!(await getSetting(verifyKeys.smsPassword)),
        configured: await smsConfigured(),
        enabled: await smsEnabled(),
      },
    };
  });
  const VerifyBody = z.object({
    required: z.boolean().optional(),
    whatsappInstanceId: z.string().uuid().nullable().optional(),
    smsUrl: z.string().trim().url().max(300).nullable().optional(),
    smsUser: z.string().trim().max(120).nullable().optional(),
    smsPassword: z.string().max(200).nullable().optional(),
    /** ligar o SMS desliga o WhatsApp para os códigos */
    smsEnabled: z.boolean().optional(),
  });
  app.put('/admin/verification', docs({ tags: ['admin'], summary: 'Configurar o envio do código (WhatsApp da conta de administração; SMS ligado tem a vez)', body: VerifyBody }), async (req) => {
    const b = parse(VerifyBody, req.body);
    if (b.whatsappInstanceId) {
      const [i] = await db.select({ tenantId: schema.waInstances.tenantId }).from(schema.waInstances).where(eq(schema.waInstances.id, b.whatsappInstanceId));
      if (!i || !(await adminTenantIds()).includes(i.tenantId)) throw new AppError(400, 'Escolha um número conectado na conta de administração.');
    }
    if (b.required !== undefined) await putSetting(verifyKeys.required, b.required ? 'true' : 'false');
    if (b.whatsappInstanceId !== undefined) await putSetting(verifyKeys.instance, b.whatsappInstanceId);
    if (b.smsUrl !== undefined) {
      if (b.smsUrl && !/^https:\/\/|^http:\/\/(10|127|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(b.smsUrl)) throw new AppError(400, 'Use https:// (modo nuvem) ou o endereço do celular na rede local (http://192.168...).');
      await putSetting(verifyKeys.smsUrl, b.smsUrl);
    }
    if (b.smsUser !== undefined) await putSetting(verifyKeys.smsUser, b.smsUser);
    if (b.smsPassword !== undefined && b.smsPassword !== '') await putSetting(verifyKeys.smsPassword, b.smsPassword);
    if (b.smsEnabled !== undefined) {
      if (b.smsEnabled && !(await smsConfigured())) throw new AppError(400, 'Preencha e salve o endereço, o usuário e a senha do SMS Gateway antes de ligar o SMS.');
      await putSetting(verifyKeys.smsEnabled, b.smsEnabled ? 'true' : 'false');
    }
    await audit(null, req.auth.userId, 'admin.verification.update', { required: b.required, whatsapp: b.whatsappInstanceId !== undefined ? !!b.whatsappInstanceId : undefined, sms: b.smsUrl !== undefined ? !!b.smsUrl : undefined, smsEnabled: b.smsEnabled });
    return { ok: true, channels: await availableChannels() };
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
      const inst = await verificationInstance();
      if (!inst) throw new AppError(400, 'Escolha e salve um número conectado na conta de administração primeiro.');
      if (inst.status !== 'connected') throw new AppError(400, 'Esse número está desconectado. Conecte ele em Meu WhatsApp (conta de administração) e teste de novo.');
      await sendWaCommand({ type: 'send', instanceId: inst.id, to: phone, text, fromBot: true });
    }
    return { ok: true };
  });

  void ENVIRONMENTS;
}
