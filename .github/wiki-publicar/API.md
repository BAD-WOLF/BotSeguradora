# API

Base: `https://SEU_DOMINIO/api`. Documentação interativa (OpenAPI/Swagger): `/api/docs`. JSON: `/api/docs/json`.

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

## Endpoints

### Sistema

```
GET    /health                         { ok: true } quando a API está no ar (usado pelos healthchecks)
GET    /metrics                        métricas Prometheus; pela internet só com METRICS_TOKEN
GET    /docs · GET /docs/json          Swagger e OpenAPI
```

### Conta

```
POST   /auth/register | /auth/login | /auth/refresh | /auth/logout
GET    /auth/me                        usuário e empresa (sem dados de cobrança)
POST   /auth/verify-email              { token }  link do e-mail de confirmação (devolve sessão)
POST   /auth/resend-verification
POST   /auth/forgot-password           { email }  resposta igual exista ou não a conta
POST   /auth/reset-password            { token, password }  devolve sessão e derruba as outras
POST   /auth/password                  { current, next }    devolve sessão nova e derruba as outras
POST   /auth/guide-seen                marca o guia "Como usar" como visto

GET    /tenant  ·  PATCH /tenant       dados e regras da empresa
GET    /users   ·  POST /users  ·  PATCH /users/:id  ·  DELETE /users/:id
                                       só o dono cria, altera ou remove administradores
GET    /api-keys · POST /api-keys · DELETE /api-keys/:id   (a chave aparece uma vez só)
```

### WhatsApp e conversas

```
GET    /instances                      números de WhatsApp
POST   /instances                      { name, flowId? }
PATCH  /instances/:id  ·  DELETE /instances/:id
POST   /instances/:id/connect          { pairingPhone? }  QR (evento wa:qr) ou código (wa:pairing_code)
POST   /instances/:id/disconnect | /logout
POST   /instances/:id/messages         { to, text?, image? }  to = número com DDI (5511999998888); grupos não

GET    /conversations?status=human|bot
GET    /conversations/:id/messages
POST   /conversations/:id/takeover | /release | /reply { text?, image? }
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
GET    /availability/dates?serviceId=&resourceId=&days=
GET    /availability/slots?serviceId=&resourceId=&date=AAAA-MM-DD
GET    /appointments?from=&to=&resourceId=&status=
POST   /appointments                   { serviceId|serviceKey, resourceId?, start, contactId?, customerName?, partySize?, notes?, force? }
PATCH  /appointments/:id               { status?, start?, resourceId?, notes? }
GET    /google/status · POST /google/connect · GET /google/calendars · PATCH /google · DELETE /google
GET    /google/callback                retorno do Google depois da autorização (não é chamada direto)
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
GET    /admin/tenants · PATCH /admin/tenants/:id · GET /admin/tenants/:id/usage
GET    /admin/billing · PUT /admin/billing                   provedor, ambiente, credenciais da Efí
POST   /admin/billing/certificate · DELETE /admin/billing/certificate/:env
POST   /admin/billing/test                                   teste de conexão com a Efí
POST   /admin/billing/cycle                                  roda o ciclo de cobrança agora
GET    /admin/google · PUT /admin/google · DELETE /admin/google   cliente OAuth do Google Agenda (vale na hora; a chave nunca volta)
GET    /admin/invoices · POST /admin/invoices/:id/{mark-paid|cancel|reissue|sync}
```

### Exemplo: agendar por um sistema externo

```bash
curl -X POST https://app.exemplo.com/api/appointments \
  -H "X-Api-Key: ab_live_..." -H "content-type: application/json" \
  -d '{"serviceKey":"reserva","start":"2026-12-18T22:00:00-03:00","customerName":"Paulo","partySize":4}'
```

## Tempo real (Socket.IO)

Conecte em `path: /api/socket.io` com `auth: (cb) => cb({ token: accessToken })`. Use a função (e não um objeto fixo)
para que cada reconexão mande o token atual. O servidor fecha a conexão quando o token vence ou a sessão é encerrada:
renove com `/auth/refresh` e reconecte.

```mermaid
sequenceDiagram
  participant P as Painel
  participant S as Socket.IO (api)
  P->>S: conecta com auth: (cb) => cb({ token })
  S-->>P: entra só na sala da empresa do token
  S-->>P: wa:qr, message:new, appointment:update...
  Note over S: token venceu ou sessão encerrada
  S--xP: desconecta
  P->>P: POST /auth/refresh
  P->>S: reconecta (a função manda o token novo)
```

Eventos da empresa: `wa:qr`, `wa:pairing_code`, `wa:status`, `message:new`, `conversation:update`,
`appointment:update`, `handoff:requested`.

## Webhooks

Eventos: `message.received`, `appointment.created`, `appointment.updated`, `appointment.cancelled`,
`submission.created`, `handoff.requested`, `instance.status`. Exige o plano **Equipe** ou acima.

- O endereço precisa ser **HTTPS público**: rede interna, `localhost` e IPs privados são recusados, e
  redirecionamentos não são seguidos.
- Corpo: `{ "id", "event", "createdAt", "data" }`. Cabeçalhos: `X-Sempraberto-Event`, `X-Sempraberto-Delivery`,
  `X-Sempraberto-Timestamp` e `X-Sempraberto-Signature`.
- Até 8 tentativas com backoff exponencial. Responda 2xx em até 10 s.

```mermaid
sequenceDiagram
  participant E as Evento (robô, painel, API)
  participant F as fila webhooks (worker)
  participant S as Seu sistema
  E->>F: message.received, appointment.created...
  F->>S: POST corpo + X-Sempraberto-Timestamp + X-Sempraberto-Signature
  S->>S: HMAC-SHA256(segredo, "timestamp.corpo") confere? timestamp com menos de 5 min?
  alt 2xx em até 10 s
    S-->>F: entregue
  else erro, demora ou fora do ar
    F->>F: espera mais a cada vez (até 8 tentativas)
    F->>S: tenta de novo, mesmo X-Sempraberto-Delivery
  end
```

Verificação da assinatura (Node):

```js
import { createHmac, timingSafeEqual } from 'node:crypto';
function valid(req, rawBody, secret) {
  const ts = req.headers['x-sempraberto-timestamp'];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;           // anti-replay
  const expected = createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
  const got = req.headers['x-sempraberto-signature'] ?? '';
  return got.length === expected.length && timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}
```
