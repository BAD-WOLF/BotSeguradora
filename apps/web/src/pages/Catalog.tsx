import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Modal, PageHeader, Select, WEEKDAYS } from '../components/ui';
import { api, brl } from '../lib/api';
import { Icon } from '../components/icons';
import { ImagePicker } from '../components/ImagePicker';
import { imageUrl } from '../lib/media';
import { useAuth } from '../lib/auth';
import type { Availability, Resource, Service } from '../lib/types';
import { usePlan } from '../lib/plans';
import { LockedFeature } from '../components/upsell/Upsell';

export default function CatalogPage() {
  const { tenant } = useAuth();
  const label = tenant?.settings.resourceLabel ?? 'Profissional';
  const services = useQuery({ queryKey: ['services'], queryFn: () => api<Service[]>('/services') });
  const resources = useQuery({ queryKey: ['resources'], queryFn: () => api<Resource[]>('/resources') });
  const [svc, setSvc] = useState<Partial<Service> | null>(null);
  const [res, setRes] = useState<Partial<Resource> | null>(null);

  return (
    <>
      <PageHeader title="Serviços e equipe" subtitle={`O que você oferece, quem (ou o quê: ${label.toLowerCase()}) atende e em quais horários.`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Serviços" actions={<Button size="sm" onClick={() => setSvc({ durationMin: 30, bufferMin: 0, active: true })}>+ Serviço</Button>}>
          {services.data?.length === 0 ? <Empty>Cadastre seu primeiro serviço.</Empty> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-zinc-500"><tr><th className="pb-2">Nome</th><th>Duração</th><th>Preço</th><th /></tr></thead>
              <tbody className="divide-y divide-zinc-100">
                {services.data?.map((s) => (
                  <tr key={s.id} className={s.active ? '' : 'opacity-50'}>
                    <td className="py-2">
                      <div className="flex items-center gap-2">
                        {s.image ? <img src={imageUrl(s.image)} alt="" className="h-8 w-8 rounded-md object-cover" /> : <span className="h-8 w-8 rounded-md bg-zinc-100" />}
                        <span>{s.name} {s.key && <code className="ml-1 rounded bg-zinc-100 px-1 text-xs">{s.key}</code>}</span>
                      </div>
                    </td>
                    <td>{s.durationMin} min</td>
                    <td>{brl(s.priceCents)}</td>
                    <td className="text-right"><Button size="sm" variant="ghost" onClick={() => setSvc(s)}>Editar</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title={`Quem atende (${label})`} actions={<Button size="sm" onClick={() => setRes({ active: true, kind: 'professional', serviceIds: [], availability: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: '09:00', end: '18:00' })) })}>+ {label}</Button>}>
          {resources.data?.length === 0 ? <Empty>Cadastre quem atende (ou as mesas/salas).</Empty> : (
            <ul className="divide-y divide-zinc-100">
              {resources.data?.map((r) => (
                <li key={r.id} className={`flex items-center justify-between py-2.5 text-sm ${r.active ? '' : 'opacity-50'}`}>
                  <div className="flex items-center gap-3">
                    {r.image ? <img src={imageUrl(r.image)} alt="" className="h-10 w-10 rounded-full object-cover" /> : <span className="grid h-10 w-10 place-items-center rounded-full bg-zinc-100 text-sm font-medium text-zinc-500">{r.name.slice(0, 1)}</span>}
                    <div>
                    <div className="font-medium">{r.name} {r.capacity && <span className="text-zinc-500">· até {r.capacity} pessoas</span>}</div>
                    <div className="text-xs text-zinc-500">
                      {r.availability.length ? [...new Set(r.availability.map((a) => WEEKDAYS[a.weekday]!.slice(0, 3)))].join(', ') : 'Sem expediente definido'}
                      {r.googleCalendarId && <> · <Badge color="blue">Google</Badge></>}
                    </div>
                    </div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setRes(r)}>Editar</Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {svc && <ServiceModal value={svc} onClose={() => setSvc(null)} />}
      {res && <ResourceModal value={res} services={services.data ?? []} label={label} onClose={() => setRes(null)} />}
    </>
  );
}

function ServiceModal({ value, onClose }: { value: Partial<Service>; onClose: () => void }) {
  const qc = useQueryClient();
  const { has } = usePlan();
  const canImages = has('images');
  const [f, setF] = useState({ image: value.image ?? null, name: value.name ?? '', key: value.key ?? '', durationMin: value.durationMin ?? 30, bufferMin: value.bufferMin ?? 0, price: value.priceCents != null ? (value.priceCents / 100).toFixed(2) : '', active: value.active ?? true, description: value.description ?? '' });
  const m = useMutation({
    mutationFn: () => {
      const body = { image: f.image, name: f.name, key: f.key || null, durationMin: Number(f.durationMin), bufferMin: Number(f.bufferMin), priceCents: f.price ? Math.round(Number(f.price.replace(',', '.')) * 100) : null, active: f.active, description: f.description || null };
      return value.id ? api(`/services/${value.id}`, { method: 'PATCH', body }) : api('/services', { body });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['services'] }); onClose(); },
  });
  return (
    <Modal open onClose={onClose} title={value.id ? 'Editar serviço' : 'Novo serviço'}>
      <div className="space-y-4">
        <Field label="Nome"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        {canImages || f.image ? (
          <ImagePicker label="Foto do serviço (opcional)" hint="Aparece para o cliente quando o robô mostra a lista de serviços." value={f.image} onChange={(image) => setF({ ...f, image: image ?? null })} />
        ) : (
          <LockedFeature feature="images" compact />
        )}
        <div className="grid grid-cols-3 gap-3">
          <Field label="Duração (min)"><Input type="number" value={f.durationMin} onChange={(e) => setF({ ...f, durationMin: Number(e.target.value) })} /></Field>
          <Field label="Intervalo após (min)"><Input type="number" value={f.bufferMin} onChange={(e) => setF({ ...f, bufferMin: Number(e.target.value) })} /></Field>
          <Field label="Preço (R$)"><Input value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="40,00" /></Field>
        </div>
        <Field label="Chave para fluxos (opcional)" hint='Ex.: "reserva" — use serviceKey: reserva no YAML'><Input value={f.key} onChange={(e) => setF({ ...f, key: e.target.value.toLowerCase() })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Ativo</label>
        <ErrorText error={m.error} />
        <Button onClick={() => m.mutate()} disabled={!f.name || m.isPending}>Salvar</Button>
      </div>
    </Modal>
  );
}

function ResourceModal({ value, services, label, onClose }: { value: Partial<Resource>; services: Service[]; label: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { has } = usePlan();
  const canImages = has('images');
  const [f, setF] = useState({ image: value.image ?? null, name: value.name ?? '', capacity: value.capacity ?? '', googleCalendarId: value.googleCalendarId ?? '', active: value.active ?? true, kind: value.kind ?? 'professional' });
  const [serviceIds, setServiceIds] = useState<string[]>(value.serviceIds ?? []);
  const [avail, setAvail] = useState<Availability[]>(value.availability ?? []);
  const m = useMutation({
    mutationFn: () => {
      const body = { image: f.image, name: f.name, kind: f.kind, capacity: f.capacity === '' ? null : Number(f.capacity), googleCalendarId: f.googleCalendarId || null, active: f.active, serviceIds, availability: avail };
      return value.id ? api(`/resources/${value.id}`, { method: 'PATCH', body }) : api('/resources', { body });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['resources'] }); onClose(); },
  });
  const upd = (i: number, k: keyof Availability, v: string | number) => setAvail(avail.map((a, j) => (j === i ? { ...a, [k]: v } : a)));

  return (
    <Modal open onClose={onClose} title={value.id ? `Editar ${label.toLowerCase()}` : `Novo(a) ${label.toLowerCase()}`} wide>
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Nome"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Tipo">
            <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              <option value="professional">Profissional</option><option value="table">Mesa / área</option><option value="room">Sala</option><option value="other">Outro</option>
            </Select>
          </Field>
          <Field label="Capacidade (pessoas)"><Input type="number" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} placeholder="opcional" /></Field>
        </div>
        {canImages || f.image ? (
          <ImagePicker label="Foto (opcional)" hint="Ex.: foto do barbeiro ou da mesa. Aparece quando o cliente escolhe com quem quer ser atendido." value={f.image} onChange={(image) => setF({ ...f, image: image ?? null })} />
        ) : (
          <LockedFeature feature="images" compact />
        )}
        {has('googleCalendar') && (
          <Field label="ID da agenda no Google (opcional)" hint="Eventos desta agenda bloqueiam horários e os agendamentos são criados nela. Vazio = agenda padrão da empresa.">
            <Input value={f.googleCalendarId} onChange={(e) => setF({ ...f, googleCalendarId: e.target.value })} placeholder="primary ou xxxx@group.calendar.google.com" />
          </Field>
        )}
        <div>
          <div className="mb-1 text-sm font-medium text-zinc-700">Serviços que atende <span className="font-normal text-zinc-500">(nenhum marcado = todos)</span></div>
          <div className="flex flex-wrap gap-2">
            {services.map((s) => (
              <label key={s.id} className="flex items-center gap-1.5 rounded-md border border-zinc-200 px-2 py-1 text-sm">
                <input type="checkbox" checked={serviceIds.includes(s.id)} onChange={(e) => setServiceIds(e.target.checked ? [...serviceIds, s.id] : serviceIds.filter((x) => x !== s.id))} />
                {s.name}
              </label>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-zinc-700">Expediente</span>
            <Button size="sm" variant="secondary" onClick={() => setAvail([...avail, { weekday: 1, start: '09:00', end: '18:00' }])}>+ faixa</Button>
          </div>
          <div className="space-y-2">
            {avail.map((a, i) => (
              <div key={i} className="flex items-center gap-2">
                <Select value={a.weekday} onChange={(e) => upd(i, 'weekday', Number(e.target.value))} className="w-36">
                  {WEEKDAYS.map((w, n) => <option key={n} value={n}>{w}</option>)}
                </Select>
                <Input type="time" value={a.start} onChange={(e) => upd(i, 'start', e.target.value)} className="w-32" />
                <span className="text-zinc-400">até</span>
                <Input type="time" value={a.end} onChange={(e) => upd(i, 'end', e.target.value)} className="w-32" />
                <Button size="sm" variant="ghost" onClick={() => setAvail(avail.filter((_, j) => j !== i))} aria-label="Remover faixa"><Icon name="close" /></Button>
              </div>
            ))}
            <p className="text-xs text-zinc-500">Dica: para horário de almoço, crie duas faixas no mesmo dia (09:00–12:00 e 13:00–18:00).</p>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Ativo</label>
        <ErrorText error={m.error} />
        <Button onClick={() => m.mutate()} disabled={!f.name || m.isPending}>Salvar</Button>
      </div>
    </Modal>
  );
}
