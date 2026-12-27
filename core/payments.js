'use strict';

const store = require('./store');
const config = require('./config');
const notifications = require('./notifications');
const { DAILY_DEPOSIT_LIMIT } = require('./constants');

function getDailyDepositUsage(userId, deposits = store.state.deposits, now = new Date()) {
  const todayKey = now.toISOString().slice(0, 10);
  const used = deposits
    .filter((d) => d.userId === userId && d.status !== 'rejected' && String(d.createdAt || '').slice(0, 10) === todayKey)
    .reduce((sum, d) => sum + Number(d.amount || 0), 0);
  const roundedUsed = Math.round(used * 100) / 100;
  return {
    dailyLimit: DAILY_DEPOSIT_LIMIT,
    used: roundedUsed,
    remaining: Math.max(0, Math.round((DAILY_DEPOSIT_LIMIT - roundedUsed) * 100) / 100),
  };
}

function applyBudgetDepositResult(deposit, status) {
  if (!deposit?.budgetRef) return;
  store.state.budgetDepositIntents ||= [];
  const intent = store.state.budgetDepositIntents.find(
    (item) => item.budgetRef === deposit.budgetRef && item.userId === deposit.userId,
  );
  if (!intent) return;
  if (intent.status === 'accepted' || intent.status === 'rejected') {
    if (deposit.referenceId && !intent.mandaJaReferenceId) {
      intent.mandaJaReferenceId = deposit.referenceId;
    }
    return;
  }

  const confirmedAmount = Number(deposit.amount || intent.amount || 0);
  intent.status = status;
  intent.amount = confirmedAmount;
  intent.mandaJaReferenceId = deposit.referenceId || intent.mandaJaReferenceId || null;
  intent.confirmedAt = new Date().toISOString();

  if (status === 'accepted') {
    const user = store.state.users.find((u) => u.id === deposit.userId);
    if (user) {
      const profile = user.budgetProfile && typeof user.budgetProfile === 'object' ? user.budgetProfile : {};
      const micro = profile.microSavings && typeof profile.microSavings === 'object' ? profile.microSavings : {};
      const deducted = intent.source === 'micro_savings'
        ? Math.min(Number(micro.virtualBalance || 0), confirmedAmount)
        : 0;
      user.budgetProfile = {
        ...profile,
        microSavings: {
          ...micro,
          virtualBalance: Math.max(0, Math.round((Number(micro.virtualBalance || 0) - deducted) * 100) / 100),
          totalConverted: Math.round((Number(micro.totalConverted || 0) + confirmedAmount) * 100) / 100,
          updatedAt: new Date().toISOString(),
        },
      };

      store.state.budgets ||= [];
      store.state.budgetEntries ||= [];
      const savingsEnv = store.state.budgets.find(
        (env) => env.userId === user.id && env.type === 'savings' && env.status !== 'archived',
      );
      if (savingsEnv) {
        store.state.budgetEntries.push({
          id: `bgt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          userId: user.id,
          direction: 'expense',
          envelopeId: savingsEnv.id,
          amount: confirmedAmount,
          roundUpAmount: 0,
          month: intent.month || new Date().toISOString().slice(0, 7),
          note: `Poupança confirmada via MandaJá (${deposit.referenceId || intent.budgetRef})`,
          createdAt: new Date().toISOString(),
        });
      }
    }
  }
}

function notifyBudgetApp(deposit, status) {
  applyBudgetDepositResult(deposit, status);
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
    .filter((d) => d.status === 'pending' && d.processor !== 'e-kwanza' && d.method !== 'e-kwanza-qr' && (d.wipayId || d.referenceId))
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

module.exports = { applyResult, applyCashoutResult, reconcilePendingDeposits, getDailyDepositUsage };
