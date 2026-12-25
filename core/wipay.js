'use strict';

const crypto = require('node:crypto');
const config = require('./config');
const { HttpError } = require('./auth');

const tokenCache = new Map();

async function getToken(scope) {
  if (!config.wipay.clientId || !config.wipay.clientSecret) {
    throw new HttpError(503, 'A integração WiPay não está configurada no servidor.', 'WIPAY_NOT_CONFIGURED');
  }
  const cached = tokenCache.get(scope);
  if (cached && cached.expiresAt > Date.now() + 30_000) return cached.token;

  const response = await fetch(`${config.wipay.baseUrl}/v1/credentials/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      grant_type: 'client_credentials',
      client_id: config.wipay.clientId,
      client_secret: config.wipay.clientSecret,
      scope,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.error('[wipay] falha ao obter token', scope, response.status, detail.slice(0, 300));
    throw new HttpError(502, 'Não foi possível autenticar com a WiPay.', 'WIPAY_AUTH_FAILED');
  }

  const data = await response.json();
  tokenCache.set(scope, {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  });
  return data.access_token;
}

function isConfigured() {
  return Boolean(config.wipay.clientId && config.wipay.clientSecret);
}

/**
 * Cria um pedido de pagamento. Devolve a URL do checkout alojado pela WiPay.
 * A resposta real é 303 com o header `location` — por isso os redirects
 * têm de estar desligados (redirect: 'manual').
 */
async function createPayment({ amount, referenceId, customer, successUrl, failureUrl, callbackUrl }) {
  const token = await getToken('payment');
  const response = await fetch(`${config.wipay.baseUrl}/v1/hosts/payments`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      amount: String(amount),
      currency: 'aoa',
      customer: String(customer),
      reference_id: referenceId,
      success_url: successUrl,
      failure_url: failureUrl,
      callback_url: callbackUrl || `${config.publicUrl}/api/webhooks/wipay`,
    }),
  });

  if (response.status === 303 || (response.status >= 300 && response.status < 400)) {
    const location = response.headers.get('location');
    if (!location) throw new HttpError(502, 'A WiPay não devolveu o URL de pagamento.', 'WIPAY_NO_LOCATION');
    let wipayId = null;
    try {
      const parsed = new URL(location);
      wipayId = parsed.searchParams.get('id')
        || parsed.searchParams.get('payment_id')
        || parsed.searchParams.get('paymentId')
        || parsed.searchParams.get('transaction_id')
        || parsed.searchParams.get('uuid')
        || null;
      if (!wipayId) {
        const segments = parsed.pathname.split('/').filter(Boolean);
        const last = segments[segments.length - 1] || '';
        const GENERIC = new Set(['pay', 'payment', 'payments', 'checkout', 'host', 'hosts', 'confirm']);
        if (last.length >= 8 && !GENERIC.has(last.toLowerCase())) wipayId = last;
      }
    } catch { /* ignora URL malformada */ }
    if (!wipayId) {
      console.warn('[wipay] createPayment não encontrou wipayId no redirect:', location.slice(0, 180));
    }
    return { checkoutUrl: location, wipayId };
  }

  const detail = await response.text().catch(() => '');
  console.error('[wipay] falha ao criar pagamento', response.status, detail.slice(0, 300));
  if (response.status === 429) {
    throw new HttpError(429, 'Demasiados pedidos à WiPay. Tente novamente em instantes.', 'WIPAY_RATE_LIMIT');
  }
  throw new HttpError(502, 'Não foi possível iniciar o pagamento.', 'WIPAY_PAYMENT_FAILED');
}

async function createCashout({ amount, referenceId, iban }) {
  if (!config.publicUrl.startsWith('https://')) {
    throw new HttpError(400, 'Configure PUBLIC_URL com um endereço HTTPS público para receber a confirmação da WiPay.', 'WIPAY_CALLBACK_URL_REQUIRED');
  }

  const token = await getToken('payment');
  let response;
  try {
    response = await fetch(`${config.wipay.baseUrl}/v1/hosts/cashouts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        reference_id: referenceId,
        amount: Number(amount).toFixed(2),
        iban,
        callback_url: `${config.publicUrl}/api/webhooks/wipay`,
      }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    const unknown = new HttpError(502, 'A ligação à WiPay foi interrompida. O pedido pode ter sido aceite; aguarde a confirmação antes de tentar novamente.', 'WIPAY_CASHOUT_OUTCOME_UNKNOWN');
    unknown.cause = error;
    throw unknown;
  }

  const raw = await response.text().catch(() => '');
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { /* resposta sem JSON */ }
  if (response.status !== 202) {
    const errorCode = data.message || data.code || 'WIPAY_CASHOUT_REJECTED';
    console.error('[wipay] cashout recusado', response.status, String(errorCode).slice(0, 200));
    const error = new HttpError(502, `A WiPay não aceitou o levantamento (${String(errorCode).slice(0, 120)}).`, 'WIPAY_CASHOUT_REJECTED');
    error.wipayStatus = response.status;
    error.retryAfter = response.headers.get('retry-after') || data.retry_after || null;
    throw error;
  }
  return {
    id: data.id || null,
    referenceId: data.reference_id || referenceId,
    status: data.status || 'requested',
  };
}

function normalizePaymentPayload(raw, fallbackId = null) {
  const data = raw?.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
    ? raw.data
    : raw;
  if (!data || typeof data !== 'object') return null;

  const transactions = Array.isArray(data.transactions) ? data.transactions : [];
  const latestTx = transactions.length
    ? [...transactions].sort((a, b) => {
      const ta = Date.parse(a?.status_datetime || a?.updated_at || a?.created_at || 0) || 0;
      const tb = Date.parse(b?.status_datetime || b?.updated_at || b?.created_at || 0) || 0;
      return tb - ta;
    })[0]
    : null;

  const parentStatus = String(data.status || '').trim().toLowerCase();
  const txStatus = String(latestTx?.status || '').trim().toLowerCase();
  const PENDING_STATES = new Set(['', 'pending', 'requested', 'created', 'processing', 'open', 'waiting', 'in_progress']);
  const resolvedStatus = (!PENDING_STATES.has(parentStatus) ? parentStatus : null)
    || (!PENDING_STATES.has(txStatus) ? txStatus : null)
    || parentStatus
    || txStatus
    || null;

  return {
    id: data.id || fallbackId,
    reference_id: data.reference_id || data.referenceId || latestTx?.reference_id || null,
    status: resolvedStatus,
    amount: data.amount || latestTx?.amount || null,
    status_reason: data.status_reason || latestTx?.status_reason || data.reason || latestTx?.reason || null,
    status_datetime: data.status_datetime || latestTx?.status_datetime || null,
    processor: data.processor || latestTx?.processor || null,
  };
}

async function getPaymentStatus(wipayId) {
  if (!wipayId || !isConfigured()) return null;
  const token = await getToken('payment');
  const response = await fetch(`${config.wipay.baseUrl}/v1/hosts/payments/${encodeURIComponent(wipayId)}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.warn('[wipay] getPaymentStatus falhou', wipayId, response.status, detail.slice(0, 200));
    return null;
  }
  const raw = await response.json().catch(() => null);
  return normalizePaymentPayload(raw, wipayId);
}

async function getPaymentStatusByReference(referenceId) {
  if (!referenceId || !isConfigured()) return null;
  const token = await getToken('payment');
  const url = `${config.wipay.baseUrl}/v1/hosts/payments?reference_id=${encodeURIComponent(referenceId)}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.warn('[wipay] getPaymentStatusByReference falhou', referenceId, response.status, detail.slice(0, 200));
    return null;
  }
  const raw = await response.json().catch(() => null);
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : Array.isArray(raw?.items) ? raw.items : null;
  const match = list
    ? list.find((item) => (item?.reference_id || item?.referenceId) === referenceId) || null
    : raw;
  return normalizePaymentPayload(match, null);
}

/**
 * Verifica o cabeçalho `signature` do callback:
 * HexEncode(HMAC-SHA-256(client_secret | signature access_token, raw HTTP body))
 */
async function verifySignature(rawBody, signatureHeader) {
  if (!signatureHeader || typeof signatureHeader !== 'string') return false;
  const received = Buffer.from(signatureHeader.trim().toLowerCase(), 'utf8');
  const matches = (secret) => {
    if (!secret) return false;
    const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
    const expectedBuf = Buffer.from(expected.toLowerCase(), 'utf8');
    return expectedBuf.length === received.length && crypto.timingSafeEqual(expectedBuf, received);
  };

  if (matches(config.wipay.clientSecret)) return true;
  const cached = tokenCache.get('signature');
  if (cached?.token && matches(cached.token)) return true;

  const token = await getToken('signature');
  return matches(token);
}

module.exports = { isConfigured, getToken, createPayment, getPaymentStatus, getPaymentStatusByReference, createCashout, verifySignature };
