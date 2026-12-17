'use strict';

// Teste rápido de ponta a ponta da API (assume servidor a correr em localhost:3000).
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
  const home = await fetch(BASE);
  check('PWA servida', home.status === 200 && (await home.text()).includes('MandaJa'));

  const manifest = await request('/manifest.webmanifest');
  check('Manifest servido', manifest.status === 200 && manifest.data.display === 'standalone');

  const adminLogin = await request('/api/auth/login', {
    method: 'POST', body: { email: 'admin@mandaja.ao', password: 'admin123' },
  });
  check('Login admin', adminLogin.status === 200 && adminLogin.data.user.role === 'admin');
  const adminToken = adminLogin.data.token;

  const kpis = await request('/api/admin/kpis', { token: adminToken });
  check('KPIs administrativos', kpis.status === 200 && kpis.data.users.total >= 3, JSON.stringify(kpis.data?.error || ''));

  const userLogin = await request('/api/auth/login', {
    method: 'POST', body: { email: 'tiagomatias072@gmail.com', password: 'senha123' },
  });
  check('Login utilizador', userLogin.status === 200 && userLogin.data.user.role === 'user');
  const userToken = userLogin.data.token;

  const me = await request('/api/me', { token: userToken });
  check('Saldo e contagem de dias', me.status === 200 && me.data.balance === 15000 &&
    typeof me.data.withdrawal.daysRemaining === 'number', JSON.stringify(me.data?.error || ''));

  const deposit = await request('/api/deposits', { method: 'POST', token: userToken, body: { amount: 5000 } });
  check('Pedido de pagamento criado', deposit.status === 201 && !!deposit.data.checkoutUrl,
    JSON.stringify(deposit.data?.error || ''));

  const callback = await request('/api/demo/callback', {
    method: 'POST', body: { referenceId: deposit.data.referenceId, status: 'accepted' },
  });
  check('Callback confirmado', callback.status === 200 && callback.data.found === true);

  const me2 = await request('/api/me', { token: userToken });
  check('Saldo creditado após callback', me2.data.balance === 20000);

  const block = await request('/api/admin/users/usr_demo_1/block', {
    method: 'PATCH', token: adminToken, body: { blocked: true },
  });
  check('Bloqueio de utilizador', block.status === 200 && block.data.user.blocked === true);

  const blocked = await request('/api/me', { token: userToken });
  check('Acesso bloqueado aplicado', blocked.status === 423);

  await request('/api/admin/users/usr_demo_1/block', {
    method: 'PATCH', token: adminToken, body: { blocked: false },
  });

  const invalidMethod = await request('/api/admin/settings', {
    method: 'PUT', token: adminToken, body: { withdrawalMethod: 'Bitcoin' },
  });
  check('Método de levantamento inválido rejeitado', invalidMethod.status === 400);

  const saved = await request('/api/admin/settings', {
    method: 'PUT', token: adminToken,
    body: { withdrawalDate: '2027-01-15', withdrawalMethod: 'PayPay' },
  });
  check('Definições guardadas', saved.status === 200 && saved.data.settings.withdrawalDate === '2027-01-15');

  const me3 = await request('/api/me', { token: userToken });
  check('Utilizador vê novas definições', me3.data.withdrawal.method === 'PayPay' &&
    me3.data.withdrawal.date === '2027-01-15');

  await request('/api/admin/settings', {
    method: 'PUT', token: adminToken,
    body: { withdrawalDate: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 0)).toISOString().slice(0, 10), withdrawalMethod: 'Multicaixa Express' },
  });

  console.log(`\n${passed} verificações concluídas com sucesso.`);
})().catch((error) => {
  console.error('\n' + error.message);
  process.exit(1);
});
