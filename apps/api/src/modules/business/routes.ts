import { and, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { AppError, badRequest } from '../../lib/errors.js';
import { docs, parse } from '../../http/zod.js';
import { audit } from '../../lib/audit.js';
import { PLANS } from '../billing/plans-data.js';
import { getPlan } from '../billing/plans.js';
import { businessVars, hasSampleText } from './info.js';
import { starterFor } from './starter.js';

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Setup = z.object({
  address: z.string().max(300).default(''),
  openingHours: z.array(z.object({ weekday: z.number().int().min(0).max(6), start: HHMM, end: HHMM })).min(1).max(28),
  services: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        durationMode: z.enum(['fixed', 'range', 'none']).default('fixed'),
        durationMin: z.number().int().min(5).max(1440),
        durationMaxMin: z.number().int().min(5).max(1440).nullable().optional(),
        priceCents: z.number().int().min(0).nullable(),
      }),
    )
    .max(30),
  people: z.array(z.string().trim().min(1).max(80)).max(50),
});

export default async function businessRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  // o que o robô mostra em {{servicos}}, {{endereco}} e {{horario}}, e se algum robô ainda tem texto de exemplo
  app.get('/business/info', docs({ tags: ['tenant'], summary: 'Variáveis do negócio usadas pelo robô e avisos' }), async (req) => {
    const vars = await businessVars(req.auth.tenantId);
    const flows = await db.select({ id: schema.flows.id, name: schema.flows.name, source: schema.flows.source }).from(schema.flows).where(eq(schema.flows.tenantId, req.auth.tenantId));
    return { vars, sampleTextIn: flows.filter((f) => hasSampleText(f.source)).map((f) => ({ id: f.id, name: f.name })) };
  });

  // assistente do primeiro acesso: sugestões do ramo (ou o que já está cadastrado)
  app.get('/onboarding', docs({ tags: ['tenant'], summary: 'Sugestões do assistente de primeiro acesso' }), async (req) => {
    const tenantId = req.auth.tenantId;
    const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId));
    const [me] = req.auth.userId ? await db.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, req.auth.userId)) : [];
    const services = await db.select().from(schema.services).where(eq(schema.services.tenantId, tenantId));
    const resources = await db.select({ name: schema.resources.name }).from(schema.resources).where(eq(schema.resources.tenantId, tenantId));
    const s = tenant!.settings ?? {};
    const st = starterFor(s.segment);
    const plan = await getPlan(tenantId);
    return {
      done: !!s.setupDone,
      segment: s.segment ?? 'outro',
      resourceLabel: s.resourceLabel ?? 'Profissional',
      address: s.address ?? '',
      openingHours: s.openingHours?.length ? s.openingHours : st.hours,
      services: services.length ? services.map((x) => ({ name: x.name, durationMode: x.durationMode, durationMin: x.durationMin, durationMaxMin: x.durationMaxMin, priceCents: x.priceCents })) : st.services,
      people: resources.length ? resources.map((r) => r.name) : (st.people ?? [me?.name?.split(' ')[0] ?? '']).filter(Boolean),
      maxPeople: plan.limits.resources,
    };
  });

  // grava tudo de uma vez: endereço, horário, serviços e quem atende (com o horário como expediente)
  app.post('/onboarding', { preHandler: requireRole('owner', 'admin'), ...docs({ tags: ['tenant'], summary: 'Conclui o assistente de primeiro acesso', body: Setup }) }, async (req) => {
    const tenantId = req.auth.tenantId;
    const b = parse(Setup, req.body);
    const hours = b.openingHours.filter((h) => h.end > h.start);
    if (!hours.length) throw new AppError(400, 'Informe pelo menos um dia com horário de abertura antes do fechamento.', 'bad_request');
    const plan = await getPlan(tenantId);
    const result = await db.transaction(async (tx) => {
      const [t] = await tx.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId));
      await tx
        .update(schema.tenants)
        .set({ settings: { ...(t!.settings ?? {}), address: b.address.trim(), openingHours: hours, setupDone: true } })
        .where(eq(schema.tenants.id, tenantId));

      const existingServices = await tx.select({ name: schema.services.name }).from(schema.services).where(eq(schema.services.tenantId, tenantId));
      const haveService = new Set(existingServices.map((x) => x.name.toLowerCase()));
      const newServices = b.services
        .filter((x) => !haveService.has(x.name.toLowerCase()))
        .map((x) => {
          if (x.durationMode === 'range' && !(x.durationMaxMin && x.durationMaxMin > x.durationMin))
            throw badRequest(`Em "${x.name}", o segundo tempo da duração precisa ser maior que o primeiro`);
          return { ...x, durationMaxMin: x.durationMode === 'range' ? x.durationMaxMin : null };
        });
      if (newServices.length) await tx.insert(schema.services).values(newServices.map((x, i) => ({ ...x, tenantId, sort: i })));

      const existing = await tx.select({ id: schema.resources.id, name: schema.resources.name }).from(schema.resources).where(eq(schema.resources.tenantId, tenantId));
      const byName = new Map(existing.map((r) => [r.name.toLowerCase(), r.id]));
      const names = [...new Set(b.people.map((p) => p.trim()).filter(Boolean))];
      const toCreate = names.filter((n) => !byName.has(n.toLowerCase()));
      if (existing.length + toCreate.length > plan.limits.resources) {
        throw new AppError(402, `O plano ${PLANS[plan.id].name} permite até ${plan.limits.resources} na equipe.`, 'plan_limit', { limit: 'resources', plan: plan.id });
      }
      const created = toCreate.length ? await tx.insert(schema.resources).values(toCreate.map((name, i) => ({ name, tenantId, sort: existing.length + i }))).returning({ id: schema.resources.id }) : [];
      // quem foi criado agora, ou quem já existia sem expediente, passa a trabalhar no horário de funcionamento
      const ids = [...created.map((r) => r.id), ...names.map((n) => byName.get(n.toLowerCase())).filter((x): x is string => !!x)];
      if (ids.length) {
        const withRules = await tx.select({ id: schema.availabilityRules.resourceId }).from(schema.availabilityRules).where(and(eq(schema.availabilityRules.tenantId, tenantId), inArray(schema.availabilityRules.resourceId, ids)));
        const has = new Set(withRules.map((r) => r.id));
        const rows = ids.filter((id) => !has.has(id)).flatMap((resourceId) => hours.map((h) => ({ ...h, tenantId, resourceId })));
        if (rows.length) await tx.insert(schema.availabilityRules).values(rows);
      }
      return { services: newServices.length, people: created.length };
    });
    await audit(tenantId, req.auth.userId, 'tenant.setup', result);
    return { ok: true, ...result, vars: await businessVars(tenantId) };
  });
}
