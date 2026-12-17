'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const { hashPassword } = require('./auth');
const { WITHDRAWAL_METHODS, DEFAULT_WITHDRAWAL_METHOD } = require('./constants');

const DATA_FILE = config.dataFile;

function endOfThisMonth() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0))
    .toISOString().slice(0, 10);
}

function defaultReminder() {
  return {
    enabled: true,
    dayOfMonth: 1,
    time: '09:00',
    subject: 'Lembrete MandaJa — hora de poupar',
    message: 'Olá, {name}!\n\nJá é hora de fazer o depósito mensal da sua poupança. Acesse a app MandaJa e continue a construir o seu futuro.\n\nObrigado,\nEquipa MandaJa',
    lastSentMonth: null,
  };
}

function initialState() {
  return {
    users: [],
    deposits: [],
    goals: [],
    withdrawals: [],
    pushSubscriptions: [],
    notifications: [],
    notificationLog: [],
    settings: {
      depositDayOfMonth: 1,
      withdrawalDate: endOfThisMonth(),
      withdrawalMethod: DEFAULT_WITHDRAWAL_METHOD,
      withdrawalAvailabilityNoticeSentFor: null,
      accessBlocked: false,
      reminder: defaultReminder(),
      updatedAt: new Date().toISOString(),
    },
    meta: { seeded: false, version: 3 },
  };
}

let state;
try {
  state = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  state.meta = state.meta || { seeded: true, version: 3 };
  state.meta.version = 3;
  state.settings = state.settings || initialState().settings;
  state.settings.withdrawalAvailabilityNoticeSentFor = state.settings.withdrawalAvailabilityNoticeSentFor || null;
  // Migração de bases criadas antes das notificações.
  state.notifications = state.notifications || [];
  state.goals = state.goals || [];
  state.withdrawals = state.withdrawals || [];
  state.pushSubscriptions = state.pushSubscriptions || [];
  state.notificationLog = state.notificationLog || [];
  state.settings.reminder = { ...defaultReminder(), ...(state.settings.reminder || {}) };
  state.settings.depositDayOfMonth = Number(state.settings.depositDayOfMonth || state.settings.reminder.dayOfMonth || 1);
  state.settings.reminder.dayOfMonth = state.settings.depositDayOfMonth;
  if (!WITHDRAWAL_METHODS.includes(state.settings.withdrawalMethod)) {
    state.settings.withdrawalMethod = DEFAULT_WITHDRAWAL_METHOD;
  }
  state.users.forEach((u) => {
    u.preferences = u.preferences || { email: true, inApp: true };
  });
} catch {
  state = initialState();
}

function save() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

function seed() {
  if (state.meta.seeded) return;
  const now = new Date().toISOString();

  state.users.push({
    id: 'usr_admin',
    name: config.admin.name,
    email: config.admin.email.toLowerCase(),
    phone: '900000000',
    password: hashPassword(config.admin.password),
    role: 'admin',
    blocked: false,
    preferences: { email: true, inApp: true },
    createdAt: now,
  });

  if (config.seedDemo) {
    const demoUsers = [
      { name: 'Ana Wiyaya', email: 'tiagomatias072@gmail.com', phone: '923000001', amount: 15000 },
      { name: 'Miguel Bunga', email: 'miguel@exemplo.ao', phone: '923000002', amount: 27500 },
      { name: 'Carla José', email: 'carla@exemplo.ao', phone: '923000003', amount: 12000 },
    ];
    demoUsers.forEach((u, i) => {
      const userId = `usr_demo_${i + 1}`;
      state.users.push({
        id: userId,
        name: u.name,
        email: u.email,
        phone: u.phone,
        password: hashPassword('senha123'),
        role: 'user',
        blocked: false,
        preferences: { email: true, inApp: true },
        createdAt: now,
      });
      const when = new Date(Date.now() - (i + 1) * 3 * 24 * 3600 * 1000).toISOString();
      state.deposits.push({
        id: `dep_demo_${i + 1}`,
        referenceId: `MDJ-DEMO-${i + 1}`,
        userId,
        amount: String(u.amount),
        currency: 'aoa',
        customer: u.phone,
        status: 'accepted',
        statusReason: '2000',
        statusDatetime: when,
        processor: 'sandbox',
        wipayId: `demo-${i + 1}`,
        createdAt: when,
      });
      state.notifications.push({
        id: `not_demo_${i + 1}`,
        userId,
        title: 'Depósito confirmado',
        body: `${u.amount.toLocaleString('pt-PT')} AOA creditados na sua poupança.`,
        type: 'deposit',
        data: { referenceId: `MDJ-DEMO-${i + 1}` },
        read: i !== 0,
        createdAt: when,
      });
    });
  }

  state.meta.seeded = true;
  save();
}

seed();

module.exports = {
  get state() { return state; },
  save,
  reset() {
    state = initialState();
    seed();
  },
};
