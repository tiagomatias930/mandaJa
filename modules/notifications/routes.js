'use strict';

const crypto = require('node:crypto');
const store = require('../../core/store');
const config = require('../../core/config');
const { HttpError, requireUser } = require('../../core/auth');
const { requireAdmin } = require('../../core/auth');
const notifications = require('../../core/notifications');

module.exports = function registerNotificationRoutes(app) {
  app.get('/api/push/public-key', async () => ({ body: { publicKey: config.push.publicKey || null } }));
  app.post('/api/admin/notifications/test-email', async (ctx) => {
    requireAdmin(ctx);
    const email = String(ctx.body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpError(400, 'Indique um endereço de e-mail válido.', 'INVALID_EMAIL');
    }
    try {
      const result = await notifications.sendTestEmail(email);
      return { body: { sent: result.sent, recipient: email } };
    } catch (error) {
      throw new HttpError(502, `Não foi possível enviar o e-mail: ${error.message}`, 'EMAIL_TEST_FAILED');
    }
  });

  app.post('/api/me/push-subscriptions', async (ctx) => {
    const user = requireUser(ctx);
    const subscription = ctx.body.subscription;
    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      throw new HttpError(400, 'Subscrição push inválida.', 'INVALID_PUSH_SUBSCRIPTION');
    }
    let endpoint;
    try { endpoint = new URL(subscription.endpoint); } catch { endpoint = null; }
    const trustedHost = endpoint && (endpoint.hostname === 'fcm.googleapis.com' ||
      endpoint.hostname === 'web.push.apple.com' || endpoint.hostname.endsWith('.push.services.mozilla.com'));
    if (!endpoint || endpoint.protocol !== 'https:' || !trustedHost) {
      throw new HttpError(400, 'O serviço de notificações push não é reconhecido.', 'INVALID_PUSH_ENDPOINT');
    }
    const exists = store.state.pushSubscriptions.some((entry) => entry.userId === user.id && entry.subscription.endpoint === subscription.endpoint);
    if (!exists) store.state.pushSubscriptions.push({ id: crypto.randomUUID(), userId: user.id, subscription, createdAt: new Date().toISOString() });
    store.save();
    return { status: 201, body: { ok: true } };
  });
};
