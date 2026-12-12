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
  DATABASE_URL: z.string().default('postgres://sempraberto:sempraberto@localhost:5432/sempraberto'),
  DATABASE_POOL: z.coerce.number().default(10),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  /** segredo HS256 dos JWT (>= 32 chars) */
  JWT_SECRET: z.string().min(32).default('dev-secret-change-me-dev-secret-change-me'),
  /** chave AES-256 em base64 (32 bytes) para criptografar sessões do WhatsApp e tokens do Google */
  ENCRYPTION_KEY: z.string().default('ZGV2LWtleS1kZXYta2V5LWRldi1rZXktZGV2LWtleSE='),
  /** sharding do gateway Baileys: cada réplica atende instâncias cujo hash % COUNT == INDEX */
  GATEWAY_SHARD_INDEX: z.coerce.number().default(0),
  GATEWAY_SHARD_COUNT: z.coerce.number().default(1),
  WA_BROWSER_NAME: z.string().default('Sempraberto'),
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
   * Cobrança da assinatura. "efi": Pix com vencimento ou boleto com Pix pela Efí Bank.
   * "manual": a fatura sai com as instruções abaixo e o dono marca como paga no Admin do SaaS.
   * O que for salvo no Admin do SaaS vale mais que estas variáveis.
   */
  BILLING_PROVIDER: z.enum(['efi', 'manual']).default('manual'),
  BILLING_MANUAL_INSTRUCTIONS: z.string().default('Faça um Pix para a chave informada pelo suporte e envie o comprovante. O plano é liberado assim que confirmarmos.'),
  /** dias para pagar cada fatura */
  BILLING_DUE_DAYS: z.coerce.number().int().min(1).max(30).default(5),
  /** multa (%) e juros ao mês (%) depois do vencimento */
  BILLING_FINE_PERCENT: z.coerce.number().min(0).max(10).default(2),
  BILLING_INTEREST_PERCENT_MONTH: z.coerce.number().min(0).max(10).default(1),
  /** dias depois do vencimento em que a cobrança ainda pode ser paga (Efí dá baixa depois) */
  BILLING_CANCEL_AFTER_DAYS: z.coerce.number().int().min(0).max(60).default(30),
  /** dias de atraso até suspender o painel e o robô (pagou, volta sozinho) */
  BILLING_SUSPEND_AFTER_DAYS: z.coerce.number().int().min(1).default(7),
  /** upgrade com diferença menor que isto muda o plano sem cobrar */
  BILLING_MIN_CHARGE_CENTS: z.coerce.number().int().min(0).default(250),
  /** "Simular pagamento" nas faturas (modo manual). Só para testes e demonstração. */
  BILLING_ALLOW_SIMULATED_PAYMENTS: z.enum(['true', 'false']).default('false'),

  /** Efí Bank: credenciais da aplicação (Efí > API > Aplicações). Valem para o ambiente de EFI_ENVIRONMENT. */
  EFI_ENVIRONMENT: z.enum(['production', 'sandbox']).default('production'),
  EFI_CLIENT_ID: z.string().optional(),
  EFI_CLIENT_SECRET: z.string().optional(),
  /** certificado da aplicação: texto PEM (certificado + chave), PEM em base64 ou caminho de um .pem/.p12 */
  EFI_CERTIFICATE: z.string().optional(),
  EFI_PRIVATE_KEY: z.string().optional(),
  EFI_CERTIFICATE_PASSWORD: z.string().default(''),
  /** chave Pix da conta Efí que recebe (CPF/CNPJ, e-mail, telefone ou aleatória) */
  EFI_PIX_KEY: z.string().optional(),
  /** token secreto que vai na URL dos avisos de pagamento (gerado sozinho se vazio) */
  EFI_WEBHOOK_TOKEN: z.string().optional(),
  EFI_TIMEOUT_MS: z.coerce.number().int().default(30_000),
  /** só para testes: aponta para uma Efí falsa */
  EFI_PIX_URL: z.string().url().optional(),
  EFI_CHARGES_URL: z.string().url().optional(),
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
  /** só no desenvolvimento: endereço da caixa de e-mails de teste (Mailpit), mostrado no painel e nos logs */
  DEV_MAILBOX_URL: z.string().url().optional(),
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
  /**
   * Quantos proxies confiáveis ficam na frente da API (Traefik = 1). O IP do cliente vem do X-Forwarded-For
   * só até esse número de saltos: um visitante não consegue inventar outro IP para fugir do limite de tentativas.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  /** pedidos por minuto por IP em toda a API (no CI todos os testes saem do mesmo IP, então lá ele é maior) */
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).default(300),
  /** tentativas de login/cadastro por minuto por IP (proteção contra força bruta) */
  AUTH_RATE_LIMIT: z.coerce.number().default(10),
});

export const env = Env.parse(process.env);
export const isProd = env.NODE_ENV === 'production';
export const emailTransport: 'smtp' | 'outbox' = env.EMAIL_TRANSPORT ?? (env.SMTP_HOST ? 'smtp' : 'outbox');
/**
 * Caixa de e-mails de teste (Mailpit) do make dev: só fora de produção e só quando o SMTP é o local. Com um SMTP de
 * verdade no .env.dev, os e-mails saem de verdade e o painel volta a mandar abrir o Gmail.
 */
export const devMailbox: string | null =
  !isProd && env.DEV_MAILBOX_URL && emailTransport === 'smtp' && /^(mailpit|localhost|127\.0\.0\.1)$/.test(env.SMTP_HOST ?? '')
    ? env.DEV_MAILBOX_URL.replace(/\/$/, '')
    : null;

if (isProd && emailTransport === 'outbox' && process.env.CI !== 'true') {
  throw new Error('Configure o envio de e-mails (SMTP_HOST, SMTP_USER, SMTP_PASS, MAIL_FROM) para produção');
}

// pagamento simulado em produção liberaria qualquer plano de graça
if (isProd && env.BILLING_ALLOW_SIMULATED_PAYMENTS === 'true' && process.env.CI !== 'true') {
  throw new Error('BILLING_ALLOW_SIMULATED_PAYMENTS=true não pode ser usado em produção');
}

if (isProd && env.JWT_SECRET.startsWith('dev-secret')) {
  throw new Error('Defina JWT_SECRET em produção');
}
if (isProd && env.ENCRYPTION_KEY === 'ZGV2LWtleS1kZXYta2V5LWRldi1rZXktZGV2LWtleSE=') {
  throw new Error('Defina ENCRYPTION_KEY em produção (openssl rand -base64 32)');
}
