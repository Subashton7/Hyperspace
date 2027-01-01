'use strict';
// WINDOW SWARM (2026-11-26, Instagram round 1, item 4): the person in the picture shows only through dozens of small
// desktop-style windows that sit on their head, hands and body, hop to new spots on the beat and leave short fading
// stacks behind. Everything else is black (or a picture you pick).
// Our own effect and our own window design, inspired by the "segcam" look seen in a reel. Nothing was copied from it.
//
// How one frame is made:
//   1. CUT-OUT   cutout.js hands over a small, steady mask of the person (or of bright shapes).
//   2. WINDOWS   plain maths on the processor: every window is a little rectangle with a spring on it. Spots are
//                picked where the person is (more where they moved lately), one window follows the head. A hop is a
//                fast slide with a slight overshoot; while a window slides it drops copies that fade (the trail).
//   3. DRAW      one pass on the graphics card, all windows in one go. Each window is worked out in whole screen
//                pixels (frame, title bar, buttons, label, shadow), so it is crisp at any render size, and shows the
//                picture at its own spot, cut to the person with a soft edge.
(() => {
  const VJ = window.VJ; if (!VJ || !VJ.registerEffect) return;
  const el = VJ.el, B = VJ.beat;
  const P = (key, label, min, max, step, def) => ({ key, label, min, max, step, def });
  const SETS = [
    { name: 'SUBASHTON (cyan / pink / purple)', bar: '#12141c', barOn: '#1c2030', pane: '#06070a', line: '#2a2e3d', text: '#7e8698', textOn: '#eef2fa', acc: ['#19d3e6', '#ff3d9a', '#8a4dff'], tint: 0 },
    { name: 'SUBASHTON tinted (each window its own colour)', bar: '#12141c', barOn: '#1c2030', pane: '#050508', line: '#2a2e3d', text: '#7e8698', textOn: '#eef2fa', acc: ['#19d3e6', '#ff3d9a', '#8a4dff'], tint: 1 },
    { name: 'Matrix green', bar: '#03140a', barOn: '#072412', pane: '#000401', line: '#0d3d1e', text: '#2a9450', textOn: '#b8ffd0', acc: ['#00ff55', '#00ff55', '#7dffa6'], tint: 1 },
    { name: 'Graphite (plain grey)', bar: '#1a1b1e', barOn: '#292a2f', pane: '#070708', line: '#383940', text: '#85878f', textOn: '#f1f1f3', acc: ['#d8d9de', '#d8d9de', '#d8d9de'], tint: 0 },
    { name: 'Paper (light windows)', bar: '#cfccc2', barOn: '#eeebe1', pane: '#f4f1e8', line: '#8e8b82', text: '#77746c', textOn: '#1a1917', acc: ['#1a1917', '#ff3d9a', '#19a8b8'], tint: 0 }
  ];
  const PARAMS = [
    P('count', 'Window count', 6, 80, 1, 34),
    P('spread', 'Size spread (0 all alike, 1 tiny to huge)', 0, 1, 0.01, 0.6),
    P('rate', 'Jump rate (hops a second)', 0, 12, 0.1, 4),
    P('trail', 'Trail length', 0, 1, 0.01, 0.45),
    P('beat', 'Follows beat', 0, 1, 0.01, 0.7),
    P('col', 'Colours (0 SUBASHTON, 1 SUBASHTON tinted, 2 Matrix green, 3 Graphite, 4 Paper)', 0, SETS.length - 1, 1, 0),
    P('bg', 'Background (0 black, 1 your picture)', 0, 1, 1, 0),
    P('cut', 'Cut out (0 people: needs a people model, none installed; 1 bright shapes)', 0, 1, 1, 1)
  ];
  const info = { ready: false, why: '', windows: 0, ghosts: 0, mask: '', th: 0 };
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  const passThrough = { label: 'Window swarm', params: PARAMS, apply: () => null };
  if (!gl || !VJ.cutout) { info.why = !gl ? 'WebGL2 not available' : 'the cut-out module is missing'; console.warn('segcam: ' + info.why + ', effect is off'); VJ.registerEffect('segcam', passThrough); VJ.segcam = { info }; return; }

  /* ------------------------------------------------------------ shaders */
  const VERT = `#version 300 es
layout(location=0) in vec4 iR;      // left, top, width, height in whole screen pixels (y runs down)
layout(location=1) in vec4 iM;      // opacity, colour number, "in front" 0..1, shadow on/off
layout(location=2) in vec4 iC0; layout(location=3) in vec4 iC1; layout(location=4) in vec4 iC2;   // the 12 letters of the label
uniform vec2 res; uniform float margin;
out vec2 q; flat out vec4 R, M, C0, C1, C2;
void main(){
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  float mg = iM.w > 0.5 ? margin : 1.0;
  vec2 p = iR.xy - mg + c * (iR.zw + 2.0 * mg);
  q = p - iR.xy; R = iR; M = iM; C0 = iC0; C1 = iC1; C2 = iC2;
  gl_Position = vec4(p.x / res.x * 2.0 - 1.0, 1.0 - p.y / res.y * 2.0, 0.0, 1.0);
}`;
  const FRAG = `#version 300 es
precision highp float;
in vec2 q; flat in vec4 R, M, C0, C1, C2; out vec4 o;
uniform vec2 res, maskSize; uniform sampler2D cam, mask, glyph;
uniform float th, rad, margin, tint, nGlyph, cw;
uniform vec3 bar, barOn, pane, line, text, textOn, acc[3];
const vec3 LV = vec3(0.299, 0.587, 0.114);
float sdRR(vec2 p, vec2 b, float r){ vec2 d = abs(p) - b + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
float smoothMask(vec2 uv){                                  // smooth (bicubic) read of the small mask, so its edge is a clean curve
  vec2 sz = maskSize, st = uv * sz - 0.5, i = floor(st), f = st - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w2 = (1.0 + 3.0 * f + 3.0 * f * f - 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3, h0 = (i - 0.5 + w1 / g0) / sz, h1 = (i + 1.5 + w3 / g1) / sz;
  return (texture(mask, vec2(h0.x, h0.y)).r * g0.x + texture(mask, vec2(h1.x, h0.y)).r * g1.x) * g0.y + (texture(mask, vec2(h0.x, h1.y)).r * g0.x + texture(mask, vec2(h1.x, h1.y)).r * g1.x) * g1.y; }
float letter(int i){ return i < 4 ? C0[i] : (i < 8 ? C1[i - 4] : C2[i - 8]); }
void main(){
  vec2 sz = R.zw, p = q - sz * 0.5;
  float d = sdRR(p, sz * 0.5, rad);
  float cov = clamp(0.5 - d, 0.0, 1.0);
  float sh = 0.0;
  if (M.w > 0.5) { float ds = sdRR(p - vec2(0.0, margin * 0.22), sz * 0.5, rad); float s = 1.0 - smoothstep(-margin * 0.35, margin * 0.78, ds); sh = s * s * 0.55; }
  if (cov <= 0.0 && sh < 0.004) discard;
  vec3 A = acc[int(M.y + 0.5)]; float fo = M.z;
  vec3 col;
  if (q.y < th) {                                            // title bar
    col = mix(bar, barOn, fo) * (1.10 - 0.18 * q.y / th);
    vec3 tc = mix(text, textOn, fo);
    float chip = th * 0.36;                                  // small colour chip at the left
    col = mix(col, mix(mix(bar, A, 0.5), A, fo), clamp(0.5 - sdRR(q - vec2(th * 0.52, th * 0.5), vec2(chip * 0.5), chip * 0.28), 0.0, 1.0));
    bool wide = sz.x > th * 4.6;
    float bs = th * 0.30, lw = max(1.0, th * 0.055);         // buttons at the right: close, and on wider windows a box and a dash
    vec2 qb = q - vec2(sz.x - th * 0.56, th * 0.5);
    float a = clamp(lw * 0.5 + 0.5 - min(seg(qb, vec2(-bs, -bs) * 0.5, vec2(bs, bs) * 0.5), seg(qb, vec2(-bs, bs) * 0.5, vec2(bs, -bs) * 0.5)), 0.0, 1.0);
    if (wide) { a = max(a, 0.8 * clamp(lw * 0.5 + 0.5 - abs(sdRR(qb + vec2(th * 0.64, 0.0), vec2(bs * 0.5), 1.0)), 0.0, 1.0));
      a = max(a, 0.8 * clamp(lw * 0.5 + 0.5 - seg(qb + vec2(th * 1.28, 0.0), vec2(-bs * 0.5, bs * 0.42), vec2(bs * 0.5, bs * 0.42)), 0.0, 1.0)); }
    col = mix(col, tc, a * 0.9);
    float tx = floor(th * 0.98), right = sz.x - (wide ? th * 2.3 : th * 1.0);   // label, cut off where the buttons start
    float gx = (q.x - tx) / cw; int gi = int(floor(gx));
    if (gx >= 0.0 && gi < 12 && tx + float(gi + 1) * cw <= right) { float c = letter(gi); if (c >= 0.0) col = mix(col, tc, texture(glyph, vec2((c + fract(gx)) / nGlyph, q.y / th)).r); }
    col = mix(col, line, step(th - 1.0, q.y));
  } else {                                                   // the picture at this spot, cut to the person
    vec2 uv = gl_FragCoord.xy / res;
    vec3 c = texture(cam, uv).rgb;
    float m = smoothstep(0.32, 0.68, smoothMask(vec2(uv.x, 1.0 - uv.y)));
    if (tint > 0.0) { float l = dot(c, LV); vec3 t = mix(A * 0.05, A, smoothstep(0.02, 0.72, l)); t = mix(t, vec3(1.0), smoothstep(0.70, 1.0, l) * 0.6); c = mix(c, t, tint); }
    col = mix(pane, c, m);
  }
  col = mix(col, mix(line, A, fo * 0.6), clamp(d + 1.5, 0.0, 1.0));   // one-pixel frame; lights up in the window's colour while it is in front
  o = vec4(col * cov * M.x, (cov + sh * (1.0 - cov)) * M.x);
}`;
  const BG_VERT = '#version 300 es\nvoid main(){ vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)); gl_Position = vec4(c * 2.0 - 1.0, 0.0, 1.0); }';
  const BG_FRAG = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D img; uniform vec2 res, isz;
void main(){ vec2 uv = gl_FragCoord.xy / res; float ra = res.x / res.y, ia = isz.x / isz.y; vec2 s = ra > ia ? vec2(1.0, ia / ra) : vec2(ra / ia, 1.0); o = vec4(texture(img, (uv - 0.5) * s + 0.5).rgb, 1.0); }`;

  /* ------------------------------------------------------------ GL plumbing */
  const MAXI = 256, STRIDE = 20;
  const GLYPHS = 'abcdefghijklmnopqrstuvwxyz0123456789· ';
  let prog, bgProg, vao, ibuf, texCam, texMask, texGlyph, texBg, U, BU, glyphTh = 0, glyphCw = 0, maskTag = '', bgTag = '', bgSize = [1, 1];
  const inst = new Float32Array(MAXI * STRIDE);
  function compile(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { if (!gl.isContextLost()) console.error('segcam shader error', gl.getShaderInfoLog(s)); return null; } return s; }
  function program(vsrc, fsrc) {
    const vs = compile(gl.VERTEX_SHADER, vsrc), fs = compile(gl.FRAGMENT_SHADER, fsrc); if (!vs || !fs) return null;
    const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.error('segcam link error', gl.getProgramInfoLog(pr)); return null; }
    return pr;
  }
  function tex(filter) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; }
  function setup() {
    info.ready = false; glyphTh = 0; maskTag = ''; bgTag = '';
    prog = program(VERT, FRAG); bgProg = program(BG_VERT, BG_FRAG); if (!prog || !bgProg) { info.why = 'shader error'; return; }
    U = {}; ['res', 'maskSize', 'cam', 'mask', 'glyph', 'th', 'rad', 'margin', 'tint', 'nGlyph', 'cw', 'bar', 'barOn', 'pane', 'line', 'text', 'textOn', 'acc'].forEach(n => { U[n] = gl.getUniformLocation(prog, n); });
    BU = { img: gl.getUniformLocation(bgProg, 'img'), res: gl.getUniformLocation(bgProg, 'res'), isz: gl.getUniformLocation(bgProg, 'isz') };
    vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    ibuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ibuf); gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 5; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE * 4, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    texCam = tex(gl.LINEAR); texMask = tex(gl.LINEAR); texGlyph = tex(gl.NEAREST); texBg = tex(gl.LINEAR);
    info.ready = true; info.why = '';
  }
  setup();
  // the letters for the labels, drawn once at exactly the title-bar height in screen pixels (so they are never scaled)
  function glyphs(th) {
    if (glyphTh === th) return;
    const px = Math.max(8, Math.round(th * 0.56)), c = document.createElement('canvas'), g = c.getContext('2d');
    const font = '600 ' + px + 'px "Cascadia Mono", Consolas, "Lucida Console", monospace'; g.font = font;
    const cw = Math.max(5, Math.ceil(g.measureText('0').width)); c.width = cw * GLYPHS.length; c.height = th;
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.font = font; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < GLYPHS.length; i++) g.fillText(GLYPHS[i], i * cw + cw / 2, th / 2 + Math.max(1, Math.round(th * 0.04)));
    gl.bindTexture(gl.TEXTURE_2D, texGlyph); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    glyphTh = th; glyphCw = cw;
  }
  const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  SETS.forEach(s => { s._ = { bar: hex(s.bar), barOn: hex(s.barOn), pane: hex(s.pane), line: hex(s.line), text: hex(s.text), textOn: hex(s.textOn), acc: new Float32Array([].concat(hex(s.acc[0]), hex(s.acc[1]), hex(s.acc[2]))) }; });
  // the background picture the user picked
  const imgs = new Map();
  function bgImage(url) { let im = imgs.get(url); if (!im) { im = new Image(); im.src = url; imgs.set(url, im); if (imgs.size > 6) imgs.delete(imgs.keys().next().value); } return im.complete && im.naturalWidth ? im : null; }

  /* ------------------------------------------------------------ the windows (plain maths, units: 1 = picture height) */
  const states = new Map();
  const rnd = Math.random;
  function newState(now) { return { wins: [], ghosts: [], last: now, count: null, beatT: -1e9, hopAcc: 0, serial: { head: 0, move: 0, body: 0 }, z: 1, kick: 0, scale: 0.6, mv: -1, cum: null, total: 0, gone: 0, revealAcc: 0 }; }
  function newWin() { return { x: 0, y: 0, w: 0.1, h: 0.1, tx: 0, ty: 0, tw: 0.1, th: 0.1, vx: 0, vy: 0, vw: 0, vh: 0, sc: 1, vs: 0, a: 0, show: false, acc: (rnd() * 3) | 0, focus: 0, z: 0, kind: 'body', chars: new Float32Array(12).fill(-1), emptyT: 0, gT: 0, hopT: 0 }; }
  function label(st, w, kind) {
    w.kind = kind; const n = (st.serial[kind] = (st.serial[kind] + 1) % 10000), s = kind + '·' + String(n).padStart(kind === 'head' ? 3 : 4, '0');
    for (let i = 0; i < 12; i++) w.chars[i] = i < s.length ? GLYPHS.indexOf(s[i]) : -1;
  }
  // how much of a rectangle (in picture-height units) is person, from the coarse map
  function cover(M, asp, x, y, w, h) {
    let s = 0; for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const gx = Math.floor((x + w * (0.2 + 0.3 * i)) / asp * M.gw), gy = Math.floor((y + h * (0.2 + 0.3 * j)) * M.gh);
      if (gx >= 0 && gy >= 0 && gx < M.gw && gy < M.gh) s += M.grid[gy * M.gw + gx]; }
    return s / 9;
  }
  function weights(st, M) {                      // where windows may land: on the person, more where they moved lately
    const n = M.gw * M.gh; if (!st.cum || st.cum.length !== n) st.cum = new Float32Array(n);
    let t = 0; for (let j = 0; j < n; j++) { if (M.grid[j] > 0.45) t += 0.25 + 2.5 * M.motion[j]; st.cum[j] = t; } st.total = t;
  }
  function pick(st, M, asp, w, ww, hh, thN, near) {
    if (!(st.total > 0)) return false;
    let best = null, bs = -1e9;
    for (let k = 0; k < 7; k++) {
      const r = rnd() * st.total; let lo = 0, hi = st.cum.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (st.cum[mid] < r) lo = mid + 1; else hi = mid; }
      const gx = lo % M.gw, gy = (lo / M.gw) | 0, cx = (gx + rnd()) / M.gw * asp, cy = (gy + rnd()) / M.gh;
      let x = cx - ww / 2 + (rnd() - 0.5) * ww * 0.3, y = cy - (hh + thN) / 2 + (rnd() - 0.5) * hh * 0.3;
      x = Math.max(-ww * 0.15, Math.min(asp - ww * 0.85, x)); y = Math.max(0, Math.min(1 - hh * 0.85, y));
      let nd = 9; for (let i = 0; i < st.wins.length; i++) { const o = st.wins[i]; if (o === w || !o.show) continue; const d = Math.hypot(o.tx + o.tw / 2 - (x + ww / 2), o.ty + o.th / 2 - (y + hh / 2)); if (d < nd) nd = d; }
      let s = cover(M, asp, x, y + thN, ww, hh - thN) * 1.6 + 0.5 * Math.min(1, nd / (ww * 0.6)) + rnd() * 0.12;
      if (near) s -= Math.hypot(near[0] - (x + ww / 2), near[1] - (y + hh / 2)) * 2.2;
      if (s > bs) { bs = s; best = [x, y, M.motion[lo] > 0.22 ? 'move' : 'body']; }
    }
    w.tx = best[0]; w.ty = best[1]; w.tw = ww; w.th = hh; label(st, w, best[2]); return true;
  }
  function sizeFor(st, p, thN) {
    const s = st.scale, sp = p.spread, wmin = Math.max(0.05, s * (0.15 - 0.075 * sp)), wmax = Math.max(wmin, s * (0.17 + 0.43 * sp));
    const ww = wmin * Math.pow(wmax / wmin, Math.pow(rnd(), 1.7)), r = 0.62 + rnd() * 0.72;
    return [ww, ww * r + thN];
  }
  function ghost(st, w, a0, life, now) { if (life <= 0) return; if (st.ghosts.length >= 150) st.ghosts.shift(); st.ghosts.push({ x: w.x, y: w.y, w: w.w, h: w.h, acc: w.acc, chars: w.chars.slice(), t0: now, life, a0: a0 * w.a }); }
  function hop(st, M, asp, w, p, thN, now, life) {
    const sz = sizeFor(st, p, thN), short = rnd() < 0.7 && w.show;
    if (!pick(st, M, asp, w, sz[0], sz[1], thN, short ? [w.tx + w.tw / 2, w.ty + w.th / 2] : null)) return;
    if (w.show) ghost(st, w, 0.8, life, now);
    else { w.x = w.tx; w.y = w.ty; w.w = w.tw; w.h = w.th; w.vx = w.vy = w.vw = w.vh = 0; w.sc = 0.8; w.vs = 0; w.show = true; }   // first time: pops in where it lands
    w.focus = 1; w.z = st.z++; w.emptyT = 0; w.hopT = now; w.s0 = st.scale; w.redo = false;
  }
  function step(st, M, p, now, asp, thN) {
    const dt = Math.min(0.1, Math.max(0.001, (now - st.last) / 1000)); st.last = now;
    const count = Math.max(1, Math.min(80, Math.round(p.count))), beat = Math.max(0, Math.min(1, p.beat)), wins = st.wins;
    const life = p.trail > 0 ? 0.08 + p.trail * 1.1 : 0;
    while (wins.length < count) wins.push(newWin()); if (wins.length > count) wins.length = count;
    const ease = (tau) => 1 - Math.exp(-dt / tau);
    const kt = Math.min(1.5, (B.pulse || 0) * beat); st.kick += (kt - st.kick) * ease(kt > st.kick ? 0.035 : 0.13);
    const person = !!M && !!M.box && M.area > 0.004;
    if (person) {
      st.gone = 0;
      st.scale += (Math.max(0.3, Math.min(1.15, Math.sqrt(M.area * asp) * 1.25)) - st.scale) * (st.mv < 0 ? 1 : ease(0.6));
      const fresh = M.version !== st.mv; if (fresh) { weights(st, M); st.dtMask = st.tMask ? Math.min(0.3, (now - st.tMask) / 1000) : 0; st.tMask = now; st.mv = M.version; }
      // window 0 follows the head
      const hw = wins[0], hd = M.head;
      if (hd && fresh) {
        const tw = Math.max(0.09, Math.min(0.6, hd.w * asp * 1.2)), th2 = Math.max(tw * 0.9, hd.h * 1.25) + thN, tx = hd.x * asp - tw / 2, ty = Math.max(0, hd.y - th2 / 2 - thN * 0.3);
        const far = Math.hypot(tx - hw.tx, ty - hw.ty), tol = 0.6 / M.gh;
        if (!hw.show || hw.kind !== 'head') { hw.tx = tx; hw.ty = ty; hw.tw = tw; hw.th = th2; label(st, hw, 'head'); if (!hw.show) { hw.x = tx; hw.y = ty; hw.w = tw; hw.h = th2; hw.vx = hw.vy = hw.vw = hw.vh = 0; hw.sc = 0.8; hw.vs = 0; hw.show = true; } hw.focus = 1; hw.z = st.z++; }
        else if (far > tol || Math.abs(tw - hw.tw) > tol * 1.5) { if (far > 0.12) { label(st, hw, 'head'); hw.z = st.z++; hw.focus = 1; } hw.tx = tx; hw.ty = ty; hw.tw = tw; hw.th = th2; }
      }
      // windows appear a few at a time, not all in one frame
      st.revealAcc = Math.min(count, st.revealAcc + dt * count * 6);
      for (let i = hd ? 1 : 0; i < count && st.revealAcc >= 1; i++) if (!wins[i].show) { hop(st, M, asp, wins[i], p, thN, now, life); st.revealAcc--; }
      // hops: free-running at the jump rate; with music, gathered onto the beats
      if (st.count === null) st.count = B.count;
      const others = []; for (let i = hd ? 1 : 0; i < count; i++) if (wins[i].show) others.push(wins[i]);
      if (B.count !== st.count) { st.count = B.count;
        if (beat > 0 && others.length) { st.beatT = now; others.sort((a, b) => a.hopT - b.hopT); const n = Math.max(1, Math.round(others.length * 0.35 * beat)); for (let i = 0; i < n; i++) hop(st, M, asp, others[i], p, thN, now, life); } }
      st.hopAcc = Math.min(8, st.hopAcc + dt * p.rate * (now - st.beatT < 1500 ? 1 - 0.7 * beat : 1));
      while (st.hopAcc >= 1 && others.length) { st.hopAcc--; hop(st, M, asp, others[(rnd() * others.length) | 0], p, thN, now, life); }
      // a window the person has (mostly) walked out of moves back onto them
      if (fresh) for (let i = hd ? 1 : 0; i < count; i++) { const w = wins[i]; if (!w.show) continue;
        if (cover(M, asp, w.tx, w.ty + thN, w.tw, w.th - thN) < 0.22) { w.emptyT += st.dtMask; if (w.emptyT > 0.15) hop(st, M, asp, w, p, thN, now, life); } else w.emptyT = 0; }
      // the Size spread slider moved, or the person is now much nearer or further: windows take their new size a few at a time
      if (st.spread !== p.spread) { if (st.spread != null) for (let i = 0; i < count; i++) wins[i].redo = true; st.spread = p.spread; }
      st.redoAcc = Math.min(6, (st.redoAcc || 0) + dt * count * 3);
      for (let i = hd ? 1 : 0; i < count && st.redoAcc >= 1; i++) { const w = wins[i]; if (w.show && (w.redo || Math.abs(st.scale / (w.s0 || st.scale) - 1) > 0.28)) { hop(st, M, asp, w, p, thN, now, life); st.redoAcc--; } }
    } else if (M || st.mv >= 0) { st.gone += dt; if (st.gone > 0.25) for (let i = 0; i < wins.length; i++) wins[i].show = false; }
    // springs: quick, with a slight overshoot (about 6%), settled in under a fifth of a second
    const om = 34, zeta = 0.66;
    for (let left = dt; left > 1e-5;) { const h = Math.min(left, 0.004); left -= h;
      for (let i = 0; i < wins.length; i++) { const w = wins[i];
        w.vx += (om * om * (w.tx - w.x) - 2 * zeta * om * w.vx) * h; w.x += w.vx * h; w.vy += (om * om * (w.ty - w.y) - 2 * zeta * om * w.vy) * h; w.y += w.vy * h;
        w.vw += (om * om * (w.tw - w.w) - 2 * zeta * om * w.vw) * h; w.w += w.vw * h; w.vh += (om * om * (w.th - w.h) - 2 * zeta * om * w.vh) * h; w.h += w.vh * h;
        w.vs += (om * om * (1 - w.sc) - 2 * zeta * om * w.vs) * h; w.sc += w.vs * h; } }
    for (let i = 0; i < wins.length; i++) { const w = wins[i];
      w.a += ((w.show ? 1 : 0) - w.a) * ease(w.show ? 0.04 : 0.09); if (w.a < 0.004) w.a = 0;
      w.focus *= Math.exp(-dt / 0.45);
      if (life > 0 && w.a > 0.2 && now - w.gT > 26 && Math.hypot(w.vx, w.vy) > 0.55) { w.gT = now; ghost(st, w, 0.55, life, now); } }
    const gs = st.ghosts; let k = 0; for (let i = 0; i < gs.length; i++) { const g = gs[i], age = (now - g.t0) / 1000; if (age < g.life) { const f = 1 - age / g.life; g.a = g.a0 * f * f; gs[k++] = g; } } gs.length = k;
  }

  /* ------------------------------------------------------------ the effect */
  function put(n, X, Y, W2, H2, a, acc, focus, shadow, chars) { const o = n * STRIDE; inst[o] = X; inst[o + 1] = Y; inst[o + 2] = W2; inst[o + 3] = H2; inst[o + 4] = a; inst[o + 5] = acc; inst[o + 6] = focus; inst[o + 7] = shadow; inst.set(chars, o + 8); }
  const order = [];
  function apply(src, W, H, p, now, key) {
    if (!info.ready || gl.isContextLost()) return null;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    let st = states.get(key); if (!st) { st = newState(now); states.set(key, st); }
    const asp = W / H, th = Math.max(12, Math.round(H * 0.0215)), thN = th / H, rad = Math.max(3, Math.round(H * 0.0065)), margin = Math.max(8, Math.round(H * 0.03));
    const M = VJ.cutout.mask(src, 'segcam:' + key, now, { mode: p.cut >= 0.5 ? 'bright' : 'person' });
    info.mask = M ? M.mode : ''; info.th = th;
    step(st, M, p, now, asp, thN); st.used = now;
    const set = SETS[Math.max(0, Math.min(SETS.length - 1, Math.round(p.col)))], C = set._;

    // background: true black, or the user's picture (filled edge to edge, never stretched)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindVertexArray(vao);
    const im = p.bg >= 0.5 && p.bgUrl ? bgImage(p.bgUrl) : null;
    if (im) {
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, texBg);
      if (bgTag !== p.bgUrl) { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); bgTag = p.bgUrl; bgSize = [im.naturalWidth, im.naturalHeight]; }
      gl.useProgram(bgProg); gl.uniform1i(BU.img, 3); gl.uniform2f(BU.res, W, H); gl.uniform2f(BU.isz, bgSize[0], bgSize[1]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // the windows: trail copies first (oldest at the back), then the windows themselves, back to front
    let n = 0;
    for (let i = 0; i < st.ghosts.length && n < MAXI; i++) { const g = st.ghosts[i]; if (g.a < 0.01) continue; put(n++, Math.round(g.x * H), Math.round(g.y * H), Math.max(th * 2, Math.round(g.w * H)), Math.max(th * 2, Math.round(g.h * H)), g.a, g.acc, 0, 0, g.chars); }
    info.ghosts = n;
    order.length = 0; for (let i = 0; i < st.wins.length; i++) if (st.wins[i].a > 0) order.push(st.wins[i]); order.sort((a, b) => a.z - b.z);
    for (let i = 0; i < order.length && n < MAXI; i++) { const w = order[i], sc = w.sc * (1 + st.kick * 0.03 * (0.4 + w.focus)), ww = Math.max(th * 2.4, Math.round(w.w * sc * H)), hh = Math.max(th * 2.4, Math.round(w.h * sc * H));
      put(n++, Math.round((w.x + w.w / 2) * H - ww / 2), Math.round((w.y + w.h / 2) * H - hh / 2), ww, hh, w.a, w.acc, Math.min(1, w.focus), 1, w.chars); }
    info.windows = order.length;
    if (n && M) {
      glyphs(th);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texCam); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texMask);
      const tag = key + ':' + M.version + ':' + M.w + 'x' + M.h;
      if (maskTag !== tag) { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, M.w, M.h, 0, gl.RED, gl.UNSIGNED_BYTE, M.data); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); maskTag = tag; }
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texGlyph);
      gl.useProgram(prog);
      gl.uniform2f(U.res, W, H); gl.uniform2f(U.maskSize, M.w, M.h); gl.uniform1i(U.cam, 0); gl.uniform1i(U.mask, 1); gl.uniform1i(U.glyph, 2);
      gl.uniform1f(U.th, th); gl.uniform1f(U.rad, rad); gl.uniform1f(U.margin, margin); gl.uniform1f(U.tint, set.tint); gl.uniform1f(U.nGlyph, GLYPHS.length); gl.uniform1f(U.cw, glyphCw);
      gl.uniform3fv(U.bar, C.bar); gl.uniform3fv(U.barOn, C.barOn); gl.uniform3fv(U.pane, C.pane); gl.uniform3fv(U.line, C.line); gl.uniform3fv(U.text, C.text); gl.uniform3fv(U.textOn, C.textOn); gl.uniform3fv(U.acc, C.acc);
      gl.bindBuffer(gl.ARRAY_BUFFER, ibuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, n * STRIDE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null); gl.activeTexture(gl.TEXTURE0);
    return cv;
  }
  VJ.registerEffect('segcam', { label: 'Window swarm', params: PARAMS, apply });
  // a project that already has the swarm on a clip or layer: get the people model ready a moment after the app has started
  setTimeout(() => { try { const S = VJ.S, has = (c) => (c || []).some(e => e.id === 'segcam'); if (S.layers.some(L => has(L.chain) || L.clips.some(c => c && has(c.chain)))) VJ.cutout.load(); } catch (e) {} }, 2500);
  VJ.onFrame((now) => { states.forEach((st, key) => { if (now - st.used > 2000) { states.delete(key); VJ.cutout.release('segcam:' + key); } }); });
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); info.ready = false; if (VJ.gpuLost) VJ.gpuLost('Window swarm WebGL'); });
  cv.addEventListener('webglcontextrestored', () => { setup(); console.warn('segcam: WebGL restored, effect rebuilt'); });

  /* ------------------------------------------------------------ Windows tab */
  function target() {
    const S = VJ.S, sel = S.sel;
    if (sel.type === 'clip') { const clip = S.layers[sel.l] && S.layers[sel.l].clips[sel.c]; if (clip) return { owner: clip, name: 'clip "' + clip.name + '"' }; }
    if (sel.type === 'layer' && S.layers[sel.l]) return { owner: S.layers[sel.l], name: S.layers[sel.l].name };
    return null;
  }
  const num = (v, d) => (v == null || isNaN(v) ? d : +v);
  VJ.registerTab('segcam', 'Windows', (body) => {
    if (VJ.cutout.info.model !== 'not installed') VJ.cutout.load();   // opening this tab gets a people model ready (if one is installed), so switching the look on later does not stall the picture
    const T = target(), w = el('div', 'gen-tab');
    if (!T) { body.appendChild(el('div', 'empty', 'Click a camera or video clip in the grid (or a layer name) first. Then the Window swarm can be put on it here.')); return; }
    const entry = (T.owner.chain || []).find(e => e.id === 'segcam');
    const top = el('div', 'fx-top');
    if (!entry) {
      const add = el('button', 'accent', 'Put the Window swarm on ' + T.name);
      add.onclick = () => { if (!VJ.feature('fx')) { const c = document.querySelector('.chip[data-k="fx"]'); if (c) c.click(); } T.owner.chain = JSON.parse(JSON.stringify(T.owner.chain || [])).concat([{ id: 'segcam', on: true, p: {} }]); VJ.changed(); VJ.renderTab(); };
      top.appendChild(add); w.append(top, el('div', 'hint', 'The person shows only through small windows that hop around on the beat. Works on a camera or any video clip.')); body.appendChild(w); return;
    }
    const p = entry.p = entry.p || {}, D = {}; PARAMS.forEach(q => { D[q.key] = q.def; });
    const off = el('button', null, 'Take it off'); off.onclick = () => { T.owner.chain = (T.owner.chain || []).filter(e => e !== entry); VJ.changed(); VJ.renderTab(); };
    top.append(el('span', 'fx-who', 'Window swarm is on ' + T.name), off); w.appendChild(top);
    const key = 'segcam|' + T.name + '|';
    VJ.selectRow(w, 'Colours', SETS.map((s, i) => [s.name, String(i)]), () => String(Math.round(num(p.col, D.col))), v => { p.col = +v; });
    VJ.selectRow(w, 'Background', [['Black', '0'], ['A picture you pick', '1']], () => String(num(p.bg, 0) >= 0.5 ? 1 : 0), v => { p.bg = +v; VJ.renderTab(); });
    if (num(p.bg, 0) >= 0.5) {
      const r = el('div', 'ctlrow sel'), b = el('button', null, p.bgUrl ? 'Change picture…' : 'Choose picture…'), nm = el('span', 'fx-who', p.bgName ? ' ' + p.bgName : ' no picture yet (stays black)');
      b.onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/png,image/jpeg,image/webp'; i.onchange = () => { const f = i.files[0]; if (f) { p.bgUrl = VJ.fileUrl(f); p.bgName = f.name; VJ.changed(); VJ.renderTab(); } }; i.click(); };
      const box = el('div'); box.append(b, nm); r.append(el('label', null, 'Picture'), box); w.appendChild(r);
    }
    VJ.selectRow(w, 'Cut out', [['Bright shapes on a dark picture', '1'], ['People (needs a people model)', '0']], () => String(num(p.cut, D.cut) >= 0.5 ? 1 : 0), v => { p.cut = +v; VJ.renderTab(); });
    const ci = VJ.cutout.info;
    if (num(p.cut, D.cut) < 0.5 && ci.model !== 'ready' && ci.model !== 'loading' && ci.model !== 'not loaded') w.appendChild(el('div', 'hint', 'The people cut-out is not available on this PC right now (' + (ci.why || ci.model) + '), so bright shapes are used instead.'));
    const pct = (v) => Math.round(v * 100) + '%';
    VJ.slider(w, 'Window count', 6, 80, 1, () => num(p.count, D.count), v => { p.count = v; }, v => String(v), key + 'count');
    VJ.slider(w, 'Size spread', 0, 1, 0.01, () => num(p.spread, D.spread), v => { p.spread = v; }, pct, key + 'spread');
    VJ.slider(w, 'Jump rate', 0, 12, 0.1, () => num(p.rate, D.rate), v => { p.rate = v; }, v => v.toFixed(1) + ' a second', key + 'rate');
    VJ.slider(w, 'Trail length', 0, 1, 0.01, () => num(p.trail, D.trail), v => { p.trail = v; }, pct, key + 'trail');
    VJ.slider(w, 'Follows beat', 0, 1, 0.01, () => num(p.beat, D.beat), v => { p.beat = v; }, pct, key + 'beat');
    w.appendChild(el('div', 'hint', 'Size spread: 0% = all windows about the same size, 100% = tiny to huge. Jump rate is how often windows hop when there is no beat; with music and Follows beat up, about a third of the windows hop together on every beat.'));
    body.appendChild(w);
  });

  // test helpers: the state of one running swarm, and what one frame costs on the graphics card
  function bench(src, W, H, props, n) {
    const p = {}; PARAMS.forEach(q => { p[q.key] = q.def; }); Object.assign(p, props || {}); const px = new Uint8Array(4); let t = performance.now();
    apply(src, W, H, p, t, 'bench'); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now(); for (let i = 0; i < n; i++) { t += 16.67; apply(src, W, H, p, t, 'bench'); }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t0) / n;
  }
  VJ.segcam = { info, SETS: SETS.map(s => s.name), states, bench };
})();
