import type { Availability } from '../lib/types';
import { cx, Input } from './ui';

const DAYS = [
  { d: 1, name: 'Segunda' },
  { d: 2, name: 'Terça' },
  { d: 3, name: 'Quarta' },
  { d: 4, name: 'Quinta' },
  { d: 5, name: 'Sexta' },
  { d: 6, name: 'Sábado' },
  { d: 0, name: 'Domingo' },
];

/**
 * Horário da semana, um dia por linha: aberto ou fechado, das X às Y e, se quiser, uma pausa (almoço).
 * Pensado para quem não é técnico e para teclado e leitor de tela: cada campo diz o dia a que pertence.
 */
export function HoursEditor({ value, onChange }: { value: Availability[]; onChange: (v: Availability[]) => void }) {
  const ranges = (d: number) => value.filter((h) => h.weekday === d).sort((a, b) => a.start.localeCompare(b.start));
  const setDay = (d: number, list: Availability[]) => onChange([...value.filter((h) => h.weekday !== d), ...list]);
  const copyToAll = (d: number) => {
    const src = ranges(d);
    const open = DAYS.filter((x) => ranges(x.d).length > 0 || x.d === d).map((x) => x.d);
    onChange(open.flatMap((weekday) => src.map((r) => ({ ...r, weekday }))));
  };

  return (
    <div className="space-y-2" role="group" aria-label="Horário de funcionamento">
      {DAYS.map(({ d, name }) => {
        const list = ranges(d);
        const firstOpen = DAYS.find((x) => ranges(x.d).length > 0)?.d === d;
        const open = list.length > 0;
        const [a, b] = list;
        return (
          <div key={d} className={cx('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2', open ? 'border-zinc-300' : 'border-dashed border-zinc-300 bg-zinc-50')}>
            <label className="flex w-28 cursor-pointer items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-600"
                checked={open}
                onChange={(e) => setDay(d, e.target.checked ? [{ weekday: d, start: '09:00', end: '18:00' }] : [])}
              />
              {name}
            </label>
            {open ? (
              <>
                <span className="flex items-center gap-2 text-sm">
                  <Input type="time" aria-label={`${name}: abre às`} className="w-28" value={a!.start} onChange={(e) => setDay(d, [{ ...a!, start: e.target.value }, ...(b ? [b] : [])])} />
                  <span aria-hidden>às</span>
                  <Input type="time" aria-label={`${name}: ${b ? 'pausa começa às' : 'fecha às'}`} className="w-28" value={a!.end} onChange={(e) => setDay(d, [{ ...a!, end: e.target.value }, ...(b ? [b] : [])])} />
                </span>
                {b ? (
                  <span className="flex items-center gap-2 text-sm">
                    <span>e das</span>
                    <Input type="time" aria-label={`${name}: volta da pausa às`} className="w-28" value={b.start} onChange={(e) => setDay(d, [a!, { ...b, start: e.target.value }])} />
                    <span aria-hidden>às</span>
                    <Input type="time" aria-label={`${name}: fecha às`} className="w-28" value={b.end} onChange={(e) => setDay(d, [a!, { ...b, end: e.target.value }])} />
                    <button type="button" className="text-sm text-zinc-600 underline" onClick={() => setDay(d, [{ ...a!, end: b.end }])}>
                      tirar pausa
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="text-sm text-zinc-600 underline"
                    onClick={() => setDay(d, [{ ...a!, end: '12:00' }, { weekday: d, start: '13:00', end: a!.end > '13:00' ? a!.end : '18:00' }])}
                  >
                    + pausa para almoço
                  </button>
                )}
                {firstOpen && (
                  <button type="button" className="ml-auto text-sm text-brand-700 underline" onClick={() => copyToAll(d)}>
                    usar este horário nos outros dias abertos
                  </button>
                )}
              </>
            ) : (
              <span className="text-sm text-zinc-500">Fechado</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
