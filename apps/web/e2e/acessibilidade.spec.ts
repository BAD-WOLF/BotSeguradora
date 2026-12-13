import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { confirmEmail, fillRegister, login } from './helpers';

// WCAG 2.1 nível AA, a referência da Lei Brasileira de Inclusão e do eMAG
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function audit(page: Page, where: string) {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const problems = r.violations.map((v) => `${where}: ${v.id} (${v.nodes.length}x) ${v.help} -> ${v.nodes[0]?.target.join(' ')}`);
  expect(problems, problems.join('\n')).toEqual([]);
  // nada pode vazar para o lado (no celular, a página "dançaria" na horizontal)
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(sw, `${where}: a página está mais larga que a tela`).toBeLessThanOrEqual(page.viewportSize()!.width);
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`acessibilidade no tema ${scheme === 'light' ? 'claro' : 'escuro'}`, () => {
    test.use({ colorScheme: scheme });

    test('páginas públicas', async ({ page }) => {
      for (const path of ['/', '/login', '/register', '/como-usar', '/esqueci-senha']) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        await audit(page, path);
      }
    });

    test('conta nova: confirmar o WhatsApp e o assistente com a duração dos serviços', async ({ page }) => {
      const email = `a11y${scheme}${Date.now()}@gmail.com`;
      await fillRegister(page, { company: 'Acessível', name: 'Bia', email });
      await page.getByRole('button', { name: /Começar teste grátis/ }).click();
      await confirmEmail(page, email);
      await expect(page.getByRole('heading', { name: 'Confirme o seu WhatsApp' })).toBeVisible();
      await audit(page, 'confirmar WhatsApp');
      await page.getByRole('button', { name: 'Receber o código' }).click();
      await expect(page.getByLabel('Código de 6 números')).toBeVisible();
      await audit(page, 'digitar o código');
      // painel de serviço com os três jeitos de duração (pela conta de demonstração)
      await page.context().clearCookies();
      await login(page);
      await page.goto('/catalog');
      await page.getByRole('button', { name: '+ Serviço' }).click();
      for (const mode of ['range', 'none'] as const) {
        await page.getByLabel('Tipo de duração').selectOption(mode);
        await audit(page, `serviço com duração ${mode}`);
      }
    });

    test('telas do painel', async ({ page }) => {
      await login(page);
      for (const path of ['/', '/inbox', '/agenda', '/flows', '/connections', '/catalog', '/submissions', '/settings', '/settings?aba=google', '/planos', '/como-usar', '/admin', '/admin?aba=empresas', '/admin?aba=historico']) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        // as histórias de novidades do plano podem abrir sozinhas: fecha para auditar a tela
        for (let i = 0; i < 4 && (await page.getByRole('button', { name: /Fechar/ }).count()); i++) await page.keyboard.press('Escape');
        await audit(page, path);
      }
    });
  });
}

test.describe('acessibilidade no celular', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('páginas públicas e do painel cabem na tela e passam na auditoria', async ({ page }) => {
    for (const path of ['/', '/register']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await audit(page, `celular ${path}`);
    }
    await login(page);
    for (const path of ['/', '/agenda', '/flows', '/catalog', '/planos']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      for (let i = 0; i < 4 && (await page.getByRole('button', { name: /Fechar/ }).count()); i++) await page.keyboard.press('Escape');
      await audit(page, `celular ${path}`);
    }
  });
});

test('janelas: anunciadas, Esc fecha e o foco volta para quem abriu', async ({ page }) => {
  await login(page);
  await page.goto('/catalog');
  const open = page.getByRole('button', { name: '+ Serviço' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Novo serviço' });
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel('Nome do serviço')).toBeFocused();
  // o Tab não escapa para a página de trás
  for (let i = 0; i < 15; i++) await page.keyboard.press('Tab');
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
});

test('teclado: "Pular para o conteúdo" é o primeiro item e senha pode ser mostrada', async ({ page }) => {
  await login(page);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Pular para o conteúdo' });
  await expect(skip).toBeFocused();
  await skip.press('Enter');
  await expect(page.locator('#conteudo')).toBeFocused();

  await page.goto('/settings');
  await page.getByRole('button', { name: 'Minha conta' }).click();
  const field = page.getByLabel('Senha atual');
  await field.fill('segredo123');
  await expect(field).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Mostrar' }).first().click();
  await expect(field).toHaveAttribute('type', 'text');
});
