// Service worker: makes the game installable and opens instantly from the home screen.
// Pages are fetched fresh when online (so updates arrive at once) and from cache when offline.
// Game traffic (socket.io) and the admin API are never cached.
const CACHE = 'alsundooq-v5';
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/brand/box-closed-512.webp'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/socket.io') || url.pathname.startsWith('/api/') || url.pathname === '/health') return;

  // Pages: network first. Offline, the same page from an earlier visit, or else the game's page.
  // Each page is kept under its own path (/?room=… is '/'), so a guide page such as /sections/cars
  // never takes the game's place.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(url.pathname, res.clone()));
          return res;
        })
        .catch(() => caches.match(url.pathname).then((hit) => hit || caches.match('/'))),
    );
    return;
  }

  // Built files have a content hash in their name, and the fonts never change: cache forever.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname.startsWith('/fonts/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
        return res;
      })),
    );
    return;
  }

  // Logo, avatar, section and game-mode pictures: from cache at once, refreshed in the background (so a new design arrives).
  if (url.pathname.startsWith('/avatars/') || url.pathname.startsWith('/brand/') || url.pathname.startsWith('/chests/') || url.pathname.startsWith('/sections/') || url.pathname.startsWith('/modes/')) {
    event.respondWith(
      caches.open(CACHE).then((c) => c.match(req).then((hit) => {
        const fresh = fetch(req).then((res) => {
          if (res.ok) c.put(req, res.clone());
          return res;
        }).catch(() => hit);
        return hit || fresh;
      })),
    );
    return;
  }
});
