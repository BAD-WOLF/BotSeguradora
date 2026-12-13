import { z } from 'zod';
import { ImageRef, type FlowDocumentInput } from './schema.js';

/**
 * Formato "menu-tree": a forma visual e recursiva que o painel usa para pessoas sem conhecimento técnico.
 * Cada opção de um menu dispara um "passo"; um passo pode ser outro menu (recursão infinita).
 * O compilador transforma a árvore no grafo de nós do motor, então YAML, JSON e menu-tree
 * são três formas (polimórficas) de descrever o mesmo atendimento.
 */

export const QUESTION_KINDS = ['text', 'name', 'phone', 'email', 'cpf', 'cnpj', 'date', 'time', 'number', 'yesno'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export interface BuilderQuestion {
  id: string;
  label: string;
  kind: QuestionKind;
}

export type BuilderStep =
  | { type: 'menu'; id: string; text: string; image?: string; options: BuilderOption[] }
  | { type: 'message'; id: string; text: string; image?: string; then: 'back' | 'main' | 'end' }
  | {
      type: 'schedule';
      id: string;
      /** serviço fixo (ex.: "reserva"); vazio = cliente escolhe na lista */
      serviceId?: string | null;
      askResource: boolean;
      askPartySize?: boolean;
      askNotes?: boolean;
      /** a pergunta da observação, com as palavras do negócio (vazio: texto padrão) */
      notesText?: string;
      /** perguntas do negócio feitas antes de confirmar; as respostas ficam no agendamento */
      questions?: BookingQuestion[];
      doneText?: string;
    }
  | { type: 'appointments'; id: string }
  | { type: 'form'; id: string; intro?: string; questions: BuilderQuestion[]; doneText: string; notifyTeam?: boolean; sendTo?: string | null }
  | { type: 'human'; id: string; text?: string }
  | { type: 'end'; id: string; text: string };

export interface BookingQuestion {
  id: string;
  label: string;
  kind: QuestionKind;
  /** o cliente pode pular */
  optional?: boolean;
}

export interface BuilderOption {
  id: string;
  label: string;
  emoji?: string;
  /** foto da opção ("media:<id>" ou URL https) */
  image?: string;
  step: BuilderStep;
}

export interface BuilderFlow {
  kind: 'menu-tree';
  version: 1;
  name: string;
  segment?: string;
  greeting: string;
  menu: { type: 'menu'; id: string; text: string; image?: string; options: BuilderOption[] };
  closingText?: string;
  /** números do menu: "plain" (negrito, padrão) ou "emoji" (números em quadradinhos coloridos) */
  numberStyle?: 'plain' | 'emoji';
}

const Id = z.string().min(1).max(40).regex(/^[a-zA-Z0-9_-]+$/);
const Question = z.object({ id: Id, label: z.string().min(1).max(200), kind: z.enum(QUESTION_KINDS) });

// esquema recursivo (menus dentro de menus)
const Step: z.ZodType<BuilderStep> = z.lazy(() =>
  z.discriminatedUnion('type', [
    MenuStep,
    z.object({ type: z.literal('message'), id: Id, text: z.string().min(1).max(4000), image: ImageRef.optional(), then: z.enum(['back', 'main', 'end']).default('back') }),
    z.object({
      type: z.literal('schedule'),
      id: Id,
      serviceId: z.string().nullable().optional(),
      askResource: z.boolean().default(true),
      askPartySize: z.boolean().optional(),
      askNotes: z.boolean().optional(),
      notesText: z.string().max(300).optional(),
      questions: z.array(Question.extend({ optional: z.boolean().optional() })).max(5).optional(),
      doneText: z.string().max(1000).optional(),
    }),
    z.object({ type: z.literal('appointments'), id: Id }),
    z.object({
      type: z.literal('form'),
      id: Id,
      intro: z.string().max(1000).optional(),
      questions: z.array(Question).min(1, 'Adicione pelo menos uma pergunta').max(30),
      doneText: z.string().min(1).max(1000),
      notifyTeam: z.boolean().optional(),
      sendTo: z.string().url().nullable().optional(),
    }),
    z.object({ type: z.literal('human'), id: Id, text: z.string().max(1000).optional() }),
    z.object({ type: z.literal('end'), id: Id, text: z.string().min(1).max(1000) }),
  ]),
) as z.ZodType<BuilderStep>;

const Option: z.ZodType<BuilderOption> = z.lazy(() =>
  z.object({ id: Id, label: z.string().min(1, 'Opção sem nome').max(60), emoji: z.string().max(8).optional(), image: ImageRef.optional(), step: Step }),
) as z.ZodType<BuilderOption>;

const MenuStep = z.object({
  type: z.literal('menu'),
  id: Id,
  text: z.string().min(1, 'Escreva o texto do menu').max(1000),
  image: ImageRef.optional(),
  options: z.array(Option).min(1, 'O menu precisa de pelo menos uma opção').max(10, 'Use no máximo 10 opções por menu'),
});

export const BuilderFlowSchema = z.object({
  kind: z.literal('menu-tree'),
  version: z.literal(1).default(1),
  name: z.string().min(1).max(80),
  segment: z.string().optional(),
  greeting: z.string().max(1000).default(''),
  menu: MenuStep,
  closingText: z.string().max(1000).optional(),
  numberStyle: z.enum(['plain', 'emoji']).optional(),
});

export function isBuilderFlow(obj: unknown): boolean {
  return !!obj && typeof obj === 'object' && (obj as { kind?: unknown }).kind === 'menu-tree';
}

const VALIDATION: Record<QuestionKind, Record<string, unknown>> = {
  text: { type: 'text', maxLength: 1000 },
  name: { type: 'text', minLength: 2, maxLength: 80 },
  phone: { type: 'phone' },
  email: { type: 'email' },
  cpf: { type: 'cpf' },
  cnpj: { type: 'cnpj' },
  date: { type: 'date' },
  time: { type: 'time' },
  number: { type: 'number' },
  yesno: { type: 'yesno' },
};

/** Rótulo curto para o resumo: "Qual o seu tipo de cabelo?" -> "Qual o seu tipo de cabelo" */
function shortLabel(label: string): string {
  const one = label.split('\n')[0]!.trim().replace(/[?:.!]+$/, '');
  return one.length > 60 ? `${one.slice(0, 57)}...` : one;
}

/** "Qual o seu nome completo?" -> "qual_o_seu_nome_completo" (chave das respostas salvas) */
export function slugKey(label: string): string {
  return (
    label
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .toLowerCase()
      .slice(0, 40) || 'resposta'
  );
}

/** Compila a árvore visual para o formato de nós do motor. */
export function compileBuilder(flow: BuilderFlow): FlowDocumentInput {
  const nodes: Record<string, unknown> = {};
  const used = new Set<string>();
  const nid = (base: string) => {
    let id = base.replace(/[^a-zA-Z0-9_.-]/g, '_');
    let i = 2;
    while (used.has(id)) id = `${base}_${i++}`;
    used.add(id);
    return id;
  };
  const MAIN = nid('m_main');
  const label = (o: BuilderOption) => (o.emoji ? `${o.label} ${o.emoji}` : o.label);

  const compileMenu = (m: { id: string; text: string; image?: string; options: BuilderOption[] }, id: string) => {
    nodes[id] = {
      type: 'menu',
      text: m.text,
      ...(m.image ? { image: m.image } : {}),
      options: m.options.map((o) => ({ label: label(o), next: compileStep(o.step, id), ...(o.image ? { image: o.image } : {}) })),
    };
  };

  /** devolve o id do primeiro nó do passo; `parent` é o menu de onde ele foi chamado */
  const compileStep = (s: BuilderStep, parent: string): string => {
    const p = `s_${s.id}`;
    switch (s.type) {
      case 'menu': {
        const id = nid(`m_${s.id}`);
        compileMenu(s, id);
        return id;
      }
      case 'message': {
        const id = nid(p);
        if (s.then === 'end' && s.image) {
          // foto + despedida: mensagem com imagem seguida do fim da conversa
          const end = nid(`${p}_fim`);
          nodes[id] = { type: 'message', text: s.text, image: s.image, next: end };
          nodes[end] = { type: 'end' };
        } else if (s.then === 'end') {
          nodes[id] = { type: 'end', text: s.text };
        } else {
          nodes[id] = { type: 'message', text: s.text, ...(s.image ? { image: s.image } : {}), next: s.then === 'main' ? MAIN : parent };
        }
        return id;
      }
      case 'human': {
        const id = nid(p);
        nodes[id] = { type: 'handoff', text: s.text || undefined };
        return id;
      }
      case 'end': {
        const id = nid(p);
        nodes[id] = { type: 'end', text: s.text };
        return id;
      }
      case 'appointments': {
        const list = nid(`${p}_list`);
        const ask = nid(`${p}_ask`);
        const cancel = nid(`${p}_cancel`);
        const v = `${p}.ag`;
        nodes[list] = {
          type: 'list',
          text: 'Seus próximos agendamentos. Escolha um para cancelar:',
          source: 'my_appointments',
          var: v,
          next: ask,
          emptyText: 'Você não tem agendamentos marcados.',
          onEmpty: parent,
        };
        nodes[ask] = {
          type: 'menu',
          text: `Deseja cancelar *{{vars.${v}.label}}*?`,
          options: [
            { label: 'Sim, cancelar', next: cancel },
            { label: 'Não', next: parent },
          ],
        };
        nodes[cancel] = {
          type: 'action',
          action: 'appointment.cancel',
          params: { appointmentId: `{{vars.${v}.id}}` },
          successText: 'Pronto, agendamento cancelado.',
          onSuccess: parent,
          onError: parent,
        };
        return list;
      }
      case 'schedule': {
        const svcRef = s.serviceId ? { serviceId: s.serviceId } : { serviceId: `{{vars.${p}.servico.id}}` };
        const ids = {
          svc: nid(`${p}_servico`),
          party: nid(`${p}_pessoas`),
          res: nid(`${p}_recurso`),
          day: nid(`${p}_dia`),
          time: nid(`${p}_hora`),
          notes: nid(`${p}_obs`),
          confirm: nid(`${p}_confirma`),
          create: nid(`${p}_cria`),
          done: nid(`${p}_fim`),
        };
        const resourceParam = s.askResource ? `{{vars.${p}.recurso.id}}` : 'any';
        const order: string[] = [];
        if (!s.serviceId) order.push(ids.svc);
        if (s.askPartySize) order.push(ids.party);
        if (s.askResource) order.push(ids.res);
        order.push(ids.day, ids.time);
        const qs = s.questions ?? [];
        const qIds = qs.map((q) => nid(`${p}_pergunta_${q.id}`));
        order.push(...qIds);
        if (s.askNotes) order.push(ids.notes);
        order.push(ids.confirm);
        const after = (id: string) => order[order.indexOf(id) + 1]!;

        if (!s.serviceId) {
          nodes[ids.svc] = { type: 'list', text: 'Qual serviço você deseja?', source: 'services', autoSelectSingle: true, var: `${p}.servico`, next: after(ids.svc), emptyText: 'Ainda não há serviços cadastrados.', onEmpty: parent };
        }
        if (s.askPartySize) {
          nodes[ids.party] = { type: 'question', text: 'Para quantas pessoas?', var: `${p}.pessoas`, validate: { type: 'integer', min: 1, max: 50, errorText: 'Digite só o número de pessoas. Ex.: 4' }, next: after(ids.party) };
        }
        if (s.askResource) {
          nodes[ids.res] = {
            type: 'list',
            text: 'Com quem você prefere?',
            source: 'resources',
            autoSelectSingle: true,
            params: { ...svcRef, allowAny: true, anyLabel: 'Tanto faz', ...(s.askPartySize ? { minCapacity: `{{vars.${p}.pessoas}}` } : {}) },
            var: `${p}.recurso`,
            next: after(ids.res),
          };
        }
        nodes[ids.day] = {
          type: 'list',
          text: 'Escolha o dia:',
          source: 'dates',
          params: { ...svcRef, resourceId: resourceParam, days: 10 },
          var: `${p}.dia`,
          next: ids.time,
          emptyText: 'Não há dias livres nos próximos dias.',
          onEmpty: parent,
        };
        nodes[ids.time] = {
          type: 'list',
          text: `Horários livres em *{{vars.${p}.dia.label}}*:`,
          source: 'slots',
          params: { ...svcRef, resourceId: resourceParam, date: `{{vars.${p}.dia.id}}` },
          var: `${p}.hora`,
          next: after(ids.time),
          emptyText: 'Esse dia acabou de lotar. Escolha outro.',
          onEmpty: ids.day,
        };
        qs.forEach((q, i) => {
          nodes[qIds[i]!] = {
            type: 'question',
            text: q.optional ? `${q.label}\n_(se preferir não responder, digite *pular*)_` : q.label,
            var: `${p}.resp.${q.id}`,
            validate: VALIDATION[q.kind],
            optional: !!q.optional,
            next: after(qIds[i]!),
          };
        });
        if (s.askNotes) {
          const ask = s.notesText?.trim() || 'Quer deixar alguma observação para o seu horário?';
          nodes[ids.notes] = { type: 'question', text: `${ask}\n_(se não tiver, responda *não*)_`, var: `${p}.obs`, validate: { type: 'text', maxLength: 300 }, optional: true, next: ids.confirm };
        }
        const lines = [
          s.serviceId ? null : `*Serviço:* {{vars.${p}.servico.meta.name}}`,
          s.askPartySize ? `*Pessoas:* {{vars.${p}.pessoas}}` : null,
          `*Com:* {{vars.${p}.hora.meta.resourceName}}`,
          `*Quando:* {{vars.${p}.dia.label}} às {{vars.${p}.hora.label}}`,
          ...qs.map((q) => `*${shortLabel(q.label)}:* {{vars.${p}.resp.${q.id}}}`),
          s.askNotes ? `*Observação:* {{vars.${p}.obs}}` : null,
        ].filter(Boolean);
        nodes[ids.confirm] = {
          type: 'menu',
          text: `Confere se está tudo certo:\n\n${lines.join('\n')}`,
          options: [
            { label: 'Confirmar', next: ids.create, aliases: ['sim', 'confirmo', 'ok'] },
            { label: 'Escolher outro horário', next: ids.time },
            { label: 'Desistir', next: parent },
          ],
        };
        nodes[ids.create] = {
          type: 'action',
          action: 'appointment.create',
          params: {
            ...(s.serviceId ? { serviceId: s.serviceId } : { serviceId: `{{vars.${p}.servico.id}}` }),
            resourceId: `{{vars.${p}.hora.meta.resourceId}}`,
            start: `{{vars.${p}.hora.id}}`,
            ...(s.askPartySize ? { partySize: `{{vars.${p}.pessoas}}` } : {}),
            ...(s.askNotes ? { notes: `{{vars.${p}.obs}}` } : {}),
            ...(qs.length ? { answers: qs.map((q) => ({ label: q.label, value: `{{vars.${p}.resp.${q.id}}}` })) } : {}),
          },
          successText: s.doneText || `Agendamento confirmado para {{vars.${p}.dia.label}} às {{vars.${p}.hora.label}}. Você vai receber um lembrete antes.`,
          errorText: 'Esse horário acabou de ser ocupado. Por favor, escolha outro.',
          onSuccess: ids.done,
          onError: ids.time,
        };
        nodes[ids.done] = { type: 'end', text: flow.closingText || undefined };
        return order[0]!;
      }
      case 'form': {
        const qIds = s.questions.map((q) => nid(`${p}_q_${q.id}`));
        const notify = nid(`${p}_avisa`);
        const send = nid(`${p}_envia`);
        const done = nid(`${p}_fim`);
        let first = qIds[0]!;
        if (s.intro) {
          const intro = nid(`${p}_intro`);
          nodes[intro] = { type: 'message', text: s.intro, next: qIds[0] };
          first = intro;
        }
        const tail = s.sendTo ? send : s.notifyTeam ? notify : done;
        s.questions.forEach((q, i) => {
          nodes[qIds[i]!] = { type: 'question', text: q.label, var: slugKey(q.label), validate: VALIDATION[q.kind], next: qIds[i + 1] ?? tail };
        });
        if (s.sendTo) {
          nodes[send] = {
            type: 'action',
            action: 'http.request',
            params: { method: 'POST', url: s.sendTo, body: { respostas: Object.fromEntries(s.questions.map((q) => [slugKey(q.label), `{{vars.${slugKey(q.label)}}}`])) } },
            onSuccess: s.notifyTeam ? notify : done,
            onError: s.notifyTeam ? notify : done,
          };
        }
        if (s.notifyTeam) {
          nodes[notify] = { type: 'action', action: 'notify.team', params: { text: 'Novas respostas recebidas pelo robô' }, onSuccess: done, onError: done };
        }
        nodes[done] = { type: 'end', text: s.doneText, saveSubmission: true };
        return first;
      }
    }
  };

  compileMenu(flow.menu, MAIN);
  let start = MAIN;
  if (flow.greeting?.trim()) {
    start = nid('boas_vindas');
    nodes[start] = { type: 'message', text: flow.greeting, next: MAIN };
  }
  return {
    version: 1,
    name: flow.name,
    segment: flow.segment,
    settings: flow.numberStyle ? { numberStyle: flow.numberStyle } : {},
    variables: {},
    start,
    nodes: nodes as FlowDocumentInput['nodes'],
  };
}
