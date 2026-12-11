import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { signState, verifyState } from '../../http/tokens.js';
import { docs, parse } from '../../http/zod.js';
import { encrypt } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import { assertFeature } from '../billing/plans.js';
import { calendarFor, googleEnabled, oauthClient, SCOPES } from './google.js';

export default async function googleRoutes(app: FastifyInstance) {
  const guard = { preHandler: [authenticate, requireRole('owner', 'admin')] };

  app.get('/google/status', { preHandler: authenticate, ...docs({ tags: ['google'], summary: 'Status da integração com o Google Agenda' }) }, async (req) => {
    const [gi] = await db.select().from(schema.googleIntegrations).where(eq(schema.googleIntegrations.tenantId, req.auth.tenantId));
    return { available: googleEnabled(), connected: !!gi, email: gi?.email ?? null, defaultCalendarId: gi?.defaultCalendarId ?? null };
  });

  app.post('/google/connect', { ...guard, ...docs({ tags: ['google'], summary: 'Gera a URL de autorização OAuth' }) }, async (req) => {
    if (!googleEnabled()) throw new AppError(501, 'Integração Google não configurada no servidor');
    await assertFeature(req.auth.tenantId, 'googleCalendar');
    const state = await signState({ tid: req.auth.tenantId });
    const url = oauthClient().generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: SCOPES, state, include_granted_scopes: true });
    return { url };
  });

  // callback público (o Google redireciona o navegador para cá)
  app.get('/google/callback', { schema: { hide: true } }, async (req, reply) => {
    const q = parse(z.object({ code: z.string().optional(), state: z.string(), error: z.string().optional() }), req.query);
    if (q.error || !q.code) return reply.redirect(`${env.WEB_URL}/settings?google=error`);
    const { tid } = await verifyState(q.state);
    const client = oauthClient();
    const { tokens } = await client.getToken(q.code);
    if (!tokens.refresh_token) return reply.redirect(`${env.WEB_URL}/settings?google=norefresh`);
    let email: string | null = null;
    if (tokens.id_token) {
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: env.GOOGLE_CLIENT_ID });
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
