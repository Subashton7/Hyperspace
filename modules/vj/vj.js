// VJ: audio-reactive sacred geometry. 2D canvas draws the geometry, WebGL adds feedback trails,
// kaleidoscope, chromatic aberration, glow and glitch. Audio bands come from HyperCore's WASAPI FFT.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  const OUT = document.body.classList.contains('vj-out'); // fullscreen output window: no controls
  // hidden Spout renderer: fixed resolution, timer-driven (hidden windows get no rAF), frames streamed to the sender
  const QS = new URLSearchParams(location.search);
  const SPOUT = OUT && QS.get('mode') === 'spout';
  const SPOUT_W = +QS.get('w') || 1920, SPOUT_H = +QS.get('h') || 1080, SPOUT_FPS = +QS.get('fps') || 60;
  // live wallpaper: a desktop-sized output window parked under the desktop icons, paused when covered
  const WALL = OUT && QS.get('mode') === 'wallpaper';
  let WALL_FPS = +QS.get('fps') || 30, WALL_Q = QS.get('q');
  const WID = QS.get('d') || '0';
  let wallOver = {}, wallMul = 1, wallBaseSpeed = 1, wallReact = 'music';
  let wallPaused = false;
  const TAU = Math.PI * 2;
  const DEFAULTS = {
    theme: 'flower', auto: false, autoBeats: 32, autoMode: 'seq',
    source: 'default', sensitivity: 1, bass: 1, mid: 1, treble: 1,
    speed: 1, complexity: 3, zoom: 0.3, trails: 0.7, dir: 'cw', punch: 0,
    glow: 0.45, chroma: 0.05, kaleido: 0, mirror: 0, hue: 0, flash: false, strobe: false,
    // FOLLOW THE BEAT (2026-11-11): off = no beat motion at all, the picture only drifts slowly with how loud the
    // music is. On = it moves with the beats found in the music that is really playing (HyperCore's audio analysis).
    // There is no built-in BPM clock any more, except inside RECORD LOOP while it records.
    beatFx: false,
    listen: true, // listen to the music at all (off = the VJ ignores audio and just drifts)
    calm: 1, // settings migration stamp: saved configs older than this get the calm look once
    palette: 'matrix', fold: 8, tilt: 0.3, lineW: 1, scale: 1,
    layer2: 'none', layer2Mix: 0.5, layer2Scale: 0.6, backdrop: 'none',
    hyper: 'none', hyperMix: 0.9, // 3D SHADER WORLD: a raymarched scene drawn on the graphics chip under the geometry
    stack: [], stackMix: 0.8, // shift-clicked themes drawn in the centre with the main one

    img: '@logo', imgMode: 'center', imgSize: 0.6, imgMix: 0.85, imgPulse: 1, imgSpin: 0, imgTint: false,
    cpuSpin: true, cpuSpinAmt: 0.6, cpuComplex: false, gpuGlow: true, gpuGlitch: false, gpuAmt: 0.6,
    reactUi: false,
    off: [], // layers switched off (click an active layer again): main stack layer2 backdrop picture kaleido mirror glow chroma bloom datamosh shake zoomPunch trails flash strobe, plus 'blackout'
    // loop production: structure (build/drop), camera + glitch + bloom punch, loop clock for recording
    structure: 'audio', clockBpm: 128, loopBars: 8, shake: 0, zoomPunch: 0, datamosh: 0, bloom: 0.2, kaleidoFx: false,
    quality: 'balanced', fps: 60,
    // LOOP LOOKS: which looks are in the rotation (null = all), how strong / fast they are, a colour shift,
    // and how often they change by themselves (seconds, 0 = never)
    lookOn: null, lookAmt: 0.5, lookSpeed: 0.6, lookHue: 0, lookEvery: 0, lookCur: '',
    breathe: false, breatheSec: 8, breatheAmt: 0.6, // BREATHE: a slow colour + brightness drift on a clock, never on the music (2026-11-11)
    sensFix: 1, // settings stamp: saved configs older than this get a sensitivity stuck at the slider's bottom (0.2) put back to 1 once (2026-12-07)
    logoDef: 1, // settings stamp: saved configs older than this get the SUBASHTON logo once (2026-11-11)
  };
  // Render resolution vs the screen. Bloom, trails and feedback blur hide the upscale, and the
  // integrated GPU pays per pixel: BALANCED costs ~40% of ULTRA.
  const QUALITY = { eco: 0.45, balanced: 0.65, ultra: 1 };
  const CATS = { LOOP: 'LOOP PRODUCTION', SIGNATURE: 'SIGNATURE', SACRED: 'SACRED GEOMETRY', YANTRA: 'YANTRAS', HYPER: 'HYPERDIMENSIONAL', COSMIC: 'COSMIC', AUDIO: 'AUDIO-REACTIVE' };
  // colour worlds: base hue + drift, or a full cycle; sat 0 = white light
  const PALETTES = {
    matrix: { label: 'MATRIX', base: 140, spread: 14 }, acid: { label: 'ACID', base: 82, spread: 22 },
    aqua: { label: 'AQUA', base: 172, spread: 18 }, ultraviolet: { label: 'ULTRAVIOLET', base: 278, spread: 22 },
    inferno: { label: 'INFERNO', base: 14, spread: 20 }, gold: { label: 'GOLD', base: 44, spread: 9 },
    neon: { label: 'CYAN · PINK · PURPLE', tri: [186, 322, 272] }, duo: { label: 'GREEN × MAGENTA', duo: [140, 305] }, subashton: { label: 'SUBASHTON', duo: [180, 325] },
    spectrum: { label: 'DMT SPECTRUM', cycle: true },
    mono: { label: 'WHITE LIGHT', base: 140, spread: 0, sat: 0 },
  };
  let S = { ...DEFAULTS };
  let onSetS = null; // RECENT LOOKS listens to every settings change (set up with the control panel)

  const stage = OUT ? document.body : document.getElementById('vj-stage');
  const glCanvas = document.getElementById('vj-canvas');
  const geo = document.createElement('canvas');
  const g2 = geo.getContext('2d');

  // ---------------- audio + hardware inputs ----------------
  const A = { bass: 0, mid: 0, treble: 0, level: 0, beat: 0, spec: new Array(48).fill(0), beats: 0, last: 0, silent: true };
  let rec = null; // loop recording in progress (the only time the built-in drum clock runs)
  hs.on('audio', (d) => {
    if (rec || S.structure === 'idle' || S.listen === false) return; // the loop recorder / calm breathing play their own; LISTEN off ignores the music
    const k = S.sensitivity, now = performance.now(), dtA = A.last ? Math.min(0.25, Math.max(0.001, (now - A.last) / 1000)) : 0.016;
    // FOLLOW THE BEAT off: every band glides over about 2 seconds, so the picture follows how loud the music is but
    // never thumps on the kick. On: the bands are used as they come, so the motion lands on the real beats.
    const ease = S.beatFx ? 1 : 1 - Math.exp(-dtA / 2), fin = (x) => (Number.isFinite(x) ? x : 0), to = (cur, v) => fin(fin(cur) + (Math.min(1.5, fin(v)) - fin(cur)) * ease);
    A.bass = to(A.bass, d.b[0] * k * S.bass);
    A.mid = to(A.mid, d.b[1] * k * S.mid);
    A.treble = to(A.treble, d.b[2] * k * S.treble);
    A.level = S.beatFx ? fin(d.b[3] * k) : to(A.level, d.b[3] * k);
    if (S.beatFx || !Array.isArray(d.s)) A.spec = d.s || A.spec;
    else { if (!Array.isArray(A.spec) || A.spec.length !== d.s.length) A.spec = Array.from(d.s, () => 0); for (let i = 0; i < d.s.length; i++) A.spec[i] = fin(A.spec[i] + (fin(d.s[i]) - A.spec[i]) * ease); }
    A.silent = d.silent;
    A.last = now;
    if (d.beat && S.beatFx) {
      A.beat = 1; A.beats++;
      // only the main window advances themes; outputs and popped-out windows follow its config
      if (S.auto && !OUT && !(window.HS && HS.solo) && A.beats % Math.max(4, S.autoBeats) === 0) nextTheme();
      const dot = document.getElementById('vj-beat');
      if (dot) { dot.classList.add('on'); setTimeout(() => dot.classList.remove('on'), 90); }
    }
    if (window.FX?.setAudio) window.FX.setAudio(S.reactUi ? A.bass : 0);
  });
  const HW = { cpu: 0, heat: 0 };
  hs.on('telemetry', (t) => {
    if (t.cpu?.util != null) HW.cpu = t.cpu.util / 100;
    if (t.gpuTemp != null) HW.heat = Math.max(0, Math.min(1, (t.gpuTemp - 45) / 45));
  });

  // ---------------- geometry themes ----------------
  const H = (t, off = 0) => {
    const p = PALETTES[S.palette] || PALETTES.matrix;
    if (p.cycle) return (t * 24 + off * 47 + S.hue + 3600) % 360;
    if (p.tri) return p.tri[Math.abs(Math.round(off)) % 3] + S.hue + Math.sin(t * 0.3 + off) * 6;
    if (p.duo) return p.duo[Math.abs(Math.round(off)) % 2] + S.hue + Math.sin(t * 0.2 + off) * 8;
    return p.base + S.hue + Math.sin(t * 0.2 + off) * p.spread;
  };
  const sat = () => (PALETTES[S.palette]?.sat ?? 100);
  const stroke = (ctx, hue, light, alpha, width) => { ctx.strokeStyle = `hsla(${hue},${sat()}%,${light}%,${alpha})`; ctx.lineWidth = width * S.lineW; };
  function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.5, r), 0, TAU); ctx.stroke(); }
  function poly(ctx, n, r, rot, cx = 0, cy = 0) {
    ctx.beginPath();
    for (let i = 0; i <= n; i++) { const a = rot + (i / n) * TAU; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
  }

  const themes = {
    flower(ctx, R, f) {
      const rings = Math.max(1, Math.min(5, Math.round(f.complexity)));
      const r = (R / (rings + 1)) * (1 + f.bass * 0.18);
      ctx.rotate(f.rot);
      const pts = [[0, 0, 0]];
      for (let ring = 1; ring <= rings; ring++)
        for (let s = 0; s < 6; s++)
          for (let k = 0; k < ring; k++) {
            const a0 = (s * TAU) / 6, a1 = ((s + 1) * TAU) / 6, q = k / ring;
            pts.push([(Math.cos(a0) * (1 - q) + Math.cos(a1) * q) * ring * r, (Math.sin(a0) * (1 - q) + Math.sin(a1) * q) * ring * r, ring]);
          }
      for (const [x, y, ring] of pts) {
        const wob = 1 + Math.sin(f.t * 2 + ring * 1.3) * f.mid * 0.08;
        stroke(ctx, H(f.t, ring), 55 + f.treble * 20, 0.55 - ring * 0.05 + f.beat * 0.3, 1.4 + f.bass * 2);
        circle(ctx, x, y, r * wob);
      }
      stroke(ctx, H(f.t), 70, 0.8, 2 + f.bass * 3);
      circle(ctx, 0, 0, r * (rings + 1) * (1 + f.beat * 0.04));
      circle(ctx, 0, 0, r * (rings + 1.15));
      // sparkle on intersections with treble
      ctx.fillStyle = `hsla(${H(f.t, 2)},100%,85%,${Math.min(1, f.treble)})`;
      for (const [x, y] of pts) if (Math.random() < f.treble * 0.5) { ctx.beginPath(); ctx.arc(x + r, y, 2.2, 0, TAU); ctx.fill(); }
    },

    sriyantra(ctx, R, f) {
      const s = R * 0.92;
      ctx.rotate(f.rot * 0.25);
      // bhupura: square with gates
      stroke(ctx, H(f.t, 1), 55, 0.5, 2);
      const b = s * 1.05, gw = s * 0.18;
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const px = -dy, py = dx; // perpendicular
        ctx.moveTo(b * dx + b * px, b * dy + b * py);
        ctx.lineTo(b * dx + gw * px, b * dy + gw * py);
        ctx.lineTo((b + gw * 0.6) * dx + gw * px, (b + gw * 0.6) * dy + gw * py);
        ctx.moveTo(b * dx - b * px, b * dy - b * py);
        ctx.lineTo(b * dx - gw * px, b * dy - gw * py);
        ctx.lineTo((b + gw * 0.6) * dx - gw * px, (b + gw * 0.6) * dy - gw * py);
      }
      ctx.stroke();
      // lotus rings
      for (const [n, rr, dir] of [[16, s * 0.86, 1], [8, s * 0.7, -1]]) {
        stroke(ctx, H(f.t, n), 60, 0.55 + f.mid * 0.3, 1.5);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + f.rot * dir * 0.6;
          ctx.save(); ctx.rotate(a);
          ctx.beginPath();
          ctx.moveTo(rr * 0.8, 0);
          ctx.quadraticCurveTo(rr * 0.95, rr * 0.16 * (1 + f.mid * 0.3), rr * 1.08, 0);
          ctx.quadraticCurveTo(rr * 0.95, -rr * 0.16 * (1 + f.mid * 0.3), rr * 0.8, 0);
          ctx.stroke(); ctx.restore();
        }
        circle(ctx, 0, 0, rr * 0.8);
      }
      // nine interlocking triangles (4 up = Shiva, 5 down = Shakti)
      const tri = (scale, yOff, up, i) => {
        const r = s * 0.62 * scale * (1 + Math.sin(f.t * 1.5 + i) * f.bass * 0.06);
        const rot = up ? -Math.PI / 2 : Math.PI / 2;
        stroke(ctx, H(f.t, i * 0.7), 60 + f.treble * 25, 0.75, 1.6 + f.bass * 2);
        poly(ctx, 3, r, rot, 0, yOff * s * 0.62);
      };
      [[1, 0.1], [0.78, 0.05], [0.56, -0.02], [0.36, -0.08]].forEach(([sc, y], i) => tri(sc, y, true, i));
      [[0.95, -0.12], [0.74, -0.06], [0.54, 0.02], [0.36, 0.08], [0.2, 0.06]].forEach(([sc, y], i) => tri(sc, y, false, i + 4));
      // bindu
      ctx.fillStyle = `hsla(${H(f.t)},100%,${70 + f.beat * 30}%,1)`;
      ctx.beginPath(); ctx.arc(0, 0, 3 + f.beat * 10 + f.bass * 4, 0, TAU); ctx.fill();
    },

    tesseract(ctx, R, f) {
      const verts = [];
      for (let i = 0; i < 16; i++) verts.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1]);
      const edges = [];
      for (let i = 0; i < 16; i++) for (let b = 0; b < 4; b++) { const j = i ^ (1 << b); if (j > i) edges.push([i, j]); }
      const a1 = f.rot * 1.0, a2 = f.rot * 0.7, a3 = f.rot * 0.45, a4 = f.t * 0.15;
      const rot = (p, i, j, a) => { const c = Math.cos(a), s = Math.sin(a), x = p[i], y = p[j]; p[i] = x * c - y * s; p[j] = x * s + y * c; };
      const copies = Math.max(1, Math.min(3, Math.round(f.complexity / 2)));
      for (let k = 0; k < copies; k++) {
        const scale = R * 0.42 * (1 + f.bass * 0.25) * (1 - k * 0.28);
        const proj = verts.map((v) => {
          const p = [...v];
          rot(p, 0, 3, a1 + k * 0.4); rot(p, 1, 3, a2); rot(p, 2, 3, a3); rot(p, 0, 1, a4);
          const w = 1 / (2.6 - p[3]); // 4D -> 3D
          const x = p[0] * w, y = p[1] * w, z = p[2] * w;
          const q = 1 / (2.2 - z); // 3D -> 2D
          return [x * q * scale * 2.2, y * q * scale * 2.2, p[3]];
        });
        for (const [i, j] of edges) {
          const inner = proj[i][2] > 0 && proj[j][2] > 0;
          stroke(ctx, H(f.t, k + (inner ? 1 : 0)), inner ? 72 : 55, inner ? 0.9 : 0.6, (inner ? 2 : 1.3) + f.bass * 2);
          ctx.beginPath(); ctx.moveTo(proj[i][0], proj[i][1]); ctx.lineTo(proj[j][0], proj[j][1]); ctx.stroke();
        }
        ctx.fillStyle = `hsla(${H(f.t, 3)},100%,85%,${0.5 + f.treble * 0.5})`;
        for (const p of proj) { ctx.beginPath(); ctx.arc(p[0], p[1], 2 + f.treble * 4, 0, TAU); ctx.fill(); }
      }
    },

    metatron(ctx, R, f) {
      const layers = Math.max(1, Math.min(3, Math.round(f.complexity / 2)));
      for (let L = 0; L < layers; L++) {
        ctx.save();
        ctx.rotate(f.rot * (L % 2 ? -1 : 1) * (1 + L * 0.3));
        const d = R * 0.3 * (1 - L * 0.3) * (1 + f.bass * 0.15);
        const pts = [[0, 0]];
        for (let i = 0; i < 6; i++) { const a = (i * TAU) / 6 - Math.PI / 2; pts.push([Math.cos(a) * d, Math.sin(a) * d]); }
        for (let i = 0; i < 6; i++) { const a = (i * TAU) / 6 - Math.PI / 2; pts.push([Math.cos(a) * d * 2, Math.sin(a) * d * 2]); }
        stroke(ctx, H(f.t, L), 60, 0.25 + f.treble * 0.5, 1 + f.treble);
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { ctx.moveTo(...pts[i]); ctx.lineTo(...pts[j]); }
        ctx.stroke();
        stroke(ctx, H(f.t, L + 2), 65, 0.7 + f.beat * 0.3, 1.6 + f.bass * 2);
        for (const [x, y] of pts) circle(ctx, x, y, (d / 2) * (1 + f.mid * 0.1));
        ctx.restore();
      }
    },

    merkaba(ctx, R, f) {
      const s = R * 0.5 * (1 + f.bass * 0.3);
      const cube = [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1], [-1, -1, -1], [1, 1, -1], [1, -1, 1], [-1, 1, 1]];
      const project = (p, spin) => {
        let [x, y, z] = p;
        const cy = Math.cos(spin), sy = Math.sin(spin);
        [x, z] = [x * cy - z * sy, x * sy + z * cy];
        const tilt = 0.5 + Math.sin(f.t * 0.3) * 0.2, cx = Math.cos(tilt), sx = Math.sin(tilt);
        [y, z] = [y * cx - z * sx, y * sx + z * cx];
        const q = 3 / (4 - z);
        return [x * q * s, y * q * s];
      };
      const tet = (idx, spin, off) => {
        const P = idx.map((i) => project(cube[i], spin));
        stroke(ctx, H(f.t, off), 65 + f.treble * 20, 0.85, 1.8 + f.bass * 2.5);
        ctx.beginPath();
        for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) { ctx.moveTo(...P[i]); ctx.lineTo(...P[j]); }
        ctx.stroke();
      };
      tet([0, 1, 2, 3], f.rot, 0);
      tet([4, 5, 6, 7], -f.rot, 2);
      // energy field
      stroke(ctx, H(f.t, 4), 55, 0.35 + f.mid * 0.3, 1.2);
      for (let i = 1; i <= Math.round(f.complexity); i++) {
        ctx.beginPath(); ctx.ellipse(0, 0, s * 2 * (1 + f.beat * 0.05), s * 2 * Math.abs(Math.cos(f.t * 0.4 + i)) + 2, (i * Math.PI) / f.complexity, 0, TAU); ctx.stroke();
      }
      circle(ctx, 0, 0, s * 2.05);
    },

    mandala(ctx, R, f) {
      const n = 4 + Math.round(f.complexity) * 2;
      const spec = f.spec;
      ctx.rotate(f.rot * 0.5);
      for (let k = 0; k < n; k++) {
        ctx.save();
        ctx.rotate((k / n) * TAU);
        if (k % 2) ctx.scale(1, -1);
        ctx.beginPath();
        for (let i = 0; i < spec.length; i++) {
          const a = (i / spec.length) * (TAU / n) * 0.5;
          const r = R * 0.18 + (spec[i] / 255) * R * 0.75;
          const x = Math.cos(a) * r, y = Math.sin(a) * r;
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        stroke(ctx, H(f.t, k * 0.2), 60 + f.treble * 25, 0.8, 1.6 + f.bass * 2);
        ctx.stroke();
        ctx.restore();
      }
      stroke(ctx, H(f.t), 70, 0.8, 2);
      circle(ctx, 0, 0, R * 0.16 * (1 + f.bass * 0.6));
      poly(ctx, 6, R * 0.1 * (1 + f.beat * 0.5), f.rot * 2);
    },
  };
  // every theme: name, category, draw (the pack in vj-themes.js adds the rest)
  const THEMES = {
    flower: { name: 'FLOWER OF LIFE', cat: 'SACRED', draw: themes.flower },
    metatron: { name: "METATRON'S CUBE", cat: 'SACRED', draw: themes.metatron },
    sriyantra: { name: 'SRI YANTRA', cat: 'YANTRA', draw: themes.sriyantra },
    tesseract: { name: 'TESSERACT', cat: 'HYPER', draw: themes.tesseract },
    merkaba: { name: 'MERKABA', cat: 'HYPER', draw: themes.merkaba },
    mandala: { name: 'SPECTRUM MANDALA', cat: 'AUDIO', draw: themes.mandala },
    ...(window.VJ_EXTRA ? window.VJ_EXTRA({ TAU, H, stroke, circle, poly }) : {}),
  };
  const themeName = (k) => THEMES[k]?.name || String(k).toUpperCase();

  // ---------------- pictures: your own images mixed into the visuals ----------------
  // '@logo' is the SUBASHTON artwork shipped with the app; everything else lives in the vj-images folder
  const IMGS = new Map();
  let imgList = [], imgRot = 0, imgBeat = 0, imgTintCanvas = null;
  const imgUrl = (n) => (n === '@photo' ? (window.HS_PHOTOFX_THUMB || '') : n === '@logo' ? 'hsmedia://asset/subashton-logo.jpg' : n === '@text' ? 'hsmedia://asset/subashton-text.png' : `hsmedia://vjimg/${encodeURIComponent(n)}`);
  function imgGet(name) {
    if (name === '@photo') return window.HS_PHOTOFX_OUT && window.HS_PHOTOFX_OUT.width ? window.HS_PHOTOFX_OUT : null; // PHOTO FX > SEND TO VJ (vj-photo.js)
    let im = IMGS.get(name);
    if (!im) { // CORS-clean for WebGL; every failure is reported, never swallowed
      im = new Image(); im.crossOrigin = 'anonymous';
      im.onerror = () => imgFail(name, 'the picture could not be loaded or decoded (damaged, or a format the app cannot show)');
      im.onload = () => {
        try { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 1, 1); x.getImageData(0, 0, 1, 1); } // would the graphics engine be allowed to use it?
        catch (e) { imgFail(name, `the graphics engine blocked it (${e.name})`); }
      };
      im.src = imgUrl(name); IMGS.set(name, im);
    }
    if (imgErr.has(name)) return null;
    return im.complete && im.naturalWidth ? im : null;
  }
  const imgErr = new Map(); // picture name -> why it could not be read
  const say = (m, bad) => { if (typeof toast === 'function') toast(m, bad); };
  const imgMsg = (m) => { const el = document.getElementById('vj-imgmsg'); if (el) el.textContent = m || ''; };
  function imgFail(name, why) {
    if (imgErr.has(name)) return;
    imgErr.set(name, why); console.warn('VJ picture', name, why);
    if (!OUT) { say(`COULD NOT READ ${name}: ${why}`.slice(0, 160), true); imgMsg(`could not read ${name}: ${why}`); renderImgs(); }
  }
  // PHOTO FX > SEND TO VJ: vj-photo.js sets window.HS_PHOTOFX_OUT (a canvas) + HS_PHOTOFX_THUMB, then calls this
  window.HS_VJ_USE_PHOTO = () => { if (!imgList.includes('@photo')) imgList.splice(1, 0, '@photo'); setS({ img: '@photo' }); if (!OUT) renderImgs(); };
  function loadImgList() { hs.call('vjImages').then((l) => { for (const n of [...IMGS.keys()]) if (n[0] !== '@' && !l.some((x) => x.name === n)) { IMGS.delete(n); imgErr.delete(n); } imgList = ['@logo', '@text', ...(window.HS_PHOTOFX_OUT ? ['@photo'] : []), ...l.map((x) => x.name)]; if (!OUT) renderImgs(); }).catch(() => {}); }
  hs.on('vjimages', loadImgList);
  loadImgList();
  function drawPicture(ctx, w, h, R, dt) {
    let name = S.img;
    if (name === 'none') return;
    if (S.imgMode === 'beat') { // slideshow: a new picture every 8 beats
      const pool = imgList.length ? imgList : ['@logo'];
      name = pool[Math.floor(A.beats / 8) % pool.length];
    }
    let im = imgGet(name);
    if (!im) return;
    imgRot += S.imgSpin * dt;
    const pulse = 1 + (A.bass * 0.12 + A.beat * 0.06) * S.imgPulse;
    if (S.imgTint) { // recolour to the palette: keep the picture's light, swap its colours
      const c = imgTintCanvas || (imgTintCanvas = document.createElement('canvas'));
      c.width = Math.min(1024, im.naturalWidth); c.height = Math.round(c.width * (im.naturalHeight / im.naturalWidth));
      const x = c.getContext('2d');
      x.globalCompositeOperation = 'source-over'; x.drawImage(im, 0, 0, c.width, c.height);
      x.globalCompositeOperation = 'color'; x.fillStyle = `hsl(${H(performance.now() / 1000)},100%,50%)`; x.fillRect(0, 0, c.width, c.height);
      x.globalCompositeOperation = 'destination-in'; x.drawImage(im, 0, 0, c.width, c.height);
      im = c;
    }
    const iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, ar = iw / ih;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.globalCompositeOperation = 'lighter'; // black backgrounds vanish
    ctx.globalAlpha = Math.min(1, S.imgMix * (0.8 + A.beat * 0.2 * S.imgPulse));
    if (S.imgMode === 'fill') {
      const s = Math.max(w / iw, h / ih) * (1 + (pulse - 1) * 0.4);
      ctx.rotate(imgRot * 0.2);
      ctx.drawImage(im, (-iw * s) / 2, (-ih * s) / 2, iw * s, ih * s);
    } else if (S.imgMode === 'ring') {
      const n = Math.max(3, Math.round(S.fold)), size = R * 0.42 * S.imgSize * pulse;
      for (let i = 0; i < n; i++) {
        ctx.save(); ctx.rotate(imgRot + (i / n) * TAU); ctx.translate(0, -R * 0.66);
        ctx.drawImage(im, (-size * ar) / 2, -size / 2, size * ar, size);
        ctx.restore();
      }
    } else {
      const size = R * 2 * S.imgSize * pulse;
      ctx.rotate(imgRot);
      const sw = ar >= 1 ? size : size * ar, sh = ar >= 1 ? size / ar : size;
      ctx.drawImage(im, -sw / 2, -sh / 2, sw, sh);
    }
    ctx.restore();
  }

  // ---------------- backdrops (drawn under the geometry) ----------------
  const GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ΦΨΩ∆◬⟁'.split('');
  const BG = { drops: [], stars: [], parts: [] };
  function backdrop(ctx, w, h, f, dt) {
    const kind = S.backdrop;
    if (kind === 'rain') { // only the falling heads are drawn: the feedback trails paint the tails
      const cols = Math.floor(w / 18);
      while (BG.drops.length < cols) BG.drops.push({ y: Math.random() * h, v: 0.4 + Math.random() });
      ctx.font = '15px "Share Tech Mono", monospace';
      for (let i = 0; i < cols; i++) {
        const d = BG.drops[i];
        d.y += d.v * dt * 260 * (0.6 + f.bass * 1.4);
        if (d.y > h + 20) { d.y = -20; d.v = 0.4 + Math.random(); }
        ctx.fillStyle = `hsla(${H(f.t, i * 0.05)},${sat()}%,${55 + f.treble * 30}%,${0.35 + f.level * 0.4})`;
        ctx.fillText(GLYPHS[(Math.random() * GLYPHS.length) | 0], i * 18, d.y);
      }
    } else if (kind === 'stars') {
      while (BG.stars.length < 220) BG.stars.push({ a: Math.random() * TAU, r: Math.random(), v: 0.3 + Math.random() });
      const R = Math.hypot(w, h) / 2;
      for (const s of BG.stars) {
        s.r += s.v * dt * (0.15 + f.bass * 0.9) * (0.2 + s.r);
        if (s.r > 1) { s.r = 0.02; s.a = Math.random() * TAU; }
        ctx.fillStyle = `hsla(${H(f.t, s.a)},${sat()}%,80%,${Math.min(1, s.r * 1.6)})`;
        const sz = 0.6 + s.r * 2.6;
        ctx.fillRect(w / 2 + Math.cos(s.a) * s.r * R, h / 2 + Math.sin(s.a) * s.r * R, sz, sz);
      }
    } else if (kind === 'grid') { // synthwave floor and ceiling rushing toward you
      const hz = h / 2, off = (f.t * (0.4 + f.bass * 1.5)) % 1;
      ctx.strokeStyle = `hsla(${H(f.t, 2)},${sat()}%,55%,${0.25 + f.bass * 0.3})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < 14; i++) {
        const z = (i + 1 - off) / 14, y = hz * (0.08 / z);
        if (y > hz) continue;
        ctx.moveTo(0, hz + y); ctx.lineTo(w, hz + y); ctx.moveTo(0, hz - y); ctx.lineTo(w, hz - y);
      }
      for (let i = -12; i <= 12; i++) { ctx.moveTo(w / 2, hz); ctx.lineTo(w / 2 + i * w * 0.12, h); ctx.moveTo(w / 2, hz); ctx.lineTo(w / 2 + i * w * 0.12, 0); }
      ctx.stroke();
    } else if (kind === 'particles') { // bursts on every beat
      if (f.beat > 0.95 && BG.parts.length < 600) for (let i = 0; i < 40; i++) { const a = Math.random() * TAU, v = 80 + Math.random() * 380; BG.parts.push({ x: w / 2, y: h / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1 }); }
      BG.parts = BG.parts.filter((p) => (p.life -= dt * 0.7) > 0);
      for (const p of BG.parts) {
        p.x += p.vx * dt; p.y += p.vy * dt;
        ctx.fillStyle = `hsla(${H(f.t, p.vx)},${sat()}%,75%,${p.life})`;
        ctx.fillRect(p.x, p.y, 2.5, 2.5);
      }
    }
  }

  // ---------------- WebGL post pipeline ----------------
  const gl = glCanvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
  const VS = 'attribute vec2 p; varying vec2 v; void main(){ v = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }';
  const FS_FEED = `precision mediump float; varying vec2 v;
    uniform sampler2D uGeo, uPrev; uniform float uAspect, uZoom, uRot, uDecay;
    void main(){
      vec2 c = v - 0.5; c.x *= uAspect;
      float cs = cos(uRot), sn = sin(uRot);
      c = mat2(cs, -sn, sn, cs) * c * (1.0 - uZoom);
      c.x /= uAspect;
      vec3 prev = texture2D(uPrev, c + 0.5).rgb;
      // a bad value (NaN) must never get stuck in the trail buffer: it used to paint the whole stage white for good
      if (!(prev.r >= 0.0 && prev.r < 4.0)) prev.r = 0.0;
      if (!(prev.g >= 0.0 && prev.g < 4.0)) prev.g = 0.0;
      if (!(prev.b >= 0.0 && prev.b < 4.0)) prev.b = 0.0;
      prev = max(prev * uDecay - 2.0/255.0, 0.0);
      vec3 g = texture2D(uGeo, v).rgb;
      gl_FragColor = vec4(max(prev, g), 1.0);
    }`;
  const FS_OUT = `precision mediump float; varying vec2 v;
    uniform sampler2D uTex, uScene; uniform vec2 uRes, uShake; uniform float uSceneMix, uAspect, uTime, uK, uChroma, uGlow, uGlitch, uFlash, uHue, uSpout, uMirror, uStrobe, uPunch, uMosh, uBloom, uBuild, uInv, uBright;
    float hash(float n){ return fract(sin(n)*43758.5453); }
    vec3 hueShift(vec3 col, float a){
      const vec3 k = vec3(0.57735);
      float c = cos(a);
      return col*c + cross(k, col)*sin(a) + k*dot(k, col)*(1.0-c);
    }
    void main(){
      // Spout: flip so readPixels returns rows top-first
      vec2 vv = vec2(v.x, mix(v.y, 1.0 - v.y, uSpout));
      vec2 uv = (vv - 0.5) / (1.0 + uPunch) + 0.5 + uShake; // zoom punch + camera shake
      // mirror: 1 left|right, 2 top|bottom, 3 all four quarters
      if (uMirror > 0.5 && uMirror < 1.5) uv.x = 0.5 - abs(uv.x - 0.5);
      else if (uMirror > 1.5 && uMirror < 2.5) uv.y = 0.5 - abs(uv.y - 0.5);
      else if (uMirror > 2.5) uv = 0.5 - abs(uv - 0.5);
      if (uK > 0.5) {
        vec2 c = uv - 0.5; c.x *= uAspect;
        float r = length(c), a = atan(c.y, c.x), seg = 6.2831853 / uK;
        a = mod(a, seg); a = abs(a - seg * 0.5);
        c = vec2(cos(a), sin(a)) * r; c.x /= uAspect; uv = c + 0.5;
      }
      if (uGlitch > 0.0) {
        float band = floor(uv.y * 28.0);
        float n = hash(band + floor(uTime * 12.0));
        if (n < uGlitch * 0.3) uv.x += (hash(band * 1.7 + uTime) - 0.5) * 0.12 * uGlitch;
      }
      float chromaK = uChroma;
      if (uMosh > 0.01) { // datamosh: blocks that slip and freeze into chunky pixels, plus torn scanline slices
        float stp = floor(uTime * 14.0);
        vec2 cell = floor(uv * vec2(18.0, 10.0));
        float h = hash(cell.x * 13.1 + cell.y * 7.7 + stp);
        if (h < uMosh * 0.22) {
          uv += (vec2(hash(h * 91.0 + 1.0), hash(h * 37.0 + 2.0)) - 0.5) * 0.14 * uMosh;
          if (h < uMosh * 0.06) uv = floor(uv * 36.0) / 36.0;
        }
        float band2 = floor(uv.y * 40.0);
        if (hash(band2 * 3.1 + stp) < uMosh * 0.12) uv.x += (hash(band2 + stp * 2.0) - 0.5) * 0.2 * uMosh;
        chromaK += uMosh * 0.9;
      }
      vec2 dir = (uv - 0.5) * chromaK * 0.03;
      vec3 col = vec3(texture2D(uTex, uv + dir).r, texture2D(uTex, uv).g, texture2D(uTex, uv - dir).b);
      if (uSceneMix > 0.001) { // the 3D world sits under the line geometry and takes the same mirror / kaleidoscope / colour split
        vec3 sc = vec3(texture2D(uScene, uv + dir * 0.6).r, texture2D(uScene, uv).g, texture2D(uScene, uv - dir * 0.6).b);
        col += sc * uSceneMix * (1.0 - 0.35 * clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0));
      }
      vec3 bl = vec3(0.0), far = vec3(0.0);
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785398;
        vec2 o = vec2(cos(a), sin(a)) / uRes;
        bl += texture2D(uTex, uv + o * 5.0).rgb + texture2D(uTex, uv + o * 13.0).rgb;
        if (uBloom > 0.01) far += texture2D(uTex, uv + o * 30.0).rgb;
      }
      col += (bl / 16.0) * uGlow * 1.8;
      col += max(far / 8.0 - 0.05, 0.0) * uBloom * 3.2; // wide bloom: only what is already bright spills
      col = hueShift(col, uHue);
      col *= uBright;
      col += uFlash * vec3(0.12, 0.3, 0.16) + uStrobe * vec3(0.85);
      col += uBuild * vec3(0.0, 0.05, 0.07) * (1.0 - length(vv - 0.5) * 1.3);
      col = mix(col, vec3(1.0) - col, uInv);
      float vig = smoothstep(1.25, 0.35, length((vv - 0.5) * vec2(uAspect, 1.0)));
      col *= vig * (0.93 + 0.07 * sin(vv.y * uRes.y * 1.5708));
      // Spout wants BGRA: swap channels so the bytes read back are already in sender order
      gl_FragColor = uSpout > 0.5 ? vec4(col.b, col.g, col.r, 1.0) : vec4(col, 1.0);
    }`;


  // 3D SHADER WORLDS: whole scenes computed per pixel on the graphics chip (half resolution), mixed in under the geometry.
  // 1 crystal merkaba (the star tetrahedron), 2 gyroid cathedral fly-through, 3 glyph warp tunnel, 4 kali fractal, 5 liquid aurora.
  const FS_SCENE = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    varying vec2 v;
    uniform float uT, uZ, uAspect, uScene, uBass, uMid, uTreb, uBeat, uDrop, uBuild;
    uniform vec3 uC1, uC2, uC3;
    mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
    float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(hash21(i), hash21(i+vec2(1,0)), f.x), mix(hash21(i+vec2(0,1)), hash21(i+vec2(1,1)), f.x), f.y); }
    float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = rot(0.5) * p * 2.03; a *= 0.5; } return s; }
    float tet(vec3 p, float r){ return (max(abs(p.x + p.y) - p.z, abs(p.x - p.y) + p.z) - r) * 0.57735; }

    // distance to the nearest edge of the tetrahedron whose corners are (r,r,r) (r,-r,-r) (-r,r,-r) (-r,-r,r): each edge is a
    // diagonal of one face of the cube, so only the three nearest cube faces need checking
    float e1(float off, float u, float w, float sg, float r){
      float along = max(abs(u + sg * w) * 0.70711 - r * 1.41421, 0.0), across = (u - sg * w) * 0.70711;
      return length(vec3(off, across, along));
    }
    float tetEdge(vec3 p, float r){
      vec3 sg = vec3(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0, p.z < 0.0 ? -1.0 : 1.0);
      return min(e1(p.x - sg.x * r, p.y, p.z, sg.x, r), min(e1(p.y - sg.y * r, p.x, p.z, sg.y, r), e1(p.z - sg.z * r, p.x, p.y, sg.z, r)));
    }
    vec3 merkaba(vec2 uv){
      vec3 ro = vec3(0.0, 0.0, -3.4), rd = normalize(vec3(uv, 1.7));
      float sc = 0.60 + uBass * 0.10 + uDrop * 0.24, a = uT * 0.33, t = 1.5;
      vec3 col = vec3(0.0);
      for (int i = 0; i < 64; i++) {
        vec3 p = ro + rd * t;
        vec3 q = p; q.xz *= rot(a); q.yz *= rot(a * 0.61 + 0.6);
        vec3 w = p; w.xz *= rot(-a * 1.13 + 1.0); w.yz *= rot(-a * 0.47 + 0.6); w = -w;
        float f1 = abs(tet(q, sc)), f2 = abs(tet(w, sc));
        float g1 = tetEdge(q, sc), g2 = tetEdge(w, sc);
        // neon wire edges, with the faces as a faint glass film so you can see through the crystal
        col += uC1 * (0.00042 / (0.00022 + g1 * g1) + 0.00030 / (0.0030 + f1 * f1 * 9.0));
        col += uC2 * (0.00042 / (0.00022 + g2 * g2) + 0.00030 / (0.0030 + f2 * f2 * 9.0));
        float core = length(p);
        col += uC3 * 0.0011 / (0.02 + core * core) * (0.5 + uBeat * 1.6);
        t += clamp(min(g1, g2) * 0.7, 0.02, 0.11);
        if (t > 5.4) break;
      }
      // flower-of-life halo behind it
      vec2 f = uv * rot(-uT * 0.05); float ring = 0.0, R = 0.62 + uMid * 0.05;
      for (int k = 0; k < 6; k++) { float an = float(k) * 1.0471976; ring += smoothstep(0.012, 0.0, abs(length(f - R * vec2(cos(an), sin(an))) - R)); }
      ring += smoothstep(0.012, 0.0, abs(length(f) - R)) + smoothstep(0.014, 0.0, abs(length(f) - R * 2.0));
      col += mix(uC3, uC1, 0.5) * ring * (0.10 + uBuild * 0.25 + uBeat * 0.10);
      return col * 0.6;
    }
    vec3 gyroid(vec2 uv){
      vec3 ro = vec3(0.0, 0.0, uZ * 1.3), rd = normalize(vec3(uv, 1.05));
      rd.xy *= rot(uT * 0.09); rd.xz *= rot(sin(uT * 0.13) * 0.45); rd.yz *= rot(cos(uT * 0.11) * 0.3);
      float t = 0.15, th = 0.02 + uBeat * 0.03; vec3 col = vec3(0.0);
      for (int i = 0; i < 52; i++) {
        vec3 p = ro + rd * t;
        float g = dot(sin(p * 1.55), cos(p.zxy * 1.55));
        float d = abs(g) * 0.40 - th; d = abs(d);
        float fog = exp(-t * 0.30) * smoothstep(0.1, 1.1, t);
        vec3 c = mix(uC1, uC2, 0.5 + 0.5 * sin(p.z * 0.55 + p.x * 0.3));
        c = mix(c, uC3, 0.5 + 0.5 * sin(p.y * 0.8 - uT * 0.4));
        col += c * fog * 0.0030 / (0.0030 + d * d * 46.0);
        t += max(d * 0.7, 0.03);
        if (t > 14.0) break;
      }
      return col * 0.50;
    }
    vec3 tunnel(vec2 uv){
      float r = length(uv), a = atan(uv.y, uv.x);
      float z = 0.38 / max(r, 0.025) + uZ * 2.2;
      vec2 g = vec2(a / 6.2831853 * 18.0 + z * 0.35, z * 2.4);
      vec2 id = floor(g), f = fract(g);
      float h = hash21(id), h2 = hash21(id + 17.3);
      float on = step(0.52 - uTreb * 0.25, h);
      float box = smoothstep(0.5, 0.36, abs(f.x - 0.5)) * smoothstep(0.5, 0.28, abs(f.y - 0.5));
      // each cell holds a little 3x4 "glyph" that re-rolls now and then
      vec2 gp = floor(f * vec2(3.0, 4.0)); float gl = step(0.45, hash21(id * 7.1 + gp + floor(uT * (1.0 + h2 * 3.0))));
      float flick = 0.45 + 0.55 * sin(uT * 5.0 * h2 + h * 40.0);
      vec3 c = mix(uC1, uC2, step(0.78, h2));
      vec3 col = c * on * box * gl * flick * 1.5;
      col += uC3 * smoothstep(0.035, 0.0, abs(f.y - 0.5) - 0.47) * 0.55;     // rings
      col += uC1 * smoothstep(0.02, 0.0, abs(f.x - 0.5) - 0.485) * 0.25;     // rails
      col *= smoothstep(0.02, 0.5, r) * (0.7 + 0.6 * r);
      col += mix(uC3, vec3(1.0), 0.35) * 0.028 / (r * r + 0.02) * (0.35 + uBeat * 1.2 + uDrop);
      return col;
    }
    vec3 kali(vec2 uv){
      vec2 p = uv * 1.25; p *= rot(uT * 0.06);
      vec2 c = vec2(0.74 + 0.07 * sin(uT * 0.19) + uBass * 0.035, 0.56 + 0.09 * cos(uT * 0.15));
      vec3 col = vec3(0.0);
      for (int i = 0; i < 10; i++) {
        float fi = float(i);
        p = abs(p) / dot(p, p) - c; p *= rot(0.37 + uT * 0.025);
        vec3 k = mix(uC1, uC2, 0.5 + 0.5 * sin(fi * 1.3 + uT * 0.3)); k = mix(k, uC3, 0.5 + 0.5 * cos(fi * 0.9));
        col += k * exp(-fi * 0.22) * (0.018 / (0.02 + abs(p.y)) + 0.010 / (0.02 + abs(p.x)));
        col += k * exp(-fi * 0.3) * 0.02 / (0.03 + abs(length(p) - 0.6 - uBeat * 0.15));
      }
      return col * (0.75 + uMid * 0.3);
    }
    vec3 aurora(vec2 uv){
      vec2 p = uv * 1.25; float t = uT * 0.11;
      vec2 q = vec2(fbm(p + t), fbm(p + vec2(5.2, 1.3) - t));
      vec2 r = vec2(fbm(p + 3.0 * q + vec2(1.7, 9.2) + t * 1.3), fbm(p + 3.0 * q + vec2(8.3, 2.8) - t));
      float f = fbm(p + 3.5 * r + uBass * 0.25);
      vec3 col = mix(uC1, uC2, clamp(length(q) * 1.15, 0.0, 1.0)); col = mix(col, uC3, clamp(r.x * r.x * 1.7, 0.0, 1.0));
      float silk = pow(1.0 - abs(2.0 * f - 1.0), 7.0);
      return col * (f * f * 1.25) + mix(col, vec3(1.0), 0.3) * silk * (0.5 + uTreb * 0.9 + uBeat * 0.4);
    }
    void main(){
      vec2 uv = (v - 0.5) * 2.0; uv.x *= uAspect;
      vec3 col = uScene < 1.5 ? merkaba(uv) : uScene < 2.5 ? gyroid(uv) : uScene < 3.5 ? tunnel(uv) : uScene < 4.5 ? kali(uv) : aurora(uv);
      col *= 1.0 + uDrop * 0.7 + uBuild * 0.25;
      col = 1.0 - exp(-col * 1.25);                       // soft roll-off: bright without clipping to white
      col += (hash21(v * 913.0 + uT) - 0.5) * 0.012;      // a breath of grain hides banding in the glows
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`;
  const HYPERS = { merkaba: 1, gyroid: 2, tunnel: 3, kali: 4, aurora: 5 };
  let progFeed, progOut, progScene = null, sceneFb = null, hyperZ = 0, texGeo, fb = [], quad, ok = !!gl;
  function shader(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    p.u = new Proxy({}, { get: (c, k) => (k in c ? c[k] : (c[k] = gl.getUniformLocation(p, k))) });
    return p;
  }
  function tex() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  let sceneTried = false, glLost = false;
  // the 3D shader worlds are a heavy shader: compile it only the first time one is switched on (not at startup)
  function ensureScene() {
    if (sceneTried || !ok) return progScene;
    sceneTried = true;
    try { progScene = program(FS_SCENE); } catch (e) { console.error('vj shader worlds', e); progScene = null; }
    W = 0; // makes resize() build the half-size target for it
    return progScene;
  }
  function initGL() {
    ok = !!gl && !gl.isContextLost();
    if (!ok) return;
    fb = []; sceneFb = null; progScene = null; sceneTried = false; W = 0; Hh = 0;
    try {
      progFeed = program(FS_FEED); progOut = program(FS_OUT);
      quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      texGeo = tex();
    } catch (e) { console.error('vj gl', e); ok = false; }
  }
  let W = 0, Hh = 0;
  initGL();
  // If the graphics driver restarts (laptop GPU hiccup, sleep, driver update) the canvas loses everything it had and
  // used to stay white. Now: hide it (black stage), wait for the browser to hand it back, rebuild, carry on.
  glCanvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); glLost = true; ok = false; glCanvas.style.opacity = '0'; console.warn('vj: graphics context lost, waiting to restore'); });
  glCanvas.addEventListener('webglcontextrestored', () => { glLost = false; initGL(); glCanvas.style.opacity = ''; console.warn('vj: graphics context restored'); });
  function resize() {
    const r = (OUT ? document.body : stage).getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5) * (QUALITY[(WALL && WALL_Q) || S.quality] || QUALITY.balanced);
    const w = SPOUT ? SPOUT_W : Math.max(2, Math.round(r.width * dpr));
    const h = SPOUT ? SPOUT_H : Math.max(2, Math.round(r.height * dpr));
    if (w === W && h === Hh) return;
    W = w; Hh = h;
    glCanvas.width = w; glCanvas.height = h;
    geo.width = Math.round(w * 0.85); geo.height = Math.round(h * 0.85);
    if (!ok) return;
    fb.forEach((f) => { gl.deleteFramebuffer(f.fb); gl.deleteTexture(f.tex); });
    fb = [0, 1].map(() => {
      const t = tex();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      return { fb: f, tex: t };
    });
    if (sceneFb) { gl.deleteFramebuffer(sceneFb.fb); gl.deleteTexture(sceneFb.tex); sceneFb = null; }
    if (progScene) { const sw = Math.max(2, Math.round(w * 0.5)), sh = Math.max(2, Math.round(h * 0.5)), t = tex();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sw, sh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      sceneFb = { fb: f, tex: t, w: sw, h: sh }; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // ---------------- structure: build-ups and drops ----------------
  // 'audio': listens for a swell (level + treble climbing over a few seconds) and for the kick that lands after it or
  // after a quiet gap. 'clock': plays a synthetic drum loop at clockBpm: groove, then a build over the second half
  // of the phrase (loopBars long), a dropped kick before the drop, then the drop on bar 1. That makes loops that
  // start on a drop, build, and are exactly loopBars * 240 / bpm seconds long.
  const ST = { build: 0, drop: 0, ct: 0, lvlF: 0, lvlS: 0, trF: 0, trS: 0, quietAt: -99, lastDrop: -99, phrase: -1, seen: 0, lastBeat: 0, ival: 0.5, beatPh: 0, vbeat: -1 };
  const clamp01 = (v) => Math.max(0, Math.min(1, v));
  function structure(dt) {
    ST.ct += dt;
    // the drum clock only ever runs inside RECORD LOOP; everything else follows the real music (or nothing)
    const mode = rec ? 'clock' : S.structure === 'idle' ? 'idle' : 'audio';
    if (!rec && !S.beatFx && mode !== 'idle') { ST.build = 0; ST.drop = 0; ST.beatPh = 0; return; } // FOLLOW THE BEAT off: no builds or drops
    if (mode === 'clock') {
      const beat = (ST.ct * S.clockBpm) / 60, bars = Math.max(4, S.loopBars), bar = beat / 4, bp = (bar % bars) / bars, ph = Math.floor(bar / bars);
      if (ph !== ST.phrase) { ST.phrase = ph; ST.drop = 1; ST.build = 0; }
      ST.build = bp > 0.5 ? clamp01((bp - 0.5) / 0.46) : 0;
      const bf = beat % 1, fb = Math.floor(beat);
      const gap = bp > 0.97; // the last beat of the phrase: the kick drops out, just the riser
      if (fb !== ST.vbeat) { ST.vbeat = fb; if (!gap) { A.beat = 1; A.beats++; } }
      const kick = gap ? 0 : Math.exp(-bf * 6), hat = Math.exp(-((bf + 0.5) % 1) * 14);
      A.bass = (0.25 + 0.75 * kick) * (1 - ST.build * 0.25) + ST.drop * 0.4;
      A.mid = 0.3 + 0.25 * Math.sin(ST.ct * 2.1) + ST.build * 0.35;
      A.treble = 0.2 + hat * 0.45 + ST.build * 0.7;
      A.level = 0.45 + 0.3 * kick + ST.build * 0.4;
      A.silent = false; A.last = performance.now();
      for (let i = 0; i < 48; i++) A.spec[i] = 255 * clamp01((A.bass * Math.exp(-i / 6) + A.mid * 0.6 * Math.exp(-(((i - 16) / 8) ** 2)) + A.treble * 0.55 * Math.exp(-(((i - 36) / 10) ** 2))) * (0.82 + 0.18 * Math.sin(ST.ct * 9 + i * 1.7)));
      ST.beatPh = bf; ST.ival = 60 / S.clockBpm;
    } else if (mode === 'audio') {
      const kF = 1 - Math.exp(-dt / 0.35), kS = 1 - Math.exp(-dt / 6);
      ST.lvlF += (A.level - ST.lvlF) * kF; ST.lvlS += (A.level - ST.lvlS) * kS;
      ST.trF += (A.treble - ST.trF) * kF; ST.trS += (A.treble - ST.trS) * kS;
      const up = (ST.trF > ST.trS * 1.15 && ST.lvlF > ST.lvlS * 0.95) || ST.lvlF > ST.lvlS * 1.3;
      ST.build = clamp01(ST.build + (up && !A.silent ? dt / 5 : -dt / 2.5));
      if (ST.lvlF < ST.lvlS * 0.45 && ST.lvlS > 0.08) ST.quietAt = ST.ct;
      if (A.beats !== ST.seen) {
        ST.seen = A.beats;
        const iv = ST.ct - ST.lastBeat; ST.lastBeat = ST.ct;
        if (iv > 0.25 && iv < 1.2) ST.ival = ST.ival * 0.8 + iv * 0.2;
        if (A.bass > 0.85 && (ST.build > 0.5 || ST.ct - ST.quietAt < 2.5) && ST.ct - ST.lastDrop > 8) { ST.drop = 1; ST.build = 0; ST.lastDrop = ST.ct; }
      }
      ST.beatPh = clamp01((ST.ct - ST.lastBeat) / ST.ival);
    } else if (mode === 'idle') { // calm: slow breathing, no beats (wallpaper "calm idle")
      ST.build = 0; ST.beatPh = 0;
      A.bass = 0.2 + 0.1 * Math.sin(ST.ct * 0.6); A.mid = 0.22 + 0.1 * Math.sin(ST.ct * 0.4 + 1); A.treble = 0.12 + 0.06 * Math.sin(ST.ct * 0.9); A.level = 0.22;
      A.silent = false; A.last = performance.now();
    } else { ST.build = 0; ST.beatPh = 0; }
    ST.drop = Math.max(0, ST.drop - dt / 1.2);
  }
  // loop recording: the clock restarts at bar 1, quality goes to ULTRA, and exactly loopBars of it are saved as a WebM
  function recordLoop() {
    if (rec) { if (rec.mr.state === 'recording') rec.mr.stop(); return; }
    if (!window.MediaRecorder || !glCanvas.captureStream) return toast('THIS WINDOW CANNOT RECORD', true);
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    const len = (Math.max(4, S.loopBars) * 240) / S.clockBpm, before = { structure: S.structure, quality: S.quality, fps: S.fps, beatFx: S.beatFx };
    const chunks = [], mr = new MediaRecorder(glCanvas.captureStream(60), { mimeType: mime, videoBitsPerSecond: 30e6 });
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = () => {
      rec = null; setS(before, false); setRecUi();
      const url = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' })), a = document.createElement('a');
      a.href = url; a.download = `HYPERSPACE-loop-${S.clockBpm}bpm-${S.loopBars}bars-${S.theme}.webm`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      toast(`LOOP SAVED · ${S.loopBars} BARS · ${len.toFixed(2)} s`);
    };
    setS({ structure: 'clock', quality: 'ultra', fps: 60, beatFx: true }, false); // beat-synced loops need the clock
    rec = { mr, len }; ST.ct = 0; ST.phrase = -1; ST.vbeat = -1;
    setTimeout(() => { if (rec && mr.state === 'inactive') { ST.ct = 0; ST.phrase = -1; ST.vbeat = -1; mr.start(); } }, 300); // let the new resolution settle, then start on bar 1
    setRecUi();
  }
  function setRecUi() {
    const b = document.getElementById('vj-rec'), st = document.getElementById('vj-recstat');
    if (!b) return;
    b.textContent = rec ? '■ STOP' : '● RECORD LOOP';
    renderActive();
    if (st) st.textContent = rec ? 'starting…' : `${Math.max(4, S.loopBars)} bars at ${S.clockBpm} BPM = ${((Math.max(4, S.loopBars) * 240) / S.clockBpm).toFixed(2)} s, saved as WebM at ULTRA quality`;
  }

  // ---------------- frame loop ----------------
  let rot = 0, lastT = 0, cur = 0, flash = 0, liteOn = false;
  if (WALL) { hs.on('lite', (s) => { liteOn = !!s?.on; }); hs.call('liteGet').then((s) => { liteOn = !!s?.on; }).catch(() => {}); }
  let looping = true;
  // the loop must survive anything one frame throws (it used to freeze the stage), and the first error is saved to config.vjReport
  let frameErrs = 0;
  function frame(tms) {
    try { frameInner(tms); } catch (e) {
      frameErrs++;
      if (frameErrs === 1 || frameErrs === 100) { console.error('vj frame', e); try { if (window.HS && !OUT) HS.saveConfig({ vjError: { at: new Date().toISOString(), n: frameErrs, msg: String(e && e.stack || e).slice(0, 1500) } }); } catch {} }
    }
  }
  // safety net: if the VJ is on screen but its loop has stopped, start it again
  if (!OUT && !SPOUT) setInterval(() => { if (window.HS && HS.inVJ() && !looping) { looping = true; requestAnimationFrame(frame); } }, 700);
  function frameInner(tms) {
    const visible = (OUT && !wallPaused) || (window.HS && HS.inVJ());
    // the VJ tab in a HYPERSPACE window asks for no frames at all while another tab shows (HS.onView restarts it)
    if (!SPOUT) { if (visible || OUT) requestAnimationFrame(frame); else looping = false; }
    if (!visible) { lastT = 0; return; }
    const fpsCap = WALL ? (liteOn ? Math.min(20, WALL_FPS) : WALL_FPS) : S.fps;
    if (!SPOUT && fpsCap < 60 && lastT && tms / 1000 - lastT < 1 / fpsCap - 0.004) return;
    resize();
    const t = tms / 1000;
    const dt = lastT ? Math.min(0.1, t - lastT) : 0.016;
    lastT = t;
    // silence: let bands fall away
    if (performance.now() - A.last > 300) { A.bass *= 0.9; A.mid *= 0.9; A.treble *= 0.9; }
    A.beat *= Math.pow(0.02, dt);
    if (!S.beatFx) A.beat = 0; // nothing jumps or flashes on the kick
    structure(dt);
    if (rec && rec.mr.state === 'recording') {
      if (ST.ct >= rec.len) rec.mr.stop();
      else { const st = document.getElementById('vj-recstat'); if (st) st.textContent = `recording ${ST.ct.toFixed(1)} / ${rec.len.toFixed(1)} s`; }
    }
    const OFF = WALL ? [] : (S.off || []), lon = (id) => !OFF.includes(id), blackout = !lon('blackout');
    if (S.flash && lon('flash') && A.beat > 0.9) flash = 1;
    flash *= Math.pow(0.005, dt);

    // hardware ties
    let spin = S.speed * (0.25 + A.mid * 0.9) * (1 + ST.build * 1.2);
    if (S.cpuSpin) spin *= 1 + HW.cpu * S.cpuSpinAmt * 2.5;
    const dir = S.dir === 'ccw' ? -1 : S.dir === 'pingpong' ? (Math.floor(t / 8) % 2 ? -1 : 1) : 1;
    rot += spin * dt * dir;
    let complexity = S.complexity + (S.cpuComplex ? Math.round(HW.cpu * 2) : 0);
    let glow = (lon('glow') ? S.glow : 0) * (S.gpuGlow ? 0.6 + HW.heat * S.gpuAmt * 1.2 : 1);
    let chroma = (lon('chroma') ? S.chroma : 0) + (S.gpuGlitch ? HW.heat * S.gpuAmt * 0.8 : 0) + A.beat * 0.15;
    const glitch = S.gpuGlitch && HW.heat > 0.55 ? (HW.heat - 0.55) * 2.2 * S.gpuAmt : 0;

    // draw geometry
    const gw = geo.width, gh = geo.height;
    g2.globalCompositeOperation = 'source-over';
    g2.fillStyle = '#000'; g2.fillRect(0, 0, gw, gh);
    g2.globalCompositeOperation = 'lighter';
    if (S.backdrop !== 'none' && lon('backdrop') && !blackout) { try { backdrop(g2, gw, gh, { t, bass: A.bass, mid: A.mid, treble: A.treble, beat: A.beat, level: A.level }, dt); } catch (e) { console.error(e); } }
    g2.save();
    g2.translate(gw / 2, gh / 2);
    g2.lineJoin = 'round';
    const R = Math.min(gw, gh) * 0.46 * S.scale * (1 + A.beat * 0.04 * S.punch + ST.drop * 0.1 * S.zoomPunch);
    const fdata = { t, dt, rot, bass: A.bass, mid: A.mid, treble: A.treble, beat: A.beat, level: Math.min(1.5, A.level), complexity, spec: A.spec, fold: S.fold, tilt: S.tilt, build: ST.build, drop: ST.drop, beatPh: ST.beatPh };
    const main = THEMES[S.theme] || THEMES.flower;
    if (lon('main') && !blackout) { try { main.draw.call(main, g2, R, fdata); } catch (e) { console.error(e); } }
    // stacked centre themes (shift-click): each turns its own way at its own size so they interlock
    const stack = lon('stack') && !blackout ? (S.stack || []).filter((k) => k !== S.theme && THEMES[k]) : [];
    stack.forEach((k, i) => {
      const th = THEMES[k], dir = i % 2 ? 1 : -1;
      g2.save();
      g2.globalAlpha = S.stackMix;
      try { th.draw.call(th, g2, R * [0.82, 1.12, 0.66, 1.25][i % 4], { ...fdata, rot: rot * dir * (0.6 + 0.25 * i) }); } catch (e) { console.error(e); }
      g2.restore();
    });
    g2.restore();
    // second layer: another theme blended over the first, counter-rotating
    const L2 = S.layer2 !== 'none' && S.layer2 !== S.theme && lon('layer2') && !blackout ? THEMES[S.layer2] : null;
    if (L2) {
      g2.save();
      g2.translate(gw / 2, gh / 2);
      g2.globalAlpha = S.layer2Mix;
      try { L2.draw.call(L2, g2, R * S.layer2Scale, { ...fdata, rot: -rot * 0.7 }); } catch (e) { console.error(e); }
      g2.restore();
    }
    try { if (lon('picture') && !blackout) drawPicture(g2, gw, gh, R, dt); } catch (e) { console.error(e); }

    if (!ok) { // 2D fallback: just show the geometry
      const c2 = glCanvas.getContext('2d');
      if (c2) c2.drawImage(geo, 0, 0, glCanvas.width, glCanvas.height);
      return;
    }
    gl.bindTexture(gl.TEXTURE_2D, texGeo);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); // canvas rows run top-down, GL textures bottom-up
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, geo);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, W, Hh);
    const aspect = W / Hh;

    // pass 0: the 3D shader world, when one is on (half resolution, its own target)
    const hyperOn = !!HYPERS[S.hyper] && lon('hyper') && !blackout && !!ensureScene() && !!sceneFb;
    if (hyperOn) {
      hyperZ += dt * (0.45 + A.bass * 0.9 + ST.build * 0.8 + ST.drop * 2.4) * Math.max(0.2, S.speed);
      const hc = (o) => { const h = (((H(t, o) % 360) + 360) % 360) / 360, sv = sat() / 100, l = 0.5, q = l < 0.5 ? l * (1 + sv) : l + sv - l * sv, pp = 2 * l - q;
        const ch = (x) => { x = (x + 1) % 1; return x < 1 / 6 ? pp + (q - pp) * 6 * x : x < 0.5 ? q : x < 2 / 3 ? pp + (q - pp) * (2 / 3 - x) * 6 : pp; }; return [ch(h + 1 / 3), ch(h), ch(h - 1 / 3)]; };
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFb.fb); gl.viewport(0, 0, sceneFb.w, sceneFb.h);
      gl.useProgram(progScene); const u = progScene.u;
      gl.uniform1f(u.uT, t % 3600); gl.uniform1f(u.uZ, hyperZ % 2000); gl.uniform1f(u.uAspect, aspect); gl.uniform1f(u.uScene, HYPERS[S.hyper]);
      gl.uniform1f(u.uBass, Math.min(1.5, A.bass)); gl.uniform1f(u.uMid, Math.min(1.5, A.mid)); gl.uniform1f(u.uTreb, Math.min(1.5, A.treble));
      gl.uniform1f(u.uBeat, A.beat); gl.uniform1f(u.uDrop, ST.drop); gl.uniform1f(u.uBuild, ST.build);
      gl.uniform3fv(u.uC1, hc(0)); gl.uniform3fv(u.uC2, hc(1)); gl.uniform3fv(u.uC3, hc(2));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.viewport(0, 0, W, Hh);
    }

    // pass 1: feedback (trails + tunnel zoom)
    const src = fb[cur], dst = fb[1 - cur];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.useProgram(progFeed);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texGeo); gl.uniform1i(progFeed.u.uGeo, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.uniform1i(progFeed.u.uPrev, 1);
    gl.uniform1f(progFeed.u.uAspect, aspect);
    gl.uniform1f(progFeed.u.uZoom, S.zoom * (0.012 + A.bass * 0.03) * (1 + ST.build * 1.2 + ST.drop * 2.2));
    gl.uniform1f(progFeed.u.uRot, (spin * 0.004 + A.beat * 0.01 + ST.drop * 0.02) * (S.zoom > 0 ? 1 : 0));
    gl.uniform1f(progFeed.u.uDecay, blackout ? 0 : lon('trails') ? S.trails : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    cur = 1 - cur;

    // pass 2: output
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(progOut);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dst.tex); gl.uniform1i(progOut.u.uTex, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sceneFb ? sceneFb.tex : dst.tex); gl.uniform1i(progOut.u.uScene, 1);
    gl.uniform1f(progOut.u.uSceneMix, hyperOn ? S.hyperMix : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(progOut.u.uRes, W, Hh);
    gl.uniform1f(progOut.u.uAspect, aspect);
    gl.uniform1f(progOut.u.uTime, t);
    // camera shake, zoom punch, mosh, bloom and the riser strobe all hang off the build/drop state
    const bk = Math.min(1, A.bass), mag = (lon('shake') ? S.shake : 0) * (0.009 * A.beat * bk + 0.026 * ST.drop + 0.003 * ST.build);
    gl.uniform2f(progOut.u.uShake, (Math.sin(t * 71.3) + Math.sin(t * 43.1 + 2)) * 0.5 * mag, (Math.sin(t * 57.7 + 1) + Math.sin(t * 33.3 + 4)) * 0.5 * mag);
    gl.uniform1f(progOut.u.uPunch, (lon('zoomPunch') ? S.zoomPunch : 0) * (0.045 * A.beat * bk + 0.15 * ST.drop));
    gl.uniform1f(progOut.u.uMosh, (lon('datamosh') ? S.datamosh : 0) * (ST.drop + 0.22 * A.beat * bk + 0.3 * ST.build));
    gl.uniform1f(progOut.u.uBloom, (lon('bloom') ? S.bloom : 0) * (1 + ST.drop * 1.6 + ST.build * 0.6));
    gl.uniform1f(progOut.u.uBuild, ST.build);
    gl.uniform1f(progOut.u.uInv, S.flash && lon('flash') && !blackout && ST.drop > 0.94 ? 0.55 : 0);
    let kal = lon('kaleido') ? S.kaleido : 0;
    if (S.kaleidoFx && lon('kaleido')) kal = ST.build > 0.55 ? (A.beats % 2 ? 12 : 8) : ST.drop > 0.25 ? 6 : S.kaleido; // strobing kaleidoscope on builds and drops
    gl.uniform1f(progOut.u.uK, kal);
    gl.uniform1f(progOut.u.uChroma, chroma);
    gl.uniform1f(progOut.u.uGlow, glow);
    gl.uniform1f(progOut.u.uGlitch, glitch);
    gl.uniform1f(progOut.u.uFlash, blackout ? 0 : flash * 0.6);
    // BREATHE: brightness rises and falls once per cycle, the colour swings once every two; pure clock, no audio
    const bOn = !!S.breathe && !blackout, bph = (t * TAU) / Math.max(4, +S.breatheSec || 8), bA = Math.max(0, Math.min(1, +S.breatheAmt || 0));
    gl.uniform1f(progOut.u.uHue, bOn ? Math.sin(bph * 0.5) * 1.1 * bA : 0);
    gl.uniform1f(progOut.u.uBright, bOn ? 1 - 0.38 * bA * (0.5 - 0.5 * Math.cos(bph)) : 1);
    gl.uniform1f(progOut.u.uSpout, SPOUT ? 1 : 0);
    gl.uniform1f(progOut.u.uMirror, lon('mirror') ? S.mirror : 0);
    const strobeOn = S.strobe && lon('strobe') && !blackout;
    const riser = strobeOn && ST.build > 0.8 ? (((ST.beatPh * (2 + ST.build * 6)) % 1) < 0.5 ? 0.3 * (ST.build - 0.8) * 5 : 0) : 0;
    gl.uniform1f(progOut.u.uStrobe, (strobeOn ? Math.max(0, A.beat - 0.55) * 2.2 : 0) + riser);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (SPOUT) spoutSend();
    whiteCheck(t, { glow, chroma, strobe: strobeOn, kal, zoom: S.zoom, trails: S.trails, bass: A.bass, mid: A.mid, rot, spin, heat: HW.heat, cpu: HW.cpu });

    // HUD
    if (!OUT) {
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.style.height = `${2 + Math.min(1, v) * 32}px`; };
      set('vb-bass', A.bass); set('vb-mid', A.mid); set('vb-treble', A.treble);
    }
  }
  // ---------------- one-off field report (2026-11-09): 20 s after the VJ first shows, save layout + graphics state to config.vjReport ----------------
  let repDone = true, repAt = 0; // report done (2026-11-10): it found the DJ-mode layout leak; kept switched off for next time
  function fieldReport(t) {
    if (repDone) return;
    if (!repAt) { repAt = t + 20; return; }
    if (t < repAt) return;
    repDone = true;
    try {
      const R = (sel) => { const e = typeof sel === 'string' ? document.querySelector(sel) : sel; if (!e) return null; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { y: Math.round(r.top), h: Math.round(r.height), x: Math.round(r.left), w: Math.round(r.width), d: cs.display, bg: cs.backgroundColor, op: cs.opacity, vis: cs.visibility }; };
      const px = []; const a = new Uint8Array(4);
      if (gl) for (const [x, y] of [[0.1, 0.1], [0.5, 0.5], [0.85, 0.9]]) { gl.readPixels(Math.floor(W * x), Math.floor(Hh * y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, a); px.push([...a]); }
      const cr = document.querySelector('.crate'), vc = document.getElementById('view-crate');
      const rep = { at: new Date().toISOString(), win: [innerWidth, innerHeight, devicePixelRatio], body: document.body.className, bodyFx: document.body.dataset.fx,
        crateCls: cr?.className, rows: cr && getComputedStyle(cr).gridTemplateRows, areas: cr && getComputedStyle(cr).gridTemplateAreas,
        view: R('#view-crate'), crate: R('.crate'), vj: R('#cr-vjwrap'), stage: R('#vj-stage'), canvas: R(glCanvas), ctrl: R('.vj-ctrl'), player: R('.cr-player'),
        viewKids: vc ? [...vc.children].map((e) => [e.id || e.className, R(e)]) : null, crateKids: cr ? [...cr.children].map((e) => [e.id || e.className, R(e)]) : null,
        gl: { ok, lost: gl ? gl.isContextLost() : 'nogl', W, Hh, renderer: (() => { try { const d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : '?'; } catch { return '?'; } })(), px, glLost },
        s: { theme: S.theme, quality: S.quality, glow: S.glow, bloom: S.bloom, trails: S.trails, zoom: S.zoom, off: S.off, hyper: S.hyper, img: S.img, layer2: S.layer2, palette: S.palette, mirror: S.mirror, kaleido: S.kaleido },
        a: { bass: A.bass, mid: A.mid, treble: A.treble, level: A.level }, hw: { ...HW }, rot };
      if (window.HS) HS.saveConfig({ vjReport: JSON.parse(JSON.stringify(rep, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v))) });
    } catch (e) { try { HS.saveConfig({ vjReport: { error: String(e && e.stack || e) } }); } catch {} }
  }
  // ---------------- white-out guard ----------------
  // The stage was seen going solid white on a real laptop (could not be reproduced off-screen). Every 1.5 s, read 5 pixels of
  // the finished frame; if they are all white three checks running, wipe the trail buffers and save what the numbers were
  // into config.vjDiag so the cause can be found.
  let wcLast = 0, wcHits = 0, wcResets = 0;
  function whiteCheck(t, info) {
    if (OUT || t - wcLast < 1.5) return;
    wcLast = t;
    const px = new Uint8Array(4); let white = 0;
    for (const [x, y] of [[0.1, 0.1], [0.9, 0.12], [0.5, 0.5], [0.15, 0.85], [0.85, 0.9]]) {
      gl.readPixels(Math.floor(W * x), Math.floor(Hh * y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (px[0] > 245 && px[1] > 245 && px[2] > 245) white++;
    }
    wcHits = white === 5 ? wcHits + 1 : 0;
    if (wcHits < 3) return;
    wcHits = 0; wcResets++;
    console.warn('vj: stage went white, resetting', info);
    try { if (window.HS && wcResets <= 3) HS.saveConfig({ vjDiag: { at: new Date().toISOString(), resets: wcResets, info: JSON.parse(JSON.stringify(info, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v))), theme: S.theme, quality: S.quality, W, Hh } }); } catch {}
    A.bass = A.mid = A.treble = A.level = 0; rot = 0; W = 0; // rebuilds the buffers on the next frame
  }
  // ---------------- Spout streaming ----------------
  let ws = null, wsReady = false, pix = null;
  function spoutConnect() {
    hs.call('spoutInfo').then(({ port, token }) => {
      if (!port) return setTimeout(spoutConnect, 1000);
      ws = new WebSocket(`ws://127.0.0.1:${port}/?k=${token}`);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => { wsReady = true; };
      ws.onclose = () => { wsReady = false; setTimeout(spoutConnect, 1000); };
      ws.onerror = () => {};
    }).catch(() => setTimeout(spoutConnect, 1000));
  }
  function spoutSend() {
    // drop a frame rather than queue up if the sender is behind
    if (!wsReady || ws.bufferedAmount > W * Hh * 8) return;
    if (!pix || pix.byteLength !== 8 + W * Hh * 4) { pix = new ArrayBuffer(8 + W * Hh * 4); new Uint32Array(pix, 0, 2).set([W, Hh]); }
    gl.readPixels(0, 0, W, Hh, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(pix, 8));
    ws.send(pix);
  }
  if (SPOUT) {
    spoutConnect();
    const loop = () => {
      const t0 = performance.now();
      frame(t0);
      setTimeout(loop, Math.max(0, 1000 / SPOUT_FPS - (performance.now() - t0)));
    };
    loop();
  } else requestAnimationFrame(frame);
  const wakeVJ = () => { if (HS.inVJ() && !looping) { looping = true; requestAnimationFrame(frame); } }; if (window.HS && !OUT) { HS.onView(wakeVJ); window.addEventListener('hs-crate-section', wakeVJ); }

  function nextTheme() {
    const all = Object.keys(THEMES);
    const favs = (S.favs || []).filter((k) => THEMES[k]);
    const pool = S.autoMode === 'favs' && favs.length ? favs : all;
    if (S.autoMode === 'random' || (S.autoMode === 'favs' && favs.length > 2 && Math.random() < 0.3)) {
      const pick = pool.filter((k) => k !== S.theme);
      return setS({ theme: pick[(Math.random() * pick.length) | 0] || pool[0] });
    }
    const i = pool.indexOf(S.theme);
    setS({ theme: pool[(i + 1) % pool.length] });
  }

  // ---------------- settings ----------------
  let blankState = false;
  function setS(patch, save = true) {
    if (WALL) { if ('speed' in patch) wallBaseSpeed = patch.speed; S = { ...S, ...patch, ...wallOver, speed: wallBaseSpeed * wallMul }; } else S = { ...S, ...patch };
    const name = document.getElementById('vj-theme-name');
    if (name) name.textContent = [S.theme, ...(S.stack || []).filter((k) => k !== S.theme)].map(themeName).join(' + ') + (S.layer2 !== 'none' && S.layer2 !== S.theme ? ` × ${themeName(S.layer2)}` : '');
    if (!OUT) syncControls();
    if (save && window.HS) HS.saveConfig({ vj: S });
    if (!OUT) { // BLANK on / off: tell anyone listening (an easter egg uses it) and light the stage button
      const bn = (Array.isArray(S.off) ? S.off : []).includes('main') && S.layer2 === 'none' && S.hyper === 'none';
      if (bn !== blankState) { blankState = bn; document.getElementById('vj-blank')?.classList.toggle('on', bn); try { window.dispatchEvent(new CustomEvent('hs-vj-blank', { detail: { on: bn } })); } catch {} }
    }
    if (onSetS) onSetS(patch, save);
    if ('source' in patch || 'listen' in patch) lease();
  }
  hs.on('config', (c) => { if (c.vj && OUT) setS(c.vj, false); });
  // CALM: applied once over older saved settings (they had glow/bloom/colour-split maxed, long trails and the BPM clock on)
  const CALM = { calm: 1, beatFx: false, structure: 'audio', auto: false, glow: 0.45, bloom: 0.2, chroma: 0.05, trails: 0.7, zoom: 0.3,
    punch: 0, shake: 0, zoomPunch: 0, datamosh: 0, flash: false, strobe: false, kaleidoFx: false, gpuGlitch: false };
  hs.call('config').then((c) => {
    const saved = c.vj || {}, had = !OUT && !WALL && Object.keys(saved).length > 0, old = had && (saved.calm || 0) < CALM.calm;
    // the SUBASHTON logo is what shows when the VJ opens: settings saved before it was the default get it once,
    // after that the user's own choice (including NONE) is kept
    const logo = had && (saved.logoDef || 0) < DEFAULTS.logoDef
      ? { logoDef: DEFAULTS.logoDef, ...(!saved.img || saved.img === 'none' ? { img: '@logo', off: (Array.isArray(saved.off) ? saved.off : []).filter((x) => x !== 'picture') } : {}) } : {};
    // SENSITIVITY pinned at the slider's bottom (0.2) scales every band to a fifth, so the picture never seems to hear the music: put it back once
    const sens = had && (saved.sensFix || 0) < DEFAULTS.sensFix ? { sensFix: DEFAULTS.sensFix, ...(+saved.sensitivity < 0.5 ? { sensitivity: 1 } : {}) } : {};
    setS({ ...DEFAULTS, ...saved, ...(old ? CALM : {}), ...logo, ...sens }, old || 'logoDef' in logo || 'sensFix' in sens);
    if ('sensitivity' in sens) setTimeout(() => toast('SENSITIVITY WAS ' + saved.sensitivity + ' (THE PICTURE COULD BARELY HEAR THE MUSIC): SET TO 1'), 1500);
  }).catch(() => {});
  // BLANK (button at the top of the stage): a black screen with every layer and effect cleared. Pick any theme to start again.
  const BLANK = { ...CALM, hyper: 'none', layer2: 'none', backdrop: 'none', img: 'none', stack: [], kaleido: 0, mirror: 0, hue: 0,
    gpuGlow: false, cpuSpin: false, cpuComplex: false, breathe: false, off: ['main'] };
  function blankVJ() { setS(BLANK); A.bass = A.mid = A.treble = A.level = 0; toast('BLANK · PICK A THEME TO START'); }
  const blankBtn = !OUT && document.getElementById('vj-blank');
  if (blankBtn) blankBtn.addEventListener('click', blankVJ);
  window.HS_VJ_BLANK = blankVJ;

  // audio capture lease: the laptop only runs the FFT while something is showing it
  const leaseId = SPOUT ? 'spout' : WALL ? `wall-${QS.get('d') || 0}` : OUT ? 'vjout' : hs.remote ? `phone-${Math.random().toString(36).slice(2, 8)}` : 'main';
  function lease() {
    const want = S.listen !== false && ((OUT && !wallPaused && (!WALL || wallReact === 'music')) || (window.HS && (HS.inVJ() || S.reactUi)));
    hs.call('audioLease', leaseId, !!want, S.source).catch(() => {});
  }
  if (WALL) hs.on('wallpaper-pause', (p) => { if (p.id === QS.get('d') && p.paused !== wallPaused) { wallPaused = p.paused; lease(); } });
  // wallpaper window: this screen's own settings (dim, blur, theme, fps...) arrive from HYPERSPACE and apply live
  if (WALL) {
    const NOT_OVER = ['source', 'quality', 'fps', 'favs', 'reactUi', 'auto', 'autoMode', 'autoBeats', 'sensitivity', 'speed'];
    let applyKey = '';
    const wallApply = async (st) => {
      const e = st?.eff?.[WID];
      if (!e) return;
      WALL_FPS = +e.fps || 30;
      if (WALL_Q !== e.quality) { WALL_Q = e.quality; W = 0; }
      const cv = document.getElementById('vj-canvas');
      cv.style.filter = `brightness(${(1 - Math.min(0.9, Math.max(0, +e.dim || 0))).toFixed(2)})${+e.blur > 0 ? ` blur(${+e.blur}px)` : ''}`;
      cv.style.transform = +e.blur > 0 ? 'scale(1.06)' : '';
      cv.style.opacity = String(Math.min(1, Math.max(0.1, +e.opacity || 1)));
      const key = JSON.stringify([e.theme, e.preset, e.palette, e.react, e.speed]);
      if (key === applyKey) return;
      applyKey = key;
      let over = {};
      if (e.preset) {
        let p = null;
        try { p = (JSON.parse(localStorage.getItem('hs-vj-presets') || '[]') || []).find((x) => x && x.name === e.preset); } catch {}
        if (!p) { try { p = ((await hs.call('config')).vjPresets || []).find((x) => x.name === e.preset); } catch {} }
        if (p) over = Object.fromEntries(Object.entries(p.s).filter(([k]) => !NOT_OVER.includes(k)));
      }
      if (e.theme && !e.preset) over.theme = e.theme;
      if (e.palette) over.palette = e.palette;
      wallReact = e.react === 'idle' ? 'idle' : 'music'; // the old BPM CLOCK choice is gone: it now follows the music
      over.structure = wallReact === 'idle' ? 'idle' : 'audio';
      wallOver = over; wallMul = Math.min(3, Math.max(0.1, +e.speed || 1));
      setS({}, false);
      lease();
    };
    hs.on('wallpaper', wallApply);
    hs.call('wallGet').then(wallApply).catch(() => {});
  }
  setInterval(lease, 5000);
  if (window.HS) { HS.onView(lease); window.addEventListener('hs-crate-section', lease); }
  lease();

  if (window.HS) HS.actions.vjNext = () => nextTheme();
  if (OUT) {
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });
    window.addEventListener('beforeunload', () => hs.call('audioLease', leaseId, false));
    return;
  }

  // built-in loop looks (cyan / pink / purple and matrix green). Toned down (2026-11-11): each look is one idea with
  // at most one extra layer, soft glow and no camera shake, punch or datamosh. LOOK STRENGTH, LOOK SPEED and LOOK COLOUR
  // scale these base values, and CHANGE LOOK BY ITSELF rotates through the ticked ones.
  const LOOK_PACK = [
    { name: 'CRYSTAL MERKABA', tip: 'A glass star tetrahedron in 3D with a soft flower-of-life halo', s: { theme: 'merkaba', layer2: 'none', backdrop: 'none', hyper: 'merkaba', hyperMix: 0.8, palette: 'subashton', zoom: 0.15, trails: 0.78, glow: 0.5, chroma: 0.08, bloom: 0.35, kaleido: 0, mirror: 0, speed: 0.6 } },
    { name: 'GYROID CATHEDRAL', tip: 'Drift slowly through a neon lattice', s: { theme: 'flower', layer2: 'none', backdrop: 'none', hyper: 'gyroid', hyperMix: 0.8, palette: 'neon', zoom: 0.1, trails: 0.75, glow: 0.45, chroma: 0.08, bloom: 0.3, kaleido: 0, mirror: 0, speed: 0.6 } },
    { name: 'GLYPH HYPERJUMP', tip: 'Matrix glyph tunnel in real depth', s: { theme: 'sactunnel', layer2: 'none', backdrop: 'none', hyper: 'tunnel', hyperMix: 0.75, palette: 'matrix', zoom: 0.2, trails: 0.8, glow: 0.5, chroma: 0.1, bloom: 0.35, kaleido: 0, mirror: 0, speed: 0.7 } },
    { name: 'NEON TUNNEL', tip: 'Sacred-geometry tunnel in cyan, pink and purple', s: { theme: 'sactunnel', layer2: 'none', backdrop: 'none', hyper: 'none', palette: 'neon', zoom: 0.3, trails: 0.82, glow: 0.55, chroma: 0.1, bloom: 0.3, kaleido: 0, mirror: 0, speed: 0.7 } },
    { name: 'MATRIX VORTEX', tip: 'Green glyph rain spiralling into a vortex', s: { theme: 'matrixvortex', layer2: 'none', backdrop: 'rain', hyper: 'none', palette: 'matrix', zoom: 0.25, trails: 0.82, glow: 0.55, chroma: 0.08, bloom: 0.3, kaleido: 0, mirror: 0, speed: 0.6 } },
    { name: 'MANDALA', tip: 'A slow kaleidoscope of petals', s: { theme: 'kaleidoburst', layer2: 'none', backdrop: 'none', hyper: 'none', palette: 'neon', zoom: 0.15, trails: 0.78, glow: 0.5, chroma: 0.08, bloom: 0.3, kaleido: 0, mirror: 0, speed: 0.6 } },
    { name: 'GLITCH MERKABA', tip: 'Star tetrahedron split into soft RGB ghosts', s: { theme: 'glitchmerk', layer2: 'none', backdrop: 'none', hyper: 'none', palette: 'subashton', zoom: 0.15, trails: 0.78, glow: 0.5, chroma: 0.2, bloom: 0.25, kaleido: 0, mirror: 0, speed: 0.5 } },
    { name: 'TUNNEL × VORTEX', tip: 'Both tunnels layered, the second one faint', s: { theme: 'sactunnel', layer2: 'matrixvortex', layer2Mix: 0.35, layer2Scale: 0.9, backdrop: 'none', hyper: 'none', palette: 'neon', zoom: 0.3, trails: 0.82, glow: 0.55, chroma: 0.1, bloom: 0.35, kaleido: 0, mirror: 0, speed: 0.6 } },
    { name: 'MATRIX MERKABA', tip: 'Green sacred geometry over falling rain', s: { theme: 'merkaba', layer2: 'none', backdrop: 'rain', hyper: 'none', palette: 'matrix', zoom: 0.2, trails: 0.8, glow: 0.55, chroma: 0.08, bloom: 0.3, kaleido: 0, mirror: 0, speed: 0.6 } },
  ];
  const lookInRot = (l) => !Array.isArray(S.lookOn) || S.lookOn.includes(l.name);
  // a look's base values, scaled by LOOK STRENGTH (0..1, 0.5 = as listed), LOOK SPEED and LOOK COLOUR SHIFT
  function lookPatch(l) {
    const b = l.s, m = Math.max(0, Math.min(1, +S.lookAmt || 0)) * 2, cl = (v, lo, hi) => +Math.max(lo, Math.min(hi, v)).toFixed(3);
    return { ...b, stack: [], structure: 'audio', kaleidoFx: false, shake: 0, zoomPunch: 0, datamosh: 0, punch: 0, flash: false, strobe: false,
      glow: cl(b.glow * m, 0, 2), chroma: cl(b.chroma * m, 0, 1.5), bloom: cl(b.bloom * m, 0, 2), zoom: cl(b.zoom * m, 0, 1),
      trails: cl(0.6 + (b.trails - 0.6) * m, 0, 0.95), hyperMix: cl((b.hyperMix || 0.8) * (0.5 + 0.5 * m), 0.1, 1.5),
      layer2Mix: cl((b.layer2Mix || 0.5) * m, 0.1, 1), speed: cl(b.speed * (+S.lookSpeed || 0.6), 0, 3), hue: Math.round(+S.lookHue || 0), lookCur: l.name };
  }
  let lookAt = Date.now(); // when the last look was put on (the rotation timer counts from here)
  function applyLook(l, say = true) {
    if (!l) return;
    lookAt = Date.now();
    setS({ ...lookPatch(l), off: offList().filter((x) => !['main', 'stack', 'layer2', 'backdrop', 'hyper', 'blackout'].includes(x)) });
    if (say) toast(`LOOK · ${l.name}`);
    setRecUi();
  }
  // CHANGE LOOK BY ITSELF: every lookEvery seconds, the next ticked look (only while the VJ is on screen)
  setInterval(() => {
    const every = +S.lookEvery || 0;
    if (!every || rec || !HS.inVJ() || Date.now() - lookAt < every * 1000) return;
    const pool = LOOK_PACK.filter(lookInRot);
    if (!pool.length) return;
    const i = pool.findIndex((l) => l.name === S.lookCur);
    applyLook(pool[(i + 1) % pool.length], false);
  }, 1000);

  // ---------------- control panel ----------------
  // every layer / feature that can be switched off by clicking it again. has() = is anything set up for it; def() = what turning it on does when nothing is
  const LAYER_DEF = [
    { id: 'main', name: 'MAIN THEME', has: () => true, sub: () => themeName(S.theme) },
    { id: 'stack', name: 'STACKED THEMES', has: () => (S.stack || []).filter((k) => k !== S.theme).length > 0, def: () => null, hint: 'SHIFT-CLICK THEMES IN SCENE TO STACK THEM', sub: () => String((S.stack || []).filter((k) => k !== S.theme).length) },
    { id: 'layer2', name: 'LAYER 2', has: () => S.layer2 !== 'none', def: () => ({ layer2: S.theme === 'sactunnel' ? 'matrixvortex' : 'sactunnel' }), sub: () => (S.layer2 === 'none' ? '' : themeName(S.layer2)) },
    { id: 'backdrop', name: 'BACKDROP', has: () => S.backdrop !== 'none', def: () => ({ backdrop: 'rain' }), sub: () => S.backdrop },
    { id: 'hyper', name: '3D SHADER WORLD', has: () => S.hyper !== 'none', def: () => ({ hyper: 'merkaba' }), sub: () => S.hyper },
    { id: 'picture', name: 'PICTURE', has: () => S.img !== 'none', def: () => ({ img: '@logo' }), sub: () => (S.img[0] === '@' ? S.img.slice(1) : S.img) },
    { id: 'kaleido', name: 'KALEIDOSCOPE', has: () => S.kaleido > 0, def: () => ({ kaleido: 6 }), sub: () => String(S.kaleido) },
    { id: 'mirror', name: 'MIRROR', has: () => S.mirror > 0, def: () => ({ mirror: 1 }), sub: () => ['', 'L | R', 'TOP | BOTTOM', 'QUAD'][S.mirror] || '' },
    { id: 'glow', name: 'GLOW', has: () => S.glow > 0, def: () => ({ glow: 0.8 }) },
    { id: 'chroma', name: 'CHROMATIC SPLIT', has: () => S.chroma > 0, def: () => ({ chroma: 0.25 }) },
    { id: 'bloom', name: 'BLOOM', has: () => S.bloom > 0, def: () => ({ bloom: 0.5 }) },
    { id: 'trails', name: 'TRAILS', has: () => S.trails > 0, def: () => ({ trails: 0.86 }) },
  ];
  const CONTROLS = [
    { h: 'ON NOW' }, { type: 'active' },
    { h: 'SPOUT OUT' }, { type: 'spout' },
    { h: 'LIVE WALLPAPER' }, { type: 'wallpaper' },
    { h: 'THEME' }, { type: 'themes' },
    { k: 'stackMix', type: 'range', label: 'STACKED THEMES MIX', min: 0.2, max: 1, step: 0.05 },
    { h: 'LOOP LOOKS' }, { type: 'lookpack' },
    { k: 'lookAmt', type: 'range', label: 'LOOK STRENGTH (glow, colour split, bloom, trails)', min: 0, max: 1, step: 0.05 },
    { k: 'lookSpeed', type: 'range', label: 'LOOK SPEED', min: 0.1, max: 2, step: 0.05 },
    { k: 'lookHue', type: 'range', label: 'LOOK COLOUR SHIFT', min: -180, max: 180, step: 1 },
    { k: 'lookEvery', type: 'seg', label: 'CHANGE LOOK BY ITSELF', options: [[0, 'NEVER'], [30, '30 S'], [60, '1 MIN'], [120, '2 MIN'], [300, '5 MIN']] },
    { h: 'LOOP PRODUCTION' },
    { k: 'clockBpm', type: 'range', label: 'LOOP BPM', min: 70, max: 180, step: 1 },
    { k: 'loopBars', type: 'seg', label: 'LOOP LENGTH (BARS)', options: [[4, '4'], [8, '8'], [16, '16'], [32, '32']] },
    { type: 'looprec' },
    { k: 'bloom', type: 'range', label: 'BLOOM', min: 0, max: 2, step: 0.05 },
    { h: 'SHOW PRESETS' }, { type: 'showpresets' },
    { h: 'PRESETS' }, { type: 'presets' },
    { h: 'AUDIO' }, { k: 'source', type: 'source' },
    { k: 'listen', type: 'check', label: 'listen to the music (off: the visuals ignore the sound and just drift)' },
    { k: 'beatFx', type: 'check', label: 'FOLLOW THE BEAT: move on the real beats of the music that is playing (off: no beat motion at all)' },
    { k: 'sensitivity', type: 'range', label: 'SENSITIVITY', min: 0.2, max: 3, step: 0.05 },
    { k: 'bass', type: 'range', label: 'BASS', min: 0, max: 2, step: 0.05 },
    { k: 'mid', type: 'range', label: 'MID', min: 0, max: 2, step: 0.05 },
    { k: 'treble', type: 'range', label: 'TREBLE', min: 0, max: 2, step: 0.05 },
    { h: 'SHAPE' },
    { k: 'complexity', type: 'range', label: 'COMPLEXITY', min: 1, max: 5, step: 1 },
    { k: 'fold', type: 'range', label: 'SYMMETRY / PETALS', min: 3, max: 16, step: 1 },
    { k: 'scale', type: 'range', label: 'SIZE', min: 0.4, max: 1.6, step: 0.02 },
    { k: 'lineW', type: 'range', label: 'LINE WEIGHT', min: 0.4, max: 3, step: 0.05 },
    { k: 'tilt', type: 'range', label: '3D TILT', min: 0, max: 1, step: 0.01 },
    { h: 'MOTION' },
    { k: 'speed', type: 'range', label: 'ROTATION SPEED', min: 0, max: 3, step: 0.05 },
    { k: 'dir', type: 'seg', label: 'SPIN', options: [['cw', '↻ CLOCKWISE'], ['ccw', '↺ COUNTER'], ['pingpong', '⇄ FLIP EVERY FEW SECONDS']] },
    { k: 'zoom', type: 'range', label: 'TUNNEL PULL', min: 0, max: 1, step: 0.01 },
    { k: 'trails', type: 'range', label: 'TRAILS', min: 0, max: 0.97, step: 0.01 },
    { h: 'COLOUR' }, { type: 'palette' },
    { k: 'hue', type: 'range', label: 'HUE SHIFT', min: -60, max: 60, step: 1 },
    { k: 'breathe', type: 'check', label: 'BREATHE: a slow colour and brightness drift (no music needed, never on the beat)' },
    { k: 'breatheSec', type: 'range', label: 'BREATHE CYCLE (SECONDS)', min: 6, max: 10, step: 1 },
    { k: 'breatheAmt', type: 'range', label: 'BREATHE DEPTH', min: 0.1, max: 1, step: 0.05 },
    { h: 'LOOK' },
    { k: 'glow', type: 'range', label: 'GLOW', min: 0, max: 2, step: 0.05 },
    { k: 'chroma', type: 'range', label: 'CHROMATIC SPLIT', min: 0, max: 1.5, step: 0.05 },
    { k: 'kaleido', type: 'seg', label: 'KALEIDOSCOPE', options: [[0, 'OFF'], [4, '4'], [6, '6'], [8, '8'], [12, '12']] },
    { k: 'mirror', type: 'seg', label: 'MIRROR', options: [[0, 'OFF'], [1, 'L | R'], [2, 'TOP | BOTTOM'], [3, 'QUAD']] },
    { h: 'LAYERS' }, { type: 'layerlist' }, { type: 'layer2' },
    { k: 'layer2Mix', type: 'range', label: 'LAYER 2 MIX', min: 0.1, max: 1, step: 0.05 },
    { k: 'layer2Scale', type: 'range', label: 'LAYER 2 SIZE', min: 0.2, max: 1.6, step: 0.02 },
    { k: 'backdrop', type: 'seg', label: 'BACKDROP', options: [['none', 'NONE'], ['rain', 'MATRIX RAIN'], ['stars', 'STAR WARP'], ['grid', 'GRID'], ['particles', 'PARTICLES']] },
    { k: 'hyper', type: 'seg', label: '3D SHADER WORLD', options: [['none', 'NONE'], ['merkaba', 'CRYSTAL MERKABA'], ['gyroid', 'GYROID CATHEDRAL'], ['tunnel', 'GLYPH TUNNEL'], ['kali', 'KALI FRACTAL'], ['aurora', 'LIQUID AURORA']] },
    { k: 'hyperMix', type: 'range', label: '3D WORLD BRIGHTNESS', min: 0.1, max: 1.5, step: 0.05 },
    { h: 'PICTURES' }, { type: 'images' },
    { k: 'imgMode', type: 'seg', label: 'SHOW IT AS', options: [['center', 'CENTRE'], ['fill', 'FULL SCREEN'], ['ring', 'RING'], ['beat', 'SLIDESHOW']] },
    { k: 'imgSize', type: 'range', label: 'PICTURE SIZE', min: 0.1, max: 1.6, step: 0.02 },
    { k: 'imgMix', type: 'range', label: 'PICTURE MIX', min: 0.05, max: 1, step: 0.05 },
    { k: 'imgPulse', type: 'range', label: 'REACT TO THE MUSIC (0 = still)', min: 0, max: 3, step: 0.1 },
    { k: 'imgSpin', type: 'range', label: 'SPIN', min: -2, max: 2, step: 0.05 },
    { k: 'imgTint', type: 'check', label: 'recolour it to the palette' },
    { h: 'PERFORMANCE' },
    { k: 'quality', type: 'seg', label: 'RENDER QUALITY', options: [['eco', 'ECO'], ['balanced', 'BALANCED'], ['ultra', 'ULTRA']] },
    { k: 'fps', type: 'seg', label: 'FRAME RATE', options: [[30, '30 FPS'], [60, '60 FPS']] },
    { h: 'HARDWARE TIES' },
    { k: 'cpuSpin', type: 'check', label: 'CPU load → rotation speed' },
    { k: 'cpuSpinAmt', type: 'range', label: 'CPU SPIN AMOUNT', min: 0, max: 1.5, step: 0.05 },
    { k: 'cpuComplex', type: 'check', label: 'CPU load → complexity' },
    { k: 'gpuGlow', type: 'check', label: 'GPU temp → glow intensity' },
    { k: 'gpuGlitch', type: 'check', label: 'GPU temp → chromatic glitch' },
    { k: 'gpuAmt', type: 'range', label: 'GPU HEAT AMOUNT', min: 0, max: 1.5, step: 0.05 },
    { h: 'OUTPUT' }, { type: 'output' },
    { k: 'reactUi', type: 'check', label: 'pulse the whole HYPERSPACE UI to the music' },
    { type: 'reset' },
  ];
  const fmt = (c, v) => (c.step >= 1 ? String(Math.round(v)) : Number(v).toFixed(2));
  const box = document.getElementById('vj-controls');
  const ctrlHtml = (c) => {
    if (c.h) return `<h5>${c.h}</h5>`;
    if (c.type === 'themes') return `<div class="dim tiny">shift-click to stack up to 4 more themes in the centre · right-click to ★ favourite</div>` + Object.entries(CATS).map(([cat, label]) =>
      `<div class="tcat">${label}</div><div class="theme-grid vj-tg">${Object.entries(THEMES).filter(([, t]) => t.cat === cat).map(([k, t]) => `<button data-theme="${k}" title="${esc(t.name)}"><i class="vjt-img"></i><span>${t.name}</span></button>`).join('')}</div>`).join('');
    if (c.type === 'palette') return `<div class="pal-grid">${Object.entries(PALETTES).map(([k, p]) => {
      const sw = p.cycle ? 'linear-gradient(90deg,#f05,#fc0,#0f6,#0cf,#a0f)' : p.tri ? `linear-gradient(90deg,hsl(${p.tri[0]},100%,50%) 33%,hsl(${p.tri[1]},100%,55%) 33% 66%,hsl(${p.tri[2]},100%,60%) 66%)` : p.duo ? `linear-gradient(90deg,hsl(${p.duo[0]},100%,50%) 50%,hsl(${p.duo[1]},100%,55%) 50%)` : `hsl(${p.base},${p.sat ?? 100}%,${p.sat === 0 ? 85 : 50}%)`;
      return `<button data-pal="${k}"><i style="background:${sw}"></i>${p.label}</button>`;
    }).join('')}</div>`;
    if (c.type === 'layer2') return `<label>LAYER 2 <em class="dim">a second theme blended over the first</em></label><select id="vj-layer2"><option value="none">— none —</option>${Object.entries(CATS).map(([cat, label]) =>
      `<optgroup label="${label}">${Object.entries(THEMES).filter(([, t]) => t.cat === cat).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('')}</optgroup>`).join('')}</select>`;
    if (c.type === 'images') return '<div class="dim tiny">black backgrounds disappear, so logos on black blend in perfectly. Click a picture again to switch it off. Drop picture files anywhere on the visuals, or paste one (Ctrl+V).</div><div class="seg small" style="margin:6px 0"><button id="vj-imgbtn" title="Pick picture files from your computer">ADD PICTURE</button></div><div class="vj-imgmsg" id="vj-imgmsg"></div><div class="img-grid" id="vj-imgs"></div>';
    if (c.type === 'showpresets') return `<div class="preset-row"><input id="vj-spname" class="rt-input" placeholder="name this show…" spellcheck="false" /><button class="act" id="vj-spsave" title="Save the whole theme stack and every setting">SAVE</button></div><div id="vj-splist" class="vj-plist"></div><div class="dim tiny">click or press 1-9 to recall · right-click to rename or delete</div>`;
    if (c.type === 'lookpack') return `<div class="dim tiny">click a look to put it on · the tick says whether CHANGE LOOK BY ITSELF uses it</div><div class="vj-looks" id="vj-looks">${LOOK_PACK.map((l, i) => `<div class="vj-look"><input type="checkbox" data-lookon="${i}" title="Use this look when the looks change by themselves" /><button class="vj-pchip" data-lpack="${i}" title="${esc(l.tip)}">${esc(l.name)}</button></div>`).join('')}</div>`;
    if (c.type === 'looprec') return `<div class="preset-row"><button class="act" id="vj-rec" title="Plays the BPM clock from bar 1 and saves exactly this many bars as a WebM video (ULTRA quality, 60 fps)">● RECORD LOOP</button></div><div class="dim tiny" id="vj-recstat"></div>`;
    if (c.type === 'presets') return `<div class="preset-row"><input id="vj-pname" class="rt-input" placeholder="name this look…" spellcheck="false" /><button class="act" id="vj-psave">SAVE</button><button class="act" id="vj-random" title="Roll a random look">🎲 RANDOM</button></div><div id="vj-plist" class="vj-plist"></div>`;
    if (c.type === 'wallpaper') return `<div class="sp-top"><label class="switch" title="Put the visualizer behind your desktop icons"><input type="checkbox" id="wp-on" /><span></span></label><div id="wp-status" class="sp-status">off</div></div>
      <label class="check"><input type="checkbox" id="wp-same" /> same wallpaper on all screens (picks up a second screen by itself)</label>
      <div class="tcat">TARGET SCREENS</div>
      <div id="wp-displays" class="wp-displays"></div>
      <div class="tcat">LOOK (ALL SCREENS)</div>
      <div class="wp-row"><span>THEME</span><select id="wp-theme" class="rt-input" data-wk="theme"></select></div>
      <div class="wp-row"><span>SAVED SHOW / LOOK</span><select id="wp-preset" class="rt-input" data-wk="preset"></select></div>
      <div class="wp-row"><span>COLOUR</span><select id="wp-palette" class="rt-input" data-wk="palette"></select></div>
      ${[['dim', 'DIM (keeps icons readable)', 0, 0.9, 0.05], ['blur', 'BLUR', 0, 20, 1], ['opacity', 'OPACITY', 0.2, 1, 0.05], ['speed', 'SPEED', 0.2, 3, 0.1]].map(([k, l, mn, mx, st]) => `<label>${l} <b data-wv="${k}"></b></label><input type="range" class="slider" data-wk="${k}" min="${mn}" max="${mx}" step="${st}" />`).join('')}
      <div class="tcat">REACTS TO</div>
      <div class="seg small" id="wp-react"><button data-v="music" title="Whatever your laptop is playing">MUSIC</button><button data-v="idle" title="Slow breathing, no music, almost no CPU">CALM</button></div>
      <div class="tcat">DRAWING SPEED AND QUALITY</div>
      <div class="sp-grid"><div class="seg small" id="wp-fps"><button data-v="15">15 FPS</button><button data-v="30">30 FPS</button><button data-v="60">60 FPS</button></div>
      <div class="seg small" id="wp-q"><button data-v="eco">ECO</button><button data-v="balanced">BALANCED</button><button data-v="ultra">ULTRA</button></div></div>
      <div class="tcat">SAVE THE BATTERY AND GPU</div>
      <label class="check"><input type="checkbox" id="wp-pause" /> pause while a game or fullscreen app fills the screen</label>
      <label class="check"><input type="checkbox" id="wp-pbat" /> pause on battery</label>
      <label class="check"><input type="checkbox" id="wp-plock" /> pause while locked or asleep</label>
      <label class="check"><input type="checkbox" id="wp-auto" /> start with HYPERSPACE</label>`;
    if (c.type === 'check') return `<label class="check"><input type="checkbox" data-k="${c.k}" /> ${c.label}</label>`;
    if (c.type === 'range') return `<label>${c.label} <b data-v="${c.k}"></b></label><input type="range" class="slider" data-k="${c.k}" min="${c.min}" max="${c.max}" step="${c.step}" />`;
    if (c.type === 'seg') return `<label>${c.label}</label><div class="seg small" data-seg="${c.k}">${c.options.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('')}</div>`;
    if (c.type === 'source') return '<label>LISTEN TO</label><select id="vj-source"><option value="default">laptop output (whatever is playing)</option></select>';
    if (c.type === 'output') return '<label>SEND TO DISPLAY</label><select id="vj-display"></select><div class="seg small" style="margin-top:6px"><button id="vj-send">OPEN OUTPUT</button><button id="vj-close">CLOSE OUTPUT</button></div>';
    if (c.type === 'spout') return `<div class="sp-top"><label class="switch" title="Send these visuals out over Spout"><input type="checkbox" id="sp-on" /><span></span></label><div id="sp-status" class="sp-status">off</div></div>
      <div class="sp-grid"><input id="sp-name" class="rt-input" spellcheck="false" title="The name receivers will list" /><select id="sp-res">
        <option value="1280x720">1280 × 720</option><option value="1920x1080">1920 × 1080</option><option value="2560x1440">2560 × 1440</option><option value="3840x2160">3840 × 2160</option></select></div>
      <div class="sp-grid"><div class="seg small" id="sp-fps"><button data-v="30">30 FPS</button><button data-v="60">60 FPS</button></div>
      <div class="seg small" id="sp-gpu" title="Must match the GPU your receiving app runs on"><button data-v="nvidia">NVIDIA</button><button data-v="integrated">INTEL</button></div></div>
      <div class="seg small" id="sp-when" title="Sending frames is heavy: by default it only runs while Resolume, OBS, MilkDrop, TouchDesigner or another VJ app is open"><button data-v="vjapp">ONLY WHILE A VJ APP IS OPEN</button><button data-v="always">ALWAYS</button></div>
      <div class="dim tiny sp-hint">Resolume: Sources → Spout → <b id="sp-hint-name">HYPERSPACE</b> · OBS: Spout2 Capture · TouchDesigner: Syphon Spout In</div>`;
    if (c.type === 'active') return `<div class="dim tiny">everything that is switched on right now. OFF switches just that one off</div><div class="vja-top"><button class="act" id="vja-calm" title="Keep the theme and the picture; switch every beat, auto and heavy effect off">CALM</button><button class="act" id="vja-alloff" title="Black screen: every layer and effect off. Pick a theme to start again">ALL OFF</button></div><div class="vja-list" id="vj-active"></div>`;
    if (c.type === 'reset') return '<div class="seg small" style="margin-top:12px"><button id="vj-reset">RESET VISUALS SETTINGS</button></div>';
    if (c.type === 'layerlist') return `<div class="dim tiny">click a layer to switch it off, click it again to bring it back</div><div class="vjc-lays" id="vjc-lays">${LAYER_DEF.map((l) => `<button class="vjc-lay" data-lay="${l.id}"><i></i><span>${l.name}</span><em></em></button>`).join('')}</div><div class="seg small" style="margin-top:6px"><button id="vjc-alloff" title="Switch every layer off (one click)">ALL OFF</button><button id="vjc-restore" title="Bring every layer back, including after a blackout">RESTORE</button></div>`;
    return '';
  };

  // ---- categories: only the chosen group of controls is shown, so nothing needs scrolling ----
  const CAT_OF = { 'ON NOW': 'ON', 'SPOUT OUT': 'OUTPUT', 'LIVE WALLPAPER': 'OUTPUT', THEME: 'SCENE', 'LOOP LOOKS': 'SCENE', 'LOOP PRODUCTION': 'LOOP', 'SHOW PRESETS': 'SCENE', PRESETS: 'SCENE',
    AUDIO: 'AUDIO', SHAPE: 'MOTION', MOTION: 'MOTION', COLOUR: 'COLOR', LOOK: 'FX', LAYERS: 'LAYERS', PICTURES: 'PICTURES', PERFORMANCE: 'OUTPUT', 'HARDWARE TIES': 'AUDIO', OUTPUT: 'OUTPUT' };
  const CATS_UI = [['ON', 'ON NOW'], ['SCENE', 'SCENE'], ['COLOR', 'COLOUR'], ['MOTION', 'MOTION'], ['AUDIO', 'AUDIO'], ['LAYERS', 'LAYERS'], ['FX', 'FX'], ['PICTURES', 'PICTURES'], ['LOOP', 'LOOP'], ['OUTPUT', 'OUTPUT']];
  const secs = {};
  let curCat = 'SCENE';
  for (const c of CONTROLS) { if (c.h) curCat = CAT_OF[c.h] || curCat; (secs[curCat] = secs[curCat] || []).push(ctrlHtml(c)); }
  let vjCat = 'SCENE';
  try { vjCat = localStorage.getItem('hs-vj-cat') || 'SCENE'; } catch {}
  if (!secs[vjCat]) vjCat = 'SCENE';
  const LIVE_KNOBS = [['sensitivity', 'SENS', 0.2, 3, 0.05], ['speed', 'SPEED', 0, 3, 0.05], ['glow', 'GLOW', 0, 2, 0.05], ['hue', 'HUE', -60, 60, 1]];
  box.classList.add('vjc');
  box.innerHTML = `<div class="vjc-live" id="vjc-live">
      <div class="vjc-knobs">${LIVE_KNOBS.map(([k, l, mn, mx, st]) => `<div class="vjc-knob"><label>${l} <b data-v="${k}"></b></label><input type="range" class="slider" data-k="${k}" min="${mn}" max="${mx}" step="${st}" /></div>`).join('')}</div>
      <div class="vjc-pads"><button data-pad="blackout" title="Black screen. Press again to come back (B)">BLACKOUT</button><button data-pad="blank" title="Clear everything to a black screen. Pick any theme to start again">BLANK</button><button data-pad="alloff" title="Switch every layer off. Click again to bring them back">ALL OFF</button><button data-pad="breathe" title="BREATHE: a slow colour and brightness drift, about 8 seconds a breath. No music needed">BREATHE</button></div>
    </div>
    <div class="vjc-tabs" id="vjc-tabs">${CATS_UI.map(([k, l], i) => `<button data-cat="${k}" title="Shift+${i + 1}  ( [ and ] step through)">${l}</button>`).join('')}</div>
    <div class="vjc-body" id="vjc-body">${CATS_UI.map(([k]) => `<div class="vjc-sec" data-sec="${k}">${(secs[k] || []).join('')}</div>`).join('')}</div>`;
  function showCat(k) {
    if (!secs[k]) return;
    vjCat = k;
    try { localStorage.setItem('hs-vj-cat', k); } catch {}
    box.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('on', b.dataset.cat === k));
    box.querySelectorAll('[data-sec]').forEach((d) => { d.hidden = d.dataset.sec !== k; });
    const body = document.getElementById('vjc-body'); if (body) body.scrollTop = 0;
    if (k === 'SCENE') setTimeout(() => paintThumbs(), 0); // theme previews are only drawn once SCENE is shown
  }
  const offList = () => (Array.isArray(S.off) ? S.off : []);
  const isOff = (id) => offList().includes(id);
  function toggleLayer(id) {
    const l = LAYER_DEF.find((x) => x.id === id);
    const off = offList();
    if (off.includes(id)) { const patch = { off: off.filter((x) => x !== id) }; if (l && !l.has() && l.def) Object.assign(patch, l.def() || {}); return setS(patch); }
    if (l && !l.has()) { const d = l.def && l.def(); return d ? setS(d) : toast(l.hint || 'NOTHING TO TURN ON'); }
    setS({ off: [...off, id] });
  }
  showCat(vjCat);


  function syncControls() {
    for (const el of box.querySelectorAll('[data-k]')) {
      const k = el.dataset.k;
      if (el.type === 'checkbox') el.checked = !!S[k] && !((k === 'flash' || k === 'strobe') && isOff(k));
      else { el.value = S[k]; const c = CONTROLS.find((x) => x.k === k); box.querySelectorAll(`b[data-v="${k}"]`).forEach((lbl) => { lbl.textContent = fmt(c, S[k]); }); }
    }
    const favs = S.favs || [];
    box.querySelectorAll('[data-theme]').forEach((b) => {
      b.classList.toggle('on', b.dataset.theme === S.theme);
      b.classList.toggle('stacked', b.dataset.theme !== S.theme && (S.stack || []).includes(b.dataset.theme));
      b.classList.toggle('fav', favs.includes(b.dataset.theme));
    });
    box.querySelectorAll('[data-pal]').forEach((b) => b.classList.toggle('on', b.dataset.pal === S.palette));
    box.querySelectorAll('[data-seg]').forEach((seg) => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(S[seg.dataset.seg]))));
    const SEGL = { kaleido: 'kaleido', mirror: 'mirror', backdrop: 'backdrop', hyper: 'hyper' };
    box.querySelectorAll('[data-seg]').forEach((seg) => seg.classList.toggle('layoff', !!SEGL[seg.dataset.seg] && isOff(SEGL[seg.dataset.seg])));
    box.querySelectorAll('[data-lay]').forEach((b) => {
      const l = LAYER_DEF.find((x) => x.id === b.dataset.lay), off = isOff(l.id), has = l.has();
      b.classList.toggle('on', has && !off); b.classList.toggle('off', off); b.classList.toggle('empty', !has && !off);
      b.querySelector('em').textContent = off ? 'OFF' : has ? (l.sub ? l.sub() : 'ON') : 'EMPTY';
    });
    box.querySelectorAll('[data-pad]').forEach((b) => {
      const k = b.dataset.pad;
      b.classList.toggle('on', k === 'blackout' ? isOff('blackout') : k === 'alloff' ? LAYER_DEF.every((l) => isOff(l.id)) : k === 'blank' ? isOff('main') && S.layer2 === 'none' && S.hyper === 'none' : k === 'breathe' ? !!S.breathe : false);
    });
    document.querySelectorAll('#vj-imgs [data-img]').forEach((b) => b.classList.toggle('on', b.dataset.img === S.img));
    const src = document.getElementById('vj-source');
    if (src && [...src.options].some((o) => o.value === S.source)) src.value = S.source;
    const l2 = document.getElementById('vj-layer2');
    if (l2) l2.value = S.layer2;
    box.querySelectorAll('[data-lookon]').forEach((c) => { c.checked = lookInRot(LOOK_PACK[+c.dataset.lookon]); });
    box.querySelectorAll('[data-lpack]').forEach((b) => b.classList.toggle('on', LOOK_PACK[+b.dataset.lpack].name === S.lookCur));
    renderActive();
  }
  box.addEventListener('input', (e) => {
    if (e.target.dataset.lookon != null) { // tick / untick a look for the rotation
      const nm = LOOK_PACK[+e.target.dataset.lookon].name, cur = LOOK_PACK.filter(lookInRot).map((l) => l.name);
      return setS({ lookOn: e.target.checked ? [...new Set([...cur, nm])] : cur.filter((x) => x !== nm) });
    }
    const k = e.target.dataset.k;
    if (!k) return;
    const patch = { [k]: e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value) };
    if ((k === 'flash' || k === 'strobe') && e.target.checked && isOff(k)) patch.off = offList().filter((x) => x !== k); // ticking it again brings the layer back
    setS(patch);
    if (k === 'clockBpm') setRecUi();
    if ((k === 'lookAmt' || k === 'lookSpeed' || k === 'lookHue') && S.lookCur) { const l = LOOK_PACK.find((x) => x.name === S.lookCur); if (l) setS(lookPatch(l)); } // the sliders change the look that is on, live
  });
  box.addEventListener('click', (e) => {
    const ct = e.target.closest('[data-cat]');
    if (ct) return showCat(ct.dataset.cat);
    const lay = e.target.closest('[data-lay]');
    if (lay) return toggleLayer(lay.dataset.lay);
    const pad = e.target.closest('[data-pad]');
    if (pad) return livePad(pad.dataset.pad);
    if (e.target.id === 'vjc-alloff') return allOff(true);
    if (e.target.id === 'vjc-restore') return allOff(false);
    const th = e.target.closest('[data-theme]');
    if (th) {
      const k = th.dataset.theme;
      if (!e.shiftKey) { // click the active theme again = main layer off, again = back on
        if (k === S.theme && ((S.stack || []).length === 0 || isOff('main'))) return toggleLayer('main');
        return setS({ theme: k, stack: [], off: offList().filter((x) => x !== 'main') });
      }
      if (k === S.theme) return;
      const st = (S.stack || []).filter((x) => x !== S.theme);
      if (st.includes(k)) return setS({ stack: st.filter((x) => x !== k) });
      if (st.length >= 4) return toast('UP TO 4 STACKED THEMES (shift-click one to drop it)');
      return setS({ stack: [...st, k] });
    }
    const pal = e.target.closest('[data-pal]');
    if (pal) return setS({ palette: pal.dataset.pal });
    const sg = e.target.closest('[data-seg] button');
    if (sg) {
      const key = sg.parentElement.dataset.seg, v = sg.dataset.v, nv = isNaN(Number(v)) ? v : Number(v);
      const LAY = { kaleido: 'kaleido', mirror: 'mirror', backdrop: 'backdrop', hyper: 'hyper' }[key];
      const isCur = String(S[key]) === v, offOpt = [...sg.parentElement.querySelectorAll('button')].find((b) => ['0', 'off', 'none'].includes(b.dataset.v));
      const cv = (x) => (isNaN(Number(x)) ? x : Number(x));
      if (isCur && LAY && v !== '0' && v !== 'none') return toggleLayer(LAY); // click the active one again = layer off, again = back on
      if (isCur && key === 'structure' && offOpt && offOpt !== sg) { segLast[key] = nv; return setS({ [key]: cv(offOpt.dataset.v) }); }
      if (isCur && offOpt === sg && segLast[key] !== undefined) { const r = segLast[key]; delete segLast[key]; return setS({ [key]: r }); }
      if (LAY && isOff(LAY)) return setS({ [key]: nv, off: offList().filter((x) => x !== LAY) });
      setS({ [key]: nv }); if (sg.parentElement.dataset.seg === 'loopBars') setRecUi(); return; }
    if (e.target.id === 'vj-reset' && confirm('Reset every VISUALS slider? Saved presets stay.')) { setS({ ...DEFAULTS, favs: S.favs || [] }); toast('VISUALS SETTINGS RESET'); }
    if (e.target.id === 'vj-send') hs.call('vjOut', Number(document.getElementById('vj-display').value)).then(() => toast('VISUALS OUTPUT OPEN · ESC CLOSES IT')).catch((er) => toast(er.message, true));
    if (e.target.id === 'vj-close') hs.call('vjOut', null).catch(() => {});
    if (e.target.id === 'vj-random') randomLook();
    if (e.target.id === 'vj-psave') savePreset();
    if (e.target.id === 'vj-rec') recordLoop();
    const lp = e.target.closest('[data-lpack]');
    if (lp) applyLook(LOOK_PACK[+lp.dataset.lpack]);
    const pb = e.target.closest('[data-preset]');
    if (pb) {
      const list = HS.config.vjPresets || [];
      if (e.target.classList.contains('x')) { HS.saveConfig({ vjPresets: list.filter((p) => p.name !== pb.dataset.preset) }).then(renderPresets); return; }
      const p = list.find((x) => x.name === pb.dataset.preset);
      if (p) { setS({ ...p.s }); toast(`LOOK · ${p.name.toUpperCase()}`); }
    }
  });
  const segLast = {};
  function allOff(off) { setS({ off: off ? [...new Set([...offList(), ...LAYER_DEF.map((l) => l.id)])] : [] }); toast(off ? 'ALL LAYERS OFF' : 'LAYERS BACK'); }
  function livePad(k) {
    if (k === 'blackout') return setS({ off: isOff('blackout') ? offList().filter((x) => x !== 'blackout') : [...offList(), 'blackout'] });
    if (k === 'alloff') return allOff(!LAYER_DEF.every((l) => isOff(l.id)));
    if (k === 'blank') return blankVJ();
    if (k === 'breathe') { setS({ breathe: !S.breathe }); return toast(S.breathe ? `BREATHE ON · ${S.breatheSec} S A BREATH` : 'BREATHE OFF'); }
  }
  // ---------------- ON NOW: every feature that is switched on, each with its own OFF button (2026-11-11) ----------------
  const EXT = { sp: null, wp: null, out: false }; // Spout, live wallpaper and output window state (filled in by their own code below)
  const picOn = () => S.img !== 'none' && !isOff('picture');
  const lv = (id) => !isOff(id);
  const imgLabel = (n) => (n === '@logo' ? 'SUBASHTON logo' : n === '@text' ? 'SUBASHTON text' : n === '@photo' ? 'PHOTO FX' : n);
  const FEATS = [
    { g: 'SCREEN', name: 'BLACKOUT', sub: () => 'the screen is black', on: () => isOff('blackout'), off: () => livePad('blackout'), btn: 'END' },
    { g: 'SCREEN', name: 'FULLSCREEN', on: () => !!document.fullscreenElement, off: () => document.exitFullscreen().catch(() => {}) },
    { g: 'LAYERS', name: 'MAIN THEME', sub: () => themeName(S.theme), on: () => lv('main'), off: () => setS({ off: [...offList(), 'main'] }) },
    { g: 'LAYERS', name: 'STACKED THEMES', sub: () => (S.stack || []).filter((k) => k !== S.theme).map(themeName).join(' + '), on: () => lv('stack') && (S.stack || []).filter((k) => k !== S.theme && THEMES[k]).length > 0, off: () => setS({ stack: [] }) },
    { g: 'LAYERS', name: 'LAYER 2', sub: () => themeName(S.layer2), on: () => lv('layer2') && S.layer2 !== 'none' && S.layer2 !== S.theme, off: () => setS({ layer2: 'none' }) },
    { g: 'LAYERS', name: 'BACKDROP', sub: () => S.backdrop, on: () => lv('backdrop') && S.backdrop !== 'none', off: () => setS({ backdrop: 'none' }) },
    { g: 'LAYERS', name: '3D SHADER WORLD', sub: () => S.hyper, on: () => lv('hyper') && S.hyper !== 'none', off: () => setS({ hyper: 'none' }) },
    { g: 'PICTURE', name: 'PICTURE', sub: () => imgLabel(S.img), on: picOn, off: () => setS({ img: 'none' }) },
    { g: 'PICTURE', name: 'PICTURE SLIDESHOW', on: () => picOn() && S.imgMode === 'beat', off: () => setS({ imgMode: 'center' }) },
    { g: 'PICTURE', name: 'PICTURE REACTS TO MUSIC', on: () => picOn() && S.imgPulse > 0, off: () => setS({ imgPulse: 0 }) },
    { g: 'PICTURE', name: 'PICTURE SPIN', on: () => picOn() && S.imgSpin !== 0, off: () => setS({ imgSpin: 0 }) },
    { g: 'PICTURE', name: 'PICTURE RECOLOUR', on: () => picOn() && !!S.imgTint, off: () => setS({ imgTint: false }) },
    { g: 'EFFECTS', name: 'GLOW', on: () => lv('glow') && S.glow > 0, off: () => setS({ glow: 0 }) },
    { g: 'EFFECTS', name: 'COLOUR SPLIT', on: () => lv('chroma') && S.chroma > 0, off: () => setS({ chroma: 0 }) },
    { g: 'EFFECTS', name: 'BLOOM', on: () => lv('bloom') && S.bloom > 0, off: () => setS({ bloom: 0 }) },
    { g: 'EFFECTS', name: 'TRAILS', on: () => lv('trails') && S.trails > 0, off: () => setS({ trails: 0 }) },
    { g: 'EFFECTS', name: 'KALEIDOSCOPE', sub: () => `${S.kaleido} segments`, on: () => lv('kaleido') && S.kaleido > 0, off: () => setS({ kaleido: 0 }) },
    { g: 'EFFECTS', name: 'MIRROR', on: () => lv('mirror') && S.mirror > 0, off: () => setS({ mirror: 0 }) },
    { g: 'EFFECTS', name: 'HUE SHIFT', sub: () => `${S.hue}°`, on: () => !!S.hue, off: () => setS({ hue: 0 }) },
    { g: 'EFFECTS', name: 'BREATHE', sub: () => `${S.breatheSec} s a breath, no music needed`, on: () => !!S.breathe, off: () => setS({ breathe: false }) },
    { g: 'MOTION', name: 'ROTATION', on: () => S.speed > 0, off: () => setS({ speed: 0 }) },
    { g: 'MOTION', name: 'TUNNEL PULL', on: () => S.zoom > 0, off: () => setS({ zoom: 0 }) },
    { g: 'MOTION', name: 'SPIN FLIPS DIRECTION', on: () => S.dir === 'pingpong', off: () => setS({ dir: 'cw' }) },
    { g: 'MUSIC', name: 'LISTENING TO MUSIC', sub: () => (S.source === 'default' ? 'laptop output' : 'chosen input'), on: () => S.listen !== false, off: () => setS({ listen: false }) },
    { g: 'MUSIC', name: 'FOLLOW THE BEAT', sub: () => 'moves on real beats', on: () => !!S.beatFx, off: () => setS({ beatFx: false }) },
    { g: 'MUSIC', name: 'BEAT FLASH', on: () => !!S.flash && lv('flash'), off: () => setS({ flash: false }) },
    { g: 'MUSIC', name: 'STROBE', on: () => !!S.strobe && lv('strobe'), off: () => setS({ strobe: false }) },
    { g: 'MUSIC', name: 'BEAT SIZE PUNCH', on: () => S.punch > 0, off: () => setS({ punch: 0 }) },
    { g: 'MUSIC', name: 'CAMERA SHAKE', on: () => lv('shake') && S.shake > 0, off: () => setS({ shake: 0 }) },
    { g: 'MUSIC', name: 'ZOOM PUNCH ON DROPS', on: () => lv('zoomPunch') && S.zoomPunch > 0, off: () => setS({ zoomPunch: 0 }) },
    { g: 'MUSIC', name: 'DATAMOSH', on: () => lv('datamosh') && S.datamosh > 0, off: () => setS({ datamosh: 0 }) },
    { g: 'MUSIC', name: 'KALEIDOSCOPE ON DROPS', on: () => !!S.kaleidoFx, off: () => setS({ kaleidoFx: false }) },
    { g: 'MUSIC', name: 'WHOLE APP PULSES', on: () => !!S.reactUi, off: () => setS({ reactUi: false }) },
    { g: 'AUTO', name: 'THEME CHANGES BY ITSELF', on: () => !!S.auto, off: () => setS({ auto: false }) },
    { g: 'AUTO', name: 'LOOP LOOKS CHANGE BY THEMSELVES', sub: () => `every ${S.lookEvery >= 60 ? `${S.lookEvery / 60} min` : `${S.lookEvery} s`}`, on: () => S.lookEvery > 0, off: () => setS({ lookEvery: 0 }) },
    { g: 'COMPUTER', name: 'CPU LOAD SPINS IT', on: () => !!S.cpuSpin, off: () => setS({ cpuSpin: false }) },
    { g: 'COMPUTER', name: 'CPU LOAD ADDS DETAIL', on: () => !!S.cpuComplex, off: () => setS({ cpuComplex: false }) },
    { g: 'COMPUTER', name: 'GPU HEAT BRIGHTENS GLOW', on: () => !!S.gpuGlow, off: () => setS({ gpuGlow: false }) },
    { g: 'COMPUTER', name: 'GPU HEAT GLITCHES', on: () => !!S.gpuGlitch, off: () => setS({ gpuGlitch: false }) },
    { g: 'OUTPUTS', name: 'OUTPUT WINDOW', sub: () => 'on another screen', on: () => EXT.out, off: () => hs.call('vjOut', null).catch(() => {}) },
    { g: 'OUTPUTS', name: 'SPOUT', on: () => !!EXT.sp?.enabled, off: () => spSet({ enabled: false }) },
    { g: 'OUTPUTS', name: 'LIVE WALLPAPER', on: () => !!EXT.wp?.enabled, off: () => wpSet({ enabled: false }) },
    { g: 'OUTPUTS', name: 'RECORDING A LOOP', on: () => !!rec, off: () => recordLoop(), btn: 'STOP' },
  ];
  // CALM: keep the main theme and the picture, switch every beat, auto and heavy effect off, soften the rest
  const CALM_NOW = { beatFx: false, flash: false, strobe: false, punch: 0, shake: 0, zoomPunch: 0, datamosh: 0, kaleidoFx: false, auto: false, lookEvery: 0,
    reactUi: false, cpuSpin: false, cpuComplex: false, gpuGlitch: false, stack: [], layer2: 'none', backdrop: 'none', hyper: 'none', kaleido: 0, mirror: 0,
    glow: 0.4, chroma: 0.04, bloom: 0.15, trails: 0.7, zoom: 0.2, speed: 0.6, dir: 'cw', imgMode: 'center', imgSpin: 0 };
  function renderActive() {
    const el = document.getElementById('vj-active');
    if (!el) return;
    const on = FEATS.filter((f) => { try { return f.on(); } catch { return false; } });
    let g = '';
    el.innerHTML = on.length ? on.map((f) => {
      const i = FEATS.indexOf(f), head = f.g !== g ? `<div class="vja-g">${f.g}</div>` : '';
      g = f.g;
      let sub = ''; try { sub = f.sub ? f.sub() : ''; } catch {}
      return `${head}<div class="vja-row"><i></i><span>${esc(f.name)}${sub ? ` <em>${esc(String(sub))}</em>` : ''}</span><button class="vja-off" data-feat="${i}" title="Switch this off">${f.btn || 'OFF'}</button></div>`;
    }).join('') : '<div class="dim tiny">nothing is switched on</div>';
    const tab = box.querySelector('[data-cat="ON"]');
    if (tab) tab.textContent = `ON NOW · ${on.length}`;
  }
  function featOff(i) { const f = FEATS[i]; if (!f) return; try { f.off(); } catch (e) { console.error(e); } toast(`${f.name} OFF`); setTimeout(renderActive, 300); }
  function calmNow() { setS({ ...CALM_NOW, off: offList().filter((x) => x !== 'blackout') }); toast('CALM · ONLY THE THEME AND PICTURE, NO BEAT EFFECTS'); }
  hs.on('vj-out', (d) => { EXT.out = !!d?.open; renderActive(); });
  document.addEventListener('fullscreenchange', () => renderActive());
  box.addEventListener('click', (e) => {
    const f = e.target.closest('[data-feat]');
    if (f) return featOff(+f.dataset.feat);
    if (e.target.id === 'vja-calm') return calmNow();
    if (e.target.id === 'vja-alloff') { blankVJ(); setS({ lookEvery: 0, reactUi: false, flash: false, strobe: false, glow: 0, chroma: 0, bloom: 0, trails: 0, zoom: 0, imgPulse: 0 }); } // CALM brings soft values back
  });
  box.addEventListener('contextmenu', (e) => {
    const th = e.target.closest('[data-theme]');
    if (!th) return;
    e.preventDefault();
    const favs = new Set(S.favs || []);
    favs.has(th.dataset.theme) ? favs.delete(th.dataset.theme) : favs.add(th.dataset.theme);
    setS({ favs: [...favs] });
    toast(`${favs.has(th.dataset.theme) ? '★' : '☆'} ${themeName(th.dataset.theme)}`);
  });
  box.addEventListener('change', (e) => {
    if (e.target.id === 'vj-source') setS({ source: e.target.value });
    if (e.target.id === 'vj-layer2') setS({ layer2: e.target.value });
  });

  // ---------------- theme previews: each theme drawn once into a small picture (2026-11-11) ----------------
  // Cheap on purpose: one still frame per theme and colour palette, cached, painted a few at a time when the computer is idle.
  const thumbCache = new Map();
  const THUMB_F = { t: 4.2, dt: 0.016, rot: 0.5, bass: 0.35, mid: 0.35, treble: 0.3, beat: 0, level: 0.35, complexity: 3,
    spec: Array.from({ length: 48 }, (_, i) => 150 - i * 2), fold: 8, tilt: 0.3, build: 0, drop: 0, beatPh: 0 };
  function themeThumb(k, pal, w = 128, h = 72) {
    const key = `${k}|${pal}|${w}`;
    if (thumbCache.has(key)) return thumbCache.get(key);
    const th = THEMES[k];
    let url = '';
    if (th) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d');
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
      x.globalCompositeOperation = 'lighter'; x.translate(w / 2, h / 2); x.lineJoin = 'round';
      const keep = S;
      S = { ...S, palette: pal, hue: 0, lineW: 0.7 }; // the draw code reads the palette from S
      try { th.draw.call(th, x, Math.min(w, h) * 0.46, { ...THUMB_F, spec: THUMB_F.spec.slice() }); } catch {} finally { S = keep; }
      try { url = c.toDataURL('image/jpeg', 0.82); } catch {}
    }
    thumbCache.set(key, url);
    return url;
  }
  let thumbJob = 0, thumbPal = null;
  function paintThumbs() {
    const sec = box.querySelector('.vjc-sec[data-sec="SCENE"]');
    if (!sec || sec.hidden) return;
    const job = ++thumbJob, pal = S.palette;
    const todo = [...sec.querySelectorAll('[data-theme]')].filter((b) => b.dataset.tp !== pal);
    const idle = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 150 }) : (fn) => setTimeout(fn, 30); // the VJ keeps the page busy, so idle time is given a deadline
    const step = () => {
      if (job !== thumbJob) return; // a newer palette took over
      for (let n = 0; n < 4 && todo.length; n++) {
        const b = todo.shift(), url = themeThumb(b.dataset.theme, pal), i = b.querySelector('.vjt-img');
        if (i && url) i.style.backgroundImage = `url(${url})`;
        b.dataset.tp = pal;
      }
      if (todo.length) idle(step);
    };
    idle(step);
  }

  // ---------------- RECENT LOOKS: the last 5 looks as pads on the top strip (2026-11-11) ----------------
  // A look = the theme and its layers, colours and main effect settings. A new look is noted 1.2 s after it is put on;
  // changing a slider updates the pad of the look that is on. Saved in this window's storage.
  const RECENT_KEY = 'hs-vj-recent', RECENT_N = 5;
  const LOOK_KEYS = ['theme', 'stack', 'layer2', 'layer2Mix', 'layer2Scale', 'backdrop', 'hyper', 'hyperMix', 'palette', 'hue', 'img', 'imgMode', 'imgSize', 'imgMix',
    'kaleido', 'mirror', 'glow', 'chroma', 'bloom', 'trails', 'zoom', 'speed', 'fold', 'complexity', 'lookCur'];
  const SIG_KEYS = ['theme', 'stack', 'layer2', 'backdrop', 'hyper', 'palette', 'img'];
  let recent = [];
  try { const r = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); if (Array.isArray(r)) recent = r.filter((p) => p && p.s && THEMES[p.s.theme]).slice(0, RECENT_N); } catch {}
  const recentSig = (s) => JSON.stringify(SIG_KEYS.map((k) => (Array.isArray(s[k]) ? s[k].filter((x) => x !== s.theme) : s[k] ?? null)));
  const recentName = (s) => {
    const l = LOOK_PACK.find((x) => x.name === s.lookCur);
    if (l && l.s.theme === s.theme && (l.s.hyper || 'none') === (s.hyper || 'none') && (l.s.layer2 || 'none') === (s.layer2 || 'none')) return l.name;
    return themeName(s.theme) + (s.layer2 && s.layer2 !== 'none' && s.layer2 !== s.theme ? ` × ${themeName(s.layer2)}` : '');
  };
  const recentBox = document.createElement('div');
  recentBox.className = 'vj-recent'; recentBox.id = 'vj-recent';
  stage.appendChild(recentBox); // crate-vj.js moves it into the top strip next to BLANK
  function renderRecent() {
    const now = recentSig(S);
    recentBox.innerHTML = Array.from({ length: RECENT_N }, (_, i) => {
      const p = recent[i];
      if (!p) return `<button class="vjr-pad empty" data-recent="${i}" title="Empty: your next look lands here"><i></i><b>${i + 1}</b></button>`;
      const nm = recentName(p.s), url = themeThumb(p.s.theme, p.s.palette || 'matrix', 64, 36);
      return `<button class="vjr-pad${recentSig(p.s) === now && !isOff('main') ? ' on' : ''}" data-recent="${i}" title="Recent look ${i + 1}: ${esc(nm)} · click to bring it back · right-click to forget it"><i${url ? ` style="background-image:url(${url})"` : ''}></i><b>${i + 1}</b><span>${esc(nm)}</span></button>`;
    }).join('');
  }
  const recentStore = () => { try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch {} renderRecent(); };
  function recentNote() {
    if (rec || isOff('main') || isOff('blackout') || !THEMES[S.theme]) return;
    const s = {};
    for (const k of LOOK_KEYS) if (S[k] !== undefined) s[k] = Array.isArray(S[k]) ? [...S[k]] : S[k];
    const sig = recentSig(s), i = recent.findIndex((p) => recentSig(p.s) === sig);
    if (i >= 0) recent[i] = { ...recent[i], s }; // the same look again: keep its place, refresh its settings
    else recent = [{ s, at: Date.now() }, ...recent].slice(0, RECENT_N);
    recentStore();
  }
  function recentRecall(i) {
    const p = recent[i];
    if (!p) return;
    setS({ ...p.s, stack: [...(p.s.stack || [])], off: offList().filter((x) => !['main', 'stack', 'layer2', 'backdrop', 'hyper', 'picture', 'blackout'].includes(x)) });
    toast(`RECENT LOOK ${i + 1} · ${recentName(p.s)}`);
  }
  let recentArmed = false, recentT = 0, lastSig = '';
  const arm = () => { recentArmed = true; }; // only looks the user puts on count, not the settings loading at start-up
  for (const ev of ['pointerdown', 'click', 'keydown']) window.addEventListener(ev, arm, { once: true, capture: true });
  onSetS = (patch, save) => {
    if ('palette' in patch && S.palette !== thumbPal) { thumbPal = S.palette; paintThumbs(); }
    const sig = recentSig(S);
    if (sig !== lastSig) { lastSig = sig; renderRecent(); }
    else recentBox.querySelectorAll('.vjr-pad').forEach((b) => { const p = recent[+b.dataset.recent]; b.classList.toggle('on', !!p && recentSig(p.s) === sig && !isOff('main')); });
    if (!save || !recentArmed || rec) return;
    clearTimeout(recentT); recentT = setTimeout(recentNote, 1200);
  };
  recentBox.addEventListener('click', (e) => { const b = e.target.closest('[data-recent]'); if (b) recentRecall(+b.dataset.recent); });
  recentBox.addEventListener('contextmenu', (e) => {
    const b = e.target.closest('[data-recent]'); if (!b || !recent[+b.dataset.recent]) return;
    e.preventDefault(); recent.splice(+b.dataset.recent, 1); recentStore(); toast('RECENT LOOK FORGOTTEN');
  });
  renderRecent();
  thumbPal = S.palette; paintThumbs();

  // ---------------- pictures ----------------
  function renderImgs() {
    const box = document.getElementById('vj-imgs');
    if (!box) return;
    box.innerHTML = `<button class="img-tile none${S.img === 'none' ? ' on' : ''}" data-img="none">NONE</button>` +
      imgList.map((n) => `<button class="img-tile${S.img === n ? ' on' : ''}" data-img="${esc(n)}" title="${n === '@logo' ? 'SUBASHTON logo' : n === '@text' ? 'SUBASHTON text logo' : n === '@photo' ? 'PHOTO FX result' : esc(n)}${imgErr.has(n) ? ' · COULD NOT READ: ' + esc(imgErr.get(n)) : ''}" style="background-image:url('${imgUrl(n)}')">${imgErr.has(n) ? '<span class="imgerr">CANNOT READ</span>' : ''}${n[0] === '@' ? '' : '<span class="x" title="Remove">✕</span>'}</button>`).join('') +
      '<button class="img-tile add" id="vj-imgadd" title="Add pictures">＋</button>';
  }
  // bring files in: picker, drag-and-drop, paste. The page reads the bytes itself (it cannot see file paths) and the app saves a copy.
  const IMG_OK = /\.(png|jpe?g|jfif|webp|gif|bmp|avif|svg|ico)$/i;
  async function addPictureFiles(files) {
    files = [...files].filter(Boolean);
    if (!files.length) return;
    const added = [], bad = [];
    for (const f of files) {
      try {
        if (!f.size) { bad.push(`${f.name || 'picture'}: the file is empty (0 bytes)`); continue; }
        if (f.type && !/^image\//.test(f.type) && !IMG_OK.test(f.name || '')) { bad.push(`${f.name}: this is not a picture file`); continue; }
        const r = await hs.call('vjImageAddData', f.name || `pasted ${new Date().toLocaleTimeString()}.png`, new Uint8Array(await f.arrayBuffer()));
        if (r && r.name) added.push(r.name); else bad.push(`${f.name || 'picture'}: ${(r && r.error) || 'could not be saved'}`);
      } catch (e) { bad.push(`${f.name || 'picture'}: ${e.message || e}`); }
    }
    for (const n of added) { imgErr.delete(n); IMGS.delete(n); }
    await new Promise((res) => { loadImgList(); setTimeout(res, 150); });
    if (added.length) {
      setS({ img: added[added.length - 1], off: offList().filter((x) => x !== 'picture') });
      showCat('PICTURES');
    }
    const msg = [added.length ? `added ${added.length} picture${added.length > 1 ? 's' : ''}` : '', ...bad.map((b) => `could not read ${b}`)].filter(Boolean).join(' · ');
    imgMsg(bad.length ? msg : '');
    say((added.length ? `PICTURE ADDED · ${added[added.length - 1]}` : bad[0] ? `COULD NOT READ ${bad[0]}` : '').toUpperCase().slice(0, 150), !added.length);
    renderImgs();
  }
  window.HS_VJ_ADD_FILES = addPictureFiles;
  window.HS_VJ_SET = (patch) => setS(patch, false); // dev checks: apply a settings patch without saving it
  const imgInput = document.createElement('input');
  imgInput.type = 'file'; imgInput.multiple = true; imgInput.accept = 'image/*,.png,.jpg,.jpeg,.jfif,.webp,.gif,.bmp,.avif,.svg,.ico'; imgInput.style.display = 'none';
  imgInput.addEventListener('change', () => { const f = [...imgInput.files]; imgInput.value = ''; addPictureFiles(f); });
  document.body.appendChild(imgInput);
  document.getElementById('vj-controls').addEventListener('click', (e) => { if (e.target.closest('#vj-imgbtn')) imgInput.click(); });
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  document.addEventListener('dragover', (e) => { if (!HS.inVJ() || !hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; document.getElementById('vj-imgs')?.classList.add('dragover'); });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.getElementById('vj-imgs')?.classList.remove('dragover'); });
  document.addEventListener('drop', (e) => {
    document.getElementById('vj-imgs')?.classList.remove('dragover');
    if (!HS.inVJ() || !hasFiles(e)) return;
    e.preventDefault();
    addPictureFiles(e.dataTransfer.files);
  });
  document.addEventListener('paste', (e) => {
    if (!HS.inVJ() || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable) return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => /^image\//.test(f.type));
    if (files.length) { e.preventDefault(); addPictureFiles(files); }
  });
  document.getElementById('vj-imgs')?.addEventListener('click', async (e) => {
    if (e.target.closest('#vj-imgadd')) { imgInput.click(); return; }
    const t = e.target.closest('[data-img]');
    if (!t) return;
    if (e.target.classList.contains('x')) { if (S.img === t.dataset.img) setS({ img: 'none' }); imgErr.delete(t.dataset.img); await hs.call('vjImageRemove', t.dataset.img); return; }
    if (t.dataset.img === S.img) { setS({ img: 'none' }); renderImgs(); return; } // click the active picture again = picture off
    setS({ img: t.dataset.img, off: offList().filter((x) => x !== 'picture') });
    renderImgs();
  });
  renderImgs();

  // ---------------- looks: presets + dice ----------------
  // a look is everything visual; audio source, quality and favourites stay as they are
  const NOT_LOOK = ['off', 'source', 'quality', 'fps', 'favs', 'reactUi', 'auto', 'autoMode', 'autoBeats', 'sensitivity', 'listen', 'lookOn', 'lookAmt', 'lookSpeed', 'lookHue', 'lookEvery', 'lookCur', 'logoDef', 'calm'];
  const look = () => Object.fromEntries(Object.entries(S).filter(([k]) => !NOT_LOOK.includes(k)));
  function renderPresets() {
    const list = HS.config.vjPresets || [];
    document.getElementById('vj-plist').innerHTML = list.length
      ? list.map((p) => `<button class="vj-pchip" data-preset="${esc(p.name)}" title="${esc(themeName(p.s.theme))}">${esc(p.name)}<span class="x" title="Delete">✕</span></button>`).join('')
      : '<span class="dim tiny">no saved looks yet</span>';
  }
  function savePreset() {
    const inp = document.getElementById('vj-pname');
    const name = inp.value.trim() || `${themeName(S.theme)} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const list = (HS.config.vjPresets || []).filter((p) => p.name !== name);
    HS.saveConfig({ vjPresets: [...list, { name, s: look() }] }).then(renderPresets);
    inp.value = '';
    toast(`LOOK SAVED · ${name.toUpperCase()}`);
  }
  function randomLook() {
    const pick = (a) => a[(Math.random() * a.length) | 0];
    const keys = Object.keys(THEMES);
    const r = (a, b, d = 2) => +(a + Math.random() * (b - a)).toFixed(d);
    setS({
      theme: pick(keys), stack: [], palette: Math.random() < 0.45 ? 'matrix' : pick(Object.keys(PALETTES)),
      complexity: 1 + ((Math.random() * 5) | 0), fold: 5 + ((Math.random() * 8) | 0), scale: r(0.75, 1.15), lineW: r(0.8, 1.7), tilt: r(0, 1),
      speed: r(0.4, 1.8), dir: pick(['cw', 'ccw', 'pingpong']), punch: r(0.5, 3, 1), zoom: r(0, 0.7), trails: r(0.72, 0.94),
      glow: r(0.6, 1.4), chroma: r(0, 0.6), kaleido: pick([0, 0, 0, 6, 8]), mirror: pick([0, 0, 0, 1, 3]), hue: Math.round(r(-25, 25)),
      layer2: Math.random() < 0.5 ? 'none' : pick(keys), layer2Mix: r(0.3, 0.7), layer2Scale: r(0.4, 0.95),
      backdrop: pick(['none', 'none', 'rain', 'stars', 'grid', 'particles']),
    });
    toast(`🎲 ${document.getElementById('vj-theme-name').textContent}`);
  }
  HS.actions.vjRandom = randomLook;
  hs.on('config', () => renderPresets());
  renderPresets();

  // ---------------- show presets: the whole theme stack + every parameter, recalled with one click or keys 1-9 ----------------
  const SP_KEY = 'hs-vj-presets', SP_SKIP = ['off', 'source', 'quality', 'fps', 'favs', 'listen', 'lookOn', 'lookAmt', 'lookSpeed', 'lookHue', 'lookEvery', 'lookCur', 'logoDef', 'calm'];
  let spRename = -1;
  const spLoad = () => { try { const l = JSON.parse(localStorage.getItem(SP_KEY) || '[]'); return Array.isArray(l) ? l.filter((p) => p && p.name && p.s) : []; } catch { return []; } };
  const spStore = (l) => { try { localStorage.setItem(SP_KEY, JSON.stringify(l)); } catch {} renderShowPresets(); };
  function renderShowPresets() {
    const box = document.getElementById('vj-splist');
    if (!box) return;
    const l = spLoad();
    box.innerHTML = l.length ? l.map((p, i) => spRename === i
      ? `<input class="rt-input vj-sprn" data-i="${i}" value="${esc(p.name)}" spellcheck="false" />`
      : `<button class="vj-pchip" data-sp="${i}" title="${esc([p.s.theme, ...(p.s.stack || [])].map(themeName).join(' + '))}">${i < 9 ? `<b>${i + 1}</b>` : ''}${esc(p.name)}</button>`).join('')
      : '<span class="dim tiny">no saved shows yet</span>';
    const rn = box.querySelector('.vj-sprn'); if (rn) { rn.focus(); rn.select(); }
  }
  function recallShow(i) {
    const p = spLoad()[i];
    if (!p) return;
    setS({ ...p.s });
    toast(`SHOW · ${p.name.toUpperCase()}`);
  }
  HS.actions.vjRecall = recallShow;
  document.getElementById('vj-controls').addEventListener('click', (e) => {
    if (e.target.id === 'vj-spsave') {
      const inp = document.getElementById('vj-spname');
      const name = inp.value.trim() || `${themeName(S.theme)}${(S.stack || []).length ? ' +' + S.stack.length : ''} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      const s = Object.fromEntries(Object.entries(S).filter(([k]) => !SP_SKIP.includes(k)));
      spStore([...spLoad().filter((p) => p.name !== name), { name, s }]);
      inp.value = ''; toast(`SHOW SAVED · ${name.toUpperCase()}`);
      return;
    }
    const c = e.target.closest('[data-sp]');
    if (c) recallShow(+c.dataset.sp);
  });
  document.getElementById('vj-controls').addEventListener('contextmenu', (e) => {
    const c = e.target.closest('[data-sp]');
    if (!c || !window.hsMenu) return;
    e.preventDefault();
    const i = +c.dataset.sp, p = spLoad()[i];
    window.hsMenu(e, [
      { label: 'Recall', run: () => recallShow(i) },
      { label: 'Rename', run: () => { spRename = i; renderShowPresets(); } },
      { label: 'Overwrite with the current look', run: () => { const l = spLoad(); l[i] = { name: p.name, s: Object.fromEntries(Object.entries(S).filter(([k]) => !SP_SKIP.includes(k))) }; spStore(l); toast('SHOW UPDATED'); } },
      '-',
      { label: 'Delete', danger: true, run: () => spStore(spLoad().filter((_, k) => k !== i)) },
    ], p.name);
  });
  const spCommit = (inp, ok) => {
    const l = spLoad(), i = +inp.dataset.i, nm = inp.value.trim();
    spRename = -1;
    if (ok && nm && l[i]) { l[i].name = nm; spStore(l); } else renderShowPresets();
  };
  document.getElementById('vj-controls').addEventListener('keydown', (e) => {
    if (!e.target.classList?.contains('vj-sprn')) return;
    e.stopPropagation();
    if (e.key === 'Enter') spCommit(e.target, true); else if (e.key === 'Escape') spCommit(e.target, false);
  });
  document.getElementById('vj-controls').addEventListener('focusout', (e) => { if (e.target.classList?.contains('vj-sprn') && spRename >= 0) spCommit(e.target, true); });
  window.addEventListener('keydown', (e) => {
    if (!HS.inVJ() || e.ctrlKey || e.altKey || e.metaKey || !/^[1-9]$/.test(e.key) || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) || e.target.isContentEditable) return;
    recallShow(+e.key - 1);
  });
  renderShowPresets();

  // ---------------- live wallpaper ----------------
  let wp = null, wpSig = '';
  const wpOpen = {};
  const WP_PRESETS = () => [...spLoad().map((p) => p.name), ...(HS.config.vjPresets || []).map((p) => p.name)].filter((n, i, a) => a.indexOf(n) === i);
  const wpOpts = (items, cur, blank) => `<option value=""${cur ? '' : ' selected'}>${blank}</option>` + items.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const WP_THEMES = () => Object.entries(THEMES).map(([k, t]) => [k, t.name]);
  const WP_PALS = () => Object.entries(PALETTES).map(([k, p]) => [k, p.label]);
  function wpScreenCard(d, st) {
    const id = String(d.id), per = st.per?.[id] || {}, eff = st.eff?.[id] || {}, same = st.sameOnAll !== false, on = st.targets.includes(id);
    const live = (st.liveIds || []).includes(id);
    const seg = (k, vals) => `<div class="seg small" data-pid="${id}" data-pk="${k}">${vals.map(([v, l]) => `<button data-v="${v}" class="${String(per[k] ?? '') === String(v) ? 'on' : ''}">${l}</button>`).join('')}<button data-v="" class="${per[k] == null ? 'on' : ''}" title="use the shared setting">SHARED</button></div>`;
    const n = Object.keys(per).length;
    return `<div class="wp-screen${on ? ' on' : ''}">
      <label class="check"><input type="checkbox" data-wd="${id}"${on ? ' checked' : ''}${same ? ' disabled' : ''} /> <b>${esc(d.name)}</b> · ${d.width}×${d.height}${d.scale > 1 ? ` @${Math.round(d.scale * 100)}%` : ''}${d.hz ? ` · ${d.hz} Hz` : ''}${d.primary ? ' · <span class="wp-tag">PRIMARY</span>' : ''}${d.internal ? ' · LAPTOP' : ''}</label>
      <div class="wp-prev">${live ? `<img data-prev="${id}" alt="" />` : `<span class="dim tiny">${on && st.enabled ? 'starting…' : 'the preview shows while the wallpaper is on'}</span>`}</div>
      <button class="act" data-wopen="${id}">${wpOpen[id] ? '▾' : '▸'} THIS SCREEN'S OWN LOOK${n ? ` (${n} changed)` : ''}</button>
      ${wpOpen[id] ? `<div class="wp-own">
        <div class="wp-row"><span>THEME</span><select class="rt-input" data-pid="${id}" data-pk="theme">${wpOpts(WP_THEMES(), per.theme, 'shared')}</select></div>
        <div class="wp-row"><span>SHOW / LOOK</span><select class="rt-input" data-pid="${id}" data-pk="preset">${wpOpts(WP_PRESETS().map((x) => [x, x]), per.preset, 'shared')}</select></div>
        <div class="wp-row"><span>COLOUR</span><select class="rt-input" data-pid="${id}" data-pk="palette">${wpOpts(WP_PALS(), per.palette, 'shared')}</select></div>
        <label>DIM <b>${per.dim ?? eff.dim ?? 0}</b></label><input type="range" class="slider" data-pid="${id}" data-pk="dim" min="0" max="0.9" step="0.05" value="${per.dim ?? eff.dim ?? 0}" />
        <label>SPEED <b>${per.speed ?? eff.speed ?? 1}</b></label><input type="range" class="slider" data-pid="${id}" data-pk="speed" min="0.2" max="3" step="0.1" value="${per.speed ?? eff.speed ?? 1}" />
        <div class="dim tiny">FPS</div>${seg('fps', [[15, '15'], [30, '30'], [60, '60']])}
        <div class="dim tiny">QUALITY</div>${seg('quality', [['eco', 'ECO'], ['balanced', 'BAL'], ['ultra', 'ULTRA']])}
        <div class="dim tiny">REACTS TO</div>${seg('react', [['music', 'MUSIC'], ['idle', 'CALM']])}
      </div>` : ''}</div>`;
  }
  const wpNum = (k, v) => (k === 'blur' ? `${v}px` : (+v).toFixed(2).replace(/0$/, ''));
  function renderWall(st) {
    wp = st; EXT.wp = st; renderActive();
    const act = document.activeElement;
    $('#wp-on').checked = !!st.enabled;
    $('#wp-same').checked = st.sameOnAll !== false;
    $('#wp-pause').checked = st.pauseCovered !== false;
    $('#wp-pbat').checked = st.pauseBattery !== false;
    $('#wp-plock').checked = st.pauseLocked !== false;
    $('#wp-auto').checked = st.autostart !== false;
    $$('#wp-fps button').forEach((b) => b.classList.toggle('on', +b.dataset.v === st.fps));
    $$('#wp-q button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.quality));
    $$('#wp-react button').forEach((b) => b.classList.toggle('on', b.dataset.v === (st.react === 'idle' ? 'idle' : 'music')));
    const sel = (id, items, cur, blank) => { const el = $(id); if (el !== act) el.innerHTML = wpOpts(items, cur, blank); };
    sel('#wp-theme', WP_THEMES(), st.theme, 'same as the main visuals');
    sel('#wp-preset', WP_PRESETS().map((x) => [x, x]), st.preset, 'none');
    sel('#wp-palette', WP_PALS(), st.palette, 'same as the main visuals');
    for (const k of ['dim', 'blur', 'opacity', 'speed']) {
      const r = $(`[data-wk="${k}"]`);
      if (r !== act) r.value = st[k];
      $(`[data-wv="${k}"]`).textContent = wpNum(k, st[k]);
    }
    const box = $('#wp-displays');
    const sig = JSON.stringify([st.displays, st.targets, st.per, st.sameOnAll, st.liveIds, st.enabled, wpOpen]);
    if (sig !== wpSig && !(act && box.contains(act) && act.matches('input[type=range], select'))) {
      wpSig = sig;
      box.innerHTML = (st.displays || []).map((d) => wpScreenCard(d, st)).join('');
    }
    const el = $('#wp-status');
    el.classList.toggle('live', !!st.live);
    el.classList.toggle('bad', !!st.error);
    el.textContent = st.error ? `⚠ ${st.error}` : st.live ? `● ON THE DESKTOP · ${st.live} screen${st.live > 1 ? 's' : ''}${st.paused ? ` · paused (${(st.pausedBy || []).join(', ') || 'covered'})` : ''}` : st.enabled ? 'starting…' : 'off · beats behind your desktop icons';
  }
  const wpSet = (patch) => hs.call('wallSet', patch).then((s) => {
    renderWall(s);
    if (s.restartHint) setTimeout(() => toast('IF THE WALLPAPER EVER FREEZES, RESTART HYPERSPACE ONCE'), 2800);
  }).catch((e) => toast(e.message, true));
  const wpPer = (id, k, v) => {
    const per = JSON.parse(JSON.stringify(wp.per || {}));
    per[id] = { ...(per[id] || {}) };
    if (v === '' || v == null) delete per[id][k]; else per[id][k] = v;
    return per;
  };
  $('#wp-on').addEventListener('change', (e) => { wpSet({ enabled: e.target.checked }); toast(e.target.checked ? 'LIVE WALLPAPER ON · PEEK AT YOUR DESKTOP' : 'WALLPAPER BACK TO NORMAL'); });
  for (const [id, k] of [['same', 'sameOnAll'], ['pause', 'pauseCovered'], ['pbat', 'pauseBattery'], ['plock', 'pauseLocked'], ['auto', 'autostart']]) $(`#wp-${id}`).addEventListener('change', (e) => wpSet({ [k]: e.target.checked }));
  $('#wp-fps').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) wpSet({ fps: +b.dataset.v }); });
  $('#wp-q').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) wpSet({ quality: b.dataset.v }); });
  $('#wp-react').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) wpSet({ react: b.dataset.v }); });
  for (const k of ['theme', 'preset', 'palette']) $(`[data-wk="${k}"]`).addEventListener('change', (e) => wpSet({ [k]: e.target.value }));
  for (const k of ['dim', 'blur', 'opacity', 'speed']) {
    const r = $(`[data-wk="${k}"]`);
    r.addEventListener('input', () => { $(`[data-wv="${k}"]`).textContent = wpNum(k, r.value); });
    r.addEventListener('change', () => wpSet({ [k]: +r.value }));
  }
  const wpBox = $('#wp-displays');
  wpBox.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.wd) {
      const ids = $$('#wp-displays [data-wd]').filter((x) => x.checked).map((x) => x.dataset.wd);
      if (!ids.length) { toast('PICK AT LEAST ONE SCREEN', true); wpSig = ''; renderWall(wp); return; }
      wpSet({ screens: ids });
    } else if (t.dataset.pk) wpSet({ per: wpPer(t.dataset.pid, t.dataset.pk, t.type === 'range' ? +t.value : t.value) });
  });
  wpBox.addEventListener('click', (e) => {
    const o = e.target.closest('[data-wopen]');
    if (o) { wpOpen[o.dataset.wopen] = !wpOpen[o.dataset.wopen]; wpSig = ''; renderWall(wp); return; }
    const b = e.target.closest('.seg[data-pk] button');
    if (b) { const g = b.parentElement; wpSet({ per: wpPer(g.dataset.pid, g.dataset.pk, g.dataset.pk === 'fps' && b.dataset.v ? +b.dataset.v : b.dataset.v) }); }
  });
  // live preview: a small snapshot of each screen's real wallpaper window, only while the VJ page is showing
  setInterval(() => {
    if (!wp || !wp.liveIds?.length || document.hidden || !HS.inVJ()) return;
    for (const id of wp.liveIds) hs.call('wallPreview', id).then((u) => { const im = $(`img[data-prev="${id}"]`); if (u && im) im.src = u; }).catch(() => {});
  }, 1500);
  hs.on('wallpaper', renderWall);
  hs.call('wallGet').then(renderWall).catch(() => {});
  HS.actions.wallToggle = () => { const on = !wp?.enabled; wpSet({ enabled: on }); toast(on ? 'LIVE WALLPAPER ON' : 'LIVE WALLPAPER OFF'); };

  // Spout controls
  let sp = null;
  function renderSpout(st) {
    sp = st; EXT.sp = st; renderActive();
    $('#sp-on').checked = !!st.enabled;
    if (document.activeElement !== $('#sp-name')) $('#sp-name').value = st.name;
    $('#sp-hint-name').textContent = st.name;
    $('#sp-res').value = `${st.width}x${st.height}`;
    $$('#sp-fps button').forEach((b) => b.classList.toggle('on', +b.dataset.v === st.fps));
    $$('#sp-gpu button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.gpu));
    $$('#sp-when button').forEach((b) => b.classList.toggle('on', b.dataset.v === (st.when || 'vjapp')));
    const live = st.running && st.fps > 0;
    const el = $('#sp-status');
    el.classList.toggle('live', live);
    el.classList.toggle('bad', !!st.error);
    el.textContent = st.error ? `⚠ ${st.error}` : live ? `● LIVE · ${st.size} @ ${st.fps} fps · ${(st.adapter || '').replace(/NVIDIA GeForce |Intel\(R\) /, '')}`
      : st.waiting && st.calmed ? '◌ ready · "always" waits for a VJ app while LOOKS LEVEL is NORMAL or LITE (saves the laptop); EXTRA sends nonstop'
      : st.waiting ? '◌ ready · starts when Resolume, OBS, MilkDrop or another VJ app opens' : st.enabled ? 'starting…' : 'off · flip on to feed Resolume, MilkDrop, OBS';
    $('#vj-spout').classList.toggle('hidden', !live);
  }
  const spSet = (patch) => hs.call('spoutSet', patch).then(renderSpout).catch((e) => toast(e.message, true));
  $('#sp-on').addEventListener('change', (e) => { spSet({ enabled: e.target.checked }); toast(e.target.checked ? `SPOUT ON · LOOK FOR "${sp?.name || 'HYPERSPACE'}"` : 'SPOUT OFF'); });
  $('#sp-name').addEventListener('change', (e) => spSet({ name: e.target.value }));
  $('#sp-res').addEventListener('change', (e) => { const [w, h] = e.target.value.split('x').map(Number); spSet({ width: w, height: h }); });
  $('#sp-fps').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) spSet({ fps: +b.dataset.v }); });
  $('#sp-gpu').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) spSet({ gpu: b.dataset.v }); });
  $('#sp-when').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) spSet({ when: b.dataset.v }); });
  hs.on('spout', renderSpout);
  hs.call('spoutGet').then(renderSpout).catch(() => {});
  HS.actions.spoutToggle = () => { const on = !sp?.enabled; spSet({ enabled: on }); toast(on ? 'SPOUT ON' : 'SPOUT OFF'); };

  async function loadSources() {
    try {
      const d = await coreCall('audio.devices');
      const sel = document.getElementById('vj-source');
      sel.innerHTML = '<option value="default">laptop output (whatever is playing)</option>' +
        d.outputs.map((o) => `<option value="render:${o.id}">output · ${esc(o.name)}</option>`).join('') +
        d.inputs.map((o) => `<option value="capture:${o.id}">input · ${esc(o.name)}</option>`).join('');
      syncControls();
    } catch {}
    try {
      const ds = await hs.call('vjDisplays');
      document.getElementById('vj-display').innerHTML = ds.map((d) => `<option value="${d.id}"${d.primary ? '' : ' selected'}>${esc(d.label)}</option>`).join('');
    } catch {
      document.getElementById('vj-display').innerHTML = '<option>only on the laptop</option>';
    }
  }
  HS.onView(() => { if (HS.inVJ()) loadSources(); }); window.addEventListener('hs-crate-section', () => { if (HS.inVJ()) loadSources(); });
  hs.on('core', (s) => { if (s.state === 'online' && HS.inVJ()) loadSources(); });

  document.getElementById('vj-fs').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen(); else stage.requestFullscreen().catch(() => {});
  });
  window.addEventListener('keydown', (e) => {
    if (!HS.inVJ() || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.target.isContentEditable) return;
    const dg = /^Digit([1-9])$/.exec(e.code || '');
    if (e.shiftKey && dg && CATS_UI[+dg[1] - 1]) { e.preventDefault(); showCat(CATS_UI[+dg[1] - 1][0]); return; } // Shift+1..9: jump to a category
    if (e.key === '[' || e.key === ']') { const i = CATS_UI.findIndex(([k]) => k === vjCat); showCat(CATS_UI[(i + (e.key === ']' ? 1 : CATS_UI.length - 1)) % CATS_UI.length][0]); return; }
    if (e.key === 'b' || e.key === 'B') { livePad('blackout'); return; }
    if (e.key === 'f' || e.key === 'F') document.getElementById('vj-fs').click();
    if (e.key === ' ') { e.preventDefault(); nextTheme(); }
  });
  setRecUi();
  // ---------- HEARING STATUS (2026-12-07): what the visuals are really hearing, never a guess ----------
  // The live level comes with every 'audio' event from HyperCore (lv = raw loudness before auto-gain, dev = the device it
  // listens to, err = a capture error, fb = the chosen device is missing so the default output is used). The sound helper's
  // own state (offline, failed, no lease) comes from the audioStatus call every 2 seconds while VISUALS shows.
  const HEAR = { at: 0, lv: 0, loud: 0, dev: '', err: '', fb: false, st: null, since: performance.now(), shown: 0 };
  hs.on('audio', (d) => {
    const now = performance.now(), b3 = Number(d.b && d.b[3]) || 0, lv = d.lv !== undefined ? Number(d.lv) || 0 : (d.silent || b3 < 0.02 ? 0 : 0.01 + b3 * 0.1); // (an older sound helper sends no raw level: use the analysed loudness instead)
    HEAR.at = now; HEAR.lv = Math.max(lv, HEAR.lv * 0.85);
    if (lv > 0.0007) HEAR.loud = now; // about -63 dB: anything quieter is silence
    HEAR.dev = d.dev || HEAR.dev; HEAR.err = d.err || ''; HEAR.fb = !!d.fb;
  });
  const hearBox = document.createElement('div');
  hearBox.className = 'vj-hear'; hearBox.id = 'vj-hear';
  hearBox.innerHTML = '<div class="vj-hear-top"><i class="vj-hear-dot"></i><span class="vj-hear-t"></span><button class="chip vj-hear-fix" hidden></button></div><div class="vj-hear-meter" title="live loudness of what the visuals hear"><i></i></div><div class="vj-hear-warn" hidden><span></span><button class="chip vj-hear-fix2"></button></div>';
  const ctrlHead = document.querySelector('#cr-vjwrap .vj-ctrl > .panel-head');
  if (ctrlHead) ctrlHead.after(hearBox);
  const hq = (s) => hearBox.querySelector(s);
  let hearFix = null, warnFix = null;
  hq('.vj-hear-fix').addEventListener('click', () => hearFix && hearFix());
  hq('.vj-hear-fix2').addEventListener('click', () => warnFix && warnFix());
  const pollHear = () => { if (HS.inVJ() && !HEAR.pin) hs.call('audioStatus').then((s) => { HEAR.st = s; }).catch(() => {}); };
  setInterval(pollHear, 2000);
  const hearEnter = () => { if (HS.inVJ()) { HEAR.since = performance.now(); pollHear(); } };
  HS.onView(hearEnter); window.addEventListener('hs-crate-section', hearEnter); // (LIBRARY > VISUALS inside MUSIC is a section switch, not a view change)
  const devName = () => HEAR.dev || HEAR.st?.device || (S.source === 'default' ? 'the laptop output' : 'the chosen device');
  function hearState() {
    const now = performance.now(), st = HEAR.st, fresh = now - HEAR.at < 2500;
    if (S.listen === false) return { k: 'off', t: 'Listening is OFF: the picture ignores the music', fix: ['TURN ON', () => setS({ listen: true })] };
    if (st && !st.coreOnline) return { k: 'bad', t: 'Sound helper not running', fix: ['RESTART HELPER', () => { hs.call('coreRestart', {}).catch(() => {}); toast('RESTARTING THE SOUND HELPER...'); }] };
    const err = HEAR.err || (st && st.error);
    if (err) return { k: 'bad', t: 'Cannot listen: ' + String(err).slice(0, 90), fix: ['TRY AGAIN', () => hs.call('audioRetry').then((s) => { HEAR.st = s; }).catch(() => {})] };
    if (!fresh) {
      if (now - HEAR.since < 4000) return { k: 'wait', t: 'Starting to listen...', fix: null };
      return { k: 'bad', t: 'No sound data is arriving from the sound helper', fix: ['TRY AGAIN', () => hs.call('audioRetry').then((s) => { HEAR.st = s; }).catch(() => {})] };
    }
    if (now - HEAR.loud < 4000) return { k: 'ok', t: 'Hearing: ' + devName() + (HEAR.fb ? ' (your chosen device is missing, so the default output is used)' : ''), fix: null };
    return { k: 'quiet', t: 'No sound coming from ' + devName() + '. Play something, or pick the right one under LISTEN TO',
      fix: S.source !== 'default' ? ['USE LAPTOP OUTPUT', () => setS({ source: 'default' })] : null };
  }
  function paintHear() {
    if (!HS.inVJ() || document.hidden) return;
    const h = hearState(), meter = hq('.vj-hear-meter i'), fix = hq('.vj-hear-fix'), warn = hq('.vj-hear-warn');
    hearBox.dataset.k = h.k;
    if (hq('.vj-hear-t').textContent !== h.t) hq('.vj-hear-t').textContent = h.t;
    hearFix = h.fix ? h.fix[1] : null; fix.hidden = !h.fix; if (h.fix && fix.textContent !== h.fix[0]) fix.textContent = h.fix[0];
    const db = HEAR.lv > 0 ? 20 * Math.log10(HEAR.lv) : -90;
    meter.style.width = (h.k === 'ok' || h.k === 'quiet' ? Math.max(0, Math.min(100, ((db + 60) / 60) * 100)) : 0).toFixed(1) + '%';
    const low = h.k === 'ok' && S.sensitivity < 0.5;
    warn.hidden = !low;
    if (low) { hq('.vj-hear-warn span').textContent = 'SENSITIVITY is very low (' + S.sensitivity + '): the picture barely moves'; warnFix = () => setS({ sensitivity: 1 }); hq('.vj-hear-fix2').textContent = 'SET TO 1'; }
    const src = document.getElementById('vj-src');
    if (src) src.textContent = h.k === 'ok' ? 'hearing' : h.k === 'quiet' ? 'no sound' : h.k === 'wait' ? 'starting...' : h.k === 'off' ? 'listening off' : 'not listening';
  }
  setInterval(paintHear, 100);
  window.HS_VJ_HEAR_PIN = (st) => { HEAR.pin = !!st; if (st) HEAR.st = st; }; // dev checks: pretend the sound helper reported this
  window.HS_VJ_HEAR = () => ({ ...hearState(), lv: HEAR.lv, dev: HEAR.dev, fb: HEAR.fb, st: HEAR.st }); // dev checks
})();
