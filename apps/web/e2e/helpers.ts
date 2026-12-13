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

/** Número de celular novo a cada chamada: um teste grátis por número. */
export const randomPhone = () => `(71) 9${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

/** Preenche o cadastro (o tipo do negócio e o WhatsApp são obrigatórios). */
export async function fillRegister(page: Page, o: { company: string; name: string; email: string; phone?: string; segment?: string; password?: string }) {
  await page.goto('/register');
  await page.getByLabel('Nome da empresa').fill(o.company);
  await page.getByLabel('Tipo do negócio').selectOption(o.segment ?? 'barbearia');
  await page.getByLabel('Seu nome').fill(o.name);
  await page.getByLabel(/Seu WhatsApp/).fill(o.phone ?? randomPhone());
  await page.getByLabel('E-mail').fill(o.email);
  await page.getByLabel(/^Senha/).fill(o.password ?? 'senhaforte123');
  await page.getByLabel('Confirme a senha').fill(o.password ?? 'senhaforte123');
}

/** Lê o último e-mail da caixa de saída de testes que bate com o assunto. */
export async function lastMail(page: Page, to: string, subject: RegExp) {
  let text = '';
  await expect
    .poll(async () => {
      const mails = (await (await page.request.get(`/api/dev/outbox?to=${to}`)).json()) as { subject: string; text: string }[];
      text = mails.find((m) => subject.test(m.subject))?.text ?? '';
      return text;
    })
    .not.toBe('');
  return text;
}

/** Abre o link de confirmação do e-mail. */
export async function confirmEmail(page: Page, email: string) {
  await expect(page.getByRole('heading', { name: /Confirme o seu e-mail/ })).toBeVisible();
  const link = /verificar-email\?token=[\w-]+/.exec(await lastMail(page, email, /Confirme/))![0];
  await page.goto(`/${link}`);
}

/** Confirma o WhatsApp com o código (nos testes, o envio é simulado e o código chega por e-mail). */
export async function confirmPhone(page: Page, email: string) {
  await expect(page.getByRole('heading', { name: 'Confirme o seu WhatsApp' })).toBeVisible();
  await page.getByRole('button', { name: 'Receber o código' }).click();
  await expect(page.getByText(/Mandamos o código/)).toBeVisible();
  const code = /código é (\d{6})/.exec(await lastMail(page, email, /Código de verificação/))![1]!;
  await page.getByLabel('Código de 6 números').fill(code);
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByRole('heading', { name: /Número confirmado/ })).toBeVisible();
  const trialOk = await page.getByText('O seu teste grátis está liberado').isVisible();
  await page.getByRole('button', { name: /^Continuar/ }).click();
  return trialOk;
}

/** Cria uma conta nova de verdade (cadastro + e-mail + WhatsApp confirmados), sem passar pelo assistente. */
export async function newAccount(page: Page, company = 'Barbearia Plano') {
  const email = `plano${Date.now()}${Math.floor(Math.random() * 1000)}@gmail.com`;
  await fillRegister(page, { company, name: 'Dono', email });
  await page.getByRole('button', { name: /Começar teste grátis/ }).click();
  await confirmEmail(page, email);
  await confirmPhone(page, email);
  // primeiro acesso: o assistente; estes testes não precisam dele
  await page.getByRole('button', { name: 'Configurar depois' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  return email;
}
