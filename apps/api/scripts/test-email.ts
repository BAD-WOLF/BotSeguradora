/**
 * Testa o envio REAL de e-mail com as configurações do .env (SMTP_*):
 *   npx tsx scripts/test-email.ts seuemail@gmail.com
 * Gmail: ative a verificação em 2 etapas e crie uma "senha de app" em myaccount.google.com/apppasswords.
 */
import { emailTransport } from '../src/config/env.js';
import { sendMail, verifySmtp } from '../src/lib/mailer.js';

const to = process.argv[2];
if (!to) {
  console.error('uso: npx tsx scripts/test-email.ts destinatario@gmail.com');
  process.exit(1);
}
if (emailTransport !== 'smtp') {
  console.error('EMAIL_TRANSPORT não é smtp: configure SMTP_HOST, SMTP_USER, SMTP_PASS e MAIL_FROM');
  process.exit(1);
}
await verifySmtp();
await sendMail({ to, subject: 'Teste de e-mail do Sempraberto', text: 'Se você recebeu este e-mail, o envio está funcionando.', html: '<p>Se você recebeu este e-mail, o envio está <b>funcionando</b>.</p>' });
console.log(`enviado para ${to}`);
process.exit(0);
