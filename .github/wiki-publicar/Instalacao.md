# Instalação

> **Para quem:** quem vai instalar num servidor. Um comando instala tudo; você não abre nem edita arquivo nenhum.  
> **Antes, leia:** [Produção: roteiro](Deploy)

## 1. Servidor e domínio

Precisa de uma VPS Linux (ex.: 2 vCPU / 4 GB para começar) com o DNS `app.seudominio.com.br` apontando para o IP. No
firewall, deixe abertas só as portas 80 e 443 (e o SSH, só com chave). O Docker é instalado pelo próprio script, se
faltar.

Checklist:

- [ ] VPS com Ubuntu ou Debian e acesso root (ou `sudo`) por SSH com chave
- [ ] no painel do seu domínio, um registro **A** de `app.seudominio.com.br` para o IP da VPS
- [ ] firewall com só 22 (SSH), 80 e 443 abertas

## 2. E-mail que envia as mensagens

O cadastro só funciona depois que a pessoa confirma o e-mail, por isso o instalador exige um SMTP.

**Com o seu Gmail** (bom para começar, limite do Google de ~500 e-mails/dia):

1. Em myaccount.google.com > Segurança, ative a **verificação em duas etapas**.
2. Em myaccount.google.com/apppasswords, crie uma senha de app chamada "Sempraberto".
3. Passe as 16 letras em `SMTP_PASS` no instalador.

Outro provedor (Brevo, SES, Resend...): ver [Serviços externos](Servicos-externos#e-mail).

## 3. Instalar

Com a senha de app em mãos, no servidor, como root (ou com `sudo -i`):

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
| `BACKUP_RCLONE_REMOTE`, `RCLONE_CONFIG_*` | não | envio automático dos backups criptografados (ver [Backup](Backup-e-restauracao)) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | não | mais fácil pelo painel (ver [Google Agenda](Servicos-externos#google-agenda)) |
| `ENCRYPTION_KEY`, `BACKUP_PASSPHRASE` | só ao migrar | as do servidor antigo, para as sessões e os backups continuarem abrindo ([como](Backup-e-restauracao#num-servidor-novo)) |
| `REGISTRY`, `TAG` | não | usa imagens prontas do GHCR em vez de compilar no servidor |

Qualquer outra variável de `.env.example` pode ir no `.env` depois; o instalador preserva o que já estiver lá.

## 4. Primeiro acesso

1. Abra `https://SEU_DOMINIO` e entre com o e-mail e a senha que o instalador mostrou no fim.
2. Copie `ENCRYPTION_KEY` e `BACKUP_PASSPHRASE` do `.env` (`/opt/sempraberto/.env`) para um gerenciador de senhas. Sem
   elas, num servidor novo, as sessões do WhatsApp e os backups não voltam.
3. Siga para [Serviços externos](Servicos-externos) para liberar o Google Agenda e a cobrança.

---

**Trilha 5. Produção** · Anterior: [Roteiro](Deploy) · Próximo: [Serviços externos](Servicos-externos)
