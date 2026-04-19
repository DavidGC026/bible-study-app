/* Service Worker para Estudio Bíblico — offline-first del shell.
 *
 * Estrategias:
 *  - Navegación (HTML): network-first con fallback a /index.html cacheado.
 *  - Assets de Vite (/assets/*) y archivos estáticos: cache-first (immutable).
 *  - Iconos / manifest: stale-while-revalidate.
 *  - API (/api/*): NO se interceptan (las gestiona la capa offline + IndexedDB).
 *  - WebSockets y métodos no-GET: nunca se cachean.
 */

const VERSION = 'v1.0.2';
const PRECACHE = `eb-precache-${VERSION}`;
const RUNTIME  = `eb-runtime-${VERSION}`;

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRECACHE).then((cache) =>
      cache.addAll(PRECACHE_URLS.map((u) => new Request(u, { cache: 'reload' })))
        .catch(() => undefined),
    ).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => ![PRECACHE, RUNTIME].includes(k)).map((k) => caches.delete(k)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function isApiRequest(url) {
  return url.pathname.startsWith('/api/') || url.pathname === '/ws';
}

function isAssetRequest(url) {
  return url.pathname.startsWith('/assets/') ||
    /\.(?:js|css|woff2?|ttf|otf|png|jpg|jpeg|gif|webp|svg|ico)$/i.test(url.pathname);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isApiRequest(url)) return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirstNavigate(req));
    return;
  }

  if (isAssetRequest(url)) {
    event.respondWith(cacheFirst(req));
    return;
  }

  event.respondWith(staleWhileRevalidate(req));
});

async function networkFirstNavigate(req) {
  try {
    const fresh = await fetch(req);
    const cache = await caches.open(RUNTIME);
    cache.put('/index.html', fresh.clone()).catch(() => {});
    return fresh;
  } catch {
    const cached = await caches.match('/index.html');
    if (cached) return cached;
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>Sin conexión</title>' +
      '<body style="font-family:sans-serif;background:#0b1220;color:#e2e8f0;display:grid;place-items:center;height:100vh;margin:0">' +
      '<div style="text-align:center"><h1>Sin conexión</h1><p>La app aún no tiene un caché inicial. Conéctate una vez para instalarla.</p></div>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' }, status: 200 },
    );
  }
}

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) return cached;
  try {
    const fresh = await fetch(req);
    if (fresh.ok && fresh.type === 'basic') {
      const cache = await caches.open(RUNTIME);
      cache.put(req, fresh.clone()).catch(() => {});
    }
    return fresh;
  } catch (e) {
    return cached || Response.error();
  }
}

async function staleWhileRevalidate(req) {
  const cached = await caches.match(req);
  const network = fetch(req).then((res) => {
    if (res.ok && res.type === 'basic') {
      caches.open(RUNTIME).then((c) => c.put(req, res.clone())).catch(() => {});
    }
    return res;
  }).catch(() => cached);
  return cached || network;
}
