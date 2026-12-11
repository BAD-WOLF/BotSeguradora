# Arquitetura

## Processos

Uma única imagem (`apps/api`) com três papéis, escolhidos pelo comando:

| Papel | Estado | Escala | Responsabilidade |
|---|---|---|---|
| `api` | sem estado | horizontal (N réplicas) | REST, Swagger, autenticação, Socket.IO (adapter Redis) |
| `gateway` | **com estado** (sockets do WhatsApp) | por shard | Baileys, motor de fluxos, respostas |
| `worker` | sem estado | horizontal | lembretes, Google Agenda, webhooks |
| `all` | — | — | tudo junto (dev / VPS pequena) |

### Por que separar o gateway

Cada número conectado mantém um WebSocket aberto com o WhatsApp. Se duas réplicas abrirem o mesmo número,
o WhatsApp derruba uma delas (`connectionReplaced`). Por isso cada instância pertence a **um shard**:
`md5(instanceId) % GATEWAY_SHARD_COUNT`. A API nunca fala com o Baileys direto: ela enfileira comandos
(`connect`, `send`, `logout`...) na fila BullMQ `wa-cmd-<shard>`, que só o dono consome.
Eventos (QR, status, mensagens) voltam ao painel pelo Redis (`@socket.io/redis-emitter`).

### Sessão do WhatsApp

`usePostgresAuthState` grava `creds` e chaves Signal na tabela `wa_auth`, criptografadas com AES-256-GCM
(`ENCRYPTION_KEY`). O container do gateway é descartável: ao reiniciar, ele reconecta todos os números do shard
sem pedir QR de novo. O backup do Postgres cobre as sessões.

## Caminho de uma mensagem

1. Baileys emite `messages.upsert` → `SessionManager` filtra grupos/status/canais/fromMe.
2. `inbound.ts` serializa por contato (evita respostas fora de ordem), cria/atualiza contato e conversa, grava a mensagem,
   emite `message:new` e o webhook `message.received`.
3. Se há confirmação de lembrete pendente, trata "1/2".
4. Carrega o fluxo da instância (cache por versão) e chama `step()` do motor, com o *host* que acessa agenda/contatos.
5. Envia as respostas (com "digitando…"), contabiliza no plano, aplica efeitos (handoff, submissão, opt-out) e salva a sessão.

## Agenda

- Horários = expediente (`availability_rules`) − agendamentos ativos − folgas − eventos do Google (recursos com agenda própria),
  respeitando duração, buffer, intervalo da grade e antecedência mínima, no fuso da empresa (Luxon).
- "Qualquer profissional": junta todos os recursos e escolhe o primeiro livre por horário.
- Corrida entre dois clientes: a constraint `EXCLUDE USING gist` impede sobreposição no mesmo recurso; a API devolve 409
  e o bot oferece outro horário.
- Após criar/alterar: fila `calendar` (Google), lembretes atrasados na fila `reminders` (jobId determinístico, então remarcar
  substitui), Socket.IO e webhook.

## Multi-tenant e segurança

- Toda consulta filtra por `tenant_id` vindo do token/chave; IDs recebidos são conferidos contra o tenant.
- Senhas com bcrypt; JWT curto + refresh rotativo em cookie httpOnly; API keys guardadas só como hash SHA-256.
- Segredos (sessões WA, refresh token do Google) criptografados em repouso.
- Rate limit no Redis, Helmet, CORS restrito, bloqueio de SSRF em webhooks e `http.request`, auditoria de ações sensíveis.
- Conta suspensa/cancelada recebe 402 (exceto billing/auth).

Próximos passos recomendados: Row-Level Security no Postgres como segunda barreira, 2FA no painel,
política de retenção automática de mensagens, testes E2E do painel (Playwright).

## Observabilidade

`/api/metrics` (API), `:9101/metrics` (gateway) e `:9102/metrics` (worker) no formato Prometheus:
instâncias por status, mensagens in/out, latência HTTP, agendamentos criados, métricas do Node.
Logs JSON (pino), prontos para Loki/ELK. Healthchecks em `/api/health`, `:9101/health`, `:9102/health`.
