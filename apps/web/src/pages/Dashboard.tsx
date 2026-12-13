import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Badge, Card, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useNotifications } from '../lib/notifications';
import { Icon } from '../components/icons';
import type { Appointment, Conversation, Instance, Usage } from '../lib/types';
import { FirstSteps } from './FirstSteps';
import { statusBadge } from './Connections';
import { StatusStrip } from '../components/upsell/Upsell';

const fmtTime = (s: string) => new Date(s).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export default function DashboardPage() {
  const { tenant, user } = useAuth();
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 86400000);
  const appts = useQuery({ queryKey: ['appointments', 'today'], queryFn: () => api<Appointment[]>(`/appointments?from=${start.toISOString()}&to=${end.toISOString()}`) });
  const instances = useQuery({ queryKey: ['instances'], queryFn: () => api<Instance[]>('/instances') });
  const human = useQuery({ queryKey: ['conversations', 'human'], queryFn: () => api<Conversation[]>('/conversations?status=human') });
  const usage = useQuery({ queryKey: ['usage'], queryFn: () => api<Usage>('/billing/usage') });
  const counts = useNotifications();

  const active = (appts.data ?? []).filter((a) => a.status !== 'cancelled');
  const msgPct = usage.data ? Math.min(100, Math.round(((usage.data.usage.monthlyMessages ?? 0) / Number(usage.data.limits.monthlyMessages)) * 100)) : 0;

  return (
    <>
      <PageHeader title={`${greeting()}${user?.name ? `, ${user.name.split(' ')[0]}` : ''}!`} subtitle={`Resumo de hoje na ${tenant?.name ?? 'sua empresa'}`} />
      <FirstSteps />
      <div className="mb-6"><StatusStrip /></div>
      {(counts.agenda > 0 || counts.conversas > 0) && (
        <div className="mb-6 flex flex-wrap gap-3" data-testid="novidades">
          {counts.agenda > 0 && (
            <Link to="/agenda" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-900 hover:underline">
              <Icon name="calendar" className="h-4 w-4" />
              {counts.agenda === 1 ? 'Chegou 1 agendamento novo' : `Chegaram ${counts.agenda} agendamentos novos`}. Ver na agenda →
            </Link>
          )}
          {counts.conversas > 0 && (
            <Link to="/inbox" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-900 hover:underline">
              <Icon name="chat" className="h-4 w-4" />
              {counts.conversas === 1 ? '1 conversa com mensagem nova' : `${counts.conversas} conversas com mensagens novas`}. Abrir conversas →
            </Link>
          )}
        </div>
      )}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Agendamentos hoje" value={active.length} to="/agenda" />
        <Stat label="Aguardando atendente" value={human.data?.length ?? 0} highlight={(human.data?.length ?? 0) > 0} to="/inbox" />
        <Stat label="WhatsApps conectados" value={`${instances.data?.filter((i) => i.status === 'connected').length ?? 0}/${instances.data?.length ?? 0}`} />
        <div className="rounded-xl border border-zinc-200 bg-surface p-4">
          <div className="text-sm text-zinc-500">Mensagens do mês</div>
          <div className="mt-1 text-2xl font-semibold">{usage.data?.usage.monthlyMessages ?? 0}</div>
          <div className="mt-2 h-1.5 rounded-full bg-zinc-100"><div className="h-1.5 rounded-full bg-brand-600" style={{ width: `${msgPct}%` }} /></div>
          <div className="mt-1 text-xs text-zinc-500">{msgPct}% do plano {String(usage.data?.limits.name ?? '')}</div>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Agenda de hoje" className="lg:col-span-2" actions={<Link to="/agenda" className="text-sm text-brand-700">Ver agenda →</Link>}>
          {active.length === 0 ? (
            <p className="text-sm text-zinc-500">Nenhum agendamento para hoje.</p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {active.map((a) => (
                <li key={a.id} className="flex items-center gap-4 py-2.5 text-sm">
                  <span className="w-12 font-mono font-medium">{fmtTime(a.startsAt)}</span>
                  <span className="flex-1"><b>{a.contactName ?? 'Cliente'}</b> · {a.service}</span>
                  <span className="text-zinc-500">{a.resource}</span>
                  <Badge color={a.status === 'confirmed' ? 'green' : 'yellow'}>{a.status === 'confirmed' ? 'confirmado' : a.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Conexões">
          {(instances.data ?? []).length === 0 ? (
            <p className="text-sm text-zinc-500">Nenhum WhatsApp. <Link className="text-brand-700" to="/connections">Conectar agora →</Link></p>
          ) : (
            <ul className="space-y-2">
              {instances.data!.map((i) => (
                <li key={i.id} className="flex items-center justify-between text-sm">
                  <span>{i.name}{i.phone && <span className="ml-1 text-zinc-500">+{i.phone}</span>}</span>
                  {statusBadge(i.status)}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

function Stat({ label, value, highlight, to }: { label: string; value: number | string; highlight?: boolean; to?: string }) {
  const cls = `block rounded-xl border p-4 ${highlight ? 'border-amber-300 bg-amber-50' : 'border-zinc-200 bg-surface'} ${to ? 'hover:border-brand-500' : ''}`;
  const body = (
    <>
      <div className="text-sm text-zinc-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
    </>
  );
  return to ? <Link to={to} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Bom dia, boa tarde ou boa noite, pelo relógio de quem está usando. */
function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}
