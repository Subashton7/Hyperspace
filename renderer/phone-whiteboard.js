// WHITEBOARD on the phone (the laptop's WHITEBOARD module): the list of boards and a VIEW of one you can pan (drag) and zoom (pinch,
// or + / -). VIEW ONLY. The laptop sends the newest safety copy of each board (see src/phone-whiteboard.js for why), so what you see is
// the board as of that copy's time (shown on the page). Pictures show as a frame with their name. Live (every 20 s) only while shown;
// with the laptop off the page keeps the last list, and every board you opened keeps its own last copy on this phone (hs-m-wb-*).
(() => {
  const N = window.PhoneNative, UI = window.PhoneUI;
  if (!N || !UI) return;
  const { esc, store, ago, clock } = N;
  const st = document.createElement('style');
  st.textContent = `.wb-list{display:grid;gap:8px}.wb-card{display:block;width:100%;text-align:left;min-height:64px;padding:12px;border:1px solid var(--edge);background:rgba(0,18,7,.82);color:inherit}.wb-card:active{background:rgba(0,255,110,.14)}
.wb-card .big{font-size:16px;overflow-wrap:anywhere;white-space:normal}.wb-stage{position:relative;border:1px solid var(--edge);background:#01100a;touch-action:none;overflow:hidden;height:min(62vh,520px);user-select:none;-webkit-user-select:none}
.wb-stage svg{display:block;width:100%;height:100%;touch-action:none}.wb-zoom{position:absolute;right:8px;bottom:8px;display:grid;gap:6px}.wb-zoom button{width:48px;height:48px;border:1px solid var(--edge);background:rgba(0,18,7,.9);color:var(--g-hot);font:800 18px var(--display)}
.wb-zoom button:active{background:rgba(0,255,110,.25)}.wb-pic{position:absolute;left:8px;bottom:8px;font:500 10px var(--display);letter-spacing:1px;color:var(--g-mid);background:rgba(0,18,7,.85);padding:3px 6px}`;
  document.head.appendChild(st);
  const NS = 'http://www.w3.org/2000/svg', FONT = "'Courier New',monospace";
  const IDX = 'hs-m-wb-idx', BK = (id) => 'hs-m-wb-b-' + id;
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  const cacheBoard = (b) => { // each opened board keeps its last copy on this phone (the newest four, none over ~400 KB)
    try {
      const s = JSON.stringify(b); if (s.length > 4e5) return;
      store.set(BK(b.id), { got: Date.now(), board: b });
      let idx = store.get(IDX, []).filter((x) => x !== b.id); idx.unshift(b.id);
      for (const old of idx.slice(4)) { try { localStorage.removeItem(BK(old)); } catch {} }
      store.set(IDX, idx.slice(0, 4));
    } catch {}
  };
  const cached = (id) => store.get(BK(id), null)?.board || null;

  // ---- drawing, in board units; the view only moves and scales the one group #wbw ----
  const wrap = (text, w, size) => {
    const per = Math.max(2, Math.floor(w / (size * 0.6))), out = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        let wd = word;
        while (wd.length > per) { if (line) { out.push(line); line = ''; } out.push(wd.slice(0, per)); wd = wd.slice(per); }
        if (!line) line = wd; else if ((line + ' ' + wd).length <= per) line += ' ' + wd; else { out.push(line); line = wd; }
      }
      out.push(line);
    }
    return out;
  };
  const textBlock = (it, x, y, w, h, pad, size, center, fill) => {
    const lines = wrap(it.text || '', w - pad * 2, size), lh = size * 1.3, max = Math.max(1, Math.floor((h - pad * 2 - (it.tag ? 18 * (it.s || 1) : 0)) / lh));
    const show = lines.length > max ? lines.slice(0, max - 1).concat([((lines[max - 1] || '').slice(0, -1)) + '…']) : lines;
    const top = center ? y + h / 2 - (show.length * lh) / 2 + size * 0.95 : y + pad + size;
    return show.map((ln, i) => `<text x="${(center ? x + w / 2 : x + pad).toFixed(2)}" y="${(top + i * lh).toFixed(2)}" font-size="${size.toFixed(3)}" fill="${fill}" text-anchor="${center ? 'middle' : 'start'}" font-family="${FONT}">${esc(ln)}</text>`).join('');
  };
  const byIdMap = (items) => { const m = new Map(); for (const it of items) if (it.id) m.set(it.id, it); return m; };
  const edge = (b, tx, ty) => { const cx = b.x + b.w / 2, cy = b.y + b.h / 2, dx = tx - cx, dy = ty - cy; if (!dx && !dy) return [cx, cy]; const m = 6 * (b.s || 1), k = Math.min(Math.abs((b.w / 2 + m) / (dx || 1e-300)), Math.abs((b.h / 2 + m) / (dy || 1e-300))); return [cx + dx * k, cy + dy * k]; };
  const ends = (a, ids) => { const f = a.from && ids.get(a.from), t = a.to && ids.get(a.to); const fc = f && f.w != null ? [f.x + f.w / 2, f.y + f.h / 2] : [a.x1, a.y1], tc = t && t.w != null ? [t.x + t.w / 2, t.y + t.h / 2] : [a.x2, a.y2]; return [f && f.w != null ? edge(f, tc[0], tc[1]) : fc, t && t.w != null ? edge(t, fc[0], fc[1]) : tc]; };
  const bbox = (it, ids) => {
    if (it.type === 'ink') { let a = 1e99, b = 1e99, c = -1e99, d = -1e99; for (const [x, y] of it.pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return { x: a, y: b, w: c - a, h: d - b }; }
    if (it.type === 'arrow') { const [p, q] = ends(it, ids); return { x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(p[0] - q[0]), h: Math.abs(p[1] - q[1]) }; }
    return { x: it.x, y: it.y, w: it.w, h: it.h };
  };
  const ORDER = { frame: 0, ink: 1, arrow: 2 };
  function world(items) {
    const ids = byIdMap(items);
    const sorted = items.slice().sort((a, b) => (ORDER[a.type] ?? 3) - (ORDER[b.type] ?? 3));
    return sorted.map((it) => {
      const s = it.s || 1, c = esc(it.color);
      if (it.type === 'ink') return `<path d="M${it.pts.map((p) => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' L')}" fill="none" stroke="${c}" stroke-width="${Math.min(it.width || 3, 6)}" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>`;
      if (it.type === 'arrow') { const [p, q] = ends(it, ids); return `<line x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}" stroke="${c}" stroke-width="2" vector-effect="non-scaling-stroke" marker-end="url(#wbh)"/>${it.text ? `<text x="${(p[0] + q[0]) / 2}" y="${(p[1] + q[1]) / 2 - 6 * s}" font-size="${13 * s}" fill="${c}" text-anchor="middle" font-family="${FONT}">${esc(it.text)}</text>` : ''}`; }
      const { x, y, w, h } = it;
      if (it.type === 'image') return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${c}" stroke-dasharray="6 5" vector-effect="non-scaling-stroke"/><text x="${x + 8 * s}" y="${y + 18 * s}" font-size="${12 * s}" fill="${c}" font-family="${FONT}">PICTURE${it.text ? ': ' + esc(it.text) : ''}</text>`;
      if (it.type === 'frame') return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" fill-opacity=".04" stroke="${c}" stroke-opacity=".6" stroke-width="1.5" vector-effect="non-scaling-stroke"/><text x="${x + 10 * s}" y="${y + 20 * s}" font-size="${14 * s}" fill="${c}" font-family="${FONT}">${esc(it.text || '')}</text>`;
      if (it.type === 'text') return textBlock(it, x, y, w, h, 2 * s, (it.size || 18) * s, false, c);
      const common = `fill="${c}" fill-opacity="${it.type === 'note' ? 0.13 : 0.07}" stroke="${c}" stroke-width="${it.type === 'note' ? 1.5 : 2}" vector-effect="non-scaling-stroke"`;
      const shape = it.type === 'ellipse' ? `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" ${common}/>`
        : it.type === 'diamond' ? `<path d="M${x + w / 2},${y} L${x + w},${y + h / 2} L${x + w / 2},${y + h} L${x},${y + h / 2} Z" ${common}/>` : `<rect x="${x}" y="${y}" width="${w}" height="${h}" ${common}/>`;
      const box = it.type === 'diamond' ? [x + w * 0.2, y + h * 0.2, w * 0.6, h * 0.6] : [x, y, w, h];
      return shape + textBlock(it, box[0], box[1], box[2], box[3], 10 * s, 15 * s, it.type !== 'note', '#E6FFF1') + (it.tag ? `<text x="${x + 10 * s}" y="${y + h - 9 * s}" font-size="${12 * s}" fill="${c}" fill-opacity=".85" font-family="${FONT}">${esc(it.tag)}</text>` : '');
    }).join('');
  }
  const svgHtml = (b) => `<div class="wb-stage" data-wbstage="${esc(b.id)}"><svg xmlns="${NS}" data-bid="${esc(b.id)}"><defs><marker id="wbh" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 Z" fill="#9fdcb4"/></marker></defs><g id="wbw">${world(b.items)}</g></svg>
    <div class="wb-zoom"><button data-z="in" aria-label="zoom in">+</button><button data-z="out" aria-label="zoom out">−</button><button data-z="fit" aria-label="fit the board">◱</button></div></div>`;

  let vw = { id: '', x: 0, y: 0, z: 1 }, lastView = '', cur = null;
  const stageOf = () => ctl.sec.querySelector('.wb-stage');
  function applyView() { const g = ctl.sec.querySelector('#wbw'); if (g) g.setAttribute('transform', `translate(${vw.x} ${vw.y}) scale(${vw.z})`); }
  function fit() {
    const stg = stageOf(); if (!stg || !cur || !cur.items.length) { vw.x = 0; vw.y = 0; vw.z = 1; return; }
    const r = stg.getBoundingClientRect(), W = r.width || 340, H = r.height || 420, ids = byIdMap(cur.items);
    // one far-off or enormous thing must not shrink everything else to a dot: fit the bulk of the board (200x the typical size around the middle)
    const boxes = cur.items.map((it) => bbox(it, ids)), med = (l) => { const a = l.slice().sort((p, q) => p - q); return a[a.length >> 1]; };
    const mx = med(boxes.map((q) => q.x + q.w / 2)), my = med(boxes.map((q) => q.y + q.h / 2)), ms = Math.max(med(boxes.map((q) => Math.max(q.w, q.h))), 1e-6), lim = ms * 200;
    let use = boxes.filter((q) => Math.abs(q.x + q.w / 2 - mx) <= lim && Math.abs(q.y + q.h / 2 - my) <= lim && Math.max(q.w, q.h) <= lim); if (!use.length) use = boxes;
    let a = 1e99, b = 1e99, c = -1e99, d = -1e99;
    for (const q of use) { a = Math.min(a, q.x); b = Math.min(b, q.y); c = Math.max(c, q.x + q.w); d = Math.max(d, q.y + q.h); }
    const bw = Math.max(c - a, 1e-6), bh = Math.max(d - b, 1e-6), z = Math.min(W / bw, H / bh) * 0.9;
    vw.z = Math.max(1e-9, Math.min(1e9, z)); vw.x = W / 2 - ((a + c) / 2) * vw.z; vw.y = H / 2 - ((b + d) / 2) * vw.z;
  }
  function zoomAt(f, px, py) { const z = Math.max(1e-9, Math.min(1e9, vw.z * f)), k = z / vw.z; vw.x = px - (px - vw.x) * k; vw.y = py - (py - vw.y) * k; vw.z = z; applyView(); }
  const placed = () => { const stg = stageOf(); if (!stg) return; if (vw.id !== stg.dataset.wbstage) { vw.id = stg.dataset.wbstage; fit(); } applyView(); };

  const ctl = N.page({
    id: 'whiteboard', icon: '▦', label: 'WHITEBOARD', group: 'WORK', call: 'phoneWhiteboard', every: 20000,
    args: () => { const v = ctl.state.view || ''; return v.startsWith('b:') ? [v.slice(2)] : []; },
    render: (d, c) => {
      if (c.view !== lastView) { lastView = c.view; vw.id = ''; }
      if (c.view && c.view.startsWith('b:')) {
        const id = c.view.slice(2);
        let b = d.board && d.board.id === id ? d.board : null;
        if (b) cacheBoard(b); else if (d.asked === id) b = null; else b = cached(id);
        const name = (d.boards.find((x) => x.id === id) || b || {}).name || 'BOARD';
        const top = `<div class="nt-top"><button class="nt-back" data-nt="back">‹ BACK</button><span>${esc(name)}</span></div>`;
        if (!b && d.asked === id) return `${top}<div class="card warn"><div class="h">THIS BOARD IS NOT ON THE LAPTOP ANY MORE</div><div class="sub nt-wrap">It has no safety copy there (it may have been deleted). Go back to see the boards that are.</div></div>`;
        if (!b) return `${top}<div class="card ${c.up ? '' : 'away'}"><div class="h">${c.up ? 'LOADING THE BOARD…' : 'THIS BOARD IS NOT SAVED ON THIS PHONE'}</div><div class="sub nt-wrap">${c.up ? 'One moment.' : 'Open it once while the laptop is on and it stays here.'}</div></div>`;
        cur = b;
        return `${top}${svgHtml(b)}<div class="hint nt-wrap">Drag to move, pinch to zoom. ${b.n} thing${b.n === 1 ? '' : 's'}${b.cut ? ` (the first ${b.items.length} are drawn)` : ''}. This is the laptop's last safety copy from ${esc(new Date(b.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}. View only.</div>`;
      }
      if (!d.boards.length) return '<div class="card"><div class="h">NO BOARDS TO SHOW YET</div><div class="sub nt-wrap">The phone shows the laptop\'s safety copies of your boards. They appear as you work on a board in WHITEBOARD on the laptop (a copy is made a few seconds after a change).</div></div>';
      return `<div class="wb-list">${d.boards.map((b) => `<button class="wb-card" data-open="b:${esc(b.id)}"><div class="h">BOARD · ${b.n} THING${b.n === 1 ? '' : 'S'}</div><div class="big">${esc(b.name)}</div><div class="sub nt-wrap">copy from ${esc(ago(b.at))}</div></button>`).join('')}</div><div class="hint nt-wrap">VIEW ONLY. Boards are made and changed on the laptop.</div>`;
    },
  });
  // after every redraw: put the view back; opening a board asks the laptop for it
  new MutationObserver(placed).observe(ctl.sec.querySelector('.nt-body'), { childList: true });
  ctl.sec.addEventListener('click', (e) => {
    const op = e.target.closest('[data-open]');
    if (op) { const id = String(op.dataset.open).slice(2); ctl.load().then(() => { if (ctl.state.view === 'b:' + id && (ctl.state.data?.asked || '') !== id) ctl.load(); }); return; } // (a poll already under way answered before the tap: ask again once)
    const z = e.target.closest('[data-z]'); if (!z) return;
    const r = stageOf()?.getBoundingClientRect(); if (!r) return;
    if (z.dataset.z === 'fit') { fit(); applyView(); } else zoomAt(z.dataset.z === 'in' ? 1.6 : 1 / 1.6, r.width / 2, r.height / 2);
  });
  addEventListener('hs-up', (e) => { if (!e.detail && ctl.state.data && ctl.state.live) { ctl.state.live = false; ctl.draw(); } }); // the laptop just went: say AS OF now, not at the next ask
  // drag to pan, two fingers to zoom (pointer events; the stage has touch-action none)
  const ptr = new Map();
  const mid = () => { const p = [...ptr.values()]; return p.length > 1 ? [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2, Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1])] : [p[0][0], p[0][1], 0]; };
  const rel = (e) => { const r = stageOf().getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  ctl.sec.addEventListener('pointerdown', (e) => { if (!e.target.closest('.wb-stage') || e.target.closest('.wb-zoom')) return; ptr.set(e.pointerId, rel(e)); try { e.target.setPointerCapture?.(e.pointerId); } catch {} });
  ctl.sec.addEventListener('pointermove', (e) => {
    if (!ptr.has(e.pointerId) || !stageOf()) return;
    const before = mid(); ptr.set(e.pointerId, rel(e)); const after = mid();
    vw.x += after[0] - before[0]; vw.y += after[1] - before[1];
    if (before[2] > 0 && after[2] > 0) zoomAt(after[2] / before[2], after[0], after[1]); else applyView();
  });
  const up = (e) => { ptr.delete(e.pointerId); };
  ctl.sec.addEventListener('pointerup', up); ctl.sec.addEventListener('pointercancel', up);
  ctl.sec.addEventListener('wheel', (e) => { if (!e.target.closest('.wb-stage') || !stageOf()) return; e.preventDefault(); const [x, y] = rel(e); zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, x, y); }, { passive: false });
  window.PhoneWhiteboardView = { get: () => ({ ...vw }), fit: () => { fit(); applyView(); } }; // (for the off-screen test)
})();
