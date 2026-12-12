# Fluxos

A API aceita **três formatos** para o mesmo atendimento (todos viram o mesmo grafo de nós no motor):

| Formato | Para quem | Como enviar |
|---|---|---|
| `menu-tree` (JSON) | o painel e **fronts de terceiros** que querem um editor visual | `{"kind": "menu-tree", ...}` em `POST /api/flows` com `format: "builder"` |
| YAML / JSON de nós | desenvolvedores que querem controle total | seção "Estrutura" abaixo |
| árvore legada | importação do BotSeguradora antigo | detectado automaticamente |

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

| Passo (`step.type`) | Campos | O que faz |
|---|---|---|
| `menu` | `text`, `image?`, `options[]` (1 a 10) | submenu; "0 Voltar" aparece sozinho |
| `message` | `text`, `image?`, `then`: `back` \| `main` \| `end` | responde (com foto, se houver) e volta ao menu, ao principal ou encerra |
| `schedule` | `serviceId?` (fixo), `askResource`, `askPartySize?`, `askNotes?`, `doneText?` | agendamento completo com confirmação; lista com 1 item é escolhida sozinha |
| `appointments` | — | lista e cancela agendamentos do cliente |
| `form` | `intro?`, `questions[{label, kind}]`, `doneText`, `notifyTeam?`, `sendTo?` (URL) | perguntas validadas; salva em Respostas |
| `human` | `text?` | transfere para atendimento humano |
| `end` | `text` | despedida |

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

---

# Formato de nós (YAML ou JSON)

Um fluxo é um grafo de **nós**. Cada mensagem do cliente avança a conversa a partir do nó atual.
O motor (`packages/flow-engine`) é puro: recebe o estado da sessão e o texto, devolve as respostas, o novo
estado e os "efeitos" (handoff, submissão, opt-out). Tudo que toca banco/integrações fica no *host* da API.

## Estrutura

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

## Templates

`{{vars.x}}` (respostas coletadas), `{{contact.name}}`, `{{contact.phone}}`, variáveis globais pelo nome (`{{empresa}}`),
caminhos (`{{vars.servico.label}}`, `{{vars.horario.meta.resourceName}}`) e valor padrão: `{{contact.name|cliente}}`.
Nas ações, `"{{vars}}"` sozinho passa o objeto inteiro (não vira texto).

## Nós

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

### Validações (`validate.type`)

`text` (minLength, maxLength) · `number` / `integer` (min, max) · `email` · `phone` · `cpf` · `cnpj` ·
`date` (DD/MM/AAAA, `futureOnly`, devolve AAAA-MM-DD) · `time` (HH:MM) · `regex` (`pattern`) · `yesno` (devolve true/false).
`errorText` personaliza a mensagem.

### Fontes de lista (`list.source`)

| Fonte | Parâmetros | Itens |
|---|---|---|
| `services` | — | Serviços ativos (nome, preço, duração) |
| `resources` | `serviceId?`, `minCapacity?`, `allowAny?`, `anyLabel?` | Profissionais/mesas/salas aptos; `allowAny` adiciona "qualquer um" (`id: any`) |
| `dates` | `serviceId` ou `serviceKey`, `resourceId?`, `days?` | Dias com horário livre (id `AAAA-MM-DD`) |
| `slots` | `serviceId`/`serviceKey`, `resourceId?`, `date`, `limit?` | Horários livres (id ISO; `meta.resourceId`, `meta.resourceName`) |
| `my_appointments` | — | Próximos agendamentos do contato |

### Ações (`action.action`)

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
automaticamente: menus viram `menu`, perguntas viram `question` em sequência, com confirmação "Salvar/Refazer" e
`saveSubmission`. Veja `examples/flows/legado-botseguradora.yaml`.

## Diferenças em relação ao BotSeguradora original

O BotSeguradora guardava o estado em variáveis globais (`currentMenu`, `previousMenus`), compartilhadas por **todos**
os clientes: duas pessoas conversando ao mesmo tempo embaralhavam o menu uma da outra. Aqui cada conversa tem a
sua sessão no Postgres, as mensagens de um mesmo contato são processadas em ordem, e a sessão expira por inatividade.
