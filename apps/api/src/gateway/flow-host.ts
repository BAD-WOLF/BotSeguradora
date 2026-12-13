import { durationLabel } from '../modules/catalog/duration.js';
import { SKIPPED } from '@sempraberto/flow-engine';

/**
 * Resposta do cliente a gravar: "sim"/"não" para sim ou não; nada quando pulou.
 * Na observação, "não"/"nada" também é "sem observação"; numa pergunta, "não" é resposta.
 */
function answered(v: unknown, isNote = false): string | null {
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (v == null) return null;
  const s = String(v).trim();
  if (!s || s === SKIPPED) return null;
  if (isNote && /^(n(a|ã)o|nada|nenhuma?|pular)$/i.test(s)) return null;
  return s;
}
import type { ActionResult, FlowHost, ListItem } from '@sempraberto/flow-engine';
import { eq } from 'drizzle-orm';
import { DateTime } from 'luxon';
import { db, schema } from '../db/client.js';
import { logger } from '../lib/logger.js';
import { safeFetch } from '../lib/ssrf.js';
import {
  availableDates,
  availableSlots,
  cancelAppointment,
  createAppointment,
  getTenant,
  money,
  resourcesForService,
  upcomingForContact,
  confirmAppointment,
} from '../modules/scheduling/service.js';
import { emitToTenant } from '../realtime/events.js';

export interface HostOptions {
  tenantId: string;
  contactId?: string;
  instanceId?: string;
  /** simulação no painel: leituras reais, ações sem efeito colateral */
  dryRun?: boolean;
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/**
 * Implementação das "fontes de lista" e "ações" que os fluxos YAML/JSON podem usar.
 * Para adicionar uma integração nova (ERP, cardápio, CRM...), crie um case aqui.
 */
export function createFlowHost(o: HostOptions): FlowHost {
  return {
    async list(source, params, ctx): Promise<ListItem[]> {
      const tenant = await getTenant(o.tenantId);
      switch (source) {
        case 'services': {
          const rows = await db.select().from(schema.services).where(eq(schema.services.tenantId, o.tenantId));
          return rows
            .filter((s) => s.active && !s.key?.startsWith('_'))
            .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
            .map((s) => ({
              id: s.id,
              label: [s.name, money(s.priceCents), durationLabel(s)].filter(Boolean).join(' — '),
              ...(s.image ? { image: s.image } : {}),
              meta: { name: s.name, durationMin: s.durationMin, duration: durationLabel(s), priceCents: s.priceCents },
            }));
        }
        case 'resources': {
          const svcId = str(params.serviceId) ?? null;
          const minCap = params.minCapacity ? Number(params.minCapacity) : undefined;
          const list = await resourcesForService(o.tenantId, svcId, minCap);
          const items: ListItem[] = list.map((r) => ({ id: r.id, label: r.name, ...(r.image ? { image: r.image } : {}), meta: { kind: r.kind } }));
          if (params.allowAny && items.length > 1) items.unshift({ id: 'any', label: str(params.anyLabel) ?? 'Qualquer um' });
          return items;
        }
        case 'dates': {
          const days = Number(params.days ?? 7);
          const dates = await availableDates(o.tenantId, { serviceId: params.serviceId, serviceKey: params.serviceKey, resourceId: params.resourceId, days }, ctx.now);
          return dates.slice(0, 10).map((d) => ({ id: d.date, label: d.label }));
        }
        case 'slots': {
          const date = str(params.date);
          if (!date) return [];
          const slots = await availableSlots(o.tenantId, { serviceId: params.serviceId, serviceKey: params.serviceKey, resourceId: params.resourceId, date }, ctx.now);
          const limit = Number(params.limit ?? 12);
          return slots.slice(0, limit).map((s) => ({
            id: s.start.toISOString(),
            label: DateTime.fromJSDate(s.start, { zone: tenant.timezone }).toFormat('HH:mm'),
            meta: { resourceId: s.resourceId, resourceName: s.resourceName },
          }));
        }
        case 'my_appointments': {
          if (!o.contactId) return [];
          return (await upcomingForContact(o.tenantId, o.contactId)).map((a) => ({ id: a.id, label: a.label }));
        }
        default:
          logger.warn({ source }, 'fonte de lista desconhecida no fluxo');
          return [];
      }
    },

    async action(name, params, ctx): Promise<ActionResult> {
      if (o.dryRun) return { ok: true, data: { simulated: true, action: name, params } };
      switch (name) {
        case 'appointment.create': {
          try {
            const r = await createAppointment(o.tenantId, {
              serviceId: params.serviceId,
              serviceKey: params.serviceKey,
              resourceId: params.resourceId,
              start: String(params.start),
              contactId: o.contactId,
              instanceId: o.instanceId,
              source: 'whatsapp',
              partySize: params.partySize ? Number(params.partySize) : null,
              customerName: str(params.customerName) ?? ctx.contact.name ?? null,
              notes: answered(params.notes, true),
              answers: Array.isArray(params.answers)
                ? (params.answers as { label?: unknown; value?: unknown }[])
                    .map((x) => ({ label: String(x.label ?? ''), value: answered(x.value) ?? '' }))
                    .filter((x) => x.label && x.value)
                : null,
            });
            return { ok: true, data: { id: r.appointment.id, summary: r.summary } };
          } catch (e) {
            return { ok: false, message: (e as Error).message };
          }
        }
        case 'appointment.cancel': {
          const id = str(params.appointmentId);
          if (!id) return { ok: false };
          try {
            await cancelAppointment(o.tenantId, id, o.contactId);
          } catch {
            return { ok: false, message: 'Não encontrei esse agendamento.' };
          }
          return { ok: true };
        }
        case 'appointment.confirm': {
          const id = str(params.appointmentId);
          if (!id) return { ok: false };
          try {
            await confirmAppointment(o.tenantId, id, o.contactId);
          } catch {
            return { ok: false, message: 'Não encontrei esse agendamento.' };
          }
          return { ok: true };
        }
        case 'contact.update': {
          if (!o.contactId) return { ok: false };
          const { name, email, ...fields } = params as Record<string, unknown>;
          const [cur] = await db.select().from(schema.contacts).where(eq(schema.contacts.id, o.contactId));
          await db
            .update(schema.contacts)
            .set({
              ...(str(name) ? { name: String(name).slice(0, 80) } : {}),
              ...(str(email) ? { email: String(email) } : {}),
              fields: { ...(cur?.fields ?? {}), ...fields },
            })
            .where(eq(schema.contacts.id, o.contactId));
          return { ok: true };
        }
        case 'notify.team': {
          emitToTenant(o.tenantId, 'handoff:requested', { contactId: o.contactId, text: str(params.text) ?? '' });
          return { ok: true };
        }
        case 'http.request': {
          // integra com sistemas do cliente (ERP, CRM, cotação...). Protegido contra SSRF.
          try {
            const method = String(params.method ?? 'POST').toUpperCase();
            if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return { ok: false, message: 'Método não permitido.' };
            const headers: Record<string, string> = { 'content-type': 'application/json' };
            for (const [k, v] of Object.entries((params.headers as Record<string, unknown>) ?? {})) {
              if (/^[A-Za-z0-9-]{1,64}$/.test(k) && !/^(host|content-length|transfer-encoding|connection)$/i.test(k)) headers[k] = String(v).slice(0, 1000);
            }
            const res = await safeFetch(String(params.url), {
              method,
              headers,
              body: params.body !== undefined && method !== 'GET' ? JSON.stringify(params.body) : undefined,
              timeoutMs: 8000,
              maxBytes: 512 * 1024,
            });
            const text = res.text();
            let data: unknown = text;
            try {
              data = JSON.parse(text);
            } catch {
              /* resposta não-JSON */
            }
            return { ok: res.ok, data };
          } catch (e) {
            return { ok: false, message: 'Não consegui consultar o sistema agora.', data: { error: (e as Error).message } };
          }
        }
        default:
          logger.warn({ name }, 'ação desconhecida no fluxo');
          return { ok: false, message: 'Ação não disponível.' };
      }
    },
  };
}
