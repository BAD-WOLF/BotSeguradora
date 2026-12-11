import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, cx, ErrorText, Field, Input, Modal, PageHeader, Select, Textarea } from '../components/ui';
import { api, brl } from '../lib/api';
import { Icon } from '../components/icons';
import { useAuth } from '../lib/auth';
import type { Usage, User } from '../lib/types';

const tabs = [['company', 'Empresa'], ['google', 'Google Agenda'], ['team', 'Equipe'], ['api', 'Integrações (para programadores)'], ['plan', 'Plano'], ['account', 'Minha conta']] as const;
type Tab = (typeof tabs)[number][0];

export default function SettingsPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get('google') ? 'google' : 'company');
  return (
    <>
      <PageHeader title="Configurações" />
      <div className="mb-6 flex flex-wrap gap-1 border-b border-zinc-200">
        {tabs.map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx('-mb-px border-b-2 px-4 py-2 text-sm', tab === k ? 'border-brand-600 font-medium text-brand-700' : 'border-transparent text-zinc-500 hover:text-zinc-800')}>{l}</button>
        ))}
      </div>
      {tab === 'company' && <Company />}
      {tab === 'google' && <Google status={params.get('google')} />}
      {tab === 'team' && <Team />}
      {tab === 'api' && <ApiAndWebhooks />}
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
        <div className="sm:col-span-2">
          <div className="mb-1.5 text-sm font-medium text-zinc-700">Lembrete automático no WhatsApp</div>
          <div className="flex flex-wrap gap-2">
            {REMINDERS.map(([v, l]) => {
              const on = f.reminders.includes(v);
              return (
                <button key={v} type="button" onClick={() => setF({ ...f, reminders: on ? f.reminders.filter((x) => x !== v) : [...f.reminders, v].sort((a, b) => b - a) })} className={cx('rounded-lg border px-3 py-2 text-sm', on ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100')}>
                  {on && <Icon name="check" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />}{l}
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-xs text-zinc-500">O cliente responde 1 para confirmar ou 2 para cancelar. Nenhum marcado = sem lembrete.</p>
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="h-4 w-4" checked={f.autoConfirm} onChange={(e) => setF({ ...f, autoConfirm: e.target.checked })} />
          Horários marcados pelo WhatsApp já entram confirmados (desmarque se quiser aprovar um por um)
        </label>
        <details className="rounded-lg border border-zinc-200 p-3 text-sm sm:col-span-2">
          <summary className="cursor-pointer text-zinc-600">Personalizar o texto do lembrete</summary>
          <div className="mt-3">
            <Field label="Texto" hint="Palavras que são trocadas sozinhas: {{nome}} {{empresa}} {{data}} {{hora}} {{servico}} {{recurso}}. Deixe vazio para usar o texto padrão.">
              <Textarea rows={4} value={f.reminderTemplate} onChange={(e) => setF({ ...f, reminderTemplate: e.target.value })} />
            </Field>
          </div>
        </details>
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
        <p className="text-sm text-zinc-500">A integração não está habilitada neste servidor (configure GOOGLE_CLIENT_ID/SECRET).</p>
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
  const add = useMutation({ mutationFn: () => api('/users', { body: f }), onSuccess: () => { setOpen(false); void qc.invalidateQueries({ queryKey: ['users'] }); } });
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
          <Field label="Senha inicial"><Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <Field label="Papel"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="agent">Atendente</option><option value="admin">Administrador</option></Select></Field>
          <ErrorText error={add.error} />
          <Button onClick={() => add.mutate()}>Adicionar</Button>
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
          <p className="text-xs text-zinc-500">Nenhum marcado = todos. Assinatura: HMAC-SHA256 de <code>{'`${timestamp}.${body}`'}</code> no header <code>X-Marcai-Signature</code>.</p>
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
  const plans = useQuery({ queryKey: ['plans'], queryFn: () => api<{ id: string; name: string; priceCents: number; instances: number; resources: number; monthlyMessages: number; apiAccess: boolean }[]>('/billing/plans') });
  const u = usage.data;
  const bar = (k: string, label: string) => {
    const used = u?.usage[k] ?? 0;
    const max = Number(u?.limits[k] ?? 1);
    return (
      <div key={k}>
        <div className="flex justify-between text-sm"><span>{label}</span><span className="text-zinc-500">{used} / {max.toLocaleString('pt-BR')}</span></div>
        <div className="mt-1 h-1.5 rounded-full bg-zinc-100"><div className="h-1.5 rounded-full bg-brand-600" style={{ width: `${Math.min(100, (used / max) * 100)}%` }} /></div>
      </div>
    );
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
      <Card title={`Seu plano: ${String(u?.limits.name ?? '')}`}>
        <div className="space-y-3">{bar('instances', 'Números de WhatsApp')}{bar('resources', 'Profissionais / recursos')}{bar('users', 'Usuários')}{bar('flows', 'Fluxos')}{bar('monthlyMessages', 'Mensagens no mês')}</div>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {plans.data?.filter((p) => p.id !== 'trial').map((p) => (
          <div key={p.id} className={cx('rounded-xl border bg-surface p-4', u?.plan === p.id ? 'border-brand-600 ring-2 ring-brand-100' : 'border-zinc-200')}>
            <div className="font-semibold">{p.name}</div>
            <div className="my-2 text-2xl font-semibold">{p.priceCents ? brl(p.priceCents) : 'Sob consulta'}<span className="text-xs font-normal text-zinc-500">{p.priceCents ? '/mês' : ''}</span></div>
            <ul className="space-y-1 text-xs text-zinc-600">
              <li>{p.instances} número(s) de WhatsApp</li><li>{p.resources} profissionais</li><li>{p.monthlyMessages.toLocaleString('pt-BR')} mensagens/mês</li><li>{p.apiAccess ? 'API + webhooks' : 'Sem API'}</li>
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function Account() {
  const [f, setF] = useState({ current: '', next: '' });
  const m = useMutation({ mutationFn: () => api('/auth/password', { body: f }) });
  useEffect(() => { if (m.isSuccess) setF({ current: '', next: '' }); }, [m.isSuccess]);
  return (
    <Card title="Alterar senha">
      <div className="max-w-sm space-y-3">
        <Field label="Senha atual"><Input type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
        <Field label="Nova senha"><Input type="password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
        <ErrorText error={m.error} />
        <Button onClick={() => m.mutate()} disabled={f.next.length < 8}>{m.isSuccess ? 'Senha alterada' : 'Alterar'}</Button>
      </div>
    </Card>
  );
}
