// FAN EGGS: two silent toys on the FANS tab's fan-curve graph (#fan-graph, drawn by afterburner.js, which this file never touches).
//   Konami code (Up Up Down Down Left Right Left Right B A) while FANS is showing: the curve's dots spin like turbines for 3 s.
//   type "jet" on the FANS tab (eggs.js typed-word engine calls hsFanEggs.jet()): a little jet flies along the curve.
// Both draw on their own canvas laid over the graph (pointer-events none, removed when done). Esc stops them at once.
// FX OFF / reduced motion: one still frame for a moment instead of motion. FX LOW / lite: ~30 fps.
// The point -> pixel mapping copies afterburner.js geom(): padding l40 r16 t14 b26 (CSS px), x = 30..100 °C, y = 0..100 %.
// API: window.hsFanEggs = { turbines(), jet() (both async, resolve true when shown), onFans(), stop() }.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  'use strict';
  if (window.hsFanEggs || (window.hs && hs.remote)) return;
  const fxLvl = () => (document.body && document.body.dataset.fx) || 'high';
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
  const lite = () => !!(document.body && document.body.classList.contains('lite')) || !!(window.hs && hs.lite && hs.lite.on);
  const still = () => fxLvl() === 'off' || reduced();
  const slow = () => lite() || fxLvl() === 'low';
  const eggsOn = () => { try { return !window.hsEggs || hsEggs.isOn(); } catch { return true; } };
  const found = (id) => { try { window.hsEggs && hsEggs.markFound(id); } catch {} };
  const onFans = () => { try { return !!(window.HS && HS.view === 'nexus'); } catch { return false; } };
  const T_MIN = 30, T_MAX = 100, PAD = { l: 40, r: 16, t: 14, b: 26 };
  const DEF = { cpu: [[40, 20], [55, 30], [65, 45], [75, 65], [85, 90], [92, 100]], gpu: [[40, 20], [55, 30], [65, 50], [72, 70], [80, 90], [86, 100]] };

  // the curve on screen: the tab button that is lit, then the saved curve (afterburner.js saves every edit to HS.config.fans);
  // before anything is saved the graph shows HyperCore's curve, so ask the core for its status (read-only, cached 15 s)
  let coreCurves = null, coreAt = 0;
  async function curve() {
    const b = document.querySelector('#fan-tab button.on'), tab = b && b.dataset.v === 'gpu' ? 'gpu' : 'cpu';
    const f = window.HS && HS.config && HS.config.fans;
    let c = f && Array.isArray(f[tab]) && f[tab].length ? f[tab] : null;
    if (!c) {
      if (!coreCurves || Date.now() - coreAt > 15000) {
        try { const st = await Promise.race([hs.call('core', 'status'), new Promise((r) => setTimeout(r, 800))]); const fs = st && st.fans; if (fs && fs.cpuCurve) { coreCurves = { cpu: fs.cpuCurve, gpu: fs.gpuCurve || fs.cpuCurve }; coreAt = Date.now(); } } catch {}
      }
      c = (coreCurves && coreCurves[tab]) || DEF[tab];
    }
    return c.map((p) => [+p[0], +p[1]]).filter((p) => isFinite(p[0]) && isFinite(p[1]));
  }
  // an overlay canvas exactly over the graph; null when the graph is not visible
  let cur = null;
  function overlay() {
    const fc = document.getElementById('fan-graph'); if (!fc || !fc.parentElement) return null;
    const r = fc.getBoundingClientRect(); if (r.width < 60 || r.height < 40) return null;
    // scrolled out of sight (it sits below the COOLING card): bring it into view so the egg is seen
    if (r.top < 0 || r.bottom > innerHeight) { try { fc.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }); } catch {} }
    const dpr = Math.min(window.devicePixelRatio || 1, 2), cv = document.createElement('canvas');
    cv.className = 'fan-egg-cv';
    cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;display:block';
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    fc.parentElement.appendChild(cv);
    const ctx = cv.getContext('2d'); if (!ctx) { cv.remove(); return null; }
    ctx.scale(dpr, dpr);
    const w = r.width, h = r.height;
    const X = (t) => PAD.l + ((t - T_MIN) / (T_MAX - T_MIN)) * (w - PAD.l - PAD.r);
    const Y = (p) => h - PAD.b - (p / 100) * (h - PAD.t - PAD.b);
    return { cv, ctx, w, h, X, Y };
  }
  // one runner at a time; Esc, leaving the tab or the time running out ends it
  function run(ms, paint) {
    stop();
    const o = overlay(); if (!o) return false;
    const me = { o, raf: 0, done: false };
    cur = me;
    const key = (e) => { if (e.key === 'Escape') stop(); };
    window.addEventListener('keydown', key, true);
    me.end = () => { window.removeEventListener('keydown', key, true); cancelAnimationFrame(me.raf); clearTimeout(me.tm); o.cv.remove(); };
    if (still()) { try { paint(o, 0.5, true); } catch {} me.tm = setTimeout(stop, 1400); return true; }
    const t0 = performance.now(); let last = 0; const gap = slow() ? 33 : 0;
    const frame = (t) => {
      if (me.done) return;
      const age = t - t0;
      if (age >= ms || !onFans() || !o.cv.isConnected) return stop();
      if (t - last >= gap) { last = t; o.ctx.clearRect(0, 0, o.w, o.h); try { paint(o, age / ms, false); } catch (err) { console.warn('fan egg', err); return stop(); } }
      me.raf = requestAnimationFrame(frame);
    };
    me.raf = requestAnimationFrame(frame);
    return true;
  }
  function stop() { const m = cur; cur = null; if (m && !m.done) { m.done = true; m.end(); } }

  // ---------- 1. turbines: every node spins up, roars (silently), spins down ----------
  async function turbines() {
    if (!onFans()) return false;
    const pts = await curve(); let ang = 0, lastP = 0;
    return run(3000, ({ ctx, X, Y }, p, isStill) => {
      // speed: ramp up over the first 30 %, hold, wind down over the last 30 %
      const sp = isStill ? 0 : p < 0.3 ? p / 0.3 : p > 0.7 ? (1 - p) / 0.3 : 1;
      ang += sp * (p - lastP) * 3000 * 0.03; lastP = p;
      pts.forEach(([t, pc], i) => {
        const x = X(Math.max(T_MIN, Math.min(T_MAX, t))), y = Y(pc), R = 11, a = ang * (i % 2 ? -1 : 1) + i;
        // housing
        ctx.fillStyle = 'rgba(2,14,8,.92)'; ctx.beginPath(); ctx.arc(x, y, R + 2, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(157,255,184,.85)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, R + 2, 0, Math.PI * 2); ctx.stroke();
        // motion blur ring when fast
        if (sp > 0.5) { ctx.strokeStyle = `rgba(0,255,110,${(0.35 * sp).toFixed(3)})`; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x, y, R - 4, 0, Math.PI * 2); ctx.stroke(); }
        // five curved blades
        ctx.fillStyle = '#9dffb8';
        for (let b = 0; b < 5; b++) {
          const ba = a + (b * Math.PI * 2) / 5;
          ctx.beginPath(); ctx.moveTo(x, y);
          ctx.quadraticCurveTo(x + Math.cos(ba + 0.5) * R * 0.9, y + Math.sin(ba + 0.5) * R * 0.9, x + Math.cos(ba + 0.25) * R, y + Math.sin(ba + 0.25) * R);
          ctx.lineTo(x + Math.cos(ba - 0.15) * R * 0.95, y + Math.sin(ba - 0.15) * R * 0.95); ctx.closePath(); ctx.fill();
        }
        ctx.fillStyle = '#eafff0'; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill();
        // little air streaks blowing up-left while at full speed
        if (sp > 0.8 && !isStill) {
          ctx.strokeStyle = 'rgba(157,255,184,.45)'; ctx.lineWidth = 1;
          for (let s = 0; s < 3; s++) { const o = ((p * 900 + s * 7 + i * 5) % 14); ctx.beginPath(); ctx.moveTo(x - R - 4 - o, y - 4 + s * 4); ctx.lineTo(x - R - 10 - o, y - 4 + s * 4); ctx.stroke(); }
        }
      });
      if (p < 0.85) { ctx.fillStyle = 'rgba(234,255,240,.85)'; ctx.font = '11px "Share Tech Mono", monospace'; ctx.textAlign = 'center'; ctx.fillText('TURBO MODE ENGAGED', X(62), PAD.t + 14); }
    });
  }

  // ---------- 2. jet: a tiny fighter flies along the curve, left to right, with a contrail ----------
  async function jet() {
    if (!onFans()) return false;
    const pts = await curve(); if (pts.length < 2) return false;
    const trail = [];
    return run(2600, ({ ctx, w, X, Y }, p, isStill) => {
      // path: in from off the left edge, along the curve (raised a little above it), out past the right edge
      const path = [[-30, Y(pts[0][1]) - 14]].concat(pts.map(([t, pc]) => [X(t), Y(pc) - 14]), [[w + 40, Y(pts[pts.length - 1][1]) - 40]]);
      const seg = []; let L = 0;
      for (let i = 1; i < path.length; i++) { const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); seg.push(d); L += d; }
      const at = (q) => { let s = Math.max(0, Math.min(1, q)) * L; for (let i = 0; i < seg.length; i++) { if (s <= seg[i] || i === seg.length - 1) { const k = seg[i] ? s / seg[i] : 0, a = path[i], b = path[i + 1]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, Math.atan2(b[1] - a[1], b[0] - a[0])]; } s -= seg[i]; } return path[path.length - 1].concat(0); };
      const q = isStill ? 0.5 : p * p * (3 - 2 * p) * 0.15 + p * 0.85; // a touch of ease
      const [x, y, rot] = at(q);
      if (!isStill) { trail.push([x, y]); if (trail.length > 40) trail.shift(); }
      // contrail
      for (let i = 0; i < trail.length; i++) { const f = i / trail.length; ctx.fillStyle = `rgba(234,255,240,${(0.35 * f).toFixed(3)})`; ctx.beginPath(); ctx.arc(trail[i][0] - Math.cos(rot) * 14, trail[i][1] - Math.sin(rot) * 14, 1 + f * 2.2, 0, Math.PI * 2); ctx.fill(); }
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(1.4, 1.4);
      // afterburner flame (flickers)
      const fl = 6 + Math.random() * 6;
      ctx.fillStyle = 'rgba(255,196,0,.85)'; ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(-12 - fl, 0); ctx.lineTo(-12, 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,90,122,.9)'; ctx.beginPath(); ctx.moveTo(-12, -1); ctx.lineTo(-12 - fl * 0.5, 0); ctx.lineTo(-12, 1); ctx.closePath(); ctx.fill();
      // body, wings, tail, canopy
      ctx.fillStyle = '#d9fbe8'; ctx.strokeStyle = '#06150d'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(6, -2.5); ctx.lineTo(-12, -2.5); ctx.lineTo(-12, 2.5); ctx.lineTo(6, 2.5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(3, -2); ctx.lineTo(-5, -11); ctx.lineTo(-8, -11); ctx.lineTo(-5, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(3, 2); ctx.lineTo(-5, 11); ctx.lineTo(-8, 11); ctx.lineTo(-5, 2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-9, -2); ctx.lineTo(-13, -6); ctx.lineTo(-14, -6); ctx.lineTo(-12, -2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-9, 2); ctx.lineTo(-13, 6); ctx.lineTo(-14, 6); ctx.lineTo(-12, 2); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#46f0ff'; ctx.beginPath(); ctx.ellipse(6, 0, 3, 1.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
  }

  // ---------- Konami while FANS is showing ----------
  const KON = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  let kon = 0;
  document.addEventListener('keydown', (e) => {
    try {
      const t = e.target, tag = t && t.tagName;
      if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(tag || '') || (t && t.isContentEditable)) { kon = 0; return; }
      const k = e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
      kon = k === KON[kon] ? kon + 1 : (k === KON[0] ? 1 : 0);
      if (kon === KON.length) { kon = 0; if (onFans() && eggsOn()) turbines().then((ok) => { if (ok) found('turbines'); }).catch(() => {}); }
    } catch {}
  }, true);
  // leaving the FANS tab ends whatever is flying
  setInterval(() => { if (cur && !onFans()) stop(); }, 500);

  window.hsFanEggs = { turbines, jet, onFans, stop };
})();
