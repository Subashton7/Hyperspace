'use strict';
// Visual sources: window/screen capture (real MilkDrop 3 Pro, HYPERSPACE, any app) and built-in MilkDrop (butterchurn).
(() => {
  const VJ = window.VJ, el = VJ.el;
  const S = () => VJ.S;

  /* ---------------- helpers ---------------- */
  const scripts = {};
  function loadScript(src) {
    if (!scripts[src]) scripts[src] = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s);
    });
    return scripts[src];
  }

  /* ================================================================
     A) WINDOW / SCREEN CAPTURE  (kind 'capture')
     ================================================================ */
  const caps = new Map(); // clip.id -> { canvas, g, video, stream, starting }

  function paintMsg(st, msg, sub) {
    const c = st.canvas, g = st.g; c.width = 640; c.height = 360;
    g.fillStyle = '#10161c'; g.fillRect(0, 0, 640, 360); g.textAlign = 'center';
    g.fillStyle = '#19d3e6'; g.font = 'bold 26px Segoe UI'; g.fillText(msg, 320, 170);
    if (sub) { g.fillStyle = '#8a919e'; g.font = '16px Segoe UI'; g.fillText(sub, 320, 204); }
  }
  async function resolveSource(clip) {
    const list = await window.vjapi.listSources();
    let s = list.find(x => x.id === clip.captureId);
    if (!s && clip.captureName) s = list.find(x => x.name === clip.captureName) || list.find(x => x.name.toLowerCase().includes(clip.captureName.toLowerCase().slice(0, 18)));
    return s || null;
  }
  async function startCapture(clip) {
    const st = caps.get(clip.id); if (!st || st.starting || st.stream) return;
    st.starting = true;
    try {
      if (!window.vjapi) throw new Error('Needs the desktop app');
      const s = await resolveSource(clip);
      if (!s) throw new Error('Window not found: ' + (clip.captureName || '?'));
      clip.captureId = s.id;
      await window.vjapi.pickSource(s.id);
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 60 }, audio: false });
      st.stream = stream;
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.srcObject = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => { stopCapture(clip); paintMsg(st, 'Window closed', clip.captureName || ''); });
      await v.play().catch(() => {});
      st.video = v;
    } catch (e) { paintMsg(st, 'Capture failed', String(e.message || e).slice(0, 60)); }
    st.starting = false;
  }
  function stopCapture(clip) {
    const st = caps.get(clip.id); if (!st) return;
    if (st.stream) st.stream.getTracks().forEach(t => t.stop());
    st.stream = null; st.video = null;
  }
  VJ.registerSource('capture', {
    label: 'Window',
    create(clip) {
      const canvas = document.createElement('canvas'); const st = { canvas, g: canvas.getContext('2d'), video: null, stream: null, starting: false };
      caps.set(clip.id, st); paintMsg(st, 'Click to start', clip.captureName || clip.name || '');
      return canvas;
    },
    start(clip) { startCapture(clip); },
    stop(clip) { stopCapture(clip); const st = caps.get(clip.id); if (st) paintMsg(st, 'Stopped', clip.captureName || ''); },
    tick(clip) {
      const st = caps.get(clip.id); if (!st || !st.video || st.video.readyState < 2) return;
      const v = st.video;
      if (st.canvas.width !== v.videoWidth || st.canvas.height !== v.videoHeight) { st.canvas.width = v.videoWidth; st.canvas.height = v.videoHeight; }
      st.g.drawImage(v, 0, 0);
    }
  });

  // modal picker
  function pickWindow(title, filter) {
    return new Promise((resolve) => {
      if (!window.vjapi) { alert('Window capture needs the desktop app.'); return resolve(null); }
      const ov = el('div', 'src-modal'); const box = el('div', 'src-box'); ov.appendChild(box);
      const head = el('div', 'src-head'); head.appendChild(el('b', null, title));
      const refresh = el('button', null, 'Refresh'), cancel = el('button', null, 'Cancel');
      head.append(refresh, cancel); box.appendChild(head);
      box.appendChild(el('div', 'src-hint', 'Run MilkDrop 3 Pro (or HYPERSPACE) in its own window, then add it here. Any app window or a whole screen works.'));
      const gridEl = el('div', 'src-grid'); box.appendChild(gridEl);
      const done = (v) => { ov.remove(); resolve(v); };
      cancel.onclick = () => done(null); ov.onclick = (e) => { if (e.target === ov) done(null); };
      async function fill() {
        gridEl.innerHTML = ''; gridEl.appendChild(el('div', 'src-hint', 'Looking for windows…'));
        let list = [];
        try { list = await window.vjapi.listSources(); } catch (e) { gridEl.textContent = 'Could not list windows: ' + e.message; return; }
        const rx = filter ? new RegExp(filter, 'i') : null;
        if (rx) list.sort((a, b) => rx.test(b.name) - rx.test(a.name));
        gridEl.innerHTML = '';
        if (!list.length) gridEl.appendChild(el('div', 'src-hint', 'No windows found.'));
        list.forEach(s => {
          const card = el('div', 'src-card' + (rx && rx.test(s.name) ? ' match' : ''));
          const im = el('img'); im.src = s.thumb; card.append(im, el('div', 'src-name', s.name));
          card.onclick = () => done(s); gridEl.appendChild(card);
        });
      }
      refresh.onclick = fill; document.body.appendChild(ov); fill();
    });
  }
  async function captureClip(title, filter) {
    const s = await pickWindow(title, filter); if (!s) return null;
    await window.vjapi.pickSource(s.id);
    return { kind: 'capture', name: s.name.slice(0, 40), captureId: s.id, captureName: s.name, loop: true, speed: 1, fit: 'contain' };
  }
  VJ.registerSourceType({ label: 'Window capture', create: () => captureClip('Pick a window or screen to bring in', '') });
  // HYPERSPACE's visualizer is wired to the whole HYPERSPACE app (HS globals, its own audio capture), so it is brought in as a window.
  VJ.registerSourceType({ label: 'HYPERSPACE', create: () => captureClip('Pick the HYPERSPACE window (open its VJ view first)', 'hyperspace') });
  // The standalone SUBASHTON LIVE app: press its OUTPUT button (a clean picture window named SUBASHTON LIVE OUTPUT) and bring that window in here.
  VJ.registerSourceType({ label: 'SUBASHTON LIVE app (running window)', create: () => captureClip('Pick SUBASHTON LIVE OUTPUT (press OUTPUT in the SUBASHTON LIVE app first), or its main window', 'subashton live') });
  window.VJ_pickWindow = pickWindow; // exposed for tests

  /* ================================================================
     B) MILKDROP built-in (butterchurn)  (kind 'milkdrop')
     ================================================================ */
  let basePresets = null, mdLoading = null;
  function ensureMD() {
    if (!mdLoading) mdLoading = loadScript('node_modules/butterchurn/lib/butterchurn.min.js')
      .then(() => loadScript('node_modules/butterchurn-presets/lib/butterchurnPresets.min.js'))
      .then(() => { basePresets = window.butterchurnPresets.getPresets(); });
    return mdLoading;
  }
  // Imported presets live in IndexedDB (a folder of 1000+ would blow the ~5 MB localStorage the app autosaves to);
  // S.userPresets only keeps names (value true). Old saves may still hold full preset objects: those keep working.
  const udb = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open('vjpresets', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('p');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction('p', mode); const out = fn(t.objectStore('p')); t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined); t.onerror = () => rej(t.error); }); };
    return { put: (k, v) => tx('readwrite', s => s.put(v, k)), get: (k) => tx('readonly', s => s.get(k)), del: (k) => tx('readwrite', s => s.delete(k)) };
  })();
  const udbCache = new Map(); // name -> preset object (loaded on demand)
  function nameExists(n) { return !!((basePresets && basePresets[n]) || (S().userPresets && S().userPresets[n])); }
  function presetNames() {
    const set = new Set(Object.keys(basePresets || {})); Object.keys(S().userPresets || {}).forEach(n => set.add(n));
    return [...set].sort((a, b) => a.localeCompare(b));
  }
  // resolves to a preset object (sync value for built-in / legacy, Promise for IndexedDB ones)
  function getPreset(name) {
    if (basePresets && basePresets[name]) return basePresets[name];
    const u = S().userPresets && S().userPresets[name];
    if (u && typeof u === 'object') return u;
    if (!u) return null;
    if (udbCache.has(name)) return udbCache.get(name);
    return udb.get(name).then(p => { if (p) { udbCache.set(name, p); if (udbCache.size > 40) udbCache.delete(udbCache.keys().next().value); } return p || null; });
  }
  const favs = () => (S().mdFavs = S().mdFavs || {});
  const mds = new Map(); // clip.id -> { canvas, viz, ctx, node, ready }
  let fallback = null;
  function mdCtx() {
    if (VJ.audio.ctx && VJ.audio.node) return { ctx: VJ.audio.ctx, node: VJ.audio.node };
    if (!fallback) { const ctx = new AudioContext(); fallback = { ctx, node: ctx.createGain() }; }
    return fallback;
  }
  function buildViz(clip, st) {
    const bc = window.butterchurn.default || window.butterchurn; const a = mdCtx();
    try { if (st.viz && st.node) st.viz.disconnectAudio(st.node); } catch (e) {}
    st.viz = bc.createVisualizer(a.ctx, st.canvas, { width: st.canvas.width, height: st.canvas.height, pixelRatio: 1 });
    st.viz.connectAudio(a.node); st.ctx = a.ctx; st.node = a.node;
    if (!nameExists(clip.preset)) clip.preset = presetNames()[0];
    Promise.resolve(getPreset(clip.preset)).then(p => { if (p && st.viz) st.viz.loadPreset(p, 0); }).catch(e => console.error('preset', e));
    st.ready = true;
  }
  VJ.registerSource('milkdrop', {
    label: 'MilkDrop',
    create(clip) {
      const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720;
      const st = { canvas, viz: null, ready: false }; mds.set(clip.id, st);
      ensureMD().then(() => { try { buildViz(clip, st); } catch (e) { console.error('milkdrop', e); } }).catch(e => console.error(e));
      return canvas;
    },
    tick(clip) {
      const st = mds.get(clip.id); if (!st || !st.ready) return;
      if (VJ.audio.ctx && VJ.audio.node && st.ctx !== VJ.audio.ctx) { try { buildViz(clip, st); } catch (e) { console.error(e); } return; }
      st.viz.render();
    }
  });
  function setPreset(clip, name, blend) {
    if (!nameExists(name)) return;
    clip.preset = name; const st = mds.get(clip.id);
    if (st && st.viz) Promise.resolve(getPreset(name)).then(p => { if (p && st.viz && clip.preset === name) st.viz.loadPreset(p, blend == null ? (S().mdBlend ?? 2.7) : blend); }).catch(e => console.error('preset', e));
    VJ.changed();
  }
  function targets() {
    const s = S(), out = [];
    if (s.sel && s.sel.type === 'clip') { const c = s.layers[s.sel.l] && s.layers[s.sel.l].clips[s.sel.c]; if (c && c.kind === 'milkdrop') return [c]; }
    s.layers.forEach(L => { const c = L.active >= 0 && L.clips[L.active]; if (c && c.kind === 'milkdrop') out.push(c); });
    return out;
  }
  function randomName() { const n = presetNames(); return n[Math.floor(Math.random() * n.length)]; }
  VJ.registerSourceType({ label: 'MilkDrop', create: async () => { await ensureMD(); return { kind: 'milkdrop', name: 'MilkDrop', preset: randomName(), switchBeats: 0, loop: true, speed: 1, fit: 'cover' }; } });
  VJ.onBeat((count) => {
    const n = S().mdEvery | 0; if (n > 0 && count % n === 0) targets().forEach(c => setPreset(c, randomName()));
  });

  // convert a .milk text to a butterchurn preset with milkdrop-preset-converter
  async function convertMilk(text) {
    await loadScript('node_modules/milkdrop-preset-converter/dist/milkdrop-preset-converter.min.js');
    const mpc = window.milkdropPresetConverter;
    return await mpc.convertPreset(text, async (shader) => { try { return await mpc.convertShader(shader); } catch (e) { return ''; } });
  }
  window.VJ_convertMilk = convertMilk; // exposed for tests

  // Worker pool for .milk conversion (milkworker.js); falls back to the main thread if Workers can't start.
  const POOL_N = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2));
  let pool = null;
  function getPool() {
    if (pool) return pool;
    try {
      pool = { ws: Array.from({ length: POOL_N }, () => new Worker('milkworker.js')), next: 0, pend: new Map(), id: 0, broken: false };
      pool.ws.forEach(w => {
        w.onmessage = (e) => { const p = pool.pend.get(e.data.id); if (!p) return; pool.pend.delete(e.data.id); e.data.error ? p.rej(new Error(e.data.error)) : p.res(e.data.preset); };
        w.onerror = () => { pool.broken = true; pool.pend.forEach(p => p.rej(new Error('worker failed'))); pool.pend.clear(); };
      });
    } catch (e) { pool = { ws: [], pend: new Map(), id: 0, broken: true, next: 0 }; }
    return pool;
  }
  function convertMilkBg(text) {
    const p = getPool(); if (p.broken) return convertMilk(text);
    return new Promise((res, rej) => { const id = ++p.id; p.pend.set(id, { res, rej }); p.ws[p.next++ % p.ws.length].postMessage({ id, text }); });
  }

  // Import a list of File objects (.milk converted, .json as-is). Yields to the UI between files so the app never freezes.
  async function importPresetFiles(files, onProgress) {
    const list = [...files].filter(f => /\.(milk|json)$/i.test(f.name));
    const s = S(); s.userPresets = s.userPresets || {};
    if (list.length && !basePresets) await ensureMD();
    let ok = 0, bad = 0, done = 0, next = 0;
    const one = async (f) => {
      try {
        let rel = (f.webkitRelativePath || f.name).split('/').slice(f.webkitRelativePath ? 1 : 0).join('/').replace(/\.[^.]+$/, '');
        if (basePresets && basePresets[rel]) rel += ' (imported)';
        const text = await f.text();
        const preset = /\.milk$/i.test(f.name) ? await convertMilkBg(text) : JSON.parse(text);
        if (!preset || typeof preset !== 'object') throw new Error('empty');
        await udb.put(rel, JSON.parse(JSON.stringify(preset))); udbCache.delete(rel); s.userPresets[rel] = true; ok++;
      } catch (e) { bad++; }
      done++; if (onProgress) onProgress(done, list.length, ok, bad);
    };
    // several conversions at a time (cores minus 2), done in Web Workers (the main thread only reads files and writes to IndexedDB)
    const lane = async () => { while (next < list.length) { const f = list[next++]; await one(f); await new Promise(r => setTimeout(r, 0)); } };
    await Promise.all(Array.from({ length: POOL_N }, lane));
    VJ.changed(); return { ok, bad, total: list.length };
  }
  VJ.mdImport = importPresetFiles;

  VJ.registerTab('md', 'MilkDrop', (body) => {
    const info = el('div', 'src-hint', 'Loading presets…');
    body.appendChild(info);
    ensureMD().then(draw).catch(e => { info.textContent = 'MilkDrop failed to load: ' + e.message; });
    function draw() {
      info.remove();
      const wrap = el('div', 'src-md');
      const left = el('div'), right = el('div');
      const search = el('input'); search.type = 'text'; search.placeholder = 'Search ' + presetNames().length + ' presets…';
      const sel = el('select'); sel.size = 8; sel.className = 'src-list';
      const cur = () => { const t = targets(); return t[0] ? t[0].preset : ''; };
      let favOnly = false;
      function fillList() {
        const q = search.value.toLowerCase(); sel.innerHTML = ''; const F = favs();
        const names = presetNames().filter(n => n.toLowerCase().includes(q) && (!favOnly || F[n]));
        names.sort((a, b) => (F[b] ? 1 : 0) - (F[a] ? 1 : 0) || a.localeCompare(b));
        names.slice(0, 500).forEach(n => { const o = el('option', null, (F[n] ? '★ ' : '') + n); o.value = n; if (n === cur()) o.selected = true; sel.appendChild(o); });
        search.placeholder = 'Search ' + presetNames().length + ' presets…';
      }
      search.oninput = fillList; fillList();
      sel.onchange = () => targets().forEach(c => setPreset(c, sel.value));
      const favRow = el('div', 'row'); favRow.style.margin = '6px 0';
      const star = el('button', null, '★ Favourite');
      star.onclick = () => { const n = sel.value || cur(); if (!n) return; const F = favs(); if (F[n]) delete F[n]; else F[n] = true; VJ.changed(); fillList(); };
      const only = el('button', null, 'Favourites only');
      only.onclick = () => { favOnly = !favOnly; only.classList.toggle('on', favOnly); fillList(); };
      favRow.append(star, only);
      left.append(search, sel, favRow);
      const row = el('div', 'row');
      const next = el('button', null, 'Next preset'), rnd = el('button', null, 'Random');
      next.onclick = () => { const n = presetNames(); targets().forEach(c => setPreset(c, n[(n.indexOf(c.preset) + 1) % n.length])); fillList(); };
      rnd.onclick = () => { targets().forEach(c => setPreset(c, randomName())); fillList(); };
      row.append(next, rnd); right.appendChild(row);
      const sl = el('div'); sl.style.marginTop = '8px'; right.appendChild(sl);
      VJ.slider(sl, 'Blend time', 0, 10, 0.1, () => S().mdBlend ?? 2.7, v => S().mdBlend = v, v => v.toFixed(1) + ' s');
      VJ.slider(sl, 'New preset every', 0, 64, 1, () => S().mdEvery | 0, v => S().mdEvery = v, v => v ? v + ' beats' : 'off');
      const imp = el('button', null, 'Import .milk / .json preset'); const inp = el('input'); inp.type = 'file'; inp.accept = '.milk,.json'; inp.multiple = true; inp.hidden = true;
      const impDir = el('button', 'accent', 'Import preset folder…'); const dir = el('input'); dir.type = 'file'; dir.webkitdirectory = true; dir.multiple = true; dir.hidden = true; dir.id = 'src-mddir';
      const msg = el('div', 'src-hint'); const bar = el('div', 'src-bar'); const fill = el('div'); bar.appendChild(fill); bar.hidden = true;
      imp.onclick = () => inp.click(); impDir.onclick = () => dir.click();
      const run = async (files) => {
        bar.hidden = false; fill.style.width = '0'; msg.textContent = 'Importing…';
        const r = await importPresetFiles(files, (i, n, ok, bad) => { fill.style.width = (i / n * 100) + '%'; msg.textContent = 'Importing ' + i + ' / ' + n + ' · ' + ok + ' imported, ' + bad + ' skipped'; });
        fillList(); msg.textContent = r.ok + ' imported, ' + r.bad + ' skipped' + (r.total === 0 ? ' (no .milk or .json files found in that folder)' : '') + (r.bad ? '. Skipped ones failed shader conversion (best effort).' : '.');
      };
      inp.onchange = () => run(inp.files); dir.onchange = () => run(dir.files);
      const impRow = el('div', 'row'); impRow.style.marginTop = '8px'; impRow.append(impDir, imp);
      right.append(impRow, inp, dir, bar, msg);
      right.appendChild(el('div', 'src-hint', 'Built-in MilkDrop is butterchurn (a web port of MilkDrop 2). For the real MilkDrop 3 Pro, run it in its own window and add it with "+ Window capture" in the Library tab.'));
      wrap.append(left, right); body.appendChild(wrap);
    }
  });
})();
