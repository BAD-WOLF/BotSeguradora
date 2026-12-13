# Segurança

> **Para quem:** quem opera o servidor e quem precisa responder a um cliente "como vocês protegem os meus dados?".  
> **Antes, leia:** [Arquitetura](Arquitetura#multiempresa-e-sessões)

Como o sistema protege as conversas e os dados dos clientes de cada empresa, e o que quem opera o servidor precisa fazer.
Cada proteção abaixo tem teste automático no CI (`apps/api/scripts/smoke.sh`, `apps/api/src/**/*.test.ts`,
`apps/web/e2e/seguranca.spec.ts`).

## Isolamento entre empresas

- Toda consulta e alteração filtra pela empresa do usuário logado. Conversa, mensagem, contato, agendamento, fluxo,
  imagem, webhook, chave de API e fatura de outra empresa respondem 404.
- Referências cruzadas também são conferidas: um agendamento não aceita contato de outra empresa, um fluxo não aceita
  imagem de outra empresa, e uma conexão de WhatsApp só aceita fluxo da própria empresa.
- Pelo WhatsApp, o cliente só confirma ou cancela os **próprios** agendamentos, mesmo que digite o código de outro.
- O tempo real (Socket.IO) entra na sala da empresa do token, e de nenhuma outra.

## Contas e sessões

- Senhas com bcrypt. Links de e-mail (confirmação, redefinição) são de uso único, com prazo e consumo atômico.
- Access token de 15 min e refresh token rotativo em cookie `httpOnly` (o JavaScript da página não lê).
- **Papel, situação e e-mail confirmado vêm do banco a cada pedido**, não do token. Desativar ou remover alguém da
  equipe, trocar ou redefinir a senha **derruba na hora** todos os tokens e as conexões em tempo real abertas.
- Refresh token reapresentado depois de trocado (cookie copiado) encerra todas as sessões da pessoa.
- Força bruta: limite por IP e **bloqueio por conta** depois de 10 senhas erradas (15 min, ou "Esqueci minha senha").
- O IP do visitante vem só do proxy confiável (`TRUST_PROXY_HOPS`); um `X-Forwarded-For` inventado não muda nada.
- Administrador não cria, altera nem remove outro administrador: só o dono da conta.
- **"Entrar na conta"** (Admin do SaaS): abre uma sessão do dono da empresa marcada com o Admin que entrou
  (`refresh_tokens.impersonator_id` e o campo `imp` do token). Dura no máximo 2 horas, não renova além disso e cai se a
  pessoa deixar de ser Admin. Lá dentro o Admin age como o dono (sem os poderes de Admin do SaaS) e não troca a senha
  dele. Entrar, sair e **cada alteração** feita lá dentro ficam no histórico da empresa, com o nome do Admin. O painel
  mostra uma faixa amarela o tempo todo, com o botão "Voltar para o Admin".

```mermaid
flowchart LR
  adm["Admin do SaaS<br/>Empresas > Entrar na conta"] -->|"POST /admin/tenants/:id/impersonate"| ses["sessão do dono da empresa<br/>marcada com o Admin (até 2 h)"]
  ses --> faixa["painel do cliente<br/>com a faixa amarela"]
  faixa -->|"cada alteração"| hist["histórico da empresa<br/>(admin.impersonated.action)"]
  faixa -->|"Voltar para o Admin"| volta["POST /auth/impersonate/stop<br/>sessão do Admin de novo"]
```

```mermaid
flowchart LR
  ev["senha trocada ou redefinida,<br/>pessoa desativada ou removida"] --> carimbo["carimbo 'encerrar sessões'<br/>no Redis + cache apagado"]
  carimbo --> tok["tokens emitidos antes:<br/>401 session_revoked no próximo pedido"]
  carimbo --> sock["Socket.IO da pessoa<br/>(sala user:id) desconectado na hora"]
  carimbo --> ref["refresh tokens revogados"]
```
- Chave de API: guardada só como hash, exibida uma vez, e deixa de valer se a empresa descer para um plano sem API.

## Acesso à rede a partir do servidor (SSRF)

Webhooks, a ação "consultar sistema" dos fluxos e imagens por link passam por `safeFetch`
(`apps/api/src/lib/ssrf.ts`):

```mermaid
flowchart TB
  url["URL vinda de fora<br/>(webhook, http.request, imagem por link)"] --> https{"https:// ?"}
  https -->|não| bloq["recusado"]
  https -->|sim| dns["resolve o DNS"]
  dns --> ip{"algum IP interno?<br/>loopback, rede privada, 169.254.169.254,<br/>CGNAT, multicast, IPv4 dentro de IPv6"}
  ip -->|sim| bloq
  ip -->|não| con["conecta no IP já conferido<br/>(trocar o DNS depois não engana)"]
  con --> resp{"redirecionamento?"}
  resp -->|sim| bloq2["não segue"]
  resp -->|não| lim["lê com limite de tempo e tamanho"]
  lim --> img{"era para ser imagem?"}
  img -->|"sim, mas não é"| bloq3["não vai para o WhatsApp"]
  img -->|"ok"| usa["usa a resposta"]
```

## Dados guardados

- Criptografados com AES-256-GCM (`ENCRYPTION_KEY`): a sessão do WhatsApp, os tokens do Google de cada empresa, o
  cliente OAuth do Google salvo no Admin, os dados do pagador (CPF/CNPJ) e as credenciais e o certificado da Efí.
  Chaves secretas salvas no Admin nunca voltam para a tela.
- O painel não recebe os dados de cobrança da empresa (`/tenant`, `/auth/me`).
- Os logs ocultam senhas, tokens, cookies e segredos.
- O botão "Simular pagamento" e a caixa de saída de e-mails de teste **não sobem em produção** (a API se recusa a iniciar).
- O super admin é criado pela própria API na primeira subida, e em produção só com e-mail e senha próprios
  (12+ caracteres; o instalador gera a senha).

```mermaid
flowchart LR
  key["ENCRYPTION_KEY"] --> wa["sessões do WhatsApp"]
  key --> goo["tokens e cliente OAuth do Google"]
  key --> pag["dados de quem paga"]
  key --> efi["credenciais e certificado da Efí"]
  frase["BACKUP_PASSPHRASE"] --> bkp["backups criptografados"]
  cofre(["gerenciador de senhas,<br/>fora do servidor"]) -. "cópia das duas" .- key & frase
```

## Painel (navegador)

- CSP estrita: só roda script do próprio site, e o painel não pode ser embutido em outro site (clickjacking).
  Também vão HSTS, `nosniff`, `Referrer-Policy` e `Permissions-Policy`. Os testes do painel rodam com a mesma CSP.
- Mensagens de clientes são exibidas como texto (o React escapa), nunca como HTML.

## Para quem opera o servidor

Passo a passo do servidor em [Deploy](Deploy).

1. Segredos: o `infra/instalar.sh` gera todos (`JWT_SECRET`, `ENCRYPTION_KEY`, senhas do Postgres, do Redis e do
   Grafana, `BACKUP_PASSPHRASE` e a senha do super admin), grava no `.env` com permissão 600 e nunca os troca depois.
   Ninguém precisa ver nem digitar nenhum deles. A API se recusa a subir em produção com segredo de exemplo.
2. Copie `ENCRYPTION_KEY` e `BACKUP_PASSPHRASE` do `.env` para um gerenciador de senhas depois de instalar. Num servidor
   novo, sem elas, as sessões do WhatsApp, os tokens do Google e os backups criptografados não voltam.
3. Backups: o dump tem as conversas em texto puro e nunca sai do servidor. O serviço `backup-cripto` criptografa cada
   backup sozinho e só a cópia criptografada é enviada para fora (`BACKUP_RCLONE_REMOTE`).
4. Servidor: só as portas 80/443 (e SSH com chave, sem senha) abertas no firewall; atualizações automáticas do
   sistema (`unattended-upgrades`).
5. Ative 2FA na conta do GitHub, do registro do domínio, da Efí e do provedor da VPS.
6. Dependências: o CI audita a cada PR e o Dependabot abre as atualizações. Aplique as de segurança logo.

---

**Trilha 3. Como funciona** · Anterior: [Fluxos](Fluxos) · Próximo: [API (trilha 4)](API)
