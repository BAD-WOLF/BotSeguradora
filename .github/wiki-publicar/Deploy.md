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

```mermaid
flowchart TB
  ini(["sh infra/instalar.sh"]) --> conf{"faltou DOMAIN, SUPERADMIN_EMAIL,<br/>SMTP_USER ou SMTP_PASS?"}
  conf -->|sim| lista["diz exatamente o que falta<br/>e não mexe em nada"]
  conf -->|não| env[".env (permissão 600)<br/>gera os segredos que ainda não existem:<br/>JWT_SECRET, ENCRYPTION_KEY, senhas do Postgres,<br/>Redis e Grafana, frase dos backups, senha do super admin"]
  env --> docker{"Docker instalado?"}
  docker -->|não| instala["instala o Docker"] --> sobe
  docker -->|sim| sobe["docker compose up<br/>(ou pull das imagens com REGISTRY e TAG)"]
  sobe --> espera{"API responde em /api/health?<br/>(até 5 min)"}
  espera -->|não| logs["mostra os logs e falha"]
  espera -->|sim| fim["mostra endereço, login e senha do super admin"]
```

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

```mermaid
flowchart LR
  subgraph manual["no servidor"]
    ma(["make atualizar"]) --> pull["git pull"] --> inst["instalar.sh de novo<br/>(mesmos segredos)"]
  end
  subgraph gh["pelo GitHub"]
    tag(["tag v*"]) --> ci["deploy.yml: imagens no GHCR"] --> ssh["SSH no servidor:<br/>login no GHCR com o token da execução,<br/>git checkout da tag, pull das imagens"]
  end
  inst --> mig["API sobe, roda as migrações<br/>e responde /api/health"]
  ssh --> mig
```

## 5. Escalar

- **API / worker**: aumente `deploy.replicas` no compose.
- **Gateway**: cada réplica é um shard. Para 3 shards, duplique o serviço `gateway` como `gateway-0`, `gateway-1`,
  `gateway-2` com `GATEWAY_SHARD_INDEX=0/1/2` e `GATEWAY_SHARD_COUNT=3` em **todos** os serviços (api e worker também
  precisam saber o total para rotear comandos). Mudar o total redistribui os números entre os shards: faça numa janela de
  manutenção. Referência: ~300–500 números por shard com 1 vCPU / 1,5 GB.
- Postgres e Redis gerenciados (RDS, Cloud SQL, Upstash, etc.) são o próximo passo quando sair de uma VPS.
- Kubernetes: api/worker como Deployment + HPA; gateway como StatefulSet (índice do pod = shard).

```mermaid
flowchart LR
  traefik["Traefik"] --> api1["api"] & api2["api"] & api3["api ..."]
  api1 & api2 & api3 --> redis[("Redis")]
  redis --> g0["gateway-0<br/>GATEWAY_SHARD_INDEX=0"] & g1["gateway-1<br/>GATEWAY_SHARD_INDEX=1"] & g2["gateway-2<br/>GATEWAY_SHARD_INDEX=2"]
  redis --> w1["worker"] & w2["worker ..."]
  g0 & g1 & g2 & api1 & w1 --> pg[("Postgres")]
```

Todos com `GATEWAY_SHARD_COUNT=3`.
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

```mermaid
flowchart LR
  pg[("Postgres")] -->|"pg_dump diário"| dump["./backups<br/>7 diários, 4 semanais, 6 mensais<br/>(texto puro)"]
  dump -->|"backup-cripto, de hora em hora:<br/>cada dump novo"| enc["./backups/encrypted<br/>AES-256 com BACKUP_PASSPHRASE<br/>(guarda 30 dias)"]
  enc -->|"rclone, se BACKUP_RCLONE_REMOTE existir"| fora["S3, B2, R2, Drive..."]
  dump -. "nunca sai do servidor" .-x fora
```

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

```mermaid
flowchart LR
  push(["push ou PR"]) --> unit["Typecheck, unitários e build<br/>+ testes dos scripts da wiki"]
  unit --> integ["Integração: Postgres e Redis reais,<br/>migrações do zero, API em modo produção<br/>com a Efí de teste, smoke com ataques,<br/>Playwright (computador e celular)"]
  unit --> dev["make dev do zero: painel, API,<br/>Mailpit, recarga, node_modules"]
  unit --> img["build das imagens Docker"]
  push --> audit["auditoria de dependências"]
  push --> wiki{"commit traz<br/>.github/wiki-publicar/?"}
  wiki -->|sim| pub["wiki.yml publica as páginas"]
  tag(["tag v*"]) --> deploy["deploy.yml: imagens no GHCR<br/>e atualização por SSH"]
  bot(["Dependabot, semanal"]) --> push
```

- Secrets do `deploy.yml`: `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`. O login no GHCR é feito sozinho com o token
  da própria execução. O servidor precisa ter passado pela instalação (seção 1) uma vez.
- `wiki.yml`: ver [Contribuindo](Contribuindo).

## 10. Atualizar o Baileys

O WhatsApp muda o protocolo com frequência; mantenha `baileys` atualizado (o Dependabot abre PR semanal).
Teste em um número de homologação antes de liberar: `npm i baileys@latest -w @sempraberto/api`.
