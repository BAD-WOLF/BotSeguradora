# Antes de vender: pontos comerciais e jurídicos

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

## LGPD

- Você é **operador** dos dados que seus clientes (controladores) tratam. Tenha um Contrato/Anexo de Tratamento de Dados
  (DPA), política de privacidade e canal do encarregado (DPO).
- Já implementado: exportação e eliminação por contato, opt-out ("parar"), criptografia de segredos, auditoria,
  controle de acesso por papel, logs sem senhas/tokens.
- Recomendado: retenção configurável de mensagens (ex.: apagar após 180 dias), registro de consentimento, região dos
  servidores no Brasil se o cliente exigir.

## Google

Apps OAuth com escopos de Agenda precisam passar pela **verificação do Google** para uso público, e a política de dados
de usuário do Google exige política de privacidade publicada e uso limitado dos dados.

## Cobrança

Planos e limites estão em `apps/api/src/modules/billing/plans.ts` (preços de exemplo). A cobrança é feita por um
provedor (Asaas, Mercado Pago, Stripe, Iugu, Pagar.me): crie a assinatura lá e aponte o webhook do provedor para um
adaptador que chama `POST /api/billing/webhook` com `{ tenantId, plan, status }` assinado (HMAC, `BILLING_WEBHOOK_SECRET`).
Inadimplência → `past_due`/`suspended` bloqueia o painel e a API (402), mantendo os dados. O admin do SaaS também altera
planos manualmente em **Admin SaaS**.

## Revenda / white-label

- Troque o nome "AgendaBot", o favicon e as cores (`apps/web/src/index.css`, `--color-brand-*`).
- A API é documentada no Swagger e tem chaves e webhooks por empresa: dá para vender o "back" para integradores e
  agências que fazem o próprio front.
- Licença: o arquivo `LICENSE` está como proprietário. As dependências usadas (Baileys MIT, Fastify MIT, React MIT, etc.)
  permitem uso comercial; mantenha os avisos de licença delas.

## Checklist de lançamento

- [ ] Domínio, HTTPS, `.env` com segredos fortes e `ENCRYPTION_KEY` guardada fora do servidor
- [ ] Backup externo testado (restaurar em outra máquina)
- [ ] App Google verificado (ou modo de teste com usuários cadastrados)
- [ ] Termos de uso, política de privacidade, DPA
- [ ] Provedor de pagamento + adaptador do webhook
- [ ] Números de teste para homologar cada atualização do Baileys
- [ ] Monitoramento com alertas (número desconectado, erros 5xx)
