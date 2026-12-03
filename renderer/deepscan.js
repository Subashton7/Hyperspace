// OPERATIONS > DEEP SCAN (bottom of the page, or its own window on a second screen with ?deep=1).
// Answers "why is the laptop loud, what is on the graphics card, where did all my RAM go" in plain words, with
// live animations: heat flowing from the chips through the heat pipes into the spinning fans, the graphics
// engines as rings, every block of RAM as a map, every processor thread as a tile, and a log of what changed.
// Data: telemetry from HyperCore (temps, watts, fan rpm, who drives the fans), perf (per-thread load), the task
// list (HS.data.procs) and src/deepscan.js (RAM breakdown, graphics engines per app, CPU internals, drives).
// Everything stops while the section can't be seen. window.hsDeepScan.feed() injects a sample (off-screen tests).
(() => {
  if (window.hs && hs.liteBoot) return;
  if (!window.hs || hs.remote) return;
  const view = document.getElementById('view-nexus');
  if (!view) return;
  const qs = new URLSearchParams(location.search);
  const SOLO = qs.get('deep') === '1';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const call = (n, ...a) => hs.call(n, ...a);
  const FAN_MAX = 7900;

  // ---------------- plain-words helpers ----------------
  const GB = 1024 ** 3, MB = 1024 ** 2;
  const fmtB = (b) => b == null || !isFinite(b) ? '--' : b >= GB ? `${(b / GB).toFixed(b >= 10 * GB ? 1 : 2)} GB` : b >= MB ? `${Math.round(b / MB)} MB` : `${Math.round(b / 1024)} KB`;
  const fmtRate = (b) => b == null || !isFinite(b) ? '--' : b >= MB ? `${(b / MB).toFixed(1)} MB/s` : b >= 1024 ? `${Math.round(b / 1024)} KB/s` : `${Math.round(b)} B/s`;
  const fmtN = (n) => n == null || !isFinite(n) ? '--' : Math.round(n).toLocaleString('en-US');
  const r0 = (n) => n == null || !isFinite(n) ? '--' : Math.round(n);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hm = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  // what the processes actually are (lower-case, no .exe)
  const KNOWN = {
    'system': 'Windows itself: the kernel and drivers', 'memory compression': 'Windows squeezing idle RAM so more fits',
    'dwm': 'draws every window on your screens', 'explorer': 'taskbar, desktop and File Explorer', 'csrss': 'core Windows process (console + windows)',
    'svchost': 'a bundle of Windows background services', 'msmpeng': 'Windows Defender antivirus scanning files', 'mpdefendercoreservice': 'Windows Defender core service',
    'searchindexer': 'Windows search indexing your files', 'searchhost': 'the Start menu search box', 'tiworker': 'Windows Update installing something',
    'trustedinstaller': 'Windows Update / installer service', 'wmiprvse': 'Windows management queries (other apps asking about the hardware)',
    'runtimebroker': 'permission checker for Store apps', 'audiodg': 'Windows audio engine (effects + mixing)', 'lsass': 'Windows sign-in and security',
    'compattelrunner': 'Windows telemetry check (Microsoft compatibility scan)', 'sihost': 'Windows shell infrastructure', 'ctfmon': 'keyboard / text input helper',
    'nvcontainer': 'NVIDIA driver helper', 'nvdisplay.container': 'NVIDIA control panel service', 'nvidia share': 'NVIDIA overlay / ShadowPlay recording',
    'nvidia web helper': 'NVIDIA app web helper', 'killeranalyticsservice': 'Killer network card analytics (Intel)', 'rtkauduservice64': 'Realtek audio service',
    'brave': 'Brave browser', 'chrome': 'Chrome browser', 'msedge': 'Edge browser', 'msedgewebview2': 'a web view inside some app', 'firefox': 'Firefox browser',
    'discord': 'Discord', 'obs64': 'OBS: recording / streaming', 'steam': 'Steam', 'steamwebhelper': 'Steam\'s built-in browser (store, overlay, chat)',
    'spotify': 'Spotify', 'claude': 'Claude desktop app', 'hyperspace': 'HYPERSPACE', 'hypercore': 'HYPERSPACE\'s hardware helper', 'electron': 'an Electron app (could be HYPERSPACE in dev)',
    'reliccardinal': 'Age of Empires IV', 'robloxplayerbeta': 'Roblox', 'fortniteclient-win64-shipping': 'Fortnite', 'valorant-win64-shipping': 'VALORANT',
    'resolume arena': 'Resolume Arena (VJ)', 'avenue': 'Resolume Avenue (VJ)', 'rekordbox': 'rekordbox (DJ)', 'blender': 'Blender', 'ffmpeg': 'FFmpeg video encoding',
    'code': 'VS Code', 'node': 'Node.js script', 'powershell': 'a PowerShell script (the DEEP SCAN reader is one; it quits 25 s after you scroll away)', 'idle': 'the processor resting',
  };
  const ENGINE = {
    '3d': ['3D', 'drawing games, apps, the desktop and web pages'], 'copy': ['COPY', 'moving data between RAM and the card'],
    'videodecode': ['VIDEO DECODE', 'playing video (YouTube, Twitch, Netflix) without using the CPU'], 'videoencode': ['VIDEO ENCODE', 'recording or streaming (OBS, Discord, ShadowPlay, phone SHRINK)'],
    'compute': ['COMPUTE', 'AI, physics and number crunching'], 'videoprocessing': ['VIDEO FX', 'scaling and colour of video'],
    'legacyoverlay': ['OVERLAY', 'old-style overlays'], 'gdi render': ['GDI', 'old-style Windows drawing'], 'security': ['SECURITY', 'protected video playback'],
    'vr': ['VR', 'headset output'], 'other': ['OTHER', 'other work'], 'ofa_0': ['OPTICAL FLOW', 'frame generation / motion maths'],
  };
  const engName = (k) => (ENGINE[k] || ENGINE[k.replace(/_\d+$/, '')] || [k.toUpperCase(), ''])[0];
  const engType = (k) => k.startsWith('compute') ? 'compute' : k;
  const pretty = (n) => String(n || '?').replace(/\.exe$/i, '');
  const what = (n) => KNOWN[String(n || '').toLowerCase().replace(/\.exe$/i, '')] || '';

  // ---------------- markup ----------------
  const sec = document.createElement('section');
  sec.className = 'deep';
  sec.id = 'deep';
  sec.innerHTML = `
    <div class="dp-head">
      <div class="dp-title"><span class="glyph">⌖</span><b data-text="DEEP SCAN">DEEP SCAN</b><em>why it's loud · what's on the graphics card · where every byte of RAM went</em></div>
      <span class="dp-pill" id="dp-pill" data-s="wait">MEASURING</span>
      <div class="seg small" id="dp-rate" title="How often to read the deep numbers. Slower = lighter while gaming"><button data-v="2">2 S</button><button data-v="4">4 S</button><button data-v="8">8 S</button></div>
      <div class="seg small" id="dp-anim" title="Animations: LOW and OFF are lighter on the graphics card"><button data-v="full">FULL</button><button data-v="low">LOW</button><button data-v="off">OFF</button></div>
      <button class="act dp-route" id="dp-route" hidden title="See what is sent to the processor or the graphics card, and why">⇄ ROUTING MAP</button>
      <button class="act dp-pop" id="dp-pop" title="Open DEEP SCAN on your other monitor, sized for a glance while you game">⧉ SECOND SCREEN</button>
    </div>
    <div class="dp-grid">
      <div class="panel dp-verdict">
        <div class="panel-head"><span class="glyph">☊</span> THE VERDICT <span class="hint">ranked: the biggest reason first</span></div>
        <div class="dp-say" id="dp-say">Reading your laptop…</div>
        <ol class="dp-causes" id="dp-causes"></ol>
        <div class="dp-who" id="dp-who"></div>
      </div>
      <div class="panel dp-heat">
        <div class="panel-head"><span class="glyph">♨</span> HEAT FLOW <span class="hint">chips → heat pipes → fans → out the vents</span></div>
        <div class="dp-cv"><canvas id="dp-heat-c"></canvas></div>
        <div class="dp-noise"><em>NOISE FEEL</em><b id="dp-noise-word">--</b><div class="dp-nbar"><i id="dp-noise-bar"></i></div><span id="dp-split"></span></div>
      </div>
      <div class="panel dp-gpu">
        <div class="panel-head"><span class="glyph">▣</span> GRAPHICS // ENGINE ROOM <span class="hint" id="dp-gpu-hint">each ring is one engine inside the chip</span></div>
        <div class="dp-gpu-top"><div class="dp-ringcol"><div class="dp-cv dp-rings"><canvas id="dp-gpu-c"></canvas></div><div class="dp-ringleg" id="dp-ring-leg"></div></div><div class="dp-facts" id="dp-gpu-facts"></div></div>
        <div class="dp-table" id="dp-gpu-apps"></div>
      </div>
      <div class="panel dp-ram">
        <div class="panel-head"><span class="glyph">▦</span> MEMORY MAP <span class="hint" id="dp-ram-hint">every square is a slice of your RAM</span></div>
        <div class="dp-cv dp-map"><canvas id="dp-ram-c"></canvas><div class="dp-tip" id="dp-ram-tip" hidden></div></div>
        <div class="dp-legend" id="dp-ram-legend"></div>
        <div class="dp-sticks" id="dp-sticks"></div>
        <div class="dp-facts dp-facts-wide" id="dp-ram-facts"></div>
        <div class="dp-table" id="dp-ram-apps"></div>
      </div>
      <div class="panel dp-cpu">
        <div class="panel-head"><span class="glyph">✺</span> PROCESSOR // EVERY THREAD <span class="hint" id="dp-cpu-hint">--</span></div>
        <div class="dp-cv dp-cores"><canvas id="dp-cpu-c"></canvas></div>
        <div class="dp-facts dp-facts-wide" id="dp-cpu-facts"></div>
        <div class="dp-table" id="dp-cpu-apps"></div>
      </div>
      <div class="panel dp-disk">
        <div class="panel-head"><span class="glyph">⛁</span> DRIVES &amp; TRAFFIC <span class="hint">who is reading and writing</span></div>
        <div id="dp-disks"></div>
        <div class="dp-table" id="dp-io-apps"></div>
      </div>
      <div class="panel dp-log">
        <div class="panel-head"><span class="glyph">⌁</span> WHAT CHANGED <span class="hint">newest first · last 30 min</span></div>
        <div class="dp-logl" id="dp-log"><div class="dim">watching… changes show up here as they happen</div></div>
      </div>
    </div>
    <div class="dp-ticker"><span id="dp-ticker">DEEP SCAN // booting the sensors…</span></div>`;
  view.appendChild(sec);
  if (SOLO) document.body.classList.add('deep-solo');
  // always the last thing on OPERATIONS: add-ons that add their own panels later (FILE ROUTER, SENSES) go above it
  try { new MutationObserver(() => { if (view.lastElementChild !== sec) view.appendChild(sec); }).observe(view, { childList: true }); } catch {}

  // ---------------- settings (per window, saved) ----------------
  const ls = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  let rate = Number(ls.get('hs-deep-rate', SOLO ? '2' : '4')) || 4;
  // the second screen (usually next to a game) and LITE start on LOW
  let anim = ls.get(SOLO ? 'hs-deep-anim-solo' : 'hs-deep-anim', SOLO || document.body.classList.contains('lite') ? 'low' : 'full');
  const mark = (id, v) => sec.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
  mark('dp-rate', rate); mark('dp-anim', anim);
  $('#dp-rate', sec).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; rate = Number(b.dataset.v); ls.set('hs-deep-rate', rate); mark('dp-rate', rate); });
  $('#dp-anim', sec).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; anim = b.dataset.v; ls.set(SOLO ? 'hs-deep-anim-solo' : 'hs-deep-anim', anim); mark('dp-anim', anim); kick(); });
  $('#dp-pop', sec).addEventListener('click', async () => {
    try { await call('popOut', 'nexus', { deep: true }); } catch (e) { window.toast?.(`COULDN'T OPEN A WINDOW: ${e.message}`, true); }
  });
  if (SOLO) $('#dp-pop', sec).hidden = true;
  // thread "Routing map" provides window.hsRouteMap.open(); the button only shows when it exists
  const routeBtn = $('#dp-route', sec);
  routeBtn.addEventListener('click', () => { try { window.hsRouteMap?.open(); } catch (e) { window.toast?.(`COULDN'T OPEN THE ROUTING MAP: ${e.message}`, true); } });
  const routeCheck = () => { routeBtn.hidden = SOLO || typeof window.hsRouteMap?.open !== 'function'; };
  routeCheck(); setTimeout(routeCheck, 1500); setTimeout(routeCheck, 6000);

  // ---------------- state ----------------
  const S = { tele: null, deep: null, prevDeep: null, perf: null, facts: null, hist: [], log: [], lastHistT: 0, fed: false, phase: 0 };
  let inView = SOLO;
  const visible = () => !document.hidden && (SOLO || (HS.view === 'nexus' && inView));
  try {
    new IntersectionObserver((es) => { inView = es.some((e) => e.isIntersecting); if (visible()) { pull(); kick(); } }, { root: null, threshold: 0 }).observe(sec);
  } catch { inView = true; }

  hs.on('telemetry', (t) => {
    if (S.fed) return;
    S.tele = t;
    const now = Date.now();
    if (now - S.lastHistT >= 1000) {
      S.lastHistT = now;
      S.hist.push({ t: now, ct: t.cpu?.temp, gt: t.gpuTemp, cw: t.cpu?.power, gw: t.gpu?.power, cf: t.cpu?.fanRpm, gf: t.gpuFanRpm, gu: t.gpu?.util, cu: t.cpu?.util });
      if (S.hist.length > 1800) S.hist.shift();
    }
  });

  // ---------------- polling (only while it can be seen) ----------------
  let busy = false, lastPull = 0;
  async function pull(force) {
    if (S.fed || busy || (!force && !visible())) return;
    busy = true;
    try {
      const [d, p] = await Promise.all([call('deepScan').catch(() => null), call('perf').catch(() => null)]);
      if (p) S.perf = p;
      if (d?.ok) { S.prevDeep = S.deep; S.deep = d; }
      // a failed read tries again in a second instead of waiting a whole interval
      lastPull = d?.ok ? Date.now() : Date.now() - rate * 1000 + 1500;
      if (!S.facts) call('deepStatic').then((f) => { if (f?.ok) { S.facts = f; renderStatic(); renderAll(); } }).catch(() => {});
      renderAll();
    } finally { busy = false; }
  }
  setInterval(() => { if (visible() && Date.now() - lastPull >= rate * 1000 - 150) pull(); }, 500);
  // the verdict follows telemetry (about once a second) between the slower deep reads
  setInterval(() => { if (visible() && (S.tele || S.fed)) { renderVerdict(); renderNoise(); } }, 1000);

  // ---------------- shared numbers ----------------
  const tel = () => S.tele || {};
  const procList = () => (S.fed && S.procs) || HS.data.procs || [];
  function groupBy(list, key) {
    const m = new Map();
    for (const p of list || []) {
      const n = pretty(p.name).toLowerCase();
      const g = m.get(n) || { name: pretty(p.name), n: 0 };
      g.n++;
      for (const k of key) g[k] = (g[k] || 0) + (Number(p[k]) || 0);
      m.set(n, g);
    }
    return [...m.values()];
  }
  function adapters() {
    const d = S.deep?.gpu;
    if (!d) return [];
    const names = (S.facts?.gpus || []).map((g) => g.name);
    const discreteName = names.find((n) => /nvidia|geforce|rtx|gtx|radeon rx|arc a/i.test(n));
    const igpName = names.find((n) => /intel|iris|uhd|radeon\(tm\) graphics|vega/i.test(n) && n !== discreteName);
    const list = d.adapters.map((a) => ({ ...a, busy: Math.max(0, ...Object.values(a.eng || {})), mem: (a.ded || 0) + (a.shared || 0) }))
      .filter((a) => a.busy > 0 || a.mem > 48 * MB);
    // which chip is which: the card is the one whose own memory matches what the card itself reports (telemetry),
    // else the one with the most memory of its own; the one that only borrows RAM is the built-in graphics
    const tm = tel().gpu?.memUsed, tmB = tm == null ? null : tm > 1e7 ? tm : tm * MB;
    const own = list.filter((a) => (a.ded || 0) > 16 * MB);
    const card = tmB != null && own.length ? [...own].sort((a, b) => Math.abs(a.ded - tmB) - Math.abs(b.ded - tmB))[0] : [...own].sort((a, b) => b.ded - a.ded)[0];
    for (const a of list) {
      if (a === card) { a.kind = 'card'; a.label = discreteName || 'Graphics card'; }
      else if ((a.shared || 0) > 32 * MB || a.busy > 0) { a.kind = 'igpu'; a.label = igpName || 'Built-in graphics'; }
      else { a.kind = 'other'; a.label = 'Other display adapter'; }
    }
    return list.sort((a, b) => (a.kind === 'card' ? -1 : 0) - (b.kind === 'card' ? -1 : 0));
  }
  function gpuApps() {
    const ads = adapters();
    const kindOf = (luid) => ads.find((a) => a.luid === luid)?.kind || '';
    const m = new Map();
    for (const a of S.deep?.gpu?.apps || []) {
      const key = pretty(a.name).toLowerCase();
      const g = m.get(key) || { name: pretty(a.name), eng: {}, on: { card: {}, igpu: {}, other: {} }, ded: 0, shared: 0, kinds: new Set(), pids: new Set() };
      g.pids.add(a.pid); g.ded += a.ded || 0; g.shared += a.shared || 0;
      const kind = kindOf(a.luid) || 'other';
      if ((a.ded || 0) > 0 || Object.values(a.eng || {}).some((v) => v >= 0.5)) g.kinds.add(kind);
      for (const [k, v] of Object.entries(a.eng || {})) {
        const t = engType(k);
        g.on[kind][t] = Math.min(100, (g.on[kind][t] || 0) + v);
        g.eng[t] = Math.max(g.eng[t] || 0, g.on[kind][t]);
      }
      m.set(key, g);
    }
    return [...m.values()].map((g) => ({ ...g, n: g.pids.size, load: Math.max(0, ...Object.values(g.eng)), card3d: g.on.card['3d'] || 0 }))
      .sort((a, b) => b.load - a.load || b.ded - a.ded);
  }
  function ramSplit() {
    const d = S.deep?.mem, f = S.facts, p = S.perf;
    const total = p?.mem?.total || (d ? null : null);
    if (!d || !total) return null;
    const installed = f?.installed && f?.sticks?.length ? f.sticks.reduce((a, s) => a + (s.size || 0), 0) : total;
    const reserved = Math.max(0, installed - total);
    const standby = (d.standbyNormal || 0) + (d.standbyReserve || 0) + (d.standbyCore || 0);
    const free = Math.max(0, d.free || 0);
    const modified = Math.max(0, d.modified || 0);
    const inUse = Math.max(0, total - (d.avail || 0) - modified);
    const apps = groupBy(S.deep.procs, ['priv', 'ws', 'commit', 'cpu', 'faults', 'th', 'h', 'io']).filter((a) => a.name.toLowerCase() !== 'memory compression').sort((a, b) => b.priv - a.priv);
    const top = apps.slice(0, 6).map((a) => ({ name: a.name, size: a.priv }));
    const compressed = S.deep.compressed || 0;
    const kernel = (d.nonPagedPool || 0) + (d.driverRes || 0);
    const rest = Math.max(0, inUse - top.reduce((a, t) => a + t.size, 0) - compressed - kernel);
    return { installed, total, reserved, standby, free, modified, inUse, top, compressed, kernel, rest, apps, avail: d.avail || 0 };
  }

  // ---------------- the "why" engine ----------------
  // ranked causes with the evidence behind each one; anything worked out rather than measured says "likely"
  function causes() {
    const t = tel(), g = t.gpu || {}, out = [];
    const procs = groupBy(procList(), ['cpu', 'mem', 'gpu', 'vram']);
    const topCpu = [...procs].filter((p) => !/^(system idle process|idle)$/i.test(p.name)).sort((a, b) => b.cpu - a.cpu)[0];
    const ga = gpuApps();
    // the app drawing the most on the graphics card (a game also shows up on the built-in chip, where its frames are shown)
    const top3d = [...ga].filter((a) => a.card3d > 1).sort((a, b) => b.card3d - a.card3d)[0]
      || [...ga].filter((a) => (a.eng['3d'] || 0) > 1).sort((a, b) => (b.eng['3d'] || 0) - (a.eng['3d'] || 0))[0]
      || [...procs].sort((a, b) => (b.gpu || 0) - (a.gpu || 0))[0];
    const cw = t.cpu?.power, gw = g.power, ct = t.cpu?.temp, gt = t.gpuTemp;
    const rpm = Math.max(t.cpu?.fanRpm || 0, t.gpuFanRpm || 0);
    const cpuX = S.deep?.cpu;

    if (gw != null && (gw >= 18 || (g.util || 0) >= 35)) {
      const app = top3d ? `${pretty(top3d.name)}${what(top3d.name) ? ` (${what(top3d.name)})` : ''}` : 'something';
      const e3 = top3d?.card3d || top3d?.eng?.['3d'];
      out.push({ s: gw * 1.15 + (gt > 75 ? 12 : 0), k: 'gpu', t: 'The graphics card is doing the heavy lifting',
        why: `${app} keeps it busy${e3 ? ` (3D engine ${Math.round(e3)}%)` : ''}. Watts in = heat out, so the fans have to move it.`,
        ev: [`${r0(gw)} W of ${r0(g.powerLimit) || '?'} W`, gt != null && `${gt}°C`, g.util != null && `${r0(g.util)}% busy`, g.clock && `${r0(g.clock)} MHz`] });
    }
    if (cw != null && (cw >= 20 || (S.perf?.cpu || 0) >= 45)) {
      const app = topCpu ? `${pretty(topCpu.name)}${what(topCpu.name) ? ` (${what(topCpu.name)})` : ''}` : 'background work';
      const boost = cpuX?.perfPct > 105 && cpuX.freq ? ` It's turbo-boosting to about ${(cpuX.freq * cpuX.perfPct / 100 / 1000).toFixed(1)} GHz, which costs extra watts.` : '';
      out.push({ s: cw + (ct > 85 ? 12 : 0), k: 'cpu', t: 'The processor is working hard',
        why: `Mostly ${app} at ${r0(topCpu?.cpu)}% of the whole chip.${boost}`,
        ev: [`${r0(cw)} W`, ct != null && `${ct}°C`, S.perf && `${r0(S.perf.cpu)}% busy`] });
    }
    if (g.throttle?.length) {
      out.push({ s: 40, k: 'hot', t: 'The graphics card is holding itself back',
        why: `Limited by: ${g.throttle.join(', ')}. It slows down on purpose to stay inside its heat or power budget.`, ev: [gt != null && `${gt}°C`, gw != null && `${r0(gw)} W`] });
    }
    if (ct != null && ct >= 90) out.push({ s: 45, k: 'hot', t: 'The processor is at its heat limit', why: 'Above 90°C the fans go flat out and the chip trims its own speed. Normal under heavy load, but a cooling pad or clean vents help.', ev: [`${ct}°C`] });
    // fans still loud after the load stopped: they follow temperature, which lags behind the work
    const ago = S.hist.find((h) => h.t >= Date.now() - 75e3);
    if (rpm > 3600 && (cw ?? 0) + (gw ?? 0) < 25 && ago && ((ago.ct ?? 0) > (ct ?? 0) + 6 || (ago.gt ?? 0) > (gt ?? 0) + 6 || (ago.cw ?? 0) + (ago.gw ?? 0) > (cw ?? 0) + (gw ?? 0) + 20)) {
      out.push({ s: 30, k: 'fan', likely: true, t: 'The fans are still clearing heat from a minute ago',
        why: `The work has stopped but the metal is still warm (CPU was ${r0(ago.ct)}°C, now ${r0(ct)}°C). Fans follow temperature, not load, so they wind down over the next minute.`, ev: [`${fmtN(rpm)} rpm`] });
    }
    const who = window.hsFanWho?.();
    if (who && /MAX/.test(who.who) && rpm > 4500) out.push({ s: 50, k: 'fan', t: who.k === 'safety' ? 'The overheat safety net pinned the fans' : 'The fans are pinned at MAX', why: who.sub || '', ev: [`${fmtN(rpm)} rpm`] });
    for (const a of adapters()) {
      const dec = a.eng.videodecode || 0, enc = a.eng.videoencode || 0;
      const owner = (k) => ga.filter((x) => (x.eng[k] || 0) > 1).sort((x, y) => (y.eng[k] || 0) - (x.eng[k] || 0))[0];
      if (enc >= 3) { const o = owner('videoencode'); out.push({ s: 8 + enc / 4, k: 'vid', t: 'Something is recording or streaming', why: `${o ? pretty(o.name) : 'An app'} is using the video encoder on the ${a.kind === 'card' ? 'graphics card' : 'built-in graphics'}. Cheap on heat, but it adds a few watts.`, ev: [`encode ${r0(enc)}%`] }); }
      if (dec >= 3) { const o = owner('videodecode'); out.push({ s: 4 + dec / 6, k: 'vid', t: 'A video is playing', why: `${o ? pretty(o.name) : 'An app'} is decoding video on the ${a.kind === 'card' ? 'graphics card' : 'built-in graphics'}: the efficient way, almost no heat.`, ev: [`decode ${r0(dec)}%`] }); }
    }
    const rs = ramSplit(), m = S.deep?.mem;
    if (rs && m) {
      const usedPct = (rs.inUse / rs.total) * 100;
      if (usedPct >= 88 || (m.hardFaults || 0) > 400) {
        const big = rs.apps[0];
        out.push({ s: 25 + (m.hardFaults || 0) / 60, k: 'ram', t: 'RAM is nearly full', why: `Windows is fetching from the SSD ${fmtN(m.hardFaults)} times a second because things don't fit. Biggest: ${big ? `${big.name} ${fmtB(big.priv)}` : '?'}. That makes everything stutter more than it makes noise.`, ev: [`${r0(usedPct)}% in use`, `${fmtB(rs.avail)} available`] });
      }
    }
    const disk = (S.deep?.disks || []).find((x) => (x.busy || 0) > 70 && !S.deep.first);
    if (disk) { const io = groupBy(S.deep.ioProcs, ['io'])[0]; out.push({ s: 12, k: 'disk', t: `Drive ${disk.name.replace(/^\d+\s*/, '').toUpperCase()} is flat out`, why: `${io ? `${io.name} is moving ${fmtRate(io.io)}` : 'Something is reading or writing a lot'}. Busy drives make loading slow, not loud.`, ev: [`${r0(disk.busy)}% busy`] }); }
    // well-known background chores
    for (const [n, msg] of [['msmpeng', 'Windows Defender is scanning'], ['tiworker', 'Windows Update is installing'], ['searchindexer', 'Windows is indexing files for search'], ['compattelrunner', 'Windows is running a compatibility scan'], ['wmiprvse', 'Something is asking Windows lots of hardware questions']]) {
      const p = procs.find((x) => x.name.toLowerCase() === n);
      if (p && p.cpu >= 6) out.push({ s: 6 + p.cpu / 2, k: 'bg', t: msg, why: `${pretty(p.name)} is using ${r0(p.cpu)}% of the processor in the background. It finishes on its own.`, ev: [`${r0(p.cpu)}% CPU`] });
    }
    if (S.perf?.battery?.charging && (S.perf.battery.pct ?? 100) < 90) out.push({ s: 5, k: 'bg', likely: true, t: 'The battery is charging', why: 'Charging warms the laptop a little (the charger chip sits near the fans).', ev: [`${r0(S.perf.battery.pct)}%`] });
    out.sort((a, b) => b.s - a.s);
    // steady: keep the current main reason on top until another beats it by 20% (CPU and GPU often run neck and neck)
    const cur = out.findIndex((c) => c.t === topHeld);
    if (cur > 0 && out[cur].s * 1.2 >= out[0].s) out.unshift(...out.splice(cur, 1));
    topHeld = out[0]?.t || '';
    return out;
  }
  let topHeld = '';

  function state() {
    const t = tel();
    const rpm = Math.max(t.cpu?.fanRpm || 0, t.gpuFanRpm || 0);
    const hot = Math.max(t.cpu?.temp || 0, (t.gpuTemp || 0) + 5);
    const w = (t.cpu?.power || 0) + (t.gpu?.power || 0);
    if (!S.tele && !S.fed) return { k: 'wait', w: 'NO SENSORS', d: '' };
    if (rpm >= 6500 || hot >= 95) return { k: 'scream', w: 'SCREAMING' };
    if (rpm >= 4500 || hot >= 85 || w >= 90) return { k: 'hot', w: 'WORKING HARD' };
    if (rpm >= 2600 || hot >= 72 || w >= 40) return { k: 'busy', w: 'BUSY' };
    return { k: 'calm', w: 'CALM' };
  }
  function noiseWord(rpm) {
    if (!rpm) return ['SILENT', 'fans stopped'];
    if (rpm < 2200) return ['WHISPER', 'you\'d barely hear it'];
    if (rpm < 3600) return ['HUM', 'a soft background hum'];
    if (rpm < 5000) return ['WHOOSH', 'clearly audible'];
    if (rpm < 6500) return ['LOUD', 'headphones territory'];
    return ['JET ENGINE', 'both fans near full speed'];
  }

  // ---------------- renderers ----------------
  let lastVerdictKey = '', lastVk = '';
  function glow() {
    for (const el of [$('.dp-verdict', sec), $('#dp-say', sec)]) { el.classList.remove('dp-glow'); void el.offsetWidth; el.classList.add('dp-glow'); }
  }
  function renderVerdict() {
    const st = state(), list = causes(), t = tel();
    const pill = $('#dp-pill', sec);
    pill.dataset.s = st.k; pill.textContent = st.w;
    const rpm = Math.max(t.cpu?.fanRpm || 0, t.gpuFanRpm || 0);
    const fansKnown = t.cpu?.fanRpm != null || t.gpuFanRpm != null;
    const nw = fansKnown ? noiseWord(rpm)[0] : st.w;
    let say;
    if (!S.tele && !S.fed) say = HS.core?.state === 'online' ? 'Waiting for the first sensor reading…' : 'Temperatures, watts and fan speeds come from HYPERSPACE\'s core, which isn\'t running yet. RAM, graphics engines and the processor below still work.';
    else if (!list.length || st.k === 'calm') say = `<b>${nw}.</b> Nothing heavy is running: processor ${r0(t.cpu?.power)} W, graphics card ${r0(t.gpu?.power)} W. The fans only speed up when the chips warm up.`;
    else if (!fansKnown) say = `<b>${nw}.</b> Biggest load right now: <b>${esc(list[0].t.charAt(0).toLowerCase() + list[0].t.slice(1))}</b>.`;
    else say = `<b>${nw}</b> mainly because <b>${esc(list[0].t.charAt(0).toLowerCase() + list[0].t.slice(1))}</b>.`;
    if (t.cpu?.temp == null && S.tele && HS.core?.state === 'online' && !HS.core.elevated) say += ' <span class="dim">(CPU temperature and fan speed need HYPERSPACE as admin: HYPERCORE drawer above.)</span>';
    $('#dp-say', sec).innerHTML = say;
    // the verdict changed (state, noise word or main reason): glow, then fade over 2 s so it can be read
    const vk = `${st.k}|${nw}|${list[0]?.t || ''}`;
    if (lastVk && vk !== lastVk) glow();
    lastVk = vk;
    const shown = list.slice(0, SOLO ? 3 : 5);
    const title = (c) => `${esc(c.t)}${c.likely ? ' <span class="dp-likely" title="Worked out from the readings, not measured directly">likely</span>' : ''}`;
    const evs = (c) => c.ev.filter(Boolean).map((e) => `<i>${esc(e)}</i>`).join('');
    // the slide-in only plays when a reason appears or goes; a reshuffle of the same reasons just updates in place
    const key = shown.map((c) => c.t).sort().join('|');
    const box = $('#dp-causes', sec);
    if (key !== lastVerdictKey) { box.innerHTML = shown.map((c, i) => `<li data-k="${c.k}" style="--i:${i}"><b>${title(c)}</b><span>${esc(c.why)}</span><div class="dp-ev">${evs(c)}</div></li>`).join(''); lastVerdictKey = key; }
    else box.querySelectorAll('li').forEach((li, i) => { const c = shown[i]; if (!c) return; li.dataset.k = c.k; li.querySelector('b').innerHTML = title(c); li.querySelector('span').textContent = c.why; li.querySelector('.dp-ev').innerHTML = evs(c); });
    const who = window.hsFanWho?.();
    $('#dp-who', sec).innerHTML = who && who.k !== 'wait' ? `<em>WHO DRIVES THE FANS</em><b>${esc(who.who)}</b>` : '';
    logChanges(list);
  }

  function renderNoise() {
    const t = tel(), rpm = Math.max(t.cpu?.fanRpm || 0, t.gpuFanRpm || 0);
    const known = t.cpu?.fanRpm != null || t.gpuFanRpm != null;
    const [w, d] = known ? noiseWord(rpm) : ['UNKNOWN', 'fan speeds need the HYPERSPACE core running as admin'];
    $('#dp-noise-word', sec).textContent = w;
    $('#dp-noise-word', sec).title = d;
    $('#dp-noise-bar', sec).style.width = `${clamp(rpm / FAN_MAX * 100, 0, 100)}%`;
    const cw = t.cpu?.power || 0, gw = t.gpu?.power || 0, sum = cw + gw;
    $('#dp-split', sec).innerHTML = sum > 0 ? `HEAT SOURCES <b class="c">CPU ${r0(cw)} W</b><span class="dp-sbar"><i style="width:${(cw / sum * 100).toFixed(1)}%"></i></span><b class="g">GPU ${r0(gw)} W</b>` : '';
  }

  function table(el, head, rows, empty) {
    el.innerHTML = rows.length ? `<div class="dt-row dt-h">${head.map((h) => `<span title="${esc(h[1] || '')}">${esc(h[0])}</span>`).join('')}</div>${rows.join('')}` : `<div class="dim dt-empty">${esc(empty)}</div>`;
  }
  const bar = (pct, cls = '') => `<span class="dt-bar ${cls}"><i style="width:${clamp(pct, 0, 100).toFixed(1)}%"></i></span>`;

  // the apps behind each ring: name, the engine it leans on most and how hard (real per-app engine load)
  function ringApps(a) {
    const best = new Map();
    for (const k of RING_ORDER) for (const ap of appsOn(a.kind, k, 4)) { const b = best.get(ap.name); if (!b || ap.v > b.v) best.set(ap.name, { ...ap, k }); }
    const l = [...best.values()].sort((x, y) => y.v - x.v).slice(0, 4);
    return l.length ? `<div class="dp-lapps"><em>APPS</em>${l.map((p) => `<span><i style="background:${ENGC[p.k]}"></i>${esc(p.name)} <b>${r0(p.v)}%</b></span>`).join('')}</div>` : '';
  }
  function renderGpu() {
    const ads = adapters(), t = tel(), g = t.gpu || {};
    const card = ads.find((a) => a.kind === 'card'), igp = ads.find((a) => a.kind === 'igpu');
    const f = [];
    const fact = (k, v, tip) => f.push(`<div title="${esc(tip || '')}"><em>${esc(k)}</em><b>${v}</b></div>`);
    if (card) fact('CARD', esc(card.label.replace(/ Laptop GPU/i, '')), 'The graphics card with its own memory (matched by memory use)');
    fact('POWER', g.power != null ? `${r0(g.power)} / ${r0(g.powerLimit) || '?'} W` : '--', 'Watts the card pulls now / the most it is allowed');
    fact('TEMP', t.gpuTemp != null ? `${t.gpuTemp}°C` : '--', 'Around 87°C it starts slowing itself down');
    fact('CORE', g.clock ? `${r0(g.clock)} MHz` : '--', 'How fast the graphics chip ticks right now');
    fact('MEMORY', g.memClock ? `${r0(g.memClock)} MHz` : '--', 'Speed of the card\'s own memory');
    fact('STATE', g.pstate != null ? `P${g.pstate} ${g.pstate === 0 ? '· full power' : g.pstate >= 8 ? '· resting' : '· partway'}` : '--', 'P0 = flat out, P8 = idle');
    const bytes = (v) => v == null ? null : v > 1e7 ? v : v * MB; // the core reports bytes; older cores MB
    const vram = card?.ded ?? bytes(g.memUsed);
    const vtot = bytes(g.memTotal) || (S.facts?.gpus || []).find((x) => x.name === card?.label)?.ram;
    fact('VRAM', vram != null ? `${fmtB(vram)}${vtot ? ` / ${fmtB(vtot)}` : ''}` : '--', 'The card\'s own memory: textures, frames, models');
    if (igp) fact('BUILT-IN', `${esc(igp.label.replace(/\(R\)|\(TM\)/g, ''))} · ${r0(igp.busy)}%`, 'The graphics built into the processor: desktop, browser, video');
    fact('SHARED', fmtB((card?.shared || 0) + (igp?.shared || 0)), 'Normal RAM the graphics borrow when their own runs out (slower)');
    if (g.throttle?.length) fact('LIMITED BY', esc(g.throttle.join(', ')), 'Why the card is holding back');
    $('#dp-gpu-facts', sec).innerHTML = f.join('');
    // ring legend: outer ring first, one row per chip
    $('#dp-ring-leg', sec).innerHTML = ads.filter((a) => a.kind !== 'other').slice(0, 2).map((a) => {
      const eng = {};
      for (const [k, v] of Object.entries(a.eng || {})) { const t = engType(k); eng[t] = Math.max(eng[t] || 0, v); }
      return `<div><em>${a.kind === 'card' ? 'CARD' : 'BUILT-IN'}</em>${RING_ORDER.filter((k) => k in eng).map((k) => `<span title="${esc(ENGINE[k][1])}"><i style="background:${ENGC[k]}"></i>${esc(engName(k))} <b>${r0(eng[k])}%</b></span>`).join('')}</div>${ringApps(a)}`;
    }).join('');

    const apps = gpuApps().slice(0, SOLO ? 5 : 10);
    table($('#dp-gpu-apps', sec), [['APP', ''], ['ON', 'Which graphics chip'], ['ENGINES', 'What part of the chip it uses'], ['VRAM', 'Graphics memory it holds'], ['SHARED', 'Normal RAM lent to graphics']],
      apps.map((a) => {
        const engs = Object.entries(a.eng).filter(([, v]) => v >= 0.5).sort((x, y) => y[1] - x[1]).map(([k, v]) => `<i class="dp-eng" data-e="${esc(k)}" title="${esc((ENGINE[k] || ['', ''])[1])}">${esc(engName(k))} ${r0(v)}%</i>`).join('') || '<i class="dim">holding memory only</i>';
        const on = a.kinds.has('card') && a.kinds.has('igpu') ? 'BOTH' : a.kinds.has('card') ? 'CARD' : a.kinds.has('igpu') ? 'BUILT-IN' : '--';
        return `<div class="dt-row"><span title="${esc(what(a.name))}"><b>${esc(a.name)}</b>${a.n > 1 ? ` <em>×${a.n}</em>` : ''}${what(a.name) ? `<small>${esc(what(a.name))}</small>` : ''}</span><span>${on}</span><span class="dp-engs">${engs}</span><span>${fmtB(a.ded)}</span><span>${fmtB(a.shared)}</span></div>`;
      }), S.deep ? 'Nothing is using the graphics right now.' : 'measuring…');
    $('#dp-gpu-hint', sec).textContent = S.deep?.first ? 'measuring (needs two readings)…' : 'each ring is one engine inside the chip';
  }

  const RAMC = ['#00ff6e', '#1de9b6', '#c6ff00', '#64ffda', '#00e5ff', '#b2ff59'];
  let ramCells = [];
  function renderRam() {
    const rs = ramSplit(), m = S.deep?.mem, f = S.facts;
    if (!rs) { $('#dp-ram-facts', sec).innerHTML = '<div class="dim">measuring…</div>'; return; }
    const parts = [
      ...rs.top.map((a, i) => ({ k: `app${i}`, name: a.name, size: a.size, c: RAMC[i], tip: `${a.name}: RAM only this app uses (private working set)${what(a.name) ? ` · ${what(a.name)}` : ''}` })),
      { k: 'rest', name: 'Windows + other apps', size: rs.rest, c: '#0b9b4a', tip: 'Everything else in use: smaller apps, services, shared libraries' },
      { k: 'kern', name: 'Kernel + drivers', size: rs.kernel, c: '#7c4dff', tip: 'Windows\' own memory that can never be paged out (non-paged pool + drivers)' },
      { k: 'comp', name: 'Compressed', size: rs.compressed, c: '#40c4ff', tip: 'Idle memory Windows squeezed to fit more in (instead of writing it to the SSD)' },
      { k: 'mod', name: 'Modified', size: rs.modified, c: '#ffc400', tip: 'Changed data waiting to be saved to the page file before it can be reused' },
      { k: 'stby', name: 'Standby cache', size: rs.standby, c: '#0d5c46', tip: 'Recently used files kept ready. Counts as available: Windows hands it over instantly' },
      { k: 'free', name: 'Free', size: rs.free, c: '#06210f', tip: 'Completely empty, zeroed and ready' },
      { k: 'hw', name: 'Hardware reserved', size: rs.reserved, c: '#ff2d55', tip: 'Set aside for the built-in graphics and firmware: Windows can\'t use it' },
    ].filter((p) => p.size > 0);
    // cell size: about 300-420 squares on the map
    const step = [32, 64, 128, 256].map((x) => x * MB).find((s) => rs.installed / s <= (SOLO ? 260 : 420)) || 256 * MB;
    const cells = [];
    for (const p of parts) { const n = Math.max(p.size > step / 3 ? 1 : 0, Math.round(p.size / step)); for (let i = 0; i < n; i++) cells.push(p); }
    ramCells = cells;
    $('#dp-ram-hint', sec).textContent = `every square = ${fmtB(step)} · ${fmtB(rs.installed)} installed`;
    sec.querySelectorAll('.dp-stick').forEach((el) => el.style.setProperty('--act', clamp(rs.inUse / rs.total, 0.05, 1).toFixed(2)));
    $('#dp-ram-legend', sec).innerHTML = parts.map((p) => `<span title="${esc(p.tip)}"><i style="background:${p.c}"></i>${esc(p.name)} <b>${fmtB(p.size)}</b></span>`).join('');
    const cp = m.commitLimit ? (m.committed / m.commitLimit) * 100 : 0;
    const pf = (S.deep.pagefile || [])[0], pfs = (f?.pagefiles || [])[0];
    const facts = [
      ['IN USE', `${fmtB(rs.inUse)} · ${r0(rs.inUse / rs.total * 100)}%`, 'Task Manager\'s "In use"'],
      ['AVAILABLE', fmtB(rs.avail), 'Free + standby cache: what new apps can have right away'],
      ['COMMITTED', `${fmtB(m.committed)} / ${fmtB(m.commitLimit)}<span class="dt-bar ${cp > 85 ? 'hot' : ''}"><i style="width:${cp.toFixed(1)}%"></i></span>`, 'Memory apps were promised (RAM + page file). If this fills up, apps crash or refuse to open'],
      ['PAGE FILE', pfs && pf?.pct != null ? `${fmtN(pfs.sizeMb * pf.pct / 100)} MB used of ${fmtN(pfs.sizeMb)} MB · ${pf.pct.toFixed(1)}%` : pfs ? `${fmtN(pfs.sizeMb)} MB` : '--', 'Overflow space on the SSD for memory nobody is touching (used now, of its current size)'],
      ['HARD FAULTS', `${fmtN(m.hardFaults)}/s`, 'Times per second Windows had to fetch memory back from the SSD. Above a few hundred = RAM is too full'],
      ['SOFT FAULTS', `${fmtN(m.faults)}/s`, 'Memory found somewhere else in RAM: cheap and normal'],
      ['CACHE LIFE', m.standbyLife ? `${fmtN(m.standbyLife / 60)} min` : '--', 'How long cached files stay in standby before being thrown out. Short = memory pressure'],
      ['PAGED POOL', fmtB(m.pagedPool), 'Windows\' own memory that can be moved to the SSD'],
      ['NON-PAGED', fmtB(m.nonPagedPool), 'Windows + driver memory that must stay in RAM. Growing for hours = a leaky driver'],
      ['HANDLES', fmtN(S.deep.handles), 'Open files, keys and objects across all apps'],
    ];
    $('#dp-ram-facts', sec).innerHTML = facts.map(([k, v, tip]) => `<div title="${esc(tip)}"><em>${k}</em><b>${v}</b></div>`).join('');
    const max = rs.apps[0]?.ws || 1;
    table($('#dp-ram-apps', sec), [['APP', ''], ['PRIVATE', 'RAM only this app uses (what Task Manager shows)'], ['SHARED', 'RAM it shares with other apps (libraries, fonts)'], ['COMMITTED', 'Memory promised to it, including what sits in the page file'], ['FAULTS/S', 'How often it reaches for memory that isn\'t at hand'], ['THREADS', 'Things it is doing at once']],
      rs.apps.slice(0, SOLO ? 6 : 14).map((a) => `<div class="dt-row"><span title="${esc(what(a.name))}"><b>${esc(a.name)}</b>${a.n > 1 ? ` <em>×${a.n}</em>` : ''}${what(a.name) ? `<small>${esc(what(a.name))}</small>` : ''}</span><span>${fmtB(a.priv)}${bar(a.priv / max * 100)}</span><span>${fmtB(Math.max(0, a.ws - a.priv))}</span><span>${fmtB(a.commit)}</span><span>${fmtN(a.faults)}</span><span>${fmtN(a.th)}</span></div>`), 'measuring…');
  }


  // ---- RAM stick drawn like the real module (maker + part number come from the laptop's own scan) ----
  // Known makers get their look (PCB colour, label sticker, chip brand, heat spreader); anything else gets a clean generic SO-DIMM.
  // What each maker's modules look like is partly inferred from the spec (rank/chip count), not from a photo of that exact part.
  const STICK_LOOKS = [
    { re: /crucial|micron|^ct\d/i, pcb: '#1b6a38', label: '#e9eef0', ink: '#1a1f22', word: 'crucial', accent: '#e8641b', chip: 'MICRON' },
    { re: /a-?data|^ao1|xpg/i, pcb: '#1d6a3a', label: '#f2f4f5', ink: '#0b2a6b', word: 'ADATA', accent: '#d41f2a', chip: '' },
    { re: /samsung|^m4\d\d/i, pcb: '#1a6636', label: '#f2f4f5', ink: '#11308a', word: 'SAMSUNG', accent: '#11308a', chip: 'SAMSUNG' },
    { re: /hynix|^hma|^hmc/i, pcb: '#1b6a38', label: '#f2f4f5', ink: '#c8102e', word: 'SK hynix', accent: '#c8102e', chip: 'SK hynix' },
    { re: /kingston|^kv|^kf|^hx/i, pcb: '#1b3a2a', label: '#15191c', ink: '#e8e8e8', word: 'Kingston', accent: '#d41f2a', chip: '' },
    { re: /corsair|^cm[sw]x/i, pcb: '#0e1112', label: '#f5c400', ink: '#0e1112', word: 'CORSAIR', accent: '#f5c400', chip: '', spreader: '#262b2e' },
    { re: /g\.?skill|^f4-/i, pcb: '#0e1112', label: '#c8102e', ink: '#ffffff', word: 'G.SKILL', accent: '#c8102e', chip: '', spreader: '#2a2d30' },
    { re: /patriot|^psd/i, pcb: '#1b6a38', label: '#f2f4f5', ink: '#c8102e', word: 'Patriot', accent: '#c8102e', chip: '' },
    { re: /team|^ted|^tf/i, pcb: '#1b6a38', label: '#f2f4f5', ink: '#d41f2a', word: 'TEAMGROUP', accent: '#d41f2a', chip: '' },
  ];
  const GENERIC_LOOK = { pcb: '#1b6a38', label: '#e9eef0', ink: '#1a1f22', word: '', accent: '#7ee8a8', chip: '' };
  function stickSvg(s, i, TYPE) {
    const hay = `${s.maker || ''} ${s.part || ''}`;
    const L = STICK_LOOKS.find((l) => l.re.test(hay)) || GENERIC_LOOK;
    const gb = Math.round((s.size || 0) / GB), speed = s.conf || s.speed || 0;
    // one rank of x8 chips needs 8 for 16 GB and up; an 8 GB single-rank stick of x16 chips has 4
    const n = gb >= 16 ? 8 : 4;
    const cw = n === 8 ? 29 : 34, gap = n === 8 ? 4 : 10, span = n * cw + (n - 1) * gap, x0 = n === 8 ? 24 : 288 - span;
    const id = `st${i}`;
    let chips = '';
    for (let k = 0; k < n; k++) {
      const cx = x0 + k * (cw + gap);
      chips += `<g><rect x="${cx}" y="16" width="${cw}" height="46" rx="2" fill="#14171a" stroke="#2c3338" stroke-width=".8"/><rect class="act" x="${cx}" y="16" width="${cw}" height="46" rx="2" fill="#00ff6e" style="animation-delay:${(k % 4) * 0.45}s"/><rect x="${cx + 3}" y="19" width="${cw - 6}" height="1.2" fill="#ffffff" opacity=".12"/>${L.chip ? `<text x="${cx + cw / 2}" y="44" font-size="4.4" fill="#b8bfc4" opacity=".75" text-anchor="middle" font-family="monospace">${esc(L.chip)}</text>` : ''}<rect x="${cx + 5}" y="50" width="${cw - 10}" height="1" fill="#b8bfc4" opacity=".25"/><rect x="${cx + 5}" y="53" width="${(cw - 10) * 0.6}" height="1" fill="#b8bfc4" opacity=".2"/></g>`;
    }
    const spread = L.spreader ? `<rect x="10" y="10" width="280" height="64" rx="5" fill="url(#${id}h)" stroke="#555d63" stroke-width=".8"/><path d="M18 24H282M18 34H282M18 44H282" stroke="#fff" opacity=".07"/><text x="150" y="48" text-anchor="middle" font-size="15" font-weight="700" letter-spacing="3" fill="${L.accent}" font-family="sans-serif">${esc(L.word)}</text>` : '';
    // gold contacts with the DDR4 key notch (a little left of centre) and the two clip cut-outs at the short ends
    let pins = '';
    for (let px = 8; px < 292; px += 2.2) { if (px > 100 && px < 108) continue; pins += `<rect x="${px.toFixed(1)}" y="117" width="1.3" height="12" fill="url(#${id}g)"/>`; }
    const label = L.spreader ? '' : `<rect x="20" y="70" width="260" height="38" rx="2.5" fill="${L.label}"/><rect x="20" y="70" width="5" height="38" rx="1" fill="${L.accent}"/><text x="32" y="83" font-size="10.5" font-weight="700" fill="${L.ink}" font-family="sans-serif" letter-spacing=".5">${esc(L.word || s.maker || 'MEMORY')}</text><text x="32" y="94" font-size="7.4" fill="#2a3036" font-family="monospace">${esc((s.part || '').slice(0, 24))}</text><text x="32" y="103.5" font-size="6.2" fill="#4a535a" font-family="monospace">${gb}GB · ${speed ? `PC4-${speed * 8} ` : ''}${TYPE[s.type] || 'DDR4'}-${speed || ''}</text><g fill="#222" opacity=".85">${Array.from({ length: 22 }, (_, b) => `<rect x="${222 + b * 2.4}" y="76" width="${b % 3 ? 1.2 : 0.7}" height="14"/>`).join('')}</g>`;
    return `<svg class="dp-pcb" viewBox="0 0 300 134" role="img" aria-label="${esc(`${s.maker || ''} ${s.part || ''} memory module`)}">
      <defs><linearGradient id="${id}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${L.pcb}"/><stop offset="1" stop-color="${L.pcb}" stop-opacity=".78"/></linearGradient>
      <linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2d675"/><stop offset=".6" stop-color="#c9a227"/><stop offset="1" stop-color="#8a6a12"/></linearGradient>
      <linearGradient id="${id}h" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${L.spreader || '#333'}"/><stop offset=".5" stop-color="#3b4247"/><stop offset="1" stop-color="${L.spreader || '#333'}"/></linearGradient></defs>
      <path d="M6 2H294Q298 2 298 6V124H2V6Q2 2 6 2Z" fill="url(#${id}p)" stroke="#000" stroke-opacity=".5" stroke-width="1"/>
      <path d="M6 3H294" stroke="#fff" stroke-opacity=".18"/>
      <circle cx="2" cy="62" r="6" class="dp-cut"/><circle cx="298" cy="62" r="6" class="dp-cut"/>
      ${L.spreader ? '' : '<rect x="12" y="18" width="7" height="5" fill="#101417"/><rect x="12" y="27" width="3" height="2" fill="#c9c9c9" opacity=".6"/><rect x="16" y="27" width="3" height="2" fill="#c9c9c9" opacity=".6"/>'}
      ${chips}${spread}${label}${pins}
    </svg>`;
  }

  function renderStatic() {
    const f = S.facts;
    if (!f) return;
    const TYPE = { 20: 'DDR', 21: 'DDR2', 24: 'DDR3', 26: 'DDR4', 34: 'DDR5', 35: 'LPDDR5', 30: 'LPDDR4', 29: 'LPDDR3' };
    const sticks = f.sticks || [];
    const sizes = sticks.map((s) => s.size);
    const mixed = sticks.length === 2 && sizes[0] !== sizes[1];
    let chan = '';
    if (sticks.length >= 2) chan = mixed ? `Flex mode: the first ${fmtB(Math.min(...sizes) * 2)} run dual-channel (fast), the last ${fmtB(Math.abs(sizes[0] - sizes[1]))} single-channel` : 'Dual-channel: both sticks work side by side for double the bandwidth';
    else if (sticks.length === 1) chan = 'Single-channel: a second matching stick would roughly double memory bandwidth (helps built-in graphics a lot)';
    $('#dp-sticks', sec).innerHTML = sticks.map((s, i) => `<div class="dp-stick" style="--i:${i}">${stickSvg(s, i, TYPE)}<b>${fmtB(s.size)} ${TYPE[s.type] || ''}-${s.conf || s.speed}</b><span>${esc(s.maker)} · ${esc(s.part)}</span><em>${esc(s.slot)}${s.volt ? ` · ${(s.volt / 1000).toFixed(2)} V` : ''}</em></div>`).join('')
      + (chan ? `<div class="dp-chan">${esc(chan)}${f.slots ? ` · ${sticks.length} of ${f.slots} slots used` : ''}${f.maxRam ? ` · board takes up to ${fmtB(f.maxRam)}` : ''}</div>` : '');
  }

  function renderCpu() {
    const p = S.perf, x = S.deep?.cpu, sy = S.deep?.sys, t = tel(), fc = S.facts?.cpu;
    $('#dp-cpu-hint', sec).textContent = fc ? `${fc.name.replace(/\(R\)|\(TM\)|CPU|\d+th Gen/gi, '').replace(/\s+/g, ' ').trim()} · ${fc.cores} cores · ${fc.threads} threads` : (p ? `${p.cores?.length || '?'} threads` : '--');
    const ghz = x?.freq && x.perfPct ? (x.freq * x.perfPct / 100 / 1000) : null;
    const facts = [
      ['SPEED NOW', ghz ? `${ghz.toFixed(2)} GHz${x.perfPct > 100 ? ' · TURBO' : ''}` : '--', 'Actual clock right now (base clock × performance %). Above base = turbo boost'],
      ['POWER', t.cpu?.power != null ? `${r0(t.cpu.power)} W` : '--', 'Watts the processor pulls: all of it ends up as heat'],
      ['TEMP', t.cpu?.temp != null ? `${t.cpu.temp}°C` : '--', 'Up to ~95°C is allowed for this chip; 100°C is its hard limit'],
      ['WAITING', sy?.queue != null ? `${r0(sy.queue)} threads` : '--', 'Threads waiting for a free core. Over ~2 per core = the processor can\'t keep up'],
      ['SWITCHES', sy?.ctx != null ? `${fmtN(sy.ctx)}/s` : '--', 'How often a core swaps from one task to another'],
      ['SYSTEM CALLS', sy?.syscalls != null ? `${fmtN(sy.syscalls)}/s` : '--', 'Requests apps make to Windows every second'],
      ['INTERRUPTS', x?.intrPerSec != null ? `${fmtN(x.intrPerSec)}/s` : '--', 'Hardware tapping the processor on the shoulder (mouse, network, audio, USB)'],
      ['DRIVER TIME', x?.dpc != null ? `${(x.dpc + (x.intr || 0)).toFixed(1)}%` : '--', 'Time spent in drivers. Over ~5% can cause audio crackle or stutter (DPC latency)'],
      ['PROCESSES', fmtN(sy?.processes), 'Programs running, including background ones'],
      ['THREADS', fmtN(sy?.threads), 'All the separate jobs those programs are juggling'],
      ['UP FOR', sy?.upSec ? `${Math.floor(sy.upSec / 86400)}d ${Math.floor(sy.upSec % 86400 / 3600)}h ${Math.floor(sy.upSec % 3600 / 60)}m` : '--', 'Since the last real restart (Fast Startup shutdowns don\'t count)'],
    ];
    $('#dp-cpu-facts', sec).innerHTML = facts.map(([k, v, tip]) => `<div title="${esc(tip)}"><em>${k}</em><b>${v}</b></div>`).join('');
    const top = groupBy(procList(), ['cpu', 'mem']).filter((a) => !/^(system idle process|idle)$/i.test(a.name)).sort((a, b) => b.cpu - a.cpu).slice(0, SOLO ? 4 : 8);
    table($('#dp-cpu-apps', sec), [['APP', ''], ['CPU', 'Share of the whole processor'], ['RAM', 'Memory it uses']],
      top.map((a) => `<div class="dt-row"><span title="${esc(what(a.name))}"><b>${esc(a.name)}</b>${a.n > 1 ? ` <em>×${a.n}</em>` : ''}${what(a.name) ? `<small>${esc(what(a.name))}</small>` : ''}</span><span>${a.cpu.toFixed(1)}%${bar(a.cpu)}</span><span>${fmtB(a.mem)}</span></div>`), 'reading…');
  }

  function renderDisks() {
    const d = S.deep;
    if (!d?.disks) return;
    $('#dp-disks', sec).innerHTML = d.disks.map((k) => `<div class="dp-drive"><b>${esc(k.name.replace(/^\d+\s*/, '').toUpperCase() || k.name)}</b>${bar(d.first ? 0 : k.busy || 0, (k.busy || 0) > 80 ? 'hot' : '')}<span>${d.first ? 'measuring…' : `${r0(k.busy)}% busy · read ${fmtRate(k.read)} · write ${fmtRate(k.write)}${k.lat ? ` · ${(k.lat * 1000).toFixed(1)} ms per request` : ''}`}</span></div>`).join('');
    const io = groupBy(d.ioProcs, ['io']).sort((a, b) => b.io - a.io).slice(0, SOLO ? 3 : 6);
    table($('#dp-io-apps', sec), [['APP', ''], ['DISK + NETWORK', 'Bytes it reads and writes per second (files and network together)']],
      io.map((a) => `<div class="dt-row"><span title="${esc(what(a.name))}"><b>${esc(a.name)}</b>${what(a.name) ? `<small>${esc(what(a.name))}</small>` : ''}</span><span>${fmtRate(a.io)}</span></div>`), d.first ? 'measuring…' : 'Nothing is reading or writing much.');
  }

  // ---------------- WHAT CHANGED log ----------------
  const seenLog = { causes: '', rpm: null, rpmT: 0, gpuApp: '', ramHi: false, hot: false, thr: '' };
  function addLog(kind, text) {
    S.log.unshift({ t: Date.now(), kind, text });
    S.log = S.log.filter((l) => Date.now() - l.t < 30 * 60e3).slice(0, 80);
    const el = $('#dp-log', sec);
    el.innerHTML = S.log.slice(0, SOLO ? 12 : 40).map((l, i) => `<div class="dp-le${i === 0 ? ' new' : ''}" data-k="${l.kind}"><time>${hm(l.t)}</time><span>${esc(l.text)}</span></div>`).join('');
  }
  function logChanges(list) {
    const t = tel(), now = Date.now();
    const rpm = Math.max(t.cpu?.fanRpm || 0, t.gpuFanRpm || 0);
    if (seenLog.rpm == null) { seenLog.rpm = rpm; seenLog.rpmT = now; }
    else if (Math.abs(rpm - seenLog.rpm) >= 1200) {
      const up = rpm > seenLog.rpm;
      addLog('fan', `Fans ${up ? 'ramped up' : 'slowed down'} ${fmtN(seenLog.rpm)} → ${fmtN(rpm)} rpm${up && list[0] ? ` · ${list[0].t.toLowerCase()}` : ''} (CPU ${r0(t.cpu?.temp)}°C · GPU ${r0(t.gpuTemp)}°C)`);
      seenLog.rpm = rpm; seenLog.rpmT = now;
    }
    const top = list[0]?.t || '';
    if (top && top !== seenLog.causes && list[0].s >= 15) addLog(list[0].k, `Main reason now: ${top.toLowerCase()}`);
    seenLog.causes = top;
    const ga = gpuApps().filter((a) => a.card3d >= 20).sort((a, b) => b.card3d - a.card3d)[0];
    const gname = ga?.name || '';
    if (gname && gname !== seenLog.gpuApp) addLog('gpu', `${gname} took over the graphics card (${r0(ga.card3d)}% 3D)`);
    if (gname || (S.deep && !S.deep.first)) seenLog.gpuApp = gname;
    const hot = (t.cpu?.temp || 0) >= 90 || (t.gpuTemp || 0) >= 85;
    if (hot !== seenLog.hot) { addLog('hot', hot ? `Hot: CPU ${r0(t.cpu?.temp)}°C · GPU ${r0(t.gpuTemp)}°C` : 'Back under the hot line'); seenLog.hot = hot; }
    const thr = (t.gpu?.throttle || []).join(', ');
    if (thr !== seenLog.thr) { if (thr) addLog('hot', `Graphics card started holding back (${thr})`); else if (seenLog.thr) addLog('gpu', 'Graphics card is back to full speed'); seenLog.thr = thr; }
    const rs = ramSplit();
    if (rs) { const hi = rs.inUse / rs.total >= 0.85; if (hi !== seenLog.ramHi) { addLog('ram', hi ? `RAM passed 85% (${rs.apps[0]?.name || '?'} is the biggest at ${fmtB(rs.apps[0]?.priv)})` : 'RAM back under 85%'); seenLog.ramHi = hi; } }
  }

  // ---------------- ticker: one surprising true fact at a time ----------------
  let tickN = 0;
  function tickerLine() {
    const d = S.deep, f = S.facts, t = tel(), p = S.perf;
    const L = [];
    if (d?.sys?.ctx) L.push(`your processor switched tasks ${fmtN(d.sys.ctx)} times in the last second`);
    if (d?.sys?.syscalls) L.push(`apps asked Windows for something ${fmtN(d.sys.syscalls)} times this second`);
    if (d?.compressed) L.push(`Windows is quietly squeezing ${fmtB(d.compressed)} of idle RAM so it doesn't have to touch the SSD`);
    if (d?.mem?.standbyNormal) L.push(`${fmtB((d.mem.standbyNormal || 0) + (d.mem.standbyReserve || 0) + (d.mem.standbyCore || 0))} of recently used files are parked in RAM, ready to open instantly`);
    if (f?.sticks?.length) L.push(`inside: ${f.sticks.map((s) => `${fmtB(s.size)} ${s.maker.split(' ')[0]}`).join(' + ')} at ${f.sticks[0].conf || f.sticks[0].speed} MT/s`);
    if (t.cpu?.fanRpm) L.push(`the CPU fan is turning ${fmtN(t.cpu.fanRpm / 60)} times a second`);
    if (t.gpu?.power && t.cpu?.power) L.push(`the chips are turning ${r0(t.gpu.power + t.cpu.power)} W into heat: about ${r0((t.gpu.power + t.cpu.power) / 6)} phone chargers' worth`);
    if (d?.sys?.threads) L.push(`${fmtN(d.sys.threads)} threads across ${fmtN(d.sys.processes)} processes, all sharing ${p?.cores?.length || '?'} hardware threads`);
    if (d?.handles) L.push(`${fmtN(d.handles)} open handles: files, registry keys, events, windows`);
    if (d?.cpu?.intrPerSec) L.push(`hardware interrupted the processor ${fmtN(d.cpu.intrPerSec)} times this second`);
    const vs = (f?.gpus || []).find((g) => g.hz > 1);
    if (vs) L.push(`${vs.name.replace(/\(R\)|\(TM\)/g, '')} is driving ${vs.res} at ${vs.hz} Hz`);
    if (!L.length) return 'DEEP SCAN // reading the counters…';
    return `DEEP SCAN // ${L[tickN++ % L.length]}`;
  }
  setInterval(() => { if (visible()) { const el = $('#dp-ticker', sec); el.textContent = tickerLine(); el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); } }, 6000);

  function renderAll() {
    routeCheck();
    try { renderVerdict(); } catch (e) { console.error('deep verdict', e); }
    try { renderNoise(); } catch (e) { console.error(e); }
    try { renderGpu(); } catch (e) { console.error('deep gpu', e); }
    try { renderRam(); } catch (e) { console.error('deep ram', e); }
    try { renderCpu(); } catch (e) { console.error('deep cpu', e); }
    try { renderDisks(); } catch (e) { console.error('deep disk', e); }
    kick();
  }

  // ================= ANIMATION =================
  const cv = {};
  function fit(id) {
    const c = $(`#${id}`, sec);
    if (!c) return null;
    const r = c.parentElement.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(10, Math.round(r.width * dpr)), h = Math.max(10, Math.round(r.height * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return { c, x: c.getContext('2d'), w, h, dpr };
  }
  const css = getComputedStyle(document.documentElement);
  const G = (css.getPropertyValue('--g') || '#00ff6e').trim();
  function tempColor(tc, a = 1) {
    // green under 60, amber around 80, red from 92
    const k = clamp(((tc ?? 40) - 55) / 37, 0, 1);
    const r = Math.round(k < 0.5 ? k * 2 * 255 : 255), g = Math.round(k < 0.5 ? 255 : 255 - (k - 0.5) * 2 * 210), b = Math.round(110 * (1 - k));
    return `rgba(${r},${g},${b},${a})`;
  }

  // ---- shared canvas helpers ----
  const FONT = '"Share Tech Mono", monospace';
  const ease = (cur, target, dt, k = 3) => (cur == null ? target : cur + (target - cur) * (dt ? 1 - Math.exp(-dt * k) : 1));
  const hexA = (hex, a) => { const n = parseInt(String(hex).replace('#', ''), 16) || 0; return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
  function blob(x, px, py, r, col) { // soft additive glow
    if (!(r > 0.5)) return;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, col(1)); g.addColorStop(0.45, col(0.35)); g.addColorStop(1, col(0));
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }

  // ---- HEAT FLOW: top view of the laptop's insides ----
  // Everything that moves is driven by the real readings: pipe heat by watts + temperature, fan spin and gauge by rpm.
  const parts = [];
  const heatS = {}; // smoothed readings, so the picture eases instead of jumping
  let fanAng = [0, 0], lastF = 0, flowPh = 0, heatG = null;
  function heatGeom(w, h, dpr) {
    const key = `${w}x${h}`;
    if (heatG && heatG.key === key) return heatG;
    const pad = 12 * dpr, bx = pad, by = pad, bw = w - pad * 2, bh = h - pad * 2;
    const fr = Math.max(14 * dpr, Math.min(bh * 0.19, bw * 0.1));
    const finH = fr * 1.1, fy = by + 14 * dpr + finH + fr * 0.95;
    const fans = [{ x: bx + bw * 0.18, y: fy, lbl: 'CPU FAN', finH }, { x: bx + bw * 0.82, y: fy, lbl: 'GPU FAN', finH }];
    const s0 = Math.min(bw * 0.13, bh * 0.17);
    const cy = Math.max(fy + fr * 1.2 + 34 * dpr + s0 / 2, by + bh * 0.66), cyy = Math.min(cy, by + bh - s0 - 38 * dpr);
    const chips = [{ x: bx + bw * 0.36, y: cyy, s: s0, lbl: 'CPU', fan: 0 }, { x: bx + bw * 0.66, y: cyy, s: s0 * 1.15, lbl: 'GPU', fan: 1 }];
    // every chip feeds its own fan (thick pipe) and the other fan (thin shared pipe)
    const pipes = [];
    for (const [ci, c] of chips.entries()) for (const [fi, f] of fans.entries()) {
      const own = fi === c.fan;
      pipes.push({ ci, fi, own, wd: (own ? 5 : 3) * dpr, p: [c.x, c.y - c.s * 0.35, (c.x + f.x) / 2 + (own ? 0 : (ci ? -1 : 1) * bw * 0.04), c.y - bh * (own ? 0.3 : 0.4), f.x, f.y] });
    }
    heatG = { key, w, h, dpr, bx, by, bw, bh, fr, fans, chips, pipes, layer: null };
    return heatG;
  }
  function heatStatic(G) {
    const { w, h, dpr, bx, by, bw, bh, fr, fans } = G;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    // blueprint grid
    x.strokeStyle = 'rgba(0,255,110,.05)'; x.lineWidth = 1;
    const gs = 16 * dpr;
    x.beginPath();
    for (let gx = bx + gs; gx < bx + bw; gx += gs) { x.moveTo(gx, by); x.lineTo(gx, by + bh); }
    for (let gy = by + gs; gy < by + bh; gy += gs) { x.moveTo(bx, gy); x.lineTo(bx + bw, gy); }
    x.stroke();
    // chassis, neon edge
    x.save();
    x.shadowColor = 'rgba(0,255,110,.7)'; x.shadowBlur = 12 * dpr;
    x.strokeStyle = 'rgba(0,255,110,.6)'; x.lineWidth = 1.4 * dpr;
    x.beginPath(); x.roundRect(bx, by, bw, bh, 14 * dpr); x.stroke();
    x.restore();
    // vents along the back edge
    x.fillStyle = 'rgba(0,255,110,.35)';
    const nv = Math.max(10, Math.round(bw / (11 * dpr)));
    for (let i = 0; i < nv; i++) x.fillRect(bx + bw * 0.08 + i * (bw * 0.84 / nv), by - 1 * dpr, 4 * dpr, 4 * dpr);
    // fin stacks above each fan
    for (const f of fans) {
      const top = by + 14 * dpr, bot = f.y - fr * 0.95;
      if (bot - top < 6 * dpr) continue;
      x.strokeStyle = 'rgba(0,255,110,.28)'; x.lineWidth = 1 * dpr;
      x.strokeRect(f.x - fr * 1.05, top, fr * 2.1, bot - top);
      x.beginPath();
      for (let fx = f.x - fr * 1.05 + 4 * dpr; fx < f.x + fr * 1.05; fx += 4 * dpr) { x.moveTo(fx, top); x.lineTo(fx, bot); }
      x.stroke();
    }
    // quiet parts that give it a laptop feel: RAM slots and a drive, labelled
    x.strokeStyle = 'rgba(0,255,110,.16)'; x.fillStyle = 'rgba(0,255,110,.3)'; x.font = `${8 * dpr}px ${FONT}`; x.textAlign = 'left';
    x.setLineDash([3 * dpr, 3 * dpr]);
    x.strokeRect(bx + bw * 0.05, by + bh * 0.87, bw * 0.2, bh * 0.07); x.fillText('RAM', bx + bw * 0.05 + 3 * dpr, by + bh * 0.87 + 10 * dpr);
    x.strokeRect(bx + bw * 0.75, by + bh * 0.87, bw * 0.2, bh * 0.07); x.fillText('SSD', bx + bw * 0.75 + 3 * dpr, by + bh * 0.87 + 10 * dpr);
    x.setLineDash([]);
    return c;
  }
  function drawHeat(dt, now) {
    const F = fit('dp-heat-c'); if (!F) return;
    const { x, w, h, dpr } = F, t = tel();
    const G = heatGeom(w, h, dpr);
    if (G.bw < 80 * dpr || G.bh < 80 * dpr) return; // not laid out yet
    if (!G.layer) G.layer = heatStatic(G);
    x.clearRect(0, 0, w, h);
    x.drawImage(G.layer, 0, 0);
    const sensors = !!(S.tele || S.fed);
    const { fr, fans, chips, pipes } = G;
    // real numbers, smoothed
    const tI = (tc) => clamp(((tc ?? 35) - 40) / 55, 0, 1);
    const cLim = t.cpu?.powerLimit || 65, gLim = t.gpu?.powerLimit || 80;
    const N = heatS;
    const tgt = [
      { tc: t.cpu?.temp, w: t.cpu?.power || 0, lim: cLim, rpm: t.cpu?.fanRpm || 0 },
      { tc: t.gpuTemp, w: t.gpu?.power || 0, lim: gLim, rpm: t.gpuFanRpm || 0 },
    ];
    tgt.forEach((g, i) => {
      N[i] = N[i] || {};
      N[i].tc = ease(N[i].tc, g.tc ?? 35, dt, 2);
      N[i].w = ease(N[i].w, g.w, dt, 2.5);
      N[i].rpm = ease(N[i].rpm, g.rpm, dt, 2);
      N[i].I = clamp(0.6 * clamp(N[i].w / g.lim, 0, 1) + 0.4 * tI(N[i].tc), 0, 1);
      N[i].raw = i ? t.gpuFanRpm : t.cpu?.fanRpm;
      N[i].rawTc = g.tc;
    });
    flowPh += dt * (14 + (N[0].I + N[1].I) * 70 + ((N[0].rpm + N[1].rpm) / 2 / FAN_MAX) * 60) * dpr;

    // heat pipes: dark tube, then the heat itself (colour = chip temp, strength = watts + temp), then flowing dashes
    x.lineCap = 'round'; x.lineJoin = 'round';
    for (const pp of pipes) {
      const c = chips[pp.ci], n = N[pp.ci], p = pp.p, I = n.I * (pp.own ? 1 : 0.55);
      const path = () => { x.beginPath(); x.moveTo(p[0], p[1]); x.quadraticCurveTo(p[2], p[3], p[4], p[5]); };
      path(); x.strokeStyle = 'rgba(0,255,110,.22)'; x.lineWidth = pp.wd + 2 * dpr; x.stroke();
      path(); x.strokeStyle = 'rgba(2,20,10,.95)'; x.lineWidth = pp.wd; x.stroke();
      x.globalCompositeOperation = 'lighter';
      const gr = x.createLinearGradient(p[0], p[1], p[4], p[5]);
      gr.addColorStop(0, tempColor(n.tc, 0.15 + I * 0.8)); gr.addColorStop(1, tempColor(n.tc - 30, 0.08 + I * 0.5));
      path(); x.strokeStyle = gr; x.lineWidth = pp.wd * 0.85; x.stroke();
      if (anim !== 'off') {
        x.setLineDash([4 * dpr, 12 * dpr]); x.lineDashOffset = -flowPh * (pp.own ? 1 : 0.7);
        path(); x.strokeStyle = tempColor(n.tc + 10, 0.1 + I * 0.55); x.lineWidth = pp.wd * 0.4; x.stroke();
        x.setLineDash([]); x.lineDashOffset = 0;
      }
      x.globalCompositeOperation = 'source-over';
    }
    // fin stacks warm up with the fan's chip temperature
    for (const [i, f] of fans.entries()) {
      const top = G.by + 14 * dpr, bot = f.y - fr * 0.95;
      if (bot - top < 6 * dpr) continue;
      const n = N[i], g = x.createLinearGradient(0, bot, 0, top);
      g.addColorStop(0, tempColor(n.tc - 8, 0.12 + n.I * 0.42)); g.addColorStop(1, tempColor(n.tc - 25, 0.02 + n.I * 0.12));
      x.globalCompositeOperation = 'lighter'; x.fillStyle = g; x.fillRect(f.x - fr * 1.05, top, fr * 2.1, bot - top); x.globalCompositeOperation = 'source-over';
    }
    // heat orbs ride the pipes: more watts = more orbs
    if (anim !== 'off' && dt) {
      chips.forEach((c, ci) => {
        const mine = pipes.filter((p) => p.ci === ci), n = N[ci], rate = (0.5 + n.w) * dt * 0.55;
        for (let k = 0; k < rate || Math.random() < rate - k; k++) {
          if (k > 14) break;
          const pp = Math.random() < 0.7 ? mine.find((p) => p.own) : mine.find((p) => !p.own);
          parts.push({ type: 'heat', pp, u: 0, sp: 0.3 + Math.random() * 0.3, ci });
          if (parts.length > 420) parts.shift();
        }
      });
    }
    // steady air out of the vents, as many streaks as the fan is fast (not only when an orb arrives)
    if (anim !== 'off' && dt) fans.forEach((f, i) => { const k = (N[i].rpm / 1000) * dt * 2.2; for (let q = 0; q < k || Math.random() < k - q; q++) { if (q > 6) break; airOut(i, G, N); } });
    // chips: halo (size = watts, colour = temperature), watt ring, die
    for (const [ci, c] of chips.entries()) {
      const n = N[ci], I = n.I;
      const pulse = sensors && anim !== 'off' ? 0.5 + 0.5 * Math.sin(now / (520 - I * 360)) : 0.5;
      x.globalCompositeOperation = 'lighter';
      blob(x, c.x, c.y, c.s * (0.9 + I * 2.3) * (1 + pulse * 0.08 * I), (a) => tempColor(n.tc, a * (0.18 + I * 0.7)));
      x.globalCompositeOperation = 'source-over';
      // heat shimmer: wavy lines rising off the chip, taller and hotter with load
      if (anim !== 'off' && I > 0.25) {
        x.save(); x.globalCompositeOperation = 'lighter'; x.lineWidth = 1.2 * dpr; x.lineCap = 'round';
        for (let q = -1; q <= 1; q++) {
          x.strokeStyle = tempColor(n.tc, 0.1 + I * 0.28); x.beginPath();
          for (let yy = 0; yy < c.s * (0.5 + I * 0.9); yy += 3 * dpr) { const xx = c.x + q * c.s * 0.28 + Math.sin(now / 260 + yy / (6 * dpr) + q * 2) * 2.2 * dpr * I; if (yy) x.lineTo(xx, c.y - c.s / 2 - yy); else x.moveTo(xx, c.y - c.s / 2); }
          x.stroke();
        }
        x.restore();
      }
      // watt ring
      x.lineCap = 'round';
      x.strokeStyle = 'rgba(0,255,110,.12)'; x.lineWidth = 2.5 * dpr; x.beginPath(); x.arc(c.x, c.y, c.s * 0.82, 0, Math.PI * 2); x.stroke();
      const frac = clamp(n.w / tgt[ci].lim, 0, 1);
      if (frac > 0.005) { x.strokeStyle = tempColor(n.tc, 0.95); x.lineWidth = 2.5 * dpr; x.beginPath(); x.arc(c.x, c.y, c.s * 0.82, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); x.stroke(); }
      // package + die
      x.fillStyle = '#021a0c'; x.strokeStyle = tempColor(n.tc, 0.95); x.lineWidth = 1.5 * dpr;
      x.beginPath(); x.roundRect(c.x - c.s / 2, c.y - c.s / 2, c.s, c.s, 3 * dpr); x.fill(); x.stroke();
      const d = c.s * 0.52;
      x.fillStyle = tempColor(n.tc, 0.16 + I * 0.5 + pulse * 0.12 * I); x.fillRect(c.x - d / 2, c.y - d / 2, d, d);
      x.strokeStyle = tempColor(n.tc, 0.4); x.lineWidth = 1;
      x.beginPath();
      for (let i = 1; i < 4; i++) { const o = -d / 2 + d * i / 4; x.moveTo(c.x + o, c.y - d / 2); x.lineTo(c.x + o, c.y + d / 2); x.moveTo(c.x - d / 2, c.y + o); x.lineTo(c.x + d / 2, c.y + o); }
      x.stroke();
      // pins
      x.strokeStyle = tempColor(n.tc, 0.45); x.beginPath();
      for (let i = 0; i < 6; i++) { const o = -c.s / 2 + c.s * (i + 0.5) / 6; x.moveTo(c.x + o, c.y - c.s / 2); x.lineTo(c.x + o, c.y - c.s / 2 - 3 * dpr); x.moveTo(c.x + o, c.y + c.s / 2); x.lineTo(c.x + o, c.y + c.s / 2 + 3 * dpr); }
      x.stroke();
      const fs = Math.max(10, 11 * dpr / 1);
      x.textAlign = 'center'; x.font = `${fs}px ${FONT}`;
      x.fillStyle = 'rgba(235,255,240,.95)'; x.fillText(`${c.lbl} ${n.rawTc != null ? `${Math.round(n.rawTc)}°C` : '--'}`, c.x, c.y + c.s / 2 + 15 * dpr);
      x.fillStyle = 'rgba(200,255,220,.8)'; x.fillText(tgt[ci].w ? `${Math.round(tgt[ci].w)} W` : '-- W', c.x, c.y + c.s / 2 + 28 * dpr);
    }
    // particles
    x.globalCompositeOperation = 'lighter';
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (p.type === 'heat') {
        const n = N[p.pp.ci], spd = 0.35 + (N[p.pp.fi].rpm / FAN_MAX) * 0.9;
        p.u += dt * p.sp * spd;
        if (p.u >= 1) { parts.splice(i, 1); if (anim !== 'off' && N[p.pp.fi].rpm > 600) airOut(p.pp.fi, G, N); continue; }
        const [x0, y0, cx, cy, x1, y1] = p.pp.p, u = p.u, iu = 1 - u;
        const px = iu * iu * x0 + 2 * iu * u * cx + u * u * x1, py = iu * iu * y0 + 2 * iu * u * cy + u * u * y1;
        blob(x, px, py, (3.2 - u * 1.6) * dpr, (a) => tempColor(n.tc - u * 22, a * (0.85 - u * 0.45)));
      } else {
        p.y += p.vy * dt; p.x += p.vx * dt; p.life -= dt * 1.3;
        if (p.life <= 0 || p.y < 2 * dpr) { parts.splice(i, 1); continue; }
        x.strokeStyle = tempColor(p.tc - 12, p.life * 0.55); x.lineWidth = 1.2 * dpr; x.lineCap = 'round';
        x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(p.x - p.vx * 0.04, p.y + p.len); x.stroke();
      }
    }
    x.globalCompositeOperation = 'source-over';
    // fans
    for (const [i, f] of fans.entries()) {
      const n = N[i], spd = n.rpm / 60, frac = clamp(n.rpm / FAN_MAX, 0, 1);
      fanAng[i] += dt * Math.PI * 2 * Math.min(spd / 16, 2.4);
      x.save(); x.translate(f.x, f.y);
      x.fillStyle = 'rgba(2,18,9,.94)'; x.beginPath(); x.arc(0, 0, fr * 1.02, 0, Math.PI * 2); x.fill();
      x.strokeStyle = 'rgba(0,255,110,.4)'; x.lineWidth = 1.2 * dpr; x.beginPath(); x.arc(0, 0, fr * 1.02, 0, Math.PI * 2); x.stroke();
      // rpm gauge
      x.lineCap = 'round';
      x.strokeStyle = 'rgba(0,255,110,.1)'; x.lineWidth = 3 * dpr; x.beginPath(); x.arc(0, 0, fr * 1.2, 0, Math.PI * 2); x.stroke();
      if (frac > 0.004) {
        x.save(); x.shadowColor = tempColor(n.tc, 0.9); x.shadowBlur = 8 * dpr;
        x.strokeStyle = tempColor(n.tc, 0.95); x.beginPath(); x.arc(0, 0, fr * 1.2, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); x.stroke(); x.restore();
      }
      // blades, with ghost copies when it spins fast (motion blur)
      const ghosts = frac > 0.55 ? 3 : frac > 0.3 ? 1 : 0;
      for (let gh = ghosts; gh >= 0; gh--) {
        x.save(); x.rotate(fanAng[i] - gh * 0.13 * (0.5 + frac));
        x.fillStyle = `rgba(0,255,110,${gh ? 0.1 : 0.7 - frac * 0.3})`;
        for (let b = 0; b < 9; b++) {
          x.rotate(Math.PI * 2 / 9); x.beginPath(); x.moveTo(fr * 0.2, 0);
          x.bezierCurveTo(fr * 0.45, fr * 0.3, fr * 0.78, fr * 0.3, fr * 0.92, fr * 0.1);
          x.lineTo(fr * 0.9, -fr * 0.03); x.bezierCurveTo(fr * 0.7, fr * 0.1, fr * 0.42, fr * 0.1, fr * 0.2, -fr * 0.08); x.fill();
        }
        x.restore();
      }
      x.fillStyle = '#021a0c'; x.strokeStyle = G_C; x.lineWidth = 1.2 * dpr; x.beginPath(); x.arc(0, 0, fr * 0.2, 0, Math.PI * 2); x.fill(); x.stroke();
      x.globalCompositeOperation = 'lighter'; blob(x, 0, 0, fr * 0.5, (a) => tempColor(n.tc, a * 0.25 * frac)); x.globalCompositeOperation = 'source-over';
      x.restore();
      x.textAlign = 'center'; x.font = `${Math.max(10, 11 * dpr)}px ${FONT}`;
      x.fillStyle = 'rgba(200,255,220,.9)'; x.fillText(n.raw != null ? `${fmtN(n.raw)} rpm` : '-- rpm', f.x, f.y + fr * 1.2 + 15 * dpr);
      x.fillStyle = 'rgba(0,255,110,.55)'; x.fillText(f.lbl, f.x, f.y + fr * 1.2 + 28 * dpr);
    }
    if (!sensors) { x.fillStyle = 'rgba(0,255,110,.55)'; x.textAlign = 'center'; x.font = `${11 * dpr}px ${FONT}`; x.fillText('waiting for sensors…', w / 2, G.by + G.bh * 0.5); }
  }
  const G_C = G;
  function airOut(fi, G, N) { // a streak leaves through the vents above the fan, faster with rpm
    const f = G.fans[fi], n = N[fi];
    if (parts.length > 520 || Math.random() > 0.35 + n.rpm / FAN_MAX) return;
    parts.push({ type: 'air', x: f.x + (Math.random() - 0.5) * G.fr * 1.7, y: G.by + 14 * G.dpr, vx: (Math.random() - 0.5) * 30, vy: -(30 + n.rpm / 50) * G.dpr, len: (4 + n.rpm / 900) * G.dpr, life: 1, tc: n.tc });
  }

  // ---- ENGINE ROOM: one ring per graphics engine, sized by its real load; dots orbiting a ring are the apps using it ----
  const ENGC = { '3d': G, copy: '#c6ff00', videodecode: '#40c4ff', videoencode: '#ff6ec7', compute: '#ffc400' };
  const RING_ORDER = ['3d', 'copy', 'videodecode', 'videoencode', 'compute'];
  const ringS = {};
  // the apps using engine k on chip kind, biggest first (real per-app engine load)
  function appsOn(kind, k, n = 4) {
    return gpuApps().map((a) => ({ name: a.name, v: a.on[kind]?.[k] || 0 })).filter((a) => a.v >= 1).sort((a, b) => b.v - a.v).slice(0, n);
  }
  function drawRings(dt, now) {
    const F = fit('dp-gpu-c'); if (!F) return;
    const { x, w, h, dpr } = F;
    x.clearRect(0, 0, w, h);
    const ads = adapters().filter((a) => a.kind !== 'other').slice(0, 2);
    if (!ads.length) { x.fillStyle = 'rgba(0,255,110,.5)'; x.font = `${11 * dpr}px ${FONT}`; x.textAlign = 'center'; x.fillText(S.deep ? 'no graphics activity' : 'measuring…', w / 2, h / 2); return; }
    const cols = ads.length, R = Math.min(w / cols / 2, h / 2) - 8 * dpr;
    const t = tel();
    ads.forEach((a, ai) => {
      const cx = (w / cols) * (ai + 0.5), cy = h / 2;
      const eng = {};
      for (const [k, v] of Object.entries(a.eng || {})) { const tp = engType(k); eng[tp] = Math.max(eng[tp] || 0, v); }
      const keys = RING_ORDER.filter((k) => k in eng);
      const lw = Math.max(3 * dpr, R * 0.085), step = Math.min(R * 0.17, (R - R * 0.34) / Math.max(1, keys.length - 0.3));
      // faint radar sweep + outer tick marks
      x.strokeStyle = 'rgba(0,255,110,.16)'; x.lineWidth = 1; x.beginPath();
      for (let i = 0; i < 60; i++) { const an = i / 60 * Math.PI * 2, l = i % 5 ? 3 : 6; x.moveTo(cx + Math.cos(an) * (R + 3 * dpr), cy + Math.sin(an) * (R + 3 * dpr)); x.lineTo(cx + Math.cos(an) * (R + (3 + l) * dpr), cy + Math.sin(an) * (R + (3 + l) * dpr)); }
      x.stroke();
      if (anim !== 'off') {
        const sw = (now / 2600) % 1 * Math.PI * 2;
        try { const cg = x.createConicGradient(sw, cx, cy); cg.addColorStop(0, 'rgba(0,255,110,0)'); cg.addColorStop(0.9, 'rgba(0,255,110,0)'); cg.addColorStop(1, 'rgba(0,255,110,.10)'); x.fillStyle = cg; x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2); x.fill(); } catch {}
      }
      let hub = 0;
      keys.forEach((k, i) => {
        const id = `${a.kind}.${k}`, S_ = (ringS[id] = ringS[id] || { v: 0, pk: 0 });
        S_.v = ease(S_.v, clamp(eng[k] || 0, 0, 100) / 100, dt, 4);
        S_.pk = Math.max(S_.v, S_.pk - dt * 0.05);
        const v = S_.v, r = R * 0.98 - i * step, col = ENGC[k] || '#ffc400', a0 = -Math.PI / 2;
        hub = Math.max(hub, v);
        x.lineCap = 'round'; x.lineWidth = lw;
        x.strokeStyle = hexA(col, 0.09); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
        if (v > 0.004) {
          x.save(); x.globalCompositeOperation = 'lighter';
          x.strokeStyle = hexA(col, 0.16 + v * 0.14); x.lineWidth = lw * 2.2; x.beginPath(); x.arc(cx, cy, r, a0, a0 + v * Math.PI * 2); x.stroke(); // glow
          x.restore();
          let stroke = hexA(col, 1);
          try { const cg = x.createConicGradient(a0, cx, cy); cg.addColorStop(0, hexA(col, 0.18)); cg.addColorStop(Math.max(0.01, v), hexA(col, 1)); cg.addColorStop(Math.min(1, v + 0.001), hexA(col, 0)); stroke = cg; } catch {}
          x.strokeStyle = stroke; x.lineWidth = lw; x.beginPath(); x.arc(cx, cy, r, a0, a0 + v * Math.PI * 2); x.stroke();
          const ha = a0 + v * Math.PI * 2; // bright head
          x.globalCompositeOperation = 'lighter'; blob(x, cx + Math.cos(ha) * r, cy + Math.sin(ha) * r, lw * 1.8, (al) => hexA(col, al * 0.9)); x.globalCompositeOperation = 'source-over';
        }
        if (S_.pk > v + 0.02) { const pa = a0 + S_.pk * Math.PI * 2; x.strokeStyle = 'rgba(255,255,255,.6)'; x.lineWidth = 1.2 * dpr; x.beginPath(); x.moveTo(cx + Math.cos(pa) * (r - lw * 0.6), cy + Math.sin(pa) * (r - lw * 0.6)); x.lineTo(cx + Math.cos(pa) * (r + lw * 0.6), cy + Math.sin(pa) * (r + lw * 0.6)); x.stroke(); }
        // dots orbiting the ring = apps using this engine (bigger + faster = more load); one scanner when we have no names
        if (v > 0.01) {
          const who = appsOn(a.kind, k, 3), list = who.length ? who : [{ v: eng[k] }];
          list.forEach((ap, j) => {
            const sp = anim === 'off' ? 0 : (0.25 + ap.v / 100 * 1.8) * (i % 2 ? -1 : 1);
            const ang = a0 + (((now / 1000) * sp + j * 2.1) % (Math.PI * 2));
            const dr = (1.4 + Math.min(2.2, ap.v / 100 * 2.6)) * dpr;
            x.fillStyle = '#fff'; x.beginPath(); x.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, dr, 0, Math.PI * 2); x.fill();
          });
        }
      });
      // hub: real chip load in the middle
      const util = a.kind === 'card' ? (t.gpu?.util ?? a.busy) : a.busy;
      const hr = Math.max(8 * dpr, R * 0.3);
      x.globalCompositeOperation = 'lighter';
      const pulse = anim === 'off' ? 0.5 : 0.5 + 0.5 * Math.sin(now / (700 - hub * 450));
      blob(x, cx, cy, hr * (1.2 + hub * 0.5 + pulse * 0.12 * hub), (al) => hexA(G, al * (0.1 + hub * 0.5)));
      x.globalCompositeOperation = 'source-over';
      x.textAlign = 'center'; x.fillStyle = '#d8ffe6';
      x.font = `${Math.max(11, R * 0.2)}px ${FONT}`; x.fillText(`${Math.round(util || 0)}%`, cx, cy + 2 * dpr);
      x.font = `${Math.max(8, 8.5 * dpr)}px ${FONT}`; x.fillStyle = 'rgba(0,255,110,.7)';
      x.fillText(a.kind === 'card' ? 'CARD' : 'BUILT-IN', cx, cy + 12 * dpr + R * 0.04);
      if (a.kind === 'card' && t.gpu?.power != null) { x.fillStyle = 'rgba(200,255,220,.6)'; x.fillText(`${Math.round(t.gpu.power)} W`, cx, cy + 22 * dpr + R * 0.04); }
    });
  }

  // ---- MEMORY MAP: every square is a slice of RAM ----
  let ramHover = -1, ramGeom = null;
  function drawRam(now) {
    const F = fit('dp-ram-c'); if (!F) return;
    const { x, w, h, dpr } = F;
    x.clearRect(0, 0, w, h);
    const n = ramCells.length;
    if (!n) return;
    // squares as big as fit
    let cols = Math.ceil(Math.sqrt(n * w / h)), rows = Math.ceil(n / cols);
    while (cols * Math.floor(h / (w / cols)) < n && cols < n) { cols++; rows = Math.ceil(n / cols); }
    const s = Math.min(w / cols, h / rows), gap = Math.max(1, s * 0.12);
    ramGeom = { cols, s, dpr };
    for (let i = 0; i < n; i++) {
      const c = ramCells[i], cx = (i % cols) * s, cy = Math.floor(i / cols) * s;
      let a = 0.9;
      if (anim !== 'off') {
        if (c.k === 'stby') a = 0.55 + 0.25 * Math.sin(now / 900 + i * 0.37);
        else if (c.k === 'mod') a = 0.6 + 0.4 * Math.abs(Math.sin(now / 300 + i));
        else if (c.k === 'comp') a = 0.65 + 0.3 * Math.sin(now / 500 + i * 1.7);
        else if (c.k.startsWith('app') && ((i * 7919 + Math.floor(now / 180)) % 97 === 0)) a = 1.4; // a cell "accessed"
      }
      x.globalAlpha = clamp(a, 0, 1);
      x.fillStyle = c.c;
      x.fillRect(cx + gap / 2, cy + gap / 2, s - gap, s - gap);
      if (a > 1 || i === ramHover) { x.globalAlpha = 1; x.strokeStyle = '#fff'; x.lineWidth = 1; x.strokeRect(cx + gap / 2, cy + gap / 2, s - gap, s - gap); }
    }
    x.globalAlpha = 1;
  }
  const ramCv = $('#dp-ram-c', sec), tip = $('#dp-ram-tip', sec);
  ramCv.addEventListener('mousemove', (e) => {
    if (!ramGeom) return;
    const r = ramCv.getBoundingClientRect();
    const px = (e.clientX - r.left) * ramGeom.dpr, py = (e.clientY - r.top) * ramGeom.dpr;
    const col = Math.floor(px / ramGeom.s), row = Math.floor(py / ramGeom.s);
    const i = col < ramGeom.cols ? row * ramGeom.cols + col : -1;
    const c = ramCells[i];
    ramHover = c ? i : -1;
    if (!c) { tip.hidden = true; return; }
    tip.hidden = false;
    tip.innerHTML = `<b>${esc(c.name)}</b> · ${fmtB(c.size)}<br>${esc(c.tip)}`;
    tip.style.left = `${Math.min(e.clientX - r.left + 12, r.width - 240)}px`; tip.style.top = `${e.clientY - r.top + 12}px`;
    if (anim === 'off') drawRam(performance.now());
  });
  ramCv.addEventListener('mouseleave', () => { tip.hidden = true; ramHover = -1; });

  // ---- EVERY THREAD: tiles that fill with load ----
  const coreShow = [];
  function drawCores(dt, now) {
    const F = fit('dp-cpu-c'); if (!F) return;
    const { x, w, h, dpr } = F;
    x.clearRect(0, 0, w, h);
    const cores = S.perf?.cores || [];
    const n = cores.length;
    if (!n) return;
    const cols = n <= 8 ? n : n <= 16 ? 8 : Math.ceil(n / 2), rows = Math.ceil(n / cols);
    const cw = w / cols, ch = h / rows, gap = 4 * dpr;
    for (let i = 0; i < n; i++) {
      coreShow[i] = (coreShow[i] ?? 0) + ((cores[i] || 0) - (coreShow[i] ?? 0)) * Math.min(1, dt * 4); // eased
      const v = clamp(coreShow[i], 0, 100) / 100;
      const cx = (i % cols) * cw + gap / 2, cy = Math.floor(i / cols) * ch + gap / 2, tw = cw - gap, th = ch - gap;
      x.strokeStyle = 'rgba(0,255,110,.28)'; x.lineWidth = 1; x.strokeRect(cx, cy, tw, th);
      const col = v > 0.85 ? '#ff2d55' : v > 0.6 ? '#ffc400' : G;
      const grad = x.createLinearGradient(0, cy + th, 0, cy);
      grad.addColorStop(0, col); grad.addColorStop(1, 'rgba(0,255,110,.15)');
      x.fillStyle = grad; x.globalAlpha = 0.85;
      x.fillRect(cx + 1, cy + th - th * v, tw - 2, th * v);
      x.globalAlpha = 1;
      // a scan line sweeps each busy tile
      if (anim === 'full' && v > 0.05) { const sy = cy + th - ((now / (900 - v * 600) + i * 0.13) % 1) * th * v; x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(cx + 1, sy, tw - 2, 1.2 * dpr); }
      x.fillStyle = 'rgba(200,255,220,.85)'; x.font = `${10 * dpr}px "Share Tech Mono", monospace`; x.textAlign = 'center';
      x.fillText(`${Math.round(cores[i] || 0)}%`, cx + tw / 2, cy + th / 2 + 4 * dpr);
      x.fillStyle = 'rgba(0,255,110,.45)'; x.font = `${8 * dpr}px "Share Tech Mono", monospace`;
      x.fillText(`T${i}`, cx + tw / 2, cy + 10 * dpr);
    }
  }

  // ---- loop: capped frame rate, nothing while it can't be seen ----
  let raf = 0, lastFrame = 0;
  function frame(now) {
    raf = 0;
    if (!visible()) return;
    const fps = anim === 'full' ? 30 : anim === 'low' ? 10 : 0;
    const dt = clamp((now - (lastF || now)) / 1000, 0, 0.25);
    if (fps && now - lastFrame < 1000 / fps - 2) { raf = requestAnimationFrame(frame); return; }
    lastFrame = now; lastF = now;
    try { drawHeat(fps ? dt : 0, now); drawRings(fps ? dt : 0, now); drawRam(now); drawCores(fps ? dt : 1, now); } catch (e) { console.error('deep draw', e); }
    if (fps) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && visible()) raf = requestAnimationFrame(frame); }
  document.addEventListener('visibilitychange', kick);
  window.addEventListener('resize', kick);
  HS.onView?.(() => { if (visible()) { pull(); kick(); } });

  // off-screen tests and other modules: inject a sample (stops live updates) or read the current story
  window.hsDeepScan = {
    feed(s) {
      S.fed = true;
      if (s.tele) { S.tele = s.tele; if (s.hist) S.hist = s.hist; }
      if (s.deep) { S.prevDeep = S.deep; S.deep = s.deep; }
      if (s.perf) S.perf = s.perf;
      if (s.facts) { S.facts = s.facts; renderStatic(); }
      if (s.procs) S.procs = s.procs;
      renderAll();
    },
    live() { S.fed = false; pull(true); },
    causes, state: () => state(), pull: () => pull(true),
  };
  if (SOLO) setTimeout(() => { pull(true); kick(); }, 300);
})();
