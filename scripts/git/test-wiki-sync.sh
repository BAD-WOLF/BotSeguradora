#!/bin/sh
# Teste dos scripts de git da wiki, sem internet: dois repositórios "remotos" locais (código e wiki) fazem o papel do
# GitHub, e duas pessoas (A e B) editam a wiki pelo repositório enquanto "o site" edita direto na wiki.
# Uso: sh scripts/git/test-wiki-sync.sh   (roda no CI)
set -eu
SRC=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
export HOME="$T/home" GIT_CONFIG_NOSYSTEM=1
unset CI
mkdir -p "$HOME"
git config --global user.name Teste
git config --global user.email teste@example.com
git config --global init.defaultBranch master
git config --global protocol.file.allow always
git config --global advice.detachedHead false

ok() { printf 'ok %s\n' "$*"; }
die() {
  printf 'FALHOU: %s\n' "$*" >&2
  exit 1
}

# "GitHub": wiki com uma página e o repositório do código com docs/ como submódulo
git init -q --bare "$T/wiki.git"
git clone -q "$T/wiki.git" "$T/site" 2>/dev/null
(cd "$T/site" && printf 'linha 1\nlinha 2\nlinha 3\n' >Home.md && git add . && git commit -qm "página inicial" && git push -q origin master)
git init -q --bare "$T/main.git"
git clone -q "$T/main.git" "$T/seed" 2>/dev/null
(
  cd "$T/seed"
  mkdir -p scripts/git && cp "$SRC/wiki-sync.sh" "$SRC/install-hooks.sh" scripts/git/
  echo "código" >app.txt
  git submodule add -q -b master "$T/wiki.git" docs
  git config -f .gitmodules submodule.docs.ignore all
  git add . && git commit -qm "projeto com a wiki em docs/" && git push -q origin master
)

pessoa() { git clone -q "$T/main.git" "$T/$1" 2>/dev/null && (cd "$T/$1" && sh scripts/git/install-hooks.sh >/dev/null 2>&1); }
site() { (cd "$T/site" && git pull -q && eval "$1" && git commit -qam "$2" && git push -q origin master); }
wiki_has() { (cd "$T/site" && git pull -q && grep -q "$1" "$2"); }

pessoa A
[ -f "$T/A/docs/Home.md" ] || die "npm install/instalação não baixou a wiki"
git -C "$T/A/docs" symbolic-ref -q HEAD >/dev/null || die "docs/ ficou em detached HEAD"
ok "instalação baixa a wiki e deixa docs/ num branch"

# 1a. código e wiki no mesmo commit: a edição vira commit da wiki; o código não registra nada da wiki
cd "$T/A"
POINTER=$(git rev-parse HEAD:docs)
echo "Instalação" >docs/Instalacao.md
echo "mudança" >>app.txt
git commit -qam "código e documentação" 2>/dev/null || die "commit com código e docs/ não aconteceu"
git -C docs log -1 --format=%s | grep -q "Atualiza a documentação" || die "edição não virou commit da wiki"
[ "$(git rev-parse HEAD:docs)" = "$POINTER" ] || die "o commit do código mudou o ponteiro da wiki"
[ -z "$(git status --porcelain)" ] || die "git status não ficou limpo: $(git status --porcelain)"
ok "commit com código e docs/ salva a edição na wiki, sem mexer no código"

# 2. push: a wiki vai junto
git push -q origin master 2>/dev/null
wiki_has Instalação Instalacao.md || die "wiki não foi enviada no push"
ok "push envia a wiki junto com o código"

# 1b. só a wiki mudou: git wiki salvar envia na hora, sem commit no código
HEADA=$(git rev-parse HEAD)
echo "Requisitos" >docs/Requisitos.md
git wiki salvar 2>/dev/null || die "git wiki salvar falhou"
wiki_has Requisitos Requisitos.md || die "git wiki salvar não enviou a wiki"
[ "$(git rev-parse HEAD)" = "$HEADA" ] || die "git wiki salvar criou commit no código"
ok "git wiki salvar envia a wiki na hora, sem commit no código"

# 3. outra pessoa: pull traz o código e a wiki nova
pessoa B
cd "$T/B" && [ -f docs/Instalacao.md ] || die "clone novo sem a página nova"
site 'echo "linha do site" >>Home.md' "edição pelo site"
(cd "$T/A" && echo "a" >>app.txt && git commit -qam "A mexe no código" 2>/dev/null && git push -q origin master 2>/dev/null)
git pull -q 2>/dev/null
grep -q "linha do site" docs/Home.md || die "pull não trouxe a edição feita pelo site"
ok "pull com código novo traz também as edições feitas pelo site da wiki"
site 'echo "só no site" >>Home.md' "outra edição pelo site"
git wiki pull 2>/dev/null
grep -q "só no site" docs/Home.md || die "git wiki pull não trouxe a edição do site"
ok "git wiki pull traz edições do site mesmo sem código novo"

# 4. mesma página editada no site e aqui (linhas diferentes): junta sozinho
cd "$T/A"
site 'sed -i "s/linha 1/linha 1 (site)/" Home.md' "site muda a linha 1"
sed -i 's/linha 3/linha 3 (repositório)/' docs/Home.md
git wiki salvar 2>"$T/err" || { cat "$T/err"; die "salvar falhou com edições em linhas diferentes"; }
wiki_has "linha 1 (site)" Home.md && wiki_has "linha 3 (repositório)" Home.md || die "junção perdeu uma das edições"
ok "mesma página editada no site e no repositório: as duas edições ficam"

# 5. mesma linha nos dois lados: as duas versões ficam e o script avisa
site 'sed -i "s/linha 2/linha 2 versão do site/" Home.md' "site muda a linha 2"
sed -i 's/linha 2/linha 2 versão do repositório/' docs/Home.md
git wiki salvar 2>"$T/err" || {
  cat "$T/err"
  die "salvar falhou num conflito de texto"
}
grep -q "juntei as duas versões: Home.md" "$T/err" || die "não avisou qual página revisar"
wiki_has "versão do site" Home.md && wiki_has "versão do repositório" Home.md || die "conflito de texto perdeu um lado"
ok "conflito na mesma linha: as duas versões ficam e o script avisa o que revisar"

# 6. conflito em arquivo que não é texto: nada se perde e o push é cancelado com explicação
site 'printf "\001\002site" >logo.bin && git add logo.bin' "logo pelo site"
printf '\001\002repo' >docs/logo.bin
echo "c" >>app.txt && git commit -qam "código junto com o logo" 2>/dev/null
if git push -q origin master 2>"$T/err"; then die "push passou com conflito em arquivo binário"; fi
grep -q "logo.bin" "$T/err" || die "não explicou o conflito"
[ "$(cat docs/logo.bin)" = "$(printf '\001\002repo')" ] || die "versão local do arquivo se perdeu"
ok "conflito em arquivo binário: push cancelado, nada perdido, mensagem clara"
(cd docs && git fetch -q && git merge -q -X theirs --no-edit origin/master >/dev/null)
git push -q origin master 2>/dev/null || die "push depois de resolver"
ok "depois de resolver, o push segue"

# 7. sem acesso à wiki: o push é cancelado; SKIP_WIKI_SYNC=1 libera
echo "mais" >>docs/Instalacao.md
echo "d" >>app.txt && git commit -qam "mais código" 2>/dev/null
git -C docs remote set-url origin "$T/nao-existe.git"
if git push -q origin master 2>/dev/null; then die "push passou sem conseguir enviar a wiki"; fi
SKIP_WIKI_SYNC=1 git push -q origin master 2>/dev/null || die "SKIP_WIKI_SYNC não liberou o push"
git -C docs remote set-url origin "$T/wiki.git"
git wiki salvar 2>/dev/null && wiki_has mais Instalacao.md || die "a edição feita sem internet não foi enviada depois"
ok "sem acesso à wiki o push é cancelado; SKIP_WIKI_SYNC=1 libera"

# 8. trocar de branch e pull --rebase
git checkout -q -b outra 2>/dev/null && git checkout -q master 2>/dev/null
git -C docs symbolic-ref -q HEAD >/dev/null || die "troca de branch deixou docs/ em detached HEAD"
cd "$T/B"
site 'echo "rebase" >>Home.md' "edição para o rebase"
echo "b" >app-b.txt && git add app-b.txt && git commit -qm "B mexe no código" 2>/dev/null
git pull -q --rebase 2>/dev/null
grep -q "rebase" docs/Home.md || die "pull --rebase não trouxe a wiki"
grep -q "Requisitos" docs/Requisitos.md || die "B não recebeu as páginas de A"
ok "troca de branch e pull --rebase mantêm docs/ certo"

# 9. duas pessoas editando a documentação ao mesmo tempo: nenhum conflito no código
cd "$T/A" && git pull -q 2>/dev/null
echo "por A" >docs/A.md && echo "a2" >>app.txt && git commit -qam "A" 2>/dev/null
cd "$T/B" && echo "por B" >docs/B.md && echo "b2" >>app-b.txt && git add app-b.txt && git commit -qm "B" 2>/dev/null
(cd "$T/A" && git push -q origin master 2>/dev/null) || die "push de A"
git pull -q --rebase 2>/dev/null || die "pull de B com as duas mexendo na documentação deu conflito"
git push -q origin master 2>/dev/null || die "push de B"
wiki_has "por A" A.md && wiki_has "por B" B.md || die "uma das edições se perdeu"
ok "duas pessoas mexendo na documentação ao mesmo tempo: sem conflito no código, as duas edições na wiki"

[ "$(git -C "$T/A" log --format=%H -- docs | wc -l)" = 1 ] || die "algum commit do código mudou o ponteiro da wiki"
ok "nenhum commit do código registrou versão da wiki (só o primeiro)"

echo "todos os testes dos scripts da wiki passaram"
