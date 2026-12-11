import { expect, test } from '@playwright/test';
import { newAccount } from './helpers';

test('plano de entrada: assina o Essencial, vê as histórias do Profissional e os cadeados', async ({ page }) => {
  await newAccount(page);

  // teste grátis: a vitrine mostra os três planos e o recomendado
  await page.getByRole('link', { name: 'Planos', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Planos', exact: true })).toBeVisible();
  await expect(page.getByTestId('plano-starter')).toContainText('R$');
  await expect(page.getByTestId('plano-pro')).toContainText('Recomendado');

  // assina o Essencial (nos testes a troca é direta; em produção abre o checkout do provedor)
  await page.getByRole('radio', { name: /Mensal/ }).first().click();
  await page.getByTestId('plano-starter').getByRole('button', { name: /Essencial/ }).click();
  await expect(page.getByRole('heading', { name: 'Plano Essencial' })).toBeVisible();
  await page.getByRole('button', { name: /Continuar com o Essencial/ }).click();
  await expect(page.getByRole('status')).toContainText('plano Essencial');

  // logo depois de aderir, abrem sozinhas as histórias do plano de cima (como o Status do WhatsApp)
  const story = page.getByRole('dialog', { name: /Recursos do plano Profissional/ });
  await expect(story).toBeVisible();
  await expect(story.getByText('Fotos no robô').first()).toBeVisible();
  await story.getByRole('button', { name: 'Próximo' }).click();
  await expect(story.getByText('Lembretes automáticos').first()).toBeVisible();
  await story.getByRole('button', { name: 'Agora não' }).click();
  await expect(story).toBeHidden();

  // cadeado onde o recurso mora: lembretes nas configurações
  await page.getByRole('link', { name: 'Configurações' }).first().click();
  const locked = page.getByRole('button', { name: /Lembretes automáticos/ });
  await expect(locked).toContainText('Profissional');
  await locked.click();
  await expect(story.getByText('Um dia antes, o robô lembra o cliente', { exact: false })).toBeVisible();

  // "Quero o Profissional" leva à confirmação do plano
  await story.getByRole('button', { name: /Quero o Profissional/ }).click();
  await expect(page.getByRole('heading', { name: 'Plano Profissional' })).toBeVisible();
  await page.getByRole('button', { name: /Continuar com o Profissional/ }).click();
  await expect(page.getByRole('status')).toContainText('plano Profissional');

  // agora os lembretes estão liberados
  await page.getByRole('link', { name: 'Configurações' }).first().click();
  await expect(page.getByText('Lembrete automático no WhatsApp')).toBeVisible();
});

test('visitante vê os planos com preço, comparação e calculadora', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Planos', exact: true }).first().click();
  await expect(page.getByTestId('plano-starter')).toContainText('49');
  await expect(page.getByRole('table', { name: /Comparação dos planos/ })).toBeVisible();
  await expect(page.getByText('Quanto as faltas custam para você?')).toBeVisible();
  await page.getByRole('radio', { name: /Anual/ }).click();
  await expect(page.getByTestId('plano-pro')).toContainText('por ano');
});
