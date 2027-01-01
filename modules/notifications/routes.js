'use strict';

const crypto = require('node:crypto');
const store = require('../../core/store');
const config = require('../../core/config');
const { HttpError, requireUser } = require('../../core/auth');
const { requireAdmin } = require('../../core/auth');
const notifications = require('../../core/notifications');

module.exports = function registerNotificationRoutes(app) {
  app.get('/api/cron/notifications', async (ctx) => {
    if (!config.cronSecret) throw new HttpError(503, 'CRON_SECRET não está configurado.', 'CRON_NOT_CONFIGURED');
    const supplied = String(ctx.req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const expectedBytes = Buffer.from(config.cronSecret);
    const suppliedBytes = Buffer.from(supplied);
    if (suppliedBytes.length !== expectedBytes.length || !crypto.timingSafeEqual(suppliedBytes, expectedBytes)) {
      throw new HttpError(401, 'Não autorizado.', 'UNAUTHORIZED');
    }
    return { body: await notifications.runScheduledTasks() };
  });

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
    const trustedHost = endpoint && (
      endpoint.hostname === 'fcm.googleapis.com' ||
      endpoint.hostname.endsWith('.push.googleapis.com') ||
      endpoint.hostname === 'web.push.apple.com' ||
      endpoint.hostname.endsWith('.push.services.mozilla.com') ||
      endpoint.hostname.endsWith('.notify.windows.com')
    );
    if (!endpoint || endpoint.protocol !== 'https:' || !trustedHost) {
      throw new HttpError(400, 'O serviço de notificações push não é reconhecido.', 'INVALID_PUSH_ENDPOINT');
    }
    const exists = store.state.pushSubscriptions.some((entry) => entry.userId === user.id && entry.subscription.endpoint === subscription.endpoint);
    if (!exists) store.state.pushSubscriptions.push({ id: crypto.randomUUID(), userId: user.id, subscription, createdAt: new Date().toISOString() });
    store.save();
    return { status: 201, body: { ok: true } };
  });
};
