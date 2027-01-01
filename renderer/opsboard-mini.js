// OPERATIONS board: what each widget is, and its compact drawing for the small sizes (the board itself is opsboard.js).
// A widget's big sizes show the real panel. Its small sizes are drawn here from numbers the app already has, so they cost
// nothing extra; the few that must ask for data say so with `poll` and are only asked while that widget is on screen.
//   id, group, title, icon, about   for the picker            sel     the real panel(s), moved into the widget
//   sizes  which sizes it has (S small, T tall, M medium, L large, W full width, XL everything)      def   size it starts at
//   real   sizes that show the real panel (default T, L, W, XL)      dim   its own shape for a size: { W: [columns, half rows] }
//   bare   sizes without a title bar (it comes with the pointer): the strip across the top of the old page
//   mini(size)  compact html        gpu   needs per-app graphics numbers                      drawer  old drawer name
//   fill   the panel stretches to the widget instead of scrolling                             wrap  class its styles expect around it
(() => {
  const D = () => HS.data || {};
  const P = () => D().perf, T = () => HS.telemetry || D().tele || {};
  const N = () => window.hsOpsNow;
  const ok = (v) => v != null && !Number.isNaN(v);
  const r0 = (v) => (ok(v) ? Math.round(v) : '--');
  const txt = (sel) => (document.querySelector(sel)?.textContent || '').trim();
  const app = (s) => esc(String(s || '').replace(/\.exe$/i, ''));
  const wait = '<div class="ob-wait">reading…</div>';

  // ---------- building blocks ----------
  const big = (v, unit = '', lvl = '') => `<div class="ob-big ${lvl}">${v}<small>${unit}</small></div>`;
  const sub = (s) => `<div class="ob-sub">${s}</div>`;
  const bar = (pct, lvl = '') => `<div class="ob-bar ${lvl}"><i style="width:${Math.max(0, Math.min(100, pct || 0)).toFixed(0)}%"></i></div>`;
  const rows = (list) => `<div class="ob-rows">${list.map(([a, b, lvl]) => `<div class="${lvl || ''}"><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;
  const btns = (list) => `<div class="ob-btns">${list.map(([act, arg, label, on, tip]) => `<button data-do="${act}" data-arg="${arg}" class="${on ? 'on' : ''}" title="${tip || ''}">${label}</button>`).join('')}</div>`;
  const two = (a, b) => `<div class="ob-two"><div>${a}</div><div>${b}</div></div>`;
  function spark(series, max, min = 0) {
    const top = max || Math.max(1, ...series.flatMap((s) => s[0].filter(ok)));
    const line = ([d, cls]) => { const n = d.length; if (n < 2) return ''; const p = d.map((v, i) => `${(100 - (n - 1 - i) * (100 / 59)).toFixed(1)},${(38 - (Math.max(0, (ok(v) ? v : min) - min) / (top - min)) * 36).toFixed(1)}`).join(' '); return `<polygon class="${cls || ''}" points="${p} 100,40 ${(100 - (n - 1) * (100 / 59)).toFixed(1)},40"/><polyline class="${cls || ''}" points="${p}"/>`; };
    return `<svg class="ob-spark" viewBox="0 0 100 40" preserveAspectRatio="none">${series.map(line).join('')}</svg>`;
  }
  // one live number: number, how it is doing, last minute; M has room for a few rows beside it
  const live = (fn) => (size) => {
    const p = P(); if (!p || !N()) return wait;
    const r = N().readings(p), x = fn(p, r, T()), w = r[x.k] || {}, lvl = w.lvl || '';
    const graph = spark(x.hist, x.max, x.min), left = `<div class="ob-l1">${big(x.v, x.unit, lvl === 'na' ? '' : lvl)}<em>${w.word || ''}</em></div>${sub(x.sub)}`;
    return `<div class="ob-live ${lvl}">${size === 'S' ? left : two(left, x.rows ? rows(x.rows) : '')}${graph}</div>`;
  };
  const top = (k, n) => [...(N()?.groupApps(D().procs) || [])].sort((a, b) => b[k] - a[k]).slice(0, n);
  const fans = () => { const t = T(); return Math.max(t.cpu?.fanRpm || 0, t.gpuFanRpm || 0); };
  const FAN_NAMES = { auto: 'AUTO', quiet: 'QUIET', balanced: 'BALANCED', aggressive: 'COOL', max: 'MAX' };
  const call = (n, ...a) => () => hs.call(n, ...a);

  const L = [
    // ---- right now
    { id: 'status', group: 'RIGHT NOW', title: 'STATUS', icon: '◉', about: 'one plain sentence: how the laptop is doing, plus FREE UP RAM', sel: '.on-head', sizes: ['S', 'M', 'L', 'W'], real: ['L', 'W'], dim: { W: [4, 1] }, bare: ['W'], def: 'W', gpu: true,
      mini(size) {
        const p = P(); if (!p || !N()) return wait;
        const h = N().headline(p, N().readings(p), N().groupApps(D().procs));
        return `<div class="ob-pill ${h.lvl}">${esc(h.pill)}</div>${sub(esc(size === 'S' ? h.line : `${h.line}${h.why ? ` · ${h.why}` : ''}`))}${btns([['vacuum', '', 'FREE UP RAM']])}`;
      } },
    { id: 'tiles', group: 'RIGHT NOW', title: 'LIVE TILES', icon: '▦', about: 'processor, memory, graphics, disk, network, temperatures and power together', sel: '#on-tiles', sizes: ['S', 'M', 'L', 'W'], dim: { W: [4, 2] }, bare: ['W'], def: 'W', gpu: true,
      mini(size) {
        const p = P(); if (!p || !N()) return wait;
        const r = N().readings(p);
        const l = [['CPU', `${r0(r.cpu.v)}%`, r.cpu.lvl], ['RAM', `${r0(r.ram.v)}%`, r.ram.lvl], ['GPU', `${r0(r.gpu.v)}%`, r.gpu.lvl], ['TEMP', `${r0(r.temp.ct)}°`, r.temp.lvl]];
        if (size === 'M') l.push(['DISK', `${r0(r.disk.v)}%`, r.disk.lvl], ['DOWN', N().rate(p.net?.rx || 0)], ['UP', N().rate(p.net?.tx || 0)], ['POWER', r.pwr.v == null ? 'AC' : `${r.pwr.v}%`, r.pwr.lvl]);
        return `<div class="ob-cells">${l.map(([a, b, c]) => `<div class="${c || ''}"><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;
      } },
    { id: 'cpu', group: 'RIGHT NOW', title: 'CPU', icon: '✺', about: 'how busy the processor is', sizes: ['S', 'M'], def: 'S', open: 'sys',
      mini: live((p, r, t) => ({ k: 'cpu', v: r0(p.cpu), unit: '%', sub: [t.cpu?.clock && `${(t.cpu.clock / 1000).toFixed(1)} GHz`, ok(r.temp.ct) && `${r0(r.temp.ct)}°C`].filter(Boolean).join(' · ') || 'processor load', hist: [[N().T.cpu]], max: 100, rows: top('cpu', 2).map((a) => [app(a.name), `${r0(a.cpu)}%`]) })) },
    { id: 'ram', group: 'RIGHT NOW', title: 'MEMORY', icon: '▤', about: 'how full the RAM is', sizes: ['S', 'M'], def: 'S', open: 'sys',
      mini: live((p, r) => ({ k: 'ram', v: r0(r.ram.v), unit: '%', sub: `${N().gbNum(p.mem.total - p.mem.used)} GB free of ${N().gbNum(p.mem.total)}`, hist: [[N().T.ram]], max: 100, rows: top('mem', 2).map((a) => [app(a.name), fmtBytes(a.mem)]) })) },
    { id: 'gpu', group: 'RIGHT NOW', title: 'GPU', icon: '◈', about: 'how busy the graphics card is', sizes: ['S', 'M'], def: 'S', open: 'readouts', gpu: true,
      mini: live((p, r, t) => ({ k: 'gpu', v: r0(r.gpu.v), unit: '%', sub: [ok(r.temp.gt) && `${r0(r.temp.gt)}°C`, ok(t.gpu?.power) && `${r0(t.gpu.power)} W`].filter(Boolean).join(' · ') || 'graphics load', hist: [[N().T.gpu]], max: 100, rows: top('gpu', 2).map((a) => [app(a.name), `${r0(a.gpu)}%`]) })) },
    { id: 'disk', group: 'RIGHT NOW', title: 'DISK', icon: '⛁', about: 'how busy the drive is', sizes: ['S', 'M'], def: 'S', open: 'vitals',
      mini: live((p, r) => ({ k: 'disk', v: r0(r.disk.v), unit: '% busy', sub: (p.drives || []).slice(0, 2).map((d) => `${esc(d.mount)} ${fmtBytes(d.size - d.used)} free`).join(' · '), hist: [[N().T.disk]], max: 100, rows: [['read', fmtRate(p.disk?.read || 0)], ['write', fmtRate(p.disk?.write || 0)]] })) },
    { id: 'net', group: 'RIGHT NOW', title: 'NETWORK', icon: '⇅', about: 'download and upload speed', sel: '#panel-ops-net', sizes: ['S', 'M', 'L'], def: 'S', drawer: 'details',
      mini: live((p) => ({ v: `↓${N().rate(p.net?.rx || 0).replace(/ .*/, '')}`, unit: ` ${N().rate(p.net?.rx || 0).replace(/^\S+ ?/, '')}`, k: 'net', sub: `↑ up ${N().rate(p.net?.tx || 0)}`, hist: [[N().T.rx], [N().T.tx, 'b']] })) },
    { id: 'temps', group: 'RIGHT NOW', title: 'TEMPERATURES', icon: '♨', about: 'processor and graphics temperature, with the history up to 12 hours', sel: '.ab-thermal', sizes: ['S', 'M', 'L', 'XL'], def: 'S', drawer: 'thermal',
      mini: live((p, r) => ({ k: 'temp', v: `${r0(r.temp.ct)}°`, unit: ` cpu · ${r0(r.temp.gt)}° gpu`, sub: r.temp.lvl === 'na' ? 'needs the hardware helper' : fans() ? `fans ${fans().toLocaleString()} rpm` : 'fans quiet', hist: [[N().T.ct], [N().T.gt, 'b']], max: 100, min: 30 })) },
    { id: 'power', group: 'RIGHT NOW', title: 'USB & POWER', icon: '⏚', about: 'battery, every USB port and what is plugged in', sel: '#sec-hardware', sizes: ['S', 'M', 'L', 'XL'], def: 'S',
      mini(size) {
        const p = P(); if (!p || !N()) return wait;
        const r = N().readings(p).pwr, t = T(), mode = String(HS.config?.preset || '').toUpperCase();
        const a = big(r.v == null ? 'AC' : r.v, r.v == null ? '' : '%', r.lvl) + sub(r.word.toLowerCase()) + (r.v == null ? '' : bar(r.v, r.lvl));
        return size === 'S' ? a : two(a, rows([['mode', mode || '—'], ['processor', ok(t.cpu?.power) ? `${r0(t.cpu.power)} W` : '--'], ['graphics', ok(t.gpu?.power) ? `${r0(t.gpu.power)} W` : '--']]));
      } },
    // ---- controls
    { id: 'display', group: 'CONTROLS', title: 'DISPLAY', icon: '☀', about: 'brightness of your monitor and laptop screen, contrast, input, screens off, volume', sizes: ['S', 'M', 'L'], def: 'M', mount: (el, size) => window.hsDisplay.mount(el, size) },
    { id: 'shield', group: 'CONTROLS', title: 'MIC + CAMERA', icon: '⟁', about: 'the mic and camera kill switches', sel: '.panel.shield', sizes: ['S', 'T', 'M', 'L'], def: 'T', fill: true,
      mini(size) {
        const h = D().hw; if (!h) return wait;
        const using = ['mic', 'cam'].flatMap((k) => (h[k].apps || []).filter((a) => a.active).map((a) => `${k}: ${app(a.name)}`));
        return btns([['mic', '', `MIC ${h.mic.on ? 'OPEN' : 'SEALED'}`, !h.mic.on, 'Click to seal or open the microphone'], ['cam', '', `CAM ${h.cam.on ? 'OPEN' : 'SEALED'}`, !h.cam.on, 'Click to seal or open the camera']]) + sub(using.length ? `in use · ${using.slice(0, size === 'S' ? 1 : 4).join(' · ')}` : 'nothing is listening');
      } },
    { id: 'modes', group: 'CONTROLS', title: 'MODES', icon: '✦', about: 'GAMER, SILENT or ECO in one click', sel: '.ab-modes', sizes: ['S', 'M', 'L'], def: 'S',
      mini: (size) => btns(['gamer', 'silent', 'eco'].map((m) => ['preset', m, m.toUpperCase(), HS.config?.preset === m])) + (size === 'M' ? sub(txt('#preset-desc')) : '') },
    { id: 'cooling', group: 'CONTROLS', title: 'COOLING', icon: '❋', about: 'fan presets, fan speeds, or set each fan yourself', sel: '.ab-cool', sizes: ['S', 'M', 'L', 'XL'], def: 'M',
      mini(size) {
        const t = T(), a = big(fans() ? fans().toLocaleString() : '--', ' rpm') + sub(`${r0(t.cpu?.temp)}° cpu · ${r0(t.gpuTemp)}° gpu`);
        if (document.body.classList.contains('no-acer')) return a;
        const now = document.querySelector('#cool-presets button.on')?.dataset.p;
        return size === 'S' ? a + sub(now ? `preset ${FAN_NAMES[now] || now}` : '') : a + btns(Object.keys(FAN_NAMES).map((k) => ['cool', k, FAN_NAMES[k], k === now]));
      } },
    { id: 'tuning', group: 'CONTROLS', title: 'TUNING', icon: '⚙', about: 'Windows power mode, boost and clock caps', sel: '.ab-tune', sizes: ['S', 'M', 'L'], def: 'L', drawer: 'tuning',
      mini(size) {
        const on = document.querySelector('.seg[data-key="overlay"] button.on')?.dataset.v;
        const l = [['CPU limit', txt('#tv-cpuMax') || '--'], ['boost', txt('.seg[data-key="boost"] button.on').toLowerCase() || '--']];
        if (size === 'S') return rows([['windows mode', on || '--'], ...l]);
        return btns([['efficiency', 'EFFICIENCY'], ['balanced', 'BALANCED'], ['performance', 'PERFORMANCE']].map(([v, n]) => ['overlay', v, n, v === on, 'Windows power mode'])) + rows([...l, ['GPU clock cap', txt('#tv-gpuMax') || '--']]);
      } },
    { id: 'curves', group: 'CONTROLS', title: 'FAN CURVES', icon: '⌇', about: 'draw your own fan curve', sel: '.ab-fans', sizes: ['S', 'L', 'XL'], def: 'L', drawer: 'curves', acer: true,
      mini: () => { const f = T().fans; return big(esc(String(f?.mode || '--').toUpperCase())) + sub(f?.cpuPct >= 0 ? `cpu fan ${f.cpuPct}% · gpu fan ${f.gpuPct}%` : 'fan mode'); } },
    { id: 'heat', group: 'CONTROLS', title: 'OVERHEAT ALARM', icon: '☢', about: 'the temperature alarm and what it does', sel: '.ab-heat', sizes: ['S', 'L'], def: 'S', drawer: 'heat',
      mini: () => { const a = T().alarm; return big(a?.active ? 'ALARM' : document.getElementById('oh-enabled')?.checked ? 'ARMED' : 'OFF', '', a?.active ? 'hot' : '') + sub(`alarms at ${a?.cpuLimit ?? '--'}° cpu · ${a?.gpuLimit ?? '--'}° gpu`); } },
    { id: 'core', group: 'CONTROLS', title: 'HYPERCORE', icon: '⌘', about: 'the hardware helper, the background regulator, start-up and the Nitro key', sel: '.ab-core', sizes: ['S', 'L', 'XL'], def: 'L', drawer: 'core',
      mini: () => big(esc(String(HS.core?.state || 'offline').toUpperCase()), '', HS.core?.state === 'online' ? '' : 'warm') + sub(HS.core?.elevated ? 'full hardware control' : 'no admin: fans and tuning are locked') },
    // ---- apps
    { id: 'apps', group: 'APPS', title: "WHAT'S USING IT", icon: '⌬', about: 'apps grouped like Task Manager, with close buttons', sel: '#panel-ops-apps', sizes: ['S', 'M', 'L', 'W', 'XL'], def: 'L', wrap: 'ops-now', gpu: true,
      mini: (size) => (D().procs ? `<div class="ob-tab"><div><span>APP</span><b>CPU</b>${size === 'M' ? '<b>RAM</b>' : ''}</div>${top('cpu', 4).map((a) => `<div><span>${app(a.name)}</span><b>${r0(a.cpu)}%</b>${size === 'M' ? `<b>${fmtBytes(a.mem)}</b>` : ''}</div>`).join('')}</div>` : wait) },
    { id: 'entities', group: 'APPS', title: 'ENTITIES', icon: '☰', about: 'every single process: end, suspend, priority, run', sel: '.panel.procs', sizes: ['S', 'L', 'W', 'XL'], def: 'W', fill: true, gpu: true,
      mini: () => big((D().procs || []).length || '--') + sub('processes running') },
    { id: 'vram', group: 'APPS', title: 'VRAM HOGS', icon: '▣', about: 'what is holding graphics memory', sel: '.ab-vram', sizes: ['S', 'M', 'L'], def: 'M', drawer: 'vram', gpu: true,
      mini(size) {
        const m = new Map(); for (const p of D().procs || []) if (p.vram > 0) m.set(p.name, (m.get(p.name) || 0) + p.vram);
        const l = [...m].sort((a, b) => b[1] - a[1]).slice(0, size === 'S' ? 3 : 4).map(([n, v]) => [app(n), fmtBytes(v)]), g = T().gpu;
        const a = big(ok(g?.memUsed) ? fmtBytes(g.memUsed) : '--') + sub('graphics memory in use');
        return size === 'S' ? (l.length ? rows(l) : a) : two(a, l.length ? rows(l) : sub('no app numbers yet'));
      } },
    { id: 'router', group: 'APPS', title: 'FILE ROUTER', icon: '⇶', about: 'auto-sort downloads', sel: '#sec-router', sizes: ['S', 'M', 'L', 'XL'], def: 'L',
      mini(size) { const r = D().router, log = (r?.log || []).slice(0, size === 'S' ? 1 : 4); return size === 'S' ? big(r ? (r.enabled ? 'ON' : 'OFF') : '--') + sub(log[0] ? `last: ${esc(log[0].newName)}` : 'no files routed yet') : rows([['watching', r ? (r.enabled ? 'yes' : 'no') : '--'], ...log.map((x) => [esc(x.newName), esc(x.rule)])]); } },
    { id: 'senses', group: 'APPS', title: 'SENSES', icon: '◐', about: 'microphone and camera privacy in detail', sel: '#sec-senses', sizes: ['S', 'L', 'XL'], def: 'L',
      mini() { const h = D().hw; if (!h) return wait; return rows([['mic', h.mic.on ? 'open' : 'sealed'], ['camera', h.cam.on ? 'open' : 'sealed'], ['apps allowed', (h.mic.apps || []).length + (h.cam.apps || []).length]]); } },
    { id: 'cards', group: 'APPS', title: 'SHORTCUTS', icon: '⌨', about: 'your shortcut deck and any cards you pinned to OPERATIONS', sel: '#view-nexus .dock', sizes: ['M', 'L', 'W'], real: ['M', 'L', 'W'], dim: { W: [4, 2] }, bare: ['W'], def: 'W' },
    { id: 'site', group: 'APPS', title: 'SITE VISITORS', icon: '◍', about: 'subashton.com visitors today', sel: '#sv-ops', sizes: ['S', 'M'], real: ['S', 'M'], def: 'S', late: true },
    // ---- deep looks
    { id: 'deep', group: 'DEEP LOOK', title: 'DEEP SCAN', icon: '⌖', about: 'why it is loud, heat flow, graphics, memory map, drives: all of it or just one part', sel: '#deep', sizes: ['S', 'M', 'L', 'XL'], def: 'XL', gpu: true, parts: '.dp-grid > .panel',
      mini(size) {
        const f = fans(), t = T(), say = f >= 5000 ? 'LOUD' : f >= 3000 ? 'AUDIBLE' : 'QUIET';
        const a = big(ok(t.cpu?.fanRpm) ? say : '--', '', f >= 5000 ? 'hot' : f >= 3000 ? 'warm' : '') + sub(f ? `fans ${f.toLocaleString()} rpm` : 'fans off or no reading');
        const c = top('cpu', 1)[0], g = top('gpu', 1)[0];
        return size === 'S' ? a : two(a, rows([['heat', `${r0(t.cpu?.temp)}° / ${r0(t.gpuTemp)}°`], ['most CPU', c ? `${app(c.name)} ${r0(c.cpu)}%` : '--'], ['most GPU', g?.gpu >= 1 ? `${app(g.name)} ${r0(g.gpu)}%` : 'idle']]));
      } },
    { id: 'sys', group: 'DEEP LOOK', title: 'MEMORY & PROCESSOR', icon: '◎', about: 'RAM and processor explained in plain English, and the RAM warning', sel: '#panel-ops-sys', sizes: ['S', 'L', 'XL'], def: 'L', drawer: 'details',
      mini: () => { const p = P(); return p ? rows([['processor', `${r0(p.cpu)}%`], ['memory', `${r0((p.mem.used / p.mem.total) * 100)}%`], ['free', fmtBytes(p.mem.total - p.mem.used)]]) : wait; } },
    { id: 'vitals', group: 'DEEP LOOK', title: 'VITAL STREAMS', icon: '☍', about: 'five live graphs', sel: '.panel.vitals', sizes: ['S', 'T', 'M', 'L', 'XL'], def: 'T', fill: true,
      mini: () => (N() ? `<div class="ob-lines">${[['CPU', 'cpu', 100], ['RAM', 'ram', 100], ['GPU', 'gpu', 100], ['NET', 'rx', 0]].map(([n, k, m]) => `<div><span>${n}</span>${spark([[N().T[k]]], m)}</div>`).join('')}</div>` : wait) },
    { id: 'mandala', group: 'DEEP LOOK', title: 'CORE MANDALA', icon: '✺', about: 'the living mandala of the whole machine', sel: '.mandala-panel', sizes: ['S', 'L', 'XL'], def: 'L', fill: true,
      mini() {
        const p = P(); if (!p) return wait;
        const ring = (r, v, c) => `<circle r="${r}" pathLength="100" class="${c}" stroke-dasharray="${Math.max(1, v || 0).toFixed(0)} 100"/>`;
        return `<svg class="ob-rings" viewBox="-50 -50 100 100"><g transform="rotate(-90)">${ring(44, (p.mem.used / p.mem.total) * 100, '')}${ring(35, p.gpu, 'b')}${ring(26, p.disk?.pct, 'c')}${ring(17, p.cpu, '')}</g></svg>`;
      } },
    { id: 'readouts', group: 'DEEP LOOK', title: 'READOUTS', icon: '◇', about: 'clocks, watts, volts and fan speeds', sel: '.ab-read', sizes: ['S', 'M', 'L'], def: 'M', drawer: 'readouts',
      mini(size) {
        const t = T(), c = [['cpu', ok(t.cpu?.clock) ? `${r0(t.cpu.clock)} MHz` : '--'], ['cpu power', ok(t.cpu?.power) ? `${r0(t.cpu.power)} W` : '--'], ['cpu fan', ok(t.cpu?.fanRpm) ? `${t.cpu.fanRpm}` : '--']];
        const g = [['gpu', ok(t.gpu?.clock) ? `${r0(t.gpu.clock)} MHz` : '--'], ['gpu power', ok(t.gpu?.power) ? `${r0(t.gpu.power)} W` : '--'], ['gpu fan', ok(t.gpuFanRpm) ? `${t.gpuFanRpm}` : '--']];
        return size === 'S' ? rows([c[0], c[1], g[0], g[1]]) : two(rows(c), rows(g));
      } },
    { id: 'trace', group: 'DEEP LOOK', title: 'TELEMETRY TRACE', icon: '⟿', about: 'temperatures, clocks, watts and fans on one graph', sel: '.ab-graph', sizes: ['M', 'L', 'XL'], def: 'L', drawer: 'readouts', fill: true,
      mini: () => (N() ? spark([[N().T.ct], [N().T.gt, 'b']], 100, 30) + sub(`${r0(T().cpu?.temp)}° cpu · ${r0(T().gpuTemp)}° gpu, last minute`) : wait) },
    // ---- maps
    { id: 'maps', group: 'MAPS', title: 'MAPS', icon: '⌗', about: 'all five maps: chips, audio, network, start-up, mic + camera', sel: '#view-chipmap', sizes: ['S', 'M', 'L', 'XL'], def: 'XL', late: true, fill: true, gpu: true,
      mini: () => btns([['map', 'chips', 'CHIPS'], ['map', 'audio', 'AUDIO'], ['map', 'net', 'NETWORK'], ['map', 'startup', 'STARTUP'], ['map', 'senses', 'MIC + CAM']]) },
    { id: 'm-audio', group: 'MAPS', title: 'MAP · AUDIO', icon: '♪', about: 'which app is making sound right now', sizes: ['S', 'M'], def: 'S', map: 'audio', poll: [2500, call('chipmapAudioNow')],
      mini(size, d) { if (!d) return wait; const l = (d.rows || []).filter((r) => r.peak > 0.003); return l.length ? rows(l.sort((a, b) => b.peak - a.peak).slice(0, 4).map((r) => [app(r.app), size === 'M' ? esc(r.device || '') : '♪'])) : big('SILENT') + sub(d.running ? 'no app is making sound' : 'the sound reader is off'); } },
    { id: 'm-net', group: 'MAPS', title: 'MAP · NETWORK', icon: '⟟', about: 'which apps are talking to the internet', sizes: ['S', 'M'], def: 'S', map: 'net', poll: [30000, call('chipmapNet')],
      mini(size, d) { if (!d) return wait; const l = (d.apps || []).map((a) => [a.app, a.remotes.filter((r) => r.where === 'net').length]).filter((a) => a[1]).sort((a, b) => b[1] - a[1]); const a = big(l.length) + sub('apps on the internet'); return size === 'S' ? a : two(a, rows(l.slice(0, 4).map(([n, c]) => [app(n), c]))); } },
    { id: 'm-startup', group: 'MAPS', title: 'MAP · STARTUP', icon: '⏻', about: 'what starts by itself', sizes: ['S', 'M'], def: 'S', map: 'startup', poll: [600000, call('chipmapStartup')],
      mini(size, d) { if (!d) return wait; const l = (d.items || []).filter((i) => i.on), a = big(l.length) + sub('things start by themselves'); return size === 'S' ? a : two(a, rows(l.slice(0, 4).map((i) => [app(i.name), esc(i.kind)]))); } },
    { id: 'm-sensors', group: 'MAPS', title: 'MAP · MIC + CAM', icon: '◔', about: 'who used the microphone or camera last', sizes: ['S', 'M'], def: 'S', map: 'senses', poll: [15000, call('chipmapSensors')],
      mini(size, d) { if (!d) return wait; const l = (d.items || []).slice(0, size === 'S' ? 3 : 4); return rows(l.map((i) => [app(i.app), i.now ? `${i.cap.toLowerCase()} now` : window.hsMapsUtil?.ago(Math.max(i.start, i.stop)) || '', i.now ? 'warm' : ''])); } },
    // ---- cards from the widget catalog (widgets.js)
    ...[['media', 'NOW PLAYING', '▶', 'what is playing, with play and skip'], ['volume', 'VOLUME', '♫', 'master volume and mute'], ['clock', 'CLOCK', '◷', 'time and date']]
      .map(([k, title, icon, about]) => ({ id: `c-${k}`, group: 'CONTROLS', title, icon, about, sizes: ['S', 'M'], def: 'S', mount(el) { el.classList.add('ob-card'); const b = document.createElement('div'); b.className = 'w-body'; el.append(b); const W = HS.cards[k]; W.mount(b); const tick = () => { try { W.update(b); } catch {} }; tick(); return { tick }; } })),
  ];
  // what the buttons inside compact widgets do
  const DO = {
    vacuum: () => HS.actions.vacuum?.(), mic: () => HS.actions.toggleMic?.(), cam: () => HS.actions.toggleCam?.(), preset: (v) => HS.actions.preset?.(v),
    cool: (v) => document.querySelector(`#cool-presets button[data-p="${v}"]`)?.click(), overlay: (v) => document.querySelector(`.seg[data-key="overlay"] button[data-v="${v}"]`)?.click(),
    map: (v) => window.hsBoard.map(v),
  };
  window.hsBoardParts = { list: L, DO };
})();
