import { useState, type ReactNode } from 'react';
import { BRAND } from '../../brand';
import { brl, type PlanId, type PlanInfo } from '../../lib/plans';
import { Icon } from '../icons';
import { cx } from '../ui';

export type Cycle = 'monthly' | 'yearly';

const n = (v: number) => v.toLocaleString('pt-BR');

/** O que cada plano acrescenta ao anterior ("Tudo do X, mais:"), em linguagem de dono de negócio. */
function adds(p: PlanInfo, prev?: PlanInfo): string[] {
  const out: string[] = [];
  if (!prev) {
    out.push('Robô que atende e marca horário sozinho', 'Só mostra horários livres, nunca marca dois no mesmo', 'Perguntas antes de confirmar, guardadas no agendamento', 'Painel de conversas: você assume quando quiser');
  }
  if (p.images && !prev?.images) out.push('Fotos no menu e nos serviços');
  if (p.reminders && !prev?.reminders) out.push('Lembrete automático com confirmação');
  if (p.googleCalendar && !prev?.googleCalendar) out.push('Google Agenda');
  if (p.forms && !prev?.forms) out.push('Formulários com respostas no painel');
  if (p.instances > (prev?.instances ?? 0) && prev) out.push(`Até ${n(p.instances)} números de WhatsApp`);
  if (prev && prev.instances === 1 && p.instances > 1) out.push('Um robô diferente para cada número');
  if (prev && p.users > prev.users && p.users >= 5) out.push(`Login para ${n(p.users)} pessoas da equipe`);
  if (p.apiAccess && !prev?.apiAccess) out.push('API e webhooks para o seu sistema');
  return out;
}

function limits(p: PlanInfo) {
  return [
    `${n(p.instances)} ${p.instances === 1 ? 'número' : 'números'} de WhatsApp`,
    `${n(p.resources)} ${p.resources === 1 ? 'profissional' : 'profissionais'} na agenda`,
    `${n(p.monthlyMessages)} mensagens do robô por mês`,
    `${n(p.users)} ${p.users === 1 ? 'acesso' : 'acessos'} ao painel`,
  ];
}

/** quanto o plano custa a mais que o de baixo, por mês (no anual, a diferença da mensalidade equivalente) */
export function stepCents(lo: PlanInfo, hi: PlanInfo, cycle: Cycle) {
  return cycle === 'monthly' ? hi.priceCents - lo.priceCents : Math.round((hi.yearlyCents - lo.yearlyCents) / 12);
}

export function priceFor(p: PlanInfo, cycle: Cycle) {
  if (!p.priceCents) return { main: 'Sob consulta', sub: '' };
  if (cycle === 'monthly') return { main: brl(p.priceCents), sub: 'por mês' };
  return { main: brl(Math.round(p.yearlyCents / 12)), sub: `por mês, cobrado ${brl(p.yearlyCents)} por ano` };
}

export function CycleToggle({ cycle, onChange }: { cycle: Cycle; onChange: (c: Cycle) => void }) {
  return (
    <div role="radiogroup" aria-label="Forma de pagamento" className="inline-flex items-center rounded-full border border-zinc-200 bg-surface p-1 text-sm font-semibold">
      {(['monthly', 'yearly'] as const).map((c) => (
        <button key={c} type="button" role="radio" aria-checked={cycle === c} onClick={() => onChange(c)} className={cx('flex items-center gap-2 rounded-full px-4 py-2', cycle === c ? 'bg-brand-solid text-white' : 'text-zinc-600 hover:text-zinc-900')}>
          {c === 'monthly' ? 'Mensal' : 'Anual'}
          {c === 'yearly' && <span className={cx('rounded-full px-2 py-0.5 text-xs', cycle === c ? 'bg-black/25' : 'bg-accent-50 text-accent-600')}>2 meses grátis</span>}
        </button>
      ))}
    </div>
  );
}

/**
 * Cards dos planos. `action` decide o botão de cada card (site público x painel).
 */
export function PlanCards({ plans, cycle, current, highlight, action, watch }: { plans: PlanInfo[]; cycle: Cycle; current?: PlanId; highlight?: PlanId; action: (p: PlanInfo) => ReactNode; watch?: (plan: PlanId) => void }) {
  const paid = plans.filter((p) => p.priceCents > 0);
  const top = paid[paid.length - 1];
  return (
    <div>
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {paid.map((p, i) => {
          const prev = paid[i - 1];
          const price = priceFor(p, cycle);
          const isRec = !!p.recommended;
          const focus = highlight === p.id;
          return (
            <div
              key={p.id}
              data-testid={`plano-${p.id}`}
              className={cx(
                'relative flex flex-col rounded-2xl border bg-surface p-6',
                isRec ? 'border-brand-600 shadow-lg ring-2 ring-brand-100 xl:-translate-y-2' : 'border-zinc-200',
                focus && 'ring-4 ring-accent-500/50',
                // no celular, o recomendado vem primeiro
                isRec ? 'order-first sm:order-none' : '',
              )}
            >
              {isRec && <span className="absolute -top-3 left-6 rounded-full bg-brand-solid px-3 py-1 text-xs font-bold text-white">Recomendado</span>}
              {current === p.id && <span className="absolute -top-3 right-6 rounded-full bg-zinc-900 px-3 py-1 text-xs font-bold text-zinc-50">Seu plano</span>}
              <div className="text-lg font-bold">{p.name}</div>
              <p className="mt-1 min-h-[2.5rem] text-sm text-zinc-600">{p.audience}</p>
              {watch && (
                <button type="button" onClick={() => watch(p.id)} className="mt-2 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-brand-700 hover:underline">
                  <Icon name="play" className="h-4 w-4" /> Ver funcionando<span className="sr-only">: plano {p.name}</span>
                </button>
              )}
              <div className="mt-4">
                <span className="text-4xl font-extrabold tracking-tight">{price.main}</span>
                <div className="mt-1 text-xs text-zinc-500">{price.sub}</div>
                {prev && (
                  <div className="mt-2 inline-block max-w-full rounded-full bg-accent-50 px-2.5 py-1 text-xs font-semibold text-accent-600" data-testid={`diferenca-${p.id}`}>
                    Só {brl(stepCents(prev, p, cycle))} a mais por mês<span className="sr-only"> que o {prev.name}</span>
                  </div>
                )}
              </div>
              <div className="mt-5">{action(p)}</div>
              <div className="mt-6 text-xs font-semibold uppercase tracking-wide text-zinc-500">{prev ? `Tudo do ${prev.name}, mais:` : 'Para começar:'}</div>
              <ul className="mt-2 space-y-2 text-sm">
                {adds(p, prev).map((t) => (
                  <li key={t} className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />{t}</li>
                ))}
              </ul>
              <ul className="mt-4 space-y-1.5 border-t border-zinc-100 pt-4 text-sm text-zinc-600">
                {limits(p).map((t) => <li key={t}>{t}</li>)}
              </ul>
            </div>
          );
        })}
      </div>
      {top && (
        <div className="mt-5 flex flex-col items-start justify-between gap-4 rounded-2xl border border-zinc-200 bg-surface p-6 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2 text-lg font-bold"><Icon name="building" className="h-5 w-5 text-brand-700" /> Precisa de mais que o {top.name}?</div>
            <p className="mt-1 text-sm text-zinc-600">Mais números de WhatsApp, mais mensagens ou uma rede inteira de unidades: a {BRAND.company.name} monta um plano com você.</p>
          </div>
          <a
            href={`https://wa.me/${BRAND.company.whatsapp}?text=${encodeURIComponent(`Olá! Preciso de mais que o plano ${top.name} do ${BRAND.name}.`)}`}
            target="_blank"
            rel="noopener"
            className="shrink-0 rounded-xl border-2 border-zinc-300 px-5 py-2.5 text-sm font-semibold hover:border-zinc-400"
          >
            Falar com a {BRAND.company.name}
          </a>
        </div>
      )}
    </div>
  );
}

type Row = [string, (p: PlanInfo) => string | boolean];
const GROUPS: [string, Row[]][] = [
  ['Atendimento', [
    ['Números de WhatsApp', (p) => n(p.instances)],
    ['Mensagens do robô por mês', (p) => n(p.monthlyMessages)],
    ['Robôs (menus) diferentes', (p) => n(p.flows)],
    ['Painel de conversas', () => true],
  ]],
  ['Agenda', [
    ['Profissionais / mesas / salas', (p) => n(p.resources)],
    ['Lembrete com confirmação 1/2', (p) => p.reminders],
    ['Google Agenda', (p) => p.googleCalendar],
  ]],
  ['Conteúdo do robô', [
    ['Fotos no menu e nos serviços', (p) => p.images],
    ['Formulários (perguntas e respostas)', (p) => p.forms],
    ['Espaço para fotos', (p) => (p.storageMb >= 1000 ? `${n(p.storageMb / 1000)} GB` : `${n(p.storageMb)} MB`)],
  ]],
  ['Equipe e integrações', [
    ['Acessos ao painel', (p) => n(p.users)],
    ['API para programadores', (p) => p.apiAccess],
    ['Webhooks', (p) => p.webhooks],
  ]],
];

/** Tabela comparativa: aberta por padrão, rola de lado no celular. */
export function CompareTable({ plans }: { plans: PlanInfo[] }) {
  const cols = plans.filter((p) => p.priceCents > 0);
  return (
    // 5 colunas não cabem no celular: a tabela rola de lado dentro do quadro, e o quadro prende tudo (contain) para nada vazar da tela
    <div className="w-full max-w-full overflow-x-auto rounded-2xl border border-zinc-200 bg-surface [contain:inline-size_paint]" tabIndex={0} role="region" aria-label="Comparação dos planos">
      <table className="w-full text-xs sm:min-w-[620px] sm:text-sm">
        <caption className="sr-only">Comparação dos planos</caption>
        <thead>
          <tr className="border-b border-zinc-200">
            <th scope="col" className="p-2 text-left font-semibold text-zinc-500 sm:p-4">Recurso</th>
            {cols.map((p) => <th key={p.id} scope="col" className={cx('p-2 text-center font-bold sm:p-4', p.recommended && 'bg-brand-50 text-brand-900')}>{p.name}</th>)}
          </tr>
        </thead>
        {GROUPS.map(([g, rows]) => (
          <tbody key={g}>
            <tr><th colSpan={cols.length + 1} scope="colgroup" className="bg-zinc-50 px-2 py-2 text-left sm:px-4 text-xs font-bold uppercase tracking-wide text-zinc-500">{g}</th></tr>
            {rows.map(([label, get]) => (
              <tr key={label} className="border-t border-zinc-100">
                <th scope="row" className="p-2 text-left font-normal sm:p-3 sm:pl-4">{label}</th>
                {cols.map((p) => {
                  const v = get(p);
                  return (
                    <td key={p.id} className={cx('p-2 text-center sm:p-3', p.recommended && 'bg-brand-50/50')}>
                      {v === true ? <><Icon name="check" className="mx-auto h-5 w-5 text-brand-700" /><span className="sr-only">Incluso</span></> : v === false ? <><span className="text-zinc-300" aria-hidden="true">—</span><span className="sr-only">Não incluso</span></> : <span className="font-semibold">{v}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

const FAQ: [string, string][] = [
  ['Preciso de cartão para testar?', 'Não. Você cria a conta com seu Gmail e testa grátis, com os recursos do Profissional, antes de escolher um plano.'],
  ['Posso mudar de plano depois?', 'Pode, quando quiser, aqui mesmo no painel. Subindo de plano, os recursos novos ficam disponíveis na hora.'],
  ['E se eu descer para um plano menor?', 'O robô continua atendendo. O que não faz parte do plano novo para de funcionar: por exemplo, as fotos deixam de ir (o menu segue em texto) e os lembretes param.'],
  ['O que acontece se acabarem as mensagens do mês?', 'O robô pausa as respostas automáticas até o mês virar ou até você mudar de plano. Você continua respondendo pelo painel normalmente.'],
  ['Funciona com o meu WhatsApp normal?', 'Sim. Funciona com o WhatsApp comum ou o Business: você lê um código QR com o celular, como no WhatsApp Web.'],
  ['Tem fidelidade?', 'Não. No mensal, você cancela quando quiser. No anual, você paga 10 meses e usa 12.'],
];

export function PricingFaq() {
  return (
    <div className="divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-surface">
      {FAQ.map(([q, a]) => (
        <details key={q} className="group p-5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
            {q}
            <Icon name="down" className="h-4 w-4 shrink-0 text-zinc-400 transition group-open:rotate-180" />
          </summary>
          <p className="mt-2 text-sm text-zinc-600">{a}</p>
        </details>
      ))}
    </div>
  );
}

/**
 * Calculadora honesta: só faz a conta com os números que a pessoa coloca.
 * Mostra quanto as faltas custam e quantas faltas evitadas pagam o plano.
 */
export function NoShowCalculator({ plan }: { plan?: PlanInfo }) {
  const [misses, setMisses] = useState(3);
  const [ticket, setTicket] = useState(50);
  const monthly = Math.round(misses * ticket * 4.3);
  const priceCents = plan?.priceCents ?? 0;
  const breakEven = priceCents && ticket ? Math.ceil(priceCents / 100 / ticket) : 0;
  return (
    <div className="grid gap-6 rounded-2xl border border-zinc-200 bg-surface p-6 lg:grid-cols-2">
      <div className="space-y-5">
        <div className="flex items-center gap-2 text-lg font-bold"><Icon name="calculator" className="h-5 w-5 text-brand-700" /> Quanto as faltas custam para você?</div>
        <label className="block">
          <span className="flex justify-between text-sm"><span>Clientes que faltam por semana</span><b>{misses}</b></span>
          <input type="range" min={0} max={20} value={misses} onChange={(e) => setMisses(Number(e.target.value))} className="mt-2 w-full accent-[var(--color-brand-600)]" aria-label="Clientes que faltam por semana" />
        </label>
        <label className="block">
          <span className="flex justify-between text-sm"><span>Valor médio de um atendimento</span><b>{brl(ticket * 100)}</b></span>
          <input type="range" min={10} max={400} step={5} value={ticket} onChange={(e) => setTicket(Number(e.target.value))} className="mt-2 w-full accent-[var(--color-brand-600)]" aria-label="Valor médio de um atendimento" />
        </label>
      </div>
      <div className="flex flex-col justify-center rounded-xl bg-zinc-50 p-5">
        <div className="text-sm text-zinc-600">Você deixa de receber, por mês, cerca de</div>
        <div className="text-4xl font-extrabold tracking-tight text-accent-600">{brl(monthly * 100)}</div>
        {plan && breakEven > 0 && (
          <p className="mt-3 text-sm text-zinc-700">
            O {plan.name} custa {brl(plan.priceCents)} por mês. Basta o lembrete evitar <b>{breakEven} {breakEven === 1 ? 'falta' : 'faltas'} no mês</b> para ele se pagar.
          </p>
        )}
        <p className="mt-2 text-xs text-zinc-500">Conta feita só com os números acima (4,3 semanas por mês).</p>
      </div>
    </div>
  );
}
