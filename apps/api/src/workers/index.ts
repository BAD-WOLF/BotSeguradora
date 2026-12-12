import { Worker } from 'bullmq';
import { and, eq } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { render } from '@sempraberto/flow-engine';
import { db, schema } from '../db/client.js';
import { hmacSign } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { registry } from '../lib/metrics.js';
import { newRedis } from '../lib/redis.js';
import { billingQueue, sendWaCommand, type BillingJob, type CalendarJob, type ReminderJob, type WebhookJob } from '../lib/queues.js';
import * as billing from '../modules/billing/service.js';
import { assertPublicUrl } from '../lib/ssrf.js';
import { calendarFor } from '../modules/google/google.js';
import { dateLabel } from '../modules/scheduling/slots.js';
import { canSendMessages, hasFeature, incrementMessageUsage } from '../modules/billing/plans.js';
import { createServer } from 'node:http';
import { sendMail, verifySmtp, type Mail } from '../lib/mailer.js';

const log = logger.child({ mod: 'worker' });

const DEFAULT_REMINDER =
  'Olá, {{nome}}! Lembrete do seu horário na *{{empresa}}*:\n\n*Quando:* {{data}} às {{hora}}\n*Serviço:* {{servico}} com {{recurso}}\n\nResponda *1* para confirmar ou *2* para cancelar.';

async function processReminder(job: ReminderJob) {
  const [row] = await db
    .select({ a: schema.appointments, t: schema.tenants, s: schema.services, r: schema.resources, c: schema.contacts })
    .from(schema.appointments)
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.appointments.tenantId))
    .innerJoin(schema.services, eq(schema.services.id, schema.appointments.serviceId))
    .innerJoin(schema.resources, eq(schema.resources.id, schema.appointments.resourceId))
    .leftJoin(schema.contacts, eq(schema.contacts.id, schema.appointments.contactId))
    .where(eq(schema.appointments.id, job.appointmentId));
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
  await sendWaCommand({ type: 'send', instanceId, to: row.c.jid, text, fromBot: true });
  await incrementMessageUsage(row.t.id);
  return 'sent';
}

async function processCalendar(job: CalendarJob) {
  const cal = await calendarFor(job.tenantId);
  if (!cal) return 'no-google';
  const [row] = await db
    .select({ a: schema.appointments, s: schema.services, r: schema.resources, c: schema.contacts, t: schema.tenants })
    .from(schema.appointments)
    .innerJoin(schema.services, eq(schema.services.id, schema.appointments.serviceId))
    .innerJoin(schema.resources, eq(schema.resources.id, schema.appointments.resourceId))
    .innerJoin(schema.tenants, eq(schema.tenants.id, schema.appointments.tenantId))
    .leftJoin(schema.contacts, eq(schema.contacts.id, schema.appointments.contactId))
    .where(eq(schema.appointments.id, job.appointmentId));
  if (!row) return 'gone';
  const calendarId = row.r.googleCalendarId ?? cal.defaultCalendarId;

  if (job.op === 'delete') {
    if (row.a.googleEventId) {
      await cal.api.events.delete({ calendarId, eventId: row.a.googleEventId }).catch((e: { code?: number }) => {
        if (e.code !== 404 && e.code !== 410) throw e;
      });
      await db.update(schema.appointments).set({ googleEventId: null }).where(eq(schema.appointments.id, row.a.id));
    }
    return 'deleted';
  }

  const who = row.c?.name ?? row.a.customerName ?? 'Cliente';
  const requestBody = {
    summary: `${row.s.name} — ${who}`,
    description: [
      `Cliente: ${who}`,
      row.c?.phone ? `WhatsApp: +${row.c.phone}` : null,
      `Com: ${row.r.name}`,
      row.a.partySize ? `Pessoas: ${row.a.partySize}` : null,
      row.a.notes ? `Obs.: ${row.a.notes}` : null,
      `Status: ${row.a.status}`,
      `Criado via Sempraberto (${row.a.source})`,
    ]
      .filter(Boolean)
      .join('\n'),
    start: { dateTime: row.a.startsAt.toISOString(), timeZone: row.t.timezone },
    end: { dateTime: row.a.endsAt.toISOString(), timeZone: row.t.timezone },
    extendedProperties: { private: { sempraberto_id: row.a.id } },
  };
  if (row.a.googleEventId) {
    await cal.api.events.update({ calendarId, eventId: row.a.googleEventId, requestBody });
  } else {
    const ev = await cal.api.events.insert({ calendarId, requestBody });
    await db.update(schema.appointments).set({ googleEventId: ev.data.id ?? null }).where(eq(schema.appointments.id, row.a.id));
  }
  return 'synced';
}

async function processWebhook(job: WebhookJob) {
  const [h] = await db.select().from(schema.webhooks).where(eq(schema.webhooks.id, job.webhookId));
  if (!h || !h.active) return 'inactive';
  const url = await assertPublicUrl(h.url);
  const body = JSON.stringify({ id: job.deliveryId, event: job.event, createdAt: new Date().toISOString(), data: job.payload });
  const ts = Math.floor(Date.now() / 1000).toString();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-sempraberto-event': job.event,
      'x-sempraberto-delivery': job.deliveryId,
      'x-sempraberto-timestamp': ts,
      // verificação: hmac_sha256(secret, `${timestamp}.${body}`)
      'x-sempraberto-signature': hmacSign(h.secret, `${ts}.${body}`),
    },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`webhook respondeu ${res.status}`);
  return res.status;
}

async function processBilling(job: BillingJob) {
  if (job.kind === 'cycle') {
    const r = await billing.runCycle();
    log.info(r, 'ciclo de cobrança');
    return r;
  }
  const inv = await billing.getInvoice(job.invoiceId);
  if (!inv || inv.status !== 'open') return null;
  const r = await billing.sync(inv, job.amountPaidCents ?? null);
  return { status: r.status };
}

export async function startWorkers() {
  const opts = { connection: newRedis() };
  const workers = [
    new Worker<ReminderJob>('reminders', (j) => processReminder(j.data), { ...opts, concurrency: 5 }),
    new Worker<CalendarJob>('calendar', (j) => processCalendar(j.data), { ...opts, concurrency: 3 }),
    new Worker<WebhookJob>('webhooks', (j) => processWebhook(j.data), { ...opts, concurrency: 10 }),
    new Worker<Mail>('emails', (j) => sendMail(j.data), { ...opts, concurrency: 3 }),
    new Worker<BillingJob>('billing', (j) => processBilling(j.data), { ...opts, concurrency: 2 }),
  ];
  // ciclo de cobrança a cada 15 min: renova, marca atrasos/suspende e confere as faturas na Efí
  await billingQueue.upsertJobScheduler('billing-cycle', { every: 15 * 60_000 }, { name: 'cycle', data: { kind: 'cycle' }, opts: { removeOnComplete: 50, removeOnFail: 100 } });
  for (const w of workers) w.on('failed', (job, err) => log.warn({ queue: w.name, job: job?.id, err: err.message }, 'job falhou'));

  const srv = createServer(async (req, res) => {
    if (req.url === '/health') return void res.writeHead(200).end('ok');
    if (req.url === '/metrics') return void res.writeHead(200, { 'content-type': registry.contentType }).end(await registry.metrics());
    res.writeHead(404).end();
  });
  srv.listen(9102, '0.0.0.0');
  await verifySmtp().then(
    () => log.info('SMTP ok'),
    (err) => log.error({ err: err.message }, 'SMTP não conectou: confira SMTP_HOST/SMTP_USER/SMTP_PASS (no Gmail, use uma senha de app)'),
  );
  log.info('workers iniciados (lembretes, google agenda, webhooks, e-mails, cobrança)');
  return async () => {
    await Promise.all(workers.map((w) => w.close()));
    srv.close();
  };
}
