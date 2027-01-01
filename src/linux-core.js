// HyperCore for Linux: the stand-in for HyperCore.exe on Kubuntu. It speaks the same newline-delimited JSON over
// the same localhost socket and token handshake (see src/core.js), and answers the same command names with the same
// shapes, using Linux's own tools: /proc and /sys, PipeWire (pactl), MPRIS players (playerctl), NetworkManager
// (nmcli), power-profiles-daemon (powerprofilesctl), loginctl and nvidia-smi.
// Runs as a plain Node child (ELECTRON_RUN_AS_NODE=1), as the user: never as root.
// FAN CONTROL IS OFF ON LINUX on purpose (2026-12-02): fans.set only remembers the wish. Fan speeds are read when the
// kernel shows them; writing them waits until it is tested on real hardware.
'use strict';
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');

const arg = (n) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : null; };
const PORT = +arg('--port');
const TOKEN = arg('--token');

const rd = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return null; } };
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const ls = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
function run(cmd, args, { timeout = 8000, input } = {}) {
  return new Promise((resolve) => {
    const c = execFile(cmd, args, { timeout, maxBuffer: 8 << 20 }, (err, stdout, stderr) =>
      resolve({ ok: !err, code: err ? (err.code ?? 1) : 0, out: String(stdout || ''), err: String(stderr || '') }));
    if (input != null) { c.stdin.end(input); }
  });
}
const has = (() => { const memo = {}; return (bin) => (memo[bin] ??= process.env.PATH.split(':').some((d) => { try { fs.accessSync(path.join(d, bin), fs.constants.X_OK); return true; } catch { return false; } })); })();
const NOT_HERE = (what) => { throw new Error(`${what} is Windows-only`); };

// ---------- hwmon (temps, fan speeds) ----------
function hwmons() {
  return ls('/sys/class/hwmon').map((h) => {
    const d = path.join('/sys/class/hwmon', h);
    return { dir: d, name: rd(path.join(d, 'name')) || '', files: ls(d) };
  });
}
function cpuTemp() {
  for (const h of hwmons()) {
    if (!/coretemp|k10temp|zenpower/.test(h.name)) continue;
    let best = null;
    for (const f of h.files.filter((x) => /^temp\d+_input$/.test(x))) {
      const lab = rd(path.join(h.dir, f.replace('_input', '_label'))) || '';
      const v = num(rd(path.join(h.dir, f)));
      if (v == null) continue;
      if (/Package|Tctl|Tdie/.test(lab)) return Math.round(v / 1000);
      best = Math.max(best ?? 0, v);
    }
    if (best != null) return Math.round(best / 1000);
  }
  for (const z of ls('/sys/class/thermal').filter((x) => x.startsWith('thermal_zone'))) {
    const t = rd(`/sys/class/thermal/${z}/type`);
    if (t === 'x86_pkg_temp') { const v = num(rd(`/sys/class/thermal/${z}/temp`)); if (v != null) return Math.round(v / 1000); }
  }
  return null;
}
function fanRpms() {
  const out = [];
  for (const h of hwmons()) for (const f of h.files.filter((x) => /^fan\d+_input$/.test(x)).sort()) {
    const v = num(rd(path.join(h.dir, f)));
    if (v != null) out.push({ chip: h.name, label: rd(path.join(h.dir, f.replace('_input', '_label'))) || f, rpm: v });
  }
  return out;
}

// ---------- platform profile (Acer quiet / balanced / performance) ----------
const PP = '/sys/firmware/acpi/platform_profile';
function acerState() {
  const cur = rd(PP);
  return cur ? { ok: true, error: null, profile: cur, choices: (rd(PP + '_choices') || '').split(/\s+/).filter(Boolean) }
    : { ok: false, error: 'this kernel shows no platform profile (Acer fan/profile driver not loaded)', profile: null, choices: [] };
}
const PRESETS = {
  gamer: { label: 'GAMER / OC', profile: 'performance', fanMode: 'curve', curve: 'aggressive', desc: 'Performance power profile, aggressive fan curve (fan writing is off on Linux for now)' },
  silent: { label: 'SILENT / RENDER', profile: 'balanced', fanMode: 'curve', curve: 'quiet', desc: 'Balanced power profile, quiet fan curve (fan writing is off on Linux for now)' },
  eco: { label: 'ECO / LOW POWER', profile: 'power-saver', fanMode: 'auto', curve: 'quiet', desc: 'Power saver profile, fans on firmware auto' },
};
const CURVES = {
  quiet: { cpu: [[50, 0], [65, 0], [75, 10], [82, 25], [88, 50], [95, 100]], gpu: [[50, 0], [62, 0], [70, 12], [77, 30], [83, 55], [87, 100]] },
  balanced: { cpu: [[45, 0], [60, 5], [70, 18], [78, 35], [85, 60], [92, 100]], gpu: [[45, 0], [58, 5], [66, 20], [74, 40], [80, 65], [86, 100]] },
  aggressive: { cpu: [[40, 10], [55, 22], [65, 38], [75, 60], [82, 85], [88, 100]], gpu: [[40, 10], [52, 25], [62, 45], [70, 70], [77, 90], [82, 100]] },
};
async function powerProfile() {
  if (has('powerprofilesctl')) { const r = await run('powerprofilesctl', ['get']); if (r.ok) return r.out.trim(); }
  return rd(PP);
}
async function setPowerProfile(p) {
  // powerprofilesctl needs no root (polkit allows the logged-in user) and drives platform_profile itself.
  const map = { turbo: 'performance', performance: 'performance', balanced: 'balanced', quiet: 'power-saver', eco: 'power-saver', 'power-saver': 'power-saver', 'low-power': 'power-saver' };
  const want = map[p] || p;
  if (!has('powerprofilesctl')) throw new Error('power-profiles-daemon is not installed');
  const r = await run('powerprofilesctl', ['set', want]);
  if (!r.ok) throw new Error(r.err.trim() || 'could not change the power profile');
  return want;
}

// ---------- fans (remember only) + overheat watch (warns, never throttles on Linux yet) ----------
const fans = { mode: 'auto', applied: null, overridden: false, cpuPct: null, gpuPct: null, error: 'Fan control is off on Linux until it is tested on this laptop', cpuCurve: CURVES.balanced.cpu, gpuCurve: CURVES.balanced.gpu, cpuSmooth: null, gpuSmooth: null, cpuBoost: 0, gpuBoost: 0, cap: 100, resets: 0, resetAt: null, resetWhat: null };
const overheat = { enabled: true, active: false, critical: false, simulated: false, reason: null, cpuLimit: 95, gpuLimit: 87, maxFans: true, throttle: false, peakCpu: null, peakGpu: null, since: null };
let exclude = [];

// ---------- processes ----------
const CLK = 100; // USER_HZ on every mainstream Linux build
const prevCpu = new Map();
let lastProcs = [];
function procName(pid) {
  const c = rd(`/proc/${pid}/comm`);
  return c || null;
}
function sampleProcs() {
  const now = Date.now();
  const cores = os.cpus().length || 1;
  const out = [];
  const seen = new Set();
  for (const d of ls('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    const pid = +d;
    const st = rd(`/proc/${pid}/stat`);
    if (!st) continue;
    const close = st.lastIndexOf(')');
    const name = st.slice(st.indexOf('(') + 1, close);
    const f = st.slice(close + 2).split(' ');
    const ticks = (+f[11]) + (+f[12]); // utime + stime
    const status = rd(`/proc/${pid}/status`) || '';
    const anon = /RssAnon:\s+(\d+)/.exec(status);
    const mem = anon ? +anon[1] * 1024 : 0;
    const p = prevCpu.get(pid);
    let cpu = 0;
    if (p) cpu = Math.max(0, ((ticks - p.ticks) / CLK) / ((now - p.t) / 1000) / cores * 100);
    prevCpu.set(pid, { ticks, t: now });
    seen.add(pid);
    out.push({ pid, name, cpu: Math.round(cpu * 10) / 10, mem, vram: 0, gpu: 0 });
  }
  for (const k of prevCpu.keys()) if (!seen.has(k)) prevCpu.delete(k);
  lastProcs = out;
  return out;
}
function guard(pid) {
  pid = +pid;
  if (!Number.isInteger(pid) || pid <= 1) throw new Error('bad process');
  if (pid === process.pid || pid === process.ppid) throw new Error("that's HYPERSPACE itself");
  const uid = /Uid:\s+(\d+)/.exec(rd(`/proc/${pid}/status`) || '');
  if (!uid) throw new Error('that process has already closed');
  if (+uid[1] !== process.getuid()) throw new Error('Linux needs that one: it belongs to the system, not you');
  return pid;
}
function procInfo(pid) {
  let p = null; try { p = fs.readlinkSync(`/proc/${pid}/exe`); } catch {}
  const cmd = (rd(`/proc/${pid}/cmdline`) || '').split('\0').filter(Boolean).join(' ');
  return { pid: +pid, name: procName(pid), path: p, cmdline: cmd || null };
}

// ---------- drives, battery, network ----------
async function sysSlow() {
  const drives = [];
  const r = await run('df', ['-B1', '--output=source,target,size,used', '-x', 'tmpfs', '-x', 'devtmpfs', '-x', 'squashfs', '-x', 'overlay', '-x', 'efivarfs']);
  if (r.ok) for (const line of r.out.split('\n').slice(1)) {
    const m = /^(\S+)\s+(\S.*?)\s+(\d+)\s+(\d+)$/.exec(line.trim());
    // real disks only (source /dev/...), not system folders mounted from them
    if (m && m[1].startsWith('/dev/') && !/^\/(boot|snap|usr|var|efi)(\/|$)/.test(m[2])) drives.push({ mount: m[2], size: +m[3], used: +m[4] });
  }
  let battery = null;
  const bat = ls('/sys/class/power_supply').find((x) => rd(`/sys/class/power_supply/${x}/type`) === 'Battery');
  if (bat) {
    const b = `/sys/class/power_supply/${bat}`;
    const ac = ls('/sys/class/power_supply').find((x) => rd(`/sys/class/power_supply/${x}/type`) === 'Mains');
    const status = rd(`${b}/status`) || '';
    battery = { pct: num(rd(`${b}/capacity`)), charging: status === 'Charging', plugged: ac ? rd(`/sys/class/power_supply/${ac}/online`) === '1' : status !== 'Discharging', limit: num(rd(`${b}/charge_control_end_threshold`)) };
  }
  return { drives, battery };
}
function adapters() {
  return ls('/sys/class/net').map((n) => {
    const ue = rd(`/sys/class/net/${n}/uevent`) || '';
    const type = /DEVTYPE=(\S+)/.exec(ue)?.[1];
    const desc = type === 'wireguard' ? 'WireGuard Tunnel' : type === 'wlan' ? 'Wi-Fi' : n === 'lo' ? 'Loopback' : (n.startsWith('tailscale') ? 'Tailscale' : (type || 'Ethernet'));
    return { name: n, desc };
  });
}
const io = { t: 0, disk: null, net: null };
function ioRead() {
  const now = Date.now();
  let busy = 0, rs = 0, ws = 0;
  for (const l of (rd('/proc/diskstats') || '').split('\n')) {
    const f = l.trim().split(/\s+/);
    if (f.length < 14 || !/^(nvme\d+n\d+|sd[a-z]+|vd[a-z]+|mmcblk\d+)$/.test(f[2])) continue;
    rs += +f[5]; ws += +f[9]; busy = Math.max(busy, +f[12]);
  }
  let rx = 0, tx = 0;
  for (const l of (rd('/proc/net/dev') || '').split('\n').slice(2)) {
    const [name, rest] = l.split(':'); if (!rest || name.trim() === 'lo') continue;
    const f = rest.trim().split(/\s+/); rx += +f[0]; tx += +f[8];
  }
  const dt = io.t ? (now - io.t) / 1000 : 0;
  const res = dt > 0 && io.disk ? {
    disk: { pct: Math.min(100, Math.round(((busy - io.disk.busy) / (dt * 1000)) * 1000) / 10), read: ((rs - io.disk.rs) * 512) / dt, write: ((ws - io.disk.ws) * 512) / dt },
    net: { rx: Math.max(0, (rx - io.net.rx) / dt), tx: Math.max(0, (tx - io.net.tx) / dt) },
  } : { disk: { pct: 0, read: 0, write: 0 }, net: { rx: 0, tx: 0 } };
  Object.assign(io, { t: now, disk: { busy, rs, ws }, net: { rx, tx } });
  return res;
}

// ---------- CPU load + clock ----------
let cpuPrev = null;
function cpuNow() {
  const l = (rd('/proc/stat') || '').split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
  const idle = l[3] + (l[4] || 0); const total = l.reduce((a, b) => a + b, 0);
  let util = null;
  if (cpuPrev && total > cpuPrev.total) util = Math.round((1 - (idle - cpuPrev.idle) / (total - cpuPrev.total)) * 1000) / 10;
  cpuPrev = { idle, total };
  const mhz = os.cpus().map((c) => c.speed).filter(Boolean);
  return { util, clock: mhz.length ? Math.round(mhz.reduce((a, b) => a + b, 0) / mhz.length) : null };
}
const cpuModel = (/model name\s*:\s*(.+)/.exec(rd('/proc/cpuinfo') || '') || [])[1] || os.cpus()[0]?.model || null;

// ---------- NVIDIA GPU (nvidia-smi as one long-running reader, not a new program every second) ----------
const gpu = { ok: false, name: null, error: 'no NVIDIA driver (nvidia-smi missing)', last: null, maxClock: null, maxMemClock: null };
function startGpu() {
  if (!has('nvidia-smi')) return;
  run('nvidia-smi', ['--query-gpu=name,clocks.max.graphics,clocks.max.memory', '--format=csv,noheader,nounits']).then((r) => {
    if (!r.ok) { gpu.error = r.err.trim() || 'nvidia-smi failed'; return; }
    const [n, mc, mm] = r.out.split('\n')[0].split(',').map((s) => s.trim());
    Object.assign(gpu, { ok: true, name: n, error: null, maxClock: num(mc), maxMemClock: num(mm) });
    const c = spawn('nvidia-smi', ['--query-gpu=temperature.gpu,clocks.gr,clocks.mem,power.draw,power.limit,utilization.gpu,utilization.memory,memory.used,memory.total,pstate,fan.speed', '--format=csv,noheader,nounits', '-lms', '2000'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let buf = '';
    c.stdout.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const f = buf.slice(0, i).split(',').map((s) => num(s.trim())); buf = buf.slice(i + 1);
        gpu.last = { temp: f[0], clock: f[1], memClock: f[2], power: f[3], powerLimit: f[4], util: f[5], memUtil: f[6], memUsed: f[7] != null ? f[7] * 1048576 : null, memTotal: f[8] != null ? f[8] * 1048576 : null, pstate: null, throttle: [], voltage: null, fanPct: f[10] };
      }
    });
    c.on('exit', () => { gpu.last = null; });
    process.on('exit', () => { try { c.kill(); } catch {} });
  });
}

// ---------- audio (PipeWire through pactl) ----------
const kindOf = (n) => (/hdmi|displayport/i.test(n) ? 'hdmi' : /bluez|bluetooth|airpods|buds/i.test(n) ? 'bluetooth' : /headphone|headset/i.test(n) ? 'headphones' : /usb/i.test(n) ? 'usb' : /mic/i.test(n) ? 'mic' : 'speakers');
async function pactlJson(what) {
  const r = await run('pactl', ['-f', 'json', 'list', what]);
  if (!r.ok) throw new Error(has('pactl') ? (r.err.trim() || 'sound system not reachable') : 'pactl missing (install pipewire-pulse / pulseaudio-utils)');
  try { return JSON.parse(r.out); } catch { return []; }
}
async function audioList() {
  const [sinks, sources, ds, dsrc] = await Promise.all([pactlJson('sinks'), pactlJson('sources'), run('pactl', ['get-default-sink']), run('pactl', ['get-default-source'])]);
  const defOut = ds.out.trim(), defIn = dsrc.out.trim();
  const map = (d, def) => ({ id: d.name, name: d.description || d.name, kind: kindOf(`${d.name} ${d.description}`), isDefault: d.name === def });
  return { outputs: sinks.map((d) => map(d, defOut)), inputs: sources.filter((s) => !/\.monitor$/.test(s.name)).map((d) => map(d, defIn)) };
}
async function volume(kind = 'sink') {
  const tgt = kind === 'sink' ? '@DEFAULT_SINK@' : '@DEFAULT_SOURCE@';
  const [v, m] = await Promise.all([run('pactl', [`get-${kind}-volume`, tgt]), run('pactl', [`get-${kind}-mute`, tgt])]);
  const pct = /(\d+)%/.exec(v.out);
  return { level: pct ? Math.round(+pct[1] * 10) / 1000 : null, muted: /yes/i.test(m.out) ? true : /no/i.test(m.out) ? false : null };
}

// ---------- mic / camera ----------
const stateDir = path.join(os.homedir(), '.config', 'HYPERSPACE', 'linux-core');
function camUsers() {
  const vids = new Set(ls('/dev').filter((d) => /^video\d+$/.test(d)).map((d) => '/dev/' + d));
  if (!vids.size) return [];
  const apps = new Set();
  for (const d of ls('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    for (const fd of ls(`/proc/${d}/fd`)) { let t; try { t = fs.readlinkSync(`/proc/${d}/fd/${fd}`); } catch { continue; } if (vids.has(t)) { apps.add(procName(d)); break; } }
  }
  return [...apps].filter(Boolean).map((name) => ({ name, path: name, active: true, lastUsed: Date.now() }));
}
function cams() {
  return ls('/sys/class/video4linux').map((v) => ({ id: v, name: rd(`/sys/class/video4linux/${v}/name`) || v }))
    .filter((c, i, a) => a.findIndex((x) => x.name === c.name) === i);
}
const camModuleLoaded = () => ls('/sys/module').includes('uvcvideo');
async function privacyGet() {
  let micApps = [], mute = { muted: null, level: null };
  try {
    const outs = await pactlJson('source-outputs');
    micApps = [...new Set(outs.map((o) => o.properties?.['application.name'] || o.properties?.['application.process.binary']).filter(Boolean))].map((name) => ({ name, path: name, active: true, lastUsed: Date.now() }));
    mute = await volume('source');
  } catch {}
  return {
    mic: { allow: mute.muted === null ? true : !mute.muted, apps: micApps, mute },
    cam: { allow: camModuleLoaded() || cams().length > 0, apps: camUsers(), devices: cams() },
  };
}
async function privacySet(kind, allow) {
  if (kind === 'mic') {
    const src = await pactlJson('sources');
    for (const s of src.filter((x) => !/\.monitor$/.test(x.name))) await run('pactl', ['set-source-mute', s.name, allow ? '0' : '1']);
    return privacyGet();
  }
  if (kind === 'cam') {
    // Taking the camera driver out is the real hardware-level switch on Linux. It needs admin, so pkexec asks.
    if (process.env.HS_LINUX_NO_PKEXEC) throw new Error('camera switch needs admin (skipped in tests)');
    const r = await run('pkexec', ['/usr/sbin/modprobe', allow ? 'uvcvideo' : '-r', ...(allow ? [] : ['uvcvideo'])], { timeout: 60000 });
    if (!r.ok) throw new Error(/in use/i.test(r.err) ? 'an app is using the camera: close it first' : (r.err.trim() || 'not allowed'));
    return privacyGet();
  }
  throw new Error('unknown device ' + kind);
}

// ---------- media (MPRIS players through playerctl) ----------
async function mediaGet() {
  if (!has('playerctl')) return { available: false, error: 'playerctl missing' };
  const r = await run('playerctl', ['metadata', '--format', '{{status}}\t{{title}}\t{{artist}}\t{{album}}\t{{playerName}}']);
  if (!r.ok || !r.out.trim()) return { available: false };
  const [status, title, artist, album, app] = r.out.trim().split('\t');
  return { available: true, title: title || '', artist: artist || '', album: album || '', app: app || '', status: (status || '').toLowerCase() };
}
async function mediaCmd(action) {
  const a = { toggle: 'play-pause', next: 'next', prev: 'previous', play: 'play', pause: 'pause', stop: 'stop' }[action];
  if (!a) throw new Error('unknown media action');
  if (!has('playerctl')) throw new Error('playerctl missing');
  await run('playerctl', [a]);
  await new Promise((r) => setTimeout(r, 250));
  return mediaGet();
}

// ---------- VPN (WireGuard through NetworkManager) ----------
async function vpnWg(action, conf, name) {
  if (!has('nmcli')) return { ok: false, installed: false, error: "NetworkManager (nmcli) isn't installed" };
  if (!/^[\w.-]{1,15}$/.test(name || '')) return { ok: false, installed: true, error: 'bad tunnel name' };
  const state = async () => { const r = await run('nmcli', ['-t', '-f', 'NAME,TYPE,DEVICE', 'connection', 'show', '--active']); return r.out.split('\n').some((l) => l.startsWith(name + ':')) ? 'RUNNING' : null; };
  const exists = async () => (await run('nmcli', ['-t', '-f', 'NAME', 'connection', 'show'])).out.split('\n').includes(name);
  if (action === 'up') {
    if (!(await exists())) {
      if (!conf || !fs.existsSync(conf)) return { ok: false, installed: true, error: 'the VPN config file is missing' };
      const tmp = path.join(os.tmpdir(), name + '.conf'); fs.copyFileSync(conf, tmp); // nmcli names the tunnel after the file
      const im = await run('nmcli', ['connection', 'import', 'type', 'wireguard', 'file', tmp]); try { fs.unlinkSync(tmp); } catch {}
      if (!im.ok) return { ok: false, installed: true, error: im.err.trim() };
      await run('nmcli', ['connection', 'modify', name, 'connection.autoconnect', 'no']);
    }
    if (await state()) return { ok: true, installed: true, state: 'RUNNING' };
    const up = await run('nmcli', ['connection', 'up', name], { timeout: 30000 });
    const s = await state();
    return { ok: s === 'RUNNING', installed: true, state: s, error: up.ok ? null : up.err.trim() };
  }
  if (action === 'down') {
    if (!(await state())) return { ok: true, installed: true, state: null };
    const dn = await run('nmcli', ['connection', 'down', name]);
    const s = await state();
    return { ok: s == null, installed: true, state: s, error: dn.ok ? null : dn.err.trim() };
  }
  return { ok: true, installed: true, state: await state() };
}

// ---------- displays (read only on Linux for now) ----------
async function displays() {
  if (has('kscreen-doctor')) {
    const r = await run('kscreen-doctor', ['-j']);
    try {
      const j = JSON.parse(r.out);
      const list = (j.outputs || []).filter((o) => o.connected).map((o) => {
        const cur = (o.modes || []).find((m) => m.id === o.currentModeId);
        return { device: o.name, name: o.name, primary: !!o.priority && o.priority === 1, enabled: !!o.enabled, w: cur?.size?.width, h: cur?.size?.height, hz: cur ? Math.round(cur.refreshRate) : null,
          modes: (o.modes || []).map((m) => [m.size.width, m.size.height, Math.round(m.refreshRate)]).sort((a, b) => b[0] * b[1] - a[0] * a[1] || b[2] - a[2]) };
      });
      return { displays: list, topology: list.filter((d) => d.enabled).length > 1 ? 'extend' : 'internal', pending: false, readOnly: true };
    } catch {}
  }
  return { displays: [], topology: null, pending: false, readOnly: true };
}

// ---------- the command table ----------
const H = {
  status: async () => ({
    elevated: false, linux: true,
    acer: (({ ok, error }) => ({ ok, error }))(acerState()),
    gpu: { ok: gpu.ok, name: gpu.name, error: gpu.error, maxClock: gpu.maxClock, maxMemClock: gpu.maxMemClock, tSlowdown: null, tShutdown: null, tMax: null, tTarget: 87 },
    cpu: { lhmVoltage: false, lhmNote: 'Linux', tjmax: 100, model: cpuModel },
    presets: Object.fromEntries(Object.entries(PRESETS).map(([k, p]) => [k, { label: p.label, desc: p.desc }])),
    curves: CURVES, fans: { ...fans }, overheat: { ...overheat }, exclude,
  }),
  'power.get': async () => ({ overlay: null, cpuMax: null, boost: null, acerProfile: await powerProfile(), gpuMax: null, gpuRange: [300, gpu.maxClock || 0], memMax: null, memRange: [405, gpu.maxMemClock || 0], linux: true }),
  'power.set': async (a) => {
    let result = 'not on Linux yet';
    if (a.key === 'acerProfile' || a.key === 'overlay') result = 'profile → ' + (await setPowerProfile(a.value ?? a.profile ?? a.mode));
    return { result, state: await H['power.get']() };
  },
  'preset.apply': async (a) => {
    const p = PRESETS[a.name]; if (!p) throw new Error('unknown preset');
    const steps = [];
    try { steps.push({ step: 'Power profile → ' + (await setPowerProfile(p.profile)), ok: true, msg: 'ok' }); } catch (e) { steps.push({ step: 'Power profile', ok: false, msg: e.message }); }
    fans.mode = p.fanMode; fans.cpuCurve = CURVES[p.curve].cpu; fans.gpuCurve = CURVES[p.curve].gpu;
    steps.push({ step: 'Fans → firmware auto (fan control is off on Linux for now)', ok: false, msg: fans.error });
    return { steps, fans: { ...fans }, power: await H['power.get']() };
  },
  'fans.set': async (a) => { if (a.mode) fans.mode = a.mode; if (Array.isArray(a.cpu)) fans.cpuCurve = a.cpu; if (Array.isArray(a.gpu)) fans.gpuCurve = a.gpu; return { ...fans }; },
  'fans.health': async () => { throw new Error('the fan check is off on Linux until it is tested on this laptop'); },
  'overheat.set': async (a) => {
    if (typeof a.enabled === 'boolean') overheat.enabled = a.enabled;
    if (a.cpu != null) overheat.cpuLimit = Math.min(97, Math.max(60, +a.cpu));
    if (a.gpu != null) overheat.gpuLimit = Math.min(94, Math.max(60, +a.gpu));
    if (typeof a.maxFans === 'boolean') overheat.maxFans = a.maxFans;
    if (typeof a.throttle === 'boolean') overheat.throttle = a.throttle;
    return { ...overheat };
  },
  'overheat.simulate': async (a) => { overheat.simulated = !!a.on; overheat.active = !!a.on; overheat.reason = a.on ? 'test' : null; return { ...overheat }; },

  procs: async () => sampleProcs(),
  'procs.names': async () => [...new Set((lastProcs.length ? lastProcs : sampleProcs()).map((p) => p.name))],
  vram: async () => ({ list: [], gpu: gpu.last }),
  'mem.plan': async () => ({ actions: [], skipped: [], top: [...lastProcs].sort((a, b) => b.mem - a.mem).slice(0, 5).map((p) => ({ name: p.name, mem: p.mem })), linux: true, note: 'Linux frees unused memory by itself; nothing to trim' }),
  'mem.run': async () => { const m = os.freemem(); return { trimmed: 0, flushOk: false, purgeOk: false, availableBefore: m, availableAfter: m, freeAfter: m, linux: true, note: 'Linux frees unused memory by itself' }; },
  'mem.exclude': async (a) => { if (Array.isArray(a.list)) exclude = a.list.filter((x) => typeof x === 'string' && x.trim()); return exclude; },
  'proc.kill': async (a) => { process.kill(guard(a.pid), 'SIGTERM'); return true; },
  'proc.path': async (a) => { try { return fs.readlinkSync(`/proc/${+a.pid}/exe`); } catch { return null; } },
  'proc.info': async (a) => procInfo(+a.pid),
  'proc.tree': async (a) => { const pid = guard(a.pid); try { process.kill(-pid, 'SIGTERM'); } catch { process.kill(pid, 'SIGTERM'); } return true; },
  'proc.suspend': async (a) => { process.kill(guard(a.pid), a.on === false ? 'SIGCONT' : 'SIGSTOP'); return true; },
  'proc.priority': async (a) => {
    const nice = { idle: 19, low: 10, below: 5, normal: 0, above: -5, high: -10 }[a.level];
    if (nice == null) throw new Error(a.level === 'realtime' ? 'REALTIME can freeze the system: use HIGH instead' : 'unknown level');
    if (nice < 0) throw new Error('raising priority needs admin on Linux');
    os.setPriority(guard(a.pid), nice); return true;
  },
  'proc.efficiency': async (a) => { os.setPriority(guard(a.pid), a.on === false ? 0 : 10); return true; },

  'audio.devices': () => audioList(),
  'audio.default': async (a) => { const l = await audioList(); const isIn = l.inputs.some((d) => d.id === a.id); await run('pactl', [isIn ? 'set-default-source' : 'set-default-sink', String(a.id)]); return audioList(); },
  'audio.volume': async (a) => {
    if (a.level != null) await run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', Math.round(Math.max(0, Math.min(1, +a.level)) * 100) + '%']);
    if (a.muted != null) await run('pactl', ['set-sink-mute', '@DEFAULT_SINK@', a.muted ? '1' : '0']);
    const v = await volume('sink'); return { ...v, device: (await audioList().catch(() => ({ outputs: [] }))).outputs.find((d) => d.isDefault)?.name || null };
  },
  'audio.getVolume': async () => { const v = await volume('sink'); return { ...v, device: (await audioList().catch(() => ({ outputs: [] }))).outputs.find((d) => d.isDefault)?.name || null }; },
  'audio.capture': async () => ({ running: false, source: null, error: 'live audio for the visualizer comes from the page on Linux' }),
  'privacy.get': () => privacyGet(),
  'privacy.set': (a) => privacySet(a.kind, !!a.allow),
  'mic.mute': async (a) => { await run('pactl', ['set-source-mute', '@DEFAULT_SOURCE@', a.muted ? '1' : '0']); return volume('source'); },
  'cam.hard': async (a) => privacySet('cam', !!a.enable),
  'media.get': () => mediaGet(),
  'media.cmd': (a) => mediaCmd(a.action || 'toggle'),

  'sys.slow': () => sysSlow(),
  'net.adapters': async () => adapters(),
  'display.list': () => displays(),
  'desk.covered': async () => ({ covered: false }),
  'win.at': async () => null, 'win.rect': async () => null, 'win.find': async () => null,
  'keys.lastApp': async () => ({ app: null }),
  lock: async () => { const r = await run('loginctl', ['lock-session']); if (!r.ok) await run('xdg-screensaver', ['lock']); return true; },
  'vpn.wg': (a) => vpnWg(a.action, a.conf, a.name),
  'regulator.check': async () => ({ task: true, current: true, linux: true }),
  'regulator.install': async () => ({ ok: true, linux: true }),
  'task.install': async () => { throw new Error('not needed on Linux'); },
  'task.remove': async () => true,
  'lib.load': async () => NOT_HERE('Reading the Rekordbox library'),
  'lib.wave': async () => NOT_HERE('Rekordbox waveforms'),
  'lib.features': async () => ({}),
  'lib.dropFix': async () => NOT_HERE('Rekordbox drop fixing'),
};

// ---------- telemetry: the same "telemetry" event every second ----------
function telemetry(send) {
  let tick = 0;
  setInterval(() => {
    try {
      const c = cpuNow();
      const cpuT = cpuTemp();
      const rpms = fanRpms();
      const g = gpu.last;
      const gpuT = g?.temp ?? null;
      overheat.peakCpu = Math.max(overheat.peakCpu ?? 0, cpuT ?? 0) || null;
      overheat.peakGpu = Math.max(overheat.peakGpu ?? 0, gpuT ?? 0) || null;
      const hot = overheat.enabled && ((cpuT ?? 0) >= overheat.cpuLimit || (gpuT ?? 0) >= overheat.gpuLimit);
      if (!overheat.simulated) { if (hot && !overheat.active) overheat.since = Date.now(); overheat.active = hot; overheat.reason = hot ? 'hot (Linux: warning only)' : null; if (!hot) overheat.since = null; }
      send('telemetry', {
        t: Date.now(),
        cpu: { clock: c.clock, util: c.util, power: null, temp: cpuT, voltage: null, fanRpm: rpms[0]?.rpm ?? null, tjmax: 100 },
        gpu: g, gpuTemp: gpuT, gpuFanRpm: rpms[1]?.rpm ?? null,
        io: ioRead(), fans: { ...fans }, alarm: { ...overheat },
        acerProfile: tick % 5 === 0 ? rd(PP) : null,
      });
      if (tick % 2 === 0) mediaGet().then((m) => send('media', m)).catch(() => {});
    } catch (e) { process.stderr.write('telemetry: ' + e.message + '\n'); }
    tick++;
  }, 1000);
}

// ---------- connect back to HYPERSPACE ----------
if (require.main === module) {
  if (!PORT || !TOKEN) { process.stderr.write('usage: linux-core.js --port N --token T\n'); process.exit(2); }
  try { fs.mkdirSync(stateDir, { recursive: true }); } catch {}
  const sock = net.connect(PORT, '127.0.0.1', () => {
    sock.write(JSON.stringify({ hello: TOKEN, elevated: false, pid: process.pid, path: __filename, user: os.userInfo().username }) + '\n');
    startGpu();
    telemetry((ev, data) => sock.write(JSON.stringify({ ev, data }) + '\n'));
  });
  let buf = '';
  sock.setEncoding('utf8');
  sock.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let m; try { m = JSON.parse(line); } catch { continue; }
      const h = H[m.cmd];
      Promise.resolve().then(() => { if (!h) throw new Error(`${m.cmd} is not on Linux yet`); return h(m.args || {}); })
        .then((data) => sock.write(JSON.stringify({ id: m.id, ok: true, data: data === undefined ? null : data }) + '\n'))
        .catch((e) => sock.write(JSON.stringify({ id: m.id, ok: false, error: e.message }) + '\n'));
    }
  });
  sock.on('close', () => process.exit(0));
  sock.on('error', () => process.exit(1));
}
module.exports = { H, sampleProcs, sysSlow, adapters, cpuTemp, fanRpms, acerState };
