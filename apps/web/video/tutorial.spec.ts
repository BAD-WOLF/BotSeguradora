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
  let socket: WebSocketRoute | null = null;
  // a conexão em tempo real passa por aqui: no fim, entregamos um QR Code de exemplo ao painel
  await page.routeWebSocket(/socket\.io/, (ws) => {
    socket = ws;
    ws.connectToServer();
  });
  await page.addInitScript(OVERLAY);

  const film = new Film(page, 8);
  await page.goto('/');
  await page.waitForTimeout(800);
  const cdp = await film.start();
  await film.card('Sempraberto, do zero ao robô funcionando', 'Cadastro, configuração, teste do robô, agenda e conexão do WhatsApp, em poucos minutos.', 4200);
  await film.hideCard();

  // 1. cadastro
  await film.say('Esta é a página inicial. Para começar, toque em <b>Testar grátis</b>.', { step: true });
  await click(page, page.getByRole('link', { name: /Testar grátis/ }).first());
  await expect(page.getByLabel('Nome da empresa')).toBeVisible();
  await film.say('Preencha o nome da empresa, escolha o tipo do negócio e coloque seus dados.', { hold: 600 });
  await type(page, page.getByLabel('Nome da empresa'), 'Barbearia do Zé');
  await point(page, page.getByLabel('Segmento'));
  await type(page, page.getByLabel('Seu nome'), 'José');
  await type(page, page.getByLabel('E-mail'), email);
  await film.say('A senha precisa ter pelo menos 8 caracteres. Repita para confirmar.', { hold: 400 });
  await type(page, page.getByLabel(/^Senha/), password);
  await type(page, page.getByLabel('Confirme a senha'), password);
  await click(page, page.getByRole('button', { name: /Começar teste grátis/ }));

  // 2. e-mail
  await expect(page.getByRole('heading', { name: /Confirme o seu e-mail/ })).toBeVisible();
  await film.say('Enviamos um e-mail. Abra o Gmail e toque em <b>Confirmar meu e-mail</b>.', { step: true, hold: 3800 });
  // o e-mail de confirmação: caixa de testes (EMAIL_TRANSPORT=outbox) ou o Mailpit do make dev
  const mailpit = process.env.MAILPIT_URL ?? 'http://localhost:8025';
  const lastMail = async () => {
    const out = await request.get(`/api/dev/outbox?to=${email}`);
    if (out.ok()) return ((await out.json()) as { text: string }[])[0]?.text ?? '';
    const found = (await (await request.get(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()) as { messages?: { ID: string }[] };
    const id = found.messages?.[0]?.ID;
    return id ? ((await (await request.get(`${mailpit}/api/v1/message/${id}`)).json()) as { Text: string }).Text : '';
  };
  let link = '';
  await expect
    .poll(async () => {
      link = /verificar-email\?token=[\w-]+/.exec(await lastMail())?.[0] ?? '';
      return link;
    })
    .not.toBe('');
  await page.goto(`/${link}`);

  // 3. assistente: endereço e horário
  const address = page.getByLabel('Endereço');
  await expect(address).toBeVisible();
  await film.say('Conta confirmada! Agora são só 3 telas. Primeiro: onde fica e quando abre.', { step: true, hold: 2600 });
  await type(page, address, 'Rua das Flores, 120 - Centro');
  await film.say('O horário já vem sugerido para barbearias. Ajuste o que for diferente: o robô só oferece horários dentro dele.', { hold: 3200 });
  await page.mouse.wheel(0, 380);
  await page.waitForTimeout(1200);
  await click(page, page.getByRole('button', { name: 'Continuar' }));

  // 4. serviços
  await expect(page.getByRole('heading', { name: /O que os clientes podem agendar/ })).toBeVisible();
  await film.say('Os serviços também vêm sugeridos, com duração e preço. Troque pelos seus ou adicione outros.', { step: true, hold: 2800 });
  await click(page, page.getByRole('button', { name: '+ Adicionar serviço' }));
  await type(page, page.getByRole('textbox', { name: 'Serviço' }).last(), 'Sobrancelha');
  await point(page, page.getByRole('combobox', { name: 'Duração' }).last());
  await page.getByRole('combobox', { name: 'Duração' }).last().selectOption('15');
  await page.waitForTimeout(500);
  await type(page, page.getByLabel(/Preço/).last(), '15,00');
  await click(page, page.getByRole('button', { name: 'Continuar' }));

  // 5. quem atende
  await expect(page.getByRole('heading', { name: 'Quem atende?' })).toBeVisible();
  await film.say('Quem atende? Cada nome tem a sua própria agenda. Vamos colocar mais um barbeiro.', { step: true, hold: 2400 });
  await click(page, page.getByRole('button', { name: '+ Adicionar outra pessoa' }));
  await type(page, page.getByRole('textbox', { name: /Barbeiro 2|Nome/ }).last(), 'João');
  await film.say('Pronto. Toque em <b>Salvar e testar o robô</b>.', { hold: 1400 });
  await click(page, page.getByRole('button', { name: 'Salvar e testar o robô' }));

  // 6. teste do robô
  await expect(page.getByRole('heading', { name: /Seu robô já marca horários/ })).toBeVisible();
  await film.say('Teste agora como se fosse um cliente. É só um teste: nada fica marcado de verdade.', { step: true, hold: 2400 });
  const input = page.getByRole('textbox', { name: /Mensagem de teste/ });
  const send = async (text: string, hold = 1500) => {
    await type(page, input, text);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(hold);
  };
  await send('oi', 1800);
  await film.say('Opção 3: o robô lista os serviços e preços que você acabou de cadastrar.', { hold: 600 });
  await send('3', 2400);
  film.markPoster();
  await film.say('Opção 4: endereço e horário de funcionamento, também com os seus dados.', { hold: 600 });
  await send('4', 2400);
  await film.say('Agora um agendamento completo: serviço, barbeiro, dia, horário e confirmação.', { hold: 800 });
  for (const t of ['1', '1', '3', '1', '2']) await send(t, 1700);
  await film.say('Confere tudo e confirma.', { hold: 400 });
  await send('1', 2600);

  // 7. agenda do mês
  await click(page, page.getByRole('button', { name: 'Ir para o painel' }));
  await page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ }).waitFor();
  await film.say('Este é o painel. Na <b>Agenda</b> você vê o mês inteiro, com tudo o que foi marcado.', { step: true, hold: 1600 });
  await click(page, page.getByRole('complementary').getByRole('link', { name: /^Agenda/ }));
  await expect(page.getByTestId('agenda-mes')).toBeVisible();
  await film.say('Quando um cliente marca pelo WhatsApp, aparece uma bolinha vermelha em Agenda. Mensagens novas acendem a de Conversas.', { hold: 3600 });
  await film.say('Você também pode marcar um horário por aqui, por exemplo para quem ligou.', { hold: 600 });
  await click(page, page.getByRole('button', { name: '+ Agendar' }));
  const dialog = page.getByRole('dialog');
  await point(page, dialog.getByLabel('Serviço'));
  const svc = await dialog.getByLabel('Serviço').locator('option').nth(1).getAttribute('value');
  await dialog.getByLabel('Serviço').selectOption(svc!);
  await page.waitForTimeout(600);
  // próximo dia de funcionamento (segunda a sábado)
  const d = new Date();
  do d.setDate(d.getDate() + 1); while (d.getDay() === 0);
  await dialog.getByLabel('Data').fill(d.toLocaleDateString('sv-SE'));
  await page.waitForTimeout(900);
  await click(page, dialog.getByRole('button', { name: /^\d{2}:\d{2}$/ }).nth(2));
  await type(page, dialog.getByLabel('Nome do cliente'), 'Maria');
  await click(page, dialog.getByRole('button', { name: /^Agendar/ }));
  await expect(dialog).toHaveCount(0);
  await film.say('Pronto: o horário aparece no dia certo. Toque em um dia para ver os detalhes.', { hold: 1200 });
  await click(page, page.getByTestId('agenda-mes').getByRole('button', { name: new RegExp(`, ${d.getDate()} de ${d.toLocaleDateString('pt-BR', { month: 'long' })}`) }).first());
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(2200);

  // 8. WhatsApp
  await film.say('Último passo: conectar o seu WhatsApp. Vá em <b>Meu WhatsApp</b> e toque em <b>Conectar</b>.', { step: true, hold: 1600 });
  await click(page, page.getByRole('complementary').getByRole('link', { name: 'Meu WhatsApp' }));
  await click(page, page.getByRole('button', { name: 'Conectar', exact: true }));
  await click(page, page.getByRole('button', { name: 'Gerar QR Code' }));
  // QR Code de exemplo (o de verdade aparece aqui do mesmo jeito)
  const login = (await (await request.post('/api/auth/login', { data: { email, password } })).json()) as { accessToken: string };
  const inst = ((await (await request.get('/api/instances', { headers: { authorization: `Bearer ${login.accessToken}` } })).json()) as { id: string }[])[0]!;
  const qr = await QRCode.toDataURL('Sempraberto: QR Code de exemplo do video tutorial', { margin: 1, width: 320 });
  await page.waitForTimeout(1200);
  socket!.send(`42${JSON.stringify(['wa:qr', { instanceId: inst.id, qr, attempt: 1, max: 5 }])}`);
  socket!.send(`42${JSON.stringify(['wa:status', { instanceId: inst.id, status: 'qr' }])}`);
  await expect(page.getByRole('img', { name: /QR/i }).or(page.locator('img[src^="data:image"]')).first()).toBeVisible();
  await film.say('No celular: WhatsApp, <b>Configurações</b>, <b>Dispositivos conectados</b>, <b>Conectar dispositivo</b>. Aponte a câmera para o código.', { hold: 5200 });
  await film.say('(Neste vídeo o código é só um exemplo. No seu painel aparece o código de verdade.)', { hold: 3000 });
  await film.say('', { hold: 200 });
  await page.evaluate(() => (window as unknown as { __ttCaption: (a: string, b: string) => void }).__ttCaption('', ''));
  await film.card('Pronto! O robô já atende sozinho.', 'Dúvidas? Abra o “Como usar” no menu: o passo a passo completo está lá.', 4500);

  await cdp.send('Page.stopScreencast');
  const secs = film.render('tutorial');
  console.log(`vídeo: ${secs.toFixed(1)} s, ${film.frames.length} quadros, ${film.cues.length} legendas`);
});
