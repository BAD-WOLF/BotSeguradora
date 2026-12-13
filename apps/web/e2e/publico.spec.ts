import { expect, test } from '@playwright/test';
import { confirmEmail, confirmPhone, fillRegister, HOME } from './helpers';

test('visitante vê a apresentação com a marca e o botão "Como usar"', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Seu WhatsApp atendendo sozinho/ })).toBeVisible();
  await expect(page.getByText('Sempraberto').first()).toBeVisible();
  await page.getByRole('link', { name: /Como usar/ }).first().click();
  await expect(page).toHaveURL(/\/como-usar$/);
  await expect(page.getByRole('heading', { name: 'Como usar o Sempraberto' })).toBeVisible();
  // prints reais do passo a passo carregam
  const firstShot = page.locator('img[src^="/como-usar/"]').first();
  await expect(firstShot).toBeVisible();
  expect(await firstShot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test('login também tem o botão "Como usar"', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('link', { name: /Como usar/ }).click();
  await expect(page.getByRole('heading', { name: 'Como usar o Sempraberto' })).toBeVisible();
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

test('primeiro acesso: confirma o e-mail e o assistente deixa o robô pronto em 3 telas', async ({ page }) => {
  const email = `teste${Date.now()}@gmail.com`;
  // o tipo do negócio começa vazio: quem cria a conta escolhe
  await page.goto('/register');
  await expect(page.getByLabel('Tipo do negócio')).toHaveValue('');
  await fillRegister(page, { company: 'Barbearia Teste', name: 'Ana Souza', email });
  await page.getByRole('button', { name: /Começar teste grátis/ }).click();

  // antes de tudo: confirmar o e-mail (o link chega por e-mail; nos testes vem da caixa de saída)
  await expect(page.getByRole('heading', { name: /Confirme o seu e-mail/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Agenda', exact: true })).toHaveCount(0); // nada do painel aparece
  await confirmEmail(page, email);
  await expect(page.getByText(/E-mail confirmado/)).toBeVisible();

  // depois: confirmar o WhatsApp, que libera o teste grátis (o número digitado no cadastro já vem preenchido)
  await expect(page.getByLabel('Seu WhatsApp, com DDD')).not.toHaveValue('');
  await page.goto('/agenda');
  await expect(page.getByRole('heading', { name: 'Confirme o seu WhatsApp' })).toBeVisible(); // não dá para pular
  expect(await confirmPhone(page, email)).toBe(true);

  // o assistente: tudo sugerido pelo ramo, com o nome da pessoa
  await expect(page).toHaveURL(/\/comecar$/);
  await expect(page.getByRole('heading', { name: /Oi, Ana!/ })).toBeFocused();
  // tentar fugir para outra tela volta para o assistente
  await page.goto('/agenda');
  await expect(page).toHaveURL(/\/comecar$/);
  await page.getByLabel('Endereço').fill('Rua das Flores, 120 - Centro');
  await page.getByRole('checkbox', { name: 'Sábado' }).uncheck();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByRole('heading', { name: 'O que os clientes podem agendar?' })).toBeFocused();
  await expect(page.getByLabel('Serviço').first()).toHaveValue('Corte');
  await page.getByLabel('Preço (R$)').first().fill('45');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByLabel('Barbeiro')).toHaveValue('Ana');
  await page.getByRole('button', { name: /Salvar e testar o robô/ }).click();

  // o robô já responde com os dados reais, nada de exemplo
  await expect(page.getByRole('heading', { name: 'Seu robô já marca horários!' })).toBeVisible();
  const msg = page.getByLabel(/Mensagem de teste/);
  await msg.fill('oi');
  await msg.press('Enter');
  await expect(page.getByText('Como posso te ajudar?')).toBeVisible();
  await msg.fill('4');
  await msg.press('Enter');
  await expect(page.getByText(/Rua das Flores, 120 - Centro/)).toBeVisible();
  await expect(page.getByText(/Segunda a sexta, das 9h às 19h/)).toBeVisible();
  await expect(page.getByText(/Rua Exemplo/)).toHaveCount(0);
  await msg.fill('3');
  await msg.press('Enter');
  await expect(page.getByText(/\*?Corte\*?: R\$\s?45,00/)).toBeVisible();

  await page.getByRole('button', { name: 'Ir para o painel' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  await page.getByRole('link', { name: 'Agenda', exact: true }).click();
  await expect(page).toHaveURL(/\/agenda$/);
  // o guia continua acessível pelo menu
  await page.getByRole('link', { name: /Como usar/ }).first().click();
  await expect(page.getByRole('heading', { name: 'Como usar o Sempraberto' })).toBeVisible();
});

test('"Como usar" muda conforme o plano escolhido', async ({ page }) => {
  await page.goto('/como-usar');
  const steps = page.getByTestId('guia-passos');
  const locked = page.getByTestId('guia-bloqueados');

  // padrão para quem ainda não assinou: o Profissional, com fotos e lembretes; a API fica para o Rede
  await expect(page.getByTestId('guia-plano')).toHaveText('Profissional');
  await expect(steps.getByRole('heading', { name: 'Coloque fotos nas opções' })).toBeVisible();
  await expect(steps.getByRole('heading', { name: 'Ligue os lembretes automáticos' })).toBeVisible();
  await expect(locked).toContainText('API para programadores');
  await expect(locked).toContainText('Rede');

  // Essencial: sem os passos de fotos, lembretes, Google Agenda e formulários (aparecem como dos planos de cima)
  await page.getByRole('tab', { name: 'Essencial' }).click();
  await expect(page).toHaveURL(/plano=starter/);
  await expect(page.getByTestId('guia-plano')).toHaveText('Essencial');
  await expect(steps.getByRole('heading', { name: 'Coloque fotos nas opções' })).toHaveCount(0);
  await expect(steps.getByRole('heading', { name: 'Ligue os lembretes automáticos' })).toHaveCount(0);
  await expect(steps.getByText('Se quiser, coloque uma foto')).toHaveCount(0);
  await expect(steps.getByText('No Essencial: 1 número de WhatsApp.')).toBeVisible();
  for (const f of ['Fotos no robô', 'Lembretes automáticos', 'Google Agenda', 'Formulários']) await expect(locked).toContainText(f);

  // do cadeado, vai direto para o passo a passo do plano que tem o recurso
  await locked.getByRole('button', { name: 'Ver o passo a passo do Profissional' }).first().click();
  await expect(page.getByTestId('guia-plano')).toHaveText('Profissional');

  // Rede: tudo liberado, inclusive a integração com outros sistemas
  await page.getByRole('tab', { name: 'Rede' }).click();
  await expect(steps.getByRole('heading', { name: 'Ligue ao seu sistema (para programadores)' })).toBeVisible();
  await expect(locked).toHaveCount(0);
});

test('cadastro exige a senha confirmada e o tipo do negócio', async ({ page }) => {
  await fillRegister(page, { company: 'Salão Confere', name: 'Ana', email: 'salao.confere@gmail.com', segment: 'salao' });
  await page.getByLabel('Confirme a senha').fill('senhaforte124');
  await expect(page.getByText('As senhas não são iguais.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Começar teste grátis/ })).toBeDisabled();
  await page.getByLabel('Confirme a senha').fill('senhaforte123');
  await expect(page.getByText('As senhas não são iguais.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Começar teste grátis/ })).toBeEnabled();
  // sem escolher o tipo do negócio, não cria: nada vem escolhido de fábrica
  await page.reload();
  await page.getByLabel('Nome da empresa').fill('Salão Confere');
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByLabel(/Seu WhatsApp/).fill('(71) 98888-1111');
  await page.getByLabel('E-mail').fill('salao.confere@gmail.com');
  await page.getByLabel(/^Senha/).fill('senhaforte123');
  await page.getByLabel('Confirme a senha').fill('senhaforte123');
  await expect(page.getByLabel('Tipo do negócio')).toHaveValue('');
  await expect(page.getByRole('button', { name: /Começar teste grátis/ })).toBeDisabled();
});

test('um teste grátis por número: a segunda conta com o mesmo WhatsApp fica sem teste grátis', async ({ page, browser }) => {
  const phone = `(71) 9${String(Date.now()).slice(-8)}`;
  const first = `numero1${Date.now()}@gmail.com`;
  await fillRegister(page, { company: 'Primeira', name: 'Rui', email: first, phone });
  await page.getByRole('button', { name: /Começar teste grátis/ }).click();
  await confirmEmail(page, first);
  expect(await confirmPhone(page, first)).toBe(true);

  const other = await (await browser.newContext()).newPage();
  const second = `numero2${Date.now()}@gmail.com`;
  await fillRegister(other, { company: 'Segunda', name: 'Rui', email: second, phone });
  await other.getByRole('button', { name: /Começar teste grátis/ }).click();
  await confirmEmail(other, second);
  expect(await confirmPhone(other, second)).toBe(false);
  await other.getByRole('button', { name: 'Configurar depois' }).click();
  // sem teste grátis, o WhatsApp não liga sozinho: o painel avisa e oferece os planos
  await expect(other.getByRole('link', { name: /O teste grátis acabou/ })).toBeVisible();
});

test('Como usar tem o vídeo tutorial, com capa e legendas', async ({ page }) => {
  await page.goto('/como-usar');
  const video = page.getByTestId('video-tutorial');
  await expect(video).toBeVisible();
  await expect(page.getByRole('heading', { name: /Assista: do cadastro ao robô funcionando/ })).toBeVisible();
  for (const [file, type] of [['tutorial.mp4', 'video/mp4'], ['tutorial.vtt', 'text/vtt'], ['tutorial.jpg', 'image/jpeg']]) {
    const r = await page.request.get(`/como-usar/${file}`);
    expect(r.status(), file).toBe(200);
    expect(r.headers()['content-type'], file).toContain(type);
  }
  // o vídeo carrega de verdade (duração conhecida)
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(60);
});

test('quatro planos, cada um pouco acima do anterior, com a diferença à vista', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('radio', { name: 'Mensal' }).click();
  const price = (id: string) => page.getByTestId(`plano-${id}`).locator('.text-4xl');
  await expect(price('starter')).toHaveText('R$ 49,90');
  await expect(price('pro')).toHaveText('R$ 62,90');
  await expect(price('business')).toHaveText('R$ 79,90');
  await expect(price('enterprise')).toHaveText('R$ 99,90');
  await expect(page.getByTestId('diferenca-pro')).toHaveText('Só R$ 13,00 a mais por mês que o Essencial');
  await expect(page.getByTestId('diferenca-business')).toContainText('R$ 17,00');
  await expect(page.getByTestId('diferenca-enterprise')).toContainText('R$ 20,00');
  // quem precisa de mais que o último plano fala com a VieiraTechnology
  await expect(page.getByRole('link', { name: 'Falar com a VieiraTechnology' }).first()).toHaveAttribute('href', /wa\.me\/5571984056597/);
});
