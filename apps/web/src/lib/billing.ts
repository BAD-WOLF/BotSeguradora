import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { PlanId } from './plans';

export type Method = 'pix' | 'boleto';

export interface BillingProfile {
  name: string;
  document: string;
  email: string;
  phone: string;
  paymentMethod: Method | '';
}

export interface ProfileAnswer {
  profile: BillingProfile;
  missing: string[];
  methods: Method[];
  provider: 'efi' | 'manual';
}

export interface Subscription {
  plan: PlanId;
  status: 'active' | 'past_due' | 'suspended' | 'cancelled';
  interval: 'monthly' | 'yearly' | null;
  currentPeriodEnd: string | null;
  pendingPlan: PlanId | null;
  pendingInterval: 'monthly' | 'yearly' | null;
  cancelAtPeriodEnd: boolean;
  pastDueSince: string | null;
  trialEndsAt: string | null;
  provider: 'efi' | 'manual';
  methods: Method[];
  openInvoiceId: string | null;
}

export interface InvoiceView {
  id: string;
  number: string;
  type: 'subscription' | 'upgrade';
  plan: PlanId;
  planName: string;
  billingInterval: 'monthly' | 'yearly';
  description: string;
  lines: { code: string; description: string; amountCents: number }[];
  amountCents: number;
  amountPaidCents: number | null;
  status: 'open' | 'paid' | 'void';
  dueDate: string;
  overdue: boolean;
  periodStart: string;
  periodEnd: string;
  provider: 'efi' | 'manual';
  rail: 'pix' | 'boleto' | 'manual' | null;
  pixCode: string | null;
  qrSvg: string | null;
  boletoLine: string | null;
  boletoUrl: string | null;
  instructions: string | null;
  issueError: string | null;
  paidAt: string | null;
  paymentMethod: string | null;
  canSimulate: boolean;
}

export interface InvoiceRow {
  id: string;
  number: string;
  description: string;
  amountCents: number;
  status: 'open' | 'paid' | 'void';
  dueDate: string;
  paidAt: string | null;
  overdue: boolean;
}

export interface CheckoutAnswer {
  action: 'checkout' | 'upgrade' | 'upgraded' | 'scheduled' | 'kept' | 'contact';
  message: string;
  invoice: InvoiceView | null;
}

export const useSubscription = (enabled = true) => useQuery({ enabled, queryKey: ['subscription'], queryFn: () => api<Subscription>('/billing/subscription') });
export const useBillingProfile = (enabled = true) => useQuery({ enabled, queryKey: ['billing-profile'], queryFn: () => api<ProfileAnswer>('/billing/profile') });
export const useInvoices = () => useQuery({ queryKey: ['invoices'], queryFn: () => api<InvoiceRow[]>('/billing/invoices') });

export const dueLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR');

/** CPF (000.000.000-00) ou CNPJ (00.000.000/0000-00) enquanto digita. */
export function maskDocument(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
}

export function maskPhone(v: string): string {
  const d = v.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export const STATUS_LABEL: Record<Subscription['status'], string> = {
  active: 'Em dia',
  past_due: 'Pagamento em atraso',
  suspended: 'Suspensa por falta de pagamento',
  cancelled: 'Cancelada',
};
