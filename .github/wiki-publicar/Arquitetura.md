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

### Ao subir

```mermaid
flowchart LR
  start(["node dist/main.js &lt;papel&gt;"]) --> papel{papel}
  papel -->|"api ou all"| mig["migrações do banco"] --> boot["cria o super admin<br/>(só se não existir nenhum)"] --> http["HTTP :3000<br/>métricas :9100"]
  papel -->|"gateway ou all"| shard["reconecta os números do seu shard<br/>(sem pedir QR)"] --> m1["métricas :9101"]
  papel -->|"worker ou all"| filas["consome as filas e agenda<br/>o ciclo de cobrança (15 min)"] --> m2["métricas :9102"]
```

O super admin vem de `SUPERADMIN_EMAIL`/`SUPERADMIN_PASSWORD` (o instalador gera a senha). Com várias réplicas da API
subindo juntas, uma trava no Postgres garante que ele seja criado uma vez só.

### Por que separar o gateway

Cada número conectado mantém um WebSocket aberto com o WhatsApp. Se duas réplicas abrirem o mesmo número, o WhatsApp
derruba uma delas (`connectionReplaced`). Por isso cada número pertence a **um shard**. A API nunca fala com o Baileys
direto: ela enfileira comandos na fila do shard dono do número, e só ele consome essa fila.

```mermaid
flowchart LR
  api["api (qualquer réplica)"] -->|"shard = md5(instanceId) % GATEWAY_SHARD_COUNT"| escolhe{shard}
  escolhe -->|0| q0["fila wa-cmd-0"] --> g0["gateway-0"]
  escolhe -->|1| q1["fila wa-cmd-1"] --> g1["gateway-1"]
  escolhe -->|2| q2["fila wa-cmd-2"] --> g2["gateway-2"]
  g0 & g1 & g2 -->|"QR, status, mensagens<br/>(@socket.io/redis-emitter)"| redis[("Redis")]
  redis -->|Socket.IO| painel(["painel"])
```

Comandos: `connect`, `send`, `logout` e outros (envio com até 3 tentativas).

### Sessão do WhatsApp

`usePostgresAuthState` grava `creds` e as chaves Signal na tabela `wa_auth`, criptografadas com AES-256-GCM
(`ENCRYPTION_KEY`). O container do gateway é descartável: ao reiniciar, ele reconecta todos os números do shard sem
pedir QR de novo. O backup do Postgres cobre as sessões.

```mermaid
stateDiagram-v2
  [*] --> disconnected
  disconnected --> connecting: conectar
  connecting --> qr: precisa ler o QR
  qr --> connecting: QR lido
  connecting --> connected
  connected --> disconnected: queda de rede (reconecta sozinho)
  connected --> logged_out: desconectado pelo celular
  connected --> replaced: aberto em outro lugar
  logged_out --> [*]
  replaced --> [*]
```

## Caminho de uma mensagem

```mermaid
sequenceDiagram
  autonumber
  participant C as Cliente
  participant B as Baileys (gateway)
  participant I as inbound.ts
  participant M as motor de fluxos
  participant H as host (agenda, contatos)
  participant P as Postgres
  participant R as Redis
  C->>B: mensagem
  B->>I: messages.upsert
  Note over B,I: ignora grupos, status, canais<br/>e mensagens do próprio número
  Note over I: fila por contato: respostas sempre em ordem
  I->>P: contato, conversa e mensagem
  I->>R: message:new (painel) e webhook message.received
  alt confirmação de lembrete pendente
    I->>P: "1" confirma, "2" cancela
  else
    I->>M: step(sessão, texto) com o fluxo da conexão (cache por versão)
    M->>H: horários livres, agendar, contatos, http.request
    H-->>M: resultados
    M-->>I: respostas, novo estado, efeitos
  end
  I->>B: respostas (com "digitando...")
  B->>C: resposta
  I->>P: uso do plano, efeitos (atendente, formulário, opt-out) e sessão da conversa
```

## Agenda

```mermaid
flowchart LR
  exp["expediente<br/>(availability_rules)"] --> livres
  ag["agendamentos ativos"] -->|subtrai| livres
  folga["folgas e feriados"] -->|subtrai| livres
  goo["eventos do Google<br/>(profissional com agenda própria)"] -->|subtrai| livres
  livres["horários livres"] --> regras["duração, intervalo entre atendimentos,<br/>grade e antecedência mínima,<br/>no fuso da empresa (Luxon)"]
  regras --> lista["lista para o cliente"]
```

"Qualquer profissional" junta todos os aptos e escolhe o primeiro livre em cada horário.

```mermaid
sequenceDiagram
  participant A as Cliente A
  participant B as Cliente B
  participant API as API / robô
  participant P as Postgres
  A->>API: 14:00 com Ana
  B->>API: 14:00 com Ana
  API->>P: insere A
  API->>P: insere B
  P-->>API: A gravado
  P--xAPI: B recusado (EXCLUDE USING gist: sobreposição)
  API-->>A: confirmado
  API-->>B: 409, o robô oferece outro horário
```

Depois de criar ou alterar um agendamento:

```mermaid
flowchart LR
  mud["agendamento criado ou alterado"] --> cal["fila calendar<br/>evento no Google"]
  mud --> lem["fila reminders<br/>lembrete com id fixo por agendamento<br/>(remarcar substitui)"]
  mud --> rt["Socket.IO<br/>appointment:update"]
  mud --> wh["webhook<br/>appointment.*"]
```

## Cobrança

Detalhes de negócio em [Planos e cobrança](Planos-e-cobranca). No código:

- `modules/billing/service.ts`: faturas, assinatura, emissão (Pix com vencimento, boleto com Pix ou manual), conferência
  na Efí, baixa, renovação, atraso e suspensão.
- `lib/efi/*`: cliente HTTP da Efí (OAuth com cache no Redis, mTLS do Pix), leitura do certificado `.p12`/`.pem` e o
  teste de conexão do Admin.
- Cálculos puros (períodos, proporcional, txid, CPF/CNPJ) ficam em `math.ts`, `documents.ts` e `plans-data.ts`,
  testáveis sem banco.

```mermaid
flowchart LR
  sched["upsertJobScheduler<br/>a cada 15 min"] -->|job cycle| fila["fila billing"]
  aviso["aviso da Efí<br/>(webhook Pix ou boleto)"] -->|job sync| fila
  botao["Conferir pagamento<br/>(no máximo a cada 20 s)"] --> sync
  fila --> ciclo["cycle: renova o que venceu,<br/>marca atraso, suspende, confere abertas"]
  fila --> sync["sync: relê a cobrança na Efí"]
  ciclo --> sync
  sync -->|"paga na Efí"| baixa["baixa da fatura<br/>e plano liberado"]
  sync -->|"não paga"| nada["nada muda"]
```

O aviso da Efí nunca dá baixa sozinho: ele só dispara a releitura na Efí.

## Multiempresa e sessões

Toda consulta filtra por `tenant_id` vindo do token ou da chave de API; IDs recebidos são conferidos contra a empresa.
Conta suspensa ou cancelada recebe 402 em tudo, menos cobrança, login e Admin do SaaS.

```mermaid
flowchart TB
  req["pedido com token (15 min)<br/>ou X-Api-Key"] --> assina{"assinatura e prazo ok?"}
  assina -->|não| e401["401 token_expired"]
  assina -->|sim| carimbo{"emitido antes do carimbo<br/>'encerrar sessões' (Redis)?"}
  carimbo -->|sim| e401b["401 session_revoked"]
  carimbo -->|não| user["papel, situação e e-mail confirmado<br/>do banco (cache de 30 s no Redis,<br/>apagado a cada mudança)"]
  user --> ativo{"pessoa ativa?"}
  ativo -->|não| e401b
  ativo -->|sim| conta{"empresa suspensa ou cancelada?"}
  conta -->|"sim (fora de cobrança/login/admin)"| e402["402 account_suspended"]
  conta -->|não| ok["segue, sempre filtrando por tenant_id"]
```

Encerrar sessões (senha trocada, pessoa desativada) também derruba as conexões Socket.IO da pessoa (sala `user:<id>`).
Mais em [Segurança](Seguranca).

## Filas (BullMQ)

```mermaid
flowchart LR
  api["api"]
  gw["gateway"]
  wk["worker"]
  api -->|"conectar, enviar, desconectar"| waq["wa-cmd-&lt;shard&gt;"] --> gwc["gateway dono do shard"]
  api & gw -->|"agendamento pelo painel ou pelo robô"| rem["reminders<br/>lembrete antes do horário"]
  api & gw -->|"agendamento pelo painel ou pelo robô"| cal["calendar<br/>evento no Google (5 tentativas)"]
  api & gw -->|"eventos da empresa"| whq["webhooks<br/>8 tentativas, backoff exponencial"]
  api -->|"cadastro, senha, faturas"| em["emails<br/>5 tentativas"]
  wk -->|"faturas do ciclo"| em
  api -->|"aviso da Efí: sync"| bil["billing"]
  wk -->|"agenda o cycle a cada 15 min"| bil
  rem & cal & whq & em & bil --> wkc["worker consome"]
```

## Observabilidade

```mermaid
flowchart LR
  api["api :9100/metrics"] --> prom["Prometheus<br/>(rede interna)"]
  gw["gateway :9101/metrics"] --> prom
  wk["worker :9102/metrics"] --> prom
  prom --> graf["Grafana<br/>https://SEU_DOMINIO/grafana"]
  fora(["internet"]) -->|"só com METRICS_TOKEN"| pub["/api/metrics"]
```

Há instâncias por status, mensagens recebidas e enviadas, latência HTTP, agendamentos criados e métricas do Node.
Os logs são JSON (pino), prontos para Loki ou ELK, e ocultam senhas, tokens, cookies e segredos. Healthchecks em
`/api/health`, `:9101/health` e `:9102/health`.
