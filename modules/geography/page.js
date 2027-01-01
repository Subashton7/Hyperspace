// GEOGRAPHY page: the frame round everything. One map lies underneath; a screen puts a bar on top of it, a panel under your
// thumb (a side panel on a wide window), or covers it with a page of buttons.
//   GeoPage.mount(el, { phone: bool }) -> { go(screen, args), back(), deep, resize(), destroy() }
//   For a host with its own Back: deep = back() has something to do here, moved() is called whenever that may have changed.
//   offline = { text, more } is shown in the settings; after a change the host calls GEO.emit('saved').
// The laptop app mounts itself into #view-geography the first time that tab is opened. The phone uses the same call.
// Screens live in GEO.screens: home and settings here, game/play in game.js, study/session/reviews/mymap in study.js,
// the time map in timemap.js. Each is a function (ctx, args) that may return { refresh, destroy, debug }.
(() => {
  const GEO = window.GEO, L = window.GeoLogic, store = GEO.store;
  GEO.screens = GEO.screens || {};

  // ---------- building blocks ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    if (tag === 'button' && !el.hasAttribute('type')) el.type = 'button';
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  // line icons, 24 x 24, drawn for this page
  const ICONS = {
    close: 'M6 6 18 18M18 6 6 18', back: 'M14.5 5 7.5 12l7 7', check: 'M5 12.5 10 17.5 19.5 7', gear: 'M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8ZM12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1',
    home: 'M4 11 12 4.5 20 11M6 9.8V19.5h12V9.8M10 19.5v-5h4v5', game: 'M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11ZM12 7.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8Z', study: 'M12 6.5C10 5 7 4.5 3.5 4.8v13c3.5-.3 6.500.200 8.500 1.700 2-1.500 5-2 8.500-1.700v-13C17 4.500 14 5 12 6.500ZM12 6.500v13',
    time: 'M6.500 3.500h11M6.500 20.500h11M7.500 3.500c0 4.500 4.500 5.500 4.500 8.500s-4.500 4-4.500 8.500M16.500 3.500c0 4.500-4.500 5.500-4.500 8.500s4.500 4 4.500 8.500', mymap: 'M3.500 6.500 9 4l6 2.500L20.500 4v13.500L15 20l-6-2.500L3.500 20ZM9 4v13.500M15 6.500V20', book: 'M5 4.500h11.500a2 2 0 0 1 2 2v13H7a2 2 0 0 1-2-2ZM5 17.500a2 2 0 0 1 2-2h11.500M9 8.500h6',
    bulb: 'M9 17.500h6M10 20.500h4M12 3.500a6 6 0 0 0-3.500 10.900c.5.500.8 1.200.8 1.900v1.200h5.400v-1.200c0-.7.3-1.400.8-1.900A6 6 0 0 0 12 3.500Z', flame: 'M12 3c.5 3.500 5 5.500 5 10.500a5 5 0 0 1-10 0c0-2 1-3.300 2-4.300.2 1.500.8 2.300 1.600 2.800C10.500 9 11 5.500 12 3Z', share: 'M12 15V4M8 7.500 12 3.500l4 4M5.500 12v7.500h13V12',
    clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16ZM12 7.500V12l3 2', twins: 'M9 6.500a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11ZM15 6.500a5.500 5.500 0 1 1 0 11 5.500 5.500 0 0 1 0-11Z', list: 'M8.500 6.500H20M8.500 12H20M8.500 17.500H20M4 6.500h.8M4 12h.8M4 17.500h.8', keys: 'M3.500 7h17v10h-17ZM7 10.500h.5M10.300 10.500h.5M13.500 10.500h.5M16.700 10.500h.5M8 13.800h8', pen: 'M5 19l1-4L16 5l3 3L9 18ZM14 7l3 3',
    look: 'M4 7h10M18 7h2M4 12h3M11 12h9M4 17h11M19 17h1M16 5v4M9 10v4M17 15v4', play: 'M8 5.500v13l10.500-6.500Z', target: 'M12 4.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 2v3M12 19v3M2 12h3M19 12h3',
    'cat-countries': 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17ZM3.500 12h17M12 3.500c-5 5-5 12 0 17M12 3.500c5 5 5 12 0 17', 'cat-capitals': 'M12 4l2.400 5.200 5.600.600-4.200 3.800 1.200 5.600-5-2.900-5 2.900 1.200-5.600L4 9.800l5.600-.600Z', 'cat-states': 'M4 6.500h16v11H4ZM4 12h9.500M10 6.500V12M13.500 12v5.500M16 6.500v11', 'cat-flags': 'M6 21V4M6 5c4-2 7 2 12 0v8.500c-5 2-8-2-12 0', 'cat-cities': 'M4 20V10h5v10M9 20V5h6v15M15 20v-8h5v8M3 20h18M11.500 8.500h1M11.500 12h1',
    'cat-landmarks': 'M5 20V10a7 7 0 0 1 14 0v10M9 20v-9a3 3 0 0 1 6 0v9M3.500 20h17', 'cat-nature': 'M3 19 9.500 7l4 7 2-3L21 19ZM7.700 10.300l1.800 1.500 1.900-1.500', 'cat-history': 'M6 4.500h10a2 2 0 0 1 2 2V17M6 4.500a2 2 0 0 0-2 2V8h4M8 6.500V18a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1H12v1a2 2 0 0 1-2 2M11 9h4M11 12.500h4', 'cat-sacred': 'M12 3v3M5.500 5.500l2 2M18.500 5.500l-2 2M6 20v-6a6 6 0 0 1 12 0v6ZM10 20v-4a2 2 0 0 1 4 0v4', 'cat-lost': 'M5 5h14M6.500 5v3h11V5M8 8v7l1.500 1.500L8 18M12 8v12M16 8v4l-1.500 2 1.500 2v4M4 20h16', 'cat-music': 'M4 12h1.500l1.500-5 2.500 11L12 4l2.500 15 2-10 1.500 3H20',
  };
  function icon(name) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'geo-i'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICONS[name] || ICONS['cat-countries']); s.append(p); return s;
  }
  function btn(text, o) { o = o || {}; return h('button', { class: 'geo-btn' + (o.main ? ' main' : '') + (o.cls ? ' ' + o.cls : ''), disabled: o.disabled, 'aria-label': o.label, title: o.label, dataset: o.act ? { act: o.act } : {}, onclick: o.onclick }, o.icon ? icon(o.icon) : null, text || null); }
  function toggle(label, sub, on, fn) {
    const b = h('button', { class: 'geo-toggle', role: 'switch', 'aria-checked': String(!!on), onclick: () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); fn(v); } }, h('span', {}, h('b', {}, label), sub ? h('small', {}, sub) : null), h('i', {}));
    return b;
  }
  GEO.ui = { h, icon, btn, toggle };

  const ERA = { 'egypt-meso': ['Egypt, Mesopotamia', -3400, -30], bible: ['Jerusalem, Bible lands', -2000, 135], greece: ['Greece', -1600, -146], rome: ['Rome', -753, 476], asia: ['Asia', -3300, 1857], silkroad: ['Silk Road', -200, 1450], medieval: ['Medieval', 476, 1453], americas: ['Americas', -1500, 1572], exploration: ['Exploration', 1400, 1800], worldwars: ['World wars', 1914, 1945], coldwar: ['Cold War', 1945, 1991] };
  const eraList = () => GEO.ERAS.map((id) => { const f = GEO.get('eras/' + id), d = ERA[id] || [id]; return { id, label: d[0], from: f && Number.isFinite(f.from) ? f.from : d[1], to: f && Number.isFinite(f.to) ? f.to : d[2] }; });
  const LEVEL = ['', 'Starter', 'Easy', 'Medium', 'Hard', 'Expert'];
  const TABS = [['home', 'home', 'HOME'], ['game', 'game', 'GAME'], ['study', 'study', 'STUDY'], ['timemap', 'time', 'TIME MAP'], ['mymap', 'mymap', 'MY MAP']];

  // ===================================================== the frame =====================================================
  function mount(el, options) {
    const o = options || {}; let dead = false;
    el.textContent = ''; el.classList.add('geo-host');
    const R = h('div', { class: 'geo' + (o.phone ? ' phone' : '') });
    const stageEl = h('div', { class: 'geo-map' }), hudEl = h('div', { class: 'geo-hud' }), sheetEl = h('section', { class: 'geo-sheet', 'aria-label': 'Answer' }), pageEl = h('div', { class: 'geo-page' }), subEl = h('div', { class: 'geo-sub' }), navEl = h('nav', { class: 'geo-nav', 'aria-label': 'Geography' }), toastEl = h('div', { class: 'geo-toast', role: 'status' });
    const mapsEl = h('div', { class: 'geo-maps', hidden: true }), shut = () => { mapsEl.hidden = true; mapsEl.replaceChildren(); };
    const zoomEl = h('div', { class: 'geo-zoomer' }, btn('', { icon: 'mymap', label: 'Choose the map: green, satellite, terrain, night, atlas', act: 'maps', onclick: () => { if (!mapsEl.hidden) return shut(); mapsEl.replaceChildren(h('b', {}, 'Choose your map'), GEO.look.strip(ctx, shut)); mapsEl.hidden = false; } }), btn('+', { label: 'Zoom in', act: 'zoom-in', onclick: () => ctx.map.zoomBy(1.9, 220) }), btn('−', { label: 'Zoom out', act: 'zoom-out', onclick: () => ctx.map.zoomBy(1 / 1.9, 220) }));
    R.append(stageEl, zoomEl, mapsEl, hudEl, sheetEl, pageEl, subEl, navEl, toastEl); el.append(R);

    const ctx = { el: R, phone: !!o.phone, items: [], byId: new Map(), onTap: null, onKey: null, ready: false };
    ctx.dispute = (lon, lat) => { const d = ctx.map && ctx.map.at && (ctx.map.at(lon, lat) || {}).disputed; if (d && d.name) GEO.emit('info', { dispute: d }); return !!(d && d.name); }; // a border nobody agrees on: what the argument is
    // what is under a pin, in words, and the row that says so
    let cities = null, land = null;
    ctx.landed = (lon, lat) => {
      if (!cities || cities.n !== ctx.items.length) { cities = ctx.items.filter((it) => it.cat === 'capitals' || it.cat === 'cities'); cities.n = ctx.items.length; }
      if (!land) { const w = GEO.get('world'), l = w && w.topo && w.topo.objects.countries; land = l ? l.geometries.filter((g) => g.id != null && g.properties && g.properties.n).map((g) => ['c:' + g.id, g.properties.n]) : null; }
      try { return L.landed(lon, lat, ctx.map.at(lon, lat), cities, land || [], ctx.unit()); } catch (e) { console.error('landed', e); return null; }
    };
    ctx.landedRow = (l) => (l ? h('p', { class: 'geo-landed' }, icon('game'), h('span', {}, h('b', {}, 'You pinned '), l.text)) : null);
    ctx.filters = (() => { const f = store.get('filters', null) || {}, d = L.FILTERS; return { cats: Object.assign({}, f.cats || d.cats), regions: f.regions || [], levels: f.levels || d.levels.slice(), eras: f.eras || [] }; })();
    ctx.pool = () => L.filterItems(ctx.items, ctx.filters, eraList());
    ctx.unit = () => store.get('set.unit', 'mi'); ctx.offline = o.offline || null;
    ctx.moved = () => { if (o.moved && !dead) setTimeout(() => { if (!dead) o.moved(); }, 0); };
    const Look = GEO.look, calm = () => Look.motion() === 'none';
    const applyCalm = () => { Look.apply(R); if (real) { call('base', { grid: Look.mapOpts().grid, states: Look.mapOpts().states }); call('refresh'); } }; // every saved choice, at once
    ctx.poolWith = (over) => L.filterItems(ctx.items, Object.assign({}, ctx.filters, over), eraList());
    ctx.names = (on) => ctx.map.labels(!!on && Look.mapOpts().names); // country names, where he wants them
    ctx.narrow = () => !R.classList.contains('wide');

    // ---------- the map: one for all screens, made when first needed ----------
    let real = null;
    const call = (name, ...a) => { if (real && typeof real[name] === 'function') { try { return real[name](...a); } catch (e) { console.error('map', name, e); } } };
    ctx.map = {
      fit: (b, ms) => call('fit', b, calm() ? 0 : ms), setView: (v) => call('setView', calm() ? Object.assign({}, v, { ms: 0 }) : v), setGlobe: (on) => call('setGlobe', !!on), spin: (v) => call('spin', calm() ? 0 : v),
      labels: (on) => call('labels', on), pin: (id, p) => call('pin', id, p), markers: (id, l, fn) => call('markers', id, l, fn), line: (id, l, x) => call('line', id, l, x), glow: (g) => call('glow', g), pad: (p) => call('pad', p), zoomBy: (f, ms) => call('zoomBy', f, calm() ? 0 : ms), getView: () => call('getView'), at: (a, b) => call('at', a, b), resize: () => call('resize'), toScreen: (a, b) => call('toScreen', a, b),
    };
    function needMap() {
      if (real || !window.GeoMap) return;
      Look.mapStyle(Look.get('mapStyle', ''));
      try { real = window.GeoMap.create(stageEl, { globe: false, onTap: (lon, lat) => { if (ctx.onTap && !reader.isOpen) ctx.onTap(lon, lat); } }); } catch (e) { console.error('map', e); }
      call('base', { grid: Look.mapOpts().grid, states: Look.mapOpts().states });
    }

    // ---------- bar, panel, page ----------
    let todo = [], queued = false, open = { w: 1, h: 1 };
    // 'see' = the map shows behind a page (home). A theme may colour the space round the globe there and only there, so the map reads its colours again
    function see(on) { const was = R.classList.contains('see'); R.classList.toggle('see', on); if (was !== on && R.dataset.geoTheme && real) call('refresh'); }
    function layout() { // tell the map which part of it is covered, then run what waited for that
      queued = false; if (dead) return;
      const W = R.clientWidth, H = R.clientHeight, seen = R.dataset.mode === 'stage', top = seen ? hudEl.offsetHeight : 0, side = !ctx.narrow();
      const s = sheetEl.offsetHeight, nav = navEl.hidden || side ? 0 : navEl.offsetHeight;
      R.style.setProperty('--under', (side ? 0 : s + nav) + 'px');
      const p = { top: Math.min(top, H * 0.45), right: 8, bottom: !side ? Math.min(s + nav, H * 0.62) : s < H * 0.3 ? s + 24 : 12, left: side && s >= H * 0.3 ? Math.min(sheetEl.offsetWidth + 24, W * 0.5) : 8 };
      open = { w: Math.max(1, W - p.left - p.right), h: Math.max(1, H - p.top - p.bottom) };
      ctx.map.pad(seen ? p : { top: R.classList.contains('see') ? (side ? 84 : 52) : 0, right: 0, bottom: R.classList.contains('see') ? homeCover(H) : 0, left: 0 });
      const l = todo; todo = []; for (const f of l) f();
    }
    const homeCover = (H) => { const b = pageEl.querySelector('.geo-home'); return b ? Math.min(H * 0.7, H - (b.getBoundingClientRect().top - R.getBoundingClientRect().top)) : 0; }; // home: keep the globe above the buttons
    function soon() { if (queued) return; queued = true; let ran = false; const go = () => { if (!ran) { ran = true; layout(); } }; requestAnimationFrame(go); setTimeout(go, 80); }
    ctx.afterSheet = (f) => { todo.push(f); soon(); };
    // Where a question starts. box = [west, south, east, north]. A wide box on an upright phone would be a thin strip of map, so
    // there the view is as tall as the space allows and you pan sideways; at = the longitude to start from.
    ctx.frame = (box, ms, at) => {
      const tall = open.h / open.w, lat = box[3] - box[1];
      if (!ctx.narrow() || tall < 0.75 || box[2] - box[0] <= 132 / tall) return ctx.map.fit([[box[0], box[1]], [box[2], box[3]]], ms);
      const half = lat / tall / 2, mid = (box[0] + box[2]) / 2, c = half * 2 >= box[2] - box[0] ? mid : Math.min(box[2] - half, Math.max(box[0] + half, Number.isFinite(at) ? at : mid));
      ctx.map.fit([[c - 1, box[1]], [c + 1, box[3]]], ms);
    };
    ctx.hud = (...kids) => { hudEl.replaceChildren(...kids); soon(); };
    ctx.sheet = (kid) => { sheetEl.replaceChildren(kid); sheetEl.hidden = !kid; soon(); };
    const showNav = (tab) => { navEl.hidden = !tab; navEl.replaceChildren(...(tab ? TABS.map(([id, ic, t]) => h('button', { 'aria-current': id === tab ? 'page' : null, dataset: { tab: id }, onclick: () => go(id) }, icon(ic), h('span', {}, t))) : [])); };
    ctx.stage = (x) => { R.dataset.mode = 'stage'; pageEl.replaceChildren(); sheetEl.hidden = false; needMap(); showNav(x && x.tab); soon(); };
    ctx.page = (body, x) => {
      R.dataset.mode = 'page'; see(!!x.see); hudEl.replaceChildren(); sheetEl.replaceChildren(); showNav(x.back ? null : x.tab);
      pageEl.replaceChildren(h('header', { class: 'geo-bar' }, x.back ? btn('', { icon: 'back', cls: 'geo-ic', label: 'Back', onclick: () => go(x.back) }) : null, h('h1', { class: 'geo-bar-t' }, x.title), x.look ? btn('', { icon: 'look', cls: 'geo-ic', label: 'Personalise: colours, map, pin, text size', act: 'personalise', onclick: () => go('personalise') }) : null, x.gear === false ? null : btn('', { icon: 'gear', cls: 'geo-ic', label: 'Settings', act: 'settings', onclick: () => go('settings') })), h('div', { class: 'geo-page-b' }, body));
      pageEl.scrollTop = 0; soon(); // (one box for every page: never open one half way down)
    };

    // ---------- moving between screens ----------
    let cur = null, curName = '', last = 'home';
    function go(name, args) {
      if (dead) return; if (!GEO.screens[name]) name = 'home'; shut();
      if (cur && cur.destroy) { try { cur.destroy(); } catch (e) { console.error(e); } }
      reader.close(); closeAsk(false); todo = []; pickers = []; ctx.onTap = null; ctx.onKey = null; subEl.replaceChildren(); see(false);
      if (curName !== name && curName !== 'settings' && curName !== 'personalise') last = curName || 'home';
      curName = name; R.dataset.screen = name; cur = null;
      try { cur = GEO.screens[name](ctx, args || {}) || {}; } catch (e) { console.error('screen', name, e); cur = {}; if (name !== 'home') { ctx.toast('That screen could not open.'); go('home'); } }
      ctx.moved();
    }
    ctx.go = go; ctx.last = () => last; ctx.sub = () => { R.dataset.mode = 'sub'; showNav(null); pageEl.replaceChildren(); hudEl.replaceChildren(); sheetEl.replaceChildren(); return subEl; };
    ctx.calm = calm; ctx.applyCalm = ctx.applyLook = applyCalm;
    ctx.leave = async (text, to) => { if (!text || await ctx.ask(text, 'LEAVE', 'STAY')) go(to); };

    // ---------- small pop-overs inside the page ----------
    let toastT = 0; ctx.toast = (t) => { toastEl.textContent = t; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 3200); };
    let askBox = null, askDone = null;
    function closeAsk(v) { if (!askBox) return false; askBox.remove(); askBox = null; ctx.moved(); const d = askDone; askDone = null; if (d) d(v); return true; }
    function over(...kids) { closeAsk(false); ctx.moved(); askBox = h('div', { class: 'geo-over', onclick: (e) => { if (e.target === askBox) closeAsk(false); } }, h('div', { class: 'geo-dialog', role: 'dialog', 'aria-modal': 'true' }, ...kids)); askBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeAsk(false); } }); R.append(askBox); const b = askBox.querySelector('button'); if (b) b.focus({ preventScroll: true }); return new Promise((d) => { askDone = d; }); }
    ctx.ask = (text, yes, no) => over(h('p', {}, text), h('div', { class: 'geo-acts' }, btn(no || 'CANCEL', { act: 'no', onclick: () => closeAsk(false) }), btn(yes, { main: true, act: 'yes', onclick: () => closeAsk(true) })));
    ctx.tell = (text) => over(h('p', {}, text), h('div', { class: 'geo-acts' }, btn('OK', { main: true, act: 'ok', onclick: () => closeAsk(true) })));
    ctx.zoomPic = (src, alt) => over(h('img', { src, alt, class: 'geo-zoom' }), h('div', { class: 'geo-acts' }, btn('CLOSE', { main: true, onclick: () => closeAsk(false) })));
    ctx.share = async (text) => {
      if (o.phone && navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(text); ctx.toast('Copied. Paste it anywhere.'); } catch {
        const area = h('textarea', { class: 'geo-input', rows: 4, readonly: true }); area.value = text;
        over(h('p', {}, 'Copy this:'), area, h('div', { class: 'geo-acts' }, btn('CLOSE', { main: true, onclick: () => closeAsk(false) }))); area.focus(); area.select();
      }
    };

    // ---------- the switches shared by game and study ----------
    ctx.picker = ({ onChange }) => {
      const box = h('div', { class: 'geo-pick' }), f = ctx.filters;
      const save = () => { store.set('filters', f); draw(); onChange(); };
      const flip = (list, v) => { const i = list.indexOf(v); if (i < 0) list.push(v); else list.splice(i, 1); save(); };
      let open = false;
      const chip = (label, on, fn, extra) => h('button', { class: 'geo-chip', 'aria-pressed': String(!!on), onclick: fn, dataset: extra && extra.data || {} }, extra && extra.icon ? icon(extra.icon) : null, label, extra && extra.n !== undefined ? h('small', {}, extra.n) : null);
      function draw() {
        const count = new Map(); for (const it of L.filterItems(ctx.items, Object.assign({}, f, { cats: new Proxy({}, { get: () => 1 }) }), eraList())) count.set(it.cat, (count.get(it.cat) || 0) + 1);
        const have = GEO.CATS.filter((c) => ctx.items.some((it) => it.cat === c.id)), regs = GEO.REGIONS.filter((r) => r !== 'World' && ctx.items.some((it) => it.region === r && f.cats[it.cat]));
        const eras = have.some((c) => L.HISTORIC.includes(c.id) && f.cats[c.id]);
        const say = [f.regions.length ? f.regions.join(', ') : 'whole world', f.levels.length && f.levels.length < 5 ? f.levels.slice().sort().map((l) => LEVEL[l].toLowerCase()).join(', ') : 'all levels', f.eras.length && eras ? f.eras.map((e) => (ERA[e] || [e])[0]).join(', ') : ''].filter(Boolean).join(' · ');
        const allOn = have.every((c) => f.cats[c.id]);
        box.replaceChildren(
          h('div', { class: 'geo-chips' }, ...have.map((c) => chip(c.label, f.cats[c.id], () => { f.cats[c.id] = f.cats[c.id] ? 0 : 1; save(); }, { icon: 'cat-' + c.id, n: count.get(c.id) || 0, data: { cat: c.id } })),
            have.length > 1 ? h('button', { class: 'geo-chip quiet', onclick: () => { for (const c of have) f.cats[c.id] = allOn ? 0 : 1; save(); } }, allOn ? 'None' : 'All') : null),
          h('button', { class: 'geo-more', 'aria-expanded': String(open), dataset: { act: 'filters' }, onclick: () => { open = !open; draw(); } }, h('span', {}, say), h('b', {}, open ? 'Close' : 'Change')),
          ...(open ? [group('Region', regs.map((r) => chip(r, f.regions.includes(r), () => flip(f.regions, r), { data: { region: r } })), 'None lit = the whole world'),
            group('Level', [1, 2, 3, 4, 5].map((l) => chip(LEVEL[l], f.levels.includes(l), () => flip(f.levels, l), { data: { level: l } })), 'None lit = every level'),
            eras ? group('Era, for history places', eraList().map((e) => chip(e.label, f.eras.includes(e.id), () => flip(f.eras, e.id), { data: { era: e.id } })), 'None lit = every era') : null].filter(Boolean) : []));
        if (!have.length) box.replaceChildren(h('p', { class: 'geo-note' }, ctx.ready ? 'No places are on this device yet.' : 'Loading the places...'));
      }
      const group = (t, kids, sub) => h('div', { class: 'geo-group' }, h('h3', {}, t, h('small', {}, sub)), h('div', { class: 'geo-chips' }, ...kids));
      draw(); pickers.push(draw);
      return { el: box, draw };
    };
    let pickers = [];

    // ---------- a place, told the same way everywhere ----------
    ctx.placeCard = (it, x) => {
      x = x || {}; const tips = (it.tips || []).filter((t) => t && t.t), K = window.GeoInfo.KIND, f = document.createDocumentFragment();
      const line = [it.cat === 'sacred' && it.sub ? it.sub : '', it.region !== 'World' ? it.region : '', Number.isFinite(it.year) && !x.noYear ? L.yearSpan(it.year, it.yearTo) : ''].filter(Boolean).join(' · ');
      const mine = () => store.get('tips', {})[it.id] || '';
      if (it.pic) f.append(window.GeoInfo.figure(h, it.pic, it.picAlt || it.name, it.picCredit));
      f.append(h('p', { class: 'geo-when' }, line, window.GeoInfo.badge(h, it.status)));
      if (it.fact) f.append(h('p', { class: 'geo-fact' }, it.fact));
      if (it.note && it.status && it.status !== 'certain') f.append(h('p', { class: 'geo-note' }, it.note));
      if (x.tip && (tips.length || mine())) f.append(h('ul', { class: 'geo-tips' }, mine() && !x.own ? h('li', {}, h('b', {}, 'My tip'), h('span', {}, mine())) : null, ...(x.short ? tips.slice(0, 2) : tips).map((t) => h('li', {}, h('b', {}, K[t.k] || 'Tip'), h('span', {}, t.t)))));
      if (x.own) {
        const own = h('div', { class: 'geo-own' });
        const show = () => own.replaceChildren(mine() ? h('p', {}, h('b', {}, 'My tip'), ' ', mine()) : '', btn(mine() ? 'Change my tip' : 'Write my own tip', { icon: 'pen', cls: 'quiet', act: 'own-tip', onclick: edit }));
        const edit = () => { const a = h('textarea', { class: 'geo-input', rows: 2, maxlength: 240, placeholder: 'What will make you remember it?', 'aria-label': 'My tip' }); a.value = mine(); own.replaceChildren(a, h('div', { class: 'geo-acts' }, btn('CANCEL', { onclick: show }), btn('SAVE', { main: true, act: 'save-tip', onclick: () => { const all = Object.assign({}, store.get('tips', {})), v = a.value.trim(); if (v) all[it.id] = v; else delete all[it.id]; store.set('tips', all); show(); } }))); a.focus(); };
        show(); f.append(own);
      }
      return h('div', { class: 'geo-place' }, f);
    };
    ctx.infoBtn = (it) => btn('i', { cls: 'geo-info', label: `More about ${it.name}`, act: 'info', onclick: () => GEO.emit('info', { item: it }) });
    ctx.openMarker = (m, group) => { const l = (group && group.length ? group : [m]).map((x) => x && (x.data || x)).filter((x) => x && x.id); if (l.length > 1) GEO.emit('info', { list: l }); else if (l.length) GEO.emit('info', { item: l[0] }); };

    const reader = window.GeoInfo.mount(ctx); ctx.reader = reader;

    // ---------- listening ----------
    const visible = () => !dead && R.isConnected && R.getClientRects().length > 0;
    // saving trouble, said once in plain words; the game goes on
    let toldFull = false; const here = o.phone ? 'phone' : 'device';
    const trouble = (kind) => {
      if (kind === 'over') { if (toldFull) ctx.toast('Saving works again.'); toldFull = false; return; }
      if (kind !== 'unreadable') { if (toldFull) return; toldFull = true; }
      ctx.tell({ unreadable: `Your saved progress could not be read, so this starts fresh. The old save was not deleted: a copy stays on this ${here}.`,
        full: `This ${here} has no room left to save your progress. You can keep playing, but what you do from now on is lost when you close the app, unless you free up some space.`,
        blocked: `This ${here} does not let the page save. You can keep playing, but your progress is lost when you close it.` }[kind]);
    };
    const offs = [GEO.on('trouble', trouble), GEO.on('info', (x) => { if (visible()) Promise.resolve(reader.open(x)).then(ctx.moved); }), GEO.on('timemap', async (x) => { if (!visible() || curName === 'timemap') return; if (cur && cur.busy && cur.busy() && !await ctx.ask('Leave this game? Its points are not kept.', 'LEAVE', 'STAY')) return; go('timemap', x); })];
    const key = (e) => {
      if (!visible() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return; const t = e.target;
      if (t && t !== document.body && !R.contains(t)) return;
      if (e.key === 'Escape') { if (closeAsk(false) || reader.close()) e.preventDefault(); return; }
      if (askBox || reader.isOpen || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== 'range')) return;
      if (ctx.onKey) ctx.onKey(e);
    };
    document.addEventListener('keydown', key);
    const size = () => { const W = R.clientWidth, H = R.clientHeight; if (!W || !H) return; R.classList.toggle('wide', W >= 860 || (W >= 640 && W > H * 1.35)); R.classList.toggle('short', H < 520); R.classList.toggle('low', H < 770); ctx.map.resize(); soon(); };
    const ro = new ResizeObserver(size); ro.observe(R); ro.observe(hudEl); ro.observe(sheetEl);

    // ---------- data ----------
    async function load() {
      await GEO.need(['world', 'daily']);
      await Promise.all(GEO.CATS.map(async (c) => { const got = await GEO.need(c.files); return c.files.map((f) => got[f]).filter(Boolean).flatMap((f) => L.clean(f.items, c.id)); })).then((lists) => {
        ctx.byId.clear(); for (const l of lists) for (const it of l) if (!ctx.byId.has(it.id)) ctx.byId.set(it.id, it);
        ctx.items = [...ctx.byId.values()]; ctx.twins = L.twins(ctx.items); if (GEO.study) GEO.study.link(ctx.items); ctx.ready = true;
      });
      if (dead) return; needMap();
      // the saved switches may all point at categories that are not here: light what there is
      if (ctx.items.length && !ctx.items.some((it) => ctx.filters.cats[it.cat])) for (const it of ctx.items) ctx.filters.cats[it.cat] = 1;
      pickers.forEach((d) => d()); R.dataset.ready = '1'; go(o.start && GEO.screens[o.start] ? o.start : 'home', o.args);
      if (store.unreadable) { store.told(); store.set('saved.fresh', L.dayKey()); trouble('unreadable'); } else if (!store.ok) trouble('full');
    }
    applyCalm(); size();
    ctx.page(h('p', { class: 'geo-note' }, 'Loading the world...'), { title: 'GEOGRAPHY', gear: false });
    const api = {
      go, resize: size, get screen() { return curName; }, debug: () => (cur && cur.debug ? cur.debug() : null), ctx,
      get deep() { return !!askBox || reader.isOpen || (!!curName && curName !== 'home'); },
      back() { if (closeAsk(false) || reader.back()) return true; if (curName === 'home' || !curName) return false; if (cur && cur.back && cur.back()) return true; if (curName === 'play') ctx.leave(cur && cur.busy && cur.busy() ? 'Leave this game? Its points are not kept.' : '', 'game'); else go({ session: 'study', reviews: 'study', personalise: last === 'settings' ? 'settings' : 'home' }[curName] || 'home'); return true; }, // true = handled
      destroy() { dead = true; if (cur && cur.destroy) cur.destroy(); reader.destroy(); offs.forEach((f) => f()); document.removeEventListener('keydown', key); ro.disconnect(); if (real && real.destroy) real.destroy(); store.flush(); el.textContent = ''; el.classList.remove('geo-host'); },
    };
    api.ready = load().catch((e) => { console.error('GEOGRAPHY', e); ctx.page(h('p', { class: 'geo-note' }, 'The map data could not be read. Close this tab and open it again.'), { title: 'GEOGRAPHY', gear: false }); });
    return api;
  }

  // ===================================================== home ========================================================
  GEO.screens.home = (ctx) => {
    const day = store.get('daily.days', {})[L.dayKey()], sk = store.get('daily.streak', null), streak = L.streakNow(sk), due = GEO.study ? GEO.study.due(ctx.items) : 0;
    const glow = {}; let solid = 0, started = 0;
    for (const it of GEO.study.one(ctx.items)) { const v = GEO.study.mastery(it.id); if (!v) continue; started++; if (v >= 0.8) solid++; if (it.cat === 'countries' && it.shape) glow[it.shape] = v; }
    const tile = (id, ic, t, s) => h('button', { class: 'geo-big home', dataset: { act: id }, onclick: () => ctx.go(id) }, icon(ic), h('span', { class: 'geo-big-t' }, t), h('span', { class: 'geo-big-s' }, s));
    const best = sk && sk.best > 1 && sk.best > streak ? `, best ${sk.best}` : '';
    ctx.page(h('div', { class: 'geo-home' },
      GEO.look.strip(ctx),
      h('button', { class: 'geo-day' + (day && day.done ? ' done' : ''), dataset: { act: 'daily' }, onclick: () => ctx.go('play', { mode: 'daily' }) }, icon('flame'), h('span', {}, h('b', {}, day && day.done ? `Daily done: ${L.num(day.total)}` : day && day.res && day.res.length ? 'Daily challenge, half way' : 'Daily challenge'), h('small', {}, streak ? `${streak} day${streak === 1 ? '' : 's'} in a row${best}` : '5 places, new every day')), GEO.look.week(h)),
      h('div', { class: 'geo-four' }, tile('game', 'game', 'GAME', 'Pin it, score by miles'), tile('study', 'study', 'STUDY', due ? `${due} waiting for you` : 'Learn it, keep it'), tile('timemap', 'time', 'TIME MAP', '3400 BC to today'), tile('mymap', 'mymap', 'MY MAP', started ? `${solid} solid, ${started} started` : 'Lights up as you learn')),
      h('button', { class: 'geo-day book', dataset: { act: 'textbook' }, onclick: () => GEO.emit('info', {}) }, icon('book'), h('span', {}, h('b', {}, 'Textbook'), h('small', {}, 'Pictures, charts and maps, era by era')), null)), { title: 'GEOGRAPHY', tab: 'home', see: true, look: true });
    ctx.map.labels(false); ctx.map.setGlobe(true); ctx.map.glow(glow); ctx.map.markers('mine', []);
    // The whole ball sits between the menu and the buttons, whatever the shape of the window: ask for less than the map allows
    // (it answers with 0.9 of "the whole globe fits"), then for exactly that. Again when the window changes.
    // A short window (a phone held sideways) has no such band: there the globe stays the large faint backdrop it was.
    const fitGlobe = (lon, lat) => { const m = ctx.map; if (ctx.el.classList.contains('short')) return m.setView({ lon, lat, zoom: 1, ms: 0 }); m.setView({ lon, lat, zoom: 1e-4, ms: 0 }); const z = (m.getView() || {}).zoom; if (z > 1e-4) m.setView({ zoom: z / 0.9, ms: 0 }); };
    let turning = true, box = [ctx.el.clientWidth, ctx.el.clientHeight];
    ctx.afterSheet(() => { fitGlobe(20, 18); ctx.map.spin(5); });
    const still = setTimeout(() => { turning = false; ctx.map.spin(0); }, 14000); // a short turn as a hello, then it rests and saves the battery
    const ro = new ResizeObserver(() => { const w = ctx.el.clientWidth, hh = ctx.el.clientHeight; if (!w || !hh || (w === box[0] && hh === box[1])) return; box = [w, hh]; ctx.afterSheet(() => { fitGlobe(); if (turning) ctx.map.spin(5); }); });
    ro.observe(ctx.el);
    return { destroy() { ro.disconnect(); clearTimeout(still); ctx.map.spin(0); ctx.map.setGlobe(false); ctx.map.glow({}); } };
  };

  // ===================================================== time map =====================================================
  GEO.screens.timemap = (ctx, args) => {
    const host = ctx.sub(), box = h('div', { class: 'geo-sub-in' }); host.append(box);
    const T = window.GeoTimeMap || window.GeoTime; let t = null;
    if (!T) { ctx.page(h('p', { class: 'geo-note' }, 'The time map is not on this device yet.'), { title: 'TIME MAP', tab: 'timemap' }); return {}; }
    t = T.mount(box, { phone: ctx.phone, year: args.year, lon: args.lon, lat: args.lat, onBack: () => ctx.go('home') });
    if (t.go && (args.journey || args.plan || args.antique)) t.go(args);
    return { destroy() { if (t && t.destroy) t.destroy(); }, back: () => !!(t && t.back && t.back()) }; // its own panels close first, if it offers that
  };

  // ===================================================== settings =====================================================
  GEO.screens.settings = (ctx) => {
    const seg = (label, opts, get, set) => { const box = h('div', { class: 'geo-seg', role: 'group', 'aria-label': label }), draw = () => box.replaceChildren(...opts.map(([v, t]) => h('button', { 'aria-pressed': String(get() === v), dataset: { val: v }, onclick: () => { set(v); draw(); } }, t))); draw(); return h('div', { class: 'geo-row' }, h('b', {}, label), box); };
    const num = () => store.get('set.newPerDay', 15), out = h('output', {}, num()), step = (d) => btn(d > 0 ? '+' : '−', { label: d > 0 ? 'More new places' : 'Fewer new places', onclick: () => { store.set('set.newPerDay', Math.min(50, Math.max(0, num() + d))); out.textContent = num(); } });
    const first = h('select', { class: 'geo-input', 'aria-label': 'Start with this region', onchange: (e) => store.set('set.first', e.target.value) }, ...window.GeoSRS.ORDER.filter((r) => r !== 'World').map((r) => h('option', { value: r }, r))); first.value = store.get('set.first', null) || 'North America';
    const size = () => store.get('set.study.size', 15), sizeOut = h('output', {}, size()), sizeStep = (d) => btn(d > 0 ? '+' : '−', { label: d > 0 ? 'More cards in a session' : 'Fewer cards in a session', onclick: () => { store.set('set.study.size', Math.min(40, Math.max(5, size() + d))); sizeOut.textContent = size(); } });
    const QT = [['pin', 'Pin on the map'], ['choice', 'Choose the name'], ['type', 'Type the name']], types = () => { const st = store.get('set.study.types', null), on = st && typeof st === 'object' && !Array.isArray(st) ? st : {}; return { pin: on.pin === 0 ? 0 : 1, choice: on.choice === 0 ? 0 : 1, type: on.type === 0 ? 0 : 1 }; }, typeBox = h('div', { class: 'geo-chips', role: 'group', 'aria-label': 'How reviews ask' });
    const drawTypes = () => typeBox.replaceChildren(...QT.map(([k, t]) => h('button', { class: 'geo-chip', 'aria-pressed': String(!!types()[k]), dataset: { act: 'qtype-' + k }, onclick: () => { const v = types(); v[k] = v[k] ? 0 : 1; if (!v.pin && !v.choice && !v.type) v.pin = 1; store.set('set.study.types', v); drawTypes(); } }, t))); drawTypes();
    const O = ctx.offline, line = h('b', { dataset: { act: 'saved' }, role: 'status' }), more = h('small', {}), bar = h('i', {});
    const say = () => { line.textContent = O.text; more.textContent = O.more || ''; bar.style.width = (O.share || 0) * 100 + '%'; bar.parentNode.hidden = !Number.isFinite(O.share); };
    const saved = O ? h('section', { class: 'geo-card' }, h('div', { class: 'geo-row' }, h('div', {}, line, more)), h('span', { class: 'geo-meter wide', 'aria-hidden': 'true' }, bar)) : null, off = O ? GEO.on('saved', say) : null; if (O) say();
    const creditsBox = h('div', {}), credits = h('details', { class: 'geo-src', ontoggle: async (e) => {
      if (!e.target.open || creditsBox.childElementCount) return; const l = await window.GeoInfo.loadCredits();
      creditsBox.append(l.length ? h('ul', {}, ...l.map((r) => { const u = [r.url, r.src, r.source, r.link].flat().find((x) => /^https?:\/\//.test(x || '')), t = window.GeoInfo.creditText(r) || r.file || ''; return h('li', {}, u ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, t) : t); })) : h('p', { class: 'geo-small' }, 'No credits file is on this device yet.'));
    } }, h('summary', {}, 'Pictures, maps and code used here'), creditsBox);
    const wipe = async () => { if (await ctx.ask('Erase all progress? Cards, streak, scores and your own tips go. This cannot be undone.', 'ERASE', 'KEEP IT')) { const keep = store.get('set', {}), f = store.get('filters', null); store.reset(); store.set('set', keep); if (f) store.set('filters', f); store.flush(); ctx.toast('Progress erased.'); ctx.go('settings'); } };
    ctx.page(h('div', { class: 'geo-col' },
      h('button', { class: 'geo-day book geo-span', dataset: { act: 'personalise' }, onclick: () => ctx.go('personalise', { from: 'settings' }) }, icon('look'), h('span', {}, h('b', {}, 'Personalise'), h('small', {}, 'Colours, map style, pin, text size, motion')), icon('play')),
      h('section', { class: 'geo-card' }, h('h2', { class: 'geo-h' }, 'Playing'),
        seg('Distances in', [['mi', 'Miles'], ['km', 'Kilometres']], () => ctx.unit(), (v) => store.set('set.unit', v)),
        toggle('Less motion', 'The map jumps instead of gliding', ctx.calm(), (v) => { store.set('set.calm', v); store.set('set.motion', v ? 'none' : 'full'); ctx.applyCalm(); })),
      h('section', { class: 'geo-card' }, h('h2', { class: 'geo-h' }, 'Studying'),
        h('div', { class: 'geo-row' }, h('b', {}, 'New places a day', h('small', {}, '10 to 20 works for most people')), h('div', { class: 'geo-step' }, step(-5), out, step(5))),
        h('div', { class: 'geo-row' }, h('b', {}, 'Reviews in one session', h('small', {}, 'The rest waits for the next one')), h('div', { class: 'geo-step' }, sizeStep(-5), sizeOut, sizeStep(5))),
        h('div', { class: 'geo-opt' }, h('b', {}, 'How reviews ask'), typeBox),
        h('div', { class: 'geo-row' }, h('b', {}, 'Start studying with'), first)),
    saved,
    h('section', { class: 'geo-card' }, h('h2', { class: 'geo-h' }, 'Credits'), credits),
    h('section', { class: 'geo-card' }, h('h2', { class: 'geo-h' }, 'Progress'), h('p', { class: 'geo-small' }, 'Everything is kept on this device only.'), store.ok ? null : h('p', { class: 'geo-note' }, 'There is no room to save right now. What you do is lost when you close the app, unless you free up some space.'), btn('Reset progress', { cls: 'danger', act: 'reset', onclick: wipe }))), { title: 'SETTINGS', back: ctx.last() === 'play' || ctx.last() === 'session' ? 'home' : ctx.last(), gear: false });
    return { destroy() { if (off) off(); } };
  };

  window.GeoPage = { mount };

  // ---------- on the laptop: mount when the tab is first opened ----------
  const view = document.getElementById('view-geography');
  if (view && !view.dataset.geo) {
    view.dataset.geo = '1';
    const start = () => { if (!window.GeoPage.live) window.GeoPage.live = mount(view, { phone: false }); };
    if (view.getClientRects().length) start();
    else { const io = new IntersectionObserver((l) => { if (l.some((e) => e.isIntersecting)) { io.disconnect(); start(); } }); io.observe(view); new MutationObserver((_, m) => { if (view.getClientRects().length) { m.disconnect(); start(); } }).observe(view, { attributes: true, attributeFilter: ['class', 'hidden', 'style'] }); }
  }
})();
