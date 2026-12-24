'use strict';

const crypto = require('node:crypto');
const config = require('./config');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.includes(':')) return false;
  const [salt, expected] = stored.split(':');
  const actual = crypto.scryptSync(String(password), salt, 64);
  const expectedBuf = Buffer.from(expected, 'hex');
  return actual.length === expectedBuf.length && crypto.timingSafeEqual(actual, expectedBuf);
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signToken(user) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({
    sub: user.id,
    role: user.role,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
  }));
  const signature = crypto.createHmac('sha256', config.jwtSecret)
    .update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

function verifyToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expected = crypto.createHmac('sha256', config.jwtSecret)
    .update(`${header}.${payload}`).digest('base64url');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (claims.exp && claims.exp < Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

const SESSION_COOKIE = 'mandaja_session';

function parseCookies(cookieHeader) {
  const cookies = {};
  if (typeof cookieHeader !== 'string' || !cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try { cookies[key] = decodeURIComponent(val); } catch { cookies[key] = val; }
  }
  return cookies;
}

function isHttpsRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || config.publicUrl.startsWith('https://');
}

function sessionCookieHeader(token, req, maxAgeSeconds = 7 * 24 * 3600) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token || '')}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (isHttpsRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function tokenFromRequest(req) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (match) return match[1].trim();
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE] || null;
}

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || 'ERROR';
  }
}

function requireUser(ctx) {
  const claims = verifyToken(tokenFromRequest(ctx.req));
  if (!claims) throw new HttpError(401, 'Sessão expirada. Faça login novamente.', 'UNAUTHORIZED');
  const user = require('./store').state.users.find((u) => u.id === claims.sub);
  if (!user) throw new HttpError(401, 'Utilizador não encontrado.', 'UNAUTHORIZED');
  if (user.emailVerified === false) throw new HttpError(403, 'Confirme o seu e-mail para continuar.', 'EMAIL_NOT_VERIFIED');
  if (user.blocked) throw new HttpError(423, 'O seu acesso foi bloqueado pelo administrador.', 'ACCOUNT_BLOCKED');
  if (require('./store').state.settings.accessBlocked) {
    throw new HttpError(423, 'O acesso está temporariamente suspenso.', 'ACCESS_SUSPENDED');
  }
  ctx.user = user;
  return user;
}

function requireAdmin(ctx, { allowFinance = true } = {}) {
  const claims = verifyToken(tokenFromRequest(ctx.req));
  if (!claims) throw new HttpError(401, 'Sessão expirada. Faça login novamente.', 'UNAUTHORIZED');
  const user = require('./store').state.users.find((u) => u.id === claims.sub);
  const allowed = allowFinance ? ['admin', 'finance'] : ['admin'];
  if (!user || !allowed.includes(user.role)) {
    throw new HttpError(403, 'Acesso reservado ao administrador.', 'FORBIDDEN');
  }
  if (user.blocked) {
    throw new HttpError(423, 'Esta conta administrativa está bloqueada.', 'ACCOUNT_BLOCKED');
  }
  ctx.user = user;
  return user;
}

function requireSuperAdmin(ctx) {
  return requireAdmin(ctx, { allowFinance: false });
}

module.exports = {
  SESSION_COOKIE, sessionCookieHeader,
  hashPassword, verifyPassword, signToken, verifyToken,
  tokenFromRequest, HttpError, requireUser, requireAdmin, requireSuperAdmin,
};
