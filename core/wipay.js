'use strict';

const crypto = require('node:crypto');
const config = require('./config');
const { HttpError } = require('./auth');

const tokenCache = new Map();

async function getToken(scope) {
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

/**
 * Cria um pedido de pagamento. Devolve a URL do checkout alojado pela WiPay.
 * A resposta real é 303 com o header `location` — por isso os redirects
 * têm de estar desligados (redirect: 'manual').
 */
async function createPayment({ amount, referenceId, customer, successUrl, failureUrl }) {
  if (config.wipay.mock) {
    const params = new URLSearchParams({ ref: referenceId, amount: String(amount) });
    return {
      checkoutUrl: `${config.publicUrl}/demo-checkout.html?${params}`,
      mock: true,
    };
  }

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
      callback_url: `${config.publicUrl}/api/webhooks/wipay`,
    }),
  });

  if (response.status === 303 || (response.status >= 300 && response.status < 400)) {
    const location = response.headers.get('location');
    if (!location) throw new HttpError(502, 'A WiPay não devolveu o URL de pagamento.', 'WIPAY_NO_LOCATION');
    return { checkoutUrl: location, mock: false };
  }

  const detail = await response.text().catch(() => '');
  console.error('[wipay] falha ao criar pagamento', response.status, detail.slice(0, 300));
  if (response.status === 429) {
    throw new HttpError(429, 'Demasiados pedidos à WiPay. Tente novamente em instantes.', 'WIPAY_RATE_LIMIT');
  }
  throw new HttpError(502, 'Não foi possível iniciar o pagamento.', 'WIPAY_PAYMENT_FAILED');
}

async function createCashout({ amount, referenceId, iban }) {
  if (config.wipay.cashoutMock) {
    return { id: `mock_${referenceId}`, referenceId, status: 'requested', mock: true };
  }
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
    mock: false,
  };
}

/**
 * Verifica o cabeçalho `signature` do callback:
 * HexEncode(HMAC-SHA-256(signature access_token, raw HTTP body))
 */
async function verifySignature(rawBody, signatureHeader) {
  if (config.wipay.mock && config.wipay.cashoutMock) return true;
  if (!signatureHeader || typeof signatureHeader !== 'string') return false;

  const token = await getToken('signature');
  const expected = crypto.createHmac('sha256', token).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(expected.toLowerCase(), 'utf8');
  const b = Buffer.from(signatureHeader.toLowerCase(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { getToken, createPayment, createCashout, verifySignature };
