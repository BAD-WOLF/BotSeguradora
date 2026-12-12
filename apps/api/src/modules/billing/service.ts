import { and, asc, eq, inArray, isNull, lt, lte, ne, or } from 'drizzle-orm';
import QRCode from 'qrcode';
import { env } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { invalidateTenantStatus } from '../../http/auth.js';
import { audit } from '../../lib/audit.js';
import { BRAND } from '../../lib/brand.js';
import * as efi from '../../lib/efi/client.js';
import { isSandbox, notificationUrl, pixKey } from '../../lib/efi/settings.js';
import { emailLayout } from '../../lib/email-layout.js';
import { AppError } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { getSetting, putSetting } from '../../lib/platform-settings.js';
import { billingQueue, emailQueue } from '../../lib/queues.js';
import { forgetPlan, PLANS, type PlanId } from './plans.js';
import { addDays, boletoDetails, brl, dateOnly, describe, newTxid, OVERDUE_STATUSES, PAID_STATUSES, periodEnd, priceCents, proratedDifference, toCents, today, VOID_STATUSES, type Interval } from './math.js';
export * from './math.js';
import { BOLETO, boletoCustomer, debtor, methodFor, missingFields, PIX, provider, readProfile } from './profile.js';

/**
 * Cobrança da assinatura pela Efí Bank (ou manual), no mesmo desenho do VieiraTechnologyCoolify:
 *
 * - cada período vira uma fatura; a fatura vira uma cobrança Pix com vencimento ("cobv") ou um
 *   boleto com QR Code Pix, conforme a escolha do cliente e o que está configurado;
 * - o pagamento chega pelos avisos da Efí (webhook do Pix da chave e notificação do boleto), mas
 *   nunca se confia no aviso: a cobrança é sempre lida de novo na Efí antes de mudar a fatura;
 * - a cada 15 minutos: renova o que venceu, marca atrasos (e suspende depois de alguns dias) e
 *   confere na Efí as faturas abertas (pega avisos perdidos e emissões que falharam);
 * - subir de plano cobra só a diferença proporcional; descer ou trocar mensal/anual vale na renovação.
 */
export type Invoice = typeof schema.invoices.$inferSelect;

const MAX_ISSUE_ATTEMPTS = 5;

export const isPix = (inv: Invoice) => (inv.metadata as Record<string, unknown>)?.rail === 'pix';
export const isManualInvoice = (inv: Invoice) => inv.provider === 'manual';
export const hasPaymentData = (inv: Invoice) => !!(inv.paymentDetails?.pix_copia_e_cola || inv.paymentDetails?.linha_digitavel);

async function tenantOf(tenantId: string) {
  const [t] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, tenantId));
  if (!t) throw new AppError(404, 'Empresa não encontrada');
  return t;
}

/** Tem um plano pago valendo (não é teste grátis nem cancelado). */
export const hasActivePlan = (t: { plan: string; status: string; currentPeriodEnd: Date | null }) => t.plan !== 'trial' && t.status !== 'cancelled' && !!t.currentPeriodEnd;

async function updateInvoice(id: string, set: Partial<typeof schema.invoices.$inferInsert>): Promise<Invoice> {
  const [r] = await db.update(schema.invoices).set({ ...set, updatedAt: new Date() }).where(eq(schema.invoices.id, id)).returning();
  return r!;
}

async function refreshTenant(tenantId: string) {
  forgetPlan(tenantId);
  await invalidateTenantStatus(tenantId);
}

// ---------- assinatura ----------

export interface SubscribeResult {
  action: 'checkout' | 'upgrade' | 'upgraded' | 'scheduled' | 'kept';
  message: string;
  invoice: Invoice | null;
}

/** Nova assinatura, upgrade (proporcional) ou troca agendada para a renovação. */
export async function subscribe(tenantId: string, plan: PlanId, interval: Interval): Promise<SubscribeResult> {
  const price = priceCents(plan, interval);
  if (price === null) throw new AppError(400, 'Este plano não está disponível para contratar pelo painel. Fale com a gente.', 'plan_not_available');
  const prof = await readProfile(tenantId);
  if ((await missingFields(prof)).length) throw new AppError(400, 'Preencha os dados de cobrança primeiro.', 'billing_profile_incomplete');
  const t = await tenantOf(tenantId);

  if (!hasActivePlan(t)) {
    await voidOpenInvoices(tenantId, 'subscription');
    const start = new Date();
    const inv = await createInvoice(tenantId, 'subscription', plan, interval, start, periodEnd(start, interval), [planLine(plan, interval, price)]);
    const issued = await issue(inv);
    return {
      action: 'checkout',
      message: isManualInvoice(issued) ? 'Fatura emitida. Siga as instruções de pagamento para liberar o plano.' : 'Fatura emitida. Pague com Pix ou boleto para liberar o plano.',
      invoice: issued,
    };
  }

  const currentInterval = (t.billingInterval as Interval) || 'monthly';
  if (plan === t.plan && interval === currentInterval) {
    await db.update(schema.tenants).set({ pendingPlan: null, pendingInterval: null, cancelAtPeriodEnd: false }).where(eq(schema.tenants.id, tenantId));
    return { action: 'kept', message: 'Você já está neste plano.', invoice: null };
  }

  const currentPrice = priceCents(t.plan as PlanId, currentInterval) ?? 0;
  if (interval === currentInterval && price > currentPrice && t.currentPeriodEnd && t.currentPeriodEnd.getTime() > Date.now()) {
    const amount = proratedDifference(t.currentPeriodStart, t.currentPeriodEnd, currentPrice, price);
    if (amount < env.BILLING_MIN_CHARGE_CENTS) {
      await db.update(schema.tenants).set({ plan, pendingPlan: null, pendingInterval: null }).where(eq(schema.tenants.id, tenantId));
      await refreshTenant(tenantId);
      await audit(tenantId, null, 'billing.plan.upgraded', { plan, chargedCents: 0 });
      return { action: 'upgraded', message: 'Plano alterado.', invoice: null };
    }
    await voidOpenInvoices(tenantId, 'upgrade');
    const inv = await createInvoice(tenantId, 'upgrade', plan, interval, new Date(), t.currentPeriodEnd, [
      { code: 'upgrade', description: `Mudança para o ${PLANS[plan].name} (proporcional ao resto do período)`, amountCents: amount },
    ]);
    return { action: 'upgrade', message: 'Pague a diferença proporcional para mudar de plano agora.', invoice: await issue(inv) };
  }

  await db.update(schema.tenants).set({ pendingPlan: plan, pendingInterval: interval, cancelAtPeriodEnd: false }).where(eq(schema.tenants.id, tenantId));
  await audit(tenantId, null, 'billing.plan.change_scheduled', { plan, interval });
  return { action: 'scheduled', message: `A mudança vale a partir da próxima renovação (${t.currentPeriodEnd!.toLocaleDateString('pt-BR')}).`, invoice: null };
}

export async function cancelAtPeriodEnd(tenantId: string, cancel = true) {
  await db.update(schema.tenants).set({ cancelAtPeriodEnd: cancel, ...(cancel ? { pendingPlan: null, pendingInterval: null } : {}) }).where(eq(schema.tenants.id, tenantId));
  await audit(tenantId, null, cancel ? 'billing.subscription.cancel_requested' : 'billing.subscription.resumed', {});
}

const planLine = (plan: PlanId, interval: Interval, price: number) => ({
  code: 'plan',
  description: `Plano ${PLANS[plan].name} (${interval === 'yearly' ? 'anual' : 'mensal'})`,
  amountCents: price,
});

export async function createInvoice(tenantId: string, type: 'subscription' | 'upgrade', plan: PlanId, interval: Interval, start: Date, end: Date, lines: { code: string; description: string; amountCents: number }[]): Promise<Invoice> {
  const kept = lines.filter((l) => l.code === 'plan' || l.amountCents > 0);
  const [inv] = await db
    .insert(schema.invoices)
    .values({
      tenantId,
      type,
      plan,
      billingInterval: interval,
      periodStart: start,
      periodEnd: end,
      amountCents: kept.reduce((a, l) => a + l.amountCents, 0),
      lines: kept,
      status: 'open',
      dueDate: dateOnly(addDays(new Date(), env.BILLING_DUE_DAYS)),
      provider: await provider(),
    })
    .returning();
  const number = `SB${inv!.seq.toString(36).toUpperCase().padStart(7, '0')}`;
  const r = await updateInvoice(inv!.id, { number });
  await audit(tenantId, null, 'billing.invoice.created', { number, type, plan, amountCents: r.amountCents });
  return r;
}

// ---------- emissão ----------

/** Registra a fatura: na Efí (Pix ou boleto com Pix) ou com as instruções do modo manual. */
export async function issue(inv: Invoice): Promise<Invoice> {
  if (inv.status === 'paid') return inv;
  if (inv.amountCents <= 0) {
    await markPaid(inv, 0, 'NONE');
    return (await getInvoice(inv.id))!;
  }
  if ((await provider()) === 'manual') return issueManually(inv);
  const prof = await readProfile(inv.tenantId);
  const method = await methodFor(prof.paymentMethod);
  if (method === PIX) return issuePix(inv);
  if (method === BOLETO) return issueBoleto(inv);
  return recordIssueError(inv, new Error('Nenhuma forma de pagamento da Efí está configurada (teste a conexão no Admin do SaaS).'));
}

async function recordIssueError(inv: Invoice, e: unknown): Promise<never> {
  const md = { ...(inv.metadata ?? {}) } as Record<string, unknown>;
  md.issue_attempts = Number(md.issue_attempts ?? 0) + 1;
  md.issue_error = String((e as Error)?.message ?? e).slice(0, 500);
  await updateInvoice(inv.id, { metadata: md });
  await audit(inv.tenantId, null, 'billing.invoice.issue_failed', { number: inv.number, error: md.issue_error });
  throw new AppError(502, `O banco não aceitou a cobrança: ${md.issue_error}`, 'issue_failed');
}

function cleanMeta(inv: Invoice, extra: Record<string, unknown>) {
  const md = { ...(inv.metadata ?? {}), ...extra } as Record<string, unknown>;
  delete md.issue_error;
  delete md.issue_attempts;
  return md;
}

/** Boleto com QR Code Pix ("Bolix", API Cobranças): linha digitável, código Pix e PDF de uma vez. */
async function issueBoleto(inv: Invoice): Promise<Invoice> {
  const prof = await readProfile(inv.tenantId);
  const payload = {
    items: [{ name: `${BRAND.name} - ${describe(inv)}`.slice(0, 255), value: inv.amountCents, amount: 1 }],
    metadata: { custom_id: inv.number, notification_url: await notificationUrl() },
    payment: {
      banking_billet: {
        expire_at: inv.dueDate,
        customer: boletoCustomer(prof),
        configurations: {
          fine: Math.round(Math.min(10, env.BILLING_FINE_PERCENT) * 100), // 200 = 2%
          interest: Math.round((Math.min(10, env.BILLING_INTEREST_PERCENT_MONTH) / 30) * 1000), // ao dia: 33 = 0,033%
          days_to_write_off: Math.max(0, Math.min(120, env.BILLING_CANCEL_AFTER_DAYS)),
        },
        message: `Período: ${inv.periodStart.toLocaleDateString('pt-BR')} - ${inv.periodEnd.toLocaleDateString('pt-BR')} - ${inv.number}`.slice(0, 100),
      },
    },
  };
  let data: efi.BoletoData;
  try {
    data = await efi.createBoleto(payload);
  } catch (e) {
    return recordIssueError(inv, e);
  }
  const chargeId = String(data.charge_id);
  const refs = [...new Set([...(((inv.metadata ?? {}) as { references?: string[] }).references ?? []), chargeId])];
  const r = await updateInvoice(inv.id, {
    provider: 'efi',
    providerReference: chargeId,
    providerStatus: String(data.status ?? 'waiting'),
    status: 'open',
    paymentDetails: boletoDetails(data as Record<string, unknown>),
    metadata: cleanMeta(inv, { references: refs, rail: 'boleto' }),
    syncedAt: new Date(),
  });
  await audit(inv.tenantId, null, 'billing.invoice.issued', { number: inv.number, reference: chargeId, rail: 'boleto' });
  await notifyIssued(r);
  return r;
}

/** Cobrança Pix com vencimento ("cobv"): o QR Code volta na hora; confirmação pelo webhook e pela conferência. */
async function issuePix(inv: Invoice): Promise<Invoice> {
  const prof = await readProfile(inv.tenantId);
  const txid = newTxid(inv.number ?? 'VG');
  const valor: Record<string, unknown> = { original: (inv.amountCents / 100).toFixed(2) };
  if (env.BILLING_FINE_PERCENT > 0) valor.multa = { modalidade: 2, valorPerc: env.BILLING_FINE_PERCENT.toFixed(2) }; // % do valor
  if (env.BILLING_INTEREST_PERCENT_MONTH > 0) valor.juros = { modalidade: 3, valorPerc: env.BILLING_INTEREST_PERCENT_MONTH.toFixed(2) }; // % ao mês, dias corridos
  const payload = {
    calendario: { dataDeVencimento: inv.dueDate, validadeAposVencimento: Math.max(0, Math.min(60, env.BILLING_CANCEL_AFTER_DAYS)) },
    devedor: debtor(prof),
    valor,
    chave: (await pixKey()) ?? '',
    solicitacaoPagador: `${BRAND.name} - ${describe(inv)} - ${inv.number}`.slice(0, 140),
  };
  let charge: efi.DueCharge;
  try {
    charge = await efi.createDueCharge(txid, payload);
  } catch (e) {
    return recordIssueError(inv, e);
  }
  const refs = [...new Set([...(((inv.metadata ?? {}) as { references?: string[] }).references ?? []), txid])];
  const r = await updateInvoice(inv.id, {
    provider: 'efi',
    providerReference: txid,
    providerStatus: String(charge.status ?? 'ATIVA'),
    status: 'open',
    paymentDetails: { txid, pix_copia_e_cola: String(charge.pixCopiaECola) },
    metadata: cleanMeta(inv, { references: refs, rail: 'pix' }),
    syncedAt: new Date(),
  });
  await audit(inv.tenantId, null, 'billing.invoice.issued', { number: inv.number, reference: txid, rail: 'pix' });
  await notifyIssued(r);
  return r;
}

export async function manualInstructions(): Promise<string> {
  return (await getSetting('billing.manual_instructions')) ?? env.BILLING_MANUAL_INSTRUCTIONS;
}

/** Fatura do modo manual: aberta na hora, com as instruções do dono da plataforma. */
async function issueManually(inv: Invoice): Promise<Invoice> {
  const r = await updateInvoice(inv.id, {
    provider: 'manual',
    providerReference: null,
    providerStatus: 'MANUAL',
    status: 'open',
    paymentDetails: { instructions: await manualInstructions() },
    metadata: cleanMeta(inv, { manual: true }),
    syncedAt: new Date(),
  });
  await audit(inv.tenantId, null, 'billing.invoice.issued', { number: inv.number, manual: true });
  await notifyIssued(r);
  return r;
}

// ---------- conferência na Efí ----------

/** Lê a cobrança na Efí e aplica o status na fatura. */
export async function sync(inv: Invoice, amountPaidCents: number | null = null): Promise<Invoice> {
  if (!inv.providerReference || inv.provider !== 'efi') return inv;
  if (isPix(inv)) return syncPix(inv);
  const data = await efi.charge(inv.providerReference);
  const status = String(data.status ?? '');
  const details = boletoDetails(data as Record<string, unknown>);
  const hadDetails = hasPaymentData(inv);
  let r = await updateInvoice(inv.id, { providerStatus: status || inv.providerStatus, paymentDetails: { ...(inv.paymentDetails ?? {}), ...details }, syncedAt: new Date() });
  if (PAID_STATUSES.includes(status)) {
    // o valor recebido (com multa e juros) vem na notificação
    await markPaid(r, amountPaidCents ?? r.amountCents, status === 'settled' ? 'MANUAL' : 'BOLETO');
  } else if (VOID_STATUSES.includes(status) && r.status === 'open') {
    r = await updateInvoice(r.id, { status: 'void', metadata: { ...(r.metadata ?? {}), void_reason: status } });
    await audit(r.tenantId, null, 'billing.invoice.void', { number: r.number, status });
  } else if (!hadDetails && Object.keys(details).length && r.status === 'open') {
    await notifyIssued(r);
  }
  if (OVERDUE_STATUSES.includes(status)) await flagOverdue((await getInvoice(r.id))!);
  return (await getInvoice(r.id))!;
}

async function syncPix(inv: Invoice): Promise<Invoice> {
  const c = await efi.dueCharge(inv.providerReference!);
  const status = String(c.status ?? '');
  let r = await updateInvoice(inv.id, {
    providerStatus: status || inv.providerStatus,
    paymentDetails: { ...(inv.paymentDetails ?? {}), txid: inv.providerReference!, ...(c.pixCopiaECola ? { pix_copia_e_cola: c.pixCopiaECola } : {}) },
    syncedAt: new Date(),
  });
  if (PAID_STATUSES.includes(status)) {
    const payments = Array.isArray(c.pix) ? c.pix : [];
    const received = payments.reduce((a, p) => a + toCents(p.valor), 0);
    const at = payments[0]?.horario ? new Date(payments[0].horario) : new Date();
    await markPaid(r, received > 0 ? received : r.amountCents, 'PIX', Number.isNaN(at.getTime()) ? new Date() : at);
  } else if (VOID_STATUSES.includes(status) && r.status === 'open') {
    r = await updateInvoice(r.id, { status: 'void', metadata: { ...(r.metadata ?? {}), void_reason: status } });
    await audit(r.tenantId, null, 'billing.invoice.void', { number: r.number, status });
  }
  return (await getInvoice(r.id))!;
}

/** Baixa da fatura: libera o plano, o período e reativa a empresa. Idempotente (trava a linha). */
export async function markPaid(inv: Invoice, amountPaidCents: number | null, method: string, paidAt: Date = new Date(), actor: string | null = null): Promise<void> {
  const paid = await db.transaction(async (tx) => {
    const [locked] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, inv.id)).for('update');
    if (!locked || locked.status === 'paid') return null;
    const [u] = await tx
      .update(schema.invoices)
      .set({ status: 'paid', paidAt, amountPaidCents: amountPaidCents ?? locked.amountCents, paymentMethod: method, updatedAt: new Date() })
      .where(eq(schema.invoices.id, inv.id))
      .returning();
    return u!;
  });
  if (!paid) return;

  const t = await tenantOf(paid.tenantId);
  if (paid.type === 'subscription') {
    const stillOverdue = await hasOverdueInvoices(paid.tenantId, paid.id);
    await db
      .update(schema.tenants)
      .set({
        plan: paid.plan,
        billingInterval: paid.billingInterval,
        currentPeriodStart: paid.periodStart,
        currentPeriodEnd: paid.periodEnd,
        pendingPlan: null,
        pendingInterval: null,
        cancelAtPeriodEnd: false,
        trialEndsAt: null,
        ...(stillOverdue ? {} : { pastDueSince: null, status: 'active' as const }),
      })
      .where(eq(schema.tenants.id, t.id));
  } else if (paid.type === 'upgrade' && PLANS[paid.plan as PlanId]) {
    await db.update(schema.tenants).set({ plan: paid.plan, pendingPlan: null, pendingInterval: null }).where(eq(schema.tenants.id, t.id));
  }
  await refreshTenant(t.id);
  await audit(t.id, actor, 'billing.invoice.paid', { number: paid.number, amountPaidCents: paid.amountPaidCents, method, type: paid.type });
  await notifyTenant(t.id, `Pagamento confirmado: fatura ${paid.number}`, {
    title: 'Pagamento confirmado',
    intro: `Recebemos o pagamento da fatura ${paid.number} (${brl(paid.amountPaidCents ?? paid.amountCents)}). Obrigado!\n${describe(paid)}: liberado até ${paid.periodEnd.toLocaleDateString('pt-BR')}.`,
    button: { label: 'Abrir o painel', link: env.WEB_URL },
  });
}

async function hasOverdueInvoices(tenantId: string, exceptId?: string): Promise<boolean> {
  const rows = await db
    .select({ id: schema.invoices.id })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.tenantId, tenantId), eq(schema.invoices.type, 'subscription'), eq(schema.invoices.status, 'open'), lt(schema.invoices.dueDate, today()), exceptId ? ne(schema.invoices.id, exceptId) : undefined))
    .limit(1);
  return rows.length > 0;
}

/** Renovação vencida: a empresa fica em atraso (suspensa depois de BILLING_SUSPEND_AFTER_DAYS). */
export async function flagOverdue(inv: Invoice): Promise<void> {
  if (inv.status !== 'open' || inv.type !== 'subscription' || inv.dueDate >= today()) return;
  const t = await tenantOf(inv.tenantId);
  if (!hasActivePlan(t) || t.pastDueSince) return;
  await db.update(schema.tenants).set({ pastDueSince: new Date(`${inv.dueDate}T23:59:59Z`), status: 'past_due' }).where(eq(schema.tenants.id, t.id));
  await refreshTenant(t.id);
  await audit(t.id, null, 'billing.invoice.overdue', { number: inv.number, dueDate: inv.dueDate });
  await notifyTenant(t.id, `Fatura ${inv.number} vencida`, {
    title: 'Pagamento em atraso',
    intro: `A fatura ${inv.number} venceu em ${new Date(`${inv.dueDate}T12:00:00Z`).toLocaleDateString('pt-BR')}. Pague com Pix ou boleto para não interromper o atendimento.\nDepois de ${env.BILLING_SUSPEND_AFTER_DAYS} dias de atraso, o robô e o painel ficam suspensos até o pagamento.`,
    button: { label: 'Pagar agora', link: invoiceLink(inv) },
  });
}

// ---------- ciclo (a cada 15 minutos) ----------

export async function ready(): Promise<boolean> {
  return (await provider()) === 'manual' || (await methodFor(null)) !== null;
}

export async function runCycle(): Promise<{ renewed: number; overdue: number; suspended: number; reconciled: number }> {
  const renewed = await renewDue();
  const { overdue, suspended } = await markOverdue();
  const reconciled = (await ready()) ? await reconcileOpen() : 0;
  await putSetting('billing.last_cycle_at', new Date().toISOString());
  return { renewed, overdue, suspended, reconciled };
}

export async function renewDue(): Promise<number> {
  const due = await db
    .select()
    .from(schema.tenants)
    .where(and(ne(schema.tenants.plan, 'trial'), ne(schema.tenants.status, 'cancelled'), lte(schema.tenants.currentPeriodEnd, new Date())))
    .limit(500);
  let n = 0;
  for (const t of due) {
    try {
      if (await renew(t)) n++;
    } catch (e) {
      logger.error({ err: e, tenantId: t.id }, 'falha ao renovar assinatura');
    }
  }
  return n;
}

export async function renew(t: typeof schema.tenants.$inferSelect): Promise<Invoice | null> {
  if (t.cancelAtPeriodEnd) {
    await endSubscription(t.id);
    return null;
  }
  const interval = ((t.pendingInterval || t.billingInterval || 'monthly') as Interval);
  if (t.billingExempt) {
    const start = t.currentPeriodEnd ?? new Date();
    await db
      .update(schema.tenants)
      .set({ plan: (t.pendingPlan ?? t.plan) as PlanId, currentPeriodStart: start, currentPeriodEnd: periodEnd(start, interval), pendingPlan: null, pendingInterval: null })
      .where(eq(schema.tenants.id, t.id));
    await refreshTenant(t.id);
    return null;
  }
  const start = t.currentPeriodEnd!;
  const [existing] = await db
    .select({ id: schema.invoices.id })
    .from(schema.invoices)
    .where(and(eq(schema.invoices.tenantId, t.id), eq(schema.invoices.type, 'subscription'), eq(schema.invoices.periodStart, start)));
  if (existing) return null;
  let plan = (t.pendingPlan ?? t.plan) as PlanId;
  let iv = interval;
  let price = priceCents(plan, iv);
  if (price === null) {
    plan = t.plan as PlanId;
    iv = (t.billingInterval as Interval) || 'monthly';
    price = priceCents(plan, iv);
  }
  if (price === null) {
    await audit(t.id, null, 'billing.invoice.renewal_skipped', { reason: 'plano sem preço', plan });
    return null;
  }
  const inv = await createInvoice(t.id, 'subscription', plan, iv, start, periodEnd(start, iv), [planLine(plan, iv, price)]);
  try {
    return await issue(inv);
  } catch (e) {
    logger.warn({ err: e, invoice: inv.number }, 'emissão da renovação falhou; a conferência tenta de novo');
    return inv;
  }
}

/** Fim do período de quem pediu para cancelar. */
export async function endSubscription(tenantId: string): Promise<void> {
  await db
    .update(schema.tenants)
    .set({ status: 'cancelled', cancelAtPeriodEnd: false, pendingPlan: null, pendingInterval: null })
    .where(eq(schema.tenants.id, tenantId));
  await refreshTenant(tenantId);
  await audit(tenantId, null, 'billing.subscription.ended', {});
  await notifyTenant(tenantId, 'Sua assinatura terminou', {
    title: 'Assinatura encerrada',
    intro: 'Sua assinatura terminou e o robô parou de responder. Seus dados continuam guardados: assine de novo quando quiser.',
    button: { label: 'Ver planos', link: `${env.WEB_URL}/planos` },
  });
}

export async function markOverdue(): Promise<{ overdue: number; suspended: number }> {
  const open = await db
    .select()
    .from(schema.invoices)
    .where(and(eq(schema.invoices.status, 'open'), lt(schema.invoices.dueDate, today())))
    .limit(1000);
  let overdue = 0;
  for (const inv of open) {
    if (inv.type === 'upgrade') {
      await cancelInvoice(inv); // upgrade não pago no prazo: só deixa de valer
      continue;
    }
    await flagOverdue(inv);
    overdue++;
  }
  // atraso longo: suspende (pagou, volta sozinho em markPaid)
  const limit = addDays(new Date(), -env.BILLING_SUSPEND_AFTER_DAYS);
  const late = await db
    .update(schema.tenants)
    .set({ status: 'suspended' })
    .where(and(eq(schema.tenants.status, 'past_due'), lte(schema.tenants.pastDueSince, limit)))
    .returning({ id: schema.tenants.id });
  for (const t of late) {
    await refreshTenant(t.id);
    await audit(t.id, null, 'billing.tenant.suspended', { reason: 'overdue' });
  }
  return { overdue, suspended: late.length };
}

/** Avisos perdidos e emissões que falharam são pegos aqui. */
export async function reconcileOpen(): Promise<number> {
  const stale = addDays(new Date(), 0);
  stale.setMinutes(stale.getMinutes() - 30);
  const rows = await db
    .select()
    .from(schema.invoices)
    .where(and(eq(schema.invoices.status, 'open'), ne(schema.invoices.provider, 'manual'), or(isNull(schema.invoices.syncedAt), lt(schema.invoices.syncedAt, stale))))
    .orderBy(asc(schema.invoices.createdAt))
    .limit(300);
  let n = 0;
  for (const inv of rows) {
    if (!inv.providerReference) {
      if (Number((inv.metadata as Record<string, unknown>)?.issue_attempts ?? 0) < MAX_ISSUE_ATTEMPTS) {
        await issue(inv).catch((e) => logger.warn({ err: e, invoice: inv.number }, 'nova tentativa de emissão falhou'));
      }
      continue;
    }
    await billingQueue.add('sync', { kind: 'sync', invoiceId: inv.id }, { jobId: `sync-${inv.id}-${Math.floor(Date.now() / 60_000)}`, removeOnComplete: 1000, removeOnFail: 1000 });
    n++;
  }
  return n;
}

// ---------- avisos da Efí ----------

/** Avisos de Pix da chave (padrão do Banco Central): {"pix": [{"txid": ...}]}. Só o txid é usado; a cobrança é relida. */
export async function handlePixWebhook(payload: unknown): Promise<number> {
  const list = Array.isArray((payload as { pix?: unknown[] })?.pix) ? (payload as { pix: unknown[] }).pix : [];
  const txids = list.map((p) => String((p as { txid?: unknown })?.txid ?? '')).filter(Boolean);
  let n = 0;
  if (txids.length) {
    const rows = await db.select({ id: schema.invoices.id }).from(schema.invoices).where(and(eq(schema.invoices.provider, 'efi'), inArray(schema.invoices.providerReference, txids)));
    for (const r of rows) {
      await billingQueue.add('sync', { kind: 'sync', invoiceId: r.id }, { removeOnComplete: 1000, removeOnFail: 1000 });
      n++;
    }
  }
  await putSetting('efi.last_webhook_at', new Date().toISOString());
  return n;
}

/** Notificação do boleto: a Efí manda só um token; as mudanças são lidas na API e cada cobrança de novo. */
export async function handleChargeNotification(token: string): Promise<number> {
  const charges = new Map<string, number | null>();
  for (const ch of await efi.notification(token)) {
    const id = String(ch.identifiers?.charge_id ?? '');
    if (!id) continue;
    const value = ch.status?.current === 'paid' && typeof ch.value === 'number' ? ch.value : (charges.get(id) ?? null);
    charges.set(id, value);
  }
  let n = 0;
  if (charges.size) {
    const rows = await db
      .select({ id: schema.invoices.id, ref: schema.invoices.providerReference })
      .from(schema.invoices)
      .where(and(eq(schema.invoices.provider, 'efi'), inArray(schema.invoices.providerReference, [...charges.keys()])));
    for (const r of rows) {
      await billingQueue.add('sync', { kind: 'sync', invoiceId: r.id, amountPaidCents: charges.get(r.ref!) ?? null }, { removeOnComplete: 1000, removeOnFail: 1000 });
      n++;
    }
  }
  await putSetting('efi.last_webhook_at', new Date().toISOString());
  return n;
}

// ---------- ações sobre faturas ----------

export async function getInvoice(id: string, tenantId?: string): Promise<Invoice | null> {
  const [r] = await db
    .select()
    .from(schema.invoices)
    .where(and(eq(schema.invoices.id, id), tenantId ? eq(schema.invoices.tenantId, tenantId) : undefined));
  return r ?? null;
}

/** Cancela a cobrança no banco (a fatura em si fica como está). */
async function cancelAtBank(inv: Invoice) {
  if (!inv.providerReference || inv.provider !== 'efi' || VOID_STATUSES.includes(inv.providerStatus ?? '')) return;
  try {
    if (isPix(inv)) await efi.cancelDueCharge(inv.providerReference);
    else await efi.cancelCharge(inv.providerReference);
  } catch (e) {
    logger.warn({ err: e, invoice: inv.number }, 'não foi possível cancelar a cobrança na Efí');
  }
}

/** Nova cobrança para uma fatura não paga (boleto vencido, dados do pagador mudaram, troca Pix <-> boleto). */
export async function reissue(inv: Invoice): Promise<Invoice> {
  if (inv.status === 'paid') return inv;
  await cancelAtBank(inv);
  const md = { ...(inv.metadata ?? {}) } as Record<string, unknown>;
  for (const k of ['void_reason', 'issue_attempts', 'issue_error', 'notified_at', 'rail']) delete md[k];
  const r = await updateInvoice(inv.id, {
    status: 'open',
    providerReference: null,
    providerStatus: null,
    paymentDetails: null,
    dueDate: dateOnly(addDays(new Date(), env.BILLING_DUE_DAYS)),
    metadata: md,
    provider: await provider(),
  });
  return issue(r);
}

export async function cancelInvoice(inv: Invoice, actor: string | null = null): Promise<void> {
  if (inv.status !== 'open') return;
  await cancelAtBank(inv);
  await updateInvoice(inv.id, { status: 'void', metadata: { ...(inv.metadata ?? {}), void_reason: 'superseded' } });
  await audit(inv.tenantId, actor, 'billing.invoice.cancelled', { number: inv.number });
}

async function voidOpenInvoices(tenantId: string, type: 'subscription' | 'upgrade') {
  const rows = await db.select().from(schema.invoices).where(and(eq(schema.invoices.tenantId, tenantId), eq(schema.invoices.type, type), eq(schema.invoices.status, 'open')));
  for (const r of rows) await cancelInvoice(r);
}

/** Pagamento simulado: modo manual com BILLING_ALLOW_SIMULATED_PAYMENTS, ou homologação da Efí. */
export async function canSimulate(inv?: Invoice): Promise<boolean> {
  if (inv && inv.provider === 'efi') return (await isSandbox()) && !!inv.providerReference;
  return env.BILLING_ALLOW_SIMULATED_PAYMENTS === 'true';
}

export async function simulatePayment(inv: Invoice, actor: string | null): Promise<void> {
  if (!(await canSimulate(inv))) throw new AppError(403, 'Pagamentos só podem ser simulados no modo de testes ou na homologação da Efí.', 'simulate_not_allowed');
  if (inv.provider === 'manual') return markPaid(inv, inv.amountCents, 'SIMULATED', new Date(), actor);
  // homologação: o boleto recebe baixa pela API; a cobrança Pix não tem pagamento lá, então registra direto
  if (isPix(inv)) return markPaid(inv, inv.amountCents, 'SIMULATED', new Date(), actor);
  await efi.settleCharge(inv.providerReference!);
  await sync(inv);
}

// ---------- avisos ao cliente ----------

export const invoiceLink = (inv: Pick<Invoice, 'id'>) => `${env.WEB_URL}/planos/fatura/${inv.id}`;

async function notifyTenant(tenantId: string, subject: string, content: Parameters<typeof emailLayout>[0]) {
  const prof = await readProfile(tenantId);
  const owners = await db
    .select({ email: schema.users.email })
    .from(schema.users)
    .where(and(eq(schema.users.tenantId, tenantId), inArray(schema.users.role, ['owner', 'admin']), eq(schema.users.active, true)));
  const to = [...new Set([prof.email, ...owners.map((o) => o.email)].filter(Boolean))];
  for (const email of to) {
    await emailQueue.add('email', { to: email, subject: `${subject} · ${BRAND.name}`, ...emailLayout(content) }, { attempts: 5, backoff: { type: 'exponential', delay: 15_000 }, removeOnComplete: 500, removeOnFail: 1000 });
  }
}

/** Fatura disponível (uma vez por emissão), com o código Pix e/ou a linha do boleto. */
export async function notifyIssued(inv: Invoice): Promise<void> {
  const md = (inv.metadata ?? {}) as Record<string, unknown>;
  if (md.notified_at) return;
  await updateInvoice(inv.id, { metadata: { ...md, notified_at: new Date().toISOString() } });
  const d = inv.paymentDetails ?? {};
  const codes = [
    d.pix_copia_e_cola ? { label: 'Pix copia e cola', value: d.pix_copia_e_cola } : null,
    d.linha_digitavel ? { label: 'Linha digitável do boleto', value: d.linha_digitavel } : null,
    d.instructions ? { label: 'Como pagar', value: d.instructions } : null,
  ].filter((x): x is { label: string; value: string } => !!x);
  await notifyTenant(inv.tenantId, `Fatura ${inv.number} disponível`, {
    title: 'Sua fatura está disponível',
    intro: `${describe(inv)}\nValor: ${brl(inv.amountCents)}\nVencimento: ${new Date(`${inv.dueDate}T12:00:00Z`).toLocaleDateString('pt-BR')}`,
    codes,
    button: { label: 'Ver fatura e pagar', link: invoiceLink(inv) },
    outro: 'Pagamentos por Pix são confirmados em segundos; boleto, em até 3 dias úteis.',
  });
}

// ---------- visão para o painel ----------

export async function invoiceView(inv: Invoice) {
  const d = inv.paymentDetails ?? {};
  const qrSvg = d.pix_copia_e_cola ? await QRCode.toString(d.pix_copia_e_cola, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) : null;
  return {
    id: inv.id,
    number: inv.number,
    type: inv.type,
    plan: inv.plan,
    planName: PLANS[inv.plan as PlanId]?.name ?? inv.plan,
    billingInterval: inv.billingInterval,
    description: describe(inv),
    lines: inv.lines,
    amountCents: inv.amountCents,
    amountPaidCents: inv.amountPaidCents,
    status: inv.status,
    dueDate: inv.dueDate,
    overdue: inv.status === 'open' && inv.dueDate < today(),
    periodStart: inv.periodStart,
    periodEnd: inv.periodEnd,
    provider: inv.provider,
    rail: isManualInvoice(inv) ? 'manual' : isPix(inv) ? 'pix' : inv.providerReference ? 'boleto' : null,
    pixCode: d.pix_copia_e_cola ?? null,
    qrSvg,
    boletoLine: d.linha_digitavel ?? null,
    boletoUrl: d.boleto_url?.startsWith('https://') ? d.boleto_url : null,
    instructions: d.instructions ?? null,
    issueError: !inv.providerReference && inv.provider === 'efi' ? (((inv.metadata ?? {}) as Record<string, unknown>).issue_error as string | undefined) ?? null : null,
    paidAt: inv.paidAt,
    paymentMethod: inv.paymentMethod,
    createdAt: inv.createdAt,
    canSimulate: inv.status === 'open' && (await canSimulate(inv)),
  };
}

/** Conferência pedida pela tela de pagamento (que pergunta a cada poucos segundos): na Efí, no máximo a cada 20 s. */
export async function checkFromScreen(inv: Invoice): Promise<Invoice> {
  if (inv.status !== 'open' || inv.provider !== 'efi' || !inv.providerReference) return inv;
  if (inv.syncedAt && Date.now() - inv.syncedAt.getTime() < 20_000) return inv;
  try {
    return await sync(inv);
  } catch (e) {
    logger.warn({ err: e, invoice: inv.number }, 'conferência na Efí falhou');
    return inv;
  }
}

