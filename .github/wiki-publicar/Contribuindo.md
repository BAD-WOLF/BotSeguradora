# Contribuindo

## Código

- Todo trabalho entra por **PR** no `develop`. Branches: `feat/...`, `fix/...`, `docs/...`.
- O workflow **Testes** precisa passar (ver [Primeiros passos](Primeiros-passos)). O `master` só recebe o que vai
  para produção, e o deploy acontece ao criar uma tag `v*` (ver [Deploy](Deploy)).
- PRs empilhados (um em cima do outro): faça o merge com **"Create a merge commit"**, não com squash. Com squash, os
  PRs seguintes da pilha entram em conflito.
- Sem emojis em código, textos do painel e documentação: ícones são SVG (`apps/web/src/components/icons.tsx`).

## Esta wiki é a pasta `docs/`

A documentação mora na wiki do GitHub, e o repositório do código a traz como **submódulo** em `docs/`. Dá para editar
pelos dois lados:

- **pelo site da wiki** (botão "Edit" em cada página), bom para ajustes rápidos;
- **pelo repositório**, editando `docs/*.md` no editor, bom para mudanças junto com o código.

Os scripts de git (`scripts/git/`) juntam as duas edições. Eles são instalados em `.git/hooks` sozinhos no primeiro
`make dev` (ou no `npm install` fora do Docker); para instalar à mão: `sh scripts/git/install-hooks.sh`.

| Quando | O que acontece |
|---|---|
| `git clone` + `make dev` (ou `npm install`) | baixa a wiki em `docs/`, na versão mais nova |
| `git pull` (com código novo) | baixa também as edições feitas pelo site e junta com as suas |
| `git commit` | o que você mudou em `docs/` vira um commit da wiki (sem internet) |
| `git push` | envia a wiki antes do código; se a wiki não puder ser enviada, o push é cancelado |
| trocar de branch | só arruma `docs/` localmente |

Atalhos:

- `git wiki salvar`: mudou só a documentação? Salva e envia a wiki na hora, sem precisar de commit no código.
- `git wiki pull`: traz as edições feitas pelo site quando não há código novo (o `git pull` sem código novo não roda
  hook nenhum).

O código **não registra versões da wiki**: o submódulo está com `ignore = all` e o hook de commit desfaz qualquer
mudança no ponteiro. A wiki é documentação viva, o que vale é sempre a versão mais nova do GitHub. Por isso duas pessoas
mexendo na documentação ao mesmo tempo nunca causam conflito no código. Para registrar uma versão de propósito:
`SKIP_WIKI_SYNC=1 git commit`.

### Conflitos

- **Páginas (`.md`) editadas aqui e no site ao mesmo tempo** se juntam sozinhas: as duas versões ficam no arquivo,
  e o script avisa quais páginas revisar (pode ter ficado um trecho repetido).
- **Outros arquivos (imagens) em conflito**: a junção é desfeita, nada se perde, e o push é cancelado com a explicação.
  Resolva dentro de `docs/` (por exemplo, `cd docs && git merge origin/master`, escolha a versão, `git commit`) e
  rode `git push` de novo.
- **Sem internet ou sem acesso à wiki**: o push é cancelado para não deixar edição para trás. Para enviar só o
  código: `SKIP_WIKI_SYNC=1 git push`. A edição fica guardada e vai no próximo push ou `git wiki salvar`.

### Testes dos scripts

`npm run test:git` (também roda no CI) simula o GitHub com dois repositórios locais e repete os casos difíceis:
edição pelo site e pelo repositório na mesma linha, arquivo binário em conflito, sem internet, troca de branch,
`pull --rebase` e duas pessoas editando ao mesmo tempo.

### Publicar páginas pelo GitHub Actions

Para publicar na wiki a partir de um PR (quando não dá para enviar a wiki da sua máquina), coloque as páginas em
`.github/wiki-publicar/`. Ao enviar, o workflow `wiki.yml` copia as páginas para a wiki, apaga a pasta e registra a
versão publicada em `docs/`.
