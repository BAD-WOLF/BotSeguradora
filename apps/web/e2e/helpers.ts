import { expect, type Page } from '@playwright/test';

/** Título da tela inicial: "Bom dia, Ana!", "Boa tarde, Ana!" ou "Boa noite, Ana!" */
export const HOME = /^(Bom dia|Boa tarde|Boa noite)/;

export async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('admin@sempraberto.local');
  await page.getByLabel('Senha').fill('admin12345');
  await page.getByRole('button', { name: 'Entrar' }).click();
  const home = page.getByRole('heading', { name: HOME });
  const setup = page.getByRole('button', { name: 'Configurar depois' });
  const guide = page.getByRole('button', { name: /Entendi, vamos começar/ });
  await expect(home.or(setup).or(guide)).toBeVisible();
  // primeiro acesso: o assistente (empresa ainda não configurada) ou o guia (empresa já configurada)
  if (await setup.isVisible()) await setup.click();
  else if (await guide.isVisible()) await guide.click();
  await expect(home).toBeVisible();
}

/** Cria uma conta nova de verdade (cadastro + confirmação de e-mail pela caixa de saída de testes + guia). */
export async function newAccount(page: Page, company = 'Barbearia Plano') {
  const email = `plano${Date.now()}${Math.floor(Math.random() * 1000)}@gmail.com`;
  await page.goto('/register');
  await page.getByLabel('Nome da empresa').fill(company);
  await page.getByLabel('Seu nome').fill('Dono');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel(/^Senha/).fill('senhaforte123');
  await page.getByLabel('Confirme a senha').fill('senhaforte123');
  await page.getByRole('button', { name: /Começar teste grátis/ }).click();
  await expect(page.getByRole('heading', { name: /Confirme o seu e-mail/ })).toBeVisible();
  let link = '';
  await expect
    .poll(async () => {
      const mails = (await (await page.request.get(`/api/dev/outbox?to=${email}`)).json()) as { text: string }[];
      link = /verificar-email\?token=\S+/.exec(mails[0]?.text ?? '')?.[0] ?? '';
      return link;
    })
    .not.toBe('');
  await page.goto(`/${link}`);
  // primeiro acesso: o assistente; estes testes não precisam dele
  await page.getByRole('button', { name: 'Configurar depois' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  return email;
}
