# Agenda

> **Para quem:** quem precisa entender como o sistema calcula horários livres, evita horário duplicado, sincroniza com o Google e manda lembretes.  
> **Antes, leia:** [Arquitetura](Arquitetura)

## Peças

| Peça | No painel | No código |
|---|---|---|
| Serviço (duração, preço, intervalo depois) | Serviços e equipe | `services` |
| Profissional, mesa ou sala (capacidade, agenda do Google própria) | Serviços e equipe | `resources` |
| Expediente por dia da semana | Serviços e equipe | `availability_rules` |
| Folgas e feriados | ainda sem tela: pela API (`/time-off`) | `time_off` |
| Agendamento | Agenda | `appointments` |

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
