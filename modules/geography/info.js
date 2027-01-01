// GEOGRAPHY reader: the illustrated textbook that opens over any screen.
//   GEO.emit('info', { era, page })   a page (page left out = the chapter list of that era)
//   GEO.emit('info', { item })        one place: picture, fact, tips, sources, and the textbook pages near it
//   GEO.emit('info', { list })        several places stacked on one spot: pick one
//   GEO.emit('info', { dispute })     a disputed border: { name, note }
//   GEO.emit('info', {})              the shelf with every era
// A page shows text, a picture with its credit, a small map with the page's overlay, a chart drawn here by hand (no chart
// library), a quiz, the sources, and "Show on the time map".
(() => {
  const GEO = window.GEO, L = () => window.GeoLogic;
  const STATUS = { approx: ['Approximate', 'The spot or the date is an estimate.'], traditional: ['Traditional', 'Tradition places it here. Archaeology has not confirmed it.'], disputed: ['Disputed', 'Experts or communities disagree about this.'] };
  const KIND = { shape: 'Shape', border: 'Borders', word: 'Name', story: 'Story', neighbour: 'Neighbours', number: 'Numbers' };

  const allEras = async () => { const got = await GEO.need(GEO.ERAS.map((e) => 'eras/' + e)); return GEO.ERAS.map((e) => got['eras/' + e]).filter((e) => e && Array.isArray(e.pages)); };
  const eraOf = async (id) => (await GEO.need(['eras/' + id]))['eras/' + id];
  // who made each picture: from data/credits.js and data/credits-*.js, keyed by the picture's own path
  const CREDIT_FILES = ['credits', 'credits-game', 'credits-places', 'credits-ancient', 'credits-later', 'credits-map']; // only files that exist: a missing one is a failed request each time
  function creditRows(f) { // the files come from several hands: a list, or an object holding lists
    if (!f) return []; if (Array.isArray(f)) return f;
    const out = []; for (const [k, v] of Object.entries(f)) { if (Array.isArray(v)) out.push(...v); else if (v && typeof v === 'object') out.push(Object.assign({ file: k }, v)); } return out;
  }
  let credits = null;
  const loadCredits = async () => { if (credits) return credits; const got = await GEO.need(CREDIT_FILES); return (credits = CREDIT_FILES.flatMap((id) => creditRows(got[id]).map((r) => (typeof r === 'string' ? { name: r } : r)))); };
  const creditText = (r) => [r.title || r.name || r.what || '', r.author || r.maker || r.by || r.who || '', r.licence || r.license || ''].filter(Boolean).join(', ');
  const norm = (p) => String(p || '').replace(/^data\//, '');
  const creditFor = (pic) => (credits || []).find((r) => [r.file, r.path, r.pic, r.img].some((p) => p && norm(p) === norm(pic)) || (Array.isArray(r.files) && r.files.some((p) => norm(p) === norm(pic))));

  const badge = (h, status) => (STATUS[status] ? h('span', { class: 'geo-badge ' + status, title: STATUS[status][1] }, STATUS[status][0]) : null);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\.|^en\./, '') + decodeURIComponent(new URL(u).pathname).replace(/^\/wiki\//, ': ').replace(/_/g, ' ').slice(0, 60); } catch { return String(u); } };
  function sources(h, src) {
    const l = [].concat(src || []).filter((u) => /^https?:\/\//.test(u)); if (!l.length) return null;
    return h('details', { class: 'geo-src' }, h('summary', {}, `Sources (${l.length})`), h('ul', {}, ...l.map((u) => h('li', {}, h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, host(u))))));
  }
  function figure(h, pic, alt, credit) {
    const cap = h('figcaption', {}), img = h('img', { src: GEO.asset(pic), alt: alt || '', loading: 'lazy' }), f = h('figure', { class: 'geo-fig' }, img, cap);
    const say = () => { const c = credit || (creditFor(pic) ? creditText(creditFor(pic)) : ''); cap.textContent = c ? 'Picture: ' + c : ''; cap.hidden = !c; };
    say(); if (!credit) loadCredits().then(say);
    img.addEventListener('error', () => f.remove()); // a missing picture leaves no hole
    return f;
  }

  // ---------- charts ----------
  const svg = (tag, attrs, ...kids) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, v); for (const k of kids) if (k) el.append(k.nodeType ? k : document.createTextNode(String(k))); return el; };
  const short = (v) => (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : Math.abs(v) >= 1e4 ? Math.round(v / 1e3) + 'k' : Number.isInteger(v) ? v.toLocaleString('en-US') : String(+v.toFixed(2)));
  const asYear = (x) => { const m = /^\s*(?:c\.\s*)?(?:(AD|CE|BC|BCE)\s*)?(-?\d{1,4})\s*(AD|CE|BC|BCE)?\s*$/i.exec(String(x)); if (!m) return null; const era = (m[1] || m[3] || '').toUpperCase(); return era[0] === 'B' ? -m[2] : +m[2]; };
  function niceTop(v) { const p = Math.pow(10, Math.floor(Math.log10(v || 1))); for (const k of [1, 1.5, 2, 3, 4, 5, 6, 8, 10]) if (k * p >= v) return k * p; return 10 * p; }
  function chart(h, c) {
    const n = Math.min((c.x || []).length, (c.y || []).length); if (!n) return null;
    const rows = Array.from({ length: n }, (_, i) => ({ x: String(c.x[i]), y: Number(c.y[i]), r: Array.isArray((c.range || [])[i]) && c.range[i].every(Number.isFinite) ? c.range[i] : null })).filter((r) => Number.isFinite(r.y)); if (!rows.length) return null;
    const box = h('div', { class: 'geo-chart geo-c-' + c.type }), src = [].concat(c.src || []).filter((u) => /^https?:/.test(u));
    const fig = h('figure', { class: 'geo-fig chart' }, h('figcaption', { class: 'geo-topline' }, h('b', {}, c.title || ''), c.unit && c.type !== 'timeline' ? h('span', {}, c.unit) : null), box, src.length ? h('a', { class: 'geo-small', href: src[0], target: '_blank', rel: 'noopener noreferrer' }, 'Figures: ' + host(src[0])) : null);
    if (c.type === 'timeline') {
      rows.sort((a, b) => a.y - b.y);
      box.append(h('ol', {}, ...rows.map((r) => h('li', {}, h('b', {}, L().yearText(r.y)), h('span', {}, r.x)))));
    } else if (c.type === 'line' && rows.length > 2) lineChart(box, rows, c);
    else {
      const top = Math.max(...rows.map((r) => Math.max(Math.abs(r.y), r.r ? r.r[1] : 0))) || 1, pc = (v) => 100 * Math.abs(v) / top;
      box.append(h('ul', {}, ...rows.map((r) => h('li', {}, h('span', {}, r.x), h('i', {}, h('u', { style: `width:${Math.max(0.5, pc(r.y))}%` }), r.r ? h('em', { style: `left:${pc(r.r[0])}%;width:${Math.max(0.8, pc(r.r[1]) - pc(r.r[0]))}%` }) : null), h('b', {}, short(r.y), r.r ? h('small', {}, ` (${short(r.r[0])} to ${short(r.r[1])})`) : null)))));
      if (rows.some((r) => r.r)) box.append(h('p', { class: 'geo-small' }, 'The light band shows how far the estimates reach.'));
    }
    return fig;
  }
  function lineChart(box, rows, c) {
    const years = rows.map((r) => asYear(r.x)), timed = years.every((y) => y !== null) && years.every((y, i) => !i || y > years[i - 1]);
    let lastW = 0;
    function draw(W) {
      if (W < 60 || W === lastW) return; lastW = W;
      const H = 210, l = 44, r = 14, t = 22, b = 26, top = niceTop(Math.max(...rows.map((p) => p.y)));
      const px = (i) => l + (W - l - r) * (timed ? (years[i] - years[0]) / (years[years.length - 1] - years[0]) : i / (rows.length - 1)), py = (v) => t + (H - t - b) * (1 - v / top);
      const s = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${c.title}. ${rows.map((p) => `${p.x}: ${short(p.y)}`).join('; ')}` });
      for (const g of [0, 0.5, 1]) { const y = py(top * g); s.append(svg('line', { x1: l, x2: W - r, y1: y, y2: y, class: 'geo-gridline' }), svg('text', { x: l - 7, y: y + 4, 'text-anchor': 'end' }, short(top * g))); }
      const path = rows.map((p, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(p.y).toFixed(1)}`).join('');
      s.append(svg('path', { d: `${path}L${px(rows.length - 1)},${py(0)}L${px(0)},${py(0)}Z`, class: 'area' }), svg('path', { d: path, class: 'line' }));
      let edge = -99; // x labels only where they fit
      rows.forEach((p, i) => { const x = px(i), w = p.x.length * 7.4, last = i === rows.length - 1, at = last ? Math.min(x, W - r - w / 2 + 8) : i ? x : Math.max(x, l + w / 2 - 12); if (at - w / 2 > edge + 8 && (last || at + w / 2 < px(rows.length - 1) - rows[rows.length - 1].x.length * 7.4 - 2)) { s.append(svg('text', { x: at, y: H - 7, 'text-anchor': 'middle' }, p.x)); edge = at + w / 2; } });
      const dot = svg('circle', { r: 4.5, class: 'dot' }), tag = svg('text', { class: 'tag' });
      const show = (i) => { const x = px(i), y = py(rows[i].y), text = `${rows[i].x}: ${short(rows[i].y)}`, half = text.length * 3.9; dot.setAttribute('cx', x); dot.setAttribute('cy', y); tag.textContent = text; tag.setAttribute('text-anchor', 'middle'); tag.setAttribute('x', Math.min(W - r - half, Math.max(l + half, x))); tag.setAttribute('y', Math.max(14, y - 11)); };
      show(rows.reduce((m, p, i) => (p.y > rows[m].y ? i : m), 0));
      s.addEventListener('pointermove', (e) => { const x = e.clientX - s.getBoundingClientRect().left; let m = 0; rows.forEach((_, i) => { if (Math.abs(px(i) - x) < Math.abs(px(m) - x)) m = i; }); show(m); });
      s.append(dot, tag); box.replaceChildren(s);
    }
    const ro = new ResizeObserver(() => { if (box.isConnected) draw(Math.floor(box.clientWidth)); }); ro.observe(box);
  }

  // ---------- quiz ----------
  function quiz(h, list, key) {
    const qs = (list || []).filter((q) => q && q.q && q.a && (q.wrong || []).length); if (!qs.length) return null;
    const rnd = L().rng(key), score = h('p', { class: 'geo-say', 'aria-live': 'polite' }); let got = 0, n = 0;
    return h('section', { class: 'geo-quiz' }, h('h3', {}, 'Check yourself'), ...qs.map((q, qi) => {
      const box = h('div', { class: 'geo-opts' });
      for (const o of L().shuffle([q.a, ...q.wrong], rnd)) box.append(h('button', { dataset: o === q.a ? { act: 'right' } : {}, onclick: (e) => {
        if (box.dataset.done) return; box.dataset.done = '1'; n++; if (o === q.a) got++;
        e.currentTarget.classList.add(o === q.a ? 'geo-right' : 'geo-wrong'); for (const b of box.children) { if (b.textContent === q.a) b.classList.add('geo-right'); b.disabled = true; }
        if (n === qs.length) score.textContent = `${got} of ${n} right.`;
      } }, o));
      return h('div', { class: 'geo-q' }, h('p', {}, `${qi + 1}. ${q.q}`), box);
    }), score);
  }

  // ---------- the reader ----------
  function mount(ctx) {
    const { h, btn, icon } = GEO.ui;
    let el = null, mini = null, trail = [], token = 0, from = null;
    const dropMap = () => { if (mini) { try { mini.destroy(); } catch {} mini = null; } };
    function close() { if (!el) return false; dropMap(); el.remove(); el = null; trail = []; token++; ctx.el.classList.remove('reading'); if (ctx.moved) ctx.moved(); if (from && from.isConnected) from.focus({ preventScroll: true }); return true; }
    function back() { if (!el) return false; trail.pop(); const x = trail.pop(); if (x) open(x, true); else close(); return true; }
    function shell(title, body, foot) {
      dropMap();
      const scroll = h('div', { class: 'geo-read-b' }, h('i', { class: 'geo-read-at', 'aria-hidden': 'true' }), body);
      const kids = [h('header', { class: 'geo-bar' }, trail.length > 1 ? btn('', { icon: 'back', cls: 'geo-ic', label: 'Back', act: 'read-back', onclick: back }) : null, h('span', { class: 'geo-bar-t' }, title), btn('', { icon: 'close', cls: 'geo-ic', label: 'Close', act: 'read-close', onclick: close })), scroll, foot ? h('footer', { class: 'geo-acts' }, foot) : null].filter(Boolean);
      if (!el) { from = document.activeElement; el = h('aside', { class: 'geo-reader', role: 'dialog', 'aria-label': 'Textbook', tabindex: '-1' }); ctx.el.append(el); ctx.el.classList.add('reading'); el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }); }
      el.replaceChildren(...kids); el.focus({ preventScroll: true });
    }
    async function open(x, again) {
      x = x || {}; trail.push(x); const my = ++token;
      if (!again && trail.length > 30) trail = trail.slice(-30);
      if (x.list && x.list.length) return shell('HERE', h('ul', { class: 'geo-list' }, ...x.list.map((it) => h('li', {}, h('button', { onclick: () => open({ item: it }) }, h('span', { class: 'geo-li-t' }, it.name), h('span', { class: 'geo-li-d' }, catLabel(it)))))));
      if (x.item) { place(x.item, my); return; }
      if (x.dispute) return shell('DISPUTED BORDER', h('article', { class: 'geo-read' }, h('h2', {}, x.dispute.name), h('p', {}, badge(h, 'disputed')), h('p', {}, x.dispute.note || STATUS.disputed[1])));
      const wait = setTimeout(() => { if (my === token) shell('TEXTBOOK', h('p', { class: 'geo-note' }, 'Opening the book...')); }, 150);
      if (x.era) {
        const era = await eraOf(x.era); clearTimeout(wait); if (my !== token) return;
        if (!era) return shell('TEXTBOOK', h('p', { class: 'geo-note' }, 'This chapter is not on this device.'));
        const p = x.page && (era.pages || []).find((q) => q.id === x.page);
        return p ? page(era, p) : chapters(era);
      }
      const eras = await allEras(); clearTimeout(wait); if (my !== token) return;
      const trips = eras.length ? await journeys() : null; if (my !== token) return;
      shell('TEXTBOOK', eras.length ? h('div', {}, h('p', { class: 'geo-say' }, `${eras.length} era${eras.length === 1 ? '' : 's'}, ${eras.reduce((a, e) => a + e.pages.length, 0)} pages.`), h('ul', { class: 'geo-list tall' }, ...eras.sort((a, b) => a.from - b.from).map((e) => h('li', {}, h('button', { dataset: { act: 'era' }, onclick: () => open({ era: e.id }) }, h('span', { class: 'geo-li-t' }, e.name), h('span', { class: 'geo-li-d' }, `${L().yearSpan(e.from, e.to)}, ${e.pages.length} pages`))))), trips) : h('p', { class: 'geo-note' }, 'No textbook pages are on this device yet.'));
    }
    const GROUP = { exodus: 'The Exodus: three disputed routes', paul: 'The journeys of Paul' };
    async function journeys(want) { // routes that belong together sit under one heading
      const got = await GEO.need(['journeys-ancient', 'journeys-later']), all = ['journeys-ancient', 'journeys-later'].flatMap((f) => (got[f] || {}).journeys || []).filter((j) => (j.steps || []).length > 1 && (!want || j.era === want)); if (!all.length) return null;
      const row = (j) => h('li', {}, h('button', { dataset: { act: 'journey' }, onclick: () => { close(); GEO.emit('timemap', { journey: j.id }); } }, h('span', { class: 'geo-li-t' }, j.name), h('span', { class: 'geo-li-d' }, [L().yearSpan(j.steps[0].year, j.steps[j.steps.length - 1].year), `${j.steps.length} steps`, (STATUS[j.status] || [])[0]].filter(Boolean).join(', '))));
      const done = new Set(), out = []; let loose = [];
      const flush = () => { if (loose.length) out.push(h('ul', { class: 'geo-list tall' }, ...loose.map(row))); loose = []; };
      for (const j of all) { if (done.has(j)) continue; const mates = j.group ? all.filter((x) => x.group === j.group) : []; if (mates.length < 2) { loose.push(j); continue; }
        flush(); mates.forEach((x) => done.add(x)); out.push(h('section', { class: 'geo-group' }, h('h4', {}, GROUP[j.group] || 'These belong together'), h('ul', { class: 'geo-list tall' }, ...mates.map(row)))); }
      flush(); return h('div', {}, h('h3', {}, 'Guided journeys on the time map'), ...out);
    }
    const catLabel = (it) => (GEO.CATS.find((c) => c.id === it.cat) || {}).label || '';

    function chapters(era) {
      const trips = h('div', {}); journeys(era.id).then((x) => { if (x) trips.append(x); });
      shell(era.name, h('div', {}, h('p', { class: 'geo-lede' }, era.intro || ''), h('ul', { class: 'geo-list tall' }, ...(era.pages || []).map((p, i) => h('li', {}, h('button', { dataset: { act: 'page' }, onclick: () => open({ era: era.id, page: p.id }) }, h('span', { class: 'geo-li-n' }, i + 1), h('span', { class: 'geo-li-t' }, p.title), h('span', { class: 'geo-li-d' }, Number.isFinite(p.year) ? L().yearSpan(p.year, p.yearTo) : ''))))), trips),
        [timeBtn({ year: era.from > 0 ? era.from : (era.pages[0] || {}).year || era.from, lon: (era.view || {}).lon, lat: (era.view || {}).lat })]);
    }
    const timeBtn = (x) => btn('Time map', { icon: 'time', label: 'Show on the time map', act: 'timemap', onclick: () => { close(); GEO.emit('timemap', x); } });

    function page(era, p) {
      const i = era.pages.indexOf(p), prev = era.pages[i - 1], nxt = era.pages[i + 1], text = [].concat(p.text || []);
      const parts = p.overlay && Array.isArray(p.overlay.parts) ? p.overlay.parts : [], hasMap = Number.isFinite(p.lat) && Number.isFinite(p.lon) || parts.length;
      const mapBox = hasMap ? h('div', { class: 'geo-mini' }) : null, keyed = parts.length > 1 || parts.some((q) => STATUS[q.status] || q.note);
      const keys = keyed ? h('ul', { class: 'geo-legend' }, ...parts.map((q, k) => h('li', {}, h('button', { class: 'geo-key', style: `--c:${HUES[k % HUES.length]}`, dataset: { act: 'key' }, 'aria-pressed': 'false', onclick: () => choose(k) },
        h('b', { class: 'geo-key-n' }, k + 1), h('span', { class: 'geo-key-t' }, h('span', {}, q.name), Number.isFinite(q.from) ? h('small', {}, L().yearSpan(q.from, q.to)) : null, badge(h, q.status)), q.note ? h('span', { class: 'geo-key-d' }, q.note) : null)))) : null;
      let chosen = -1;
      const choose = (k) => { chosen = chosen === k ? -1 : k; [...keys.querySelectorAll('button')].forEach((b, n) => { b.setAttribute('aria-pressed', String(n === chosen)); b.classList.toggle('geo-dim', chosen >= 0 && n !== chosen); }); if (mapBox.paint) mapBox.paint(chosen); };
      const body = h('article', { class: 'geo-read' }, h('p', { class: 'geo-when' }, [Number.isFinite(p.year) ? L().yearSpan(p.year, p.yearTo) : '', era.name].filter(Boolean).join(' · '), badge(h, p.status)), h('h2', {}, p.title), p.note ? h('p', { class: 'geo-note' }, p.note) : null,
        text[0] ? h('p', { class: 'geo-lede' }, text[0]) : null, p.pic ? figure(h, p.pic, p.picAlt || p.title, p.picCredit) : null, ...text.slice(1, 3).map((t) => h('p', {}, t)),
        mapBox ? h('figure', { class: 'geo-fig map' }, mapBox, h('figcaption', {}, [p.overlay && p.overlay.label ? p.overlay.label : 'Where it was', keyed && parts.length > 1 ? '. Tap a line below to see it on its own.' : ''].join('')), keys) : null,
        ...text.slice(3).map((t) => h('p', {}, t)), p.chart ? chart(h, p.chart) : null, quiz(h, p.quiz, p.id), sources(h, p.src));
      shell(`${i + 1} of ${era.pages.length}`, body, [prev ? btn('', { icon: 'back', cls: 'geo-ic', label: 'Page before: ' + prev.title, act: 'prev', onclick: () => swap(era, prev) }) : null, Number.isFinite(p.year) ? timeBtn({ year: p.year, lon: p.lon, lat: p.lat }) : null, nxt ? btn('NEXT PAGE', { main: true, act: 'next-page', onclick: () => swap(era, nxt) }) : btn('ALL CHAPTERS', { main: true, onclick: () => swap(era, null) })]);
      if (mapBox) miniMap(mapBox, p, parts);
    }
    function swap(era, p) { trail.pop(); const was = trail[trail.length - 1]; if (!p && was && was.era === era.id && !was.page) trail.pop(); open({ era: era.id, page: p ? p.id : undefined }); }

    // the small map inside a page: still until you ask to move it, so it never traps your scrolling finger
    // every part has its own colour and its own number, so nobody has to tell two greens apart
    const HUES = ['#ffc400', '#1de9b6', '#ff9bd2', '#7fb2ff', '#ff7a3d', '#b6f03c', '#c792ff', '#ffffff', '#ff5d6e', '#4fe0ff', '#d9b98a'];
    async function miniMap(box, p, parts) {
      if (!window.GeoMap) return box.closest('figure').remove();
      const my = token; await GEO.need(['world']); if (my !== token || !box.isConnected) return;
      const view = h('div', { class: 'geo-mini-m' }); box.append(view);
      try { mini = window.GeoMap.create(view, { globe: false, onTap() {} }); } catch (e) { console.error(e); return box.closest('figure').remove(); }
      const free = btn('Move the map', { cls: 'geo-free', onclick: () => { box.classList.toggle('free'); free.textContent = box.classList.contains('free') ? 'Lock the map' : 'Move the map'; } }); box.append(free);
      const pts = [], said = []; mini.labels(true);
      const shapes = parts.map((q) => { const l = q.line || q.poly; if (!Array.isArray(l) || l.length < 2) return null; return { q, pts: q.poly && String(l[0]) !== String(l[l.length - 1]) ? [...l, l[0]] : l }; });
      for (const s of shapes) if (s) { // its number goes on the corner that is furthest from the other numbers
        const cos = Math.cos(s.pts[0][1] * Math.PI / 180), gap = (a) => Math.min(...said.map((b) => Math.hypot((a[0] - b[0]) * cos, a[1] - b[1]))); s.at = said.length ? s.pts.reduce((m, a) => (gap(a) > gap(m) ? a : m)) : s.pts[0]; said.push(s.at); pts.push(...s.pts);
      }
      const each = (only, fn) => shapes.forEach((s, k) => { if (s) fn(s, k, only === k, only >= 0 && only !== k, HUES[k % HUES.length]); });
      box.paint = (only) => { // all the lines first, then the numbers on top of them
        each(only, (s, k, on, off, color) => mini.line('o' + k, s.pts, { arc: false, fill: !!s.q.poly && (on || (only < 0 && shapes.length < 5)), color, alpha: off ? 0.22 : 1, width: on ? 3.5 : 2.2, dash: s.q.status && s.q.status !== 'certain' ? [6, 5] : undefined }));
        each(only, (s, k, on, off, color) => mini.line('n' + k, shapes.length > 1 && !off ? [s.at, s.at] : null, { arc: false, color, alpha: 0, label: String(k + 1) }));
      };
      box.paint(-1);
      if (Number.isFinite(p.lat) && Number.isFinite(p.lon)) { if (shapes.filter(Boolean).length < 4) mini.pin('answer', { lon: p.lon, lat: p.lat, kind: 'answer' }); pts.push([p.lon, p.lat]); }
      const b = L().boxOf(pts), wide = Math.max(b[2] - b[0], b[3] - b[1]), small = wide < 1 && parts.length, near = wide < 0.1 ? 0.001 : 0.02, pw = small ? near : Math.max(parts.length ? 2 : 14, (b[2] - b[0]) * 0.15), ph = small ? near : Math.max(parts.length ? 1.5 : 9, (b[3] - b[1]) * 0.15);
      mini.fit([[b[0] - pw, Math.max(-84, b[1] - ph - (small ? 0.3 * (b[3] - b[1]) : 0))], [b[2] + pw, Math.min(84, b[3] + ph)]], 0);
    }

    function place(it, my) {
      const more = h('div', {}), study = window.GEO.study ? GEO.study.mastery(it.id) : 0;
      shell(catLabel(it).toUpperCase() || 'PLACE', h('article', { class: 'geo-read' }, h('h2', {}, it.name), it.aka && it.aka.length ? h('p', { class: 'geo-small' }, 'Also: ' + it.aka.join(', ')) : null, ctx.placeCard(it, { tip: true, own: true }),
        h('p', { class: 'geo-small' }, study ? `You know this place ${Math.round(study * 100)}%.` : 'Not studied yet.'), more, sources(h, it.src)),
      [Number.isFinite(it.year) ? timeBtn({ year: it.year, lon: it.lon, lat: it.lat }) : null].filter(Boolean));
      allEras().then((eras) => { // textbook pages close by, the place's own era first
        if (my !== token) return; const GM = window.GeoMath, l = [];
        for (const e of eras) for (const p of e.pages) { if (!Number.isFinite(p.lat)) continue; const d = GM.miles([p.lon, p.lat], [it.lon, it.lat]), own = e.id === it.sub || e.id === it.era; if (d < 60 || (own && d < 250)) l.push([d - (own ? 200 : 0), e, p]); }
        l.sort((a, b) => a[0] - b[0]);
        if (l.length) more.append(h('h3', {}, 'In the textbook'), h('ul', { class: 'geo-list tall' }, ...l.slice(0, 4).map(([, e, p]) => h('li', {}, h('button', { onclick: () => open({ era: e.id, page: p.id }) }, h('span', { class: 'geo-li-t' }, p.title), h('span', { class: 'geo-li-d' }, Number.isFinite(p.year) ? L().yearSpan(p.year, p.yearTo) : e.name))))));
      });
    }
    return { open, close, back, get isOpen() { return !!el; }, destroy() { close(); } };
  }

  window.GeoInfo = { mount, figure, badge, loadCredits, creditText, STATUS, KIND, CREDIT_FILES };
})();
