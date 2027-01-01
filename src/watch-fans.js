// The fans for HYPERSPACE Watch (hsw/1 section 10, page "fans"): the five choices of COOLING and one speed for both fans by hand.
// The same road as HARDWARE > FAN CURVES (renderer/afterburner.js) and the phone: HyperCore's fans.set, then the setting is saved and
// told to every window, so that page follows at once. Nothing else of the fans is reachable from here: no free curves, no limits, and
// HyperCore's own heat safety stays above whatever is chosen.
'use strict';
const PRESETS = ['quiet', 'balanced', 'aggressive'], MODES = ['auto', ...PRESETS, 'max'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const flat = (c) => (Array.isArray(c) && c.length && c.every((p) => p[1] === c[0][1]) ? c[0][1] : null);
const oops = (text) => Object.assign(new Error(text), { plain: true });

// deps: online() elevated() tele() = the newest telemetry, saved() = config.fans, save(fans), call(cmd, args)
module.exports = function watchFans(deps) {
  let curves = null, chain = Promise.resolve();
  async function tuned() { if (!curves) { const s = await deps.call('status', {}); if (s && s.curves && PRESETS.every((k) => s.curves[k] && s.curves[k].cpu && s.curves[k].gpu)) curves = s.curves; } if (!curves) throw oops('The laptop\'s fan settings aren\'t loaded yet.'); return curves; }
  const which = (f, c) => { if (f.mode !== 'curve') return f.mode === 'max' ? 'max' : 'auto'; for (const k of PRESETS) if (c && same(c[k].cpu, f.cpu) && same(c[k].gpu, f.gpu)) return k; return ''; };
  function check() { if (!deps.online()) throw oops('The laptop\'s helper isn\'t running.'); if (!deps.elevated()) throw oops('HYPERSPACE needs admin rights for the fans.'); }
  // one change after the other, the newest one last
  const set = (make) => { const p = chain.then(async () => {
    check();
    const c = await tuned(), old = deps.saved() || {}, f = make(c, old); f.cpu ||= old.cpu || c.balanced.cpu; f.gpu ||= old.gpu || c.balanced.gpu; // (always with both curves: the page only follows a setting that is complete)
    const r = await deps.call('fans.set', f);
    if (r && r.mode && r.mode !== f.mode) throw oops('The laptop kept its own fan setting.');
    await deps.save(f); return true;
  }); chain = p.catch(() => {}); return p; };
  return {
    MODES,
    async get() {
      const t = deps.tele() || {}, f = deps.saved() || {}, num = (v) => (typeof v === 'number' && v > 0 ? Math.round(v) : null);
      let c = null; if (deps.online()) c = await tuned().catch(() => null);
      const a = f.mode === 'curve' ? flat(f.cpu) : null, b = f.mode === 'curve' ? flat(f.gpu) : null;
      const cpu = t.cpu || {}, rpm = (v) => (typeof v === 'number' && v >= 0 ? Math.round(v) : null);
      return { ok: !!deps.online() && !!deps.elevated(), online: !!deps.online(), mode: which(f, c), hand: a !== null && a === b ? a : -1, cpu: rpm(cpu.fanRpm ?? t.cpuFanRpm), gpu: rpm(t.gpuFanRpm ?? (t.gpu || {}).fanRpm), ct: num(cpu.temp), gt: num(t.gpuTemp ?? (t.gpu || {}).temp) };
    },
    mode: (id) => { if (!MODES.includes(id)) return Promise.reject(oops('The laptop doesn\'t know that fan mode.')); return set((c, old) => (PRESETS.includes(id) ? { mode: 'curve', cpu: c[id].cpu, gpu: c[id].gpu } : { mode: id, cpu: old.cpu, gpu: old.gpu })); },
    // by hand: a level line, exactly as the page's own sliders make it
    hand: (v) => { if (!Number.isInteger(v) || v < 0 || v > 100) return Promise.reject(oops('That speed doesn\'t fit.')); return set(() => ({ mode: 'curve', cpu: [[40, v], [95, v]], gpu: [[40, v], [95, v]] })); },
  };
};
