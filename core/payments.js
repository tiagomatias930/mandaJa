'use strict';

const store = require('./store');
const config = require('./config');
const notifications = require('./notifications');

function notifyBudgetApp(deposit, status) {
  if (!deposit?.budgetRef) return;
  let targetBase = config.budget.appUrl;
  if (deposit.budgetReturnUrl) {
    try {
      targetBase = new URL(deposit.budgetReturnUrl).origin;
    } catch {
      targetBase = config.budget.appUrl;
    }
  }
  const url = `${targetBase.replace(/\/+$/, '')}/api/integrations/mandaja/deposit-callback`;
  fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-mandaja-secret': config.budget.secret,
    },
    body: JSON.stringify({
      budgetRef: deposit.budgetRef,
      referenceId: deposit.referenceId,
      amount: Number(deposit.amount || 0),
      status,
    }),
  }).catch((err) => {
    console.warn('[budget-callback] falha ao notificar MandaJa-Orcamento', deposit.budgetRef, err?.message || err);
  });
}

const TERMINAL_REJECTED_STATUSES = new Set([
  'rejected', 'failed', 'cancelled', 'canceled', 'expired',
  'declined', 'refused', 'denied', 'timeout', 'timed_out', 'error', 'aborted', 'reversed',
]);
const syncCooldown = new Map();

function applyResult(rawPayload) {
  const payload = rawPayload?.data && typeof rawPayload.data === 'object' ? rawPayload.data : rawPayload;
  const referenceId = payload?.reference_id || payload?.referenceId;
  const wipayId = payload?.id;
  const rawStatus = String(payload?.status || '').toLowerCase();
  if (rawStatus !== 'accepted' && !TERMINAL_REJECTED_STATUSES.has(rawStatus)) {
    return { found: true, pending: true };
  }
  const status = rawStatus === 'accepted' ? 'accepted' : 'rejected';

  const deposit = store.state.deposits.find(
    (d) => (referenceId && d.referenceId === referenceId) || (wipayId && d.wipayId === wipayId),
  );

  if (!deposit) {
    console.warn('[callback] depósito não encontrado', referenceId, wipayId);
    return { found: false };
  }

  // Idempotência: callbacks ou reconciliações podem chegar várias vezes.
  if (['accepted', 'rejected'].includes(deposit.status)) {
    if (wipayId && !deposit.wipayId) {
      deposit.wipayId = wipayId;
      store.save();
    }
    return { found: true, duplicate: true, deposit };
  }

  deposit.status = status;
  deposit.statusReason = payload.status_reason || payload.statusReason || deposit.statusReason || null;
  deposit.statusDatetime = payload.status_datetime || payload.statusDatetime || new Date().toISOString();
  deposit.processor = payload.processor || deposit.processor || null;
  if (wipayId) deposit.wipayId = wipayId;
  if (payload.amount) deposit.amount = String(payload.amount);
  if (status === 'accepted' && deposit.goalId) {
    const goal = store.state.goals.find((item) => item.id === deposit.goalId && item.userId === deposit.userId);
    if (goal) goal.savedAmount = Math.min(Number(goal.targetAmount), Number(goal.savedAmount || 0) + Number(deposit.amount || 0));
  }
  store.save();

  const amount = Number(deposit.amount || 0).toLocaleString('pt-PT');
  notifications.addNotification(deposit.userId, {
    title: status === 'accepted' ? 'Depósito confirmado' : 'Pagamento não concluído',
    body: status === 'accepted'
      ? `${amount} AOA foram creditados na sua poupança.`
      : 'O seu pagamento não foi concluído. Pode tentar novamente.',
    type: status === 'accepted' ? 'deposit' : 'alert',
    data: { referenceId: deposit.referenceId, budgetRef: deposit.budgetRef || undefined },
  });

  if (deposit.budgetRef) {
    notifyBudgetApp(deposit, status);
  }

  return { found: true, duplicate: false, deposit };
}

function applyCashoutResult(payload) {
  const referenceId = payload.reference_id || payload.referenceId;
  const cashoutId = payload.id;
  const withdrawal = store.state.withdrawals.find((item) =>
    (referenceId && item.cashoutReference === referenceId) || (cashoutId && item.wipayId === cashoutId),
  );
  if (!withdrawal) return { found: false };

  if (['paid', 'rejected', 'failed'].includes(withdrawal.status) &&
      ((cashoutId && withdrawal.wipayId === cashoutId) || (referenceId && withdrawal.cashoutReference === referenceId))) {
    return { found: true, duplicate: true, withdrawal };
  }
  if (!['accepted', 'rejected', 'failed'].includes(payload.status)) return { found: false };

  withdrawal.status = payload.status === 'accepted' ? 'paid' : payload.status;
  withdrawal.wipayId = cashoutId || withdrawal.wipayId || null;
  withdrawal.statusReason = payload.status_reason || null;
  withdrawal.statusDatetime = payload.status_datetime || new Date().toISOString();
  withdrawal.ibanMasked = payload.iban || withdrawal.ibanMasked || null;
  delete withdrawal.iban;
  store.save();

  const paid = withdrawal.status === 'paid';
  notifications.addNotification(withdrawal.userId, {
    title: paid ? 'Levantamento pago' : withdrawal.status === 'rejected' ? 'Levantamento recusado pelo banco' : 'Levantamento com falha',
    body: paid
      ? `${Number(withdrawal.amount).toLocaleString('pt-PT')} AOA foram enviados para a sua conta bancária.`
      : 'A WiPay não concluiu o levantamento. O valor continua na sua carteira; contacte o suporte antes de submeter outro pedido.',
    type: 'withdrawal',
    data: { withdrawalId: withdrawal.id, status: withdrawal.status },
    url: '/application?screen=withdrawals',
  });
  return { found: true, duplicate: false, withdrawal };
}

async function reconcilePendingDeposits(deposits, wipayClient, { limit = 15, cooldownMs = 10_000 } = {}) {
  if (!wipayClient?.isConfigured?.()) return 0;
  const now = Date.now();
  const candidates = deposits
    .filter((d) => d.status === 'pending' && (d.wipayId || d.referenceId))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .filter((d) => cooldownMs <= 0 || now - (syncCooldown.get(d.id) || 0) >= cooldownMs)
    .slice(0, limit);

  let updated = 0;
  for (const deposit of candidates) {
    syncCooldown.set(deposit.id, now);
    try {
      const remote = deposit.wipayId && typeof wipayClient.getPaymentStatus === 'function'
        ? await wipayClient.getPaymentStatus(deposit.wipayId)
        : typeof wipayClient.getPaymentStatusByReference === 'function'
          ? await wipayClient.getPaymentStatusByReference(deposit.referenceId)
          : null;
      if (!remote) continue;
      if (remote.id && !deposit.wipayId) {
        deposit.wipayId = remote.id;
        store.save();
      }
      if (!remote.status) continue;
      const result = applyResult({ ...remote, reference_id: remote.reference_id || deposit.referenceId });
      if (result.found && !result.duplicate && !result.pending) {
        updated++;
        console.info('[wipay] depósito reconciliado', deposit.referenceId, '→', result.deposit?.status);
      }
    } catch (error) {
      console.warn('[wipay] falha ao reconciliar depósito pendente', deposit.referenceId, error?.message || error);
    }
  }
  return updated;
}

module.exports = { applyResult, applyCashoutResult, reconcilePendingDeposits };
