// DEEP SCAN data: turns one reading into rows, tiles and sentences. Pure functions: no DOM, no hs.* calls, no timers,
// so the DEEP SCAN page, the SIDE DOCK module and (later) the phone app all read a reading the same way.
// Works in the browser (window.HSDeepData) and in Node (require).
//
// A reading R is { tele, deep, perf, facts, procs, hist, who }:
//   tele   HyperCore telemetry (temps, watts, fan rpm)          deep   src/deepscan.js: RAM breakdown, graphics engines per app,
//   perf   per-thread load, total RAM, network, disk totals            CPU internals, drives, network adapters, busiest processes
//   facts  src/deepscan.js static facts (RAM sticks, graphics chips, CPU name)
//   procs  the task list rows { name, cpu, mem, gpu } (optional)   hist  recent telemetry samples (optional)   who  who controls the fans (optional)
// Anything a reading does not contain comes back as null / "not available", never as an invented number.
(function (root) {
  'use strict';
  const GB = 1024 ** 3, MB = 1024 ** 2;
  const FAN_MAX = 7900;

  // ---------------- plain-words helpers ----------------
  const fmtB = (b) => b == null || !isFinite(b) ? '--' : b >= GB ? `${(b / GB).toFixed(b >= 10 * GB ? 1 : 2)} GB` : b >= MB ? `${Math.round(b / MB)} MB` : `${Math.round(b / 1024)} KB`;
  const fmtRate = (b) => b == null || !isFinite(b) ? '--' : b >= MB ? `${(b / MB).toFixed(1)} MB/s` : b >= 1024 ? `${Math.round(b / 1024)} KB/s` : `${Math.round(b)} B/s`;
  const fmtN = (n) => n == null || !isFinite(n) ? '--' : Math.round(n).toLocaleString('en-US');
  const r0 = (n) => n == null || !isFinite(n) ? '--' : Math.round(n);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const num = (v) => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v));
  const lc = (s) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));

  // what the processes actually are (lower-case, no .exe)
  const KNOWN = {
    'system': 'Windows itself: the kernel and drivers', 'memory compression': 'compressed idle memory',
    'dwm': 'draws every window on your screens', 'explorer': 'taskbar, desktop and File Explorer', 'csrss': 'core Windows process (console + windows)',
    'svchost': 'Windows background services', 'msmpeng': 'Windows Defender antivirus scanning files', 'mpdefendercoreservice': 'Windows Defender core service',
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
    'code': 'VS Code', 'node': 'Node.js script', 'powershell': 'a PowerShell script (the DEEP SCAN reader is one; it quits 25 s after the last request)', 'idle': 'unused processor time',
  };
  const ENGINE = {
    '3d': ['3D', 'drawing games, apps, the desktop and web pages'], 'copy': ['COPY', 'moving data between RAM and the card'],
    'videodecode': ['VIDEO DECODE', 'playing video (YouTube, Twitch, Netflix) without using the CPU'], 'videoencode': ['VIDEO ENCODE', 'recording or streaming (OBS, Discord, ShadowPlay, phone SHRINK)'],
    'compute': ['COMPUTE', 'AI, physics and other calculations'], 'videoprocessing': ['VIDEO PROCESSING', 'scaling and colour of video'],
    'legacyoverlay': ['OVERLAY', 'legacy overlays'], 'gdi render': ['GDI', 'legacy Windows drawing'], 'security': ['SECURITY', 'protected video playback'],
    'vr': ['VR', 'headset output'], 'other': ['OTHER', 'other work'], 'ofa_0': ['OPTICAL FLOW', 'frame generation / motion estimation'],
  };
  const engName = (k) => (ENGINE[k] || ENGINE[String(k).replace(/_\d+$/, '')] || [String(k).toUpperCase(), ''])[0];
  const engNote = (k) => (ENGINE[k] || ENGINE[String(k).replace(/_\d+$/, '')] || ['', ''])[1];
  const engType = (k) => String(k).startsWith('compute') ? 'compute' : k;
  const pretty = (n) => String(n || '?').replace(/\.exe$/i, '');
  const what = (n) => KNOWN[String(n || '').toLowerCase().replace(/\.exe$/i, '')] || '';

  // which kind of program a process is (for "which categories hold RAM"). First match wins.
  const CATS = [
    ['Browsers and web views', /^(chrome|msedge|msedgewebview2|firefox|brave|opera|vivaldi|iexplore|webview2)/i],
    ['Games and launchers', /^(steam|steamwebhelper|epic|riot|valorant|fortnite|roblox|reliccardinal|eac|battle\.net|origin|ubisoft|gog|minecraft|javaw|leagueclient|league of legends)/i],
    ['Video, music and design', /^(obs|resolume|avenue|rekordbox|ffmpeg|spotify|vlc|blender|premiere|afterfx|photoshop|illustrator|davinci|resolve|audacity|ableton|serato|touchdesigner|handbrake|vegas)/i],
    ['Chat and calls', /^(discord|slack|teams|ms-teams|zoom|whatsapp|telegram|signal|skype)/i],
    ['HYPERSPACE', /^(hyperspace|hypercore)/i],
    ['Coding and scripts', /^(?:(?:code|node|cmd|conhost|git|java|javaw|wt|bash|npm|cargo|rustc|claude|electron)|(?:powershell|pwsh|python|devenv|dotnet|windowsterminal)\w*)$/i],
    ['Windows and drivers', /^(system|registry|memory compression|dwm|explorer|csrss|smss|wininit|winlogon|services|lsass|lsaiso|svchost|msmpeng|mpdefender|nissrv|securityhealth|searchindexer|searchhost|searchapp|startmenuexperiencehost|shellexperiencehost|textinputhost|tiworker|trustedinstaller|wmiprvse|runtimebroker|audiodg|sihost|ctfmon|fontdrvhost|compattelrunner|taskhostw|backgroundtaskhost|applicationframehost|systemsettings|widgets|nvidia|nvcontainer|nvdisplay|nvsphelper|rtk|killer|intelaudio|igfx|amd|realtek|wudfhost|dllhost|spoolsv|dashost|smartscreen|msiexec|usocoreworker|ngciso|ngcsvc|unsecapp|useroobebroker)/i],
  ];
  const categoryOf = (name) => { const n = String(name || '').replace(/\.exe$/i, ''); for (const [c, re] of CATS) if (re.test(n)) return c; return 'Other apps'; };

  // sum a list of process rows by lower-case name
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
  const T = (R) => (R && R.tele) || {};
  const IDLE = /^(system idle process|idle)$/i;

  // ---------------- graphics ----------------
  function adapters(R) {
    const d = R.deep && R.deep.gpu;
    if (!d || !d.adapters) return [];
    const names = ((R.facts && R.facts.gpus) || []).map((g) => g.name);
    const discreteName = names.find((n) => /nvidia|geforce|rtx|gtx|radeon rx|arc a/i.test(n));
    const igpName = names.find((n) => /intel|iris|uhd|radeon\(tm\) graphics|vega/i.test(n) && n !== discreteName);
    const list = d.adapters.map((a) => ({ ...a, busy: Math.max(0, ...Object.values(a.eng || {})), mem: (a.ded || 0) + (a.shared || 0) }))
      .filter((a) => a.busy > 0 || a.mem > 48 * MB);
    // which chip is which: the card is the one whose own memory matches what the card itself reports (telemetry),
    // else the one with the most memory of its own; the one that only borrows RAM is the built-in graphics
    const tm = T(R).gpu && T(R).gpu.memUsed, tmB = tm == null ? null : tm > 1e7 ? tm : tm * MB;
    const own = list.filter((a) => (a.ded || 0) > 16 * MB);
    const card = tmB != null && own.length ? [...own].sort((a, b) => Math.abs(a.ded - tmB) - Math.abs(b.ded - tmB))[0] : [...own].sort((a, b) => b.ded - a.ded)[0];
    for (const a of list) {
      if (a === card) { a.kind = 'card'; a.label = discreteName || 'Graphics card'; }
      else if ((a.shared || 0) > 32 * MB || a.busy > 0) { a.kind = 'igpu'; a.label = igpName || 'Built-in graphics'; }
      else { a.kind = 'other'; a.label = 'Other display adapter'; }
    }
    return list.sort((a, b) => (a.kind === 'card' ? -1 : 0) - (b.kind === 'card' ? -1 : 0));
  }
  function gpuApps(R) {
    const ads = adapters(R);
    const kindOf = (luid) => (ads.find((a) => a.luid === luid) || {}).kind || '';
    const m = new Map();
    for (const a of (R.deep && R.deep.gpu && R.deep.gpu.apps) || []) {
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

  // ---------------- memory ----------------
  function ramSplit(R) {
    const d = R.deep && R.deep.mem, f = R.facts, p = R.perf;
    const total = p && p.mem && p.mem.total;
    if (!d || !total) return null;
    const installed = f && f.installed && f.sticks && f.sticks.length ? f.sticks.reduce((a, s) => a + (s.size || 0), 0) : total;
    const reserved = Math.max(0, installed - total);
    const standby = (d.standbyNormal || 0) + (d.standbyReserve || 0) + (d.standbyCore || 0);
    const free = Math.max(0, d.free || 0);
    const modified = Math.max(0, d.modified || 0);
    const inUse = Math.max(0, total - (d.avail || 0) - modified);
    const apps = groupBy(R.deep.procs, ['priv', 'ws', 'commit', 'cpu', 'faults', 'th', 'h', 'io']).filter((a) => a.name.toLowerCase() !== 'memory compression').sort((a, b) => b.priv - a.priv);
    const top = apps.slice(0, 6).map((a) => ({ name: a.name, size: a.priv }));
    const compressed = R.deep.compressed || 0;
    const kernel = (d.nonPagedPool || 0) + (d.driverRes || 0);
    const rest = Math.max(0, inUse - top.reduce((a, t) => a + t.size, 0) - compressed - kernel);
    return { installed, total, reserved, standby, free, modified, inUse, top, compressed, kernel, rest, apps, avail: d.avail || 0 };
  }

  // the per-module split is an ESTIMATE: Windows reports how much each app holds, never which memory module it is on
  const STICK_NOTE = {
    even: 'ESTIMATE. Per-app totals are measured. The split between modules is not: the memory controllers spread every app evenly over both modules, and Windows does not report which module holds what.',
    mixed: 'ESTIMATE. Per-app totals are measured. The split between modules is worked out from module size. Windows does not report which module holds what.',
    single: 'One module installed, so everything is on it.',
    unknown: 'Module details are not available yet, so no split by module is shown.',
  };
  function stickSplit(R) {
    const rs = ramSplit(R);
    const sticks = ((R.facts && R.facts.sticks) || []).filter((s) => (s.size || 0) > 0);
    if (!rs) return null;
    const sum = sticks.reduce((a, s) => a + s.size, 0);
    const even = sticks.length > 1 && sticks.every((s) => s.size === sticks[0].size);
    const mode = !sticks.length ? 'unknown' : sticks.length === 1 ? 'single' : even ? 'even' : 'mixed';
    const modules = sticks.map((s, i) => { const share = s.size / sum; return { i, slot: s.slot || `Slot ${i + 1}`, maker: s.maker || '', part: s.part || '', size: s.size, speed: s.conf || s.speed || 0, share, estInUse: rs.inUse * share, estStandby: rs.standby * share, estFree: rs.free * share }; });
    return { mode, estimate: mode === 'even' || mode === 'mixed', note: STICK_NOTE[mode], modules };
  }

  // ---------------- verdict ----------------
  function fanBand(rpm) {
    if (!rpm) return ['OFF', 'Fans stopped'];
    const b = rpm < 2200 ? 'LOW' : rpm < 3600 ? 'MODERATE' : rpm < 5000 ? 'ELEVATED' : rpm < 6500 ? 'HIGH' : 'MAXIMUM';
    return [b, `Faster fan: ${fmtN(rpm)} rpm, ${r0(Math.min(100, rpm / FAN_MAX * 100))}% of ${fmtN(FAN_MAX)} rpm`];
  }
  function state(R) {
    const t = T(R);
    const rpm = Math.max((t.cpu && t.cpu.fanRpm) || 0, t.gpuFanRpm || 0);
    const hot = Math.max((t.cpu && t.cpu.temp) || 0, (t.gpuTemp || 0) + 5);
    const w = ((t.cpu && t.cpu.power) || 0) + ((t.gpu && t.gpu.power) || 0);
    if (!R.tele) return { k: 'wait', w: 'NO SENSORS', d: '' };
    if (rpm >= 6500 || hot >= 95) return { k: 'scream', w: 'NEAR LIMIT' };
    if (rpm >= 4500 || hot >= 85 || w >= 90) return { k: 'hot', w: 'HIGH LOAD' };
    if (rpm >= 2600 || hot >= 72 || w >= 40) return { k: 'busy', w: 'MODERATE LOAD' };
    return { k: 'calm', w: 'LOW LOAD' };
  }
  // ranked causes with the evidence behind each one; anything worked out rather than measured says "likely".
  // held = the title that was on top last time (steady: it stays on top until another beats it by 20%)
  function causes(R, held) {
    const t = T(R), g = t.gpu || {}, out = [];
    const procs = groupBy(R.procs || [], ['cpu', 'mem', 'gpu', 'vram']);
    const topCpu = [...procs].filter((p) => !IDLE.test(p.name)).sort((a, b) => b.cpu - a.cpu)[0];
    const ga = gpuApps(R);
    const top3d = [...ga].filter((a) => a.card3d > 1).sort((a, b) => b.card3d - a.card3d)[0]
      || [...ga].filter((a) => (a.eng['3d'] || 0) > 1).sort((a, b) => (b.eng['3d'] || 0) - (a.eng['3d'] || 0))[0]
      || [...procs].sort((a, b) => (b.gpu || 0) - (a.gpu || 0))[0];
    const cw = t.cpu && t.cpu.power, gw = g.power, ct = t.cpu && t.cpu.temp, gt = t.gpuTemp;
    const rpm = Math.max((t.cpu && t.cpu.fanRpm) || 0, t.gpuFanRpm || 0);
    const cpuX = R.deep && R.deep.cpu, hist = R.hist || [], perfCpu = R.perf && R.perf.cpu;

    if (gw != null && (gw >= 18 || (g.util || 0) >= 35)) {
      const app = top3d ? `${pretty(top3d.name)}${what(top3d.name) ? ` (${what(top3d.name)})` : ''}` : 'An app';
      const e3 = top3d && (top3d.card3d || (top3d.eng && top3d.eng['3d']));
      out.push({ s: gw * 1.15 + (gt > 75 ? 12 : 0), k: 'gpu', t: 'Graphics card under high load', area: 'gpu',
        why: `${app} keeps it busy${e3 ? ` (3D engine ${Math.round(e3)}%)` : ''}. Nearly all of that power becomes heat, which the fans must remove.`,
        ev: [`${r0(gw)} W of ${r0(g.powerLimit) || '?'} W`, gt != null && `${gt}°C`, g.util != null && `${r0(g.util)}% busy`, g.clock && `${r0(g.clock)} MHz`] });
    }
    if (cw != null && (cw >= 20 || (perfCpu || 0) >= 45)) {
      const app = topCpu ? `${pretty(topCpu.name)}${what(topCpu.name) ? ` (${what(topCpu.name)})` : ''}` : 'background work';
      const boost = cpuX && cpuX.perfPct > 105 && cpuX.freq ? ` Turbo boost is active at about ${(cpuX.freq * cpuX.perfPct / 100 / 1000).toFixed(1)} GHz, which raises power draw.` : '';
      out.push({ s: cw + (ct > 85 ? 12 : 0), k: 'cpu', t: 'Processor under high load', area: 'cpu',
        why: `Mostly ${app}${topCpu ? ` at ${r0(topCpu.cpu)}% of the whole chip` : ''}.${boost}`,
        ev: [`${r0(cw)} W`, ct != null && `${ct}°C`, R.perf && `${r0(perfCpu)}% busy`] });
    }
    if (g.throttle && g.throttle.length) {
      out.push({ s: 40, k: 'hot', t: 'Graphics card is throttling', area: 'gpu',
        why: `Limited by: ${g.throttle.join(', ')}. It reduces its speed to stay within its temperature or power limit.`, ev: [gt != null && `${gt}°C`, gw != null && `${r0(gw)} W`] });
    }
    if (ct != null && ct >= 90) out.push({ s: 45, k: 'hot', t: 'Processor near its thermal limit', area: 'cooling', why: 'Above 90°C fan speed rises to maximum and the processor may reduce its clock speed. Expected under sustained load; clean vents or a cooling pad lower it.', ev: [`${ct}°C`] });
    // fans still loud after the load stopped: they follow temperature, which lags behind the work
    const ago = hist.find((h) => h.t >= Date.now() - 75e3);
    if (rpm > 3600 && (cw ?? 0) + (gw ?? 0) < 25 && ago && ((ago.ct ?? 0) > (ct ?? 0) + 6 || (ago.gt ?? 0) > (gt ?? 0) + 6 || (ago.cw ?? 0) + (ago.gw ?? 0) > (cw ?? 0) + (gw ?? 0) + 20)) {
      out.push({ s: 30, k: 'fan', likely: true, t: 'Residual heat from earlier load', area: 'cooling',
        why: `The load has ended but the heatsink is still warm (CPU was ${r0(ago.ct)}°C, now ${r0(ct)}°C). Fan speed follows temperature, so it falls gradually.`, ev: [`${fmtN(rpm)} rpm`] });
    }
    const who = R.who;
    if (who && /MAX/.test(who.who) && rpm > 4500) out.push({ s: 50, k: 'fan', t: who.k === 'safety' ? 'Overheat protection is holding the fans at maximum' : 'Fans are set to maximum', area: 'cooling', why: who.sub || '', ev: [`${fmtN(rpm)} rpm`] });
    for (const a of adapters(R)) {
      const dec = a.eng.videodecode || 0, enc = a.eng.videoencode || 0;
      const owner = (k) => ga.filter((x) => (x.eng[k] || 0) > 1).sort((x, y) => (y.eng[k] || 0) - (x.eng[k] || 0))[0];
      if (enc >= 3) { const o = owner('videoencode'); out.push({ s: 8 + enc / 4, k: 'vid', t: 'Video encoder active', area: 'gpu', why: `${o ? pretty(o.name) : 'An app'} is using the video encoder on the ${a.kind === 'card' ? 'graphics card' : 'built-in graphics'}. This adds little heat.`, ev: [`encode ${r0(enc)}%`] }); }
      if (dec >= 3) { const o = owner('videodecode'); out.push({ s: 4 + dec / 6, k: 'vid', t: 'Video decoder active', area: 'gpu', why: `${o ? pretty(o.name) : 'An app'} is decoding video on the ${a.kind === 'card' ? 'graphics card' : 'built-in graphics'}: hardware decoding, with very little heat.`, ev: [`decode ${r0(dec)}%`] }); }
    }
    const rs = ramSplit(R), m = R.deep && R.deep.mem;
    if (rs && m) {
      const usedPct = (rs.inUse / rs.total) * 100;
      if (usedPct >= 88 || (m.hardFaults || 0) > 400) {
        const big = rs.apps[0];
        out.push({ s: 25 + (m.hardFaults || 0) / 60, k: 'ram', t: 'Memory nearly full', area: 'memory', why: `Windows is fetching from the SSD ${fmtN(m.hardFaults)} times a second because memory is short. Largest app: ${big ? `${big.name} ${fmtB(big.priv)}` : '?'}. This causes stutter rather than heat.`, ev: [`${r0(usedPct)}% in use`, `${fmtB(rs.avail)} available`] });
      }
    }
    const disk = ((R.deep && R.deep.disks) || []).find((x) => (x.busy || 0) > 70 && !R.deep.first);
    if (disk) { const io = groupBy(R.deep.ioProcs, ['io'])[0]; out.push({ s: 12, k: 'disk', t: `Drive ${disk.name.replace(/^\d+\s*/, '').toUpperCase()} at high utilization`, area: 'drives', why: `${io ? `${io.name} is moving ${fmtRate(io.io)}` : 'Something is reading or writing a lot'}. This slows loading but adds little heat.`, ev: [`${r0(disk.busy)}% busy`] }); }
    // well-known background chores
    for (const [n, msg] of [['msmpeng', 'Windows Defender is scanning'], ['tiworker', 'Windows Update is installing'], ['searchindexer', 'Windows is indexing files for search'], ['compattelrunner', 'Windows is running a compatibility scan'], ['wmiprvse', 'Frequent hardware queries (WMI)']]) {
      const p = procs.find((x) => x.name.toLowerCase() === n);
      if (p && p.cpu >= 6) out.push({ s: 6 + p.cpu / 2, k: 'bg', t: msg, area: 'cpu', why: `${pretty(p.name)} is using ${r0(p.cpu)}% of the processor in the background. It stops when the task completes.`, ev: [`${r0(p.cpu)}% CPU`] });
    }
    if (R.perf && R.perf.battery && R.perf.battery.charging && (R.perf.battery.pct ?? 100) < 90) out.push({ s: 5, k: 'bg', likely: true, t: 'Battery charging', area: 'cooling', why: 'Charging adds a small amount of heat.', ev: [`${r0(R.perf.battery.pct)}%`] });
    out.sort((a, b) => b.s - a.s);
    const cur = out.findIndex((c) => c.t === held);
    if (cur > 0 && out[cur].s * 1.2 >= out[0].s) out.unshift(...out.splice(cur, 1));
    return out;
  }
  // one plain sentence for the dock and the phone: state + main cause (or "no significant load")
  function verdictLine(R, held) {
    const st = state(R);
    if (st.k === 'wait') return { k: 'wait', text: R.deep ? 'No temperature sensors yet' : 'Reading the sensors', area: null };
    const list = causes(R, held), t = T(R);
    if (!list.length || st.k === 'calm') return { k: st.k, text: `${st.w.toLowerCase().replace(/^./, (c) => c.toUpperCase())}: nothing is pushing the hardware`, area: null, state: st.w };
    return { k: st.k, text: `${st.w.toLowerCase().replace(/^./, (c) => c.toUpperCase())}: ${lc(list[0].t)}`, area: list[0].area || null, state: st.w, cause: list[0].t, fan: Math.max((t.cpu && t.cpu.fanRpm) || 0, t.gpuFanRpm || 0) };
  }

  // ---------------- the six areas ----------------
  const AREAS = [
    { id: 'cpu', title: 'CPU', long: 'PROCESSOR', glyph: '✺', about: 'load of every thread, which apps use it, clock, temperature and power' },
    { id: 'gpu', title: 'GPU', long: 'GRAPHICS', glyph: '▣', about: 'graphics engines, which app uses which, video memory, temperature and power' },
    { id: 'memory', title: 'MEMORY', long: 'MEMORY', glyph: '▦', about: 'which apps and kinds of program hold RAM, standby and free memory, the modules' },
    { id: 'drives', title: 'DRIVES', long: 'STORAGE', glyph: '⛁', about: 'read and write activity per drive and the busiest programs' },
    { id: 'network', title: 'NETWORK', long: 'NETWORK', glyph: '⇅', about: 'download and upload per adapter' },
    { id: 'cooling', title: 'COOLING', long: 'COOLING', glyph: '♨', about: 'temperatures, fans, power, heat flow and what is driving them' },
  ];
  const AREA_IDS = AREAS.map((a) => a.id);
  const statusOf = (pct) => pct == null ? 'na' : pct >= 90 ? 'hot' : pct >= 60 ? 'busy' : 'ok';
  const NA = 'not available';

  // processes by CPU: the busiest-by-CPU list the reader sends, plus its by-memory list and the task list, summed by name
  function cpuApps(R) {
    const d = R.deep || {};
    const seen = new Map();
    for (const p of [...(d.topCpu || []), ...(d.procs || [])]) if (!seen.has(p.pid)) seen.set(p.pid, p);
    let rows = [...seen.values()];
    if (!rows.length) rows = (R.procs || []).map((p) => ({ name: p.name, cpu: p.cpu, priv: p.mem }));
    return groupBy(rows, ['cpu', 'priv']).filter((a) => !IDLE.test(a.name)).sort((a, b) => b.cpu - a.cpu);
  }
  function gpuUtil(R) {
    const t = T(R), a = num(t.gpu && t.gpu.util), b = num(R.perf && R.perf.gpu);
    const ads = adapters(R), c = ads.length ? Math.max(...ads.map((x) => x.busy || 0)) : null;
    const v = [a, b, c].filter((x) => x != null);
    return v.length ? Math.max(...v) : null;
  }
  function diskBusy(R) {
    const ds = (R.deep && R.deep.disks) || [];
    if (ds.length && !R.deep.first) return Math.max(0, ...ds.map((d) => d.busy || 0));
    return num(R.perf && R.perf.disk && R.perf.disk.pct);
  }
  function netNow(R) {
    const n = R.perf && R.perf.net;
    const ads = ((R.deep && R.deep.net) || []);
    const rx = n ? num(n.rx) : ads.length ? ads.reduce((a, x) => a + (x.rx || 0), 0) : null;
    const tx = n ? num(n.tx) : ads.length ? ads.reduce((a, x) => a + (x.tx || 0), 0) : null;
    const link = Math.max(0, ...ads.filter((x) => (x.rx || 0) + (x.tx || 0) > 0 || ads.length === 1).map((x) => (x.bw || 0) / 8));
    return { rx, tx, link: link || null };
  }

  // one tile of the overview (and one row of the dock): value now, a one-line summary, the top app, and what to graph
  function tile(R, id) {
    const t = T(R), area = AREAS.find((a) => a.id === id);
    const base = { id, title: area.title, glyph: area.glyph, ok: false, status: 'na', big: '--', sub: NA, pct: null, top: null, spark: null };
    if (id === 'cpu') {
      const p = R.perf, x = R.deep && R.deep.cpu, apps = cpuApps(R);
      const ghz = x && x.freq && x.perfPct ? x.freq * x.perfPct / 100 / 1000 : null;
      if (!p || p.cpu == null) return { ...base, sub: NA };
      const parts = [ghz != null ? `${ghz.toFixed(1)} GHz` : null, t.cpu && t.cpu.temp != null ? `${t.cpu.temp}°C` : null, t.cpu && t.cpu.power != null ? `${r0(t.cpu.power)} W` : null].filter(Boolean);
      const a = apps[0];
      return { ...base, ok: true, pct: p.cpu, big: `${r0(p.cpu)}%`, status: statusOf(p.cpu), sub: parts.join(' · ') || `${(p.cores || []).length} threads`, top: a && a.cpu >= 0.5 ? { name: a.name, text: `${a.cpu.toFixed(a.cpu >= 10 ? 0 : 1)}%` } : null, spark: { v: p.cpu, min: 0, max: 100 } };
    }
    if (id === 'gpu') {
      const u = gpuUtil(R);
      if (u == null) return base;
      const ga = gpuApps(R), a = ga[0], g = t.gpu || {};
      const card = adapters(R).find((x) => x.kind === 'card');
      const vram = card ? card.ded : null;
      const parts = [t.gpuTemp != null ? `${t.gpuTemp}°C` : null, g.power != null ? `${r0(g.power)} W` : null, vram != null ? `${fmtB(vram)} VRAM` : null].filter(Boolean);
      const eng = a ? Object.entries(a.eng).sort((x, y) => y[1] - x[1])[0] : null;
      return { ...base, ok: true, pct: u, big: `${r0(u)}%`, status: statusOf(u), sub: parts.join(' · ') || 'graphics engines', top: a && a.load >= 1 ? { name: a.name, text: `${engName(eng[0])} ${r0(eng[1])}%` } : a && a.ded > 64 * MB ? { name: a.name, text: `${fmtB(a.ded)} VRAM` } : null, spark: { v: u, min: 0, max: 100 } };
    }
    if (id === 'memory') {
      const rs = ramSplit(R), m = R.perf && R.perf.mem;
      if (!rs && !(m && m.total)) return base;
      const used = rs ? rs.inUse : m.used, total = rs ? rs.total : m.total, pct = used / total * 100;
      const a = rs && rs.apps[0];
      return { ...base, ok: true, pct, big: `${r0(pct)}%`, status: statusOf(pct), sub: `${fmtB(used)} of ${fmtB(total)}${rs ? ` · ${fmtB(rs.avail)} available` : ''}`, top: a ? { name: a.name, text: fmtB(a.priv) } : null, spark: { v: pct, min: 0, max: 100 } };
    }
    if (id === 'drives') {
      const b = diskBusy(R), ds = (R.deep && R.deep.disks) || [], dk = R.perf && R.perf.disk;
      if (b == null && !ds.length) return base;
      const rd = ds.length ? ds.reduce((a, x) => a + (x.read || 0), 0) : dk && dk.read, wr = ds.length ? ds.reduce((a, x) => a + (x.write || 0), 0) : dk && dk.write;
      const io = groupBy((R.deep && R.deep.ioProcs) || [], ['io']).sort((x, y) => y.io - x.io)[0];
      return { ...base, ok: true, pct: b, big: b == null ? '--' : `${r0(b)}%`, status: statusOf(b), sub: `read ${fmtRate(rd)} · write ${fmtRate(wr)}`, top: io && io.io > 1024 ? { name: io.name, text: `${fmtRate(io.io)} (disk + network)` } : null, spark: { v: b, min: 0, max: 100 } };
    }
    if (id === 'network') {
      const n = netNow(R);
      if (n.rx == null && n.tx == null) return base;
      const tot = (n.rx || 0) + (n.tx || 0), pct = n.link ? clamp(tot / n.link * 100, 0, 100) : null;
      return { ...base, ok: true, pct, big: fmtRate(tot), status: statusOf(pct), sub: `down ${fmtRate(n.rx)} · up ${fmtRate(n.tx)}`, top: null, topNote: 'per app: not available', spark: { v: tot, min: 0, max: 0 } };
    }
    if (id === 'cooling') {
      const rpm = Math.max((t.cpu && t.cpu.fanRpm) || 0, t.gpuFanRpm || 0), known = (t.cpu && t.cpu.fanRpm != null) || t.gpuFanRpm != null;
      const hot = Math.max((t.cpu && t.cpu.temp) ?? -1, t.gpuTemp ?? -1);
      if (!R.tele || (hot < 0 && !known)) return { ...base, sub: 'needs the HYPERSPACE core (run as admin for CPU temperature and fans)' };
      const band = known ? fanBand(rpm)[0] : null;
      const why = causes(R)[0];
      return { ...base, ok: true, pct: hot >= 0 ? hot : null, big: hot >= 0 ? `${r0(hot)}°C` : band || '--', status: hot < 0 ? 'ok' : hot >= 90 ? 'hot' : hot >= 75 ? 'busy' : 'ok',
        sub: [t.cpu && t.cpu.temp != null ? `CPU ${t.cpu.temp}°` : null, t.gpuTemp != null ? `GPU ${t.gpuTemp}°` : null, known ? `fans ${band.toLowerCase()} · ${fmtN(rpm)} rpm` : null].filter(Boolean).join(' · '),
        top: why && state(R).k !== 'calm' ? { name: why.t, text: '' } : null, spark: { v: hot >= 0 ? hot : null, min: 30, max: 100 } };
    }
    return base;
  }
  const overview = (R) => AREAS.map((a) => tile(R, a.id));

  // ---------------- detail rows per area ----------------
  function detailCpu(R) {
    const p = R.perf || {}, x = (R.deep && R.deep.cpu) || {}, sy = (R.deep && R.deep.sys) || {}, t = T(R), fc = R.facts && R.facts.cpu;
    const cores = (p.cores || []).map((v, i) => ({ i, pct: num(v) }));
    const apps = cpuApps(R);
    const ghz = x.freq && x.perfPct ? x.freq * x.perfPct / 100 / 1000 : null;
    return {
      name: fc ? `${fc.name}`.replace(/\(R\)|\(TM\)|CPU|\d+th Gen/gi, '').replace(/\s+/g, ' ').trim() : null, cores: fc && fc.cores, threadCount: fc && fc.threads || cores.length || null,
      total: num(p.cpu), threads: cores, ghz, turbo: !!(x.perfPct > 100), temp: num(t.cpu && t.cpu.temp), watts: num(t.cpu && t.cpu.power), fan: num(t.cpu && t.cpu.fanRpm),
      queue: num(sy.queue), switches: num(sy.ctx), driver: x.dpc != null ? x.dpc + (x.intr || 0) : null, processes: num(sy.processes),
      apps: apps.slice(0, 12).map((a) => ({ name: a.name, n: a.n, cpu: a.cpu, mem: a.priv, note: what(a.name) })),
    };
  }
  function detailGpu(R) {
    const t = T(R), g = t.gpu || {}, ads = adapters(R), ga = gpuApps(R);
    const engines = [];
    for (const a of ads.filter((x) => x.kind !== 'other')) {
      const eng = {};
      for (const [k, v] of Object.entries(a.eng || {})) { const tp = engType(k); eng[tp] = Math.max(eng[tp] || 0, v); }
      for (const [k, v] of Object.entries(eng).sort((x, y) => y[1] - x[1])) {
        const users = ga.map((ap) => ({ name: ap.name, v: ap.on[a.kind] ? ap.on[a.kind][k] || 0 : 0 })).filter((u) => u.v >= 1).sort((x, y) => y.v - x.v).slice(0, 5);
        engines.push({ chip: a.kind, chipLabel: a.kind === 'card' ? 'CARD' : 'BUILT-IN', key: k, name: engName(k), note: engNote(k), pct: v, users });
      }
    }
    const card = ads.find((x) => x.kind === 'card'), igp = ads.find((x) => x.kind === 'igpu');
    const bytes = (v) => v == null ? null : v > 1e7 ? v : v * MB;
    return {
      util: gpuUtil(R), temp: num(t.gpuTemp), watts: num(g.power), powerLimit: num(g.powerLimit), clock: num(g.clock), memClock: num(g.memClock), fan: num(t.gpuFanRpm), throttle: g.throttle || [],
      card: card ? { label: card.label, busy: card.busy, ded: card.ded, shared: card.shared } : null, igpu: igp ? { label: igp.label, busy: igp.busy, shared: igp.shared } : null,
      vram: card ? card.ded : bytes(g.memUsed), vramTotal: bytes(g.memTotal) || ((R.facts && R.facts.gpus) || []).find((x) => card && x.name === card.label)?.ram || null,
      engines,
      apps: ga.map((a) => ({ name: a.name, n: a.n, on: a.kinds.has('card') && a.kinds.has('igpu') ? 'BOTH' : a.kinds.has('card') ? 'CARD' : a.kinds.has('igpu') ? 'BUILT-IN' : '--', load: a.load, ded: a.ded, shared: a.shared, eng: Object.entries(a.eng).filter(([, v]) => v >= 0.5).sort((x, y) => y[1] - x[1]).map(([k, v]) => ({ key: k, name: engName(k), pct: v })), note: what(a.name) })),
    };
  }
  function detailMemory(R) {
    const rs = ramSplit(R), m = R.deep && R.deep.mem;
    if (!rs || !m) return null;
    const total = rs.total, share = (b) => (total ? b / total * 100 : 0);
    // what the memory is in (state)
    const states = [
      { k: 'inuse', name: 'In use by apps and Windows', size: rs.inUse, note: 'Task Manager\'s "In use"' },
      { k: 'modified', name: 'Modified (waiting to be saved)', size: rs.modified, note: 'Changed data that must be written to the page file before it can be reused' },
      { k: 'standby', name: 'Standby (cached files)', size: rs.standby, note: 'Recently used files kept ready. Counts as available: released the moment an app needs it' },
      { k: 'free', name: 'Free', size: rs.free, note: 'Completely empty, zeroed and ready' },
    ].map((s) => ({ ...s, pct: share(s.size) }));
    // which kind of program holds it
    const cats = new Map();
    for (const a of rs.apps) { const c = categoryOf(a.name); const e = cats.get(c) || { name: c, size: 0, n: 0, apps: [] }; e.size += a.priv; e.n += a.n; e.apps.push(a.name); cats.set(c, e); }
    const kernel = { name: 'Windows kernel and drivers (never paged out)', size: rs.kernel }, comp = { name: 'Compressed memory', size: rs.compressed };
    const categories = [...cats.values(), ...(kernel.size > 0 ? [{ ...kernel, n: 0, apps: [], kernel: true }] : []), ...(comp.size > 0 ? [{ ...comp, n: 0, apps: [], kernel: true }] : [])]
      .sort((a, b) => b.size - a.size).map((c) => ({ ...c, pct: share(c.size), top: c.apps.slice(0, 3) }));
    const maxApp = rs.apps[0] ? rs.apps[0].priv : 1;
    return {
      total, installed: rs.installed, reserved: rs.reserved, inUse: rs.inUse, avail: rs.avail, pct: share(rs.inUse),
      states, categories,
      apps: rs.apps.slice(0, 30).map((a) => ({ name: a.name, n: a.n, priv: a.priv, shared: Math.max(0, a.ws - a.priv), commit: a.commit, faults: a.faults, th: a.th, pct: share(a.priv), bar: a.priv / maxApp * 100, note: what(a.name), cat: categoryOf(a.name) })),
      sticks: stickSplit(R),
      committed: m.committed, commitLimit: m.commitLimit, hardFaults: m.hardFaults, softFaults: m.faults, standbyLife: m.standbyLife, pagedPool: m.pagedPool, nonPagedPool: m.nonPagedPool,
    };
  }
  function detailDrives(R) {
    const d = R.deep || {}, first = !!d.first;
    const drives = (d.disks || []).map((k) => ({ name: (k.name || '').replace(/^\d+\s*/, '').toUpperCase() || k.name, busy: first ? null : k.busy, read: k.read, write: k.write, queue: k.queue, lat: k.lat }));
    const io = groupBy(d.ioProcs || [], ['io']).sort((a, b) => b.io - a.io).filter((a) => a.io > 0).slice(0, 10).map((a) => ({ name: a.name, io: a.io, note: what(a.name) }));
    return { first, drives, procs: io, procNote: 'Windows counts disk and network traffic together per app, so this is the busiest apps for both. A per-drive split by app is not available.' };
  }
  function detailNetwork(R) {
    const d = R.deep || {}, n = netNow(R);
    const adaptersL = (d.net || []).filter((x) => (x.rx || 0) + (x.tx || 0) > 0 || (x.bw || 0) > 0).map((x) => ({ name: x.name.replace(/\[r\]|\(r\)/gi, '').replace(/\s+/g, ' ').trim(), rx: x.rx, tx: x.tx, link: x.bw ? x.bw / 8 : null, pct: x.bw ? clamp(((x.rx || 0) + (x.tx || 0)) / (x.bw / 8) * 100, 0, 100) : null }))
      .sort((a, b) => ((b.rx || 0) + (b.tx || 0)) - ((a.rx || 0) + (a.tx || 0)));
    const io = groupBy(d.ioProcs || [], ['io']).sort((a, b) => b.io - a.io).filter((a) => a.io > 0).slice(0, 6).map((a) => ({ name: a.name, io: a.io }));
    return { rx: n.rx, tx: n.tx, link: n.link, adapters: adaptersL, procs: io, procNote: 'Per-app network use is not available: Windows reports it together with disk activity (see DRIVES).' };
  }
  function detailCooling(R, held) {
    const t = T(R), g = t.gpu || {}, rpm = Math.max((t.cpu && t.cpu.fanRpm) || 0, t.gpuFanRpm || 0);
    const known = (t.cpu && t.cpu.fanRpm != null) || t.gpuFanRpm != null;
    const list = causes(R, held);
    return {
      cpuTemp: num(t.cpu && t.cpu.temp), gpuTemp: num(t.gpuTemp), cpuW: num(t.cpu && t.cpu.power), gpuW: num(g.power), cpuFan: num(t.cpu && t.cpu.fanRpm), gpuFan: num(t.gpuFanRpm),
      fan: known ? fanBand(rpm) : null, rpm, fanPct: clamp(rpm / FAN_MAX * 100, 0, 100), state: state(R), causes: list.slice(0, 6), who: R.who || null, throttle: g.throttle || [],
    };
  }
  const detail = (R, id, held) => ({ cpu: detailCpu, gpu: detailGpu, memory: detailMemory, drives: detailDrives, network: detailNetwork, cooling: detailCooling }[id] || (() => null))(R, held);

  // a number for each area (0..100 or raw) to remember for the 2-minute sparklines
  function sample(R) {
    const o = {};
    for (const a of AREAS) { const tl = tile(R, a.id); o[a.id] = tl.spark ? tl.spark.v : null; }
    return o;
  }
  // push a sample into { area: [{t, v}] }, dropping anything older than ms (default 2 minutes)
  function pushHist(hist, t, vals, ms) {
    const keep = ms || 120000;
    for (const a of AREAS) {
      const arr = hist[a.id] || (hist[a.id] = []), v = vals[a.id];
      if (v != null && isFinite(v)) arr.push({ t, v });
      while (arr.length && t - arr[0].t > keep) arr.shift();
    }
    return hist;
  }
  // SVG polyline points for a history array; max 0 = scale to the largest value seen (network)
  function sparkPoints(arr, w, h, opt) {
    opt = opt || {};
    if (!arr || arr.length < 2) return '';
    const ms = opt.ms || 120000, t1 = opt.now || arr[arr.length - 1].t, t0 = t1 - ms;
    let lo = opt.min != null ? opt.min : 0, hi = opt.max || Math.max(1, ...arr.map((p) => p.v));
    if (hi <= lo) hi = lo + 1;
    return arr.map((p) => `${(clamp((p.t - t0) / ms, 0, 1) * w).toFixed(1)},${(h - 1 - clamp((p.v - lo) / (hi - lo), 0, 1) * (h - 2)).toFixed(1)}`).join(' ');
  }

  const api = {
    GB, MB, FAN_MAX, AREAS, AREA_IDS, KNOWN, ENGINE, CATS,
    fmtB, fmtRate, fmtN, r0, clamp, lc, pretty, what, engName, engNote, engType, categoryOf, groupBy,
    adapters, gpuApps, ramSplit, stickSplit, fanBand, state, causes, verdictLine, cpuApps, gpuUtil,
    tile, overview, detail, sample, pushHist, sparkPoints,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HSDeepData = api;
})(typeof window !== 'undefined' ? window : globalThis);
