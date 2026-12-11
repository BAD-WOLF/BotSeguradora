import { dump, load } from 'js-yaml';
import { BuilderFlowSchema, compileBuilder, isBuilderFlow, type BuilderFlow } from './builder.js';
import { FlowDocument, type FlowDocumentInput } from './schema.js';

/** 'builder' = JSON no formato visual menu-tree */
export type FlowFormat = 'yaml' | 'json' | 'builder';

export interface ParseResult {
  ok: boolean;
  flow?: FlowDocument;
  errors: { path: string; message: string }[];
  /** true quando a origem estava no formato de árvore do BotSeguradora e foi convertida */
  convertedFromLegacy?: boolean;
  /** origem no formato visual "menu-tree" (construtor do painel) */
  builder?: BuilderFlow;
}

/** Formato antigo (árvore aninhada text/options/questions) usado no projeto BotSeguradora. */
interface LegacyNode {
  text: string;
  options?: LegacyNode[];
  questions?: { text: string; answer?: string }[];
  text_after?: string;
}

function isLegacy(obj: unknown): obj is LegacyNode {
  return !!obj && typeof obj === 'object' && 'text' in obj && 'options' in obj && !('nodes' in obj);
}

/** Converte a árvore legada em grafo de nós do motor novo. */
export function convertLegacy(root: LegacyNode, name = 'Fluxo importado'): FlowDocumentInput {
  const nodes: Record<string, unknown> = {};
  let seq = 0;
  const id = (p: string) => `${p}_${++seq}`;

  const walk = (n: LegacyNode): string => {
    const opts = n.options ?? [];
    const qs = n.questions ?? [];
    if (opts.length > 0) {
      const menuId = id('menu');
      nodes[menuId] = { type: 'menu', text: n.text, options: [] };
      (nodes[menuId] as { options: unknown[] }).options = opts.map((o) => ({ label: o.text, next: walk(o) }));
      return menuId;
    }
    if (qs.length > 0) {
      const ids = qs.map(() => id('q'));
      const confirmId = id('confirm');
      const saveId = id('save');
      qs.forEach((q, i) => {
        nodes[ids[i]!] = {
          type: 'question',
          text: q.text,
          var: `${slug(n.text)}.${slug(q.text)}`,
          next: ids[i + 1] ?? confirmId,
        };
      });
      nodes[confirmId] = {
        type: 'menu',
        text: 'Confirma as informações?',
        options: [
          { label: 'Salvar', next: saveId },
          { label: 'Refazer', next: ids[0]! },
        ],
      };
      nodes[saveId] = { type: 'end', text: n.text_after ?? 'Recebemos suas respostas. Obrigado!', saveSubmission: true };
      // pergunta inicial com o título da opção
      const introId = id('intro');
      nodes[introId] = { type: 'message', text: `*${n.text}*`, next: ids[0] };
      return introId;
    }
    const endId = id('end');
    nodes[endId] = {
      type: 'end',
      text: n.text_after ?? `${n.text}\n\nRecebemos sua solicitação. Em breve retornaremos.`,
      saveSubmission: false,
    };
    return endId;
  };

  const start = walk(root);
  return { version: 1, name, start, nodes: nodes as FlowDocumentInput['nodes'], settings: {}, variables: {} };
}

function slug(s: string): string {
  return (
    s
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'campo'
  );
}

export function detectFormat(source: string): FlowFormat {
  const t = source.trimStart();
  return t.startsWith('{') || t.startsWith('[') ? 'json' : 'yaml';
}

export function parseFlow(source: string | object, format?: FlowFormat): ParseResult {
  let raw: unknown;
  try {
    if (typeof source === 'string') {
      const f = format ?? detectFormat(source);
      raw = f === 'yaml' ? load(source) : JSON.parse(source);
    } else raw = source;
  } catch (e) {
    return { ok: false, errors: [{ path: '', message: `Erro de sintaxe: ${(e as Error).message}` }] };
  }

  let convertedFromLegacy = false;
  let builder: BuilderFlow | undefined;
  if (isBuilderFlow(raw)) {
    const b = BuilderFlowSchema.safeParse(raw);
    if (!b.success) {
      return { ok: false, errors: b.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) };
    }
    builder = b.data as BuilderFlow;
    raw = compileBuilder(builder);
  } else if (isLegacy(raw)) {
    raw = convertLegacy(raw);
    convertedFromLegacy = true;
  }

  const parsed = FlowDocument.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      convertedFromLegacy,
      builder,
      errors: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    };
  }
  return { ok: true, flow: parsed.data, errors: [], convertedFromLegacy, builder };
}

export function toYaml(flow: unknown): string {
  return dump(flow, { lineWidth: 120, noRefs: true });
}
