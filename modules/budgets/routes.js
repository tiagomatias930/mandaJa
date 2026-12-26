'use strict';

const crypto = require('node:crypto');
const store = require('../../core/store');
const { HttpError, requireUser } = require('../../core/auth');
const notifications = require('../../core/notifications');
const { availableBalance } = require('../../core/withdrawals');

const INCOME_MODES = ['fixed', 'variable'];
const ENVELOPE_TYPES = ['fixed', 'cap', 'family_aid', 'personal', 'savings'];
const ENVELOPE_TYPE_LABELS = {
  fixed: 'Fixo',
  cap: 'Teto / Variável',
  family_aid: 'Auxílio Familiar',
  personal: 'Cuidados Pessoais',
  savings: 'Poupança',
};
const ENVELOPE_TYPE_COLORS = {
  fixed: '#6384F8',
  cap: '#F5956B',
  family_aid: '#FFD966',
  personal: '#4AD690',
  savings: '#30C58D',
};
const PRIORITIES = ['essential', 'commitment', 'flexible'];
const ENTRY_DIRECTIONS = ['expense', 'income', 'expected'];
const VAULT_TYPES = ['constant', 'emergency'];
const REFLECTION_HOURS = 24;
const MONTH_RE = /^\d{4}-\d{2}$/;

const uid = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;

const TEMPLATES = [
  {
    id: 'solo',
    name: 'Só as minhas contas',
    description: 'Ideal para quem organiza apenas as próprias despesas do mês.',
    envelopes: [
      { name: 'Táxi / Transporte', type: 'fixed', priority: 'essential', monthlyLimit: 0 },
      { name: 'Alimentação', type: 'cap', priority: 'essential', monthlyLimit: 0 },
      { name: 'Renda / Moradia', type: 'fixed', priority: 'essential', monthlyLimit: 0 },
      { name: 'Cuidados pessoais', type: 'personal', priority: 'flexible', monthlyLimit: 0 },
    ],
  },
  {
    id: 'family',
    name: 'Ajudo familiares',
    description: 'Inclui um fundo fixo de auxílio familiar para manter o controle.',
    envelopes: [
      { name: 'Táxi / Transporte', type: 'fixed', priority: 'essential', monthlyLimit: 0 },
      { name: 'Alimentação', type: 'cap', priority: 'essential', monthlyLimit: 0 },
      { name: 'Renda / Moradia', type: 'fixed', priority: 'essential', monthlyLimit: 0 },
      { name: 'Fundo de Auxílio Familiar', type: 'family_aid', priority: 'commitment', monthlyLimit: 0 },
      { name: 'Cuidados pessoais', type: 'personal', priority: 'flexible', monthlyLimit: 0 },
    ],
  },
  {
    id: 'multi_home',
    name: 'Sustento mais de uma casa',
    description: 'Para quem apoia várias casas, irmãos e despesas próprias.',
    envelopes: [
      { name: 'Casa 1', type: 'family_aid', priority: 'commitment', monthlyLimit: 0 },
      { name: 'Casa 2', type: 'family_aid', priority: 'commitment', monthlyLimit: 0 },
      { name: 'Irmãos', type: 'family_aid', priority: 'commitment', monthlyLimit: 0 },
      { name: 'Táxi / Transporte', type: 'fixed', priority: 'essential', monthlyLimit: 0 },
      { name: 'Alimentação', type: 'cap', priority: 'essential', monthlyLimit: 0 },
      { name: 'Renda / Moradia', type: 'fixed', priority: 'essential', monthlyLimit: 0 },
      { name: 'Cuidados pessoais e higiene', type: 'personal', priority: 'flexible', monthlyLimit: 0 },
    ],
  },
];

/**
 * Garante que apenas utilizadores autenticados, não bloqueados e com conta
 * verificada (emailVerified !== false) acedem ao módulo de orçamento.
 */
function requireVerifiedBudgetUser(ctx) {
  const user = requireUser(ctx);
  if (user.emailVerified === false) {
    throw new HttpError(
      403,
      'Apenas contas verificadas podem aceder ao Meu Orçamento. Confirme o seu e-mail para continuar.',
      'EMAIL_NOT_VERIFIED',
    );
  }
  return user;
}

function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}

function normalizeMonth(value) {
  const month = String(value || currentMonth()).trim();
  if (!MONTH_RE.test(month)) {
    throw new HttpError(400, 'Formato de mês inválido. Use AAAA-MM.', 'INVALID_MONTH');
  }
  return month;
}

function parseAmount(value, { allowZero = false, label = 'O valor' } = {}) {
  const num = Number(value);
  if (!Number.isFinite(num) || (allowZero ? num < 0 : num <= 0) || num > 1_000_000_000) {
    const rule = allowZero ? 'zero ou superior' : 'superior a zero';
    throw new HttpError(400, `${label} deve ser ${rule}.`, 'INVALID_AMOUNT');
  }
  return Math.round(num * 100) / 100;
}

function getMicroSavings(user) {
  const raw = user.budgetProfile?.microSavings && typeof user.budgetProfile.microSavings === 'object'
    ? user.budgetProfile.microSavings
    : {};
  const rate = Number(raw.savingsRate);
  const roundingUnit = Number(raw.roundingUnit);
  const depositThreshold = Number(raw.depositThreshold);
  const monthlyCap = Number(raw.monthlyCap);
  return {
    enabled: Boolean(raw.enabled),
    savingsRate: Number.isFinite(rate) && rate >= 1 && rate <= 20 ? Math.round(rate * 10) / 10 : 3,
    roundingUnit: [0, 100, 500, 1000].includes(roundingUnit) ? roundingUnit : 500,
    depositThreshold: Number.isFinite(depositThreshold) && depositThreshold >= 500 ? depositThreshold : 2000,
    monthlyCap: Number.isFinite(monthlyCap) && monthlyCap >= 0 ? monthlyCap : 0,
    virtualBalance: Number.isFinite(Number(raw.virtualBalance)) ? Math.max(0, Math.round(Number(raw.virtualBalance) * 100) / 100) : 0,
    totalConverted: Number.isFinite(Number(raw.totalConverted)) ? Math.max(0, Math.round(Number(raw.totalConverted) * 100) / 100) : 0,
    updatedAt: raw.updatedAt || null,
  };
}

function getReflectionRequests(user) {
  const raw = user.budgetProfile?.reflectionRequests;
  return Array.isArray(raw) ? raw : [];
}

function getProfile(user) {
  const raw = user.budgetProfile && typeof user.budgetProfile === 'object' ? user.budgetProfile : {};
  return {
    incomeMode: INCOME_MODES.includes(raw.incomeMode) ? raw.incomeMode : 'fixed',
    monthlySalary: Number.isFinite(Number(raw.monthlySalary)) ? Number(raw.monthlySalary) : 0,
    configured: Boolean(raw.configured),
    skipped: Boolean(raw.skipped),
    updatedAt: raw.updatedAt || null,
    microSavings: getMicroSavings(user),
    reflectionRequests: getReflectionRequests(user),
  };
}

function computeMicroSavingsPlan(effectiveIncome, micro, monthEntries) {
  const monthlyTotal = Math.round(effectiveIncome * (micro.savingsRate / 100) * 100) / 100;
  const monthlyConstant = Math.round((monthlyTotal / 2) * 100) / 100;
  const monthlyEmergency = Math.round((monthlyTotal - monthlyConstant) * 100) / 100;
  const monthRoundUp = Math.round(
    monthEntries
      .filter((entry) => entry.direction === 'expense')
      .reduce((sum, entry) => sum + Number(entry.roundUpAmount || 0), 0) * 100,
  ) / 100;

  return {
    ...micro,
    monthRoundUp,
    readyToDeposit: micro.virtualBalance >= micro.depositThreshold && micro.depositThreshold > 0,
    suggestion: {
      monthlyTotal,
      monthlyConstant,
      monthlyEmergency,
      annualTotal: Math.round(monthlyTotal * 12 * 100) / 100,
      annualConstant: Math.round(monthlyConstant * 12 * 100) / 100,
      annualEmergency: Math.round(monthlyEmergency * 12 * 100) / 100,
    },
  };
}

function computeRoundUp(amount, micro, monthEntries) {
  if (!micro.enabled || !micro.roundingUnit) return 0;
  const unit = micro.roundingUnit;
  const remainder = amount % unit;
  let roundUp = remainder > 0 ? Math.round((unit - remainder) * 100) / 100 : 0;
  if (roundUp <= 0) return 0;
  if (micro.monthlyCap > 0) {
    const alreadyThisMonth = monthEntries
      .filter((entry) => entry.direction === 'expense')
      .reduce((sum, entry) => sum + Number(entry.roundUpAmount || 0), 0);
    const remainingCap = Math.max(0, Math.round((micro.monthlyCap - alreadyThisMonth) * 100) / 100);
    roundUp = Math.min(roundUp, remainingCap);
  }
  return roundUp;
}

function buildDailySeries(monthEntries) {
  const byDay = new Map();
  for (const entry of monthEntries) {
    if (entry.direction === 'expected') continue;
    const dateKey = String(entry.createdAt || '').slice(0, 10);
    const d = new Date(entry.createdAt);
    const label = d.toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' }).toUpperCase().replace('.', '');
    const current = byDay.get(dateKey) || { label, date: dateKey, expenses: 0, income: 0 };
    if (entry.direction === 'expense') current.expenses = Math.round((current.expenses + Number(entry.amount || 0)) * 100) / 100;
    if (entry.direction === 'income') current.income = Math.round((current.income + Number(entry.amount || 0)) * 100) / 100;
    byDay.set(dateKey, current);
  }
  return Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-8);
}

function buildCategorySlices(envelopes) {
  const totals = new Map();
  for (const env of envelopes) {
    totals.set(env.type, (totals.get(env.type) || 0) + Number(env.spent || 0));
  }
  const grandTotal = Array.from(totals.values()).reduce((sum, v) => sum + v, 0);
  return ENVELOPE_TYPES
    .map((type) => {
      const value = Math.round((totals.get(type) || 0) * 100) / 100;
      return {
        type,
        label: ENVELOPE_TYPE_LABELS[type],
        value,
        percent: grandTotal > 0 ? Math.round((value / grandTotal) * 100) : 0,
        color: ENVELOPE_TYPE_COLORS[type],
      };
    })
    .filter((s) => s.value > 0);
}

function buildSummary(user, month) {
  store.state.budgets ||= [];
  store.state.budgetEntries ||= [];
  store.state.budgetDepositIntents ||= [];

  const profile = getProfile(user);
  // Isolamento estrito: filtra sempre por user.id
  const envelopesRaw = store.state.budgets.filter((env) => env.userId === user.id && env.status !== 'archived');
  const monthEntries = store.state.budgetEntries
    .filter((entry) => entry.userId === user.id && entry.month === month)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const variableIncomeTotal = monthEntries
    .filter((entry) => entry.direction === 'income')
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);

  const expectedIncomeEntries = monthEntries.filter((entry) => entry.direction === 'expected');
  const expectedIncomeTotal = Math.round(
    expectedIncomeEntries.reduce((sum, entry) => sum + Number(entry.amount || 0), 0) * 100,
  ) / 100;

  const effectiveIncome = profile.incomeMode === 'variable'
    ? variableIncomeTotal
    : (profile.monthlySalary || 0);

  const envelopes = envelopesRaw.map((env) => {
    const spent = monthEntries
      .filter((entry) => entry.direction === 'expense' && entry.envelopeId === env.id)
      .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
    const limit = Number(env.monthlyLimit || 0);
    const remaining = Math.max(0, Math.round((limit - spent) * 100) / 100);
    const percentUsed = limit > 0 ? Math.round((spent / limit) * 100) : 0;
    const alertLevel = limit > 0 && spent >= limit
      ? 'exceeded'
      : limit > 0 && percentUsed >= 80
        ? 'warning'
        : 'ok';

    return { ...env, spent: Math.round(spent * 100) / 100, remaining, percentUsed, alertLevel };
  });

  const totalAllocated = Math.round(envelopes.reduce((sum, env) => sum + Number(env.monthlyLimit || 0), 0) * 100) / 100;
  const totalSpent = Math.round(
    monthEntries
      .filter((entry) => entry.direction === 'expense')
      .reduce((sum, entry) => sum + Number(entry.amount || 0), 0) * 100,
  ) / 100;
  const freeToAllocate = Math.round((effectiveIncome - totalAllocated) * 100) / 100;
  const remainingIncome = Math.round((effectiveIncome - totalSpent) * 100) / 100;
  const tightMonth = effectiveIncome > 0 && totalAllocated >= effectiveIncome;
  const microSavings = computeMicroSavingsPlan(effectiveIncome, profile.microSavings, monthEntries);

  const untouchableBalance = Math.round(Number(availableBalance(user.id) || 0) * 100) / 100;
  const freeToSpend = Math.max(0, Math.round((effectiveIncome - totalSpent - microSavings.virtualBalance) * 100) / 100);
  const nowMs = Date.now();
  const allReflections = profile.reflectionRequests
    .map((req) => {
      const remainingMs = Math.max(0, new Date(req.unlocksAt).getTime() - nowMs);
      const effectiveStatus = req.status === 'cooling_off' && remainingMs === 0 ? 'ready' : req.status;
      return { ...req, status: effectiveStatus, remainingSeconds: Math.ceil(remainingMs / 1000) };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  const activeReflections = allReflections.filter((req) => req.status === 'cooling_off' || req.status === 'ready');
  const walletDeposits = store.state.budgetDepositIntents
    .filter((dep) => dep.userId === user.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 25);

  const initials = String(user.name || user.email || 'MJ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'MJ';

  return {
    month,
    user: { id: user.id, name: user.name || user.email, email: user.email, initials, emailVerified: user.emailVerified !== false },
    profile: {
      incomeMode: profile.incomeMode,
      monthlySalary: profile.monthlySalary,
      configured: profile.configured,
      skipped: profile.skipped,
      updatedAt: profile.updatedAt,
    },
    income: {
      mode: profile.incomeMode,
      fixedSalary: profile.monthlySalary,
      variableLogged: Math.round(variableIncomeTotal * 100) / 100,
      expectedPending: expectedIncomeTotal,
      effectiveIncome: Math.round(effectiveIncome * 100) / 100,
    },
    totals: {
      allocated: totalAllocated,
      spent: totalSpent,
      freeToAllocate,
      remainingIncome,
      tightMonth,
      message: tightMonth
        ? 'Este mês o seu orçamento está 100% comprometido. Priorize os essenciais primeiro.'
        : null,
    },
    shield: {
      freeToSpend,
      untouchableBalance,
      expectedPending: expectedIncomeTotal,
      expectedCount: expectedIncomeEntries.length,
      virtualMicroSavings: microSavings.virtualBalance,
      reflectionHours: REFLECTION_HOURS,
      activeReflections,
      allReflections,
    },
    microSavings,
    envelopes,
    expectedEntries: expectedIncomeEntries,
    entries: monthEntries.filter((entry) => entry.direction !== 'expected').slice(0, 100),
    walletDeposits,
    charts: {
      dailySeries: buildDailySeries(monthEntries),
      byCategory: buildCategorySlices(envelopes),
    },
    counts: {
      envelopesOk: envelopes.filter((e) => e.alertLevel === 'ok').length,
      envelopesWarning: envelopes.filter((e) => e.alertLevel === 'warning').length,
      envelopesExceeded: envelopes.filter((e) => e.alertLevel === 'exceeded').length,
      envelopesTotal: envelopes.length,
    },
  };
}

function maybeNotifyEnvelopeThreshold(userId, envelope, month, previousSpent, newSpent) {
  const limit = Number(envelope.monthlyLimit || 0);
  if (limit <= 0) return;
  const prevPct = (previousSpent / limit) * 100;
  const newPct = (newSpent / limit) * 100;

  if (prevPct < 100 && newPct >= 100) {
    notifications.addNotification(userId, {
      title: `Limite atingido: ${envelope.name}`,
      body: `Chegou a ${Math.round(newPct)}% do limite mensal de ${envelope.name} (${month}).`,
      type: 'budget',
      data: { envelopeId: envelope.id, month, threshold: 100 },
      url: '/orcamento',
    });
  } else if (prevPct < 80 && newPct >= 80) {
    notifications.addNotification(userId, {
      title: `Atenção ao limite: ${envelope.name}`,
      body: `Já usou ${Math.round(newPct)}% do limite mensal de ${envelope.name} (${month}).`,
      type: 'budget',
      data: { envelopeId: envelope.id, month, threshold: 80 },
      url: '/orcamento',
    });
  }
}

module.exports = function registerBudgetRoutes(app) {
  app.get('/api/me/budgets/templates', async (ctx) => {
    requireVerifiedBudgetUser(ctx);
    return { body: { templates: TEMPLATES } };
  });

  app.get('/api/me/budgets/summary', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const month = normalizeMonth(ctx.query?.month);
    return { body: buildSummary(user, month) };
  });

  app.put('/api/me/budgets/profile', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const month = normalizeMonth(ctx.body?.month);
    const current = getProfile(user);

    if (ctx.body?.skip === true) {
      user.budgetProfile = { ...current, skipped: true, updatedAt: new Date().toISOString() };
      store.save();
      return { body: buildSummary(user, month) };
    }

    const incomeMode = String(ctx.body?.incomeMode || current.incomeMode);
    if (!INCOME_MODES.includes(incomeMode)) {
      throw new HttpError(400, 'Escolha um modo de renda válido: fixa ou variável.', 'INVALID_INCOME_MODE');
    }

    const monthlySalary = ctx.body?.monthlySalary !== undefined
      ? parseAmount(ctx.body.monthlySalary, { allowZero: true, label: 'O salário mensal' })
      : current.monthlySalary;

    user.budgetProfile = {
      ...current,
      incomeMode,
      monthlySalary,
      configured: true,
      skipped: false,
      updatedAt: new Date().toISOString(),
    };
    store.save();
    return { body: buildSummary(user, month) };
  });

  app.post('/api/me/budgets/apply-template', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const templateId = String(ctx.body?.templateId || '').trim();
    const template = TEMPLATES.find((item) => item.id === templateId);
    if (!template) throw new HttpError(400, 'Modelo de orçamento não encontrado.', 'INVALID_TEMPLATE');

    store.state.budgets ||= [];
    store.state.budgetEntries ||= [];

    if (ctx.body?.replace) {
      const removedIds = new Set(store.state.budgets.filter((env) => env.userId === user.id).map((env) => env.id));
      store.state.budgets = store.state.budgets.filter((env) => env.userId !== user.id);
      store.state.budgetEntries = store.state.budgetEntries.filter(
        (entry) => !(entry.userId === user.id && removedIds.has(entry.envelopeId)),
      );
    }

    const existingNames = new Set(
      store.state.budgets.filter((env) => env.userId === user.id).map((env) => env.name.toLowerCase()),
    );
    const now = new Date().toISOString();
    const created = [];

    for (const item of template.envelopes) {
      if (existingNames.has(item.name.toLowerCase())) continue;
      const envelope = {
        id: uid('env'),
        userId: user.id,
        name: item.name,
        type: item.type,
        priority: item.priority,
        monthlyLimit: item.monthlyLimit,
        notes: '',
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      store.state.budgets.push(envelope);
      created.push(envelope);
    }

    store.save();
    const month = normalizeMonth(ctx.body?.month);
    return { status: 201, body: { created, summary: buildSummary(user, month) } };
  });

  app.post('/api/me/budgets/envelopes', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const name = String(ctx.body?.name || '').trim();
    const type = String(ctx.body?.type || 'cap');
    const priority = String(ctx.body?.priority || 'essential');
    const notes = String(ctx.body?.notes || '').trim().slice(0, 200);

    if (name.length < 2 || name.length > 60) {
      throw new HttpError(400, 'Indique um nome válido para o envelope (2 a 60 caracteres).', 'INVALID_ENVELOPE_NAME');
    }
    if (!ENVELOPE_TYPES.includes(type)) throw new HttpError(400, 'Tipo de envelope inválido.', 'INVALID_ENVELOPE_TYPE');
    if (!PRIORITIES.includes(priority)) throw new HttpError(400, 'Prioridade de envelope inválida.', 'INVALID_PRIORITY');
    const monthlyLimit = parseAmount(ctx.body?.monthlyLimit ?? 0, { allowZero: true, label: 'O limite mensal' });

    const now = new Date().toISOString();
    const envelope = {
      id: uid('env'),
      userId: user.id,
      name,
      type,
      priority,
      monthlyLimit,
      notes,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    store.state.budgets ||= [];
    store.state.budgets.push(envelope);
    store.save();
    return { status: 201, body: { envelope } };
  });

  app.patch('/api/me/budgets/envelopes/:id', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const envelope = (store.state.budgets || []).find((item) => item.id === ctx.params.id && item.userId === user.id);
    if (!envelope) throw new HttpError(404, 'Envelope não encontrado.', 'ENVELOPE_NOT_FOUND');

    if (ctx.body?.name !== undefined) {
      const name = String(ctx.body.name || '').trim();
      if (name.length < 2 || name.length > 60) {
        throw new HttpError(400, 'Indique um nome válido para o envelope (2 a 60 caracteres).', 'INVALID_ENVELOPE_NAME');
      }
      envelope.name = name;
    }
    if (ctx.body?.type !== undefined) {
      if (!ENVELOPE_TYPES.includes(ctx.body.type)) throw new HttpError(400, 'Tipo de envelope inválido.', 'INVALID_ENVELOPE_TYPE');
      envelope.type = ctx.body.type;
    }
    if (ctx.body?.priority !== undefined) {
      if (!PRIORITIES.includes(ctx.body.priority)) throw new HttpError(400, 'Prioridade de envelope inválida.', 'INVALID_PRIORITY');
      envelope.priority = ctx.body.priority;
    }
    if (ctx.body?.monthlyLimit !== undefined) {
      envelope.monthlyLimit = parseAmount(ctx.body.monthlyLimit, { allowZero: true, label: 'O limite mensal' });
    }
    if (ctx.body?.notes !== undefined) envelope.notes = String(ctx.body.notes || '').trim().slice(0, 200);
    if (ctx.body?.status !== undefined) {
      if (ctx.body.status !== 'active' && ctx.body.status !== 'archived') {
        throw new HttpError(400, 'Estado de envelope inválido.', 'INVALID_STATUS');
      }
      envelope.status = ctx.body.status;
    }

    envelope.updatedAt = new Date().toISOString();
    store.save();
    return { body: { envelope } };
  });

  app.delete('/api/me/budgets/envelopes/:id', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    store.state.budgets ||= [];
    store.state.budgetEntries ||= [];
    const index = store.state.budgets.findIndex((item) => item.id === ctx.params.id && item.userId === user.id);
    if (index === -1) throw new HttpError(404, 'Envelope não encontrado.', 'ENVELOPE_NOT_FOUND');
    const [removed] = store.state.budgets.splice(index, 1);
    store.state.budgetEntries = store.state.budgetEntries.filter(
      (entry) => !(entry.userId === user.id && entry.envelopeId === removed.id),
    );
    store.save();
    return { body: { ok: true, id: removed.id } };
  });

  app.post('/api/me/budgets/entries', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const direction = String(ctx.body?.direction || 'expense');
    if (!ENTRY_DIRECTIONS.includes(direction)) {
      throw new HttpError(400, 'Direção inválida. Use expense, income ou expected.', 'INVALID_DIRECTION');
    }
    const amount = parseAmount(ctx.body?.amount, { allowZero: false, label: 'O valor do registo' });
    const month = normalizeMonth(ctx.body?.month);
    const note = String(ctx.body?.note || '').trim().slice(0, 140);

    store.state.budgets ||= [];
    store.state.budgetEntries ||= [];

    let envelope = null;
    let previousSpent = 0;
    if (direction === 'expense') {
      const envelopeId = String(ctx.body?.envelopeId || '').trim();
      envelope = store.state.budgets.find((item) => item.id === envelopeId && item.userId === user.id);
      if (!envelope) {
        throw new HttpError(400, 'Escolha um envelope válido para registar esta saída.', 'ENVELOPE_REQUIRED');
      }
      previousSpent = store.state.budgetEntries
        .filter((item) => item.userId === user.id && item.month === month && item.direction === 'expense' && item.envelopeId === envelope.id)
        .reduce((sum, item) => sum + Number(item.amount || 0), 0);
    }

    const monthEntriesBefore = store.state.budgetEntries.filter((item) => item.userId === user.id && item.month === month);
    const microBefore = getMicroSavings(user);
    const roundUpAmount = direction === 'expense' ? computeRoundUp(amount, microBefore, monthEntriesBefore) : 0;

    const entry = {
      id: uid('bgt'),
      userId: user.id,
      direction,
      envelopeId: envelope ? envelope.id : null,
      amount,
      roundUpAmount,
      month,
      note,
      createdAt: new Date().toISOString(),
    };
    store.state.budgetEntries.push(entry);

    if (roundUpAmount > 0) {
      const nextBalance = Math.round((microBefore.virtualBalance + roundUpAmount) * 100) / 100;
      user.budgetProfile = {
        ...getProfile(user),
        microSavings: { ...microBefore, virtualBalance: nextBalance, updatedAt: new Date().toISOString() },
      };
      if (microBefore.virtualBalance < microBefore.depositThreshold && nextBalance >= microBefore.depositThreshold) {
        notifications.addNotification(user.id, {
          title: 'Micro-sobras prontas para depósito',
          body: `As suas micro-sobras já somam ${nextBalance} AOA. Converta no ecrã Poupar.`,
          type: 'budget',
          data: { virtualBalance: nextBalance, depositThreshold: microBefore.depositThreshold },
          url: '/orcamento',
        });
      }
    }
    store.save();

    if (envelope) maybeNotifyEnvelopeThreshold(user.id, envelope, month, previousSpent, previousSpent + amount);
    return { status: 201, body: { entry, summary: buildSummary(user, month) } };
  });

  app.delete('/api/me/budgets/entries/:id', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    store.state.budgetEntries ||= [];
    const index = store.state.budgetEntries.findIndex((item) => item.id === ctx.params.id && item.userId === user.id);
    if (index === -1) throw new HttpError(404, 'Registo não encontrado.', 'ENTRY_NOT_FOUND');
    const [removed] = store.state.budgetEntries.splice(index, 1);
    if (removed.roundUpAmount > 0) {
      const currentProfile = getProfile(user);
      const currentMicro = currentProfile.microSavings;
      user.budgetProfile = {
        ...currentProfile,
        microSavings: {
          ...currentMicro,
          virtualBalance: Math.max(0, Math.round((currentMicro.virtualBalance - Number(removed.roundUpAmount)) * 100) / 100),
          updatedAt: new Date().toISOString(),
        },
      };
    }
    store.save();
    return { body: { ok: true, id: removed.id, summary: buildSummary(user, removed.month) } };
  });

  app.post('/api/me/budgets/entries/:id/confirm-income', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const entry = (store.state.budgetEntries || []).find((item) => item.id === ctx.params.id && item.userId === user.id);
    if (!entry) throw new HttpError(404, 'Registo não encontrado.', 'ENTRY_NOT_FOUND');
    if (entry.direction !== 'expected') {
      throw new HttpError(400, 'Este registo não está pendente na lista "A Receber".', 'NOT_EXPECTED_ENTRY');
    }
    const month = normalizeMonth(ctx.body?.month || entry.month);
    if (ctx.body?.amount !== undefined) {
      entry.amount = parseAmount(ctx.body.amount, { allowZero: false, label: 'O valor confirmado' });
    }
    entry.direction = 'income';
    entry.month = month;
    entry.confirmedAt = new Date().toISOString();
    store.save();
    return { body: { entry, summary: buildSummary(user, month) } };
  });

  app.put('/api/me/budgets/micro-savings', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const month = normalizeMonth(ctx.body?.month);
    const currentProfile = getProfile(user);
    const current = currentProfile.microSavings;

    const savingsRate = ctx.body?.savingsRate !== undefined ? Number(ctx.body.savingsRate) : current.savingsRate;
    if (!Number.isFinite(savingsRate) || savingsRate < 1 || savingsRate > 20) {
      throw new HttpError(400, 'A taxa de poupança deve estar entre 1% e 20%.', 'INVALID_SAVINGS_RATE');
    }
    const roundingUnit = ctx.body?.roundingUnit !== undefined ? Number(ctx.body.roundingUnit) : current.roundingUnit;
    if (![0, 100, 500, 1000].includes(roundingUnit)) {
      throw new HttpError(400, 'Unidade de arredondamento inválida (0, 100, 500 ou 1000).', 'INVALID_ROUNDING_UNIT');
    }
    const depositThreshold = ctx.body?.depositThreshold !== undefined
      ? parseAmount(ctx.body.depositThreshold, { allowZero: false, label: 'O valor mínimo para depósito' })
      : current.depositThreshold;
    const monthlyCap = ctx.body?.monthlyCap !== undefined
      ? parseAmount(ctx.body.monthlyCap, { allowZero: true, label: 'O teto mensal de micro-sobras' })
      : current.monthlyCap;

    user.budgetProfile = {
      ...currentProfile,
      microSavings: {
        ...current,
        enabled: ctx.body?.enabled !== undefined ? Boolean(ctx.body.enabled) : current.enabled,
        savingsRate: Math.round(savingsRate * 10) / 10,
        roundingUnit,
        depositThreshold,
        monthlyCap,
        updatedAt: new Date().toISOString(),
      },
    };
    store.save();
    return { body: buildSummary(user, month) };
  });

  app.post('/api/me/budgets/savings-deposit-intent', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const month = normalizeMonth(ctx.body?.month);
    const source = ctx.body?.source === 'micro_savings' ? 'micro_savings' : 'calculated_savings';
    const currentProfile = getProfile(user);
    const summaryNow = buildSummary(user, month);

    const requestedRate = ctx.body?.savingsRate !== undefined
      ? Number(ctx.body.savingsRate)
      : currentProfile.microSavings.savingsRate;
    const savingsRate = Number.isFinite(requestedRate) && requestedRate >= 1 && requestedRate <= 20
      ? Math.round(requestedRate * 10) / 10
      : currentProfile.microSavings.savingsRate;

    const calculated = source === 'micro_savings'
      ? currentProfile.microSavings.virtualBalance
      : Math.round(summaryNow.income.effectiveIncome * (savingsRate / 100) * 100) / 100;
    const amount = parseAmount(ctx.body?.amount !== undefined ? ctx.body.amount : calculated, {
      allowZero: false,
      label: 'O valor do depósito',
    });

    if (source === 'micro_savings' && amount > currentProfile.microSavings.virtualBalance) {
      throw new HttpError(400, 'Valor superior ao saldo virtual de micro-sobras.', 'INVALID_MICRO_AMOUNT');
    }

    if (source === 'calculated_savings' && savingsRate !== currentProfile.microSavings.savingsRate) {
      user.budgetProfile = {
        ...currentProfile,
        microSavings: { ...currentProfile.microSavings, savingsRate, updatedAt: new Date().toISOString() },
      };
    }

    const budgetRef = `MBO-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const intent = {
      id: uid('wdep'),
      userId: user.id,
      budgetRef,
      mandaJaReferenceId: null,
      amount,
      source,
      savingsRate,
      month,
      note: source === 'micro_savings'
        ? 'Depósito de micro-sobras acumuladas'
        : `Poupança mensal calculada (${savingsRate}%)`,
      status: 'pending',
      createdAt: new Date().toISOString(),
      confirmedAt: null,
    };

    store.state.budgetDepositIntents ||= [];
    store.state.budgetDepositIntents.push(intent);
    store.save();

    const returnUrl = `/orcamento?tab=poupar&budgetRef=${encodeURIComponent(budgetRef)}`;
    const depositUrl = `/application?screen=deposit&amount=${encodeURIComponent(String(amount))}&source=orcamento&budgetRef=${encodeURIComponent(budgetRef)}&returnUrl=${encodeURIComponent(returnUrl)}`;

    notifications.addNotification(user.id, {
      title: 'Depósito de poupança iniciado',
      body: `Pedido de ${amount.toLocaleString('pt-PT', { minimumFractionDigits: 2 })} AOA (${budgetRef}) preparado para pagamento.`,
      type: 'deposit',
      data: { budgetRef, amount, source },
      url: '/orcamento',
    });

    return { status: 201, body: { intent, depositUrl, summary: buildSummary(user, month) } };
  });

  app.post('/api/me/budgets/reflection-withdrawal', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const month = normalizeMonth(ctx.body?.month);
    const amount = parseAmount(ctx.body?.amount, { allowZero: false, label: 'O valor pretendido' });
    const vaultType = String(ctx.body?.vaultType || 'constant');
    if (!VAULT_TYPES.includes(vaultType)) {
      throw new HttpError(400, 'Tipo de cofre inválido. Use constant ou emergency.', 'INVALID_VAULT_TYPE');
    }
    const reason = String(ctx.body?.reason || '').trim().slice(0, 200);
    const isEmergency = Boolean(ctx.body?.isEmergency);
    const now = new Date();
    const requiresPause = vaultType === 'constant';
    const unlocksAt = requiresPause
      ? new Date(now.getTime() + REFLECTION_HOURS * 60 * 60 * 1000).toISOString()
      : now.toISOString();

    const request = {
      id: uid('ref'),
      amount,
      vaultType,
      reason,
      isEmergency,
      status: requiresPause ? 'cooling_off' : 'ready',
      createdAt: now.toISOString(),
      unlocksAt,
    };

    const currentProfile = getProfile(user);
    user.budgetProfile = {
      ...currentProfile,
      reflectionRequests: [...currentProfile.reflectionRequests, request].slice(-25),
      updatedAt: now.toISOString(),
    };
    store.save();

    if (requiresPause) {
      notifications.addNotification(user.id, {
        title: 'Pausa de reflexão ativada (24h)',
        body: `O pedido de ${amount} AOA da Poupança Constante entrou em pausa.`,
        type: 'budget',
        data: { reflectionId: request.id, unlocksAt },
        url: '/orcamento',
      });
    }

    return { status: 201, body: { request, summary: buildSummary(user, month) } };
  });

  app.post('/api/me/budgets/reflection-withdrawal/:id/cancel', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const month = normalizeMonth(ctx.body?.month);
    const currentProfile = getProfile(user);
    const request = currentProfile.reflectionRequests.find((item) => item.id === ctx.params.id);
    if (!request) throw new HttpError(404, 'Pedido de reflexão não encontrado.', 'REFLECTION_NOT_FOUND');
    if (request.status === 'proceeded') throw new HttpError(400, 'Este pedido já foi concluído.', 'ALREADY_PROCEEDED');
    request.status = 'cancelled';
    request.cancelledAt = new Date().toISOString();
    user.budgetProfile = { ...currentProfile, updatedAt: new Date().toISOString() };
    store.save();
    return { body: { request, summary: buildSummary(user, month) } };
  });

  app.post('/api/me/budgets/reflection-withdrawal/:id/proceed', async (ctx) => {
    const user = requireVerifiedBudgetUser(ctx);
    const month = normalizeMonth(ctx.body?.month);
    const currentProfile = getProfile(user);
    const request = currentProfile.reflectionRequests.find((item) => item.id === ctx.params.id);
    if (!request) throw new HttpError(404, 'Pedido de reflexão não encontrado.', 'REFLECTION_NOT_FOUND');
    if (request.status === 'cancelled') throw new HttpError(400, 'Este pedido foi cancelado.', 'REFLECTION_CANCELLED');

    const remainingMs = new Date(request.unlocksAt).getTime() - Date.now();
    if (remainingMs > 0) {
      const remainingHours = Math.ceil(remainingMs / (60 * 60 * 1000));
      throw new HttpError(409, `Pausa anti-impulso ainda ativa. Aguarde cerca de ${remainingHours}h.`, 'REFLECTION_ACTIVE');
    }

    request.status = 'proceeded';
    request.proceededAt = new Date().toISOString();
    user.budgetProfile = { ...currentProfile, updatedAt: new Date().toISOString() };
    store.save();
    return { body: { request, summary: buildSummary(user, month) } };
  });
};
