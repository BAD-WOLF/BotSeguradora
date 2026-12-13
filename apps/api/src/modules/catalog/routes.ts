import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate, requireRole } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { assertFeature, assertWithinLimit } from '../billing/plans.js';
import { assertMediaOwned } from '../media/service.js';

/** foto: imagem enviada (media:<id>) ou URL https */
const Image = z.string().regex(/^(media:[0-9a-fA-F-]{36}|https:\/\/\S+)$/).max(2000).nullable().optional();

// duração: fixa, de tanto a tanto (a agenda reserva o maior tempo) ou nenhuma (a agenda segura durationMin)
const Service = z.object({
  key: z.string().regex(/^[a-z0-9_-]+$/).max(40).nullable().optional(),
  name: z.string().min(1).max(80),
  description: z.string().max(500).nullable().optional(),
  image: Image,
  durationMode: z.enum(['fixed', 'range', 'none']).default('fixed'),
  durationMin: z.number().int().min(5).max(1440),
  durationMaxMin: z.number().int().min(5).max(1440).nullable().optional(),
  bufferMin: z.number().int().min(0).max(240).default(0),
  priceCents: z.number().int().min(0).nullable().optional(),
  active: z.boolean().default(true),
  sort: z.number().int().default(0),
});
const checkDuration = <T extends { durationMode?: string; durationMin?: number; durationMaxMin?: number | null }>(s: T) => {
  if (s.durationMode === 'range' && !(s.durationMaxMin && s.durationMin && s.durationMaxMin > s.durationMin))
    throw badRequest('Na duração "de ... a ...", o segundo tempo precisa ser maior que o primeiro');
  if (s.durationMode && s.durationMode !== 'range') s.durationMaxMin = null;
  return s;
};
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Resource = z.object({
  name: z.string().min(1).max(80),
  kind: z.string().max(30).default('professional'),
  capacity: z.number().int().min(1).nullable().optional(),
  image: Image,
  googleCalendarId: z.string().max(200).nullable().optional(),
  active: z.boolean().default(true),
  sort: z.number().int().default(0),
  serviceIds: z.array(z.string().uuid()).optional(),
  availability: z.array(z.object({ weekday: z.number().int().min(0).max(6), start: HHMM, end: HHMM })).optional(),
});
const TimeOff = z.object({
  resourceId: z.string().uuid().nullable().optional(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  reason: z.string().max(200).optional(),
});

export default async function catalogRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  const admin = { preHandler: requireRole('owner', 'admin') };

  // ---------- serviços ----------
  app.get('/services', docs({ tags: ['catálogo'], summary: 'Serviços' }), async (req) =>
    db.select().from(schema.services).where(eq(schema.services.tenantId, req.auth.tenantId)).orderBy(asc(schema.services.sort), asc(schema.services.name)),
  );
  app.post('/services', { ...admin, ...docs({ tags: ['catálogo'], summary: 'Criar serviço', body: Service }) }, async (req, reply) => {
    const body = checkDuration(parse(Service, req.body));
    if (body.image) await assertFeature(req.auth.tenantId, 'images');
    await assertMediaOwned(req.auth.tenantId, body);
    const [s] = await db.insert(schema.services).values({ ...body, tenantId: req.auth.tenantId }).returning();
    reply.code(201);
    return s;
  });
  app.patch('/services/:id', { ...admin, ...docs({ tags: ['catálogo'], summary: 'Editar serviço', params: IdParams, body: Service.partial() }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    const body = checkDuration(parse(Service.partial(), req.body));
    if (body.image) await assertFeature(req.auth.tenantId, 'images');
    await assertMediaOwned(req.auth.tenantId, body);
    const [s] = await db.update(schema.services).set(body).where(and(eq(schema.services.id, id), eq(schema.services.tenantId, req.auth.tenantId))).returning();
    if (!s) throw notFound('Serviço');
    return s;
  });
  app.delete('/services/:id', { ...admin, ...docs({ tags: ['catálogo'], summary: 'Desativar serviço', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    // desativa em vez de apagar para preservar o histórico de agendamentos
    await db.update(schema.services).set({ active: false }).where(and(eq(schema.services.id, id), eq(schema.services.tenantId, req.auth.tenantId)));
    return { ok: true };
  });

  // ---------- recursos (profissionais / mesas / salas) ----------
  app.get('/resources', docs({ tags: ['catálogo'], summary: 'Recursos com serviços e expediente' }), async (req) => {
    const list = await db.select().from(schema.resources).where(eq(schema.resources.tenantId, req.auth.tenantId)).orderBy(asc(schema.resources.sort), asc(schema.resources.name));
    const ids = list.map((r) => r.id);
    if (!ids.length) return [];
    const [links, rules] = await Promise.all([
      db.select().from(schema.resourceServices).where(inArray(schema.resourceServices.resourceId, ids)),
      db.select().from(schema.availabilityRules).where(inArray(schema.availabilityRules.resourceId, ids)),
    ]);
    return list.map((r) => ({
      ...r,
      serviceIds: links.filter((l) => l.resourceId === r.id).map((l) => l.serviceId),
      availability: rules.filter((x) => x.resourceId === r.id).map(({ weekday, start, end }) => ({ weekday, start, end })),
    }));
  });

  async function saveRelations(tenantId: string, resourceId: string, b: Partial<z.infer<typeof Resource>>) {
    if (b.serviceIds) {
      await db.delete(schema.resourceServices).where(eq(schema.resourceServices.resourceId, resourceId));
      if (b.serviceIds.length) {
        const owned = await db.select({ id: schema.services.id }).from(schema.services).where(and(eq(schema.services.tenantId, tenantId), inArray(schema.services.id, b.serviceIds)));
        if (owned.length) await db.insert(schema.resourceServices).values(owned.map((s) => ({ resourceId, serviceId: s.id })));
      }
    }
    if (b.availability) {
      await db.delete(schema.availabilityRules).where(eq(schema.availabilityRules.resourceId, resourceId));
      const valid = b.availability.filter((a) => a.end > a.start);
      if (valid.length) await db.insert(schema.availabilityRules).values(valid.map((a) => ({ ...a, tenantId, resourceId })));
    }
  }

  app.post('/resources', { ...admin, ...docs({ tags: ['catálogo'], summary: 'Criar recurso', body: Resource }) }, async (req, reply) => {
    const { serviceIds, availability, ...b } = parse(Resource, req.body);
    if (b.image) await assertFeature(req.auth.tenantId, 'images');
    await assertMediaOwned(req.auth.tenantId, b);
    await assertWithinLimit(req.auth.tenantId, 'resources');
    const [r] = await db.insert(schema.resources).values({ ...b, tenantId: req.auth.tenantId }).returning();
    await saveRelations(req.auth.tenantId, r!.id, { serviceIds, availability });
    reply.code(201);
    return r;
  });
  app.patch('/resources/:id', { ...admin, ...docs({ tags: ['catálogo'], summary: 'Editar recurso', params: IdParams, body: Resource.partial() }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    const { serviceIds, availability, ...b } = parse(Resource.partial(), req.body);
    if (b.image) await assertFeature(req.auth.tenantId, 'images');
    await assertMediaOwned(req.auth.tenantId, b);
    const [r] = Object.keys(b).length
      ? await db.update(schema.resources).set(b).where(and(eq(schema.resources.id, id), eq(schema.resources.tenantId, req.auth.tenantId))).returning()
      : await db.select().from(schema.resources).where(and(eq(schema.resources.id, id), eq(schema.resources.tenantId, req.auth.tenantId)));
    if (!r) throw notFound('Recurso');
    await saveRelations(req.auth.tenantId, id, { serviceIds, availability });
    return r;
  });
  app.delete('/resources/:id', { ...admin, ...docs({ tags: ['catálogo'], summary: 'Desativar recurso', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    await db.update(schema.resources).set({ active: false }).where(and(eq(schema.resources.id, id), eq(schema.resources.tenantId, req.auth.tenantId)));
    return { ok: true };
  });

  // ---------- folgas / feriados ----------
  app.get('/time-off', docs({ tags: ['catálogo'], summary: 'Folgas e bloqueios' }), async (req) =>
    db.select().from(schema.timeOff).where(eq(schema.timeOff.tenantId, req.auth.tenantId)).orderBy(asc(schema.timeOff.startsAt)),
  );
  app.post('/time-off', { ...admin, ...docs({ tags: ['catálogo'], summary: 'Bloquear período', body: TimeOff }) }, async (req, reply) => {
    const b = parse(TimeOff, req.body);
    if (b.resourceId) {
      const [r] = await db.select({ id: schema.resources.id }).from(schema.resources).where(and(eq(schema.resources.id, b.resourceId), eq(schema.resources.tenantId, req.auth.tenantId)));
      if (!r) throw notFound('Recurso');
    }
    const [t] = await db
      .insert(schema.timeOff)
      .values({ tenantId: req.auth.tenantId, resourceId: b.resourceId ?? null, startsAt: new Date(b.startsAt), endsAt: new Date(b.endsAt), reason: b.reason })
      .returning();
    reply.code(201);
    return t;
  });
  app.delete('/time-off/:id', { ...admin, ...docs({ tags: ['catálogo'], summary: 'Remover bloqueio', params: IdParams }) }, async (req) => {
    const { id } = parse(IdParams, req.params);
    await db.delete(schema.timeOff).where(and(eq(schema.timeOff.id, id), eq(schema.timeOff.tenantId, req.auth.tenantId)));
    return { ok: true };
  });
}
