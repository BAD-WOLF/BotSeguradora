#!/bin/sh
# Instala ou atualiza o Sempraberto num servidor, de uma vez, sem perguntas e sem editar arquivo:
#
#   DOMAIN=app.seudominio.com.br \
#   SUPERADMIN_EMAIL=voce@gmail.com \
#   SMTP_USER=voce@gmail.com SMTP_PASS='senha de app de 16 letras' \
#   sh infra/instalar.sh
#
# O que faz:
#   1. confere o que é obrigatório ANTES de mudar qualquer coisa (e diz exatamente o que falta);
#   2. instala o Docker se não houver (Linux, como root);
#   3. cria o .env com todos os segredos gerados na hora (JWT, chave de criptografia, senhas do banco, do Redis,
#      do Grafana, do super admin e a frase dos backups). Rodar de novo NUNCA troca um segredo que já existe:
#      só acrescenta o que faltar e atualiza o que você passar na linha de comando;
#   4. sobe tudo (docker compose up -d), espera a API responder e mostra o endereço e o login do super admin.
#
# Opcionais (na mesma linha de comando): ACME_EMAIL, SMTP_HOST, SMTP_PORT, MAIL_FROM, GOOGLE_CLIENT_ID,
# GOOGLE_CLIENT_SECRET, SUPERADMIN_PASSWORD, MONITORING=true (Prometheus + Grafana), REGISTRY e TAG (usar as
# imagens já publicadas no GHCR em vez de compilar no servidor), RCLONE_CONFIG_* e BACKUP_RCLONE_REMOTE (cópia dos backups
# criptografados para fora, ver a página Backup e restauração da wiki).
# Migrando de servidor: ENCRYPTION_KEY e BACKUP_PASSPHRASE antigas (são usadas no lugar de gerar novas; nunca
# substituem em silêncio uma que já esteja no .env).
# Só para testes do próprio script: INSTALAR_SEM_DOCKER=1 (gera/atualiza o .env e para).
set -eu

cd "$(dirname "$0")/.."
ENV_FILE=${ENV_FILE:-.env}
say() { printf '\033[1m[sempraberto]\033[0m %s\n' "$*"; }
fail() {
  printf '\033[31m[sempraberto] %s\033[0m\n' "$*" >&2
  exit 1
}

# ---------- valores atuais (do .env, se já existir) ----------
placeholder() { case "$1" in "" | *seudominio* | *troque* | seuemail@* | senha-de-app*) return 0 ;; *) return 1 ;; esac; }
# o Docker Compose lê "$" como variável dentro do .env: no arquivo, "$" vira "$$" (e volta ao ler)
current() { [ -f "$ENV_FILE" ] && sed -n "s/^$1=//p" "$ENV_FILE" | tail -1 | sed 's/\$\$/$/g' || true; }
pick() {
  # valor da linha de comando > valor atual do .env (se não for de exemplo) > padrão
  eval "v=\${$1:-}"
  if [ -z "$v" ]; then
    v=$(current "$1")
    placeholder "$v" && v=""
  fi
  [ -n "$v" ] || v=${2:-}
  printf '%s' "$v"
}

DOMAIN_V=$(pick DOMAIN)
SUPERADMIN_EMAIL_V=$(pick SUPERADMIN_EMAIL)
SMTP_USER_V=$(pick SMTP_USER)
SMTP_PASS_V=$(pick SMTP_PASS)

# ---------- 1. conferência (nada foi alterado até aqui) ----------
missing=""
placeholder "$DOMAIN_V" && missing="$missing\n  DOMAIN=app.seudominio.com.br            (endereço do painel; o DNS já precisa apontar para este servidor)"
placeholder "$SUPERADMIN_EMAIL_V" && missing="$missing\n  SUPERADMIN_EMAIL=voce@gmail.com         (login do dono da plataforma)"
placeholder "$SMTP_USER_V" && missing="$missing\n  SMTP_USER=voce@gmail.com                (conta que envia os e-mails de confirmação)"
placeholder "$SMTP_PASS_V" && missing="$missing\n  SMTP_PASS='abcd efgh ijkl mnop'         (senha de app: https://myaccount.google.com/apppasswords)"
if [ -n "$missing" ]; then
  fail "faltam informações. Rode de novo passando:$(printf "%b" "$missing")"
fi
printf '%s' "$DOMAIN_V" | grep -Eq '^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' || fail "DOMAIN inválido: $DOMAIN_V (use só o nome, sem https://)"
for e in "$SUPERADMIN_EMAIL_V" "$SMTP_USER_V"; do
  printf '%s' "$e" | grep -Eq '^[^@ ]+@[^@ ]+\.[^@ ]+$' || fail "e-mail inválido: $e"
done

# ---------- segredos ----------
rand_hex() { od -An -tx1 -N "$1" /dev/urandom | tr -d ' \n'; }
rand_b64() { head -c "$1" /dev/urandom | base64 | tr -d '\n'; }
secret() {
  # passado no comando (ex.: a chave antiga ao migrar de servidor) > o que já existe no .env > gerado agora.
  # Nunca troca em silêncio um segredo que já existe: trocar a ENCRYPTION_KEY perderia as sessões do WhatsApp.
  eval "dado=\${$1:-}"
  v=$(current "$1")
  if placeholder "$v"; then v=""; fi
  if [ -n "$dado" ] && [ -n "$v" ] && [ "$dado" != "$v" ]; then
    fail "o .env já tem outro $1. Para trocar de propósito, apague a linha $1 do .env e rode de novo"
  fi
  [ -n "$dado" ] && v=$dado
  [ -n "$v" ] || v=$2
  printf '%s' "$v"
}
JWT_SECRET_V=$(secret JWT_SECRET "$(rand_b64 48)")
ENCRYPTION_KEY_V=$(secret ENCRYPTION_KEY "$(rand_b64 32)")
POSTGRES_PASSWORD_V=$(secret POSTGRES_PASSWORD "$(rand_hex 24)")
REDIS_PASSWORD_V=$(secret REDIS_PASSWORD "$(rand_hex 24)")
GRAFANA_PASSWORD_V=$(secret GRAFANA_PASSWORD "$(rand_hex 16)")
BACKUP_PASSPHRASE_V=$(secret BACKUP_PASSPHRASE "$(rand_b64 33)")
SUPERADMIN_PASSWORD_V=${SUPERADMIN_PASSWORD:-$(secret SUPERADMIN_PASSWORD "$(rand_hex 12)")}
[ ${#SUPERADMIN_PASSWORD_V} -ge 12 ] || fail "SUPERADMIN_PASSWORD precisa ter pelo menos 12 caracteres"

# ---------- 3. .env ----------
[ -f "$ENV_FILE" ] && cp "$ENV_FILE" "$ENV_FILE.antes-da-instalacao"
setkv() {
  # troca a linha KEY=... ou acrescenta no fim (sem tocar nas outras linhas nem nos comentários)
  k=$1
  v=$(printf '%s' "$2" | sed 's/\$/$$/g')
  touch "$ENV_FILE"
  tmp="$ENV_FILE.tmp.$$"
  # valores vão pelo ambiente (awk -v interpretaria barras invertidas de uma senha)
  K="$k" V="$v" awk 'BEGIN{k=ENVIRON["K"]; v=ENVIRON["V"]; done=0} index($0, k"=")==1 {if(!done){print k"="v; done=1}; next} {print} END{if(!done) print k"="v}' "$ENV_FILE" >"$tmp"
  mv "$tmp" "$ENV_FILE"
}
if [ ! -f "$ENV_FILE" ]; then
  {
    echo "# Gerado por infra/instalar.sh em $(date -u +%Y-%m-%dT%H:%MZ). Segredos únicos deste servidor:"
    echo "# guarde uma cópia deste arquivo fora do servidor (gerenciador de senhas). Sem ENCRYPTION_KEY e"
    echo "# BACKUP_PASSPHRASE, as sessões do WhatsApp e os backups não voltam."
  } >"$ENV_FILE"
fi
setkv DOMAIN "$DOMAIN_V"
setkv ACME_EMAIL "$(pick ACME_EMAIL "$SUPERADMIN_EMAIL_V")"
setkv WEB_URL "https://$DOMAIN_V"
setkv API_URL "https://$DOMAIN_V"
setkv CORS_ORIGINS "https://$DOMAIN_V"
setkv JWT_SECRET "$JWT_SECRET_V"
setkv ENCRYPTION_KEY "$ENCRYPTION_KEY_V"
setkv POSTGRES_PASSWORD "$POSTGRES_PASSWORD_V"
setkv REDIS_PASSWORD "$REDIS_PASSWORD_V"
setkv GRAFANA_PASSWORD "$GRAFANA_PASSWORD_V"
setkv BACKUP_PASSPHRASE "$BACKUP_PASSPHRASE_V"
setkv SUPERADMIN_EMAIL "$SUPERADMIN_EMAIL_V"
setkv SUPERADMIN_PASSWORD "$SUPERADMIN_PASSWORD_V"
setkv SMTP_HOST "$(pick SMTP_HOST smtp.gmail.com)"
setkv SMTP_PORT "$(pick SMTP_PORT 465)"
setkv SMTP_USER "$SMTP_USER_V"
setkv SMTP_PASS "$SMTP_PASS_V"
setkv MAIL_FROM "$(pick MAIL_FROM "Sempraberto <$SMTP_USER_V>")"
setkv TRUST_PROXY_HOPS "$(pick TRUST_PROXY_HOPS 1)"
for k in GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET BACKUP_RCLONE_REMOTE REGISTRY TAG MONITORING; do
  v=$(pick "$k")
  [ -n "$v" ] && setkv "$k" "$v"
done
# configuração do rclone para o envio dos backups (RCLONE_CONFIG_<REMOTO>_<OPÇÃO>), passada na linha de comando
for k in $(env | sed -n 's/^\(RCLONE_CONFIG_[A-Za-z0-9_]*\)=.*/\1/p'); do
  setkv "$k" "$(printenv "$k")"
done
chmod 600 "$ENV_FILE"
rm -f "$ENV_FILE.antes-da-instalacao"
say ".env pronto (segredos gerados neste servidor; os que já existiam foram mantidos)"

[ -n "${INSTALAR_SEM_DOCKER:-}" ] && exit 0

# ---------- 2. Docker ----------
if ! command -v docker >/dev/null 2>&1; then
  [ "$(uname -s)" = Linux ] || fail "instale o Docker e rode de novo"
  [ "$(id -u)" = 0 ] || fail "o Docker não está instalado: rode como root (sudo) para eu instalar"
  say "instalando o Docker..."
  if command -v curl >/dev/null 2>&1; then curl -fsSL https://get.docker.com | sh >/dev/null; else wget -qO- https://get.docker.com | sh >/dev/null; fi
fi
docker compose version >/dev/null 2>&1 || fail "o Docker Compose (plugin 'docker compose') não está disponível"

# ---------- 4. sobe ----------
COMPOSE="docker compose -f infra/docker-compose.yml --env-file $ENV_FILE"
[ "$(pick MONITORING)" = true ] && COMPOSE="$COMPOSE --profile monitoring"
if [ -n "$(pick REGISTRY)" ] && [ -n "$(pick TAG)" ]; then
  say "baixando as imagens publicadas ($(pick REGISTRY), versão $(pick TAG))..."
  $COMPOSE pull --quiet
  $COMPOSE up -d --no-build --remove-orphans
else
  say "compilando e subindo (a primeira vez leva alguns minutos)..."
  $COMPOSE up -d --build --remove-orphans
fi

say "esperando a API responder..."
i=0
until $COMPOSE exec -T api node -e "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; do
  i=$((i + 1))
  [ $i -le 60 ] || {
    $COMPOSE logs --tail=50 api >&2
    fail "a API não respondeu em 5 minutos (logs acima)"
  }
  sleep 5
done

say "pronto!"
echo
echo "  Painel:       https://$DOMAIN_V   (o certificado HTTPS sai sozinho no primeiro acesso)"
echo "  Super admin:  $SUPERADMIN_EMAIL_V"
echo "  Senha:        $SUPERADMIN_PASSWORD_V"
[ "$(pick MONITORING)" = true ] && echo "  Grafana:      https://$DOMAIN_V/grafana  (admin / $GRAFANA_PASSWORD_V)"
echo
echo "  Guarde uma cópia do arquivo .env fora do servidor. Atualizar depois: make atualizar"
echo "  Google Agenda e Efí Bank se configuram no painel (Admin do SaaS), sem reiniciar nada."
