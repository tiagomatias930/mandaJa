'use strict';

const crypto = require('node:crypto');
const store = require('../store');
const { HttpError, requireAdmin, requireSuperAdmin, hashPassword } = require('../auth');
const notifications = require('../notifications');
const push = require('../push');
const wipay = require('../wipay');
const { reconcilePendingDeposits, applyResult } = require('../payments');
const { daysUntil } = require('./user');
const { publicUser } = require('./auth');
const { availableBalance } = require('../withdrawals');

function balanceOf(userId) {
  return availableBalance(userId);
}

module.exports = function registerAdminRoutes(app) {
  app.get('/api/admin/kpis', async (ctx) => {
    requireAdmin(ctx);
    await reconcilePendingDeposits(store.state.deposits, wipay);
    const users = store.state.users.filter((u) => u.role === 'user');
    const deposits = store.state.deposits;
    const accepted = deposits.filter((d) => d.status === 'accepted');
    const pending = deposits.filter((d) => d.status === 'pending');
    const rejected = deposits.filter((d) => d.status === 'rejected');
    const paidOut = store.state.withdrawals.filter((w) => ['approved', 'submitting', 'processing', 'paid', 'failed'].includes(w.status))
      .reduce((sum, w) => sum + Number(w.amount || 0), 0);
    const totalSaved = accepted.reduce((s, d) => s + Number(d.amount || 0), 0) - paidOut;
    const now = new Date();
    const monthPrefix = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const monthSaved = accepted
      .filter((d) => String(d.statusDatetime || d.createdAt).startsWith(monthPrefix))
      .reduce((s, d) => s + Number(d.amount || 0), 0);
    const finalized = accepted.length + rejected.length;

    return {
      body: {
        users: {
          total: users.length,
          active: users.filter((u) => !u.blocked).length,
          blocked: users.filter((u) => u.blocked).length,
          withDeposits: new Set(accepted.map((d) => d.userId)).size,
        },
        deposits: {
          total: deposits.length,
          accepted: accepted.length,
          pending: pending.length,
          rejected: rejected.length,
          conversion: finalized ? Math.round((accepted.length / finalized) * 100) : 0,
        },
        money: {
          totalSaved,
          monthSaved,
          averageDeposit: accepted.length ? Math.round(totalSaved / accepted.length) : 0,
        },
        withdrawal: {
          date: store.state.settings.withdrawalDate,
          method: 'Transferência bancária · Manual',
          daysRemaining: daysUntil(store.state.settings.withdrawalDate),
          accessBlocked: !!store.state.settings.accessBlocked,
        },
        recentDeposits: [...deposits]
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
          .slice(0, 6)
          .map((d) => ({
            id: d.id,
            referenceId: d.referenceId,
            amount: Number(d.amount),
            status: d.status,
            createdAt: d.createdAt,
            userName: store.state.users.find((u) => u.id === d.userId)?.name || '—',
          })),
      },
    };
  });

  app.get('/api/admin/users', async (ctx) => {
    requireAdmin(ctx);
    return {
      body: {
        users: store.state.users.map((u) => ({
          ...publicUser(u),
          balance: balanceOf(u.id),
          depositsCount: store.state.deposits.filter((d) => d.userId === u.id).length,
        })).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
      },
    };
  });

  app.get('/api/admin/schedule-tickets', async (ctx) => {
    requireAdmin(ctx);
    const tickets = store.state.users.flatMap((user) => (user.scheduleRequests || []).map((request) => ({
      ...request,
      userName: user.name,
      userEmail: user.email,
      currentSchedule: user.schedule || null,
    }))).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return { body: { tickets } };
  });

  app.patch('/api/admin/schedule-tickets/:id', async (ctx) => {
    requireAdmin(ctx);
    const { status } = ctx.body;
    if (!['approved', 'rejected'].includes(status)) throw new HttpError(400, 'Decisão inválida.', 'INVALID_TICKET_DECISION');
    const user = store.state.users.find((item) => (item.scheduleRequests || []).some((ticket) => ticket.id === ctx.params.id));
    const ticket = user?.scheduleRequests.find((item) => item.id === ctx.params.id);
    if (!ticket) throw new HttpError(404, 'Pedido não encontrado.', 'TICKET_NOT_FOUND');
    if (ticket.status !== 'pending') throw new HttpError(409, 'Este pedido já foi analisado.', 'TICKET_ALREADY_REVIEWED');
    ticket.status = status;
    ticket.reviewedAt = new Date().toISOString();
    ticket.reviewNote = String(ctx.body.note || '').trim().slice(0, 300);
    if (status === 'approved') user.schedule = { ...ticket.proposed, setAt: ticket.reviewedAt };
    store.save();
    const approved = status === 'approved';
    notifications.addNotification(user.id, {
      title: approved ? 'Pedido de calendário aprovado' : 'Pedido de calendário recusado',
      body: approved
        ? `O seu calendário foi actualizado: depósito no dia ${ticket.proposed.depositDayOfMonth} e levantamento a ${ticket.proposed.withdrawalDate}.`
        : `O seu pedido de alteração do calendário foi recusado.${ticket.reviewNote ? ` Motivo: ${ticket.reviewNote}` : ''}`,
      type: 'system',
      data: { ticketId: ticket.id, decision: status },
    });
    return { body: { ticket } };
  });

  app.patch('/api/admin/users/:id/block', async (ctx) => {
    const admin = requireAdmin(ctx);
    const user = store.state.users.find((u) => u.id === ctx.params.id);
    if (!user) throw new HttpError(404, 'Utilizador não encontrado.', 'USER_NOT_FOUND');
    if (user.id === admin.id) throw new HttpError(400, 'Não pode bloquear a sua própria conta.', 'CANNOT_BLOCK_SELF');

    user.blocked = !!ctx.body.blocked;
    if (!user.blocked) {
      delete user.deletionRequestedAt;
      delete user.deletionScheduledAt;
    }
    store.save();
    return { body: { user: publicUser(user) } };
  });

  app.delete('/api/admin/users/:id', async (ctx) => {
    const admin = requireAdmin(ctx);
    const user = store.state.users.find((u) => u.id === ctx.params.id);
    if (!user) throw new HttpError(404, 'Utilizador não encontrado.', 'USER_NOT_FOUND');
    if (user.id === admin.id || user.role === 'admin' || user.role === 'finance') {
      throw new HttpError(403, 'Esta conta não pode ser eliminada por aqui.', 'FORBIDDEN');
    }
    if (!user.deletionScheduledAt) {
      throw new HttpError(409, 'Este utilizador não pediu eliminação de conta.', 'DELETION_NOT_REQUESTED');
    }
    const remainingMs = Date.parse(user.deletionScheduledAt) - Date.now();
    if (remainingMs > 0) {
      const remainingDays = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
      throw new HttpError(409, `A conta está no período de bloqueio de 7 dias. Faltam ${remainingDays} dia(s) para eliminar definitivamente.`, 'DELETION_GRACE_PERIOD');
    }

    const uid = user.id;
    store.state.users = store.state.users.filter((u) => u.id !== uid);
    store.state.pushSubscriptions = (store.state.pushSubscriptions || []).filter((s) => s.userId !== uid);
    store.state.notifications = (store.state.notifications || []).filter((n) => n.userId !== uid);
    if (Array.isArray(store.state.goals)) {
      store.state.goals = store.state.goals.filter((g) => g.userId !== uid);
    }
    store.save();
    return { body: { ok: true, deletedUserId: uid } };
  });

  app.get('/api/admin/deposits', async (ctx) => {
    requireAdmin(ctx);
    await reconcilePendingDeposits(store.state.deposits, wipay);
    return {
      body: {
        deposits: [...store.state.deposits]
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
          .map((d) => {
            const { proof, ...safe } = d;
            const hasProof = Boolean(proof?.dataUrl);
            return {
              ...safe,
              amount: Number(d.amount),
              userName: store.state.users.find((u) => u.id === d.userId)?.name || '—',
              hasProof,
              proofName: hasProof ? (proof.name || 'comprovativo') : null,
              proofType: hasProof ? (proof.type || null) : null,
              proofUrl: hasProof ? `/api/deposits/${d.id}/proof` : null,
              proofDeleted: Boolean(d.proofDeletedAt),
            };
          }),
      },
    };
  });

  app.patch('/api/admin/deposits/:id', async (ctx) => {
    requireAdmin(ctx);
    const deposit = store.state.deposits.find((d) => d.id === ctx.params.id || d.referenceId === ctx.params.id);
    if (!deposit) throw new HttpError(404, 'Depósito não encontrado.', 'DEPOSIT_NOT_FOUND');
    if (deposit.status !== 'pending') {
      throw new HttpError(409, 'Este depósito já foi finalizado.', 'DEPOSIT_ALREADY_REVIEWED');
    }
    const status = String(ctx.body?.status || '').toLowerCase();
    if (!['accepted', 'rejected'].includes(status)) {
      throw new HttpError(400, 'Estado inválido. Use accepted ou rejected.', 'INVALID_STATUS');
    }
    const reason = String(ctx.body?.reason || '').trim().slice(0, 300)
      || (status === 'accepted' ? 'Confirmado com comprovativo (Entidade/Referência)' : 'Pagamento não identificado');
    const result = applyResult({
      reference_id: deposit.referenceId,
      status,
      processor: deposit.processor || 'e-kwanza',
      status_reason: reason,
      status_datetime: new Date().toISOString(),
    });
    if (!result.found) throw new HttpError(404, 'Depósito não encontrado.', 'DEPOSIT_NOT_FOUND');
    if (status === 'accepted' && result.deposit.proof) {
      delete result.deposit.proof;
      result.deposit.proofDeletedAt = new Date().toISOString();
      store.save();
    }
    const { proof, ...safeDeposit } = result.deposit;
    const hasProof = Boolean(proof?.dataUrl);
    return {
      body: {
        deposit: {
          ...safeDeposit,
          amount: Number(result.deposit.amount),
          userName: store.state.users.find((u) => u.id === result.deposit.userId)?.name || '—',
          hasProof,
          proofName: hasProof ? (proof.name || 'comprovativo') : null,
          proofType: hasProof ? (proof.type || null) : null,
          proofUrl: hasProof ? `/api/deposits/${result.deposit.id}/proof` : null,
          proofDeleted: Boolean(result.deposit.proofDeletedAt),
        },
      },
    };
  });

  app.get('/api/admin/settings', async (ctx) => {
    requireAdmin(ctx);
    return { body: { settings: { ...store.state.settings, withdrawalMethod: 'Transferência bancária · Manual' } } };
  });

  app.put('/api/admin/settings', async (ctx) => {
    requireAdmin(ctx);
    const { withdrawalDate, depositDayOfMonth, accessBlocked } = ctx.body;
    const previousDate = store.state.settings.withdrawalDate;
    const previousDepositDay = Number(store.state.settings.depositDayOfMonth || store.state.settings.reminder.dayOfMonth || 1);

    if (withdrawalDate !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(withdrawalDate)) ||
          Number.isNaN(new Date(`${withdrawalDate}T00:00:00Z`).getTime())) {
        throw new HttpError(400, 'Data de levantamento inválida.', 'INVALID_DATE');
      }
      store.state.settings.withdrawalDate = withdrawalDate;
      if (withdrawalDate !== previousDate) store.state.settings.withdrawalAvailabilityNoticeSentFor = null;
    }
    if (depositDayOfMonth !== undefined) {
      const day = Number(depositDayOfMonth);
      if (!Number.isInteger(day) || day < 1 || day > 31) {
        throw new HttpError(400, 'O dia do depósito deve estar entre 1 e 31.', 'INVALID_DEPOSIT_DAY');
      }
      store.state.settings.depositDayOfMonth = day;
      store.state.settings.reminder.dayOfMonth = day;
      if (day !== previousDepositDay) store.state.settings.reminder.lastSentMonth = null;
    }
    if (accessBlocked !== undefined) {
      store.state.settings.accessBlocked = !!accessBlocked;
    }
    store.state.settings.updatedAt = new Date().toISOString();
    store.save();

    const dateChanged = withdrawalDate !== undefined && withdrawalDate !== previousDate;
    const depositDayChanged = depositDayOfMonth !== undefined && Number(depositDayOfMonth) !== previousDepositDay;
    if (depositDayChanged) {
      notifications.notifyAll({
        title: 'Dia de depósito actualizado',
        body: `O dia mensal para fazer o depósito é agora ${store.state.settings.depositDayOfMonth}.`,
        type: 'system',
      });
    }
    if (dateChanged) {
      notifications.notifyAll({
        title: 'Levantamento actualizado',
        body: `Nova data de levantamento: ${store.state.settings.withdrawalDate}. Os pedidos serão pagos manualmente pelo administrador com comprovativo.`,
        type: 'system',
      });
    }

    return { body: { settings: { ...store.state.settings } } };
  });

  /* ---------------- Lembretes e notificações ---------------- */
  app.get('/api/admin/notifications', async (ctx) => {
    requireAdmin(ctx);
    return {
      body: {
        settings: { ...store.state.settings.reminder },
        log: store.state.notificationLog.slice(0, 50),
        stats: notifications.stats(),
        push: push.pushStats(),
      },
    };
  });

  app.put('/api/admin/notifications/settings', async (ctx) => {
    requireAdmin(ctx);
    const reminder = store.state.settings.reminder;
    const { enabled, dayOfMonth, time, subject, message } = ctx.body;

    if (enabled !== undefined) reminder.enabled = !!enabled;
    if (dayOfMonth !== undefined) {
      const day = Number(dayOfMonth);
      if (!Number.isInteger(day) || day < 1 || day > 31) {
        throw new HttpError(400, 'O dia deve estar entre 1 e 31.', 'INVALID_DAY');
      }
      const previousDay = Number(store.state.settings.depositDayOfMonth || reminder.dayOfMonth || 1);
      reminder.dayOfMonth = day;
      store.state.settings.depositDayOfMonth = day;
      if (day !== previousDay) reminder.lastSentMonth = null;
    }
    if (time !== undefined) {
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(time))) {
        throw new HttpError(400, 'A hora deve estar no formato 09:00.', 'INVALID_TIME');
      }
      reminder.time = time;
    }
    if (subject !== undefined) {
      const value = String(subject).trim();
      if (value.length < 2 || value.length > 120) throw new HttpError(400, 'Assunto inválido.', 'INVALID_SUBJECT');
      reminder.subject = value;
    }
    if (message !== undefined) {
      const value = String(message).trim();
      if (value.length < 10 || value.length > 1000) throw new HttpError(400, 'Mensagem inválida.', 'INVALID_MESSAGE');
      reminder.message = value;
    }
    store.state.settings.updatedAt = new Date().toISOString();
    store.save();
    return { body: { settings: { ...reminder }, stats: notifications.stats() } };
  });

  app.post('/api/admin/notifications/send', async (ctx) => {
    requireAdmin(ctx);
    const result = await notifications.sendReminder({ manual: true });
    return { body: result };
  });

  app.post('/api/admin/notifications/push', async (ctx) => {
    const admin = requireAdmin(ctx);
    const title = String(ctx.body?.title || '').trim();
    const message = String(ctx.body?.body || ctx.body?.message || '').trim();
    const rawUrl = String(ctx.body?.url || '/application').trim();
    const url = rawUrl.startsWith('/') && !rawUrl.startsWith('//') ? rawUrl : '/application';

    if (title.length < 2 || title.length > 100) {
      throw new HttpError(400, 'O título deve ter entre 2 e 100 caracteres.', 'INVALID_PUSH_TITLE');
    }
    if (message.length < 2 || message.length > 500) {
      throw new HttpError(400, 'O conteúdo deve ter entre 2 e 500 caracteres.', 'INVALID_PUSH_BODY');
    }

    const recipients = store.state.users.filter((u) => u.role === 'user' && !u.blocked);
    const sentAt = new Date().toISOString();
    const tag = `mandaja-broadcast-${Date.now()}`;

    for (const user of recipients) {
      store.state.notifications.unshift({
        id: `ntf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        userId: user.id,
        title,
        body: message,
        type: 'info',
        read: false,
        createdAt: sentAt,
      });
    }
    if (store.state.notifications.length > 5000) {
      store.state.notifications.length = 5000;
    }

    const pushResult = await push.broadcastPush(
      { title, body: message, url, tag, sentAt },
      { userIds: recipients.map((u) => u.id) },
    );

    store.state.notificationLog.unshift({
      id: `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      channel: 'push',
      manual: true,
      recipientName: `Todos os utilizadores (${recipients.length})`,
      recipientEmail: `${pushResult.sent} dispositivo(s) push`,
      subject: title,
      status: pushResult.configured ? (pushResult.sent > 0 || pushResult.totalSubscriptions === 0 ? 'sent' : 'failed') : 'in_app_only',
      error: !pushResult.configured
        ? 'Chaves VAPID não configuradas; notificação entregue apenas dentro da app.'
        : (pushResult.failed > 0 ? `${pushResult.failed} falha(s) de envio.` : null),
      sentBy: admin.email,
      createdAt: sentAt,
    });
    if (store.state.notificationLog.length > 200) {
      store.state.notificationLog.length = 200;
    }
    store.save();

    return {
      body: {
        ok: true,
        inAppCreated: recipients.length,
        push: pushResult,
      },
    };
  });

  app.get('/api/admin/operators', async (ctx) => {
    requireSuperAdmin(ctx);
    const operators = store.state.users
      .filter((u) => u.role === 'admin' || u.role === 'finance')
      .map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        phone: u.phone || '',
        role: u.role,
        approvalLimit: u.role === 'finance' ? Number(u.approvalLimit || 0) : null,
        blocked: Boolean(u.blocked),
        createdAt: u.createdAt,
      }));
    return { body: { operators } };
  });

  app.post('/api/admin/operators', async (ctx) => {
    requireSuperAdmin(ctx);
    const name = String(ctx.body?.name || '').trim();
    const email = String(ctx.body?.email || '').trim().toLowerCase();
    const phone = String(ctx.body?.phone || '').trim();
    const password = String(ctx.body?.password || '');
    const approvalLimit = Number(ctx.body?.approvalLimit ?? 50000);

    if (name.length < 2 || name.length > 80) throw new HttpError(400, 'Indique um nome válido.', 'INVALID_NAME');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Indique um e-mail válido.', 'INVALID_EMAIL');
    if (password.length < 8) throw new HttpError(400, 'A palavra-passe deve ter pelo menos 8 caracteres.', 'WEAK_PASSWORD');
    if (!Number.isFinite(approvalLimit) || approvalLimit < 0 || approvalLimit > 1_000_000_000) {
      throw new HttpError(400, 'O limite de aprovação é inválido.', 'INVALID_APPROVAL_LIMIT');
    }
    if (store.state.users.some((u) => u.email.toLowerCase() === email)) {
      throw new HttpError(409, 'Já existe uma conta com este e-mail.', 'EMAIL_IN_USE');
    }

    const operator = {
      id: `usr_op_${crypto.randomBytes(6).toString('hex')}`,
      name,
      email,
      phone: phone || '900000000',
      password: hashPassword(password),
      role: 'finance',
      approvalLimit: Math.round(approvalLimit * 100) / 100,
      blocked: false,
      emailVerified: true,
      preferences: { email: true, inApp: true },
      createdAt: new Date().toISOString(),
    };
    store.state.users.push(operator);
    store.save();
    return {
      status: 201,
      body: {
        operator: {
          id: operator.id,
          name: operator.name,
          email: operator.email,
          phone: operator.phone,
          role: operator.role,
          approvalLimit: operator.approvalLimit,
          blocked: operator.blocked,
          createdAt: operator.createdAt,
        },
      },
    };
  });

  app.patch('/api/admin/operators/:id', async (ctx) => {
    requireSuperAdmin(ctx);
    const target = store.state.users.find((u) => u.id === ctx.params.id && u.role === 'finance');
    if (!target) throw new HttpError(404, 'Operador financeiro não encontrado.', 'OPERATOR_NOT_FOUND');

    if (ctx.body?.approvalLimit !== undefined) {
      const limit = Number(ctx.body.approvalLimit);
      if (!Number.isFinite(limit) || limit < 0 || limit > 1_000_000_000) {
        throw new HttpError(400, 'O limite de aprovação é inválido.', 'INVALID_APPROVAL_LIMIT');
      }
      target.approvalLimit = Math.round(limit * 100) / 100;
    }
    if (ctx.body?.blocked !== undefined) {
      target.blocked = Boolean(ctx.body.blocked);
    }
    store.save();
    return {
      body: {
        operator: {
          id: target.id,
          name: target.name,
          email: target.email,
          phone: target.phone || '',
          role: target.role,
          approvalLimit: Number(target.approvalLimit || 0),
          blocked: Boolean(target.blocked),
          createdAt: target.createdAt,
        },
      },
    };
  });
};
