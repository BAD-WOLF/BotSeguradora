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
| `apps/web/e2e/agenda.spec.ts` | Agenda do mês, bolinhas vermelhas (agendamento novo e mensagem nova) e marcação do agendamento na conversa |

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

## Vídeo tutorial do "Como usar"

O vídeo da página **Como usar** (`apps/web/public/como-usar/tutorial.mp4`, com capa `.jpg` e legendas `.vtt`) também é
gravado do painel de verdade, com um script do Playwright (`apps/web/video/tutorial.spec.ts`): ele cria uma conta
escolhendo o tipo do negócio, confirma o e-mail e o WhatsApp, passa pelo assistente (com os três jeitos de duração),
testa o robô, conecta o WhatsApp e mostra um cliente agendando sozinho, ao vivo: a conversa chega com a bolinha
vermelha, o robô responde, o horário entra na Agenda como "novo". Termina com o cartão da VieiraTechnology.

```mermaid
flowchart LR
  pw["Playwright clica no painel<br/>(cursor e legendas desenhados por cima)"] --> cdp["Chrome filma a tela<br/>quadro a quadro (JPEG)"]
  cdp --> ff["ffmpeg junta em MP4<br/>30 quadros por segundo"]
  ff --> out["tutorial.mp4, tutorial.jpg<br/>e tutorial.vtt"]
```

Precisa do `ffmpeg` instalado no computador. Com o `make dev` no ar e os passos 1 e 2 da seção acima feitos:

```bash
make video
```

O QR Code e a conexão são de exemplo (o script entrega os eventos `wa:qr` e `wa:status` ao painel): o código de
verdade só existe na hora em que alguém vai ler com o celular. A legenda do vídeo avisa isso. O cliente que agenda é
de mentira só no transporte: as mensagens dele passam pela rota de desenvolvimento `POST /api/dev/simulate-inbound`,
que usa o caminho de verdade (contato, conversa, robô, agenda no banco e eventos em tempo real) e só existe quando
nenhum e-mail sai de verdade (`make dev` e testes).

O tutorial também mostra o robô configurado com **perguntas antes de confirmar** (a observação e "É a sua primeira vez
aqui?"), o cliente respondendo e as respostas nos detalhes do horário.

## Vídeos de cada plano (vitrine)

Cada plano tem o seu vídeo funcionando (`apps/web/public/videos/planos/<plano>.mp4`, com capa `.jpg`, legendas `.vtt` e
capítulos `.json`), gravado pelo `apps/web/video/planos.spec.ts`. O painel mostra o vídeo do plano de cima na vitrine
(veja [Planos e cobrança](Planos-e-cobranca)). Cada vídeo usa uma empresa nova, criada pela API como um cliente de
verdade (cadastro, e-mail e WhatsApp confirmados, assistente) e com o plano ligado pelo Admin; o cliente do WhatsApp
fala pela rota `POST /api/dev/simulate-inbound` e o lembrete sai na hora pela `POST /api/dev/reminder-now`.

```mermaid
flowchart LR
  conta["empresa nova pela API<br/>plano ligado pelo Admin"] --> film["Playwright grava o painel<br/>film.chapter marca cada parte"]
  film --> mp4["plano.mp4, .jpg, .vtt"]
  film --> json["plano.json<br/>título, duração e capítulos"]
```

O comando `make video` grava o tutorial e os quatro planos. Para gravar só um plano (o nome é `starter`, `pro`,
`business` ou `enterprise`), use a variável `PLANO`:

```bash
cd apps/web
env PLANO=pro BASE_URL=http://localhost:4173 npx playwright test -c playwright.video.config.ts planos
```

As peças comuns (filmagem, cursor, legendas, capítulos, empresa nova pela API) ficam em `apps/web/video/film.ts`.

Na CI, o job **Build das imagens Docker** sobe a imagem do painel e confere que o nginx entrega o vídeo, a legenda, os
capítulos (`application/json`) e os prints com o tipo certo (a legenda precisa de `text/vtt`) e com os cabeçalhos de
segurança.

---

**Trilha 2. Desenvolver** · Anterior: [Ambiente de desenvolvimento](Ambiente-de-desenvolvimento) · Próximo: [Contribuindo](Contribuindo)
