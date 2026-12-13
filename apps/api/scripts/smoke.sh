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

# duração de tanto a tanto: a agenda segura o tempo maior; ninguém encaixa no meio com a mesma pessoa
RSVC=$(json -X POST "$BASE/services" -d '{"name":"Smoke faixa","durationMode":"range","durationMin":30,"durationMaxMin":60,"priceCents":null}' | jq -r .id)
[ "$RSVC" != null ] || fail "serviço com faixa não foi criado"
RDATE=$(json "$BASE/availability/dates?serviceId=$RSVC&resourceId=$RES&days=10" | jq -r '.[-1].date')
RSLOTS=$(json "$BASE/availability/slots?serviceId=$RSVC&resourceId=$RES&date=$RDATE")
# um horário X em que X+30 min também está livre antes de marcar
X=$(jq -r '[.[].start] as $s | map(.start) | map(select(. as $a | ($s | index(($a | fromdateiso8601 + 1800 | todateiso8601)) ) != null)) | .[0]' <<<"$(jq '[.[] | .start |= sub("\\.000Z$"; "Z")]' <<<"$RSLOTS")")
[ -n "$X" ] && [ "$X" != null ] || fail "sem dois horários seguidos para testar a faixa"
X30=$(jq -rn --arg x "$X" '$x | fromdateiso8601 + 1800 | todateiso8601')
code=$(json -o /dev/null -w '%{http_code}' -X POST "$BASE/appointments" -d "{\"serviceId\":\"$RSVC\",\"resourceId\":\"$RES\",\"start\":\"$X\",\"customerName\":\"Faixa\"}")
[ "$code" = 201 ] || fail "agendamento com faixa respondeu $code"
left=$(json "$BASE/availability/slots?serviceId=$RSVC&resourceId=$RES&date=$RDATE" | jq --arg t "$X30" '[.[] | select((.start | sub("\\.000Z$"; "Z")) == $t)] | length')
[ "$left" = 0 ] || fail "o horário 30 min depois continuou livre (a faixa de 30 min a 1h tem que segurar 1h)"
code=$(json -o /dev/null -w '%{http_code}' -X POST "$BASE/appointments" -d "{\"serviceId\":\"$RSVC\",\"resourceId\":\"$RES\",\"start\":\"$X30\",\"force\":true}")
[ "$code" = 409 ] || fail "o banco deixou marcar no meio de um atendimento de 30 min a 1h ($code)"
echo "ok duração de tanto a tanto não deixa encavalar"

# respostas às perguntas do agendamento ficam gravadas nele
START2=$(date -u -d "$START + 3 hours" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || echo "2030-01-08T16:00:00Z")
A=$(json -X POST "$BASE/appointments" -d "{\"serviceId\":\"$SVC\",\"resourceId\":\"$RES\",\"start\":\"$START2\",\"force\":true,\"notes\":\"Degradê na máquina 2\",\"answers\":[{\"label\":\"É a sua primeira vez aqui?\",\"value\":\"sim\"}]}")
jq -e '.appointment.answers[0].value == "sim" and .appointment.notes == "Degradê na máquina 2"' <<<"$A" >/dev/null || jq -e '.answers[0].value == "sim"' <<<"$A" >/dev/null || fail "respostas do agendamento não gravaram: $A"
echo "ok perguntas e observação no agendamento"

# bolinhas: o que foi marcado pelo painel já nasce visto; abrir a Agenda zera os novos
N=$(json "$BASE/notifications"); jq -e '(.agenda|type)=="number" and (.conversas|type)=="number"' <<<"$N" >/dev/null || fail "contadores: $N"
json -X POST "$BASE/appointments/seen" -d '{}' | jq -e '.seen >= 0' >/dev/null || fail "marcar como visto"
json "$BASE/notifications" | jq -e '.agenda == 0' >/dev/null || fail "Agenda continuou com bolinha depois de vista"
echo "ok contadores da barra lateral"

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

# confirmação do WhatsApp (no CI o envio é simulado: o código chega na caixa de saída de e-mails)
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/instances/$(curl -sS "$BASE/instances" -H "authorization: Bearer $T3" | jq -r '.[0].id')/connect" -H "authorization: Bearer $T3" -H 'content-type: application/json' -d '{}')
[ "$code" = 403 ] || fail "teste grátis conectou WhatsApp sem confirmar o número ($code)"
PH="7199$(date +%s | tail -c 8)"
curl -sS "$BASE/verification" -H "authorization: Bearer $T3" | jq -e '.required == true and .verified == false' >/dev/null || fail "situação da confirmação"
curl -sS -X POST "$BASE/verification/send" -H "authorization: Bearer $T3" -H 'content-type: application/json' -d '{"phone":"123"}' | jq -e '.message | test("DDD")' >/dev/null || fail "aceitou número inválido"
curl -sS -X POST "$BASE/verification/send" -H "authorization: Bearer $T3" -H 'content-type: application/json' -d "{\"phone\":\"$PH\"}" | jq -e '.sentTo | test("^\\+55")' >/dev/null || fail "envio do código"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/verification/send" -H "authorization: Bearer $T3" -H 'content-type: application/json' -d "{\"phone\":\"$PH\"}")
[ "$code" = 429 ] || fail "reenviou o código sem esperar ($code)"
sleep 1
VC=$(curl -sS "$BASE/dev/outbox?to=$GM" | jq -r '[.[] | select(.subject | test("Código"))][0].text' | grep -o 'código é [0-9]*' | grep -o '[0-9]*$')
[ ${#VC} = 6 ] || fail "código não chegou"
WRONG=$(printf '%06d' $(( (10#$VC + 1) % 1000000 )))
curl -sS -X POST "$BASE/verification/check" -H "authorization: Bearer $T3" -H 'content-type: application/json' -d "{\"code\":\"$WRONG\"}" | jq -e '.message | test("errado")' >/dev/null || fail "aceitou código errado"
curl -sS -X POST "$BASE/verification/check" -H "authorization: Bearer $T3" -H 'content-type: application/json' -d "{\"code\":\"$VC\"}" | jq -e '.ok and .trial == "ok"' >/dev/null || fail "código certo recusado"
curl -sS "$BASE/verification" -H "authorization: Bearer $T3" | jq -e '.verified == true' >/dev/null || fail "número não ficou confirmado"
echo "ok confirmação do WhatsApp para o teste grátis"

# Admin do SaaS: detalhes, Google por empresa e "Entrar na conta"
j3() { curl -sS -H "authorization: Bearer $T3" -H 'content-type: application/json' "$@"; }
TID3=$(curl -sS "$BASE/auth/me" -H "authorization: Bearer $T3" | jq -r .tenant.id)
code=$(j3 -o /dev/null -w '%{http_code}' "$BASE/admin/tenants/$TID3"); [ "$code" = 403 ] || fail "cliente abriu o Admin ($code)"
json "$BASE/admin/overview" | jq -e '.tenants >= 2' >/dev/null || fail "visão geral do Admin"
json "$BASE/admin/tenants?q=Teste%20CI" | jq -e 'length >= 1 and (.[0] | has("billingProfile") | not)' >/dev/null || fail "busca de empresas no Admin"
json "$BASE/admin/tenants/$TID3" | jq -e '.users[0].email and .google.planAllows != null' >/dev/null || fail "detalhes da empresa"

# código de verificação: só números da conta de administração; SMS ligado tem a vez e desliga o WhatsApp
INST3=$(j3 "$BASE/instances" | jq -r '.[0].id')
code=$(json -o /dev/null -w '%{http_code}' -X PUT "$BASE/admin/verification" -d "{\"whatsappInstanceId\":\"$INST3\"}")
[ "$code" = 400 ] || fail "número de um cliente aceito para enviar os códigos ($code)"
code=$(json -o /dev/null -w '%{http_code}' -X PUT "$BASE/admin/verification" -d '{"smsEnabled":true}')
[ "$code" = 400 ] || fail "ligou o SMS sem configurar ($code)"
json "$BASE/admin/verification" | jq -e '.channels != ["sms"] and .sms.enabled == false' >/dev/null || fail "SMS valendo sem estar ligado"
json -X PUT "$BASE/admin/verification" -d '{"smsUrl":"https://api.sms-gate.app/3rdparty/v1/message","smsUser":"ci","smsPassword":"ci-senha-sms","smsEnabled":true}' | jq -e '.channels == ["sms"]' >/dev/null || fail "SMS ligado não virou o único canal"
curl -sS "$BASE/verification" -H "authorization: Bearer $T3" | jq -e '.channels == ["sms"]' >/dev/null || fail "cliente ainda vê o WhatsApp com o SMS ligado"
json -X PUT "$BASE/admin/verification" -d '{"smsEnabled":false}' | jq -e '.channels != ["sms"]' >/dev/null || fail "desligar o SMS não devolveu o WhatsApp"
json -X PUT "$BASE/admin/verification" -d '{"smsUrl":null,"smsUser":null,"smsPassword":null}' >/dev/null
echo "ok código de verificação: WhatsApp só da conta de administração; SMS ligado desliga o WhatsApp"
json -X PUT "$BASE/admin/tenants/$TID3/google-client" -d '{"clientId":"999-cliente.apps.googleusercontent.com","clientSecret":"GOCSPX-cliente"}' | jq -e '.source == "tenant"' >/dev/null || fail "Google próprio pela conta do Admin"
j3 "$BASE/google/status" | jq -e '.source == "tenant" and .available' >/dev/null || fail "empresa não viu o Google próprio"
json -X DELETE "$BASE/admin/tenants/$TID3/google-client" | jq -e '.source != "tenant"' >/dev/null || fail "remover o Google próprio"
code=$(j3 -o /dev/null -w '%{http_code}' -X PUT "$BASE/google/client" -d '{"clientId":"errado","clientSecret":"GOCSPX-x"}'); [ "$code" = 400 ] || fail "aceitou ID do Google errado ($code)"
# entra na conta (cookie do Admin vira o da conta do cliente) e volta
curl -sS -c /tmp/adm -X POST "$BASE/auth/login" -H 'content-type: application/json' -d '{"email":"admin@sempraberto.local","password":"admin12345"}' >/dev/null
IMP=$(curl -sS -b /tmp/adm -c /tmp/adm -X POST "$BASE/admin/tenants/$TID3/impersonate" -H "authorization: Bearer $TOK")
TI=$(jq -r .accessToken <<<"$IMP")
jq -e '.impersonatedBy.email and .user.isSuperAdmin == false' <<<"$IMP" >/dev/null || fail "entrar na conta: $IMP"
curl -sS "$BASE/auth/me" -H "authorization: Bearer $TI" | jq -e ".tenant.id == \"$TID3\" and .impersonatedBy.email" >/dev/null || fail "dentro da conta do cliente"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/admin/overview" -H "authorization: Bearer $TI"); [ "$code" = 403 ] || fail "dentro da conta do cliente ainda era Admin ($code)"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/auth/password" -H "authorization: Bearer $TI" -H 'content-type: application/json' -d '{"currentPassword":"x","newPassword":"outrasenha123"}'); [ "$code" = 403 ] || fail "Admin trocou a senha do cliente ($code)"
curl -sS -X POST "$BASE/services" -H "authorization: Bearer $TI" -H 'content-type: application/json' -d '{"name":"Feito pelo Admin","durationMin":30}' | jq -e '.id' >/dev/null || fail "Admin não configurou na conta do cliente"
sleep 1
json "$BASE/admin/audit?tenantId=$TID3" | jq -e 'map(.action) | index("admin.impersonate.start") and index("admin.impersonated.action")' >/dev/null || fail "histórico do Entrar na conta"
R=$(curl -sS -b /tmp/adm -c /tmp/adm -X POST "$BASE/auth/refresh")
jq -e '.impersonatedBy.email' <<<"$R" >/dev/null || fail "renovar a sessão perdeu a marca de Admin: $R"
BACK=$(curl -sS -b /tmp/adm -c /tmp/adm -X POST "$BASE/auth/impersonate/stop")
jq -e '.user.isSuperAdmin == true' <<<"$BACK" >/dev/null || fail "voltar para o Admin: $BACK"
echo "ok Admin: detalhes, Google por empresa e Entrar na conta"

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
  CK=$(j3 -X POST "$BASE/billing/checkout" -d '{"plan":"enterprise","cycle":"monthly"}')
  jq -e '.invoice.rail == "boleto" and (.invoice.boletoLine | length) > 10 and (.invoice.boletoUrl | startswith("https://"))' <<<"$CK" >/dev/null || fail "boleto: $CK"
  INV=$(jq -r .invoice.id <<<"$CK"); CH=$(curl -sS "$FAKE_EFI/_test/state" | jq -r '.charges[-1].charge_id')
  curl -sS "$FAKE_EFI/_test/state" | jq -e '.charges[-1] | (.notification_url | test("/api/billing/webhooks/efi/[^/]+/charges$"))' >/dev/null || fail "boleto sem endereço de aviso"
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/billing/webhooks/efi/token-errado-123/charges" -d notification=x)
  [ "$code" = 404 ] || fail "aviso com token errado aceito ($code)"
  curl -sS -X POST "$FAKE_EFI/_test/pay/$CH" | jq -e '.delivered == 200' >/dev/null || fail "aviso do boleto não entregue"
  for i in $(seq 1 20); do ST=$(j3 "$BASE/billing/invoices/$INV" | jq -r .status); [ "$ST" = paid ] && break; sleep 1; done
  [ "$ST" = paid ] || fail "boleto pago não deu baixa pelo aviso"
  j3 "$BASE/billing/usage" | jq -e '.plan == "enterprise"' >/dev/null || fail "boleto pago não liberou o Rede"
  echo "ok Efí boleto: aviso do banco, conferência e baixa"

  # resposta perdida: a Efí cria a cobrança mas a conexão cai antes da resposta. Nunca pode virar
  # cobrança duplicada nem pagamento perdido.
  json -X PATCH "$BASE/admin/tenants/$TID3" -d '{"plan":"starter"}' >/dev/null
  j3 -X PUT "$BASE/billing/profile" -d '{"name":"Cliente CI","document":"529.982.247-25","email":"ci@gmail.com","phone":"(11) 98888-7777","paymentMethod":"pix"}' >/dev/null
  NCOBV=$(curl -sS "$FAKE_EFI/_test/state" | jq '.cobv | length')
  curl -sS -X POST "$FAKE_EFI/_test/drop-next" -d '{}' >/dev/null
  CK=$(j3 -X POST "$BASE/billing/checkout" -d '{"plan":"pro","cycle":"monthly"}')
  jq -e '.action == "upgrade" and .invoice.rail == "pix" and (.invoice.pixCode | startswith("000201"))' <<<"$CK" >/dev/null || fail "Pix com a resposta perdida não foi recuperado: $CK"
  ST=$(curl -sS "$FAKE_EFI/_test/state")
  [ "$(jq '.cobv | length' <<<"$ST")" = "$((NCOBV + 1))" ] || fail "Pix com a resposta perdida virou cobrança duplicada"
  UPI=$(jq -r .invoice.id <<<"$CK")
  [ "$(jq -r '.cobv[-1].pixCopiaECola' <<<"$ST")" = "$(jq -r .invoice.pixCode <<<"$CK")" ] || fail "fatura não ficou com a cobrança Pix que a Efí criou"
  echo "ok Efí: Pix criado com a resposta perdida é recuperado, sem duplicar"

  # trocar para boleto refaz a cobrança; a resposta do boleto também se perde e ele é achado pelo número da fatura
  NCH=$(curl -sS "$FAKE_EFI/_test/state" | jq '.charges | length')
  curl -sS -X POST "$FAKE_EFI/_test/drop-next" -d '{}' >/dev/null
  j3 -X PUT "$BASE/billing/profile" -d '{"name":"Cliente CI","document":"529.982.247-25","email":"ci@gmail.com","phone":"(11) 98888-7777","paymentMethod":"boleto"}' | jq -e '.invoices.switched == 1' >/dev/null || fail "trocar para boleto não refez a fatura aberta"
  V=$(j3 "$BASE/billing/invoices/$UPI")
  jq -e '.rail == "boleto" and (.boletoLine | length) > 10' <<<"$V" >/dev/null || fail "boleto com a resposta perdida não foi recuperado: $V"
  ST=$(curl -sS "$FAKE_EFI/_test/state")
  [ "$(jq '.charges | length' <<<"$ST")" = "$((NCH + 1))" ] || fail "boleto com a resposta perdida virou cobrança duplicada"
  jq -e --arg t "$(jq -r '.cobv[-1].txid' <<<"$ST")" '.cobv[] | select(.txid == $t) | .status == "REMOVIDA_PELO_USUARIO_RECEBEDOR"' <<<"$ST" >/dev/null || fail "o Pix trocado por boleto continuou valendo"
  echo "ok Efí: trocar Pix por boleto cancela o Pix; boleto com a resposta perdida é achado pelo número da fatura"

  # boleto que o sistema não conhece (mesmo custom_id) é pago: a fatura recebe baixa pelo número dela
  CUR=$(jq -r '.charges[-1].charge_id' <<<"$ST")
  ORF=$(curl -sS -X POST "$FAKE_EFI/_test/clone/$CUR" | jq -r .charge_id)
  curl -sS -X POST "$FAKE_EFI/_test/pay/$ORF" | jq -e '.delivered == 200' >/dev/null || fail "aviso do boleto órfão não entregue"
  for i in $(seq 1 20); do ST2=$(j3 "$BASE/billing/invoices/$UPI" | jq -r .status); [ "$ST2" = paid ] && break; sleep 1; done
  [ "$ST2" = paid ] || fail "pagamento num boleto desconhecido da fatura se perdeu"
  j3 "$BASE/billing/usage" | jq -e '.plan == "pro"' >/dev/null || fail "pagamento do boleto órfão não liberou o Profissional"
  curl -sS "$FAKE_EFI/_test/state" | jq -e --arg c "$CUR" '.charges[] | select((.charge_id | tostring) == $c) | .status == "canceled"' >/dev/null || fail "o outro boleto da fatura paga continuou valendo"
  echo "ok Efí: pagamento em boleto desconhecido acha a fatura pelo número e dá baixa"

  # a Efí recusa (erro 500, nada criado): a fatura guarda o motivo; salvar os dados de novo emite
  json -X PATCH "$BASE/admin/tenants/$TID3" -d '{"plan":"starter"}' >/dev/null
  curl -sS -X POST "$FAKE_EFI/_test/drop-next" -d '{"reject":true}' >/dev/null
  CK=$(j3 -X POST "$BASE/billing/checkout" -d '{"plan":"pro","cycle":"monthly"}')
  jq -e '.error == "issue_failed"' <<<"$CK" >/dev/null || fail "recusa da Efí não apareceu: $CK"
  j3 -X PUT "$BASE/billing/profile" -d '{"name":"Cliente CI","document":"529.982.247-25","email":"ci@gmail.com","phone":"(11) 98888-7777","paymentMethod":"boleto"}' | jq -e '.invoices.retried == 1' >/dev/null || fail "salvar os dados não emitiu de novo a fatura recusada"
  echo "ok Efí: fatura recusada guarda o motivo e sai de novo quando os dados são salvos"
  json -X PATCH "$BASE/admin/tenants/$TID3" -d '{"plan":"enterprise"}' >/dev/null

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
R=$(curl -sS "$BASE/services" -H "authorization: Bearer $T3")
jq -e '.error == "session_revoked"' <<<"$R" >/dev/null || fail "token de antes da redefinição de senha continua valendo: $R"
echo "ok esqueci/redefinir senha (e o token antigo deixa de valer na hora)"
T3=$(curl -sS -X POST "$BASE/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$GM\",\"password\":\"novasenha456\"}" | jq -r .accessToken)

# ---------- segurança: tentativas de acesso indevido ----------
# outra empresa: conversa, mensagens e contato do cliente de outra empresa não aparecem
CONV=$(json "$BASE/conversations" | jq -r '.[0].id'); CID=$(json "$BASE/contacts" | jq -r '.[0].id')
[ "$CONV" != null ] && [ "$CID" != null ] || fail "demo sem conversa para o teste"
code=$(j3 -o /dev/null -w '%{http_code}' "$BASE/conversations/$CONV/messages"); [ "$code" = 404 ] || fail "leu mensagens de outra empresa ($code)"
code=$(j3 -o /dev/null -w '%{http_code}' -X POST "$BASE/conversations/$CONV/reply" -d '{"text":"oi"}'); [ "$code" = 404 ] || fail "respondeu conversa de outra empresa ($code)"
code=$(j3 -o /dev/null -w '%{http_code}' "$BASE/contacts/$CID/export"); [ "$code" = 404 ] || fail "exportou contato de outra empresa ($code)"
R=$(j3 -X POST "$BASE/appointments" -d "{\"contactId\":\"$CID\",\"start\":\"2030-01-07T13:00:00Z\"}")
jq -e '.message == "Contato inválido"' <<<"$R" >/dev/null || fail "agendamento aceitou contato de outra empresa: $R"
code=$(j3 -o /dev/null -w '%{http_code}' -X POST "$BASE/conversations/$CONV/read"); [ "$code" = 404 ] || fail "marcou como lida conversa de outra empresa ($code)"
code=$(j3 -o /dev/null -w '%{http_code}' "$BASE/conversations/$CONV/appointments"); [ "$code" = 404 ] || fail "viu agendamentos de conversa de outra empresa ($code)"
json "$BASE/conversations/$CONV/appointments" | jq -e 'type == "array"' >/dev/null || fail "agendamentos da conversa"
json "$BASE/conversations" | jq -e '.[0] | has("appointment")' >/dev/null || fail "conversa sem etiqueta de agendamento"
j3 "$BASE/tenant" | jq -e 'has("billingProfile") | not' >/dev/null || fail "/tenant expõe dados de cobrança"
echo "ok isolamento entre empresas (conversas, mensagens, contatos, agenda)"

# força bruta: 10 senhas erradas na mesma conta bloqueiam, mesmo trocando o IP informado no X-Forwarded-For
LK="lock$(date +%s)@gmail.com"
for i in $(seq 1 10); do curl -s -o /dev/null -X POST "$BASE/auth/login" -H 'content-type: application/json' -H "x-forwarded-for: 203.0.113.$i" -d "{\"email\":\"$LK\",\"password\":\"errada$i\"}"; done
R=$(curl -sS -X POST "$BASE/auth/login" -H 'content-type: application/json' -H 'x-forwarded-for: 198.51.100.7' -d "{\"email\":\"$LK\",\"password\":\"outra\"}")
jq -e '.error == "account_locked"' <<<"$R" >/dev/null || fail "conta não bloqueou depois de 10 senhas erradas: $R"
echo "ok bloqueio de força bruta por conta"

# métricas não ficam abertas na internet
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/metrics"); [ "$code" = 404 ] || fail "/api/metrics aberto ($code)"

# refresh token copiado: reapresentar um token já trocado encerra todas as sessões da pessoa
JAR=$(mktemp)
curl -sS -c "$JAR" -X POST "$BASE/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$GM\",\"password\":\"novasenha456\"}" >/dev/null
OLD=$(awk '$6 == "ab_refresh" {print $7}' "$JAR")
curl -sS -b "$JAR" -c "$JAR" -X POST "$BASE/auth/refresh" | jq -e .accessToken >/dev/null || fail "refresh"
sleep 11
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/auth/refresh" -H "cookie: ab_refresh=$OLD"); [ "$code" = 401 ] || fail "refresh token reaproveitado ($code)"
code=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR" -X POST "$BASE/auth/refresh"); [ "$code" = 401 ] || fail "sessão continuou depois do roubo do refresh token ($code)"
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/services" -H "authorization: Bearer $T3"); [ "$code" = 401 ] || fail "access token continuou depois do roubo ($code)"
echo "ok refresh token roubado derruba todas as sessões"
T3=$(curl -sS -X POST "$BASE/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$GM\",\"password\":\"novasenha456\"}" | jq -r .accessToken)

# pessoa da equipe desativada perde o acesso na hora (token e tempo real)
AG="atendente$(date +%s)@gmail.com"
AGID=$(j3 -X POST "$BASE/users" -d "{\"name\":\"Atendente\",\"email\":\"$AG\",\"password\":\"senhaatendente1\",\"role\":\"agent\"}" | jq -r .id)
[ "$AGID" != null ] || fail "criar atendente"
TA=$(curl -sS -X POST "$BASE/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$AG\",\"password\":\"senhaatendente1\"}" | jq -r .accessToken)
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/auth/me" -H "authorization: Bearer $TA"); [ "$code" = 200 ] || fail "atendente não entrou ($code)"
j3 -X PATCH "$BASE/users/$AGID" -d '{"active":false}' >/dev/null
code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/auth/me" -H "authorization: Bearer $TA"); [ "$code" = 401 ] || fail "atendente desativado continuou com acesso ($code)"
echo "ok desativar alguém da equipe corta o acesso na hora"

if [ -n "${FAKE_EFI:-}" ]; then
  # webhook não pode apontar para a rede interna (SSRF)
  for u in "https://127.0.0.1/x" "https://169.254.169.254/latest/meta-data" "http://example.com/x" "https://localhost/x"; do
    code=$(j3 -o /dev/null -w '%{http_code}' -X POST "$BASE/webhooks" -d "{\"url\":\"$u\"}"); [ "$code" = 400 ] || fail "webhook aceitou $u ($code)"
  done
  echo "ok webhooks não alcançam a rede interna"

  # chave de API deixa de valer quando a empresa desce para um plano sem API
  KEY=$(j3 -X POST "$BASE/api-keys" -d '{"name":"ci"}' | jq -r .key)
  code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/services" -H "x-api-key: $KEY"); [ "$code" = 200 ] || fail "chave de API no Rede ($code)"
  TID3=$(j3 "$BASE/auth/me" | jq -r .tenant.id)
  json -X PATCH "$BASE/admin/tenants/$TID3" -d '{"plan":"starter"}' >/dev/null
  code=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/services" -H "x-api-key: $KEY"); [ "$code" = 402 ] || fail "chave de API continuou no Essencial ($code)"
  echo "ok chave de API respeita o plano"
fi

# Google Agenda configurado pelo painel do admin, sem .env nem reinício
code=$(curl -s -o /dev/null -w '%{http_code}' -X PUT "$BASE/admin/google" -H "authorization: Bearer $TOK" -H "content-type: application/json" -d "{\"clientId\":\"nao-e-do-google\",\"clientSecret\":\"x\"}"); [ "$code" = 400 ] || fail "admin/google aceitou ID inválido ($code)"
json -X PUT "$BASE/admin/google" -d '{"clientId":"123-ci.apps.googleusercontent.com","clientSecret":"GOCSPX-ci-segredo"}' | jq -e .ok >/dev/null || fail "salvar Google"
G=$(json "$BASE/admin/google")
echo "$G" | jq -e '.configured and .source == "admin" and (.redirectUri | endswith("/api/google/callback"))' >/dev/null || fail "admin/google: $G"
echo "$G" | grep -q GOCSPX && fail "admin/google devolveu a chave secreta"
json "$BASE/google/status" | jq -e '.available == true' >/dev/null || fail "Google não ficou disponível sem reiniciar"
json -X DELETE "$BASE/admin/google" >/dev/null
json "$BASE/admin/google" | jq -e '.configured == (.source == "env")' >/dev/null || fail "remover Google"
echo "ok Google Agenda configurável pelo painel"

# assistente do primeiro acesso: sugestões, gravação de uma vez e o robô usando os dados reais
json "$BASE/onboarding" | jq -e '.openingHours | length > 0' >/dev/null || fail "sugestões do assistente"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/onboarding" -H "authorization: Bearer $TOK" -H 'content-type: application/json' \
  -d '{"openingHours":[{"weekday":1,"start":"18:00","end":"09:00"}],"services":[],"people":[]}')
[ "$code" = 400 ] || fail "assistente aceitou horário invertido ($code)"
R=$(json -X POST "$BASE/onboarding" -d '{"address":"Rua Smoke, 10 - Centro","openingHours":[{"weekday":1,"start":"09:00","end":"18:00"},{"weekday":2,"start":"09:00","end":"18:00"},{"weekday":3,"start":"09:00","end":"18:00"}],"services":[{"name":"Servico Smoke","durationMin":30,"priceCents":4500}],"people":["Pessoa Smoke"]}')
echo "$R" | jq -e '.ok and .vars.endereco == "Rua Smoke, 10 - Centro" and .vars.horario == "Segunda a quarta, das 9h às 18h"' >/dev/null || fail "assistente: $R"
json "$BASE/business/info" | jq -e '.vars.servicos | contains("*Servico Smoke*: R$")' >/dev/null || fail "lista de serviços do robô"
json "$BASE/onboarding" | jq -e '.done == true' >/dev/null || fail "assistente não ficou concluído"
echo "ok assistente do primeiro acesso e robô com os dados reais"

# a caixa de e-mails de teste (Mailpit) nunca aparece fora do desenvolvimento
curl -sf "$BASE/app-config" | jq -e '.devMailbox == null' >/dev/null || fail "app-config expôs a caixa de teste fora do desenvolvimento"
echo "ok caixa de e-mails de teste só no desenvolvimento"

curl -sf "$BASE/docs/json" | jq -e '.paths | length > 30' >/dev/null || fail swagger
echo "ok swagger"
echo "SMOKE OK"
