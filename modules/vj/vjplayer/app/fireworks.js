'use strict';
// FIREWORKS that explode ON THE BEAT. Rockets are launched so they reach the top exactly when the next beat lands
// (beats come from the decks via the audio input, or from the BPM clock), then burst into one of several shapes:
// peony, ring, double ring, heart, star, willow, crackle, and a sacred-geometry hexagram. Bass makes bursts bigger,
// highs make them sparkle, and a DROP from the audio engine fires a finale.
(() => {
  if (!window.VJ) return;
  const W = 1280, H = 720, MAXP = 4200;
  const PALS = {
    'cyan-pink': ['#19d3e6', '#ff3d9a', '#b06cff', '#ffffff'],
    matrix: ['#00ff6e', '#7dffb0', '#19d3e6', '#eafff2'],
    fire: ['#ffb02e', '#ff5a1f', '#ffd86b', '#ff3d3d'],
    gold: ['#ffd86b', '#ffb02e', '#fff3c4', '#ff9a2e'],
    rainbow: ['#ff3d3d', '#ffb02e', '#ffe14a', '#35e08a', '#19d3e6', '#4d8dff', '#b06cff', '#ff3d9a'],
    mono: ['#ffffff', '#d7dce4', '#9fb3c8']
  };
  const SHAPES = [['Mix (random)', 'mix'], ['Peony (ball)', 'peony'], ['Ring', 'ring'], ['Double ring', 'double'], ['Heart', 'heart'], ['Star', 'star'], ['Willow (long trails)', 'willow'], ['Crackle', 'crackle'], ['Hexagram (sacred geometry)', 'hex']];
  const FIRE_ON = [['Every beat', 1], ['Every 2 beats', 2], ['Every 4 beats', 4], ['Only on kicks', 0]];

  const sprites = new Map(); // colour -> soft glow sprite (made once)
  function sprite(col) {
    let c = sprites.get(col); if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 48; const g = c.getContext('2d');
    const r = g.createRadialGradient(24, 24, 0, 24, 24, 24); r.addColorStop(0, '#fff'); r.addColorStop(0.18, col); r.addColorStop(0.55, col + '55'); r.addColorStop(1, col + '00');
    g.fillStyle = r; g.fillRect(0, 0, 48, 48); sprites.set(col, c); return c;
  }

  const states = new Map(); // canvas -> state
  function newState(clip, cv) {
    return {
      clip, cv, g: cv.getContext('2d'), last: 0, lastBeat: null, lastTrig: 0, lastSection: '', rockets: [], flashes: [],
      // particle pool (structure of arrays: fast, no garbage)
      n: 0, x: new Float32Array(MAXP), y: new Float32Array(MAXP), vx: new Float32Array(MAXP), vy: new Float32Array(MAXP),
      life: new Float32Array(MAXP), max: new Float32Array(MAXP), size: new Float32Array(MAXP), col: new Uint8Array(MAXP), kind: new Uint8Array(MAXP), colors: []
    };
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const pal = (clip) => PALS[clip.colors] || PALS['cyan-pink'];

  function emit(st, x, y, vx, vy, life, size, colIdx, kind) {
    if (st.n >= MAXP) return; const i = st.n++;
    st.x[i] = x; st.y[i] = y; st.vx[i] = vx; st.vy[i] = vy; st.life[i] = st.max[i] = life; st.size[i] = size; st.col[i] = colIdx; st.kind[i] = kind; // kind 1 = crackle (pops again when it dies), 2 = rocket spark
  }

  // Direction/speed patterns for each burst shape: returns [angle, speedFactor] pairs
  function pattern(shape, count) {
    const out = [];
    const tau = Math.PI * 2;
    if (shape === 'ring') { for (let i = 0; i < count; i++) out.push([tau * i / count, 1]); }
    else if (shape === 'double') { for (let i = 0; i < count; i++) out.push([tau * i / count, i % 2 ? 1 : 0.58]); }
    else if (shape === 'heart') {
      for (let i = 0; i < count; i++) { const t = tau * i / count; const hx = 16 * Math.pow(Math.sin(t), 3), hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t); out.push([Math.atan2(-hy, hx), Math.hypot(hx, hy) / 17]); }
    }
    else if (shape === 'star') { for (let i = 0; i < count; i++) { const a = tau * i / count; out.push([a, 0.55 + 0.45 * Math.abs(Math.cos(2.5 * a))]); } }
    else if (shape === 'hex') {
      // outer hexagon + inner hexagon turned 30 degrees = hexagram, plus a bright centre
      const hexR = (a, off) => Math.cos(Math.PI / 6) / Math.cos(((a - off) % (Math.PI / 3) + Math.PI / 3) % (Math.PI / 3) - Math.PI / 6);
      for (let i = 0; i < count; i++) { const a = tau * i / count; const inner = i % 2; out.push([a, (inner ? 0.62 * hexR(a, Math.PI / 6) : hexR(a, 0)) / 1.15]); }
    }
    else { for (let i = 0; i < count; i++) out.push([rnd(0, tau), Math.sqrt(Math.random()) * 0.9 + 0.1]); } // peony / willow / crackle: filled ball
    return out;
  }

  function burst(st, x, y, size, shape) {
    const clip = st.clip, p = pal(clip), A = VJ.audio;
    if (shape === 'mix' || !shape) shape = pick(['peony', 'ring', 'double', 'heart', 'star', 'willow', 'crackle', 'hex', 'peony', 'ring']);
    const bass = VJ.feature && VJ.feature('audio') ? (A.bass || 0) : 0;
    const k = (clip.size == null ? 1 : clip.size) * size * (1 + bass * (clip.react == null ? 1 : clip.react) * 0.8);
    const c1 = Math.floor(Math.random() * p.length), c2 = (c1 + 1 + Math.floor(Math.random() * (p.length - 1))) % p.length;
    const count = Math.round((shape === 'willow' ? 90 : shape === 'ring' || shape === 'double' ? 70 : shape === 'hex' ? 84 : 110) * Math.min(1.6, 0.7 + k * 0.4));
    const base = 250 * k + 40;
    const pts = pattern(shape, count);
    pts.forEach(([a, f], i) => {
      const sp = base * f * (shape === 'willow' ? 0.8 : 1) * (shape === 'peony' || shape === 'crackle' ? rnd(0.6, 1) : 1);
      const life = (shape === 'willow' ? rnd(1.8, 2.8) : rnd(0.9, 1.7)) * (0.8 + k * 0.25);
      const col = (shape === 'double' || shape === 'hex') ? (i % 2 ? c1 : c2) : (Math.random() < 0.18 ? c2 : c1);
      emit(st, x, y, Math.cos(a) * sp, Math.sin(a) * sp, life, rnd(1.1, 2) * (0.8 + k * 0.3), col, shape === 'crackle' ? 1 : 0);
    });
    // bright core + a soft flash that lights the sky for a moment
    for (let i = 0; i < 10; i++) { const a = rnd(0, Math.PI * 2), sp = rnd(10, 90); emit(st, x, y, Math.cos(a) * sp, Math.sin(a) * sp, rnd(0.25, 0.5), 2.4, p.length - 1, 0); }
    st.flashes.push({ x, y, t: 0.38, col: p[c1], r: 150 * k });
  }

  function launch(st, T, count) {
    const clip = st.clip, groundY = H + 10;
    for (let i = 0; i < count; i++) {
      const x = W * (0.1 + 0.8 * ((i + Math.random() * 0.8) / Math.max(1, count))) , apex = H * rnd(0.14, 0.5);
      const gR = 760, h = groundY - apex, v0 = (h + 0.5 * gR * T * T) / T; // reaches the top exactly when the beat lands
      st.rockets.push({ x, y: groundY, vx: rnd(-25, 25), vy: -v0, g: gR, t: 0, T, shape: clip.shape || 'mix', col: Math.floor(Math.random() * pal(clip).length) });
    }
  }
  function detonateAll(st, size) { const r = st.rockets; st.rockets = []; r.forEach(k => burst(st, k.x, k.y, size || 1, k.shape)); }

  function trigger(st, now, finale) {
    const clip = st.clip, period = 60 / Math.max(40, VJ.S.bpm), every = clip.every == null ? 1 : clip.every;
    const T = Math.min(2.4, Math.max(0.3, period * (every || 1)));
    detonateAll(st, finale ? 1.5 : 1);             // what was in the air goes off right now, on the beat
    launch(st, finale ? 0.7 : T, Math.max(1, Math.round((clip.density || 2) * (finale ? 2.5 : 1))));
    st.lastTrig = now;
  }

  VJ.registerSource('fireworks', {
    label: 'Fireworks',
    create(clip) { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; states.set(cv, newState(clip, cv)); return cv; },
    start(clip, cv) { const st = states.get(cv); if (st) { st.clip = clip; st.n = 0; st.rockets = []; st.flashes = []; st.lastBeat = null; } },
    tick(clip, cv, now) {
      const st = states.get(cv); if (!st) return; st.clip = clip;
      const dt = Math.min(0.05, st.last ? (now - st.last) / 1000 : 0.016); st.last = now;
      const A = VJ.audio, B = VJ.beat;
      // ---- when to fire: on the beat (every N beats) or only on kicks
      const every = clip.every == null ? 1 : clip.every;
      if (st.lastBeat === null) st.lastBeat = B.count;
      let fire = false;
      if (every === 0) fire = !!(A.kick && VJ.feature('audio'));
      else if (B.count !== st.lastBeat) { fire = (B.count % every === 0); }
      st.lastBeat = B.count;
      if (st.boom) { st.boom = 0; trigger(st, now, false); }
      if (fire) trigger(st, now, false);
      // (the maker 2026-11-11) no auto-beat: when the decks are silent no rockets go up on their own; fireworks follow only real audio
      if (A.section && A.section !== st.lastSection) { if (A.section === 'drop' && st.lastSection) { st.finale = 1; } st.lastSection = A.section; }
      if (st.finale) { st.finale = 0; trigger(st, now, true); for (let i = 0; i < 3; i++) setTimeout(() => { try { trigger(st, performance.now(), true); } catch (e) {} }, 220 * (i + 1)); }
      // ---- rockets
      const pcol = pal(clip), hi = VJ.feature('audio') ? (A.high || 0) : 0;
      for (let i = st.rockets.length - 1; i >= 0; i--) {
        const r = st.rockets[i]; r.t += dt; r.x += r.vx * dt; r.y += r.vy * dt; r.vy += r.g * dt;
        if (Math.random() < 0.9) emit(st, r.x, r.y, rnd(-18, 18), rnd(10, 60), rnd(0.25, 0.5), 1.3, r.col, 2);
        if (r.t >= r.T + 0.35 || r.vy > 120) { st.rockets.splice(i, 1); burst(st, r.x, r.y, 1, r.shape); }   // safety: never let one fly forever
      }
      // ---- particles
      const grav = 260 * (clip.gravity == null ? 1 : clip.gravity);
      for (let i = st.n - 1; i >= 0; i--) {
        st.life[i] -= dt;
        if (st.life[i] <= 0) {
          if (st.kind[i] === 1) { for (let j = 0; j < 4; j++) { const a = rnd(0, 6.283), sp = rnd(30, 110); emit(st, st.x[i], st.y[i], Math.cos(a) * sp, Math.sin(a) * sp, rnd(0.2, 0.5), 1.4, st.col[i], 0); } }
          const last = --st.n; if (i !== last) { st.x[i] = st.x[last]; st.y[i] = st.y[last]; st.vx[i] = st.vx[last]; st.vy[i] = st.vy[last]; st.life[i] = st.life[last]; st.max[i] = st.max[last]; st.size[i] = st.size[last]; st.col[i] = st.col[last]; st.kind[i] = st.kind[last]; }
          continue;
        }
        const drag = st.kind[i] === 2 ? 0.5 : 1.15; const f = Math.max(0, 1 - drag * dt);
        st.vx[i] *= f; st.vy[i] = st.vy[i] * f + grav * dt * (st.kind[i] === 2 ? 0.4 : 1); st.x[i] += st.vx[i] * dt; st.y[i] += st.vy[i] * dt;
      }
      // ---- draw (leave a fading trail; transparent background so it can sit on top of other layers)
      const g = st.g, trail = clip.trail == null ? 0.55 : clip.trail;
      const fade = 1 - Math.exp(-dt * (2 + (1 - trail) * 16));
      if (clip.transparent === false) { g.globalCompositeOperation = 'source-over'; g.fillStyle = 'rgba(0,0,0,' + fade.toFixed(3) + ')'; g.fillRect(0, 0, W, H); }
      else { g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,' + fade.toFixed(3) + ')'; g.fillRect(0, 0, W, H); }
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < st.flashes.length; i++) { const f = st.flashes[i]; f.t -= dt; }
      st.flashes = st.flashes.filter(f => f.t > 0);
      st.flashes.forEach(f => { g.globalAlpha = Math.min(0.55, f.t * 1.4); const s = sprite(f.col); const r = f.r * (1.4 - f.t); g.drawImage(s, f.x - r, f.y - r, r * 2, r * 2); });
      for (let i = 0; i < st.n; i++) {
        const k = st.life[i] / st.max[i]; let a = Math.min(1, k * 1.6); if (hi > 0.25 && Math.random() < hi * 0.35) a *= 0.35; // highs = sparkle
        g.globalAlpha = a; const s = sprite(pcol[st.col[i] % pcol.length]); const sz = st.size[i] * 5 * (0.5 + k * 0.7);
        g.drawImage(s, st.x[i] - sz, st.y[i] - sz, sz * 2, sz * 2);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
  });
  VJ.registerSourceType({ label: 'Fireworks (on the beat)', create: () => ({ kind: 'fireworks', name: 'Fireworks', every: 1, density: 2, shape: 'mix', colors: 'cyan-pink', size: 1, gravity: 1, trail: 0.55, react: 1, transparent: true, speed: 1, loop: true, fit: 'stretch' }) });

  // ---- control tab for the selected fireworks clip
  function selClip() { const s = VJ.S.sel; return s && s.type === 'clip' && VJ.S.layers[s.l] ? VJ.S.layers[s.l].clips[s.c] : null; }
  function stFor(clip) { const m = VJ.mediaOf(clip); return states.get(m); }
  VJ.registerTab('fw', 'Fireworks', (body) => {
    const clip = selClip();
    if (!clip || clip.kind !== 'fireworks') { body.appendChild(VJ.el('div', 'empty', 'Click a Fireworks tile in the grid to change it. Add one from the Library: "+ Fireworks (on the beat)".')); return; }
    const w = VJ.el('div');
    const sel = (label, opts, get, set) => VJ.selectRow(w, label, opts, get, v => { set(v); });
    sel('Fire on', FIRE_ON.map(([t, v]) => [t, String(v)]), () => String(clip.every == null ? 1 : clip.every), v => { clip.every = +v; });
    sel('Burst shape', SHAPES, () => clip.shape || 'mix', v => { clip.shape = v; });
    sel('Colours', [['Cyan / pink / purple', 'cyan-pink'], ['Matrix green', 'matrix'], ['Fire', 'fire'], ['Gold', 'gold'], ['Rainbow', 'rainbow'], ['White', 'mono']], () => clip.colors || 'cyan-pink', v => { clip.colors = v; });
    VJ.slider(w, 'Rockets per beat', 1, 6, 1, () => clip.density || 2, v => clip.density = v, v => String(v));
    VJ.slider(w, 'Size', 0.4, 2, 0.05, () => clip.size == null ? 1 : clip.size, v => clip.size = v, v => v.toFixed(2) + '×');
    VJ.slider(w, 'Gravity', 0, 2, 0.05, () => clip.gravity == null ? 1 : clip.gravity, v => clip.gravity = v, v => v.toFixed(2));
    VJ.slider(w, 'Trail length', 0, 1, 0.01, () => clip.trail == null ? 0.55 : clip.trail, v => clip.trail = v, v => Math.round(v * 100) + '%');
    VJ.slider(w, 'Bass makes it bigger', 0, 2, 0.05, () => clip.react == null ? 1 : clip.react, v => clip.react = v, v => v.toFixed(2) + '×');
    VJ.toggleRow(w, 'Transparent background', 'Lets the fireworks sit on top of other layers', () => clip.transparent !== false, v => { clip.transparent = v; });
    const row = VJ.el('div', 'row'); row.style.cssText = 'max-width:420px;margin-top:8px';
    const b1 = VJ.el('button', 'accent', 'BOOM now'); b1.onclick = () => { const st = stFor(clip); if (st) st.boom = 1; };
    const b2 = VJ.el('button', null, 'FINALE'); b2.onclick = () => { const st = stFor(clip); if (st) st.finale = 1; };
    row.append(b1, b2); w.appendChild(row); body.appendChild(w);
  });
  VJ.fireworks = { states, boom() { states.forEach(st => { st.boom = 1; }); }, finale() { states.forEach(st => { st.finale = 1; }); } };
})();
