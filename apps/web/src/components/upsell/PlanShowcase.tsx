import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { BRAND } from '../../brand';
import { useAuth } from '../../lib/auth';
import { brl, FEATURE_INFO, PLAN_ORDER, usePlans, type Feature, type PlanInfo } from '../../lib/plans';
import { Icon } from '../icons';
import { Button, cx, Modal } from '../ui';

/** Capítulos de cada vídeo: gerados junto com o vídeo (npm run video), em /videos/planos/<plano>.json */
export interface PlanVideo {
  plan: string;
  title: string;
  duration: number;
  chapters: { id: string; label: string; start: number }[];
}

export const videoUrl = (plan: string, ext: 'mp4' | 'jpg' | 'vtt' | 'json') => `/videos/planos/${plan}.${ext}`;

export function usePlanVideo(plan: string | undefined) {
  return useQuery({
    enabled: !!plan,
    queryKey: ['plan-video', plan],
    queryFn: async () => {
      const r = await fetch(videoUrl(plan!, 'json'));
      if (!r.ok) throw new Error('sem vídeo');
      return (await r.json()) as PlanVideo;
    },
    staleTime: Infinity,
    retry: false,
  });
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const minutes = (s: number) => (s < 90 ? '1 min' : `${Math.round(s / 60)} min`);

/** O que cada capítulo ensina, numa frase (os de recurso vêm do FEATURE_INFO). */
const CHAPTER_TEXT: Record<string, string> = {
  robo: 'O cliente manda mensagem e o robô responde na hora, com os seus serviços e preços.',
  agendamento: 'O cliente escolhe serviço, profissional, dia e horário e já fica marcado.',
  perguntas: 'Você escolhe o que perguntar antes de confirmar. As respostas ficam no agendamento.',
  agenda: 'O mês inteiro na tela, com aviso dos agendamentos novos.',
  multiNumbers: 'Cada unidade ou setor com o seu número, todos no mesmo painel.',
  robos: 'Um robô diferente para cada número: unidade, setor ou serviço.',
  equipe: 'Cada pessoa da equipe com o próprio login no painel.',
  unidades: 'Até 10 números e unidades, com agenda e conversas no mesmo painel.',
  mais: 'Precisa de mais? A VieiraTechnology monta um plano com você.',
};

export function chapterText(id: string) {
  return CHAPTER_TEXT[id] ?? FEATURE_INFO[id as Feature]?.benefit ?? '';
}

/**
 * Vitrine de um plano: o vídeo do plano funcionando, com capítulos ao lado.
 * Tocar num capítulo leva o vídeo àquele ponto; o capítulo que está passando fica destacado.
 */
export function PlanShowcase({ plan, chapter, current, onClose, onChoose }: { plan: PlanInfo; chapter?: string; current?: boolean; onClose: () => void; onChoose: (p: PlanInfo) => void }) {
  const { tenant } = useAuth();
  const v = usePlanVideo(plan.id);
  const video = useRef<HTMLVideoElement>(null);
  const [now, setNow] = useState(0);
  const chapters = v.data?.chapters ?? [];
  const active = [...chapters].reverse().find((c) => now >= c.start - 0.2)?.id;
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const seek = (start: number, play = true) => {
    setNow(start);
    const el = video.current;
    if (!el) return;
    el.currentTime = start;
    if (play) void el.play().catch(() => undefined);
  };
  // aberto a partir de um recurso (ex.: cadeado dos lembretes): começa no capítulo dele
  useEffect(() => {
    if (!chapter || !chapters.length) return;
    const c = chapters.find((x) => x.id === chapter);
    if (c) seek(c.start, !reduced);
  }, [chapter, chapters.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const custom = !plan.priceCents;
  // o plano de baixo: o vídeo mostra as novidades em relação a ele, e a diferença de preço é pequena de propósito
  const plans = usePlans();
  const below = plans.data?.find((p) => PLAN_ORDER.indexOf(p.id) === PLAN_ORDER.indexOf(plan.id) - 1);
  const contact = `https://wa.me/${BRAND.company.whatsapp}?text=${encodeURIComponent(`Olá! Sou da empresa ${tenant?.name ?? ''} e quero saber do plano ${plan.name} do ${BRAND.name}.`)}`;
  return (
    <Modal open wide="xl" onClose={onClose} title={`Veja o plano ${plan.name} funcionando`}>
      <div className="space-y-4" data-testid="vitrine-plano">
        <p className="text-sm text-zinc-700">
          {plan.audience}. {custom ? 'Valor sob consulta.' : `${brl(plan.priceCents)} por mês`}
          {!custom && below ? <>, <b data-testid="vitrine-diferenca">só {brl(plan.priceCents - below.priceCents)} a mais que o {below.name}</b>.</> : !custom ? '.' : null}
          {current && <b> Este é o seu plano.</b>}
        </p>
        <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr]">
          <div className="overflow-hidden rounded-xl bg-zinc-900">
            {v.isError ? (
              <p className="p-6 text-sm text-white">O vídeo deste plano ainda não está disponível.</p>
            ) : (
              <video
                ref={video}
                controls
                playsInline
                muted
                autoPlay={!reduced && !chapter}
                preload="metadata"
                poster={videoUrl(plan.id, 'jpg')}
                onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
                className="block aspect-[16/10] w-full"
                aria-label={`Vídeo do plano ${plan.name} funcionando, com legendas`}
              >
                <source src={videoUrl(plan.id, 'mp4')} type="video/mp4" />
                <track kind="captions" src={videoUrl(plan.id, 'vtt')} srcLang="pt-BR" label="Português" />
              </video>
            )}
          </div>
          <nav aria-label="Capítulos do vídeo">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-600">Pule para o que interessa</p>
            <ol className="space-y-1.5">
              {chapters.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => seek(c.start)}
                    aria-current={active === c.id ? 'true' : undefined}
                    className={cx(
                      'flex w-full gap-3 rounded-lg border p-2.5 text-left text-sm',
                      active === c.id ? 'border-brand-500 bg-brand-50' : 'border-zinc-200 hover:border-brand-500 hover:bg-zinc-50',
                    )}
                  >
                    <span className="mt-0.5 grid h-6 w-12 shrink-0 place-items-center rounded-md bg-zinc-900 text-[11px] font-semibold tabular-nums text-white">{mmss(c.start)}</span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-zinc-900">{c.label}</span>
                      <span className="block text-xs text-zinc-600">{chapterText(c.id)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-100 pt-4">
          <Button variant="ghost" onClick={onClose}>Agora não</Button>
          {current ? null : custom ? (
            <a href={contact} target="_blank" rel="noopener" className="rounded-lg bg-brand-solid px-4 py-2 text-sm font-semibold text-white hover:bg-brand-solid-hover">
              Falar com a {BRAND.company.name}
            </a>
          ) : (
            <Button onClick={() => onChoose(plan)}>Quero o {plan.name}</Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Capa do vídeo com o botão de assistir (usada no menu lateral, no Início e na aba Planos). */
export function VideoThumb({ plan, className }: { plan: string; className?: string }) {
  return (
    <span className={cx('relative block overflow-hidden rounded-lg bg-zinc-900', className)}>
      <img src={videoUrl(plan, 'jpg')} alt="" className="h-full w-full object-cover opacity-90" loading="lazy" />
      <span className="absolute inset-0 grid place-items-center">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-white/95 text-brand-700 shadow">
          <Icon name="play" className="ml-0.5 h-4 w-4" />
        </span>
      </span>
    </span>
  );
}
