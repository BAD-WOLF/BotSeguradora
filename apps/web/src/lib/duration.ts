/** Duração dos serviços, igual à da API (apps/api/src/modules/catalog/duration.ts). */
export type DurationMode = 'fixed' | 'range' | 'none';
export interface DurationValue {
  durationMode: DurationMode;
  durationMin: number;
  durationMaxMin: number | null;
}

export const DURATIONS = [5, 10, 15, 20, 25, 30, 40, 45, 50, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480];

/** 45 -> "45 min"; 60 -> "1h"; 90 -> "1h30" */
export function minutesText(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`;
}

/** O que o cliente lê: "30 min", "30 a 45 min" ou "" (sem duração). */
export function durationLabel(s: Partial<DurationValue> & { durationMin: number }): string {
  if (s.durationMode === 'none') return '';
  if (s.durationMode === 'range' && s.durationMaxMin && s.durationMaxMin > s.durationMin) {
    const a = minutesText(s.durationMin);
    const b = minutesText(s.durationMaxMin);
    return a.endsWith(' min') && b.endsWith(' min') ? `${s.durationMin} a ${b}` : `${a} a ${b}`;
  }
  return minutesText(s.durationMin);
}

export const durationOk = (v: DurationValue) => v.durationMode !== 'range' || (v.durationMaxMin ?? 0) > v.durationMin;
