// HYPERSPACE phone app, offline: keeps the app itself (pages, scripts, fonts, icons) so it opens from the home
// screen with the laptop off. Music and covers live in the 'hs-music' cache, filled by SYNC in phone.js;
// covers are served from there, tracks are read by the page itself. The laptop's API is never cached.
// One cache per release and list of files: bump RELEASE with each version, so a new release never reads the old release's files.
const RELEASE = '0.68.0';
// every file phone.html loads (its scripts, styles, fonts, icons). Keep in step with phone.html.
const SHELL = ['phone.html', 'phone.css', 'phone-budget.css', 'phone-grocery.css', 'phone-native.css', 'phone-mhw.css', 'purple.css', 'remote.js', 'vj-themes.js', 'phone-vj.js', 'accent.js', 'phone-outbox.js', 'todo-ops.js', 'phone-icons.js', 'phone.js', 'phone-mobile.js', 'phone-hub.js', 'phone-grocery-brain.js', 'phone-grocery.js', 'phone-files.js', 'phone-photos.js', 'phone-manage.js', 'phone-budget.js', 'phone-power.js', 'phone-prep.js', 'phone-send.js', 'phone-native.js', 'phone-deep-calc.js', 'phone-deep.js', 'phone-ops.js', 'phone-markets.js', 'phone-watch.js', 'phone-hardware.js', 'phone-thumb.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'phone-maps.js', 'phone-gig.js', 'phone-mouse.css', 'phone-mouse.js', 'phone-home.css', 'phone-home.js',
  '../node_modules/@fontsource/share-tech-mono/index.css', '../node_modules/@fontsource/orbitron/500.css', '../node_modules/@fontsource/orbitron/800.css', '../assets/subashton-text.png'];
SHELL.push('phone-camp.js', 'phone-whiteboard.js', 'phone-guitar.js');
SHELL.push('cal-ops.js', 'phone-cal.js', 'phone-cal.css');
SHELL.push('phone-geography.js');
SHELL.push('phone-screen.css', 'phone-screen.js');
SHELL.push('phone-restart.js');
const APP = `hs-app-${RELEASE}-${[...SHELL.join()].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7).toString(36)}`; // (a file more or less is a new cache too)
const SHELL_PATHS = new Set(SHELL.map((u) => new URL(u, self.registration.scope).pathname));
// which pages came fresh from the laptop (so their old saved scripts must not be mixed in): client id → true
const FRESH = new Map();

// All or nothing: the app's own pages, scripts and styles must all come, or this new version is not installed and the phone keeps
// the one it has (the browser tries again at a later visit). Only a missing icon or font is let go.
const MUST = /^[^.\/][^\/]*\.(html|js|css)$/;
async function wholeShell() {
  return (await Promise.all(SHELL.map(async (u) => { const r = await fetch(u, { cache: 'reload' }).catch(() => null); if (r && r.ok) return [u, r]; if (MUST.test(u)) throw new Error(`${u} did not come`); return null; }))).filter(Boolean);
}
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const got = await wholeShell(), had = await caches.has(APP), c = await caches.open(APP);
    try { await Promise.all(got.map(([u, r]) => c.put(u, r))); } catch (err) { if (!had) await caches.delete(APP); throw err; } // (no room)
    await self.skipWaiting();
  })());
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
  // a module's page inside the app (GEOGRAPHY): its own caches, one per version, filled by phone-geography.js, not at install
  if (url.pathname.startsWith('/modules/')) { e.respondWith(moduleFile(e.request, url)); return; }
  // the app: fresh from the laptop when it answers quickly, otherwise the saved copy
  e.respondWith((async () => {
    const c = await caches.open(APP);
    const shell = SHELL_PATHS.has(url.pathname), nav = e.request.mode === 'navigate';
    const id = nav ? e.resultingClientId : e.clientId;
    // a page that itself came from the saved copy gets its files from there at once (each used to wait 2.5 s for a laptop that is off)
    if (shell && !nav && id && FRESH.get(id) === false) { const hit = await c.match(e.request, { ignoreSearch: true }); if (hit) return hit; }
    try {
      const r = await timed(fetch(e.request), 2500);
      // (shell files are never saved one by one: a fresh page refreshes the whole set together, so the saved copy is always one release's files)
      if (r.ok && !shell && !url.searchParams.has('k')) c.put(e.request, r.clone()).catch(() => {}); // (never a copy carrying the pairing key)
      if (nav && r.ok) { if (id) FRESH.set(id, true); e.waitUntil(refreshShell(c)); }
      return r;
    } catch {
      // saved copies of the app's own files only go to a page that itself came from the saved copy
      if (shell && !nav && id && FRESH.get(id)) return new Response('offline', { status: 503 });
      if (nav && id) FRESH.set(id, false);
      return (await c.match(e.request, { ignoreSearch: true })) || (nav ? (await c.match('phone.html')) : null) || new Response('offline', { status: 503 });
    }
  })());
});
// one file of a module page: exactly the version it asks for (?v=), saved or from the laptop, which answers 404 when it has moved
// on. Never another version's file: phone-geography.js then offers to load the new one
async function moduleFile(req, url) {
  const name = `hs-mod-${url.pathname.split('/')[2]}-`, key = url.origin + url.pathname, off = () => new Response('offline', { status: 503 });
  if (url.pathname.endsWith('/files')) return fetch(req).catch(off); // (what the laptop has now)
  // a picture of an HD map style: never part of a version. From the phone's own copy when the person chose to keep that map
  // (phone-geography.js fills 'hs-geo-hd-<style>-<fingerprint>'), else from the laptop while it is on; neither = the map stays green
  const hd = /^\/modules\/[a-z0-9-]+\/data\/hd\/([\w-]+)\//.exec(url.pathname);
  if (hd) {
    const h = url.searchParams.get('h'), pre = `hs-geo-hd-${hd[1]}-`; let hit = null;
    try { if (h) hit = await caches.match(key, { cacheName: pre + h }); else for (const k of await caches.keys()) if (k.startsWith(pre) && (hit = await caches.match(key, { cacheName: k }))) break; } catch {} // (no fingerprint asked: the small picture on the style card)
    return hit || timed(fetch(req), 10000).catch(off);
  }
  const mine = await caches.match(key, { cacheName: name + url.searchParams.get('v') });
  return mine || timed(fetch(req), 10000).catch(off);
}
// fetch the whole shell again, and only swap it in when every file came
let refreshing = false;
async function refreshShell(c) {
  if (refreshing) return;
  refreshing = true;
  try {
    const got = await wholeShell();
    await Promise.all(got.map(([u, r]) => c.put(u, r)));
  } catch {} finally { refreshing = false; }
}
