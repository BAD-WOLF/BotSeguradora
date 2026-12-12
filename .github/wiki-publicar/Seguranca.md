# Segurança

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
- Chave de API: guardada só como hash, exibida uma vez, e deixa de valer se a empresa descer para um plano sem API.

## Acesso à rede a partir do servidor (SSRF)

Webhooks, a ação "consultar sistema" dos fluxos e imagens por link passam por `safeFetch`
(`apps/api/src/lib/ssrf.ts`):

- só HTTPS público: redes internas, loopback, metadados de nuvem (169.254.169.254), CGNAT, multicast e IPv4 dentro de
  IPv6 são bloqueados;
- o IP é conferido **na conexão**, então trocar o DNS depois da checagem não engana;
- redirecionamentos não são seguidos, e as respostas têm limite de tempo e tamanho;
- imagem por link só segue para o WhatsApp se for imagem de verdade.

## Dados guardados

- Criptografados com AES-256-GCM (`ENCRYPTION_KEY`): a sessão do WhatsApp, o token do Google, os dados do pagador
  (CPF/CNPJ) e as credenciais e o certificado da Efí.
- O painel não recebe os dados de cobrança da empresa (`/tenant`, `/auth/me`).
- Os logs ocultam senhas, tokens, cookies e segredos.
- O botão "Simular pagamento" e a caixa de saída de e-mails de teste **não sobem em produção** (a API se recusa a iniciar).
- Em produção, o super admin só é criado com e-mail e senha próprios (12+ caracteres).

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
