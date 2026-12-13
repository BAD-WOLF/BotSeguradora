import bcrypt from 'bcryptjs';
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { env, isProd } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { authenticate, forgetUserState, revokeUserSessions } from '../../http/auth.js';
import { redis } from '../../lib/redis.js';
import { signAccessToken } from '../../http/tokens.js';
import { docs, parse } from '../../http/zod.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { AppError, conflict, forbidden } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { checkEmail } from '../../lib/email-address.js';
import { consumeToken, sendPasswordReset, sendVerification } from './email-flows.js';
import { parseFlow } from '@sempraberto/flow-engine';
import { builderTemplateFor } from '../flows/templates.js';
import { publicTenant } from '../tenants/dto.js';
import { COOKIE, issueSession } from './session.js';
import { normalizePhone } from '../verification/service.js';

const RESOURCE_LABEL: Record<string, string> = {
  barbearia: 'Barbeiro',
  salao: 'Profissional',
  restaurante: 'Mesa/Área',
  clinica: 'Profissional de saúde',
  seguradora: 'Vistoriador',
};

const DUMMY_HASH = bcrypt.hashSync('dummy-password', 11);
/** força bruta numa conta: depois de N senhas erradas seguidas, a conta espera (o limite por IP é burlável com muitos IPs) */
const MAX_FAILS = 10;
const LOCK_SECONDS = 15 * 60;
const failKey = (login: string) => `login-fail:${sha256(login)}`;

const Register = z.object({
  company: z.string().min(2).max(80),
  name: z.string().min(2).max(80),
  email: z.string().max(200),
  password: z.string().min(8).max(128),
  timezone: z.string().default('America/Sao_Paulo'),
  segment: z.string().optional(),
  /** WhatsApp do dono: confirmado depois por código, libera o teste grátis */
  phone: z.string().max(30).optional(),
});
const Login = z.object({ email: z.string().max(200), password: z.string().min(1) });

function slugify(s: string) {
  return (
    s
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'empresa'
  );
}


export default async function authRoutes(app: FastifyInstance) {
  const strict = { config: { rateLimit: { max: env.AUTH_RATE_LIMIT, timeWindow: '1 minute' } } };

  app.post('/auth/register', { ...strict, ...docs({ tags: ['auth'], summary: 'Cadastro de nova empresa (self-service)', body: Register, security: false }) }, async (req, reply) => {
    if (!env.ALLOW_SIGNUP) throw forbidden('Cadastro desabilitado');
    const b = parse(Register, req.body);
    const check = checkEmail(b.email);
    if (!check.ok) throw new AppError(400, check.message, 'email_not_allowed');
    const { email, canonical } = check;
    const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(or(eq(schema.users.email, email), eq(schema.users.emailCanonical, canonical)));
    if (exists) throw conflict('Este e-mail já tem conta. Use “Entrar” ou “Esqueci minha senha”.');

    const user = await db.transaction(async (tx) => {
      const [tenant] = await tx
        .insert(schema.tenants)
        .values({
          name: b.company,
          slug: `${slugify(b.company)}-${randomToken(4).toLowerCase().replace(/[^a-z0-9]/g, '')}`,
          timezone: b.timezone,
          plan: 'trial',
          trialEndsAt: new Date(Date.now() + env.TRIAL_DAYS * 86400_000),
          settings: { segment: b.segment ?? 'outro', resourceLabel: RESOURCE_LABEL[b.segment ?? ''] ?? 'Profissional', slotStepMin: 30, minNoticeMin: 60, maxDaysAhead: 30, reminderOffsetsMin: [1440, 120], autoConfirm: true },
        })
        .returning();
      const [u] = await tx
        .insert(schema.users)
        .values({ tenantId: tenant!.id, name: b.name, email, emailCanonical: canonical, passwordHash: await bcrypt.hash(b.password, 11), role: 'owner', phone: b.phone ? normalizePhone(b.phone) : null })
        .returning();
      // já entrega o robô pronto: modelo visual do segmento + uma conexão de WhatsApp ligada a ele
      const tpl = builderTemplateFor(b.segment);
      const parsed = tpl ? parseFlow(tpl.source) : null;
      if (tpl && parsed?.flow) {
        const [flow] = await tx
          .insert(schema.flows)
          .values({ tenantId: tenant!.id, name: `Robô - ${b.company}`.slice(0, 80), format: 'builder', source: tpl.source, compiled: parsed.flow })
          .returning();
        await tx.insert(schema.waInstances).values({ tenantId: tenant!.id, name: 'WhatsApp principal', flowId: flow!.id });
      }
      return u!;
    });
    await audit(user.tenantId, user.id, 'tenant.register', { company: b.company });
    await sendVerification(user);
    reply.code(201);
    return issueSession(reply, user);
  });

  app.post('/auth/login', { ...strict, ...docs({ tags: ['auth'], summary: 'Login', body: Login, security: false }) }, async (req, reply) => {
    const b = parse(Login, req.body);
    const login = b.email.trim().toLowerCase();
    const canon = checkEmail(login);
    const key = failKey(canon.ok ? canon.canonical : login);
    if (Number(await redis.get(key)) >= MAX_FAILS) {
      throw new AppError(429, 'Muitas tentativas erradas nesta conta. Aguarde 15 minutos ou use “Esqueci minha senha”.', 'account_locked');
    }
    const [user] = await db.select().from(schema.users).where(canon.ok ? or(eq(schema.users.email, login), eq(schema.users.emailCanonical, canon.canonical)) : eq(schema.users.email, login));
    // compara mesmo sem usuário para não vazar quais e-mails existem via tempo de resposta
    const ok = await bcrypt.compare(b.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok || !user.active) {
      const n = await redis.incr(key);
      if (n === 1) await redis.expire(key, LOCK_SECONDS);
      if (user && n === MAX_FAILS) await audit(user.tenantId, user.id, 'user.login_locked', { ip: req.ip });
      throw new AppError(401, 'E-mail ou senha inválidos', 'invalid_credentials');
    }
    await redis.del(key);
    await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
    return issueSession(reply, user);
  });

  app.post('/auth/refresh', docs({ tags: ['auth'], summary: 'Renova o access token (cookie httpOnly)', security: false }), async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (!token) throw new AppError(401, 'Sem sessão', 'unauthorized');
    const [found] = await db.select().from(schema.refreshTokens).where(eq(schema.refreshTokens.tokenHash, sha256(token)));
    if (found?.revokedAt) {
      // token já trocado sendo usado de novo: alguém copiou o cookie. Encerra todas as sessões da pessoa.
      // (10 s de folga para duas abas renovando ao mesmo tempo)
      if (Date.now() - found.revokedAt.getTime() > 10_000) {
        await revokeUserSessions(found.userId);
        const [u] = await db.select({ tenantId: schema.users.tenantId }).from(schema.users).where(eq(schema.users.id, found.userId));
        if (u) await audit(u.tenantId, found.userId, 'user.refresh_reuse', { ip: req.ip });
      }
      throw new AppError(401, 'Sessão expirada', 'unauthorized');
    }
    // rotação atômica: só um pedido consegue trocar este token
    const [rt] = await db
      .update(schema.refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.refreshTokens.tokenHash, sha256(token)), isNull(schema.refreshTokens.revokedAt), gt(schema.refreshTokens.expiresAt, new Date())))
      .returning();
    if (!rt) throw new AppError(401, 'Sessão expirada', 'unauthorized');
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, rt.userId));
    if (!user || !user.active) throw new AppError(401, 'Usuário inativo', 'unauthorized');
    if (rt.impersonatorId) {
      // "Entrar na conta": continua marcada e sem passar do prazo; o Admin precisa continuar sendo Admin
      const [adm] = await db.select().from(schema.users).where(eq(schema.users.id, rt.impersonatorId));
      if (!adm?.active || !adm.isSuperAdmin) throw new AppError(401, 'Sessão encerrada', 'unauthorized');
      return { ...(await issueSession(reply, user, { impersonatorId: rt.impersonatorId, expiresAt: rt.expiresAt })), impersonatedBy: { id: adm.id, name: adm.name, email: adm.email } };
    }
    return issueSession(reply, user);
  });

  // "Entrar na conta": volta para a sessão do Admin do SaaS
  app.post('/auth/impersonate/stop', docs({ tags: ['auth'], summary: 'Sair da conta do cliente e voltar para o Admin do SaaS', security: false }), async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (!token) throw new AppError(401, 'Sem sessão', 'unauthorized');
    const [rt] = await db.update(schema.refreshTokens).set({ revokedAt: new Date() }).where(and(eq(schema.refreshTokens.tokenHash, sha256(token)), isNull(schema.refreshTokens.revokedAt))).returning();
    if (!rt?.impersonatorId) throw new AppError(400, 'Esta sessão não é de um Admin dentro da conta de um cliente.');
    const [adm] = await db.select().from(schema.users).where(eq(schema.users.id, rt.impersonatorId));
    if (!adm?.active || !adm.isSuperAdmin) {
      reply.clearCookie(COOKIE, { path: '/api/auth' });
      throw new AppError(401, 'Sessão encerrada', 'unauthorized');
    }
    const [u] = await db.select({ tenantId: schema.users.tenantId }).from(schema.users).where(eq(schema.users.id, rt.userId));
    await audit(u?.tenantId ?? null, adm.id, 'admin.impersonate.stop', { userId: rt.userId });
    return issueSession(reply, adm);
  });

  app.post('/auth/logout', docs({ tags: ['auth'], summary: 'Logout', security: false }), async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (token) await db.update(schema.refreshTokens).set({ revokedAt: new Date() }).where(eq(schema.refreshTokens.tokenHash, sha256(token)));
    reply.clearCookie(COOKIE, { path: '/api/auth' });
    return { ok: true };
  });

  app.get('/auth/me', { preHandler: authenticate, ...docs({ tags: ['auth'], summary: 'Usuário e empresa atuais' }) }, async (req) => {
    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, req.auth.tenantId));
    const user = req.auth.userId
      ? (await db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role, isSuperAdmin: schema.users.isSuperAdmin, guideSeenAt: schema.users.guideSeenAt, emailVerifiedAt: schema.users.emailVerifiedAt }).from(schema.users).where(eq(schema.users.id, req.auth.userId)))[0]
      : null;
    const imp = req.auth.impersonatorId
      ? (await db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email }).from(schema.users).where(eq(schema.users.id, req.auth.impersonatorId)))[0]
      : undefined;
    return {
      user: user && imp ? { ...user, isSuperAdmin: false, emailVerifiedAt: user.emailVerifiedAt ?? new Date(0) } : user,
      tenant: tenant ? publicTenant(tenant) : null,
      ...(imp ? { impersonatedBy: imp } : {}),
    };
  });

  // ---------- confirmação de e-mail ----------
  const TokenBody = z.object({ token: z.string().min(10).max(200) });
  app.post('/auth/verify-email', { ...strict, ...docs({ tags: ['auth'], summary: 'Confirma o e-mail pelo link recebido (devolve sessão atualizada)', body: TokenBody, security: false }) }, async (req, reply) => {
    const { token } = parse(TokenBody, req.body);
    const userId = await consumeToken(token, 'verify');
    const [user] = await db.update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, userId)).returning();
    await forgetUserState(userId);
    await audit(user!.tenantId, user!.id, 'user.email_verified');
    return issueSession(reply, user!);
  });

  app.post('/auth/resend-verification', { preHandler: authenticate, config: { rateLimit: { max: 3, timeWindow: '10 minutes' } }, ...docs({ tags: ['auth'], summary: 'Reenvia o e-mail de confirmação' }) }, async (req) => {
    if (!req.auth.userId) throw forbidden();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, req.auth.userId));
    if (!u) throw forbidden();
    if (u.emailVerifiedAt) return { ok: true, alreadyVerified: true };
    await sendVerification(u);
    return { ok: true };
  });

  // ---------- esqueci minha senha ----------
  const Forgot = z.object({ email: z.string().max(200) });
  app.post('/auth/forgot-password', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } }, ...docs({ tags: ['auth'], summary: 'Envia link para redefinir a senha (resposta igual exista ou não a conta)', body: Forgot, security: false }) }, async (req) => {
    const { email } = parse(Forgot, req.body);
    const login = email.trim().toLowerCase();
    const canon = checkEmail(login);
    const [u] = await db.select().from(schema.users).where(canon.ok ? or(eq(schema.users.email, login), eq(schema.users.emailCanonical, canon.canonical)) : eq(schema.users.email, login));
    if (u?.active) await sendPasswordReset(u);
    // mesma resposta sempre: não revela quais e-mails têm conta
    return { ok: true };
  });

  const Reset = z.object({ token: z.string().min(10).max(200), password: z.string().min(8).max(128) });
  app.post('/auth/reset-password', { ...strict, ...docs({ tags: ['auth'], summary: 'Define a senha nova pelo link recebido', body: Reset, security: false }) }, async (req, reply) => {
    const b = parse(Reset, req.body);
    const userId = await consumeToken(b.token, 'reset');
    // quem recebeu o link no e-mail também comprovou que o e-mail é seu
    const [user] = await db
      .update(schema.users)
      .set({ passwordHash: await bcrypt.hash(b.password, 11), emailVerifiedAt: sql`coalesce(${schema.users.emailVerifiedAt}, now())` })
      .where(eq(schema.users.id, userId))
      .returning();
    await revokeUserSessions(userId);
    await redis.del(failKey(user!.emailCanonical ?? user!.email));
    await audit(user!.tenantId, user!.id, 'user.password_reset');
    return issueSession(reply, user!);
  });

  app.post('/auth/guide-seen', { preHandler: authenticate, ...docs({ tags: ['auth'], summary: 'Marca o guia "Como usar" como concluído (some o redirecionamento do primeiro acesso)' }) }, async (req) => {
    if (!req.auth.userId) throw forbidden();
    await db.update(schema.users).set({ guideSeenAt: new Date() }).where(eq(schema.users.id, req.auth.userId));
    return { ok: true };
  });

  const ChangePwd = z.object({ current: z.string(), next: z.string().min(8).max(128) });
  app.post('/auth/password', { preHandler: authenticate, ...strict, ...docs({ tags: ['auth'], summary: 'Trocar senha (encerra as outras sessões e devolve uma nova)', body: ChangePwd }) }, async (req, reply) => {
    if (req.auth.impersonatorId) throw forbidden('Dentro da conta de um cliente, o Admin não troca a senha dele.');
    const b = parse(ChangePwd, req.body);
    if (!req.auth.userId) throw forbidden();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, req.auth.userId));
    if (!u || !(await bcrypt.compare(b.current, u.passwordHash))) throw new AppError(400, 'Senha atual incorreta');
    const [nu] = await db.update(schema.users).set({ passwordHash: await bcrypt.hash(b.next, 11) }).where(eq(schema.users.id, u.id)).returning();
    // quem tinha a senha antiga (outro celular, alguém que viu) sai de todos os lugares; este navegador recebe sessão nova
    await revokeUserSessions(u.id);
    await audit(u.tenantId, u.id, 'user.password_changed');
    return { ok: true, ...(await issueSession(reply, nu!)) };
  });
}
