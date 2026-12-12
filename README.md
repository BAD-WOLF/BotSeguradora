# Sempraberto — seu WhatsApp atendendo sozinho, a qualquer hora

[![Testes](https://github.com/BAD-WOLF/BotSeguradora/actions/workflows/ci.yml/badge.svg)](https://github.com/BAD-WOLF/BotSeguradora/actions/workflows/ci.yml)

Plataforma multiempresa (multi-tenant) que conecta números de WhatsApp via **Baileys** (`baileys` 7.2, WhiskeySockets),
responde clientes com um **motor de fluxos polimórfico** (YAML/JSON) e agenda horários com sincronização no **Google Agenda**.
O mesmo sistema atende barbearia, salão, restaurante, clínica, seguradora, delivery etc.: muda só o fluxo.

> O nome, a frase e as cores ficam em `apps/web/src/brand.ts`, `apps/web/public/favicon.svg` e `--color-brand-*`/`--color-accent-*`
> em `apps/web/src/index.css`: troque ali para revender com outra marca.
> **Antes de lançar**, confirme no INPI (classes 9 e 42) e no registro.br/domínio que o nome "Sempraberto" está livre para você.

Vendável em duas frentes:

- **Site público**: página de apresentação (`/`) e guia **Como usar** (`/como-usar`) com prints reais, passo a passo.
  No primeiro acesso, todo usuário é levado ao guia e só segue ao concluir; depois ele fica no menu.
- **Painel (front)**: feito para quem não entende de tecnologia. Login por empresa, QR Code, **construtor visual de menus**
  (recursivo, com prévia do WhatsApp e teste ao vivo), modelos prontos por ramo, "Primeiros passos" guiado,
  agenda, conversas e **modo claro/escuro**. YAML/JSON fica escondido em "modo avançado".
- **API (back)**: REST documentada (Swagger em `/api/docs`), chaves de API e webhooks assinados, para integradores e revenda.

## O que já vem pronto

| Área | Recursos |
|---|---|
| WhatsApp | Vários números por empresa, QR Code em tempo real ou **código de pareamento**, reconexão automática, sessão criptografada no Postgres, simulação de "digitando…", ignora grupos/status/canais |
| Imagens | Foto em cada opção do menu, capa do menu, foto nas mensagens, fotos de serviços e profissionais; o atendente também envia fotos. Upload com ajuste automático para o WhatsApp, armazenamento local ou S3/R2 |
| Construtor visual | Menus dentro de menus, cartões "o que acontece" (agendar, submenu, mensagem, perguntas, atendente...), vocabulário adaptado ao ramo (barbeiro, mesa, consulta), prévia e teste sem salvar, avisos em linguagem simples |
| Fluxos (API) | Formatos `menu-tree`, YAML/JSON de nós e legado; nós `message, menu, question, list, action, condition, handoff, end, goto`; validações (CPF, CNPJ, e-mail, data…); palavras-chave globais (menu, voltar, sair, atendente, parar); importa o formato em árvore do BotSeguradora; **simulador** no painel |
| Agenda | Serviços, profissionais/mesas/salas, expediente por dia, folgas/feriados, "qualquer profissional", buffer, antecedência mínima, **trava contra horário duplicado no banco**, lembretes com confirmação (1/2) |
| Google Agenda | OAuth por empresa, cria/atualiza/cancela eventos, eventos externos bloqueiam horários |
| Atendimento | Caixa de entrada em tempo real, assumir/devolver conversa ao bot, alerta de "pediu atendente" |
| Contas | Cadastro só com @gmail.com (barra e-mails temporários; "+" e pontos do Gmail não geram contas repetidas), confirmação de e-mail obrigatória, "esqueci minha senha" — por SMTP real (seu Gmail com senha de app ou Brevo/SES/Resend/SendGrid) |
| SaaS | Cadastro self-service com teste grátis, planos e limites, papéis (dono/admin/atendente), painel de super admin, cobrança pela Efí Bank (Pix e boleto, renovação, atraso e suspensão automáticos), auditoria |
| Integrações | API key, webhooks HMAC com retentativas, ação `http.request` nos fluxos (com proteção SSRF) |
| LGPD | Exportar e eliminar dados do contato, opt-out ("parar"), segredos criptografados (AES-256-GCM) |
| DevOps | Docker multi-stage, Compose com Traefik + HTTPS automático, Postgres, Redis, backups diários, Prometheus + Grafana, CI/CD no GitHub Actions, Dependabot |

## Arquitetura em uma imagem

```
             ┌──────────── Traefik (HTTPS) ────────────┐
             │ /           → web (React, nginx)         │
             │ /api, ws    → api ×N (Fastify+Socket.IO) │
             └──────────────────────────────────────────┘
api ──BullMQ (wa-cmd-<shard>)──► gateway ×shards (Baileys) ──► WhatsApp
 │                                   │  motor de fluxos + agenda
 ├── Postgres (dados + sessões WA)   │
 ├── Redis (filas, cache, pub/sub) ◄─┘ eventos em tempo real → painel
 └── worker (lembretes, Google Agenda, webhooks)
```

Detalhes na wiki: [Arquitetura](https://github.com/BAD-WOLF/BotSeguradora/wiki/Arquitetura).

## Rodando localmente

Requisitos: Node 22+, Docker (para Postgres/Redis) ou Postgres 16 + Redis 7 instalados.

```bash
git clone --recurse-submodules https://github.com/BAD-WOLF/BotSeguradora.git && cd BotSeguradora
npm install                    # também instala os scripts de git que sincronizam a wiki em docs/
make dev-infra                 # Postgres + Redis em containers
npm run build -w @sempraberto/flow-engine
npm run seed                   # cria super admin + empresa demo (barbearia)
npm run dev -w @sempraberto/api  # api + gateway + worker no mesmo processo (porta 3000)
npm run dev:web                # painel em http://localhost:5173
```

Login do seed: `admin@sempraberto.local` / `admin12345` (defina `SUPERADMIN_EMAIL`/`SUPERADMIN_PASSWORD` antes do seed em produção).
Abra **WhatsApp → Conectar**, leia o QR Code e mande "oi" de outro celular.

### Prints do guia "Como usar"

As imagens em `apps/web/public/como-usar/` são geradas do painel de verdade. Depois de mudar telas, gere de novo
(com a API no ar, seed aplicado e o painel em `vite preview`):

```bash
npm run seed && (cd apps/api && npx tsx scripts/simulate-inbound.ts)
cd apps/web && npm run build && npx vite preview --port 4173 &
BASE_URL=http://localhost:4173 npm run prints -w @sempraberto/web
```

### Testes

| Comando | O que cobre |
|---|---|
| `npm test` | Unitários: motor de fluxos (menus, validações, voltar, handoff, opt-out, formato legado) e cálculo de horários |
| `cd apps/api && npx tsx scripts/simulate-inbound.ts` | Mensagem recebida de ponta a ponta com WhatsApp simulado, até o agendamento no banco (requer seed) |
| `cd apps/web && npx playwright test` | Painel de ponta a ponta (computador e celular): página pública, guia, primeiro acesso obrigatório, login, modo escuro, construtor visual com submenu e fotos, teste de conversa, salvar |
| `apps/api/scripts/smoke.sh` | Fumaça da API rodando: login, rota protegida, disponibilidade, agendamento, bloqueio de horário duplicado, simulador, validação, Swagger |

O workflow **Testes** (`.github/workflows/ci.yml`) roda tudo isso em cada push/PR: typecheck + unitários + build,
integração com Postgres e Redis reais (migrações do zero, seed, fluxo de ponta a ponta, API compilada em modo produção
e teste de fumaça, testes do painel com Playwright), build das imagens Docker e auditoria de dependências.

## Produção

```bash
cp .env.example .env    # preencha domínio, segredos e Google
docker compose -f infra/docker-compose.yml --env-file .env up -d --build
```

Passo a passo, escala e backups na wiki: [Deploy](https://github.com/BAD-WOLF/BotSeguradora/wiki/Deploy).

## Documentação

Fica na **[wiki](https://github.com/BAD-WOLF/BotSeguradora/wiki)**, que também é a pasta `docs/` deste repositório (submódulo). Dá para editar pelo site da wiki
ou pelo repositório: os scripts de git instalados no `npm install` juntam as duas edições a cada pull, commit e push
(ver [Contribuindo](https://github.com/BAD-WOLF/BotSeguradora/wiki/Contribuindo)).

- [Primeiros passos](https://github.com/BAD-WOLF/BotSeguradora/wiki/Primeiros-passos): rodar localmente, contas de teste, testes, prints do guia
- [Arquitetura](https://github.com/BAD-WOLF/BotSeguradora/wiki/Arquitetura): processos, caminho de uma mensagem, agenda, filas, observabilidade
- [Fluxos](https://github.com/BAD-WOLF/BotSeguradora/wiki/Fluxos): formato visual `menu-tree` e YAML/JSON de nós, com exemplos
- [API](https://github.com/BAD-WOLF/BotSeguradora/wiki/API): autenticação, endpoints, tempo real, webhooks e verificação de assinatura
- [Planos e cobrança](https://github.com/BAD-WOLF/BotSeguradora/wiki/Planos-e-cobranca): planos, limites, Efí Bank (Pix e boleto), renovação e atraso
- [Deploy](https://github.com/BAD-WOLF/BotSeguradora/wiki/Deploy): servidor, `.env`, e-mail, Google, escala, monitoramento, backup
- [Segurança](https://github.com/BAD-WOLF/BotSeguradora/wiki/Seguranca): isolamento entre empresas, sessões, SSRF, criptografia, checklist do servidor
- [Comercial e LGPD](https://github.com/BAD-WOLF/BotSeguradora/wiki/Comercial-e-LGPD): WhatsApp não oficial, LGPD, revenda, checklist de lançamento

## Estrutura

```
packages/flow-engine   motor de fluxos puro (sem I/O), testado; reutilizável em outros produtos
apps/api               API REST + gateway Baileys + workers (mesma imagem, papéis diferentes)
apps/web               painel React (Vite, Tailwind, React Query, Socket.IO)
examples/flows         modelos: barbearia, restaurante, seguradora, formato legado
infra                  docker-compose, Prometheus, Grafana
scripts/git            scripts de git que mantêm a wiki (docs/) sincronizada, com testes
docs                   a wiki do GitHub, como submódulo
.github/workflows      CI (testes/typecheck/build) e CD (imagens no GHCR + deploy via SSH)
```
