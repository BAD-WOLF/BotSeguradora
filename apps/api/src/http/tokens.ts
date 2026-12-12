import { jwtVerify, SignJWT } from 'jose';
import { env } from '../config/env.js';

const secret = new TextEncoder().encode(env.JWT_SECRET);

export interface AccessClaims {
  sub: string;
  tid: string;
  role: 'owner' | 'admin' | 'agent';
  sa?: boolean;
  /** e-mail confirmado */
  ev?: boolean;
}

export async function signAccessToken(c: AccessClaims, ttl = '15m'): Promise<string> {
  return new SignJWT({ tid: c.tid, role: c.role, sa: c.sa ?? false, ev: c.ev ?? false })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(c.sub)
    .setIssuedAt()
    .setExpirationTime(ttl)
    .setIssuer('sempraberto')
    .sign(secret);
}

export async function verifyAccessToken(token: string): Promise<AccessClaims> {
  const { payload } = await jwtVerify(token, secret, { issuer: 'sempraberto' });
  return { sub: String(payload.sub), tid: String(payload.tid), role: payload.role as AccessClaims['role'], sa: !!payload.sa, ev: !!payload.ev };
}

/** token curto e assinado para o "state" do OAuth do Google */
export async function signState(data: Record<string, string>): Promise<string> {
  return new SignJWT(data).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('10m').sign(secret);
}
export async function verifyState(token: string): Promise<Record<string, string>> {
  const { payload } = await jwtVerify(token, secret);
  return payload as Record<string, string>;
}
