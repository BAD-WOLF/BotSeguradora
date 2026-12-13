import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';

/*
 * Estúdio dos vídeos (tutorial do "Como usar" e o vídeo de cada plano), gravados no painel de verdade.
 * A tela é filmada quadro a quadro (JPEG) pelo próprio Chrome; o ffmpeg junta tudo em MP4.
 * As legendas aparecem na tela e também vão para um arquivo .vtt (leitor de tela e legenda do player).
 * Capítulos (film.chapter) viram um .json que o painel usa para pular direto a cada parte.
 */

const W = 1280;
const H = 800;
/** faixa da legenda, abaixo do painel: a legenda nunca cobre um botão */
const BAND = 80;

interface Cue { start: number; end: number; text: string }

/** Cursor visível, anel de clique e barra de legenda, desenhados por cima do painel. */
export const OVERLAY = `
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

export class Film {
  frames: { file: string; t: number }[] = [];
  cues: Cue[] = [];
  dir = mkdtempSync(join(tmpdir(), 'tutorial-'));
  private n = 0;
  private open: { start: number; text: string } | null = null;
  private steps = 0;
  constructor(private page: Page, private total: number, private word = 'Passo') {}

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
    const label = this.steps ? `${this.word} ${this.steps} de ${this.total}` : '';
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
  render(name: string, outDir: string, meta?: { plan: string; title: string }) {
    const OUT = outDir.endsWith('/') ? outDir : `${outDir}/`;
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
    if (meta) {
      const chapters = this.chapters.map((c) => ({ ...c, start: Math.max(0, Math.round((c.start - t0) * 10) / 10) }));
      writeFileSync(`${OUT}${name}.json`, `${JSON.stringify({ ...meta, duration: Math.round(end - t0), chapters }, null, 2)}\n`);
    }
    return end - t0;
  }

  chapters: { id: string; label: string; start: number }[] = [];
  /** começa um capítulo agora (aparece na lista ao lado do vídeo) */
  chapter(id: string, label: string) {
    this.chapters.push({ id, label, start: this.now() });
  }

  posterAt: number | null = null;
  markPoster() {
    this.posterAt = this.now() - (this.frames[0]?.t ?? this.now());
  }
}

/** Leva o cursor até o elemento com movimento suave, como uma pessoa faria. */
export async function point(page: Page, el: Locator) {
  await el.scrollIntoViewIfNeeded();
  const b = (await el.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 22 });
  await page.waitForTimeout(250);
}
export async function click(page: Page, el: Locator) {
  await point(page, el);
  await el.click();
  await page.waitForTimeout(500);
}
export async function type(page: Page, el: Locator, text: string, clear = false) {
  await click(page, el);
  if (clear) await el.fill('');
  await el.pressSequentially(text, { delay: 45 });
  await page.waitForTimeout(300);
}



/** Lê o último e-mail com o assunto: caixa de testes (EMAIL_TRANSPORT=outbox) ou o Mailpit do make dev. */
export async function mailText(request: APIRequestContext, to: string, subject: RegExp): Promise<string> {
  const mailpit = process.env.MAILPIT_URL ?? 'http://localhost:8025';
  const out = await request.get(`/api/dev/outbox?to=${to}`);
  if (out.ok()) return ((await out.json()) as { subject: string; text: string }[]).find((m) => subject.test(m.subject))?.text ?? '';
  const found = (await (await request.get(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json()) as { messages?: { ID: string; Subject: string }[] };
  const id = found.messages?.find((m) => subject.test(m.Subject))?.ID;
  return id ? ((await (await request.get(`${mailpit}/api/v1/message/${id}`)).json()) as { Text: string }).Text : '';
}

export async function waitMail(request: APIRequestContext, to: string, subject: RegExp, re: RegExp): Promise<string> {
  let hit = '';
  await expect.poll(async () => (hit = re.exec(await mailText(request, to, subject))?.[1] ?? '')).not.toBe('');
  return hit;
}

export const ADMIN = { email: 'admin@sempraberto.local', password: 'admin12345' };

export async function apiLogin(request: APIRequestContext, email: string, password: string) {
  const r = (await (await request.post('/api/auth/login', { data: { email, password } })).json()) as { accessToken: string };
  return { authorization: `Bearer ${r.accessToken}` };
}

/**
 * Empresa de demonstração pronta pela API, como um cliente de verdade: cadastro, e-mail e WhatsApp confirmados,
 * assistente concluído e o plano pedido (ligado pelo Admin). Devolve o login e os cabeçalhos da API.
 */
export async function makeClient(request: APIRequestContext, o: { company: string; name: string; plan: string; segment?: string }) {
  const stamp = Date.now();
  const email = `demo${stamp}@gmail.com`;
  const password = 'minhasenha123';
  const phone = `719${String(stamp).slice(-8)}`;
  const reg = await request.post('/api/auth/register', { data: { company: o.company, name: o.name, email, password, segment: o.segment ?? 'barbearia', phone } });
  expect(reg.ok(), await reg.text()).toBe(true);
  const token = await waitMail(request, email, /Confirme/, /verificar-email\?token=([\w-]+)/);
  const v = (await (await request.post('/api/auth/verify-email', { data: { token } })).json()) as { accessToken: string; user: { tenantId: string } };
  const H = { authorization: `Bearer ${v.accessToken}` };
  // WhatsApp do dono: a cópia do código chega na caixa de testes
  const st = (await (await request.get('/api/verification', { headers: H })).json()) as { required: boolean; verified: boolean };
  if (st.required && !st.verified) {
    await request.post('/api/verification/send', { headers: H, data: { phone } });
    const code = await waitMail(request, email, /Código de verificação/, /código é (\d{6})/);
    await request.post('/api/verification/check', { headers: H, data: { code } });
  }
  const ob = (await (await request.get('/api/onboarding', { headers: H })).json()) as { services: unknown[]; openingHours: unknown; people: string[] };
  await request.post('/api/onboarding', { headers: H, data: { address: 'Rua das Flores, 120 - Centro', openingHours: ob.openingHours, services: ob.services, people: [o.name, 'João'] } });
  await request.post('/api/auth/guide-seen', { headers: H });
  const A = await apiLogin(request, ADMIN.email, ADMIN.password);
  const me = (await (await request.get('/api/auth/me', { headers: H })).json()) as { tenant: { id: string } };
  await request.patch(`/api/admin/tenants/${me.tenant.id}`, { headers: A, data: { plan: o.plan, status: 'active', billingExempt: true } });
  return { email, password, H, tenantId: me.tenant.id };
}

/** Entra no painel pela tela de login (com o cursor e as legendas já desenhados). */
export async function loginPage(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ }).waitFor();
}
