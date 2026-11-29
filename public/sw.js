const CACHE_NAME = 'arhio-shell-v2';
const APP_SHELL = ['/', '/offline.html', '/manifest.webmanifest', '/icons/arhio.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('arhio-shell-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Do not intercept writes, cross-origin requests, auth, API calls, or user data.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () =>
        (await caches.match('/')) || (await caches.match('/offline.html'))
      )
    );
    return;
  }

  // Vite's fingerprinted production bundle only. Never cache arbitrary images,
  // profile media, documents, or other same-origin user content.
  if (url.pathname.startsWith('/assets/') &&
      /\.[a-f0-9]{8,}\./i.test(url.pathname) &&
      ['script', 'style', 'font'].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
  }
});
