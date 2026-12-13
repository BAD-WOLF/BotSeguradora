import { DurationPicker } from '../components/DurationPicker';
import { durationLabel, durationOk, type DurationValue } from '../lib/duration';
import { HoursEditor } from '../components/HoursEditor';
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
        <Card title="Serviços" actions={<Button size="sm" onClick={() => setSvc({ durationMode: 'fixed', durationMin: 30, durationMaxMin: null, bufferMin: 0, active: true })}>+ Serviço</Button>}>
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
                    <td>{durationLabel(s) || <span className="text-zinc-500">sem duração</span>}</td>
                    <td>{brl(s.priceCents)}</td>
                    <td className="text-right"><Button size="sm" variant="ghost" onClick={() => setSvc(s)}>Editar</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title={`Quem atende (${label})`} actions={<Button size="sm" onClick={() => setRes({ active: true, kind: 'professional', serviceIds: [] })}>+ {label}</Button>}>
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
  const [dur, setDur] = useState<DurationValue>({ durationMode: value.durationMode ?? 'fixed', durationMin: value.durationMin ?? 30, durationMaxMin: value.durationMaxMin ?? null });
  const [f, setF] = useState({ image: value.image ?? null, name: value.name ?? '', key: value.key ?? '', bufferMin: value.bufferMin ?? 0, price: value.priceCents != null ? (value.priceCents / 100).toFixed(2) : '', active: value.active ?? true, description: value.description ?? '' });
  const m = useMutation({
    mutationFn: () => {
      const body = { image: f.image, name: f.name, key: f.key || null, ...dur, bufferMin: Number(f.bufferMin), priceCents: f.price ? Math.round(Number(f.price.replace(',', '.')) * 100) : null, active: f.active, description: f.description || null };
      return value.id ? api(`/services/${value.id}`, { method: 'PATCH', body }) : api('/services', { body });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['services'] }); onClose(); },
  });
  return (
    <Modal open onClose={onClose} title={value.id ? 'Editar serviço' : 'Novo serviço'}>
      <div className="space-y-4">
        <Field label="Nome do serviço"><Input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ex.: Corte" /></Field>
        {canImages || f.image ? (
          <ImagePicker label="Foto do serviço (opcional)" hint="Aparece para o cliente quando o robô mostra a lista de serviços." value={f.image} onChange={(image) => setF({ ...f, image: image ?? null })} />
        ) : (
          <LockedFeature feature="images" compact />
        )}
        <DurationPicker value={dur} onChange={setDur} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Preço (R$)" hint="Vazio: o robô não mostra valor."><Input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="40,00" /></Field>
          <Field label="Tempo livre depois (minutos)" hint="Para arrumar antes do próximo cliente. 0 se não precisar."><Input type="number" min={0} inputMode="numeric" value={f.bufferMin} onChange={(e) => setF({ ...f, bufferMin: Number(e.target.value) })} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Disponível para agendar</label>
        <details className="rounded-lg border border-zinc-200 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-zinc-700">Opções avançadas (para quem integra outro sistema)</summary>
          <div className="mt-3">
            <Field label="Código do serviço (opcional)" hint="Um nome curto, sem espaços, usado por robôs escritos em código e pela API. Ex.: corte"><Input value={f.key} onChange={(e) => setF({ ...f, key: e.target.value.toLowerCase() })} /></Field>
          </div>
        </details>
        <ErrorText error={m.error} />
        <Button onClick={() => m.mutate()} disabled={!f.name || !durationOk(dur) || m.isPending}>Salvar</Button>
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
  const { tenant } = useAuth();
  // quem é novo começa no horário de funcionamento da empresa (ou em segunda a sábado, se ela ainda não tiver um)
  const [avail, setAvail] = useState<Availability[]>(
    value.availability ?? (tenant?.settings.openingHours?.length ? tenant.settings.openingHours : [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '09:00', end: '18:00' }))),
  );
  const m = useMutation({
    mutationFn: () => {
      const body = { image: f.image, name: f.name, kind: f.kind, capacity: f.capacity === '' ? null : Number(f.capacity), googleCalendarId: f.googleCalendarId || null, active: f.active, serviceIds, availability: avail };
      return value.id ? api(`/resources/${value.id}`, { method: 'PATCH', body }) : api('/resources', { body });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['resources'] }); onClose(); },
  });

  return (
    <Modal open onClose={onClose} title={value.id ? `Editar ${label.toLowerCase()}` : `Adicionar ${label.toLowerCase()}`} wide>
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome"><Input autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={f.kind === 'table' ? 'Ex.: Mesa 4' : 'Ex.: João'} /></Field>
          {f.kind === 'table' && (
            <Field label="Lugares (pessoas)" hint="O robô só oferece esta mesa para grupos que cabem nela."><Input type="number" min={1} inputMode="numeric" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></Field>
          )}
        </div>
        {canImages || f.image ? (
          <ImagePicker label="Foto (opcional)" hint="Ex.: foto do barbeiro ou da mesa. Aparece quando o cliente escolhe com quem quer ser atendido." value={f.image} onChange={(image) => setF({ ...f, image: image ?? null })} />
        ) : (
          <LockedFeature feature="images" compact />
        )}
        <details className="rounded-lg border border-zinc-200 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-zinc-700">Opções avançadas</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="É uma pessoa, mesa ou sala?">
              <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
                <option value="professional">Pessoa</option><option value="table">Mesa ou área</option><option value="room">Sala</option><option value="other">Outro</option>
              </Select>
            </Field>
            {f.kind !== 'table' && (
              <Field label="Atende quantos clientes ao mesmo tempo?" hint="Vazio: um de cada vez."><Input type="number" min={1} inputMode="numeric" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></Field>
            )}
            {has('googleCalendar') && (
              <div className="sm:col-span-2">
                <Field label="Agenda do Google própria (opcional)" hint="Se esta pessoa tem uma agenda separada no Google, cole aqui o ID dela (Google Agenda > Configurações da agenda > Integrar agenda). Compromissos dela bloqueiam horários. Vazio: usa a agenda da empresa.">
                  <Input value={f.googleCalendarId} onChange={(e) => setF({ ...f, googleCalendarId: e.target.value })} placeholder="xxxx@group.calendar.google.com" />
                </Field>
              </div>
            )}
          </div>
        </details>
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
          <p className="mb-1 text-sm font-medium text-zinc-700">Dias e horários de trabalho</p>
          <p className="mb-2 text-sm text-zinc-600">O robô só oferece horários dentro deles.</p>
          <HoursEditor value={avail} onChange={setAvail} />
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-brand-600" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Recebe agendamentos</label>
        <ErrorText error={m.error} />
        <Button onClick={() => m.mutate()} disabled={!f.name || m.isPending}>Salvar</Button>
      </div>
    </Modal>
  );
}
