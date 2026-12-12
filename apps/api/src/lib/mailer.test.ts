import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { simpleParser } from 'mailparser';
import { SMTPServer } from 'smtp-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Envio por SMTP de verdade, contra um servidor SMTP local criado no próprio teste
 * (com autenticação, como Gmail/Brevo/SES). Confere que a mensagem sai completa.
 */
const received: { from: string; to: string; subject: string; text: string; html: string }[] = [];
let server: SMTPServer;
let port = 0;

beforeAll(async () => {
  server = new SMTPServer({
    secure: false,
    authOptional: false,
    disabledCommands: ['STARTTLS'],
    allowInsecureAuth: true,
    onAuth(auth, _s, cb) {
      if (auth.username === 'remetente@gmail.com' && auth.password === 'senha-de-app') return cb(null, { user: auth.username });
      cb(new Error('credenciais inválidas'));
    },
    async onData(stream, session, cb) {
      const mail = await simpleParser(stream);
      received.push({ from: session.envelope.mailFrom ? (session.envelope.mailFrom as { address: string }).address : '', to: session.envelope.rcptTo[0]!.address, subject: mail.subject ?? '', text: mail.text ?? '', html: String(mail.html ?? '') });
      cb();
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server.server, 'listening');
  port = (server.server.address() as AddressInfo).port;
  Object.assign(process.env, {
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(port),
    SMTP_SECURE: 'false',
    SMTP_USER: 'remetente@gmail.com',
    SMTP_PASS: 'senha-de-app',
    MAIL_FROM: 'Sempraberto <remetente@gmail.com>',
    EMAIL_TRANSPORT: 'smtp',
  });
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe('mailer SMTP', () => {
  it('autentica e entrega o e-mail com HTML e texto pelo sendMail do sistema', async () => {
    const { sendMail, verifySmtp } = await import('./mailer.js');
    await verifySmtp();
    await sendMail({ to: 'cliente@gmail.com', subject: 'Confirme seu e-mail no Sempraberto', text: 'link: https://x/verificar-email?token=abc', html: '<a href="https://x/verificar-email?token=abc">Confirmar</a>' });
    expect(received.at(-1)).toMatchObject({ from: 'remetente@gmail.com', to: 'cliente@gmail.com', subject: 'Confirme seu e-mail no Sempraberto' });
    expect(received.at(-1)!.html).toContain('verificar-email?token=abc');
    expect(received.at(-1)!.text).toContain('verificar-email?token=abc');
  });

  it('recusa senha errada (como o Gmail sem senha de app)', async () => {
    const nodemailer = await import('nodemailer');
    const t = nodemailer.default.createTransport({ host: '127.0.0.1', port, secure: false, ignoreTLS: true, auth: { user: 'remetente@gmail.com', pass: 'senha-normal' } });
    await expect(t.verify()).rejects.toThrow();
  });
});
