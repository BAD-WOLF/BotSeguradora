import { and, eq } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { render } from '@sempraberto/flow-engine';
import { db, schema } from '../../db/client.js';
import { canSendMessages, hasFeature } from '../billing/plans.js';
import { dateLabel } from './slots.js';

const DEFAULT_REMINDER =
  'Olá, {{nome}}! Lembrete do seu horário na *{{empresa}}*:\n\n*Quando:* {{data}} às {{hora}}\n*Serviço:* {{servico}} com {{recurso}}\n\nResponda *1* para confirmar ou *2* para cancelar.';

/**
 * Monta o lembrete de um agendamento e deixa a conversa esperando "1/2" (confirmar ou cancelar).
 * Devolve o motivo (texto) quando não deve mandar. Quem envia é o worker (ou, no desenvolvimento, o simulador).
 */
export async function prepareReminder(appointmentId: string): Promise<{ tenantId: string; instanceId: string; jid: string; contactId: string; text: string } | string> {
  const [row] = await db
    .select({ a: schema.appointments, t: schema.tenants, s: schema.services, r: schema.resources, c: schema.contacts })
    .from(schema.appointments)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.appointments.tenantId))
    .innerJoin(schema.services, eq(schema.services.id, schema.appointments.serviceId))
    .innerJoin(schema.resources, eq(schema.resources.id, schema.appointments.resourceId))
    .leftJoin(schema.contacts, eq(schema.contacts.id, schema.appointments.contactId))
    .where(eq(schema.appointments.id, appointmentId));
  if (!row || !row.c || row.c.optOut) return 'skip';
  if (!['pending', 'confirmed'].includes(row.a.status)) return 'skip';
  if (!(await canSendMessages(row.t.id))) return 'limit';
  if (!(await hasFeature(row.t.id, 'reminders'))) return 'plan';

  // número que agendou; senão, o primeiro conectado da empresa
  let instanceId = row.a.instanceId;
  if (!instanceId) {
    const [i] = await db.select().from(schema.waInstances).where(and(eq(schema.waInstances.tenantId, row.t.id), eq(schema.waInstances.status, 'connected'))).limit(1);
    instanceId = i?.id ?? null;
  }
  if (!instanceId) return 'no-instance';

  const d = DateTime.fromJSDate(row.a.startsAt, { zone: row.t.timezone });
  const text = render(row.t.settings.reminderTemplate ?? DEFAULT_REMINDER, {
    nome: row.c.name ?? row.a.customerName ?? '',
    empresa: row.t.name,
    data: dateLabel(d.toISODate()!, row.t.timezone),
    hora: d.toFormat('HH:mm'),
    servico: row.s.name,
    recurso: row.r.name,
  });

  // marca a conversa para interpretar "1/2" como confirmação deste agendamento
  await db
    .update(schema.conversations)
    .set({ pendingConfirmationId: row.a.id })
    .where(and(eq(schema.conversations.instanceId, instanceId), eq(schema.conversations.contactId, row.c.id)));
  return { tenantId: row.t.id, instanceId, jid: row.c.jid, contactId: row.c.id, text };
}
