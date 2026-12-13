import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { click, Film, loginPage, makeClient, OVERLAY, point, type } from './film';

/*
 * Um vídeo de cada plano funcionando, gravado no painel de verdade, com capítulos.
 * Quem está num plano vê o vídeo do plano de cima ("Veja o plano X funcionando").
 * Arquivos: public/videos/planos/<plano>.{mp4,jpg,vtt,json}. Gravar só um: PLANO=pro npm run video -- planos
 */

const OUT = new URL('../public/videos/planos/', import.meta.url).pathname;
const ONLY = process.env.PLANO;
const BRAND = 'Sempraberto é um produto VieiraTechnology · vieiratechnology.github.io · WhatsApp (71) 98405-6597';

type H = Record<string, string>;

/** prepara a gravação: cursor e legendas, sem a vitrine abrir sozinha por cima do vídeo */
async function stage(page: Page, tenantId: string) {
  await page.addInitScript(OVERLAY);
  await page.addInitScript((id) => {
    try {
      localStorage.setItem(`sempraberto:vitrine:vista:${id}`, JSON.stringify(['starter', 'pro', 'business', 'enterprise']));
      for (const p of ['trial', 'starter', 'pro', 'business', 'enterprise']) localStorage.setItem(`sempraberto:vitrine:boas-vindas:${id}:${p}`, JSON.stringify(['shown']));
    } catch {
      /* sem armazenamento: a vitrine pode abrir, o roteiro fecha */
    }
  }, tenantId);
}

async function firstInstance(request: APIRequestContext, h: H) {
  return ((await (await request.get('/api/instances', { headers: h })).json()) as { id: string }[])[0]!.id;
}

function customerOf(page: Page, request: APIRequestContext, h: H, instanceId: string, name: string, phone: string) {
  return async (text: string, hold = 2200) => {
    const r = await request.post('/api/dev/simulate-inbound', { headers: h, data: { instanceId, text, name, phone } });
    expect(r.ok(), await r.text()).toBe(true);
    await page.waitForTimeout(hold);
  };
}

/** muda o robô (modelo visual) pela API */
async function editFlow(request: APIRequestContext, h: H, fn: (b: { menu: { options: unknown[] } }) => void) {
  const list = (await (await request.get('/api/flows', { headers: h })).json()) as { id: string }[];
  const f = (await (await request.get(`/api/flows/${list[0]!.id}`, { headers: h })).json()) as { id: string; name: string; source: string };
  const b = JSON.parse(f.source) as { menu: { options: unknown[] } };
  fn(b);
  const r = await request.put(`/api/flows/${f.id}`, { headers: h, data: { name: f.name, source: JSON.stringify(b), format: 'builder' } });
  expect(r.ok(), await r.text()).toBe(true);
}

async function openChat(page: Page, name: string) {
  await click(page, page.getByRole('complementary').getByRole('link', { name: /^Conversas/ }));
  const conv = page.getByRole('listitem').filter({ hasText: name }).first();
  await expect(conv).toBeVisible();
  await click(page, conv.getByRole('button'));
}

async function nav(page: Page, name: string | RegExp) {
  await click(page, page.getByRole('complementary').getByRole('link', { name }));
}

async function settingsTab(page: Page, name: string) {
  await nav(page, 'Configurações');
  await click(page, page.getByRole('button', { name, exact: true }));
}

async function finish(page: Page, film: Film, title: string, plan: string, label: string) {
  await page.evaluate(() => (window as unknown as { __ttCaption: (a: string, b: string) => void }).__ttCaption('', ''));
  film.closeCue();
  await film.card(title, BRAND, 4800);
  const secs = film.render(plan, OUT, { plan, title: label });
  console.log(`${plan}: ${secs.toFixed(1)} s, ${film.chapters.length} capítulos`);
}

test.describe.configure({ mode: 'serial' });
test.setTimeout(10 * 60_000);

test('vídeo do plano Essencial', async ({ page, request }) => {
  test.skip(!!ONLY && ONLY !== 'starter');
  const c = await makeClient(request, { company: 'Barbearia do Zé', name: 'Zé', plan: 'starter' });
  const inst = await firstInstance(request, c.H);
  const customer = customerOf(page, request, c.H, inst, 'Marcos', '5571988887777');
  await stage(page, c.tenantId);
  await loginPage(page, c.email, c.password);
  const film = new Film(page, 4, 'Parte');
  const cdp = await film.start();
  await film.card('Plano Essencial funcionando', 'O robô atende, agenda e pergunta o que você precisa saber. Tudo pelo WhatsApp.', 3800);
  await film.hideCard();

  film.chapter('robo', 'O robô responde na hora');
  await film.say('Um cliente manda <b>oi</b> no seu WhatsApp. O robô responde na hora, com as opções do seu negócio.', { step: true, hold: 400 });
  await customer('oi', 600);
  await openChat(page, 'Marcos');
  await page.waitForTimeout(1600);
  await customer('3', 2600);
  film.markPoster();
  await film.say('Serviços e preços: ele mesmo consulta, sem ninguém parar o que está fazendo.', { hold: 2400 });

  film.chapter('perguntas', 'Perguntas antes de confirmar');
  await film.say('Quer saber algo antes de marcar? Em <b>Robô de atendimento</b>, abra o <b>Agendar horário</b>.', { step: true, hold: 600 });
  await nav(page, 'Robô de atendimento');
  await click(page, page.getByTitle('O que acontece quando o cliente escolhe').first());
  const notes = page.getByRole('switch', { name: /Pedir uma observação/ });
  await notes.scrollIntoViewIfNeeded();
  await click(page, notes);
  await type(page, page.getByLabel('O que o robô pergunta'), 'Quer avisar algo ao barbeiro? Ex.: o tipo de corte.');
  await film.say('Ligue a observação e acrescente perguntas suas, como <b>É a sua primeira vez aqui?</b>', { hold: 400 });
  await click(page, page.getByRole('button', { name: 'É a sua primeira vez aqui?' }));
  await page.waitForTimeout(900);
  await click(page, page.getByRole('button', { name: 'Salvar', exact: true }).first());
  await expect(page.getByText('Tudo salvo')).toBeVisible();
  await page.waitForTimeout(700);

  film.chapter('agendamento', 'O cliente agenda sozinho');
  await film.say('Agora o Marcos agenda: serviço, barbeiro, dia e horário. Depois, o robô faz as suas perguntas.', { step: true, hold: 300 });
  await openChat(page, 'Marcos');
  for (const t of ['1', '1', '3', '1', '3']) await customer(t, 1900);
  await customer('sim', 2000);
  await customer('Degradê, máquina 2 dos lados', 2600);
  await film.say('No resumo estão as respostas. Ele confirma com <b>1</b> e o horário fica marcado.', { hold: 300 });
  await customer('1', 3000);
  await expect(page.getByTestId('marca-agendamento').first()).toBeVisible();

  film.chapter('agenda', 'Agenda do mês');
  await film.say('Na <b>Agenda</b>, o mês inteiro. A bolinha vermelha avisa do agendamento novo.', { step: true, hold: 600 });
  await nav(page, /^Agenda/);
  await expect(page.getByTestId('agenda-mes')).toBeVisible();
  await page.waitForTimeout(1600);
  await click(page, page.getByTestId('agenda-mes').getByRole('button', { name: /Marcos/ }).first());
  await expect(page.getByRole('dialog')).toBeVisible();
  await film.say('Nos detalhes do horário: a primeira vez dele e a observação, guardadas no agendamento.', { hold: 3600 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  await cdp.send('Page.stopScreencast');
  await finish(page, film, 'Essencial: o robô atende e agenda por você.', 'starter', 'Plano Essencial funcionando');
});

test('vídeo do plano Profissional', async ({ page, request }) => {
  test.skip(!!ONLY && ONLY !== 'pro');
  const c = await makeClient(request, { company: 'Barbearia do Zé', name: 'Zé', plan: 'pro' });
  const inst = await firstInstance(request, c.H);
  const ana = customerOf(page, request, c.H, inst, 'Ana', '5571977776666');
  const bia = customerOf(page, request, c.H, inst, 'Bia', '5571966665555');
  const caio = customerOf(page, request, c.H, inst, 'Caio', '5571955554444');

  // fotos dos serviços (desenhos de exemplo) e um formulário de orçamento no robô
  const dir = mkdtempSync(join(tmpdir(), 'fotos-'));
  execFileSync('python3', [new URL('./fotos.py', import.meta.url).pathname, dir]);
  const services = (await (await request.get('/api/services', { headers: c.H })).json()) as { id: string; name: string }[];
  for (const [i, f] of ['corte', 'barba', 'combo'].entries()) {
    const s = services[i];
    if (!s) break;
    const up = await request.post('/api/media', { headers: c.H, multipart: { file: { name: `${f}.jpg`, mimeType: 'image/jpeg', buffer: readFileSync(join(dir, `${f}.jpg`)) } } });
    expect(up.ok(), await up.text()).toBe(true);
    const m = (await up.json()) as { ref?: string; id: string };
    await request.patch(`/api/services/${s.id}`, { headers: c.H, data: { image: m.ref ?? `media:${m.id}` } });
  }
  await editFlow(request, c.H, (b) => {
    b.menu.options.splice(1, 0, {
      id: 'orcamento',
      label: 'Pacote para noivo',
      step: { type: 'form', id: 'f-noivo', intro: 'Vou anotar o seu pedido e a equipe responde com o valor.', questions: [{ id: 'nome', label: 'Qual o seu nome?', kind: 'name' }, { id: 'data', label: 'Qual a data do casamento?', kind: 'date' }, { id: 'pessoas', label: 'Quantas pessoas (noivo e padrinhos)?', kind: 'number' }], doneText: 'Pedido anotado! A equipe te responde ainda hoje.', notifyTeam: true },
    });
  });
  // a Bia já marcou um horário antes do vídeo: é para ela que sai o lembrete
  const booked = async () => ((await (await request.get('/api/appointments', { headers: c.H })).json()) as { id: string }[]).length > 0;
  await bia('oi', 300);
  for (let i = 0; i < 8 && !(await booked()); i++) await bia('1', 400);
  expect(await booked()).toBe(true);

  await stage(page, c.tenantId);
  await loginPage(page, c.email, c.password);
  const film = new Film(page, 4, 'Parte');
  const cdp = await film.start();
  await film.card('Plano Profissional funcionando', 'Tudo do Essencial, mais fotos, lembretes, formulários e Google Agenda.', 3800);
  await film.hideCard();

  film.chapter('images', FEATURE.images);
  await film.say('Em <b>Serviços e equipe</b>, cada serviço pode ter a sua foto.', { step: true, hold: 1800 });
  await nav(page, 'Serviços e equipe');
  await page.waitForTimeout(1800);
  await film.say('No WhatsApp, o cliente vê as fotos e escolhe pelo número.', { hold: 300 });
  await caio('oi', 500);
  await openChat(page, 'Caio');
  await caio('1', 3200);
  film.markPoster();
  await page.waitForTimeout(1600);

  film.chapter('reminders', FEATURE.reminders);
  await film.say('<b>Lembretes</b>: em Configurações, escolha quando o robô lembra o cliente.', { step: true, hold: 300 });
  await nav(page, 'Configurações');
  const day = page.getByRole('button', { name: '1 dia antes' });
  await day.scrollIntoViewIfNeeded();
  await point(page, day);
  await page.waitForTimeout(1800);
  const appts = (await (await request.get('/api/appointments', { headers: c.H })).json()) as { id: string }[];
  expect(appts.length).toBeGreaterThan(0);
  await film.say('Na véspera, a Bia recebe o lembrete e confirma com <b>1</b>. Menos cadeira vazia.', { hold: 300 });
  await request.post('/api/dev/reminder-now', { headers: c.H, data: { appointmentId: appts[0]!.id } });
  await openChat(page, 'Bia');
  await page.waitForTimeout(1800);
  await bia('1', 2800);

  film.chapter('forms', FEATURE.forms);
  await film.say('<b>Formulários</b>: o robô faz as perguntas e anota tudo. Aqui, um pedido de pacote para noivo.', { step: true, hold: 300 });
  await ana('oi', 500);
  await openChat(page, 'Ana');
  await page.waitForTimeout(1100);
  await ana('2', 1600);
  await ana('Ana Souza', 1400);
  await ana('20/12/2026', 1400);
  await ana('5', 2200);
  await film.say('As respostas chegam prontas em <b>Respostas recebidas</b>, e dá para baixar em planilha.', { hold: 300 });
  await nav(page, 'Respostas recebidas');
  await page.waitForTimeout(3200);

  film.chapter('googleCalendar', FEATURE.googleCalendar);
  await film.say('<b>Google Agenda</b>: cada horário marcado aparece sozinho na sua agenda do Google, no celular.', { step: true, hold: 300 });
  await settingsTab(page, 'Google Agenda');
  await page.waitForTimeout(2400);
  await film.say('O passo a passo está na tela. Se preferir, a VieiraTechnology configura para você.', { hold: 3000 });

  await cdp.send('Page.stopScreencast');
  await finish(page, film, 'Profissional: fotos, lembretes, formulários e Google Agenda.', 'pro', 'Plano Profissional funcionando');
});

test('vídeo do plano Equipe', async ({ page, request }) => {
  test.skip(!!ONLY && ONLY !== 'business');
  const c = await makeClient(request, { company: 'Clínica Bem Estar', name: 'Carla', plan: 'business', segment: 'clinica' });
  await stage(page, c.tenantId);
  await loginPage(page, c.email, c.password);
  const film = new Film(page, 3, 'Parte');
  const cdp = await film.start();
  await film.card('Plano Equipe funcionando', 'O que o Equipe traz a mais que o Profissional: vários números, um robô para cada um e login para a equipe.', 3800);
  await film.hideCard();

  film.chapter('multiNumbers', 'Vários números de WhatsApp');
  await film.say('Em <b>Meu WhatsApp</b>, conecte mais de um número: recepção, outra unidade, um setor.', { step: true, hold: 300 });
  await nav(page, 'Meu WhatsApp');
  await click(page, page.getByRole('button', { name: '+ Nova conexão' }));
  await type(page, page.getByRole('dialog').getByLabel('Nome'), 'Unidade Centro', true);
  film.markPoster();
  await page.waitForTimeout(1600);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  film.chapter('robos', 'Um robô para cada número');
  await film.say('Cada número pode ter o seu robô. Comece um novo a partir de um modelo pronto.', { step: true, hold: 300 });
  await nav(page, 'Robô de atendimento');
  await click(page, page.getByRole('button', { name: /Começar outro robô/ }));
  await click(page, page.getByRole('dialog').getByRole('button', { name: /Clínica/ }));
  await page.waitForTimeout(1800);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  film.chapter('equipe', 'Login para cada pessoa');
  await film.say('Em <b>Configurações</b>, <b>Equipe</b>: cada pessoa com o próprio login.', { step: true, hold: 300 });
  await settingsTab(page, 'Equipe');
  await click(page, page.getByRole('button', { name: '+ Membro' }));
  await type(page, page.getByRole('dialog').getByLabel('Nome'), 'Paula (recepção)');
  await type(page, page.getByRole('dialog').getByLabel('E-mail'), 'paula.recepcao@gmail.com');
  await film.say('Atendente vê as conversas e a agenda. Administrador também muda as configurações.', { hold: 2600 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  await cdp.send('Page.stopScreencast');
  await finish(page, film, 'Equipe: vários números, robôs e pessoas no mesmo painel.', 'business', 'Plano Equipe funcionando');
});

test('vídeo do plano Rede', async ({ page, request }) => {
  test.skip(!!ONLY && ONLY !== 'enterprise');
  const c = await makeClient(request, { company: 'Rede Corte Certo', name: 'Rafael', plan: 'enterprise' });
  const flowId = ((await (await request.get('/api/flows', { headers: c.H })).json()) as { id: string }[])[0]!.id;
  const units: string[] = [await firstInstance(request, c.H)];
  for (const n of ['Unidade Barra', 'Unidade Pituba', 'Unidade Itapuã', 'Unidade Lauro de Freitas']) {
    const r = (await (await request.post('/api/instances', { headers: c.H, data: { name: n, flowId } })).json()) as { id: string };
    units.push(r.id);
  }
  // clientes de unidades diferentes já marcaram horário: a agenda e as conversas mostram tudo junto
  const people: [string, string][] = [['Lucas', '5571933332222'], ['Rita', '5571922221111'], ['Pedro', '5571911110000'], ['Júlia', '5571900009999']];
  for (const [i, [name, phone]] of people.entries()) {
    const send = async (text: string) => request.post('/api/dev/simulate-inbound', { headers: c.H, data: { instanceId: units[i + 1]!, text, name, phone } });
    const count = async () => ((await (await request.get('/api/appointments', { headers: c.H })).json()) as unknown[]).length;
    const before = await count();
    await send('oi');
    for (const t of ['1', String((i % 3) + 1), '1', String((i % 2) + 1), String(i + 1), '1', '1', '1']) {
      if ((await count()) > before) break;
      await send(t);
    }
  }
  await stage(page, c.tenantId);
  await loginPage(page, c.email, c.password);
  const film = new Film(page, 3, 'Parte');
  const cdp = await film.start();
  await film.card('Plano Rede funcionando', 'O que o Rede traz a mais que o Equipe: até 10 unidades, API e webhooks para o seu sistema.', 3800);
  await film.hideCard();

  film.chapter('unidades', 'Até 10 unidades juntas');
  await film.say('Até 10 números: cada unidade com o seu número e o seu robô, todas no mesmo painel.', { step: true, hold: 300 });
  await nav(page, 'Meu WhatsApp');
  film.markPoster();
  await page.waitForTimeout(2800);
  await film.say('As conversas de todas as unidades ficam no mesmo lugar, cada uma com o nome da unidade.', { hold: 300 });
  await nav(page, /^Conversas/);
  await page.waitForTimeout(2600);
  await film.say('E a agenda do mês junta os horários de todas elas.', { hold: 300 });
  await nav(page, /^Agenda/);
  await page.waitForTimeout(2800);

  film.chapter('apiAccess', FEATURE.apiAccess);
  await film.say('Para quem tem sistema próprio: em Configurações, <b>Integrações</b>.', { step: true, hold: 300 });
  await settingsTab(page, 'Integrações (para programadores)');
  await page.waitForTimeout(1200);
  await type(page, page.locator('div:has(> button:text-is("Gerar")) input'), 'Sistema da rede', true);
  await point(page, page.getByRole('button', { name: 'Gerar' }));
  await film.say('Uma <b>chave de API</b> liga o seu sistema, site ou app à agenda.', { hold: 1800 });
  await type(page, page.getByPlaceholder('https://seu-sistema.com/webhook'), 'https://sistema.redecortecerto.com.br/agendamentos');
  await film.say('E os <b>webhooks</b> avisam o seu sistema na hora de cada agendamento.', { hold: 2600 });

  film.chapter('mais', 'Precisa de mais?');
  await film.say('Precisa de mais que 10 unidades? A VieiraTechnology monta um plano com você.', { step: true, hold: 300 });
  await nav(page, 'Planos');
  await page.waitForTimeout(1200);
  const more = page.getByRole('link', { name: 'Falar com a VieiraTechnology' }).first();
  await more.evaluate((el) => el.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  await page.waitForTimeout(1200);
  await point(page, more);
  await page.waitForTimeout(2600);

  await cdp.send('Page.stopScreencast');
  await finish(page, film, 'Rede: todas as unidades e o seu sistema no mesmo painel.', 'enterprise', 'Plano Rede funcionando');
});

const FEATURE = {
  images: 'Fotos no robô',
  reminders: 'Lembretes automáticos',
  forms: 'Formulários',
  googleCalendar: 'Google Agenda',
  apiAccess: 'API e webhooks',
};
