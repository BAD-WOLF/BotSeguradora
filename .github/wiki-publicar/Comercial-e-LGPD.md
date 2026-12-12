# Comercial e LGPD

> **Para quem:** quem vende, revende ou responde pelo negócio.  
> **Antes, leia:** [Planos e cobrança](Planos-e-cobranca)

> Não é aconselhamento jurídico. Valide com um advogado os termos de uso, o contrato e a política de privacidade.

## WhatsApp não oficial (Baileys)

- Baileys conecta como um "WhatsApp Web". **Não é a API oficial da Meta** e os Termos do WhatsApp proíbem automação
  não autorizada. Números podem ser **banidos**, principalmente com disparos em massa, mensagens para quem não iniciou
  contato ou números recém-criados.
- Deixe isso explícito no contrato e na tela de conexão (o painel já mostra um aviso). Venda como "atendimento
  receptivo": o bot responde quem chama, e só envia lembretes de agendamentos feitos pelo próprio cliente.
- O código foi desenhado para permitir um segundo canal: o motor de fluxos não conhece o Baileys. Um adaptador para a
  **WhatsApp Cloud API oficial** (cobrada por conversa pela Meta) pode virar um plano "Oficial/Enterprise" para
  clientes que não aceitam o risco.

```mermaid
flowchart LR
  motor["motor de fluxos<br/>(não conhece o canal)"] --> canal{"canal da conexão"}
  canal -->|"hoje"| baileys["Baileys<br/>WhatsApp Web, sem custo por conversa,<br/>risco de banimento"]
  canal -.->|"adaptador futuro"| cloud["WhatsApp Cloud API oficial<br/>cobrada por conversa pela Meta"]
```

## LGPD

- Você é **operador** dos dados que seus clientes (controladores) tratam. Tenha um Contrato/Anexo de Tratamento de Dados
  (DPA), política de privacidade e canal do encarregado (DPO).

```mermaid
flowchart LR
  titular(["cliente final<br/>(titular dos dados)"]) -->|"conversa e agenda"| empresa["empresa que assina<br/>(controladora)"]
  empresa -->|"DPA"| voce["você, dono do Sempraberto<br/>(operador)"]
  voce --> sub["suboperadores: VPS, Efí,<br/>Google, armazenamento dos backups"]
  titular -. "exportar, apagar, parar" .-> empresa
```
- Já implementado: exportação e eliminação por contato, opt-out ("parar"), criptografia de segredos e dos dados do
  pagador, auditoria, controle de acesso por papel, logs sem senhas e tokens, backup criptografado para fora do
  servidor. Detalhes em [Segurança](Seguranca).
- Recomendado: retenção configurável de mensagens (ex.: apagar após 180 dias), registro de consentimento, região dos
  servidores no Brasil se o cliente exigir.

## Google

Apps OAuth com escopos de Agenda precisam passar pela **verificação do Google** para uso público, e a política de dados
de usuário do Google exige política de privacidade publicada e uso limitado dos dados.

Planos, preços e a cobrança pela Efí estão em [Planos e cobrança](Planos-e-cobranca).

## Revenda / white-label

- Troque o nome "Sempraberto" (`apps/web/src/brand.ts` e `apps/api/src/lib/brand.ts`), o favicon e as cores
  (`apps/web/src/index.css`, `--color-brand-*` e `--color-accent-*`).
- Antes de lançar, confirme no INPI (classes 9 e 42) e no registro.br que o nome está livre para você, e ajuste
  `site` e `supportEmail` em `apps/web/src/brand.ts`.
- A API é documentada no Swagger e tem chaves e webhooks por empresa: dá para vender o "back" para integradores e
  agências que fazem o próprio front.
- Licença: o arquivo `LICENSE` está como proprietário. As dependências usadas (Baileys MIT, Fastify MIT, React MIT, etc.)
  permitem uso comercial; mantenha os avisos de licença delas.

## Checklist de lançamento

- [ ] Domínio, instalação pelo `infra/instalar.sh` (HTTPS e segredos automáticos) e `ENCRYPTION_KEY` e `BACKUP_PASSPHRASE` guardadas fora do servidor (ver [Deploy](Deploy) e [Segurança](Seguranca))
- [ ] Backup criptografado fora do servidor, restauração testada em outra máquina
- [ ] App Google verificado (ou modo de teste com usuários cadastrados)
- [ ] Termos de uso, política de privacidade, DPA
- [ ] Efí em produção: aplicação com os escopos, certificado `.p12` enviado, chave Pix, **Testar agora** sem falhas
- [ ] Números de teste para homologar cada atualização do Baileys
- [ ] Monitoramento com alertas (número desconectado, erros 5xx)

---

**Trilha 6. Negócio** · Anterior: [Planos e cobrança](Planos-e-cobranca) · Próximo: [Início](Home)
