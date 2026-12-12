# Contribuindo

> **Para quem:** quem vai mandar código para o repositório.  
> **Antes, leia:** [Ambiente de desenvolvimento](Ambiente-de-desenvolvimento) e [Testes](Testes)

## Regras

- Todo trabalho entra por **PR** no `develop`. Branches: `feat/...`, `fix/...`, `docs/...`.
- O workflow **Testes** precisa passar (ver [Primeiros passos](Primeiros-passos)). O `master` só recebe o que vai
  para produção, e o deploy acontece ao criar uma tag `v*` (ver [Deploy](Deploy)).
- PRs empilhados (um em cima do outro): faça o merge com **"Create a merge commit"**, não com squash. Com squash, os
  PRs seguintes da pilha entram em conflito.
- Sem emojis em código, textos do painel e documentação: ícones são SVG (`apps/web/src/components/icons.tsx`).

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

## Seu primeiro PR, passo a passo

```bash
git checkout develop
git pull
git checkout -b feat/nome-curto-da-mudanca
```

1. Faça a mudança com o `make dev` no ar (a API e o painel recarregam ao salvar).
2. Rode os testes rápidos: `make dev-test`.
3. Salve e envie:

```bash
git add -A
git commit -m "Explica o que muda, em português"
git push -u origin feat/nome-curto-da-mudanca
```

4. No GitHub, abra o PR para o `develop`. O CI roda sozinho ([o que ele confere](Testes#o-que-o-ci-confere-em-cada-pr)).
5. Tudo verde: merge com **"Create a merge commit"**. Vermelho: abra o job, leia o log, corrija e envie de novo.

Mudou algo que aparece na documentação (um comando, uma tela, uma regra)? Atualize a wiki no mesmo PR: ver
[Documentação](Documentacao).

## Checklist do PR

- [ ] `make dev-test` passa
- [ ] textos do painel em português simples, sem emojis
- [ ] rota nova ou alterada também está na página [API](API)
- [ ] comando, tela ou regra que mudou também mudou na wiki
- [ ] nada de segredo (senha, chave, token) no código ou nos logs

---

**Trilha 2. Desenvolver** · Anterior: [Testes](Testes) · Próximo: [Documentação](Documentacao)
