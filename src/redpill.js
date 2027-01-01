// RED PILL START, the machine scan (main process side). One READ-ONLY call, rpProbe(name), that the first-run film
// (renderer/redpill.js) asks for one reading at a time. Nothing here writes settings, touches USB history, starts
// the HyperCore helper or opens a window. Every reading is raced against its own time budget, so a slow probe is
// simply left out of the show. Anything it can't read comes back as null and is never invented.
//
// Privacy: no serial numbers, no user name, no computer name, no network names or addresses, no drive labels.
// Gear is reduced to a known brand + model word taken from a whitelist; anything else is only counted as "a device".
//
// Dev-only mask (never packaged): HS_REDPILL_MASK=battery,gear,gpu hides those readings so the "missing hardware"
// paths can be tested. It can only remove readings, never add or change them.
const os = require('os');
const fs = require('fs');

const BUDGET = { cpu: 1500, gpu: 4000, mem: 1000, os: 1500, drives: 3000, screens: 1000, battery: 5000, gear: 7000 };
const NAMES = Object.keys(BUDGET);

const race = (p, ms) => new Promise((resolve) => {
  const t = setTimeout(() => resolve(null), ms);
  Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v == null ? null : v); }, () => { clearTimeout(t); resolve(null); });
});

// ---- words that must never show: this person's user name and computer name (and anything that looks like a serial) ----
function privateWords() {
  const w = new Set();
  try { const u = os.userInfo().username; if (u && u.length > 1) w.add(u.toLowerCase()); } catch {}
  try { const h = os.hostname(); if (h && h.length > 1) { w.add(h.toLowerCase()); w.add(h.toLowerCase().split('.')[0]); } } catch {}
  return [...w].filter((x) => x.length > 1);
}
const hasPrivate = (s, words) => { const l = String(s).toLowerCase(); return words.some((w) => l.includes(w)); };
const looksSerial = (s) => /\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{9,}\b/.test(s) || /\b[0-9A-F]{8,}\b/i.test(s) || /\{[0-9a-f-]{8,}\}/i.test(s);

// ---- gear: known controllers / interfaces only, by whitelist ----
// kind: dj (DJ controllers, mixers, MIDI pads/keys), audio (audio interfaces), pad (game controllers), cam (cameras / capture)
const GEAR = [
  ['dj', /\b(Pioneer(?:\s*DJ)?|AlphaTheta|Denon(?:\s*DJ)?|Numark|Reloop|Hercules|Native Instruments|Traktor|Maschine|Komplete Kontrol|Kontrol\s*[A-Z]\d+|Novation|Launchpad|Launchkey|Launch Control|Akai(?:\s*Pro)?|APC\s*(?:Mini|\d+|Key)|MPK\s*\w+|MPD\s*\w+|Arturia|KeyLab|MiniLab|BeatStep|Ableton Push|Push\s*[23]|Behringer\s*(?:BCR|BCF|X-?Touch|CMD)\w*|nanoKONTROL\w*|nanoKEY\w*|nanoPAD\w*|Korg|Roland\s*(?:DJ|TR|SP|FA|A-?\d+)\w*|DDJ-?\s*\w+|XDJ-?\s*\w+|DJM-?\s*\w+|CDJ-?\s*\w+|Mixtrack\s*\w*|Mixon\s*\w*|Mixstream\s*\w*|Inpulse\s*\w*|Rane\s*\w+|MIDI|Midi Fighter)\b/i],
  ['audio', /\b(Focusrite|Scarlett\s*\w*|Clarett\s*\w*|Behringer\s*(?:UMC|U-?Phoria|UCA|XR)\w*|UMC\s*\d+\w*|Audient\s*\w*|MOTU\s*\w*|RME\s*\w*|Babyface|Fireface|PreSonus\s*\w*|AudioBox\s*\w*|Studio\s*\d{2,4}\w*|Steinberg\s*\w*|UR\d{2,3}\w*|Universal Audio|Apollo\s*\w*|Volt\s*\d\w*|Komplete Audio\s*\w*|Audio\s*Interface|SSL\s*2\+?|Zoom\s*(?:UAC|U-?\d+|L-?\d+)\w*|Tascam\s*\w*|Yamaha\s*(?:AG|MG|Steinberg)\w*|Native Instruments Traktor Audio\s*\w*|Traktor Audio\s*\w*|Soundcraft\s*\w*|Mackie\s*\w*|M-?Audio\s*\w*|ASIO)\b/i],
  ['pad', /\b(Xbox\s*(?:360|One|Series|Wireless|Controller)?\s*\w*|DualSense\s*\w*|DualShock\s*\w*|Wireless Controller|Pro Controller|Joy-?Con\s*\w*|Stadia|Logitech\s*F\d{3}|Gamepad|Game Controller|Steam Controller)\b/i],
  ['cam', /\b(Webcam|HD\s*Webcam|Brio\s*\d*|C9\d{2}|Elgato\s*(?:Cam Link|Facecam|HD60|4K60)\w*|Cam Link\s*\w*|Capture Card|Razer Kiyo\w*|OBSBOT\s*\w*)\b/i],
];

// names: raw device names (strings). Returns [{ kind, label }] with brand+model only, no duplicates, nothing private
function classifyGear(names, words) {
  const words_ = words || [];
  const out = [], seen = new Set();
  for (let raw of names || []) {
    raw = String(raw || '').trim();
    if (!raw || /synthetic|virtual|bus|enumerator|composite|root hub|hid-compliant/i.test(raw) || hasPrivate(raw, words || []) || /['’]s\b/i.test(raw)) continue; // "Ashton's headset" and the like
    for (const [kind, re] of GEAR) {
      const m = raw.match(re);
      if (!m) continue;
      let label = m[0].replace(/\s+/g, ' ').trim();
      // brand + up to two model words that follow it ("Pioneer DDJ-FLX4"), never a driver word, never anything serial-like
      const after = raw.slice(m.index + m[0].length).match(/^((?:\s+[A-Za-z0-9+\-]{1,12}){1,2})/);
      if (after) {
        const words = after[1].trim().split(/\s+/);
        const keep = [];
        for (const w of words) { if (/^(USB|Audio|Driver|ASIO|Device|Controller|MIDI|Wireless|HID|Input|Output|Interface|\d{1,3}k|\(.*)$/i.test(w) || looksSerial(w) || hasPrivate(w, words_)) break; keep.push(w); }
        if (keep.length) label += ' ' + keep.join(' ');
      }
      if (label.length < 3 || looksSerial(label)) continue;
      if (/^midi$/i.test(label)) label = 'MIDI device'; // a driver word with no brand: keep it generic
      if (/^asio$/i.test(label)) continue; // a driver, not a device
      const key = kind + ':' + label.toLowerCase();
      if (!seen.has(key)) { seen.add(key); out.push({ kind, label }); }
      break;
    }
  }
  return out.slice(0, 8);
}

// ---- individual readings ----
const cleanCpu = (s) => String(s || '').replace(/\(R\)|\(TM\)|®|™/g, '').replace(/^\d+(st|nd|rd|th)\s+Gen\s+/i, '').replace(/\s+(CPU|Processor)\b/i, '').replace(/\s+@.*$/, '').replace(/\s+/g, ' ').trim();

function readCpu() {
  const c = os.cpus() || [];
  if (!c.length) return null;
  const name = cleanCpu(c[0].model);
  return { name: name || null, threads: c.length, ghz: c[0].speed ? Math.round(c[0].speed / 100) / 10 : null };
}
function readMem() {
  const t = os.totalmem();
  return t > 0 ? { gb: Math.round(t / 2 ** 30) } : null;
}
function readOs(platform = process.platform) {
  if (platform === 'win32') {
    const b = parseInt((os.release() || '').split('.')[2], 10);
    if (!b) return { name: 'Windows' };
    return { name: b >= 22000 ? 'Windows 11' : 'Windows 10' };
  }
  if (platform === 'linux') return { name: 'Linux' };
  if (platform === 'darwin') return { name: 'macOS' };
  return null;
}
const goodGpu = (n) => n && !/basic render|basic display|remote display|virtual|parsec|citrix|indirect display|mirror|meta virtual/i.test(n);
async function readGpu(ctx) {
  let list = [];
  try { const i = await ctx.staticInfo(); list = (i && i.gpu) || []; } catch {}
  if (!list.length && ctx.gpuInfo) {
    try { const g = await ctx.gpuInfo(); const d = g && g.gpuDevice && g.gpuDevice[0]; if (d && d.deviceString) list = [d.deviceString]; } catch {}
  }
  list = [...new Set(list.map((n) => String(n).replace(/\(R\)|\(TM\)|®|™/g, '').replace(/\s+/g, ' ').trim()).filter(goodGpu))];
  if (!list.length) return null;
  const rank = (n) => (/nvidia|geforce|rtx|gtx|radeon rx|radeon pro|arc\s*[ab]\d/i.test(n) ? 0 : 1);
  list.sort((a, b) => rank(a) - rank(b));
  return { names: list.slice(0, 2), dedicated: rank(list[0]) === 0 };
}
async function readDrives(ctx) {
  let d = [];
  try { d = await ctx.drives(); } catch {}
  d = (d || []).filter((x) => x && x.size > 2 ** 30).slice(0, 6);
  if (!d.length) return null;
  return { list: d.map((x) => ({ id: x.mount ? String(x.mount).replace(/[^A-Za-z]/g, '').slice(0, 1) : '', gb: Math.round(x.size / 1e9), usedPct: Math.round((x.used / x.size) * 100) })) };
}
function readScreens(ctx) {
  const ds = ctx.displays ? ctx.displays() : [];
  if (!ds || !ds.length) return null;
  return { list: ds.slice(0, 6).map((d) => ({ w: Math.round(d.size.width * (d.scaleFactor || 1)), h: Math.round(d.size.height * (d.scaleFactor || 1)), hz: d.displayFrequency || null, internal: !!d.internal })) };
}
async function readBattery(ctx, platform = process.platform) {
  // Linux: the kernel lists real batteries, a desktop has none
  if (platform === 'linux') {
    try {
      const base = '/sys/class/power_supply';
      for (const n of fs.readdirSync(base)) {
        if (!/^BAT/i.test(n)) continue;
        const pct = parseInt(fs.readFileSync(`${base}/${n}/capacity`, 'utf8'), 10);
        const st = String(fs.readFileSync(`${base}/${n}/status`, 'utf8')).trim();
        if (Number.isFinite(pct)) return { pct, charging: /charging|full/i.test(st) && !/discharging/i.test(st) };
      }
    } catch {}
    return null;
  }
  if (platform !== 'win32') return null;
  let b = null;
  try { const p = ctx.perf && ctx.perf(); b = p && p.battery; } catch {}
  if (!b) { try { b = await ctx.battery(); } catch {} }
  return b && Number.isFinite(b.pct) ? { pct: Math.round(b.pct), charging: !!b.charging } : null;
}
const PS_GEAR = "$ErrorActionPreference='SilentlyContinue'; Get-PnpDevice -PresentOnly | Where-Object { $_.Class -in 'MEDIA','AudioEndpoint','USB','HIDClass','Camera','Image','Bluetooth','XboxComposite','MIDI' -and $_.FriendlyName } | ForEach-Object { $_.FriendlyName } | Sort-Object -Unique | ConvertTo-Json -Compress";
async function readGear(ctx, platform = process.platform) {
  let names = [];
  if (platform === 'win32') {
    const o = await ctx.run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_GEAR], BUDGET.gear - 500);
    try { const j = JSON.parse(String(o || '').trim() || '[]'); names = Array.isArray(j) ? j : [j]; } catch {}
  } else if (platform === 'linux') {
    try { names = fs.readFileSync('/proc/asound/cards', 'utf8').split(/\r?\n/).filter((l) => /^\s*\d+\s+\[/.test(l)).map((l) => l.replace(/^\s*\d+\s+\[[^\]]*\]\s*:\s*/, '')); } catch {}
  }
  const list = classifyGear(names, privateWords());
  return list.length ? { list } : null;
}

// ---- the call ----
function attach(ctx) {
  const mask = new Set(!ctx.packaged && process.env.HS_REDPILL_MASK ? process.env.HS_REDPILL_MASK.split(',').map((x) => x.trim()) : []);
  const readers = {
    cpu: () => readCpu(), mem: () => readMem(), os: () => readOs(),
    gpu: () => readGpu(ctx), drives: () => readDrives(ctx), screens: () => readScreens(ctx),
    battery: () => readBattery(ctx), gear: () => readGear(ctx),
  };
  return {
    // one reading by name; null = not available (left out of the show)
    rpProbe: async (name) => {
      if (!NAMES.includes(name) || mask.has(name)) return null;
      return race(readers[name](), BUDGET[name]);
    },
    rpNames: () => NAMES.slice(),
  };
}

module.exports = { attach, classifyGear, readOs, readBattery, readGear, privateWords, cleanCpu, BUDGET };
