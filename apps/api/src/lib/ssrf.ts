import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const PRIVATE = [
  /^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^::1$/, /^fc/i, /^fd/i, /^fe80/i, /^::ffff:(127|10|192\.168|169\.254)\./i,
];

/** Bloqueia URLs para redes internas (proteção contra SSRF em webhooks e ação http.request). */
export async function assertPublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Protocolo não permitido');
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') throw new Error('Use HTTPS');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (process.env.NODE_ENV === 'production' && addrs.some((a) => PRIVATE.some((r) => r.test(a)))) {
    throw new Error('Destino não permitido');
  }
  return url;
}
