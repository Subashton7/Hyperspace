// STORAGE page: the colored boxes (bigger box = more space), and moving them. Click a box to pick it, drag it onto another
// drive, double-click to go inside. The rules are in logic.js; reading and moving happen in main.js.
(() => {
  const L = window.StorageLogic, root = document.getElementById('view-storage');
  if (!L || !root || typeof hs === 'undefined' || hs.remote || window.__storagePage) return;
  window.__storagePage = true;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  root.innerHTML = `<div class="sg">
    <div class="sg-drives" id="sg-drives"></div>
    <div class="sg-line"><nav class="sg-path" id="sg-path" aria-label="Where you are"></nav><div class="sg-types" id="sg-types"></div></div>
    <div class="sg-mid">
      <div class="sg-map" id="sg-map"><canvas id="sg-c"></canvas><canvas id="sg-o"></canvas><div class="sg-empty" id="sg-empty" hidden></div></div>
      <div class="sg-list"><h3 id="sg-lh"></h3><ul id="sg-list"></ul></div>
    </div>
    <div class="sg-tray" id="sg-tray" role="status"></div>
  </div>`;
  const $s = (id) => root.querySelector('#sg-' + id);
  const map = $s('map'), cv = $s('c'), ov = $s('o'), g = cv.getContext('2d'), og = ov.getContext('2d');
  const tip = document.createElement('div'); tip.className = 'sg-tip'; tip.hidden = true;
  const ghost = document.createElement('div'); ghost.className = 'sg-ghost'; ghost.hidden = true;
  root.append(tip, ghost);

  let S = null, M = null, cur = '', at = '', boxes = [], picked = new Map(), hover = null, only = -1, busy = '', said = null, later = false, W = 0, H = 0, started = false;
  const name = (p) => { const b = L.parts(p); return b.length > 1 ? b[b.length - 1] : b[0]; };
  const drv = (id) => S.drives.find((d) => d.id === id);
  const title = (d) => (d.label ? `${d.label} (${d.id})` : d.id);
  const why = (p) => (S ? L.whyNot(p, S.env) : 'x');
  const here = () => (M ? L.find(M.tree, M.root, at) : null);
  const lost = () => (M && M.whole !== false && at === M.root ? Math.max(0, M.size - M.free - M.tree.s) : 0);
  const call = async (n, ...a) => { try { return await hs.call(n, ...a); } catch (e) { said = { bad: true, text: String(e.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '') }; tray(); return null; } };

  // ---------- drives ----------
  function drives() {
    $s('drives').innerHTML = S.drives.map((d) => {
      const used = d.size - d.free, p = Math.round((used / d.size) * 100);
      const s = d.scan, note = s ? `Reading: ${(s.files || 0).toLocaleString('en-US')} files, ${L.size(s.bytes || 0)}` : d.at ? `Scanned ${L.ago(Date.now() - d.at)}${d.stale ? ', scan again for exact numbers' : ''}` : 'Not scanned yet';
      return `<div class="sg-drive${d.id === cur ? ' on' : ''}" data-d="${d.id}" role="button" tabindex="0" aria-pressed="${d.id === cur}" aria-label="Show ${esc(title(d))}">
        <div class="sg-dh"><b>${esc(d.id)}</b><span>${esc(d.label || (d.system ? 'Windows drive' : ''))}</span><span class="free">${L.size(d.free)} free of ${L.size(d.size)}</span></div>
        <div class="sg-bar${d.free / d.size < 0.12 ? ' low' : ''}" title="${p}% full"><i style="width:${p}%"></i></div>
        <div class="sg-df"><span>${esc(note)}</span><button class="sg-link" data-scan="${d.id}">${s ? 'STOP' : d.at ? 'SCAN AGAIN' : 'SCAN'}</button></div></div>`;
    }).join('');
  }
  $s('drives').addEventListener('click', (e) => {
    const b = e.target.closest('[data-scan]');
    if (b) { const d = drv(b.dataset.scan); if (d.scan) call('storageScanStop', d.id); else scan(d.id); return; }
    const c = e.target.closest('[data-d]'); if (c) show(c.dataset.d);
  });
  $s('drives').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.d) { e.preventDefault(); show(e.target.dataset.d); } });
  async function scan(id) { if (await call('storageScan', id)) { drv(id).scan = { files: 0, bytes: 0, top: [] }; drives(); empty(); } }
  async function show(id, where) {
    if (id !== cur) picked.clear();
    cur = id; M = await call('storageMap', id); at = M ? (where && L.find(M.tree, M.root, where) ? where : M.root) : ''; hover = null;
    drives(); view();
    if (!M && !drv(id).scan) scan(id);
  }
  function go(p) { at = p; hover = null; view(); }

  // ---------- the map ----------
  function view() { path(); types(); list(); layout(); tray(); empty(); }
  function empty() {
    const el = $s('empty'), d = S && drv(cur), s = d && d.scan;
    el.hidden = !!M || !d; if (el.hidden) return;
    el.innerHTML = s ? `<b>Reading ${esc(d.id)}</b><span>${(s.files || 0).toLocaleString('en-US')} files so far. The boxes appear when it is done.</span>` : `<b>${esc(d.id)} is not scanned yet</b><button class="sg-main" data-scan="${d.id}">SCAN ${esc(d.id)}</button>`;
    if (s) early(s.top || []); else og.clearRect(0, 0, W, H);
  }
  $s('empty').addEventListener('click', (e) => { const b = e.target.closest('[data-scan]'); if (b) scan(b.dataset.scan); });
  function early(top) { // while the first scan runs: the biggest folders as they grow, outlines only
    og.clearRect(0, 0, W, H); og.strokeStyle = 'rgba(0,255,110,.35)'; og.fillStyle = '#8fc7a2'; og.font = '13px "Share Tech Mono", monospace'; og.textBaseline = 'top';
    for (const b of L.squarify(top.map(([n, s]) => ({ n, s })), 0, 0, W, H)) { og.strokeRect(b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3); if (b.w > 60 && b.h > 24) label(og, `${b.n} ${L.size(b.s)}`, b.x + 8, b.y + 7, b.w - 14); }
  }
  function path() {
    if (!M) { $s('path').innerHTML = ''; return; }
    const bits = L.parts(at), out = []; let p = '';
    bits.forEach((b, i) => { p = i ? L.join(p, b) : b + '\\'; out.push(`<button class="sg-link" data-p="${esc(p)}"${i === bits.length - 1 ? ' aria-current="page"' : ''}>${esc(b)}</button>`); });
    $s('path').innerHTML = out.join('<i>›</i>');
  }
  $s('path').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) go(b.dataset.p); });
  function types() {
    const n = here(); if (!n) { $s('types').innerHTML = ''; return; }
    const t = L.byType(n);
    $s('types').innerHTML = L.TYPES.map((x, i) => (t[i] > 0 ? `<button data-t="${i}" aria-pressed="${only === i}" title="Click to light up only this"><i style="background:${x.color}"></i>${x.label} <em>${L.size(t[i])}</em></button>` : '')).join('');
  }
  $s('types').addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; only = only === +b.dataset.t ? -1 : +b.dataset.t; types(); draw(); });

  function layout() {
    const r = map.getBoundingClientRect(), k = window.devicePixelRatio || 1; W = r.width; H = r.height;
    for (const c of [cv, ov]) { c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k)); c.getContext('2d').setTransform(k, 0, 0, k, 0, 0); }
    const n = here(); boxes = n && W > 0 ? L.layout(n, at, W, H, lost()) : [];
    for (const b of boxes) { b.target = b.lost ? null : b.path; b.type = b.lost ? -1 : b.rest ? b.rest[0] : L.isFile(b.node) ? b.node.t : -2; if (b.type === -2 && !b.head) b.type = L.mainType(b.node); b.ok = !b.lost && !why(b.path); }
    draw();
  }
  function label(c, t, x, y, w) { if (c.measureText(t).width > w) { let a = 0, b = t.length; while (a < b) { const m = (a + b + 1) >> 1; if (c.measureText(t.slice(0, m) + '…').width <= w) a = m; else b = m - 1; } if (a < 3) return; t = t.slice(0, a) + '…'; } c.fillText(t, x, y); }
  function draw() {
    g.clearRect(0, 0, W, H); g.textBaseline = 'top'; g.font = '13px "Share Tech Mono", monospace';
    for (const b of boxes) {
      const x = b.x + 0.5, y = b.y + 0.5, w = b.w - 1, h = b.h - 1;
      if (b.type === -2) { // a folder with a name bar
        g.fillStyle = b.depth % 2 ? '#00140a' : '#001c0e'; g.fillRect(x, y, w, h);
        g.strokeStyle = 'rgba(0,255,110,.28)'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        g.fillStyle = b.ok ? '#b8ffd0' : '#8fc7a2'; const s = L.size(b.node.s), sw = g.measureText(s).width;
        label(g, b.node.n, x + 6, y + 3, w - (w > sw + 70 ? sw + 20 : 12)); if (w > sw + 70) { g.fillStyle = '#8fc7a2'; g.fillText(s, x + w - sw - 6, y + 3); }
        continue;
      }
      g.globalAlpha = only >= 0 && b.type !== only ? 0.1 : b.ok ? 1 : 0.42;
      g.fillStyle = b.lost ? '#3b4540' : L.TYPES[b.type].color; g.fillRect(x, y, Math.max(0.5, w), Math.max(0.5, h));
      if (w > 58 && h > 20) {
        g.globalAlpha = only >= 0 && b.type !== only ? 0.35 : 1; g.fillStyle = b.ok ? '#000400' : '#eafff0';
        label(g, b.lost ? 'Windows only, not readable' : b.rest ? `${b.rest[2].toLocaleString('en-US')} small ${b.rest[2] === 1 ? 'file' : 'files'}` : b.node.n, x + 5, y + 4, w - 10);
        if (h > 38) label(g, L.size(b.s), x + 5, y + 20, w - 10);
      }
      g.globalAlpha = 1;
    }
    over();
  }
  const boxOf = (p) => boxes.find((b) => !b.rest && !b.lost && b.path === p);
  function over() {
    if (!M) return;
    og.clearRect(0, 0, W, H);
    for (const p of picked.keys()) { const b = boxOf(p); if (!b) continue; og.fillStyle = 'rgba(198,255,0,.22)'; og.fillRect(b.x, b.y, b.w, b.h); og.strokeStyle = '#c6ff00'; og.lineWidth = 3; og.strokeRect(b.x + 1.5, b.y + 1.5, b.w - 3, b.h - 3); }
    const b = hover && (boxOf(hover.path) || hover); if (b) { og.strokeStyle = '#ffffff'; og.lineWidth = 2; og.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2); }
    for (const li of $s('list').children) li.classList.toggle('hov', !!hover && !hover.lost && L.within(hover.path, li.dataset.p || '?'));
  }

  // ---------- the same as a list, for reading and for the keyboard ----------
  function list() {
    const n = here(); $s('lh').textContent = n ? `Biggest in ${name(at)}` : '';
    if (!n) { $s('list').innerHTML = ''; return; }
    const rows = (n.k || []).slice(0, 60).map((k) => { const p = L.join(at, k.n), no = why(p), dir = !L.isFile(k); return `<li data-p="${esc(p)}"><button class="sg-row${no ? ' no' : ''}" aria-pressed="${picked.has(p)}" title="${esc(no || k.n)}"><i style="background:${L.TYPES[L.mainType(k)].color}"></i><span>${esc(k.n)}</span><em>${L.size(k.s)}</em></button>${dir ? `<button class="sg-open" aria-label="Open ${esc(k.n)}" title="Open">›</button>` : ''}</li>`; });
    if (lost() > 0) rows.push(`<li><span class="sg-row no" style="min-height:40px" title="Windows keeps this to itself: restore points, search index, the drive's own bookkeeping"><i style="background:#3b4540"></i><span>Windows only, not readable</span><em>${L.size(lost())}</em></span></li>`);
    $s('list').innerHTML = rows.join('') || '<li style="padding:10px 14px">Only small files in here.</li>';
  }
  $s('list').addEventListener('click', (e) => { const li = e.target.closest('li[data-p]'); if (!li) return; if (e.target.closest('.sg-open')) go(li.dataset.p); else if (e.target.closest('.sg-row')) pick(li.dataset.p); });
  $s('list').addEventListener('dblclick', (e) => { const li = e.target.closest('li[data-p]'); if (li && li.querySelector('.sg-open') && !e.target.closest('.sg-open')) { picked.delete(li.dataset.p); go(li.dataset.p); } });
  $s('list').addEventListener('mouseover', (e) => { const li = e.target.closest('li[data-p]'); hover = li ? boxOf(li.dataset.p) || null : null; over(); });
  $s('list').addEventListener('mouseleave', () => { hover = null; over(); });

  // ---------- picking ----------
  function pick(p) {
    said = null;
    if (picked.has(p)) picked.delete(p);
    else {
      const no = why(p); if (no) { said = { text: `${name(p)}: ${no}` }; tray(); return; }
      for (const q of [...picked.keys()]) if (L.within(q, p) || L.within(p, q)) picked.delete(q); // the last click wins over what is inside or around it
      const n = L.find(M.tree, M.root, p); if (n) picked.set(p, n);
    }
    list(); over(); tray();
  }
  const sum = (m) => [...m.values()].reduce((t, n) => t + n.s, 0);
  const others = () => S.drives.filter((d) => d.id !== cur);
  function tray() {
    const el = $s('tray'); el.classList.toggle('bad', !!(said && said.bad));
    if (!S) return;
    if (S.move) {
      const m = S.move, p = m.total ? Math.min(100, (m.moved / m.total) * 100) : 0;
      el.innerHTML = `<span class="t"><b>Moving to ${esc(m.to)}</b> ${L.size(m.moved)} of ${L.size(m.total)} · ${esc(m.now)}</span><span class="prog"><i style="width:${p.toFixed(1)}%"></i></span><button data-a="cancel">CANCEL</button>`;
      return;
    }
    if (busy) { el.innerHTML = `<span class="t">${esc(busy)}</span>`; return; }
    if (S.cutOff && !later && !said && !picked.size) { el.classList.add('bad'); el.innerHTML = '<span class="t"><b>A move was cut off.</b> TIDY UP finishes what was finished and puts back the rest. It deletes nothing it is not sure about.</span><button data-a="later">LATER</button><button class="sg-main" data-a="tidy">TIDY UP</button>'; return; }
    if (said) { el.innerHTML = `<span class="t" title="${esc(said.text)}">${esc(said.text)}</span>${said.undo ? `<button data-undo="${said.undo}">MOVE IT BACK</button>` : ''}<button data-a="ok">OK</button>`; return; }
    if (!picked.size) { el.innerHTML = `<span class="t">${M ? 'Drag a box onto another drive, or click boxes to pick them. Double-click opens a folder.' : ''}</span>${S.moves.some((m) => !m.undo) ? '<button class="sg-link" data-a="log">PAST MOVES</button>' : ''}`; return; }
    const one = picked.size === 1 && [...picked.keys()][0], up = one && one.slice(0, one.lastIndexOf('\\')), canUp = up && L.parts(up).length > 1 && L.within(up, at) && up !== at && !why(up);
    el.innerHTML = `<span class="t"><b>${L.size(sum(picked))}</b> · ${esc(one ? name(one) : picked.size + ' picked')}</span>${canUp ? `<button data-up="${esc(up)}" title="${esc(up)}">PICK ALL OF ${esc(name(up).slice(0, 24).toUpperCase())}</button>` : ''}<button data-a="clear">CLEAR</button>${others().map((d) => `<button class="sg-main" data-to="${d.id}">MOVE TO ${d.id}</button>`).join('')}`;
  }
  $s('tray').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.to) return ask([...picked.keys()], d.to);
    if (d.up) return pick(d.up);
    if (d.undo) return undo(d.undo);
    if (d.a === 'ok') said = null;
    if (d.a === 'later') later = true;
    if (d.a === 'clear') { picked.clear(); list(); over(); }
    if (d.a === 'cancel') { b.disabled = true; b.textContent = 'STOPPING'; return call('storageCancel'); }
    if (d.a === 'log') return log();
    if (d.a === 'tidy') {
      const r = await call('storageTidy'); await load(); if (!r) return;
      const n = (h) => r.filter((x) => x.how === h).length, bits = [n('moved') && `${n('moved')} finished`, n('back') && `${n('back')} put back`, n('both') && `${n('both')} now at both places (nothing was deleted)`, n('away') && `${n('away')} waiting: connect the other drive, then TIDY UP again`, n('stuck') && `${n('stuck')} left alone to be safe (in use, or its copy is missing or different): ${r.filter((x) => x.how === 'stuck').map((x) => name(x.from)).join(', ')}`, n('lost') && `${n('lost')} not found at either place`].filter(Boolean);
      said = { text: 'Tidied up: ' + (bits.join(', ') || 'nothing was left') + '.', bad: n('stuck') + n('lost') + n('away') > 0 }; later = n('stuck') + n('away') > 0;
    }
    tray();
  });

  // ---------- mouse on the map ----------
  let down = null, drag = null;
  const xy = (e) => { const r = map.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const targetOf = (b) => (b && !b.lost ? b.path : null); // "small files" stand for the folder they are in
  map.addEventListener('pointerdown', (e) => { if (e.button || !M || e.target.closest('button')) return; const b = L.hit(boxes, ...xy(e)); if (b) down = { x: e.clientX, y: e.clientY, p: targetOf(b), id: e.pointerId }; });
  map.addEventListener('pointermove', (e) => {
    if (drag || !M) return;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return startDrag(e);
    const b = L.hit(boxes, ...xy(e)); if (b !== hover) { hover = b; over(); } showTip(b, e);
  });
  map.addEventListener('pointerleave', () => { if (!drag) { hover = null; tip.hidden = true; over(); } });
  let lastClick = { t: 0, p: '' };
  map.addEventListener('pointerup', () => {
    if (drag || !down) { down = null; return; }
    const p = down.p; down = null; if (!p || p === at) return;
    const now = Date.now(), n = L.find(M.tree, M.root, p);
    if (now - lastClick.t < 380 && lastClick.p === p) { // double-click: into the folder, or into the folder around a file
      picked = lastClick.before; lastClick.t = 0; const dir = L.isFile(n) ? p.slice(0, p.lastIndexOf('\\')) : p; tip.hidden = true;
      return go(L.parts(dir).length > 1 ? dir : M.root);
    }
    lastClick = { t: now, p, before: new Map(picked) }; pick(p);
  });
  function showTip(b, e) {
    if (!b) { tip.hidden = true; return; }
    const no = b.lost ? '' : why(b.path);
    tip.innerHTML = b.lost ? `<b>Windows only, not readable</b>${L.size(b.s)}<small>Restore points, search index and the drive's own bookkeeping.</small>`
      : `<b>${esc(b.rest ? `${b.rest[2].toLocaleString('en-US')} small files in ${name(b.path)}` : b.node.n)}</b>${L.size(b.s)} · ${b.type >= 0 ? L.TYPES[b.type].label : `${L.files(b.node).toLocaleString('en-US')} files`}<small>${esc(b.path)}</small>${b.node && b.node.h ? `<small>${L.size(b.node.h)} of this also has a second name somewhere else</small>` : ''}${no ? `<small class="no">${esc(no)}</small>` : ''}`;
    tip.hidden = false; place(tip, e);
  }
  function place(el, e) { const r = el.getBoundingClientRect(); el.style.left = Math.max(4, Math.min(innerWidth - r.width - 8, e.clientX + 16)) + 'px'; el.style.top = Math.max(4, e.clientY + 18 + r.height > innerHeight ? e.clientY - r.height - 12 : e.clientY + 18) + 'px'; }

  function startDrag(e) {
    const p = down.p; tip.hidden = true;
    if (S.move || busy) { down = null; return; }
    const no = p && p !== at ? why(p) : 'x';
    if (no) { said = { text: p && p !== at ? `${name(p)}: ${no}` : 'Pick a box to move.' }; down = null; tray(); return; }
    const list_ = picked.has(p) ? [...picked.keys()] : [p]; // dragging a picked box takes all picked ones along
    drag = { list: list_, over: null };
    try { map.setPointerCapture(e.pointerId); } catch {}
    map.classList.add('drag'); ghost.hidden = false;
    ghost.textContent = `${list_.length > 1 ? list_.length + ' things' : name(p)} · ${L.size(list_.reduce((t, q) => t + ((L.find(M.tree, M.root, q) || {}).s || 0), 0))}`;
    root.querySelectorAll('.sg-drive').forEach((d) => d.classList.toggle('can', d.dataset.d !== cur));
    dragging(e);
  }
  function dragging(e) {
    if (!drag) return; place(ghost, e);
    const el = document.elementFromPoint(e.clientX, e.clientY), d = el && el.closest && el.closest('.sg-drive'), id = d && d.dataset.d !== cur ? d.dataset.d : null;
    if (id !== drag.over) { drag.over = id; root.querySelectorAll('.sg-drive').forEach((x) => x.classList.toggle('over', x.dataset.d === id)); }
  }
  function endDrag(ok) {
    if (!drag) return; const d = drag; drag = null; down = null; ghost.hidden = true; map.classList.remove('drag');
    root.querySelectorAll('.sg-drive').forEach((x) => x.classList.remove('can', 'over'));
    if (ok && d.over) ask(d.list, d.over);
  }
  window.addEventListener('pointermove', dragging);
  window.addEventListener('pointerup', () => endDrag(true));
  window.addEventListener('pointercancel', () => endDrag(false));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (drag) endDrag(false); else closeBox(); } });

  // ---------- the question before a move ----------
  let veil = null, back = null;
  function closeBox() { if (!veil) return; veil.remove(); veil = null; if (back && back.isConnected) back.focus(); }
  function box(html) {
    closeBox(); back = document.activeElement; veil = document.createElement('div'); veil.className = 'sg-veil';
    veil.innerHTML = `<div class="sg-box" role="dialog" aria-modal="true" aria-labelledby="sg-bt">${html}</div>`; root.appendChild(veil);
    veil.addEventListener('pointerdown', (e) => { if (e.target === veil) closeBox(); });
    veil.addEventListener('keydown', (e) => { if (e.key !== 'Tab') return; const f = [...veil.querySelectorAll('button:not(:disabled), input')], a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } });
    const f = veil.querySelector('[data-x]') || veil.querySelector('button'); if (f) f.focus();
    return veil;
  }
  async function plan(fn, again) {
    busy = 'Looking inside, so nothing is moved that should stay...'; said = null; tray();
    const p = await fn(); busy = ''; tray();
    if (p) confirm(p, again);
  }
  const ask = (paths, to, folder) => plan(() => call('storagePlan', paths, to, folder), { paths, to });
  const undo = (id) => { closeBox(); plan(() => call('storageUndo', id)); };
  const refusedHtml = (p) => (p.refused.length ? `<p class="warn">${p.items.length ? 'These stay where they are:' : 'This can\'t be moved:'}</p><ul>${p.refused.map((r) => `<li>${esc(name(r.from))}<small>${esc(r.why)}</small></li>`).join('')}</ul>` : '');
  function confirm(p, again) {
    if (!p.items.length) { box(`<h2 id="sg-bt">Nothing to move</h2>${refusedHtml(p)}<div class="go"><button data-x class="sg-main">OK</button></div>`).querySelector('[data-x]').onclick = closeBox; return; }
    const same = p.bytes - p.frees > L.MB, one = p.items.length === 1;
    const v = box(`<h2 id="sg-bt">${p.undo ? 'Move back' : 'Move'} ${L.size(p.bytes)} to ${esc(p.to)}?</h2>
      <ul>${p.items.map((i) => `<li>${esc(name(i.from))} · ${L.size(i.bytes)}<small>goes to ${esc(i.to)}</small></li>`).join('')}</ul>
      ${again && !p.undo ? '<p><button class="sg-link" id="sg-where">CHOOSE ANOTHER FOLDER</button></p>' : ''}
      ${refusedHtml(p)}
      <div class="rooms"><div>${esc(p.from)} free<br><b>${L.size(p.fromFree)} → ${L.size(p.fromFree + p.frees)}</b></div><div>${esc(p.to)} free<br><b>${L.size(p.toFree)} → ${p.full ? 'too full' : L.size(p.toFree - p.bytes)}</b></div></div>
      ${same ? `<p class="warn">${L.size(p.bytes - p.frees)} of this also has a second name somewhere else on ${esc(p.from)}, so moving it does not free that part.</p>` : ''}
      ${p.full ? `<p class="warn">${esc(p.to)} needs ${L.size(p.full)} more free space for this (a little is always kept free). Pick less.</p>` : `${p.canLink ? `<label><input type="checkbox" id="sg-sign"><span>Leave a signpost at the old place. It takes no space, and programs that look there still find the ${one ? 'folder' : 'folders'}. It only works while ${esc(p.to)} is connected.</span></label>` : ''}
      <p>Everything is copied and compared first. The original is only deleted when the copy is identical.</p>`}
      <div class="go"><button data-x>CANCEL</button>${p.full ? '' : '<button class="sg-main" id="sg-go">MOVE</button>'}</div>`);
    v.querySelector('[data-x]').onclick = closeBox;
    const w = v.querySelector('#sg-where'); if (w) w.onclick = async () => { const f = await call('storagePick', p.to); if (f && f.error) { said = { text: f.error, bad: true }; closeBox(); tray(); } else if (f) { closeBox(); ask(again.paths, again.to, f); } };
    const b = v.querySelector('#sg-go'); if (b) b.onclick = async () => { const link = !!(v.querySelector('#sg-sign') || {}).checked; closeBox(); if (await call('storageGo', p.ticket, { link })) { picked.clear(); list(); over(); await load(); } };
  }
  function log() {
    const rows = S.moves.filter((m) => !m.undo && m.items.some((i) => i.ok));
    const v = box(`<h2 id="sg-bt">Past moves</h2><ul style="max-height:380px">${rows.map((m) => { const ok = m.items.filter((i) => i.ok), left = ok.filter((i) => !i.undone); return `<li>${esc(ok.map((i) => name(i.from)).join(', ').slice(0, 160))} · ${L.size(ok.reduce((t, i) => t + i.bytes, 0))}<small>${esc(L.drive(ok[0].from))} to ${esc(L.drive(ok[0].to))}, ${L.ago(Date.now() - m.at)}</small>${left.length ? `<button data-undo="${m.id}">MOVE BACK</button>` : '<small>moved back</small>'}</li>`; }).join('') || '<li>Nothing moved yet.</li>'}</ul><div class="go"><button data-x>CLOSE</button></div>`);
    v.querySelector('[data-x]').onclick = closeBox; v.querySelectorAll('[data-undo]').forEach((b) => { b.onclick = () => undo(b.dataset.undo); });
  }

  // ---------- news from the background ----------
  hs.on('storage', async (e) => {
    if (!started || !S) return;
    if (e.scan) { const d = drv(e.scan); if (d) { d.scan = { files: e.files, bytes: e.bytes, top: e.top }; const f = document.activeElement; if (!f || !f.closest || !f.closest('.sg-drives')) drives(); if (e.scan === cur) empty(); } }
    if (e.scanned) { if (e.error) said = { bad: true, text: `${e.scanned}: ${e.error}` }; const keep = e.scanned === cur ? at : null; await load(); if (keep !== null) show(cur, keep); }
    if (e.move) { S.move = e.move; tray(); }
    if (e.moved) {
      const m = e.moved, all = m.done === m.of, u = (await load(), S.moves.find((x) => !x.undo && x.items.some((i) => i.ok && !i.undone)));
      said = { bad: !!m.error || m.left, undo: m.done && !m.undo && u ? u.id : '', text: m.error ? `${m.error}${m.done ? ` ${m.done} of ${m.of} were moved before that.` : ''}` : m.stopped ? (m.done ? `Stopped. ${m.done} of ${m.of} were moved, the rest is untouched.` : 'Stopped. Nothing was moved.') : `${L.size(m.bytes)} ${m.undo ? 'moved back' : 'moved'}${all ? '' : ` (${m.done} of ${m.of})`}. Every file was compared.` };
      await show(cur, at);
    }
  });
  async function load() { const s = await call('storageState'); if (s) { S = s; if (cur) drives(); tray(); } return s; }
  async function start() {
    if (started) return; started = true;
    if (!(await load()) || !S.drives.length) { started = false; return; }
    show((S.drives.find((d) => d.system) || S.drives[0]).id);
    for (const d of S.drives) if (!d.at && !d.scan) scan(d.id);
  }
  let rt = 0;
  new ResizeObserver(() => { if (map.clientWidth < 10) return; cancelAnimationFrame(rt); rt = requestAnimationFrame(() => { if (!started) return start(); if (Math.abs(map.clientWidth - W) > 1 || Math.abs(map.clientHeight - H) > 1) { layout(); empty(); } }); }).observe(map);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (M) draw(); });
  if (window.hsModules && hsModules.find) hsModules.find([['STORAGE', 'menu', 'storage disk space drive full big files folders boxes map move wiztree treemap free up', () => window.showView && window.showView('storage')]]);
  window.hsStorage = { boxes: () => boxes, picked: () => [...picked.keys()], at: () => at, show, go }; // for test.js
})();
