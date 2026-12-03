'use strict';
// MOTION: sliders that move by themselves in time with the music (movers), plus macro knobs that move several sliders at once.
// Movers follow the real beat only (VJ.onBeat + VJ.beat); in silence they HOLD and the tab says so. No internal beat clock.
// Sliders are driven with VJ.setParam(key, norm, true) (quiet = does not restart the autosave timer).
// What PARAMS entries really are (checked in app.js): entries are never deleted; a slider re-registers under the same key whenever its tab is
// drawn again. A hidden tab's entry still works (its apply() changes the real setting) UNLESS a project was loaded since: then the entry
// belongs to the old project's objects. So on 'load' every entry whose input is not in the page is marked stale and skipped until it re-registers.
(() => {
  if (!window.VJ) return;
  const el = VJ.el;
  const SHAPES = [['wave', 'Wave'], ['up', 'Ramp up'], ['down', 'Ramp down'], ['onoff', 'On / off'], ['steps', 'Random steps'], ['pulse', 'Beat pulse']];
  const LENS = [0.25, 0.5, 1, 2, 4, 8, 16];
  const lenName = (v) => ({ 0.25: '1/4', 0.5: '1/2' }[v] || String(v));
  const SILENT_BEATS = 2.5;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pct = (v, d) => { v = +v; return isFinite(v) ? clamp(v, 0, 100) : d; };

  /* ---------- saved state: S.motion = { on, movers: [...], macros: [...] } ---------- */
  function ensure() {
    const S = VJ.S; let M = S.motion;
    if (!M || typeof M !== 'object') M = S.motion = {};
    if (!Array.isArray(M.movers)) M.movers = [];
    if (!Array.isArray(M.macros)) { M.macros = []; for (let i = 1; i <= 4; i++) M.macros.push({ id: i, name: 'Macro ' + i, v: 0, targets: [] }); }
    if (M.on === undefined) M.on = true;
    M.movers.forEach(m => { m.shape = SHAPES.some(s => s[0] === m.shape) ? m.shape : 'wave'; m.len = LENS.includes(+m.len) ? +m.len : 1; m.from = pct(m.from, 0); m.to = pct(m.to, 100); m.on = m.on !== false; m.free = !!m.free; if (m.orig === undefined) m.orig = null; });
    M.macros.forEach((m, i) => { if (!m.id) m.id = i + 1; m.name = m.name || 'Macro ' + m.id; m.v = clamp(+m.v || 0, 0, 1); if (!Array.isArray(m.targets)) m.targets = []; m.targets.forEach(t => { t.from = pct(t.from, 0); t.to = pct(t.to, 100); }); });
    return M;
  }
  const mkey = (id) => 'motion|macro' + id;
  const macroById = (id) => ensure().macros.find(m => m.id === id);
  const dirty = new Set();   // macro ids whose targets need moving (done in the frame loop, quietly)

  /* ---------- reaching sliders ---------- */
  let staleSet = new WeakSet();
  function entry(key) {
    if (!key) return null;
    const q = VJ.PARAMS.get(key); if (!q) return null;
    if (key.startsWith('motion|')) return q;
    return staleSet.has(q) ? null : q;
  }
  const normOf = (q) => { const r = q.max - q.min; return r ? clamp((+q.el.value - q.min) / r, 0, 1) : 0; };
  VJ.on('load', () => {
    staleSet = new WeakSet();
    VJ.PARAMS.forEach((q, k) => { if (!k.startsWith('motion|') && !(q.el && q.el.isConnected)) staleSet.add(q); });
    ensure(); lastSent.clear(); dirty.clear(); hiddenMacros(); if (wrap && wrap.isConnected) draw();
  });
  function friendlyName(key, q) {
    const label = (q && q.label) || key.split('|').pop();
    const pre = key.split('|')[0], p = pre.split(':');
    if (key.startsWith('motion|')) return label;
    if (pre === 'master') return label + ' (Master panel)';
    if (p[0] === 'clip' && p[1] && p[2]) return label + ' (clip on layer ' + (+p[1] + 1) + ', slot ' + (+p[2] + 1) + ')';
    if (p[0] === 'layer' && p[1]) return label + ' (layer ' + (+p[1] + 1) + ')';
    if (p[0] === 'comp') return label + ' (Composition)';
    return label;
  }

  /* ---------- the shapes (u = place inside the length, 0 up to 1) ---------- */
  function hash01(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function shape01(name, u, cycle) {
    switch (name) {
      case 'up': return u;
      case 'down': return 1 - u;
      case 'onoff': return u < 0.5 ? 1 : 0;
      case 'steps': return hash01(cycle);
      case 'pulse': return Math.exp(-5 * u);
      default: return 0.5 - 0.5 * Math.cos(2 * Math.PI * u);   // wave: starts at From, peaks half way, back at From
    }
  }
  function valueAt(m, pos) {
    const c = pos / m.len, cycle = Math.floor(c), u = c - cycle;
    return clamp((m.from + (m.to - m.from) * shape01(m.shape, u, cycle)) / 100, 0, 1);
  }

  /* ---------- timing ---------- */
  let lastBeatAt = -1e9, paused = false;
  const T = { pos: null, now: null };   // test hooks only: a fixed beat position / a fixed clock
  VJ.onBeat(() => { lastBeatAt = performance.now(); });
  const nowMs = (now) => (T.now != null ? T.now : (now || performance.now()));
  function silent(now) {
    if (T.pos != null) return false;
    return now - lastBeatAt > SILENT_BEATS * 60000 / Math.max(40, VJ.S.bpm || 120);
  }
  const beatPos = () => (T.pos != null ? T.pos : VJ.beat.count + VJ.beat.phase);
  const timePos = (now) => now / 1000 * Math.max(40, VJ.S.bpm || 120) / 60;

  /* ---------- the engine (every frame, cheap) ---------- */
  const rt = new WeakMap();                 // mover -> { state }
  const lastSent = new Map();               // key -> last norm sent
  let anyWaiting = false, anyMoving = false;
  function send(key, n) {
    const prev = lastSent.get(key);
    if (prev !== undefined && Math.abs(prev - n) < 0.0005) return;
    lastSent.set(key, n); VJ.setParam(key, n, true);
  }
  function restore(m) {
    if (!entry(m.key)) return false;     // slider is not reachable: keep the old value and put it back when it returns
    VJ.setParam(m.key, m.orig, true); m.orig = null; lastSent.delete(m.key); VJ.changed();
    return true;
  }
  function applyMacro(mac) {
    mac.targets.forEach(t => {
      if (!entry(t.key)) return;
      VJ.setParam(t.key, clamp((t.from + (t.to - t.from) * mac.v) / 100, 0, 1), true);
    });
  }
  function tick(frameNow) {
    const M = ensure(), now = nowMs(frameNow);
    const run = M.on && !paused, sil = silent(now);
    anyWaiting = false; anyMoving = false;
    for (const m of M.movers) {
      let r = rt.get(m); if (!r) rt.set(m, r = { state: 'idle' });
      if (!(run && m.on)) {
        if (paused && M.on && m.on) { r.state = 'paused'; continue; }   // paused = freeze where it is
        r.state = 'idle'; if (m.orig != null) restore(m);
        continue;
      }
      if (!entry(m.key)) { r.state = 'na'; continue; }
      let pos;
      if (m.free) pos = timePos(now);
      else if (sil) { r.state = 'hold'; anyWaiting = true; continue; }
      else pos = beatPos();
      const q = entry(m.key);
      if (m.orig == null) { m.orig = normOf(q); lastSent.delete(m.key); }
      r.state = 'run'; anyMoving = true;
      send(m.key, valueAt(m, pos));
    }
    if (dirty.size) { const ids = [...dirty]; dirty.clear(); ids.forEach(id => { const mac = macroById(id); if (mac) applyMacro(mac); }); }
  }
  VJ.onFrame((now) => { try { tick(now); refreshReadout(false); } catch (e) { console.error('motion.js', e); } });

  /* ---------- macro sliders (made once, kept in PARAMS even while the tab is hidden) ---------- */
  let holder = null;
  function makeMacroSlider(parent, mac) {
    const id = mac.id;
    VJ.slider(parent, mac.name, 0, 100, 1, () => { const m = macroById(id); return m ? Math.round(m.v * 100) : 0; },
      (v) => { const m = macroById(id); if (m) { m.v = v / 100; dirty.add(id); } }, (v) => Math.round(v) + '%', mkey(id));
  }
  function hiddenMacros() {
    holder = el('div'); holder.style.display = 'none';
    ensure().macros.forEach(mac => makeMacroSlider(holder, mac));
  }

  /* ---------- picking a slider by clicking it (same gesture as MIDI Map) ---------- */
  let picking = null, banner = null;
  const PICK_EVENTS = ['mousedown', 'mouseup', 'click', 'dblclick', 'dragstart', 'input', 'touchstart'];
  function pickNode(e) {
    const n = e.target && e.target.closest ? e.target.closest('[data-pkey]') : null;
    if (!n) return null;
    const k = n.dataset.pkey;
    if (!VJ.PARAMS.get(k)) return null;
    if (picking.noMotion && k.startsWith('motion|')) return null;
    return k;
  }
  function swallow(e) {
    if (!picking) return;
    const k = pickNode(e); if (!k) return;
    e.preventDefault(); e.stopPropagation();
    if ((e.type === 'mousedown' && e.button === 0) || e.type === 'touchstart') { const cb = picking.cb; stopPicking(); cb(k); }
  }
  PICK_EVENTS.forEach(t => document.addEventListener(t, swallow, true));
  document.addEventListener('keydown', (e) => { if (picking && e.key === 'Escape') stopPicking(); });
  function startPicking(cb, noMotion, text) {
    stopPicking();
    picking = { cb, noMotion };
    banner = el('div', 'mo-banner');
    banner.append(el('span', null, text || 'Click any slider in the app to pick it. You can switch tabs first.'));
    const x = el('button', null, 'Cancel'); x.onclick = () => stopPicking(); banner.appendChild(x);
    document.body.appendChild(banner);
    document.body.classList.add('mo-picking');
  }
  function stopPicking() {
    picking = null; document.body.classList.remove('mo-picking');
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }
  function afterPick() { if (VJ.tab() !== 'motion') VJ.showTab('motion'); else draw(); }

  /* ---------- the tab ---------- */
  let wrap = null, statusEl = null, readouts = [], lastRead = 0;
  function css() {
    if (document.getElementById('mo-style')) return;
    const s = document.createElement('style'); s.id = 'mo-style';
    s.textContent = [
      '.mo-wrap{max-width:900px}',
      '.mo-top{display:flex;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap}',
      '.mo-status{color:var(--dim);font-size:12px;margin-bottom:8px}',
      '.mo-status.wait{color:#ffb02e}',
      '.mo-h{font-weight:700;margin:12px 0 6px;color:var(--text)}',
      '.mo-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:6px 8px;margin-bottom:6px}',
      '.mo-row.na{opacity:.6}',
      '.mo-name{flex:1 1 200px;min-width:160px;font-weight:600}',
      '.mo-name small{display:block;color:#ffb02e;font-weight:400;font-size:11px}',
      '.mo-row label,.mo-tgt label{color:var(--dim);font-size:11px;display:flex;align-items:center;gap:4px}',
      '.mo-row input[type=number],.mo-tgt input[type=number]{width:54px}',
      '.mo-bar{flex:0 0 90px;height:6px;background:var(--panel2);border-radius:3px;overflow:hidden}',
      '.mo-bar i{display:block;height:100%;width:0;background:var(--accent)}',
      '.mo-free{flex:1 1 100%}',
      '.mo-macro{background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:8px;margin-bottom:8px}',
      '.mo-macro .ctlrow{margin-bottom:4px}',
      '.mo-tgt{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:3px 0 3px 12px}',
      '.mo-banner{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:99999;background:var(--accent2);color:#fff;padding:8px 14px;border-radius:6px;display:flex;gap:12px;align-items:center;box-shadow:0 2px 12px #000a}',
      'body.mo-picking [data-pkey]{outline:1px dashed var(--accent2);cursor:crosshair}'
    ].join('\n');
    document.head.appendChild(s);
  }
  const lbl = (t, node) => { const l = el('label', null, t); l.appendChild(node); return l; };
  const num = (v, set) => { const i = el('input'); i.type = 'number'; i.min = 0; i.max = 100; i.step = 1; i.value = Math.round(v); i.onchange = () => { const p = pct(i.value, 0); set(p); i.value = Math.round(p); VJ.changed(); }; return i; };
  function sel(options, cur, set) { const s = el('select'); options.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; s.appendChild(o); }); s.value = String(cur); s.onchange = () => { set(s.value); VJ.changed(); }; return s; }
  function twoClick(label, fn) {
    const b = el('button', null, label); let armed = false, t = 0;
    b.onclick = () => {
      if (!armed) { armed = true; b.textContent = 'Sure?'; b.classList.add('on'); t = setTimeout(() => { armed = false; b.textContent = label; b.classList.remove('on'); }, 3000); }
      else { clearTimeout(t); fn(); }
    };
    return b;
  }
  function addMover(key) {
    ensure().movers.push({ key, label: friendlyName(key, VJ.PARAMS.get(key)), on: true, shape: 'wave', len: 1, from: 0, to: 100, free: false, orig: null });
    VJ.changed();
  }
  function addTarget(mac, key) {
    mac.targets.push({ key, label: friendlyName(key, VJ.PARAMS.get(key)), from: 0, to: 100 }); dirty.add(mac.id); VJ.changed();
  }
  function moverRow(m) {
    const r = el('div', 'mo-row'), q = entry(m.key);
    const nm = el('div', 'mo-name'); nm.appendChild(document.createTextNode(m.label || m.key));
    const note = el('small', null, 'not available right now'); note.hidden = !!q; nm.appendChild(note);
    r.classList.toggle('na', !q);
    const on = el('button', m.on ? 'on' : '', m.on ? 'On' : 'Off'); on.onclick = () => { m.on = !m.on; VJ.changed(); draw(); };
    const bar = el('div', 'mo-bar'), fill = el('i'); bar.appendChild(fill);
    r.append(nm, on,
      lbl('Shape', sel(SHAPES, m.shape, v => { m.shape = v; })),
      lbl('Length', sel(LENS.map(v => [v, lenName(v) + (v === 1 ? ' beat' : ' beats')]), m.len, v => { m.len = +v; })),
      lbl('From %', num(m.from, v => { m.from = v; })), lbl('To %', num(m.to, v => { m.to = v; })),
      bar,
      twoClick('Remove', () => { if (m.orig != null) restore(m); const M = ensure(), i = M.movers.indexOf(m); if (i >= 0) M.movers.splice(i, 1); VJ.changed(); draw(); }));
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = m.free; cb.onchange = () => { m.free = cb.checked; VJ.changed(); };
    const fr = lbl('', cb); fr.className = 'mo-free'; fr.appendChild(document.createTextNode('Keep moving without music (uses the BPM number)')); r.appendChild(fr);
    readouts.push({ m, fill, note, row: r });
    return r;
  }
  function macroCard(mac) {
    const c = el('div', 'mo-macro'), head = el('div', 'mo-top');
    head.style.marginBottom = '4px';
    const nm = el('input'); nm.type = 'text'; nm.value = mac.name; nm.style.width = '140px';
    nm.onchange = () => { mac.name = nm.value.trim() || ('Macro ' + mac.id); const q = VJ.PARAMS.get(mkey(mac.id)); if (q) q.label = mac.name; VJ.changed(); draw(); };
    head.append(nm, twoClick('Delete macro', () => { const M = ensure(), i = M.macros.indexOf(mac); if (i >= 0) M.macros.splice(i, 1); VJ.PARAMS.delete(mkey(mac.id)); VJ.changed(); draw(); }));
    c.appendChild(head);
    const sr = el('div'); c.appendChild(sr); makeMacroSlider(sr, mac);
    mac.targets.forEach(t => {
      const q = entry(t.key), r = el('div', 'mo-tgt'), n = el('div', 'mo-name', t.label || t.key);
      n.style.flex = '1 1 180px';
      if (!q) n.appendChild(el('small', null, 'not available right now'));
      r.append(n, lbl('From %', num(t.from, v => { t.from = v; dirty.add(mac.id); })), lbl('To %', num(t.to, v => { t.to = v; dirty.add(mac.id); })),
        twoClick('Remove', () => { const i = mac.targets.indexOf(t); if (i >= 0) mac.targets.splice(i, 1); VJ.changed(); draw(); }));
      c.appendChild(r);
    });
    const add = el('button', null, '+ Slider for this macro'); add.style.marginTop = '4px';
    add.onclick = () => startPicking((k) => { addTarget(mac, k); afterPick(); }, true, 'Click the slider that "' + mac.name + '" should move. You can switch tabs first.');
    c.appendChild(add);
    return c;
  }
  function draw() {
    if (!wrap) return;
    const M = ensure(); wrap.innerHTML = ''; readouts = [];
    const top = el('div', 'mo-top');
    const master = el('button', M.on ? 'on' : '', M.on ? 'Movers on' : 'Movers off'); master.onclick = () => { M.on = !M.on; VJ.changed(); draw(); };
    const pick = el('button', 'accent', 'Pick a slider to move'); pick.onclick = () => startPicking((k) => { addMover(k); afterPick(); });
    top.append(master, pick); wrap.appendChild(top);
    statusEl = el('div', 'mo-status'); wrap.appendChild(statusEl);
    wrap.appendChild(el('div', 'mo-h', 'Movers'));
    if (!M.movers.length) wrap.appendChild(el('div', 'hint', 'No movers yet. Press "Pick a slider to move", then click any slider in the app.'));
    M.movers.forEach(m => wrap.appendChild(moverRow(m)));
    wrap.appendChild(el('div', 'mo-h', 'Macros'));
    wrap.appendChild(el('div', 'hint', 'A macro is one knob that moves several sliders. MIDI Map can learn each macro to a hardware knob, and a mover can drive a macro.'));
    M.macros.forEach(mac => wrap.appendChild(macroCard(mac)));
    const addM = el('button', null, '+ Macro');
    addM.onclick = () => { const ms = ensure().macros, id = ms.reduce((a, x) => Math.max(a, x.id), 0) + 1; ms.push({ id, name: 'Macro ' + id, v: 0, targets: [] }); VJ.changed(); draw(); };
    wrap.appendChild(addM);
    refreshReadout(true);
  }
  // at most about 10 times a second, and only while the MOTION tab is really showing
  function refreshReadout(force) {
    if (!wrap || !wrap.isConnected) return;
    const now = performance.now();
    if (!force && now - lastRead < 100) return;
    lastRead = now;
    const M = ensure();
    if (statusEl) {
      let t = 'Moving with the beat.', w = false;
      if (!M.on) t = 'Movers are off.';
      else if (paused) t = 'Paused.';
      else if (!M.movers.some(m => m.on)) t = 'Nothing moving. Pick a slider to start.';
      else if (anyWaiting) { t = 'Waiting for a beat'; w = true; }
      else if (!anyMoving) t = 'Nothing to move right now.';
      if (statusEl.textContent !== t) statusEl.textContent = t;
      statusEl.classList.toggle('wait', w);
    }
    readouts.forEach(o => {
      const q = entry(o.m.key);
      o.row.classList.toggle('na', !q); o.note.hidden = !!q;
      o.fill.style.width = q ? Math.round(normOf(q) * 100) + '%' : '0%';
    });
  }
  VJ.registerTab('motion', 'MOTION', (body) => {
    css();
    wrap = el('div', 'mo-wrap'); body.appendChild(wrap); draw();
  });

  /* ---------- public API ---------- */
  const stateOf = (m) => { const r = rt.get(m); return r ? r.state : 'idle'; };
  VJ.motion = {
    movers() { return ensure().movers.map(m => ({ key: m.key, label: m.label, on: m.on, shape: m.shape, len: m.len, from: m.from, to: m.to, free: m.free, available: !!entry(m.key), state: stateOf(m) })); },
    macros() { return ensure().macros.map(m => ({ id: m.id, key: mkey(m.id), name: m.name, value: m.v, targets: m.targets.map(t => ({ key: t.key, from: t.from, to: t.to, available: !!entry(t.key) })) })); },
    setMacro(i, v01) {
      const mac = ensure().macros[i]; if (!mac) return false;
      mac.v = clamp(+v01 || 0, 0, 1);
      if (!VJ.setParam(mkey(mac.id), mac.v, false)) { dirty.add(mac.id); VJ.changed(); }
      return true;
    },
    pause(b) { paused = !!b; },
    // for the self-test only
    _t: T, _tick: (now) => tick(now), _beat() { lastBeatAt = performance.now(); }, _silence() { lastBeatAt = -1e9; }, _value: valueAt, _addMover: addMover
  };
  ensure(); hiddenMacros();
})();
