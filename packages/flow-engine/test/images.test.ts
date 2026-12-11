import { describe, expect, it } from 'vitest';
import { parseFlow, step, type FlowHost, type OutMessage } from '../src/index.js';

const IMG1 = 'media:11111111-1111-4111-8111-111111111111';
const IMG2 = 'media:22222222-2222-4222-8222-222222222222';
const COVER = 'https://exemplo.com/capa.jpg';

const host: FlowHost = {
  async list(source) {
    if (source === 'services') return [{ id: 's1', label: 'Corte', image: IMG1 }, { id: 's2', label: 'Barba' }];
    return [];
  },
  async action() {
    return { ok: true };
  },
};

const tree = (menuImage?: string) => ({
  kind: 'menu-tree',
  name: 'Pizzaria',
  greeting: '',
  menu: {
    type: 'menu',
    id: 'm',
    text: 'Escolha sua pizza:',
    ...(menuImage ? { image: menuImage } : {}),
    options: [
      { id: 'a', label: 'Calabresa', emoji: '🍕', image: IMG1, step: { type: 'message', id: 'x', text: 'Ótima escolha!', image: IMG2, then: 'back' } },
      { id: 'b', label: 'Marguerita', step: { type: 'message', id: 'y', text: 'Anotado!', then: 'end' } },
    ],
  },
});

async function first(src: unknown, inputs: string[]): Promise<OutMessage[][]> {
  const r = parseFlow(src as object);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  let session = null;
  const out: OutMessage[][] = [];
  for (const text of inputs) {
    const o = await step({ flow: r.flow!, session, text, contact: { id: 'c' }, host });
    session = o.session;
    out.push(o.messages);
  }
  return out;
}

describe('imagens', () => {
  it('opção com foto: foto com número na legenda, depois o menu em texto', async () => {
    const [m] = await first(tree(), ['oi']);
    expect(m).toEqual([
      { type: 'image', image: IMG1, caption: '*1.* Calabresa 🍕' },
      { type: 'text', text: 'Escolha sua pizza:\n\n*1.* Calabresa 🍕\n*2.* Marguerita' },
    ]);
  });

  it('capa do menu: menu inteiro na legenda da capa', async () => {
    const [m] = await first(tree(COVER), ['oi']);
    expect(m!.at(-1)).toEqual({ type: 'image', image: COVER, caption: 'Escolha sua pizza:\n\n*1.* Calabresa 🍕\n*2.* Marguerita' });
  });

  it('mensagem com foto e volta ao menu', async () => {
    const [, r] = await first(tree(), ['oi', '1']);
    expect(r![0]).toEqual({ type: 'image', image: IMG2, caption: 'Ótima escolha!' });
    expect(r!.some((x) => x.type === 'text' && x.text.startsWith('Escolha sua pizza'))).toBe(true);
  });

  it('lista dinâmica com foto (ex.: foto do serviço)', async () => {
    const flow = { name: 'x', start: 'l', nodes: { l: { type: 'list', text: 'Serviços:', source: 'services', var: 's', next: 'f' }, f: { type: 'end', text: 'ok' } } };
    const [m] = await first(flow, ['oi']);
    expect(m![0]).toEqual({ type: 'image', image: IMG1, caption: '*1.* Corte' });
    expect(m!).toHaveLength(2);
  });

  it('recusa imagem que não é media:<id> nem https', () => {
    const bad = tree();
    (bad.menu.options[0] as { image: string }).image = 'http://inseguro.com/a.jpg';
    const r = parseFlow(bad);
    expect(r.ok).toBe(false);
    expect(r.errors[0]!.path).toContain('image');
  });
});
