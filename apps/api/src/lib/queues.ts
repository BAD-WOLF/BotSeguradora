import { createHash } from 'node:crypto';
import { Queue, type JobsOptions } from 'bullmq';
import { env } from '../config/env.js';
import { newRedis } from './redis.js';

const connection = newRedis();

/** Comandos enviados ao gateway dono da instância */
export type WaCommand =
  | { type: 'connect'; instanceId: string; pairingPhone?: string }
  | { type: 'disconnect'; instanceId: string }
  | { type: 'logout'; instanceId: string }
  | { type: 'send'; instanceId: string; to: string; text: string; image?: string; userId?: string; fromBot?: boolean };

export function shardOf(instanceId: string, count = env.GATEWAY_SHARD_COUNT): number {
  const h = createHash('md5').update(instanceId).digest();
  return h.readUInt32BE(0) % count;
}

export const waQueueName = (shard: number) => `wa-cmd-${shard}`;

const waQueues = new Map<number, Queue>();
function waQueue(shard: number): Queue {
  let q = waQueues.get(shard);
  if (!q) {
    q = new Queue(waQueueName(shard), { connection });
    waQueues.set(shard, q);
  }
  return q;
}

const defaults: JobsOptions = { removeOnComplete: 1000, removeOnFail: 5000 };

export async function sendWaCommand(cmd: WaCommand, opts: JobsOptions = {}) {
  await waQueue(shardOf(cmd.instanceId)).add(cmd.type, cmd, {
    ...defaults,
    attempts: cmd.type === 'send' ? 3 : 1,
    backoff: { type: 'exponential', delay: 3000 },
    ...opts,
  });
}

export const webhookQueue = new Queue('webhooks', { connection });
export const reminderQueue = new Queue('reminders', { connection });
export const calendarQueue = new Queue('calendar', { connection });
export const emailQueue = new Queue('emails', { connection });

export type CalendarJob = { tenantId: string; appointmentId: string; op: 'upsert' | 'delete' };
export type ReminderJob = { tenantId: string; appointmentId: string; offsetMin: number };
export type WebhookJob = { webhookId: string; event: string; payload: unknown; deliveryId: string };

export async function enqueueCalendar(job: CalendarJob) {
  await calendarQueue.add(job.op, job, { ...defaults, attempts: 5, backoff: { type: 'exponential', delay: 5000 } });
}

export async function scheduleReminders(tenantId: string, appointmentId: string, startsAt: Date, offsets: number[]) {
  for (const offsetMin of offsets) {
    const delay = startsAt.getTime() - offsetMin * 60_000 - Date.now();
    if (delay <= 0) continue;
    const jobId = `rem-${appointmentId}-${offsetMin}`;
    await reminderQueue.remove(jobId).catch(() => {});
    await reminderQueue.add('reminder', { tenantId, appointmentId, offsetMin } satisfies ReminderJob, { ...defaults, delay, jobId });
  }
}

export async function cancelReminders(appointmentId: string, offsets: number[]) {
  for (const o of offsets) await reminderQueue.remove(`rem-${appointmentId}-${o}`).catch(() => {});
}

/** Cobrança: "cycle" (renovações, atrasos e conferência na Efí, a cada 15 min) e "sync" (lê uma fatura na Efí). */
export const billingQueue = new Queue('billing', { connection });
export type BillingJob = { kind: 'cycle' } | { kind: 'sync'; invoiceId: string; amountPaidCents?: number | null; attempt?: number; reference?: string };
