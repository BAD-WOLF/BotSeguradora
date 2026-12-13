import { HoursEditor } from '../components/HoursEditor';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, cx, ErrorText, Field, Input, Modal, PageHeader, Select, Textarea, PasswordField } from '../components/ui';
import { api, brl, setToken } from '../lib/api';
import { BillingProfileForm } from '../components/billing/BillingProfileForm';
import { dueLabel, maskDocument, maskPhone, STATUS_LABEL, useBillingProfile, useInvoices, useSubscription } from '../lib/billing';
import { Icon } from '../components/icons';
import { useAuth } from '../lib/auth';
import type { Usage, User } from '../lib/types';
import { usePlan } from '../lib/plans';
import { FeatureGate, LockedFeature } from '../components/upsell/Upsell';

const tabs = [['company', 'Empresa'], ['google', 'Google Agenda'], ['team', 'Equipe'], ['api', 'Integrações (para programadores)'], ['plan', 'Plano'], ['account', 'Minha conta']] as const;
type Tab = (typeof tabs)[number][0];

export default function SettingsPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get('google') ? 'google' : params.get('aba') === 'plano' ? 'plan' : 'company');
  return (
    <>
      <PageHeader title="Configurações" />
      <div className="mb-6 flex flex-wrap gap-1 border-b border-zinc-200">
        {tabs.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('-mb-px border-b-2 px-4 py-2 text-sm', tab === k ? 'border-brand-600 font-medium text-brand-700' : 'border-transparent text-zinc-500 hover:text-zinc-800')}>{l}</button>
        ))}
      </div>
      {tab === 'company' && <Company />}
      {tab === 'google' && <FeatureGate feature="googleCalendar"><Google status={params.get('google')} /></FeatureGate>}
      {tab === 'team' && <Team />}
      {tab === 'api' && <FeatureGate feature="apiAccess"><ApiAndWebhooks /></FeatureGate>}
      {tab === 'plan' && <Plan />}
      {tab === 'account' && <Account />}
    </>
  );
}

const TIMEZONES: [string, string][] = [
  ['America/Sao_Paulo', 'Horário de Brasília (SP, RJ, MG, Sul, Nordeste...)'],
  ['America/Manaus', 'Amazonas, Rondônia, Roraima, MT, MS (-1h)'],
  ['America/Rio_Branco', 'Acre (-2h)'],
  ['America/Noronha', 'Fernando de Noronha (+1h)'],
];
const REMINDERS: [number, string][] = [
  [1440, '1 dia antes'],
  [180, '3 horas antes'],
  [120, '2 horas antes'],
  [60, '1 hora antes'],
];

function Company() {
  const { tenant, reload } = useAuth();
  const { has } = usePlan();
  const s = tenant?.settings ?? {};
  const [f, setF] = useState(() => ({
    name: tenant?.name ?? '',
    timezone: tenant?.timezone ?? 'America/Sao_Paulo',
    resourceLabel: s.resourceLabel ?? 'Profissional',
    slotStepMin: s.slotStepMin ?? 30,
    minNoticeMin: s.minNoticeMin ?? 60,
    maxDaysAhead: s.maxDaysAhead ?? 30,
    reminders: s.reminderOffsetsMin ?? [1440, 120],
    reminderTemplate: s.reminderTemplate ?? '',
    autoConfirm: s.autoConfirm ?? true,
    address: s.address ?? '',
    openingHours: s.openingHours ?? [],
  }));
  const m = useMutation({
    mutationFn: () =>
      api('/tenant', {
        method: 'PATCH',
        body: {
          name: f.name,
          timezone: f.timezone,
          settings: {
            resourceLabel: f.resourceLabel,
            slotStepMin: Number(f.slotStepMin),
            minNoticeMin: Number(f.minNoticeMin),
            maxDaysAhead: Number(f.maxDaysAhead),
            reminderOffsetsMin: f.reminders,
            reminderTemplate: f.reminderTemplate || undefined,
            autoConfirm: f.autoConfirm,
            address: f.address,
            ...(f.openingHours.length ? { openingHours: f.openingHours.filter((h) => h.end > h.start) } : {}),
          },
        },
      }),
    onSuccess: () => reload(),
  });
  const num = (k: 'slotStepMin' | 'minNoticeMin' | 'maxDaysAhead') => (e: { target: { value: string } }) => setF({ ...f, [k]: Number(e.target.value) });
  return (
    <Card>
      <div className="grid max-w-3xl gap-5 sm:grid-cols-2">
        <Field label="Nome da empresa" hint="Aparece nas mensagens e nos lembretes."><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Fuso horário">
          <Select value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })}>
            {!TIMEZONES.some(([v]) => v === f.timezone) && <option value={f.timezone}>{f.timezone}</option>}
            {TIMEZONES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Endereço" hint="O robô manda para quem perguntar onde fica (opção Endereço e horário).">
            <Textarea rows={2} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder="Ex.: Rua das Flores, 120 - Centro, Salvador" autoComplete="street-address" />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <p className="mb-1 text-sm font-medium text-zinc-700">Horário de funcionamento</p>
          <p className="mb-2 text-xs text-zinc-500">
            É o que o robô responde quando perguntam quando você abre (sem nenhum dia marcado, ele usa os horários da equipe). Os horários de cada pessoa ficam em <Link className="underline" to="/catalog">Serviços e equipe</Link>.
          </p>
          <HoursEditor value={f.openingHours} onChange={(openingHours) => setF({ ...f, openingHours })} />
        </div>
        <Field label="Como você chama quem atende?" hint="Ex.: Barbeiro, Profissional, Mesa, Sala, Dentista.">
          <Input value={f.resourceLabel} onChange={(e) => setF({ ...f, resourceLabel: e.target.value })} />
        </Field>
        <Field label="Os horários começam de quanto em quanto tempo?">
          <Select value={f.slotStepMin} onChange={num('slotStepMin')}>
            {[[15, 'A cada 15 minutos (9:00, 9:15...)'], [20, 'A cada 20 minutos'], [30, 'A cada 30 minutos (9:00, 9:30...)'], [60, 'A cada 1 hora (9:00, 10:00...)']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Com quanta antecedência o cliente pode marcar?">
          <Select value={f.minNoticeMin} onChange={num('minNoticeMin')}>
            {[[0, 'Até em cima da hora'], [30, 'Pelo menos 30 minutos antes'], [60, 'Pelo menos 1 hora antes'], [120, 'Pelo menos 2 horas antes'], [1440, 'Pelo menos 1 dia antes']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Até quando o cliente pode marcar?">
          <Select value={f.maxDaysAhead} onChange={num('maxDaysAhead')}>
            {[[7, 'Próximos 7 dias'], [15, 'Próximos 15 dias'], [30, 'Próximos 30 dias'], [60, 'Próximos 2 meses'], [90, 'Próximos 3 meses']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        </Field>
        {has('reminders') ? (
        <div className="sm:col-span-2">
          <div className="mb-1.5 text-sm font-medium text-zinc-700">Lembrete automático no WhatsApp</div>
          <div className="flex flex-wrap gap-2">
            {REMINDERS.map(([v, l]) => {
              const on = f.reminders.includes(v);
              return (
                <button key={v} type="button" aria-pressed={on} onClick={() => setF({ ...f, reminders: on ? f.reminders.filter((x) => x !== v) : [...f.reminders, v].sort((a, b) => b - a) })} className={cx('rounded-lg border px-3 py-2 text-sm', on ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100')}>
                  {on && <Icon name="check" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />}{l}
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-xs text-zinc-500">O cliente responde 1 para confirmar ou 2 para cancelar. Nenhum marcado = sem lembrete.</p>
        </div>
        ) : (
          <div className="sm:col-span-2"><LockedFeature feature="reminders" /></div>
        )}
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="h-4 w-4" checked={f.autoConfirm} onChange={(e) => setF({ ...f, autoConfirm: e.target.checked })} />
          Horários marcados pelo WhatsApp já entram confirmados (desmarque se quiser aprovar um por um)
        </label>
        {has('reminders') && (
        <details className="rounded-lg border border-zinc-200 p-3 text-sm sm:col-span-2">
          <summary className="cursor-pointer text-zinc-600">Personalizar o texto do lembrete</summary>
          <div className="mt-3">
            <Field label="Texto" hint="Palavras que são trocadas sozinhas: {{nome}} {{empresa}} {{data}} {{hora}} {{servico}} {{recurso}}. Deixe vazio para usar o texto padrão.">
              <Textarea rows={4} value={f.reminderTemplate} onChange={(e) => setF({ ...f, reminderTemplate: e.target.value })} />
            </Field>
          </div>
        </details>
        )}
      </div>
      <ErrorText error={m.error} />
      <Button className="mt-5" onClick={() => m.mutate()} disabled={m.isPending}>{m.isSuccess ? 'Salvo' : 'Salvar'}</Button>
    </Card>
  );
}

function Google({ status }: { status: string | null }) {
  const qc = useQueryClient();
  const s = useQuery({ queryKey: ['google'], queryFn: () => api<{ available: boolean; connected: boolean; email: string | null; defaultCalendarId: string | null }>('/google/status') });
  const cals = useQuery({ enabled: !!s.data?.connected, queryKey: ['google-cals'], queryFn: () => api<{ id: string; name: string; primary: boolean }[]>('/google/calendars') });
  const connect = useMutation({ mutationFn: () => api<{ url: string }>('/google/connect', { method: 'POST' }), onSuccess: (r) => (window.location.href = r.url) });
  const disconnect = useMutation({ mutationFn: () => api('/google', { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['google'] }) });
  const setDef = useMutation({ mutationFn: (id: string) => api('/google', { method: 'PATCH', body: { defaultCalendarId: id } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['google'] }) });
  return (
    <Card title="Google Agenda">
      {status === 'ok' && <div className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">Conta Google conectada!</div>}
      {status === 'norefresh' && <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">O Google não liberou acesso offline. Remova o app em myaccount.google.com/permissions e conecte de novo.</div>}
      {!s.data?.available ? (
        <p className="text-sm text-zinc-500">O Google Agenda ainda não foi liberado nesta plataforma. Quem administra o Sempraberto ativa em Admin do SaaS {'>'} Google Agenda, e esta tela passa a funcionar na hora.</p>
      ) : s.data.connected ? (
        <div className="space-y-4 text-sm">
          <p>Conectado como <b>{s.data.email}</b>. Cada agendamento vira um evento; eventos nas agendas próprias de cada profissional bloqueiam horários.</p>
          <Field label="Agenda padrão">
            <Select value={s.data.defaultCalendarId ?? 'primary'} onChange={(e) => setDef.mutate(e.target.value)} className="max-w-sm">
              {cals.data?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.primary ? ' (principal)' : ''}</option>)}
            </Select>
          </Field>
          <Button variant="secondary" onClick={() => disconnect.mutate()}>Desconectar</Button>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p>Conecte sua conta Google para que os agendamentos apareçam automaticamente no Google Agenda.</p>
          <ErrorText error={connect.error} />
          <Button onClick={() => connect.mutate()}>Conectar com Google</Button>
        </div>
      )}
    </Card>
  );
}

function Team() {
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/users') });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', email: '', password: '', role: 'agent' });
  const [confirm, setConfirm] = useState('');
  const mismatch = confirm !== '' && confirm !== f.password;
  const add = useMutation({
    mutationFn: () => api('/users', { body: f }),
    onSuccess: () => {
      setOpen(false);
      setF({ name: '', email: '', password: '', role: 'agent' });
      setConfirm('');
      void qc.invalidateQueries({ queryKey: ['users'] });
    },
  });
  const toggle = useMutation({ mutationFn: (u: User) => api(`/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } }), onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }) });
  return (
    <Card title="Equipe" actions={<Button size="sm" onClick={() => setOpen(true)}>+ Membro</Button>}>
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase text-zinc-500"><tr><th className="pb-2">Nome</th><th>E-mail</th><th>Papel</th><th /></tr></thead>
        <tbody className="divide-y divide-zinc-100">
          {users.data?.map((u) => (
            <tr key={u.id} className={u.active === false ? 'opacity-50' : ''}>
              <td className="py-2">{u.name}</td><td>{u.email}</td>
              <td><Badge color={u.role === 'owner' ? 'green' : u.role === 'admin' ? 'blue' : 'gray'}>{u.role === 'owner' ? 'dono' : u.role === 'admin' ? 'admin' : 'atendente'}</Badge></td>
              <td className="text-right">{u.role !== 'owner' && <Button size="sm" variant="ghost" onClick={() => toggle.mutate(u)}>{u.active === false ? 'Reativar' : 'Desativar'}</Button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Modal open={open} onClose={() => setOpen(false)} title="Novo membro">
        <div className="space-y-3">
          <Field label="Nome"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="E-mail" hint="Precisa ser @gmail.com. A pessoa recebe um link para confirmar antes de entrar."><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="nome@gmail.com" /></Field>
          <PasswordField label="Senha inicial" hint="Mínimo de 8 caracteres" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <PasswordField label="Confirme a senha inicial" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={mismatch} />
          {mismatch && <p className="text-sm text-red-600">As senhas não são iguais.</p>}
          <Field label="Papel"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="agent">Atendente</option><option value="admin">Administrador</option></Select></Field>
          <ErrorText error={add.error} />
          <Button onClick={() => add.mutate()} disabled={add.isPending || f.password.length < 8 || confirm !== f.password}>Adicionar</Button>
        </div>
      </Modal>
    </Card>
  );
}

function ApiAndWebhooks() {
  const qc = useQueryClient();
  const keys = useQuery({ queryKey: ['api-keys'], queryFn: () => api<{ id: string; name: string; prefix: string; lastUsedAt: string | null; revokedAt: string | null }[]>('/api-keys') });
  const hooks = useQuery({ queryKey: ['webhooks'], queryFn: () => api<{ id: string; url: string; events: string[]; active: boolean; secret: string }[]>('/webhooks') });
  const events = useQuery({ queryKey: ['webhook-events'], queryFn: () => api<string[]>('/webhooks/events') });
  const [newKey, setNewKey] = useState<string | null>(null);
  const [keyName, setKeyName] = useState('Integração');
  const [hook, setHook] = useState({ url: '', events: [] as string[] });
  const createKey = useMutation({ mutationFn: () => api<{ key: string }>('/api-keys', { body: { name: keyName } }), onSuccess: (r) => { setNewKey(r.key); void qc.invalidateQueries({ queryKey: ['api-keys'] }); } });
  const revoke = useMutation({ mutationFn: (id: string) => api(`/api-keys/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['api-keys'] }) });
  const addHook = useMutation({ mutationFn: () => api('/webhooks', { body: hook }), onSuccess: () => { setHook({ url: '', events: [] }); void qc.invalidateQueries({ queryKey: ['webhooks'] }); } });
  const delHook = useMutation({ mutationFn: (id: string) => api(`/webhooks/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['webhooks'] }) });
  const test = useMutation({ mutationFn: () => api('/webhooks/test', { method: 'POST' }) });
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Chaves de API">
        <p className="mb-3 text-sm text-zinc-500">Use o header <code>X-Api-Key</code>. Documentação interativa em <a className="text-brand-700 underline" href="/api/docs" target="_blank">/api/docs</a>.</p>
        <div className="mb-4 flex gap-2"><Input value={keyName} onChange={(e) => setKeyName(e.target.value)} /><Button onClick={() => createKey.mutate()}>Gerar</Button></div>
        <ErrorText error={createKey.error} />
        {newKey && <div className="mb-4 rounded-lg bg-amber-50 p-3 text-sm"><b>Copie agora</b> (não será exibida de novo):<code className="mt-1 block break-all">{newKey}</code></div>}
        <ul className="divide-y divide-zinc-100 text-sm">
          {keys.data?.map((k) => (
            <li key={k.id} className="flex items-center justify-between py-2">
              <span>{k.name} <code className="text-xs text-zinc-500">{k.prefix}…</code></span>
              {k.revokedAt ? <Badge color="red">revogada</Badge> : <Button size="sm" variant="ghost" onClick={() => revoke.mutate(k.id)}>Revogar</Button>}
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Webhooks" actions={<Button size="sm" variant="secondary" onClick={() => test.mutate()}>Enviar teste</Button>}>
        <div className="space-y-2">
          <Input placeholder="https://seu-sistema.com/webhook" value={hook.url} onChange={(e) => setHook({ ...hook, url: e.target.value })} />
          <div className="flex flex-wrap gap-1.5">
            {events.data?.map((ev) => (
              <label key={ev} className="flex items-center gap-1 rounded border border-zinc-200 px-1.5 py-0.5 text-xs">
                <input type="checkbox" checked={hook.events.includes(ev)} onChange={(e) => setHook({ ...hook, events: e.target.checked ? [...hook.events, ev] : hook.events.filter((x) => x !== ev) })} />{ev}
              </label>
            ))}
          </div>
          <p className="text-xs text-zinc-500">Nenhum marcado = todos. Assinatura: HMAC-SHA256 de <code>{'`${timestamp}.${body}`'}</code> no header <code>X-Sempraberto-Signature</code>.</p>
          <ErrorText error={addHook.error ?? test.error} />
          <Button onClick={() => addHook.mutate()} disabled={!hook.url}>Adicionar webhook</Button>
        </div>
        <ul className="mt-4 divide-y divide-zinc-100 text-sm">
          {hooks.data?.map((h) => (
            <li key={h.id} className="py-2">
              <div className="flex items-center justify-between"><span className="truncate">{h.url}</span><Button size="sm" variant="ghost" onClick={() => delHook.mutate(h.id)}>Remover</Button></div>
              <div className="text-xs text-zinc-500">segredo: <code>{h.secret}</code> · {h.events.length ? h.events.join(', ') : 'todos os eventos'}</div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function Plan() {
  const usage = useQuery({ queryKey: ['usage'], queryFn: () => api<Usage>('/billing/usage') });
  const { user } = useAuth();
  const canBuy = user?.role === 'owner' || user?.role === 'admin';
  const sub = useSubscription();
  const invoices = useInvoices();
  const qc = useQueryClient();
  const [editProfile, setEditProfile] = useState(false);
  const cancel = useMutation({
    mutationFn: (stop: boolean) => api(stop ? '/billing/cancel' : '/billing/resume', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['subscription'] }),
  });
  const u = usage.data;
  const s = sub.data;
  const bar = (k: string, label: string) => {
    const used = u?.usage[k] ?? 0;
    const max = Number(u?.limits[k] ?? 1);
    const pct = Math.min(100, (used / max) * 100);
    return (
      <div key={k}>
        <div className="flex justify-between text-sm"><span>{label}</span><span className="text-zinc-500">{used.toLocaleString('pt-BR')} / {max.toLocaleString('pt-BR')}</span></div>
        <div className="mt-1 h-1.5 rounded-full bg-zinc-100"><div className={cx('h-1.5 rounded-full', pct >= 90 ? 'bg-accent-500' : 'bg-brand-600')} style={{ width: `${pct}%` }} /></div>
      </div>
    );
  };
  const paid = s && s.plan !== 'trial' && s.currentPeriodEnd;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title={`Seu plano: ${String(u?.limits.name ?? '')}`}>
        <div className="space-y-3">{bar('instances', 'Números de WhatsApp')}{bar('resources', 'Profissionais / recursos')}{bar('users', 'Acessos ao painel')}{bar('flows', 'Robôs')}{bar('monthlyMessages', 'Mensagens do robô no mês')}</div>
      </Card>
      <Card title="Assinatura">
        {s && (
          <div className="space-y-3 text-sm" data-testid="assinatura">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-600">Situação</span>
              <Badge color={s.status === 'active' ? 'green' : s.status === 'past_due' ? 'yellow' : 'red'}>{s.plan === 'trial' && s.status === 'active' ? 'Teste grátis' : STATUS_LABEL[s.status]}</Badge>
            </div>
            {paid && (
              <div className="flex justify-between gap-2"><span className="text-zinc-600">{s.cancelAtPeriodEnd ? 'Termina em' : 'Próxima fatura'}</span><span className="font-medium">{new Date(s.currentPeriodEnd!).toLocaleDateString('pt-BR')} ({s.interval === 'yearly' ? 'anual' : 'mensal'})</span></div>
            )}
            {s.pendingPlan && <p className="rounded-lg bg-zinc-100 p-3 text-zinc-700">Na renovação, muda para o plano {PLAN_NAMES[s.pendingPlan] ?? s.pendingPlan} ({s.pendingInterval === 'yearly' ? 'anual' : 'mensal'}).</p>}
            {s.openInvoiceId && (
              <Link to={`/planos/fatura/${s.openInvoiceId}`} className="flex items-center justify-between rounded-lg bg-amber-50 p-3 font-semibold text-amber-900 hover:bg-amber-100">
                Você tem uma fatura em aberto <Icon name="chevronRight" className="h-4 w-4" />
              </Link>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Link to="/planos" className="inline-flex items-center gap-2 rounded-xl bg-brand-solid px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-solid-hover">
                <Icon name="crown" className="h-4 w-4" /> {s.plan === 'trial' ? 'Assinar um plano' : 'Mudar de plano'}
              </Link>
              {canBuy && paid && !s.cancelAtPeriodEnd && s.status !== 'cancelled' && (
                <Button variant="ghost" onClick={() => confirm('Cancelar a assinatura? Ela continua valendo até o fim do período já pago.') && cancel.mutate(true)}>Cancelar assinatura</Button>
              )}
              {canBuy && s.cancelAtPeriodEnd && <Button variant="secondary" onClick={() => cancel.mutate(false)}>Continuar assinando</Button>}
            </div>
            <ErrorText error={cancel.error} />
          </div>
        )}
      </Card>
      {canBuy && (
        <Card title="Dados para a fatura" actions={!editProfile && <Button variant="ghost" size="sm" onClick={() => setEditProfile(true)}>Editar</Button>}>
          {editProfile ? <BillingProfileForm onSaved={() => setEditProfile(false)} /> : <ProfileSummary />}
        </Card>
      )}
      <Card title="Faturas">
        {invoices.data?.length ? (
          <ul className="divide-y divide-zinc-100 text-sm" data-testid="faturas">
            {invoices.data.map((i) => (
              <li key={i.id}>
                <Link to={`/planos/fatura/${i.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-brand-700">
                  <span>
                    <span className="block font-medium">{i.number} · {i.description}</span>
                    <span className="text-xs text-zinc-500">{i.status === 'paid' && i.paidAt ? `Paga em ${new Date(i.paidAt).toLocaleDateString('pt-BR')}` : `Vence em ${dueLabel(i.dueDate)}`}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-semibold">{brl(i.amountCents)}</span>
                    <Badge color={i.status === 'paid' ? 'green' : i.status === 'void' ? 'gray' : i.overdue ? 'red' : 'yellow'}>{i.status === 'paid' ? 'Paga' : i.status === 'void' ? 'Cancelada' : i.overdue ? 'Vencida' : 'Em aberto'}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-500">Nenhuma fatura ainda.</p>
        )}
      </Card>
    </div>
  );
}

function ProfileSummary() {
  const q = useBillingProfile();
  const p = q.data?.profile;
  if (!p) return null;
  if (!p.name) return <p className="text-sm text-zinc-500">Ainda não preenchido. Pedimos na hora de assinar.</p>;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      <dt className="text-zinc-500">Nome</dt><dd>{p.name}</dd>
      <dt className="text-zinc-500">CPF/CNPJ</dt><dd>{maskDocument(p.document)}</dd>
      <dt className="text-zinc-500">E-mail</dt><dd>{p.email}</dd>
      {p.phone && (<><dt className="text-zinc-500">Telefone</dt><dd>{maskPhone(p.phone)}</dd></>)}
      {p.paymentMethod && (<><dt className="text-zinc-500">Pagamento</dt><dd>{p.paymentMethod === 'pix' ? 'Pix' : 'Boleto'}</dd></>)}
    </dl>
  );
}

const PLAN_NAMES: Record<string, string> = { starter: 'Essencial', pro: 'Profissional', business: 'Equipe', enterprise: 'Rede' };

function Account() {
  const [f, setF] = useState({ current: '', next: '' });
  const [confirm, setConfirm] = useState('');
  const mismatch = confirm !== '' && confirm !== f.next;
  // trocar a senha encerra as outras sessões; este navegador recebe uma sessão nova
  const m = useMutation({ mutationFn: () => api<{ accessToken?: string }>('/auth/password', { body: f }), onSuccess: (r) => r.accessToken && setToken(r.accessToken) });
  useEffect(() => {
    if (m.isSuccess) {
      setF({ current: '', next: '' });
      setConfirm('');
    }
  }, [m.isSuccess]);
  return (
    <Card title="Alterar senha">
      <div className="max-w-sm space-y-3">
        <PasswordField label="Senha atual" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
        <PasswordField label="Nova senha" hint="Mínimo de 8 caracteres" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
        <PasswordField label="Confirme a nova senha" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} invalid={mismatch} />
        {mismatch && <p className="text-sm text-red-600">As senhas não são iguais.</p>}
        <ErrorText error={m.error} />
        <Button onClick={() => m.mutate()} disabled={m.isPending || f.next.length < 8 || confirm !== f.next}>{m.isSuccess ? 'Senha alterada' : 'Alterar'}</Button>
      </div>
    </Card>
  );
}
