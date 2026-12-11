import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db, schema } from '../db/client.js';
import { sha256 } from '../lib/crypto.js';
import { AppError, forbidden } from '../lib/errors.js';
import { redis } from '../lib/redis.js';
import { verifyAccessToken } from './tokens.js';

export interface AuthContext {
  tenantId: string;
  userId?: string;
  role: 'owner' | 'admin' | 'agent';
  isSuperAdmin: boolean;
  via: 'jwt' | 'apikey';
  emailVerified: boolean;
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

/** Aceita "Authorization: Bearer <jwt>" (painel) ou "X-Api-Key: <chave>" (integrações / revenda da API). */
export async function authenticate(req: FastifyRequest, _reply: FastifyReply) {
  const apiKey = req.headers['x-api-key'];
  if (typeof apiKey === 'string' && apiKey) {
    const [k] = await db
      .select()
      .from(schema.apiKeys)
      .where(and(eq(schema.apiKeys.keyHash, sha256(apiKey)), isNull(schema.apiKeys.revokedAt)));
    if (!k) throw new AppError(401, 'API key inválida', 'unauthorized');
    req.auth = { tenantId: k.tenantId, role: 'admin', isSuperAdmin: false, via: 'apikey', emailVerified: true };
    void db.update(schema.apiKeys).set({ lastUsedAt: new Date() }).where(eq(schema.apiKeys.id, k.id)).catch(() => {});
  } else {
    const h = req.headers.authorization ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!token) throw new AppError(401, 'Não autenticado', 'unauthorized');
    try {
      const c = await verifyAccessToken(token);
      req.auth = { tenantId: c.tid, userId: c.sub, role: c.role, isSuperAdmin: !!c.sa, via: 'jwt', emailVerified: !!c.ev };
    } catch {
      throw new AppError(401, 'Sessão expirada', 'token_expired');
    }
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
