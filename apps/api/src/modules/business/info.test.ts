import { describe, expect, it } from 'vitest';
import { formatHours, formatServices, hasSampleText } from './info.js';

const d = (weekday: number, start: string, end: string) => ({ weekday, start, end });

describe('horário de funcionamento em português', () => {
  it('agrupa dias seguidos com o mesmo horário', () => {
    const h = [1, 2, 3, 4, 5].map((w) => d(w, '09:00', '19:00'));
    expect(formatHours([...h, d(6, '09:00', '17:00')])).toBe('Segunda a sexta, das 9h às 19h\nSábado, das 9h às 17h');
  });
  it('dois dias viram "e", meia hora aparece, e o domingo fica por último', () => {
    expect(formatHours([d(0, '10:00', '14:30'), d(6, '10:00', '14:30')])).toBe('Sábado e domingo, das 10h às 14h30');
  });
  it('almoço (duas faixas no mesmo dia) e dias não seguidos ficam separados', () => {
    const h = [d(1, '09:00', '12:00'), d(1, '13:00', '18:00'), d(3, '09:00', '12:00'), d(3, '13:00', '18:00')];
    expect(formatHours(h)).toBe('Segunda, das 9h às 12h e das 13h às 18h\nQuarta, das 9h às 12h e das 13h às 18h');
  });
  it('vazio quando não há horário, e ignora faixa invertida', () => {
    expect(formatHours([])).toBe('');
    expect(formatHours([d(1, '18:00', '09:00')])).toBe('');
  });
});

describe('lista de serviços do robô', () => {
  it('nome em negrito, preço em reais e duração; sem preço não inventa valor', () => {
    expect(formatServices([{ name: 'Corte', durationMin: 30, priceCents: 4000 }, { name: 'Avaliação', durationMin: 20, priceCents: null }])).toBe(
      '*Corte*: R$ 40,00 · 30 min\n*Avaliação*: 20 min',
    );
  });
});

describe('textos de exemplo', () => {
  it('acha os dos modelos antigos e não acusa texto normal', () => {
    expect(hasSampleText('Rua Exemplo, 123 - Centro')).toBe(true);
    expect(hasSampleText('https://exemplo.com/cardapio')).toBe(true);
    expect(hasSampleText('{{endereco}}\n{{horario}}')).toBe(false);
  });
});
