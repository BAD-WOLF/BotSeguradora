import { count, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, invalidateTenantStatus, requireSuperAdmin } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { audit } from '../../lib/audit.js';
import { getUsage, PLANS, type PlanId } from '../billing/plans.js';

/** Painel do dono do SaaS (você): gerencia todas as empresas clientes. */
export default async function adminRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requireSuperAdmin);

  app.get('/admin/tenants', docs({ tags: ['admin'], summary: 'Todas as empresas' }), async () => {
    const rows = await db.select().from(schema.tenants).orderBy(desc(schema.tenants.createdAt));
    const inst = await db.select({ tenantId: schema.waInstances.tenantId, n: count() }).from(schema.waInstances).groupBy(schema.waInstances.tenantId);
    const map = new Map(inst.map((i) => [i.tenantId, i.n]));
    return rows.map((t) => ({ ...t, instances: map.get(t.id) ?? 0 }));
  });

  app.get('/admin/tenants/:id/usage', docs({ tags: ['admin'], summary: 'Uso da empresa', params: IdParams }), async (req) => getUsage(parse(IdParams, req.params).id));

  const Patch = z.object({
    plan: z.enum(Object.keys(PLANS) as [PlanId, ...PlanId[]]).optional(),
    status: z.enum(['active', 'past_due', 'suspended', 'cancelled']).optional(),
    trialEndsAt: z.string().datetime({ offset: true }).nullable().optional(),
  });
  app.patch('/admin/tenants/:id', docs({ tags: ['admin'], summary: 'Alterar plano/status', params: IdParams, body: Patch }), async (req) => {
    const { id } = parse(IdParams, req.params);
    const b = parse(Patch, req.body);
    const [t] = await db
      .update(schema.tenants)
      .set({ ...(b.plan ? { plan: b.plan } : {}), ...(b.status ? { status: b.status } : {}), ...(b.trialEndsAt !== undefined ? { trialEndsAt: b.trialEndsAt ? new Date(b.trialEndsAt) : null } : {}) })
      .where(eq(schema.tenants.id, id))
      .returning();
    await invalidateTenantStatus(id);
    await audit(id, req.auth.userId, 'admin.tenant.update', b);
    return t;
  });
}
