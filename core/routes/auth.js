'use strict';

const store = require('../store');
const config = require('../config');
const { hashPassword, verifyPassword, signToken, HttpError, requireUser } = require('../auth');

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    blocked: !!user.blocked,
    createdAt: user.createdAt,
  };
}

function validEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

module.exports = function registerAuthRoutes(app) {
  app.post('/api/auth/register', async ({ body }) => {
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const password = String(body.password || '');

    if (String(body.acceptTerms) !== 'true') {
      throw new HttpError(400, 'É necessário aceitar a Política de privacidade e os Termos de utilização.', 'TERMS_REQUIRED');
    }

    if (name.length < 2) throw new HttpError(400, 'Informe o seu nome.', 'INVALID_NAME');
    if (!validEmail(email)) throw new HttpError(400, 'Email inválido.', 'INVALID_EMAIL');
    if (!/^9\d{8}$/.test(phone)) throw new HttpError(400, 'O número deve ter 9 dígitos e começar por 9.', 'INVALID_PHONE');
    if (password.length < 6) throw new HttpError(400, 'A palavra-passe deve ter pelo menos 6 caracteres.', 'INVALID_PASSWORD');
    if (store.state.users.some((u) => u.email === email)) {
      throw new HttpError(409, 'Já existe uma conta com este email.', 'EMAIL_TAKEN');
    }

    const user = {
      id: `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name, email, phone,
      password: hashPassword(password),
      role: 'user',
      blocked: false,
      termsAcceptedAt: new Date().toISOString(),
      termsVersion: '2026-12-16',
      createdAt: new Date().toISOString(),
    };
    store.state.users.push(user);
    store.save();

    return { status: 201, body: { token: signToken(user), user: publicUser(user) } };
  });

  app.post('/api/auth/login', async ({ body }) => {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = store.state.users.find((u) => u.email === email);

    if (!user || !verifyPassword(password, user.password)) {
      throw new HttpError(401, 'Email ou palavra-passe incorrectos.', 'INVALID_CREDENTIALS');
    }
    if (user.blocked) {
      throw new HttpError(423, 'A sua conta foi bloqueada. Contacte o administrador.', 'ACCOUNT_BLOCKED');
    }
    if (user.role !== 'admin' && store.state.settings.accessBlocked) {
      throw new HttpError(423, 'O acesso está temporariamente suspenso.', 'ACCESS_SUSPENDED');
    }

    return { body: { token: signToken(user), user: publicUser(user) } };
  });

  app.get('/api/auth/me', async (ctx) => {
    requireUser(ctx);
    return { body: { user: publicUser(ctx.user) } };
  });
};

module.exports.publicUser = publicUser;
