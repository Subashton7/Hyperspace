// JACK IN, second pack: four more scenes. Loaded after scenes.js; it adds to window.hsJackScenes and uses only the
// shared PRELUDE uniforms (fingers uG / uGC, flick rings uS, the DROP uD, the paint trail uTrail, the beat), so the
// renderer (stage.js) needs no changes. SUBASHTON colours: cyan, pink, purple, ring blue, matrix green on true black.
(function () {
  'use strict';
  const base = window.hsJackScenes;
  if (!base) return;
  const PAL = `
const vec3 CYAN = vec3(.25, .95, 1.), PINK = vec3(1., .36, .76), PURP = vec3(.55, .26, 1.), BLUE = vec3(.15, .45, 1.), GRN = vec3(0., 1., .5);
vec3 duo(float t) { t = fract(t); return t < .25 ? mix(CYAN, BLUE, t * 4.) : t < .5 ? mix(BLUE, PURP, t * 4. - 1.) : t < .75 ? mix(PURP, PINK, t * 4. - 2.) : mix(PINK, CYAN, t * 4. - 3.); }
`;
  const S = {};

  // CODE MOUNTAINS: a night flight over ridges of light under a flower-of-life sun. Where the room paints, mountains
  // rise (top of the phone = far away); flicks and drops roll through the land.
  S.mountains = PAL + `
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y); }
vec3 scene() {
  vec2 p = W(); float asp = uRes.x / uRes.y;
  vec3 c = vec3(0.);
  float hz = .13;
  // the sun: seven circles (seed of life), sliced by scan lines
  vec2 s = p - vec2(0., hz + .13); float R = .068 * (1. + .07 * uBeat + .35 * dropField(vec2(0., hz)) + .08 * uChg);
  float ring = abs(length(s) - R);
  for (int i = 0; i < 6; i++) { float a = float(i) * TAU / 6. + uT * .09; ring = min(ring, abs(length(s - R * vec2(cos(a), sin(a))) - R)); }
  float disc = smoothstep(2. * R, 2. * R - .004, length(s));
  vec3 sunc = mix(PINK, vec3(1., .75, .35), clamp(.5 + s.y / (R * 3.), 0., 1.));
  float slice = step(.34, fract(s.y * 48. - uT * .5)) ;
  c += sunc * disc * mix(slice, 1., smoothstep(-.02, .09, s.y)) * .26;
  c += mix(CYAN, vec3(1.), .5) * (smoothstep(.0035, 0., ring) * .75 + exp(-ring * 70.) * .16) * disc;
  c += PURP * exp(-length(s) * 6.) * .55;
  c += CYAN * smoothstep(.004, 0., abs(length(s) - 2. * R)) * .8;
  // stars
  vec2 st = floor(p * 90.); c += vec3(.7, .9, 1.) * step(.988, hash(st)) * smoothstep(hz, .5, p.y) * (.35 + .35 * sin(uT * 2. + hash(st.yx) * 40.));
  // the land: ridge lines, nearest first; each one hides what is behind it
  float rest = 1.;
  float rings = ringField(p) * .6;                // (worked out once, not once per ridge: this scene has thirty)
  float scroll = fract(uT * .22);
  for (int i = 0; i < 30; i++) {
    float fi = float(i) - scroll;
    float z = (fi + 1.) / 30.;                       // 0 near .. 1 far
    float persp = 1. / (1. + z * 2.6);
    float yb = hz - .66 * persp + .16 + (1. - persp) * .02;
    if (p.y > yb + .34 * persp + .02) continue;
    float wx = p.x / (persp * 1.35);
    float world = float(i) + floor(uT * .22);
    float side = smoothstep(.06, .75, abs(wx) / asp * 2.);
    float h = (vnoise(vec2(wx * 5., world * .55)) * .75 + vnoise(vec2(wx * 14., world * 1.3)) * .25) * (.05 + .26 * side);
    vec3 tr = texture2D(uTrail, vec2(clamp(wx / asp + .5, 0., 1.), clamp(z, 0., 1.))).rgb;
    float lift = min(1.2, tr.r + tr.g + tr.b);
    vec2 gp = vec2(wx, z - .5);
    lift += rings + dropField(gp) * .5;
    h += lift * .17 * (1. + .25 * uBeat);
    float y = yb + h * persp;
    float d = p.y - y;
    vec3 lc = mix(mix(GRN, CYAN, smoothstep(0., .35, z)), PURP, smoothstep(.35, 1., z));
    lc = mix(lc, tr / max(.35, max(tr.r, max(tr.g, tr.b))), clamp(lift * .8, 0., .85));
    float line = smoothstep(.0034 * persp + .0012, 0., abs(d)) + exp(-abs(d) * 130. / persp) * (.12 + .3 * clamp(lift, 0., 1.));
    float fade = persp * 1.1 + .12;
    c += lc * line * fade * rest * (1. - smoothstep(.9, 1., z));
    if (d < 0.) {                                    // under this ridge: dark ground with faint columns of code
      float col = floor(wx * 46.), fall = fract(hash(vec2(col, world)) + uT * .35 - d * 5.);
      c += lc * rest * step(.8, hash(vec2(col, floor(d * 140.) + world))) * pow(1. - fall, 5.) * .2 * persp;
      rest = 0.;
    }
    if (rest < .5) break;
  }
  c += mix(PINK, PURP, .5) * exp(-abs(p.y - hz) * 22.) * .22 * (1. + uBeat * .6);
  return c;
}`;

  // GOLDEN SPIRAL: an endless zoom through a sunflower of 13 and 21 arms. Every finger lights whole seeds in its own
  // colour and sends it down the two arms it sits on; flicks and drops ring across the bloom.
  S.golden = PAL + `
vec2 toUV(vec2 p, float z) { float a = atan(p.y, p.x), l = log(length(p) + 1e-4) - z; return vec2(13. * a + 21. * l, 21. * a - 13. * l) / TAU; }
vec3 scene() {
  vec2 p = W(); p += shockWarp(p) * .9;
  p = rot(uT * .035) * p;
  float zoom = uT * .045 + .08 * uChg;
  float r = length(p) + 1e-4;
  vec2 q = toUV(p, zoom), id = floor(q), f = q - id - .5;
  vec2 m = id + .5;
  float a = TAU * (13. * m.x + 21. * m.y) / 610., l = TAU * (21. * m.x - 13. * m.y) / 610. + zoom;
  vec2 cen = exp(l) * vec2(cos(a), sin(a));
  vec2 wc = rot(-uT * .035) * cen;
  float armA = mod(id.x, 13.), armB = mod(id.y, 21.);
  float lit = 0., armLit = 0.; vec3 litC = vec3(0.), armC = vec3(0.);
  for (int i = 0; i < 32; i++) {
    if (float(i) >= uN) break;
    vec4 g = uG[i]; vec2 dv = wc - g.xy; float near = exp(-dot(dv, dv) / .006) * (.45 + g.z + g.w);
    lit += near; litC += uGC[i] * near;
    vec2 gp = rot(uT * .035) * g.xy; vec2 gq = floor(toUV(gp, zoom));
    float on = (1. - step(.5, abs(mod(gq.x, 13.) - armA))) + (1. - step(.5, abs(mod(gq.y, 21.) - armB)));
    float w = on * (g.z + g.w * 2. + .12) * (.55 + .45 * sin(r * 26. - uT * 6.));
    armLit += w; armC += uGC[i] * w;
  }
  float ripple = ringField(wc) * .8 + dropField(wc) * .55;
  float wave = .5 + .5 * sin(l * 4.5 - uT * 1.4);
  vec3 col = duo(.07 * armA + log(r) * .22 - uT * .02);
  float d = length(f);
  float size = .34 + .05 * wave + .07 * uBeat + .1 * clamp(lit + ripple, 0., 1.);
  float petal = d * (1. + .12 * cos(6. * atan(f.y, f.x) + uT + l * 3.));
  float ring = smoothstep(.05, 0., abs(petal - size));
  float inner = smoothstep(.04, 0., abs(petal - size * .55)) * .55;
  float dotc = smoothstep(.11, .02, d);
  vec3 c = col * (ring * (.55 + .55 * wave) + inner + dotc * .5 + exp(-abs(petal - size) * 12.) * .1);
  float fill = smoothstep(size, size - .1, petal);
  vec3 lc = litC / max(lit, 1e-3);
  c += lc * min(lit, 1.4) * (fill * .8 + ring * .8) / (1. + .03 * uN);
  c += (armC / max(armLit, 1e-3)) * min(armLit, 1.) * (ring * .8 + dotc * .7 + fill * .15) / (1. + .03 * uN);
  c += mix(col, vec3(1.), .3) * min(ripple, 1.) * (ring * .8 + fill * .2);
  c *= smoothstep(.015, .13, r);
  float core = length(p);
  c += mix(CYAN, PINK, .5 + .5 * sin(uT * .3)) * (.012 / (core + .035)) * (1. + uBeat * .8 + uFlash * 2. + uChg);
  return c;
}`;

  // LIQUID LIGHT: every guest is a drop of liquid chrome. Fingers that come close melt into one body, holding DROP
  // swells yours, flicks push waves through it; code falls inside the liquid.
  S.liquid = PAL + `
float code(vec2 p) { vec2 cell = floor(p / .022), f = fract(p / .022); float sp = .5 + hash(vec2(cell.x, 4.)) * 1.6;
  float fall = fract(cell.y * .045 + hash(vec2(cell.x, 9.)) + uT * sp * .3);
  vec2 g = floor(f * vec2(3., 4.)); float on = step(.5, hash(g + cell * 3.7 + floor(uT * 2.)));
  return on * pow(1. - fall, 3.) * step(.12, f.x) * step(.12, f.y); }
vec3 scene() {
  vec2 p = W(); p += shockWarp(p) * 1.5; float asp = uRes.x / uRes.y;
  float swell = 1. + .12 * uBeat + .18 * dropField(p);
  float F = 0.; vec2 G = vec2(0.); vec3 C = vec3(0.);
  for (int i = 0; i < 6; i++) {                       // the room's own slow drops, so the screen is never empty
    float fi = float(i);
    vec2 o = vec2(sin(uT * (.11 + .017 * fi) + fi * 2.4) * asp * .38, cos(uT * (.087 + .023 * fi) + fi * 1.3) * .34);
    float rr = (.07 - .003 * fi) / (1. + .05 * uN) * swell; vec2 dv = p - o; float d2 = dot(dv, dv) + 1e-4, k = rr * rr / d2;
    F += k; G -= 2. * k * dv / d2; C += duo(fi / 6. + uT * .01) * k;
  }
  for (int i = 0; i < 32; i++) {
    if (float(i) >= uN) break;
    vec4 g = uG[i]; vec2 dv = p - g.xy; float d2 = dot(dv, dv) + 1e-4;
    float rr = (.04 + .024 * g.z + .055 * g.w) * swell / (1. + .008 * uN), k = rr * rr / d2;
    F += k; G -= 2. * k * dv / d2; C += uGC[i] * k;
  }
  vec3 col = C / max(F, 1e-3);
  float inside = smoothstep(.95, 1.05, F);
  float gl = length(G) + 1e-4;
  float edge = abs(F - 1.) / gl;                      // distance to the surface, in screen units
  vec2 n2 = -G / gl; float tilt = clamp(1.5 / (F * F), 0., 1.);
  vec3 n = normalize(vec3(n2 * tilt, 1.05 - tilt * .8));
  float spec = pow(max(dot(n, normalize(vec3(-.45, .6, .65))), 0.), 22.);
  float spec2 = pow(max(dot(n, normalize(vec3(.65, -.35, .6))), 0.), 14.);
  float band = .5 + .5 * sin(n.x * 5. + n.y * 8. + uT * .5 + log(F + 1.) * 3.);
  vec3 body = col * (.1 + .45 * band * tilt + .14 / (1. + F * .12)) + CYAN * spec * .85 + PINK * spec2 * .6;
  body += mix(col, GRN, .5) * code(p + n.xy * .05) * .5;
  vec3 c = body * inside;
  c += mix(col, vec3(1.), .35) * smoothstep(.006, 0., edge) * 1.1;
  c += col * exp(-edge * 38.) * .35 * (1. - inside);
  float iso = abs(fract(log(F + 1e-3) * 2.2 - uT * .25) - .5);   // contour lines in the dark around the liquid
  c += col * smoothstep(.07, 0., iso) * (1. - inside) * clamp(F * 1.7, .05, .5) * .7;
  c += GRN * code(p) * .08 * (1. - inside);
  c += mix(col, CYAN, .5) * ringField(p) * (.35 + .5 * inside);
  return c;
}`;

  // FRACTAL GATE: a living Julia set. Where the room's fingers are, together, decides its whole shape; each finger
  // twists the space around it; holding DROP pulls everyone through the gate.
  S.fractal = PAL + `
vec3 scene() {
  vec2 p = W(); float asp = uRes.x / uRes.y;
  p += shockWarp(p) * 1.2;
  vec2 mid = vec2(0.); float tot = 1e-3; vec3 tint = vec3(0.); float touch = 0.;
  for (int i = 0; i < 32; i++) {
    if (float(i) >= uN) break;
    vec4 g = uG[i]; float w = .25 + g.z + g.w; mid += g.xy * w; tot += w;
    vec2 dv = p - g.xy; float d2 = dot(dv, dv); float k = exp(-d2 / .016) * (g.z * .9 + g.w * 1.6);
    p = g.xy + rot(k * 1.1) * dv;
    float t = exp(-d2 / .012) * (.2 + g.z); tint += uGC[i] * t; touch += t;
  }
  mid /= tot;
  float th = 2.35 + uT * .021 + .35 * sin(uT * .057) + mid.x * .25 / asp;
  float rad = .7885 + mid.y * .06 - .012 * uBeat - .03 * min(1., dropField(vec2(0.)));
  vec2 k = rad * vec2(cos(th), sin(th));
  float zoom = 2.05 - .18 * uChg - .3 * uFlash - .12 * sin(uT * .05);
  vec2 z = rot(.4 + uT * .013) * p * zoom;
  float it = 0., trap = 1e3, ringt = 1e3, m = 0., esc = 0.;
  for (int i = 0; i < 56; i++) {
    z = vec2(z.x * z.x - z.y * z.y, 2. * z.x * z.y) + k;
    m = dot(z, z);
    trap = min(trap, abs(z.x * z.y));
    ringt = min(ringt, abs(m - .36));
    if (m > 64.) { esc = 1.; break; }
    it += 1.;
  }
  float sm = it - log2(max(1., log2(max(m, 2.)))) + 2.6;
  vec3 c;
  if (esc > .5) {
    float v = sm * .055 - uT * .06;
    float band = pow(.5 + .5 * cos(TAU * (sm * .17 - uT * .35)), 5.);
    float glowv = pow(clamp(sm / 34., 0., 1.), 1.5);
    c = duo(v) * (glowv * 1.25 + band * glowv * .9 + .015);
    c += vec3(.8, 1., 1.) * pow(clamp((sm - 22.) / 30., 0., 1.), 2.) * .6;
  } else {
    c = vec3(.0, .035, .025);
  }
  c += GRN * exp(-trap * 55.) * (esc > .5 ? .18 : .55) * (1. + .6 * uBeat);
  c += PINK * exp(-ringt * 40.) * (esc > .5 ? .05 : .35);
  c += tint / max(1., touch) * (.12 + .5 * min(1., length(c))) ;
  c += duo(sm * .03) * ringField(p) * .22;
  if (esc > .5) c += duo(uT * .02 + length(p) * .4) * smoothstep(.06, 0., abs(fract(log(length(p) + .1) * 4. - uT * .12) - .5)) * .06;
  return c;
}`;

  const KEYS = ['mountains', 'golden', 'liquid', 'fractal'];
  const NAMES = ['CODE MOUNTAINS', 'GOLDEN SPIRAL', 'LIQUID LIGHT', 'FRACTAL GATE'];
  const first = base.ORDER.length, old = base.source;
  base.ORDER.push(...KEYS);
  base.NAMES2 = NAMES;
  // the scene takes part in the three new games (uPlay.x 4 DRAW IT, 5 FIREWALL, 6 REFLEX; .y its value, .z how strongly
  // it shows, .w seconds since its last event), the way the shared gameLayer does for the first three.
  const GAME2 = `
vec3 gameLayer2(vec2 p, vec3 c) {
  float e = uPlay.z, a = uPlay.y, w = uPlay.w, r = length(p);
  if (uPlay.x < 4.5) {            // DRAW IT: the room goes quiet behind the drawing; a green wave when the answer lands
    c *= mix(1., .4, e);
    c += vec3(.25, .95, 1.) * halo(abs(abs(p.y) - .497), 22.) * .22 * e;
    if (w >= 0.) c += vec3(0., 1., .5) * (ln(abs(r - w * .9), 3.) + halo(abs(r - w * .9), 26.) * .4) * max(0., 1. - w * .7);
  } else if (uPlay.x < 5.5) {     // FIREWALL: a hex shield round the core, red closing in from the edges as it weakens
    c *= mix(1., .45, e);
    vec3 sc = a > .5 ? vec3(.2, .9, 1.) : a > .25 ? vec3(1., .75, .2) : vec3(1., .15, .55);
    float an = atan(p.y, p.x) + uT * .12, hx = r * cos(mod(an, TAU / 6.) - TAU / 12.);
    for (int k = 0; k < 3; k++) c += sc * e * halo(abs(hx - .1 - .028 * float(k)), 3.) * (.5 - .13 * float(k)) * (1. + uBeat * .5);
    float edge = smoothstep(.45, 1.05, length(p / vec2(uRes.x / uRes.y, 1.)) * 1.7);
    c += vec3(1., .05, .22) * edge * (1. - a) * .42 * e;
    if (w >= 0.) c += vec3(1., .1, .25) * (ln(abs(r - w * .8), 2.5) + halo(abs(r - w * .8), 20.) * .35) * max(0., 1. - w * 1.8) * e;
  } else {                        // REFLEX: the whole room turns red and holds its breath, then green rings burst out
    vec3 tint = a < .5 ? vec3(1., .08, .2) : a < 1.5 ? vec3(0., 1., .4) : vec3(.55, .25, 1.);
    float lum = dot(c, vec3(.35, .5, .15));
    c = mix(c, tint * lum * .9, .85 * e) + tint * .035 * e;
    if (a < .5) c += tint * halo(abs(r - .27 - .012 * sin(uT * 4.)), 18.) * .35 * e;
    if (a > .5 && a < 1.5 && w >= 0.) for (int k = 0; k < 3; k++) { float rk = w * 1.3 - float(k) * .16; if (rk > 0.) c += tint * ln(abs(r - rk), 5.) * e; }
  }
  return c;
}
`;
  const withGames = (src) => src.replace('vec3 finish(vec3 c) {', () => GAME2 + 'vec3 finish(vec3 c) {').replace('c = gameLayer(p, c);', 'c = uPlay.x > 3.5 ? gameLayer2(p, c) : gameLayer(p, c);');
  // these four are bright already, so for them a full room turns the painted trail and the finger pools down a little
  const calm = base.PRELUDE.replace('c += texture2D(uTrail, uv).rgb * .8 + guestGlow(p);', 'c += texture2D(uTrail, uv).rgb * (.8 / (1. + .045 * uN)) + guestGlow(p) / (1. + .025 * uN);')
    .replace('c += vec3(1., .97, .9) * dropField(p) * .6;', 'c += vec3(1., .97, .9) * dropField(p) * .15;'); // (and their DROP flares less: it lit half the screen white)
  base.source = (i) => withGames(i < first ? old(i) : calm.replace('void main()', () => S[base.ORDER[i]] + '\nvoid main()'));
})();
