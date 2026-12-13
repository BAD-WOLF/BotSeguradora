import { useId } from 'react';
import { DURATIONS, durationOk, minutesText, type DurationMode, type DurationValue } from '../lib/duration';
import { Select } from './ui';

const withValue = (list: number[], v: number | null) => (v && !list.includes(v) ? [...list, v].sort((a, b) => a - b) : list);

/**
 * Duração de um serviço: tempo fixo, "de ... a ..." ou sem duração.
 * Na faixa, a agenda reserva o maior tempo; sem duração, segura um tempo só para não marcar dois clientes juntos.
 */
export function DurationPicker({ value, onChange, name }: { value: DurationValue; onChange: (v: DurationValue) => void; name?: string }) {
  const id = useId();
  const set = (p: Partial<DurationValue>) => onChange({ ...value, ...p });
  const opts = (v: number | null) =>
    withValue(DURATIONS, v).map((m) => (
      <option key={m} value={m}>
        {minutesText(m)}
      </option>
    ));
  const changeMode = (mode: DurationMode) => {
    if (mode === 'range') {
      const max = value.durationMaxMin && value.durationMaxMin > value.durationMin ? value.durationMaxMin : (DURATIONS.find((m) => m > value.durationMin) ?? value.durationMin + 15);
      onChange({ durationMode: mode, durationMin: value.durationMin, durationMaxMin: max });
    } else onChange({ durationMode: mode, durationMin: value.durationMin, durationMaxMin: null });
  };
  const sel = 'min-w-0';
  return (
    <fieldset className="min-w-0" aria-describedby={`${id}-hint`}>
      <legend className="mb-1.5 text-sm font-medium text-zinc-700">Duração{name ? <span className="sr-only"> de {name}</span> : null}</legend>
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Tipo de duração" className="w-auto" value={value.durationMode} onChange={(e) => changeMode(e.target.value as DurationMode)}>
          <option value="fixed">Tempo fixo</option>
          <option value="range">De ... a ...</option>
          <option value="none">Sem duração</option>
        </Select>
        {value.durationMode === 'fixed' && (
          <Select aria-label="Duração" className={`${sel} w-auto`} value={value.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) })}>
            {opts(value.durationMin)}
          </Select>
        )}
        {value.durationMode === 'range' && (
          <span className="flex items-center gap-1.5">
            <Select aria-label="Duração mínima" className={`${sel} w-auto`} value={value.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) })}>
              {opts(value.durationMin)}
            </Select>
            <span className="text-sm text-zinc-600" aria-hidden="true">a</span>
            <Select aria-label="Duração máxima" className={`${sel} w-auto`} value={value.durationMaxMin ?? ''} onChange={(e) => set({ durationMaxMin: Number(e.target.value) })}>
              {opts(value.durationMaxMin)}
            </Select>
          </span>
        )}
      </div>
      <p id={`${id}-hint`} className={`mt-1 text-xs ${durationOk(value) ? 'text-zinc-600' : 'font-medium text-red-700'}`}>
        {!durationOk(value)
          ? 'O segundo tempo precisa ser maior que o primeiro.'
          : value.durationMode === 'range'
            ? `O cliente vê "${minutesText(value.durationMin)} a ${minutesText(value.durationMaxMin ?? value.durationMin)}". A agenda reserva o tempo maior, para não encavalar.`
            : value.durationMode === 'none'
              ? null
              : 'O cliente vê a duração na lista de serviços.'}
        {value.durationMode === 'none' && (
          <>
            O cliente não vê duração. Para não marcar dois clientes juntos, a agenda segura{' '}
            <select
              aria-label="Tempo que a agenda segura"
              className="rounded border border-zinc-300 bg-surface px-1 py-0.5 text-xs text-zinc-800"
              value={value.durationMin}
              onChange={(e) => set({ durationMin: Number(e.target.value) })}
            >
              {opts(value.durationMin)}
            </select>{' '}
            a cada horário marcado.
          </>
        )}
      </p>
    </fieldset>
  );
}
