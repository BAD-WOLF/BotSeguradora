#!/usr/bin/env bash
# Teste de fumaça da API rodando (usado no CI). Requer: API em $BASE, seed aplicado, curl e jq.
set -euo pipefail
BASE=${BASE:-http://localhost:3000/api}
fail() { echo "FALHOU: $*" >&2; exit 1; }
json() { curl -sS -H "authorization: Bearer $TOK" -H 'content-type: application/json' "$@"; }

curl -sf "$BASE/health" | jq -e '.ok == true' >/dev/null || fail health
echo "ok health"

TOK=$(curl -sS -X POST "$BASE/auth/login" -H 'content-type: application/json' \
  -d '{"email":"admin@sempraberto.local","password":"admin12345"}' | jq -r .accessToken)
[ -n "$TOK" ] && [ "$TOK" != null ] || fail login
echo "ok login"

code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/services")
[ "$code" = 401 ] || fail "rota protegida respondeu $code sem token"
echo "ok rota protegida"

SVC=$(json "$BASE/services" | jq -r '.[0].id')
DATE=$(json "$BASE/availability/dates?serviceId=$SVC&days=10" | jq -r '.[0].date')
[ "$DATE" != null ] || fail "sem datas disponíveis"
SLOT=$(json "$BASE/availability/slots?serviceId=$SVC&date=$DATE" | jq -c '.[0]')
START=$(jq -r .start <<<"$SLOT"); RES=$(jq -r .resourceId <<<"$SLOT")
echo "ok disponibilidade ($DATE)"

body="{\"serviceId\":\"$SVC\",\"resourceId\":\"$RES\",\"start\":\"$START\",\"customerName\":\"CI\"}"
code=$(json -o /dev/null -w '%{http_code}' -X POST "$BASE/appointments" -d "$body")
[ "$code" = 201 ] || fail "agendamento respondeu $code"
code=$(json -o /dev/null -w '%{http_code}' -X POST "$BASE/appointments" -d "$body")
[ "$code" = 409 ] || fail "horário duplicado respondeu $code (esperado 409)"
forced="{\"serviceId\":\"$SVC\",\"resourceId\":\"$RES\",\"start\":\"$START\",\"force\":true}"
code=$(json -o /dev/null -w '%{http_code}' -X POST "$BASE/appointments" -d "$forced")
[ "$code" = 409 ] || fail "constraint do banco não barrou sobreposição ($code)"
echo "ok agendamento + bloqueio de duplicidade"

FLOW=$(json "$BASE/flows" | jq -r '.[0].id')
S=null
for t in oi 1; do
  R=$(json -X POST "$BASE/flows/$FLOW/simulate" -d "{\"text\":\"$t\",\"session\":$S}")
  S=$(jq -c .session <<<"$R")
done
jq -e '[.messages[] | select(.type == "text") | .text] | any(contains("Qual serviço"))' <<<"$R" >/dev/null || fail "simulador: $R"
echo "ok simulador de fluxo"

json -X POST "$BASE/flows/validate" -d '{"source":"name: x\nstart: a\nnodes:\n  a: {type: message, text: oi, next: zzz}"}' \
  | jq -e '.ok == false and (.errors[0].path == "nodes.a.next")' >/dev/null || fail "validação de fluxo"
echo "ok validação de fluxo"

# imagens: upload (converte para JPEG), leitura pública, recusa de arquivo que não é imagem
IMG=${SMOKE_IMAGE:-$(dirname "$0")/../../web/e2e/fixtures/pizza.jpg}
UP=$(curl -sS -X POST "$BASE/media" -H "authorization: Bearer $TOK" -F "file=@$IMG")
MREF=$(jq -r .ref <<<"$UP"); MURL=$(jq -r .url <<<"$UP")
[[ "$MREF" == media:* ]] || fail "upload de imagem: $UP"
ct=$(curl -s -o /dev/null -w '%{content_type}' "${BASE%/api}$MURL")
[ "$ct" = image/jpeg ] || fail "imagem servida como $ct"
printf 'nao sou imagem' > /tmp/naoimagem.png
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/media" -H "authorization: Bearer $TOK" -F "file=@/tmp/naoimagem.png")
[ "$code" = 400 ] || fail "arquivo inválido aceito ($code)"
echo "ok upload de imagem"

# fluxo com foto na opção: a foto sai antes do menu com o número na legenda
SRC=$(jq -nc --arg img "$MREF" '{kind:"menu-tree",name:"Pizzaria",greeting:"",menu:{type:"menu",id:"m",text:"Escolha:",options:[{id:"a",label:"Calabresa",image:$img,step:{type:"end",id:"e",text:"ok"}}]}}')
R=$(json -X POST "$BASE/flows/simulate" -d "$(jq -nc --arg s "$SRC" '{source:$s,text:"oi",session:null}')")
jq -e --arg img "$MREF" '.messages[0] == {type:"image",image:$img,caption:"*1.* Calabresa"}' <<<"$R" >/dev/null || fail "foto na opção: $R"
BAD=$(jq -nc '{kind:"menu-tree",name:"x",greeting:"",menu:{type:"menu",id:"m",text:"x",options:[{id:"a",label:"A",image:"media:00000000-0000-4000-8000-000000000000",step:{type:"end",id:"e",text:"ok"}}]}}')
code=$(json -o /dev/null -w '%{http_code}' -X POST "$BASE/flows" -d "$(jq -nc --arg s "$BAD" '{name:"x",source:$s}')")
[ "$code" = 400 ] || fail "fluxo com imagem de outra empresa aceito ($code)"
echo "ok imagens nos menus"

# cadastro só com Gmail, confirmação obrigatória e redefinição de senha (link pego da caixa de saída de testes)
reg() { curl -sS -o /dev/null -w '%{http_code}' -X POST "$BASE/auth/register" -H 'content-type: application/json' -d "{\"company\":\"Teste CI\",\"name\":\"Ana\",\"email\":\"$1\",\"password\":\"senhaforte123\"}"; }
for bad in ana@hotmail.com x@mailinator.com joao+trial@gmail.com; do
  [ "$(reg "$bad")" = 400 ] || fail "cadastro aceitou $bad"
done
GM="ci.teste$(date +%s)@gmail.com"
REG=$(curl -sS -c /tmp/cj -X POST "$BASE/auth/register" -H 'content-type: application/json' -d "{\"company\":\"Teste CI\",\"name\":\"Ana\",\"email\":\"$GM\",\"password\":\"senhaforte123\"}")
T2=$(jq -r .accessToken <<<"$REG")
[ "$(jq -r .user.emailVerifiedAt <<<"$REG")" = null ] || fail "conta nova já veio confirmada"
SAME=$(echo "$GM" | sed 's/ci.teste/ci.tes.te/')
[ "$(reg "$SAME")" = 409 ] || fail "Gmail com pontos diferentes virou outra conta"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/services" -H "authorization: Bearer $T2")
[ "$code" = 403 ] || fail "conta sem e-mail confirmado acessou o painel ($code)"
sleep 2
LINK=$(curl -sS "$BASE/dev/outbox?to=$GM" | jq -r '.[0].text' | grep -o 'https\?://[^ ]*verificar-email?token=[^ ]*' | head -1)
[ -n "$LINK" ] || fail "e-mail de confirmação não foi gerado"
TOKV=${LINK##*token=}
V=$(curl -sS -X POST "$BASE/auth/verify-email" -H 'content-type: application/json' -d "{\"token\":\"$TOKV\"}")
T3=$(jq -r .accessToken <<<"$V")
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/services" -H "authorization: Bearer $T3")
[ "$code" = 200 ] || fail "após confirmar ainda bloqueado ($code)"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/auth/verify-email" -H 'content-type: application/json' -d "{\"token\":\"$TOKV\"}")
[ "$code" = 400 ] || fail "link de confirmação usado duas vezes ($code)"
echo "ok cadastro só Gmail + confirmação de e-mail"

# planos e cobrança. A API do CI roda com BILLING_PROVIDER=manual e BILLING_ALLOW_SIMULATED_PAYMENTS=true;
# depois o Admin troca para a Efí (homologação), apontada para a Efí de teste (scripts/fake-efi.mjs).
j3() { curl -sS -H "authorization: Bearer $T3" -H 'content-type: application/json' "$@"; }
code=$(j3 -o /dev/null -w '%{http_code}' -X POST "$BASE/billing/checkout" -d '{"plan":"starter","cycle":"monthly"}')
[ "$code" = 400 ] || fail "contratou sem dados de cobrança ($code)"
code=$(j3 -o /dev/null -w '%{http_code}' -X PUT "$BASE/billing/profile" -d '{"name":"Cliente CI","document":"111.111.111-11","email":"ci@gmail.com","phone":"11988887777","paymentMethod":"pix"}')
[ "$code" = 400 ] || fail "aceitou CPF inválido ($code)"
j3 -X PUT "$BASE/billing/profile" -d '{"name":"Cliente CI","document":"529.982.247-25","email":"ci@gmail.com","phone":"(11) 98888-7777","paymentMethod":"pix"}' | jq -e '.missing == []' >/dev/null || fail "dados de cobrança"
CK=$(j3 -X POST "$BASE/billing/checkout" -d '{"plan":"starter","cycle":"monthly"}')
jq -e '.action == "checkout" and .invoice.status == "open" and .invoice.amountCents == 4990 and .invoice.rail == "manual" and .invoice.canSimulate == true' <<<"$CK" >/dev/null || fail "fatura do Essencial: $CK"
INV=$(jq -r .invoice.id <<<"$CK")
j3 "$BASE/billing/usage" | jq -e '.plan != "starter"' >/dev/null || fail "liberou o plano antes de pagar"
SIM=$(j3 -X POST "$BASE/billing/invoices/$INV/simulate"); jq -e '.status == "paid"' <<<"$SIM" >/dev/null || fail "simular pagamento: $SIM"
j3 "$BASE/billing/usage" | jq -e '.plan == "starter" and .limits.images == false and .limits.reminders == false and .limits.priceCents == 4990' >/dev/null || fail "limites do Essencial"
j3 "$BASE/billing/subscription" | jq -e '.status == "active" and .interval == "monthly" and .currentPeriodEnd != null' >/dev/null || fail "assinatura ativa"
echo "ok fatura manual: emitida, paga (simulada) e plano liberado"
UP3=$(curl -sS -X POST "$BASE/media" -H "authorization: Bearer $T3" -F "file=@$IMG"); MREF3=$(jq -r .ref <<<"$UP3")
WITHIMG=$(jq -nc --arg img "$MREF3" '{kind:"menu-tree",name:"Com foto",greeting:"",menu:{type:"menu",id:"m",text:"Escolha:",options:[{id:"a",label:"Corte",image:$img,step:{type:"end",id:"e",text:"ok"}}]}}')
FID=$(j3 "$BASE/flows" | jq -r '.[0].id')
R=$(j3 -X PUT "$BASE/flows/$FID" -d "$(jq -nc --arg s "$WITHIMG" '{name:"Com foto",source:$s}')")
jq -e '.error == "plan_limit" and .details.feature == "images" and .details.upgradeTo == "pro"' <<<"$R" >/dev/null || fail "Essencial aceitou foto no robô: $R"
NOIMG=$(jq -nc '{kind:"menu-tree",name:"Texto",greeting:"",menu:{type:"menu",id:"m",text:"Escolha:",options:[{id:"a",label:"Corte",step:{type:"end",id:"e",text:"ok"}}]}}')
code=$(j3 -o /dev/null -w '%{http_code}' -X PUT "$BASE/flows/$FID" -d "$(jq -nc --arg s "$NOIMG" '{name:"Texto",source:$s}')")
[ "$code" = 200 ] || fail "Essencial não salvou robô só com texto ($code)"
code=$(j3 -o /dev/null -w '%{http_code}' -X POST "$BASE/flows" -d "$(jq -nc --arg s "$NOIMG" '{name:"Outro",source:$s}')")
[ "$code" = 402 ] || fail "Essencial passou do limite de 1 robô ($code)"
j3 -X POST "$BASE/billing/checkout" -d '{"plan":"starter","cycle":"yearly"}' | jq -e '.action == "scheduled"' >/dev/null || fail "trocar para anual deveria valer na renovação"
echo "ok planos: Essencial bloqueia fotos; mudar para anual fica para a renovação"

# Efí (homologação) apontada para a Efí de teste
if [ -n "${FAKE_EFI:-}" ]; then
  CERTDIR=$(mktemp -d)
  openssl req -x509 -newkey rsa:2048 -nodes -keyout "$CERTDIR/k.pem" -out "$CERTDIR/c.pem" -days 30 -subj /CN=ci-efi >/dev/null 2>&1
  openssl pkcs12 -export -inkey "$CERTDIR/k.pem" -in "$CERTDIR/c.pem" -out "$CERTDIR/c.p12" -passout pass: >/dev/null 2>&1
  json -X PUT "$BASE/admin/billing" -d '{"provider":"efi","environment":"sandbox","credentials":{"environment":"sandbox","clientId":"Client_Id_teste","clientSecret":"Client_Secret_teste","pixKey":"ci@sempraberto.com.br"}}' | jq -e .ok >/dev/null || fail "configurar Efí"
  json -X POST "$BASE/admin/billing/certificate" -d "$(jq -nc --arg f "$(base64 -w0 "$CERTDIR/c.p12")" '{environment:"sandbox",fileBase64:$f,password:""}')" | jq -e '.certificate.subject != null' >/dev/null || fail "enviar certificado .p12"
  T=$(json -X POST "$BASE/admin/billing/test")
  jq -e '.boleto.status == "ok" and .pix.status == "ok" and .webhook.status == "skipped"' <<<"$T" >/dev/null || fail "teste de conexão da Efí: $T"
  echo "ok Efí: credenciais, certificado .p12 e teste de conexão"

  # Pix com vencimento: upgrade proporcional para o Profissional
  CK=$(j3 -X POST "$BASE/billing/checkout" -d '{"plan":"pro","cycle":"monthly"}')
  jq -e '.action == "upgrade" and .invoice.rail == "pix" and (.invoice.pixCode | startswith("000201")) and (.invoice.qrSvg | startswith("<svg")) and .invoice.amountCents > 0 and .invoice.amountCents <= 5000' <<<"$CK" >/dev/null || fail "fatura Pix: $CK"
  INV=$(jq -r .invoice.id <<<"$CK"); TXID=$(curl -sS "$FAKE_EFI/_test/state" | jq -r '.cobv[-1].txid')
  curl -sS -X POST "$FAKE_EFI/_test/pay/$TXID" >/dev/null
  json -X POST "$BASE/admin/invoices/$INV/sync" | jq -e '.status == "paid" and .paymentMethod == "PIX"' >/dev/null || fail "baixa do Pix"
  j3 "$BASE/billing/usage" | jq -e '.plan == "pro"' >/dev/null || fail "upgrade pelo Pix não liberou o Profissional"
  code=$(j3 -o /dev/null -w '%{http_code}' -X PUT "$BASE/flows/$FID" -d "$(jq -nc --arg s "$WITHIMG" '{name:"Com foto",source:$s}')")
  [ "$code" = 200 ] || fail "Profissional não salvou foto no robô ($code)"
  echo "ok Efí Pix: cobrança com vencimento, QR Code, pagamento e upgrade"

  # boleto com Pix: aviso da Efí (notification=<token>) -> fila -> conferência na Efí -> baixa
  j3 -X PUT "$BASE/billing/profile" -d '{"name":"Cliente CI","document":"11.222.333/0001-81","email":"ci@gmail.com","phone":"(11) 98888-7777","paymentMethod":"boleto"}' >/dev/null
  CK=$(j3 -X POST "$BASE/billing/checkout" -d '{"plan":"business","cycle":"monthly"}')
  jq -e '.invoice.rail == "boleto" and (.invoice.boletoLine | length) > 10 and (.invoice.boletoUrl | startswith("https://"))' <<<"$CK" >/dev/null || fail "boleto: $CK"
  INV=$(jq -r .invoice.id <<<"$CK"); CH=$(curl -sS "$FAKE_EFI/_test/state" | jq -r '.charges[-1].charge_id')
  curl -sS "$FAKE_EFI/_test/state" | jq -e '.charges[-1] | (.notification_url | test("/api/billing/webhooks/efi/[^/]+/charges$"))' >/dev/null || fail "boleto sem endereço de aviso"
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/billing/webhooks/efi/token-errado-123/charges" -d notification=x)
  [ "$code" = 404 ] || fail "aviso com token errado aceito ($code)"
  curl -sS -X POST "$FAKE_EFI/_test/pay/$CH" | jq -e '.delivered == 200' >/dev/null || fail "aviso do boleto não entregue"
  for i in $(seq 1 20); do ST=$(j3 "$BASE/billing/invoices/$INV" | jq -r .status); [ "$ST" = paid ] && break; sleep 1; done
  [ "$ST" = paid ] || fail "boleto pago não deu baixa pelo aviso"
  j3 "$BASE/billing/usage" | jq -e '.plan == "business"' >/dev/null || fail "boleto pago não liberou o Equipe"
  echo "ok Efí boleto: aviso do banco, conferência e baixa"

  j3 -X POST "$BASE/billing/cancel" | jq -e .ok >/dev/null && j3 "$BASE/billing/subscription" | jq -e '.cancelAtPeriodEnd == true' >/dev/null || fail "cancelar no fim do período"
  j3 -X POST "$BASE/billing/resume" | jq -e .ok >/dev/null || fail "desistir do cancelamento"
  json -X PUT "$BASE/admin/billing" -d '{"provider":"manual"}' >/dev/null
  echo "ok cancelamento no fim do período"
fi

curl -sS -X POST "$BASE/auth/forgot-password" -H 'content-type: application/json' -d "{\"email\":\"$GM\"}" | jq -e .ok >/dev/null || fail "esqueci senha"
curl -sS -X POST "$BASE/auth/forgot-password" -H 'content-type: application/json' -d '{"email":"naoexiste123@gmail.com"}' | jq -e .ok >/dev/null || fail "esqueci senha revela conta"
sleep 2
LINKR=$(curl -sS "$BASE/dev/outbox?to=$GM" | jq -r '[.[] | select(.subject | test("Redefinir"))][0].text' | grep -o 'redefinir-senha?token=[^ ]*' | head -1)
[ -n "$LINKR" ] || fail "e-mail de redefinição não foi gerado"
curl -sS -X POST "$BASE/auth/reset-password" -H 'content-type: application/json' -d "{\"token\":\"${LINKR##*token=}\",\"password\":\"novasenha456\"}" | jq -e .accessToken >/dev/null || fail "redefinir senha"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$GM\",\"password\":\"senhaforte123\"}")
[ "$code" = 401 ] || fail "senha antiga ainda entra ($code)"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$GM\",\"password\":\"novasenha456\"}")
[ "$code" = 200 ] || fail "senha nova não entra ($code)"
echo "ok esqueci/redefinir senha"

curl -sf "$BASE/docs/json" | jq -e '.paths | length > 30' >/dev/null || fail swagger
echo "ok swagger"
echo "SMOKE OK"
