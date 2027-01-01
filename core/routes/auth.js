'use strict';

const crypto = require('node:crypto');
const store = require('../store');
const config = require('../config');
const { hashPassword, verifyPassword, signToken, sessionCookieHeader, HttpError, requireUser } = require('../auth');
const notifications = require('../notifications');
const { maskIban, normalizeAngolaIban } = require('../withdrawals');

const OAUTH_STATE_COOKIE = 'mandaja_oauth_state';
const GOOGLE_SIGNUP_COOKIE = 'mandaja_google_signup';

function parseCookieValue(req, name) {
  const raw = String(req?.headers?.cookie || '');
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === name) {
      const val = part.slice(idx + 1).trim();
      try { return decodeURIComponent(val); } catch { return val; }
    }
  }
  return '';
}

function namedCookieHeader(name, value, req, maxAgeSeconds = 600) {
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').split(',')[0].trim().toLowerCase();
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const isHttps = !isLocal && (proto === 'https' || config.publicUrl.startsWith('https://'));
  const parts = [
    `${name}=${encodeURIComponent(value || '')}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function oauthStateCookieHeader(value, req, maxAgeSeconds = 600) {
  return namedCookieHeader(OAUTH_STATE_COOKIE, value, req, maxAgeSeconds);
}

function googleSignupCookieHeader(value, req, maxAgeSeconds = 20 * 60) {
  return namedCookieHeader(GOOGLE_SIGNUP_COOKIE, value, req, maxAgeSeconds);
}

function signGoogleSignup(payload) {
  const encoded = Buffer.from(JSON.stringify({
    sub: payload.sub || null,
    email: payload.email,
    name: payload.name,
    exp: Math.floor(Date.now() / 1000) + 20 * 60,
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', config.jwtSecret).update(`gsignup:${encoded}`).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyGoogleSignup(value) {
  if (typeof value !== 'string' || !value.includes('.')) return null;
  const [encoded, sig] = value.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', config.jwtSecret).update(`gsignup:${encoded}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!data?.email || (data.exp && data.exp < Math.floor(Date.now() / 1000))) return null;
    return data;
  } catch {
    return null;
  }
}

function signOAuthState(nonce, mode = 'login') {
  const safeMode = mode === 'register' ? 'register' : 'login';
  const payload = `${nonce}.${safeMode}`;
  const sig = crypto.createHmac('sha256', config.jwtSecret).update(`google:${payload}`).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyOAuthState(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split('.');
  if (parts.length !== 3) return null;
  const [nonce, mode, sig] = parts;
  if (!nonce || !sig || (mode !== 'login' && mode !== 'register')) return null;
  const payload = `${nonce}.${mode}`;
  const expected = crypto.createHmac('sha256', config.jwtSecret).update(`google:${payload}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { mode };
}

function googleRedirectUri(req) {
  if (config.google.redirectUri) return config.google.redirectUri;
  return `${config.resolvePublicUrl(req)}/api/auth/google/callback`;
}

function redirectResult(location, extraCookies = []) {
  const headers = { Location: location };
  if (extraCookies.length === 1) headers['Set-Cookie'] = extraCookies[0];
  else if (extraCookies.length > 1) headers['Set-Cookie'] = extraCookies;
  return { status: 302, headers, body: null };
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    withdrawalMethod: user.withdrawalIban ? { type: 'bank_transfer', ibanMasked: maskIban(user.withdrawalIban) } : null,
    role: user.role,
    blocked: !!user.blocked,
    deletionRequestedAt: user.deletionRequestedAt || null,
    deletionScheduledAt: user.deletionScheduledAt || null,
    lastLoginAt: user.lastLoginAt || null,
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
    const phone = String(body.phone || '').replace(/\s+/g, '');
    const rawIban = String(body.withdrawalIban || '').trim();
    const withdrawalIban = rawIban ? normalizeAngolaIban(rawIban) : null;
    const password = String(body.password || '');

    if (String(body.acceptTerms) !== 'true') {
      throw new HttpError(400, 'É necessário aceitar a Política de privacidade e os Termos de utilização.', 'TERMS_REQUIRED');
    }

    if (name.length < 2) throw new HttpError(400, 'Informe o seu nome.', 'INVALID_NAME');
    if (!validEmail(email)) throw new HttpError(400, 'Email inválido.', 'INVALID_EMAIL');
    if (!/^9\d{8}$/.test(phone)) throw new HttpError(400, 'O número deve ter 9 dígitos e começar por 9.', 'INVALID_PHONE');
    if (rawIban && !withdrawalIban) {
      throw new HttpError(400, 'Indique um IBAN angolano válido (AO06 seguido de 21 dígitos).', 'INVALID_IBAN');
    }
    if (password.length < 6) throw new HttpError(400, 'A palavra-passe deve ter pelo menos 6 caracteres.', 'INVALID_PASSWORD');
    if (!config.resend.apiKey) {
      throw new HttpError(503, 'A confirmação por e-mail ainda não está configurada. Contacte o suporte.', 'EMAIL_DELIVERY_NOT_CONFIGURED');
    }
    const existing = store.state.users.find((u) => u.email === email);
    if (existing && existing.emailVerified !== false) {
      throw new HttpError(409, 'Já existe uma conta com este email.', 'EMAIL_TAKEN');
    }
    const excludeUserId = existing ? existing.id : null;
    const phoneTaken = store.state.users.some(
      (u) => u.id !== excludeUserId && String(u.phone || '').replace(/\s+/g, '') === phone,
    );
    if (phoneTaken) {
      throw new HttpError(409, 'Já existe uma conta com este número de telefone.', 'PHONE_TAKEN');
    }
    if (withdrawalIban) {
      const ibanTaken = store.state.users.some(
        (u) => u.id !== excludeUserId && String(u.withdrawalIban || '').replace(/\s+/g, '').toUpperCase() === withdrawalIban,
      );
      if (ibanTaken) {
        throw new HttpError(409, 'Já existe uma conta com este IBAN.', 'IBAN_TAKEN');
      }
    }
    if (existing) {
      existing.phone = phone;
      if (withdrawalIban) existing.withdrawalIban = withdrawalIban;
      const limitMessage = tooManyOtpEmails(existing);
      if (limitMessage) throw new HttpError(429, limitMessage, 'OTP_RESEND_LIMIT');
      await sendOtp(existing);
      return { status: 200, body: { requiresVerification: true, email, message: 'Enviámos um código de confirmação para o seu e-mail.' } };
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
      lastLoginAt: new Date().toISOString(),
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
      if (user.deletionScheduledAt) {
        const when = new Date(user.deletionScheduledAt).toLocaleDateString('pt-PT');
        throw new HttpError(423, `Esta conta está bloqueada por pedido de eliminação (eliminação definitiva disponível a partir de ${when}).`, 'ACCOUNT_DELETION_PENDING');
      }
      throw new HttpError(423, 'A sua conta foi bloqueada. Contacte o administrador.', 'ACCOUNT_BLOCKED');
    }
    if (user.role !== 'admin' && store.state.settings.accessBlocked) {
      throw new HttpError(423, 'O acesso está temporariamente suspenso.', 'ACCESS_SUSPENDED');
    }

    user.lastLoginAt = new Date().toISOString();
    store.save();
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

  app.post('/api/auth/forgot-password', async ({ body }) => {
    const email = String(body.email || '').trim().toLowerCase();
    if (!validEmail(email)) throw new HttpError(400, 'E-mail inválido.', 'INVALID_EMAIL');
    if (!config.resend.apiKey) {
      throw new HttpError(503, 'A recuperação por e-mail ainda não está configurada. Contacte o suporte.', 'EMAIL_DELIVERY_NOT_CONFIGURED');
    }

    const neutral = {
      sent: true,
      message: 'Se este e-mail estiver registado, enviámos um código de 6 dígitos para recuperar a palavra-passe.',
    };
    const user = store.state.users.find((entry) => entry.email === email);
    if (!user || user.blocked) return { body: neutral };

    const now = Date.now();
    const sendTimes = (user.passwordResetSendTimes || []).filter((stamp) => now - Date.parse(stamp) < 60 * 60_000);
    user.passwordResetSendTimes = sendTimes;
    if (sendTimes.length >= 5) {
      throw new HttpError(429, 'Atingiu o limite de pedidos de recuperação. Tente novamente dentro de uma hora.', 'RESET_LIMIT');
    }
    if (user.passwordResetSentAt && now - Date.parse(user.passwordResetSentAt) < 60_000) {
      throw new HttpError(429, 'Aguarde um minuto antes de pedir outro código.', 'RESET_COOLDOWN');
    }

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    user.passwordResetHash = otpHash(user.id, `reset:${code}`);
    user.passwordResetExpiresAt = new Date(now + 15 * 60_000).toISOString();
    user.passwordResetAttempts = 0;
    user.passwordResetSentAt = new Date(now).toISOString();
    user.passwordResetSendTimes = [...sendTimes, user.passwordResetSentAt];
    store.save();

    try {
      await notifications.sendPasswordResetEmail(user.email, user.name, code);
    } catch (error) {
      console.error('[recuperação de palavra-passe] falha no envio:', error.message);
      throw new HttpError(502, 'Não foi possível enviar o código de recuperação. Tente novamente em instantes.', 'RESET_EMAIL_FAILED');
    }

    return { body: neutral };
  });

  app.post('/api/auth/verify-reset-code', async ({ body }) => {
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').replace(/\D/g, '');

    if (!validEmail(email)) throw new HttpError(400, 'E-mail inválido.', 'INVALID_EMAIL');
    if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'Indique o código de 6 dígitos enviado por e-mail.', 'INVALID_RESET_CODE');

    const user = store.state.users.find((entry) => entry.email === email);
    if (!user || !user.passwordResetHash || !user.passwordResetExpiresAt) {
      throw new HttpError(400, 'Código inválido ou expirado. Peça um novo código.', 'RESET_INVALID');
    }
    if (Date.now() > Date.parse(user.passwordResetExpiresAt)) {
      delete user.passwordResetHash;
      delete user.passwordResetExpiresAt;
      delete user.passwordResetTokenHash;
      user.passwordResetAttempts = 0;
      store.save();
      throw new HttpError(400, 'O código expirou. Peça um novo código.', 'RESET_EXPIRED');
    }
    if ((user.passwordResetAttempts || 0) >= 5) {
      throw new HttpError(429, 'Muitas tentativas inválidas. Peça um novo código.', 'RESET_MAX_ATTEMPTS');
    }

    const expected = Buffer.from(user.passwordResetHash, 'hex');
    const actual = Buffer.from(otpHash(user.id, `reset:${code}`), 'hex');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      user.passwordResetAttempts = (user.passwordResetAttempts || 0) + 1;
      store.save();
      throw new HttpError(400, 'Código inválido. Verifique o seu e-mail e tente novamente.', 'RESET_INVALID');
    }

    const resetToken = crypto.randomBytes(24).toString('base64url');
    user.passwordResetTokenHash = otpHash(user.id, `token:${resetToken}`);
    user.passwordResetExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    store.save();

    return { body: { ok: true, verified: true, resetToken } };
  });

  app.post('/api/auth/reset-password', async ({ body }) => {
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').replace(/\D/g, '');
    const resetToken = String(body.resetToken || '').trim();
    const newPassword = String(body.newPassword || '');

    if (!validEmail(email)) throw new HttpError(400, 'E-mail inválido.', 'INVALID_EMAIL');
    if (!resetToken && !/^\d{6}$/.test(code)) {
      throw new HttpError(400, 'Confirme o código enviado por e-mail primeiro.', 'INVALID_RESET_CODE');
    }
    if (newPassword.length < 6) throw new HttpError(400, 'A nova palavra-passe deve ter pelo menos 6 caracteres.', 'INVALID_PASSWORD');

    const user = store.state.users.find((entry) => entry.email === email);
    if (!user || !user.passwordResetExpiresAt) {
      throw new HttpError(400, 'Sessão de recuperação inválida ou expirada. Peça um novo código.', 'RESET_INVALID');
    }
    if (Date.now() > Date.parse(user.passwordResetExpiresAt)) {
      delete user.passwordResetHash;
      delete user.passwordResetExpiresAt;
      delete user.passwordResetTokenHash;
      user.passwordResetAttempts = 0;
      store.save();
      throw new HttpError(400, 'O código expirou. Peça um novo código.', 'RESET_EXPIRED');
    }

    if (resetToken) {
      if (!user.passwordResetTokenHash) {
        throw new HttpError(400, 'Sessão de recuperação inválida. Recomece o processo.', 'RESET_INVALID');
      }
      const expected = Buffer.from(user.passwordResetTokenHash, 'hex');
      const actual = Buffer.from(otpHash(user.id, `token:${resetToken}`), 'hex');
      if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        throw new HttpError(400, 'Token de recuperação inválido. Recomece o processo.', 'RESET_INVALID');
      }
    } else {
      if (!user.passwordResetHash) {
        throw new HttpError(400, 'Código inválido ou expirado. Peça um novo código.', 'RESET_INVALID');
      }
      if ((user.passwordResetAttempts || 0) >= 5) {
        throw new HttpError(429, 'Muitas tentativas inválidas. Peça um novo código.', 'RESET_MAX_ATTEMPTS');
      }
      const expected = Buffer.from(user.passwordResetHash, 'hex');
      const actual = Buffer.from(otpHash(user.id, `reset:${code}`), 'hex');
      if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        user.passwordResetAttempts = (user.passwordResetAttempts || 0) + 1;
        store.save();
        throw new HttpError(400, 'Código inválido. Verifique o seu e-mail e tente novamente.', 'RESET_INVALID');
      }
    }

    user.password = hashPassword(newPassword);
    delete user.passwordResetHash;
    delete user.passwordResetTokenHash;
    delete user.passwordResetExpiresAt;
    delete user.passwordResetSentAt;
    user.passwordResetAttempts = 0;
    user.passwordChangedAt = new Date().toISOString();
    store.save();

    return { body: { ok: true, message: 'Palavra-passe atualizada com sucesso. Já pode iniciar sessão.' } };
  });

  app.post('/api/auth/logout', async (ctx) => ({
    headers: { 'Set-Cookie': sessionCookieHeader('', ctx.req, 0) },
    body: { ok: true },
  }));

  app.get('/api/auth/google/config', async () => ({
    body: { enabled: Boolean(config.google.clientId && config.google.clientSecret) },
  }));

  app.get('/api/auth/google', async (ctx) => {
    const baseUrl = config.resolvePublicUrl(ctx.req);
    if (!config.google.clientId || !config.google.clientSecret) {
      return redirectResult(`${baseUrl}/application?authError=google_not_configured`);
    }
    const mode = ctx.query?.mode === 'register' ? 'register' : 'login';
    const nonce = crypto.randomBytes(24).toString('base64url');
    const state = signOAuthState(nonce, mode);
    const params = new URLSearchParams({
      client_id: config.google.clientId,
      redirect_uri: googleRedirectUri(ctx.req),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    return redirectResult(
      `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      [oauthStateCookieHeader(state, ctx.req, 600)],
    );
  });

  app.get('/api/auth/google/callback', async (ctx) => {
    const baseUrl = config.resolvePublicUrl(ctx.req);
    const clearState = oauthStateCookieHeader('', ctx.req, 0);
    const fail = (code) => redirectResult(`${baseUrl}/application?authError=${encodeURIComponent(code)}`, [clearState]);

    if (!config.google.clientId || !config.google.clientSecret) return fail('google_not_configured');

    const query = ctx.query || {};
    const oauthError = query.error || '';
    if (oauthError) return fail('google_cancelled');

    const code = query.code || '';
    const state = query.state || '';
    const cookieState = parseCookieValue(ctx.req, OAUTH_STATE_COOKIE);
    const verifiedState = state && cookieState && state === cookieState ? verifyOAuthState(state) : null;
    if (!code || !verifiedState) {
      return fail('google_invalid_state');
    }

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: config.google.clientId,
          client_secret: config.google.clientSecret,
          redirect_uri: googleRedirectUri(ctx.req),
          grant_type: 'authorization_code',
        }).toString(),
      });
      const tokenData = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokenData.access_token) {
        console.error('[google-auth] falha ao trocar código:', tokenRes.status, tokenData.error || '');
        return fail('google_token_failed');
      }

      const profileRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const profile = await profileRes.json().catch(() => ({}));
      const email = String(profile.email || '').trim().toLowerCase();
      if (!profileRes.ok || !validEmail(email) || profile.email_verified === false) {
        return fail('google_email_unverified');
      }

      let user = store.state.users.find((u) => u.email === email);
      if (user) {
        if (user.blocked) return fail('account_blocked');
        if (user.role !== 'admin' && store.state.settings.accessBlocked) return fail('access_suspended');
        if (!user.googleId && profile.sub) user.googleId = String(profile.sub);
        if (user.emailVerified === false) {
          user.emailVerified = true;
          user.emailVerifiedAt = new Date().toISOString();
        }
        user.lastLoginAt = new Date().toISOString();
        store.save();
        const token = signToken(user);
        return redirectResult(
          `${baseUrl}/application?googleAuth=ok`,
          [clearState, googleSignupCookieHeader('', ctx.req, 0), sessionCookieHeader(token, ctx.req)],
        );
      }

      if (store.state.settings.accessBlocked) return fail('access_suspended');
      if (verifiedState.mode === 'login') {
        return redirectResult(
          `${baseUrl}/application?tab=register&authError=google_account_not_found`,
          [clearState],
        );
      }
      const displayName = String(profile.name || email.split('@')[0] || 'Utilizador').trim().slice(0, 80);
      const pendingToken = signGoogleSignup({
        sub: profile.sub ? String(profile.sub) : null,
        email,
        name: displayName,
      });
      return redirectResult(
        `${baseUrl}/application?googleSignup=1`,
        [clearState, googleSignupCookieHeader(pendingToken, ctx.req, 20 * 60)],
      );
    } catch (error) {
      console.error('[google-auth] erro inesperado:', error.message);
      return fail('google_failed');
    }
  });

  app.get('/api/auth/google/pending', async (ctx) => {
    const pending = verifyGoogleSignup(parseCookieValue(ctx.req, GOOGLE_SIGNUP_COOKIE));
    if (!pending) {
      throw new HttpError(404, 'Sessão de registo com Google expirada. Tente novamente.', 'GOOGLE_SIGNUP_EXPIRED');
    }
    return { body: { pending: { name: pending.name, email: pending.email } } };
  });

  app.post('/api/auth/google/cancel', async (ctx) => ({
    headers: { 'Set-Cookie': googleSignupCookieHeader('', ctx.req, 0) },
    body: { ok: true },
  }));

  app.post('/api/auth/google/complete', async (ctx) => {
    const { body } = ctx;
    const pending = verifyGoogleSignup(parseCookieValue(ctx.req, GOOGLE_SIGNUP_COOKIE));
    if (!pending) {
      throw new HttpError(401, 'A sessão de registo com Google expirou. Inicie novamente.', 'GOOGLE_SIGNUP_EXPIRED');
    }

    if (String(body.acceptTerms) !== 'true') {
      throw new HttpError(400, 'É necessário aceitar a Política de privacidade e os Termos de utilização.', 'TERMS_REQUIRED');
    }

    const phone = String(body.phone || '').replace(/\s+/g, '');
    const rawIban = String(body.withdrawalIban || '').trim();
    const withdrawalIban = rawIban ? normalizeAngolaIban(rawIban) : null;

    if (!/^9\d{8}$/.test(phone)) {
      throw new HttpError(400, 'O número deve ter 9 dígitos e começar por 9.', 'INVALID_PHONE');
    }
    if (rawIban && !withdrawalIban) {
      throw new HttpError(400, 'Indique um IBAN angolano válido (AO06 seguido de 21 dígitos).', 'INVALID_IBAN');
    }
    if (store.state.settings.accessBlocked) {
      throw new HttpError(423, 'O acesso está temporariamente suspenso.', 'ACCESS_SUSPENDED');
    }

    const emailTaken = store.state.users.some((u) => u.email === pending.email);
    if (emailTaken) {
      throw new HttpError(409, 'Já existe uma conta com este email.', 'EMAIL_TAKEN');
    }
    const phoneTaken = store.state.users.some((u) => String(u.phone || '').replace(/\s+/g, '') === phone);
    if (phoneTaken) {
      throw new HttpError(409, 'Já existe uma conta com este número de telefone.', 'PHONE_TAKEN');
    }
    if (withdrawalIban) {
      const ibanTaken = store.state.users.some(
        (u) => String(u.withdrawalIban || '').replace(/\s+/g, '').toUpperCase() === withdrawalIban,
      );
      if (ibanTaken) {
        throw new HttpError(409, 'Já existe uma conta com este IBAN.', 'IBAN_TAKEN');
      }
    }

    const user = {
      id: `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name: pending.name,
      email: pending.email,
      phone,
      withdrawalIban,
      password: hashPassword(crypto.randomBytes(24).toString('hex')),
      role: 'user',
      blocked: false,
      emailVerified: true,
      emailVerifiedAt: new Date().toISOString(),
      authProvider: 'google',
      googleId: pending.sub || null,
      termsAcceptedAt: new Date().toISOString(),
      termsVersion: '2026-12-16',
      lastLoginAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    store.state.users.push(user);
    store.save();

    const token = signToken(user);
    return {
      status: 201,
      headers: {
        'Set-Cookie': [
          googleSignupCookieHeader('', ctx.req, 0),
          sessionCookieHeader(token, ctx.req),
        ],
      },
      body: { token, accessToken: token, user: publicUser(user) },
    };
  });

  app.get('/api/auth/me', async (ctx) => {
    requireUser(ctx);
    return { body: { user: publicUser(ctx.user) } };
  });
};

module.exports.publicUser = publicUser;
