import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Badge, Button, cx, Empty, ErrorText, Field, Input, Modal, PageHeader, Select, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { Appointment, ApptStatus, Resource, Service } from '../lib/types';

const statusMap: Record<ApptStatus, [string, 'green' | 'yellow' | 'red' | 'gray' | 'blue']> = {
  confirmed: ['Confirmado', 'green'],
  pending: ['Pendente', 'yellow'],
  cancelled: ['Cancelado', 'red'],
  completed: ['Concluído', 'blue'],
  no_show: ['Faltou', 'gray'],
};
const dayKey = (d: Date) => d.toLocaleDateString('sv-SE');
const startOfWeek = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};

export default function AgendaPage() {
  const { tenant } = useAuth();
  const [week, setWeek] = useState(() => startOfWeek(new Date()));
  const [resourceId, setResourceId] = useState('');
  const [creating, setCreating] = useState(false);
  const end = new Date(week.getTime() + 7 * 86400000);
  const resources = useQuery({ queryKey: ['resources'], queryFn: () => api<Resource[]>('/resources') });
  const appts = useQuery({
    queryKey: ['appointments', week.toISOString(), resourceId],
    queryFn: () => api<Appointment[]>(`/appointments?from=${week.toISOString()}&to=${end.toISOString()}${resourceId ? `&resourceId=${resourceId}` : ''}`),
  });
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => new Date(week.getTime() + i * 86400000)), [week]);
  const byDay = useMemo(() => {
    const m = new Map<string, Appointment[]>();
    for (const a of appts.data ?? []) m.set(dayKey(new Date(a.startsAt)), [...(m.get(dayKey(new Date(a.startsAt))) ?? []), a]);
    return m;
  }, [appts.data]);
  const [open, setOpen] = useState<Appointment | null>(null);

  return (
    <>
      <PageHeader
        title="Agenda"
        subtitle="Horários marcados pelo robô e por você. Se o Google Agenda estiver conectado, aparecem lá também."
        actions={
          <>
            <Select value={resourceId} onChange={(e) => setResourceId(e.target.value)} className="w-48">
              <option value="">Todos: {tenant?.settings.resourceLabel ?? 'Profissional'}</option>
              {resources.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
            <Button onClick={() => setCreating(true)}>+ Agendar</Button>
          </>
        }
      />
      <div className="mb-4 flex items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => setWeek(new Date(week.getTime() - 7 * 86400000))}>←</Button>
        <Button variant="secondary" size="sm" onClick={() => setWeek(startOfWeek(new Date()))}>Hoje</Button>
        <Button variant="secondary" size="sm" onClick={() => setWeek(new Date(week.getTime() + 7 * 86400000))}>→</Button>
        <span className="ml-2 text-sm text-zinc-600">{week.toLocaleDateString('pt-BR')} – {new Date(end.getTime() - 1).toLocaleDateString('pt-BR')}</span>
      </div>
      <div className="grid gap-3 md:grid-cols-7">
        {days.map((d) => {
          const list = byDay.get(dayKey(d)) ?? [];
          const isToday = dayKey(d) === dayKey(new Date());
          return (
            <div key={d.toISOString()} className={cx('min-h-40 rounded-xl border bg-surface p-2', isToday ? 'border-brand-500' : 'border-zinc-200')}>
              <div className="mb-2 px-1 text-xs font-medium uppercase text-zinc-500">{d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</div>
              <div className="space-y-1.5">
                {list.map((a) => (
                  <button key={a.id} onClick={() => setOpen(a)} className={cx('w-full rounded-lg border px-2 py-1.5 text-left text-xs hover:shadow-sm', a.status === 'cancelled' ? 'border-zinc-100 bg-zinc-50 text-zinc-400 line-through' : a.status === 'pending' ? 'border-amber-200 bg-amber-50' : 'border-brand-100 bg-brand-50')}>
                    <div className="font-semibold">{new Date(a.startsAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · {a.contactName ?? 'Cliente'}</div>
                    <div className="truncate text-zinc-600">{a.service} · {a.resource}</div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {open && <Details appt={open} onClose={() => setOpen(null)} />}
      {creating && <NewAppointment onClose={() => setCreating(false)} resources={resources.data ?? []} />}
    </>
  );
}

function Details({ appt, onClose }: { appt: Appointment; onClose: () => void }) {
  const qc = useQueryClient();
  const m = useMutation({ mutationFn: (status: ApptStatus) => api(`/appointments/${appt.id}`, { method: 'PATCH', body: { status } }), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['appointments'] }); onClose(); } });
  return (
    <Modal open onClose={onClose} title="Agendamento">
      <dl className="grid grid-cols-[120px_1fr] gap-y-2 text-sm">
        <dt className="text-zinc-500">Cliente</dt><dd>{appt.contactName ?? '—'} {appt.contactPhone && <span className="text-zinc-500">+{appt.contactPhone}</span>}</dd>
        <dt className="text-zinc-500">Quando</dt><dd>{new Date(appt.startsAt).toLocaleString('pt-BR', { dateStyle: 'full', timeStyle: 'short' })}</dd>
        <dt className="text-zinc-500">Serviço</dt><dd>{appt.service}</dd>
        <dt className="text-zinc-500">Com</dt><dd>{appt.resource}</dd>
        {appt.partySize && <><dt className="text-zinc-500">Pessoas</dt><dd>{appt.partySize}</dd></>}
        {appt.notes && <><dt className="text-zinc-500">Obs.</dt><dd>{appt.notes}</dd></>}
        <dt className="text-zinc-500">Status</dt><dd><Badge color={statusMap[appt.status][1]}>{statusMap[appt.status][0]}</Badge></dd>
        <dt className="text-zinc-500">Origem</dt><dd>{appt.source}{appt.googleEventId && ' · no Google Agenda'}</dd>
      </dl>
      <ErrorText error={m.error} />
      <div className="mt-5 flex flex-wrap gap-2">
        {appt.status === 'pending' && <Button size="sm" onClick={() => m.mutate('confirmed')}>Confirmar</Button>}
        {appt.status !== 'cancelled' && <Button size="sm" variant="secondary" onClick={() => m.mutate('completed')}>Concluído</Button>}
        {appt.status !== 'cancelled' && <Button size="sm" variant="secondary" onClick={() => m.mutate('no_show')}>Faltou</Button>}
        {appt.status !== 'cancelled' && <Button size="sm" variant="danger" onClick={() => confirm('Cancelar este agendamento?') && m.mutate('cancelled')}>Cancelar</Button>}
      </div>
    </Modal>
  );
}

function NewAppointment({ onClose, resources }: { onClose: () => void; resources: Resource[] }) {
  const qc = useQueryClient();
  const services = useQuery({ queryKey: ['services'], queryFn: () => api<Service[]>('/services') });
  const [f, setF] = useState({ serviceId: '', resourceId: 'any', date: new Date().toLocaleDateString('sv-SE'), start: '', customerName: '', notes: '' });
  const slots = useQuery({
    enabled: !!f.serviceId && !!f.date,
    queryKey: ['slots', f.serviceId, f.resourceId, f.date],
    queryFn: () => api<{ start: string; resourceId: string; resourceName: string }[]>(`/availability/slots?serviceId=${f.serviceId}&resourceId=${f.resourceId}&date=${f.date}`),
  });
  const chosen = slots.data?.find((s) => s.start === f.start);
  const m = useMutation({
    mutationFn: () => api('/appointments', { body: { serviceId: f.serviceId, resourceId: chosen?.resourceId ?? f.resourceId, start: f.start, customerName: f.customerName || undefined, notes: f.notes || undefined } }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['appointments'] }); onClose(); },
  });
  return (
    <Modal open onClose={onClose} title="Novo agendamento">
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Serviço">
            <Select value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value, start: '' })}>
              <option value="">Selecione…</option>
              {services.data?.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.durationMin} min)</option>)}
            </Select>
          </Field>
          <Field label="Com">
            <Select value={f.resourceId} onChange={(e) => setF({ ...f, resourceId: e.target.value, start: '' })}>
              <option value="any">Qualquer disponível</option>
              {resources.filter((r) => r.active).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Data"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value, start: '' })} /></Field>
        {f.serviceId && (
          <div>
            <div className="mb-1 text-sm font-medium text-zinc-700">Horário</div>
            {slots.data?.length === 0 ? <Empty>Sem horários livres neste dia.</Empty> : (
              <div className="flex flex-wrap gap-1.5">
                {slots.data?.map((s) => (
                  <button key={s.start} onClick={() => setF({ ...f, start: s.start })} className={cx('rounded-md border px-2.5 py-1 text-sm', f.start === s.start ? 'border-brand-600 bg-brand-600 text-white' : 'border-zinc-300 hover:bg-zinc-100')} title={s.resourceName}>
                    {new Date(s.start).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <Field label="Nome do cliente"><Input value={f.customerName} onChange={(e) => setF({ ...f, customerName: e.target.value })} /></Field>
        <Field label="Observações"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <ErrorText error={m.error} />
        <Button disabled={!f.start || m.isPending} onClick={() => m.mutate()}>Agendar{chosen ? ` com ${chosen.resourceName}` : ''}</Button>
      </div>
    </Modal>
  );
}

