import nodemailer, { type Transporter } from 'nodemailer';
import { devMailbox, emailTransport, env } from '../config/env.js';
import { logger } from './logger.js';

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

let transporter: Transporter | null = null;
function smtp(): Transporter {
  if (!transporter) {
    if (!env.SMTP_HOST) throw new Error('SMTP_HOST não configurado');
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      // não aceita certificado inválido: e-mail de senha não pode trafegar sem TLS confiável
      tls: { rejectUnauthorized: true },
    });
  }
  return transporter;
}

export const OUTBOX_KEY = 'dev:outbox';

/** Envia de verdade (SMTP) ou guarda na caixa de saída de desenvolvimento/testes. */
export async function sendMail(m: Mail): Promise<void> {
  if (emailTransport === 'smtp') {
    await smtp().sendMail({ from: env.MAIL_FROM ?? env.SMTP_USER, to: m.to, subject: m.subject, html: m.html, text: m.text });
    if (devMailbox) {
      // desenvolvimento: nada sai de verdade. Mostra onde ver o e-mail e os links dele, para clicar direto do terminal
      const links = [...new Set(m.text.match(/https?:\/\/\S+/g) ?? [])];
      logger.info({ to: m.to, subject: m.subject, links }, `e-mail de teste entregue no Mailpit: abra ${devMailbox}`);
      return;
    }
    logger.info({ to: m.to, subject: m.subject }, 'e-mail enviado');
    return;
  }
  const { redis } = await import('./redis.js');
  await redis.lpush(OUTBOX_KEY, JSON.stringify({ ...m, at: new Date().toISOString() }));
  await redis.ltrim(OUTBOX_KEY, 0, 199);
  logger.warn({ to: m.to, subject: m.subject, text: m.text }, 'e-mail NÃO enviado (EMAIL_TRANSPORT=outbox). Configure SMTP para enviar de verdade.');
}

/** Confere a conexão e a senha do SMTP (usado no boot e no script de teste). */
export async function verifySmtp(): Promise<void> {
  if (emailTransport === 'smtp') await smtp().verify();
}
