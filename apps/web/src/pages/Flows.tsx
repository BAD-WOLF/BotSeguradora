import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import CodeMirror from '@uiw/react-codemirror';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Card, cx, Empty, ErrorText, Input, Modal, PageHeader } from '../components/ui';
import { api } from '../lib/api';
import type { Flow, FlowSummary } from '../lib/types';

interface Template { file: string; name: string; segment: string | null; legacy: boolean; source: string }
const BLANK = `version: 1
name: Meu fluxo
variables:
  empresa: Minha Empresa
start: inicio
nodes:
  inicio:
    type: menu
    text: "Olá! Bem-vindo(a) à *{{empresa}}*. Como posso ajudar?"
    options:
      - { label: "Agendar", next: servico }
      - { label: "Falar com atendente", next: humano }
  servico:
    type: list
    text: "Escolha o serviço:"
    source: services
    var: servico
    next: dia
  dia:
    type: list
    text: "Escolha o dia:"
    source: dates
    params: { serviceId: "{{vars.servico.id}}", days: 7 }
    var: dia
    next: hora
  hora:
    type: list
    text: "Horários em {{vars.dia.label}}:"
    source: slots
    params: { serviceId: "{{vars.servico.id}}", date: "{{vars.dia.id}}" }
    var: hora
    next: agendar
  agendar:
    type: action
    action: appointment.create
    params: { serviceId: "{{vars.servico.id}}", resourceId: "{{vars.hora.meta.resourceId}}", start: "{{vars.hora.id}}" }
    successText: "Agendado para {{vars.dia.label}} às {{vars.hora.label}}! ✅"
    onError: hora
  humano:
    type: handoff
`;

export default function FlowsPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['flows'], queryFn: () => api<FlowSummary[]>('/flows') });
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [source, setSource] = useState('');
  const [dirty, setDirty] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [validation, setValidation] = useState<{ ok: boolean; errors: { path: string; message: string }[]; convertedFromLegacy: boolean } | null>(null);

  useEffect(() => {
    if (!currentId && list.data?.[0]) setCurrentId(list.data[0].id);
  }, [list.data, currentId]);
  const flow = useQuery({ enabled: !!currentId && currentId !== 'new', queryKey: ['flow', currentId], queryFn: () => api<Flow>(`/flows/${currentId}`) });
  useEffect(() => {
    if (flow.data) {
      setName(flow.data.name);
      setSource(flow.data.source);
      setDirty(false);
      setValidation(null);
    }
  }, [flow.data]);

  const isJson = source.trimStart().startsWith('{');
  const validate = useMutation({ mutationFn: () => api<typeof validation>('/flows/validate', { body: { source } }), onSuccess: setValidation });
  const save = useMutation({
    mutationFn: () => (currentId && currentId !== 'new' ? api<Flow>(`/flows/${currentId}`, { method: 'PUT', body: { name, source } }) : api<Flow>('/flows', { body: { name, source } })),
    onSuccess: (f) => {
      setDirty(false);
      setValidation({ ok: true, errors: [], convertedFromLegacy: false });
      void qc.invalidateQueries({ queryKey: ['flows'] });
      void qc.invalidateQueries({ queryKey: ['flow', f.id] });
      setCurrentId(f.id);
    },
  });
  const del = useMutation({ mutationFn: () => api(`/flows/${currentId}`, { method: 'DELETE' }), onSuccess: () => { setCurrentId(null); void qc.invalidateQueries({ queryKey: ['flows'] }); } });

  const startNew = (src: string, n: string) => {
    setCurrentId('new');
    setName(n);
    setSource(src);
    setDirty(true);
    setValidation(null);
  };

  return (
    <>
      <PageHeader
        title="Fluxos"
        subtitle="O mesmo motor atende qualquer negócio: o comportamento do bot é definido em YAML ou JSON."
        actions={<><Button variant="secondary" onClick={() => setShowTemplates(true)}>Modelos prontos</Button><Button onClick={() => startNew(BLANK, 'Novo fluxo')}>+ Novo fluxo</Button></>}
      />
      <div className="grid gap-4 xl:grid-cols-[220px_1fr_360px]">
        <Card title="Seus fluxos">
          {list.data?.length === 0 && currentId !== 'new' ? <Empty>Nenhum fluxo.</Empty> : (
            <ul className="-mx-2 space-y-0.5">
              {currentId === 'new' && <li className="rounded-md bg-brand-50 px-2 py-1.5 text-sm font-medium text-brand-700">{name} (não salvo)</li>}
              {list.data?.map((f) => (
                <li key={f.id}>
                  <button onClick={() => setCurrentId(f.id)} className={cx('w-full rounded-md px-2 py-1.5 text-left text-sm', currentId === f.id ? 'bg-brand-50 font-medium text-brand-700' : 'hover:bg-zinc-100')}>
                    {f.name}<span className="ml-1 text-xs text-zinc-400">v{f.version}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {currentId ? (
          <div className="flex min-w-0 flex-col rounded-xl border border-zinc-200 bg-white">
            <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 p-3">
              <Input value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} className="max-w-xs" />
              <Badge>{isJson ? 'JSON' : 'YAML'}</Badge>
              {dirty && <Badge color="yellow">alterações não salvas</Badge>}
              <div className="ml-auto flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => validate.mutate()}>Validar</Button>
                <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>Salvar</Button>
                {currentId !== 'new' && <Button size="sm" variant="ghost" onClick={() => confirm('Excluir este fluxo?') && del.mutate()}>Excluir</Button>}
              </div>
            </div>
            <div className="h-[560px] overflow-hidden">
              <CodeMirror value={source} height="560px" extensions={[isJson ? json() : yaml()]} onChange={(v) => { setSource(v); setDirty(true); }} basicSetup={{ foldGutter: true, highlightActiveLine: true }} />
            </div>
            <div className="space-y-2 border-t border-zinc-100 p-3">
              <ErrorText error={save.error} />
              {validation && (validation.ok ? (
                <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">✓ Fluxo válido{validation.convertedFromLegacy && ' (formato antigo em árvore convertido automaticamente)'}</div>
              ) : <ErrorText error={{ message: 'Erros no fluxo', details: validation.errors }} />)}
            </div>
          </div>
        ) : <Empty>Crie um fluxo ou importe um modelo.</Empty>}

        {currentId && currentId !== 'new' ? <Simulator flowId={currentId} key={currentId + (flow.data?.version ?? '')} /> : <Card title="Simulador"><p className="text-sm text-zinc-500">Salve o fluxo para testá-lo aqui.</p></Card>}
      </div>

      <Reference />

      <TemplatesModal open={showTemplates} onClose={() => setShowTemplates(false)} onPick={(t) => { startNew(t.source, t.name); setShowTemplates(false); }} />
    </>
  );
}

function Simulator({ flowId }: { flowId: string }) {
  const [session, setSession] = useState<unknown>(null);
  const [log, setLog] = useState<{ who: 'user' | 'bot'; text: string }[]>([]);
  const [text, setText] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const send = useMutation({
    mutationFn: (t: string) => api<{ session: unknown; messages: { text: string }[]; effects: { type: string }[] }>(`/flows/${flowId}/simulate`, { body: { text: t, session } }),
    onSuccess: (r) => {
      setSession(r.session);
      setLog((l) => [...l, ...r.messages.map((m) => ({ who: 'bot' as const, text: m.text })), ...r.effects.filter((e) => !e.type.startsWith('session')).map((e) => ({ who: 'bot' as const, text: `⚙ efeito: ${e.type}` }))]);
    },
  });
  useEffect(() => {
    bottom.current?.scrollIntoView();
  }, [log.length]);
  const submit = (t: string) => {
    if (!t.trim()) return;
    setLog((l) => [...l, { who: 'user', text: t }]);
    setText('');
    send.mutate(t);
  };
  return (
    <Card title="Simulador" actions={<Button size="sm" variant="ghost" onClick={() => { setSession(null); setLog([]); }}>Reiniciar</Button>}>
      <div className="-m-5 flex h-[600px] flex-col">
        <div className="flex-1 space-y-2 overflow-y-auto bg-[#efeae2] p-3">
          {log.length === 0 && <p className="mt-10 text-center text-xs text-zinc-500">Mande “oi” para começar.<br />Ações (agendar, cancelar…) são simuladas.</p>}
          {log.map((m, i) => (
            <div key={i} className={cx('flex', m.who === 'user' ? 'justify-end' : 'justify-start')}>
              <div className={cx('max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-1.5 text-[13px] shadow-sm', m.who === 'user' ? 'bg-[#d9fdd3]' : m.text.startsWith('⚙') ? 'bg-zinc-200 text-zinc-600' : 'bg-white')}>{m.text}</div>
            </div>
          ))}
          <div ref={bottom} />
        </div>
        <ErrorText error={send.error} />
        <form className="flex gap-2 border-t border-zinc-200 p-2" onSubmit={(e) => { e.preventDefault(); submit(text); }}>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Digite como cliente…" />
          <Button size="sm" disabled={send.isPending}>➤</Button>
        </form>
      </div>
    </Card>
  );
}

function TemplatesModal({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (t: Template) => void }) {
  const t = useQuery({ enabled: open, queryKey: ['flow-templates'], queryFn: () => api<Template[]>('/flows/templates') });
  return (
    <Modal open={open} onClose={onClose} title="Modelos prontos">
      <ul className="space-y-2">
        {t.data?.map((x) => (
          <li key={x.file} className="flex items-center justify-between rounded-lg border border-zinc-200 p-3">
            <div>
              <div className="font-medium">{x.name}</div>
              <div className="text-xs text-zinc-500">{x.segment ?? (x.legacy ? 'formato legado (árvore)' : x.file)}</div>
            </div>
            <Button size="sm" onClick={() => onPick(x)}>Usar</Button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function Reference() {
  return (
    <details className="mt-6 rounded-xl border border-zinc-200 bg-white p-5 text-sm">
      <summary className="cursor-pointer font-semibold">Referência rápida dos nós</summary>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div><b>message</b> — envia um texto e segue para <code>next</code>.</div>
        <div><b>menu</b> — opções numeradas; aceita número, texto ou <code>aliases</code>. <code>set</code> grava variáveis.</div>
        <div><b>question</b> — pergunta e valida (<code>text, number, integer, email, phone, cpf, cnpj, date, time, regex, yesno</code>).</div>
        <div><b>list</b> — opções dinâmicas: <code>services, resources, dates, slots, my_appointments</code>.</div>
        <div><b>action</b> — <code>appointment.create / cancel / confirm, contact.update, http.request, notify.team, set</code>.</div>
        <div><b>condition</b> — regras <code>eq, neq, gt, lt, in, exists, empty, matches</code> e <code>else</code>.</div>
        <div><b>handoff</b> — transfere para humano (bot pausa até “menu” ou o atendente devolver).</div>
        <div><b>end</b> — encerra; <code>saveSubmission: true</code> guarda as respostas em “Respostas”.</div>
        <div className="md:col-span-2">Variáveis: <code>{'{{vars.x}}'}</code>, <code>{'{{contact.name}}'}</code>, variáveis globais pelo nome e valor padrão com <code>{'{{contact.name|cliente}}'}</code>. Palavras-chave globais: <i>menu, voltar/0, sair, atendente, parar</i>.</div>
      </div>
    </details>
  );
}
