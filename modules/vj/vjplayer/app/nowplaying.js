'use strict';
// Now Playing: names the song coming from the decks (decks -> mixer -> audio interface -> laptop).
// Offline: the library comes from HYPERSPACE's analysis cache / a Rekordbox XML export / a music folder,
// every file is fingerprinted once in the background, and the live audio is matched against that index.
(() => {
  const api = window.vjapi || {};
  const S = () => VJ.S;
  const NP = { title: '', artist: '', bpm: 0, key: '', confidence: 0, status: 'Waiting for audio', history: [], source: '', rate: 1, set: null };
  VJ.nowPlaying = NP;

  /* ---------------- IndexedDB (library + fingerprints) ---------------- */
  let db = null;
  const dbOpen = () => db ? Promise.resolve(db) : new Promise((ok, bad) => {
    const r = indexedDB.open('vj-np', 1);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('tracks')) d.createObjectStore('tracks', { keyPath: 'k' }); if (!d.objectStoreNames.contains('fp')) d.createObjectStore('fp', { keyPath: 'k' }); };
    r.onsuccess = () => { db = r.result; ok(db); }; r.onerror = () => bad(r.error);
  });
  const idbAll = async (store) => { const d = await dbOpen(); return new Promise((ok, bad) => { const q = d.transaction(store).objectStore(store).getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error); }); };
  const idbPut = async (store, rec) => { const d = await dbOpen(); return new Promise((ok, bad) => { const t = d.transaction(store, 'readwrite'); t.objectStore(store).put(rec); t.oncomplete = () => ok(); t.onerror = () => bad(t.error); }); };
  const idbPutMany = async (store, recs) => { const d = await dbOpen(); return new Promise((ok, bad) => { const t = d.transaction(store, 'readwrite'); const o = t.objectStore(store); recs.forEach(r => o.put(r)); t.oncomplete = () => ok(); t.onerror = () => bad(t.error); }); };
  const idbCount = async (store) => { const d = await dbOpen(); return new Promise((ok) => { const q = d.transaction(store).objectStore(store).count(); q.onsuccess = () => ok(q.result); q.onerror = () => ok(0); }); };

  /* ---------------- library ---------------- */
  const tracks = new Map();        // key -> record {k,file,title,artist,bpm,key,len,size,mtime,fpAt,nh}
  const normKey = (p) => String(p).replace(/\//g, '\\').toLowerCase();
  function pretty(s) { return s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim().replace(/(^|\s)([a-z])/g, (m, a, b) => a + b.toUpperCase()); }
  function guess(file) {
    let n = String(file).split(/[\\/]/).pop().replace(/\.[A-Za-z0-9]{2,5}$/, ''); n = n.replace(/(mp3|wav|flac)$/i, '');
    n = n.replace(/_-_/g, ' - '); const parts = n.split(' - ');
    if (parts.length >= 2) return { artist: pretty(parts[0]), title: pretty(parts.slice(1).join(' - ')) };
    return { artist: '', title: pretty(n) };
  }
  async function upsert(list) { // [{file,title?,artist?,bpm?,key?,len?}]
    const out = [];
    for (const t of list) {
      const k = normKey(t.file); const old = tracks.get(k) || { k, file: t.file };
      const g = guess(t.file);
      const rec = { ...old, file: old.file || t.file,
        title: t.title || old.title || g.title, artist: t.artist || old.artist || g.artist,
        bpm: t.bpm || old.bpm || 0, key: t.key || old.key || '', len: t.len || old.len || 0 };
      tracks.set(k, rec); out.push(rec);
    }
    await idbPutMany('tracks', out); return out.length;
  }
  async function loadLibrary() { (await idbAll('tracks')).forEach(r => tracks.set(r.k, r)); }

  async function importHyperspace() {
    if (!api.npHsLibrary) return 'Needs the desktop app.';
    const r = await api.npHsLibrary(); if (!r.ok) return r.error;
    const n = await upsert(r.tracks); return n + ' tracks read from HYPERSPACE (BPM, key, length).';
  }
  async function importXml(file) {
    const txt = await file.text(); const doc = new DOMParser().parseFromString(txt, 'text/xml');
    if (doc.querySelector('parsererror')) return 'That file is not a readable Rekordbox XML.';
    const list = [];
    doc.querySelectorAll('COLLECTION > TRACK').forEach(t => {
      let loc = t.getAttribute('Location') || ''; if (!loc) return;
      loc = loc.replace(/^file:\/\/localhost\//i, '').replace(/^file:\/\/\//i, ''); try { loc = decodeURIComponent(loc); } catch (e) {}
      list.push({ file: loc.replace(/\//g, '\\'), title: t.getAttribute('Name') || '', artist: t.getAttribute('Artist') || '', bpm: +t.getAttribute('AverageBpm') || 0, key: t.getAttribute('Tonality') || '', len: +t.getAttribute('TotalTime') || 0 });
    });
    if (!list.length) return 'No tracks found in that XML (File > Export Collection in xml format, in Rekordbox).';
    return (await upsert(list)) + ' tracks read from the Rekordbox XML (titles, artists, BPM, key).';
  }
  async function scanFolder() {
    if (!api.npScan) return 'Needs the desktop app.';
    const r = await api.npScan(); if (r.canceled) return ''; if (!r.ok) return r.error;
    return (await upsert(r.files.map(f => ({ file: f })))) + ' music files found in ' + r.dir + '.';
  }

  /* ---------------- fingerprint index ---------------- */
  const mkWorker = () => { const w = new Worker('fpworker.js'); let n = 0; const pend = new Map(); w.onmessage = (e) => { const p = pend.get(e.data.id); if (p) { pend.delete(e.data.id); p(e.data); } }; w.call = (msg, tr) => new Promise(ok => { const id = ++n; pend.set(id, ok); w.postMessage({ ...msg, id }, tr || []); }); return w; };
  let fpW = null, matchW = null;
  const job = { running: false, cancel: false, done: 0, total: 0, current: '', fails: 0, t0: 0, msg: '' };
  const indexInfo = { tracks: 0, entries: 0 };

  async function rebuildMatcher() {
    if (!matchW) matchW = mkWorker();
    const r = await matchW.call({ cmd: 'build' }); if (r.ok) { indexInfo.tracks = r.tracks; indexInfo.entries = r.entries; }
    return r;
  }
  async function indexAll() {
    if (job.running) return; if (!api.npDecode) { job.msg = 'Needs the desktop app.'; return; }
    job.running = true; job.cancel = false; job.done = 0; job.fails = 0; job.t0 = performance.now(); job.msg = 'Checking files…'; refresh();
    if (!fpW) fpW = mkWorker();
    const all = [...tracks.values()].filter(t => t.file);
    const stats = []; for (let i = 0; i < all.length; i += 200) { stats.push(...await api.npStat(all.slice(i, i + 200).map(t => t.file))); await new Promise(r => setTimeout(r, 0)); }
    const todo = all.filter((t, i) => stats[i] && (!t.fpAt || t.size !== stats[i].size || t.mtime !== stats[i].mtime)).map((t, i) => t);
    const st = new Map(all.map((t, i) => [t.k, stats[i]]));
    job.total = todo.length; let sinceBuild = 0;
    let next = todo.length ? api.npDecode(todo[0].file, 720) : null;
    for (let ti = 0; ti < todo.length; ti++) {
      const t = todo[ti];
      if (job.cancel) break;
      job.current = t.title || t.file; job.msg = 'Indexing'; refresh();
      const d = await next; next = ti + 1 < todo.length ? api.npDecode(todo[ti + 1].file, 720) : null; // decode the next file while this one is fingerprinted
      if (!d.ok) { job.fails++; job.done++; continue; }
      const pcm = new Float32Array(d.pcm.buffer.slice(d.pcm.byteOffset, d.pcm.byteOffset + d.pcm.byteLength));
      const r = await fpW.call({ cmd: 'fp', samples: pcm }, [pcm.buffer]);
      if (r.ok) {
        await idbPut('fp', { k: t.k, buf: r.pairs });
        const s = st.get(t.k); t.size = s.size; t.mtime = s.mtime; t.fpAt = Date.now(); t.nh = r.pairs.byteLength / 8; if (!t.len) t.len = Math.round(r.seconds);
        await idbPut('tracks', t);
      } else job.fails++;
      job.done++; sinceBuild++;
      if (sinceBuild >= 150) { sinceBuild = 0; await rebuildMatcher(); }
    }
    job.running = false; job.msg = job.cancel ? 'Paused (resumes where it stopped)' : 'Done'; refresh();
    await rebuildMatcher(); refresh();
  }

  /* ---------------- live audio tap -> 8 kHz ring buffer ---------------- */
  const RING = 8000 * 16; const ring = new Float32Array(RING); let ringPos = 0, ringFilled = 0;
  let tapNode = null, proc = null, mute = null, accum = 0, cnt = 0, ph = 0;
  function attachTap() {
    const A = VJ.audio; if (!A.ctx || !A.node || A.node === tapNode) return;
    try { if (proc) { proc.disconnect(); if (tapNode) tapNode.disconnect(proc); } } catch (e) {}
    const ctx = A.ctx; const ratio = ctx.sampleRate / 8000;
    proc = ctx.createScriptProcessor(4096, 2, 1); mute = mute || ctx.createGain(); mute.gain.value = 0;
    proc.onaudioprocess = (e) => {
      const a = e.inputBuffer.getChannelData(0), b = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : a;
      for (let i = 0; i < a.length; i++) { accum += (a[i] + b[i]) * 0.5; cnt++; ph += 1; if (ph >= ratio) { ring[ringPos] = accum / cnt; ringPos = (ringPos + 1) % RING; if (ringFilled < RING) ringFilled++; accum = 0; cnt = 0; ph -= ratio; } }
    };
    A.node.connect(proc); proc.connect(mute); mute.connect(ctx.destination); tapNode = A.node; // muted: nothing is played back
  }
  const lastSeconds = (s) => { const n = Math.min(ringFilled, Math.round(s * 8000)); const out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = ring[(ringPos - n + i + RING) % RING]; return out; };

  /* ---------------- matching ---------------- */
  let pending = null, miss = 0, busy = false, lastTryAt = 0;
  async function matchTick(force) {
    if (busy || !VJ.feature('audio')) return; const A = VJ.audio;
    if (!A.running) { if (!NP.title) NP.status = 'Waiting for audio (Audio tab > Start listening)'; return; }
    attachTap();
    if (!matchW || !indexInfo.entries) { NP.status = 'No fingerprints yet: index your library below'; candidatesUpdate(); return; }
    if (ringFilled < 8000 * 8) { NP.status = 'Listening… (' + Math.round(ringFilled / 8000) + ' s)'; return; }
    if (A.level < 0.02 && !force) { NP.status = 'Quiet: no track playing'; return; }
    busy = true; lastTryAt = performance.now();
    try {
      const res = await matchW.call({ cmd: 'match', samples: lastSeconds(miss >= 2 ? 16 : 12), minVotes: 10 });
      handleResult(res);
    } finally { busy = false; }
    refresh();
  }
  function handleResult(res) {
    const rec = res && res.ok ? tracks.get(res.key) : null;
    if (rec) {
      miss = 0; const strong = res.votes >= 24;
      if (NP.k === rec.k) { NP.confidence = res.conf; NP.rate = res.rate; NP.status = 'Matched'; return; }
      if (strong || (pending && pending.k === rec.k)) { pending = null; setTrack(rec, { conf: res.conf, how: 'heard', rate: res.rate, mode: res.mode }); }
      else { pending = rec; NP.status = 'Possible: ' + (rec.artist ? rec.artist + ' - ' : '') + rec.title + ' (checking…)'; }
    } else {
      pending = null; miss++;
      NP.status = res && res.reason === 'no index' ? 'No fingerprints yet' : (NP.k && miss < 4 ? 'Matched' : 'No match yet');
      if (miss >= 4 && NP.how === 'heard') { /* keep showing the last track until something else is found */ }
      candidatesUpdate();
    }
  }
  function setTrack(rec, o) {
    o = o || {};
    NP.k = rec.k; NP.title = rec.title || ''; NP.artist = rec.artist || ''; NP.bpm = rec.bpm || 0; NP.key = rec.key || ''; NP.confidence = o.conf || 0; NP.how = o.how || 'manual'; NP.rate = o.rate || 1; NP.file = rec.file;
    NP.status = o.how === 'heard' ? 'Matched' : 'Set by you';
    NP.source = o.how === 'heard' ? 'fingerprint' : 'manual';
    const h = S().npHistory = S().npHistory || []; if (!h.length || h[0].k !== rec.k) { h.unshift({ k: rec.k, title: NP.title, artist: NP.artist, bpm: NP.bpm, key: NP.key, at: Date.now() }); if (h.length > 30) h.length = 30; VJ.changed(); }
    NP.history = h; header(); refresh(); VJ.emit('track', info());
    if (api.npTags && rec.file && o.how === 'heard' && !rec.tagsDone) api.npTags(rec.file).then(r => { rec.tagsDone = true; if (r.ok && (r.title || r.artist)) { rec.title = r.title || rec.title; rec.artist = r.artist || rec.artist; idbPut('tracks', rec); if (NP.k === rec.k) { NP.title = rec.title; NP.artist = rec.artist; header(); refresh(); VJ.emit('track', info()); } } });
  }
  const info = () => ({ title: NP.title, artist: NP.artist, bpm: NP.bpm, key: NP.key, confidence: NP.confidence, source: NP.source, rate: NP.rate });
  NP.set = (t) => {
    if (!t) return; const title = t.title || '', artist = t.artist || '';
    setTrack({ k: t.k || ('manual:' + artist + '|' + title), title, artist, bpm: t.bpm || 0, key: t.key || '', file: t.file || '' }, { how: 'manual' });
  };

  /* BPM fallback: library tracks whose tempo is near the tempo we hear (half / double allowed) */
  let cands = [];
  function candidatesUpdate() {
    const bpm = S().bpm; if (!bpm) { cands = []; return; }
    const out = [];
    tracks.forEach(t => { if (!t.bpm) return; let best = 99; for (const m of [1, 2, 0.5]) best = Math.min(best, Math.abs(t.bpm * m - bpm)); if (best <= 2.5) out.push({ t, d: best }); });
    out.sort((a, b) => a.d - b.d); cands = out.slice(0, 8).map(x => x.t);
  }

  /* ---------------- header ---------------- */
  let headEl = null;
  function header() {
    if (!headEl) { headEl = VJ.el('div', 'np-head'); headEl.title = 'Click to open the Now Playing tab'; headEl.onclick = () => { const b = document.querySelector('#tabs button[data-tab="np"]'); if (b) b.click(); }; const sp = document.querySelector('#top .spacer'); if (sp) sp.before(headEl); }
    if (NP.title) {
      headEl.classList.remove('idle'); headEl.textContent = '';
      const lead = VJ.el('span', 'np-lead', 'NOW PLAYING'); const nm = VJ.el('span', 'np-name', (NP.artist ? NP.artist + ' – ' : '') + NP.title);
      const meta = VJ.el('span', 'np-meta', [NP.bpm ? Math.round(NP.bpm) + ' BPM' : '', NP.key].filter(Boolean).join(' · '));
      headEl.append(lead, nm, meta);
    } else { headEl.classList.add('idle'); headEl.textContent = 'Now playing: unknown track'; }
  }

  /* ---------------- tab ---------------- */
  let ui = null;
  function refresh() { if (ui && document.body.contains(ui.root)) renderInto(ui.body); }
  function render(body) { ui = { root: body, body }; renderInto(body); }
  function renderInto(body) {
    const keep = body.scrollTop; body.innerHTML = '';
    const w = VJ.el('div', 'np-wrap');
    const now = VJ.el('div', 'np-now');
    now.append(VJ.el('div', 'np-big', NP.title ? ((NP.artist ? NP.artist + ' – ' : '') + NP.title) : 'Unknown track'), VJ.el('div', 'np-sub', NP.status + (NP.title && NP.source === 'fingerprint' ? ' · ' + Math.round(NP.confidence * 100) + '% sure' + (Math.abs(NP.rate - 1) > 0.005 ? ' · deck tempo ' + (NP.rate > 1 ? '+' : '') + ((NP.rate - 1) * 100).toFixed(0) + '%' : '') : '')));
    w.appendChild(now);

    const lib = VJ.el('div', 'np-sec'); lib.appendChild(VJ.el('div', 'ptitle', '1 · Your library (' + tracks.size + ' tracks)'));
    const row = VJ.el('div', 'row'); row.style.flexWrap = 'wrap';
    const msg = VJ.el('div', 'hint', ui.msg || '');
    const bHs = VJ.el('button', 'accent', 'Use HYPERSPACE library'); bHs.title = 'Reads the analysis HYPERSPACE already made (BPM, key, length). Read only.'; bHs.onclick = async () => { ui.msg = await importHyperspace(); refresh(); };
    const bXml = VJ.el('button', null, 'Rekordbox XML…'); bXml.title = 'In Rekordbox: File > Export Collection in xml format'; bXml.onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.xml'; i.onchange = async () => { if (i.files[0]) { ui.msg = 'Reading…'; refresh(); ui.msg = await importXml(i.files[0]); refresh(); } }; i.click(); };
    const bScan = VJ.el('button', null, 'Scan folder for music…'); bScan.onclick = async () => { ui.msg = 'Scanning…'; refresh(); ui.msg = await scanFolder(); refresh(); };
    row.append(bHs, bXml, bScan); lib.append(row, msg); w.appendChild(lib);

    const ix = VJ.el('div', 'np-sec'); ix.appendChild(VJ.el('div', 'ptitle', '2 · Fingerprints (so a song can be named from the sound)'));
    const withFp = [...tracks.values()].filter(t => t.fpAt).length;
    ix.appendChild(VJ.el('div', 'hint', withFp + ' of ' + tracks.size + ' tracks fingerprinted · index holds ' + indexInfo.entries.toLocaleString() + ' fingerprints'));
    if (job.running || job.msg) {
      const bar = VJ.el('div', 'np-bar'); const fill = VJ.el('div', 'np-fill'); fill.style.width = job.total ? Math.round(job.done / job.total * 100) + '%' : '0%'; bar.appendChild(fill); ix.appendChild(bar);
      const el = (performance.now() - job.t0) / 1000; const rate = job.done ? el / job.done : 0; const left = rate ? Math.round(rate * (job.total - job.done) / 60) : 0;
      ix.appendChild(VJ.el('div', 'hint', job.msg + (job.running ? ': ' + job.done + ' / ' + job.total + ' · ' + (job.current || '').slice(0, 60) + (left ? ' · about ' + left + ' min left' : '') : '') + (job.fails ? ' · ' + job.fails + ' unreadable' : '')));
    }
    const r2 = VJ.el('div', 'row'); const bGo = VJ.el('button', job.running ? '' : 'accent', job.running ? 'Pause' : (withFp ? 'Index new and changed files' : 'Start indexing')); bGo.onclick = () => { if (job.running) job.cancel = true; else indexAll(); refresh(); };
    r2.appendChild(bGo); ix.appendChild(r2); ix.appendChild(VJ.el('div', 'hint', 'Runs quietly in the background, one file at a time, and picks up where it left off. Nothing is uploaded anywhere.')); w.appendChild(ix);

    const lv = VJ.el('div', 'np-sec'); lv.appendChild(VJ.el('div', 'ptitle', '3 · Listening'));
    lv.appendChild(VJ.el('div', 'hint', 'Uses the input chosen in the Audio tab (your decks through the audio interface). It checks about every 5 seconds and follows track changes.'));
    const r3 = VJ.el('div', 'row'); const bNow = VJ.el('button', null, 'Check now'); bNow.onclick = () => matchTick(true); r3.appendChild(bNow); lv.appendChild(r3); w.appendChild(lv);

    const cs = VJ.el('div', 'np-sec'); cs.appendChild(VJ.el('div', 'ptitle', 'Not sure? Tracks at about ' + S().bpm.toFixed(0) + ' BPM'));
    if (!cands.length) cs.appendChild(VJ.el('div', 'hint', tracks.size ? 'Nothing in your library is near this tempo yet.' : 'Import your library first.'));
    cands.forEach(t => { const b = VJ.el('button', 'np-cand', (t.artist ? t.artist + ' – ' : '') + t.title + '  ·  ' + Math.round(t.bpm) + (t.key ? '  ' + t.key : '')); b.onclick = () => setTrack(t, { how: 'manual' }); cs.appendChild(b); });
    const mrow = VJ.el('div', 'row'); mrow.style.marginTop = '8px'; const ti = VJ.el('input'); ti.type = 'text'; ti.placeholder = 'Type "Artist - Title" to set it yourself'; ti.style.flex = '3';
    const bSet = VJ.el('button', null, 'Set'); const doSet = () => { const v = ti.value.trim(); if (!v) return; const p = v.split(' - '); NP.set(p.length > 1 ? { artist: p[0].trim(), title: p.slice(1).join(' - ').trim() } : { title: v }); }; bSet.onclick = doSet; ti.onkeydown = (e) => { if (e.key === 'Enter') doSet(); };
    mrow.append(ti, bSet); cs.appendChild(mrow); w.appendChild(cs);

    const hs = VJ.el('div', 'np-sec'); hs.appendChild(VJ.el('div', 'ptitle', 'Recently played'));
    (S().npHistory || []).slice(0, 10).forEach(h => hs.appendChild(VJ.el('div', 'np-hist', new Date(h.at).toLocaleTimeString() + '  ' + (h.artist ? h.artist + ' – ' : '') + h.title)));
    if (!(S().npHistory || []).length) hs.appendChild(VJ.el('div', 'hint', 'Nothing yet.'));
    w.appendChild(hs);

    const sel = S().sel.type === 'clip' ? S().layers[S().sel.l] && S().layers[S().sel.l].clips[S().sel.c] : null;
    if (sel && sel.kind === 'nowplaying') {
      const st = VJ.el('div', 'np-sec'); st.appendChild(VJ.el('div', 'ptitle', 'Overlay text style (selected clip)'));
      VJ.selectRow(st, 'Position', [['Bottom left', 'bl'], ['Bottom centre', 'bc'], ['Centre', 'c'], ['Top left', 'tl']], () => sel.pos || 'bl', v => sel.pos = v);
      VJ.slider(st, 'Size', 0.5, 2, 0.05, () => sel.size || 1, v => sel.size = v, v => v.toFixed(2) + '×');
      VJ.toggleRow(st, 'Pop on the beat', 'The text swells a little on every kick', () => sel.pop !== false, v => { sel.pop = v; });
      w.appendChild(st);
    }
    body.appendChild(w); body.scrollTop = keep;
  }

  /* ---------------- overlay text source ---------------- */
  try { if (!document.fonts.check('700 20px Orbitron')) { const f = new FontFace('Orbitron', 'url(fonts/orbitron-latin-700-normal.woff2)', { weight: '700' }); f.load().then(x => document.fonts.add(x)).catch(() => {}); } } catch (e) {}
  VJ.registerSource('nowplaying', {
    label: 'Now playing',
    create(clip) { const c = document.createElement('canvas'); c.width = 1280; c.height = 720; return c; },
    tick(clip, cv) {
      const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height);
      if (!NP.title) return;
      const W = cv.width, H = cv.height, k = clip.size || 1, pop = clip.pop !== false ? 1 + 0.07 * VJ.beat.pulse : 1; const pos = clip.pos || 'bl';
      const ax = pos === 'bc' || pos === 'c' ? W / 2 : 60, al = pos === 'bc' || pos === 'c' ? 'center' : 'left';
      const ay = pos === 'tl' ? 110 : pos === 'c' ? H / 2 : H - 90;
      g.save(); g.translate(ax, ay); g.scale(pop, pop); g.textAlign = al; g.textBaseline = 'alphabetic';
      const font = '"Orbitron","Segoe UI",sans-serif';
      if (NP.artist) { g.font = '700 ' + Math.round(34 * k) + 'px ' + font; g.fillStyle = '#19d3e6'; g.shadowColor = '#19d3e6'; g.shadowBlur = 18; g.fillText(NP.artist.toUpperCase(), 0, -Math.round(58 * k)); }
      g.font = '700 ' + Math.round(62 * k) + 'px ' + font; g.fillStyle = '#ffffff'; g.shadowColor = '#ff3d9a'; g.shadowBlur = 22; g.lineWidth = 2; g.strokeStyle = 'rgba(255,61,154,.55)';
      let t = NP.title.toUpperCase(); const maxW = W - 140; while (g.measureText(t).width > maxW && t.length > 8) t = t.slice(0, -2); if (t.length < NP.title.length) t += '…';
      g.strokeText(t, 0, 0); g.fillText(t, 0, 0);
      const meta = [NP.bpm ? Math.round(NP.bpm) + ' BPM' : '', NP.key].filter(Boolean).join('   '); if (meta) { g.shadowBlur = 0; g.font = '700 ' + Math.round(24 * k) + 'px ' + font; g.fillStyle = 'rgba(255,255,255,.7)'; g.fillText(meta, 0, Math.round(40 * k)); }
      g.restore();
    }
  });
  VJ.registerSourceType({ label: 'Now playing text', create: () => ({ kind: 'nowplaying', name: 'Now playing', pos: 'bl', size: 1, pop: true, loop: true, speed: 1, fit: 'contain' }) });

  /* ---------------- start ---------------- */
  VJ.registerTab('np', 'Now Playing', render);
  (async () => {
    try { await loadLibrary(); NP.history = S().npHistory || []; const n = await idbCount('fp'); if (n) await rebuildMatcher(); candidatesUpdate(); header(); refresh(); } catch (e) { console.warn('Now Playing: library not ready', e); }
  })();
  VJ.on('load', () => { NP.history = S().npHistory || []; header(); });
  setInterval(() => { try { matchTick(false); } catch (e) {} }, 5000);
  setInterval(() => { attachTap(); candidatesUpdate(); }, 3000);
  header();
  NP._test = { importHyperspace, upsert, tracks, indexAll, rebuildMatcher, matchSamples: async (x, min) => { if (!matchW) await rebuildMatcher(); return matchW.call({ cmd: 'match', samples: x, minVotes: min || 10 }); }, job, indexInfo, matchTick, tapStatus: () => ({ tap: !!proc, filled: ringFilled }) };
})();
