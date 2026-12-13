import { expect, test } from '@playwright/test';
import { HOME, login, newAccount } from './helpers';

test('Admin do SaaS: acha a empresa, entra na conta dela, configura e volta', async ({ page, browser }) => {
  // uma empresa nova, criada por outra pessoa
  const company = `Cliente Admin ${Date.now()}`;
  const other = await (await browser.newContext()).newPage();
  await newAccount(other, company);
  await other.close();

  await login(page);
  await page.goto('/admin');
  await expect(page.getByRole('tab', { name: 'Visão geral', selected: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Em teste grátis/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Empresas' }).click();
  await page.getByLabel('Buscar').fill(company);
  const row = page.getByRole('row').filter({ hasText: company });
  await expect(row).toHaveCount(1);

  // detalhes: mais dias de teste e confirmação do número à mão
  await row.getByRole('link', { name: `Detalhes de ${company}` }).click();
  await expect(page.getByRole('heading', { name: company, level: 1 })).toBeVisible();
  const before = await page.getByLabel('Teste grátis até').inputValue();
  await page.getByRole('button', { name: '+ 7 dias de teste' }).click();
  await expect(page.getByLabel('Teste grátis até')).not.toHaveValue(before);
  await expect(page.getByRole('heading', { name: 'Equipe' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mandar link de senha nova' })).toBeVisible();

  // entra na conta (qualquer plano): faixa amarela, painel da empresa, sem o Admin no menu
  await page.getByRole('button', { name: 'Entrar na conta' }).click();
  const bar = page.getByTestId('faixa-conta-cliente');
  await expect(bar).toContainText(company);
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  await expect(page.getByRole('complementary').getByRole('link', { name: 'Admin do SaaS' })).toHaveCount(0);
  // configura por ela: um serviço novo
  await page.getByRole('complementary').getByRole('link', { name: 'Serviços e equipe' }).click();
  await page.getByRole('button', { name: '+ Serviço' }).click();
  await page.getByLabel('Nome do serviço').fill('Configurado pelo Admin');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('Configurado pelo Admin')).toBeVisible();

  // volta para o Admin, na página da empresa, com tudo no histórico
  await bar.getByRole('button', { name: 'Voltar para o Admin' }).click();
  await expect(page).toHaveURL(/\/admin\/empresas\//);
  await expect(bar).toHaveCount(0);
  await expect(page.getByText('Admin do SaaS entrou na conta').first()).toBeVisible();
  await expect(page.getByText(/Admin do SaaS mudou algo dentro da conta/).first()).toBeVisible();
  await expect(page.getByRole('complementary').getByRole('link', { name: 'Admin do SaaS' })).toBeVisible();
});

test('Google Agenda: o cliente configura sozinho com o passo a passo ou pede ajuda (planos pagos)', async ({ page, browser }) => {
  // conta paga (a de demonstração): o botão do WhatsApp da VieiraTechnology aparece
  await login(page);
  await page.goto('/settings?aba=google');
  await expect(page.getByRole('heading', { name: 'Configurar por conta própria' })).toBeVisible();
  await expect(page.getByTestId('google-retorno')).toContainText('/api/google/callback');
  const help = page.getByTestId('configuracao-assistida');
  await expect(help.getByRole('link', { name: /Falar no WhatsApp/ })).toHaveAttribute('href', /wa\.me\/5571984056597/);
  // ID errado é recusado com explicação
  await page.getByLabel('ID do cliente').fill('id-errado-do-google');
  await page.getByLabel('Chave secreta do cliente').fill('GOCSPX-teste');
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText(/termina em \.apps\.googleusercontent\.com/)).toBeVisible();
  // e a aba Planos mostra a configuração feita por nós
  await page.goto('/planos');
  await expect(page.getByRole('heading', { name: 'Configuração feita por nós' })).toBeVisible();

  // teste grátis: no lugar do WhatsApp, o caminho para os planos
  const trial = await (await browser.newContext()).newPage();
  await newAccount(trial, `Teste Google ${Date.now()}`);
  await trial.goto('/settings?aba=google');
  const box = trial.getByTestId('configuracao-assistida');
  await expect(box.getByRole('link', { name: 'Ver os planos' })).toBeVisible();
  await expect(box.getByRole('link', { name: /Falar no WhatsApp/ })).toHaveCount(0);
});
