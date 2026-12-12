#!/bin/sh
# Instala em .git/hooks os scripts que mantêm a wiki (docs/) sincronizada a cada pull, commit, push e troca de branch.
# Roda sozinho no "npm install" (script "prepare"); pode rodar à mão: sh scripts/git/install-hooks.sh
# Hooks que já existiam são guardados como <nome>.local e continuam rodando antes dos nossos.
set -u
# CI, ou dentro do container do make dev (lá o usuário é root e o .git é o seu: quem instala é o make dev, fora)
[ -n "${CI:-}${SEMPRABERTO_SEM_HOOKS:-}" ] && exit 0
ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0   # fora de um repositório git (ex.: build do Docker)
HOOKS=$(cd "$ROOT" && git rev-parse --git-path hooks)
case "$HOOKS" in /*) ;; *) HOOKS="$ROOT/$HOOKS" ;; esac
mkdir -p "$HOOKS"
MARK="# sempraberto-wiki-hook"

write_hook() {
  name=$1
  body=$2
  file="$HOOKS/$name"
  if [ -f "$file" ] && ! grep -q "$MARK" "$file"; then
    mv "$file" "$file.local"
  fi
  cat >"$file" <<EOF
#!/bin/sh
$MARK (gerado por scripts/git/install-hooks.sh; edite lá)
[ -x "\$0.local" ] && { "\$0.local" "\$@" || exit \$?; }
S="\$(git rev-parse --show-toplevel)/scripts/git/wiki-sync.sh"
[ -f "\$S" ] || exit 0
$body
EOF
  chmod +x "$file"
}

# depois de "git pull" com merge
write_hook post-merge 'sh "$S" pull'
# depois de "git pull --rebase" (não depois de "commit --amend")
write_hook post-rewrite '[ "${1:-}" = rebase ] && sh "$S" pull; exit 0'
# ao trocar de branch: só arruma docs/ localmente, sem internet
write_hook post-checkout '[ "${3:-0}" = 1 ] && sh "$S" local; exit 0'
# antes de cada commit: salva na wiki o que mudou em docs/ (sem internet; vai para o GitHub no push)
write_hook pre-commit 'sh "$S" commit'
# antes de enviar o código: junta com a wiki do GitHub e envia a wiki primeiro (falha = push cancelado)
write_hook pre-push 'sh "$S" push'

# atalho: git wiki salvar | pull
git -C "$ROOT" config alias.wiki '!sh "$(git rev-parse --show-toplevel)/scripts/git/wiki-sync.sh"'

# deixa docs/ pronto, já na versão mais nova (sem internet, fica na versão do clone)
sh "$ROOT/scripts/git/wiki-sync.sh" pull
echo "[wiki] scripts de git instalados em $HOOKS"
