import { z } from 'zod';

/**
 * Especificação de um fluxo "polimórfico".
 * O mesmo motor atende barbearia, salão, restaurante, seguradora, delivery...
 * Tudo muda apenas pelo documento YAML/JSON.
 */

const NodeId = z.string().min(1).regex(/^[a-zA-Z0-9_.-]+$/, 'id de nó inválido (use letras, números, _ . -)');

export const ValidationSchema = z.object({
  type: z
    .enum(['text', 'number', 'integer', 'email', 'phone', 'cpf', 'cnpj', 'date', 'time', 'regex', 'yesno'])
    .default('text'),
  min: z.number().optional(),
  max: z.number().optional(),
  minLength: z.number().int().optional(),
  maxLength: z.number().int().optional(),
  pattern: z.string().optional(),
  /** para type=date: exige data futura (hoje incluso) */
  futureOnly: z.boolean().optional(),
  errorText: z.string().optional(),
});
export type Validation = z.infer<typeof ValidationSchema>;

/**
 * Referência de imagem: "media:<uuid>" (imagem enviada pelo painel/API, guardada pela plataforma)
 * ou uma URL https pública.
 */
export const ImageRef = z
  .string()
  .max(2000)
  .regex(/^(media:[0-9a-fA-F-]{36}|https:\/\/\S+)$/, 'imagem deve ser "media:<id>" ou uma URL https');

const Base = {
  /** texto livre de comentário, ignorado pelo motor */
  description: z.string().optional(),
};

export const MessageNode = z.object({
  ...Base,
  type: z.literal('message'),
  text: z.string(),
  /** envia como foto, com o texto na legenda */
  image: ImageRef.optional(),
  next: NodeId.optional(),
});

export const MenuOption = z.object({
  label: z.string(),
  next: NodeId,
  /** foto da opção: enviada antes do menu, com o número e o nome na legenda */
  image: ImageRef.optional(),
  /** palavras alternativas que também selecionam esta opção */
  aliases: z.array(z.string()).optional(),
  /** grava valores em vars ao escolher a opção */
  set: z.record(z.string(), z.unknown()).optional(),
});

export const MenuNode = z.object({
  ...Base,
  type: z.literal('menu'),
  text: z.string(),
  /** imagem de capa: o menu inteiro vai na legenda dela */
  image: ImageRef.optional(),
  options: z.array(MenuOption).min(1),
  /** variável que recebe o label escolhido */
  var: z.string().optional(),
  invalidText: z.string().optional(),
});

export const QuestionNode = z.object({
  ...Base,
  type: z.literal('question'),
  text: z.string(),
  var: z.string(),
  validate: ValidationSchema.optional(),
  /** o cliente pode pular ("pular", "não", "nada"): a variável fica com SKIPPED */
  optional: z.boolean().optional(),
  next: NodeId,
  maxRetries: z.number().int().min(0).default(3),
  onMaxRetries: NodeId.optional(),
});

/** Lista dinâmica: os itens vêm do host (serviços, profissionais, dias, horários, agendamentos...) */
export const ListNode = z.object({
  ...Base,
  type: z.literal('list'),
  text: z.string(),
  source: z.string(),
  /** parâmetros para a fonte; aceitam templates {{vars.x}} */
  params: z.record(z.string(), z.unknown()).optional(),
  var: z.string(),
  next: NodeId,
  emptyText: z.string().optional(),
  onEmpty: NodeId.optional(),
  invalidText: z.string().optional(),
  /** com um único item, escolhe sozinho e segue (não pergunta o óbvio) */
  autoSelectSingle: z.boolean().optional(),
});

export const ActionNode = z.object({
  ...Base,
  type: z.literal('action'),
  action: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
  /** variável que recebe o resultado da ação */
  var: z.string().optional(),
  successText: z.string().optional(),
  errorText: z.string().optional(),
  onSuccess: NodeId.optional(),
  onError: NodeId.optional(),
});

export const ConditionRule = z.object({
  var: z.string(),
  op: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'exists', 'empty', 'matches']),
  value: z.unknown().optional(),
  next: NodeId,
});

export const ConditionNode = z.object({
  ...Base,
  type: z.literal('condition'),
  rules: z.array(ConditionRule).min(1),
  else: NodeId,
});

export const HandoffNode = z.object({
  ...Base,
  type: z.literal('handoff'),
  text: z.string().optional(),
  /** fila/departamento opcional */
  queue: z.string().optional(),
});

export const EndNode = z.object({
  ...Base,
  type: z.literal('end'),
  text: z.string().optional(),
  /** salva as respostas coletadas (vars) como uma submissão */
  saveSubmission: z.boolean().optional(),
});

export const GotoNode = z.object({ ...Base, type: z.literal('goto'), next: NodeId });

export const FlowNode = z.discriminatedUnion('type', [
  MessageNode,
  MenuNode,
  QuestionNode,
  ListNode,
  ActionNode,
  ConditionNode,
  HandoffNode,
  EndNode,
  GotoNode,
]);
export type FlowNode = z.infer<typeof FlowNode>;

export const FlowSettings = z
  .object({
    timezone: z.string().default('America/Sao_Paulo'),
    sessionTimeoutMinutes: z.number().int().min(1).default(30),
    showBackOption: z.boolean().default(true),
    backLabel: z.string().default('Voltar'),
    /** plain: números em negrito (padrão, sóbrio); emoji: números em quadradinhos coloridos (keycaps) */
    numberStyle: z.enum(['plain', 'emoji']).default('plain'),
    invalidOptionText: z.string().default('Opção inválida. Responda com o número de uma das opções.'),
    timeoutText: z.string().optional(),
    keywords: z
      .object({
        menu: z.array(z.string()).default(['menu', 'inicio', 'início']),
        back: z.array(z.string()).default(['0', 'voltar']),
        exit: z.array(z.string()).default(['sair', 'encerrar']),
        human: z.array(z.string()).default(['atendente', 'humano']),
        optOut: z.array(z.string()).default(['parar', 'stop', 'descadastrar']),
      })
      .prefault({}),
    exitText: z.string().default('Atendimento encerrado. Quando precisar, é só mandar uma mensagem.'),
    optOutText: z.string().default('Pronto, você não receberá mais mensagens automáticas.'),
    /** nó que trata a palavra-chave "atendente"; se ausente, cria handoff padrão */
    humanNode: NodeId.optional(),
    /** ignora mensagens de grupos */
    ignoreGroups: z.boolean().default(true),
  })
  .prefault({});

export const FlowDocument = z
  .object({
    version: z.literal(1).default(1),
    name: z.string(),
    /** segmento só para catálogo/organização (barbearia, restaurante, seguradora...) */
    segment: z.string().optional(),
    settings: FlowSettings,
    variables: z.record(z.string(), z.unknown()).default({}),
    start: NodeId,
    nodes: z.record(NodeId, FlowNode),
  })
  .superRefine((doc, ctx) => {
    const ids = new Set(Object.keys(doc.nodes));
    const check = (target: string | undefined, path: (string | number)[]) => {
      if (target && !ids.has(target)) {
        ctx.addIssue({ code: 'custom', path, message: `nó "${target}" não existe` });
      }
    };
    check(doc.start, ['start']);
    check(doc.settings.humanNode, ['settings', 'humanNode']);
    for (const [id, n] of Object.entries(doc.nodes)) {
      const p = ['nodes', id];
      switch (n.type) {
        case 'message':
        case 'goto':
          check(n.next, [...p, 'next']);
          break;
        case 'menu':
          n.options.forEach((o, i) => check(o.next, [...p, 'options', i, 'next']));
          break;
        case 'question':
          check(n.next, [...p, 'next']);
          check(n.onMaxRetries, [...p, 'onMaxRetries']);
          break;
        case 'list':
          check(n.next, [...p, 'next']);
          check(n.onEmpty, [...p, 'onEmpty']);
          break;
        case 'action':
          check(n.onSuccess, [...p, 'onSuccess']);
          check(n.onError, [...p, 'onError']);
          break;
        case 'condition':
          n.rules.forEach((r, i) => check(r.next, [...p, 'rules', i, 'next']));
          check(n.else, [...p, 'else']);
          break;
        default:
          break;
      }
    }
  });

export type FlowDocument = z.infer<typeof FlowDocument>;
export type FlowDocumentInput = z.input<typeof FlowDocument>;
