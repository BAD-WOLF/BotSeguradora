# Primeiros passos

## Rodar localmente

Só precisa de **Docker** (com o Compose v2) e de `make`. Node, npm, Postgres e Redis rodam dentro dos containers.

```bash
git clone --recurse-submodules https://github.com/BAD-WOLF/BotSeguradora.git
cd BotSeguradora
make dev
```

Pronto. Na primeira vez leva alguns minutos (baixar as imagens e as dependências); depois, segundos.

| Endereço | O que é |
|---|---|
| http://localhost:5173 | painel. Login `admin@sempraberto.local` / `admin12345` |
| http://localhost:3000 | API (documentação em `/docs`) |
| http://localhost:8025 | **Mailpit**: todos os e-mails enviados (confirmação de cadastro, senha, faturas), com os links clicáveis |

Salvou um arquivo? A API reinicia e o painel atualiza sozinhos. Mudou o motor de fluxos (`packages/flow-engine`)? Ele é
recompilado e a API recarrega em seguida. O `make dev` mostra os logs; `Ctrl+C` só para de mostrar (os containers
continuam rodando). Para voltar ao terminal direto: `make dev-d`.

### O que roda

`infra/docker-compose.dev.yml` (projeto `sempraberto-dev`):

| Serviço | Papel |
|---|---|
| `postgres`, `redis` | banco e filas (portas 5432 e 6379 abertas para você usar seus próprios programas) |
| `deps` | roda uma vez a cada `make dev` e termina: prepara o `node_modules`, compila o motor de fluxos, migrações e dados de exemplo. Os outros só sobem depois dele |
| `api` | API, gateway do WhatsApp e worker no mesmo processo (`tsx watch`) |
| `web` | painel (Vite), com `/api` repassado para a API |
| `engine` | `tsc -w` do motor de fluxos |
| `mailpit` | recebe os e-mails (nada sai para a internet) |
| `efi` | Efí de teste: Pix e boleto funcionam sem conta na Efí |
| `adminer` | banco pelo navegador em http://localhost:8080, só com `make dev-ferramentas` |

O código **não** entra na imagem: o repositório é montado em `/app`. Os containers rodam com o seu usuário (o
`make dev` passa o seu `id -u`), então nada no repositório fica com dono root.

### node_modules: de fora ou de dentro

O `node_modules` dos containers fica num **volume** separado (`sempraberto-dev_node_modules`). A cada `make dev`, o
serviço `deps` decide, nesta ordem:

1. o volume já está em dia com o `package-lock.json`: usa como está;
2. existe um `node_modules` no seu repositório (instalado por você, ou extraído de um zip) e ele serve (mesmas versões
   do lockfile e binários de Linux): **copia o de fora** para o volume, sem baixar nada;
3. senão, **instala dentro do container**, e essa instalação vale daí em diante.

Depois de um `git pull` que muda dependências, o próximo `make dev` refaz isso sozinho e reinicia a API e o painel.
O `node_modules` de fora nunca é alterado pelos containers, e um `node_modules` de macOS ou Windows não atrapalha (o
container percebe e instala o dele).

Para o editor (autocompletar e tipos) enxergar as dependências sem instalar nada na sua máquina:
`make dev-modules-fora` copia o `node_modules` do container para o repositório.

### Comandos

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

### Ajustes (opcional)

Nada disso é necessário. Para mudar algo, copie `.env.dev.example` para `.env.dev` (fica fora do git):

- **portas ocupadas**: `DEV_WEB_PORT`, `DEV_API_PORT`, `DEV_PG_PORT`, `DEV_REDIS_PORT`, `DEV_MAIL_PORT`,
  `DEV_ADMINER_PORT`;
- **qualquer variável da API** vai para os containers (ex.: um SMTP de verdade no lugar do Mailpit, `LOG_LEVEL=debug`,
  a homologação real da Efí com `EFI_PIX_URL`/`EFI_CHARGES_URL`).

Serviços a mais, só seus: `infra/docker-compose.dev.local.yml` (também fora do git) é somado ao compose pelo `make dev`.

### Windows com WSL

Use o Docker Desktop com a integração WSL ligada (ou o Docker Engine instalado no próprio Ubuntu) e deixe o repositório
**dentro do Linux** (`~/BotSeguradora`), não em `/mnt/c/...`: no disco do Windows tudo fica muito mais lento e o Docker
não recebe aviso de arquivo alterado. Se precisar mesmo usar `/mnt/c`, ponha `DEV_POLLING=true` no `.env.dev`.

### WhatsApp

Abra **WhatsApp > Conectar**, leia o QR Code e mande "oi" de outro celular. Sem WhatsApp de verdade: `make dev-simular`
(conversa recebida de ponta a ponta, até o agendamento no banco).

### Cobrança

Faturas têm o botão "Simular pagamento". Para o fluxo da Efí (Pix e boleto), configure em **Admin do SaaS > Efí Bank**
com qualquer credencial: as chamadas vão para a Efí de teste do serviço `efi`. Detalhes em
[Planos e cobrança](Planos-e-cobranca).

### Sem Docker para a API e o painel

`make dev-local` sobe só Postgres, Redis e Mailpit em containers e roda a API e o painel na sua máquina (precisa de
Node 22+ e `npm install`). Sem SMTP, os e-mails ficam na caixa de saída local: `GET /api/dev/outbox?to=email@gmail.com`
(rota que não existe em produção).

## Testes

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

Para rodar o smoke com a Efí de teste localmente: `FAKE_EFI=http://localhost:4010 apps/api/scripts/smoke.sh`.

## Prints do guia "Como usar"

As imagens em `apps/web/public/como-usar/` e a imagem de compartilhamento (`og.png`) são geradas do painel de verdade.
Depois de mudar telas, gere de novo com a API no ar (dados de exemplo e simulação aplicados, Efí de teste rodando):

```bash
npm run seed && (cd apps/api && npx tsx scripts/simulate-inbound.ts)
cd apps/web && npm run build && npx vite preview --port 4173 &
BASE_URL=http://localhost:4173 npm run prints -w @sempraberto/web
```
