import { calendar as gcal, type calendar_v3 } from '@googleapis/calendar';
import { eq } from 'drizzle-orm';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { decrypt } from '../../lib/crypto.js';
import { getSetting } from '../../lib/platform-settings.js';
import { redis } from '../../lib/redis.js';
import type { Interval } from '../scheduling/slots.js';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
  'openid',
  'email',
];

/** Endereço de retorno que vai no cliente OAuth do Google Cloud. */
export const googleRedirectUri = () => `${env.API_URL}/api/google/callback`;

export type GoogleSource = 'tenant' | 'admin' | 'env';

/** Cliente OAuth próprio da empresa (configurado por ela ou pelo Admin do SaaS na conta dela). */
export async function tenantGoogleClient(tenantId: string): Promise<{ clientId: string; clientSecret: string } | null> {
  const [row] = await db.select().from(schema.googleClients).where(eq(schema.googleClients.tenantId, tenantId));
  if (!row) return null;
  try {
    return { clientId: row.clientId, clientSecret: decrypt(row.clientSecretEnc) };
  } catch {
    return null; // criptografado com outra chave: como se não houvesse
  }
}

/**
 * Credenciais do cliente OAuth, nesta ordem:
 *  1. o cliente próprio da empresa (tenantId), se ela tiver um;
 *  2. o da plataforma, salvo no Admin do SaaS (criptografado, vale sem reiniciar nada);
 *  3. as variáveis GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.
 */
export async function googleCredentials(tenantId?: string): Promise<{ clientId: string; clientSecret: string; source: GoogleSource } | null> {
  if (tenantId) {
    const own = await tenantGoogleClient(tenantId);
    if (own) return { ...own, source: 'tenant' };
  }
  const [id, secret] = await Promise.all([getSetting('google.client_id'), getSetting('google.client_secret')]);
  if (id && secret) return { clientId: id, clientSecret: secret, source: 'admin' };
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) return { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, source: 'env' };
  return null;
}

export const googleEnabled = async (tenantId?: string) => (await googleCredentials(tenantId)) !== null;

export async function oauthClient(tenantId?: string): Promise<OAuth2Client> {
  const c = await googleCredentials(tenantId);
  return new OAuth2Client({ clientId: c?.clientId, clientSecret: c?.clientSecret, redirectUri: googleRedirectUri() });
}

export async function calendarFor(tenantId: string): Promise<{ api: calendar_v3.Calendar; defaultCalendarId: string } | null> {
  if (!(await googleEnabled(tenantId))) return null;
  const [gi] = await db.select().from(schema.googleIntegrations).where(eq(schema.googleIntegrations.tenantId, tenantId));
  if (!gi) return null;
  const auth = await oauthClient(tenantId);
  auth.setCredentials({ refresh_token: decrypt(gi.refreshTokenEnc) });
  return { api: gcal({ version: 'v3', auth }), defaultCalendarId: gi.defaultCalendarId };
}

/** Intervalos ocupados no Google Agenda (cache de 60s para não estourar cota). */
export async function googleBusy(tenantId: string, calendarIds: string[], from: Date, to: Date): Promise<Map<string, Interval[]>> {
  const result = new Map<string, Interval[]>();
  if (!calendarIds.length) return result;
  const key = `gbusy:${tenantId}:${calendarIds.sort().join(',')}:${from.toISOString()}:${to.toISOString()}`;
  const cached = await redis.get(key);
  if (cached) {
    for (const [k, v] of Object.entries(JSON.parse(cached) as Record<string, { start: string; end: string }[]>)) {
      result.set(k, v.map((i) => ({ start: new Date(i.start), end: new Date(i.end) })));
    }
    return result;
  }
  const cal = await calendarFor(tenantId);
  if (!cal) return result;
  try {
    const res = await cal.api.freebusy.query({
      requestBody: { timeMin: from.toISOString(), timeMax: to.toISOString(), items: calendarIds.map((id) => ({ id })) },
    });
    const raw: Record<string, { start: string; end: string }[]> = {};
    for (const [id, c] of Object.entries(res.data.calendars ?? {})) {
      raw[id] = (c.busy ?? []).map((b) => ({ start: b.start!, end: b.end! }));
      result.set(id, raw[id].map((i) => ({ start: new Date(i.start), end: new Date(i.end) })));
    }
    await redis.set(key, JSON.stringify(raw), 'EX', 60);
  } catch {
    // Google fora do ar não pode travar o agendamento: segue só com a agenda interna
  }
  return result;
}

/** Situação do Google Agenda de uma empresa (para o painel dela e para o Admin do SaaS). */
export async function googleStatus(tenantId: string) {
  const [[gi], own, creds, plan] = await Promise.all([
    db.select().from(schema.googleIntegrations).where(eq(schema.googleIntegrations.tenantId, tenantId)),
    db.select({ clientId: schema.googleClients.clientId, updatedAt: schema.googleClients.updatedAt }).from(schema.googleClients).where(eq(schema.googleClients.tenantId, tenantId)),
    googleCredentials(tenantId),
    import('../billing/plans.js').then((m) => m.hasFeature(tenantId, 'googleCalendar')),
  ]);
  return {
    available: !!creds,
    /** de onde vem o cliente OAuth: da própria empresa, da plataforma (Admin) ou do .env */
    source: creds?.source ?? null,
    ownClientId: own[0] ? `${own[0].clientId.slice(0, 16)}…${own[0].clientId.slice(-28)}` : null,
    planAllows: plan,
    redirectUri: googleRedirectUri(),
    connected: !!gi,
    email: gi?.email ?? null,
    defaultCalendarId: gi?.defaultCalendarId ?? null,
  };
}

/** Salva o cliente próprio. Trocar de cliente invalida a conexão antiga (o Google prende o acesso ao cliente). */
export async function saveTenantClient(tenantId: string, b: { clientId: string; clientSecret: string }, by?: string) {
  if (!b.clientId.endsWith('.apps.googleusercontent.com')) {
    const { AppError } = await import('../../lib/errors.js');
    throw new AppError(400, 'O ID do cliente termina em .apps.googleusercontent.com. Confira se copiou o campo certo.');
  }
  const { encrypt } = await import('../../lib/crypto.js');
  const [cur] = await db.select({ clientId: schema.googleClients.clientId }).from(schema.googleClients).where(eq(schema.googleClients.tenantId, tenantId));
  await db
    .insert(schema.googleClients)
    .values({ tenantId, clientId: b.clientId, clientSecretEnc: encrypt(b.clientSecret), updatedBy: by ?? null })
    .onConflictDoUpdate({ target: schema.googleClients.tenantId, set: { clientId: b.clientId, clientSecretEnc: encrypt(b.clientSecret), updatedBy: by ?? null, updatedAt: new Date() } });
  if (cur?.clientId !== b.clientId) await db.delete(schema.googleIntegrations).where(eq(schema.googleIntegrations.tenantId, tenantId));
}

export async function removeTenantClient(tenantId: string) {
  const [had] = await db.delete(schema.googleClients).where(eq(schema.googleClients.tenantId, tenantId)).returning({ t: schema.googleClients.tenantId });
  // a conexão feita com o cliente próprio não vale com o da plataforma
  if (had) await db.delete(schema.googleIntegrations).where(eq(schema.googleIntegrations.tenantId, tenantId));
}
