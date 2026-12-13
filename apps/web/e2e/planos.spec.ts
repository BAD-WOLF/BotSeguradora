import { expect, test } from '@playwright/test';
import { newAccount } from './helpers';

test('plano de entrada: assina o Essencial, vê o vídeo do Profissional e os cadeados', async ({ page }) => {
  await newAccount(page);

  // teste grátis: a vitrine mostra os três planos e o recomendado
  await page.getByRole('link', { name: 'Planos', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Planos', exact: true })).toBeVisible();
  await expect(page.getByTestId('plano-starter')).toContainText('R$');
  await expect(page.getByTestId('plano-pro')).toContainText('Recomendado');

  // assina o Essencial: dados da fatura (uma vez só), fatura com as instruções, pagamento (simulado nos testes)
  await page.getByRole('radio', { name: /Mensal/ }).first().click();
  await page.getByTestId('plano-starter').getByRole('button', { name: /Essencial/ }).filter({ hasNotText: 'Ver funcionando' }).click();
  await expect(page.getByRole('heading', { name: 'Plano Essencial' })).toBeVisible();
  await page.getByRole('button', { name: /Continuar com o Essencial/ }).click();
  await expect(page.getByRole('heading', { name: 'Dados para a fatura' })).toBeVisible();
  await page.getByLabel('Nome completo ou razão social').fill('Barbearia Teste');
  await page.getByLabel('CPF ou CNPJ').fill('11111111111');
  await page.getByLabel('E-mail para receber as faturas').fill('financeiro.teste@gmail.com');
  await page.getByLabel('Telefone com DDD').fill('11988887777');
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
  await expect(page.getByText('CPF ou CNPJ inválido', { exact: false })).toBeVisible();
  await page.getByLabel('CPF ou CNPJ').fill('52998224725');
  await expect(page.getByLabel('CPF ou CNPJ')).toHaveValue('529.982.247-25');
  await page.getByRole('button', { name: 'Continuar para o pagamento' }).click();
  await expect(page).toHaveURL(/\/planos\/fatura\//);
  await expect(page.getByTestId('fatura-valor')).toHaveText(/49,90/);
  await expect(page.getByTestId('instrucoes')).toBeVisible();
  await page.getByTestId('simular-pagamento').click();
  await expect(page.getByTestId('fatura-paga')).toContainText('Essencial');

  // logo depois de aderir, abre uma vez a vitrine do plano de cima: o vídeo do Profissional funcionando, com capítulos
  const story = page.getByRole('dialog', { name: 'Veja o plano Profissional funcionando' });
  await expect(story).toBeVisible();
  await expect(story.locator('video source')).toHaveAttribute('src', '/videos/planos/pro.mp4');
  const chapters = story.getByRole('navigation', { name: 'Capítulos do vídeo' });
  await expect(chapters.getByRole('button', { name: /Fotos no robô/ })).toBeVisible();
  // tocar num capítulo pula o vídeo para ele e o marca como o atual
  await chapters.getByRole('button', { name: /Formulários/ }).click();
  await expect(chapters.getByRole('button', { name: /Formulários/ })).toHaveAttribute('aria-current', 'true');
  await story.getByRole('button', { name: 'Agora não' }).click();
  await expect(story).toBeHidden();
  // e fica na barra lateral, para ver quando quiser
  await expect(page.getByTestId('proximo-plano')).toContainText('Profissional');

  // o "Como usar" passa a seguir o plano assinado
  await page.getByRole('link', { name: 'Como usar' }).first().click();
  await expect(page.getByTestId('guia-plano')).toHaveText('Essencial');
  await expect(page.getByText('(o seu plano)')).toBeVisible();
  await expect(page.getByTestId('guia-bloqueados')).toContainText('Fotos no robô');

  // cadeado onde o recurso mora: lembretes nas configurações
  await page.getByRole('link', { name: 'Configurações' }).first().click();
  const locked = page.getByRole('button', { name: /Lembretes automáticos/ });
  await expect(locked).toContainText('Profissional');
  await locked.click();
  // o cadeado abre o vídeo já no capítulo dos lembretes
  await expect(story.getByRole('navigation', { name: 'Capítulos do vídeo' }).getByRole('button', { name: /Lembretes automáticos/ })).toHaveAttribute('aria-current', 'true');

  // "Quero o Profissional" leva à confirmação; paga só a diferença proporcional e libera na hora
  await story.getByRole('button', { name: /Quero o Profissional/ }).click();
  await expect(page.getByRole('heading', { name: 'Plano Profissional' })).toBeVisible();
  await expect(page.getByText('diferença proporcional')).toBeVisible();
  await page.getByRole('button', { name: /Continuar com o Profissional/ }).click();
  await expect(page).toHaveURL(/\/planos\/fatura\//);
  await expect(page.getByText('Mudança para o Profissional').first()).toBeVisible();
  await page.getByTestId('simular-pagamento').click();
  await expect(page.getByTestId('fatura-paga')).toContainText('Profissional');

  // as faturas ficam nas configurações
  await page.getByRole('link', { name: 'Todas as faturas' }).click();
  await expect(page.getByTestId('faturas').getByRole('listitem')).toHaveCount(2);

  // agora os lembretes estão liberados
  await page.getByRole('button', { name: 'Empresa', exact: true }).click();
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

test('"Como usar" abre no plano da conta: teste grátis com os limites dele', async ({ page }) => {
  await newAccount(page, 'Barbearia Guia');
  await page.goto('/como-usar');
  await expect(page.getByTestId('guia-plano')).toHaveText('Teste grátis');
  await expect(page.getByRole('tab', { selected: true })).toContainText('seu plano');
  await expect(page.getByText(/até 5 profissionais/).first()).toBeVisible();
  await expect(page.getByText('No Teste grátis: até 5 profissionais', { exact: false })).toBeVisible();
  // dá para olhar os outros planos, e a tela lembra qual é o seu
  await page.getByRole('tab', { name: /^Equipe/ }).click();
  await expect(page.getByTestId('guia-plano')).toHaveText('Equipe');
  await expect(page.getByText('(o seu é o Teste grátis)')).toBeVisible();
});
