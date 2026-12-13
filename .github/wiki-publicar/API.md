# API

> **Para quem:** quem vai integrar outro sistema (ERP, site, app) ou fazer um front próprio.  
> **Antes, leia:** [Glossário](Glossario)

Base: `https://SEU_DOMINIO/api`. Documentação interativa (OpenAPI/Swagger): `/api/docs`. JSON: `/api/docs/json`.

Nesta página: [primeiro pedido](#primeiro-pedido-em-3-passos) · [autenticação](#autenticação) · [rotas](#rotas).
Avisos em tempo real e webhooks: [Tempo real e webhooks](Tempo-real-e-webhooks).

## Primeiro pedido em 3 passos

1. No painel, **Configurações > Integrações**, crie uma chave de API (aparece uma vez só: copie). Exige o plano
   **Equipe** ou acima.
2. Liste os serviços da empresa:

```bash
curl https://SEU_DOMINIO/api/services -H "X-Api-Key: ab_live_..."
```

3. Explore o resto no Swagger, em `https://SEU_DOMINIO/api/docs` (no desenvolvimento: http://localhost:3000/api/docs).

## Autenticação

| Quem | Como |
|---|---|
| Painel | `POST /auth/login` devolve `accessToken` (JWT, 15 min) e grava o refresh token num cookie `httpOnly`. `POST /auth/refresh` renova, trocando o refresh token a cada uso. |
| Integrações e revenda | Crie uma chave em Configurações > Integrações (`POST /api-keys`) e envie `X-Api-Key: ab_live_...`. Exige o plano **Equipe** ou acima; se a empresa descer de plano, a chave para de funcionar (402). A chave age como administrador da empresa. |

- O cadastro só aceita **@gmail.com** (configurável em `ALLOWED_EMAIL_DOMAINS`). Endereços com `+` ou variações com
  pontos do mesmo Gmail contam como a mesma conta.
- Até confirmar o e-mail, o token só acessa `/auth/*` (403 `email_not_verified`). Chaves de API não são afetadas.
- Papel, situação e e-mail confirmado são conferidos no banco a cada pedido. Desativar ou remover alguém, ou trocar ou
  redefinir a senha, encerra as sessões na hora (401 `session_revoked`).
- `POST /auth/password` (trocar a senha) encerra as outras sessões e devolve um `accessToken` novo para quem trocou.
- Um refresh token já trocado, quando reapresentado (cookie copiado), encerra todas as sessões da pessoa.

```mermaid
sequenceDiagram
  participant P as Painel
  participant A as API
  P->>A: POST /auth/login
  A-->>P: accessToken (15 min) + cookie httpOnly com o refresh token R1
  P->>A: pedidos com Authorization: Bearer
  A-->>P: 401 token_expired
  P->>A: POST /auth/refresh (cookie R1)
  A-->>P: accessToken novo + cookie R2 (R1 deixa de valer)
  Note over P,A: alguém reapresenta R1 (cookie copiado)
  P->>A: POST /auth/refresh (cookie R1)
  A-->>P: 401 e todas as sessões da pessoa encerradas
```

### Limites

- 300 pedidos por minuto por IP (429), configurável em `RATE_LIMIT_MAX`. O IP vem só do proxy confiável
  (`TRUST_PROXY_HOPS`).
- Login e cadastro: 10 por minuto por IP (`AUTH_RATE_LIMIT`), e a conta trava por 15 minutos depois de 10 senhas
  erradas seguidas (429 `account_locked`). "Esqueci minha senha" destrava.
- Reenviar confirmação: 3 a cada 10 minutos. Esqueci a senha: 5 a cada 15 minutos.

### Erros

Formato: `{ "error": "codigo", "message": "texto", "details"?: ... }`.

| Código | Quando |
|---|---|
| `401 token_expired` | token vencido: renove com `/auth/refresh` |
| `401 session_revoked` | sessão encerrada (senha trocada, pessoa desativada): entre de novo |
| `402 plan_limit` | recurso fora do plano; `details` traz `feature`, `plan` e `upgradeTo` |
| `402 account_suspended` | empresa suspensa por falta de pagamento ou cancelada |
| `403 email_not_verified` | e-mail ainda não confirmado |
| `409 conflict` | horário ocupado |
| `429 account_locked` | muitas senhas erradas nesta conta |

## Rotas

### Sistema

```
GET    /health                         { ok: true } quando a API está no ar (usado pelos healthchecks)
GET    /metrics                        métricas Prometheus; pela internet só com METRICS_TOKEN
GET    /docs · GET /docs/json          Swagger e OpenAPI
```

### Conta

```
POST   /auth/register | /auth/login | /auth/refresh | /auth/logout
POST   /auth/impersonate/stop          sai da conta do cliente e volta para a sessão do Admin   (register: { company, name, email, password, segment, phone })
GET    /verification                   { required, verified, channels, phoneMasked }: confirmação do WhatsApp do teste grátis
POST   /verification/send              { phone, channel? }  manda o código (whatsapp | sms | simulado)
POST   /verification/check             { code }  -> { ok, trial: ok | used }
GET    /auth/me                        usuário e empresa (sem dados de cobrança)
POST   /auth/verify-email              { token }  link do e-mail de confirmação (devolve sessão)
POST   /auth/resend-verification
POST   /auth/forgot-password           { email }  resposta igual exista ou não a conta
POST   /auth/reset-password            { token, password }  devolve sessão e derruba as outras
POST   /auth/password                  { current, next }    devolve sessão nova e derruba as outras
POST   /auth/guide-seen                marca o guia "Como usar" como visto

GET    /tenant  ·  PATCH /tenant       dados e regras da empresa
GET    /business/info                 variáveis do robô ({{servicos}}, {{endereco}}, {{horario}}) e robôs com texto de exemplo
GET    /onboarding  ·  POST /onboarding   assistente do primeiro acesso: sugestões do ramo; grava endereço, horário,
                                       serviços e quem atende de uma vez (dono e administrador)
GET    /app-config                    configuração pública do painel (devMailbox só no desenvolvimento)
GET    /users   ·  POST /users  ·  PATCH /users/:id  ·  DELETE /users/:id
                                       só o dono cria, altera ou remove administradores
GET    /api-keys · POST /api-keys · DELETE /api-keys/:id   (a chave aparece uma vez só)
```

### WhatsApp e conversas

```
GET    /instances                      números de WhatsApp
POST   /instances                      { name, flowId? }
PATCH  /instances/:id  ·  DELETE /instances/:id
POST   /instances/:id/connect          { pairingPhone? }  QR (evento wa:qr) ou código (wa:pairing_code); teste grátis sem número confirmado: 403
POST   /instances/:id/disconnect | /logout
POST   /instances/:id/messages         { to, text?, image? }  to = número com DDI (5511999998888); grupos não

GET    /conversations?status=human|bot
GET    /conversations/:id/messages        abrir zera as mensagens novas da conversa
POST   /conversations/:id/read            marca como lida (conversa aberta na tela)
GET    /conversations/:id/appointments    agendamentos do cliente desta conversa (marcações no chat)
POST   /conversations/:id/takeover | /release | /reply { text?, image? }
GET    /notifications                     { agenda, conversas }: números das bolinhas vermelhas
GET    /contacts?q=  ·  GET /contacts/:id/export  ·  DELETE /contacts/:id   (LGPD)
GET    /submissions                    respostas de formulários
```

### Robôs e imagens

```
GET    /flows | /flows/templates | /flows/:id
POST   /flows                          { name, source, format? }  (menu-tree, YAML ou JSON de nós)
PUT    /flows/:id  ·  DELETE /flows/:id
POST   /flows/validate                 { source }
POST   /flows/:id/simulate             { text, session }  conversa de teste de um fluxo salvo
POST   /flows/simulate                 { source, text, session }  conversa de teste sem salvar

POST   /media                          multipart, campo "file" → { id, ref: "media:<id>", url }
                                       JPG/PNG/WEBP; vira JPEG até 1600px, sem metadados (GPS, câmera)
GET    /media  ·  GET /media/:id  ·  DELETE /media/:id
```

O formato dos robôs está em [Fluxos](Fluxos).

### Agenda

```
GET    /services | /resources | /time-off       (+ POST/PATCH/DELETE; aceitam image: "media:<id>")
       serviço: { durationMode: fixed | range | none, durationMin, durationMaxMin? }  (range: max > min)
GET    /availability/dates?serviceId=&resourceId=&days=
GET    /availability/slots?serviceId=&resourceId=&date=AAAA-MM-DD
GET    /appointments?from=&to=&resourceId=&status=
POST   /appointments                   { serviceId|serviceKey, resourceId?, start, contactId?, customerName?, partySize?, notes?, answers?, force? }
       answers: [{ label, value }] (até 10) respostas às perguntas do agendamento; voltam em GET /appointments
PATCH  /appointments/:id               { status?, start?, resourceId?, notes? }
POST   /appointments/seen              { ids? }  marca os novos como vistos (sem ids: todos)
GET    /google/status · POST /google/connect · GET /google/calendars · PATCH /google · DELETE /google
PUT    /google/client · DELETE /google/client   Google próprio da empresa { clientId, clientSecret } (trocar desconecta a agenda)
GET    /google/callback                retorno do Google depois da autorização (não é chamada direto)
```

Só no desenvolvimento e nos testes (quando nenhum e-mail sai de verdade), para simular o cliente sem WhatsApp:

```
POST   /dev/simulate-inbound           { instanceId, text, name?, phone? }  mensagem do cliente pelo caminho de verdade
POST   /dev/reminder-now               { appointmentId }  manda o lembrete desse agendamento agora
```

### Planos e cobrança

```
GET    /billing/plans                  público
GET    /billing/usage                  uso do mês e limites do plano
GET    /billing/subscription           plano, período, mudança agendada, fatura em aberto
GET    /billing/profile · PUT /billing/profile   quem paga: nome, CPF/CNPJ, e-mail, telefone, Pix ou boleto
POST   /billing/checkout               { plan, cycle }  → { action, message, invoice }
                                       action: checkout | upgrade (fatura) | scheduled | upgraded | kept | contact
POST   /billing/cancel  ·  POST /billing/resume      cancelar no fim do período / desistir
GET    /billing/invoices · GET /billing/invoices/:id  (QR Code em SVG, Pix copia e cola, linha e PDF do boleto)
POST   /billing/invoices/:id/check     conferir o pagamento (na Efí, no máximo a cada 20 s)
POST   /billing/invoices/:id/reissue   nova cobrança (vencida, ou trocar Pix/boleto)
POST   /billing/invoices/:id/simulate  só com pagamento simulado liberado ou na homologação da Efí
```

Dados de cobrança e faturas: só dono e administrador. Os avisos da Efí chegam em
`/billing/webhooks/efi/<token>/pix` e `/billing/webhooks/efi/<token>/charges` (token secreto na URL). Ver
[Planos e cobrança](Planos-e-cobranca).

### Integrações

```
GET    /webhooks/events · GET /webhooks · POST /webhooks { url, events[] } · PATCH|DELETE /webhooks/:id
POST   /webhooks/test
```

### Admin do SaaS (só super admin)

```
GET    /admin/overview                 números da plataforma (empresas, pagantes, testes, atrasos, uso em 30 dias)
GET    /admin/tenants?q=               empresas (busca por nome, e-mail ou WhatsApp do dono)
GET    /admin/tenants/:id              tudo de uma empresa: equipe, WhatsApps, uso, faturas, Google, histórico
PATCH  /admin/tenants/:id              { plan?, status?, trialEndsAt?, name?, billingExempt?, phoneVerified? }
GET    /admin/tenants/:id/usage
POST   /admin/tenants/:id/impersonate  "Entrar na conta": sessão do dono da empresa, marcada com o Admin (até 2 h)
PUT    /admin/tenants/:id/google-client · DELETE   Google próprio da empresa { clientId, clientSecret }
DELETE /admin/tenants/:id/google       desconecta a agenda da empresa
PATCH  /admin/users/:id                { active?, emailVerified: true }  ·  POST /admin/users/:id/password-reset
GET    /admin/audit?tenantId=&limit=   histórico da plataforma
GET    /admin/billing · PUT /admin/billing                   provedor, ambiente, credenciais da Efí
POST   /admin/billing/certificate · DELETE /admin/billing/certificate/:env
POST   /admin/billing/test                                   teste de conexão com a Efí
POST   /admin/billing/cycle                                  roda o ciclo de cobrança agora
GET    /admin/google · PUT /admin/google · DELETE /admin/google   cliente OAuth do Google Agenda (vale na hora; a chave nunca volta)
GET    /admin/verification · PUT /admin/verification            canal do código: WhatsApp da conta de administração;
       { smsEnabled: true } passa a mandar só por SMS (exige o SMS Gateway salvo); whatsappInstanceId só da conta de administração
POST   /admin/verification/test        { phone, channel }  mensagem de teste
GET    /admin/invoices · POST /admin/invoices/:id/{mark-paid|cancel|reissue|sync}
```

### Exemplo: agendar por um sistema externo

```bash
curl -X POST https://app.exemplo.com/api/appointments \
  -H "X-Api-Key: ab_live_..." -H "content-type: application/json" \
  -d '{"serviceKey":"reserva","start":"2026-12-18T22:00:00-03:00","customerName":"Paulo","partySize":4}'
```

---

**Trilha 4. Integrar** · Anterior: [Segurança](Seguranca) · Próximo: [Tempo real e webhooks](Tempo-real-e-webhooks)
