# Testes

> **Para quem:** quem vai mudar código e precisa saber o que está coberto, como rodar e o que o CI confere.  
> **Antes, leia:** [Ambiente de desenvolvimento](Ambiente-de-desenvolvimento)

## O que existe

| Comando | O que cobre |
|---|---|
| `npm test` (ou `make dev-test`) | unitários: motor de fluxos, cálculo de horários, cobrança (CPF/CNPJ, períodos, proporcional, txid, certificado), proteção SSRF |
| `make dev-simular` | mensagem recebida de ponta a ponta com WhatsApp simulado |
| `apps/api/scripts/smoke.sh` | API rodando: login, agenda, horário duplicado, planos, faturas, Efí de teste (Pix e boleto), ataques de segurança |
| `cd apps/web && npx playwright test` | painel no navegador (computador e celular), com a mesma política de segurança (CSP) da produção |

O workflow **Testes** (`.github/workflows/ci.yml`) roda tudo isso a cada push e PR: typecheck, unitários, build,
integração com Postgres e Redis reais, a API compilada em modo produção com a Efí de teste, Playwright, build das
imagens Docker e auditoria de dependências. Um job à parte roda o próprio `make dev` do zero e confere painel, API,
e-mail no Mailpit, recarga ao salvar, reaproveitamento do `node_modules` (de dentro e de fora) e os testes no container.

## Acessibilidade

`apps/web/e2e/acessibilidade.spec.ts` roda o **axe** (WCAG 2.1 nível AA, a referência da Lei Brasileira de Inclusão)
nas páginas públicas e em todas as telas do painel, nos temas claro e escuro e na tela de celular, e falha com qualquer
violação ou se a página ficar mais larga que a tela. Também confere com o teclado: janelas (Esc fecha, foco preso e
devolvido), o atalho **Pular para o conteúdo** e o botão **Mostrar** da senha.

Ao criar uma tela: use `Field`/`PasswordField`/`Modal` de `components/ui.tsx` (já acessíveis), dê nome a campos sem
rótulo visível (`aria-label`) e rode `npx playwright test e2e/acessibilidade.spec.ts`.

## Rodar no seu computador

| Teste | Como |
|---|---|
| unitários e typecheck | `make dev-test` (dentro do container, com o `make dev` no ar) |
| conversa de ponta a ponta | `make dev-simular` |
| smoke e Playwright | precisam da API compilada em modo produção com a Efí de teste. Rodam no CI a cada push (job **Integração**); para reproduzir na sua máquina, siga os passos do job `integration` em `.github/workflows/ci.yml` |

## O que o CI confere em cada PR

```mermaid
flowchart LR
  pr(["seu push ou PR"]) --> unit["typecheck, unitários, build<br/>e testes dos scripts da wiki"]
  unit --> integ["integração: migrações do zero,<br/>conversa simulada, API em modo produção,<br/>smoke com ataques, Playwright"]
  unit --> dev["make dev do zero"]
  unit --> img["imagens Docker"]
  pr --> audit["auditoria de dependências"]
  integ & dev & img --> verde{"tudo verde?"}
  verde -->|sim| merge["pode fazer o merge"]
  verde -->|não| corrige["abra o job vermelho, leia o log,<br/>corrija e envie de novo"]
```

## Prints do guia "Como usar"

As imagens em `apps/web/public/como-usar/` e a imagem de compartilhamento (`og.png`) são geradas do painel de verdade.
Depois de mudar telas, com o `make dev` no ar:

1. traga o `node_modules` para o projeto: `make dev-modules-fora`;
2. instale o navegador dos testes (uma vez): `cd apps/web` e `npx playwright install chromium`, depois volte com `cd ../..`;
3. gere:

```bash
make prints
```

Ele aplica os dados de exemplo no banco do `make dev`, simula uma conversa, compila o painel, sobe o `vite preview` na
porta 4173 (que repassa `/api` para a API do `make dev`) e tira os prints.

---

**Trilha 2. Desenvolver** · Anterior: [Ambiente de desenvolvimento](Ambiente-de-desenvolvimento) · Próximo: [Contribuindo](Contribuindo)
