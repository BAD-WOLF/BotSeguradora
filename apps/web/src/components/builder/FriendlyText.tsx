import { fromEditable, toEditable, TOKENS } from '../../lib/builder';
import { Input, Textarea } from '../ui';

/** Campo de texto que esconde a sintaxe de variáveis: mostra [nome do cliente], [serviços e preços]... e botões para inserir. */
export function FriendlyText({ value, onChange, rows = 3, placeholder, single }: { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; single?: boolean }) {
  const shown = toEditable(value);
  const set = (v: string) => onChange(fromEditable(v));
  return (
    <div className="space-y-1.5">
      {single ? (
        <Input value={shown} onChange={(e) => set(e.target.value)} placeholder={placeholder} />
      ) : (
        <Textarea rows={rows} value={shown} onChange={(e) => set(e.target.value)} placeholder={placeholder} />
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
        {TOKENS.map((t) => (
          <button
            key={t.shown}
            type="button"
            onClick={() => set(t.shown === '[nome do cliente]' ? `${shown}${shown && !shown.endsWith(' ') ? ' ' : ''}${t.shown}` : `${shown}${shown && !shown.endsWith('\n') ? '\n' : ''}${t.shown}`)}
            className="rounded-md border border-dashed border-zinc-400 px-2 py-0.5 text-zinc-700 hover:bg-zinc-100"
          >
            + {t.button}
          </button>
        ))}
        <span>
          Use <b>*palavra*</b> para deixar em <b>negrito</b> no WhatsApp.
        </span>
      </div>
    </div>
  );
}
