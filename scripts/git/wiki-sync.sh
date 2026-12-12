#!/bin/sh
# Mantém a wiki (submódulo em docs/) sincronizada com o GitHub, juntando o que foi editado pelo site da wiki
# e o que foi editado aqui no repositório. Chamado pelos hooks de git (ver install-hooks.sh), mas pode rodar à mão:
#
#   git wiki pull      baixa a wiki e junta com as edições locais (o mesmo que roda depois de cada git pull)
#   git wiki salvar    salva o que mudou em docs/ e envia a wiki ao GitHub na hora
#   (pelo caminho do script: sh scripts/git/wiki-sync.sh pull | commit | push | local)
#
# docs/ é a wiki viva: o repositório do código não registra versões dela (submódulo com ignore = all), então
# editar a documentação nunca gera conflito no código. O que conta é sempre a versão mais nova do GitHub.
#
# Conflitos: páginas .md se juntam sozinhas (merge=union: as duas versões ficam, e o script avisa quais revisar).
# Outros arquivos em conflito (imagens): a junção é desfeita, nada se perde, e o script explica o que fazer.
# Para pular uma vez: SKIP_WIKI_SYNC=1 git push (ou git push --no-verify).
set -u
MODE=${1:-pull}
[ -n "${SKIP_WIKI_SYNC:-}" ] && exit 0

[ "$MODE" = salvar ] && MODE=push

# Os hooks rodam com variáveis do repositório principal; o submódulo precisa das dele.
# O índice do commit em andamento é guardado para o passo final do modo "commit".
ORIG_INDEX=${GIT_INDEX_FILE:-}
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES 2>/dev/null

say() { printf '[wiki] %s\n' "$*" >&2; }
fail_soft() {
  # no push, falha de verdade (o código não pode apontar para uma wiki que não está no GitHub); no resto, só avisa
  say "$1"
  if [ "$MODE" = push ]; then
    say "push cancelado. Corrija e tente de novo, ou envie sem a wiki: SKIP_WIKI_SYNC=1 git push"
    exit 1
  fi
  exit 0
}

ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
cd "$ROOT" || exit 0
git config -f .gitmodules submodule.docs.url >/dev/null 2>&1 || exit 0
BRANCH=$(git config -f .gitmodules submodule.docs.branch 2>/dev/null || echo master)

# 1. docs/ baixado
if [ ! -e docs/.git ]; then
  git submodule update --init docs >/dev/null 2>&1 || fail_soft "não consegui baixar a wiki em docs/ (sem internet ou sem acesso)."
  say "wiki baixada em docs/"
fi
cd docs || exit 0
GD=$(git rev-parse --git-dir)

# 2. páginas de texto se juntam sozinhas num conflito (vale só para esta cópia, não vai para a wiki)
mkdir -p "$GD/info"
grep -qx '\*.md merge=union' "$GD/info/attributes" 2>/dev/null || echo '*.md merge=union' >>"$GD/info/attributes"

# 3. sai do "detached HEAD" que o submódulo usa por padrão, sem perder commits feitos nele
STASHED=0
dirty() { [ -n "$(git status --porcelain)" ]; }
if ! git symbolic-ref -q HEAD >/dev/null; then
  HERE=$(git rev-parse HEAD)
  if dirty; then git stash push -q -u -m "wiki-sync" && STASHED=1; fi
  if git show-ref -q --verify "refs/heads/$BRANCH"; then
    git checkout -q "$BRANCH"
    git merge-base --is-ancestor "$HERE" HEAD || git merge -q --no-edit "$HERE" >/dev/null 2>&1 || { git merge --abort; say "não consegui juntar a versão da wiki deste commit ($HERE) com o branch $BRANCH; ela continua salva no histórico."; }
  else
    git checkout -q -b "$BRANCH"
  fi
fi
git config "branch.$BRANCH.remote" >/dev/null 2>&1 || git branch -q --set-upstream-to="origin/$BRANCH" "$BRANCH" 2>/dev/null

if [ "$MODE" = local ]; then
  [ "$STASHED" = 1 ] && git stash pop -q
  exit 0
fi

# 4. edições locais: no commit e no push viram um commit da wiki; no pull ficam guardadas durante a junção
if dirty; then
  if [ "$MODE" = pull ]; then
    [ "$STASHED" = 1 ] || { git stash push -q -u -m "wiki-sync" && STASHED=1; }
  else
    [ "$STASHED" = 1 ] && { git stash pop -q; STASHED=0; }
    REF=$(git -C "$ROOT" symbolic-ref -q --short HEAD 2>/dev/null || echo "?")
    git add -A && git commit -q -m "Atualiza a documentação (pelo repositório, branch $REF)" ||
      fail_soft "não consegui salvar as mudanças da wiki (confira git config user.name e user.email)."
    say "mudanças em docs/ salvas na wiki"
  fi
fi

# 5. junta com o que mudou no GitHub (edições pelo site da wiki). O commit não usa a internet.
if [ "$MODE" = commit ]; then
  :
elif git fetch -q origin "$BRANCH" 2>/dev/null; then
  REMOTE="origin/$BRANCH"
  if ! git merge-base --is-ancestor "$REMOTE" HEAD; then
    BASE=$(git merge-base HEAD "$REMOTE" 2>/dev/null || true)
    BOTH=""
    if [ -n "$BASE" ]; then
      L=$(mktemp) R=$(mktemp)
      git diff --name-only "$BASE" HEAD | sort >"$L"
      git diff --name-only "$BASE" "$REMOTE" | sort >"$R"
      BOTH=$(comm -12 "$L" "$R" | tr '\n' ' ')
      rm -f "$L" "$R"
    fi
    if git merge -q --no-edit "$REMOTE" >/dev/null 2>&1; then
      [ -n "$BOTH" ] && say "editadas aqui e no site ao mesmo tempo, juntei as duas versões: $BOTH(revise se ficou algo repetido)"
    else
      LEFT=$(git diff --name-only --diff-filter=U | tr '\n' ' ')
      git merge --abort
      [ "$STASHED" = 1 ] && git stash pop -q
      fail_soft "conflito que não dá para juntar sozinho em: $LEFT. Nada foi perdido. Resolva em docs/: git merge origin/$BRANCH"
    fi
  fi
else
  [ "$STASHED" = 1 ] && git stash pop -q
  fail_soft "não consegui falar com a wiki no GitHub (sem internet?)."
fi

if [ "$STASHED" = 1 ]; then
  git stash pop -q || say "suas edições em docs/ voltaram com conflito: confira os arquivos marcados em docs/ (git status)."
fi

# 6. envia a wiki antes do código
if [ "$MODE" = push ] && [ -n "$(git rev-list "origin/$BRANCH..HEAD" 2>/dev/null)" ]; then
  git push -q origin "HEAD:$BRANCH" || fail_soft "não consegui enviar a wiki ao GitHub."
  say "wiki enviada ao GitHub"
fi

# 7. o código não registra versões da wiki: se o commit pegou o ponteiro (ex.: git commit -a depois de um pull da
#    wiki), ele volta ao que era. Para registrar de propósito: SKIP_WIKI_SYNC=1 git commit
if [ "$MODE" = commit ]; then
  cd "$ROOT" || exit 0
  IDX=${ORIG_INDEX:-$(git rev-parse --git-path index)}
  OLD=$(git rev-parse -q --verify HEAD:docs 2>/dev/null || true)
  NOW=$(GIT_INDEX_FILE=$IDX git ls-files -s -- docs | awk '{print $2}')
  if [ -n "$OLD" ] && [ -n "$NOW" ] && [ "$OLD" != "$NOW" ]; then
    GIT_INDEX_FILE=$IDX git update-index --cacheinfo "160000,$OLD,docs"
  fi
fi
exit 0
