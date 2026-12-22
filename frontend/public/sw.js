const CACHE = 'bdoline-v6';
const SHELL = ['/', '/index.html', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL).catch(() => {})));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/uploads')) {
    event.respondWith(
      fetch(event.request).catch(() => caches.match(event.request).then((hit) => hit || new Response(JSON.stringify({ erro: 'sem internet' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))),
    );
    return;
  }
  event.respondWith(
    caches.match(event.request).then((hit) => hit || fetch(event.request).then((res) => {
      const copia = res.clone();
      caches.open(CACHE).then((cache) => cache.put(event.request, copia));
      return res;
    }).catch(() => caches.match('/'))),
  );
});
