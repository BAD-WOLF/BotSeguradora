import { expect, test } from '@playwright/test';

test('visitante vê a apresentação com a marca e o botão "Como usar"', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Seu WhatsApp marcando horário/ })).toBeVisible();
  await expect(page.getByText('Marcaí').first()).toBeVisible();
  await page.getByRole('link', { name: /Como usar/ }).first().click();
  await expect(page).toHaveURL(/\/como-usar$/);
  await expect(page.getByRole('heading', { name: 'Como usar o Marcaí' })).toBeVisible();
  // prints reais do passo a passo carregam
  const firstShot = page.locator('img[src^="/como-usar/"]').first();
  await expect(firstShot).toBeVisible();
  expect(await firstShot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test('login também tem o botão "Como usar"', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: /Como usar/ }).click();
  await expect(page.getByRole('heading', { name: 'Como usar o Marcaí' })).toBeVisible();
});

test('primeiro acesso: a pessoa é levada ao guia e só sai ao concluir', async ({ page }) => {
  const email = `teste${Date.now()}@gmail.com`;
  await page.goto('/register');
  await page.getByLabel('Nome da empresa').fill('Salão Teste');
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel(/Senha/).fill('senhaforte123');
  await page.getByRole('button', { name: /Começar teste grátis/ }).click();
  await expect(page).toHaveURL(/\/como-usar$/);
  await expect(page.getByText(/Bem-vindo\(a\) ao Marcaí/)).toBeVisible();

  // tentar fugir para outra tela volta para o guia
  await page.getByRole('link', { name: 'Agenda', exact: true }).click();
  await expect(page).toHaveURL(/\/como-usar$/);

  await page.getByRole('button', { name: /Entendi, vamos começar/ }).click();
  await expect(page.getByRole('heading', { name: /Olá/ })).toBeVisible();
  await page.getByRole('link', { name: 'Agenda', exact: true }).click();
  await expect(page).toHaveURL(/\/agenda$/);
  // o guia continua acessível pelo menu
  await page.getByRole('link', { name: /Como usar/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Como usar o Marcaí' })).toBeVisible();
});
