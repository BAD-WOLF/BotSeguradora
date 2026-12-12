import { Bot } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { WaText } from '../components/WaText';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, cx, Empty, ErrorText, PageHeader, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { ImagePicker } from '../components/ImagePicker';
import { imageUrl } from '../lib/media';
import { useRealtime } from '../lib/socket';
import type { Conversation, Message } from '../lib/types';

export default function InboxPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<'' | 'human' | 'bot'>('');
  const [selected, setSelected] = useState<string | null>(null);
  const convs = useQuery({ queryKey: ['conversations', filter], queryFn: () => api<Conversation[]>(`/conversations${filter ? `?status=${filter}` : ''}`) });
  useRealtime('message:new', () => void qc.invalidateQueries({ queryKey: ['conversations'] }));
  const current = convs.data?.find((c) => c.id === selected) ?? null;

  return (
    <>
      <PageHeader title="Conversas" subtitle="Veja o que o robô está conversando com seus clientes e assuma quando alguém pedir uma pessoa." />
      <div className="grid h-[calc(100vh-180px)] min-h-[500px] grid-cols-1 overflow-hidden rounded-xl border border-zinc-200 bg-surface md:grid-cols-[320px_1fr]">
        <div className="flex min-h-0 flex-col border-r border-zinc-100">
          <div className="flex gap-1 border-b border-zinc-100 p-2">
            {[['', 'Todas'], ['human', 'Com atendente'], ['bot', 'Com o robô']].map(([v, l]) => (
              <button key={v} onClick={() => setFilter(v as typeof filter)} className={cx('rounded-md px-2.5 py-1 text-xs', filter === v ? 'bg-brand-50 text-brand-700' : 'text-zinc-600 hover:bg-zinc-100')}>{l}</button>
            ))}
          </div>
          <ul className="flex-1 overflow-y-auto">
            {convs.data?.length === 0 && <li className="p-6 text-center text-sm text-zinc-500">Nenhuma conversa</li>}
            {convs.data?.map((c) => (
              <li key={c.id}>
                <button onClick={() => setSelected(c.id)} className={cx('flex w-full items-start gap-3 border-b border-zinc-50 px-4 py-3 text-left hover:bg-zinc-50', selected === c.id && 'bg-brand-50')}>
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-zinc-200 text-sm font-medium">{(c.contact.name ?? '?').slice(0, 1).toUpperCase()}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{c.contact.name ?? c.contact.phone ?? 'Contato'}</span>
                      {c.unread > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[10px] font-bold text-white">{c.unread}</span>}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-500">
                      {c.status === 'human' ? <Badge color="yellow">atendente</Badge> : <Badge color="blue">robô</Badge>}
                      <span className="truncate">{c.instanceName}</span>
                    </div>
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
  useRealtime<Message>('message:new', (m) => {
    if (m.conversationId === conv.id) qc.setQueryData<Message[]>(['messages', conv.id], (old) => (old?.some((x) => x.id === m.id) ? old : [...(old ?? []), m]));
  });
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs.data?.length]);

  const send = useMutation({ mutationFn: () => api(`/conversations/${conv.id}/reply`, { body: { text, image: photo } }), onSuccess: () => { setText(''); setPhoto(undefined); void qc.invalidateQueries({ queryKey: ['conversations'] }); } });
  const toggle = useMutation({ mutationFn: () => api(`/conversations/${conv.id}/${conv.status === 'human' ? 'release' : 'takeover'}`, { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations'] }) });

  return (
    <div className="flex min-h-0 flex-col">
      <header className="flex items-center justify-between border-b border-zinc-100 px-5 py-3">
        <div>
          <div className="font-medium">{conv.contact.name ?? 'Contato'}</div>
          <div className="text-xs text-zinc-500">{conv.contact.phone ? `+${conv.contact.phone}` : conv.contact.jid}</div>
        </div>
        <Button size="sm" variant={conv.status === 'human' ? 'secondary' : 'primary'} onClick={() => toggle.mutate()}>
          {conv.status === 'human' ? 'Devolver ao robô' : 'Assumir conversa'}
        </Button>
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto bg-zinc-50 p-5">
        {msgs.data?.map((m) => (
          <div key={m.id} className={cx('flex', m.direction === 'out' ? 'justify-end' : 'justify-start')}>
            <div className={cx('max-w-[75%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm shadow-sm', m.direction === 'out' ? (m.fromBot ? 'bg-brand-100 text-brand-900' : 'bg-brand-solid text-white') : 'bg-surface')}>
              {m.image && <img src={imageUrl(m.image)} alt="" className="mb-1 max-h-60 rounded-lg object-cover" />}
              {m.body !== '[imagem]' && <WaText text={m.body} />}
              <div className={cx('mt-1 text-[10px]', m.direction === 'out' && !m.fromBot ? 'text-white/70' : 'text-zinc-400')}>
                {m.fromBot && <Bot className="mr-1 inline h-3 w-3 align-[-2px]" aria-label="robô" />}{new Date(m.createdAt).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
              </div>
            </div>
          </div>
        ))}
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
