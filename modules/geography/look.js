// GEOGRAPHY look: the personal choices and the small effects. Loaded before page.js.
//   GEO.look.apply(rootEl)        puts the saved choices on the page (theme, text size, pin, motion). Nothing chosen = the house look
//   GEO.look.get(k) / set(k, v)   one choice; all live under set.* in GEO.store, which "Reset progress" keeps
//   GEO.look.motion()             'full' | 'less' | 'none'. less = the map still glides, nothing decorative moves. none = "Less motion"
//   GEO.look.countUp / fly / burst / week / ring     the reveal: a number counting up, the line flying to the answer, the reward
//   GEO.look.custom               the custom game: norm, last, save, presets, keep, drop, say, pool, kind
//   GEO.look.builder(ctx, draw)   the custom game card on the GAME screen
//   GEO.screens.personalise       the PERSONALISE screen
// Map styles come from map.js when it has them: GeoMap.STYLES = [{ id, name, about, kind: 'vector' | 'picture', size }], GeoMap.style(id)
// -> Promise of the style really shown, GeoMap.styles() -> Promise once the sizes are known. map.js reads set.mapStyle by itself.
// A picture style whose pictures are not on this device cannot be chosen. Without any of this there is one style, the classic green.
// The small previews carry the class gmap and data-gmap-style, so they wear the colours map.css gives that style.
(() => {
  const GEO = window.GEO, store = GEO.store;
  GEO.screens = GEO.screens || {};
  const THEMES = [
    { id: 'matrix', name: 'Matrix', about: 'The house look' },
    { id: 'subashton', name: 'SUBASHTON', about: 'Cyan, pink and purple' },
    { id: 'amber', name: 'Amber terminal', about: 'An old screen, warm' },
    { id: 'ice', name: 'Ice', about: 'Cool blue for the night' },
    { id: 'violet', name: 'Violet', about: 'Deep purple' },
    { id: 'paper', name: 'Paper', about: 'Light, for daylight' },
  ];
  const PINCOLS = [['', 'Amber'], ['pink', 'Pink'], ['cyan', 'Cyan'], ['lime', 'Lime'], ['red', 'Red'], ['white', 'White']];
  const SHAPES = { drop: 'Drop', dot: 'Dot', cross: 'Cross', flag: 'Flag', diamond: 'Diamond' };
  const TEXT = [['m', 'Normal'], ['l', 'Large'], ['xl', 'Extra large']];
  const LOOK_KEYS = ['theme', 'text', 'pin', 'pinCol', 'grid', 'names', 'states', 'motion', 'calm', 'mapStyle'];
  const get = (k, d) => store.get('set.' + k, d), set = (k, v) => store.set('set.' + k, v);
  const one = (list, v, d) => (list.some((x) => (x.id || x[0] || x) === v) ? v : d);
  // a saved value is never trusted as a key: "constructor" is in every object. own = really one of ours; plain = a real { } record
  const own = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k), plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

  function motion() {
    const m = get('motion', null); if (m === 'full' || m === 'less' || m === 'none') return m;
    const c = get('calm', null); if (c !== null) return c ? 'none' : 'full';
    return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'none' : 'full';
  }
  const fx = () => motion() === 'full';
  const mapG = () => window.GeoMap || {};
  const styles = () => { const G = mapG(); return Array.isArray(G.STYLES) && G.STYLES.length && typeof G.style === 'function' ? G.STYLES.filter((s) => s && s.id) : null; };
  const pins = () => { const G = mapG(); return Array.isArray(G.PINS) ? G.PINS.filter((p) => own(SHAPES, p)) : []; };
  function mapStyle(id) { // tell the map -> Promise of the id of the style it really shows
    const l = styles(); if (!l) return Promise.resolve('classic'); const s = l.find((x) => x.id === id) || l[0];
    try { const r = mapG().style(s.id), slow = new Promise((d) => setTimeout(() => d(null), 12000)); return Promise.race([Promise.resolve(r).catch(() => null), slow]).then((v) => (typeof v === 'string' ? v : s.id)); } catch (e) { console.error('map style', e); return Promise.resolve('classic'); }
  }
  const pictures = (id) => { const x = GEO.get('hd/index'), s = x && x.styles && x.styles[id]; return s && s.levels && s.levels[0] && s.levels[0].n ? `hd/${id}/0/0-0.webp` : null; }; // the whole-world picture of a style, when it is on this device
  function apply(R) {
    const put = (k, v) => { if (v) R.dataset[k] = v; else delete R.dataset[k]; }, t = one(THEMES, get('theme', ''), '');
    put('geoTheme', t === 'matrix' ? '' : t); put('geoText', one(TEXT, get('text', 'm'), 'm') === 'm' ? '' : get('text'));
    put('geoPincol', one(PINCOLS, get('pinCol', ''), '')); put('geoPin', pins().includes(get('pin', 'drop')) && get('pin') !== 'drop' ? get('pin') : '');
    const m = motion(); R.classList.toggle('calm', m === 'none'); R.classList.toggle('geo-fx', m === 'full');
  }
  const mapOpts = () => ({ grid: get('grid', true) !== false, names: get('names', true) !== false, states: get('states', true) !== false });

  // every map as a small picture: one tap changes it, wherever you are. picked() = called once the map has changed
  const SHORT = { classic: 'Green', satellite: 'Satellite', terrain: 'Terrain', night: 'Night', atlas: 'Atlas' };
  function strip(ctx, picked) {
    const { h } = GEO.ui, l = styles(), box = h('div', { class: 'geo-strip', role: 'group', 'aria-label': 'Choose your map' }); if (!l || l.length < 2) { box.hidden = true; return box; }
    let busy = '';
    const cur = () => { const w = get('mapStyle', '') || l[0].id; return (l.find((s) => s.id === w) || l[0]).id; };
    const pick = async (s) => {
      if (busy) return; const was = get('mapStyle', ''); busy = s.id; set('mapStyle', s.id === l[0].id ? '' : s.id); draw();
      const used = await mapStyle(s.id); busy = '';
      if (used !== s.id) { set('mapStyle', was); mapStyle(was); ctx.toast(`${s.name} needs your laptop on, or a copy kept on this ${ctx.phone ? 'phone' : 'device'}.`); }
      ctx.applyLook(); if (box.isConnected) draw(); if (used === s.id && picked) picked();
    };
    const draw = () => box.replaceChildren(...l.map((s) => h('button', { 'aria-pressed': String(cur() === s.id), 'aria-label': s.name, dataset: { act: 'map-' + s.id }, class: busy === s.id ? 'geo-busy' : '', onclick: () => pick(s) },
      h('span', { class: 'geo-strip-p gmap', dataset: { gmapStyle: s.id } }, typeof s.preview === 'string' && /^[\w/.-]+$/.test(s.preview) ? h('img', { src: GEO.asset(s.preview), alt: '', onerror: (e) => e.target.remove() }) : null), h('span', {}, own(SHORT, s.id) ? SHORT[s.id] : s.name))));
    draw(); return box;
  }

  // ---------- the reveal ----------
  const now = () => performance.now();
  function countUp(el, to, o) { // o = { from, ms, text(n) }. The box keeps the width of the final number, so nothing around it moves
    o = o || {}; const say = o.text || ((n) => Math.round(n).toLocaleString('en-US')), from = o.from || 0, ms = o.ms || 620;
    el.textContent = say(to); if (!fx() || from === to) return;
    const t0 = now(); let done = false; el.textContent = say(from);
    const end = () => { if (!done) { done = true; el.textContent = say(to); } };
    const step = () => { if (done) return; if (!el.isConnected) { done = true; return; } const k = Math.min(1, (now() - t0) / ms); if (k >= 1) return end(); el.textContent = say(from + (to - from) * (1 - Math.pow(1 - k, 3))); requestAnimationFrame(step); };
    requestAnimationFrame(step); setTimeout(end, ms + 250); // (a hidden tab draws no frames: still end right)
  }
  function fly(map, id, a, b, label, alive, ms) { // the line grows from the guess to the answer, then says how far
    const full = () => map.line(id, [a, b], { arc: true, label });
    if (!fx()) return full();
    const t0 = now(), all = ms || 520; let done = false;
    const end = () => { if (!done) { done = true; if (alive()) full(); } };
    const step = () => { if (done) return; if (!alive()) { done = true; return; } const k = Math.min(1, (now() - t0) / all); if (k >= 1) return end(); map.line(id, [a, b], { arc: true, label: '', part: Math.max(0.02, 1 - Math.pow(1 - k, 3)) }); requestAnimationFrame(step); };
    step(); setTimeout(end, all + 250);
  }
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, v); el.append(...kids); return el; };
  // the reward for a pin right on the spot: a star tetrahedron opens round the answer, once
  function burst(ctx, lon, lat) {
    if (!fx() || !ctx.map.toScreen) return; const p = ctx.map.toScreen(lon, lat); if (!p || !Number.isFinite(p[0])) return;
    const b = document.createElement('div'); b.className = 'geo-burst'; b.setAttribute('aria-hidden', 'true'); b.style.left = p[0] + 'px'; b.style.top = p[1] + 'px';
    b.append(svg('svg', { viewBox: '-14 -14 28 28' }, svg('circle', { r: 12 }), svg('path', { d: 'M0-10 8.66 5H-8.66ZM0 10 8.66-5H-8.66Z' }), svg('path', { class: 'geo-burst-in', d: 'M0-10V10M-8.66-5 8.66 5M-8.66 5 8.66-5' })));
    ctx.el.append(b); setTimeout(() => b.remove(), 1500);
  }
  function ring(share, text) { // a round gauge, 0..1
    const c = 2 * Math.PI * 36, s = Math.max(0, Math.min(1, share || 0));
    const el = svg('svg', { viewBox: '-42 -42 84 84', class: 'geo-ring', role: 'img', 'aria-label': text || Math.round(s * 100) + ' percent' }, svg('circle', { r: 36, class: 'geo-ring-0' }), svg('circle', { r: 36, class: 'geo-ring-1', 'stroke-dasharray': `${(c * s).toFixed(2)} ${c.toFixed(2)}`, transform: 'rotate(-90)' }));
    const t = svg('text', { y: 7, 'text-anchor': 'middle' }); t.textContent = Math.round(s * 100) + '%'; el.append(t); return el;
  }
  function week(h) { // the last seven days of the daily challenge, today on the right
    const days = store.get('daily.days', {}), L = window.GeoLogic, out = [];
    for (let d = 6; d >= 0; d--) { const x = new Date(); x.setDate(x.getDate() - d); const day = days[L.dayKey(x)]; out.push(h('i', { class: (day && day.done ? 'geo-on' : '') + (d ? '' : ' geo-today') })); }
    return h('span', { class: 'geo-week', role: 'img', 'aria-label': `Daily challenge done on ${out.filter((e) => e.classList.contains('geo-on')).length} of the last 7 days` }, ...out);
  }

  // ---------- the custom game ----------
  const LEVELS = { set: null, easy: [1, 2], medium: [2, 3], hard: [3, 4], expert: [4, 5] }, LEVEL_T = { set: 'My levels', easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };
  const KINDS = [['name', 'Name'], ['photo', 'Photo'], ['flag', 'Flag'], ['year', 'Year too']], ROUNDS = [5, 10, 15, 20, 30], SECS = [0, 10, 20, 30, 60], NO_PHOTO = ['flags', 'countries', 'states'];
  const custom = {
    norm(c) {
      c = plain(c) ? c : {}; const k = plain(c.kinds) ? c.kinds : { name: 1, photo: 1, year: 1 };
      const out = { n: Math.min(50, Math.max(1, Math.round(+c.n) || 10)), secs: SECS.includes(+c.secs) ? +c.secs : 0, kinds: { name: k.name ? 1 : 0, photo: k.photo ? 1 : 0, flag: k.flag ? 1 : 0, year: k.year ? 1 : 0 }, level: own(LEVELS, c.level) ? c.level : 'set', hints: c.hints !== false };
      if (!out.kinds.name && !out.kinds.photo && !out.kinds.flag && !out.kinds.year) out.kinds.name = 1;
      return out;
    },
    last: () => custom.norm(get('custom', null)),
    save: (c) => set('custom', custom.norm(c)),
    // kept games: an object by a made-up key, never a list (two windows saving at once would double a list)
    // what is stored may be anything (an old version, a hand edit, a merge gone wrong): only whole records with a name count, the rest is dropped at the next save
    stored() { const all = get('presets', null), out = {}; if (plain(all)) for (const id of Object.keys(all)) { const p = all[id]; if (plain(p) && typeof p.name === 'string' && p.name.trim()) out[id] = p; } return out; },
    presets: () => Object.entries(custom.stored()).map(([id, p]) => ({ id, name: p.name.trim().slice(0, 24), at: +p.at || 0, c: custom.norm(p) })).sort((a, b) => a.at - b.at),
    keep(name, c) { const all = custom.stored(), id = 'p' + Date.now().toString(36); all[id] = Object.assign(custom.norm(c), { name: String(name).trim().slice(0, 24), at: Date.now() }); set('presets', all); return id; },
    drop(id) { const all = custom.stored(); delete all[id]; set('presets', all); },
    say(c) { const k = KINDS.filter(([id]) => c.kinds[id]).map(([, t]) => t.toLowerCase()); return [`${c.n} round${c.n === 1 ? '' : 's'}`, c.secs ? `${c.secs} seconds each` : 'no clock', k.join(' + '), c.level !== 'set' && own(LEVEL_T, c.level) ? LEVEL_T[c.level].toLowerCase() : '', c.hints ? '' : 'no hints'].filter(Boolean).join(', '); },
    sig: (c) => `c${c.n}t${c.secs}${c.level}${c.hints ? 'h' : ''}${KINDS.map(([id]) => (c.kinds[id] ? id[0] : '')).join('')}`,
    // what a place would be asked as in this game: 'flag' | 'photo' | 'name' | null (not in this game). r = a number 0..1
    kind(it, c, r) {
      if (it.cat === 'flags') return c.kinds.flag && it.pic ? 'flag' : null;
      const pic = !!it.pic && !NO_PHOTO.includes(it.cat), dated = it.cat === 'history' && Number.isFinite(it.year);
      if (pic && c.kinds.photo && (!c.kinds.name || r < 0.5)) return 'photo';
      return c.kinds.name || (c.kinds.year && dated) ? 'name' : null;
    },
    pool(ctx, c) { const f = ctx.filters, cats = Object.assign({}, f.cats); if (c.kinds.flag) cats.flags = 1; return ctx.poolWith({ cats, levels: (own(LEVELS, c.level) && LEVELS[c.level]) || f.levels }).filter((it) => custom.kind(it, c, 0)); },
  };

  function builder(ctx, changed) {
    const { h, btn, icon, toggle } = GEO.ui; let c = custom.last(), open = false, naming = false, picked = null;
    const box = h('section', { class: 'geo-card geo-build' });
    const chips = (label, list, on, pick, act) => h('div', { class: 'geo-opt' }, h('b', {}, label), h('div', { class: 'geo-chips', role: 'group', 'aria-label': label }, ...list.map(([v, t]) => h('button', { class: 'geo-chip', 'aria-pressed': String(!!on(v)), dataset: { act: act + '-' + v }, onclick: () => { pick(v); picked = null; custom.save(c); draw(); } }, t))));
    function draw() {
      const n = custom.pool(ctx, c).length, kept = custom.presets(), cur = kept.find((p) => p.id === picked);
      const name = h('input', { class: 'geo-input', type: 'text', maxlength: 24, placeholder: 'A name for this game', 'aria-label': 'A name for this game', autocomplete: 'off', enterkeyhint: 'done' });
      const keep = () => { const v = name.value.trim(); if (!v) return name.focus(); picked = custom.keep(v, c); naming = false; draw(); };
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); keep(); } });
      box.replaceChildren(...[
        h('div', { class: 'geo-build-t' }, h('h2', { class: 'geo-h' }, 'Custom game'), h('p', { class: 'geo-small', dataset: { act: 'custom-say' } }, cur ? `${cur.name}: ${custom.say(c)}` : custom.say(c))),
        kept.length ? h('div', { class: 'geo-chips', role: 'group', 'aria-label': 'Kept games' }, ...kept.map((p) => h('button', { class: 'geo-chip geo-kept', 'aria-pressed': String(p.id === picked), dataset: { act: 'preset' }, onclick: () => { picked = p.id; c = p.c; custom.save(c); draw(); } }, p.name))) : null,
        ...(open ? [
          chips('Rounds', ROUNDS.map((v) => [v, String(v)]), (v) => c.n === v, (v) => { c.n = v; }, 'rounds'),
          chips('Seconds a round', SECS.map((v) => [v, v ? String(v) : 'No clock']), (v) => c.secs === v, (v) => { c.secs = v; }, 'secs'),
          chips('What you are asked', KINDS, (v) => c.kinds[v], (v) => { c.kinds[v] = c.kinds[v] ? 0 : 1; c = custom.norm(c); }, 'kind'),
          chips('How hard', Object.entries(LEVEL_T), (v) => c.level === v, (v) => { c.level = v; }, 'level'),
          toggle('Hints', 'Up to three a round, each costs points', c.hints, (v) => { c.hints = v; picked = null; custom.save(c); draw(); }),
          naming ? h('div', { class: 'geo-opt' }, name, h('div', { class: 'geo-acts' }, btn('CANCEL', { onclick: () => { naming = false; draw(); } }), btn('KEEP IT', { main: true, act: 'preset-save', onclick: keep })))
            : h('div', { class: 'geo-acts wrap' }, cur ? btn(`Remove "${cur.name}"`, { cls: 'quiet', act: 'preset-drop', onclick: () => { custom.drop(cur.id); picked = null; draw(); } }) : kept.length < 6 ? btn('Keep this game', { cls: 'quiet', act: 'preset-keep', onclick: () => { naming = true; draw(); box.querySelector('input').focus(); } }) : null),
        ] : []),
        n ? null : h('p', { class: 'geo-note' }, 'Nothing matches this game. Change what you are asked or how hard, or turn on another category.'),
        h('div', { class: 'geo-acts' }, btn(open ? 'Close' : 'Change', { act: 'custom-open', onclick: () => { open = !open; naming = false; draw(); } }),
          btn(n ? `PLAY, ${n} place${n === 1 ? '' : 's'}` : 'PLAY', { main: true, icon: 'play', act: 'custom-play', disabled: !n, onclick: () => { custom.save(c); ctx.go('play', { mode: 'custom', custom: c, name: cur ? cur.name : '' }); } }))].filter(Boolean));
      if (changed) changed();
    }
    draw();
    return { el: box, draw };
  }

  // ---------- PERSONALISE ----------
  const mb = (n) => (n >= 1e6 ? Math.round(n / 1e6) + ' MB' : n >= 1e3 ? Math.round(n / 1e3) + ' KB' : '');
  const miniMap = (...over) => svg('svg', { viewBox: '0 0 300 120', preserveAspectRatio: 'xMidYMid slice', class: 'geo-demo-map' },
    svg('path', { class: 'geo-demo-land', d: 'M-5 44c14-8 30-4 44-12s20-22 40-20 22 14 40 12 26-16 48-12 20 20 40 22 34-14 54-10 28 10 44 8V125H-5ZM232 20c8-6 22-4 26 4s-10 12-20 10-12-8-6-14Z' }),
    svg('path', { class: 'geo-demo-sea', d: 'M120 70c14-6 34-4 44 6s2 22-14 24-34-2-38-12 0-14 8-18Z' }),
    svg('path', { class: 'geo-demo-edge', d: 'M62 30c-6 24 10 40 4 66M112 26c4 16-6 30 2 44M176 76c12 8 10 26 18 44M214 36c-8 18 6 30 0 52s8 24 6 34M-5 84c30-8 52 4 78 2M238 62c16 8 40 2 62 10' }), ...over);
  function pinShape(shape) { // the pin of the small preview
    const g = svg('g', { class: 'geo-demo-pin' });
    if (shape === 'dot') g.append(svg('circle', { r: 6, cy: 0 }), svg('circle', { r: 2, class: 'geo-demo-hole' }));
    else if (shape === 'cross') g.append(svg('path', { d: 'M0-11V-3M0 3V11M-11 0H-3M3 0H11', class: 'geo-demo-wire' }), svg('circle', { r: 1.4 }));
    else if (shape === 'flag') g.append(svg('path', { d: 'M0 0V-17', class: 'geo-demo-wire' }), svg('path', { d: 'M0-17 11-13.5 0-10Z' }));
    else if (shape === 'diamond') g.append(svg('path', { d: 'M0 0-6-9 0-18 6-9Z' }), svg('circle', { r: 2, cy: -9, class: 'geo-demo-hole' }));
    else g.append(svg('path', { d: 'M0 0C0 0-7-7.500-7-12.500A7 7 0 0 1 7-12.500C7-7.500 0 0 0 0Z' }), svg('circle', { r: 2.5, cy: -12.5, class: 'geo-demo-hole' }));
    return g;
  }
  GEO.screens.personalise = (ctx, args) => {
    const { h, btn, icon, toggle } = GEO.ui, L = window.GeoLogic, R = ctx.el;
    const body = h('div', { class: 'geo-pz' }), demo = h('div', { class: 'geo-demo', 'aria-hidden': 'true' }), opts = h('div', { class: 'geo-pz-o' });
    body.append(h('div', { class: 'geo-pz-d' }, demo), opts);
    const back = args.from === 'settings' ? 'settings' : ctx.last() === 'play' || ctx.last() === 'session' || ctx.last() === 'personalise' ? 'home' : ctx.last();
    ctx.page(body, { title: 'PERSONALISE', back, gear: false });
    const change = (k, v, swap) => { set(k, v); if (k === 'motion') set('calm', v === 'none'); if (swap && fx()) { R.classList.add('geo-swap'); setTimeout(() => R.classList.remove('geo-swap'), 450); } ctx.applyLook(); draw(); };
    const card = (title, sub, ...kids) => h('section', { class: 'geo-card' }, h('h2', { class: 'geo-h' }, title, sub ? h('small', {}, sub) : null), ...kids);
    const seg = (label, list, cur, pick, act) => h('div', { class: 'geo-seg geo-seg-w', role: 'group', 'aria-label': label }, ...list.map(([v, t]) => h('button', { 'aria-pressed': String(cur === v), dataset: { act: act + '-' + (v || 'std') }, onclick: () => pick(v) }, t)));
    let loading = null, off = [], shown = null; // shown = the style the map says it really draws
    // On the phone a photograph map streams from the laptop. The phone app offers to keep one (GeoMap.keeper): asked, never by itself
    let kept = {}, keepBusy = null, keepAsk = 0, keepShare = 0; // keepShare = how far the saving is, 0..1 (the row is drawn again while it runs, so the bar is found afresh each time)
    const keeper = () => { const K = mapG().keeper; return K && typeof K.info === 'function' && typeof K.keep === 'function' ? K : null; };
    async function askKept() { const K = keeper(), n = ++keepAsk; if (!K) return; const out = {}; for (const s of styles() || []) if (s.kind === 'picture') { try { out[s.id] = await K.info(s.id); } catch { out[s.id] = null; } } if (gone || n !== keepAsk) return; kept = out; draw(); }
    function keepRow(s) {
      const K = keeper(), k = s && s.kind === 'picture' && K ? kept[s.id] : null; if (!k) return null;
      const busy = keepBusy === s.id || k.busy, size = mb(k.bytes), bar = h('span', { class: 'geo-keep-bar', style: `--p:${Math.round((keepBusy === s.id ? Math.max(keepShare, k.share || 0) : k.share || 0) * 100)}%` }, h('i', {})), say = h('small', {}, busy ? 'Saving it on this phone. Keep this page open.' : k.kept ? `${s.name} is kept on this phone${size ? ' (' + size + ')' : ''}. It shows anywhere, laptop on or off.` : `${s.name} comes from your laptop while it is on. Kept on this phone${size ? ' (' + size + ')' : ''} it shows anywhere.`);
      const go = async () => { if (keepBusy) return; keepBusy = s.id; keepShare = k.share || 0; draw(); let ok = false; try { ok = await K.keep(s.id, (p) => { keepShare = Math.max(keepShare, +p || 0); const b = opts.querySelector('.geo-keep-bar'); if (b) b.style.setProperty('--p', Math.round(keepShare * 100) + '%'); }); } catch {} keepBusy = null; if (gone) return; if (!ok) ctx.toast('Not all of it could be saved. Try again near the laptop.'); askKept(); };
      const drop = async () => { if (!await ctx.ask(`Remove ${s.name} from this phone? It still shows while the laptop is on.`, 'REMOVE', 'KEEP IT')) return; try { await K.drop(s.id); } catch {} if (gone) return;
        // the pictures are gone from the phone: ask the map what it can still show. Laptop on = the same map, streamed; laptop off = the green one.
        // The choice itself stays saved, so the photographs are back by themselves when the laptop is.
        try { if (typeof mapG().forget === 'function') await Promise.race([Promise.resolve(mapG().forget(s.id)).catch(() => null), new Promise((d) => setTimeout(d, 12000))]); } catch {}
        const used = await mapStyle(s.id); if (gone) return; shown = used; if (used !== s.id) ctx.toast(`${s.name} is off this phone. It shows again when the laptop is on.`); ctx.applyLook(); draw(); askKept(); };
      return h('div', { class: 'geo-keep' + (busy ? ' geo-busy' : '') }, h('span', {}, h('b', {}, k.kept ? 'On this phone' : 'Keep it on this phone'), say, busy || (k.share > 0 && !k.kept) ? bar : null),
        busy ? null : k.kept ? btn('Remove', { cls: 'quiet', act: 'keep-drop', onclick: drop }) : btn(k.share > 0 ? 'Go on' : 'Keep', { act: 'keep-get', onclick: go }));
    }
    const shownStyle = () => { const l = styles(); if (!l) return 'classic'; const want = shown || get('mapStyle', '') || l[0].id; return (l.find((s) => s.id === want) || l[0]).id; };
    function drawDemo() {
      const unit = ctx.unit(), shape = pins().includes(get('pin', 'drop')) ? get('pin') : 'drop', cur = shownStyle(), tile = pictures(cur);
      const map = miniMap(svg('path', { class: 'geo-demo-fly geo-demo-case', d: 'M84 84Q150 20 222 62' }), svg('path', { class: 'geo-demo-fly', d: 'M84 84Q150 20 222 62' }), svg('g', { transform: 'translate(222 62)', class: 'geo-demo-ans' }, svg('circle', { r: 7 }), svg('circle', { r: 2.6 })),
        svg('g', { transform: 'translate(84 84)' }, pinShape(shape)));
      demo.replaceChildren(
        h('div', { class: 'geo-demo-hud' }, h('span', { class: 'geo-prog' }, h('i', { class: 'on' }), h('i', { class: 'on' }), h('i', { class: 'geo-nowstep' }), h('i', {}), h('i', {})), h('span', { class: 'geo-score' }, '8,410')),
        h('div', { class: 'geo-demo-m gmap' + (tile ? ' geo-pic' : ''), dataset: { gmapStyle: cur } }, tile ? h('img', { src: GEO.asset(tile), alt: '', onerror: (e) => { e.target.parentNode.classList.remove('geo-pic'); e.target.remove(); } }) : null, map, h('span', { class: 'geo-demo-pill' }, L.distText(212, unit))),
        h('div', { class: 'geo-demo-s' }, h('div', { class: 'geo-res-n good' }, h('div', {}, h('b', {}, L.distText(212, unit)), h('small', {}, 'away')), h('div', {}, h('b', {}, '4,120'), h('small', {}, 'points'))),
          h('p', { class: 'geo-fact' }, 'The Nile runs north through eleven countries to the sea.'), h('span', { class: 'geo-btn main geo-demo-b' }, 'NEXT')));
    }
    function draw() {
      const at = body.closest('.geo-page'), top = at ? at.scrollTop : 0;
      drawDemo();
      const list = styles(), curStyle = shownStyle(), here = ctx.phone ? 'phone' : 'device';
      const styleCard = (s) => {
        const tile = s.kind === 'picture' ? pictures(s.id) : null, can = s.kind !== 'picture' || !!tile, busy = loading === s.id, pic = typeof s.preview === 'string' && /^[\w/.-]+$/.test(s.preview) ? s.preview : tile; // the map's own small picture of the style, else its first tile, else my drawing
        return h('button', { class: 'geo-style', 'aria-pressed': String(s.id === curStyle), disabled: !can, dataset: { act: 'style-' + s.id }, onclick: () => pickStyle(s) },
          h('span', { class: 'geo-style-p gmap' + (pic ? ' geo-pic geo-shot' : ''), dataset: { gmapStyle: s.id } }, pic ? h('img', { src: GEO.asset(pic), alt: '', loading: 'lazy', onerror: (e) => { e.target.parentNode.classList.remove('geo-pic', 'geo-shot'); e.target.remove(); } }) : null, miniMap(), s.id === curStyle ? icon('check') : null),
          h('b', {}, s.name || s.id), h('small', {}, s.about || ''), h('small', { class: 'geo-style-n' }, busy ? 'Getting it ready...' : !can ? `Not on this ${here} yet` : s.kind === 'picture' ? ['Photograph', s.size ? mb(s.size) : ''].filter(Boolean).join(', ') : 'Drawn, sharp at every zoom'));
      };
      const shapes = pins();
      opts.replaceChildren(
        card('Map', list && list.length > 1 ? 'The green one is always there. Photograph maps are far larger.' : '', h('div', { class: 'geo-styles' }, ...(list || [{ id: 'classic', name: 'Classic green', about: 'The HYPERSPACE look: glowing coasts on dark green.' }]).map(styleCard)),
          keepRow((list || []).find((s) => s.id === curStyle)),
          toggle('Grid lines', 'The faint lines of latitude and longitude', mapOpts().grid, (v) => change('grid', v)),
          toggle('US state lines', 'The borders of the 50 states, with their names when you zoom in after an answer', mapOpts().states, (v) => change('states', v)),
          toggle('Names after the answer', 'Country names appear once you have answered, never while you guess', mapOpts().names, (v) => change('names', v)),
          h('div', { class: 'geo-row' }, h('b', {}, 'Distances in'), seg('Distances in', [['mi', 'Miles'], ['km', 'Kilometres']], ctx.unit(), (v) => change('unit', v), 'unit'))),
        card('Colours', '', h('div', { class: 'geo-themes' }, ...THEMES.map((t) => h('button', { class: 'geo-theme', 'aria-pressed': String((get('theme', '') || 'matrix') === t.id), dataset: { geoTheme: t.id, act: 'theme-' + t.id }, onclick: () => change('theme', t.id === 'matrix' ? '' : t.id, true) },
          h('span', { class: 'geo-theme-s' }, h('i', {}), h('i', {}), h('i', {}), h('i', {})), h('b', {}, t.name), h('small', {}, t.about))))),
        card('Pin', '', h('div', { class: 'geo-swatches gmap', role: 'group', 'aria-label': 'Pin colour', dataset: { gmapStyle: curStyle } }, ...PINCOLS.map(([v, t]) => h('button', { class: 'geo-swatch', 'aria-pressed': String(get('pinCol', '') === v), 'aria-label': v ? t : 'The map\'s own colour', title: v ? t : 'The map\'s own colour', dataset: { pincol: v || 'std', act: 'pincol-' + (v || 'amber') }, onclick: () => change('pinCol', v) }, h('i', {})))),
          shapes.length > 1 ? seg('Pin shape', shapes.map((s) => [s, SHAPES[s]]), shapes.includes(get('pin', 'drop')) ? get('pin', 'drop') : 'drop', (v) => change('pin', v), 'pin') : null),
        card('Text size', '', seg('Text size', TEXT, one(TEXT, get('text', 'm'), 'm'), (v) => change('text', v), 'text')),
        card('Motion', '', seg('Motion', [['full', 'Full'], ['less', 'Less'], ['none', 'None']], motion(), (v) => change('motion', v), 'motion'),
          h('p', { class: 'geo-small' }, { full: 'Scores count up, the line flies to the answer, the map glides.', less: 'The map glides. Nothing else moves.', none: 'Everything jumps straight to where it ends.' }[motion()])),
        h('div', { class: 'geo-acts' }, btn('Back to the standard look', { cls: 'quiet', act: 'look-reset', onclick: async () => { if (!await ctx.ask('Put colours, map, pin, text size and motion back to how they came?', 'YES', 'NO')) return; for (const k of LOOK_KEYS) set(k, undefined); shown = null; mapStyle(''); ctx.applyLook(); draw(); } })));
      if (at) at.scrollTop = top;
    }
    async function pickStyle(s) { // the map answers with the style it can really show here (LITE looks and old phones stay green)
      if (loading) return; const was = shownStyle(); set('mapStyle', s.id); loading = s.id; shown = null; draw();
      const used = await mapStyle(s.id); loading = null; if (gone) return;
      if (used !== s.id) { set('mapStyle', was === s.id ? '' : was); shown = null; ctx.toast(`${s.name} cannot be shown on this ${ctx.phone ? 'phone' : 'device'}, so the map stays as it was.`); } else shown = used;
      ctx.applyLook(); draw(); askKept();
    }
    let gone = false; off.push(() => { gone = true; });
    off.push(GEO.on('mapstyle', (e) => { if (!loading && e && e.id) { shown = e.id === e.asked ? e.id : shown; draw(); } }));
    off.push(GEO.on('saved', () => { if (!keepBusy) askKept(); }));
    draw();
    if (typeof mapG().styles === 'function') Promise.resolve(mapG().styles()).then(() => { if (!gone) { draw(); askKept(); } }).catch(() => {}); else askKept(); // sizes, and which pictures are here
    return { destroy() { off.forEach((f) => f()); }, back() { ctx.go(back); return true; } };
  };

  GEO.look = { THEMES, PINCOLS, TEXT, get, set, motion, fx, apply, mapOpts, mapStyle, styles, strip, countUp, fly, burst, ring, week, custom, builder };
})();
