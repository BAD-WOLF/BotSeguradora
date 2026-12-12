# Primeiros passos

## Rodar localmente

Requisitos: Node 22 ou mais novo, e Docker (para Postgres e Redis) ou Postgres 16 e Redis 7 instalados.

```bash
git clone --recurse-submodules https://github.com/BAD-WOLF/BotSeguradora.git
cd BotSeguradora
npm install                    # também instala os scripts de git da wiki (ver Contribuindo)
cp .env.example .env
make dev-infra                 # Postgres + Redis em containers
npm run build -w @sempraberto/flow-engine
npm run seed                   # super admin + empresa demo (barbearia)
npm run dev -w @sempraberto/api   # api + gateway + worker no mesmo processo (porta 3000)
npm run dev:web                # painel em http://localhost:5173
```

Login do seed: `admin@sempraberto.local` / `admin12345`. Em produção o seed exige `SUPERADMIN_EMAIL` e
`SUPERADMIN_PASSWORD` próprios (ver [Segurança](Seguranca)).

Abra **WhatsApp > Conectar**, leia o QR Code e mande "oi" de outro celular.

### Sem WhatsApp de verdade

```bash
cd apps/api && npx tsx scripts/simulate-inbound.ts
```

Simula uma conversa recebida de ponta a ponta, até o agendamento no banco (precisa do seed).

### E-mails em desenvolvimento

Sem `SMTP_*`, os e-mails (confirmação de cadastro, esqueci a senha, faturas) vão para uma caixa de saída local:
`GET /api/dev/outbox?to=email@gmail.com`. Essa rota não existe em produção.

### Cobrança em desenvolvimento

`BILLING_PROVIDER=manual` e `BILLING_ALLOW_SIMULATED_PAYMENTS=true` mostram o botão "Simular pagamento" nas faturas.
Para testar a Efí sem conta, suba a Efí de teste e aponte a API para ela:

```bash
node apps/api/scripts/fake-efi.mjs 4010 &
EFI_PIX_URL=http://localhost:4010 EFI_CHARGES_URL=http://localhost:4010 npm run dev -w @sempraberto/api
```

Detalhes em [Planos e cobrança](Planos-e-cobranca).

## Testes

| Comando | O que cobre |
|---|---|
| `npm test` | unitários: motor de fluxos, cálculo de horários, cobrança (CPF/CNPJ, períodos, proporcional, txid, certificado), proteção SSRF |
| `cd apps/api && npx tsx scripts/simulate-inbound.ts` | mensagem recebida de ponta a ponta com WhatsApp simulado |
| `apps/api/scripts/smoke.sh` | API rodando: login, agenda, horário duplicado, planos, faturas, Efí de teste (Pix e boleto), ataques de segurança |
| `cd apps/web && npx playwright test` | painel no navegador (computador e celular), com a mesma política de segurança (CSP) da produção |

O workflow **Testes** (`.github/workflows/ci.yml`) roda tudo isso a cada push e PR: typecheck, unitários, build,
integração com Postgres e Redis reais, a API compilada em modo produção com a Efí de teste, Playwright, build das
imagens Docker e auditoria de dependências.

Para rodar o smoke com a Efí de teste localmente: `FAKE_EFI=http://localhost:4010 apps/api/scripts/smoke.sh`.

## Prints do guia "Como usar"

As imagens em `apps/web/public/como-usar/` e a imagem de compartilhamento (`og.png`) são geradas do painel de verdade.
Depois de mudar telas, gere de novo com a API no ar (seed e simulação aplicados, Efí de teste rodando):

```bash
npm run seed && (cd apps/api && npx tsx scripts/simulate-inbound.ts)
cd apps/web && npm run build && npx vite preview --port 4173 &
BASE_URL=http://localhost:4173 npm run prints -w @sempraberto/web
```
