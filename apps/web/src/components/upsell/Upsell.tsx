import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth';
import { FEATURE_INFO, PLAN_ORDER, usePlan, usePlans, type Feature, type PlanInfo } from '../../lib/plans';
import { Icon } from '../icons';
import { LogoMark } from '../Logo';
import { cx } from '../ui';
import type { StoryId, StoryItem } from './StoryViewer';

// as histórias (cenas animadas) só carregam quando alguém abre
const StoryViewer = lazy(() => import('./StoryViewer').then((m) => ({ default: m.StoryViewer })));

/** Ordem das histórias: primeiro o que mais pesa no dia a dia de quem está no plano de entrada. */
const ORDER: StoryId[] = ['images', 'reminders', 'googleCalendar', 'forms', 'multiNumbers', 'apiAccess'];

interface Ctx {
  /** histórias que o plano atual ainda não tem (vazio no plano mais alto) */
  items: StoryItem[];
  /** abre as histórias; com `focus`, começa pela do recurso que a pessoa tentou usar */
  open: (focus?: StoryId) => void;
  unseen: number;
}

const UpsellCtx = createContext<Ctx>({ items: [], open: () => {}, unseen: 0 });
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
  const [state, setState] = useState<{ start: number } | null>(null);
  const seenKey = `sempraberto:stories:seen:${tenant?.id ?? 'x'}`;
  const welcomeKey = `sempraberto:stories:welcome:${tenant?.id ?? 'x'}:${plan}`;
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

  const open = useCallback(
    (focus?: StoryId) => {
      if (!items.length) {
        navigate('/planos');
        return;
      }
      const k = focus ? items.findIndex((it) => it.id === focus) : -1;
      setState({ start: k >= 0 ? k : 0 });
    },
    [items, navigate],
  );

  // quem acabou de entrar no plano de entrada vê, uma vez, o que o plano de cima faz
  useEffect(() => {
    if (plan !== 'starter' || !items.length || state) return;
    if (read(welcomeKey).length) return;
    const t = window.setTimeout(() => {
      write(welcomeKey, ['shown']);
      setState({ start: 0 });
    }, 900);
    return () => window.clearTimeout(t);
  }, [plan, items.length, welcomeKey, state]);

  const markSeen = useCallback(
    (id: StoryId) => {
      setSeen((cur) => {
        if (cur.includes(id)) return cur;
        const nxt = [...cur, id];
        write(seenKey, nxt);
        return nxt;
      });
    },
    [seenKey],
  );

  const unseen = items.filter((it) => !seen.includes(it.id)).length;

  return (
    <UpsellCtx.Provider value={{ items, open, unseen }}>
      {children}
      {state && items.length > 0 && (
        <Suspense fallback={null}>
        <StoryViewer
          items={items}
          start={state.start}
          onSeen={markSeen}
          onClose={() => setState(null)}
          onChoose={(p) => {
            setState(null);
            navigate(`/planos?plano=${p.id}`);
          }}
        />
        </Suspense>
      )}
    </UpsellCtx.Provider>
  );
}

/** Anel do Status: aparece no menu lateral enquanto houver algo a mostrar. Colorido = novidade não vista. */
export function StatusRing({ className }: { className?: string }) {
  const { items, open, unseen } = useUpsell();
  if (!items.length) return null;
  const next = items[0]!.plan.name;
  return (
    <button type="button" onClick={() => open()} className={cx('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-zinc-100', className)}>
      <span className={cx('rounded-full p-[2.5px]', unseen ? 'bg-[conic-gradient(var(--color-accent-500),var(--color-brand-500),var(--color-accent-500))]' : 'bg-zinc-300')}>
        <span className="block rounded-full bg-surface p-[2px]"><LogoMark className="h-7 w-7 rounded-full" /></span>
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block text-sm font-semibold">Veja o {next}</span>
        <span className="block truncate text-xs text-zinc-500">{unseen ? `${unseen} ${unseen === 1 ? 'novidade' : 'novidades'} para você` : 'Ver de novo'}</span>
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

/** Faixa de "Status" na página inicial: um círculo por recurso do plano de cima, como a aba Status do WhatsApp. */
export function StatusStrip() {
  const { items, open } = useUpsell();
  if (!items.length) return null;
  const target = items[0]!.plan;
  return (
    <section aria-label={`Recursos do plano ${target.name}`} className="rounded-2xl border border-zinc-200 bg-surface p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="text-sm font-semibold">O que mais o Sempraberto pode fazer por você</div>
        <button type="button" onClick={() => open()} className="text-sm font-semibold text-accent-600 hover:underline">Ver tudo</button>
      </div>
      <div className="flex gap-4 overflow-x-auto pb-1">
        {items.map((it) => {
          const icon = it.id === 'multiNumbers' ? 'phone' : it.id === 'apiAccess' ? 'code' : FEATURE_INFO[it.id].icon;
          const label = it.id === 'multiNumbers' ? 'Vários números' : it.id === 'apiAccess' ? 'API' : FEATURE_INFO[it.id].label;
          return (
            <button key={it.id} type="button" onClick={() => open(it.id)} className="flex w-20 shrink-0 flex-col items-center gap-1.5 text-center">
              <span className="rounded-full bg-[conic-gradient(var(--color-accent-500),var(--color-brand-500),var(--color-accent-500))] p-[2.5px]">
                <span className="grid h-14 w-14 place-items-center rounded-full bg-surface text-brand-700 ring-2 ring-surface"><Icon name={icon} className="h-6 w-6" /></span>
              </span>
              <span className="text-[11px] leading-tight text-zinc-600">{label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
