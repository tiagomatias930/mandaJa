'use strict';

const CACHE = 'mandaja-v29';
const SHELL = [
  '/application', '/index.html', '/styles.css', '/i18n.js', '/app.js',
  '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/logo.png', '/ekwanza-qr.png',
  '/toqueGeral.mp3', '/toqueSaque.mp3', '/toqueManda-ja.wav',
];

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data.json(); } catch { data.body = event.data?.text() || ''; }
  event.waitUntil(Promise.all([
    self.registration.showNotification(data.title || 'MandaJa', {
      body: data.body || 'Tem uma nova actualização na sua carteira.',
      icon: '/icon-192.png', badge: '/icon-192.png', data: { url: data.url || '/application' },
    }),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      windows.forEach((client) => client.postMessage({ type: 'MANDAJA_PUSH_NOTIFICATION' }));
    }),
  ]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data?.url || '/application'));
});

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  // Respostas autenticadas e dados pessoais nunca entram na cache do service worker.
  if (new URL(request.url).pathname.startsWith('/api/')) return;

  // Navegação: rede primeiro, com fallback para a app shell (offline) apenas na app.
  if (request.mode === 'navigate') {
    const pathname = new URL(request.url).pathname;
    if (pathname.startsWith('/application')) {
      event.respondWith(
        fetch(request).then((response) => {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put('/application', copy));
          return response;
        }).catch(() => caches.match('/application').then((r) => r || caches.match('/index.html'))),
      );
      return;
    }
    return;
  }

  // Recursos estáticos: cache primeiro, com actualização em segundo plano.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response.ok) caches.open(CACHE).then((cache) => cache.put(request, response.clone()));
        return response;
      }).catch(() => cached);
      return cached || network;
    }),
  );
});
