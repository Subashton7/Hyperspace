// RED PILL START: the first minute for a brand-new HYPERSPACE user, and a replay from Settings > ABOUT.
// A film-title sequence: the real SUBASHTON medallion and sacred geometry over matrix rain; a scan that reads this machine
// (only real readings: processor, graphics, memory, drives, screens, power, connected gear); at most 3 taps about what you do;
// then a deck of only the tabs you'd use, and a landing on the tab most likely to impress.
//
// Loaded on demand by the small gate in welcome.js (window.hsRedPill.open / settingsUi), never at startup.
//  - Time: everything is a function of one clock (`S.t`), so a fixed-step test run draws exactly the same frames every time.
//  - Hidden tabs are only hidden: the same keys the old quiz used (localStorage 'hs-nav-hidden', applied at boot by welcome.js).
//  - APPLY keeps a snapshot ('hs-redpill-undo') of exactly what it changes: hs-nav-hidden, hs-nav-shown, view, navOrder (+ its file copy).
//  - SKIP (Esc or the SKIP button) never changes a thing.
//  - What to recommend lives in the TABLE / SIGNALS / WOW data below, keyed by tab view or module id: a module that is not
//    installed is simply never a candidate, and one that is installed but not listed gets a small neutral score.
(() => {
  'use strict';
  if (window.hsRedPillImpl) return;
  const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
  const jget = (k, d) => { try { const v = JSON.parse(ls.get(k)); return v == null ? d : v; } catch { return d; } };
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const eo = (x) => 1 - Math.pow(1 - x, 3);
  const eio = (x) => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const TAU = Math.PI * 2;
  const GL = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉ0123456789ΦΨΩ∆◬⟁☉☽△▽⌬';
  const mul = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // ============================== WHAT TO RECOMMEND (data) ==============================
  const INTERESTS = [
    { id: 'dj', label: 'DJ & MUSIC', sub: 'Library, decks, mixing', color: '#ff6ec7', ico: '<circle cx="-5.5" cy="0" r="5"/><circle cx="5.5" cy="0" r="5"/><path d="M-5.5 0h.01M5.5 0h.01M-1 -9l3 -2"/>' },
    { id: 'visuals', label: 'VISUALS & VJ', sub: 'Light shows that follow music', color: '#9b4dff', ico: '<path d="M0 -9L8 5H-8Z"/><circle r="3"/>' },
    { id: 'gaming', label: 'GAMING', sub: 'Games, playtime, performance', color: '#00ff6e', ico: '<path d="M-4 -9h8v5h5v8h-5v5h-8v-5h-5v-8h5z"/>' },
    { id: 'work', label: 'WORK & NOTES', sub: 'Notes, lists, writing, plans', color: '#3ff2ff', ico: '<rect x="-8" y="-9" width="16" height="18"/><path d="M-4 -4h8M-4 0h8M-4 4h5"/>' },
    { id: 'privacy', label: 'PRIVACY', sub: 'Mic, camera and who is using them', color: '#2f7bff', ico: '<path d="M0 -10L8 -6V1c0 5-4 8-8 10C-4 9-8 6-8 1V-6z"/>' },
    { id: 'system', label: 'TEMPS & TUNING', sub: 'Heat, fans, power, speed', color: '#ffc400', ico: '<path d="M-9 6a9 9 0 0118 0"/><path d="M0 6L5 -4"/><circle cy="6" r="1.4"/>' },
  ];
  const DENSITY = [
    { id: 'only', label: "ONLY WHAT I'LL USE", sub: 'A short deck, the rest tucked away', min: 2.0 },
    { id: 'more', label: 'A BIT MORE', sub: 'My things plus close neighbours', min: 1.0 },
    { id: 'all', label: 'EVERYTHING', sub: 'All tabs, the ones I use first', min: -1 },
  ];
  // tab view id OR module id -> how much each interest wants it (0..5). `base` = a tab of that name with no interest in it.
  const TABLE = {
    nexus: { base: 2.2, system: 2, privacy: 1, gaming: .5 },
    crate: { dj: 4.5, visuals: 3.2, work: .3 },
    gamehub: { gaming: 4.5, system: .6 },
    notes: { work: 4, privacy: 1 },
    todo: { work: 3.4 },
    claude: { work: 2.6, system: .8, dj: .3, visuals: .3 },
    whiteboard: { work: 2.4, visuals: 1.4 },
    budget: { work: 2.2 },
    guitar: { dj: 2.4, visuals: .4 },
    markets: { work: 1.6 },
    videobench: { visuals: 3.6, dj: 1.2 },
    watch: { system: 1.6, work: .6 },
    hacking: { privacy: 3, system: 1.5 },
    chipmap: { system: 1.2 },
    camp: { work: .8 },
    subashton: { dj: 2.5, visuals: 2.5 },
    // later modules: ids as in modules/<id>/module.json; used only when that module is installed
    jackin: { dj: 2, visuals: 2, gaming: 1.4, system: 1.2 },
    forge: { work: 2, visuals: 1.6, dj: 1.4, system: 1.2 },
  };
  // what the scan found can lift a tab. `say` is shown as the reason, so it must be true whenever `when` is.
  const hasKind = (d, k) => !!(d.gear && d.gear.list.some((g) => g.kind === k));
  const SIGNALS = [
    { when: (d) => hasKind(d, 'dj'), say: 'DJ gear connected', boost: { crate: 2, jackin: 2, guitar: .5 } },
    { when: (d) => hasKind(d, 'audio'), say: 'audio interface connected', boost: { crate: 1.5, guitar: 1, jackin: 1 } },
    { when: (d) => hasKind(d, 'pad'), say: 'game controller connected', boost: { gamehub: 2 } },
    { when: (d) => !!(d.gpu && d.gpu.dedicated), say: 'dedicated graphics card', boost: { gamehub: 1.2, videobench: 1, crate: .4 } },
    { when: (d) => !!(d.screens && d.screens.list.length > 1), say: 'more than one screen', boost: { crate: 1, videobench: .8, jackin: .6 } },
    { when: (d) => !!(d.mem && d.mem.gb <= 8), say: 'tight memory (8 GB or less)', boost: { nexus: 1 } },
  ];
  const WOW = { crate: 1.25, gamehub: 1.2, videobench: 1.1, nexus: .9 }; // how impressive the first sight of a tab is
  const NEVER = new Set(['settings', 'software', 'afterburner', 'vj', 'router', 'senses', 'hardware', 'games']); // always visible / redirect-only buttons: never candidates
  const KEEP = new Set(['nexus']); // never tucked away
  const MIN_KEEP = 4;

  // ---- candidates: read from the live menu BEFORE anything is hidden ----
  const navs = () => [...document.querySelectorAll('.side > .nav')];
  function candidates() {
    const userHidden = jget('hs-nav-hidden', []);
    const mod = {};
    for (const m of (window.hs && Array.isArray(hs.modules) ? hs.modules : [])) for (const t of m.tabs || []) if (!t.hidden) mod[t.view] = m.id;
    return navs().filter((b) => {
      const v = b.dataset.view;
      if (!v || NEVER.has(v) || b.classList.contains('sealed') || b.classList.contains('moved')) return false;
      return !b.classList.contains('hidden') || userHidden.includes(v);
    }).map((b, i) => ({ view: b.dataset.view, label: (b.querySelector('span') || {}).textContent || b.dataset.view, icon: (b.querySelector('svg') || {}).outerHTML || '', mod: mod[b.dataset.view] || null, i }));
  }
  const W = (c) => Object.assign({}, TABLE[c.mod] || {}, TABLE[c.view] || {});
  function recommend(cands, data, picks) {
    const wt = { [picks.a]: 1 };
    if (picks.b && picks.b !== 'none' && picks.b !== picks.a) wt[picks.b] = .6;
    const why = [];
    const sig = SIGNALS.filter((s) => { try { return s.when(data); } catch { return false; } });
    const scored = cands.map((c) => {
      const w = W(c);
      let s = w.base != null ? w.base : .3;
      for (const k in wt) s += (w[k] || 0) * wt[k];
      for (const g of sig) s += (g.boost[c.view] || 0) + (c.mod ? (g.boost[c.mod] || 0) : 0);
      return { ...c, score: s };
    });
    const dens = DENSITY.find((d) => d.id === picks.d) || DENSITY[1];
    const sorted = scored.slice().sort((a, b) => b.score - a.score || a.i - b.i);
    const keep = new Set(sorted.filter((c) => KEEP.has(c.view) || c.score >= dens.min).map((c) => c.view));
    for (const c of sorted) { if ([...keep].filter((v) => !KEEP.has(v)).length >= MIN_KEEP) break; keep.add(c.view); }
    const kept = sorted.filter((c) => keep.has(c.view));
    const hidden = scored.filter((c) => !keep.has(c.view));
    let land = null, best = -1;
    for (const c of kept) { const v = c.score * (WOW[c.view] || 1); if (v > best) { best = v; land = c; } }
    const prim = INTERESTS.find((x) => x.id === picks.a);
    const lead = land && sig.find((g) => (g.boost[land.view] || (land.mod && g.boost[land.mod]) || 0) >= 1.5);
    if (prim) why.push('You picked ' + prim.label + (land ? ', so ' + land.label + ' leads.' : '.'));
    if (lead) why.push('Backed by the scan: ' + lead.say + '.');
    return { kept, hidden, land, why, signals: sig.map((g) => g.say) };
  }

  // ============================== APPLY / UNDO ==============================
  const UNDO = 'hs-redpill-undo';
  function applyDeck(rec, ctx) {
    const side = document.querySelector('.side'), foot = document.querySelector('.side-foot');
    const all = navs();
    const candSet = new Set(ctx.cands.map((c) => c.view));
    const snap = { keys: {}, dom: all.map((b) => b.dataset.view), cand: [...candSet], ui: (window.hs && hs.uiState && hs.uiState.navOrder) || null, at: Date.now() };
    for (const k of ['hs-nav-hidden', 'hs-nav-shown', 'view', 'navOrder', 'hs-redpill', 'tabs']) snap.keys[k] = ls.get(k);
    const hide = rec.hidden.map((c) => c.view), shown = rec.kept.map((c) => c.view);
    const oldHidden = jget('hs-nav-hidden', []), oldShown = jget('hs-nav-shown', []);
    ls.set(UNDO, JSON.stringify(snap));
    ls.set('hs-nav-hidden', JSON.stringify([...oldHidden.filter((v) => !candSet.has(v)), ...hide]));
    ls.set('hs-nav-shown', JSON.stringify(oldShown.filter((v) => !hide.includes(v))));
    all.forEach((b) => { if (candSet.has(b.dataset.view)) b.classList.toggle('hidden', hide.includes(b.dataset.view)); });
    // order: kept tabs by score, then every other button as it was, SETTINGS last
    if (side && foot) {
      const rest = all.map((b) => b.dataset.view).filter((v) => !shown.includes(v) && v !== 'settings');
      const order = [...shown, ...rest, 'settings'];
      for (const v of order) { const b = document.querySelector(`.side > .nav[data-view="${v}"]`); if (b) side.insertBefore(b, foot); }
      ls.set('navOrder', JSON.stringify(order));
      try { hs.uiStateSet('navOrder', order); } catch {}
    }
    if (rec.land) ls.set('view', rec.land.view);
    return snap;
  }
  function hasUndo() { return !!ls.get(UNDO); }
  function undo() {
    const snap = jget(UNDO, null);
    if (!snap) return false;
    if (snap.keys.view && document.querySelector(`.side > .nav[data-view="${snap.keys.view}"]`)) land(snap.keys.view); // back where they were (this rewrites the tab strip, restored just below)
    for (const k in snap.keys) ls.set(k, snap.keys[k]);
    const hid = jget('hs-nav-hidden', []);
    const side = document.querySelector('.side'), foot = document.querySelector('.side-foot');
    navs().forEach((b) => { if (snap.cand.includes(b.dataset.view)) b.classList.toggle('hidden', hid.includes(b.dataset.view)); });
    if (side && foot) for (const v of snap.dom) { const b = document.querySelector(`.side > .nav[data-view="${v}"]`); if (b) side.insertBefore(b, foot); }
    let prev = null; try { prev = snap.keys.navOrder ? JSON.parse(snap.keys.navOrder) : snap.ui; } catch { prev = snap.ui; }
    try { hs.uiStateSet('navOrder', prev || null); } catch {}
    try { hs.uiStateSet('tabs', snap.keys.tabs ? JSON.parse(snap.keys.tabs) : null); } catch {}
    ls.set(UNDO, null);
    return true;
  }
  function land(view) { const b = document.querySelector(`.side > .nav[data-view="${view}"]`); if (b) b.click(); else if (typeof showView === 'function') showView(view); }

  // ============================== READINGS ==============================
  const ORDER = ['cpu', 'gpu', 'mem', 'drives', 'screens', 'os', 'battery', 'gear'];
  const BUDGET = { cpu: 2000, gpu: 4500, mem: 1500, os: 2000, drives: 3500, screens: 1500, battery: 5500, gear: 7500 };
  const kinds = { dj: 'DJ gear', audio: 'audio interface', pad: 'game controller', cam: 'camera' };
  const fmtGb = (gb) => (gb >= 1000 ? (gb / 1000).toFixed(gb >= 10000 ? 0 : 1).replace(/\.0$/, '') + ' TB' : gb + ' GB');
  const FMT = {
    cpu: (d) => ({ k: 'PROCESSOR', v: d.name || (d.threads + ' threads'), s: (d.name ? d.threads + ' threads' : '') + (d.ghz ? (d.name ? ' · ' : '') + d.ghz + ' GHz' : ''), bar: clamp(d.threads / 32) }),
    gpu: (d) => ({ k: 'GRAPHICS', v: d.names[0].replace(/^NVIDIA\s+/i, '').replace(/\s+Laptop GPU$/i, ''), s: d.names[1] || (d.dedicated ? 'dedicated card' : ''), bar: 0 }),
    mem: (d) => ({ k: 'MEMORY', v: d.gb + ' GB', s: 'installed', bar: clamp(d.gb / 64) }),
    drives: (d) => { const tot = d.list.reduce((a, x) => a + x.gb, 0), used = d.list.reduce((a, x) => a + x.gb * x.usedPct / 100, 0); return { k: 'STORAGE', v: fmtGb(tot), s: d.list.length + (d.list.length > 1 ? ' drives' : ' drive') + ' · ' + Math.round(used / tot * 100) + '% used', bar: used / tot }; },
    screens: (d) => { const p = d.list[0]; return { k: 'SCREENS', v: p.w + '×' + p.h, s: (p.hz ? p.hz + ' Hz' : '') + (d.list.length > 1 ? (p.hz ? ' · ' : '') + '+' + (d.list.length - 1) + ' more' : ''), bar: clamp(d.list.length / 4) }; },
    os: (d) => ({ k: 'SYSTEM', v: d.name, s: '', bar: 0 }),
    battery: (d) => ({ k: 'POWER', v: 'Battery ' + d.pct + '%', s: d.charging ? 'charging' : 'on battery', bar: d.pct / 100 }),
    gear: (d) => { const l = d.list; const ks = [...new Set(l.map((g) => kinds[g.kind]))]; return { k: 'CONNECTED GEAR', v: l.slice(0, 2).map((g) => g.label).join(' · ') + (l.length > 2 ? ' +' + (l.length - 2) : ''), s: ks.slice(0, 2).join(' · '), bar: 0 }; },
  };
  const has = (n, d) => { if (!d) return false; if (n === 'cpu') return !!(d.name || d.threads); if (n === 'gpu') return !!(d.names && d.names.length); if (n === 'mem') return d.gb > 0; if (n === 'drives') return !!(d.list && d.list.length); if (n === 'screens') return !!(d.list && d.list.length); if (n === 'os') return !!d.name; if (n === 'battery') return Number.isFinite(d.pct); if (n === 'gear') return !!(d.list && d.list.length); return false; };

  // ============================== 3D (a merkaba around an icosahedron) ==============================
  const MERK = (() => { const v = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1], [-1, 1, 1], [1, -1, 1], [1, 1, -1]].map((p) => p.map((x) => x / Math.sqrt(3))); const e = []; for (const base of [0, 4]) for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) e.push([base + i, base + j]); return { v, e }; })();
  const ICO = (() => { const p = (1 + Math.sqrt(5)) / 2, n = Math.hypot(1, p); const v = []; for (const a of [-1, 1]) for (const b of [-p, p]) { v.push([0, a / n, b / n], [a / n, b / n, 0], [b / n, 0, a / n]); } const e = []; for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) { const d = Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]); if (Math.abs(d - 2 / n) < .01) e.push([i, j]); } return { v, e }; })();
  const rot = (p, ay, ax) => { const c = Math.cos(ay), s = Math.sin(ay); let x = p[0] * c + p[2] * s, z = -p[0] * s + p[2] * c, y = p[1]; const c2 = Math.cos(ax), s2 = Math.sin(ax); const y2 = y * c2 - z * s2; z = y * s2 + z * c2; return [x, y2, z]; };

  // ============================== THE SHOW ==============================
  let S = null;
  const calmNow = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('lite') || ls.get('fx') === 'off'; } catch { return false; } };

  function open(o = {}) {
    if (S) return Promise.resolve(false);
    if (window.hs && hs.remote) return Promise.resolve(false);
    const replay = !!o.replay;
    const root = document.createElement('div');
    root.id = 'rp'; root.tabIndex = -1; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Red Pill Start: scan this machine and build your deck');
    root.innerHTML = `<canvas class="rp-rain" aria-hidden="true"></canvas><canvas class="rp-fx" aria-hidden="true"></canvas><div class="rp-vig" aria-hidden="true"></div>
      <div class="rp-stage">
        <div class="rp-word" aria-hidden="true"></div><div class="rp-tag" aria-hidden="true">RED PILL START</div>
        <div class="rp-act" data-a="logo"></div>
        <div class="rp-act" data-a="scan" aria-live="polite"></div>
        <div class="rp-act" data-a="ask"><div class="rp-q"></div><div class="rp-qs"></div><div class="rp-opts"></div></div>
        <div class="rp-act" data-a="deck"><div class="rp-title2"></div></div>
      </div>
      <div class="rp-mode"></div>
      <button class="rp-skip" type="button" aria-label="Skip the Red Pill Start"></button>
      <div class="rp-ticks" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <div class="rp-hint"></div>`;
    document.body.appendChild(root);
    const calm = calmNow();
    const first = !replay;
    const stage = root.querySelector('.rp-stage');
    S = {
      root, stage, replay, calm, manual: !!o.manual, t: 0, last: 0, act: 'logo', actT: 0, prev: null, prevT: -9, raf: 0, data: {}, done: {}, rows: [], rng: mul(20261206), picks: {}, q: 0,
      logo: new Image(), cands: candidates(), rec: null, hd: { my: 25.5, mr: 11, wy: 41.5, ws: 4.6, tag: 0 }, pulse: null, drops: [], scan: { i: 0, next: .9, late: [], end: 0 }, fin: false, warpT: 0, applied: false, exiting: false,
      ctx: root.querySelector('.rp-fx').getContext('2d'), rctx: root.querySelector('.rp-rain').getContext('2d'), size: { w: 0, h: 0, u: 1, dpr: 1 }, hue: '#9b4dff', skipEv: [],
    };
    S.logo.src = 'icons/subashton-logo-hd.png';
    if (first) { ls.set('hs-welcome-done', '1'); ls.set('welcomed', '1'); }
    root.querySelector('.rp-skip').textContent = first ? 'SKIP' : 'CLOSE';
    root.querySelector('.rp-mode').textContent = replay ? 'PREVIEW · NOTHING CHANGES UNTIL YOU APPLY' : '';
    root.querySelector('.rp-hint').textContent = 'Esc skips at any time. Click or Enter moves the film on.';
    // the wordmark
    const word = root.querySelector('.rp-word'); word.innerHTML = [...'HYPERSPACE'].map(() => '<span>·</span>').join('');
    S.letters = [...word.children];
    buildProbes();
    layout();
    window.addEventListener('resize', layout);
    document.addEventListener('keydown', onKey, true);
    root.addEventListener('click', onClick);
    root.querySelector('.rp-skip').addEventListener('click', () => finish(false));
    root.focus({ preventScroll: true });
    const go = () => { if (!S) return; if (S.manual) return; S.last = performance.now() / 1000; S.raf = requestAnimationFrame(loop); };
    if (S.manual) return Promise.all([...Object.values(S.pending), new Promise((r) => { if (S.logo.complete) r(); else { S.logo.onload = r; S.logo.onerror = r; } })]).then(() => { frame(0); return true; });
    go();
    return Promise.resolve(true);
  }

  function buildProbes() {
    S.pending = {};
    for (const n of ORDER) {
      S.pending[n] = new Promise((res) => {
        let settled = false;
        const fin = (v, ok) => { if (settled) return; settled = true; S.done[n] = true; if (ok && has(n, v)) S.data[n] = v; res(); };
        const t = setTimeout(() => fin(null, false), BUDGET[n]);
        try { hs.call('rpProbe', n).then((v) => { clearTimeout(t); fin(v, true); }, () => { clearTimeout(t); fin(fallback(n), true); }); } catch { clearTimeout(t); fin(fallback(n), true); }
      });
    }
  }
  // only when the call itself is not there: the page can still read its own processor threads and screen
  function fallback(n) {
    if (n === 'cpu' && navigator.hardwareConcurrency) return { name: null, threads: navigator.hardwareConcurrency, ghz: null };
    if (n === 'screens' && screen && screen.width) return { list: [{ w: Math.round(screen.width * (devicePixelRatio || 1)), h: Math.round(screen.height * (devicePixelRatio || 1)), hz: null, internal: false }] };
    return null;
  }

  // ---------- layout / canvases ----------
  function layout() {
    if (!S) return;
    const w = innerWidth, h = innerHeight; let dpr = Math.min(devicePixelRatio || 1, 2); if (w * h * dpr * dpr > 2.4e6) dpr = Math.max(1, Math.sqrt(2.4e6 / (w * h)));
    S.size = { w, h, dpr, u: Math.min(w / 100, h / 56.25) };
    for (const c of S.root.querySelectorAll('canvas')) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    S.rain = null; S.rctx.clearRect(0, 0, S.size.w * dpr, S.size.h * dpr);
    S.rects = {};
  }
  const toPx = (ux, uy) => { const z = S.size, ox = (z.w - 100 * z.u) / 2, oy = (z.h - 56.25 * z.u) / 2; return [(ox + ux * z.u) * z.dpr, (oy + uy * z.u) * z.dpr]; };

  // ---------- acts ----------
  function setAct(a) {
    if (S.act === a) return;
    S.prev = S.act; S.prevT = S.t; S.act = a; S.actT = S.t;
    if (a === 'scan') { S.scan = { i: 0, next: S.calm ? .3 : .9, late: [], end: 0, passDone: false }; }
    if (a === 'ask') { S.q = 0; showQuestion(); }
    if (a === 'deck') { S.cands = candidates(); S.rec = recommend(S.cands, S.data, S.picks); buildDeck(); S.fin = false; }
    if (a === 'warp') S.warpT = S.t;
  }
  const K = () => (S.calm ? .3 : 1);
  const LOGO_END = () => (S.calm ? 1.6 : 5.6);

  function startScanRow(name) {
    const d = S.data[name], f = FMT[name](d);
    const i = S.rows.length, left = i % 2 === 0, slot = Math.floor(i / 2);
    const el = document.createElement('div'); el.className = 'rp-row ' + (left ? 'sl' : 'sr');
    el.innerHTML = `<span class="k">${esc(f.k)}</span><span class="v"></span><span class="s"></span><span class="b"></span>`;
    S.stage.querySelector('[data-a="scan"]').appendChild(el);
    const y = 16.4 + slot * 8.1; // four rows a side (battery + gear) must end above the privacy line
    el.style.top = `calc(var(--u) * ${y})`; el.style.left = `calc(var(--u) * ${left ? 5.4 : 65.6})`;
    // pick the nearest unused model point on its side
    const used = S.rows.map((r) => r.vi);
    S.rows.push({ name, f, el, t0: S.t, left, y, vi: -1, used });
  }
  function scanStep() {
    const sc = S.scan, ta = S.t - S.actT;
    const reveal = (n) => { startScanRow(n); sc.next = ta + (S.calm ? .35 : 1.3); };
    while (!sc.passDone && ta >= sc.next) {
      const n = ORDER[sc.i];
      if (n === undefined) { sc.passDone = true; break; }
      sc.i++;
      if (S.done[n]) { if (S.data[n]) reveal(n); } else sc.late.push(n); // unfinished: don't wait, try again after the first pass
    }
    if (sc.passDone || sc.i >= ORDER.length) {
      sc.passDone = true;
      const lim = S.calm ? 3 : 15;
      for (let k = sc.late.length - 1; k >= 0; k--) if (S.done[sc.late[k]] && ta >= sc.next) { const n = sc.late.splice(k, 1)[0]; if (S.data[n]) reveal(n); }
      if (!sc.late.length || ta > lim) { if (!sc.end) sc.end = Math.max(ta, sc.next - (S.calm ? .1 : .4)) + (S.calm ? 1.2 : 2.8); }
    }
    if (sc.end && ta >= sc.end) setAct('ask');
  }

  // ---------- questions ----------
  const QUESTIONS = [
    { key: 'a', t: 'WHAT DO YOU DO HERE?', s: 'Pick the one that matters most. It decides what you see first.', opts: () => INTERESTS },
    { key: 'b', t: 'ANYTHING ELSE?', s: 'Pick a second one, or none.', opts: () => [...INTERESTS.filter((x) => x.id !== S.picks.a), { id: 'none', label: 'NOTHING ELSE', sub: 'Just the one', color: '#9dffb8', ico: '<path d="M-7 0h14"/>' }] },
    { key: 'd', t: 'HOW MUCH DO YOU WANT ON SCREEN?', s: 'Nothing is ever removed. Tabs you skip are only tucked away.', opts: () => DENSITY.map((x) => ({ ...x, color: '#3ff2ff', ico: x.id === 'only' ? '<rect x="-3" y="-3" width="6" height="6"/>' : x.id === 'more' ? '<rect x="-7" y="-3" width="5" height="6"/><rect x="2" y="-3" width="5" height="6"/>' : '<rect x="-9" y="-3" width="4" height="6"/><rect x="-2" y="-3" width="4" height="6"/><rect x="5" y="-3" width="4" height="6"/>' })) },
  ];
  function showQuestion() {
    const q = QUESTIONS[S.q], el = S.stage.querySelector('[data-a="ask"]');
    el.querySelector('.rp-q').textContent = q.t; el.querySelector('.rp-qs').textContent = q.s;
    const opts = q.opts();
    const box = el.querySelector('.rp-opts');
    box.innerHTML = opts.map((x, i) => `<button type="button" class="rp-opt" data-id="${x.id}"><kbd>${i + 1}</kbd><svg viewBox="-12 -12 24 24" aria-hidden="true">${x.ico}</svg><b>${esc(x.label)}</b><span>${esc(x.sub)}</span></button>`).join('');
    box.style.gridTemplateColumns = 'repeat(3, 1fr)';
    S.qT = S.t;
    S.opts = [...box.children];
    S.opts.forEach((b) => b.addEventListener('click', () => pick(b.dataset.id)));
    S.opts[0].focus({ preventScroll: true });
  }
  function pick(id) {
    if (S.act !== 'ask') return;
    const q = QUESTIONS[S.q]; S.picks[q.key] = id;
    const it = q.opts().find((x) => x.id === id); if (it && it.color) { S.hue = it.color; S.pulse = { t0: S.t, c: it.color }; }
    S.opts.forEach((b) => b.classList.toggle('sel', b.dataset.id === id));
    S.lock = S.t;
    S.pickTimer = true;
  }
  function askStep() {
    if (S.pickTimer && S.t - S.lock > (S.calm ? .05 : .38)) {
      S.pickTimer = false;
      if (S.q < QUESTIONS.length - 1) { S.q++; showQuestion(); } else setAct('deck');
    }
  }

  // ---------- the deck ----------
  function buildDeck() {
    const el = S.stage.querySelector('[data-a="deck"]'); el.querySelectorAll('.rp-tab, .rp-chip, .rp-dh, .rp-land, .rp-find, .rp-btns').forEach((n) => n.remove());
    const r = S.rec, n = r.kept.length;
    const cols = n <= 6 ? 1 : n <= 12 ? 2 : 3, rows = Math.ceil(n / cols), pitch = Math.min(3.7, 20.5 / rows), th = pitch - .5;
    const cw = cols === 1 ? 26 : cols === 2 ? 22 : 15.2;
    S.tabs = r.kept.map((c, i) => {
      const col = Math.floor(i / rows), row = i % rows;
      const d = document.createElement('div'); d.className = 'rp-tab' + (r.land && c.view === r.land.view ? ' land' : '');
      d.style.cssText = `left:calc(var(--u) * ${9 + col * (cw + 1.6)});top:calc(var(--u) * ${22 + row * pitch});width:calc(var(--u) * ${cw});height:calc(var(--u) * ${th});font-size:calc(var(--u) * ${Math.min(1.15, th * .36).toFixed(2)})`;
      d.innerHTML = `${c.icon.replace('<svg', '<svg aria-hidden="true"')}<span></span>`;
      el.appendChild(d); return { el: d, label: c.label, i };
    });
    const hn = r.hidden.length, show = r.hidden.slice(0, 11);
    S.chips = show.map((c, i) => {
      const d = document.createElement('div'); d.className = 'rp-chip'; d.textContent = c.label;
      const col = i % 3, row = Math.floor(i / 3);
      d.style.cssText = `left:calc(var(--u) * ${62 + col * 10.2});top:calc(var(--u) * ${34.2 + row * 2.4})`;
      el.appendChild(d); return { el: d, i };
    });
    if (hn > show.length) { const d = document.createElement('div'); d.className = 'rp-chip'; d.textContent = '+' + (hn - show.length) + ' more'; d.style.cssText = `left:calc(var(--u) * ${62 + ((show.length) % 3) * 10.2});top:calc(var(--u) * ${34.2 + Math.floor(show.length / 3) * 2.4})`; el.appendChild(d); S.chips.push({ el: d, i: show.length }); }
    if (hn) { const ch = document.createElement('div'); ch.className = 'rp-dh'; ch.textContent = 'TUCKED AWAY, NOT REMOVED'; ch.style.cssText = 'left:calc(var(--u) * 62);top:calc(var(--u) * 32.7)'; el.appendChild(ch); S.chipHead = ch; }
    const lp = document.createElement('div'); lp.className = 'rp-land'; lp.style.opacity = 0;
    lp.innerHTML = `<span class="k">OPENS ON</span><span class="v">${esc(r.land ? r.land.label : '')}</span><span class="s">${esc(r.why.join(' '))}</span>`;
    el.appendChild(lp); S.landEl = lp;
    const fd = document.createElement('div'); fd.className = 'rp-find'; fd.style.cssText = 'left:0;width:100%;text-align:center;top:calc(var(--u) * 44.6)';
    fd.innerHTML = hn ? `<b>${hn} ${hn === 1 ? 'tab is' : 'tabs are'} tucked away, not removed.</b> Find ${hn === 1 ? 'it' : 'them'} under + in the tab bar, or in Settings &gt; About &gt; Menu tabs.` : 'Every tab is on show. Nothing is tucked away.';
    el.appendChild(fd); S.findEl = fd;
    const bt = document.createElement('div'); bt.className = 'rp-btns'; bt.style.cssText = 'left:0;width:100%;top:calc(var(--u) * 47.4);flex-direction:row;justify-content:center;gap:calc(var(--u) * 1.4)';
    bt.innerHTML = S.replay
      ? `<button type="button" class="rp-btn pri" data-b="apply">APPLY THIS DECK</button><button type="button" class="rp-btn" data-b="change">CHANGE ANSWERS</button><button type="button" class="rp-btn" data-b="close">CLOSE · CHANGE NOTHING</button>`
      : `<button type="button" class="rp-btn pri" data-b="apply">ENTER HYPERSPACE</button><button type="button" class="rp-btn" data-b="change">CHANGE ANSWERS</button><button type="button" class="rp-btn" data-b="close">SKIP · SHOW EVERYTHING</button>`;
    el.appendChild(bt); S.btnEl = bt;
    bt.querySelector('[data-b="apply"]').addEventListener('click', () => doApply());
    bt.querySelector('[data-b="change"]').addEventListener('click', () => { setAct('ask'); S.picks = {}; });
    bt.querySelector('[data-b="close"]').addEventListener('click', () => finish(false));
    S.deckDur = 1 + n * Math.min(.3, 3 / Math.max(1, n)) + .6 + Math.min(14, hn) * .07 + 1;
  }
  function doApply() {
    if (S.applied || S.exiting) return;
    S.applied = true;
    let snap = null;
    try { snap = applyDeck(S.rec, S); } catch (e) { console.warn('red pill apply', e && e.message); }
    ls.set('hs-redpill', JSON.stringify({ at: Date.now(), applied: true, picks: S.picks, kept: S.rec.kept.map((c) => c.view), hidden: S.rec.hidden.map((c) => c.view), land: S.rec.land && S.rec.land.view }));
    S.undoable = !!snap;
    setAct('warp');
  }

  // ---------- frame ----------
  function loop(ts) {
    if (!S) return;
    const t = ts / 1000, dt = clamp(t - S.last, 0, .1); S.last = t;
    frame(dt);
    if (S) S.raf = requestAnimationFrame(loop);
  }
  function frame(dt) {
    if (!S) return;
    S.t += dt;
    const ta = S.t - S.actT;
    if (S.act === 'logo' && ta >= LOGO_END()) setAct('scan');
    else if (S.act === 'scan') scanStep();
    else if (S.act === 'ask') askStep();
    else if (S.act === 'deck') { if (!S.fin && ta > S.deckDur) { S.fin = true; const b = S.btnEl && S.btnEl.querySelector('[data-b="apply"]'); if (b) b.focus({ preventScroll: true }); } }
    else if (S.act === 'warp' && ta > WARP_DUR()) { finish(true); return; }
    updateDom(dt);
    draw(dt);
    // ticks
    const tk = S.root.querySelectorAll('.rp-ticks i');
    const idx = { logo: 0, scan: 1, ask: 2, deck: 3, warp: 3 }[S.act];
    tk.forEach((e, i) => e.style.setProperty('--p', i < idx ? 1 : i === idx ? (S.act === 'logo' ? clamp(ta / LOGO_END()) : S.act === 'scan' ? clamp(ta / 12) : S.act === 'ask' ? (S.q + (S.pickTimer ? 1 : 0)) / 3 : clamp(ta / (S.deckDur || 8))) : 0));
  }

  // ---------- DOM that follows the clock ----------
  const glyphAt = (t, i) => GL[((Math.floor(t * 18) * 7 + i * 13) >>> 0) % GL.length];
  function decode(text, p, t, seed) {
    let out = '';
    for (let i = 0; i < text.length; i++) { const c = text[i]; if (c === ' ') { out += c; continue; } out += (p * (text.length + 6) - 3 > i) ? c : glyphAt(t, i + seed); }
    return out;
  }
  function updateDom(dt) {
    const z = S.size, t = S.t, ta = t - S.actT, K1 = K();
    const kk = S.calm ? 1 : 1 - Math.exp(-dt * 4.2);
    // header targets
    const inLogo = S.act === 'logo';
    const tgt = inLogo ? { my: 25.5, mr: 11, wy: 41.5, ws: 4.6 } : { my: 6.4, mr: 3.7, wy: 11.6, ws: 1.95 };
    const hd = S.hd;
    for (const k in tgt) hd[k] += (tgt[k] - hd[k]) * kk;
    const word = S.root.querySelector('.rp-word'), tag = S.root.querySelector('.rp-tag');
    const wp = inLogo ? seg(ta, S.calm ? .1 : 3.0, S.calm ? .5 : 4.7) : 1;
    word.style.top = `calc(var(--u) * ${(hd.wy).toFixed(2)})`; word.style.fontSize = `calc(var(--u) * ${hd.ws.toFixed(2)})`;
    word.style.letterSpacing = `${(inLogo ? .7 - .42 * eo(wp) : .3).toFixed(3)}em`; word.style.opacity = inLogo ? clamp((wp * 4)) : 1;
    S.letters.forEach((s, i) => { const lock = wp * 1.6 - i * .09 > 0.35; const ch = 'HYPERSPACE'[i]; s.textContent = S.calm || lock ? ch : glyphAt(t, i); s.classList.toggle('dec', !lock && !S.calm); });
    const tp = inLogo ? seg(ta, S.calm ? .4 : 4.3, S.calm ? .8 : 5.0) : 0;
    tag.style.opacity = tp; tag.style.top = `calc(var(--u) * ${(hd.wy + hd.ws * 1.25 + 1.3).toFixed(2)})`;
    // acts fade
    for (const a of S.root.querySelectorAll('.rp-act')) {
      const n = a.dataset.a; let o = 0;
      if (n === S.act) o = eo(clamp((ta - (S.prev && !S.calm ? .3 : 0)) / (.55 * K1 + .05))); else if (n === S.prev) o = 1 - clamp((t - S.prevT) / (.3 * K1 + .05));
      if (S.act === 'warp' && n === 'deck') o = 1 - clamp(ta / .45);
      a.style.opacity = o.toFixed(3); a.classList.toggle('on', o > 0.001); a.style.pointerEvents = n === S.act ? 'auto' : 'none';
    }
    // header chrome stays out of the warp
    const wo = S.act === 'warp' ? 1 - clamp(ta / .5) : 1;
    word.style.opacity = (parseFloat(word.style.opacity) * wo).toFixed(3);
    S.root.querySelector('.rp-skip').style.opacity = wo; S.root.querySelector('.rp-ticks').style.opacity = wo; S.root.querySelector('.rp-hint').style.opacity = wo * .9;
    // scan rows
    S.rows.forEach((r, i) => {
      const p = seg(t - r.t0, 0, S.calm ? .3 : .9), v = r.el.querySelector('.v'), s = r.el.querySelector('.s');
      r.el.style.opacity = eo(clamp(p * 3)).toFixed(3);
      v.textContent = S.calm ? r.f.v : decode(r.f.v, p, t, i * 5); s.textContent = S.calm ? r.f.s : decode(r.f.s, seg(t - r.t0, .25, 1.1), t, i * 3 + 1);
      r.el.style.setProperty('--p', (r.f.bar * eo(seg(t - r.t0, .3, 1.5))).toFixed(3));
    });
    // privacy line and "nothing readable"
    if (S.act === 'scan') {
      let pv = S.stage.querySelector('.rp-priv');
      if (!pv) { pv = document.createElement('div'); pv.className = 'rp-priv'; pv.textContent = 'Read only. Everything read here stays on this computer.'; S.stage.querySelector('[data-a="scan"]').appendChild(pv); }
      const sc = S.scan; pv.style.opacity = sc.end ? eo(seg(ta, sc.end - (S.calm ? 1.1 : 2.6), sc.end - (S.calm ? .8 : 2.0))).toFixed(3) : 0;
      let nn = S.stage.querySelector('.rp-none');
      if (sc.end && !S.rows.length) { if (!nn) { nn = document.createElement('div'); nn.className = 'rp-none'; nn.textContent = 'Nothing could be read on this machine. Your deck is built from your answers alone.'; S.stage.querySelector('[data-a="scan"]').appendChild(nn); } nn.style.opacity = 1; }
    }
    // question options
    if (S.act === 'ask' && S.opts) {
      const tq = S.t - S.qT; S.stage.querySelector('.rp-q').style.opacity = eo(seg(tq, 0, .45 * K1 + .05)); S.stage.querySelector('.rp-qs').style.opacity = eo(seg(tq, .15 * K1, .6 * K1 + .05));
      S.opts.forEach((b, i) => { const p = eo(seg(tq, (.25 + i * .06) * K1, (.7 + i * .06) * K1 + .05)); b.style.opacity = p.toFixed(3); b.style.transform = S.calm ? '' : `translateY(calc(var(--u) * ${((1 - p) * 1.4).toFixed(2)}))`; });
    }
    // deck
    if (S.act === 'deck' || (S.act === 'warp')) {
      const st = S.stage.querySelector('.rp-title2'); st.textContent = S.fin ? 'YOUR DECK' : 'BUILDING YOUR DECK'; st.style.opacity = eo(seg(ta, 0, .5 * K1 + .05));
      const n = S.tabs.length, step = Math.min(.3, 3 / Math.max(1, n)) * (S.calm ? .25 : 1), t0 = S.calm ? .3 : 1;
      S.tabs.forEach((tb, i) => { const p = seg(ta, t0 + i * step, t0 + i * step + (S.calm ? .2 : .55)); tb.el.style.opacity = eo(p).toFixed(3); tb.el.style.transform = S.calm ? '' : `translateX(calc(var(--u) * ${((1 - eo(p)) * -2.5).toFixed(2)}))`; tb.el.querySelector('span').textContent = S.calm ? tb.label : decode(tb.label, seg(p, .1, 1), t, i * 7); });
      const c0 = t0 + n * step + (S.calm ? .2 : .5);
      S.chips.forEach((c, i) => { const p = seg(ta, c0 + i * (S.calm ? .02 : .07), c0 + i * (S.calm ? .02 : .07) + .5); c.el.style.opacity = (eo(p) * .95).toFixed(3); c.el.style.transform = S.calm ? '' : `translateX(calc(var(--u) * ${((1 - eo(p)) * -6).toFixed(2)}))`; });
      if (S.chipHead) S.chipHead.style.opacity = eo(seg(ta, c0, c0 + .6)).toFixed(3);
      const lp = seg(ta, c0 + S.chips.length * (S.calm ? .02 : .07) + (S.calm ? 0 : .2), c0 + S.chips.length * (S.calm ? .02 : .07) + .8);
      S.landEl.style.opacity = eo(lp).toFixed(3);
      S.findEl.style.opacity = eo(seg(ta, c0 + .2, c0 + .9)).toFixed(3);
      const bo = S.fin ? eo(seg(ta, S.deckDur, S.deckDur + .5)) : 0; S.btnEl.style.opacity = bo.toFixed(3); S.btnEl.style.pointerEvents = bo > .5 ? 'auto' : 'none';
    }
  }

  // ---------- canvas ----------
  const CY = '#3ff2ff', PK = '#ff6ec7', GR = '#00ff6e';
  function rainStep(dt, amount) {
    const z = S.size, c = S.rctx, W_ = z.w * z.dpr, H_ = z.h * z.dpr;
    if (S.calm) return;
    if (!S.rain) {
      S.rain = [];
      for (const [layer, size, speed, n] of [[0, 11, 60, 1.0], [1, 16, 120, .8], [2, 24, 220, .5]]) {
        const px = size * z.dpr, cols = Math.floor(W_ / (px * 1.1) * n);
        for (let i = 0; i < cols; i++) S.rain.push({ layer, size: px, x: (i + S.rng()) / cols * W_, y: S.rng() * -H_, sp: speed * z.dpr * (.7 + S.rng() * .7), acc: 0, ch: '', on: S.rng() < .55 });
      }
    }
    c.globalCompositeOperation = 'destination-out'; c.fillStyle = `rgba(0,0,0,${Math.min(.5, 0.07 + dt * 2.2)})`; c.fillRect(0, 0, W_, H_); c.globalCompositeOperation = 'lighter';
    c.textAlign = 'center'; c.textBaseline = 'top';
    for (const d of S.rain) {
      if (!d.on) { if (S.rng() < amount * dt * .9) { d.on = true; d.y = -d.size; d.acc = 0; } continue; }
      d.acc += d.sp * dt;
      c.font = `${d.size}px "Share Tech Mono", "MS Gothic", "Yu Gothic", monospace`;
      let steps = 0;
      while (d.acc >= d.size && steps++ < 3) {
        d.acc -= d.size;
        if (d.ch) { c.fillStyle = `rgba(0,255,110,${(d.layer === 0 ? .3 : d.layer === 1 ? .55 : .8) * amount})`; c.fillText(d.ch, d.x, d.y); } // the old head turns green
        d.y += d.size; d.ch = GL[(S.rng() * GL.length) | 0];
        c.fillStyle = `rgba(222,255,236,${(d.layer === 0 ? .5 : d.layer === 1 ? .8 : 1) * Math.min(1, amount * 1.3)})`; c.fillText(d.ch, d.x, d.y); // a new bright head
      }
      if (d.y > H_ + d.size) { d.on = S.rng() < amount; d.y = -d.size * 2; d.ch = ''; }
    }
    c.globalCompositeOperation = 'source-over';
  }
  function circleArc(c, x, y, r, p, a0 = -Math.PI / 2) { if (p <= 0) return; c.beginPath(); c.arc(x, y, r, a0, a0 + TAU * Math.min(1, p)); c.stroke(); }
  function flower(c, cx, cy, R, p, alpha) {
    const z = S.size, r = R / 2; c.lineWidth = Math.max(1, z.dpr * 1.1);
    const pts = [[0, 0]]; for (let i = 0; i < 6; i++) pts.push([Math.cos(i * TAU / 6) * r, Math.sin(i * TAU / 6) * r]);
    c.strokeStyle = `rgba(63,242,255,${.55 * alpha})`;
    pts.forEach(([x, y], i) => circleArc(c, cx + x, cy + y, r, seg(p, i * .09, i * .09 + .5)));
    c.strokeStyle = `rgba(0,255,110,${.5 * alpha})`; circleArc(c, cx, cy, R, seg(p, .35, 1)); circleArc(c, cx, cy, R * 1.12, seg(p, .45, 1));
    c.strokeStyle = `rgba(255,110,199,${.5 * alpha})`;
    for (const off of [0, Math.PI]) { const q = seg(p, .5, 1); c.beginPath(); for (let k = 0; k < 3; k++) { const a1 = off - Math.PI / 2 + k * TAU / 3, a2 = off - Math.PI / 2 + (k + 1) * TAU / 3; const x1 = cx + Math.cos(a1) * R, y1 = cy + Math.sin(a1) * R, x2 = cx + Math.cos(a2) * R, y2 = cy + Math.sin(a2) * R; const kq = clamp(q * 3 - k); if (kq > 0) { c.moveTo(x1, y1); c.lineTo(x1 + (x2 - x1) * kq, y1 + (y2 - y1) * kq); } } c.stroke(); }
  }
  // solid: project, draw edges (depth-faded) and nodes. returns projected points
  function solid(c, S3, cx, cy, R, ay, ax, color, alpha, draw, lit) {
    const z = S.size, f = 3.2;
    const P = S3.v.map((p) => { const q = rot(p, ay, ax), s = f / (f + q[2] * .9); return { x: cx + q[0] * R * s, y: cy + q[1] * R * s, z: q[2], s }; });
    c.lineWidth = Math.max(1, z.dpr * 1.05);
    const nE = S3.e.length;
    S3.e.forEach(([i, j], k) => {
      const p = clamp(draw * nE - k); if (p <= 0) return;
      const a = P[i], b = P[j], dz = (a.z + b.z) / 2, al = alpha * (.38 + .5 * (1 - (dz + 1) / 2));
      c.strokeStyle = color.replace('A', al.toFixed(3)); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(a.x + (b.x - a.x) * p, a.y + (b.y - a.y) * p); c.stroke();
    });
    P.forEach((p, i) => {
      const vis = clamp(draw * nE * 1.2 - i * .3); if (vis <= 0) return;
      const hot = lit ? lit(p, i) : 0, r = (1.7 + hot * 2.6) * z.dpr * (.7 + p.s * .4);
      c.fillStyle = hot > .05 ? `rgba(255,255,255,${.55 * alpha + .4 * hot})` : color.replace('A', (alpha * (.55 + .3 * (1 - (p.z + 1) / 2))).toFixed(3));
      c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill();
      if (hot > .05) { c.strokeStyle = `rgba(255,110,199,${hot * .8 * alpha})`; c.beginPath(); c.arc(p.x, p.y, r * 3.2, 0, TAU); c.stroke(); }
    });
    return P;
  }
  function medallion(c, cx, cy, r, alpha, punch) {
    const img = S.logo; if (!img.complete || !img.naturalWidth) return;
    const z = S.size; const g = c.createRadialGradient(cx, cy, r * .85, cx, cy, r * (1.9 + punch));
    g.addColorStop(0, `rgba(63,242,255,${.38 * alpha})`); g.addColorStop(.5, `rgba(155,77,255,${.12 * alpha})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(cx - r * 3, cy - r * 3, r * 6, r * 6);
    c.save(); c.globalAlpha = alpha; c.beginPath(); c.arc(cx, cy, r * .955, 0, TAU); c.clip();
    const sc = r * 2 * (1 + punch * .04) / img.naturalWidth * 1.02; c.drawImage(img, cx - img.naturalWidth * sc / 2, cy - img.naturalHeight * sc / 2, img.naturalWidth * sc, img.naturalHeight * sc); c.restore();
  }
  function draw(dt) {
    const z = S.size, c = S.ctx, t = S.t, ta = t - S.actT, calm = S.calm, d = z.dpr, u = z.u * d;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, z.w * d, z.h * d);
    const act = S.act;
    // rain amount per act
    const amt = { logo: clamp(ta / 3.5) * .85, scan: .26, ask: .2, deck: .22, warp: .6 }[act] || 0;
    rainStep(dt, amt);
    c.globalCompositeOperation = 'lighter';
    const [mx, my] = toPx(50, S.hd.my), mr = S.hd.mr * u;
    const spin = calm ? .35 : t * .28;
    // logo act: geometry draws on, medallion rises
    if (act === 'logo') {
      const p = calm ? 1 : seg(ta, .5, 3.6), [cx, cy] = toPx(50, 25.5);
      flower(c, cx, cy, 19.5 * u, p, calm ? .8 : clamp(ta / 1));
      if (!calm) solid(c, MERK, cx, cy, 16 * u, spin * 1.3, .5, 'rgba(63,242,255,A)', .55 * seg(ta, 1.2, 2.4) * (1 - seg(ta, 4.4, 5.6)), seg(ta, 1.2, 3.6));
      const mp = calm ? 1 : eo(seg(ta, 2.6, 4.0)); const punch = calm ? 0 : Math.max(0, 1 - Math.abs(ta - 3.9) * 3.2) * 1.0;
      medallion(c, mx, my, mr * (.86 + .14 * mp) * (1 + punch * .04), mp, punch);
      if (!calm) { // ignition ring
        const rp = seg(ta, 3.8, 5.0); if (rp > 0 && rp < 1) { c.strokeStyle = `rgba(255,110,199,${(1 - rp) * .8})`; c.lineWidth = 2 * d; c.beginPath(); c.arc(mx, my, mr * (1 + rp * 3.2), 0, TAU); c.stroke(); }
      }
    } else {
      medallion(c, mx, my, mr, act === 'warp' ? 1 - clamp(ta / .5) : 1, 0);
    }
    // scan / ask / deck: the model
    if (act === 'scan' || act === 'ask' || act === 'deck' || (act === 'warp' && ta < .6)) {
      const cx0 = act === 'deck' || act === 'warp' ? 80 : 50, cyy = act === 'ask' ? 40 : act === 'deck' || act === 'warp' ? 30 : 34.5;
      const [cx, cy] = toPx(cx0, cyy), R = (act === 'ask' ? 12 : act === 'deck' || act === 'warp' ? 0 : 14.2) * u;
      const a0 = act === 'scan' ? eo(seg(ta, 0, .9 * K())) : act === 'ask' ? .22 : act === 'deck' ? 0 : 0;
      S.modelA = (S.modelA == null ? 0 : S.modelA); S.modelA += (a0 - S.modelA) * (calm ? 1 : 1 - Math.exp(-dt * 5));
      const a = act === 'warp' ? S.modelA * (1 - clamp(ta / .5)) : S.modelA;
      if (a > .005 && R > 0) {
        flower(c, cx, cy, R * 1.28, 1, a * .35);
        const sweep = calm ? .2 : Math.sin(t * .9) * .95;
        const lit = (p) => (act === 'scan' ? clamp(1 - Math.abs((p.y - cy) / R - sweep) * 5.5) : 0);
        const hue2 = S.hue.startsWith('#') ? hexA(S.hue) : 'rgba(155,77,255,A)';
        const inner = solid(c, ICO, cx, cy, R * .62, -spin * 1.6, .3 + (calm ? 0 : Math.sin(t * .31) * .1), hue2, a * .6, 1);
        S.pts = solid(c, MERK, cx, cy, R, spin * 1.1, .55 + (calm ? 0 : Math.sin(t * .23) * .12), 'rgba(63,242,255,A)', a * .8, 1, lit);
        if (!calm && act === 'scan') { // the scan plane
          const sy = cy + sweep * R; const g = c.createLinearGradient(cx - R * 1.6, 0, cx + R * 1.6, 0); g.addColorStop(0, 'rgba(0,255,110,0)'); g.addColorStop(.5, `rgba(157,255,184,${.55 * a})`); g.addColorStop(1, 'rgba(0,255,110,0)');
          c.fillStyle = g; c.fillRect(cx - R * 1.6, sy - d, R * 3.2, 2 * d);
        }
        // leader lines to the readings
        if (act === 'scan') for (const r of S.rows) leader(c, r, cx, cy, R, t);
      }
      if (S.pulse) { const pp = (t - S.pulse.t0) / (calm ? .2 : .8); if (pp < 1) { c.strokeStyle = S.pulse.c + Math.round((1 - pp) * 200).toString(16).padStart(2, '0'); c.lineWidth = 2 * d; c.beginPath(); c.arc(cx, cy, R * (.6 + pp * 1.8) + u, 0, TAU); c.stroke(); } else S.pulse = null; }
    }
    if (act === 'warp') warpDraw(c, ta);
    c.globalCompositeOperation = 'source-over';
  }
  const hexA = (h) => { const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},A)`; };
  function leader(c, r, cx, cy, R, t) {
    if (!S.pts) return;
    if (r.vi < 0) { // choose the nearest free model point on the row's side
      const [ax, ay] = toPx(r.left ? 34.2 : 65.8, r.y + 3.1); let best = -1, bd = 1e9;
      S.pts.forEach((p, i) => { if (r.used.includes(i) || S.rows.some((o) => o !== r && o.vi === i)) return; if (r.left ? p.x > cx : p.x < cx) return; const dd = Math.abs(p.y - ay) + Math.abs(p.x - ax) * .15; if (dd < bd) { bd = dd; best = i; } });
      r.vi = best;
    }
    if (r.vi < 0) return;
    const p = S.pts[r.vi], z = S.size, d = z.dpr, u = z.u * d, [ax, ay] = toPx(r.left ? 34.2 : 65.8, r.y + 3.1);
    const prog = eo(seg(t - r.t0, .1, S.calm ? .3 : .75)); if (prog <= 0) return;
    const ex = ax + (r.left ? -1 : 1) * 0 + (r.left ? 5 : -5) * u * -1 * 0; // elbow is a short step out from the anchor
    const bx = ax + (r.left ? 5.5 : -5.5) * u; // elbow x (toward the model)
    const pts = [[ax, ay], [bx, ay], [p.x, p.y]]; const L1 = Math.hypot(bx - ax, 0), L2 = Math.hypot(p.x - bx, p.y - ay), tot = L1 + L2, want = tot * prog;
    c.strokeStyle = 'rgba(157,255,184,.6)'; c.lineWidth = Math.max(1, d); c.beginPath(); c.moveTo(ax, ay);
    if (want <= L1) c.lineTo(ax + (bx - ax) * (want / L1), ay); else { c.lineTo(bx, ay); const q = (want - L1) / L2; c.lineTo(bx + (p.x - bx) * q, ay + (p.y - ay) * q); }
    c.stroke();
    c.fillStyle = PK; c.beginPath(); c.arc(ax, ay, 2.2 * d, 0, TAU); c.fill();
    if (prog > .98) { c.strokeStyle = 'rgba(255,110,199,.8)'; c.beginPath(); c.arc(p.x, p.y, 5 * d, 0, TAU); c.stroke(); }
  }
  // The closing warp: the biggest moment of the film. A tunnel of streaks (hundreds, in the three palette colours), shock rings, the
  // name rushing at the camera, a white-out and then black. Calm modes get a short plain fade instead (no streaks, no rings).
  const WARP_DUR = () => (S.calm ? .5 : 3.3);
  function warpDraw(c, ta) {
    const z = S.size, d = z.dpr, W = z.w * d, H = z.h * d, [cx, cy] = toPx(50, 31), u = z.u * d, L = Math.hypot(W, H);
    const D = WARP_DUR(), p = clamp(ta / (D - .4)), sp = eio(clamp(ta / 2.2));
    if (!S.calm) {
      const rg = mul(77), n = 560;
      for (let i = 0; i < n; i++) {
        const a = rg() * TAU, r0 = rg(), spd = .5 + rg() * 1.1;
        const head = (r0 * .12 + sp * spd * 1.15) * L * (.35 + .65 * r0), tail = head * (1 - Math.min(.92, .25 + sp * .7 * spd)); // longer streaks the faster it goes
        const al = clamp(.2 + sp * .9) * (1 - clamp((ta - (D - 1.0)) / .8) * .6);
        c.strokeStyle = i % 7 === 0 ? `rgba(255,110,199,${al})` : i % 3 === 0 ? `rgba(63,242,255,${al})` : `rgba(157,255,184,${al * .9})`;
        c.lineWidth = d * (.7 + rg() * 2.1 + sp * 1.4);
        c.beginPath(); c.moveTo(cx + Math.cos(a) * tail, cy + Math.sin(a) * tail); c.lineTo(cx + Math.cos(a) * head, cy + Math.sin(a) * head); c.stroke();
      }
      // shock rings and a hexagon, rushing outward
      for (let k = 0; k < 4; k++) {
        const q = clamp((ta - .25 - k * .42) / 1.5); if (q <= 0 || q >= 1) continue;
        const rr = eo(q) * L * .75, al = (1 - q) * .8;
        c.strokeStyle = k % 2 ? `rgba(255,110,199,${al})` : `rgba(63,242,255,${al})`; c.lineWidth = d * (2.5 - q * 1.6);
        c.beginPath();
        if (k === 1) { for (let j = 0; j <= 6; j++) { const aa = TAU * j / 6 + .52; j ? c.lineTo(cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr) : c.moveTo(cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr); } }
        else c.arc(cx, cy, rr, 0, TAU);
        c.stroke();
      }
      // the name rushes at the camera
      const wq = clamp((ta - .35) / 1.9), wf = eo(clamp((ta - .35) / .5)) * (1 - clamp((ta - 2.1) / .7));
      if (wf > 0.01) {
        const fs = u * (4.5 + eio(wq) * 14); c.save(); c.globalAlpha = wf; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = `700 ${fs}px Orbitron, "Share Tech Mono", sans-serif`; if ('letterSpacing' in c) c.letterSpacing = `${fs * (.18 + wq * .25)}px`;
        c.shadowColor = 'rgba(63,242,255,.9)'; c.shadowBlur = u * 2.2; c.fillStyle = '#eafff7'; c.fillText('HYPERSPACE', cx, cy);
        c.shadowColor = 'rgba(255,110,199,.8)'; c.shadowBlur = u * 3; c.globalAlpha = wf * .5; c.fillText('HYPERSPACE', cx, cy); c.restore();
      }
      // white-out peak, then to black
      const fl = seg(ta, 1.7, 2.35) * (1 - seg(ta, 2.35, D - .15));
      if (fl > 0) { const g = c.createRadialGradient(cx, cy, 0, cx, cy, L * .7); g.addColorStop(0, `rgba(255,255,255,${fl})`); g.addColorStop(.35, `rgba(190,255,230,${fl * .75})`); g.addColorStop(1, `rgba(0,40,20,${fl * .25})`); c.fillStyle = g; c.fillRect(0, 0, W, H); }
    }
    const w = seg(ta, D - .55, D - .05); if (w > 0) { c.fillStyle = `rgba(0,0,0,${w})`; c.fillRect(0, 0, W, H); }
  }

  // ---------- input ----------
  function onKey(e) {
    if (!S) return;
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); return; }
    if (k === 'Tab') { // keep focus inside the film
      const f = [...S.root.querySelectorAll('button')].filter((b) => b.offsetParent !== null && getComputedStyle(b).pointerEvents !== 'none' && (b.closest('.rp-act') ? parseFloat(b.closest('.rp-act').style.opacity || 1) > .4 && (!b.closest('.rp-btns') || parseFloat(b.closest('.rp-btns').style.opacity || 0) > .4) : true));
      if (!f.length) { e.preventDefault(); return; }
      const i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); return;
    }
    if (S.act === 'ask' && S.opts) {
      if (/^[1-9]$/.test(k) && S.opts[+k - 1]) { e.preventDefault(); e.stopPropagation(); pick(S.opts[+k - 1].dataset.id); return; }
      if (/^Arrow/.test(k)) { e.preventDefault(); const i = Math.max(0, S.opts.indexOf(document.activeElement)), n = S.opts.length; const nx = k === 'ArrowRight' ? i + 1 : k === 'ArrowLeft' ? i - 1 : k === 'ArrowDown' ? i + 3 : i - 3; S.opts[(nx + n) % n].focus(); return; }
    }
    if ((k === 'Enter' || k === ' ') && !(e.target && e.target.closest && e.target.closest('button'))) {
      e.preventDefault(); e.stopPropagation();
      if (S.act === 'deck' && S.fin) doApply(); else forward();
    }
  }
  function onClick(e) { if (!S || e.target.closest('button')) return; forward(); }
  // click / Enter in a film act: jump to its end, so the person is never made to wait
  function forward() {
    if (!S) return;
    if (S.act === 'logo') setAct('scan');
    else if (S.act === 'scan') { const sc = S.scan; if (S.rows.length < ORDER.filter((n) => S.data[n]).length) { sc.next = 0; sc.end = 0; } else setAct('ask'); }
    else if (S.act === 'deck' && !S.fin) { S.actT -= S.deckDur + .1; S.fin = false; }
  }

  // ---------- leaving ----------
  function finish(applied) {
    if (!S || S.exiting) return;
    S.exiting = true;
    cancelAnimationFrame(S.raf);
    document.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', layout);
    const r = S.root, rec = S.rec, undoable = S.undoable, landView = rec && rec.land && rec.land.view, wasApplied = !!S.applied;
    r.remove(); S = null;
    if (wasApplied && landView) land(landView);
    if (wasApplied && undoable) undoBar();
    try { document.dispatchEvent(new CustomEvent('hs-redpill-done', { detail: { applied: wasApplied } })); } catch {}
  }
  function undoBar() {
    document.querySelectorAll('.rp-undo').forEach((n) => n.remove());
    const b = document.createElement('div'); b.className = 'rp-undo'; b.setAttribute('role', 'status');
    b.innerHTML = '<span>Your deck is set.</span><button type="button">UNDO</button>';
    b.querySelector('button').addEventListener('click', () => { undo(); b.remove(); try { if (typeof toast === 'function') toast('Menu put back as it was'); } catch {} });
    document.body.appendChild(b);
    setTimeout(() => b.remove(), 20000);
  }

  // ---------- Settings > ABOUT: menu tabs + replay + undo ----------
  function settingsUi(host) {
    if (!host) return;
    host.querySelectorAll('.rp-set').forEach((n) => n.remove());
    const hid = jget('hs-nav-hidden', []);
    const list = navs().filter((b) => hid.includes(b.dataset.view) && !NEVER.has(b.dataset.view) && !b.classList.contains('sealed') && !b.classList.contains('moved') && b.classList.contains('hidden'));
    const d = document.createElement('div'); d.className = 'rp-set';
    d.innerHTML = `<h4>MENU TABS</h4><p>${list.length ? 'These tabs are only tucked away, nothing was removed. Press one to bring it back. You can also open any tab from the + in the tab bar.' : 'No tabs are tucked away. Every tab is in the menu.'}</p>
      <div class="rp-chips">${list.map((b) => `<button type="button" data-v="${esc(b.dataset.view)}">+ ${esc((b.querySelector('span') || {}).textContent || b.dataset.view)}</button>`).join('')}</div>
      <div class="core-actions" style="padding:0"><button class="act" type="button" data-r="replay">REPLAY RED PILL START</button>${hasUndo() ? '<button class="act" type="button" data-r="undo">UNDO LAST RED PILL DECK</button>' : ''}</div>`;
    host.appendChild(d);
    d.querySelectorAll('.rp-chips button').forEach((b) => b.addEventListener('click', () => {
      const v = b.dataset.v; ls.set('hs-nav-hidden', JSON.stringify(jget('hs-nav-hidden', []).filter((x) => x !== v)));
      const nb = document.querySelector(`.side > .nav[data-view="${v}"]`); if (nb) nb.classList.remove('hidden'); settingsUi(host);
    }));
    d.querySelector('[data-r="replay"]').addEventListener('click', () => open({ replay: true }));
    const u = d.querySelector('[data-r="undo"]'); if (u) u.addEventListener('click', () => { undo(); settingsUi(host); });
  }

  window.hsRedPillImpl = {
    open, settingsUi, undo, hasUndo, recommend, candidates,
    _dev: { step: (dt) => frame(dt), go: (a) => { if (S) { setAct(a); } }, state: () => S && ({ act: S.act, t: S.t, actT: S.actT, calm: S.calm, rows: S.rows.map((r) => r.name), data: S.data, picks: S.picks, fin: S.fin, rec: S.rec && { kept: S.rec.kept.map((c) => c.view), hidden: S.rec.hidden.map((c) => c.view), land: S.rec.land && S.rec.land.view, why: S.rec.why } }), text: () => S && S.root.innerText, pick, apply: () => doApply(), finish },
  };
})();
