import { jwtVerify, SignJWT } from 'jose';
import { env } from '../config/env.js';

const secret = new TextEncoder().encode(env.JWT_SECRET);
const ISSUER = 'sempraberto';
/** cada tipo de token tem a sua "audiência": um não serve no lugar do outro */
const AUD_PANEL = 'panel';
const AUD_GOOGLE = 'google-oauth';

export interface AccessClaims {
  sub: string;
  tid: string;
  role: 'owner' | 'admin' | 'agent';
  sa?: boolean;
  /** e-mail confirmado */
  ev?: boolean;
  /** "Entrar na conta": id do Admin do SaaS que está usando esta sessão */
  imp?: string;
  /** emitido em (segundos) */
  iat?: number;
  /** expira em (segundos) */
  exp?: number;
}

export async function signAccessToken(c: AccessClaims, ttl = '15m'): Promise<string> {
  return new SignJWT({ tid: c.tid, role: c.role, sa: c.sa ?? false, ev: c.ev ?? false, ...(c.imp ? { imp: c.imp } : {}) })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(c.sub)
    .setIssuedAt()
    .setExpirationTime(ttl)
    .setIssuer(ISSUER)
    .setAudience(AUD_PANEL)
    .sign(secret);
}

export async function verifyAccessToken(token: string): Promise<AccessClaims> {
  const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, audience: AUD_PANEL, algorithms: ['HS256'] });
  return {
    sub: String(payload.sub),
    tid: String(payload.tid),
    role: payload.role as AccessClaims['role'],
    sa: !!payload.sa,
    ev: !!payload.ev,
    ...(typeof payload.imp === 'string' ? { imp: payload.imp } : {}),
    iat: payload.iat,
    exp: payload.exp,
  };
}

/** token curto e assinado para o "state" do OAuth do Google (preso ao navegador por um cookie, ver google/routes) */
export async function signState(data: Record<string, string>): Promise<string> {
  return new SignJWT(data).setProtectedHeader({ alg: 'HS256' }).setIssuer(ISSUER).setAudience(AUD_GOOGLE).setExpirationTime('10m').sign(secret);
}
export async function verifyState(token: string): Promise<Record<string, string>> {
  const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, audience: AUD_GOOGLE, algorithms: ['HS256'] });
  return payload as Record<string, string>;
}
