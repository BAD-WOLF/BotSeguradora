#!/bin/sh
# Liga o Sempraberto na Upsun (chamado pelo .upsun/config.yaml).
set -eu
for v in SMTP_USER SMTP_PASS SUPERADMIN_EMAIL SUPERADMIN_PASSWORD; do
  eval "x=\${$v:-}"
  [ -n "$x" ] || { echo "[sempraberto] falta a variável env:$v (console da Upsun: Settings > Variables)" >&2; falta=1; }
done
# sem as variáveis não há o que ligar: espera antes de sair, para não reiniciar sem parar
[ -z "${falta:-}" ] || { sleep 30; exit 1; }

# um ambiente de teste é uma cópia do banco: se ligasse o robô, usaria a mesma sessão do WhatsApp da produção
# (que cairia) e mandaria lembretes e cobranças em dobro. Fora da produção, só o painel e a API.
ROLE=api
[ "${PLATFORM_ENVIRONMENT_TYPE:-}" = production ] && ROLE=all
cd apps/api
exec node dist/main.js "$ROLE"
