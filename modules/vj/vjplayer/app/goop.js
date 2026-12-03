'use strict';
// GOOP: thick glossy liquid that follows whatever moves in the picture (any clip, layer or the webcam), on pure black.
// Our own effect, inspired by the look of "Goop for Resolume". Nothing from that plug-in is used here.
//
// How it works (one frame):
//   1. MOTION  (sim size, once)   compares this frame with the last one: where did things move, and which way?
//                                 Keeps a "presence" map (where movement has been lately) and a flow map (which way to smear).
//   2. LIQUID  (sim size, N times) moves the liquid along the flow + lets it drip, tops it up where there is presence,
//                                 and grows the maze / bubble pattern inside it (a reaction-diffusion pattern, several steps a frame).
//   3. SHADE   (full size, once)  turns the liquid's thickness into a lit, glossy surface with a colour gradient
//                                 (a tiny blurred copy of the liquid tells it how deep inside a blob each point is: hot core, dark rim).
// The simulation runs in its own half-float buffers at a fixed size (432 lines), so changing the render size never wipes
// the liquid. Steps come from the clock, so 60 and 144 frames a second look the same; they are capped at 8 a frame, so
// under about 50 frames a second the pattern crawls a little slower instead of dragging the frame rate down further.
(() => {
  const VJ = window.VJ; if (!VJ || !VJ.registerEffect) return;
  const P = (key, label, min, max, step, def) => ({ key, label, min, max, step, def });
  const PARAMS = [
    P('look', 'Look (0 molten, 1 maze)', 0, 1, 1, 0),
    P('flow', 'Flow', 0, 1, 0.01, 0.5),
    P('thick', 'Line thickness', 0, 1, 0.01, 0.3),
    P('gloss', 'Gloss', 0, 1, 0.01, 0.7),
    P('col', 'Colours (0 cycle, 1 fire, 2 sunset, 3 acid, 4 gold, 5 SUBASHTON)', 0, 5, 1, 1),
    P('sweep', 'Colour sweep', 0, 1, 0.01, 0.3),
    P('melt', 'Melt time', 0, 1, 0.01, 0.5),
    P('still', 'Keep still shapes (for logos)', 0, 1, 0.01, 0.3),
    P('cut', 'Brightness cut-off (raise in a bright room)', 0.02, 0.95, 0.01, 0.12),
    P('beat', 'Follows beat', 0, 1, 0.01, 0.6)
  ];
  const info = { ready: false, format: 'none', simW: 0, simH: 0, steps: 0, kick: 0, why: '' };
  VJ.goop = info;

  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false });
  const passThrough = { label: 'Goop (liquid)', params: PARAMS, apply: () => null };
  if (!gl) { info.why = 'WebGL2 not available'; console.warn('goop: WebGL2 not available, effect is off'); VJ.registerEffect('goop', passThrough); return; }

  /* ------------------------------------------------------------ shaders */
  const VERT = '#version 300 es\nin vec2 a; out vec2 v; void main(){ gl_Position = vec4(a, 0.0, 1.0); v = a * 0.5 + 0.5; }';
  const HEAD = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D u_src, u_A, u_B, u_W;   // u_W = a very soft copy of the liquid amount (how deep inside a blob we are); u_src = the picture; u_A = liquid (r amount, g/b pattern, a last frame's brightness); u_B = motion (rg flow, b recent movement)
uniform vec2 u_px;                   // one simulation pixel
uniform float u_time, u_asp;
const vec3 LV = vec3(0.299, 0.587, 0.114);
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
float lumAt(vec2 p){ vec2 h = u_px * 0.25;   // brightness of the picture, averaged over one simulation pixel
  vec3 c = texture(u_src, p + h).rgb + texture(u_src, p - h).rgb + texture(u_src, p + vec2(h.x, -h.y)).rgb + texture(u_src, p + vec2(-h.x, h.y)).rgb;
  return dot(c, LV) * 0.25; }
`;
  // 1. MOTION
  const MOTION = `uniform float u_first, u_k, u_fade, u_reach;
void main(){
  vec2 e = u_px; vec4 b = texture(u_B, v);
  float L = lumAt(v), Lp = mix(texture(u_A, v).a, L, u_first), dI = L - Lp;
  vec2 g = vec2(lumAt(v + vec2(e.x, 0.0)) - lumAt(v - vec2(e.x, 0.0)), lumAt(v + vec2(0.0, e.y)) - lumAt(v - vec2(0.0, e.y))) * 0.5;
  float mo = smoothstep(0.025, 0.10, abs(dI));                       // "something moved here" (small camera noise is ignored)
  vec2 flow = -dI * g / (dot(g, g) + 0.0015);                        // which way it moved, in sim pixels per frame
  flow *= min(1.0, 5.0 / (length(flow) + 1e-4));
  vec2 pv = v - b.rg * e * u_k;                                      // the old flow is carried along by itself and smoothed
  vec2 bo = texture(u_B, pv).rg;
  vec2 bn = (texture(u_B, pv + vec2(e.x, 0.0)).rg + texture(u_B, pv - vec2(e.x, 0.0)).rg + texture(u_B, pv + vec2(0.0, e.y)).rg + texture(u_B, pv - vec2(0.0, e.y)).rg) * 0.25;
  vec2 vel = mix(bo, bn, 0.5) * pow(0.93, u_k);
  vel = mix(vel, flow, mo * 0.6);
  // "recent movement": spreads a short way out from whatever moves (so a whole body counts, not just its edges, but a wall across the room does not) and then fades
  vec2 w = e * u_reach; float near = max(max(texture(u_B, v + vec2(w.x, 0.0)).b, texture(u_B, v - vec2(w.x, 0.0)).b), max(texture(u_B, v + vec2(0.0, w.y)).b, texture(u_B, v - vec2(0.0, w.y)).b));
  float act = max(mo, max(b.b, near) * u_fade);
  if (u_first > 0.5 || isnan(vel.x + vel.y + act)) { vel = vec2(0.0); act = 0.0; }
  o = vec4(clamp(vel, -8.0, 8.0), clamp(act, 0.0, 1.0), 1.0);
}`;
  // 2. LIQUID
  const LIQUID = `uniform float u_adv, u_k, u_r, u_F, u_K, u_grav, u_swirl, u_flow, u_fill, u_dry, u_still, u_seed, u_round, u_cut;
void main(){
  vec2 p = v, pm = v; vec4 b = texture(u_B, v);
  if (u_adv > 0.5) {                                                 // move the liquid: once a frame only, so the lines stay crisp
    vec2 w = vec2(0.0);
    float colm = vnoise(vec2(v.x * 70.0, u_time * 0.2));             // every column drips at its own speed
    w.y -= u_grav * (0.25 + 1.5 * colm * colm);
    vec2 q = v * vec2(u_asp, 1.0) * 3.0 + vec2(u_time * 0.05, -u_time * 0.04); float ee = 0.08;
    float n1 = vnoise(q + vec2(0.0, ee)) - vnoise(q - vec2(0.0, ee)), n2 = vnoise(q + vec2(ee, 0.0)) - vnoise(q - vec2(ee, 0.0));
    w += vec2(n1, -n2) / (2.0 * ee) * u_swirl;                       // slow swirl, so a still shape keeps crawling
    p = v - (w + b.rg * u_flow * 0.25) * u_px * u_k;                  // the pattern drifts gently (so its lines stay sharp)
    pm = v - (w + b.rg * u_flow) * u_px * u_k;                        // the liquid itself smears the full distance
  }
  vec4 s = texture(u_A, p); vec2 r = u_px * u_r;
  vec4 lap = 0.2 * (texture(u_A, p + vec2(r.x, 0.0)) + texture(u_A, p - vec2(r.x, 0.0)) + texture(u_A, p + vec2(0.0, r.y)) + texture(u_A, p - vec2(0.0, r.y)))
           + 0.05 * (texture(u_A, p + r) + texture(u_A, p - r) + texture(u_A, p + vec2(r.x, -r.y)) + texture(u_A, p + vec2(-r.x, r.y))) - s;
  float m = texture(u_A, pm).r, a = s.g, c = s.b, last = texture(u_A, v).a;
  // the pattern (two chemicals chasing each other: this is what draws the maze lines and the bubbles)
  float kk = u_K + (vnoise(v * vec2(u_asp, 1.0) * 5.0 + u_time * 0.06) - 0.5) * 0.0022;
  float acc = a * c * c;
  a += lap.g - acc + u_F * (1.0 - a);
  c += 0.5 * lap.b + acc - (u_F + kk) * c;
  if (u_adv > 0.5) {
    float L = lumAt(v), d = 1.5;
    float Lw = max(max(L, lumAt(v + vec2(u_px.x * d, 0.0))), max(max(lumAt(v - vec2(u_px.x * d, 0.0)), lumAt(v + vec2(0.0, u_px.y * d))), lumAt(v - vec2(0.0, u_px.y * d))));   // thin logo lines get a little wider
    // liquid goes where the picture is bright AND something moved there lately; "Keep still shapes" lets bright things that do not move stay too
    float want = max(smoothstep(u_cut, u_cut + 0.18, L) * smoothstep(0.35, 0.60, b.b), u_still * smoothstep(u_cut, u_cut + 0.18, Lw));
    want *= 0.60 + 0.40 * smoothstep(0.0, 0.8, L);                     // brighter parts of the picture carry more liquid
    m += u_round * lap.r;                                               // thick liquid rounds itself off
    m *= u_dry;                                                      // and thins out where nothing feeds it
    m += max(want - m, 0.0) * u_fill;
    last = L;
  }
  vec2 cell = floor(v / (u_px * u_r * 5.0));
  if (m < 0.03) { float sd = smoothstep(0.60, 0.66, vnoise(v / (u_px * u_r * 4.2) + u_seed)); a = 1.0 - 0.55 * sd; c = 0.42 * sd; }   // fresh liquid starts smooth with a few seeds; the lines then etch in       // outside the liquid: fresh seeds, ready for when it arrives
  else if (c < 0.02 && a > 0.9 && hash(cell + floor(u_time * 1.5) * 7.13) > 0.985) { a = 0.5; c = 0.5; } // a patch that died out gets a new seed
  if (isnan(m + a + c + last)) { m = 0.0; a = 1.0; c = 0.0; last = 0.0; }
  o = vec4(clamp(m, 0.0, 1.2), clamp(a, 0.0, 1.0), clamp(c, 0.0, 1.0), clamp(last, 0.0, 1.0));
}`;
  // 2b. SOFT COPY: the liquid amount shrunk 8x and blurred. Tells the shading how deep inside a blob each point is.
  const SHRINK = `void main(){ float acc = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) acc += texture(u_A, v + (vec2(float(i), float(j)) - 1.5) * 2.0 * u_px).r;
  o = vec4(min(acc / 16.0, 1.0)); }`;
  const SOFTEN = `uniform vec2 u_wpx; void main(){ vec2 d = u_wpx * 1.3;
  float E = texture(u_W, v + vec2(d.x, 0.0)).r, Wt = texture(u_W, v - vec2(d.x, 0.0)).r, N = texture(u_W, v + vec2(0.0, d.y)).r, S = texture(u_W, v - vec2(0.0, d.y)).r;
  float acc = texture(u_W, v).r * 0.25 + (E + Wt + N + S) * 0.125 + (texture(u_W, v + d).r + texture(u_W, v - d).r + texture(u_W, v + vec2(d.x, -d.y)).r + texture(u_W, v + vec2(-d.x, d.y)).r) * 0.0625;
  o = vec4(acc, (E - Wt) / 2.6, (N - S) / 2.6, 1.0); }`;                 // r = how deep, g/b = which way it slopes (per soft pixel)
  // 3. SHADE
  const SHADE = `uniform vec2 u_sim, u_wsim; uniform float u_look, u_gloss, u_col, u_sweep, u_kick, u_r;
vec4 smooth4(sampler2D t, vec2 uv, vec2 sz){                         // smooth (bicubic) read, so the highlights show no pixel grid
  vec2 st = uv * sz - 0.5, i = floor(st), f = st - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w2 = (1.0 + 3.0 * f + 3.0 * f * f - 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3, h0 = (i - 0.5 + w1 / g0) / sz, h1 = (i + 1.5 + w3 / g1) / sz;
  return (texture(t, vec2(h0.x, h0.y)) * g0.x + texture(t, vec2(h1.x, h0.y)) * g1.x) * g0.y + (texture(t, vec2(h0.x, h1.y)) * g0.x + texture(t, vec2(h1.x, h1.y)) * g1.x) * g1.y; }
float ridge(vec4 s){ return 1.0 - smoothstep(0.17, 0.33, s.b); }     // 1 on a raised line, 0 down in a groove
float height(vec4 s){ float rg = ridge(s);
  if (u_look < 0.5) return smoothstep(0.03, 0.95, s.r) * (0.55 + 0.45 * smoothstep(0.25, 0.85, s.g));   // molten: soft dunes
  return smoothstep(0.05, 0.50, s.r) * (0.22 + 0.78 * rg); }                                           // maze: crisp raised lines
vec3 pairA(float i){ if (i < 1.5) return vec3(1.0, 0.13, 0.03); if (i < 2.5) return vec3(1.0, 0.40, 0.04); if (i < 3.5) return vec3(0.0, 0.92, 0.86); if (i < 4.5) return vec3(1.0, 0.86, 0.05); return vec3(0.0, 0.80, 1.0); }
vec3 pairB(float i){ if (i < 1.5) return vec3(1.0, 0.62, 0.12); if (i < 2.5) return vec3(1.0, 0.08, 0.80); if (i < 3.5) return vec3(0.58, 1.0, 0.04); if (i < 4.5) return vec3(1.0, 0.36, 0.02); return vec3(1.0, 0.10, 0.55); }
vec3 pairM(float i){ if (i < 1.5) return vec3(1.0, 0.36, 0.05); if (i < 2.5) return vec3(1.0, 0.16, 0.30); if (i < 3.5) return vec3(0.08, 1.0, 0.42); if (i < 4.5) return vec3(1.0, 0.62, 0.03); return vec3(0.50, 0.24, 1.0); }
void main(){
  vec4 s = smooth4(u_A, v, u_sim); vec2 d = u_px;
  float h = height(s);
  float hx = (height(texture(u_A, v + vec2(d.x, 0.0))) - height(texture(u_A, v - vec2(d.x, 0.0)))) * 0.5;      // slope of the fine detail, per sim pixel
  float hy = (height(texture(u_A, v + vec2(0.0, d.y))) - height(texture(u_A, v - vec2(0.0, d.y)))) * 0.5;
  vec3 wd = smooth4(u_W, v, u_wsim).rgb; float deep = wd.r;                                                     // how deep inside a blob (0 edge .. 1 core) + its slope
  float dom = mix(2.6, 0.9, u_look);                                                                            // the whole blob bulges like a thick drop
  hx += wd.g * 0.125 * dom; hy += wd.b * 0.125 * dom;
  float bump = (5.2 + 3.2 * u_look) * (1.0 + u_kick * 0.5);
  vec3 n = normalize(vec3(-hx * bump, -hy * bump, 0.42));
  // colour: a smooth two-colour gradient that travels across the frame
  float q = v.x * 0.5 + (v.y - 0.5) * 0.12 + u_time * (0.01 + u_sweep * 0.16);
  float t = abs(fract(q) * 2.0 - 1.0); t = t * t * (3.0 - 2.0 * t);
  vec3 cA, cB, cM;
  if (u_col < 0.5) { float cy = u_time * (0.02 + u_sweep * 0.10); float i0 = mod(floor(cy), 4.0) + 2.0, i1 = mod(floor(cy) + 1.0, 4.0) + 2.0; float f = smoothstep(0.6, 1.0, fract(cy));
    cA = mix(pairA(i0), pairA(i1), f); cB = mix(pairB(i0), pairB(i1), f); cM = mix(pairM(i0), pairM(i1), f); }
  else { cA = pairA(u_col); cB = pairB(u_col); cM = pairM(u_col); }
  vec3 base = t < 0.5 ? mix(cA, cM, t * 2.0) : mix(cM, cB, t * 2.0 - 1.0);   // through a vivid middle colour, so the blend never goes greyish
  float rg = ridge(s);
  vec3 col;
  if (u_look < 0.5) {                                                // MOLTEN: colour by how thick and hot the liquid is
    float heat = dot(texture(u_src, v).rgb, LV);                         // bright parts of the picture glow hotter; trails cool down
    float T = clamp(0.06 + deep * 0.66 + (heat - 0.5) * 0.22 + (h - 0.6) * 0.20 + u_kick * 0.12, 0.0, 1.1);   // hot core, cooler rim
    vec3 dark = pow(base, vec3(1.8)) * 0.34, hot = mix(mix(base, cB, 0.6), vec3(1.0, 0.90, 0.60), 0.50);
    col = mix(dark, base, smoothstep(0.10, 0.50, T)); col = mix(col, mix(base, cB, 0.6), smoothstep(0.42, 0.72, T)); col = mix(col, hot, smoothstep(0.70, 1.02, T));
    col = mix(dark, col, smoothstep(0.06, 0.42, h));                 // the thin rim of every blob is the deep colour
    float band = exp(-pow((h - 0.24) / 0.05, 2.0));                  // and a darker contour line runs just inside it
    col *= 1.0 - 0.45 * band;
  } else {                                                           // MAZE: gradient colour on the raised lines, near-black grooves
    col = base * (0.08 + 0.92 * smoothstep(0.0, 0.75, rg)) * (0.86 + 0.14 * deep);
  }
  vec3 Ld = normalize(vec3(-0.46, 0.56, 0.69)), Hd = normalize(Ld + vec3(0.0, 0.0, 1.0));
  float diff = max(dot(n, Ld), 0.0);
  float spec = pow(max(dot(n, Hd), 0.0), mix(14.0, 110.0, u_gloss)) * (0.15 + 1.25 * u_gloss);
  float fill = pow(max(dot(n, normalize(vec3(0.55, -0.45, 0.55))), 0.0), 2.0);
  float sheen = pow(1.0 - n.z, 2.0) * u_gloss;                       // steep sides catch a little extra light
  vec3 lit = col * (0.34 + 0.86 * diff) + mix(cB, cA, t) * fill * 0.16 + col * sheen * 0.35 + mix(vec3(1.0), base, 0.25) * spec * (0.25 + 0.75 * smoothstep(0.1, 0.5, h));
  lit *= 1.0 + u_kick * 0.30;
  lit = lit / (1.0 + max(max(lit.r, max(lit.g, lit.b)) - 1.0, 0.0) * 0.7);   // highlights roll off softly, no flat white patches
  float al = smoothstep(0.05, 0.26, s.r);
  o = vec4(clamp(lit, 0.0, 1.0) * al, al);
}`;

  /* ------------------------------------------------------------ GL plumbing */
  let progs, quad, texSrc, floatOK = false; const states = new Map();
  function compile(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error('goop shader error', gl.getShaderInfoLog(s)); return null; } return s; }
  function program(frag) {
    const vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, HEAD + frag); if (!vs || !fs) return null;
    const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.bindAttribLocation(pr, 0, 'a'); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.error('goop link error', gl.getProgramInfoLog(pr)); return null; }
    const loc = new Map(); const U = (n) => { let l = loc.get(n); if (l === undefined) { l = gl.getUniformLocation(pr, n); loc.set(n, l); } return l; };
    return { pr, f: (n, x) => { const l = U(n); if (l != null) gl.uniform1f(l, x); }, v2: (n, x, y) => { const l = U(n); if (l != null) gl.uniform2f(l, x, y); }, i: (n, x) => { const l = U(n); if (l != null) gl.uniform1i(l, x); } };
  }
  function tex(filter) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; }
  function target(w, h) {
    const t = tex(gl.LINEAR); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return { tex: t, fb, ok };
  }
  function freeState(st) { [...st.A, ...st.B, ...st.Wd].forEach(t => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }); }
  function setup() {
    states.clear(); info.ready = false;
    gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    const probe = target(4, 4); floatOK = probe.ok; gl.deleteTexture(probe.tex); gl.deleteFramebuffer(probe.fb);   // really try drawing into a half-float buffer, don't trust the extension list
    if (!floatOK) { info.why = 'this graphics card cannot draw into half-float buffers'; info.format = 'none'; console.warn('goop: ' + info.why + ', effect is off'); return; }
    progs = { motion: program(MOTION), liquid: program(LIQUID), shrink: program(SHRINK), soften: program(SOFTEN), shade: program(SHADE) };
    if (!progs.motion || !progs.liquid || !progs.shrink || !progs.soften || !progs.shade) { info.why = 'shader error'; return; }
    quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    texSrc = tex(gl.LINEAR); info.format = 'RGBA16F (half-float)'; info.ready = true; info.why = '';
  }
  setup();
  function draw() { gl.enableVertexAttribArray(0); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  function bind(pg, st, A, B, W) {
    gl.useProgram(pg.pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texSrc); pg.i('u_src', 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, A.tex); pg.i('u_A', 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, B.tex); pg.i('u_B', 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, W ? W.tex : null); pg.i('u_W', 3);
    pg.v2('u_px', 1 / st.w, 1 / st.h); pg.f('u_time', st.time); pg.f('u_asp', st.w / st.h);
  }

  /* ------------------------------------------------------------ the effect */
  const SIM_H = 432, MAX_STEPS = 8;   // never more than 8 steps a frame, so a slow frame cannot snowball
  function apply(src, W, H, p, now, key) {
    if (!info.ready || gl.isContextLost()) return null;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const sw = Math.max(64, Math.min(1280, Math.round(SIM_H * W / H / 16) * 16));
    let st = states.get(key);
    if (!st || st.w !== sw) {
      if (st) freeState(st);
      st = { w: sw, h: SIM_H, A: [target(sw, SIM_H), target(sw, SIM_H)], B: [target(sw, SIM_H), target(sw, SIM_H)], Wd: [target(sw / 8, SIM_H / 8), target(sw / 8, SIM_H / 8)], a: 0, b: 0, first: 1, last: now, acc: 0, time: 0, seed: Math.random() * 50, kick: 0 };
      states.set(key, st); info.simW = sw; info.simH = SIM_H;
    }
    const dt = Math.max(0.001, Math.min(0.1, (now - st.last) / 1000)), k = dt * 60; st.last = now; st.time = (st.time + dt) % 3600;
    const look = p.look >= 0.5 ? 1 : 0, flow = +p.flow, beat = +p.beat;
    // beat: a short push that fades, so the liquid swells on the kick instead of flickering
    const pulse = Math.max(0, Math.min(1.5, (VJ.beat.pulse || 0) + (VJ.audio.bass || 0) * 0.5)) * beat;
    st.kick += (pulse - st.kick) * Math.min(1, dt * (pulse > st.kick ? 30 : 6)); info.kick = st.kick;

    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texSrc);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.viewport(0, 0, st.w, st.h);

    // 1. motion
    let pg = progs.motion; gl.bindFramebuffer(gl.FRAMEBUFFER, st.B[1 - st.b].fb); bind(pg, st, st.A[st.a], st.B[st.b]);
    pg.f('u_first', st.first); pg.f('u_k', k);
    const hl = 0.25 + 3.0 * p.melt * p.melt; pg.f('u_fade', Math.pow(0.5, dt / hl)); pg.f('u_reach', Math.max(0.2, Math.min(6, 1.0 / hl * k)));   // how long a mover stays liquid after it stops: half gone in 0.25 s .. 3.25 s
    draw(); st.b = 1 - st.b; st.first = 0;

    // 2. liquid: as many steps as the clock says (so 30, 60 or 144 frames a second all look the same)
    st.acc = Math.min(MAX_STEPS, st.acc + dt * (300 + 240 * flow)); const n = Math.max(1, Math.floor(st.acc)); st.acc -= Math.min(st.acc, n); info.steps = n;
    pg = progs.liquid; gl.useProgram(pg.pr);
    for (let i = 0; i < n; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, st.A[1 - st.a].fb); bind(pg, st, st.A[st.a], st.B[st.b]);
      if (i === 0) {
        pg.f('u_k', k); pg.f('u_r', 1 + 1.5 * p.thick); pg.f('u_seed', st.seed);
        pg.f('u_F', 0.0420 + st.kick * 0.004); pg.f('u_K', 0.0595);
        pg.f('u_grav', (look ? 0.35 : 1.6) * flow); pg.f('u_swirl', 0.10 * flow + st.kick * 0.10); pg.f('u_flow', 0.4 + 1.6 * flow);
        pg.f('u_fill', 1 - Math.pow(0.72, k)); pg.f('u_dry', Math.pow(look ? 0.955 : 0.975, k)); pg.f('u_still', p.still); pg.f('u_round', look ? 0.14 : 0.24); pg.f('u_cut', p.cut);
      }
      pg.f('u_adv', i === 0 ? 1 : 0); draw(); st.a = 1 - st.a;
    }

    // 2b. soft copy of the liquid amount (tiny, so it costs next to nothing)
    const ww = st.w / 8, wh = st.h / 8; gl.viewport(0, 0, ww, wh);
    pg = progs.shrink; gl.bindFramebuffer(gl.FRAMEBUFFER, st.Wd[0].fb); bind(pg, st, st.A[st.a], st.B[st.b]); draw();
    pg = progs.soften; gl.bindFramebuffer(gl.FRAMEBUFFER, st.Wd[1].fb); bind(pg, st, st.A[st.a], st.B[st.b], st.Wd[0]); pg.v2('u_wpx', 1 / ww, 1 / wh); draw();

    // 3. shade, at the full render size
    pg = progs.shade; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); bind(pg, st, st.A[st.a], st.B[st.b], st.Wd[1]);
    pg.v2('u_sim', st.w, st.h); pg.v2('u_wsim', ww, wh); pg.f('u_look', look); pg.f('u_gloss', p.gloss); pg.f('u_col', Math.round(p.col)); pg.f('u_sweep', p.sweep); pg.f('u_kick', st.kick); pg.f('u_r', 1 + 1.5 * p.thick);
    draw(); gl.activeTexture(gl.TEXTURE0);
    return cv;
  }
  VJ.registerEffect('goop', { label: 'Goop (liquid)', params: PARAMS, apply });
  // free the buffers of a slot that has been quiet for ~2 s
  VJ.onFrame((now) => { states.forEach((st, key) => { if (now - st.last > 2000) { freeState(st); states.delete(key); } }); });
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); info.ready = false; if (VJ.gpuLost) VJ.gpuLost('Goop WebGL'); });
  cv.addEventListener('webglcontextrestored', () => { setup(); console.warn('goop: WebGL restored, effect rebuilt'); });
})();
