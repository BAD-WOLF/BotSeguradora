import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Modal, PageHeader, Select } from '../components/ui';
import { api } from '../lib/api';
import { Icon } from '../components/icons';
import { useRealtime } from '../lib/socket';
import type { FlowSummary, Instance, WaStatus } from '../lib/types';

const labels: Record<WaStatus, [string, 'green' | 'yellow' | 'red' | 'gray' | 'blue']> = {
  connected: ['Conectado', 'green'],
  connecting: ['Conectando…', 'blue'],
  qr: ['Aguardando leitura', 'yellow'],
  disconnected: ['Ainda não conectado', 'gray'],
  logged_out: ['Desconectado pelo celular', 'red'],
  replaced: ['Aberto em outro lugar', 'red'],
};
export const statusBadge = (s: WaStatus) => <Badge color={labels[s][1]}>{labels[s][0]}</Badge>;

export default function ConnectionsPage() {
  const qc = useQueryClient();
  const instances = useQuery({ queryKey: ['instances'], queryFn: () => api<Instance[]>('/instances') });
  const flows = useQuery({ queryKey: ['flows'], queryFn: () => api<FlowSummary[]>('/flows') });
  const [creating, setCreating] = useState(false);
  const [pairing, setPairing] = useState<Instance | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['instances'] });

  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      action === 'delete' ? api(`/instances/${id}`, { method: 'DELETE' }) : api(`/instances/${id}/${action}`, { method: 'POST', body: {} }),
    onSuccess: refresh,
  });
  const setFlow = useMutation({ mutationFn: ({ id, flowId }: { id: string; flowId: string | null }) => api(`/instances/${id}`, { method: 'PATCH', body: { flowId } }), onSuccess: refresh });

  return (
    <>
      <PageHeader title="WhatsApp" subtitle="Conecte um ou mais números. Cada número pode usar um fluxo diferente." actions={<Button onClick={() => setCreating(true)}>+ Nova conexão</Button>} />
      <ErrorText error={act.error ?? setFlow.error} />
      {instances.data?.length === 0 && <Empty>Nenhum número conectado ainda. Clique em <b>Nova conexão</b>.</Empty>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {instances.data?.map((i) => (
          <Card key={i.id} title={i.name} actions={statusBadge(i.status)}>
            <div className="space-y-4 text-sm">
              <div className="text-zinc-600">{i.phone ? <>Número: <b>+{i.phone}</b></> : 'Toque em Conectar e leia o código com o WhatsApp do celular'}</div>
              <Field label="Robô que vai responder">
                <Select value={i.flowId ?? ''} onChange={(e) => setFlow.mutate({ id: i.id, flowId: e.target.value || null })}>
                  <option value="">— Sem robô (só recebo as mensagens) —</option>
                  {flows.data?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </Select>
              </Field>
              <div className="flex flex-wrap gap-2">
                {i.status !== 'connected' && <Button size="sm" onClick={() => setPairing(i)}>Conectar</Button>}
                {i.status === 'connected' && <Button size="sm" variant="secondary" onClick={() => act.mutate({ id: i.id, action: 'disconnect' })}>Pausar</Button>}
                {i.phone && <Button size="sm" variant="secondary" onClick={() => confirm('Desparear este número? Será preciso ler o QR Code de novo.') && act.mutate({ id: i.id, action: 'logout' })}>Desparear</Button>}
                <Button size="sm" variant="ghost" onClick={() => confirm('Excluir esta conexão?') && act.mutate({ id: i.id, action: 'delete' })}>Excluir</Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
      <CreateModal open={creating} onClose={() => setCreating(false)} flows={flows.data ?? []} onCreated={(i) => { void refresh(); setCreating(false); setPairing(i); }} />
      {pairing && <PairModal instance={pairing} onClose={() => { setPairing(null); void refresh(); }} />}
      <div className="mt-8 max-w-3xl rounded-xl border border-zinc-200 bg-surface p-4 text-sm text-zinc-700">
        <p className="font-medium text-zinc-900">Para o WhatsApp não bloquear o seu número</p>
        <p className="mt-1">
          A conexão funciona como o WhatsApp Web no computador. Responda quem fala com você e não mande mensagens em massa para quem não pediu:
          é isso que faz o WhatsApp bloquear números.
        </p>
      </div>
    </>
  );
}

function CreateModal({ open, onClose, flows, onCreated }: { open: boolean; onClose: () => void; flows: FlowSummary[]; onCreated: (i: Instance) => void }) {
  const [name, setName] = useState('WhatsApp principal');
  const [flowId, setFlowId] = useState('');
  const m = useMutation({ mutationFn: () => api<Instance>('/instances', { body: { name, flowId: flowId || null } }), onSuccess: onCreated });
  return (
    <Modal open={open} onClose={onClose} title="Nova conexão">
      <div className="space-y-4">
        <Field label="Nome"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Fluxo">
          <Select value={flowId} onChange={(e) => setFlowId(e.target.value)}>
            <option value="">— nenhum —</option>
            {flows.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </Select>
        </Field>
        <ErrorText error={m.error} />
        <Button onClick={() => m.mutate()} disabled={m.isPending}>Criar e conectar</Button>
      </div>
    </Modal>
  );
}

function PairModal({ instance, onClose }: { instance: Instance; onClose: () => void }) {
  const [mode, setMode] = useState<'qr' | 'code'>('qr');
  const [phone, setPhone] = useState('');
  const [qr, setQr] = useState<{ qr: string; attempt: number; max: number } | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [status, setStatus] = useState<WaStatus>(instance.status);
  const [started, setStarted] = useState(false);

  useRealtime<{ instanceId: string; qr: string; attempt: number; max: number }>('wa:qr', (p) => p.instanceId === instance.id && setQr(p));
  useRealtime<{ instanceId: string; code: string }>('wa:pairing_code', (p) => p.instanceId === instance.id && setCode(p.code));
  useRealtime<{ instanceId: string; status: WaStatus }>('wa:status', (p) => {
    if (p.instanceId !== instance.id) return;
    setStatus(p.status);
    if (p.status === 'connected') setTimeout(onClose, 1500);
  });

  const start = useMutation({
    mutationFn: () => api(`/instances/${instance.id}/connect`, { body: mode === 'code' ? { pairingPhone: phone.replace(/\D/g, '') } : {} }),
    onSuccess: () => setStarted(true),
  });

  return (
    <Modal open onClose={onClose} title={`Conectar “${instance.name}”`}>
      {status === 'connected' ? (
        <div className="flex flex-col items-center gap-2 py-8 text-lg font-medium text-emerald-700"><Icon name="checkCircle" className="h-10 w-10" /> Conectado!</div>
      ) : !started ? (
        <div className="space-y-4">
          <div className="flex gap-2">
            <Button variant={mode === 'qr' ? 'primary' : 'secondary'} size="sm" onClick={() => setMode('qr')}>QR Code</Button>
            <Button variant={mode === 'code' ? 'primary' : 'secondary'} size="sm" onClick={() => setMode('code')}>Código no celular</Button>
          </div>
          {mode === 'code' && <Field label="Número com DDI e DDD" hint="Ex.: 5511999998888"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>}
          <ErrorText error={start.error} />
          <Button onClick={() => start.mutate()} disabled={start.isPending || (mode === 'code' && phone.replace(/\D/g, '').length < 12)}>Gerar {mode === 'qr' ? 'QR Code' : 'código'}</Button>
        </div>
      ) : (
        <div className="space-y-4 text-center">
          {mode === 'qr' ? (
            qr ? (
              <>
                <img src={qr.qr} alt="QR Code" className="mx-auto h-64 w-64 rounded-lg border" />
                <p className="text-xs text-zinc-500">Tentativa {qr.attempt} de {qr.max}. O código renova sozinho.</p>
              </>
            ) : (
              <div className="py-16 text-zinc-400">Gerando QR Code…</div>
            )
          ) : code ? (
            <div className="py-6 font-mono text-4xl font-bold tracking-[0.3em]">{code}</div>
          ) : (
            <div className="py-16 text-zinc-400">Gerando código…</div>
          )}
          <ol className="mx-auto max-w-xs list-decimal space-y-1 pl-5 text-left text-sm text-zinc-600">
            <li>Abra o WhatsApp no celular</li>
            <li>Toque em <b>Configurações → Dispositivos conectados</b></li>
            <li>{mode === 'qr' ? <>Toque em <b>Conectar dispositivo</b> e aponte para o QR Code</> : <>Toque em <b>Conectar com número de telefone</b> e digite o código</>}</li>
          </ol>
          <div>{statusBadge(status)}</div>
          {status === 'disconnected' && <Button variant="secondary" onClick={() => { setQr(null); start.mutate(); }}>Gerar novamente</Button>}
        </div>
      )}
    </Modal>
  );
}
