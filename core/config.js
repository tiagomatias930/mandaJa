'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Carrega .env sem dependencias externas (apenas variaveis ainda nao definidas).
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || match[2].startsWith('#')) continue;
    if (process.env[match[1]] !== undefined) continue;
    process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}

const port = Number(process.env.PORT || 3000);
const explicitPublicUrl = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
const vercelUrl = (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '').trim();
const fallbackPublicUrl = vercelUrl ? `https://${vercelUrl}` : `http://localhost:${port}`;
const publicUrl = explicitPublicUrl || fallbackPublicUrl;
const wipayClientId = process.env.WIPAY_CLIENT_ID || '';
const wipayClientSecret = process.env.WIPAY_CLIENT_SECRET || '';

function resolvePublicUrl(req) {
  if (explicitPublicUrl) return explicitPublicUrl;
  const hostHeader = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  if (hostHeader) {
    const host = String(hostHeader).split(',')[0].trim();
    const protoHeader = req?.headers?.['x-forwarded-proto'];
    const proto = protoHeader
      ? String(protoHeader).split(',')[0].trim()
      : (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
    if (host) return `${proto}://${host}`.replace(/\/+$/, '');
  }
  return publicUrl;
}

module.exports = {
  port,
  publicUrl,
  resolvePublicUrl,
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  dataFile: path.join(__dirname, '..', 'data', 'db.json'),
  // Functions Vercel devem usar primeiro a ligação pooled/transaction mode.
  databaseUrl: process.env.DATABASE_URL_POOLED || process.env.POSTGRES_URL || process.env.DATABASE_URL || '',
  cronSecret: process.env.CRON_SECRET || '',
  admin: {
    email: process.env.ADMIN_EMAIL || '',
    password: process.env.ADMIN_PASSWORD || '',
    name: process.env.ADMIN_NAME || 'Administrador',
  },
  wipay: {
    clientId: wipayClientId,
    clientSecret: wipayClientSecret,
    baseUrl: (process.env.WIPAY_BASE_URL || 'https://api.wipay.ao').replace(/\/+$/, ''),
  },
  resend: {
    apiKey: process.env.RESEND_API_KEY || '',
    from: process.env.RESEND_FROM || 'MandaJa <poupanca@mandaja.ao>',
  },
  google: {
    clientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
    clientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    redirectUri: (process.env.GOOGLE_REDIRECT_URI || '').trim(),
  },
  push: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || 'mailto:suporte@mandaja.ao',
  },
  budget: {
    appUrl: (process.env.BUDGET_APP_URL || process.env.NEXT_PUBLIC_BUDGET_APP_URL || 'http://localhost:3001').replace(/\/+$/, ''),
    secret: process.env.MANDAJA_INTEGRATION_SECRET || 'mandaja-dev-integration-secret',
  },
};
