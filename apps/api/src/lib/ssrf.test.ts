import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { assertPublicUrl, isPublicAddress, safeFetch } from './ssrf.js';

describe('endereços internos', () => {
  it('bloqueia redes privadas, loopback, metadados de nuvem e IPv4 dentro de IPv6', () => {
    for (const a of ['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '64:ff9b::a00:1']) {
      expect(isPublicAddress(a), a).toBe(false);
    }
  });
  it('libera endereços públicos', () => {
    for (const a of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) expect(isPublicAddress(a), a).toBe(true);
  });
});

describe('safeFetch no modo estrito (produção)', () => {
  let srv: Server;
  let port = 0;
  beforeAll(async () => {
    srv = createServer((req, res) => {
      if (req.url === '/redir') return void res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' }).end();
      if (req.url === '/big') return void res.end(Buffer.alloc(3 * 1024 * 1024));
      res.end('ok');
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    port = (srv.address() as AddressInfo).port;
  });
  afterAll(() => srv.close());
  afterEach(() => {
    delete process.env.SSRF_STRICT;
  });

  it('recusa localhost, IP interno, http e usuário/senha na URL', async () => {
    process.env.SSRF_STRICT = 'true';
    await expect(assertPublicUrl(`https://127.0.0.1:${port}/`)).rejects.toThrow('Destino não permitido');
    await expect(assertPublicUrl('https://localhost/')).rejects.toThrow('Destino não permitido');
    await expect(assertPublicUrl('https://[::ffff:169.254.169.254]/')).rejects.toThrow('Destino não permitido');
    await expect(assertPublicUrl('http://example.com/')).rejects.toThrow('Use HTTPS');
    await expect(assertPublicUrl('https://user:pass@example.com/')).rejects.toThrow();
    await expect(assertPublicUrl('file:///etc/passwd')).rejects.toThrow('Protocolo não permitido');
    await expect(safeFetch(`https://127.0.0.1:${port}/`)).rejects.toThrow('Destino não permitido');
  });

  it('não segue redirecionamento (para a rede interna ou qualquer lugar)', async () => {
    const r = await safeFetch(`http://127.0.0.1:${port}/redir`);
    expect(r.status).toBe(302);
    expect(r.ok).toBe(false);
  });

  it('corta resposta grande demais', async () => {
    await expect(safeFetch(`http://127.0.0.1:${port}/big`, { maxBytes: 1024 * 1024 })).rejects.toThrow('Resposta grande demais');
    expect((await safeFetch(`http://127.0.0.1:${port}/`)).text()).toBe('ok');
  });
});
