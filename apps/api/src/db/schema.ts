import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' });

export const planEnum = pgEnum('plan', ['trial', 'starter', 'pro', 'business', 'enterprise']);
export const tenantStatusEnum = pgEnum('tenant_status', ['active', 'past_due', 'suspended', 'cancelled']);
export const roleEnum = pgEnum('role', ['owner', 'admin', 'agent']);
export const waStatusEnum = pgEnum('wa_status', ['disconnected', 'connecting', 'qr', 'connected', 'logged_out', 'replaced']);
export const convStatusEnum = pgEnum('conversation_status', ['bot', 'human', 'closed']);
export const apptStatusEnum = pgEnum('appointment_status', ['pending', 'confirmed', 'cancelled', 'completed', 'no_show']);
export const apptSourceEnum = pgEnum('appointment_source', ['whatsapp', 'panel', 'api']);
export const directionEnum = pgEnum('direction', ['in', 'out']);

export interface TenantSettings {
  /** rótulo do recurso no painel/bot: "Profissional", "Mesa", "Sala"... */
  resourceLabel?: string;
  /** segmento do negócio (barbearia, salao, restaurante, clinica, seguradora, outro): adapta textos e modelos */
  segment?: string;
  /** passos do primeiro acesso que a pessoa marcou como concluídos/dispensados */
  onboardingDismissed?: boolean;
  /** o assistente do primeiro acesso foi concluído */
  setupDone?: boolean;
  /** endereço mostrado pelo robô ({{endereco}}) */
  address?: string;
  /** horário de funcionamento (0 = domingo), mostrado pelo robô ({{horario}}) e base do expediente de quem atende */
  openingHours?: { weekday: number; start: string; end: string }[];
  slotStepMin?: number;
  minNoticeMin?: number;
  maxDaysAhead?: number;
  /** minutos antes do horário para enviar lembretes */
  reminderOffsetsMin?: number[];
  reminderTemplate?: string;
  /** agendamento criado pelo bot já nasce confirmado? */
  autoConfirm?: boolean;
  /** número que recebe alertas (handoff, novos agendamentos) */
  notifyPhone?: string;
}

export const tenants = pgTable('tenants', {
  id: id(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  plan: planEnum('plan').notNull().default('trial'),
  status: tenantStatusEnum('status').notNull().default('active'),
  timezone: text('timezone').notNull().default('America/Sao_Paulo'),
  settings: jsonb('settings').$type<TenantSettings>().notNull().default({}),
  trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
  billingCustomerId: text('billing_customer_id'),
  /** dados de quem paga (nome, CPF/CNPJ, e-mail, telefone, forma de pagamento), criptografados */
  billingProfile: text('billing_profile'),
  /** monthly | yearly */
  billingInterval: text('billing_interval'),
  currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
  /** troca de plano/ciclo agendada para a próxima renovação (descer de plano, mensal <-> anual) */
  pendingPlan: planEnum('pending_plan'),
  pendingInterval: text('pending_interval'),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  /** fatura de renovação vencida desde (suspende depois de BILLING_SUSPEND_AFTER_DAYS) */
  pastDueSince: timestamp('past_due_since', { withTimezone: true }),
  /** por que está suspensa ou cancelada: 'overdue' (atraso), 'cancelled' (fim da assinatura) ou 'admin' (o dono do SaaS); pagamento só reativa as duas primeiras */
  suspensionReason: text('suspension_reason'),
  /** conta cortesia: renova sem cobrar */
  billingExempt: boolean('billing_exempt').notNull().default(false),
  /** quando o dono confirmou o número de WhatsApp (sem isso, o teste grátis não conecta WhatsApp) */
  phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
  /** número que liberou o teste grátis: um teste grátis por número (único entre as empresas) */
  trialPhone: text('trial_phone').unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const users = pgTable('users', {
  id: id(),
  tenantId: tenantId(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  /** forma canônica do Gmail (sem pontos, minúsculas): impede contas repetidas com o mesmo e-mail */
  emailCanonical: text('email_canonical').unique(),
  /** só depois de confirmar o e-mail a pessoa usa o painel */
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  /** WhatsApp/celular da pessoa, só dígitos com DDI (ex.: 5571999990000) */
  phone: text('phone'),
  passwordHash: text('password_hash').notNull(),
  role: roleEnum('role').notNull().default('agent'),
  isSuperAdmin: boolean('is_super_admin').notNull().default(false),
  active: boolean('active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  /** quando a pessoa terminou o guia "Como usar" (no primeiro acesso ela é levada até ele) */
  guideSeenAt: timestamp('guide_seen_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/** Links enviados por e-mail: confirmação de e-mail e redefinição de senha (guardamos só o hash). */
export const emailTokens = pgTable(
  'email_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'verify' | 'reset'>().notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('email_tokens_user_idx').on(t.userId, t.kind)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    /** sessão aberta pelo Admin do SaaS na conta de um cliente ("Entrar na conta"): quem entrou */
    impersonatorId: uuid('impersonator_id').references((): AnyPgColumn => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [index('refresh_user_idx').on(t.userId)],
);

export const apiKeys = pgTable('api_keys', {
  id: id(),
  tenantId: tenantId(),
  name: text('name').notNull(),
  prefix: text('prefix').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const flows = pgTable(
  'flows',
  {
    id: id(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    format: text('format').$type<'yaml' | 'json' | 'builder'>().notNull().default('yaml'),
    source: text('source').notNull(),
    compiled: jsonb('compiled').notNull(),
    version: integer('version').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('flows_tenant_idx').on(t.tenantId)],
);

export const waInstances = pgTable(
  'wa_instances',
  {
    id: id(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    phone: text('phone'),
    status: waStatusEnum('status').notNull().default('disconnected'),
    /** se o gateway deve manter a conexão ativa (false após logout/desligar) */
    enabled: boolean('enabled').notNull().default(true),
    flowId: uuid('flow_id').references(() => flows.id, { onDelete: 'set null' }),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('wa_instances_tenant_idx').on(t.tenantId)],
);

/** Estado de autenticação do Baileys (creds + chaves Signal), criptografado. */
export const waAuth = pgTable(
  'wa_auth',
  {
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => waInstances.id, { onDelete: 'cascade' }),
    category: text('category').notNull(),
    keyId: text('key_id').notNull(),
    value: text('value').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.instanceId, t.category, t.keyId] })],
);

export const contacts = pgTable(
  'contacts',
  {
    id: id(),
    tenantId: tenantId(),
    jid: text('jid').notNull(),
    phone: text('phone'),
    name: text('name'),
    email: text('email'),
    optOut: boolean('opt_out').notNull().default(false),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    fields: jsonb('fields').$type<Record<string, unknown>>().notNull().default({}),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('contacts_tenant_jid_uq').on(t.tenantId, t.jid), index('contacts_phone_idx').on(t.tenantId, t.phone)],
);

export const conversations = pgTable(
  'conversations',
  {
    id: id(),
    tenantId: tenantId(),
    instanceId: uuid('instance_id')
      .notNull()
      .references(() => waInstances.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    status: convStatusEnum('status').notNull().default('bot'),
    /** estado da sessão do motor de fluxos */
    state: jsonb('state'),
    /** agendamento aguardando confirmação via lembrete */
    pendingConfirmationId: uuid('pending_confirmation_id'),
    assignedUserId: uuid('assigned_user_id').references(() => users.id, { onDelete: 'set null' }),
    unread: integer('unread').notNull().default(0),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('conv_instance_contact_uq').on(t.instanceId, t.contactId), index('conv_tenant_idx').on(t.tenantId, t.status)],
);

/** Imagens enviadas pelo painel/API (fotos de opções, capas de menu, serviços, profissionais). */
export const media = pgTable(
  'media',
  {
    id: id(),
    tenantId: tenantId(),
    /** chave no armazenamento (disco local ou S3) */
    storageKey: text('storage_key').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    width: integer('width'),
    height: integer('height'),
    originalName: text('original_name'),
    createdAt: createdAt(),
  },
  (t) => [index('media_tenant_idx').on(t.tenantId, t.createdAt)],
);

export const messages = pgTable(
  'messages',
  {
    id: id(),
    tenantId: tenantId(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    direction: directionEnum('direction').notNull(),
    body: text('body').notNull(),
    waMessageId: text('wa_message_id'),
    /** imagem enviada junto (referência "media:<id>" ou URL) */
    image: text('image'),
    fromBot: boolean('from_bot').notNull().default(false),
    userId: uuid('user_id'),
    createdAt: createdAt(),
  },
  (t) => [index('messages_conv_idx').on(t.conversationId, t.createdAt)],
);

export const submissions = pgTable(
  'submissions',
  {
    id: id(),
    tenantId: tenantId(),
    flowId: uuid('flow_id').references(() => flows.id, { onDelete: 'set null' }),
    contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
    data: jsonb('data').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('submissions_tenant_idx').on(t.tenantId, t.createdAt)],
);

export const services = pgTable(
  'services',
  {
    id: id(),
    tenantId: tenantId(),
    /** chave estável usada nos fluxos (ex.: "reserva", "vistoria") */
    key: text('key'),
    name: text('name').notNull(),
    description: text('description'),
    /** foto mostrada na lista de serviços do robô */
    image: text('image'),
    /** fixed: sempre durationMin; range: de durationMin a durationMaxMin; none: o cliente não vê duração */
    durationMode: text('duration_mode').$type<'fixed' | 'range' | 'none'>().notNull().default('fixed'),
    /** fixed: a duração; range: o menor tempo; none: quanto a agenda segura para não marcar dois clientes juntos */
    durationMin: integer('duration_min').notNull().default(30),
    /** range: o maior tempo (é o que a agenda reserva) */
    durationMaxMin: integer('duration_max_min'),
    bufferMin: integer('buffer_min').notNull().default(0),
    priceCents: integer('price_cents'),
    active: boolean('active').notNull().default(true),
    sort: integer('sort').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('services_tenant_key_uq').on(t.tenantId, t.key)],
);

/** Recurso agendável: profissional, mesa/área, sala, veículo, vistoriador... */
export const resources = pgTable('resources', {
  id: id(),
  tenantId: tenantId(),
  name: text('name').notNull(),
  kind: text('kind').notNull().default('professional'),
  capacity: integer('capacity'),
  /** foto do profissional / da mesa */
  image: text('image'),
  googleCalendarId: text('google_calendar_id'),
  active: boolean('active').notNull().default(true),
  sort: integer('sort').notNull().default(0),
  createdAt: createdAt(),
});

export const resourceServices = pgTable(
  'resource_services',
  {
    resourceId: uuid('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.resourceId, t.serviceId] })],
);

export const availabilityRules = pgTable(
  'availability_rules',
  {
    id: id(),
    tenantId: tenantId(),
    resourceId: uuid('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'cascade' }),
    /** 0 = domingo ... 6 = sábado */
    weekday: integer('weekday').notNull(),
    start: text('start').notNull(),
    end: text('end').notNull(),
  },
  (t) => [index('avail_resource_idx').on(t.resourceId)],
);

export const timeOff = pgTable('time_off', {
  id: id(),
  tenantId: tenantId(),
  /** null = vale para todos os recursos (feriado, empresa fechada) */
  resourceId: uuid('resource_id').references(() => resources.id, { onDelete: 'cascade' }),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  reason: text('reason'),
});

export const appointments = pgTable(
  'appointments',
  {
    id: id(),
    tenantId: tenantId(),
    resourceId: uuid('resource_id')
      .notNull()
      .references(() => resources.id, { onDelete: 'restrict' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'restrict' }),
    contactId: uuid('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
    instanceId: uuid('instance_id').references(() => waInstances.id, { onDelete: 'set null' }),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    status: apptStatusEnum('status').notNull().default('confirmed'),
    source: apptSourceEnum('source').notNull().default('whatsapp'),
    partySize: integer('party_size'),
    customerName: text('customer_name'),
    notes: text('notes'),
    googleEventId: text('google_event_id'),
    /** respostas às perguntas que o negócio fez antes de confirmar (construtor: Agendar > Perguntas) */
    answers: jsonb('answers').$type<{ label: string; value: string }[]>(),
    /** quando alguém do painel viu este agendamento (vazio = novo, conta na bolinha da Agenda) */
    seenAt: timestamp('seen_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('appt_tenant_start_idx').on(t.tenantId, t.startsAt), index('appt_resource_idx').on(t.resourceId, t.startsAt)],
);

export const googleIntegrations = pgTable('google_integrations', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  email: text('email'),
  refreshTokenEnc: text('refresh_token_enc').notNull(),
  defaultCalendarId: text('default_calendar_id').notNull().default('primary'),
  createdAt: createdAt(),
});

export const webhooks = pgTable('webhooks', {
  id: id(),
  tenantId: tenantId(),
  url: text('url').notNull(),
  secret: text('secret').notNull(),
  events: jsonb('events').$type<string[]>().notNull().default([]),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: id(),
    tenantId: uuid('tenant_id'),
    userId: uuid('user_id'),
    action: text('action').notNull(),
    meta: jsonb('meta'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_tenant_idx').on(t.tenantId, t.createdAt)],
);

/** Faturas da assinatura: cada uma vira uma cobrança Pix (cobv) ou um boleto com Pix na Efí. */
export const invoices = pgTable(
  'invoices',
  {
    id: id(),
    tenantId: tenantId(),
    /** número sequencial, para o "VG000001A" que aparece para o cliente */
    seq: serial('seq').notNull(),
    number: text('number'),
    /** subscription (período do plano) | upgrade (diferença proporcional) */
    type: text('type').notNull(),
    plan: planEnum('plan').notNull(),
    billingInterval: text('billing_interval').notNull(),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    lines: jsonb('lines').$type<{ code: string; description: string; amountCents: number }[]>().notNull().default([]),
    /** open | paid | void */
    status: text('status').notNull().default('open'),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    /** efi | manual */
    provider: text('provider').notNull(),
    /** txid (Pix) ou charge_id (boleto) */
    providerReference: text('provider_reference'),
    providerStatus: text('provider_status'),
    /** pix_copia_e_cola, linha_digitavel, boleto_url, instructions */
    paymentDetails: jsonb('payment_details').$type<Record<string, string>>(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    amountPaidCents: integer('amount_paid_cents'),
    paymentMethod: text('payment_method'),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('invoices_tenant_idx').on(t.tenantId, t.createdAt),
    index('invoices_open_idx').on(t.status, t.dueDate),
    uniqueIndex('invoices_provider_ref_uq').on(t.provider, t.providerReference),
  ],
);

/** Configurações do dono da plataforma (credenciais da Efí por ambiente etc.), valores criptografados. */
export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  value: text('value'),
  updatedAt: updatedAt(),
});

/** Códigos de verificação do número (WhatsApp ou SMS). Guarda só o hash do código. */
export const phoneCodes = pgTable(
  'phone_codes',
  {
    id: id(),
    tenantId: tenantId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    channel: text('channel').$type<'whatsapp' | 'sms' | 'simulado'>().notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('phone_codes_user_idx').on(t.userId, t.createdAt), index('phone_codes_phone_idx').on(t.phone, t.createdAt)],
);

/** Cliente OAuth do Google próprio de uma empresa (opcional): configurado pela empresa ou pelo Admin do SaaS. */
export const googleClients = pgTable('google_clients', {
  tenantId: uuid('tenant_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  clientId: text('client_id').notNull(),
  clientSecretEnc: text('client_secret_enc').notNull(),
  updatedBy: uuid('updated_by'),
  updatedAt: updatedAt(),
});
