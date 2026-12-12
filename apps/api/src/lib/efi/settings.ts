import { execFile } from 'node:child_process';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { env } from '../../config/env.js';
import { randomToken } from '../crypto.js';
import { getSetting, putSetting } from '../platform-settings.js';
import { EfiError } from './errors.js';

const run = promisify(execFile);

/**
 * Credenciais da Efí Bank. O que o dono salvou no Admin do SaaS (criptografado no banco) vale mais
 * que as variáveis EFI_*.
 *
 * - API Cobranças (boleto com Pix): só o Client ID e o Client Secret da aplicação.
 * - API Pix (cobrança com vencimento, "cobv"): também o certificado da aplicação (TLS mútuo) e
 *   uma chave Pix da conta.
 *
 * A Efí dá a cada ambiente da aplicação (Produção e Homologação) o seu Client ID, Client Secret e
 * certificado: eles ficam guardados por ambiente ("efi.<ambiente>.<chave>"), então trocar de um
 * para o outro nunca mistura as credenciais. As variáveis EFI_* são do ambiente de EFI_ENVIRONMENT.
 */
export const PIX_PRODUCTION_URL = 'https://pix.api.efipay.com.br';
export const PIX_SANDBOX_URL = 'https://pix-h.api.efipay.com.br';
export const CHARGES_PRODUCTION_URL = 'https://cobrancas.api.efipay.com.br';
export const CHARGES_SANDBOX_URL = 'https://cobrancas-h.api.efipay.com.br';

export type EfiEnvironment = 'production' | 'sandbox';
export const ENVIRONMENTS: EfiEnvironment[] = ['production', 'sandbox'];
export const CREDENTIALS = ['client_id', 'client_secret', 'certificate', 'private_key', 'pix_key'] as const;
export type Credential = (typeof CREDENTIALS)[number];

const ENV_VALUES: Record<Credential, string | undefined> = {
  client_id: env.EFI_CLIENT_ID,
  client_secret: env.EFI_CLIENT_SECRET,
  certificate: env.EFI_CERTIFICATE,
  private_key: env.EFI_PRIVATE_KEY,
  pix_key: env.EFI_PIX_KEY,
};

export const normalizeEnv = (v: unknown): EfiEnvironment => (v === 'sandbox' ? 'sandbox' : 'production');

export async function environment(): Promise<EfiEnvironment> {
  return normalizeEnv((await getSetting('efi.environment')) ?? env.EFI_ENVIRONMENT);
}

export const isSandbox = async () => (await environment()) === 'sandbox';

/** Uma credencial de um ambiente: a salva no painel, ou a variável EFI_* quando as variáveis são desse ambiente. */
export async function credential(key: Credential, envName?: EfiEnvironment): Promise<string | null> {
  const e = envName ?? (await environment());
  const stored = await getSetting(`efi.${e}.${key}`);
  if (stored) return stored;
  if (normalizeEnv(env.EFI_ENVIRONMENT) !== e) return null;
  const v = ENV_VALUES[key];
  return v && v.trim() ? v.trim() : null;
}

export async function storeCredential(envName: EfiEnvironment, key: Credential, value: string | null): Promise<void> {
  await putSetting(`efi.${envName}.${key}`, value);
}

export async function pixUrl() {
  return env.EFI_PIX_URL ?? ((await isSandbox()) ? PIX_SANDBOX_URL : PIX_PRODUCTION_URL);
}
export async function chargesUrl() {
  return env.EFI_CHARGES_URL ?? ((await isSandbox()) ? CHARGES_SANDBOX_URL : CHARGES_PRODUCTION_URL);
}

/** Boletos podem ser emitidos (API Cobranças). */
export async function isConfigured(envName?: EfiEnvironment): Promise<boolean> {
  return !!(await credential('client_id', envName)) && !!(await credential('client_secret', envName));
}

/** Cobranças Pix podem ser emitidas (API Pix: certificado e chave Pix). */
export async function pixReady(envName?: EfiEnvironment): Promise<boolean> {
  return (await isConfigured(envName)) && !!(await pixKey(envName)) && !!(await tlsCredentials(envName));
}

export async function pixKey(envName?: EfiEnvironment): Promise<string | null> {
  const k = (await credential('pix_key', envName))?.trim();
  return k ? k : null;
}

/** Certificado ou chave em PEM, aceitando texto PEM, PEM em base64 ou caminho de arquivo. */
export function toPem(value: string | null | undefined): string | null {
  const v = (value ?? '').trim();
  if (!v) return null;
  if (v.startsWith('-----BEGIN')) return v + '\n';
  if (v.length < 4096 && !v.includes('\n') && existsSync(v)) {
    const contents = readFileSync(v, 'utf8').trim();
    return contents.startsWith('-----BEGIN') ? contents + '\n' : null;
  }
  try {
    const decoded = Buffer.from(v.replace(/\s+/g, ''), 'base64').toString('utf8').trim();
    if (decoded.startsWith('-----BEGIN')) return decoded + '\n';
  } catch {
    /* não é base64 */
  }
  return null;
}

/** Blocos de certificado e de chave privada de um texto PEM. */
export function pemBlocks(contents: string): { certificates: string[]; keys: string[] } {
  return {
    certificates: contents.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [],
    keys: contents.match(/-----BEGIN (?:RSA |EC |ENCRYPTED )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA |EC |ENCRYPTED )?PRIVATE KEY-----/g) ?? [],
  };
}

/**
 * Certificado e chave (sem senha) para o TLS mútuo da API Pix. A variável EFI_CERTIFICATE pode
 * trazer os dois juntos (o .pem convertido do .p12) ou apontar para o .p12.
 */
export async function tlsCredentials(envName?: EfiEnvironment): Promise<{ cert: string; key: string } | null> {
  const rawCert = await credential('certificate', envName);
  if (!rawCert) return null;
  let certPem = toPem(rawCert);
  let keyPem = toPem(await credential('private_key', envName));
  // caminho de um .p12 nas variáveis
  if (!certPem && rawCert.length < 4096 && existsSync(rawCert) && /\.p12$|\.pfx$/i.test(rawCert)) {
    try {
      [certPem, keyPem] = await readCertificate(readFileSync(rawCert), env.EFI_CERTIFICATE_PASSWORD);
    } catch {
      return null;
    }
  }
  if (!certPem) return null;
  const blocks = pemBlocks(certPem);
  const cert = blocks.certificates[0];
  const key = keyPem ? pemBlocks(keyPem).keys[0] : blocks.keys[0];
  return cert && key ? { cert: cert + '\n', key: key + '\n' } : null;
}

export interface CertificateInfo {
  subject: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  fingerprint: string;
  expired: boolean;
  notYetValid: boolean;
}

/** O que o dono precisa para reconhecer o certificado: para quem, até quando e a impressão digital. */
export async function certificateInfo(envName?: EfiEnvironment): Promise<CertificateInfo | null> {
  const tls = await tlsCredentials(envName);
  if (!tls) return null;
  try {
    const x = new X509Certificate(tls.cert);
    const cn = (dn: string) => /CN=([^\n,]+)/.exec(dn)?.[1] ?? /O=([^\n,]+)/.exec(dn)?.[1] ?? dn.replace(/\n/g, ', ');
    const from = new Date(x.validFrom);
    const to = new Date(x.validTo);
    return {
      subject: cn(x.subject),
      issuer: cn(x.issuer),
      validFrom: from.toISOString(),
      validTo: to.toISOString(),
      fingerprint: x.fingerprint256,
      expired: to.getTime() < Date.now(),
      notYetValid: from.getTime() > Date.now(),
    };
  } catch {
    return null;
  }
}

/**
 * O certificado que a Efí dá para a aplicação (.p12, ou o .pem convertido com certificado e chave)
 * como [certificado, chave] em PEM, a chave sem senha.
 *
 * Os .p12 da Efí usam algoritmos que o OpenSSL 3 só lê com o provedor "legacy": eles são abertos
 * com o comando openssl (opção -legacy). A senha vai pelo ambiente, nunca na linha de comando.
 */
export async function readCertificate(contents: Buffer, password = ''): Promise<[string, string]> {
  const text = contents.toString('utf8');
  let certificates: string[];
  let keys: string[];
  if (text.includes('-----BEGIN')) {
    ({ certificates, keys } = pemBlocks(text));
    if (!certificates.length || !keys.length) throw new EfiError('O arquivo PEM precisa ter o certificado e a chave privada da aplicação da Efí.');
  } else {
    const out = await opensslPkcs12(contents, password);
    ({ certificates, keys } = pemBlocks(out));
    if (!certificates.length || !keys.length) {
      throw new EfiError('Não foi possível ler o certificado .p12. Confira a senha, ou converta com "openssl pkcs12 -in certificado.p12 -out certificado.pem -nodes -legacy -passin pass:" e envie o .pem.');
    }
  }
  let keyPem: string;
  try {
    keyPem = createPrivateKey({ key: keys[0]!, passphrase: password || undefined }).export({ type: 'pkcs8', format: 'pem' }).toString();
  } catch {
    throw new EfiError('Não foi possível ler a chave privada. Confira a senha do certificado.');
  }
  for (const c of certificates) {
    try {
      if (new X509Certificate(c).checkPrivateKey(createPrivateKey(keyPem))) return [c.trim() + '\n', keyPem.trim() + '\n'];
    } catch {
      /* tenta o próximo da cadeia */
    }
  }
  throw new EfiError('A chave privada não é deste certificado.');
}

async function opensslPkcs12(contents: Buffer, password: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'efi-p12-'));
  const file = join(dir, 'cert.p12');
  try {
    await writeFile(file, contents, { mode: 0o600 });
    const envVars = { ...process.env, EFI_CERTIFICATE_PASSWORD: password };
    for (const legacy of [false, true]) {
      try {
        const args = ['pkcs12', ...(legacy ? ['-legacy'] : []), '-in', file, '-nodes', '-passin', 'env:EFI_CERTIFICATE_PASSWORD'];
        const { stdout } = await run('openssl', args, { env: envVars, timeout: 20_000 });
        if (stdout.includes('-----BEGIN')) return stdout;
      } catch {
        /* tenta com -legacy */
      }
    }
    return '';
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Token secreto da URL dos avisos de pagamento (criado na primeira vez). */
export async function webhookToken(): Promise<string> {
  let t = (await getSetting('efi.webhook_token')) ?? env.EFI_WEBHOOK_TOKEN ?? null;
  if (!t) {
    t = randomToken(36);
    await putSetting('efi.webhook_token', t);
  }
  return t;
}

/** Endereço dos avisos de Pix: a Efí chama com "/pix" no fim. */
export async function webhookUrl(): Promise<string> {
  return `${env.API_URL.replace(/\/$/, '')}/api/billing/webhooks/efi/${await webhookToken()}`;
}

/** Endereço que a Efí chama com um token de notificação quando um boleto muda. */
export async function notificationUrl(): Promise<string> {
  return `${await webhookUrl()}/charges`;
}
