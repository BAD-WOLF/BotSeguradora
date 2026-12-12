# Serviços externos

> **Para quem:** quem já instalou e vai ligar e-mail, Google Agenda, Efí Bank e armazenamento de fotos.  
> **Antes, leia:** [Instalação](Instalacao)

| Serviço | Para quê | Onde configura | Obrigatório |
|---|---|---|---|
| [E-mail (SMTP)](#e-mail) | confirmação de cadastro, senha, faturas | instalador | sim |
| [Google Agenda](#google-agenda) | sincronizar a agenda das empresas | Admin do SaaS > Google Agenda | não |
| [Efí Bank](#efí-bank) | cobrar as assinaturas por Pix e boleto | Admin do SaaS > Efí Bank | para cobrar automático |
| [Fotos (S3)](#fotos-dos-menus) | guardar fotos fora do servidor | `.env` | não |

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
   **Admin do SaaS > Google Agenda** (`https://SEU_DOMINIO/api/google/callback`).
4. No mesmo cartão do painel, cole o ID do cliente e a chave secreta e salve. Vale na hora: as empresas já podem
   conectar a agenda em **Configurações > Google**.

A chave fica criptografada no banco e o painel nunca a mostra de volta. `GOOGLE_CLIENT_ID`/`SECRET` no `.env` continuam
funcionando como alternativa; o que for salvo no painel tem prioridade.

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

## Fotos dos menus

- `STORAGE_DRIVER=local` (padrão): volume Docker `uploads`, compartilhado entre `api` e `gateway`. Só funciona com todos
  os containers no mesmo servidor. Cópia: `make backup-uploads`.
- `STORAGE_DRIVER=s3`: qualquer serviço compatível com S3, recomendado ao escalar para mais de um servidor. Cloudflare R2
  é barato e não cobra saída: `S3_ENDPOINT=https://<conta>.r2.cloudflarestorage.com`, `S3_REGION=auto`.
- Toda imagem é validada pelo conteúdo, tem a rotação corrigida, perde os metadados (GPS, câmera), é reduzida a 1600px e
  convertida para JPEG. Limite por arquivo: `MEDIA_MAX_MB`. Espaço total por plano: `storageMb` em `billing/plans.ts`.

---

**Trilha 5. Produção** · Anterior: [Instalação](Instalacao) · Próximo: [Backup e restauração](Backup-e-restauracao)
