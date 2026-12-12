import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env, isProd } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { signState, verifyState } from '../../http/tokens.js';
import { docs, parse } from '../../http/zod.js';
import { encrypt, randomToken, safeEqual, sha256 } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import { assertFeature } from '../billing/plans.js';
import { calendarFor, googleCredentials, googleEnabled, oauthClient, SCOPES } from './google.js';

const GOOGLE_COOKIE = 'g_oauth';

export default async function googleRoutes(app: FastifyInstance) {
  const guard = { preHandler: [authenticate, requireRole('owner', 'admin')] };

  app.get('/google/status', { preHandler: authenticate, ...docs({ tags: ['google'], summary: 'Status da integração com o Google Agenda' }) }, async (req) => {
    const [gi] = await db.select().from(schema.googleIntegrations).where(eq(schema.googleIntegrations.tenantId, req.auth.tenantId));
    return { available: await googleEnabled(), connected: !!gi, email: gi?.email ?? null, defaultCalendarId: gi?.defaultCalendarId ?? null };
  });

  app.post('/google/connect', { ...guard, ...docs({ tags: ['google'], summary: 'Gera a URL de autorização OAuth' }) }, async (req, reply) => {
    if (!(await googleEnabled())) throw new AppError(501, 'A integração com o Google Agenda ainda não foi configurada (Admin do SaaS > Google Agenda).');
    await assertFeature(req.auth.tenantId, 'googleCalendar');
    // o "state" fica preso a este navegador (cookie): um link de autorização gerado por outra pessoa
    // não consegue ligar a agenda Google de quem clicou à empresa dela
    const nonce = randomToken(24);
    reply.setCookie(GOOGLE_COOKIE, nonce, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/api/google', maxAge: 600 });
    const state = await signState({ tid: req.auth.tenantId, uid: req.auth.userId ?? '', n: sha256(nonce) });
    const url = (await oauthClient()).generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: SCOPES, state, include_granted_scopes: true });
    return { url };
  });

  // callback público (o Google redireciona o navegador para cá)
  app.get('/google/callback', { schema: { hide: true } }, async (req, reply) => {
    const q = parse(z.object({ code: z.string().optional(), state: z.string(), error: z.string().optional() }), req.query);
    if (q.error || !q.code) return reply.redirect(`${env.WEB_URL}/settings?google=error`);
    let tid: string | undefined;
    try {
      const st = await verifyState(q.state);
      const cookieNonce = req.cookies[GOOGLE_COOKIE];
      if (!cookieNonce || !st.n || !safeEqual(sha256(cookieNonce), st.n)) throw new Error('state de outro navegador');
      tid = st.tid;
    } catch {
      return reply.redirect(`${env.WEB_URL}/settings?google=error`);
    }
    reply.clearCookie(GOOGLE_COOKIE, { path: '/api/google' });
    const client = await oauthClient();
    const { tokens } = await client.getToken(q.code);
    if (!tokens.refresh_token) return reply.redirect(`${env.WEB_URL}/settings?google=norefresh`);
    let email: string | null = null;
    if (tokens.id_token) {
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: (await googleCredentials())?.clientId });
      email = ticket.getPayload()?.email ?? null;
    }
    await db
      .insert(schema.googleIntegrations)
      .values({ tenantId: tid!, email, refreshTokenEnc: encrypt(tokens.refresh_token) })
      .onConflictDoUpdate({ target: schema.googleIntegrations.tenantId, set: { email, refreshTokenEnc: encrypt(tokens.refresh_token) } });
    return reply.redirect(`${env.WEB_URL}/settings?google=ok`);
  });

  app.get('/google/calendars', { ...guard, ...docs({ tags: ['google'], summary: 'Agendas da conta conectada' }) }, async (req) => {
    const cal = await calendarFor(req.auth.tenantId);
    if (!cal) return [];
    const res = await cal.api.calendarList.list({ minAccessRole: 'writer' });
    return (res.data.items ?? []).map((c) => ({ id: c.id, name: c.summary, primary: !!c.primary }));
  });

  const Def = z.object({ defaultCalendarId: z.string().min(1) });
  app.patch('/google', { ...guard, ...docs({ tags: ['google'], summary: 'Agenda padrão', body: Def }) }, async (req) => {
    const b = parse(Def, req.body);
    await db.update(schema.googleIntegrations).set(b).where(eq(schema.googleIntegrations.tenantId, req.auth.tenantId));
    return { ok: true };
  });

  app.delete('/google', { ...guard, ...docs({ tags: ['google'], summary: 'Desconectar Google' }) }, async (req) => {
    await db.delete(schema.googleIntegrations).where(eq(schema.googleIntegrations.tenantId, req.auth.tenantId));
    return { ok: true };
  });
}
