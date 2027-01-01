// JACK IN: the six scenes, as WebGL fragment shaders in the Matrix / sacred-geometry look. Each one is a function
// `vec3 scene()` that sits on top of the shared PRELUDE below. All of them react to guests: every finger (uG: position,
// down, charge; uGC: colour), flick shockwaves (uS), the charged DROP (uD), the paint trail (uTrail), the beat, and the
// running party game (uPlay: the rope in tug of war, the beat rings, the shrinking timer).
// World coordinates: height runs -0.5..0.5, width -aspect/2..aspect/2, y up.
//
// Look rules every scene follows (so a TV across a room reads well):
//   * lines are measured in PIXELS (ln): a crisp core about 2 px wide at any resolution, plus a small, tight glow;
//   * glow never accumulates into white: colours are combined, then tone-mapped by finish() with the hue kept, so
//     white only happens in the one place that earns it, the brief DROP;
//   * every scene has its own palette on a deep, nearly black background, and its own sense of depth (layers that move
//     at different speeds, fog, perspective).
(function () {
  'use strict';
  const PRELUDE = `
#ifdef GL_OES_standard_derivatives
#extension GL_OES_standard_derivatives : enable
#endif
precision highp float;
varying vec2 uv;
uniform vec2 uRes; uniform float uT, uBeat, uN, uMood, uChg, uFlash;
uniform vec4 uG[32]; uniform vec3 uGC[32];
uniform vec4 uS[8]; uniform vec4 uD; uniform vec4 uPlay;
uniform sampler2D uTrail;
const float TAU = 6.2831853;
#define PX (1. / uRes.y)
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 hue(float h) { return clamp(abs(mod(h * 6. + vec3(0., 4., 2.), 6.) - 3.) - 1., 0., 1.); }
vec2 W() { return (uv - .5) * vec2(uRes.x / uRes.y, 1.); }
mat2 rot(float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)); }
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-7), 0., 1.); return length(pa - ba * h); }
// the width of one pixel in the units of d (so lines stay crisp at any size)
#ifdef GL_OES_standard_derivatives
float aaw(float d) { return max(fwidth(d), PX * .4); }
float dpx(float v) { return abs(v) / max(fwidth(v), 1e-5); }
float fw(float v) { return fwidth(v); }
#else
float aaw(float d) { return PX; }
float dpx(float v) { return abs(v) * 60.; }
float fw(float v) { return .01; }
#endif
// a line of half-width wpx pixels around distance d = 0, with an anti-aliased edge
float ln(float d, float wpx) { float a = aaw(d), w = wpx * PX; return 1. - smoothstep(w - a, w + a, d); }
// a tight soft glow (s = how many pixels it reaches)
float halo(float d, float s) { return exp(-d / (s * PX)); }
// flick rings: how strong a ring is at p, and the push it gives p
float ringField(vec2 p) { float s = 0.; for (int i = 0; i < 8; i++) { vec4 k = uS[i]; if (k.z < 0.) continue; float x = length(p - k.xy) - k.z * .8, w = .004 + .012 * k.z; s += k.w * (exp(-pow(x / w, 2.)) + .3 * exp(-pow(x / (w * 4.), 2.))) * max(0., 1. - k.z / 2.4); } return s * .7; }
vec2 shockWarp(vec2 p) { vec2 o = vec2(0.); for (int i = 0; i < 8; i++) { vec4 k = uS[i]; if (k.z < 0.) continue; vec2 dv = p - k.xy; float d = length(dv) + 1e-4, r = k.z * .8; o += dv / d * exp(-pow((d - r) / .14, 2.)) * .05 * k.w * max(0., 1. - k.z / 2.4); } return o; }
// the DROP: a big expanding wave plus a flash (the only thing allowed to burn out to white)
float dropField(vec2 p) { if (uD.z < 0.) return 0.; float d = length(p - uD.xy); return uD.w * (exp(-pow((d - uD.z * 1.5) * 3.5, 2.)) + .45 * exp(-uD.z * 2.5)) * max(0., 1. - uD.z / 3.2); }
// each finger leaves a small pool of its own colour (the crisp mark itself is drawn by the page on top)
vec3 guestGlow(vec2 p) { vec3 c = vec3(0.); for (int i = 0; i < 32; i++) { if (float(i) >= uN) break; vec4 g = uG[i]; float d = length(p - g.xy); c += uGC[i] * (.0024 / (d * d + .0024)) * (.1 + .45 * g.z + .5 * g.w); } return c; }
// the running game takes part in the scene
vec3 gameLayer(vec2 p, vec3 c) {
  float g = uPlay.x; if (g < .5) return c;
  float asp = uRes.x / uRes.y, e = uPlay.z;
  if (g < 1.5) { // TUG OF WAR: team colours at the two ends, a bright knot that moves toward the team that is winning
    float wx = uPlay.y * asp * .42, sd = p.x - wx;
    vec3 tint = mix(vec3(.1, 1., .45), vec3(1., .15, .65), smoothstep(-asp * .5, asp * .5, p.x));
    float lead = smoothstep(-.3, .3, -uPlay.y); // which team is ahead decides the beam colour
    vec3 beam = mix(vec3(1., .2, .7), vec3(.15, 1., .5), lead);
    c = c * mix(vec3(1.), .55 + 1.1 * tint, .7 * e) + tint * .02 * e;
    float wob = .008 * sin(p.y * 24. + uT * 9.) + .004 * sin(p.y * 61. - uT * 14.), d = abs(sd + wob);
    float spark = step(.985, hash(vec2(floor(p.y * 90.), floor(uT * 14.)))) * halo(abs(sd) , 40.);
    float gs = .22 + .7 * max(0., -uPlay.y), ps = .22 + .7 * max(0., uPlay.y); // the team that is ahead glows harder at its end of the screen
    c += e * (vec3(.05, .95, .4) * exp(-(p.x + asp * .5) * 2.6) * gs + vec3(1., .1, .55) * exp(-(asp * .5 - p.x) * 2.6) * ps);
    c += e * (vec3(1.) * ln(d, 2.4) * .9 + beam * (halo(d, 10.) * .7 + halo(d, 55.) * .22) + beam * spark);
  } else if (g < 2.5) { // BEAT TAP: rings leave the centre on every beat
    float r = length(p), ph = uPlay.y; vec3 rc = vec3(1., .78, .3);
    for (int k = 0; k < 3; k++) { float rk = (ph + float(k)) * .2, a = 1. - (ph + float(k)) / 3.; c += e * a * (rc * ln(abs(r - rk), 2.) + vec3(.9, .2, .6) * halo(abs(r - rk), 14.) * .35); }
    c *= 1. + .25 * e * uBeat;
  } else { // LAST ONE STANDING: a ring that shrinks to zero, a red shock when people are out, a tightening edge
    float r = length(p), fr = uPlay.y, tn = uPlay.z; vec3 rc = mix(vec3(1., .15, .25), vec3(.2, 1., .55), smoothstep(.15, .5, fr));
    if (fr > 0.) c += rc * (ln(abs(r - (.07 + .4 * fr)), 2.4) * .9 + halo(abs(r - (.07 + .4 * fr)), 16.) * .3);
    if (uPlay.w >= 0.) c += vec3(1., .12, .2) * (ln(abs(r - uPlay.w * 1.1), 3.) + halo(abs(r - uPlay.w * 1.1), 24.) * .4) * max(0., 1. - uPlay.w * 1.4);
    c *= 1. - .4 * tn * smoothstep(.15, .85, r);
  }
  return c;
}
// combine colours without letting them burn to white: scale the whole colour down, keeping its hue
vec3 tone(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  float k = m > 1e-4 ? (1. - exp(-m * 1.15)) / m : 1.15;
  vec3 o = c * k;
  return pow(o, vec3(1.12)); // a little more contrast: deep blacks
}
vec3 finish(vec3 c) {
  vec2 p = W();
  c += texture2D(uTrail, uv).rgb * .8 + guestGlow(p);
  c = gameLayer(p, c);
  float rr = length(p);
  c += vec3(.3, 1., .65) * ln(abs(rr - .12 - .035 * uChg), 1.6) * step(.01, uChg) * .8;
  c *= 1. + uFlash * .45;
  c = tone(c);
  c += vec3(1., .97, .9) * dropField(p) * .6; // (the drop is the only place white is allowed)
  c *= mix(.32, 1., smoothstep(1.4, .25, length(uv - .5) * 1.5));
  c += (hash(gl_FragCoord.xy + fract(uT) * 91.) - .5) / 200.; // dither: no banding in the dark gradients
  return max(c, 0.) * smoothstep(0., .8, uMood);
}
void main() { gl_FragColor = vec4(finish(scene()), 1.); }
`;
  const S = {};

  // ---------- MATRIX RAIN: three depth layers of falling stroke-glyphs, green on black, fingers heat the columns ----------
  S.rain = `
float strokes(vec2 l, float id) { // a made-up glyph: a connected squiggle of up to four strokes on a lattice, katakana-ish. l is in cell-height units (x runs 0..0.62)
  float d = 9.;
  vec2 pt = floor(vec2(hash(vec2(id, .1)), hash(vec2(id + 3.7, .2))) * vec2(3., 5.)) / vec2(2., 4.);
  for (int s = 0; s < 4; s++) {
    float fs = float(s);
    vec2 nx = floor(vec2(hash(vec2(id + 7.1, fs + .3)), hash(vec2(id + 1.3, fs + .4))) * vec2(3., 5.)) / vec2(2., 4.);
    if (hash(vec2(id + fs, 9.1)) > .2) d = min(d, seg(l, pt * vec2(.4, .7) + vec2(.11, .15), nx * vec2(.4, .7) + vec2(.11, .15)));
    pt = nx;
  }
  return d;
}
vec3 layer(vec2 p, float cs, float spd, float lum, float seed, float bst, vec3 tint) {
  vec2 cell = vec2(cs * .62, cs);
  float col = floor(p.x / cell.x), ch = hash(vec2(col, seed)), row = floor(p.y / cell.y);
  float live = step(.12, hash(vec2(col, seed + 9.)));
  float s = fract(row * .03 + ch * 17. + uT * spd * (.45 + ch * .6 + bst * .7) * .5);
  float b = pow(1. - s, 2.2), head = smoothstep(.045, .0, s);
  vec2 f = fract(p / cell);
  float tick = floor(uT * (.8 + 3. * hash(vec2(row, col))));
  float id = hash(vec2(col + tick * .13, row + seed));
  float d = strokes(f * vec2(.62, 1.), id) * cs, w = (1.25 + .6 * head) * PX;
  float g = (1. - smoothstep(w - PX * .8, w + PX * .8, d)) * step(.1, hash(vec2(col, row) + seed)) * live;
  float soft = exp(-d / (3.5 * PX)) * .3 * live;
  vec3 base = vec3(.03, 1., .34);
  vec3 c = mix(base, vec3(.82, 1., .88), head) * (g + soft * .55) * (b * 1.2 + head * 1.8);
  return (c + tint * g * b * 1.2) * lum;
}
vec3 scene() {
  vec2 p = W(); p += shockWarp(p) * 1.4;
  float bst = 0.; vec3 tint = vec3(0.);
  for (int i = 0; i < 32; i++) { if (float(i) >= uN) break; vec4 g = uG[i]; float dx = abs(p.x - g.x), d = length(p - g.xy);
    bst += exp(-dx * dx / .004) * (.3 + .9 * g.z); tint += uGC[i] * exp(-d * d / .02) * (.4 + g.z); }
  vec3 c = vec3(0., .014, .006) + vec3(0., .05, .02) * smoothstep(.5, -.5, p.y); // fog that thickens toward the bottom
  c += layer(p + vec2(.31, 0.), .03, .5, .5, 3., bst * .4, tint * .4);    // far: small, slow, dim
  c += layer(p + vec2(.13, .2), .052, .8, .85, 7., bst * .7, tint * .7);  // middle
  c += layer(p, .092, 1.15, 1.25, 11., bst, tint) * (1. + .35 * uBeat);     // near: big, bright, fast
  c += vec3(.1, 1., .5) * ringField(p) * .5 + vec3(.1, .8, .4) * dropField(p) * .15;
  return c;
}`;

  // ---------- FLOWER OF LIFE: a tilted plane of overlapping circles receding to a dim horizon, gold at the crossings ----------
  S.flower = `
vec3 plane(vec2 q, float pq, float cid0) { // q in lattice units; pq = size of one pixel in lattice units
  float v = q.y / .8660254, u = q.x - .5 * v; vec2 base = floor(vec2(u, v));
  float ring = 9., dotd = 9., cid = 0., cross_ = 9.;
  for (int i = -1; i <= 2; i++) for (int j = -1; j <= 2; j++) {
    vec2 uvc = base + vec2(float(i), float(j));
    vec2 c = vec2(uvc.x + .5 * uvc.y, uvc.y * .8660254);
    float d = length(q - c);
    float rd = abs(d - 1.);
    if (rd < ring) { ring = rd; cid = hash(uvc + cid0); }
    dotd = min(dotd, d);
  }
  float a = max(pq, 1e-4);
  float lineA = 1. - smoothstep(1.1 * a, 2.3 * a, ring);
  float glowA = exp(-ring / (7. * a));
  float pulse = .5 + .5 * sin(uT * .5 + cid * 6.28);
  vec3 cool = mix(vec3(.15, .75, 1.), vec3(.5, .45, 1.), cid); // cyan to periwinkle by circle
  vec3 c = cool * (lineA * (1. + .35 * uBeat) + glowA * .13 * (.5 + pulse));
  float centre = 1. - smoothstep(2. * a, 4.5 * a, dotd);
  c += vec3(1., .78, .35) * centre * 1.1; // gold at every circle centre
  return c;
}
vec3 scene() {
  vec2 p = W(); p += shockWarp(p) * 1.6;
  for (int i = 0; i < 32; i++) { if (float(i) >= uN) break; vec4 g = uG[i]; vec2 dv = p - g.xy; float d = length(dv) + .001; p += dv / d * exp(-d * d / .02) * .03 * (.4 + g.z); }
  p *= 1. - .1 * dropField(p);
  float tilt = .75 + .05 * sin(uT * .13), h = 1.8;
  float k = 1. / (h - p.y * tilt);                     // perspective: the plane recedes toward the top
  vec2 q = p * k * (11.7 - .8 * uBeat);
  q = rot(uT * .035) * q + vec2(uT * .05, uT * .021);
  float pq = PX * 11.7 * k * 1.25;
  vec3 c = plane(q, pq, 0.);
  // a second, bigger lattice slowly turning the other way, seen through the first: parallax depth
  vec2 q2 = rot(-uT * .02) * p * k * 4.2 + vec2(.3, uT * .03);
  c += plane(q2, pq * .36, 5.) * .22;
  float fog = smoothstep(.56, .74, k);
  c *= 1. - .6 * fog;
  c += vec3(.005, .012, .035) + vec3(.01, .02, .06) * smoothstep(-.5, .5, p.y) * .6; // deep navy
  c += vec3(.4, .6, 1.) * ringField(p) * .5;
  return c;
}`;

  // ---------- HYPER TUNNEL: a hexagonal tunnel, violet and magenta walls, a cold cyan light at the end ----------
  S.tunnel = `
vec3 scene() {
  vec2 p = W(); p += shockWarp(p) * .8;
  vec2 cen = vec2(0.); float tot = .001;
  for (int i = 0; i < 32; i++) { if (float(i) >= uN) break; vec4 g = uG[i]; cen += g.xy * (.3 + g.z); tot += .3 + g.z; }
  p -= cen / tot * .32 * step(.5, uN);
  float r = length(p) + 1e-3, a = atan(p.y, p.x) + uT * .07 + .12 * sin(uT * .21);
  float sides = 6., sg = TAU / sides;
  float face = floor(.5 + a / sg);
  float pd = r * cos(face * sg - a);
  float speed = .5 + 1.2 * uFlash + .35 * uBeat;
  float zz = -log(pd + .02) * 1.55 + uT * speed * .55;
  float cell = fract(zz), dz = min(cell, 1. - cell);
  float lw = max(fw(zz), 1e-3);
  float fadeFar = 1. - smoothstep(.1, .45, lw);                                         // rings dim where they bunch up in the distance
  float lineA = (1. - smoothstep(.5 * lw, 1.4 * lw, dz)) * fadeFar;
  float lineG = exp(-dz / (lw * 3.5)) * fadeFar;
  float sp = a / TAU * sides * 4., sd = min(fract(sp), 1. - fract(sp)), sw = max(fw(sp), 1e-3);
  float spoke = (1. - smoothstep(.5 * sw, 1.4 * sw, sd)) * (1. - smoothstep(.1, .4, sw)) * smoothstep(0., .35, pd);
  float near = smoothstep(.0, .55, pd);                                                  // 0 deep in the tunnel, 1 at the walls near us
  vec3 violet = vec3(.45, .12, 1.), magenta = vec3(1., .12, .6), cyan = vec3(.2, .9, 1.);
  vec3 wall = mix(violet, magenta, .5 + .5 * sin(zz * .5 + uT * .1 + face));
  // the walls themselves: tiles that light up one after the other, so it reads as a surface rushing past
  float tile = hash(vec2(face, floor(zz))), lit = smoothstep(.55, 1., tile) * (.5 + .5 * sin(uT * 2. + tile * 30.));
  vec3 c = wall * (lineA * 2.1 * (.6 + .4 * uBeat) + lineG * .42 + spoke * .8) * (.3 + .7 * near);
  c += wall * (.05 + .22 * lit) * near * (1. - .5 * smoothstep(.0, .5, dz));
  float ang = a / TAU * 90., within = abs(fract(ang) - .5), sc = hash(vec2(floor(ang), floor(zz * .7)));
  c += cyan * step(.93, sc) * smoothstep(.1, .0, within) * smoothstep(.55, 0., fract(zz * .7)) * smoothstep(.04, .4, r) * 1.2;   // streaks flying past
  c += cyan * (.014 / (r + .02)) * (.9 + uFlash * 1.5 + uChg * .5) * (1. - near * .6);                                          // the light at the end
  c += vec3(.85, .95, 1.) * halo(r, 6.) * .8 * (.4 + .6 * uBeat);
  c += magenta * ringField(p) * .8;
  return c;
}`;

  // ---------- MANDALA: gold line work on warm black, rose and crimson accents, a slow twist for depth ----------
  S.mandala = `
vec3 scene() {
  vec2 p = W(); p += shockWarp(p) * .7;
  float n = uN >= 20. ? 12. : uN >= 8. ? 8. : 6.;
  float r = length(p);
  float a = atan(p.y, p.x) + uT * .05 + .07 * sin(r * 5. - uT * .25);   // a slight twist: the inside seems to turn faster than the outside
  float sg = TAU / n, af = abs(mod(a, sg) - sg * .5);
  vec2 q = r * vec2(cos(af), sin(af));
  float br = 1. + .035 * uBeat - .06 * dropField(p);
  q /= br;
  float inside = smoothstep(.505, .485, r);
  float d1 = 9.;
  for (int k = 0; k < 4; k++) { float fk = float(k); d1 = min(d1, abs(length(q - vec2(.10 + .085 * fk, 0.)) - (.06 + .03 * fk))); }
  float dm = abs(dot(q, vec2(-sin(sg * .5), cos(sg * .5))));
  float d2 = min(min(abs(q.y), dm), min(seg(q, vec2(.44, 0.), vec2(.26, .16)), seg(q, vec2(.26, .16), vec2(.12, 0.))));
  float d3 = min(abs(r - .46), abs(r - .49));
  float rings = abs(fract(r * 8. - uT * .05) - .5) / 8.;
  // an outer ring of tiny circles and tick marks
  float pa = a / TAU * n * 6., dots = length(vec2((fract(pa) - .5) * .045, r - .545));
  float tk = abs(fract(a / TAU * n * 12.) - .5) * r * TAU / (n * 12.), tkm = smoothstep(.01, .0, abs(r - .6) - .014);
  vec3 gold = vec3(1., .66, .18), rose = vec3(1., .22, .34), amber = vec3(1., .86, .5);
  vec3 c = (gold * (ln(d1, 1.2) + .55 * ln(d2, 1.1)) + amber * ln(rings, .8) * .22 * smoothstep(.12, .45, r)) * inside;
  c += (gold * (halo(d1, 7.) * .14 + halo(d2, 6.) * .1)) * inside + rose * (ln(d3, 1.5) * .95 + halo(d3, 10.) * .15);
  c += amber * ln(dots, 1.7) * .9 * smoothstep(.0, .06, r - .5) + gold * ln(tk, .8) * tkm * .7;
  // soft petals: the lobes between the arcs are filled very faintly so the pattern has body
  float petal = smoothstep(.0, -.012, length(q - vec2(.185, 0.)) - .1) * .06 * inside;
  c += mix(rose, gold, smoothstep(.1, .5, r)) * petal;
  c *= 1. + .45 * uBeat * smoothstep(.55, .0, r);
  c += vec3(.03, .011, .004) * (1. - r * 1.5) + vec3(.01, .004, .003); // warm black
  vec2 tuv = q / vec2(uRes.x / uRes.y, 1.) + .5;
  c += texture2D(uTrail, tuv).rgb * .4;
  c += rose * ringField(p) * .6;
  return c;
}`;

  // ---------- MERKABA: the star tetrahedron, one tetrahedron cyan and one magenta, with deep-space stars behind ----------
  // The corners are projected in JavaScript (stage.js) and arrive as 36 edges (uE; uEd = depth shade, +2 for the second
  // tetrahedron) and 24 corner dots (uV): the shader only measures distances, which keeps it fast on a full-HD stage.
  S.merkaba = `
uniform vec4 uE[36]; uniform float uEd[36]; uniform vec2 uV[24];
float starLayer(vec2 p, float sc, float seed) { // tiny crisp stars, one per lit cell
  vec2 g = floor(p * sc), f = fract(p * sc);
  float h = hash(g + seed); vec2 o = vec2(hash(g + seed + 1.3), hash(g + seed + 2.9)) * .8 + .1;
  float d = length(f - o) / sc;
  return step(.84, h) * (1. - smoothstep(.7 * PX, 1.9 * PX, d)) * (.45 + .55 * sin(uT * (.8 + 3. * h) + h * 40.) * .5 + .35);
}
vec3 scene() {
  vec2 p = W(); p += shockWarp(p) * .5;
  vec3 A = vec3(.1, .82, 1.), B = vec3(1., .2, .68);
  vec3 c = vec3(.004, .006, .02) + vec3(.01, .008, .03) * smoothstep(.7, .0, length(p));
  c += vec3(.55, .65, 1.) * (starLayer(p + vec2(uT * .004, 0.), 60., 1.) * .35 + starLayer(p * rot(.3) + vec2(uT * .01, 0.), 28., 5.) * .6);   // far stars move least
  vec3 tA = vec3(0.), tB = vec3(0.);
  for (int L = 0; L < 3; L++) {
    float fl = float(L), alpha = 1. - .28 * fl;
    for (int e = 0; e < 12; e++) {
      vec4 s = uE[L * 12 + e]; float v = uEd[L * 12 + e], tid = step(1.5, v), sh = v - 2. * tid;
      float d = seg(p, s.xy, s.zw);
      if (d > 30. * PX) continue;
      float k = (ln(d, .9 + 1.1 * sh) + halo(d, 7. + 4. * sh) * .16) * sh * alpha;
      if (tid < .5) tA = max(tA, A * k); else tB = max(tB, B * k);
    }
    for (int i = 0; i < 8; i++) {
      float tid = mod(float(i) + floor(float(i) / 2.) + floor(float(i) / 4.), 2.), dd = length(p - uV[L * 8 + i]);
      vec3 vc = mix(A, B, tid);
      c += vc * (1. - smoothstep(2.4 * PX, 4. * PX, dd)) * .9 * alpha + halo(dd, 9.) * vc * .1 * alpha;
    }
  }
  c += tA + tB;
  c += (uN > .5 ? vec3(.05, .07, .12) : vec3(0.)) * (1. - smoothstep(.0, .5, length(p))); // (the guests themselves are drawn by the page, so no per-guest work here)
  float rr = length(p), dr = abs(rr - .64);
  float ticks = smoothstep(.55, .75, abs(sin(atan(p.y, p.x) * 36. + uT * .1)));
  c += hue(.6) * (ln(dr, .8) * (.12 + .3 * ticks) + halo(dr, 10.) * .04);
  c += vec3(.3, .8, 1.) * ringField(p) * .6 + vec3(1., .6, .9) * dropField(p) * .15;
  return c;
}`;

  // ---------- CYMATICS: a Chladni plate, thin ice-blue nodal lines with sand grains clinging to them ----------
  S.cymatics = `
float chl(vec2 x, float n, float m) { return cos(n * 3.14159 * x.x) * cos(m * 3.14159 * x.y) - cos(m * 3.14159 * x.x) * cos(n * 3.14159 * x.y); }
vec3 scene() {
  vec2 p = W(); p += shockWarp(p) * .9;
  float ph = uT * .06, k = floor(ph), f = smoothstep(.0, .35, fract(ph));
  float a1 = 2. + mod(k, 4.), a2 = 2. + mod(k + 1., 4.);
  vec2 x = rot(uT * .02) * p * 1.7;
  float v = mix(chl(x, a1, a1 + 2.), chl(x, a2, a2 + 2.), f) * .7;
  vec3 tint = vec3(0.);
  for (int i = 0; i < 32; i++) { if (float(i) >= uN) break; vec4 g = uG[i]; float d = length(p - g.xy);
    v += sin(d * 34. - uT * 3.5 + float(i)) * (.2 / (1. + d * 6.)) * (.4 + g.z + g.w); tint += uGC[i] / (1. + d * d * 50.); }
  v += ringField(p) * .7 + dropField(p) * .5 * sin(length(p - uD.xy) * 60.);
  float dp = dpx(v);                                           // distance to the nodal line, in pixels
  float line = 1. - smoothstep(.7, 1.9, dp);
  float sand = step(.52, hash(floor(gl_FragCoord.xy * .5) + floor(uT * 4.) * .01)) * exp(-dp * (.09 - .03 * uBeat));
  float lobe = .5 + .5 * sin(v * 3.2 + uT * .5);
  vec3 ice = vec3(.45, .85, 1.), deep = vec3(.02, .06, .2);
  vec3 c = deep * (.35 + .65 * lobe) * .55 + vec3(.004, .008, .03);
  c += ice * (line * 1.1 + exp(-dp * .14) * .22 + sand * .55);
  c += tint * (line * .8 + sand * .25);
  return c;
}`;

  const ORDER = ['rain', 'flower', 'tunnel', 'mandala', 'merkaba', 'cymatics'];
  window.hsJackScenes = { PRELUDE, ORDER, source: (i) => PRELUDE.replace('void main()', S[ORDER[i]] + '\nvoid main()') };
  // (prelude declares main last; scene bodies are inserted before it)
})();
