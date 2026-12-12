import bcrypt from 'bcryptjs';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { env, isProd } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { authenticate } from '../../http/auth.js';
import { signAccessToken } from '../../http/tokens.js';
import { docs, parse } from '../../http/zod.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { AppError, conflict, forbidden } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { parseFlow } from '@marcai/flow-engine';
import { builderTemplateFor } from '../flows/templates.js';

const RESOURCE_LABEL: Record<string, string> = {
  barbearia: 'Barbeiro',
  salao: 'Profissional',
  restaurante: 'Mesa/Área',
  clinica: 'Profissional de saúde',
  seguradora: 'Vistoriador',
};

const REFRESH_DAYS = 30;
const DUMMY_HASH = bcrypt.hashSync('dummy-password', 11);
const COOKIE = 'ab_refresh';

const Register = z.object({
  company: z.string().min(2).max(80),
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  timezone: z.string().default('America/Sao_Paulo'),
  segment: z.string().optional(),
});
const Login = z.object({ email: z.string().email(), password: z.string().min(1) });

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

async function issueSession(reply: FastifyReply, user: typeof schema.users.$inferSelect) {
  const accessToken = await signAccessToken({ sub: user.id, tid: user.tenantId, role: user.role, sa: user.isSuperAdmin });
  const refresh = randomToken(48);
  await db.insert(schema.refreshTokens).values({
    userId: user.id,
    tokenHash: sha256(refresh),
    expiresAt: new Date(Date.now() + REFRESH_DAYS * 86400_000),
  });
  reply.setCookie(COOKIE, refresh, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: REFRESH_DAYS * 86400,
  });
  return {
    accessToken,
    user: { id: user.id, name: user.name, email: user.email, role: user.role, tenantId: user.tenantId, isSuperAdmin: user.isSuperAdmin },
  };
}

export default async function authRoutes(app: FastifyInstance) {
  const strict = { config: { rateLimit: { max: env.AUTH_RATE_LIMIT, timeWindow: '1 minute' } } };

  app.post('/auth/register', { ...strict, ...docs({ tags: ['auth'], summary: 'Cadastro de nova empresa (self-service)', body: Register, security: false }) }, async (req, reply) => {
    if (!env.ALLOW_SIGNUP) throw forbidden('Cadastro desabilitado');
    const b = parse(Register, req.body);
    const email = b.email.toLowerCase();
    const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email));
    if (exists) throw conflict('E-mail já cadastrado');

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
        .values({ tenantId: tenant!.id, name: b.name, email, passwordHash: await bcrypt.hash(b.password, 11), role: 'owner' })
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
    reply.code(201);
    return issueSession(reply, user);
  });

  app.post('/auth/login', { ...strict, ...docs({ tags: ['auth'], summary: 'Login', body: Login, security: false }) }, async (req, reply) => {
    const b = parse(Login, req.body);
    const [user] = await db.select().from(schema.users).where(eq(schema.users.email, b.email.toLowerCase()));
    // compara mesmo sem usuário para não vazar quais e-mails existem via tempo de resposta
    const ok = await bcrypt.compare(b.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok || !user.active) throw new AppError(401, 'E-mail ou senha inválidos', 'invalid_credentials');
    await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, user.id));
    return issueSession(reply, user);
  });

  app.post('/auth/refresh', docs({ tags: ['auth'], summary: 'Renova o access token (cookie httpOnly)', security: false }), async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (!token) throw new AppError(401, 'Sem sessão', 'unauthorized');
    const [rt] = await db
      .select()
      .from(schema.refreshTokens)
      .where(and(eq(schema.refreshTokens.tokenHash, sha256(token)), isNull(schema.refreshTokens.revokedAt), gt(schema.refreshTokens.expiresAt, new Date())));
    if (!rt) throw new AppError(401, 'Sessão expirada', 'unauthorized');
    // rotação: o token usado é revogado
    await db.update(schema.refreshTokens).set({ revokedAt: new Date() }).where(eq(schema.refreshTokens.id, rt.id));
    const [user] = await db.select().from(schema.users).where(eq(schema.users.id, rt.userId));
    if (!user || !user.active) throw new AppError(401, 'Usuário inativo', 'unauthorized');
    return issueSession(reply, user);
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
      ? (await db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role, isSuperAdmin: schema.users.isSuperAdmin, guideSeenAt: schema.users.guideSeenAt }).from(schema.users).where(eq(schema.users.id, req.auth.userId)))[0]
      : null;
    return { user, tenant };
  });

  app.post('/auth/guide-seen', { preHandler: authenticate, ...docs({ tags: ['auth'], summary: 'Marca o guia "Como usar" como concluído (some o redirecionamento do primeiro acesso)' }) }, async (req) => {
    if (!req.auth.userId) throw forbidden();
    await db.update(schema.users).set({ guideSeenAt: new Date() }).where(eq(schema.users.id, req.auth.userId));
    return { ok: true };
  });

  const ChangePwd = z.object({ current: z.string(), next: z.string().min(8).max(128) });
  app.post('/auth/password', { preHandler: authenticate, ...docs({ tags: ['auth'], summary: 'Trocar senha', body: ChangePwd }) }, async (req) => {
    const b = parse(ChangePwd, req.body);
    if (!req.auth.userId) throw forbidden();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, req.auth.userId));
    if (!u || !(await bcrypt.compare(b.current, u.passwordHash))) throw new AppError(400, 'Senha atual incorreta');
    await db.update(schema.users).set({ passwordHash: await bcrypt.hash(b.next, 11) }).where(eq(schema.users.id, u.id));
    await db.update(schema.refreshTokens).set({ revokedAt: new Date() }).where(eq(schema.refreshTokens.userId, u.id));
    return { ok: true };
  });
}
