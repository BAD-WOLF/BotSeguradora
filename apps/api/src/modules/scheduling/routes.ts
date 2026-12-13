import { and, asc, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { authenticate } from '../../http/auth.js';
import { docs, IdParams, parse } from '../../http/zod.js';
import { availableDates, availableSlots, createAppointment, updateAppointment } from './service.js';

const SlotQuery = z.object({
  serviceId: z.string().uuid().optional(),
  serviceKey: z.string().optional(),
  resourceId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
const DatesQuery = SlotQuery.omit({ date: true }).extend({ days: z.coerce.number().int().min(1).max(60).default(14) });
const ListQuery = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  resourceId: z.string().uuid().optional(),
  status: z.enum(['pending', 'confirmed', 'cancelled', 'completed', 'no_show']).optional(),
});
const Create = z.object({
  serviceId: z.string().uuid().optional(),
  serviceKey: z.string().optional(),
  resourceId: z.string().optional(),
  start: z.string().datetime({ offset: true }),
  contactId: z.string().uuid().optional(),
  customerName: z.string().max(100).optional(),
  partySize: z.number().int().min(1).optional(),
  notes: z.string().max(500).optional(),
  answers: z.array(z.object({ label: z.string().min(1).max(200), value: z.string().max(1000) })).max(10).optional(),
  force: z.boolean().default(false),
});
const Update = z.object({
  status: z.enum(['pending', 'confirmed', 'cancelled', 'completed', 'no_show']).optional(),
  notes: z.string().max(500).optional(),
  start: z.string().datetime({ offset: true }).optional(),
  resourceId: z.string().uuid().optional(),
});

export default async function schedulingRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/availability/slots', docs({ tags: ['agenda'], summary: 'Horários livres de um dia', query: SlotQuery }), async (req) => {
    const q = parse(SlotQuery, req.query);
    return (await availableSlots(req.auth.tenantId, q)).map((s) => ({ start: s.start, end: s.end, resourceId: s.resourceId, resourceName: s.resourceName }));
  });

  app.get('/availability/dates', docs({ tags: ['agenda'], summary: 'Dias com horários livres', query: DatesQuery }), async (req) =>
    availableDates(req.auth.tenantId, parse(DatesQuery, req.query)),
  );

  app.get('/appointments', docs({ tags: ['agenda'], summary: 'Listar agendamentos', query: ListQuery }), async (req) => {
    const q = parse(ListQuery, req.query);
    const from = q.from ? new Date(q.from) : new Date(Date.now() - 7 * 86400_000);
    const to = q.to ? new Date(q.to) : new Date(Date.now() + 60 * 86400_000);
    const conds = [eq(schema.appointments.tenantId, req.auth.tenantId), gte(schema.appointments.startsAt, from), lt(schema.appointments.startsAt, to)];
    if (q.resourceId) conds.push(eq(schema.appointments.resourceId, q.resourceId));
    if (q.status) conds.push(eq(schema.appointments.status, q.status));
    const rows = await db
      .select({ a: schema.appointments, service: schema.services.name, resource: schema.resources.name, contactName: schema.contacts.name, contactPhone: schema.contacts.phone })
      .from(schema.appointments)
      .innerJoin(schema.services, eq(schema.services.id, schema.appointments.serviceId))
      .innerJoin(schema.resources, eq(schema.resources.id, schema.appointments.resourceId))
      .leftJoin(schema.contacts, eq(schema.contacts.id, schema.appointments.contactId))
      .where(and(...conds))
      .orderBy(asc(schema.appointments.startsAt))
      .limit(2000);
    return rows.map((r) => ({ ...r.a, service: r.service, resource: r.resource, contactName: r.contactName ?? r.a.customerName, contactPhone: r.contactPhone }));
  });

  app.post('/appointments', docs({ tags: ['agenda'], summary: 'Criar agendamento', body: Create }), async (req, reply) => {
    const b = parse(Create, req.body);
    const r = await createAppointment(req.auth.tenantId, { ...b, source: req.auth.via === 'apikey' ? 'api' : 'panel' });
    reply.code(201);
    return r.appointment;
  });

  // abrir a Agenda marca os novos como vistos (apaga a bolinha); ids limita a alguns
  const Seen = z.object({ ids: z.array(z.string().uuid()).max(500).optional() });
  app.post('/appointments/seen', docs({ tags: ['agenda'], summary: 'Marcar agendamentos novos como vistos', body: Seen }), async (req) => {
    const b = parse(Seen, req.body ?? {});
    const conds = [eq(schema.appointments.tenantId, req.auth.tenantId), isNull(schema.appointments.seenAt)];
    if (b.ids) conds.push(inArray(schema.appointments.id, b.ids));
    const rows = await db.update(schema.appointments).set({ seenAt: new Date() }).where(and(...conds)).returning({ id: schema.appointments.id });
    return { seen: rows.length };
  });

  app.patch('/appointments/:id', docs({ tags: ['agenda'], summary: 'Atualizar / remarcar / cancelar', params: IdParams, body: Update }), async (req) => {
    const { id } = parse(IdParams, req.params);
    return updateAppointment(req.auth.tenantId, id, parse(Update, req.body));
  });
}
