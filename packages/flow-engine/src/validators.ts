import type { Validation } from './schema.js';

export type ValidationResult = { ok: true; value: unknown } | { ok: false; error: string };

const onlyDigits = (s: string) => s.replace(/\D/g, '');

export function isValidCPF(input: string): boolean {
  const cpf = onlyDigits(input);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

export function isValidCNPJ(input: string): boolean {
  const c = onlyDigits(input);
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(c[i]) * w, 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

/** Converte "25/12/2026" ou "25/12" (ano corrente) em "2026-12-25". */
export function parseBrDate(input: string, today: Date): string | null {
  const m = input.trim().match(/^(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = m[3] ? Number(m[3]) : today.getFullYear();
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Data local (YYYY-MM-DD) no fuso informado. */
export function localDate(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function validate(
  raw: string,
  rule: Validation | undefined,
  now: Date,
  timeZone = 'America/Sao_Paulo',
): ValidationResult {
  const text = raw.trim();
  const r = rule ?? { type: 'text' as const };
  const fail = (msg: string): ValidationResult => ({ ok: false, error: r.errorText ?? msg });

  switch (r.type) {
    case 'text': {
      if (!text) return fail('Por favor, digite uma resposta.');
      if (r.minLength && text.length < r.minLength) return fail(`Digite pelo menos ${r.minLength} caracteres.`);
      if (r.maxLength && text.length > r.maxLength) return fail(`Digite no máximo ${r.maxLength} caracteres.`);
      return { ok: true, value: text };
    }
    case 'number':
    case 'integer': {
      const n = Number(text.replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(n)) return fail('Digite um número válido.');
      if (r.type === 'integer' && !Number.isInteger(n)) return fail('Digite um número inteiro.');
      if (r.min !== undefined && n < r.min) return fail(`O valor mínimo é ${r.min}.`);
      if (r.max !== undefined && n > r.max) return fail(`O valor máximo é ${r.max}.`);
      return { ok: true, value: n };
    }
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text) ? { ok: true, value: text.toLowerCase() } : fail('E-mail inválido.');
    case 'phone': {
      const d = onlyDigits(text);
      return d.length >= 10 && d.length <= 13 ? { ok: true, value: d } : fail('Telefone inválido. Use DDD + número.');
    }
    case 'cpf':
      return isValidCPF(text) ? { ok: true, value: onlyDigits(text) } : fail('CPF inválido.');
    case 'cnpj':
      return isValidCNPJ(text) ? { ok: true, value: onlyDigits(text) } : fail('CNPJ inválido.');
    case 'date': {
      const iso = parseBrDate(text, now);
      if (!iso) return fail('Data inválida. Use o formato DD/MM/AAAA.');
      if (r.futureOnly) {
        const today = localDate(now, timeZone);
        if (iso < today) return fail('Informe uma data a partir de hoje.');
      }
      return { ok: true, value: iso };
    }
    case 'time': {
      const m = text.match(/^(\d{1,2})(?::|h)?(\d{2})?$/i);
      if (!m) return fail('Horário inválido. Use HH:MM.');
      const h = Number(m[1]);
      const mi = Number(m[2] ?? 0);
      if (h > 23 || mi > 59) return fail('Horário inválido. Use HH:MM.');
      return { ok: true, value: `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}` };
    }
    case 'regex': {
      if (!r.pattern) return { ok: true, value: text };
      return new RegExp(r.pattern, 'i').test(text) ? { ok: true, value: text } : fail('Resposta em formato inválido.');
    }
    case 'yesno': {
      const t = text.toLowerCase();
      if (['s', 'sim', '1', 'yes', 'y', 'claro', 'ok'].includes(t)) return { ok: true, value: true };
      if (['n', 'nao', 'não', '2', 'no'].includes(t)) return { ok: true, value: false };
      return fail('Responda com *sim* ou *não*.');
    }
  }
}
