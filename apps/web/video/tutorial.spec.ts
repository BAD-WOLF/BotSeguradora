import { expect, test, type WebSocketRoute } from '@playwright/test';
import QRCode from 'qrcode';
import { click, Film, OVERLAY, point, type } from './film';

/*
 * Vídeo tutorial do "Como usar": do cadastro ao robô funcionando, gravado no painel de verdade.
 * O QR Code do final é um código de exemplo: o WhatsApp de verdade só gera o código para quem vai ler na hora.
 */

const OUT = new URL('../public/como-usar/', import.meta.url).pathname;

test('grava o vídeo tutorial', async ({ page, request }) => {
  const email = `barbeariadoze${Date.now()}@gmail.com`;
  const password = 'minhasenha123';
  const phone = `(71) 9${String(Date.now()).slice(-8)}`;
  let socket: WebSocketRoute | null = null;
  // a conexão em tempo real passa por aqui: no fim, entregamos ao painel um QR Code de exemplo
  await page.routeWebSocket(/socket\.io/, (ws) => {
    socket = ws;
    ws.connectToServer();
  });
  await page.addInitScript(OVERLAY);

  // e-mails: caixa de testes (EMAIL_TRANSPORT=outbox) ou o Mailpit do make dev
  const mailpit = process.env.MAILPIT_URL ?? 'http://localhost:8025';
  const mailText = async (subject: RegExp) => {
    const out = await request.get(`/api/dev/outbox?to=${email}`);
    if (out.ok()) return ((await out.json()) as { subject: string; text: string }[]).find((m) => subject.test(m.subject))?.text ?? '';
    const found = (await (await request.get(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()) as { messages?: { ID: string; Subject: string }[] };
    const id = found.messages?.find((m) => subject.test(m.Subject))?.ID;
    return id ? ((await (await request.get(`${mailpit}/api/v1/message/${id}`)).json()) as { Text: string }).Text : '';
  };
  const waitMail = async (subject: RegExp, re: RegExp) => {
    let hit = '';
    await expect.poll(async () => (hit = re.exec(await mailText(subject))?.[1] ?? '')).not.toBe('');
    return hit;
  };

  // o código sai pelo WhatsApp da plataforma (o número da conta de demonstração); no desenvolvimento,
  // uma cópia chega na caixa de e-mails de teste, e é dela que o roteiro lê o código
  const admin = (await (await request.post('/api/auth/login', { data: { email: 'admin@sempraberto.local', password: 'admin12345' } })).json()) as { accessToken: string };
  const A = { authorization: `Bearer ${admin.accessToken}` };
  const demoInstance = ((await (await request.get('/api/instances', { headers: A })).json()) as { id: string }[])[0]!.id;
  await request.put('/api/admin/verification', { headers: A, data: { whatsappInstanceId: demoInstance } });

  const film = new Film(page, 9);
  try {
    await page.goto('/');
    await page.waitForTimeout(800);
    const cdp = await film.start();
    await film.card('Sempraberto, do zero ao robô funcionando', 'Cadastro, configuração, teste do robô e um cliente agendando sozinho pelo WhatsApp.', 4200);
    await film.hideCard();

    // 1. cadastro
    await film.say('Esta é a página inicial. Para começar, toque em <b>Testar grátis</b>.', { step: true });
    await click(page, page.getByRole('link', { name: /Testar grátis/ }).first());
    await expect(page.getByLabel('Nome da empresa')).toBeVisible();
    await film.say('Preencha o nome da empresa e <b>escolha o tipo do seu negócio</b>: o robô já vem pronto para o seu ramo.', { hold: 600 });
    await type(page, page.getByLabel('Nome da empresa'), 'Barbearia do Zé');
    const seg = page.getByLabel('Tipo do negócio');
    await point(page, seg);
    await seg.selectOption('barbearia');
    await page.waitForTimeout(900);
    await type(page, page.getByLabel('Seu nome'), 'José');
    await film.say('Coloque o seu WhatsApp com DDD: ele confirma a conta. Cada número tem um teste grátis.', { hold: 400 });
    await type(page, page.getByLabel(/Seu WhatsApp/), phone);
    await type(page, page.getByLabel('E-mail'), email);
    await type(page, page.getByLabel(/^Senha/), password);
    await type(page, page.getByLabel('Confirme a senha'), password);
    await click(page, page.getByRole('button', { name: /Começar teste grátis/ }));

    // 2. e-mail e WhatsApp
    await expect(page.getByRole('heading', { name: /Confirme o seu e-mail/ })).toBeVisible();
    await film.say('Enviamos um e-mail. Abra o Gmail e toque em <b>Confirmar meu e-mail</b>.', { step: true, hold: 3400 });
    const link = await waitMail(/Confirme/, /(verificar-email\?token=[\w-]+)/);
    await page.goto(`/${link}`);
    await expect(page.getByRole('heading', { name: 'Confirme o seu WhatsApp' })).toBeVisible();
    await film.say('Agora o WhatsApp: toque em <b>Receber o código</b> e digite os 6 números que chegarem.', { hold: 1600 });
    await click(page, page.getByRole('button', { name: 'Receber o código' }));
    await expect(page.getByText(/Mandamos o código/)).toBeVisible();
    await page.waitForTimeout(1600);
    const code = await waitMail(/Código de verificação/, /código é (\d{6})/);
    await type(page, page.getByLabel('Código de 6 números'), code);
    await click(page, page.getByRole('button', { name: 'Confirmar' }));
    await expect(page.getByRole('heading', { name: /Número confirmado/ })).toBeVisible();
    await film.say('Número confirmado: o teste grátis está liberado.', { hold: 1800 });
    await click(page, page.getByRole('button', { name: /^Continuar/ }));

    // 3. onde e quando
    const address = page.getByLabel('Endereço');
    await expect(address).toBeVisible();
    await film.say('São só 3 telas. Primeiro: onde fica e quando abre.', { step: true, hold: 1800 });
    await type(page, address, 'Rua das Flores, 120 - Centro');
    await film.say('O horário já vem sugerido. Ajuste o que for diferente: o robô só oferece horários dentro dele.', { hold: 2800 });
    await page.mouse.wheel(0, 380);
    await page.waitForTimeout(1000);
    await click(page, page.getByRole('button', { name: 'Continuar' }));

    // 4. serviços e duração
    await expect(page.getByRole('heading', { name: /O que os clientes podem agendar/ })).toBeVisible();
    await film.say('Os serviços vêm sugeridos. A duração é como você quiser: <b>tempo fixo</b>, <b>de tanto a tanto</b> ou <b>sem duração</b>.', { step: true, hold: 3200 });
    const rows = page.locator('li').filter({ has: page.getByLabel('Tipo de duração') });
    // Barba: de 20 a 30 minutos
    await point(page, rows.nth(1).getByLabel('Tipo de duração'));
    await rows.nth(1).getByLabel('Tipo de duração').selectOption('range');
    await page.waitForTimeout(600);
    await point(page, rows.nth(1).getByLabel('Duração máxima'));
    await rows.nth(1).getByLabel('Duração máxima').selectOption('30');
    await film.say('Na faixa, o cliente vê "20 a 30 min" e a agenda reserva o tempo maior, para não encavalar.', { hold: 2600 });
    // um serviço novo sem duração
    await click(page, page.getByRole('button', { name: '+ Adicionar serviço' }));
    await type(page, page.getByRole('textbox', { name: 'Serviço' }).last(), 'Sobrancelha');
    await point(page, rows.last().getByLabel('Tipo de duração'));
    await rows.last().getByLabel('Tipo de duração').selectOption('none');
    await page.waitForTimeout(600);
    await type(page, page.getByLabel(/Preço/).last(), '15,00');
    await film.say('Sem duração: o cliente não vê tempo nenhum, só o preço.', { hold: 2200 });
    await click(page, page.getByRole('button', { name: 'Continuar' }));

    // 5. quem atende
    await expect(page.getByRole('heading', { name: 'Quem atende?' })).toBeVisible();
    await film.say('Quem atende? Cada nome tem a sua própria agenda. Vamos colocar mais um barbeiro.', { step: true, hold: 2000 });
    await click(page, page.getByRole('button', { name: '+ Adicionar outra pessoa' }));
    await type(page, page.getByRole('textbox', { name: /Barbeiro 2|Nome/ }).last(), 'João');
    await click(page, page.getByRole('button', { name: 'Salvar e testar o robô' }));

    // 6. teste do robô
    await expect(page.getByRole('heading', { name: /Seu robô já marca horários/ })).toBeVisible();
    await film.say('Teste como se fosse um cliente (é só um teste: nada fica marcado). Opção 3: serviços e preços.', { step: true, hold: 1400 });
    const input = page.getByRole('textbox', { name: /Mensagem de teste/ });
    const send = async (text: string, hold = 1500) => {
      await type(page, input, text);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(hold);
    };
    await send('oi', 1600);
    await send('3', 2600);
    film.markPoster();
    await film.say('Os seus preços, com a duração fixa, a faixa e o serviço sem duração.', { hold: 2600 });
    await send('4', 2200);

    // 7. perguntas antes de confirmar (opcional): observação e pergunta do negócio
    await click(page, page.getByRole('button', { name: 'Ir para o painel' }));
    await page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ }).waitFor();
    await film.say('Quer saber algo do cliente antes de marcar? Em <b>Robô de atendimento</b>, abra o <b>Agendar horário</b>.', { step: true, hold: 1200 });
    await click(page, page.getByRole('complementary').getByRole('link', { name: 'Robô de atendimento' }));
    await click(page, page.getByTitle('O que acontece quando o cliente escolhe').first());
    const notes = page.getByRole('switch', { name: /Pedir uma observação/ });
    await notes.scrollIntoViewIfNeeded();
    await film.say('Em <b>Perguntas antes de confirmar</b>: ligue a observação e escreva o que o robô pergunta.', { hold: 600 });
    await click(page, notes);
    await type(page, page.getByLabel('O que o robô pergunta'), 'Quer avisar algo ao barbeiro? Ex.: o tipo de corte.');
    await film.say('E acrescente perguntas suas. As respostas ficam guardadas no agendamento.', { hold: 600 });
    await click(page, page.getByRole('button', { name: 'É a sua primeira vez aqui?' }));
    await page.waitForTimeout(800);
    await click(page, page.getByRole('button', { name: 'Salvar', exact: true }).first());
    await expect(page.getByText('Tudo salvo')).toBeVisible();
    await page.waitForTimeout(800);

    // 8. WhatsApp
    await click(page, page.getByRole('complementary').getByRole('link', { name: 'Meu WhatsApp' }));
    await film.say('Agora conecte o seu WhatsApp: toque em <b>Conectar</b> e depois em <b>Gerar QR Code</b>.', { step: true, hold: 1400 });
    await click(page, page.getByRole('button', { name: 'Conectar', exact: true }));
    await click(page, page.getByRole('button', { name: 'Gerar QR Code' }));
    const login = (await (await request.post('/api/auth/login', { data: { email, password } })).json()) as { accessToken: string };
    const H = { authorization: `Bearer ${login.accessToken}` };
    const inst = ((await (await request.get('/api/instances', { headers: H })).json()) as { id: string }[])[0]!;
    const qr = await QRCode.toDataURL('Sempraberto: QR Code de exemplo do video tutorial', { margin: 1, width: 320 });
    await page.waitForTimeout(1000);
    socket!.send(`42${JSON.stringify(['wa:qr', { instanceId: inst.id, qr, attempt: 1, max: 5 }])}`);
    socket!.send(`42${JSON.stringify(['wa:status', { instanceId: inst.id, status: 'qr' }])}`);
    await expect(page.locator('img[src^="data:image"]').first()).toBeVisible();
    await film.say('No celular: WhatsApp, <b>Configurações</b>, <b>Dispositivos conectados</b>, <b>Conectar dispositivo</b>. Aponte para o código.', { hold: 4600 });
    await film.say('(Neste vídeo o código e a conexão são de exemplo. No seu painel aparecem os de verdade.)', { hold: 1600 });
    // conexão de exemplo: o painel relê a lista do servidor, então a lista também mostra "conectado"
    await page.route('**/api/instances', async (route) => {
      const r = await route.fetch();
      const list = (await r.json()) as { id: string }[];
      await route.fulfill({ response: r, json: list.map((i) => (i.id === inst.id ? { ...i, status: 'connected', phone: '5571984056597' } : i)) });
    });
    socket!.send(`42${JSON.stringify(['wa:status', { instanceId: inst.id, status: 'connected', phone: '5571984056597' }])}`);
    await page.waitForTimeout(1800);
    const close = page.getByRole('dialog').getByRole('button', { name: /Fechar/ });
    if (await close.isVisible()) await click(page, close);

    // 9. um cliente agenda sozinho pelo WhatsApp
    await film.say('Pronto. Agora veja um cliente mandando mensagem no seu WhatsApp: o robô responde e agenda sozinho.', { step: true, hold: 1200 });
    await click(page, page.getByRole('complementary').getByRole('link', { name: /^Conversas/ }));
    const customer = async (text: string, hold = 2300) => {
      const r = await request.post('/api/dev/simulate-inbound', { headers: H, data: { instanceId: inst.id, text, name: 'Marcos', phone: '5571988887777' } });
      expect(r.ok()).toBe(true);
      await page.waitForTimeout(hold);
    };
    await customer('oi', 2000);
    await film.say('Chegou mensagem nova: a bolinha vermelha em <b>Conversas</b> mostra quantas.', { hold: 1600 });
    const conv = page.getByRole('listitem').filter({ hasText: 'Marcos' }).first();
    await expect(conv).toBeVisible();
    await click(page, conv.getByRole('button'));
    await film.say('O cliente Marcos escolhe: agendar, o serviço, o barbeiro, o dia e o horário.', { hold: 600 });
    for (const t of ['1', '1', '3', '1', '3']) await customer(t, 2100);
    await film.say('Depois, o robô faz as suas perguntas: a primeira vez dele e a observação.', { hold: 400 });
    await customer('sim', 2200);
    await customer('Degradê, máquina 2 dos lados', 2800);
    await film.say('No resumo, ele confere tudo, com as respostas, e confirma. O horário já fica marcado.', { hold: 400 });
    await customer('1', 3400);
    await expect(page.getByTestId('marca-agendamento').first()).toBeVisible();
    await film.say('A bolinha vermelha em <b>Agenda</b> avisa que chegou agendamento novo. Toque nela.', { hold: 2600 });
    await click(page, page.getByRole('complementary').getByRole('link', { name: /^Agenda/ }));
    await expect(page.getByTestId('agenda-mes')).toBeVisible();
    await film.say('Aqui está, no mês inteiro, marcado como <b>novo</b>. Ninguém precisou responder nada.', { hold: 2600 });
    await click(page, page.getByTestId('agenda-mes').getByRole('button', { name: /Marcos/ }).first());
    await expect(page.getByRole('dialog')).toBeVisible();
    await film.say('E nos detalhes do horário estão as respostas do cliente e a observação.', { hold: 3600 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    await page.evaluate(() => (window as unknown as { __ttCaption: (a: string, b: string) => void }).__ttCaption('', ''));
    film.closeCue();
    await film.card('Pronto! O robô já atende e agenda sozinho.', 'Sempraberto é um produto VieiraTechnology · vieiratechnology.github.io · WhatsApp (71) 98405-6597', 5200);

    await cdp.send('Page.stopScreencast');
    const secs = film.render('tutorial', OUT);
    console.log(`vídeo: ${secs.toFixed(1)} s, ${film.frames.length} quadros, ${film.cues.length} legendas`);
  } finally {
    // volta a configuração da plataforma como estava
    await request.put('/api/admin/verification', { headers: A, data: { whatsappInstanceId: null } });
  }
});
