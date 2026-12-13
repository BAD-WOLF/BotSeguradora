import { hasSampleText, replaceSampleText } from '../lib/builder';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import CodeMirror from '@uiw/react-codemirror';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { FlowBuilder } from '../components/builder/FlowBuilder';
import { Icon, type IconName } from '../components/icons';
import { Badge, Button, Card, cx, ErrorText, Modal, PageHeader, Select } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { BuilderFlow } from '../lib/builder';
import { useTheme } from '../lib/theme';
import type { Instance } from '../lib/types';

interface FlowRow { id: string; name: string; format: 'yaml' | 'json' | 'builder'; version: number; updatedAt: string; source?: string }
interface Template { file: string; name: string; segment: string | null; kind: 'builder' | 'yaml' | 'json' | 'legacy'; source: string }

const SEGMENTS: [string, IconName, string][] = [
  ['barbearia', 'scissors', 'Barbearia'],
  ['salao', 'beauty', 'Salão de beleza'],
  ['restaurante', 'restaurant', 'Restaurante'],
  ['clinica', 'health', 'Clínica / consultório'],
  ['seguradora', 'insurance', 'Corretora de seguros'],
  ['outro', 'store', 'Outro tipo de negócio'],
];

export default function FlowsPage() {
  const qc = useQueryClient();
  const { tenant } = useAuth();
  const flows = useQuery({ queryKey: ['flows'], queryFn: () => api<FlowRow[]>('/flows') });
  const instances = useQuery({ queryKey: ['instances'], queryFn: () => api<Instance[]>('/instances') });
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<BuilderFlow | null>(null);
  const [dirty, setDirty] = useState(false);
  const [creating, setCreating] = useState(false);
  const [advanced, setAdvanced] = useState(false);

  // robô em uso no WhatsApp tem prioridade na abertura
  useEffect(() => {
    if (selected || !flows.data?.length) return;
    const inUse = instances.data?.find((i) => i.flowId)?.flowId;
    setSelected(flows.data.find((f) => f.id === inUse)?.id ?? flows.data[0]!.id);
  }, [flows.data, instances.data, selected]);

  const flow = useQuery({ enabled: !!selected, queryKey: ['flow', selected], queryFn: () => api<FlowRow & { source: string }>(`/flows/${selected}`) });
  useEffect(() => {
    if (!flow.data) return;
    setDirty(false);
    if (flow.data.format === 'builder') {
      try {
        setDraft(JSON.parse(flow.data.source) as BuilderFlow);
        return;
      } catch {
        /* cai no avançado */
      }
    }
    setDraft(null);
  }, [flow.data]);

  // avisa antes de sair com alterações não salvas
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const save = useMutation({
    mutationFn: () => api<FlowRow>(`/flows/${selected}`, { method: 'PUT', body: { name: draft!.name, source: JSON.stringify(draft, null, 2), format: 'builder' } }),
    onSuccess: () => {
      setDirty(false);
      void qc.invalidateQueries({ queryKey: ['flows'] });
    },
  });
  const link = useMutation({
    mutationFn: (instanceId: string) => api(`/instances/${instanceId}`, { method: 'PATCH', body: { flowId: selected } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['instances'] }),
  });

  const usedBy = instances.data?.filter((i) => i.flowId === selected) ?? [];
  const current = flows.data?.find((f) => f.id === selected);
  const resourceLabel = tenant?.settings.resourceLabel ?? 'Profissional';

  if (flows.isSuccess && flows.data.length === 0) {
    return (
      <>
        <PageHeader title="Robô de atendimento" subtitle="Vamos montar o menu que seus clientes recebem no WhatsApp. Leva 2 minutos e não precisa programar." />
        <SegmentChooser
          defaultSegment={tenant?.settings.segment}
          onCreated={(id) => {
            void qc.invalidateQueries({ queryKey: ['flows'] });
            setSelected(id);
          }}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Robô de atendimento"
        subtitle="Monte o menu que seus clientes recebem no WhatsApp. Ao lado, veja exatamente como fica e teste antes de salvar."
        actions={
          draft && (
            <div className="flex items-center gap-3">
              <span className={cx('text-sm', dirty ? 'text-amber-700' : 'text-zinc-500')}>{save.isPending ? 'Salvando…' : dirty ? 'Alterações não salvas' : 'Tudo salvo'}</span>
              <Button onClick={() => save.mutate()} disabled={!dirty || save.isPending}>
                <Icon name="check" /> Salvar
              </Button>
            </div>
          )
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        {(flows.data?.length ?? 0) > 1 && (
          <Select
            value={selected ?? ''}
            onChange={(e) => {
              if (dirty && !confirm('Descartar as alterações não salvas?')) return;
              setSelected(e.target.value);
            }}
            className="w-64"
          >
            {flows.data?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </Select>
        )}
        {usedBy.length > 0 ? (
          <Badge color="green"><Icon name="check" className="mr-1 h-3 w-3" />Respondendo em: {usedBy.map((i) => i.name).join(', ')}</Badge>
        ) : (
          instances.data &&
          instances.data.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-800">
              Este robô ainda não está ligado a nenhum WhatsApp.
              <button className="font-medium underline" onClick={() => link.mutate(instances.data![0]!.id)}>Ligar ao “{instances.data[0]!.name}”</button>
            </div>
          )
        )}
        <button onClick={() => setCreating(true)} className="ml-auto text-sm text-brand-700 hover:underline">+ Começar outro robô a partir de um modelo</button>
      </div>

      <ErrorText error={save.error} />

      {draft && hasSampleText(draft) && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-amber-500 bg-amber-50 p-4 text-amber-900">
          <p className="text-sm">
            <b>Este robô ainda tem texto de exemplo</b> (como um endereço inventado). Se o WhatsApp for conectado assim, seus clientes recebem esse texto.
          </p>
          <Button
            onClick={() => {
              setDraft(replaceSampleText(draft));
              setDirty(true);
            }}
          >
            Trocar pelos dados reais
          </Button>
        </div>
      )}

      {draft ? (
        <FlowBuilder
          flow={draft}
          onChange={(f) => {
            setDraft(f);
            setDirty(true);
          }}
          segment={draft.segment ?? tenant?.settings.segment}
          resourceLabel={resourceLabel}
          business={tenant?.name ?? 'Sua empresa'}
        />
      ) : (
        current && (
          <Card>
            <div className="flex flex-wrap items-center gap-4">
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-zinc-100 text-zinc-600"><Icon name="code" className="h-6 w-6" /></span>
              <div className="flex-1">
                <div className="font-medium">Este robô foi feito no modo avançado (YAML/JSON)</div>
                <p className="text-sm text-zinc-500">Ele funciona normalmente, mas só pode ser editado em código. Para editar de forma visual, comece um robô a partir de um modelo.</p>
              </div>
              <Button variant="secondary" onClick={() => setAdvanced(true)}>Abrir código</Button>
              <Button onClick={() => setCreating(true)}>Criar robô visual</Button>
            </div>
          </Card>
        )
      )}

      {current && (
        <details className="mt-8 rounded-xl border border-zinc-200 bg-surface" open={advanced} onToggle={(e) => setAdvanced((e.target as HTMLDetailsElement).open)}>
          <summary className="flex cursor-pointer items-center gap-2 px-5 py-3 text-sm text-zinc-600">
            <Icon name="code" /> Modo avançado, para desenvolvedores (YAML/JSON)
          </summary>
          {advanced && (
            <AdvancedEditor
              flowId={current.id}
              name={current.name}
              initial={draft ? JSON.stringify(draft, null, 2) : (flow.data?.source ?? '')}
              onSaved={() => {
                void qc.invalidateQueries({ queryKey: ['flow', current.id] });
                void qc.invalidateQueries({ queryKey: ['flows'] });
              }}
            />
          )}
        </details>
      )}

      <Modal open={creating} onClose={() => setCreating(false)} title="Começar um robô a partir de um modelo" wide>
        <SegmentChooser
          defaultSegment={tenant?.settings.segment}
          onCreated={(id) => {
            setCreating(false);
            void qc.invalidateQueries({ queryKey: ['flows'] });
            setSelected(id);
          }}
        />
      </Modal>
    </>
  );
}

function SegmentChooser({ defaultSegment, onCreated }: { defaultSegment?: string; onCreated: (id: string) => void }) {
  const templates = useQuery({ queryKey: ['flow-templates'], queryFn: () => api<Template[]>('/flows/templates') });
  const [seg, setSeg] = useState(defaultSegment ?? '');
  const create = useMutation({
    mutationFn: () => {
      const t = templates.data?.find((x) => x.kind === 'builder' && x.segment === seg) ?? templates.data?.find((x) => x.kind === 'builder' && x.segment === 'outro');
      if (!t) throw new Error('Modelos não encontrados no servidor');
      return api<{ id: string }>('/flows', { body: { name: t.name, source: t.source, format: 'builder' } });
    },
    onSuccess: (f) => onCreated(f.id),
  });
  return (
    <div className="space-y-5">
      <div>
        <div className="mb-3 font-medium">Qual é o seu tipo de negócio?</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SEGMENTS.map(([k, icon, label]) => (
            <button key={k} onClick={() => setSeg(k)} className={cx('flex items-center gap-3 rounded-xl border-2 p-4 text-left transition', seg === k ? 'border-brand-600 bg-brand-50' : 'border-zinc-200 hover:border-zinc-300')}>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon name={icon} className="h-5 w-5" /></span>
              <span className="font-medium">{label}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 text-sm text-zinc-500">Vamos criar um robô pronto com as opções mais comuns do seu ramo. Depois você muda o que quiser.</p>
      </div>
      <ErrorText error={create.error} />
      <Button onClick={() => create.mutate()} disabled={!seg || create.isPending}>Criar meu robô</Button>
    </div>
  );
}

function AdvancedEditor({ flowId, name, initial, onSaved }: { flowId: string; name: string; initial: string; onSaved: () => void }) {
  const { dark } = useTheme();
  const [source, setSource] = useState(initial);
  const [result, setResult] = useState<{ ok: boolean; errors: { path: string; message: string }[] } | null>(null);
  const isJson = source.trimStart().startsWith('{');
  const validate = useMutation({ mutationFn: () => api<{ ok: boolean; errors: { path: string; message: string }[] }>('/flows/validate', { body: { source } }), onSuccess: setResult });
  const save = useMutation({ mutationFn: () => api(`/flows/${flowId}`, { method: 'PUT', body: { name, source } }), onSuccess: () => { setResult({ ok: true, errors: [] }); onSaved(); } });
  return (
    <div className="border-t border-zinc-100">
      <p className="px-5 pt-3 text-xs text-zinc-500">
        Mesmo formato aceito pela API (<code>/api/docs</code>). Robôs visuais aparecem aqui como JSON <code>menu-tree</code>; YAML/JSON de nós também é aceito. Referência na página <a className="underline" href="https://github.com/BAD-WOLF/BotSeguradora/wiki/Fluxos" target="_blank" rel="noreferrer">Fluxos da wiki</a>.
      </p>
      <div className="m-5 overflow-hidden rounded-lg border border-zinc-200">
        <CodeMirror value={source} height="460px" theme={dark ? 'dark' : 'light'} extensions={[isJson ? json() : yaml()]} onChange={setSource} />
      </div>
      <div className="flex flex-wrap items-center gap-2 px-5 pb-5">
        <Button size="sm" variant="secondary" onClick={() => validate.mutate()}>Validar</Button>
        <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>Salvar código</Button>
        {result?.ok && <span className="flex items-center gap-1 text-sm text-emerald-700"><Icon name="check" className="h-4 w-4" /> Válido</span>}
      </div>
      <div className="px-5 pb-5">
        <ErrorText error={save.error ?? (result && !result.ok ? { message: 'Erros no fluxo', details: result.errors } : null)} />
      </div>
    </div>
  );
}
