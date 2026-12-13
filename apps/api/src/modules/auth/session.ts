import type { FastifyReply } from 'fastify';
import { isProd } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { signAccessToken } from '../../http/tokens.js';
import { randomToken, sha256 } from '../../lib/crypto.js';

export const REFRESH_DAYS = 30;
export const COOKIE = 'ab_refresh';
/** "Entrar na conta" de um cliente dura no máximo isto (depois é preciso entrar de novo pelo Admin) */
export const IMPERSONATION_HOURS = 2;

/**
 * Abre uma sessão: access token curto + refresh token rotativo num cookie httpOnly.
 * impersonatorId: o Admin do SaaS usando a conta deste usuário ("Entrar na conta"); a sessão
 * leva essa marca a cada renovação e não passa de expiresAt.
 */
export async function issueSession(reply: FastifyReply, user: typeof schema.users.$inferSelect, opts: { impersonatorId?: string | null; expiresAt?: Date } = {}) {
  const imp = opts.impersonatorId ?? undefined;
  const accessToken = await signAccessToken({ sub: user.id, tid: user.tenantId, role: user.role, sa: imp ? false : user.isSuperAdmin, ev: !!user.emailVerifiedAt || !!imp, imp });
  const refresh = randomToken(48);
  const expiresAt = opts.expiresAt ?? new Date(Date.now() + REFRESH_DAYS * 86400_000);
  await db.insert(schema.refreshTokens).values({ userId: user.id, tokenHash: sha256(refresh), expiresAt, impersonatorId: imp ?? null });
  reply.setCookie(COOKIE, refresh, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: Math.max(60, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
  });
  return {
    accessToken,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId,
      isSuperAdmin: imp ? false : user.isSuperAdmin,
      emailVerifiedAt: user.emailVerifiedAt ?? (imp ? new Date(0) : null),
      guideSeenAt: user.guideSeenAt,
    },
  };
}
