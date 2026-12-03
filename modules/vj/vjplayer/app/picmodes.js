'use strict';
// PICTURE MODES: one picture (the SUBASHTON logo, an album cover, any image) becomes live visuals
// (2026-11-26, Instagram round 1, item 2). Our own code, inspired by the idea of a picture-to-visuals app seen
// in a reel. Nothing was copied from it.
//
//   Melt             the picture as slow marbled liquid that drips, lit like a glossy surface
//   Rings            rings are born, grow and merge into a maze that lives inside the picture's shape
//   Infinity mirror  the picture inside itself, again and again, into the dark
//   Planet           the picture as round continents on a turning, sunlit globe
//   Landscape        a slow flight over the picture as hills
//
// Five colours are pulled out of the picture (the "five colours"); every fog, sky, glow, ocean and gradient is
// made only from those, so each mode matches the picture.
// How a frame is made: one shared WebGL2 canvas for every Picture modes tile. The picture is a mip-mapped
// texture (sharp near, soft far, no shimmer); a small blurred "height" copy of it drives the lighting. All modes
// are worked out per pixel at the real output size, so they are crisp at any render size. Rings and Melt keep
// a small simulation each (half-float buffers, same recipe as Goop); the other three keep nothing. Motion runs on the clock (same at 60 and 144 frames a
// second); a real beat gives an eased push and a short swell, silence only drifts.
(() => {
  const VJ = window.VJ; if (!VJ || !VJ.registerSource) return;
  const el = VJ.el, A = VJ.audio, B = VJ.beat;
  const KIND = 'picmodes', DEFAULT_URL = 'assets/subashton-logo-clear.png', DEFAULT_NAME = 'SUBASHTON logo';
  const MODES = [['Melt (flowing liquid)', 'melt'], ['Rings (grow and merge)', 'rings'], ['Infinity mirror', 'mirror'], ['Planet', 'planet'], ['Landscape (fly over)', 'land']];
  const MODE_IDS = MODES.map(m => m[1]);
  const BGS = [['Black', 'black'], ['Darkest colour of the picture', 'dark'], ['Lightest colour of the picture', 'light']];
  const num = (v, d) => (v == null || isNaN(v) ? d : +v);
  const clamp01 = (v) => Math.min(1, Math.max(0, v));

  /* ------------------------------------------------------------ the five colours */
  // Weighted k-means on a small copy of the picture, seen on black. See-through and black pixels are ignored; vivid pixels count more,
  // so a small bright detail (pink lettering on a big blue disc) still gets its own colour. No randomness:
  // the same picture always gives the same five colours. Sorted dark to light.
  function fiveColours(im) {
    const N = 96, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data, pts = [];
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 40) continue;
      const al = d[i + 3] / 255, r = d[i] / 255 * al, gg = d[i + 1] / 255 * al, b = d[i + 2] / 255 * al, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);   // the colour as it looks on black (a see-through logo is darker than its raw numbers)
      if (mx < 0.06) continue;
      pts.push([r, gg, b, (0.25 + (mx - mn) * 1.5 + mx * 0.25) * al]);
    }
    if (pts.length < 5) return { rgb: [[0, 0, 0], [0.1, 0.42, 0.46], [0.1, 0.83, 0.9], [1, 0.24, 0.6], [1, 1, 1]], hex: ['#000000', '#1a6b75', '#19d3e6', '#ff3d9a', '#ffffff'], acc: 3 };
    const dist = (a, b) => { const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2]; return 2 * dr * dr + 4 * dg * dg + 3 * db * db; };
    let m = [0, 0, 0], ws = 0; pts.forEach(p => { m[0] += p[0] * p[3]; m[1] += p[1] * p[3]; m[2] += p[2] * p[3]; ws += p[3]; }); m = m.map(x => x / ws);
    let first = pts[0], bd = 1e9; pts.forEach(p => { const k = dist(p, m); if (k < bd) { bd = k; first = p; } });
    const cen = [first.slice(0, 3)], near = pts.map(p => dist(p, first));
    while (cen.length < 5) {   // next centre: the pixel furthest from every centre so far (vivid ones win ties)
      let bi = 0, bv = -1; for (let i = 0; i < pts.length; i++) { const v = near[i] * pts[i][3]; if (v > bv) { bv = v; bi = i; } }
      const nc = pts[bi].slice(0, 3); cen.push(nc); for (let i = 0; i < pts.length; i++) near[i] = Math.min(near[i], dist(pts[i], nc));
    }
    for (let it = 0; it < 10; it++) {
      const acc = cen.map(() => [0, 0, 0, 0]);
      for (const p of pts) { let bi = 0, bv = 1e9; for (let k = 0; k < 5; k++) { const v = dist(p, cen[k]); if (v < bv) { bv = v; bi = k; } } const a = acc[bi]; a[0] += p[0] * p[3]; a[1] += p[1] * p[3]; a[2] += p[2] * p[3]; a[3] += p[3]; }
      acc.forEach((a, k) => { if (a[3] > 0) cen[k] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
    }
    const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2], sat = (c) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
    {   // each colour becomes the vivid end of its group (the average of its most colourful third), not the muddy middle
      const groups = cen.map(() => []);
      for (const p of pts) { let bi = 0, bv = 1e9; for (let k = 0; k < 5; k++) { const v = dist(p, cen[k]); if (v < bv) { bv = v; bi = k; } } groups[bi].push(p); }
      groups.forEach((gp, k) => { if (gp.length < 3) return; gp.sort((a, b) => (sat(b) + 0.3 * lum(b)) - (sat(a) + 0.3 * lum(a)));
        const top = gp.slice(0, Math.max(1, Math.ceil(gp.length / 3))), a = [0, 0, 0, 0]; top.forEach(p => { a[0] += p[0] * p[3]; a[1] += p[1] * p[3]; a[2] += p[2] * p[3]; a[3] += p[3]; });
        if (a[3] > 0) cen[k] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
    }
    cen.sort((a, b) => lum(a) - lum(b));
    let acc = 0; cen.forEach((c, i) => { if (sat(c) * (0.4 + lum(c)) > sat(cen[acc]) * (0.4 + lum(cen[acc]))) acc = i; });
    const hx = (v) => ('0' + Math.round(clamp01(v) * 255).toString(16)).slice(-2);
    return { rgb: cen, hex: cen.map(c => '#' + hx(c[0]) + hx(c[1]) + hx(c[2])), acc };
  }

  /* ------------------------------------------------------------ shaders */
  const VERT = '#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';
  const HEAD = `#version 300 es
precision highp float;
uniform vec2 res, simSz; uniform float t, kick, bass, inten, wash, sp, frame, pasp, hh, opaque, a1, a2, texH;
uniform vec3 pal[5], bgc, accent; uniform sampler2D pic, hmap, sim, hmaxT;
out vec4 o;
const float TAU = 6.28318530718;
const vec3 LV = vec3(.299, .587, .114);
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ return vnoise(p)*.57 + vnoise(p*2.03 + 17.1)*.29 + vnoise(p*4.1 + 5.3)*.14; }
// the five colours as one smooth gradient, 0 = darkest .. 1 = lightest
vec3 ramp(float x){ x = clamp(x, 0., 1.)*4.; float i = min(floor(x), 3.); int k = int(i); return mix(pal[k], pal[k+1], x - i); }
// picture space: q is in units where the picture is 2 high (and 2*pasp wide), centred
vec2 puv(vec2 q){ return q/vec2(pasp, 1.)*.5 + .5; }
float inbox(vec2 uv, float aa){ vec2 d = .5 - abs(uv - .5); return clamp(min(d.x, d.y)/aa + .5, 0., 1.); }
// a hair of noise on soft gradients only, so they never show bands; flat black stays exactly black
vec3 finish(vec3 col){ float lum = max(col.r, max(col.g, col.b));
  float n = (h21(gl_FragCoord.xy + frame*17.13) + h21(gl_FragCoord.xy*1.37 + 31.7 - frame*5.71) - 1.)/255.;
  return col + n*smoothstep(.6/255., 3./255., lum); }
`;
  const FRAG = {
    // MELT: a small flow simulation (see MELT_SIM) remembers where every point of the liquid came from; the picture
    // is read through it at full sharpness, so it really runs and drips, yet nothing ever goes blurry.
    melt: `vec4 smooth4(sampler2D tx, vec2 uv, vec2 sz){
  vec2 st = uv*sz - .5, i = floor(st), f = st - i;
  vec2 w0 = (1. - f)*(1. - f)*(1. - f)/6., w1 = (4. - 6.*f*f + 3.*f*f*f)/6., w2 = (1. + 3.*f + 3.*f*f - 3.*f*f*f)/6., w3 = f*f*f/6.;
  vec2 g0 = w0 + w1, g1 = w2 + w3, h0 = (i - .5 + w1/g0)/sz, h1 = (i + 1.5 + w3/g1)/sz;
  return (texture(tx, vec2(h0.x, h0.y))*g0.x + texture(tx, vec2(h1.x, h0.y))*g1.x)*g0.y + (texture(tx, vec2(h0.x, h1.y))*g0.x + texture(tx, vec2(h1.x, h1.y))*g1.x)*g1.y; }
vec4 melted(vec2 p, out float h, out float run){
  vec2 D = smooth4(sim, p*vec2(res.y/res.x, 1.) + .5, simSz).rg;
  vec2 uv = puv((p + D)/hh);
  float m = inbox(uv, 1./(hh*res.y));
  vec4 c = texture(pic, uv)*m; vec3 hm = texture(hmap, uv).rgb*m;
  run = length(D);
  h = hm.r*.46 + hm.b*.40 + run*.55*hm.g;
  return c;
}
void main(){
  vec2 p = (gl_FragCoord.xy - .5*res)/res.y;
  float e = .0035, h0, hx, hy, run, r2;
  vec4 c = melted(p, h0, run); melted(p + vec2(e, 0.), hx, r2); melted(p + vec2(0., e), hy, r2);
  float relief = clamp(run*9., 0., 1.)*min(1., inten*2.5);        // only what has actually run is lit as liquid
  vec3 n = normalize(vec3(-(hx - h0)/e*.12*relief, -(hy - h0)/e*.12*relief, 1.));
  // liquid colour: the picture's own colours, or (Colours slider) the five colours in thick bands with a dark line between
  float lv = h0*5.5, fr = fract(lv), line = smoothstep(0., .14, fr)*smoothstep(1., .86, fr);
  vec3 band = ramp(.10 + .90*smoothstep(.03, .85, (floor(lv) + smoothstep(.0, 1., fr))/5.5));
  vec3 base = mix(c.rgb, band*c.a*(.40 + .60*line), wash);
  vec3 Ld = normalize(vec3(-.45, .55, .70)), Hd = normalize(Ld + vec3(0., 0., 1.));
  float diff = max(dot(n, Ld), 0.), spec = pow(max(dot(n, Hd), 0.), 70.);
  vec3 lit = base*(1. + relief*(1.25*diff - .87)) + mix(vec3(1.), accent, .25)*spec*relief*.50*c.a;
  lit *= 1. + kick*.12;
  lit = lit/(1. + max(max(lit.r, max(lit.g, lit.b)) - 1., 0.)*.7);
  o = vec4(finish(bgc*(1. - c.a) + lit), 1.);
}`,
    // RINGS: shows the simulation (see SIM below) as raised, lit lines coloured by the picture underneath them
    rings: `vec4 smooth4(sampler2D tx, vec2 uv, vec2 sz){
  vec2 st = uv*sz - .5, i = floor(st), f = st - i;
  vec2 w0 = (1. - f)*(1. - f)*(1. - f)/6., w1 = (4. - 6.*f*f + 3.*f*f*f)/6., w2 = (1. + 3.*f + 3.*f*f - 3.*f*f*f)/6., w3 = f*f*f/6.;
  vec2 g0 = w0 + w1, g1 = w2 + w3, h0 = (i - .5 + w1/g0)/sz, h1 = (i + 1.5 + w3/g1)/sz;
  return (texture(tx, vec2(h0.x, h0.y))*g0.x + texture(tx, vec2(h1.x, h0.y))*g1.x)*g0.y + (texture(tx, vec2(h0.x, h1.y))*g0.x + texture(tx, vec2(h1.x, h1.y))*g1.x)*g1.y; }
float hgt(float c){ return smoothstep(.09, .30, c); }
void main(){
  vec2 v = gl_FragCoord.xy/res, p = (gl_FragCoord.xy - .5*res)/res.y, d = 1./simSz;
  float h = hgt(smooth4(sim, v, simSz).g);
  float hx = (hgt(smooth4(sim, v + vec2(d.x, 0.), simSz).g) - hgt(smooth4(sim, v - vec2(d.x, 0.), simSz).g))*.5;
  float hy = (hgt(smooth4(sim, v + vec2(0., d.y), simSz).g) - hgt(smooth4(sim, v - vec2(0., d.y), simSz).g))*.5;
  vec3 n = normalize(vec3(-hx*4.2, -hy*4.2, .55));
  vec2 uv = puv(p/hh); float m = inbox(uv, 1./(hh*res.y));
  vec4 pc = textureLod(pic, uv, 1.6)*m;
  float bl = dot(bgc, LV), g = .5 + .5*sin(p.x*1.25 + p.y*.8 + t*.17);
  vec3 grad = bl > .45 ? ramp(.02 + .50*g) : ramp(.42 + .58*g);
  vec3 own = pc.rgb/max(pc.a, .02);
  own = mix(own, own/max(max(own.r, max(own.g, own.b)), .25), .22);   // lift dim picture colours a little so lines read
  vec3 ridge = mix(grad, own, pc.a*(1. - wash));
  vec3 Ld = normalize(vec3(-.46, .56, .69)), Hd = normalize(Ld + vec3(0., 0., 1.));
  float diff = max(dot(n, Ld), 0.), spec = pow(max(dot(n, Hd), 0.), 46.);
  float top = smoothstep(.25, .95, h);
  vec3 lit = ridge*(.26 + .84*diff)*(.60 + .40*top) + mix(vec3(1.), ridge, .45)*spec*.36*top;
  lit *= 1. + kick*.22;
  lit = lit/(1. + max(max(lit.r, max(lit.g, lit.b)) - 1., 0.)*.7);
  float al = smoothstep(.04, .34, h);
  vec4 sharp = texture(pic, uv)*m;
  vec3 floorc = bgc*(1. - sharp.a*.5*(1. - wash)) + sharp.rgb*.20*(1. - wash);   // the picture itself lies faintly on the floor, so it can always be read
  vec3 under = floorc*(1. - .45*smoothstep(.0, .12, h)*(1. - al));   // a thin contact shadow where a line meets the floor
  o = vec4(finish(mix(under, lit, al)), 1.);
}`,
    // INFINITY MIRROR. A full rectangle (a photo, a cover): the picture inside itself, smaller and darker each time.
    // A cut-out logo: one clean copy in the middle, and behind it bigger and bigger copies coming toward you, so the
    // logo itself is never covered. Drawn front to back; a pixel stops as soon as it is covered.
    mirror: `void main(){
  vec2 p = (gl_FragCoord.xy - .5*res)/res.y;
  float s = mix(.36, .80, a1), ls = log(s);
  float z = t*.20 + sp*.25, ph = fract(z);
  float fit = min(pasp, 1.), big = 1.25/(hh*fit);
  int iHi = int(ceil(log(.012)/ls));                // so small it has faded to black
  vec3 col = vec3(0.); float al = 0., shPrev = 0.;
  for (int k = 0; k < 30; k++) {
    if (al > .995) break;
    float dpt; bool hero = false;
    if (opaque > .5) dpt = float(iHi - k) - ph;      // smallest first
    else if (k == 0) { dpt = 0.; hero = true; }
    else dpt = -(float(k - 1) + ph);                 // behind the clean copy: bigger ones
    float rel = pow(s, dpt); if (rel*s > big) break; // big enough that the copy in front of it covers the whole screen
    float sc = hh*rel*(hero ? 1. + kick*.025 : 1.);
    float born = opaque > .5 ? 1. : smoothstep(0., .7, -dpt);   // a new copy starts exactly behind the clean one and only then drifts off-centre, so it never pops into view
    vec2 cen = hero ? vec2(0.) : born*inten*.07*sc*vec2(sin(t*.29 + dpt*.50), cos(t*.23 + dpt*.41));
    float ang = hero ? 0. : born*((a2 - .5)*1.3*dpt*.45 + .04*inten*sin(t*.2 + dpt*.4));
    float ca = cos(ang), sa = sin(ang);
    vec2 q = mat2(ca, -sa, sa, ca)*(p - cen)/sc, uv = puv(q);
    float m = inbox(uv, 1./(sc*res.y));
    float sh = shPrev;                               // shadow that the copy in front casts on this one
    vec2 uvs = (uv - .5)/1.12 + .5;
    shPrev = inbox(uvs, .04) > 0. ? textureLod(hmap, uvs, 2.).a*inbox(uvs, .04) : 0.;
    if (m <= 0.) continue;
    vec4 c = textureLod(pic, uv, log2(max(texH/(2.*sc*res.y), 1.)))*m;
    float far = opaque > .5 ? clamp(log(rel)/log(.012), 0., 1.) : clamp((rel - 1.)/(big/s - 1.), 0., 1.);
    float fade = opaque > .5 ? smoothstep(.012, .55, rel) : (hero ? 1. : .78*(1. - far*far));   // further = darker, down to exact black
    vec3 deep = ramp(.85 - .75*far);
    vec3 rgb = mix(c.rgb, dot(c.rgb, LV)*1.5*deep, clamp(wash + (hero ? 0. : .30*far + .12), 0., 1.));
    rgb *= fade*(1. - .66*sh);
    vec2 bd = (.5 - abs(uv - .5))*vec2(pasp, 1.)*2.;  // distance to the picture's edge, in picture half-heights
    float edge = max(0., 1. - min(bd.x, bd.y)/.035); edge *= edge;
    rgb += accent*edge*opaque*fade*(.55 + kick*.6)*c.a;
    rgb *= 1. + kick*.10;
    float solid = max(c.a, smoothstep(.25, .75, textureLod(hmap, uv, 1.).a)*m);   // a cut-out logo sits on its own black glass, so copies never show through each other
    col += (1. - al)*rgb; al += (1. - al)*solid;
  }
  col += bgc*(1. - al);
  o = vec4(finish(col), 1.);
}`,
    // PLANET: the picture as six round continents on a turning globe, an ocean made of the five colours, one sun
    planet: `float h31(vec3 p){ p = fract(p*.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y)*p.z); }
float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
const float THMAX = .7853981634;
void main(){
  vec2 p = (gl_FragCoord.xy - .5*res)/res.y;
  float R = hh*1.02*(1. + kick*.022), r = length(p)/R;
  vec3 Lv = normalize(vec3(-.58, .36, .73));
  vec3 atm = mix(accent, pal[4], .35);
  vec3 col = vec3(0.);
  float cov = clamp((1. - r)*R*res.y + .5, 0., 1.);
  if (cov > 0.) {
    float rr = min(r, 1.); vec3 n = vec3(p/R/max(r, 1.), sqrt(max(1. - rr*rr, 0.)));
    float tilt = (a1 - .5)*1.3, spin = t*.13 + sp*.16;
    float ct = cos(tilt), stl = sin(tilt), cs = cos(spin), ss = sin(spin);
    mat3 M = mat3(cs, 0., ss, 0., 1., 0., -ss, 0., cs)*mat3(1., 0., 0., 0., ct, stl, 0., -stl, ct);   // view -> globe
    vec3 d = M*n, L = M*Lv, V = M*vec3(0., 0., 1.);
    float lon = atan(d.x, d.z), lc = floor(lon/(TAU/4.) + .5)*(TAU/4.);
    vec3 cdir = vec3(sin(lc), 0., cos(lc)), east = vec3(cos(lc), 0., -sin(lc)), north = vec3(0., 1., 0.);
    if (abs(d.y) > max(abs(d.x), abs(d.z))) { float sy = sign(d.y); cdir = vec3(0., sy, 0.); east = vec3(1., 0., 0.); north = vec3(0., 0., -sy); }
    float th = acos(clamp(dot(d, cdir), -1., 1.));
    vec2 dv = vec2(dot(d, east), dot(d, north)); float dl = length(dv);
    vec2 q = dl > 1e-5 ? dv/dl*(th/THMAX) : vec2(0.);
    vec2 uv = puv(q*min(1., pasp));
    float lod = log2(max(texH*min(1., pasp)/(4.*THMAX*R*res.y*max(n.z, .08)), 1.));
    float edgeFade = smoothstep(1., .90, length(q))*inbox(uv, .01);
    vec4 land = textureLod(pic, uv, lod)*edgeFade;
    float e = .012, h0 = textureLod(hmap, uv, 0.).r, gx = textureLod(hmap, uv + vec2(e, 0.), 0.).r - h0, gy = textureLod(hmap, uv + vec2(0., e), 0.).r - h0;
    vec3 nb = normalize(d - (gx*east + gy*north)*(a2*3.2/e*.012)*land.a);
    float on = vn3(d*2.6 + vec3(0., t*.02, 0.))*.6 + vn3(d*6.1 + 9.)*.4;
    vec3 ocean = ramp(.02 + .40*on)*(.26 + .34*on);
    vec3 landc = mix(land.rgb, dot(land.rgb, LV)*1.5*ramp(.30 + .70*h0), wash);
    vec3 surf = ocean*(1. - land.a) + landc;
    float dif = smoothstep(-.10, .85, dot(nb, L));
    vec3 Hh = normalize(L + V);
    float spec = pow(max(dot(nb, Hh), 0.), 48.)*(1. - land.a)*.55;
    vec3 lit = surf*(1.18*dif) + landc*.07 + mix(vec3(1.), atm, .5)*spec*dif;
    float fres = pow(1. - n.z, 3.2);
    lit = lit*(1. - .55*fres) + atm*fres*.75*smoothstep(-.25, .55, dot(d, L))*(1. + kick*.5);
    col = lit*cov;
  }
  // air glow outside the edge, on the sunlit side; it ends at an exact zero
  float g = clamp((1.20 - r)/.20, 0., 1.), side = smoothstep(-.45, .55, dot(normalize(p + 1e-5), Lv.xy));
  col += atm*g*g*g*.42*side*(1. + kick*.6)*(1. - cov);
  col = col/(1. + max(max(col.r, max(col.g, col.b)) - 1., 0.)*.7);
  o = vec4(finish(col), 1.);
}`,
    // LANDSCAPE: the picture laid out huge on the ground as hills (bright = high), with a slow flight over it
    land: `uniform float moon;
const float TILE = 6.5;
vec2 tuv(vec2 xz){ return fract(xz/(TILE*vec2(pasp, 1.))); }   // repeated the right way round every time: lettering is never mirrored
float seam(vec2 uv){ return mix(1., inbox(uv, .035), opaque); }   // a full rectangle gets a narrow dark valley where two copies meet; a cut-out logo has empty edges anyway
float H(vec2 xz, float lod){ vec2 uv = tuv(xz); vec3 hm = textureLod(hmap, uv, lod).rgb*seam(uv);
  return hm.b*.62 + hm.r*.38 + (1. - hm.g)*.10*vnoise(xz*.9); }                            // empty parts of the picture become low dunes
void main(){
  vec2 p = (gl_FragCoord.xy - .5*res)/res.y;
  float camH = mix(.38, 1.25, a2), amp = (.25 + .95*a1)*(.35 + .65*inten)*(1. + kick*.10);
  vec3 ro = vec3(TILE*pasp*.5 + 1.3*sin(t*.045), amp + camH, t*.36 + sp*.07);
  float yaw = .16*sin(t*.06), pitch = moon > 0. ? .09 + .21*a2 : .16 + .26*a2;   // with the moon up, the camera looks a little higher so there is sky for it
  // the moon: the picture itself, upright and undistorted, low in the sky straight ahead; its glow ends at an exact zero below the top of the frame
  float skyH = .5 - pitch, mR0 = min(.11*moon, skyH*.42), mR = mR0*(1. + kick*.02);
  vec2 mq = (p - vec2(-1.05*tan(yaw), pitch + min(skyH*.39, skyH - 2.1*mR0)))/max(mR, 1e-4); float mr = length(mq);   // a big moon sits lower and sinks partly into the haze, so its glow never reaches the top of the frame
  float mglow = moon > 0. ? (mr < 1. ? 1. : pow(clamp(1. - (mr - 1.)/.60, 0., 1.), 3.)) : 0.;
  vec3 halo = mix(accent, pal[4], .3)*mglow*.30*(1. + kick*.5);
  vec4 mc = vec4(0.);
  if (moon > 0. && mr < 1. + 2./(mR*res.y)) { vec2 muv = puv(mq*min(1., pasp));
    mc = textureLod(pic, muv, log2(max(texH*min(1., pasp)/(2.*mR*res.y), 1.)))*clamp((1. - mr)*mR*res.y + .5, 0., 1.)*inbox(muv, .002); mc.rgb *= 1. + kick*.10; }
  vec3 rd = normalize(vec3(p.x, p.y - pitch, 1.05));
  rd.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw))*rd.xz;
  vec3 hz = ramp(.50)*.34 + accent*.10;              // horizon and fog colour
  vec3 col;
  if (rd.y > -.004) { float el = (p.y - pitch)/1.05, top = (.5 - pitch)/1.05; float g = clamp(1. - el/min(.17, top*.78), 0., 1.); col = (hz*g*g + halo)*(1. - mc.a) + mc.rgb; }   // the glow always ends below the top of the frame   // sky: glow at the horizon, exact black above
  else {
    float t0 = max((ro.y - amp)/(-rd.y), 0.), t1 = ro.y/(-rd.y), tt = t0, tp = t0; bool hit = false;
    float tEnd = min(t1, 60.), CELL = TILE*min(pasp, 1.)/32.;
    // Walk along the ray toward the ground. A small "highest point in this neighbourhood" map (hmaxT) says where the
    // ray is safely above every hill: there it takes one big step. Only close to a hill does it take small steps,
    // small enough never to jump over a ridge. So edges are clean and most rays need few steps.
    bool ran = true;
    for (int i = 0; i < 90; i++) { vec3 q = ro + rd*tt; float L = clamp(floor(log2(max(tt, 1.)*.25)), 0., 4.), cs = CELL*exp2(L);
      float M = textureLod(hmaxT, q.xz/(TILE*vec2(pasp, 1.)), L).r*amp + .003;
      if (q.y + rd.y*cs > M) { tp = tt; tt += cs; }
      else { float d = q.y - H(q.xz, clamp(log2(tt*.35), 0., 6.))*amp; if (d < 0.) { hit = true; break; } tp = tt; tt += clamp(d*1.2, .004 + tt*.0016, .016 + tt*.006); }   // the closer to the surface, the smaller the step: a ray grazing a crest still catches it
      if (tt >= tEnd) { ran = false; break; } }
    if (ran && !hit) { hit = true; tp = tt; }   // out of steps while skimming a hill (rare): take the ground right here
    if (!hit) tt = max(tt, t1); else { float a = tp, b = tt; for (int i = 0; i < 6; i++) { float mid = .5*(a + b); vec3 q = ro + rd*mid; if (q.y < H(q.xz, clamp(log2(mid*.35), 0., 6.))*amp) b = mid; else a = mid; } tt = .5*(a + b); }
    vec3 q = ro + rd*tt; float lod = clamp(log2(tt*.35), 0., 6.), e = .02*(1. + tt*.6);
    float h0 = H(q.xz, lod);
    vec3 n = normalize(vec3(-(H(q.xz + vec2(e, 0.), lod) - H(q.xz - vec2(e, 0.), lod))*amp/(2.*e), 1., -(H(q.xz + vec2(0., e), lod) - H(q.xz - vec2(0., e), lod))*amp/(2.*e)));
    vec2 uv = tuv(q.xz); float fp = tt/(res.y*1.05)/TILE;
    vec4 c = textureGrad(pic, uv, vec2(fp/pasp, 0.), vec2(0., fp/max(-rd.y, .05)))*seam(uv);
    vec3 ground = ramp(.06 + .22*h0)*.16;
    vec3 own = mix(c.rgb, dot(c.rgb, LV)*1.5*ramp(.20 + .80*h0), wash);
    vec3 surf = ground*(1. - c.a) + own;
    vec3 Ld = moon > 0. ? normalize(vec3(-.20, .42, .86)) : normalize(vec3(-.55, .42, .45));   // with the moon up, the light comes from it
    vec3 lightC = moon > 0. ? mix(vec3(1.), accent/max(max(accent.r, max(accent.g, accent.b)), .2), .40)*1.12 : vec3(1.);
    float dif = max(dot(n, Ld), 0.), up = .5 + .5*n.y;
    float sh = 1.; { float st = .06; for (int i = 0; i < 10; i++) { vec3 s = q + Ld*st; float hh2 = H(s.xz, lod + 1.)*amp; sh = min(sh, clamp((s.y - hh2)*9./st + .35, 0., 1.)); st += .09 + st*.35; } }   // soft shadows from the hills
    vec3 lit = surf*(.16 + 1.10*dif*sh*lightC + .20*up) + own*.20*(1. + kick*.7) + hz*.10*up*(1. - c.a);
    lit += ramp(.9)*.10*pow(1. - max(dot(n, -rd), 0.), 3.)*sh;                                     // a little light on edges facing away
    float f = 1. - exp(-pow(tt*.058, 1.6));
    col = mix(lit, (hz + halo*.6)*(1. - mc.a) + mc.rgb, clamp(f, 0., 1.));   // far haze under the moon picks up its glow
  }
  col = col/(1. + max(max(col.r, max(col.g, col.b)) - 1., 0.)*.7);
  o = vec4(finish(col), 1.);
}`
  };
  // the Rings simulation: two chemicals chasing each other (Gray-Scott). g = the one that draws the lines.
  const SIM = `#version 300 es
precision highp float;
uniform sampler2D S, hmap; uniform vec2 px; uniform float F, K, r, inside, drain, pasp, hh, asp, first; uniform vec4 seed[4];
out vec4 o;
void main(){
  vec2 v = gl_FragCoord.xy*px; vec4 s = texture(S, v); vec2 d = px*r;
  vec4 lap = .2*(texture(S, v + vec2(d.x, 0.)) + texture(S, v - vec2(d.x, 0.)) + texture(S, v + vec2(0., d.y)) + texture(S, v - vec2(0., d.y)))
           + .05*(texture(S, v + d) + texture(S, v - d) + texture(S, v + vec2(d.x, -d.y)) + texture(S, v + vec2(-d.x, d.y))) - s;
  float a = s.r, c = s.g;
  vec2 q = (v - .5)*vec2(asp, 1.)/hh, uv = q/vec2(pasp, 1.)*.5 + .5; vec2 bx = .5 - abs(uv - .5);
  float M = min(bx.x, bx.y) > 0. ? smoothstep(.05, .22, texture(hmap, uv).r) : 0.;   // 1 where the picture has something to show
  float k = K + (1. - M)*inside*.0075 + drain*.0090;
  float rxn = a*c*c;
  a += lap.r - rxn + F*(1. - a);
  c += .5*lap.g + rxn - (F + k)*c;
  for (int i = 0; i < 4; i++) { if (seed[i].z > 0.) { vec2 dd = (v - seed[i].xy)*vec2(asp, 1.)/px.y; if (dot(dd, dd) < seed[i].z*seed[i].z) { a = .45; c = .40; } } }
  if (first > .5 || !(a + c == a + c)) { a = 1.; c = 0.; }
  o = vec4(clamp(a, 0., 1.), clamp(c, 0., 1.), 0., 1.);
}`;
  // the Melt simulation: for every point, how far away the liquid now sitting there started out (r,g, in picture heights).
  // Each frame the whole map is carried along a slow swirl plus the drips, and eases back toward "nothing moved".
  const MELT_SIM = `#version 300 es
precision highp float;
uniform sampler2D S; uniform vec2 px; uniform float t, dt, asp, flow, drips, restore, push, first;
out vec4 o;
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ return vnoise(p)*.62 + vnoise(p*2.03 + 17.1)*.38; }
void main(){
  vec2 v = gl_FragCoord.xy*px, p = (v - .5)*vec2(asp, 1.);
  vec2 q = p*1.25 + vec2(0., t*.06); float e = .02;
  vec2 curl = vec2(fbm(q + vec2(0., e)) - fbm(q - vec2(0., e)), -(fbm(q + vec2(e, 0.)) - fbm(q - vec2(e, 0.))))/(2.*e);
  float c = vnoise(vec2(p.x*5.0, t*.07)), c2 = vnoise(vec2(p.x*13. + 40., t*.10));
  float g = c*c*c*1.7 + c2*c2*c2*.55;                                   // every column runs at its own speed, and that slowly changes
  vec2 u = flow*(curl*.055*(1. + push*1.6) + vec2(0., -g*.14*drips*(1. + push*.8)));
  vec2 D = texture(S, v - u*dt/vec2(asp, 1.)).rg - u*dt;                // the liquid now here came from up-stream: remember where it started
  float keep = restore*(.70 + .6*vnoise(p*2.1 + vec2(t*.05, 3.)));       // some places hold their shape longer than others
  D *= exp(-keep*dt);
  D *= min(1., 1.4/max(length(D), 1e-4));
  if (first > .5 || !(D.x + D.y == D.x + D.y)) D = vec2(0.);
  o = vec4(D, 0., 1.);
}`;
  const U_MELT = ['S', 'px', 't', 'dt', 'asp', 'flow', 'drips', 'restore', 'push', 'first'];
  const U_MAIN = ['res', 'simSz', 't', 'kick', 'bass', 'inten', 'wash', 'sp', 'frame', 'pasp', 'hh', 'opaque', 'a1', 'a2', 'texH', 'pal', 'bgc', 'accent', 'pic', 'hmap', 'sim', 'hmaxT', 'moon'];
  const U_SIM = ['S', 'hmap', 'px', 'F', 'K', 'r', 'inside', 'drain', 'pasp', 'hh', 'asp', 'first', 'seed'];

  /* ------------------------------------------------------------ the shared renderer */
  const info = { ready: false, format: 'none', why: '', buffers: 0, pictures: 0, steps: 0 };
  let G = null;   // null = not tried yet, false = not available
  const sims = new Map();   // clip canvas -> Rings simulation buffers
  const pics = new Map();   // picture address -> { im, state, tex, hm, pal, w, h, used }
  function initGL() {
    if (G !== null) return G;
    try {
      const cv = document.createElement('canvas'); cv.width = 16; cv.height = 16;
      const gl = cv.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 not available');
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); info.ready = false; if (VJ.gpuLost) VJ.gpuLost('picture modes WebGL'); });
      cv.addEventListener('webglcontextrestored', () => { G = null; sims.clear(); pics.forEach(pc => { pc.tex = pc.hm = pc.hx = null; }); info.buffers = 0; info.pictures = 0; });   // everything is rebuilt on the next frame
      const half = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
      const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
      const vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs, VERT); gl.compileShader(vs);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      G = { cv, gl, vs, half, aniso, par: gl.getExtension('KHR_parallel_shader_compile'), progs: {}, maxTex: Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE)) };
      info.ready = true; info.format = half ? 'half-float' : '8-bit'; info.why = '';
    } catch (e) { console.warn('picture modes: ' + e.message); info.why = e.message; G = false; }
    return G;
  }
  // Building a mode's program takes the graphics card about 0.4 s. It is started without waiting for the answer
  // (the card builds it on a helper thread), so the picture never freezes; a mode simply appears a moment later.
  function prog(name, frag, names) {
    const gl = G.gl; let e = G.progs[name];
    if (e === undefined) {
      const fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs, frag); gl.compileShader(fs);
      const pr = gl.createProgram(); gl.attachShader(pr, G.vs); gl.attachShader(pr, fs); gl.bindAttribLocation(pr, 0, 'p'); gl.linkProgram(pr);
      e = G.progs[name] = { pend: { pr, fs } };
    }
    if (e === null || e.u) return e;   // null = it failed, .u = ready
    const { pr, fs } = e.pend;
    if (G.par && !gl.getProgramParameter(pr, G.par.COMPLETION_STATUS_KHR)) return undefined;   // still being built
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.error('picture modes: ' + name + ': ' + (gl.getShaderInfoLog(fs) || '') + ' ' + (gl.getProgramInfoLog(pr) || '')); return (G.progs[name] = null); }
    const u = {}; names.forEach(n => { u[n] = gl.getUniformLocation(pr, n); });
    return (G.progs[name] = { pr, u });
  }
  function warm() {   // start building everything a tile could need; called as soon as a Picture modes tile exists
    if (!initGL() || G.gl.isContextLost()) return;
    MODE_IDS.forEach(m => prog(m, HEAD + FRAG[m], U_MAIN)); prog('sim', SIM, U_SIM); prog('meltsim', MELT_SIM, U_MELT);
  }
  const SIM_H = { rings: 540, melt: 360 };
  function simTarget(w, h) {
    const gl = G.gl, tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    if (G.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }
  function freeSim(r) { const gl = G && G.gl; if (!gl || !r) return; [r.a, r.b].forEach(x => { gl.deleteTexture(x.tex); gl.deleteFramebuffer(x.fbo); }); }
  function simFor(cv, asp, now, mode) {
    const sh = SIM_H[mode], w = Math.max(64, Math.min(1920, Math.round(sh * asp / 16) * 16));
    let r = sims.get(cv);
    if (r && (r.w !== w || r.mode !== mode)) { freeSim(r); r = null; }
    if (!r) { r = { mode, w, h: sh, a: simTarget(w, sh), b: simTarget(w, sh), first: 1, acc: 0, cyc: 0, seedAt: 0, count: null, rnd: 12345, tag: '' }; sims.set(cv, r); info.buffers = sims.size; }
    r.used = now; return r;
  }
  // a picture: loaded once, kept as a sharp mip-mapped texture plus a small blurred "height" copy
  function picFor(url) {
    let pc = pics.get(url);
    if (!pc) {
      pc = { url, im: new Image(), state: 'loading', tex: null, hm: null, pal: null, w: 1, h: 1, used: 0, opaque: 0 };
      pc.im.onload = () => { try { pc.pal = fiveColours(pc.im); pc.w = pc.im.naturalWidth; pc.h = pc.im.naturalHeight; prep(pc); pc.state = 'ok'; if (VJ.renderTab && tabOpen()) VJ.renderTab(); } catch (e) { pc.state = 'bad'; pc.why = e.message; } };
      pc.im.onerror = () => { pc.state = 'bad'; if (VJ.renderTab && tabOpen()) VJ.renderTab(); };
      pc.im.src = url; pics.set(url, pc);
      if (pics.size > 8) { for (const [k, v] of pics) { if (v !== pc && !v.tex) { pics.delete(k); break; } } }
    }
    return pc;
  }
  // prep = the slow part (resizing, blurring: up to ~80 ms), done once when the picture has loaded and then kept.
  // upload = the quick part, done while drawing and again whenever the textures were let go, so a picture that is
  // not on screen holds no graphics memory and a tile coming back never stutters.
  function upload(pc) {
    const gl = G.gl; if (!pc.prep || !pc.prep.levels) prep(pc); const { c, out, hw, hhh } = pc.prep;
    pc.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, pc.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (G.aniso) gl.texParameterf(gl.TEXTURE_2D, G.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(G.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    pc.hm = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, pc.hm);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, hw, hhh, 0, gl.RGBA, gl.UNSIGNED_BYTE, out); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    pc.hx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, pc.hx); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    pc.prep.levels.forEach((lv, k) => gl.texImage2D(gl.TEXTURE_2D, k, gl.R8, lv.n, lv.n, 0, gl.RED, gl.UNSIGNED_BYTE, lv.data)); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, pc.prep.levels.length - 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    info.pictures = [...pics.values()].filter(x => x.tex).length;
  }
  function prep(pc) {
    const maxTex = (G && G.maxTex) || 2048, im = pc.im, sc = Math.min(1, maxTex / Math.max(pc.w, pc.h)), w = Math.max(2, Math.round(pc.w * sc)), h = Math.max(2, Math.round(pc.h * sc));
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, w, h);
    pc.texH = h;
    // height copy, 512 on the long side: r = brightness (on black, see-through parts count as dark) a little soft,
    // g = how solid the picture is there (soft), b = brightness very soft (the broad shapes), a = its solid outline
    // (1 inside the shape, 0 outside; stray specks around a cut-out logo do not count)
    const hs = 512 / Math.max(w, h), hw = Math.max(2, Math.round(w * hs)), hhh = Math.max(2, Math.round(h * hs));
    const blur = (px) => { const b = document.createElement('canvas'); b.width = hw; b.height = hhh; const bg = b.getContext('2d', { willReadFrequently: true }); bg.fillStyle = '#000'; bg.fillRect(0, 0, hw, hhh); bg.filter = 'blur(' + px + 'px)'; bg.drawImage(c, 0, 0, hw, hhh); return bg.getImageData(0, 0, hw, hhh).data; };
    const soft = blur(3), wide = blur(13);
    const ac = document.createElement('canvas'); ac.width = hw; ac.height = hhh; const ag = ac.getContext('2d', { willReadFrequently: true }); ag.filter = 'blur(5px)'; ag.drawImage(c, 0, 0, hw, hhh); const al = ag.getImageData(0, 0, hw, hhh).data;
    const sc8 = document.createElement('canvas'); sc8.width = hw; sc8.height = hhh; const sg = sc8.getContext('2d', { willReadFrequently: true }); sg.filter = 'blur(9px)'; sg.drawImage(c, 0, 0, hw, hhh); const sol = sg.getImageData(0, 0, hw, hhh).data;
    // the solid outline: everything between the first and last non-empty pixel of its row AND of its column
    // (a logo full of see-through gaps still counts as one solid shape)
    const inRow = new Uint8Array(hw * hhh), shape = new Uint8Array(hw * hhh), TH = 20;
    for (let y = 0; y < hhh; y++) { let a = -1, b = -1; for (let x = 0; x < hw; x++) if (sol[(y * hw + x) * 4 + 3] > TH) { if (a < 0) a = x; b = x; } for (let x = a; a >= 0 && x <= b; x++) inRow[y * hw + x] = 1; }
    for (let x = 0; x < hw; x++) { let a = -1, b = -1; for (let y = 0; y < hhh; y++) if (sol[(y * hw + x) * 4 + 3] > TH) { if (a < 0) a = y; b = y; } for (let y = a; a >= 0 && y <= b; y++) if (inRow[y * hw + x]) shape[y * hw + x] = 255; }
    const out = new Uint8Array(hw * hhh * 4); let corners = 0;
    for (let y = 0; y < hhh; y++) for (let x = 0; x < hw; x++) { const i = (y * hw + x) * 4, j = ((hhh - 1 - y) * hw + x) * 4;   // flipped by hand: row 0 = bottom
      out[j] = 0.299 * soft[i] + 0.587 * soft[i + 1] + 0.114 * soft[i + 2]; out[j + 1] = al[i + 3]; out[j + 2] = 0.299 * wide[i] + 0.587 * wide[i + 1] + 0.114 * wide[i + 2]; out[j + 3] = shape[y * hw + x]; }
    [[1, 1], [hw - 2, 1], [1, hhh - 2], [hw - 2, hhh - 2]].forEach(([x, y]) => { corners += al[(y * hw + x) * 4 + 3]; });
    pc.opaque = corners / 4 > 200 ? 1 : 0;   // a full rectangle (a photo, a cover) rather than a cut-out logo
    // "highest point in this neighbourhood" for the Landscape: 32x32 cells, and smaller levels (16, 8 .. 1) on top
    const N = 32, base = new Uint8Array(N * N);
    for (let y = 0; y < hhh; y++) for (let x = 0; x < hw; x++) { const j = (y * hw + x) * 4, v = Math.min(255, Math.ceil(0.62 * out[j + 2] + 0.38 * out[j] + 0.10 * (255 - out[j + 1])) + 2), k = Math.min(N - 1, Math.floor(y * N / hhh)) * N + Math.min(N - 1, Math.floor(x * N / hw)); if (v > base[k]) base[k] = v; }
    const levels = []; let cur = base, n = N;
    for (;;) { const wide = new Uint8Array(n * n);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let mx = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) mx = Math.max(mx, cur[((y + dy + n) % n) * n + ((x + dx + n) % n)]); wide[y * n + x] = mx; }
      levels.push({ n, data: wide }); if (n === 1) break;
      const half = n >> 1, nxt = new Uint8Array(half * half); for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) nxt[y * half + x] = Math.max(cur[2 * y * n + 2 * x], cur[2 * y * n + 2 * x + 1], cur[(2 * y + 1) * n + 2 * x], cur[(2 * y + 1) * n + 2 * x + 1]); cur = nxt; n = half; }
    pc.prep = { c, out, hw, hhh, levels };
  }
  function freePic(pc) { const gl = G && G.gl; if (gl && pc.tex) { gl.deleteTexture(pc.tex); gl.deleteTexture(pc.hm); gl.deleteTexture(pc.hx); } pc.tex = pc.hm = pc.hx = null; }
  let sweepAt = 0;
  function sweep(now) {   // give back what has not been drawn for a few seconds
    if (now - sweepAt < 2000) return; sweepAt = now;
    sims.forEach((r, cv) => { if (now - r.used > 4000) { freeSim(r); sims.delete(cv); } }); info.buffers = sims.size;
    pics.forEach(pc => { if (pc.tex && now - pc.used > 20000) freePic(pc); }); info.pictures = [...pics.values()].filter(x => x.tex).length;   // pictures are kept ready for 20 s, so a tile that is switched off and on again starts without a hitch
  }
  VJ.onFrame((now) => { if (G && (sims.size || info.pictures)) sweep(now); });

  let frameNo = 0;
  function runSim(r, pc, p, st, dt) {
    const gl = G.gl, sp = prog('sim', SIM, U_SIM); if (!sp) return;
    if (r.tag && r.tag !== pc.url) r.cyc = Math.max(r.cyc, 0.86);   // a new picture: the old maze dissolves first, then the new one grows
    r.tag = pc.url;
    // the life of one maze: rings are seeded for the first half, it stands, then it dissolves and a new one starts
    r.cyc += dt * p.speed / 34; if (r.cyc >= 1) { r.cyc -= 1; r.seedAt = 0; }
    const seeding = r.cyc < 0.50, drain = r.cyc > 0.86 ? Math.min(1, (r.cyc - 0.86) / 0.05) : 0;
    const seeds = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const rnd = () => { r.rnd = (r.rnd * 1664525 + 1013904223) >>> 0; return r.rnd / 4294967296; };
    let want = 0;
    if (seeding) { r.seedAt -= dt * p.speed; if (r.seedAt <= 0) { want = 1; r.seedAt = 0.6 + rnd() * 0.5; }
      if (r.count === null) r.count = st.steps; if (st.steps !== r.count) { r.count = st.steps; want = Math.min(2, want + 1); } }
    else r.count = st.steps;
    const asp = r.w / r.h, pw = Math.min(0.46, p.hh * Math.min(pc.w / pc.h, 9) / asp * 0.92), ph = Math.min(0.46, p.hh * 0.92);
    for (let i = 0; i < want; i++) { const far = rnd() < 0.25 * (1 - p.inside);   // most rings start inside the picture
      seeds[i * 4] = 0.5 + (rnd() * 2 - 1) * (far ? 0.47 : pw); seeds[i * 4 + 1] = 0.5 + (rnd() * 2 - 1) * (far ? 0.45 : ph); seeds[i * 4 + 2] = 3.2 * p.r; }
    r.acc = Math.min(12, r.acc + dt * 620 * p.speed); const n = Math.floor(r.acc); r.acc -= n; info.steps = n;
    gl.useProgram(sp.pr); gl.viewport(0, 0, r.w, r.h); const u = sp.u;
    gl.uniform2f(u.px, 1 / r.w, 1 / r.h); gl.uniform1f(u.F, 0.0372 + st.kick * 0.0016); gl.uniform1f(u.K, 0.0600); gl.uniform1f(u.r, p.r); gl.uniform1f(u.inside, p.inside); gl.uniform1f(u.drain, drain);
    gl.uniform1f(u.pasp, pc.w / pc.h); gl.uniform1f(u.hh, p.hh); gl.uniform1f(u.asp, asp);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pc.hm); gl.uniform1i(u.hmap, 1); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(u.S, 0);
    for (let i = 0; i < Math.max(n, r.first ? 1 : 0); i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, r.b.fbo); gl.bindTexture(gl.TEXTURE_2D, r.a.tex);
      gl.uniform1f(u.first, r.first); gl.uniform4fv(u.seed, i === 0 ? seeds : seeds.map(() => 0));
      gl.drawArrays(gl.TRIANGLES, 0, 3); const x = r.a; r.a = r.b; r.b = x; r.first = 0;
    }
  }
  function runMelt(r, p, st, dt) {
    const gl = G.gl, sp = prog('meltsim', MELT_SIM, U_MELT); if (!sp) return;
    gl.useProgram(sp.pr); gl.viewport(0, 0, r.w, r.h); const u = sp.u, I = Math.min(1, p.inten);
    gl.uniform2f(u.px, 1 / r.w, 1 / r.h); gl.uniform1f(u.t, st.t); gl.uniform1f(u.dt, G.half ? dt * p.speed : 0); gl.uniform1f(u.asp, r.w / r.h);
    gl.uniform1f(u.flow, 1.86 * I); gl.uniform1f(u.drips, p.a1 * 2); gl.uniform1f(u.push, st.kick);   // at Intensity 0 the picture simply holds still
    gl.uniform1f(u.restore, (2.4 * Math.pow(0.2, I)) * (1 + 0.22 * Math.sin(st.t * 0.17)));   // it gathers itself and lets go again, slowly
    gl.uniform1f(u.first, r.first || !G.half ? 1 : 0); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(u.S, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.b.fbo); gl.bindTexture(gl.TEXTURE_2D, r.a.tex); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const x = r.a; r.a = r.b; r.b = x; r.first = 0;
  }
  function draw(mode, cv, st, pc, p) {
    if (!initGL()) return false;
    const gl = G.gl; if (gl.isContextLost()) return true;   // the graphics card is restarting: keep the last picture
    const w = cv.width, h = cv.height;
    if (!pc.tex) upload(pc); pc.used = p.now;
    if (G.cv.width !== w || G.cv.height !== h) { G.cv.width = w; G.cv.height = h; }
    warm(); const pg = prog(mode, HEAD + FRAG[mode], U_MAIN); if (pg === null) return false;
    if (!pg || (mode === 'rings' && !prog('sim', SIM, U_SIM)) || (mode === 'melt' && !prog('meltsim', MELT_SIM, U_MELT))) return true;   // still being built: keep what is on the tile for these few frames
    let r = null;
    if (mode === 'rings') { r = simFor(cv, w / h, p.now, mode); runSim(r, pc, p, st, p.dt); }
    else if (mode === 'melt') { r = simFor(cv, w / h, p.now, mode); runMelt(r, p, st, p.dt); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.useProgram(pg.pr); const u = pg.u;
    gl.uniform2f(u.res, w, h); gl.uniform1f(u.t, st.t); gl.uniform1f(u.kick, st.kick); gl.uniform1f(u.bass, st.bass); gl.uniform1f(u.inten, p.inten); gl.uniform1f(u.wash, p.wash);
    gl.uniform1f(u.sp, st.sx); gl.uniform1f(u.frame, (frameNo = (frameNo + 1) % 1024)); gl.uniform1f(u.pasp, pc.w / pc.h); gl.uniform1f(u.hh, p.hh); gl.uniform1f(u.opaque, pc.opaque);
    gl.uniform1f(u.a1, p.a1); gl.uniform1f(u.a2, p.a2); gl.uniform1f(u.moon, p.moon || 0); gl.uniform1f(u.texH, pc.texH); 
    gl.uniform3fv(u.pal, p.pal); gl.uniform3fv(u.bgc, p.bg); gl.uniform3fv(u.accent, p.accent);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pc.tex); gl.uniform1i(u.pic, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pc.hm); gl.uniform1i(u.hmap, 1);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, pc.hx); gl.uniform1i(u.hmaxT, 3);
    if (r) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, r.a.tex); gl.uniform1i(u.sim, 2); gl.uniform2f(u.simSz, r.w, r.h); }
    gl.activeTexture(gl.TEXTURE0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const g = cv.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(G.cv, 0, 0); g.globalCompositeOperation = 'source-over';
    return true;
  }

  /* ------------------------------------------------------------ motion (per tile), all by the clock */
  const states = new WeakMap();
  function stateOf(cv) { let s = states.get(cv); if (!s) { s = { t: 20, last: 0, kick: 0, bass: 0, count: null, sx: 0, vx: 0, tx: 0, steps: 0, pic: null }; states.set(cv, s); } return s; }
  function step(clip, st, now) {
    const dt = Math.min(0.1, st.last ? Math.max(0, (now - st.last) / 1000) : 0.016); st.last = now;
    const react = num(clip.beat, 0.6), audioOn = VJ.feature('audio');
    const ease = (tau) => 1 - Math.exp(-dt / tau);
    st.bass += ((audioOn ? Math.min(1, (A.bass || 0) * react) : 0) - st.bass) * ease(0.12);
    const kt = Math.min(1.5, (B.pulse || 0) * react * 1.4);
    st.kick += (kt - st.kick) * ease(kt > st.kick ? 0.045 : 0.16);   // rises over a few frames, fades gently: a swell, never a flash
    st.t += dt * num(clip.speed, 1) * (1 + st.bass * 0.35);
    if (st.count === null) st.count = B.count;
    if (B.count !== st.count) { st.count = B.count; if (react > 0) { st.steps++; st.tx += react; } }   // a real beat: one eased push
    const T = Math.min(1, Math.max(0.3, 60 / Math.max(40, VJ.S.bpm || 120))), zeta = 0.85, om = 7 / T;
    for (let left = dt; left > 1e-5;) { const hstep = Math.min(left, 0.004); left -= hstep; st.vx += (om * om * (st.tx - st.sx) - 2 * zeta * om * st.vx) * hstep; st.sx += st.vx * hstep; }
    return dt;
  }

  /* ------------------------------------------------------------ the source */
  const outSize = () => { try { if (typeof comp !== 'undefined' && comp && comp.width) return [comp.width, comp.height]; } catch (e) {} return [1280, 720]; };
  const makeClip = (props) => Object.assign({ kind: KIND, name: 'Picture modes', url: DEFAULT_URL, picName: DEFAULT_NAME, mode: 'melt', speed: 1, intensity: 0.5, beat: 0.6, size: 0.8, wash: 0, bg: 'black',
    drips: 0.5, thick: 0.2, inside: 0.85, gap: 0.45, twist: 0.5, tilt: 0.62, relief: 0.5, hills: 0.55, cam: 0.4, moon: true, moonSize: 0.5, loop: true, fit: 'stretch' }, props || {});
  const lum3 = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  function message(cv, text) { const g = cv.getContext('2d'), w = cv.width, h = cv.height; g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#ff3d9a'; g.font = 'bold ' + Math.round(h / 24) + 'px Segoe UI'; g.textAlign = 'center'; g.fillText(text, w / 2, h / 2); }
  function tick(clip, cv, now) {
    const [w, h] = outSize(); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }   // always drawn at the real output size
    const st = stateOf(cv), dt = step(clip, st, now);
    const want = picFor(clip.url || DEFAULT_URL);
    if (st.pic && pics.get(st.pic.url) !== st.pic) st.pic = null;   // its picture was dropped from the small cache while this tile was off: start again from the cache
    if (want.state === 'ok') st.pic = want;                       // a new picture takes over only once it has loaded: no black flash
    const pc = st.pic; st.missing = want.state === 'bad';
    if (!pc) { if (want.state === 'bad') message(cv, 'Picture not found. Choose it again in the Picture tab.'); return; }
    const mode = FRAG[clip.mode] ? clip.mode : 'melt', asp = w / h, pasp = pc.w / pc.h, pal = pc.pal;
    const size = Math.min(2.5, Math.max(0.2, num(clip.size, 0.8)));
    let bg = [0, 0, 0]; if (clip.bg === 'dark') { const c = pal.rgb[0], k = Math.min(1, 0.10 / Math.max(lum3(c), 0.02)); bg = c.map(x => x * k); } else if (clip.bg === 'light') bg = pal.rgb[4];
    const AB = { melt: [clip.drips, 0], rings: [0, 0], mirror: [clip.gap, clip.twist], planet: [clip.tilt, clip.relief], land: [clip.hills, clip.cam] }[mode];
    const ok = draw(mode, cv, st, pc, { now, dt, speed: Math.max(0, num(clip.speed, 1)), inten: Math.max(0, num(clip.intensity, 0.5)), wash: clamp01(num(clip.wash, 0)),
      hh: 0.5 * size * Math.min(1, asp / pasp), a1: clamp01(num(AB[0], 0.5)), a2: clamp01(num(AB[1], 0.5)), r: 1 + 1.6 * clamp01(num(clip.thick, 0.2)), inside: clamp01(num(clip.inside, 0.85)),
      moon: mode === 'land' && clip.moon !== false ? 0.55 + 0.9 * clamp01(num(clip.moonSize, 0.5)) : 0, pal: pal.rgb.flat(), accent: pal.rgb[pal.acc], bg });
    if (!ok) message(cv, 'Picture modes needs WebGL2, which is not available');
  }
  VJ.registerSource(KIND, {
    label: 'Picture modes',
    create() { warm(); picFor(DEFAULT_URL); const c = document.createElement('canvas'); const [w, h] = outSize(); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); return c; },
    tick
  });
  // five boxes in a row of their own at the top of the Library, one per mode (the mode can still be changed in the Picture tab)
  const SHORT = { melt: 'Melt', rings: 'Rings', mirror: 'Infinity mirror', planet: 'Planet', land: 'Landscape' };
  MODE_IDS.forEach(id => VJ.registerSourceType({ label: 'Picture: ' + SHORT[id], short: SHORT[id], group: 'Picture modes', groupHint: 'your logo or any picture as live visuals · click one to switch it on · its controls are in the PICTURE tab (in the row of tabs)', create: () => makeClip({ mode: id, name: 'Picture: ' + SHORT[id] }) }));

  /* ------------------------------------------------------------ Picture tab */
  const tabOpen = () => { const b = document.querySelector('#tabs button.on, #tabs button.active'); return !!b && b.dataset.tab === 'pic'; };
  function selClip() { const s = VJ.S.sel; return s && s.type === 'clip' && VJ.S.layers[s.l] ? VJ.S.layers[s.l].clips[s.c] : null; }
  const kal = (clip) => (clip.chain || []).find(e => e.id === 'kaleido');   // the app's own kaleidoscope effect on this clip, if any
  VJ.registerTab('pic', 'Picture', (body) => {
    const clip = selClip();
    if (!clip || clip.kind !== KIND) { body.appendChild(el('div', 'empty', 'Click a Picture modes tile in the grid to change it. Add one from the Library: the PICTURE MODES row (Melt, Rings, Infinity mirror, Planet, Landscape). It starts with the SUBASHTON logo; any picture can be dropped in.')); return; }
    const w = el('div', 'gen-tab'), pct = (v) => Math.round(v * 100) + '%', pc = picFor(clip.url || DEFAULT_URL);
    const r = el('div', 'ctlrow sel'), b = el('button', null, 'Choose picture…'), nm = el('span', 'fx-who', ' ' + (clip.picName || 'picture') + (pc.state === 'bad' ? ' (not found: choose it again)' : ''));
    b.onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/png,image/jpeg,image/webp';
      i.onchange = () => { const f = i.files[0]; if (f) { clip.url = VJ.fileUrl(f); clip.picName = f.name.replace(/\.[^.]+$/, ''); VJ.changed(); VJ.renderTab(); } }; i.click(); };
    const wrap = el('div'); wrap.append(b, nm); r.append(el('label', null, 'Picture'), wrap); w.appendChild(r);
    if (clip.url && clip.url !== DEFAULT_URL) { const r2 = el('div', 'ctlrow sel'), b2 = el('button', null, 'Use the SUBASHTON logo'); b2.onclick = () => { clip.url = DEFAULT_URL; clip.picName = DEFAULT_NAME; VJ.changed(); VJ.renderTab(); }; r2.append(el('label', null, ''), b2); w.appendChild(r2); }
    const sw = el('div', 'ctlrow sel'), row = el('div'); row.className = 'pic-swatches'; row.style.cssText = 'display:flex;gap:4px;align-items:center';
    if (pc.pal) pc.pal.hex.forEach(hx => { const s = el('span'); s.style.cssText = 'display:inline-block;width:30px;height:20px;border:1px solid var(--line);background:' + hx; s.title = hx; row.appendChild(s); });
    else row.appendChild(el('span', 'fx-who', pc.state === 'bad' ? 'no picture' : 'reading the picture…'));
    sw.append(el('label', null, 'Its five colours'), row); w.appendChild(sw);
    VJ.selectRow(w, 'Mode', MODES, () => (FRAG[clip.mode] ? clip.mode : 'melt'), v => { clip.mode = v; if (/^Picture: /.test(clip.name || '')) { clip.name = 'Picture: ' + SHORT[v]; VJ.buildGrid(); } VJ.renderTab(); });   // the tile's name follows the mode unless he renamed it
    VJ.slider(w, 'Speed', 0, 3, 0.05, () => num(clip.speed, 1), v => { clip.speed = v; }, v => v.toFixed(2) + '×');
    VJ.slider(w, 'Intensity', 0, 1, 0.01, () => num(clip.intensity, 0.5), v => { clip.intensity = v; }, pct);
    VJ.slider(w, 'Follows beat', 0, 1, 0.01, () => num(clip.beat, 0.6), v => { clip.beat = v; }, pct);
    const m = clip.mode;
    if (m !== 'land') VJ.slider(w, 'Picture size', 0.2, 2.5, 0.01, () => num(clip.size, 0.8), v => { clip.size = v; }, pct);
    VJ.slider(w, 'Colours (own ↔ five-colour wash)', 0, 1, 0.01, () => num(clip.wash, 0), v => { clip.wash = v; }, pct);
    if (m === 'melt' || m === 'rings' || m === 'mirror') VJ.selectRow(w, 'Background', BGS, () => clip.bg || 'black', v => { clip.bg = v; });
    if (m === 'melt') VJ.slider(w, 'Drips', 0, 1, 0.01, () => num(clip.drips, 0.5), v => { clip.drips = v; }, pct);
    if (m === 'rings') { VJ.slider(w, 'Line thickness', 0, 1, 0.01, () => num(clip.thick, 0.2), v => { clip.thick = v; }, pct);
      VJ.slider(w, 'Stay inside the picture', 0, 1, 0.01, () => num(clip.inside, 0.85), v => { clip.inside = v; }, pct); }
    if (m === 'mirror') { VJ.slider(w, 'Gap between copies', 0, 1, 0.01, () => num(clip.gap, 0.45), v => { clip.gap = v; }, pct);
      VJ.slider(w, 'Twist', 0, 1, 0.01, () => num(clip.twist, 0.5), v => { clip.twist = v; }, v => Math.round((v - 0.5) * 200) + '%'); }
    if (m === 'planet') { VJ.slider(w, 'Tilt', 0, 1, 0.01, () => num(clip.tilt, 0.62), v => { clip.tilt = v; }, v => Math.round((v - 0.5) * 75) + '°');
      VJ.slider(w, 'Relief', 0, 1, 0.01, () => num(clip.relief, 0.5), v => { clip.relief = v; }, pct); }
    if (m === 'land') { VJ.slider(w, 'Hill height', 0, 1, 0.01, () => num(clip.hills, 0.55), v => { clip.hills = v; }, pct);
      VJ.slider(w, 'Camera height', 0, 1, 0.01, () => num(clip.cam, 0.4), v => { clip.cam = v; }, pct);
      VJ.check(w, 'Picture as the moon', () => clip.moon !== false, v => { clip.moon = v; VJ.renderTab(); });
      if (clip.moon !== false) VJ.slider(w, 'Moon size', 0, 1, 0.01, () => num(clip.moonSize, 0.5), v => { clip.moonSize = v; }, pct); }
    // kaleidoscope: the app's own effect, put on this tile. Its state is read from the tile's effect list, nothing is stored twice.
    VJ.check(w, 'Kaleidoscope on top', () => { const k = kal(clip); return !!k && k.on !== false; }, v => { let k = kal(clip);
      if (v) { if (k) k.on = true; else { clip.chain = clip.chain || []; clip.chain.push({ id: 'kaleido', on: true, p: { seg: 6, spin: 6 } }); } } else if (k) clip.chain.splice(clip.chain.indexOf(k), 1); VJ.renderTab(); });
    const k = kal(clip);
    if (k && k.on !== false) { k.p = k.p || {}; VJ.slider(w, 'Kaleidoscope segments', 2, 16, 1, () => num(k.p.seg, 6), v => { k.p.seg = v; }, v => v);
      if (!VJ.feature('fx')) w.appendChild(el('div', 'hint', 'Effects are switched off in Features, so the kaleidoscope will not show until they are switched on.')); }
    const HINT = { melt: 'Melt: at Intensity 0 the picture holds still; a little makes it breathe, more makes it run and drip.', rings: 'Rings: a new ring starts on every beat (or about once a second in silence), they grow and merge into a maze, which dissolves and starts again.',
      mirror: 'Infinity mirror: each beat pushes one step deeper. A photo or cover sits inside itself; a cut-out logo stays clean in the middle with its copies coming toward you.', planet: 'Planet: the picture sits on the globe six times, so one is always in view.', land: 'Landscape: bright parts of the picture are the hills. With "Picture as the moon" on, the picture also hangs in the sky and the light comes from it.' };
    w.appendChild(el('div', 'hint', HINT[m] || ''));
    body.appendChild(w);
  });

  // test helper: what one frame costs on the graphics card (draws it n times, then waits for the card to finish)
  function bench(mode, props, n) {
    if (!initGL()) return -1;
    const cv = document.createElement('canvas'), [w, h] = outSize(); cv.width = w; cv.height = h;
    const clip = makeClip(Object.assign({ mode }, props || {})), gl = G.gl, px = new Uint8Array(4); let t = performance.now();
    tick(clip, cv, t); if (!stateOf(cv).pic) return -2;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now(); for (let i = 0; i < n; i++) { t += 16.67; tick(clip, cv, t); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const ms = (performance.now() - t0) / n;
    const r = sims.get(cv); if (r) { freeSim(r); sims.delete(cv); info.buffers = sims.size; }
    return ms;
  }
  // a project that already has a Picture modes tile: get everything ready a moment after the app starts
  setTimeout(() => { try { let any = false; VJ.S.layers.forEach(L => (L.decks || [L.clips]).forEach(d => (d || []).forEach(c => { if (c && c.kind === KIND) { any = true; picFor(c.url || DEFAULT_URL); } }))); if (any) warm(); } catch (e) {} }, 2500);   // its pictures are read and prepared now too
  VJ.picmodes = { info, bench, KIND, MODES: MODE_IDS, DEFAULT_URL, makeClip,
    palette: (url) => { const pc = picFor(url || DEFAULT_URL); return pc.pal ? { hex: pc.pal.hex.slice(), accent: pc.pal.acc, state: pc.state } : { hex: null, state: pc.state }; },
    stateOf: (clip) => { const m = VJ.mediaOf(clip); return m ? states.get(m) : null; },
    _pics: () => [...pics.values()].map(p => ({ picture: p.url.slice(0, 28), onCard: !!p.tex, msSinceDrawn: Math.round(performance.now() - p.used) })),   // test helper: what is held, and how long since it was drawn
    _setCyc: (clip, v) => { const m = VJ.mediaOf(clip), r = m && sims.get(m); if (r) r.cyc = v; },   // test helper: jump to a point in the life of the Rings maze
    simOf: (clip) => { const m = VJ.mediaOf(clip), r = m && sims.get(m); return r ? { cyc: r.cyc, w: r.w, h: r.h } : null; } };
})();
