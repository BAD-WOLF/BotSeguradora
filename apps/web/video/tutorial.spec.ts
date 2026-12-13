import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator, type Page, type WebSocketRoute } from '@playwright/test';
import QRCode from 'qrcode';

/*
 * Vídeo tutorial: do cadastro ao robô funcionando, gravado no painel de verdade.
 * A tela é filmada quadro a quadro (JPEG) pelo próprio Chrome; o ffmpeg junta tudo em MP4.
 * As legendas aparecem na tela e também vão para um arquivo .vtt (leitor de tela e legenda do player).
 * O QR Code do final é um código de exemplo: o WhatsApp de verdade só gera o código para quem vai ler na hora.
 */

const OUT = new URL('../public/como-usar/', import.meta.url).pathname;
const W = 1280;
const H = 800;
/** faixa da legenda, abaixo do painel: a legenda nunca cobre um botão */
const BAND = 80;

interface Cue { start: number; end: number; text: string }

/** Cursor visível, anel de clique e barra de legenda, desenhados por cima do painel. */
const OVERLAY = `
(() => {
  const css = \`
    #tt-cursor{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:26px;height:26px;transform:translate(-3px,-2px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
    .tt-ring{position:fixed;z-index:2147483646;pointer-events:none;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:3px solid #f59e0b;animation:tt-ring .55s ease-out forwards}
    @keyframes tt-ring{from{transform:scale(.3);opacity:1}to{transform:scale(1.25);opacity:0}}
    #root{height:calc(100vh - ${BAND}px)!important;overflow:auto!important}
    #tt-cap{position:fixed;left:0;right:0;bottom:0;height:${BAND}px;z-index:2147483645;pointer-events:none;display:flex;flex-direction:column;justify-content:center;
      background:#0f172a;color:#fff;font:600 20px/1.3 Inter,system-ui,sans-serif;padding:0 40px;text-align:center;border-top:3px solid #14b8a6}
    #tt-cap small{display:block;font:700 12px/1.2 Inter,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#5eead4;margin-bottom:5px}
    #tt-card{position:fixed;inset:0;z-index:2147483644;display:grid;place-items:center;background:linear-gradient(135deg,#0f766e,#134e4a);color:#fff;font-family:Inter,system-ui,sans-serif;text-align:center}
    #tt-card h1{font-size:46px;font-weight:800;margin:0 0 14px}
    #tt-card p{font-size:22px;opacity:.9;margin:0}
  \`;
  const boot = () => {
    if (document.getElementById('tt-cursor')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const c = document.createElement('div'); c.id = 'tt-cursor';
    c.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 2l7.5 19 2.6-7.6L21 11z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.body.appendChild(c);
    const pos = JSON.parse(sessionStorage.getItem('tt-pos') || '[640,360]');
    c.style.left = pos[0] + 'px'; c.style.top = pos[1] + 'px';
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; sessionStorage.setItem('tt-pos', JSON.stringify([e.clientX, e.clientY])); }, true);
    addEventListener('mousedown', (e) => { const r = document.createElement('div'); r.className = 'tt-ring'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; document.body.appendChild(r); setTimeout(() => r.remove(), 600); }, true);
    const cap = sessionStorage.getItem('tt-cap'); window.__ttCaption(...(cap ? JSON.parse(cap) : ['', '']));
  };
  window.__ttCaption = (step, text) => {
    sessionStorage.setItem('tt-cap', JSON.stringify([step, text]));
    let el = document.getElementById('tt-cap');
    if (!el) { el = document.createElement('div'); el.id = 'tt-cap'; document.body.appendChild(el); }
    el.innerHTML = text ? (step ? '<small>' + step + '</small>' : '') + '<div>' + text + '</div>' : '';
  };
  window.__ttCard = (title, sub) => {
    let el = document.getElementById('tt-card');
    if (!title) { el?.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'tt-card'; document.body.appendChild(el); }
    el.innerHTML = '<div><h1>' + title + '</h1><p>' + sub + '</p></div>';
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', boot); else boot();
})();
`;

class Film {
  frames: { file: string; t: number }[] = [];
  cues: Cue[] = [];
  dir = mkdtempSync(join(tmpdir(), 'tutorial-'));
  private n = 0;
  private open: { start: number; text: string } | null = null;
  private steps = 0;
  constructor(private page: Page, private total: number) {}

  async start() {
    const cdp = await this.page.context().newCDPSession(this.page);
    cdp.on('Page.screencastFrame', (f) => {
      const file = join(this.dir, `f${String(++this.n).padStart(5, '0')}.jpg`);
      writeFileSync(file, Buffer.from(f.data, 'base64'));
      this.frames.push({ file, t: f.metadata.timestamp ?? Date.now() / 1000 });
      void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
    return cdp;
  }

  private now() {
    return Date.now() / 1000;
  }

  /** Legenda na tela. step=true conta um passo novo ("Passo 3 de 9"). */
  async say(text: string, opts: { step?: boolean; hold?: number } = {}) {
    if (opts.step) this.steps++;
    const label = this.steps ? `Passo ${this.steps} de ${this.total}` : '';
    this.closeCue();
    this.open = { start: this.now(), text: text.replace(/<[^>]+>/g, '') };
    await this.page.evaluate(([s, t]) => (window as unknown as { __ttCaption: (a: string, b: string) => void }).__ttCaption(s!, t!), [label, text]);
    await this.page.waitForTimeout(opts.hold ?? 2200);
  }

  async card(title: string, sub: string, hold = 3500) {
    this.closeCue();
    this.open = { start: this.now(), text: `${title}. ${sub}` };
    await this.page.evaluate(([a, b]) => (window as unknown as { __ttCard: (a: string, b: string) => void }).__ttCard(a!, b!), [title, sub]);
    await this.page.waitForTimeout(hold);
  }

  async hideCard() {
    await this.page.evaluate(() => (window as unknown as { __ttCard: (a: string) => void }).__ttCard(''));
  }

  closeCue() {
    if (this.open) this.cues.push({ ...this.open, end: this.now() });
    this.open = null;
  }

  /** Junta os quadros (cada um dura até o próximo) em MP4 a 30 quadros por segundo, mais a capa e as legendas. */
  render(name: string) {
    this.closeCue();
    const t0 = this.frames[0]!.t;
    const end = this.now();
    const list = this.frames
      .map((f, i) => `file '${f.file}'\nduration ${Math.max(0.001, (this.frames[i + 1]?.t ?? end) - f.t).toFixed(4)}`)
      .join('\n');
    writeFileSync(join(this.dir, 'list.txt'), `${list}\nfile '${this.frames.at(-1)!.file}'\n`);
    mkdirSync(OUT, { recursive: true });
    const tmp = join(this.dir, 'out.mp4');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(this.dir, 'list.txt'),
      '-vf', `fps=30,scale=${W}:${H}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-crf', '24', '-preset', 'veryfast',
      '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tmp]);
    renameSync(tmp, `${OUT}${name}.mp4`);
    // capa: o quadro do assistente pronto, com o teste do robô
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(this.posterAt ?? 1), '-i', `${OUT}${name}.mp4`, '-frames:v', '1', '-q:v', '4', `${OUT}${name}.jpg`]);
    const ts = (s: number) => {
      const v = Math.max(0, s - t0);
      const h = Math.floor(v / 3600), m = Math.floor((v % 3600) / 60), sec = (v % 60).toFixed(3).padStart(6, '0');
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec}`;
    };
    const vtt = this.cues.filter((c) => c.text).map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${c.text}\n`).join('\n');
    writeFileSync(`${OUT}${name}.vtt`, `WEBVTT\n\n${vtt}`);
    return end - t0;
  }

  posterAt: number | null = null;
  markPoster() {
    this.posterAt = this.now() - (this.frames[0]?.t ?? this.now());
  }
}

/** Leva o cursor até o elemento com movimento suave, como uma pessoa faria. */
async function point(page: Page, el: Locator) {
  await el.scrollIntoViewIfNeeded();
  const b = (await el.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 22 });
  await page.waitForTimeout(250);
}
async function click(page: Page, el: Locator) {
  await point(page, el);
  await el.click();
  await page.waitForTimeout(500);
}
async function type(page: Page, el: Locator, text: string, clear = false) {
  await click(page, el);
  if (clear) await el.fill('');
  await el.pressSequentially(text, { delay: 45 });
  await page.waitForTimeout(300);
}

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

  const film = new Film(page, 8);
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

    // 7. WhatsApp
    await click(page, page.getByRole('button', { name: 'Conectar meu WhatsApp' }));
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

    // 8. um cliente agenda sozinho pelo WhatsApp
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
    await film.say('Ele confirma, e o horário já fica marcado. A conversa ganha a marcação <b>Agendou pelo robô</b>.', { hold: 400 });
    await customer('1', 3400);
    await expect(page.getByTestId('marca-agendamento').first()).toBeVisible();
    await film.say('A bolinha vermelha em <b>Agenda</b> avisa que chegou agendamento novo. Toque nela.', { hold: 2600 });
    await click(page, page.getByRole('complementary').getByRole('link', { name: /^Agenda/ }));
    await expect(page.getByTestId('agenda-mes')).toBeVisible();
    await film.say('Aqui está, no mês inteiro, marcado como <b>novo</b>. Ninguém precisou responder nada.', { hold: 3400 });
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(2200);

    await page.evaluate(() => (window as unknown as { __ttCaption: (a: string, b: string) => void }).__ttCaption('', ''));
    film.closeCue();
    await film.card('Pronto! O robô já atende e agenda sozinho.', 'Sempraberto é um produto VieiraTechnology · vieiratechnology.github.io · WhatsApp (71) 98405-6597', 5200);

    await cdp.send('Page.stopScreencast');
    const secs = film.render('tutorial');
    console.log(`vídeo: ${secs.toFixed(1)} s, ${film.frames.length} quadros, ${film.cues.length} legendas`);
  } finally {
    // volta a configuração da plataforma como estava
    await request.put('/api/admin/verification', { headers: A, data: { whatsappInstanceId: null } });
  }
});
