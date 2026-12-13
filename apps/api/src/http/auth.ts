import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db, schema } from '../db/client.js';
import { sha256 } from '../lib/crypto.js';
import { AppError, forbidden } from '../lib/errors.js';
import { redis } from '../lib/redis.js';
import { emitter } from '../realtime/events.js';
import { verifyAccessToken, type AccessClaims } from './tokens.js';

export interface AuthContext {
  tenantId: string;
  userId?: string;
  role: 'owner' | 'admin' | 'agent';
  isSuperAdmin: boolean;
  via: 'jwt' | 'apikey';
  emailVerified: boolean;
  /** "Entrar na conta": o Admin do SaaS que está usando a conta deste cliente */
  impersonatorId?: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext;
  }
}

async function tenantStatus(tenantId: string): Promise<string> {
  const key = `tenant-status:${tenantId}`;
  const cached = await redis.get(key);
  if (cached) return cached;
  const [t] = await db.select({ status: schema.tenants.status }).from(schema.tenants).where(eq(schema.tenants.id, tenantId));
  const status = t?.status ?? 'cancelled';
  await redis.set(key, status, 'EX', 60);
  return status;
}

export const invalidateTenantStatus = (tenantId: string) => redis.del(`tenant-status:${tenantId}`);

/**
 * Situação atual do usuário (não a do token): papel, se está ativo, se ainda existe.
 * Cache curto no Redis; toda mudança de equipe chama forgetUserState/revokeUserSessions.
 */
export interface UserState {
  tenantId: string;
  role: AuthContext['role'];
  active: boolean;
  isSuperAdmin: boolean;
  emailVerified: boolean;
}
export async function userState(userId: string): Promise<UserState | null> {
  const key = `user-state:${userId}`;
  const cached = await redis.get(key);
  if (cached) return cached === 'none' ? null : (JSON.parse(cached) as UserState);
  const [u] = await db
    .select({ tenantId: schema.users.tenantId, role: schema.users.role, active: schema.users.active, isSuperAdmin: schema.users.isSuperAdmin, emailVerifiedAt: schema.users.emailVerifiedAt })
    .from(schema.users)
    .where(eq(schema.users.id, userId));
  const st: UserState | null = u ? { tenantId: u.tenantId, role: u.role, active: u.active, isSuperAdmin: u.isSuperAdmin, emailVerified: !!u.emailVerifiedAt } : null;
  await redis.set(key, st ? JSON.stringify(st) : 'none', 'EX', 30);
  return st;
}
export const forgetUserState = (userId: string) => redis.del(`user-state:${userId}`);

/**
 * Encerra todas as sessões do usuário agora: refresh tokens, access tokens já emitidos (por data) e as
 * conexões em tempo real abertas. Usado ao desativar/remover alguém, trocar ou redefinir a senha e
 * quando um refresh token roubado é reapresentado.
 */
export async function revokeUserSessions(userId: string): Promise<void> {
  await db.update(schema.refreshTokens).set({ revokedAt: new Date() }).where(and(eq(schema.refreshTokens.userId, userId), isNull(schema.refreshTokens.revokedAt)));
  // vale para tokens emitidos ANTES deste segundo; o access token tem 15 min, então 1 dia sobra
  await redis.set(`sess-rev:${userId}`, String(Math.floor(Date.now() / 1000)), 'EX', 86400);
  await forgetUserState(userId);
  emitter.in(`user:${userId}`).disconnectSockets(true);
}

/** Confere o token com a situação atual do usuário. Devolve o contexto ou lança 401. */
export async function sessionFromClaims(c: AccessClaims): Promise<{ state: UserState }> {
  const [st, rev] = await Promise.all([userState(c.sub), redis.get(`sess-rev:${c.sub}`)]);
  if (!st || !st.active || st.tenantId !== c.tid) throw new AppError(401, 'Sessão encerrada. Entre de novo.', 'session_revoked');
  if (rev && (c.iat ?? 0) < Number(rev)) throw new AppError(401, 'Sessão encerrada. Entre de novo.', 'session_revoked');
  return { state: st };
}

/** Aceita "Authorization: Bearer <jwt>" (painel) ou "X-Api-Key: <chave>" (integrações / revenda da API). */
export async function authenticate(req: FastifyRequest, _reply: FastifyReply) {
  const apiKey = req.headers['x-api-key'];
  if (typeof apiKey === 'string' && apiKey) {
    const [k] = await db
      .select()
      .from(schema.apiKeys)
      .where(and(eq(schema.apiKeys.keyHash, sha256(apiKey)), isNull(schema.apiKeys.revokedAt)));
    if (!k) throw new AppError(401, 'API key inválida', 'unauthorized');
    // chave criada no Equipe não continua valendo depois de descer para um plano sem API
    const { hasFeature } = await import('../modules/billing/plans.js');
    if (!(await hasFeature(k.tenantId, 'apiAccess'))) throw new AppError(402, 'O plano atual não inclui acesso pela API.', 'plan_limit', { feature: 'apiAccess' });
    req.auth = { tenantId: k.tenantId, role: 'admin', isSuperAdmin: false, via: 'apikey', emailVerified: true };
    void db.update(schema.apiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.apiKeys.id, k.id)).catch(() => {});
  } else {
    const h = req.headers.authorization ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token) throw new AppError(401, 'Não autenticado', 'unauthorized');
    let c: AccessClaims;
    try {
      c = await verifyAccessToken(token);
    } catch {
      throw new AppError(401, 'Sessão expirada', 'token_expired');
    }
    // papel, super admin e e-mail confirmado vêm do banco, não do token: rebaixar ou desativar vale na hora
    const { state } = await sessionFromClaims(c);
    if (c.imp) {
      // o Admin que entrou precisa continuar sendo Admin do SaaS e ativo
      const adm = await userState(c.imp);
      if (!adm || !adm.active || !adm.isSuperAdmin) throw new AppError(401, 'Sessão encerrada. Entre de novo.', 'session_revoked');
    }
    req.auth = {
      tenantId: c.tid,
      userId: c.sub,
      role: state.role,
      // dentro da conta do cliente, o Admin age como o dono dela (não como Admin do SaaS)
      isSuperAdmin: c.imp ? false : state.isSuperAdmin,
      via: 'jwt',
      // o Admin consegue configurar mesmo uma conta que ainda não confirmou o e-mail
      emailVerified: state.emailVerified || !!c.imp,
      ...(c.imp ? { impersonatorId: c.imp } : {}),
    };
  }

  // sem e-mail confirmado, só as rotas de conta funcionam (confirmar, reenviar, sair)
  if (!req.auth.emailVerified && !req.url.startsWith('/api/auth')) {
    throw new AppError(403, 'Confirme seu e-mail para continuar. Enviamos um link para a sua caixa de entrada.', 'email_not_verified');
  }

  const status = await tenantStatus(req.auth.tenantId);
  const isBillingRoute = req.url.startsWith('/api/billing') || req.url.startsWith('/api/auth') || req.url.startsWith('/api/admin');
  if (!req.auth.isSuperAdmin && !isBillingRoute && (status === 'suspended' || status === 'cancelled')) {
    throw new AppError(402, 'Conta suspensa. Regularize a assinatura.', 'account_suspended');
  }
}

export function requireRole(...roles: AuthContext['role'][]) {
  return async (req: FastifyRequest) => {
    if (req.auth.isSuperAdmin) return;
    if (!roles.includes(req.auth.role)) throw forbidden();
  };
}

export async function requireSuperAdmin(req: FastifyRequest) {
  if (!req.auth.isSuperAdmin) throw forbidden();
}
