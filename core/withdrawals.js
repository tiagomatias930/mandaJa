'use strict';

const store = require('./store');

const reservedStatuses = new Set(['approved', 'submitting', 'processing', 'paid', 'failed']);
const activeStatuses = new Set(['pending', 'submitting', 'processing', 'failed']);

function availableBalance(userId) {
  const deposits = store.state.deposits
    .filter((deposit) => deposit.userId === userId && deposit.status === 'accepted')
    .reduce((sum, deposit) => sum + Number(deposit.amount || 0), 0);
  const reserved = store.state.withdrawals
    .filter((withdrawal) => withdrawal.userId === userId && reservedStatuses.has(withdrawal.status))
    .reduce((sum, withdrawal) => sum + Number(withdrawal.amount || 0), 0);
  return Math.max(0, deposits - reserved);
}

function hasActiveWithdrawal(userId) {
  return store.state.withdrawals.some((withdrawal) => withdrawal.userId === userId && activeStatuses.has(withdrawal.status));
}

function luandaDate() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Luanda', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function withdrawalDateFor(userId) {
  const globalDate = store.state.settings.withdrawalDate;
  const userDate = userId ? store.state.users.find((user) => user.id === userId)?.schedule?.withdrawalDate : null;
  const dates = [globalDate, userDate].filter(Boolean).sort();
  return dates[dates.length - 1] || null;
}

function withdrawalAvailable(userId) {
  const date = withdrawalDateFor(userId);
  return Boolean(date) && luandaDate() >= date;
}

function normalizeAngolaIban(value) {
  const iban = String(value || '').replace(/\s+/g, '').toUpperCase();
  if (!/^AO06\d{21}$/.test(iban)) return null;
  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`;
  let remainder = 0;
  for (const char of rearranged) {
    const digits = char >= 'A' && char <= 'Z' ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of digits) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1 ? iban : null;
}

function maskIban(iban) {
  const normalized = String(iban || '').replace(/\s+/g, '').toUpperCase();
  return normalized.length >= 8 ? `${normalized.slice(0, 4)} ••••••••••••••••• ${normalized.slice(-4)}` : '';
}

module.exports = { availableBalance, hasActiveWithdrawal, luandaDate, withdrawalDateFor, withdrawalAvailable, normalizeAngolaIban, maskIban };
