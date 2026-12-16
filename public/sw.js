// KLIDAR service worker: keeps the app shell for offline starts and answers base-map
// tile requests from areas saved offline (Cache Storage 'klidar-area-*').
// Never caches /api/ or Supabase: finds, sites and hunts are not stored here.
const SHELL = 'klidar-shell-v1';
const TILE_HOSTS = ['elevation.nationalmap.gov', 'datacube.services.geo.ca', 'server.arcgisonline.com'];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

const ASSET_RE = /\/?assets\/[\w.-]+\.(?:js|css|woff2?|png|svg|wasm)/g;
// Built chunks name their siblings relative to /assets/: import("./scene-x.js").
const REL_RE = /["'`]\.\/([\w.-]+\.(?:js|css|wasm))["'`]/g;
// Hosts may send Vary: Origin; a crossorigin script must still find the copy fetched here.
const ANY = { ignoreVary: true };
const abs = (p) => new URL(p, self.location.origin).href;
const isPage = (res) => res.ok && res.type === 'basic' && !res.redirected;

/**
 * Keep the shell cache equal to what the current page needs: the built files it
 * names, plus the chunks those scripts load on demand. Files from older deploys go.
 */
async function syncShell(html) {
  const c = await caches.open(SHELL);
  const seen = new Set();
  const queue = (html.match(ASSET_RE) || []).map((p) => '/' + p.replace(/^\//, ''));
  while (queue.length) {
    const p = queue.shift();
    if (seen.has(p)) continue;
    seen.add(p);
    try {
      let res = await c.match(abs(p), ANY);
      if (!res) {
        res = await fetch(abs(p));
        if (!isPage(res)) continue;
        await c.put(abs(p), res.clone());
      }
      if (p.endsWith('.js')) {
        const js = await res.text();
        for (const q of js.match(ASSET_RE) || []) queue.push('/' + q.replace(/^\//, ''));
        for (const m of js.matchAll(REL_RE)) queue.push('/assets/' + m[1]);
      }
    } catch { /* offline or gone: picked up on the next launch */ }
  }
  for (const k of await c.keys()) {
    const path = new URL(k.url).pathname;
    if (path.startsWith('/assets/') && !seen.has(path)) await c.delete(k);
  }
}

async function storePage(res) {
  const c = await caches.open(SHELL);
  const text = await res.clone().text();
  const old = await c.match(abs('/'), ANY);
  const changed = !old || (await old.text()) !== text;
  await c.put(abs('/'), res);
  if (changed) await syncShell(text);
}

/** The Geist stylesheet and the font files it names, so type looks right offline. */
async function keepFonts(html) {
  const css = html.match(/https:\/\/fonts\.googleapis\.com\/css2\?[^"'<>\s]+/);
  if (!css) return;
  try {
    const res = await cacheFirst(css[0].replace(/&amp;/g, '&'));
    for (const m of (await res.clone().text()).matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)) await cacheFirst(m[1]).catch(() => {});
  } catch { /* fonts fall back to system type offline */ }
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  // Keep the app usable offline from the first visit, not only from the second.
  e.waitUntil((async () => {
    try {
      const res = await fetch(abs('/'), { cache: 'no-cache' });
      if (!isPage(res)) return;
      const html = await res.clone().text();
      await storePage(res);
      await keepFonts(html);
    } catch { /* offline install: the next online launch fills the shell */ }
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('klidar-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function shellFirstNetwork(req, e) {
  try {
    const res = await fetch(req);
    if (isPage(res)) e.waitUntil(storePage(res.clone()));
    return res;
  } catch (err) {
    const hit = await (await caches.open(SHELL)).match(abs('/'), ANY);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const c = await caches.open(SHELL);
  const hit = await c.match(req, ANY);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await c.put(req, res.clone());
  return res;
}

// Terrain tiles seen while browsing, kept on this phone only so a second visit draws at once.
// Settings, Clear cache removes them; saved areas live in their own caches.
const RECENT = 'klidar-recent-tiles';
const RECENT_MAX = 800;
let recentPuts = 0;

async function keepRecent(url, res) {
  const c = await caches.open(RECENT);
  await c.put(url, res);
  if (++recentPuts % 40) return;
  const keys = await c.keys();
  for (let i = 0; i < keys.length - RECENT_MAX; i++) await c.delete(keys[i]);
}

async function savedOrNetwork(req, e) {
  const hit = await caches.match(req.url, ANY);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok && (res.headers.get('content-type') || '').startsWith('image/')) {
      const copy = res.clone();
      e.waitUntil(keepRecent(req.url, copy).catch(() => {}));
    }
    return res;
  } catch (err) {
    // Areas saved before tiles went to 512 px hold 256 px copies; better than nothing offline.
    if (req.url.includes('size=512,512')) {
      const old = await caches.match(req.url.replace('size=512,512', 'size=256,256'), ANY);
      if (old) return old;
    }
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/')) return;
    if (req.mode === 'navigate') { e.respondWith(shellFirstNetwork(req, e)); return; }
    if (url.pathname.startsWith('/assets/')) { e.respondWith(cacheFirst(req)); return; }
    return;
  }
  if (TILE_HOSTS.includes(url.hostname)) { e.respondWith(savedOrNetwork(req, e)); return; }
  if (FONT_HOSTS.includes(url.hostname)) { e.respondWith(cacheFirst(req)); return; }
});
