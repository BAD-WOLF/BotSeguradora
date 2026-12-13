import type { FlowDocument, FlowNode } from './schema.js';
import { getPath, normalize, render, renderParams, setPath } from './template.js';
import { validate } from './validators.js';

export interface ListItem {
  id: string;
  label: string;
  /** foto do item (ex.: foto do serviço ou do profissional) */
  image?: string;
  meta?: Record<string, unknown>;
}

export interface Session {
  nodeId: string | null;
  awaiting: 'menu' | 'question' | 'list' | null;
  vars: Record<string, unknown>;
  /** nós interativos visitados, para a opção "Voltar" */
  stack: string[];
  listItems?: ListItem[];
  retries: number;
  handoff: boolean;
  ended: boolean;
  startedAt: string;
  updatedAt: string;
}

export interface ContactInfo {
  id: string;
  name?: string;
  phone?: string;
}

export type OutMessage =
  | { type: 'text'; text: string }
  /** image: "media:<id>" ou URL https; caption opcional (WhatsApp aceita até ~1024 caracteres) */
  | { type: 'image'; image: string; caption?: string };

const CAPTION_MAX = 1000;

export type Effect =
  | { type: 'handoff'; queue?: string }
  | { type: 'submission'; data: Record<string, unknown> }
  | { type: 'optout' }
  | { type: 'session_start' }
  | { type: 'session_end'; reason: 'end' | 'exit' | 'timeout' | 'error' };

export interface ActionResult {
  ok: boolean;
  data?: unknown;
  /** mensagem de erro amigável, usada se o nó não definir errorText */
  message?: string;
}

export interface HostContext {
  session: Session;
  contact: ContactInfo;
  flow: FlowDocument;
  now: Date;
}

/** O "host" (a API) implementa as fontes de lista e as ações. O motor é puro e testável. */
export interface FlowHost {
  list(source: string, params: Record<string, unknown>, ctx: HostContext): Promise<ListItem[]>;
  action(name: string, params: Record<string, unknown>, ctx: HostContext): Promise<ActionResult>;
}

export interface StepInput {
  flow: FlowDocument;
  session: Session | null;
  text: string;
  contact: ContactInfo;
  host: FlowHost;
  now?: Date;
}

export interface StepOutput {
  session: Session;
  messages: OutMessage[];
  effects: Effect[];
}

const KEYCAPS = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
const MAX_STEPS = 60;

export function newSession(flow: FlowDocument, now: Date): Session {
  const iso = now.toISOString();
  return {
    nodeId: null,
    awaiting: null,
    vars: {},
    stack: [],
    retries: 0,
    handoff: false,
    ended: false,
    startedAt: iso,
    updatedAt: iso,
  };
}

export function isExpired(flow: FlowDocument, session: Session, now: Date): boolean {
  const ageMin = (now.getTime() - new Date(session.updatedAt).getTime()) / 60000;
  return ageMin > flow.settings.sessionTimeoutMinutes;
}

class Runner {
  messages: OutMessage[] = [];
  effects: Effect[] = [];
  steps = 0;

  constructor(
    private flow: FlowDocument,
    public session: Session,
    private contact: ContactInfo,
    private host: FlowHost,
    private now: Date,
  ) {}

  get settings() {
    return this.flow.settings;
  }

  scope(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { ...this.flow.variables, vars: this.session.vars, contact: this.contact, ...extra };
  }

  say(text: string | undefined, extra?: Record<string, unknown>) {
    if (!text) return;
    const t = render(text, this.scope(extra)).trim();
    if (t) this.messages.push({ type: 'text', text: t });
  }

  ctx(): HostContext {
    return { session: this.session, contact: this.contact, flow: this.flow, now: this.now };
  }

  node(id: string): FlowNode {
    const n = this.flow.nodes[id];
    if (!n) throw new Error(`Nó inexistente: ${id}`);
    return n;
  }

  num(i: number, total: number): string {
    // com mais de 10 opções usa números simples em todas, para manter o alinhamento
    if (this.settings.numberStyle === 'emoji' && total <= 10) return KEYCAPS[i]!;
    // padrão: número em negrito, sóbrio ("*1.* Agendar horário" aparece como **1.** no WhatsApp)
    return `*${i}.*`;
  }

  /** foto com legenda; legenda longa demais vai como texto separado */
  sayImage(image: string, caption?: string) {
    const c = caption ? render(caption, this.scope()).trim() : '';
    if (c.length > CAPTION_MAX) {
      this.messages.push({ type: 'image', image });
      this.messages.push({ type: 'text', text: c });
    } else {
      this.messages.push({ type: 'image', image, ...(c ? { caption: c } : {}) });
    }
  }

  /**
   * Menu numerado. Opções com foto são enviadas antes, uma foto por opção com "*1.* Nome" na legenda
   * (o cliente vê as fotos e responde com o número). Com capa, o menu inteiro vai na legenda da capa.
   */
  renderOptions(text: string, labels: string[], images: (string | undefined)[] = [], cover?: string) {
    const total = labels.length;
    const named = labels.map((l, i) => `${this.num(i + 1, total)} ${render(l, this.scope())}`);
    images.forEach((img, i) => {
      if (img) this.sayImage(img, named[i]);
    });
    const lines = [...named];
    if (this.settings.showBackOption && this.session.stack.length > 0) {
      lines.push(`${this.num(0, total)} ${this.settings.backLabel}`);
    }
    const body = `${text.trimEnd()}\n\n${lines.join('\n')}`;
    if (cover) this.sayImage(cover, body);
    else this.say(body);
  }

  end(reason: 'end' | 'exit' | 'timeout' | 'error') {
    this.session.ended = true;
    this.session.awaiting = null;
    this.session.nodeId = null;
    this.effects.push({ type: 'session_end', reason });
  }

  /** Executa nós a partir de `id` até precisar de input do usuário ou terminar. */
  async run(id: string | undefined): Promise<void> {
    let current = id;
    while (current) {
      if (++this.steps > MAX_STEPS) {
        this.say('Ops, encontrei um problema no fluxo de atendimento. Tente novamente mais tarde.');
        this.end('error');
        return;
      }
      const n = this.node(current);
      this.session.nodeId = current;
      this.session.awaiting = null;
      this.session.retries = 0;

      switch (n.type) {
        case 'message':
          if (n.image) this.sayImage(n.image, n.text);
          else this.say(n.text);
          if (!n.next) return this.end('end');
          current = n.next;
          continue;

        case 'goto':
          current = n.next;
          continue;

        case 'menu':
          // voltar a um menu que já está no topo da pilha não deve duplicá-lo
          if (this.session.stack[this.session.stack.length - 1] === current) this.session.stack.pop();
          this.renderOptions(n.text, n.options.map((o) => o.label), n.options.map((o) => o.image), n.image);
          this.session.awaiting = 'menu';
          return;

        case 'question':
          this.say(n.text);
          this.session.awaiting = 'question';
          return;

        case 'list': {
          const params = (renderParams(n.params ?? {}, this.scope()) ?? {}) as Record<string, unknown>;
          let items: ListItem[] = [];
          try {
            items = await this.host.list(n.source, params, this.ctx());
          } catch {
            items = [];
          }
          if (items.length === 0) {
            this.say(n.emptyText ?? 'Não encontrei opções disponíveis no momento.');
            if (n.onEmpty) {
              current = n.onEmpty;
              continue;
            }
            return this.backOrEnd();
          }
          if (n.autoSelectSingle && items.length === 1) {
            setPath(this.session.vars, n.var, items[0]);
            current = n.next;
            continue;
          }
          if (this.session.stack[this.session.stack.length - 1] === current) this.session.stack.pop();
          this.session.listItems = items;
          this.renderOptions(n.text, items.map((i) => i.label), items.map((i) => i.image));
          this.session.awaiting = 'list';
          return;
        }

        case 'action': {
          const params = (renderParams(n.params ?? {}, this.scope()) ?? {}) as Record<string, unknown>;
          let result: ActionResult;
          if (n.action === 'set') {
            for (const [k, v] of Object.entries(params)) setPath(this.session.vars, k, v);
            result = { ok: true };
          } else {
            try {
              result = await this.host.action(n.action, params, this.ctx());
            } catch (err) {
              result = { ok: false, message: err instanceof Error ? err.message : 'erro' };
            }
          }
          if (n.var && result.data !== undefined) setPath(this.session.vars, n.var, result.data);
          if (result.ok) {
            this.say(n.successText, { result: result.data });
            if (!n.onSuccess) return this.end('end');
            current = n.onSuccess;
            continue;
          }
          this.say(n.errorText ?? result.message ?? 'Não foi possível concluir. Tente novamente.', {
            result: result.data,
          });
          if (n.onError) {
            current = n.onError;
            continue;
          }
          return this.backOrEnd();
        }

        case 'condition': {
          const rule = n.rules.find((r) => evalRule(getPath(this.scope(), r.var), r.op, r.value));
          current = rule ? rule.next : n.else;
          continue;
        }

        case 'handoff':
          this.say(n.text ?? 'Certo! Vou te transferir para um atendente. Aguarde um instante.');
          this.session.handoff = true;
          this.session.awaiting = null;
          this.effects.push({ type: 'handoff', queue: n.queue });
          return;

        case 'end':
          this.say(n.text);
          if (n.saveSubmission) this.effects.push({ type: 'submission', data: structuredClone(this.session.vars) });
          return this.end('end');
      }
    }
  }

  async backOrEnd() {
    const prev = this.session.stack.pop();
    if (prev) return this.run(prev);
    this.end('end');
  }

  async goBack() {
    const prev = this.session.stack.pop();
    // se o nó atual já está no topo (ex.: pergunta após menu), volta para ele mesmo
    await this.run(prev ?? this.flow.start);
  }

  matchOption(input: string, labels: string[], aliases: (string[] | undefined)[] = []): number {
    const t = normalize(input);
    const n = Number(t.replace(/[^\d]/g, ''));
    if (/^\d+$/.test(t) && n >= 1 && n <= labels.length) return n - 1;
    const strip = (l: string) => normalize(render(l, this.scope())).replace(/^\d+\s*[-.):~>]*\s*/, '');
    const idx = labels.findIndex(
      (l, i) => strip(l) === t || (aliases[i] ?? []).some((a) => normalize(a) === t),
    );
    return idx;
  }

  async handleInput(text: string): Promise<void> {
    const s = this.session;
    if (!s.nodeId || !s.awaiting) return this.run(this.flow.start);
    const n = this.node(s.nodeId);

    if (n.type === 'menu' && s.awaiting === 'menu') {
      const idx = this.matchOption(text, n.options.map((o) => o.label), n.options.map((o) => o.aliases));
      if (idx < 0) {
        this.say(n.invalidText ?? this.settings.invalidOptionText);
        return;
      }
      const opt = n.options[idx]!;
      if (n.var) setPath(s.vars, n.var, normalize(render(opt.label, this.scope())));
      for (const [k, v] of Object.entries(opt.set ?? {})) setPath(s.vars, k, v);
      s.stack.push(s.nodeId);
      return this.run(opt.next);
    }

    if (n.type === 'list' && s.awaiting === 'list') {
      const items = s.listItems ?? [];
      const idx = this.matchOption(text, items.map((i) => i.label));
      if (idx < 0) {
        this.say(n.invalidText ?? this.settings.invalidOptionText);
        return;
      }
      setPath(s.vars, n.var, items[idx]);
      s.stack.push(s.nodeId);
      s.listItems = undefined;
      return this.run(n.next);
    }

    if (n.type === 'question' && s.awaiting === 'question') {
      // numa pergunta de sim ou não, "não" é resposta: só "pular" pula
      const skip = n.validate?.type === 'yesno' ? /^pular?$/i.test(text.trim()) : SKIP_WORDS.test(text.trim());
      if (n.optional && skip) {
        setPath(s.vars, n.var, SKIPPED);
        return this.run(n.next);
      }
      const res = validate(text, n.validate, this.now, this.settings.timezone);
      if (!res.ok) {
        s.retries++;
        if (s.retries > n.maxRetries) {
          if (n.onMaxRetries) return this.run(n.onMaxRetries);
          this.say('Não consegui entender suas respostas. Vamos recomeçar.');
          s.stack = [];
          return this.run(this.flow.start);
        }
        this.say(res.error);
        return;
      }
      setPath(s.vars, n.var, res.value);
      return this.run(n.next);
    }

    return this.run(this.flow.start);
  }
}

/** Respostas que pulam uma pergunta opcional. */
export const SKIP_WORDS = /^(pular|pula|n[aã]o|nada|nenhuma?|sem observa[cç][aã]o|n)$/i;
/** Valor guardado quando o cliente pulou a pergunta (aparece assim no resumo). */
export const SKIPPED = '(sem resposta)';

function evalRule(left: unknown, op: string, right: unknown): boolean {
  switch (op) {
    case 'eq':
      return String(left) === String(right);
    case 'neq':
      return String(left) !== String(right);
    case 'gt':
      return Number(left) > Number(right);
    case 'gte':
      return Number(left) >= Number(right);
    case 'lt':
      return Number(left) < Number(right);
    case 'lte':
      return Number(left) <= Number(right);
    case 'in':
      return Array.isArray(right) && right.map(String).includes(String(left));
    case 'exists':
      return left !== undefined && left !== null && left !== '';
    case 'empty':
      return left === undefined || left === null || left === '' || (Array.isArray(left) && left.length === 0);
    case 'matches':
      return typeof right === 'string' && new RegExp(right, 'i').test(String(left ?? ''));
    default:
      return false;
  }
}

function isKeyword(text: string, list: string[]): boolean {
  const t = normalize(text);
  return list.some((k) => normalize(k) === t);
}

/**
 * Processa uma mensagem recebida e devolve o novo estado da sessão, as mensagens de resposta e os efeitos
 * (handoff, submissão, opt-out...) para o host aplicar.
 */
export async function step(input: StepInput): Promise<StepOutput> {
  const now = input.now ?? new Date();
  const { flow } = input;
  const kw = flow.settings.keywords;
  const text = input.text ?? '';

  let session = input.session ? structuredClone(input.session) : null;
  const preMessages: OutMessage[] = [];
  const preEffects: Effect[] = [];

  if (session && !session.ended && isExpired(flow, session, now)) {
    if (flow.settings.timeoutText) preMessages.push({ type: 'text', text: flow.settings.timeoutText });
    preEffects.push({ type: 'session_end', reason: 'timeout' });
    session = null;
  }
  if (!session || session.ended) {
    session = newSession(flow, now);
    preEffects.push({ type: 'session_start' });
  }

  const r = new Runner(flow, session, input.contact, input.host, now);
  r.messages.push(...preMessages);
  r.effects.push(...preEffects);

  const isNew = !session.nodeId;

  if (isKeyword(text, kw.optOut)) {
    r.say(flow.settings.optOutText);
    r.effects.push({ type: 'optout' });
    r.end('exit');
  } else if (!isNew && isKeyword(text, kw.exit)) {
    r.say(flow.settings.exitText);
    r.end('exit');
  } else if (!isNew && isKeyword(text, kw.menu)) {
    session.handoff = false;
    session.stack = [];
    await r.run(flow.start);
  } else if (session.handoff) {
    // conversa está com um humano: o bot fica em silêncio
  } else if (!isNew && isKeyword(text, kw.human)) {
    if (flow.settings.humanNode) await r.run(flow.settings.humanNode);
    else {
      r.say('Certo! Vou te transferir para um atendente. Aguarde um instante.');
      session.handoff = true;
      session.awaiting = null;
      r.effects.push({ type: 'handoff' });
    }
  } else if (!isNew && isBack(text, kw.back, session, flow)) {
    await r.goBack();
  } else if (isNew) {
    await r.run(flow.start);
  } else {
    await r.handleInput(text);
  }

  session.updatedAt = now.toISOString();
  return { session, messages: r.messages, effects: r.effects };
}

function isBack(text: string, back: string[], session: Session, flow: FlowDocument): boolean {
  if (!isKeyword(text, back)) return false;
  // "0" em pergunta numérica é resposta, não "voltar"
  if (session.awaiting === 'question' && session.nodeId) {
    const n = flow.nodes[session.nodeId];
    const numeric = n?.type === 'question' && ['number', 'integer', 'phone'].includes(n.validate?.type ?? '');
    if (numeric && /^\d+$/.test(text.trim())) return false;
  }
  return session.stack.length > 0 || session.awaiting === 'question';
}
