import { and, count, eq, sum } from 'drizzle-orm';
import { db, schema } from '../../db/client.js';
import { planLimit } from '../../lib/errors.js';
import { redis } from '../../lib/redis.js';

export type PlanId = 'trial' | 'starter' | 'pro' | 'business' | 'enterprise';

export interface PlanLimits {
  name: string;
  priceCents: number;
  instances: number;
  resources: number;
  users: number;
  flows: number;
  /** mensagens enviadas pelo bot/sistema por mês */
  monthlyMessages: number;
  /** espaço para imagens (MB) */
  storageMb: number;
  googleCalendar: boolean;
  apiAccess: boolean;
  webhooks: boolean;
}

/** Ajuste preços e limites à sua estratégia comercial. */
export const PLANS: Record<PlanId, PlanLimits> = {
  trial: { name: 'Teste grátis', priceCents: 0, instances: 1, resources: 3, users: 2, flows: 2, monthlyMessages: 1000, storageMb: 50, googleCalendar: true, apiAccess: false, webhooks: false },
  starter: { name: 'Starter', priceCents: 9900, instances: 1, resources: 3, users: 3, flows: 3, monthlyMessages: 5000, storageMb: 200, googleCalendar: true, apiAccess: false, webhooks: false },
  pro: { name: 'Pro', priceCents: 19900, instances: 3, resources: 15, users: 10, flows: 10, monthlyMessages: 30000, storageMb: 1000, googleCalendar: true, apiAccess: true, webhooks: true },
  business: { name: 'Business', priceCents: 49900, instances: 10, resources: 100, users: 50, flows: 50, monthlyMessages: 150000, storageMb: 5000, googleCalendar: true, apiAccess: true, webhooks: true },
  enterprise: { name: 'Enterprise', priceCents: 0, instances: 1000, resources: 10000, users: 1000, flows: 1000, monthlyMessages: 10_000_000, storageMb: 100000, googleCalendar: true, apiAccess: true, webhooks: true },
};

export async function getPlan(tenantId: string): Promise<{ id: PlanId; limits: PlanLimits; trialEndsAt: Date | null }> {
  const [t] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId));
  const id = (t?.plan ?? 'trial') as PlanId;
  return { id, limits: PLANS[id], trialEndsAt: t?.trialEndsAt ?? null };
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
    throw planLimit(`Limite do plano ${PLANS[id].name} atingido para ${what} (${limits[what]}). Faça upgrade.`);
  }
}

export async function assertFeature(tenantId: string, feature: 'apiAccess' | 'webhooks' | 'googleCalendar') {
  const { limits, id } = await getPlan(tenantId);
  if (!limits[feature]) throw planLimit(`Recurso não incluso no plano ${PLANS[id].name}. Faça upgrade.`);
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
