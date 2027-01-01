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
  failed: { label: 'Recusado', cls: 'rejected' },
  cancelled: { label: 'Cancelado', cls: 'rejected' },
  canceled: { label: 'Cancelado', cls: 'rejected' },
  expired: { label: 'Expirado', cls: 'rejected' },
};

function resolveDepositStatus(raw) {
  const key = String(raw || '').trim().toLowerCase();
  return STATUS[key] || { label: raw ? String(raw) : 'Pendente', cls: key || 'pending' };
}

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
  if (typeof navGuideState !== 'undefined') {
    clearTimeout(navGuideState.autoTimer);
    navGuideState.autoCheckedUserId = null;
    if (navGuideState.active) {
      navGuideState.active = false;
      const overlay = $('#nav-guide');
      if (overlay) { overlay.hidden = true; overlay.classList.remove('has-spotlight'); }
      document.removeEventListener('keydown', handleNavGuideKeydown);
      window.removeEventListener('resize', scheduleNavGuideReposition);
      window.removeEventListener('scroll', scheduleNavGuideReposition);
    }
  }
  state.token = null;
  state.me = null;
  state.justRegistered = false;
  state.verificationEmail = '';
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem('mandaja_admin_token');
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
      cache: 'no-store',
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
function setAuthMode(mode) {
  const registering = mode === 'register';
  state.verificationEmail = '';
  $$('.tab').forEach((tab) => {
    const active = tab.dataset.tab === mode;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  $('#login-form').hidden = registering;
  $('#register-form').hidden = !registering;
  $('#email-verification-form').hidden = true;
  if ($('#email-verification-form').elements.code) {
    $('#email-verification-form').elements.code.value = '';
  }
  const gForm = $('#google-signup-form');
  if (gForm) gForm.hidden = true;
  $('#forgot-password-form').hidden = true;
  $('#verify-reset-code-form').hidden = true;
  $('#reset-password-form').hidden = true;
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
}

function showAuth(message) {
  setAuthMode('login');
  $('#app-screen').hidden = true;
  $('#auth-screen').hidden = false;
  if (message) showAuthError(message);
}

function showEmailVerification(email) {
  state.verificationEmail = String(email || '').trim().toLowerCase();
  $('#login-form').hidden = true;
  $('#register-form').hidden = true;
  const gForm = $('#google-signup-form');
  if (gForm) gForm.hidden = true;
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

function setGoogleSignupStep(step) {
  const s1 = $('#google-step-1');
  const s2 = $('#google-step-2');
  const ind1 = $('[data-google-step-ind="1"]');
  const ind2 = $('[data-google-step-ind="2"]');
  if (s1) s1.hidden = step !== 1;
  if (s2) s2.hidden = step !== 2;
  if (ind1) {
    ind1.classList.toggle('active', step === 1);
    ind1.classList.toggle('done', step === 2);
  }
  if (ind2) {
    ind2.classList.toggle('active', step === 2);
    ind2.classList.remove('done');
  }
  const errorEl = $('#auth-error');
  if (errorEl) errorEl.hidden = true;
  $('#auth-title').textContent = step === 1 ? 'Adicione o seu telefone' : 'IBAN e Termos de uso';
  $('#auth-description').textContent = step === 1
    ? 'Passo 1 de 2 · Para proteger e contactar a sua conta MandaJá.'
    : 'Passo 2 de 2 · Informe o IBAN (opcional) e aceite as políticas para concluir.';
}

function showGoogleSignup(pending) {
  $('#app-screen').hidden = true;
  $('#auth-screen').hidden = false;
  $('#login-form').hidden = true;
  $('#register-form').hidden = true;
  $('#email-verification-form').hidden = true;
  $('#forgot-password-form').hidden = true;
  $('#verify-reset-code-form').hidden = true;
  $('#reset-password-form').hidden = true;
  $('.tabs').hidden = true;
  $('.auth-switch-copy').hidden = true;
  $('#auth-hint').hidden = true;
  const gForm = $('#google-signup-form');
  if (gForm) {
    gForm.reset();
    gForm.hidden = false;
  }
  const nameEl = $('#google-signup-name');
  const emailEl = $('#google-signup-email');
  if (nameEl) nameEl.textContent = pending?.name || 'Conta Google';
  if (emailEl) emailEl.textContent = pending?.email || '';
  setGoogleSignupStep(1);
  gForm?.elements.phone?.focus();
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
    if (result.user?.role !== 'admin') localStorage.removeItem('mandaja_admin_token');
    if (kind === 'register') state.justRegistered = true;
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
    const [me, deposits, notifications, goals, withdrawals] = await Promise.all([
      api('/api/me'), api('/api/me/deposits'), api('/api/me/notifications'), api('/api/me/goals'), api('/api/me/withdrawals'),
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
    setOfflineMode(false);
    saveOfflineSnapshot();
    newNotifications.forEach(playNotificationSound);
    showApp();
    syncPushSubscriptionIfGranted();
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
async function syncPushSubscriptionIfGranted() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const keyResponse = await api('/api/push/public-key');
      if (!keyResponse?.publicKey) return;
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlBytes(keyResponse.publicKey),
      });
    }
    if (subscription) {
      await api('/api/me/push-subscriptions', {
        method: 'POST',
        body: { subscription: subscription.toJSON() },
      });
    }
  } catch { /* silencioso */ }
}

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
  const ibanEl = $('#profile-iban');
  if (ibanEl) ibanEl.textContent = user.withdrawalMethod?.ibanMasked || 'Não definido (adicione em Levantar)';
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
    const dayTrig = $('#day-picker-trigger');
    const dateTrig = $('#date-picker-trigger');
    if (dayTrig) dayTrig.disabled = pendingTicket;
    if (dateTrig) dateTrig.disabled = pendingTicket;
    syncSchedulePickerLabels();
    const latestRequest = (state.me.scheduleRequests || []).slice(-1)[0];
    $('#schedule-status').textContent = pendingTicket
      ? 'Tem um pedido de alteração à espera de análise.'
      : latestRequest?.status === 'rejected'
        ? `O último pedido foi recusado${latestRequest.reviewNote ? `: ${latestRequest.reviewNote}` : '.'}`
        : schedule ? 'O calendário já foi definido. Novas alterações serão enviadas como pedido à equipa.' : '';
  }
  $('#deposit-phone').textContent = user.phone;
  const depositLimit = state.me.depositLimit || { dailyLimit: 25000, used: 0, remaining: 25000 };
  const dailyRemainingEl = $('#deposit-daily-remaining');
  if (dailyRemainingEl) {
    dailyRemainingEl.textContent = depositLimit.remaining <= 0
      ? `Limite atingido (${money(depositLimit.dailyLimit)} AOA/dia)`
      : `${money(depositLimit.remaining)} AOA disponíveis hoje`;
  }
  $$('.amount-chips button').forEach((btn) => {
    const chipAmount = Number(btn.dataset.amount || 0);
    btn.disabled = chipAmount > depositLimit.remaining;
  });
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
  if (state.deepLinkScreen) {
    go(state.deepLinkScreen);
    state.deepLinkScreen = null;
  } else {
    maybeAutoStartNavGuide();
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

let withdrawalCountdownTimer = null;

function formatCountdown(msRemaining) {
  const totalSeconds = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function updateWithdrawalCountdown() {
  const card = $('#withdrawal-countdown-card');
  const clock = $('#wd-countdown-clock');
  const title = $('#wd-countdown-title');
  const meta = $('#wd-countdown-meta');
  if (!card || !clock) return;

  const active = [...state.withdrawals]
    .reverse()
    .find((w) => ['pending', 'submitting', 'processing'].includes(w.status));
  if (!active) {
    card.hidden = true;
    if (withdrawalCountdownTimer) {
      clearInterval(withdrawalCountdownTimer);
      withdrawalCountdownTimer = null;
    }
    return;
  }

  const targetMs = active.estimatedCompleteAt
    ? Date.parse(active.estimatedCompleteAt)
    : Date.parse(active.createdAt) + 10 * 60 * 1000;
  const remainingMs = targetMs - Date.now();
  card.hidden = false;
  clock.textContent = formatCountdown(remainingMs);
  clock.classList.toggle('overdue', remainingMs <= 0);
  if (title) {
    title.textContent = remainingMs > 0
      ? 'Tempo estimado para conclusão'
      : 'A aguardar confirmação do administrador';
  }
  if (meta) {
    const netLabel = active.netAmount !== undefined ? `${money(active.netAmount)} AOA` : `${money(active.amount)} AOA`;
    meta.textContent = remainingMs > 0
      ? `Pedido de ${netLabel} (líquido) enviado com o seu IBAN e telefone. Assim que o pagamento for feito, o comprovativo aparecerá aqui.`
      : `O prazo estimado de 10 minutos foi atingido. O administrador continua a processar o pagamento de ${netLabel} e anexará o comprovativo assim que concluir.`;
  }

  if (!withdrawalCountdownTimer) {
    withdrawalCountdownTimer = setInterval(updateWithdrawalCountdown, 1000);
  }
}

async function openProofUrl(apiPath, fallbackName = 'comprovativo') {
  loading(true);
  try {
    const data = await api(apiPath);
    const proof = data?.proof;
    if (!proof?.dataUrl) throw new Error('Comprovativo indisponível.');
    const response = await fetch(proof.dataUrl);
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    if (!win) {
      const a = document.createElement('a');
      a.href = url;
      a.download = proof.name || fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (error) {
    toast(error.message || 'Não foi possível abrir o comprovativo.', 'error');
  } finally {
    loading(false);
  }
}

function openWithdrawalProof(withdrawalId) {
  return openProofUrl(`/api/withdrawals/${encodeURIComponent(withdrawalId)}/proof`, 'comprovativo-levantamento');
}

function openDepositProof(depositId) {
  return openProofUrl(`/api/deposits/${encodeURIComponent(depositId)}/proof`, 'comprovativo-deposito');
}

function findDepositById(id) {
  return (state.deposits || []).find((d) => String(d.id) === String(id))
    || (state.me?.recentDeposits || []).find((d) => String(d.id) === String(id))
    || null;
}

function findWithdrawalById(id) {
  return (state.withdrawals || []).find((w) => String(w.id) === String(id)) || null;
}

function closeOperationDetails() {
  const overlay = $('#op-detail-overlay');
  if (overlay) overlay.hidden = true;
  state.detailProof = null;
}

function openOperationDetails(kind, id) {
  const overlay = $('#op-detail-overlay');
  const titleEl = $('#op-detail-title');
  const bodyEl = $('#op-detail-body');
  if (!overlay || !titleEl || !bodyEl) return;

  state.detailProof = null;

  if (kind === 'deposit') {
    const d = findDepositById(id);
    if (!d) { toast('Detalhes deste depósito não encontrados.', 'error'); return; }
    const status = resolveDepositStatus(d.status);
    const st = String(d.status || '').toLowerCase();
    const isPending = st === 'pending';
    const isAccepted = st === 'accepted';
    const isRejected = ['rejected', 'failed', 'cancelled', 'canceled', 'expired'].includes(st);
    const date = d.statusDatetime || d.createdAt;
    const entity = d.paymentEntity || state.me?.depositEntity || '10116';
    const payRef = formatMcxRef(d.paymentReference || state.me?.depositReference || '975936506');

    titleEl.textContent = 'Detalhes do depósito';

    let bannerHtml = '';
    if (isPending && !d.hasProof) {
      bannerHtml = `<div class="op-status-banner pending">
        <strong>Pendente: falta enviar o comprovativo</strong>
        <p>O seu pedido foi registado. Faça o pagamento por Entidade e Referência e submeta o comprovativo abaixo para validação do administrador.</p>
      </div>`;
    } else if (isPending && d.hasProof) {
      bannerHtml = `<div class="op-status-banner pending">
        <strong>Pendente: a aguardar aprovação</strong>
        <p>Já recebemos o seu comprovativo (${esc(d.proofName || 'comprovativo')}). O administrador está a verificar o pagamento.</p>
      </div>`;
    } else if (isAccepted) {
      bannerHtml = `<div class="op-status-banner accepted">
        <strong>Depósito aprovado</strong>
        <p>Este pagamento foi confirmado e o valor já foi creditado na sua carteira MandaJá.</p>
      </div>`;
    } else if (isRejected) {
      bannerHtml = `<div class="op-status-banner rejected">
        <strong>Depósito ${esc(status.label.toLowerCase())}</strong>
        <p>${d.statusReason ? esc(d.statusReason) : 'Não foi possível confirmar este pagamento. Se efectuou a transferência, contacte a assistência com o comprovativo.'}</p>
      </div>`;
    }

    const reasonHtml = d.statusReason
      ? `<div class="op-detail-note"><strong>${isAccepted ? 'Nota do administrador' : 'Motivo / Justificação'}</strong>${esc(d.statusReason)}</div>`
      : '';

    const proofViewBtn = d.hasProof
      ? `<button type="button" class="btn secondary wide" data-detail-view-deposit-proof="${esc(d.id)}">Ver comprovativo (${esc(d.proofName || 'ficheiro')})</button>`
      : '';

    const proofUploadHtml = isPending ? `
      <div class="op-detail-proof-box">
        <div>
          <strong>${d.hasProof ? 'Substituir comprovativo' : 'Submeter comprovativo'}</strong>
          <small style="display:block;margin-top:2px;">PNG, JPG, WEBP ou PDF · máx. 3 MB</small>
        </div>
        <input id="op-detail-proof-input" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" class="deposit-proof-input-hidden">
        <label for="op-detail-proof-input" class="deposit-proof-dropzone" id="op-detail-proof-dropzone">
          <span class="deposit-proof-copy">
            <strong id="op-detail-proof-title">Escolher ficheiro do comprovativo</strong>
            <small id="op-detail-proof-meta">Toque para seleccionar</small>
          </span>
          <span class="deposit-proof-chip">Procurar</span>
        </label>
        <p id="op-detail-proof-status" class="fine-print" style="margin:0;" hidden></p>
        <button type="button" id="op-detail-proof-upload-btn" class="btn primary wide" data-detail-upload-deposit-proof="${esc(d.id)}" disabled>Enviar comprovativo</button>
      </div>` : '';

    bodyEl.innerHTML = `
      <div class="op-detail-hero">
        <div>
          <strong>${isAccepted ? '+' : ''}${money(d.amount)} AOA</strong>
          <span class="op-detail-sub">Ref.: ${esc(d.referenceId || '—')}</span>
        </div>
        <span class="badge ${status.cls}">${esc(status.label)}</span>
      </div>
      ${bannerHtml}
      <div class="op-detail-section">
        <div class="info-row"><span>Tipo</span><strong>Depósito</strong></div>
        <div class="info-row"><span>Estado</span><strong>${esc(status.label)}</strong></div>
        <div class="info-row"><span>Data</span><strong>${esc(dateFmt(date))}</strong></div>
        <div class="info-row"><span>Entidade</span><strong>${esc(entity)}</strong></div>
        <div class="info-row"><span>Referência de pagamento</span><strong>${esc(payRef)}</strong></div>
        <div class="info-row"><span>Comprovativo</span><strong>${d.hasProof ? esc(d.proofName || 'Enviado') : (d.proofDeleted ? 'Removido após validação' : 'Não enviado')}</strong></div>
      </div>
      ${reasonHtml}
      ${proofUploadHtml}
      <div class="op-detail-actions">
        ${proofViewBtn}
        <button type="button" class="btn secondary wide" data-detail-close>Fechar</button>
      </div>
    `;
    overlay.hidden = false;
    return;
  }

  if (kind === 'withdrawal') {
    const w = findWithdrawalById(id);
    if (!w) { toast('Detalhes deste levantamento não encontrados.', 'error'); return; }
    const labels = getWithdrawalLabels();
    const st = String(w.status || '').toLowerCase();
    const isPending = ['pending', 'submitting', 'processing'].includes(st);
    const isAccepted = ['paid', 'approved'].includes(st);
    const isRejected = ['rejected', 'failed'].includes(st);
    const statusCls = isAccepted ? 'accepted' : isRejected ? 'rejected' : 'pending';
    const statusLabel = labels[w.status] || w.status;
    const date = w.statusDatetime || w.reviewedAt || w.createdAt;
    const note = w.reason || w.statusReason || w.reviewNote || '';

    titleEl.textContent = 'Detalhes do levantamento';

    let bannerHtml = '';
    if (isPending) {
      bannerHtml = `<div class="op-status-banner pending">
        <strong>Pendente: a aguardar aprovação e pagamento</strong>
        <p>O seu pedido foi recebido pelo administrador. Assim que a transferência para o seu IBAN for concluída, o comprovativo ficará disponível aqui.</p>
      </div>`;
    } else if (isAccepted) {
      bannerHtml = `<div class="op-status-banner accepted">
        <strong>Levantamento ${st === 'paid' ? 'pago' : 'aprovado'}</strong>
        <p>${w.hasProof ? 'A transferência foi concluída e o comprovativo está disponível para consulta.' : 'O seu pedido de levantamento foi aprovado pelo administrador.'}</p>
      </div>`;
    } else if (isRejected) {
      bannerHtml = `<div class="op-status-banner rejected">
        <strong>Levantamento ${esc(statusLabel.toLowerCase())}</strong>
        <p>${note ? esc(note) : 'Este pedido não pôde ser concluído. Verifique o seu IBAN ou contacte a assistência para mais informações.'}</p>
      </div>`;
    }

    const reasonHtml = note
      ? `<div class="op-detail-note"><strong>${isAccepted ? 'Nota do administrador' : 'Motivo / Justificação'}</strong>${esc(note)}</div>`
      : '';

    const proofBtn = w.hasProof
      ? `<button type="button" class="btn primary wide" data-detail-view-wd-proof="${esc(w.id)}">Ver comprovativo (${esc(w.proofName || 'ficheiro')})</button>`
      : '';

    bodyEl.innerHTML = `
      <div class="op-detail-hero">
        <div>
          <strong>−${money(w.amount)} AOA</strong>
          <span class="op-detail-sub">Ref.: ${esc(w.cashoutReference || w.id)}</span>
        </div>
        <span class="badge ${statusCls}">${esc(statusLabel)}</span>
      </div>
      ${bannerHtml}
      <div class="op-detail-section">
        <div class="info-row"><span>Tipo</span><strong>Levantamento</strong></div>
        <div class="info-row"><span>Estado</span><strong>${esc(statusLabel)}</strong></div>
        <div class="info-row"><span>Data</span><strong>${esc(dateFmt(date))}</strong></div>
        ${w.ibanMasked ? `<div class="info-row"><span>IBAN de destino</span><strong>${esc(w.ibanMasked)}</strong></div>` : ''}
        ${w.feeAmount !== undefined ? `<div class="info-row"><span>Taxa (1%)</span><strong>${money(w.feeAmount)} AOA</strong></div>` : ''}
        ${w.netAmount !== undefined ? `<div class="info-row"><span>Valor líquido</span><strong>${money(w.netAmount)} AOA</strong></div>` : ''}
        <div class="info-row"><span>Comprovativo</span><strong>${w.hasProof ? esc(w.proofName || 'Disponível') : 'Ainda não disponível'}</strong></div>
      </div>
      ${reasonHtml}
      <div class="op-detail-actions">
        ${proofBtn}
        <button type="button" class="btn secondary wide" data-detail-close>Fechar</button>
      </div>
    `;
    overlay.hidden = false;
  }
}

async function uploadDetailDepositProof(depositId) {
  const proof = state.detailProof;
  const statusEl = $('#op-detail-proof-status');
  const btn = $('#op-detail-proof-upload-btn');
  if (!proof) {
    toast('Seleccione primeiro o ficheiro do comprovativo.', 'error');
    return;
  }
  if (btn) btn.disabled = true;
  loading(true);
  try {
    await api(`/api/deposits/${encodeURIComponent(depositId)}/proof`, {
      method: 'POST',
      body: { proof },
    });
    state.detailProof = null;
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.style.color = '#15803d';
      statusEl.textContent = `Comprovativo "${proof.name}" enviado com sucesso. Aguarde a aprovação.`;
    }
    toast('Comprovativo enviado com sucesso!', 'ok');
    await loadMe({ silent: true });
    openOperationDetails('deposit', depositId);
  } catch (error) {
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.style.color = '#b91c1c';
      statusEl.textContent = error.message || 'Erro ao enviar comprovativo.';
    }
    if (btn) btn.disabled = false;
    toast(error.message || 'Erro ao enviar comprovativo.', 'error');
  } finally {
    loading(false);
  }
}

function getWithdrawalLabels() {
  const tr = (k, fb) => window.MandaJaI18n?.t(k, fb) || fb;
  return {
    pending: tr('wd.statusPending', 'Em processamento (10 min)'),
    submitting: tr('wd.statusSubmitting', 'Em processamento'),
    processing: tr('wd.statusProcessing', 'A aguardar confirmação'),
    paid: tr('wd.statusPaid', 'Pago'),
    approved: tr('wd.statusApproved', 'Pago'),
    rejected: tr('wd.statusRejected', 'Recusado'),
    failed: tr('wd.statusFailed', 'Em verificação pela MandaJá'),
  };
}

function renderWithdrawals() {
  const list = $('#withdrawals-list');
  if (!list) return;
  updateWithdrawalCountdown();
  const labels = getWithdrawalLabels();
  list.innerHTML = state.withdrawals.length ? [...state.withdrawals].reverse().map((w) => {
    const feeInfo = w.feeAmount !== undefined ? ` · Taxa 1%: ${money(w.feeAmount)} · Líquido: ${money(w.netAmount)} AOA` : '';
    const proofBtn = w.hasProof
      ? `<button type="button" class="wd-proof-btn" style="margin-top:0" data-proof-id="${esc(w.id)}">Ver comprovativo</button>`
      : '';
    const detailBtn = `<button type="button" class="op-detail-btn" data-op-detail="withdrawal" data-op-id="${esc(w.id)}">Ver detalhes <span class="op-btn-arrow" aria-hidden="true">›</span></button>`;
    return `<div class="list-item is-clickable" data-op-detail="withdrawal" data-op-id="${esc(w.id)}"><div class="list-main"><strong>${money(w.amount)} AOA · ${labels[w.status] || w.status}</strong><small>${esc(dateFmt(w.statusDatetime || w.reviewedAt || w.createdAt))}${w.ibanMasked ? ` · ${esc(w.ibanMasked)}` : ''}${feeInfo}${w.reason ? ` · ${esc(w.reason)}` : ''}</small><div class="op-actions-row">${detailBtn}${proofBtn}</div></div></div>`;
  }).join('') : '<div class="empty">Ainda não pediu levantamentos.</div>';
}

function itemHtml(deposit) {
  const status = resolveDepositStatus(deposit.status);
  const date = deposit.statusDatetime || deposit.createdAt;
  const needsProof = String(deposit.status || '').toLowerCase() === 'pending' && !deposit.hasProof;
  const actionLabel = needsProof ? 'Enviar comprovativo' : 'Ver detalhes';
  const actionCls = needsProof ? 'op-detail-btn warn' : 'op-detail-btn';
  const hint = needsProof
    ? ' · Falta comprovativo'
    : String(deposit.status || '').toLowerCase() === 'pending'
      ? ' · A aguardar aprovação'
      : '';
  return `<div class="list-item is-clickable" data-op-detail="deposit" data-op-id="${esc(deposit.id)}">
    <div class="list-icon"><svg class="ic"><use href="#i-deposit"/></svg></div>
    <div class="list-main">
      <strong>Depósito · ${esc(deposit.referenceId || '—')}</strong>
      <small>${esc(dateFmt(date))} · <span class="badge ${status.cls}">${esc(status.label)}</span>${hint}</small>
    </div>
    <div class="list-amount">${String(deposit.status || '').toLowerCase() === 'accepted' ? '+' : ''}${money(deposit.amount)}<small>AOA</small></div>
    <div class="op-actions-row">
      <button type="button" class="${actionCls}" data-op-detail="deposit" data-op-id="${esc(deposit.id)}">${actionLabel} <span class="op-btn-arrow" aria-hidden="true">›</span></button>
    </div>
  </div>`;
}

function withdrawalHistoryHtml(withdrawal) {
  const labels = getWithdrawalLabels();
  const date = withdrawal.statusDatetime || withdrawal.reviewedAt || withdrawal.createdAt;
  const statusClass = withdrawal.status === 'paid' ? 'accepted' : ['rejected', 'failed'].includes(withdrawal.status) ? 'rejected' : 'pending';
  return `<div class="list-item is-clickable" data-op-detail="withdrawal" data-op-id="${esc(withdrawal.id)}">
    <div class="list-icon"><svg class="ic"><use href="#i-wallet"/></svg></div>
    <div class="list-main"><strong>Levantamento · ${esc(withdrawal.cashoutReference || withdrawal.id)}</strong>
      <small>${esc(dateFmt(date))} · <span class="badge ${statusClass}">${labels[withdrawal.status] || esc(withdrawal.status)}</span></small>
    </div>
    <div class="list-amount">−${money(withdrawal.amount)}<small>AOA</small></div>
    <div class="op-actions-row">
      <button type="button" class="op-detail-btn" data-op-detail="withdrawal" data-op-id="${esc(withdrawal.id)}">Ver detalhes <span class="op-btn-arrow" aria-hidden="true">›</span></button>
    </div>
  </div>`;
}

function renderRecent() {
  const sourceDeposits = Array.isArray(state.deposits) && state.deposits.length
    ? state.deposits
    : (state.me?.recentDeposits || []);
  const list = [
    ...sourceDeposits.map((item) => ({ ...item, kind: 'deposit', sortAt: item.statusDatetime || item.createdAt })),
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
  } else if (kind === 'delete-account') {
    $('#modal-title').textContent = 'Eliminar a minha conta';
    form.innerHTML = `
      <p class="auth-hint" style="margin:0 0 12px;text-align:left;">A sua conta ficará <strong>bloqueada durante 7 dias</strong>. Após esse período, o administrador poderá eliminá-la definitivamente. Para confirmar, escreva <strong>ELIMINAR</strong> abaixo.</p>
      <label>Confirmação<input type="text" name="confirm" placeholder="ELIMINAR" autocomplete="off" required></label>
      <div class="modal-actions"><button type="button" class="btn ghost" data-modal-close>Cancelar</button><button type="submit" class="btn primary" style="background:#dc2626;box-shadow:0 8px 18px rgba(220,38,38,.25);">Confirmar eliminação</button></div>`;
    form.onsubmit = async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      const confirm = String(data.confirm || '').trim().toUpperCase();
      if (confirm !== 'ELIMINAR') {
        return showModalError('Escreva ELIMINAR para confirmar o pedido de eliminação.');
      }
      loading(true);
      try {
        await api('/api/me/account', { method: 'DELETE', body: { confirm } });
        closeModal();
        clearSessionState();
        showAuth('A sua conta foi bloqueada para eliminação. Após 7 dias poderá ser eliminada definitivamente pelo administrador.');
        toast('Pedido de eliminação registado. Conta bloqueada por 7 dias.', 'ok');
      } catch (error) {
        showModalError(error.message);
      } finally {
        loading(false);
      }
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

/* ---------------- Depósito (Entidade e Referência + Comprovativo) ---------------- */
function formatMcxRef(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 9) return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  return String(value || '').trim();
}

function resetDepositProofUi() {
  const input = $('#deposit-proof-input');
  if (input) input.value = '';
  const dropzone = $('#deposit-proof-dropzone');
  if (dropzone) dropzone.classList.remove('has-file');
  const title = $('#deposit-proof-title');
  if (title) title.textContent = 'Escolher ficheiro do comprovativo';
  const meta = $('#deposit-proof-meta');
  if (meta) meta.textContent = 'PNG, JPG, WEBP ou PDF · máx. 3 MB';
  const chip = dropzone?.querySelector('.deposit-proof-chip');
  if (chip) chip.textContent = 'Procurar';
  const status = $('#deposit-proof-status');
  if (status) { status.hidden = true; status.textContent = ''; status.style.color = ''; }
  const uploadBtn = $('#deposit-proof-upload-btn');
  if (uploadBtn) { uploadBtn.disabled = true; uploadBtn.textContent = 'Enviar comprovativo'; }
}

function resetDepositQrPanel() {
  state.activeDepositId = null;
  state.pendingDepositProof = null;
  const formPanel = $('#deposit-form-panel');
  const qrPanel = $('#ekwanza-qr-panel');
  if (formPanel) formPanel.hidden = false;
  if (qrPanel) qrPanel.hidden = true;
  resetDepositProofUi();
}

function showDepositQrPanel(result) {
  state.activeDepositId = result.id || result.referenceId || null;
  state.pendingDepositProof = null;
  const formPanel = $('#deposit-form-panel');
  const qrPanel = $('#ekwanza-qr-panel');
  if (formPanel) formPanel.hidden = true;
  if (qrPanel) qrPanel.hidden = false;
  const img = $('#ekwanza-qr-img');
  if (img) img.src = result.qrCodeUrl || '/ekwanza-qr.png';
  const entityEl = $('#ekwanza-entity');
  if (entityEl) entityEl.textContent = result.entity || state.me?.depositEntity || '10116';
  const payRefEl = $('#ekwanza-payment-ref');
  if (payRefEl) payRefEl.textContent = formatMcxRef(result.paymentReference || state.me?.depositReference || '975936506');
  const amountEl = $('#ekwanza-qr-amount');
  if (amountEl) amountEl.textContent = `${money(result.amount)} AOA`;
  const refEl = $('#ekwanza-qr-ref');
  if (refEl) refEl.textContent = result.referenceId || '—';
  resetDepositProofUi();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function uploadDepositProof() {
  const depositId = state.activeDepositId;
  const proof = state.pendingDepositProof;
  if (!depositId) {
    toast('Crie primeiro um pedido de depósito.', 'error');
    return;
  }
  if (!proof) {
    toast('Seleccione primeiro o ficheiro do comprovativo.', 'error');
    return;
  }
  const btn = $('#deposit-proof-upload-btn');
  const status = $('#deposit-proof-status');
  if (btn) btn.disabled = true;
  loading(true);
  try {
    await api(`/api/deposits/${encodeURIComponent(depositId)}/proof`, {
      method: 'POST',
      body: { proof },
    });
    if (status) {
      status.hidden = false;
      status.style.color = '#15803d';
      status.textContent = `Comprovativo "${proof.name}" enviado com sucesso. Aguarde a confirmação do administrador.`;
    }
    if (btn) btn.textContent = 'Comprovativo enviado ✓';
    toast('Comprovativo enviado com sucesso!', 'ok');
    loadMe().catch(() => {});
  } catch (error) {
    if (status) {
      status.hidden = false;
      status.style.color = '#b91c1c';
      status.textContent = error.message || 'Erro ao enviar comprovativo.';
    }
    if (btn) btn.disabled = false;
    toast(error.message || 'Erro ao enviar comprovativo.', 'error');
  } finally {
    loading(false);
  }
}

async function doDeposit() {
  const input = $('#amount-input');
  const amount = parseAmountInput(input.value);
  if (!Number.isFinite(amount) || amount <= 0) {
    toast('Introduza um valor válido para o depósito.', 'error');
    input.focus();
    return;
  }
  const depositLimit = state.me?.depositLimit || { dailyLimit: 25000, remaining: 25000 };
  if (amount > depositLimit.dailyLimit) {
    toast(`O limite diário de depósito é ${money(depositLimit.dailyLimit)} AOA.`, 'error');
    input.focus();
    return;
  }
  if (amount > depositLimit.remaining) {
    toast(
      depositLimit.remaining <= 0
        ? `Atingiu o limite diário de ${money(depositLimit.dailyLimit)} AOA. Tente novamente amanhã.`
        : `Restam apenas ${money(depositLimit.remaining)} AOA disponíveis no limite diário de hoje.`,
      'error',
    );
    input.focus();
    return;
  }
  const btn = $('#deposit-btn');
  btn.disabled = true;
  loading(true);
  try {
    const budgetContext = state.budgetDeposit || null;
    const result = await api('/api/deposits', {
      method: 'POST',
      body: {
        amount,
        goalId: $('#deposit-goal')?.value || undefined,
        budgetRef: budgetContext?.budgetRef || undefined,
        source: budgetContext?.source || undefined,
        budgetReturnUrl: budgetContext?.returnUrl || undefined,
      },
    });
    toast(window.MandaJaI18n?.t('toast.openingPayment', 'Código QR pronto. Digitalize para concluir o pagamento.') || 'Código QR pronto. Digitalize para concluir o pagamento.', 'ok');
    input.value = '';
    state.budgetDeposit = null;
    const banner = $('#budget-deposit-banner');
    if (banner) banner.hidden = true;
    $$('.amount-chips button').forEach((b) => b.classList.remove('active'));
    showDepositQrPanel(result);
    loadMe().catch(() => {});
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    btn.disabled = false;
    loading(false);
  }
}

/* ---------------- Eventos ---------------- */
function syncSchedulePickerLabels() {
  const daySelect = $('#user-deposit-day');
  const dayLabel = $('#day-picker-label');
  if (daySelect && dayLabel) {
    const val = daySelect.value || '1';
    dayLabel.textContent = `Dia ${val}`;
  }
  const dateInput = $('#user-withdrawal-date');
  const dateLabel = $('#date-picker-label');
  if (dateInput && dateLabel) {
    const raw = dateInput.value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const [y, m, d] = raw.split('-');
      dateLabel.textContent = `${d}/${m}/${y}`;
    } else {
      dateLabel.textContent = 'Escolher data';
    }
  }
}

function closePicker() {
  const overlay = $('#picker-overlay');
  if (overlay) overlay.hidden = true;
}

function openDayPicker() {
  const daySelect = $('#user-deposit-day');
  const overlay = $('#picker-overlay');
  const body = $('#picker-body');
  const title = $('#picker-title');
  if (!daySelect || !overlay || !body || !title || daySelect.disabled) return;

  const selected = Number(daySelect.value || 1);
  title.textContent = 'Dia mensal do depósito';
  body.innerHTML = `<div class="picker-grid days-grid">${Array.from({ length: 31 }, (_, i) => {
    const day = i + 1;
    return `<button type="button" class="picker-day${day === selected ? ' selected' : ''}" data-pick-day="${day}">${day}</button>`;
  }).join('')}</div>`;
  overlay.hidden = false;

  body.querySelectorAll('[data-pick-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      daySelect.value = btn.dataset.pickDay;
      daySelect.dispatchEvent(new Event('change', { bubbles: true }));
      syncSchedulePickerLabels();
      closePicker();
    });
  });
}

function openDatePicker() {
  const dateInput = $('#user-withdrawal-date');
  const overlay = $('#picker-overlay');
  const body = $('#picker-body');
  const title = $('#picker-title');
  if (!dateInput || !overlay || !body || !title || dateInput.disabled) return;

  const today = new Date();
  const initial = /^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)
    ? new Date(`${dateInput.value}T12:00:00`)
    : today;
  let viewYear = initial.getFullYear();
  let viewMonth = initial.getMonth();
  const selectedIso = dateInput.value || '';
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const months = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  const renderCalendar = () => {
    title.textContent = 'Data de levantamento';
    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const blanks = Array.from({ length: firstWeekday }, () => '<span class="picker-cell-empty"></span>').join('');
    const days = Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const cls = ['picker-day'];
      if (iso === todayIso) cls.push('today');
      if (iso === selectedIso) cls.push('selected');
      return `<button type="button" class="${cls.join(' ')}" data-pick-date="${iso}">${day}</button>`;
    }).join('');

    body.innerHTML = `
      <div class="picker-nav">
        <button type="button" data-cal-nav="-1" aria-label="Mês anterior">‹</button>
        <strong>${months[viewMonth]} ${viewYear}</strong>
        <button type="button" data-cal-nav="1" aria-label="Próximo mês">›</button>
      </div>
      <div class="picker-weekdays"><span>D</span><span>S</span><span>T</span><span>Q</span><span>Q</span><span>S</span><span>S</span></div>
      <div class="picker-grid">${blanks}${days}</div>
    `;

    body.querySelectorAll('[data-cal-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.dataset.calNav);
        viewMonth += delta;
        if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
        if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
        renderCalendar();
      });
    });

    body.querySelectorAll('[data-pick-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        dateInput.value = btn.dataset.pickDate;
        dateInput.dispatchEvent(new Event('change', { bubbles: true }));
        syncSchedulePickerLabels();
        closePicker();
      });
    });
  };

  renderCalendar();
  overlay.hidden = false;
}

function bindSchedulePickers() {
  const overlay = $('#picker-overlay');
  $('#day-picker-trigger')?.addEventListener('click', openDayPicker);
  $('#date-picker-trigger')?.addEventListener('click', openDatePicker);
  $('#picker-close')?.addEventListener('click', closePicker);
  overlay?.addEventListener('click', (event) => {
    if (event.target === overlay) closePicker();
  });
}

function bind() {
  bindAmountInputs();

  $$('.tab').forEach((tab) => tab.addEventListener('click', () => setAuthMode(tab.dataset.tab)));
  $('[data-auth-switch]').addEventListener('click', (event) => setAuthMode(event.currentTarget.dataset.authSwitch));

  $('#login-form').addEventListener('submit', (e) => { e.preventDefault(); submitAuth(e.target, 'login'); });
  $('#register-form').addEventListener('submit', (e) => { e.preventDefault(); submitAuth(e.target, 'register'); });

  let resetEmailPending = '';
  let resetTokenPending = '';
  const showForgotPassword = () => {
    resetTokenPending = '';
    $('#login-form').hidden = true;
    $('#register-form').hidden = true;
    $('#email-verification-form').hidden = true;
    $('#verify-reset-code-form').hidden = true;
    $('#reset-password-form').hidden = true;
    $('#forgot-password-form').hidden = false;
    $('.tabs').hidden = true;
    $('.auth-switch-copy').hidden = true;
    $('#auth-error').hidden = true;
    $('#auth-title').textContent = 'Recuperar palavra-passe';
    $('#auth-description').textContent = 'Indique o seu e-mail para receber o código de 6 dígitos.';
    const loginEmail = $('#login-form').elements.email.value.trim();
    if (loginEmail) $('#forgot-password-form').elements.email.value = loginEmail;
    $('#forgot-password-form').elements.email.focus();
  };
  $('#forgot-password-open')?.addEventListener('click', showForgotPassword);
  $$('[data-back-login]').forEach((btn) => btn.addEventListener('click', () => setAuthMode('login')));

  $('#forgot-password-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $('button[type="submit"]', form);
    const email = form.elements.email.value.trim().toLowerCase();
    $('#auth-error').hidden = true;
    button.disabled = true;
    try {
      const res = await api('/api/auth/forgot-password', { method: 'POST', body: { email } });
      resetEmailPending = email;
      resetTokenPending = '';
      $('#reset-email-label').textContent = email;
      form.hidden = true;
      $('#verify-reset-code-form').hidden = false;
      $('#verify-reset-code-form').reset();
      $('#auth-title').textContent = 'Confirmar código';
      $('#auth-description').textContent = 'Passo 1 de 2 · Valide o código enviado para o seu e-mail.';
      $('#verify-reset-code-form').elements.code.focus();
      toast(res.message || 'Código enviado para o seu e-mail.', 'ok');
    } catch (error) {
      $('#auth-error').textContent = error.message;
      $('#auth-error').hidden = false;
    } finally {
      button.disabled = false;
    }
  });

  $('#resend-reset-code-btn')?.addEventListener('click', async () => {
    if (!resetEmailPending) return;
    const btn = $('#resend-reset-code-btn');
    $('#auth-error').hidden = true;
    btn.disabled = true;
    try {
      const res = await api('/api/auth/forgot-password', { method: 'POST', body: { email: resetEmailPending } });
      toast(res.message || 'Novo código enviado.', 'ok');
    } catch (error) {
      $('#auth-error').textContent = error.message;
      $('#auth-error').hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  $('#verify-reset-code-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $('button[type="submit"]', form);
    const code = form.elements.code.value.replace(/\D/g, '');
    $('#auth-error').hidden = true;
    button.disabled = true;
    try {
      const res = await api('/api/auth/verify-reset-code', {
        method: 'POST',
        body: { email: resetEmailPending, code },
      });
      resetTokenPending = res.resetToken;
      $('#reset-email-confirmed').textContent = resetEmailPending;
      form.hidden = true;
      $('#reset-password-form').hidden = false;
      $('#reset-password-form').reset();
      $('#auth-title').textContent = 'Nova palavra-passe';
      $('#auth-description').textContent = 'Passo 2 de 2 · Defina uma nova palavra-passe segura.';
      $('#reset-password-form').elements.newPassword.focus();
      toast('Código confirmado! Defina a sua nova palavra-passe.', 'ok');
    } catch (error) {
      $('#auth-error').textContent = error.message;
      $('#auth-error').hidden = false;
    } finally {
      button.disabled = false;
    }
  });

  $('#reset-password-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $('button[type="submit"]', form);
    const newPassword = form.elements.newPassword.value;
    const confirmPassword = form.elements.confirmPassword.value;
    $('#auth-error').hidden = true;
    if (newPassword !== confirmPassword) {
      $('#auth-error').textContent = 'As palavras-passe não coincidem.';
      $('#auth-error').hidden = false;
      return;
    }
    button.disabled = true;
    try {
      const res = await api('/api/auth/reset-password', {
        method: 'POST',
        body: { email: resetEmailPending, resetToken: resetTokenPending, newPassword },
      });
      toast(res.message || 'Palavra-passe atualizada com sucesso!', 'ok');
      const doneEmail = resetEmailPending;
      resetTokenPending = '';
      setAuthMode('login');
      $('#login-form').elements.email.value = doneEmail;
      $('#login-form').elements.password.value = '';
      $('#login-form').elements.password.focus();
    } catch (error) {
      $('#auth-error').textContent = error.message;
      $('#auth-error').hidden = false;
    } finally {
      button.disabled = false;
    }
  });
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
      if (result.user?.role !== 'admin') localStorage.removeItem('mandaja_admin_token');
      state.justRegistered = true;
      state.verificationEmail = '';
      form.reset();
      setAuthMode('login');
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
  $('#open-budget-btn')?.addEventListener('click', () => {
    window.location.href = '/orcamento';
  });
  $$('.amount-chips button').forEach((btn) => btn.addEventListener('click', () => {
    $('#amount-input').value = formatAmountInput(btn.dataset.amount);
    $$('.amount-chips button').forEach((b) => b.classList.toggle('active', b === btn));
  }));
  $('#deposit-btn').addEventListener('click', doDeposit);
  const copyDepositValue = async (selector, label, { stripSpaces = false } = {}) => {
    let val = $(selector)?.textContent?.trim();
    if (!val || val === '—') return;
    if (stripSpaces) val = val.replace(/\s+/g, '');
    try {
      await navigator.clipboard.writeText(val);
      toast(`${label} copiada.`, 'ok');
    } catch {
      toast(`${label}: ${val}`, 'ok');
    }
  };
  $('#ekwanza-copy-entity')?.addEventListener('click', () => copyDepositValue('#ekwanza-entity', 'Entidade', { stripSpaces: true }));
  $('#ekwanza-copy-payment-ref')?.addEventListener('click', () => copyDepositValue('#ekwanza-payment-ref', 'Referência', { stripSpaces: true }));
  $('#ekwanza-copy-ref')?.addEventListener('click', () => copyDepositValue('#ekwanza-qr-ref', 'ID do pedido'));
  $('#deposit-proof-input')?.addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    const status = $('#deposit-proof-status');
    const uploadBtn = $('#deposit-proof-upload-btn');
    const dropzone = $('#deposit-proof-dropzone');
    const title = $('#deposit-proof-title');
    const meta = $('#deposit-proof-meta');
    const chip = dropzone?.querySelector('.deposit-proof-chip');
    state.pendingDepositProof = null;
    if (uploadBtn) { uploadBtn.disabled = true; uploadBtn.textContent = 'Enviar comprovativo'; }
    if (!file) {
      resetDepositProofUi();
      return;
    }
    const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      resetDepositProofUi();
      if (status) { status.hidden = false; status.style.color = '#b91c1c'; status.textContent = 'Formato inválido. Use PNG, JPG, WEBP ou PDF.'; }
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      resetDepositProofUi();
      if (status) { status.hidden = false; status.style.color = '#b91c1c'; status.textContent = 'O ficheiro deve ter no máximo 3 MB.'; }
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.pendingDepositProof = { name: file.name, type: file.type, size: file.size, dataUrl: String(reader.result || '') };
      if (dropzone) dropzone.classList.add('has-file');
      if (title) title.textContent = file.name;
      if (meta) meta.textContent = `${(file.size / 1024).toFixed(0)} KB · Pronto para enviar`;
      if (chip) chip.textContent = 'Trocar';
      if (status) { status.hidden = true; status.textContent = ''; }
      if (uploadBtn) uploadBtn.disabled = false;
    };
    reader.onerror = () => {
      resetDepositProofUi();
      if (status) { status.hidden = false; status.style.color = '#b91c1c'; status.textContent = 'Não foi possível ler o ficheiro.'; }
    };
    reader.readAsDataURL(file);
  });
  $('#deposit-proof-upload-btn')?.addEventListener('click', uploadDepositProof);
  $('#ekwanza-done-btn')?.addEventListener('click', () => {
    resetDepositQrPanel();
    loadMe().catch(() => {});
    go('statement');
  });
  $('#ekwanza-reset-btn')?.addEventListener('click', resetDepositQrPanel);
  document.querySelectorAll('[data-google-auth]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.googleAuth === 'register' ? 'register' : 'login';
      loading(true);
      window.location.href = `/api/auth/google?mode=${mode}`;
    });
  });

  $('#google-step-next-btn')?.addEventListener('click', () => {
    const gForm = $('#google-signup-form');
    const phone = String(gForm?.elements.phone?.value || '').replace(/\s+/g, '');
    if (!/^9\d{8}$/.test(phone)) {
      showAuthError('O número deve ter 9 dígitos e começar por 9.');
      gForm?.elements.phone?.focus();
      return;
    }
    setGoogleSignupStep(2);
    gForm?.elements.withdrawalIban?.focus();
  });

  $('#google-step-back-btn')?.addEventListener('click', () => {
    setGoogleSignupStep(1);
  });

  $('#google-signup-cancel-btn')?.addEventListener('click', () => {
    fetch('/api/auth/google/cancel', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    showAuth();
  });

  $('#google-signup-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const phone = String(form.elements.phone?.value || '').replace(/\s+/g, '');
    const withdrawalIban = String(form.elements.withdrawalIban?.value || '').trim();
    const acceptTerms = Boolean(form.elements.acceptTerms?.checked);
    const submitBtn = $('#google-signup-submit-btn');

    if (!/^9\d{8}$/.test(phone)) {
      setGoogleSignupStep(1);
      showAuthError('O número deve ter 9 dígitos e começar por 9.');
      form.elements.phone?.focus();
      return;
    }
    if (!acceptTerms) {
      showAuthError('É necessário aceitar a Política de privacidade e os Termos de utilização para criar conta.');
      return;
    }

    if (submitBtn) submitBtn.disabled = true;
    $('#auth-error').hidden = true;
    loading(true);
    try {
      const result = await api('/api/auth/google/complete', {
        method: 'POST',
        body: { phone, withdrawalIban, acceptTerms: 'true' },
      });
      state.token = result.accessToken || result.token;
      localStorage.setItem(TOKEN_KEY, state.token);
      localStorage.removeItem('mandaja_admin_token');
      state.justRegistered = true;
      await loadMe();
      toast('Conta criada com Google!', 'ok');
    } catch (error) {
      if (error.code === 'INVALID_PHONE' || error.code === 'PHONE_TAKEN') setGoogleSignupStep(1);
      showAuthError(error.message);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
      loading(false);
    }
  });

  $('#withdrawals-list')?.addEventListener('click', (event) => {
    const proofBtn = event.target.closest('[data-proof-id]');
    if (proofBtn) {
      event.stopPropagation();
      openWithdrawalProof(proofBtn.dataset.proofId);
      return;
    }
    const detailEl = event.target.closest('[data-op-detail]');
    if (detailEl) openOperationDetails(detailEl.dataset.opDetail, detailEl.dataset.opId);
  });
  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-proof-id]')) return;
    const detailEl = event.target.closest('[data-op-detail]');
    if (!detailEl || detailEl.closest('#withdrawals-list')) return;
    openOperationDetails(detailEl.dataset.opDetail, detailEl.dataset.opId);
  });
  $('#op-detail-close')?.addEventListener('click', closeOperationDetails);
  $('#op-detail-overlay')?.addEventListener('click', (event) => {
    if (event.target.id === 'op-detail-overlay' || event.target.closest('[data-detail-close]')) {
      closeOperationDetails();
      return;
    }
    const depProofBtn = event.target.closest('[data-detail-view-deposit-proof]');
    if (depProofBtn) { openDepositProof(depProofBtn.dataset.detailViewDepositProof); return; }
    const wdProofBtn = event.target.closest('[data-detail-view-wd-proof]');
    if (wdProofBtn) { openWithdrawalProof(wdProofBtn.dataset.detailViewWdProof); return; }
    const uploadBtn = event.target.closest('[data-detail-upload-deposit-proof]');
    if (uploadBtn) { uploadDetailDepositProof(uploadBtn.dataset.detailUploadDepositProof); }
  });
  $('#op-detail-overlay')?.addEventListener('change', (event) => {
    if (event.target.id !== 'op-detail-proof-input') return;
    const file = event.target.files?.[0];
    const statusEl = $('#op-detail-proof-status');
    const uploadBtn = $('#op-detail-proof-upload-btn');
    const dropzone = $('#op-detail-proof-dropzone');
    const titleEl = $('#op-detail-proof-title');
    const metaEl = $('#op-detail-proof-meta');
    const chip = dropzone?.querySelector('.deposit-proof-chip');
    state.detailProof = null;
    if (uploadBtn) { uploadBtn.disabled = true; uploadBtn.textContent = 'Enviar comprovativo'; }
    if (!file) {
      dropzone?.classList.remove('has-file');
      if (titleEl) titleEl.textContent = 'Escolher ficheiro do comprovativo';
      if (metaEl) metaEl.textContent = 'Toque para seleccionar';
      if (chip) chip.textContent = 'Procurar';
      if (statusEl) statusEl.hidden = true;
      return;
    }
    const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      if (statusEl) { statusEl.hidden = false; statusEl.style.color = '#b91c1c'; statusEl.textContent = 'Use um ficheiro PNG, JPG, WEBP ou PDF.'; }
      event.target.value = '';
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      if (statusEl) { statusEl.hidden = false; statusEl.style.color = '#b91c1c'; statusEl.textContent = 'O comprovativo deve ter no máximo 3 MB.'; }
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.detailProof = { name: file.name, type: file.type, size: file.size, dataUrl: String(reader.result || '') };
      const sizeKb = Math.max(1, Math.round(file.size / 1024));
      dropzone?.classList.add('has-file');
      if (titleEl) titleEl.textContent = file.name;
      if (metaEl) metaEl.textContent = `${sizeKb} KB · pronto para enviar`;
      if (chip) chip.textContent = 'Alterar';
      if (statusEl) statusEl.hidden = true;
      if (uploadBtn) uploadBtn.disabled = false;
    };
    reader.readAsDataURL(file);
  });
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
  const wdAmountInput = $('#withdrawal-form input[name="amount"]');
  const updateWithdrawalFeeBox = () => {
    const gross = Math.max(0, Number(parseAmountInput(wdAmountInput?.value || '') || 0));
    const fee = Math.round(gross * 0.01 * 100) / 100;
    const net = Math.max(0, Math.round((gross - fee) * 100) / 100);
    const grossEl = $('#wd-fee-gross');
    const feeEl = $('#wd-fee-amount');
    const netEl = $('#wd-fee-net');
    if (grossEl) grossEl.textContent = `${money(gross)} AOA`;
    if (feeEl) feeEl.textContent = `− ${money(fee)} AOA`;
    if (netEl) netEl.textContent = `${money(net)} AOA`;
  };
  wdAmountInput?.addEventListener('input', updateWithdrawalFeeBox);
  updateWithdrawalFeeBox();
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
      registration.showNotification('MandaJá', {
        body: 'Notificações push activadas! Receberá os avisos instantaneamente neste dispositivo.',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'mandaja-push-enabled',
      }).catch(() => {});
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
    if (navGuideState.active) renderNavGuideStep();
  });
  $('#guide-btn')?.addEventListener('click', () => startNavGuide(0));
  $('#open-guide-btn')?.addEventListener('click', () => startNavGuide(0));
  $('#nav-guide-close')?.addEventListener('click', () => stopNavGuide({ completed: false }));
  $('#nav-guide-skip')?.addEventListener('click', () => stopNavGuide({ completed: false }));
  $('#nav-guide-backdrop')?.addEventListener('click', () => stopNavGuide({ completed: false }));
  $('#nav-guide-prev')?.addEventListener('click', () => {
    if (navGuideState.index > 0) {
      navGuideState.index -= 1;
      renderNavGuideStep();
    }
  });
  $('#nav-guide-next')?.addEventListener('click', () => {
    if (navGuideState.index >= NAV_GUIDE_STEPS.length - 1) {
      stopNavGuide({ completed: true });
    } else {
      navGuideState.index += 1;
      renderNavGuideStep();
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
  bindSchedulePickers();
  syncSchedulePickerLabels();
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

  $('#delete-account-btn')?.addEventListener('click', () => openModal('delete-account'));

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

/* ---------------- Guia de Navegação (Onboarding Tour) ---------------- */
const NAV_GUIDE_STORAGE_PREFIX = 'mandaja_nav_guide_seen:';
const NAV_GUIDE_STEPS = [
  { key: 's1', screen: 'home', selector: null },
  { key: 's2', screen: 'home', selector: '.balance-card' },
  { key: 's3', screen: 'home', selector: '.quick-actions' },
  { key: 's4', screen: 'home', selector: '.quick-actions [data-go="deposit"]' },
  { key: 's5', screen: 'home', selector: '#open-budget-btn' },
  { key: 's6', screen: 'home', selector: '#screen-home .countdown-card' },
  { key: 's7', screen: 'home', selector: '.top-actions' },
  { key: 's8', screen: 'home', selector: '.bottom-nav' },
  { key: 's9', screen: 'deposit', selector: '#deposit-form-panel' },
  { key: 's10', screen: 'statement', selector: '#screen-statement .summary-strip' },
  { key: 's11', screen: 'goals', selector: '#goal-form' },
  { key: 's12', screen: 'withdrawals', selector: '#withdrawal-form' },
  { key: 's13', screen: 'profile', selector: '#screen-profile .profile-panel' },
];

const navGuideState = {
  active: false,
  index: 0,
  returnScreen: 'home',
  autoTimer: null,
  autoCheckedUserId: null,
  repositionRaf: 0,
};

function navGuideStorageKey() {
  const userId = state.me?.user?.id;
  return userId ? `${NAV_GUIDE_STORAGE_PREFIX}${userId}` : null;
}

function hasSeenNavGuide() {
  if (state.me?.preferences?.navGuideSeen === true) return true;
  const key = navGuideStorageKey();
  if (!key) return true;
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return true;
  }
}

function markNavGuideSeen() {
  const key = navGuideStorageKey();
  if (key) {
    try {
      localStorage.setItem(key, '1');
    } catch { /* ignore storage errors */ }
  }
  if (state.me && state.me.preferences?.navGuideSeen !== true) {
    state.me.preferences = { ...(state.me.preferences || {}), navGuideSeen: true };
    if (navigator.onLine && !state.offlineMode) {
      api('/api/me/preferences', { method: 'PUT', body: { navGuideSeen: true } }).catch(() => {});
    }
  }
}

function maybeAutoStartNavGuide() {
  const userId = state.me?.user?.id;
  if (!userId || navGuideState.active || navGuideState.autoCheckedUserId === userId) return;
  navGuideState.autoCheckedUserId = userId;
  // Só aparece automaticamente para contas acabadas de criar e apenas uma vez.
  if (!state.justRegistered || state.budgetDeposit || hasSeenNavGuide()) return;
  state.justRegistered = false;
  clearTimeout(navGuideState.autoTimer);
  navGuideState.autoTimer = setTimeout(() => {
    if (state.me && !$('#app-screen')?.hidden && !navGuideState.active && !hasSeenNavGuide()) {
      markNavGuideSeen();
      startNavGuide(0);
    }
  }, 450);
}

function handleNavGuideKeydown(event) {
  if (!navGuideState.active) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    stopNavGuide({ completed: false });
  } else if (event.key === 'ArrowRight' || event.key === 'Enter') {
    const tag = event.target?.tagName;
    if (event.key === 'Enter' && (tag === 'BUTTON' || tag === 'A')) return;
    event.preventDefault();
    if (navGuideState.index >= NAV_GUIDE_STEPS.length - 1) stopNavGuide({ completed: true });
    else { navGuideState.index += 1; renderNavGuideStep(); }
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    if (navGuideState.index > 0) { navGuideState.index -= 1; renderNavGuideStep(); }
  }
}

function scheduleNavGuideReposition() {
  if (!navGuideState.active) return;
  cancelAnimationFrame(navGuideState.repositionRaf);
  navGuideState.repositionRaf = requestAnimationFrame(() => positionNavGuideElements());
}

function positionNavGuideElements() {
  if (!navGuideState.active) return;
  const overlay = $('#nav-guide');
  const spotlight = $('#nav-guide-spotlight');
  const card = $('#nav-guide-card');
  if (!overlay || !spotlight || !card) return;

  const step = NAV_GUIDE_STEPS[navGuideState.index];
  const target = step?.selector ? document.querySelector(step.selector) : null;
  const rect = target ? target.getBoundingClientRect() : null;
  const isVisible = rect && rect.width > 0 && rect.height > 0;

  if (!isVisible) {
    overlay.classList.remove('has-spotlight');
    spotlight.hidden = true;
    card.classList.add('is-centered');
    card.style.top = '';
    card.style.left = '';
    return;
  }

  overlay.classList.add('has-spotlight');
  spotlight.hidden = false;
  card.classList.remove('is-centered');

  const pad = 6;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const sTop = Math.max(4, rect.top - pad);
  const sLeft = Math.max(4, rect.left - pad);
  const sRight = Math.min(vw - 4, rect.right + pad);
  const sBottom = Math.min(vh - 4, rect.bottom + pad);
  const sWidth = Math.max(0, sRight - sLeft);
  const sHeight = Math.max(0, sBottom - sTop);

  spotlight.style.top = `${sTop}px`;
  spotlight.style.left = `${sLeft}px`;
  spotlight.style.width = `${sWidth}px`;
  spotlight.style.height = `${sHeight}px`;

  // Position card below target if space allows, otherwise above, otherwise centered.
  const margin = 14;
  const cardRect = card.getBoundingClientRect();
  const cardW = cardRect.width || Math.min(360, vw - 28);
  const cardH = cardRect.height || 210;

  const spaceBelow = vh - sBottom - margin;
  const spaceAbove = sTop - margin;

  let top;
  if (spaceBelow >= cardH) {
    top = sBottom + margin;
  } else if (spaceAbove >= cardH) {
    top = sTop - cardH - margin;
  } else {
    top = Math.max(12, Math.min(vh - cardH - 12, (vh - cardH) / 2));
  }

  let left = sLeft + sWidth / 2 - cardW / 2;
  left = Math.max(14, Math.min(vw - cardW - 14, left));

  card.style.top = `${top}px`;
  card.style.left = `${left}px`;
}

function renderNavGuideStep() {
  const overlay = $('#nav-guide');
  if (!overlay) return;
  const tr = (k, fb) => window.MandaJaI18n?.t(k, fb) || fb;
  const step = NAV_GUIDE_STEPS[navGuideState.index];
  if (!step) return;

  if (step.screen && state.screen !== step.screen) {
    go(step.screen);
  }

  const badgeEl = $('#nav-guide-badge');
  const counterEl = $('#nav-guide-counter');
  const titleEl = $('#nav-guide-title');
  const textEl = $('#nav-guide-text');
  const barEl = $('#nav-guide-progress-bar');
  const prevBtn = $('#nav-guide-prev');
  const nextBtn = $('#nav-guide-next');
  const skipBtn = $('#nav-guide-skip');

  const total = NAV_GUIDE_STEPS.length;
  const idx = navGuideState.index;

  if (badgeEl) badgeEl.textContent = tr(`guide.${step.key}.badge`, step.screen);
  if (counterEl) counterEl.textContent = `${idx + 1} / ${total}`;
  if (titleEl) titleEl.textContent = tr(`guide.${step.key}.title`, '');
  if (textEl) textEl.textContent = tr(`guide.${step.key}.text`, '');
  if (barEl) barEl.style.width = `${Math.round(((idx + 1) / total) * 100)}%`;
  if (prevBtn) prevBtn.disabled = idx === 0;
  if (nextBtn) nextBtn.textContent = idx === total - 1 ? tr('guide.done', 'Concluir') : tr('guide.next', 'Próximo');
  if (skipBtn) skipBtn.textContent = tr('guide.skip', 'Saltar guia');

  const target = step.selector ? document.querySelector(step.selector) : null;
  if (target) {
    const style = window.getComputedStyle(target);
    if (style.position !== 'fixed') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  positionNavGuideElements();
  setTimeout(positionNavGuideElements, 180);
  setTimeout(positionNavGuideElements, 360);
}

function startNavGuide(startIndex = 0) {
  const overlay = $('#nav-guide');
  if (!overlay || !state.me) return;
  if (!navGuideState.active) {
    navGuideState.returnScreen = state.screen || 'home';
  }
  const np = $('#notification-panel');
  if (np) np.hidden = true;
  navGuideState.active = true;
  navGuideState.index = Math.max(0, Math.min(NAV_GUIDE_STEPS.length - 1, startIndex));
  overlay.hidden = false;
  document.addEventListener('keydown', handleNavGuideKeydown);
  window.addEventListener('resize', scheduleNavGuideReposition);
  window.addEventListener('scroll', scheduleNavGuideReposition, { passive: true });
  renderNavGuideStep();
}

function stopNavGuide({ completed = false } = {}) {
  const overlay = $('#nav-guide');
  clearTimeout(navGuideState.autoTimer);
  cancelAnimationFrame(navGuideState.repositionRaf);
  navGuideState.active = false;
  if (overlay) {
    overlay.hidden = true;
    overlay.classList.remove('has-spotlight');
  }
  document.removeEventListener('keydown', handleNavGuideKeydown);
  window.removeEventListener('resize', scheduleNavGuideReposition);
  window.removeEventListener('scroll', scheduleNavGuideReposition);
  markNavGuideSeen();
  if (navGuideState.returnScreen && state.screen !== navGuideState.returnScreen) {
    go(navGuideState.returnScreen);
  }
  if (completed) {
    const tr = (k, fb) => window.MandaJaI18n?.t(k, fb) || fb;
    toast(tr('guide.toastDone', 'Guia concluído! Pode revê-lo quando quiser no ícone "?" ou em Perfil.'), 'ok');
  }
}

/* ---------------- Arranque ---------------- */
bind();

const params = new URLSearchParams(location.search);
const screenParam = params.get('screen');
if (['home', 'deposit', 'statement', 'profile', 'goals', 'withdrawals', 'support'].includes(screenParam)) {
  state.deepLinkScreen = screenParam;
}
const budgetRefParam = params.get('budgetRef');
const budgetSourceParam = params.get('source');
const budgetAmountParam = params.get('amount');
const budgetReturnUrlParam = params.get('returnUrl');
if (screenParam === 'deposit' && budgetSourceParam === 'orcamento' && budgetAmountParam) {
  const numericAmount = Number(budgetAmountParam);
  if (Number.isFinite(numericAmount) && numericAmount > 0) {
    state.budgetDeposit = {
      source: 'orcamento',
      budgetRef: budgetRefParam || '',
      returnUrl: budgetReturnUrlParam || '',
      amount: numericAmount,
    };
    const amountInput = $('#amount-input');
    if (amountInput) {
      amountInput.value = formatAmountInput(numericAmount);
    }
    const banner = $('#budget-deposit-banner');
    const meta = $('#budget-deposit-meta');
    if (banner) banner.hidden = false;
    if (meta) {
      meta.textContent = budgetRefParam
        ? `Referência ${budgetRefParam} · Clique em "Gerar código QR" para concluir.`
        : 'Valor pré-preenchido a partir da sua poupança no Orçamento.';
    }
  }
}
const depositResult = params.get('deposit');
if (depositResult === 'success') {
  toast(window.MandaJaI18n?.t('toast.depositSuccess', 'Pagamento confirmado! O saldo está a ser actualizado.') || 'Pagamento confirmado! O saldo está a ser actualizado.', 'ok');
  history.replaceState({}, '', '/application');
} else if (depositResult === 'failure') {
  toast(window.MandaJaI18n?.t('toast.depositFailure', 'O pagamento não foi concluído.') || 'O pagamento não foi concluído.', 'error');
  history.replaceState({}, '', '/application');
}

const googleAuthResult = new URLSearchParams(window.location.search).get('googleAuth');
const googleSignupFlag = new URLSearchParams(window.location.search).get('googleSignup');
const authTabParam = new URLSearchParams(window.location.search).get('tab');
const authErrorCode = new URLSearchParams(window.location.search).get('authError');
if (googleSignupFlag === '1') {
  history.replaceState({}, '', '/application');
  loading(true);
  fetch('/api/auth/google/pending', {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.pending) {
        throw new Error(data?.error?.message || 'Sessão de registo com Google expirada. Tente novamente.');
      }
      showGoogleSignup(data.pending);
    })
    .catch((err) => showAuth(err.message || 'Sessão de registo com Google expirada. Tente novamente.'))
    .finally(() => loading(false));
} else if (googleAuthResult === 'ok') {
  localStorage.removeItem('mandaja_admin_token');
  history.replaceState({}, '', '/application');
  loading(true);
  refreshSessionToken()
    .then(() => loadMe())
    .then(() => toast('Sessão iniciada com Google!', 'ok'))
    .catch((err) => showAuth(err.message || 'Não foi possível concluir o login com Google.'))
    .finally(() => loading(false));
} else {
  if (authErrorCode) {
    const errorMessages = {
      google_not_configured: 'Login com Google ainda não está configurado no servidor.',
      google_cancelled: 'Início de sessão com Google cancelado.',
      google_invalid_state: 'Sessão de segurança expirada. Tente novamente.',
      google_token_failed: 'Não foi possível validar o acesso com a Google.',
      google_email_unverified: 'A sua conta Google não tem o e-mail verificado.',
      google_account_not_found: 'Esta conta Google ainda não está registada no MandaJá. Crie a sua conta abaixo (ou clique em "Registar com Google").',
      account_blocked: 'A sua conta foi bloqueada. Contacte o administrador.',
      access_suspended: 'O acesso está temporariamente suspenso.',
    };
    history.replaceState({}, '', '/application');
    $('#app-screen').hidden = true;
    $('#auth-screen').hidden = false;
    setAuthMode(authTabParam === 'register' ? 'register' : 'login');
    showAuthError(errorMessages[authErrorCode] || 'Erro ao iniciar sessão com Google. Tente novamente.');
  } else {
    resumeSession();
  }
}
if (depositResult === 'success' || depositResult === 'failure') {
  setTimeout(() => {
    api('/api/me/deposits/sync', { method: 'POST' })
      .then(() => loadMe())
      .catch(() => {});
  }, 600);
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
