// JACK IN: the big-screen renderer. One WebGL canvas: a paint-trail pass (fading light drawn by every finger) and one
// full-screen scene shader (scenes.js). It never talks to the network: page.js hands it the room's frames. Guest names
// are not drawn here at all (page.js draws them as canvas text). Quality adapts: if the frame rate stays low the
// canvas is rendered at a lower resolution and scaled up.
(function () {
  'use strict';
  const MAXG = 32;
  const hsl2rgb = (h) => { h = ((h % 360) + 360) % 360 / 360; const f = (n) => { const k = (n + h * 12) % 12; return 0.58 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)) * 0.9; }; const r = f(0), g = f(8), b = f(4); return [Math.max(0, r * 1.5 - .1), Math.max(0, g * 1.5 - .1), Math.max(0, b * 1.5 - .1)].map((v) => Math.min(1, v)); };

  function create(canvas) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    try { gl.getExtension('OES_standard_derivatives'); } catch (e) {} // (crisp pixel-wide lines in the scene shaders)
    const VS = 'attribute vec2 p; varying vec2 uv; void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }';
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const e = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error('shader: ' + e); } return s; };
    const prog = (fs) => { const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p)); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name); } return { p, u }; };
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // ---- trail pass: fades, then adds a soft line for every finger that is down ----
    const TRAIL = prog(`precision highp float; varying vec2 uv; uniform sampler2D uPrev; uniform vec2 uRes; uniform float uFade, uN, uK;
      uniform vec4 uB[32]; uniform vec3 uBC[32];
      float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0., 1.); return length(pa - ba * h); }
      void main() { vec3 c = max(texture2D(uPrev, uv).rgb * uFade - .004 * uK, 0.); vec2 p = (uv - .5) * vec2(uRes.x / uRes.y, 1.);
        for (int i = 0; i < 32; i++) { if (float(i) >= uN) break; vec4 b = uB[i]; float d = seg(p, b.xy, b.zw); c += uBC[i] * (exp(-d * d / .00005) * .9 + exp(-d * d / .0009) * .16) * uK * .1; }
        gl_FragColor = vec4(min(c, vec3(1.5)), 1.); }`);
    const progs = [];
    const scene = (i) => progs[i] || (progs[i] = prog(window.hsJackScenes.source(i)));

    let W = 2, H = 2, scale = 1, tex = [null, null], fbo = [null, null], tw = 2, th = 2, cur = 0;
    const makeTex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, tw, th, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    function buildTrail() {
      for (let i = 0; i < 2; i++) { if (tex[i]) gl.deleteTexture(tex[i]); if (fbo[i]) gl.deleteFramebuffer(fbo[i]); }
      tw = Math.max(2, Math.round(W / 2)); th = Math.max(2, Math.round(H / 2));
      for (let i = 0; i < 2; i++) { tex[i] = makeTex(); fbo[i] = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[i]); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex[i], 0); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    let css = [2, 2, 1], redo = false;
    const MAXPX = 2.1e6; // never render more than about 1920x1080 pixels; a bigger screen is scaled up
    function resize(cssW, cssH, dpr) {
      css = [cssW, cssH, dpr];
      let k = Math.min(dpr || 1, 1.5) * scale; const cap = Math.sqrt(MAXPX / Math.max(1, cssW * cssH)); if (k > cap) k = cap;
      const w = Math.max(2, Math.round(cssW * k)), h = Math.max(2, Math.round(cssH * k));
      if (w === W && h === H && tex[0]) return;
      W = w; H = h; canvas.width = W; canvas.height = H; buildTrail();
    }
    const aspect = () => W / H;

    // ---- the guests ----
    const guests = new Map(); // id -> { x, y (smoothed 0-1), tx, ty, down, hue, rgb, chg, last, px, py, name, glyph }
    let shocks = [], drop = null, sceneIdx = 0, sceneAt = 0, flashAt = -9, bpm = 112, beatT0 = 0, lastNow = 0;
    // Nothing on the stage may flash the whole screen more than 3 times a second, however many phones drop at once:
    // every flash goes through here, a flash that comes too soon is merged into the one still fading.
    const FLASH_GAP = .34, flashLog = []; let lastFlash = -9;
    const flash = (now) => { if (now - lastFlash < FLASH_GAP) return false; lastFlash = now; flashAt = now; flashLog.push(now); if (flashLog.length > 200) flashLog.shift(); return true; };
    let play = { ph: 'vis', g: null }, gE = 0, wallS = 0, outAt = -9, lastState = '', last0 = 1;
    const roster = (ro) => {
      const seen = new Set();
      for (const r of ro || []) {
        seen.add(r[0]); let g = guests.get(r[0]);
        if (!g) { g = { id: r[0], x: .5, y: .5, tx: .5, ty: .5, down: false, hue: r[2], rgb: hsl2rgb(r[2]), chg: 0, px: .5, py: .5, active: 0, fresh: true }; guests.set(r[0], g); }
        g.name = r[1]; g.hue = r[2]; g.rgb = hsl2rgb(r[2]); g.glyph = r[3]; g.wins = r[4]; g.on = !!r[5];
      }
      for (const id of [...guests.keys()]) if (!seen.has(id)) guests.delete(id);
    };
    // a guest who has not touched the screen yet waits at a spot of their own (spread round the stage), so a full room is not
    // one pile of marks in the middle; the first touch moves them to their finger
    const home = (id) => { const a = id * 2.39996 + .6, r = .1 + .22 * ((id * .618) % 1); return [.5 + r * 1.3 * Math.cos(a), .5 + r * 1.0 * Math.sin(a) + .02]; };
    function feed(fr, now) {
      if (fr.ro) roster(fr.ro);
      for (const g of guests.values()) { g.live = false; }
      for (const p of fr.pts || []) { const g = guests.get(p[0]); if (!g) continue; g.live = true; if (g.fresh) { g.x = g.tx = p[1]; g.y = g.ty = p[2]; g.px = g.x; g.py = g.y; g.fresh = false; } g.down = !!p[3]; g.chg = p[4]; if (g.down) { g.active = now; g.touched = true; } if (g.touched) { g.tx = p[1]; g.ty = p[2]; } else { const h = home(g.id); g.tx = h[0]; g.ty = h[1]; if (g.fresh2 === undefined) { g.fresh2 = 1; g.x = h[0]; g.y = h[1]; g.px = g.x; g.py = g.y; } } }
      for (const e of fr.ev || []) {
        const wx = (e.x - .5) * aspect(), wy = .5 - e.y;
        if (e.k === 'shock') { shocks.push({ x: wx, y: wy, t0: now, p: .5 + e.p * 1.4 }); if (shocks.length > 8) shocks.shift(); }
        else if (e.k === 'drop') { const p = Math.min(3.2, .8 + e.p * .7); if (flash(now)) drop = { x: wx, y: wy, t0: now, p }; else if (drop) drop.p = Math.max(drop.p, p * .9); }
        else if (e.k === 'scene') setScene(e.i, now);
        else if (e.k === 'join') { const g = guests.get(e.id); if (g) g.born = now; }
        else if (e.k === 'judge') { const g = guests.get(e.id); if (g && e.j === 'PERFECT') { shocks.push({ x: (g.tx - .5) * aspect(), y: .5 - g.ty, t0: now, p: .3 }); if (shocks.length > 8) shocks.shift(); } }
      }
      play = { ph: fr.ph, g: fr.game || null };
      if (fr.sc !== undefined && fr.sc !== sceneIdx) setScene(fr.sc, now);
    }
    function setScene(i, now) { if (i === sceneIdx || !(i >= 0 && i < window.hsJackScenes.ORDER.length)) return; sceneIdx = i; if (flash(now)) sceneAt = now; }
    // idle preview (nobody is connected): a few pretend fingers so the stage is never dead
    function demo(now, on) {
      if (!on) { for (const g of [...guests.values()]) if (g.demo) guests.delete(g.id); return; }
      for (let i = 0; i < 5; i++) {
        const id = -1 - i; let g = guests.get(id);
        if (!g) { g = { id, demo: true, x: .5, y: .5, tx: .5, ty: .5, hue: i * 72 + 120, rgb: hsl2rgb(i * 72 + 120), chg: 0, px: .5, py: .5, name: '', on: true, active: 0 }; guests.set(id, g); }
        const t = now * (.25 + i * .07) + i * 2; g.tx = .5 + .38 * Math.sin(t * 1.1 + i) * Math.cos(t * .37); g.ty = .5 + .36 * Math.sin(t * .83 + i * 1.7); g.down = true; g.live = true; g.active = now;
      }
    }

    // MERKABA: two interpenetrating tetrahedra, three nested layers, projected here (36 edges, 24 dots)
    const ME = new Float32Array(36 * 4), MD = new Float32Array(36), MV = new Float32Array(24 * 2);
    function merkaba(now, cx, cy, pulse) {
      const ay = now * .35 + cx * 2.5, ax = now * .23 + cy * 2.; let ne = 0;
      for (let L = 0; L < 3; L++) {
        const sc = (.36 - .1 * L) * pulse, dir = (L % 2) * 2 - 1, a1 = ay * dir + L, a2 = ax + L * .7;
        const c1 = Math.cos(a1), s1 = Math.sin(a1), c2 = Math.cos(a2), s2 = Math.sin(a2), pr = [], zs = [], par = [];
        for (let i = 0; i < 8; i++) {
          let x = (i % 2) * 2 - 1, y = (Math.floor(i / 2) % 2) * 2 - 1, z = Math.floor(i / 4) * 2 - 1; par.push(x * y * z);
          const x2 = c1 * x + s1 * z, z2 = -s1 * x + c1 * z; x = x2; z = z2;
          const y2 = c2 * y + s2 * z, z3 = -s2 * y + c2 * z; y = y2; z = z3;
          const k = 1 / (3.4 - z * .55); pr.push([x * k * sc * 3.1, y * k * sc * 3.1]); zs.push(z);
          MV[(L * 8 + i) * 2] = pr[i][0]; MV[(L * 8 + i) * 2 + 1] = pr[i][1];
        }
        for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) if (par[i] === par[j]) { ME.set([pr[i][0], pr[i][1], pr[j][0], pr[j][1]], ne * 4); MD[ne] = Math.max(.25, Math.min(1, .62 + .2 * (zs[i] + zs[j]))) + (par[i] > 0 ? 0 : 2); ne++; }
      }
    }
    const U = { P: new Float32Array(4), G: new Float32Array(MAXG * 4), GC: new Float32Array(MAXG * 3), B: new Float32Array(MAXG * 4), BC: new Float32Array(MAXG * 3), S: new Float32Array(32) };
    let adaptive = true, frames = 0, fpsT = 0, fps = 0, slow = 0, fast = 0, maxGap = 0, renderer = '';
    try { const e = gl.getExtension('WEBGL_debug_renderer_info'); renderer = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (e) { renderer = '?'; }

    function draw(now) {
      if (redo) { redo = false; resize(css[0], css[1], css[2]); }
      const gap = now - (lastNow || now); gap > maxGap && (maxGap = gap);
      const dt = Math.min(.1, gap); lastNow = now;
      const asp = aspect(); let n = 0, nb = 0, sx = 0, sy = 0;
      for (const g of guests.values()) {
        if (g.on === false || (!g.live && !g.demo)) continue;
        if (n >= MAXG) break;
        const k = 1 - Math.pow(.0005, dt); g.px = g.x; g.py = g.y; g.x += (g.tx - g.x) * k; g.y += (g.ty - g.y) * k;
        const wx = (g.x - .5) * asp, wy = .5 - g.y;
        U.G.set([wx, wy, g.down ? 1 : (now - g.active < .6 ? .3 : 0), g.chg || 0], n * 4); U.GC.set(g.rgb, n * 3);
        if (g.down && nb < MAXG) { U.B.set([wx, wy, (g.px - .5) * asp, .5 - g.py], nb * 4); U.BC.set(g.rgb.map((v) => v * (.8 + (g.chg || 0))), nb * 3); nb++; }
        sx += wx; sy += wy; n++;
      }
      // trail pass
      gl.viewport(0, 0, tw, th);
      const src = cur, dst = 1 - cur;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[dst]);
      gl.useProgram(TRAIL.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex[src]);
      gl.uniform1i(TRAIL.u.uPrev, 0); gl.uniform2f(TRAIL.u.uRes, tw, th); gl.uniform1f(TRAIL.u.uFade, Math.pow(.12, dt)); gl.uniform1f(TRAIL.u.uN, nb); gl.uniform1f(TRAIL.u.uK, Math.min(3, Math.max(.3, dt * 60))); // (light added per second, not per frame, so 30 fps and 140 fps look the same)
      gl.uniform4fv(TRAIL.u.uB, U.B); gl.uniform3fv(TRAIL.u.uBC, U.BC);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      cur = dst;
      // scene pass
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
      const P = scene(sceneIdx), u = P.u;
      gl.useProgram(P.p); gl.bindTexture(gl.TEXTURE_2D, tex[cur]); gl.uniform1i(u.uTrail, 0);
      gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uT, now); gl.uniform1f(u.uN, n);
      const bp = (((now - beatT0) * bpm / 60) % 1 + 1) % 1; gl.uniform1f(u.uBeat, Math.exp(-5 * bp));
      gl.uniform1f(u.uMood, Math.min(1, (now - sceneAt) * 1.1));
      let chg = 0; for (const g of guests.values()) chg += g.chg || 0; gl.uniform1f(u.uChg, Math.min(3, chg));
      gl.uniform1f(u.uFlash, Math.exp(-(now - flashAt) * 4.5) * .8);
      { const G = play.ph === 'game' ? play.g : null; let tgt = 0, a = 0, b = 0, w = -1, kind = 0; // kind 0 none, 1 tug, 2 beat, 3 last; a = the main value, b = how strongly it shows (last: how few are left standing), w = seconds since people went out
        if (G) { const s = G.s; if (G.k === 'tug') { kind = 1; tgt = s === 'play' || s === 'round' || s === 'over' ? 1 : s === 'count' ? .6 : .25; wallS += (-(G.rope || 0) - wallS) * (1 - Math.pow(.002, dt)); a = wallS; }
          else if (G.k === 'beat') { kind = 2; tgt = s === 'play' || s === 'count' ? 1 : .3; a = bp; }
          else if (G.k === 'last') { kind = 3; tgt = 1; if (G.alive && G.alive.length > last0) last0 = G.alive.length; a = G.s === 'call' ? Math.max(0, Math.min(1, G.left / Math.max(1, G.span))) : 0; b = 1 - (G.alive ? G.alive.length : 1) / Math.max(1, last0); if (G.s === 'resolve' && lastState !== 'resolve' && G.out && G.out.length) outAt = now; w = now - outAt < 1.6 ? now - outAt : -1; }
          else if (window.hsJack2 && window.hsJack2.play) { const q = window.hsJack2.play(G, now); if (q) [kind, tgt, a, w] = q; } // (games from page2.js)
          lastState = G.s; } else { last0 = 1; lastState = ''; wallS += (0 - wallS) * (1 - Math.pow(.01, dt)); }
        gE += (tgt - gE) * (1 - Math.exp(-dt * 4)); if (kind !== 3) b = gE;
        gl.uniform4f(u.uPlay, kind, a, b, w); }
      if (u.uE) { merkaba(now, n ? sx / n : 0, n ? sy / n : 0, 1 + .12 * Math.exp(-5 * bp) + .18 * Math.exp(-(now - flashAt) * 4.5)); gl.uniform4fv(u.uE, ME); gl.uniform1fv(u.uEd, MD); gl.uniform2fv(u.uV, MV); }
      gl.uniform4fv(u.uG, U.G); gl.uniform3fv(u.uGC, U.GC);
      shocks = shocks.filter((s) => now - s.t0 < 2.4);
      U.S.fill(0); for (let i = 0; i < 8; i++) { const s = shocks[i]; U.S.set(s ? [s.x, s.y, now - s.t0, s.p] : [0, 0, -1, 0], i * 4); }
      gl.uniform4fv(u.uS, U.S);
      if (drop && now - drop.t0 > 3.3) drop = null;
      gl.uniform4f(u.uD, drop ? drop.x : 0, drop ? drop.y : 0, drop ? now - drop.t0 : -1, drop ? drop.p : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // fps + adaptive quality
      frames++; if (now - fpsT >= 1) {
        fps = frames / (now - fpsT); const stalled = maxGap > .4; // (a covered or throttled window is not a slow GPU)
        frames = 0; fpsT = now; maxGap = 0;
        if (!stalled && fps < 38) { slow++; fast = 0; } else if (!stalled && fps > 58) { fast++; slow = 0; } else { slow = 0; fast = 0; }
        if (!adaptive) { slow = 0; fast = 0; }
        if (slow >= 3 && scale > .55) { scale = Math.max(.55, scale * .8); slow = 0; redo = true; }
        else if (fast >= 12 && scale < 1) { scale = Math.min(1, scale * 1.25); fast = 0; redo = true; }
      }
      return n;
    }
    // where a guest is on the overlay, in 0-1
    return {
      resize, feed, draw, setScene, demo, roster, guests, aspect,
      setBeat(b, t0) { bpm = b; beatT0 = t0; },
      get scene() { return sceneIdx; }, get fps() { return fps; }, get renderer() { return renderer; }, get scale() { return scale; }, get pixels() { return [W, H]; }, lower() { scale = .6; redo = true; }, setScale(k) { scale = k; redo = true; }, set adaptive(v) { adaptive = !!v; },
      get flashLog() { return flashLog; }, flash, resetFlash() { lastFlash = -9; flashLog.length = 0; drop = null; },
      get shaderCount() { return progs.filter(Boolean).length; },
      warm() { for (let i = 0; i < window.hsJackScenes.ORDER.length; i++) scene(i); },
      dispose() { try { gl.getExtension('WEBGL_lose_context') && gl.getExtension('WEBGL_lose_context').loseContext(); } catch (e) {} },
    };
  }
  window.hsJackStage = { create };
})();
