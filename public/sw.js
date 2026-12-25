self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // Let browser fetch normally, fallback to cache if available
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request).then((res) => res || Response.error()))
  );
});
