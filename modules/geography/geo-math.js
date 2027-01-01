// GEOGRAPHY map maths. Pure: no page needed, also loads in Node. One global: GeoMath.
//   Points are [lon, lat] or { lon, lat }, in degrees. All distances are miles along the globe.
//   A "shape" is: a key into data/world.js ('c:EGY' country, 's:US-CO' state), a GeoJSON geometry or feature,
//   or an array of rings. Country edges are taken as drawn (straight in longitude/latitude between two points).
//
//   miles(a, b)                     great-circle distance
//   inside(shape, lon, lat)         true/false. Right across the date line and around Antarctica, whichever way rings are wound
//   toShape(shape, lon, lat)        0 inside, otherwise miles to the nearest edge
//   toLine(line, lon, lat)          miles to the nearest part of [[lon,lat],...] (or a list of such lines)
//   distance(item, lon, lat)        miles for a place item: the smallest of shape, line and point. `rad` = a circle that counts as a hit,
//                                   beyond it the miles are counted from its rim. A pin in a disputed area counts for each claimant
//   score(d, D)                     5000 * exp(-10 d / D), rounded. D = diagonal() of the map in play, default the whole world (9269 mi)
//   diagonal([[w,s],[e,n]])         D for a smaller map
//   hits(topo, object, lon, lat)    the TopoJSON geometries under a point (fast: every shared border is walked once)
//   useWorld(world)                 hand over data/world.js by hand (Node, tests). In the page GEO.get('world') is used by itself
//   between(a, b, n)                n+1 points along the great circle
//   yearText(y)                     '1200 BC', 'AD 117', '1914'. There is no year 0: a moving slider that passes it reads 1 BC or AD 1
(() => {
  const root = typeof window !== 'undefined' ? window : globalThis;
  const nodeRequire = typeof require === 'function' ? require : null; // (this name, or the web-demo builder takes the file for a Node one and skips it)
  const vendor = () => root.GeoVendor || (nodeRequire ? nodeRequire('./vendor.js') : null);
  const RAD = Math.PI / 180, EARTH = 3958.7613, WORLD = 9269;
  const lonOf = (p) => (Array.isArray(p) ? p[0] : p.lon), latOf = (p) => (Array.isArray(p) ? p[1] : p.lat);
  const wrap = (d) => ((d + 180) % 360 + 360) % 360 - 180; // -180 .. 180
  const vec = (lon, lat) => { const c = Math.cos(lat * RAD); return [c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)]; };

  function miles(a, b) {
    const y1 = latOf(a) * RAD, y2 = latOf(b) * RAD;
    const s = Math.sin((y2 - y1) / 2), t = Math.sin((lonOf(b) - lonOf(a)) * RAD / 2);
    return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(s * s + Math.cos(y1) * Math.cos(y2) * t * t)));
  }

  // ---------- shapes ----------
  let world = null, index = null;
  function useWorld(w) { world = w && w.topo ? w.topo : w; index = null; }
  function worldIndex() {
    const G = root.GEO, w = G && G.get && G.get('world');
    if (w && w.topo && w.topo !== world && !index) world = w.topo;
    if (index || !world) return index;
    index = new Map();
    for (const [key, name] of [['c:', 'countries'], ['s:', 'states']]) for (const g of (world.objects[name] || { geometries: [] }).geometries) if (g.id != null) index.set(key + g.id, g);
    return index;
  }
  const made = new Map(); // 'c:EGY' -> polygons, kept only for the shapes that are asked for
  let madeFor = null;
  function polygons(shape) { // -> [[ring, ...], ...]
    if (!shape) return null;
    if (typeof shape === 'string') {
      const ix = worldIndex(), g = ix && ix.get(shape);
      if (!g) return null;
      if (madeFor !== world) { made.clear(); madeFor = world; }
      if (!made.has(shape)) made.set(shape, polygons(vendor().topo.feature(world, g).geometry));
      return made.get(shape);
    }
    if (shape.type === 'Feature') return polygons(shape.geometry);
    if (shape.type === 'FeatureCollection') return shape.features.flatMap((f) => polygons(f) || []);
    if (shape.type === 'GeometryCollection') return shape.geometries.flatMap((g) => polygons(g) || []);
    if (shape.type === 'Polygon') return [shape.coordinates];
    if (shape.type === 'MultiPolygon') return shape.coordinates;
    if (Array.isArray(shape) && Array.isArray(shape[0]) && Array.isArray(shape[0][0])) return [shape];
    return null;
  }
  // Walk from the point straight north along its meridian and count the edges crossed: odd = inside.
  // Works for rings cut at the date line and for a ring that runs round the South Pole. (Nothing on our maps contains the North Pole.)
  function crossings(pts, lon, lat) {
    let n = 0, a = wrap(pts[0][0] - lon), y = pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      const b = wrap(pts[i][0] - lon), z = pts[i][1];
      if ((a < 0) !== (b < 0) && Math.abs(a - b) < 180 && (y > lat || z > lat) && y + (z - y) * a / (a - b) > lat) n++;
      a = b; y = z;
    }
    return n;
  }
  function crossFlat(v, lon, lat) { // the same for a flat [lon, lat, lon, lat, ...] list
    let n = 0, a = wrap(v[0] - lon), y = v[1];
    for (let i = 2; i < v.length; i += 2) {
      let b = v[i] - lon; if (b >= 180) b -= 360; else if (b < -180) b += 360;
      const z = v[i + 1];
      if ((a < 0) !== (b < 0) && (y > lat || z > lat) && Math.abs(a - b) < 180 && y + (z - y) * a / (a - b) > lat) n++;
      a = b; y = z;
    }
    return n;
  }
  function inside(shape, lon, lat) {
    const ps = polygons(shape); if (!ps) return false;
    for (const p of ps) { let n = 0; for (const r of p) n += crossings(r, lon, lat); if (n & 1) return true; }
    return false;
  }

  // ---------- nearest part of a line ----------
  const vecs = new WeakMap();
  function asVecs(line) {
    let v = vecs.get(line);
    if (!v) { v = new Float64Array(line.length * 3); line.forEach((p, i) => v.set(vec(lonOf(p), latOf(p)), i * 3)); vecs.set(line, v); }
    return v;
  }
  const angle = (ax, ay, az, p) => { const x = ax - p[0], y = ay - p[1], z = az - p[2]; return 2 * Math.asin(Math.min(1, Math.sqrt(x * x + y * y + z * z) / 2)); };
  function toPath(line, lon, lat) {
    if (!line || !line.length) return Infinity;
    const p = vec(lon, lat), v = asVecs(line);
    let best = angle(v[0], v[1], v[2], p);
    for (let i = 3; i < v.length; i += 3) {
      const ax = v[i - 3], ay = v[i - 2], az = v[i - 1], bx = v[i], by = v[i + 1], bz = v[i + 2];
      best = Math.min(best, angle(bx, by, bz, p));
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, nn = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (nn < 1e-12) continue;
      // is the foot of the perpendicular between a and b?
      const s = (ny * az - nz * ay) * p[0] + (nz * ax - nx * az) * p[1] + (nx * ay - ny * ax) * p[2];
      const t = (by * nz - bz * ny) * p[0] + (bz * nx - bx * nz) * p[1] + (bx * ny - by * nx) * p[2];
      if (s > 0 && t > 0) best = Math.min(best, Math.asin(Math.min(1, Math.abs(nx * p[0] + ny * p[1] + nz * p[2]) / nn)));
    }
    return best * EARTH;
  }
  function toLine(line, lon, lat) {
    if (!line || !line.length) return Infinity;
    return Array.isArray(line[0][0]) ? Math.min(...line.map((l) => toPath(l, lon, lat))) : toPath(line, lon, lat);
  }
  function toShape(shape, lon, lat) {
    const ps = polygons(shape); if (!ps) return Infinity;
    if (inside(shape, lon, lat)) return 0;
    let best = Infinity;
    for (const p of ps) for (const r of p) best = Math.min(best, toPath(r, lon, lat));
    return best;
  }

  function distance(item, lon, lat) {
    const rad = item.rad || 0;
    let d = item.shape ? toShape(item.shape, lon, lat) : Infinity;
    if (d > 0 && item.line) d = Math.min(d, toLine(item.line, lon, lat) - rad);
    if (d > 0 && item.lat != null && item.lon != null && (d === Infinity || rad)) d = Math.min(d, miles(item, [lon, lat]) - rad);
    // an area two countries claim (data/disputed.js) counts for each country it names. Not loaded = no difference
    const quarrels = d > 0 && typeof item.shape === 'string' && root.GEO && root.GEO.get && root.GEO.get('disputed');
    if (quarrels) for (const a of quarrels.areas || []) if ((a.for || []).includes(item.shape)) for (const r of a.poly || []) d = Math.min(d, toShape([r], lon, lat));
    return Math.max(0, d);
  }
  const score = (d, D) => (Number.isFinite(d) ? Math.round(5000 * Math.exp(-10 * Math.max(0, d) / (D || WORLD))) : 0);
  function diagonal(b) {
    const [[w, s], [e, n]] = b, span = e >= w ? e - w : e + 360 - w;
    if (span >= 350) return WORLD;
    const mid = (s + n) / 2, wide = Math.min(180, span) * RAD * EARTH * Math.cos(mid * RAD), tall = (n - s) * RAD * EARTH;
    return Math.min(WORLD, Math.hypot(wide, tall));
  }

  // ---------- TopoJSON lookups ----------
  const boxes = new WeakMap(); // topology -> decoded arcs, each a flat [lon, lat, lon, lat, ...]
  function arcsOf(topo) {
    let d = boxes.get(topo);
    if (!d) {
      const tr = topo.transform, kx = tr ? tr.scale[0] : 1, ky = tr ? tr.scale[1] : 1, tx = tr ? tr.translate[0] : 0, ty = tr ? tr.translate[1] : 0;
      d = topo.arcs.map((arc) => {
        const a = new Float32Array(arc.length * 2); let x = 0, y = 0, j = 0;
        for (const p of arc) { if (tr) { x += p[0]; y += p[1]; } else { x = p[0]; y = p[1]; } a[j++] = x * kx + tx; a[j++] = y * ky + ty; }
        return a;
      });
      boxes.set(topo, d);
    }
    return d;
  }
  function hits(topo, object, lon, lat) {
    lon = wrap(lon);
    const obj = topo && topo.objects[object || 'p']; if (!obj) return [];
    const arcs = arcsOf(topo), odd = new Int8Array(arcs.length).fill(-1);
    const parity = (ring) => { let n = 0; for (const i of ring) { const k = i < 0 ? ~i : i; if (odd[k] < 0) odd[k] = crossFlat(arcs[k], lon, lat) & 1; n ^= odd[k]; } return n; };
    const out = [];
    for (const g of obj.geometries || [obj]) {
      const ps = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
      for (const p of ps) { let n = 0; for (const r of p) n ^= parity(r); if (n) { out.push(g); break; } }
    }
    return out;
  }

  function between(a, b, n = 48) {
    const p = vec(lonOf(a), latOf(a)), q = vec(lonOf(b), latOf(b)), w = miles(a, b) / EARTH, out = [];
    if (w < 1e-9) return [[lonOf(a), latOf(a)], [lonOf(b), latOf(b)]];
    const sw = Math.sin(w);
    for (let i = 0; i <= n; i++) {
      const t = i / n, k = sw < 1e-9 ? 1 - t : Math.sin((1 - t) * w) / sw, m = sw < 1e-9 ? t : Math.sin(t * w) / sw;
      const x = p[0] * k + q[0] * m, y = p[1] * k + q[1] * m, z = p[2] * k + q[2] * m;
      out.push([Math.atan2(y, x) / RAD, Math.atan2(z, Math.hypot(x, y)) / RAD]);
    }
    return out;
  }
  function yearText(y) { y = Math.round(y) || (y < 0 ? -1 : 1); return y < 0 ? -y + ' BC' : y < 1000 ? 'AD ' + y : String(y); }

  const GeoMath = { miles, inside, toShape, toLine, distance, score, diagonal, hits, arcsOf, useWorld, between, yearText, wrap, polygons, EARTH, WORLD };
  root.GeoMath = GeoMath;
  if (typeof module !== 'undefined' && module.exports) module.exports = GeoMath;
})();
