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
const publicUrl = (process.env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');
const wipayClientId = process.env.WIPAY_CLIENT_ID || '';
const wipayClientSecret = process.env.WIPAY_CLIENT_SECRET || '';
const wipayMock = String(process.env.MOCK_WIPAY || '').toLowerCase() === 'true' ||
  !(wipayClientId && wipayClientSecret);

module.exports = {
  port,
  publicUrl,
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  dataFile: path.join(__dirname, '..', 'data', 'db.json'),
  // Functions Vercel devem usar primeiro a ligação pooled/transaction mode.
  databaseUrl: process.env.DATABASE_URL_POOLED || process.env.POSTGRES_URL || process.env.DATABASE_URL || '',
  cronSecret: process.env.CRON_SECRET || '',
  admin: {
    email: process.env.ADMIN_EMAIL || 'admin@mandaja.ao',
    password: process.env.ADMIN_PASSWORD || 'admin123',
    name: process.env.ADMIN_NAME || 'Administrador',
  },
  seedDemo: String(process.env.SEED_DEMO || 'true').toLowerCase() === 'true',
  wipay: {
    clientId: wipayClientId,
    clientSecret: wipayClientSecret,
    baseUrl: (process.env.WIPAY_BASE_URL || 'https://api.wipay.ao').replace(/\/+$/, ''),
    mock: wipayMock,
    cashoutMock: process.env.MOCK_WIPAY_CASHOUT === undefined
      ? wipayMock : String(process.env.MOCK_WIPAY_CASHOUT).toLowerCase() === 'true',
  },
  resend: {
    apiKey: process.env.RESEND_API_KEY || '',
    from: process.env.RESEND_FROM || 'MandaJa <poupanca@mandaja.ao>',
  },
  push: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || 'mailto:suporte@mandaja.ao',
  },
};
