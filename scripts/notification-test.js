'use strict';

// Teste das notificações, perfil e lembretes (servidor a correr em localhost:3000).
const BASE = process.env.TEST_URL || 'http://localhost:3000';
let passed = 0;

function check(label, condition, detail = '') {
  if (!condition) throw new Error(`FALHOU: ${label} ${detail}`);
  passed++;
  console.log(`✓ ${label}`);
}

async function request(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data };
}

(async () => {
  const admin = await request('/api/auth/login', {
    method: 'POST', body: { email: 'admin@mandaja.ao', password: 'admin123' },
  });
  check('Login admin', admin.status === 200);
  const adminToken = admin.data.token;

  const user = await request('/api/auth/login', {
    method: 'POST', body: { email: 'tiagomatias072@gmail.com', password: 'senha123' },
  });
  check('Login utilizador', user.status === 200);
  const userToken = user.data.token;

  const notifications = await request('/api/me/notifications', { token: userToken });
  check('Lista de notificações', notifications.status === 200 &&
    Array.isArray(notifications.data.items) && notifications.data.unread >= 0,
    JSON.stringify(notifications.data?.error || ''));

  const deposit = await request('/api/deposits', {
    method: 'POST', token: userToken, body: { amount: 1000 },
  });
  check('Depósito cria notificação', deposit.status === 201);
  const afterDeposit = await request('/api/me/notifications', { token: userToken });
  check('Notificação de depósito presenta', afterDeposit.data.items.some((n) =>
    n.title === 'Depósito iniciado'), JSON.stringify(afterDeposit.data?.error || ''));

  const prefs = await request('/api/me/preferences', {
    method: 'PUT', token: userToken, body: { email: false, inApp: true },
  });
  check('Preferências guardadas', prefs.status === 200 && prefs.data.preferences.email === false);
  await request('/api/me/preferences', {
    method: 'PUT', token: userToken, body: { email: true },
  });

  const register = await request('/api/auth/register', {
    method: 'POST', body: {
      name: 'Utilizador Teste', email: 'teste@notificacoes.ao',
      phone: '923999999', password: 'senha123',
    },
  });
  if (register.status !== 201) {
    // Caso já exista de uma execução anterior, obtemos o token por login.
    const again = await request('/api/auth/login', {
      method: 'POST', body: { email: 'teste@notificacoes.ao', password: 'senha123' },
    });
    register.data = again.data;
  }
  const testToken = register.data.token;

  const profile = await request('/api/me/profile', {
    method: 'PUT', token: testToken, body: {
      name: 'Utilizador Teste Actualizado', email: 'teste@notificacoes.ao', phone: '923999999',
    },
  });
  check('Perfil actualizado', profile.status === 200 &&
    profile.data.user.name === 'Utilizador Teste Actualizado', JSON.stringify(profile.data?.error || ''));

  const password = await request('/api/me/password', {
    method: 'POST', token: testToken,
    body: { currentPassword: 'senha123', newPassword: 'senha456' },
  });
  check('Palavra-passe alterada', password.status === 200);
  const relogin = await request('/api/auth/login', {
    method: 'POST', body: { email: 'teste@notificacoes.ao', password: 'senha456' },
  });
  check('Login com nova palavra-passe', relogin.status === 200);

  const adminNotif = await request('/api/admin/notifications', { token: adminToken });
  check('Dados de notificações do admin', adminNotif.status === 200 &&
    !!adminNotif.data.settings && Array.isArray(adminNotif.data.log),
    JSON.stringify(adminNotif.data?.error || ''));

  const saved = await request('/api/admin/notifications/settings', {
    method: 'PUT', token: adminToken, body: {
      enabled: true, dayOfMonth: 5, time: '08:30',
      subject: 'Lembrete MandaJa — {name}', message: 'Olá, {name}! Não esqueça de poupar este mês.',
    },
  });
  check('Configuração do lembrete guardada', saved.status === 200 &&
    saved.data.settings.dayOfMonth === 5 && saved.data.settings.time === '08:30',
    JSON.stringify(saved.data?.error || ''));

  const send = await request('/api/admin/notifications/send', { method: 'POST', token: adminToken });
  check('Envio manual processado', send.status === 200 && !send.data.skipped && send.data.total > 0,
    JSON.stringify(send.data?.error || ''));
  check('Modo simulação identificado', send.data.simulated === true || send.data.simulated === false);

  const finalNotifications = await request('/api/me/notifications', { token: userToken });
  check('Lembrete criado como notificação', finalNotifications.data.items.some((n) =>
    n.type === 'reminder'), JSON.stringify(finalNotifications.data?.error || ''));

  const readAll = await request('/api/me/notifications/read-all', { method: 'POST', token: userToken });
  check('Marcar todas como lidas', readAll.status === 200 && readAll.data.marked > 0);
  const afterRead = await request('/api/me/notifications', { token: userToken });
  check('Contador a zero', afterRead.data.unread === 0);

  console.log(`\n${passed} verificações concluídas com sucesso.`);
})().catch((error) => {
  console.error('\n' + error.message);
  process.exit(1);
});
