'use strict';
// MPC PADS: play the VISUALS like an instrument while the song plays.
// An Akai MPC One (or any pad controller) sends a MIDI note per pad; each pad fires a visual hit (flash, shockwave,
// lasers, glitch, zoom punch...), holds an effect while pressed (invert, mirror, hue spin, blackout) or plays a clip
// from the grid. Velocity = how hard the hit is, pressure (aftertouch) keeps held hits bright. 4 banks (A-D) of 16
// pads, laid out like the MPC (pad 1 bottom-left). Works with the mouse and computer keys too (no hardware needed).
(() => {
  if (!window.VJ) return;
  const S = () => VJ.S;
  const el = VJ.el;
  const BANKS = ['A', 'B', 'C', 'D'];
  const HITS = [
    ['flash', 'Flash'], ['ring', 'Shockwave ring'], ['zoom', 'Zoom punch'], ['strobe', 'Strobe (while held)'],
    ['laser', 'Laser fan'], ['grid', 'Neon grid'], ['glitch', 'Glitch slices'], ['burst', 'Particle burst'],
    ['hex', 'Hexagram'], ['wash', 'Colour wash'], ['bars', 'Bar sweep'], ['tunnel', 'Square tunnel'],
    ['logo', 'SUBASHTON logo'], ['words', 'Words']
  ];
  const FXS = [['invert', 'Invert'], ['mirror', 'Mirror'], ['hue', 'Hue spin'], ['blackout', 'Blackout'], ['white', 'White out'], ['shake', 'Shake']];
  const HIT_NAME = Object.fromEntries(HITS), FX_NAME = Object.fromEntries(FXS);
  const COLORS = ['#19d3e6', '#ff3d9a', '#b06cff', '#ffffff', '#00ff6e', '#ffb02e'];
  const KEYS = ['z', 'x', 'c', 'v', 'a', 's', 'd', 'f', 'q', 'w', 'e', 'r', '1', '2', '3', '4']; // pad 1..16 (bottom row first, like the MPC)

  /* ---------- settings (saved with the project) ---------- */
  function defaultPads() {
    const P = [];
    // bank A: one-shot hits, bottom row = the punchy ones (kick / snare fingers)
    const a = [['hit', 'flash', '#ffffff'], ['hit', 'ring', '#19d3e6'], ['hit', 'zoom', '#ffffff'], ['hit', 'strobe', '#ffffff'],
      ['hit', 'laser', '#ff3d9a'], ['hit', 'grid', '#19d3e6'], ['hit', 'glitch', '#b06cff'], ['hit', 'burst', '#ffb02e'],
      ['hit', 'hex', '#b06cff'], ['hit', 'wash', '#ff3d9a'], ['hit', 'wash', '#19d3e6'], ['hit', 'bars', '#00ff6e'],
      ['fx', 'invert'], ['fx', 'mirror'], ['fx', 'hue'], ['fx', 'blackout']];
    a.forEach(([type, k, color]) => P.push(type === 'hit' ? { type, hit: k, color, where: 'center', len: 1 } : { type, fx: k }));
    // bank B: the grid (pad 1-4 = row 1 columns 1-4 ... pad 13-16 = row 4), held = playing
    for (let i = 0; i < 16; i++) P.push({ type: 'clip', l: Math.floor(i / 4), c: i % 4, mode: 'gate' });
    // bank C: the hits again, matrix green, each on its own spot of the screen (the pads ARE the screen)
    a.forEach(([type, k]) => P.push(type === 'hit' ? { type, hit: k, color: '#00ff6e', where: 'pad', len: 1 } : { type: 'hit', hit: 'tunnel', color: '#00ff6e', where: 'center', len: 2 }));
    // bank D: grid columns 5-8, tap = on/off
    for (let i = 0; i < 16; i++) P.push({ type: 'clip', l: Math.floor(i / 4), c: 4 + i % 4, mode: 'toggle' });
    LOGO_ROW.forEach((x, i) => { P[44 + i] = Object.assign({}, x); });
    return P;
  }
  // bank C top row: the SUBASHTON pads (medallion, wordmark, decoded name, cycling shout words)
  const LOGO_ROW = [
    { type: 'hit', hit: 'logo', logo: 'medallion', tint: false, color: '#00ff6e', where: 'center', len: 2 },
    { type: 'hit', hit: 'logo', logo: 'wordmark', tint: true, color: '#19d3e6', where: 'center', len: 2 },
    { type: 'hit', hit: 'words', text: 'SUBASHTON', style: 'decode', color: '#00ff6e', where: 'center', len: 4 },
    { type: 'hit', hit: 'words', text: 'DROP / BASS / HYPERSPACE / LET IT RIP', style: 'punch', color: '#ff3d9a', where: 'center', len: 1 }];
  function cfg() {
    const s = S(); const c = s.pads = s.pads || {};
    if (c._ok) return c;
    const D = { port: 'auto', base: 37, bank: 0, keys: true, vel: true, size: 1, bright: 1, len: 1, hue: 0, snap: 16, knobs: {}, knobAuto: true };
    for (const k in D) if (c[k] === undefined) c[k] = D[k];
    if (!Array.isArray(c.pads) || c.pads.length !== 64) c.pads = defaultPads();
    if (!(c.kit >= 2)) { // kit 2 adds the logo row on bank C; only replaces those 4 pads if they are still the old starter tunnels
      for (let i = 0; i < 4; i++) { const q = c.pads[44 + i]; if (q && q.type === 'hit' && q.hit === 'tunnel' && q.color === '#00ff6e' && q.len === 2) c.pads[44 + i] = Object.assign({}, LOGO_ROW[i]); }
      c.kit = 2;
    }
    Object.defineProperty(c, '_ok', { value: true, enumerable: false }); // checked once per project (not saved)
    return c;
  }
  const on = () => VJ.feature('pads');

  /* ---------- pattern tiles (the PATTERNS tab's own grid): a pad of type 'pat' switches tile number p.t on and off.
     It is the SAME tile the mouse and the Launchpad page toggle (VJ.free.toggle), never a copy. Pads follow the tile's
     position, so a tile added or removed in front moves the pads along, like the Launchpad page. ---------- */
  const canTiles = () => !!(VJ.free && VJ.patterns && VJ.patterns.grid);
  const tilesNow = () => { const g = S().patGrid; return g && Array.isArray(g.tiles) ? g.tiles : []; };          // a look, no new list: safe to call often
  const tilesFresh = () => { try { if (canTiles()) return VJ.patterns.grid().tiles; } catch (e) { /* older build */ } return tilesNow(); }; // makes the starter tiles if there are none yet: on a press or a redraw only
  const tileLive = (t) => !!(t && VJ.free && VJ.free.isLive(t));
  const tileMiss = (p) => { if (!canTiles()) return 'pattern tiles are not part of this version'; const n = tilesNow().length; return 'there is no pattern tile ' + (p.t + 1) + ' (the PATTERNS tab has ' + n + (n === 1 ? ' tile' : ' tiles') + ')'; };
  // the end of a status line for a tile pad (MIDI and keys write their own line right after the press)
  function tileNote(idx, waited) {
    const p = cfg().pads[idx]; if (!p || p.type !== 'pat' || !on()) return '';
    const t = canTiles() ? tilesNow()[p.t] : null; if (!t) return ' · ' + tileMiss(p) + ': nothing switched';
    return ' · ' + (t.name || 'Pattern') + (waited ? '' : tileLive(t) ? ' ON' : ' off');
  }

  /* ---------- timing ---------- */
  const beatMs = () => 60000 / Math.max(40, Math.min(240, VJ.audio.bpmEstimate || S().bpm || 128));

  /* ---------- snap to the beat: a hit waits for the next 1/16 (or 1/8, 1/4) of the beat the decks are playing.
     Hit just after a grid line = plays at once (it is already in time). No beat heard lately = plays at once. ---------- */
  let beatAt = 0;                              // when the last real beat landed (kicks on the audio input, MIDI clock or OSC)
  VJ.onBeat(() => { beatAt = performance.now(); });
  const beatFresh = (now) => beatAt && now - beatAt < 2.5 * beatMs();
  const pending = new Map();                   // pad -> { timer, up }
  function snapDelay(now) {
    const n = +cfg().snap; if (!n || !beatFresh(now)) return 0;
    const step = beatMs() / (n / 4), into = ((now - beatAt) % step + step) % step;
    return into < step * 0.3 ? 0 : step - into; // late by a little: play now; otherwise wait for the next line
  }
  function hit(idx, vel) {
    const d = snapDelay(performance.now());
    if (d < 4) { press(idx, vel); return 0; }
    const old = pending.get(idx); if (old) clearTimeout(old.timer);
    lit.set(idx, performance.now()); flashMirror(idx, true);
    const p = { up: false, timer: setTimeout(() => { pending.delete(idx); press(idx, vel); if (p.up) setTimeout(() => release(idx), beatMs() / (+cfg().snap / 4)); }, d) };
    pending.set(idx, p); return d;
  }
  function up(idx) { const p = pending.get(idx); if (p) { p.up = true; return; } release(idx); } // let go before it played: it still plays, for one step

  /* ---------- live hits ---------- */
  const active = [];      // { kind, fx?, t0, dur, vel, color, x, y, held, key, seed }
  const heldPads = new Map(); // pad index -> { hitRef, clip }
  const lit = new Map();  // pad index -> time it was hit (for the on-screen mirror)
  let pressure = 1;
  const parts = [];       // particle burst pool
  let last = { text: 'No pad hit yet', at: 0 };

  function padPos(i, W, H) { const k = i % 16, col = k % 4, row = Math.floor(k / 4); return [(col + 0.5) * W / 4, H - (row + 0.5) * H / 4]; }
  function press(idx, vel = 1) {
    const c = cfg(); if (!on()) return; const p = c.pads[idx]; if (!p) return;
    lit.set(idx, performance.now()); flashMirror(idx, true);
    const v = c.vel ? Math.max(0.15, vel) : 1;
    if (p.type === 'hit') {
      const W = 1280, H = 720; let x = W / 2, y = H / 2;
      if (p.where === 'pad') [x, y] = padPos(idx, W, H);
      else if (p.where === 'random') { x = W * (0.15 + Math.random() * 0.7); y = H * (0.15 + Math.random() * 0.7); }
      const h = { kind: p.hit, t0: performance.now(), dur: Math.max(0.1, p.len || 1) * c.len * beatMs(), vel: v, color: p.color || '#ffffff', x: x / W, y: y / H, held: true, key: idx, seed: Math.random() * 1000 };
      if (p.hit === 'burst') spawnBurst(h);
      if (p.hit === 'words') { const list = String(p.text || 'SUBASHTON').split('/').map(x => x.trim()).filter(Boolean); p._i = (p._i || 0) % (list.length || 1); h.text = (list[p._i++] || 'SUBASHTON').toUpperCase(); h.style = p.style || 'punch'; }
      if (p.hit === 'logo') { h.logo = p.logo || 'medallion'; h.tint = !!p.tint; }
      active.push(h); if (active.length > 48) active.shift();
      heldPads.set(idx, { hit: h });
    } else if (p.type === 'fx') {
      const h = { kind: 'fx', fx: p.fx, t0: performance.now(), dur: 0, vel: v, held: true, key: idx, seed: Math.random() * 1000 };
      active.push(h); heldPads.set(idx, { hit: h });
    } else if (p.type === 'clip') {
      const L = S().layers[p.l]; if (!L || !L.clips[p.c]) { note('Pad ' + label(idx) + ': no clip at row ' + (p.l + 1) + ', column ' + (p.c + 1)); return; }
      if (p.mode === 'toggle') VJ.toggleClip(p.l, p.c);
      else { VJ.trigger(p.l, p.c, { add: true, restart: true }); heldPads.set(idx, { clip: p }); }
      if (p.mode === 'oneshot') setTimeout(() => VJ.stopClip(p.l, p.c), Math.max(0.25, p.len || 4) * beatMs());
    } else if (p.type === 'pat') { // tap = on, tap again = off; letting go does nothing (no heldPads entry)
      const t = canTiles() ? tilesFresh()[p.t] : null;
      if (!t) { note('Pad ' + label(idx) + ': ' + tileMiss(p) + '. Nothing was switched.'); return; }
      const nowOn = VJ.free.toggle(t); VJ.changed(); note('Pad ' + label(idx) + ' · ' + (t.name || 'Pattern') + (nowOn ? ' ON' : ' off'));
    } else if (p.type === 'grp') { // tile group 1-9 (tilegroups.js): tap = on, tap again = off, same as the number key
      const T = VJ.tileGroups; if (!T) { note('Tile groups are not part of this version.'); return; }
      const n = p.n || 1; T.press(n); note('Pad ' + label(idx) + ' · ' + T.label(n) + (!T.members(n).length ? ' is empty: Shift + click tiles to fill it' : T.allOn(n) ? ' ON' : ' off'));
    }
    VJ.emit('padhit', { idx, vel: v });
  }
  function release(idx) {
    flashMirror(idx, false);
    const h = heldPads.get(idx); if (!h) return; heldPads.delete(idx);
    if (h.hit) { h.hit.held = false; h.hit.rel = performance.now(); }
    if (h.clip && h.clip.mode === 'gate') VJ.stopClip(h.clip.l, h.clip.c);
  }

  function spawnBurst(h) {
    const n = Math.round(60 + 140 * h.vel);
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, sp = (0.25 + Math.random()) * (6 + 10 * h.vel); parts.push({ x: h.x * 1280, y: h.y * 720, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, col: Math.random() < 0.3 ? '#ffffff' : h.color, hit: h }); }
    if (parts.length > 1600) parts.splice(0, parts.length - 1600);
  }

  /* ---------- logo + words ---------- */
  const IMGS = { medallion: 'assets/subashton-logo-clear.png', wordmark: 'assets/subashton-text.png' };
  const img = {}; for (const k in IMGS) { img[k] = new Image(); img[k].src = IMGS[k]; }
  const tinted = new Map();
  function logoImg(which, tint, color) {
    const im = img[which]; if (!im || !im.complete || !im.naturalWidth) return null; if (!tint) return im;
    const key = which + color; let c = tinted.get(key); if (c) return c;
    c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const t = c.getContext('2d');
    t.drawImage(im, 0, 0); t.globalCompositeOperation = 'source-in'; t.fillStyle = color; t.fillRect(0, 0, c.width, c.height); tinted.set(key, c); return c;
  }
  function drawLogo(g, h, a, k, x, y, W, H, sz) {
    const im = logoImg(h.logo, h.tint, h.color); if (!im) return;
    const ar = im.width / im.height, base = h.logo === 'wordmark' ? W * 0.62 : Math.min(W, H) * 0.62, punch = 1 + 0.22 * a * a * a;
    let w = base * sz * punch, hh = w / ar; if (hh > H * 0.95) { hh = H * 0.95; w = hh * ar; }
    g.save(); g.globalCompositeOperation = h.tint ? 'lighter' : 'source-over'; g.globalAlpha = Math.max(0, Math.min(1, k * 1.6));
    g.drawImage(im, x - w / 2, y - hh / 2, w, hh); g.restore();
  }
  const GLYPHS = '\u30a2\u30a4\u30a6\u30a8\u30aa\u30ab\u30ad\u30af\u30b1\u30b3\u30b5\u30b7\u30b9\u30bb\u30bd\u30bf\u30c1\u30c4\u30c6\u30c80123456789#$%&@';
  function drawWords(g, h, a, k, x, y, W, H, sz, now) {
    let txt = h.text || '';
    if (h.style === 'decode') { // matrix decode: letters scramble, then lock in left to right
      const p = Math.min(1, (now - h.t0) / Math.max(1, h.dur * 0.45)), lock = Math.floor(p * (txt.length + 1));
      txt = [...txt].map((ch, i) => i < lock || ch === ' ' ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0]).join('');
    }
    let px = H * 0.17 * sz; g.save(); g.font = '900 ' + Math.round(px) + 'px Orbitron, "Segoe UI", sans-serif';
    const tw = g.measureText(txt).width; if (tw > W * 0.92) { px *= W * 0.92 / tw; g.font = '900 ' + Math.round(px) + 'px Orbitron, "Segoe UI", sans-serif'; }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.translate(x, y);
    if (h.style !== 'decode') { const s = 1 + 0.3 * a * a * a; g.scale(s, s); }
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.max(0, Math.min(1, k * 1.5));
    g.shadowColor = h.color; g.shadowBlur = px * 0.35; g.fillStyle = h.color; g.fillText(txt, 0, 0);
    g.shadowBlur = 0; g.globalAlpha *= 0.55; g.fillStyle = '#ffffff'; g.fillText(txt, 0, 0);
    g.restore();
  }

  /* ---------- drawing (on top of every layer, so it reaches the output) ---------- */
  let scratch = null, sg = null;
  function snap(g, W, H) { // copy of the picture so far (for zoom, glitch, mirror, hue)
    if (!scratch || scratch.width !== W || scratch.height !== H) { scratch = document.createElement('canvas'); scratch.width = W; scratch.height = H; sg = scratch.getContext('2d'); }
    sg.globalCompositeOperation = 'copy'; sg.drawImage(g.canvas, 0, 0); return scratch;
  }
  // how strong a hit is right now (0..1): attack is instant, then it fades over its length; held hits (strobe) stay up
  function amount(h, now) {
    if (h.kind === 'strobe') return h.held || now - h.t0 < 120 ? 1 : 0; // strobes while held (a quick tap still shows)
    const p = (now - h.t0) / h.dur; return p >= 1 ? 0 : 1 - p;
  }
  VJ.registerDraw((g, W, H, now) => {
    if (!on() || (!active.length && !parts.length)) return;
    const c = cfg(); now = performance.now();
    const sz = c.size, br = c.bright, sx = W / 1280, sy = H / 720;
    g.save();
    // effects that bend the whole picture come first (they work on what the layers drew)
    for (const h of active) {
      if (h.kind !== 'fx' && h.kind !== 'zoom' && h.kind !== 'glitch') continue;
      if (h.kind === 'fx') {
        if (!h.held) continue;
        const f = h.fx, k = Math.min(1, h.vel * pressure * 1.2);
        g.globalAlpha = 1; g.filter = 'none';
        if (f === 'mirror') { const s = snap(g, W, H); g.globalCompositeOperation = 'source-over'; g.translate(W, 0); g.scale(-1, 1); g.drawImage(s, 0, 0, W / 2, H, 0, 0, W / 2, H); g.setTransform(1, 0, 0, 1, 0, 0); }
        else if (f === 'hue') { const s = snap(g, W, H); g.globalCompositeOperation = 'copy'; g.filter = 'hue-rotate(' + Math.round(((now - h.t0) / beatMs()) * 90 + c.hue) + 'deg) saturate(1.4)'; g.drawImage(s, 0, 0); g.filter = 'none'; }
        else if (f === 'shake') { const s = snap(g, W, H); const a = 18 * k * sx; g.globalCompositeOperation = 'copy'; g.drawImage(s, (Math.random() - 0.5) * a * 2, (Math.random() - 0.5) * a * 2); }
        continue;
      }
      const a = amount(h, now); if (a <= 0) continue;
      if (h.kind === 'zoom') { const s = snap(g, W, H); const z = 1 + 0.22 * h.vel * sz * a * a; g.globalCompositeOperation = 'copy'; g.globalAlpha = 1; g.drawImage(s, W / 2 - W * z / 2, H / 2 - H * z / 2, W * z, H * z); }
      if (h.kind === 'glitch') {
        const s = snap(g, W, H); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; const n = 6 + Math.round(10 * h.vel);
        for (let i = 0; i < n; i++) { const y = Math.random() * H, hh = (4 + Math.random() * 40) * sy, dx = (Math.random() - 0.5) * 160 * sx * a * h.vel * sz; g.drawImage(s, 0, y, W, hh, dx, y, W, hh); }
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.35 * a; g.drawImage(s, 8 * sx * a, 0); // colour split ghost
      }
    }
    g.globalCompositeOperation = 'lighter'; g.filter = 'none';
    for (let i = active.length - 1; i >= 0; i--) {
      const h = active[i];
      if (h.kind === 'fx') { if (!h.held) active.splice(i, 1); continue; }
      const a = amount(h, now); if (a <= 0 && !(h.kind === 'burst' && parts.some(p => p.hit === h))) { active.splice(i, 1); continue; }
      const k = Math.min(1, a * h.vel * br * (h.held ? Math.max(0.6, pressure) : 1));
      const x = h.x * W, y = h.y * H, R = Math.hypot(W, H) / 2;
      g.globalAlpha = Math.max(0, k); g.strokeStyle = g.fillStyle = h.color; g.lineCap = 'round';
      switch (h.kind) {
        case 'flash': g.globalAlpha = Math.max(0, k * k) * 0.9; g.fillRect(0, 0, W, H); break;
        case 'strobe': { const on16 = Math.floor((now - h.t0) / (beatMs() / 4)) % 2 === 0; if (on16) { g.globalAlpha = Math.min(1, h.vel * br); g.fillRect(0, 0, W, H); } break; }
        case 'wash': { const gr = g.createRadialGradient(x, y, 0, x, y, R * 1.2 * sz); gr.addColorStop(0, h.color); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.globalAlpha = Math.max(0, k) * 0.85; g.fillRect(0, 0, W, H); break; }
        case 'ring': { const p = 1 - a, r = (20 + p * R * 1.1) * sz; g.lineWidth = (4 + 26 * a * h.vel) * sx; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); g.globalAlpha *= 0.4; g.lineWidth *= 3; g.stroke(); break; }
        case 'laser': { const n = 7, spin = (now - h.t0) / beatMs() * 0.6, ox = h.x === 0.5 && h.y === 0.5 ? W / 2 : x, oy = h.x === 0.5 && h.y === 0.5 ? H : y; g.lineWidth = (2 + 5 * h.vel) * sx;
          for (let j = 0; j < n; j++) { const ang = -Math.PI / 2 + (j - (n - 1) / 2) * 0.22 * sz + Math.sin(spin + h.seed) * 0.5; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + Math.cos(ang) * R * 2.2, oy + Math.sin(ang) * R * 2.2); g.stroke(); } break; }
        case 'grid': { g.lineWidth = 2 * sx; const step = 80 * sz * sx, off = (1 - a) * step; g.beginPath(); for (let gx = (x % step) - step + off; gx < W; gx += step) { g.moveTo(gx, 0); g.lineTo(gx, H); } for (let gy = (y % step) - step + off; gy < H; gy += step) { g.moveTo(0, gy); g.lineTo(W, gy); } g.stroke(); break; }
        case 'hex': { const r = (60 + (1 - a) * 380) * sz * sx, rot = (now - h.t0) / beatMs() * 0.5; g.lineWidth = (3 + 8 * a) * sx; for (const off of [0, Math.PI]) { g.beginPath(); for (let j = 0; j <= 3; j++) { const ang = rot + off - Math.PI / 2 + j * Math.PI * 2 / 3; const px = x + Math.cos(ang) * r, py = y + Math.sin(ang) * r; if (j) g.lineTo(px, py); else g.moveTo(px, py); } g.stroke(); } g.beginPath(); g.arc(x, y, r * 0.5, 0, Math.PI * 2); g.stroke(); break; }
        case 'bars': { const n = 8, p = 1 - a, bw = W / n; for (let j = 0; j < n; j++) { const d = Math.abs(j / n - p); if (d < 0.18) { g.globalAlpha = Math.max(0, k * (1 - d / 0.18)); g.fillRect(j * bw + 2, 0, bw - 4, H); } } break; }
        case 'tunnel': { g.lineWidth = 3 * sx; const p = (now - h.t0) / beatMs(); for (let j = 0; j < 8; j++) { const t = ((j / 8 + p * 0.5) % 1), s = Math.pow(t, 2.2) * Math.max(W, H) * 1.2 * sz; g.globalAlpha = Math.max(0, k * t); g.save(); g.translate(x, y); g.rotate(t * 0.8 + h.seed); g.strokeRect(-s / 2, -s * 0.5625 / 2 * 1.78, s, s * 0.5625 * 1.78); g.restore(); } break; }
        case 'logo': drawLogo(g, h, a, k, x, y, W, H, sz); break;
        case 'words': drawWords(g, h, a, k, x, y, W, H, sz, now); break;
        case 'burst': { const gr = g.createRadialGradient(x, y, 0, x, y, 260 * sz * sx); gr.addColorStop(0, h.color); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.globalAlpha = Math.max(0, k * k) * 0.7; g.fillRect(0, 0, W, H); break; }
      }
    }
    if (parts.length) { // particles
      for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.x += p.vx; p.y += p.vy; p.vx *= 0.94; p.vy = p.vy * 0.94 + 0.12; p.life -= 0.018; if (p.life <= 0) { parts.splice(i, 1); continue; } g.globalAlpha = p.life * br; g.fillStyle = p.col; const s = (3 + 7 * p.life) * sz * sx; g.fillRect(p.x * sx - s / 2, p.y * sy - s / 2, s, s); }
    }
    // effects that cover everything (pads included) come last
    for (const h of active) {
      if (h.kind !== 'fx' || !h.held || !COVER[h.fx]) continue;
      const k = Math.min(1, h.vel * pressure * 1.2); g.globalAlpha = k; g.filter = 'none';
      g.globalCompositeOperation = h.fx === 'invert' ? 'difference' : 'source-over'; g.fillStyle = h.fx === 'blackout' ? '#000' : '#fff'; g.fillRect(0, 0, W, H);
    }
    g.restore();
  });
  const COVER = { invert: 1, blackout: 1, white: 1 };

  /* ---------- MIDI in (listens alongside the Launchpad, MIDI Map and clock sync, never instead of them) ---------- */
  let access = null, ports = [], portNote = 'Starting MIDI…', learning = false;
  const isMpc = (n) => /mpc|akai|force|mpd/i.test(n || '');
  function wanted(inp) {
    const c = cfg();
    if (c.port === 'auto') { const hasMpc = ports.some(p => isMpc(p.name)); return hasMpc ? isMpc(inp.name) : !/launchpad/i.test(inp.name || ''); }
    return inp.name === c.port;
  }
  function onMsg(e, inp) {
    if (!wanted(inp)) return;
    const d = e.data, t = d[0] & 0xF0;
    if (t === 0xB0) { knob(d[0] & 15, d[1], d[2], inp); return; }
    if (t === 0xD0) { pressure = 0.4 + 0.6 * d[1] / 127; return; }   // channel pressure (MPC "aftertouch")
    if (t === 0xA0) { pressure = 0.4 + 0.6 * d[2] / 127; return; }   // poly pressure
    if (t !== 0x90 && t !== 0x80) return;
    const noteNum = d[1], vel = t === 0x90 ? d[2] : 0, c = cfg();
    if (learning && vel > 0) { learning = false; c.base = noteNum; VJ.changed(); note('Got it: pad A01 sends note ' + noteNum + '. The other pads follow from there.'); rerender(); return; }
    const idx = noteNum - c.base;
    if (idx < 0 || idx >= 64) { if (vel > 0) note('Note ' + noteNum + ' from ' + inp.name + ' is outside the 4 banks (pad A01 = note ' + c.base + '). Press "Learn pad 1" and hit pad 1.'); return; }
    if (vel > 0) { if (Math.floor(idx / 16) !== c.bank) { c.bank = Math.floor(idx / 16); rerender(); } const w = hit(idx, vel / 127); note('Pad ' + label(idx) + ' · note ' + noteNum + ' · velocity ' + vel + (w ? ' · snapped +' + Math.round(w) + ' ms' : '') + ' · ' + inp.name + tileNote(idx, w)); }
    else up(idx);
  }
  /* ---------- the MPC's Q-Link knobs: the first 4 different knobs you turn become Size, Brightness, Length, Hue ---------- */
  const KNOBS = [['size', 'Size', 0.3, 2.5], ['bright', 'Brightness', 0.1, 1.5], ['len', 'Length', 0.25, 4], ['hue', 'Hue spin start', 0, 360]];
  function knob(ch, num, val, inp) {
    const c = cfg(); if (!c.knobs || typeof c.knobs !== 'object') c.knobs = {};
    const key = ch + ':' + num; let slot = c.knobs[key];
    if (slot == null) {
      if (!c.knobAuto) return;
      const used = new Set(Object.values(c.knobs)); slot = KNOBS.findIndex((_, i) => !used.has(i)); if (slot < 0) return; // all 4 taken: other knobs are left for MIDI Map
      c.knobs[key] = slot; VJ.changed(); note('Knob learned: CC ' + num + ' (channel ' + (ch + 1) + ') now sets ' + KNOBS[slot][1] + '.'); rerender();
    }
    const [k, , min, max] = KNOBS[slot], v = min + (val / 127) * (max - min);
    c[k] = Math.round(v * 1000) / 1000;
    const q = VJ.PARAMS && VJ.PARAMS.get('pads|' + k); if (q && q.el && q.el.isConnected) { q.el.value = c[k]; const out = q.el.nextElementSibling; if (out) out.textContent = k === 'hue' ? Math.round(c[k]) + '°' : k === 'bright' ? Math.round(c[k] * 100) + '%' : c[k].toFixed(2) + '×'; }
    clearTimeout(knob.t); knob.t = setTimeout(() => VJ.changed(), 400);
  }
  function attach() {
    if (!access) return; ports = [...access.inputs.values()];
    ports.forEach(inp => { if (!inp._vjPads) { inp._vjPads = true; inp.addEventListener('midimessage', (e) => onMsg(e, inp)); } });
    const using = ports.filter(wanted);
    portNote = !ports.length ? 'No MIDI device found. Plug the MPC One in with USB (see the steps below).' : using.length ? 'Listening to: ' + using.map(p => p.name).join(', ') : 'No matching device. Pick one in "Listen to".';
    rerender(true);
  }
  (async () => {
    if (!navigator.requestMIDIAccess) { portNote = 'MIDI is not available here. The on-screen pads and computer keys still work.'; return; }
    try { access = await navigator.requestMIDIAccess({ sysex: false }); access.addEventListener('statechange', attach); attach(); }
    catch (e) { portNote = 'MIDI was refused: ' + e.message; }
  })();

  /* ---------- computer keys: Z X C V / A S D F / Q W E R / 1 2 3 4 (bottom row first, like the MPC) ---------- */
  const keyDown = new Set();
  window.addEventListener('keydown', (e) => {
    const c = cfg(); if (!c.keys || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const t = e.target; if (t && t.closest && t.closest('input,textarea,select,[contenteditable="true"]')) return;
    const k = KEYS.indexOf(e.key.toLowerCase()); if (k < 0) return;
    e.preventDefault(); keyDown.add(k); const idx = c.bank * 16 + k, w = hit(idx, e.shiftKey ? 1 : 0.8); note('Pad ' + label(idx) + ' · key ' + e.key.toUpperCase() + tileNote(idx, w));
  });
  window.addEventListener('keyup', (e) => { const k = KEYS.indexOf(e.key.toLowerCase()); if (k < 0 || !keyDown.has(k)) return; keyDown.delete(k); up(cfg().bank * 16 + k); });
  window.addEventListener('blur', () => { [...heldPads.keys()].forEach(release); keyDown.clear(); });

  /* ---------- the tab ---------- */
  const label = (idx) => BANKS[Math.floor(idx / 16)] + String(idx % 16 + 1).padStart(2, '0');
  function padText(p) {
    if (!p || p.type === 'none') return '—';
    if (p.type === 'hit') { if (p.hit === 'words') { const w = String(p.text || 'SUBASHTON').split('/'); return '"' + w[0].trim() + (w.length > 1 ? '\u2026' : '') + '"'; } if (p.hit === 'logo') return p.logo === 'wordmark' ? 'Wordmark' : 'Logo'; return HIT_NAME[p.hit] || p.hit; }
    if (p.type === 'fx') return FX_NAME[p.fx] + ' (hold)';
    if (p.type === 'grp') { const nm = VJ.tileGroups && VJ.tileGroups.name(p.n || 1); return nm ? (p.n || 1) + ' · ' + nm : 'Group ' + (p.n || 1); }
    if (p.type === 'pat') { const t = tilesNow()[p.t]; return t ? 'Tile ' + (p.t + 1) + ' · ' + (t.name || 'Pattern') : 'no tile ' + (p.t + 1); }
    const L = S().layers[p.l], clip = L && L.clips[p.c];
    return (clip ? clip.name : 'empty') + ' · R' + (p.l + 1) + 'C' + (p.c + 1);
  }
  function padColor(p) { return p.type === 'hit' ? p.color : p.type === 'fx' ? '#b06cff' : p.type === 'clip' ? '#2a8cff' : p.type === 'pat' ? '#ffb02e' : p.type === 'grp' ? '#19d3e6' : '#333'; }
  let beatEl = null;
  function showBeat() {
    if (!beatEl || !beatEl.isConnected) return; const now = performance.now();
    beatEl.textContent = !+cfg().snap ? 'Snap is off: hits play the moment you press.' : beatFresh(now) ? '● Beat heard (' + Math.round(60000 / beatMs()) + ' BPM): hits land on the next ' + (cfg().snap === 4 ? 'beat' : '1/' + cfg().snap) + '.' : '○ No beat heard right now: hits play straight away until the music comes in.';
    beatEl.style.color = +cfg().snap && beatFresh(now) ? 'var(--accent)' : '';
  }
  setInterval(showBeat, 500);
  let body = null, mirror = {}, statusEl = null, lastEl = null, selected = 0;
  function note(t) { last = { text: t, at: Date.now() }; if (lastEl) lastEl.textContent = t; }
  function flashMirror(idx, down) { const b = mirror[idx]; if (b) b.classList.toggle('hit', !!down); }
  let rr = 0, wrapEl = null;
  const showing = () => !!(wrapEl && wrapEl.isConnected); // the tab body is shared by every tab: only redraw while OUR tab is the one in it
  function rerender(statusOnly) {
    if (statusOnly) { if (statusEl) statusEl.textContent = portNote; return; }
    if (!body || !body.isConnected || !showing()) return; if (rr) return; rr = requestAnimationFrame(() => { rr = 0; if (body && body.isConnected && showing()) { body.innerHTML = ''; render(body); } });
  }
  // tile pads on screen: lit while their tile is on, label = the tile's name. Kept right when the tile is switched by the mouse,
  // the Layers panel or the Launchpad ("state" message) and when tiles are added, copied, removed or renamed (no message: a look a few times a second).
  let pickSig = '', syncRaf = 0, syncTick = 0;
  const tileListSig = () => tilesNow().map(t => t.id + '\u0001' + t.name).join('|');
  function syncTiles() {
    if (!showing()) return; const c = cfg();
    for (let k = 0; k < 16; k++) {
      const idx = c.bank * 16 + k, p = c.pads[idx], b = mirror[idx]; if (!b || !p) continue;
      const isPat = p.type === 'pat', t = isPat ? tilesNow()[p.t] : null;
      if (p.type === 'grp') { b.classList.toggle('live', !!(VJ.tileGroups && VJ.tileGroups.allOn(p.n || 1))); b.classList.remove('gone'); const sp = b.querySelector('span'), txt = padText(p); if (sp && sp.textContent !== txt) sp.textContent = txt; continue; }
      b.classList.toggle('live', tileLive(t)); b.classList.toggle('gone', isPat && !t);
      if (isPat) { const sp = b.querySelector('span'), txt = padText(p); if (sp && sp.textContent !== txt) sp.textContent = txt; }
    }
    const sp = c.pads[selected]; if (sp && sp.type === 'pat') { const sig = tileListSig(); if (sig !== pickSig) { pickSig = sig; rerender(); } } // the "Which tile" list shows the names
  }
  VJ.on('tilegroups', () => { if (!syncRaf) syncRaf = requestAnimationFrame(() => { syncRaf = 0; syncTiles(); }); });
  VJ.on('state', () => { if (!syncRaf) syncRaf = requestAnimationFrame(() => { syncRaf = 0; syncTiles(); }); });
  VJ.onFrame(() => { if (++syncTick % 10 === 0) syncTiles(); });
  function render(b) {
    body = b; const c = cfg(); mirror = {};
    const wrap = wrapEl = el('div', 'mpc-wrap');
    // left: the 4x4 pads
    const left = el('div', 'mpc-left');
    const banks = el('div', 'mpc-banks');
    BANKS.forEach((n, i) => { const bb = el('button', 'mpc-bank' + (c.bank === i ? ' on' : ''), 'BANK ' + n); bb.onclick = () => { c.bank = i; VJ.changed(); rerender(); }; banks.appendChild(bb); });
    left.appendChild(banks);
    const grid = el('div', 'mpc-grid');
    for (let row = 3; row >= 0; row--) for (let col = 0; col < 4; col++) {
      const k = row * 4 + col, idx = c.bank * 16 + k, p = c.pads[idx];
      const pb = el('button', 'mpc-pad' + (idx === selected ? ' sel' : ''));
      pb.style.setProperty('--pc', padColor(p));
      pb.append(el('b', null, label(idx)), el('span', null, padText(p)), el('i', null, c.keys ? KEYS[k].toUpperCase() : ''));
      pb.onpointerdown = (e) => { e.preventDefault(); pb.setPointerCapture(e.pointerId); hit(idx, 0.85); if (selected !== idx) { selected = idx; rerender(); } };
      pb.onpointerup = pb.onpointercancel = () => up(idx);
      mirror[idx] = pb; grid.appendChild(pb);
    }
    left.appendChild(grid);
    left.appendChild(el('div', 'mpc-hint', 'Click or hold a pad to play it and edit it on the right. Keys: Q-R / A-F / Z-V (third row to bottom row; the number keys switch tile groups). Shift = full strength.'));
    lastEl = el('div', 'mpc-last', last.text); left.appendChild(lastEl);
    const fill = el('button', 'mpc-fill', 'Fill bank ' + BANKS[c.bank] + ' with the pattern tiles');
    fill.title = 'Pad 1 to 16 of this bank will switch tile 1 to 16 of the PATTERNS tab on and off. Asks first.';
    fill.onclick = () => {
      if (!canTiles()) { note('Pattern tiles are not part of this version.'); return; }
      if (!confirm('Set the 16 pads of bank ' + BANKS[c.bank] + ' to pattern tiles 1 to 16?\n\nPad 1 = tile 1, pad 2 = tile 2 and so on. What these 16 pads do now is replaced. The other banks are not touched.')) return;
      tilesFresh(); for (let k = 0; k < 16; k++) c.pads[c.bank * 16 + k] = { type: 'pat', t: k };
      VJ.changed(); note('Bank ' + BANKS[c.bank] + ': pads 1 to 16 now switch pattern tiles 1 to 16 on and off.'); rerender();
    };
    left.insertBefore(fill, grid); // right under the bank buttons: in view without scrolling the tab
    const gfill = el('button', 'mpc-fill', 'Pads 1-9 of bank ' + BANKS[c.bank] + ' = tile groups 1-9');
    gfill.title = 'Pad 1 to 9 of this bank will switch tile groups 1 to 9 (the number keys) on and off. Asks first.';
    gfill.onclick = () => {
      if (!VJ.tileGroups) { note('Tile groups are not part of this version.'); return; }
      if (!confirm('Set pads 1 to 9 of bank ' + BANKS[c.bank] + ' to tile groups 1 to 9?\n\nPad 1 = group 1 and so on. What these 9 pads do now is replaced. Pads 10 to 16 and the other banks are not touched.')) return;
      for (let k = 0; k < 9; k++) c.pads[c.bank * 16 + k] = { type: 'grp', n: k + 1 };
      VJ.changed(); note('Bank ' + BANKS[c.bank] + ': pads 1 to 9 now switch tile groups 1 to 9.'); rerender();
    };
    left.insertBefore(gfill, grid);
    left.appendChild(el('div', 'mpc-hint', 'Tile pads: tap = on, tap again = off. A lit pad means that tile is on. Pad 1 is bottom-left, like on the MPC.'));
    wrap.appendChild(left);

    // right: settings
    const side = el('div', 'mpc-side');
    statusEl = el('div', 'lp-status', portNote); side.appendChild(statusEl);
    VJ.toggleRow(side, 'MPC pads on', 'Pads play visuals on top of everything, straight to the output', () => on(), v => { S().features.pads = v; if (!v) [...heldPads.keys()].forEach(release); VJ.emit('feature', { k: 'pads', v }); document.querySelectorAll('#chips .chip').forEach(x => x.classList.toggle('on', VJ.feature(x.dataset.k))); });
    VJ.selectRow(side, 'Listen to', [['Auto (MPC / Akai first)', 'auto']].concat(ports.map(p => [p.name, p.name])), () => c.port, v => { c.port = v; attach(); });
    const br = el('div', 'row'); br.style.cssText = 'gap:6px;margin:4px 0';
    const bl = el('button', learning ? 'accent' : null, learning ? 'Now hit pad 1 on the MPC…' : 'Learn pad 1'); bl.title = 'If the wrong pads light up, press this and hit pad 1 (bottom-left) on bank A';
    bl.onclick = () => { learning = !learning; rerender(); };
    const b37 = el('button', c.base === 37 ? 'on' : null, 'Notes from 37 (MPC)'); b37.onclick = () => { c.base = 37; VJ.changed(); rerender(); };
    const b36 = el('button', c.base === 36 ? 'on' : null, 'Notes from 36 (C1)'); b36.onclick = () => { c.base = 36; VJ.changed(); rerender(); };
    br.append(bl, b37, b36); side.appendChild(br);

    // the selected pad
    const p = c.pads[selected];
    side.appendChild(el('div', 'ptitle', 'Pad ' + label(selected)));
    VJ.selectRow(side, 'Pad does', [['Visual hit', 'hit'], ['Effect while held', 'fx'], ['Play a grid clip', 'clip'], ['Pattern tile (tap on / tap off)', 'pat'], ['Tile group 1-9 (tap on / tap off)', 'grp'], ['Nothing', 'none']], () => p.type, v => {
      p.type = v; if (v === 'grp' && !(p.n >= 1)) p.n = 1; if (v === 'pat' && !(p.t >= 0)) p.t = 0; if (v === 'hit' && !p.hit) Object.assign(p, { hit: 'flash', color: '#ffffff', where: 'center', len: 1 }); if (v === 'fx' && !p.fx) p.fx = 'invert'; if (v === 'clip' && p.l == null) Object.assign(p, { l: 0, c: 0, mode: 'gate' }); rerender();
    });
    if (p.type === 'hit') {
      VJ.selectRow(side, 'Visual', HITS, () => p.hit, v => { p.hit = v; if (v === 'words' && !p.text) p.text = 'SUBASHTON'; rerender(); });
      if (p.hit === 'logo') {
        VJ.selectRow(side, 'Logo', [['Medallion (star tetrahedron)', 'medallion'], ['SUBASHTON wordmark', 'wordmark']], () => p.logo || 'medallion', v => { p.logo = v; });
        VJ.selectRow(side, 'Logo colours', [['Original', 'orig'], ['Pad colour (glows)', 'tint']], () => p.tint ? 'tint' : 'orig', v => { p.tint = v === 'tint'; });
      }
      if (p.hit === 'words') {
        const tr = el('div', 'ctlrow sel'); const ti = el('input'); ti.type = 'text'; ti.value = p.text || ''; ti.placeholder = 'SUBASHTON / DROP / BASS'; ti.style.width = '100%';
        ti.oninput = () => { p.text = ti.value; p._i = 0; VJ.changed(); const m = mirror[selected]; if (m) m.querySelector('span').textContent = padText(p); };
        ti.onkeydown = (e) => e.stopPropagation(); tr.append(el('label', null, 'Words'), ti); side.appendChild(tr);
        side.appendChild(el('div', 'mpc-hint', 'Split with / to cycle: each hit shows the next one.'));
        VJ.selectRow(side, 'Style', [['Punch (zooms in on the hit)', 'punch'], ['Matrix decode (letters lock in)', 'decode']], () => p.style || 'punch', v => { p.style = v; });
      }
      const cr = el('div', 'ctlrow sel'); const ci = el('input'); ci.type = 'color'; ci.value = p.color || '#ffffff'; ci.oninput = () => { p.color = ci.value; VJ.changed(); const m = mirror[selected]; if (m) m.style.setProperty('--pc', p.color); };
      const sw = el('div', 'mpc-sw'); COLORS.forEach(col => { const s = el('button'); s.style.background = col; s.onclick = () => { p.color = col; ci.value = col; ci.oninput(); }; sw.appendChild(s); });
      const cw = el('div'); cw.style.cssText = 'display:flex;gap:6px;align-items:center'; cw.append(ci, sw); cr.append(el('label', null, 'Colour'), cw); side.appendChild(cr);
      VJ.selectRow(side, 'Where', [['Middle of the screen', 'center'], ['Where the pad is (4 x 4 screen)', 'pad'], ['Random spot', 'random']], () => p.where || 'center', v => { p.where = v; });
      VJ.slider(side, 'Length', 0.25, 8, 0.25, () => p.len || 1, v => { p.len = v; }, v => v + (v === 1 ? ' beat' : ' beats'), 'pads|' + selected + '|len');
    } else if (p.type === 'fx') {
      VJ.selectRow(side, 'Effect', FXS, () => p.fx, v => { p.fx = v; rerender(); });
      side.appendChild(el('div', 'mpc-hint', 'Stays on while you hold the pad. Press harder (aftertouch) for more.'));
    } else if (p.type === 'clip') {
      const rows = S().layers.map((L, i) => [(i + 1) + ': ' + L.name, String(i)]);
      const cols = Array.from({ length: S().cols }, (_, i) => ['Column ' + (i + 1), String(i)]);
      VJ.selectRow(side, 'Row', rows, () => String(p.l), v => { p.l = +v; rerender(); });
      VJ.selectRow(side, 'Column', cols, () => String(p.c), v => { p.c = +v; rerender(); });
      VJ.selectRow(side, 'When hit', [['Plays while held', 'gate'], ['Plays for a set length', 'oneshot'], ['Tap on / tap off', 'toggle']], () => p.mode || 'gate', v => { p.mode = v; rerender(); });
      if (p.mode === 'oneshot') VJ.slider(side, 'Length', 0.25, 32, 0.25, () => p.len || 4, v => { p.len = v; }, v => v + ' beats', 'pads|' + selected + '|cliplen');
      const L = S().layers[p.l]; if (!L || !L.clips[p.c]) side.appendChild(el('div', 'mpc-hint', 'That grid spot is empty: drop a clip there first.'));
    } else if (p.type === 'grp') {
      const T = VJ.tileGroups, n = p.n || 1;
      VJ.selectRow(side, 'Which group', [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => [(T ? T.label(k) : 'Group ' + k) + (T && T.members(k).length ? ' (' + T.members(k).length + ' tiles)' : ' (empty)'), String(k)]), () => String(n), v => { p.n = +v; VJ.changed(); rerender(); });
      side.appendChild(el('div', 'mpc-hint', 'Tap the pad: every tile in group ' + n + ' switches on. Tap again: off. Same as pressing ' + n + ' on the keyboard. To fill a group: drag a box over tiles and press Ctrl + ' + n + ', or tap this pad and Shift + click tiles.'));
    } else if (p.type === 'pat') {
      const tl = tilesFresh(), cur = p.t >= 0 ? Math.floor(p.t) : 0, n = Math.max(16, tl.length, cur + 1);
      VJ.selectRow(side, 'Which tile', Array.from({ length: n }, (_, i) => ['Tile ' + (i + 1) + ': ' + (tl[i] ? tl[i].name || 'Pattern' : 'not there yet'), String(i)]), () => String(cur), v => { p.t = +v; rerender(); });
      side.appendChild(el('div', 'mpc-hint', !canTiles() ? 'Pattern tiles are not part of this version.' : tl[cur]
        ? 'Tap the pad: this tile of the PATTERNS tab switches on. Tap again: off. It is the same tile you click with the mouse, never a copy. The pad follows the tile\'s place in the grid (tile ' + (cur + 1) + '), not its name.'
        : 'There is no tile ' + (cur + 1) + ' right now (the PATTERNS tab has ' + tl.length + '). This pad does nothing until there is one.'));
    }
    pickSig = tileListSig();

    // whole-kit knobs (MIDI Map can learn them to the MPC's Q-Link knobs)
    side.appendChild(el('div', 'ptitle', 'MPC knobs'));
    const kn = el('div', 'mpc-knobs'); const byslot = {}; Object.entries(c.knobs || {}).forEach(([key, i]) => { byslot[i] = key; });
    KNOBS.forEach(([, name], i) => { const key = byslot[i]; const b = el('div', 'mpc-knob' + (key ? ' set' : ''), ''); b.append(el('b', null, 'Q' + (i + 1) + ' · ' + name), el('span', null, key ? 'CC ' + key.split(':')[1] : 'turn a knob')); kn.appendChild(b); });
    side.appendChild(kn);
    side.appendChild(el('div', 'mpc-hint', 'Turn the MPC knobs one at a time (Q1 first): each new knob takes the next job. Already set up and want a different order? Forget them and turn again.'));
    const kr = el('div', 'row'); kr.style.cssText = 'gap:6px';
    const kf = el('button', null, 'Forget knobs'); kf.onclick = () => { c.knobs = {}; VJ.changed(); note('Knobs forgotten: turn them again, Q1 first.'); rerender(); };
    const ka = el('button', c.knobAuto ? 'on' : null, c.knobAuto ? 'Auto-learn: on' : 'Auto-learn: off'); ka.title = 'Off = new knobs are ignored here (use MIDI Map instead)'; ka.onclick = () => { c.knobAuto = !c.knobAuto; VJ.changed(); rerender(); };
    kr.append(kf, ka); side.appendChild(kr);
    side.appendChild(el('div', 'ptitle', 'All pads'));
    VJ.slider(side, 'Size', 0.3, 2.5, 0.05, () => c.size, v => { c.size = v; }, v => v.toFixed(2) + '×', 'pads|size');
    VJ.slider(side, 'Brightness', 0.1, 1.5, 0.05, () => c.bright, v => { c.bright = v; }, v => Math.round(v * 100) + '%', 'pads|bright');
    VJ.slider(side, 'Length', 0.25, 4, 0.05, () => c.len, v => { c.len = v; }, v => v.toFixed(2) + '×', 'pads|len');
    VJ.slider(side, 'Hue spin start', 0, 360, 1, () => c.hue, v => { c.hue = v; }, v => v + '°', 'pads|hue');
    VJ.selectRow(side, 'Snap hits to the beat', [['Off (play the moment I hit)', '0'], ['1/16 of a beat (tight)', '16'], ['1/8 of a beat', '8'], ['Every beat', '4']], () => String(c.snap), v => { c.snap = +v; });
    beatEl = el('div', 'mpc-hint'); side.appendChild(beatEl); showBeat();
    VJ.toggleRow(side, 'Hit harder = bigger', 'Uses how hard you hit the pad (velocity)', () => c.vel, v => { c.vel = v; });
    VJ.toggleRow(side, 'Computer keys play pads', 'Q-R / A-F / Z-V, handy without the MPC (the number keys switch tile groups now, so pads 13-16 are mouse or MPC only)', () => c.keys, v => { c.keys = v; rerender(); });
    const rs = el('button', null, 'Reset all pads to the starter kit'); rs.onclick = () => { if (confirm('Put all 64 pads back to the starter kit?')) { c.pads = defaultPads(); VJ.changed(); rerender(); } }; side.appendChild(rs);
    side.appendChild(el('div', 'mpc-help', 'Setting up the MPC One: plug it into this PC with USB and close the MPC software on the PC (it grabs the pads). On the MPC: Menu → MIDI Control mode (firmware 2.11 or newer) — or make a MIDI track whose output is USB. Hit a pad: it lights up here. Banks A-D on the MPC switch the banks here. If the pads are off by one, press "Learn pad 1".'));
    wrap.appendChild(side);
    b.appendChild(wrap);
    syncTiles();
  }
  VJ.registerTab('pads', 'MPC Pads', render);

  const css = document.createElement('style');
  css.textContent = `
.mpc-wrap{display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start}
.mpc-left{display:flex;flex-direction:column;gap:8px}
.mpc-banks{display:flex;gap:6px}
.mpc-bank{flex:1;font-size:11px;padding:4px 6px}
.mpc-bank.on{border-color:var(--accent);color:var(--accent)}
.mpc-grid{display:grid;grid-template-columns:repeat(4,86px);gap:7px}
.mpc-pad{--pc:#19d3e6;position:relative;width:86px;height:70px;padding:6px;border-radius:8px;background:#121418;border:1px solid var(--line);display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;text-align:left;box-shadow:inset 0 -3px 0 color-mix(in srgb,var(--pc) 55%,transparent);transition:background .12s,box-shadow .12s;touch-action:none;user-select:none}
.mpc-pad b{font-size:10px;color:var(--dim)}
.mpc-pad span{font-size:10.5px;line-height:1.15;color:var(--text);overflow:hidden;max-height:2.4em}
.mpc-pad i{position:absolute;right:6px;top:5px;font-style:normal;font-size:9px;color:var(--dim)}
.mpc-pad.sel{border-color:var(--pc)}
.mpc-pad.live{background:color-mix(in srgb,var(--pc) 34%,#000);border-color:var(--pc);box-shadow:0 0 12px color-mix(in srgb,var(--pc) 65%,transparent),inset 0 -3px 0 var(--pc)}
.mpc-pad.live span,.mpc-pad.live b{color:#fff}
.mpc-pad.live::after{content:'ON';position:absolute;left:36px;top:5px;font-size:9px;font-weight:700;letter-spacing:1px;line-height:12px;color:#000;background:var(--pc);border-radius:3px;padding:0 4px}
.mpc-pad.gone span{color:var(--dim);font-style:italic}
.mpc-fill{align-self:stretch;font-size:11px;padding:4px 6px}
.mpc-pad.hit{background:color-mix(in srgb,var(--pc) 70%,#000);box-shadow:0 0 18px var(--pc),inset 0 0 0 1px #fff3;transition:none}
.mpc-pad.hit span,.mpc-pad.hit b{color:#fff}
.mpc-hint,.mpc-last{color:var(--dim);font-size:11px;max-width:370px;line-height:1.45}
.mpc-last{color:var(--accent)}
.mpc-side{display:flex;flex-direction:column;gap:6px;min-width:280px;max-width:440px;flex:1}
.mpc-knobs{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}.mpc-knob{border:1px dashed var(--line);border-radius:6px;padding:5px 8px;display:flex;flex-direction:column;font-size:11px}.mpc-knob span{color:var(--dim)}.mpc-knob.set{border-style:solid;border-color:var(--accent)}.mpc-knob.set span{color:var(--accent)}
.mpc-sw{display:flex;gap:4px}.mpc-sw button{width:18px;height:18px;padding:0;border-radius:50%;border:1px solid #fff4}
.mpc-help{color:var(--dim);font-size:11px;line-height:1.5;border:1px solid var(--line);border-radius:6px;padding:8px;margin-top:6px}`;
  document.head.appendChild(css);

  cfg();
  VJ.pads = { press, release, hit, up, cfg, active, label, onMsg, defaultPads, pending, _beat(t) { beatAt = t; }, snapDelay, knob, syncTiles };
})();
