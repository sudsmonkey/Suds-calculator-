// Service worker for the pro portal app (portal.webmanifest). Scope: portal*.
// Network first, so pros always get the newest page; the last good copy is
// kept only so the app still opens with no signal. Supabase and other
// sites are never touched (job data is always live). Push notifications for
// job offers will hang off this file later (see PARKED.md).
const CACHE = 'sm-portal-v1';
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
