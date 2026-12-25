'use strict';

const crypto = require('node:crypto');
const store = require('../../core/store');
const wipay = require('../../core/wipay');
const { HttpError, requireUser, requireAdmin } = require('../../core/auth');
const notifications = require('../../core/notifications');
const {
  availableBalance, hasActiveWithdrawal, withdrawalDateFor, withdrawalAvailable, normalizeAngolaIban, maskIban,
} = require('../../core/withdrawals');

const WITHDRAWAL_FEE_RATE = 0.01;

function publicWithdrawal(item) {
  const { iban, ...safe } = item;
  const gross = Number(safe.amount || 0);
  const feeAmount = safe.feeAmount !== undefined ? Number(safe.feeAmount) : Number((gross * WITHDRAWAL_FEE_RATE).toFixed(2));
  const netAmount = safe.netAmount !== undefined ? Number(safe.netAmount) : Number((gross - feeAmount).toFixed(2));
  return {
    ...safe,
    feeRate: safe.feeRate !== undefined ? Number(safe.feeRate) : WITHDRAWAL_FEE_RATE,
    feeAmount,
    netAmount,
    ibanMasked: item.ibanMasked || maskIban(iban) || null,
  };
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
    if (!withdrawalAvailable(user.id)) {
      throw new HttpError(403, `Os levantamentos estarão disponíveis a partir de ${withdrawalDateFor(user.id)}.`, 'WITHDRAWAL_NOT_OPEN');
    }
    const amount = Number(ctx.body.amount);
    const balance = availableBalance(user.id);
    if (!Number.isFinite(amount) || amount <= 0 || amount > balance) {
      throw new HttpError(400, 'O valor deve ser superior a zero e não pode exceder o saldo disponível.', 'INVALID_WITHDRAWAL_AMOUNT');
    }
    if (hasActiveWithdrawal(user.id)) {
      throw new HttpError(409, 'Já existe um pedido de levantamento em análise ou processamento.', 'WITHDRAWAL_PENDING');
    }
    const enteredIban = String(ctx.body.iban || '').trim();
    const iban = enteredIban ? normalizeAngolaIban(enteredIban) : user.withdrawalIban;
    if (!iban) throw new HttpError(400, 'Indique um IBAN angolano válido (AO06 seguido de 21 dígitos).', 'INVALID_IBAN');
    if (enteredIban) user.withdrawalIban = iban;

    const grossAmount = Number(amount.toFixed(2));
    const feeAmount = Number((grossAmount * WITHDRAWAL_FEE_RATE).toFixed(2));
    const netAmount = Number((grossAmount - feeAmount).toFixed(2));
    if (netAmount <= 0) {
      throw new HttpError(400, 'O valor líquido após a taxa de 1% deve ser superior a zero.', 'INVALID_WITHDRAWAL_AMOUNT');
    }

    const item = {
      id: `wd_${crypto.randomBytes(8).toString('hex')}`,
      userId: user.id,
      amount: grossAmount,
      feeRate: WITHDRAWAL_FEE_RATE,
      feeAmount,
      netAmount,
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
      item.reviewedByName = admin.name || admin.email || 'Admin';
      item.reviewedByRole = admin.role;
      delete item.iban;
      store.save();
      notifications.addNotification(item.userId, {
        title: 'Pedido de levantamento recusado',
        body: `${Number(item.amount).toLocaleString('pt-PT')} AOA. Motivo: ${reason}`,
        type: 'withdrawal', data: { withdrawalId: item.id, status: item.status }, url: '/application?screen=withdrawals',
      });
      return { body: { withdrawal: publicWithdrawal(item) } };
    }

    if (admin.role === 'finance') {
      const limit = Number(admin.approvalLimit || 0);
      if (limit > 0 && Number(item.amount) > limit) {
        throw new HttpError(
          403,
          `Este levantamento excede o seu limite de aprovação (${limit.toLocaleString('pt-PT')} AOA). Peça ao administrador principal.`,
          'APPROVAL_LIMIT_EXCEEDED',
        );
      }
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
    item.reviewedByName = admin.name || admin.email || 'Admin';
    item.reviewedByRole = admin.role;
    item.reviewedBy = admin.id;
    item.lastError = null;
    store.save();

    let result;
    const cashoutAmount = item.netAmount !== undefined
      ? Number(item.netAmount)
      : Number((Number(item.amount) * (1 - WITHDRAWAL_FEE_RATE)).toFixed(2));
    try {
      result = await wipay.createCashout({ amount: cashoutAmount, referenceId: item.cashoutReference, iban: item.iban });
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
          type: 'withdrawal', data: { withdrawalId: item.id, status: item.status }, url: '/application?screen=withdrawals',
        });
      }
      throw error instanceof HttpError ? error : new HttpError(502, 'Não foi possível contactar a WiPay.', 'WIPAY_CASHOUT_FAILED');
    }

    // O callback pode chegar antes de a resposta HTTP ser persistida.
    if (item.status === 'submitting') {
      item.status = 'processing';
      item.wipayId = result.id || null;
      item.ibanMasked = item.ibanMasked || maskIban(item.iban);
      delete item.iban;
      item.retryAfterUntil = null;
      store.save();
      notifications.addNotification(item.userId, {
        title: 'Levantamento enviado para processamento',
        body: `Pedido de ${Number(item.amount).toLocaleString('pt-PT')} AOA (taxa 1%: ${Number(item.feeAmount || 0).toLocaleString('pt-PT')} AOA · líquido a receber: ${cashoutAmount.toLocaleString('pt-PT')} AOA). Avisaremos quando o banco confirmar.`,
        type: 'withdrawal', data: { withdrawalId: item.id, status: item.status }, url: '/application?screen=withdrawals',
      });
    }

    return { body: { withdrawal: publicWithdrawal(item) } };
  });
};
