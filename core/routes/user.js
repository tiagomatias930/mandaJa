'use strict';

const crypto = require('node:crypto');
const config = require('../config');
const store = require('../store');
const { HttpError, requireUser, verifyPassword, hashPassword } = require('../auth');
const wipay = require('../wipay');
const notifications = require('../notifications');
const { publicUser } = require('./auth');
const { availableBalance, withdrawalAvailable } = require('../withdrawals');

function daysUntil(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = Date.UTC(y, m - 1, d);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}

function depositsOf(userId) {
  return store.state.deposits
    .filter((d) => d.userId === userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

module.exports = function registerUserRoutes(app) {
  app.get('/api/me', async (ctx) => {
    requireUser(ctx);
    const deposits = depositsOf(ctx.user.id);
    const accepted = deposits.filter((d) => d.status === 'accepted');
    const balance = availableBalance(ctx.user.id);
    const days = daysUntil(store.state.settings.withdrawalDate);

    return {
      body: {
        user: publicUser(ctx.user),
        balance,
        currency: 'AOA',
        preferences: { ...(ctx.user.preferences || { email: true, inApp: true }) },
        depositSchedule: { dayOfMonth: store.state.settings.depositDayOfMonth || store.state.settings.reminder.dayOfMonth },
        unreadNotifications: notifications.listFor(ctx.user.id).unread,
        stats: {
          totalDeposits: deposits.length,
          acceptedDeposits: accepted.length,
          lastDepositAt: accepted[0]?.statusDatetime || null,
        },
        withdrawal: {
          date: store.state.settings.withdrawalDate,
          method: 'Transferência bancária · WiPay',
          daysRemaining: days,
          available: withdrawalAvailable() && balance > 0,
          balance,
          label: days === null ? 'A definir' : days > 0 ? `Faltam ${days} dias` : days === 0 ? 'É hoje!' : 'Disponível',
        },
        recentDeposits: deposits.slice(0, 5).map((d) => ({
          id: d.id,
          referenceId: d.referenceId,
          amount: Number(d.amount),
          status: d.status,
          createdAt: d.createdAt,
          statusDatetime: d.statusDatetime,
          processor: d.processor,
        })),
      },
    };
  });

  app.get('/api/me/deposits', async (ctx) => {
    requireUser(ctx);
    return {
      body: {
        deposits: depositsOf(ctx.user.id).map((d) => ({
          id: d.id,
          referenceId: d.referenceId,
          amount: Number(d.amount),
          currency: d.currency || 'aoa',
          status: d.status,
          statusReason: d.statusReason,
          statusDatetime: d.statusDatetime,
          createdAt: d.createdAt,
          processor: d.processor,
        })),
      },
    };
  });

  app.post('/api/deposits', async (ctx) => {
    const user = requireUser(ctx);
    const rawAmount = Number(ctx.body.amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      throw new HttpError(400, 'Introduza um valor válido.', 'INVALID_AMOUNT');
    }
    if (rawAmount > 1000000) {
      throw new HttpError(400, 'O valor máximo por depósito é 1 000 000 AOA.', 'AMOUNT_TOO_LARGE');
    }
    const amount = Math.round(rawAmount * 100) / 100;
    const goalId = ctx.body.goalId ? String(ctx.body.goalId) : null;
    if (goalId && !store.state.goals.some((goal) => goal.id === goalId && goal.userId === user.id && goal.status === 'active')) {
      throw new HttpError(400, 'Meta de poupança inválida ou pausada.', 'INVALID_GOAL');
    }
    const referenceId = `MDJ-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const { checkoutUrl, mock } = await wipay.createPayment({
      amount,
      referenceId,
      customer: user.phone,
      successUrl: `${config.publicUrl}/?deposit=success`,
      failureUrl: `${config.publicUrl}/?deposit=failure`,
    });

    store.state.deposits.push({
      id: `dep_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      referenceId,
      userId: user.id,
      goalId,
      amount: String(amount),
      currency: 'aoa',
      customer: user.phone,
      status: 'pending',
      statusReason: null,
      statusDatetime: null,
      processor: null,
      wipayId: null,
      createdAt: new Date().toISOString(),
    });
    store.save();

    notifications.addNotification(user.id, {
      title: 'Depósito iniciado',
      body: `Pedido de ${amount.toLocaleString('pt-PT')} AOA enviado. Aguardamos a confirmação do pagamento.`,
      type: 'deposit',
      data: { referenceId },
    });

    return { status: 201, body: { checkoutUrl, referenceId, mock, amount } };
  });

  /* ---------------- Notificações ---------------- */
  app.get('/api/me/notifications', async (ctx) => {
    const user = requireUser(ctx);
    return { body: notifications.listFor(user.id) };
  });

  app.post('/api/me/notifications/read-all', async (ctx) => {
    const user = requireUser(ctx);
    return { body: { marked: notifications.markAllRead(user.id) } };
  });

  app.post('/api/me/notifications/:id/read', async (ctx) => {
    const user = requireUser(ctx);
    if (!notifications.markRead(user.id, ctx.params.id)) {
      throw new HttpError(404, 'Notificação não encontrada.', 'NOTIFICATION_NOT_FOUND');
    }
    return { body: { ok: true } };
  });

  /* ---------------- Perfil e preferências ---------------- */
  app.put('/api/me/profile', async (ctx) => {
    const user = requireUser(ctx);
    const name = String(ctx.body.name || '').trim();
    const phone = String(ctx.body.phone || '').trim();
    const email = String(ctx.body.email || '').trim().toLowerCase();

    if (name.length < 2 || name.length > 80) throw new HttpError(400, 'Nome inválido.', 'INVALID_NAME');
    if (!/^9\d{8}$/.test(phone)) throw new HttpError(400, 'O telemóvel deve ter 9 dígitos e começar por 9.', 'INVALID_PHONE');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Email inválido.', 'INVALID_EMAIL');
    if (store.state.users.some((u) => u.email === email && u.id !== user.id)) {
      throw new HttpError(409, 'Já existe uma conta com este email.', 'EMAIL_TAKEN');
    }

    user.name = name;
    user.phone = phone;
    user.email = email;
    store.save();
    return { body: { user: publicUser(user) } };
  });

  app.put('/api/me/preferences', async (ctx) => {
    const user = requireUser(ctx);
    if (typeof ctx.body.email === 'boolean') user.preferences.email = ctx.body.email;
    if (typeof ctx.body.inApp === 'boolean') user.preferences.inApp = ctx.body.inApp;
    store.save();
    return { body: { preferences: { ...user.preferences } } };
  });

  app.post('/api/me/password', async (ctx) => {
    const user = requireUser(ctx);
    const current = String(ctx.body.currentPassword || '');
    const next = String(ctx.body.newPassword || '');
    if (!verifyPassword(current, user.password)) {
      throw new HttpError(400, 'A palavra-passe actual está incorrecta.', 'WRONG_PASSWORD');
    }
    if (next.length < 6) {
      throw new HttpError(400, 'A nova palavra-passe deve ter pelo menos 6 caracteres.', 'INVALID_PASSWORD');
    }
    user.password = hashPassword(next);
    store.save();
    return { body: { ok: true } };
  });
};

module.exports.daysUntil = daysUntil;
