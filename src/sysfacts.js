// System facts without piling up PowerShell / WMI.
//
// 2026-11-21: the `systeminformation` package starts a fresh powershell.exe for every WMI query and never kills
// it. When WMI got slow (WmiPrvSE at 100%), every `info` call left ~10 hung PowerShells behind, ~22 in all, and
// new PowerShells PC-wide stopped starting. So:
//   - static facts (CPU, OS, GPU, machine) come from the registry + os module: reg.exe, no WMI at all,
//     computed once per run and kept on disk for a week;
//   - the few things only WMI knows (physical core count, battery) go through ONE guarded PowerShell:
//     never two at once, killed (whole tree) after a timeout, and after a failure we wait before asking again.
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const kill = (pid) => { try { execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {}); } catch {} };

// execFile that always ends: on timeout the child and its children are killed
function run(file, args, ms = 8000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (!done) { done = true; clearTimeout(t); resolve(r); } };
    let child;
    try {
      child = execFile(file, args, { windowsHide: true, maxBuffer: 4 << 20 }, (e, out) => finish(e ? null : String(out || '')));
    } catch { return resolve(null); }
    const t = setTimeout(() => { if (child.pid) kill(child.pid); finish(null); }, ms);
  });
}

const reg = (key, extra = []) => run('reg.exe', ['query', key, ...extra], 5000).then((o) => o || '');
const regVal = (out, name) => { const m = out.match(new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.*)$`, 'mi')); return m ? m[1].trim() : ''; };

// ---- one guarded PowerShell for WMI-only facts ----
let psBusy = null;
let psNextOk = 0, psFails = 0;
function ps(cmd, ms = 15000) {
  if (psBusy) return psBusy.then(() => ps(cmd, ms)); // queue behind the one in flight, never two at once
  if (Date.now() < psNextOk) return Promise.resolve(null); // WMI was stuck lately: don't add load
  psBusy = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], ms).then((out) => {
    psBusy = null;
    if (out == null) { psFails++; psNextOk = Date.now() + Math.min(30 * 60e3, 60e3 * 2 ** (psFails - 1)); } else psFails = 0;
    return out;
  });
  return psBusy;
}

// ---- static info ----
let dataDir = null;
const setDataDir = (d) => { dataDir = d; };
const cacheFile = () => dataDir && path.join(dataDir, 'sysfacts.json');
function readCache() {
  try { return JSON.parse(fs.readFileSync(cacheFile(), 'utf8')); } catch { return {}; }
}
function writeCache(patch) {
  if (!cacheFile()) return;
  try { fs.writeFileSync(cacheFile(), JSON.stringify({ ...readCache(), ...patch })); } catch {}
}

const WEEK = 7 * 864e5;
let staticP = null;
function staticInfo() {
  return (staticP ||= (async () => {
    const c = readCache().static;
    if (c && c.host === os.hostname() && Date.now() - (c.at || 0) < WEEK) return c.info;
    const info = await readStatic();
    writeCache({ static: { at: Date.now(), host: os.hostname(), info } });
    return info;
  })().catch(() => { staticP = null; return readStatic(); }));
}

// Linux: /etc/os-release, the firmware's DMI names and the PCI list. No helper programs except lspci (one call).
async function readStaticLinux() {
  const rd = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
  const osr = Object.fromEntries(rd('/etc/os-release').split('\n').map((l) => l.split('=')).filter((x) => x.length > 1).map(([k, ...v]) => [k, v.join('=').replace(/^"|"$/g, '')]));
  const manufacturer = rd('/sys/class/dmi/id/sys_vendor'), model = rd('/sys/class/dmi/id/product_name');
  const pci = (await run('lspci', [], 5000)) || '';
  const gpu = [...new Set(pci.split('\n').filter((l) => /VGA|3D controller|Display controller/.test(l)).map((l) => l.replace(/^.*?: /, '').replace(/\(rev .*\)$/, '').replace(/Corporation /, '').trim()))];
  const cpus = os.cpus();
  return {
    cpu: (cpus[0]?.model || '').replace(/®|™|\(R\)|\(TM\)/g, '').replace(/^\d+(st|nd|rd|th)\s+Gen\s+/i, '').replace(/\s+/g, ' ').trim(),
    cores: cpus.length,
    os: (osr.PRETTY_NAME || `Linux ${os.release()}`) + (/kde|plasma/i.test(process.env.XDG_CURRENT_DESKTOP || '') ? ' · KDE Plasma' : ''),
    host: os.hostname(),
    gpu,
    memTotal: os.totalmem(),
    machine: `${manufacturer} ${model}`.trim(),
    acer: /acer/i.test(manufacturer),
  };
}

async function readStatic() {
  if (process.platform === 'linux') return readStaticLinux();
  const [nt, bios, gpus] = await Promise.all([
    reg('HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'),
    reg('HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS'),
    reg('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}', ['/s', '/v', 'DriverDesc']),
  ]);
  const build = regVal(nt, 'CurrentBuild') || regVal(nt, 'CurrentBuildNumber');
  let distro = regVal(nt, 'ProductName') || 'Windows';
  if (+build >= 22000) distro = distro.replace(/Windows 10/, 'Windows 11'); // ProductName still says 10 on Windows 11
  if (!/^Microsoft /.test(distro)) distro = `Microsoft ${distro}`;
  const gpu = [...new Set([...gpus.matchAll(/DriverDesc\s+REG_SZ\s+(.+)/g)].map((m) => m[1].replace(/\(R\)|\(TM\)/g, '').replace(/\s+/g, ' ').trim()))];
  const manufacturer = regVal(bios, 'SystemManufacturer');
  const model = regVal(bios, 'SystemProductName');
  const cpus = os.cpus();
  return {
    cpu: (cpus[0]?.model || '').replace(/®|™|\(R\)|\(TM\)/g, '').replace(/^\d+(st|nd|rd|th)\s+Gen\s+/i, '').replace(/\s+/g, ' ').trim(),
    cores: cpus.length,
    os: `${distro} ${build}`.trim(),
    host: os.hostname(),
    gpu,
    memTotal: os.totalmem(),
    machine: `${manufacturer} ${model}`.trim(),
    acer: /acer/i.test(manufacturer), // fan curves, Acer profiles and the NitroSense key only exist there
  };
}

// physical cores: only WMI knows; asked once ever (kept on disk), never twice at the same time
let physP = null;
function physicalCores() {
  const c = readCache().physical;
  if (c) return Promise.resolve(c);
  return (physP ||= ps('(Get-CimInstance Win32_Processor -Property NumberOfCores | Measure-Object NumberOfCores -Sum).Sum').then((o) => {
    physP = null;
    const n = parseInt(o, 10) || 0;
    if (n) writeCache({ physical: n });
    return n;
  }));
}

// battery (fallback only, when the core isn't running): at most every 2 min, and never again on a PC without one
let batt = { at: 0, v: null, none: false };
async function battery() {
  if (batt.none || Date.now() - batt.at < 120e3) return batt.v;
  batt.at = Date.now();
  if (process.platform === 'linux') {
    const b = (() => { try { return fs.readdirSync('/sys/class/power_supply').find((x) => fs.readFileSync(`/sys/class/power_supply/${x}/type`, 'utf8').trim() === 'Battery'); } catch { return null; } })();
    if (!b) { batt.none = true; return (batt.v = null); }
    const r = (f) => { try { return fs.readFileSync(`/sys/class/power_supply/${b}/${f}`, 'utf8').trim(); } catch { return ''; } };
    return (batt.v = { pct: +r('capacity'), charging: r('status') === 'Charging' });
  }
  const o = await ps('$b = Get-CimInstance Win32_Battery -Property EstimatedChargeRemaining, BatteryStatus | Select-Object -First 1; if ($b) { "$($b.EstimatedChargeRemaining) $($b.BatteryStatus)" } else { "NONE" }');
  if (o == null) return batt.v;
  if (/NONE/.test(o)) { batt.none = true; return (batt.v = null); }
  const [pct, st] = o.trim().split(/\s+/).map(Number);
  return (batt.v = { pct, charging: [2, 6, 7, 8, 9, 11].includes(st) });
}

// drives: fs.statfs per drive letter, in-process, no child at all
async function drives() {
  const out = [];
  if (process.platform === 'linux') {
    for (const mount of ['/', '/home', ...['/media', '/mnt', '/run/media'].flatMap((d) => { try { return fs.readdirSync(d).map((x) => path.join(d, x)); } catch { return []; } })]) {
      try { const s = await fs.promises.statfs(mount); const size = s.blocks * s.bsize; if (size > 0 && !out.some((o) => o.size === size && o.used === size - s.bfree * s.bsize)) out.push({ mount, size, used: size - s.bfree * s.bsize }); } catch {}
    }
    return out;
  }
  for (let i = 67; i <= 90; i++) { // C..Z
    const mount = `${String.fromCharCode(i)}:`;
    try {
      const s = await fs.promises.statfs(mount + '\\');
      const size = s.blocks * s.bsize;
      if (size > 0) out.push({ mount, size, used: size - s.bfree * s.bsize });
    } catch {}
  }
  return out;
}

module.exports = { setDataDir, staticInfo, physicalCores, battery, drives, run };
