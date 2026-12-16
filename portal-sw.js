// Service worker for the pro portal app (portal.webmanifest). Scope: portal*.
// Network first, so pros always get the newest page; the last good copy is
// kept only so the app still opens with no signal. Supabase and other
// sites are never touched (job data is always live). Push notifications for
// job offers will hang off this file later (see PARKED.md).
const CACHE = 'sm-portal-v2';   // bump to clear old copies
self.addEventListener('install', e => e.waitUntil((async () => {
  try { await (await caches.open(CACHE)).add('portal.html'); } catch (err) {}   // so the very first offline open works
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) (await caches.open(CACHE)).put(req.mode === 'navigate' ? 'portal.html' : req, res.clone());
      return res;
    } catch (err) {
      const hit = await caches.match(req.mode === 'navigate' ? 'portal.html' : req);
      if (hit) return hit;
      throw err;
    }
  })());
});

// Job alerts (see setupAlerts in portal.html and pushToPro in bright-endpoint).
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data && e.data.text() }; }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || 'Suds Monkey', {
      body: d.body || 'You have a new update in the pro portal.',
      tag: d.tag || undefined,
      icon: 'app-icons/portal-180.png',
      data: { url: d.url || 'portal.html' },
    });
    // red number on the home-screen icon = alerts not looked at yet
    // (portal.html clears it when opened)
    try {
      let n = 1;
      try { n = Math.max(1, (await self.registration.getNotifications()).length); } catch (err) {}
      if (self.navigator.setAppBadge) await self.navigator.setAppBadge(n);
    } catch (err) {}
    // an open portal refreshes its job list right away
    for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage('sm-refresh');
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || 'portal.html', self.registration.scope).href;
  e.waitUntil((async () => {
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
      if (c.url.startsWith(self.registration.scope) && 'focus' in c) { c.postMessage('sm-refresh'); return c.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
