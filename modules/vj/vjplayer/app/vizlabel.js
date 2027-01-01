/* vizlabel.js: VJ VISUALIZER labels. Turns the feature curves from vizanalyze.js into coloured sections
   (CHILL / GROOVE / BUILD / DROP / BREAK / STROBE) with a 0-100 intensity each.
   Everything tweakable lives in LABELS and DEFAULTS at the top. The app's Tuning panel saves changes to settings.json
   (Visualizer folder), so re-tuning never needs a re-analysis: labels are recomputed from the saved curves instantly.
   Works in the app (window.VJVizLabel) and in Node tests (module.exports). */
(function (root) {
  'use strict';

  /* ---- the themes: key, shown name, colour, what it means ---- */
  const LABELS = {
    chill:  { name: 'CHILL',  color: '#3ad6ff', hint: 'calm, slow, dark or soft: intros, breakdowns, ambient' },
    groove: { name: 'GROOVE', color: '#9b6bff', hint: 'steady middle energy: verses, rolling parts' },
    build:  { name: 'BUILD',  color: '#ffb020', hint: 'energy climbing toward a jump: risers, build-ups' },
    drop:   { name: 'DROP',   color: '#ff2e88', hint: 'high energy: goes with a drop' },
    brk:    { name: 'BREAK',  color: '#19e6a0', hint: 'sudden fall after a high part' },
    strobe: { name: 'STROBE', color: '#ffffff', hint: 'heavy flashing: use with care' }
  };
  const ORDER = ['chill', 'groove', 'build', 'drop', 'brk', 'strobe'];

  /* ---- the knobs (all 0..1 energy unless the name says sec) ---- */
  const DEFAULTS = {
    soundMix: 0.6,     // how much the music decides vs the picture (only for videos whose sound is not silent)
    wMot: 0.45, wFla: 0.25, wBri: 0.15, wSat: 0.15,     // picture energy recipe
    wRms: 0.40, wBass: 0.35, wFlux: 0.25,               // sound energy recipe
    motFull: 150, flaFull: 100, briFull: 150, satFull: 150, // raw value that counts as "full" (0..255 scale)
    rmsFloor: 150, rmsFull: 210, fluxFull: 20,          // sound: 150 ~ -26 dB (quiet), 210 ~ -8 dB (loud master)
    smoothSec: 2,      // smoothing of the energy curve
    winSec: 4,         // how far each side we compare to find a change
    novMin: 0.10,      // how big a change must be to start a new section
    minSec: 8,         // shortest section allowed
    mergeDiff: 0.07,   // neighbours closer than this in energy are joined
    chillMax: 0.30,    // below = CHILL
    dropMin: 0.56,     // at or above = DROP
    jumpMin: 0.12,     // a step this big counts as a jump (drop after build, break after drop)
    buildRise: 0.14,   // energy must climb this much across a section to be a BUILD
    buildTail: 12,     // sec: look this far back before a DROP for a build-up hidden at the end of the part before
    strobeMin: 0.45    // flash level for STROBE
  };

  const clamp = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
  const mean = (a, s, e) => { let t = 0; for (let i = s; i < e; i++) t += a[i]; return e > s ? t / (e - s) : 0; };
  function smooth(a, w) { if (w <= 1) return a.slice(); const out = new Array(a.length), h = Math.floor(w / 2); let t = 0, n = 0, lo = 0, hi = -1; for (let i = 0; i < a.length; i++) { const L = Math.max(0, i - h), H = Math.min(a.length - 1, i + h); while (hi < H) { hi++; t += a[hi]; n++; } while (lo < L) { t -= a[lo]; lo++; n--; } out[i] = t / n; } return out; }
  function slope(a, s, e) { const n = e - s; if (n < 2) return 0; let sx = 0, sy = 0, sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { const y = a[s + i]; sx += i; sy += y; sxy += i * y; sxx += i * i; } const d = n * sxx - sx * sx; return d ? (n * sxy - sx * sy) / d : 0; }

  /* energy per step, 0..1, absolute (so a calm loop stays calm and a loud loop stays loud) */
  function energy(data, P) {
    const f = data.f, n = f.bri.length, E = new Array(n), V = new Array(n), A = data.sound && f.rms ? new Array(n) : null, F = new Array(n);
    const vw = P.wMot + P.wFla + P.wBri + P.wSat || 1, aw = P.wRms + P.wBass + P.wFlux || 1;
    for (let i = 0; i < n; i++) {
      F[i] = clamp(f.fla[i] / P.flaFull);
      V[i] = (P.wMot * clamp(f.mot[i] / P.motFull) + P.wFla * F[i] + P.wBri * clamp(f.bri[i] / P.briFull) + P.wSat * clamp(f.sat[i] / P.satFull)) / vw;
      if (A) A[i] = (P.wRms * clamp((f.rms[i] - P.rmsFloor) / (P.rmsFull - P.rmsFloor)) + P.wBass * clamp((f.bass[i] - P.rmsFloor) / (P.rmsFull - P.rmsFloor)) + P.wFlux * clamp(f.flux[i] / P.fluxFull)) / aw;
      E[i] = A ? P.soundMix * A[i] + (1 - P.soundMix) * V[i] : V[i];
    }
    return { E, V, A, F };
  }

  function sectionize(Es, step, P) {
    const n = Es.length, minN = Math.max(1, Math.round(P.minSec / step));
    if (n < minN * 2) return [[0, n]];
    const w = Math.max(2, Math.round(P.winSec / step)), nov = new Array(n).fill(0);
    for (let i = w; i <= n - w; i++) nov[i] = Math.abs(mean(Es, i - w, i) - mean(Es, i, i + w));
    // pick the biggest changes first, keep them at least minSec apart
    const cand = []; for (let i = 1; i < n - 1; i++) if (nov[i] >= P.novMin && nov[i] >= nov[i - 1] && nov[i] >= nov[i + 1]) cand.push(i);
    cand.sort((a, b) => nov[b] - nov[a]);
    const cuts = []; for (const c of cand) { if (c < minN || n - c < minN) continue; if (cuts.every(x => Math.abs(x - c) >= minN)) cuts.push(c); }
    cuts.sort((a, b) => a - b);
    let segs = []; let s = 0; for (const c of cuts) { segs.push([s, c]); s = c; } segs.push([s, n]);
    // join neighbours that ended up with nearly the same energy
    let again = true;
    while (again && segs.length > 1) {
      again = false; let best = -1, bd = 1e9;
      for (let i = 0; i < segs.length - 1; i++) { const d = Math.abs(mean(Es, segs[i][0], segs[i][1]) - mean(Es, segs[i + 1][0], segs[i + 1][1])); if (d < bd) { bd = d; best = i; } }
      if (bd < P.mergeDiff) { segs.splice(best, 2, [segs[best][0], segs[best + 1][1]]); again = true; }
    }
    return segs;
  }

  function label(data, settings, edits) {
    const P = Object.assign({}, DEFAULTS, settings || {});
    const step = data.step || 0.5, n = data.f.bri.length;
    const { E, F } = energy(data, P);
    const Es = smooth(E, Math.max(1, Math.round(P.smoothSec / step)));
    const segs = sectionize(Es, step, P);
    let out = segs.map(([s, e]) => ({ s, e, m: mean(Es, s, e), fl: mean(F, s, e), rise: slope(Es, s, e) * (e - s), peak: Math.max(...Es.slice(s, e)) }));
    // first pass: by level
    out.forEach(x => { x.label = x.m >= P.dropMin ? 'drop' : x.m < P.chillMax ? 'chill' : 'groove'; });
    // build-ups: a climbing part that leads into something clearly higher
    out.forEach((x, i) => { const nx = out[i + 1]; if (x.label !== 'drop' && x.rise >= P.buildRise && nx && nx.m >= x.m + P.jumpMin * 0.5) x.label = 'build'; });
    // a build-up hiding at the end of the part before a DROP: split it off
    const tailN = Math.round(P.buildTail / step), minN = Math.round(P.minSec / step);
    for (let i = out.length - 1; i > 0; i--) {
      const x = out[i - 1], d = out[i];
      if (d.label !== 'drop' || x.label === 'build' || x.label === 'drop') continue;
      if (x.e - x.s < tailN + minN) continue;
      const ts = x.e - tailN, r = slope(Es, ts, x.e) * tailN;
      if (r >= P.buildRise * 0.6) { const b = { s: ts, e: x.e, m: mean(Es, ts, x.e), fl: mean(F, ts, x.e), rise: r, peak: Math.max(...Es.slice(ts, x.e)), label: 'build' }; x.e = ts; x.m = mean(Es, x.s, x.e); x.fl = mean(F, x.s, x.e); out.splice(i, 0, b); }
    }
    // a BUILD that starts flat: keep only the climbing part as BUILD, the flat start gets its own label by level
    for (let i = out.length - 1; i >= 0; i--) {
      const x = out[i]; if (x.label !== 'build' || x.e - x.s < minN * 2) continue;
      const lo = mean(Es, x.s, x.s + minN), hi = Es[x.e - 1]; if (hi - lo < P.buildRise) continue;
      let k = x.s; while (k < x.e && Es[k] < lo + 0.25 * (hi - lo)) k++;
      if (k - x.s >= minN && x.e - k >= Math.max(2, Math.round(minN / 2))) {
        const m0 = mean(Es, x.s, k), a = { s: x.s, e: k, m: m0, fl: mean(F, x.s, k), rise: 0, peak: Math.max(...Es.slice(x.s, k)), label: m0 >= P.dropMin ? 'drop' : m0 < P.chillMax ? 'chill' : 'groove' };
        x.s = k; x.m = mean(Es, k, x.e); x.fl = mean(F, k, x.e); out.splice(i, 0, a);
      }
    }
    // the part right after a BUILD that clearly jumps up is the DROP, even if it is a little under "DROP from"
    out.forEach((x, i) => { const pv = out[i - 1]; if (pv && pv.label === 'build' && x.label !== 'drop' && x.m >= pv.m + P.jumpMin && x.m >= (P.chillMax + P.dropMin) / 2) x.label = 'drop'; });
    // break: a sudden fall right after a DROP
    out.forEach((x, i) => { const pv = out[i - 1]; if (pv && pv.label === 'drop' && x.label !== 'drop' && x.label !== 'build' && pv.m - x.m >= P.jumpMin) x.label = 'brk'; });
    // strobe: heavy flashing that is not already a DROP / BUILD (a flashing drop stays DROP and gets the flash mark)
    out.forEach(x => { x.flash = x.fl >= P.strobeMin; if (x.flash && x.m >= P.chillMax && (x.label === 'groove' || x.label === 'brk')) x.label = 'strobe'; });
    // hand edits win (keyed by the section's start second)
    const ed = (edits && edits.labels) || {};
    const sections = out.map(x => {
      const s = x.s * step, e = Math.min(data.dur, x.e * step), k = String(Math.round(s));
      const lab = ed[k] && LABELS[ed[k]] ? ed[k] : x.label;
      return { s, e, label: lab, auto: x.label, edited: lab !== x.label, lvl: Math.round(clamp(x.m) * 100), flash: !!x.flash, peak: Math.round(clamp(x.peak) * 100) };
    });
    // join neighbours that ended with the same label
    const joined = [];
    for (const x of sections) { const p = joined[joined.length - 1]; if (p && p.label === x.label && !x.edited && !p.edited) { const dl = p.e - p.s, dx = x.e - x.s; p.lvl = Math.round((p.lvl * dl + x.lvl * dx) / (dl + dx)); p.peak = Math.max(p.peak, x.peak); p.flash = p.flash || x.flash; p.e = x.e; } else joined.push(Object.assign({}, x)); }
    const summary = {}; ORDER.forEach(k => summary[k] = 0); joined.forEach(x => summary[x.label] += x.e - x.s);
    const total = data.dur || 1, share = {}; ORDER.forEach(k => share[k] = Math.round(summary[k] / total * 100));
    const main = ORDER.slice().sort((a, b) => summary[b] - summary[a])[0];
    return { sections: joined, energy: Es.map(v => Math.round(v * 100)), step, dur: data.dur, summary, share, main, overall: Math.round(mean(Es, 0, n) * 100) };
  }

  /* section at a time, and the next one after it */
  function at(res, t) { const S = res.sections; for (let i = 0; i < S.length; i++) if (t < S[i].e || i === S.length - 1) return { i, cur: S[i], next: S[i + 1] || null, nextDrop: S.slice(i + 1).find(x => x.label === 'drop') || null }; return null; }

  const api = { LABELS, ORDER, DEFAULTS, label, energy, at };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VJVizLabel = api;
})(typeof window !== 'undefined' ? window : this);
