// GymOS service worker: keeps the app shell for offline, and shows the morning alert.
const CACHE = 'gymos-v8';
const SHELL = ['/app', '/app.js', '/skeleton.js', '/attendance.js', '/trainer.js', '/trainer-rules.js', '/member-rules.js', '/demo.js', '/club.js', '/countries.js', '/qr.js', '/theme.js', '/fonts/fonts.css', '/fonts/inter.woff2', '/fonts/inter-rupee.woff2', '/fonts/archivo.woff2', '/fonts/archivo-rupee.woff2',
  '/manifest.webmanifest', '/icons/icon-192.png?v=2', '/icons/icon-512.png?v=2', '/icons/mark.png?v=2', '/favicon.png?v=2'];
const SCRIPTS = ['/app.js', '/skeleton.js', '/attendance.js', '/trainer.js', '/trainer-rules.js', '/member-rules.js', '/demo.js', '/club.js', '/countries.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== 'gymos-kind').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const keep = (key, r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(key, c)); } return r; };
self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || /^\/(api|auth)(\/|$)/.test(url.pathname)) return;
  if (req.mode === 'navigate' && url.pathname !== '/app') return; // landing and policy pages always come from the network
  // The page and its script come from the network first so updates show at once; the kept copy is for offline.
  if (req.mode === 'navigate' || SCRIPTS.includes(url.pathname)) {
    e.respondWith(fetch(req).then(r => keep(url.pathname, r)).catch(() => caches.match(url.pathname)));
    return;
  }
  if (/^\/(fonts|icons)\//.test(url.pathname) || SHELL.includes(url.pathname))
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => keep(req, r))));
});

// The alert arrives empty on purpose: no member detail passes through the push service.
self.addEventListener('push', e => {
  e.waitUntil(caches.match('/kind', { cacheName: 'gymos-kind' }).then(r => r ? r.text() : 'gym').catch(() => 'gym').then(kind =>
    self.registration.showNotification(kind === 'trainer' ? 'Your day is ready' : 'Gym plans are about to end', {
      body: kind === 'trainer' ? 'Tap to see today\'s sessions and who to remind.' : 'Tap to see who, and send the reminders.',
      icon: '/icons/icon-192.png?v=2', tag: 'morning', data: kind })));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const to = e.notification.data === 'trainer' ? '/app#home' : '/app#reminders';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(x => new URL(x.url).pathname === '/app');
    return w ? w.focus().then(() => w.navigate(to)) : self.clients.openWindow(to);
  }));
});
