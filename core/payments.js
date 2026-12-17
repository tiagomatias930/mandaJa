'use strict';

const store = require('./store');
const notifications = require('./notifications');

function applyResult(payload) {
  const referenceId = payload.reference_id || payload.referenceId;
  const wipayId = payload.id;
  const status = payload.status === 'accepted' ? 'accepted' : 'rejected';

  const deposit = store.state.deposits.find(
    (d) => (referenceId && d.referenceId === referenceId) || (wipayId && d.wipayId === wipayId),
  );

  if (!deposit) {
    console.warn('[callback] depósito não encontrado', referenceId, wipayId);
    return { found: false };
  }

  // Idempotência: callbacks podem chegar várias vezes (retries da WiPay).
  if (['accepted', 'rejected'].includes(deposit.status) && wipayId && deposit.wipayId === wipayId) {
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
    data: { referenceId: deposit.referenceId },
  });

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
    url: '/?screen=withdrawals',
  });
  return { found: true, duplicate: false, withdrawal };
}

module.exports = { applyResult, applyCashoutResult };
