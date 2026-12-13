# Sempraberto

Seu WhatsApp atendendo sozinho, a qualquer hora.

O Sempraberto é uma plataforma (SaaS) que várias empresas usam ao mesmo tempo. Cada empresa conecta o próprio
WhatsApp e monta, sem saber programar, um atendimento automático com menus: o robô responde dúvidas, mostra serviços e
preços com fotos, faz perguntas e marca horários na agenda, com sincronização no Google Agenda. Serve para barbearia,
salão, restaurante, clínica, oficina, seguradora e qualquer negócio que atende pelo WhatsApp: muda só o fluxo.

Há duas frentes de venda: o **painel**, para quem não entende de tecnologia, e a **API**, para integradores e revenda.

## Por onde começar

| Você quer... | Comece por | Depois |
|---|---|---|
| entender os termos usados aqui | [Glossário](Glossario) | qualquer trilha abaixo |
| rodar o projeto no seu computador | [Primeiros passos](Primeiros-passos) | [Ambiente de desenvolvimento](Ambiente-de-desenvolvimento) |
| mexer no código | [Primeiros passos](Primeiros-passos) | [Arquitetura](Arquitetura), [Contribuindo](Contribuindo) |
| colocar no ar para clientes | [Produção: roteiro](Deploy) | [Instalação](Instalacao) |
| integrar outro sistema | [API](API) | [Tempo real e webhooks](Tempo-real-e-webhooks), [Fluxos](Fluxos) |
| vender ou revender | [Planos e cobrança](Planos-e-cobranca) | [Comercial e LGPD](Comercial-e-LGPD) |
| resolver um erro | [Solução de problemas](Solucao-de-problemas) | |

## Trilhas

As páginas estão separadas em trilhas. Dentro de cada uma, leia na ordem: no fim de toda página há o link para a
próxima.

| Trilha | Páginas, na ordem |
|---|---|
| **1. Comece aqui** | [Glossário](Glossario) · [Primeiros passos](Primeiros-passos) · [Solução de problemas](Solucao-de-problemas) |
| **2. Desenvolver** | [Ambiente de desenvolvimento](Ambiente-de-desenvolvimento) · [Testes](Testes) · [Contribuindo](Contribuindo) · [Documentação](Documentacao) |
| **3. Como funciona** | [Arquitetura](Arquitetura) · [Agenda](Agenda) · [Fluxos](Fluxos) · [Segurança](Seguranca) |
| **4. Integrar** | [API](API) · [Tempo real e webhooks](Tempo-real-e-webhooks) |
| **5. Produção** | [Roteiro](Deploy) · [Instalação](Instalacao) · [Serviços externos](Servicos-externos) · [Backup e restauração](Backup-e-restauracao) · [Atualização e CI/CD](Atualizacao-e-CI-CD) · [Escala e monitoramento](Escala-e-monitoramento) |
| **6. Negócio** | [Planos e cobrança](Planos-e-cobranca) · [Comercial e LGPD](Comercial-e-LGPD) |

## O sistema em uma imagem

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

Cada peça é explicada em [Arquitetura](Arquitetura). Os nomes (gateway, worker, shard...) estão no [Glossário](Glossario).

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

> Esta wiki também é a pasta `docs/` do repositório (submódulo): dá para editar pelo site ou pelo repositório. Ver
> [Documentação](Documentacao).

## Autoria

O Sempraberto é um produto da **[VieiraTechnology](https://vieiratechnology.github.io/)** (WhatsApp
[(71) 98405-6597](https://wa.me/5571984056597)). Código, documentação, vídeos e imagens: © 2026 VieiraTechnology, todos
os direitos reservados (ver `LICENSE`). O aviso de autoria aparece no site, no painel, nos e-mails e no vídeo, e vai em
tudo o que for criado no projeto (regra registrada no `CLAUDE.md`).
