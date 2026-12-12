import { useQuery } from '@tanstack/react-query';
import type { IconName } from '../components/icons';
import { api } from './api';
import type { Usage } from './types';

/** Recursos que dependem do plano (os mesmos nomes da API). */
export type Feature = 'images' | 'reminders' | 'forms' | 'googleCalendar' | 'apiAccess' | 'webhooks';

export type PlanId = 'trial' | 'starter' | 'pro' | 'business' | 'enterprise';

export interface PlanInfo {
  id: PlanId;
  name: string;
  audience: string;
  priceCents: number;
  yearlyCents: number;
  recommended?: boolean;
  instances: number;
  resources: number;
  users: number;
  flows: number;
  monthlyMessages: number;
  storageMb: number;
  images: boolean;
  reminders: boolean;
  forms: boolean;
  googleCalendar: boolean;
  apiAccess: boolean;
  webhooks: boolean;
}

/** Ordem de venda: do menor para o maior. O teste grátis fica fora da vitrine. */
export const PLAN_ORDER: PlanId[] = ['starter', 'pro', 'business', 'enterprise'];

export const FEATURE_INFO: Record<Feature, { label: string; icon: IconName; benefit: string }> = {
  images: { label: 'Fotos no robô', icon: 'camera', benefit: 'O cliente vê a foto do corte, do prato ou do serviço e escolhe pelo número.' },
  reminders: { label: 'Lembretes automáticos', icon: 'bell', benefit: 'Um dia antes, o cliente recebe um lembrete e confirma com 1. Menos cadeira vazia.' },
  forms: { label: 'Formulários', icon: 'form', benefit: 'O robô faz as perguntas (nome, placa, CPF...) e as respostas chegam prontas no painel.' },
  googleCalendar: { label: 'Google Agenda', icon: 'calendarDays', benefit: 'Cada horário marcado aparece sozinho na sua agenda do Google, no celular.' },
  apiAccess: { label: 'API para programadores', icon: 'code', benefit: 'Ligue o Sempraberto ao seu sistema, site ou app.' },
  webhooks: { label: 'Webhooks', icon: 'rocket', benefit: 'Seu sistema é avisado na hora de cada agendamento ou mensagem.' },
};

export const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Lista pública de planos (vitrine), na ordem de venda. */
export function usePlans() {
  return useQuery({
    queryKey: ['plans'],
    queryFn: () => api<PlanInfo[]>('/billing/plans'),
    select: (all) => PLAN_ORDER.map((id) => all.find((p) => p.id === id)).filter((p): p is PlanInfo => !!p),
    staleTime: 5 * 60_000,
  });
}

/** Todos os planos, inclusive o teste grátis (para mostrar o plano da conta mesmo quando ele não está à venda). */
export function useAllPlans() {
  return useQuery({
    queryKey: ['plans'],
    queryFn: () => api<PlanInfo[]>('/billing/plans'),
    select: (all) => (['trial', ...PLAN_ORDER] as PlanId[]).map((id) => all.find((p) => p.id === id)).filter((p): p is PlanInfo => !!p),
    staleTime: 5 * 60_000,
  });
}

/** Plano da empresa logada e atalho para checar um recurso. */
export function usePlan(enabled = true) {
  const q = useQuery({ enabled, queryKey: ['usage'], queryFn: () => api<Usage>('/billing/usage'), staleTime: 30_000 });
  const plan = (q.data?.plan ?? 'trial') as PlanId;
  const limits = q.data?.limits ?? {};
  // enquanto carrega, não bloqueia nada (evita piscar cadeados)
  const has = (f: Feature) => !q.data || limits[f] === true;
  return { ...q, plan, limits, has, name: String(limits.name ?? ''), isEntry: plan === 'starter' };
}

/** Menor plano (da vitrine) que libera o recurso. */
export function planFor(plans: PlanInfo[] | undefined, f: Feature): PlanInfo | undefined {
  return plans?.find((p) => p[f]);
}

/** Recursos que o plano atual não tem, na ordem em que valem a pena mostrar. */
export const UPSELL_ORDER: Feature[] = ['images', 'reminders', 'googleCalendar', 'forms', 'apiAccess'];
