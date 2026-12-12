# API

Base: `https://SEU_DOMINIO/api` · Documentação interativa (OpenAPI/Swagger): `/api/docs` · JSON: `/api/docs/json`

## Autenticação

| Quem | Como |
|---|---|
| Painel | `POST /auth/login` devolve `accessToken` (JWT, 15 min) e grava o refresh token em cookie httpOnly. `POST /auth/refresh` renova (com rotação). |
| Integrações / revenda | Crie uma chave em Configurações → API (`POST /api-keys`) e envie `X-Api-Key: ab_live_...`. Disponível nos planos Pro+. |

Limite padrão: 300 req/min por IP ou chave (`429` ao exceder). Login e cadastro: 10/min.

Cadastro só com **@gmail.com** (configurável em `ALLOWED_EMAIL_DOMAINS`); "+" e variações com pontos do mesmo Gmail
são recusadas/consideradas a mesma conta. Até confirmar o e-mail, o token só acessa `/auth/*` (403 `email_not_verified`).
Chaves de API não são afetadas.

Erros seguem `{ "error": "codigo", "message": "texto", "details"?: [...] }`.
Códigos úteis: `401 token_expired`, `402 plan_limit`, `402 account_suspended`, `409 conflict` (horário ocupado).

## Endpoints principais

```
POST   /auth/register | /auth/login | /auth/refresh | /auth/logout
GET    /auth/me                        inclui emailVerifiedAt e guideSeenAt
POST   /auth/verify-email              { token }  link do e-mail de confirmação (devolve sessão)
POST   /auth/resend-verification       reenvia a confirmação (3 a cada 10 min)
POST   /auth/forgot-password           { email }  resposta igual exista ou não a conta
POST   /auth/reset-password            { token, password }  (devolve sessão; derruba as outras sessões)

GET    /instances                      números de WhatsApp
POST   /instances                      { name, flowId? }
POST   /instances/:id/connect          { pairingPhone? }  → QR (evento wa:qr) ou código (wa:pairing_code)
POST   /instances/:id/disconnect | /logout
POST   /instances/:id/messages         { to, text?, image? }  envia texto ou foto (text vira legenda)

GET    /flows | /flows/templates
POST   /flows                          { name, source, format? }  (menu-tree, YAML ou JSON de nós)
PUT    /flows/:id
POST   /flows/validate                 { source }
POST   /flows/:id/simulate             { text, session }  conversa de teste de um fluxo salvo
POST   /flows/simulate                 { source, text, session }  conversa de teste sem salvar (editores visuais)

POST   /media                          multipart, campo "file" → { id, ref: "media:<id>", url }  (JPG/PNG/WEBP; vira JPEG até 1600px)
GET    /media                          galeria da empresa
GET    /media/:id                      imagem (pública, id impossível de adivinhar; cache longo)
DELETE /media/:id

GET    /services | /resources | /time-off       (+ POST/PATCH/DELETE; aceitam image: "media:<id>")
GET    /availability/dates?serviceId=&resourceId=&days=
GET    /availability/slots?serviceId=&resourceId=&date=AAAA-MM-DD
GET    /appointments?from=&to=&resourceId=&status=
POST   /appointments                   { serviceId|serviceKey, resourceId?, start, customerName?, notes?, force? }
PATCH  /appointments/:id               { status?, start?, resourceId?, notes? }

GET    /conversations?status=human|bot
GET    /conversations/:id/messages
POST   /conversations/:id/takeover | /release | /reply { text?, image? }
GET    /contacts?q=  ·  GET /contacts/:id/export  ·  DELETE /contacts/:id   (LGPD)
GET    /submissions

GET    /webhooks/events · POST /webhooks { url, events[] } · POST /webhooks/test
GET    /billing/plans · GET /billing/usage
```

Exemplo: agendar por um sistema externo

```bash
curl -X POST https://app.exemplo.com/api/appointments \
  -H "X-Api-Key: ab_live_..." -H "content-type: application/json" \
  -d '{"serviceKey":"reserva","start":"2026-12-18T22:00:00-03:00","customerName":"Paulo","partySize":4}'
```

## Tempo real (Socket.IO)

Conecte em `path: /api/socket.io` com `auth: { token: accessToken }`. Eventos por empresa:
`wa:qr`, `wa:pairing_code`, `wa:status`, `message:new`, `conversation:update`, `appointment:update`, `handoff:requested`.

## Webhooks

Eventos: `message.received`, `appointment.created`, `appointment.updated`, `appointment.cancelled`,
`submission.created`, `handoff.requested`, `instance.status`.

Corpo: `{ "id", "event", "createdAt", "data" }`. Headers: `X-Sempraberto-Event`, `X-Sempraberto-Delivery`,
`X-Sempraberto-Timestamp`, `X-Sempraberto-Signature`. Até 8 tentativas com backoff exponencial; responda 2xx.

Verificação (Node):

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
