import { and, eq, gt, isNull } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { db, schema } from '../../db/client.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import type { Mail } from '../../lib/mailer.js';
import { emailQueue } from '../../lib/queues.js';

const BRAND = 'Vagalu';
const TTL = { verify: 48 * 3600_000, reset: 60 * 60_000 } as const;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** E-mail simples e legível em qualquer aplicativo (tabelas + estilos inline). */
function layout(title: string, intro: string, button: string, link: string, outro: string): Pick<Mail, 'html' | 'text'> {
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;padding:32px">
<tr><td style="font-size:22px;font-weight:800;color:#0f766e">${BRAND.slice(0, -1)}<span style="color:#ff6b4a">${BRAND.slice(-1)}</span></td></tr>
<tr><td style="padding-top:20px;font-size:20px;font-weight:700">${esc(title)}</td></tr>
<tr><td style="padding-top:12px;font-size:16px;line-height:1.5">${esc(intro)}</td></tr>
<tr><td style="padding:28px 0"><a href="${esc(link)}" style="background:#0f766e;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 24px;border-radius:12px;display:inline-block">${esc(button)}</a></td></tr>
<tr><td style="font-size:13px;line-height:1.5;color:#71717a">${esc(outro)}<br><br>Se o botão não funcionar, copie e cole este endereço no navegador:<br><span style="word-break:break-all;color:#0f766e">${esc(link)}</span></td></tr>
</table></td></tr></table></body></html>`;
  const text = `${title}\n\n${intro}\n\n${button}: ${link}\n\n${outro}`;
  return { html, text };
}

async function issueToken(userId: string, kind: 'verify' | 'reset'): Promise<string> {
  // um link válido por vez: os anteriores deixam de funcionar
  await db.update(schema.emailTokens).set({ usedAt: new Date() }).where(and(eq(schema.emailTokens.userId, userId), eq(schema.emailTokens.kind, kind), isNull(schema.emailTokens.usedAt)));
  const token = randomToken(32);
  await db.insert(schema.emailTokens).values({ userId, kind, tokenHash: sha256(token), expiresAt: new Date(Date.now() + TTL[kind]) });
  return token;
}

/** Valida e consome (uso único) um link recebido por e-mail. */
export async function consumeToken(token: string, kind: 'verify' | 'reset'): Promise<string> {
  const [t] = await db
    .select()
    .from(schema.emailTokens)
    .where(and(eq(schema.emailTokens.tokenHash, sha256(token)), eq(schema.emailTokens.kind, kind), isNull(schema.emailTokens.usedAt), gt(schema.emailTokens.expiresAt, new Date())));
  if (!t) {
    throw new AppError(400, kind === 'verify' ? 'Este link de confirmação expirou ou já foi usado. Peça um novo.' : 'Este link de redefinição expirou ou já foi usado. Peça um novo.', 'invalid_token');
  }
  await db.update(schema.emailTokens).set({ usedAt: new Date() }).where(eq(schema.emailTokens.id, t.id));
  return t.userId;
}

async function queue(mail: Mail) {
  await emailQueue.add('email', mail, { attempts: 5, backoff: { type: 'exponential', delay: 15_000 }, removeOnComplete: 500, removeOnFail: 1000 });
}

export async function sendVerification(user: { id: string; name: string; email: string }) {
  const token = await issueToken(user.id, 'verify');
  const link = `${env.WEB_URL}/verificar-email?token=${encodeURIComponent(token)}`;
  await queue({
    to: user.email,
    subject: `Confirme seu e-mail no ${BRAND}`,
    ...layout(`Oi, ${user.name.split(' ')[0]}! Confirme seu e-mail`, `Falta só um passo para começar a usar o ${BRAND}: toque no botão abaixo para confirmar que este e-mail é seu.`, 'Confirmar meu e-mail', link, 'O link vale por 48 horas. Se você não criou uma conta, ignore este e-mail.'),
  });
}

export async function sendPasswordReset(user: { id: string; name: string; email: string }) {
  const token = await issueToken(user.id, 'reset');
  const link = `${env.WEB_URL}/redefinir-senha?token=${encodeURIComponent(token)}`;
  await queue({
    to: user.email,
    subject: `Redefinir sua senha do ${BRAND}`,
    ...layout('Vamos criar uma senha nova', `Recebemos um pedido para redefinir a senha da sua conta. Toque no botão para escolher uma senha nova.`, 'Criar senha nova', link, 'O link vale por 1 hora e só pode ser usado uma vez. Se não foi você, ignore este e-mail: sua senha continua a mesma.'),
  });
}
