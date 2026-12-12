import { useEffect, useMemo, useState } from 'react';
import { actionCards, findProblems, keycap, menuAt, pathLabels, stepInfo, type BuilderFlow, type MenuOption, type MenuStep, type Step } from '../../lib/builder';
import { Icon } from '../icons';
import { Button, Card, cx, Field, Input, Modal } from '../ui';
import { FriendlyText } from './FriendlyText';
import { ImagePicker } from '../ImagePicker';
import { MenuPreview, TestChat } from './Phone';
import { FormEditor, IconBtn, MessageEditor, ScheduleEditor, TextOnlyEditor } from './StepEditors';

const EMOJIS = ['📅', '✂️', '💈', '💅', '💇‍♀️', '🍷', '🍕', '🛵', '📖', '🩺', '🛡️', '🚗', '🏠', '📝', '💲', '📍', '🕘', 'ℹ️', '🗓️', '🙋', '👋', '⭐', '🎁', '📞', '❤️', '✨', '🔧', '🐶'];

interface Props {
  flow: BuilderFlow;
  onChange: (f: BuilderFlow) => void;
  segment?: string;
  resourceLabel: string;
  business: string;
}

/**
 * Construtor visual recursivo: cada opção de menu leva a uma ação, e uma ação pode ser outro menu.
 * Navegação em "camadas" (como as configurações do celular), com prévia ao vivo do WhatsApp.
 */
export function FlowBuilder({ flow, onChange, segment, resourceLabel, business }: Props) {
  const [path, setPath] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ replace?: string } | null>(null);
  const [tab, setTab] = useState<'preview' | 'test'>('preview');
  const [version, setVersion] = useState(0);

  const menu = menuAt(flow, path);
  const crumbs = pathLabels(flow, path);
  const cards = useMemo(() => actionCards(segment, resourceLabel), [segment, resourceLabel]);
  const problems = useMemo(() => findProblems(flow), [flow]);

  // se o caminho deixou de existir (opção apagada), volta para um nível válido
  useEffect(() => {
    if (crumbs.length < path.length) setPath(path.slice(0, crumbs.length));
  }, [crumbs.length, path]);

  /** edita uma cópia da árvore e devolve */
  const edit = (fn: (draft: BuilderFlow, m: MenuStep) => void) => {
    const draft = structuredClone(flow);
    fn(draft, menuAt(draft, path));
    onChange(draft);
    setVersion((v) => v + 1);
  };
  const setOption = (id: string, patch: Partial<MenuOption>) => edit((_, m) => Object.assign(m.options.find((o) => o.id === id)!, patch));
  const move = (i: number, d: -1 | 1) =>
    edit((_, m) => {
      const [x] = m.options.splice(i, 1);
      m.options.splice(i + d, 0, x!);
    });

  const pick = (type: Step['type']) => {
    const card = cards.find((c) => c.type === type)!;
    const replaceId = picking?.replace;
    edit((_, m) => {
      if (replaceId) {
        m.options.find((o) => o.id === replaceId)!.step = card.make();
      } else {
        const id = Math.random().toString(36).slice(2, 9);
        m.options.push({ id, label: card.defaultLabel, emoji: card.defaultEmoji, step: card.make() });
        setOpen(id);
      }
    });
    setPicking(null);
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-4">
        {/* onde estou */}
        <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Caminho">
          <button onClick={() => setPath([])} className={cx('rounded-md px-2 py-1', path.length === 0 ? 'bg-brand-50 font-medium text-brand-700' : 'text-zinc-600 hover:bg-zinc-100')}>
            🏠 Menu principal
          </button>
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">
              <Icon name="chevronRight" className="h-3.5 w-3.5 text-zinc-400" />
              <button onClick={() => setPath(path.slice(0, i + 1))} className={cx('rounded-md px-2 py-1', i === crumbs.length - 1 ? 'bg-brand-50 font-medium text-brand-700' : 'text-zinc-600 hover:bg-zinc-100')}>
                {c}
              </button>
            </span>
          ))}
        </nav>

        {path.length > 0 && (
          <Button variant="secondary" size="sm" onClick={() => setPath(path.slice(0, -1))}>
            <Icon name="chevronLeft" className="h-3.5 w-3.5" /> Voltar para {crumbs.length > 1 ? crumbs[crumbs.length - 2] : 'o menu principal'}
          </Button>
        )}

        {path.length === 0 && (
          <Card title="1. Mensagem de boas-vindas">
            <FriendlyText rows={2} value={flow.greeting} onChange={(v) => edit((d) => void (d.greeting = v))} placeholder="Ex.: Olá! Seja bem-vindo(a) à Barbearia do Zé 💈" />
            <p className="mt-1 text-xs text-zinc-500">É a primeira coisa que o cliente recebe ao mandar uma mensagem.</p>
          </Card>
        )}

        <Card title={path.length === 0 ? '2. Menu de opções' : `Opções dentro de “${crumbs[crumbs.length - 1]}”`}>
          <Field label="Texto que aparece antes das opções">
            <FriendlyText single value={menu.text} onChange={(v) => edit((_, m) => void (m.text = v))} placeholder="Ex.: Como posso te ajudar?" />
          </Field>
          <div className="mt-4">
            <ImagePicker
              label="Imagem de capa do menu (opcional)"
              hint="O menu chega como legenda da foto. Ex.: seu logo, a fachada, o cardápio."
              value={menu.image}
              onChange={(image) => edit((_, m) => void (m.image = image))}
            />
          </div>
          <p className="mt-4 flex items-start gap-2 rounded-lg bg-zinc-100 p-2.5 text-xs text-zinc-600">
            <span>📷</span>
            <span>Toque no quadradinho ao lado de uma opção para colocar uma foto nela (ex.: foto de cada pizza, de cada corte). As fotos chegam antes do menu, cada uma com o número da opção na legenda.</span>
          </p>

          <div className="mt-5 space-y-2">
            {menu.options.length === 0 && (
              <div className="rounded-lg border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500">Nenhuma opção ainda. Toque em <b>Adicionar opção</b> 👇</div>
            )}
            {menu.options.map((o, i) => {
              const info = stepInfo(o.step.type, segment, resourceLabel);
              const isOpen = open === o.id;
              return (
                <div key={o.id} className={cx('rounded-xl border transition', isOpen ? 'border-brand-500 shadow-sm' : 'border-zinc-200')}>
                  <div className="flex flex-wrap items-center gap-2 p-2 sm:flex-nowrap">
                    <span className="w-7 shrink-0 text-center text-lg" title={`O cliente digita ${i + 1}`}>{keycap(i + 1)}</span>
                    <EmojiPicker value={o.emoji} onChange={(emoji) => setOption(o.id, { emoji })} />
                    <ImagePicker variant="thumb" value={o.image} onChange={(image) => setOption(o.id, { image })} />
                    <Input value={o.label} onChange={(e) => setOption(o.id, { label: e.target.value })} placeholder="Nome da opção" className="min-w-40 flex-1 font-medium" maxLength={60} />
                    <button onClick={() => (o.step.type === 'menu' ? setPath([...path, o.id]) : setOpen(isOpen ? null : o.id))} className="flex shrink-0 items-center gap-1.5 rounded-lg bg-zinc-100 px-2.5 py-2 text-xs text-zinc-700 hover:bg-zinc-200" title="O que acontece quando o cliente escolhe">
                      <span>{info.icon}</span>
                      <span className="max-w-36 truncate">{o.step.type === 'menu' ? `${o.step.options.length} opções dentro` : info.title}</span>
                      <Icon name={o.step.type === 'menu' ? 'chevronRight' : isOpen ? 'up' : 'down'} className="h-3.5 w-3.5" />
                    </button>
                    <div className="flex shrink-0">
                      <IconBtn icon="up" label="Subir" disabled={i === 0} onClick={() => move(i, -1)} />
                      <IconBtn icon="down" label="Descer" disabled={i === menu.options.length - 1} onClick={() => move(i, 1)} />
                      <IconBtn
                        icon="trash"
                        label="Apagar opção"
                        onClick={() => {
                          const inner = o.step.type === 'menu' && o.step.options.length ? ` e as ${o.step.options.length} opções dentro dela` : '';
                          if (confirm(`Apagar a opção “${o.label}”${inner}?`)) edit((_, m) => void m.options.splice(i, 1));
                        }}
                      />
                    </div>
                  </div>
                  {isOpen && o.step.type !== 'menu' && (
                    <div className="space-y-4 border-t border-zinc-100 p-4">
                      <StepEditor step={o.step} onChange={(step) => setOption(o.id, { step })} segment={segment} resourceLabel={resourceLabel} />
                      <button onClick={() => setPicking({ replace: o.id })} className="text-xs text-zinc-500 underline hover:text-zinc-800">Trocar o que acontece nesta opção</button>
                    </div>
                  )}
                  {o.step.type === 'menu' && (
                    <div className="border-t border-zinc-100 px-4 py-2 text-xs text-zinc-500">
                      {o.step.options.length ? o.step.options.map((x) => x.label).join(' · ') : 'Ainda vazio.'}{' '}
                      <button onClick={() => setPath([...path, o.id])} className="font-medium text-brand-700 hover:underline">Editar opções →</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <button
            onClick={() => setPicking({})}
            disabled={menu.options.length >= 10}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brand-500/50 py-3 text-sm font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-40"
          >
            <Icon name="plus" /> Adicionar opção {menu.options.length >= 10 && '(máximo de 10)'}
          </button>
        </Card>

        {problems.length > 0 && (
          <Card title={`⚠️ ${problems.length === 1 ? 'Falta 1 coisinha' : `Faltam ${problems.length} coisinhas`} para o robô ficar pronto`}>
            <ul className="space-y-1.5 text-sm">
              {problems.slice(0, 8).map((p, i) => (
                <li key={i}>
                  <button onClick={() => setPath(p.path)} className="text-left hover:underline">
                    <span className="text-zinc-500">{p.where}:</span> {p.message}
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {/* celular ao lado */}
      <div className="xl:sticky xl:top-4 xl:self-start">
        <div className="mx-auto mb-3 flex max-w-[340px] rounded-lg bg-zinc-100 p-0.5 text-sm">
          {([['preview', 'eye', 'Como o cliente vê'], ['test', 'play', 'Testar conversa']] as const).map(([k, icon, label]) => (
            <button key={k} onClick={() => setTab(k)} className={cx('flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5', tab === k ? 'bg-surface font-medium shadow-sm' : 'text-zinc-500')}>
              <Icon name={icon} className="h-3.5 w-3.5" /> {label}
            </button>
          ))}
        </div>
        {tab === 'preview' ? <MenuPreview flow={flow} menu={menu} depth={path.length} business={business} /> : <TestChat flow={flow} business={business} version={version} blocker={problems[0] ? `${problems[0].where}: ${problems[0].message}` : null} />}
      </div>

      <Modal open={!!picking} onClose={() => setPicking(null)} title="O que acontece quando o cliente escolher esta opção?" wide>
        <div className="grid gap-3 sm:grid-cols-2">
          {cards.map((c) => (
            <button key={c.type} onClick={() => pick(c.type)} className="flex gap-3 rounded-xl border border-zinc-200 p-4 text-left transition hover:border-brand-500 hover:bg-brand-50">
              <span className="text-2xl">{c.icon}</span>
              <span>
                <span className="block font-medium text-zinc-800">{c.title}</span>
                <span className="mt-0.5 block text-sm text-zinc-500">{c.description}</span>
              </span>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}

function StepEditor({ step, onChange, segment, resourceLabel }: { step: Step; onChange: (s: Step) => void; segment?: string; resourceLabel: string }) {
  switch (step.type) {
    case 'message':
      return <MessageEditor step={step} onChange={onChange} segment={segment} resourceLabel={resourceLabel} />;
    case 'schedule':
      return <ScheduleEditor step={step} onChange={onChange} segment={segment} resourceLabel={resourceLabel} />;
    case 'form':
      return <FormEditor step={step} onChange={onChange} segment={segment} resourceLabel={resourceLabel} />;
    case 'human':
      return <TextOnlyEditor step={step} onChange={onChange} label="Mensagem antes de passar para a equipe" hint="Depois disso o robô fica quieto. Você responde na tela “Conversas”. O cliente volta ao robô digitando *menu*." />;
    case 'end':
      return <TextOnlyEditor step={step} onChange={onChange} label="Mensagem de despedida" />;
    case 'appointments':
      return <p className="text-sm text-zinc-600">O robô mostra os próximos horários marcados do cliente e pergunta se ele quer cancelar algum. Não precisa configurar nada. 🙂</p>;
    default:
      return null;
  }
}

function EmojiPicker({ value, onChange }: { value?: string; onChange: (v: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button type="button" onClick={() => setOpen(!open)} className="grid h-9 w-9 place-items-center rounded-lg border border-zinc-200 text-lg hover:bg-zinc-100" title="Escolher um emoji">
        {value || '🙂'}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-10 z-20 grid w-64 grid-cols-7 gap-1 rounded-xl border border-zinc-200 bg-surface p-2 shadow-lg">
            {EMOJIS.map((e) => (
              <button key={e} type="button" onClick={() => { onChange(e); setOpen(false); }} className="grid h-8 w-8 place-items-center rounded-md text-lg hover:bg-zinc-100">{e}</button>
            ))}
            <button type="button" onClick={() => { onChange(undefined); setOpen(false); }} className="col-span-7 mt-1 rounded-md py-1 text-xs text-zinc-500 hover:bg-zinc-100">sem emoji</button>
          </div>
        </>
      )}
    </div>
  );
}
