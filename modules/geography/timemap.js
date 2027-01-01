// GEOGRAPHY TIME MAP: the world from 3400 BC to today on one slider. Globals: GeoTimeMap and GeoTime (the same thing).
//   const t = GeoTimeMap.mount(el, { phone, year, lon, lat, zoom, onBack })
//   t.show()  t.hide()  t.resize()  t.destroy()  t.back() -> true when it closed something itself  t.map (the GeoMap)
//   t.go({ year, lon, lat, zoom, era, plan:'<page id>', journey:'<id>', antique:'<id>' })   also reached with GEO.emit('timemap', {...})
// It opens textbook pages with GEO.emit('info', { era, page }).
// Data: borders/index + borders/b-*, eras/*, journeys-ancient, journeys-later, antique/index. A missing file only hides its part.
(() => {
  const GEO = () => window.GEO, GM = () => window.GeoMath;
  const SHORT = { bible: 'Bible lands', 'egypt-meso': 'Egypt, Mesopotamia', greece: 'Greece', rome: 'Rome', asia: 'Asia', silkroad: 'Silk Road', medieval: 'Middle Ages', americas: 'Americas', exploration: 'Exploration', worldwars: 'World wars', coldwar: 'Cold War' };
  const ERAS = ['egypt-meso', 'bible', 'greece', 'rome', 'asia', 'silkroad', 'medieval', 'americas', 'exploration', 'worldwars', 'coldwar'];
  const PATHS = { back: 'M14.5 5 7.5 12l7 7', close: 'M6 6 18 18M18 6 6 18', prev: 'M15 5 8 12l7 7', next: 'M9 5l7 7-7 7', play: 'M8 5v14l11-7Z', pause: 'M8 5v14M16 5v14', globe: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 0 0 0-17ZM3.500 12h17M12 3.500c-5 5-5 12 0 17M12 3.500c5 5 5 12 0 17', flat: 'M3.500 6.500 9 4l6 2.500L20.500 4v13.500L15 20l-6-2.500L3.500 20ZM9 4v13.500M15 6.500V20', menu: 'M4 7h16M4 12h16M4 17h10', walk: 'M5 18.500c4 0 2-6 6.500-6S15 6 19 5.500M5 18.500h.01M19 5.500h.01', scroll: 'M7 4h11v13a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-1h9v1M10 8h5M10 12h5M7 4v12', wall: 'M4 20V8h3v2.500h2.500V8h5v2.500H17V8h3v12ZM10 20v-4a2 2 0 0 1 4 0v4', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', book: 'M12 6.500C10 5 7 4.500 3.500 4.800v13c3.500-.3 6.500.200 8.500 1.700 2-1.500 5-2 8.500-1.700v-13C17 4.500 14 5 12 6.500ZM12 6.500v13' };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (v == null || v === false) continue; if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v); }
    if (tag === 'button') el.type = 'button'; for (const c of kids.flat(3)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); return el;
  }
  function icon(name) { const N = 'http://www.w3.org/2000/svg', s = document.createElementNS(N, 'svg'), p = document.createElementNS(N, 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'gt-i'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', PATHS[name]); s.append(p); return s; }
  const btn = (ic, label, fn, text, cls) => h('button', { class: 'gt-btn' + (text ? '' : ' gt-ic') + (cls ? ' ' + cls : ''), 'aria-label': label, title: label, onclick: fn }, ic && icon(ic), text && h('span', {}, text));
  const STATUS = { certain: 'well attested', approx: 'approximate', traditional: 'by tradition', disputed: 'disputed' };
  const span = (a, b) => (b == null || a === b ? GM().yearText(a) : (a < 0) === (b < 0) && a < 0 ? `${-a} to ${GM().yearText(b)}` : `${GM().yearText(a)} to ${b >= 2024 ? 'today' : GM().yearText(b)}`);
  const first = (s) => String(s || '').split(/[,(;]/)[0].trim();

  function mount(el, opt = {}) {
    const G = GEO(); let dead = false;
    const TODAY = new Date().getFullYear(), FROM = -3400;
    let years = [], files = {}, year = FROM, snap = null, shownSnap = null, playing = 0, era = null, sheet = null, antique = null, journey = null, plan = null, who = null, scrubbing = false;
    const set = { names: true, places: true, infos: true, today: false, ...(G.store ? G.store.get('timemap', {}) : {}) }, saveSet = () => G.store && G.store.set('timemap', { ...set });
    const eras = new Map(), offs = [], timers = new Set();
    const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (!dead) fn(); }, ms); timers.add(t); return t; };

    // ---------- the frame ----------
    const mapEl = h('div', { class: 'gt-map' }), besideEl = h('section', { class: 'gt-beside', hidden: true, 'aria-label': 'Old map' }), sheetEl = h('section', { class: 'gt-sheet', hidden: true });
    const globeBtn = btn('globe', 'Turn the map into a globe', () => setGlobe(!map.isGlobe())), menuBtn = btn('menu', 'Journeys, old maps, city plans and what to show', () => (sheet === 'menu' ? closeSheet() : openMenu()));
    const top = h('header', { class: 'gt-top' }, opt.onBack && btn('back', 'Back', () => opt.onBack()), h('h2', { class: 'gt-title' }, 'TIME MAP'), globeBtn, menuBtn);
    const gapBtn = h('button', { class: 'gt-gap', hidden: true, onclick: () => (sheet === 'gaps' ? closeSheet() : gapSheet()) }, h('span', {}, 'What is missing here?'));
    const zoomer = h('div', { class: 'gt-zoomer' }, gapBtn, btn('plus', 'Zoom in', () => map.zoomBy(2)), btn('minus', 'Zoom out', () => map.zoomBy(0.5)));
    const yearBig = h('output', { class: 'gt-year' }), yearSmall = h('span', { class: 'gt-drawn' }), playBtn = btn('play', 'Play through time', () => (playing ? stopPlay() : startPlay()));
    const prevBtn = btn('prev', 'Earlier map', () => step(-1)), nextBtn = btn('next', 'Later map', () => step(1));
    const ticks = h('div', { class: 'gt-ticks', 'aria-hidden': 'true' }), band = h('i', { class: 'gt-band', hidden: true }), fill = h('i', { class: 'gt-fill' }), thumb = h('i', { class: 'gt-thumb' });
    const slider = h('div', { class: 'gt-slider', role: 'slider', tabindex: '0', 'aria-label': 'Year', 'aria-valuemin': FROM, 'aria-valuemax': TODAY }, h('div', { class: 'gt-track' }, band, fill, thumb), ticks);
    const chips = h('div', { class: 'gt-agebar', role: 'group', 'aria-label': 'Eras' }), extra = h('div', { class: 'gt-extra', hidden: true });
    const time = h('div', { class: 'gt-time' }, h('div', { class: 'gt-row' }, playBtn, prevBtn, h('div', { class: 'gt-read' }, yearBig, yearSmall), nextBtn), slider, chips), trip = h('div', { class: 'gt-trip', hidden: true });
    const bottom = h('footer', { class: 'gt-bottom' }, extra, time, trip), toast = h('div', { class: 'gt-toast', role: 'status', hidden: true });
    const root = h('div', { class: 'gt' + (opt.phone ? ' phone' : '') }, mapEl, zoomer, top, bottom, sheetEl, besideEl, toast);
    el.append(root);
    const map = window.GeoMap.create(mapEl, { labels: set.names, onTap: askWho, onMove: moved, view: { lon: opt.lon == null ? 32 : opt.lon, lat: opt.lat == null ? 32 : opt.lat, zoom: opt.zoom || (opt.lon == null ? (el.clientHeight > el.clientWidth ? 7 : 4.2) : 10) } });
    map.scale(true);
    let toastT = 0; function say(text) { toast.textContent = text; toast.hidden = false; clearTimeout(toastT); toastT = later(() => { toast.hidden = true; }, 3200); }

    function layout() { // tell the map which part of it is free
      if (dead) return; const r = root.getBoundingClientRect(); if (!r.width) return; const wide = r.width >= 900 || (r.width >= 640 && r.height < 520); root.classList.toggle('wide', wide); root.style.setProperty('--gt-under', bottom.offsetHeight + 'px'); root.style.setProperty('--gt-over', top.offsetHeight + 'px');
      if (ticks.clientWidth && ticks.clientWidth !== ticksW) drawTicks(); const split = !besideEl.hidden, sh = sheetEl.hidden ? 0 : wide ? 0 : Math.max(0, sheetEl.offsetHeight); map.pad({ top: wide ? 20 : top.offsetHeight + 4, bottom: split && !wide ? 8 : Math.max(bottom.offsetHeight, sh) + 8, left: 8, right: !sheetEl.hidden && wide ? sheetEl.offsetWidth + 16 : 8 });
    }
    const ro = new ResizeObserver(() => layout()); for (const e of [root, bottom, sheetEl, top]) ro.observe(e);

    // ---------- the scale: half by the calendar, half by how many maps there are, so recent centuries get room ----------
    let stops = [[FROM, 0], [TODAY, 1]];
    function makeScale() { const ys = [...new Set([FROM, ...years.filter((y) => y > FROM && y < TODAY), TODAY])].sort((a, b) => a - b); stops = ys.map((y, i) => [y, 0.45 * (y - FROM) / (TODAY - FROM) + 0.55 * i / (ys.length - 1)]); drawTicks(); }
    const along = (x, a, b) => { let i = 1; while (i < stops.length - 1 && stops[i][a] < x) i++; const p = stops[i - 1], q = stops[i]; return p[b] + (q[b] - p[b]) * clamp((x - p[a]) / (q[a] - p[a] || 1), 0, 1); };
    const posOf = (y) => along(y, 0, 1), yearAt = (p) => Math.round(along(p, 1, 0));
    let ticksW = 0;
    function drawTicks() { // the important years first; a label that would touch another keeps only its mark
      const w = (ticksW = ticks.clientWidth || 340), used = []; ticks.replaceChildren(...[1, 2000, -3000, -1000, 1000, 1500, -2000, 500, 1800, -500, 1900, 1700].map((y) => { const text = y < 0 ? -y + ' BC' : y === 1 ? 'AD 1' : String(y), x = posOf(y) * w, half = text.length * 3.9 + 5, room = used.every(([a, b]) => x + half < a || x - half > b); if (room) used.push([x - half, x + half]); const t = h('span', { class: 'gt-tick' }, room ? text : ''); t.style.left = posOf(y) * 100 + '%'; return t; }));
    }

    // ---------- the year ----------
    const snapOf = (y) => { let s = years[0]; for (const k of years) { if (k <= y) s = k; else break; } return s; };
    function setYear(y, o = {}) {
      y = clamp(Math.round(y), FROM, TODAY); if (y === 0) y = 1; const was = year; year = y; paintYear(o.ms && !scrubbing ? was : null, o.ms);
      if (!years.length) return; const s = snapOf(y); if (s !== snap) { snap = s; showBorders(s, o.fade == null ? (scrubbing ? 110 : 450) : o.fade); } marks(); drawPlan(); if (who) refreshWho();
    }
    let tween = 0, shownChip = null;
    function eraOf(y) { // the era to show in the chip row: the chosen one, else the one in view while it still fits, else the shortest that holds this year, else the nearest
      const all = [...eras.values()], holds = (e) => e && y >= e.from && y <= e.to, off = (e) => (y < e.from ? e.from - y : y > e.to ? y - e.to : 0); if (!all.length) return null;
      if (holds(eras.get(era))) return era; return all.sort((a, b) => off(a) - off(b) || (a.to - a.from) - (b.to - b.from))[0].id;
    }
    // what our border maps are known to leave out in this year, and which outlines are our own sketches
    const gapNow = () => { const g = (G.get('borders/index') || {}).gaps, s = years.length ? snapOf(year) : null; return g && s != null && !(plan && plan.city) ? g[s] || null : null; };
    let quarrelYear = null; // borders disputed today appear in the year their dispute began
    function quarrelCheck() { const from = ((G.get('disputed') || {}).areas || []).map((a) => a.from || 1945).filter((y) => y <= year), y = from.length ? Math.max(...from) : false; if (y !== quarrelYear) { quarrelYear = y; map.base({ disputed: y }); } }
    function gapCheck() { quarrelCheck(); const g = gapNow(); gapBtn.hidden = !g; if (sheet === 'gaps') { if (g) gapSheet(); else closeSheet(); } }
    function gapSheet() { openSheet('gaps', 'What is missing here?', h('p', { class: 'gt-sub' }, 'Our borders of ' + GM().yearText(snapOf(year))), h('p', {}, gapNow())); }
    function paintYear(from, ms) {
      cancelAnimationFrame(tween); const put = (y) => { const p = posOf(y) * 100 + '%'; fill.style.width = p; thumb.style.left = p; yearBig.textContent = GM().yearText(y); };
      slider.setAttribute('aria-valuenow', year); slider.setAttribute('aria-valuetext', GM().yearText(year));
      if (from == null || from === year) put(year); else { const t0 = performance.now(), a = posOf(from), b = posOf(year), go = () => { if (dead) return; const t = clamp((performance.now() - t0) / ms, 0, 1), e = 1 - (1 - t) ** 3; if (t >= 1) put(year); else { put(yearAt(a + (b - a) * e)); tween = requestAnimationFrame(go); } }; go(); }
      const s = years.length ? snapOf(year) : null; yearSmall.textContent = s == null ? '' : plan && plan.city ? 'on the city plan' : s === year ? 'borders of this year' : 'borders of ' + GM().yearText(s);
      for (const c of chips.children) { const e = eras.get(c.dataset.era), on = e && year >= e.from && year <= e.to; c.classList.toggle('in', !!on); c.setAttribute('aria-pressed', String(era === c.dataset.era)); }
      const fit = eraOf(year); if (fit && fit !== shownChip && chips.clientWidth) { const c = [...chips.children].find((x) => x.dataset.era === fit), was = shownChip; shownChip = fit; chips.scrollTo({ left: c.offsetLeft - chips.clientWidth / 2 + c.offsetWidth / 2, behavior: was ? 'smooth' : 'auto' }); }
      gapCheck();
      const idx = stepYears(); prevBtn.disabled = !(idx[0] < year); nextBtn.disabled = !(idx[idx.length - 1] > year);
    }
    async function showBorders(s, fade) {
      const id = files[s], near = years.indexOf(s); if (!G.get(id)) await G.need([id]); if (dead || s !== snap) return;
      const d = G.get(id); if (d) map.layer('borders', { topo: d.topo, object: 'p', fade, modern: set.today ? 'faint' : false, quick: scrubbing }); shownSnap = s;
      later(() => { if (snap === s) G.need([near + 1, near - 1, near + 2, near - 2, near + 3].map((i) => files[years[i]]).filter(Boolean)); }, 60); // the neighbours wait ready
    }
    const stepYears = () => (plan && plan.city ? [...new Set(plan.o.parts.flatMap((p) => [p.from, p.to + 1]).filter((y) => y <= TODAY && y !== 0))].sort((a, b) => a - b) : years.length ? years : [FROM, TODAY]);
    function step(d) { stopPlay(); const ys = stepYears(), t = d > 0 ? ys.find((y) => y > year) : [...ys].reverse().find((y) => y < year); if (t != null) setYear(t, { ms: 380 }); }
    function startPlay() {
      const ys = () => stepYears(); if (year >= ys()[ys().length - 1]) setYear(ys()[0], { ms: 500 }); playBtn.replaceChildren(icon('pause')); playBtn.setAttribute('aria-label', 'Pause'); playBtn.classList.add('on');
      const tick = async () => { const t = ys().find((y) => y > year); if (t == null) return stopPlay(); const f = files[snapOf(t)]; if (f) await G.need([f]); if (!playing || dead) return; setYear(t, { ms: 500, fade: 500 }); playing = later(tick, plan && plan.city ? 1900 : 1150); }; playing = later(tick, 250);
    }
    function stopPlay() { if (!playing) return; clearTimeout(playing); playing = 0; playBtn.replaceChildren(icon('play')); playBtn.setAttribute('aria-label', 'Play through time'); playBtn.classList.remove('on'); }

    // the slider: touch anywhere on it to jump there, drag to scrub, pull the finger up and away for finer steps
    let grab = null;
    slider.addEventListener('pointerdown', (e) => {
      if (e.button) return; stopPlay(); const r = slider.firstChild.getBoundingClientRect(), p = (e.clientX - r.left) / r.width, at = posOf(year); slider.setPointerCapture(e.pointerId); scrubbing = true; root.classList.add('scrub');
      const on = Math.abs(p - at) * r.width < 30; grab = { id: e.pointerId, x: e.clientX, w: r.width, p: on ? at : clamp(p, 0, 1), top: r.top }; if (!on) setYear(yearAt(grab.p));
    });
    slider.addEventListener('pointermove', (e) => { if (!grab || e.pointerId !== grab.id) return; const away = grab.top - e.clientY, rate = away > 150 ? 0.08 : away > 55 ? 0.3 : 1; root.classList.toggle('fine', rate < 1); grab.p = clamp(grab.p + (e.clientX - grab.x) / grab.w * rate, 0, 1); grab.x = e.clientX; const y = yearAt(grab.p); if (y !== year) setYear(y); });
    const drop = (e) => { if (!grab || e.pointerId !== grab.id) return; grab = null; scrubbing = false; root.classList.remove('scrub', 'fine'); marks(); if (who) refreshWho(); };
    slider.addEventListener('pointerup', drop); slider.addEventListener('pointercancel', drop); slider.addEventListener('lostpointercapture', drop);
    slider.addEventListener('keydown', (e) => { const k = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (k) step(k); else if (e.key === 'PageUp') setYear(year + 100); else if (e.key === 'PageDown') setYear(year - 100); else if (e.key === 'Home') setYear(FROM); else if (e.key === 'End') setYear(TODAY); else return; e.preventDefault(); e.stopPropagation(); });
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (sheet || !besideEl.hidden)) { e.stopPropagation(); if (sheet) closeSheet(); else closeAntique(); } else if (e.key === ' ' && e.target === map.canvas) { e.preventDefault(); playing ? stopPlay() : startPlay(); } });

    // ---------- eras, places and "i" pages ----------
    function addEra(id) {
      const d = G.get('eras/' + id); if (!d || eras.has(id)) return; const e = { id, d, name: SHORT[id] || d.name, from: d.from, to: d.to }; eras.set(id, e);
      const list = [...eras.values()].sort((a, b) => a.to - b.to || a.from - b.from); shownChip = null; chips.replaceChildren(...list.map((x) => { const c = h('button', { class: 'gt-age', title: x.d.name, onclick: () => pickEra(x.id) }, x.name); c.dataset.era = x.id; return c; }));
      paintYear(); marks();
    }
    function pickEra(id) {
      const e = eras.get(id); if (era === id) { era = null; band.hidden = true; paintYear(); return; } era = id; stopPlay(); band.hidden = false; band.style.left = posOf(Math.max(FROM, e.from)) * 100 + '%'; band.style.width = (posOf(Math.min(TODAY, e.to)) - posOf(Math.max(FROM, e.from))) * 100 + '%';
      const ys = e.d.pages.map((p) => p.year).filter((y) => y >= e.from && y <= e.to).sort((a, b) => a - b); if (year < e.from || year > e.to) setYear(ys[ys.length >> 1] || e.from, { ms: 600 }); else paintYear();
      const v = e.d.view; if (v) map.setView({ lon: v.lon, lat: v.lat, zoom: v.zoom, ms: 1100 });
      setExtra('era', [btn('book', 'Read the chapter', () => G.emit('info', { era: id }), `Read: ${e.name}`), btn('close', 'Close', () => { era = null; band.hidden = true; setExtra('era', null); paintYear(); })]);
    }
    let marksT = 0; function marks() { if (marksT) return; marksT = later(() => { marksT = 0; putMarks(); }, scrubbing ? 90 : 10); }
    function putMarks() {
      const infos = [], places = [], seen = []; const slack = year < -1000 ? 60 : year < 1500 ? 30 : year < 1900 ? 12 : 3;
      for (const e of eras.values()) {
        if (set.infos) for (const p of e.d.pages) if (p.lat != null && year >= p.year - slack && year <= (p.yearTo == null ? p.year : p.yearTo) + slack) infos.push({ lon: p.lon, lat: p.lat, kind: 'i', data: { era: e.id, page: p } });
        if (set.places) for (const p of e.d.places || []) { if (p.lat == null || year < p.from || year > (p.to == null ? TODAY : p.to)) continue; if (seen.some((q) => Math.abs(q.lat - p.lat) < 0.25 && Math.abs(q.lon - p.lon) < 0.3)) continue; seen.push(p); const z = first(p.modern), same = z.toLowerCase() === p.name.toLowerCase(); places.push({ lon: p.lon, lat: p.lat, kind: 'place', label: p.name + (closeIn && z && !same && z.length < 22 ? ` (${z})` : ''), data: { place: p, era: e.id } }); }
      }
      map.markers('places', journey || !farOut ? (journey ? null : places) : null, (m) => askWho(m.lon, m.lat, m.data.place)); map.markers('infos', journey ? null : infos, (m, group) => (group.length > 1 ? pickPage(group.map((g) => g.data)) : openPage(m.data)));
    }
    function openPage(d) { if (d.page.overlay && !(plan && plan.city)) showPlan(d.era, d.page, false); G.emit('info', { era: d.era, page: d.page.id }); }
    const pageRow = (d) => h('button', { class: 'gt-item', onclick: () => openPage(d) }, h('span', { class: 'gt-badge' }, 'i'), h('span', {}, h('b', {}, d.page.title), h('small', {}, `${span(d.page.year, d.page.yearTo)} · ${SHORT[d.era] || ''}`)));
    function pickPage(list) { openSheet('pages', 'Pages at this spot', h('div', { class: 'gt-list' }, list.map(pageRow))); }

    let closeIn = false, farOut = false, movT = 0;
    function moved() { if (movT) return; movT = later(() => { movT = 0; const v = map.getView(), c = v.zoom > 14, f = v.zoom < 2; if (c !== closeIn || f !== farOut) { closeIn = c; farOut = f; marks(); } globeIcon(); cityCheck(v); }, 140); }
    function globeIcon() { const g = map.isGlobe(); if (globeBtn.dataset.g === String(g)) return; globeBtn.dataset.g = g; globeBtn.replaceChildren(icon(g ? 'flat' : 'globe')); const t = g ? 'Back to the flat map' : 'Turn the map into a globe'; globeBtn.setAttribute('aria-label', t); globeBtn.title = t; }
    function setGlobe(on) { map.setGlobe(on); globeIcon(); }

    // ---------- lines from a textbook page: routes, walls, city plans ----------
    // Valid this year = firm, earlier = faint, later = not yet there. Dashed = reconstruction (approximate or disputed).
    const sizeOf = (o) => { let a = 999, b = 999, c = -999, d = -999; for (const p of o.parts) for (const [x, y] of p.poly || p.line || []) { a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); } return [[a, b], [c, d]]; };
    const plans = () => { const out = []; for (const e of eras.values()) for (const p of e.d.pages) if (p.overlay && (p.overlay.parts || []).length) { const b = sizeOf(p.overlay); if (Math.max(b[1][0] - b[0][0], b[1][1] - b[0][1]) > 0.4) continue; const near = out.find((q) => Math.abs(q.b[0][0] - b[0][0]) < 0.3 && Math.abs(q.b[0][1] - b[0][1]) < 0.3), x = { era: e.id, page: p, o: p.overlay, b, city: true }; if (!near) out.push(x); else if (p.overlay.parts.length > near.o.parts.length) Object.assign(near, x); } return out; }; // the fullest plan of each city
    function showPlan(eraId, page, fly) {
      const b = sizeOf(page.overlay), city = Math.max(b[1][0] - b[0][0], b[1][1] - b[0][1]) <= 0.4; clearPlan(); plan = { era: eraId, page, o: page.overlay, b, city, auto: !fly && city };
      if (fly) { const m = city ? 0.12 : 0.05, w = (b[1][0] - b[0][0]) * m, t = (b[1][1] - b[0][1]) * m; layout(); map.fit([[b[0][0] - w, b[0][1] - t], [b[1][0] + w, b[1][1] + t]], 1400); }
      setExtra('plan', [h('button', { class: 'gt-what', onclick: planSheet }, icon('wall'), h('span', {}, h('b', {}, page.title), h('small', {}, page.overlay.label || ''))), btn('close', 'Take this off the map', dropPlan)]); drawPlan(); paintYear();
    }
    function dropPlan() { const z = map.getView().zoom, far = plan && plan.city && z > 300; clearPlan(); if (far) map.zoomBy(60 / z, 900); } // a closed city plan takes you back up to the country
    function clearPlan() { if (!plan) return; plan.o.parts.forEach((_, i) => { map.line('plan-b' + i, null); map.line('plan-a' + i, null); }); plan = null; setExtra('plan', null); paintYear(); }
    const started = (p) => p.from == null || p.from <= year, over = (p) => p.to != null && p.to < year;
    function drawPlan() {
      if (!plan) return; const parts = plan.o.parts; parts.forEach((_, i) => { map.line('plan-b' + i, null); map.line('plan-a' + i, null); });
      const put = (p, i, firm) => { const pts = p.poly || p.line; if (pts && pts.length > 1) map.line((firm ? 'plan-a' : 'plan-b') + i, pts, { fill: !!p.poly && firm, dash: p.status && p.status !== 'certain' ? [8, 5] : null, width: firm ? 3 : 1.4, alpha: firm ? 1 : 0.5, color: firm ? null : getComputedStyle(root).getPropertyValue('--gm-faint').trim() || '#8fb9a0', name: p.name, namePx: firm ? 15 : 12 }); if (p.poly && !firm) map.line('plan-b' + i, [...pts, pts[0]], { dash: [4, 5], width: 1.4, alpha: 0.5, color: getComputedStyle(root).getPropertyValue('--gm-faint').trim() || '#8fb9a0', name: p.name, namePx: 12 }); };
      const now = parts.map((p, i) => [p, i]).filter(([p]) => started(p) && !over(p)), old = parts.map((p, i) => [p, i]).filter(([p]) => over(p)); now.forEach(([p, i]) => put(p, i, true)); old.reverse().forEach(([p, i]) => put(p, i, false));
      plan.now = now.map(([p]) => p); const note = extra.querySelector('.gt-what small'); if (note && plan.city) note.textContent = plan.now.length ? plan.now.map((p) => `${p.name}, ${span(p.from, p.to)}${p.status && p.status !== 'certain' ? ' · ' + STATUS[p.status] : ''}`).join(' / ') : old.length ? 'No line on this plan for ' + GM().yearText(year) + '. Earlier ones are faint.' : 'Nothing on this plan yet in ' + GM().yearText(year);
      if (sheet === 'plan') planSheet();
    }
    function planSheet() {
      if (!plan) return; openSheet('plan', plan.page.title, h('p', { class: 'gt-note' }, plan.o.label || '', ' Dashed lines are reconstructions.'), h('div', { class: 'gt-list' }, plan.o.parts.map((p) => h('button', { class: 'gt-item' + (started(p) && !over(p) ? ' on' : ''), onclick: () => setYear(p.from == null ? year : p.from, { ms: 400 }) }, h('span', {}, h('b', {}, p.name), h('small', {}, [p.from != null && span(p.from, p.to), STATUS[p.status]].filter(Boolean).join(' · ')), p.note && h('small', { class: 'gt-soft' }, p.note))))), h('button', { class: 'gt-btn', onclick: () => G.emit('info', { era: plan.era, page: plan.page.id }) }, icon('book'), h('span', {}, 'Read the page')));
    }
    let offered = null;
    function cityCheck(v) { // close to a city we have a plan of: offer it, and lay it out by itself once the world map has run out of detail
      if (journey || antique) return; const p = v.zoom > 60 && plans().find((q) => Math.abs((q.b[0][0] + q.b[1][0]) / 2 - v.lon) < 60 / v.zoom && Math.abs((q.b[0][1] + q.b[1][1]) / 2 - v.lat) < 60 / v.zoom);
      if (plan && plan.city && v.zoom < 300 && !map.busy) { if (plan.seen) clearPlan(); } else if (plan && plan.city) plan.seen = true;
      if (p && v.zoom > 900 && (!plan || (plan.city && plan.page !== p.page && plan.auto))) { showPlan(p.era, p.page, false); plan.seen = true; }
      const want = p && !plan ? p.page.id : null; if (want !== offered) { offered = want; setExtra('offer', want ? [btn('wall', 'Open the city plan', () => showPlan(p.era, p.page, true), 'City plan: ' + first(p.page.title))] : null); }
    }

    // a strip above the slider for whatever is laid over the map; each part comes and goes by itself
    const strips = new Map();
    function setExtra(id, kids) { if (kids) strips.set(id, h('div', { class: 'gt-strip gt-s-' + id }, kids)); else strips.delete(id); extra.replaceChildren(...strips.values()); extra.hidden = !strips.size; }

    // ---------- sheets ----------
    function openSheet(id, title, ...kids) { const y = sheet === id ? sheetEl.querySelector('.gt-body').scrollTop : 0; if (sheet !== id && sheet === 'who') endWho(); sheet = id; const body = h('div', { class: 'gt-body' }, kids); sheetEl.replaceChildren(h('div', { class: 'gt-head' }, h('h3', {}, title), btn('close', 'Close', closeSheet)), body); sheetEl.setAttribute('aria-label', title); sheetEl.hidden = false; body.scrollTop = y; layout(); }
    function closeSheet() { if (sheet === 'who') endWho(); sheet = null; sheetEl.hidden = true; sheetEl.replaceChildren(); layout(); }
    const toggle = (key, label, sub, fn) => { const b = h('button', { class: 'gt-item gt-switch', role: 'switch', 'aria-checked': String(!!set[key]), onclick: () => { set[key] = !set[key]; b.setAttribute('aria-checked', String(set[key])); saveSet(); fn(); } }, h('span', {}, h('b', {}, label), h('small', {}, sub)), h('i', { class: 'gt-sw' })); return b; };
    function openMenu() {
      const pl = plans(), js = journeys(), am = maps(), note = (G.get('borders/index') || {}).note;
      openSheet('menu', 'On the map', h('div', { class: 'gt-list' },
        js.length > 0 && h('button', { class: 'gt-item', onclick: openJourneys }, icon('walk'), h('span', {}, h('b', {}, 'Guided journeys'), h('small', {}, js.length + ' routes, step by step'))),
        am.length > 0 && h('button', { class: 'gt-item', onclick: openMaps }, icon('scroll'), h('span', {}, h('b', {}, 'Old maps'), h('small', {}, am.length + ' maps to lay over ours'))),
        pl.map((p) => h('button', { class: 'gt-item', onclick: () => { closeSheet(); showPlan(p.era, p.page, true); } }, icon('wall'), h('span', {}, h('b', {}, p.page.title), h('small', {}, `City plan, ${p.o.parts.length} periods`)))),
        toggle('names', 'State names', 'Kingdoms and empires of the year', () => map.labels(set.names)), toggle('places', 'Old place names', 'Zoom in for their modern names', marks), toggle('infos', 'Textbook markers', 'The round i signs', marks),
        toggle('today', "Today's borders", 'Faint lines underneath', () => { if (shownSnap != null) { const s = snap; showBorders(s, 250); } })),
      note && h('details', { class: 'gt-note' }, h('summary', {}, 'Where the borders come from'), h('p', {}, note)));
    }

    // ---------- who ruled here? ----------
    // old outlines are drawn on land only, so the open sea has no ruler either. A quarter degree of grace: our coast is simplified
    function onLand(lon, lat) { const w = G.get('world'), t = w && (w.topo || w); if (!t) return true; const on = (x, y) => GM().hits(t, 'countries', GM().wrap(x), clamp(y, -89.9, 89.9)).length > 0, k = 1 / Math.max(0.2, Math.cos(lat * Math.PI / 180)); if (on(lon, lat)) return true; for (const r of [0.12, 0.25]) for (let i = 0; i < 8; i++) if (on(lon + r * k * Math.cos(i * Math.PI / 4), lat + r * Math.sin(i * Math.PI / 4))) return true; return false; }
    function endWho() { who = null; map.pin('who', null); }
    async function askWho(lon, lat, place) {
      if (journey) return; stopPlay(); const me = (who = { lon, lat, place, runs: [], done: 0, at: map.at(lon, lat) }); if (!place && !onLand(lon, lat)) { me.sea = true; me.done = 1; } map.pin('who', { lon, lat, kind: 'step' }); refreshWho();
      const inSight = () => { const s = map.toScreen(lon, lat), r = root.getBoundingClientRect(), wide = root.classList.contains('wide'); if (who === me && s && (wide ? s[0] > r.width - sheetEl.offsetWidth - 40 : s[1] > r.height - sheetEl.offsetHeight - 30)) { layout(); map.setView({ lon, lat, zoom: map.getView().zoom, ms: 350 }); } }; later(inSight, 60); // the sheet must not cover the spot that was tapped
      if (me.sea) return;
      const seen = []; // [year, [{ name, w, from, to, v }]]
      for (let i = 0; i < years.length; i += 8) {
        const part = years.slice(i, i + 8); await G.need(part.map((y) => files[y])); if (dead || who !== me) return; const t0 = performance.now();
        for (const y of part) { const d = G.get(files[y]); seen.push([y, d ? GM().hits(d.topo, 'p', lon, lat).map((g) => g.properties) : []]); }
        me.done = seen.length / years.length; me.runs = runsOf(seen); if (performance.now() - t0 > 12 || i % 24 === 16) await new Promise((r) => setTimeout(r)); if (dead || who !== me) return; if (i % 24 === 0) refreshWho();
      }
      me.done = 1; refreshWho(); inSight();
    }
    function runsOf(seen) { // the same ruler on one map after another becomes one line
      const runs = []; seen.forEach(([y, ps], i) => { const name = ps.map((p) => p.n).join(' / '), last = runs[runs.length - 1], next = seen[i + 1] ? seen[i + 1][0] - 1 : i === years.length - 1 ? TODAY : y; let from = y, to = next; if (ps.length) { const f = Math.min(...ps.map((p) => (p.f == null ? y : p.f))), t = Math.max(...ps.map((p) => (p.t == null ? next : p.t))), prev = i ? seen[i - 1][0] + 1 : FROM; from = clamp(f, prev, y); to = clamp(t, y, next); } if (i === years.length - 1) to = TODAY; if (last && last.name === name) { last.to = to; last.y1 = y; last.v = Math.min(last.v, ...ps.map((p) => p.v || 3)); } else runs.push({ name, p: ps[0], from, to, y0: y, y1: y, v: Math.min(3, ...ps.map((p) => p.v || 3)) }); }); return runs;
    }
    function refreshWho() {
      const w = who; if (!w) return; const a = map.at(w.lon, w.lat), old = w.sea ? [] : a.historic, sketch = old.filter((x) => x.own), nowName = old.map((x) => x.name).join(' / '), c = a.country && a.country.name, pl = w.place, named = w.runs.filter((r) => r.name);
      const near = []; for (const e of eras.values()) for (const p of e.d.pages) if (p.lat != null) { const d = GM().miles([p.lon, p.lat], [w.lon, w.lat]); if (d < 250 && year >= p.year - 150 && year <= (p.yearTo == null ? p.year : p.yearTo) + 150) near.push([d, { era: e.id, page: p }]); } near.sort((x, y) => x[0] - y[0]);
      openSheet('who', pl ? pl.name : 'Who ruled here?',
        pl && h('p', { class: 'gt-note' }, pl.modern ? 'Today: ' + pl.modern + '. ' : '', pl.status && pl.status !== 'certain' ? 'Location ' + STATUS[pl.status] + '. ' : '', pl.note || ''),
        h('p', { class: 'gt-now' }, h('small', {}, GM().yearText(year)), h('b', {}, nowName || 'No state on our maps'), h('small', {}, c ? 'Today: ' + c : 'Open sea, or a place too small for our map')),
        sketch.length > 0 && h('p', { class: 'gt-note gt-own' }, (old.length > 1 ? sketch.map((x) => x.name).join(', ') + ': this' : 'This') + ' outline is our own rough sketch. The source of our other borders does not have it.'),
        a.disputed && h('p', { class: 'gt-note gt-quarrel' }, h('b', {}, a.disputed.name + ': disputed border. '), a.disputed.note || ''),
        !c && w.done >= 1 && !named.length ? h('p', { class: 'gt-note' }, 'Tap on land to see every ruler our maps know for that spot, from 3400 BC to today.') : [w.done < 1 && h('div', { class: 'gt-load', role: 'progressbar', 'aria-label': 'Looking through the centuries' }, (() => { const i = h('i'); i.style.width = w.done * 100 + '%'; return i; })()),
        h('ol', { class: 'gt-rulers' }, w.runs.map((r) => { const on = year >= r.from && year <= r.to, li = h('li', { class: (on ? 'on' : '') + (r.name ? '' : ' none') }, h('button', { onclick: () => setYear(r.y0, { ms: 400 }) }, h('i', { class: 'gt-dot' }), h('span', {}, h('b', {}, r.name || 'No state recorded'), h('small', {}, span(r.from, r.to), r.name && r.v === 1 ? ' · rough outline' : '')))); if (r.name) li.style.setProperty('--c', window.GeoMap.stateColor(r.p, 52)); return li; })),
        w.done >= 1 && h('p', { class: 'gt-note' }, named.length ? 'Dates are when our maps change, so a ruler may have come or gone between two of them.' : '', ' "No state recorded" does not mean nobody lived here.')],
        near.length > 0 && h('div', { class: 'gt-list' }, h('p', { class: 'gt-sub' }, 'Read about this place and time'), near.slice(0, 3).map((x) => pageRow(x[1]))));
      const on = sheetEl.querySelector('.gt-rulers .on'); if (on && w.done >= 1 && w.scrolled !== year && !sketch.length && !a.disputed) { /* those notes stand on top and must be seen */ w.scrolled = year; const b = sheetEl.querySelector('.gt-body'), o = on.offsetTop - b.offsetTop; if (o < b.scrollTop || o > b.scrollTop + b.clientHeight - 60) b.scrollTop = Math.max(0, o - b.clientHeight / 2); }
    }

    // ---------- old maps ----------
    const maps = () => [...((G.get('antique/index') || {}).maps || [])].sort((a, b) => a.year - b.year);
    const when = (m) => (m.yearText ? m.yearText : GM().yearText(m.year));
    function openMaps() { openSheet('maps', 'Old maps', h('div', { class: 'gt-list' }, maps().map((m) => h('button', { class: 'gt-item' + (antique && antique.id === m.id ? ' on' : ''), onclick: () => { closeSheet(); openAntique(m); } }, h('img', { class: 'gt-thumbnail', src: G.asset(m.thumb || m.img), alt: '', loading: 'lazy', decoding: 'async' }), h('span', {}, h('b', {}, m.name), h('small', {}, [m.maker, when(m)].filter(Boolean).join(', ')), h('small', { class: 'gt-soft' }, m.fit ? 'Lies over our map' : 'Shown beside our map')))))); }
    const aboutMap = (m) => [m.about && h('p', {}, m.about), m.worldview && h('p', {}, h('b', {}, 'How they saw the world: '), m.worldview), !m.fit && (m.why || m.note) && h('p', {}, h('b', {}, 'Why it is beside our map: '), m.why || m.note), m.fit && m.note && h('p', {}, m.note), m.picCredit && h('p', { class: 'gt-soft' }, 'Picture: ' + m.picCredit)];
    function openAntique(m) {
      closeAntique(); clearPlan(); antique = m; if (m.year != null) setYear(m.year, { ms: 600 });
      if (map.antique(m, 0.75)) {
        const range = h('input', { type: 'range', min: 0, max: 100, value: 75, 'aria-label': 'How strongly the old map shows', oninput: (e) => map.antique(m, e.target.value / 100) });
        setExtra('antique', [h('button', { class: 'gt-what', onclick: () => openSheet('about', m.name, h('p', { class: 'gt-sub' }, [m.maker, when(m)].filter(Boolean).join(', ')), aboutMap(m)) }, icon('scroll'), h('span', {}, h('b', {}, m.name), h('small', {}, when(m)))), range, btn('close', 'Take the old map off', closeAntique)]);
        map.antiqueReady.then((b) => { if (dead || antique !== m) return; if (!b) { closeAntique(); say('That old map is not on this device yet.'); return; } layout(); map.fit([[Math.max(-179, b[0][0]), Math.max(-80, b[0][1])], [Math.min(179, b[1][0]), Math.min(84, b[1][1])]], 1200); });
      } else { besideEl.replaceChildren(h('div', { class: 'gt-head' }, h('h3', {}, m.name), btn('close', 'Close the old map', closeAntique)), viewer(m), h('div', { class: 'gt-body' }, h('p', { class: 'gt-sub' }, [m.maker, when(m)].filter(Boolean).join(', ')), aboutMap(m))); besideEl.hidden = false; root.classList.add('split'); layout(); if (m.view) map.setView({ ...m.view, ms: 800 }); }
    }
    function closeAntique() { if (!antique) return; antique = null; map.antique(null); setExtra('antique', null); besideEl.hidden = true; besideEl.replaceChildren(); root.classList.remove('split'); if (sheet === 'about') closeSheet(); layout(); }
    function viewer(m) { // a picture you can drag and pinch
      const img = h('img', { src: G.asset(m.img), alt: m.name, draggable: 'false' }), box = h('div', { class: 'gt-viewer', tabindex: '0', 'aria-label': 'Old map. Drag to move, pinch or scroll to zoom' }, img); let x = 0, y = 0, s = 1; const p = new Map();
      const put = () => { const r = box.getBoundingClientRect(), mx = r.width * (s - 1) / 2, my = r.height * (s - 1) / 2; x = clamp(x, -mx, mx); y = clamp(y, -my, my); img.style.transform = `translate(${x}px,${y}px) scale(${s})`; };
      const zoom = (f, cx, cy) => { const r = box.getBoundingClientRect(), k = clamp(s * f, 1, 10), q = k / s, ox = cx - r.left - r.width / 2, oy = cy - r.top - r.height / 2; x = ox - (ox - x) * q; y = oy - (oy - y) * q; s = k; put(); };
      box.addEventListener('pointerdown', (e) => { box.setPointerCapture(e.pointerId); p.set(e.pointerId, [e.clientX, e.clientY]); }); for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, (e) => p.delete(e.pointerId));
      box.addEventListener('pointermove', (e) => { const a = p.get(e.pointerId); if (!a) return; const was = [...p.values()].map((q) => [...q]); a[0] = e.clientX; a[1] = e.clientY; const is = [...p.values()]; if (is.length === 1) { x += is[0][0] - was[0][0]; y += is[0][1] - was[0][1]; put(); } else { const d = (q) => Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) || 1; zoom(d(is) / d(was), (is[0][0] + is[1][0]) / 2, (is[0][1] + is[1][1]) / 2); } });
      box.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY); }, { passive: false }); box.addEventListener('keydown', (e) => { if (e.key === '+' || e.key === '=' || e.key === '-') { const r = box.getBoundingClientRect(); zoom(e.key === '-' ? 0.7 : 1.4, r.left + r.width / 2, r.top + r.height / 2); e.stopPropagation(); } }); return box;
    }

    // ---------- guided journeys ----------
    const journeys = () => ['journeys-ancient', 'journeys-later'].flatMap((id) => (G.get(id) || {}).journeys || []).filter((j) => (j.steps || []).length > 1);
    const jYears = (j) => { const y = j.steps.map((s) => s.year).filter((v) => v != null); return y.length ? span(y[0], y[y.length - 1]) : ''; };
    function openJourneys() { openSheet('journeys', 'Guided journeys', h('div', { class: 'gt-list' }, journeys().map((j) => h('button', { class: 'gt-item', onclick: () => { closeSheet(); startJourney(j); } }, icon('walk'), h('span', {}, h('b', {}, j.name), h('small', {}, [jYears(j), j.steps.length + ' steps', j.status && j.status !== 'certain' && STATUS[j.status]].filter(Boolean).join(' · '))))))); }
    function startJourney(j) {
      stopPlay(); closeAntique(); clearPlan(); if (sheet) closeSheet(); journey = { j, i: -1, auto: 0, back: year }; offered = null; setExtra('offer', null); setExtra('era', null); map.markers('places', null); map.markers('infos', null); time.hidden = true; trip.hidden = false; layout();
      const s = j.steps, lon = s.map((p) => p.lon), lat = s.map((p) => p.lat); map.fit([[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], 0); goStep(0);
    }
    function endJourney() { if (!journey) return; clearTimeout(journey.auto); cancelAnimationFrame(journey.raf); journey = null; map.line('trip', null); map.line('trip-now', null); map.markers('trip', null); map.labels(set.names); time.hidden = false; trip.hidden = true; trip.replaceChildren(); layout(); marks(); }
    function goStep(i) {
      const J = journey; if (!J) return; const s = J.j.steps; i = clamp(i, 0, s.length - 1); const from = J.i, st = s[i]; J.i = i; clearTimeout(J.auto); cancelAnimationFrame(J.raf); if (st.year != null) setYear(st.year, { fade: 500 });
      const body = h('div', { class: 'gt-trip-t' }, h('small', {}, [`Step ${i + 1} of ${s.length}`, st.year != null && GM().yearText(st.year), (st.status && st.status !== 'certain' ? STATUS[st.status] : '')].filter(Boolean).join(' · ')), h('h3', {}, st.name), h('p', {}, st.text || ''), i === 0 && J.j.note && h('p', { class: 'gt-soft' }, J.j.note));
      const auto = btn(J.on ? 'pause' : 'play', J.on ? 'Pause the journey' : 'Play the journey', () => { J.on = !J.on; goStep(J.on && J.i === s.length - 1 ? 0 : J.i); }), dots = h('div', { class: 'gt-dots', 'aria-hidden': 'true' }, s.map((_, k) => h('i', { class: k <= i ? 'on' : '' })));
      const keep = trip.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null, pb = btn('prev', 'Step back', () => { J.on = false; goStep(i - 1); }), nb = i < s.length - 1 ? btn('next', 'Next step', () => { J.on = false; goStep(i + 1); }, 'Next', 'main') : btn('close', 'End the journey', endJourney, 'Finish', 'main'); pb.disabled = i === 0;
      trip.replaceChildren(h('div', { class: 'gt-head' }, h('h3', {}, J.j.name), btn('close', 'Leave the journey', endJourney)), dots, body, h('div', { class: 'gt-trip-b' }, pb, auto, nb)); if (keep) for (const b of trip.querySelectorAll('button')) if (b.getAttribute('aria-label') === keep) b.focus(); layout();
      map.markers('trip', s.slice(0, i + 1).map((p, k) => ({ lon: p.lon, lat: p.lat, kind: 'step', n: k + 1, label: k >= i - 1 ? p.name : '', always: true, data: k })).reverse(), (m) => { J.on = false; goStep(m.data); });
      const way = s.slice(0, i + 1).map((p) => [p.lon, p.lat]), dash = (p) => (p && p.status && p.status !== 'certain') || (J.j.status && J.j.status !== 'certain') ? [7, 6] : null; map.line('trip', way.slice(0, i), { alpha: 0.6, dash: dash(), width: 2 });
      const fitTo = [s[Math.max(0, i - 1)], st, s[Math.min(s.length - 1, i + 1)]].slice(i ? 0 : 1, i ? 2 : 3), lon = fitTo.map((p) => p.lon), lat = fitTo.map((p) => p.lat); let w = Math.min(...lon), e = Math.max(...lon); if (e - w > 180) [w, e] = [e, w]; const wide = e >= w ? e - w : e + 360 - w, m = Math.max(1.2, wide * 0.25), n = Math.max(1, (Math.max(...lat) - Math.min(...lat)) * 0.3);
      map.fit([[GM().wrap(w - m), Math.min(...lat) - n], [GM().wrap(e + m), Math.max(...lat) + n]], 1000);
      if (i > 0 && from === i - 1) { const t0 = performance.now(), leg = [way[i - 1], way[i]]; const draw = () => { if (dead || journey !== J || J.i !== i) return; const t = clamp((performance.now() - t0 - 250) / 1100, 0.001, 1); map.line('trip-now', leg, { part: t, arc: true, dash: dash(st), width: 3 }); if (t < 1) J.raf = requestAnimationFrame(draw); }; draw(); } else map.line('trip-now', i ? [way[i - 1], way[i]] : null, { arc: true, dash: dash(st), width: 3 });
      if (J.on) { if (i < s.length - 1) J.auto = later(() => goStep(J.i + 1), 3200 + (st.text || '').length * 45); else J.on = false; }
    }

    // ---------- going somewhere ----------
    function go(x) {
      if (!x || dead) return; endJourney(); if (sheet) closeSheet(); if (x.year != null) setYear(x.year, { ms: 500 });
      if (x.lon != null && x.lat != null) { map.setView({ lon: x.lon, lat: x.lat, zoom: x.zoom || 10, ms: x.ms == null ? 900 : x.ms }); map.pin('go', { lon: x.lon, lat: x.lat, kind: 'answer' }); later(() => map.pin('go', null), 5000); } else if (x.zoom) map.setView({ zoom: x.zoom, ms: 600 });
      if (x.era && !x.plan) loaded.then(() => { if (eras.has(x.era) && era !== x.era) pickEra(x.era); });
      if (x.plan) loaded.then(() => { for (const e of eras.values()) for (const p of e.d.pages) if (p.id === x.plan && p.overlay) return showPlan(e.id, p, true); });
      if (x.journey) loaded.then(() => { const j = journeys().find((k) => k.id === x.journey); if (j) startJourney(j); }); if (x.antique) loaded.then(() => { const m = maps().find((k) => k.id === x.antique); if (m) openAntique(m); });
    }
    offs.push(G.on('timemap', go));

    // ---------- loading: borders first, then the books, the rest when the map stands ----------
    year = clamp(Math.round(opt.year == null ? -1000 : opt.year), FROM, TODAY) || 1; makeScale(); paintYear(); globeIcon(); layout();
    const loaded = (async () => {
      const r = await G.need(['borders/index']); if (dead) return; const ix = r['borders/index'];
      if (ix) { years = [...ix.years].sort((a, b) => a - b); files = ix.files; makeScale(); setYear(year, { fade: 0 }); } else yearSmall.textContent = 'old borders are not on this device yet';
      await Promise.all((G.ERAS || ERAS).map((id) => G.need(['eras/' + id]).then(() => { if (!dead) addEra(id); }))); if (dead) return; await G.need(['journeys-ancient', 'journeys-later', 'antique/index']); await G.need(['disputed']); if (!dead) quarrelCheck();
    })();

    const api = {
      map, el: root, go, loaded, show() { root.hidden = false; layout(); map.resize(); }, hide() { stopPlay(); if (journey) { journey.on = false; clearTimeout(journey.auto); } root.hidden = true; }, resize() { layout(); map.resize(); },
      back() { if (sheet) closeSheet(); else if (journey) endJourney(); else if (antique) closeAntique(); else if (plan) dropPlan(); else return false; return true; },
      setYear: (y) => setYear(y), state: () => ({ year, snap, shownSnap, era, sheet, playing: !!playing, plan: plan && plan.page.id, planNow: plan && plan.now && plan.now.map((p) => p.name), antique: antique && antique.id, journey: journey && [journey.j.id, journey.i], who: who && { done: who.done, runs: who.runs.map((x) => [x.name, x.from, x.to]) } }),
      destroy() { if (dead) return; stopPlay(); dead = true; cancelAnimationFrame(tween); if (journey) cancelAnimationFrame(journey.raf); timers.forEach(clearTimeout); offs.forEach((f) => f()); ro.disconnect(); map.destroy(); root.remove(); },
    };
    return api;
  }
  window.GeoTime = window.GeoTimeMap = { mount };
})();
