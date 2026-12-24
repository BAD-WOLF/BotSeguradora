# Sempraberto — seu WhatsApp atendendo sozinho, a qualquer hora

[![Testes](https://github.com/BAD-WOLF/BotSeguradora/actions/workflows/ci.yml/badge.svg)](https://github.com/BAD-WOLF/BotSeguradora/actions/workflows/ci.yml)

**Um produto [VieiraTechnology](https://vieiratechnology.github.io/)** · WhatsApp [(71) 98405-6597](https://wa.me/5571984056597) · © 2026 VieiraTechnology, todos os direitos reservados.

Plataforma multiempresa (multi-tenant) que conecta números de WhatsApp via **Baileys** (`baileys` 7.2, WhiskeySockets),
responde clientes com um **motor de fluxos polimórfico** (YAML/JSON) e agenda horários com sincronização no **Google Agenda**.
O mesmo sistema atende barbearia, salão, restaurante, clínica, seguradora, delivery etc.: muda só o fluxo.

> O nome, a frase e as cores ficam em `apps/web/src/brand.ts`, `apps/web/public/favicon.svg` e `--color-brand-*`/`--color-accent-*`
> em `apps/web/src/index.css`: troque ali para revender com outra marca.
> **Antes de lançar**, confirme no INPI (classes 9 e 42) e no registro.br/domínio que o nome "Sempraberto" está livre para você.

Vendável em duas frentes:

- **Site público**: página de apresentação (`/`) e guia **Como usar** (`/como-usar`) com vídeo tutorial e prints reais, passo a passo.
  No primeiro acesso, todo usuário é levado ao guia e só segue ao concluir; depois ele fica no menu.
- **Painel (front)**: feito para quem não entende de tecnologia. Login por empresa, QR Code, **construtor visual de menus**
  (recursivo, com prévia do WhatsApp e teste ao vivo), modelos prontos por ramo, "Primeiros passos" guiado,
  agenda, conversas e **modo claro/escuro**. YAML/JSON fica escondido em "modo avançado".
- **API (back)**: REST documentada (Swagger em `/api/docs`), chaves de API e webhooks assinados, para integradores e revenda.

## O que já vem pronto

| Área | Recursos |
|---|---|
| WhatsApp | Vários números por empresa, QR Code em tempo real ou **código de pareamento**, reconexão automática, sessão criptografada no Postgres, simulação de "digitando…", ignora grupos/status/canais |
| Imagens | Foto em cada opção do menu, capa do menu, foto nas mensagens, fotos de serviços e profissionais; o atendente também envia fotos. Upload com ajuste automático para o WhatsApp, armazenamento local ou S3/R2 |
| Construtor visual | Menus dentro de menus, cartões "o que acontece" (agendar, submenu, mensagem, perguntas, atendente...), vocabulário adaptado ao ramo (barbeiro, mesa, consulta), prévia e teste sem salvar, avisos em linguagem simples |
| Fluxos (API) | Formatos `menu-tree`, YAML/JSON de nós e legado; nós `message, menu, question, list, action, condition, handoff, end, goto`; validações (CPF, CNPJ, e-mail, data…); palavras-chave globais (menu, voltar, sair, atendente, parar); importa o formato em árvore do BotSeguradora; **simulador** no painel |
| Agenda | Visão do mês inteiro, duração do serviço fixa, de tanto a tanto ou nenhuma, **bolinha vermelha** com os agendamentos novos (e com as conversas com mensagem nova), marcação do agendamento dentro da conversa, **perguntas antes de confirmar** (observação e até 5 perguntas suas, gravadas no agendamento), serviços, profissionais/mesas/salas, expediente por dia, folgas/feriados, "qualquer profissional", buffer, antecedência mínima, **nunca encavala dois clientes com a mesma pessoa** (na duração de tanto a tanto reserva o tempo maior; intervalo entre atendimentos dos dois lados; trava no banco), lembretes com confirmação (1/2) |
| Google Agenda | OAuth por empresa (cliente OAuth padrão no Admin do SaaS ou **Google próprio de cada empresa**, com passo a passo na tela e configuração feita pela VieiraTechnology para planos pagos), cria/atualiza/cancela eventos, eventos externos bloqueiam horários |
| Atendimento | Caixa de entrada em tempo real, assumir/devolver conversa ao bot, alerta de "pediu atendente" |
| Contas | Cadastro só com @gmail.com (barra e-mails temporários; "+" e pontos do Gmail não geram contas repetidas), confirmação de e-mail obrigatória, "esqueci minha senha" — por SMTP real (seu Gmail com senha de app ou Brevo/SES/Resend/SendGrid) |
| SaaS | Cadastro self-service com teste grátis (o cliente escolhe o tipo do negócio; **um teste grátis por número**, confirmado por código pelo WhatsApp da conta de administração ou, se ligado, por SMS, sem custo por mensagem), **quatro planos** (Essencial R$ 49,90, Profissional R$ 62,90, Equipe R$ 79,90 e Rede R$ 99,90, cada um cerca de um quarto acima do anterior) e limites, papéis (dono/admin/atendente), painel de super admin completo (busca, detalhes de cada empresa, teste grátis, cortesia, equipe, faturas, histórico e **Entrar na conta** do cliente, com faixa de aviso e auditoria), cobrança pela Efí Bank (Pix e boleto, credenciais e certificado por ambiente, renovação, atraso e suspensão automáticos; cobrança com a resposta perdida é recuperada, sem duplicar nem perder pagamento), **vitrine do plano de cima** (vídeo de cada plano funcionando, com capítulos), auditoria |
| Integrações | API key, webhooks HMAC com retentativas, ação `http.request` nos fluxos (com proteção SSRF) |
| LGPD | Exportar e eliminar dados do contato, opt-out ("parar"), segredos criptografados (AES-256-GCM) |
| DevOps | Instalação em um comando (`infra/instalar.sh`, segredos gerados sozinhos), Docker multi-stage, Compose com Traefik + HTTPS automático, backups diários criptografados e enviados para fora sozinhos, Prometheus + Grafana, desenvolvimento 100% em Docker (`make dev`), CI/CD no GitHub Actions, Dependabot |


### Na Upsun, sem servidor próprio

O repositório já traz a configuração (`.upsun/config.yaml`, `.environment` e `infra/upsun/iniciar.sh`): conecte-o a um
projeto da [Upsun](https://upsun.com) e crie, em **Settings > Variables**, as variáveis `env:SMTP_USER`,
`env:SMTP_PASS` (senha de app do Gmail), `env:SUPERADMIN_EMAIL` e `env:SUPERADMIN_PASSWORD` (12 caracteres ou mais). O
endereço e os segredos saem sozinhos. O teste grátis dura 15 dias; sem forma de pagamento, o projeto é apagado 5 dias
depois. Fora do ambiente de produção, o robô e as filas ficam desligados: a cópia usaria o mesmo WhatsApp.

## Arquitetura em uma imagem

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

Detalhes na wiki: [Arquitetura](https://github.com/BAD-WOLF/BotSeguradora/wiki/Arquitetura).

## Rodando localmente

Só precisa de Docker (Compose v2) e `make`: Node, Postgres e Redis rodam em containers.

```bash
git clone --recurse-submodules https://github.com/BAD-WOLF/BotSeguradora.git && cd BotSeguradora
make dev
```

Painel em http://localhost:5173 (`admin@sempraberto.local` / `admin12345`), API em http://localhost:3000 e todos os
e-mails enviados no Mailpit, em http://localhost:8025. Salvar um arquivo recarrega a API e o painel. O `node_modules`
fica num volume: se o seu repositório já tiver um que sirva, ele é aproveitado; senão, é instalado dentro do container.
`make dev-ajuda` lista os outros comandos. Passo a passo do zero (Windows, Linux e macOS) na wiki: [Primeiros passos](https://github.com/BAD-WOLF/BotSeguradora/wiki/Primeiros-passos). Os comandos funcionam em bash, zsh e fish.

Abra **Meu WhatsApp > Conectar**, leia o QR Code e mande "oi" de outro celular, ou simule com `make dev-simular`.

### Prints do guia "Como usar"

As imagens em `apps/web/public/como-usar/` são geradas do painel de verdade. Depois de mudar telas, com o `make dev` no
ar: `make prints` (passo a passo em [Testes](https://github.com/BAD-WOLF/BotSeguradora/wiki/Testes#prints-do-guia-como-usar)).
O vídeo tutorial da mesma página (`tutorial.mp4`) e o vídeo de cada plano (`apps/web/public/videos/planos/`, mostrado
na vitrine do plano de cima, com capítulos) também: `make video`, que precisa do `ffmpeg`
(ver [Testes](https://github.com/BAD-WOLF/BotSeguradora/wiki/Testes#vídeos-de-cada-plano-vitrine)).

### Testes

| Comando | O que cobre |
|---|---|
| `npm test` ou `make dev-test` | Unitários: motor de fluxos (menus, validações, voltar, handoff, opt-out, formato legado) e cálculo de horários |
| `make dev-simular` | Mensagem recebida de ponta a ponta com WhatsApp simulado, até o agendamento no banco |
| `cd apps/web && npx playwright test` | Painel de ponta a ponta (computador e celular): página pública, guia, primeiro acesso obrigatório, login, modo escuro, construtor visual com submenu e fotos, teste de conversa, salvar |
| `apps/api/scripts/smoke.sh` | Fumaça da API rodando: login, rota protegida, disponibilidade, agendamento, bloqueio de horário duplicado, simulador, validação, Swagger |

O workflow **Testes** (`.github/workflows/ci.yml`) roda tudo isso em cada push/PR: typecheck + unitários + build,
integração com Postgres e Redis reais (migrações do zero, seed, fluxo de ponta a ponta, API compilada em modo produção
e teste de fumaça, testes do painel com Playwright), o próprio `make dev` do zero, build das imagens Docker e auditoria
de dependências.

## Produção

```bash
DOMAIN=app.seudominio.com.br SUPERADMIN_EMAIL=voce@gmail.com \
SMTP_USER=voce@gmail.com SMTP_PASS='senha de app' sh infra/instalar.sh
```

Gera os segredos, sobe tudo com HTTPS e cria o super admin, sem editar arquivo nenhum. Atualizar: `make atualizar`.

Roteiro completo, do servidor vazio ao lançamento: [Produção](https://github.com/BAD-WOLF/BotSeguradora/wiki/Deploy).

## Documentação

Fica na **[wiki](https://github.com/BAD-WOLF/BotSeguradora/wiki)**, que também é a pasta `docs/` deste repositório (submódulo). Dá para editar pelo site da wiki
ou pelo repositório: os scripts de git instalados no primeiro `make dev` juntam as duas edições a cada pull, commit e push
(ver [Contribuindo](https://github.com/BAD-WOLF/BotSeguradora/wiki/Contribuindo)).

Organizada em trilhas, para quem chega sem saber nada do projeto:

| Trilha | Páginas |
|---|---|
| Comece aqui | [Glossário](https://github.com/BAD-WOLF/BotSeguradora/wiki/Glossario) · [Primeiros passos](https://github.com/BAD-WOLF/BotSeguradora/wiki/Primeiros-passos) (do computador vazio ao painel aberto) · [Solução de problemas](https://github.com/BAD-WOLF/BotSeguradora/wiki/Solucao-de-problemas) |
| Desenvolver | [Ambiente de desenvolvimento](https://github.com/BAD-WOLF/BotSeguradora/wiki/Ambiente-de-desenvolvimento) · [Testes](https://github.com/BAD-WOLF/BotSeguradora/wiki/Testes) · [Contribuindo](https://github.com/BAD-WOLF/BotSeguradora/wiki/Contribuindo) · [Documentação](https://github.com/BAD-WOLF/BotSeguradora/wiki/Documentacao) |
| Como funciona | [Arquitetura](https://github.com/BAD-WOLF/BotSeguradora/wiki/Arquitetura) · [Agenda](https://github.com/BAD-WOLF/BotSeguradora/wiki/Agenda) · [Fluxos](https://github.com/BAD-WOLF/BotSeguradora/wiki/Fluxos) · [Segurança](https://github.com/BAD-WOLF/BotSeguradora/wiki/Seguranca) |
| Integrar | [API](https://github.com/BAD-WOLF/BotSeguradora/wiki/API) · [Tempo real e webhooks](https://github.com/BAD-WOLF/BotSeguradora/wiki/Tempo-real-e-webhooks) |
| Produção | [Roteiro](https://github.com/BAD-WOLF/BotSeguradora/wiki/Deploy) · [Instalação](https://github.com/BAD-WOLF/BotSeguradora/wiki/Instalacao) · [Serviços externos](https://github.com/BAD-WOLF/BotSeguradora/wiki/Servicos-externos) · [Backup e restauração](https://github.com/BAD-WOLF/BotSeguradora/wiki/Backup-e-restauracao) · [Atualização e CI/CD](https://github.com/BAD-WOLF/BotSeguradora/wiki/Atualizacao-e-CI-CD) · [Escala e monitoramento](https://github.com/BAD-WOLF/BotSeguradora/wiki/Escala-e-monitoramento) |
| Negócio | [Planos e cobrança](https://github.com/BAD-WOLF/BotSeguradora/wiki/Planos-e-cobranca) · [Comercial e LGPD](https://github.com/BAD-WOLF/BotSeguradora/wiki/Comercial-e-LGPD) |

## Estrutura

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

## Autoria e direitos autorais

O Sempraberto é um produto da **[VieiraTechnology](https://vieiratechnology.github.io/)** (WhatsApp
[(71) 98405-6597](https://wa.me/5571984056597)). © 2026 VieiraTechnology. Todos os direitos reservados: software
proprietário, ver [`LICENSE`](LICENSE). O aviso de autoria aparece no site, no painel, nos e-mails, na documentação da
API e no vídeo, e vai em tudo o que for criado no projeto (ver [`CLAUDE.md`](CLAUDE.md)).
