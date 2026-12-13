import { randomInt } from 'node:crypto';
import { and, count, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import { devMailbox, emailTransport, env } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { hmacSign, safeEqual } from '../../lib/crypto.js';
import { AppError, badRequest } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';
import { sendMail } from '../../lib/mailer.js';
import { getSetting } from '../../lib/platform-settings.js';
import { sendWaCommand } from '../../lib/queues.js';
import { forgetPlan } from '../billing/plans.js';
import { maskPhone } from './phone.js';

export { maskPhone, normalizePhone } from './phone.js';

/*
 * Confirmação do número de WhatsApp de quem cria a conta: um teste grátis por número.
 * Um canal por vez (todos sem custo por mensagem):
 *  - whatsapp (padrão): o código sai pelo WhatsApp conectado na conta de administração do SaaS;
 *  - sms: com o SMS ligado no Admin, o código sai por SMS pelo app "SMS Gateway for Android" (o celular e o
 *    chip da plataforma enviam) e o WhatsApp deixa de enviar códigos;
 *  - simulado: só em desenvolvimento e nos testes; o código vai por e-mail (Mailpit ou caixa de testes).
 */

export type Channel = 'whatsapp' | 'sms' | 'simulado';
const CODE_TTL_MS = 10 * 60_000;
const RESEND_AFTER_MS = 60_000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_DAY = 5;

export const KEYS = {
  required: 'verify.required',
  instance: 'verify.whatsapp_instance',
  smsUrl: 'verify.sms_url',
  smsUser: 'verify.sms_user',
  smsPassword: 'verify.sms_password',
  /** 'true' / 'false'; sem valor, o SMS vale quando está configurado (instalações antigas) */
  smsEnabled: 'verify.sms_enabled',
} as const;

/** Empresas dos administradores do SaaS: só os números delas enviam códigos. */
export async function adminTenantIds(): Promise<string[]> {
  const rows = await db.selectDistinct({ id: schema.users.tenantId }).from(schema.users).where(eq(schema.users.isSuperAdmin, true));
  return rows.map((r) => r.id);
}

/** O número escolhido para os códigos, se ainda é da conta de administração. */
export async function verificationInstance(): Promise<{ id: string; status: string } | null> {
  const id = await getSetting(KEYS.instance);
  if (!id) return null;
  const [i] = await db.select({ id: schema.waInstances.id, status: schema.waInstances.status, tenantId: schema.waInstances.tenantId }).from(schema.waInstances).where(eq(schema.waInstances.id, id));
  if (!i || !(await adminTenantIds()).includes(i.tenantId)) return null;
  return { id: i.id, status: i.status };
}

export async function smsConfigured(): Promise<boolean> {
  return !!((await getSetting(KEYS.smsUrl)) && (await getSetting(KEYS.smsUser)) && (await getSetting(KEYS.smsPassword)));
}

/** SMS ligado: configurado e não desligado no Admin. */
export async function smsEnabled(): Promise<boolean> {
  return (await smsConfigured()) && (await getSetting(KEYS.smsEnabled)) !== 'false';
}

/** Desenvolvimento e testes: nenhum e-mail sai de verdade, então o código pode ir pelo mesmo caminho. */
export const simulatedAllowed = () => emailTransport === 'outbox' || !!devMailbox;

/** O canal em uso: SMS ligado tem a vez; senão, o WhatsApp da conta de administração. */
export async function availableChannels(): Promise<Channel[]> {
  if (await smsEnabled()) return ['sms'];
  if (await verificationInstance()) return ['whatsapp'];
  return simulatedAllowed() ? ['simulado'] : [];
}

/** Exigir a confirmação: ligado por padrão sempre que houver um canal para enviar o código. */
export async function verificationRequired(): Promise<boolean> {
  if ((await getSetting(KEYS.required)) === 'false') return false;
  return (await availableChannels()).length > 0;
}

const hashCode = (codeId: string, code: string) => hmacSign(env.JWT_SECRET, `${codeId}:${code}`);

async function deliver(channel: Channel, phone: string, text: string, email: string) {
  // desenvolvimento e testes: uma cópia do código também vai para o Mailpit (ou a caixa de testes)
  if (channel !== 'simulado' && simulatedAllowed())
    await sendMail({ to: email, subject: 'Código de verificação (cópia de desenvolvimento)', text: `${text}\n\nCópia de desenvolvimento: o original foi ${channel === 'sms' ? 'por SMS' : 'pelo WhatsApp'} para +${phone}.`, html: `<p>${text}</p>` });
  if (channel === 'whatsapp') {
    const inst = await verificationInstance();
    if (!inst) throw new AppError(503, 'O envio pelo WhatsApp não está configurado.');
    // desenvolvimento: o WhatsApp é de mentira e a cópia do código já foi por e-mail
    if (inst.status !== 'connected' && simulatedAllowed()) return;
    if (inst.status !== 'connected') {
      logger.error({ instanceId: inst.id, status: inst.status }, 'o WhatsApp que envia os códigos está desconectado');
      throw new AppError(503, 'Não conseguimos enviar o código agora. Tente de novo em alguns minutos.');
    }
    await sendWaCommand({ type: 'send', instanceId: inst.id, to: phone, text, fromBot: true });
    return;
  }
  if (channel === 'sms') {
    const [url, user, pass] = await Promise.all([getSetting(KEYS.smsUrl), getSetting(KEYS.smsUser), getSetting(KEYS.smsPassword)]);
    if (!url || !user || !pass) throw new AppError(503, 'O envio por SMS não está configurado.');
    await sendSms({ url, user, pass }, phone, text);
    return;
  }
  if (!simulatedAllowed()) throw new AppError(503, 'Envio simulado só existe em desenvolvimento.');
  await sendMail({ to: email, subject: 'Código de verificação (SMS simulado)', text: `${text}\n\nEnvio simulado: em produção este código chega no WhatsApp ou por SMS no número +${phone}.`, html: `<p>${text}</p><p style="color:#666">Envio simulado: em produção este código chega no WhatsApp ou por SMS no número +${phone}.</p>` });
}

/**
 * SMS pelo "SMS Gateway for Android" (código aberto): o próprio celular envia, sem custo por mensagem
 * além do plano do chip. Modo local (http://IP-do-celular:8080/message) ou nuvem
 * (https://api.sms-gate.app/3rdparty/v1/message).
 */
export async function sendSms(cfg: { url: string; user: string; pass: string }, phone: string, text: string) {
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Basic ${Buffer.from(`${cfg.user}:${cfg.pass}`).toString('base64')}` },
    body: JSON.stringify({ textMessage: { text }, phoneNumbers: [`+${phone}`] }),
    signal: AbortSignal.timeout(15_000),
  }).catch((err: unknown) => {
    logger.warn({ err }, 'SMS: gateway fora do ar');
    throw new AppError(502, 'Não foi possível enviar o SMS agora. Tente pelo WhatsApp ou daqui a pouco.');
  });
  if (!res.ok) {
    logger.warn({ status: res.status }, 'SMS: gateway recusou o envio');
    throw new AppError(502, 'Não foi possível enviar o SMS agora. Tente pelo WhatsApp ou daqui a pouco.');
  }
}

export async function sendCode(o: { tenantId: string; userId: string; email: string; phone: string; channel: Channel }) {
  const channels = await availableChannels();
  if (!channels.includes(o.channel)) throw badRequest('Esse jeito de receber o código não está disponível.');
  const since = new Date(Date.now() - 86400_000);
  const [last] = await db
    .select({ createdAt: schema.phoneCodes.createdAt })
    .from(schema.phoneCodes)
    .where(eq(schema.phoneCodes.userId, o.userId))
    .orderBy(desc(schema.phoneCodes.createdAt))
    .limit(1);
  if (last && Date.now() - last.createdAt.getTime() < RESEND_AFTER_MS) {
    const wait = Math.ceil((RESEND_AFTER_MS - (Date.now() - last.createdAt.getTime())) / 1000);
    throw new AppError(429, `Aguarde ${wait} segundos para pedir outro código.`, 'too_soon', { wait });
  }
  const [[byUser], [byPhone]] = await Promise.all([
    db.select({ n: count() }).from(schema.phoneCodes).where(and(eq(schema.phoneCodes.userId, o.userId), gt(schema.phoneCodes.createdAt, since))),
    db.select({ n: count() }).from(schema.phoneCodes).where(and(eq(schema.phoneCodes.phone, o.phone), gt(schema.phoneCodes.createdAt, since))),
  ]);
  if ((byUser?.n ?? 0) >= MAX_SENDS_PER_DAY || (byPhone?.n ?? 0) >= MAX_SENDS_PER_DAY)
    throw new AppError(429, 'Muitos códigos pedidos hoje. Tente de novo amanhã ou fale com o suporte.', 'too_many');

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const [row] = await db
    .insert(schema.phoneCodes)
    .values({ tenantId: o.tenantId, userId: o.userId, phone: o.phone, channel: o.channel, codeHash: 'pendente', expiresAt: new Date(Date.now() + CODE_TTL_MS) })
    .returning({ id: schema.phoneCodes.id });
  await db.update(schema.phoneCodes).set({ codeHash: hashCode(row!.id, code) }).where(eq(schema.phoneCodes.id, row!.id));
  const text = `Sempraberto: seu código é ${code}. Vale por 10 minutos. Não passe este código para ninguém.`;
  try {
    await deliver(o.channel, o.phone, text, o.email);
  } catch (err) {
    // não conta como enviado se não saiu
    await db.delete(schema.phoneCodes).where(eq(schema.phoneCodes.id, row!.id));
    throw err;
  }
  return { sentTo: maskPhone(o.phone), channel: o.channel, resendIn: RESEND_AFTER_MS / 1000, expiresIn: CODE_TTL_MS / 1000 };
}

/** Confere o código. Se o número já liberou um teste grátis em outra empresa, a conta fica sem teste grátis. */
export async function checkCode(o: { tenantId: string; userId: string; code: string }) {
  const [c] = await db
    .select()
    .from(schema.phoneCodes)
    .where(and(eq(schema.phoneCodes.userId, o.userId), isNull(schema.phoneCodes.usedAt), gt(schema.phoneCodes.expiresAt, new Date())))
    .orderBy(desc(schema.phoneCodes.createdAt))
    .limit(1);
  if (!c) throw badRequest('O código venceu. Peça um novo.');
  if (c.attempts >= MAX_ATTEMPTS) throw badRequest('Muitas tentativas erradas. Peça um novo código.');
  await db.update(schema.phoneCodes).set({ attempts: c.attempts + 1 }).where(eq(schema.phoneCodes.id, c.id));
  if (!safeEqual(hashCode(c.id, o.code.replace(/\D/g, '')), c.codeHash)) {
    const left = MAX_ATTEMPTS - c.attempts - 1;
    throw badRequest(left > 0 ? `Código errado. Você ainda tem ${left} ${left === 1 ? 'tentativa' : 'tentativas'}.` : 'Código errado. Peça um novo código.');
  }
  await db.update(schema.phoneCodes).set({ usedAt: new Date() }).where(eq(schema.phoneCodes.id, c.id));

  const [tenant] = await db.select().from(schema.tenants).where(eq(schema.tenants.id, o.tenantId));
  const [other] = await db
    .select({ id: schema.tenants.id })
    .from(schema.tenants)
    .where(and(eq(schema.tenants.trialPhone, c.phone), ne(schema.tenants.id, o.tenantId)));
  const now = new Date();
  await db.update(schema.users).set({ phone: c.phone }).where(eq(schema.users.id, o.userId));
  let trial: 'ok' | 'used' = 'ok';
  if (other) {
    trial = 'used';
    // número já usado: confirma o número, mas encerra o teste grátis desta conta
    await db
      .update(schema.tenants)
      .set({ phoneVerifiedAt: now, ...(tenant?.plan === 'trial' ? { trialEndsAt: now } : {}) })
      .where(eq(schema.tenants.id, o.tenantId));
  } else {
    try {
      await db.update(schema.tenants).set({ phoneVerifiedAt: now, trialPhone: tenant?.trialPhone ?? c.phone }).where(eq(schema.tenants.id, o.tenantId));
    } catch {
      // duas contas confirmando o mesmo número ao mesmo tempo: a trava do banco decide quem fica com o teste
      trial = 'used';
      await db.update(schema.tenants).set({ phoneVerifiedAt: now, ...(tenant?.plan === 'trial' ? { trialEndsAt: now } : {}) }).where(eq(schema.tenants.id, o.tenantId));
    }
  }
  forgetPlan(o.tenantId);
  return { ok: true, phone: maskPhone(c.phone), trial };
}

/** O teste grátis só conecta WhatsApp depois de o dono confirmar o número. */
export async function assertPhoneVerified(tenantId: string) {
  const [t] = await db.select({ plan: schema.tenants.plan, phoneVerifiedAt: schema.tenants.phoneVerifiedAt }).from(schema.tenants).where(eq(schema.tenants.id, tenantId));
  if (!t || t.phoneVerifiedAt || t.plan !== 'trial') return;
  if (!(await verificationRequired())) return;
  throw new AppError(403, 'Confirme o seu número de WhatsApp para começar o teste grátis.', 'phone_unverified');
}
