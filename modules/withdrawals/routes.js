'use strict';

const crypto = require('node:crypto');
const store = require('../../core/store');
const wipay = require('../../core/wipay');
const { applyCashoutResult } = require('../../core/payments');
const { HttpError, requireUser, requireAdmin } = require('../../core/auth');
const notifications = require('../../core/notifications');
const {
  availableBalance, hasActiveWithdrawal, withdrawalAvailable, normalizeAngolaIban, maskIban,
} = require('../../core/withdrawals');

function publicWithdrawal(item) {
  const { iban, ...safe } = item;
  return { ...safe, ibanMasked: item.ibanMasked || maskIban(iban) || null };
}

module.exports = function registerWithdrawalRoutes(app) {
  app.get('/api/me/withdrawals', async (ctx) => {
    const user = requireUser(ctx);
    return {
      body: {
        withdrawals: store.state.withdrawals
          .filter((item) => item.userId === user.id)
          .map(publicWithdrawal),
      },
    };
  });

  app.post('/api/me/withdrawals', async (ctx) => {
    const user = requireUser(ctx);
    if (!withdrawalAvailable()) {
      throw new HttpError(403, `Os levantamentos estarão disponíveis a partir de ${store.state.settings.withdrawalDate}.`, 'WITHDRAWAL_NOT_OPEN');
    }
    const amount = Number(ctx.body.amount);
    const balance = availableBalance(user.id);
    if (!Number.isFinite(amount) || amount <= 0 || amount > balance) {
      throw new HttpError(400, 'O valor deve ser superior a zero e não pode exceder o saldo disponível.', 'INVALID_WITHDRAWAL_AMOUNT');
    }
    if (hasActiveWithdrawal(user.id)) {
      throw new HttpError(409, 'Já existe um pedido de levantamento em análise ou processamento.', 'WITHDRAWAL_PENDING');
    }
    const iban = normalizeAngolaIban(ctx.body.iban);
    if (!iban) throw new HttpError(400, 'Indique um IBAN angolano válido (AO06 seguido de 21 dígitos).', 'INVALID_IBAN');

    const item = {
      id: `wd_${crypto.randomBytes(8).toString('hex')}`,
      userId: user.id,
      amount: Number(amount.toFixed(2)),
      method: 'WiPay · transferência bancária',
      iban,
      ibanMasked: maskIban(iban),
      status: 'pending',
      reason: null,
      statusReason: null,
      createdAt: new Date().toISOString(),
      reviewedAt: null,
      reviewedBy: null,
      cashoutReference: null,
      wipayId: null,
    };
    store.state.withdrawals.push(item);
    store.save();
    return { status: 201, body: { withdrawal: publicWithdrawal(item) } };
  });

  app.get('/api/admin/withdrawals', async (ctx) => {
    requireAdmin(ctx);
    return {
      body: {
        withdrawals: [...store.state.withdrawals]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((item) => ({
            ...publicWithdrawal(item),
            userName: store.state.users.find((user) => user.id === item.userId)?.name || '—',
            lastError: item.lastError || null,
          })),
      },
    };
  });

  app.patch('/api/admin/withdrawals/:id', async (ctx) => {
    const admin = requireAdmin(ctx);
    const item = store.state.withdrawals.find((entry) => entry.id === ctx.params.id);
    if (!item) throw new HttpError(404, 'Pedido de levantamento não encontrado.', 'WITHDRAWAL_NOT_FOUND');
    if (item.status !== 'pending') throw new HttpError(409, 'Este pedido já está em análise ou foi concluído.', 'WITHDRAWAL_ALREADY_REVIEWED');

    const decision = String(ctx.body.status || '');
    const reason = String(ctx.body.reason || '').trim();
    if (!['approved', 'rejected'].includes(decision)) throw new HttpError(400, 'A decisão deve ser aprovar ou negar.', 'INVALID_DECISION');
    if (reason.length < 10 || reason.length > 500) throw new HttpError(400, 'Explique a decisão em pelo menos 10 caracteres.', 'REASON_REQUIRED');

    if (decision === 'rejected') {
      item.status = 'rejected';
      item.reason = reason;
      item.reviewedAt = new Date().toISOString();
      item.reviewedBy = admin.id;
      delete item.iban;
      store.save();
      notifications.addNotification(item.userId, {
        title: 'Pedido de levantamento recusado',
        body: `${Number(item.amount).toLocaleString('pt-PT')} AOA. Motivo: ${reason}`,
        type: 'withdrawal', data: { withdrawalId: item.id, status: item.status }, url: '/?screen=withdrawals',
      });
      return { body: { withdrawal: publicWithdrawal(item) } };
    }

    if (Number(item.amount) > availableBalance(item.userId)) {
      throw new HttpError(409, 'O saldo disponível já não cobre este pedido.', 'INSUFFICIENT_BALANCE');
    }
    if (!item.iban) throw new HttpError(400, 'O IBAN deste pedido já não está disponível. Peça ao utilizador para submeter um novo pedido.', 'IBAN_NOT_AVAILABLE');
    if (item.retryAfterUntil && Date.now() < Date.parse(item.retryAfterUntil)) {
      throw new HttpError(429, `Aguarde até ${new Date(item.retryAfterUntil).toLocaleTimeString('pt-PT')} antes de tentar novamente.`, 'WIPAY_RETRY_LATER');
    }

    item.cashoutReference = item.cashoutReference || `MDJ-CO-${Date.now()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    item.status = 'submitting';
    item.reason = reason;
    item.reviewedAt = new Date().toISOString();
    item.reviewedBy = admin.id;
    item.lastError = null;
    store.save();

    let result;
    try {
      result = await wipay.createCashout({ amount: item.amount, referenceId: item.cashoutReference, iban: item.iban });
    } catch (error) {
      item.lastError = error.message;
      if (error.code === 'WIPAY_CASHOUT_OUTCOME_UNKNOWN') {
        // A WiPay pode ter aceite o pedido. Mantém-se bloqueado até chegar callback.
        item.status = 'submitting';
        item.ibanMasked = item.ibanMasked || maskIban(item.iban);
        delete item.iban;
      } else {
        item.status = 'pending';
        if (error.wipayStatus === 429) {
          const retrySeconds = Math.max(1, Number(error.retryAfter) || 1);
          item.retryAfterUntil = new Date(Date.now() + retrySeconds * 1000).toISOString();
        } else {
          item.cashoutReference = null;
          item.retryAfterUntil = null;
        }
      }
      store.save();
      if (error.code === 'WIPAY_CASHOUT_OUTCOME_UNKNOWN') {
        notifications.addNotification(item.userId, {
          title: 'A confirmar o estado do levantamento',
          body: 'A ligação à WiPay foi interrompida. Não submeta outro pedido; estamos a aguardar a confirmação do primeiro.',
          type: 'withdrawal', data: { withdrawalId: item.id, status: item.status }, url: '/?screen=withdrawals',
        });
      }
      throw error instanceof HttpError ? error : new HttpError(502, 'Não foi possível contactar a WiPay.', 'WIPAY_CASHOUT_FAILED');
    }

    // O callback pode chegar antes de a resposta HTTP ser persistida.
    if (item.status === 'submitting') {
      item.status = 'processing';
      item.wipayId = result.id || null;
      item.ibanMasked = item.ibanMasked || maskIban(item.iban);
      item.cashoutMock = result.mock;
      delete item.iban;
      item.retryAfterUntil = null;
      store.save();
      notifications.addNotification(item.userId, {
        title: 'Levantamento enviado para processamento',
        body: `${Number(item.amount).toLocaleString('pt-PT')} AOA. A WiPay recebeu o pedido; avisaremos quando o banco confirmar o pagamento.`,
        type: 'withdrawal', data: { withdrawalId: item.id, status: item.status }, url: '/?screen=withdrawals',
      });
      if (result.mock) {
        const callback = { reference_id: item.cashoutReference, id: item.wipayId, amount: Number(item.amount).toFixed(2), status: 'accepted', status_reason: '2000' };
        setTimeout(() => {
          store.withRequest(() => applyCashoutResult(callback)).catch((error) => {
            console.error('[levantamentos] falha no callback simulado:', error.message);
          });
        }, 1000).unref?.();
      }
    }

    return { body: { withdrawal: publicWithdrawal(item), mock: result.mock } };
  });
};
