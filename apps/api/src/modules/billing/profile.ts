import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '../../db/client.js';
import { decrypt, encrypt } from '../../lib/crypto.js';
import * as efi from '../../lib/efi/settings.js';
import { getSetting } from '../../lib/platform-settings.js';
import { env } from '../../config/env.js';

/**
 * Dados de quem paga a assinatura (nome, CPF/CNPJ, e-mail, telefone e a forma de pagamento
 * escolhida), guardados criptografados na empresa. O boleto da Efí pede nome, CPF/CNPJ e telefone;
 * o Pix com vencimento, nome e CPF/CNPJ.
 */
export const PIX = 'pix';
export const BOLETO = 'boleto';
export type Method = typeof PIX | typeof BOLETO;

export interface Profile {
  name: string;
  document: string;
  email: string;
  phone: string;
  paymentMethod: Method | '';
}

import { digits, localPhone, validCnpj, validCpf, validDocument, validPhone } from './documents.js';
export { digits, localPhone, validCnpj, validCpf, validDocument };

export async function provider(): Promise<'efi' | 'manual'> {
  const v = (await getSetting('billing.provider')) ?? env.BILLING_PROVIDER;
  return v === 'efi' ? 'efi' : 'manual';
}

/** Formas de pagamento que a plataforma consegue cobrar agora (Pix primeiro: confirma na hora). */
export async function methods(): Promise<Method[]> {
  if ((await provider()) !== 'efi') return [];
  const out: Method[] = [];
  if (await efi.pixReady()) out.push(PIX);
  if (await efi.isConfigured()) out.push(BOLETO);
  return out;
}

/** Forma usada nas faturas: a escolhida pelo cliente, se disponível; senão a primeira disponível. */
export async function methodFor(chosen: string | null | undefined): Promise<Method | null> {
  const available = await methods();
  if (chosen && available.includes(chosen as Method)) return chosen as Method;
  return available[0] ?? null;
}

export const ProfileInput = z.object({
  name: z.string().trim().min(3, 'Informe o nome completo ou a razão social.').max(100),
  document: z.string().trim().max(20).refine(validDocument, 'CPF ou CNPJ inválido.'),
  email: z.string().trim().email('E-mail inválido.').max(100),
  phone: z.string().trim().max(20).optional().default(''),
  paymentMethod: z.enum([PIX, BOLETO], { message: 'Escolha Pix ou boleto.' }).nullish(),
});

export async function readProfile(tenantId: string): Promise<Profile> {
  const [t] = await db.select({ p: schema.tenants.billingProfile }).from(schema.tenants).where(eq(schema.tenants.id, tenantId));
  const empty: Profile = { name: '', document: '', email: '', phone: '', paymentMethod: '' };
  if (!t?.p) return empty;
  try {
    return { ...empty, ...(JSON.parse(decrypt(t.p)) as Partial<Profile>) };
  } catch {
    return empty;
  }
}

export async function saveProfile(tenantId: string, input: z.infer<typeof ProfileInput>): Promise<Profile> {
  const p: Profile = {
    name: input.name.trim(),
    document: digits(input.document),
    email: input.email.trim().toLowerCase(),
    phone: localPhone(input.phone),
    paymentMethod: input.paymentMethod ?? '',
  };
  await db.update(schema.tenants).set({ billingProfile: encrypt(JSON.stringify(p)) }).where(eq(schema.tenants.id, tenantId));
  return p;
}

/** O que falta nos dados para emitir a fatura (vazio = completo). */
export async function missingFields(p: Profile): Promise<string[]> {
  const out: string[] = [];
  if (p.name.length < 3) out.push('name');
  if (!validDocument(p.document)) out.push('document');
  if (!z.string().email().safeParse(p.email).success) out.push('email');
  // o boleto da Efí exige telefone com DDD
  if ((await methodFor(p.paymentMethod)) === BOLETO && !validPhone(p.phone)) out.push('phone');
  return out;
}

/** Devedor da cobrança Pix (padrão do Banco Central). */
export function debtor(p: Profile): Record<string, string> {
  const doc = digits(p.document);
  return { [doc.length === 14 ? 'cnpj' : 'cpf']: doc, nome: p.name.slice(0, 200) };
}

/** Cliente do boleto (API Cobranças): pessoa física ou jurídica. */
export function boletoCustomer(p: Profile): Record<string, unknown> {
  const doc = digits(p.document);
  const name = p.name.slice(0, 255);
  const customer: Record<string, unknown> = doc.length === 14 ? { juridical_person: { corporate_name: name, cnpj: doc } } : { name, cpf: doc };
  if (p.email) customer.email = p.email.slice(0, 255);
  const phone = localPhone(p.phone);
  if (phone) customer.phone_number = phone;
  return customer;
}

/** Para mostrar no painel sem expor tudo: CPF/CNPJ mascarado. */
export function masked(p: Profile): Profile {
  const d = p.document;
  return { ...p, document: d ? `${'•'.repeat(Math.max(0, d.length - 4))}${d.slice(-4)}` : '' };
}
