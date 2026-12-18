'use strict';

const store = require('../store');
const { HttpError } = require('../auth');
const wipay = require('../wipay');
const { applyResult, applyCashoutResult } = require('../payments');

module.exports = function registerWebhookRoutes(app) {
  // O corpo EM BRUTO é essencial: a assinatura HMAC é calculada sobre ele.
  app.post('/api/webhooks/wipay', async (ctx) => {
    const signature = ctx.req.headers.signature
      || ctx.req.headers['x-wipay-signature']
      || ctx.req.headers['x-signature'];
    const valid = await wipay.verifySignature(ctx.rawBody, signature);

    let payload;
    try { payload = JSON.parse(ctx.rawBody); }
    catch {
      if (!valid) throw new HttpError(401, 'Assinatura inválida.', 'INVALID_SIGNATURE');
      throw new HttpError(400, 'Payload inválido.', 'BAD_PAYLOAD');
    }

    const body = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
    const isCashout = store.state.withdrawals.some((item) =>
      (body.reference_id && item.cashoutReference === body.reference_id) ||
      (body.id && item.wipayId === body.id),
    );

    if (!valid) {
      console.warn('[webhook] assinatura inválida', {
        hasSignature: Boolean(signature),
        referenceId: body?.reference_id || null,
        id: body?.id || null,
      });
      if (!isCashout && body?.id && wipay.isConfigured()) {
        const verified = await wipay.getPaymentStatus(body.id).catch(() => null);
        if (verified && (!body.reference_id || !verified.reference_id || verified.reference_id === body.reference_id)) {
          const result = applyResult(verified);
          if (!result.found) throw new HttpError(404, 'Referência WiPay não encontrada.', 'TRANSACTION_NOT_FOUND');
          return { status: 200, body: { received: true, verifiedViaApi: true, duplicate: !!result.duplicate } };
        }
      }
      throw new HttpError(401, 'Assinatura inválida.', 'INVALID_SIGNATURE');
    }

    const result = isCashout ? applyCashoutResult(body) : applyResult(body);
    if (!result.found) throw new HttpError(404, 'Referência WiPay não encontrada.', 'TRANSACTION_NOT_FOUND');
    return { status: 200, body: { received: true, duplicate: !!result.duplicate } };
  });

};
