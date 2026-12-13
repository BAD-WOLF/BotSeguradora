# Glossário

> **Para quem:** quem está chegando agora. Os termos aparecem em toda a wiki, no painel e no código.

## Produto (o que o cliente vê)

| Termo | No código | O que é |
|---|---|---|
| Empresa | `tenant` | cada cliente que assina o Sempraberto. Tudo (conversas, agenda, robôs) pertence a uma empresa e nenhuma vê a outra |
| Dono, administrador, atendente | `owner`, `admin`, `agent` | papéis das pessoas da empresa no painel. Só o dono mexe em administradores |
| Conexão (número) | `instance` | um número de WhatsApp ligado pelo QR Code. Uma empresa pode ter mais de uma, conforme o plano |
| Entrar na conta | `impersonator_id` | o Admin do SaaS abre o painel de uma empresa como o dono dela, para configurar por ela. Faixa amarela na tela, tudo no histórico, até 2 horas |
| Google próprio | `google_clients` | projeto do Google Cloud da própria empresa, no lugar do padrão da plataforma |
| Confirmação do número | `phone_codes`, `tenants.trial_phone` | código de 6 números que o dono recebe no WhatsApp (ou por SMS) ao criar a conta. Libera o teste grátis, um por número |
| Duração do serviço | `duration_mode` | fixa ("30 min"), de tanto a tanto ("30 a 45 min", a agenda reserva o maior) ou nenhuma (o cliente não vê tempo) |
| Robô (fluxo) | `flow` | o atendimento automático: menus, mensagens, perguntas, agendamento. Ver [Fluxos](Fluxos) |
| Construtor visual | `menu-tree` | o editor de robôs do painel, feito de menus dentro de menus |
| Contato | `contact` | quem conversa com a empresa pelo WhatsApp |
| Conversa | `conversation` | o histórico com um contato. Fica com o robô (`bot`), com uma pessoa (`human`) ou encerrada |
| Atendimento humano | `handoff` | quando a conversa passa do robô para uma pessoa da empresa; o robô fica em silêncio |
| Serviço | `service` | o que a empresa agenda (corte, consulta, mesa para 4), com duração e preço |
| Profissional | `resource` | quem ou o que atende: profissional, mesa, sala. Cada empresa escolhe o nome |
| Expediente, folga | `availability_rules`, `time_off` | horários de trabalho e bloqueios (férias, feriados) |
| Agendamento | `appointment` | um horário marcado; pendente, confirmado, cancelado, concluído ou falta |
| Lembrete | fila `reminders` | mensagem antes do horário, com confirmação "1" ou "2" |
| Assistente | `/comecar` | as 3 telas do primeiro acesso de quem é dono: endereço e horário, serviços e quem atende, já sugeridos pelo ramo |
| Respostas | `submission` | o que o cliente respondeu num formulário do robô |
| Plano, teste grátis | `plan`, `trial` | o que a empresa contratou e os limites dele. Ver [Planos e cobrança](Planos-e-cobranca) |
| Fatura | `invoice` | cobrança por Pix ou boleto, emitida pela Efí Bank |
| Super admin, Admin do SaaS | `isSuperAdmin` | você, dono da plataforma: vê todas as empresas e configura Efí, Google e faturas |

## Técnico (o que o desenvolvedor vê)

| Termo | O que é |
|---|---|
| Baileys | biblioteca que conecta ao WhatsApp como o "WhatsApp Web". Não é a API oficial da Meta ([riscos](Comercial-e-LGPD)) |
| Motor de fluxos | `packages/flow-engine`: recebe a mensagem e o estado da conversa e devolve as respostas. Não acessa banco nem rede |
| api | processo que atende o painel e a API REST (Fastify) e o tempo real (Socket.IO) |
| gateway | processo que mantém as conexões do WhatsApp abertas e roda o robô |
| worker | processo que faz o trabalho de fundo: lembretes, Google Agenda, webhooks, e-mails, cobrança |
| Shard | "fatia" dos números: cada número pertence a um único gateway, para não abrir a mesma conexão duas vezes |
| Fila | lista de tarefas no Redis (BullMQ) que um processo entrega e outro executa, com novas tentativas |
| Webhook | aviso que o Sempraberto manda para o sistema de um integrador quando algo acontece |
| Chave de API | senha para sistemas externos usarem a API em nome de uma empresa |
| Efí Bank | banco que emite as cobranças Pix e boleto das assinaturas |
| Mailpit | caixa de e-mails falsa do ambiente de desenvolvimento: tudo que o sistema "envia" aparece lá |
| Volume | pasta guardada pelo Docker fora do container (banco, `node_modules`, fotos) |
| `make dev` | o comando que sobe o ambiente de desenvolvimento inteiro. Ver [Primeiros passos](Primeiros-passos) |
| `infra/instalar.sh` | o comando que instala o sistema num servidor. Ver [Instalação](Instalacao) |
| Submódulo `docs/` | esta wiki dentro do repositório do código. Ver [Documentação](Documentacao) |

---

**Trilha 1. Comece aqui** · Anterior: [Início](Home) · Próximo: [Primeiros passos](Primeiros-passos)
