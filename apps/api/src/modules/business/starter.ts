import type { Hours } from './info.js';

/** Sugestões do primeiro acesso, por ramo. A pessoa confere e ajusta tudo antes de salvar. */
export interface Starter {
  services: { name: string; durationMode?: 'fixed' | 'range' | 'none'; durationMin: number; durationMaxMin?: number | null; priceCents: number | null }[];
  hours: Hours;
  /** nomes de quem atende quando o ramo não é de pessoas (mesas, salas) */
  people?: string[];
}

const days = (list: number[], start: string, end: string): Hours => list.map((weekday) => ({ weekday, start, end }));
const SEG_SEX = [1, 2, 3, 4, 5];

export const STARTERS: Record<string, Starter> = {
  barbearia: {
    services: [
      { name: 'Corte', durationMin: 30, priceCents: 4000 },
      { name: 'Barba', durationMin: 20, priceCents: 3000 },
      { name: 'Corte e barba', durationMin: 50, priceCents: 6500 },
    ],
    hours: [...days(SEG_SEX, '09:00', '19:00'), ...days([6], '09:00', '17:00')],
  },
  salao: {
    services: [
      { name: 'Corte feminino', durationMin: 60, priceCents: 8000 },
      { name: 'Escova', durationMin: 45, priceCents: 5000 },
      { name: 'Manicure', durationMin: 45, priceCents: 3000 },
      { name: 'Pedicure', durationMin: 45, priceCents: 3500 },
    ],
    hours: days([2, 3, 4, 5, 6], '09:00', '19:00'),
  },
  restaurante: {
    services: [{ name: 'Reserva de mesa', durationMin: 120, priceCents: null }],
    hours: [...days([2, 3, 4, 5, 6, 0], '11:30', '15:00'), ...days([2, 3, 4, 5, 6], '18:30', '23:00')],
    people: ['Mesa 1', 'Mesa 2', 'Mesa 3'],
  },
  clinica: {
    services: [
      { name: 'Consulta', durationMin: 30, priceCents: 20000 },
      { name: 'Retorno', durationMin: 20, priceCents: null },
    ],
    hours: days(SEG_SEX, '08:00', '18:00'),
  },
  seguradora: {
    services: [{ name: 'Vistoria', durationMin: 60, priceCents: null }],
    hours: days(SEG_SEX, '09:00', '18:00'),
  },
  outro: {
    services: [{ name: 'Atendimento', durationMin: 60, priceCents: null }],
    hours: days(SEG_SEX, '09:00', '18:00'),
  },
};

export const starterFor = (segment: string | undefined): Starter => STARTERS[segment ?? ''] ?? STARTERS.outro!;
