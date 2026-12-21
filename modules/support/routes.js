'use strict';

const crypto = require('node:crypto');
const store = require('../../core/store');
const notifications = require('../../core/notifications');
const { HttpError, requireUser, requireAdmin } = require('../../core/auth');

const CATEGORIES = ['bug_error', 'overpayment', 'correction', 'delete_goal', 'delete_account', 'other'];
const STATUSES = ['open', 'in_progress', 'resolved', 'closed'];
const uid = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;

function getTickets() {
  if (!Array.isArray(store.state.settings.supportTickets)) {
    store.state.settings.supportTickets = [];
  }
  return store.state.settings.supportTickets;
}

module.exports = function registerSupportRoutes(app) {
  app.get('/api/me/support', async (ctx) => {
    const user = requireUser(ctx);
    const tickets = getTickets()
      .filter((t) => t.userId === user.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return { body: { tickets } };
  });

  app.post('/api/me/support', async (ctx) => {
    const user = requireUser(ctx);
    const category = String(ctx.body.category || 'other').trim();
    const subject = String(ctx.body.subject || '').trim();
    const message = String(ctx.body.message || '').trim();

    if (!CATEGORIES.includes(category)) {
      throw new HttpError(400, 'Escolha um tipo de pedido válido.', 'INVALID_CATEGORY');
    }
    if (subject.length < 3 || subject.length > 100) {
      throw new HttpError(400, 'Indique um assunto entre 3 e 100 caracteres.', 'INVALID_SUBJECT');
    }
    if (message.length < 10 || message.length > 1500) {
      throw new HttpError(400, 'Descreva o pedido entre 10 e 1500 caracteres.', 'INVALID_MESSAGE');
    }

    const now = new Date().toISOString();
    const ticket = {
      id: uid('sup'),
      userId: user.id,
      category,
      subject,
      message,
      status: 'open',
      adminReply: null,
      createdAt: now,
      updatedAt: now,
    };

    getTickets().push(ticket);
    store.save();

    notifications.addNotification(user.id, {
      title: 'Pedido de assistência recebido',
      body: `O seu pedido "${subject}" foi registado. A nossa equipa irá responder em breve.`,
      type: 'info',
      data: { supportTicketId: ticket.id },
      url: '/application?screen=support',
    });

    return { status: 201, body: { ticket } };
  });

  app.get('/api/admin/support', async (ctx) => {
    requireAdmin(ctx);
    const tickets = getTickets()
      .map((t) => {
        const user = store.state.users.find((u) => u.id === t.userId);
        return {
          ...t,
          userName: user?.name || '—',
          userEmail: user?.email || '—',
          userPhone: user?.phone || '—',
        };
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return { body: { tickets } };
  });

  app.patch('/api/admin/support/:id', async (ctx) => {
    requireAdmin(ctx);
    const ticket = getTickets().find((t) => t.id === ctx.params.id);
    if (!ticket) throw new HttpError(404, 'Pedido de assistência não encontrado.', 'SUPPORT_NOT_FOUND');

    const status = ctx.body.status !== undefined ? String(ctx.body.status).trim() : ticket.status;
    if (!STATUSES.includes(status)) {
      throw new HttpError(400, 'Estado inválido.', 'INVALID_STATUS');
    }

    const adminReply = ctx.body.adminReply !== undefined ? String(ctx.body.adminReply || '').trim() : ticket.adminReply;
    if (adminReply && adminReply.length > 1500) {
      throw new HttpError(400, 'A resposta não pode exceder 1500 caracteres.', 'INVALID_REPLY');
    }

    ticket.status = status;
    ticket.adminReply = adminReply || null;
    ticket.updatedAt = new Date().toISOString();
    store.save();

    const statusLabels = {
      open: 'em aberto',
      in_progress: 'em análise',
      resolved: 'resolvido',
      closed: 'fechado',
    };
    notifications.addNotification(ticket.userId, {
      title: 'Actualização do pedido de assistência',
      body: adminReply
        ? `"${ticket.subject}" (${statusLabels[status] || status}): ${adminReply.slice(0, 140)}`
        : `O estado do seu pedido "${ticket.subject}" foi actualizado para: ${statusLabels[status] || status}.`,
      type: 'info',
      data: { supportTicketId: ticket.id, status },
      url: '/application?screen=support',
    });

    return { body: { ticket } };
  });
};
