import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { FEATURE_INFO, PLAN_ORDER, usePlan, usePlans, type Feature, type PlanInfo } from '../../lib/plans';
import { Icon } from '../icons';
import { cx } from '../ui';
import { minutes, PlanShowcase, usePlanVideo, VideoThumb } from './PlanShowcase';

/** Recursos que um plano de cima traz; cada um é um capítulo do vídeo desse plano. */
export type StoryId = 'images' | 'reminders' | 'googleCalendar' | 'forms' | 'apiAccess' | 'multiNumbers';
export interface StoryItem {
  id: StoryId;
  plan: PlanInfo;
}

/** Ordem: primeiro o que mais pesa no dia a dia de quem está no plano de entrada. */
const ORDER: StoryId[] = ['images', 'reminders', 'googleCalendar', 'forms', 'multiNumbers', 'apiAccess'];

interface Ctx {
  /** recursos que o plano atual ainda não tem, cada um com o plano que traz */
  items: StoryItem[];
  /** o plano logo acima do atual (o vídeo que a vitrine mostra) */
  next: PlanInfo | null;
  /** abre a vitrine do próximo plano; com `focus`, no plano e no capítulo do recurso que a pessoa tentou usar */
  open: (focus?: StoryId) => void;
  /** abre o vídeo de um plano qualquer (aba Planos) */
  watch: (planId: string, chapter?: string) => void;
  /** a vitrine do próximo plano ainda não foi vista */
  unseen: number;
}

const UpsellCtx = createContext<Ctx>({ items: [], next: null, open: () => {}, watch: () => {}, unseen: 0 });
export const useUpsell = () => useContext(UpsellCtx);

const read = (k: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? '[]') as string[];
  } catch {
    return [];
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* navegador sem armazenamento: só deixa de lembrar o que já foi visto */
  }
};

export function UpsellProvider({ children }: { children: ReactNode }) {
  const { tenant } = useAuth();
  const { plan, limits, data } = usePlan();
  const plans = usePlans();
  const navigate = useNavigate();
  const [state, setState] = useState<{ plan: string; chapter?: string } | null>(null);
  const seenKey = `sempraberto:vitrine:vista:${tenant?.id ?? 'x'}`;
  const welcomeKey = `sempraberto:vitrine:boas-vindas:${tenant?.id ?? 'x'}:${plan}`;
  const [seen, setSeen] = useState<string[]>(() => read(seenKey));
  useEffect(() => setSeen(read(seenKey)), [seenKey]);

  const items = useMemo<StoryItem[]>(() => {
    if (!data || !plans.data) return [];
    const rank = PLAN_ORDER.indexOf(plan);
    const above = plans.data.filter((p) => p.priceCents > 0 && PLAN_ORDER.indexOf(p.id) > rank);
    const out: StoryItem[] = [];
    for (const id of ORDER) {
      let target: PlanInfo | undefined;
      if (id === 'multiNumbers') target = above.find((p) => p.instances > Number(limits.instances ?? 1));
      else if (limits[id as Feature] !== true) target = above.find((p) => p[id as Feature]);
      if (target) out.push({ id, plan: target });
    }
    return out;
  }, [data, plans.data, plan, limits]);

  // o plano logo acima; o teste grátis já tem os recursos do Profissional, então o próximo é o de cima dele
  const next = useMemo<PlanInfo | null>(() => {
    if (!data || !plans.data) return null;
    const rank = plan === 'trial' ? PLAN_ORDER.indexOf('pro') : PLAN_ORDER.indexOf(plan);
    return plans.data.find((p) => PLAN_ORDER.indexOf(p.id) === rank + 1) ?? null;
  }, [data, plans.data, plan]);

  const markSeen = useCallback(
    (id: string) => {
      setSeen((cur) => {
        if (cur.includes(id)) return cur;
        const nxt = [...cur, id];
        write(seenKey, nxt);
        return nxt;
      });
    },
    [seenKey],
  );

  const watch = useCallback(
    (planId: string, chapter?: string) => {
      setState({ plan: planId, chapter });
      markSeen(planId);
    },
    [markSeen],
  );
  const open = useCallback(
    (focus?: StoryId) => {
      const target = focus ? (items.find((it) => it.id === focus)?.plan ?? next) : next;
      if (!target) {
        navigate('/planos');
        return;
      }
      watch(target.id, focus);
    },
    [items, next, navigate, watch],
  );

  // quem acabou de entrar no plano de entrada vê, uma vez, o vídeo do plano de cima
  useEffect(() => {
    if (plan !== 'starter' || !next || state) return;
    if (read(welcomeKey).length) return;
    const t = window.setTimeout(() => {
      write(welcomeKey, ['shown']);
      watch(next.id);
    }, 900);
    return () => window.clearTimeout(t);
  }, [plan, next, welcomeKey, state, watch]);

  const unseen = next && !seen.includes(next.id) ? 1 : 0;
  const shown = state ? plans.data?.find((p) => p.id === state.plan) : undefined;

  return (
    <UpsellCtx.Provider value={{ items, next, open, watch, unseen }}>
      {children}
      {shown && (
        <PlanShowcase
          plan={shown}
          chapter={state?.chapter}
          current={shown.id === plan}
          onClose={() => setState(null)}
          onChoose={(p) => {
            setState(null);
            navigate(`/planos?plano=${p.id}`);
          }}
        />
      )}
    </UpsellCtx.Provider>
  );
}

/** Menu lateral: a capa do vídeo do próximo plano. "Novo" enquanto não foi visto. */
export function StatusRing({ className }: { className?: string }) {
  const { next, open, unseen } = useUpsell();
  const v = usePlanVideo(next?.id);
  if (!next) return null;
  return (
    <button type="button" onClick={() => open()} className={cx('flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-zinc-100', className)} data-testid="proximo-plano">
      <VideoThumb plan={next.id} className="h-10 w-16 shrink-0" />
      <span className="min-w-0 leading-tight">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          Veja o {next.name}
          {unseen > 0 && <span className="rounded bg-red-600 px-1 text-[10px] font-bold uppercase text-white">novo</span>}
        </span>
        <span className="block truncate text-xs text-zinc-600">funcionando{v.data ? ` · ${minutes(v.data.duration)}` : ''}</span>
      </span>
    </button>
  );
}

/** Selo de cadeado, igual em todo o painel, para recurso de outro plano. */
export function PlanBadge({ plan, className }: { plan?: string; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full bg-accent-50 px-2 py-0.5 text-[11px] font-semibold text-accent-600 ring-1 ring-accent-500/40', className)}>
      <Icon name="lock" className="h-3 w-3" /> {plan ?? 'Profissional'}
    </span>
  );
}

/**
 * Mostra o conteúdo se o plano tem o recurso; senão, um cartão que vende o recurso
 * (em vez de um "faça upgrade" seco) e abre a história dele.
 */
export function FeatureGate({ feature, children, compact }: { feature: Feature; children: ReactNode; compact?: boolean }) {
  const { has } = usePlan();
  if (has(feature)) return <>{children}</>;
  return <LockedFeature feature={feature} compact={compact} />;
}

export function LockedFeature({ feature, compact }: { feature: Feature; compact?: boolean }) {
  const { items, open } = useUpsell();
  const info = FEATURE_INFO[feature];
  const target = items.find((it) => it.id === (feature === 'webhooks' ? 'apiAccess' : feature))?.plan.name;
  return (
    <button
      type="button"
      onClick={() => open(feature === 'webhooks' ? 'apiAccess' : feature)}
      className={cx('group flex w-full items-start gap-3 rounded-xl border border-dashed border-accent-500/60 bg-accent-50/60 text-left hover:border-accent-500 hover:bg-accent-50', compact ? 'p-2.5' : 'p-4')}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface text-accent-600 ring-1 ring-accent-500/30"><Icon name={info.icon} className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">{info.label} <PlanBadge plan={target} /></span>
        {!compact && <span className="mt-0.5 block text-sm text-zinc-600">{info.benefit}</span>}
        <span className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-accent-600 group-hover:underline"><Icon name="play" className="h-3.5 w-3.5" /> Ver como funciona</span>
      </span>
    </button>
  );
}

/** Início: o vídeo do próximo plano, com os capítulos para pular direto ao que interessa. */
export function StatusStrip() {
  const { next, open, watch } = useUpsell();
  const v = usePlanVideo(next?.id);
  if (!next) return null;
  return (
    <section aria-labelledby="proximo-plano-titulo" className="rounded-2xl border border-zinc-200 bg-surface p-4" data-testid="vitrine-inicio">
      <div className="flex flex-col gap-4 sm:flex-row">
        <button type="button" onClick={() => open()} className="shrink-0" aria-label={`Assistir o plano ${next.name} funcionando`}>
          <VideoThumb plan={next.id} className="aspect-[16/10] w-full sm:w-56" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 id="proximo-plano-titulo" className="text-sm font-semibold">
            Veja o plano {next.name} funcionando{v.data ? <span className="font-normal text-zinc-600"> · {minutes(v.data.duration)}</span> : null}
          </h2>
          <p className="mt-0.5 text-sm text-zinc-600">{next.audience}. Toque no que quer ver:</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {(v.data?.chapters ?? []).map((c) => (
              <button key={c.id} type="button" onClick={() => watch(next.id, c.id)} className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 px-3 py-1 text-xs font-medium text-zinc-800 hover:border-brand-500 hover:bg-brand-50">
                <Icon name="play" className="h-3 w-3 text-brand-700" /> {c.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
