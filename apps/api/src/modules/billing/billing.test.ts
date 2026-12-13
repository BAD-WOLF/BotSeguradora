import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { localPhone, validCnpj, validCpf, validDocument, validPhone } from './documents.js';
import { boletoDetails, canReactivate, newTxid, periodEnd, priceCents, proratedDifference, toCents } from './math.js';
import { EfiConnectionError, EfiError } from '../../lib/efi/errors.js';
import { PLANS } from './plans-data.js';

describe('documentos', () => {
  it('valida CPF e CNPJ pelos dígitos verificadores', () => {
    expect(validCpf('529.982.247-25')).toBe(true);
    expect(validCpf('529.982.247-24')).toBe(false);
    expect(validCpf('111.111.111-11')).toBe(false);
    expect(validCnpj('11.222.333/0001-81')).toBe(true);
    expect(validCnpj('11.222.333/0001-80')).toBe(false);
    expect(validDocument('52998224725')).toBe(true);
    expect(validDocument('123')).toBe(false);
  });

  it('normaliza telefone para DDD + número', () => {
    expect(localPhone('+55 (11) 98888-7777')).toBe('11988887777');
    expect(validPhone('(11) 98888-7777')).toBe(true);
    expect(validPhone('8888-7777')).toBe(false);
  });
});

describe('cobrança', () => {
  it('período mensal e anual sem estourar o fim do mês', () => {
    expect(periodEnd(new Date('2027-01-31T10:00:00Z'), 'monthly').toISOString().slice(0, 10)).toBe('2027-02-28');
    expect(periodEnd(new Date('2027-03-15T10:00:00Z'), 'monthly').toISOString().slice(0, 10)).toBe('2027-04-15');
    expect(periodEnd(new Date('2028-02-29T10:00:00Z'), 'yearly').toISOString().slice(0, 10)).toBe('2029-02-28');
  });

  it('preço do plano: anual = 10 mensalidades; o teste grátis não é vendido', () => {
    expect(priceCents('starter', 'monthly')).toBe(4990);
    expect(priceCents('starter', 'yearly')).toBe(49900);
    expect(priceCents('trial', 'monthly')).toBeNull();
    expect(priceCents('enterprise', 'monthly')).toBe(9990);
  });

  it('quatro planos, cada um cerca de um quarto acima do anterior e com novidades próprias', () => {
    const order = ['starter', 'pro', 'business', 'enterprise'] as const;
    for (let i = 1; i < order.length; i++) {
      const lo = PLANS[order[i - 1]!];
      const hi = PLANS[order[i]!];
      const step = hi.priceCents / lo.priceCents;
      expect(step).toBeGreaterThan(1.15);
      expect(step).toBeLessThan(1.35);
      // o de cima nunca tem menos que o de baixo
      for (const k of ['instances', 'resources', 'users', 'flows', 'monthlyMessages', 'storageMb'] as const) expect(hi[k]).toBeGreaterThanOrEqual(lo[k]);
      for (const f of ['images', 'reminders', 'forms', 'googleCalendar', 'apiAccess', 'webhooks'] as const) if (lo[f]) expect(hi[f]).toBe(true);
    }
    expect(PLANS.starter.priceCents).toBe(4990);
  });

  it('upgrade cobra só a diferença do que resta do período', () => {
    const start = new Date('2027-01-01T00:00:00Z');
    const end = new Date('2027-01-31T00:00:00Z');
    const mid = new Date('2027-01-16T00:00:00Z').getTime();
    expect(proratedDifference(start, end, 4990, 9990, mid)).toBe(2500);
    expect(proratedDifference(start, end, 9990, 4990, mid)).toBe(0);
    expect(proratedDifference(start, end, 4990, 9990, end.getTime() + 1)).toBe(0);
  });

  it('txid do Pix: 26 a 35 letras e números, diferente a cada emissão', () => {
    const a = newTxid('VG000001A');
    const b = newTxid('VG000001A');
    expect(a).toMatch(/^[A-Za-z0-9]{26,35}$/);
    expect(a).not.toBe(b);
  });

  it('lê linha digitável, Pix e PDF das respostas do boleto', () => {
    expect(
      boletoDetails({ barcode: '0019 1234', pix: { qrcode: '000201...' }, pdf: { charge: 'https://download.gerencianet.com.br/x.pdf' } }),
    ).toEqual({ linha_digitavel: '0019 1234', pix_copia_e_cola: '000201...', boleto_url: 'https://download.gerencianet.com.br/x.pdf' });
    expect(boletoDetails({ payment: { banking_billet: { barcode: '1', link: 'https://l' } } })).toEqual({ linha_digitavel: '1', boleto_url: 'https://l' });
    expect(toCents('49.90')).toBe(4990);
  });
});

describe('Efí: certificado e endereço dos avisos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'efi-cert-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('lê o .p12 da Efí (com senha) e confere a chave', async () => {
    const { readCertificate } = await import('../../lib/efi/settings.js');
    const key = join(dir, 'k.pem');
    const crt = join(dir, 'c.pem');
    const p12 = join(dir, 'c.p12');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '30', '-subj', '/CN=teste-efi'], { stdio: 'ignore' });
    execFileSync('openssl', ['pkcs12', '-export', '-inkey', key, '-in', crt, '-out', p12, '-passout', 'pass:segredo'], { stdio: 'ignore' });
    const [cert, pk] = await readCertificate(readFileSync(p12), 'segredo');
    expect(cert).toContain('BEGIN CERTIFICATE');
    expect(pk).toContain('PRIVATE KEY');
    await expect(readCertificate(readFileSync(p12), 'errada')).rejects.toThrow();
    const pem = Buffer.concat([readFileSync(crt), readFileSync(key)]);
    const [cert2] = await readCertificate(pem);
    expect(cert2).toContain('BEGIN CERTIFICATE');
  });

  it('não tenta registrar aviso de Pix em endereço local ou sem HTTPS', async () => {
    const { unreachableReason } = await import('../../lib/efi/check.js');
    expect(unreachableReason('http://exemplo.com.br/x')).not.toBeNull();
    expect(unreachableReason('https://localhost/x')).not.toBeNull();
    expect(unreachableReason('https://192.168.0.10/x')).not.toBeNull();
    expect(unreachableReason('https://app.sempraberto.com.br/api/billing/webhooks/efi/abc')).toBeNull();
  });
});

describe('erros e regras de segurança da cobrança', () => {
  it('mostra cada violação que a Efí lista e o campo recusado do boleto', () => {
    const pix = EfiError.fromResponse('A Efí (PUT /v2/cobv/x)', 400, { nome: 'json_invalido', mensagem: 'Valor não respeita o schema.', violacoes: [{ razao: 'Valor inválido', propriedade: 'valor.original' }, { razao: 'CPF inválido', propriedade: 'devedor.cpf' }] });
    expect(pix.message).toContain('valor.original: Valor inválido');
    expect(pix.message).toContain('devedor.cpf: CPF inválido');
    const boleto = EfiError.fromResponse('A Efí (POST /v1/charge/one-step)', 400, { error: 'validation_error', error_description: { property: '/payment/banking_billet/customer/phone_number', message: 'Telefone inválido' } });
    expect(boleto.message).toContain('/payment/banking_billet/customer/phone_number: Telefone inválido');
    expect(EfiError.fromResponse('x', 502, '<html>Bad Gateway</html>').message).toContain('Bad Gateway');
  });

  it('só repete sozinho o que com certeza não chegou à Efí', () => {
    expect(new EfiConnectionError('recusou', 'ECONNREFUSED').neverSent).toBe(true);
    expect(new EfiConnectionError('dns', 'ENOTFOUND').neverSent).toBe(true);
    expect(new EfiConnectionError('caiu', 'ECONNRESET').neverSent).toBe(false);
    expect(new EfiConnectionError('demorou', 'RESPONSE_TIMEOUT').neverSent).toBe(false);
    expect(new EfiConnectionError('?').neverSent).toBe(false);
  });

  it('pagamento reativa atraso e fim de assinatura, mas não o que o Admin suspendeu', () => {
    expect(canReactivate({ status: 'past_due', suspensionReason: null })).toBe(true);
    expect(canReactivate({ status: 'suspended', suspensionReason: 'overdue' })).toBe(true);
    expect(canReactivate({ status: 'cancelled', suspensionReason: 'cancelled' })).toBe(true);
    expect(canReactivate({ status: 'suspended', suspensionReason: 'admin' })).toBe(false);
    expect(canReactivate({ status: 'cancelled', suspensionReason: 'admin' })).toBe(false);
  });
});
