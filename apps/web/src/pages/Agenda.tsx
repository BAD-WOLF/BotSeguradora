import { durationLabel } from '../lib/duration';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button, cx, Empty, ErrorText, Field, Input, Modal, PageHeader, Select, Textarea } from '../components/ui';
import { api } from '../lib/api';
import type { Appointment, ApptStatus, Resource, Service } from '../lib/types';

const statusMap: Record<ApptStatus, [string, 'green' | 'yellow' | 'red' | 'gray' | 'blue']> = {
  confirmed: ['Confirmado', 'green'],
  pending: ['Pendente', 'yellow'],
  cancelled: ['Cancelado', 'red'],
  completed: ['Concluído', 'blue'],
  no_show: ['Faltou', 'gray'],
};
const dayKey = (d: Date) => d.toLocaleDateString('sv-SE');
const WEEKDAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
/** segunda-feira da semana de d (a grade começa na segunda) */
const startOfWeek = (d: Date) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const time = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const chipCls = (a: Appointment) =>
  a.status === 'cancelled'
    ? 'border-zinc-100 bg-zinc-50 text-zinc-500 line-through'
    : a.status === 'pending'
      ? 'border-amber-200 bg-amber-50 text-amber-950'
      : 'border-brand-100 bg-brand-50 text-brand-900';

/** Data vinda do link "Ver na agenda" (?dia=AAAA-MM-DD), ou hoje. */
function initialDay(param: string | null) {
  const m = param && /^(\d{4})-(\d{2})-(\d{2})$/.exec(param);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
}

export default function AgendaPage() {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [selected, setSelected] = useState(() => initialDay(params.get('dia')));
  const [month, setMonth] = useState(() => monthStart(selected));
  const [resourceId, setResourceId] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Appointment | null>(null);
  // novos desde a última visita: continuam destacados enquanto a página estiver aberta
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());

  const gridStart = startOfWeek(month);
  const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const weeks = Math.ceil((nextMonth.getTime() - gridStart.getTime()) / (7 * 86400000));
  const days = useMemo(() => Array.from({ length: weeks * 7 }, (_, i) => addDays(gridStart, i)), [gridStart.getTime(), weeks]); // eslint-disable-line react-hooks/exhaustive-deps
  const gridEnd = addDays(gridStart, weeks * 7);

  const resources = useQuery({ queryKey: ['resources'], queryFn: () => api<Resource[]>('/resources') });
  const appts = useQuery({
    queryKey: ['appointments', 'mes', gridStart.toISOString(), resourceId],
    queryFn: () => api<Appointment[]>(`/appointments?from=${gridStart.toISOString()}&to=${gridEnd.toISOString()}${resourceId ? `&resourceId=${resourceId}` : ''}`),
  });
  const byDay = useMemo(() => {
    const m = new Map<string, Appointment[]>();
    for (const a of appts.data ?? []) {
      const k = dayKey(new Date(a.startsAt));
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    return m;
  }, [appts.data]);

  // abriu a Agenda: o que era novo fica destacado e passa a "visto" (a bolinha da barra lateral apaga).
  // Na primeira carga marca todos, até os de outros meses; depois, só os que chegarem com a página aberta.
  const firstLoad = useRef(true);
  const seen = useMutation({
    mutationFn: (ids?: string[]) => api('/appointments/seen', { body: ids ? { ids } : {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  useEffect(() => {
    if (!appts.data) return;
    const unseen = appts.data.filter((a) => !a.seenAt && !fresh.has(a.id)).map((a) => a.id);
    if (unseen.length) setFresh((s) => new Set([...s, ...unseen]));
    if (firstLoad.current) {
      firstLoad.current = false;
      seen.mutate(undefined);
    } else if (unseen.length) seen.mutate(unseen);
  }, [appts.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const today = dayKey(new Date());
  const monthLabel = month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const inMonth = (appts.data ?? []).filter((a) => new Date(a.startsAt).getMonth() === month.getMonth() && a.status !== 'cancelled');
  const selectedList = byDay.get(dayKey(selected)) ?? [];
  const upcoming = (appts.data ?? []).filter((a) => a.status !== 'cancelled' && new Date(a.startsAt).getTime() >= Date.now()).slice(0, 5);
  const freshInMonth = inMonth.filter((a) => fresh.has(a.id)).length;

  const goMonth = (delta: number) => {
    const m = new Date(month.getFullYear(), month.getMonth() + delta, 1);
    setMonth(m);
    setSelected(m);
  };
  const goToday = () => {
    setMonth(monthStart(new Date()));
    setSelected(new Date());
  };
  const pick = (d: Date) => {
    setSelected(d);
    if (d.getMonth() !== month.getMonth()) setMonth(monthStart(d));
  };

  return (
    <>
      <PageHeader
        title="Agenda"
        subtitle="Todos os horários do mês, marcados pelo robô e por você. Toque em um dia para ver os detalhes."
        actions={
          <>
            <Select value={resourceId} onChange={(e) => setResourceId(e.target.value)} className="w-48" aria-label="De quem é a agenda">
              <option value="">Agenda de todos</option>
              {resources.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
            <Button onClick={() => setCreating(true)}>+ Agendar</Button>
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => goMonth(-1)} aria-label="Mês anterior">←</Button>
        <Button variant="secondary" size="sm" onClick={goToday}>Hoje</Button>
        <Button variant="secondary" size="sm" onClick={() => goMonth(1)} aria-label="Próximo mês">→</Button>
        <h2 className="ml-2 text-lg font-semibold first-letter:uppercase" aria-live="polite">{monthLabel}</h2>
        <span className="w-full text-sm text-zinc-600 sm:w-auto">
          {inMonth.length === 0 ? 'Nenhum agendamento no mês' : inMonth.length === 1 ? '1 agendamento no mês' : `${inMonth.length} agendamentos no mês`}
          {freshInMonth > 0 && <>, <span className="font-semibold text-red-700">{freshInMonth === 1 ? '1 novo' : `${freshInMonth} novos`}</span></>}
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-surface" data-testid="agenda-mes">
        <div className="grid grid-cols-7 border-b border-zinc-200 bg-zinc-50 text-center text-[11px] font-medium uppercase text-zinc-600" aria-hidden="true">
          {WEEKDAYS.map((w) => <div key={w} className="py-1.5">{w}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const k = dayKey(d);
            const list = byDay.get(k) ?? [];
            const active = list.filter((a) => a.status !== 'cancelled');
            const out = d.getMonth() !== month.getMonth();
            const isSel = k === dayKey(selected);
            const hasNew = list.some((a) => fresh.has(a.id));
            const countText = `${active.length === 1 ? 'agendamento' : 'agendamentos'}${hasNew ? ', com novos' : ''}`;
            return (
              <div key={k} className={cx('min-h-16 border-b border-r border-zinc-200 p-1 sm:min-h-28', out && 'bg-zinc-50/60', isSel && 'bg-brand-50/60')}>
                <button
                  onClick={() => pick(d)}
                  aria-pressed={isSel}
                  className={cx(
                    'flex w-full items-center gap-1 rounded-md px-1 py-0.5 text-left text-xs hover:bg-zinc-100',
                    out ? 'text-zinc-500' : 'text-zinc-800',
                  )}
                >
                  {/* o nome lido pelo leitor de tela parte do que está visível: "domingo, 14 de dezembro, 2 agendamentos" */}
                  <span className="sr-only">{d.toLocaleDateString('pt-BR', { weekday: 'long' })}, </span>
                  <span className={cx('grid h-6 min-w-6 place-items-center rounded-full font-semibold', k === today && 'bg-brand-solid text-white', isSel && k !== today && 'ring-2 ring-brand-500')}>{d.getDate()}</span>
                  <span className="sr-only"> de {d.toLocaleDateString('pt-BR', { month: 'long' })}</span>
                  {active.length === 0 ? (
                    <span className="sr-only">, nenhum agendamento</span>
                  ) : (
                    <>
                      <span className="sr-only">, </span>
                      <span className={cx('ml-auto rounded-full px-1.5 text-[10px] font-bold sm:hidden', hasNew ? 'bg-red-600 text-white' : 'bg-brand-100 text-brand-900')}>{active.length}</span>
                      <span className="hidden sm:inline"><span className="sr-only">{active.length}</span></span>
                      <span className="sr-only"> {countText}</span>
                    </>
                  )}
                </button>
                <div className="mt-1 hidden space-y-1 sm:block">
                  {list.slice(0, 3).map((a) => (
                    <button key={a.id} onClick={() => setOpen(a)} className={cx('flex w-full items-center gap-1 truncate rounded border px-1.5 py-0.5 text-left text-[11px] hover:shadow-sm', chipCls(a))}>
                      {fresh.has(a.id) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" aria-hidden="true" />}
                      <span className="font-semibold">{time(a.startsAt)}</span>
                      <span className="truncate">{a.contactName ?? 'Cliente'}</span>
                      {fresh.has(a.id) && <span className="sr-only">(novo)</span>}
                    </button>
                  ))}
                  {list.length > 3 && (
                    <button onClick={() => pick(d)} className="w-full rounded px-1.5 text-left text-[11px] font-medium text-brand-700 hover:underline">+ {list.length - 3} mais</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <section className="mt-5" aria-labelledby="dia-escolhido">
        <h2 id="dia-escolhido" className="mb-2 text-base font-semibold first-letter:uppercase">
          {selected.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}
        </h2>
        {selectedList.length === 0 ? (
          <>
            <Empty>Nenhum horário marcado neste dia.</Empty>
            {upcoming.length > 0 && (
              <div className="mt-4">
                <h3 className="mb-2 text-sm font-semibold text-zinc-700">Próximos horários marcados</h3>
                <ul className="space-y-2">
                  {upcoming.map((a) => (
                    <li key={a.id}>
                      <button onClick={() => pick(new Date(a.startsAt))} className={cx('flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-2.5 text-left text-sm hover:shadow-sm', chipCls(a))}>
                        <span className="font-semibold first-letter:uppercase">{new Date(a.startsAt).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}, {time(a.startsAt)}</span>
                        <span>{a.contactName ?? 'Cliente'} · {a.service} com {a.resource}</span>
                        {fresh.has(a.id) && <span className="ml-auto"><Badge color="red">novo</Badge></span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <ul className="space-y-2">
            {selectedList.map((a) => (
              <li key={a.id}>
                <button onClick={() => setOpen(a)} className={cx('flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-3 text-left text-sm hover:shadow-sm', chipCls(a))}>
                  <span className="text-base font-bold tabular-nums">{time(a.startsAt)}</span>
                  <span className="font-medium">{a.contactName ?? 'Cliente'}</span>
                  <span className="text-zinc-700">{a.service} · com {a.resource}</span>
                  {(a.notes || a.answers?.length) && <span className="w-full text-xs text-zinc-700">{[...(a.answers ?? []).map((x) => x.value), a.notes].filter(Boolean).join(' · ')}</span>}
                  <span className="ml-auto flex items-center gap-2">
                    {fresh.has(a.id) && <Badge color="red">novo</Badge>}
                    <Badge color={statusMap[a.status][1]}>{statusMap[a.status][0]}</Badge>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-zinc-600">Os marcados com <b>novo</b> chegaram desde a sua última visita à Agenda.</p>
      </section>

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
        {appt.answers?.map((a, i) => (
          <Fragment key={i}>
            <dt className="text-zinc-500">{a.label.replace(/[?:]+$/, '')}</dt>
            <dd>{a.value}</dd>
          </Fragment>
        ))}
        {appt.notes && <><dt className="text-zinc-500">Observação</dt><dd className="whitespace-pre-line">{appt.notes}</dd></>}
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
              {services.data?.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}{durationLabel(s) ? ` (${durationLabel(s)})` : ''}</option>)}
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

