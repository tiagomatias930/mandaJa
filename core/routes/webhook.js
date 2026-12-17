'use strict';

const store = require('../store');
const { HttpError } = require('../auth');
const wipay = require('../wipay');
const { applyResult, applyCashoutResult } = require('../payments');

module.exports = function registerWebhookRoutes(app) {
  // O corpo EM BRUTO é essencial: a assinatura HMAC é calculada sobre ele.
  app.post('/api/webhooks/wipay', async (ctx) => {
    const signature = ctx.req.headers.signature || ctx.req.headers['x-wipay-signature'];
    const valid = await wipay.verifySignature(ctx.rawBody, signature);
    if (!valid) {
      throw new HttpError(401, 'Assinatura inválida.', 'INVALID_SIGNATURE');
    }

    let payload;
    try { payload = JSON.parse(ctx.rawBody); }
    catch { throw new HttpError(400, 'Payload inválido.', 'BAD_PAYLOAD'); }

    const isCashout = store.state.withdrawals.some((item) =>
      (payload.reference_id && item.cashoutReference === payload.reference_id) ||
      (payload.id && item.wipayId === payload.id),
    );
    const result = isCashout ? applyCashoutResult(payload) : applyResult(payload);
    if (!result.found) throw new HttpError(404, 'Referência WiPay não encontrada.', 'TRANSACTION_NOT_FOUND');
    return { status: 200, body: { received: true, duplicate: !!result.duplicate } };
  });

};
