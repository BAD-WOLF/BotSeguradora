#!/usr/bin/env node
/**
 * Efí Bank de mentira, para os testes de ponta a ponta (CI e local). Só node:http, sem dependências.
 * Fala o mesmo "idioma" das APIs usadas pelo sistema:
 *
 *   API Cobranças: POST /v1/authorize, POST /v1/charge/one-step, GET /v1/charge/:id, GET /v1/charges,
 *                  PUT /v1/charge/:id/cancel, PUT /v1/charge/:id/settle, GET /v1/notification/:token
 *   API Pix:       POST /oauth/token, PUT|GET|PATCH /v2/cobv/:txid, PUT /v2/webhook/:chave
 *
 * E tem controles só de teste, que imitam o cliente pagando e o banco avisando:
 *   POST /_test/pay/:referencia  -> marca paga e manda o aviso (Pix: JSON em <webhook>/pix; boleto: notification=<token>)
 *   POST /_test/clone/:charge    -> cópia de um boleto com o mesmo custom_id (cobrança que o sistema não conhece)
 *   POST /_test/drop-next        -> a próxima criação (boleto ou Pix) é feita, mas a resposta se perde (conexão cai)
 *                                   { "count": 2 } derruba as duas próximas; { "reject": true } recusa sem criar (HTTP 500)
 *   GET  /_test/state            -> tudo o que foi recebido
 *
 * Uso: node scripts/fake-efi.mjs [porta]   (padrão 4010)
 * Aponte o sistema com EFI_PIX_URL=http://localhost:4010 e EFI_CHARGES_URL=http://localhost:4010
 */
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

const port = Number(process.argv[2] ?? process.env.FAKE_EFI_PORT ?? 4010);
const CLIENT_ID = process.env.FAKE_EFI_CLIENT_ID ?? 'Client_Id_teste';
const CLIENT_SECRET = process.env.FAKE_EFI_CLIENT_SECRET ?? 'Client_Secret_teste';

const state = { charges: new Map(), cobv: new Map(), notifications: new Map(), webhooks: new Map(), tokens: new Set(), calls: [] };
let nextCharge = 100000;
/** quantas criações ainda vão "perder a resposta" e se a próxima é recusada sem criar */
const chaos = { drop: 0, reject: false };

/** a cobrança foi criada, mas a conexão cai antes da resposta (o que um timeout parece para quem chamou) */
function dropOrReject(res) {
  if (chaos.reject) {
    chaos.reject = false;
    send(res, 500, { error: 'internal_error', error_description: 'Erro interno (teste)' });
    return 'rejected';
  }
  if (chaos.drop > 0) {
    chaos.drop--;
    res.socket?.destroy();
    return 'dropped';
  }
  return null;
}

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

const readBody = (req) =>
  new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });

const bearer = (req) => state.tokens.has(String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''));

function basicOk(req) {
  const [user, pass] = Buffer.from(String(req.headers.authorization ?? '').replace(/^Basic\s+/i, ''), 'base64').toString().split(':');
  return user === CLIENT_ID && pass === CLIENT_SECRET;
}

function issueToken(res, scope) {
  const t = randomBytes(16).toString('hex');
  state.tokens.add(t);
  send(res, 200, { access_token: t, token_type: 'Bearer', expires_in: 3600, scope });
}

const pixCode = (ref, cents) => `00020101021226830014BR.GOV.BCB.PIX2561qrpix-h.bpp.com.br/v2/cobv/${ref}5204000053039865406${(cents / 100).toFixed(2)}5802BR5912SEMPRABERTO6009SAO PAULO62070503***6304ABCD`;

async function post(url, body, form = false) {
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: form ? new URLSearchParams(body).toString() : JSON.stringify(body),
    });
    return r.status;
  } catch (e) {
    return String(e.message);
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const p = url.pathname;
  const m = req.method ?? 'GET';
  state.calls.push(`${m} ${p}`);
  const body = ['POST', 'PUT', 'PATCH'].includes(m) ? await readBody(req) : {};
  let g;

  // ---------- autenticação ----------
  if (m === 'POST' && p === '/v1/authorize') return basicOk(req) ? issueToken(res, 'charge') : send(res, 401, { error: 'invalid_client', error_description: 'Credenciais inválidas' });
  if (m === 'POST' && p === '/oauth/token') return basicOk(req) ? issueToken(res, 'cob.write cob.read cobv.write cobv.read pix.read webhook.write webhook.read') : send(res, 401, { error: 'invalid_client', error_description: 'Credenciais inválidas' });

  if (p.startsWith('/v1/') || p.startsWith('/v2/')) {
    if (!bearer(req)) return send(res, 401, { error: 'unauthorized', error_description: 'token inválido' });
  }

  // ---------- boleto (API Cobranças) ----------
  if (m === 'POST' && p === '/v1/charge/one-step') {
    if (chaos.reject) return dropOrReject(res);
    const id = nextCharge++;
    const total = (body.items ?? []).reduce((a, i) => a + Number(i.value) * Number(i.amount ?? 1), 0);
    const customer = body.payment?.banking_billet?.customer ?? {};
    if (!customer.name && !customer.juridical_person) return send(res, 400, { code: 3500034, error: 'validation_error', error_description: { property: '/payment/banking_billet/customer/name', message: 'Nome obrigatório' } });
    const c = {
      charge_id: id,
      status: 'waiting',
      total,
      custom_id: body.metadata?.custom_id,
      notification_url: body.metadata?.notification_url,
      barcode: `00190.00009 0${id}.000000 00000.000000 1 0000000${String(total).padStart(5, '0')}`,
      pix: { qrcode: pixCode(`B${id}`, total), qrcode_image: 'data:image/svg+xml;base64,' },
      link: `https://download.gerencianet.com.br/fake/${id}`,
      pdf: { charge: `https://download.gerencianet.com.br/fake/${id}.pdf` },
      expire_at: body.payment?.banking_billet?.expire_at,
      created_at: new Date().toISOString().replace('T', ' ').slice(0, 19),
    };
    state.charges.set(String(id), c);
    if (dropOrReject(res)) return;
    return send(res, 200, { code: 200, data: { ...c, payment: 'banking_billet' } });
  }
  // listagem (beta na Efí): charge_type, begin_date e end_date obrigatórios
  if (m === 'GET' && p === '/v1/charges') {
    const q = url.searchParams;
    if (!q.get('charge_type') || !q.get('begin_date') || !q.get('end_date')) return send(res, 400, { error: 'validation_error', error_description: 'charge_type, begin_date e end_date são obrigatórios' });
    const list = [...state.charges.values()].filter((c) => !q.get('custom_id') || c.custom_id === q.get('custom_id'));
    return send(res, 200, {
      code: 200,
      data: list.map((c) => ({ id: c.charge_id, total: c.total, status: c.status, custom_id: c.custom_id, created_at: c.created_at, payment: { payment_method: 'banking_billet', banking_billet: { barcode: c.barcode, link: c.link, pdf: c.pdf, pix: c.pix } } })),
    });
  }
  if ((g = p.match(/^\/v1\/charge\/(\d+)$/)) && m === 'GET') {
    const c = state.charges.get(g[1]);
    return c ? send(res, 200, { code: 200, data: { ...c, payment: { banking_billet: { barcode: c.barcode, link: c.link, pix: c.pix } } } }) : send(res, 404, { code: 3500010, error: 'not_found', error_description: 'Cobrança não encontrada' });
  }
  if ((g = p.match(/^\/v1\/charge\/(\d+)\/(cancel|settle)$/)) && m === 'PUT') {
    const c = state.charges.get(g[1]);
    if (!c) return send(res, 404, { error: 'not_found', error_description: 'Cobrança não encontrada' });
    c.status = g[2] === 'cancel' ? 'canceled' : 'settled';
    return send(res, 200, { code: 200 });
  }
  if ((g = p.match(/^\/v1\/notification\/([^/]+)$/)) && m === 'GET') {
    return send(res, 200, { code: 200, data: state.notifications.get(g[1]) ?? [] });
  }

  // ---------- Pix com vencimento (API Pix) ----------
  if ((g = p.match(/^\/v2\/cobv\/([A-Za-z0-9]{26,35})$/))) {
    const txid = g[1];
    if (m === 'PUT') {
      if (chaos.reject) return dropOrReject(res);
      if (state.cobv.has(txid)) return send(res, 400, { nome: 'txid_duplicado', mensagem: 'Campo txid informado já foi utilizado em outra cobrança' });
      if (!body.chave) return send(res, 400, { nome: 'valor_invalido', mensagem: 'Chave Pix obrigatória' });
      const cents = Math.round(Number(body.valor?.original ?? 0) * 100);
      const c = { txid, status: 'ATIVA', calendario: body.calendario, devedor: body.devedor, valor: body.valor, chave: body.chave, pixCopiaECola: pixCode(txid, cents), cents };
      state.cobv.set(txid, c);
      if (dropOrReject(res)) return;
      return send(res, 201, c);
    }
    const c = state.cobv.get(txid);
    if (!c) return send(res, 404, { nome: 'cobranca_nao_encontrada', mensagem: 'Nenhuma cobrança encontrada para o txid informado' });
    if (m === 'GET') return send(res, 200, c);
    if (m === 'PATCH') {
      if (body.status) c.status = body.status;
      return send(res, 200, c);
    }
  }
  if ((g = p.match(/^\/v2\/webhook\/(.+)$/))) {
    const key = decodeURIComponent(g[1]);
    if (m === 'PUT') {
      state.webhooks.set(key, body.webhookUrl);
      return send(res, 200, { webhookUrl: body.webhookUrl });
    }
    if (m === 'GET') return state.webhooks.has(key) ? send(res, 200, { webhookUrl: state.webhooks.get(key), chave: key }) : send(res, 404, { nome: 'webhook_nao_encontrado', mensagem: 'Webhook não encontrado' });
  }

  // ---------- controles de teste ----------
  // uma cobrança "órfã": cópia de um boleto (mesmo custom_id) que o sistema nunca recebeu de volta
  if ((g = p.match(/^\/_test\/clone\/(\d+)$/)) && m === 'POST') {
    const c = state.charges.get(g[1]);
    if (!c) return send(res, 404, { error: 'not_found' });
    const id = nextCharge++;
    const copy = { ...c, charge_id: id, status: 'waiting', barcode: c.barcode.replace(String(c.charge_id), String(id)) };
    state.charges.set(String(id), copy);
    return send(res, 200, { charge_id: id });
  }
  if (m === 'POST' && p === '/_test/drop-next') {
    if (body.reject) chaos.reject = true;
    else chaos.drop += Number(body.count ?? 1);
    return send(res, 200, chaos);
  }
  if (m === 'GET' && p === '/_test/state') {
    return send(res, 200, { charges: [...state.charges.values()], cobv: [...state.cobv.values()], webhooks: Object.fromEntries(state.webhooks), calls: state.calls.slice(-200) });
  }
  if ((g = p.match(/^\/_test\/pay\/([A-Za-z0-9]+)$/)) && m === 'POST') {
    const ref = g[1];
    const cobv = state.cobv.get(ref);
    if (cobv) {
      cobv.status = 'CONCLUIDA';
      cobv.pix = [{ endToEndId: `E${randomBytes(12).toString('hex')}`, txid: ref, valor: (cobv.cents / 100).toFixed(2), horario: new Date().toISOString() }];
      const hook = state.webhooks.get(cobv.chave) ?? body.webhookUrl;
      const delivered = hook ? await post(`${hook}/pix`, { pix: cobv.pix }) : 'sem webhook registrado';
      return send(res, 200, { paid: 'pix', delivered });
    }
    const c = state.charges.get(ref);
    if (c) {
      c.status = 'paid';
      const tok = randomBytes(12).toString('hex');
      state.notifications.set(tok, [
        { id: 1, type: 'charge', custom_id: c.custom_id, status: { current: 'waiting', previous: null }, identifiers: { charge_id: c.charge_id } },
        { id: 2, type: 'charge', custom_id: c.custom_id, status: { current: 'paid', previous: 'waiting' }, identifiers: { charge_id: c.charge_id }, value: c.total },
      ]);
      const delivered = c.notification_url ? await post(c.notification_url, { notification: tok }, true) : 'sem notification_url';
      return send(res, 200, { paid: 'boleto', delivered });
    }
    return send(res, 404, { error: 'referência desconhecida' });
  }

  send(res, 404, { error: 'not_found', error_description: `rota ${m} ${p} não existe na Efí de teste` });
}).listen(port, '0.0.0.0', () => console.log(`Efí de teste ouvindo em http://localhost:${port}`));
