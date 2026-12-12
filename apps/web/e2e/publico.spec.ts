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

test('cadastro recusa e-mail que não é Gmail', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('E-mail').fill('ana@hotmail.com');
  await expect(page.getByText('Use um e-mail @gmail.com. Outros e-mails não são aceitos.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Começar teste grátis/ })).toBeDisabled();
});

test('esqueci minha senha', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Esqueci minha senha' }).click();
  await page.getByLabel('Seu e-mail').fill('alguem@gmail.com');
  await page.getByRole('button', { name: 'Enviar link' }).click();
  await expect(page.getByText(/você vai receber um e-mail com um link/)).toBeVisible();
});

test('primeiro acesso: confirma o e-mail, vai ao guia e só sai ao concluir', async ({ page }) => {
  const email = `teste${Date.now()}@gmail.com`;
  await page.goto('/register');
  await page.getByLabel('Nome da empresa').fill('Salão Teste');
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel(/Senha/).fill('senhaforte123');
  await page.getByRole('button', { name: /Começar teste grátis/ }).click();

  // antes de tudo: confirmar o e-mail (o link chega por e-mail; nos testes vem da caixa de saída)
  await expect(page.getByRole('heading', { name: /Confirme o seu e-mail/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Agenda', exact: true })).toHaveCount(0); // nada do painel aparece
  let link = '';
  await expect
    .poll(async () => {
      const mails = (await (await page.request.get(`/api/dev/outbox?to=${email}`)).json()) as { text: string }[];
      link = /verificar-email\?token=\S+/.exec(mails[0]?.text ?? '')?.[0] ?? '';
      return link;
    })
    .not.toBe('');
  await page.goto(`/${link}`);
  await expect(page.getByText(/E-mail confirmado/)).toBeVisible();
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
