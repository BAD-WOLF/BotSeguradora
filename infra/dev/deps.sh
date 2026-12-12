#!/bin/sh
# Serviço "deps" do make dev: roda uma vez antes da API e do painel, e deixa tudo pronto.
#
# node_modules (volume nomeado, separado do seu repositório):
#   1. já em dia com o package-lock.json?                 usa como está (segundos)
#   2. existe um node_modules no seu repositório (fora)?   se as versões e os binários servem, copia para o volume
#   3. senão                                               instala aqui dentro (npm), e essa instalação vale
# Depois: compila o motor de fluxos e aplica migrações + dados de exemplo (idempotente).
#
# FORCAR_INSTALL=1 ignora o volume e o node_modules de fora e instala do zero (make dev-reinstalar).
set -eu
cd /app
U=${HOST_UID:-1000}
G=${HOST_GID:-1000}
NM=/app/node_modules
FORA=/repo-host/node_modules
log() { echo "[deps] $*"; }

assinatura() {
  # muda quando o lockfile, algum package.json, a versão do Node ou a arquitetura mudam
  { cat package-lock.json package.json packages/*/package.json apps/*/package.json; node -p 'process.versions.modules + process.arch'; } | sha256sum | cut -c1-16
}
QUER=$(assinatura)
TEM=$(cat "$NM/.sempraberto-deps" 2>/dev/null || true)

limpar_volume() { find "$NM" -mindepth 1 -maxdepth 1 -exec rm -rf {} +; }

if [ "${FORCAR_INSTALL:-0}" != 1 ] && [ "$TEM" = "$QUER" ]; then
  log "node_modules em dia (volume)"
else
  pronto=0
  if [ "${FORCAR_INSTALL:-0}" != 1 ] && [ -f "$FORA/.package-lock.json" ]; then
    if node infra/dev/check-modules.mjs "$FORA"; then
      log "usando o node_modules do seu repositório (copiando para o volume)"
      limpar_volume
      cp -a "$FORA/." "$NM/"
      if node infra/dev/check-modules.mjs --nativo; then pronto=1; else log "binários de fora são de outro sistema"; fi
    else
      log "o node_modules do seu repositório não bate com o package-lock.json"
    fi
  fi
  if [ $pronto = 0 ]; then
    log "instalando as dependências aqui dentro (npm)"
    limpar_volume
    # npm install com o lockfile instala exatamente as mesmas versões do npm ci; o npm ci não serve aqui porque tenta
    # apagar a própria pasta node_modules, que é o ponto de montagem do volume
    SEMPRABERTO_SEM_HOOKS=1 npm install --no-save --prefer-offline --no-audit --no-fund
    node infra/dev/check-modules.mjs "$NM"
    node infra/dev/check-modules.mjs --nativo || { log "a instalação terminou, mas um pacote nativo não funciona nesta imagem"; exit 1; }
  fi
  echo "$QUER" > "$NM/.sempraberto-deps"
  chown -R "$U:$G" "$NM"
  log "node_modules pronto"
fi

log "compilando o motor de fluxos"
npm run -s build -w @sempraberto/flow-engine
chown -R "$U:$G" packages/flow-engine/dist

log "migrações e dados de exemplo"
npm run -s seed -w @sempraberto/api

log "tudo pronto"
