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

```mermaid
flowchart LR
  cliente(["Cliente no WhatsApp"]) <--> wa(("WhatsApp"))
  dono(["Empresa no painel"]) -->|HTTPS| traefik
  integrador(["Sistema do integrador"]) -->|"REST + X-Api-Key"| traefik

  subgraph servidor["Servidor (Docker Compose)"]
    traefik["Traefik<br/>HTTPS automático"]
    web["web<br/>painel React (nginx)"]
    api["api ×N<br/>Fastify + Socket.IO"]
    gateway["gateway ×shards<br/>Baileys + motor de fluxos + agenda"]
    worker["worker<br/>lembretes, Google, webhooks,<br/>e-mails, cobrança"]
    redis[("Redis<br/>filas, cache, pub/sub")]
    pg[("Postgres<br/>dados + sessões do WhatsApp")]
    backup["backup + backup-cripto"]

    traefik -->|"/"| web
    traefik -->|"/api e websocket"| api
    api -->|"comandos (fila do shard)"| redis
    redis -->|comandos| gateway
    gateway -->|"eventos (QR, mensagens)"| redis
    redis -->|"tempo real"| api
    redis -->|jobs| worker
    api --- pg
    gateway --- pg
    worker --- pg
    pg --> backup
  end

  gateway <--> wa
  worker --> google["Google Agenda"]
  worker --> efi["Efí Bank<br/>Pix e boleto"]
  worker -->|"webhooks assinados"| integrador
  backup -->|"só criptografado (rclone)"| nuvem["armazenamento externo"]
```

Detalhes de cada peça em [Arquitetura](Arquitetura).

## Onde fica cada coisa no código

```mermaid
flowchart LR
  repo["repositório"]
  repo --> engine["packages/flow-engine<br/>motor de fluxos puro (sem I/O), testado"]
  repo --> apiapp["apps/api<br/>API REST + gateway Baileys + workers<br/>(mesma imagem, papéis diferentes)"]
  repo --> webapp["apps/web<br/>painel e site público<br/>(React, Vite, Tailwind, React Query, Socket.IO)"]
  repo --> examples["examples/flows<br/>modelos: barbearia, salão, restaurante,<br/>clínica, seguradora, genérico e legado"]
  repo --> infra["infra<br/>compose de produção e de desenvolvimento,<br/>instalar.sh, Prometheus, Grafana, backup"]
  repo --> git["scripts/git<br/>sincronização desta wiki"]
  repo --> docs["docs<br/>esta wiki (submódulo)"]
  repo --> gh[".github<br/>CI, deploy, publicação da wiki, Dependabot"]
  apiapp -. "usa" .-> engine
  webapp -. "REST + Socket.IO" .-> apiapp
```

> Esta wiki é a pasta `docs/` do repositório principal (submódulo). Edite pelo site ou pelo repositório: os scripts de
> git juntam as duas edições. Ver [Contribuindo](Contribuindo).
