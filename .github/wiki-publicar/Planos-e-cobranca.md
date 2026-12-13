# Planos e cobrança

> **Para quem:** quem vende: o que cada plano libera, quanto custa e como o cliente paga.  
> **Antes, leia:** [Glossário](Glossario)

Nesta página: [planos](#planos) · [como o cliente paga](#como-o-cliente-paga) · [regras](#regras).
Para **ligar** a Efí no servidor: [Serviços externos](Servicos-externos#efí-bank).

## Planos

Planos, preços e o que cada um libera ficam em `apps/api/src/modules/billing/plans-data.ts`. Os ids (`starter`, `pro`,
`business`, `enterprise`) são internos; o cliente vê os nomes:

| Plano | Mensal | Anual (10x) | Para quem | Libera |
|---|---|---|---|---|
| Essencial | R$ 49,90 | R$ 499,00 | quem atende sozinho | robô que agenda, perguntas antes de confirmar, painel de conversas; 1 WhatsApp, 2 profissionais, 1 acesso, 1.500 msgs |
| **Profissional** (recomendado) | R$ 62,90 | R$ 629,00 | quem quer menos faltas | + fotos no robô, lembretes com confirmação, Google Agenda, formulários; 5 profissionais, 3 acessos, 4.000 msgs |
| Equipe | R$ 79,90 | R$ 799,00 | mais de um WhatsApp e equipe no painel | + até 3 WhatsApps, um robô por número; 12 profissionais, 8 acessos, 8.000 msgs |
| Rede | R$ 99,90 | R$ 999,00 | várias unidades / sistema próprio | + até 10 WhatsApps, API e webhooks; 40 profissionais, 25 acessos, 20.000 msgs |

Cada plano custa cerca de **um quarto a mais** que o de baixo (+R$ 13,00, +R$ 17,00 e +R$ 20,00 por mês). A ideia é o
cliente pensar "por pouco mais eu levo o de cima". Os cards mostram essa diferença ("Só R$ 13,00 a mais por mês") e o
que o plano traz a mais que o de baixo ("Tudo do Essencial, mais:"). Um teste de unidade garante a regra: cada degrau
fica entre 15% e 35% acima do anterior, e o de cima nunca tem menos que o de baixo.

Quem precisa de mais que o Rede (mais números, mais mensagens) fala com a VieiraTechnology pelo WhatsApp: o bloco
"Precisa de mais que o Rede?" fica embaixo dos planos.

```mermaid
flowchart LR
  e["Essencial<br/>R$ 49,90"] -->|"+ R$ 13,00<br/>fotos, lembretes, formulários,<br/>Google Agenda"| p["Profissional<br/>R$ 62,90"]
  p -->|"+ R$ 17,00<br/>3 WhatsApps, robô por número,<br/>equipe no painel"| q["Equipe<br/>R$ 79,90"]
  q -->|"+ R$ 20,00<br/>10 WhatsApps,<br/>API e webhooks"| r["Rede<br/>R$ 99,90"]
  r -->|"precisa de mais?"| v["VieiraTechnology<br/>pelo WhatsApp"]
```

O teste grátis dura `TRIAL_DAYS` dias (14 por padrão) e tem os recursos do Profissional: o cliente sente o valor
completo antes de escolher. Cada conta tem um teste grátis.

Não há limite de vezes para nenhum plano: o cliente fica nele enquanto paga, pode subir ou descer quando quiser e,
se cancelar, pode assinar de novo depois.

**Bloqueio de recursos (no servidor, não só na tela):** salvar robô com foto/formulário, foto em serviço, Google Agenda,
API e webhooks devolvem 402 `plan_limit` com `details.upgradeTo`. Quem desce de plano não quebra: o robô continua, as
fotos saem só como texto e os lembretes param.

**Venda dentro do painel (upsell):**
- guia **Como usar** abre no plano da conta (teste grátis, Essencial, Profissional, Equipe ou Rede), com os limites
  dele e a aba marcada como "seu plano"; as outras abas mostram o que cada plano libera. Sem login, abre no
  Profissional (o recomendado);
- página **Planos** (`/planos`) com mensal/anual, comparação, calculadora de faltas e perguntas frequentes;
- **vitrine do plano de cima**: cada plano tem um vídeo curto dele funcionando, gravado no painel de verdade, com
  **capítulos** ao lado ("Pule para o que interessa"). Tocar num capítulo leva o vídeo àquele ponto; o capítulo que está
  passando fica destacado. Quem está num plano vê o vídeo do plano logo acima (o teste grátis conta como Profissional,
  então vê o Equipe). Cada vídeo mostra só o que o plano traz a mais que o de baixo, e a vitrine lembra a diferença de
  preço ("só R$ 17,00 a mais que o Profissional");
- a vitrine aparece no menu lateral ("Veja o X funcionando", com a marca **novo** até a primeira vez) e no Início; quem
  acaba de assinar o Essencial vê o vídeo do Profissional uma única vez, logo depois de assinar;
- recurso bloqueado aparece com o mesmo selo de cadeado em todo o painel e, ao tocar, abre o vídeo já no capítulo daquele
  recurso (o cadeado dos lembretes começa no capítulo "Lembretes automáticos");
- na página **Planos** e na página inicial do site, cada plano tem o botão **Ver funcionando**.

```mermaid
flowchart LR
  plano["plano atual"] --> prox["plano logo acima"]
  prox --> vid["vídeo do plano<br/>/videos/planos/plano.mp4"]
  vid --> cap["capítulos<br/>plano.json"]
  cad["cadeado de um recurso"] -->|"abre no capítulo"| cap
  vid --> cta["Quero o plano<br/>(ou Falar com a VieiraTechnology)"]
```

| Plano | O que o vídeo mostra |
|---|---|
| Essencial | o robô respondendo, as perguntas antes de confirmar, o cliente agendando sozinho, a agenda do mês |
| Profissional | fotos dos serviços no robô, lembrete com confirmação, formulário com as respostas no painel, Google Agenda |
| Equipe | vários números de WhatsApp, um robô por número, login para cada pessoa |
| Rede | até 10 unidades no mesmo painel, chave de API e webhooks, e o contato para quem precisa de mais |

## Como o cliente paga

A assinatura é cobrada pela **Efí Bank** (antiga Gerencianet), com **Pix com vencimento** ou **boleto com QR Code Pix**,
à escolha do cliente. Sem gateway intermediário: o dinheiro cai direto na sua conta Efí.

Como funciona para o cliente:

```mermaid
sequenceDiagram
  participant C as Cliente (painel)
  participant S as Sempraberto
  participant E as Efí Bank
  C->>S: escolhe o plano em Planos + dados de quem paga<br/>(nome, CPF/CNPJ, e-mail, telefone, Pix ou boleto)
  Note over S: dados guardados criptografados,<br/>valem para as próximas faturas
  S->>E: cria a cobrança (Pix com vencimento ou boleto com Pix)
  S-->>C: fatura com QR Code, copia e cola, linha digitável e PDF
  S-->>C: a mesma fatura por e-mail
  C->>E: paga
  loop a cada 5 s, com a fatura aberta
    C->>S: já pagou?
    S->>E: confere (no máximo a cada 20 s)
  end
  S-->>C: pago, plano liberado
  Note over S,C: a cada período (mês ou ano) sai uma fatura nova.<br/>Sem débito automático: Pix com vencimento e boleto não cobram sozinhos.
```

Os dados de quem paga mudam em Configurações > Plano.

## Configuração feita por nós

Quem tem um **plano pago e em dia** (inclusive conta cortesia) pode pedir para a VieiraTechnology configurar o Google
Agenda da empresa: o botão do WhatsApp aparece na aba **Planos** (seção "Configuração feita por nós") e em
**Configurações > Google Agenda**. No teste grátis, o lugar do botão mostra o caminho para os planos. Para fazer a
configuração, entre na conta da empresa pelo **Admin do SaaS > Empresas > Entrar na conta**.

## Regras

**Teste grátis: um por número.** Toda conta nova confirma o WhatsApp do dono com um código antes de conectar o robô. Se o
número já liberou um teste grátis em outra conta, a conta nova nasce sem teste grátis (`trialEndsAt` = agora) e o painel
mostra "O teste grátis acabou". A trava é do banco (`tenants.trial_phone` é único). Como configurar o envio do código:
[Serviços externos](Servicos-externos#código-de-confirmação-do-número).


Ao escolher um plano (`POST /billing/checkout`):

```mermaid
flowchart TB
  esc["escolheu plano e período"] --> perfil{"dados de cobrança completos?"}
  perfil -->|não| e400["400: preencha os dados primeiro"]
  perfil -->|sim| ativo{"já tem plano pago ativo?"}
  ativo -->|não| checkout["checkout: fatura do período inteiro"]
  ativo -->|sim| mesmo{"mesmo plano e período?"}
  mesmo -->|sim| kept["kept: nada muda<br/>(desfaz mudança ou cancelamento agendado)"]
  mesmo -->|não| sobe{"plano mais caro, mesmo período<br/>e período ainda em curso?"}
  sobe -->|não| scheduled["scheduled: vale na próxima renovação<br/>(descer, ou trocar mensal/anual)"]
  sobe -->|sim| dif{"diferença proporcional abaixo de<br/>BILLING_MIN_CHARGE_CENTS?"}
  dif -->|sim| upgraded["upgraded: muda já, sem cobrar"]
  dif -->|não| upgrade["upgrade: fatura só da diferença<br/>dos dias que faltam"]
```

**Cancelar** vale no fim do período pago (e dá para desistir antes dele). Situação da conta:

```mermaid
stateDiagram-v2
  state "teste grátis (plano trial)" as trial
  state "teste acabou" as fimteste
  [*] --> trial: cadastro (TRIAL_DAYS, padrão 14)
  trial --> fimteste: prazo acabou sem assinar
  trial --> active: pagou a primeira fatura
  fimteste --> active: pagou a primeira fatura
  active --> active: renovou (fatura nova a cada período, paga)
  active --> past_due: fatura venceu sem pagamento
  past_due --> active: pagou
  past_due --> suspended: BILLING_SUSPEND_AFTER_DAYS dias (padrão 7)
  suspended --> active: pagou (só a suspensão por atraso)
  active --> cancelled: cancelou (no fim do período pago)
  cancelled --> active: assinou de novo
  note right of fimteste
    o robô para de enviar,
    o painel segue aberto para assinar
  end note
  note right of suspended
    robô e painel param,
    os dados ficam
  end note
```

O ciclo que move essas situações roda a cada 15 minutos e também confere na Efí as faturas abertas. Os avisos da
Efí (webhook do Pix e notificação do boleto) só disparam a conferência: a cobrança é sempre relida na Efí antes de dar
baixa, então um aviso falso não libera nada, e um aviso perdido é pego pela conferência.

```mermaid
sequenceDiagram
  participant E as Efí
  participant W as endereço secreto de avisos
  participant F as fila billing
  E->>W: aviso de pagamento (pode ser falso ou repetido)
  W->>F: job sync da fatura
  F->>E: consulta a cobrança
  alt Efí confirma pago
    F->>F: baixa e plano liberado
  else não pago
    F->>F: nada muda
  end
```

Se a Efí não responde, a conferência é repetida sozinha (depois de 10, 20 e 40 segundos). Um boleto recém-criado sem a
linha digitável é conferido de novo a cada 10 segundos, por até 2 minutos.

### Nenhum pagamento se perde, nenhuma cobrança duplica

Uma chamada que cria cobrança pode chegar à Efí e a resposta se perder no caminho (internet caiu, demora). Repetir a
chamada criaria uma segunda cobrança, e um pagamento feito na primeira nunca seria reconhecido. Por isso:

- criar cobrança só é repetido sozinho quando a chamada com certeza não saiu (servidor da Efí fora do ar, endereço não
  encontrado);
- antes de chamar, a fatura guarda a tentativa: o `txid` do Pix, ou a data do boleto;
- depois de uma resposta perdida, ou na próxima tentativa, a cobrança é procurada na Efí (o Pix pelo `txid`, o boleto
  pelo número da fatura, que vai como `custom_id`) e aproveitada;
- um aviso de pagamento de uma cobrança que não é a atual da fatura (tentativa perdida, ou trocada de Pix para boleto)
  acha a fatura pelas referências guardadas ou pelo `custom_id`, e dá baixa. Uma cobrança extra não paga é cancelada;
- se a fatura já estava paga e outra cobrança dela também é paga, o Admin mostra "Paga duas vezes" para você devolver um
  dos pagamentos pela Efí.

```mermaid
flowchart TB
  t["fatura guarda a tentativa<br/>(txid ou data do boleto)"] --> c["cria a cobrança na Efí"]
  c -->|resposta chegou| ok["fatura com a cobrança"]
  c -->|resposta perdida| busca["procura na Efí<br/>Pix pelo txid, boleto pelo custom_id"]
  busca -->|achou| ok
  busca -->|não achou| erro["fatura guarda o motivo;<br/>a conferência tenta de novo"]
  aviso["aviso de pagamento de<br/>cobrança desconhecida"] --> acha["acha a fatura pela referência<br/>ou pelo custom_id"] --> baixa["baixa na fatura"]
```

**Dados de cobrança salvos de novo:** a fatura aberta que a Efí recusou (por um dado errado) sai de novo na hora, e
quem troca de Pix para boleto (ou o contrário) recebe a cobrança nova; a antiga é cancelada na Efí.

**Suspensão pelo Admin:** uma empresa que o Admin suspendeu continua suspensa mesmo pagando uma fatura; só o Admin
libera, mudando a situação para Ativa. O Admin mostra o motivo de cada suspensão: atraso (volta sozinha ao pagar), fim da
assinatura (volta ao assinar) ou Admin.

Multa e juros vão na própria cobrança (`BILLING_FINE_PERCENT`, padrão 2%, até 10%, e `BILLING_INTEREST_PERCENT_MONTH`,
padrão 1% ao mês). No boleto, os juros ficam no máximo em 0,33% ao dia, o limite da Efí.

Outro provedor? `POST /api/billing/webhook` continua aceitando `{ tenantId, plan, status }` assinado com HMAC
(`BILLING_WEBHOOK_SECRET`), para um adaptador próprio.

As respostas das perguntas frequentes (fidelidade, cancelamento) estão em `apps/web/src/components/pricing/Pricing.tsx`:
ajuste à sua política comercial.

## Para testar sem conta na Efí

`apps/api/scripts/fake-efi.mjs` é uma Efí de mentira (só Node, sem dependências) que responde como as APIs de verdade e
imita o pagamento: `POST /_test/pay/<txid ou charge_id>` marca como paga e manda o aviso para o sistema. Também imita os
problemas: `POST /_test/drop-next` faz a próxima cobrança ser criada com a resposta perdida (`{"reject": true}` recusa
sem criar) e `POST /_test/clone/<charge_id>` cria um boleto que o sistema não conhece, com o mesmo número de fatura. O CI
usa ela para testar Pix e boleto de ponta a ponta, inclusive esses casos. No `make dev` ela já roda sozinha (serviço `efi`): ver [Ambiente de desenvolvimento](Ambiente-de-desenvolvimento#e-mails-whatsapp-e-cobrança-no-desenvolvimento).

Por dentro: seção Cobrança em [Arquitetura](Arquitetura#cobrança) e as rotas em [API](API#planos-e-cobrança).

---

**Trilha 6. Negócio** · Anterior: [Escala e monitoramento](Escala-e-monitoramento) · Próximo: [Comercial e LGPD](Comercial-e-LGPD)
