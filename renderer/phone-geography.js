// GEOGRAPHY on the phone (modules/geography): the same page as on the laptop, running wholly here. Nothing is asked of the laptop
// while you play. The page's files come from the laptop once, at the first open, and are then kept on the phone:
//   first     the code, the places, the world map            (enough to play and study with the laptop off)
//   then      the textbook, the old borders                  in the background
//   last      flags and pictures                             in the background, last because they are the bulk
// Each version of the module has its own cache, 'hs-mod-geography-<version>' (sw.js hands the files out of it). A saved copy opens
// at once; if the laptop has a newer one it is fetched behind the page and used the next time the app opens. Old and new files
// never mix: every file is asked for with its version, and a laptop that has moved on answers 404. If the running version misses
// files it can then no longer get, a line above the page offers to load the new one. On the plain address the browser keeps nothing: there the page works while the laptop can be reached.
// PROGRESS is the module's own key, 'hs-geography', in this phone's storage. FORGET THIS PHONE wipes what came from the laptop
// ('hs-m-...' and the notes); the scores and study cards were made on this phone and never leave it, so they stay, as unsent
// notes do. "Erase my progress" in the page's settings clears them.
(() => {
  const UI = window.PhoneUI, main = document.querySelector('main');
  if (!UI?.addTab || !main) return;
  const ID = 'geography', DIR = new URL('../modules/geography/', location.href).href, CACHE = `hs-mod-${ID}-`;
  const KEEPS = location.protocol === 'https:' && 'caches' in window && 'serviceWorker' in navigator;
  UI.addTab(ID, '<svg viewBox="-12 -12 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.2"><circle r="9.5"/><ellipse rx="4" ry="9.5"/><path d="M-9.500,0 H9.500 M-8.200,-4.800 H8.200 M-8.200,4.800 H8.200"/></g></svg>', 'GEOGRAPHY', 'EVERYDAY');

  const css = document.createElement('style');
  css.textContent = `body.gg-on main { overflow: hidden; padding: 0 0 calc(66px + var(--safe-b)); touch-action: none; }
body.gg-on :is(.player, #setup, #lost, #rain, #twr-peek, #twr-say, .ptr) { display: none !important; } /* the page needs the room */ body.gg-on::before, body.gg-on::after { display: none; } /* and no scan lines over small map names */
.page.on.gg { height: 100%; animation: none; display: flex; flex-direction: column; } .gg-host { flex: 1; min-height: 0; }
.gg-new { display: flex; align-items: center; gap: 10px; padding: 8px 14px; border-bottom: 1px solid var(--g); } .gg-new span { flex: 1; font-size: 14px; line-height: 1.35; } .gg-new button { min-height: 44px; padding: 0 14px; border: 1px solid var(--g); color: var(--g-hot); white-space: nowrap; }
.gg-host .geo { --geo-st: 0px; --geo-sb: 0px; } .gg-host .gt { --gt-st: 0px; --gt-sb: 0px; } /* the app's own bars already keep clear of the edges */
.gg-host input[type=range] { margin-top: 0; }
.gg-msg { margin: 0; padding: 16px 14px; } .gg-msg button { margin-top: 12px; min-height: 48px; padding: 0 18px; border: 1px solid var(--g); color: var(--g-hot); }
@media (orientation: landscape) and (max-height: 500px) { body.gg-on .top { display: none; } body.gg-on .tabs > * { height: 46px; } body.gg-on main { padding-bottom: calc(46px + var(--safe-b)); } }`;
  document.head.append(css);
  const sec = document.createElement('section'); sec.className = 'page gg'; sec.dataset.page = ID;
  const host = document.createElement('div'); host.className = 'gg-host no-swipe'; // no-swipe: the app's tab swipe and pull-to-sync leave the map alone
  sec.append(host); main.append(sec);

  const emit = () => { if (window.GEO) GEO.emit('saved'); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const on = () => UI.tab() === ID;

  // ---------- which files there are ----------
  async function ask() { // the laptop's list: { v, css, js, files: [[name, bytes, fingerprint]] }; null = away; 'none' = it has no such module
    const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
    try { const r = await fetch(`${DIR}files`, { cache: 'no-store', signal: c.signal }); if (r.status === 404) return 'none'; if (!r.ok) return null; const l = await r.json(); return l && l.v && Array.isArray(l.files) && l.js.length ? l : null; } catch { return null; } finally { clearTimeout(t); }
  }
  // a saved copy good enough to play from, newest first ('files' is written last, once the first part is all there)
  async function saved() {
    if (!KEEPS) return []; const out = [];
    try { for (const k of await caches.keys()) if (k.startsWith(CACHE)) { const r = await (await caches.open(k)).match(`${DIR}files`); if (r) out.push(await r.json()); } } catch {}
    return out.filter((l) => l && l.v && l.js).sort((a, b) => b.at - a.at);
  }

  // ---------- keeping them ----------
  const S = { text: KEEPS ? 'NOT SAVED YET' : 'PLAYS WHILE THE LAPTOP IS ON', more: KEEPS ? '' : 'Open HYPERSPACE from its secure address or home screen icon to keep this on the phone.', share: KEEPS ? 0 : undefined };
  const stage = (n) => (/^data\/(pics|flags|maps)\/|\.(webp|png|svg)$/.test(n) ? 2 : !n.startsWith('data/') || /^data\/(places\/|world\.js|daily\.js)/.test(n) ? 0 : 1);
  let filling = null, full = false, moved = false, tries = 0; // moved = the laptop answered 404: it has a newer version by now
  const fill = (list, old, whole) => (filling ||= fillUp(list, old, whole).catch(() => {}).finally(() => { filling = null; emit(); if (moved && tries++ < 3) setTimeout(catchUp, 1500); }));
  // old = the version this page is running, when list is a newer one; whole = every file of the old one is on the phone
  async function fillUp(list, old, whole) {
    const c = await caches.open(CACHE + list.v), have = new Set((await c.keys()).map((r) => r.url)), all = list.files.reduce((a, f) => a + f[1], 0) || 1;
    const from = old ? await caches.open(CACHE + old.v) : null, same = new Map((old ? old.files : []).map((f) => [f[0], f[2]]));
    let got = 0, part = 0, failed = 0; full = moved = false;
    const show = () => {
      const done = got >= all; S.share = whole ? 1 : got / all;
      S.text = whole ? (done ? 'NEW VERSION SAVED' : 'SAVED FOR OFFLINE 100%') : `SAVED FOR OFFLINE ${done ? 100 : Math.min(99, Math.floor(got / all * 100))}%`;
      S.more = full ? 'This phone has no room for the rest.' : old ? (done ? (whole ? 'It opens the next time you start the app.' : 'A newer version is ready. Load it to use it.') : `A newer version is coming over: ${Math.floor(got / all * 100)}%`) : done ? '' : part === 0 ? 'Getting the game and the places...' : failed ? 'The rest comes over when the laptop is near. You can play without it.' : part === 1 ? 'You can play without the laptop now. The textbook is still coming.' : 'You can play without the laptop now. Pictures are still coming.';
      emit();
    };
    const mark = () => c.put(`${DIR}files`, new Response(JSON.stringify({ ...list, at: Date.now() }), { headers: { 'Content-Type': 'application/json' } }));
    const one = async ([name, size, print]) => {
      const u = DIR + name; if (have.has(u)) { got += size; return; }
      let r = from && same.get(name) === print ? await from.match(u) : null;
      if (!r) {
        const x = await fetch(`${u}?v=${list.v}`, { cache: 'no-store' }); if (x.status === 404) moved = true; if (!x.ok) throw new Error(name);
        const b = await x.blob(); if (b.size !== size) throw new Error(`${name} changed`); // (the laptop was updated meanwhile: the next list will be right)
        r = new Response(b, { headers: { 'Content-Type': x.headers.get('Content-Type') || '' } });
      }
      try { await c.put(u, r); } catch (e) { full = true; throw e; }
      got += size;
    };
    show();
    for (part = 0; part < 3; part++) {
      if (part === 2 && navigator.connection?.saveData) { S.more = 'Pictures wait: this phone is saving data.'; emit(); return; }
      const todo = list.files.filter((f) => stage(f[0]) === part); let at = 0, seen = 0;
      await Promise.all(Array.from({ length: part === 2 ? 3 : 4 }, async () => { while (at < todo.length && failed < 4 && !full) { const f = todo[at++]; try { await one(f); } catch { failed++; } if (++seen % 12 === 0) show(); } }));
      if (failed || full) { show(); return; }
      if (part === 0 && !whole) { await mark(); if (old) offer(); }
      show();
    }
    if (whole) { await mark(); offer(true); }
    tries = 0; part = 2; show();
  }
  // behind the open page: go on with what is missing, or fetch a newer version
  async function catchUp() {
    if (filling || !run) return; asked = Date.now();
    const l = await ask(); if (!l || l === 'none' || filling) return;
    if (!KEEPS) { if (l.v !== run.v) offer(); return; }
    // copies of versions that are neither running nor the laptop's are of no more use
    try { for (const k of await caches.keys()) if (k.startsWith(CACHE) && k !== CACHE + l.v && k !== CACHE + run.v) await caches.delete(k); } catch {}
    try { navigator.storage?.persist?.(); } catch {}
    if (l.v === run.v) return void fill(l, null);
    let whole = false; try { const have = new Set((await (await caches.open(CACHE + run.v)).keys()).map((r) => r.url)); whole = runSaved && run.files.every((f) => have.has(DIR + f[0])); } catch {}
    fill(l, run, whole);
  }
  // a file of the running version could not be had: the laptop may have moved on (asked at most every 15 seconds)
  let asked = 0;
  addEventListener('error', (e) => { const u = e.target && (e.target.src || e.target.href); if (api && typeof u === 'string' && u.startsWith(DIR) && Date.now() - asked > 15000) { asked = Date.now(); setTimeout(catchUp, 800); } }, true);

  // ---------- HD map pictures ----------
  // The pictures of the satellite, terrain and night maps are never saved by themselves: a picture map streams them from the laptop
  // while it is on. "Keep this map on the phone" is the person's own choice, and the page shows the size first. Kept are the levels
  // 0 to 5 (sharp down to one country on a phone), in a cache of their own, 'hs-geo-hd-<style>-<fingerprint>', which a new version of
  // the module leaves alone. With the laptop off and nothing kept, the map is the green one. The page finds this as GeoMap.keeper.
  const HD = 'hs-geo-hd-', HD_TOP = 5, keeping = new Map();
  async function hdSet(id) { // what keeping a style means: { stamp, top, bytes, files }
    const x = window.GEO && (GEO.get('hd/index') || (await GEO.need('hd/index').catch(() => ({})))['hd/index']), s = x && x.styles && x.styles[id]; if (!s || !/^[\w-]+$/.test(id)) return null;
    const top = Math.min(HD_TOP, s.levels.length - 1), files = []; let bytes = 0;
    for (let l = 0; l <= top; l++) { const L = s.levels[l], bits = atob(L.has || ''); bytes += L.bytes || 0; for (let n = 0; n < L.nx * L.ny; n++) if (bits.charCodeAt(n >> 3) & (1 << (n & 7))) files.push(`data/hd/${id}/${l}/${n % L.nx}-${Math.floor(n / L.nx)}.webp`); }
    return { id, stamp: s.stamp, top, bytes, files };
  }
  const keeper = {
    // -> { bytes, files, kept: true when all of it is on the phone, share: 0..1, busy, top } or null when this laptop has no such style
    async info(id) { const s = await hdSet(id); if (!s) return null; let n = 0; try { if (await caches.has(HD + id + '-' + s.stamp)) n = (await (await caches.open(HD + id + '-' + s.stamp)).keys()).length; } catch {} return { bytes: s.bytes, files: s.files.length, kept: n >= s.files.length, share: Math.min(1, n / (s.files.length || 1)), busy: keeping.has(id), top: s.top }; },
    // fetches what is missing -> Promise of true when all of it is kept. onProgress(0..1). Safe to call again after a break
    keep(id, onProgress) {
      if (keeping.has(id)) return keeping.get(id);
      const job = (async () => {
        const s = await hdSet(id); if (!s) return false;
        try { for (const k of await caches.keys()) if (k.startsWith(HD + id + '-') && k !== HD + id + '-' + s.stamp) await caches.delete(k); } catch {} // pictures of an older bake
        const c = await caches.open(HD + id + '-' + s.stamp), have = new Set((await c.keys()).map((r) => r.url)), todo = s.files.filter((f) => !have.has(DIR + f)); let done = s.files.length - todo.length, at = 0, failed = 0;
        const say = () => { try { if (onProgress) onProgress(done / (s.files.length || 1)); } catch {} };
        try { navigator.storage?.persist?.(); } catch {}
        say(); await Promise.all(Array.from({ length: 4 }, async () => { while (at < todo.length && failed < 6) { const f = todo[at++]; try { const r = await fetch(`${DIR}${f}?h=${s.stamp}`, { cache: 'no-store' }); if (!r.ok) throw new Error(f); await c.put(DIR + f, new Response(await r.blob(), { headers: { 'Content-Type': 'image/webp' } })); done++; if (done % 10 === 0) say(); } catch { failed++; } } }));
        say(); return done >= s.files.length;
      })().catch(() => false).finally(() => { keeping.delete(id); emit(); });
      keeping.set(id, job); return job;
    },
    async drop(id) { try { for (const k of await caches.keys()) if (k.startsWith(HD + id + '-')) await caches.delete(k); } catch {} emit(); },
  };

  // ---------- "there is a newer version" ----------
  let strip = null;
  function offer(whole) { // whole = the one that is open still has all its files
    if (strip || !api) return;
    strip = document.createElement('div'); strip.className = 'gg-new'; strip.innerHTML = `<span>${whole ? 'A newer GEOGRAPHY is ready.' : 'A newer GEOGRAPHY is here. Parts of this one can no longer be loaded.'} Your progress stays.</span><button data-gg="new">LOAD IT</button>`;
    strip.querySelector('button').onclick = () => renew(); sec.prepend(strip);
  }
  async function renew(drop) { // start the app's page again, this time on the new files
    if (window.GEO) GEO.store.flush(); try { if (drop && run) await caches.delete(CACHE + run.v); } catch {}
    try { sessionStorage.setItem('gg-open', '1'); } catch {} location.reload();
  }

  // ---------- opening ----------
  let api = null, run = null, runSaved = false, opening = null; const loaded = new Set();
  const load = (name, v) => loaded.has(name) ? true : new Promise((done, no) => {
    const isCss = name.endsWith('.css'), el = document.createElement(isCss ? 'link' : 'script');
    if (isCss) { el.rel = 'stylesheet'; el.href = `${DIR}${name}?v=${v}`; } else el.src = `${DIR}${name}?v=${v}`;
    el.onload = () => { loaded.add(name); done(true); }; el.onerror = () => { el.remove(); no(new Error(name)); };
    document.head.append(el);
  });
  function say(title, text, again, label = 'TRY AGAIN') {
    host.innerHTML = '<div class="gg-msg"><div class="card"><div class="h"></div><div class="sub nt-wrap"></div></div></div>';
    host.querySelector('.h').textContent = title; host.querySelector('.sub').textContent = text;
    if (again) { const b = document.createElement('button'); b.textContent = label; b.dataset.gg = 'again'; b.onclick = again === true ? () => open() : again; host.querySelector('.card').append(b); }
  }
  const open = () => (opening ||= openUp().finally(() => { opening = null; }));
  async function openUp() {
    if (api) return;
    say('GEOGRAPHY', 'Loading...');
    if (!run) { const old = (await saved())[0]; run = old || await ask(); runSaved = !!old; }
    if (!run || run === 'none') {
      const none = run === 'none'; run = null;
      return say(none ? 'NOT ON THIS LAPTOP' : 'LAPTOP NOT CONNECTED', none ? 'This laptop\'s HYPERSPACE has no GEOGRAPHY module. It comes with an update.' : KEEPS ? 'Open this page once while the laptop is on. After that it works without it, anywhere.' : 'On this address the page needs the laptop. From the home screen icon it can be kept on the phone.', true);
    }
    try { await Promise.all(run.css.map((f) => load(f, run.v))); for (const f of run.js) await load(f, run.v); } catch {
      const l = await ask(); if (l && l.v && l.v !== run.v) return say('THERE IS A NEWER VERSION', 'The laptop has a newer GEOGRAPHY than the one that was opening. Your progress stays.', () => renew(true), 'LOAD IT');
      return say('COULD NOT LOAD IT ALL', 'The laptop stopped answering half way. Try again when it is near.', true); }
    if (!window.GeoPage) return say('COULD NOT START', 'Close HYPERSPACE on the phone and open it again.', false);
    host.textContent = ''; if (KEEPS && window.GeoMap) GeoMap.keeper = keeper;
    api = GeoPage.mount(host, { phone: true, offline: S, moved: step });
    await api.ready; step();
    if (runSaved) { S.text = 'SAVED FOR OFFLINE'; S.share = 1; } emit();
    await wait(600); catchUp();
  }

  // ---------- the phone's Back ----------
  // While the page has somewhere to go back to, the browser's history holds one step of ours; Back takes it and the page goes back.
  let skip = 0;
  const mine = () => !!history.state?.hsGeo;
  function step() {
    if (!api || !on()) return;
    if (api.deep && !mine()) { try { history.pushState({ hsGeo: 1 }, ''); } catch {} } else if (!api.deep && mine()) { skip++; try { history.back(); } catch { skip--; } }
  }
  addEventListener('popstate', () => { if (skip > 0) { skip--; step(); return; } if (!api || !on() || mine() || !api.deep) return; api.back(); step(); });

  function tab() {
    const is = on(); document.body.classList.toggle('gg-on', is);
    if (is) { open(); if (api) { api.resize(); step(); } } else if (window.GEO) GEO.store.flush();
  }
  addEventListener('hs-tab', tab);
  addEventListener('hs-up', (e) => { if (!e.detail) return; if (api) catchUp(); else if (on()) open(); }); // the laptop is back: fetch the rest
  tab();
  try { if (sessionStorage.getItem('gg-open')) { sessionStorage.removeItem('gg-open'); setTimeout(() => UI.show(ID)); } } catch {} // back here after LOAD IT
  window.PhoneGeography = { state: S, get page() { return api; }, get filling() { return !!filling; }, get version() { return run && run.v; } }; // (for the test)
})();
