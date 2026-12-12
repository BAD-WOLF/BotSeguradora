import type { CSSProperties, ReactNode } from 'react';
import { Icon, type IconName } from '../icons';
import { LogoMark } from '../Logo';
import { WaText } from '../WaText';
import { cx } from '../ui';

/**
 * Cenas animadas das histórias de upgrade. Cada uma é um "vídeo" curto, feito com
 * CSS (leve, nítido em qualquer tela, respeita modo escuro e "reduzir movimento").
 * Os nomes e números são exemplos, e a cena diz isso.
 */

const at = (s: number) => ({ '--d': `${s}s` }) as CSSProperties;

function Phone({ title, children, dark }: { title: string; children: ReactNode; dark?: boolean }) {
  return (
    <div className="mx-auto w-[260px] overflow-hidden rounded-[2rem] border-[7px] border-zinc-900 bg-[#efeae2] shadow-2xl sm:w-[280px]">
      <div className="flex items-center gap-2 bg-[#075e54] px-3 py-2.5 text-white">
        <div className="grid h-7 w-7 place-items-center rounded-full bg-white/90 text-[#075e54]"><Icon name="store" className="h-4 w-4" /></div>
        <div className="text-[13px] font-semibold leading-tight">{title}<div className="text-[10px] font-normal opacity-80">online</div></div>
      </div>
      <div className={cx('flex h-[330px] flex-col justify-end gap-1.5 p-2.5 text-[12.5px] leading-snug text-zinc-900', dark && 'bg-zinc-900')}>{children}</div>
    </div>
  );
}

function In({ d, children }: { d: number; children: ReactNode }) {
  return <div className="story-step max-w-[85%] shrink-0 self-start whitespace-pre-line rounded-lg rounded-tl-none bg-white px-2.5 py-1.5 shadow-sm" style={at(d)}>{children}</div>;
}
function Out({ d, children }: { d: number; children: ReactNode }) {
  return <div className="story-step max-w-[85%] shrink-0 self-end whitespace-pre-line rounded-lg rounded-tr-none bg-[#d9fdd3] px-2.5 py-1.5 shadow-sm" style={at(d)}>{children}</div>;
}
function Bot({ d, text }: { d: number; text: string }) {
  return <In d={d}><WaText text={text} /></In>;
}

/** "foto" ilustrativa: ícone sobre um degradê (as fotos reais são as do próprio cliente) */
function Photo({ d, icon, tone, caption }: { d: number; icon: IconName; tone: string; caption: string }) {
  return (
    <div className="story-step w-[78%] shrink-0 self-start overflow-hidden rounded-lg rounded-tl-none bg-white p-1 shadow-sm" style={at(d)}>
      <div className={cx('grid h-[52px] place-items-center rounded-md text-white', tone)}><Icon name={icon} className="h-8 w-8" strokeWidth={1.6} /></div>
      <div className="px-1 pt-1"><WaText text={caption} /></div>
    </div>
  );
}

export function SceneImages() {
  return (
    <Phone title="Barbearia do Zé">
      <Out d={0.3}>Oi, quero cortar o cabelo</Out>
      <Bot d={1.0} text="Escolha o serviço:" />
      <Photo d={1.7} icon="scissors" tone="bg-gradient-to-br from-teal-600 to-teal-900" caption="*1.* Corte  ·  R$ 40" />
      <Photo d={2.5} icon="sparkles" tone="bg-gradient-to-br from-amber-500 to-orange-700" caption="*2.* Corte + barba  ·  R$ 60" />
      <Out d={3.7}>2</Out>
      <Bot d={4.5} text={'Horários livres amanhã:\n*1.* 09:30\n*2.* 14:00'} />
    </Phone>
  );
}

export function SceneReminders() {
  return (
    <Phone title="Barbearia do Zé">
      <div className="story-drop mb-auto shrink-0 rounded-xl bg-white/95 p-2.5 shadow-lg ring-1 ring-black/5" style={at(0.3)}>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500"><Icon name="bell" className="h-3 w-3" /> WhatsApp · agora</div>
        <div className="mt-1 text-[12px]"><b>Barbearia do Zé:</b> Lembrete: amanhã às 14:00, corte com o João. Responda 1 para confirmar ou 2 para remarcar.</div>
      </div>
      <Bot d={1.6} text={'*Lembrete:* amanhã às 14:00\n*Serviço:* Corte com João\n\n*1.* Confirmo\n*2.* Preciso remarcar'} />
      <Out d={3.0}>1</Out>
      <Bot d={3.7} text="Confirmado! Te esperamos amanhã." />
      <div className="story-pop mt-1 flex shrink-0 items-center gap-2 self-center rounded-full bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-white" style={at(4.6)}>
        <Icon name="checkCircle" className="h-4 w-4 text-emerald-400" /> Na agenda: 14:00 Ana · confirmado
      </div>
    </Phone>
  );
}

export function SceneCalendar() {
  const rows = ['13:00', '14:00', '15:00', '16:00'];
  return (
    <div className="mx-auto w-[260px] overflow-hidden rounded-[2rem] border-[7px] border-zinc-900 bg-white shadow-2xl sm:w-[280px]">
      <div className="flex items-center justify-between border-b border-zinc-200 px-3 py-2.5 text-zinc-900">
        <div className="text-[13px] font-semibold">Sexta, 12</div>
        <div className="flex items-center gap-1 text-[11px] text-zinc-500"><Icon name="calendarDays" className="h-3.5 w-3.5" /> Google Agenda</div>
      </div>
      <div className="relative h-[330px] px-3 pt-3">
        {rows.map((r) => (
          <div key={r} className="flex h-[64px] gap-2 border-t border-zinc-100 text-[10px] text-zinc-400"><span className="w-9 pt-0.5">{r}</span></div>
        ))}
        <div className="story-drop absolute left-[3.4rem] right-3 top-[1.1rem] rounded-lg bg-zinc-200 px-2 py-1.5 text-[11px] text-zinc-600" style={at(0.2)}>Almoço</div>
        <div className="story-drop absolute left-[3.4rem] right-3 top-[5.2rem] rounded-lg bg-teal-600 px-2 py-1.5 text-[11px] text-white shadow-md" style={at(1.4)}>
          <div className="font-semibold">Corte · Ana</div>
          <div className="opacity-90">Marcado pelo WhatsApp</div>
        </div>
        <div className="story-drop absolute left-[3.4rem] right-3 top-[13.2rem] rounded-lg bg-amber-500 px-2 py-1.5 text-[11px] text-white shadow-md" style={at(3.0)}>
          <div className="font-semibold">Barba · Carlos</div>
          <div className="opacity-90">Marcado pelo WhatsApp</div>
        </div>
        <div className="story-pop absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-xl bg-zinc-900 px-3 py-2 text-[11px] text-white" style={at(4.2)}>
          <Icon name="bell" className="h-4 w-4 text-amber-400" /> Novo horário na sua agenda: 16:00
        </div>
      </div>
    </div>
  );
}

export function SceneForms() {
  return (
    <Phone title="Corretora Segura">
      <Bot d={0.3} text="Para a cotação, qual a *placa* do carro?" />
      <Out d={1.2}>ABC1D23</Out>
      <Bot d={1.9} text="E o *ano* do carro?" />
      <Out d={2.7}>2020</Out>
      <Bot d={3.4} text="Recebido! Um corretor te chama em instantes." />
      <div className="story-pop mt-1 shrink-0 self-stretch rounded-xl bg-zinc-900 p-2.5 text-[11px] text-white" style={at(4.4)}>
        <div className="mb-1 flex items-center gap-1.5 font-semibold"><Icon name="inbox" className="h-3.5 w-3.5 text-amber-400" /> Resposta nova no painel</div>
        <div className="grid grid-cols-[auto_1fr] gap-x-2 text-zinc-300"><span>Nome</span><b className="text-white">Carlos</b><span>Placa</span><b className="text-white">ABC1D23</b><span>Ano</span><b className="text-white">2020</b></div>
      </div>
    </Phone>
  );
}

export function SceneApi() {
  return (
    <div className="mx-auto w-[280px] space-y-3 text-[12px] sm:w-[300px]">
      <div className="story-step rounded-xl bg-white p-3 text-zinc-900 shadow-xl" style={at(0.2)}>
        <div className="mb-1 flex items-center gap-2 font-semibold"><LogoMark className="h-5 w-5" /> Sempraberto</div>
        <div className="text-zinc-600">Cliente marcou pelo WhatsApp: <b className="text-zinc-900">Corte · 14:00</b></div>
      </div>
      <div className="flex justify-center gap-1.5">
        {[0, 1, 2].map((i) => <span key={i} className="story-pop h-2 w-2 rounded-full bg-amber-400" style={at(1 + i * 0.25)} />)}
      </div>
      <div className="story-step overflow-hidden rounded-xl bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-300 shadow-xl" style={at(1.9)}>
        <div className="text-zinc-500">POST seu-sistema.com/webhook</div>
        <div>{'{'} "evento": "agendamento.criado",</div>
        <div>&nbsp;&nbsp;"servico": "Corte", "hora": "14:00" {'}'}</div>
      </div>
      <div className="story-pop rounded-xl bg-white p-3 text-zinc-900 shadow-xl" style={at(3.4)}>
        <div className="flex items-center gap-2 font-semibold"><Icon name="checkCircle" className="h-4 w-4 text-emerald-600" /> Seu sistema atualizado na hora</div>
        <div className="text-zinc-600">Caixa, estoque, CRM ou app próprio.</div>
      </div>
    </div>
  );
}

export function SceneNumbers() {
  const units: [string, number][] = [['Unidade Centro', 0.3], ['Unidade Sul', 0.9], ['Delivery', 1.5]];
  return (
    <div className="mx-auto w-[280px] space-y-3 text-[12px] sm:w-[300px]">
      <div className="grid grid-cols-3 gap-2">
        {units.map(([u, d]) => (
          <div key={u} className="story-pop rounded-xl bg-[#075e54] p-2 text-center text-white shadow-lg" style={at(d)}>
            <Icon name="phone" className="mx-auto h-5 w-5" />
            <div className="mt-1 text-[10px] font-semibold leading-tight">{u}</div>
          </div>
        ))}
      </div>
      <div className="story-step text-center text-white/80" style={at(2.2)}>todos respondendo sozinhos</div>
      <div className="story-step rounded-xl bg-white p-3 text-zinc-900 shadow-xl" style={at(2.8)}>
        <div className="mb-2 flex items-center gap-2 font-semibold"><Icon name="chat" className="h-4 w-4 text-teal-700" /> Um painel só para a equipe</div>
        {['Centro · Ana marcou 10:00', 'Sul · Bruno marcou 11:30', 'Delivery · pedido de Júlia'].map((t, i) => (
          <div key={t} className="story-step flex items-center gap-2 border-t border-zinc-100 py-1 text-zinc-600" style={at(3.4 + i * 0.4)}>
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> {t}
          </div>
        ))}
      </div>
    </div>
  );
}
