import { MadeBy } from './MadeBy';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useSubscription } from '../lib/billing';
import { useQueryClient } from '@tanstack/react-query';
import { Suspense, useState } from 'react';
import { useAuth } from '../lib/auth';
import { countLabel, useNotifications, type NotificationCounts } from '../lib/notifications';
import { useRealtime } from '../lib/socket';
import { ThemeSwitcher } from '../lib/theme';
import { Icon, type IconName } from './icons';
import { Logo } from './Logo';
import { cx } from './ui';
import { StatusRing } from './upsell/Upsell';

// nomes pensados para quem nunca usou um sistema desses
const nav: { to: string; label: string; icon: IconName; end?: boolean; count?: keyof NotificationCounts }[] = [
  { to: '/', label: 'Início', icon: 'home', end: true },
  { to: '/inbox', label: 'Conversas', icon: 'chat', count: 'conversas' },
  { to: '/agenda', label: 'Agenda', icon: 'calendar', count: 'agenda' },
  { to: '/flows', label: 'Robô de atendimento', icon: 'bot' },
  { to: '/connections', label: 'Meu WhatsApp', icon: 'phone' },
  { to: '/catalog', label: 'Serviços e equipe', icon: 'list' },
  { to: '/submissions', label: 'Respostas recebidas', icon: 'inbox' },
  { to: '/settings', label: 'Configurações', icon: 'settings' },
  { to: '/planos', label: 'Planos', icon: 'crown' },
];

/** Bolinha vermelha com a quantidade de itens não vistos. */
function CountDot({ n, label, small }: { n: number; label: string; small?: boolean }) {
  if (n <= 0) return null;
  return (
    <span
      data-testid="bolinha"
      className={cx(
        'grid place-items-center rounded-full bg-red-600 font-bold leading-none text-white tabular-nums ring-2 ring-surface',
        small ? 'absolute -right-2 -top-1 h-4 min-w-4 px-1 text-[10px]' : 'ml-auto h-5 min-w-5 px-1.5 text-[11px]',
      )}
    >
      <span aria-hidden="true">{n > 99 ? '99+' : n}</span>
      <span className="sr-only">, {label}</span>
    </span>
  );
}

const linkCls = ({ isActive }: { isActive: boolean }) =>
  cx('flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm', isActive ? 'bg-brand-50 font-medium text-brand-700' : 'text-zinc-600 hover:bg-zinc-100');

export function Layout() {
  const { user, tenant, logout } = useAuth();
  const qc = useQueryClient();
  const [alert, setAlert] = useState<string | null>(null);

  const counts = useNotifications();
  useRealtime('appointment:update', () => {
    void qc.invalidateQueries({ queryKey: ['appointments'] });
    void qc.invalidateQueries({ queryKey: ['notifications'] });
    void qc.invalidateQueries({ queryKey: ['conversations'] });
  });
  useRealtime('conversation:update', () => void qc.invalidateQueries({ queryKey: ['conversations'] }));
  useRealtime('message:new', () => void qc.invalidateQueries({ queryKey: ['notifications'] }));
  useRealtime('wa:status', () => void qc.invalidateQueries({ queryKey: ['instances'] }));
  useRealtime<{ contact?: { name?: string; phone?: string } }>('handoff:requested', (p) => {
    setAlert(`${p.contact?.name ?? p.contact?.phone ?? 'Um cliente'} quer falar com uma pessoa`);
    void qc.invalidateQueries({ queryKey: ['conversations'] });
    setTimeout(() => setAlert(null), 10000);
  });

  const trialDays = tenant?.plan === 'trial' && tenant.trialEndsAt ? Math.ceil((new Date(tenant.trialEndsAt).getTime() - Date.now()) / 86400000) : null;

  return (
    <div className="flex h-full">
      <a href="#conteudo" className="sr-only z-50 rounded-lg bg-brand-solid px-4 py-2 font-semibold text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Pular para o conteúdo
      </a>
      <aside className="hidden w-64 shrink-0 flex-col border-r border-zinc-200 bg-surface md:flex">
        <div className="px-5 py-5">
          <Logo subtitle={tenant?.name} />
        </div>
        <nav className="flex-1 space-y-0.5 px-3">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={linkCls}>
              <Icon name={n.icon} className="h-[18px] w-[18px] opacity-80" />
              {n.label}
              {n.count && <CountDot n={counts[n.count]} label={countLabel(n.count, counts[n.count])} />}
            </NavLink>
          ))}
          <NavLink
            to="/como-usar"
            className={({ isActive }) =>
              cx('mt-3 flex items-center gap-3 rounded-lg border-2 px-3 py-2 text-sm font-semibold', isActive ? 'border-accent-500 bg-accent-500 text-[#1f1300]' : 'border-accent-500/60 text-accent-600 hover:bg-accent-500 hover:text-[#1f1300]')
            }
          >
            <Icon name="book" className="h-[18px] w-[18px]" />
            Como usar
          </NavLink>
          {user?.isSuperAdmin && (
            <NavLink to="/admin" className={linkCls}>
              <Icon name="star" className="h-[18px] w-[18px] opacity-80" />
              Admin do SaaS
            </NavLink>
          )}
        </nav>
        <div className="px-3 pb-2"><StatusRing /></div>
        <div className="space-y-3 border-t border-zinc-100 p-4 text-sm">
          {trialDays !== null && (
            <NavLink to="/planos" className={cx('block rounded-lg p-2 text-xs hover:underline', trialDays > 0 ? 'bg-amber-50 text-amber-800' : 'bg-red-50 text-red-800')}>
              {trialDays > 0 ? (
                <>Teste grátis: faltam {trialDays} dia(s). <b>Ver planos</b></>
              ) : (
                <>O teste grátis acabou: o robô parou de responder. <b>Escolha um plano</b></>
              )}
            </NavLink>
          )}
          <ThemeSwitcher />
          <div>
            <div className="truncate font-medium">{user?.name}</div>
            <div className="truncate text-xs text-zinc-500">{user?.email}</div>
          </div>
          <button onClick={() => void logout()} className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-red-600">
            <Icon name="logout" className="h-3.5 w-3.5" /> Sair
          </button>
          <MadeBy variant="compact" />
        </div>
      </aside>
      <main id="conteudo" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
        {/* celular: barra superior com o tema e navegação inferior */}
        <header className="flex items-center justify-between border-b border-zinc-200 bg-surface px-4 py-2 md:hidden">
          <div className="flex items-center gap-2">
            <Logo size="sm" />
          </div>
          <div className="flex items-center gap-2">
            <NavLink to="/como-usar" className="rounded-full border-2 border-accent-500 px-2.5 py-1 text-xs font-semibold text-accent-600"><Icon name="book" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />Como usar</NavLink>
            <div className="w-24"><ThemeSwitcher /></div>
          </div>
        </header>
        <div className="flex-1 overflow-y-auto pb-20 md:pb-0">
          <div className="mx-auto max-w-7xl p-4 sm:p-6">
            <BillingBanner />
            <Suspense fallback={<div className="text-zinc-400">Carregando…</div>}>
              <Outlet />
            </Suspense>
          </div>
        </div>
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-zinc-200 bg-surface md:hidden">
          {nav.slice(0, 5).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2 text-[10px]', isActive ? 'text-brand-700' : 'text-zinc-500')}>
              <span className="relative">
                <Icon name={n.icon} className="h-5 w-5" />
                {n.count && <CountDot small n={counts[n.count]} label={countLabel(n.count, counts[n.count])} />}
              </span>
              <span className="truncate px-1">{n.label.split(' ')[0]}</span>
            </NavLink>
          ))}
        </nav>
      </main>
      {alert && (
        <div className="fixed bottom-20 right-5 z-50 rounded-xl bg-zinc-800 px-4 py-3 text-sm text-zinc-50 shadow-lg md:bottom-5">
          <Icon name="human" className="mr-2 inline h-4 w-4 align-[-3px]" />{alert}. <NavLink to="/inbox" className="font-medium underline">Responder</NavLink>
        </div>
      )}
    </div>
  );
}

/** Atraso ou suspensão: aviso no topo com o caminho para pagar. */
function BillingBanner() {
  const { tenant } = useAuth();
  const { pathname } = useLocation();
  const blocked = tenant?.status === 'past_due' || tenant?.status === 'suspended' || tenant?.status === 'cancelled';
  const sub = useSubscription(blocked);
  if (!blocked || pathname.startsWith('/planos/fatura')) return null;
  const s = sub.data;
  const link = s?.openInvoiceId ? `/planos/fatura/${s.openInvoiceId}` : '/planos';
  const text =
    tenant?.status === 'past_due'
      ? 'Sua fatura venceu. Pague para não interromper o atendimento do robô.'
      : tenant?.status === 'suspended'
        ? 'Conta suspensa por falta de pagamento: o robô parou de responder. Assim que o pagamento cair, tudo volta sozinho.'
        : 'Sua assinatura terminou e o robô parou de responder. Seus dados continuam guardados.';
  return (
    <div role="alert" data-testid="aviso-cobranca" className={cx('mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl p-4 text-sm', tenant?.status === 'past_due' ? 'bg-amber-50 text-amber-900' : 'bg-red-50 text-red-800')}>
      <span className="flex items-center gap-2 font-medium"><Icon name="alert" className="h-5 w-5 shrink-0" />{text}</span>
      <NavLink to={link} className="rounded-lg bg-brand-solid px-3 py-1.5 font-semibold text-white hover:bg-brand-solid-hover">{s?.openInvoiceId ? 'Pagar agora' : 'Ver planos'}</NavLink>
    </div>
  );
}
