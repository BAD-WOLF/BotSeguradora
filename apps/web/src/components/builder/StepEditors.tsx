import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { newId, QUESTION_KINDS, type QuestionKind, type Step } from '../../lib/builder';
import type { Resource, Service } from '../../lib/types';
import { Icon, type IconName } from '../icons';
import { Button, cx, Field, Input, Select, Textarea } from '../ui';
import { FriendlyText } from './FriendlyText';
import { ImagePicker } from '../ImagePicker';
import { usePlan } from '../../lib/plans';
import { LockedFeature } from '../upsell/Upsell';

type Props<T extends Step['type']> = { step: Extract<Step, { type: T }>; onChange: (s: Step) => void; segment?: string; resourceLabel: string };

/** Interruptor grande, fácil de tocar no celular */
export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex w-full items-start gap-3 rounded-lg p-2 text-left hover:bg-zinc-100" role="switch" aria-checked={checked}>
      <span className={cx('mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition', checked ? 'bg-brand-600' : 'bg-zinc-300')}>
        <span className={cx('h-4 w-4 rounded-full bg-white shadow transition', checked && 'translate-x-4')} />
      </span>
      <span>
        <span className="block text-sm font-medium text-zinc-800">{label}</span>
        {hint && <span className="block text-xs text-zinc-500">{hint}</span>}
      </span>
    </button>
  );
}

export function MessageEditor({ step, onChange }: Props<'message'>) {
  const { has } = usePlan();
  return (
    <div className="space-y-4">
      <Field label="O que o robô vai responder">
        <FriendlyText rows={4} value={step.text} onChange={(text) => onChange({ ...step, text })} placeholder="Ex.: Ficamos na Rua das Flores, 123. Abrimos de segunda a sábado, das 9h às 19h." />
      </Field>
      {has('images') || step.image ? (
        <ImagePicker label="Foto (opcional)" hint="Vai como foto, com o texto acima na legenda. Ex.: cardápio, tabela de preços, mapa." value={step.image} onChange={(image) => onChange({ ...step, image })} />
      ) : (
        <LockedFeature feature="images" compact />
      )}
      <div>
        <div className="mb-1.5 text-sm font-medium text-zinc-700">E depois?</div>
        <div className="grid gap-2 sm:grid-cols-3">
          {([
            ['back', 'Mostrar este menu de novo', 'back'],
            ['main', 'Voltar ao menu principal', 'home'],
            ['end', 'Encerrar a conversa', 'end'],
          ] as const).map(([v, label, icon]) => (
            <button key={v} type="button" onClick={() => onChange({ ...step, then: v })} className={cx('rounded-lg border p-2.5 text-left text-sm', step.then === v ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-zinc-200 hover:bg-zinc-50')}>
              <span className="flex items-center gap-2">
                <Icon name={icon} className="h-4 w-4 shrink-0" />
                {label}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ScheduleEditor({ step, onChange, segment, resourceLabel }: Props<'schedule'>) {
  const services = useQuery({ queryKey: ['services'], queryFn: () => api<Service[]>('/services') });
  const resources = useQuery({ queryKey: ['resources'], queryFn: () => api<Resource[]>('/resources') });
  const activeServices = services.data?.filter((s) => s.active) ?? [];
  const activeResources = resources.data?.filter((r) => r.active) ?? [];
  const noAvailability = activeResources.length > 0 && activeResources.every((r) => r.availability.length === 0);
  const who = resourceLabel.toLowerCase();
  const steps = [
    !step.serviceId && 'escolhe o serviço',
    step.askPartySize && 'diz quantas pessoas',
    step.askResource && `escolhe o ${who}`,
    'escolhe o dia',
    'escolhe o horário',
    (step.questions?.length ?? 0) > 0 && `responde ${step.questions!.length === 1 ? '1 pergunta' : `${step.questions!.length} perguntas`}`,
    step.askNotes && 'deixa uma observação',
    'confirma',
  ].filter(Boolean) as string[];

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-brand-50 p-3 text-sm text-brand-900">
        <div className="mb-1 font-medium">Como vai funcionar para o cliente:</div>
        <ol className="flex flex-wrap items-center gap-1.5 text-xs">
          {steps.map((s, i) => (
            <li key={s} className="flex items-center gap-1.5">
              <span className="rounded-full bg-surface px-2 py-0.5 shadow-sm">{i + 1}. {s}</span>
              {i < steps.length - 1 && <span className="opacity-50">→</span>}
            </li>
          ))}
        </ol>
        <p className="mt-2 text-xs opacity-80">Só aparecem horários livres. O agendamento entra na sua Agenda (e no Google Agenda, se conectado) e o cliente recebe lembrete.</p>
      </div>

      {(activeServices.length === 0 || activeResources.length === 0 || noAvailability) && (
        <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          <Icon name="alert" className="mr-1 inline h-4 w-4 align-[-3px]" /> Para o agendamento funcionar, falta {activeServices.length === 0 ? 'cadastrar seus serviços' : activeResources.length === 0 ? `cadastrar quem atende (${who})` : 'definir os dias e horários de atendimento'}.{' '}
          <Link to="/catalog" className="font-medium underline">Fazer agora</Link>
        </div>
      )}

      <Field label="Qual serviço?">
        <Select value={step.serviceId ?? ''} onChange={(e) => onChange({ ...step, serviceId: e.target.value || null })}>
          <option value="">Deixar o cliente escolher na lista</option>
          {activeServices.map((s) => (
            <option key={s.id} value={s.id}>Sempre "{s.name}"</option>
          ))}
        </Select>
      </Field>
      <div className="space-y-1">
        <Toggle checked={step.askResource} onChange={(v) => onChange({ ...step, askResource: v })} label={`Perguntar com qual ${who}`} hint={`Desligado: o robô escolhe qualquer ${who} livre.`} />
        <Toggle checked={!!step.askPartySize} onChange={(v) => onChange({ ...step, askPartySize: v })} label="Perguntar quantas pessoas" hint={segment === 'restaurante' ? 'Recomendado para reservas.' : 'Útil para reservas e grupos.'} />
      </div>
      <BookingQuestions step={step} onChange={onChange} segment={segment} />
      <Field label="Mensagem de confirmação (opcional)" hint="Se deixar em branco, usamos: “Agendamento confirmado para [dia] às [hora].”">
        <Textarea rows={2} value={step.doneText ?? ''} onChange={(e) => onChange({ ...step, doneText: e.target.value || undefined })} />
      </Field>
    </div>
  );
}

/** exemplos de pergunta da observação, pelo ramo do negócio */
const NOTE_EXAMPLE: Record<string, string> = {
  barbearia: 'Quer avisar algo ao barbeiro? Ex.: o tipo de corte que você quer.',
  salao: 'Quer deixar alguma observação? Ex.: alergia a algum produto.',
  restaurante: 'Alguma observação para a reserva? Ex.: aniversário, cadeirinha de bebê.',
  clinica: 'Quer contar rapidamente o motivo da consulta?',
  seguradora: 'Quer adiantar alguma informação para a vistoria?',
};
const QUICK_BOOKING: Record<string, [string, QuestionKind, boolean][]> = {
  barbearia: [['Qual o tipo de corte que você quer?', 'text', true], ['É a sua primeira vez aqui?', 'yesno', true]],
  salao: [['Tem alergia a algum produto?', 'text', false], ['É a sua primeira vez aqui?', 'yesno', true]],
  restaurante: [['É alguma comemoração?', 'text', true], ['Precisa de cadeirinha de bebê?', 'yesno', true]],
  clinica: [['Tem convênio? Qual?', 'text', true], ['Qual o seu CPF?', 'cpf', false]],
  seguradora: [['Qual a placa do veículo?', 'text', false], ['Qual o seu CPF?', 'cpf', false]],
};

/** "Perguntas antes de confirmar": o negócio decide o que perguntar; as respostas ficam no agendamento. */
function BookingQuestions({ step, onChange, segment }: { step: Extract<Step, { type: 'schedule' }>; onChange: (s: Step) => void; segment?: string }) {
  const qs = step.questions ?? [];
  const set = (next: typeof qs) => onChange({ ...step, questions: next.length ? next : undefined });
  const setQ = (i: number, patch: Partial<(typeof qs)[number]>) => set(qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const add = (label = '', kind: QuestionKind = 'text', optional = true) => set([...qs, { id: newId(), label, kind, optional }]);
  const quick = (QUICK_BOOKING[segment ?? ''] ?? [['Qual o seu e-mail?', 'email', true], ['Como conheceu a gente?', 'text', true]]).filter(([l]) => !qs.some((q) => q.label === l));
  const example = NOTE_EXAMPLE[segment ?? ''] ?? 'Quer deixar alguma observação para o seu horário?';
  return (
    <section aria-labelledby={`perguntas-${step.id}`} className="space-y-3 rounded-lg border border-zinc-200 p-3">
      <div>
        <h4 id={`perguntas-${step.id}`} className="text-sm font-semibold text-zinc-800">Perguntas antes de confirmar (opcional)</h4>
        <p className="text-xs text-zinc-600">
          O robô pergunta depois que o cliente escolhe o horário. As respostas aparecem no resumo para o cliente conferir e ficam guardadas no agendamento (Agenda,
          Conversas e Google Agenda).
        </p>
      </div>
      <Toggle checked={!!step.askNotes} onChange={(v) => onChange({ ...step, askNotes: v })} label="Pedir uma observação" hint="O cliente escreve o que quiser, ou responde “não”." />
      {step.askNotes && (
        <Field label="O que o robô pergunta" hint="Deixe em branco para usar o exemplo.">
          <Input value={step.notesText ?? ''} onChange={(e) => onChange({ ...step, notesText: e.target.value || undefined })} placeholder={example} maxLength={300} />
        </Field>
      )}
      {qs.length > 0 && (
        <div className="space-y-2">
          {qs.map((q, i) => (
            <div key={q.id} className="space-y-2 rounded-lg bg-zinc-50 p-2">
              <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface text-xs font-medium">{i + 1}</span>
                <Input aria-label={`Pergunta ${i + 1}`} value={q.label} onChange={(e) => setQ(i, { label: e.target.value })} placeholder="Escreva a pergunta" className="min-w-40 flex-1" maxLength={200} />
                <Select aria-label={`Tipo de resposta da pergunta ${i + 1}`} value={q.kind} onChange={(e) => setQ(i, { kind: e.target.value as QuestionKind })} className="w-full sm:w-36">
                  {QUESTION_KINDS.map((k) => (
                    <option key={k.kind} value={k.kind}>{k.label}</option>
                  ))}
                </Select>
                <IconBtn icon="trash" label={`Apagar a pergunta ${i + 1}`} onClick={() => set(qs.filter((_, j) => j !== i))} />
              </div>
              <label className="flex items-center gap-2 pl-8 text-xs text-zinc-700">
                <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={!!q.optional} onChange={(e) => setQ(i, { optional: e.target.checked })} />
                O cliente pode pular esta pergunta
              </label>
            </div>
          ))}
        </div>
      )}
      {qs.length < 5 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => add()}><Icon name="plus" className="h-3.5 w-3.5" /> Pergunta</Button>
          {quick.length > 0 && <span className="text-xs text-zinc-600">ou toque para adicionar:</span>}
          {quick.map(([l, k, opt]) => (
            <button key={l} type="button" onClick={() => add(l, k, opt)} className="rounded-full border border-zinc-200 px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100">{l}</button>
          ))}
        </div>
      )}
    </section>
  );
}

export function FormEditor({ step, onChange }: Props<'form'>) {
  const setQ = (i: number, patch: Partial<{ label: string; kind: QuestionKind }>) => onChange({ ...step, questions: step.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) });
  const move = (i: number, d: -1 | 1) => {
    const q = [...step.questions];
    const [x] = q.splice(i, 1);
    q.splice(i + d, 0, x!);
    onChange({ ...step, questions: q });
  };
  const add = (label = '', kind: QuestionKind = 'text') => onChange({ ...step, questions: [...step.questions, { id: newId(), label, kind }] });
  const quick: [string, QuestionKind][] = [['Qual o seu nome?', 'name'], ['Qual o seu telefone?', 'phone'], ['Qual o seu e-mail?', 'email'], ['Qual o seu CPF?', 'cpf'], ['Qual o seu endereço?', 'text'], ['Para qual data?', 'date']];

  return (
    <div className="space-y-4">
      <Field label="Mensagem antes das perguntas (opcional)">
        <Input value={step.intro ?? ''} onChange={(e) => onChange({ ...step, intro: e.target.value || undefined })} placeholder="Ex.: Vou te fazer 3 perguntas rápidas." />
      </Field>
      <div>
        <div className="mb-1.5 text-sm font-medium text-zinc-700">Perguntas, na ordem em que o robô vai fazer</div>
        <div className="space-y-2">
          {step.questions.map((q, i) => (
            <div key={q.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 p-2 sm:flex-nowrap">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-zinc-100 text-xs font-medium">{i + 1}</span>
              <Input value={q.label} onChange={(e) => setQ(i, { label: e.target.value })} placeholder="Escreva a pergunta" className="min-w-40 flex-1" />
              <Select value={q.kind} onChange={(e) => setQ(i, { kind: e.target.value as QuestionKind })} className="w-full sm:w-40" title="Tipo de resposta: o robô confere se o cliente respondeu certo">
                {QUESTION_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>{k.label}</option>
                ))}
              </Select>
              <div className="flex">
                <IconBtn icon="up" label="Subir" disabled={i === 0} onClick={() => move(i, -1)} />
                <IconBtn icon="down" label="Descer" disabled={i === step.questions.length - 1} onClick={() => move(i, 1)} />
                <IconBtn icon="trash" label="Apagar pergunta" onClick={() => onChange({ ...step, questions: step.questions.filter((_, j) => j !== i) })} />
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="secondary" onClick={() => add()}><Icon name="plus" className="h-3.5 w-3.5" /> Pergunta</Button>
          <span className="text-xs text-zinc-500">ou toque para adicionar:</span>
          {quick.filter(([l]) => !step.questions.some((q) => q.label === l)).map(([l, k]) => (
            <button key={l} type="button" onClick={() => add(l, k)} className="rounded-full border border-zinc-200 px-2 py-0.5 text-xs text-zinc-600 hover:bg-zinc-100">{l.replace('Qual o seu ', '').replace('?', '')}</button>
          ))}
        </div>
        <p className="mt-2 text-xs text-zinc-500">O robô confere as respostas: se o cliente digitar um CPF ou e-mail errado, ele pede de novo.</p>
      </div>
      <Field label="Mensagem no final">
        <FriendlyText rows={2} value={step.doneText} onChange={(doneText) => onChange({ ...step, doneText })} />
      </Field>
      <Toggle checked={!!step.notifyTeam} onChange={(v) => onChange({ ...step, notifyTeam: v })} label="Me avisar na hora quando alguém responder" hint="Aparece um aviso no painel. As respostas ficam em “Respostas recebidas”." />
      <details className="rounded-lg border border-zinc-200 p-3 text-sm">
        <summary className="cursor-pointer text-zinc-600">Avançado: enviar as respostas para outro sistema</summary>
        <div className="mt-3">
          <Field label="Endereço (URL) do seu sistema" hint="Para quem tem um sistema próprio. Enviamos as respostas em JSON.">
            <Input value={step.sendTo ?? ''} onChange={(e) => onChange({ ...step, sendTo: e.target.value || null })} placeholder="https://..." />
          </Field>
        </div>
      </details>
    </div>
  );
}

export function TextOnlyEditor({ step, onChange, label, hint }: { step: Extract<Step, { type: 'human' | 'end' }>; onChange: (s: Step) => void; label: string; hint?: string }) {
  return (
    <div className="space-y-2">
      <Field label={label} hint={hint}>
        <FriendlyText rows={2} value={step.text ?? ''} onChange={(text) => onChange({ ...step, text })} />
      </Field>
    </div>
  );
}

export function IconBtn({ icon, label, onClick, disabled }: { icon: IconName; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={label} aria-label={label} className="grid h-8 w-8 place-items-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 disabled:opacity-30">
      <Icon name={icon} className="h-4 w-4" />
    </button>
  );
}
