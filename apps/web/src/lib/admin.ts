/** Textos do Admin do SaaS: planos, situações e o histórico em português simples. */

export const PLAN_NAMES: Record<string, string> = {
  trial: 'Teste grátis',
  starter: 'Essencial',
  pro: 'Profissional',
  business: 'Equipe',
  enterprise: 'Rede',
};

export const STATUS_NAMES: Record<string, string> = {
  active: 'Em dia',
  past_due: 'Pagamento atrasado',
  suspended: 'Suspensa',
  cancelled: 'Cancelada',
};

export const statusColor = (s: string) => (s === 'active' ? 'green' : s === 'past_due' ? 'yellow' : 'red') as 'green' | 'yellow' | 'red';

export interface AdminTenantRow {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: string;
  /** overdue (atraso), cancelled (fim da assinatura) ou admin (parada pelo dono do SaaS) */
  suspensionReason?: string | null;
  trialEndsAt: string | null;
  billingExempt: boolean;
  phoneVerifiedAt: string | null;
  createdAt: string;
  instances: number;
  owner: { name: string; email: string; phone: string | null } | null;
}

export const SUSPENSION_REASON: Record<string, string> = {
  overdue: 'Por atraso no pagamento: volta sozinha quando a fatura for paga.',
  cancelled: 'A assinatura terminou: volta sozinha se assinar de novo.',
  admin: 'Parada por você (Admin): pagar uma fatura não libera. Só o Admin libera, mudando a situação para Ativa.',
};

/** Situação do teste grátis em uma frase. */
export function trialText(t: { plan: string; trialEndsAt: string | null }) {
  if (t.plan !== 'trial') return '';
  if (!t.trialEndsAt) return 'sem prazo';
  const days = Math.ceil((new Date(t.trialEndsAt).getTime() - Date.now()) / 86400000);
  return days > 0 ? `${days} dia(s) restantes` : 'acabou';
}

const ACTIONS: Record<string, string> = {
  'admin.impersonate.start': 'Admin do SaaS entrou na conta',
  'admin.impersonate.stop': 'Admin do SaaS saiu da conta',
  'admin.impersonated.action': 'Admin do SaaS mudou algo dentro da conta',
  'admin.tenant.update': 'Admin do SaaS alterou a empresa',
  'admin.user.update': 'Admin do SaaS alterou uma pessoa',
  'admin.user.password_reset': 'Admin do SaaS mandou o link de senha nova',
  'admin.google.client.update': 'Admin do SaaS configurou o Google próprio',
  'admin.google.client.remove': 'Admin do SaaS removeu o Google próprio',
  'admin.google.disconnect': 'Admin do SaaS desconectou o Google Agenda',
  'google.client.update': 'Google próprio configurado',
  'google.client.remove': 'Google próprio removido',
  'phone.verified': 'WhatsApp do dono confirmado',
  'onboarding.done': 'Assistente concluído',
  'user.refresh_reuse': 'Sessão encerrada por segurança',
};

export function actionText(a: { action: string; meta?: unknown }) {
  const base = ACTIONS[a.action] ?? a.action;
  const m = (a.meta ?? {}) as Record<string, unknown>;
  if (a.action === 'admin.impersonated.action' && m.route) return `${base} (${String(m.method)} ${String(m.route).replace(/^\/api/, '')})`;
  return base;
}

export const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString('pt-BR') : '');
export const fmtDateTime = (d: string | null | undefined) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
export const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
