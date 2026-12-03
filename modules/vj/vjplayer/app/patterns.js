'use strict';
// PATTERN PACK: six beat-reactive pattern generators (2026-11-26, Instagram round 1, item 8).
//   Checkerboard (rows and columns slide a square at a time), Camouflage (flowing chunky pixel blobs),
//   Pixel cloud (a few big pixel blobs), Soft circles (a ring of soft discs), Starburst (rays of dots),
//   Ribbons (dotted sine waves).
// Our own code, inspired by the look of a pattern visualizer seen in a reel. Nothing was copied from it.
//
// How one frame is made (all on the graphics card, in one shared WebGL2 canvas):
//   1. INK    the pattern itself at the full output size. Every edge is worked out in screen pixels with a
//             one-pixel ramp, so cells and dots are crisp at any render size. Trails live here too: the last
//             ink picture fades by the clock and is kept where it is brighter than the new one; a small
//             subtraction makes sure it reaches true black instead of hanging at a faint grey.
//   2. GLOW   two small blurred copies of the ink (quarter and eighth size, half-float so there are no steps).
//   3. FINAL  background + ink + glow, with a hair of noise where there is glow or a background gradient so
//             the soft parts never show bands. Flat colours and black stay exactly flat and black.
// Motion: everything moves by the clock (same at 60 and 144 frames a second). A beat (any real beat the app
// hears: kicks, MIDI clock, OSC) gives an eased step with a slight overshoot plus a short swell. In silence
// the patterns only drift slowly: no beats are made up.
(() => {
  const VJ = window.VJ; if (!VJ || !VJ.registerSource) return;
  const el = VJ.el, A = VJ.audio, B = VJ.beat;

  /* ------------------------------------------------------------ what there is to pick from */
  const KINDS = [
    ['pat-checker', 'Checkerboard', 'Pattern: Checkerboard'],
    ['pat-camo', 'Camouflage', 'Pattern: Camouflage'],
    ['pat-cloud', 'Pixel cloud', 'Pattern: Pixel cloud'],
    ['pat-circles', 'Soft circles', 'Pattern: Soft circles'],
    ['pat-burst', 'Starburst', 'Pattern: Starburst'],
    ['pat-ribbons', 'Ribbons', 'Pattern: Ribbons']
  ];
  const SHAPES = [['● Circle', 'circle'], ['■ Square', 'square'], ['▲ Triangle', 'triangle'], ['★ Star', 'star'], ['✚ Plus', 'plus'], ['♥ Heart', 'heart']];
  const SHAPE_ID = { circle: 0, square: 1, triangle: 2, star: 3, plus: 4, heart: 5 };
  // background, colour 1, colour 2, and (optional) a soft glow in the background
  const PALS = {
    subashton: { label: 'SUBASHTON (cyan / pink on black)', bg: '#000000', c1: '#19d3e6', c2: '#ff3d9a' },
    'subashton-purple': { label: 'SUBASHTON (cyan / pink on purple)', bg: '#0b0418', c1: '#19d3e6', c2: '#ff3d9a', glow: '#3b1a80' },
    matrix: { label: 'Matrix green', bg: '#000000', c1: '#00ff55', c2: '#b8ffd0' },
    plum: { label: 'Plum dusk', bg: '#130716', c1: '#fff1e6', c2: '#ffb3d1', glow: '#6e3355' },
    ink: { label: 'Cream and ink', bg: '#fff1c4', c1: '#0c0b0a', c2: '#ff8fa6' },
    blush: { label: 'Blush', bg: '#ffc6cc', c1: '#ffffff', c2: '#fff0c9' },
    mist: { label: 'Lavender mist', bg: '#b6a6ff', c1: '#9eeaf0', c2: '#efe9ff' },
    ember: { label: 'Ember', bg: '#ff7b5e', c1: '#e9f562', c2: '#ffab52' },
    mono: { label: 'White on black', bg: '#000000', c1: '#ffffff', c2: '#8c8c8c' }
  };
  const PAL_OPTS = Object.keys(PALS).map(k => [PALS[k].label, k]).concat([['Custom (pick your own)', 'custom']]);
  const DEF = {
    'pat-checker': { shape: 'square', glow: 0, trails: 0, density: 0.45 },
    'pat-camo': { shape: 'circle', glow: 0, trails: 0, density: 0.5 },
    'pat-cloud': { shape: 'square', glow: 0, trails: 0, density: 0.5 },
    'pat-circles': { shape: 'circle', glow: 0.35, trails: 0.2, density: 0.4, contrast: 0.35 },
    'pat-burst': { shape: 'circle', glow: 0.45, trails: 0.15, density: 0.5 },
    'pat-ribbons': { shape: 'circle', glow: 0.45, trails: 0.15, density: 0.5 }
  };
  const num = (v, d) => (v == null || isNaN(v) ? d : +v);
  const hex = (h) => { h = /^#[0-9a-f]{6}$/i.test(h || '') ? h : '#000000'; return [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255]; };
  function colours(clip) {
    if (clip.pal === 'custom') return { bg: hex(clip.cbg || '#000000'), c1: hex(clip.cc1 || '#19d3e6'), c2: hex(clip.cc2 || '#ff3d9a'), glow: null };
    const p = PALS[clip.pal] || PALS.subashton; return { bg: hex(p.bg), c1: hex(p.c1), c2: hex(p.c2), glow: p.glow ? hex(p.glow) : null };
  }

  /* ------------------------------------------------------------ shaders */
  const VERT = '#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';
  const INK_HEAD = `#version 300 es
precision highp float;
uniform vec2 res; uniform float t, kick, bass, dens, inten, contrast, decay, floorv;
uniform vec4 sp; uniform int shape, ncol; uniform vec3 c1, c2; uniform sampler2D prev; uniform float amp[96];
out vec4 o;
const float TAU = 6.28318530718;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float dot2(vec2 v){ return dot(v, v); }
// distance to the picked shape; the shape fits inside a circle of radius 1 (negative = inside)
float sdShape(vec2 p){
  if (shape == 1) { vec2 d = abs(p) - vec2(.80); return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - .12; }
  if (shape == 2) { const float k = 1.7320508; float r = .92; p.y += .22; p.x = abs(p.x) - r; p.y = p.y + r / k;
    if (p.x + k*p.y > 0.) p = vec2(p.x - k*p.y, -k*p.x - p.y) / 2.; p.x -= clamp(p.x, -2.*r, 0.); return -length(p) * sign(p.y); }
  if (shape == 3) { const vec2 k1 = vec2(.809016994, -.587785252); const vec2 k2 = vec2(-.809016994, -.587785252); float r = 1.05, rf = .47;
    p.x = abs(p.x); p -= 2.*max(dot(k1, p), 0.)*k1; p -= 2.*max(dot(k2, p), 0.)*k2; p.x = abs(p.x); p.y -= r;
    vec2 ba = rf*vec2(-k1.y, k1.x) - vec2(0, 1); float h = clamp(dot(p, ba)/dot(ba, ba), 0., r); return length(p - ba*h) * sign(p.y*ba.x - p.x*ba.y); }
  if (shape == 4) { vec2 b = vec2(.95, .30); p = abs(p); p = (p.y > p.x) ? p.yx : p.xy; vec2 q = p - b; float k = max(q.y, q.x);
    vec2 w = (k > 0.) ? q : vec2(b.y - p.x, -k); return sign(k) * length(max(w, 0.)); }
  if (shape == 5) { p = p*.6 + vec2(0., .56); p.x = abs(p.x);
    float d = (p.y + p.x > 1.) ? sqrt(dot2(p - vec2(.25, .75))) - .35355339 : sqrt(min(dot2(p - vec2(0., 1.)), dot2(p - .5*max(p.x + p.y, 0.)))) * sign(p.x - p.y);
    return d / .6; }
  return length(p) - 1.;
}
// how much of this pixel a shape of radius rad (in screen-height units) centred at q covers: a one-pixel ramp
float shapeCov(vec2 q, float rad){ if (rad < .35/res.y) return 0.; float lim = rad*1.36 + 1./res.y; if (dot(q, q) > lim*lim) return 0.; return clamp(.5 - sdShape(q/rad)*rad*res.y, 0., 1.); }
void put(inout vec4 acc, vec3 c, float a){ acc = vec4(c*a, a) + acc*(1. - a); }
`;
  const INK_TAIL = `
void main(){
  vec2 uv = (gl_FragCoord.xy - .5*res) / res.y;
  vec4 acc = vec4(0.);
  pat(acc, uv);
  vec4 old = max(texture(prev, gl_FragCoord.xy/res)*decay - floorv, 0.);
  o = max(acc, old);
}`;
  // no trails and no glow: the whole picture in one go, straight to the screen (no buffers needed)
  const INK_TAIL_DIRECT = `
uniform vec3 bg, bgGlow; uniform float soft, frame;
void main(){
  vec2 uv = (gl_FragCoord.xy - .5*res) / res.y;
  vec4 acc = vec4(0.);
  pat(acc, uv);
  vec2 q = uv - vec2(.10, -.06);
  vec3 col = (bg + bgGlow*exp(-dot(q, q)*4.2))*(1. - acc.a) + acc.rgb;
  if (soft > 0.) { float lum = max(col.r, max(col.g, col.b));
    float n = (h21(gl_FragCoord.xy + frame*17.13) + h21(gl_FragCoord.xy*1.37 + 31.7 - frame*5.71) - 1.)/255.;
    col += n*smoothstep(.3/255., 2.5/255., lum); }
  o = vec4(col, 1.);
}`;
  const PAT = {
    // rows and columns of squares slide one square at a time (sp.x rows, sp.y columns), and a slow wave makes them breathe
    'pat-checker': `void pat(inout vec4 acc, vec2 uv){
  float n = floor(mix(5., 17., dens) + .5);
  vec2 g = uv*n;
  g.y += (mod(floor(g.x), 2.) < 1. ? 1. : -1.) * sp.y;
  g.x += (mod(floor(g.y), 2.) < 1. ? 1. : -1.) * sp.x;
  vec2 id = floor(g), f = fract(g) - .5;
  if (mod(id.x + id.y, 2.) < 1.) return;
  vec2 pc = uv - f/n;
  float wave = .5 + .5*sin(dot(pc, vec2(4.2, 6.1)) - t*1.3 - bass*1.2);
  float w = mix(.5, .1, contrast);
  float sz = mix(1., smoothstep(.5 - w, .5 + w, wave), clamp(inten*.55, 0., 1.));
  float rad = .43*sz*(1. + kick*.10)/n;
  vec3 c = (ncol == 3 && h21(mod(id, 64.) + 7.) > .84) ? c2 : c1;
  put(acc, c, shapeCov(f/n, rad));
}`,
    // a flowing noise field, read once per cell, cut into two or three flat levels
    'pat-camo': `void pat(inout vec4 acc, vec2 uv){
  float n = floor(mix(20., 62., dens) + .5);
  vec2 g = uv*n; vec2 id = floor(g), f = fract(g) - .5; vec2 pc = (id + .5)/n;
  vec2 q = pc*2.4 + vec2(t*.10, -t*.065) + sp.x*vec2(.085, .04);
  q += .85*vec2(vnoise(q*1.6 + 3.1 + t*.03), vnoise(q*1.6 - 7.3 - t*.02));
  float v = vnoise(q)*.72 + vnoise(q*2.2 + 11.)*.28;
  float th1 = mix(.62, .44, clamp(inten, 0., 1.)) - kick*.035 - bass*.02, th2 = th1 + .19;
  float w = mix(.11, .006, contrast);
  float s1 = smoothstep(th1 - w, th1 + w, v);
  float m2 = (ncol == 3 && v > th2) ? 1. : 0.;
  put(acc, mix(c1, c2, m2), shapeCov(f/n, .47*s1/n));
}`,
    // a few big soft blobs that drift and merge, drawn as chunky cells
    'pat-cloud': `void pat(inout vec4 acc, vec2 uv){
  float n = floor(mix(13., 40., dens) + .5);
  vec2 g = uv*n; vec2 id = floor(g), f = fract(g) - .5; vec2 pc = (id + .5)/n;
  float fld = 0.;
  for (int i = 0; i < 6; i++) { float fi = float(i);
    vec2 c = vec2(.70*sin(t*.19*(1. + .13*fi) + fi*2.4 + sp.x*.35), .34*sin(t*.16*(1. + .21*fi) + fi*4.1 + sp.x*.22));
    float r = (.115 + .04*sin(fi*1.7 + 1.))*(.65 + .55*clamp(inten, 0., 2.))*(1. + kick*.14 + bass*.08);
    fld += r*r/(dot2(pc - c) + 1e-4); }
  float w = mix(.55, .03, contrast);
  float s1 = smoothstep(1. - w, 1. + w, fld);
  float m2 = (ncol == 3 && fld > 2.4) ? 1. : 0.;
  put(acc, mix(c1, c2, m2), shapeCov(f/n, .47*s1/n));
}`,
    // a ring of soft discs that breathes and turns half a place on each beat, with a few strays drifting behind
    'pat-circles': `float disc(vec2 q, float rad, float soft){ float lim = rad*1.36 + soft; if (dot(q, q) > lim*lim) return 0.; float d = sdShape(q/rad)*rad; float a = clamp((soft*.5 - d)/(soft + 1./res.y), 0., 1.); return a*a*(3. - 2.*a); }
void pat(inout vec4 acc, vec2 uv){
  float N = floor(mix(5., 13., dens) + .5);
  float I = clamp(inten, 0., 2.);
  float rd = (.075 + .022*I)*(1. + kick*.20);
  float soft = mix(.60, .02, contrast)*rd;
  if (ncol == 3) for (int i = 0; i < 7; i++) { float fi = float(i);
    float y = fract(h21(vec2(fi, 3.)) + t*(.016 + .012*h21(vec2(fi, 9.)))) - .5;
    vec2 c = vec2((h21(vec2(fi, 5.)) - .5)*1.7 + .03*sin(t*.4 + fi), y*1.3);
    float fade = smoothstep(.65, .50, abs(y*1.3));
    put(acc, c2, .62*fade*disc(uv - c, rd*(.32 + .3*h21(vec2(fi, 1.))), soft)); }
  float R = (.125 + .075*I) + kick*.035 + bass*.02;
  float rot = t*.11 + sp.x*(3.14159265/N);
  float a = 0.;
  for (int i = 0; i < 13; i++) { if (float(i) >= N) break; float fi = float(i);
    float an = rot + fi*TAU/N; float Ri = R*(1. + .14*sin(t*.8 + fi*2.4));
    a = 1. - (1. - a)*(1. - .9*disc(uv - Ri*vec2(cos(an), sin(an)), rd, soft)); }
  put(acc, c1, a);
}`,
    // an inner ring of dots, and rays of dots that stream outward; each ray has its own length (amp[])
    'pat-burst': `void pat(inout vec4 acc, vec2 uv){
  float NR = floor(mix(28., 84., dens) + .5), da = TAU/NR;
  float rot = t*.045 + sp.x*da*.5;
  float base = .0050*mix(1.9, .8, dens);   // fewer rays = bigger dots, so the picked shape can be read
  float r0 = .132*(1. + kick*.06), dr = base*4.1, dotR = base*(1. + kick*.22);
  float ang = atan(uv.y, uv.x) - rot, flow = fract(t*.30);
  float kf = ang/da, k0 = floor(kf + .5);
  for (int s = 0; s < 2; s++) {
    float k = k0 + (s == 0 ? 0. : (kf > k0 ? 1. : -1.));
    float L = .045 + .30*clamp(inten, 0., 2.)*amp[int(mod(k, NR))];
    float ak = k*da + rot; vec2 dir = vec2(cos(ak), sin(ak));
    float along = dot(uv, dir), perp = dot(uv, vec2(-dir.y, dir.x));
    float j = max(floor((along - r0)/dr - flow + .5), 0.);
    float rel = (j + flow)*dr;
    float sz = smoothstep(dr*.3, dr*1.1, rel) * (1. - smoothstep(L - dr*1.6, L, rel));
    sz *= mix(mix(1., .5, clamp(rel/.34, 0., 1.)), 1., contrast*.7);
    vec3 c = ncol == 3 ? mix(c1, c2, smoothstep(.30, .95, rel/L)) : c1;
    put(acc, c, shapeCov(vec2(perp, along - r0 - rel), min(dotR, (r0 + rel)*da*.40)*sz));
  }
  float k2 = floor(ang/da), a2 = (k2 + .5)*da + rot, r1 = r0 - dr*1.05;
  put(acc, c1, shapeCov(uv - r1*vec2(cos(a2), sin(a2)), min(dotR*.92, r1*da*.38)));
}`,
    // four dotted sine waves (two of them doubled), dots streaming along each wave
    'pat-ribbons': `void pat(inout vec4 acc, vec2 uv){
  float dx = mix(.034, .0115, dens);
  float amp1 = (.065 + .125*clamp(inten, 0., 2.))*(1. + kick*.28 + bass*.12);
  float dotR = min(.011, dx*.30)*(1. + kick*.25);
  for (int i = 0; i < 6; i++) {
    float b = i < 4 ? float(i) : float(i - 4)*2.; bool twin = i >= 4;
    float fr = 2.0 + .65*b, sgn = mod(b, 2.) < 1. ? 1. : -1.;
    float ph = sgn*t*(.55 + .12*b) + b*1.7 + sp.x*.45*sgn + (twin ? .38 : 0.);
    float off = (b - 1.5)*.082;
    float flow = fract(t*(.22 + .05*b));
    float n0 = floor(uv.x/dx - flow + .5);
    vec3 c = (ncol == 3 && mod(b, 2.) >= 1.) ? c2 : c1;
    float x0 = (n0 + flow)*dx, y0 = off + amp1*(sin(x0*fr + ph) + .33*sin(x0*fr*2.3 - ph*1.3 + b));
    if (abs(uv.y - y0) > amp1*fr*1.94*dx + dotR*1.5) continue;
    for (int m = -1; m <= 1; m++) {
      float xn = (n0 + float(m) + flow)*dx;
      float yn = off + amp1*(sin(xn*fr + ph) + .33*sin(xn*fr*2.3 - ph*1.3 + b));
      float depth = .5 + .5*cos(xn*fr + ph + .8);
      float lift = mix(mix(.42, 1., depth), 1., contrast*.55);
      put(acc, c, mix(.6, 1., depth)*shapeCov(uv - vec2(xn, yn), dotR*lift));
    }
  }
}`
  };
  const HEAD2 = '#version 300 es\nprecision highp float;\nout vec4 o;\n';
  const FRAG_DOWN = HEAD2 + `uniform sampler2D src; uniform vec2 inv;   // inv = 1 / size of the target
void main(){ vec2 uv = gl_FragCoord.xy*inv; vec2 d = inv*.25;
  o = .25*(texture(src, uv + vec2(-d.x, -d.y)) + texture(src, uv + vec2(d.x, -d.y)) + texture(src, uv + vec2(-d.x, d.y)) + texture(src, uv + d)); }`;
  const FRAG_BLUR = HEAD2 + `uniform sampler2D src; uniform vec2 inv, dir;
void main(){ vec2 uv = gl_FragCoord.xy*inv; vec2 a = dir*1.3846153846, b = dir*3.2307692308;
  o = texture(src, uv)*.2270270270 + (texture(src, uv + a) + texture(src, uv - a))*.3162162162 + (texture(src, uv + b) + texture(src, uv - b))*.0702702703; }`;
  const FRAG_FINAL = HEAD2 + `uniform sampler2D ink, g1, g2; uniform vec2 res; uniform vec3 bg, bgGlow; uniform float glow, soft, frame;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec2 uvn = gl_FragCoord.xy/res, uv = (gl_FragCoord.xy - .5*res)/res.y;
  vec4 k = texture(ink, uvn);
  vec3 b = bg + bgGlow*exp(-dot(uv - vec2(.10, -.06), uv - vec2(.10, -.06))*4.2);
  vec3 col = b*(1. - k.a) + k.rgb;
  col += (texture(g1, uvn).rgb*.55 + texture(g2, uvn).rgb*.95)*glow;
  if (soft > 0.) { float lum = max(col.r, max(col.g, col.b));
    float n = (h21(gl_FragCoord.xy + frame*17.13) + h21(gl_FragCoord.xy*1.37 + 31.7 - frame*5.71) - 1.)/255.;
    col += n*smoothstep(.3/255., 2.5/255., lum); }
  o = vec4(col, 1.);
}`;

  /* ------------------------------------------------------------ the shared renderer */
  const info = { ready: false, format: 'none', why: '', buffers: 0 };
  let G = null;   // null = not tried yet, false = not available
  const res = new Map();   // clip canvas -> its buffers on the graphics card
  function initGL() {
    if (G !== null) return G;
    try {
      const cv = document.createElement('canvas'); cv.width = 16; cv.height = 16;
      const gl = cv.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 not available');
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); info.ready = false; if (VJ.gpuLost) VJ.gpuLost('patterns WebGL'); });
      cv.addEventListener('webglcontextrestored', () => { G = null; res.clear(); info.buffers = 0; });   // everything is rebuilt on the next frame
      const half = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
      const vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs, VERT); gl.compileShader(vs);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      G = { cv, gl, vs, half, progs: {} };
      info.ready = true; info.format = half ? 'half-float' : '8-bit'; info.why = '';
    } catch (e) { console.warn('patterns: ' + e.message); info.why = e.message; G = false; }
    return G;
  }
  function prog(name, frag, names) {
    if (name in G.progs) return G.progs[name];
    const gl = G.gl, fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs, frag); gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) { if (!gl.isContextLost()) console.error('patterns: shader ' + name + ': ' + gl.getShaderInfoLog(fs)); return (G.progs[name] = null); }
    const pr = gl.createProgram(); gl.attachShader(pr, G.vs); gl.attachShader(pr, fs); gl.bindAttribLocation(pr, 0, 'p'); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.error('patterns: link ' + name + ': ' + gl.getProgramInfoLog(pr)); return (G.progs[name] = null); }
    const u = {}; names.forEach(n => { u[n] = gl.getUniformLocation(pr, n); });
    return (G.progs[name] = { pr, u });
  }
  const INK_U = ['res', 't', 'kick', 'bass', 'dens', 'inten', 'contrast', 'decay', 'floorv', 'sp', 'shape', 'ncol', 'c1', 'c2', 'prev', 'amp'];
  function target(w, h) {
    const gl = G.gl, tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    if (G.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo, w, h };
  }
  function freeRes(r) { const gl = G && G.gl; if (!gl || !r) return; [r.a, r.b, r.q1, r.q2, r.e1, r.e2].forEach(x => { if (x) { gl.deleteTexture(x.tex); gl.deleteFramebuffer(x.fbo); } }); }
  function resFor(cv, w, h, now) {
    let r = res.get(cv);
    if (r && (r.w !== w || r.h !== h)) { freeRes(r); r = null; }   // render size changed: new buffers (the motion carries on, it lives in the state, not here)
    if (!r) {
      const qw = Math.max(2, w >> 2), qh = Math.max(2, h >> 2), ew = Math.max(2, w >> 3), eh = Math.max(2, h >> 3);
      r = { w, h, a: target(w, h), b: target(w, h), q1: target(qw, qh), q2: target(qw, qh), e1: target(ew, eh), e2: target(ew, eh) };
      res.set(cv, r); info.buffers = res.size;
    }
    r.used = now; return r;
  }
  let sweepAt = 0;
  function sweep(now) {   // give back the buffers of patterns that have not been drawn for a few seconds
    if (now - sweepAt < 2000) return; sweepAt = now;
    res.forEach((r, cv) => { if (now - r.used > 4000) { freeRes(r); res.delete(cv); } }); info.buffers = res.size;
  }
  function pass(pg, tgt, w, h) { const gl = G.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.fbo : null); gl.viewport(0, 0, w, h); gl.useProgram(pg.pr); }
  const bindTex = (unit, t) => { const gl = G.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.tex); };

  VJ.onFrame((now) => { if (G && res.size) sweep(now); });   // runs every frame of the app, also when no pattern is drawing any more
  let frameNo = 0;
  function draw(kind, cv, st, p) {
    if (!initGL()) return false;
    const gl = G.gl; if (gl.isContextLost()) return true;   // the graphics card is restarting: keep the last picture
    const w = cv.width, h = cv.height;
    const setInk = (u) => {
      gl.uniform2f(u.res, w, h); gl.uniform1f(u.t, st.t); gl.uniform1f(u.kick, st.kick); gl.uniform1f(u.bass, st.bass);
      gl.uniform1f(u.dens, p.dens); gl.uniform1f(u.inten, p.inten); gl.uniform1f(u.contrast, p.contrast);
      gl.uniform4f(u.sp, st.sx, st.sy, 0, 0); gl.uniform1i(u.shape, p.shape); gl.uniform1i(u.ncol, p.ncol);
      gl.uniform3fv(u.c1, p.col.c1); gl.uniform3fv(u.c2, p.col.c2); gl.uniform1fv(u.amp, st.amp); };
    const toClip = () => { const g = cv.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(G.cv, 0, 0); g.globalCompositeOperation = 'source-over'; };
    if (G.cv.width !== w || G.cv.height !== h) { G.cv.width = w; G.cv.height = h; }
    if (!(p.glow > 0) && !(p.decay > 0)) {
      const one = prog(kind + '/direct', INK_HEAD + PAT[kind] + INK_TAIL_DIRECT, INK_U.concat(['bg', 'bgGlow', 'soft', 'frame'])); if (!one) return false;
      pass(one, null, w, h); setInk(one.u);
      gl.uniform3fv(one.u.bg, p.col.bg); gl.uniform3fv(one.u.bgGlow, p.col.glow || [0, 0, 0]); gl.uniform1f(one.u.soft, p.col.glow ? 1 : 0); gl.uniform1f(one.u.frame, (frameNo = (frameNo + 1) % 1024));
      gl.drawArrays(gl.TRIANGLES, 0, 3); toClip(); return true;
    }
    const ink = prog(kind, INK_HEAD + PAT[kind] + INK_TAIL, INK_U), down = prog('down', FRAG_DOWN, ['src', 'inv']), blur = prog('blur', FRAG_BLUR, ['src', 'inv', 'dir']), fin = prog('final', FRAG_FINAL, ['ink', 'g1', 'g2', 'res', 'bg', 'bgGlow', 'glow', 'soft', 'frame']);
    if (!ink || !down || !blur || !fin) return false;
    const r = resFor(cv, w, h, p.now);
    // 1. ink (+ trails from the last ink picture)
    const src = r.a, dst = r.b; r.a = dst; r.b = src;
    pass(ink, dst, w, h); const u = ink.u;
    setInk(u); gl.uniform1f(u.decay, p.decay); gl.uniform1f(u.floorv, G.half ? 0.0025 : 1.6 / 255);
    bindTex(0, src); gl.uniform1i(u.prev, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 2. glow: quarter size (tight) and eighth size (wide), each blurred across then down
    if (p.glow > 0) {
      const q1 = r.q1, q2 = r.q2, e1 = r.e1, e2 = r.e2;
      const blurPair = (x, y) => { pass(blur, y, y.w, y.h); gl.uniform2f(blur.u.inv, 1 / y.w, 1 / y.h); gl.uniform2f(blur.u.dir, 1 / y.w, 0); bindTex(0, x); gl.uniform1i(blur.u.src, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
        pass(blur, x, x.w, x.h); gl.uniform2f(blur.u.inv, 1 / x.w, 1 / x.h); gl.uniform2f(blur.u.dir, 0, 1 / x.h); bindTex(0, y); gl.uniform1i(blur.u.src, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); };
      const shrink = (x, y) => { pass(down, y, y.w, y.h); gl.uniform2f(down.u.inv, 1 / y.w, 1 / y.h); bindTex(0, x); gl.uniform1i(down.u.src, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); };
      shrink(dst, q1); blurPair(q1, q2);                      // q1 = tight glow
      shrink(q1, e1); blurPair(e1, e2); blurPair(e1, e2);         // e1 = wide glow
    }
    // 3. final picture into the shared canvas, then copied to this clip's own canvas
    pass(fin, null, w, h); const f = fin.u;
    gl.uniform2f(f.res, w, h); gl.uniform3fv(f.bg, p.col.bg); gl.uniform3fv(f.bgGlow, p.col.glow || [0, 0, 0]);
    gl.uniform1f(f.glow, p.glow * 1.5); gl.uniform1f(f.soft, (p.glow > 0 || p.col.glow) ? 1 : 0); gl.uniform1f(f.frame, (frameNo = (frameNo + 1) % 1024));
    bindTex(0, dst); gl.uniform1i(f.ink, 0); bindTex(1, r.q1); gl.uniform1i(f.g1, 1); bindTex(2, r.e1); gl.uniform1i(f.g2, 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    toClip();
    return true;
  }

  /* ------------------------------------------------------------ motion (per tile), all by the clock */
  const states = new WeakMap();
  function stateOf(cv) {
    let s = states.get(cv);
    if (!s) { s = { t: Math.random() * 40, last: 0, kick: 0, bass: 0, count: null, sx: 0, sy: 0, vx: 0, vy: 0, tx: 0, ty: 0, axis: 0, amp: new Float32Array(96).fill(0.5), steps: 0 }; states.set(cv, s); }
    return s;
  }
  let spec = null;
  const n1 = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); const h = (k) => { const s = Math.sin(k * 127.1 + 31.7) * 43758.5453; return s - Math.floor(s); }; return h(i) + (h(i + 1) - h(i)) * u; };
  function step(kind, clip, st, now) {
    const dt = Math.min(0.1, st.last ? Math.max(0, (now - st.last) / 1000) : 0.016); st.last = now;
    const react = num(clip.reactivity, 1), audioOn = VJ.feature('audio');
    const ease = (tau) => 1 - Math.exp(-dt / tau);
    st.bass += ((audioOn ? Math.min(1, (A.bass || 0) * react) : 0) - st.bass) * ease(0.09);
    const kt = Math.min(1.5, (B.pulse || 0) * react);
    st.kick += (kt - st.kick) * ease(kt > st.kick ? 0.035 : 0.13);   // quick but not instant up, gentle down
    st.t += dt * num(clip.speed, 1) * (1 + st.bass * 0.5);
    // a real beat: one eased step. Checkerboard alternates rows and columns, but never starts the other while one is still sliding.
    if (st.count === null) st.count = B.count;
    if (B.count !== st.count) {
      st.count = B.count;
      if (react > 0) {
        st.steps++;
        if (kind === 'pat-checker') { const movingX = Math.abs(st.tx - st.sx) > 0.03, movingY = Math.abs(st.ty - st.sy) > 0.03; if (movingX) st.tx++; else if (movingY) st.ty++; else { if (st.axis) st.ty++; else st.tx++; st.axis ^= 1; } }
        else st.tx++;
      }
    }
    // spring toward the target: settles in about half a beat, overshoots about 5%
    const T = Math.min(1, Math.max(0.3, 60 / Math.max(40, VJ.S.bpm || 120))), zeta = 0.7, om = 10 / T;
    for (let left = dt; left > 1e-5;) { const h = Math.min(left, 0.004); left -= h;
      st.vx += (om * om * (st.tx - st.sx) - 2 * zeta * om * st.vx) * h; st.sx += st.vx * h;
      st.vy += (om * om * (st.ty - st.sy) - 2 * zeta * om * st.vy) * h; st.sy += st.vy * h; }
    if (kind === 'pat-checker') {   // the checkerboard repeats exactly every 64 squares, so its counters can be kept small on a long night. The other patterns do not repeat: never wrap them.
      if (st.tx > 64 && Math.abs(st.tx - st.sx) < 1e-3) { st.tx -= 64; st.sx -= 64; }
      if (st.ty > 64 && Math.abs(st.ty - st.sy) < 1e-3) { st.ty -= 64; st.sy -= 64; }
    }
    // starburst: every ray has its own length. Slow rolling shapes, plus the real sound spectrum when music is coming in.
    if (kind === 'pat-burst') {
      const an = A.analyser; let data = null;
      if (an && A.running && audioOn && react > 0) { if (!spec || spec.length !== an.frequencyBinCount) spec = new Uint8Array(an.frequencyBinCount); an.getByteFrequencyData(spec); data = spec; }
      const up = ease(0.05), dn = ease(0.22);
      for (let k = 0; k < 96; k++) {
        let v = 0.22 + 0.42 * n1(k * 0.61 + st.t * 0.55) + 0.46 * n1(k * 3.7 - st.t * 1.1);
        if (data) { const m = k % 48, bin = 2 + Math.floor(Math.pow((m < 24 ? m : 47 - m) / 24, 1.6) * Math.min(200, data.length - 3)); v = v * 0.45 + Math.min(1, data[bin] / 255 * react) * 0.75; }
        v = Math.min(1.25, v + st.kick * 0.22);
        st.amp[k] += (v - st.amp[k]) * (v > st.amp[k] ? up : dn);
      }
    }
    return dt;
  }

  /* ------------------------------------------------------------ sources */
  const outSize = () => { try { if (typeof comp !== 'undefined' && comp && comp.width) return [comp.width, comp.height]; } catch (e) {} return [1280, 720]; };
  const makeClip = (kind, name) => Object.assign({ kind, name, pal: 'subashton', ncol: 3, shape: 'circle', density: 0.5, speed: 1, intensity: 1, contrast: 0.6, reactivity: 1, glow: 0, trails: 0, loop: true, fit: 'stretch' }, DEF[kind]);
  const TICK = {};
  // one frame of a pattern into cv, at cv's own size
  function render(kind, clip, cv, now, still) {
    const st = stateOf(cv), dt = still ? 0 : step(kind, clip, st, now);
    const trails = Math.min(1, Math.max(0, num(clip.trails, 0))), tau = 0.012 + trails * trails * 1.5;
    return draw(kind, cv, st, {
      now, dens: Math.min(1, Math.max(0, num(clip.density, 0.5))), inten: Math.max(0, num(clip.intensity, 1)), contrast: Math.min(1, Math.max(0, num(clip.contrast, 0.6))),
      glow: Math.min(1, Math.max(0, num(clip.glow, 0))), decay: trails > 0 && !still ? Math.exp(-dt / tau) : 0,
      shape: SHAPE_ID[clip.shape] || 0, ncol: clip.ncol === 2 || clip.ncol === '2' ? 2 : 3, col: colours(clip)
    });
  }
  KINDS.forEach(([kind, name]) => {
    const spec = {
      label: name,
      create() { const c = document.createElement('canvas'); const [w, h] = outSize(); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); return c; },
      tick(clip, cv, now) {
        const [w, h] = outSize(); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }   // always drawn at the real output size
        if (!render(kind, clip, cv, now)) { const g = cv.getContext('2d'); g.fillStyle = '#10161c'; g.fillRect(0, 0, w, h); g.fillStyle = '#ff3d9a'; g.font = 'bold ' + Math.round(h / 22) + 'px Segoe UI'; g.textAlign = 'center'; g.fillText('This pattern needs WebGL2, which is not available', w / 2, h / 2); }
      }
    };
    VJ.registerSource(kind, spec); TICK[kind] = spec.tick;
  });

  /* ------------------------------------------------------------ Patterns tab: its own grid of tiles + the controls of the picked tile
     The tiles are NOT in the video grid. They live in the project as S.patGrid.tiles and play as "free" layers (VJ.free): click = on,
     click again = off, like a video tile. They show in the Layers panel (opacity, blend, order) and stop with Blackout / Launchpad STOP. */
  const isOurs = (c) => !!c && !!PAT[c.kind];
  let tileN = 0;
  const newTile = (kind, name) => Object.assign(makeClip(kind, name || (KINDS.find(k => k[0] === kind) || [0, 'Pattern'])[1]), { id: 'pt' + (++tileN) + '_' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36) });
  function grid() {
    const S = VJ.S;
    if (!S.patGrid || !Array.isArray(S.patGrid.tiles)) S.patGrid = { tiles: KINDS.map(([kind, name]) => newTile(kind, name)), sel: 0 };
    S.patGrid.tiles = S.patGrid.tiles.filter(isOurs);
    if (!(S.patGrid.sel >= 0 && S.patGrid.sel < S.patGrid.tiles.length)) S.patGrid.sel = 0;
    return S.patGrid;
  }
  function selClip() { const s = VJ.S.sel; return s && s.type === 'clip' && VJ.S.layers[s.l] ? VJ.S.layers[s.l].clips[s.c] : null; }
  function colourRow(parent, label, get, set) {
    const r = el('div', 'ctlrow sel'), i = el('input'); i.type = 'color'; i.value = get(); i.className = 'gen-color';
    i.oninput = () => { set(i.value); VJ.changed(); }; r.append(el('label', null, label), i); parent.appendChild(r);
  }
  const css = document.createElement('style');
  css.textContent = '.pat-wrap{display:flex;gap:22px;align-items:flex-start;flex-wrap:wrap}.pat-left{flex:none}.pat-grid{display:grid;grid-template-columns:repeat(3,176px);gap:8px}' +
    '.pat-tile{width:176px;height:99px;position:relative;border:1px solid var(--line);border-radius:4px;overflow:hidden;cursor:pointer;background:#000}' +
    '.pat-tile canvas{width:100%;height:100%;display:block}.pat-tile .nm{position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.62);padding:2px 6px;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.pat-tile .on-badge{position:absolute;right:5px;top:5px;font-size:10px;font-weight:700;letter-spacing:1px;padding:1px 6px;border-radius:3px;background:var(--hot,var(--live));color:#000;display:none}' +
    '.pat-tile.on{border-color:var(--hot,var(--live));box-shadow:0 0 0 2px var(--hot,var(--live)) inset}.pat-tile.on .on-badge{display:block}' +
    '.pat-tile .fx-badge{position:absolute;left:5px;top:5px;font-size:10px;font-weight:700;letter-spacing:1px;padding:1px 6px;border-radius:3px;background:rgba(0,0,0,.7);color:var(--cy,var(--accent));border:1px solid var(--cy,var(--accent));display:none}.pat-tile.hasfx .fx-badge{display:block}' +
    '.pat-fxrow{display:flex;gap:10px;align-items:center;margin:2px 0 8px}.pat-fxrow span{color:var(--dim)}' +
    '.pat-tile.sel .nm{color:var(--cy,var(--accent))}.pat-tile.sel:not(.on){border-color:var(--cy,var(--accent))}' +
    '.pat-bar{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}.pat-bar select{max-width:150px}.pat-ctl{flex:1;min-width:420px}';
  document.head.appendChild(css);

  // small pictures in the tiles: a tile that is ON shows its real output; one that is off shows a still of its current settings
  const pv = new Map();   // tile id -> { cv (small render), sig }
  const sigOf = (c) => [c.kind, c.pal, c.ncol, c.shape, c.density, c.intensity, c.contrast, c.glow, c.cbg, c.cc1, c.cc2].join('|');
  function still(clip) {
    let p = pv.get(clip.id); if (!p) { p = { cv: document.createElement('canvas'), sig: '' }; p.cv.width = 352; p.cv.height = 198; pv.set(clip.id, p); stateOf(p.cv).t = 12 + (pv.size % 7) * 3.1; }
    const sig = sigOf(clip); if (p.sig !== sig) { p.sig = sig; try { render(clip.kind, clip, p.cv, performance.now(), true); } catch (e) { /* keeps the old still */ } }
    return p.cv;
  }
  // the effects a tile carries (tile.chain, edited in the Effects tab); only the ones switched on count
  const fxOn = (c) => (c && c.chain ? c.chain.filter(e => e && e.on !== false && VJ.EFFECTS[e.id]) : []);
  function paintTiles() {
    const tiles = document.querySelectorAll('#tabbody .pat-tile'); if (!tiles.length) return;
    const G2 = grid();
    tiles.forEach((t) => {
      const clip = G2.tiles[+t.dataset.i]; if (!clip) return; const on = VJ.free.isLive(clip);
      t.classList.toggle('on', on); t.classList.toggle('sel', +t.dataset.i === G2.sel); t.classList.toggle('hasfx', fxOn(clip).length > 0);
      const c = t.querySelector('canvas'), g = c.getContext('2d'), src = on ? VJ.mediaOf(clip) : still(clip);
      if (src && src.width) { g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, c.width, c.height); }
    });
  }
  setInterval(paintTiles, 140);

  VJ.registerTab('pat', 'Patterns', (body) => {
    const G2 = grid(), pct = (v) => Math.round(v * 100) + '%';
    const wrap = el('div', 'pat-wrap'), left = el('div', 'pat-left'), gridEl = el('div', 'pat-grid');
    G2.tiles.forEach((clip, i) => {
      const t = el('div', 'pat-tile'); t.dataset.i = i; t.title = 'Click to switch on, click again to switch off';
      const c = el('canvas'); c.width = 352; c.height = 198; const fb = el('div', 'fx-badge', 'FX'); fb.title = 'This tile has effects on it';
      t.append(c, el('div', 'on-badge', 'ON'), fb, el('div', 'nm', clip.name));
      t.onclick = () => { G2.sel = i; VJ.S.sel = { type: 'comp' }; if (VJ.editEffectsOf) VJ.editEffectsOf(clip, { quiet: true }); VJ.free.toggle(clip); VJ.changed(); VJ.refreshLive(); VJ.renderTab(); };
      gridEl.appendChild(t);
    });
    left.appendChild(gridEl);
    // add / copy / remove tiles
    const bar = el('div', 'pat-bar'), addSel = el('select'), addBtn = el('button', null, '+ Add tile'), copyBtn = el('button', null, 'Copy this tile'), delBtn = el('button', null, 'Remove this tile');
    KINDS.forEach(([kind, name]) => { const o = el('option', null, name); o.value = kind; addSel.appendChild(o); });
    addBtn.title = 'Adds a fresh tile of the kind picked on the left'; copyBtn.title = 'A second tile with the same settings, to make a variation'; delBtn.title = 'Takes the picked tile out of this grid';
    addBtn.onclick = () => { G2.tiles.push(newTile(addSel.value)); G2.sel = G2.tiles.length - 1; VJ.changed(); VJ.renderTab(); };
    copyBtn.onclick = () => { const c = G2.tiles[G2.sel]; if (!c) return; const k = Object.assign({}, c, { id: newTile(c.kind).id, name: c.name + ' 2' }); if (c.chain) k.chain = JSON.parse(JSON.stringify(c.chain));   /* its own copy of the effects, never shared with the original */ G2.tiles.splice(G2.sel + 1, 0, k); G2.sel++; VJ.changed(); VJ.renderTab(); };
    delBtn.onclick = () => { const c = G2.tiles[G2.sel]; if (!c) return; if (VJ.free.isLive(c)) VJ.free.toggle(c); pv.delete(c.id); G2.tiles.splice(G2.sel, 1); G2.sel = Math.max(0, G2.sel - 1); VJ.changed(); VJ.renderTab(); };
    bar.append(addSel, addBtn, copyBtn, delBtn); left.appendChild(bar);
    left.appendChild(el('div', 'hint', 'Click a tile: on. Click again: off. They play on top of your videos and show in the Layers panel.'));
    wrap.appendChild(left);
    // controls: a pattern clip picked in the video grid (older projects), else the picked tile
    const legacy = isOurs(selClip()) ? selClip() : null, clip = legacy || G2.tiles[G2.sel];
    const w = el('div', 'gen-tab pat-ctl');
    if (!clip) { w.appendChild(el('div', 'empty', 'No tiles yet. Use "+ Add tile".')); wrap.appendChild(w); body.appendChild(wrap); return; }
    const nameRow = el('div', 'ctlrow sel'), ni = el('input'); ni.type = 'text'; ni.value = clip.name || '';
    ni.oninput = () => { clip.name = ni.value; VJ.changed(); const n = gridEl.children[G2.sel] && !legacy ? gridEl.children[G2.sel].querySelector('.nm') : null; if (n) n.textContent = clip.name; };
    nameRow.append(el('label', null, legacy ? 'Name (tile in the video grid)' : 'Name'), ni); w.appendChild(nameRow);
    if (VJ.editEffectsOf) {   // effects for this tile only (Goop, Kaleidoscope, ...): opens the Effects tab on this tile
      const fr = el('div', 'pat-fxrow'), fbn = el('button', 'pat-fxbtn', 'Effects…'), names = fxOn(clip).map(e => VJ.EFFECTS[e.id].label);
      fbn.title = 'Add effects such as Goop to this tile only'; fbn.onclick = () => VJ.editEffectsOf(clip, legacy ? { grid: true } : null);
      fr.append(fbn, el('span', null, names.length ? 'On this tile: ' + names.join(', ') : 'No effects on this tile yet')); w.appendChild(fr);
    }
    VJ.selectRow(w, 'Colour set', PAL_OPTS, () => clip.pal || 'subashton', v => { clip.pal = v; VJ.renderTab(); });
    if (clip.pal === 'custom') {
      colourRow(w, 'Background', () => clip.cbg || '#000000', v => { clip.cbg = v; });
      colourRow(w, 'Colour 1', () => clip.cc1 || '#19d3e6', v => { clip.cc1 = v; });
      colourRow(w, 'Colour 2', () => clip.cc2 || '#ff3d9a', v => { clip.cc2 = v; });
    }
    VJ.selectRow(w, 'Colours used', [['Two (background + 1)', '2'], ['Three (background + 2)', '3']], () => String(clip.ncol === 2 || clip.ncol === '2' ? 2 : 3), v => { clip.ncol = +v; });
    VJ.selectRow(w, 'Shape', SHAPES, () => clip.shape || 'circle', v => { clip.shape = v; });
    VJ.slider(w, 'Density', 0, 1, 0.01, () => num(clip.density, 0.5), v => { clip.density = v; }, pct);
    VJ.slider(w, 'Motion speed', 0, 4, 0.05, () => num(clip.speed, 1), v => { clip.speed = v; }, v => v.toFixed(2) + '×');
    VJ.slider(w, 'Intensity', 0, 2, 0.05, () => num(clip.intensity, 1), v => { clip.intensity = v; }, pct);
    VJ.slider(w, 'Contrast', 0, 1, 0.01, () => num(clip.contrast, 0.6), v => { clip.contrast = v; }, pct);
    VJ.slider(w, 'Responsiveness', 0, 2, 0.05, () => num(clip.reactivity, 1), v => { clip.reactivity = v; }, pct);
    VJ.slider(w, 'Glow', 0, 1, 0.01, () => num(clip.glow, 0), v => { clip.glow = v; }, pct);
    VJ.slider(w, 'Trails', 0, 1, 0.01, () => num(clip.trails, 0), v => { clip.trails = v; }, pct);
    w.appendChild(el('div', 'hint', 'Contrast here means hard or soft shapes (soft = sizes fade in gradually). Responsiveness is how much the beat and the bass move it; at 0% it only drifts.'));
    wrap.appendChild(w); body.appendChild(wrap); paintTiles();
  }, { front: true });

  // test helper: what one frame of a pattern costs on the graphics card (draws it n times, then waits for the card to finish)
  function bench(kind, props, n) {
    if (!initGL() || !TICK[kind]) return -1;
    const cv = document.createElement('canvas'), [w, h] = outSize(); cv.width = w; cv.height = h;
    const clip = Object.assign(makeClip(kind, 'bench'), props || {}), gl = G.gl, px = new Uint8Array(4); let t = performance.now();
    TICK[kind](clip, cv, t); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now(); for (let i = 0; i < n; i++) { t += 16.67; TICK[kind](clip, cv, t); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const ms = (performance.now() - t0) / n;
    const r = res.get(cv); if (r) { freeRes(r); res.delete(cv); info.buffers = res.size; }
    return ms;
  }
  VJ.patterns = { info, bench, make: (kind) => makeClip(kind, (KINDS.find(k => k[0] === kind) || [0, 'Pattern'])[1]), grid, KINDS: KINDS.map(k => k[0]), PALS, SHAPES: SHAPES.map(s => s[1]), stateOf: (clip) => { const m = VJ.mediaOf(clip); return m ? states.get(m) : null; } };
})();
