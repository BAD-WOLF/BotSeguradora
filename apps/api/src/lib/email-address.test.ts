import { describe, expect, it } from 'vitest';
import { checkEmail } from './email-address.js';

describe('checkEmail (só Gmail)', () => {
  it('aceita Gmail e normaliza', () => {
    expect(checkEmail(' Joao.Silva@Gmail.com ')).toEqual({ ok: true, email: 'joao.silva@gmail.com', canonical: 'joaosilva@gmail.com' });
  });
  it('recusa outros domínios, inclusive temporários', () => {
    for (const e of ['ana@hotmail.com', 'x@mailinator.com', 'y@10minutemail.com', 'z@googlemail.com', 'w@gmail.com.br']) {
      expect(checkEmail(e).ok, e).toBe(false);
    }
  });
  it('recusa apelidos com + e nomes que o Gmail não permite', () => {
    expect(checkEmail('joao+teste@gmail.com').ok).toBe(false);
    expect(checkEmail('abc@gmail.com').ok).toBe(false); // menos de 6
    expect(checkEmail('.joaosilva@gmail.com').ok).toBe(false);
    expect(checkEmail('joao..silva@gmail.com').ok).toBe(false);
  });
});
