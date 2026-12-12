import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseFlow, step, type FlowHost, type Session, isValidCPF, validate } from '../src/index.js';

const ex = (f: string) => readFileSync(new URL(`../../../examples/flows/${f}`, import.meta.url), 'utf8');

const host: FlowHost = {
  async list(source, params) {
    if (source === 'services') return [{ id: 's1', label: 'Corte — R$ 40', meta: {} }, { id: 's2', label: 'Barba' }];
    if (source === 'resources') return [{ id: 'any', label: 'Tanto faz' }, { id: 'r1', label: 'João' }];
    if (source === 'dates') return [{ id: '2026-12-14', label: 'Seg, 14/12' }];
    if (source === 'slots')
      return [{ id: '2026-12-14T12:00:00.000Z', label: '09:00', meta: { resourceId: params.resourceId === 'any' ? 'r1' : params.resourceId } }];
    if (source === 'my_appointments') return [];
    return [];
  },
  async action(name, params) {
    if (name === 'appointment.create') return { ok: true, data: { id: 'a1', params } };
    if (name === 'contact.update') return { ok: true };
    return { ok: false, message: 'falhou' };
  },
};

async function converse(flowSrc: string, inputs: string[], contactName?: string) {
  const parsed = parseFlow(flowSrc);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
  let session: Session | null = null;
  const transcript: string[][] = [];
  const effects: string[] = [];
  const now = new Date('2026-12-10T15:00:00Z');
  for (const text of inputs) {
    const out = await step({ flow: parsed.flow!, session, text, contact: { id: 'c1', name: contactName }, host, now });
    session = out.session;
    transcript.push(out.messages.map((m) => m.text));
    effects.push(...out.effects.map((e) => e.type));
  }
  return { session: session!, transcript, effects };
}

describe('parse', () => {
  it('valida todos os exemplos', () => {
    for (const f of ['barbearia.yaml', 'restaurante.yaml', 'seguradora.yaml', 'legado-botseguradora.yaml']) {
      const r = parseFlow(ex(f));
      expect(r.errors, f).toEqual([]);
    }
  });
  it('converte o formato legado do BotSeguradora', () => {
    expect(parseFlow(ex('legado-botseguradora.yaml')).convertedFromLegacy).toBe(true);
  });
  it('aponta referência a nó inexistente', () => {
    const r = parseFlow({ name: 'x', start: 'a', nodes: { a: { type: 'message', text: 'oi', next: 'nada' } } });
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toBe('nodes.a.next');
  });
  it('aceita JSON', () => {
    const r = parseFlow(JSON.stringify({ name: 'x', start: 'a', nodes: { a: { type: 'end', text: 'tchau' } } }));
    expect(r.ok).toBe(true);
  });
});

describe('engine', () => {
  it('agenda do início ao fim na barbearia', async () => {
    const { transcript, session } = await converse(ex('barbearia.yaml'), ['oi', '1', '1', '2', '1', '1', '1'], 'Ana');
    expect(transcript[0]!.join('\n')).toContain('Olá, Ana!');
    expect(transcript[0]!.join('\n')).toContain('*1.* Agendar horário');
    expect(transcript[5]!.join('\n')).toContain('Confirma o agendamento?');
    expect(transcript[6]!.join('\n')).toContain('Agendado!');
    expect(session.ended).toBe(true);
    expect((session.vars.agendamento as { params: { resourceId: string } }).params.resourceId).toBe('r1');
  });

  it('voltar retorna ao menu anterior', async () => {
    const { transcript } = await converse(ex('barbearia.yaml'), ['oi', '1', '0']);
    expect(transcript[2]!.join('\n')).toContain('Como posso ajudar?');
  });

  it('opção inválida mantém o nó', async () => {
    const { transcript, session } = await converse(ex('barbearia.yaml'), ['oi', '99']);
    expect(transcript[1]![0]).toContain('Opção inválida');
    expect(session.nodeId).toBe('principal');
  });

  it('seleciona por texto e alias', async () => {
    const { session } = await converse(ex('barbearia.yaml'), ['oi', 'agendar']);
    expect(session.nodeId).toBe('escolher_servico');
  });

  it('valida CPF e salva submissão (seguradora)', async () => {
    const { transcript, effects } = await converse(ex('seguradora.yaml'), [
      'oi', '1', 'Maria Silva', '111.111.111-11', '529.982.247-25', 'Fiat Uno 2015', '01001-000',
    ]);
    expect(transcript[3]![0]).toBe('CPF inválido.');
    expect(transcript[6]!.join('\n')).toContain('Recebemos sua solicitação de cotação, Maria Silva');
    expect(effects).toContain('submission');
  });

  it('handoff silencia o bot até digitar menu', async () => {
    const { transcript, effects } = await converse(ex('barbearia.yaml'), ['oi', '5', 'alguém aí?', 'menu']);
    expect(effects).toContain('handoff');
    expect(transcript[2]).toEqual([]);
    expect(transcript[3]!.join('\n')).toContain('Como posso ajudar?');
  });

  it('opt-out', async () => {
    const { effects, session } = await converse(ex('barbearia.yaml'), ['oi', 'parar']);
    expect(effects).toContain('optout');
    expect(session.ended).toBe(true);
  });

  it('fluxo legado: perguntas + salvar', async () => {
    const { transcript, effects } = await converse(ex('legado-botseguradora.yaml'), ['oi', '1', '1', 'calabresa', 'G', 'sem cebola', '1']);
    expect(transcript[2]!.join('\n')).toContain('Qual sabor de pizza');
    expect(transcript[6]!.join('\n')).toContain('seu pedido foi anotado');
    expect(effects).toContain('submission');
  });

  it('expira sessão', async () => {
    const parsed = parseFlow(ex('barbearia.yaml'));
    const flow = parsed.flow!;
    const a = await step({ flow, session: null, text: 'oi', contact: { id: 'c' }, host, now: new Date('2026-12-10T10:00:00Z') });
    const b = await step({ flow, session: a.session, text: '1', contact: { id: 'c' }, host, now: new Date('2026-12-10T11:00:00Z') });
    expect(b.messages[0]!.text).toContain('expirou');
    expect(b.effects.map((e) => e.type)).toContain('session_end');
  });
});

describe('validators', () => {
  it('cpf', () => {
    expect(isValidCPF('529.982.247-25')).toBe(true);
    expect(isValidCPF('123.456.789-00')).toBe(false);
  });
  it('data futura no fuso local', () => {
    const now = new Date('2026-12-11T01:00:00Z'); // 22h do dia 10 em SP
    expect(validate('10/12/2026', { type: 'date', futureOnly: true }, now).ok).toBe(true);
    expect(validate('09/12/2026', { type: 'date', futureOnly: true }, now).ok).toBe(false);
  });
});
