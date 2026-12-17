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

async function notifyUser(userId, payload) {
  const sender = client();
  if (!sender) return;
  const subscriptions = store.state.pushSubscriptions.filter((entry) => entry.userId === userId);
  await Promise.all(subscriptions.map(async (entry) => {
    try { await sender.sendNotification(entry.subscription, JSON.stringify(payload)); }
    catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) {
        store.state.pushSubscriptions = store.state.pushSubscriptions.filter((item) => item.id !== entry.id);
        store.save();
      }
    }
  }));
}

module.exports = { notifyUser };
