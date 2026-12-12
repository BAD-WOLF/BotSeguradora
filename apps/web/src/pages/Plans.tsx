import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../components/icons';
import { CompareTable, CycleToggle, NoShowCalculator, PlanCards, priceFor, PricingFaq, type Cycle } from '../components/pricing/Pricing';
import { useUpsell } from '../components/upsell/Upsell';
import { Button, ErrorText, Modal, PageHeader, cx } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { PLAN_ORDER, usePlan, usePlans, type PlanId, type PlanInfo } from '../lib/plans';

type CheckoutResult = { url?: string; changed?: boolean; plan?: PlanId; contact?: boolean; message?: string };

export default function PlansPage() {
  const plans = usePlans();
  const { plan: current, data: usage } = usePlan();
  const { user, reload } = useAuth();
  const { items, open } = useUpsell();
  const [params, setParams] = useSearchParams();
  const [cycle, setCycle] = useState<Cycle>('yearly');
  const [choice, setChoice] = useState<PlanInfo | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const qc = useQueryClient();
  const highlight = (params.get('plano') ?? undefined) as PlanId | undefined;
  const canBuy = user?.role === 'owner' || user?.role === 'admin';

  // veio de uma história ("Quero o Profissional"): já abre a confirmação
  useEffect(() => {
    if (!highlight || !plans.data) return;
    const p = plans.data.find((x) => x.id === highlight);
    if (p && p.id !== current && p.priceCents > 0) setChoice(p);
    document.querySelector(`[data-testid="plano-${highlight}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlight, plans.data, current]);

  const checkout = useMutation({
    mutationFn: (p: PlanInfo) => api<CheckoutResult>('/billing/checkout', { body: { plan: p.id, cycle } }),
    onSuccess: async (r, p) => {
      if (r.url) {
        window.location.assign(r.url);
        return;
      }
      if (r.changed) {
        setChoice(null);
        setParams({}, { replace: true });
        await qc.invalidateQueries({ queryKey: ['usage'] });
        await reload();
        setDone(`Pronto! Agora você está no plano ${p.name}.`);
      }
    },
  });

  const rank = (id: PlanId) => PLAN_ORDER.indexOf(id);
  const action = (p: PlanInfo) => {
    if (p.id === current) return <div className="rounded-xl bg-zinc-100 px-4 py-2.5 text-center text-sm font-semibold text-zinc-600">Seu plano atual</div>;
    const up = rank(p.id) > rank(current);
    return (
      <Button className="w-full justify-center py-2.5" variant={p.recommended || up ? 'primary' : 'secondary'} disabled={!canBuy} onClick={() => setChoice(p)}>
        {current === 'trial' ? `Assinar o ${p.name}` : up ? `Mudar para o ${p.name}` : `Trocar para o ${p.name}`}
      </Button>
    );
  };

  const trialEnds = usage?.trialEndsAt ? new Date(usage.trialEndsAt) : null;
  const pro = plans.data?.find((p) => p.recommended);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Planos"
        subtitle={current === 'trial' && trialEnds ? `Você está no teste grátis até ${trialEnds.toLocaleDateString('pt-BR')}, com os recursos do Profissional.` : 'Escolha o plano que acompanha o tamanho do seu negócio. Dá para mudar quando quiser.'}
        actions={items.length > 0 && (
          <button type="button" onClick={() => open()} className="inline-flex items-center gap-2 rounded-xl border-2 border-accent-500 px-4 py-2 text-sm font-semibold text-accent-600 hover:bg-accent-50">
            <Icon name="play" className="h-4 w-4" /> Ver os recursos em ação
          </button>
        )}
      />

      {done && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
          <Icon name="checkCircle" className="h-5 w-5" /> {done}
        </div>
      )}
      {!canBuy && <div className="rounded-xl bg-zinc-100 p-4 text-sm text-zinc-600">Só o dono ou um administrador da conta pode mudar o plano.</div>}

      <div className="flex justify-center"><CycleToggle cycle={cycle} onChange={setCycle} /></div>
      {plans.data && <PlanCards plans={plans.data} cycle={cycle} current={current} highlight={highlight} action={action} />}

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Compare os planos</h2>
        {plans.data && <CompareTable plans={plans.data} />}
      </section>

      {pro && <NoShowCalculator plan={pro} />}

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Perguntas frequentes</h2>
        <PricingFaq />
      </section>

      <Modal open={!!choice} onClose={() => { setChoice(null); checkout.reset(); }} title={choice ? `Plano ${choice.name}` : ''}>
        {choice && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-600">{choice.audience}.</p>
            <div className="rounded-xl bg-zinc-50 p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-zinc-600">{cycle === 'yearly' ? 'Anual' : 'Mensal'}</span>
                <span className="text-2xl font-extrabold">{priceFor(choice, cycle).main}</span>
              </div>
              <div className="text-right text-xs text-zinc-500">{priceFor(choice, cycle).sub}</div>
            </div>
            <div className="flex justify-center"><CycleToggle cycle={cycle} onChange={setCycle} /></div>
            {rank(choice.id) < rank(current) && current !== 'trial' && (
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                Ao descer de plano, o que não faz parte do {choice.name} para de funcionar (por exemplo, fotos no robô e lembretes). Seus dados continuam salvos.
              </p>
            )}
            {checkout.data?.contact && <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-800">{checkout.data.message}</p>}
            <ErrorText error={checkout.error} />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setChoice(null)}>Agora não</Button>
              <Button onClick={() => checkout.mutate(choice)} disabled={checkout.isPending} className={cx('justify-center')}>
                {checkout.isPending ? 'Abrindo…' : `Continuar com o ${choice.name}`}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
