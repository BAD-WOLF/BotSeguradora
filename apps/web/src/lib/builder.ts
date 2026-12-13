/**
 * Modelo do construtor visual ("menu-tree"). É o mesmo formato que a API aceita
 * (ver packages/flow-engine/src/builder.ts); o servidor compila e valida.
 */
export type QuestionKind = 'text' | 'name' | 'phone' | 'email' | 'cpf' | 'cnpj' | 'date' | 'time' | 'number' | 'yesno';
export interface Question { id: string; label: string; kind: QuestionKind }
/** pergunta feita no agendamento, antes de confirmar: a resposta fica gravada no agendamento */
export interface BookingQuestion extends Question { optional?: boolean }

export interface MenuStep { type: 'menu'; id: string; text: string; image?: string; options: MenuOption[] }
export type Step =
  | MenuStep
  | { type: 'message'; id: string; text: string; image?: string; then: 'back' | 'main' | 'end' }
  | { type: 'schedule'; id: string; serviceId?: string | null; askResource: boolean; askPartySize?: boolean; askNotes?: boolean; notesText?: string; questions?: BookingQuestion[]; doneText?: string }
  | { type: 'appointments'; id: string }
  | { type: 'form'; id: string; intro?: string; questions: Question[]; doneText: string; notifyTeam?: boolean; sendTo?: string | null }
  | { type: 'human'; id: string; text?: string }
  | { type: 'end'; id: string; text: string };
export type StepType = Step['type'];

export interface MenuOption { id: string; label: string; emoji?: string; image?: string; step: Step }

export interface BuilderFlow {
  kind: 'menu-tree';
  version: 1;
  name: string;
  segment?: string;
  greeting: string;
  menu: MenuStep;
  closingText?: string;
  /** números do menu no WhatsApp: negrito (padrão) ou emoji */
  numberStyle?: 'plain' | 'emoji';
}

export const newId = () => Math.random().toString(36).slice(2, 9);

export const QUESTION_KINDS: { kind: QuestionKind; label: string; example: string }[] = [
  { kind: 'text', label: 'Texto livre', example: 'Qualquer resposta' },
  { kind: 'name', label: 'Nome', example: 'Maria Silva' },
  { kind: 'phone', label: 'Telefone', example: '(11) 99999-8888' },
  { kind: 'email', label: 'E-mail', example: 'maria@email.com' },
  { kind: 'cpf', label: 'CPF', example: 'confere se é válido' },
  { kind: 'cnpj', label: 'CNPJ', example: 'confere se é válido' },
  { kind: 'date', label: 'Data', example: '25/12/2026' },
  { kind: 'time', label: 'Horário', example: '14:30' },
  { kind: 'number', label: 'Número', example: '3' },
  { kind: 'yesno', label: 'Sim ou não', example: 'sim / não' },
];

/** Vocabulário e sugestões que mudam conforme o tipo de negócio (a "polimorfia" vista pelo usuário). */
interface SegmentContext {
  schedule: { label: string; askPartySize?: boolean; askNotes?: boolean; askResource?: boolean };
  form: { label: string; questions: [string, QuestionKind][]; done: string };
  info: { label: string; text: string };
}
const CTX: Record<string, SegmentContext> = {
  barbearia: {
    schedule: { label: 'Agendar horário' },
    form: { label: 'Deixar seus dados', questions: [['Qual o seu nome?', 'name'], ['Qual o seu telefone?', 'phone']], done: 'Obrigado! Já anotamos seus dados.' },
    info: { label: 'Preços', text: 'Corte: R$ 40\nBarba: R$ 30' },
  },
  salao: {
    schedule: { label: 'Agendar um serviço' },
    form: { label: 'Pedir orçamento', questions: [['Qual serviço você quer?', 'text'], ['Qual o seu nome?', 'name']], done: 'Recebemos! Já vamos te mandar o orçamento.' },
    info: { label: 'Nossos serviços', text: 'Cabelo, unhas e estética.' },
  },
  restaurante: {
    schedule: { label: 'Reservar mesa', askPartySize: true, askNotes: true },
    form: { label: 'Fazer pedido', questions: [['O que você gostaria de pedir?', 'text'], ['Endereço de entrega', 'text'], ['Forma de pagamento?', 'text']], done: 'Pedido recebido! Já vamos confirmar.' },
    info: { label: 'Ver cardápio', text: 'Nosso cardápio: (cole o link aqui)' },
  },
  clinica: {
    schedule: { label: 'Marcar consulta' },
    form: { label: 'Cadastro de paciente', questions: [['Nome completo', 'name'], ['CPF', 'cpf'], ['Data de nascimento', 'date']], done: 'Cadastro recebido!' },
    info: { label: 'Convênios', text: 'Atendemos os convênios: ...' },
  },
  seguradora: {
    schedule: { label: 'Agendar vistoria', askResource: false },
    form: { label: 'Pedir cotação', questions: [['Seu nome completo', 'name'], ['CPF', 'cpf'], ['O que deseja segurar?', 'text']], done: 'Recebemos! Um corretor retorna em até 1 dia útil.' },
    info: { label: 'Informações', text: 'Escreva aqui as informações.' },
  },
  outro: {
    schedule: { label: 'Agendar' },
    form: { label: 'Deixar seus dados', questions: [['Qual o seu nome?', 'name'], ['Como podemos ajudar?', 'text']], done: 'Obrigado! Retornaremos em breve.' },
    info: { label: 'Informações', text: 'Escreva aqui as informações que seus clientes mais perguntam.' },
  },
};
export const segmentCtx = (segment?: string) => CTX[segment ?? ''] ?? CTX.outro!;

import type { IconName } from '../components/icons';

export interface ActionCard {
  type: StepType;
  icon: IconName;
  title: string;
  description: string;
  defaultLabel: string;
  make: () => Step;
}

/** Cartões do "O que acontece quando o cliente escolher esta opção?" */
export function actionCards(segment: string | undefined, resourceLabel: string): ActionCard[] {
  const c = segmentCtx(segment);
  const who = resourceLabel.toLowerCase();
  return [
    {
      type: 'schedule',
      icon: 'calendarCheck',
      title: c.schedule.label,
      description: `O cliente escolhe o serviço, ${c.schedule.askResource === false ? '' : `o ${who}, `}o dia e o horário. Vai direto para a sua agenda.`,
      defaultLabel: c.schedule.label,
      make: () => ({ type: 'schedule', id: newId(), serviceId: null, askResource: c.schedule.askResource ?? true, askPartySize: c.schedule.askPartySize, askNotes: c.schedule.askNotes }),
    },
    {
      type: 'menu',
      icon: 'folder',
      title: 'Mostrar mais opções',
      description: 'Abre outro menu, com outras opções dentro. Ex.: "Cabelo", "Unhas", "Estética".',
      defaultLabel: 'Mais opções',
      make: () => ({ type: 'menu', id: newId(), text: 'Escolha uma opção:', options: [] }),
    },
    {
      type: 'message',
      icon: 'message',
      title: 'Responder com uma mensagem',
      description: 'Endereço, preços, horário de funcionamento, link do cardápio...',
      defaultLabel: c.info.label,
      make: () => ({ type: 'message', id: newId(), text: c.info.text, then: 'back' }),
    },
    {
      type: 'form',
      icon: 'form',
      title: 'Fazer perguntas',
      description: 'Pergunta nome, CPF, pedido... e guarda as respostas em "Respostas recebidas".',
      defaultLabel: c.form.label,
      make: () => ({ type: 'form', id: newId(), questions: c.form.questions.map(([label, kind]) => ({ id: newId(), label, kind })), doneText: c.form.done, notifyTeam: true }),
    },
    {
      type: 'appointments',
      icon: 'calendarDays',
      title: 'Ver ou cancelar agendamentos',
      description: 'Mostra os horários marcados do cliente e deixa cancelar.',
      defaultLabel: segment === 'restaurante' ? 'Minhas reservas' : 'Meus agendamentos',
      make: () => ({ type: 'appointments', id: newId() }),
    },
    {
      type: 'human',
      icon: 'human',
      title: 'Falar com uma pessoa',
      description: 'O robô para de responder e você atende pela tela "Conversas".',
      defaultLabel: 'Falar com atendente',
      make: () => ({ type: 'human', id: newId(), text: 'Certo! Uma pessoa da equipe vai te responder em instantes.' }),
    },
    {
      type: 'end',
      icon: 'end',
      title: 'Encerrar a conversa',
      description: 'Manda uma despedida e encerra.',
      defaultLabel: 'Encerrar',
      make: () => ({ type: 'end', id: newId(), text: 'Obrigado pelo contato! Até logo.' }),
    },
  ];
}

export const stepInfo = (type: StepType, segment: string | undefined, resourceLabel: string) => actionCards(segment, resourceLabel).find((c) => c.type === type)!;

/** Menu no caminho de opções (drill-down). Caminho vazio = menu principal. */
export function menuAt(flow: BuilderFlow, path: string[]): MenuStep {
  let m: MenuStep = flow.menu;
  for (const id of path) {
    const o = m.options.find((x) => x.id === id);
    if (!o || o.step.type !== 'menu') break;
    m = o.step;
  }
  return m;
}

/** Nomes do caminho para o "Menu principal › Agendar › ..." */
export function pathLabels(flow: BuilderFlow, path: string[]): string[] {
  const out: string[] = [];
  let m: MenuStep = flow.menu;
  for (const id of path) {
    const o = m.options.find((x) => x.id === id);
    if (!o || o.step.type !== 'menu') break;
    out.push(o.label || 'Sem nome');
    m = o.step;
  }
  return out;
}

export interface Problem { path: string[]; where: string; message: string }

/** Validação em linguagem simples, antes de mandar para o servidor. */
export function findProblems(flow: BuilderFlow, allowed: { images: boolean; forms: boolean; plan?: string } = { images: true, forms: true }): Problem[] {
  const out: Problem[] = [];
  const upTo = allowed.plan ?? 'Profissional';
  const walk = (m: MenuStep, path: string[], names: string[]) => {
    const where = ['Menu principal', ...names].join(' › ');
    if (!allowed.images && m.image) out.push({ path, where, message: `A capa tem foto, e fotos fazem parte do plano ${upTo}. Tire a foto ou mude de plano.` });
    if (!m.text.trim()) out.push({ path, where, message: 'Falta o texto que aparece antes das opções.' });
    if (m.options.length === 0) out.push({ path, where, message: 'Este menu ainda não tem nenhuma opção.' });
    if (m.options.length > 10) out.push({ path, where, message: 'Use no máximo 10 opções (fica difícil de ler no celular).' });
    for (const o of m.options) {
      const w = `${where} › ${o.label || 'opção sem nome'}`;
      if (!o.label.trim()) out.push({ path, where, message: 'Tem uma opção sem nome.' });
      if (!allowed.images && o.image) out.push({ path, where: w, message: `Esta opção tem foto, e fotos fazem parte do plano ${upTo}. Tire a foto ou mude de plano.` });
      const s = o.step;
      if (!allowed.images && s.type === 'message' && s.image) out.push({ path, where: w, message: `A mensagem tem foto, e fotos fazem parte do plano ${upTo}.` });
      if (!allowed.forms && s.type === 'form') out.push({ path, where: w, message: `Formulários fazem parte do plano ${upTo}. Troque o que esta opção faz ou mude de plano.` });
      if (s.type === 'menu') walk(s, [...path, o.id], [...names, o.label || 'Sem nome']);
      if (s.type === 'message' && !s.text.trim()) out.push({ path, where: w, message: 'A mensagem está vazia.' });
      if (s.type === 'schedule' && s.questions?.some((q) => !q.label.trim())) out.push({ path, where: w, message: 'No agendamento, tem uma pergunta sem texto.' });
      if (s.type === 'form' && s.questions.length === 0) out.push({ path, where: w, message: 'Adicione pelo menos uma pergunta.' });
      if (s.type === 'form' && s.questions.some((q) => !q.label.trim())) out.push({ path, where: w, message: 'Tem uma pergunta sem texto.' });
      if (s.type === 'form' && !s.doneText.trim()) out.push({ path, where: w, message: 'Falta a mensagem final (depois das perguntas).' });
      if (s.type === 'end' && !s.text.trim()) out.push({ path, where: w, message: 'Falta a mensagem de despedida.' });
    }
  };
  walk(flow.menu, [], []);
  return out;
}

const KEYCAPS = [...Array.from({ length: 10 }, (_, d) => `${d}\uFE0F\u20E3`), '\u{1F51F}'];
/** Número como o cliente vê no WhatsApp: "*1.*" (negrito, padrão) ou keycap (opcional). */
export function optionNumber(n: number, style: BuilderFlow['numberStyle'] = 'plain', total = 1): string {
  if (style === 'emoji' && total <= 10) return KEYCAPS[n] ?? `*${n}.*`;
  return `*${n}.*`;
}

/**
 * Marcadores que a pessoa vê no editor e o que o motor recebe. Serviços, endereço e horário são preenchidos pela API
 * com o que está cadastrado agora: o robô nunca mostra dado de exemplo.
 */
export const TOKENS = [
  { shown: '[nome do cliente]', code: '{{contact.name|cliente}}', re: /\{\{\s*contact\.name\s*(?:\|[^}]*)?\}\}/g, button: 'nome do cliente' },
  { shown: '[serviços e preços]', code: '{{servicos}}', re: /\{\{\s*servicos\s*\}\}/g, button: 'serviços e preços' },
  { shown: '[endereço]', code: '{{endereco}}', re: /\{\{\s*endereco\s*\}\}/g, button: 'endereço' },
  { shown: '[horário de funcionamento]', code: '{{horario}}', re: /\{\{\s*horario\s*\}\}/g, button: 'horário de funcionamento' },
] as const;

export type PreviewVars = Partial<Record<'servicos' | 'endereco' | 'horario', string>>;

/** Mostra o texto como o cliente vai ver: nome de exemplo e os dados do negócio no lugar das variáveis. */
export function previewText(text: string, vars: PreviewVars = {}, sample = { name: 'Ana' }): string {
  return text
    .replace(TOKENS[0].re, sample.name)
    .replace(TOKENS[1].re, vars.servicos ?? '…')
    .replace(TOKENS[2].re, vars.endereco ?? '…')
    .replace(TOKENS[3].re, vars.horario ?? '…')
    .replace(/\{\{[^}]*\}\}/g, '…');
}

/** O usuário leigo vê "[nome do cliente]"; o motor recebe {{contact.name|cliente}}. */
export const NAME_TOKEN = '[nome do cliente]';
export const toEditable = (t: string) => TOKENS.reduce((acc, k) => acc.replace(k.re, k.shown), t);
export const fromEditable = (t: string) => TOKENS.reduce((acc, k) => acc.split(k.shown).join(k.code), t);

/** Textos de exemplo dos modelos antigos (endereço inventado, link de exemplo) que não podem chegar ao cliente. */
export const SAMPLE_TEXT = /Rua Exemplo|Av\. Exemplo|exemplo\.com|Escreva aqui as informações/i;

/** Troca os textos de exemplo pelos dados reais do negócio (endereço e horário, ou um convite para falar com a equipe). */
export function replaceSampleText(flow: BuilderFlow): BuilderFlow {
  const fix = (step: Step): Step => {
    if (step.type === 'menu') return { ...step, options: step.options.map((o) => ({ ...o, step: fix(o.step) })) };
    if (step.type === 'message' && SAMPLE_TEXT.test(step.text)) {
      return { ...step, text: /exemplo\.com/i.test(step.text) ? 'Para receber o cardápio do dia, fale com a nossa equipe: digite *atendente*.' : '{{endereco}}\n{{horario}}' };
    }
    return step;
  };
  return { ...flow, menu: fix(flow.menu) as MenuStep };
}

export function hasSampleText(flow: BuilderFlow): boolean {
  return SAMPLE_TEXT.test(JSON.stringify(flow));
}
