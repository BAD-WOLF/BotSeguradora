import { MadeBy } from '../components/MadeBy';
import { DurationPicker } from '../components/DurationPicker';
import { durationOk, type DurationValue } from '../lib/duration';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BRAND } from '../brand';
import { TestChat } from '../components/builder/Phone';
import { HoursEditor } from '../components/HoursEditor';
import { Icon } from '../components/icons';
import { Button, ErrorText, Field, Input, Select, Textarea } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { BuilderFlow } from '../lib/builder';
import type { Availability, Flow, FlowSummary } from '../lib/types';

interface Suggestion {
  done: boolean;
  segment: string;
  resourceLabel: string;
  address: string;
  openingHours: Availability[];
  services: (DurationValue & { name: string; priceCents: number | null })[];
  people: string[];
  maxPeople: number;
}

const toReais = (c: number | null) => (c == null ? '' : (c / 100).toFixed(2).replace('.', ','));
const toCents = (s: string): number | null => {
  const n = Number(s.replace(/[^\d,.]/g, '').replace(/\.(?=\d{3})/g, '').replace(',', '.'));
  return s.trim() === '' || Number.isNaN(n) ? null : Math.round(n * 100);
};

const STEPS = ['Onde e quando', 'Serviços', 'Quem atende', 'Pronto'];

/**
 * Primeiro acesso de quem é dono ou administrador: em vez de ler um guia, configura a empresa em 3 telas e já vê o
 * robô marcando um horário. Tudo vem sugerido pelo ramo escolhido no cadastro; a pessoa só confere e ajusta.
 */
export default function OnboardingPage() {
  const { user, tenant, reload } = useAuth();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['onboarding'], queryFn: () => api<Suggestion>('/onboarding') });
  const [step, setStep] = useState(0);
  const [address, setAddress] = useState('');
  const [hours, setHours] = useState<Availability[]>([]);
  const [services, setServices] = useState<(DurationValue & { name: string; price: string })[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!q.data) return;
    setAddress(q.data.address);
    setHours(q.data.openingHours);
    setServices(q.data.services.map((s) => ({ name: s.name, durationMode: s.durationMode ?? 'fixed', durationMin: s.durationMin, durationMaxMin: s.durationMaxMin ?? null, price: toReais(s.priceCents) })));
    setPeople(q.data.people.length ? q.data.people : ['']);
  }, [q.data]);

  // a cada passo, o foco vai para o título: quem usa leitor de tela ouve onde está
  const ready = !!q.data;
  useEffect(() => {
    heading.current?.focus();
  }, [step, ready]);

  const save = useMutation({
    mutationFn: () =>
      api('/onboarding', {
        body: {
          address,
          openingHours: hours,
          services: services.filter((s) => s.name.trim()).map((s) => ({ name: s.name.trim(), durationMode: s.durationMode, durationMin: s.durationMin, durationMaxMin: s.durationMaxMin, priceCents: toCents(s.price) })),
          people: people.map((p) => p.trim()).filter(Boolean),
        },
      }),
    onSuccess: () => setStep(3),
  });
  const flow = useQuery({
    enabled: step === 3,
    queryKey: ['onboarding-flow'],
    queryFn: async () => {
      const list = await api<FlowSummary[]>('/flows');
      if (!list[0]) return null;
      const f = await api<Flow>(`/flows/${list[0].id}`);
      try {
        const parsed = JSON.parse(f.source) as BuilderFlow;
        return parsed.kind === 'menu-tree' ? parsed : null;
      } catch {
        return null;
      }
    },
  });
  const finish = useMutation({
    mutationFn: () => api('/auth/guide-seen', { method: 'POST' }),
    onSuccess: async (_r, to: string) => {
      await reload();
      navigate(to);
    },
  });

  const label = q.data?.resourceLabel ?? 'Profissional';
  const firstName = user?.name.split(' ')[0] ?? '';
  const openDays = new Set(hours.map((h) => h.weekday)).size;
  const validHours = openDays > 0 && hours.every((h) => h.end > h.start);
  const namedServices = services.filter((s) => s.name.trim()).length;
  const durationsOk = services.every(durationOk);
  const namedPeople = people.filter((p) => p.trim()).length;
  const tooMany = q.data ? namedPeople > q.data.maxPeople : false;

  if (q.isLoading || !q.data) return <div className="grid min-h-full place-items-center text-zinc-500">Preparando as sugestões…</div>;

  return (
    <div className="min-h-full bg-zinc-50 px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center justify-between gap-3">
          <span className="text-lg font-bold">{BRAND.name}</span>
          {step < 3 && (
            <button type="button" className="text-sm text-zinc-600 underline" onClick={() => finish.mutate('/')}>
              Configurar depois
            </button>
          )}
        </div>

        <ol className="mb-6 grid grid-cols-4 gap-2" aria-label="Etapas">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? 'step' : undefined} className="text-xs sm:text-sm">
              <div className={`mb-1 h-1.5 rounded-full ${i <= step ? 'bg-brand-600' : 'bg-zinc-300'}`} />
              <span className={i === step ? 'font-semibold text-zinc-900' : 'text-zinc-600'}>
                {i < step && <span className="sr-only">Concluído: </span>}
                {s}
              </span>
            </li>
          ))}
        </ol>

        <section className="rounded-2xl border border-zinc-200 bg-surface p-5 shadow-sm sm:p-8">
          {step === 0 && (
            <>
              <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold outline-none">
                {firstName ? `Oi, ${firstName}!` : 'Oi!'} Vamos deixar o robô da {tenant?.name ?? 'sua empresa'} pronto
              </h1>
              <p className="mt-2 text-zinc-600">São 3 telas rápidas. Já deixamos tudo sugerido para o seu ramo: é só conferir e ajustar.</p>
              <div className="mt-6 space-y-5">
                <Field label="Endereço" hint="Rua, número e bairro. O robô manda para quem perguntar onde fica.">
                  <Textarea rows={2} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Ex.: Rua das Flores, 120 - Centro, Salvador" autoComplete="street-address" />
                </Field>
                <div>
                  <p className="mb-2 text-sm font-medium">Horário de funcionamento</p>
                  <p className="mb-3 text-sm text-zinc-600">O robô só oferece horários dentro dele, e responde a quem perguntar quando você abre.</p>
                  <HoursEditor value={hours} onChange={setHours} />
                  {!validHours && <p className="mt-2 text-sm text-red-700">Deixe pelo menos um dia aberto, com o horário de abrir antes do de fechar.</p>}
                </div>
              </div>
              <Nav onNext={() => setStep(1)} nextDisabled={!validHours} />
            </>
          )}

          {step === 1 && (
            <>
              <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold outline-none">
                O que os clientes podem agendar?
              </h1>
              <p className="mt-2 text-zinc-600">São sugestões: troque os nomes, a duração e os preços pelos seus. A duração pode ser fixa, de tanto a tanto ou nenhuma. Sem preço, o robô não mostra valor.</p>
              <ul className="mt-6 space-y-3">
                {services.map((s, i) => (
                  <li key={i} className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-3 rounded-lg border border-zinc-200 p-3 sm:grid-cols-[1.4fr_1.8fr_0.9fr_auto] sm:items-start">
                    <Field label="Serviço">
                      <Input value={s.name} onChange={(e) => setServices(services.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Ex.: Corte" />
                    </Field>
                    <button
                      type="button"
                      className="self-start text-sm text-red-700 underline sm:order-last sm:self-end sm:pb-2.5"
                      aria-label={`Remover ${s.name || 'este serviço'}`}
                      onClick={() => setServices(services.filter((_, j) => j !== i))}
                    >
                      remover
                    </button>
                    <DurationPicker
                      name={s.name}
                      value={s}
                      onChange={(d) => setServices(services.map((x, j) => (j === i ? { ...x, ...d } : x)))}
                    />
                    <Field label="Preço (R$)">
                      <Input inputMode="decimal" value={s.price} onChange={(e) => setServices(services.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} placeholder="sem preço" />
                    </Field>
                  </li>
                ))}
              </ul>
              <Button variant="secondary" className="mt-3" onClick={() => setServices([...services, { name: '', durationMode: 'fixed', durationMin: 30, durationMaxMin: null, price: '' }])}>
                + Adicionar serviço
              </Button>
              {namedServices === 0 && <p className="mt-2 text-sm text-red-700">Cadastre pelo menos um serviço: sem ele o robô não consegue agendar.</p>}
              <Nav onBack={() => setStep(0)} onNext={() => setStep(2)} nextDisabled={namedServices === 0 || !durationsOk} />
            </>
          )}

          {step === 2 && (
            <>
              <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold outline-none">
                Quem atende?
              </h1>
              <p className="mt-2 text-zinc-600">
                Cada nome tem a sua agenda. Todos começam no horário de funcionamento; depois dá para mudar o de cada um em <b>Serviços e equipe</b>.
              </p>
              <ul className="mt-6 space-y-3">
                {people.map((p, i) => (
                  <li key={i} className="flex items-end gap-2">
                    <div className="flex-1">
                      <Field label={`${label} ${people.length > 1 ? i + 1 : ''}`.trim()}>
                        <Input value={p} onChange={(e) => setPeople(people.map((x, j) => (j === i ? e.target.value : x)))} placeholder="Nome" />
                      </Field>
                    </div>
                    {people.length > 1 && (
                      <button type="button" className="pb-2.5 text-sm text-red-700 underline" aria-label={`Remover ${p || 'este nome'}`} onClick={() => setPeople(people.filter((_, j) => j !== i))}>
                        remover
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <Button variant="secondary" className="mt-3" onClick={() => setPeople([...people, ''])} disabled={people.length >= q.data.maxPeople}>
                + Adicionar outra pessoa
              </Button>
              {tooMany && <p className="mt-2 text-sm text-red-700">O seu plano permite até {q.data.maxPeople}.</p>}
              {namedPeople === 0 && <p className="mt-2 text-sm text-red-700">Informe pelo menos um nome.</p>}
              <ErrorText error={save.error} />
              <Nav onBack={() => setStep(1)} onNext={() => save.mutate()} nextDisabled={namedPeople === 0 || tooMany || save.isPending} nextLabel={save.isPending ? 'Salvando…' : 'Salvar e testar o robô'} />
            </>
          )}

          {step === 3 && (
            <>
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-100 text-emerald-800" aria-hidden>
                  <Icon name="check" className="h-5 w-5" />
                </span>
                <div>
                  <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold outline-none">
                    Seu robô já marca horários!
                  </h1>
                  <p className="mt-1 text-zinc-600">
                    Teste agora como se fosse um cliente: mande <b>oi</b> e escolha <b>1</b> para agendar. É só um teste: nada fica marcado.
                  </p>
                </div>
              </div>
              <div className="mt-6">{flow.data ? <TestChat flow={flow.data} business={tenant?.name ?? ''} version={0} /> : <p className="text-sm text-zinc-500">Carregando o teste…</p>}</div>
              <div className="mt-6 flex flex-col gap-3 rounded-xl bg-brand-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-zinc-800">
                  <b>Último passo:</b> conecte o WhatsApp da {tenant?.name ?? 'empresa'} para o robô começar a responder os clientes de verdade.
                </p>
                <div className="flex shrink-0 gap-2">
                  <Button variant="secondary" onClick={() => finish.mutate('/')} disabled={finish.isPending}>
                    Ir para o painel
                  </Button>
                  <Button onClick={() => finish.mutate('/connections')} disabled={finish.isPending}>
                    Conectar meu WhatsApp
                  </Button>
                </div>
              </div>
            </>
          )}
        </section>
        <MadeBy variant="compact" className="mt-6 text-center" />
      </div>
    </div>
  );
}

function Nav({ onBack, onNext, nextDisabled, nextLabel = 'Continuar' }: { onBack?: () => void; onNext: () => void; nextDisabled?: boolean; nextLabel?: string }) {
  return (
    <div className="mt-8 flex items-center justify-between gap-3">
      {onBack ? (
        <Button variant="ghost" onClick={onBack}>
          Voltar
        </Button>
      ) : (
        <span />
      )}
      <Button onClick={onNext} disabled={nextDisabled}>
        {nextLabel}
      </Button>
    </div>
  );
}
