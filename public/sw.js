const CACHE_NAME = 'etude-v3';
const APP_SHELL_FILES = [
  '',
  'index.html',
  'manifest.json',
  'icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

function resolveScopedUrl(relativePath) {
  return new URL(relativePath, self.registration.scope).toString();
}

self.addEventListener('install', (event) => {
  const appShellUrls = APP_SHELL_FILES.map(resolveScopedUrl);
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(appShellUrls))
      .catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const scopeUrl = new URL(self.registration.scope);
  const url = new URL(request.url);
  if (url.origin !== scopeUrl.origin) return;
  if (!url.pathname.startsWith(scopeUrl.pathname)) return;
  if (url.pathname.endsWith('/robots.txt')) return;

  const indexUrl = resolveScopedUrl('index.html');

  // Navigation requests: network-first with offline fallback to cached shell
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const cloned = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(indexUrl, cloned));
          return response;
        })
        .catch(() => caches.match(indexUrl))
    );
    return;
  }

  // Static assets: stale-while-revalidate for fast startup and offline support
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const cloned = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, cloned));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
