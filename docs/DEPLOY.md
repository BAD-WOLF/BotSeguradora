# Deploy

## 1. Servidor

VPS Linux com Docker e Docker Compose (ex.: 2 vCPU / 4 GB para começar). Aponte o DNS `app.seudominio.com.br`
para o IP e libere as portas 80 e 443.

```bash
git clone <seu-repo> /opt/sempraberto && cd /opt/sempraberto
cp .env.example .env
openssl rand -base64 48   # → JWT_SECRET
openssl rand -base64 32   # → ENCRYPTION_KEY  (guarde! sem ela as sessões do WhatsApp não abrem)
nano .env
docker compose -f infra/docker-compose.yml --env-file .env up -d --build
docker compose -f infra/docker-compose.yml --env-file .env exec api node dist/db/seed.js   # opcional: super admin + demo
```

O Traefik emite o certificado HTTPS sozinho. As migrações rodam quando a `api` sobe.

> Defina `SUPERADMIN_EMAIL` e `SUPERADMIN_PASSWORD` no `.env` antes de rodar o seed; troque a senha no primeiro acesso.

## 2. Google Agenda

1. console.cloud.google.com → novo projeto → ative **Google Calendar API**.
2. Tela de consentimento OAuth (externo), escopos `calendar.events` e `calendar.readonly`. Para clientes fora da sua
   organização, o Google exige **verificação do app** (prazo de algumas semanas): comece cedo.
3. Credenciais → ID do cliente OAuth (aplicativo da Web) → URI de redirecionamento: `https://SEU_DOMINIO/api/google/callback`.
4. Preencha `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` e reinicie `api` e `worker`.

## 3. E-mail (obrigatório)

O cadastro só aceita **@gmail.com** (barra e-mails temporários) e a conta só funciona depois que a pessoa toca no link de
confirmação. "Esqueci minha senha" também é por e-mail. Por isso o envio precisa estar configurado: em produção a API
**não sobe** sem SMTP.

**Com o seu Gmail** (bom para começar, limite do Google de ~500 e-mails/dia):
1. Em myaccount.google.com → Segurança, ative a **verificação em duas etapas**.
2. Abra myaccount.google.com/apppasswords, crie uma senha de app chamada "Sempraberto" e copie as 16 letras.
3. No `.env`: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=seuemail@gmail.com`, `SMTP_PASS=<as 16 letras>`,
   `MAIL_FROM=Sempraberto <seuemail@gmail.com>`.
4. Teste o envio real (na sua máquina, com o mesmo `.env`): `cd apps/api && npx tsx scripts/test-email.ts seuemail@gmail.com`.

**Ao crescer**, use um provedor de e-mail transacional (Brevo, Amazon SES, Resend, SendGrid) com domínio próprio
(configure SPF/DKIM no DNS para não cair no spam). Só mudam as variáveis `SMTP_*`.

O envio passa pela fila `emails` (worker), com 5 tentativas. No log do worker aparece "SMTP ok" ao iniciar, ou o motivo
do erro (ex.: senha de app errada).

## 4. Escalar

- **API / worker**: aumente `deploy.replicas` no compose.
- **Gateway**: cada réplica é um shard. Para 3 shards, duplique o serviço `gateway` como `gateway-0`, `gateway-1`,
  `gateway-2` com `GATEWAY_SHARD_INDEX=0/1/2` e `GATEWAY_SHARD_COUNT=3` em **todos** os serviços (api e worker também
  precisam saber o total para rotear comandos). Mudar o total redistribui os números entre os shards: faça numa janela de
  manutenção (`docker compose up -d` em todos de uma vez). Referência: ~300–500 números por shard com 1 vCPU / 1,5 GB.
- Postgres e Redis gerenciados (RDS, Cloud SQL, Upstash, etc.) são o próximo passo quando sair de uma VPS.
- Kubernetes: api/worker como Deployment + HPA; gateway como StatefulSet (índice do pod = shard).

## 5. Monitoramento

```bash
docker compose -f infra/docker-compose.yml --env-file .env --profile monitoring up -d
```

Grafana em `https://SEU_DOMINIO/grafana` (admin / `GRAFANA_PASSWORD`), com o Prometheus já configurado como fonte.
Alertas sugeridos: `sempraberto_wa_instances{status="connected"}` caindo, taxa de 5xx, fila `webhooks` crescendo.
Com `METRICS_TOKEN` definido, configure `authorization` no job `api` do Prometheus.

## 6. Imagens (fotos dos menus)

- `STORAGE_DRIVER=local` (padrão): ficam no volume Docker `uploads`, compartilhado entre `api` e `gateway`. Simples, mas só
  funciona com todos os containers no mesmo servidor. Faça backup com `make backup-uploads`.
- `STORAGE_DRIVER=s3`: qualquer serviço compatível com S3. Recomendado ao escalar para mais de um servidor.
  Cloudflare R2 é barato e não cobra saída: `S3_ENDPOINT=https://<conta>.r2.cloudflarestorage.com`, `S3_REGION=auto`.
- Toda imagem é validada pelo conteúdo, tem a rotação corrigida, perde os metadados (GPS, câmera), é reduzida a 1600px e
  convertida para JPEG. Limite por arquivo: `MEDIA_MAX_MB`. Espaço total por plano: `storageMb` em `billing/plans.ts`.

## 7. Backup e restauração

O serviço `backup` faz `pg_dump` diário em `./backups` (7 diários, 4 semanais, 6 mensais).

**O dump tem as conversas e os contatos dos clientes em texto puro** (as sessões do WhatsApp e os tokens do Google vão
criptografados). Nunca leve `./backups` para fora do servidor assim: gere a cópia criptografada e envie só ela.

```bash
make backup-now
BACKUP_PASSPHRASE='frase longa guardada fora do servidor' make backup-encrypt
rclone copy backups/encrypted remoto:sempraberto        # S3, Backblaze B2, Google Drive...
make restore FILE=backups/daily/sempraberto-20261210.sql.gz
BACKUP_PASSPHRASE='...' make restore-encrypted FILE=backups/encrypted/sempraberto-20261210.sql.gz.enc
```

Guarde a `ENCRYPTION_KEY` e a `BACKUP_PASSPHRASE` em local seguro e separado do servidor (gerenciador de senhas):
sem elas, o backup não volta.

## 8. CI/CD

- `ci.yml`: a cada PR roda typecheck, testes, migrações do zero e build.
- `deploy.yml`: ao criar uma tag `v*`, publica as imagens no GHCR e faz deploy via SSH.
  Secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`. No servidor, faça `docker login ghcr.io` uma vez.

## 9. Atualizar o Baileys

O WhatsApp muda o protocolo com frequência; mantenha `baileys` atualizado (o Dependabot abre PR semanal).
Teste em um número de homologação antes de liberar: `npm i baileys@latest -w @sempraberto/api`.
