import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFlow, step, type FlowHost, type Session } from '../src/index.js';

const dir = new URL('../../../examples/flows/', import.meta.url);
const tpl = (seg: string) => readFileSync(new URL(`${seg}.menu.json`, dir), 'utf8');

const calls: { name: string; params: Record<string, unknown> }[] = [];
const host: FlowHost = {
  async list(source, params) {
    if (source === 'services') return [{ id: 's1', label: 'Corte — R$ 40', meta: { name: 'Corte' } }];
    if (source === 'resources') return [{ id: 'any', label: 'Tanto faz' }, { id: 'r1', label: 'Mesa varanda' }];
    if (source === 'dates') return [{ id: '2026-12-14', label: 'Seg, 14/12' }];
    if (source === 'slots') return [{ id: '2026-12-14T23:00:00.000Z', label: '20:00', meta: { resourceId: 'r1', resourceName: 'Mesa varanda' } }];
    return [];
  },
  async action(name, params) {
    calls.push({ name, params });
    return { ok: true, data: { id: 'a1' } };
  },
};

async function talk(src: string, inputs: string[]) {
  const r = parseFlow(src);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  let session: Session | null = null;
  const out: string[] = [];
  const effects: string[] = [];
  for (const text of inputs) {
    const o = await step({ flow: r.flow!, session, text, contact: { id: 'c', name: 'Ana' }, host, now: new Date('2026-12-10T15:00:00Z') });
    session = o.session;
    out.push(o.messages.map((m) => m.text).join('\n---\n'));
    effects.push(...o.effects.map((e) => e.type));
  }
  return { out, effects, session: session!, builder: r.builder };
}

describe('menu-tree (construtor visual)', () => {
  it('todos os modelos compilam', () => {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.menu.json'))) {
      const r = parseFlow(readFileSync(new URL(f, dir), 'utf8'));
      expect(r.errors, f).toEqual([]);
      expect(r.builder?.kind).toBe('menu-tree');
    }
  });

  it('reserva de restaurante com pessoas e observação', async () => {
    calls.length = 0;
    const { out } = await talk(tpl('restaurante'), ['oi', '1', '4', '2', '1', '1', 'aniversário', '1']);
    expect(out[0]).toContain('Bem-vindo');
    expect(out[0]).toContain('*1.* Reservar mesa');
    expect(out[1]).toContain('Para quantas pessoas?');
    expect(out[6]).toContain('*Pessoas:* 4');
    expect(out[6]).toContain('*Com:* Mesa varanda');
    expect(out[7]).toContain('Agendamento confirmado');
    const c = calls.find((x) => x.name === 'appointment.create')!;
    expect(c.params).toMatchObject({ serviceId: 's1', resourceId: 'r1', partySize: 4, notes: 'aniversário' });
  });

  it('submenu recursivo + formulário salva respostas', async () => {
    const { out, effects, session } = await talk(tpl('seguradora'), ['oi', '1', '1', 'João Silva', '529.982.247-25', 'Gol 2018', '01001-000']);
    expect(out[1]).toContain('Qual seguro você procura?');
    expect(out[1]).toContain('*0.* Voltar');
    expect(out[6]).toContain('Recebemos sua cotação');
    expect(effects).toContain('submission');
    expect(session.vars.cpf).toBe('52998224725');
  });

  it('mensagem volta ao menu de origem e "voltar" não duplica', async () => {
    // robô com submenu (o construtor permite menus dentro de menus)
    const tree = JSON.stringify({
      kind: 'menu-tree',
      version: 1,
      name: 'Salão',
      greeting: 'Olá!',
      menu: {
        type: 'menu',
        id: 'm1',
        text: 'O que você procura hoje?',
        options: [
          { id: 'o1', label: 'Agendar', step: { type: 'schedule', id: 's1', askResource: true } },
          {
            id: 'o2',
            label: 'Nossos serviços',
            step: {
              type: 'menu',
              id: 'm2',
              text: 'Qual área te interessa?',
              options: [
                { id: 'o21', label: 'Cabelo', step: { type: 'message', id: 's21', text: 'Corte e escova.', then: 'back' } },
                { id: 'o22', label: 'Unhas', step: { type: 'message', id: 's22', text: 'Mão: R$ 30', then: 'back' } },
              ],
            },
          },
        ],
      },
    });
    const { out, session } = await talk(tree, ['oi', '2', '2', '0']);
    expect(out[2]).toContain('Mão: R$ 30');
    expect(out[2]).toContain('Qual área te interessa?');
    expect(out[3]).toContain('O que você procura hoje?');
    expect(session.stack).toEqual([]);
  });

  it('modelos usam os dados reais do negócio, não exemplos', () => {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.menu.json'))) {
      const src = readFileSync(new URL(f, dir), 'utf8');
      expect(src, f).not.toMatch(/Rua Exemplo|Av\. Exemplo|exemplo\.com|Escreva aqui|R\$ \d/);
    }
    expect(tpl('barbearia')).toContain('{{servicos}}');
    expect(tpl('barbearia')).toContain('{{endereco}}');
  });

  it('variáveis do negócio aparecem na mensagem', async () => {
    const r = parseFlow(tpl('barbearia'));
    const flow = { ...r.flow!, variables: { servicos: '*Corte*: R$ 40,00 · 30 min', endereco: 'Rua das Flores, 120', horario: 'Segunda a sexta, das 9h às 19h' } };
    let session: Session | null = null;
    const out: string[] = [];
    for (const text of ['oi', '3', '4']) {
      const o = await step({ flow, session, text, contact: { id: 'c', name: 'Ana' }, host, now: new Date('2026-12-10T15:00:00Z') });
      session = o.session;
      out.push(o.messages.map((m) => (m.type === 'text' ? m.text : '')).join('\n'));
    }
    expect(out[1]).toContain('*Corte*: R$ 40,00 · 30 min');
    expect(out[2]).toContain('Rua das Flores, 120\nSegunda a sexta, das 9h às 19h');
  });

  it('erros com caminho legível', () => {
    const r = parseFlow({ kind: 'menu-tree', name: 'x', greeting: '', menu: { type: 'menu', id: 'm', text: 'oi', options: [] } });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.message).toContain('pelo menos uma opção');
  });
});

describe('estilo dos números', () => {
  const base = { kind: 'menu-tree', name: 'x', greeting: '', menu: { type: 'menu', id: 'm', text: 'Escolha:', options: [{ id: 'a', label: 'Agendar', step: { type: 'end', id: 'e', text: 'ok' } }] } };
  it('padrão sóbrio: número em negrito', async () => {
    const { out } = await talk(JSON.stringify(base), ['oi']);
    expect(out[0]).toBe('Escolha:\n\n*1.* Agendar');
  });
  it('opcional: números em emoji', async () => {
    const { out } = await talk(JSON.stringify({ ...base, numberStyle: 'emoji' }), ['oi']);
    expect(out[0]).toBe('Escolha:\n\n1️⃣ Agendar');
  });
});

describe('agendamento com perguntas e observação', () => {
  const flow = JSON.stringify({
    kind: 'menu-tree',
    version: 1,
    name: 'Barbearia',
    greeting: '',
    menu: {
      type: 'menu',
      id: 'main',
      text: 'Como posso ajudar?',
      options: [
        {
          id: 'o1',
          label: 'Agendar',
          step: {
            type: 'schedule',
            id: 'ag',
            askResource: false,
            askNotes: true,
            notesText: 'Quer avisar algo ao barbeiro? Ex.: o tipo de corte.',
            questions: [
              { id: 'cabelo', label: 'Qual o seu tipo de cabelo?', kind: 'text' },
              { id: 'email', label: 'Qual o seu e-mail?', kind: 'email', optional: true },
              { id: 'primeira', label: 'É a sua primeira vez aqui?', kind: 'yesno', optional: true },
            ],
          },
        },
      ],
    },
  });

  it('pergunta na ordem, aceita pular as opcionais e grava as respostas no agendamento', async () => {
    calls.length = 0;
    // um serviço só (o robô já escolhe), dia, horário, cabelo, e-mail (pula), primeira vez ("não" é resposta), observação
    const { out } = await talk(flow, ['oi', '1', '1', '1', 'Cacheado', 'pular', 'não', 'Degradê na máquina 2', '1']);
    const all = out.join('\n');
    expect(all).toContain('Qual o seu tipo de cabelo?');
    expect(all).toContain('se preferir não responder, digite *pular*');
    expect(all).toContain('Quer avisar algo ao barbeiro?');
    // o resumo mostra as respostas antes de confirmar
    expect(all).toMatch(/\*Qual o seu tipo de cabelo:\* Cacheado/);
    expect(all).toMatch(/\*Qual o seu e-mail:\* \(sem resposta\)/);
    expect(all).toMatch(/\*É a sua primeira vez aqui:\* não/);
    expect(all).toMatch(/\*Observação:\* Degradê na máquina 2/);
    const create = calls.find((c) => c.name === 'appointment.create')!;
    expect(create.params.notes).toBe('Degradê na máquina 2');
    expect(create.params.answers).toEqual([
      { label: 'Qual o seu tipo de cabelo?', value: 'Cacheado' },
      { label: 'Qual o seu e-mail?', value: '(sem resposta)' },
      // sim ou não chega como verdadeiro/falso; o servidor grava "sim" ou "não"
      { label: 'É a sua primeira vez aqui?', value: false },
    ]);
  });

  it('observação e perguntas opcionais puladas ficam como (sem resposta)', async () => {
    calls.length = 0;
    const { out } = await talk(flow, ['oi', '1', '1', '1', 'Liso', 'pular', 'pular', 'não', '1']);
    const create = calls.find((c) => c.name === 'appointment.create')!;
    expect(create.params.notes).toBe('(sem resposta)');
    expect((create.params.answers as { value: unknown }[]).map((a) => a.value)).toEqual(['Liso', '(sem resposta)', '(sem resposta)']);
    expect(out.join('\n')).toContain('*Observação:* (sem resposta)');
  });

});
