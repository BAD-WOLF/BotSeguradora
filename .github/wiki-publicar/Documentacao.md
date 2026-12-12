# Documentação

> **Para quem:** quem vai escrever ou corrigir esta wiki.  
> **Antes, leia:** [Contribuindo](Contribuindo)

## Como esta wiki está organizada

- Uma página por assunto, agrupadas nas trilhas da [Home](Home) e do menu lateral (`_Sidebar.md`).
- Toda página começa dizendo **para quem** ela é e o que ler **antes**, e termina com os links de **anterior** e
  **próximo** da trilha. Siga o mesmo modelo numa página nova.
- Passo a passo em lista numerada; consulta (variáveis, rotas, erros, comandos) em tabela; processo, fluxo ou
  arquitetura em diagrama **Mermaid** (bloco de código com a linguagem `mermaid`), que o GitHub desenha sozinho. Nada de
  desenho em ASCII.
- Comandos para colar no terminal precisam funcionar em bash, zsh e fish: nada de `( )` para subshell, `<<` (heredoc)
  nem `export`. Se precisar de algo assim, crie um alvo no `Makefile` (ele sempre roda com `/bin/sh`).
- Sem emojis. Português simples: quem lê pode estar chegando agora (use os termos do [Glossário](Glossario)).

### Página nova

1. Crie `NomeDaPagina.md` (sem acentos no nome do arquivo; o título dentro pode ter).
2. Ponha no `_Sidebar.md`, na trilha certa, e na tabela de trilhas da [Home](Home).
3. Acerte os links de anterior e próximo das páginas vizinhas.

## A wiki é a pasta `docs/`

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

## Publicar pelo GitHub Actions

Para publicar na wiki a partir de um PR (quando não dá para enviar a wiki da sua máquina), coloque as páginas em
`.github/wiki-publicar/`:

```mermaid
flowchart LR
  pr(["push com .github/wiki-publicar/*.md"]) --> wf["workflow wiki.yml"]
  wf --> copia["copia as páginas para a wiki"]
  copia --> apaga["apaga a pasta da branch"]
  apaga --> reg["registra em docs/ a versão publicada"]
```

---

**Trilha 2. Desenvolver** · Anterior: [Contribuindo](Contribuindo) · Próximo: [Arquitetura (trilha 3)](Arquitetura)
