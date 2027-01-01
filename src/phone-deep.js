// DEEP SCAN and OPERATIONS on the phone: two read-only calls. They read what the laptop's own pages read (src/deepscan.js,
// the telemetry, the sample behind HOME) and send the phone only numbers and plain app names:
//   no process ids, no window titles, no file paths, no command lines.
// Looked up by name when called (like phone-budget.js), so an older laptop without deepScan just says "no such call".
//   phoneDeep(): one reading, never older than ~1.5 s. The first read after a quiet spell can take a minute (the laptop starts
//     its reader), so this call never waits longer than ~12 s: it answers { warming: true } and the phone asks again.
//   phoneOps(): temperatures, fans, memory, top apps. Cheap: samples the laptop already takes.
const MB = 1048576;
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
const r1 = (x) => (num(x) == null ? null : Math.round(x * 10) / 10);
// an app's name for display: no ".exe", no folders, no odd characters, short
const pretty = (n) => String(n || '?').replace(/^.*[\\/]/, '').replace(/\.exe$/i, '').replace(/[^\w .+()\-]/g, '').slice(0, 40) || '?';
const group = (list, keys) => {
  const m = new Map();
  for (const p of Array.isArray(list) ? list : []) {
    const name = pretty(p && p.name), k = name.toLowerCase();
    const g = m.get(k) || { name, n: 0 };
    g.n++;
    for (const key of keys) g[key] = (g[key] || 0) + (num(p[key]) || 0);
    m.set(k, g);
  }
  return [...m.values()];
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = function phoneDeep({ api, getTele }) {
  const need = (name) => { if (typeof api[name] !== 'function') throw new Error('no such call'); return api[name]; };
  const tele = () => { try { return (getTele && getTele()) || null; } catch { return null; } };

  // ---------------- DEEP SCAN ----------------
  let last = null, lastAt = 0, inflight = null, lastErr = '';
  function refresh() {
    if (!inflight) {
      inflight = Promise.resolve(need('deepScan')()).then((r) => { if (r && r.ok) { last = r; lastAt = Date.now(); lastErr = ''; } else lastErr = String((r && r.error) || 'no reading'); return r; })
        .catch((e) => { lastErr = e.message; return { ok: false, error: e.message }; }).finally(() => { inflight = null; });
    }
    return inflight;
  }
  async function phoneDeep() {
    need('deepScan');
    const fresh = last && Date.now() - lastAt < 1500;
    if (!fresh) {
      const r = await Promise.race([refresh(), wait(12000).then(() => null)]);
      // nothing yet: still starting (or resting after a stuck read): the phone shows "warming up" and asks again
      if (!last || Date.now() - lastAt > 120000) {
        if (r && !r.ok && !/timeout|resting|reader|starting/i.test(lastErr)) throw new Error(lastErr || 'the laptop could not read this');
        return { warming: true };
      }
    }
    const d = last, p = (typeof api.perf === 'function' && await Promise.resolve(api.perf()).catch(() => null)) || {}, t = tele() || {};
    const g = t.gpu || {}, c = t.cpu || {};
    const adapters0 = (d.gpu && Array.isArray(d.gpu.adapters) ? d.gpu.adapters : []).map((a, i) => ({ i, luid: a.luid, busy: r1(Math.max(0, ...Object.values(a.eng || {}).map((v) => +v || 0))), ded: num(a.ded) || 0, shared: num(a.shared) || 0, eng: engines(a.eng) }));
    const idx = new Map(adapters0.map((a) => [a.luid, a.i])), adapters = adapters0.map(({ luid, ...a }) => a); // (the chip's own id never leaves the laptop: apps point at a chip by its number)
    const gpuApps = ((d.gpu && d.gpu.apps) || []).slice(0, 24).map((a) => ({ name: pretty(a.name), a: idx.get(a.luid) ?? -1, eng: engines(a.eng), ded: num(a.ded) || 0, shared: num(a.shared) || 0 }));
    const procs = Array.isArray(d.procs) ? d.procs : [];
    const apps = group(procs, ['priv', 'cpu', 'th', 'faults']).filter((a) => !/^(idle|system idle process|memory compression)$/i.test(a.name))
      .map((a) => ({ name: a.name, n: a.n, mem: a.priv, cpu: r1(a.cpu), th: a.th, faults: r1(a.faults) }));
    const m = d.mem || {};
    return {
      t: d.t, first: !!d.first,
      cpu: { pct: r1(p.cpu), temp: num(c.temp), power: r1(c.power), fan: num(c.fanRpm), clock: num(c.clock), cores: (Array.isArray(p.cores) ? p.cores : []).slice(0, 64).map((x) => Math.round(+x || 0)),
        perfPct: r1(d.cpu && d.cpu.perfPct), freq: r1(d.cpu && d.cpu.freq), dpc: r1(d.cpu && d.cpu.dpc), intr: r1(d.cpu && d.cpu.intr), parked: num(d.cpu && d.cpu.parked),
        queue: r1(d.sys && d.sys.queue), ctx: r1(d.sys && d.sys.ctx), procs: num(d.sys && d.sys.processes), threads: num(d.sys && d.sys.threads), up: num(d.sys && d.sys.upSec) },
      gpu: { util: r1(g.util), temp: num(t.gpuTemp), power: r1(g.power), limit: r1(g.powerLimit), clock: num(g.clock), memUsed: num(g.memUsed), throttle: (Array.isArray(g.throttle) ? g.throttle : []).slice(0, 6).map((x) => String(x).slice(0, 30)), fan: num(t.gpuFanRpm), adapters, apps: gpuApps },
      mem: { total: num(p.mem && p.mem.total), used: num(p.mem && p.mem.used), avail: num(m.avail), free: num(m.free), standby: (num(m.standbyNormal) || 0) + (num(m.standbyReserve) || 0) + (num(m.standbyCore) || 0), modified: num(m.modified),
        compressed: num(d.compressed), nonPaged: num(m.nonPagedPool), paged: num(m.pagedPool), driver: num(m.driverRes), committed: num(m.committed), commitLimit: num(m.commitLimit),
        hardFaults: r1(m.hardFaults), pagesIn: r1(m.pagesIn), pagesOut: r1(m.pagesOut), pagefile: (Array.isArray(d.pagefile) ? d.pagefile : []).slice(0, 4).map((x) => ({ pct: r1(x.pct), peak: r1(x.peak) })) },
      drives: (Array.isArray(d.disks) ? d.disks : []).slice(0, 8).map((x) => ({ name: String(x.name || '').replace(/^\d+\s*/, '').slice(0, 24) || 'drive', busy: r1(x.busy), read: num(x.read), write: num(x.write), lat: num(x.lat), queue: r1(x.queue) })),
      space: (Array.isArray(p.drives) ? p.drives : []).slice(0, 12).map((x) => ({ mount: String(x.mount || '').slice(0, 3), size: num(x.size), used: num(x.used) })),
      io: group(d.ioProcs, ['io']).map((x) => ({ name: x.name, io: x.io })).sort((a, b) => b.io - a.io).slice(0, 5),
      cool: { cpuTemp: num(c.temp), gpuTemp: num(t.gpuTemp), cpuFan: num(c.fanRpm), gpuFan: num(t.gpuFanRpm), cpuW: r1(c.power), gpuW: r1(g.power), mode: String((t.fans && t.fans.mode) || '').slice(0, 20), alarm: !!(t.alarm && t.alarm.active), cpuLimit: num(t.alarm && t.alarm.cpuLimit), gpuLimit: num(t.alarm && t.alarm.gpuLimit) },
      have: { tele: !!tele(), fans: c.fanRpm != null || t.gpuFanRpm != null },
      apps: apps.sort((a, b) => b.mem - a.mem).slice(0, 12), appsCpu: apps.slice().sort((a, b) => (b.cpu || 0) - (a.cpu || 0)).slice(0, 8),
      battery: p.battery ? { pct: num(p.battery.pct), charging: !!p.battery.charging } : null,
    };
  }
  function engines(e) {
    const out = {};
    for (const [k, v] of Object.entries(e || {})) { const key = /^compute/.test(k) ? 'compute' : String(k).slice(0, 20); if (num(+v) != null) out[key] = Math.min(100, Math.max(out[key] || 0, r1(+v))); }
    return out;
  }

  // ---------------- OPERATIONS ----------------
  async function phoneOps() {
    if (typeof api.perf !== 'function') throw new Error('no such call');
    const p = await Promise.resolve(api.perf()).catch(() => null) || {}, t = tele() || {};
    let procs = [];
    if (typeof api.procs === 'function') { try { const r = await api.procs({ gpu: false }); procs = (r && r.list) || []; } catch {} }
    const apps = group(procs, ['cpu', 'mem']).filter((a) => !/^(idle|system idle process|system|registry|memory compression)$/i.test(a.name));
    const c = t.cpu || {}, g = t.gpu || {};
    let cfg = null; try { if (typeof api.config === 'function') cfg = await api.config(); } catch {}
    return {
      t: Date.now(),
      temps: { cpu: num(c.temp), gpu: num(t.gpuTemp), cpuLimit: num(t.alarm && t.alarm.cpuLimit), gpuLimit: num(t.alarm && t.alarm.gpuLimit), alarm: !!(t.alarm && t.alarm.active) },
      fans: { cpu: num(c.fanRpm), gpu: num(t.gpuFanRpm), mode: String((t.fans && t.fans.mode) || (cfg && cfg.fans && cfg.fans.mode) || '').slice(0, 20), preset: String((cfg && cfg.preset) || '').slice(0, 20) },
      power: { cpuW: r1(c.power), gpuW: r1(g.power) },
      cpu: { pct: r1(p.cpu), clock: num(c.clock), cores: Array.isArray(p.cores) ? p.cores.length : null }, gpu: { pct: r1(p.gpu != null ? p.gpu : g.util), memUsed: num(g.memUsed) },
      mem: { used: num(p.mem && p.mem.used), total: num(p.mem && p.mem.total) },
      net: p.net ? { rx: num(p.net.rx), tx: num(p.net.tx) } : null,
      battery: p.battery ? { pct: num(p.battery.pct), charging: !!p.battery.charging } : null,
      uptime: num(p.uptime),
      sensors: !!tele(),
      byCpu: apps.slice().sort((a, b) => b.cpu - a.cpu).slice(0, 8).map((a) => ({ name: a.name, n: a.n, cpu: r1(a.cpu), mem: a.mem })),
      byMem: apps.slice().sort((a, b) => b.mem - a.mem).slice(0, 8).map((a) => ({ name: a.name, n: a.n, cpu: r1(a.cpu), mem: a.mem })),
    };
  }
  return { phoneDeep, phoneOps };
};
module.exports.pretty = pretty;
module.exports.MB = MB;
