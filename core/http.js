'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const { HttpError } = require('./auth');
const store = require('./store');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

const MAX_BODY = 2 * 1024 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > MAX_BODY) {
        reject(new HttpError(413, 'Pedido demasiado grande.', 'PAYLOAD_TOO_LARGE'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

function sendJson(res, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

function serveFile(res, file, headers = {}) {
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' || ext === '.webmanifest' ? 'no-cache' : 'public, max-age=3600',
    ...headers,
  });
  fs.createReadStream(file).pipe(res);
}

function databaseFailure(error) {
  const code = String(error?.code || '');
  if (['42P01', '42703', '42883'].includes(code)) {
    return {
      status: 503,
      code: 'DATABASE_SCHEMA_MISSING',
      reason: code,
      message: 'A estrutura da base MandaJa ainda não foi aplicada. Aplique as migrações Supabase e tente novamente.',
    };
  }
  if (code.startsWith('28')) {
    return {
      status: 503,
      code: 'DATABASE_AUTH_FAILED',
      reason: code,
      message: 'A Vercel não conseguiu autenticar na base de dados. Verifique a variável de ligação Supabase no ambiente Production.',
    };
  }
  if (code === 'MODULE_NOT_FOUND' && String(error?.message || '').includes('postgres')) {
    return {
      status: 503,
      code: 'DATABASE_DRIVER_MISSING',
      reason: code,
      message: 'O driver PostgreSQL não foi incluído neste deploy. Faça um novo deploy após instalar as dependências.',
    };
  }
  if (![
    'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'EHOSTUNREACH',
    'ERR_TLS_CERT_ALTNAME_INVALID', 'ERR_SSL_SSLV3_ALERT_HANDSHAKE_FAILURE',
    'MODULE_NOT_FOUND',
  ].includes(code) && !/^[0-9A-Z]{5}$/.test(code)) return null;
  if (code === 'MODULE_NOT_FOUND' && !String(error?.message || '').includes('postgres')) return null;
  return {
    status: 503,
    code: 'DATABASE_UNAVAILABLE',
    reason: code || error?.name || 'UNKNOWN',
    message: 'A base de dados está temporariamente indisponível. Consulte os logs da função na Vercel.',
  };
}

function createApp({ publicDir, adminDir }) {
  const routes = [];

  function register(method, pattern, handler, options = {}) {
    const keys = [];
    const source = pattern.replace(/:[A-Za-z_][A-Za-z0-9_]*/g, (match) => {
      keys.push(match.slice(1));
      return '([^/]+)';
    });
    routes.push({ method, regex: new RegExp(`^${source}$`), keys, handler, options });
  }

  const app = {
    get: (p, h, o) => register('GET', p, h, o),
    post: (p, h, o) => register('POST', p, h, o),
    put: (p, h, o) => register('PUT', p, h, o),
    patch: (p, h, o) => register('PATCH', p, h, o),
    delete: (p, h, o) => register('DELETE', p, h, o),

    async dispatch(req, requestUrl, body = {}, rawBody = '') {
      const url = requestUrl instanceof URL ? requestUrl : new URL(requestUrl, `http://${req.headers.host || 'localhost'}`);
      const pathname = decodeURIComponent(url.pathname);
      const operation = async () => {
        try {
          const matched = routes.find((route) => route.method === req.method && route.regex.test(pathname));
          if (!matched) throw new HttpError(404, 'Endpoint não encontrado.', 'NOT_FOUND');
          const captures = pathname.match(matched.regex).slice(1);
          const params = {};
          matched.keys.forEach((key, index) => { params[key] = decodeURIComponent(captures[index]); });
          const query = Object.fromEntries(url.searchParams.entries());
          const ctx = { req, res: null, params, query, body, rawBody, user: null };
          const result = await matched.handler(ctx);
          return {
            status: (result && result.status) || 200,
            headers: (result && result.headers) || undefined,
            body: result && Object.prototype.hasOwnProperty.call(result, 'body')
              ? result.body : (result === undefined ? { ok: true } : result),
          };
        } catch (error) {
          const status = error instanceof HttpError ? error.status : 500;
          if (status === 500) {
            console.error('[api] falha na rota', req.method, pathname, error?.code || 'INTERNAL_ERROR', error?.message || error);
            const failure = store.databaseEnabled ? databaseFailure(error) : null;
            if (failure) return { status: failure.status, body: { error: { code: failure.code, message: failure.message, reason: failure.reason } } };
          }
          return { status, body: { error: {
            code: error instanceof HttpError ? error.code : 'INTERNAL_ERROR',
            message: error.message || 'Erro interno.',
          } } };
        }
      };

      try {
        // Health check must not initialize/seed the app database.
        return pathname === '/api/health' ? await operation() : await store.withRequest(operation);
      } catch (error) {
        console.error('[api] falha ao abrir/transaccionar PostgreSQL', error?.code || 'DATABASE_ERROR', error?.message || error);
        const failure = databaseFailure(error);
        if (failure) return { status: failure.status, body: { error: { code: failure.code, message: failure.message, reason: failure.reason } } };
        return { status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'Não foi possível concluir a operação. Consulte os logs da função na Vercel.' } } };
      }
    },

    listen(port) {
      const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        const pathname = decodeURIComponent(url.pathname);

        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');

        if (req.method === 'OPTIONS') {
          res.writeHead(204);
          res.end();
          return;
        }

        try {
          let rawBody = '';
          let body = {};
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
            rawBody = await readBody(req);
            if (rawBody && (req.headers['content-type'] || '').includes('json')) {
              try { body = JSON.parse(rawBody); } catch { throw new HttpError(400, 'JSON inválido.', 'BAD_JSON'); }
            }
          }

          const matched = routes.find((r) => r.method === req.method && r.regex.test(pathname));
          if (matched) {
            const result = await app.dispatch(req, url, body, rawBody);
            if (!res.headersSent) sendJson(res, result.status, result.body, result.headers);
            return;
          }

          if (req.method === 'GET') {
            serveStatic(req, res, pathname, { publicDir, adminDir });
            return;
          }

          throw new HttpError(404, 'Endpoint não encontrado.', 'NOT_FOUND');
        } catch (error) {
          if (res.headersSent) return;
          const status = error instanceof HttpError ? error.status : 500;
          const code = error instanceof HttpError ? error.code : 'INTERNAL_ERROR';
          if (status === 500) console.error('[erro]', error);
          sendJson(res, status, { error: { code, message: error.message || 'Erro interno.' } });
        }
      });
      server.listen(port, () => {
        console.log(`MandaJa a correr em http://localhost:${port}`);
      });
      return server;
    },
  };

  return app;
}

function serveStatic(req, res, pathname, { publicDir, adminDir }) {
  const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/');
  const root = isAdmin ? adminDir : publicDir;
  let relative = isAdmin ? pathname.slice('/admin'.length) : pathname;
  if (relative === '' || relative === '/') relative = '/index.html';

  let filePath = path.resolve(root, `.${relative}`);
  if (!filePath.startsWith(path.resolve(root) + path.sep) && filePath !== path.resolve(root)) {
    sendJson(res, 403, { error: { code: 'FORBIDDEN', message: 'Acesso negado.' } });
    return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    // SPA fallback: rotas sem extensão devolvem o index da app correspondente.
    if (!path.extname(relative)) {
      filePath = path.join(root, 'index.html');
    } else {
      sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Ficheiro não encontrado.' } });
      return;
    }
  }

  if (filePath.endsWith('sw.js')) {
    serveFile(res, filePath, { 'Cache-Control': 'no-cache, no-store, must-revalidate' });
  } else {
    serveFile(res, filePath);
  }
}

module.exports = { createApp, sendJson };
