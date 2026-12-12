import { useEffect, useRef, useState, type ComponentType } from 'react';
import { brl, FEATURE_INFO, type PlanInfo } from '../../lib/plans';
import { Icon } from '../icons';
import { LogoMark } from '../Logo';
import { cx } from '../ui';
import { SceneApi, SceneCalendar, SceneForms, SceneImages, SceneNumbers, SceneReminders } from './scenes';

export type StoryId = 'images' | 'reminders' | 'googleCalendar' | 'forms' | 'apiAccess' | 'multiNumbers';

export const STORIES: Record<StoryId, { title: string; text: string; scene: ComponentType; seconds: number }> = {
  images: { title: FEATURE_INFO.images.label, text: 'Seu cardápio de serviços com foto, direto no WhatsApp. O cliente vê, escolhe pelo número e marca.', scene: SceneImages, seconds: 7 },
  reminders: { title: FEATURE_INFO.reminders.label, text: 'Um dia antes, o robô lembra o cliente. Ele confirma com 1 ou remarca com 2, e você não fica com a cadeira vazia.', scene: SceneReminders, seconds: 7.5 },
  googleCalendar: { title: FEATURE_INFO.googleCalendar.label, text: 'Cada horário marcado pelo WhatsApp aparece sozinho na sua Google Agenda, no celular.', scene: SceneCalendar, seconds: 6.5 },
  forms: { title: FEATURE_INFO.forms.label, text: 'O robô faz as perguntas que você quiser e entrega as respostas prontas. Serve para cotação, ficha ou pedido.', scene: SceneForms, seconds: 7 },
  apiAccess: { title: 'API e webhooks', text: 'Ligue o Sempraberto ao seu sistema: cada agendamento chega na hora no seu caixa, CRM ou app.', scene: SceneApi, seconds: 6.5 },
  multiNumbers: { title: 'Vários números de WhatsApp', text: 'Cada unidade ou setor com o seu número, todos respondendo sozinhos e em um painel só.', scene: SceneNumbers, seconds: 6.5 },
};

export interface StoryItem {
  id: StoryId;
  plan: PlanInfo;
}

/**
 * Histórias de upgrade no formato do Status do WhatsApp: barras no topo, toque nas laterais
 * para voltar/avançar, segurar para pausar, setas e Esc no teclado. Sempre com saída clara ("Agora não").
 */
export function StoryViewer({ items, start = 0, onClose, onChoose, onSeen }: { items: StoryItem[]; start?: number; onClose: () => void; onChoose: (plan: PlanInfo) => void; onSeen?: (id: StoryId) => void }) {
  const [i, setI] = useState(Math.min(start, items.length - 1));
  const [paused, setPaused] = useState(false);
  const holdTimer = useRef<number | null>(null);
  const held = useRef(false);
  const item = items[i]!;
  const story = STORIES[item.id];
  const Scene = story.scene;

  const next = () => (i < items.length - 1 ? setI(i + 1) : onClose());
  const prev = () => setI(Math.max(0, i - 1));

  useEffect(() => onSeen?.(item.id), [item.id, onSeen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
      if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  });

  // segurar = pausar; toque rápido nas laterais = navegar
  const down = () => {
    held.current = false;
    holdTimer.current = window.setTimeout(() => {
      held.current = true;
      setPaused(true);
    }, 220);
  };
  const up = (side: 'prev' | 'next') => {
    if (holdTimer.current) window.clearTimeout(holdTimer.current);
    if (held.current) {
      setPaused(false);
      return;
    }
    if (side === 'prev') prev();
    else next();
  };

  const price = item.plan.priceCents ? `${brl(item.plan.priceCents)}/mês` : 'sob consulta';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Recursos do plano ${item.plan.name}`}>
      <div className={cx('light-scope relative flex h-full max-h-[860px] w-full max-w-[440px] flex-col bg-gradient-to-b from-[#0b2c31] via-[#0a2227] to-black text-white sm:my-6 sm:rounded-3xl sm:shadow-2xl', paused && 'story-paused')}>
        {/* barras de progresso */}
        <div className="flex gap-1 px-3 pt-3">
          {items.map((it, k) => (
            <div key={it.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/25">
              {k < i && <div className="h-full w-full bg-white" />}
              {k === i && <div key={`${it.id}-${i}`} className="story-bar h-full w-full bg-white" style={{ ['--dur' as string]: `${story.seconds}s` }} onAnimationEnd={next} />}
            </div>
          ))}
        </div>

        {/* cabeçalho, como o de um contato no Status */}
        <div className="flex items-center gap-3 px-4 pb-2 pt-3">
          <div className="rounded-full bg-gradient-to-tr from-amber-400 to-teal-400 p-[2px]"><div className="rounded-full bg-[#0b2c31] p-[2px]"><LogoMark className="h-8 w-8 rounded-full" /></div></div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-sm font-semibold">Sempraberto</div>
            <div className="text-xs text-white/70">Incluso no plano {item.plan.name}</div>
          </div>
          <button type="button" onClick={() => setPaused((p) => !p)} className="rounded-full p-2 text-white/80 hover:bg-white/10" aria-label={paused ? 'Continuar' : 'Pausar'}>
            <Icon name={paused ? 'chevronRight' : 'pause'} className="h-5 w-5" />
          </button>
          <button type="button" onClick={onClose} className="rounded-full p-2 text-white/80 hover:bg-white/10" aria-label="Fechar">
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>

        {/* cena (o "vídeo") com áreas de toque nas laterais */}
        <div className="relative flex min-h-0 flex-1 items-center justify-center px-4">
          <div key={`${item.id}-${i}`} className="pointer-events-none select-none"><Scene /></div>
          <button type="button" aria-label="Anterior" className="absolute inset-y-0 left-0 w-1/3 cursor-w-resize" onPointerDown={down} onPointerUp={() => up('prev')} onPointerLeave={() => holdTimer.current && window.clearTimeout(holdTimer.current)} />
          <button type="button" aria-label="Próximo" className="absolute inset-y-0 right-0 w-2/3 cursor-e-resize" onPointerDown={down} onPointerUp={() => up('next')} onPointerLeave={() => holdTimer.current && window.clearTimeout(holdTimer.current)} />
          <span className="pointer-events-none absolute bottom-1 right-4 rounded bg-black/40 px-1.5 py-0.5 text-[10px] text-white/70">exemplo ilustrativo</span>
        </div>

        {/* legenda e chamada */}
        <div className="space-y-3 px-5 pb-5 pt-3">
          <div>
            <div className="flex items-center gap-2 text-lg font-bold"><Icon name={item.id === 'multiNumbers' ? 'phone' : item.id === 'apiAccess' ? 'code' : FEATURE_INFO[item.id].icon} className="h-5 w-5 text-amber-400" /> {story.title}</div>
            <p className="mt-1 text-sm text-white/80">{story.text}</p>
          </div>
          <button type="button" onClick={() => onChoose(item.plan)} className="story-glow flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3 text-base font-bold text-zinc-950 hover:bg-amber-300">
            Quero o {item.plan.name} · {price}
          </button>
          <button type="button" onClick={onClose} className="w-full py-1 text-sm text-white/70 hover:text-white">Agora não</button>
        </div>
      </div>
    </div>
  );
}
