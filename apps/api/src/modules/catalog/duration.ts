/** Duração dos serviços: fixa ("30 min"), de tanto a tanto ("30 a 45 min") ou nenhuma (o cliente não vê). */
export type DurationMode = 'fixed' | 'range' | 'none';
export interface Duration {
  durationMode?: DurationMode | null;
  durationMin: number;
  durationMaxMin?: number | null;
}

/** Tempo que a agenda reserva: na faixa, o maior, para nunca encavalar dois clientes. */
export function reservedMinutes(s: Duration): number {
  if (s.durationMode === 'range') return Math.max(s.durationMin, s.durationMaxMin ?? s.durationMin);
  return s.durationMin;
}

/** 45 -> "45 min"; 60 -> "1h"; 90 -> "1h30" */
export function minutesText(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`;
}

/** O que o cliente lê: "30 min", "30 min a 1h" ou nada. */
export function durationLabel(s: Duration): string {
  if (s.durationMode === 'none') return '';
  if (s.durationMode === 'range' && s.durationMaxMin && s.durationMaxMin > s.durationMin) {
    const a = minutesText(s.durationMin);
    const b = minutesText(s.durationMaxMin);
    return a.endsWith(' min') && b.endsWith(' min') ? `${s.durationMin} a ${b}` : `${a} a ${b}`;
  }
  return minutesText(s.durationMin);
}
