# Arquitetura

## Processos

Uma única imagem (`apps/api`) com três papéis, escolhidos pelo comando:

| Papel | Estado | Escala | Responsabilidade |
|---|---|---|---|
| `api` | sem estado | horizontal (N réplicas) | REST, Swagger, autenticação, Socket.IO (adapter Redis), avisos da Efí |
| `gateway` | **com estado** (conexões do WhatsApp) | por shard | Baileys, motor de fluxos, respostas |
| `worker` | sem estado | horizontal | lembretes, Google Agenda, webhooks, e-mails, ciclo de cobrança |
| `all` | — | — | tudo junto (desenvolvimento ou VPS pequena) |

O painel (`apps/web`) é um site estático servido por nginx.

### Por que separar o gateway

Cada número conectado mantém um WebSocket aberto com o WhatsApp. Se duas réplicas abrirem o mesmo número, o WhatsApp
derruba uma delas (`connectionReplaced`). Por isso cada número pertence a **um shard**:
`md5(instanceId) % GATEWAY_SHARD_COUNT`. A API nunca fala com o Baileys direto: ela enfileira comandos (`connect`,
`send`, `logout`...) na fila BullMQ `wa-cmd-<shard>`, que só o dono do shard consome. Eventos (QR, status, mensagens)
voltam ao painel pelo Redis (`@socket.io/redis-emitter`).

### Sessão do WhatsApp

`usePostgresAuthState` grava `creds` e as chaves Signal na tabela `wa_auth`, criptografadas com AES-256-GCM
(`ENCRYPTION_KEY`). O container do gateway é descartável: ao reiniciar, ele reconecta todos os números do shard sem
pedir QR de novo. O backup do Postgres cobre as sessões.

## Caminho de uma mensagem

1. O Baileys emite `messages.upsert`; o `SessionManager` ignora grupos, status, canais e mensagens enviadas pelo próprio número.
2. `inbound.ts` processa em ordem por contato (evita respostas fora de ordem), cria ou atualiza o contato e a conversa,
   grava a mensagem, emite `message:new` no painel e o webhook `message.received`.
3. Se há confirmação de lembrete pendente, trata "1" (confirmar) e "2" (cancelar).
4. Carrega o fluxo da conexão (cache por versão) e chama `step()` do motor, com o *host* que acessa agenda e contatos.
5. Envia as respostas (com "digitando…"), contabiliza no plano, aplica os efeitos (atendente humano, respostas de
   formulário, opt-out) e salva a sessão da conversa.

## Agenda

- Horários livres = expediente (`availability_rules`) − agendamentos ativos − folgas − eventos do Google (para
  profissionais com agenda própria). Respeita duração, intervalo entre atendimentos, grade de horários e antecedência
  mínima, no fuso da empresa (Luxon).
- "Qualquer profissional": junta todos os aptos e escolhe o primeiro livre em cada horário.
- Dois clientes no mesmo horário: a constraint `EXCLUDE USING gist` do Postgres impede sobreposição no mesmo
  profissional; a API devolve 409 e o robô oferece outro horário.
- Depois de criar ou alterar: fila `calendar` (Google), lembrete agendado na fila `reminders` (id fixo por
  agendamento, então remarcar substitui), Socket.IO e webhook.

## Cobrança

Detalhes de negócio em [Planos e cobrança](Planos-e-cobranca). No código:

- `modules/billing/service.ts`: faturas, assinatura, emissão (Pix com vencimento, boleto com Pix ou manual), conferência
  na Efí, baixa, renovação, atraso e suspensão.
- `lib/efi/*`: cliente HTTP da Efí (OAuth com cache no Redis, mTLS do Pix), leitura do certificado `.p12`/`.pem` e o
  teste de conexão do Admin.
- Fila `billing`: o job `cycle` roda a cada 15 minutos (`upsertJobScheduler`); os avisos da Efí viram jobs `sync`, que
  sempre releem a cobrança na Efí antes de dar baixa.
- Cálculos puros (períodos, proporcional, txid, CPF/CNPJ) ficam em `math.ts`, `documents.ts` e `plans-data.ts`,
  testáveis sem banco.

## Multiempresa e sessões

- Toda consulta filtra por `tenant_id` vindo do token ou da chave de API; IDs recebidos são conferidos contra a empresa.
- O token de acesso dura 15 minutos, mas papel, situação (ativo) e e-mail confirmado são lidos do banco a cada pedido
  (cache de 30 s no Redis, apagado a cada mudança). Encerrar sessões grava um carimbo de data no Redis que invalida os
  tokens emitidos antes dele e derruba as conexões Socket.IO da pessoa (sala `user:<id>`).
- Conta suspensa ou cancelada recebe 402 em tudo, menos cobrança, login e Admin do SaaS.

Mais em [Segurança](Seguranca).

## Filas (BullMQ)

| Fila | Quem consome | Para quê |
|---|---|---|
| `wa-cmd-<shard>` | gateway do shard | conectar, enviar, desconectar |
| `reminders` | worker | lembrete antes do horário |
| `calendar` | worker | criar, atualizar e cancelar eventos no Google Agenda |
| `webhooks` | worker | entregar webhooks (até 8 tentativas, backoff exponencial) |
| `emails` | worker | e-mails (5 tentativas) |
| `billing` | worker | ciclo de cobrança (15 min) e conferência de faturas na Efí |

## Observabilidade

Métricas Prometheus só na rede interna: API em `:9100/metrics`, gateway em `:9101/metrics`, worker em `:9102/metrics`.
Pela internet, `/api/metrics` só responde com `METRICS_TOKEN`. Há instâncias por status, mensagens recebidas e
enviadas, latência HTTP, agendamentos criados e métricas do Node.

Os logs são JSON (pino), prontos para Loki ou ELK, e ocultam senhas, tokens, cookies e segredos. Healthchecks em
`/api/health`, `:9101/health` e `:9102/health`.
