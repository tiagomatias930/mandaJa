'use strict';

const crypto = require('node:crypto');
const store = require('../store');
const config = require('../config');
const { hashPassword, verifyPassword, signToken, sessionCookieHeader, HttpError, requireUser } = require('../auth');
const notifications = require('../notifications');
const { normalizeAngolaIban, maskIban } = require('../withdrawals');

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    withdrawalMethod: user.withdrawalIban ? { type: 'bank_transfer', ibanMasked: maskIban(user.withdrawalIban) } : null,
    role: user.role,
    blocked: !!user.blocked,
    createdAt: user.createdAt,
  };
}

function validEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function otpHash(userId, code) {
  return crypto.createHmac('sha256', config.jwtSecret).update(`${userId}:${code}`).digest('hex');
}

function issueOtp(user) {
  const now = Date.now();
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  user.emailVerificationHash = otpHash(user.id, code);
  user.emailVerificationExpiresAt = new Date(now + 15 * 60_000).toISOString();
  user.emailVerificationAttempts = 0;
  user.emailVerificationSentAt = new Date(now).toISOString();
  user.emailVerificationSendTimes = [
    ...(user.emailVerificationSendTimes || []).filter((stamp) => now - Date.parse(stamp) < 60 * 60_000),
    user.emailVerificationSentAt,
  ];
  return code;
}

function tooManyOtpEmails(user) {
  const now = Date.now();
  const sendTimes = (user.emailVerificationSendTimes || []).filter((stamp) => now - Date.parse(stamp) < 60 * 60_000);
  user.emailVerificationSendTimes = sendTimes;
  if (sendTimes.length >= 5) return 'Atingiu o limite de envios. Tente novamente dentro de uma hora.';
  if (user.emailVerificationSentAt && now - Date.parse(user.emailVerificationSentAt) < 60_000) {
    return 'Aguarde um minuto antes de pedir outro código.';
  }
  return null;
}

async function sendOtp(user) {
  const code = issueOtp(user);
  store.save();
  try {
    await notifications.sendVerificationEmail(user.email, user.name, code);
  } catch (error) {
    console.error('[verificação de e-mail] falha no envio:', error.message);
    throw new HttpError(502, 'A conta ficou pendente, mas não foi possível enviar o código. Tente reenviar em instantes.', 'OTP_EMAIL_FAILED');
  }
}

module.exports = function registerAuthRoutes(app) {
  app.get('/api/health', async () => {
    const status = await store.databaseHealth();
    if (!status.configured) {
      return { status: 503, body: { ok: false, database: 'not_configured' } };
    }
    if (!status.schemaReady) {
      return { status: 503, body: { ok: false, database: 'connected', schema: 'missing_migrations' } };
    }
    return { body: { ok: true, database: 'connected', schema: 'ready' } };
  });

  app.post('/api/auth/register', async ({ body }) => {
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const withdrawalIban = normalizeAngolaIban(body.withdrawalIban);
    const password = String(body.password || '');

    if (String(body.acceptTerms) !== 'true') {
      throw new HttpError(400, 'É necessário aceitar a Política de privacidade e os Termos de utilização.', 'TERMS_REQUIRED');
    }

    if (name.length < 2) throw new HttpError(400, 'Informe o seu nome.', 'INVALID_NAME');
    if (!validEmail(email)) throw new HttpError(400, 'Email inválido.', 'INVALID_EMAIL');
    if (!/^9\d{8}$/.test(phone)) throw new HttpError(400, 'O número deve ter 9 dígitos e começar por 9.', 'INVALID_PHONE');
    if (!withdrawalIban) throw new HttpError(400, 'Indique um IBAN angolano válido para receber levantamentos.', 'INVALID_WITHDRAWAL_IBAN');
    if (password.length < 6) throw new HttpError(400, 'A palavra-passe deve ter pelo menos 6 caracteres.', 'INVALID_PASSWORD');
    if (!config.resend.apiKey) {
      throw new HttpError(503, 'A confirmação por e-mail ainda não está configurada. Contacte o suporte.', 'EMAIL_DELIVERY_NOT_CONFIGURED');
    }
    const existing = store.state.users.find((u) => u.email === email);
    if (existing && existing.emailVerified === false) {
      existing.withdrawalIban = withdrawalIban;
      const limitMessage = tooManyOtpEmails(existing);
      if (limitMessage) throw new HttpError(429, limitMessage, 'OTP_RESEND_LIMIT');
      await sendOtp(existing);
      return { status: 200, body: { requiresVerification: true, email, message: 'Enviámos um código de confirmação para o seu e-mail.' } };
    }
    if (existing) {
      throw new HttpError(409, 'Já existe uma conta com este email.', 'EMAIL_TAKEN');
    }

    const user = {
      id: `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name, email, phone,
      withdrawalIban,
      password: hashPassword(password),
      role: 'user',
      blocked: false,
      emailVerified: false,
      termsAcceptedAt: new Date().toISOString(),
      termsVersion: '2026-12-16',
      createdAt: new Date().toISOString(),
    };
    store.state.users.push(user);
    await sendOtp(user);

    return { status: 201, body: { requiresVerification: true, email: user.email, message: 'Enviámos um código de confirmação para o seu e-mail.' } };
  });

  app.post('/api/auth/verify-email', async (ctx) => {
    const { body } = ctx;
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').trim();
    if (!validEmail(email) || !/^\d{6}$/.test(code)) {
      throw new HttpError(400, 'Introduza o e-mail e o código de 6 dígitos.', 'INVALID_OTP');
    }
    const user = store.state.users.find((entry) => entry.email === email);
    if (!user) throw new HttpError(400, 'E-mail ou código inválido.', 'INVALID_OTP');
    if (user.emailVerified !== false) {
      const token = signToken(user);
      return {
        headers: { 'Set-Cookie': sessionCookieHeader(token, ctx.req) },
        body: { token, accessToken: token, user: publicUser(user) },
      };
    }
    if (!user.emailVerificationHash || !user.emailVerificationExpiresAt || Date.now() > Date.parse(user.emailVerificationExpiresAt)) {
      throw new HttpError(400, 'O código expirou. Peça um novo código.', 'OTP_EXPIRED');
    }
    if (Number(user.emailVerificationAttempts || 0) >= 6) {
      throw new HttpError(429, 'Foram excedidas as tentativas. Peça um novo código.', 'OTP_ATTEMPTS_EXCEEDED');
    }
    user.emailVerificationAttempts = Number(user.emailVerificationAttempts || 0) + 1;
    const supplied = Buffer.from(otpHash(user.id, code), 'hex');
    const expected = Buffer.from(user.emailVerificationHash, 'hex');
    const matches = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
    if (!matches) {
      store.save();
      throw new HttpError(400, 'E-mail ou código inválido.', 'INVALID_OTP');
    }
    user.emailVerified = true;
    user.emailVerifiedAt = new Date().toISOString();
    delete user.emailVerificationHash;
    delete user.emailVerificationExpiresAt;
    delete user.emailVerificationAttempts;
    delete user.emailVerificationSentAt;
    delete user.emailVerificationSendTimes;
    store.save();
    const token = signToken(user);
    return {
      headers: { 'Set-Cookie': sessionCookieHeader(token, ctx.req) },
      body: { token, accessToken: token, user: publicUser(user) },
    };
  });

  app.post('/api/auth/resend-verification', async ({ body }) => {
    const email = String(body.email || '').trim().toLowerCase();
    if (!validEmail(email)) throw new HttpError(400, 'E-mail inválido.', 'INVALID_EMAIL');
    const user = store.state.users.find((entry) => entry.email === email);
    if (!user || user.emailVerified !== false) return { body: { sent: true } };
    const limitMessage = tooManyOtpEmails(user);
    if (limitMessage) throw new HttpError(429, limitMessage, 'OTP_RESEND_LIMIT');
    await sendOtp(user);
    return { body: { sent: true } };
  });

  app.post('/api/auth/login', async (ctx) => {
    const { body } = ctx;
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = store.state.users.find((u) => u.email === email);

    if (!user || !verifyPassword(password, user.password)) {
      throw new HttpError(401, 'Email ou palavra-passe incorrectos.', 'INVALID_CREDENTIALS');
    }
    if (user.emailVerified === false) {
      throw new HttpError(403, 'Confirme o seu e-mail antes de iniciar sessão.', 'EMAIL_NOT_VERIFIED');
    }
    if (user.blocked) {
      throw new HttpError(423, 'A sua conta foi bloqueada. Contacte o administrador.', 'ACCOUNT_BLOCKED');
    }
    if (user.role !== 'admin' && store.state.settings.accessBlocked) {
      throw new HttpError(423, 'O acesso está temporariamente suspenso.', 'ACCESS_SUSPENDED');
    }

    const token = signToken(user);
    return {
      headers: { 'Set-Cookie': sessionCookieHeader(token, ctx.req) },
      body: { token, accessToken: token, user: publicUser(user) },
    };
  });

  app.post('/api/auth/refresh', async (ctx) => {
    const user = requireUser(ctx);
    const token = signToken(user);
    return {
      headers: { 'Set-Cookie': sessionCookieHeader(token, ctx.req) },
      body: { token, accessToken: token, user: publicUser(user) },
    };
  });

  app.post('/api/auth/logout', async (ctx) => ({
    headers: { 'Set-Cookie': sessionCookieHeader('', ctx.req, 0) },
    body: { ok: true },
  }));

  app.get('/api/auth/me', async (ctx) => {
    requireUser(ctx);
    return { body: { user: publicUser(ctx.user) } };
  });
};

module.exports.publicUser = publicUser;
