import { expect, test } from '@playwright/test';
import { login } from './helpers';

/**
 * O painel roda com a mesma política de segurança (CSP e cabeçalhos) do nginx de produção:
 * nada fora do próprio site executa, e o painel não pode ser embutido em outro site.
 */
test('cabeçalhos de segurança e nenhuma violação da CSP pelo painel', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to (load|execute|connect|apply)/i.test(m.text())) violations.push(m.text());
  });

  const res = await page.goto('/');
  const h = res!.headers();
  expect(h['content-security-policy']).toContain("script-src 'self'");
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['x-frame-options']).toBe('DENY');
  expect(h['x-content-type-options']).toBe('nosniff');

  await login(page);
  for (const path of ['/inbox', '/agenda', '/flows', '/catalog', '/settings', '/planos', '/como-usar']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }
  // tempo real (WebSocket) também passa pela CSP
  await page.goto('/connections');
  await page.waitForLoadState('networkidle');
  expect(violations, violations.join('\n')).toEqual([]);
});

test('dados da empresa no painel não trazem os dados de cobrança', async ({ page }) => {
  await login(page);
  const token = await page.evaluate(async () => {
    const r = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
    return ((await r.json()) as { accessToken: string }).accessToken;
  });
  const ok = await page.request.get('/api/tenant', { headers: { authorization: `Bearer ${token}` } });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).not.toHaveProperty('billingProfile');
});
