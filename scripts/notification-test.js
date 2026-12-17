'use strict';

// Confirma que as rotas de notificações continuam protegidas sem usar contas fictícias.
const BASE = process.env.TEST_URL || 'http://localhost:3000';
let passed = 0;

function check(label, condition) {
  if (!condition) throw new Error(`FALHOU: ${label}`);
  passed++;
  console.log(`✓ ${label}`);
}

async function request(path, method = 'GET') {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { Accept: 'application/json' },
  });
  let data = {};
  try { data = await response.json(); } catch { /* resposta vazia */ }
  return { response, data };
}

(async () => {
  const userNotifications = await request('/api/me/notifications');
  check('Notificações do utilizador exigem sessão',
    [401, 503].includes(userNotifications.response.status));

  const adminNotifications = await request('/api/admin/notifications');
  check('Notificações administrativas exigem sessão',
    [401, 503].includes(adminNotifications.response.status));

  const sendReminder = await request('/api/admin/notifications/send', 'POST');
  check('Envio de lembretes exige sessão administrativa',
    [401, 503].includes(sendReminder.response.status));

  console.log(`\n${passed} verificações concluídas.`);
})().catch((error) => {
  console.error(`\n${error.message}`);
  process.exit(1);
});
