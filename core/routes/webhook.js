'use strict';

const config = require('../config');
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

  // Apenas para desenvolvimento: simula o callback da WiPay.
  app.post('/api/demo/callback', async (ctx) => {
    const referenceId = ctx.body.referenceId || ctx.body.reference_id;
    if (!referenceId) throw new HttpError(400, 'Referência em falta.', 'MISSING_REFERENCE');

    const withdrawal = store.state.withdrawals.find((item) => item.cashoutReference === referenceId);
    if (withdrawal) {
      if (!config.wipay.cashoutMock) throw new HttpError(404, 'Não encontrado.', 'NOT_FOUND');
      const status = ['accepted', 'rejected', 'failed'].includes(ctx.body.status) ? ctx.body.status : 'accepted';
      const result = applyCashoutResult({
        reference_id: referenceId, id: withdrawal.wipayId, amount: withdrawal.amount,
        status, status_reason: status === 'accepted' ? '2000' : status === 'rejected' ? '3000' : '5000',
      });
      return { body: { ok: true, found: result.found, status } };
    }

    if (!config.wipay.mock) throw new HttpError(404, 'Não encontrado.', 'NOT_FOUND');
    const status = ctx.body.status === 'accepted' ? 'accepted' : 'rejected';

    const result = applyResult({ reference_id: referenceId, status, status_reason: '2000' });
    return { body: { ok: true, found: result.found, status } };
  });
};
