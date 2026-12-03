// MUSIC-LIB (base module, renderer side): the music library with no screen of its own. One store that the MUSIC
// PLAYER (modules/player/player.js), the DJ decks (modules/dj/dj.js), the CLAUDE tab's music tools and anything else read
// from, so the library is loaded once and every part sees the same tracks.
//   window.MusicLib  (null in LITE / on the phone; missing altogether when the music-lib module isn't installed)
//   data      S (the store, see "who owns what" in MODULE.md), ensure(), load(refresh), byId(id), state(), lib(), tracks()
//   helpers   names(t), keyLabel(t), camelot(key), keyDist(a, b), keyHue(cam), art(t, cls), artUrl(t), trackUrl(t),
//             media(kind, id), fmtLen(s), plays(t), released(t), hashHue(s)
//   queries   baseList(view, nowTrack), matches(t, tokens), smartLists(), saveSmart(), smartRun(list, nowTrack),
//             smartUsesNow(node), doubles(t), doublesPlaylists(), newList(), features(refresh), wave(t, cols)
//   actions   discover(), scanMine(), addFolders(), addFiles(), dropPaths(paths), played(id)   ({ reload: false } skips the reload)
//   decks     engine (= window.CrateEngine, the A-D deck engine in engine.js)
//   player    transport: null until the MUSIC PLAYER registers { toggle, next, prev, playIds, queueIds, playing, now }
//   prefs     setPrefs({ keyFmt: 'camelot' | 'musical', clean }) saves the display prefs and fires 'prefs'
//   events    on(ev, fn) / off(ev, fn) / emit(ev, data): lib-changed, lib-scan, features, prefs, now-playing, mode, load-on-deck
//             (lib-changed / mode / now-playing also fire the old window events hs-crate-lib / hs-crate-mode / hs-crate-play)
// The library itself is read in the background process (src/main.js: libLoad, crateState, libFeatures, libWave, lib*).
window.MusicLib = (() => {
  if (!window.hs || hs.liteBoot || hs.remote) return null;
  const S = { lib: null, byId: new Map(), state: {}, feats: {}, found: null, scan: null, keyFmt: 'camelot', clean: true, loadedOnce: false };
  try { const p = JSON.parse(localStorage.getItem('crate') || '{}'); S.keyFmt = p.keyFmt || 'camelot'; S.clean = p.clean !== false; } catch {}

  // ---------------- events ----------------
  const subs = {};
  const LEGACY = { 'lib-changed': 'hs-crate-lib', mode: 'hs-crate-mode', 'now-playing': 'hs-crate-play' };
  const on = (ev, fn) => { (subs[ev] = subs[ev] || new Set()).add(fn); return () => off(ev, fn); };
  const off = (ev, fn) => subs[ev]?.delete(fn);
  function emit(ev, data) {
    for (const fn of [...(subs[ev] || [])]) { try { fn(data); } catch (e) { console.error(`MusicLib ${ev}:`, e); } }
    if (LEGACY[ev]) window.dispatchEvent(new Event(LEGACY[ev]));
  }

  // ---------------- keys: musical <-> Camelot ----------------
  const CAM = {
    'Abm': '1A', 'G#m': '1A', 'Ebm': '2A', 'D#m': '2A', 'Bbm': '3A', 'A#m': '3A', 'Fm': '4A', 'Cm': '5A', 'Gm': '6A', 'Dm': '7A', 'Am': '8A',
    'Em': '9A', 'Bm': '10A', 'F#m': '11A', 'Gbm': '11A', 'Dbm': '12A', 'C#m': '12A',
    'B': '1B', 'F#': '2B', 'Gb': '2B', 'Db': '3B', 'C#': '3B', 'Ab': '4B', 'G#': '4B', 'Eb': '5B', 'D#': '5B', 'Bb': '6B', 'A#': '6B',
    'F': '7B', 'C': '8B', 'G': '9B', 'D': '10B', 'A': '11B', 'E': '12B',
  };
  const camelot = (k) => (k ? CAM[k.trim()] || (/^\d{1,2}[AB]$/i.test(k) ? k.toUpperCase() : null) : null);
  const keyHue = (cam) => (cam ? ((parseInt(cam, 10) - 1) * 30 + 120) % 360 : 140);
  const keyLabel = (t) => { const c = camelot(t.key); return S.keyFmt === 'camelot' ? c || t.key || '' : t.key || ''; };
  // steps round the Camelot wheel between two keys (0 = same), and whether the letter differs
  function keyDist(a, b) {
    if (!a || !b) return null;
    const na = parseInt(a, 10), nb = parseInt(b, 10);
    const d = Math.min(Math.abs(na - nb), 12 - Math.abs(na - nb));
    return { d, rel: a.slice(-1) !== b.slice(-1) };
  }

  // ---------------- display helpers ----------------
  const JUNK = /\s*(?:klickaud|\(?\s*free\s*(?:dl|download)\s*\)?|\[\s*free\s*(?:dl|download)\s*\]|\(?\s*preview\s*\)?)\s*$/i;
  function cleanName(s) {
    if (!s) return s;
    let t = s.replace(/_/g, ' ').replace(/\s{2,}/g, ' ').trim();
    for (let i = 0; i < 3; i++) t = t.replace(JUNK, '').trim();
    return t || s;
  }
  function names(t) {
    let title = t.title || '', artist = t.artist || '';
    if (!S.clean) return { title, artist };
    title = cleanName(title);
    if (!artist) { const m = title.match(/^(.+?)\s+-\s+(.+)$/); if (m) { artist = m[1]; title = m[2]; } }
    if (!artist && t.sc?.user) artist = t.sc.user;
    return { title, artist: cleanName(artist) };
  }
  const fmtLen = (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const released = (t) => t.sc?.released || null;
  const hashHue = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h) % 360; };
  // hs.media: hsmedia:// on the laptop, the phone-link server's /media/... on a phone
  const media = (kind, id) => (hs.media ? hs.media(kind, id) : `hsmedia://${kind}/${encodeURIComponent(id)}`);
  // artV: a custom cover's version, so a changed cover isn't served from the image cache
  const artUrl = (t) => { const u = media('art', t.id); return t.artV ? `${u}${u.includes('?') ? '&' : '?'}v=${t.artV}` : u; };
  const art = (t, cls = 'cr-art') => (t.art ? `<i class="${cls}" style="background-image:url('${artUrl(t)}')"></i>`
    : `<i class="${cls} gen" style="--h:${keyHue(camelot(t.key)) || hashHue(t.id)}"></i>`);
  const plays = (t) => (t.plays || 0) + (S.state.plays?.[t.id] || 0);
  const trackUrl = (t) => media('track', t.id);

  // ---------------- loading ----------------
  let inflight = null;
  // reads the library (rekordbox via HyperCore + the plain folders) and the play counts; one read at a time
  function load(refresh = false) {
    if (inflight && !refresh) return inflight;
    const p = (async () => {
      const [lib, st] = await Promise.all([hs.call('libLoad', refresh), hs.call('crateState')]);
      S.lib = lib; S.state = st || {};
      S.byId = new Map(lib.tracks.map((t) => [t.id, t]));
      S.loadedOnce = true;
      if (window.HS?.data) HS.data.crate = { ...(HS.data.crate || {}), count: lib.tracks.length };
      features().catch(() => {});
      return lib;
    })();
    inflight = p;
    p.finally(() => { if (inflight === p) inflight = null; }).catch(() => {});
    return p;
  }
  // the library, loading it the first time (waits for a read that's already running)
  async function ensure() {
    if (S.lib && !inflight) return S.lib;
    try { return await load(false); } catch (e) { if (S.lib) return S.lib; throw e; }
  }
  // energy / drop / register numbers HyperCore worked out per track ({ id: { e, d1, lo, mi, hi, ... } })
  async function features() {
    const f = await hs.call('libFeatures');
    S.feats = f || S.feats || {};
    emit('features', S.feats);
    return S.feats;
  }
  // a fresh read after something changed outside (new songs in Music, HyperCore came online): only once anyone used it
  async function reload(why) {
    if (!S.loadedOnce) return;
    try { await load(false); emit('lib-changed', { auto: true, why }); } catch {}
  }
  hs.on('crate-changed', () => reload('changed'));
  // SET PREP changed (the phone, or this laptop): patch that one track in place, no reload
  hs.on('crate-prep', (p) => {
    const t = p && S.lib?.tracks?.find((x) => x.id === p.id);
    if (!t) return;
    Object.assign(t, { stars: p.stars || 0, tags: Array.isArray(p.tags) ? p.tags : [], note: p.note || '' });
    emit('lib-changed', { auto: true, why: 'prep' });
  });
  hs.on('core', (s) => { if (s.state === 'online' && S.lib && S.lib.source !== 'rekordbox') reload('core'); });
  hs.on('lib-scan', (p) => { S.scan = p; emit('lib-scan', p); });

  // ---------------- actions ----------------
  const after = async (r, o) => { if (o?.reload !== false) { await load(true).catch(() => {}); emit('lib-changed', { auto: false }); } return r; };
  async function discover() { try { S.found = await hs.call('libDiscover'); } catch { S.found = []; } return S.found; }
  const scanMine = async (o) => after(await hs.call('libScanMine'), o);
  const addFolders = async (o) => after(await hs.call('libAddFolders'), o);
  const addFiles = async (o) => { const r = await hs.call('libAddFiles'); return r?.added ? after(r, o) : r; };
  const dropPaths = async (paths, o) => { const r = await hs.call('libDropPaths', paths); return r?.added ? after(r, o) : r; };
  // count a play (and put it on top of "played in HYPERSPACE")
  async function played(id) {
    await hs.call('libPlayed', id);
    S.state.plays = { ...(S.state.plays || {}), [id]: ((S.state.plays || {})[id] || 0) + 1 };
    S.state.recent = [id, ...(S.state.recent || []).filter((x) => x !== id)];
  }

  // ---------------- SMART PLAYLISTS (the rules and how they run; the editor is the player's) ----------------
  // saved in localStorage 'hs-crate-smart' as [{ id, name, root:{op,items}, sort:{k,dir}, limit }]; a rule is { f, o, v }
  const grp = (op, items) => ({ op, items });
  const rl = (f, o, v) => ({ f, o, v });
  const SMART_DEFAULTS = () => [
    { id: 'sm-warm', name: 'WARM-UP 100-118 BPM', root: grp('and', [rl('bpm', 'between', [100, 118])]), sort: { k: 'bpm', dir: 1 }, limit: 0 },
    { id: 'sm-peak', name: 'PEAK 124-132 BPM', root: grp('and', [rl('bpm', 'between', [124, 132])]), sort: { k: 'bpm', dir: 1 }, limit: 0 },
    { id: 'sm-key', name: 'KEY MATCH TO NOW PLAYING', root: grp('and', [rl('key', 'now', null)]), sort: { k: 'bpm', dir: 1 }, limit: 0 },
    { id: 'sm-new', name: 'RECENTLY ADDED', root: grp('and', [rl('added', 'within', 30)]), sort: { k: 'added', dir: -1 }, limit: 50 },
    { id: 'sm-never', name: 'NEVER PLAYED', root: grp('and', [rl('plays', 'never', null)]), sort: { k: 'added', dir: -1 }, limit: 0 },
  ];
  let smart = null;
  try { smart = JSON.parse(localStorage.getItem('hs-crate-smart')); } catch {}
  if (!Array.isArray(smart)) smart = SMART_DEFAULTS();
  const saveSmart = () => { try { localStorage.setItem('hs-crate-smart', JSON.stringify(smart)); } catch {} };
  saveSmart();
  const smartUsesNow = (n) => (n.items ? n.items.some(smartUsesNow) : n.f === 'key' && n.o === 'now');
  const yearOf = (t) => { const y = parseInt(String(t.sc?.released || '').slice(0, 4), 10); return y > 1900 ? y : null; };
  const num = (x) => (x === '' || x == null || isNaN(+x) ? null : +x);
  function smartRule(r, t, ctx) {
    const v = r.v;
    const lo = num(Array.isArray(v) ? v[0] : v), hi = num(Array.isArray(v) ? v[1] : null);
    switch (r.f) {
      case 'bpm': { const b = t.bpm; if (!b) return false;
        if (r.o === 'between') return (lo == null || b >= lo) && (hi == null || b <= hi);
        if (lo == null) return true;
        return r.o === 'gte' ? b >= lo : r.o === 'lte' ? b <= lo : Math.abs(b - lo) <= 3; }
      case 'key': { const mine = camelot(t.key), want = r.o === 'now' ? ctx.cam : camelot(String(v || ''));
        if (!mine || !want) return false;
        const k = keyDist(mine, want);
        return r.o === 'same' ? k.d === 0 && !k.rel : r.o === 'pm1' ? k.d <= 1 && !k.rel : (k.d === 0) || (k.d === 1 && !k.rel); }
      case 'energy': { const e = S.feats[t.id]?.e; if (e == null) return false;
        return r.o === 'between' ? (lo == null || e >= lo) && (hi == null || e <= hi) : lo == null ? true : r.o === 'gte' ? e >= lo : e <= lo; }
      case 'genre': case 'artist': case 'title': {
        const q = String(v || '').toLowerCase().trim(); if (!q) return true; const n = names(t);
        const hay = (r.f === 'genre' ? `${t.genre || ''} ${t.sc?.genre || ''} ${(t.sc?.tags || []).join(' ')}` : r.f === 'artist' ? `${n.artist} ${t.artist || ''}` : `${n.title} ${t.title || ''}`).toLowerCase();
        return hay.includes(q) === (r.o === 'has'); }
      case 'year': { const y = yearOf(t); if (y == null) return false;
        return r.o === 'between' ? (lo == null || y >= lo) && (hi == null || y <= hi) : lo == null ? true : r.o === 'gte' ? y >= lo : y <= lo; }
      case 'added': { const d = Date.parse(t.added); if (isNaN(d) || lo == null) return false; const age = (Date.now() - d) / 864e5; return r.o === 'within' ? age <= lo : age > lo; }
      case 'rating': { const g = t.rating || 0; return lo == null ? true : r.o === 'gte' ? g >= lo : r.o === 'lte' ? g <= lo : g === lo; }
      case 'plays': { const p = plays(t); return r.o === 'never' ? p === 0 : r.o === 'ever' ? p > 0 : lo == null ? true : r.o === 'gte' ? p >= lo : p <= lo; }
    }
    return true;
  }
  function smartNode(n, t, ctx) {
    if (!n.items) return smartRule(n, t, ctx);
    if (!n.items.length) return true;
    return n.op === 'or' ? n.items.some((x) => smartNode(x, t, ctx)) : n.items.every((x) => smartNode(x, t, ctx));
  }
  // nowT: the track "NOW PLAYING" rules follow (the player passes what's playing, or the selected row)
  function smartRun(sp, nowT = null) {
    const ctx = { cam: nowT ? camelot(nowT.key) : null };
    const useNow = smartUsesNow(sp.root);
    let list = (S.lib?.tracks || []).filter((t) => t.exists && !(useNow && nowT && t.id === nowT.id) && smartNode(sp.root, t, ctx));
    const k = sp.sort?.k || 'added', dir = sp.sort?.dir || 1;
    if (k === 'random') list = list.map((t) => [Math.random(), t]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    else {
      const val = (t) => (k === 'title' ? names(t).title.toLowerCase() : k === 'artist' ? names(t).artist.toLowerCase() : k === 'key' ? (camelot(t.key) || 'zz').padStart(3, '0')
        : k === 'plays' ? plays(t) : k === 'energy' ? S.feats[t.id]?.e ?? -1 : k === 'added' ? String(t.added || '') : t[k] ?? 0);
      list = list.sort((x, y) => { const a = val(x), b = val(y); return (a < b ? -1 : a > b ? 1 : 0) * dir; });
    }
    return sp.limit > 0 ? list.slice(0, sp.limit) : list;
  }
  const smartBy = (id) => smart.find((s) => s.id === id);

  // ---------------- lists and search ----------------
  function newList() {
    const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    return (S.lib?.tracks || []).filter((t) => t.exists && String(t.added || '') >= cutoff).sort((a, b) => String(b.added).localeCompare(String(a.added)));
  }
  // what a sidebar entry shows: { title, kicker, list, ordered }. v = { kind, id }
  function baseList(v, nowT = null) {
    const T = S.lib?.tracks || [], by = (ids) => ids.map((id) => S.byId.get(id)).filter(Boolean);
    const L = S.lib || { playlists: [], history: [] };
    switch (v.kind) {
      case 'new': return { title: 'NEW MUSIC', kicker: 'ADDED IN THE LAST 30 DAYS · PRESS ▶ TO PLAY THEM ALL', list: newList(), ordered: true };
      case 'pl': { const p = (L.playlists || []).find((x) => x.id === v.id); return { title: p?.name || 'PLAYLIST', kicker: 'REKORDBOX PLAYLIST', list: by(p?.tracks || []), ordered: true }; }
      case 'smart': { const s = smartBy(v.id); return s ? { title: s.name, kicker: smartUsesNow(s.root) ? "SMART PLAYLIST · FOLLOWS WHAT'S PLAYING" : 'SMART PLAYLIST · FILLS ITSELF FROM YOUR RULES · RIGHT-CLICK IT TO EDIT', list: smartRun(s, nowT), ordered: true } : { title: 'ALL TRACKS', kicker: 'LIBRARY', list: [...T] }; }
      case 'hist': { const p = (L.history || []).find((x) => x.id === v.id); return { title: p?.name || 'HISTORY', kicker: 'REKORDBOX HISTORY', list: by(p?.tracks || []), ordered: true }; }
      case 'added': return { title: 'RECENTLY ADDED', kicker: 'LIBRARY', list: [...T].sort((a, b) => String(b.added).localeCompare(String(a.added))).slice(0, 250) };
      case 'newest': return { title: 'NEWEST RELEASES', kicker: 'BY SOUNDCLOUD RELEASE DATE', list: T.filter(released).sort((a, b) => String(released(b)).localeCompare(String(released(a)))).slice(0, 250) };
      case 'top': return { title: 'MOST PLAYED', kicker: 'LIBRARY', list: T.filter((t) => plays(t) > 0).sort((a, b) => plays(b) - plays(a)).slice(0, 250) };
      case 'recent': return { title: 'PLAYED IN HYPERSPACE', kicker: 'LIBRARY', list: by(S.state.recent || []) };
      case 'liked': return { title: 'LIKED', kicker: 'LIBRARY', list: by(S.state.loved || []) };
      case 'missing': return { title: 'MISSING FILES', kicker: 'MOVED OR DELETED SINCE REKORDBOX SAW THEM', list: T.filter((t) => !t.exists) };
      case 'folder': return { title: v.id.split(/[\\/]/).pop(), kicker: v.id, list: T.filter((t) => t.folder && t.path.toLowerCase().startsWith(v.id.toLowerCase())) };
      default: return { title: 'ALL TRACKS', kicker: 'LIBRARY', list: [...T].sort((a, b) => String(b.added).localeCompare(String(a.added))) };
    }
  }
  // q = lowercase search words; bpm:128 / bpm:120-130 / key:8a / genre:x / rating:4 (or ★4) / tag:warmup narrow it
  // (SET PREP from the phone: HYPERSPACE's own stars, tags and note count too)
  function matches(t, q) {
    for (const tok of q) {
      let m;
      if ((m = tok.match(/^bpm:(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/))) {
        const lo = +m[1], hi = m[2] ? +m[2] : null;
        if (hi != null ? !(t.bpm >= lo && t.bpm <= hi) : Math.abs(t.bpm - lo) > 1.5) return false;
      } else if ((m = tok.match(/^key:(.+)$/))) {
        const want = camelot(m[1].replace(/^./, (c) => c.toUpperCase())) || m[1].toUpperCase();
        if ((camelot(t.key) || '').toUpperCase() !== want.toUpperCase()) return false;
      } else if ((m = tok.match(/^genre:(.+)$/))) {
        if (!`${t.genre || ''} ${t.sc?.genre || ''}`.toLowerCase().includes(m[1])) return false;
      } else if ((m = tok.match(/^(?:★|rating:)(\d)$/))) {
        if (Math.max(t.rating || 0, t.stars || 0) < +m[1]) return false;
      } else if ((m = tok.match(/^tag:(.+)$/))) {
        if (!(t.tags || []).some((x) => x.includes(m[1]))) return false;
      } else {
        const n = names(t);
        const hay = `${n.title} ${n.artist} ${t.title} ${t.album || ''} ${t.genre || ''} ${t.label || ''} ${t.comment || ''} ${t.remixer || ''} ${t.sc?.genre || ''} ${(t.sc?.tags || []).join(' ')} ${t.sc?.label || ''} ${(t.tags || []).join(' ')} ${t.note || ''}`.toLowerCase();
        if (!hay.includes(tok)) return false;
      }
    }
    return true;
  }

  // ---------------- DOUBLES: what layers well on top of a track ----------------
  const doublesPlaylists = () => (S.lib?.playlists || []).filter((p) => /doubl/i.test(p.name));
  function doubles(t) {
    if (!S.lib) return [];
    const fa = S.feats[t.id], ca = camelot(t.key);
    if (!t.bpm) return [];
    const myPairs = new Map(), inDoubles = new Set();
    for (const p of doublesPlaylists()) p.tracks.forEach((id, i) => { inDoubles.add(id); if (id === t.id) [p.tracks[i - 1], p.tracks[i + 1]].forEach((x) => x && myPairs.set(x, p.name)); });
    const hist = new Set();
    for (const h of S.lib.history || []) h.tracks.forEach((id, i) => { if (id === t.id) [h.tracks[i - 1], h.tracks[i + 1]].forEach((x) => x && hist.add(x)); });
    const tagsA = new Set([...(t.sc?.tags || []), t.sc?.genre, t.genre].filter(Boolean).map((x) => x.toLowerCase()));
    const out = [];
    for (const o of S.lib.tracks) {
      if (o.id === t.id || !o.exists || !o.bpm) continue;
      let r = o.bpm / t.bpm;
      if (r > 1.6) r /= 2; else if (r < 0.625) r *= 2;
      const tempoDiff = Math.abs(r - 1) * 100;
      if (tempoDiff > 4) continue;
      const why = [];
      let s = 0;
      // tempo: doubles want the same BPM; a nudge is fine
      s += tempoDiff < 0.3 ? 25 : tempoDiff < 1.5 ? 17 : 8;
      why.push(tempoDiff < 0.3 ? `${Math.round(o.bpm)} = ${Math.round(t.bpm)} BPM` : `${tempoDiff.toFixed(1)}% tempo`);
      // key: same or relative is best; lots of riddim is near-atonal, so a clash costs points rather than ruling it out
      const k = keyDist(ca, camelot(o.key));
      if (k) {
        if (k.d === 0 && !k.rel) { s += 25; why.push('same key'); }
        else if (k.d === 0) { s += 19; why.push('relative key'); }
        else if (k.d === 1 && !k.rel) { s += 15; why.push('next key'); }
        else if (k.d === 2) s += 6;
        else s -= 4;
      } else s += 8;
      // phrasing: drops on the 8-bar grid line up when you start them together on a phrase
      const fb = S.feats[o.id];
      if (fa?.d1 > 0 && fb?.d1 > 0) {
        if (fa.d1 % 8 === 0 && fb.d1 % 8 === 0) { s += 12; why.push(fa.d1 === fb.d1 ? `both drop at bar ${fa.d1}` : 'drops on the phrase'); }
        else s += 4;
        // energy: a 90% banger over a 40% intro tune sounds lopsided
        const de = Math.abs(fa.e - fb.e);
        s += de < 8 ? 10 : de < 18 ? 6 : 0;
        // register: different colour mixes stack cleaner than two identical ones
        const diff = Math.abs(fa.lo - fb.lo) + Math.abs(fa.mi - fb.mi) + Math.abs(fa.hi - fb.hi);
        if (diff >= 14) { s += 10; why.push('contrasting textures'); } else if (diff >= 7) s += 5;
      }
      // community + your own taste
      const tagsB = [...(o.sc?.tags || []), o.sc?.genre, o.genre].filter(Boolean).map((x) => x.toLowerCase());
      const shared = tagsB.filter((x) => tagsA.has(x) && !/^(dubstep|edm|electronic|bass)$/.test(x));
      if (shared.length) { s += Math.min(8, shared.length * 4); why.push(`both ${shared[0]}`); }
      if (myPairs.has(o.id)) { s += 30; why.push(`paired in ${myPairs.get(o.id)}`); }
      else if (inDoubles.has(o.id)) { s += 6; why.push('in your doubles lists'); }
      if (hist.has(o.id)) { s += 12; why.push('played together before'); }
      out.push({ o, s, why, tempoDiff });
    }
    return out.sort((a, b) => b.s - a.s).slice(0, 25);
  }

  // ---------------- waveforms ----------------
  function unpack(w) {
    if (!w?.ok) return null;
    const raw = atob(w.data), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    w.bytes = bytes;
    return w;
  }
  // tracks rekordbox never analysed: decode the audio once and take peaks
  async function decodeWave(t) {
    if (t.size > 80e6) return null;
    const E = ML.engine || window.CrateEngine;
    if (!E) return null;
    // the engine decodes the file once and also works out the beat grid; the deck's grid step then finds it ready
    const r = await E.listen(trackUrl(t), `${t.id}|${t.size || 0}`, t.bpm || 0);
    return { ok: true, kind: 'decoded', cols: 1600, bytes: r.peaks.slice(), beats: [] };
  }
  // rekordbox's colour waveform (+ beat grid), or a decoded one for files it never saw
  async function wave(t, cols = 1600) {
    if (t.wave) { const w = unpack(await hs.call('libWave', t.id, cols)); if (w) return w; }
    return decodeWave(t);
  }

  // display prefs the library owns (how keys and titles show): saved into localStorage 'crate' next to the player's own
  function setPrefs(p = {}) {
    if (p.keyFmt === 'camelot' || p.keyFmt === 'musical') S.keyFmt = p.keyFmt;
    if (typeof p.clean === 'boolean') S.clean = p.clean;
    try { const o = JSON.parse(localStorage.getItem('crate') || '{}'); localStorage.setItem('crate', JSON.stringify({ ...o, keyFmt: S.keyFmt, clean: S.clean })); } catch {}
    emit('prefs', { keyFmt: S.keyFmt, clean: S.clean });
  }

  const ML = {
    S, on, off, emit, setPrefs,
    ensure, load, features, byId: (id) => S.byId.get(id), state: () => S.state, lib: () => S.lib, tracks: () => S.lib?.tracks || [],
    names, keyLabel, camelot, keyDist, keyHue, art, artUrl, trackUrl, media, fmtLen, plays, released, hashHue,
    baseList, matches, newList, smartLists: () => smart, saveSmart, smartRun, smartUsesNow, smartBy, doubles, doublesPlaylists, wave,
    discover, scanMine, addFolders, addFiles, dropPaths, played,
    engine: window.CrateEngine || null,
    transport: null, // the MUSIC PLAYER fills this in (modules/player/player.js); stays null without it
    setTransport(t) { ML.transport = t || null; },
  };
  return ML;
})();
