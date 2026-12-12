# Solução de problemas

> **Para quem:** quem travou em algum passo. Procure pela mensagem que apareceu (Ctrl+F) ou pelo momento em que travou.

## Por onde olhar primeiro

```mermaid
flowchart TB
  erro(["algo deu errado"]) --> onde{"onde?"}
  onde -->|"no seu computador"| dev["make dev-status: o que está rodando<br/>make dev-logs: o que a API e o painel dizem"]
  onde -->|"no servidor"| prod["make logs: API, gateway e worker<br/>docker compose -f infra/docker-compose.yml --env-file .env ps"]
  dev --> tab["procure a mensagem nas tabelas abaixo"]
  prod --> tab
```

## Preparar o computador

| Sintoma | O que fazer |
|---|---|
| `make: command not found` | Ubuntu/WSL: `sudo apt install -y make`. macOS: `xcode-select --install` |
| `docker: command not found` ou `Docker não encontrado` | instale o Docker ([Primeiros passos](Primeiros-passos#1-preparar-o-computador)). No WSL, ligue a integração do Ubuntu no Docker Desktop (Settings > Resources > WSL integration) |
| `Cannot connect to the Docker daemon` | o Docker não está ligado: abra o Docker Desktop. No Linux: `sudo systemctl start docker` |
| `permission denied while trying to connect to the Docker daemon socket` | `sudo usermod -aG docker $USER`, depois saia da sessão e entre de novo |
| `falta o plugin 'docker compose' (v2)` | atualize o Docker Desktop, ou no Linux: `sudo apt install -y docker-compose-plugin` |
| `wsl --install` não funciona | ative a virtualização na BIOS e rode o PowerShell como administrador |

## Subir o ambiente (`make dev`)

| Sintoma | O que fazer |
|---|---|
| `port is already allocated` ou `address already in use` | outro programa usa a porta. Copie `.env.dev.example` para `.env.dev` e troque a porta (ex.: `DEV_PG_PORT=55432` se você já tem um Postgres) |
| `a preparação falhou (veja acima)` | leia a linha `[deps]` com o erro. Sem internet na primeira vez, as dependências não baixam. Depois de resolver: `make dev-reinstalar` |
| `a API não respondeu em 3 minutos` | os logs acima mostram o motivo. Erro de código seu? Corrija e salve: a API recarrega sozinha |
| a primeira vez está demorando muito | normal: são imagens e dependências para baixar. Com um zip do `node_modules`, extraia na pasta do projeto antes |
| `Ctrl+C` não desligou nada | é assim mesmo: ele só para de mostrar os logs. Desligar: `make dev-parar` |
| quero começar do zero (banco limpo) | `make dev-zerar` e depois `make dev`. Apaga os dados do ambiente de desenvolvimento |

## Usando o ambiente

| Sintoma | O que fazer |
|---|---|
| salvei um arquivo e nada recarregou | o projeto está em `/mnt/c/...`? Mova para `~/` (bem mais rápido) ou ponha `DEV_POLLING=true` no `.env.dev` |
| o editor não acha os pacotes (sublinhado vermelho nos imports) | `make dev-modules-fora` copia o `node_modules` do container para o projeto |
| login `admin@sempraberto.local` não entra | a senha é `admin12345`. Se você trocou e esqueceu: `make dev-zerar` |
| o e-mail de confirmação não chegou | no desenvolvimento nada sai de verdade: todo e-mail cai no Mailpit, em http://localhost:8025 (o botão da tela de confirmação abre ele, e o link de confirmação também aparece no `make dev-logs`) |
| a tela de confirmação manda abrir o Gmail no desenvolvimento | o `.env.dev` tem um SMTP de verdade (aí o e-mail sai mesmo), ou a API está sem `DEV_MAILBOX_URL`. Com o `make dev` padrão aparece o botão do Mailpit |
| o cadastro recusa o e-mail | só endereços do Gmail são aceitos, e o nome antes do @ precisa ter de 6 a 30 letras, números ou pontos, sem hífen (`fulano.teste@gmail.com` serve) |
| o QR Code não aparece ou o número não conecta | veja `make dev-logs`. Para testar o robô sem celular: `make dev-simular` |
| arquivos do projeto ficaram com dono `root` | não deveria acontecer com o `make dev`; para corrigir: `sudo chown -R $USER .` na pasta do projeto |
| uso fish e um comando `NOME=valor comando` falhou | o fish aceita isso a partir da versão 3.1. Em versões antigas, ponha `env` na frente: `env NOME=valor comando` |

## Produção

| Sintoma | O que fazer |
|---|---|
| `faltam informações. Rode de novo passando:` | o instalador lista o que falta: rode de novo com essas variáveis. Ver [Instalação](Instalacao) |
| `DOMAIN inválido` | passe só o nome, sem `https://` e sem barra: `DOMAIN=app.seudominio.com.br` |
| o site não abre com HTTPS (certificado inválido) | o DNS do domínio precisa apontar para o IP do servidor e as portas 80 e 443 precisam estar abertas. Logs: `docker compose -f infra/docker-compose.yml --env-file .env logs traefik` |
| ninguém recebe os e-mails | `make logs` e procure `SMTP ok` ou `SMTP não conectou`. No Gmail, a senha de app exige a verificação em duas etapas. Ver [Serviços externos](Servicos-externos#e-mail) |
| Google: `redirect_uri_mismatch` | o URI de redirecionamento no Google Cloud tem que ser exatamente o que aparece em **Admin do SaaS > Google Agenda** |
| Google: "o app não foi verificado" | normal antes da verificação do Google: adicione os e-mails de teste no Google Cloud ou peça a verificação |
| Efí: falha no **Testar agora** | o próprio teste diz o que falta (escopo, certificado, chave Pix). Os avisos de Pix só funcionam com HTTPS público |
| a API não sobe e o log fala de segredo de exemplo, SMTP ou pagamento simulado | rode `sh infra/instalar.sh` de novo: ele completa o `.env` sem trocar os segredos que já existem |
| perdi a `ENCRYPTION_KEY` | sessões do WhatsApp, tokens do Google, dados de quem paga e credenciais da Efí não voltam: reconecte os números (QR), o Google e cadastre a Efí de novo. Guarde a chave nova num gerenciador de senhas |
| preciso restaurar um backup | [Backup e restauração](Backup-e-restauracao#restaurar) |

Não achou? Abra uma issue no GitHub com a mensagem de erro completa e o comando que você rodou.

---

**Trilha 1. Comece aqui** · Anterior: [Primeiros passos](Primeiros-passos) · Próximo: [Ambiente de desenvolvimento (trilha 2)](Ambiente-de-desenvolvimento)
