# Agenda

> **Para quem:** quem precisa entender como o sistema calcula horários livres, evita horário duplicado, sincroniza com o Google e manda lembretes.  
> **Antes, leia:** [Arquitetura](Arquitetura)

## Peças

| Peça | No painel | No código |
|---|---|---|
| Serviço (duração fixa, de tanto a tanto ou nenhuma; preço; intervalo depois) | Serviços e equipe | `services` |
| Profissional, mesa ou sala (capacidade, agenda do Google própria) | Serviços e equipe | `resources` |
| Expediente por dia da semana | Serviços e equipe | `availability_rules` |
| Folgas e feriados | ainda sem tela: pela API (`/time-off`) | `time_off` |
| Agendamento | Agenda | `appointments` |

## Duração dos serviços

Cada serviço tem um dos três jeitos de duração (`services.duration_mode`):

| Jeito | O cliente vê | A agenda reserva |
|---|---|---|
| Tempo fixo (`fixed`) | "30 min" | `duration_min` |
| De tanto a tanto (`range`) | "30 a 45 min" | o maior tempo (`duration_max_min`), para nunca encavalar dois clientes |
| Sem duração (`none`) | nada, só o nome e o preço | `duration_min`, que o painel chama de "a agenda segura" (30 min de início) |

As regras ficam em `apps/api/src/modules/catalog/duration.ts` (e a cópia do painel em `apps/web/src/lib/duration.ts`).

## Horários livres e horário duplicado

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

### Nunca encavala dois clientes com a mesma pessoa (todos os planos)

- **Duração de tanto a tanto** (ex.: 30 min a 1h): a agenda reserva o tempo **maior**. Quem marca às 10h com o João
  segura o João até as 11h; o horário das 10h30 com ele some da lista. Com outro profissional, 10h30 continua livre.
- **Sem duração**: a agenda segura o tempo escolhido em "a agenda segura ... a cada horário marcado".
- **Intervalo entre atendimentos** (`bufferMin` do serviço): vale dos dois lados, depois do cliente anterior e antes
  do próximo.
- **Última barreira no banco**: mesmo marcando pelo painel, pela API ou com `force`, o Postgres recusa dois agendamentos
  ativos que se cruzam no mesmo profissional (resposta 409 "Horário indisponível").

```mermaid
gantt
  dateFormat HH:mm
  axisFormat %H:%M
  section João
  Cliente das 10h (30 min a 1h, reserva 1h) :a, 10:00, 60m
  10h30 com o João: bloqueado              :crit, 10:30, 30m
  Próximo livre com o João                  :11:00, 30m
```

Isso é testado no teste de unidade dos horários (`slots.test.ts`) e no smoke ("duração de tanto a tanto não deixa
encavalar"), que passa pelo banco de verdade.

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

## No painel: o mês inteiro e os agendamentos novos

A tela **Agenda** mostra o mês inteiro (de segunda a domingo), com até três horários por dia e um "+ mais" quando passa
disso. Tocar em um dia abre a lista completa dele embaixo; se o dia estiver vazio, aparecem os próximos horários marcados.
O link "Ver na agenda" das conversas abre direto no dia certo (`/agenda?dia=AAAA-MM-DD`).

Agendamento que chegou pelo robô ou pela API nasce **novo** (`appointments.seen_at` vazio). O que alguém marca pelo
painel já nasce visto.

```mermaid
flowchart LR
  robo["cliente agenda pelo WhatsApp<br/>(ou por um sistema, pela API)"] --> novo["seen_at vazio"]
  novo --> bol["bolinha vermelha em Agenda<br/>(GET /notifications)"]
  novo --> ini["aviso no Início"]
  novo --> conv["etiqueta NOVO na conversa"]
  abre["dono abre a Agenda"] -->|"POST /appointments/seen"| visto["seen_at = agora<br/>a bolinha apaga"]
  abre --> dest["os novos ficam destacados<br/>enquanto a página estiver aberta"]
```

A bolinha de **Conversas** conta as conversas com mensagens que ninguém leu (`conversations.unread`). Abrir a conversa
zera; com ela aberta, as mensagens que chegam já contam como lidas. O número total também aparece no título da aba do
navegador, como "(3) Sempraberto".

Nas **Conversas**, quem agendou ganha uma etiqueta na lista (filtro "Agendaram") e, no meio das mensagens, uma marcação
no ponto em que o agendamento foi feito, com o serviço, o profissional e a data.

Se o robô faz **perguntas antes de confirmar** (veja [Fluxos](Fluxos#perguntas-antes-de-confirmar-o-agendamento)), as
respostas do cliente e a observação ficam no agendamento: aparecem nos detalhes do horário (tocar nele na Agenda), na
lista do dia, na marcação da conversa e na descrição do evento do Google Agenda.

## Google Agenda

Cada empresa conecta a própria conta Google em **Configurações > Google Agenda** (o dono da plataforma libera a integração
uma vez, em [Serviços externos](Servicos-externos#google-agenda)). Recurso do plano Profissional ou acima.

```mermaid
flowchart LR
  ag["agendamento criado, alterado<br/>ou cancelado"] -->|"fila calendar (5 tentativas)"| ev["evento no Google Agenda<br/>da empresa"]
  goo["eventos já marcados no Google<br/>(agenda própria do profissional)"] -->|"bloqueiam os horários"| livres["horários livres"]
```

Se o profissional tem uma agenda do Google própria (campo `googleCalendarId` em `/resources`), os compromissos dela
tiram horários da lista: o robô nunca oferece um horário em que ele já está ocupado lá.

## Lembretes

Por padrão, 24 horas e 2 horas antes do horário (ajustável em **Configurações**). Recurso do plano Profissional ou acima.

```mermaid
sequenceDiagram
  participant W as worker (fila reminders)
  participant C as Cliente
  participant G as gateway
  W->>C: lembrete: responda 1 para confirmar ou 2 para cancelar
  C->>G: "1" (ou sim, confirmo)
  G-->>C: Presença confirmada. Até lá!
  Note over G: agendamento vira confirmado
  C->>G: "2" (ou cancelar, não)
  G-->>C: Agendamento cancelado. Se quiser remarcar, digite menu.
  Note over G: agendamento vira cancelado e o horário volta a ficar livre
```

Cada agendamento tem um id fixo na fila: remarcar troca o lembrete, não cria outro.

Rotas da agenda em [API](API#agenda).

---

**Trilha 3. Como funciona** · Anterior: [Arquitetura](Arquitetura) · Próximo: [Fluxos](Fluxos)
