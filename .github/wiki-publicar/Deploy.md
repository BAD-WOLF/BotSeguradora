# Deploy

Tudo é automático: um comando instala, outro atualiza. Você não abre nem edita arquivo nenhum no servidor.

## 1. Instalar

Precisa de uma VPS Linux (ex.: 2 vCPU / 4 GB para começar) com o DNS `app.seudominio.com.br` apontando para o IP. No
firewall, deixe abertas só as portas 80 e 443 (e o SSH, só com chave). O Docker é instalado pelo próprio script, se
faltar.

Antes, crie a senha de app do Gmail que vai enviar os e-mails (ver [E-mail](#3-e-mail)). Depois, como root:

```bash
git clone https://github.com/BAD-WOLF/BotSeguradora.git /opt/sempraberto && cd /opt/sempraberto
DOMAIN=app.seudominio.com.br SUPERADMIN_EMAIL=voce@gmail.com \
SMTP_USER=voce@gmail.com SMTP_PASS='abcd efgh ijkl mnop' \
  sh infra/instalar.sh
```

O `infra/instalar.sh`:

1. confere os dados antes de mexer em qualquer coisa e, se faltar algum, diz exatamente qual;
2. gera o `.env` (permissão 600) com todos os segredos fortes: `JWT_SECRET`, `ENCRYPTION_KEY`, senhas do Postgres, do
   Redis e do Grafana, frase dos backups e a senha do super admin;
3. instala o Docker se ele não existir, sobe tudo e espera a API responder;
4. no fim, mostra o endereço, o login do super admin e a senha gerada.

Na primeira subida, a API roda as migrações e cria o **super admin** sozinha (a conta que enxerga todas as empresas).
O Traefik emite o certificado HTTPS. Não existe seed para rodar à mão em produção.

Rodar o script de novo é seguro: segredos já gerados **nunca são trocados** (trocar a `ENCRYPTION_KEY` perderia as
sessões do WhatsApp), e só mudam os valores que você passar. Exemplo, para trocar só a senha do Gmail:

```bash
SMTP_PASS='nova senha de app' sh infra/instalar.sh
```

| Variável do instalador | Obrigatória | Para quê |
|---|---|---|
| `DOMAIN` | sim | endereço do painel e da API |
| `SUPERADMIN_EMAIL` | sim | login do super admin (e e-mail do certificado HTTPS, se `ACME_EMAIL` faltar) |
| `SMTP_USER`, `SMTP_PASS` | sim | conta que envia os e-mails (Gmail por padrão) |
| `SUPERADMIN_PASSWORD` | não | gerada se faltar (12+ caracteres) |
| `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM` | não | outro provedor de e-mail (padrão: `smtp.gmail.com`, 465) |
| `MONITORING=true` | não | sobe também Prometheus e Grafana (fica gravado) |
| `BACKUP_RCLONE_REMOTE`, `RCLONE_CONFIG_*` | não | envio automático dos backups criptografados (ver [Backup](#8-backup)) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | não | mais fácil pelo painel (ver [Google Agenda](#2-google-agenda)) |
| `REGISTRY`, `TAG` | não | usa imagens prontas do GHCR em vez de compilar no servidor |

Qualquer outra variável de `.env.example` pode ir no `.env` depois; o instalador preserva o que já estiver lá.

## 2. Google Agenda

Configurado **pelo painel**, sem reiniciar nada:

1. console.cloud.google.com: crie o projeto e ative a **Google Calendar API**.
2. Google Auth Platform: público externo, escopos `calendar.events` e `calendar.readonly`. Para clientes fora da sua
   organização, o Google exige **verificação do app** (prazo de algumas semanas): comece cedo.
3. Clientes: crie um cliente **Aplicativo da Web**. O URI de redirecionamento exato aparece no painel, em
   **Admin do SaaS > Google Agenda** (`https://SEU_DOMINIO/api/google/callback`).
4. No mesmo cartão do painel, cole o ID do cliente e a chave secreta e salve. Vale na hora: as empresas já podem
   conectar a agenda em **Configurações > Google**.

A chave fica criptografada no banco e o painel nunca a mostra de volta. `GOOGLE_CLIENT_ID`/`SECRET` no `.env` continuam
funcionando como alternativa; o que for salvo no painel tem prioridade.

## 3. E-mail

O cadastro só aceita **@gmail.com** e a conta só funciona depois do link de confirmação; "Esqueci minha senha" também é
por e-mail. Por isso o instalador exige SMTP.

**Com o seu Gmail** (bom para começar, limite do Google de ~500 e-mails/dia):

1. Em myaccount.google.com > Segurança, ative a **verificação em duas etapas**.
2. Em myaccount.google.com/apppasswords, crie uma senha de app chamada "Sempraberto".
3. Passe as 16 letras em `SMTP_PASS` no instalador.

O worker confere o SMTP ao iniciar: no log aparece "SMTP ok" ou o motivo do erro (ex.: senha de app errada). Para ver:
`make logs`.

**Ao crescer**, use um provedor transacional (Brevo, Amazon SES, Resend, SendGrid) com domínio próprio (SPF/DKIM no
DNS). Basta rodar o instalador com `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` e `MAIL_FROM` novos.

## 4. Atualizar

```bash
cd /opt/sempraberto && make atualizar
```

Puxa o código novo e roda o instalador de novo (mesmos segredos, migrações automáticas, espera a API responder).
Com deploy pelo GitHub (ver [CI/CD](#9-cicd)), nem isso: criar a tag `v*` atualiza o servidor.

## 5. Escalar

- **API / worker**: aumente `deploy.replicas` no compose.
- **Gateway**: cada réplica é um shard. Para 3 shards, duplique o serviço `gateway` como `gateway-0`, `gateway-1`,
  `gateway-2` com `GATEWAY_SHARD_INDEX=0/1/2` e `GATEWAY_SHARD_COUNT=3` em **todos** os serviços (api e worker também
  precisam saber o total para rotear comandos). Mudar o total redistribui os números entre os shards: faça numa janela de
  manutenção. Referência: ~300–500 números por shard com 1 vCPU / 1,5 GB.
- Postgres e Redis gerenciados (RDS, Cloud SQL, Upstash, etc.) são o próximo passo quando sair de uma VPS.
- Kubernetes: api/worker como Deployment + HPA; gateway como StatefulSet (índice do pod = shard).
- Com mais de uma réplica da API atrás de outro balanceador, ajuste `TRUST_PROXY_HOPS` ao número de proxies.

## 6. Monitoramento

Instale (ou rode de novo) com `MONITORING=true`:

```bash
MONITORING=true sh infra/instalar.sh
```

Grafana em `https://SEU_DOMINIO/grafana` (usuário admin, senha mostrada no fim da instalação e gravada em
`GRAFANA_PASSWORD`), com o Prometheus já configurado como fonte. O Prometheus lê as métricas pela rede interna (API
`:9100`, gateway `:9101`, worker `:9102`). Alertas sugeridos: `sempraberto_wa_instances{status="connected"}` caindo,
taxa de 5xx, fila `webhooks` crescendo.

## 7. Cobrança (Efí Bank) e imagens

**Efí**: tudo pelo **Admin do SaaS** (passo a passo em [Planos e cobrança](Planos-e-cobranca)). O instalador já deixa
`API_URL` em HTTPS público, que é onde a Efí entrega os avisos de pagamento.

**Fotos dos menus**:

- `STORAGE_DRIVER=local` (padrão): volume Docker `uploads`, compartilhado entre `api` e `gateway`. Só funciona com todos
  os containers no mesmo servidor. Cópia: `make backup-uploads`.
- `STORAGE_DRIVER=s3`: qualquer serviço compatível com S3, recomendado ao escalar para mais de um servidor. Cloudflare R2
  é barato e não cobra saída: `S3_ENDPOINT=https://<conta>.r2.cloudflarestorage.com`, `S3_REGION=auto`.
- Toda imagem é validada pelo conteúdo, tem a rotação corrigida, perde os metadados (GPS, câmera), é reduzida a 1600px e
  convertida para JPEG. Limite por arquivo: `MEDIA_MAX_MB`. Espaço total por plano: `storageMb` em `billing/plans.ts`.

## 8. Backup

Funciona sozinho, sem nenhum comando:

1. O serviço `backup` faz `pg_dump` diário em `./backups` (7 diários, 4 semanais, 6 mensais).
2. O serviço `backup-cripto` cria, para cada dump novo, uma cópia **criptografada** (AES-256) em `./backups/encrypted`,
   com a `BACKUP_PASSPHRASE` gerada na instalação. Guarda 30 dias.
3. Se `BACKUP_RCLONE_REMOTE` estiver no `.env`, ele mesmo envia as cópias criptografadas para fora do servidor.

O dump original tem as conversas e os contatos em texto puro e **nunca sai do servidor**: só a cópia criptografada é
enviada.

**Envio para fora** (recomendado): o rclone é configurado só por variáveis, sem arquivo nem tela de configuração, e o
instalador as grava no `.env`. Exemplo com Backblaze B2 (Amazon S3, Cloudflare R2 e outros seguem o mesmo padrão,
`RCLONE_CONFIG_<NOME>_<OPÇÃO>`):

```bash
BACKUP_RCLONE_REMOTE=b2:meu-bucket/sempraberto \
RCLONE_CONFIG_B2_TYPE=b2 RCLONE_CONFIG_B2_ACCOUNT=id-da-chave RCLONE_CONFIG_B2_KEY=chave-de-aplicativo \
  sh infra/instalar.sh
```

Pode ir já na primeira instalação, na mesma linha de comando.

**Restaurar** (a frase é lida do `.env`):

```bash
make restore FILE=backups/daily/sempraberto-20261210.sql.gz
make restore-encrypted FILE=backups/encrypted/sempraberto-20261210-030000.sql.gz.enc
```

`make backup-now` faz um backup na hora (a cópia criptografada sai em até 1 hora).

Num servidor novo, sem o `.env` antigo, só a `BACKUP_PASSPHRASE` abre os backups e só a `ENCRYPTION_KEY` abre as sessões
do WhatsApp e os tokens do Google. Copie as duas do `.env` para um gerenciador de senhas logo depois de instalar.

## 9. CI/CD

- `ci.yml` (**Testes**): a cada push e PR roda typecheck, unitários, migrações do zero, a API em modo produção com a
  Efí de teste, o smoke (com os ataques de segurança), o Playwright, o build das imagens e a auditoria de dependências.
- `deploy.yml`: ao criar uma tag `v*`, publica as imagens no GHCR e atualiza o servidor por SSH. O login no GHCR é feito
  sozinho com o token da própria execução. Secrets do repositório: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`.
  O servidor precisa ter passado pela instalação (seção 1) uma vez.
- `wiki.yml`: publica páginas na wiki quando um commit traz a pasta `.github/wiki-publicar/` (ver [Contribuindo](Contribuindo)).
- Dependabot abre PRs semanais de atualização.

## 10. Atualizar o Baileys

O WhatsApp muda o protocolo com frequência; mantenha `baileys` atualizado (o Dependabot abre PR semanal).
Teste em um número de homologação antes de liberar: `npm i baileys@latest -w @sempraberto/api`.
