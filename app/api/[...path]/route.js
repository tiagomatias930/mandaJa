import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createApp } = require('../../../core/http');
const registerRoutes = require('../../../core/register-routes');
const store = require('../../../core/store');
const path = require('node:path');
const api = registerRoutes(createApp({
  publicDir: path.join(process.cwd(), 'public'),
  adminDir: path.join(process.cwd(), 'admin'),
}));
const MAX_BODY_BYTES = 5 * 1024 * 1024;

async function handle(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  let rawBody = '';
  let body = {};
  if (!['GET', 'HEAD'].includes(request.method)) {
    const bytes = Buffer.from(await request.arrayBuffer());
    if (bytes.length > MAX_BODY_BYTES) {
      return Response.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Pedido demasiado grande.' } }, { status: 413 });
    }
    rawBody = bytes.toString('utf8');
    if (rawBody && (request.headers.get('content-type') || '').includes('json')) {
      try { body = JSON.parse(rawBody); }
      catch {
        return Response.json({ error: { code: 'BAD_JSON', message: 'JSON inválido.' } }, { status: 400 });
      }
    }
  }

  const req = {
    method: request.method,
    headers: Object.fromEntries(request.headers.entries()),
  };
  const result = await api.dispatch(req, request.url, body, rawBody);
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  if (result.headers) {
    for (const [key, value] of Object.entries(result.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item !== undefined) headers.append(key, String(item));
        }
      } else {
        headers.set(key, String(value));
      }
    }
  }
  if ([301, 302, 303, 307, 308].includes(result.status)) {
    return new Response(null, { status: result.status, headers });
  }
  return Response.json(result.body, {
    status: result.status,
    headers,
  });
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
