import { randomBytes } from 'node:crypto';
import { PLANS, type PlanId } from './plans-data.js';

/** Cálculos e formatos da cobrança, sem banco nem fila (testáveis sozinhos). */
export type Interval = 'monthly' | 'yearly';

export const PAID_STATUSES = ['paid', 'settled', 'CONCLUIDA'];
export const VOID_STATUSES = ['canceled', 'expired', 'REMOVIDA_PELO_USUARIO_RECEBEDOR', 'REMOVIDA_PELO_PSP'];
export const OVERDUE_STATUSES = ['unpaid'];

export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400_000);
export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
export const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function periodEnd(start: Date, interval: Interval): Date {
  const d = new Date(start);
  const day = d.getUTCDate();
  const months = interval === 'yearly' ? 12 : 1;
  d.setUTCDate(1); // sem "estouro" (31/01 + 1 mês = 28 ou 29/02; 29/02 + 1 ano = 28/02)
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export function priceCents(plan: PlanId, interval: Interval): number | null {
  const p = PLANS[plan];
  if (!p || plan === 'trial') return null;
  const cents = interval === 'yearly' ? p.yearlyCents : p.priceCents;
  return cents > 0 ? cents : null;
}

/** Diferença proporcional ao que resta do período. */
export function proratedDifference(periodStart: Date | null, periodEndAt: Date | null, currentPrice: number, newPrice: number, now = Date.now()): number {
  const start = periodStart?.getTime() ?? now;
  const end = periodEndAt?.getTime() ?? now;
  const total = Math.max(1, end - start);
  const remaining = Math.max(0, Math.min(total, end - now));
  return Math.round((Math.max(0, newPrice - currentPrice) * remaining) / total);
}

/** Identificador da cobrança Pix: 26 a 35 letras e números, novo a cada emissão. */
export function newTxid(invoiceNumber: string): string {
  const prefix = invoiceNumber.replace(/[^A-Za-z0-9]/g, '');
  const rand = randomBytes(24).toString('base64').replace(/[^A-Za-z0-9]/g, '');
  return (prefix + rand + 'X'.repeat(32)).slice(0, 32);
}

/** Dados de pagamento do boleto nas respostas da API Cobranças. */
export function boletoDetails(data: Record<string, unknown>): Record<string, string> {
  const get = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((acc, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined), o);
  const billet = get(data, 'payment.banking_billet') ?? {};
  const pick = (...vals: unknown[]) => vals.find((v) => typeof v === 'string' && v !== '') as string | undefined;
  const out: Record<string, string | undefined> = {
    linha_digitavel: pick(get(data, 'barcode'), get(billet, 'barcode')),
    pix_copia_e_cola: pick(get(data, 'pix.qrcode'), get(billet, 'pix.qrcode')),
    boleto_url: pick(get(data, 'pdf.charge'), get(billet, 'pdf.charge'), get(data, 'billet_link'), get(billet, 'link'), get(data, 'link')),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => !!v)) as Record<string, string>;
}

export const toCents = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? Math.round(Number(v) * 100) : 0);

export function describe(inv: { type: string; plan: string; billingInterval: string }): string {
  const plan = PLANS[inv.plan as PlanId]?.name ?? inv.plan;
  return inv.type === 'upgrade' ? `Mudança para o ${plan}` : `Plano ${plan} (${inv.billingInterval === 'yearly' ? 'anual' : 'mensal'})`;
}


/**
 * Pagamento reativa quem estava em atraso, suspenso por atraso ou com a assinatura encerrada.
 * Quem o dono do SaaS suspendeu continua suspenso: só o Admin libera.
 */
export const canReactivate = (t: { status: string; suspensionReason: string | null }) =>
  t.status === 'active' || t.status === 'past_due' || ((t.status === 'suspended' || t.status === 'cancelled') && t.suspensionReason !== 'admin');
