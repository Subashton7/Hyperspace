// OPERATIONS: the RIGHT NOW block at the top (one plain sentence, big live tiles with a 60 s sparkline each, and
// WHAT'S USING IT: apps grouped like Task Manager, with close), the plain-English details drawer and the HARDWARE
// drawers (button bar that opens the deep panels; which ones are open is remembered in localStorage 'hs-ops-drawers').
// Reads the samples app.js already collects (HS.data.perf every ~1 s, HS.data.procs every ~3 s), so it adds no
// polling of its own except: memory details every 8 s and network info every 10 s, only while that drawer is open.
// Everything here redraws once a second while OPERATIONS is on screen, and stops while it is hidden or minimised.
(() => {
  const $ = (s) => document.querySelector(s);
  if (!$('#ops-more')) return;
  const call = (n, ...a) => hs.call(n, ...a);
  const GB = 1024 ** 3;
  const gb = (b) => (b == null || isNaN(b) ? '—' : `${(b / GB).toFixed(b >= 10 * GB ? 0 : 1)} GB`);
  const gbNum = (b) => (b / GB).toFixed(1);
  const rate = (b) => {
    if (b == null || isNaN(b)) return '—';
    const bits = b * 8; // network speeds read best in bits, like speed tests and the router box
    if (bits >= 1e9) return `${(bits / 1e9).toFixed(1)} Gbps`;
    if (bits >= 1e6) return `${(bits / 1e6).toFixed(bits >= 1e8 ? 0 : 1)} Mbps`;
    if (bits >= 1e3) return `${Math.round(bits / 1e3)} kbps`;
    return `${Math.round(bits)} bps`;
  };
  const upFor = (s) => { const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60; return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };
  const escH = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fact = (label, value, tip) => `<div title="${escH(tip)}"><span>${escH(label)}</span><b>${escH(value)}</b></div>`;

  // ---------- friendly app names, grouped like Task Manager's "Apps" ----------
  const FRIENDLY = {
    chrome: 'Chrome', msedge: 'Microsoft Edge', msedgewebview2: 'Edge WebView (used inside apps)', firefox: 'Firefox', brave: 'Brave', opera: 'Opera',
    code: 'VS Code', explorer: 'Windows Explorer', svchost: 'Windows services', 'system': 'Windows (system)', registry: 'Windows (registry)',
    'memory compression': 'Windows memory compression', msmpeng: 'Windows Security (antivirus)', mpdefendercoreservice: 'Windows Security (antivirus)',
    searchhost: 'Windows Search', searchindexer: 'Windows Search indexing', dwm: 'Windows desktop graphics', csrss: 'Windows (system)', lsass: 'Windows sign-in',
    'runtimebroker': 'Windows app permissions', 'shellexperiencehost': 'Windows Start / taskbar', startmenuexperiencehost: 'Windows Start menu',
    textinputhost: 'Windows keyboard input', audiodg: 'Windows audio', spoolsv: 'Printing', wudfhost: 'Windows drivers', tiworker: 'Windows Update',
    trustedinstaller: 'Windows Update', mousocoreworker: 'Windows Update', compattelrunner: 'Windows telemetry check', 'sihost': 'Windows shell',
    discord: 'Discord', spotify: 'Spotify', steam: 'Steam', steamwebhelper: 'Steam', epicgameslauncher: 'Epic Games', obs64: 'OBS Studio',
    teams: 'Microsoft Teams', 'ms-teams': 'Microsoft Teams', onedrive: 'OneDrive', outlook: 'Outlook', winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint',
    rekordbox: 'rekordbox', ableton: 'Ableton Live', 'ableton live 12 suite': 'Ableton Live', blender: 'Blender', resolume: 'Resolume', arena: 'Resolume Arena',
    hyperspace: 'HYPERSPACE', hypercore: 'HYPERSPACE', electron: 'HYPERSPACE (dev)', claude: 'Claude', node: 'Node.js', powershell: 'PowerShell', pwsh: 'PowerShell',
    windowsterminal: 'Windows Terminal', conhost: 'Console window', cmd: 'Command prompt', nvcontainer: 'NVIDIA services', nvdisplay: 'NVIDIA display',
    'nvidia overlay': 'NVIDIA overlay', nitrosense: 'NitroSense', vlc: 'VLC', zoom: 'Zoom', slack: 'Slack', notepad: 'Notepad', taskmgr: 'Task Manager',
  };
  const IDLE = /^(system idle process|idle|_total)$/i;
  const friendly = (raw) => {
    const n = String(raw || '').replace(/\.exe$/i, '');
    const k = n.toLowerCase();
    if (FRIENDLY[k]) return FRIENDLY[k];
    if (/^ableton live/.test(k)) return 'Ableton Live';
    return n ? n.charAt(0).toUpperCase() + n.slice(1) : '?';
  };
  function groupApps(list) {
    const m = new Map();
    for (const p of list || []) {
      if (IDLE.test(p.name)) continue;
      const name = friendly(p.name);
      const g = m.get(name) || { name, cpu: 0, mem: 0, gpu: 0, n: 0, exe: p.name, pids: [], exes: new Set() };
      g.cpu += p.cpu || 0; g.mem += p.mem || 0; g.gpu += p.gpu || 0; g.n++;
      g.pids.push(p.pid); g.exes.add(String(p.name || '').replace(/\.exe$/i, '').toLowerCase());
      m.set(name, g);
    }
    return [...m.values()].map((g) => ({ ...g, cpu: Math.min(100, g.cpu), gpu: Math.min(100, g.gpu) }));
  }

  // ---------- small history graphs ----------
  const H = { ram: [], cpu: [], rx: [], tx: [] }, HLEN = 90; // 90 points × 2 s = 3 minutes
  const push = (k, v) => { H[k].push(v); if (H[k].length > HLEN) H[k].shift(); };
  // spark(canvas, [{ data, col, fill?, max? , min? }], points = HLEN)
  function spark(canvas, series, len = HLEN) {
    if (!canvas || !canvas.offsetWidth) return;
    const dpr = devicePixelRatio || 1, w = (canvas.width = canvas.offsetWidth * dpr), h = (canvas.height = canvas.offsetHeight * dpr);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(0,255,110,.08)'; ctx.lineWidth = 1;
    for (const f of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.moveTo(0, h * f); ctx.lineTo(w, h * f); ctx.stroke(); }
    const max = Math.max(1, ...series.flatMap((s) => (s.max ? [s.max] : s.data.filter((v) => v != null))));
    const min = Math.min(...series.map((s) => s.min || 0));
    for (const s of series) {
      const d = s.data.map((v) => (v == null ? min : v)); if (d.length < 2) continue;
      const step = w / (len - 1), off = w - (d.length - 1) * step;
      ctx.beginPath();
      d.forEach((v, i) => { const x = off + i * step, y = h - (Math.max(0, v - min) / Math.max(1, max - min)) * (h - 3) - 1.5; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.strokeStyle = s.col; ctx.lineWidth = 1.5 * dpr; ctx.stroke();
      if (s.fill) {
        ctx.lineTo(w, h); ctx.lineTo(off, h); ctx.closePath();
        const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, s.col + '55'); g.addColorStop(1, s.col + '00');
        ctx.fillStyle = g; ctx.fill();
      }
    }
  }
  const level = (pct, warm, hot) => (pct >= hot ? 'hot' : pct >= warm ? 'warm' : '');

  // ---------- RAM + CPU ----------
  let memX = null, cpuFacts = null, memXAt = 0;
  call('opsCpu').then((c) => { cpuFacts = c; }).catch(() => {});

  function renderSys(p) {
    const total = p.mem.total, used = p.mem.used, free = total - used, pct = (used / total) * 100;
    $('#ops-ram-pct').textContent = `${Math.round(pct)}%`;
    $('#ops-ram-line').textContent = `${gbNum(used)} of ${gbNum(total)} GB used · ${gbNum(free)} GB free`;
    const rl = level(pct, 75, 88);
    $('#ops-ram-bar').style.width = `${pct}%`; $('#ops-ram-bar').className = rl;
    const rw = $('#ops-ram-word'); rw.className = 'om-word ' + rl;
    rw.textContent = pct >= 88 ? 'nearly full' : pct >= 75 ? 'getting full' : pct >= 50 ? 'comfortable' : 'plenty free';
    const f = [fact('In use', gb(used), 'Memory your apps and Windows are using right now.'),
      fact('Free', gb(free), 'Memory ready for anything new you open. Windows also borrows free memory as a file cache and hands it back instantly.')];
    if (memX) {
      f.push(fact('Committed', `${gbNum(memX.committed)} / ${gb(memX.commitLimit)}`, 'Memory apps have asked Windows to promise them (RAM plus the page file on disk). If this reaches the limit, apps can crash or refuse to open.'));
      f.push(fact('Cached', gb(memX.cached), 'Files and apps you used recently, kept in otherwise-free memory so they open faster. Windows throws it away the moment something needs the space, so it counts as free.'));
      f.push(fact('Windows core', gb(memX.pagedPool + memX.nonPagedPool), 'Memory Windows itself and your drivers use (the "paged" and "non-paged pools"). Normally under 2 GB.'));
    }
    f.push(fact('Installed', gb(total), 'All the RAM in this laptop.'));
    $('#ops-ram-facts').innerHTML = f.join('');

    const cpu = p.cpu;
    $('#ops-cpu-pct').textContent = `${Math.round(cpu)}%`;
    const threads = p.cores?.length || cpuFacts?.threads || 0;
    const busyCores = (p.cores || []).filter((c) => c > 50).length;
    $('#ops-cpu-line').textContent = `${busyCores} of ${threads} threads busy${p.temps?.cpu != null ? ` · ${p.temps.cpu}°C` : ''}`;
    const cl = level(cpu, 60, 85);
    $('#ops-cpu-bar').style.width = `${cpu}%`; $('#ops-cpu-bar').className = cl;
    const cw = $('#ops-cpu-word'); cw.className = 'om-word ' + cl;
    cw.textContent = cpu >= 85 ? 'flat out' : cpu >= 60 ? 'working hard' : cpu >= 25 ? 'busy' : 'relaxed';
    const clock = HS.telemetry?.cpu?.clock;
    const base = cpuFacts?.baseMhz;
    const top = (p.cores || []).reduce((m, v) => Math.max(m, v), 0);
    const cf = [
      fact('Speed now', clock ? `${(clock / 1000).toFixed(2)} GHz` : '—', 'How fast the processor is ticking right now. It speeds up (turbo) when busy and slows down to save power and heat when idle. Needs HyperCore.'),
      fact('Base speed', base ? `${(base / 1000).toFixed(2)} GHz` : '—', 'The speed the maker guarantees. Turbo can go above this when the laptop is cool enough.'),
      fact('Cores', cpuFacts?.cores ? `${cpuFacts.cores}` : '—', 'Real processor cores. Each can run its own job.'),
      fact('Threads', `${threads}`, 'Jobs the processor can juggle at once (often 2 per core). Task Manager calls these "logical processors".'),
      fact('Busiest thread', `${Math.round(top)}%`, 'One program that can only use one thread can max out a single thread while the total still looks low.'),
      fact('On for', upFor(p.uptime || cpuFacts?.uptime || 0), 'Time since Windows last fully restarted. A restart now and then clears out leftovers. (Shut down with Fast Startup on does not count as a restart.)'),
      fact('Processes', `${HS.data.procs?.length ?? '—'}`, 'Separate programs and background helpers running. 200 to 350 is normal for Windows.'),
    ];
    $('#ops-cpu-facts').innerHTML = cf.join('');
    spark($('#ops-ram-spark'), [{ data: H.ram, col: rl === 'hot' ? '#ff2d55' : rl === 'warm' ? '#ffc400' : '#00ff6e', fill: true, max: 100 }]);
    spark($('#ops-cpu-spark'), [{ data: H.cpu, col: cl === 'hot' ? '#ff2d55' : cl === 'warm' ? '#ffc400' : '#00ff6e', fill: true, max: 100 }]);
  }

  // ---------- top apps ----------
  let sortBy = 'cpu', appsMany = false, appsFrom = null; // appsFrom: the process sample the list was last drawn from
  try { sortBy = localStorage.getItem('hs-ops-sort') || 'cpu'; } catch {}
  if (!['cpu', 'mem', 'gpu'].includes(sortBy)) sortBy = 'cpu';
  for (const x of $('#ops-apps-sort').children) x.classList.toggle('on', x.dataset.v === sortBy);
  $('#ops-apps-sort').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    sortBy = b.dataset.v;
    try { localStorage.setItem('hs-ops-sort', sortBy); } catch {}
    for (const x of $('#ops-apps-sort').children) x.classList.toggle('on', x === b);
    renderApps();
  });
  // drag the bar under the list to size it; the height is remembered, and a taller list shows more apps
  let appsH = null;
  try { appsH = Number(localStorage.getItem('hs-ops-apps-h')) || null; } catch {}
  function sizeApps(h) {
    appsH = h == null ? null : Math.round(Math.max(40, Math.min(1200, h)));
    const list = $('#ops-apps-list');
    list.style.height = appsH ? `${appsH}px` : '';
    list.style.flex = appsH ? 'none' : '';
    $('#panel-ops-apps').classList.toggle('sized', !!appsH);
  }
  sizeApps(appsH);
  $('#ops-apps-grip').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const grip = e.currentTarget, y = e.clientY, from = $('#ops-apps-list').getBoundingClientRect().height;
    grip.setPointerCapture(e.pointerId);
    const move = (ev) => sizeApps(from + ev.clientY - y);
    const up = () => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      try { if (appsH) localStorage.setItem('hs-ops-apps-h', String(appsH)); } catch {}
      renderApps();
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  $('#ops-apps-grip').addEventListener('dblclick', () => { sizeApps(null); try { localStorage.removeItem('hs-ops-apps-h'); } catch {} renderApps(); });
  $('#ops-apps-more').addEventListener('click', () => {
    appsMany = !appsMany;
    $('#ops-apps-more').textContent = appsMany ? 'SHOW FEWER ▴' : 'SHOW MORE APPS ▾';
    renderApps();
  });
  // ✕ on a row = close that app (all its processes). The confirm happens inside the row (Sure? CLOSE / CANCEL), never
  // a window. procClose asks the app to close like its own X button first; if it is still running after a few seconds
  // (often a "save changes?" question) the row says so and offers FORCE CLOSE (the core's proc.kill). Never offered for
  // HYPERSPACE or Windows' own parts (main.js and the core refuse those too).
  const NO_CLOSE = new Set(['system', 'idle', 'registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'lsaiso', 'svchost', 'dwm', 'fontdrvhost',
    'memory compression', 'msmpeng', 'sihost', 'hypercore', 'hyperspace', 'electron', 'explorer', 'ctfmon', 'taskhostw', 'spoolsv', 'audiodg', 'searchhost',
    'startmenuexperiencehost', 'shellexperiencehost', 'textinputhost', 'runtimebroker', 'wudfhost', 'mpdefendercoreservice', 'securityhealthservice', 'lsm', 'conhost',
      'wmiprvse', 'dllhost', 'dashost', 'unsecapp', 'searchindexer', 'searchprotocolhost', 'searchfilterhost', 'smartscreen', 'sppsvc', 'wlanext', 'msdtc']);
  const canClose = (a) => !/^(HYPERSPACE|Windows)\b/.test(a.name) && !!a.pids?.length && ![...a.exes].some((x) => NO_CLOSE.has(x));
  let shown = new Map(), closing = null; // closing: { name, pids, stage: 'ask' | 'busy' | 'force' | 'done' | 'err', text }
  const sizeOf = (b) => (b >= GB ? gb(b) : `${Math.round(b / 1048576)} MB`);
  const pctOf = (v) => (v < 0.1 ? '0%' : `${v.toFixed(v < 10 ? 1 : 0)}%`);
  function rowHtml(a, total) {
    const c = closing && closing.name === a.name ? closing : null;
    if (c && c.stage !== 'done') {
      const msg = c.stage === 'ask' ? `Sure? Close <b>${escH(a.name)}</b>${a.n > 1 ? ` (all ${a.n} processes)` : ''}`
        : c.stage === 'busy' ? `Asking ${escH(a.name)} to close…`
        : c.stage === 'force' ? `${escH(a.name)} is still open${c.text ? ` (${escH(c.text)})` : ''}. It may be asking to save.`
        : escH(c.text || 'Could not close it');
      const btns = c.stage === 'ask' ? '<button class="oa-yes" data-oa="yes">CLOSE</button><button data-oa="no">CANCEL</button>'
        : c.stage === 'force' ? '<button class="oa-yes" data-oa="force" title="Ends it without asking: anything unsaved in it is lost">FORCE CLOSE</button><button data-oa="no">LEAVE IT</button>'
        : c.stage === 'err' ? '<button data-oa="no">OK</button>' : '';
      return `<div class="oa-row oa-confirm ${c.stage}" data-app="${escH(a.name)}"><div class="oa-ask">${msg}</div><div class="oa-btns">${btns}</div></div>`;
    }
    const close = c ? '<span class="oa-x done" title="Closed">✓</span>'
      : canClose(a) ? `<button class="oa-x" data-oa="ask" title="Close ${escH(a.name)}${a.n > 1 ? ` (all ${a.n} processes)` : ''}">✕</button>` : '<span class="oa-x"></span>';
    return `<div class="oa-row" data-app="${escH(a.name)}" title="${escH(a.exe)}${a.n > 1 ? ` · ${a.n} processes added together` : ''}">
      <div class="oa-name">${escH(a.name)}${a.n > 1 ? `<small>×${a.n}</small>` : ''}</div>
      <div class="oa-v${sortBy === 'cpu' ? ' sel' : ''}${a.cpu >= 50 ? ' hot' : a.cpu >= 20 ? ' warm' : ''}" style="--h:${Math.min(1, a.cpu / 40).toFixed(2)}">${pctOf(a.cpu)}<i style="width:${Math.min(100, a.cpu)}%"></i></div>
      <div class="oa-v ram${sortBy === 'mem' ? ' sel' : ''}${a.mem / total >= 0.25 ? ' warm' : ''}" style="--h:${Math.min(1, a.mem / total / 0.2).toFixed(2)}">${sizeOf(a.mem)}<i style="width:${Math.min(100, (a.mem / total) * 100 * 3)}%"></i></div>
      <div class="oa-v gpu${sortBy === 'gpu' ? ' sel' : ''}${a.gpu >= 50 ? ' hot' : a.gpu >= 20 ? ' warm' : ''}" style="--h:${Math.min(1, (a.gpu || 0) / 40).toFixed(2)}">${hasGpu ? pctOf(a.gpu) : '—'}<i style="width:${Math.min(100, a.gpu)}%"></i></div>${close}</div>`;
  }
  let hasGpu = false; // per-app GPU numbers come with the process sample only while OPERATIONS is open (app.js asks for them)
  function renderApps() {
    appsFrom = HS.data.procs;
    const apps = groupApps(HS.data.procs);
    if (!apps.length) return;
    hasGpu = (HS.data.procs || []).some((p) => p.gpu != null);
    apps.sort((a, b) => (sortBy === 'mem' ? b.mem - a.mem : sortBy === 'gpu' ? (b.gpu - a.gpu) || (b.cpu - a.cpu) : (b.cpu - a.cpu) || (b.mem - a.mem)));
    const total = HS.data.perf?.mem?.total || 1;
    const top = apps.slice(0, appsMany || appsH ? 30 : 8);
    // a row with an open question stays on screen (its last numbers) until the question is answered
    if (closing && closing.stage !== 'done' && !top.some((a) => a.name === closing.name)) {
      const was = shown.get(closing.name);
      if (was) top.push(was); else closing = null;
    }
    shown = new Map(top.map((a) => [a.name, a]));
    const th = (k, label, tip) => `<button class="oa-v${sortBy === k ? ' sel' : ''}" data-sort="${k}" title="${tip} · click to sort by this">${label}${sortBy === k ? ' ▾' : ''}</button>`;
    $('#ops-apps-list').innerHTML = `<div class="oa-row head"><div>APP <small>${apps.length} running</small></div>${th('cpu', 'CPU', 'Share of the whole processor')}${th('mem', 'RAM', 'Memory it uses only for itself (private), like Task Manager')}${th('gpu', 'GPU', 'Share of the graphics chip')}<span></span></div>${top.map((a) => rowHtml(a, total)).join('')}`;
    $('#ops-apps-more').hidden = !!appsH || apps.length <= 8;
  }
  async function doClose(force) {
    const c = closing; if (!c) return;
    c.stage = 'busy'; renderApps();
    try {
      const r = await call('procClose', c.pids, { force });
      if (closing !== c) return;
      if (r.ok) { c.stage = 'done'; setTimeout(() => { if (closing === c) { closing = null; renderApps(); } }, 4000); window.toast?.(`${c.name.toUpperCase()} CLOSED`); }
      else if (!force) { c.stage = 'force'; c.text = `${r.left} still running`; }
      else { c.stage = 'err'; c.text = `Could not close it: ${String(r.error || 'still running').slice(0, 80)}`; }
    } catch (e) {
      if (closing !== c) return;
      c.stage = 'err'; c.text = String(e?.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '').slice(0, 100);
    }
    renderApps();
  }
  // the list redraws every 2 s: not while a button in it is being pressed, or the click would land on a replaced row
  let appsHeld = false;
  $('#ops-apps-list').addEventListener('pointerdown', () => { appsHeld = true; });
  window.addEventListener('pointerup', () => setTimeout(() => { appsHeld = false; }, 0));
  $('#ops-apps-list').addEventListener('click', (e) => {
    const sb = e.target.closest('[data-sort]');
    if (sb) { $(`#ops-apps-sort button[data-v="${sb.dataset.sort}"]`)?.click(); return; }
    const b = e.target.closest('[data-oa]'); if (!b) return;
    e.stopPropagation();
    const name = b.closest('[data-app]')?.dataset.app, a = shown.get(name), act = b.dataset.oa;
    if (act === 'ask') { if (!a || !canClose(a) || (closing && closing.stage === 'busy')) return; closing = { name, pids: a.pids.slice(), stage: 'ask' }; }
    else if (act === 'no') { if (closing?.stage === 'busy') return; closing = null; }
    else if (act === 'yes') { if (closing?.stage === 'ask' && closing.name === name) doClose(false); return; }
    else if (act === 'force') { if (closing?.stage === 'force' && closing.name === name) doClose(true); return; }
    renderApps();
  });

  // ---------- network ----------
  let netInfo = null;
  function renderNet(p) {
    $('#ops-net-rx').textContent = rate(p.net.rx);
    $('#ops-net-tx').textContent = rate(p.net.tx);
    spark($('#ops-net-spark'), [{ data: H.rx, col: '#00ff6e', fill: true }, { data: H.tx, col: '#ffc400' }]);
    if (!netInfo) return;
    const n = netInfo;
    $('#ops-net-type').textContent = n.type === 'wifi' ? `WI-FI${n.signal != null ? ` · ${n.signal}% SIGNAL` : ''}` : n.label.toUpperCase();
    const f = [];
    if (n.type === 'wifi') {
      f.push(fact('Network', n.ssid || '(name hidden)', 'The Wi-Fi network you are connected to.'));
      if (n.signal != null) f.push(fact('Signal', `${n.signal}% ${n.signal >= 75 ? '(strong)' : n.signal >= 45 ? '(OK)' : '(weak)'}`, 'Wi-Fi signal strength. Under about 40% you may see slow or dropping connections: move closer to the router.'));
      if (n.band) f.push(fact('Band', n.band, '5 GHz is faster but shorter range; 2.4 GHz reaches further through walls; 6 GHz is the newest and fastest.'));
      if (n.linkMbps) f.push(fact('Link speed', `${n.linkMbps} Mbps`, 'The top speed between this laptop and the router. Your internet itself may be slower than this.'));
    } else f.push(fact('Connection', n.label, 'How this laptop is connected.'));
    f.push(fact('Local IP', n.ip || '—', 'This laptop\'s address on your home network (other devices on the same Wi-Fi use it, like the phone remote). Not visible to the internet.'));
    f.push(fact('Ping', n.ping == null ? 'no reply' : `${n.ping} ms ${n.ping < 40 ? '(great)' : n.ping < 100 ? '(OK)' : '(slow)'}`, 'Time for a quick round trip to 1.1.1.1 (Cloudflare), checked every 10 seconds. Under 40 ms is great for games and calls. Nothing else is sent.'));
    $('#ops-net-facts').innerHTML = f.join('');
  }

  // ---------- RAM warning setting ----------
  const warnBox = $('#ops-ram-warn'), warnTh = $('#ops-ram-th');
  call('ramWatchGet').then((s) => { warnBox.checked = !!s.on; warnTh.value = String(s.threshold); }).catch(() => { $('.om-warn').style.display = 'none'; });
  const saveWarn = () => call('ramWatchSet', { on: warnBox.checked, threshold: +warnTh.value }).catch(() => {});
  warnBox.addEventListener('change', saveWarn);
  warnTh.addEventListener('change', saveWarn);

  // ---------- HARDWARE drawers: the bar of buttons under COOLING opens the deep panels ----------
  const DKEY = 'hs-ops-drawers';
  let dState = {};
  try { dState = JSON.parse(localStorage.getItem(DKEY) || '{}') || {}; } catch { dState = {}; }
  const drawerEl = (n) => document.querySelector(`.ops-drawer[data-drawer="${n}"]`);
  const drawerBtn = (n) => document.querySelector(`.od-btn[data-drawer="${n}"]`);
  const seen = (sel) => !!document.querySelector(sel)?.offsetParent;
  function drawerOpen(n) { if (window.hsBoard) return hsBoard.drawer(n); const d = drawerEl(n); return !!d && !d.hidden; }
  function setDrawer(n, open, scroll) {
    if (window.hsBoard) return hsBoard.drawer(n, !!open); // the deep panels are widgets on the board now (opsboard.js)
    const d = drawerEl(n); if (!d) return false;
    open = !!open;
    const was = !d.hidden;
    d.hidden = !open;
    const b = drawerBtn(n); if (b) { b.classList.toggle('on', open); b.setAttribute('aria-expanded', String(open)); }
    dState[n] = open;
    try { localStorage.setItem(DKEY, JSON.stringify(dState)); } catch {}
    if (was !== open) document.dispatchEvent(new CustomEvent('hs-drawer', { detail: { name: n, open } }));
    if (open) {
      d.classList.remove('od-in'); void d.offsetWidth; d.classList.add('od-in');
      setTimeout(() => window.dispatchEvent(new Event('resize')), 40); // canvases inside size themselves on resize
      if (scroll) setTimeout(() => d.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
    }
    return open;
  }
  // hsOpsDrawer(name) → is it open?  hsOpsDrawer(name, true|false, scrollToIt?) → open / close it
  window.hsOpsDrawer = (n, open, scroll) => (open === undefined ? drawerOpen(n) : setDrawer(n, open, scroll));
  document.querySelectorAll('.ops-drawer').forEach((d) => { if (dState[d.dataset.drawer]) setDrawer(d.dataset.drawer, true); });
  document.getElementById('od-bar')?.addEventListener('click', (e) => {
    const b = e.target.closest('.od-btn'); if (!b) return;
    if (b.dataset.go) { if (window.showView) showView(b.dataset.go); return; } // USB & POWER: the fold further down
    setDrawer(b.dataset.drawer, !drawerOpen(b.dataset.drawer), true);
  });
  // anything that jumps to a panel inside a closed drawer (FIND, SETTINGS links, the rabbit) opens that drawer first
  window.hsOpsReveal = (sel) => {
    const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (window.hsBoard) { hsBoard.revealEl(el); return el; }
    const d = el?.closest?.('.ops-drawer');
    if (d && d.hidden) setDrawer(d.dataset.drawer, true);
    return el;
  };

  // ---------- RIGHT NOW: one plain sentence + big live tiles (top of OPERATIONS) ----------
  // Levels: '' = fine (green), 'warm' = amber, 'hot' = red, 'na' = no reading. Each tile keeps the last 60 samples
  // (one a second) for its sparkline.
  const TLEN = 60;
  const T = { cpu: [], ram: [], gpu: [], disk: [], rx: [], tx: [], ct: [], gt: [] };
  const tpush = (k, v) => { T[k].push(v); if (T[k].length > TLEN) T[k].shift(); };
  const COL = { '': '#00ff6e', warm: '#ffc400', hot: '#ff2d55', na: '#0b6b33' };
  const num = (v) => v != null && !isNaN(v);
  const txt = (sel) => (document.querySelector(sel)?.textContent || '').trim();
  const bytes = (b) => (!num(b) ? '—' : b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB/s` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB/s` : b >= 1e3 ? `${Math.round(b / 1e3)} KB/s` : `${Math.round(b)} B/s`);
  const rateParts = (b) => { const r = rate(b), m = r.match(/^([\d.]+) (\S+)$/); return m ? [m[1], m[2]] : [r, '']; };
  const shortName = (s) => (s.length > 22 ? s.slice(0, 21) + '…' : s);

  // what each tile says, from one perf sample + the latest hardware telemetry
  function readings(p) {
    const t = HS.telemetry || {};
    const r = {};
    const cpu = p.cpu;
    r.cpu = { lvl: cpu >= 85 ? 'hot' : cpu >= 50 ? 'warm' : '', word: cpu >= 85 ? 'MAXED' : cpu >= 50 ? 'BUSY' : 'FINE', v: cpu };
    const memPct = (p.mem.used / p.mem.total) * 100;
    r.ram = { lvl: memPct >= 88 ? 'hot' : memPct >= 75 ? 'warm' : '', word: memPct >= 88 ? 'FULL' : memPct >= 75 ? 'FILLING UP' : 'FINE', v: memPct };
    const gpu = p.gpu ?? t.gpu?.util;
    r.gpu = num(gpu) ? { lvl: gpu >= 85 ? 'hot' : gpu >= 50 ? 'warm' : '', word: gpu >= 85 ? 'MAXED' : gpu >= 50 ? 'BUSY' : 'FINE', v: gpu } : { lvl: 'na', word: 'NO DATA', v: null };
    const dk = p.disk?.pct;
    r.disk = num(dk) ? { lvl: dk >= 85 ? 'hot' : dk >= 50 ? 'warm' : '', word: dk >= 85 ? 'MAXED' : dk >= 50 ? 'BUSY' : 'FINE', v: dk } : { lvl: 'na', word: 'NO DATA', v: null };
    const nb = (p.net?.rx || 0) + (p.net?.tx || 0);
    r.net = { lvl: '', word: nb * 8 >= 1e6 ? 'ACTIVE' : 'QUIET', v: nb };
    const ct = t.cpu?.temp ?? p.temps?.cpu, gt = t.gpuTemp ?? p.temps?.gpu;
    const cl = num(ct) ? (ct >= 93 ? 'hot' : ct >= 85 ? 'warm' : '') : null, gl = num(gt) ? (gt >= 85 ? 'hot' : gt >= 78 ? 'warm' : '') : null;
    const tl = [cl, gl].includes('hot') ? 'hot' : [cl, gl].includes('warm') ? 'warm' : cl == null && gl == null ? 'na' : '';
    r.temp = { lvl: tl, word: tl === 'hot' ? 'HOT' : tl === 'warm' ? 'WARM' : tl === 'na' ? 'NO SENSOR' : 'COOL', ct, gt, cl, gl };
    const b = p.battery;
    if (b && num(b.pct)) {
      const onBatt = b.plugged === false || (b.plugged == null && !b.charging);
      const lvl = onBatt && b.pct <= 10 ? 'hot' : onBatt && b.pct <= 20 ? 'warm' : '';
      r.pwr = { lvl, word: lvl ? 'LOW' : b.charging ? 'CHARGING' : onBatt ? 'ON BATTERY' : 'PLUGGED IN', v: b.pct, onBatt };
    } else r.pwr = { lvl: '', word: 'MAINS POWER', v: null };
    return r;
  }

  // the headline: the one thing that matters most right now, in plain words
  function headline(p, r, apps) {
    const by = (k) => [...apps].sort((a, b) => b[k] - a[k])[0];
    const topCpu = by('cpu'), topMem = by('mem'), topGpu = by('gpu');
    const busiest = topCpu && topCpu.cpu >= 1 ? `${topCpu.name} is the busiest app (${Math.round(topCpu.cpu)}% CPU)` : 'nothing is working it hard';
    const t = r.temp;
    if (t.lvl === 'hot') {
      const gpuWorse = t.gl === 'hot' && (t.cl !== 'hot' || t.gt - 85 > t.ct - 93);
      return { lvl: 'hot', pill: 'HOT', line: `Running hot · ${gpuWorse ? `GPU at ${Math.round(t.gt)}°C` : `CPU at ${Math.round(t.ct)}°C`}`, why: topCpu && topCpu.cpu >= 5 ? busiest : 'check the air vents are not blocked' };
    }
    if (r.ram.lvl === 'hot') return { lvl: 'hot', pill: 'FULL', line: `Memory nearly full (${Math.round(r.ram.v)}%)`, why: topMem ? `${topMem.name} uses the most: ${gb(topMem.mem)}` : '' };
    if (r.cpu.lvl === 'hot') return { lvl: 'hot', pill: 'MAXED', line: `Working flat out · CPU ${Math.round(p.cpu)}%`, why: busiest };
    if (r.pwr.lvl === 'hot') return { lvl: 'hot', pill: 'LOW', line: `Battery low · ${r.pwr.v}% left`, why: 'plug in soon' };
    if (r.gpu.lvl === 'hot') return { lvl: 'warm', pill: 'BUSY', line: `Graphics flat out · GPU ${Math.round(r.gpu.v)}%`, why: topGpu && topGpu.gpu >= 5 ? `${topGpu.name} uses the most (${Math.round(topGpu.gpu)}% GPU)` : 'a game, video or 3D app' };
    if (r.disk.lvl === 'hot') return { lvl: 'warm', pill: 'BUSY', line: `Disk working hard (${Math.round(r.disk.v)}% busy)`, why: 'updates, a copy, a scan or a game loading' };
    if (r.cpu.lvl === 'warm') return { lvl: 'warm', pill: 'BUSY', line: `Busy · CPU ${Math.round(p.cpu)}%`, why: busiest };
    if (t.lvl === 'warm') return { lvl: 'warm', pill: 'WARM', line: `Running warm · ${t.gl === 'warm' ? `GPU at ${Math.round(t.gt)}°C` : `CPU at ${Math.round(t.ct)}°C`}`, why: busiest };
    if (r.ram.lvl === 'warm') return { lvl: 'warm', pill: 'OK', line: `Running fine · memory filling up (${Math.round(r.ram.v)}%)`, why: topMem ? `${topMem.name} uses the most: ${gb(topMem.mem)}` : '' };
    if (r.gpu.lvl === 'warm') return { lvl: 'warm', pill: 'BUSY', line: `Graphics busy · GPU ${Math.round(r.gpu.v)}%`, why: topGpu && topGpu.gpu >= 5 ? `${topGpu.name} (${Math.round(topGpu.gpu)}% GPU)` : busiest };
    if (r.pwr.lvl === 'warm') return { lvl: 'warm', pill: 'LOW', line: `Running smooth · battery at ${r.pwr.v}%`, why: 'plug in soon' };
    if (r.disk.lvl === 'warm') return { lvl: '', pill: 'SMOOTH', line: 'Running smooth · disk is busy', why: busiest };
    return { lvl: '', pill: 'SMOOTH', line: 'Running smooth', why: busiest };
  }

  const tile = (k) => ({ big: document.getElementById(`ont-${k}`), word: document.getElementById(`ont-${k}-word`), sub: document.getElementById(`ont-${k}-sub`), spark: document.getElementById(`ont-${k}-spark`), el: document.querySelector(`.ont[data-k="${k}"]`) });
  const TILES = Object.fromEntries(['cpu', 'ram', 'gpu', 'disk', 'net', 'temp', 'pwr'].map((k) => [k, tile(k)]));
  function setTile(k, lvl, word, bigHtml, sub) {
    const x = TILES[k]; if (!x.el) return;
    x.el.classList.toggle('warm', lvl === 'warm'); x.el.classList.toggle('hot', lvl === 'hot'); x.el.classList.toggle('na', lvl === 'na');
    if (x.word.textContent !== word) x.word.textContent = word;
    if (x.big.innerHTML !== bigHtml) x.big.innerHTML = bigHtml;
    sub = sub || ' '; if (x.sub.textContent !== sub) x.sub.textContent = sub;
  }
  const big = (v, unit) => `${escH(v)}<small>${escH(unit || '')}</small>`;

  window.hsOpsNow = { T, readings, headline, groupApps, rate, gbNum }; // the small widgets read the same numbers (opsboard-mini.js)

  let lastT = 0;
  function renderNow(p) {
    const t = HS.telemetry || {};
    if (p.t !== lastT) { // one point per new sample (app.js reads one about every second)
      lastT = p.t;
      tpush('cpu', p.cpu); tpush('ram', (p.mem.used / p.mem.total) * 100); tpush('gpu', p.gpu ?? t.gpu?.util ?? null);
      tpush('disk', p.disk?.pct ?? null); tpush('rx', p.net?.rx || 0); tpush('tx', p.net?.tx || 0);
      tpush('ct', t.cpu?.temp ?? p.temps?.cpu ?? null); tpush('gt', t.gpuTemp ?? p.temps?.gpu ?? null);
    }
    if (window.hsBoard && !seen('#on-tiles') && !seen('#on-line')) return; // neither widget is on the board
    const r = readings(p);
    const apps = groupApps(HS.data.procs);
    const threads = p.cores?.length || cpuFacts?.threads || 0;
    const busyCores = (p.cores || []).filter((c) => c > 50).length;
    setTile('cpu', r.cpu.lvl, r.cpu.word, big(Math.round(p.cpu), '%'),
      `${t.cpu?.clock ? `${(t.cpu.clock / 1000).toFixed(1)} GHz · ` : ''}${busyCores} of ${threads} threads busy`);
    setTile('ram', r.ram.lvl, r.ram.word, big(gbNum(p.mem.used), ` / ${gbNum(p.mem.total)} GB`),
      `${Math.round(r.ram.v)}% used · ${gbNum(p.mem.total - p.mem.used)} GB free`);
    const topGpu = [...apps].sort((a, b) => b.gpu - a.gpu)[0];
    setTile('gpu', r.gpu.lvl, r.gpu.word, r.gpu.v == null ? big('--') : big(Math.round(r.gpu.v), '%'),
      topGpu && topGpu.gpu >= 3 ? `most: ${shortName(topGpu.name)} ${Math.round(topGpu.gpu)}%` : t.gpu?.power != null ? `${Math.round(t.gpu.power)} W · graphics load` : 'graphics load');
    setTile('disk', r.disk.lvl, r.disk.word, r.disk.v == null ? big('--') : big(Math.round(r.disk.v), '% busy'),
      `read ${bytes(p.disk?.read)} · write ${bytes(p.disk?.write)}`);
    const [rxN, rxU] = rateParts(p.net?.rx || 0);
    setTile('net', r.net.lvl, r.net.word, big(`↓${rxN}`, ` ${rxU}`), `↑ up ${rate(p.net?.tx || 0)}`);
    const rpm = Math.max(t.cpu?.fanRpm || 0, t.gpuFanRpm || 0);
    const tb = r.temp.lvl === 'na' ? big('--')
      : `${num(r.temp.ct) ? `<span class="${r.temp.cl || ''}">${Math.round(r.temp.ct)}°<small>cpu</small></span>` : ''}${num(r.temp.gt) ? ` <span class="${r.temp.gl || ''}">${Math.round(r.temp.gt)}°<small>gpu</small></span>` : ''}`;
    setTile('temp', r.temp.lvl, r.temp.word, tb, r.temp.lvl === 'na' ? (window.HS?.core?.mode === 'linux' ? 'no temperature sensor found' : 'needs the hardware helper (HyperCore)') : rpm ? `fans ${rpm.toLocaleString()} rpm` : 'fans quiet');
    const preset = String(HS.config?.preset || '').toUpperCase(), win = txt('.seg[data-key="overlay"] button.on');
    const mode = [preset && `mode ${preset}`, win && `windows ${win.toLowerCase()}`].filter(Boolean).join(' · ');
    setTile('pwr', r.pwr.lvl, r.pwr.word, r.pwr.v == null ? big('AC') : big(r.pwr.v, '%'), mode || (r.pwr.onBatt ? 'running on battery' : 'plugged in'));

    for (const k of ['cpu', 'ram', 'gpu', 'disk']) spark(TILES[k].spark, [{ data: T[k], col: COL[r[k].lvl], fill: true, max: 100 }], TLEN);
    spark(TILES.net.spark, [{ data: T.rx, col: '#00ff6e', fill: true }, { data: T.tx, col: '#ffc400' }], TLEN);
    spark(TILES.temp.spark, [{ data: T.ct, col: COL[r.temp.cl || ''], fill: true, max: 100, min: 30 }, { data: T.gt, col: '#1de9b6', max: 100, min: 30 }], TLEN);

    const h = headline(p, r, apps);
    const pill = $('#on-pill'); pill.textContent = h.pill; pill.className = 'on-pill ' + h.lvl;
    const line = h.why ? `${h.line} · ${h.why}` : h.line;
    const ln = $('#on-line'); if (ln.textContent !== line) ln.textContent = line; ln.className = 'on-line ' + h.lvl;
    if (!$('#on-free').dataset.state) $('#ofr-sub').textContent = `memory ${Math.round((p.mem.used / p.mem.total) * 100)}% full · ${fmtBytes(p.mem.used)} of ${fmtBytes(p.mem.total)}`;
    $('#on-sub').textContent = `${apps.length || '—'} apps & background tasks · ${HS.data.procs?.length ?? '—'} processes · on for ${upFor(p.uptime || 0)} · live, every second`;
    const mic = txt('#orb-mic .orb-state'), cam = txt('#orb-cam .orb-state');
    const sh = $('#on-shield');
    sh.textContent = `MIC ${mic || '--'} · CAM ${cam || '--'}`;
    sh.classList.toggle('open', mic === 'OPEN' || cam === 'OPEN');
  }

  // a tile click opens the panel with more about it
  const flash = (el) => { if (!el) return; el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.remove('og-ping'); void el.offsetWidth; el.classList.add('og-ping'); };
  const visible = (sel) => [...document.querySelectorAll(`#view-nexus ${sel}`)].find((x) => x.offsetParent !== null);
  const openThen = (drawer, sel) => { setDrawer(drawer, true); setTimeout(() => flash($(sel)), 80); };
  const jump = (sel) => { window.hsOpsReveal(`#view-nexus ${sel}`); flash(visible(sel)); };
  const OPEN = {
    cpu: () => openThen('details', '#panel-ops-sys'),
    ram: () => openThen('details', '#panel-ops-sys'),
    gpu: () => openThen('readouts', '.ab-read'),
    disk: () => jump('.vitals'),
    net: () => (window.hsBoard ? jump('#panel-ops-net') : openThen('details', '#panel-ops-net')),
    temp: () => openThen('thermal', '.ab-thermal'),
    pwr: () => { if (window.showView) showView('hardware'); },
  };
  $('#on-tiles').addEventListener('click', (e) => { const b = e.target.closest('.ont'); if (b) OPEN[b.dataset.k]?.(); });
  $('#on-shield').addEventListener('click', () => jump('.shield'));
  // widgets pinned to OPERATIONS sit under the RIGHT NOW block, so the headline is the first thing on the page
  document.addEventListener('DOMContentLoaded', () => { const d = document.querySelector('#view-nexus > .dock'); if (d) $('#ops-morehead').before(d); });

  // ---------- loop: every second, only while OPERATIONS is on screen ----------
  let lastNet = 0, cpuAsk = false, n = 0;
  async function tick() {
    const p = HS.data.perf;
    if (p && !document.hidden && HS.view === 'nexus') {
      try {
        renderNow(p);
        if (!appsHeld && HS.data.procs !== appsFrom && seen('#ops-apps-list')) renderApps(); // the process list changes every ~3 s
        if (n++ % 2 === 0) { // the plain-English details keep their 2 s / 3 minute graphs
          push('ram', (p.mem.used / p.mem.total) * 100); push('cpu', p.cpu); push('rx', p.net.rx); push('tx', p.net.tx);
          if (seen('#panel-ops-sys') || seen('#panel-ops-net')) {
            if (Date.now() - memXAt > 8000) { memXAt = Date.now(); call('opsMem').then((m) => { if (m) memX = m; }).catch(() => {}); }
            if (Date.now() - lastNet > 10000) { lastNet = Date.now(); call('opsNet').then((x) => { netInfo = x; }).catch(() => {}); }
            if (!cpuFacts && !cpuAsk) { cpuAsk = true; call('opsCpu').then((c) => { cpuFacts = c; }).catch(() => {}).finally(() => { cpuAsk = false; }); }
            renderSys(p); renderNet(p);
          }
        }
      } catch (e) { console.error(e); }
    }
    setTimeout(tick, 1000);
  }
  setTimeout(tick, 800);
  HS.onView((v) => { if (v === 'nexus') { lastNet = 0; memXAt = 0; appsFrom = null; } });
})();
