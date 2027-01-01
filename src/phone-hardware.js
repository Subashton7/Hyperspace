// HARDWARE on the phone: the laptop's USB sockets (and what hangs off each, hubs included) and its battery. Read-only: it reads the
// same USB scan the laptop's HARDWARE page does and sends a short, plain copy. Never sent: serial numbers, instance ids, bus
// addresses, vendor/product ids, driver names, the battery's model code. One scan at a time and never older than ~4 s.
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
const r1 = (x) => (num(x) == null ? null : Math.round(x * 10) / 10);
const str = (x, n) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n) : '');
// the device's own name, not Windows' generic one (same rule as the laptop's page)
const GENERIC = /composite|^generic|^usb (input|device)/i;
function title(d) {
  if (d.product && !/^usb\d|hub$/i.test(d.product) && GENERIC.test(d.name)) return d.product;
  const f = (d.functions || []).filter((x) => !/^(HID|USB|Microsoft|Generic|Intel Tile)/i.test(x) && !/enumerator|ethernet|usb device|composite/i.test(x)).sort((a, b) => a.length - b.length)[0];
  return GENERIC.test(d.name) && f ? f : d.name;
}
function dev(d, depth = 0) {
  if (!d || typeof d !== 'object') return null;
  const o = { name: str(title(d), 60) || 'USB device', maker: str(d.maker, 40), speed: str(d.speed, 24), gen: str(d.gen, 16), maxMa: num(d.maxMa) != null && d.maxMa >= 0 ? d.maxMa : null, selfPowered: !!d.selfPowered, isHub: !!d.isHub, kind: str(d.cls, 30),
    drives: (Array.isArray(d.drives) ? d.drives : []).slice(0, 4).map((x) => ({ letter: str(x.letter, 3), label: str(x.label, 30), free: num(x.free), size: num(x.size) })),
    nets: (Array.isArray(d.nets) ? d.nets : []).slice(0, 3).map((x) => ({ name: str(x.name, 40), up: !!x.up, mbps: num(x.mbps) })) };
  if (d.hub && depth < 4) o.hub = { busPowered: d.hub.busPowered === false ? false : d.hub.busPowered === true ? true : null, usedMa: num(d.hub.usedMa), ports: (Array.isArray(d.hub.ports) ? d.hub.ports : []).slice(0, 16).map((p) => ({ port: num(p.port), device: dev(p.device, depth + 1) })) };
  return o;
}
const count = (d) => (d ? 1 + (d.hub ? d.hub.ports.reduce((n, p) => n + count(p.device), 0) : 0) : 0);

module.exports = function phoneHardware({ usb, perf, ms = 15000 }) {
  let cache = null, inflight = null, good = null;
  const scan = () => {
    if (cache && Date.now() - cache.at < 4000) return Promise.resolve(cache.v);
    if (!inflight) inflight = Promise.resolve().then(usb).then((t) => { cache = good = { at: Date.now(), v: t }; return t; }).finally(() => { inflight = null; });
    return inflight;
  };
  async function phoneHardware() {
    if (typeof usb !== 'function') throw new Error('no such call');
    let t = null, err = '', staleAt = null;
    try { t = await Promise.race([scan(), new Promise((_, rej) => setTimeout(() => rej(new Error('The USB scan is slow.')), ms))]); } catch (e) { err = str(e.message, 160) || 'could not read the USB ports'; }
    if (!t && good) { t = good.v; staleAt = good.at; } // (a failed scan serves the last good one, marked: the phone's copy is never replaced by an empty one)
    const pw = (t && t.power) || {};
    let batteries = [];
    if (pw.battery) {
      batteries = [{ pct: r1(pw.percent), charging: !!pw.charging, plugged: !!pw.plugged, critical: !!pw.critical, volts: r1(pw.volts), amps: num(pw.amps) == null ? null : Math.round(pw.amps * 100) / 100,
        watts: r1(pw.charging ? pw.chargeW : pw.dischargeW), remainWh: r1(pw.remainWh), fullWh: r1(pw.fullWh), designWh: r1(pw.designWh), health: r1(pw.health), cycles: num(pw.cycles),
        minutesLeft: num(pw.minutesLeft), minutesToFull: num(pw.minutesToFull), maker: str(pw.maker, 30), chemistry: /^li/i.test(pw.chemistry || '') ? 'lithium-ion' : str(pw.chemistry, 16) }];
    } else if (typeof perf === 'function') {
      try { const p = await Promise.resolve(perf()); if (p && p.battery && num(p.battery.pct) != null) batteries = [{ pct: r1(p.battery.pct), charging: !!p.battery.charging, plugged: !!p.battery.charging }]; } catch {}
    }
    if (!t && !batteries.length && err) throw new Error(err);
    const sockets = ((t && t.sockets) || []).slice(0, 12).map((s) => ({ label: str(s.label, 20), kind: str(s.kind, 12), usedMa: num(s.usedMa), supplyMa: num(s.supplyMa), device: dev(s.device) }));
    const builtin = ((t && t.builtin) || []).slice(0, 24).map((d) => dev(d)).filter(Boolean);
    return { t: Date.now(), usb: !!t, error: t && !staleAt ? '' : err, staleAt, totalMa: num(t && t.totalMa), sockets, builtin, batteries, devices: sockets.reduce((n, s) => n + count(s.device), 0) };
  }
  return { phoneHardware };
};
module.exports.dev = dev;
