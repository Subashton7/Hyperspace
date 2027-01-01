// GEOGRAPHY map: the one map every screen uses. Plain canvas, no outside code but vendor.js. One global: GeoMap.
//
//   const m = GeoMap.create(el, { globe:false, onTap(lon, lat), onMove(view), labels:false, view:{lon,lat,zoom}, base:{...} })
//     el gets the class "gmap" and must have a size. Several maps on one page are fine, they share only read-only shapes.
//     The modern world (data/world.js) loads by itself.
//   ZOOM = magnification. 1 = the whole world fits, N shows about 360/N degrees across. Europe 6, one country 15-30, a city region 100.
//   m.setView({ lon, lat, zoom, ms })   m.fit([[w,s],[e,n]], ms)   m.getView() -> { lon, lat, zoom, globe }
//   m.pad({ top, right, bottom, left }) CSS pixels covered by panels. Later fit() and setView() centre in the free part. Does not move the map
//   m.setGlobe(on)   m.spin(degreesPerSecond | 0)   m.zoomBy(factor, ms)
//   m.layer('borders', { topo, object:'p', style(p), fade:400, modern:false|'faint'|true, quick } | null)   change = cross-fade
//       quick:true while a slider is being dragged: painted small and rough at once, sharp as soon as the changes stop
//       style(p) -> { fill, alpha, line, width, dash } ; leave it out for GeoMap.stateStyle (one colour per state, dashes when vague)
//   m.base({ countries, states, lakes, grid })  which parts of today's map are drawn (true/false; states = the lines and names of the US states, off unless asked). disputed:false leaves the dashed disputed borders out
//   m.labels(on)                        state names (of the borders layer, else today's countries) and marker names. Off while guessing
//   m.pin(id, { lon, lat, kind, label } | null)                         kinds: guess, answer, a, b, step, anything else = plain
//   m.markers(id, [{ lon, lat, kind, label, n, data }] | null, onTap(marker, group))
//       kinds: i / info (badge), place, lit, due, step (number n), anything else = dot. Crowded ones become a counted cluster that
//       zooms in when tapped; group = every marker stacked on one spot when zooming cannot part them
//   m.line(id, [[lon,lat],...] | null, { arc, label, name, color, alpha, width, dash, fill, part:0..1 })   label = pill in the middle, name = small text on the line
//   m.scale(on)                         a small ruler in miles or feet, bottom left
//   Zoom 700 to 2200: today's coasts and borders fade into plain squared paper, they are too rough for a city plan. Up to 60000 = a few streets.
//   The globe hands over to the flat map by itself near zoom 330.
//   m.glow({ 'c:EGY': 0..1, 's:US-CO': 0..1 } | null)
//   m.antique(map from antique/index | null, opacity) -> false when that map has no fit points (show it beside the map instead)
//       m.antiqueReady -> Promise of [[w,s],[e,n]] once the picture is in place (null = picture missing)
//   m.at(lon, lat) -> { country:{ key, id, name } | null, state, historic:[{ name, w, from, to, v, own }], disputed:{ name, note } | null }
//       own = our own sketch, not from the border source. disputed = data/disputed.js, for a tap on or near a border that is drawn now.
//       Those borders are dashed wherever today's countries are drawn; over old borders only with base({ disputed: year }): the ones open in that year
//   m.resize()  m.destroy()  m.stats() -> recent frame times  m.refresh() after a theme change  m.settled() -> Promise
//
// MAP STYLES: one choice for every map on the page, also for maps made later. Nothing chosen = 'classic', today's green, drawn exactly as before.
//   GeoMap.STYLES = [{ id, name, about, kind: 'vector' | 'picture', dark, preview: 'hd/<id>.webp' (small picture, for GEO.asset), size: bytes on
//                      this device (0 for vector styles and for pictures that are not here), ready() -> can it be drawn right now }]
//       classic, atlas (vector: only other colours) ; satellite, terrain, night (picture: photographs under the borders)
//   GeoMap.style(id) -> Promise of the id really shown ('classic' when that style cannot be shown here) ; GeoMap.style() -> the id chosen
//       The engine reads set.mapStyle from GEO.store by itself, at the start and whenever it changes, so the page only stores the choice.
//       After every change: GEO.emit('mapstyle', { id: shown, asked }).
//   GeoMap.styles() -> Promise of STYLES once the sizes are known ; GeoMap.palette() / m.palette() -> { id, asked, kind, dark, land, sea,
//       line, text, ... } the colours in use, so the page can match ; GeoMap.maps() -> the live maps (for checks)
//   GeoMap.PINS = ['drop', 'dot', 'cross', 'flag', 'diamond']: shapes of the guess pin, chosen with the CSS variable --gm-pin-shape on or
//       above the map ('drop' = as always). --gm-font-scale (1 to 1.3) makes the names on the map larger. Call m.refresh() after a change.
//   GeoMap.keeper (phone app only, set by renderer/phone-geography.js): info(id) -> { bytes, files, kept, share, busy, top } | null,
//       keep(id, onProgress(0..1)) -> Promise<boolean>, drop(id). Keeping a picture map on the phone is always the person's own choice.
//   Colours of a style: map.css, .gmap[data-gmap-style=<id>] { --gm-... }. The engine sets data-gmap-style on every map.
//   Pictures: data/hd/<style>/<level>/<col>-<row>.webp, 512 px tiles of the whole flat map in OUR projection (level L = 640 * 2^L px wide),
//       listed in data/hd/index.js (made by scripts/geography/hd/make-index.js; baked by scripts/geography/hd/bake.py). The flat map draws
//       them with drawImage into the same buffers as before; the globe stretches them over a ball in one hidden WebGL canvas shared by
//       all maps and copies the result under the borders. A tile that is missing or still on its way = the level above, stretched; past
//       the deepest level the deepest is stretched. Old empires are filled see-through over a photograph (--gm-fill-alpha).
//   Falls back to classic, without an error: no data/hd/index.js or no whole-world tiles (a build without pictures, the phone with the
//       laptop off and nothing kept), LITE looks (body.lite). No WebGL with a graphics chip (LITE mode, safe drawing, some old phones):
//       the flat map keeps its pictures, the globe is the green one. A level whose pictures do not come is left alone for a minute.
//
// How it stays fast: the picture is painted in small slices into a buffer a third larger than the screen. Panning and pinching only move
// that buffer (with a small whole-world picture underneath for the edges); a sharp one is painted when the hand rests. The globe is
// painted directly while it turns, with coarse shapes, and finely when still.
(() => {
  const D = Math.PI / 180, LON0 = 11.5, U = 1000; // the flat map is cut at 168.5 W, through the Bering Strait, so no country is torn
  const TOL = [1, 0.5, 0.22, 0.09, 0.03, 0];           // levels of detail: how far a coast may be off, in degrees. Boxes are measured at level 1
  const M = () => window.GeoMath, G = () => window.GEO;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), now = () => performance.now();
  const wrap = (d) => ((d + 180) % 360 + 360) % 360 - 180;

  // ---------- Equal Earth projection (Savric, Patterson, Jenny 2018) ----------
  const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, RT3 = Math.sqrt(3) / 2;
  function projX(rel, lat) { const l = Math.asin(RT3 * Math.sin(lat * D)), q = l * l, s = q * q * q; return U * rel * D * Math.cos(l) / (RT3 * (A1 + 3 * A2 * q + s * (7 * A3 + 9 * A4 * q))); }
  function projY(lat) { const l = Math.asin(RT3 * Math.sin(lat * D)), q = l * l, s = q * q * q; return -U * l * (A1 + A2 * q + s * (A3 + A4 * q)); }
  const project = (lon, lat) => [projX(wrap(lon - LON0), lat), projY(lat)];
  function unproject(x, y) {
    y = -y / U; let l = y;
    for (let i = 0; i < 12; i++) { const q = l * l, s = q * q * q, d = (l * (A1 + A2 * q + s * (A3 + A4 * q)) - y) / (A1 + 3 * A2 * q + s * (7 * A3 + 9 * A4 * q)); l -= d; if (Math.abs(d) < 1e-10) break; }
    const sl = Math.sin(l) / RT3; if (Math.abs(sl) > 1) return null;
    const q = l * l, s = q * q * q, rel = RT3 * (x / U) * (A1 + 3 * A2 * q + s * (7 * A3 + 9 * A4 * q)) / Math.cos(l) / D;
    return Math.abs(rel) > 180.0001 ? null : [wrap(rel + LON0), Math.asin(sl) / D];
  }
  const WX = projX(180, 0), WY = -projY(90); // half the width and height of the flat world

  // ---------- shapes, shared by all maps ----------
  // Douglas-Peucker on a flat [x, y, ...] list; ends are kept, so neighbours that share an arc never part
  function thin(a, tol) {
    const n = a.length / 2; if (n < 3 || !tol) return a;
    const keep = new Uint8Array(n), stack = [0, n - 1], c = Math.max(0.15, Math.cos(a[1 + 2 * (n >> 1)] * D)), t2 = tol * tol; keep[0] = keep[n - 1] = 1;
    while (stack.length) {
      const j = stack.pop(), i = stack.pop(); if (j - i < 2) continue;
      const x = a[2 * i] * c, y = a[2 * i + 1], dx = a[2 * j] * c - x, dy = a[2 * j + 1] - y, len = dx * dx + dy * dy;
      let best = -1, at = 0;
      for (let k = i + 1; k < j; k++) {
        let ex = a[2 * k] * c - x, ey = a[2 * k + 1] - y;
        if (len > 0) { const t = clamp((ex * dx + ey * dy) / len, 0, 1); ex -= t * dx; ey -= t * dy; }
        const d = ex * ex + ey * ey; if (d > best) { best = d; at = k; }
      }
      if (best > t2) { keep[at] = 1; stack.push(i, at, at, j); }
    }
    let m = 0; for (let i = 0; i < n; i++) m += keep[i];
    const out = new Float32Array(m * 2); for (let i = 0, k = 0; i < n; i++) if (keep[i]) { out[k++] = a[2 * i]; out[k++] = a[2 * i + 1]; }
    return out;
  }
  const boxOf = (lists) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const v of lists) for (let i = 0; i < v.length; i += 2) { const x = v[i], y = v[i + 1]; if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } return [a, b, c, d]; };
  // straight edges longer than 4 degrees get points in between, so they bend with the map
  function eachEdge(x1, y1, x2, y2, add) { const n = Math.ceil(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) / 4); for (let i = 1; i <= n; i++) add(x1 + (x2 - x1) * i / n, y1 + (y2 - y1) * i / n); if (!n) add(x2, y2); }
  function flatRings(a) { // one closed lon/lat ring -> rings on the flat map, cut at the map edge
    const n = a.length / 2, r = new Array(n); let x = wrap(a[0] - LON0), lo = x, hi = x; r[0] = [x, a[1]];
    for (let i = 1; i < n; i++) { x += wrap(a[2 * i] - a[2 * i - 2]); if (x < lo) lo = x; if (x > hi) hi = x; r[i] = [x, a[2 * i + 1]]; }
    const turn = x - r[0][0];
    if (Math.abs(turn) > 180) { const pole = a[1] < 0 ? -90 : 90; r.push([x, pole], [r[0][0], pole]); r.push(r[0]); }
    const out = [];
    for (const k of [-360, 0, 360]) {
      if (hi + k <= -180 || lo + k >= 180) continue;
      let p = r.map((q) => [q[0] + k, q[1]]);
      for (const s of [-1, 1]) { // clip against the left, then the right edge of the map
        const edge = 180 * s; if (s < 0 ? lo + k >= -180 : hi + k <= 180) continue;
        const q = []; let b = p[p.length - 1], bi = b[0] * s <= 180;
        for (const c of p) { const ci = c[0] * s <= 180; if (ci !== bi) q.push([edge, b[1] + (c[1] - b[1]) * (edge - b[0]) / (c[0] - b[0])]); if (ci) q.push(c); b = c; bi = ci; }
        p = q;
      }
      if (p.length < 3) continue;
      const v = []; let b = p[p.length - 1];
      for (const c of p) { eachEdge(b[0], b[1], c[0], c[1], (lon, lat) => v.push(projX(lon, lat), projY(lat))); b = c; }
      out.push(a.constructor.from(v));
    }
    return out;
  }
  function flatLines(a) { // one open lon/lat line -> pieces on the flat map
    const out = []; let x = wrap(a[0] - LON0), y = a[1], v = [projX(x, y), projY(y)];
    const add = (lon, lat) => v.push(projX(lon, lat), projY(lat)), end = () => { if (v.length > 2) out.push(a.constructor.from(v)); };
    for (let i = 2; i < a.length; i += 2) {
      const x2 = wrap(a[i] - LON0), y2 = a[i + 1];
      if (Math.abs(x2 - x) > 180) { const s = x > 0 ? 180 : -180, t = (s - x) / (x2 + 2 * s - x || 1), ym = y + (y2 - y) * clamp(t, 0, 1); eachEdge(x, y, s, ym, add); end(); v = [projX(-s, ym), projY(ym)]; eachEdge(-s, ym, x2, y2, add); } else eachEdge(x, y, x2, y2, add);
      x = x2; y = y2;
    }
    end(); return out;
  }
  function vecs(a) { // lon/lat line or ring -> points on the unit ball
    const v = [], add = (lon, lat) => { const c = Math.cos(lat * D); v.push(c * Math.cos(lon * D), c * Math.sin(lon * D), Math.sin(lat * D)); };
    add(a[0], a[1]); for (let i = 2; i < a.length; i += 2) { const d = a[i] - a[i - 2]; eachEdge(a[i - 2], a[i - 1], a[i - 2] + (Math.abs(d) > 180 ? wrap(d) : d), a[i + 1], add); }
    return Float32Array.from(v);
  }
  function capOf(lists) { // a circle on the ball that holds everything: [x, y, z, radius]
    let x = 0, y = 0, z = 0, far = 1; for (const v of lists) for (let i = 0; i < v.length; i += 3) { x += v[i]; y += v[i + 1]; z += v[i + 2]; }
    const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    for (const v of lists) for (let i = 0; i < v.length; i += 3) far = Math.min(far, v[i] * x + v[i + 1] * y + v[i + 2] * z);
    return [x, y, z, Math.acos(clamp(far, -1, 1)) + 0.006];
  }
  class Topo {
    constructor(topo, seam) {
      this.topo = topo; this.arcs = M().arcsOf(topo); this.thin = TOL.map(() => []); this.f = TOL.map(() => []); this.v = TOL.map(() => []); this.box = []; this.cap = []; this.layers = {};
      this.seam = new Set(seam || []);
      this.arcs.forEach((a, i) => { let cut = true; for (let k = 0; cut && k < a.length; k += 2) cut = Math.abs(a[k]) > 179.9999 || a[k + 1] < -89.99; if (cut && a.length) this.seam.add(i); });
    }
    ll(i, l) { return this.thin[l][i] || (this.thin[l][i] = thin(this.arcs[i], TOL[l])); }
    flat(i, l) { return this.f[l][i] || (this.f[l][i] = flatLines(this.ll(i, l))); }
    vec(i, l) { return this.v[l][i] || (this.v[l][i] = vecs(this.ll(i, l))); }
    flatBox(i) { return this.box[i] || (this.box[i] = boxOf(this.flat(i, 1))); }
    vecCap(i) { return this.cap[i] || (this.cap[i] = capOf([this.vec(i, 1)])); }
    ring(ids, l) {
      if (ids.length === 1 && ids[0] >= 0) return this.ll(ids[0], l);
      const parts = ids.map((i) => this.ll(i < 0 ? ~i : i, l)); let n = 2; for (const p of parts) n += p.length - 2;
      const out = new Float32Array(n); let k = 0;
      parts.forEach((p, j) => { const m = p.length / 2, rev = ids[j] < 0; for (let i = j ? 1 : 0; i < m; i++) { const q = rev ? m - 1 - i : i; out[k++] = p[2 * q]; out[k++] = p[2 * q + 1]; } });
      return out;
    }
  }
  class Layer { // one object of a topology
    constructor(T, name, split) {
      this.T = T; this.feats = []; this.users = new Map();
      const obj = T.topo.objects[name];
      for (const g of obj ? obj.geometries || [obj] : []) {
        const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : []; if (!polys.length) continue;
        for (const ps of split ? polys.map((p) => [p]) : [polys]) this.feats.push({ i: this.feats.length, id: g.id, p: g.properties || {}, polys: ps, f: [], v: [] });
        const f = this.feats.length - 1;
        for (const p of polys) for (const r of p) for (const a of r) { const k = a < 0 ? ~a : a, u = this.users.get(k); if (!u) this.users.set(k, [f]); else if (u[u.length - 1] !== f) u.push(f); }
      }
    }
    flat(f, l) { return f.f[l] || (f.f[l] = f.polys.flatMap((p) => p.flatMap((r) => { const a = this.T.ring(r, l); return a.length < 8 ? [] : flatRings(a); }))); }
    vec(f, l) { return f.v[l] || (f.v[l] = f.polys.flatMap((p) => p.flatMap((r) => { const a = this.T.ring(r, l); if (a.length < 8) return []; const v = vecs(a), c = capOf([v]); v.cap = c; return [v]; }))); }
    box(f) { return f.box || (f.box = boxOf(this.any(f, 'flat'))); }
    cap(f) { return f.cap || (f.cap = capOf(this.any(f, 'vec'))); }
    any(f, kind) { for (let l = 1; l < TOL.length; l++) { const r = this[kind](f, l); if (r.length) return r; } return []; } // an islet vanishes at the coarse level: use the first that shows it
    arcs(test) { const out = []; for (const [i, u] of this.users) if (!this.T.seam.has(i) && test(u)) out.push(i); return out; }
  }
  const topos = new WeakMap(), recent = []; // the last few border years stay ready, older ones can be forgotten
  function layerOf(topo, name, split, seam, stay) {
    let T = topos.get(topo); if (!T) topos.set(topo, (T = new Topo(topo, seam)));
    if (!stay) { const i = recent.indexOf(topo); if (i >= 0) recent.splice(i, 1); recent.push(topo); if (recent.length > 8) topos.delete(recent.shift()); }
    const key = name + (split ? '/' : ''); return T.layers[key] || (T.layers[key] = new Layer(T, name, split));
  }
  let gridT = null;
  function grid() {
    if (gridT) return gridT; const arcs = [];
    for (let x = -180; x < 180; x += 30) { const a = []; for (let y = -90; y <= 90; y += 3) a.push([x + 0.0001, y]); arcs.push(a); }
    for (let y = -60; y <= 60; y += 30) { const a = []; for (let x = -180; x <= 180; x += 4) a.push([x, y]); arcs.push(a); }
    return (gridT = new Topo({ arcs, objects: {} }));
  }
  const EDGE = (() => { const v = []; for (let y = -90; y <= 90; y += 3) v.push(projX(-180, y), projY(y)); for (let y = 90; y >= -90; y -= 3) v.push(projX(180, y), projY(y)); return Float32Array.from(v); })();

  // ---------- one colour per state, the same in every year ----------
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 15; return (Math.imul(h, 2246822507) ^ (h >>> 13)) >>> 0; }
  const HUES = [28, 264, 338, 46, 2, 296, 60, 222, 318, 246, 16, 176]; // no plain greens (land nobody is recorded for), few blues (they read as water)
  function stateColor(p, l = 40) { const h = hash(String(p.w || p.n || '')), u = HUES[h % 12] + ((h >>> 8) % 3 - 1) * 8, dark = u > 215 && u < 290 ? 8 : u > 40 && u < 170 ? -3 : 0; return `hsl(${u} ${34 + (h >>> 12) % 3 * 7}% ${l + dark + ((h >>> 16) % 3 - 1) * 5}%)`; } // blues look darker than they are, yellows and greens lighter
  function stateStyle(p) { const v = p.v || 3; return { fill: stateColor(p), alpha: v === 1 ? 0.55 : v === 2 ? 0.8 : 0.88, v }; }

  // ---------- painting ----------
  // P = where things land: flat { k, tx, ty } or globe { R, cx, cy, r, u, f } ; plus w, h, dpr, lv (level), gap (pixels that may be skipped)
  const levelFor = (pxPerDeg, slack) => { for (let l = 0; l < TOL.length; l++) if (TOL[l] * pxPerDeg < slack) return l; return TOL.length - 1; };
  function flatP(v, w, h, dpr, slack) { return { flat: true, k: v.k, tx: w / 2 - v.cx * v.k, ty: h / 2 - v.cy * v.k, w, h, dpr, lv: levelFor(v.k * U * D, slack), gap: 0.35 * dpr, b: [v.cx - w / 2 / v.k, v.cy - h / 2 / v.k, v.cx + w / 2 / v.k, v.cy + h / 2 / v.k] }; }
  function globeP(v, w, h, dpr, slack, s = 1) {
    const l = v.lon * D, p = v.lat * D, R = v.k * U * s, cx = w / 2 + v.ox * s, cy = h / 2 + v.oy * s;
    const reach = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) / R;
    return { R, cx, cy, w, h, coarse: slack > 1, dpr: dpr * s, lv: levelFor(R * D, slack), gap: (slack > 1 ? (s < 0.7 ? 3.6 : 1.7) : 0.4) * dpr * s, see: reach >= 1 ? Math.PI / 2 : Math.asin(reach),
      r: [-Math.sin(l), Math.cos(l), 0], u: [-Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p)], f: [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)] };
  }
  const boxSeen = (b, P, m) => b[0] - m <= P.b[2] && b[2] + m >= P.b[0] && b[1] - m <= P.b[3] && b[3] + m >= P.b[1];
  const capSeen = (c, P) => Math.acos(clamp(c[0] * P.f[0] + c[1] * P.f[1] + c[2] * P.f[2], -1, 1)) < c[3] + P.see;
  const featSeen = (L, f, P) => (P.flat ? boxSeen(L.box(f), P, 6) : capSeen(L.cap(f), P));
  function traceFlat(ctx, v, P, close) {
    const { k, tx, ty, gap, w, h } = P, n = v.length; let x = v[0] * k + tx, y = v[1] * k + ty, pa = x, pb = y, far = false; ctx.moveTo(x, y);
    for (let i = 2; i < n; i += 2) {
      const a = v[i] * k + tx, b = v[i + 1] * k + ty;
      if (i < n - 2) { if (a < -60 || b < -60 || a > w + 60 || b > h + 60) { if (Math.abs(a - x) + Math.abs(b - y) < 40) { pa = a; pb = b; far = true; continue; } } else if (Math.abs(a - x) + Math.abs(b - y) < gap) continue; } // off the screen a rough outline will do
      if (far) { ctx.lineTo(pa, pb); far = false; } ctx.lineTo(a, b); x = a; y = b;
    }
    if (close) ctx.closePath();
  }
  function traceBall(ctx, v, P, close) {
    const { R, cx, cy, gap, w, h } = P, [r0, r1] = P.r, [u0, u1, u2] = P.u, [f0, f1, f2] = P.f, n = v.length;
    const z = (i) => v[i] * f0 + v[i + 1] * f1 + v[i + 2] * f2, X = (i) => cx + R * (v[i] * r0 + v[i + 1] * r1), Y = (i) => cy - R * (v[i] * u0 + v[i + 1] * u1 + v[i + 2] * u2);
    if (!close) { // open line: lift the pen behind the horizon
      let on = false, x = 0, y = 0;
      for (let i = 0; i < n; i += 3) { if (z(i) < 0) { on = false; continue; } const a = X(i), b = Y(i); if (!on) { ctx.moveTo(a, b); on = true; } else if (Math.abs(a - x) + Math.abs(b - y) < gap && i < n - 3) continue; else ctx.lineTo(a, b); x = a; y = b; }
      return;
    }
    const q = v.cap; if (q && q[3] < 1.5 && q[0] * f0 + q[1] * f1 + q[2] * f2 > Math.sin(q[3])) { // all of it faces us: no horizon to look after
      const a0 = R * r0, a1 = R * r1, b0 = R * u0, b1 = R * u1, b2 = R * u2, w1 = w + 60, h1 = h + 60; let x = cx + v[0] * a0 + v[1] * a1, y = cy - v[0] * b0 - v[1] * b1 - v[2] * b2; ctx.moveTo(x, y);
      for (let i = 3; i < n; i += 3) { const p = v[i], o = v[i + 1], a = cx + p * a0 + o * a1, b = cy - p * b0 - o * b1 - v[i + 2] * b2, d = Math.abs(a - x) + Math.abs(b - y); if (d < gap || (d < 40 && (a < -60 || b < -60 || a > w1 || b > h1))) continue; ctx.lineTo(a, b); x = a; y = b; }
      ctx.closePath(); return;
    }
    let s = 0; while (s < n && z(s) < 0) s += 3; if (s >= n) return; // all of it is behind
    let x = X(s), y = Y(s), zp = z(s), ip = s, out = 0, sweep = 0, last = 0; ctx.moveTo(x, y);
    const rim = (i, j, zi, zj) => { const t = zi / (zi - zj); return Math.atan2(Y(i) + (Y(j) - Y(i)) * t - cy, X(i) + (X(j) - X(i)) * t - cx); };
    const turn = (d) => (d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d);
    for (let c = 3; c <= n; c += 3) {
      const i = (s + c) % n, zi = z(i);
      if (zi >= 0) {
        const a = X(i), b = Y(i);
        if (zp < 0) { const e = rim(ip, i, zp, zi); sweep += turn(e - last); ctx.arc(cx, cy, R, out, out + sweep, sweep < 0); ctx.lineTo(a, b); x = a; y = b; } // follow the rim the way the hidden coast went
        else if (Math.abs(a - x) + Math.abs(b - y) >= (a < -60 || b < -60 || a > w + 60 || b > h + 60 ? 40 : gap)) { ctx.lineTo(a, b); x = a; y = b; }
      } else if (zp >= 0) { out = last = rim(ip, i, zp, zi); sweep = 0; ctx.lineTo(cx + R * Math.cos(out), cy + R * Math.sin(out)); const e = Math.atan2(Y(i) - cy, X(i) - cx); sweep += turn(e - last); last = e; }
      else { const e = Math.atan2(Y(i) - cy, X(i) - cx); sweep += turn(e - last); last = e; }
      zp = zi; ip = i;
    }
    ctx.closePath();
  }
  function traceFeat(ctx, L, f, P) {
    let pts = 0; const tiny = P.flat ? 0 : (P.coarse ? 2.2 : 0.3) * P.dpr / P.R; const lists = P.flat ? L.flat(f, P.lv) : L.vec(f, P.lv);
    for (const v of lists) { if (P.flat && v.length > 400 && !v.box) v.box = boxOf([v]); if (v.box && !boxSeen(v.box, P, 6)) continue; if (v.cap && !P.flat && (v.cap[3] - 0.006 < tiny || !capSeen(v.cap, P))) continue; (P.flat ? traceFlat : traceBall)(ctx, v, P, true); pts += v.length; }
    return pts;
  }
  function* strokeArcs(ctx, T, ids, P, styles) {
    let pts = 0, open = false;
    const flush = () => { if (open) for (const s of styles) { ctx.strokeStyle = s.color; ctx.lineWidth = s.width * P.dpr; ctx.globalAlpha = s.alpha == null ? 1 : s.alpha; ctx.setLineDash((s.dash || []).map((d) => d * P.dpr)); ctx.stroke(); } ctx.globalAlpha = 1; ctx.setLineDash([]); open = false; pts = 0; };
    for (const i of ids) {
      if (P.flat) { if (!boxSeen(T.flatBox(i), P, 6)) continue; } else { const c = T.vecCap(i); if ((P.coarse && (c[3] - 0.006) * P.R < 3 * P.dpr) || !capSeen(c, P)) continue; }
      if (!open) { ctx.beginPath(); open = true; }
      if (P.flat) for (const v of T.flat(i, P.lv)) { traceFlat(ctx, v, P, false); pts += v.length; } else { const v = T.vec(i, P.lv); traceBall(ctx, v, P, false); pts += v.length; }
      if (pts > 9000) { flush(); yield; }
    }
    flush(); yield;
  }
  function* paint(ctx, P, C) { // C = what is on the map at this moment
    const c = C.css, W = C.world, pic = P.pic || null; P.missed = 0; if (pic) clock++; // pic = the pictures of a picture style, when they can be drawn for this view
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.clearRect(0, 0, P.w, P.h); ctx.lineJoin = ctx.lineCap = 'round';
    const plain = (P.plain || 0) * (pic ? c.veil : 1); if (plain >= 1) { ctx.fillStyle = c.paper; ctx.fillRect(0, 0, P.w, P.h); return; } // over a picture the paper is only a veil: the picture stays, stretched softly
    const under = !pic ? null : P.flat ? (op) => pic.flat(ctx, P, op) : function* (op) { const g = orb.draw(pic, P); if (!g) { P.missed++; return; } ctx.globalCompositeOperation = op; ctx.globalAlpha = 1; ctx.drawImage(g, 0, 0); ctx.globalCompositeOperation = 'source-over'; };
    if (W) {
      const land = W.land.feats.length ? W.land : W.countries; let pts = 0;
      // Over a picture the land shape is only needed to keep empires and lit countries on dry land; with neither, it is not drawn at all
      const mask = !pic || C.layers.length > 0 || !!C.glow, show = pic ? 1 - (P.plain || 0) : 1;
      const cased = (list) => (!pic ? list : show <= 0 ? [] : [...(c.casing ? [{ color: c.casing, width: list[0].width + 1.7, alpha: 0.5 * show * Math.min(1, (list[0].alpha == null ? 1 : list[0].alpha) * 1.6) }] : []), ...list.map((s) => ({ ...s, alpha: (s.alpha == null ? 1 : s.alpha) * show }))]); // lines over a picture get a dark edge, and fade where the picture is stretched too far to carry them
      if (mask) {
        ctx.fillStyle = c.land; ctx.strokeStyle = c.coast; ctx.lineWidth = 1.8 * P.dpr; ctx.beginPath(); // coarse = moving: one path does for the land and its coast
        for (const f of land.feats) { if (!featSeen(land, f, P)) continue; pts += traceFeat(ctx, land, f, P); if (pts > 12000) { ctx.fill(); if (P.coarse && !pic) ctx.stroke(); yield; ctx.beginPath(); pts = 0; } }
        ctx.fill(); if (P.coarse && !pic) ctx.stroke(); yield;
        if (pic) yield* under('source-atop');
        if (pic && c.layerVeil && C.layers.some((l) => l.name === 'borders')) { ctx.globalCompositeOperation = 'source-atop'; ctx.globalAlpha = 1; ctx.fillStyle = c.layerVeil; ctx.fillRect(0, 0, P.w, P.h); } // old borders over a photograph: the land steps back a little, so the states stand out
      }
      const edged = !!(pic && c.stEdge); // over a photograph every old state gets an outline in its own colour, made lighter
      ctx.globalCompositeOperation = mask ? 'source-atop' : 'source-over'; // everything from here on stays on dry land
      for (const l of C.layers) {
        pts = 0;
        for (const f of l.L.feats) {
          if (!featSeen(l.L, f, P)) continue; const size = P.coarse && !P.flat ? (l.L.cap(f)[3] - 0.006) * P.R / P.dpr : 99; if (size < 3) continue; const s = f.st && f.stBy === l.style ? f.st : ((f.stBy = l.style), (f.st = l.style(f.p, f.id) || {})); if (!s.fill) continue;
          ctx.globalAlpha = pic ? (s.alpha == null ? 1 : s.alpha) * c.fillA : s.alpha == null ? 1 : s.alpha; ctx.fillStyle = s.fill; ctx.beginPath(); pts += traceFeat(ctx, l.L, f, P); ctx.fill(); if (P.coarse && size > 14) { ctx.strokeStyle = s.line || c.text; ctx.lineWidth = 0.7 * P.dpr; ctx.globalAlpha = 0.5; ctx.stroke(); }
          else if (edged && !P.coarse) { const a = Math.min(1, (s.alpha == null ? 1 : s.alpha) + 0.12); ctx.lineWidth = 2.3 * P.dpr; ctx.globalAlpha = a; ctx.strokeStyle = s.fill; ctx.stroke(); ctx.strokeStyle = c.stEdge; ctx.stroke(); }
          if (pts > 8000) { pts = 0; yield; }
        }
        ctx.globalAlpha = 1; yield;
      }
      if (C.glow) for (const [key, val] of C.glow) {
        const L = key[0] === 's' ? W.states : W.countries, f = L.byId && L.byId.get(key.slice(2)); if (!f || !(val > 0) || !featSeen(L, f, P)) continue;
        ctx.beginPath(); pts += traceFeat(ctx, L, f, P); ctx.fillStyle = c.glow; ctx.globalAlpha = 0.14 + 0.5 * Math.min(1, val); ctx.fill();
        if (val >= 0.8) { ctx.globalAlpha = 0.5; ctx.strokeStyle = c.glow; ctx.lineWidth = 5 * P.dpr; ctx.stroke(); } ctx.globalAlpha = 1; if (pts > 8000) { pts = 0; yield; }
      }
      const own = C.layers.find((l) => l.name === 'borders');
      if (C.base.states || C.layers.some((l) => l.name === 'states')) yield* strokeArcs(ctx, W.T, W.inStates, P, cased([{ color: c.line, width: 0.7, alpha: 0.7 }]));
      if (C.base.countries && (!own || own.modern)) yield* strokeArcs(ctx, W.T, W.inner, P, cased(own && own.modern === 'faint' ? [{ color: c.text, width: 0.8, alpha: 0.35, dash: [1.5, 3] }] : [{ color: c.line, width: P.flat && P.k > 2 ? 1.2 : 0.9 }]));
      if (!P.coarse) for (const l of C.layers) for (const g of l.groups()) yield* strokeArcs(ctx, l.L.T, g.ids, P, edged ? (show <= 0 ? [] : [{ ...g, alpha: (g.alpha == null ? 1 : g.alpha) * show }]) : cased([g])); // (the coloured outline carries the edge; a dark casing under dashes would only turn them grey)
      if (C.base.lakes && W.lakes.feats.length && (!pic || mask)) { if (pic) ctx.globalCompositeOperation = 'destination-out'; /* the picture has its own lakes: a hole lets them through */ ctx.fillStyle = c.lake; ctx.beginPath(); for (const f of W.lakes.feats) if (featSeen(W.lakes, f, P)) traceFeat(ctx, W.lakes, f, P); ctx.fill(); yield; }
      ctx.globalCompositeOperation = 'source-over';
      if (pic && C.base.grid && show > 0) yield* strokeArcs(ctx, grid(), grid().arcs.map((_, i) => i), P, [{ color: c.grid, width: 0.7, alpha: show }]);
      if (C.disputed) yield* strokeArcs(ctx, C.disputed.T, C.disputed.ids, P, pic ? (show <= 0 ? [] : [{ color: c.shade, width: 3, alpha: 0.6 * show }, { color: c.text, width: 1.5, dash: [4, 4], alpha: show }]) : [{ color: c.shade, width: 3, alpha: 0.6 }, { color: c.text, width: 1.5, dash: [4, 4] }]);
      const near = clamp((P.flat ? P.k : P.R / U) * U * D / P.dpr / 9, 0.45, 1); // thinner coasts on a small world
      if (!P.coarse && !pic) yield* strokeArcs(ctx, W.T, W.coast, P, near < 0.7 ? [{ color: c.coast, width: near }] : [{ color: c.coast, width: 3.5, alpha: 0.16 }, { color: c.coast, width: 1 }]); // a picture brings its own coast
      // countries too small to see get a dot, so they can be found and hit
      ctx.fillStyle = pic ? c.dot : c.coast; ctx.beginPath();
      for (const f of W.countries.small) {
        if (!featSeen(W.countries, f, P)) continue; const s = sizeOf(W.countries, f, P); if (s.big > 5 * P.dpr || !s.on) continue;
        ctx.moveTo(s.x + 1.7 * P.dpr, s.y); ctx.arc(s.x, s.y, 1.7 * P.dpr, 0, 7);
      }
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'destination-over'; // sea and grid go in underneath
    if (pic) {
      yield* under('destination-over');
      if (P.flat && !(unproject(P.b[0], P.b[1]) && unproject(P.b[2], P.b[1]) && unproject(P.b[0], P.b[3]) && unproject(P.b[2], P.b[3]))) { ctx.globalCompositeOperation = 'destination-in'; ctx.beginPath(); traceFlat(ctx, EDGE, P, true); ctx.fill(); } // the pictures run on past the world's outline: cut them there
      ctx.globalCompositeOperation = 'destination-over';
    } else if (C.base.grid) yield* strokeArcs(ctx, grid(), grid().arcs.map((_, i) => i), P, [{ color: c.grid, width: 0.7 }]);
    ctx.beginPath(); if (P.flat) traceFlat(ctx, EDGE, P, true); else ctx.arc(P.cx, P.cy, P.R, 0, 7);
    if (P.flat) ctx.fillStyle = c.sea; else { const g = ctx.createRadialGradient(P.cx - P.R * 0.3, P.cy - P.R * 0.35, P.R * 0.1, P.cx, P.cy, P.R); g.addColorStop(0, c.sea2); g.addColorStop(1, c.sea); ctx.fillStyle = g; }
    ctx.fill();
    if (P.flat) { ctx.strokeStyle = c.grid; ctx.lineWidth = 1.5 * P.dpr; ctx.stroke(); }
    else if (P.R < Math.hypot(P.w, P.h) * 0.75) { const g = ctx.createRadialGradient(P.cx, P.cy, P.R * 0.98, P.cx, P.cy, P.R * 1.12); g.addColorStop(0, c.halo); g.addColorStop(1, 'transparent'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(P.cx, P.cy, P.R * 1.12, 0, 7); ctx.fill(); }
    ctx.fillStyle = c.bg; ctx.fillRect(0, 0, P.w, P.h); ctx.globalCompositeOperation = 'source-over';
    if (plain > 0) { ctx.globalAlpha = plain; ctx.fillStyle = c.paper; ctx.fillRect(0, 0, P.w, P.h); ctx.globalAlpha = 1; }
  }
  function sizeOf(L, f, P) { // on-screen place and size of a feature
    if (P.flat) { const b = L.box(f); return { x: (b[0] + b[2]) / 2 * P.k + P.tx, y: (b[1] + b[3]) / 2 * P.k + P.ty, big: Math.max(b[2] - b[0], b[3] - b[1]) * P.k, on: true }; }
    const c = L.cap(f), z = c[0] * P.f[0] + c[1] * P.f[1] + c[2] * P.f[2];
    return { x: P.cx + P.R * (c[0] * P.r[0] + c[1] * P.r[1]), y: P.cy - P.R * (c[0] * P.u[0] + c[1] * P.u[1] + c[2] * P.u[2]), big: 2 * (c[3] - 0.006) * P.R, on: z > 0.02 };
  }

  // ---------- laying an old map over ours ----------
  function solve(A, b) { // small linear systems, b may hold several columns
    const n = A.length;
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      if (Math.abs(A[p][i]) < 1e-12) return null; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = 0; r < n; r++) if (r !== i) { const m = A[r][i] / A[i][i]; if (m) { for (let c = i; c < n; c++) A[r][c] -= m * A[i][c]; for (let c = 0; c < b[r].length; c++) b[r][c] -= m * b[i][c]; } }
    }
    return b.map((row, i) => row.map((x) => x / A[i][i]));
  }
  // Thin-plate spline from picture pixels to the globe: goes exactly through the matching points and bends as little as possible between them.
  // It is worked out in the flat space (plain, Mercator or Equal Earth) that the old map already resembles most.
  const merc = (y) => Math.log(Math.tan((45 + clamp(y, -85, 85) / 2) * D)) / D;
  const SPACES = [[(l, p) => [l, p], (x, y) => [x, y]], [(l, p) => [l, merc(p)], (x, y) => [x, 2 * Math.atan(Math.exp(y * D)) / D - 90]], [(l, p) => [l * Math.cos(p * D), p], (x, y) => [x / Math.max(0.05, Math.cos(clamp(y, -89, 89) * D)), y]]];
  function warp(map) {
    const pts = map.fit.map((p) => [p[0] / map.w, p[1] / map.h, p[2], p[3]]); if (pts.length < 3) return null;
    const mid = pts[0][2]; for (const p of pts) while (p[2] - mid > 180) p[2] -= 360; for (const p of pts) while (p[2] - mid < -180) p[2] += 360; // keep it in one piece over the date line
    if (map.wide) pts.forEach((p, i) => { p[2] = map.fit[i][2]; });
    let best = null;
    for (const [to, from] of SPACES) {
      const t = pts.map((p) => to(p[2], p[3])), N = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [[0, 0], [0, 0], [0, 0]];
      pts.forEach((p, i) => { const r = [1, p[0], p[1]]; for (let a = 0; a < 3; a++) { for (let b = 0; b < 3; b++) N[a][b] += r[a] * r[b]; B[a][0] += r[a] * t[i][0]; B[a][1] += r[a] * t[i][1]; } });
      const s = solve(N, B); if (!s) return null;
      const box = boxOf([t.flat()]); let err = 0; pts.forEach((p, i) => { for (const c of [0, 1]) err += ((s[0][c] + s[1][c] * p[0] + s[2][c] * p[1] - t[i][c]) / (box[2 + c] - box[c] || 1)) ** 2; });
      if (!best || err < best.err * 0.9) best = { err, t, from };
    }
    const n = pts.length, phi = (a, b) => { const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2; return d > 0 ? d * Math.log(d) : 0; };
    const A = [], b = []; for (let i = 0; i < n + 3; i++) { A.push(new Array(n + 3).fill(0)); b.push([0, 0]); }
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] = phi(pts[i], pts[j]); A[i][n] = A[n][i] = 1; A[i][n + 1] = A[n + 1][i] = pts[i][0]; A[i][n + 2] = A[n + 2][i] = pts[i][1]; b[i] = best.t[i].slice(); }
    const s = solve(A, b); if (!s) return null;
    return (px, py) => { const q = [px / map.w, py / map.h], o = [0, 0]; for (const c of [0, 1]) { o[c] = s[n][c] + s[n + 1][c] * q[0] + s[n + 2][c] * q[1]; for (let i = 0; i < n; i++) o[c] += s[i][c] * phi(q, pts[i]); } const ll = best.from(o[0], o[1]); return [ll[0], clamp(ll[1], -89.9, 89.9)]; };
  }
  function tri(ctx, img, s, d) { // one triangle of the picture, stretched into place
    const [x0, y0, x1, y1, x2, y2] = s, [u0, v0, u1, v1, u2, v2] = d, q = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (!q) return;
    const a = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) / q, b = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / q, c = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) / q, e = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) / q;
    const mx = (u0 + u1 + u2) / 3, my = (v0 + v1 + v2) / 3, g = (x, y) => { const dx = x - mx, dy = y - my, l = Math.hypot(dx, dy) || 1; return [x + dx / l * 0.8, y + dy / l * 0.8]; }; // grow a little, so no hairlines show
    ctx.save(); ctx.beginPath(); ctx.moveTo(...g(u0, v0)); ctx.lineTo(...g(u1, v1)); ctx.lineTo(...g(u2, v2)); ctx.closePath(); ctx.clip();
    ctx.transform(a, b, c, e, u0 - a * x0 - c * y0, v0 - b * x0 - e * y0);
    const bx = Math.max(0, Math.min(x0, x1, x2) - 2), by = Math.max(0, Math.min(y0, y1, y2) - 2), bw = Math.max(x0, x1, x2) + 2 - bx, bh = Math.max(y0, y1, y2) + 2 - by;
    ctx.drawImage(img, bx, by, bw, bh, bx, by, bw, bh); ctx.restore();
  }
  class Antique {
    constructor(map, img) {
      this.map = map; this.img = img; this.w = img.naturalWidth || map.w; this.h = img.naturalHeight || map.h; // fit points are in the listed size, the file may be smaller
      const f = warp(map), nx = (this.nx = 32), ny = (this.ny = 24), c = map.clip || [0, 0, map.w, map.h]; this.at = []; if (!f) { this.bad = true; return; }
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const x = c[0] + (c[2] - c[0]) * i / nx, y = c[1] + (c[3] - c[1]) * j / ny, ll = f(x, y); this.at.push({ x: x * this.w / map.w, y: y * this.h / map.h, ll, f: project(ll[0], ll[1]), v: vecs(ll) }); }
      const lons = this.at.map((p) => p.ll[0]), lats = this.at.map((p) => p.ll[1]); this.bounds = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
    }
    *tris(step) { const n = this.nx + 1, at = this.at; for (let j = 0; j < this.ny; j += step) for (let i = 0; i < this.nx; i += step) { const a = at[j * n + i], b = at[j * n + i + step], c = at[(j + step) * n + i], d = at[(j + step) * n + i + step]; yield [a, b, c]; yield [d, c, b]; } }
    *build() { // once, into a picture in flat-map space: after that the overlay is a single drawImage
      const good = [...this.tris(1)].filter((t) => Math.max(t[0].f[0], t[1].f[0], t[2].f[0]) - Math.min(t[0].f[0], t[1].f[0], t[2].f[0]) < WX * 0.5);
      const b = boxOf([good.flatMap((t) => t.flatMap((p) => p.f))]), s = Math.min(2600 / (b[2] - b[0]), 2600 / (b[3] - b[1]), Math.max(this.w / (b[2] - b[0]), this.h / (b[3] - b[1])) * 1.3);
      const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.ceil((b[2] - b[0]) * s)); cv.height = Math.max(1, Math.ceil((b[3] - b[1]) * s)); const x = cv.getContext('2d'); let n = 0;
      for (const t of good) { tri(x, this.img, t.flatMap((p) => [p.x, p.y]), t.flatMap((p) => [(p.f[0] - b[0]) * s, (p.f[1] - b[1]) * s])); if (++n % 24 === 0) yield; }
      this.flat = { cv, b, s };
    }
    ball(ctx, P, step) { for (const t of this.tris(step)) { if (t.some((p) => p.v[0] * P.f[0] + p.v[1] * P.f[1] + p.v[2] * P.f[2] < 0.03)) continue; const d = t.flatMap((p) => [P.cx + P.R * (p.v[0] * P.r[0] + p.v[1] * P.r[1]), P.cy - P.R * (p.v[0] * P.u[0] + p.v[1] * P.u[1] + p.v[2] * P.u[2])]); const bb = boxOf([d]); if (bb[0] > P.w || bb[2] < 0 || bb[1] > P.h || bb[3] < 0) continue; tri(ctx, this.img, t.flatMap((p) => [p.x, p.y]), d); } }
  }

  // Beyond about 300 m a pixel our coasts and borders are too rough to be true: between these zooms they fade into plain paper
  const PLAIN0 = 700, PLAIN1 = 2200, plainness = (zoom) => { const t = clamp(Math.log(zoom / PLAIN0) / Math.log(PLAIN1 / PLAIN0), 0, 1); return t * t * (3 - 2 * t); };

  // ---------- smooth flights (van Wijk and Nuij 2003): far trips zoom out on the way ----------
  function flight(d, w0, w1) { // d = distance, w = view width, same unit -> (t) => [share of the way, width]
    if (d < 1e-6) { const S = Math.log(w1 / w0); return (t) => [t, w0 * Math.exp(t * S)]; }
    const r = 1.3, r2 = r * r, b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d * d) / (2 * w0 * r2 * d), b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d * d) / (2 * w1 * r2 * d), q0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), q1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), S = (q1 - q0) / r, c = Math.cosh(q0);
    return (t) => [t >= 1 ? 1 : w0 / (r2 * d) * (c * Math.tanh(r * t * S + q0) - Math.sinh(q0)), t >= 1 ? w1 : w0 * c / Math.cosh(r * t * S + q0)];
  }
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

  // ---------- map styles ----------
  // 'vector' styles are only other colours for the shapes (map.css). 'picture' styles lay photographs under them: tiles of 512 dots,
  // baked in this very projection by scripts/geography/hd/bake.py. Level L shows the whole flat world W0 * 2^L dots wide; a tile is
  // data/hd/<style>/<L>/<column>-<row>.webp. data/hd/index.js lists which tiles exist. A tile that is not there, or not here yet, is
  // drawn from the nearest level above it that is, stretched softly. The globe bends the same tiles onto a ball with WebGL.
  const TILE = 512, W0 = 640, S0 = W0 / (2 * WX);
  const STYLES = [
    { id: 'classic', preview: 'hd/classic.webp', name: 'Classic green', about: 'The HYPERSPACE look: glowing coasts on dark green.', kind: 'vector', dark: true },
    { id: 'atlas', preview: 'hd/atlas.webp', name: 'Atlas', about: 'Light land and blue sea, like a printed atlas.', kind: 'vector', dark: false },
    { id: 'satellite', preview: 'hd/satellite.webp', name: 'Satellite', about: 'The Earth in its true colours, seen from space. NASA Blue Marble.', kind: 'picture', dark: true },
    { id: 'terrain', preview: 'hd/terrain.webp', name: 'Terrain', about: 'Mountains, plains and the sea floor in relief. Natural Earth.', kind: 'picture', dark: false },
    { id: 'night', preview: 'hd/night.webp', name: 'Night lights', about: 'The lights of every city on the dark side of the Earth. NASA Black Marble.', kind: 'picture', dark: true },
  ];
  const PINS = ['drop', 'dot', 'cross', 'flag', 'diamond']; // shapes of the guess pin, chosen with --gm-pin-shape on the map (or any element above it)
  const styleOf = (id) => STYLES.find((s) => s.id === id) || STYLES[0], liveMaps = new Set(), allMaps = new Set();
  let asked = STYLES[0], used = STYLES[0], hd = null, hdWait = null, tick = 0, clock = 0; // tick = a tile came or failed; clock = one more picture painted
  const lite = () => typeof document !== 'undefined' && !!document.body && document.body.classList.contains('lite'); // HYPERSPACE's LITE looks: no pictures
  const small = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches; // a phone or tablet: keep fewer pictures in memory
  const hdIndex = () => hdWait || (hdWait = (G() ? G().need(['hd/index']) : Promise.resolve({})).then((r) => { hd = (r && r['hd/index']) || null; return hd; }));
  function unflat(x, y) { // a flat point -> [degrees east of the map's middle, latitude], pulled onto the world when it lies outside
    const t = -clamp(y, -WY, WY) / U; let l = t;
    for (let i = 0; i < 12; i++) { const q = l * l, s = q * q * q, d = (l * (A1 + A2 * q + s * (A3 + A4 * q)) - t) / (A1 + 3 * A2 * q + s * (7 * A3 + 9 * A4 * q)); l -= d; if (Math.abs(d) < 1e-11) break; }
    l = clamp(l, -Math.PI / 3, Math.PI / 3); const q = l * l, s = q * q * q, per = U * D * Math.cos(l) / (RT3 * (A1 + 3 * A2 * q + s * (7 * A3 + 9 * A4 * q)));
    return [clamp(x / per, -180, 180), Math.asin(clamp(Math.sin(l) / RT3, -1, 1)) / D, per];
  }
  class Pics { // the tiles of one picture style, shared by every map on the page
    constructor(id, info) {
      this.id = id; this.top = Math.min(info.top == null ? info.levels.length - 1 : info.top, info.levels.length - 1); this.stamp = info.stamp || ''; this.tiles = new Map(); this.caps = new Map(); this.queue = []; this.busy = 0; this.pending = 0; this.broken = false; this.base = false;
      this.levels = info.levels.map((l) => { const b = atob(l.has || ''), bits = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) bits[i] = b.charCodeAt(i); return { nx: l.nx, ny: l.ny, bits }; });
      this.max = small() ? 72 : 200; this.soft = small() ? 0.5 : 0.3; this.fails = 0; this.cut = 0; this.cutAt = 0; // pictures kept ready; each is about a megabyte once unpacked
      const first = []; for (let j = 0; j < this.levels[0].ny; j++) for (let i = 0; i < this.levels[0].nx; i++) if (this.has(0, i, j)) first.push(this.want(0, i, j));
      this.ready = Promise.all(first.map((t) => t.done)).then(() => { this.base = first.length > 0 && first.every((t) => t.bmp); this.broken = !this.base; return this.base; }); // without the whole-world level there is no picture map
    }
    has(l, i, j) { const L = this.levels[l]; if (!L || i < 0 || j < 0 || i >= L.nx || j >= L.ny) return false; const n = j * L.nx + i; return !!(L.bits[n >> 3] & (1 << (n & 7))); }
    want(l, i, j) { // the tile, asked for if it was not yet
      const key = l + '/' + i + '-' + j; let t = this.tiles.get(key); if (t) { if (t.bad && now() - t.bad > 20000 && !t.busy) { t.bad = 0; this.fetch(t); } return t; }
      t = { l, i, j, key, bmp: null, bad: 0, busy: false, used: clock, tex: null }; this.tiles.set(key, t); this.fetch(t); return t;
    }
    fetch(t) { t.busy = true; this.pending++; t.done = new Promise((r) => { t.end = r; }); this.queue.push(t); this.pump(); }
    pump() {
      while (this.busy < 6 && this.queue.length) {
        const t = this.queue.pop(); /* the newest wish first: it is what is on screen now */ this.busy++;
        const img = new Image(), end = (bmp) => {
          this.busy--; this.pending--; t.busy = false; t.bmp = bmp; t.bad = bmp ? 0 : now(); tick++; t.end();
          if (bmp) this.fails = 0; else if (t.l > 0 && ++this.fails >= 4) this.rest(t.l); // (the laptop is off, or this copy holds fewer levels than its list says)
          this.trim(); this.pump(); for (const f of liveMaps) f();
        };
        img.decoding = 'async'; img.onerror = () => end(null);
        img.onload = () => { if (typeof createImageBitmap !== 'function') return end(img); createImageBitmap(img).then(end, () => end(img)); };
        img.src = G().base + 'data/hd/' + this.id + '/' + t.key + '.webp' + (this.stamp ? '?h=' + this.stamp : '');
      }
    }
    rest(l) { // four pictures in a row did not come: leave this level and the deeper ones alone for a minute, the level above is stretched meanwhile
      this.fails = 0; this.cut = this.cut && now() - this.cutAt < 60000 ? Math.min(this.cut, l) : l; this.cutAt = now();
      const q = this.queue; this.queue = []; for (const t of q) { if (t.l >= this.cut) { this.pending--; t.busy = false; t.bad = now(); t.end(); } else this.queue.push(t); }
    }
    trim() { // over the limit: the pictures not looked at for the longest go (never the whole-world levels)
      if (this.tiles.size <= this.max) return; const old = [...this.tiles.values()].filter((t) => t.l > 1 && !t.busy && t.used < clock - 1).sort((a, b) => a.used - b.used);
      for (const t of old.slice(0, this.tiles.size - this.max)) { if (t.bmp && t.bmp.close) t.bmp.close(); if (t.tex) orb.drop(t); this.tiles.delete(t.key); }
    }
    best(l, i, j) { // the picture for a tile's square: the tile, else the level above it that holds the same (a tile that is not listed looks like
      // its parent), else the nearest one above that is here already, with miss = true -> null when nothing is here yet
      while (l > 0 && !this.has(l, i, j)) { l--; i >>= 1; j >>= 1; }
      if (this.has(l, i, j)) { const t = this.want(l, i, j); if (t.bmp) { t.used = clock; t.miss = false; return t; } }
      for (l--, i >>= 1, j >>= 1; l >= 0; l--, i >>= 1, j >>= 1) { const u = this.tiles.get(l + '/' + i + '-' + j); if (u && u.bmp) { u.used = clock; u.miss = true; return u; } }
      return null;
    }
    level(k) { return clamp(Math.ceil(Math.log2(k / S0) - this.soft), 0, this.cut && now() - this.cutAt < 60000 ? Math.min(this.top, this.cut - 1) : this.top); } // k = dots per flat unit wanted; a tile stretched by a quarter (on a phone's fine screen: by 40%) is still sharp enough
    *flat(ctx, P, op) { // the pictures in view, into a flat-map buffer -> P.missed = how many came from a level above
      const l = this.level(P.k), s = S0 * 2 ** l, T = TILE / s, L = this.levels[l], zoom = P.k / s; let n = 0;
      const i0 = Math.max(0, Math.floor((P.b[0] + WX) / T)), i1 = Math.min(L.nx - 1, Math.floor((P.b[2] + WX) / T)), j0 = Math.max(0, Math.floor((P.b[1] + WY) / T)), j1 = Math.min(L.ny - 1, Math.floor((P.b[3] + WY) / T));
      ctx.globalCompositeOperation = op; ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = zoom < 0.8 ? 'high' : 'low';
      const X = (u) => (u / s - WX) * P.k + P.tx, Y = (v) => (v / s - WY) * P.k + P.ty;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const t = this.best(l, i, j); if (!t) { P.missed++; continue; } if (t.miss) P.missed++;
        const f = 2 ** (l - t.l), q = TILE / f; let u0 = 0, v0 = 0, u1 = TILE, v1 = TILE; // which part of this tile's square is on the buffer, in its own dots
        if (zoom > 3) { u0 = clamp(Math.floor((P.b[0] + WX) * s - i * TILE) - 2, 0, TILE); u1 = clamp(Math.ceil((P.b[2] + WX) * s - i * TILE) + 2, 0, TILE); v0 = clamp(Math.floor((P.b[1] + WY) * s - j * TILE) - 2, 0, TILE); v1 = clamp(Math.ceil((P.b[3] + WY) * s - j * TILE) + 2, 0, TILE); if (u1 <= u0 || v1 <= v0) continue; }
        const edge = (u, at) => (u === 0 || u === TILE ? Math.round(at) : at), x0 = edge(u0, X(i * TILE + u0)), x1 = edge(u1, X(i * TILE + u1)), y0 = edge(v0, Y(j * TILE + v0)), y1 = edge(v1, Y(j * TILE + v1)); // neighbours meet on a whole dot: no hairline between them
        ctx.drawImage(t.bmp, (i * TILE + u0) / f - t.i * TILE, (j * TILE + v0) / f - t.j * TILE, (u1 - u0) / f, (v1 - v0) / f, x0, y0, x1 - x0, y1 - y0);
        if (++n % 8 === 0) yield;
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    cap(l, i, j) { // the circle on the ball that holds a tile -> null when the tile lies outside the world
      const key = l + '/' + i + '-' + j; let c = this.caps.get(key); if (c !== undefined) return c;
      const s = S0 * 2 ** l, xa = i * TILE / s - WX, xb = xa + TILE / s, ya = j * TILE / s - WY, yb = ya + TILE / s, mid = clamp(0, ya, yb), reach = unflat(0, mid)[2] * 180;
      if (ya >= WY || xa >= reach || xb <= -reach) c = null; else { const v = []; for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) { const q = unflat(xa + (xb - xa) * a / 4, ya + (yb - ya) * b / 4); v.push(...vecs([q[0] + LON0, q[1]])); } c = capOf([v]); c[3] += 0.3 * (xb - xa) / U; }
      if (this.caps.size > 6000) this.caps.clear(); this.caps.set(key, c); return c;
    }
    mesh(t) { // a tile as a small net of points on the ball: x, y, z and where in the picture
      const n = t.l <= 1 ? 64 : t.l === 2 ? 32 : 16, s = S0 * 2 ** t.l, v = new Float32Array((n + 1) * (n + 1) * 5); let k = 0;
      for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) {
        const px = (t.i + a / n) * TILE, py = (t.j + b / n) * TILE, q = unflat(px / s - WX, py / s - WY), c = Math.cos(q[1] * D), lon = (q[0] + LON0) * D;
        v[k++] = c * Math.cos(lon); v[k++] = c * Math.sin(lon); v[k++] = Math.sin(q[1] * D);
        v[k++] = ((q[0] * q[2] + WX) * s - t.i * TILE) / TILE; v[k++] = clamp(((clamp(py / s - WY, -WY, WY) + WY) * s - t.j * TILE) / TILE, 0, 1); // a point pulled onto the world's edge takes the picture's dot from there too
      }
      return { n, v };
    }
    pick(P) { // the tiles a globe view needs: [those from levels above, drawn first] + [the sharp ones] ; P.missed counts the first kind
      const l = this.level(2 * Math.PI * P.R / (2 * WX)), under = new Set(), sharp = [];
      const visit = (a, i, j) => {
        const L = this.levels[a]; if (i >= L.nx || j >= L.ny) return; const c = this.cap(a, i, j); if (!c || !capSeen(c, P)) return;
        if (a < l) { for (let k = 0; k < 4; k++) visit(a + 1, 2 * i + (k & 1), 2 * j + (k >> 1)); return; }
        const t = this.best(a, i, j); if (!t) { P.missed++; return; } if (t.miss) P.missed++; if (t.l === a) sharp.push(t); else under.add(t);
      };
      for (let j = 0; j < this.levels[0].ny; j++) for (let i = 0; i < this.levels[0].nx; i++) visit(0, i, j);
      return [...[...under].sort((a, b) => a.l - b.l), ...sharp];
    }
  }
  const pics = new Map();
  const picsOf = (id) => { let p = pics.get(id); if (!p && hd && hd.styles && hd.styles[id]) pics.set(id, (p = new Pics(id, hd.styles[id]))); return p || null; };

  // The ball for picture styles: one hidden WebGL canvas for the whole page. Each tile is a small net of triangles on the ball with
  // its picture stretched over it; the finished ball is copied into the map's own 2D buffer, under the borders. No WebGL = green globe.
  const orb = {
    gl: null, cv: null, off: false, nets: new Map(), n: 0,
    start() {
      if (this.gl) return !this.lost; if (this.off || typeof document === 'undefined') return false;
      try {
        const cv = document.createElement('canvas'), gl = cv.getContext('webgl', { alpha: true, antialias: true, depth: false, stencil: false, premultipliedAlpha: true, failIfMajorPerformanceCaveat: true }); // no slow software WebGL
        if (!gl) { this.off = true; return false; }
        this.cv = cv; this.gl = gl; this.lost = false;
        cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.wipe(); for (const f of liveMaps) f(true); });
        cv.addEventListener('webglcontextrestored', () => { this.lost = false; try { this.build(); } catch { this.off = this.lost = true; } for (const f of liveMaps) f(true); });
        this.build(); return true;
      } catch { this.off = true; this.lost = true; return false; }
    },
    build() {
      const gl = this.gl, sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader'); return s; }, p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec3 p; attribute vec2 t; uniform vec3 r, u, f; uniform vec4 v; varying vec2 q; void main() { q = t; gl_Position = vec4(v.z + v.x * dot(p, r), v.w + v.y * dot(p, u), 1.0 - 2.0 * dot(p, f), 1.0); }')); // the far side falls behind the back plane
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision mediump float; uniform sampler2D s; varying vec2 q; void main() { gl_FragColor = vec4(texture2D(s, q).rgb, 1.0); }'));
      gl.bindAttribLocation(p, 0, 'p'); gl.bindAttribLocation(p, 1, 't'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link');
      gl.useProgram(p); this.at = { r: gl.getUniformLocation(p, 'r'), u: gl.getUniformLocation(p, 'u'), f: gl.getUniformLocation(p, 'f'), v: gl.getUniformLocation(p, 'v') }; gl.uniform1i(gl.getUniformLocation(p, 's'), 0);
      gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0);
      this.aniso = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic'); this.max = small() ? 40 : 120;
    },
    wipe() { for (const p of pics.values()) for (const t of p.tiles.values()) t.tex = null; this.nets.clear(); this.n = 0; },
    drop(t) { const gl = this.gl; if (gl && t.tex && !this.lost) { gl.deleteTexture(t.tex.tex); gl.deleteBuffer(t.tex.buf); this.n--; } t.tex = null; },
    net(n) { // which points make the triangles, the same for every tile with n squares a side
      let b = this.nets.get(n); if (b) return b; const gl = this.gl, ix = new Uint16Array(n * n * 6); let k = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, c = a + n + 1; ix[k++] = a; ix[k++] = c; ix[k++] = a + 1; ix[k++] = a + 1; ix[k++] = c; ix[k++] = c + 1; }
      b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); this.nets.set(n, b); return b;
    },
    load(pic, t) { // the tile's picture and net on the graphics card
      const gl = this.gl, tex = gl.createTexture(), m = pic.mesh(t), buf = gl.createBuffer();
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, t.bmp); // (a picture the page may not read throws here: then there is no picture globe)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const pot = (x) => (x & (x - 1)) === 0, w = t.bmp.width || t.bmp.naturalWidth, h = t.bmp.height || t.bmp.naturalHeight;
      if (pot(w) && pot(h)) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4); } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, m.v, gl.STATIC_DRAW); this.n++; return (t.tex = { tex, buf, n: m.n });
    },
    draw(pic, P) { // -> the canvas holding the ball for this view, or null
      if (!this.start()) return null; const gl = this.gl, cv = this.cv;
      try {
        if (cv.width !== P.w || cv.height !== P.h) { cv.width = P.w; cv.height = P.h; }
        gl.viewport(0, 0, P.w, P.h); gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform3fv(this.at.r, P.r); gl.uniform3fv(this.at.u, P.u); gl.uniform3fv(this.at.f, P.f); gl.uniform4f(this.at.v, 2 * P.R / P.w, 2 * P.R / P.h, 2 * P.cx / P.w - 1, 1 - 2 * P.cy / P.h); gl.activeTexture(gl.TEXTURE0);
        const list = pic.pick(P); P.tiles = list.length;
        for (const t of list) {
          const x = t.tex || this.load(pic, t); x.used = clock; gl.bindTexture(gl.TEXTURE_2D, x.tex); gl.bindBuffer(gl.ARRAY_BUFFER, x.buf); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.net(x.n)); gl.drawElements(gl.TRIANGLES, x.n * x.n * 6, gl.UNSIGNED_SHORT, 0);
        }
        if (this.n > this.max) { const old = []; for (const p of pics.values()) for (const t of p.tiles.values()) if (t.tex && t.tex.used < clock - 1) old.push(t); old.sort((a, b) => a.tex.used - b.tex.used); for (const t of old.slice(0, this.n - this.max)) this.drop(t); }
        if (gl.isContextLost()) return null; return cv;
      } catch { this.off = true; this.lost = true; return null; } // this place cannot do it: the green globe from now on
    },
  };
  function apply() { // which style can really be shown here and now; every map follows
    let s = asked; if (s.kind === 'picture' && (lite() || !picsOf(s.id) || picsOf(s.id).broken)) s = STYLES[0];
    if (s === used) return; used = s; for (const f of liveMaps) f(true);
    if (G()) G().emit('mapstyle', { id: used.id, asked: asked.id });
  }
  function style(id) { // GeoMap.style() -> the style asked for ; GeoMap.style(id) sets it for every map, now and later -> Promise of the style in use
    if (id === undefined) return asked.id; asked = styleOf(id);
    if (asked.kind !== 'picture') { apply(); return Promise.resolve(used.id); }
    return hdIndex().then(() => { const p = asked.kind === 'picture' && !lite() ? picsOf(asked.id) : null; apply(); return p ? p.ready.then(() => { apply(); return used.id; }) : used.id; });
  }
  // GeoMap.forget(id): the pictures of a style may have gone (taken off the phone while the laptop is off). Throw away what is
  // held of it and look again -> Promise of the style in use. Until the answer the maps draw green, as while a style loads.
  function forget(id) {
    const p = pics.get(id); if (p) { for (const t of p.tiles.values()) { if (t.tex) orb.drop(t); try { if (t.bmp && t.bmp.close) t.bmp.close(); } catch {} t.bmp = null; } p.queue.length = 0; p.base = false; pics.delete(id); for (const f of liveMaps) f(true); }
    return asked.kind === 'picture' ? style(asked.id) : Promise.resolve(used.id);
  }
  for (const s of STYLES) {
    Object.defineProperty(s, 'size', { enumerable: true, get: () => (s.kind === 'picture' && hd && hd.styles && hd.styles[s.id] ? hd.styles[s.id].bytes || 0 : 0) }); // bytes of pictures; 0 for vector styles and before GeoMap.styles() has answered
    s.ready = () => (s.kind !== 'picture' ? Promise.resolve(true) : hdIndex().then(() => { const p = lite() ? null : picsOf(s.id); return p ? p.ready : false; })); // can it be shown here? (asks for its whole-world pictures)
  }
  if (typeof MutationObserver === 'function' && typeof document !== 'undefined') { const watch = () => new MutationObserver(() => { if (asked.kind === 'picture') apply(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] }); if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch); } // LITE looks switched on or off
  if (G() && G().store) { // the person's choice lives in the page's settings, set.mapStyle
    const mine = () => { try { const id = G().store.get('set.mapStyle', null) || 'classic'; if (id !== asked.id) style(id); } catch {} };
    G().on('store', (e) => { if (!e || !e.path || /^set(\.|$)/.test(e.path)) mine(); }); mine();
  }

  // ================================================================================================
  function create(el, opts = {}) {
    el.classList.add('gmap');
    const cv = document.createElement('canvas'); cv.className = 'gmap-canvas'; cv.tabIndex = 0; cv.setAttribute('role', 'application'); cv.setAttribute('aria-label', opts.aria || 'Map. Arrow keys move it, plus and minus zoom.');
    el.prepend(cv);
    const ctx = cv.getContext('2d', { alpha: false });
    let W = 0, H = 0, dpr = 1, css = {}, css0 = {}, dead = false, raf = 0, globe = !!opts.globe;
    const view = { cx: 0, cy: 0, k: 0.1, lon: LON0, lat: 15, ox: 0, oy: 0 }; // k = device pixels per unit (globe radius = 1000 k)
    const pad = { top: 0, right: 0, bottom: 0, left: 0 };
    const base = { countries: true, states: false, lakes: true, grid: true, disputed: true, ...(opts.base || {}) };
    let world = null, version = 1, fadeMs = 0, labelsOn = !!opts.labels, glow = null;
    const layers = new Map(), pins = new Map(), marks = new Map(), lines = new Map();

    // ---------- look ----------
    function readCss() {
      const s = getComputedStyle(el), v = (n, d) => s.getPropertyValue('--gm-' + n).trim() || d;
      const css = { bg: v('bg', '#000a05'), sea: v('sea', '#00130b'), sea2: v('sea-2', '#04251a'), land: v('land', '#0d3322'), paper: v('paper', '#0a1f16'), coast: v('coast', '#2fd07d'), line: v('line', 'rgba(120,255,180,.42)'), grid: v('grid', 'rgba(0,255,110,.1)'), lake: v('lake', '#001a10'), glow: v('glow', '#00ff6e'), halo: v('halo', 'rgba(0,255,110,.28)'),
        text: v('text', '#e3ffee'), shade: v('shade', 'rgba(0,12,6,.85)'), guess: v('guess', '#ffc400'), answer: v('answer', '#00ff6e'), a: v('a', '#00ff6e'), b: v('b', '#ff4fd8'), info: v('info', '#7fe9ff'), place: v('place', '#fff2c4'), lit: v('lit', '#00ff6e'), due: v('due', '#ffc400'), step: v('step', '#ffc400'), path: v('path', '#ffc400'), font: v('font', 'system-ui, sans-serif') };
      css.fillA = clamp(parseFloat(v('fill-alpha', '1')) || 1, 0.05, 1); css.veil = clamp(parseFloat(v('veil', '0.5')) || 0, 0, 0.95); css.casing = v('casing', ''); css.dot = v('dot', css.coast); css.stEdge = v('state-edge', ''); css.layerVeil = v('layer-veil', ''); for (const k of ['casing', 'stEdge', 'layerVeil']) if (css[k] === 'none') css[k] = '';
      css.pin = PINS.includes(v('pin-shape', 'drop')) ? v('pin-shape', 'drop') : 'drop'; css.scale = clamp(parseFloat(v('font-scale', '1')) || 1, 0.8, 1.6); css.edge = used.kind === 'picture' ? 2.4 : 1.6; return css; // the person's own pin and text size; a wider dark edge round pins over a photograph // only picture styles use these four
    }
    function theme() { // css = the colours of the style in use; css0 = classic's, for the moments a picture style has no picture to show
      if (el.dataset.gmapStyle !== used.id) el.dataset.gmapStyle = used.id; css = css0 = readCss();
      if (used.kind === 'picture') { el.dataset.gmapStyle = 'classic'; css0 = readCss(); el.dataset.gmapStyle = used.id; }
      sprites.clear();
    }
    const picNow = (g = globe) => { if (used.kind !== 'picture') return null; const p = picsOf(used.id); return p && p.base && (!g || orb.start()) ? p : null; }; // the pictures, when they can be drawn right now
    function stale(b) { // a buffer painted before all its pictures were here: 1 = paint it again, 2 = soon (more are on the way)
      if (!b || (used.kind !== 'picture' && !b.pic)) return 0; const p = picNow(b.globe); if ((b.pic || '') !== (p ? p.id : '')) return 1;
      return !b.missed || b.tick === tick ? 0 : p.pending && now() - b.at < 240 ? 2 : 1;
    }

    // ---------- view ----------
    const fitK = () => Math.min(W / (2 * WX), H / (2 * WY)) * 0.985;
    const ballK = () => Math.min(W - (pad.left + pad.right) * dpr, H - (pad.top + pad.bottom) * dpr) * 0.46 / U; // the whole globe fits
    const minK = () => (globe ? Math.max(0.01, ballK() * 0.9) : fitK() * 0.95), maxK = () => fitK() * Math.min(opts.maxZoom || 60000, globe ? 400 : 1e9); // 60000 = a few streets; the globe hands over to the flat map long before
    function tidy(v = view) {
      v.k = clamp(v.k, minK(), maxK());
      if (globe) { v.lon = wrap(v.lon); v.lat = clamp(v.lat, -88, 88); return v; }
      const [px, py] = padMid(), hw = (W - (pad.left + pad.right) * dpr) / 2 / v.k, hh = (H - (pad.top + pad.bottom) * dpr) / 2 / v.k; // the middle of the free part stays over the map
      const mx = Math.max(0, WX - hw) + hw * 0.35, my = Math.max(0, WY - hh) + hh * 0.35;
      v.cx = clamp(v.cx + px / v.k, -mx, mx) - px / v.k; v.cy = clamp(v.cy + py / v.k, -my, my) - py / v.k; return v;
    }
    const padMid = () => [(pad.left - pad.right) / 2 * dpr, (pad.top - pad.bottom) / 2 * dpr];
    function toScreen(lon, lat, v = view) { // device pixels, null = behind the globe
      if (!globe) { const p = project(lon, lat); return [(p[0] - v.cx) * v.k + W / 2, (p[1] - v.cy) * v.k + H / 2]; }
      const P = ball(v), q = vecs([lon, lat]); if (q[0] * P.f[0] + q[1] * P.f[1] + q[2] * P.f[2] < 0.01) return null;
      return [P.cx + P.R * (q[0] * P.r[0] + q[1] * P.r[1]), P.cy - P.R * (q[0] * P.u[0] + q[1] * P.u[1] + q[2] * P.u[2])];
    }
    let ballAt = null, ballFor = '';
    function ball(v) { const key = [v.lon, v.lat, v.k, v.ox, v.oy, W, H].join(); if (key !== ballFor) { ballFor = key; ballAt = globeP(v, W, H, dpr, 1); } return ballAt; }
    function toMap(x, y, v = view) { // device pixels -> [lon, lat] or null in space
      if (!globe) return unproject((x - W / 2) / v.k + v.cx, (y - H / 2) / v.k + v.cy);
      const P = ball(v), a = (x - P.cx) / P.R, b = (P.cy - y) / P.R, q = a * a + b * b; if (q > 1) return null; const z = Math.sqrt(1 - q), p = [0, 1, 2].map((i) => a * P.r[i] + b * P.u[i] + z * P.f[i]);
      return [Math.atan2(p[1], p[0]) / D, Math.asin(clamp(p[2], -1, 1)) / D];
    }

    // ---------- movement ----------
    let anim = null, fling = null, wheel = null, spin = 0, moved = 0, still = []; // moved = time of the last change of view
    const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stop = () => { anim = fling = wheel = null; };
    let live = false; // nobody is told about moves before create() has returned
    const touch = () => { moved = now(); if (live && opts.onMove) opts.onMove(); ask(); };
    function goTo(t, ms) { // t = { cx, cy, k } or { lon, lat, k, ox, oy }
      stop(); const a = { ...view }, b = tidy({ ...view, ...t });
      if (!ms || ms < 30 || reduce() || !W) { Object.assign(view, b); touch(); return; }
      let step;
      if (globe) {
        const gap = M().miles([a.lon, a.lat], [b.lon, b.lat]) / M().EARTH, f = flight(gap, W / a.k / U, W / b.k / U), way = gap > 1e-5 ? M().between([a.lon, a.lat], [b.lon, b.lat], 60) : null;
        step = (e) => { const [u, w] = f(e), i = clamp(u, 0, 1) * 60, j = Math.min(59, Math.floor(i)), q = i - j; view.k = Math.max(minK(), W / w / U); if (way) { view.lon = wrap(way[j][0] + wrap(way[j + 1][0] - way[j][0]) * q); view.lat = way[j][1] + (way[j + 1][1] - way[j][1]) * q; } view.ox = a.ox + (b.ox - a.ox) * e; view.oy = a.oy + (b.oy - a.oy) * e; };
      } else {
        const f = flight(Math.hypot(b.cx - a.cx, b.cy - a.cy), W / a.k, W / b.k), low = Math.min(a.k, b.k, fitK()); step = (e) => { const [u, w] = f(e); view.k = Math.max(low, W / w); view.cx = a.cx + (b.cx - a.cx) * u; view.cy = a.cy + (b.cy - a.cy) * u; };
      }
      anim = { t0: now(), ms, step, end: b }; ask();
    }
    function aim(lon, lat, k) { const [px, py] = padMid(); if (globe) return { lon, lat, k, ox: px, oy: py }; const p = project(lon, lat); k = clamp(k, minK(), maxK()); return { cx: p[0] - px / k, cy: p[1] - py / k, k }; }
    function setView(v) { if (!W) { first = v; return; } if (globe && v.zoom > 300) api.setGlobe(false); const g = getView(); goTo(aim(v.lon == null ? g.lon : v.lon, v.lat == null ? g.lat : v.lat, v.zoom ? v.zoom * fitK() : view.k), v.ms); }
    function getView() { const [px, py] = padMid(), c = globe ? [view.lon, view.lat] : toMap(W / 2 + px, H / 2 + py) || [LON0, 0]; return { lon: c[0], lat: c[1], zoom: view.k / (fitK() || 1), globe }; }
    function fit(b, ms) {
      if (!W) { first = { fit: b }; return; } if (globe && Math.abs(b[1][0] - b[0][0]) < 1 && Math.abs(b[1][1] - b[0][1]) < 1) api.setGlobe(false); const w = b[0][0], s = b[0][1], n = b[1][1], e = b[1][0] < w ? b[1][0] + 360 : b[1][0], fw = Math.max(40, W - (pad.left + pad.right) * dpr) * 0.9, fh = Math.max(40, H - (pad.top + pad.bottom) * dpr) * 0.9;
      const ml = (w + e) / 2, mp = (s + n) / 2, pts = []; for (let i = 0; i <= 8; i++) for (const q of [[w + (e - w) * i / 8, s], [w + (e - w) * i / 8, n], [w, s + (n - s) * i / 8], [e, s + (n - s) * i / 8], [ml, s + (n - s) * i / 8]]) pts.push(q);
      let x0, y0, x1, y1;
      if (globe) { const P = globeP({ lon: ml, lat: mp, k: 1 / U, ox: 0, oy: 0 }, 0, 0, 1, 1), q = pts.filter((p) => Math.abs(p[0] - ml) <= 90).map((p) => { const v = vecs(p); return [v[0] * P.r[0] + v[1] * P.r[1], -(v[0] * P.u[0] + v[1] * P.u[1] + v[2] * P.u[2])]; }).flat(); [x0, y0, x1, y1] = boxOf([q]); if (e - w >= 180) { x0 = -1; x1 = 1; } goTo(aim(wrap(ml), clamp((Math.asin(clamp(-(y0 + y1) / 2, -1, 1)) / D) * 0 + mp, -80, 80), Math.min(fw / (x1 - x0 || 1e-4), fh / (y1 - y0 || 1e-4)) / U), ms); return; }
      const off = wrap(ml - LON0) - ml, q = pts.map((p) => { const l = clamp(p[0] + off, -180, 180); return [projX(l, p[1]), projY(p[1])]; }).flat(); [x0, y0, x1, y1] = boxOf([q]);
      const k = clamp(Math.min(fw / (x1 - x0 || 1), fh / (y1 - y0 || 1)), minK(), maxK()), [px, py] = padMid(); goTo({ cx: (x0 + x1) / 2 - px / k, cy: (y0 + y1) / 2 - py / k, k }, ms);
    }
    function panBy(dx, dy) { if (globe) { const R = view.k * U * D; view.lon -= dx / R / Math.max(0.35, Math.cos(view.lat * D)); view.lat += dy / R; } else { view.cx -= dx / view.k; view.cy -= dy / view.k; } tidy(); touch(); }
    function zoomAt(x, y, k) { // the place under (x, y) stays there
      k = clamp(k, minK(), maxK()); const p = globe ? toMap(x, y) : null, k0 = view.k;
      if (!globe) { const s = 1 / k0 - 1 / k; view.cx += (x - W / 2) * s; view.cy += (y - H / 2) * s; view.k = k; } else { view.k = k; if (p) { const q = toMap(x, y); if (q) { view.lon = wrap(view.lon + clamp(wrap(p[0] - q[0]), -20, 20)); view.lat = clamp(view.lat + clamp(p[1] - q[1], -20, 20), -88, 88); } } }
      tidy(); touch(); if (globe && view.k > fitK() * 330) { api.setGlobe(false); } // close in, the flat map is the truer one
    }
    function motion(t, dt) { // -> true while something moves by itself
      if (anim) { const e = clamp((t - anim.t0) / anim.ms, 0, 1); anim.step(ease(e)); if (e >= 1) { Object.assign(view, anim.end); anim = null; } moved = t; if (live && opts.onMove) opts.onMove(); }
      if (fling) { const f = Math.exp(-dt / 190); panBy(fling.x * dt, fling.y * dt); if (fling) { fling.x *= f; fling.y *= f; if (Math.hypot(fling.x, fling.y) < 0.03 * dpr) fling = null; } }
      if (wheel) { const k = view.k * (wheel.k / view.k) ** (1 - Math.exp(-dt / 55)), w = wheel; if (Math.abs(wheel.k / k - 1) < 0.003) { zoomAt(w.x, w.y, w.k); wheel = null; } else { zoomAt(w.x, w.y, k); wheel = w; } }
      if (spin && !ptrs.size && !anim && globe && !document.hidden) { view.lon = wrap(view.lon + spin * Math.min(dt, 50) / 1000); moved = t; }
      return !!(anim || fling || wheel || (spin && globe));
    }

    // ---------- painting into buffers ----------
    // front = what is shown, old = the one fading away, job = the next one being painted
    const pool = []; let front = null, old = null, fade = null, job = null, low = null, ant = null, antAt = null, scratch = null, quality = 0;
    const newCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    function canvasFor(w, h) { const free = pool.filter((c) => c !== (front && front.cv) && c !== (old && old.cv)), small = w < W; let b = free.find((c) => c.width === w && c.height === h) || free.find((c) => c.small === small); if (!b) { b = newCanvas(w, h); b.small = small; pool.push(b); } if (b.width !== w || b.height !== h) { b.width = w; b.height = h; } return b; }
    const content = (pic) => ({ css: pic || used.kind !== 'picture' ? css : css0, world, base: { ...base }, glow: glow && Object.entries(glow), layers: [...layers.values()], disputed: quarrels() && { T: quarrel.T, ids: quarrel.owner.flatMap((a, i) => (a.from <= quarrels() ? [i] : [])) } });
    let quarrel = null; // data/disputed.js: { T: the lines to draw, areas: [{ name, note, poly:[rings], line:[lines] }] }
    const quarrels = () => (!quarrel || !base.disputed ? 0 : !layers.get('borders') ? (base.countries === false ? 0 : Infinity) : base.disputed === true ? 0 : base.disputed); // up to which year they count, 0 = none drawn
    function setDisputed(d) {
      const many = (a) => (!a || !a.length ? [] : Array.isArray(a[0][0]) ? a : [a]), areas = ((d && d.areas) || []).map((a) => ({ name: a.name, note: a.note, poly: many(a.poly), line: many(a.line), from: a.from || 1945 })), owner = [];
      const arcs = areas.flatMap((a) => [...a.poly.map((r) => [...r, r[0]]), ...a.line].filter((l) => l.length > 1).map((l) => (owner.push(a), l))); if (dead || !arcs.length) return; quarrel = { areas, owner, T: new Topo({ type: 'Topology', arcs, objects: {} }) }; changed(250);
    }
    function disputedAt(lon, lat) { // inside one, or within a finger of its line
      if (!quarrels()) return null; const near = 14 * (milesPerPx() || 1); let best = null, bd = near;
      for (const a of quarrel.areas) { if (a.from > quarrels()) continue; for (const l of a.line.concat(a.poly)) { const d = M().toLine(l, lon, lat); if (d < bd) { bd = d; best = a; } } if (!best && a.poly.some((r) => M().inside([r], lon, lat))) best = a; }
      return best && { name: best.name, note: best.note };
    }
    const margin = () => 1 + 0.34 * Math.min(1, Math.sqrt(5e6 / (W * H)));
    function covers(b) { if (!b || b.globe !== globe) return 0; if (globe) return b.lon === view.lon && b.lat === view.lat && b.k === view.k && b.ox === view.ox && b.oy === view.oy ? 1 : 0; const w = b.w / b.k / 2, h = b.h / b.k / 2; return Math.min((w - Math.abs(b.cx - view.cx)) * view.k / (W / 2), (h - Math.abs(b.cy - view.cy)) * view.k / (H / 2)); } // 1 = exactly the screen, more = room to spare
    let quickTill = 0; // while years fly by, pictures are painted small and rough; the sharp one follows when the year stays
    function wanted(moving) { // what should be painted next
      if (!W) return null; const quick = front && front.quick && front.v === version && now() < quickTill; if (quick && covers(front) > 0.998) return null; if (front && front.quick && !quick && !moving) return 'front';
      if (globe) return moving ? null : !front || front.low || front.v !== version || !covers(front) || stale(front) === 1 ? 'front' : null;
      const c = covers(front);
      if (!front || front.v !== version || stale(front) === 1) return 'front';
      if (!moving && (Math.abs(front.k / view.k - 1) > 1e-4 || c < 1.04 || (front.part && c < 1.1))) return 'front';
      if (moving && (c < 1 || front.k / view.k > 1.9 || front.k / view.k < 0.6)) return 'front';
      if (!moving && view.k > fitK() * 1.15 && (!low || low.v !== version || stale(low) === 1)) return 'low';
      return null;
    }
    function begin(kind) {
      const v = { ...view, v: version, globe }, quick = kind === 'front' && now() < quickTill, q = quick ? Math.min(1, 1.35 / dpr) : 1; let w, h, P;
      if (kind === 'low') { w = 1500; h = Math.round(w * WY / WX); v.cx = v.cy = 0; v.k = w / 2 / WX; v.cv = low && low.cv.width === w ? newCanvas(w, h) : newCanvas(w, h); P = flatP(v, w, h, 1, 1); }
      else if (quick) { v.quick = true; w = Math.round(W * q); h = Math.round(H * q); v.cv = canvasFor(w, h); if (globe) P = globeP(v, w, h, dpr, 2.5 * dpr * q, q); else { v.k = view.k * w / W; P = flatP(v, w, h, dpr * q, 1.6); P.coarse = true; P.gap = dpr * q; P.plain = plainness(view.k / fitK()); } }
      else if (globe) { w = W; h = H; v.cv = canvasFor(w, h); P = globeP(v, w, h, dpr, 0.9); }
      else { const m = margin(); w = Math.round(W * m / 2) * 2; h = Math.round(H * m / 2) * 2; v.cv = canvasFor(w, h); P = flatP(v, w, h, dpr, 0.9); P.plain = plainness(v.k / fitK()); }
      P.pic = picNow(v.globe && kind !== 'low'); v.pic = P.pic ? P.pic.id : ''; v.tick = tick;
      v.w = w; v.h = h; job = { kind, out: v, P, gen: paint(v.cv.getContext('2d'), P, content(P.pic)), fade: kind === 'front' && front && front.v !== version ? fadeMs : front && (front.low || front.quick || front.missed || (front.pic || '') !== v.pic) ? 140 : 0 };
    }
    function work(t0, moving) {
      const end = t0 + (moving ? 5 : 11); let more = false;
      for (let i = 0; i < 400; i++) {
        if (ant && ant.gen && !job) { if (ant.gen.next().done) { ant.gen = null; dirty = true; } more = true; if (now() > end) return true; continue; }
        if (!job) { if (fade && wanted(moving)) { fade.ms = Math.min(fade.ms, 90); return true; } const k = fade ? null : wanted(moving); if (!k) break; begin(k); }
        more = true;
        if (job.gen.next().done) {
          const j = job; job = null; dirty = true; j.out.missed = j.P.missed; j.out.at = now();
          if (j.kind === 'low') low = j.out; else { if (j.out.globe !== globe) continue; if (globe && !covers(j.out)) continue; old = front; front = j.out; if (old && j.fade && old.globe === globe) fade = { t0: now(), ms: j.fade }; else old = null; askLabels = true; }
        }
        if (now() > end) return true;
      }
      return more;
    }

    // ---------- names ----------
    // Names and marker signs are drawn once onto a few shared sheets and copied from there. Small sheets: writing on one that was just shown copies all of it.
    const sprites = new Map(); let sheet = null, sheets = 0, pages = 0;
    function cell(w, h) { // room on the sheet -> { c, x, y, w, h } ; after 12 full sheets it starts again, names still on screen keep theirs until they are redone
      const full = sheet && (sheet.y + h > sheet.c.height || (sheet.x + w > sheet.c.width && sheet.y + sheet.row + h > sheet.c.height));
      if (!sheet || full || !sprites.size) { if (pages >= 12 || !sprites.size) { sprites.clear(); pages = 0; } pages++; sheet = { c: newCanvas(Math.max(1024, w), Math.max(512, h)), x: 0, y: 0, row: 0 }; sheet.g = sheet.c.getContext('2d'); sheets++; } // always a new canvas: old names still point into the old one
      if (sheet.x + w > sheet.c.width) { sheet.x = 0; sheet.y += sheet.row; sheet.row = 0; } const s = { c: sheet.c, x: sheet.x, y: sheet.y, w, h }; sheet.x += w + 1; sheet.row = Math.max(sheet.row, h + 1); return s;
    }
    const stamp = (s, x, y) => ctx.drawImage(s.c, s.x, s.y, s.w, s.h, Math.round(x), Math.round(y), s.w, s.h);
    let shown = [], askLabels = true, labelT = 0, labelK = 0, spriteTill = Infinity, late = false;
    const mctx = newCanvas(4, 4).getContext('2d');
    function sprite(text, px, color, style) {
      const key = text + '|' + px + '|' + color + '|' + (style || ''); let s = sprites.get(key); if (s) return s; if (now() > spriteTill) { late = true; return null; }
      px *= css.scale; const f = `${style ? style + ' ' : ''}${px * dpr}px ${css.font}`; mctx.font = f; const w = Math.ceil(mctx.measureText(text).width + 8 * dpr), h = Math.ceil(px * dpr * 1.5); s = cell(w, h); const x = sheet.g; x.save(); x.translate(s.x, s.y); x.font = f; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.strokeStyle = css.shade; x.lineWidth = 3.5 * dpr; x.strokeText(text, 4 * dpr, h / 2); x.fillStyle = color; x.fillText(text, 4 * dpr, h / 2);
      x.restore(); sprites.set(key, s); return s;
    }
    const widths = new Map(); // text -> width at 100 px, so fitting a name costs nothing
    function textWidth(text, px) { let w = widths.get(text); if (w === undefined) { mctx.font = `100px ${css.font}`; w = mctx.measureText(text).width; if (widths.size > 4000) widths.clear(); widths.set(text, w); } return w * px * css.scale * dpr / 100; }
    function widest(v, y, lo, hi) { // the longest stretch of a ring along one horizontal line
      const xs = []; for (let i = 0, j = v.length - 2; i < v.length; j = i, i += 2) { const a = v[j + 1], b = v[i + 1]; if ((a <= y) !== (b <= y)) xs.push(v[j] + (v[i] - v[j]) * (y - a) / (b - a)); }
      xs.sort((a, b) => a - b); let best = null; for (let i = 0; i + 1 < xs.length; i += 2) { const a = Math.max(lo, xs[i]), b = Math.min(hi, xs[i + 1]); if (b > a && (!best || b - a > best[1] - best[0])) best = [a, b]; } return best;
    }
    function spot(v, x0, y0, x1, y1) { let best = null; for (let i = 1; i < 10; i++) { const t = i / 10, y = y0 + (y1 - y0) * t, s = widest(v, y, x0, x1); if (!s) continue; const score = (s[1] - s[0]) * (1 - 0.5 * Math.abs(t - 0.5)); if (!best || score > best.score) best = { score, x: (s[0] + s[1]) / 2, y, w: s[1] - s[0] }; } return best; }
    function anchor(L, f) { // where the name of a state goes: in its biggest piece, where there is most room
      if (f.anchor !== undefined) return f.anchor; let best = null, area = 0;
      for (const v of L.any(f, 'flat')) { const b = boxOf([v]), a = (b[2] - b[0]) * (b[3] - b[1]); if (a > area) { area = a; best = { v, b }; } }
      if (!best) return (f.anchor = null); const b = best.b, s = spot(best.v, ...b) || { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, w: b[2] - b[0] };
      return (f.anchor = { ...s, v: best.v, b, area, ll: unproject(s.x, s.y) || [0, 0] });
    }
    function placeLabels(moving) {
      late = false; spriteTill = !moving ? Infinity : globe ? 0 : now() + 2; askLabels = false; labelT = now(); labelK = view.k; const want = new Map(), taken = [], free = (b) => taken.every((q) => b[0] > q[2] || b[2] < q[0] || b[1] > q[3] || b[3] < q[1]);
      const clear = [pad.left * dpr, pad.top * dpr, W - pad.right * dpr, H - pad.bottom * dpr], inView = (b) => b[0] >= clear[0] && b[1] >= clear[1] && b[2] <= clear[2] && b[3] <= clear[3];
      if (labelsOn) {
        const plain = plainness(view.k / (fitK() || 1)) > 0.5;
        for (const p of pins.values()) { const s = toScreen(p.lon, p.lat); if (!s) continue; taken.push([s[0] - 12 * dpr, s[1] - 34 * dpr, s[0] + 12 * dpr, s[1] + 6 * dpr]);
          if (p.label) { const w = textWidth(p.label, 14) + 8 * dpr, x = clamp(s[0] - w / 2, 2, W - w - 2), y = s[1] + (p.kind === 'answer' || p.kind === 'step' ? 22 : 14) * dpr; taken.push([x, y - 10 * dpr, x + w, y + 10 * dpr]); } } // the name under a pin
        for (const l of lines.values()) if (l.label && l.mid) { const s = toScreen(...l.mid), w = textWidth(l.label, 13) / 2 + 11 * dpr; if (s) taken.push([s[0] - w, s[1] - 13 * dpr, s[0] + w, s[1] + 13 * dpr]); } // the miles on the line
        for (const m of marks.values()) for (const c of m.groups || []) { const s = BADGE[c.list[0].kind] && toScreen(c.lon, c.lat); if (s) { const r = c.r * dpr; taken.push([s[0] - r, s[1] - r, s[0] + r, s[1] + r]); } }
        const src = layers.get('borders'), L = src ? src.L : world && world.countries, t0 = now(), list = [], per = [Infinity];
        const edge = globe ? null : [view.cx - (W / 2 - clear[0]) / view.k, view.cy - (H / 2 - clear[1]) / view.k, view.cx + (clear[2] - W / 2) / view.k, view.cy + (clear[3] - H / 2) / view.k];
        if (L && !plain) for (const f of L.feats) { if (!f.p.n) continue; if (f.anchor === undefined && now() - t0 > 7) { askLabels = true; continue; } const a = anchor(L, f); if (a) list.push([a.area, f, a]); }
        const near = base.states && !src && !plain && world && world.states && view.k / (fitK() || 1) > 3.2; // close enough for the 50 states: their names instead of the one of the whole country
        if (near) { for (let i = list.length - 1; i >= 0; i--) if (list[i][1].id === 'USA') list.splice(i, 1); for (const f of world.states.feats) { if (!f.p.n) continue; if (f.anchor === undefined && now() - t0 > 7) { askLabels = true; continue; } const a = anchor(world.states, f); if (a) list.push([a.area, f, a, 'u']); } }
        list.sort((a, b) => b[0] - a[0]);
        for (const [, f, a, own = 's'] of list) {
          let ll = a.ll, room = a.w * view.k; const text = String(f.p.n);
          if (globe) { const z = M().miles(ll, [view.lon, view.lat]) / M().EARTH; if (z > 1.25) continue; room *= Math.cos(z) ** 0.5; }
          else { // a big state whose middle is off the screen: name the part that can be seen
            if (a.b[2] < edge[0] || a.b[0] > edge[2] || a.b[3] < edge[1] || a.b[1] > edge[3]) continue;
            const half = Math.min(a.w / 2, 60 * dpr / view.k); if (a.x - half < edge[0] || a.x + half > edge[2] || a.y < edge[1] || a.y > edge[3]) { const s = spot(a.v, Math.max(a.b[0], edge[0]), Math.max(a.b[1], edge[1]), Math.min(a.b[2], edge[2]), Math.min(a.b[3], edge[3])); if (!s) continue; ll = unproject(s.x, s.y); room = s.w * view.k; if (!ll) continue; }
          }
          let px = clamp(Math.round(Math.sqrt(a.area) * view.k / dpr / 13), 11, 20); while (px > 11 && textWidth(text, px) > room * 1.05) px--; const w = textWidth(text, px); if (w > Math.max(room * 1.2, (a.b[2] - a.b[0]) * view.k * 0.45)) continue; // a wide, winding empire may run over its edges
          const s = toScreen(...ll); if (!s) continue; const h = px * dpr * 0.65, b = [s[0] - w / 2 - 3 * dpr, s[1] - h, s[0] + w / 2 + 3 * dpr, s[1] + h]; if (!inView(b) || !free(b)) continue;
          taken.push(b); want.set(own + f.i + text, { lon: ll[0], lat: ll[1], s: sprite(text, px, css.text, f.p.v === 1 ? 'italic' : ''), dx: 0, dy: 0 });
        }
      }
      for (const [id, l] of lines) if (l.name) { // a short name on the line itself, on the first straight piece with room
        const f = l.pts.flat, px = l.namePx || 13, w = textWidth(l.name, px) + 8 * dpr, h = px * dpr * 0.7, spots = [];
        for (let i = 2; i < f.length; i += 2) { const a = toScreen(f[i - 2], f[i - 1]), b = toScreen(f[i], f[i + 1]); if (a && b) spots.push([Math.hypot(a[0] - b[0], a[1] - b[1]), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); } spots.sort((a, b) => b[0] - a[0]);
        for (const [, x, y] of spots) { const b = [x - w / 2, y - h, x + w / 2, y + h]; if (!inView(b) || !free(b)) continue; taken.push(b); const ll = toMap(x, y); if (ll) want.set('l' + id + l.name, { lon: ll[0], lat: ll[1], s: sprite(l.name, px, l.color || css.path), dx: 0, dy: 0 }); break; }
      }
      for (const m of marks.values()) for (const c of m.groups || []) if (!BADGE[c.list[0].kind]) { const s = toScreen(c.lon, c.lat), r = c.r * dpr; if (s) taken.push([s[0] - r, s[1] - r, s[0] + r, s[1] + r]); } // dots are in the way of each other's names
      for (const [id, m] of marks) for (const c of m.groups || []) { // names of markers, beside them
        const mk = c.list[0]; if (!mk.label || (c.list.length > 1 && BADGE[mk.kind]) || (!labelsOn && mk.always !== true)) continue; const s = toScreen(mk.lon, mk.lat); if (!s) continue;
        const px = mk.px || 13, w = textWidth(mk.label, px) + 8 * dpr, r = (c.r + 2) * dpr, h = px * dpr * 0.75;
        for (const [dx, dy] of [[r + w / 2, 0], [-r - w / 2, 0], [0, -r - h], [0, r + h]]) { const b = [s[0] + dx - w / 2, s[1] + dy - h, s[0] + dx + w / 2, s[1] + dy + h]; if (!inView(b) || !free(b)) continue; taken.push(b); want.set('m' + id + mk.label + mk.lon, { lon: mk.lon, lat: mk.lat, s: sprite(mk.label, px, css[mk.kind] || css.place), dx, dy }); break; }
      }
      spriteTill = Infinity; if (late) { askLabels = true; if (!globe) return; for (const [k, w] of want) if (!w.s) want.delete(k); } // not all drawn yet: on the flat map the old names stay until the new ones are ready, a turning globe gets its new names when it rests
      for (const l of shown) { const w = want.get(l.key); if (w) { Object.assign(l, w, { gone: false }); want.delete(l.key); } else l.gone = true; }
      for (const [key, w] of want) shown.push({ key, a: 0, ...w });
    }
    function drawLabels(dt) {
      let busy = false; const d = dt / 180;
      shown = shown.filter((l) => {
        l.a = clamp(l.a + (l.gone ? -d : d), 0, 1); if (l.gone && l.a <= 0) return false; if (l.a < 1 || l.gone) busy = true;
        const s = toScreen(l.lon, l.lat); if (!s) return true; ctx.globalAlpha = l.a; stamp(l.s, s[0] + l.dx - l.s.w / 2, s[1] + l.dy - l.s.h / 2); return true;
      });
      ctx.globalAlpha = 1; return busy;
    }

    // ---------- lines, markers, pins ----------
    function route(pts) { // a lon/lat line on the screen right now
      if (globe) { const P = ball(view); return { trace: (c) => traceBall(c, pts.v || (pts.v = vecs(pts.flat)), P, false), area: (c) => traceBall(c, pts.v || (pts.v = vecs(pts.flat)), P, true) }; }
      const P = { k: view.k, tx: W / 2 - view.cx * view.k, ty: H / 2 - view.cy * view.k, gap: 0 };
      return { trace: (c) => { for (const v of pts.f || (pts.f = flatLines(pts.flat))) traceFlat(c, v, P, false); }, area: (c) => { for (const v of pts.r || (pts.r = flatRings(pts.flat))) traceFlat(c, v, P, true); } };
    }
    const milesPerPx = () => { const [px, py] = padMid(), x = W / 2 + px, y = H / 2 + py, a = toMap(x - 20 * dpr, y), b = toMap(x + 20 * dpr, y); return a && b ? M().miles(a, b) / 40 : 0; }; // per CSS pixel, in the middle of the free part
    function ruler(most) { // the longest round distance that fits in `most` pixels -> { px, text }
      const mp = milesPerPx(); if (!mp) return null; const feet = mp * most < 0.5, per = feet ? mp * 5280 : mp, ten = 10 ** Math.floor(Math.log10(per * most)), n = [5, 2, 1].find((k) => k * ten <= per * most) * ten;
      return { px: n / per, text: feet ? n.toLocaleString('en-US') + ' ft' : (n < 1 ? n.toFixed(1).replace(/0$/, '') : n.toLocaleString('en-US')) + (n === 1 ? ' mile' : ' miles') };
    }
    function drawRuler() {
      const r = ruler(110); if (!r) return; const x = (pad.left + 14) * dpr, y = H - (pad.bottom + 14) * dpr, w = r.px * dpr, up = 5 * dpr;
      for (const [c, t] of [[css.shade, 4.5], [css.text, 1.6]]) { ctx.beginPath(); ctx.moveTo(x, y - up); ctx.lineTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y - up); ctx.strokeStyle = c; ctx.lineWidth = t * dpr; ctx.lineCap = 'round'; ctx.stroke(); }
      const s = sprite(r.text, 13, css.text); stamp(s, x - 2 * dpr, y - up - s.h + 2 * dpr);
    }
    function drawPaper() { // a city plan lies on squared paper: the squares are one ruler long, so sizes can be read off
      const a = globe ? 0 : plainness(view.k / fitK()); if (a <= 0) return; const r = ruler(110); if (!r) return; const s = r.px * dpr, c = getView(), o = toScreen(Math.round(c.lon), Math.round(c.lat)); /* the squares hang on a whole degree, so they move with the map */ if (!o) return;
      ctx.beginPath(); for (let x = ((o[0] % s) + s) % s; x < W; x += s) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, H); } for (let y = ((o[1] % s) + s) % s; y < H; y += s) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(W, Math.round(y) + 0.5); }
      ctx.globalAlpha = a; ctx.strokeStyle = css.grid; ctx.lineWidth = dpr; ctx.stroke(); ctx.globalAlpha = 1;
    }
    let scaleOn = false;
    function drawLines() {
      for (const l of lines.values()) {
        const r = route(l.pts), col = l.color || css.path, al = l.alpha == null ? 1 : l.alpha; ctx.lineJoin = ctx.lineCap = 'round';
        if (l.fill) { ctx.beginPath(); r.area(ctx); ctx.fillStyle = col; ctx.globalAlpha = 0.2 * al; ctx.fill(); ctx.globalAlpha = 0.95 * al; ctx.strokeStyle = col; ctx.lineWidth = (l.width || 1.6) * dpr; ctx.setLineDash((l.dash === true ? [2, 6] : l.dash || []).map((d) => d * dpr)); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
        else { ctx.globalAlpha = al; ctx.beginPath(); r.trace(ctx); ctx.strokeStyle = css.shade; ctx.lineWidth = ((l.width || 2.4) + 2.5) * dpr; ctx.stroke(); ctx.strokeStyle = col; ctx.lineWidth = (l.width || 2.4) * dpr; ctx.setLineDash((l.dash === true ? [2, 6] : l.dash || []).map((d) => d * dpr)); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
        if (l.label) {
          const s = toScreen(...l.mid); if (!s) continue; if (used.id !== 'classic' && (s[0] < 0 || s[0] > W || s[1] < 0 || s[1] > H)) continue; /* the line is off the screen: no pill left behind at the edge (classic keeps its old way, its pictures are compared dot for dot) */ const px = 13, w = textWidth(l.label, px) + 16 * dpr, h = 24 * dpr, x = clamp(s[0], w / 2 + 4, W - w / 2 - 4), y = clamp(s[1], (pad.top + 16) * dpr, H - (pad.bottom + 16) * dpr);
          ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); ctx.fillStyle = css.shade; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = dpr; ctx.stroke(); ctx.font = `${px * dpr}px ${css.font}`; ctx.fillStyle = css.text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(l.label, x, y); ctx.textAlign = 'start';
        }
      }
    }
    const BADGE = { i: 12, info: 12, step: 13 }, sizeOfKind = (k) => BADGE[k] || (k === 'place' ? 4 : 5.5);
    function regroup(m) { // crowded markers become one counted cluster
      m.k = view.k; m.groups = []; const cells = new Map();
      const reach = (mk) => (BADGE[mk.kind] ? 27 : mk.kind === 'place' ? 9 : 13) * dpr, R = 27 * dpr;
      for (const mk of m.list) {
        const p = globe ? [wrap(mk.lon) * Math.cos(mk.lat * D) * D * U, -mk.lat * D * U] : project(mk.lon, mk.lat), x = p[0] * view.k, y = p[1] * view.k, cx = Math.floor(x / R), cy = Math.floor(y / R), r = reach(mk); let hit = null;
        for (let a = cx - 1; a <= cx + 1 && !hit; a++) for (let b = cy - 1; b <= cy + 1 && !hit; b++) for (const g of cells.get(a + ',' + b) || []) if ((g.x - x) ** 2 + (g.y - y) ** 2 < r * r && !!BADGE[g.list[0].kind] === !!BADGE[mk.kind]) { hit = g; break; }
        if (hit) { hit.list.push(mk); if (mk.kind !== 'place') hit.r = Math.max(hit.r, 13); } else { const g = { x, y, lon: mk.lon, lat: mk.lat, list: [mk], r: sizeOfKind(mk.kind) }; m.groups.push(g); const key = cx + ',' + cy; if (!cells.has(key)) cells.set(key, []); cells.get(key).push(g); }
      }
      askLabels = true;
    }
    function drawMarks() {
      for (const m of marks.values()) {
        if (!m.groups || Math.abs(m.k / view.k - 1) > 0.12) regroup(m);
        for (const g of m.groups) {
          const s = toScreen(g.lon, g.lat); if (!s || s[0] < -40 || s[1] < -40 || s[0] > W + 40 || s[1] > H + 40) continue; const mk = g.list[0], many = g.list.length > 1 && mk.kind !== 'place', /* crowded places simply wait for more zoom */ col = mk.color || css[mk.kind === 'i' ? 'info' : mk.kind] || css.place, r = g.r * dpr;
          const text = many ? String(g.list.length) : mk.kind === 'step' ? String(mk.n == null ? '' : mk.n) : BADGE[mk.kind] ? 'i' : '', key = '#' + col + r + text + (many || mk.kind); let b = sprites.get(key);
          if (b) { stamp(b, s[0] - b.w / 2, s[1] - b.h / 2); continue; }
          const side = 2 * Math.ceil(r + 3 * dpr); b = cell(side, side); sprites.set(key, b); const x = sheet.g, o = side / 2; x.save(); x.translate(b.x, b.y); x.textAlign = 'center'; x.textBaseline = 'middle';
          x.beginPath(); x.arc(o, o, r, 0, 7);
          if (many || BADGE[mk.kind]) { x.fillStyle = css.shade; x.fill(); x.strokeStyle = col; x.lineWidth = 1.8 * dpr; x.stroke(); x.fillStyle = col; x.font = `${many ? '' : 'bold '}${(many ? 12 : 14) * dpr}px ${many || mk.kind === 'step' ? css.font : 'Georgia, serif'}`; x.fillText(text, o, o + 0.5 * dpr); }
          else { x.fillStyle = col; x.fill(); x.strokeStyle = css.shade; x.lineWidth = 1.5 * dpr; x.stroke(); }
          x.restore(); stamp(b, s[0] - o, s[1] - o);
        }
      }
    }
    function drawPins(t) {
      let busy = false;
      for (const p of pins.values()) {
        const s = toScreen(p.lon, p.lat); if (!s) continue; const e = clamp((t - p.t) / 260, 0, 1), col = p.color || css[p.kind] || css.guess, [x, y] = s; if (e < 1) busy = true;
        if (p.kind === 'answer' || p.kind === 'step') { // a target
          const r = (9 + 10 * (1 - e)) * dpr; ctx.globalAlpha = e; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.strokeStyle = css.shade; ctx.lineWidth = 5 * dpr; ctx.stroke(); ctx.strokeStyle = col; ctx.lineWidth = 2.4 * dpr; ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 3.4 * dpr, 0, 7); ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = 1;
        } else if (css.pin !== 'drop' && (p.kind === 'guess' || !p.kind)) { // the person's own pin; the exact spot is always its middle or its foot
          const q = dpr * (0.6 + 0.4 * e), up = (1 - e) * -16 * dpr, both = (fill) => { ctx.lineJoin = 'round'; ctx.strokeStyle = css.shade; ctx.lineWidth = (fill ? css.edge : css.edge + 2.6) * q; ctx.stroke(); if (fill) { ctx.fillStyle = col; ctx.fill(); } else { ctx.strokeStyle = col; ctx.lineWidth = 2.6 * q; ctx.stroke(); } };
          ctx.globalAlpha = 0.35 + 0.65 * e;
          if (css.pin === 'dot') { ctx.beginPath(); ctx.arc(x, y + up, 7.5 * q, 0, 7); both(true); ctx.beginPath(); ctx.arc(x, y + up, 2.6 * q, 0, 7); ctx.fillStyle = css.shade; ctx.fill(); }
          else if (css.pin === 'cross') { ctx.beginPath(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + a * 5 * q, y + up + b * 5 * q); ctx.lineTo(x + a * 15 * q, y + up + b * 15 * q); } ctx.lineCap = 'round'; both(false); ctx.beginPath(); ctx.arc(x, y + up, 1.5 * q, 0, 7); ctx.fillStyle = css.shade; ctx.fill(); ctx.beginPath(); ctx.arc(x, y + up, 0.9 * q, 0, 7); ctx.fillStyle = col; ctx.fill(); }
          else if (css.pin === 'flag') { ctx.beginPath(); ctx.ellipse(x, y, 4 * q, 1.6 * q, 0, 0, 7); ctx.fillStyle = css.shade; ctx.fill(); ctx.beginPath(); ctx.moveTo(x, y + up); ctx.lineTo(x, y - 27 * q + up); ctx.lineCap = 'round'; both(false); ctx.beginPath(); ctx.moveTo(x, y - 27 * q + up); ctx.lineTo(x + 16 * q, y - 21.5 * q + up); ctx.lineTo(x, y - 15 * q + up); ctx.closePath(); both(true); }
          else { ctx.beginPath(); ctx.ellipse(x, y, 4 * q, 1.6 * q, 0, 0, 7); ctx.fillStyle = css.shade; ctx.fill(); ctx.beginPath(); ctx.moveTo(x, y + up); ctx.lineTo(x + 8.5 * q, y - 13 * q + up); ctx.lineTo(x, y - 26 * q + up); ctx.lineTo(x - 8.5 * q, y - 13 * q + up); ctx.closePath(); both(true); ctx.beginPath(); ctx.arc(x, y - 13 * q + up, 2.8 * q, 0, 7); ctx.fillStyle = css.shade; ctx.fill(); }
          ctx.globalAlpha = 1;
        } else { // a drop whose tip is the exact spot
          const q = dpr * (0.6 + 0.4 * e), up = (1 - e) * -16 * dpr, r = 9 * q, cy = y - 22 * q + up;
          ctx.beginPath(); ctx.ellipse(x, y, 5 * q, 2 * q, 0, 0, 7); ctx.fillStyle = css.shade; ctx.fill();
          ctx.beginPath(); ctx.arc(x, cy, r, Math.PI * 0.82, Math.PI * 2.18); ctx.quadraticCurveTo(x + 4 * q, y - 9 * q + up, x, y + up); ctx.quadraticCurveTo(x - 4 * q, y - 9 * q + up, x - Math.cos(Math.PI * 0.18) * r, cy + Math.sin(Math.PI * 0.18) * r); ctx.closePath();
          ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = css.shade; ctx.lineWidth = css.edge * dpr; ctx.stroke(); ctx.beginPath(); ctx.arc(x, cy, 3.4 * q, 0, 7); ctx.fillStyle = css.shade; ctx.fill();
        }
        if (p.label) { const sp = sprite(p.label, 14, css.text), below = p.kind === 'answer' || p.kind === 'step' ? 22 * dpr : 14 * dpr; stamp(sp, clamp(x - sp.w / 2, 2, W - sp.w - 2), y + below - sp.h / 2); }
      }
      return busy;
    }

    // ---------- one frame ----------
    let dirty = true, lastT = 0, soon = 0; const times = [];
    function blit(b, a) {
      if (!b) return; ctx.globalAlpha = a;
      if (b.globe) ctx.drawImage(b.cv, 0, 0, b.cv.width, b.cv.height, 0, 0, W, H);
      else { const s = view.k / b.k, x = W / 2 + (b.cx - view.cx) * view.k - b.w / 2 * s, y = H / 2 + (b.cy - view.cy) * view.k - b.h / 2 * s; if (Math.abs(s - 1) < 1e-5) ctx.drawImage(b.cv, Math.round(x), Math.round(y)); else ctx.drawImage(b.cv, x, y, b.w * s, b.h * s); }
      ctx.globalAlpha = 1;
    }
    const turnP = (w, h, s) => globeP(view, w, h, dpr, Math.max(1.01, (s < 0.7 ? 5.5 : 2.5) * dpr * s), s);
    let warmed = '', warming = 0; // shapes for the turning globe are worked out in spare moments, so the first turn does not stutter
    function* warmUp(lv) {
      const own = layers.get('borders'), L = [world.land.feats.length ? world.land : world.countries, ...[...layers.values()].map((l) => l.L)];
      for (const l of L) for (const f of l.feats) { l.vec(f, lv); l.cap(f); yield; }
      if (!own || own.modern) for (const i of world.inner) { world.T.vec(i, lv); world.T.vecCap(i); yield; }
    }
    function warm() {
      if (!globe || !world || warming) return; const s = clamp(quality || 1.2 / dpr, 0.8 / dpr, 1), lv = turnP(W * s, H * s, s).lv, key = lv + ' ' + version; if (warmed === key) return; warmed = key; const g = warmUp(lv);
      const go = () => { warming = 0; if (dead || !globe) { warmed = ''; return; } if (warmed !== lv + ' ' + version) return; if (!drag && !fling) { const t = now(); while (now() - t < 3) if (g.next().done) return; } warming = setTimeout(go, 12); }; warming = setTimeout(go, 30);
    }
    function frame() {
      raf = 0; if (dead || !W) return; const t = now(), dt = clamp(t - lastT, 1, 64); lastT = t;
      const going = motion(t, dt), moving = going || drag || t - moved < 90; let busy = going || t - moved < 90;
      if (globe && moving && world) { // turn the globe: coarse and direct
        const s = quality = clamp(quality || 1.2 / dpr, 0.8 / dpr, 1); if (!scratch) scratch = newCanvas(4, 4); const w = Math.round(W * s), h = Math.round(H * s); if (scratch.width !== w || scratch.height !== h) { scratch.width = w; scratch.height = h; }
        const P = turnP(w, h, s); P.pic = picNow(true); const g = paint(scratch.getContext('2d'), P, content(P.pic)); while (!g.next().done); front = { cv: scratch, globe: true, low: true, lon: view.lon, lat: view.lat, k: view.k, ox: view.ox, oy: view.oy, v: version, pic: P.pic ? P.pic.id : '', missed: P.missed, tick, at: t }; old = fade = null; if (job && job.kind === 'front') job = null;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = true;
      const c = covers(front); if (!front || (!globe && c < 1)) { ctx.fillStyle = css.bg; ctx.fillRect(0, 0, W, H); if (!globe && low) { const p = plainness(view.k / fitK()) * (low.pic ? css.veil : 1); if (p < 1) blit(low, 1); if (p > 0) { ctx.globalAlpha = p; ctx.fillStyle = css.paper; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; } } }
      if (fade) { const a = clamp((t - fade.t0) / fade.ms, 0, 1); blit(old, 1); blit(front, a); busy = true; if (a >= 1) { fade = null; old = null; } } else blit(front, 1);
      if (ant && !ant.bad && ant.opacity > 0) drawAntique(moving);
      if (moving ? t - labelT > (late ? (globe ? 350 : 30) : askLabels ? 120 : globe || Math.abs(labelK / view.k - 1) > 0.2 ? 350 : 900) : askLabels || labelK !== view.k || labelT < moved) placeLabels(moving);
      drawPaper(); drawLines(); if (drawLabels(dt)) busy = true; drawMarks(); if (drawPins(t)) busy = true; if (scaleOn) drawRuler();
      const mid = now(); dirty = false; const more = work(Math.max(mid, t), moving), end = now();
      times.push({ draw: mid - t, all: end - t, moving: !!moving, gap: dt }); if (times.length > 600) times.shift();
      if (globe && moving) quality *= mid - t > 9 || dt > 26 ? 0.93 : mid - t < 4 && dt < 19 ? 1.02 : 1; // softer while it turns if this device is slow
      if (busy || more || dirty || askLabels) ask(); else if (wanted(false)) ask();
      else if (stale(front) === 2 || stale(low) === 2) { if (!soon) soon = setTimeout(() => { soon = 0; ask(); }, 130); } // a few more pictures are coming: one repaint for all of them
      else if (front && front.missed && picNow() && picNow().pending) { /* still on the way: their arrival asks for the next frame */ }
      else { warm(); if (still.length) { const s = still; still = []; s.forEach((f) => f()); } }
    }
    const ask = () => { if (!raf && !dead) raf = requestAnimationFrame(frame); };
    function changed(ms) { version++; fadeMs = ms == null ? 250 : ms; askLabels = true; ask(); }
    function drawAntique(moving) {
      ctx.globalAlpha = ant.opacity;
      if (!globe) { const f = ant.flat; if (f) ctx.drawImage(f.cv, (f.b[0] - view.cx) * view.k + W / 2, (f.b[1] - view.cy) * view.k + H / 2, f.cv.width / f.s * view.k, f.cv.height / f.s * view.k); }
      else {
        const key = [view.lon, view.lat, view.k, view.ox, view.oy].join();
        if (!antAt) antAt = { cv: newCanvas(4, 4) }; const coarse = moving ? 1 : 0; if (antAt.key !== key || antAt.coarse !== coarse) { const s = coarse ? 0.5 : 1, w = Math.round(W * s), h = Math.round(H * s); if (antAt.cv.width !== w || antAt.cv.height !== h) { antAt.cv.width = w; antAt.cv.height = h; } const x = antAt.cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h); ant.ball(x, globeP(view, w, h, dpr, 1, s), coarse ? 4 : 1); antAt.key = key; antAt.coarse = coarse; }
        ctx.drawImage(antAt.cv, 0, 0, antAt.cv.width, antAt.cv.height, 0, 0, W, H);
      }
      ctx.globalAlpha = 1;
    }

    // ---------- fingers and mouse ----------
    // A tap = one finger that never left a small circle and was never joined by a second one, however long it stayed.
    const ptrs = new Map(); let drag = false, gest = null, trail = [];
    const at = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * (W / (r.width || 1)), (e.clientY - r.top) * (H / (r.height || 1))]; };
    function down(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return; stop(); /* a touch stops a gliding map, and still counts as a tap */ try { cv.setPointerCapture(e.pointerId); } catch {}
      const p = at(e); ptrs.set(e.pointerId, { x: p[0], y: p[1] });
      if (ptrs.size === 1) { gest = { x: p[0], y: p[1], tap: true, slop: (e.pointerType === 'mouse' ? 5 : 10) * dpr }; trail = []; drag = false; } else if (gest) { gest.tap = false; gest.pinch = null; drag = true; }
      ask();
    }
    function move(e) {
      const q = ptrs.get(e.pointerId); if (!q) { cursor(e); return; } const [x, y] = at(e), ox = q.x, oy = q.y;
      if (ptrs.size === 1) {
        if (!drag) { if (Math.hypot(x - gest.x, y - gest.y) < gest.slop) return; drag = true; gest.tap = false; q.x = x; q.y = y; trail = [[e.timeStamp, x, y]]; return; } // start from here, so the map does not jump
        q.x = x; q.y = y; panBy(x - ox, y - oy); trail.push([e.timeStamp, x, y]); if (trail.length > 12) trail.shift(); return;
      }
      q.x = x; q.y = y; const [a, b] = [...ptrs.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, d = Math.max(20 * dpr, Math.hypot(a.x - b.x, a.y - b.y)), g = gest.pinch;
      if (g) { panBy(mx - g.mx, my - g.my); zoomAt(mx, my, view.k * d / g.d); } gest.pinch = { mx, my, d };
    }
    function up(e) {
      const q = ptrs.get(e.pointerId); if (!q) return; ptrs.delete(e.pointerId); if (gest) gest.pinch = null;
      if (ptrs.size) { trail = []; return; } const g = gest, was = drag; gest = null; drag = false; if (e.type === 'pointercancel') { ask(); return; }
      if (g && g.tap) { tap(g.x, g.y, e.pointerType); return; }
      const t = e.timeStamp, past = trail.filter((p) => t - p[0] < 90), a = past[0], b = past[past.length - 1];
      if (was && a && b && b[0] - a[0] > 12 && t - b[0] < 65 && !reduce()) { const n = b[0] - a[0]; let x = (b[1] - a[1]) / n, y = (b[2] - a[2]) / n; const s = Math.hypot(x, y), m = 3.2 * dpr; if (s > m) { x *= m / s; y *= m / s; } if (s > 0.18 * dpr) fling = { x, y }; }
      ask();
    }
    function markAt(x, y, reach) { // the nearest marker group under a finger
      let best = null, bd = Infinity; for (const m of marks.values()) { if (!m.onTap) continue; for (const g of m.groups || []) { const s = toScreen(g.lon, g.lat); if (!s) continue; const d = Math.hypot(s[0] - x, s[1] - y); if (d < Math.max(reach, g.r + 4) * dpr && d < bd) { bd = d; best = { m, g }; } } } return best;
    }
    function tap(x, y, kind) {
      const hit = markAt(x, y, kind === 'mouse' ? 13 : 22);
      if (hit) {
        const l = hit.g.list; if (l.length === 1) return hit.m.onTap(l[0], l); const lon0 = l[0].lon, dx = l.map((p) => wrap(p.lon - lon0)), la = l.map((p) => p.lat), w = Math.min(...dx), e = Math.max(...dx), s = Math.min(...la), n = Math.max(...la);
        const wide = Math.max((e - w) * Math.cos(s * D), n - s) * D * U; if (wide * maxK() * 0.4 < 60 * dpr) return hit.m.onTap(l[0], l); // stacked on one spot
        const m = Math.max(0.02, (e - w) * 0.15, (n - s) * 0.15); return fit([[lon0 + w - m, s - m], [lon0 + e + m, n + m]], 600);
      }
      const ll = toMap(x, y); if (ll && opts.onTap) opts.onTap(ll[0], ll[1]);
    }
    function cursor(e) { if (e.pointerType === 'mouse') { const p = at(e); cv.style.cursor = markAt(p[0], p[1], 13) ? 'pointer' : ''; } }
    function onWheel(e) { e.preventDefault(); if (anim) stop(); fling = null; const p = at(e), d = e.deltaY * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 300 : 1), from = wheel ? wheel.k : view.k; wheel = { x: p[0], y: p[1], k: clamp(from * Math.exp(-clamp(d, -300, 300) * (e.ctrlKey ? 0.01 : 0.0022)), minK(), maxK()) }; ask(); }
    function onKey(e) {
      const s = 70 * dpr, mv = { ArrowLeft: [s, 0], ArrowRight: [-s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key]; if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (mv) { stop(); panBy(...mv); } else if (e.key === '+' || e.key === '=') zoomBy(1.6, 200); else if (e.key === '-' || e.key === '_') zoomBy(1 / 1.6, 200); else return; e.preventDefault();
    }
    function zoomBy(f, ms) { if (globe && view.k * f > fitK() * 330) api.setGlobe(false); const g = getView(); goTo(aim(g.lon, g.lat, clamp(view.k * f, minK(), maxK())), ms == null ? 250 : ms); }
    const evs = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['lostpointercapture', (e) => { if (ptrs.has(e.pointerId)) up({ pointerId: e.pointerId, type: 'pointercancel' }); }], ['wheel', onWheel, { passive: false }], ['keydown', onKey], ['contextmenu', (e) => { if (ptrs.size) e.preventDefault(); }]];
    for (const [n, f, o] of evs) cv.addEventListener(n, f, o);

    // ---------- size ----------
    let first = opts.view || null;
    function resize() {
      if (dead) return; const r = el.getBoundingClientRect(), w0 = W, h0 = H, d0 = dpr, g = W ? getView() : null; dpr = clamp(window.devicePixelRatio || 1, 1, 2.75);
      const w = Math.round(el.clientWidth * dpr), h = Math.round(el.clientHeight * dpr); if (!w || !h || !r.width) return; if (w === w0 && h === h0 && dpr === d0) return;
      W = w; H = h; cv.width = w; cv.height = h; pool.length = 0; old = fade = job = front = null; scratch = antAt = null; if (d0 !== dpr) sprites.clear(); for (const m of marks.values()) m.groups = null;
      if (!g) { const [px, py] = padMid(); view.ox = px; view.oy = py; view.k = globe ? ballK() : H < W ? fitK() : Math.max(fitK(), Math.min(fitK() * 6, (H - (pad.top + pad.bottom) * dpr) / (2 * WY) * 0.985)); tidy(); /* on an upright phone the world fills the height and runs off the sides */ if (first) { const f = first; first = null; if (f.fit) fit(f.fit); else setView({ ...f, ms: 0 }); } } else { const a = { ...anim }; Object.assign(view, aim(g.lon, g.lat, g.zoom * fitK())); tidy(); if (a.end) anim = null; }
      askLabels = true; moved = 0; frame();
    }

    // ---------- today's world ----------
    function setWorld(w) {
      if (dead || !w) return; const t = w.topo || w, L = (n, split) => layerOf(t, n, split, w.seam, true);
      world = { land: L('land', true), countries: L('countries'), states: L('states'), lakes: L('lakes') }; world.T = world.countries.T;
      for (const l of [world.countries, world.states]) if (!l.byId) l.byId = new Map(l.feats.map((f) => [f.id, f]));
      const cs = world.countries; if (!cs.small) cs.small = cs.feats.filter((f) => cs.cap(f)[3] < 0.07); // only these can ever shrink to a dot
      const src = world.land.feats.length ? world.land : null; world.coast = src ? src.arcs(() => true) : world.countries.arcs((u) => u.length === 1); world.inner = world.countries.arcs((u) => u.length > 1); world.inStates = world.states.arcs((u) => u.length > 1);
      changed(0);
    }

    // ---------- the calls others use ----------
    const api = {
      el, canvas: cv, setView, getView, fit, zoomBy, resize,
      pad(p) { Object.assign(pad, { top: 0, right: 0, bottom: 0, left: 0 }, p || {}); askLabels = true; ask(); },
      setGlobe(on) {
        on = !!on; if (on === globe) return; if (!W) { globe = on; return; } const g = getView(); stop(); const snap = newCanvas(W, H); snap.getContext('2d').drawImage(cv, 0, 0); globe = on; job = old = fade = null; front = null;
        Object.assign(view, aim(g.lon, g.lat, on ? (g.zoom < 3.4 ? ballK() : g.zoom * fitK()) : Math.max(fitK(), view.k <= ballK() * 1.05 ? fitK() : view.k))); tidy(); for (const m of marks.values()) m.groups = null; shown = []; moved = 0; snapFade(snap); changed(0);
      },
      isGlobe: () => globe,
      spin(s) { spin = reduce() ? 0 : s || 0; ask(); },
      layer(name, s) {
        if (!s) { if (!layers.delete(name)) return; changed(); return; }
        const topo = s.topo && s.topo.topo ? s.topo.topo : s.topo, cur = layers.get(name); if (!topo || !topo.objects) return; const w = G() && G().get('world'), L = layerOf(topo, s.object || 'p', false, w && w.topo === topo ? w.seam : null, w && w.topo === topo);
        if (cur && cur.L === L && cur.style === (s.style || stateStyle) && cur.modern === s.modern) return; const style = s.style || stateStyle;
        layers.set(name, { name, L, style, modern: s.modern, topo, object: s.object || 'p', groups() { // border lines, sorted by how sure they are; each shared border is drawn once
          if (this.g) return this.g; const by = new Map();
          for (const [i, u] of L.users) {
            if (L.T.seam.has(i)) continue; let v = 3, own = null; for (const k of u) { const f = L.feats[k], st = style(f.p, f.id) || {}; v = Math.min(v, f.p.v || 3); if (st.line) own = st; }
            const key = own ? own.line + own.width + (own.dash || '') : v + (u.length > 1 ? 'in' : 'out'); let q = by.get(key);
            if (!q) by.set(key, (q = own ? { ids: [], color: own.line, width: own.width || 1.2, dash: own.dash } : { ids: [], color: css.text, width: v === 1 ? 1.1 : 1.3, alpha: (v === 1 ? 0.45 : v === 2 ? 0.6 : 0.75) * (u.length > 1 ? 1 : 0.6), dash: v === 1 ? [1.5, 4.5] : v === 2 ? [5, 3.5] : null })); q.ids.push(i);
          }
          return (this.g = [...by.values()]);
        } });
        if (s.quick) { quickTill = now() + 220; setTimeout(ask, 240); } else quickTill = 0; changed(s.fade == null ? 400 : s.fade);
      },
      base(b) { Object.assign(base, b); changed(200); },
      labels(on) { labelsOn = !!on; askLabels = true; ask(); },
      pin(id, p) { if (p) { const o = pins.get(id); pins.set(id, { ...p, t: o && o.lon === p.lon && o.lat === p.lat ? o.t : now() }); } else pins.delete(id); askLabels = true; ask(); },
      markers(id, list, onTap) { if (list && list.length) marks.set(id, { list, onTap, groups: null }); else marks.delete(id); askLabels = true; ask(); },
      line(id, pts, o = {}) {
        if (!pts || pts.length < 2) { lines.delete(id); ask(); return; } let p = pts; if (o.arc) p = pts.slice(1).flatMap((b, i) => { const s = M().between(pts[i], b, 64); return i ? s.slice(1) : s; });
        if (o.part != null && o.part < 1) { const n = Math.max(0, o.part) * (p.length - 1), j = Math.floor(n), q = n - j, e = p[j + 1] && [wrap(p[j][0] + wrap(p[j + 1][0] - p[j][0]) * q), p[j][1] + (p[j + 1][1] - p[j][1]) * q]; p = [...p.slice(0, j + 1), ...(e ? [e] : [])]; if (p.length < 2) p = [p[0], p[0]]; }
        if (o.fill && (p[0][0] !== p[p.length - 1][0] || p[0][1] !== p[p.length - 1][1])) p = [...p, p[0]]; const m = M().between(pts[0], pts[pts.length - 1], 2);
        lines.set(id, { ...o, pts: { flat: Float64Array.from(p.flat()) }, mid: pts.length === 2 ? m[1] || m[0] : pts[pts.length >> 1] }); if (o.name) { askLabels = true; } ask();
      },
      glow(g) { glow = g && Object.keys(g).length ? { ...g } : null; changed(350); },
      antique(map, opacity) {
        const o = opacity == null ? 0.75 : clamp(+opacity, 0, 1); if (!map) { ant = antAt = null; ask(); return true; } if (!map.fit || map.fit.length < 3) { ant = antAt = null; ask(); return false; } if (ant && ant.map === map) { ant.opacity = o; ask(); return true; }
        const mine = (ant = { map, opacity: o, bad: true }); antAt = null; const img = new Image(); img.decoding = 'async';
        img.onload = () => { if (dead || ant !== mine) return; const a = new Antique({ ...map, w: map.w || img.naturalWidth, h: map.h || img.naturalHeight }, img); a.map = map; a.opacity = mine.opacity; if (!a.bad) a.gen = a.build(); ant = a; ask(); if (mine.then) mine.then(a.bounds); };
        img.onerror = () => { if (ant === mine) ant = null; if (mine.then) mine.then(null); };
        img.src = G() && G().asset ? G().asset(map.img) : map.img; api.antiqueReady = new Promise((r) => { mine.then = r; }); return true;
      },
      at(lon, lat) {
        const h = M().hits, w = world && world.T.topo, one = (n, k) => { const g = w && h(w, n, lon, lat)[0]; return g ? { key: k + g.id, id: g.id, name: (g.properties || {}).n } : null; }, b = layers.get('borders');
        return { country: one('countries', 'c:'), state: one('states', 's:'), historic: b ? h(b.topo, b.object, lon, lat).map((g) => { const p = g.properties || {}; return { name: p.n, w: p.w, from: p.f, to: p.t, v: p.v, own: p.own === 1 || p.own === true, id: g.id }; }) : [], disputed: disputedAt(lon, lat) };
      },
      scale(on) { scaleOn = !!on; ask(); }, ruler: () => ruler(110),
      toScreen(lon, lat) { const s = toScreen(lon, lat); return s && [s[0] / dpr, s[1] / dpr]; }, toMap: (x, y) => toMap(x * dpr, y * dpr),
      refresh() { theme(); for (const l of layers.values()) l.g = null; changed(150); },
      palette: () => ({ id: used.id, asked: asked.id, kind: used.kind, dark: used.dark, ...css }),
      stats: () => ({ style: used.id, pic: (front && front.pic) || '', missed: front ? front.missed || 0 : 0, gl: !!(orb.gl && !orb.lost), tiles: picNow(false) ? [...picNow(false).tiles.values()].filter((t) => t.bmp).length : 0, sheets, frames: times.slice(), quality, size: [W, H, dpr], zoom: view.k / (fitK() || 1), shown: shown.length }), clearStats() { times.length = 0; },
      settled: () => new Promise((r) => { still.push(r); ask(); }),
      destroy() { dead = true; liveMaps.delete(onStyle); allMaps.delete(api); clearTimeout(soon); cancelAnimationFrame(raf); ro.disconnect(); for (const [n, f, o] of evs) cv.removeEventListener(n, f, o); cv.width = cv.height = 1; pool.forEach((c) => { c.width = c.height = 1; }); pool.length = 0; front = old = low = ant = null; sprites.clear(); cv.remove(); el.classList.remove('gmap'); },
    };
    function snapFade(snap) { snap.className = 'gmap-canvas gmap-snap'; el.append(snap); snap.animate ? (snap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease-out', fill: 'forwards' }).onfinish = () => snap.remove()) : snap.remove(); }
    const onStyle = (re) => { if (dead) return; if (re) { theme(); for (const l of layers.values()) l.g = null; changed(250); } else ask(); }; // the style changed, or a picture came in
    liveMaps.add(onStyle); allMaps.add(api);
    theme(); const ro = new ResizeObserver(() => resize()); ro.observe(el); resize();
    const ready = G() && G().get('world'); if (ready) setWorld(ready); else if (G()) G().need(['world']).then((r) => setWorld(r.world));
    if (G()) { const d = G().get('disputed'); if (d) setDisputed(d); else G().need(['disputed']).then((r) => setDisputed(r && r.disputed)); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!dead) { sprites.clear(); askLabels = true; ask(); } });
    live = true; return api;
  }

  // the colours of the style in use, for the page around the map: { id, asked, kind, text, shade, line, land, sea, ... }
  function palette() { for (const m of allMaps) return m.palette(); return { id: used.id, asked: asked.id, kind: used.kind, dark: used.dark }; }
  window.GeoMap = { create, stateColor, stateStyle, project, unproject, STYLES, PINS, maps: () => [...allMaps], style, forget, styles: () => hdIndex().then(() => STYLES), palette };
})();
