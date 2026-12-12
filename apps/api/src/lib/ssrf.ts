import { lookup as dnsLookup } from 'node:dns';
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

/**
 * Proteção contra SSRF (o servidor sendo usado para acessar a rede interna) em tudo que busca uma
 * URL informada por cliente: webhooks, ação "http.request" dos fluxos e imagens por link.
 *
 * - bloqueia endereços internos, de loopback, link-local (metadados de nuvem), CGNAT, multicast etc.,
 *   em IPv4 e IPv6 (inclusive IPv4 embutido em IPv6);
 * - confere o IP **na hora da conexão** (o DNS não pode trocar de endereço entre a checagem e o acesso);
 * - não segue redirecionamentos (um site público não pode mandar o servidor para a rede interna);
 * - limita tempo e tamanho da resposta.
 */
const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const)
  blocked.addSubnet(net, bits, 'ipv6');

/** O endereço é da internet pública? (IPv4 dentro de IPv6, como ::ffff:10.0.0.1, também é conferido) */
export function isPublicAddress(address: string): boolean {
  const v = isIP(address);
  if (v === 4) return !blocked.check(address, 'ipv4');
  if (v === 6) {
    const lower = address.toLowerCase();
    const mapped = /^(?:0{0,4}:){0,5}(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/.exec(lower)?.[1];
    if (mapped) return !blocked.check(mapped, 'ipv4');
    const hex = /^(?:0{0,4}:){0,5}ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
    if (hex) {
      const n = (parseInt(hex[1]!, 16) << 16) | parseInt(hex[2]!, 16);
      return isPublicAddress([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'));
    }
    return !blocked.check(address, 'ipv6');
  }
  return false;
}

/** Em produção bloqueia redes internas; nos testes, SSRF_STRICT=true liga o mesmo comportamento. */
const strict = () => process.env.NODE_ENV === 'production' || process.env.SSRF_STRICT === 'true';

/** Valida a URL (protocolo, HTTPS em produção, destino público). Use safeFetch para buscar. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Endereço inválido');
  }
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Protocolo não permitido');
  if (url.username || url.password) throw new Error('Endereço com usuário e senha não é permitido');
  if (strict() && url.protocol !== 'https:') throw new Error('Use HTTPS');
  if (strict()) {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addrs = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
    if (!addrs.length || addrs.some((a) => !isPublicAddress(a))) throw new Error('Destino não permitido');
  }
  return url;
}

/** DNS que só entrega endereços públicos: vale para a conexão de verdade, não só para a checagem. */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const list = (addresses as unknown as { address: string; family: number }[]).filter((a) => !strict() || isPublicAddress(a.address));
    if (!list.length) return callback(Object.assign(new Error('Destino não permitido'), { code: 'EBLOCKED' }), '', 0);
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: typeof list) => void)(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

export interface SafeResponse {
  status: number;
  ok: boolean;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  text(): string;
}

/** fetch protegido: destino público conferido na conexão, sem redirecionamentos, com limite de tempo e tamanho. */
export async function safeFetch(
  raw: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string | Buffer; timeoutMs?: number; maxBytes?: number } = {},
): Promise<SafeResponse> {
  const url = await assertPublicUrl(raw);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (strict() && isIP(host) && !isPublicAddress(host)) throw new Error('Destino não permitido');
  const lib = url.protocol === 'https:' ? https : http;
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  return new Promise<SafeResponse>((resolve, reject) => {
    const req = lib.request(
      url,
      {
        method: opts.method ?? 'GET',
        headers: { 'user-agent': 'Sempraberto/1.0', ...(opts.headers ?? {}) },
        lookup: guardedLookup,
        timeout: opts.timeoutMs ?? 10_000,
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            req.destroy(new Error('Resposta grande demais'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          const body = Buffer.concat(chunks);
          const status = res.statusCode ?? 0;
          resolve({ status, ok: status >= 200 && status < 300, headers: res.headers, body, text: () => body.toString('utf8') });
        });
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('Tempo esgotado')));
    req.on('error', reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}
