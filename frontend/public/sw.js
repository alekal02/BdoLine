const CACHE = '__CACHE_VERSION__';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/sw.js'];

async function listaPrecache() {
  try {
    const res = await fetch('/precache.json', { cache: 'no-store' });
    if (res.ok) {
      const lista = await res.json();
      if (Array.isArray(lista) && lista.length) return lista;
    }
  } catch { /* primeira instalação sem manifesto */ }
  return SHELL;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const lista = await listaPrecache();
    await Promise.all(lista.map((url) => cache.add(url).catch(() => {})));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes.filter((n) => n !== CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.tipo === 'SKIP_WAITING') self.skipWaiting();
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
    }).catch(() => caches.match('/index.html').then((hit) => hit || caches.match('/')))),
  );
});
