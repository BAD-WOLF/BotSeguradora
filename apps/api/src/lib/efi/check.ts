import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';
import { getSetting, putSetting } from '../platform-settings.js';
import { authorize, forgetTokens, registerPixWebhook } from './client.js';
import { EfiConnectionError, EfiError } from './errors.js';
import { certificateInfo, credential, environment, pixKey, tlsCredentials, webhookUrl, type EfiEnvironment } from './settings.js';

/**
 * Teste de conexão do ambiente da Efí em uso, uma forma de pagamento por vez, em palavras que o
 * dono consegue seguir: o que falhou, por quê e como resolver.
 *
 * - Boleto (API Cobranças): o Client ID e o Client Secret.
 * - Pix (API Pix): as mesmas credenciais, o certificado do ambiente (TLS mútuo) e os escopos da aplicação.
 * - Avisos de pagamento (webhook da chave Pix): só para um painel que a Efí alcança (HTTPS público);
 *   sem eles, as faturas abertas são conferidas na Efí, então nunca bloqueiam o Pix.
 *
 * O último resultado de cada ambiente fica guardado com uma assinatura das credenciais testadas:
 * o painel mostra o mesmo estado depois de recarregar e avisa quando as credenciais mudaram.
 */
export type Status = 'ok' | 'warning' | 'failed' | 'missing' | 'skipped';
export interface Item {
  status: Status;
  title: string;
  detail: string | null;
  fix: string | null;
}
export interface CheckResult {
  environment: EfiEnvironment;
  checkedAt: string;
  signature: string;
  level: 'ok' | 'warning' | 'failed' | 'missing';
  boleto: Item;
  pix: Item;
  webhook: Item;
  stale?: boolean;
}

/** Escopos Pix das cobranças com vencimento, as únicas cobranças Pix que a plataforma emite. */
export const CHARGE_SCOPES = ['cobv.write', 'cobv.read'];
/** Escopos Pix do webhook da chave. */
export const WEBHOOK_SCOPES = ['webhook.write', 'webhook.read'];

const item = (status: Status, title: string, detail: string | null = null, fix: string | null = null): Item => ({ status, title, detail, fix });
export const environmentLabel = (e: EfiEnvironment) => (e === 'sandbox' ? 'Homologação' : 'Produção');

/** Por que a Efí não consegue chamar este endereço; null quando consegue (host público com HTTPS). */
export function unreachableReason(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'um endereço inválido';
  }
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || !host.includes('.') && !host.includes(':') || /\.(localhost|local|test|internal|lan|home\.arpa)$/.test(host)) return 'um endereço local';
  if (/^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host === '::1' || /^f[cd]/.test(host)) return 'um endereço privado';
  if (u.protocol !== 'https:') return 'sem HTTPS';
  return null;
}

async function signature(e: EfiEnvironment): Promise<string> {
  const parts = await Promise.all((['client_id', 'client_secret', 'certificate', 'private_key', 'pix_key'] as const).map((k) => credential(k, e)));
  // o endereço da API entra: mudou o domínio, o aviso de Pix precisa ser registrado de novo
  return createHash('sha256').update([e, ...parts.map((p) => p ?? ''), env.API_URL.replace(/\/$/, '')].join('|')).digest('hex').slice(0, 24);
}

const credentialsFix = (label: string) =>
  `Em Efí > API > Aplicações, copie de novo o Client ID e o Client Secret de ${label} (cada ambiente tem os seus) e salve aqui.`;

function failure(e: EfiError, label: string): Item {
  return item('failed', `A Efí recusou a chamada (HTTP ${e.status ?? '?'}).`, e.message, `Confira se as credenciais e o certificado são de ${label} e da mesma conta Efí.`);
}

const noAnswer = (e: Error) => item('failed', 'Sem resposta da Efí.', e.message, 'Confira a conexão do servidor com a internet e teste de novo em alguns minutos.');

async function checkBoleto(label: string): Promise<Item> {
  if (!(await credential('client_id')) || !(await credential('client_secret'))) {
    return item('missing', 'Não configurado: preencha o Client ID e o Client Secret da aplicação.');
  }
  try {
    await authorize('charges');
    return item('ok', 'Conectado: as faturas podem ser cobradas por boleto.');
  } catch (e) {
    if (e instanceof EfiError) return e.status === 401 || e.status === 403 ? item('failed', `A Efí recusou o Client ID e o Client Secret (HTTP ${e.status}).`, e.message, credentialsFix(label)) : failure(e, label);
    if (e instanceof EfiConnectionError) return noAnswer(e);
    throw e;
  }
}

async function checkPix(label: string, boleto: Item): Promise<[Item, string[] | null]> {
  const missing = [
    !(await credential('client_id')) && 'o Client ID',
    !(await credential('client_secret')) && 'o Client Secret',
    !(await tlsCredentials()) && 'o certificado (.p12)',
    !(await pixKey()) && 'a chave Pix',
  ].filter(Boolean);
  if (missing.length) return [item('missing', `Não configurado: para cobrar por Pix, preencha ${missing.join(', ')}.`), null];
  const cert = await certificateInfo();
  const newCertificate = `Em Efí > API > Meus certificados, crie um certificado de ${label} e envie aqui.`;
  if (cert?.expired) return [item('failed', `O certificado de ${label} venceu em ${new Date(cert.validTo).toLocaleDateString('pt-BR')}.`, null, newCertificate), null];
  if (cert?.notYetValid) return [item('failed', `O certificado de ${label} só vale a partir de ${new Date(cert.validFrom).toLocaleString('pt-BR')}.`, null, newCertificate), null];
  let answer;
  try {
    answer = await authorize('pix');
  } catch (e) {
    if (e instanceof EfiError) {
      if (e.status === null) return [item('failed', e.message, null, newCertificate), null];
      if (e.status === 401) return [item('failed', `A Efí recusou o Client ID e o Client Secret na API Pix (HTTP 401).`, e.message, credentialsFix(label)), null];
      if (e.status === 403) {
        return [
          item(
            'failed',
            `A Efí recusou o certificado de ${label} (HTTP 403).`,
            e.message,
            boleto.status === 'ok'
              ? `O Client ID e o Client Secret estão certos (o boleto conectou), então o problema é o certificado: em Efí > API > Meus certificados, crie um certificado de ${label} (o de Homologação não serve em Produção, nem o contrário) e envie aqui. Se ele já é de ${label}, confira se a aplicação tem a API Pix ligada em ${label}.`
              : `Confira se o certificado, o Client ID e o Client Secret são todos de ${label} e da mesma conta Efí, e se a aplicação tem a API Pix ligada em ${label}.`,
          ),
          null,
        ];
      }
      return [failure(e, label), null];
    }
    if (e instanceof EfiConnectionError) {
      if (/SSL|certificate|private key|EPROTO|ssl3|tlsv1|bad decrypt/i.test(e.message)) {
        return [item('failed', 'Não foi possível usar o certificado para conectar na Efí.', e.message, `Envie de novo o certificado (.p12) de ${label}; se ele tem senha, preencha a senha também.`), null];
      }
      return [noAnswer(e), null];
    }
    throw e;
  }
  const scopes = typeof answer.scope === 'string' ? answer.scope.split(/\s+/).filter(Boolean) : null;
  const absent = scopes ? CHARGE_SCOPES.filter((s) => !scopes.includes(s)) : [];
  if (absent.length) {
    return [
      item('failed', `A aplicação não pode criar cobranças Pix: os escopos ${absent.join(', ')} não estão ligados.`, null, `Em Efí > API > Aplicações > sua aplicação > Editar, ligue na API Pix as "Cobranças com vencimento" (cobv.write e cobv.read) de ${label} e teste de novo.`),
      scopes,
    ];
  }
  const detail = cert ? `Certificado emitido para ${cert.subject}, válido até ${new Date(cert.validTo).toLocaleDateString('pt-BR')}.` : null;
  return [item('ok', 'Conectado: as faturas podem ser cobradas por Pix.', detail), scopes];
}

async function checkWebhook(label: string, pix: Item, scopes: string[] | null): Promise<Item> {
  if (pix.status !== 'ok') return item('skipped', 'Os avisos de pagamento esperam a conexão do Pix.');
  const meanwhile = 'Enquanto isso, as faturas abertas são conferidas na Efí a cada 15 minutos, e a cada 20 segundos enquanto o cliente olha uma delas.';
  const url = await webhookUrl();
  const reason = unreachableReason(url);
  if (reason) {
    return item(
      'skipped',
      'Avisos de pagamento desligados neste endereço.',
      `A Efí só avisa pagamentos para um endereço público com HTTPS, e a API está em ${env.API_URL} (${reason}).`,
      `Nada a fazer enquanto testa. ${meanwhile} Em produção, com o domínio público, "Salvar e conectar" registra os avisos.`,
    );
  }
  const absent = scopes ? WEBHOOK_SCOPES.filter((s) => !scopes.includes(s)) : [];
  if (absent.length) {
    return item('warning', `Avisos de pagamento desligados: os escopos ${absent.join(', ')} não estão ligados.`, null, `Em Efí > API > Aplicações > sua aplicação > Editar, ligue os "Webhooks" (webhook.write e webhook.read) da API Pix em ${label}. ${meanwhile}`);
  }
  try {
    await registerPixWebhook((await pixKey())!, url);
  } catch (e) {
    if (e instanceof EfiError) {
      return item('warning', 'A Efí não aceitou o endereço dos avisos de pagamento.', e.message, `Confira se ${new URL(url).host} responde por HTTPS pela internet (certificado válido, sem firewall na frente) e teste de novo. ${meanwhile}`);
    }
    if (e instanceof EfiConnectionError) return item('warning', 'Sem resposta da Efí.', e.message, meanwhile);
    throw e;
  }
  await putSetting('efi.webhook_registered_at', new Date().toISOString());
  return item('ok', 'Avisos de pagamento registrados: a Efí avisa assim que um Pix é pago.', url.replace(/\/[^/]+$/, '/•••') + '/pix');
}

/** ok: o que está configurado funciona; warning: algo configurado falhou mas uma forma funciona; failed: nenhuma funciona. */
function level(r: Pick<CheckResult, 'boleto' | 'pix' | 'webhook'>): CheckResult['level'] {
  const all = [r.boleto, r.pix, r.webhook];
  const works = r.boleto.status === 'ok' || r.pix.status === 'ok';
  if (all.every((i) => i.status === 'missing' || i.status === 'skipped')) return 'missing';
  if (!works) return 'failed';
  return all.some((i) => i.status === 'failed' || i.status === 'warning') ? 'warning' : 'ok';
}

export async function runCheck(): Promise<CheckResult> {
  const e = await environment();
  const label = environmentLabel(e);
  await forgetTokens();
  const boleto = await checkBoleto(label);
  const [pix, scopes] = await checkPix(label, boleto);
  const webhook = await checkWebhook(label, pix, scopes);
  const result: CheckResult = { environment: e, checkedAt: new Date().toISOString(), signature: await signature(e), boleto, pix, webhook, level: 'ok' };
  result.level = level(result);
  await putSetting(`efi.check.${e}`, JSON.stringify(result));
  return result;
}

/** Último teste de um ambiente, com "stale" quando as credenciais mudaram depois dele. */
export async function lastCheck(e: EfiEnvironment): Promise<CheckResult | null> {
  const raw = await getSetting(`efi.check.${e}`);
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as CheckResult;
    r.stale = r.signature !== (await signature(e));
    return r;
  } catch {
    return null;
  }
}
