import { createHash } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { env } from '../../config/env.js';
import { redis } from '../redis.js';
import { EfiConnectionError, EfiError } from './errors.js';
import { chargesUrl, credential, environment, pixUrl, tlsCredentials } from './settings.js';

/**
 * Cliente da API da Efí Bank (OAuth 2.0 "client credentials" com o Client ID e o Client Secret de
 * uma aplicação da Efí, que funciona também para contas sem CNPJ):
 *
 * - API Cobranças (https://dev.efipay.com.br/docs/api-cobrancas): boleto com QR Code Pix ("Bolix"),
 *   os avisos dele (um token enviado para a notification_url da cobrança) e o status.
 * - API Pix (https://dev.efipay.com.br/docs/api-pix), padrão do Banco Central: cobranças com
 *   vencimento ("cobv") e o webhook da chave Pix. Toda chamada, o token incluído, vai com o
 *   certificado da aplicação (TLS mútuo).
 *
 * Sem SDK da Efí: só node:https, como no cliente do VieiraTechnologyCoolify.
 */
export type EfiApi = 'charges' | 'pix';

const DUE_CHARGES = '/v2/cobv';

interface Answer {
  status: number;
  body: unknown;
}

/** Chamada HTTP com JSON (ou formulário), com o certificado quando for a API Pix. */
function call(url: string, method: string, opts: { headers?: Record<string, string>; body?: unknown; tls?: { cert: string; key: string } | null }): Promise<Answer> {
  const u = new URL(url);
  const payload = opts.body === undefined ? undefined : JSON.stringify(opts.body);
  const headers: Record<string, string> = { accept: 'application/json', ...(opts.headers ?? {}) };
  if (payload !== undefined) {
    headers['content-type'] = 'application/json';
    headers['content-length'] = String(Buffer.byteLength(payload));
  }
  const lib = u.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      u,
      { method, headers, timeout: env.EFI_TIMEOUT_MS, ...(u.protocol === 'https:' && opts.tls ? { cert: opts.tls.cert, key: opts.tls.key } : {}) },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let body: unknown = text;
          try {
            body = text ? JSON.parse(text) : null;
          } catch {
            /* resposta sem JSON */
          }
          resolve({ status: res.statusCode ?? 0, body });
        });
      },
    );
    req.on('timeout', () => req.destroy(Object.assign(new Error(`sem resposta da Efí em ${env.EFI_TIMEOUT_MS} ms`), { code: 'RESPONSE_TIMEOUT' })));
    req.on('error', (err) => reject(new EfiConnectionError(err.message, (err as NodeJS.ErrnoException).code ?? null)));
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

/**
 * Repete em falha de rede (2 tentativas a mais, 500 ms de intervalo). O que cria uma cobrança
 * (idempotent: false) só repete quando a chamada com certeza não saiu: uma resposta perdida
 * depois de a Efí criar a cobrança viraria uma cobrança duplicada.
 */
async function callWithRetry(url: string, method: string, opts: Parameters<typeof call>[2], idempotent = true): Promise<Answer> {
  for (let i = 0; ; i++) {
    try {
      return await call(url, method, opts);
    } catch (err) {
      if (!(err instanceof EfiConnectionError) || i >= 2 || (!idempotent && !err.neverSent)) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

export async function tokenCacheKey(api: EfiApi): Promise<string> {
  const id = (await credential('client_id')) ?? '';
  return `efi:token:${createHash('sha1').update(`${await environment()}|${id}|${api}`).digest('hex')}`;
}

export async function forgetTokens(): Promise<void> {
  await redis.del(await tokenCacheKey('charges'), await tokenCacheKey('pix'));
}

export interface TokenAnswer {
  access_token: string;
  scope?: string;
  expires_in?: number;
}

/** Pede um token novo da API (a Pix com o certificado) e guarda. */
export async function authorize(api: EfiApi): Promise<TokenAnswer> {
  const id = (await credential('client_id')) ?? '';
  const secret = (await credential('client_secret')) ?? '';
  const basic = 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64');
  let answer: Answer;
  if (api === 'pix') {
    const tls = await tlsCredentials();
    if (!tls) throw new EfiError('O certificado da aplicação da Efí não está configurado.');
    answer = await callWithRetry(`${await pixUrl()}/oauth/token`, 'POST', { headers: { authorization: basic }, body: { grant_type: 'client_credentials' }, tls });
  } else {
    answer = await callWithRetry(`${await chargesUrl()}/v1/authorize`, 'POST', { headers: { authorization: basic }, body: { grant_type: 'client_credentials' } });
  }
  const body = (answer.body ?? {}) as TokenAnswer;
  if (answer.status >= 400 || !body.access_token) {
    throw EfiError.fromResponse(api === 'pix' ? 'A autenticação da API Pix da Efí' : 'A autenticação da API Cobranças da Efí', answer.status, answer.body);
  }
  await redis.set(await tokenCacheKey(api), body.access_token, 'EX', Math.max(60, (body.expires_in ?? 600) - 60));
  return body;
}

export async function token(api: EfiApi, fresh = false): Promise<string> {
  if (!fresh) {
    const cached = await redis.get(await tokenCacheKey(api));
    if (cached) return cached;
  }
  return (await authorize(api)).access_token;
}

interface RequestOptions {
  headers?: Record<string, string>;
  /** false para o que cria cobrança: não repete sozinho depois de a chamada sair */
  idempotent?: boolean;
  retried?: boolean;
}

/** Chamada autenticada; num 401 renova o token uma vez (o 401 é do token: a Efí não criou nada). */
export async function request<T = unknown>(api: EfiApi, method: string, path: string, body?: unknown, o: RequestOptions = {}): Promise<T> {
  const base = api === 'pix' ? await pixUrl() : await chargesUrl();
  const tls = api === 'pix' ? await tlsCredentials() : null;
  const answer = await callWithRetry(base + path, method, { headers: { authorization: `Bearer ${await token(api)}`, ...(o.headers ?? {}) }, body, tls }, o.idempotent ?? true);
  if (answer.status === 401 && !o.retried) {
    await token(api, true);
    return request<T>(api, method, path, body, { ...o, retried: true });
  }
  if (answer.status >= 400) throw EfiError.fromResponse(`A Efí (${method} ${path})`, answer.status, answer.body);
  return answer.body as T;
}

// ---------- API Cobranças: boleto com Pix ----------

export interface BoletoData {
  charge_id: number | string;
  status?: string;
  barcode?: string;
  pix?: { qrcode?: string; qrcode_image?: string };
  link?: string;
  billet_link?: string;
  pdf?: { charge?: string };
  total?: number;
  payment?: Record<string, unknown>;
  [k: string]: unknown;
}

/** Emite um boleto com QR Code Pix de uma vez (one-step). */
export async function createBoleto(payload: Record<string, unknown>): Promise<BoletoData> {
  const r = await request<{ data?: BoletoData }>('charges', 'POST', '/v1/charge/one-step', payload, { idempotent: false });
  if (!r?.data?.charge_id) throw new EfiError('A Efí não devolveu o número da cobrança (charge_id).');
  return r.data;
}

export async function charge(chargeId: string): Promise<BoletoData> {
  return ((await request<{ data?: BoletoData }>('charges', 'GET', `/v1/charge/${encodeURIComponent(chargeId)}`))?.data ?? {}) as BoletoData;
}

export interface ListedCharge {
  id?: number | string;
  charge_id?: number | string;
  status?: string;
  custom_id?: string | null;
  total?: number;
  created_at?: string;
  [k: string]: unknown;
}

/**
 * Boletos com o nosso número de fatura (custom_id) criados desde `since` (listagem da API
 * Cobranças, ainda em beta na Efí). Serve para achar um boleto criado numa chamada cuja resposta
 * se perdeu.
 */
export async function chargesByCustomId(customId: string, since: Date): Promise<ListedCharge[]> {
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const until = new Date(Date.now() + 86_400_000);
  const q = new URLSearchParams({ charge_type: 'billet', custom_id: customId, begin_date: day(new Date(since.getTime() - 86_400_000)), end_date: day(until), limit: '100' });
  const r = await request<{ data?: unknown[] }>('charges', 'GET', `/v1/charges?${q}`);
  return (Array.isArray(r?.data) ? r.data : [])
    .filter((x): x is ListedCharge => !!x && typeof x === 'object')
    .filter((c) => String(c.custom_id ?? '') === customId);
}

export async function cancelCharge(chargeId: string): Promise<void> {
  await request('charges', 'PUT', `/v1/charge/${encodeURIComponent(chargeId)}/cancel`);
}

/** Dá baixa no boleto ("settled"): é como a homologação confirma um pagamento. */
export async function settleCharge(chargeId: string): Promise<void> {
  await request('charges', 'PUT', `/v1/charge/${encodeURIComponent(chargeId)}/settle`);
}

export interface ChargeChange {
  identifiers?: { charge_id?: number | string };
  status?: { current?: string; previous?: string | null };
  value?: number;
  [k: string]: unknown;
}

/** Mudanças das cobranças por trás de um token de notificação (o POST que a Efí manda). */
export async function notification(tokenValue: string): Promise<ChargeChange[]> {
  const r = await request<{ data?: unknown[] }>('charges', 'GET', `/v1/notification/${encodeURIComponent(tokenValue)}`);
  return (Array.isArray(r?.data) ? r.data : []).filter((x): x is ChargeChange => !!x && typeof x === 'object');
}

// ---------- API Pix: cobrança com vencimento ----------

export interface DueCharge {
  txid?: string;
  status?: string;
  pixCopiaECola?: string;
  pix?: { valor?: string; horario?: string; endToEndId?: string }[];
  [k: string]: unknown;
}

/** Cria a cobrança Pix com vencimento "txid" (26 a 35 letras e números). */
export async function createDueCharge(txid: string, payload: Record<string, unknown>): Promise<DueCharge> {
  const c = await request<DueCharge>('pix', 'PUT', `${DUE_CHARGES}/${encodeURIComponent(txid)}`, payload, { idempotent: false });
  if (!c?.pixCopiaECola) throw new EfiError('A Efí não devolveu o código Pix (pixCopiaECola).');
  return c;
}

export async function dueCharge(txid: string): Promise<DueCharge> {
  return (await request<DueCharge>('pix', 'GET', `${DUE_CHARGES}/${encodeURIComponent(txid)}`)) ?? {};
}

export async function cancelDueCharge(txid: string): Promise<void> {
  await request('pix', 'PATCH', `${DUE_CHARGES}/${encodeURIComponent(txid)}`, { status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR' });
}

/**
 * Os avisos de Pix da chave vão para "{url}/pix". A Efí só chamaria um servidor que pede o
 * certificado dela; "x-skip-mtls-checking" desliga isso, porque os avisos são autenticados pelo
 * token secreto da URL e as cobranças são sempre lidas de novo.
 */
export async function registerPixWebhook(key: string, url: string): Promise<void> {
  await request('pix', 'PUT', `/v2/webhook/${encodeURIComponent(key)}`, { webhookUrl: url }, { headers: { 'x-skip-mtls-checking': 'true' } });
}
