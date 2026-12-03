// ARRANGE: drag the panels and blocks on any page into a new order (⇅ ARRANGE in the title bar, or Ctrl+Alt+A).
// Saved per page in localStorage ('hs-layout'); RESET THIS PAGE / RESET ALL in the arrange bar and Settings > LAYOUT.
// The left menu: sidebar.js already lets its buttons be dragged into a new order (and saves it as 'navOrder'). ARRANGE
// mode just shows that they can be dragged (dashed outlines); RESET ALL also puts the menu back (window.hsResetNav),
// and the bar has its own RESET MENU. Hidden menu buttons stay hidden wherever they land.
// How it moves things without breaking other code: panels are never taken out of the DOM.
//  - grids with named areas (OPERATIONS, BURNER, DECK...): panels trade grid-area slots (drop on a panel = swap places)
//  - everything else (flex / plain grids): the CSS `order` property (drop = put it before / after that panel)
//    (a plain block container ignores `order`, so it is turned into a flex column while it has a saved order)
// What counts as draggable: every .panel / .set-card, plus every child of the GROUPS below (OPERATIONS' headline,
// each live tile, WHAT'S USING IT, SHORTCUTS, the folds...). WRAP boxes are see-through (display: contents), so
// their children trade places with the rest of the page. Grab anywhere on a block, or its DRAG tab.
// Widget cards (widgets.js docks) are left alone; they have their own WIDGETS edit mode.
// API: window.hsLayout = { toggle(on), move(viewId, panelKey, toIndex), swap(viewId, keyA, keyB), resetView(viewId), resetAll(), state(), scan() }
(() => {
  const KEY = 'hs-layout';
  const PANEL = '.panel, .set-card';
  const SKIP = '.dock, .w-card, .modal, .overlay, .hs-arrange-bar, #sc-list';
  const GROUPS = '#view-nexus, #on-tiles, #ab-zone, .gh-wrap'; // every child of these is a block
  const WRAP = '.ops-now'; // display: contents (layout.css), so its children belong to the box around it
  const NEVER = '.hs-grab, .hs-arrange-bar, .hs-ghost, .modal, .overlay, script, style, template, canvas';
  // pressing these does their own job even in arrange mode (typing, sliders, resize bars, graphs you draw on)
  const OWN_DRAG = 'input, textarea, select, [contenteditable="true"], canvas, svg.curve, .oa-grip, #cm-grip';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { saved = {}; }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch {} };
  const isOn = () => document.body.classList.contains('hs-arrange');
  const activeView = () => document.querySelector('.view.active');
  const say = (m, bad) => { try { toast(m, bad); } catch {} };

  // ---------- finding panels and naming them ----------
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  function headName(p) {
    const head = p.querySelector(':scope > .panel-head, :scope > .w-head, :scope > h2, :scope > h3, :scope > header');
    if (!head) return '';
    let t = '';
    for (const n of head.childNodes) if (n.nodeType === 3) t += n.textContent;
    return clean(t);
  }
  const GENERIC = new Set(['panel', 'set-card', 'card', 'off', 'on', 'hidden', 'active', 'hs-lay-panel', 'hs-drop', 'hs-dragging', 'hs-drop-before', 'hs-drop-after', 'hs-lay-section', 'hs-lay-flex']);
  function panelKey(p) {
    if (p.id) return '#' + p.id;
    if (p.dataset.panel) return 'p:' + p.dataset.panel;
    if (p.dataset.k) return 'k:' + p.dataset.k; // the live tiles
    const cls = [...p.classList].filter((c) => !GENERIC.has(c))[0] || ''; // first class from the markup: later ones are often state
    const h = headName(p);
    return (cls || h) ? `${cls}|${h}` : '';
  }
  function containerKey(c, view) {
    if (c === view) return '(page)';
    if (c.id) return '#' + c.id;
    const cls = [...c.classList].filter((x) => !/^(on|off|hidden|active)$|^hs-/.test(x)).slice(0, 2) // never our own marks: the name must not change with ARRANGE on or off
     .join('.');
    // count only look-alike siblings, so widget docks or new panels added around it don't change the name
    const first = c.classList[0]; let n = 0, s = c;
    while ((s = s.previousElementSibling)) if (s.tagName === c.tagName && (!first || s.classList.contains(first))) n++;
    return `${c.tagName.toLowerCase()}${cls ? '.' + cls : ''}${n ? '@' + n : ''}`;
  }
  const containerOf = (p) => { let c = p.parentElement; while (c && c.matches(WRAP)) c = c.parentElement; return c; };
  const kidsOf = (c) => [...c.children].flatMap((x) => (x.matches(WRAP) ? [...x.children] : [x]));
  function isBlock(x) {
    if (x.matches(NEVER) || x.matches(WRAP)) return false;
    if (containerOf(x)?.matches(GROUPS)) return true;
    return x.matches(PANEL) && !x.matches(SKIP) && !x.parentElement.closest(SKIP);
  }
  const panelKids = (c) => kidsOf(c).filter(isBlock);
  // every container in the view holding 2+ blocks
  function containers(view) {
    const seen = new Set(), out = [];
    const look = (c) => { if (!c || seen.has(c) || !(c === view || view.contains(c))) return; seen.add(c); if (panelKids(c).length >= 2) out.push(c); };
    for (const p of view.querySelectorAll(PANEL)) if (isBlock(p)) look(containerOf(p));
    if (view.matches(GROUPS)) look(view);
    for (const g of view.querySelectorAll(GROUPS)) look(g);
    return out;
  }
  // stable unique keys for the panels of one container (duplicate names get #2, #3)
  function keyed(c) {
    const seen = {};
    return panelKids(c).map((p, i) => {
      let k = panelKey(p) || `@${i}`;
      seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) k += '#' + seen[k];
      return { p, k };
    });
  }
  const isAreaGrid = (c) => { const cs = getComputedStyle(c); return cs.display.includes('grid') && cs.gridTemplateAreas && cs.gridTemplateAreas !== 'none'; };
  // the grid area a panel has from the stylesheet (ignoring what we set)
  function naturalArea(p) {
    const had = p.style.gridArea; if (had) p.style.gridArea = '';
    const a = getComputedStyle(p).gridRowStart;
    if (had) p.style.gridArea = had;
    return a && a !== 'auto' && !/^\d|span/.test(a) ? a : '';
  }

  // ---------- applying a saved order ----------
  function clearContainer(c) {
    c.classList.remove('hs-lay-flex');
    for (const el of kidsOf(c)) if (el.dataset.hsLay) { el.style.order = ''; el.style.gridArea = ''; delete el.dataset.hsLay; }
  }
  function apply(c, order) {
    const items = keyed(c);
    if (!order || !order.length) { clearContainer(c); return; }
    // wanted sequence: saved keys first (that still exist), then new panels in their natural place
    const byKey = new Map(items.map((x) => [x.k, x]));
    const wanted = order.filter((k) => byKey.has(k)).map((k) => byKey.get(k));
    for (const x of items) if (!wanted.includes(x)) wanted.splice(Math.min(items.indexOf(x), wanted.length), 0, x);
    if (getComputedStyle(c).display === 'block') c.classList.add('hs-lay-flex'); // `order` does nothing in a plain block
    // slots = where the panels sit naturally, in DOM order
    const kids = kidsOf(c);
    const slotIdx = items.map((x) => kids.indexOf(x.p));
    const areas = items.map((x) => naturalArea(x.p));
    kids.forEach((el, i) => { if (!el.dataset.hsLay && el.style.order) return; el.style.order = String(i); el.dataset.hsLay = '1'; }); // non-panels keep their place
    wanted.forEach((x, i) => {
      x.p.style.order = String(slotIdx[i]); x.p.dataset.hsLay = '1';
      // named-area grids: take over the slot's area (only when both have one)
      x.p.style.gridArea = areas[i] && naturalArea(x.p) ? areas[i] : '';
    });
  }
  function applyView(view) {
    if (!view) return;
    const vs = saved[view.id] || {};
    for (const c of containers(view)) {
      const ck = containerKey(c, view);
      if (vs[ck]) apply(c, vs[ck]); else if (kidsOf(c).some((x) => x.dataset.hsLay)) clearContainer(c);
    }
    if (isOn()) decorate(view);
  }
  // current visual order of a container's panels (as keys)
  function currentOrder(c) {
    const items = keyed(c); const vs = saved[c.closest('.view')?.id] || {};
    const ck = containerKey(c, c.closest('.view'));
    const o = (vs[ck] || []).filter((k) => items.some((x) => x.k === k));
    for (const [i, x] of items.entries()) if (!o.includes(x.k)) o.splice(Math.min(i, o.length), 0, x.k);
    return o;
  }
  function store(c, order) {
    const view = c.closest('.view'); if (!view) return;
    const natural = keyed(c).map((x) => x.k);
    (saved[view.id] = saved[view.id] || {});
    const ck = containerKey(c, view);
    if (order.join('\n') === natural.join('\n')) delete saved[view.id][ck]; else saved[view.id][ck] = order;
    if (!Object.keys(saved[view.id]).length) delete saved[view.id];
    persist(); apply(c, saved[view.id]?.[ck]);
  }

  // ---------- moves ----------
  function findPanel(view, key) {
    for (const c of containers(view)) { const x = keyed(c).find((i) => i.k === key); if (x) return { c, ...x }; }
    return null;
  }
  const viewEl = (v) => (typeof v === 'string' ? document.getElementById(v.startsWith('view-') ? v : 'view-' + v) : v) || activeView();
  function move(v, key, to) {
    const view = viewEl(v); const f = view && findPanel(view, key); if (!f) return false;
    const o = currentOrder(f.c).filter((k) => k !== key);
    o.splice(Math.max(0, Math.min(to, o.length)), 0, key);
    store(f.c, o); if (isOn()) decorate(view); return true;
  }
  function swap(v, a, b) {
    const view = viewEl(v); const fa = view && findPanel(view, a); const fb = view && findPanel(view, b);
    if (!fa || !fb || fa.c !== fb.c) return false;
    const o = currentOrder(fa.c); const ia = o.indexOf(a), ib = o.indexOf(b);
    [o[ia], o[ib]] = [o[ib], o[ia]];
    store(fa.c, o); if (isOn()) decorate(view); return true;
  }
  function resetView(v) {
    const view = viewEl(v); if (!view) return;
    delete saved[view.id]; persist();
    for (const c of containers(view)) clearContainer(c);
    if (isOn()) decorate(view);
  }
  function resetAll() {
    saved = {}; persist();
    try { window.hsResetNav?.(); } catch {}
    for (const view of document.querySelectorAll('.view')) for (const c of containers(view)) clearContainer(c);
    if (isOn()) decorate(activeView());
  }

  // ---------- arrange mode UI ----------
  let bar = null;
  const grabHost = (p) => (p.tagName === 'DETAILS' ? p.querySelector(':scope > summary') || p : p); // a closed fold hides everything but its summary
  const visible = (p) => p.getClientRects().length > 0;
  function decorate(view) {
    document.querySelectorAll('.hs-lay-panel').forEach((p) => { if (!view?.contains(p)) undecorate(p); });
    if (!view) return;
    const boxes = containers(view);
    for (const c of boxes) {
      const area = isAreaGrid(c);
      const order = currentOrder(c);
      const items = keyed(c);
      const shown = order.filter((k) => visible(items.find((x) => x.k === k).p));
      for (const { p, k } of items) {
        p.classList.add('hs-lay-panel'); p.dataset.hsKey = k;
        p.classList.toggle('hs-lay-section', boxes.some((b) => b !== c && p.contains(b))); // holds blocks of its own: tab goes in the corner
        const host = grabHost(p);
        let g = host.querySelector(':scope > .hs-grab');
        if (!g) {
          g = document.createElement('div'); g.className = 'hs-grab';
          g.innerHTML = '<button type="button" class="hs-g-prev" title="Move earlier">◀</button><span class="hs-g-handle">⠿ DRAG</span><button type="button" class="hs-g-next" title="Move later">▶</button>';
          host.appendChild(g);
        }
        g.querySelector('.hs-g-handle').textContent = p.classList.contains('hs-lay-section') ? '⠿ DRAG GROUP' : '⠿ DRAG';
        g.title = area ? 'Drag onto another panel to swap places' : 'Drag before or after another block';
        const i = shown.indexOf(k);
        g.querySelector('.hs-g-prev').disabled = i <= 0;
        g.querySelector('.hs-g-next').disabled = i < 0 || i >= shown.length - 1;
      }
    }
  }
  function undecorate(p) {
    p.classList.remove('hs-lay-panel', 'hs-lay-section', 'hs-drop', 'hs-drop-before', 'hs-drop-after', 'hs-dragging');
    grabHost(p).querySelector(':scope > .hs-grab')?.remove(); delete p.dataset.hsKey;
  }
  function makeBar() {
    bar = document.createElement('div'); bar.className = 'hs-arrange-bar';
    bar.innerHTML = '<span class="hs-ab-t">⇅ ARRANGE MODE</span><span class="hs-ab-hint">Press on any box, drag it onto another and let go. Menu buttons drag too. Saved as you go.</span><button class="chip hs-ab-page">RESET THIS PAGE</button><button class="chip hs-ab-menu" title="Put the left menu back in its normal order">RESET MENU</button><button class="chip hs-ab-all" title="Every page and the left menu">RESET ALL</button><button class="chip hs-ab-done">DONE</button>';
    bar.querySelector('.hs-ab-page').onclick = () => { resetView(activeView()); say('THIS PAGE IS BACK TO NORMAL'); };
    bar.querySelector('.hs-ab-menu').onclick = () => { try { window.hsResetNav?.(); } catch {} say('THE MENU IS BACK TO NORMAL'); };
    bar.querySelector('.hs-ab-all').onclick = () => { if (confirm('Put every page and the left menu back the way they came?')) { resetAll(); say('ALL PAGES BACK TO NORMAL'); } };
    bar.querySelector('.hs-ab-done').onclick = () => toggle(false);
    document.body.appendChild(bar);
  }
  function toggle(on = !isOn()) {
    document.body.classList.toggle('hs-arrange', on);
    chip?.classList.toggle('on', on);
    if (on) { if (!bar) makeBar(); bar.hidden = false; decorate(activeView()); }
    else { cancelDrag(); if (bar) bar.hidden = true; document.querySelectorAll('.hs-lay-panel').forEach(undecorate); }
    return on;
  }

  // drag with the pointer (works with mouse, pen and touch; no HTML5 drag ghost)
  let drag = null;
  function blockName(p) {
    const known = { 'on-head': 'HEADLINE', 'on-tiles': 'LIVE TILES', dock: 'SHORTCUTS', 'nexus-grid': 'SHIELD, GRAPHS AND APP LIST', 'ops-morehead': 'MORE', 'ops-deck': 'HARDWARE' };
    const hit = Object.keys(known).find((c) => p.classList.contains(c));
    if (hit) return known[hit];
    const label = p.querySelector(':scope > summary, :scope > .ont-top em, :scope > .panel-head');
    const own = label ? [...label.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('') || label.textContent : '';
    return headName(p) || clean(own) || 'THIS BOX';
  }
  document.addEventListener('pointerdown', (e) => {
    if (!isOn() || e.button !== 0 || !e.target.closest) return;
    const g = e.target.closest('.hs-grab');
    const p = (g || e.target).closest('.hs-lay-panel');
    if (!p) return;
    const view = p.closest('.view'), k = p.dataset.hsKey;
    if (g && e.target.closest('.hs-g-prev, .hs-g-next')) {
      e.preventDefault();
      const c = containerOf(p); const items = keyed(c); const o = currentOrder(c);
      const step = e.target.closest('.hs-g-prev') ? -1 : 1;
      let j = o.indexOf(k) + step; // jump over boxes that aren't on screen
      while (o[j] && !visible(items.find((x) => x.k === o[j]).p)) j += step;
      if (o[j]) move(view, k, j);
      return;
    }
    if (!g && (e.target.closest(OWN_DRAG) || /resize/.test(getComputedStyle(e.target).cursor))) return;
    e.preventDefault(); // no text selecting, and no HTML5 drag of rows inside the panel
    drag = { p, k, view, c: containerOf(p), id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: false, target: null, after: false, ghost: null, timer: 0 };
  }, true);
  function startDrag() {
    drag.moved = true;
    drag.area = isAreaGrid(drag.c);
    drag.p.classList.add('hs-dragging');
    document.body.classList.add('hs-moving');
    drag.ghost = document.createElement('div'); drag.ghost.className = 'hs-ghost';
    document.body.appendChild(drag.ghost);
    try { drag.p.setPointerCapture(drag.id); } catch {}
    // near the top or bottom edge the page scrolls, so a box can travel further than one screen
    const sc = drag.p.closest('.view');
    drag.timer = setInterval(() => {
      if (!drag || !sc) return;
      const r = sc.getBoundingClientRect(); const edge = 70;
      // only towards the way you've dragged: picking a box up near an edge must not start scrolling by itself
      const d = drag.y < r.top + edge && drag.y < drag.y0 - 20 ? -18 : drag.y > r.bottom - edge && drag.y > drag.y0 + 20 ? 18 : 0;
      if (d) { const was = sc.scrollTop; sc.scrollTop += d; if (sc.scrollTop !== was) aim(); }
    }, 30);
  }
  // which block is under the pointer, and would the dragged one go before or after it
  function aim() {
    let t = document.elementFromPoint(drag.x, drag.y)?.closest('.hs-lay-panel');
    while (t && containerOf(t) !== drag.c) t = t.parentElement?.closest('.hs-lay-panel');
    if (drag.target && drag.target !== t) drag.target.classList.remove('hs-drop', 'hs-drop-before', 'hs-drop-after');
    drag.target = t && t !== drag.p ? t : null;
    let where = 'drag onto another box';
    if (drag.target) {
      const r = drag.target.getBoundingClientRect();
      const side = r.width < drag.c.getBoundingClientRect().width * 0.75; // sits beside others: judge left / right
      drag.after = side ? drag.x > r.left + r.width / 2 : drag.y > r.top + r.height / 2;
      drag.target.classList.add('hs-drop');
      drag.target.classList.toggle('hs-drop-before', !drag.area && !drag.after);
      drag.target.classList.toggle('hs-drop-after', !drag.area && drag.after);
      where = drag.area ? `swap with ${blockName(drag.target)}` : `${drag.after ? 'after' : 'before'} ${blockName(drag.target)}`;
    }
    drag.ghost.textContent = `⠿ ${blockName(drag.p)} → ${where}`;
    drag.ghost.style.left = `${Math.max(8, Math.min(drag.x + 14, innerWidth - drag.ghost.offsetWidth - 8))}px`;
    drag.ghost.style.top = `${Math.min(drag.y + 16, innerHeight - drag.ghost.offsetHeight - 8)}px`;
  }
  document.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.moved) {
      if (!(e.buttons & 1)) { drag = null; return; } // let go somewhere we didn't hear about
      if (Math.hypot(drag.x - drag.x0, drag.y - drag.y0) < 6) return;
      startDrag();
    }
    aim();
  });
  function cancelDrag() {
    if (!drag) return null;
    const d = drag; drag = null;
    clearInterval(d.timer);
    d.ghost?.remove();
    document.body.classList.remove('hs-moving');
    d.p.classList.remove('hs-dragging');
    d.target?.classList.remove('hs-drop', 'hs-drop-before', 'hs-drop-after');
    return d;
  }
  const endDrag = (e) => {
    const d = cancelDrag();
    if (!d || !d.moved) return; // a plain click still does what it always did
    // the click that follows a drag must not open a tile, a fold or a button
    const eat = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    document.addEventListener('click', eat, true);
    setTimeout(() => document.removeEventListener('click', eat, true), 80);
    if (e.type === 'pointercancel' || !d.target) return;
    const tk = d.target.dataset.hsKey;
    if (d.area) swap(d.view, d.k, tk);
    else { const o = currentOrder(d.c).filter((x) => x !== d.k); move(d.view, d.k, o.indexOf(tk) + (d.after ? 1 : 0)); }
  };
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);
  document.addEventListener('dragstart', (e) => { if (drag) e.preventDefault(); }, true);
  // the DRAG tab sits on top of buttons (tiles, folds): clicks on it stay with it
  document.addEventListener('click', (e) => { if (isOn() && e.target.closest?.('.hs-grab')) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.altKey && !e.shiftKey && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); toggle(); }
    else if (e.key === 'Escape' && isOn()) { if (drag?.moved) cancelDrag(); else toggle(false); }
  });

  // ---------- title bar chip ----------
  let chip = null;
  function addChip() {
    const ctrl = document.querySelector('.titlebar-ctrl'); if (!ctrl || document.getElementById('arrange-btn')) return;
    chip = document.createElement('button'); chip.id = 'arrange-btn'; chip.className = 'chip';
    chip.title = 'Drag the panels on this page into a new order (Ctrl+Alt+A)'; chip.textContent = '⇅ ARRANGE';
    chip.addEventListener('click', () => toggle());
    const w = document.getElementById('widgets-btn');
    if (w && w.parentElement === ctrl) w.after(chip); else ctrl.prepend(chip);
  }

  // ---------- Settings > LAYOUT card ----------
  let card = null;
  function settingsCard() {
    const page = window.hsSettingsLayoutPage?.(); if (!page) return;
    if (card && page.contains(card)) { fillCard(); return; }
    card = document.createElement('div'); card.className = 'panel set-card hs-arrange-card'; card.id = 'hs-arrange-card';
    page.appendChild(card);
    card.addEventListener('click', (e) => {
      if (e.target.closest('.hsa-go')) { if (window.showView) showView('nexus'); toggle(true); }
      if (e.target.closest('.hsa-menu')) { try { window.hsResetNav?.(); } catch {} fillCard(); say('THE MENU IS BACK TO NORMAL'); }
      if (e.target.closest('.hsa-all')) { if (confirm('Put every page and the left menu back the way they came?')) { resetAll(); fillCard(); say('ALL PAGES BACK TO NORMAL'); } }
    });
    fillCard();
  }
  function fillCard() {
    if (!card) return;
    const n = Object.keys(saved).length;
    let menu = false; try { menu = !!window.hsNavCustom?.(); } catch {}
    card.innerHTML = `<div class="panel-head"><span class="glyph">⇅</span> ARRANGE PAGES</div><div class="set-body">
      <p class="hsu-note">Press <b>⇅ ARRANGE</b> in the title bar (or Ctrl+Alt+A), then press anywhere on a box and drag it onto another one. The left menu buttons can be dragged into a new order too (any time: press, move a little, drop). It is saved straight away. Esc or DONE to finish.</p>
      <p class="hsu-sum">${n ? `<b>${n}</b> page${n > 1 ? 's' : ''} rearranged` : 'Every page is in its normal order.'} · ${menu ? '<b>menu</b> in your own order' : 'menu in its normal order'}</p>
      <div class="hsu-acts"><button class="chip hsa-go">ARRANGE OPERATIONS</button>${menu ? '<button class="chip hsa-menu">RESET MENU</button>' : ''}<button class="chip hsa-all">RESET ALL</button></div></div>`;
  }

  // ---------- keep up with pages that draw panels later ----------
  let t = 0;
  const later = () => { clearTimeout(t); t = setTimeout(() => { applyView(activeView()); if (HS.view === 'settings') settingsCard(); }, 250); };
  function init() {
    addChip();
    for (const v of document.querySelectorAll('.view')) applyView(v);
    try { HS.onView(() => later()); } catch {}
    const main = document.querySelector('main') || document.body;
    new MutationObserver((ms) => {
      // only react when panels appear or go (live numbers and lists change all the time and don't matter here)
      const panelish = (n) => n.nodeType === 1 && !n.matches('.hs-grab, .hs-ghost') && (n.matches(PANEL) || !!n.querySelector?.(PANEL) || !!n.parentElement?.matches(`${GROUPS}, ${WRAP}`));
      if (ms.some((m) => [...m.addedNodes].some(panelish) || (isOn() && [...m.removedNodes].some((n) => n.nodeType === 1 && n.classList.contains('hs-grab') && m.target.isConnected && !m.target.querySelector(':scope > .hs-grab'))))) later();
    }).observe(main, { childList: true, subtree: true });
    window.addEventListener('resize', later);
    setTimeout(settingsCard, 1600);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.hsLayout = { toggle, move, swap, resetView, resetAll, state: () => JSON.parse(JSON.stringify(saved)), scan: () => applyView(activeView()), keys: (v) => { const view = viewEl(v); return view ? containers(view).map((c) => ({ container: containerKey(c, view), panels: keyed(c).map((x) => x.k), order: currentOrder(c) })) : []; } };
})();
