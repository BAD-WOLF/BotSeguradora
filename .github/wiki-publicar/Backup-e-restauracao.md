# Backup e restauração

> **Para quem:** quem opera o servidor.  
> **Antes, leia:** [Instalação](Instalacao)

## Como funciona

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

## Envio para fora do servidor

Recomendado: se o servidor sumir, o backup não pode sumir junto.

o rclone é configurado só por variáveis, sem arquivo nem tela de configuração, e o
instalador as grava no `.env`. Exemplo com Backblaze B2 (Amazon S3, Cloudflare R2 e outros seguem o mesmo padrão,
`RCLONE_CONFIG_<NOME>_<OPÇÃO>`):

```bash
BACKUP_RCLONE_REMOTE=b2:meu-bucket/sempraberto \
RCLONE_CONFIG_B2_TYPE=b2 RCLONE_CONFIG_B2_ACCOUNT=id-da-chave RCLONE_CONFIG_B2_KEY=chave-de-aplicativo \
  sh infra/instalar.sh
```

Pode ir já na primeira instalação, na mesma linha de comando.

## Restaurar

A frase dos backups criptografados é lida do `.env`:

```bash
make restore FILE=backups/daily/sempraberto-20261210.sql.gz
make restore-encrypted FILE=backups/encrypted/sempraberto-20261210-030000.sql.gz.enc
```

`make backup-now` faz um backup na hora (a cópia criptografada sai em até 1 hora).

Num servidor novo, sem o `.env` antigo, só a `BACKUP_PASSPHRASE` abre os backups e só a `ENCRYPTION_KEY` abre as sessões
do WhatsApp e os tokens do Google. Copie as duas do `.env` para um gerenciador de senhas logo depois de instalar.

### Num servidor novo

1. Instale normalmente ([Instalação](Instalacao)), passando também `ENCRYPTION_KEY` e `BACKUP_PASSPHRASE` antigas no
   comando do instalador (ele mantém valores que você passa e não gera outros).
2. Copie o arquivo `.sql.gz.enc` para `backups/encrypted/` no servidor novo.
3. `make restore-encrypted FILE=backups/encrypted/<arquivo>`.
4. Confira o login e os números de WhatsApp. Se a `ENCRYPTION_KEY` for outra, os números pedem o QR de novo.

Teste uma restauração numa máquina separada antes de precisar dela.

---

**Trilha 5. Produção** · Anterior: [Serviços externos](Servicos-externos) · Próximo: [Atualização e CI/CD](Atualizacao-e-CI-CD)
