# AgendaBot — SaaS de atendimento e agendamento via WhatsApp

[![Testes](https://github.com/BAD-WOLF/BotSeguradora/actions/workflows/ci.yml/badge.svg)](https://github.com/BAD-WOLF/BotSeguradora/actions/workflows/ci.yml)

Plataforma multiempresa (multi-tenant) que conecta números de WhatsApp via **Baileys** (`baileys` 7.2, WhiskeySockets),
responde clientes com um **motor de fluxos polimórfico** (YAML/JSON) e agenda horários com sincronização no **Google Agenda**.
O mesmo sistema atende barbearia, salão, restaurante, clínica, seguradora, delivery etc.: muda só o fluxo.

Vendável em duas frentes:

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
| SaaS | Cadastro self-service com teste grátis, planos e limites, papéis (dono/admin/atendente), painel de super admin, webhook de cobrança, auditoria |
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

Detalhes em [docs/ARQUITETURA.md](docs/ARQUITETURA.md).

## Rodando localmente

Requisitos: Node 22+, Docker (para Postgres/Redis) ou Postgres 16 + Redis 7 instalados.

```bash
npm install
make dev-infra                 # Postgres + Redis em containers
npm run build -w @agendabot/flow-engine
npm run seed                   # cria super admin + empresa demo (barbearia)
npm run dev -w @agendabot/api  # api + gateway + worker no mesmo processo (porta 3000)
npm run dev:web                # painel em http://localhost:5173
```

Login do seed: `admin@agendabot.local` / `admin12345` (defina `SUPERADMIN_EMAIL`/`SUPERADMIN_PASSWORD` antes do seed em produção).
Abra **WhatsApp → Conectar**, leia o QR Code e mande "oi" de outro celular.

### Testes

| Comando | O que cobre |
|---|---|
| `npm test` | Unitários: motor de fluxos (menus, validações, voltar, handoff, opt-out, formato legado) e cálculo de horários |
| `cd apps/api && npx tsx scripts/simulate-inbound.ts` | Mensagem recebida de ponta a ponta com WhatsApp simulado, até o agendamento no banco (requer seed) |
| `cd apps/web && npx playwright test` | Painel de ponta a ponta (computador e celular): login, modo escuro, construtor visual com submenu, teste de conversa, salvar |
| `apps/api/scripts/smoke.sh` | Fumaça da API rodando: login, rota protegida, disponibilidade, agendamento, bloqueio de horário duplicado, simulador, validação, Swagger |

O workflow **Testes** (`.github/workflows/ci.yml`) roda tudo isso em cada push/PR: typecheck + unitários + build,
integração com Postgres e Redis reais (migrações do zero, seed, fluxo de ponta a ponta, API compilada em modo produção
e teste de fumaça, testes do painel com Playwright), build das imagens Docker e auditoria de dependências.

## Produção

```bash
cp .env.example .env    # preencha domínio, segredos e Google
docker compose -f infra/docker-compose.yml --env-file .env up -d --build
```

Passo a passo, escala e backups em [docs/DEPLOY.md](docs/DEPLOY.md).

## Documentação

- [docs/FLUXOS.md](docs/FLUXOS.md): especificação completa do YAML/JSON, com exemplos
- [docs/API.md](docs/API.md): autenticação, endpoints principais, webhooks e verificação de assinatura
- [docs/ARQUITETURA.md](docs/ARQUITETURA.md): componentes, escalabilidade, segurança
- [docs/DEPLOY.md](docs/DEPLOY.md): VPS, HTTPS, Google OAuth, sharding do gateway, monitoramento, backup/restore
- [docs/COMERCIAL.md](docs/COMERCIAL.md): riscos do WhatsApp não oficial, LGPD, planos e o que ajustar antes de vender

## Estrutura

```
packages/flow-engine   motor de fluxos puro (sem I/O), testado; reutilizável em outros produtos
apps/api               API REST + gateway Baileys + workers (mesma imagem, papéis diferentes)
apps/web               painel React (Vite, Tailwind, React Query, Socket.IO)
examples/flows         modelos: barbearia, restaurante, seguradora, formato legado
infra                  docker-compose, Prometheus, Grafana
.github/workflows      CI (testes/typecheck/build) e CD (imagens no GHCR + deploy via SSH)
```
