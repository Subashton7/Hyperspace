// DEEP SCAN on the phone: the worked-out parts, as plain functions with no page in them, so they can be checked in node.
// Input: one answer of the laptop's phoneDeep call (src/phone-deep.js). Output: the verdict ("why is it loud"), the cards and
// the memory split. The laptop's own DEEP SCAN page has the same thresholds (renderer/deepscan.js); a shared helper
// (renderer/deepscan-data.js, in another branch) can replace this file later: keep the function names and shapes.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.PhoneDeepCalc = make();
})(typeof self !== 'undefined' ? self : this, function () {
  const MB = 1048576;
  const r0 = (x) => (x == null || !isFinite(x) ? '--' : String(Math.round(x)));
  const fmtB = (b) => { if (b == null || !isFinite(b)) return '—'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; b = +b; while (Math.abs(b) >= 1024 && i < 4) { b /= 1024; i++; } return `${b.toFixed(b >= 100 || !i ? 0 : 1)} ${u[i]}`; };
  const fmtN = (n) => (n == null || !isFinite(n) ? '--' : Math.round(n).toLocaleString('en-US'));
  const fmtRate = (b) => `${fmtB(b)}/s`;
  const KNOWN = { msmpeng: 'Windows Defender is scanning', tiworker: 'Windows Update is installing', searchindexer: 'Windows is indexing files for search', compattelrunner: 'Windows is running a compatibility scan', wmiprvse: 'Frequent hardware queries (WMI)' };

  // which chip is which: the card is the one whose own memory matches what the card itself reports, else the one with the
  // most memory of its own; the one that only borrows RAM is the built-in graphics
  function adapters(d) {
    const g = d.gpu || {};
    const list = (g.adapters || []).map((a) => ({ ...a, mem: (a.ded || 0) + (a.shared || 0), busy: a.busy || 0 })).filter((a) => a.busy > 0 || a.mem > 48 * MB);
    const tm = g.memUsed == null ? null : g.memUsed > 1e7 ? g.memUsed : g.memUsed * MB;
    const own = list.filter((a) => (a.ded || 0) > 16 * MB);
    const card = tm != null && own.length ? [...own].sort((a, b) => Math.abs(a.ded - tm) - Math.abs(b.ded - tm))[0] : [...own].sort((a, b) => b.ded - a.ded)[0];
    for (const a of list) {
      if (a === card) { a.kind = 'card'; a.label = 'GRAPHICS CARD'; } else if ((a.shared || 0) > 32 * MB || a.busy > 0) { a.kind = 'igpu'; a.label = 'BUILT-IN GRAPHICS'; } else { a.kind = 'other'; a.label = 'OTHER DISPLAY CHIP'; }
    }
    return list.sort((a, b) => (a.kind === 'card' ? -1 : 0) - (b.kind === 'card' ? -1 : 0));
  }
  // every app that draws: its busiest engine, and its graphics memory split by chip
  function gpuApps(d) {
    const ads = adapters(d), kindOf = (i) => (ads.find((a) => a.i === i) || {}).kind || 'other';
    const m = new Map();
    for (const a of (d.gpu && d.gpu.apps) || []) {
      const key = String(a.name).toLowerCase();
      const g = m.get(key) || { name: a.name, eng: {}, card3d: 0, ded: 0, shared: 0, kinds: new Set(), n: 0 };
      g.n++; g.ded += a.ded || 0; g.shared += a.shared || 0;
      const kind = kindOf(a.a);
      if ((a.ded || 0) > 0 || Object.values(a.eng || {}).some((v) => v >= 0.5)) g.kinds.add(kind);
      for (const [k, v] of Object.entries(a.eng || {})) { g.eng[k] = Math.min(100, Math.max(g.eng[k] || 0, v)); if (kind === 'card' && k === '3d') g.card3d = Math.min(100, g.card3d + v); }
      m.set(key, g);
    }
    return [...m.values()].map((g) => ({ ...g, kinds: [...g.kinds], load: Math.max(0, ...Object.values(g.eng)) })).sort((a, b) => b.load - a.load || b.ded - a.ded);
  }
  // where the RAM is: apps, compressed, windows itself, standby cache (kept for speed), free
  function ramSplit(d) {
    const m = d.mem || {};
    if (!m.total) return null;
    const total = m.total, standby = m.standby || 0, free = Math.max(0, m.free || 0), modified = Math.max(0, m.modified || 0);
    const inUse = Math.max(0, total - (m.avail || 0) - modified);
    const top = (d.apps || []).slice(0, 6).map((a) => ({ name: a.name, size: a.mem }));
    const compressed = m.compressed || 0, kernel = (m.nonPaged || 0) + (m.driver || 0);
    const rest = Math.max(0, inUse - top.reduce((a, t) => a + t.size, 0) - compressed - kernel);
    return { total, inUse, standby, free, modified, avail: m.avail || 0, compressed, kernel, rest, top, pct: inUse / total * 100 };
  }
  function state(d) {
    const c = d.cool || {};
    const rpm = Math.max(c.cpuFan || 0, c.gpuFan || 0), hot = Math.max(c.cpuTemp || 0, (c.gpuTemp || 0) + 5), w = (c.cpuW || 0) + (c.gpuW || 0);
    if (!d.have || !d.have.tele) return { k: 'wait', w: 'NO SENSORS' };
    if (rpm >= 6500 || hot >= 95) return { k: 'scream', w: 'NEAR LIMIT' };
    if (rpm >= 4500 || hot >= 85 || w >= 90) return { k: 'hot', w: 'HIGH LOAD' };
    if (rpm >= 2600 || hot >= 72 || w >= 40) return { k: 'busy', w: 'MODERATE LOAD' };
    return { k: 'calm', w: 'LOW LOAD' };
  }
  function fanBand(rpm) {
    if (!rpm) return 'OFF';
    return rpm < 2200 ? 'LOW' : rpm < 3600 ? 'MODERATE' : rpm < 5000 ? 'ELEVATED' : rpm < 6500 ? 'HIGH' : 'MAXIMUM';
  }
  // ranked causes with the evidence behind each; anything worked out rather than measured says "likely"
  function causes(d) {
    const c = d.cool || {}, g = d.gpu || {}, cpu = d.cpu || {}, out = [];
    const ga = gpuApps(d), topCpu = (d.appsCpu || [])[0];
    const top3d = [...ga].filter((a) => a.card3d > 1).sort((a, b) => b.card3d - a.card3d)[0] || [...ga].filter((a) => (a.eng['3d'] || 0) > 1).sort((a, b) => (b.eng['3d'] || 0) - (a.eng['3d'] || 0))[0];
    const cw = c.cpuW, gw = c.gpuW, ct = c.cpuTemp, gt = c.gpuTemp, rpm = Math.max(c.cpuFan || 0, c.gpuFan || 0);
    if (gw != null && (gw >= 18 || (g.util || 0) >= 35)) {
      const e3 = top3d && (top3d.card3d || top3d.eng['3d']);
      out.push({ s: gw * 1.15 + (gt > 75 ? 12 : 0), k: 'gpu', t: 'Graphics card under high load', why: `${top3d ? top3d.name : 'An app'} keeps it busy${e3 ? ` (3D engine ${Math.round(e3)}%)` : ''}. Nearly all of that power becomes heat, which the fans must remove.`,
        ev: [`${r0(gw)} W${g.limit ? ` of ${r0(g.limit)} W` : ''}`, gt != null && `${gt}°C`, g.util != null && `${r0(g.util)}% busy`] });
    }
    if (cw != null && (cw >= 20 || (cpu.pct || 0) >= 45)) {
      const boost = cpu.perfPct > 105 && cpu.freq ? ` Turbo boost is active at about ${(cpu.freq * cpu.perfPct / 100 / 1000).toFixed(1)} GHz, which raises power draw.` : '';
      out.push({ s: cw + (ct > 85 ? 12 : 0), k: 'cpu', t: 'Processor under high load', why: `Mostly ${topCpu ? `${topCpu.name} at ${r0(topCpu.cpu)}% of the whole chip` : 'background work'}.${boost}`, ev: [`${r0(cw)} W`, ct != null && `${ct}°C`, cpu.pct != null && `${r0(cpu.pct)}% busy`] });
    }
    if (g.throttle && g.throttle.length) out.push({ s: 40, k: 'hot', t: 'Graphics card is throttling', why: `Limited by: ${g.throttle.join(', ')}. It slows down to stay within its temperature or power limit.`, ev: [gt != null && `${gt}°C`, gw != null && `${r0(gw)} W`] });
    if (ct != null && ct >= 90) out.push({ s: 45, k: 'hot', t: 'Processor near its thermal limit', why: 'Above 90°C the fans rise to maximum and the processor may lower its clock speed. Normal under sustained load; clean vents or a cooling pad lower it.', ev: [`${ct}°C`] });
    if (c.mode === 'max' && rpm > 4500) out.push({ s: 50, k: 'fan', t: 'Fans are set to maximum', why: 'Fan mode MAX holds the fans at full speed whatever the temperature.', ev: [`${fmtN(rpm)} rpm`] });
    for (const a of adapters(d)) {
      const dec = (a.eng || {}).videodecode || 0, enc = (a.eng || {}).videoencode || 0, where = a.kind === 'card' ? 'graphics card' : 'built-in graphics';
      const owner = (k) => ga.filter((x) => (x.eng[k] || 0) > 1).sort((x, y) => (y.eng[k] || 0) - (x.eng[k] || 0))[0];
      if (enc >= 3) { const o = owner('videoencode'); out.push({ s: 8 + enc / 4, k: 'vid', t: 'Video encoder active', why: `${o ? o.name : 'An app'} is using the video encoder on the ${where}. This adds little heat.`, ev: [`encode ${r0(enc)}%`] }); }
      if (dec >= 3) { const o = owner('videodecode'); out.push({ s: 4 + dec / 6, k: 'vid', t: 'Video decoder active', why: `${o ? o.name : 'An app'} is decoding video on the ${where}: hardware decoding, very little heat.`, ev: [`decode ${r0(dec)}%`] }); }
    }
    const rs = ramSplit(d), m = d.mem || {};
    if (rs && (rs.pct >= 88 || (m.hardFaults || 0) > 400)) {
      const big = (d.apps || [])[0];
      out.push({ s: 25 + (m.hardFaults || 0) / 60, k: 'ram', t: 'Memory nearly full', why: `Windows is fetching from the SSD ${fmtN(m.hardFaults)} times a second because memory is short. Largest app: ${big ? `${big.name} ${fmtB(big.mem)}` : '?'}. This causes stutter rather than heat.`, ev: [`${r0(rs.pct)}% in use`, `${fmtB(rs.avail)} available`] });
    }
    const disk = (d.drives || []).find((x) => (x.busy || 0) > 70 && !d.first);
    if (disk) { const io = (d.io || [])[0]; out.push({ s: 12, k: 'disk', t: `Drive ${String(disk.name).toUpperCase()} at high utilization`, why: `${io ? `${io.name} is moving ${fmtRate(io.io)}` : 'Something is reading or writing a lot'}. This slows loading but adds little heat.`, ev: [`${r0(disk.busy)}% busy`] }); }
    for (const [n, msg] of Object.entries(KNOWN)) {
      const p = (d.appsCpu || []).find((x) => x.name.toLowerCase() === n);
      if (p && p.cpu >= 6) out.push({ s: 6 + p.cpu / 2, k: 'bg', t: msg, why: `${p.name} is using ${r0(p.cpu)}% of the processor in the background. It stops when the task completes.`, ev: [`${r0(p.cpu)}% CPU`] });
    }
    if (d.battery && d.battery.charging && (d.battery.pct == null || d.battery.pct < 90)) out.push({ s: 5, k: 'bg', likely: true, t: 'Battery charging', why: 'Charging adds a small amount of heat.', ev: [`${r0(d.battery.pct)}%`] });
    return out.sort((a, b) => b.s - a.s);
  }
  // the one-line answer
  function verdict(d) {
    const st = state(d), list = causes(d), c = d.cool || {};
    const rpm = Math.max(c.cpuFan || 0, c.gpuFan || 0), fansKnown = c.cpuFan != null || c.gpuFan != null, band = fansKnown ? fanBand(rpm) : '';
    const fanSay = !fansKnown ? '' : band === 'OFF' ? 'Fans off. ' : `Fan speed ${band.toLowerCase()}. `;
    let say;
    if (st.k === 'wait') say = list.length ? `No sensor readings (temperatures and fan speed need the laptop's hardware helper). Main cause by load: ${list[0].t.toLowerCase()}.` : 'No sensor readings (temperatures and fan speed need the laptop\'s hardware helper). Memory, graphics and processor are still shown below.';
    else if (!list.length || st.k === 'calm') say = `${fanSay}No significant load: processor ${r0(c.cpuW)} W, graphics card ${r0(c.gpuW)} W.`;
    else say = `${fanSay}Main cause: ${list[0].t.charAt(0).toLowerCase()}${list[0].t.slice(1)}.`;
    return { ...st, say, band, causes: list };
  }
  const lvl = (v, warm, hot) => (v == null ? '' : v >= hot ? 'hot' : v >= warm ? 'warm' : 'ok');
  // the five cards of the DEEP SCAN home: [{ id, title, big, sub, pct, lvl }]
  function cards(d) {
    const c = d.cool || {}, cpu = d.cpu || {}, g = d.gpu || {}, rs = ramSplit(d), dr = [...(d.drives || [])].sort((a, b) => (b.busy || 0) - (a.busy || 0))[0];
    const ads = adapters(d), card = ads.find((a) => a.kind === 'card') || ads[0];
    const vram = card ? card.ded + (card.kind === 'card' ? 0 : card.shared) : null;
    const rpm = Math.max(c.cpuFan || 0, c.gpuFan || 0);
    return [
      { id: 'cpu', title: 'CPU', big: cpu.pct == null ? '--' : `${r0(cpu.pct)}%`, sub: [c.cpuTemp != null && `${c.cpuTemp}°C`, c.cpuW != null && `${r0(c.cpuW)} W`, cpu.cores && cpu.cores.length && `${cpu.cores.length} threads`].filter(Boolean).join(' · '), pct: cpu.pct, lvl: lvl(Math.max(cpu.pct || 0, (c.cpuTemp || 0) - 20), 55, 80) },
      { id: 'gpu', title: 'GPU', big: g.util == null ? '--' : `${r0(g.util)}%`, sub: [c.gpuTemp != null && `${c.gpuTemp}°C`, c.gpuW != null && `${r0(c.gpuW)} W`, vram != null && `${fmtB(vram)} video memory`].filter(Boolean).join(' · '), pct: g.util, lvl: lvl(Math.max(g.util || 0, (c.gpuTemp || 0) - 15), 55, 80) },
      { id: 'mem', title: 'MEMORY', big: rs ? `${r0(rs.pct)}%` : '--', sub: rs ? `${fmtB(rs.inUse)} of ${fmtB(rs.total)} · ${fmtB(rs.avail)} free` : '', pct: rs && rs.pct, lvl: lvl(rs && rs.pct, 75, 88) },
      { id: 'drives', title: 'DRIVES', big: dr && dr.busy != null ? `${r0(dr.busy)}%` : '--', sub: dr ? `${dr.name} · ↓${fmtRate(dr.read)} ↑${fmtRate(dr.write)}` : '', pct: dr && dr.busy, lvl: lvl(dr && dr.busy, 50, 80) },
      { id: 'cool', title: 'COOLING', big: rpm ? `${fmtN(rpm)}` : c.cpuFan != null || c.gpuFan != null ? 'OFF' : '--', sub: c.cpuFan != null || c.gpuFan != null ? `CPU ${fmtN(c.cpuFan)} · GPU ${fmtN(c.gpuFan)} rpm${c.mode ? ` · ${c.mode.toUpperCase()}` : ''}` : 'no fan sensor', pct: rpm ? Math.min(100, rpm / 6500 * 100) : 0, lvl: lvl(rpm, 3600, 5000) },
    ];
  }
  return { adapters, gpuApps, ramSplit, state, fanBand, causes, verdict, cards, fmtB, fmtN, fmtRate, r0 };
});
