import { DateTime } from 'luxon';

export interface Interval {
  start: Date;
  end: Date;
}
export interface Rule {
  /** 0 = domingo ... 6 = sábado */
  weekday: number;
  start: string;
  end: string;
}

export interface SlotOptions {
  /** YYYY-MM-DD no fuso do tenant */
  date: string;
  timezone: string;
  rules: Rule[];
  busy: Interval[];
  durationMin: number;
  bufferMin?: number;
  stepMin: number;
  now: Date;
  minNoticeMin: number;
}

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

/** Gera horários livres de um recurso num dia. Função pura (testada em slots.test.ts). */
export function generateSlots(o: SlotOptions): Interval[] {
  const day = DateTime.fromISO(o.date, { zone: o.timezone });
  if (!day.isValid) return [];
  const weekday = day.weekday % 7;
  const earliest = o.now.getTime() + o.minNoticeMin * 60_000;
  const buffer = (o.bufferMin ?? 0) * 60_000;
  const out: Interval[] = [];

  for (const r of o.rules.filter((x) => x.weekday === weekday)) {
    const [sh, sm] = r.start.split(':').map(Number);
    const [eh, em] = r.end.split(':').map(Number);
    let cursor = day.set({ hour: sh!, minute: sm!, second: 0, millisecond: 0 });
    const close = day.set({ hour: eh!, minute: em!, second: 0, millisecond: 0 });
    while (true) {
      const end = cursor.plus({ minutes: o.durationMin });
      if (end > close) break;
      const slot = { start: cursor.toJSDate(), end: end.toJSDate() };
      // o intervalo entre atendimentos vale dos dois lados: depois do cliente anterior e antes do próximo
      const guarded = { start: new Date(slot.start.getTime() - buffer), end: new Date(slot.end.getTime() + buffer) };
      if (slot.start.getTime() >= earliest && !o.busy.some((b) => overlaps(guarded, b))) out.push(slot);
      cursor = cursor.plus({ minutes: o.stepMin });
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function dateLabel(date: string, tz: string, now = new Date()): string {
  const d = DateTime.fromISO(date, { zone: tz });
  const today = DateTime.fromJSDate(now, { zone: tz }).toISODate();
  const tomorrow = DateTime.fromJSDate(now, { zone: tz }).plus({ days: 1 }).toISODate();
  const base = `${WEEKDAYS[d.weekday % 7]}, ${d.toFormat('dd/MM')}`;
  if (date === today) return `Hoje (${base})`;
  if (date === tomorrow) return `Amanhã (${base})`;
  return base;
}

export const timeLabel = (d: Date, tz: string) => DateTime.fromJSDate(d, { zone: tz }).toFormat('HH:mm');

export function nextDates(tz: string, days: number, now = new Date()): string[] {
  const start = DateTime.fromJSDate(now, { zone: tz }).startOf('day');
  return Array.from({ length: days }, (_, i) => start.plus({ days: i }).toISODate()!);
}
