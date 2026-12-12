# Sempraberto

Seu WhatsApp atendendo sozinho, a qualquer hora.

O Sempraberto é uma plataforma SaaS multiempresa. Cada empresa conecta o próprio WhatsApp (via Baileys) e monta um
atendimento automático com menus. O robô responde dúvidas, mostra serviços e preços com fotos, faz perguntas e marca
horários na agenda, com sincronização no Google Agenda. O mesmo sistema atende barbearia, salão, restaurante,
clínica, oficina, seguradora e qualquer negócio que atende pelo WhatsApp: muda só o fluxo.

Há duas frentes de venda:

- **Painel** para quem não entende de tecnologia: login por empresa, QR Code, construtor visual de menus, agenda,
  conversas, planos e pagamento por Pix ou boleto.
- **API** para integradores e revenda: REST documentada no Swagger (`/api/docs`), chaves de API e webhooks assinados.

## Páginas

| Página | Para quem | O que tem |
|---|---|---|
| [Primeiros passos](Primeiros-passos) | quem desenvolve | `make dev` (tudo em Docker), node_modules de fora ou de dentro, testes, prints do guia |
| [Arquitetura](Arquitetura) | quem desenvolve | processos, caminho de uma mensagem, agenda, filas, observabilidade |
| [Fluxos](Fluxos) | quem monta robôs pela API | formato visual `menu-tree`, YAML/JSON de nós, validações, ações |
| [API](API) | integradores | autenticação, endpoints, tempo real, webhooks e verificação da assinatura |
| [Planos e cobrança](Planos-e-cobranca) | quem vende | planos, limites, Efí Bank (Pix e boleto), renovação, atraso, Admin do SaaS |
| [Deploy](Deploy) | quem opera | instalação em um comando, e-mail, Google, Efí, escala, monitoramento, backup automático |
| [Segurança](Seguranca) | quem opera e quem compra | isolamento entre empresas, sessões, SSRF, criptografia, checklist do servidor |
| [Comercial e LGPD](Comercial-e-LGPD) | quem vende | riscos do WhatsApp não oficial, LGPD, Google, revenda, checklist de lançamento |
| [Contribuindo](Contribuindo) | quem desenvolve | PRs, testes, esta wiki como submódulo e os scripts de git que a sincronizam |

## Em uma imagem

```
             ┌──────────── Traefik (HTTPS) ────────────┐
             │ /           → web (React, nginx)         │
             │ /api, ws    → api ×N (Fastify+Socket.IO) │
             └──────────────────────────────────────────┘
api ──BullMQ (wa-cmd-<shard>)──► gateway ×shards (Baileys) ──► WhatsApp
 │                                   │  motor de fluxos + agenda
 ├── Postgres (dados + sessões WA)   │
 ├── Redis (filas, cache, pub/sub) ◄─┘ eventos em tempo real → painel
 └── worker (lembretes, Google Agenda, webhooks, e-mails, cobrança)
```

## Onde fica cada coisa no código

```
packages/flow-engine   motor de fluxos puro (sem I/O), testado
apps/api               API REST + gateway Baileys + workers (mesma imagem, papéis diferentes)
apps/web               painel e site público (React, Vite, Tailwind, React Query, Socket.IO)
examples/flows         modelos prontos: barbearia, restaurante, salão, clínica, seguradora, formato legado
infra                  docker-compose de produção, Prometheus, Grafana
scripts/git            scripts de git que mantêm esta wiki sincronizada (ver Contribuindo)
docs                   esta wiki, como submódulo
```

> Esta wiki é a pasta `docs/` do repositório principal (submódulo). Edite pelo site ou pelo repositório: os scripts de
> git juntam as duas edições. Ver [Contribuindo](Contribuindo).
