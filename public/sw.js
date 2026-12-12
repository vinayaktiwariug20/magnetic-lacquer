// Offline cache for the installed app.
//
// The whole app is one page and one hashed script, and the physics runs in the
// browser, so once those two files are cached it works with no network at all.
//
//   page (navigations)  network first, so a new deploy shows up on the next
//                       launch; the cached copy only when offline.
//   /assets/*           cache first. Their names carry a content hash, so a
//                       cached one is never stale.
//   everything else     network first, cached copy as the fallback.
//
// Bump VERSION to throw every cache away.
const VERSION = 'v2';
const CACHE = `lacquer-${VERSION}`;
const MAX_ENTRIES = 24; // old hashed bundles pile up one per deploy; cap them

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    // The first visit loads the page BEFORE this worker controls it, so those
    // requests never pass through here. Fetch the page and everything it
    // names now, or the app would not work offline until a second launch.
    // Best effort: a failure here must not stop the worker installing.
    try {
      const cache = await caches.open(CACHE);
      const page = new URL('./', self.registration.scope).href;
      const res = await fetch(page, { cache: 'reload' });
      await remember(cache, page, res);
      const html = await res.text();
      const urls = new Set(['manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png']
        .map((f) => new URL(f, self.registration.scope).href));
      for (const m of html.matchAll(/(?:src|href)="([^"#?]+\/assets\/[^"#?]+)"/g)) {
        urls.add(new URL(m[1], page).href);
      }
      await Promise.allSettled([...urls].map(async (u) => {
        const r = await fetch(u, { cache: 'reload' });
        await remember(cache, u, r);
      }));
    } catch (err) { /* offline at install time: runtime caching still works */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if (k.startsWith('lacquer-') && k !== CACHE) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

async function remember(cache, req, res) {
  if (!res || !res.ok || res.type === 'opaque') return;
  await cache.put(req, res.clone());
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i++) await cache.delete(keys[i]);
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    await remember(cache, req, res);
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const page = await cache.match(new URL('./', self.registration.scope).href);
      if (page) return page;
    }
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  await remember(cache, req, res);
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    url.pathname.includes('/assets/') ? cacheFirst(req) : networkFirst(req),
  );
});
