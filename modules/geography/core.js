// GEOGRAPHY core: the small shared piece every other file leans on. Loaded first.
//   GEO.put(id, obj)        a data file hands over what it holds. id = path under data/ without ".js", e.g. 'places/cities'
//   GEO.get(id)             what was put, or null
//   GEO.need([ids])         loads data files with script tags (works from file://, http and offline). Never fails:
//                           resolves to { id: obj | null }, null = that file is missing or broken
//   GEO.base                address of this module's folder, ending in "/"
//   GEO.asset('pics/x.webp')  full address of something under data/ ('data/pics/x.webp' works too)
//   GEO.store               saved progress (localStorage 'hs-geography', one JSON): get('a.b', fallback), set('a.b', value),
//                           update('a.b', fn, fallback), reset(), flush()
//   GEO.on(ev, fn) -> off   GEO.emit(ev, x)    events: 'info' 'timemap' 'data' 'store' ...
//   GEO.CATS / GEO.ERAS     the fixed lists of categories and eras, and which data files feed each category
// Also runs in Node for tests: need() then reads the files with require.
(() => {
  const root = typeof window !== 'undefined' ? window : globalThis;
  const nodeRequire = typeof require === 'function' ? require : null; // (this name, or the web-demo builder takes the file for a Node one and skips it)
  if (root.GEO && root.GEO.put) { if (typeof module !== 'undefined' && module.exports) module.exports = root.GEO; return; }
  const inPage = typeof document !== 'undefined';

  // ---------- where we are ----------
  let base = './', query = '';
  if (inPage) {
    const src = (document.currentScript && document.currentScript.src) || '';
    const m = /^([^?#]*\/)[^/?#]*(\?[^#]*)?/.exec(src);
    if (m) { base = m[1]; query = m[2] || ''; } // keep "?v=..." so data files refresh together with the code
  } else if (typeof __dirname !== 'undefined') base = __dirname.replace(/\\/g, '/') + '/';

  // ---------- events ----------
  const subs = new Map();
  function on(ev, fn) { if (!subs.has(ev)) subs.set(ev, new Set()); subs.get(ev).add(fn); return () => subs.get(ev).delete(fn); }
  function emit(ev, x) { for (const fn of [...(subs.get(ev) || [])]) { try { fn(x); } catch (e) { console.error('GEO event', ev, e); } } }

  // ---------- data files ----------
  const data = new Map(), loading = new Map(), missing = new Set();
  const okId = (id) => typeof id === 'string' && /^[\w-]+(\/[\w-]+)*$/.test(id); // plain names only, never "..", never an address
  function put(id, obj) { data.set(id, obj); missing.delete(id); emit('data', { id, obj }); return obj; }
  const get = (id) => (data.has(id) ? data.get(id) : null);
  function loadOne(id) {
    if (data.has(id)) return Promise.resolve(data.get(id));
    if (!okId(id)) return Promise.resolve(null);
    if (loading.has(id)) return loading.get(id);
    const p = new Promise((done) => {
      const end = () => { loading.delete(id); if (!data.has(id)) missing.add(id); done(get(id)); };
      if (!inPage) { try { nodeRequire(base + 'data/' + id + '.js'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') console.error('GEO data', id, e.message); } return end(); }
      const s = document.createElement('script');
      s.async = true; s.src = base + 'data/' + id + '.js' + query;
      s.onload = () => { s.remove(); end(); };
      s.onerror = () => { s.remove(); end(); }; // missing file: null, and the next need() tries again
      document.head.append(s);
    });
    loading.set(id, p);
    return p;
  }
  async function need(ids) {
    const list = [...new Set([].concat(ids || []))];
    const got = await Promise.all(list.map(loadOne));
    return Object.fromEntries(list.map((id, i) => [id, got[i]]));
  }
  const asset = (p) => base + 'data/' + String(p || '').replace(/^\/+/, '').replace(/^data\//, '') + query;

  // ---------- saved progress ----------
  // A save that cannot be read is put aside under '...-unreadable' before anything is written over it. Two windows may be open:
  // every save first looks at what the other one wrote and joins the two (merge). When the device has no room, the page plays on
  // and says so: event 'trouble' with 'unreadable' | 'full' | 'blocked' | 'over'.
  const KEY = 'hs-geography', ASIDE = KEY + '-unreadable', VERSION = 1;
  let mem = null, dirty = false, failed = false, timer = 0, seen = null, stuck = null, mine = null, unread = false; // seen = the text last read or written
  const ls = () => { try { return root.localStorage || null; } catch { return null; } };
  const parse = (t) => { try { const s = JSON.parse(t); if (s && typeof s === 'object' && s.v >= 1) return s; } catch {} return null; };
  function putAside(t) { // copy first; no room for two copies: move it. stuck = it could not be kept, so nothing may be written over it
    const l = ls(), first = l.getItem(ASIDE), to = first === null || first === t ? ASIDE : ASIDE + '-2'; unread = true; stuck = null;
    try { l.setItem(to, t); } catch { l.removeItem(KEY); try { l.setItem(to, t); } catch { stuck = t; l.setItem(KEY, t); } }
  }
  function readAll() {
    try { const t = seen = ls().getItem(KEY), s = t && parse(t); if (s) return s; if (t) putAside(t); } catch {}
    return { v: VERSION };
  }
  const all = () => mem || (mem = readAll());
  function flush() {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (!dirty) return !failed;
    const was = failed;
    try {
      all(); const l = ls(); if (stuck !== null) { putAside(stuck); if (stuck !== null) throw new Error('full'); }
      const now = l.getItem(KEY), base = seen;
      if (now !== null && now !== seen) { const theirs = parse(now); if (theirs) mem = merge([], parse(base) || {}, mem, theirs); else if (now) putAside(now); }
      const text = JSON.stringify(mem); l.setItem(KEY, text); mine = { base, text, at: Date.now() }; seen = text; failed = dirty = false;
    } catch { failed = true; }
    if (failed !== was) emit('trouble', failed ? (ls() ? 'full' : 'blocked') : 'over');
    return !failed;
  }
  function touch(path) { dirty = true; if (!timer) timer = setTimeout(flush, 150); if (timer && timer.unref) timer.unref(); emit('store', { path }); }

  // ---------- two windows: base = what both started from, m = ours, t = the other one's ----------
  const obj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
  const eq = (a, b) => { if (a === b) return true; if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false; const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && eq(a[x], b[x])); };
  // things that only make sense whole: the further one wins
  const WHOLE = { cards: (c) => [c.last, c.n], 'daily.days': (d) => [d.done ? 1 : 0, (d.res || []).length], 'daily.streak': (x) => [x.last, x.now], 'study.day': (x) => [x.key, x.n] };
  function merge(p, base, m, t, again) { // again = only checking that the other window has our last save: never count a thing twice
    if (eq(m, base) || (again && eq(m, t))) return t; if (eq(t, base)) return m; // only one side changed it
    if (!p.length && (m.erased || 0) !== (t.erased || 0)) return (m.erased || 0) > (t.erased || 0) ? m : t; // one of them was told to erase everything
    const path = p.join('.'), whole = WHOLE[path] || (p.length > 1 && WHOLE[p.slice(0, -1).join('.')]);
    if (whole && !(path === 'cards' || path === 'daily.days')) {
      if (!m || !t) return m || t; const x = whole(m), y = whole(t);
      if (path === 'study.day' && m.key === t.key && !again) return Object.assign({}, t, { n: t.n + m.n - (base && base.key === m.key ? base.n : 0) });
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i] ? m : t; return again ? t : m;
    }
    if ((obj(m) || m === undefined) && (obj(t) || t === undefined)) {
      const out = {}; for (const k of new Set([...Object.keys(t || {}), ...Object.keys(m || {})])) { if (bad(k)) continue; const v = merge([...p, k], obj(base) ? base[k] : undefined, (m || {})[k], (t || {})[k], again); if (v !== undefined) out[k] = v; } return out;
    }
    if (Array.isArray(m) && Array.isArray(t)) { // lists of names: what either added stays, what either took out goes
      const was = Array.isArray(base) ? base : [], add = m.filter((x) => !was.includes(x) && !t.includes(x)), left = t.filter((x) => m.includes(x) || !was.includes(x));
      return path === 'game.recent' ? [...add, ...left].slice(0, 80) : [...left, ...add];
    }
    if (typeof m === 'number' && typeof t === 'number') { if (p[0] === 'game' && p[1] === 'best') return Math.max(m, t); if (path === 'game.plays') return again ? Math.max(m, t) : t + m - (base || 0); }
    return again ? t : m;
  }
  const keys = (path) => String(path).split('.');
  const bad = (k) => k === '__proto__' || k === 'constructor' || k === 'prototype';
  const store = {
    get(path, fallback) {
      let o = all();
      if (path) for (const k of keys(path)) { if (o === null || typeof o !== 'object' || !Object.hasOwn(o, k)) return fallback; o = o[k]; }
      return o === undefined ? fallback : o;
    },
    set(path, value) {
      const ks = keys(path); if (ks.some(bad)) return value;
      let o = all(); const last = ks.pop();
      for (const k of ks) { if (!Object.hasOwn(o, k) || o[k] === null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
      if (value === undefined) delete o[last]; else o[last] = value;
      touch(path); return value;
    },
    update(path, fn, fallback) { return store.set(path, fn(store.get(path, fallback))); },
    reset(keep) { const old = all(); try { const l = ls(); seen = l.getItem(KEY); for (const k of [ASIDE, ASIDE + '-2']) l.removeItem(k); stuck = null; } catch {} mem = { v: VERSION, erased: Math.max(Date.now(), (old.erased || 0) + 1) }; for (const k of keep || []) if (Object.hasOwn(old, k)) mem[k] = old[k]; touch(''); return flush(); },
    flush, get ok() { return !failed; }, get unreadable() { all(); return unread; }, told() { unread = false; },
  };
  if (inPage) {
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    // Another HYPERSPACE window saved: take its version. If we are about to save, that save joins the two. If both wrote at the very
    // same moment, the other one may not have seen ours: then ours is joined in once more.
    window.addEventListener('storage', (e) => {
      if ((e.key !== KEY && e.key !== null) || dirty) return;
      try {
        const t = ls().getItem(KEY); if (t === seen) return; const theirs = t && parse(t), m = theirs && mine && Date.now() - mine.at < 4000 ? merge([], parse(mine.base) || {}, parse(mine.text), theirs, true) : null;
        if (m && !eq(m, theirs)) { mem = m; seen = t; dirty = true; flush(); } else mem = null;
      } catch { mem = null; }
      emit('store', { path: '', outside: true });
    });
  }

  // ---------- the fixed lists ----------
  const CATS = [
    { id: 'countries', label: 'Countries', files: ['places/countries'] },
    { id: 'capitals', label: 'Capitals', files: ['places/capitals'] },
    { id: 'states', label: 'US states', files: ['places/states'] },
    { id: 'flags', label: 'Flags', files: ['places/flags'] },
    { id: 'cities', label: 'Cities', files: ['places/cities'] },
    { id: 'landmarks', label: 'Landmarks', files: ['places/landmarks'] },
    { id: 'nature', label: 'Nature', files: ['places/nature'] },
    { id: 'history', label: 'History', files: ['places/history-ancient', 'places/history-later'] },
    { id: 'sacred', label: 'Sacred sites', files: ['places/sacred'] },
    { id: 'lost', label: 'Lost cities', files: ['places/lost'] },
    { id: 'music', label: 'Music birthplaces', files: ['places/music'] },
  ];
  // file names under data/eras/, in rough time order; the titles and years come from the files themselves
  const ERAS = ['egypt-meso', 'bible', 'greece', 'rome', 'asia', 'silkroad', 'medieval', 'americas', 'exploration', 'worldwars', 'coldwar'];
  const REGIONS = ['Africa', 'Asia', 'Europe', 'Middle East', 'North America', 'South America', 'Oceania', 'Antarctica', 'World'];

  const GEO = { put, get, need, has: (id) => data.has(id), missing: (id) => missing.has(id), base, asset, store, on, emit, CATS, ERAS, REGIONS };
  root.GEO = GEO;
  if (typeof module !== 'undefined' && module.exports) module.exports = GEO;
})();
