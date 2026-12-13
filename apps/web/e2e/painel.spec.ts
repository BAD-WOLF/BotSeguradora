import { expect, test } from '@playwright/test';
import { login } from './helpers';

test('login e menu principal em linguagem simples', async ({ page }) => {
  await login(page);
  for (const item of ['Início', 'Conversas', 'Agenda', 'Robô de atendimento', 'Meu WhatsApp', 'Serviços e equipe']) {
    await expect(page.getByRole('complementary').getByRole('link', { name: new RegExp(`^${item}`) })).toBeVisible();
  }
});

test('modo escuro e claro', async ({ page }) => {
  await login(page);
  await page.getByRole('radio', { name: /Escuro/ }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/); // a escolha é lembrada
  await page.getByRole('radio', { name: /Claro/ }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('robô: editar, criar submenu recursivo, testar conversa e salvar', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: 'Robô de atendimento', exact: true }).click();
  await expect(page.getByText('1. Mensagem de boas-vindas')).toBeVisible();
  // sem chaves técnicas à vista
  await expect(page.locator('textarea').first()).toHaveValue(/\[nome do cliente\]/);

  // nova opção com submenu
  await page.getByRole('button', { name: /Adicionar opção/ }).click();
  await page.getByRole('button', { name: /Mostrar mais opções/ }).click();
  await page.getByRole('button', { name: /Editar opções/ }).last().click();
  await expect(page.getByRole('button', { name: /Voltar para o menu principal/ })).toBeVisible();
  await page.getByRole('button', { name: /Adicionar opção/ }).click();
  await page.getByRole('button', { name: /Responder com uma mensagem/ }).click();
  const inputs = page.getByPlaceholder('Nome da opção');
  await inputs.last().fill('Promoção do mês');

  // prévia do WhatsApp mostra o submenu com "Voltar"
  await expect(page.getByText('1. Promoção do mês')).toBeVisible();
  await expect(page.getByText('0. Voltar')).toBeVisible();

  // conversa de teste (sem salvar)
  await page.getByRole('button', { name: /Menu principal/ }).first().click();
  await page.getByRole('button', { name: 'Testar conversa' }).click();
  await page.getByRole('button', { name: 'Oi', exact: true }).click();
  await expect(page.getByText('Como posso te ajudar?').last()).toBeVisible();
  await page.getByRole('button', { name: '1', exact: true }).click();
  await expect(page.getByText('Qual serviço você deseja?')).toBeVisible();

  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Tudo salvo')).toBeVisible();
  await page.reload();
  await expect(page.getByPlaceholder('Nome da opção').last()).toHaveValue('Mais opções');
});

test('robô: perguntas antes de confirmar o agendamento (observação e pergunta do negócio)', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: 'Robô de atendimento', exact: true }).click();
  await page.getByTitle('O que acontece quando o cliente escolhe').first().click();
  const box = page.getByRole('region', { name: /Perguntas antes de confirmar/ });
  await box.getByRole('switch', { name: /Pedir uma observação/ }).click();
  await box.getByLabel('O que o robô pergunta').fill('Quer avisar algo ao barbeiro?');
  // sugestões prontas do ramo: um toque e a pergunta entra
  await box.getByRole('button', { name: 'É a sua primeira vez aqui?' }).click();
  await expect(box.getByLabel('Pergunta 1', { exact: true })).toHaveValue('É a sua primeira vez aqui?');
  await expect(box.getByRole('checkbox', { name: /pode pular/ }).first()).toBeChecked();
  await expect(page.getByText('Alterações não salvas')).toBeVisible();

  // conversa de teste (com o rascunho, sem salvar): depois do horário, o robô faz as perguntas e mostra as respostas no resumo
  await page.getByRole('button', { name: 'Testar conversa' }).click();
  const msg = page.getByLabel('Mensagem de teste, escrita como se fosse o cliente');
  const say = async (t: string) => {
    await msg.fill(t);
    await msg.press('Enter');
  };
  await say('oi');
  await expect(page.getByText('Como posso te ajudar?').last()).toBeVisible();
  // agendar, serviço, profissional, dia e horário: sempre a primeira opção
  const asked = page.getByText('É a sua primeira vez aqui?').last();
  for (let i = 0; i < 7 && !(await asked.isVisible()); i++) {
    await say('1');
    await page.waitForTimeout(400);
  }
  await expect(asked).toBeVisible();
  await say('sim');
  await expect(page.getByText('Quer avisar algo ao barbeiro?').last()).toBeVisible();
  await say('Degradê baixo');
  await expect(page.getByText('Degradê baixo').last()).toBeVisible();
  await expect(page.getByText(/É a sua primeira vez aqui:/).last()).toBeVisible();
});

test('agenda e conexões abrem sem erro', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page);
  // o nome do link inclui o aviso de novos ("Agenda, 1 agendamento novo")
  await page.getByRole('link', { name: /^Agenda/ }).first().click();
  await expect(page.getByRole('button', { name: /Agendar/ })).toBeVisible();
  await page.getByRole('link', { name: 'Meu WhatsApp' }).click();
  await expect(page.getByText('WhatsApp principal')).toBeVisible();
  await page.getByRole('link', { name: 'Configurações' }).click();
  await expect(page.getByText('Os horários começam de quanto em quanto tempo?')).toBeVisible();
  expect(errors).toEqual([]);
});

test('robô: colocar foto numa opção e na capa do menu', async ({ page }) => {
  await login(page);
  await page.getByRole('link', { name: 'Robô de atendimento', exact: true }).click();
  await expect(page.getByText('2. Menu de opções')).toBeVisible();

  // foto da 2ª opção
  await page.getByRole('button', { name: /Adicionar foto|Trocar foto/ }).nth(1).click();
  await expect(page.getByText('Escolher foto')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles(new URL('./fixtures/pizza.jpg', import.meta.url).pathname);
  await expect(page.getByText('Escolher foto')).toBeHidden();

  // prévia mostra a foto com o número da opção na legenda
  const phone = page.locator('div.rounded-\\[2rem\\]');
  await expect(phone.locator('img')).not.toHaveCount(0);

  // teste de conversa: a primeira resposta inclui foto
  await page.getByRole('button', { name: 'Testar conversa' }).click();
  await page.getByRole('button', { name: 'Oi', exact: true }).click();
  await expect(phone.locator('img[src^="/api/media/"]').first()).toBeVisible();

  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Tudo salvo')).toBeVisible();
});

test('admin do SaaS: Google Agenda configurado pelo painel', async ({ page }) => {
  await login(page);
  await page.goto('/admin?aba=plataforma');
  await expect(page.getByTestId('google-redirect')).toContainText('/api/google/callback');
  await page.getByLabel('ID do cliente').fill('456-e2e.apps.googleusercontent.com');
  await page.getByLabel('Chave secreta do cliente').fill('GOCSPX-e2e');
  await page.getByLabel('Chave secreta do cliente').locator('xpath=ancestor::*[.//button[normalize-space()="Salvar"]][1]').getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('Configurado aqui')).toBeVisible();
  await expect(page.getByText('456-e2e', { exact: false })).toBeVisible();
  // desfaz, para não deixar o Google "disponível" para os outros testes
  const auth = (await (await page.request.post('/api/auth/login', { data: { email: 'admin@sempraberto.local', password: 'admin12345' } })).json()) as { accessToken: string };
  expect((await page.request.delete('/api/admin/google', { headers: { authorization: `Bearer ${auth.accessToken}` } })).ok()).toBe(true);
});

test('admin do SaaS: confirmação do número no teste grátis', async ({ page }) => {
  await login(page);
  await page.goto('/admin?aba=plataforma');
  const card = page.getByRole('heading', { name: 'Confirmação do número no teste grátis' }).locator('xpath=ancestor::*[.//button[normalize-space()="Salvar"]][1]');
  // no CI nada sai de verdade: o envio é simulado até configurar o WhatsApp ou o SMS
  await expect(card.getByText('Simulada (desenvolvimento)')).toBeVisible();
  await expect(card.getByLabel('Número que envia os códigos')).toBeVisible();
  await expect(card.getByLabel('Endereço (URL)')).toBeVisible();
  // o SMS só liga depois de configurado; ligado, ele desliga o WhatsApp para os códigos
  await expect(card.getByRole('checkbox', { name: /Mandar os códigos por SMS/ })).toBeDisabled();
  await card.getByLabel('Endereço (URL)').fill('ftp://errado');
  await card.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(card.getByText(/Use https:\/\//)).toBeVisible();
});

test('admin do SaaS: Efí com o passo a passo de cada ambiente', async ({ page }) => {
  await login(page);
  await page.goto('/admin?aba=cobranca');
  await page.getByTestId('billing-provider').selectOption('efi');
  const steps = page.getByTestId('efi-checklist');
  await steps.locator('summary').click();
  await expect(steps).toContainText('cobv.write');
  await expect(steps).toContainText('Meus certificados');
  await page.getByRole('button', { name: /^Produção/ }).click();
  await expect(page.getByTestId('efi-checklist')).toContainText('O que ligar na conta da Efí (Produção)');
  // volta para o modo manual, como os outros testes esperam
  await page.getByTestId('billing-provider').selectOption('manual');
  await expect(page.getByTestId('billing-provider')).toHaveValue('manual');
});
