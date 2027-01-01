// Tests for the map maths. Run: node modules/geography/test-map.js      (no window, no network)
// Uses data/world.js and data/borders when they exist; a few small made-up shapes cover the rules either way.
const path = require('path'), fs = require('fs');
const GEO = require('./core.js'), V = require('./vendor.js'), M = require('./geo-math.js');
let ok = 0, bad = 0;
const t = (name, pass, got) => { if (pass) ok++; else { bad++; console.log('FAIL', name, got === undefined ? '' : got); } };
const near = (name, got, want, tol) => t(`${name}: want ${want} +- ${tol}`, Math.abs(got - want) <= tol, got);

// ---------- distances (reference: published great-circle distances) ----------
const NY = [-74.006, 40.7128], LON = [-0.1278, 51.5074], SYD = [151.2093, -33.8688], LA = [-118.2437, 34.0522], TOK = [139.6917, 35.6895];
near('New York to London', M.miles(NY, LON), 3461, 8);
near('Los Angeles to Tokyo', M.miles(LA, TOK), 5477, 15);
near('London to Sydney', M.miles(LON, SYD), 10560, 20);
near('a quarter of the world', M.miles([0, 0], [90, 0]), 6218, 3);
near('across the date line', M.miles([179.5, 0], [-179.5, 0]), 69.1, 0.1);
near('pole to pole', M.miles([0, 90], [33, -90]), 12437, 3);
t('same spot is 0', M.miles(NY, NY) === 0);
t('objects work too', M.miles({ lon: NY[0], lat: NY[1] }, LON) === M.miles(NY, LON));

// ---------- scoring ----------
t('0 miles = 5000', M.score(0) === 5000);
near('640 miles is about half', M.score(640), 2507, 5);
near('1000 miles', M.score(1000), 1700, 3);
t('the far side of the world is 0', M.score(12000) === 0);
t('a smaller map is stricter', M.score(300, 2000) < M.score(300));
t('no distance = no points', M.score(Infinity) === 0);
near('diagonal of Europe', M.diagonal([[-11, 35], [40, 71]]), 3150, 150);
t('diagonal of the world', M.diagonal([[-180, -90], [180, 90]]) === 9269);
near('diagonal across the date line', M.diagonal([[170, -10], [-170, 10]]), 1954, 10);

// ---------- made-up shapes ----------
const box = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const poly = (...rings) => ({ type: 'Polygon', coordinates: rings });
t('inside a box', M.inside(poly(box(0, 0, 10, 10)), 5, 5));
t('outside a box', !M.inside(poly(box(0, 0, 10, 10)), 5, 15) && !M.inside(poly(box(0, 0, 10, 10)), 15, 5) && !M.inside(poly(box(0, 0, 10, 10)), -175, 5));
t('winding does not matter', M.inside(poly(box(0, 0, 10, 10).reverse()), 5, 5));
t('a hole is outside', !M.inside(poly(box(0, 0, 10, 10), box(4, 4, 6, 6)), 5, 5) && M.inside(poly(box(0, 0, 10, 10), box(4, 4, 6, 6)), 2, 2));
const dateBox = poly([[170, -10], [180, -10], [-170, -10], [-170, 10], [180, 10], [170, 10], [170, -10]]);
for (const x of [171, 179.9, 180, -180, -179.9, -171]) t('over the date line at ' + x, M.inside(dateBox, x, 0));
t('not just past it', !M.inside(dateBox, -169, 0) && !M.inside(dateBox, 169, 0) && !M.inside(dateBox, 0, 0));
const cap = []; for (let x = -180; x <= 180; x += 10) cap.push([x, -70]);
const closedCap = poly([...cap, [180, -90], [-180, -90], [-180, -70]]); // the way shapefiles draw Antarctica
const openCap = poly(cap);                                              // the way stitched TopoJSON draws it
for (const [n, c] of [['closed', closedCap], ['stitched', openCap]]) {
  t(n + ' polar cap holds the pole', M.inside(c, 0, -90) && M.inside(c, 123, -80) && M.inside(c, -180, -75) && M.inside(c, 180, -75));
  t(n + ' polar cap ends at its coast', !M.inside(c, 50, -60) && !M.inside(c, 50, 80));
}
near('miles to a box edge', M.toShape(poly(box(0, -10, 10, 10)), 20, 0), 691, 1);
near('miles to a box across the date line', M.toShape(dateBox, -165, 0), 345.5, 1);
t('0 inside', M.toShape(dateBox, 180, 3) === 0);
near('line: nearest part, not nearest corner', M.toLine([[-10, 0], [10, 0]], 1, 5), 345.5, 1);
near('line: past its end', M.toLine([[-10, 0], [10, 0]], 15, 0), 345.5, 1);
near('several lines', M.toLine([[[-10, 0], [10, 0]], [[0, 4], [1, 4]]], 0.5, 5), 69.1, 0.5);

// ---------- place items ----------
t('point item', Math.abs(M.distance({ lat: 40.7128, lon: -74.006 }, ...LON) - M.miles(NY, LON)) < 1e-6);
t('rad = a hit', M.distance({ lat: 0, lon: 0, rad: 100 }, 1, 0) === 0);
near('rad: counted from the rim', M.distance({ lat: 0, lon: 0, rad: 100 }, 2, 0), 38.2, 0.2);
near('line item', M.distance({ lat: 0, lon: 0, line: [[-10, 0], [10, 0]] }, 5, 1), 69.1, 0.1);
t('unknown shape falls back to the point', Math.abs(M.distance({ shape: 'c:XXX', lat: 0, lon: 0 }, 1, 0) - 69.1) < 0.1);

// ---------- years ----------
t('years read right', M.yearText(-1200) === '1200 BC' && M.yearText(-1) === '1 BC' && M.yearText(117) === 'AD 117' && M.yearText(1914) === '1914' && !/^0| 0/.test(M.yearText(0)));

// ---------- great circle points ----------
const gc = M.between(NY, LON, 10);
t('arc starts and ends right', M.miles(gc[0], NY) < 0.01 && M.miles(gc[10], LON) < 0.01);
near('arc halfway', M.miles(gc[5], NY), M.miles(NY, LON) / 2, 0.5);

function loadD3([geo, arr]) { const a = {}, g = {}; new Function('exports', 'module', fs.readFileSync(arr, 'utf8')).call({}, a, {}); new Function('exports', 'module', 'require', fs.readFileSync(geo, 'utf8')).call({}, g, {}, () => a); return g; }
// ---------- the real world file ----------
const dirs = [path.join(__dirname, 'data'), process.env.GEO_TEST_DATA].filter(Boolean);
const load = (id) => { for (const d of dirs) { const f = path.join(d, id + '.js'); if (fs.existsSync(f)) { require(f); return GEO.get(id); } } return null; };
globalThis.GEO = GEO;
const world = load('world');
if (world) {
  M.useWorld(world);
  const at = (lon, lat) => M.hits(world.topo, 'countries', lon, lat).map((g) => g.id).join();
  for (const [id, lon, lat] of [['EGY', 31.2, 30], ['FRA', 2.35, 48.85], ['BRA', -47.9, -15.8], ['RUS', 37.6, 55.75], ['RUS', 175, 67], ['RUS', -175, 67], ['FJI', 178, -17.8], ['FJI', 179.3, -16.6], ['ATA', 0, -89.9], ['ATA', 100, -75], ['ATA', -179, -85], ['USA', -98, 39], ['USA', -150, 65],
    ['LSO', 28.2, -29.6], ['ZAF', 25, -29], ['MNG', 103, 47], ['AUS', 134, -25], ['ISL', -18.5, 65], ['NZL', 175.5, -39], ['IDN', 113, -1], ['ISR', 34.9, 31.5]]) {
    t(`${lon},${lat} is ${id}`, at(lon, lat) === id, at(lon, lat)); t(`inside(c:${id})`, M.inside('c:' + id, lon, lat));
  }
  for (const [lon, lat] of [[-30, 30], [0, 0], [180, 0], [-120, -40], [0, 89], [60, -50]]) t(`open sea at ${lon},${lat}`, at(lon, lat) === '', at(lon, lat));
  // the same answers as d3-geo's own (slower) test, on a spread of points. d3 is not shipped: this part only runs when GEO_PKG names the folder with the unpacked packages
  const d3f = ['d3-geo-3.1.2/dist/d3-geo.min.js', 'd3-array-3.2.5/dist/d3-array.min.js'].map((f) => path.join(process.env.GEO_PKG || '', f)), d3 = d3f.every(fs.existsSync) ? loadD3(d3f) : null;
  const fc = !d3 ? [] : V.topo.feature(world.topo, world.topo.objects.countries).features.filter((f) => f.geometry); let diff = 0, n = 0;
  if (d3) for (let lat = -84; lat <= 84; lat += 7) for (let lon = -179; lon < 180; lon += 9) {
    n++; const mine = M.hits(world.topo, 'countries', lon + 0.137, lat + 0.211).map((g) => g.id).sort().join();
    const theirs = fc.filter((f) => d3.geoContains(f, [lon + 0.137, lat + 0.211])).map((f) => f.id).sort().join(); if (mine !== theirs) diff++;
  }
  if (d3) t(`same answer as d3 on ${n} points`, diff <= 2, diff + ' differ');
  near('Berlin guess for France', M.toShape('c:FRA', 13.4, 52.5), 320, 60);
  near('Hawaii guess for Fiji, over the date line', M.toShape('c:FJI', -157.8, 21.3), 3100, 150);
  const t0 = performance.now(); for (let i = 0; i < 50; i++) M.hits(world.topo, 'countries', i, 40); t('country lookup under 5 ms', (performance.now() - t0) / 50 < 5, (performance.now() - t0) / 50);
  t('unknown key is no shape', M.toShape('c:XXX', 0, 0) === Infinity && !M.inside('c:XXX', 0, 0));
} else console.log('(data/world.js is not here yet: those checks were skipped)');

const bi = load('borders/index');
if (bi) {
  const years = bi.years; t('border years run forward', years.every((y, i) => !i || y > years[i - 1]));
  const who = (y, lon, lat) => { const yy = years.filter((k) => k <= y).pop(), b = load(bi.files[yy]); return M.hits(b.topo, 'p', lon, lat).map((g) => g.properties.n).join(' / '); };
  t('Rome held Paris in 117', /rom/i.test(who(117, 2.35, 48.85)), who(117, 2.35, 48.85));
  t('Rome held Alexandria in 117', /rom/i.test(who(117, 30.2, 31.0)), who(117, 30.2, 31.0));
}
console.log(`${ok} passed, ${bad} failed`);
process.exitCode = bad ? 1 : 0;
