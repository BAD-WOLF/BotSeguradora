import { calendar as gcal, type calendar_v3 } from '@googleapis/calendar';
import { eq } from 'drizzle-orm';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { decrypt } from '../../lib/crypto.js';
import { redis } from '../../lib/redis.js';
import type { Interval } from '../scheduling/slots.js';

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
  'openid',
  'email',
];

export const googleEnabled = () => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

export function oauthClient(): OAuth2Client {
  return new OAuth2Client({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: `${env.API_URL}/api/google/callback`,
  });
}

export async function calendarFor(tenantId: string): Promise<{ api: calendar_v3.Calendar; defaultCalendarId: string } | null> {
  if (!googleEnabled()) return null;
  const [gi] = await db.select().from(schema.googleIntegrations).where(eq(schema.googleIntegrations.tenantId, tenantId));
  if (!gi) return null;
  const auth = oauthClient();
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
