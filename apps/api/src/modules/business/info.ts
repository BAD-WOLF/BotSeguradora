import { durationLabel, type Duration } from '../catalog/duration.js';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { FlowDocument } from '@sempraberto/flow-engine';
import { db, schema } from '../../db/client.js';

export type Hours = { weekday: number; start: string; end: string }[];

const DAY = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
/** ordem de leitura: segunda primeiro, domingo por último */
const ORDER = [1, 2, 3, 4, 5, 6, 0];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "09:00" -> "9h", "09:30" -> "9h30" */
function hm(t: string): string {
  const [h, m] = t.split(':');
  return `${Number(h)}h${m === '00' ? '' : m}`;
}

/**
 * Horário de funcionamento em português, agrupando dias seguidos com o mesmo horário:
 * "Segunda a sexta, das 9h às 19h\nSábado, das 9h às 14h". Vazio se não houver horário.
 */
export function formatHours(hours: Hours): string {
  const perDay = new Map<number, string>();
  for (const d of ORDER) {
    const ranges = hours
      .filter((h) => h.weekday === d && h.end > h.start)
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((h) => `das ${hm(h.start)} às ${hm(h.end)}`);
    if (ranges.length) perDay.set(d, [...new Set(ranges)].join(' e '));
  }
  const groups: { days: number[]; text: string }[] = [];
  for (const d of ORDER) {
    const text = perDay.get(d);
    if (!text) continue;
    const last = groups[groups.length - 1];
    const prevDay = last?.days[last.days.length - 1];
    const consecutive = prevDay !== undefined && ORDER.indexOf(d) === ORDER.indexOf(prevDay) + 1;
    if (last && last.text === text && consecutive) last.days.push(d);
    else groups.push({ days: [d], text });
  }
  return groups
    .map((g) => {
      const first = DAY[g.days[0]!]!;
      const lastDay = DAY[g.days[g.days.length - 1]!]!;
      const days = g.days.length === 1 ? first : g.days.length === 2 ? `${first} e ${lastDay}` : `${first} a ${lastDay}`;
      return `${cap(days)}, ${g.text}`;
    })
    .join('\n');
}

const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatServices(services: (Duration & { name: string; priceCents: number | null })[]): string {
  return services
    .map((s) => {
      const parts = [s.priceCents != null ? brl(s.priceCents) : '', durationLabel(s)].filter(Boolean);
      return parts.length ? `*${s.name}*: ${parts.join(' · ')}` : `*${s.name}*`;
    })
    .join('\n');
}

export interface BusinessVars extends Record<string, string> {
  servicos: string;
  endereco: string;
  horario: string;
}

/**
 * Variáveis que o robô usa para nunca mostrar dados de exemplo: sempre o que está cadastrado agora.
 * {{servicos}} (lista com preço e duração), {{endereco}} e {{horario}} (de funcionamento).
 */
export async function businessVars(tenantId: string): Promise<BusinessVars> {
  const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId));
  const services = await db
    .select({ name: schema.services.name, durationMode: schema.services.durationMode, durationMin: schema.services.durationMin, durationMaxMin: schema.services.durationMaxMin, priceCents: schema.services.priceCents })
    .from(schema.services)
    .where(and(eq(schema.services.tenantId, tenantId), eq(schema.services.active, true)))
    .orderBy(asc(schema.services.sort), asc(schema.services.name));
  const settings = tenant?.settings ?? {};
  let hours: Hours = settings.openingHours ?? [];
  if (!hours.length) {
    // sem horário de funcionamento cadastrado: usa o expediente de quem atende
    const active = await db.select({ id: schema.resources.id }).from(schema.resources).where(and(eq(schema.resources.tenantId, tenantId), eq(schema.resources.active, true)));
    if (active.length) {
      hours = await db
        .select({ weekday: schema.availabilityRules.weekday, start: schema.availabilityRules.start, end: schema.availabilityRules.end })
        .from(schema.availabilityRules)
        .where(inArray(schema.availabilityRules.resourceId, active.map((r) => r.id)));
    }
  }
  const ask = 'fale com a gente (digite *atendente*)';
  return {
    servicos: services.length ? formatServices(services) : `Para saber os serviços e preços, ${ask}.`,
    endereco: settings.address?.trim() ? settings.address.trim() : `Para saber o endereço, ${ask}.`,
    horario: formatHours(hours),
  };
}

/** O fluxo com as variáveis do negócio; variáveis definidas no próprio fluxo têm prioridade. */
export function withBusinessVars(flow: FlowDocument, vars: Record<string, string>): FlowDocument {
  return { ...flow, variables: { ...vars, ...(flow.variables ?? {}) } };
}

/** Textos de exemplo dos modelos antigos que não podem chegar ao cliente de verdade. */
const SAMPLE = /Rua Exemplo|Av\. Exemplo|exemplo\.com|Escreva aqui as informações/i;
export function hasSampleText(source: string): boolean {
  return SAMPLE.test(source);
}
