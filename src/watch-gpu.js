// The GPU number while a watch is looking (CPU, memory, temperatures and the NVIDIA card are fresh every second anyway: they come
// from Windows' own counters and the core, window or not). Only the integrated graphics are read on demand, normally every 10 s and
// only while a HYPERSPACE window or a phone is looking. A watch that has its screen on and shows the numbers gets them from the core's
// own process list instead, every 3 s (the core reads its GPU counters no faster than that). Nothing runs otherwise.
//   online() = the core is there, procs() = the core's process list with GPU numbers. Measured: about 60 ms of processor time a look (2% of one core);
//   the very first look can take many seconds on a busy laptop, so there is never a second one waiting, and after a failure it leaves the core alone for 30 s
module.exports = ({ online, procs, now = Date.now, every = (fn, ms) => { const t = setInterval(fn, ms); t.unref?.(); return () => clearInterval(t); }, ms = 3100 }) => {
  let stop = null, busy = false, last = 0, rest = 0, v = null;
  async function look() {
    if (busy || !online() || now() < rest) return;
    busy = true;
    try {
      const l = (await procs()) || [], t = now();
      // the counters tell the average since the look before this one: after a pause that says nothing about now
      if (t - last < 10e3) v = { t, pct: Math.min(100, l.reduce((a, p) => a + (p.gpu || 0), 0)) };
      last = t;
    } catch { rest = now() + 30e3; } finally { busy = false; }
  }
  return {
    set(on) { if (!!on === !!stop) return; if (on) { stop = every(look, ms); look(); } else { stop(); stop = null; v = null; } },
    on: () => !!stop,
    pct: () => (v && now() - v.t < 10e3 ? v.pct : null),
  };
};
