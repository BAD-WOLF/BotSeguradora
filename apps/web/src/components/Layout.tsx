import { NavLink, Outlet } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { useRealtime } from '../lib/socket';
import { cx } from './ui';

const nav = [
  { to: '/', label: 'Painel', icon: '◧', end: true },
  { to: '/inbox', label: 'Atendimento', icon: '✉' },
  { to: '/agenda', label: 'Agenda', icon: '▦' },
  { to: '/connections', label: 'WhatsApp', icon: '◉' },
  { to: '/flows', label: 'Fluxos', icon: '⇄' },
  { to: '/catalog', label: 'Serviços e equipe', icon: '☰' },
  { to: '/submissions', label: 'Respostas', icon: '✎' },
  { to: '/settings', label: 'Configurações', icon: '⚙' },
];

export function Layout() {
  const { user, tenant, logout } = useAuth();
  const qc = useQueryClient();
  const [alert, setAlert] = useState<string | null>(null);

  // eventos globais: invalida caches e mostra alerta de pedido de atendente
  useRealtime('appointment:update', () => void qc.invalidateQueries({ queryKey: ['appointments'] }));
  useRealtime('conversation:update', () => void qc.invalidateQueries({ queryKey: ['conversations'] }));
  useRealtime('wa:status', () => void qc.invalidateQueries({ queryKey: ['instances'] }));
  useRealtime<{ contact?: { name?: string; phone?: string } }>('handoff:requested', (p) => {
    setAlert(`${p.contact?.name ?? p.contact?.phone ?? 'Um cliente'} pediu um atendente`);
    void qc.invalidateQueries({ queryKey: ['conversations'] });
    setTimeout(() => setAlert(null), 8000);
  });

  const trialDays = tenant?.plan === 'trial' && tenant.trialEndsAt ? Math.ceil((new Date(tenant.trialEndsAt).getTime() - Date.now()) / 86400000) : null;

  return (
    <div className="flex h-full">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-zinc-200 bg-white md:flex">
        <div className="flex items-center gap-2 px-5 py-5">
          <img src="/favicon.svg" className="h-8 w-8" alt="" />
          <div>
            <div className="font-semibold leading-tight">AgendaBot</div>
            <div className="max-w-[140px] truncate text-xs text-zinc-500">{tenant?.name}</div>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 px-3">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm', isActive ? 'bg-brand-50 font-medium text-brand-700' : 'text-zinc-600 hover:bg-zinc-100')}
            >
              <span className="w-4 text-center opacity-70">{n.icon}</span>
              {n.label}
            </NavLink>
          ))}
          {user?.isSuperAdmin && (
            <NavLink to="/admin" className={({ isActive }) => cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm', isActive ? 'bg-brand-50 font-medium text-brand-700' : 'text-zinc-600 hover:bg-zinc-100')}>
              <span className="w-4 text-center opacity-70">★</span>Admin SaaS
            </NavLink>
          )}
        </nav>
        <div className="border-t border-zinc-100 p-4 text-sm">
          {trialDays !== null && <div className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">Teste grátis: {Math.max(0, trialDays)} dia(s) restantes</div>}
          <div className="truncate font-medium">{user?.name}</div>
          <div className="truncate text-xs text-zinc-500">{user?.email}</div>
          <button onClick={() => void logout()} className="mt-2 text-xs text-zinc-500 hover:text-red-600">Sair</button>
        </div>
      </aside>
      <main className="flex-1 overflow-y-auto">
        {/* navegação compacta no celular */}
        <div className="flex gap-1 overflow-x-auto border-b border-zinc-200 bg-white p-2 md:hidden">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cx('whitespace-nowrap rounded-md px-3 py-1.5 text-xs', isActive ? 'bg-brand-50 text-brand-700' : 'text-zinc-600')}>
              {n.label}
            </NavLink>
          ))}
        </div>
        <div className="mx-auto max-w-7xl p-6">
          <Outlet />
        </div>
      </main>
      {alert && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-zinc-900 px-4 py-3 text-sm text-white shadow-lg">
          🙋 {alert} — <NavLink to="/inbox" className="underline">abrir</NavLink>
        </div>
      )}
    </div>
  );
}
