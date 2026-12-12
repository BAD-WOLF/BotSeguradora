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

## Planos e cobrança

Planos, preços e o que cada um libera ficam em `apps/api/src/modules/billing/plans.ts`. Os ids (`starter`, `pro`,
`business`, `enterprise`) são internos; o cliente vê os nomes:

| Plano | Mensal | Anual (10x) | Para quem | Libera |
|---|---|---|---|---|
| Essencial | R$ 49,90 | R$ 499,00 | quem atende sozinho | robô que agenda, painel de conversas, 1 WhatsApp, 2 profissionais, 1.500 msgs |
| **Profissional** (recomendado) | R$ 99,90 | R$ 999,00 | negócio com equipe | + fotos no robô, lembretes com confirmação, Google Agenda, formulários; 6 profissionais, 6.000 msgs |
| Equipe | R$ 199,90 | R$ 1.999,00 | várias unidades / sistema próprio | + até 3 WhatsApps, API e webhooks; 25 profissionais, 30.000 msgs |
| Rede | sob consulta | — | franquias e redes | volume e contrato |

O teste grátis tem os recursos do Profissional (o cliente sente o valor completo antes de escolher).

**Bloqueio de recursos (no servidor, não só na tela):** salvar robô com foto/formulário, foto em serviço, Google Agenda,
API e webhooks devolvem 402 `plan_limit` com `details.upgradeTo`. Quem desce de plano não quebra: o robô continua, as
fotos saem só como texto e os lembretes param.

**Venda dentro do painel (upsell):**
- página **Planos** (`/planos`) com mensal/anual, comparação, calculadora de faltas e perguntas frequentes;
- quem entra no **Essencial** vê, uma vez, as **histórias** do plano de cima (como o Status do WhatsApp: barras no topo,
  tocar para avançar, segurar para pausar), cada uma mostrando o recurso funcionando num celular;
- o mesmo anel de Status fica no menu lateral e na página inicial; recurso bloqueado aparece com o mesmo selo de cadeado
  em todo o painel e, ao tocar, abre a história daquele recurso.

### Cobrança pela Efí Bank

A assinatura é cobrada pela **Efí Bank** (antiga Gerencianet), com **Pix com vencimento** ou **boleto com QR Code Pix**,
à escolha do cliente. Sem gateway intermediário: o dinheiro cai direto na sua conta Efí.

Como funciona para o cliente:

1. Em **Planos**, escolhe o plano e preenche uma vez os dados da fatura (nome, CPF/CNPJ, e-mail, telefone, Pix ou boleto).
2. Abre a fatura com o QR Code, o Pix copia e cola, a linha digitável e o PDF do boleto. A mesma fatura chega por e-mail.
3. Pagou, a tela confirma sozinha (pergunta a cada 5 s; o servidor confere na Efí no máximo a cada 20 s) e o plano libera.

Regras:

- **Subir de plano** cobra só a diferença proporcional aos dias que faltam (abaixo de `BILLING_MIN_CHARGE_CENTS` muda sem
  cobrar). **Descer** ou trocar mensal/anual vale a partir da próxima renovação. **Cancelar** vale no fim do período pago.
- A cada 15 minutos o sistema renova o que venceu (emite a fatura do novo período), marca atrasos, **suspende** a conta
  depois de `BILLING_SUSPEND_AFTER_DAYS` dias (robô e painel param, os dados ficam) e confere na Efí as faturas abertas.
  Pagou, volta sozinho.
- Os avisos da Efí (webhook do Pix e notificação do boleto) só disparam a conferência: a cobrança é sempre relida na Efí
  antes de dar baixa, então um aviso falso não libera nada. Se um aviso se perder, a conferência pega.
- Multa e juros vão na própria cobrança (`BILLING_FINE_PERCENT`, `BILLING_INTEREST_PERCENT_MONTH`).

Configuração (no **Admin do SaaS**, tudo guardado criptografado; as variáveis `EFI_*` do `.env.example` também servem):

1. Na Efí: **API > Aplicações > Criar aplicação**, com os escopos de **Cobranças** (boleto) e de **Pix** `cobv.write`,
   `cobv.read`, `webhook.write`, `webhook.read`. Cadastre uma **chave Pix** na conta.
2. Em **Admin do SaaS > Efí Bank**, cole o Client ID e o Client Secret do ambiente, a chave Pix, e envie o certificado
   `.p12` da aplicação (exigido pela API Pix).
3. Escolha **Efí Bank** e o ambiente (**Homologação** para testar, depois **Produção**) e toque em **Testar agora**. O teste
   diz o que funciona (boleto, Pix, avisos de pagamento) e, para cada falha, como resolver. Ele também registra o
   endereço dos avisos de Pix na Efí, que só aceita **HTTPS público** (`API_URL`).
4. Na homologação, o botão **Simular pagamento** da fatura dá baixa de verdade no boleto de teste, para validar o fluxo inteiro.

Sem Efí, o modo **manual** emite a fatura com as suas instruções (`BILLING_MANUAL_INSTRUCTIONS` ou o texto do Admin), e você
dá baixa em **Admin do SaaS > Faturas > Marcar paga**. `BILLING_ALLOW_SIMULATED_PAYMENTS=true` mostra o botão de simular
no modo manual: só para testes e demonstração, nunca em produção.

Outro provedor? `POST /api/billing/webhook` continua aceitando `{ tenantId, plan, status }` assinado com HMAC
(`BILLING_WEBHOOK_SECRET`), para um adaptador próprio.

As respostas das perguntas frequentes (fidelidade, cancelamento) estão em `apps/web/src/components/pricing/Pricing.tsx`:
ajuste à sua política comercial.

## Revenda / white-label

- Troque o nome "Sempraberto" (`apps/web/src/brand.ts`), o favicon e as cores (`apps/web/src/index.css`, `--color-brand-*` e `--color-accent-*`).
- A API é documentada no Swagger e tem chaves e webhooks por empresa: dá para vender o "back" para integradores e
  agências que fazem o próprio front.
- Licença: o arquivo `LICENSE` está como proprietário. As dependências usadas (Baileys MIT, Fastify MIT, React MIT, etc.)
  permitem uso comercial; mantenha os avisos de licença delas.

## Checklist de lançamento

- [ ] Domínio, HTTPS, `.env` com segredos fortes e `ENCRYPTION_KEY` guardada fora do servidor
- [ ] Backup externo testado (restaurar em outra máquina)
- [ ] App Google verificado (ou modo de teste com usuários cadastrados)
- [ ] Termos de uso, política de privacidade, DPA
- [ ] Efí em produção: aplicação com os escopos, certificado `.p12` enviado, chave Pix, **Testar agora** sem falhas
- [ ] Números de teste para homologar cada atualização do Baileys
- [ ] Monitoramento com alertas (número desconectado, erros 5xx)
