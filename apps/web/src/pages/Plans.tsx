import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BillingProfileForm } from '../components/billing/BillingProfileForm';
import { Icon } from '../components/icons';
import { AssistedSetup } from '../components/GoogleSetup';
import { BRAND } from '../brand';
import { CompareTable, CycleToggle, NoShowCalculator, PlanCards, priceFor, PricingFaq, type Cycle } from '../components/pricing/Pricing';
import { useUpsell } from '../components/upsell/Upsell';
import { Button, ErrorText, Modal, PageHeader, cx } from '../components/ui';
import { api } from '../lib/api';
import { useBillingProfile, useSubscription, type CheckoutAnswer } from '../lib/billing';
import { useAuth } from '../lib/auth';
import { PLAN_ORDER, usePlan, usePlans, type PlanId, type PlanInfo } from '../lib/plans';


export default function PlansPage() {
  const plans = usePlans();
  const { plan: current, data: usage } = usePlan();
  const { user, reload } = useAuth();
  const { next, open, watch } = useUpsell();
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

  const navigate = useNavigate();
  const profile = useBillingProfile(canBuy);
  const sub = useSubscription(canBuy);
  // quem já assina vê os preços no mesmo ciclo da assinatura (mensal/anual)
  const subInterval = sub.data?.plan !== 'trial' ? sub.data?.interval : null;
  useEffect(() => {
    if (subInterval) setCycle(subInterval);
  }, [subInterval]);
  const [step, setStep] = useState<'confirm' | 'profile'>('confirm');
  const checkout = useMutation({
    mutationFn: (p: PlanInfo) => api<CheckoutAnswer>('/billing/checkout', { body: { plan: p.id, cycle } }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ['subscription'] });
      if (r.invoice && (r.action === 'checkout' || r.action === 'upgrade')) {
        navigate(`/planos/fatura/${r.invoice.id}`);
        return;
      }
      if (r.action === 'contact') return;
      setChoice(null);
      setParams({}, { replace: true });
      await qc.invalidateQueries({ queryKey: ['usage'] });
      await reload();
      setDone(r.message);
    },
  });
  const close = () => {
    setChoice(null);
    setStep('confirm');
    checkout.reset();
  };
  const go = (p: PlanInfo) => {
    if (p.priceCents > 0 && (profile.data?.missing.length ?? 1) > 0) setStep('profile');
    else checkout.mutate(p);
  };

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
        actions={next && (
          <button type="button" onClick={() => open()} className="inline-flex items-center gap-2 rounded-xl border-2 border-accent-500 px-4 py-2 text-sm font-semibold text-accent-600 hover:bg-accent-50">
            <Icon name="play" className="h-4 w-4" /> Ver o {next.name} funcionando
          </button>
        )}
      />

      {done && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">
          <Icon name="checkCircle" className="h-5 w-5" /> {done}
        </div>
      )}
      {sub.data?.openInvoiceId && (
        <button type="button" onClick={() => navigate(`/planos/fatura/${sub.data!.openInvoiceId}`)} className="flex w-full items-center justify-between rounded-xl bg-amber-50 p-4 text-left text-sm font-semibold text-amber-900 hover:bg-amber-100">
          Você tem uma fatura em aberto. Pague para liberar ou manter o plano. <Icon name="chevronRight" className="h-4 w-4" />
        </button>
      )}
      {sub.data?.pendingPlan && <div className="rounded-xl bg-zinc-100 p-4 text-sm text-zinc-700">Mudança agendada para a próxima renovação: plano {plans.data?.find((p) => p.id === sub.data!.pendingPlan)?.name} ({sub.data.pendingInterval === 'yearly' ? 'anual' : 'mensal'}).</div>}
      {!canBuy && <div className="rounded-xl bg-zinc-100 p-4 text-sm text-zinc-600">Só o dono ou um administrador da conta pode mudar o plano.</div>}

      <div className="flex justify-center"><CycleToggle cycle={cycle} onChange={setCycle} /></div>
      {plans.data && <PlanCards plans={plans.data} cycle={cycle} current={current} highlight={highlight} action={action} watch={(id) => watch(id)} />}

      <section className="space-y-3" aria-labelledby="config-por-nos">
        <h2 id="config-por-nos" className="text-xl font-bold">Configuração feita por nós</h2>
        <div className="grid gap-4 rounded-2xl border border-zinc-200 bg-surface p-5 md:grid-cols-[1.3fr_1fr]">
          <div className="space-y-2 text-sm text-zinc-700">
            <p>
              Quem tem um <b>plano pago e em dia</b> pode pedir para a equipe da <b>{BRAND.company.name}</b> configurar o <b>Google Agenda</b> da empresa. A gente faz
              junto com você, pelo WhatsApp, e deixa os agendamentos aparecendo sozinhos na sua agenda.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Criar e ligar o Google da sua empresa, sem você precisar mexer no Google Cloud.</li>
              <li>Escolher em qual agenda os horários entram.</li>
              <li>Conferir que um compromisso no Google bloqueia o horário no robô.</li>
            </ul>
            <p className="text-xs text-zinc-600">
              Prefere fazer sozinho? O passo a passo está em <Link to="/settings?aba=google" className="underline">Configurações {'>'} Google Agenda</Link>.
            </p>
          </div>
          <AssistedSetup what="o Google Agenda" />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Compare os planos</h2>
        {plans.data && <CompareTable plans={plans.data} />}
      </section>

      {pro && <NoShowCalculator plan={pro} />}

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Perguntas frequentes</h2>
        <PricingFaq />
      </section>

      <Modal open={!!choice} onClose={close} title={choice ? (step === 'profile' ? 'Dados para a fatura' : `Plano ${choice.name}`) : ''}>
        {choice && step === 'profile' && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-600">Só falta dizer em nome de quem sai a fatura do {choice.name} ({priceFor(choice, cycle).main}). É uma vez só.</p>
            <BillingProfileForm submitLabel="Continuar para o pagamento" onSaved={() => { setStep('confirm'); checkout.mutate(choice); }} />
            <Button variant="ghost" onClick={() => setStep('confirm')}>Voltar</Button>
          </div>
        )}
        {choice && step === 'confirm' && (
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
            {current !== 'trial' && rank(choice.id) > rank(current) && cycle === (sub.data?.interval ?? cycle) && (
              <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-800">Você paga só a diferença proporcional aos dias que faltam do período atual, e o {choice.name} libera na hora.</p>
            )}
            {current !== 'trial' && (rank(choice.id) < rank(current) || cycle !== (sub.data?.interval ?? cycle)) && (
              <p className="rounded-lg bg-zinc-100 p-3 text-sm text-zinc-700">A mudança vale a partir da próxima renovação. Até lá, nada muda.</p>
            )}
            {checkout.data?.action === 'contact' && <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-800">{checkout.data.message}</p>}
            <ErrorText error={checkout.error} />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={close}>Agora não</Button>
              <Button onClick={() => go(choice)} disabled={checkout.isPending || profile.isLoading} className={cx('justify-center')}>
                {checkout.isPending ? 'Gerando a fatura…' : `Continuar com o ${choice.name}`}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
