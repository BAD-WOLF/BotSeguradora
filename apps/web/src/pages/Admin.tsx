import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { EfiConsole } from '../components/billing/EfiConsole';
import { GoogleConsole } from '../components/billing/GoogleConsole';
import { VerificationConsole } from '../components/billing/VerificationConsole';
import { Badge, Button, Card, cx, Empty, ErrorText, Input, PageHeader, Select } from '../components/ui';
import { actionText, fmtDate, fmtDateTime, PLAN_NAMES, STATUS_NAMES, statusColor, trialText, type AdminTenantRow } from '../lib/admin';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

const TABS = [
  { id: 'visao', label: 'Visão geral' },
  { id: 'empresas', label: 'Empresas' },
  { id: 'cobranca', label: 'Cobrança' },
  { id: 'plataforma', label: 'Plataforma' },
  { id: 'historico', label: 'Histórico' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** Painel do dono do SaaS: todas as empresas, cobrança, configurações da plataforma e histórico. */
export default function AdminPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get('aba'))?.id ?? 'visao') as TabId;
  if (!user?.isSuperAdmin) return <Navigate to="/" replace />;
  return (
    <>
      <PageHeader title="Admin do SaaS" subtitle="Tudo o que acontece na plataforma: empresas, cobrança, configurações e histórico." />
      <div role="tablist" aria-label="Partes do Admin" className="mb-5 flex flex-wrap gap-1 rounded-xl bg-zinc-100 p-1 text-sm">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`aba-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`painel-${t.id}`}
            onClick={() => setParams({ aba: t.id })}
            className={cx('rounded-lg px-3 py-1.5 font-medium', tab === t.id ? 'bg-surface text-zinc-900 shadow-sm' : 'text-zinc-600 hover:text-zinc-900')}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`painel-${tab}`} aria-labelledby={`aba-${tab}`}>
        {tab === 'visao' && <Overview onOpen={(f) => setParams({ aba: 'empresas', filtro: f })} />}
        {tab === 'empresas' && <Tenants initialFilter={params.get('filtro') ?? ''} />}
        {tab === 'cobranca' && <EfiConsole />}
        {tab === 'plataforma' && (
          <div className="space-y-6">
            <VerificationConsole />
            <GoogleConsole />
          </div>
        )}
        {tab === 'historico' && <History />}
      </div>
    </>
  );
}

interface OverviewData {
  tenants: number;
  paying: number;
  trialActive: number;
  trialEnded: number;
  pastDue: number;
  suspended: number;
  courtesy: number;
  byPlan: Record<string, number>;
  whatsapps: number;
  whatsappsConnected: number;
  appointments30d: number;
  messages30d: number;
}

function Overview({ onOpen }: { onOpen: (filter: string) => void }) {
  const q = useQuery({ queryKey: ['admin-overview'], queryFn: () => api<OverviewData>('/admin/overview') });
  const d = q.data;
  if (!d) return <ErrorText error={q.error} />;
  const tiles: { label: string; value: number; filter?: string; warn?: boolean }[] = [
    { label: 'Empresas', value: d.tenants, filter: '' },
    { label: 'Pagando', value: d.paying, filter: 'pagantes' },
    { label: 'Em teste grátis', value: d.trialActive, filter: 'teste' },
    { label: 'Teste grátis acabou', value: d.trialEnded, filter: 'teste-acabou' },
    { label: 'Pagamento atrasado', value: d.pastDue, filter: 'atrasadas', warn: d.pastDue > 0 },
    { label: 'Suspensas ou canceladas', value: d.suspended, filter: 'suspensas' },
    { label: 'Contas cortesia', value: d.courtesy, filter: 'cortesia' },
  ];
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((t) => (
          <button key={t.label} onClick={() => onOpen(t.filter ?? '')} className={cx('rounded-xl border p-4 text-left hover:border-brand-500', t.warn ? 'border-amber-300 bg-amber-50' : 'border-zinc-200 bg-surface')}>
            <div className="text-sm text-zinc-600">{t.label}</div>
            <div className="mt-1 text-2xl font-semibold">{t.value}</div>
          </button>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Empresas por plano">
          <ul className="space-y-2 text-sm">
            {Object.entries(d.byPlan).map(([p, n]) => (
              <li key={p} className="flex justify-between">
                <span>{PLAN_NAMES[p] ?? p}</span>
                <b>{n}</b>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Uso nos últimos 30 dias">
          <ul className="space-y-2 text-sm">
            <li className="flex justify-between"><span>WhatsApps conectados</span><b>{d.whatsappsConnected} de {d.whatsapps}</b></li>
            <li className="flex justify-between"><span>Agendamentos criados</span><b>{d.appointments30d}</b></li>
            <li className="flex justify-between"><span>Mensagens</span><b>{d.messages30d}</b></li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

const FILTERS: Record<string, { label: string; test: (t: AdminTenantRow) => boolean }> = {
  '': { label: 'Todas', test: () => true },
  pagantes: { label: 'Pagando', test: (t) => t.plan !== 'trial' && !t.billingExempt && t.status === 'active' },
  teste: { label: 'Em teste grátis', test: (t) => t.plan === 'trial' && !!t.trialEndsAt && new Date(t.trialEndsAt).getTime() > Date.now() },
  'teste-acabou': { label: 'Teste grátis acabou', test: (t) => t.plan === 'trial' && (!t.trialEndsAt || new Date(t.trialEndsAt).getTime() <= Date.now()) },
  atrasadas: { label: 'Pagamento atrasado', test: (t) => t.status === 'past_due' },
  suspensas: { label: 'Suspensas ou canceladas', test: (t) => t.status === 'suspended' || t.status === 'cancelled' },
  cortesia: { label: 'Cortesia', test: (t) => t.billingExempt },
};

function Tenants({ initialFilter }: { initialFilter: string }) {
  const { impersonate } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState(initialFilter in FILTERS ? initialFilter : '');
  const tenants = useQuery({ queryKey: ['admin-tenants', search], queryFn: () => api<AdminTenantRow[]>(`/admin/tenants${search ? `?q=${encodeURIComponent(search)}` : ''}`) });
  const enter = useMutation({
    mutationFn: (id: string) => impersonate(id),
    onSuccess: () => {
      qc.clear();
      navigate('/', { replace: true });
    },
  });
  const rows = useMemo(() => (tenants.data ?? []).filter(FILTERS[filter]!.test), [tenants.data, filter]);
  return (
    <Card>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="min-w-56 flex-1 text-sm">
          <span className="mb-1 block font-medium text-zinc-700">Buscar</span>
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome da empresa, e-mail ou WhatsApp do dono" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium text-zinc-700">Mostrar</span>
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="w-56">
            {Object.entries(FILTERS).map(([k, f]) => (
              <option key={k} value={k}>
                {f.label}
              </option>
            ))}
          </Select>
        </label>
        <span className="pb-2 text-sm text-zinc-600" role="status">
          {rows.length} {rows.length === 1 ? 'empresa' : 'empresas'}
        </span>
      </div>
      <ErrorText error={enter.error} />
      {rows.length === 0 ? (
        <Empty>Nenhuma empresa encontrada.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs uppercase text-zinc-500">
              <tr>
                <th className="pb-2">Empresa e dono</th>
                <th>Plano</th>
                <th>Situação</th>
                <th>WhatsApps</th>
                <th>Criada</th>
                <th className="text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="py-2.5 pr-3">
                    <Link to={`/admin/empresas/${t.id}`} className="font-medium text-brand-700 underline-offset-2 hover:underline">
                      {t.name}
                    </Link>
                    <div className="text-xs text-zinc-600">
                      {t.owner ? `${t.owner.name} · ${t.owner.email}` : 'sem dono'}
                      {t.owner?.phone ? ` · +${t.owner.phone}` : ''}
                    </div>
                  </td>
                  <td>
                    {PLAN_NAMES[t.plan] ?? t.plan}
                    {t.billingExempt && <span className="ml-1 text-xs text-zinc-600">(cortesia)</span>}
                    {t.plan === 'trial' && <div className="text-xs text-zinc-600">{trialText(t)}</div>}
                  </td>
                  <td><Badge color={statusColor(t.status)}>{STATUS_NAMES[t.status] ?? t.status}</Badge></td>
                  <td>{t.instances}</td>
                  <td>{fmtDate(t.createdAt)}</td>
                  <td className="text-right">
                    <div className="flex justify-end gap-2">
                      <Link to={`/admin/empresas/${t.id}`} className="rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium hover:bg-zinc-50" aria-label={`Detalhes de ${t.name}`}>
                        Detalhes
                      </Link>
                      <Button size="sm" onClick={() => enter.mutate(t.id)} disabled={enter.isPending} aria-label={`Entrar na conta de ${t.name}`}>
                        Entrar na conta
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

interface AuditRow {
  id: string;
  action: string;
  meta: unknown;
  createdAt: string;
  tenantId: string | null;
  tenantName: string | null;
  user: { name: string; email: string } | null;
}

function History() {
  const q = useQuery({ queryKey: ['admin-audit'], queryFn: () => api<AuditRow[]>('/admin/audit?limit=200') });
  return (
    <Card title="Histórico da plataforma" actions={<span className="text-xs text-zinc-600">Últimas 200 ações</span>}>
      {q.data?.length === 0 && <Empty>Nada registrado ainda.</Empty>}
      <ul className="divide-y divide-zinc-100 text-sm">
        {q.data?.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
            <span className="w-32 shrink-0 text-xs tabular-nums text-zinc-600">{fmtDateTime(a.createdAt)}</span>
            <span className="font-medium">{actionText(a)}</span>
            {a.tenantId && a.tenantName && (
              <Link to={`/admin/empresas/${a.tenantId}`} className="text-brand-700 underline-offset-2 hover:underline">
                {a.tenantName}
              </Link>
            )}
            {a.user && <span className="text-xs text-zinc-600">por {a.user.name}</span>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
