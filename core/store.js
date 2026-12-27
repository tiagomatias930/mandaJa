'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const postgres = require('postgres');
const config = require('./config');
const { hashPassword } = require('./auth');
const { WITHDRAWAL_METHODS, DEFAULT_WITHDRAWAL_METHOD } = require('./constants');

const DATA_FILE = config.dataFile;
const requestStorage = new AsyncLocalStorage();
const useDatabase = Boolean(config.databaseUrl);
let sqlClient;

function endOfThisMonth() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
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
    users: [], deposits: [], goals: [], withdrawals: [], budgets: [], budgetEntries: [], budgetDepositIntents: [], pushSubscriptions: [], notifications: [], notificationLog: [],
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

function normalizeState(input) {
  const defaults = initialState();
  const next = { ...defaults, ...(input || {}) };
  next.settings = { ...defaults.settings, ...(input?.settings || {}) };
  next.settings.reminder = { ...defaultReminder(), ...(input?.settings?.reminder || {}) };
  next.settings.depositDayOfMonth = Number(next.settings.depositDayOfMonth || next.settings.reminder.dayOfMonth || 1);
  next.settings.reminder.dayOfMonth = next.settings.depositDayOfMonth;
  next.settings.withdrawalAvailabilityNoticeSentFor = next.settings.withdrawalAvailabilityNoticeSentFor || null;
  next.meta = { ...defaults.meta, ...(input?.meta || {}), version: 3 };
  for (const key of ['users', 'deposits', 'goals', 'withdrawals', 'budgets', 'budgetEntries', 'budgetDepositIntents', 'pushSubscriptions', 'notifications', 'notificationLog']) {
    if (!Array.isArray(next[key])) next[key] = [];
  }
  const demoUserIds = new Set(next.users.filter((user) => String(user.id || '').startsWith('usr_demo_')).map((user) => user.id));
  next.users = next.users.filter((user) => !demoUserIds.has(user.id));
  next.deposits = next.deposits.filter((item) => !demoUserIds.has(item.userId) &&
    !String(item.id || '').startsWith('dep_demo_') && !String(item.referenceId || '').startsWith('MDJ-DEMO-'));
  for (const key of ['goals', 'withdrawals', 'budgets', 'budgetEntries', 'budgetDepositIntents', 'pushSubscriptions']) {
    next[key] = next[key].filter((item) => !demoUserIds.has(item.userId));
  }
  next.notifications = next.notifications.filter((item) => !demoUserIds.has(item.userId) &&
    !String(item.id || '').startsWith('not_demo_') && !String(item.data?.referenceId || '').startsWith('MDJ-DEMO-') &&
    item.data?.simulated !== true && item.data?.simulated !== 'true');
  next.notificationLog = next.notificationLog.filter((item) => item.status !== 'simulated');
  if (!WITHDRAWAL_METHODS.includes(next.settings.withdrawalMethod)) next.settings.withdrawalMethod = DEFAULT_WITHDRAWAL_METHOD;
  next.users.forEach((user) => {
    user.preferences = {
      email: true,
      inApp: true,
      ...(user.preferences && typeof user.preferences === 'object' ? user.preferences : {}),
    };
  });
  return next;
}

let localState = initialState();
let localNeedsDemoCleanup = false;
if (!useDatabase) {
  try {
    const persisted = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    localNeedsDemoCleanup = (persisted.users || []).some((user) => String(user.id || '').startsWith('usr_demo_')) ||
      (persisted.deposits || []).some((item) => String(item.id || '').startsWith('dep_demo_') || String(item.referenceId || '').startsWith('MDJ-DEMO-')) ||
      (persisted.notifications || []).some((item) => String(item.id || '').startsWith('not_demo_') || item.data?.simulated === true || item.data?.simulated === 'true') ||
      (persisted.notificationLog || []).some((item) => item.status === 'simulated');
    localState = normalizeState(persisted);
  } catch { localState = initialState(); }
}

function currentContext() { return requestStorage.getStore(); }
function currentState() { return currentContext()?.state || localState; }

function save() {
  if (useDatabase) {
    const context = currentContext();
    if (!context) throw new Error('A gravação Supabase precisa ocorrer dentro de uma operação transaccional.');
    context.dirty = true;
    return;
  }
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(localState, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

if (localNeedsDemoCleanup) save();

function createSqlClient() {
  if (!sqlClient) {
    sqlClient = postgres(config.databaseUrl, {
      max: 1,
      prepare: false,
      connect_timeout: 15,
      idle_timeout: 20,
      ssl: 'require',
    });
  }
  return sqlClient;
}

async function readRemoteState(tx) {
  const metaRows = await tx`select data from public.app_meta where id = 1`;
  if (!metaRows.length) return initialState();
  const [users, deposits, goals, withdrawals, budgets, budgetEntries, budgetDepositIntents, pushSubscriptions, notifications, notificationLog, settings] = await Promise.all([
    tx`select data from public.app_users order by id`,
    tx`select data from public.deposits order by id`,
    tx`select data from public.goals order by id`,
    tx`select data from public.withdrawals order by id`,
    tx`select data from public.budgets order by id`,
    tx`select data from public.budget_entries order by created_at desc, id`,
    tx`select data from public.budget_deposit_intents order by created_at desc, id`,
    tx`select data from public.push_subscriptions order by id`,
    tx`select data from public.notifications order by created_at, id`,
    tx`select data from public.notification_log order by created_at desc, id`,
    tx`select data from public.app_settings where id = 1`,
  ]);
  return normalizeState({
    users: users.map((row) => row.data),
    deposits: deposits.map((row) => row.data),
    goals: goals.map((row) => row.data),
    withdrawals: withdrawals.map((row) => row.data),
    budgets: budgets.map((row) => row.data),
    budgetEntries: budgetEntries.map((row) => row.data),
    budgetDepositIntents: budgetDepositIntents.map((row) => row.data),
    pushSubscriptions: pushSubscriptions.map((row) => row.data),
    notifications: notifications.map((row) => row.data),
    notificationLog: notificationLog.map((row) => row.data),
    settings: settings[0]?.data || initialState().settings,
    meta: metaRows[0].data,
  });
}

async function persistRemoteState(tx, snapshot) {
  await tx`delete from public.notifications`;
  await tx`delete from public.budget_deposit_intents`;
  await tx`delete from public.budget_entries`;
  await tx`delete from public.budgets`;
  await tx`delete from public.deposits`;
  await tx`delete from public.withdrawals`;
  await tx`delete from public.goals`;
  await tx`delete from public.push_subscriptions`;
  await tx`delete from public.notification_log`;
  await tx`delete from public.app_settings`;
  await tx`delete from public.app_users`;
  await tx`delete from public.app_meta`;

  for (const user of snapshot.users) {
    await tx`insert into public.app_users (id, email, phone, role, data) values (${user.id}, ${user.email}, ${user.phone || ''}, ${user.role}, ${tx.json(user)})`;
  }
  for (const goal of snapshot.goals) {
    await tx`insert into public.goals (id, user_id, data) values (${goal.id}, ${goal.userId}, ${tx.json(goal)})`;
  }
  for (const env of snapshot.budgets) {
    await tx`insert into public.budgets (id, user_id, data) values (${env.id}, ${env.userId}, ${tx.json(env)})`;
  }
  for (const entry of snapshot.budgetEntries) {
    await tx`insert into public.budget_entries (id, user_id, created_at, data) values (${entry.id}, ${entry.userId}, ${entry.createdAt}, ${tx.json(entry)})`;
  }
  for (const intent of snapshot.budgetDepositIntents) {
    await tx`insert into public.budget_deposit_intents (id, user_id, budget_ref, mandaja_reference_id, status, created_at, data) values (${intent.id}, ${intent.userId}, ${intent.budgetRef}, ${intent.mandaJaReferenceId || null}, ${intent.status}, ${intent.createdAt}, ${tx.json(intent)})`;
  }
  for (const deposit of snapshot.deposits) {
    await tx`insert into public.deposits (id, user_id, reference_id, wipay_id, status, data) values (${deposit.id}, ${deposit.userId}, ${deposit.referenceId}, ${deposit.wipayId || null}, ${deposit.status}, ${tx.json(deposit)})`;
  }
  for (const withdrawal of snapshot.withdrawals) {
    await tx`insert into public.withdrawals (id, user_id, cashout_reference, wipay_id, status, data) values (${withdrawal.id}, ${withdrawal.userId}, ${withdrawal.cashoutReference || null}, ${withdrawal.wipayId || null}, ${withdrawal.status}, ${tx.json(withdrawal)})`;
  }
  for (const subscription of snapshot.pushSubscriptions) {
    await tx`insert into public.push_subscriptions (id, user_id, endpoint, data) values (${subscription.id}, ${subscription.userId}, ${subscription.subscription.endpoint}, ${tx.json(subscription)})`;
  }
  for (const notification of snapshot.notifications) {
    await tx`insert into public.notifications (id, user_id, created_at, data) values (${notification.id}, ${notification.userId}, ${notification.createdAt}, ${tx.json(notification)})`;
  }
  for (const log of snapshot.notificationLog) {
    await tx`insert into public.notification_log (id, created_at, data) values (${log.id}, ${log.at || new Date().toISOString()}, ${tx.json(log)})`;
  }
  await tx`insert into public.app_settings (id, data) values (1, ${tx.json(snapshot.settings)})`;
  await tx`insert into public.app_meta (id, data) values (1, ${tx.json(snapshot.meta)})`;
}

async function withRequest(operation) {
  if (!useDatabase) return operation();
  const sql = createSqlClient();
  return sql.begin(async (tx) => {
    // Serializes full-state read/modify/write across serverless instances.
    await tx`select pg_advisory_xact_lock(7271843201)`;
    let snapshot = await readRemoteState(tx);
    const context = { state: snapshot, tx, dirty: false };
    return requestStorage.run(context, async () => {
      if (!snapshot.meta.seeded) seed();
      const result = await operation();
      if (context.dirty) await persistRemoteState(tx, context.state);
      return result;
    });
  });
}

async function databaseHealth() {
  if (!useDatabase) return { configured: false, connected: false, schemaReady: false };
  const sql = createSqlClient();
  const rows = await sql`select
    to_regclass('public.app_meta') as app_meta,
    to_regclass('public.app_settings') as app_settings,
    to_regclass('public.app_users') as app_users,
    to_regclass('public.deposits') as deposits,
    to_regclass('public.goals') as goals,
    to_regclass('public.withdrawals') as withdrawals,
    to_regclass('public.budgets') as budgets,
    to_regclass('public.budget_entries') as budget_entries,
    to_regclass('public.budget_deposit_intents') as budget_deposit_intents,
    to_regclass('public.notifications') as notifications,
    to_regclass('public.push_subscriptions') as push_subscriptions,
    to_regclass('public.notification_log') as notification_log`;
  const schemaReady = Object.values(rows[0]).every(Boolean);
  return { configured: true, connected: true, schemaReady };
}

async function importSnapshot(snapshot, { overwrite = false } = {}) {
  if (!useDatabase) throw new Error('Defina DATABASE_URL para importar dados para a Supabase.');
  const sql = createSqlClient();
  const normalized = normalizeState(snapshot);
  normalized.meta.seeded = true;
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(7271843201)`;
    const counts = await tx`select
      (select count(*)::int from public.app_users) as users,
      (select count(*)::int from public.deposits) as deposits,
      (select count(*)::int from public.withdrawals) as withdrawals`;
    if (!overwrite && Object.values(counts[0]).some((count) => Number(count) > 0)) {
      throw new Error('A Supabase já contém dados. A importação foi interrompida; use --overwrite apenas se pretende substituir tudo.');
    }
    await persistRemoteState(tx, normalized);
    return { users: normalized.users.length, deposits: normalized.deposits.length, withdrawals: normalized.withdrawals.length };
  });
}

function seed() {
  const state = currentState();
  if (state.meta.seeded) return;
  if (!config.admin.email || !config.admin.password) {
    throw new Error('Configure ADMIN_EMAIL e ADMIN_PASSWORD antes do primeiro arranque.');
  }
  const now = new Date().toISOString();
  state.users.push({
    id: 'usr_admin', name: config.admin.name, email: config.admin.email.toLowerCase(), phone: '900000000',
    password: hashPassword(config.admin.password), role: 'admin', blocked: false,
    preferences: { email: true, inApp: true }, createdAt: now,
  });

  state.meta.seeded = true;
  save();
}

const isNextBuildPhase = process.env.NEXT_PHASE === 'phase-production-build';
if (!useDatabase && !isNextBuildPhase) {
  if (config.admin.email && config.admin.password) {
    seed();
  } else if (!currentState().meta.seeded) {
    console.warn('[store] ADMIN_EMAIL e ADMIN_PASSWORD não configurados; seed adiado até serem definidos.');
  }
}

module.exports = {
  get state() { return currentState(); },
  get databaseEnabled() { return useDatabase; },
  save,
  withRequest,
  databaseHealth,
  importSnapshot,
  reset() {
    if (useDatabase) throw new Error('Não é permitido repor a base remota através de store.reset().');
    localState = initialState();
    seed();
  },
};
