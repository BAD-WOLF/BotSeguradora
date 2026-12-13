# Tempo real e webhooks

> **Para quem:** quem quer ser avisado na hora: um front próprio (Socket.IO) ou outro sistema (webhooks).  
> **Antes, leia:** [API](API)

| Quero... | Use |
|---|---|
| atualizar uma tela aberta na hora (nova mensagem, QR Code, agenda) | [Socket.IO](#tempo-real-socketio) |
| avisar outro sistema, mesmo sem ninguém com o painel aberto | [Webhooks](#webhooks) |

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

As bolinhas vermelhas da barra lateral (Agenda e Conversas) são atualizadas por `appointment:update` e `message:new`, e
também a cada 30 segundos, para o caso de a conexão em tempo real cair. Os números vêm de `GET /api/notifications`.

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

---

**Trilha 4. Integrar** · Anterior: [API](API) · Próximo: [Produção: roteiro (trilha 5)](Deploy)
