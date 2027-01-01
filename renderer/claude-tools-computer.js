// CLAUDE tab agent tools: computer area (system stats, top apps, temperatures, network, fans, power, mic / camera).
// Read tools use the samples HYPERSPACE already collects (perf, procs, thermalHistory, opsNet, hwState); change tools
// (sys_close_app, fan_set_mode, power_set_preset, privacy_set) wait for the user's ALLOW and go through the same paths as
// the buttons (procClose without force, HS.actions.fanMode / preset, the mic / camera toggle).
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (typeof hs === 'undefined' || hs.remote || !window.hsClaudeTools) return;
  const T = window.hsClaudeTools, K = T.KIT;
  const GB = 1073741824;
  const r1 = (v) => (v == null || isNaN(v) ? null : Math.round(v * 10) / 10);
  const gb = (b) => (b == null || isNaN(b) ? null : Math.round((b / GB) * 10) / 10);
  const rate = (b) => { const bits = (Number(b) || 0) * 8; return bits >= 1e6 ? `${(bits / 1e6).toFixed(1)} Mbps` : bits >= 1e3 ? `${Math.round(bits / 1e3)} kbps` : `${Math.round(bits)} bps`; };
  const upFor = (s) => { const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60; return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };
  const coreOn = () => HS.core?.state === 'online';
  const coreMsg = 'The hardware helper (HyperCore) is offline, so HYPERSPACE cannot read this right now.';
  const coreMsgSet = 'The hardware helper (HyperCore) is offline, so HYPERSPACE cannot change this right now.';
  const tempLevel = (v, warn, bad) => (v == null ? undefined : v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok');
  const FAN_SUB = { auto: 'the laptop decides', curve: 'your curve from HARDWARE', max: 'full speed' };
  const FAN_MODES = { auto: 'ACER AUTO (the laptop decides)', curve: 'YOUR CURVE (from the HARDWARE tab)', max: 'MAX (full speed, loud)' };
  const PRESETS = { eco: 'ECO (low power, cool and quiet)', silent: 'SILENT (quiet, for rendering)', gamer: 'GAMER (full power, louder)' };

  // ---------- app names grouped like OPERATIONS > TOP APPS (renderer/opsinfo.js; keep in step) ----------
  const FRIENDLY = {
    chrome: 'Chrome', msedge: 'Microsoft Edge', msedgewebview2: 'Edge WebView (used inside apps)', firefox: 'Firefox', brave: 'Brave', opera: 'Opera',
    code: 'VS Code', explorer: 'Windows Explorer', svchost: 'Windows services', system: 'Windows (system)', registry: 'Windows (registry)',
    'memory compression': 'Windows memory compression', msmpeng: 'Windows Security (antivirus)', mpdefendercoreservice: 'Windows Security (antivirus)',
    searchhost: 'Windows Search', searchindexer: 'Windows Search indexing', dwm: 'Windows desktop graphics', csrss: 'Windows (system)', lsass: 'Windows sign-in',
    runtimebroker: 'Windows app permissions', shellexperiencehost: 'Windows Start / taskbar', startmenuexperiencehost: 'Windows Start menu',
    textinputhost: 'Windows keyboard input', audiodg: 'Windows audio', spoolsv: 'Printing', wudfhost: 'Windows drivers', tiworker: 'Windows Update',
    trustedinstaller: 'Windows Update', mousocoreworker: 'Windows Update', compattelrunner: 'Windows telemetry check', sihost: 'Windows shell',
    discord: 'Discord', spotify: 'Spotify', steam: 'Steam', steamwebhelper: 'Steam', epicgameslauncher: 'Epic Games', obs64: 'OBS Studio',
    teams: 'Microsoft Teams', 'ms-teams': 'Microsoft Teams', onedrive: 'OneDrive', outlook: 'Outlook', winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint',
    rekordbox: 'rekordbox', ableton: 'Ableton Live', blender: 'Blender', resolume: 'Resolume', arena: 'Resolume Arena',
    hyperspace: 'HYPERSPACE', hypercore: 'HYPERSPACE', electron: 'HYPERSPACE (dev)', claude: 'Claude', node: 'Node.js', powershell: 'PowerShell', pwsh: 'PowerShell',
    windowsterminal: 'Windows Terminal', conhost: 'Console window', cmd: 'Command prompt', nvcontainer: 'NVIDIA services', nvdisplay: 'NVIDIA display',
    'nvidia overlay': 'NVIDIA overlay', nitrosense: 'NitroSense', vlc: 'VLC', zoom: 'Zoom', slack: 'Slack', notepad: 'Notepad', taskmgr: 'Task Manager',
  };
  const NO_CLOSE = new Set(['system', 'idle', 'registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'lsaiso', 'svchost', 'dwm', 'fontdrvhost',
    'memory compression', 'msmpeng', 'sihost', 'hypercore', 'hyperspace', 'electron', 'explorer', 'ctfmon', 'taskhostw', 'spoolsv', 'audiodg', 'searchhost',
    'startmenuexperiencehost', 'shellexperiencehost', 'textinputhost', 'runtimebroker', 'wudfhost', 'mpdefendercoreservice', 'securityhealthservice', 'lsm', 'conhost',
    'wmiprvse', 'dllhost', 'dashost', 'unsecapp', 'searchindexer', 'searchprotocolhost', 'searchfilterhost', 'smartscreen', 'sppsvc', 'wlanext', 'msdtc']);
  const IDLE = /^(system idle process|idle|_total)$/i;
  const friendly = (raw) => {
    const n = String(raw || '').replace(/\.exe$/i, ''), k = n.toLowerCase();
    if (FRIENDLY[k]) return FRIENDLY[k];
    if (/^ableton live/.test(k)) return 'Ableton Live';
    return n ? n.charAt(0).toUpperCase() + n.slice(1) : '?';
  };
  function groupApps(list) {
    const m = new Map();
    for (const p of list || []) {
      if (!p || IDLE.test(p.name)) continue;
      const name = friendly(p.name);
      const g = m.get(name) || { name, cpu: 0, mem: 0, gpu: 0, n: 0, pids: [], exes: new Set() };
      g.cpu += p.cpu || 0; g.mem += p.mem || 0; g.gpu += p.gpu || 0; g.n++;
      g.pids.push(p.pid); g.exes.add(String(p.name || '').replace(/\.exe$/i, '').toLowerCase());
      m.set(name, g);
    }
    return [...m.values()].map((g) => ({ ...g, cpu: Math.min(100, g.cpu), gpu: Math.min(100, g.gpu) }));
  }
  // Claude too: closing the Claude app from the CLAUDE tab would end the chat that asked
  const canClose = (a) => !/^(HYPERSPACE|Windows|Claude$)/.test(a.name) && !!a.pids.length && ![...a.exes].some((x) => NO_CLOSE.has(x));
  async function apps(gpu) {
    const r = await K.call('procs', { gpu: !!gpu });
    const list = r?.list || HS.data?.procs || [];
    if (!list.length) throw new Error('The list of running apps is not ready yet. Try again in a few seconds.');
    return groupApps(list);
  }
  // the app the name means: exact friendly name first, then part of it
  function findApp(all, name) {
    const q = K.low(name).trim().replace(/\.exe$/, '');
    if (!q) return null;
    return all.find((a) => K.low(a.name) === q) || all.find((a) => a.exes.has(q)) || all.filter((a) => K.low(a.name).includes(q)).sort((a, b) => b.mem - a.mem)[0] || null;
  }
  // describe() is sync: name the app from the last process sample HYPERSPACE took
  function lastApp(name) { try { return findApp(groupApps(HS.data?.procs), name); } catch { return null; } }

  // ---------- readers ----------
  async function perf() { try { return (await K.call('perf')) || HS.data?.perf || null; } catch { return HS.data?.perf || null; } }
  async function hw() { try { return (await K.call('hwState')) || HS.data?.hw || null; } catch { return HS.data?.hw || null; } }
  function fanState() {
    const t = HS.data?.tele || HS.telemetry || null;
    return {
      mode: HS.config?.fans?.mode || null,
      preset: HS.config?.preset || null,
      cpuFanRpm: t?.cpu?.fanRpm ?? null, gpuFanRpm: t?.gpuFanRpm ?? null,
      curveFan: t?.fans ? { cpuPct: t.fans.cpu ?? undefined, gpuPct: t.fans.gpu ?? undefined, overheatOverride: !!t.fans.overridden || undefined } : undefined,
      cpuTemp: t?.cpu?.temp ?? HS.data?.perf?.temps?.cpu ?? null, gpuTemp: t?.gpuTemp ?? HS.data?.perf?.temps?.gpu ?? null,
      core: HS.core ? (HS.core.state !== 'online' ? 'offline' : HS.core.elevated ? 'full control' : 'limited (no admin)') : 'unknown',
    };
  }
  const privOf = (s) => (s ? { blocked: !s.on, inUseBy: (s.apps || []).filter((a) => a.active).map((a) => K.scrub(a.name)) } : null);

  const DEFS = [
    { name: 'sys_overview', ok: false, description: 'One summary of the laptop right now: CPU and GPU load, RAM used of total, CPU and GPU temperatures, each disk (used of size), battery and how long Windows has been on. Use for "how is my laptop doing?".',
      input_schema: K.obj({}) },
    { name: 'sys_top_apps', ok: false, description: 'The apps using the most CPU, RAM or GPU right now, with each app\'s processes added together (like OPERATIONS > TOP APPS). Returns name, cpu %, ram MB, gpu %, process count and whether it may be closed. sort: cpu | ram | gpu.',
      input_schema: K.obj({ sort: K.str('What to rank by', { enum: ['cpu', 'ram', 'gpu'] }), limit: K.int('How many apps', 1, 25) }) },
    { name: 'sys_close_app', ok: true, description: 'Close one app (all its processes) by name, e.g. "Chrome", the same polite close as its X button so it can ask to save. Never forced; Windows parts and HYPERSPACE are refused. Asks the user first. Use the name from sys_top_apps.',
      input_schema: K.obj({ name: K.str('App name as sys_top_apps shows it') }) },
    { name: 'sys_temps_history', ok: false, description: 'CPU and GPU temperatures, fan speeds and load over the last N minutes (min, average, max for each), from HYPERSPACE\'s thermal log (kept 12 hours, needs the hardware helper running).',
      input_schema: K.obj({ minutes: K.int('How many minutes back', 1, 720) }) },
    { name: 'sys_network', ok: false, description: 'The network right now: Wi-Fi or cable, network name, signal, band, link speed, this laptop\'s address on the home network, ping and current download / upload speed. No MAC addresses or passwords.',
      input_schema: K.obj({}) },
    { name: 'fan_status', ok: false, description: 'Fans right now: fan mode (auto | curve | max), last power preset (eco | silent | gamer), fan speeds in rpm, CPU / GPU temperature, and whether HYPERSPACE has full hardware control.',
      input_schema: K.obj({}) },
    { name: 'fan_set_mode', ok: true, description: 'Change the fan mode: auto (the laptop decides), curve (the user\'s curve from the HARDWARE tab) or max (full speed). Asks the user first; needs full hardware control. Reports the new state.',
      input_schema: K.obj({ mode: K.str('Fan mode', { enum: ['auto', 'curve', 'max'] }) }) },
    { name: 'power_set_preset', ok: true, description: 'Apply a power preset: eco (low power), silent (quiet) or gamer (full power). Sets power mode and fans together. Asks the user first; needs the hardware helper. Reports what changed.',
      input_schema: K.obj({ preset: K.str('Preset', { enum: ['eco', 'silent', 'gamer'] }) }) },
    { name: 'privacy_status', ok: false, description: 'Whether the microphone and camera are blocked right now by HYPERSPACE\'s kill switches, and which apps are using them.',
      input_schema: K.obj({}) },
    { name: 'privacy_set', ok: true, description: 'Block or unblock the microphone or camera (the kill switches on OPERATIONS). blocked true = off, false = on again. Asks the user first. Reports the new state.',
      input_schema: K.obj({ device: K.str('Which one', { enum: ['mic', 'cam'] }), blocked: { type: 'boolean', description: 'true = block it (off), false = allow it (on)' } }) },
  ];

  async function run(name, input) {
    input = input || {};
    switch (name) {
      case 'sys_overview': {
        const p = await perf();
        if (!p) throw new Error('HYPERSPACE has no laptop readings yet. Try again in a few seconds.');
        const memPct = p.mem?.total ? (p.mem.used / p.mem.total) * 100 : null;
        const ct = p.temps?.cpu ?? null, gt = p.temps?.gpu ?? null;
        const drives = (p.drives || []).map((d) => ({ drive: d.mount, usedGB: Math.round(d.used / GB), sizeGB: Math.round(d.size / GB), pct: d.size ? Math.round((d.used / d.size) * 100) : null }));
        const b = p.battery ? { pct: p.battery.pct ?? p.battery.percent ?? null, charging: !!(p.battery.charging ?? p.battery.isCharging) } : null;
        const out = { cpuPct: r1(p.cpu), gpuPct: r1(p.gpu), ram: { usedGB: gb(p.mem?.used), totalGB: gb(p.mem?.total), pct: r1(memPct) },
          temps: p.temps ? { cpuC: ct, gpuC: gt } : 'not available (hardware helper offline)', drives, battery: b || 'no battery found', uptime: upFor(p.uptime || 0) };
        const items = [
          { label: 'CPU', value: `${Math.round(p.cpu || 0)}%`, level: p.cpu >= 90 ? 'warn' : 'ok' },
          { label: 'GPU', value: `${Math.round(p.gpu || 0)}%` },
          { label: 'RAM', value: `${gb(p.mem?.used)} / ${gb(p.mem?.total)} GB`, sub: memPct != null ? `${Math.round(memPct)}% used` : undefined, level: memPct >= 90 ? 'bad' : memPct >= 80 ? 'warn' : 'ok' },
          { label: 'CPU temp', value: ct != null ? `${ct}°C` : '—', sub: ct == null ? 'helper offline' : undefined, level: tempLevel(ct, 85, 95) },
          { label: 'GPU temp', value: gt != null ? `${gt}°C` : '—', sub: gt == null ? 'helper offline' : undefined, level: tempLevel(gt, 78, 87) },
          ...drives.slice(0, 4).map((d) => ({ label: `Disk ${d.drive}`, value: `${d.usedGB} / ${d.sizeGB} GB`, sub: d.pct != null ? `${d.pct}% full` : undefined, level: d.pct >= 95 ? 'bad' : d.pct >= 85 ? 'warn' : 'ok' })),
          b ? { label: 'Battery', value: b.pct != null ? `${Math.round(b.pct)}%` : '—', sub: b.charging ? 'charging' : 'not charging', level: !b.charging && b.pct != null && b.pct < 15 ? 'bad' : !b.charging && b.pct < 30 ? 'warn' : 'ok' } : null,
          { label: 'On for', value: upFor(p.uptime || 0) },
        ].filter(Boolean);
        return { text: K.J(out), card: { kind: 'stats', title: 'Laptop right now', items } };
      }
      case 'sys_top_apps': {
        const sort = ['cpu', 'ram', 'gpu'].includes(input.sort) ? input.sort : 'cpu', lim = K.clamp(input.limit, 1, 25, 8);
        const all = await apps(sort === 'gpu');
        const key = sort === 'ram' ? 'mem' : sort;
        all.sort((a, b) => b[key] - a[key] || b.mem - a.mem);
        const top = all.slice(0, lim);
        const list = top.map((a) => ({ name: a.name, cpuPct: r1(a.cpu), ramMB: Math.round(a.mem / 1048576), gpuPct: sort === 'gpu' ? r1(a.gpu) : undefined, processes: a.n, canClose: canClose(a) }));
        const rows = top.map((a) => ({
          title: a.name, badge: sort === 'ram' ? K.fmtBytes(a.mem) : `${r1(a[key])}%`,
          sub: `CPU ${r1(a.cpu)}% · RAM ${K.fmtBytes(a.mem)}${sort === 'gpu' ? ` · GPU ${r1(a.gpu)}%` : ''}${a.n > 1 ? ` · ${a.n} processes` : ''}`,
          action: canClose(a) ? { label: 'CLOSE', tool: 'sys_close_app', input: { name: a.name } } : undefined,
        }));
        return { text: K.J({ sort, apps: list }), card: { kind: 'list', title: `Top apps by ${sort.toUpperCase()}`, rows, note: 'CLOSE asks the app nicely, like its X button.' } };
      }
      case 'sys_close_app': {
        const all = await apps(false), a = findApp(all, input.name);
        if (!a) throw new Error(`No running app called "${String(input.name || '').slice(0, 60)}". Use a name from sys_top_apps.`);
        if (!canClose(a)) throw new Error(`${a.name} is part of Windows, HYPERSPACE or Claude, so it is not closed from here.`);
        let r;
        try { r = await K.call('procClose', a.pids.slice(0, 64)); } // never { force: true }
        catch (e) { throw new Error(`Could not close ${a.name}: ${String(e?.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '').slice(0, 120)}`); }
        if (r?.ok) { window.toast?.(`${a.name.toUpperCase()} CLOSED`); return `Closed ${a.name} (${a.n} process${a.n > 1 ? 'es' : ''}).`; }
        return `${a.name} is still open (${r?.left ?? '?'} process${r?.left === 1 ? '' : 'es'} left). It may be asking to save something: the user can check its window. It was not forced.`;
      }
      case 'sys_temps_history': {
        const min = K.clamp(input.minutes, 1, 720, 30), since = Date.now() - min * 60e3;
        let rows = [];
        try { rows = (await K.call('thermalHistory', since)) || []; } catch {}
        rows = rows.filter((r) => Array.isArray(r) && r[0] >= since);
        if (!rows.length) return { text: K.J({ minutes: min, samples: 0, note: coreOn() ? 'No readings in that time yet.' : coreMsg }), card: { kind: 'stats', title: `Temperatures, last ${min} min`, items: [{ label: 'Readings', value: 'none', sub: coreOn() ? 'none in that time yet' : 'hardware helper offline', level: 'warn' }] } };
        const S = [['CPU temp', 1, '°C'], ['GPU temp', 2, '°C'], ['CPU fan', 3, ' rpm'], ['GPU fan', 4, ' rpm'], ['CPU load', 5, '%'], ['GPU load', 6, '%']];
        const sum = {}, tRows = [];
        for (const [label, i, u] of S) {
          const v = rows.map((r) => r[i]).filter((x) => x != null && !isNaN(x));
          if (!v.length) continue;
          const s = { min: Math.min(...v), avg: Math.round(v.reduce((a, b) => a + b, 0) / v.length), max: Math.max(...v) };
          sum[label.replace(' ', '_').toLowerCase()] = s;
          tRows.push([label, `${s.min}${u}`, `${s.avg}${u}`, `${s.max}${u}`]);
        }
        return { text: K.J({ minutes: min, samples: rows.length, ...sum }), card: { kind: 'table', title: `Temperatures, last ${min} min`, cols: ['', 'MIN', 'AVG', 'MAX'], rows: tRows, note: `${rows.length} readings` } };
      }
      case 'sys_network': {
        let n = null; try { n = await K.call('opsNet', {}); } catch {}
        const p = await perf();
        if (!n && !p) throw new Error('Network details are not available right now.');
        const out = n ? { connection: n.label, type: n.type, network: n.type === 'wifi' ? K.scrub(n.ssid || '(name hidden)') : undefined, signalPct: n.signal ?? undefined, band: n.band || undefined,
          linkMbps: n.linkMbps ?? undefined, localIP: n.ip || undefined, pingMs: n.ping, otherAdapters: (n.others || []).map(K.scrub) } : {};
        if (p?.net) { out.download = rate(p.net.rx); out.upload = rate(p.net.tx); }
        const items = [
          n && { label: 'Connection', value: n.type === 'wifi' ? 'Wi-Fi' : n.label, sub: n.type === 'wifi' ? K.scrub(n.ssid || '(name hidden)') : undefined, level: n.type === 'none' ? 'bad' : 'ok' },
          n?.signal != null && { label: 'Signal', value: `${n.signal}%`, sub: n.signal >= 75 ? 'strong' : n.signal >= 45 ? 'OK' : 'weak', level: n.signal >= 45 ? 'ok' : 'warn' },
          n?.band && { label: 'Band', value: n.band },
          n?.linkMbps && { label: 'Link speed', value: `${n.linkMbps} Mbps` },
          n && { label: 'Local IP', value: n.ip || '—', sub: 'home network only' },
          n && { label: 'Ping', value: n.ping == null ? 'no reply' : `${n.ping} ms`, level: n.ping == null ? 'bad' : n.ping < 100 ? 'ok' : 'warn' },
          p?.net && { label: 'Download', value: rate(p.net.rx) },
          p?.net && { label: 'Upload', value: rate(p.net.tx) },
        ].filter(Boolean);
        return { text: K.J(out), card: { kind: 'stats', title: 'Network', items } };
      }
      case 'fan_status': {
        const f = fanState();
        const items = [
          { label: 'Fan mode', value: f.mode ? f.mode.toUpperCase() : 'not set', sub: f.mode ? FAN_SUB[f.mode] : 'Acer auto by default' },
          { label: 'Power preset', value: f.preset ? f.preset.toUpperCase() : 'none picked' },
          { label: 'CPU fan', value: f.cpuFanRpm != null ? `${f.cpuFanRpm} rpm` : '—' },
          { label: 'GPU fan', value: f.gpuFanRpm != null ? `${f.gpuFanRpm} rpm` : '—' },
          { label: 'CPU temp', value: f.cpuTemp != null ? `${f.cpuTemp}°C` : '—', level: tempLevel(f.cpuTemp, 85, 95) },
          { label: 'GPU temp', value: f.gpuTemp != null ? `${f.gpuTemp}°C` : '—', level: tempLevel(f.gpuTemp, 78, 87) },
          { label: 'Hardware control', value: f.core.toUpperCase(), level: f.core === 'full control' ? 'ok' : 'warn', sub: f.core === 'offline' ? 'fan speeds need the helper' : f.core.startsWith('limited') ? 'fan changes need admin' : undefined },
        ];
        return { text: K.J(f), card: { kind: 'stats', title: 'Fans', items } };
      }
      case 'fan_set_mode': {
        const m = K.low(input.mode).trim();
        if (!FAN_MODES[m]) throw new Error('Fan mode can be: auto, curve, max.');
        if (!coreOn()) throw new Error(coreMsgSet);
        if (!HS.core.elevated) throw new Error('Fan control needs full hardware control (admin). The user can click the HARDWARE chip in the sidebar to allow it.');
        if (!HS.actions?.fanMode) throw new Error('The HARDWARE tab is not ready yet.');
        await HS.actions.fanMode(m);
        const f = fanState();
        return f.mode === m ? `Fan mode is now ${m.toUpperCase()}: ${FAN_MODES[m]}.` : `Asked for ${m.toUpperCase()}, but the fan mode reads ${String(f.mode || 'unknown').toUpperCase()}. Check the HARDWARE tab.`;
      }
      case 'power_set_preset': {
        const p = K.low(input.preset).trim();
        if (!PRESETS[p]) throw new Error('Preset can be: eco, silent, gamer.');
        if (!coreOn()) throw new Error(coreMsgSet);
        const btn = document.querySelector(`#view-afterburner .preset[data-preset="${p}"]`) || document.querySelector(`.preset[data-preset="${p}"]`);
        if (!btn || !HS.actions?.preset) throw new Error('The HARDWARE tab is not ready yet.');
        HS.actions.preset(p); // the button's own click: applies, toasts, saves the choice
        await new Promise((r) => setTimeout(r, 150));
        for (let i = 0; i < 60 && btn.classList.contains('busy'); i++) await new Promise((r) => setTimeout(r, 250));
        const steps = (document.querySelector('#preset-desc')?.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 10);
        const f = fanState();
        return K.J({ asked: p, preset_now: f.preset, fan_mode_now: f.mode, steps, note: f.preset === p ? `${p.toUpperCase()} is on.` : 'The preset did not apply (see steps).' });
      }
      case 'privacy_status': {
        const s = await hw();
        if (!s?.mic || !s?.cam) throw new Error('The mic and camera state is not available right now.');
        const mic = privOf(s.mic), cam = privOf(s.cam);
        const item = (label, x) => ({ label, value: x.blocked ? 'BLOCKED' : 'ON', sub: x.inUseBy.length ? `in use: ${x.inUseBy.join(', ')}` : 'not in use', level: x.blocked ? 'ok' : x.inUseBy.length ? 'warn' : undefined });
        return { text: K.J({ microphone: mic, camera: cam }), card: { kind: 'stats', title: 'Mic and camera', items: [item('Microphone', mic), item('Camera', cam)] } };
      }
      case 'privacy_set': {
        const kind = input.device === 'mic' || input.device === 'cam' ? input.device : null;
        if (!kind) throw new Error('device must be mic or cam.');
        if (typeof input.blocked !== 'boolean') throw new Error('blocked must be true (off) or false (on).');
        const label = kind === 'mic' ? 'MICROPHONE' : 'CAMERA', wantOn = !input.blocked;
        const before = await hw();
        if (before?.[kind] && before[kind].on === wantOn) return `The ${label} was already ${wantOn ? 'ON' : 'BLOCKED'}. Nothing changed.`;
        // the OPERATIONS toggle when its state matches (redraws the orb and toasts); otherwise the same main-process call
        const tog = kind === 'mic' ? HS.actions?.toggleMic : HS.actions?.toggleCam;
        if (kind === 'cam' && wantOn) await K.call('setCam', true, false, true); // soft only: a hard kill is undone by hand
        else if (tog && HS.data?.hw?.[kind] && HS.data.hw[kind].on !== wantOn) await tog();
        else await K.call(kind === 'mic' ? 'setMic' : 'setCam', wantOn);
        const after = await hw();
        const now = after?.[kind]?.on;
        return now === wantOn ? `The ${label} is now ${wantOn ? 'ON (allowed)' : 'BLOCKED (off)'}.` : `The ${label} did not change: it is still ${now ? 'ON' : 'BLOCKED'}.${after?.[kind]?.hard ? ' It was hard-killed: only the button in HYPERSPACE on the laptop turns it back on.' : ''}`;
      }
    }
    throw new Error('Unknown tool ' + name);
  }

  function describe(name, i) {
    switch (name) {
      case 'sys_close_app': {
        const a = lastApp(i.name), n = a ? a.n : 0, nm = a ? a.name : String(i.name || '?');
        return `Close ${nm}${n ? ` (${n} process${n > 1 ? 'es' : ''})` : ''}. It closes like pressing its X, so it may ask to save.`;
      }
      case 'fan_set_mode': return FAN_MODES[i.mode] ? `Set the FANS to ${FAN_MODES[i.mode]}` : `Set the fan mode to ${i.mode}`;
      case 'power_set_preset': return PRESETS[i.preset] ? `Switch the power preset to ${PRESETS[i.preset]}. This also changes the fans.` : `Switch the power preset to ${i.preset}`;
      case 'privacy_set': {
        const d = i.device === 'mic' ? 'MICROPHONE' : i.device === 'cam' ? 'CAMERA' : String(i.device || '?').toUpperCase();
        return i.blocked === true ? `Turn the ${d} OFF (blocked)` : i.blocked === false ? `Turn the ${d} back ON (allowed)` : `Change the ${d}`;
      }
    }
    return name;
  }

  T.add({ defs: DEFS, run, describe });
})();
