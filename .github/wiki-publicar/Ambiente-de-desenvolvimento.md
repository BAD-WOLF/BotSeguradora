# Ambiente de desenvolvimento

> **Para quem:** quem já rodou o `make dev` e quer entender o que está rodando, os comandos e os ajustes.  
> **Antes, leia:** [Primeiros passos](Primeiros-passos)

## O que roda

`infra/docker-compose.dev.yml` (projeto `sempraberto-dev`):

```mermaid
flowchart LR
  voce(["make dev"]) --> pg[("postgres :5432")] & redis[("redis :6379")] & mail["mailpit :8025<br/>recebe os e-mails"]
  pg --> deps["deps (roda e termina):<br/>node_modules, motor de fluxos,<br/>migrações e dados de exemplo"]
  deps -->|"terminou bem"| api["api :3000<br/>API + gateway + worker<br/>(tsx watch)"]
  deps --> web["web :5173<br/>painel (Vite)"]
  deps --> engine["engine<br/>tsc -w do motor"]
  voce --> efi["efi<br/>Efí de teste"]
  web -->|"/api"| api
  api --> pg & redis
  api -->|SMTP| mail
  api -->|"Pix e boleto"| efi
  engine -. "recompila e a API recarrega" .-> api
  adminer["adminer :8080<br/>(make dev-ferramentas)"] -.-> pg
```

O código **não** entra na imagem: o repositório é montado em `/app`. Os containers rodam com o seu usuário (o
`make dev` passa o seu `id -u`), então nada no repositório fica com dono root.

Salvou um arquivo? A API reinicia e o painel atualiza sozinhos. Mudou o motor de fluxos (`packages/flow-engine`)? Ele é
recompilado e a API recarrega em seguida.

## node_modules: de fora ou de dentro

O `node_modules` dos containers fica num **volume** separado (`sempraberto-dev_node_modules`). A cada `make dev`, o
serviço `deps` decide:

```mermaid
flowchart TB
  ini(["make dev"]) --> emdia{"volume em dia com o package-lock.json,<br/>o Node e o sistema?"}
  emdia -->|sim| usa["usa o volume como está (segundos)"]
  emdia -->|não| fora{"tem node_modules no seu repositório?<br/>(npm install seu, ou extraído de um zip)"}
  fora -->|não| dentro["instala dentro do container<br/>e essa instalação vale daí em diante"]
  fora -->|sim| versoes{"mesmas versões do lockfile?"}
  versoes -->|não| dentro
  versoes -->|sim| copia["copia o de fora para o volume<br/>(sem baixar nada)"]
  copia --> nativo{"binários nativos funcionam<br/>no Linux do container?"}
  nativo -->|"sim"| pronto["pronto"]
  nativo -->|"não (ex.: veio do macOS)"| dentro
  dentro --> pronto
  usa --> pronto
```

Depois de um `git pull` que muda dependências, o próximo `make dev` refaz isso sozinho e reinicia a API e o painel.
O `node_modules` de fora nunca é alterado pelos containers, e um `node_modules` de macOS ou Windows não atrapalha (o
container percebe e instala o dele).

Para o editor (autocompletar e tipos) enxergar as dependências sem instalar nada na sua máquina:
`make dev-modules-fora` copia o `node_modules` do container para o repositório.

## Comandos

| Comando | O que faz |
|---|---|
| `make dev` | sobe tudo e mostra os logs |
| `make dev-d` | sobe tudo e volta para o terminal |
| `make dev-parar` | desliga (banco e dados ficam) |
| `make dev-logs` | logs da API, do painel e do motor |
| `make dev-status` | o que está rodando |
| `make dev-sh` | terminal dentro do container da API (`npm`, `npx tsx`, `psql $DATABASE_URL`) |
| `make dev-test` | testes unitários e typecheck dentro do container |
| `make dev-simular` | simula uma conversa de WhatsApp até o agendamento |
| `make dev-ferramentas` | Adminer (banco) em http://localhost:8080 |
| `make dev-reinstalar` | ignora o volume e o `node_modules` de fora e instala do zero |
| `make dev-modules-fora` | copia o `node_modules` do container para o repositório (substitui o de fora) |
| `make dev-zerar` | **apaga** banco, fotos e `node_modules` do ambiente de desenvolvimento |
| `make dev-ajuda` | lista estes comandos |
| `make prints` | regera os prints do guia "Como usar" (ver [Testes](Testes#prints-do-guia-como-usar)) |
| `make video` | regrava o vídeo tutorial do "Como usar" (ver [Testes](Testes#vídeo-tutorial-do-como-usar)) |

## Seu terminal: bash, zsh ou fish

Tudo funciona igual nos três. O `make` sempre executa os comandos dele com `/bin/sh`, qualquer que seja o seu shell
(o Makefile fixa `SHELL := /bin/sh`), e os scripts (`infra/dev/*.sh`, `infra/instalar.sh`) rodam com `sh`. Os comandos
desta wiki para colar no terminal também foram escritos para servir nos três. Única ressalva: no fish anterior à
versão 3.1, a forma `NOME=valor comando` não existe; use `env NOME=valor comando`.

## Ajustes (opcional)

Nada disso é necessário. Para mudar algo, copie `.env.dev.example` para `.env.dev` (fica fora do git):

- **portas ocupadas**: `DEV_WEB_PORT`, `DEV_API_PORT`, `DEV_PG_PORT`, `DEV_REDIS_PORT`, `DEV_MAIL_PORT`,
  `DEV_ADMINER_PORT`;
- **qualquer variável da API** vai para os containers (ex.: um SMTP de verdade no lugar do Mailpit, `LOG_LEVEL=debug`,
  a homologação real da Efí com `EFI_PIX_URL`/`EFI_CHARGES_URL`).

Serviços a mais, só seus: `infra/docker-compose.dev.local.yml` (também fora do git) é somado ao compose pelo `make dev`.

## Windows com WSL

Use o Docker Desktop com a integração WSL ligada (ou o Docker Engine instalado no próprio Ubuntu) e deixe o repositório
**dentro do Linux** (`~/BotSeguradora`), não em `/mnt/c/...`: no disco do Windows tudo fica muito mais lento e o Docker
não recebe aviso de arquivo alterado. Se precisar mesmo usar `/mnt/c`, ponha `DEV_POLLING=true` no `.env.dev`.

## E-mails, WhatsApp e cobrança no desenvolvimento

- **E-mails**: nenhum sai de verdade. Todos vão para o **Mailpit**, em http://localhost:8025 (porta em
  `DEV_MAIL_PORT`). As telas **Confirme o seu e-mail** e **Esqueci minha senha** mostram o botão **Abrir a caixa de
  e-mails de teste (Mailpit)** no lugar de "Abrir o Gmail", e o log da API traz, a cada e-mail, onde ver e os links que
  estão nele (`make dev-logs`). Quem decide é a API (`GET /api/app-config` devolve `devMailbox`): só fora de produção e
  só enquanto o SMTP for o Mailpit. Para testar um SMTP de verdade, ponha `SMTP_*` no `.env.dev`: aí os e-mails saem de
  verdade e o painel volta a mandar abrir o Gmail.
- **WhatsApp**: **Meu WhatsApp > Conectar** no painel, ou `make dev-simular` sem celular.
- **Cobrança**: Faturas têm o botão "Simular pagamento". Para o fluxo da Efí (Pix e boleto), configure em **Admin do SaaS > Efí Bank**
com qualquer credencial: as chamadas vão para a Efí de teste do serviço `efi`. Detalhes em
[Planos e cobrança](Planos-e-cobranca).

## Sem Docker para a API e o painel

`make dev-local` sobe só Postgres, Redis e Mailpit em containers e roda a API e o painel na sua máquina (precisa de
Node 22+ e `npm install`). Os e-mails vão para o mesmo Mailpit (http://localhost:8025, SMTP na porta 1025, em
`DEV_SMTP_PORT`). Rodando a API à mão, sem SMTP nenhum, os e-mails ficam na caixa de saída interna:
`GET /api/dev/outbox?to=email@gmail.com`
(rota que não existe em produção).

## Onde mexer

| Quero mudar... | Onde |
|---|---|
| uma tela do painel | `apps/web/src/pages/` e `apps/web/src/components/` |
| uma rota da API | `apps/api/src/modules/<assunto>/routes.ts` |
| o que o robô sabe fazer (nova fonte de lista ou ação) | `apps/api/src/gateway/flow-host.ts` ([Fluxos](Fluxos#ações-actionaction)) |
| como o robô interpreta mensagens | `packages/flow-engine/src/` |
| o banco | `apps/api/src/db/schema.ts`, depois `npm run db:generate -w @sempraberto/api` (dentro de `make dev-sh`) |
| planos, preços e limites | `apps/api/src/modules/billing/plans-data.ts` |
| nome, cores e marca | `apps/web/src/brand.ts`, `apps/api/src/lib/brand.ts`, `apps/web/src/index.css` |

---

**Trilha 2. Desenvolver** · Anterior: [Solução de problemas](Solucao-de-problemas) · Próximo: [Testes](Testes)
