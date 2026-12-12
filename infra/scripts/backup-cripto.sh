#!/bin/sh
# Roda dentro do serviço "backup-cripto" do compose. A cada hora:
#   - cada backup novo do Postgres (backups/last/*.sql.gz) ganha uma cópia criptografada em backups/encrypted/
#     (AES-256, chave BACKUP_PASSPHRASE, gerada pelo infra/instalar.sh);
#   - cópias criptografadas com mais de 30 dias são apagadas daqui;
#   - se BACKUP_RCLONE_REMOTE estiver definido (ex.: "b2:meu-bucket/sempraberto"), as cópias criptografadas vão
#     para fora do servidor com o rclone, configurado só por variáveis RCLONE_CONFIG_* no .env.
# O dump original (em texto) nunca sai do servidor.
set -u
apk add --no-cache openssl rclone >/dev/null 2>&1 || echo "[backup-cripto] não consegui instalar openssl/rclone (sem internet?)"
mkdir -p /backups/encrypted
while true; do
  if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
    echo "[backup-cripto] BACKUP_PASSPHRASE vazia: rode infra/instalar.sh para gerar"
  else
    for f in /backups/last/*.sql.gz; do
      [ -f "$f" ] || continue
      case "$f" in *latest*) continue ;; esac
      out="/backups/encrypted/$(basename "$f").enc"
      [ -f "$out" ] && continue
      if openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -in "$f" -out "$out.tmp"; then
        mv "$out.tmp" "$out"
        echo "[backup-cripto] criado $(basename "$out")"
      else
        rm -f "$out.tmp"
      fi
    done
    find /backups/encrypted -name '*.enc' -mtime +30 -delete 2>/dev/null
    if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
      rclone copy /backups/encrypted "$BACKUP_RCLONE_REMOTE" --include '*.enc' && echo "[backup-cripto] enviado para $BACKUP_RCLONE_REMOTE"
    fi
  fi
  sleep 3600
done
