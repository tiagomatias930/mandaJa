'use strict';

const crypto = require('node:crypto');
const config = require('../config');
const store = require('../store');
const { HttpError, requireUser, verifyPassword, hashPassword, sessionCookieHeader } = require('../auth');
const wipay = require('../wipay');
const {
  DAILY_DEPOSIT_LIMIT,
  EKWANZA_QR_PATH,
  DEPOSIT_ENTITY,
  DEPOSIT_REFERENCE,
  DEPOSIT_METHOD_LABEL,
} = require('../constants');

const MAX_PROOF_BYTES = 3 * 1024 * 1024;
const ALLOWED_PROOF_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/pdf',
]);

function parseProofPayload(rawProof) {
  if (!rawProof || typeof rawProof !== 'object') return null;
  const dataUrl = String(rawProof.dataUrl || '').trim();
  const match = dataUrl.match(/^data:([a-zA-Z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    throw new HttpError(400, 'Formato de comprovativo inválido. Envie imagem (PNG, JPG, WEBP) ou PDF.', 'INVALID_PROOF');
  }
  const type = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!ALLOWED_PROOF_TYPES.has(type)) {
    throw new HttpError(400, 'Tipo de ficheiro não suportado. Use PNG, JPG, WEBP ou PDF.', 'INVALID_PROOF_TYPE');
  }
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || buffer.length > MAX_PROOF_BYTES) {
    throw new HttpError(400, 'O comprovativo deve ter no máximo 3 MB.', 'PROOF_TOO_LARGE');
  }
  const rawName = String(rawProof.name || 'comprovativo').trim().slice(0, 120);
  const name = rawName.replace(/[^\w.\- ()]/g, '_') || 'comprovativo';
  return {
    name,
    type,
    size: buffer.length,
    dataUrl: `data:${type};base64,${buffer.toString('base64')}`,
    uploadedAt: new Date().toISOString(),
  };
}

function publicDeposit(d) {
  const hasProof = Boolean(d.proof?.dataUrl);
  return {
    id: d.id,
    referenceId: d.referenceId,
    amount: Number(d.amount),
    currency: d.currency || 'aoa',
    status: d.status,
    statusReason: d.statusReason,
    statusDatetime: d.statusDatetime,
    createdAt: d.createdAt,
    processor: d.processor,
    paymentEntity: d.paymentEntity || DEPOSIT_ENTITY,
    paymentReference: d.paymentReference || DEPOSIT_REFERENCE,
    hasProof,
    proofName: hasProof ? (d.proof.name || 'comprovativo') : null,
    proofType: hasProof ? (d.proof.type || null) : null,
    proofUrl: hasProof ? `/api/deposits/${d.id}/proof` : null,
    proofDeleted: Boolean(d.proofDeletedAt),
  };
}
const { reconcilePendingDeposits, getDailyDepositUsage } = require('../payments');
const notifications = require('../notifications');
const { publicUser } = require('./auth');
const { availableBalance, withdrawalDateFor, withdrawalAvailable } = require('../withdrawals');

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
    await reconcilePendingDeposits(depositsOf(ctx.user.id), wipay);
    const deposits = depositsOf(ctx.user.id);
    const accepted = deposits.filter((d) => d.status === 'accepted');
    const balance = availableBalance(ctx.user.id);
    const depositLimit = getDailyDepositUsage(ctx.user.id, deposits);
    const withdrawalDate = withdrawalDateFor(ctx.user.id);
    const days = daysUntil(withdrawalDate);

    return {
      body: {
        user: publicUser(ctx.user),
        balance,
        currency: 'AOA',
        depositMethod: DEPOSIT_METHOD_LABEL,
        depositQrUrl: EKWANZA_QR_PATH,
        depositEntity: DEPOSIT_ENTITY,
        depositReference: DEPOSIT_REFERENCE,
        depositLimit,
        budgetAppUrl: config.budget.appUrl,
        preferences: { ...(ctx.user.preferences || { email: true, inApp: true }) },
        schedule: ctx.user.schedule || null,
        scheduleRequests: ctx.user.scheduleRequests || [],
        depositSchedule: { dayOfMonth: store.state.settings.depositDayOfMonth || store.state.settings.reminder.dayOfMonth },
        unreadNotifications: notifications.listFor(ctx.user.id).unread,
        stats: {
          totalDeposits: deposits.length,
          acceptedDeposits: accepted.length,
          lastDepositAt: accepted[0]?.statusDatetime || null,
        },
        withdrawal: {
          date: withdrawalDate,
          method: 'Transferência bancária · Manual',
          daysRemaining: days,
          available: withdrawalAvailable(ctx.user.id) && balance > 0,
          balance,
          label: days === null ? 'A definir' : days > 0 ? `Faltam ${days} dias` : days === 0 ? 'É hoje!' : 'Disponível',
        },
        recentDeposits: deposits.slice(0, 5).map(publicDeposit),
      },
    };
  });

  app.get('/api/me/deposits', async (ctx) => {
    requireUser(ctx);
    await reconcilePendingDeposits(depositsOf(ctx.user.id), wipay);
    return {
      body: {
        deposits: depositsOf(ctx.user.id).map(publicDeposit),
      },
    };
  });

  app.post('/api/me/deposits/sync', async (ctx) => {
    requireUser(ctx);
    const updated = await reconcilePendingDeposits(depositsOf(ctx.user.id), wipay, { limit: 25, cooldownMs: 0 });
    return {
      body: {
        updated,
        deposits: depositsOf(ctx.user.id).map(publicDeposit),
      },
    };
  });

  app.post('/api/deposits', async (ctx) => {
    const user = requireUser(ctx);
    const rawAmount = Number(ctx.body.amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      throw new HttpError(400, 'Introduza um valor válido.', 'INVALID_AMOUNT');
    }
    const amount = Math.round(rawAmount * 100) / 100;
    if (amount > DAILY_DEPOSIT_LIMIT) {
      throw new HttpError(
        400,
        `O limite diário de depósito é ${DAILY_DEPOSIT_LIMIT.toLocaleString('pt-PT')} AOA.`,
        'DAILY_LIMIT_EXCEEDED',
      );
    }
    const usage = getDailyDepositUsage(user.id, store.state.deposits);
    if (amount > usage.remaining) {
      const remainingLabel = usage.remaining.toLocaleString('pt-PT');
      throw new HttpError(
        400,
        usage.remaining <= 0
          ? `Atingiu o limite diário de depósito de ${DAILY_DEPOSIT_LIMIT.toLocaleString('pt-PT')} AOA. Tente novamente amanhã.`
          : `Este valor ultrapassa o limite diário disponível (${remainingLabel} AOA restantes hoje de ${DAILY_DEPOSIT_LIMIT.toLocaleString('pt-PT')} AOA).`,
        'DAILY_LIMIT_EXCEEDED',
      );
    }
    const goalId = ctx.body.goalId ? String(ctx.body.goalId) : null;
    if (goalId && !store.state.goals.some((goal) => goal.id === goalId && goal.userId === user.id && goal.status === 'active')) {
      throw new HttpError(400, 'Meta de poupança inválida ou pausada.', 'INVALID_GOAL');
    }
    const referenceId = `MDJ-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const budgetRef = ctx.body.budgetRef ? String(ctx.body.budgetRef).trim().slice(0, 80) : null;
    const budgetSource = ctx.body.source === 'orcamento' ? 'orcamento' : null;
    const rawReturnUrl = ctx.body.budgetReturnUrl ? String(ctx.body.budgetReturnUrl).trim() : '';
    const publicUrl = config.resolvePublicUrl(ctx.req);
    let safeReturnBase = null;
    if (rawReturnUrl && /^\/orcamento(\/|\?|$)/.test(rawReturnUrl)) {
      safeReturnBase = `${publicUrl}${rawReturnUrl}`;
    } else if (rawReturnUrl && /^https?:\/\//i.test(rawReturnUrl)) {
      safeReturnBase = rawReturnUrl;
    }

    const depositId = `dep_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    store.state.deposits.push({
      id: depositId,
      referenceId,
      userId: user.id,
      goalId,
      budgetRef,
      budgetSource,
      budgetReturnUrl: safeReturnBase,
      amount: String(amount),
      currency: 'aoa',
      customer: user.phone,
      method: 'e-kwanza-qr',
      qrCodeUrl: EKWANZA_QR_PATH,
      paymentEntity: DEPOSIT_ENTITY,
      paymentReference: DEPOSIT_REFERENCE,
      proof: null,
      status: 'pending',
      statusReason: null,
      statusDatetime: null,
      processor: 'e-kwanza',
      wipayId: null,
      createdAt: new Date().toISOString(),
    });
    store.save();

    const updatedUsage = getDailyDepositUsage(user.id, store.state.deposits);

    notifications.addNotification(user.id, {
      title: 'Depósito iniciado',
      body: `Pedido de ${amount.toLocaleString('pt-PT')} AOA registado (Entidade: ${DEPOSIT_ENTITY} · Ref.: ${DEPOSIT_REFERENCE}). Envie o comprovativo após pagar.`,
      type: 'deposit',
      data: { referenceId, entity: DEPOSIT_ENTITY, paymentReference: DEPOSIT_REFERENCE },
    });

    return {
      status: 201,
      body: {
        id: depositId,
        referenceId,
        amount,
        method: DEPOSIT_METHOD_LABEL,
        qrCodeUrl: EKWANZA_QR_PATH,
        entity: DEPOSIT_ENTITY,
        paymentReference: DEPOSIT_REFERENCE,
        status: 'pending',
        dailyLimit: updatedUsage.dailyLimit,
        dailyUsed: updatedUsage.used,
        dailyRemaining: updatedUsage.remaining,
      },
    };
  });

  app.post('/api/deposits/:id/proof', async (ctx) => {
    const user = requireUser(ctx);
    const deposit = store.state.deposits.find((entry) => entry.id === ctx.params.id || entry.referenceId === ctx.params.id);
    if (!deposit) throw new HttpError(404, 'Depósito não encontrado.', 'DEPOSIT_NOT_FOUND');
    if (deposit.userId !== user.id) {
      throw new HttpError(403, 'Sem permissão para alterar este depósito.', 'FORBIDDEN');
    }
    if (deposit.status !== 'pending') {
      throw new HttpError(409, 'Este depósito já foi finalizado.', 'DEPOSIT_ALREADY_REVIEWED');
    }
    const proof = parseProofPayload(ctx.body?.proof);
    if (!proof) {
      throw new HttpError(400, 'Seleccione o ficheiro do comprovativo (PNG, JPG, WEBP ou PDF).', 'PROOF_REQUIRED');
    }
    deposit.proof = proof;
    delete deposit.proofDeletedAt;
    store.save();

    const admins = store.state.users.filter((u) => (u.role === 'admin' || u.role === 'finance') && !u.blocked);
    for (const admin of admins) {
      notifications.addNotification(admin.id, {
        title: 'Novo comprovativo de depósito',
        body: `${user.name} enviou o comprovativo do depósito ${deposit.referenceId} (${Number(deposit.amount).toLocaleString('pt-PT')} AOA).`,
        type: 'deposit',
        data: { depositId: deposit.id, referenceId: deposit.referenceId },
        url: '/admin',
      });
    }

    return { body: { ok: true, deposit: publicDeposit(deposit) } };
  });

  app.get('/api/deposits/:id/proof', async (ctx) => {
    const user = requireUser(ctx);
    const deposit = store.state.deposits.find((entry) => entry.id === ctx.params.id || entry.referenceId === ctx.params.id);
    if (!deposit) throw new HttpError(404, 'Depósito não encontrado.', 'DEPOSIT_NOT_FOUND');
    const isAdmin = user.role === 'admin' || user.role === 'finance';
    if (!isAdmin && deposit.userId !== user.id) {
      throw new HttpError(403, 'Sem permissão para aceder a este comprovativo.', 'FORBIDDEN');
    }
    if (!deposit.proof?.dataUrl) {
      throw new HttpError(404, 'Comprovativo não encontrado ou já removido após confirmação.', 'PROOF_NOT_FOUND');
    }
    return {
      body: {
        proof: {
          name: deposit.proof.name || 'comprovativo',
          type: deposit.proof.type || 'application/octet-stream',
          size: deposit.proof.size || null,
          dataUrl: deposit.proof.dataUrl,
          uploadedAt: deposit.proof.uploadedAt || null,
        },
      },
    };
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
    const phone = String(ctx.body.phone || '').replace(/\s+/g, '');
    const email = String(ctx.body.email || '').trim().toLowerCase();

    if (name.length < 2 || name.length > 80) throw new HttpError(400, 'Nome inválido.', 'INVALID_NAME');
    if (!/^9\d{8}$/.test(phone)) throw new HttpError(400, 'O telemóvel deve ter 9 dígitos e começar por 9.', 'INVALID_PHONE');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Email inválido.', 'INVALID_EMAIL');
    if (store.state.users.some((u) => u.email === email && u.id !== user.id)) {
      throw new HttpError(409, 'Já existe uma conta com este email.', 'EMAIL_TAKEN');
    }
    if (store.state.users.some((u) => u.id !== user.id && String(u.phone || '').replace(/\s+/g, '') === phone)) {
      throw new HttpError(409, 'Já existe uma conta com este número de telefone.', 'PHONE_TAKEN');
    }

    user.name = name;
    user.phone = phone;
    user.email = email;
    store.save();
    return { body: { user: publicUser(user) } };
  });

  app.put('/api/me/preferences', async (ctx) => {
    const user = requireUser(ctx);
    // Older production records can have missing or partial preferences.
    // Normalise them here before applying an individual setting.
    user.preferences = {
      email: true,
      inApp: true,
      ...(user.preferences && typeof user.preferences === 'object' ? user.preferences : {}),
    };
    if (typeof ctx.body.email === 'boolean') user.preferences.email = ctx.body.email;
    if (typeof ctx.body.inApp === 'boolean') user.preferences.inApp = ctx.body.inApp;
    if (typeof ctx.body.navGuideSeen === 'boolean') user.preferences.navGuideSeen = ctx.body.navGuideSeen;
    store.save();
    return { body: { preferences: { ...user.preferences } } };
  });

  app.get('/api/me/schedule', async (ctx) => {
    const user = requireUser(ctx);
    return { body: { schedule: user.schedule || null, requests: user.scheduleRequests || [] } };
  });

  app.put('/api/me/schedule', async (ctx) => {
    const user = requireUser(ctx);
    const depositDayOfMonth = Number(ctx.body.depositDayOfMonth);
    const withdrawalDate = String(ctx.body.withdrawalDate || '');
    if (!Number.isInteger(depositDayOfMonth) || depositDayOfMonth < 1 || depositDayOfMonth > 31) {
      throw new HttpError(400, 'Escolha um dia de depósito entre 1 e 31.', 'INVALID_DEPOSIT_DAY');
    }
    const parsedWithdrawalDate = new Date(`${withdrawalDate}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(withdrawalDate) || Number.isNaN(parsedWithdrawalDate.getTime()) || parsedWithdrawalDate.toISOString().slice(0, 10) !== withdrawalDate) {
      throw new HttpError(400, 'Escolha uma data de levantamento válida.', 'INVALID_WITHDRAWAL_DATE');
    }
    const proposed = { depositDayOfMonth, withdrawalDate };
    if (!user.schedule) {
      user.schedule = { ...proposed, setAt: new Date().toISOString() };
      store.save();
      return { body: { schedule: user.schedule, firstSet: true } };
    }
    user.scheduleRequests ||= [];
    if (user.scheduleRequests.some((request) => request.status === 'pending')) {
      throw new HttpError(409, 'Já existe um pedido de alteração à espera de análise.', 'SCHEDULE_REQUEST_PENDING');
    }
    const request = {
      id: `ticket_${crypto.randomBytes(8).toString('hex')}`,
      type: 'schedule_change',
      userId: user.id,
      proposed,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    user.scheduleRequests.push(request);
    store.save();
    return { status: 201, body: { request, firstSet: false } };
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

  app.delete('/api/me/account', async (ctx) => {
    const user = requireUser(ctx);
    if (user.role === 'admin' || user.role === 'finance') {
      throw new HttpError(403, 'Contas administrativas não podem ser eliminadas por aqui.', 'FORBIDDEN');
    }
    const confirmation = String(ctx.body?.confirm || '').trim().toUpperCase();
    if (confirmation !== 'ELIMINAR') {
      throw new HttpError(400, 'Escreva ELIMINAR para confirmar a eliminação da sua conta.', 'CONFIRMATION_REQUIRED');
    }
    const balance = availableBalance(user.id);
    if (balance > 0) {
      throw new HttpError(409, 'Ainda tem saldo na sua carteira. Levante o saldo antes de eliminar a conta.', 'BALANCE_NOT_EMPTY');
    }
    const hasPendingWithdrawal = store.state.withdrawals.some(
      (w) => w.userId === user.id && ['pending', 'submitting', 'processing'].includes(w.status),
    );
    if (hasPendingWithdrawal) {
      throw new HttpError(409, 'Tem um pedido de levantamento em processamento. Aguarde a conclusão antes de eliminar a conta.', 'WITHDRAWAL_PENDING');
    }

    const now = new Date();
    const scheduled = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    user.blocked = true;
    user.deletionRequestedAt = now.toISOString();
    user.deletionScheduledAt = scheduled.toISOString();
    store.state.pushSubscriptions = (store.state.pushSubscriptions || []).filter((s) => s.userId !== user.id);
    store.save();

    return {
      headers: { 'Set-Cookie': sessionCookieHeader('', ctx.req, 0) },
      body: {
        ok: true,
        pendingDeletion: true,
        deletionRequestedAt: user.deletionRequestedAt,
        deletionScheduledAt: user.deletionScheduledAt,
      },
    };
  });
};

module.exports.daysUntil = daysUntil;
