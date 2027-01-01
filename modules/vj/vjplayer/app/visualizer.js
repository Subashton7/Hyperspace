/* visualizer.js: VJ VISUALIZER tab (2026-12-03).
   Every video in the project is analysed once (vizmain.js / vizanalyze.js, in the background) and split into coloured themes
   (CHILL / GROOVE / BUILD / DROP / BREAK / STROBE, see vizlabel.js). This tab shows:
     LIVE NOW  - each playing video: current theme, intensity, countdown to the next theme and the next DROP, strip with playhead (click = jump there)
     ALL VIDEOS - every video's colour strip, how much of it is each theme, analysis status; right-click a section to relabel it
     TUNING    - the knobs from vizlabel.js DEFAULTS; changes re-label everything instantly and are saved
   Also: a thin colour band on every analysed grid tile, a "now" chip in the top bar, and VJ.emit('vizsection', ...) when a live video changes theme.
   Public API: VJ.viz = { result(src), at(src, t), refresh(), settings(), labels } */
(function () {
  'use strict';
  const VJ = window.VJ, LB = window.VJVizLabel; if (!VJ || !VJ.registerTab || !LB) return;
  const api = window.vjapi && window.vjapi.viz ? window.vjapi : null;
  const el = VJ.el, L = LB.LABELS;

  const data = new Map(), res = new Map(), st = new Map(), names = new Map();
  let settings = {}, edits = {}, queue = { busy: null, waiting: 0, paused: false }, busyPct = 0;
  let wrap = null, liveBox = null, listBox = null, qBox = null, tuneBox = null, showTune = false, filter = 'all', search = '';
  const lastSec = new Map();

  const css = document.createElement('style');
  css.textContent = `
.vz-wrap{display:flex;flex-direction:column;gap:6px;height:100%;min-height:0}
.vz-top{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.vz-title{font-weight:700;letter-spacing:2px;color:var(--accent)}
.vz-leg{display:flex;gap:4px;flex-wrap:wrap}
.vz-chip{display:inline-block;font-size:10px;font-weight:800;letter-spacing:1px;padding:1px 6px;border-radius:3px;color:#000;white-space:nowrap}
.vz-q{font-size:11px;color:var(--dim);flex:1;min-width:160px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vz-top input{width:150px;padding:3px 6px}.vz-top button{padding:3px 8px}.vz-top button.on{border-color:var(--accent);color:var(--accent)}
.vz-main{display:flex;gap:8px;flex:1;min-height:0}
.vz-live{width:44%;min-width:300px;display:flex;flex-direction:column;gap:6px;overflow:auto}
.vz-list{flex:1;overflow:auto;display:flex;flex-direction:column;gap:3px;padding-right:4px}
.vz-h{color:var(--dim);font-size:10px;letter-spacing:1px;text-transform:uppercase}
.vz-card{border:1px solid var(--line);border-radius:4px;background:var(--panel);padding:5px 7px;display:flex;flex-direction:column;gap:4px}
.vz-card .r1{display:flex;align-items:center;gap:8px}.vz-card .nm{flex:1;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vz-big{font-size:18px;font-weight:900;letter-spacing:2px;padding:1px 10px;border-radius:4px;color:#000;min-width:86px;text-align:center}
.vz-lvl{font-size:11px;color:var(--dim);width:58px}
.vz-nx{font-size:11px;display:flex;gap:10px;flex-wrap:wrap}.vz-nx b{font-variant-numeric:tabular-nums}
.vz-strip{position:relative;height:30px;border-radius:3px;overflow:hidden;background:#07090c;cursor:pointer}
.vz-strip canvas{position:absolute;inset:0;width:100%;height:100%}
.vz-ph{position:absolute;top:0;bottom:0;width:2px;background:#fff;box-shadow:0 0 6px #fff;pointer-events:none;display:none}
.vz-row{display:grid;grid-template-columns:minmax(120px,1.1fr) 62px 2.6fr 44px;gap:6px;align-items:center;padding:2px 4px;border-radius:3px}
.vz-row:hover{background:rgba(255,255,255,.04)}.vz-row.live{box-shadow:inset 2px 0 0 var(--live)}
.vz-row .nm{font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.vz-row .vz-strip{height:18px}.vz-row .d{font-size:10px;color:var(--dim);text-align:right}
.vz-row .stt{font-size:10px;color:var(--dim);font-style:italic}
.vz-none{color:var(--dim);font-size:12px;padding:6px 2px}
.vz-tune{border:1px solid var(--line);border-radius:4px;background:var(--panel);padding:6px 8px;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:3px 14px}
.vz-tune[hidden]{display:none}
.vz-tune label{display:flex;align-items:center;gap:6px;font-size:11px}.vz-tune label span{width:110px;color:var(--dim)}.vz-tune input{flex:1}.vz-tune output{width:34px;text-align:right;font-variant-numeric:tabular-nums}
.slot .vz-band{position:absolute;left:0;right:0;top:0;height:4px;z-index:4;pointer-events:none;opacity:.95}
body.vz-tall{grid-template-rows:auto minmax(0,1fr) var(--vz-h,520px) !important}
#vzNow{margin-left:8px;font-size:11px;font-weight:800;letter-spacing:1px;padding:2px 8px;border-radius:3px;color:#000;display:none;cursor:pointer;white-space:nowrap}
`;
  document.head.appendChild(css);

  /* ---------------- which videos the project has ---------------- */
  function videoClips() {
    const S = VJ.S, out = [];
    const add = (c) => { if (c && c.kind === 'video' && c.src) out.push(c); };
    (S.library || []).forEach(add);
    (S.layers || []).forEach(Lr => (Lr.decks || []).forEach(d => (d || []).forEach(add)));
    return out;
  }
  function srcList() { const m = new Map(); videoClips().forEach(c => { if (!m.has(c.src)) m.set(c.src, c.name || c.src); }); m.forEach((n, s) => names.set(s, n)); return [...m.keys()]; }

  function relabel(src) { const d = data.get(src); if (!d) return; try { res.set(src, LB.label(d, settings, edits[src])); } catch (e) { console.warn('viz label', src, e); } }
  function relabelAll() { for (const s of data.keys()) relabel(s); paintAll(); }

  /* ---------------- the rule: every video gets analysed, new ones as they arrive ---------------- */
  let syncT = 0, syncing = false;
  async function sync() {
    if (!api || syncing) return; syncing = true;
    try {
      const srcs = srcList();
      const need = srcs.filter(s => !data.has(s));
      if (need.length) { const got = await api.viz('get', need); Object.keys(got || {}).forEach(s => { data.set(s, got[s]); relabel(s); st.set(s, { st: 'done' }); }); }
      const still = srcs.filter(s => !data.has(s));
      if (still.length) { await api.viz('want', still); const r = await api.viz('status', still); Object.keys(r.items).forEach(s => r.items[s] && st.set(s, r.items[s])); queue = r.queue; }
      paintAll();
    } catch (e) { console.warn('viz sync', e); }
    syncing = false;
  }
  const soon = () => { clearTimeout(syncT); syncT = setTimeout(sync, 400); };

  if (api) {
    api.onViz((ev, d) => {
      if (ev === 'done') { if (d.ok && d.data) { data.set(d.src, d.data); relabel(d.src); } st.set(d.src, { st: d.status, err: d.err }); paintAll(); }
      else if (ev === 'progress') { busyPct = d.pct; st.set(d.src, { st: 'working', pct: d.pct }); paintQueue(); }
      else if (ev === 'queue') { queue = d; paintQueue(); }
    });
    Promise.all([api.viz('settings'), api.viz('edits')]).then(([s, e]) => { settings = s || {}; edits = e || {}; relabelAll(); sync(); });
  }
  ['state', 'load', 'deck'].forEach(ev => VJ.on(ev, soon));
  setInterval(sync, 60000); // also retries videos on a drive that was unplugged

  /* ---------------- drawing ---------------- */
  const fmt = (s) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : m + ':' + String(s % 60).padStart(2, '0'); };
  const chip = (k, extra) => { const c = el('span', 'vz-chip', L[k].name + (extra || '')); c.style.background = L[k].color; c.title = L[k].hint; return c; };
  function drawStrip(cv, r) {
    const w = cv.clientWidth || 300, h = cv.clientHeight || 20, dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
    if (!r) return;
    const D = r.dur || 1;
    r.sections.forEach(x => { g.fillStyle = L[x.label].color; g.globalAlpha = 0.28 + 0.6 * (x.lvl / 100); g.fillRect(x.s / D * w, 0, Math.max(1, (x.e - x.s) / D * w), h); });
    g.globalAlpha = 1; g.fillStyle = 'rgba(0,0,0,.55)';
    r.sections.forEach((x, i) => { if (i) g.fillRect(Math.round(x.s / D * w), 0, 1, h); });
    // energy line
    const E = r.energy, n = E.length; if (n > 1) { g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1; g.beginPath(); const stp = Math.max(1, Math.floor(n / w)); for (let i = 0; i < n; i += stp) { const X = i / (n - 1) * w, Y = h - 2 - E[i] / 100 * (h - 4); i ? g.lineTo(X, Y) : g.moveTo(X, Y); } g.stroke(); }
    // hand-edited sections get a small mark
    g.fillStyle = '#fff'; r.sections.forEach(x => { if (x.edited) g.fillRect(x.s / D * w + 1, 1, 4, 4); });
    if (h >= 26) { g.font = '700 9px sans-serif'; g.fillStyle = 'rgba(0,0,0,.8)'; r.sections.forEach(x => { const X = x.s / D * w, W = (x.e - x.s) / D * w; if (W > 40) g.fillText(L[x.label].name + (x.flash ? ' ⚡' : ''), X + 3, 10); }); }
  }
  function stripFor(src, onPick) {
    const s = el('div', 'vz-strip'), cv = el('canvas'), ph = el('div', 'vz-ph'); s.append(cv, ph);
    s._src = src; s._ph = ph; s._cv = cv;
    s.onclick = (e) => { const r = res.get(src); if (!r) return; const b = s.getBoundingClientRect(); onPick((e.clientX - b.left) / b.width * r.dur, r); };
    s.oncontextmenu = (e) => { e.preventDefault(); const r = res.get(src); if (!r) return; const b = s.getBoundingClientRect(); const t = (e.clientX - b.left) / b.width * r.dur; editMenu(src, t, e.clientX, e.clientY); };
    s.onmousemove = (e) => { const r = res.get(src); if (!r) return; const b = s.getBoundingClientRect(); const t = (e.clientX - b.left) / b.width * r.dur; const a = LB.at(r, t); if (a) s.title = `${L[a.cur.label].name} ${fmt(a.cur.s)}-${fmt(a.cur.e)} · intensity ${a.cur.lvl}%${a.cur.flash ? ' · flashing' : ''}${a.cur.edited ? ' · set by hand' : ''}\nClick: jump there · Right-click: change the label`; };
    requestAnimationFrame(() => drawStrip(cv, res.get(src)));
    return s;
  }
  function editMenu(src, t, x, y) {
    const r = res.get(src); const a = LB.at(r, t); if (!a) return;
    const key = String(Math.round(a.cur.s)); const items = LB.ORDER.map(k => [(a.cur.label === k ? '● ' : '   ') + 'Label as ' + L[k].name, () => setEdit(src, key, k)]);
    if (a.cur.edited) items.push(['Back to automatic (' + L[a.cur.auto].name + ')', () => setEdit(src, key, null)]);
    items.push(['Analyse this video again', () => { data.delete(src); res.delete(src); st.set(src, { st: 'queued' }); api && api.viz('redo', [src]); paintAll(); }]);
    VJ.ctxMenu(x, y, items);
  }
  function setEdit(src, key, k) {
    const e = edits[src] = edits[src] || { labels: {} }; e.labels = e.labels || {};
    if (k) e.labels[key] = k; else delete e.labels[key];
    if (!Object.keys(e.labels).length) delete edits[src];
    api && api.viz('saveEdits', edits); relabel(src); paintAll();
  }

  /* playhead in seconds of the original video. A <video> reads its own clock; a tile playing live while it is being converted
     (a canvas fed by ffmpeg) has none, so it is estimated from when it was switched on (marked ≈). */
  const liveSince = new Map();
  function posOf(x, r) {
    const m = x.media; if (!r) return null;
    if (m instanceof HTMLVideoElement && m.duration > 0) { liveSince.delete(x.clip.id); return { t: m.currentTime * (r.dur / m.duration), est: false }; }
    if (m instanceof HTMLCanvasElement && m._dxv) { if (!liveSince.has(x.clip.id)) liveSince.set(x.clip.id, performance.now()); return { t: ((performance.now() - liveSince.get(x.clip.id)) / 1000) % r.dur, est: true }; }
    return null;
  }
  /* jump: a playing video seeks; a stopped grid video starts there next time */
  function liveFor(src) { try { return VJ.liveEntries().filter(x => x.clip && x.clip.src === src && !(x.clip && x.e && x.e.fout)); } catch (e) { return []; } }
  function jump(src, t) {
    const lv = liveFor(src).filter(x => x.media instanceof HTMLVideoElement && x.media.duration > 0);
    if (lv.length) { lv.forEach(x => { try { x.media.currentTime = Math.min(x.media.duration - 0.05, t); } catch (e) {} }); return; }
    const r = res.get(src); if (!r) return;
    videoClips().filter(c => c.src === src).forEach(c => { c._cueFrac = Math.max(0, Math.min(0.999, t / r.dur)); });
    VJ.emit('state');
  }

  /* ---------------- tab ---------------- */
  const tallOn = () => localStorage.getItem('vz.tall') !== '0';
  function applyTall() { const on = VJ.tab() === 'viz' && tallOn(); if (document.body.classList.contains('vz-tall') !== on) { document.body.classList.toggle('vz-tall', on); window.dispatchEvent(new Event('resize')); } }
  function build(body) {
    wrap = el('div', 'vz-wrap');
    const top = el('div', 'vz-top');
    top.append(el('span', 'vz-title', 'VISUALIZER'));
    const leg = el('div', 'vz-leg'); LB.ORDER.forEach(k => leg.append(chip(k))); top.append(leg);
    qBox = el('span', 'vz-q'); top.append(qBox);
    const fsel = el('select'); [['all', 'All videos'], ['drop', 'Has a DROP'], ['chill', 'Mostly CHILL'], ['live', 'Playing now'], ['todo', 'Not analysed yet']].forEach(([v, t]) => { const o = el('option', null, t); o.value = v; fsel.append(o); }); fsel.value = filter; fsel.onchange = () => { filter = fsel.value; paintList(); };
    const inp = el('input'); inp.placeholder = 'Find a video'; inp.value = search; inp.oninput = () => { search = inp.value.toLowerCase(); paintList(); };
    const pz = el('button', queue.paused ? 'on' : null, queue.paused ? 'Resume analysing' : 'Pause analysing'); pz.title = 'Analysing runs one video at a time in the background at low priority'; pz.onclick = async () => { queue.paused = await api.viz('pause', !queue.paused); pz.textContent = queue.paused ? 'Resume analysing' : 'Pause analysing'; pz.classList.toggle('on', queue.paused); paintQueue(); };
    const tb = el('button', showTune ? 'on' : null, 'Tuning'); tb.onclick = () => { showTune = !showTune; tb.classList.toggle('on', showTune); tuneBox.hidden = !showTune; };
    const tl = el('button', tallOn() ? 'on' : null, 'Tall panel'); tl.title = 'Make the bottom panel taller while this tab is open'; tl.onclick = () => { localStorage.setItem('vz.tall', tallOn() ? '0' : '1'); tl.classList.toggle('on', tallOn()); applyTall(); };
    top.append(fsel, inp, pz, tb, tl);
    tuneBox = el('div', 'vz-tune'); tuneBox.hidden = !showTune; buildTune();
    const main = el('div', 'vz-main');
    liveBox = el('div', 'vz-live'); listBox = el('div', 'vz-list');
    main.append(liveBox, listBox);
    wrap.append(top, tuneBox, main); body.appendChild(wrap);
    paintAll(); sync(); applyTall();
  }
  const TUNE = [
    ['dropMin', 'DROP from', 0.3, 0.9, 0.01], ['chillMax', 'CHILL below', 0, 0.6, 0.01], ['jumpMin', 'Jump size', 0.03, 0.4, 0.01],
    ['buildRise', 'BUILD climb', 0.03, 0.5, 0.01], ['buildTail', 'BUILD look-back s', 0, 32, 1], ['strobeMin', 'STROBE flashes', 0.1, 1, 0.01],
    ['novMin', 'Split sensitivity', 0.02, 0.4, 0.01], ['minSec', 'Shortest part s', 2, 60, 1], ['mergeDiff', 'Join similar', 0, 0.3, 0.01],
    ['smoothSec', 'Smoothing s', 0, 10, 0.5], ['soundMix', 'Music vs picture', 0, 1, 0.05], ['wMot', 'Weight: movement', 0, 1, 0.05], ['wFla', 'Weight: flashes', 0, 1, 0.05], ['wBass', 'Weight: bass', 0, 1, 0.05]
  ];
  let saveT = 0;
  function buildTune() {
    tuneBox.innerHTML = '';
    TUNE.forEach(([k, name, lo, hi, step]) => {
      const lab = el('label'), sp = el('span', null, name), r = el('input'), o = el('output');
      r.type = 'range'; r.min = lo; r.max = hi; r.step = step; const v = settings[k] != null ? settings[k] : LB.DEFAULTS[k]; r.value = v; o.textContent = v;
      if (settings[k] != null && settings[k] !== LB.DEFAULTS[k]) sp.style.color = 'var(--accent)';
      r.oninput = () => { settings[k] = +r.value; o.textContent = r.value; sp.style.color = 'var(--accent)'; relabelAll(); clearTimeout(saveT); saveT = setTimeout(() => api && api.viz('saveSettings', settings), 400); };
      r.ondblclick = () => { delete settings[k]; buildTune(); relabelAll(); api && api.viz('saveSettings', settings); };
      lab.title = 'Double-click to reset'; lab.append(sp, r, o); tuneBox.append(lab);
    });
    const rs = el('button', null, 'Reset all'); rs.onclick = () => { settings = {}; buildTune(); relabelAll(); api && api.viz('saveSettings', settings); };
    tuneBox.append(rs);
  }
  function paintQueue() {
    if (!qBox || !qBox.isConnected) return;
    const total = srcList().length, done = srcList().filter(s => data.has(s)).length;
    let t = `${done} of ${total} videos analysed`;
    if (queue.busy) t += ` · working on ${names.get(queue.busy.src) || queue.busy.src.split(/[\\/]/).pop()} ${Math.round(busyPct * 100)}%` + (queue.waiting ? ` · ${queue.waiting} waiting` : '');
    if (queue.paused) t += ' · PAUSED';
    const miss = [...st.values()].filter(x => x && x.st === 'missing').length; if (miss) t += ` · ${miss} not found (drive unplugged?)`;
    qBox.textContent = t;
  }
  function paintList() {
    if (!listBox || !listBox.isConnected) return;
    listBox.innerHTML = '';
    const liveSet = new Set(liveFor ? VJ.liveEntries().map(x => x.clip && x.clip.src).filter(Boolean) : []);
    let srcs = srcList();
    if (search) srcs = srcs.filter(s => (names.get(s) || s).toLowerCase().includes(search));
    if (filter === 'drop') srcs = srcs.filter(s => res.get(s) && res.get(s).summary.drop > 0);
    if (filter === 'chill') srcs = srcs.filter(s => res.get(s) && res.get(s).main === 'chill');
    if (filter === 'live') srcs = srcs.filter(s => liveSet.has(s));
    if (filter === 'todo') srcs = srcs.filter(s => !data.has(s));
    listBox.append(el('div', 'vz-h', `All videos (${srcs.length})`));
    if (!srcs.length) listBox.append(el('div', 'vz-none', 'No videos match.'));
    srcs.forEach(src => {
      const r = res.get(src), row = el('div', 'vz-row' + (liveSet.has(src) ? ' live' : ''));
      const nm = el('div', 'nm', names.get(src) || src); nm.title = src;
      row.append(nm);
      if (r) {
        const c = chip(r.main); c.title = LB.ORDER.filter(k => r.share[k]).map(k => `${L[k].name} ${r.share[k]}% (${fmt(r.summary[k])})`).join('\n'); row.append(c);
        row.append(stripFor(src, (t) => jump(src, t)));
        row.append(el('div', 'd', fmt(r.dur)));
      } else {
        const s = st.get(src) || {}; const txt = s.st === 'working' ? `analysing ${Math.round((s.pct || 0) * 100)}%` : s.st === 'missing' ? 'file not found' : s.st === 'broken' ? 'cannot read this file' : 'waiting to be analysed';
        row.append(el('div'), el('div', 'stt', txt), el('div'));
      }
      listBox.append(row);
    });
  }
  function paintLive() {
    if (!liveBox || !liveBox.isConnected) return;
    liveBox.innerHTML = ''; liveBox.append(el('div', 'vz-h', 'Live now'));
    const lv = []; const seen = new Set();
    try { VJ.liveEntries().forEach(x => { if (x.clip && x.clip.kind === 'video' && x.clip.src && !seen.has(x.clip.id)) { seen.add(x.clip.id); lv.push(x); } }); } catch (e) {}
    if (!lv.length) { liveBox.append(el('div', 'vz-none', 'Nothing playing. Switch on a video tile and its themes show here with a countdown to the next DROP.')); return; }
    lv.reverse().forEach(x => {
      const src = x.clip.src, card = el('div', 'vz-card'); card._x = x; card._src = src;
      const r1 = el('div', 'r1'), big = el('span', 'vz-big', '...'), nm = el('span', 'nm', x.clip.name || names.get(src)), lvl = el('span', 'vz-lvl');
      r1.append(big, nm, lvl); const nx = el('div', 'vz-nx');
      card.append(r1, nx);
      const r = res.get(src);
      if (r) card.append(card._strip = stripFor(src, (t) => jump(src, t)));
      else { big.textContent = 'WAIT'; big.style.background = '#555'; nx.textContent = 'This video is not analysed yet (it is in the queue).'; }
      card._big = big; card._lvl = lvl; card._nx = nx;
      liveBox.append(card);
    });
    tickLive();
  }
  function tickLive() {
    if (!liveBox || !liveBox.isConnected) return;
    liveBox.querySelectorAll('.vz-card').forEach(card => {
      const r = res.get(card._src), m = card._x.media; if (!r) return;
      const ps = posOf(card._x, r), t = ps ? ps.t : null;
      if (t == null) { card._big.textContent = L[r.main].name; card._big.style.background = L[r.main].color; card._nx.textContent = 'Playhead not available for this kind of tile'; return; }
      const a = LB.at(r, t); if (!a) return;
      card._big.textContent = L[a.cur.label].name + (a.cur.flash ? ' ⚡' : ''); card._big.style.background = L[a.cur.label].color;
      card._lvl.textContent = 'level ' + a.cur.lvl + '%' + (ps.est ? ' · ≈ time' : '');
      const parts = [`<span>in ${L[a.cur.label].name} for <b>${fmt(t - a.cur.s)}</b>, ends in <b>${fmt(a.cur.e - t)}</b></span>`];
      if (a.next) parts.push(`<span>next <span class="vz-chip" style="background:${L[a.next.label].color}">${L[a.next.label].name}</span> in <b>${fmt(a.next.s - t)}</b></span>`);
      if (a.nextDrop && a.nextDrop !== a.next) parts.push(`<span>DROP in <b>${fmt(a.nextDrop.s - t)}</b></span>`);
      if (!a.next && m.loop !== false) parts.push('<span>loops back to the start</span>');
      card._nx.innerHTML = parts.join('');
      if (card._strip) { card._strip._ph.style.display = 'block'; card._strip._ph.style.left = (t / r.dur * 100) + '%'; }
    });
    // playheads on the All videos rows too
    if (listBox && listBox.isConnected) {
      const pos = new Map(); try { VJ.liveEntries().forEach(x => { const r = x.clip && res.get(x.clip.src), ps = posOf(x, r); if (ps) pos.set(x.clip.src, ps.t / r.dur); }); } catch (e) {}
      listBox.querySelectorAll('.vz-strip').forEach(s => { const p = pos.get(s._src); s._ph.style.display = p == null ? 'none' : 'block'; if (p != null) s._ph.style.left = (p * 100) + '%'; });
    }
  }
  function paintAll() { paintQueue(); paintLive(); paintList(); paintBands(); }
  VJ.registerTab('viz', 'VISUALIZER', build, { front: true });
  let liveT = 0;
  ['trigger', 'stop', 'state'].forEach(ev => VJ.on(ev, () => { clearTimeout(liveT); liveT = setTimeout(() => { paintLive(); paintBands(); }, 120); }));

  /* ---------------- colour band on grid tiles ---------------- */
  function bandCss(r) { const D = r.dur || 1; return 'linear-gradient(to right,' + r.sections.map(x => `${L[x.label].color} ${(x.s / D * 100).toFixed(2)}%,${L[x.label].color} ${(x.e / D * 100).toFixed(2)}%`).join(',') + ')'; }
  function paintBands() {
    const grid = document.getElementById('gridwrap') || document; const byId = new Map(); videoClips().forEach(c => byId.set(c.id, c));
    grid.querySelectorAll('.slot.full').forEach(s => {
      const c = byId.get(s.dataset.clip), r = c && res.get(c.src); let b = s.querySelector('.vz-band');
      if (!r) { if (b) b.remove(); return; }
      if (!b) { b = el('div', 'vz-band'); s.appendChild(b); }
      const bg = bandCss(r); if (b._bg !== bg) { b._bg = bg; b.style.background = bg; b.title = 'VISUALIZER: ' + LB.ORDER.filter(k => r.share[k]).map(k => `${L[k].name} ${r.share[k]}%`).join(' · '); }
    });
  }
  const gw = document.getElementById('gridwrap');
  if (gw) { let pb = 0; new MutationObserver(() => { if (pb) return; pb = requestAnimationFrame(() => { pb = 0; paintBands(); }); }).observe(gw, { childList: true, subtree: true }); }

  /* ---------------- 'now' chip in the top bar + vizsection events (4 times a second, even with the tab closed) ---------------- */
  let nowChip = null;
  function ensureChip() { if (nowChip && nowChip.isConnected) return nowChip; const f = document.getElementById('fadeSel'); if (!f || !f.parentNode) return null; nowChip = el('span'); nowChip.id = 'vzNow'; nowChip.title = 'VJ VISUALIZER: theme of the newest playing video. Click to open the tab.'; nowChip.onclick = () => VJ.showTab('viz'); f.parentNode.insertBefore(nowChip, f.nextSibling); return nowChip; }
  setInterval(() => {
    applyTall();
    let lv = []; try { lv = VJ.liveEntries().filter(x => x.clip && x.clip.kind === 'video' && res.get(x.clip.src) && posOf(x, res.get(x.clip.src))); } catch (e) {}
    const ch = ensureChip();
    lv.forEach(x => { const r = res.get(x.clip.src), t = posOf(x, r).t, a = LB.at(r, t); if (!a) return; const k = x.clip.id; if (lastSec.get(k) !== a.i) { if (lastSec.has(k)) VJ.emit('vizsection', { clip: x.clip, label: a.cur.label, section: a.cur, next: a.next }); lastSec.set(k, a.i); } });
    if (ch) {
      const x = lv[lv.length - 1];
      if (!x) ch.style.display = 'none';
      else { const r = res.get(x.clip.src), t = posOf(x, r).t, a = LB.at(r, t); ch.style.display = 'inline-block'; ch.style.background = L[a.cur.label].color; ch.textContent = L[a.cur.label].name + (a.nextDrop && a.cur.label !== 'drop' ? ' · DROP in ' + fmt(a.nextDrop.s - t) : a.next ? ' · ' + L[a.next.label].name + ' in ' + fmt(a.next.s - t) : ''); }
    }
    tickLive();
  }, 250);

  VJ.viz = { result: (src) => res.get(src) || null, at: (src, t) => { const r = res.get(src); return r ? LB.at(r, t) : null; }, refresh: sync, settings: () => Object.assign({}, LB.DEFAULTS, settings), labels: L, _paint: paintAll, _status: () => ({ queue, analysed: data.size, known: srcList().length }) };
})();
