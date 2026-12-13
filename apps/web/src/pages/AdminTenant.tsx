import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, PageHeader, PasswordField, Select } from '../components/ui';
import { actionText, brl, fmtDate, fmtDateTime, PLAN_NAMES, STATUS_NAMES, statusColor, SUSPENSION_REASON, trialText } from '../lib/admin';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';

interface GoogleState {
  available: boolean;
  source: 'tenant' | 'admin' | 'env' | null;
  ownClientId: string | null;
  planAllows: boolean;
  redirectUri: string;
  connected: boolean;
  email: string | null;
}
interface Detail {
  tenant: { id: string; name: string; slug: string; plan: string; status: string; suspensionReason?: string | null; trialEndsAt: string | null; billingExempt: boolean; phoneVerifiedAt: string | null; createdAt: string; currentPeriodEnd: string | null; settings: { segment?: string } };
  users: { id: string; name: string; email: string; phone: string | null; role: string; active: boolean; emailVerifiedAt: string | null; createdAt: string; isSuperAdmin: boolean }[];
  instances: { id: string; name: string; phone: string | null; status: string; lastSeenAt: string | null }[];
  usage: { usage: Record<string, number>; limits: Record<string, number | boolean> };
  google: GoogleState;
  counts: { services: number; resources: number; appointments: number };
  invoices: { id: string; number: string | null; description: string; amountCents: number; status: string; dueDate: string | null; paidAt: string | null }[];
  history: { id: string; action: string; meta: unknown; createdAt: string }[];
}

const ROLE: Record<string, string> = { owner: 'Dono', admin: 'Administrador', agent: 'Atendente' };
const INVOICE: Record<string, string> = { open: 'Aberta', paid: 'Paga', overdue: 'Vencida', cancelled: 'Cancelada', pending: 'Aguardando' };
const USAGE: [string, string][] = [
  ['instances', 'WhatsApps'],
  ['resources', 'Quem atende'],
  ['users', 'Pessoas no painel'],
  ['flows', 'Robôs'],
  ['monthlyMessages', 'Mensagens no mês'],
];

/** Uma empresa no Admin do SaaS: tudo dela num lugar, e o botão para entrar na conta e configurar por ela. */
export default function AdminTenantPage() {
  const { id = '' } = useParams();
  const { user, impersonate } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ enabled: !!user?.isSuperAdmin, queryKey: ['admin-tenant', id], queryFn: () => api<Detail>(`/admin/tenants/${id}`) });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin-tenant', id] });
    void qc.invalidateQueries({ queryKey: ['admin-tenants'] });
  };
  const patch = useMutation({ mutationFn: (body: Record<string, unknown>) => api(`/admin/tenants/${id}`, { method: 'PATCH', body }), onSuccess: refresh });
  const enter = useMutation({
    mutationFn: () => impersonate(id),
    onSuccess: () => {
      qc.clear();
      navigate('/', { replace: true });
    },
  });
  if (!user?.isSuperAdmin) return <Navigate to="/" replace />;
  const d = q.data;
  if (!d) return <ErrorText error={q.error} />;
  const t = d.tenant;
  const owner = d.users.find((u) => u.role === 'owner');
  return (
    <>
      <p className="mb-2 text-sm">
        <Link to="/admin?aba=empresas" className="text-brand-700 underline-offset-2 hover:underline">← Todas as empresas</Link>
      </p>
      <PageHeader
        title={t.name}
        subtitle={`${PLAN_NAMES[t.plan] ?? t.plan} · criada em ${fmtDate(t.createdAt)}${owner ? ` · dono: ${owner.name} (${owner.email})` : ''}`}
        actions={
          owner?.isSuperAdmin ? undefined : (
            <Button onClick={() => enter.mutate()} disabled={enter.isPending}>
              Entrar na conta
            </Button>
          )
        }
      />
      <p className="-mt-3 mb-5 text-sm text-zinc-600">
        Entrar na conta abre o painel desta empresa como o dono dela, em qualquer plano, para você configurar por ela. Uma faixa amarela mostra que é você, e tudo
        o que mudar fica no histórico. Dura até 2 horas.
      </p>
      <ErrorText error={enter.error} />

      <div className="grid gap-6 lg:grid-cols-2">
        <PlanCard d={d} onPatch={(b) => patch.mutate(b)} pending={patch.isPending} error={patch.error} />
        <Card title="Uso e cadastro">
          <ul className="space-y-1.5 text-sm">
            {USAGE.map(([k, label]) => (
              <li key={k} className="flex justify-between">
                <span>{label}</span>
                <b>
                  {d.usage.usage[k] ?? 0} de {String(d.usage.limits[k] ?? '-')}
                </b>
              </li>
            ))}
            <li className="flex justify-between"><span>Serviços cadastrados</span><b>{d.counts.services}</b></li>
            <li className="flex justify-between"><span>Agendamentos (total)</span><b>{d.counts.appointments}</b></li>
          </ul>
        </Card>

        <Card title="Equipe">
          <People d={d} onChange={refresh} />
        </Card>

        <Card title="WhatsApps">
          {d.instances.length === 0 ? (
            <Empty>Nenhum WhatsApp criado.</Empty>
          ) : (
            <ul className="divide-y divide-zinc-100 text-sm">
              {d.instances.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <b>{i.name}</b> {i.phone ? `+${i.phone}` : ''}
                  </span>
                  <Badge color={i.status === 'connected' ? 'green' : 'yellow'}>{i.status === 'connected' ? 'Conectado' : 'Desconectado'}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <GoogleCard tenantId={id} google={d.google} onChange={refresh} />

        <Card title="Faturas">
          {d.invoices.length === 0 ? (
            <Empty>Nenhuma fatura.</Empty>
          ) : (
            <ul className="divide-y divide-zinc-100 text-sm">
              {d.invoices.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {i.number ?? ''} {i.description}
                    <span className="block text-xs text-zinc-600">vence {fmtDate(i.dueDate)}{i.paidAt ? ` · paga em ${fmtDate(i.paidAt)}` : ''}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <b>{brl(i.amountCents)}</b>
                    <Badge color={i.status === 'paid' ? 'green' : i.status === 'cancelled' ? 'gray' : 'yellow'}>{INVOICE[i.status] ?? i.status}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-zinc-600">
            Para marcar como paga, cancelar ou gerar de novo, use <Link to="/admin?aba=cobranca" className="underline">Cobrança</Link>.
          </p>
        </Card>
      </div>

      <Card title="Histórico desta empresa" className="mt-6">
        {d.history.length === 0 ? (
          <Empty>Nada registrado ainda.</Empty>
        ) : (
          <ul className="divide-y divide-zinc-100 text-sm">
            {d.history.map((h) => (
              <li key={h.id} className="flex flex-wrap gap-x-3 py-1.5">
                <span className="w-32 shrink-0 text-xs tabular-nums text-zinc-600">{fmtDateTime(h.createdAt)}</span>
                <span>{actionText(h)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function PlanCard({ d, onPatch, pending, error }: { d: Detail; onPatch: (b: Record<string, unknown>) => void; pending: boolean; error: unknown }) {
  const t = d.tenant;
  const [name, setName] = useState(t.name);
  const [trialDate, setTrialDate] = useState(t.trialEndsAt ? new Date(t.trialEndsAt).toLocaleDateString('sv-SE') : '');
  useEffect(() => {
    setName(t.name);
    setTrialDate(t.trialEndsAt ? new Date(t.trialEndsAt).toLocaleDateString('sv-SE') : '');
  }, [t.name, t.trialEndsAt]);
  const addDays = (n: number) => {
    const base = t.trialEndsAt && new Date(t.trialEndsAt).getTime() > Date.now() ? new Date(t.trialEndsAt) : new Date();
    onPatch({ trialEndsAt: new Date(base.getTime() + n * 86400000).toISOString() });
  };
  return (
    <Card title="Plano e situação" actions={<Badge color={statusColor(t.status)}>{STATUS_NAMES[t.status] ?? t.status}</Badge>}>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Nome da empresa">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button variant="secondary" disabled={pending || name.trim() === t.name || name.trim().length < 2} onClick={() => onPatch({ name: name.trim() })}>
            Salvar nome
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Plano">
            <Select value={t.plan} onChange={(e) => onPatch({ plan: e.target.value })} disabled={pending}>
              {Object.entries(PLAN_NAMES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Situação" hint={(t.status === 'suspended' || t.status === 'cancelled') && t.suspensionReason ? SUSPENSION_REASON[t.suspensionReason] : undefined}>
            <Select value={t.status} onChange={(e) => onPatch({ status: e.target.value })} disabled={pending}>
              {Object.entries(STATUS_NAMES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Teste grátis até" hint={t.plan === 'trial' ? trialText(t) : 'Vale quando o plano é Teste grátis.'}>
              <Input type="date" value={trialDate} onChange={(e) => setTrialDate(e.target.value)} />
            </Field>
            <Button variant="secondary" disabled={pending || !trialDate} onClick={() => onPatch({ trialEndsAt: new Date(`${trialDate}T23:59:00`).toISOString() })}>
              Salvar data
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => addDays(7)}>+ 7 dias de teste</Button>
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => addDays(30)}>+ 30 dias de teste</Button>
          </div>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={t.billingExempt} disabled={pending} onChange={(e) => onPatch({ billingExempt: e.target.checked })} />
          Conta cortesia (renova sem cobrar)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <span>WhatsApp do dono: {t.phoneVerifiedAt ? <b>confirmado em {fmtDate(t.phoneVerifiedAt)}</b> : <b>não confirmado</b>}</span>
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => onPatch({ phoneVerified: !t.phoneVerifiedAt })}>
            {t.phoneVerifiedAt ? 'Desfazer a confirmação' : 'Confirmar à mão'}
          </Button>
        </div>
        <ErrorText error={error} />
      </div>
    </Card>
  );
}

function People({ d, onChange }: { d: Detail; onChange: () => void }) {
  const act = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: 'verify' | 'reset' | 'on' | 'off' }) =>
      kind === 'reset'
        ? api<{ email: string }>(`/admin/users/${id}/password-reset`, { method: 'POST' })
        : api(`/admin/users/${id}`, { method: 'PATCH', body: kind === 'verify' ? { emailVerified: true } : { active: kind === 'on' } }),
    onSuccess: onChange,
  });
  return (
    <>
      <ul className="divide-y divide-zinc-100 text-sm">
        {d.users.map((u) => (
          <li key={u.id} className="py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <b>{u.name}</b> · {ROLE[u.role] ?? u.role}
                {!u.active && <Badge color="red">desativada</Badge>}
                <span className="block text-xs text-zinc-600">
                  {u.email}
                  {u.phone ? ` · +${u.phone}` : ''} · {u.emailVerifiedAt ? 'e-mail confirmado' : 'e-mail não confirmado'}
                </span>
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {!u.emailVerifiedAt && (
                <Button size="sm" variant="secondary" onClick={() => act.mutate({ id: u.id, kind: 'verify' })} disabled={act.isPending}>
                  Confirmar e-mail à mão
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => act.mutate({ id: u.id, kind: 'reset' })} disabled={act.isPending}>
                Mandar link de senha nova
              </Button>
              {!u.isSuperAdmin && (
                <Button size="sm" variant={u.active ? 'danger' : 'secondary'} onClick={() => act.mutate({ id: u.id, kind: u.active ? 'off' : 'on' })} disabled={act.isPending}>
                  {u.active ? 'Desativar' : 'Ativar'}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {act.isSuccess && act.variables?.kind === 'reset' && <p role="status" className="mt-2 text-sm text-emerald-700">Link de senha nova enviado.</p>}
      <ErrorText error={act.error} />
    </>
  );
}

function GoogleCard({ tenantId, google, onChange }: { tenantId: string; google: GoogleState; onChange: () => void }) {
  const [f, setF] = useState({ clientId: '', clientSecret: '' });
  const save = useMutation({
    mutationFn: () => api(`/admin/tenants/${tenantId}/google-client`, { method: 'PUT', body: f }),
    onSuccess: () => {
      setF({ clientId: '', clientSecret: '' });
      onChange();
    },
  });
  const remove = useMutation({ mutationFn: () => api(`/admin/tenants/${tenantId}/google-client`, { method: 'DELETE' }), onSuccess: onChange });
  const disconnect = useMutation({ mutationFn: () => api(`/admin/tenants/${tenantId}/google`, { method: 'DELETE' }), onSuccess: onChange });
  const source = google.source === 'tenant' ? 'Google próprio da empresa' : google.source ? 'Google da plataforma' : 'nenhum';
  return (
    <Card title="Google Agenda" actions={google.connected ? <Badge color="green">Conectado</Badge> : <Badge color="yellow">Não conectado</Badge>}>
      <div className="space-y-3 text-sm">
        <p>
          {google.connected ? <>Agenda ligada: <b>{google.email}</b>. </> : null}
          Usando: <b>{source}</b>
          {google.ownClientId ? <> (<code className="break-all text-xs">{google.ownClientId}</code>)</> : null}.
          {!google.planAllows && <span className="block text-amber-800">O plano atual não inclui o Google Agenda.</span>}
        </p>
        <p className="text-zinc-600">
          Para configurar o Google próprio da empresa, crie o cliente OAuth no projeto do Google Cloud dela com este endereço de retorno:
          <code className="mt-1 block break-all rounded-lg bg-zinc-100 p-2 text-xs text-zinc-800">{google.redirectUri}</code>
          Depois, para ligar a agenda, entre na conta da empresa e toque em <b>Conectar com o Google</b> em Configurações (a pessoa dona da agenda faz o login no Google).
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="ID do cliente da empresa">
            <Input value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} placeholder="...apps.googleusercontent.com" />
          </Field>
          <PasswordField label="Chave secreta da empresa" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} autoComplete="off" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => save.mutate()} disabled={!f.clientId || !f.clientSecret || save.isPending}>
            Salvar Google da empresa
          </Button>
          {google.source === 'tenant' && (
            <Button variant="secondary" onClick={() => remove.mutate()} disabled={remove.isPending}>
              Voltar ao Google da plataforma
            </Button>
          )}
          {google.connected && (
            <Button variant="danger" onClick={() => disconnect.mutate()} disabled={disconnect.isPending}>
              Desconectar a agenda
            </Button>
          )}
        </div>
        <ErrorText error={save.error ?? remove.error ?? disconnect.error} />
      </div>
    </Card>
  );
}
