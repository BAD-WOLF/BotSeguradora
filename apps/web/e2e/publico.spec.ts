import { expect, test } from '@playwright/test';
import { HOME } from './helpers';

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
  await page.goto('/register');
  await page.getByLabel('Nome da empresa').fill('Barbearia Teste');
  await page.getByLabel('Seu nome').fill('Ana Souza');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel(/^Senha/).fill('senhaforte123');
  await page.getByLabel('Confirme a senha').fill('senhaforte123');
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

  // padrão para quem ainda não assinou: o Profissional, com fotos e lembretes; a API fica para o Equipe
  await expect(page.getByTestId('guia-plano')).toHaveText('Profissional');
  await expect(steps.getByRole('heading', { name: 'Coloque fotos nas opções' })).toBeVisible();
  await expect(steps.getByRole('heading', { name: 'Ligue os lembretes automáticos' })).toBeVisible();
  await expect(locked).toContainText('API para programadores');
  await expect(locked).toContainText('Equipe');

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

  // Equipe: tudo liberado, inclusive a integração com outros sistemas
  await page.getByRole('tab', { name: 'Equipe' }).click();
  await expect(steps.getByRole('heading', { name: 'Ligue ao seu sistema (para programadores)' })).toBeVisible();
  await expect(locked).toHaveCount(0);
});

test('cadastro exige a senha confirmada', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Nome da empresa').fill('Salão Confere');
  await page.getByLabel('Seu nome').fill('Ana');
  await page.getByLabel('E-mail').fill('salao.confere@gmail.com');
  await page.getByLabel(/^Senha/).fill('senhaforte123');
  await page.getByLabel('Confirme a senha').fill('senhaforte124');
  await expect(page.getByText('As senhas não são iguais.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Começar teste grátis/ })).toBeDisabled();
  await page.getByLabel('Confirme a senha').fill('senhaforte123');
  await expect(page.getByText('As senhas não são iguais.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Começar teste grátis/ })).toBeEnabled();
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
