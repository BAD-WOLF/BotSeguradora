#!/bin/sh
# make dev: sobe o ambiente de desenvolvimento inteiro em containers e mostra os logs.
# DEV_SEM_LOGS=1 (make dev-d) sobe e volta para o terminal. FORCAR_INSTALL=1 (make dev-reinstalar) instala do zero.
set -eu
cd "$(dirname "$0")/../.."
HOST_UID=$(id -u)
HOST_GID=$(id -g)
export HOST_UID HOST_GID
if [ -f .env.dev ]; then
  set -- --env-file .env.dev
  # as portas do resumo no fim vêm do mesmo arquivo
  # shellcheck disable=SC1091
  . ./.env.dev
else
  set --
fi
# infra/docker-compose.dev.local.yml (opcional, fora do git): seus ajustes, ex. um serviço a mais
LOCAL=infra/docker-compose.dev.local.yml
dc() { if [ -f $LOCAL ]; then docker compose -f infra/docker-compose.dev.yml -f $LOCAL "$@"; else docker compose -f infra/docker-compose.dev.yml "$@"; fi; }
say() { printf '\033[1;32m[dev]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[dev]\033[0m %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || die "Docker não encontrado. No WSL: instale o Docker Desktop (com a integração WSL ligada) ou o Docker Engine no Ubuntu."
docker compose version >/dev/null 2>&1 || die "falta o plugin 'docker compose' (v2)."

# scripts de git da wiki (o que o npm install faria na sua máquina), com o seu usuário e só na primeira vez
if [ -d .git ] && command -v git >/dev/null 2>&1 && ! grep -qs sempraberto-wiki-hook "$(git rev-parse --git-path hooks)/pre-push"; then
  sh scripts/git/install-hooks.sh || say "não consegui instalar os scripts de git da wiki (siga sem eles; ver a página Documentação da wiki)"
fi

# o volume do node_modules é montado dentro do repositório: sem esta pasta, o Docker a criaria vazia com dono root
mkdir -p node_modules

say "preparando a imagem e o banco"
dc "$@" build -q
dc "$@" up -d --wait --remove-orphans postgres redis mailpit

say "dependências, motor de fluxos, migrações e dados de exemplo"
dc "$@" up -d --force-recreate --no-deps deps >/dev/null
dc "$@" logs -f --no-log-prefix deps
codigo=$(dc "$@" ps -a deps --format '{{.ExitCode}}')
[ "$codigo" = 0 ] || die "a preparação falhou (veja acima). Para reinstalar do zero: make dev-reinstalar"

say "API, painel, motor de fluxos e Efí de teste"
dc "$@" up -d --no-deps api web engine efi
if dc "$@" logs deps | grep -q "node_modules pronto"; then
  # dependências mudaram (primeira vez, git pull, reinstalação): processos antigos ainda têm as velhas na memória
  dc "$@" restart api web engine >/dev/null
fi

i=0
until [ "$(dc "$@" ps api --format '{{.Health}}')" = healthy ]; do
  i=$((i + 1))
  [ $i -le 90 ] || { dc "$@" logs --tail=60 api; die "a API não respondeu em 3 minutos (logs acima)"; }
  sleep 2
done

say "pronto"
cat <<EOF

  Painel     http://localhost:${DEV_WEB_PORT:-5173}    login admin@sempraberto.local / admin12345
  API        http://localhost:${DEV_API_PORT:-3000}    documentação em /api/docs
  E-mails    http://localhost:${DEV_MAIL_PORT:-8025}    Mailpit: todo e-mail do sistema cai aqui (nada sai de verdade)

  Salvou um arquivo? A API e o painel recarregam sozinhos.
  make dev-parar desliga tudo · make dev-logs mostra os logs · make dev-ajuda lista o resto

EOF
[ "${DEV_SEM_LOGS:-0}" = 1 ] && exit 0
say "logs (Ctrl+C só para de mostrar; os containers continuam rodando)"
dc "$@" logs -f --tail=0 api web engine
