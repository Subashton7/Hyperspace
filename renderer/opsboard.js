// OPERATIONS is a board of widgets that looks like the old OPERATIONS page (CLASSIC below is that page) and can be rearranged.
// The board is an ORDER of widgets: each takes the first place it fits and neighbours stretch over what is left, so there are
// no gaps to fill by hand (opsboard-pack.js). Drag a widget by its title: the others make room while you move.
// EDIT BOARD opens the shelf at the side: what is on the board and what is not, click or drag to add. While it is open a widget
// can be grabbed anywhere, and shows its sizes. UNDO takes back any change.
// Saved as 'opsBoard' in the app's small state file (hs.uiState) and in localStorage: { v: 2, items: [{ id, s, part }] } in order.
// (v 1 had x and y: read in reading order, nothing is lost.)
// Each old panel is MOVED into its widget, so the code that fills it keeps working. Panels that are not on the board wait in a
// hidden box (#ops-store), where they neither draw nor ask for data.
// A link to a panel that is not on the board (FIND, an alert, a tile) opens it up on its own, with BACK TO THE BOARD.
// Widget list + compact drawings: opsboard-mini.js. The phone page and DEEP SCAN's second-screen window keep the old layout.
(() => {
  const view = document.getElementById('view-nexus');
  if (!view || hs.remote || new URLSearchParams(location.search).get('deep') === '1' || !window.hsBoardParts) return;
  const { list: MODS, DO } = window.hsBoardParts, { pack, options, nearest } = window.hsBoardPack;
  const mod = (id) => MODS.find((m) => m.id === id);
  // columns (of 4) x half rows
  const DIM = { S: [1, 2], T: [1, 4], M: [2, 2], L: [2, 4], W: [4, 4], XL: [4, 8] };
  const SAY = { S: 'Small: just the key numbers', T: 'Tall', M: 'Medium: the key numbers and a bit more', L: 'Large: everything', W: 'Full width', XL: 'The whole board: everything' };
  const sizesOf = (m) => Object.keys(DIM).filter((s) => m.sizes.includes(s));
  const isReal = (m, s) => !!m.sel && (m.real || ['T', 'L', 'W', 'XL']).includes(s);
  const KEY = 'opsBoard';
  const CLASSIC = [['status', 'W'], ['tiles', 'W'], ['shield', 'T'], ['mandala', 'L'], ['vitals', 'T'], ['apps', 'W'], ['cards', 'W'], ['entities', 'W'], ['modes', 'S'], ['cooling', 'M'], ['power', 'S']];

  // ---------- frame ----------
  const mk = (tag, cls, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };
  const store = mk('div', ''); store.id = 'ops-store'; store.hidden = true;
  const root = mk('div', 'ob', '<header class="ob-top"><b class="ob-name"></b><span class="ob-help"></span><button class="ob-undo" hidden>↶ UNDO</button><button class="ob-classic" hidden title="The old OPERATIONS page, as widgets. UNDO brings your board back">CLASSIC LAYOUT</button><button class="ob-reset" hidden title="Takes every widget off. UNDO brings them back">CLEAR</button><button class="ob-back" hidden>◂ BACK TO THE BOARD</button><button class="ob-add" hidden>+ KEEP ON THE BOARD</button><button class="ob-edit"></button></header><div class="ob-main"><div class="ob-grid"></div><aside class="ob-shelf" aria-label="Widgets" hidden></aside></div><div class="ob-peek" hidden></div>');
  const q = (c) => root.querySelector(c);
  const grid = q('.ob-grid'), peekBox = q('.ob-peek'), shelf = q('.ob-shelf');
  view.classList.add('ob-on');
  // deepscan.js re-appends #deep whenever it is not OPERATIONS' last child. It lives in a widget now, so for that one
  // check it always counts as last.
  const deep = document.getElementById('deep');
  if (deep) Object.defineProperty(view, 'lastElementChild', { configurable: true, get: () => deep });
  store.append(...view.children);
  view.append(root, store);

  const els = new Map(); // widget id -> its real panel(s)
  function find(m) {
    if (!m.sel) return [];
    let l = els.get(m.id);
    if (!l?.length) { l = [...document.querySelectorAll(m.sel)].filter((e) => view.contains(e)); els.set(m.id, l); }
    return l;
  }
  const evict = (b) => { for (const m of MODS) for (const e of find(m)) if (b.contains(e)) store.append(e); }; // real panels go back to the hidden box before anything is emptied
  // things other code adds to OPERATIONS later: known ones are widgets already, anything else becomes one
  function adopt(el) {
    store.append(el);
    if (!el.matches('script, style, template') && !MODS.some((m) => m.sel && el.matches(m.sel))) {
      if (!el.id) el.id = `ops-extra-${MODS.length}`;
      const title = (el.querySelector('.panel-head, summary, h2, h3')?.textContent || el.id).trim().slice(0, 28).toUpperCase();
      MODS.push({ id: `x-${el.id}`, group: 'APPS', title, icon: '◌', about: 'added by a module', sel: `#${CSS.escape(el.id)}`, sizes: ['M', 'L', 'XL'], real: ['M', 'L', 'XL'], def: 'L' });
    }
    queue();
  }
  new MutationObserver((ms) => { for (const r of ms) for (const el of r.addedNodes) if (el.nodeType === 1 && el.parentElement === view && el !== root && el !== store && !['fixed', 'absolute'].includes(getComputedStyle(el).position)) adopt(el); }).observe(view, { childList: true });
  const usable = (m) => !(m.acer && document.body.classList.contains('no-acer')) && (m.map ? !!window.hsMaps : !m.sel || find(m).length > 0);

  // ---------- saved board ----------
  function clean(list) {
    const seen = new Set(), out = [];
    for (const i of Array.isArray(list) ? list.slice(0, 80) : []) {
      if (!i || typeof i.id !== 'string' || !Object.hasOwn(DIM, i.s) || seen.has(i.id)) continue;
      seen.add(i.id);
      const m = mod(i.id), it = { id: i.id, s: m && !m.sizes.includes(i.s) ? m.def : i.s };
      if (typeof i.part === 'string') it.part = i.part;
      out.push(it);
    }
    return out;
  }
  const classic = () => clean(CLASSIC.map(([id, s]) => ({ id, s })));
  function load(o) {
    if (o?.v === 2 && Array.isArray(o.items)) return clean(o.items);
    const old = Array.isArray(o?.items) ? o.items.filter(Boolean) : [];
    return old.length ? clean([...old].sort((a, b) => (a.y || 0) - (b.y || 0) || (a.x || 0) - (b.x || 0))) : classic();
  }
  function save() { const v = { v: 2, items }; try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} try { hs.uiStateSet?.(KEY, v); } catch {} }
  let items = [];
  try { items = load(hs.uiState?.[KEY] || JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { items = classic(); }

  // ---------- fitting widgets into the grid ----------
  // a narrow window shows the same widgets two across (nothing saved changes)
  const colsNow = () => (!root.clientWidth || root.clientWidth >= 900 ? 4 : 2);
  function box(id, s, cols = colsNow()) {
    let [w, h] = mod(id)?.dim?.[s] || DIM[s];
    if (cols === 2 && w === 4 && h < 4) h *= 2; // a full-width strip needs the height instead
    return { id, w: Math.min(cols, w), h };
  }
  const shown = () => items.filter((i) => mod(i.id) && usable(mod(i.id)));
  const layout = () => { const cols = colsNow(); return { cols, ...pack(shown().map((i) => box(i.id, i.s, cols)), cols) }; };
  // puts it in the order just before / after the widget it landed next to (widgets that are not showing keep their place)
  function insert(it, k) {
    const others = shown().filter((i) => i !== it), before = others[k], rest = items.filter((i) => i !== it);
    rest.splice(before ? rest.indexOf(before) : others.length ? rest.indexOf(others.at(-1)) + 1 : rest.length, 0, it);
    items = rest;
  }
  function settle(it, spot) { // as close to that corner as the board allows
    const cols = colsNow(), others = shown().filter((i) => i !== it);
    insert(it, nearest(options(others.map((i) => box(i.id, i.s, cols)), box(it.id, it.s, cols), cols), { spot }).k);
  }

  // ---------- drawing ----------
  const cells = new Map(); // id -> { el, body, size, live (a mounted widget), html, data, asked }
  let peek = null, peekLive = null, pending = false, shownDrawers = new Set(), lastCols = 0, lastShape = '', edit = false, drag = null;
  function queue() { if (!pending) { pending = true; setTimeout(() => { pending = false; if (drag) queue(); else render(); }, drag ? 200 : 0); } }
  const pic = (id, s) => { const [w, h] = mod(id).dim?.[s] || DIM[s]; return `<i style="width:${w * 5 + 1}px;height:${Math.max(4, Math.round(h * 2.5))}px"></i>`; };
  const sizeBtn = (m, s) => `<button data-size="${s}" title="${SAY[s]}" aria-label="${SAY[s]}">${pic(m.id, s)}</button>`;
  function cell(m) {
    const el = mk('section', 'ob-w', `<header class="ob-bar-t" title="Drag to move"><span>${esc(m.title)}</span><nav>${sizesOf(m).map((s) => sizeBtn(m, s)).join('')}<button data-up title="Open it up on its own" aria-label="Open it up on its own">⤢</button><button data-x title="Take it off the board" aria-label="Take it off the board">✕</button></nav></header><div class="ob-body"></div>`);
    el.dataset.id = m.id;
    return { el, body: el.lastElementChild, size: '', html: '', data: null, asked: 0, live: null };
  }
  const stop = (l) => { try { l?.stop?.(); } catch {} return null; };
  function host(m, into, part) {
    const wrap = mk('div', `ob-real ${m.wrap || ''} ${m.fill ? 'fill' : ''}`); wrap.dataset.of = m.id;
    if (m.parts) wrap.append(partBar(m, part));
    wrap.append(...find(m));
    if (m.parts) showPart(m, part);
    evict(into); into.replaceChildren(wrap);
  }
  // a widget made of several panels (DEEP SCAN) can show just one of them
  const partsOf = (m) => find(m).flatMap((e) => [...e.querySelectorAll(m.parts)]);
  const partKey = (p) => [...p.classList].find((c) => !['panel', 'ob-hide'].includes(c)) || '';
  const partName = (p) => [...p.querySelector('.panel-head').childNodes].map((n) => (n.nodeType === 3 ? n.textContent : '')).join(' ').replace(/\s+/g, ' ').trim() || partKey(p).toUpperCase();
  const partBar = (m, part) => mk('div', 'ob-parts', `<button data-part="" class="${part ? '' : 'on'}">ALL</button>${partsOf(m).filter((p) => p.querySelector('.panel-head')).map((p) => `<button data-part="${esc(partKey(p))}" class="${part === partKey(p) ? 'on' : ''}">${esc(partName(p))}</button>`).join('')}`);
  function showPart(m, part) {
    const ps = partsOf(m), one = !!part && ps.some((p) => partKey(p) === part);
    for (const e of find(m)) e.classList.toggle('ob-one', one);
    for (const p of ps) p.classList.toggle('ob-hide', one && partKey(p) !== part);
  }
  const visible = (e) => !store.contains(e) && !(peek && grid.contains(e));

  // widgets glide to their new place (from = where each was on screen)
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const spots = () => new Map([...cells].map(([id, c]) => [id, c.el.getBoundingClientRect()]));
  function glide(from, skip) {
    if (still.matches || !from) return;
    for (const [id, c] of cells) {
      const a = from.get(id); if (!a || id === skip) continue;
      c.glide?.cancel();
      const b = c.el.getBoundingClientRect(), x = a.left - b.left, y = a.top - b.top;
      if (!x && !y) continue;
      c.glide = c.el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 170, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
  }
  const place = (el, r) => { const a = `${r.y + 1} / ${r.x + 1} / span ${r.h} / span ${r.w}`; if (el.style.gridArea !== a) el.style.gridArea = a; };

  function render(from = null) {
    const { cols, at, holes } = layout();
    let refit = false;
    lastCols = cols; grid.style.setProperty('--cols', cols);
    const ids = new Set(at.map((r) => r.id));
    for (const [id, c] of cells) if (!ids.has(id)) { c.live = stop(c.live); evict(c.el); c.el.remove(); cells.delete(id); }
    for (const r of at) {
      const m = mod(r.id), i = items.find((a) => a.id === r.id), s = i.s, want = `${s}|${i.part || ''}`;
      let c = cells.get(m.id);
      if (!c) { c = cell(m); cells.set(m.id, c); grid.append(c.el); }
      place(c.el, r);
      if (c.el.dataset.size !== s) {
        c.el.dataset.size = s;
        c.el.classList.toggle('bare', !!m.bare?.includes(s));
        for (const b of c.el.querySelectorAll('.ob-bar-t [data-size]')) b.classList.toggle('on', b.dataset.size === s);
      }
      if (peek?.id === m.id) { c.live = stop(c.live); c.size = ''; continue; } // it is open on its own right now
      if (c.size === want && !(isReal(m, s) && find(m).some((e) => !c.body.contains(e)))) continue;
      refit = true;
      c.live = stop(c.live); c.size = want; c.html = '';
      evict(c.body); c.body.remove(); c.body = mk('div', 'ob-body'); c.el.append(c.body);
      if (isReal(m, s)) host(m, c.body, i.part); else if (m.mount) c.live = m.mount(c.body, s);
    }
    grid.querySelectorAll('.ob-empty, .ob-start').forEach((e) => e.remove());
    for (const h of holes) {
      const b = mk('button', 'ob-empty', '<b>+</b><span>ADD A WIDGET</span>');
      Object.assign(b.dataset, h); place(b, h); grid.append(b);
    }
    if (!at.length) grid.append(mk('div', 'ob-start', '<p>The board is empty.</p><button class="ob-classic">CLASSIC LAYOUT</button><button class="ob-empty">ADD A WIDGET</button>'));
    glide(from);
    const was = peekBox.dataset.has;
    drawPeek();
    for (const m of MODS) for (const e of find(m)) if (e.matches('details.sec-fold') && e.open !== visible(e)) e.open = visible(e); // these ask for data while they are open
    root.classList.toggle('editing', edit && !peek);
    q('.ob-name').textContent = peek ? mod(peek.id).title : 'OPERATIONS';
    q('.ob-help').textContent = peek || !items.length ? '' : edit ? 'drag a widget anywhere · the others make room' : '';
    q('.ob-edit').textContent = edit ? '✓ DONE' : 'EDIT BOARD'; q('.ob-edit').hidden = !!peek; q('.ob-edit').classList.toggle('on', edit);
    q('.ob-back').hidden = !peek; q('.ob-add').hidden = !peek || items.some((i) => i.id === peek.id);
    q('.ob-top .ob-classic').hidden = !!peek || !edit; q('.ob-reset').hidden = !!peek || !edit; q('.ob-reset').disabled = !items.length;
    q('.ob-undo').hidden = !!peek || !past.length || !(edit || undoOpen);
    const open = shownDrawers; shownDrawers = new Set(MODS.filter((m) => m.drawer && find(m).some(visible)).map((m) => m.drawer));
    for (const n of new Set([...open, ...shownDrawers])) if (open.has(n) !== shownDrawers.has(n)) document.dispatchEvent(new CustomEvent('hs-drawer', { detail: { name: n, open: shownDrawers.has(n) } }));
    drawShelf();
    tick();
    // graphs inside size themselves on resize: only say so when a size really changed, it is the slow part
    const shape = `${root.clientWidth}|${edit}|${cols}|${at.map((r) => `${r.id}${r.w}x${r.h}`).sort()}`;
    if (refit || shape !== lastShape || was !== peekBox.dataset.has) setTimeout(() => window.dispatchEvent(new Event('resize')), 40);
    lastShape = shape;
  }
  function drawPeek() {
    grid.hidden = !!peek; peekBox.hidden = !peek;
    const m = peek && mod(peek.id), want = peek ? `${peek.id}|${peek.part || ''}` : '';
    if (peekBox.dataset.has === want && !(m && find(m).some((e) => !peekBox.contains(e)))) return;
    peekLive = stop(peekLive); evict(peekBox); peekBox.replaceChildren(); peekBox.dataset.has = want;
    if (!m) return;
    if (m.sel) host(m, peekBox, peek.part); else { const b = mk('div', 'ob-body'); peekBox.append(b); peekLive = m.mount(b, m.sizes.at(-1)); }
  }

  // compact widgets: once a second, only while the board is on screen
  function tick() {
    if (document.hidden || HS.view !== 'nexus') return;
    if (peek) { peekLive?.tick?.(); return; }
    for (const [id, c] of cells) {
      const m = mod(id), s = c.el.dataset.size;
      if (isReal(m, s)) continue;
      if (m.mount) { c.live?.tick?.(); continue; }
      if (m.poll && !c.wait && Date.now() - c.asked >= m.poll[0]) {
        c.wait = true;
        m.poll[1]().then((d) => { c.data = d; }).catch(() => {}).finally(() => { c.wait = false; c.asked = Date.now(); if (cells.get(id) === c) paint(m, c); });
      }
      paint(m, c);
    }
  }
  function paint(m, c) {
    let h;
    try { h = m.mini(c.el.dataset.size, c.data); } catch (e) { h = '<div class="ob-wait">no reading</div>'; if (!m.failed) { m.failed = true; console.error('OPERATIONS widget', m.id, e); } }
    if (h !== c.html) { c.html = h; c.body.innerHTML = h; }
  }
  setInterval(tick, 1000);

  // ---------- doing things ----------
  const past = []; let undoOpen = false, undoT = 0;
  function change(fn) { // every change to the board goes through here: UNDO, save, glide
    const was = JSON.stringify(items), from = spots();
    fn();
    if (JSON.stringify(items) === was) { render(from); return; }
    keep(was); render(from);
  }
  function keep(was) { // UNDO shows for 30 seconds after a change, and all the time while the shelf is open
    past.push(was); if (past.length > 30) past.shift();
    undoOpen = true; clearTimeout(undoT); undoT = setTimeout(() => { undoOpen = false; q('.ob-undo').hidden = !edit || !past.length || !!peek; }, 30000);
    save();
  }
  function undo() { if (!past.length) return; const from = spots(); items = JSON.parse(past.pop()); save(); render(from); }
  function show(id) { // bring it into view and light it up once
    const el = cells.get(id)?.el; if (!el) return;
    el.scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' });
    el.classList.remove('lit'); void el.offsetWidth; el.classList.add('lit'); setTimeout(() => el.classList.remove('lit'), 900);
  }
  function add(id, x, y, s) { // x, y in cells; without them it goes to the first place it fits
    const m = mod(id); if (!m) return;
    change(() => {
      let it = items.find((i) => i.id === id);
      if (it) { if (m.sizes.includes(s)) it.s = s; } else items.push(it = { id, s: m.sizes.includes(s) ? s : m.def });
      if (x != null && usable(m)) settle(it, { x, y });
    });
  }
  const remove = (id) => change(() => { items = items.filter((i) => i.id !== id); });
  const move = (id, x, y) => { const it = items.find((i) => i.id === id); if (it) change(() => settle(it, { x, y })); };
  const size = (id, s) => { const it = items.find((i) => i.id === id); if (!it || !mod(id).sizes.includes(s) || it.s === s) return; const at = layout().at.find((r) => r.id === id); change(() => { it.s = s; if (at) settle(it, at); }); };
  const reset = () => { if (items.length) change(() => { items = []; }); };
  const toClassic = () => change(() => { items = classic(); });
  function setEdit(on) { if (edit === !!on) return; edit = !!on; aim = null; const from = spots(), here = shelf.contains(document.activeElement); render(from); if (here) q('.ob-edit').focus({ preventScroll: true }); if (edit) shelf.querySelector('.ob-sfilter .on')?.focus({ preventScroll: true }); }
  const ob = document.getElementById('main') || view.parentElement;
  function openUp(id, part) { const m = mod(id); if (!m || !(m.mount || find(m).length)) return; peek = { id, part }; render(); view.scrollTop = 0; ob.scrollTop = 0; }
  function close() { if (peek) { peek = null; render(); } }
  function reveal(id) { // on the board in full: go to it; otherwise open it up on its own
    const m = mod(id), it = items.find((i) => i.id === id); if (!m) return;
    if (m.map) map(m.map); else if (m.open) reveal(m.open);
    else if (it && isReal(m, it.s) && usable(m)) { close(); cells.get(id)?.el.scrollIntoView({ block: 'nearest' }); } else if (peek?.id !== id) openUp(id);
  }
  function map(tab) { if (window.hsMaps) { reveal('maps'); window.hsMaps.pick(tab); } }
  function revealEl(el) {
    const m = el && MODS.find((x) => x.sel && find(x).some((e) => e.contains(el))); if (!m) return;
    reveal(m.id);
    if (m.parts && el.closest('.ob-hide')) setPart(m.id, ''); // it sits in a part that is switched off
  }
  function setPart(id, part) { if (peek) peek.part = part; else { const it = items.find((i) => i.id === id); if (part) it.part = part; else delete it.part; save(); } render(); }
  function drawer(n, open) { // the old HARDWARE drawers, for code that still opens them by name
    if (open === undefined) return shownDrawers.has(n);
    const m = n === 'details' ? mod('sys') : MODS.find((x) => x.drawer === n); if (!m) return false;
    if (open) reveal(m.id); else if (peek?.id === m.id) close();
    return open;
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const id = b.closest('.ob-w')?.dataset.id;
    if (b.closest('.ob-shelf')) return;
    if (b.matches('.ob-empty')) { setEdit(true); aim = b.dataset.w ? { x: +b.dataset.x, y: +b.dataset.y, w: +b.dataset.w, h: +b.dataset.h } : null; drawShelf(); const c = shelf.querySelector('.ob-card-w:not(.used)'); c?.focus({ preventScroll: true }); }
    else if (b.matches('.ob-edit')) setEdit(!edit);
    else if (b.matches('.ob-classic')) toClassic();
    else if (b.matches('.ob-reset')) reset();
    else if (b.matches('.ob-undo')) undo();
    else if (b.matches('.ob-back')) close();
    else if (b.matches('.ob-add')) { const p = peek.id; peek = null; add(p, null, null, 'L'); show(p); }
    else if (b.closest('.ob-parts')) setPart(b.closest('.ob-real').dataset.of, b.dataset.part);
    else if (b.closest('.ob-bar-t')) {
      if (b.dataset.size) size(id, b.dataset.size); else if ('x' in b.dataset) remove(id);
      else { const m = mod(id); if (m.map || m.open) reveal(id); else openUp(id, items.find((i) => i.id === id)?.part); }
    } else if (b.dataset.do) { DO[b.dataset.do]?.(b.dataset.arg); setTimeout(tick, 250); }
  });

  // ---------- the shelf: every widget, and whether it is on the board ----------
  let filter = 'all', aim = null, shelfHtml = ''; // aim = the empty box that was clicked: the next widget goes there, in a size that fits
  function drawShelf() {
    shelf.hidden = !edit || !!peek; if (shelf.hidden) return;
    const all = MODS.filter(usable), on = new Set(items.map((i) => i.id)), used = all.filter((m) => on.has(m.id)).length;
    const pass = (m) => filter === 'all' || (filter === 'on') === on.has(m.id);
    const tab = (k, name, n) => `<button data-filter="${k}" class="${filter === k ? 'on' : ''}" aria-pressed="${filter === k}">${name} <b>${n}</b></button>`;
    const card = (m) => { const u = on.has(m.id); return `<div class="ob-card-w ${u ? 'used' : ''}" data-id="${esc(m.id)}" role="button" tabindex="0" title="${u ? 'On the board: click to find it' : 'Click to add it, or drag it onto the board'}"><b>${esc(m.title)}</b>${u ? '<em>✓ ON BOARD</em><button data-off title="Take it off the board" aria-label="Take it off the board">✕</button>' : '<em>+ ADD</em>'}<span>${esc(m.about)}</span></div>`; };
    const groups = [...new Set(MODS.map((m) => m.group))].map((g) => { const l = all.filter((m) => m.group === g), s = l.filter(pass); return s.length ? `<h4>${g}<em>${l.filter((m) => on.has(m.id)).length} of ${l.length} used</em></h4>${s.map(card).join('')}` : ''; }).join('');
    const h = `<div class="ob-sfilter">${tab('all', 'ALL', all.length)}${tab('off', 'NOT USED', all.length - used)}${tab('on', 'ON BOARD', used)}</div>${aim ? '<div class="ob-aim">Pick what goes in the empty space</div>' : ''}<div class="ob-slist">${groups || `<p>${filter === 'on' ? 'Nothing is on the board yet.' : 'Every widget is on the board.'}</p>`}</div>`;
    if (h === shelfHtml && shelf.firstChild) return;
    const y = shelf.querySelector('.ob-slist')?.scrollTop || 0, f = shelf.contains(document.activeElement) ? document.activeElement : null;
    const cid = f?.closest('.ob-card-w')?.dataset.id, key = f && (cid ? `[data-id="${CSS.escape(cid)}"]` : f.dataset.filter ? `[data-filter="${f.dataset.filter}"]` : null);
    shelfHtml = h; shelf.innerHTML = h; shelf.querySelector('.ob-slist').scrollTop = y;
    if (key) shelf.querySelector(key)?.focus({ preventScroll: true });
  }
  function pickCard(id) {
    if (items.some((i) => i.id === id)) { show(id); return; }
    const m = mod(id), fits = aim && sizesOf(m).filter((s) => { const b = box(id, s); return b.w <= aim.w && b.h <= aim.h; }).sort((a, b) => { const p = box(id, a), r = box(id, b); return r.w * r.h - p.w * p.h; })[0];
    const a = aim; aim = null;
    if (fits) add(id, a.x, a.y, fits); else add(id);
    show(id);
  }
  shelf.addEventListener('click', (e) => {
    const f = e.target.closest('[data-filter]'), c = e.target.closest('.ob-card-w');
    if (f) { filter = f.dataset.filter; drawShelf(); shelf.querySelector('.ob-slist').scrollTop = 0; } else if (c && e.target.closest('[data-off]')) remove(c.dataset.id); else if (c) pickCard(c.dataset.id);
  });
  shelf.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.ob-card-w')) { e.preventDefault(); pickCard(e.target.dataset.id); } });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || HS.view !== 'nexus') return;
    if (drag) drop(false); else if (e.target.matches?.('input, textarea, select')) return; else if (peek) close(); else if (edit) setEdit(false);
  });

  // ---------- drag: a widget by its title (anywhere on it while the shelf is open), or a card from the shelf ----------
  const ghost = mk('div', 'ob-ghost');
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag || e.target.closest('button')) return;
    const card = e.target.closest('.ob-card-w:not(.used)'), w = e.target.closest('.ob-w');
    if (card) drag = { id: card.dataset.id, card: true };
    else if (w && (edit || e.target.closest('.ob-bar-t'))) drag = { id: w.dataset.id, el: w };
    else return;
    Object.assign(drag, { x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, on: false, pointer: e.pointerId });
  });
  function lift() {
    const cols = colsNow(), css = getComputedStyle(grid), gap = parseFloat(css.columnGap) || 0, d = drag;
    d.on = true; d.cols = cols;
    d.colW = (grid.clientWidth + gap) / cols; d.rowH = (parseFloat(css.gridAutoRows.match(/[\d.]+px/)?.[0]) || cells.values().next().value?.el.offsetHeight || 76) + gap;
    if (cells.size) { const first = layout().at[0]; d.rowH = (cells.get(first.id).el.offsetHeight + gap) / first.h; }
    d.s = d.el ? items.find((i) => i.id === d.id).s : mod(d.id).def;
    d.opts = options(shown().filter((i) => i.id !== d.id).map((i) => box(i.id, i.s, cols)), box(d.id, d.s, cols), cols);
    d.base = new Map(layout().at.map((r) => [r.id, r])); d.now = d.el ? nearest(d.opts, { spot: d.base.get(d.id) }) : null;
    d.scroll = view.scrollTop;
    root.classList.add('dragging'); grid.style.minHeight = `${grid.offsetHeight}px`;
    for (const c of cells.values()) c.glide?.cancel();
    d.gap = gap; if (d.el) { d.el.classList.add('moving'); shade(d.now.me); } else { d.chip = mk('div', 'ob-chip', esc(mod(d.id).title)); document.body.append(d.chip); }
    try { root.setPointerCapture(d.pointer); } catch {}
    d.raf = requestAnimationFrame(roll);
  }
  function shade(r) { // the outline where it will land
    if (!ghost.isConnected) grid.append(ghost);
    Object.assign(ghost.style, { width: `${r.w * drag.colW - drag.gap}px`, height: `${r.h * drag.rowH - drag.gap}px`, transform: `translate(${r.x * drag.colW}px, ${r.y * drag.rowH}px)` });
  }
  function preview(o) { // show the board as it would be. Only shifts what is drawn: the page is laid out once, on letting go
    const d = drag; d.now = o;
    for (const r of o ? o.at : d.base.values()) {
      if (r.id === d.id) continue;
      const b = d.base.get(r.id), x = Math.round((r.x - b.x) * d.colW), y = Math.round((r.y - b.y) * d.rowH);
      cells.get(r.id).el.style.transform = x || y ? `translate(${x}px, ${y}px)` : '';
    }
    if (o) shade(o.me); else ghost.remove();
  }
  function follow() {
    const d = drag, r = grid.getBoundingClientRect();
    if (d.el) d.el.style.transform = `translate(${d.cx - d.x}px, ${d.cy - d.y + view.scrollTop - d.scroll}px)`;
    else d.chip.style.transform = `translate(${d.cx + 12}px, ${d.cy + 12}px)`;
    if (!d.el && (d.cx < r.left || d.cx > r.right || d.cy < r.top - 40)) { if (d.now) preview(null); return; }
    const o = nearest(d.opts, { px: (d.cx - r.left) / d.colW, py: (d.cy - r.top) / d.rowH, wide: d.colW / d.rowH, now: d.now });
    if (o !== d.now) preview(o);
  }
  function roll() { // near the top or bottom edge the page scrolls along
    if (!drag?.on) return;
    const r = view.getBoundingClientRect(), up = r.top + 50 - drag.cy, down = drag.cy - (r.bottom - 50), was = view.scrollTop;
    if (up > 0) view.scrollTop -= Math.min(18, up / 3); else if (down > 0) view.scrollTop += Math.min(18, down / 3);
    if (view.scrollTop !== was) follow();
    drag.raf = requestAnimationFrame(roll);
  }
  root.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    drag.cx = e.clientX; drag.cy = e.clientY;
    if (!drag.on) { if (Math.hypot(drag.cx - drag.x, drag.cy - drag.y) < 5) return; lift(); }
    follow();
  });
  let dropped = 0;
  function drop(ok) {
    const d = drag; drag = null; if (!d?.on) return;
    dropped = Date.now(); cancelAnimationFrame(d.raf);
    try { root.releasePointerCapture(d.pointer); } catch {}
    const from = spots();
    ghost.remove(); d.chip?.remove(); root.classList.remove('dragging'); grid.style.minHeight = '';
    for (const c of cells.values()) c.el.style.transform = '';
    d.el?.classList.remove('moving');
    if (!ok || !d.now) { render(from); return; }
    const was = JSON.stringify(items);
    let it = items.find((i) => i.id === d.id);
    if (!it) items.push(it = { id: d.id, s: d.s });
    insert(it, d.now.k);
    if (JSON.stringify(items) !== was) keep(was);
    render(from);
  }
  root.addEventListener('pointerup', (e) => { if (drag?.pointer === e.pointerId) drop(true); });
  root.addEventListener('pointercancel', () => drop(false));
  window.addEventListener('blur', () => drop(false));
  root.addEventListener('click', (e) => { if (Date.now() - dropped < 80) { e.stopPropagation(); e.preventDefault(); } }, true); // letting go is not a click

  // ---------- links from the rest of the app ----------
  const MOVED = { router: 'router', senses: 'senses', hardware: 'power', chipmap: 'maps' };
  (window.hsMovedViews = window.hsMovedViews || {}).chipmap = 'nexus'; // a saved MAPS tab reopens as OPERATIONS
  const showView = window.showView;
  window.showView = function (name, ...rest) {
    if (Object.hasOwn(MOVED, name)) { showView('nexus', ...rest); reveal(MOVED[name]); return undefined; }
    if (name === 'nexus' || name === 'afterburner') close();
    return showView(name, ...rest);
  };
  HS.onView((v) => { drop(false); if (v !== 'nexus') setEdit(false); else setTimeout(tick, 0); });
  let acer = document.body.classList.contains('no-acer'); // fan widgets come and go with the hardware helper's answer
  new MutationObserver(() => { const a = document.body.classList.contains('no-acer'); if (a !== acer) { acer = a; queue(); } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  new ResizeObserver(() => { if (root.clientWidth && colsNow() !== lastCols) queue(); }).observe(root);
  window.hsModules?.find(MODS.map((m) => [m.title, `OPERATIONS widget: ${m.about}`, m.id === 'display' ? 'brightness monitor screen dim contrast input display external night' : `${m.id} widget board operations`, () => { window.showView('nexus'); reveal(m.id); }, () => usable(m)])); // (5th: FIND leaves out widgets this copy does not have, like the shelf)

  window.hsBoard = { reveal, revealEl, map, drawer, adopt, add, size, move, remove, reset, close, undo, edit: setEdit, classic: toClassic,
    needsGpu: () => (peek ? !!mod(peek.id).gpu : [...cells.keys()].some((id) => mod(id).gpu)), // per-app graphics numbers cost the most
    state: () => { const { at, holes } = layout(), spot = new Map(at.map(({ id, ...r }) => [id, r])); return { items: items.map((i) => ({ ...i, ...spot.get(i.id) })), order: items.map((i) => ({ ...i })), holes, edit, filter, peek: peek?.id || null, usable: MODS.filter(usable).map((m) => m.id), all: MODS.map((m) => m.id) }; } };
  render();
})();
