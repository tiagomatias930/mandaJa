'use strict';

const config = require('./config');
const store = require('./store');
const push = require('./push');
const { HttpError } = require('./auth');
const { availableBalance } = require('./withdrawals');

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function addNotification(userId, { title, body, type = 'info', data = null, url = '/' }) {
  const user = store.state.users.find((entry) => entry.id === userId);
  const notification = {
    id: uid('not'),
    userId,
    title: String(title),
    body: String(body || ''),
    type,
    data,
    read: false,
    createdAt: new Date().toISOString(),
  };
  store.state.notifications.push(notification);
  push.notifyUser(userId, {
    title: String(title), body: String(body || ''), url, type, notificationId: notification.id,
  }).catch((error) => {
    console.error('[push] falha no envio:', error.message);
  });
  let emailPromise = null;
  if (type !== 'reminder' && user?.preferences?.email !== false && user?.email && config.resend.apiKey) {
    emailPromise = sendLoggedEmail({ to: user.email, subject: String(title), message: String(body || ''), kind: 'notification' });
    emailPromise
      .catch((error) => console.error('[email] falha no envio:', error.message));
  }
  if (store.state.notifications.length > 500) {
    store.state.notifications.splice(0, store.state.notifications.length - 500);
  }
  store.save();
  return { notification, emailPromise };
}

function sendWithdrawalAvailabilityNotice() {
  const configuredDate = store.state.settings.withdrawalDate;
  const now = luandaNow();
  const today = `${now.year}-${String(now.month).padStart(2, '0')}-${String(now.day).padStart(2, '0')}`;
  if (!configuredDate || today < configuredDate || store.state.settings.withdrawalAvailabilityNoticeSentFor === configuredDate) return;

  const users = store.state.users.filter((user) => user.role === 'user' && !user.blocked && availableBalance(user.id) > 0);
  users.forEach((user) => {
    const alreadyNotified = store.state.notifications.some((item) =>
      item.userId === user.id && item.type === 'withdrawal' && item.data?.withdrawalDate === configuredDate,
    );
    if (!alreadyNotified) addNotification(user.id, {
      title: 'O seu levantamento já está disponível',
      body: 'A data de levantamento chegou. Abra a MandaJa, toque em Levantar e indique o seu IBAN para pedir o pagamento.',
      type: 'withdrawal',
      data: { withdrawalDate: configuredDate },
      url: '/application?screen=withdrawals',
    });
  });
  store.state.settings.withdrawalAvailabilityNoticeSentFor = configuredDate;
  store.save();
  console.log(`[levantamentos] aviso de disponibilidade enviado a ${users.length} utilizador(es).`);
}

function notifyAll({ title, body, type = 'info', data = null }) {
  const users = store.state.users.filter((u) => u.role === 'user' && !u.blocked &&
    u.preferences?.inApp !== false);
  users.forEach((u) => addNotification(u.id, { title, body, type, data }));
  return users.length;
}

function listFor(userId) {
  const items = store.state.notifications
    .filter((n) => n.userId === userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 50);
  return { items, unread: items.filter((n) => !n.read).length };
}

function markRead(userId, id) {
  const notification = store.state.notifications.find((n) => n.id === id && n.userId === userId);
  if (!notification) return false;
  notification.read = true;
  store.save();
  return true;
}

function markAllRead(userId) {
  let count = 0;
  store.state.notifications.forEach((n) => {
    if (n.userId === userId && !n.read) { n.read = true; count++; }
  });
  if (count) store.save();
  return count;
}

function luandaNow() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Luanda', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value;
  const hour = Number(get('hour'));
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: hour === 24 ? 0 : hour,
    minute: Number(get('minute')),
  };
}

function applyTemplate(template, user, extra = {}) {
  const balance = availableBalance(user.id);
  return String(template || '')
    .replace(/\{name\}/g, user.name.split(' ')[0])
    .replace(/\{balance\}/g, balance.toLocaleString('pt-PT', { minimumFractionDigits: 2 }))
    .replace(/\{date\}/g, store.state.settings.withdrawalDate)
    .replace(/\{method\}/g, 'Transferência bancária · WiPay')
    .replace(/\{amount\}/g, extra.amount ?? '');
}

async function sendEmail(to, subject, message) {
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#16224a">
    <div style="background:linear-gradient(120deg,#2f6bff,#21c2e8);border-radius:16px;padding:22px;color:#fff">
      <strong style="font-size:20px">MandaJa</strong><div style="font-size:12px;opacity:.85">A sua carteira de poupança</div>
    </div>
    <div style="padding:22px 4px;font-size:15px;line-height:1.6">${message.split('\n').map((l) => `<div>${escapeHtml(l) || '&nbsp;'}</div>`).join('')}</div>
    <div style="border-top:1px solid #e9eef7;padding-top:14px;color:#8a94ad;font-size:11px">
      Email automático da MandaJa. Não responda a esta mensagem.
    </div></div>`;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.resend.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: config.resend.from, to: [to], subject, html, text: message }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Resend ${response.status}: ${detail.slice(0, 200)}`);
  }
  return response.json().catch(() => ({}));
}

async function sendLoggedEmail({ to, subject, message, kind = 'notification' }) {
  const log = {
    id: uid('email'), at: new Date().toISOString(), to, subject,
    status: 'sending', manual: true, kind,
  };
  store.state.notificationLog.unshift(log);
  if (store.state.notificationLog.length > 500) store.state.notificationLog.length = 500;
  store.save();
  try {
    const result = await sendEmail(to, subject, message);
    log.status = 'sent';
    log.providerId = result.id || null;
    log.error = null;
    store.save();
    return { sent: true, id: log.providerId };
  } catch (error) {
    log.status = 'failed';
    log.error = String(error.message || 'Falha no envio').slice(0, 240);
    store.save();
    throw error;
  }
}

async function sendTestEmail(to) {
  if (!config.resend.apiKey) throw new Error('RESEND_API_KEY não está configurada.');
  return sendLoggedEmail({
    to,
    subject: 'MandaJa — teste de notificação por e-mail',
    message: 'Este é um e-mail de teste da MandaJa. O envio de notificações por e-mail está activo.\n\nEsta mensagem não exige nenhuma acção.',
    kind: 'test',
  });
}

async function sendVerificationEmail(to, name, code) {
  if (!config.resend.apiKey) {
    throw new Error('O envio de códigos por e-mail não está configurado. Contacte o suporte.');
  }
  return sendLoggedEmail({
    to,
    subject: 'MandaJa — confirme o seu endereço de e-mail',
    message: `Olá, ${String(name || '').trim().split(/\s+/)[0] || 'utilizador'}!\n\nO seu código de confirmação é: ${code}\n\nO código expira em 15 minutos. Se não criou uma conta MandaJa, ignore esta mensagem.`,
    kind: 'verification',
  });
}

async function sendPasswordResetEmail(to, name, code) {
  if (!config.resend.apiKey) {
    throw new Error('O envio de códigos por e-mail não está configurado. Contacte o suporte.');
  }
  return sendLoggedEmail({
    to,
    subject: 'MandaJa — recuperação de palavra-passe',
    message: `Olá, ${String(name || '').trim().split(/\s+/)[0] || 'utilizador'}!\n\nRecebemos um pedido para redefinir a sua palavra-passe na MandaJa.\n\nO seu código de recuperação é: ${code}\n\nO código expira em 15 minutos. Se não fez este pedido, ignore esta mensagem e a sua palavra-passe permanecerá inalterada.`,
    kind: 'password_reset',
  });
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/**
 * Envia o lembrete mensal a todos os utilizadores elegíveis.
 * manual=true ignora o dia/hora e não marca o mês como enviado.
 */
async function sendReminder({ manual = false } = {}) {
  const reminder = store.state.settings.reminder;
  const now = luandaNow();
  const monthKey = `${now.year}-${String(now.month).padStart(2, '0')}`;

  if (!manual) {
    if (!reminder.enabled) return { skipped: true, reason: 'Lembrete desactivado.' };
    const [hh, mm] = String(reminder.time || '09:00').split(':').map(Number);
    if (now.hour < hh || (now.hour === hh && now.minute < mm)) return { skipped: true, reason: 'Ainda não é a hora configurada.' };
  }

  const eligibleUsers = store.state.users.filter((u) => u.role === 'user' && !u.blocked && u.email && u.preferences?.email !== false);
  const users = manual ? eligibleUsers : eligibleUsers.filter((user) => {
    const lastDay = new Date(Date.UTC(now.year, now.month, 0)).getUTCDate();
    const configuredDay = Math.min(Number(user.schedule?.depositDayOfMonth || reminder.dayOfMonth) || 1, lastDay);
    return now.day === configuredDay && user.reminderLastSentMonth !== monthKey;
  });
  if (!manual && !users.length) return { skipped: true, reason: 'Hoje não há lembretes agendados.' };
  if (!config.resend.apiKey) {
    throw new HttpError(503, 'O envio de e-mails não está configurado no servidor.', 'EMAIL_DELIVERY_NOT_CONFIGURED');
  }
  let sent = 0;
  let failed = 0;

  for (const user of users) {
    const subject = applyTemplate(reminder.subject, user);
    const message = applyTemplate(reminder.message, user);
    let status = 'sent';
    let error = null;

    try {
      await sendEmail(user.email, subject, message);
    } catch (err) {
      status = 'failed';
      error = err.message;
      failed++;
    }
    if (status !== 'failed') sent++;

    if (!manual && status !== 'failed') user.reminderLastSentMonth = monthKey;

    if (status !== 'failed' && user.preferences?.inApp !== false) {
      addNotification(user.id, {
        title: subject,
        body: message.split('\n').filter(Boolean)[0] || 'Não esqueça o seu depósito mensal.',
        type: 'reminder',
      });
    }

    store.state.notificationLog.unshift({
      id: uid('log'),
      at: new Date().toISOString(),
      to: user.email,
      subject,
      status,
      error,
      manual,
    });
  }

  if (users.length) store.save();
  if (!manual && sent) store.save();

  return {
    skipped: false, sent, failed,
    total: users.length, at: new Date().toISOString(), manual,
  };
}

function stats() {
  const log = store.state.notificationLog;
  const now = luandaNow();
  const reminder = store.state.settings.reminder;
  const day = Math.min(Number(reminder.dayOfMonth) || 1, new Date(Date.UTC(now.year, now.month, 0)).getUTCDate());
  const [hh, mm] = String(reminder.time || '09:00').split(':').map(Number);
  let year = now.year;
  let month = now.month;
  const passed = now.day > day || (now.day === day && (now.hour > hh || (now.hour === hh && now.minute >= mm)));
  if (passed) { month++; if (month > 12) { month = 1; year++; } }

  return {
    enabled: !!reminder.enabled,
    emailConfigured: Boolean(config.resend.apiKey),
    emailsSent: log.filter((l) => l.status === 'sent').length,
    failed: log.filter((l) => l.status === 'failed').length,
    lastSentAt: log[0]?.at || null,
    nextSendAt: reminder.enabled ? new Date(Date.UTC(year, month - 1, day, hh, mm)).toISOString() : null,
    inAppUnread: store.state.notifications.filter((n) => !n.read).length,
  };
}

function startScheduler() {
  if (store.databaseEnabled) {
    console.log('[lembretes] agendador contínuo desactivado; use uma função agendada.');
    return;
  }
  const check = async () => {
    try { await sendReminder({ manual: false }); }
    catch (error) { console.error('[lembrete] falha no agendamento:', error.message); }
    try { sendWithdrawalAvailabilityNotice(); }
    catch (error) { console.error('[levantamentos] falha no aviso agendado:', error.message); }
  };
  setTimeout(check, 5000);
  const timer = setInterval(check, 60_000);
  timer.unref();
}

async function runScheduledTasks() {
  const reminder = await sendReminder({ manual: false });
  sendWithdrawalAvailabilityNotice();
  return { reminder };
}

module.exports = {
  addNotification, notifyAll, listFor, markRead, markAllRead,
  sendReminder, stats, startScheduler, runScheduledTasks, luandaNow, sendWithdrawalAvailabilityNotice,
  sendTestEmail, sendVerificationEmail, sendPasswordResetEmail,
};
