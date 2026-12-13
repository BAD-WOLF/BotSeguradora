# Serviços externos

> **Para quem:** quem já instalou e vai ligar e-mail, Google Agenda, Efí Bank e armazenamento de fotos.  
> **Antes, leia:** [Instalação](Instalacao)

| Serviço | Para quê | Onde configura | Obrigatório |
|---|---|---|---|
| [E-mail (SMTP)](#e-mail) | confirmação de cadastro, senha, faturas | instalador | sim |
| [Google Agenda](#google-agenda) | sincronizar a agenda das empresas | Admin do SaaS > Plataforma (padrão) ou cada empresa | não |
| [Efí Bank](#efí-bank) | cobrar as assinaturas por Pix e boleto | Admin do SaaS > Efí Bank | para cobrar automático |
| [Fotos (S3)](#fotos-dos-menus) | guardar fotos fora do servidor | `.env` | não |
| [Código de confirmação](#código-de-confirmação-do-número) | um teste grátis por número (WhatsApp ou SMS) | Admin do SaaS > Confirmação do número | recomendado |

## E-mail

O worker confere o SMTP ao iniciar: no log aparece "SMTP ok" ou o motivo do erro (ex.: senha de app errada). Para ver:
`make logs`.

**Ao crescer**, use um provedor transacional (Brevo, Amazon SES, Resend, SendGrid) com domínio próprio (SPF/DKIM no
DNS). Basta rodar o instalador com `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` e `MAIL_FROM` novos.

Trocar o provedor depois: rode o instalador de novo só com as variáveis novas (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASS`, `MAIL_FROM`).

## Google Agenda

Configurado **pelo painel**, sem reiniciar nada:

1. console.cloud.google.com: crie o projeto e ative a **Google Calendar API**.
2. Google Auth Platform: público externo, escopos `calendar.events` e `calendar.readonly`. Para clientes fora da sua
   organização, o Google exige **verificação do app** (prazo de algumas semanas): comece cedo.
3. Clientes: crie um cliente **Aplicativo da Web**. O URI de redirecionamento exato aparece no painel, em
   **Admin do SaaS > Plataforma > Google Agenda** (`https://SEU_DOMINIO/api/google/callback`).
4. No mesmo cartão do painel, cole o ID do cliente e a chave secreta e salve. Vale na hora: as empresas já podem
   conectar a agenda em **Configurações > Google**.

A chave fica criptografada no banco e o painel nunca a mostra de volta. `GOOGLE_CLIENT_ID`/`SECRET` no `.env` continuam
funcionando como alternativa; o que for salvo no painel tem prioridade.

### Google próprio de cada empresa

Uma empresa também pode usar o **próprio** projeto do Google (útil enquanto o app da plataforma não passou pela
verificação do Google, que limita o acesso a usuários de teste). Três caminhos:

| Quem configura | Onde |
|---|---|
| a própria empresa, com passo a passo na tela | **Configurações > Google Agenda > Configurar por conta própria** |
| você, pelo Admin | **Admin do SaaS > Empresas > Detalhes** da empresa, cartão Google Agenda |
| você, dentro da conta dela | **Entrar na conta** e seguir a mesma tela da empresa |

```mermaid
flowchart LR
  pedido["empresa conecta o Google"] --> own{"tem Google próprio?"}
  own -->|sim| a["usa o cliente da empresa"]
  own -->|não| plat{"Admin configurou o padrão?"}
  plat -->|sim| b["usa o cliente da plataforma"]
  plat -->|não| env{"GOOGLE_* no .env?"}
  env -->|sim| c["usa o .env"]
  env -->|não| d["tela mostra o passo a passo<br/>e a ajuda da VieiraTechnology"]
```

Trocar ou remover o Google próprio desconecta a agenda (o Google prende o acesso ao cliente que o autorizou): é só
conectar de novo. Quem tem um **plano pago e em dia** vê na mesma tela, e na aba **Planos**, o botão para pedir à
VieiraTechnology que configure (WhatsApp (71) 98405-6597).

## Efí Bank

Como a cobrança funciona para o cliente está em [Planos e cobrança](Planos-e-cobranca). Para ligar:

Configuração (no **Admin do SaaS**, tudo guardado criptografado; as variáveis `EFI_*` do `.env.example` também servem):

1. Na Efí: **API > Aplicações > Criar aplicação**, com os escopos de **Cobranças** (boleto) e de **Pix** `cobv.write`,
   `cobv.read`, `webhook.write`, `webhook.read`. Cadastre uma **chave Pix** na conta.
2. Em **Admin do SaaS > Efí Bank**, cole o Client ID e o Client Secret do ambiente, a chave Pix, e envie o certificado
   `.p12` da aplicação (exigido pela API Pix).
3. Escolha **Efí Bank** e o ambiente (**Homologação** para testar, depois **Produção**) e toque em **Testar agora**. O teste
   diz o que funciona (boleto, Pix, avisos de pagamento) e, para cada falha, como resolver. Ele também registra o
   endereço dos avisos de Pix na Efí, que só aceita **HTTPS público** (`API_URL`).
4. Na homologação, o botão **Simular pagamento** da fatura dá baixa de verdade no boleto de teste, para validar o fluxo inteiro.

Sem Efí, o modo **manual** emite a fatura com as suas instruções (`BILLING_MANUAL_INSTRUCTIONS` ou o texto do Admin), e você
dá baixa em **Admin do SaaS > Faturas > Marcar paga**. `BILLING_ALLOW_SIMULATED_PAYMENTS=true` mostra o botão de simular
no modo manual: só para testes e demonstração, nunca em produção.

Outro provedor? `POST /api/billing/webhook` continua aceitando `{ tenantId, plan, status }` assinado com HMAC
(`BILLING_WEBHOOK_SECRET`), para um adaptador próprio.

## Código de confirmação do número

Quem cria uma conta confirma o próprio WhatsApp com um código de 6 números antes de conectar o robô. Cada número tem
direito a **um** teste grátis: a segunda conta com o mesmo número é criada, mas sem teste grátis (o robô só responde
depois de escolher um plano). Os dois jeitos de enviar o código são **sem custo por mensagem**:

| Canal | Como funciona | Custo |
|---|---|---|
| WhatsApp da plataforma (recomendado) | um número da própria plataforma, conectado em **Meu WhatsApp** da conta de administração, manda o código | nenhum |
| SMS por um celular Android | o app de código aberto **SMS Gateway for Android** (sms-gate.app) faz o celular mandar o SMS | só o plano do chip (muitos têm SMS ilimitado) |

SMS de provedor (Twilio, Firebase e outros) é cobrado por mensagem; o Firebase só dá 10 SMS por dia de graça. Por isso
os dois canais acima.

```mermaid
flowchart LR
  cad["cadastro com o WhatsApp"] --> email["confirma o e-mail"] --> pede["Receber o código"]
  pede --> canal{"canal configurado"}
  canal -->|WhatsApp| wa["número da plataforma"]
  canal -->|SMS| sms["celular Android<br/>(SMS Gateway)"]
  wa --> cod["digita os 6 números"]
  sms --> cod
  cod --> uso{"número já liberou<br/>um teste grátis?"}
  uso -->|não| ok["teste grátis liberado"]
  uso -->|sim| sem["conta sem teste grátis:<br/>escolhe um plano"]
```

**Para ligar pelo WhatsApp:** conecte um número só para isso em **Meu WhatsApp** da conta de administração e escolha
ele em **Admin do SaaS > Confirmação do número no teste grátis**.

**Para ligar por SMS:** instale o SMS Gateway for Android num celular com chip e copie da tela inicial do app o endereço,
o usuário e a senha para o mesmo cartão. No modo nuvem o endereço é `https://api.sms-gate.app/3rdparty/v1/message`; no
modo local, `http://IP-do-celular:8080/message` (o servidor precisa enxergar o celular na rede). A senha fica
criptografada e nunca volta para o navegador.

Use **Enviar mensagem de teste** no mesmo cartão para conferir. Com os dois ligados, quem está confirmando escolhe por
onde receber. Regras: o código vale 10 minutos, 5 tentativas, 1 reenvio por minuto e 5 códigos por dia por pessoa e por
número. As contas que já existiam antes desta regra não precisam confirmar.

No `make dev` e nos testes, sem canal configurado, o envio é **simulado**: o código chega por e-mail no Mailpit.

## Fotos dos menus

- `STORAGE_DRIVER=local` (padrão): volume Docker `uploads`, compartilhado entre `api` e `gateway`. Só funciona com todos
  os containers no mesmo servidor. Cópia: `make backup-uploads`.
- `STORAGE_DRIVER=s3`: qualquer serviço compatível com S3, recomendado ao escalar para mais de um servidor. Cloudflare R2
  é barato e não cobra saída: `S3_ENDPOINT=https://<conta>.r2.cloudflarestorage.com`, `S3_REGION=auto`.
- Toda imagem é validada pelo conteúdo, tem a rotação corrigida, perde os metadados (GPS, câmera), é reduzida a 1600px e
  convertida para JPEG. Limite por arquivo: `MEDIA_MAX_MB`. Espaço total por plano: `storageMb` em `billing/plans.ts`.

---

**Trilha 5. Produção** · Anterior: [Instalação](Instalacao) · Próximo: [Backup e restauração](Backup-e-restauracao)
