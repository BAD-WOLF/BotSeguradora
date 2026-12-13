# quem nunca rodou o projeto. Do computador vazio até o painel aberto e o robô respondendo, em uns 15 minutos.

> **Para quem:** [Glossário](Glossario), se algum termo for novo

## O caminho

```mermaid
flowchart LR
  p1["1. Preparar o computador<br/>Docker, make e git"] --> p2["2. Baixar o projeto"] --> p3["3. make dev"] --> p4["4. Abrir o painel"] --> p5["5. Ver o robô funcionando"]
```

Os comandos desta wiki funcionam no **bash, zsh e fish**. Copie e cole um bloco de cada vez no terminal.

## 1. Preparar o computador

Você só precisa de três programas: **Docker** (roda tudo: banco, API, painel), **make** (atalho dos comandos) e **git**
(baixa o código). Node, banco de dados e o resto vêm dentro do Docker.

### Windows

O projeto roda no Linux de dentro do Windows (WSL).

1. Abra o **PowerShell como administrador** e rode `wsl --install`. Reinicie o computador quando pedir.
2. Abra o app **Ubuntu** no menu Iniciar e crie seu usuário e senha do Linux.
3. Instale o [Docker Desktop](https://www.docker.com/products/docker-desktop/). Em **Settings > Resources > WSL
   integration**, ligue o **Ubuntu** e clique em **Apply & restart**.
4. No terminal do Ubuntu:

```bash
sudo apt update
sudo apt install -y make git
```

Daqui em diante, **todos os comandos são no terminal do Ubuntu**, não no PowerShell.

### Linux (Ubuntu, Debian e derivados)

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
sudo apt install -y make git
```

Saia da sessão e entre de novo (ou reinicie), para o seu usuário poder usar o Docker sem `sudo`.

### macOS

1. Instale o [Docker Desktop](https://www.docker.com/products/docker-desktop/) e abra ele uma vez.
2. No Terminal: `xcode-select --install` (traz o `make` e o `git`).

### Confira

```bash
docker compose version
make --version
git --version
```

Os três precisam responder com uma versão. Se algum der erro, veja [Solução de problemas](Solucao-de-problemas#preparar-o-computador).

## 2. Baixar o projeto

```bash
cd ~
git clone --recurse-submodules https://github.com/BAD-WOLF/BotSeguradora.git
cd BotSeguradora
```

No Windows, deixe o projeto assim, dentro do Linux (`~/BotSeguradora`). Em `/mnt/c/...` (o disco do Windows) tudo
fica muito mais lento.

## 3. Subir tudo

```bash
make dev
```

Na primeira vez leva alguns minutos: o Docker baixa as imagens e as dependências. Você vai ver o progresso e, no fim:

```
[dev] pronto

  Painel     http://localhost:5173    login admin@sempraberto.local / admin12345
  API        http://localhost:3000    documentação em /api/docs
  E-mails    http://localhost:8025    Mailpit: todo e-mail do sistema cai aqui (nada sai de verdade)
```

Depois disso o terminal mostra os logs. `Ctrl+C` só para de mostrar: tudo continua rodando. Para desligar:
`make dev-parar`. Para ligar de novo outro dia: `make dev` (das próximas vezes leva segundos).

> Recebeu um zip com o `node_modules`? Extraia dentro da pasta do projeto antes do `make dev` (`unzip -q caminho/do/arquivo.zip`):
> ele é aproveitado e nada é baixado. Ver [Ambiente de desenvolvimento](Ambiente-de-desenvolvimento#node_modules-de-fora-ou-de-dentro).

## 4. Abrir o painel

1. Abra http://localhost:5173 no navegador.
2. Entre com `admin@sempraberto.local` e a senha `admin12345`. Essa conta é de exemplo e só existe no seu computador.
3. Na primeira entrada aparece o **assistente** (3 telas: endereço e horário, serviços, quem atende). Na conta de exemplo
   tudo já está cadastrado: toque em **Configurar depois**.
4. A empresa de exemplo é uma barbearia, com serviços, profissionais e um robô prontos. Passeie por **Robô de atendimento**,
   **Agenda** (o mês inteiro) e **Conversas**. A conversa de exemplo terminou em agendamento: a bolinha vermelha em
   **Agenda** e em **Conversas** mostra o que ainda não foi visto, e apaga quando você abre.
5. Prefere ver tudo antes? Em **Como usar** há um vídeo de 2 minutos, do cadastro ao QR Code.

Quer ver o primeiro acesso de um cliente de verdade? Crie uma conta nova em http://localhost:5173/register (escolha o
tipo do negócio: nada vem escolhido). Depois de confirmar o e-mail e o código do WhatsApp (os dois chegam no Mailpit,
porque no seu computador nada sai de verdade), o assistente sugere serviços, preços e horários do ramo escolhido e termina com o robô
marcando um horário de teste.

```mermaid
flowchart LR
  cad["cadastro"] --> conf["confirma o e-mail"] --> zap["confirma o WhatsApp<br/>(código)"] --> a1["1. endereço e horário"] --> a2["2. serviços sugeridos<br/>(editáveis)"] --> a3["3. quem atende<br/>(já com o nome da pessoa)"] --> teste["teste do robô<br/>marcando horário"] --> wa["conectar o WhatsApp"]
```

## 5. Ver o robô funcionando

Sem celular (recomendado para começar):

```bash
make dev-simular
```

Simula um cliente mandando mensagens até marcar um horário. Veja o agendamento aparecer em **Agenda** e a conversa em
**Conversas**.

Com um WhatsApp de verdade: no painel, **Meu WhatsApp > Conectar**, leia o QR Code com o celular (como no WhatsApp Web) e
mande "oi" de **outro** celular para esse número. Use um número de teste: o WhatsApp pode banir números que usam
automação ([por quê](Comercial-e-LGPD)).

### E os e-mails? (Mailpit)

No seu computador, **nenhum e-mail sai de verdade**: todos caem no **Mailpit**, uma caixa de e-mails de teste que
abre no navegador em http://localhost:8025. Para ver funcionando:

1. Crie uma conta nova em http://localhost:5173/register (a senha é digitada duas vezes, para confirmar). O cadastro
   só aceita endereços do Gmail, mas pode ser um
   inventado (ex.: `fulano.teste@gmail.com`): a mensagem não vai para o Gmail.
2. Na tela **Confirme o seu e-mail**, toque em **Abrir a caixa de e-mails de teste (Mailpit)**.
3. Abra o e-mail "Confirme seu e-mail no Sempraberto" e toque em **Confirmar meu e-mail**.

```mermaid
flowchart LR
  cad["cadastro em :5173/register"] --> api["API envia o e-mail"]
  api -->|"SMTP"| mp["Mailpit :8025"]
  api -->|"log: onde ver + links do e-mail"| term["terminal do make dev"]
  tela["tela Confirme o seu e-mail"] -->|"botão Abrir a caixa de e-mails de teste"| mp
  mp -->|"Confirmar meu e-mail"| ok["conta confirmada"]
```

O mesmo vale para "Esqueci minha senha" e para as faturas. O terminal do `make dev` também mostra, a cada e-mail, onde
ver e os links que estão nele:

```
INFO: e-mail de teste entregue no Mailpit: abra http://localhost:8025
    to: "fulano.teste@gmail.com"
    subject: "Confirme seu e-mail no Sempraberto"
    links: [ "http://localhost:5173/verificar-email?token=..." ]
```

## Deu certo. E agora?

| Para... | Leia |
|---|---|
| entender o que está rodando e os outros comandos | [Ambiente de desenvolvimento](Ambiente-de-desenvolvimento) |
| entender como as peças conversam | [Arquitetura](Arquitetura) |
| mudar o código e mandar para o repositório | [Contribuindo](Contribuindo) |
| colocar no ar | [Produção: roteiro](Deploy) |

Deu errado em algum passo? [Solução de problemas](Solucao-de-problemas).

---

**Trilha 1. Comece aqui** · Anterior: [Glossário](Glossario) · Próximo: [Solução de problemas](Solucao-de-problemas)
