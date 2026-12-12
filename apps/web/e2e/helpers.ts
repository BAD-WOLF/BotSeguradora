import { expect, type Page } from '@playwright/test';

export async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('admin@marcai.local');
  await page.getByLabel('Senha').fill('admin12345');
  await page.getByRole('button', { name: 'Entrar' }).click();
  const home = page.getByRole('heading', { name: /Olá/ });
  const guide = page.getByRole('button', { name: /Entendi, vamos começar/ });
  await expect(home.or(guide)).toBeVisible();
  // no primeiro acesso o painel obriga a passar pelo guia
  if (await guide.isVisible()) await guide.click();
  await expect(home).toBeVisible();
}
