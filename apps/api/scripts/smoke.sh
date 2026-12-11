#!/usr/bin/env bash
# Teste de fumaça da API rodando (usado no CI). Requer: API em $BASE, seed aplicado, curl e jq.
set -euo pipefail
BASE=${BASE:-http://localhost:3000/api}
fail() { echo "FALHOU: $*" >&2; exit 1; }
json() { curl -sS -H "authorization: Bearer $TOK" -H 'content-type: application/json' "$@"; }

curl -sf "$BASE/health" | jq -e '.ok == true' >/dev/null || fail health
echo "ok health"

TOK=$(curl -sS -X POST "$BASE/auth/login" -H 'content-type: application/json' \
  -d '{"email":"admin@agendabot.local","password":"admin12345"}' | jq -r .accessToken)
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
jq -e '.messages[0].text | contains("Qual serviço")' <<<"$R" >/dev/null || fail "simulador: $R"
echo "ok simulador de fluxo"

json -X POST "$BASE/flows/validate" -d '{"source":"name: x\nstart: a\nnodes:\n  a: {type: message, text: oi, next: zzz}"}' \
  | jq -e '.ok == false and (.errors[0].path == "nodes.a.next")' >/dev/null || fail "validação de fluxo"
echo "ok validação de fluxo"

curl -sf "$BASE/docs/json" | jq -e '.paths | length > 30' >/dev/null || fail swagger
echo "ok swagger"
echo "SMOKE OK"
