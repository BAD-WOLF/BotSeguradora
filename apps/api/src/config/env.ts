import { z } from 'zod';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.string().default('info'),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('0.0.0.0'),
  /** URL pública do painel (redirects do Google, links) */
  WEB_URL: z.string().url().default('http://localhost:5173'),
  /** URL pública da API (callback OAuth) */
  API_URL: z.string().url().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().default('postgres://vagalu:vagalu@localhost:5432/vagalu'),
  DATABASE_POOL: z.coerce.number().default(10),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  /** segredo HS256 dos JWT (>= 32 chars) */
  JWT_SECRET: z.string().min(32).default('dev-secret-change-me-dev-secret-change-me'),
  /** chave AES-256 em base64 (32 bytes) para criptografar sessões do WhatsApp e tokens do Google */
  ENCRYPTION_KEY: z.string().default('ZGV2LWtleS1kZXYta2V5LWRldi1rZXktZGV2LWtleSE='),
  /** sharding do gateway Baileys: cada réplica atende instâncias cujo hash % COUNT == INDEX */
  GATEWAY_SHARD_INDEX: z.coerce.number().default(0),
  GATEWAY_SHARD_COUNT: z.coerce.number().default(1),
  WA_BROWSER_NAME: z.string().default('Vagalu'),
  WA_MAX_QR_ATTEMPTS: z.coerce.number().default(5),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /** e-mail do super admin criado no seed */
  SUPERADMIN_EMAIL: z.string().email().optional(),
  SUPERADMIN_PASSWORD: z.string().optional(),
  /** permite cadastro público de novas empresas (self-service) */
  ALLOW_SIGNUP: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
  TRIAL_DAYS: z.coerce.number().default(14),
  /**
   * Link do checkout do seu provedor (Asaas, Mercado Pago, Stripe...). Variáveis: {plan} {cycle} {tenant} {email}.
   * Ex.: https://pay.seudominio.com/assinar?plano={plan}&ciclo={cycle}&ref={tenant}
   */
  BILLING_CHECKOUT_URL: z.string().url().optional(),
  /** Só para teste/demonstração: troca o plano na hora, sem cobrança. Nunca use em produção real. */
  BILLING_SELF_SERVE: z.enum(['true', 'false']).default('false'),
  METRICS_TOKEN: z.string().optional(),
  /**
   * E-mails de verdade (confirmação de conta, redefinição de senha) por SMTP.
   * Gmail pessoal: SMTP_HOST=smtp.gmail.com, SMTP_PORT=465, SMTP_USER=voce@gmail.com, SMTP_PASS=<senha de app>.
   * Também serve Brevo, Amazon SES, SendGrid, Resend, Zoho, Locaweb... (qualquer SMTP).
   */
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(465),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  /** remetente. Com Gmail, use o próprio endereço do SMTP_USER */
  MAIL_FROM: z.string().optional(),
  /** "smtp" envia de verdade; "outbox" só guarda (desenvolvimento e testes automáticos, nunca em produção) */
  EMAIL_TRANSPORT: z.enum(['smtp', 'outbox']).optional(),
  /** domínios aceitos no cadastro (separados por vírgula). Padrão: só Gmail, para barrar e-mails temporários */
  ALLOWED_EMAIL_DOMAINS: z.string().default('gmail.com'),
  /** armazenamento de imagens: "local" (pasta/volume compartilhado) ou "s3" (AWS S3, Cloudflare R2, MinIO, Backblaze B2...) */
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  UPLOADS_DIR: z.string().default('./uploads'),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  /** tamanho máximo de cada imagem enviada (MB) */
  MEDIA_MAX_MB: z.coerce.number().default(8),
  /** tentativas de login/cadastro por minuto por IP (proteção contra força bruta) */
  AUTH_RATE_LIMIT: z.coerce.number().default(10),
});

export const env = Env.parse(process.env);
export const isProd = env.NODE_ENV === 'production';
export const emailTransport: 'smtp' | 'outbox' = env.EMAIL_TRANSPORT ?? (env.SMTP_HOST ? 'smtp' : 'outbox');

if (isProd && emailTransport === 'outbox' && process.env.CI !== 'true') {
  throw new Error('Configure o envio de e-mails (SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM) para produção');
}

if (isProd && env.JWT_SECRET.startsWith('dev-secret')) {
  throw new Error('Defina JWT_SECRET em produção');
}
if (isProd && env.ENCRYPTION_KEY === 'ZGV2LWtleS1kZXYta2V5LWRldi1rZXktZGV2LWtleSE=') {
  throw new Error('Defina ENCRYPTION_KEY em produção (openssl rand -base64 32)');
}
