import { describe, expect, it } from 'vitest';
import { maskPhone, normalizePhone } from './phone.js';

describe('normalizePhone', () => {
  it('aceita os jeitos comuns de escrever um celular do Brasil', () => {
    for (const v of ['(71) 98405-6597', '71984056597', '+55 71 98405-6597', '55 71 98405 6597', '071984056597']) expect(normalizePhone(v)).toBe('5571984056597');
  });
  it('aceita número antigo sem o 9 e número de outro país', () => {
    expect(normalizePhone('71 8405-6597')).toBe('557184056597');
    expect(normalizePhone('+1 415 555 0100')).toBe('14155550100');
  });
  it('recusa número incompleto ou com DDD impossível', () => {
    for (const v of ['', '98405-6597', '(00) 98405-6597', '55 10 98405 6597', 'abc', '123']) expect(normalizePhone(v)).toBeNull();
  });
});

describe('maskPhone', () => {
  it('mostra só o DDD e o final', () => {
    expect(maskPhone('5571984056597')).toBe('+55 (71) 9****-6597');
    expect(maskPhone('14155550100')).toBe('+14 ****0100');
  });
});
