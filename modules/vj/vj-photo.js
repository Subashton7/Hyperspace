// PHOTO FX: MUSIC > PHOTO FX (the fifth section, Alt+5). Draw a box round anything in a picture, it works out the best-looking
// correction for what is inside the box, then you stack effects on it. Renderer only: WebGL, no main-process code.
//
// About photism.app (read 2026-11-06, my own words): Photism is an audio-reactive visualizer (plugin, standalone and browser) with ~28
// ready-made scenes (fractals, particles, chrome, fluid/ink), palettes and modes, automation lanes, MP4 export with audio and Spout/
// Syphon out for VJ software. Its "Limitless" scenes animate YOUR photo / logo / video to the music. Its site describes no region or
// selection tool: effects go over the whole image. So the box-select + auto-look idea here is our own twist on "a picture driven by
// effects"; the effect families (glow, glitch, palettes, sacred-geometry style looks) take their cue from that visual vocabulary.
//
// How it works: the picture is shrunk to <= 2048 px (SRC canvas). BOX = normalised rect. analyze(box) reads a <=112 px copy of the
// box with Canvas2D getImageData: gray-world white balance, percentile levels stretch, gamma toward mid-grey, saturation + vibrance,
// sharpen strength from a laplacian, and a 5-colour k-means palette (derives P0 dark / P1 vivid / P2 accent). One fragment shader
// draws it all: auto look + effects inside the feathered box mask, "outside" dim/blur/vignette around it. magicFit() tightens a box
// to the subject (edge + colour-distance-from-border saliency on a 64 px copy). window.PHOTOFX exposes a small API for tests.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  const $ = (s, r = document) => r.querySelector(s);
  const wrap = $('#cr-photowrap');
  if (!wrap) return;
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };
  const say = (m, bad) => { if (typeof toast === 'function') toast(m, bad); };
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const MAXTEX = 2048;

  // ---------------- effect + look tables ----------------
  const FX = [
    ['glow', 'GLOW / BLOOM', 0.6], ['ca', 'CHROMATIC ABERRATION', 0.5], ['glitch', 'RGB SPLIT / GLITCH', 0.5], ['scan', 'SCANLINES / CRT', 0.6],
    ['half', 'HALFTONE', 0.7], ['duo', 'DUOTONE / NEON PALETTE', 0.7], ['edge', 'EDGE NEON OUTLINE', 0.6], ['kal', 'KALEIDOSCOPE / MIRROR', 0.6],
    ['pix', 'PIXELATE', 0.4], ['wave', 'WAVE / RIPPLE WARP', 0.5], ['grain', 'NOISE / FILM GRAIN', 0.5], ['geo', 'SACRED GEOMETRY', 0.6], ['rain', 'MATRIX RAIN', 0.6],
  ];
  const PALS = { img: null, neon: ['#07021a', '#ff2bd6', '#2bf6ff'], cyber: ['#02060f', '#00e5ff', '#ff3d6e'], gold: ['#120800', '#ffb300', '#fff2b0'], toxic: ['#010a03', '#00ff6e', '#c6ff00'], void: ['#05010f', '#8a2bff', '#00d9ff'] };
  const LOOKS = {
    'NEON GOD': { fx: { duo: 0.55, glow: 0.8, edge: 0.7, ca: 0.4, geo: 0.4 }, out: { dim: 0.55, vig: 0.4 }, pal: 'neon', anim: true },
    'VOID BASS': { fx: { duo: 0.8, wave: 0.5, glow: 0.6, grain: 0.35, kal: 0.25 }, out: { dim: 0.7, blur: 0.5, vig: 0.6 }, pal: 'void', anim: true },
    'CRT HEX': { fx: { scan: 0.85, ca: 0.5, grain: 0.5, glitch: 0.25, duo: 0.3 }, out: { dim: 0.3, vig: 0.5 }, pal: 'toxic', anim: true },
    'DREAM BLOOM': { fx: { glow: 1, wave: 0.2, grain: 0.2, ca: 0.2 }, out: { blur: 0.7, vig: 0.3 }, pal: 'img', anim: true },
    'GLITCH TEMPLE': { fx: { glitch: 0.8, ca: 0.7, pix: 0.15, scan: 0.35, geo: 0.5 }, out: { dim: 0.4 }, pal: 'cyber', anim: true },
    'MATRIX MONK': { fx: { rain: 0.85, duo: 0.7, geo: 0.4, scan: 0.3 }, out: { dim: 0.6, vig: 0.5 }, pal: 'toxic', anim: true },
    'KALEIDO TRIP': { fx: { kal: 0.9, glow: 0.5, ca: 0.4, duo: 0.3 }, out: { dim: 0.4 }, pal: 'neon', anim: true },
    'POP HALFTONE': { fx: { half: 0.9, duo: 0.4, edge: 0.3 }, out: { dim: 0.2 }, pal: 'cyber', anim: false },
    'SACRED GOLD': { fx: { geo: 0.9, duo: 0.6, glow: 0.7, grain: 0.3 }, out: { dim: 0.5, vig: 0.6 }, pal: 'gold', anim: true },
    'PIXEL GHOST': { fx: { pix: 0.6, glitch: 0.4, scan: 0.5, ca: 0.3 }, out: { blur: 0.4, dim: 0.3 }, pal: 'img', anim: true },
  };

  // ---------------- state ----------------
  const P = {
    src: null, W: 0, H: 0, box: null, fx: {}, out: { dim: 0, blur: 0, vig: 0 }, feather: 0.35, auto: true, autoAmt: 1, palMode: 'img',
    anim: false, cmp: false, look: null, pal: null, clusters: [], name: '',
  };
  for (const [k, , d] of FX) P.fx[k] = { on: false, amt: d };
  const IDENT = { gain: [1, 1, 1], blk: 0, wht: 1, gam: 1, sat: 1, vib: 0, sharp: 0 };
  P.look = { ...IDENT };
  P.pal = [[0.02, 0.03, 0.05], [0.3, 1, 0.45], [0.2, 0.9, 1]];

  // ---------------- DOM ----------------
  wrap.innerHTML = `<div class="pf" id="pf">
    <div class="pf-main">
      <div class="pf-bar">
        <button class="chip" id="pf-open" title="Pick a picture from your computer (or drop one on the stage, or Ctrl+V a copied one)">▣ LOAD</button>
        <button class="chip" id="pf-frame" title="Grab the picture VISUALS is showing right now">✺ VISUALS FRAME</button>
        <button class="chip" id="pf-sample" title="A made-up test picture">SAMPLE</button>
        <button class="chip" id="pf-magic" title="Tighten the box round the main subject (double-click inside the box does the same)">✦ MAGIC FIT</button>
        <button class="chip" id="pf-nobox" title="Remove the box: effects go over the whole picture">▢ NO BOX</button>
        <button class="chip" id="pf-cmp" title="Hold to see the original (or hold the C key)">◐ HOLD: BEFORE</button>
        <span class="sp"></span>
        <button class="chip" id="pf-anim" title="Effects pulse and scroll (30 fps, stops when you leave this section)">▶ ANIMATE</button>
        <button class="chip" id="pf-save" title="Save the picture as a PNG">⇩ SAVE PNG</button>
        <button class="chip" id="pf-send" title="Use the result as a picture layer in VISUALS">✺ SEND TO VISUALS</button>
        <input type="file" id="pf-file" accept="image/*" hidden />
      </div>
      <div class="pf-stage" id="pf-stage">
        <div class="pf-view" id="pf-view"><canvas id="pf-cv"></canvas><div class="pf-ov" id="pf-ov"><div class="pf-box" id="pf-box">${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => `<i data-h="${h}"></i>`).join('')}</div></div></div>
        <div class="pf-empty"><b>PHOTO FX</b><div>drop a picture here, press Ctrl+V, or</div><button class="chip" id="pf-open2">▣ CHOOSE A PICTURE</button><span>then drag a box round anything you want to transform</span></div>
      </div>
      <div class="pf-status" id="pf-status"></div>
      <div class="pf-tips hidden" id="pf-tips"><ul>
        <li><b>Drag a box</b> round the part you care about. The AUTO LOOK fixes its light and colour on release.</li>
        <li><b>Double-click</b> inside the box (or press MAGIC FIT) and it snaps to the main subject.</li>
        <li>Pick a <b>LOOK</b> on the right, then tweak the sliders. <b>Hold C</b> to peek at the original.</li>
        <li>SAVE PNG keeps it; SEND TO VISUALS makes it a picture layer in the visualizer.</li></ul>
        <button class="chip mini" id="pf-tipsx">GOT IT</button></div>
    </div>
    <aside class="pf-side">
      <h5>LOOKS</h5><div class="pf-looks" id="pf-looks"></div>
      <div class="pf-looks"><button class="chip" id="pf-rand">⚄ RANDOMIZE</button><button class="chip" id="pf-clear">✕ CLEAR FX</button></div>
      <h5>AUTO LOOK</h5>
      <div class="pf-row"><input type="checkbox" id="pf-auto" checked /><span class="nm">AUTO ON BOX RELEASE</span><button class="chip mini" id="pf-reauto">RE-RUN</button></div>
      <div class="pf-row plain"><input type="range" id="pf-autoamt" min="0" max="100" value="100" /><span class="nm" id="pf-autolbl">100%</span></div>
      <div class="pf-info" id="pf-info">no box yet</div>
      <div class="pf-sw" id="pf-sw"></div>
      <h5>PALETTE</h5><div class="pf-looks" id="pf-pals"></div>
      <h5>EFFECTS IN THE BOX</h5><div id="pf-fx"></div>
      <h5>EVERYTHING OUTSIDE</h5><div id="pf-out"></div>
      <h5>EDGE</h5><div class="pf-row plain"><span class="nm">FEATHER</span><input type="range" id="pf-feather" min="0" max="100" value="35" /></div>
    </aside></div>`;
  const root = $('#pf'), cv = $('#pf-cv'), view = $('#pf-view'), ov = $('#pf-ov'), boxEl = $('#pf-box'), stage = $('#pf-stage'), statusEl = $('#pf-status');

  // build the slider rows
  $('#pf-looks').innerHTML = Object.keys(LOOKS).map((n) => `<button class="chip" data-look="${n}">${n}</button>`).join('');
  $('#pf-pals').innerHTML = Object.keys(PALS).map((n) => `<button class="chip" data-pal="${n}">${n.toUpperCase()}</button>`).join('');
  $('#pf-fx').innerHTML = FX.map(([k, n, d]) => `<div class="pf-row off" data-fx="${k}"><input type="checkbox" /><span class="nm">${n}</span><input type="range" min="0" max="100" value="${Math.round(d * 100)}" /></div>`).join('');
  $('#pf-out').innerHTML = [['dim', 'DIM'], ['blur', 'BLUR'], ['vig', 'VIGNETTE']].map(([k, n]) => `<div class="pf-row plain" data-out="${k}"><span class="nm">${n}</span><input type="range" min="0" max="100" value="0" /></div>`).join('');

  // ---------------- WebGL ----------------
  const VS = 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
  const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v; uniform sampler2D T; uniform vec2 R; uniform vec4 B; uniform float uF, uT, uCmp, uAuto, uAnim, uHasBox;
uniform vec3 uGain; uniform float uBlk, uWht, uGam, uSat, uVib, uSharp; uniform vec3 P0, P1, P2;
uniform float fGlow, fCA, fGlitch, fScan, fHalf, fDuo, fEdge, fKal, fPix, fWave, fGrain, fGeo, fRain, oDim, oBlur, oVig;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lum(vec3 c){ return dot(c, vec3(.299, .587, .114)); }
vec3 raw(vec2 u){ return texture2D(T, u).rgb; }
vec3 fixc(vec3 c){
  c *= uGain; c = clamp((c - uBlk) / max(uWht - uBlk, .05), 0., 1.); c = pow(c, vec3(1. / uGam));
  float l = lum(c), s = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  return clamp(mix(vec3(l), c, uSat + uVib * (1. - s)), 0., 1.);
}
vec3 samp(vec2 u){
  vec3 c = raw(u);
  if (uAuto > 0.){
    vec2 px = 1. / R;
    vec3 bl = (raw(u + vec2(px.x, 0.)) + raw(u - vec2(px.x, 0.)) + raw(u + vec2(0., px.y)) + raw(u - vec2(0., px.y))) * .25;
    c = mix(c, fixc(c + (c - bl) * uSharp), uAuto);
  }
  return c;
}
vec3 region(vec2 uv){
  float t = uT; vec2 u = uv, c0 = B.xy + B.zw * .5; float asp = R.x / R.y;
  if (fKal > 0.){
    vec2 p = (u - c0) * vec2(asp, 1.); float a = atan(p.y, p.x) + t * .15 * uAnim, r = length(p), sg = 6.2831853 / 6.;
    a = mod(a, sg); a = abs(a - sg * .5); vec2 q = vec2(cos(a), sin(a)) * r; u = mix(u, c0 + q / vec2(asp, 1.), fKal);
  }
  if (fWave > 0.) u += vec2(sin(u.y * 34. + t * 3.), cos(u.x * 34. + t * 2.6)) * .012 * fWave;
  if (fPix > 0.02){ vec2 g = vec2(mix(420., 26., fPix)); g.y *= R.y / R.x; u = (floor(u * g) + .5) / g; }
  float ca = fCA * .012;
  if (fGlitch > 0.){
    float row = floor(u.y * 26.), tt = floor(t * 7.), h = hash(vec2(row, tt));
    if (h > 1. - .4 * fGlitch) u.x += (hash(vec2(row, tt + 9.)) - .5) * .22 * fGlitch;
    ca += fGlitch * .006;
  }
  vec3 col;
  if (ca > 0.) col = vec3(samp(u + vec2(ca, 0.)).r, samp(u).g, samp(u - vec2(ca, 0.)).b); else col = samp(u);
  if (fEdge > 0.){
    vec2 px = 1.2 / R;
    float gx = lum(raw(u + vec2(px.x, 0.))) - lum(raw(u - vec2(px.x, 0.))), gy = lum(raw(u + vec2(0., px.y))) - lum(raw(u - vec2(0., px.y)));
    col = col * (1. - .45 * fEdge) + P1 * smoothstep(.04, .3, length(vec2(gx, gy)) * 2.) * fEdge * 1.8;
  }
  if (fDuo > 0.){
    float l = lum(col); vec3 d = mix(P0, P1, smoothstep(.05, .7, l)); d = mix(d, P2, smoothstep(.65, 1., l)); col = mix(col, d * (.6 + l * .8), fDuo);
  }
  if (fHalf > 0.){
    float cs = max(4., R.x / 150.); vec2 f = fract(uv * R / cs) - .5; float l = lum(col);
    col = mix(col, col * smoothstep(sqrt(l) * .72, sqrt(l) * .72 - .12, length(f)) * 1.2, fHalf);
  }
  if (fGlow > 0.){
    vec3 g = vec3(0.); float rad = R.x * .0045;
    for (int i = 0; i < 12; i++){ float a = float(i) * 2.399, rr = rad * (1. + float(i) * .35); g += max(raw(u + vec2(cos(a), sin(a)) * rr / R) - .5, 0.); }
    col += g / 12. * mix(vec3(1.), P1 * 1.4, .35) * fGlow * 3.4 * (1. + .25 * sin(t * 3.) * uAnim);
  }
  if (fGeo > 0.){
    float rr = min(B.z * R.x, B.w * R.y) / 4.; vec2 p = (uv - c0) * R / rr;
    float a0 = t * .06 * uAnim; p = mat2(cos(a0), -sin(a0), sin(a0), cos(a0)) * p;
    float bq = p.y / .8660254, aq = p.x - .5 * bq, dm = 9.;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++){
      vec2 n = floor(vec2(aq, bq) + .5) + vec2(float(i), float(j)); vec2 ce = vec2(n.x + n.y * .5, n.y * .8660254);
      dm = min(dm, abs(length(p - ce) - 1.));
    }
    float w = 1.6 / rr, line = smoothstep(w, 0., dm);
    float ang = atan(p.y, p.x), ray = smoothstep(w * 1.2, 0., length(p) * abs(sin(ang * 3.))) * step(length(p), 3.);
    vec3 gc = mix(P1, P2, .5 + .5 * sin(t * .8 + length(p)));
    col += gc * (line * .9 + ray * .6) * fGeo * 1.4;
  }
  if (fRain > 0.){
    vec2 lp = (uv - B.xy) / B.zw; float cols = max(6., B.z * R.x / 13.), rows = cols * (B.w * R.y) / (B.z * R.x);
    float cx = floor(lp.x * cols), rwi = floor(lp.y * rows), sp = .25 + hash(vec2(cx, 1.)) * .8;
    float br = pow(fract(lp.y - t * sp * uAnim - hash(vec2(cx, 7.))), 4.);
    vec2 f = fract(vec2(lp.x * cols, lp.y * rows));
    float gl = step(.35, hash(vec2(cx, rwi + floor(t * 5. * uAnim * hash(vec2(cx, 3.)))))) * step(.15, f.x) * step(f.x, .85) * step(.1, f.y) * step(f.y, .9);
    col = col * (1. - .35 * fRain) + mix(P1, vec3(.8, 1., .85), pow(br, 6.)) * br * gl * fRain * 1.5;
  }
  if (fScan > 0.){
    float s = .5 + .5 * sin(uv.y * R.y * 2.4); col *= 1. - fScan * (.4 * (1. - s) + .06 * sin(uv.y * 7. + t * 4. * uAnim));
  }
  if (fGrain > 0.) col += (hash(uv * R + fract(t) * 91.) - .5) * .4 * fGrain;
  return col;
}
vec3 outside(vec2 uv){
  vec3 c = raw(uv);
  if (oBlur > 0.){
    vec3 s = vec3(0.);
    for (int i = 0; i < 14; i++){ float a = float(i) * 2.399, r = oBlur * .03 * sqrt((float(i) + .5) / 14.); s += raw(uv + vec2(cos(a), sin(a) * R.x / R.y) * r); }
    c = mix(c, s / 14., min(1., oBlur * 1.6));
  }
  c *= 1. - oDim * .85;
  vec2 d = (uv - (B.xy + B.zw * .5)) * vec2(R.x / R.y, 1.);
  c *= 1. - oVig * smoothstep(.15, 1., length(d));
  return c;
}
void main(){
  vec2 uv = v; vec3 o = raw(uv);
  if (uCmp < .5){
    float m = 1.;
    if (uHasBox > .5){ vec2 q = abs(uv - (B.xy + B.zw * .5)) - B.zw * .5; float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.); m = 1. - smoothstep(-uF * .5, uF * .5, d); }
    vec3 rc = m > .001 ? region(uv) : o, oc = m < .999 ? outside(uv) : o;
    o = mix(oc, rc, m);
  }
  gl_FragColor = vec4(clamp(o, 0., 1.), 1.);
}`;
  let gl = null, prog = null, tex = null, U = {};
  const ctx2d = () => cv.getContext('2d');
  function initGL() {
    gl = cv.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, alpha: false });
    if (!gl) return false;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    try {
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    } catch (e) { console.warn('photofx shader', e.message); gl = null; return false; }
    gl.useProgram(prog);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['T', 'R', 'B', 'uF', 'uT', 'uCmp', 'uAuto', 'uAnim', 'uHasBox', 'uGain', 'uBlk', 'uWht', 'uGam', 'uSat', 'uVib', 'uSharp', 'P0', 'P1', 'P2',
      'fGlow', 'fCA', 'fGlitch', 'fScan', 'fHalf', 'fDuo', 'fEdge', 'fKal', 'fPix', 'fWave', 'fGrain', 'fGeo', 'fRain', 'oDim', 'oBlur', 'oVig']) U[n] = gl.getUniformLocation(prog, n);
    tex = gl.createTexture();
    return true;
  }
  let glOK = null;

  function uploadTex() {
    if (!glOK) return;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, P.src);
  }

  // palette in use (image-derived or a fixed one) as 3 rgb triples 0..1
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255);
  const palNow = () => (PALS[P.palMode] ? PALS[P.palMode].map(hex) : P.pal);
  const fxv = (k) => (P.fx[k].on ? P.fx[k].amt : 0);
  let renderScale = 1;
  function render(t = 1.7, full = false) {
    if (!P.src) return;
    const sc = full || !P.anim ? 1 : renderScale;
    const w = Math.max(2, Math.round(P.W * sc)), h = Math.max(2, Math.round(P.H * sc));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    if (!glOK) return renderCPU();
    gl.viewport(0, 0, w, h);
    const b = P.box || { x: 0, y: 0, w: 1, h: 1 }, L = P.look, pal = palNow(), a = P.autoAmt * (P.look.on ? 1 : 0);
    gl.uniform1i(U.T, 0); gl.uniform2f(U.R, P.W, P.H); gl.uniform4f(U.B, b.x, b.y, b.w, b.h);
    gl.uniform1f(U.uF, P.feather * 0.1 + 1e-4); gl.uniform1f(U.uT, t); gl.uniform1f(U.uCmp, P.cmp ? 1 : 0); gl.uniform1f(U.uAuto, a);
    gl.uniform1f(U.uAnim, P.anim ? 1 : 0); gl.uniform1f(U.uHasBox, P.box ? 1 : 0);
    gl.uniform3f(U.uGain, ...L.gain); gl.uniform1f(U.uBlk, L.blk); gl.uniform1f(U.uWht, L.wht); gl.uniform1f(U.uGam, L.gam); gl.uniform1f(U.uSat, L.sat); gl.uniform1f(U.uVib, L.vib); gl.uniform1f(U.uSharp, L.sharp);
    gl.uniform3f(U.P0, ...pal[0]); gl.uniform3f(U.P1, ...pal[1]); gl.uniform3f(U.P2, ...pal[2]);
    for (const [k] of FX) gl.uniform1f(U['f' + { glow: 'Glow', ca: 'CA', glitch: 'Glitch', scan: 'Scan', half: 'Half', duo: 'Duo', edge: 'Edge', kal: 'Kal', pix: 'Pix', wave: 'Wave', grain: 'Grain', geo: 'Geo', rain: 'Rain' }[k]], fxv(k));
    gl.uniform1f(U.oDim, P.out.dim); gl.uniform1f(U.oBlur, P.out.blur); gl.uniform1f(U.oVig, P.out.vig);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  // no WebGL: show the picture with just the auto look inside the box (levels / white balance / saturation)
  function renderCPU() {
    const c = ctx2d(); c.drawImage(P.src, 0, 0, cv.width, cv.height);
    if (P.cmp || !P.look.on || !P.autoAmt) return;
    const b = P.box || { x: 0, y: 0, w: 1, h: 1 }, x0 = Math.round(b.x * cv.width), y0 = Math.round(b.y * cv.height), w = Math.max(1, Math.round(b.w * cv.width)), h = Math.max(1, Math.round(b.h * cv.height));
    const im = c.getImageData(x0, y0, w, h), d = im.data, L = P.look, a = P.autoAmt;
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i] / 255, g = d[i + 1] / 255, bl = d[i + 2] / 255; const o = [r, g, bl];
      let v3 = o.map((x, k) => Math.pow(clamp((x * L.gain[k] - L.blk) / Math.max(L.wht - L.blk, 0.05), 0, 1), 1 / L.gam));
      const l = 0.299 * v3[0] + 0.587 * v3[1] + 0.114 * v3[2], s = Math.max(...v3) - Math.min(...v3), k = L.sat + L.vib * (1 - s);
      v3 = v3.map((x) => clamp(l + (x - l) * k, 0, 1));
      for (let j = 0; j < 3; j++) d[i + j] = (o[j] + (v3[j] - o[j]) * a) * 255;
    }
    c.putImageData(im, x0, y0);
  }

  // ---------------- analysis (Canvas2D) ----------------
  const tmp = document.createElement('canvas');
  function pixelsOf(b, maxPx) {
    const sw = Math.max(1, Math.round(b.w * P.W)), sh = Math.max(1, Math.round(b.h * P.H)), k = Math.min(1, maxPx / Math.max(sw, sh));
    const w = Math.max(4, Math.round(sw * k)), h = Math.max(4, Math.round(sh * k));
    tmp.width = w; tmp.height = h;
    const c = tmp.getContext('2d', { willReadFrequently: true });
    c.drawImage(P.src, b.x * P.W, b.y * P.H, Math.max(1, b.w * P.W), Math.max(1, b.h * P.H), 0, 0, w, h);
    return { d: c.getImageData(0, 0, w, h).data, w, h };
  }
  const rgb2hsl = ([r, g, b]) => {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; let h = 0, s = 0;
    if (d > 1e-5) { s = d / (1 - Math.abs(2 * l - 1)); h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
    return [h, s, l];
  };
  const hsl2rgb = ([h, s, l]) => { const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; };

  function analyze(b) {
    const { d, w, h } = pixelsOf(b, 112), n = w * h;
    let mr = 0, mg = 0, mb = 0, ms = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] / 255, g = d[i + 1] / 255, bl = d[i + 2] / 255; mr += r; mg += g; mb += bl;
      const mx = Math.max(r, g, bl); ms += mx > 0.02 ? (mx - Math.min(r, g, bl)) / mx : 0;
    }
    mr /= n; mg /= n; mb /= n; ms /= n;
    const m = (mr + mg + mb) / 3, str = clamp(1 - ms * 1.4, 0.2, 0.8);
    const gain = [mr, mg, mb].map((x) => 1 + (clamp(m / Math.max(x, 0.01), 0.8, 1.25) - 1) * str);
    // luma histogram after white balance -> percentile levels
    const hist = new Uint32Array(256); let ml = 0; const lu = new Float32Array(n);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const l = clamp(0.299 * d[i] / 255 * gain[0] + 0.587 * d[i + 1] / 255 * gain[1] + 0.114 * d[i + 2] / 255 * gain[2], 0, 1);
      lu[p] = l; ml += l; hist[Math.round(l * 255)]++;
    }
    ml /= n;
    const pct = (q) => { let a = 0; for (let i = 0; i < 256; i++) { a += hist[i]; if (a >= q * n) return i / 255; } return 1; };
    const lo = pct(0.015), hi = pct(0.985), blk = lo * 0.9, wht = Math.max(hi, blk + 0.3);
    const m2 = clamp((ml - blk) / (wht - blk), 0.06, 0.94), gam = 1 + (clamp(Math.log(m2) / Math.log(0.5), 0.7, 1.7) - 1) * 0.6;
    // sharpness from a laplacian
    let lap = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; lap += Math.abs(4 * lu[i] - lu[i - 1] - lu[i + 1] - lu[i - w] - lu[i + w]); }
    lap /= Math.max(1, (w - 2) * (h - 2));
    const look = { on: true, gain, blk, wht, gam, sat: clamp(1 + (0.5 - ms) * 1.1, 0.9, 1.5), vib: 0.35, sharp: clamp(0.9 - lap * 8, 0.25, 1.1), stats: { lo, hi, ml, ms, lap } };
    return { look, clusters: kmeans(d, n) };
  }
  function kmeans(d, n, K = 5) {
    const step = Math.max(1, Math.floor(n / 1800)), pts = [];
    for (let p = 0; p < n; p += step) pts.push([d[p * 4] / 255, d[p * 4 + 1] / 255, d[p * 4 + 2] / 255]);
    pts.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
    let C = Array.from({ length: K }, (_, i) => pts[Math.floor(((i + 0.5) / K) * pts.length)].slice()), cnt = new Array(K).fill(0);
    for (let it = 0; it < 6; it++) {
      const S = C.map(() => [0, 0, 0]); cnt = new Array(K).fill(0);
      for (const q of pts) {
        let bi = 0, bd = 9; for (let k = 0; k < K; k++) { const dd = (q[0] - C[k][0]) ** 2 + (q[1] - C[k][1]) ** 2 + (q[2] - C[k][2]) ** 2; if (dd < bd) { bd = dd; bi = k; } }
        S[bi][0] += q[0]; S[bi][1] += q[1]; S[bi][2] += q[2]; cnt[bi]++;
      }
      C = C.map((c, k) => (cnt[k] ? S[k].map((x) => x / cnt[k]) : c));
    }
    return C.map((c, k) => ({ c, n: cnt[k] / pts.length })).sort((a, b) => b.n - a.n);
  }
  function derivePalette(cl) {
    const sc = cl.map((o) => { const [h, s, l] = rgb2hsl(o.c); return { ...o, h, s, l, score: o.n * (s + 0.15) * (l > 0.12 && l < 0.92 ? 1 : 0.2) }; }).sort((a, b) => b.score - a.score);
    const v = sc[0], second = sc.find((o) => o !== v && Math.min(Math.abs(o.h - v.h), 360 - Math.abs(o.h - v.h)) > 40 && o.s > 0.2);
    const p1 = hsl2rgb([v.h, Math.max(v.s, 0.85), 0.58]), p2 = hsl2rgb([second ? second.h : (v.h + 150) % 360, 0.9, 0.62]);
    const dark = cl.slice().sort((a, b) => a.c[0] + a.c[1] + a.c[2] - (b.c[0] + b.c[1] + b.c[2]))[0].c;
    const p0 = dark.map((x, i) => x * 0.35 + p1[i] * 0.04);
    return [p0, p1, p2];
  }

  // MAGIC FIT: edge + "different from the border colour" saliency on a 64 px copy, bounding box with 2% trimming
  function magicFit(b) {
    const { d, w, h } = pixelsOf(b, 64), n = w * h;
    const lu = new Float32Array(n); for (let i = 0; i < n; i++) lu[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;
    let br = 0, bg = 0, bb = 0, bn = 0;
    const edge = (x, y) => { const i = (y * w + x) * 4; br += d[i]; bg += d[i + 1]; bb += d[i + 2]; bn++; };
    for (let x = 0; x < w; x++) { edge(x, 0); edge(x, h - 1); } for (let y = 1; y < h - 1; y++) { edge(0, y); edge(w - 1, y); }
    br /= bn * 255; bg /= bn * 255; bb /= bn * 255;
    const sal = new Float32Array(n); let sum = 0, sq = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = y * w + x, i = p * 4;
      const col = Math.hypot(d[i] / 255 - br, d[i + 1] / 255 - bg, d[i + 2] / 255 - bb);
      const g = Math.hypot(lu[p + 1] - lu[p - 1], lu[p + w] - lu[p - w]);
      const s = col + g * 1.5; sal[p] = s; sum += s; sq += s * s;
    }
    const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean)), th = mean + sd * 0.5;
    const cols = new Float32Array(w), rows = new Float32Array(h); let tot = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (sal[y * w + x] > th) { cols[x]++; rows[y]++; tot++; }
    if (tot < n * 0.01) return null;
    const trim = (arr, len) => { const t = tot * 0.02; let a = 0, lo = 0, hi = len - 1; for (let i = 0; i < len; i++) { a += arr[i]; if (a > t) { lo = i; break; } } a = 0; for (let i = len - 1; i >= 0; i--) { a += arr[i]; if (a > t) { hi = i; break; } } return [lo, hi + 1]; };
    const [x0, x1] = trim(cols, w), [y0, y1] = trim(rows, h), pad = 0.03;
    const nb = { x: b.x + (x0 / w - pad) * b.w, y: b.y + (y0 / h - pad) * b.h, w: ((x1 - x0) / w + pad * 2) * b.w, h: ((y1 - y0) / h + pad * 2) * b.h };
    return normBox(nb);
  }
  function normBox(b) {
    const x = clamp(b.x, 0, 1), y = clamp(b.y, 0, 1), r = clamp(b.x + b.w, 0, 1), bt = clamp(b.y + b.h, 0, 1);
    return { x, y, w: Math.max(0.02, r - x), h: Math.max(0.02, bt - y) };
  }

  // ---------------- pipeline glue ----------------
  let rq = 0;
  function redraw() { if (rq) return; rq = requestAnimationFrame(() => { rq = 0; render(P.anim ? performance.now() / 1000 : 1.7); }); }
  function runAuto() {
    if (!P.src) return;
    const b = P.box || { x: 0, y: 0, w: 1, h: 1 }, r = analyze(b);
    P.look = r.look; P.clusters = r.clusters; P.pal = derivePalette(r.clusters); paintInfo();
  }
  function paintInfo() {
    const s = P.look.stats;
    $('#pf-info').textContent = P.look.on && s ? `levels ${Math.round(P.look.blk * 100)}–${Math.round(P.look.wht * 100)}%  gamma ${P.look.gam.toFixed(2)}  saturation ×${P.look.sat.toFixed(2)}  sharpen ${P.look.sharp.toFixed(2)}  balance ${P.look.gain.map((g) => g.toFixed(2)).join('/')}` : 'draw a box and the best look is worked out for it';
    const css = (c) => `rgb(${c.map((x) => Math.round(clamp(x, 0, 1) * 255)).join(',')})`;
    $('#pf-sw').innerHTML = P.clusters.map((o) => `<i style="background:${css(o.c)}" title="found in the box"></i>`).join('') + (P.clusters.length ? '<u></u>' : '') + palNow().map((c, i) => `<i style="background:${css(c)}" title="${['dark', 'main', 'accent'][i]} colour used by the effects"></i>`).join('');
  }
  function setStatus(t) { statusEl.textContent = t; }

  // ---------------- loading pictures ----------------
  function loadSource(srcEl, name) {
    const iw = srcEl.naturalWidth || srcEl.width, ih = srcEl.naturalHeight || srcEl.height;
    if (!iw || !ih) { say('THAT PICTURE IS EMPTY', true); return; }
    const k = Math.min(1, MAXTEX / Math.max(iw, ih)), c = document.createElement('canvas');
    c.width = Math.max(2, Math.round(iw * k)); c.height = Math.max(2, Math.round(ih * k));
    const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.drawImage(srcEl, 0, 0, c.width, c.height);
    P.src = c; P.W = c.width; P.H = c.height; P.box = null; P.look = { ...IDENT }; P.clusters = []; P.name = name || 'photo';
    renderScale = Math.min(1, 1280 / Math.max(P.W, P.H));
    if (glOK === null) glOK = initGL();
    uploadTex(); root.classList.add('has'); fit(); runAuto(); P.look.on = P.auto; layoutBox(); render(); kick();
    setStatus(`${P.name}: ${P.W}×${P.H}${k < 1 ? ' (shrunk to fit 2048)' : ''}${glOK ? '' : '  ·  no WebGL: only the auto look is shown'}`);
  }
  // Reads the file's bytes ourselves. A blob: address (URL.createObjectURL) is blocked by the app's content-security
  // policy (img-src has no blob:), which is why pictures never loaded; data: addresses and createImageBitmap are allowed.
  const IMG_EXT = /\.(png|jpe?g|jfif|gif|webp|bmp|avif|svg|ico)$/i;
  function loadFile(f) {
    if (!f) return;
    if (!/^image\//.test(f.type || '') && !IMG_EXT.test(f.name || '')) { say(`THAT IS NOT A PICTURE I CAN READ (${(f.name || 'file').slice(0, 40)})`, true); return; }
    const name = f.name || 'pasted picture';
    const viaDataUrl = () => {
      const fr = new FileReader();
      fr.onerror = () => say(`COULD NOT READ ${name.slice(0, 40)}: the file could not be opened`, true);
      fr.onload = () => {
        const im = new Image();
        im.onload = () => loadSource(im, name);
        im.onerror = () => say(`COULD NOT READ ${name.slice(0, 40)}: this picture format is not supported (HEIC and TIFF need saving as JPG or PNG)`, true);
        im.src = String(fr.result);
      };
      fr.readAsDataURL(f);
    };
    if (typeof createImageBitmap === 'function' && !/svg/i.test(f.type || name)) {
      createImageBitmap(f).then((bm) => { loadSource(bm, name); try { bm.close && bm.close(); } catch {} }).catch(viaDataUrl);
    } else viaDataUrl();
  }
  function makeSample() {
    const c = document.createElement('canvas'); c.width = 960; c.height = 640; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 640); g.addColorStop(0, '#3a4a5c'); g.addColorStop(1, '#6d7480'); x.fillStyle = g; x.fillRect(0, 0, 960, 640); // dull, grey-blue, low contrast scene
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(${90 + (i * 7) % 40},${96 + (i * 5) % 30},${108 + (i * 3) % 20},.5)`; x.fillRect((i * 97) % 960, 440 + (i % 5) * 36, 120, 4); }
    const s = x.createRadialGradient(400, 270, 10, 430, 300, 170); s.addColorStop(0, '#d9a07a'); s.addColorStop(0.6, '#a8584a'); s.addColorStop(1, '#5e2f33');
    x.fillStyle = s; x.beginPath(); x.arc(430, 300, 150, 0, 7); x.fill();
    x.strokeStyle = '#2a2420'; x.lineWidth = 6; x.beginPath(); x.arc(430, 300, 150, 0, 7); x.stroke();
    x.fillStyle = '#7e9a6a'; x.fillRect(660, 380, 140, 150); x.fillStyle = '#c4b27a'; x.fillRect(120, 120, 110, 80);
    return c;
  }

  // ---------------- box: drag, move, resize ----------------
  function fit() {
    if (!P.src) return;
    const r = stage.getBoundingClientRect(), s = Math.min((r.width - 16) / P.W, (r.height - 16) / P.H);
    if (!(s > 0)) return;
    view.style.width = `${Math.floor(P.W * s)}px`; view.style.height = `${Math.floor(P.H * s)}px`;
  }
  function layoutBox() {
    const b = P.box; boxEl.classList.toggle('on', !!b);
    if (b) { boxEl.style.left = `${b.x * 100}%`; boxEl.style.top = `${b.y * 100}%`; boxEl.style.width = `${b.w * 100}%`; boxEl.style.height = `${b.h * 100}%`; }
  }
  function setBox(b, auto = true) {
    P.box = b ? normBox(b) : null; layoutBox();
    if (P.auto && auto) { runAuto(); P.look.on = true; }
    redraw();
  }
  ov.addEventListener('pointerdown', (e) => {
    if (!P.src || e.button !== 0) return;
    const r = ov.getBoundingClientRect(), pt = (ev) => ({ x: clamp((ev.clientX - r.left) / r.width, 0, 1), y: clamp((ev.clientY - r.top) / r.height, 0, 1) });
    const p0 = pt(e), h = e.target.dataset && e.target.dataset.h, start = P.box ? { ...P.box } : null;
    const mode = h ? 'size' : e.target === boxEl ? 'move' : 'new';
    let moved = false;
    ov.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const p = pt(ev); if (!moved && Math.hypot((ev.clientX - e.clientX), (ev.clientY - e.clientY)) < 4) return; moved = true;
      if (mode === 'new') setBox({ x: Math.min(p0.x, p.x), y: Math.min(p0.y, p.y), w: Math.abs(p.x - p0.x), h: Math.abs(p.y - p0.y) });
      else if (mode === 'move') setBox({ x: clamp(start.x + p.x - p0.x, 0, 1 - start.w), y: clamp(start.y + p.y - p0.y, 0, 1 - start.h), w: start.w, h: start.h });
      else {
        let L = start.x, T = start.y, Rr = start.x + start.w, Bt = start.y + start.h;
        if (h.includes('w')) L = Math.min(p.x, Rr - 0.02); if (h.includes('e')) Rr = Math.max(p.x, L + 0.02);
        if (h.includes('n')) T = Math.min(p.y, Bt - 0.02); if (h.includes('s')) Bt = Math.max(p.y, T + 0.02);
        setBox({ x: L, y: T, w: Rr - L, h: Bt - T });
      }
    };
    const up = () => { ov.removeEventListener('pointermove', move); ov.removeEventListener('pointerup', up); ov.removeEventListener('pointercancel', up); if (moved) setStatus(`box ${Math.round(P.box.w * P.W)}×${Math.round(P.box.h * P.H)} px: auto look applied`); };
    ov.addEventListener('pointermove', move); ov.addEventListener('pointerup', up); ov.addEventListener('pointercancel', up);
  });
  const magic = () => { if (!P.src) return; const f = magicFit(P.box || { x: 0, y: 0, w: 1, h: 1 }); if (f) { setBox(f); setStatus('box snapped to the main subject'); } else say('NOTHING STANDS OUT: DRAW A BOX YOURSELF', true); };
  ov.addEventListener('dblclick', magic);
  $('#pf-magic').addEventListener('click', magic);
  $('#pf-nobox').addEventListener('click', () => { P.box = null; layoutBox(); runAuto(); P.look.on = P.auto; redraw(); });

  // ---------------- controls ----------------
  const syncUI = () => {
    root.querySelectorAll('[data-fx]').forEach((r) => { const o = P.fx[r.dataset.fx]; r.classList.toggle('off', !o.on); r.querySelector('input[type=checkbox]').checked = o.on; r.querySelector('input[type=range]').value = Math.round(o.amt * 100); });
    root.querySelectorAll('[data-out]').forEach((r) => { r.querySelector('input').value = Math.round(P.out[r.dataset.out] * 100); });
    root.querySelectorAll('[data-pal]').forEach((b) => b.classList.toggle('on', b.dataset.pal === P.palMode));
    $('#pf-anim').classList.toggle('on', P.anim); $('#pf-anim').textContent = P.anim ? '❚❚ ANIMATING' : '▶ ANIMATE';
    paintInfo();
  };
  root.querySelectorAll('[data-fx]').forEach((r) => {
    const o = P.fx[r.dataset.fx], cb = r.querySelector('input[type=checkbox]'), rg = r.querySelector('input[type=range]');
    cb.addEventListener('change', () => { o.on = cb.checked; syncUI(); redraw(); });
    rg.addEventListener('input', () => { o.amt = rg.value / 100; if (!o.on) { o.on = true; } syncUI(); redraw(); });
  });
  root.querySelectorAll('[data-out]').forEach((r) => r.querySelector('input').addEventListener('input', (e) => { P.out[r.dataset.out] = e.target.value / 100; redraw(); }));
  $('#pf-feather').addEventListener('input', (e) => { P.feather = e.target.value / 100; redraw(); });
  $('#pf-pals').addEventListener('click', (e) => { const b = e.target.closest('[data-pal]'); if (b) { P.palMode = b.dataset.pal; syncUI(); redraw(); } });
  $('#pf-auto').addEventListener('change', (e) => { P.auto = e.target.checked; if (P.look.on !== undefined) P.look.on = P.auto; redraw(); });
  $('#pf-autoamt').addEventListener('input', (e) => { P.autoAmt = e.target.value / 100; $('#pf-autolbl').textContent = `${e.target.value}%`; redraw(); });
  $('#pf-reauto').addEventListener('click', () => { runAuto(); P.look.on = true; $('#pf-auto').checked = P.auto = true; redraw(); });
  function applyLook(name) {
    const L = LOOKS[name]; if (!L) return;
    for (const [k] of FX) { const a = L.fx[k]; P.fx[k].on = a !== undefined; if (a !== undefined) P.fx[k].amt = a; }
    P.out = { dim: 0, blur: 0, vig: 0, ...L.out }; P.palMode = L.pal; P.anim = L.anim; syncUI(); kick(); redraw(); setStatus(`look: ${name}`);
  }
  $('#pf-looks').addEventListener('click', (e) => { const b = e.target.closest('[data-look]'); if (b) applyLook(b.dataset.look); });
  $('#pf-clear').addEventListener('click', () => { for (const [k, , d] of FX) P.fx[k] = { on: false, amt: d }; P.out = { dim: 0, blur: 0, vig: 0 }; P.palMode = 'img'; syncUI(); redraw(); });
  $('#pf-rand').addEventListener('click', () => {
    const pick = FX.map((f) => f[0]).sort(() => Math.random() - 0.5).slice(0, 3 + Math.floor(Math.random() * 3));
    for (const [k] of FX) { P.fx[k].on = pick.includes(k); P.fx[k].amt = 0.3 + Math.random() * 0.6; }
    P.out = { dim: Math.random() < 0.6 ? Math.random() * 0.7 : 0, blur: Math.random() < 0.4 ? Math.random() * 0.7 : 0, vig: Math.random() < 0.6 ? Math.random() * 0.7 : 0 };
    const ps = Object.keys(PALS); P.palMode = ps[Math.floor(Math.random() * ps.length)]; P.anim = Math.random() < 0.7;
    syncUI(); kick(); redraw(); setStatus('randomized: ' + pick.join(' + '));
  });
  const holdOn = (v) => { P.cmp = v; root.classList.toggle('cmp', v); render(1.7); };
  const cmpB = $('#pf-cmp'); cmpB.addEventListener('pointerdown', () => holdOn(true)); for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) cmpB.addEventListener(ev, () => P.cmp && holdOn(false));
  $('#pf-anim').addEventListener('click', () => { P.anim = !P.anim; syncUI(); if (!P.anim) redraw(); kick(); });

  // ---------------- input: file, drop, paste, VJ frame ----------------
  const fileIn = $('#pf-file');
  $('#pf-open').addEventListener('click', () => fileIn.click()); $('#pf-open2').addEventListener('click', () => fileIn.click());
  fileIn.addEventListener('change', () => { if (fileIn.files[0]) loadFile(fileIn.files[0]); fileIn.value = ''; });
  $('#pf-sample').addEventListener('click', () => loadSource(makeSample(), 'sample picture'));
  for (const ev of ['dragenter', 'dragover']) stage.addEventListener(ev, (e) => { e.preventDefault(); stage.classList.add('drag'); });
  for (const ev of ['dragleave', 'drop']) stage.addEventListener(ev, () => stage.classList.remove('drag'));
  stage.addEventListener('drop', (e) => { e.preventDefault(); const f = [...(e.dataTransfer?.files || [])].find((x) => /^image\//.test(x.type) || IMG_EXT.test(x.name || '')); if (f) loadFile(f); else say('DROP A PICTURE FILE', true); });
  const vis = () => typeof HS !== 'undefined' && HS.view === 'crate' && HS.crateSection === 'photo' && !document.hidden;
  document.addEventListener('paste', (e) => {
    if (!vis() || ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    const it = [...(e.clipboardData?.items || [])].find((x) => x.type.startsWith('image/')); if (!it) return;
    e.preventDefault(); loadFile(it.getAsFile());
  });
  document.addEventListener('keydown', (e) => { if (vis() && (e.key === 'c' || e.key === 'C') && !e.ctrlKey && !e.metaKey && !e.altKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) && !e.repeat) holdOn(true); });
  document.addEventListener('keyup', (e) => { if ((e.key === 'c' || e.key === 'C') && P.cmp) holdOn(false); });
  $('#pf-frame').addEventListener('click', () => {
    const c = document.getElementById('vj-canvas');
    if (!c || !c.width || !c.height) { say('VISUALS HAS NO PICTURE YET: OPEN VISUALS ONCE', true); return; }
    try { loadSource(c, 'VJ frame'); } catch { say('COULD NOT GRAB THE VISUALS FRAME', true); }
  });

  // ---------------- output ----------------
  $('#pf-save').addEventListener('click', () => {
    if (!P.src) { say('LOAD A PICTURE FIRST', true); return; }
    const was = P.cmp; P.cmp = false; render(P.anim ? performance.now() / 1000 : 1.7, true);
    cv.toBlob((b) => {
      P.cmp = was; if (!b) { say('SAVE FAILED', true); return; }
      const a = document.createElement('a'), u = URL.createObjectURL(b); a.href = u; a.download = `photofx-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); say('PNG SAVED TO YOUR DOWNLOADS'); redraw();
    }, 'image/png');
  });
  $('#pf-send').addEventListener('click', () => {
    if (!P.src) { say('LOAD A PICTURE FIRST', true); return; }
    if (typeof window.HS_VJ_USE_PHOTO !== 'function') { say('VISUALS IS NOT READY', true); return; }
    const was = P.cmp; P.cmp = false; render(P.anim ? performance.now() / 1000 : 1.7, true); P.cmp = was;
    const out = window.HS_PHOTOFX_OUT || document.createElement('canvas'), k = Math.min(1, 1280 / Math.max(P.W, P.H));
    out.width = Math.round(P.W * k); out.height = Math.round(P.H * k); out.getContext('2d').drawImage(cv, 0, 0, out.width, out.height);
    out.naturalWidth = out.width; out.naturalHeight = out.height; window.HS_PHOTOFX_OUT = out;
    const th = document.createElement('canvas'); th.width = 96; th.height = Math.max(8, Math.round(96 * out.height / out.width)); th.getContext('2d').drawImage(out, 0, 0, th.width, th.height);
    window.HS_PHOTOFX_THUMB = th.toDataURL('image/jpeg', 0.7);
    window.HS_VJ_USE_PHOTO(); redraw(); say('SENT TO VISUALS: SEE PICTURES IN THE VISUALS CONTROLS');
  });

  // ---------------- tips ----------------
  const tips = $('#pf-tips');
  const showTips = () => { if (!ls('hs-photofx-tips')) tips.classList.remove('hidden'); };
  $('#pf-tipsx').addEventListener('click', () => { ls('hs-photofx-tips', '1'); tips.classList.add('hidden'); });

  // ---------------- animation loop: 30 fps, only while this section is on screen ----------------
  let raf = 0, last = 0;
  function loop(ts) {
    raf = 0;
    if (!P.anim || !vis()) return;
    if (ts - last >= 33) { last = ts; render(ts / 1000); }
    raf = requestAnimationFrame(loop);
  }
  function kick() { if (P.anim && P.src && vis() && !raf) raf = requestAnimationFrame(loop); else if (!P.anim) redraw(); }
  const onShow = () => { if (vis()) { showTips(); fit(); kick(); redraw(); } else if (raf) { cancelAnimationFrame(raf); raf = 0; } };
  window.addEventListener('hs-crate-section', onShow); document.addEventListener('visibilitychange', onShow);
  if (typeof HS !== 'undefined' && HS.onView) HS.onView(onShow);
  window.addEventListener('resize', () => { fit(); });
  if (window.ResizeObserver) new ResizeObserver(() => fit()).observe(stage);

  // FIND: "photo fx", "effects", "glitch", ...
  (window.hsModules && hsModules.find ? { push: (e) => hsModules.find([e]) } : (window.FIND_EXTRA = window.FIND_EXTRA || [])).push(['PHOTO FX', 'MUSIC > PHOTO FX: box a part of a picture, auto look + effects', 'photo fx photism image picture effects glitch neon filter edit box select auto correct bloom halftone vj', () => { document.querySelector('.nav[data-view="crate"]')?.click(); setTimeout(() => HS.setCrateSection && HS.setCrateSection('photo'), 80); }]);

  syncUI();
  window.PHOTOFX = { P, loadFile, loadSource, setBox, magicFit, analyze, render, applyLook, sample: makeSample, gl: () => gl, glOK: () => glOK, readPixels: () => { const w = cv.width, h = cv.height, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(cv, 0, 0); return x.getImageData(0, 0, w, h); } };
})();
