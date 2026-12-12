# Contribuindo

## Código

- Todo trabalho entra por **PR** no `develop`. Branches: `feat/...`, `fix/...`, `docs/...`.
- O workflow **Testes** precisa passar (ver [Primeiros passos](Primeiros-passos)). O `master` só recebe o que vai
  para produção, e o deploy acontece ao criar uma tag `v*` (ver [Deploy](Deploy)).
- PRs empilhados (um em cima do outro): faça o merge com **"Create a merge commit"**, não com squash. Com squash, os
  PRs seguintes da pilha entram em conflito.
- Sem emojis em código, textos do painel e documentação: ícones são SVG (`apps/web/src/components/icons.tsx`).
- Diagramas na wiki e no README: sempre em Mermaid (bloco de código com a linguagem `mermaid`), que o GitHub desenha sozinho.

```mermaid
%%{init: {'gitGraph': {'mainBranchName': 'master'}}}%%
gitGraph
  commit id: "master"
  branch develop
  checkout develop
  commit id: "develop"
  branch feat/agenda
  checkout feat/agenda
  commit id: "trabalho"
  commit id: "testes verdes"
  checkout develop
  merge feat/agenda id: "PR (merge commit)"
  branch fix/lembrete
  checkout fix/lembrete
  commit id: "correção"
  checkout develop
  merge fix/lembrete id: "PR"
  checkout master
  merge develop id: "release" tag: "v1.0.0"
```

A tag `v*` no `master` dispara o deploy.

## Esta wiki é a pasta `docs/`

A documentação mora na wiki do GitHub, e o repositório do código a traz como **submódulo** em `docs/`. Dá para editar
pelos dois lados:

- **pelo site da wiki** (botão "Edit" em cada página), bom para ajustes rápidos;
- **pelo repositório**, editando `docs/*.md` no editor, bom para mudanças junto com o código.

Os scripts de git (`scripts/git/`) juntam as duas edições. Eles são instalados em `.git/hooks` sozinhos no primeiro
`make dev` (ou no `npm install` fora do Docker); para instalar à mão: `sh scripts/git/install-hooks.sh`.

```mermaid
sequenceDiagram
  participant V as Você
  participant D as docs/ (wiki local)
  participant W as Wiki no GitHub
  participant C as Código no GitHub
  Note over V,D: git clone + make dev (ou npm install):<br/>baixa a wiki em docs/, na versão mais nova
  V->>D: edita docs/*.md
  V->>V: git commit
  Note over D: hook pre-commit: a mudança em docs/<br/>vira um commit da wiki (sem internet)
  V->>W: git push: hook pre-push junta com o site e envia a wiki primeiro
  alt wiki enviada
    V->>C: envia o código
  else sem internet ou conflito sem solução
    V--xC: push cancelado (nada fica para trás)
  end
  W->>D: git pull com código novo: traz as edições feitas pelo site
  Note over D: trocar de branch só arruma docs/ localmente
```

Atalhos:

- `git wiki salvar`: mudou só a documentação? Salva e envia a wiki na hora, sem precisar de commit no código.
- `git wiki pull`: traz as edições feitas pelo site quando não há código novo (o `git pull` sem código novo não roda
  hook nenhum).

O código **não registra versões da wiki**: o submódulo está com `ignore = all` e o hook de commit desfaz qualquer
mudança no ponteiro. A wiki é documentação viva, o que vale é sempre a versão mais nova do GitHub. Por isso duas pessoas
mexendo na documentação ao mesmo tempo nunca causam conflito no código. Para registrar uma versão de propósito:
`SKIP_WIKI_SYNC=1 git commit`.

### Conflitos

```mermaid
flowchart TB
  push(["git push"]) --> net{"wiki do GitHub acessível?"}
  net -->|não| cancel["push cancelado; a edição fica guardada<br/>e vai no próximo push ou git wiki salvar<br/>(só o código: SKIP_WIKI_SYNC=1 git push)"]
  net -->|sim| junta{"mesma página editada aqui e no site?"}
  junta -->|não| envia["envia a wiki, depois o código"]
  junta -->|"sim, páginas .md"| md["as duas versões ficam no arquivo;<br/>o script avisa quais páginas revisar"] --> envia
  junta -->|"sim, outros arquivos (imagens)"| bin["junção desfeita, nada se perde,<br/>push cancelado com a explicação"]
  bin --> resolve["cd docs && git merge origin/master,<br/>escolha a versão, git commit, git push"]
```

### Testes dos scripts

`npm run test:git` (também roda no CI) simula o GitHub com dois repositórios locais e repete os casos difíceis:
edição pelo site e pelo repositório na mesma linha, arquivo binário em conflito, sem internet, troca de branch,
`pull --rebase` e duas pessoas editando ao mesmo tempo.

### Publicar páginas pelo GitHub Actions

Para publicar na wiki a partir de um PR (quando não dá para enviar a wiki da sua máquina), coloque as páginas em
`.github/wiki-publicar/`:

```mermaid
flowchart LR
  pr(["push com .github/wiki-publicar/*.md"]) --> wf["workflow wiki.yml"]
  wf --> copia["copia as páginas para a wiki"]
  copia --> apaga["apaga a pasta da branch"]
  apaga --> reg["registra em docs/ a versão publicada"]
```
