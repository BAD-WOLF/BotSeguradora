import { Bot } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { WaText } from '../components/WaText';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/icons';
import { Badge, Button, cx, Empty, ErrorText, PageHeader, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { ImagePicker } from '../components/ImagePicker';
import { imageUrl } from '../lib/media';
import { useRealtime } from '../lib/socket';
import type { ChatAppointment, Conversation, ConversationAppointment, Message } from '../lib/types';

const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const dayParam = (iso: string) => new Date(iso).toLocaleDateString('sv-SE');

/** Etiqueta "Agendou" na lista e no topo da conversa. */
function BookedTag({ a, compact }: { a: ConversationAppointment; compact?: boolean }) {
  const past = new Date(a.startsAt).getTime() < Date.now();
  return (
    <span className={cx('inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium', past ? 'bg-zinc-100 text-zinc-600' : 'bg-emerald-50 text-emerald-800')}>
      <Icon name="calendar" className="h-3 w-3 shrink-0" />
      <span className="truncate">{past ? 'Agendou' : 'Agendado'}{compact ? '' : `: ${a.service}`} · {when(a.startsAt)}</span>
      {a.isNew && <span className="ml-0.5 rounded bg-red-600 px-1 text-[9px] font-bold uppercase text-white">novo</span>}
    </span>
  );
}

export default function InboxPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<'' | 'human' | 'bot'>('');
  const [onlyBooked, setOnlyBooked] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const convs = useQuery({ queryKey: ['conversations', filter], queryFn: () => api<Conversation[]>(`/conversations${filter ? `?status=${filter}` : ''}`) });
  useRealtime('message:new', () => void qc.invalidateQueries({ queryKey: ['conversations'] }));
  const current = convs.data?.find((c) => c.id === selected) ?? null;
  const list = onlyBooked ? convs.data?.filter((c) => c.appointment) : convs.data;

  return (
    <>
      <PageHeader title="Conversas" subtitle="Veja o que o robô está conversando com seus clientes e assuma quando alguém pedir uma pessoa." />
      <div className="grid h-[calc(100vh-180px)] min-h-[500px] grid-cols-1 overflow-hidden rounded-xl border border-zinc-200 bg-surface md:grid-cols-[320px_1fr]">
        <div className="flex min-h-0 flex-col border-r border-zinc-100">
          <div className="flex flex-wrap gap-1 border-b border-zinc-100 p-2">
            {[['', 'Todas'], ['human', 'Com atendente'], ['bot', 'Com o robô']].map(([v, l]) => (
              <button key={v} aria-pressed={filter === v} onClick={() => setFilter(v as typeof filter)} className={cx('whitespace-nowrap rounded-md px-2 py-1 text-xs', filter === v ? 'bg-brand-50 text-brand-700' : 'text-zinc-600 hover:bg-zinc-100')}>{l}</button>
            ))}
            <button aria-pressed={onlyBooked} onClick={() => setOnlyBooked(!onlyBooked)} className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-xs', onlyBooked ? 'bg-emerald-50 text-emerald-800' : 'text-zinc-600 hover:bg-zinc-100')}>
              <Icon name="calendar" className="h-3 w-3" /> Agendaram
            </button>
          </div>
          <ul className="flex-1 overflow-y-auto">
            {list?.length === 0 && <li className="p-6 text-center text-sm text-zinc-500">{onlyBooked ? 'Nenhuma conversa com agendamento' : 'Nenhuma conversa'}</li>}
            {list?.map((c) => (
              <li key={c.id}>
                <button onClick={() => setSelected(c.id)} className={cx('flex w-full items-start gap-3 border-b border-zinc-50 px-4 py-3 text-left hover:bg-zinc-50', selected === c.id && 'bg-brand-50')}>
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-zinc-200 text-sm font-medium">{(c.contact.name ?? '?').slice(0, 1).toUpperCase()}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{c.contact.name ?? c.contact.phone ?? 'Contato'}</span>
                      {c.unread > 0 && (
                        <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">
                          <span aria-hidden="true">{c.unread}</span>
                          <span className="sr-only">{c.unread === 1 ? '1 mensagem nova' : `${c.unread} mensagens novas`}</span>
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-500">
                      {c.status === 'human' ? <Badge color="yellow">atendente</Badge> : <Badge color="blue">robô</Badge>}
                      <span className="truncate">{c.instanceName}</span>
                    </div>
                    {c.appointment && <div className="mt-1"><BookedTag a={c.appointment} compact /></div>}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
        {current ? <Chat conv={current} /> : <div className="hidden place-items-center p-8 md:grid"><Empty>Selecione uma conversa</Empty></div>}
      </div>
    </>
  );
}

function Chat({ conv }: { conv: Conversation }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<string | undefined>();
  const bottom = useRef<HTMLDivElement>(null);
  const msgs = useQuery({ queryKey: ['messages', conv.id], queryFn: () => api<Message[]>(`/conversations/${conv.id}/messages?limit=100`) });
  const appts = useQuery({ queryKey: ['conversation-appointments', conv.id], queryFn: () => api<ChatAppointment[]>(`/conversations/${conv.id}/appointments`) });
  // abrir a conversa zera as mensagens novas: atualiza a bolinha da barra lateral
  useEffect(() => {
    if (msgs.isSuccess) {
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      void qc.invalidateQueries({ queryKey: ['conversations'] });
    }
  }, [msgs.isSuccess, msgs.dataUpdatedAt, qc]);
  useRealtime<Message>('message:new', (m) => {
    if (m.conversationId !== conv.id) return;
    qc.setQueryData<Message[]>(['messages', conv.id], (old) => (old?.some((x) => x.id === m.id) ? old : [...(old ?? []), m]));
    // quem está com a conversa aberta já está lendo: não acende a bolinha
    if (m.direction === 'in') void api(`/conversations/${conv.id}/read`, { method: 'POST' }).then(() => qc.invalidateQueries({ queryKey: ['notifications'] }));
  });
  useRealtime('appointment:update', () => void qc.invalidateQueries({ queryKey: ['conversation-appointments', conv.id] }));
  // mensagens e agendamentos na mesma linha do tempo
  const timeline = useMemo(() => {
    const items: ({ kind: 'msg'; at: string; m: Message } | { kind: 'appt'; at: string; a: ChatAppointment })[] = [
      ...(msgs.data ?? []).map((m) => ({ kind: 'msg' as const, at: m.createdAt, m })),
      ...(appts.data ?? []).map((a) => ({ kind: 'appt' as const, at: a.createdAt, a })),
    ];
    return items.sort((x, y) => x.at.localeCompare(y.at));
  }, [msgs.data, appts.data]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' });
  }, [timeline.length]);

  const send = useMutation({ mutationFn: () => api(`/conversations/${conv.id}/reply`, { body: { text, image: photo } }), onSuccess: () => { setText(''); setPhoto(undefined); void qc.invalidateQueries({ queryKey: ['conversations'] }); } });
  const toggle = useMutation({ mutationFn: () => api(`/conversations/${conv.id}/${conv.status === 'human' ? 'release' : 'takeover'}`, { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations'] }) });

  const bubble = (m: Message) => (
          <div className={cx('flex', m.direction === 'out' ? 'justify-end' : 'justify-start')}>
            <div className={cx('max-w-[75%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm shadow-sm', m.direction === 'out' ? (m.fromBot ? 'bg-brand-100 text-brand-900' : 'bg-brand-solid text-white') : 'bg-surface')}>
              {m.image && <img src={imageUrl(m.image)} alt="" className="mb-1 max-h-60 rounded-lg object-cover" />}
              {m.body !== '[imagem]' && <WaText text={m.body} />}
              <div className={cx('mt-1 text-[10px]', m.direction === 'out' && !m.fromBot ? 'text-white/70' : 'text-zinc-400')}>
                {m.fromBot && <Bot className="mr-1 inline h-3 w-3 align-[-2px]" aria-label="robô" />}{new Date(m.createdAt).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
              </div>
            </div>
          </div>
  );

  return (
    <div className="flex min-h-0 flex-col">
      <header className="flex items-center justify-between border-b border-zinc-100 px-5 py-3">
        <div>
          <div className="font-medium">{conv.contact.name ?? 'Contato'}</div>
          <div className="text-xs text-zinc-500">{conv.contact.phone ? `+${conv.contact.phone}` : conv.contact.jid}</div>
          {conv.appointment && (
            <Link to={`/agenda?dia=${dayParam(conv.appointment.startsAt)}`} className="mt-1 inline-block hover:underline">
              <BookedTag a={conv.appointment} />
            </Link>
          )}
        </div>
        <Button size="sm" variant={conv.status === 'human' ? 'secondary' : 'primary'} onClick={() => toggle.mutate()}>
          {conv.status === 'human' ? 'Devolver ao robô' : 'Assumir conversa'}
        </Button>
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto bg-zinc-50 p-5">
        {timeline.map((it) => it.kind === 'appt' ? <ApptMarker key={`a${it.a.id}`} a={it.a} /> : <Fragment key={it.m.id}>{bubble(it.m)}</Fragment>)}
        <div ref={bottom} />
      </div>
      <form className="flex items-end gap-2 border-t border-zinc-100 p-3" onSubmit={(e) => { e.preventDefault(); if (text.trim() || photo) send.mutate(); }}>
        <ImagePicker variant="thumb" value={photo} onChange={setPhoto} />
        <Textarea rows={2} className="flex-1 resize-none" placeholder={conv.status === 'human' ? 'Digite sua resposta…' : 'Ao responder, você assume a conversa e o robô pausa'} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim() || photo) send.mutate(); } }} />
        <Button disabled={send.isPending || (!text.trim() && !photo)}>Enviar</Button>
      </form>
      {send.error && <div className="px-3 pb-3"><ErrorText error={send.error} /></div>}
    </div>
  );
}

/** Marcação no meio das mensagens: aqui o cliente agendou. */
function ApptMarker({ a }: { a: ChatAppointment }) {
  const cancelled = a.status === 'cancelled';
  return (
    <div className="flex justify-center py-1" data-testid="marca-agendamento">
      <Link
        to={`/agenda?dia=${dayParam(a.startsAt)}`}
        className={cx('inline-flex max-w-[90%] items-center gap-2 rounded-2xl border px-3 py-1.5 text-xs shadow-sm hover:underline', cancelled ? 'border-zinc-200 bg-surface text-zinc-500 line-through' : 'border-emerald-200 bg-emerald-50 text-emerald-900')}
      >
        <Icon name="calendar" className="h-3.5 w-3.5 shrink-0" />
        <span>
          <b>{a.source === 'whatsapp' ? 'Agendou pelo robô' : 'Agendado'}</b>: {a.service} com {a.resource}, {when(a.startsAt)}
          {cancelled && ' (cancelado)'}
          {(a.answers?.length || a.notes) && (
            <span className="mt-0.5 block text-[11px] text-emerald-900/80">
              {[...(a.answers ?? []).map((x) => `${x.label.replace(/[?:]+$/, '')}: ${x.value}`), a.notes ? `Obs.: ${a.notes}` : null].filter(Boolean).join(' · ')}
            </span>
          )}
        </span>
      </Link>
    </div>
  );
}
