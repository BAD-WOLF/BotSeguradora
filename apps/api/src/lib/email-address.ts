import { env } from '../config/env.js';

export type EmailCheck = { ok: true; email: string; canonical: string } | { ok: false; message: string };

/**
 * Só aceitamos e-mails dos domínios liberados (padrão: gmail.com). Isso barra e-mails temporários/descartáveis.
 * No Gmail, pontos são ignorados (jo.ao@ = joao@) e "+algo" é um apelido do mesmo e-mail: por isso
 * guardamos a forma canônica e recusamos "+", para ninguém criar várias contas de teste com uma caixa só.
 */
export function checkEmail(raw: string): EmailCheck {
  const email = raw.trim().toLowerCase();
  const allowed = env.ALLOWED_EMAIL_DOMAINS.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
  const m = /^([^@\s]+)@([^@\s]+)$/.exec(email);
  if (!m) return { ok: false, message: 'E-mail inválido.' };
  const [, local, domain] = m as unknown as [string, string, string];
  if (!allowed.includes(domain)) {
    const list = allowed.map((d) => `@${d}`).join(', ');
    return { ok: false, message: `Use um e-mail ${list}. Outros e-mails não são aceitos.` };
  }
  if (domain === 'gmail.com') {
    if (local.includes('+')) return { ok: false, message: 'Use o seu e-mail do Gmail sem o “+” (ex.: seunome@gmail.com).' };
    // regras de nome de usuário do Gmail: 6 a 30 caracteres, letras, números e pontos (sem ponto no início/fim ou dois seguidos)
    if (!/^[a-z0-9](?:[a-z0-9.]{4,28})[a-z0-9]$/.test(local) || local.includes('..')) {
      return { ok: false, message: 'Esse não parece um e-mail do Gmail válido.' };
    }
    return { ok: true, email, canonical: `${local.replace(/\./g, '')}@gmail.com` };
  }
  if (!/^[a-z0-9._%+-]+$/.test(local)) return { ok: false, message: 'E-mail inválido.' };
  return { ok: true, email, canonical: email };
}
