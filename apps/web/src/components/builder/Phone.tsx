import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../../lib/api';
import { WaText } from '../WaText';
import { useBusinessInfo } from '../../lib/business';
import { optionNumber, previewText, type BuilderFlow, type MenuStep } from '../../lib/builder';
import { imageUrl } from '../../lib/media';
import { usePlan } from '../../lib/plans';
import { Bot, SendHorizontal } from 'lucide-react';
import { cx } from '../ui';

function Bubble({ out, children, image: img }: { out?: boolean; children?: ReactNode; image?: string }) {
  // plano sem fotos: a prévia mostra o que o cliente realmente recebe (só o texto)
  const image = usePlan().has('images') ? img : undefined;
  if (!image && !children) return null;
  return (
    <div className={cx('flex', out ? 'justify-end' : 'justify-start')}>
      <div className={cx('max-w-[85%] overflow-hidden whitespace-pre-wrap rounded-lg text-[13px] leading-snug text-zinc-900 shadow-sm', out ? 'bg-chat-out' : 'bg-chat-in', image ? 'p-1' : 'px-3 py-1.5')}>
        {image && <img src={imageUrl(image)} alt="" className="max-h-56 w-56 rounded-md object-cover" />}
        {children && <div className={image ? 'px-2 pb-1 pt-1.5' : ''}>{children}</div>}
      </div>
    </div>
  );
}

function Frame({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-[2rem] border-[6px] border-zinc-800 bg-chat-bg shadow-xl">
      <div className="flex items-center gap-2 bg-[#075e54] px-4 py-2.5 text-white">
        <div className="grid h-8 w-8 place-items-center rounded-full bg-white/20"><Bot className="h-4 w-4" aria-hidden="true" /></div>
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{title}</div>
          <div className="text-[11px]">online</div>
        </div>
      </div>
      {/* rolável pelo teclado; como "log", o leitor de tela anuncia as respostas novas do robô */}
      <div className="h-[460px] space-y-2 overflow-y-auto p-3 outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="log" aria-live="polite" aria-label={`Conversa com ${title}`}>
        {children}
      </div>
      {footer}
    </div>
  );
}

/** Prévia estática: exatamente o que o cliente vê neste menu. */
export function MenuPreview({ flow, menu, depth, business }: { flow: BuilderFlow; menu: MenuStep; depth: number; business: string }) {
  const biz = useBusinessInfo();
  const total = menu.options.length;
  const lines = menu.options.map((o, i) => `${optionNumber(i + 1, flow.numberStyle, total)} ${o.label || '(sem nome)'}${o.emoji ? ` ${o.emoji}` : ''}`);
  if (depth > 0) lines.push(`${optionNumber(0, flow.numberStyle, total)} Voltar`);
  return (
    <Frame title={business}>
      <Bubble out>{depth === 0 ? 'Oi' : 'escolheu uma opção'}</Bubble>
      {depth === 0 && flow.greeting.trim() && (
        <Bubble>
          <WaText text={previewText(flow.greeting, biz.data?.vars)} />
        </Bubble>
      )}
      {menu.options.map((o, i) =>
        o.image ? (
          <Bubble key={o.id} image={o.image}>
            <WaText text={`${optionNumber(i + 1, flow.numberStyle, total)} ${o.label || '(sem nome)'}${o.emoji ? ` ${o.emoji}` : ''}`} />
          </Bubble>
        ) : null,
      )}
      <Bubble image={menu.image}>
        <WaText text={previewText(menu.text || '…', biz.data?.vars)} />
        {'\n\n'}
        {lines.length ? <WaText text={lines.join('\n')} /> : 'Adicione opções ao lado.'}
      </Bubble>
      <p className="pt-2 text-center text-[11px] text-zinc-500">O cliente responde com o número ou com o nome da opção.</p>
    </Frame>
  );
}

/** Teste de verdade: conversa com o robô atual (mesmo sem salvar). Agendamentos não são criados. */
export function TestChat({ flow, business, version, blocker }: { flow: BuilderFlow; business: string; version: number; blocker?: string | null }) {
  const [session, setSession] = useState<unknown>(null);
  const [log, setLog] = useState<{ out: boolean; text: string; image?: string }[]>([]);
  const [text, setText] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const changedRef = useRef(version);

  const send = useMutation({
    mutationFn: (t: string) => api<{ session: unknown; messages: { type: 'text' | 'image'; text?: string; image?: string; caption?: string }[]; effects: { type: string }[] }>('/flows/simulate', { body: { source: JSON.stringify(flow), text: t, session } }),
    onSuccess: (r) => {
      setSession(r.session);
      const extra = r.effects.flatMap((e) =>
        e.type === 'handoff' ? ['[Simulação] Aqui a conversa iria para a tela "Conversas".'] : e.type === 'submission' ? ['[Simulação] As respostas iriam para "Respostas recebidas".'] : [],
      );
      setLog((l) => [...l, ...r.messages.map((m) => (m.type === 'image' ? { out: false, text: m.caption ?? '', image: m.image } : { out: false, text: m.text ?? '' })), ...extra.map((t) => ({ out: false, text: t }))]);
    },
    onError: (e: Error) => setLog((l) => [...l, { out: false, text: `Aviso: ${e.message}. Corrija os avisos e tente de novo.` }]),
  });
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [log.length]);
  const restart = () => {
    setSession(null);
    setLog([]);
    changedRef.current = version;
  };
  const submit = (t: string) => {
    if (!t.trim() || send.isPending || blocker) return;
    setLog((l) => [...l, { out: true, text: t }]);
    setText('');
    send.mutate(t);
  };
  const quick = ['Oi', '1', '2', '0', 'menu'];

  return (
    <div className="space-y-2">
      {blocker && (
        <div className="mx-auto max-w-[340px] rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
          Antes de testar, falta resolver: <b>{blocker}</b>
        </div>
      )}
      {!blocker && changedRef.current !== version && log.length > 0 && (
        <div className="mx-auto max-w-[340px] rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
          Você mudou o robô. <button onClick={restart} className="font-medium underline">Recomeçar o teste</button> para ver a versão nova.
        </div>
      )}
      <Frame
        title={business}
        footer={
          <div className="space-y-2 bg-chat-bg p-2">
            <div className="flex gap-1 overflow-x-auto">
              {quick.map((q) => (
                <button key={q} onClick={() => submit(q)} className="shrink-0 rounded-full bg-surface px-2.5 py-1 text-xs text-zinc-700 shadow-sm">
                  {q}
                </button>
              ))}
              <button onClick={restart} className="ml-auto shrink-0 rounded-full px-2 py-1 text-xs text-zinc-500 underline">recomeçar</button>
            </div>
            <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); submit(text); }}>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Escreva como se fosse o cliente…" aria-label="Mensagem de teste, escrita como se fosse o cliente" className="min-w-0 flex-1 rounded-full bg-surface px-3 py-2 text-sm text-zinc-900 outline-none" />
              <button className="grid h-9 w-9 place-items-center rounded-full bg-[#00a884] text-white" aria-label="Enviar"><SendHorizontal className="h-4 w-4" aria-hidden="true" /></button>
            </form>
          </div>
        }
      >
        {log.length === 0 && (
          <div className="mt-16 text-center text-xs text-zinc-500">
            Toque em <b>Oi</b> para começar a testar.
            <br />É só um teste: nada é agendado de verdade.
          </div>
        )}
        {log.map((m, i) => (
          <Bubble key={i} out={m.out} image={m.image}>
            {m.text ? <WaText text={m.text} /> : null}
          </Bubble>
        ))}
        {send.isPending && <Bubble>digitando…</Bubble>}
        <div ref={bottom} />
      </Frame>
    </div>
  );
}
