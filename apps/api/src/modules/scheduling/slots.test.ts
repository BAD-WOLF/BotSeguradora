import { describe, expect, it } from 'vitest';
import { generateSlots } from './slots.js';

const tz = 'America/Sao_Paulo';
const base = {
  date: '2026-12-14', // segunda
  timezone: tz,
  rules: [{ weekday: 1, start: '09:00', end: '12:00' }],
  durationMin: 60,
  stepMin: 30,
  now: new Date('2026-12-10T12:00:00Z'),
  minNoticeMin: 60,
};

describe('generateSlots', () => {
  it('gera horários dentro do expediente no fuso correto', () => {
    const s = generateSlots({ ...base, busy: [] });
    expect(s.map((x) => x.start.toISOString())).toEqual([
      '2026-12-14T12:00:00.000Z', '2026-12-14T12:30:00.000Z', '2026-12-14T13:00:00.000Z', '2026-12-14T13:30:00.000Z', '2026-12-14T14:00:00.000Z',
    ]);
  });
  it('remove horários ocupados e respeita buffer', () => {
    const busy = [{ start: new Date('2026-12-14T13:00:00Z'), end: new Date('2026-12-14T14:00:00Z') }];
    const s = generateSlots({ ...base, busy, bufferMin: 0 });
    expect(s.map((x) => x.start.toISOString())).toEqual(['2026-12-14T12:00:00.000Z', '2026-12-14T14:00:00.000Z']);
    const s2 = generateSlots({ ...base, busy, bufferMin: 15 });
    expect(s2.map((x) => x.start.toISOString())).toEqual(['2026-12-14T14:00:00.000Z']);
  });
  it('respeita antecedência mínima', () => {
    const s = generateSlots({ ...base, busy: [], now: new Date('2026-12-14T12:10:00Z') });
    expect(s[0]!.start.toISOString()).toBe('2026-12-14T13:30:00.000Z');
  });
  it('dia sem regra não tem horários', () => {
    expect(generateSlots({ ...base, date: '2026-12-13', busy: [] })).toEqual([]);
  });
});
