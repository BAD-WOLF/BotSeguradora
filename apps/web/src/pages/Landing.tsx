import { useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PlanShowcase } from '../components/upsell/PlanShowcase';
import { BRAND } from '../brand';
import { PublicFooter, PublicHeader } from '../components/PublicHeader';
import { cx } from '../components/ui';
import { Icon, type IconName } from '../components/icons';
import { WaText as Wa } from '../components/WaText';
import { CompareTable, CycleToggle, NoShowCalculator, PlanCards, PricingFaq, type Cycle } from '../components/pricing/Pricing';
import { usePlans } from '../lib/plans';

const SEGMENTS: [IconName, string][] = [
  ['scissors', 'Barbearias'],
  ['beauty', 'Salões e estética'],
  ['restaurant', 'Restaurantes'],
  ['health', 'Clínicas e consultórios'],
  ['insurance', 'Corretoras de seguro'],
  ['pet', 'Pet shops'],
  ['gym', 'Estúdios e academias'],
  ['wrench', 'Oficinas e serviços'],
];

const FEATURES: [IconName, string, string][] = [
  ['calendarCheck', 'Agenda que se preenche sozinha', 'O cliente escolhe serviço, profissional, dia e horário. Só aparecem horários livres — nunca marca dois no mesmo horário.'],
  ['bell', 'Lembrete que reduz faltas', 'Um dia antes, o cliente recebe um lembrete e responde 1 para confirmar ou 2 para cancelar.'],
  ['folder', 'Menu do seu jeito', 'Monte o menu do robô clicando: opções, submenus, perguntas, fotos. Sem programar nada.'],
  ['camera', 'Fotos no menu', 'Mostre a foto de cada corte, prato ou serviço. O cliente vê e escolhe pelo número.'],
  ['human', 'Você assume quando quiser', 'O cliente pediu uma pessoa? O robô para e você responde pela tela de conversas.'],
  ['calendarDays', 'Google Agenda', 'Os horários marcados aparecem na sua agenda do Google, no celular.'],
];

function PhoneDemo() {
  const msgs: [boolean, string][] = [
    [true, 'Oi! Queria cortar o cabelo amanhã'],
    [false, 'Olá, Rafael! Como posso ajudar?\n\n*1.* Agendar horário\n*2.* Meus agendamentos\n*3.* Preços'],
    [true, '1'],
    [false, 'Horários livres amanhã:\n\n*1.* 09:30\n*2.* 14:00\n*3.* 16:30'],
    [true, '2'],
    [false, 'Agendamento confirmado para amanhã às 14:00 com o João. Você vai receber um lembrete.'],
  ];
  return (
    <div className="relative mx-auto w-full max-w-[320px]">
      <div className="absolute -inset-6 -z-10 rounded-[3rem] bg-gradient-to-br from-brand-500/30 via-accent-500/25 to-transparent blur-2xl" />
      <div className="overflow-hidden rounded-[2.2rem] border-[7px] border-zinc-800 bg-chat-bg shadow-2xl">
        <div className="flex items-center gap-2 bg-[#075e54] px-4 py-3 text-white">
          <div className="grid h-8 w-8 place-items-center rounded-full bg-white/90 text-[#075e54]"><Icon name="scissors" className="h-4 w-4" /></div>
          <div>
            <div className="text-sm font-semibold">Barbearia do Zé</div>
            <div className="text-[11px] opacity-80">online</div>
          </div>
        </div>
        <div className="space-y-2 p-3">
          {msgs.map(([out, text], i) => (
            <div key={i} className={cx('story-step flex', out ? 'justify-end' : 'justify-start')} style={{ '--d': `${0.4 + i * 0.9}s` } as CSSProperties}>
              <div className={cx('max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-1.5 text-[13px] leading-snug text-zinc-900 shadow-sm', out ? 'bg-chat-out' : 'bg-chat-in')}><Wa text={text} /></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const plans = usePlans();
  const [cycle, setCycle] = useState<Cycle>('yearly');
  // vídeo de cada plano funcionando, com capítulos
  const [watching, setWatching] = useState<string | null>(null);
  const navigate = useNavigate();
  const watched = plans.data?.find((p) => p.id === watching);
  const pro = plans.data?.find((p) => p.recommended);

  return (
    <div className="min-h-full bg-zinc-50 pb-20 sm:pb-0">
      <PublicHeader />

      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-brand-50 to-zinc-50" />
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 md:grid-cols-[1.15fr_1fr] md:py-20">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-surface px-3 py-1 text-xs font-medium text-brand-700 shadow-sm ring-1 ring-brand-100">
              <span className="h-2 w-2 rounded-full bg-accent-500" /> Atendimento automático no WhatsApp
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.1] tracking-tight text-zinc-900 sm:text-5xl">
              Seu WhatsApp atendendo{' '}
              <span className="relative whitespace-nowrap text-brand-700">
                sozinho
                <svg viewBox="0 0 200 12" className="absolute -bottom-2 left-0 w-full" aria-hidden="true">
                  <path d="M2 9C50 3 150 3 198 8" fill="none" stroke="var(--color-accent-500)" strokeWidth="5" strokeLinecap="round" />
                </svg>
              </span>
              , a qualquer hora.
            </h1>
            <p className="mt-6 max-w-xl text-lg text-zinc-600">{BRAND.description}</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/register" className="rounded-xl bg-brand-solid px-6 py-3.5 text-base font-semibold text-white shadow-lg shadow-brand-500/20 hover:bg-brand-solid-hover">
                Testar grátis
              </Link>
              <Link to="/como-usar" className="rounded-xl border-2 border-accent-500 bg-surface px-6 py-3 text-base font-semibold text-accent-600 hover:bg-accent-50">
                <Icon name="book" className="mr-2 inline h-5 w-5 align-[-4px]" />Ver como usar
              </Link>
            </div>
            <p className="mt-4 text-sm text-zinc-500">Sem cartão · usa o WhatsApp que você já tem · planos a partir de R$ 49,90</p>
          </div>
          <PhoneDemo />
        </div>
      </section>

      {/* COMO FUNCIONA */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-center text-3xl font-bold tracking-tight">Pronto em 3 passos</h2>
        <p className="mt-2 text-center text-zinc-500">Sem programar, sem instalar nada no celular.</p>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {[
            ['1', 'Diga o que você oferece', 'Cadastre seus serviços, quem atende e os horários de trabalho.'],
            ['2', 'Monte o menu do robô', 'Já vem um menu pronto para o seu ramo. Mude o que quiser, clicando.'],
            ['3', 'Conecte o WhatsApp', 'Aponte a câmera do celular para o código na tela. Pronto: o robô começa a atender.'],
          ].map(([n, t, d]) => (
            <div key={n} className="rounded-2xl border border-zinc-200 bg-surface p-6">
              <div className="grid h-10 w-10 place-items-center rounded-full bg-brand-solid text-lg font-bold text-white">{n}</div>
              <h3 className="mt-4 text-lg font-semibold">{t}</h3>
              <p className="mt-1 text-zinc-600">{d}</p>
            </div>
          ))}
        </div>
        <div className="mt-8 text-center">
          <Link to="/como-usar" className="font-semibold text-accent-600 hover:underline">Veja o passo a passo com imagens →</Link>
        </div>
      </section>

      {/* ANTES x DEPOIS */}
      <section className="mx-auto max-w-6xl px-4 pb-16">
        <div className="grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl border border-zinc-200 bg-surface p-6">
            <div className="text-sm font-bold uppercase tracking-wide text-zinc-500">Sem o {BRAND.name}</div>
            <ul className="mt-4 space-y-3">
              {['Você para o atendimento para responder "tem horário?"', 'Cliente manda mensagem de noite e só recebe resposta no outro dia', 'Esqueceu de confirmar: cliente falta e a cadeira fica vazia', 'Agenda no papel, no WhatsApp e na cabeça ao mesmo tempo'].map((t) => (
                <li key={t} className="flex gap-3 text-zinc-700"><Icon name="close" className="mt-0.5 h-5 w-5 shrink-0 text-zinc-400" />{t}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-2xl border-2 border-brand-600 bg-brand-50 p-6">
            <div className="text-sm font-bold uppercase tracking-wide text-brand-700">Com o {BRAND.name}</div>
            <ul className="mt-4 space-y-3">
              {['O robô responde na hora, com os horários que estão livres', 'Atende às 23h, no domingo e no feriado', 'Lembrete automático: o cliente confirma com 1', 'Uma agenda só, que se preenche sozinha'].map((t) => (
                <li key={t} className="flex gap-3 text-zinc-800"><Icon name="checkCircle" className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" />{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* SEGMENTOS */}
      <section className="border-y border-zinc-200 bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-center text-3xl font-bold tracking-tight">Feito para quem trabalha com hora marcada</h2>
          <p className="mt-2 text-center text-zinc-500">O mesmo sistema se adapta ao seu negócio: barbeiro, mesa, consulta, vistoria…</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {SEGMENTS.map(([icon, label]) => (
              <span key={label} className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-4 py-2 text-sm font-medium">
                <Icon name={icon} className="h-4 w-4 text-brand-700" />
                {label}
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* RECURSOS */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-center text-3xl font-bold tracking-tight">Tudo o que você precisa, nada que complique</h2>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([icon, t, d]) => (
            <div key={t} className="rounded-2xl border border-zinc-200 bg-surface p-6">
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-700">
                <Icon name={icon} className="h-5 w-5" />
              </div>
              <h3 className="mt-3 font-semibold">{t}</h3>
              <p className="mt-1 text-sm text-zinc-600">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* PLANOS */}
      <section id="planos" className="scroll-mt-20 border-t border-zinc-200 bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <h2 className="text-center text-3xl font-bold tracking-tight">Planos que cabem no seu negócio</h2>
          <p className="mt-2 text-center text-zinc-500">Teste grátis com tudo do Profissional. Depois escolha o seu, e mude quando quiser.</p>
          <div className="mt-6 flex justify-center"><CycleToggle cycle={cycle} onChange={setCycle} /></div>
          {plans.data && (
            <div className="mt-10">
              <PlanCards
                plans={plans.data}
                watch={(id) => setWatching(id)}
                cycle={cycle}
                action={(p) => (
                  <Link to="/register" className={cx('block rounded-xl py-2.5 text-center text-sm font-semibold', p.recommended ? 'bg-brand-solid text-white hover:bg-brand-solid-hover' : 'border-2 border-zinc-300 hover:border-zinc-400')}>
                    {p.recommended ? 'Testar o Profissional grátis' : `Começar com o ${p.name}`}
                  </Link>
                )}
              />
            </div>
          )}
          {plans.data && (
            <div className="mt-12">
              <h3 className="mb-3 text-xl font-bold">Compare os planos</h3>
              <CompareTable plans={plans.data} />
            </div>
          )}
          <div className="mt-12">{pro && <NoShowCalculator plan={pro} />}</div>
          <div className="mt-12">
            <h3 className="mb-3 text-xl font-bold">Dúvidas sobre os planos</h3>
            <PricingFaq />
          </div>
        </div>
      </section>

      {/* PERGUNTAS */}
      <section className="mx-auto max-w-3xl px-4 py-16">
        <h2 className="text-center text-3xl font-bold tracking-tight">Perguntas comuns</h2>
        <div className="mt-8 space-y-3">
          {[
            ['Preciso de outro número de WhatsApp?', 'Não. Você conecta o WhatsApp que já usa, lendo um código na tela (igual ao WhatsApp Web). Recomendamos o WhatsApp Business.'],
            ['Preciso saber mexer em computador?', 'Não. Tudo é feito clicando, e o guia “Como usar” mostra cada passo com imagens.'],
            ['E se o cliente quiser falar com uma pessoa?', 'Ele escolhe “Falar com atendente” e o robô para de responder. Você conversa com ele pela tela de Conversas.'],
            ['Funciona no celular?', 'Sim, o painel funciona no navegador do celular e do computador, no modo claro ou escuro.'],
          ].map(([q, a]) => (
            <details key={q} className="rounded-xl border border-zinc-200 bg-surface p-4 [&_summary]:cursor-pointer">
              <summary className="font-semibold">{q}</summary>
              <p className="mt-2 text-zinc-600">{a}</p>
            </details>
          ))}
        </div>
        <div className="mt-12 rounded-3xl bg-gradient-to-br from-brand-solid to-brand-500 p-8 text-center text-white">
          <h3 className="text-2xl font-bold">Deixe o WhatsApp trabalhar por você</h3>
          <p className="mt-2 opacity-90">Crie sua conta e veja seu robô funcionando em minutos.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link to="/register" className="rounded-xl bg-white px-6 py-3 font-semibold text-[#0f4c52] hover:bg-zinc-100">Testar grátis</Link>
            <Link to="/como-usar" className="rounded-xl border-2 border-white px-6 py-3 font-semibold text-white hover:bg-white/10"><Icon name="book" className="mr-2 inline h-5 w-5 align-[-4px]" />Como usar</Link>
          </div>
        </div>
      </section>

      {watched && <PlanShowcase plan={watched} onClose={() => setWatching(null)} onChoose={() => navigate('/register')} />}
      <PublicFooter />
      {/* celular: chamada sempre à mão */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex gap-2 border-t border-zinc-200 bg-surface/95 p-3 backdrop-blur sm:hidden">
        <Link to="/register" className="flex-1 rounded-xl bg-brand-solid py-3 text-center text-sm font-semibold text-white">Testar grátis</Link>
        <a href="#planos" className="rounded-xl border-2 border-zinc-300 px-4 py-3 text-sm font-semibold">Planos</a>
      </div>
    </div>
  );
}
