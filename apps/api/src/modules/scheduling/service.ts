import { reservedMinutes } from '../catalog/duration.js';
import { and, asc, eq, gt, gte, inArray, isNull, lt, or } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { db, schema } from '../../db/client.js';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors.js';
import { appointmentsCounter } from '../../lib/metrics.js';
import { cancelReminders, enqueueCalendar, scheduleReminders } from '../../lib/queues.js';
import { emitToTenant } from '../../realtime/events.js';
import { googleBusy } from '../google/google.js';
import { emitWebhook } from '../webhooks/dispatch.js';
import { dateLabel, generateSlots, nextDates, timeLabel, type Interval } from './slots.js';

type Tenant = typeof schema.tenants.$inferSelect;
type Service = typeof schema.services.$inferSelect;
type Resource = typeof schema.resources.$inferSelect;
const ACTIVE = ['pending', 'confirmed'] as const;

export const money = (cents: number | null) =>
  cents == null ? '' : (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export async function getTenant(tenantId: string): Promise<Tenant> {
  const [t] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId));
  if (!t) throw notFound('Empresa');
  return t;
}

export async function resolveService(tenantId: string, ref: { serviceId?: unknown; serviceKey?: unknown }): Promise<Service> {
  const conds = [eq(schema.services.tenantId, tenantId), eq(schema.services.active, true)];
  let svc: Service | undefined;
  if (typeof ref.serviceId === 'string' && ref.serviceId) {
    [svc] = await db.select().from(schema.services).where(and(...conds, eq(schema.services.id, ref.serviceId)));
  } else if (typeof ref.serviceKey === 'string' && ref.serviceKey) {
    [svc] = await db.select().from(schema.services).where(and(...conds, eq(schema.services.key, ref.serviceKey)));
  } else {
    // sem serviço informado: usa o primeiro (útil para negócios de serviço único)
    [svc] = await db.select().from(schema.services).where(and(...conds)).orderBy(asc(schema.services.sort)).limit(1);
  }
  if (!svc) throw notFound('Serviço');
  return svc;
}

/** Recursos aptos ao serviço (sem vínculo cadastrado = atende todos os serviços). */
export async function resourcesForService(tenantId: string, serviceId: string | null, minCapacity?: number): Promise<Resource[]> {
  const all = await db
    .select()
    .from(schema.resources)
    .where(and(eq(schema.resources.tenantId, tenantId), eq(schema.resources.active, true)))
    .orderBy(asc(schema.resources.sort), asc(schema.resources.name));
  let list = all;
  if (serviceId) {
    const links = await db.select().from(schema.resourceServices).where(inArray(schema.resourceServices.resourceId, all.map((r) => r.id).concat(['00000000-0000-0000-0000-000000000000'])));
    const byRes = new Map<string, string[]>();
    for (const l of links) byRes.set(l.resourceId, [...(byRes.get(l.resourceId) ?? []), l.serviceId]);
    list = all.filter((r) => !byRes.has(r.id) || byRes.get(r.id)!.includes(serviceId));
  }
  if (minCapacity) list = list.filter((r) => r.capacity == null || r.capacity >= minCapacity);
  return list;
}

async function candidates(tenantId: string, svc: Service, resourceId?: unknown): Promise<Resource[]> {
  const list = await resourcesForService(tenantId, svc.id);
  if (typeof resourceId === 'string' && resourceId && resourceId !== 'any') {
    const r = list.find((x) => x.id === resourceId);
    return r ? [r] : [];
  }
  return list;
}

async function busyByResource(tenant: Tenant, resources: Resource[], from: Date, to: Date): Promise<Map<string, Interval[]>> {
  const ids = resources.map((r) => r.id);
  const map = new Map<string, Interval[]>(ids.map((id) => [id, []]));
  if (!ids.length) return map;

  const appts = await db
    .select({ resourceId: schema.appointments.resourceId, start: schema.appointments.startsAt, end: schema.appointments.endsAt })
    .from(schema.appointments)
    .where(
      and(
        inArray(schema.appointments.resourceId, ids),
        inArray(schema.appointments.status, [...ACTIVE]),
        lt(schema.appointments.startsAt, to),
        gt(schema.appointments.endsAt, from),
      ),
    );
  for (const a of appts) map.get(a.resourceId)!.push({ start: a.start, end: a.end });

  const offs = await db
    .select()
    .from(schema.timeOff)
    .where(
      and(
        eq(schema.timeOff.tenantId, tenant.id),
        or(isNull(schema.timeOff.resourceId), inArray(schema.timeOff.resourceId, ids)),
        lt(schema.timeOff.startsAt, to),
        gt(schema.timeOff.endsAt, from),
      ),
    );
  for (const o of offs) {
    const targets = o.resourceId ? [o.resourceId] : ids;
    for (const t of targets) map.get(t)?.push({ start: o.startsAt, end: o.endsAt });
  }

  // Eventos externos no Google Agenda bloqueiam horários (só para recursos com agenda própria)
  const withCal = resources.filter((r) => r.googleCalendarId);
  if (withCal.length) {
    const gb = await googleBusy(tenant.id, withCal.map((r) => r.googleCalendarId!), from, to);
    for (const r of withCal) map.get(r.id)!.push(...(gb.get(r.googleCalendarId!) ?? []));
  }
  return map;
}

async function rulesByResource(ids: string[]) {
  const rules = ids.length ? await db.select().from(schema.availabilityRules).where(inArray(schema.availabilityRules.resourceId, ids)) : [];
  const map = new Map<string, { weekday: number; start: string; end: string }[]>();
  for (const r of rules) map.set(r.resourceId, [...(map.get(r.resourceId) ?? []), r]);
  return map;
}

export interface SlotItem {
  start: Date;
  end: Date;
  resourceId: string;
  resourceName: string;
}

/** Horários livres de um dia; com "qualquer profissional" junta todos e escolhe o primeiro livre por horário. */
export async function availableSlots(
  tenantId: string,
  q: { serviceId?: unknown; serviceKey?: unknown; resourceId?: unknown; date: string },
  now = new Date(),
): Promise<SlotItem[]> {
  const tenant = await getTenant(tenantId);
  const svc = await resolveService(tenantId, q);
  const res = await candidates(tenantId, svc, q.resourceId);
  const tz = tenant.timezone;
  const day = DateTime.fromISO(q.date, { zone: tz });
  if (!day.isValid) throw badRequest('Data inválida');
  const maxDays = tenant.settings.maxDaysAhead ?? 60;
  if (day > DateTime.fromJSDate(now, { zone: tz }).plus({ days: maxDays })) return [];

  const from = day.startOf('day').toJSDate();
  const to = day.endOf('day').toJSDate();
  const [busy, rules] = await Promise.all([busyByResource(tenant, res, from, to), rulesByResource(res.map((r) => r.id))]);

  const byStart = new Map<number, SlotItem>();
  for (const r of res) {
    const slots = generateSlots({
      date: q.date,
      timezone: tz,
      rules: rules.get(r.id) ?? [],
      busy: busy.get(r.id) ?? [],
      durationMin: reservedMinutes(svc),
      bufferMin: svc.bufferMin,
      stepMin: tenant.settings.slotStepMin ?? 30,
      now,
      minNoticeMin: tenant.settings.minNoticeMin ?? 60,
    });
    for (const s of slots) if (!byStart.has(s.start.getTime())) byStart.set(s.start.getTime(), { ...s, resourceId: r.id, resourceName: r.name });
  }
  return [...byStart.values()].sort((a, b) => a.start.getTime() - b.start.getTime());
}

export async function availableDates(
  tenantId: string,
  q: { serviceId?: unknown; serviceKey?: unknown; resourceId?: unknown; days?: number },
  now = new Date(),
): Promise<{ date: string; label: string; count: number }[]> {
  const tenant = await getTenant(tenantId);
  const days = Math.min(q.days ?? 7, tenant.settings.maxDaysAhead ?? 60, 60);
  const out: { date: string; label: string; count: number }[] = [];
  for (const date of nextDates(tenant.timezone, days, now)) {
    const slots = await availableSlots(tenantId, { ...q, date }, now);
    if (slots.length) out.push({ date, label: dateLabel(date, tenant.timezone, now), count: slots.length });
  }
  return out;
}

export interface CreateInput {
  serviceId?: unknown;
  serviceKey?: unknown;
  resourceId?: unknown;
  start: string | Date;
  contactId?: string | null;
  instanceId?: string | null;
  source: 'whatsapp' | 'panel' | 'api';
  partySize?: number | null;
  customerName?: string | null;
  notes?: string | null;
  /** respostas às perguntas do agendamento */
  answers?: { label: string; value: string }[] | null;
  /** painel pode forçar encaixe fora da grade de horários */
  force?: boolean;
}

export async function createAppointment(tenantId: string, input: CreateInput) {
  // o contato tem que ser desta empresa (senão a agenda mostraria nome e telefone de cliente de outra empresa)
  if (input.contactId) {
    const [own] = await db.select({ id: schema.contacts.id }).from(schema.contacts).where(and(eq(schema.contacts.id, input.contactId), eq(schema.contacts.tenantId, tenantId)));
    if (!own) throw badRequest('Contato inválido');
  }
  const tenant = await getTenant(tenantId);
  const svc = await resolveService(tenantId, input);
  const start = new Date(input.start);
  if (Number.isNaN(start.getTime())) throw badRequest('Horário inválido');
  const end = new Date(start.getTime() + reservedMinutes(svc) * 60_000);

  let resourceId = typeof input.resourceId === 'string' && input.resourceId !== 'any' ? input.resourceId : undefined;
  if (!input.force) {
    const date = DateTime.fromJSDate(start, { zone: tenant.timezone }).toISODate()!;
    const slots = await availableSlots(tenantId, { serviceId: svc.id, resourceId: resourceId ?? 'any', date });
    const match = slots.find((s) => s.start.getTime() === start.getTime());
    if (!match) throw conflict('Horário indisponível');
    resourceId = match.resourceId;
  }
  if (!resourceId) throw badRequest('Informe o recurso');
  const [res] = await db.select().from(schema.resources).where(and(eq(schema.resources.id, resourceId), eq(schema.resources.tenantId, tenantId)));
  if (!res) throw notFound('Recurso');

  let appt: typeof schema.appointments.$inferSelect;
  try {
    [appt] = (await db
      .insert(schema.appointments)
      .values({
        tenantId,
        serviceId: svc.id,
        resourceId,
        contactId: input.contactId ?? null,
        instanceId: input.instanceId ?? null,
        startsAt: start,
        endsAt: end,
        status: tenant.settings.autoConfirm === false && input.source === 'whatsapp' ? 'pending' : 'confirmed',
        source: input.source,
        partySize: input.partySize ?? null,
        customerName: input.customerName ?? null,
        notes: input.notes ? String(input.notes).slice(0, 500) : null,
        answers: input.answers?.length ? input.answers.slice(0, 10).map((x) => ({ label: String(x.label).slice(0, 200), value: String(x.value).slice(0, 1000) })) : null,
        // quem marcou pelo painel já viu; os do robô e da API contam como novos
        seenAt: input.source === 'panel' ? new Date() : null,
      })
      .returning()) as [typeof schema.appointments.$inferSelect];
  } catch (e) {
    // violação da constraint de exclusão = alguém pegou o horário no mesmo instante
    if ((e as { code?: string }).code === '23P01' || (e as { cause?: { code?: string } }).cause?.code === '23P01') {
      throw conflict('Horário indisponível');
    }
    throw e;
  }

  appointmentsCounter.inc({ source: input.source });
  await afterChange(tenant, appt, 'appointment.created');
  return { appointment: appt, service: svc, resource: res, summary: summarize(tenant, appt, svc, res) };
}

export function summarize(tenant: Tenant, a: { startsAt: Date }, svc: { name: string }, res: { name: string }) {
  const d = DateTime.fromJSDate(a.startsAt, { zone: tenant.timezone });
  return `${svc.name} com ${res.name} — ${dateLabel(d.toISODate()!, tenant.timezone)} às ${d.toFormat('HH:mm')}`;
}

async function afterChange(tenant: Tenant, appt: typeof schema.appointments.$inferSelect, event: 'appointment.created' | 'appointment.updated' | 'appointment.cancelled') {
  const offsets = tenant.settings.reminderOffsetsMin ?? [1440, 120];
  const active = (ACTIVE as readonly string[]).includes(appt.status);
  await enqueueCalendar({ tenantId: tenant.id, appointmentId: appt.id, op: active ? 'upsert' : 'delete' });
  if (active) await scheduleReminders(tenant.id, appt.id, appt.startsAt, offsets);
  else await cancelReminders(appt.id, offsets);
  emitToTenant(tenant.id, 'appointment:update', { id: appt.id, status: appt.status, event });
  await emitWebhook(tenant.id, event, appt);
}

export async function updateAppointment(
  tenantId: string,
  id: string,
  patch: { status?: (typeof schema.appointments.$inferSelect)['status']; notes?: string; start?: string; resourceId?: string },
) {
  const tenant = await getTenant(tenantId);
  const [cur] = await db.select().from(schema.appointments).where(and(eq(schema.appointments.id, id), eq(schema.appointments.tenantId, tenantId)));
  if (!cur) throw notFound('Agendamento');
  const set: Partial<typeof schema.appointments.$inferInsert> = {};
  if (patch.status) set.status = patch.status;
  if (patch.notes !== undefined) set.notes = patch.notes;
  if (patch.resourceId) {
    const [r] = await db.select({ id: schema.resources.id }).from(schema.resources).where(and(eq(schema.resources.id, patch.resourceId), eq(schema.resources.tenantId, tenantId)));
    if (!r) throw notFound('Recurso');
    set.resourceId = patch.resourceId;
  }
  if (patch.start) {
    const start = new Date(patch.start);
    set.startsAt = start;
    set.endsAt = new Date(start.getTime() + (cur.endsAt.getTime() - cur.startsAt.getTime()));
  }
  let updated: typeof schema.appointments.$inferSelect;
  try {
    [updated] = (await db.update(schema.appointments).set(set).where(eq(schema.appointments.id, id)).returning()) as [typeof cur];
  } catch (e) {
    if ((e as { code?: string }).code === '23P01' || (e as { cause?: { code?: string } }).cause?.code === '23P01') throw conflict('Horário indisponível');
    throw e;
  }
  await afterChange(tenant, updated, updated.status === 'cancelled' ? 'appointment.cancelled' : 'appointment.updated');
  return updated;
}

/** Pelo WhatsApp, o cliente só mexe nos próprios agendamentos (o id pode vir de algo que ele digitou). */
async function assertContactOwns(tenantId: string, id: string, contactId: string) {
  const [a] = await db
    .select({ id: schema.appointments.id })
    .from(schema.appointments)
    .where(and(eq(schema.appointments.id, id), eq(schema.appointments.tenantId, tenantId), eq(schema.appointments.contactId, contactId)));
  if (!a) throw new AppError(404, 'Agendamento não encontrado');
}

export async function cancelAppointment(tenantId: string, id: string, contactId?: string) {
  if (contactId) await assertContactOwns(tenantId, id, contactId);
  return updateAppointment(tenantId, id, { status: 'cancelled' });
}

export async function confirmAppointment(tenantId: string, id: string, contactId?: string) {
  if (contactId) await assertContactOwns(tenantId, id, contactId);
  return updateAppointment(tenantId, id, { status: 'confirmed' });
}

export async function upcomingForContact(tenantId: string, contactId: string) {
  const tenant = await getTenant(tenantId);
  const rows = await db
    .select({ a: schema.appointments, s: schema.services, r: schema.resources })
    .from(schema.appointments)
    .innerJoin(schema.services, eq(schema.services.id, schema.appointments.serviceId))
    .innerJoin(schema.resources, eq(schema.resources.id, schema.appointments.resourceId))
    .where(
      and(
        eq(schema.appointments.tenantId, tenantId),
        eq(schema.appointments.contactId, contactId),
        inArray(schema.appointments.status, [...ACTIVE]),
        gte(schema.appointments.startsAt, new Date()),
      ),
    )
    .orderBy(asc(schema.appointments.startsAt))
    .limit(9);
  return rows.map(({ a, s, r }) => ({ id: a.id, label: summarize(tenant, a, s, r), appointment: a }));
}

export { timeLabel };
