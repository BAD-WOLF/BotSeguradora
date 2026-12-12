# Deploy

## 1. Servidor

VPS Linux com Docker e Docker Compose (ex.: 2 vCPU / 4 GB para começar). Aponte o DNS `app.seudominio.com.br`
para o IP. No firewall, deixe abertas só as portas 80 e 443 (e o SSH, só com chave).

```bash
git clone https://github.com/BAD-WOLF/BotSeguradora.git /opt/sempraberto && cd /opt/sempraberto
cp .env.example .env
openssl rand -base64 48   # → JWT_SECRET
openssl rand -base64 32   # → ENCRYPTION_KEY  (guarde fora do servidor! sem ela as sessões do WhatsApp não abrem)
openssl rand -hex 24      # → POSTGRES_PASSWORD, REDIS_PASSWORD e GRAFANA_PASSWORD (uma para cada)
nano .env
docker compose -f infra/docker-compose.yml --env-file .env up -d --build
docker compose -f infra/docker-compose.yml --env-file .env exec api node dist/db/seed.js   # super admin (+ demo)
```

O Traefik emite o certificado HTTPS sozinho. As migrações rodam quando a `api` sobe.

O compose **não sobe** sem `POSTGRES_PASSWORD`, `REDIS_PASSWORD` e `GRAFANA_PASSWORD`, e a API não inicia em produção
com segredos de exemplo, sem SMTP ou com pagamento simulado ligado. O seed exige `SUPERADMIN_EMAIL` e
`SUPERADMIN_PASSWORD` (12+ caracteres): essa conta enxerga todas as empresas.

Variáveis que costumam ficar esquecidas:

| Variável | Para quê |
|---|---|
| `WEB_URL` / `API_URL` | endereços públicos do painel e da API (links dos e-mails, Google, avisos da Efí) |
| `TRUST_PROXY_HOPS` | proxies na frente da API (Traefik = 1); define de onde vem o IP real do visitante |
| `METRICS_TOKEN` | só se quiser ler `/api/metrics` pela internet; o Prometheus do compose lê pela rede interna |
| `TRIAL_DAYS` | dias do teste grátis (14) |

A lista completa, comentada, está em `.env.example`.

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
- Com mais de uma réplica da API atrás de outro balanceador, ajuste `TRUST_PROXY_HOPS` ao número de proxies.

## 5. Monitoramento

```bash
docker compose -f infra/docker-compose.yml --env-file .env --profile monitoring up -d
```

Grafana em `https://SEU_DOMINIO/grafana` (admin / `GRAFANA_PASSWORD`, sem cadastro nem acesso anônimo), com o
Prometheus já configurado como fonte. O Prometheus lê as métricas pela rede interna (API `:9100`, gateway `:9101`,
worker `:9102`). Alertas sugeridos: `sempraberto_wa_instances{status="connected"}` caindo, taxa de 5xx, fila
`webhooks` crescendo.

## 6. Cobrança (Efí Bank)

Configure pelo **Admin do SaaS** depois do primeiro deploy (passo a passo em [Planos e cobrança](Planos-e-cobranca)).
No servidor, só duas coisas importam: `API_URL` precisa ser **HTTPS público** (a Efí entrega os avisos de pagamento
lá) e a imagem da API já traz o `openssl`, usado para ler o certificado `.p12`.

## 7. Imagens (fotos dos menus)

- `STORAGE_DRIVER=local` (padrão): ficam no volume Docker `uploads`, compartilhado entre `api` e `gateway`. Simples, mas só
  funciona com todos os containers no mesmo servidor. Faça backup com `make backup-uploads`.
- `STORAGE_DRIVER=s3`: qualquer serviço compatível com S3. Recomendado ao escalar para mais de um servidor.
  Cloudflare R2 é barato e não cobra saída: `S3_ENDPOINT=https://<conta>.r2.cloudflarestorage.com`, `S3_REGION=auto`.
- Toda imagem é validada pelo conteúdo, tem a rotação corrigida, perde os metadados (GPS, câmera), é reduzida a 1600px e
  convertida para JPEG. Limite por arquivo: `MEDIA_MAX_MB`. Espaço total por plano: `storageMb` em `billing/plans.ts`.

## 8. Backup e restauração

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

## 9. CI/CD

- `ci.yml` (**Testes**): a cada push e PR roda typecheck, unitários, migrações do zero, a API em modo produção com a
  Efí de teste, o smoke (com os ataques de segurança), o Playwright, o build das imagens e a auditoria de dependências.
- `deploy.yml`: ao criar uma tag `v*`, publica as imagens no GHCR e faz deploy via SSH.
  Secrets: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`. No servidor, faça `docker login ghcr.io` uma vez.
- `wiki.yml`: publica páginas na wiki quando um commit traz a pasta `.github/wiki-publicar/` (ver [Contribuindo](Contribuindo)).
- Dependabot abre PRs semanais de atualização.

## 10. Atualizar o Baileys

O WhatsApp muda o protocolo com frequência; mantenha `baileys` atualizado (o Dependabot abre PR semanal).
Teste em um número de homologação antes de liberar: `npm i baileys@latest -w @sempraberto/api`.
