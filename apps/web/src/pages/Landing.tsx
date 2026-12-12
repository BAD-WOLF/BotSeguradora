import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BRAND } from '../brand';
import { PublicFooter, PublicHeader } from '../components/PublicHeader';
import { cx } from '../components/ui';
import { Icon, type IconName } from '../components/icons';
import { WaText as Wa } from '../components/WaText';
import { api, brl } from '../lib/api';

interface Plan { id: string; name: string; priceCents: number; instances: number; resources: number; monthlyMessages: number; apiAccess: boolean }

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
      <div className="absolute -inset-6 -z-10 rounded-[3rem] bg-gradient-to-br from-brand-500/30 via-accent-500/20 to-transparent blur-2xl" />
      <div className="overflow-hidden rounded-[2.2rem] border-[7px] border-zinc-800 bg-chat-bg shadow-2xl">
        <div className="flex items-center gap-2 bg-[#075e54] px-4 py-3 text-white">
          <img src="/favicon.svg" alt="" className="h-8 w-8 rounded-full bg-white p-0.5" />
          <div>
            <div className="text-sm font-semibold">Barbearia do Zé</div>
            <div className="text-[11px] opacity-80">online</div>
          </div>
        </div>
        <div className="space-y-2 p-3">
          {msgs.map(([out, text], i) => (
            <div key={i} className={cx('flex', out ? 'justify-end' : 'justify-start')}>
              <div className={cx('max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-1.5 text-[13px] leading-snug text-zinc-900 shadow-sm', out ? 'bg-chat-out' : 'bg-chat-in')}><Wa text={text} /></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const plans = useQuery({ queryKey: ['plans-public'], queryFn: () => api<Plan[]>('/billing/plans') });

  return (
    <div className="min-h-full bg-zinc-50">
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
              Seu WhatsApp marcando horário{' '}
              <span className="relative whitespace-nowrap text-brand-700">
                sozinho
                <svg viewBox="0 0 200 12" className="absolute -bottom-2 left-0 w-full" aria-hidden="true">
                  <path d="M2 9C50 3 150 3 198 8" fill="none" stroke="var(--color-accent-500)" strokeWidth="5" strokeLinecap="round" />
                </svg>
              </span>
              .
            </h1>
            <p className="mt-6 max-w-xl text-lg text-zinc-600">{BRAND.description}</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/register" className="rounded-xl bg-brand-solid px-6 py-3.5 text-base font-semibold text-white shadow-lg shadow-brand-500/20 hover:bg-brand-solid-hover">
                Começar grátis
              </Link>
              <Link to="/como-usar" className="rounded-xl border-2 border-accent-500 bg-surface px-6 py-3 text-base font-semibold text-accent-600 hover:bg-accent-500 hover:text-white">
                <Icon name="book" className="mr-2 inline h-5 w-5 align-[-4px]" />Ver como usar
              </Link>
            </div>
            <p className="mt-4 text-sm text-zinc-500">Teste grátis · sem cartão · usa o WhatsApp que você já tem</p>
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
      {(plans.data?.length ?? 0) > 0 && (
        <section className="border-t border-zinc-200 bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-16">
            <h2 className="text-center text-3xl font-bold tracking-tight">Planos simples</h2>
            <p className="mt-2 text-center text-zinc-500">Comece grátis. Mude de plano quando quiser.</p>
            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {plans.data!
                .filter((p) => p.id !== 'trial')
                .map((p) => (
                  <div key={p.id} className={cx('flex flex-col rounded-2xl border p-6', p.id === 'pro' ? 'border-brand-600 ring-4 ring-brand-100' : 'border-zinc-200')}>
                    {p.id === 'pro' && <span className="mb-2 self-start rounded-full bg-accent-500 px-2.5 py-0.5 text-xs font-semibold text-white">Mais escolhido</span>}
                    <div className="text-lg font-semibold">{p.name}</div>
                    <div className="my-3 text-3xl font-extrabold">
                      {p.priceCents ? brl(p.priceCents) : 'Sob consulta'}
                      {p.priceCents ? <span className="text-sm font-normal text-zinc-500">/mês</span> : null}
                    </div>
                    <ul className="flex-1 space-y-1.5 text-sm text-zinc-600">
                      <li className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />{p.instances >= 1000 ? 'Números de WhatsApp à vontade' : `${p.instances} ${p.instances === 1 ? 'número' : 'números'} de WhatsApp`}</li>
                      <li className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />{p.resources >= 1000 ? 'Profissionais à vontade' : `Até ${p.resources} profissionais`}</li>
                      <li className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />{p.monthlyMessages >= 1_000_000 ? 'Mensagens à vontade' : `${p.monthlyMessages.toLocaleString('pt-BR')} mensagens/mês`}</li>
                      <li className={cx('flex gap-2', !p.apiAccess && 'text-zinc-400')}><Icon name={p.apiAccess ? 'check' : 'close'} className={cx('mt-0.5 h-4 w-4 shrink-0', p.apiAccess && 'text-brand-700')} />{p.apiAccess ? 'API e integrações' : 'Sem API'}</li>
                    </ul>
                    <Link to="/register" className="mt-5 rounded-lg border border-zinc-300 py-2 text-center text-sm font-semibold hover:bg-zinc-100">
                      Testar grátis
                    </Link>
                  </div>
                ))}
            </div>
          </div>
        </section>
      )}

      {/* PERGUNTAS */}
      <section className="mx-auto max-w-3xl px-4 py-16">
        <h2 className="text-center text-3xl font-bold tracking-tight">Perguntas comuns</h2>
        <div className="mt-8 space-y-3">
          {[
            ['Preciso de outro número de WhatsApp?', 'Não. Você conecta o WhatsApp que já usa, lendo um código na tela (igual ao WhatsApp Web). Recomendamos o WhatsApp Business.'],
            ['Preciso saber mexer em computador?', 'Não. Tudo é feito clicando, e o guia “Como usar” mostra cada passo com imagens.'],
            ['E se o cliente quiser falar com uma pessoa?', 'Ele escolhe “Falar com atendente” e o robô para de responder. Você conversa com ele pela tela de Conversas.'],
            ['Funciona no celular?', 'Sim, o painel funciona no navegador do celular e do computador, no modo claro ou escuro.'],
            ['Posso cancelar quando quiser?', 'Sim, sem multa.'],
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
            <Link to="/register" className="rounded-xl bg-white px-6 py-3 font-semibold text-[#0f766e] hover:bg-zinc-100">Começar grátis</Link>
            <Link to="/como-usar" className="rounded-xl border-2 border-white px-6 py-3 font-semibold text-white hover:bg-white/10"><Icon name="book" className="mr-2 inline h-5 w-5 align-[-4px]" />Como usar</Link>
          </div>
        </div>
      </section>

      <PublicFooter />
    </div>
  );
}
