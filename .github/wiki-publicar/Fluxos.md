# Fluxos

> **Para quem:** quem monta robôs pela API ou cria um editor próprio. No painel, o construtor visual faz tudo isso sem código.  
> **Antes, leia:** [Glossário](Glossario) (robô, nó, sessão)

Nesta página: [qual formato usar](#qual-formato-usar) · [menu-tree](#formato-visual-menu-tree-recursivo) ·
[formato de nós](#formato-de-nós-yaml-ou-json) · [legado](#formato-legado-botseguradora)

## Qual formato usar

A API aceita **três formatos** para o mesmo atendimento (todos viram o mesmo grafo de nós no motor):

| Formato | Para quem | Como enviar |
|---|---|---|
| `menu-tree` (JSON) | o painel e **fronts de terceiros** que querem um editor visual | `{"kind": "menu-tree", ...}` em `POST /api/flows` com `format: "builder"` |
| YAML / JSON de nós | desenvolvedores que querem controle total | seção "Estrutura" abaixo |
| árvore legada | importação do BotSeguradora antigo | detectado automaticamente |

```mermaid
flowchart LR
  mt["menu-tree<br/>(painel e fronts de terceiros)"] --> conv["conversão e validação<br/>(POST /api/flows)"]
  yaml["YAML / JSON de nós"] --> conv
  leg["árvore legada<br/>(BotSeguradora)"] --> conv
  conv --> grafo["grafo de nós único"]
  grafo --> motor["motor de fluxos<br/>packages/flow-engine"]
```

## Formato visual `menu-tree` (recursivo)

Pensado para ser montado por pessoas sem conhecimento técnico: um menu tem opções, cada opção dispara um **passo**, e um
passo pode ser outro menu (recursão sem limite de profundidade). O painel em `apps/web/src/components/builder/` é uma
implementação de referência; qualquer front pode gerar este JSON e usar `POST /api/flows/simulate` para testar sem salvar.

```json
{
  "kind": "menu-tree", "version": 1, "name": "Barbearia", "segment": "barbearia",
  "greeting": "Olá, {{contact.name|cliente}}!",
  "numberStyle": "plain",
  "closingText": "Obrigado! Até breve.",
  "menu": { "type": "menu", "id": "m1", "text": "Como posso ajudar?", "options": [
    { "id": "o1", "label": "Agendar horário",
      "step": { "type": "schedule", "id": "s1", "serviceId": null, "askResource": true } },
    { "id": "o2", "label": "Nossos serviços",
      "step": { "type": "menu", "id": "m2", "text": "Qual área?", "options": [
        { "id": "o3", "label": "Unhas", "step": { "type": "message", "id": "s3", "text": "Mão: R$ 30", "then": "back" } } ] } },
    { "id": "o4", "label": "Cotação", "step": { "type": "form", "id": "f1", "doneText": "Recebido!", "notifyTeam": true,
      "questions": [ { "id": "q1", "label": "Seu nome", "kind": "name" }, { "id": "q2", "label": "CPF", "kind": "cpf" } ] } },
    { "id": "o5", "label": "Atendente", "step": { "type": "human", "id": "h1" } }
  ] }
}
```

O exemplo acima vira esta conversa:

```mermaid
flowchart LR
  g["Olá, cliente!"] --> m1{"m1: Como posso ajudar?"}
  m1 -->|1 Agendar horário| s1["schedule<br/>serviço, profissional, dia, horário, confirmação"]
  m1 -->|2 Nossos serviços| m2{"m2: Qual área?"}
  m2 -->|1 Unhas| s3["message: Mão R$ 30"] -->|then: back| m2
  m2 -->|0 Voltar| m1
  m1 -->|3 Cotação| f1["form: Seu nome, CPF"] --> rec["Recebido!<br/>salva em Respostas e avisa a equipe"]
  m1 -->|4 Atendente| h1["human<br/>bot em silêncio"]
```

| Passo (`step.type`) | Campos | O que faz |
|---|---|---|
| `menu` | `text`, `image?`, `options[]` (1 a 10) | submenu; "0 Voltar" aparece sozinho |
| `message` | `text`, `image?`, `then`: `back` \| `main` \| `end` | responde (com foto, se houver) e volta ao menu, ao principal ou encerra |
| `schedule` | `serviceId?` (fixo), `askResource`, `askPartySize?`, `askNotes?`, `notesText?`, `questions?` (até 5), `doneText?` | agendamento completo com confirmação; lista com 1 item é escolhida sozinha |
| `appointments` | — | lista e cancela agendamentos do cliente |
| `form` | `intro?`, `questions[{label, kind}]`, `doneText`, `notifyTeam?`, `sendTo?` (URL) | perguntas validadas; salva em Respostas |
| `human` | `text?` | transfere para atendimento humano |
| `end` | `text` | despedida |

### Perguntas antes de confirmar o agendamento

No passo `schedule`, o dono pode pedir que o robô pergunte algumas coisas **depois que o cliente escolhe o horário** e
**antes do resumo**. No painel fica em **Robô de atendimento**, opção **Agendar horário**, quadro **Perguntas antes de
confirmar (opcional)**:

- **Pedir uma observação** (`askNotes`): o cliente escreve o que quiser (ex.: o tipo de corte). O texto da pergunta é
  seu (`notesText`); em branco, vale o exemplo do ramo. Quem não tem nada a dizer responde "não" e nada é gravado.
- **Perguntas suas** (`questions`, até 5): cada uma com o tipo da resposta (texto, sim ou não, data, número, e-mail...)
  e a opção "o cliente pode pular esta pergunta" (`optional`). Para pular, ele digita *pular*. Há sugestões prontas por
  ramo (ex.: na barbearia, "É a sua primeira vez aqui?").

```mermaid
flowchart LR
  hor["cliente escolhe o horário"] --> q["perguntas suas<br/>(pode pular as opcionais)"]
  q --> obs["observação<br/>(responde não se não tiver)"]
  obs --> res["resumo com as respostas<br/>1 Confirmar"]
  res --> ag["agendamento gravado<br/>notes e answers"]
  ag --> onde["Agenda, Conversas<br/>e Google Agenda"]
```

```json
{ "type": "schedule", "id": "agendar", "askResource": true, "askNotes": true,
  "notesText": "Quer avisar algo ao barbeiro? Ex.: o tipo de corte.",
  "questions": [ { "id": "primeira", "label": "É a sua primeira vez aqui?", "kind": "yesno", "optional": true } ] }
```

As respostas aparecem no resumo para o cliente conferir e ficam gravadas no próprio agendamento: a observação em
`notes` e as perguntas em `answers` (`[{ label, value }]`, "sim" ou "não" nas de sim ou não). Pergunta pulada não é
gravada. Onde aparecem: nos detalhes do horário na **Agenda**, na marcação do agendamento nas **Conversas** e na
descrição do evento no **Google Agenda**.

Isso é diferente do passo `form` (Formulários, plano Profissional): o formulário coleta dados soltos (um orçamento, um
cadastro) e guarda em **Respostas recebidas**; as perguntas do agendamento ficam presas ao horário marcado e estão em
todos os planos.

### Imagens

Qualquer opção (`options[].image`), menu (`menu.image`, capa) e mensagem (`step.image`) aceita uma imagem:
`"media:<id>"` (enviada por `POST /api/media`) ou uma URL `https://`. Como o WhatsApp mostra:

- **foto na opção**: antes do menu, uma foto por opção com a legenda `*1.* Nome da opção`; depois o menu em texto;
- **capa do menu**: o menu inteiro vai como legenda da foto (legendas acima de ~1000 caracteres vão como texto separado);
- **mensagem com foto**: foto com o texto na legenda;
- **serviços e profissionais** com foto (`image` em `/services` e `/resources`) aparecem com foto nas listas do agendamento.

Imagens de outra empresa são recusadas ao salvar. Se uma imagem for apagada depois, o robô envia só o texto.
Imagem por URL precisa ser `https://` público e ser uma imagem de verdade (o conteúdo é conferido antes de enviar).

Tipos de pergunta (`kind`): `text, name, phone, email, cpf, cnpj, date, time, number, yesno`.

Recursos por plano: fotos (`image`) e formulários (`form`) exigem o Profissional ou acima. Salvar um robô com eles num
plano sem o recurso devolve 402 `plan_limit` com o plano que libera (ver [Planos e cobrança](Planos-e-cobranca)).
Se a empresa descer de plano depois, o robô continua funcionando e as fotos saem só como texto.

O campo `emoji` das opções e o `numberStyle: "emoji"` continuam aceitos pela API para compatibilidade, mas o painel
não usa emojis.
`id`s: letras, números, `_` e `-` (o painel gera aleatórios). Erros de validação voltam com o caminho
(ex.: `menu.options.1.step.options.0.label`).

## Formato de nós (YAML ou JSON)

Um fluxo é um grafo de **nós**. Cada mensagem do cliente avança a conversa a partir do nó atual.
O motor (`packages/flow-engine`) é puro: recebe o estado da sessão e o texto, devolve as respostas, o novo
estado e os "efeitos" (handoff, submissão, opt-out). Tudo que toca banco/integrações fica no *host* da API.

```mermaid
flowchart LR
  ent["sessão da conversa + texto do cliente"] --> step["step()<br/>(puro, sem I/O)"]
  step <-->|"listas, ações"| host["host da API<br/>agenda, contatos, http.request"]
  step --> msgs["respostas"]
  step --> nova["novo estado da sessão"]
  step --> ef["efeitos: handoff, submissão,<br/>opt-out, fim de sessão"]
```

A cada mensagem, o motor decide nesta ordem (as palavras vêm de `settings.keywords`):

```mermaid
flowchart TB
  msg["mensagem do cliente"] --> exp{"sessão parada há mais que<br/>sessionTimeoutMinutes?"}
  exp -->|sim| reset["timeoutText e sessão nova"] --> optout
  exp -->|não| optout{"parar / stop?"}
  optout -->|sim| o1["optOutText, opt-out e fim"]
  optout -->|não| sair{"sair / encerrar?"}
  sair -->|sim| o2["exitText e fim"]
  sair -->|não| menu{"menu / inicio?"}
  menu -->|sim| o3["volta ao início<br/>(e tira do atendimento humano)"]
  menu -->|não| hum{"conversa com atendente humano?"}
  hum -->|sim| o4["bot fica em silêncio"]
  hum -->|não| at{"atendente / humano?"}
  at -->|sim| o5["humanNode ou transferência"]
  at -->|não| volta{"0 / voltar?<br/>(em pergunta numérica, 0 é resposta)"}
  volta -->|sim| o6["menu anterior"]
  volta -->|não| no["resposta ao nó atual"]
```

Numa sessão nova, a primeira mensagem sempre começa pelo nó `start` (só "parar" vale antes disso).

### Estrutura

```yaml
version: 1
name: Nome do fluxo
segment: barbearia            # opcional, só para organização
settings:                     # tudo opcional
  timezone: America/Sao_Paulo
  sessionTimeoutMinutes: 30   # inatividade que reinicia a conversa
  timeoutText: "Vamos recomeçar."
  showBackOption: true        # mostra "0 Voltar" quando há para onde voltar
  backLabel: Voltar
  numberStyle: plain          # plain: *1.* em negrito (padrão) · emoji: números em quadradinhos coloridos
  invalidOptionText: "Opção inválida..."
  exitText: "Atendimento encerrado..."
  optOutText: "Você não receberá mais mensagens automáticas."
  humanNode: atendente        # nó usado quando o cliente digita "atendente"
  keywords:
    menu: [menu, inicio]
    back: ["0", voltar]
    exit: [sair, encerrar]
    human: [atendente, humano]
    optOut: [parar, stop]
variables:                    # constantes acessíveis como {{nome}}
  empresa: Minha Empresa
start: inicio                 # primeiro nó
nodes:
  inicio: { type: message, text: "Olá!", next: menu }
```

### Templates

`{{vars.x}}` (respostas coletadas), `{{contact.name}}`, `{{contact.phone}}`, variáveis globais pelo nome (`{{empresa}}`),
as **variáveis do negócio** (abaixo),
caminhos (`{{vars.servico.label}}`, `{{vars.horario.meta.resourceName}}`) e valor padrão: `{{contact.name|cliente}}`.
Nas ações, `"{{vars}}"` sozinho passa o objeto inteiro (não vira texto).

#### Variáveis do negócio

A API preenche estas variáveis com o que está cadastrado **agora**, em toda mensagem (no WhatsApp e no teste do
painel). Assim o robô nunca mostra um preço ou endereço de exemplo, e mudar um serviço muda o robô na hora.

| Variável | No construtor visual | Vem de |
|---|---|---|
| `{{servicos}}` | botão **+ serviços e preços** | serviços ativos: `*Corte*: R$ 40,00 · 30 min`, um por linha |
| `{{endereco}}` | botão **+ endereço** | Configurações > Empresa (ou o assistente) |
| `{{horario}}` | botão **+ horário de funcionamento** | horário de funcionamento, agrupado: "Segunda a sexta, das 9h às 19h"; sem ele, o expediente da equipe |

```mermaid
flowchart LR
  cad["serviços, endereço e horário<br/>cadastrados no painel"] --> api["API monta as variáveis<br/>a cada mensagem"] --> robo["robô responde<br/>com os dados de agora"]
```

Variáveis com o mesmo nome em `variables` do próprio fluxo têm prioridade. Os modelos de cada ramo já usam
`{{servicos}}` em "Serviços e preços" e `{{endereco}}` + `{{horario}}` em "Endereço e horário". Robôs antigos com texto
de exemplo ("Rua Exemplo", "exemplo.com") mostram um aviso na tela do robô, com o botão **Trocar pelos dados reais**.

### Nós

| Tipo | Campos | Comportamento |
|---|---|---|
| `message` | `text`, `image?`, `next?` | Envia (como foto com legenda, se houver `image`) e segue. Sem `next`, encerra. |
| `menu` | `text`, `image?` (capa), `options[{label, next, image?, aliases?, set?}]`, `var?`, `invalidText?` | Opções numeradas. Aceita o número, o texto da opção ou um alias. `set` grava valores em `vars`. |
| `question` | `text`, `var`, `next`, `validate?`, `maxRetries?`, `onMaxRetries?` | Pergunta livre com validação. |
| `list` | `text`, `source`, `params?`, `var`, `next`, `emptyText?`, `onEmpty?` | Menu com itens dinâmicos (ver fontes). Guarda `{id, label, meta}` em `var`. |
| `action` | `action`, `params?`, `var?`, `successText?`, `errorText?`, `onSuccess?`, `onError?` | Executa uma ação. Sem `onError`, volta ao último menu. |
| `condition` | `rules[{var, op, value?, next}]`, `else` | `op`: `eq, neq, gt, gte, lt, lte, in, exists, empty, matches`. |
| `handoff` | `text?`, `queue?` | Passa para humano. O bot fica em silêncio até "menu" ou até o atendente devolver. |
| `end` | `text?`, `saveSubmission?` | Encerra. Com `saveSubmission: true`, grava `vars` em **Respostas** e dispara `submission.created`. |
| `goto` | `next` | Salto. |

#### Validações (`validate.type`)

`text` (minLength, maxLength) · `number` / `integer` (min, max) · `email` · `phone` · `cpf` · `cnpj` ·
`date` (DD/MM/AAAA, `futureOnly`, devolve AAAA-MM-DD) · `time` (HH:MM) · `regex` (`pattern`) · `yesno` (devolve true/false).
`errorText` personaliza a mensagem.

#### Fontes de lista (`list.source`)

| Fonte | Parâmetros | Itens |
|---|---|---|
| `services` | — | Serviços ativos (nome, preço, duração) |
| `resources` | `serviceId?`, `minCapacity?`, `allowAny?`, `anyLabel?` | Profissionais/mesas/salas aptos; `allowAny` adiciona "qualquer um" (`id: any`) |
| `dates` | `serviceId` ou `serviceKey`, `resourceId?`, `days?` | Dias com horário livre (id `AAAA-MM-DD`) |
| `slots` | `serviceId`/`serviceKey`, `resourceId?`, `date`, `limit?` | Horários livres (id ISO; `meta.resourceId`, `meta.resourceName`) |
| `my_appointments` | — | Próximos agendamentos do contato |

#### Ações (`action.action`)

| Ação | Parâmetros |
|---|---|
| `appointment.create` | `serviceId`/`serviceKey`, `resourceId` (use `{{vars.horario.meta.resourceId}}`), `start`, `partySize?`, `notes?`, `customerName?` |
| `appointment.cancel` / `appointment.confirm` | `appointmentId`: só funciona com agendamentos do próprio cliente da conversa, mesmo que o id venha de algo que ele digitou |
| `contact.update` | `name?`, `email?` e quaisquer campos extras (vão para `contact.fields`) |
| `http.request` | `url`, `method?`, `headers?`, `body?`: integra com ERP, CRM, cotação. Resultado fica em `var`. Regras: só HTTPS público (rede interna é bloqueada), métodos GET/POST/PUT/PATCH/DELETE, sem seguir redirecionamentos, até 8 s e 512 KB de resposta |
| `notify.team` | `text`: alerta no painel |
| `set` | pares `caminho: valor` gravados em `vars` |

Para criar fontes ou ações novas (ex.: cardápio de um ERP, estoque, CEP), adicione um `case` em
`apps/api/src/gateway/flow-host.ts`. O motor não precisa mudar.

## Formato legado (BotSeguradora)

Arquivos no formato em árvore (`text`, `options`, `questions`, `text_after`) são detectados e convertidos
automaticamente. Veja `examples/flows/legado-botseguradora.yaml`.

```mermaid
flowchart LR
  text["text + options"] --> menu["nó menu"]
  qs["questions"] --> q["nós question em sequência"] --> conf{"Salvar ou Refazer?"}
  conf -->|Salvar| fim["end com saveSubmission<br/>(text_after como despedida)"]
  conf -->|Refazer| q
```

### Diferenças em relação ao BotSeguradora original

O BotSeguradora guardava o estado em variáveis globais (`currentMenu`, `previousMenus`), compartilhadas por **todos**
os clientes: duas pessoas conversando ao mesmo tempo embaralhavam o menu uma da outra. Aqui cada conversa tem a
sua sessão no Postgres, as mensagens de um mesmo contato são processadas em ordem, e a sessão expira por inatividade.

```mermaid
flowchart LR
  subgraph antes["BotSeguradora"]
    a1["cliente A"] --> glob[("currentMenu global")]
    b1["cliente B"] --> glob
  end
  subgraph agora["Sempraberto"]
    a2["cliente A"] --> sa[("sessão de A")]
    b2["cliente B"] --> sb[("sessão de B")]
  end
```

Para testar qualquer formato sem salvar: `POST /api/flows/simulate` ([API](API#robôs-e-imagens)).

---

**Trilha 3. Como funciona** · Anterior: [Agenda](Agenda) · Próximo: [Segurança](Seguranca)
