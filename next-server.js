'use strict';

const http = require('node:http');
const next = require('next');
const config = require('./core/config');
const { createApp } = require('./core/http');
const registerRoutes = require('./core/register-routes');

// The existing API remains server-only and is forwarded through the Next.js origin.
// This keeps WiPay credentials and authentication logic off the browser bundle.
const api = registerRoutes(createApp({
  publicDir: require('node:path').join(__dirname, 'public'),
  adminDir: require('node:path').join(__dirname, 'admin'),
})).listen(Number(process.env.API_PORT || 3001));
api.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
});

const dev = process.argv.includes('--dev');
const app = next({ dev, dir: __dirname });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname.startsWith('/api/') || pathname === '/admin' || pathname.startsWith('/admin/')) {
      const proxy = http.request({ hostname: '127.0.0.1', port: Number(process.env.API_PORT || 3001),
        method: req.method, path: req.url, headers: req.headers }, (upstream) => {
        res.writeHead(upstream.statusCode || 502, upstream.headers);
        upstream.pipe(res);
      });
      proxy.on('error', () => {
        if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'API_UNAVAILABLE', message: 'Serviço temporariamente indisponível.' } }));
      });
      req.pipe(proxy);
      return;
    }
    handle(req, res);
  });
  server.listen(config.port, () => console.log(`MandaJa Next.js em http://localhost:${config.port}`));
});

require('./core/notifications').startScheduler();
