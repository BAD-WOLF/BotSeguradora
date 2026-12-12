import { and, count, eq, sum } from 'drizzle-orm';
import { db, schema } from '../../db/client.js';
import { planLimit } from '../../lib/errors.js';
import { redis } from '../../lib/redis.js';

export type PlanId = 'trial' | 'starter' | 'pro' | 'business' | 'enterprise';

/** Recursos que ligam/desligam por plano. */
export type Feature = 'images' | 'reminders' | 'forms' | 'googleCalendar' | 'apiAccess' | 'webhooks';

export interface PlanLimits {
  name: string;
  /** para quem é, em uma linha (aparece no card do plano) */
  audience: string;
  priceCents: number;
  /** preço cobrado no ano (0 = sob consulta). Anual = 10 mensalidades (2 meses grátis). */
  yearlyCents: number;
  /** plano indicado na página de preços */
  recommended?: boolean;
  instances: number;
  resources: number;
  users: number;
  flows: number;
  /** mensagens enviadas pelo bot/sistema por mês */
  monthlyMessages: number;
  /** espaço para imagens (MB) */
  storageMb: number;
  /** fotos no menu do robô e nos serviços */
  images: boolean;
  /** lembrete automático antes do horário, com confirmação 1/2 */
  reminders: boolean;
  /** formulários: o robô faz perguntas e guarda as respostas */
  forms: boolean;
  googleCalendar: boolean;
  apiAccess: boolean;
  webhooks: boolean;
}

const yearly = (monthlyCents: number) => monthlyCents * 10;

/** Ajuste preços e limites à sua estratégia comercial. Os ids são internos; os nomes são o que o cliente vê. */
export const PLANS: Record<PlanId, PlanLimits> = {
  // o teste grátis mostra o produto completo (nível Profissional) para o cliente sentir o valor
  trial: { name: 'Teste grátis', audience: 'Tudo do Profissional por alguns dias', priceCents: 0, yearlyCents: 0, instances: 1, resources: 5, users: 3, flows: 3, monthlyMessages: 1000, storageMb: 100, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: false, webhooks: false },
  starter: { name: 'Essencial', audience: 'Para quem atende sozinho e quer parar de responder "tem horário?"', priceCents: 4990, yearlyCents: yearly(4990), instances: 1, resources: 2, users: 1, flows: 1, monthlyMessages: 1500, storageMb: 20, images: false, reminders: false, forms: false, googleCalendar: false, apiAccess: false, webhooks: false },
  pro: { name: 'Profissional', audience: 'Para negócios com equipe que querem menos faltas e agenda cheia', priceCents: 9990, yearlyCents: yearly(9990), recommended: true, instances: 1, resources: 6, users: 3, flows: 3, monthlyMessages: 6000, storageMb: 500, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: false, webhooks: false },
  business: { name: 'Equipe', audience: 'Para quem tem mais de um WhatsApp, várias unidades ou sistema próprio', priceCents: 19990, yearlyCents: yearly(19990), instances: 3, resources: 25, users: 10, flows: 10, monthlyMessages: 30000, storageMb: 2000, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: true, webhooks: true },
  enterprise: { name: 'Rede', audience: 'Franquias e redes: volume, contrato e atendimento dedicado', priceCents: 0, yearlyCents: 0, instances: 1000, resources: 10000, users: 1000, flows: 1000, monthlyMessages: 10_000_000, storageMb: 100000, images: true, reminders: true, forms: true, googleCalendar: true, apiAccess: true, webhooks: true },
};

/** Nome amigável de cada recurso (mensagens de erro e telas de upgrade). */
export const FEATURE_LABEL: Record<Feature, string> = {
  images: 'Fotos no robô',
  reminders: 'Lembretes automáticos',
  forms: 'Formulários',
  googleCalendar: 'Google Agenda',
  apiAccess: 'API para programadores',
  webhooks: 'Webhooks',
};

/** Menor plano pago que libera o recurso. */
export function cheapestPlanWith(feature: Feature): PlanId {
  const order: PlanId[] = ['starter', 'pro', 'business', 'enterprise'];
  return order.find((id) => PLANS[id][feature]) ?? 'enterprise';
}

type PlanInfo = { id: PlanId; limits: PlanLimits; trialEndsAt: Date | null };
/** cache curto: o gateway consulta o plano a cada mensagem enviada */
const planCache = new Map<string, { at: number; v: PlanInfo }>();

export async function getPlan(tenantId: string): Promise<PlanInfo> {
  const hit = planCache.get(tenantId);
  if (hit && Date.now() - hit.at < 15_000) return hit.v;
  const [t] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId));
  const id = ((t?.plan ?? 'trial') in PLANS ? (t?.plan ?? 'trial') : 'trial') as PlanId;
  const v = { id, limits: PLANS[id], trialEndsAt: t?.trialEndsAt ?? null };
  planCache.set(tenantId, { at: Date.now(), v });
  return v;
}

export function forgetPlan(tenantId: string) {
  planCache.delete(tenantId);
}

export async function hasFeature(tenantId: string, feature: Feature): Promise<boolean> {
  return (await getPlan(tenantId)).limits[feature];
}

const monthKey = (tenantId: string) => {
  const d = new Date();
  return `usage:msgs:${tenantId}:${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

export async function incrementMessageUsage(tenantId: string, n = 1): Promise<number> {
  const key = monthKey(tenantId);
  const v = await redis.incrby(key, n);
  if (v === n) await redis.expire(key, 60 * 60 * 24 * 40);
  return v;
}

export async function getMessageUsage(tenantId: string): Promise<number> {
  return Number((await redis.get(monthKey(tenantId))) ?? 0);
}

/** true se ainda pode enviar mensagens automáticas neste mês (e o trial não expirou) */
export async function canSendMessages(tenantId: string): Promise<boolean> {
  const { limits, id, trialEndsAt } = await getPlan(tenantId);
  if (id === 'trial' && trialEndsAt && trialEndsAt < new Date()) return false;
  return (await getMessageUsage(tenantId)) < limits.monthlyMessages;
}

type Countable = 'instances' | 'resources' | 'users' | 'flows';
const tables = {
  instances: schema.waInstances,
  resources: schema.resources,
  users: schema.users,
  flows: schema.flows,
} as const;

export async function assertWithinLimit(tenantId: string, what: Countable) {
  const { limits, id } = await getPlan(tenantId);
  const table = tables[what];
  const [row] = await db.select({ n: count() }).from(table).where(and(eq(table.tenantId, tenantId)));
  if ((row?.n ?? 0) >= limits[what]) {
    const label = { instances: 'números de WhatsApp', resources: 'profissionais/recursos', users: 'pessoas da equipe', flows: 'robôs' }[what];
    throw planLimit(`O plano ${PLANS[id].name} permite até ${limits[what]} ${label}. Mude de plano para adicionar mais.`, { limit: what, plan: id });
  }
}

export async function assertFeature(tenantId: string, feature: Feature) {
  const { limits, id } = await getPlan(tenantId);
  if (!limits[feature]) {
    const to = PLANS[cheapestPlanWith(feature)].name;
    throw planLimit(`${FEATURE_LABEL[feature]} não faz parte do plano ${PLANS[id].name}. Disponível a partir do ${to}.`, { feature, plan: id, upgradeTo: cheapestPlanWith(feature) });
  }
}

/** O que um fluxo usa que depende de plano. */
export function featuresUsedByFlow(flow: unknown): Feature[] {
  const used = new Set<Feature>();
  const walk = (o: unknown, key?: string) => {
    if (Array.isArray(o)) return o.forEach((x) => walk(x));
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'image' && typeof v === 'string' && v) used.add('images');
      if (k === 'saveSubmission' && v === true) used.add('forms');
      walk(v, k);
    }
    void key;
  };
  walk(flow);
  return [...used];
}

export async function assertFlowAllowed(tenantId: string, flow: unknown) {
  for (const f of featuresUsedByFlow(flow)) await assertFeature(tenantId, f);
}

export async function getUsage(tenantId: string) {
  const plan = await getPlan(tenantId);
  const counts: Record<string, number> = {};
  for (const [k, t] of Object.entries(tables)) {
    const [r] = await db.select({ n: count() }).from(t).where(eq(t.tenantId, tenantId));
    counts[k] = r?.n ?? 0;
  }
  counts.monthlyMessages = await getMessageUsage(tenantId);
  const [st] = await db.select({ total: sum(schema.media.size) }).from(schema.media).where(eq(schema.media.tenantId, tenantId));
  counts.storageMb = Math.round((Number(st?.total ?? 0) / 1024 / 1024) * 10) / 10;
  return { plan: plan.id, limits: plan.limits, trialEndsAt: plan.trialEndsAt, usage: counts };
}
