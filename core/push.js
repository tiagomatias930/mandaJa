'use strict';

const config = require('./config');
const store = require('./store');

let webPush;
function client() {
  if (!config.push.publicKey || !config.push.privateKey) return null;
  if (!webPush) {
    webPush = require('web-push');
    webPush.setVapidDetails(config.push.subject, config.push.publicKey, config.push.privateKey);
  }
  return webPush;
}

function pushConfigured() {
  return Boolean(config.push.publicKey && config.push.privateKey);
}

function pushStats() {
  const subs = store.state.pushSubscriptions || [];
  const activeUsers = new Set(
    subs
      .filter((entry) => {
        const user = store.state.users.find((u) => u.id === entry.userId);
        return user && !user.blocked;
      })
      .map((entry) => entry.userId),
  );
  return {
    configured: pushConfigured(),
    devices: subs.length,
    users: activeUsers.size,
  };
}

const PUSH_OPTIONS = {
  TTL: 86400,
  urgency: 'high',
};

async function notifyUser(userId, payload) {
  const sender = client();
  if (!sender) return { sent: 0, failed: 0 };
  const subscriptions = store.state.pushSubscriptions.filter((entry) => entry.userId === userId);
  let sent = 0;
  let failed = 0;
  let dirty = false;
  await Promise.all(subscriptions.map(async (entry) => {
    try {
      await sender.sendNotification(entry.subscription, JSON.stringify(payload), PUSH_OPTIONS);
      sent += 1;
    } catch (error) {
      failed += 1;
      if (error.statusCode === 404 || error.statusCode === 410) {
        store.state.pushSubscriptions = store.state.pushSubscriptions.filter((item) => item.id !== entry.id);
        dirty = true;
      }
    }
  }));
  if (dirty) store.save();
  return { sent, failed };
}

async function broadcastPush(payload, { userIds = null } = {}) {
  const sender = client();
  const allowedUsers = userIds ? new Set(userIds) : new Set(
    store.state.users.filter((u) => u.role === 'user' && !u.blocked).map((u) => u.id),
  );
  const subscriptions = (store.state.pushSubscriptions || []).filter((entry) => allowedUsers.has(entry.userId));
  const usersTargeted = new Set(subscriptions.map((entry) => entry.userId)).size;

  if (!sender) {
    return {
      configured: false,
      totalSubscriptions: subscriptions.length,
      usersTargeted,
      sent: 0,
      failed: 0,
      removed: 0,
    };
  }

  const encoded = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  let removed = 0;
  const expiredIds = new Set();

  await Promise.all(subscriptions.map(async (entry) => {
    try {
      await sender.sendNotification(entry.subscription, encoded, PUSH_OPTIONS);
      sent += 1;
    } catch (error) {
      failed += 1;
      if (error.statusCode === 404 || error.statusCode === 410) {
        expiredIds.add(entry.id);
        removed += 1;
      } else {
        console.error('[push broadcast] falha:', error.statusCode || '', error.message);
      }
    }
  }));

  if (expiredIds.size > 0) {
    store.state.pushSubscriptions = store.state.pushSubscriptions.filter((item) => !expiredIds.has(item.id));
    store.save();
  }

  return {
    configured: true,
    totalSubscriptions: subscriptions.length,
    usersTargeted,
    sent,
    failed,
    removed,
  };
}

module.exports = { notifyUser, broadcastPush, pushConfigured, pushStats };
