self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  try {
    const reqUrl = new URL(event.request.url);
    // Never intercept cross-origin requests (Firebase/Firestore streams, Google Auth, audio/media)
    // or dynamic backend API calls.
    if (reqUrl.origin !== self.location.origin || reqUrl.pathname.startsWith('/api/')) {
      return;
    }
  } catch {
    return;
  }
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request).then((res) => res || Response.error()))
  );
});
