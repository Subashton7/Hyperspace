// HYPERSPACE phone app, offline: keeps the app itself (pages, scripts, fonts, icons) so it opens from the home
// screen with the laptop off. Music and covers live in the 'hs-music' cache, filled by SYNC in phone.js;
// covers are served from there, tracks are read by the page itself. The laptop's API is never cached.
// One cache per release: bump RELEASE with each version, so a new release never reads the old release's files.
const RELEASE = '0.52.0-budget1';
const APP = `hs-app-${RELEASE}`;
// every file phone.html loads (its scripts, styles, fonts, icons). Keep in step with phone.html.
const SHELL = ['phone.html', 'phone.css', 'phone-budget.css', 'purple.css', 'remote.js', 'vj-themes.js', 'phone-vj.js', 'accent.js', 'phone-outbox.js', 'todo-ops.js', 'phone.js', 'phone-mobile.js', 'phone-files.js', 'phone-manage.js', 'phone-budget.js', 'phone-power.js', 'phone-prep.js', 'phone-send.js', 'phone-thumb.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  '../node_modules/@fontsource/share-tech-mono/index.css', '../node_modules/@fontsource/orbitron/500.css', '../node_modules/@fontsource/orbitron/800.css', '../assets/subashton-text.png'];
const SHELL_PATHS = new Set(SHELL.map((u) => new URL(u, self.registration.scope).pathname));
// which pages came fresh from the laptop (so their old saved scripts must not be mixed in): client id → true
const FRESH = new Map();

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('hs-app-') && k !== APP).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// the laptop may simply be off: don't wait long for it
const timed = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/setup/') || url.pathname.startsWith('/media/track/') || url.pathname.startsWith('/media/zip/') || url.pathname.startsWith('/files/') || url.pathname.startsWith('/send/')) return;
  // covers: what SYNC saved, else the laptop
  if (url.pathname.startsWith('/media/art/')) {
    e.respondWith(caches.open('hs-music').then(async (c) => (await c.match(url.pathname)) || fetch(e.request).catch(() => new Response('', { status: 404 }))));
    return;
  }
  // the app: fresh from the laptop when it answers quickly, otherwise the saved copy
  e.respondWith((async () => {
    const c = await caches.open(APP);
    const shell = SHELL_PATHS.has(url.pathname), nav = e.request.mode === 'navigate';
    const id = nav ? e.resultingClientId : e.clientId;
    try {
      const r = await timed(fetch(e.request), 2500);
      // (shell files are never saved one by one: a fresh page refreshes the whole set together, so the saved copy is always one release's files)
      if (r.ok && !shell && !url.searchParams.has('k')) c.put(e.request, r.clone()).catch(() => {}); // (never a copy carrying the pairing key)
      if (nav && r.ok) { if (id) FRESH.set(id, true); e.waitUntil(refreshShell(c)); }
      return r;
    } catch {
      // saved copies of the app's own files only go to a page that itself came from the saved copy
      if (shell && !nav && id && FRESH.get(id)) return new Response('offline', { status: 503 });
      if (nav && id) FRESH.delete(id);
      return (await c.match(e.request, { ignoreSearch: true })) || (nav ? (await c.match('phone.html')) : null) || new Response('offline', { status: 503 });
    }
  })());
});
// fetch the whole shell again, and only swap it in when every file came
let refreshing = false;
async function refreshShell(c) {
  if (refreshing) return;
  refreshing = true;
  try {
    const got = await Promise.all(SHELL.map(async (u) => { const r = await fetch(u, { cache: 'reload' }); if (!r.ok) throw new Error(u); return [u, r]; }));
    await Promise.all(got.map(([u, r]) => c.put(u, r)));
  } catch {} finally { refreshing = false; }
}
