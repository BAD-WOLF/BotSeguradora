import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('no celular: navegação inferior e construtor utilizáveis', async ({ page }) => {
  await login(page);
  const bottom = page.locator('nav.fixed');
  await expect(bottom).toBeVisible();
  await bottom.getByRole('link', { name: 'Robô' }).click();
  await expect(page.getByText('2. Menu de opções')).toBeVisible();
  await expect(page.getByRole('button', { name: /Adicionar opção/ })).toBeVisible();
});
