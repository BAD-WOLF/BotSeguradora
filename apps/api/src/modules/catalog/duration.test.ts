import { describe, expect, it } from 'vitest';
import { durationLabel, minutesText, reservedMinutes } from './duration.js';

describe('duração do serviço', () => {
  it('fixa: mostra e reserva o mesmo tempo', () => {
    expect(durationLabel({ durationMode: 'fixed', durationMin: 30 })).toBe('30 min');
    expect(reservedMinutes({ durationMode: 'fixed', durationMin: 30 })).toBe(30);
    // serviços antigos, sem modo, continuam fixos
    expect(durationLabel({ durationMin: 45 })).toBe('45 min');
  });
  it('de tanto a tanto: mostra a faixa e a agenda reserva o maior tempo', () => {
    expect(durationLabel({ durationMode: 'range', durationMin: 30, durationMaxMin: 45 })).toBe('30 a 45 min');
    expect(durationLabel({ durationMode: 'range', durationMin: 45, durationMaxMin: 90 })).toBe('45 min a 1h30');
    expect(durationLabel({ durationMode: 'range', durationMin: 60, durationMaxMin: 120 })).toBe('1h a 2h');
    expect(reservedMinutes({ durationMode: 'range', durationMin: 30, durationMaxMin: 45 })).toBe(45);
  });
  it('sem duração: o cliente não vê nada e a agenda segura o tempo escolhido', () => {
    expect(durationLabel({ durationMode: 'none', durationMin: 30 })).toBe('');
    expect(reservedMinutes({ durationMode: 'none', durationMin: 20 })).toBe(20);
  });
  it('horas em texto curto', () => {
    expect([45, 60, 90, 125].map(minutesText)).toEqual(['45 min', '1h', '1h30', '2h05']);
  });
});
