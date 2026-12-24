'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const TOKEN_KEY = 'mandaja_token';
const OFFLINE_SNAPSHOT_PREFIX = 'mandaja_offline_snapshot:';
const THEME_KEY = 'mandaja_theme';
function applyTheme(theme) {
  const value = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = value;
  const selector = document.querySelector('#theme-select');
  if (selector) selector.value = value;
}
applyTheme(localStorage.getItem(THEME_KEY));

const state = {
  token: localStorage.getItem(TOKEN_KEY),
  verificationEmail: null,
  me: null,
  deposits: [],
  notifications: [],
  goals: [],
  budgetSummary: null,
  budgetTemplates: [],
  budgetTab: 'overview',
  withdrawals: [],
  supportTickets: [],
  notificationBaselineLoaded: false,
  soundEnabled: localStorage.getItem('mandaja_notification_sounds') !== 'false',
  unread: 0,
  screen: 'home',
  offlineMode: false,
};

const NOTIFICATION_SOUNDS = {
  general: '/toqueGeral.mp3',
  deposit: '/toqueManda-ja.wav',
  withdrawal: '/toqueSaque.mp3',
};
const notificationAudio = new Map();
const pendingNotificationSounds = [];
let notificationAudioPrimed = false;

function getNotificationAudio(src) {
  if (!notificationAudio.has(src)) {
    const audio = new Audio(src);
    audio.preload = 'auto';
    notificationAudio.set(src, audio);
  }
  return notificationAudio.get(src);
}

function playNotificationSound(notification) {
  if (!state.soundEnabled) return;
  const src = notification.type === 'deposit'
    ? NOTIFICATION_SOUNDS.deposit
    : notification.type === 'withdrawal'
      ? NOTIFICATION_SOUNDS.withdrawal
      : NOTIFICATION_SOUNDS.general;
  const audio = getNotificationAudio(src);
  audio.currentTime = 0;
  audio.volume = 0.75;
  audio.play().catch(() => pendingNotificationSounds.push(src));
}

function unlockNotificationSounds() {
  if (!notificationAudioPrimed) {
    notificationAudioPrimed = true;
    const queuedSources = new Set(pendingNotificationSounds);
    Object.values(NOTIFICATION_SOUNDS).forEach((src) => {
      if (queuedSources.has(src)) return;
      const audio = getNotificationAudio(src);
      audio.muted = true;
      const playing = audio.play();
      if (playing?.then) playing.then(() => {
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
      }).catch(() => { audio.muted = false; });
    });
  }
  while (pendingNotificationSounds.length) {
    const src = pendingNotificationSounds.shift();
    const audio = getNotificationAudio(src);
    audio.muted = false;
    audio.currentTime = 0;
    audio.volume = 0.75;
    audio.play().catch(() => pendingNotificationSounds.unshift(src));
  }
}

const money = (value) => new Intl.NumberFormat('pt-PT', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(Number(value || 0));

function formatAmountInput(value) {
  const normalized = String(value ?? '').replace(/\s/g, '').replace(/[^\d,]/g, '');
  if (!normalized) return '';
  const parts = normalized.split(',');
  const whole = parts[0].replace(/\D/g, '');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (parts.length < 2) return grouped;
  return `${grouped},${parts.slice(1).join('').replace(/\D/g, '').slice(0, 2)}`;
}

function parseAmountInput(value) {
  const normalized = String(value ?? '').replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  return normalized ? Number(normalized) : NaN;
}

function bindAmountInputs(root = document) {
  $$('[data-thousands]', root).forEach((input) => {
    if (input.dataset.formatBound) return;
    input.dataset.formatBound = 'true';
    input.value = formatAmountInput(input.value);
    input.addEventListener('input', () => {
      const before = input.value;
      const cursor = input.selectionStart ?? before.length;
      const left = before.slice(0, cursor);
      const digitsBefore = left.replace(/\D/g, '').length;
      const commaBefore = left.includes(',');
      const decimalDigitsBefore = commaBefore ? left.slice(left.indexOf(',') + 1).replace(/\D/g, '').length : 0;
      const formatted = formatAmountInput(before);
      input.value = formatted;
      let nextCursor = 0;
      if (commaBefore && formatted.includes(',')) {
        nextCursor = formatted.indexOf(',') + 1 + decimalDigitsBefore;
      } else if (digitsBefore > 0) {
        let digitsSeen = 0;
        for (; nextCursor < formatted.length; nextCursor++) {
          if (/\d/.test(formatted[nextCursor]) && ++digitsSeen >= digitsBefore) {
            nextCursor++;
            break;
          }
        }
      }
      try { input.setSelectionRange(nextCursor, nextCursor); } catch { /* input without text selection */ }
    });
    input.addEventListener('blur', () => {
      if (input.value.endsWith(',')) input.value = input.value.slice(0, -1);
    });
  });
}

function offlineSnapshotKey() {
  if (!state.token) {
    const lastUserId = localStorage.getItem('mandaja_last_user_id');
    return lastUserId ? `${OFFLINE_SNAPSHOT_PREFIX}${lastUserId}` : null;
  }
  try {
    const payload = state.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '=')));
    if (!claims.sub || (claims.exp && claims.exp <= Math.floor(Date.now() / 1000))) {
      const lastUserId = localStorage.getItem('mandaja_last_user_id');
      return lastUserId ? `${OFFLINE_SNAPSHOT_PREFIX}${lastUserId}` : null;
    }
    return `${OFFLINE_SNAPSHOT_PREFIX}${claims.sub}`;
  } catch { return null; }
}

function readOfflineSnapshot() {
  const key = offlineSnapshotKey();
  if (!key) return null;
  try {
    const snapshot = JSON.parse(localStorage.getItem(key) || 'null');
    return snapshot?.me?.user?.id && key === `${OFFLINE_SNAPSHOT_PREFIX}${snapshot.me.user.id}` ? snapshot : null;
  } catch { return null; }
}

function saveOfflineSnapshot() {
  const key = state.me?.user?.id ? `${OFFLINE_SNAPSHOT_PREFIX}${state.me.user.id}` : null;
  if (!key) return;
  try {
    localStorage.setItem('mandaja_last_user_id', state.me.user.id);
    localStorage.setItem(key, JSON.stringify({
      me: state.me,
      deposits: state.deposits,
      notifications: state.notifications,
      goals: state.goals,
      withdrawals: state.withdrawals,
      savedAt: new Date().toISOString(),
    }));
  } catch { /* Offline data is optional when browser storage is unavailable. */ }
}

function restoreOfflineSnapshot(snapshot) {
  state.me = snapshot.me;
  state.deposits = Array.isArray(snapshot.deposits) ? snapshot.deposits : [];
  state.notifications = Array.isArray(snapshot.notifications) ? snapshot.notifications : [];
  state.goals = Array.isArray(snapshot.goals) ? snapshot.goals : [];
  state.withdrawals = Array.isArray(snapshot.withdrawals) ? snapshot.withdrawals : [];
  state.unread = state.notifications.filter((item) => !item.read).length;
  state.notificationBaselineLoaded = true;
  setOfflineMode(true);
  showApp();
}

function setOfflineMode(offline) {
  state.offlineMode = Boolean(offline);
  const banner = $('#offline-banner');
  if (banner) banner.hidden = !state.offlineMode;
  $('#app-screen')?.classList.toggle('offline-mode', state.offlineMode);
}

const dateFmt = (value) => value
  ? new Intl.DateTimeFormat('pt-PT', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value))
  : '—';

function timeAgo(value) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'ontem' : `há ${days} dias`;
}

function esc(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const STATUS = {
  accepted: { label: 'Confirmado', cls: 'accepted' },
  pending: { label: 'Pendente', cls: 'pending' },
  rejected: { label: 'Recusado', cls: 'rejected' },
};

function loading(on) { $('#loading').hidden = !on; }

function toast(message, type = '') {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast ${type}`;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 4200);
}

function clearSessionState() {
  const snapshotKey = state.me?.user?.id ? `${OFFLINE_SNAPSHOT_PREFIX}${state.me.user.id}` : null;
  if (snapshotKey) localStorage.removeItem(snapshotKey);
  state.token = null;
  state.me = null;
  localStorage.removeItem(TOKEN_KEY);
}

let refreshPromise = null;
async function refreshSessionToken() {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    let response;
    try {
      response = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
    } catch {
      throw Object.assign(new Error('Sem ligação ao servidor.'), { status: 0 });
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(result?.error?.message || 'Sessão expirada.'), { status: response.status });
    }
    const token = result.accessToken || result.token;
    if (!token) throw Object.assign(new Error('Sessão expirada.'), { status: 401 });
    state.token = token;
    localStorage.setItem(TOKEN_KEY, token);
    return token;
  })().finally(() => { refreshPromise = null; });
  return refreshPromise;
}

async function api(path, options = {}) {
  if (!navigator.onLine || state.offlineMode) {
    throw Object.assign(new Error('Sem ligação ao servidor. Esta ação precisa de internet.'), { status: 0 });
  }
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  let response;
  try {
    response = await fetch(path, {
      ...options,
      credentials: 'same-origin',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Sem ligação ao servidor.'), { status: 0 });
  }

  let data = {};
  try { data = await response.json(); } catch { /* resposta vazia */ }

  if (!response.ok) {
    if (response.status === 401 && !options._retried && !path.startsWith('/api/auth/')) {
      try {
        await refreshSessionToken();
        return api(path, { ...options, _retried: true });
      } catch (refreshError) {
        if (refreshError.status === 0 || refreshError.status >= 500) throw refreshError;
      }
    }
    const error = Object.assign(new Error(data?.error?.message || 'Não foi possível concluir a operação.'), {
      status: response.status,
      code: data?.error?.code,
    });
    if (response.status === 401) {
      clearSessionState();
      showAuth();
    }
    throw error;
  }
  return data;
}

async function resumeSession() {
  if (!navigator.onLine) {
    const snapshot = readOfflineSnapshot();
    if (snapshot) restoreOfflineSnapshot(snapshot);
    else showAuth('Ligue-se à internet para iniciar sessão pela primeira vez.');
    return;
  }
  if (state.token) return loadMe();
  loading(true);
  try {
    await refreshSessionToken();
    await loadMe();
  } catch (error) {
    if (error.status === 0 || error.status >= 500) {
      const snapshot = readOfflineSnapshot();
      if (snapshot) restoreOfflineSnapshot(snapshot);
      else showAuth(error.message);
    } else {
      clearSessionState();
      showAuth();
    }
  } finally {
    loading(false);
  }
}

/* ---------------- Autenticação ---------------- */
function showAuth(message) {
  $('#app-screen').hidden = true;
  $('#auth-screen').hidden = false;
  if (message) showAuthError(message);
}

function showEmailVerification(email) {
  state.verificationEmail = String(email || '').trim().toLowerCase();
  $('#login-form').hidden = true;
  $('#register-form').hidden = true;
  $('#email-verification-form').hidden = false;
  $('#auth-hint').hidden = true;
  $('.tabs').hidden = true;
  $('.auth-switch-copy').hidden = true;
  $('#auth-title').textContent = 'Confirme o seu e-mail';
  $('#auth-description').textContent = 'Só falta mais um passo para ativar a sua conta MandaJá.';
  $('#verification-email-label').textContent = state.verificationEmail;
  $('#email-verification-form').elements.code.value = '';
  $('#email-verification-form').elements.code.focus();
}

function showAuthError(message) {
  const el = $('#auth-error');
  el.textContent = message;
  el.hidden = false;
}

async function submitAuth(form, kind) {
  const data = Object.fromEntries(new FormData(form).entries());
  if (kind === 'register' && data.password !== data.confirmPassword) {
    showAuthError('As palavras-passe não coincidem.');
    form.elements.confirmPassword.focus();
    return;
  }
  delete data.confirmPassword;
  const btn = $('button[type="submit"]', form);
  btn.disabled = true;
  $('#auth-error').hidden = true;
  loading(true);
  try {
    const result = await api(`/api/auth/${kind}`, { method: 'POST', body: data });
    if (kind === 'register' && result.requiresVerification) {
      showEmailVerification(result.email);
      showAuthError(result.message);
      return;
    }
    state.token = result.accessToken || result.token;
    localStorage.setItem(TOKEN_KEY, state.token);
    await loadMe();
  } catch (error) {
    if (kind === 'register' && error.code === 'OTP_EMAIL_FAILED') showEmailVerification(data.email);
    if (kind === 'login' && error.code === 'EMAIL_NOT_VERIFIED') showEmailVerification(data.email);
    showAuthError(error.message);
  } finally {
    btn.disabled = false;
    loading(false);
  }
}

/* ---------------- Dados e renderização ---------------- */
async function loadMe({ silent = false } = {}) {
  if (!silent) loading(true);
  try {
    if (!navigator.onLine) {
      const snapshot = readOfflineSnapshot();
      if (snapshot) restoreOfflineSnapshot(snapshot);
      else if (state.me) { setOfflineMode(true); showApp(); }
      else { setOfflineMode(true); showAuth('Ligue-se à internet para iniciar sessão pela primeira vez.'); }
      return;
    }
    const [me, deposits, notifications, goals, withdrawals, budgetSummary, budgetTemplates] = await Promise.all([
      api('/api/me'),
      api('/api/me/deposits'),
      api('/api/me/notifications'),
      api('/api/me/goals'),
      api('/api/me/withdrawals'),
      api('/api/me/budgets/summary').catch(() => null),
      api('/api/me/budgets/templates').catch(() => null),
    ]);
    const notificationStorageKey = `mandaja_notification_ids:${me.user.id}`;
    const sameUser = state.me?.user?.id === me.user.id;
    let previousIds = sameUser ? state.notifications.map((item) => item.id) : null;
    if (!previousIds) {
      try {
        const savedIds = localStorage.getItem(notificationStorageKey);
        previousIds = savedIds ? JSON.parse(savedIds) : null;
      } catch { previousIds = null; }
    }
    const previousNotificationIds = new Set(Array.isArray(previousIds) ? previousIds : []);
    const newNotifications = previousIds
      ? notifications.items.filter((item) => !previousNotificationIds.has(item.id))
      : [];
    state.me = me;
    state.deposits = deposits.deposits;
    state.notifications = notifications.items;
    state.notificationBaselineLoaded = true;
    localStorage.setItem(notificationStorageKey, JSON.stringify(notifications.items.map((item) => item.id)));
    state.unread = notifications.unread;
    state.goals = goals.goals;
    state.withdrawals = withdrawals.withdrawals;
    state.budgetSummary = budgetSummary;
    state.budgetTemplates = budgetTemplates?.templates || [];
    setOfflineMode(false);
    saveOfflineSnapshot();
    newNotifications.forEach(playNotificationSound);
    showApp();
  } catch (error) {
    if (error.status === 0 || error.status >= 500) {
      const snapshot = readOfflineSnapshot();
      if (snapshot) restoreOfflineSnapshot(snapshot);
      else showAuth(error.message);
    } else if (error.status !== 401) {
      showAuth(error.message);
    }
  } finally {
    if (!silent) loading(false);
  }
}

let notificationSyncInFlight = false;
async function syncNotifications() {
  if (notificationSyncInFlight || document.hidden || !navigator.onLine || state.offlineMode || !state.me) return;
  notificationSyncInFlight = true;
  try {
    const notifications = await api('/api/me/notifications');
    const userId = state.me?.user?.id;
    if (!userId) return;
    const notificationStorageKey = `mandaja_notification_ids:${userId}`;
    let previousIds = state.notifications.map((item) => item.id);
    if (!state.notificationBaselineLoaded) {
      try {
        const savedIds = localStorage.getItem(notificationStorageKey);
        if (savedIds) previousIds = JSON.parse(savedIds);
      } catch { /* ignore */ }
    }
    const previousSet = new Set(Array.isArray(previousIds) ? previousIds : []);
    const newNotifications = notifications.items.filter((item) => !previousSet.has(item.id));
    const changed = newNotifications.length > 0
      || notifications.unread !== state.unread
      || notifications.items.length !== state.notifications.length;

    if (!changed) return;

    state.notifications = notifications.items;
    state.unread = notifications.unread;
    state.notificationBaselineLoaded = true;
    localStorage.setItem(notificationStorageKey, JSON.stringify(notifications.items.map((item) => item.id)));
    renderNotifications();
    saveOfflineSnapshot();
    newNotifications.forEach(playNotificationSound);

    if (newNotifications.some((item) => item.type === 'deposit' || item.type === 'withdrawal')) {
      loadMe({ silent: true });
    }
  } catch { /* silent background sync */ } finally {
    notificationSyncInFlight = false;
  }
}

function showApp() {
  if (!state.me) return;
  const { user, balance, stats, withdrawal } = state.me;
  $('#auth-screen').hidden = true;
  $('#app-screen').hidden = false;
  setOfflineMode(state.offlineMode);

  const hour = new Date().getHours();
  $('#greeting-word').textContent = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  $('#top-name').textContent = user.name.split(' ')[0];
  $('#top-role').textContent = user.role === 'admin' ? 'Administrador' : 'Poupança mensal';
  $('#avatar').textContent = user.name.charAt(0).toUpperCase();
  $('#profile-avatar').textContent = user.name.charAt(0).toUpperCase();
  $('#profile-name').textContent = user.name;
  $('#profile-email').textContent = user.email;
  $('#profile-role').textContent = user.role === 'admin' ? 'Administrador' : 'Poupança mensal';
  $('#profile-summary').textContent = `${user.email} · ${user.phone}`;
  $('#profile-phone').textContent = user.phone;
  $('#profile-since').textContent = dateFmt(user.createdAt);
  $('#profile-date').textContent = dateFmt(withdrawal.date);
  $('#profile-method').textContent = withdrawal.method;
  $('#profile-days').textContent = withdrawal.label;
  const withdrawalForm = $('#withdrawal-form');
  const ibanInput = withdrawalForm.elements.iban;
  const savedWithdrawalMethod = user.withdrawalMethod;
  ibanInput.required = !savedWithdrawalMethod;
  ibanInput.placeholder = savedWithdrawalMethod?.ibanMasked
    ? `Guardado: ${savedWithdrawalMethod.ibanMasked}`
    : 'AO06 0000 0000 0000 0000 0000 1';
  ibanInput.value = '';
  $('#withdrawal-method-hint').textContent = savedWithdrawalMethod
    ? `Método guardado: ${savedWithdrawalMethod.ibanMasked}. Deixe o campo vazio para usar este IBAN ou introduza outro para o actualizar.`
    : 'Indique o IBAN angolano que guardou no cadastro para receber este levantamento.';
  const withdrawalPending = state.withdrawals.some((item) => ['pending', 'submitting', 'processing', 'failed'].includes(item.status));
  const withdrawalOpen = Boolean(withdrawal.available) && !withdrawalPending;
  $('#withdrawal-availability').textContent = withdrawalOpen
    ? `Já pode levantar. Saldo disponível: ${money(withdrawal.balance)} AOA.`
    : withdrawalPending
      ? 'Já existe um levantamento em análise ou processamento.'
      : `Levantamentos disponíveis a partir de ${dateFmt(withdrawal.date)}. Saldo actual: ${money(withdrawal.balance)} AOA.`;
  if (!withdrawalForm.elements.amount.value && withdrawal.balance > 0) withdrawalForm.elements.amount.value = formatAmountInput(withdrawal.balance);
  bindAmountInputs(withdrawalForm);
  withdrawalForm.querySelectorAll('input, button').forEach((element) => { element.disabled = !withdrawalOpen || state.offlineMode; });
  $('#profile-balance').textContent = `${money(balance)} AOA`;
  $('#profile-total').textContent = `${money(balance)} AOA`;
  $('#profile-deposits').textContent = String(stats.acceptedDeposits);
  $('#pref-inapp').checked = state.me.preferences?.inApp !== false;
  $('#pref-email').checked = state.me.preferences?.email !== false;
  $('#pref-sounds').checked = state.soundEnabled;
  const scheduleForm = $('#schedule-form');
  if (scheduleForm && state.me) {
    const schedule = state.me.schedule;
    const pendingRequest = (state.me.scheduleRequests || []).findLast
      ? state.me.scheduleRequests.findLast((request) => request.status === 'pending')
      : [...(state.me.scheduleRequests || [])].reverse().find((request) => request.status === 'pending');
    const pendingTicket = Boolean(pendingRequest);
    const visibleSchedule = pendingRequest?.proposed || schedule;
    scheduleForm.elements.depositDayOfMonth.value = String(visibleSchedule?.depositDayOfMonth || state.me.depositSchedule?.dayOfMonth || 1);
    scheduleForm.elements.withdrawalDate.value = visibleSchedule?.withdrawalDate || state.me.withdrawal?.date || '';
    $('#schedule-save').textContent = pendingTicket ? 'Pedido enviado para análise' : schedule ? 'Pedir alteração do calendário' : 'Guardar calendário';
    $('#schedule-save').disabled = pendingTicket;
    scheduleForm.querySelectorAll('select, input').forEach((field) => { field.disabled = pendingTicket; });
    const latestRequest = (state.me.scheduleRequests || []).slice(-1)[0];
    $('#schedule-status').textContent = pendingTicket
      ? 'Tem um pedido de alteração à espera de análise.'
      : latestRequest?.status === 'rejected'
        ? `O último pedido foi recusado${latestRequest.reviewNote ? `: ${latestRequest.reviewNote}` : '.'}`
        : schedule ? 'O calendário já foi definido. Novas alterações serão enviadas como pedido à equipa.' : '';
  }
  $('#deposit-phone').textContent = user.phone;
  $('#admin-link').hidden = user.role !== 'admin';

  $('#balance-value').textContent = money(balance);
  $('#deposit-count').textContent = `${stats.acceptedDeposits} depósito${stats.acceptedDeposits === 1 ? '' : 's'} confirmado${stats.acceptedDeposits === 1 ? '' : 's'}`;
  const now = new Date();
  $('#balance-date').textContent = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${String(now.getFullYear()).slice(2)}`;

  $('#countdown-title').textContent = withdrawal.label;
  $('#countdown-detail').textContent = `${withdrawal.method} · ${dateFmt(withdrawal.date)}`;
  const depositDay = state.me.schedule?.depositDayOfMonth || state.me.depositSchedule?.dayOfMonth;
  $('#deposit-schedule-day').textContent = depositDay ? `Dia ${depositDay} de cada mês` : 'A definir';

  $('#statement-total').textContent = `${money(balance)} AOA`;
  $('#statement-confirmed').textContent = String(stats.acceptedDeposits);

  renderRecent();
  renderDeposits();
  renderNotifications();
  renderGoals();
  renderWithdrawals();
  renderBudgets();
  if (state.deepLinkScreen) {
    go(state.deepLinkScreen);
    state.deepLinkScreen = null;
  }
}

function renderGoals() {
  const list = $('#goals-list');
  if (!list) return;
  const tr = (k, fb) => window.MandaJaI18n?.t(k, fb) || fb;
  list.innerHTML = state.goals.length ? state.goals.map((g) => {
    const pct = Math.min(100, Math.round(Number(g.savedAmount || 0) / Number(g.targetAmount) * 100));
    const period = { daily: 'diário', weekly: 'semanal', monthly: 'mensal' }[g.period] || g.period;
    return `<div class="list-item"><div class="list-main"><strong>${esc(g.name)}</strong><small>${money(g.savedAmount)} / ${money(g.targetAmount)} AOA · ${money(g.contributionAmount)} ${period}</small><div class="goal-progress"><span style="width:${pct}%"></span></div></div><div class="goal-side"><strong>${pct}%</strong><button type="button" class="goal-delete-btn" data-delete-goal="${esc(g.id)}">${esc(tr('goals.delete', 'Eliminar'))}</button></div></div>`;
  }).join('') : `<div class="empty">${esc(tr('goals.empty', 'Ainda não criou metas.'))}</div>`;
  const select = $('#deposit-goal');
  if (select) select.innerHTML = `<option value="">${esc(tr('dep.generalSavings', 'Poupança geral'))}</option>` + state.goals.filter((g) => g.status === 'active').map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
}

function getSupportCategoryLabel(category) {
  const tr = (k, fb) => window.MandaJaI18n?.t(k, fb) || fb;
  return ({
    bug_error: tr('sup.catBug', 'Erro ou dificuldade técnica'),
    overpayment: tr('sup.catOverpayment', 'Enviei dinheiro a mais'),
    correction: tr('sup.catCorrection', 'Correcção de dados ou saldo'),
    delete_goal: tr('sup.catDeleteGoal', 'Eliminar uma meta'),
    delete_account: tr('sup.catDeleteAccount', 'Eliminar a minha conta'),
    other: tr('sup.catOther', 'Outro assunto'),
  })[category] || category;
}

function getSupportStatusLabel(status) {
  const tr = (k, fb) => window.MandaJaI18n?.t(k, fb) || fb;
  return ({
    open: tr('sup.statusOpen', 'Em aberto'),
    in_progress: tr('sup.statusInProgress', 'Em análise'),
    resolved: tr('sup.statusResolved', 'Resolvido'),
    closed: tr('sup.statusClosed', 'Fechado'),
  })[status] || status;
}

async function loadSupport() {
  try {
    const data = await api('/api/me/support');
    state.supportTickets = data.tickets || [];
    renderSupport();
  } catch (error) {
    toast(error.message, 'error');
  }
}

function renderSupport() {
  const list = $('#support-list');
  if (!list) return;
  const tr = (k, fb) => window.MandaJaI18n?.t(k, fb) || fb;
  list.innerHTML = state.supportTickets.length ? state.supportTickets.map((item) => `
    <div class="list-item">
      <div class="list-main">
        <strong>${esc(item.subject)}</strong>
        <small>${esc(getSupportCategoryLabel(item.category))} · ${esc(dateFmt(item.updatedAt || item.createdAt))} · <span class="badge ${esc(item.status)}">${esc(getSupportStatusLabel(item.status))}</span></small>
        <p style="margin:6px 0 0;font-size:13px;color:var(--ink);opacity:.86;white-space:pre-line">${esc(item.message)}</p>
        ${item.adminReply ? `<div class="support-reply"><strong>${esc(tr('sup.replyLabel', 'Resposta da equipa:'))}</strong> ${esc(item.adminReply)}</div>` : ''}
      </div>
    </div>`).join('') : `<div class="empty">${esc(tr('sup.empty', 'Ainda não enviou pedidos de assistência.'))}</div>`;
}

function getWithdrawalLabels() {
  const tr = (k, fb) => window.MandaJaI18n?.t(k, fb) || fb;
  return {
    pending: tr('wd.statusPending', 'A aguardar aprovação'),
    submitting: tr('wd.statusSubmitting', 'A confirmar com a MandaJá'),
    processing: tr('wd.statusProcessing', 'A aguardar o banco'),
    paid: tr('wd.statusPaid', 'Pago'),
    approved: tr('wd.statusApproved', 'Aprovado'),
    rejected: tr('wd.statusRejected', 'Recusado'),
    failed: tr('wd.statusFailed', 'Em verificação pela MandaJá'),
  };
}

function renderBudgets() {
  const screen = $('#screen-budgets');
  if (!screen) return;
  const s = state.budgetSummary;
  const freeEl = $('#budget-free-to-spend');
  const untouchEl = $('#budget-untouchable');
  const tightBanner = $('#budget-tight-banner');
  const templatesEl = $('#budget-templates');
  const envelopesEl = $('#budget-envelopes-list');
  const entryEnvSelect = $('#budget-entry-envelope');
  const expectedEl = $('#budget-expected-list');
  const reflectionsEl = $('#budget-reflections-list');

  if (templatesEl) {
    templatesEl.innerHTML = state.budgetTemplates.map((t) =>
      `<button type="button" class="budget-template-btn" data-apply-template="${esc(t.id)}"><strong>${esc(t.name)}</strong><small>${esc(t.description)}</small></button>`
    ).join('') || '<div class="empty">Sem modelos disponíveis.</div>';
  }
  if (!s) {
    if (envelopesEl) envelopesEl.innerHTML = '<div class="empty">Orçamento indisponível. Verifique a migração da base de dados.</div>';
    return;
  }

  if (freeEl) freeEl.textContent = `${money(s.shield?.freeToSpend || 0)} AOA`;
  if (untouchEl) untouchEl.textContent = `${money(s.shield?.untouchableBalance || 0)} AOA`;
  if (tightBanner) {
    tightBanner.hidden = !s.totals?.tightMonth;
    const msgEl = $('#budget-tight-message');
    if (msgEl && s.totals?.message) msgEl.textContent = s.totals.message;
  }

  const modeEl = $('#budget-income-mode');
  const salaryEl = $('#budget-monthly-salary');
  if (modeEl) modeEl.value = s.profile?.incomeMode || 'fixed';
  if (salaryEl && document.activeElement !== salaryEl) {
    salaryEl.value = s.profile?.monthlySalary ? money(s.profile.monthlySalary) : '';
  }
  const effEl = $('#budget-effective-income');
  const expPendingEl = $('#budget-expected-pending');
  if (effEl) effEl.textContent = `${money(s.income?.effectiveIncome || 0)} AOA`;
  if (expPendingEl) expPendingEl.textContent = `${money(s.income?.expectedPending || 0)} AOA`;

  const envelopes = s.envelopes || [];
  if (envelopesEl) {
    envelopesEl.innerHTML = envelopes.length ? envelopes.map((env) => {
      const pct = Math.min(100, Number(env.percentUsed || 0));
      const cls = env.alertLevel === 'exceeded' ? 'over' : env.alertLevel === 'warning' ? 'warn' : '';
      return `<div class="list-item"><div class="list-main"><strong>${esc(env.name)}</strong><small>${money(env.spent)} / ${money(env.monthlyLimit)} AOA · Restam ${money(env.remaining)} AOA</small><div class="goal-progress ${cls}"><span style="width:${pct}%"></span></div></div><div class="goal-side"><strong>${env.percentUsed}%</strong><button type="button" class="goal-delete-btn" data-delete-envelope="${esc(env.id)}">Eliminar</button></div></div>`;
    }).join('') : '<div class="empty">Ainda não criou envelopes. Escolha um modelo acima ou adicione o primeiro abaixo.</div>';
  }
  if (entryEnvSelect) {
    entryEnvSelect.innerHTML = envelopes.length
      ? envelopes.map((env) => `<option value="${esc(env.id)}">${esc(env.name)}</option>`).join('')
      : '<option value="">Crie um envelope primeiro</option>';
  }

  const expected = s.expectedEntries || [];
  if (expectedEl) {
    expectedEl.innerHTML = expected.length ? expected.map((item) =>
      `<div class="list-item"><div class="list-main"><strong>${money(item.amount)} AOA</strong><small>${esc(item.note || 'Entrada esperada')}</small></div><div class="budget-entry-actions"><button type="button" class="budget-confirm-btn" data-confirm-expected="${esc(item.id)}">Confirmar</button><button type="button" class="goal-delete-btn" data-delete-budget-entry="${esc(item.id)}">Remover</button></div></div>`
    ).join('') : '<div class="empty">Nada pendente em "A Receber".</div>';
  }

  const ms = s.microSavings;
  if (ms) {
    const en = $('#budget-micro-enabled');
    const rate = $('#budget-micro-rate');
    const rateLbl = $('#budget-micro-rate-label');
    const unit = $('#budget-micro-unit');
    const depBtn = $('#budget-micro-deposit-btn');
    if (en) en.checked = Boolean(ms.enabled);
    if (rate) rate.value = String(ms.savingsRate ?? 3);
    if (rateLbl) rateLbl.textContent = `${ms.savingsRate ?? 3}%`;
    if (unit) unit.value = String(ms.roundingUnit ?? 500);
    const cEl = $('#budget-micro-constant');
    const eEl = $('#budget-micro-emergency');
    const aEl = $('#budget-micro-annual');
    const vEl = $('#budget-micro-virtual');
    const tEl = $('#budget-micro-converted');
    if (cEl) cEl.textContent = `${money(ms.suggestion?.monthlyConstant || 0)} AOA/mês`;
    if (eEl) eEl.textContent = `${money(ms.suggestion?.monthlyEmergency || 0)} AOA/mês`;
    if (aEl) aEl.textContent = `${money(ms.suggestion?.annualTotal || 0)} AOA`;
    if (vEl) vEl.textContent = `${money(ms.virtualBalance || 0)} AOA`;
    if (tEl) tEl.textContent = `${money(ms.totalConverted || 0)} AOA`;
    if (depBtn) depBtn.hidden = !(ms.virtualBalance > 0);
  }

  const reflections = s.shield?.activeReflections || [];
  if (reflectionsEl) {
    reflectionsEl.innerHTML = reflections.length ? reflections.map((req) => {
      const hours = Math.ceil((req.remainingSeconds || 0) / 3600);
      const statusTxt = req.status === 'ready' ? 'Pronto para prosseguir' : `Pausa ativa (~${hours}h restantes)`;
      const actionBtn = req.status === 'ready'
        ? `<button type="button" class="budget-confirm-btn" data-proceed-reflection="${esc(req.id)}">Prosseguir</button>`
        : '';
      return `<div class="list-item"><div class="list-main"><strong>${money(req.amount)} AOA · ${req.vaultType === 'constant' ? 'Constante' : 'Emergência'}</strong><small>${statusTxt}${req.reason ? ` · ${esc(req.reason)}` : ''}</small></div><div class="budget-entry-actions">${actionBtn}<button type="button" class="goal-delete-btn" data-cancel-reflection="${esc(req.id)}">Cancelar</button></div></div>`;
    }).join('') : '<div class="empty">Nenhum pedido de reflexão ativo.</div>';
  }
}

async function refreshBudgets() {
  try {
    state.budgetSummary = await api('/api/me/budgets/summary');
    renderBudgets();
  } catch (err) {
    toast(err.message, 'error');
  }
}

function setBudgetTab(tab) {
  const allowed = ['overview', 'envelopes', 'savings', 'shield'];
  const next = allowed.includes(tab) ? tab : 'overview';
  state.budgetTab = next;
  $$('[data-budget-tab]').forEach((btn) => {
    const active = btn.dataset.budgetTab === next;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  $$('[data-budget-panel]').forEach((panel) => {
    const active = panel.dataset.budgetPanel === next;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
  });
}

function bindBudgets() {
  $$('[data-budget-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setBudgetTab(btn.dataset.budgetTab));
  });
  setBudgetTab(state.budgetTab);
  $('#budget-profile-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      incomeMode: form.get('incomeMode'),
      monthlySalary: form.get('monthlySalary') ? parseAmountInput(form.get('monthlySalary')) : 0,
    };
    try {
      state.budgetSummary = await api('/api/me/budgets/profile', { method: 'PUT', body });
      renderBudgets();
      toast('Perfil de renda guardado.', 'ok');
    } catch (err) { toast(err.message, 'error'); }
  });

  $('#budget-templates')?.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-apply-template]');
    if (!btn) return;
    try {
      const res = await api('/api/me/budgets/apply-template', { method: 'POST', body: { templateId: btn.dataset.applyTemplate } });
      state.budgetSummary = res.summary;
      renderBudgets();
      toast('Modelo aplicado com sucesso.', 'ok');
    } catch (err) { toast(err.message, 'error'); }
  });

  $('#budget-envelope-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      name: form.get('name'),
      type: form.get('type'),
      priority: form.get('priority'),
      monthlyLimit: parseAmountInput(form.get('monthlyLimit')),
    };
    try {
      await api('/api/me/budgets/envelopes', { method: 'POST', body });
      event.currentTarget.reset();
      await refreshBudgets();
      toast('Envelope criado.', 'ok');
    } catch (err) { toast(err.message, 'error'); }
  });

  $('#budget-envelopes-list')?.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-delete-envelope]');
    if (!btn || !window.confirm('Eliminar este envelope e os registos associados?')) return;
    try {
      await api(`/api/me/budgets/envelopes/${encodeURIComponent(btn.dataset.deleteEnvelope)}`, { method: 'DELETE' });
      await refreshBudgets();
      toast('Envelope eliminado.', 'ok');
    } catch (err) { toast(err.message, 'error'); }
  });

  const dirSelect = $('#budget-entry-direction');
  const envWrap = $('#budget-entry-envelope-wrap');
  dirSelect?.addEventListener('change', () => {
    if (envWrap) envWrap.hidden = dirSelect.value !== 'expense';
  });

  $('#budget-entry-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const direction = String(form.get('direction') || 'expense');
    const body = {
      direction,
      amount: parseAmountInput(form.get('amount')),
      note: form.get('note'),
      ...(direction === 'expense' ? { envelopeId: form.get('envelopeId') } : {}),
    };
    try {
      const res = await api('/api/me/budgets/entries', { method: 'POST', body });
      event.currentTarget.reset();
      if (envWrap) envWrap.hidden = false;
      state.budgetSummary = res.summary;
      renderBudgets();
      const extra = res.entry?.roundUpAmount > 0 ? ` (+${money(res.entry.roundUpAmount)} AOA no cofrinho)` : '';
      toast(`Registo guardado${extra}.`, 'ok');
    } catch (err) { toast(err.message, 'error'); }
  });

  $('#budget-expected-list')?.addEventListener('click', async (event) => {
    const confirmBtn = event.target.closest('[data-confirm-expected]');
    if (confirmBtn) {
      try {
        const res = await api(`/api/me/budgets/entries/${encodeURIComponent(confirmBtn.dataset.confirmExpected)}/confirm-income`, { method: 'POST', body: {} });
        state.budgetSummary = res.summary;
        renderBudgets();
        toast('Entrada confirmada no saldo!', 'ok');
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const delBtn = event.target.closest('[data-delete-budget-entry]');
    if (delBtn) {
      try {
        const res = await api(`/api/me/budgets/entries/${encodeURIComponent(delBtn.dataset.deleteBudgetEntry)}`, { method: 'DELETE' });
        state.budgetSummary = res.summary;
        renderBudgets();
        toast('Registo removido.', 'ok');
      } catch (err) { toast(err.message, 'error'); }
    }
  });

  $('#budget-micro-rate')?.addEventListener('input', (event) => {
    const lbl = $('#budget-micro-rate-label');
    if (lbl) lbl.textContent = `${event.currentTarget.value}%`;
  });

  $('#budget-micro-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      enabled: Boolean($('#budget-micro-enabled')?.checked),
      savingsRate: Number(form.get('savingsRate') || 3),
      roundingUnit: Number(form.get('roundingUnit') || 500),
    };
    try {
      state.budgetSummary = await api('/api/me/budgets/micro-savings', { method: 'PUT', body });
      renderBudgets();
      toast('Regras de micro-poupança guardadas.', 'ok');
    } catch (err) { toast(err.message, 'error'); }
  });

  $('#budget-micro-deposit-btn')?.addEventListener('click', async () => {
    const amt = state.budgetSummary?.microSavings?.virtualBalance || 0;
    if (amt <= 0) return;
    if (!window.confirm(`Marcar ${money(amt)} AOA de micro-sobras como depositado na sua poupança?`)) return;
    try {
      const res = await api('/api/me/budgets/micro-savings/mark-deposited', { method: 'POST', body: { amount: amt } });
      state.budgetSummary = res.summary;
      renderBudgets();
      toast('Micro-sobras convertidas com sucesso!', 'ok');
    } catch (err) { toast(err.message, 'error'); }
  });

  $('#budget-reflection-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      vaultType: form.get('vaultType'),
      amount: parseAmountInput(form.get('amount')),
      reason: form.get('reason'),
    };
    try {
      const res = await api('/api/me/budgets/reflection-withdrawal', { method: 'POST', body });
      event.currentTarget.reset();
      state.budgetSummary = res.summary;
      renderBudgets();
      toast(res.request?.status === 'ready' ? 'Pedido pronto para prosseguir.' : 'Pausa anti-impulso de 24h iniciada.', 'ok');
    } catch (err) { toast(err.message, 'error'); }
  });

  $('#budget-reflections-list')?.addEventListener('click', async (event) => {
    const cancelBtn = event.target.closest('[data-cancel-reflection]');
    if (cancelBtn) {
      try {
        const res = await api(`/api/me/budgets/reflection-withdrawal/${encodeURIComponent(cancelBtn.dataset.cancelReflection)}/cancel`, { method: 'POST', body: {} });
        state.budgetSummary = res.summary;
        renderBudgets();
        toast('Pedido cancelado. Bom autocontrolo!', 'ok');
      } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const procBtn = event.target.closest('[data-proceed-reflection]');
    if (procBtn) {
      try {
        const res = await api(`/api/me/budgets/reflection-withdrawal/${encodeURIComponent(procBtn.dataset.proceedReflection)}/proceed`, { method: 'POST', body: {} });
        state.budgetSummary = res.summary;
        renderBudgets();
        go('withdrawals');
      } catch (err) { toast(err.message, 'error'); }
    }
  });
}

function renderWithdrawals() {
  const list = $('#withdrawals-list');
  if (!list) return;
  const labels = getWithdrawalLabels();
  list.innerHTML = state.withdrawals.length ? [...state.withdrawals].reverse().map((w) => `<div class="list-item"><div class="list-main"><strong>${money(w.amount)} AOA · ${labels[w.status] || w.status}</strong><small>${esc(dateFmt(w.statusDatetime || w.reviewedAt || w.createdAt))}${w.ibanMasked ? ` · ${esc(w.ibanMasked)}` : ''}${w.reason ? ` · ${esc(w.reason)}` : ''}</small></div></div>`).join('') : '<div class="empty">Ainda não pediu levantamentos.</div>';
}

function itemHtml(deposit) {
  const status = STATUS[deposit.status] || STATUS.pending;
  const date = deposit.statusDatetime || deposit.createdAt;
  return `<div class="list-item">
    <div class="list-icon"><svg class="ic"><use href="#i-deposit"/></svg></div>
    <div class="list-main">
      <strong>Depósito · ${esc(deposit.referenceId || '—')}</strong>
      <small>${esc(dateFmt(date))} · <span class="badge ${status.cls}">${status.label}</span></small>
    </div>
    <div class="list-amount">${deposit.status === 'accepted' ? '+' : ''}${money(deposit.amount)}<small>AOA</small></div>
  </div>`;
}

function withdrawalHistoryHtml(withdrawal) {
  const labels = getWithdrawalLabels();
  const date = withdrawal.statusDatetime || withdrawal.reviewedAt || withdrawal.createdAt;
  const statusClass = withdrawal.status === 'paid' ? 'accepted' : ['rejected', 'failed'].includes(withdrawal.status) ? 'rejected' : 'pending';
  return `<div class="list-item">
    <div class="list-icon"><svg class="ic"><use href="#i-wallet"/></svg></div>
    <div class="list-main"><strong>Levantamento · ${esc(withdrawal.cashoutReference || withdrawal.id)}</strong>
      <small>${esc(dateFmt(date))} · <span class="badge ${statusClass}">${labels[withdrawal.status] || esc(withdrawal.status)}</span></small></div>
    <div class="list-amount">−${money(withdrawal.amount)}<small>AOA</small></div>
  </div>`;
}

function renderRecent() {
  const list = [
    ...(state.me?.recentDeposits || []).map((item) => ({ ...item, kind: 'deposit', sortAt: item.statusDatetime || item.createdAt })),
    ...state.withdrawals.map((item) => ({ ...item, kind: 'withdrawal', sortAt: item.statusDatetime || item.reviewedAt || item.createdAt })),
  ].sort((a, b) => new Date(b.sortAt) - new Date(a.sortAt)).slice(0, 5);
  $('#recent-list').innerHTML = list.length
    ? list.map((item) => item.kind === 'withdrawal' ? withdrawalHistoryHtml(item) : itemHtml(item)).join('')
    : '<div class="empty">Ainda não fez nenhum depósito. Comece hoje a sua poupança!</div>';
}

function renderDeposits() {
  const list = [
    ...state.deposits.map((item) => ({ ...item, kind: 'deposit', sortAt: item.statusDatetime || item.createdAt })),
    ...state.withdrawals.map((item) => ({ ...item, kind: 'withdrawal', sortAt: item.statusDatetime || item.reviewedAt || item.createdAt })),
  ].sort((a, b) => new Date(b.sortAt) - new Date(a.sortAt));
  $('#deposit-list').innerHTML = list.length
    ? list.map((item) => item.kind === 'withdrawal' ? withdrawalHistoryHtml(item) : itemHtml(item)).join('')
    : '<div class="empty">Nenhum depósito registado.</div>';
}

/* ---------------- Notificações ---------------- */
function renderNotifications() {
  const badge = $('#bell-badge');
  badge.textContent = state.unread > 9 ? '9+' : String(state.unread);
  badge.hidden = state.unread === 0;
  $('#np-read-all').hidden = state.unread === 0;

  const icons = { deposit: 'i-deposit', reminder: 'i-mail', alert: 'i-bell', withdrawal: 'i-wallet', system: 'i-calendar', info: 'i-bell' };
  $('#np-list').innerHTML = state.notifications.length
    ? state.notifications.map((n) => `<button type="button" class="np-item ${n.read ? '' : 'unread'}" data-notif="${esc(n.id)}">
        <span class="np-ic ${esc(n.type)}"><svg class="ic"><use href="#${icons[n.type] || 'i-bell'}"/></svg></span>
        <span class="np-body"><strong>${esc(n.title)}</strong><small>${esc(n.body)}</small><em>${esc(timeAgo(n.createdAt))}${n.read ? '' : ' · por ler'}</em></span>
      </button>`).join('')
    : '<div class="np-empty">Sem notificações por agora.</div>';
}

async function openNotification(id) {
  const notification = state.notifications.find((n) => n.id === id);
  try {
    await api(`/api/me/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
    const item = state.notifications.find((n) => n.id === id);
    if (item) item.read = true;
    state.unread = Math.max(0, state.unread - 1);
    renderNotifications();
    $('#notification-panel').hidden = true;
    if (notification?.type === 'withdrawal') go('withdrawals');
    else if (notification && (notification.type === 'deposit' || notification.type === 'alert')) go('statement');
  } catch (error) { toast(error.message, 'error'); }
}

/* ---------------- Modal de perfil ---------------- */
function showModalError(message) {
  const el = $('#modal-error');
  el.textContent = message;
  el.hidden = false;
}

function closeModal() { $('#modal').hidden = true; }

function openModal(kind) {
  const form = $('#modal-form');
  $('#modal-error').hidden = true;

  if (kind === 'profile') {
    const user = state.me.user;
    $('#modal-title').textContent = 'Editar conta';
    form.innerHTML = `
      <label>Nome completo<input type="text" name="name" value="${esc(user.name)}" minlength="2" maxlength="80" required></label>
      <label>Email<input type="email" name="email" value="${esc(user.email)}" required></label>
      <label>Telemóvel<input type="tel" name="phone" value="${esc(user.phone)}" inputmode="numeric" maxlength="9" required></label>
      <div class="modal-actions"><button type="button" class="btn ghost" data-modal-close>Cancelar</button><button type="submit" class="btn primary">Guardar</button></div>`;
    form.onsubmit = async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      try {
        await api('/api/me/profile', { method: 'PUT', body: data });
        closeModal();
        await loadMe();
        toast('Conta actualizada.', 'ok');
      } catch (error) { showModalError(error.message); }
    };
  } else {
    $('#modal-title').textContent = 'Alterar palavra-passe';
    form.innerHTML = `
      <label>Palavra-passe actual<input type="password" name="currentPassword" required autocomplete="current-password"></label>
      <label>Nova palavra-passe<input type="password" name="newPassword" minlength="6" required autocomplete="new-password"></label>
      <label>Confirmar nova palavra-passe<input type="password" name="confirmPassword" minlength="6" required autocomplete="new-password"></label>
      <div class="modal-actions"><button type="button" class="btn ghost" data-modal-close>Cancelar</button><button type="submit" class="btn primary">Alterar</button></div>`;
    form.onsubmit = async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      if (data.newPassword !== data.confirmPassword) return showModalError('As novas palavras-passe não coincidem.');
      try {
        await api('/api/me/password', { method: 'POST', body: {
          currentPassword: data.currentPassword, newPassword: data.newPassword,
        } });
        closeModal();
        toast('Palavra-passe alterada.', 'ok');
      } catch (error) { showModalError(error.message); }
    };
  }
  $('#modal').hidden = false;
}

/* ---------------- Navegação ---------------- */
function go(screen) {
  state.screen = screen;
  $('#notification-panel').hidden = true;
  $$('.screen').forEach((el) => el.classList.toggle('active', el.id === `screen-${screen}`));
  $$('.bottom-nav button').forEach((btn) => btn.classList.toggle('active', btn.dataset.go === screen));
  if (screen === 'support' && state.me && !state.offlineMode) loadSupport();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------------- Depósito ---------------- */
async function doDeposit() {
  const input = $('#amount-input');
  const amount = parseAmountInput(input.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    toast('Introduza um valor válido para o depósito.', 'error');
    input.focus();
    return;
  }
  const btn = $('#deposit-btn');
  btn.disabled = true;
  loading(true);
  try {
    const result = await api('/api/deposits', { method: 'POST', body: { amount, goalId: $('#deposit-goal')?.value || undefined } });
    toast(window.MandaJaI18n?.t('toast.openingPayment', 'A abrir o pagamento seguro da MandaJá…') || 'A abrir o pagamento seguro da MandaJá…', 'ok');
    input.value = '';
    $$('.amount-chips button').forEach((b) => b.classList.remove('active'));
    window.location.href = result.checkoutUrl;
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    btn.disabled = false;
    loading(false);
  }
}

/* ---------------- Eventos ---------------- */
function bind() {
  bindAmountInputs();

  const setAuthMode = (mode) => {
    const registering = mode === 'register';
    $$('.tab').forEach((tab) => {
      const active = tab.dataset.tab === mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    $('#login-form').hidden = registering;
    $('#register-form').hidden = !registering;
    $('#email-verification-form').hidden = true;
    $('.tabs').hidden = false;
    $('.auth-switch-copy').hidden = false;
    $('#auth-title').textContent = registering ? 'Crie a sua conta' : 'Bem-vindo de volta';
    $('#auth-description').textContent = registering
      ? 'Comece hoje a organizar a sua poupança e os seus objetivos.'
      : 'Entre na sua conta para continuar a construir os seus planos.';
    $('#auth-hint').hidden = false;
    $('#auth-error').hidden = true;
    $('#auth-hint').textContent = registering
      ? 'O número deve ter 9 dígitos e começar por 9.'
      : 'Os seus dados são protegidos e usados apenas para gerir a sua conta.';
    $('#auth-switch-prompt').textContent = registering ? 'Já tem conta?' : 'Ainda não tem conta?';
    const switchButton = $('[data-auth-switch]');
    switchButton.dataset.authSwitch = registering ? 'login' : 'register';
    switchButton.textContent = registering ? 'Entrar' : 'Criar conta';
  };

  $$('.tab').forEach((tab) => tab.addEventListener('click', () => setAuthMode(tab.dataset.tab)));
  $('[data-auth-switch]').addEventListener('click', (event) => setAuthMode(event.currentTarget.dataset.authSwitch));

  $('#login-form').addEventListener('submit', (e) => { e.preventDefault(); submitAuth(e.target, 'login'); });
  $('#register-form').addEventListener('submit', (e) => { e.preventDefault(); submitAuth(e.target, 'register'); });
  $('#email-verification-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $('button[type="submit"]', form);
    button.disabled = true;
    $('#auth-error').hidden = true;
    loading(true);
    try {
      const result = await api('/api/auth/verify-email', {
        method: 'POST', body: { email: state.verificationEmail, code: form.elements.code.value },
      });
      state.token = result.accessToken || result.token;
      localStorage.setItem(TOKEN_KEY, state.token);
      await loadMe();
    } catch (error) {
      showAuthError(error.message);
    } finally {
      button.disabled = false;
      loading(false);
    }
  });
  $('#resend-verification-btn').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    $('#auth-error').hidden = true;
    try {
      await api('/api/auth/resend-verification', { method: 'POST', body: { email: state.verificationEmail } });
      showAuthError('Se a conta estiver pendente, enviámos um novo código. Verifique a caixa de entrada e o spam.');
    } catch (error) {
      showAuthError(error.message);
    } finally {
      button.disabled = false;
    }
  });
  $$('[data-go]').forEach((el) => el.addEventListener('click', () => go(el.dataset.go)));
  $$('.amount-chips button').forEach((btn) => btn.addEventListener('click', () => {
    $('#amount-input').value = formatAmountInput(btn.dataset.amount);
    $$('.amount-chips button').forEach((b) => b.classList.toggle('active', b === btn));
  }));
  $('#deposit-btn').addEventListener('click', doDeposit);
  $('#goal-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    body.targetAmount = parseAmountInput(body.targetAmount); body.contributionAmount = parseAmountInput(body.contributionAmount);
    try { await api('/api/me/goals', { method: 'POST', body }); event.currentTarget.reset(); await loadMe(); toast('Meta criada.', 'ok'); }
    catch (error) { toast(error.message, 'error'); }
  });
  $('#goals-list')?.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-delete-goal]');
    if (!btn) return;
    const tr = (k, fb) => window.MandaJaI18n?.t(k, fb) || fb;
    if (!window.confirm(tr('goals.deleteConfirm', 'Tem a certeza de que pretende eliminar esta meta? O saldo já depositado mantém-se na sua carteira.'))) return;
    btn.disabled = true;
    try {
      await api(`/api/me/goals/${encodeURIComponent(btn.dataset.deleteGoal)}`, { method: 'DELETE' });
      await loadMe();
      toast(tr('goals.deleted', 'Meta eliminada com sucesso.'), 'ok');
    } catch (error) {
      toast(error.message, 'error');
      btn.disabled = false;
    }
  });
  $('#support-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const btn = form.querySelector('button[type="submit"]');
    const body = Object.fromEntries(new FormData(form).entries());
    const tr = (k, fb) => window.MandaJaI18n?.t(k, fb) || fb;
    if (btn) btn.disabled = true;
    try {
      await api('/api/me/support', { method: 'POST', body });
      form.reset();
      await loadSupport();
      toast(tr('sup.sent', 'Pedido enviado! A nossa equipa irá responder em breve.'), 'ok');
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  });
  $('#withdrawal-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget).entries()); body.amount = parseAmountInput(body.amount);
    try { await api('/api/me/withdrawals', { method: 'POST', body }); event.currentTarget.reset(); await loadMe(); toast('Pedido enviado para aprovação.', 'ok'); }
    catch (error) { toast(error.message, 'error'); }
  });
  $('#enable-push')?.addEventListener('click', async () => {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Este navegador não suporta notificações push.');
      const keyResponse = await api('/api/push/public-key');
      if (!keyResponse.publicKey) throw new Error('Notificações push ainda não estão configuradas no servidor.');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Permita as notificações nas definições do navegador.');
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlBytes(keyResponse.publicKey) });
      await api('/api/me/push-subscriptions', { method: 'POST', body: { subscription: subscription.toJSON() } });
      toast('Notificações push activadas.', 'ok');
    } catch (error) { toast(error.message, 'error'); }
  });
  $('#refresh-btn').addEventListener('click', () => { setOfflineMode(false); loadMe().then(() => {
    if (!state.offlineMode) toast('Dados actualizados.', 'ok');
  }); });
  $('#bell-btn').addEventListener('click', (event) => {
    event.stopPropagation();
    const panel = $('#notification-panel');
    panel.hidden = !panel.hidden;
    if (!panel.hidden) syncNotifications();
  });
  document.addEventListener('click', (event) => {
    const panel = $('#notification-panel');
    if (!panel.hidden && !panel.contains(event.target) && !$('#bell-btn').contains(event.target)) {
      panel.hidden = true;
    }
  });
  $('#np-list').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-notif]');
    if (btn) openNotification(btn.dataset.notif);
  });
  $('#np-read-all').addEventListener('click', async () => {
    try {
      await api('/api/me/notifications/read-all', { method: 'POST' });
      state.notifications.forEach((n) => { n.read = true; });
      state.unread = 0;
      renderNotifications();
      toast('Notificações marcadas como lidas.', 'ok');
    } catch (error) { toast(error.message, 'error'); }
  });

  $('[data-edit="profile"]').addEventListener('click', () => openModal('profile'));
  $('#theme-select')?.addEventListener('change', (event) => {
    localStorage.setItem(THEME_KEY, event.target.value);
    applyTheme(event.target.value);
  });
  $('#lang-select')?.addEventListener('change', (event) => {
    window.MandaJaI18n?.setLang(event.target.value);
  });
  $$('[data-lang-btn]').forEach((btn) => {
    btn.addEventListener('click', () => window.MandaJaI18n?.setLang(btn.dataset.langBtn));
  });
  window.addEventListener('mandaja:langchange', () => {
    if (state.me) {
      renderGoals();
      renderWithdrawals();
      renderDeposits();
      renderSupport();
    }
  });
  $('#change-password-btn').addEventListener('click', () => openModal('password'));
  $('#modal-close').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (event) => { if (event.target.id === 'modal') closeModal(); });
  $('#modal-form').addEventListener('click', (event) => {
    if (event.target.hasAttribute('data-modal-close')) closeModal();
  });

  ['pref-inapp', 'pref-email'].forEach((id) => {
    $(`#${id}`).addEventListener('change', async (event) => {
      const body = id === 'pref-inapp' ? { inApp: event.target.checked } : { email: event.target.checked };
      try {
        await api('/api/me/preferences', { method: 'PUT', body });
        toast('Preferência guardada.', 'ok');
      } catch (error) {
        event.target.checked = !event.target.checked;
        toast(error.message, 'error');
      }
    });
  });

  const userDaySelect = $('#user-deposit-day');
  if (userDaySelect && !userDaySelect.options.length) {
    userDaySelect.innerHTML = Array.from({ length: 31 }, (_, index) => `<option value="${index + 1}">Dia ${index + 1}</option>`).join('');
  }
  $('#schedule-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = $('#schedule-status');
    $('#schedule-save').disabled = true;
    try {
      const result = await api('/api/me/schedule', { method: 'PUT', body: {
        depositDayOfMonth: Number(form.elements.depositDayOfMonth.value),
        withdrawalDate: form.elements.withdrawalDate.value,
      } });
      status.textContent = result.firstSet ? 'Calendário guardado.' : 'Pedido de alteração enviado à equipa.';
      await loadMe();
      toast(result.firstSet ? 'Calendário guardado.' : 'Pedido enviado.', 'ok');
    } catch (error) {
      status.textContent = error.message;
      toast(error.message, 'error');
    } finally {
      $('#schedule-save').disabled = false;
    }
  });

  $('#pref-sounds')?.addEventListener('change', (event) => {
    state.soundEnabled = event.target.checked;
    localStorage.setItem('mandaja_notification_sounds', String(state.soundEnabled));
    if (state.soundEnabled) unlockNotificationSounds();
    toast(state.soundEnabled ? 'Sons de notificação activados.' : 'Sons de notificação desactivados.', 'ok');
  });

  document.addEventListener('pointerdown', unlockNotificationSounds, { passive: true });
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'MANDAJA_PUSH_NOTIFICATION' && state.me) syncNotifications();
  });

  $('#admin-link').addEventListener('click', () => { window.location.href = '/admin/'; });
  $('#logout-btn').addEventListener('click', () => {
    fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    clearSessionState();
    showAuth();
  });

  // Actualiza notificações em segundo plano sem mostrar overlay de carregamento.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.me) syncNotifications();
  });
  window.setInterval(() => {
    if (!document.hidden && navigator.onLine && !state.offlineMode && state.me) syncNotifications();
  }, 15_000);

  window.addEventListener('offline', () => {
    const snapshot = readOfflineSnapshot();
    if (snapshot && !state.me) restoreOfflineSnapshot(snapshot);
    else setOfflineMode(true);
  });
  window.addEventListener('online', () => {
    setOfflineMode(false);
    if (state.token || state.me) loadMe({ silent: true });
    else resumeSession();
  });
}

function base64UrlBytes(value) {
  const padded = value + '='.repeat((4 - value.length % 4) % 4);
  const raw = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

/* ---------------- Arranque ---------------- */
bind();
bindBudgets();

const params = new URLSearchParams(location.search);
const screenParam = params.get('screen');
if (['home', 'deposit', 'statement', 'profile', 'goals', 'budgets', 'withdrawals', 'support'].includes(screenParam)) {
  state.deepLinkScreen = screenParam;
}
if (params.get('deposit') === 'success') {
  toast(window.MandaJaI18n?.t('toast.depositSuccess', 'Pagamento confirmado! O saldo está a ser actualizado.') || 'Pagamento confirmado! O saldo está a ser actualizado.', 'ok');
  history.replaceState({}, '', '/application');
} else if (params.get('deposit') === 'failure') {
  toast(window.MandaJaI18n?.t('toast.depositFailure', 'O pagamento não foi concluído.') || 'O pagamento não foi concluído.', 'error');
  history.replaceState({}, '', '/application');
}

resumeSession();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
