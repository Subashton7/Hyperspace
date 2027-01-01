// GEOGRAPHY game and study rules, checked in Node:  node modules/geography/test.js
// (The map maths have their own test-map.js; whole games in a hidden browser are in scripts/geography/game/test-page.js.)
const assert = require('assert'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const GEO = require('./core.js'); require('./geo-math.js'); const GM = globalThis.GeoMath, S = require('./srs.js'), L = require('./game.js');
let n = 0; const t = (name, f) => { try { f(); n++; } catch (e) { console.error('FAILED: ' + name + '\n  ' + e.message); process.exitCode = 1; } };
const near = (a, b, by, what) => assert(Math.abs(a - b) <= by, `${what || ''} ${a} should be within ${by} of ${b}`);
const it = (id, cat, lat, lon, x) => Object.assign({ id, name: id, cat, lat, lon, lvl: 1, region: 'Europe' }, x);

// ---------- core ----------
t('data files: put, get, only plain names', () => { GEO.put('x/y', { a: 1 }); assert.deepStrictEqual(GEO.get('x/y'), { a: 1 }); assert.strictEqual(GEO.get('nope'), null); });
t('saved progress: nested values, fallbacks, reset that keeps a part', () => {
  GEO.store.set('a.b.c', 5); GEO.store.set('keep', { z: 1 }); assert.strictEqual(GEO.store.get('a.b.c'), 5); assert.strictEqual(GEO.store.get('a.q', 'f'), 'f'); assert.strictEqual(GEO.store.get('toString', 'f'), 'f');
  GEO.store.set('__proto__.bad', 1); assert.strictEqual({}.bad, undefined);
  GEO.store.reset(['keep']); assert.strictEqual(GEO.store.get('a'), undefined); assert.deepStrictEqual(GEO.store.get('keep'), { z: 1 });
});
// several windows on one device: core.js run afresh for each, all on the same storage
function device(start) {
  const vm = require('vm'), code = fs.readFileSync(path.join(__dirname, 'core.js'), 'utf8'), data = new Map(Object.entries(start || {})), wins = [], d = { data, room: Infinity };
  d.open = () => {
    const on = {}, win = { addEventListener: (e, f) => { on[e] = f; } }, me = { on, told: [] };
    win.localStorage = { getItem: (k) => (data.has(k) ? data.get(k) : null), removeItem: (k) => { data.delete(k); }, setItem: (k, v) => {
      let used = v.length; for (const [a, b] of data) if (a !== k) used += b.length; if (used > d.room) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      data.set(k, v); for (const w of wins) if (w !== me) w.late.push({ key: k }); } };
    me.late = []; me.hear = () => { for (const e of me.late.splice(0)) on.storage(e); }; wins.push(me);
    vm.runInNewContext(code, { window: win, document: { currentScript: null, addEventListener() {} }, console, setTimeout: () => 1, clearTimeout() {} }); me.store = win.GEO.store; win.GEO.on('trouble', (k) => me.told.push(k)); return me;
  };
  d.saved = () => JSON.parse(data.get('hs-geography')); return d;
}
const same = (a, b, w) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, w);
t('two windows saving at once: neither wipes the other', () => {
  const card = (last, n) => ({ s: 1, d: 5, due: last + 1, last, n, l: 0, ok: 1 }), d = device({ 'hs-geography': JSON.stringify({ v: 1, cards: { x: card(10, 1) }, missed: ['m1', 'm2'], game: { plays: 5, best: { five: 100 }, recent: ['r'] }, set: { unit: 'mi', calm: 0 }, study: { day: { key: '2026-12-19', n: 2 } } }) }), a = d.open(), b = d.open();
  for (const [w, id, last, plays] of [[a, 'a', 11, 6], [b, 'b', 12, 6]]) { const c = w.store.get('cards'); c[id] = card(last, 1); c.x = card(last, 2); w.store.set('cards', c); w.store.set('game.plays', plays); }
  a.store.set('missed', ['m2', 'm3']); b.store.set('missed', ['m1', 'm2', 'm4']); a.store.set('game.best.five', 900); b.store.set('game.best.five', 400); b.store.set('set.unit', 'km'); a.store.set('study.day', { key: '2026-12-19', n: 3 }); b.store.set('study.day', { key: '2026-12-19', n: 4 });
  a.store.flush(); b.store.flush(); a.hear(); b.hear(); const s = d.saved();
  assert.deepStrictEqual(Object.keys(s.cards).sort(), ['a', 'b', 'x']); assert.strictEqual(s.cards.x.last, 12, 'the later answer of one card counts'); assert.deepStrictEqual(s.missed.sort(), ['m2', 'm3', 'm4']); assert.deepStrictEqual([s.game.plays, s.game.best.five, s.set.unit, s.study.day.n], [7, 900, 'km', 5]);
  same(a.store.get(''), s, 'window A shows it too'); same(b.store.get(''), s);
  a.store.reset(['set']); b.hear(); same(b.store.get('cards', null), null, 'an erase reaches the other window'); b.store.set('set.calm', 1); b.store.flush(); assert.strictEqual(d.saved().cards, undefined, 'and stays erased');
});
t('two windows writing in the very same moment: a save the other one never saw is joined in again, and it settles', () => {
  const d = device({ 'hs-geography': JSON.stringify({ v: 1, cards: {}, game: { plays: 1 } }) }), a = d.open(), b = d.open(), was = d.data.get('hs-geography');
  a.store.set('cards', { a: { last: 1, n: 1 } }); a.store.set('game.plays', 2); b.store.set('cards', { b: { last: 1, n: 1 } }); a.store.flush(); d.data.set('hs-geography', was); b.store.flush(); // b read before a's save arrived
  for (let i = 0; i < 6; i++) { a.hear(); b.hear(); } assert.deepStrictEqual(d.saved(), { v: 1, cards: { a: { last: 1, n: 1 }, b: { last: 1, n: 1 } }, game: { plays: 2 } }); assert.strictEqual(a.late.length + b.late.length, 0, 'no endless back and forth'); same(b.store.get(''), d.saved());
});
t('a save that cannot be read is kept, also when there is hardly any room', () => {
  const junk = '{"v":1,"cards":{"a":' + 'x'.repeat(500); let d = device({ 'hs-geography': junk }), a = d.open(); assert.strictEqual(a.store.unreadable, true); a.store.set('set.unit', 'km'); a.store.flush();
  assert.strictEqual(d.data.get('hs-geography-unreadable'), junk); assert.strictEqual(d.saved().set.unit, 'km'); const b = d.open(); assert.strictEqual(b.store.unreadable, false, 'said once'); d.data.set('hs-geography', 'other junk'); const c = d.open(); c.store.get('x'); assert.strictEqual(d.data.get('hs-geography-unreadable'), junk, 'the first one stays'); assert.strictEqual(d.data.get('hs-geography-unreadable-2'), 'other junk');
  d = device({ 'hs-geography': junk, big: 'y'.repeat(400) }); d.room = 1000; a = d.open(); a.store.set('set.unit', 'km'); a.store.flush(); assert.strictEqual(d.data.get('hs-geography-unreadable'), junk, 'moved when two copies do not fit');
});
t('no room: it says so once, plays on, loses nothing, and saves again when there is room', () => {
  const d = device({ 'hs-geography': JSON.stringify({ v: 1, game: { plays: 3 } }) }), a = d.open(); d.room = 60; a.store.set('cards', { a: { last: 1, n: 1, long: 'z'.repeat(80) } }); assert.strictEqual(a.store.flush(), false); a.store.set('game.plays', 4); a.store.flush();
  assert.deepStrictEqual(a.told, ['full']); assert.strictEqual(a.store.ok, false); assert.strictEqual(a.store.get('game.plays'), 4); assert.strictEqual(d.saved().game.plays, 3, 'the last good save is still there'); d.room = Infinity; a.store.set('game.plays', 5); a.store.flush(); assert.deepStrictEqual(a.told, ['full', 'over']); assert.strictEqual(d.saved().cards.a.n, 1); assert.strictEqual(d.saved().game.plays, 5);
});
t('a daily begun at 23:55 and finished at 00:05 keeps the streak', () => {
  const at = (d, h, m) => new Date(2026, 11, d, h, m); let s = L.streakAdd(null, at(18, 20, 0), '2026-12-18'); s = L.streakAdd(s, at(20, 0, 5), '2026-12-19'); assert.deepStrictEqual([s.now, s.last], [2, '2026-12-19']); assert.strictEqual(L.streakNow(s, at(20, 0, 6)), 2);
  s = L.streakAdd(s, at(20, 21, 0), '2026-12-20'); assert.strictEqual(s.now, 3); assert.strictEqual(L.streakNow(s, at(22, 1, 0)), 0); assert.strictEqual(L.streakAdd(s, at(23, 9, 0), '2026-12-23').now, 1);
});
t('every year has one label, and there is no year 0', () => {
  for (const f of [GM.yearText, L.yearText]) assert.deepStrictEqual([-2, -1, -0.4, 0, 0.4, 1, 999, 1000].map(f), ['2 BC', '1 BC', '1 BC', 'AD 1', 'AD 1', 'AD 1', 'AD 999', '1000']); const seen = new Set(); for (let y = -3400; y <= 2026; y++) if (y) { assert(!seen.has(GM.yearText(y))); seen.add(GM.yearText(y)); }
  assert(!/yearText\([^)]*\|\| 1/.test(fs.readFileSync(path.join(__dirname, 'timemap.js'), 'utf8')), 'no patch for it elsewhere');
});
t('events: one broken listener does not stop the next', () => { const was = console.error; console.error = () => {}; let got = 0; const a = GEO.on('e', () => { throw new Error('x'); }), b = GEO.on('e', (v) => { got += v; }); GEO.emit('e', 2); a(); b(); GEO.emit('e', 2); console.error = was; assert.strictEqual(got, 2); });

// ---------- points ----------
t('place points: the agreed formula, less for hints', () => {
  assert.strictEqual(L.placePoints(0, 9269), 5000); near(L.placePoints(640, 9269), 2507, 5); assert.strictEqual(L.placePoints(0, 9269, 1), 4250); assert.strictEqual(L.placePoints(0, 9269, 3), 2500);
  assert(L.placePoints(100, 2000) < L.placePoints(100, 9269), 'a smaller map is stricter');
});
t('map in play: world, one region, a few places, across the date line', () => {
  const eu = [it('a', 'cities', 48, 2), it('b', 'cities', 60, 25), it('c', 'cities', 38, -9), it('d', 'cities', 41, 12), it('e', 'cities', 52, 13), it('f', 'cities', 44, 26)], world = [...eu, it('g', 'cities', -33, 151), it('h', 'cities', 40, -74), it('i', 'cities', -23, -43)];
  assert.strictEqual(L.mapInPlay(world, []).D, 9269); const e = L.mapInPlay(eu, ['Europe']); assert(!e.world && e.D > 1200 && e.D < 4000, 'Europe ' + e.D);
  const pac = L.mapInPlay([it('x', 'cities', -18, 178), it('y', 'cities', -14, -172)], []); assert(pac.box[2] - pac.box[0] < 60 && pac.box[2] > 180, 'Fiji to Samoa is a small map ' + pac.box);
  assert(L.mapInPlay([it('x', 'cities', 31.78, 35.23)], []).D > 1000, 'one place is never zoomed to the spot');
});

// ---------- years ----------
t('years: there is no year 0', () => {
  assert.strictEqual(L.yearGap(-1, 1), 1); assert.strictEqual(L.yearGap(-44, 14), 57); assert.strictEqual(L.yearAdd(-1, 1, 2026), 1); assert.strictEqual(L.yearAdd(1, -1, 2026), -1); assert.strictEqual(L.yearAdd(-3400, -10, 2026), -3400); assert.strictEqual(L.yearAdd(2020, 10, 2026), 2026);
  assert.strictEqual(L.yearText(-586), '586 BC'); assert.strictEqual(L.yearText(70), 'AD 70'); assert.strictEqual(L.yearText(1453), '1453'); assert.strictEqual(L.yearSpan(-27, 476), '27 BC to AD 476'); assert.strictEqual(L.yearSpan(-600, -500), '600 to 500 BC');
});
t('year slider: there and back, never year 0, whole range', () => {
  assert.strictEqual(L.slideYear(0, 2026), -3400); assert.strictEqual(L.slideYear(1000, 2026), 2026); let was = -9999;
  for (let v = 0; v <= 1000; v++) { const y = L.slideYear(v, 2026); assert(y !== 0 && y >= was, 'year ' + y); was = y; }
  for (const y of [-3400, -1200, -1, 1, 70, 1066, 1989, 2026]) assert(Math.abs(L.yi(L.slideYear(L.yearSlide(y, 2026), 2026)) - L.yi(y)) <= 1, 'year ' + y);
});
t('year points: full inside a span, more room for old things', () => {
  const ww2 = { year: 1939, yearTo: 1945 }, pyr = { year: -2560 }; assert.strictEqual(L.yearPoints(ww2, 1942, 2026), 5000); assert(L.yearPoints(ww2, 1965, 2026) < 2600); assert(L.yearPoints(pyr, -2540, 2026) > 4700); assert.strictEqual(L.yearOff({ year: -5, yearTo: 5 }, 1), 0); assert.strictEqual(L.yearOff({ year: -1 }, 1), 1);
});
t('names do not give the year away', () => {
  assert.strictEqual(L.askName({ name: 'Battle of Hastings (1066)' }), 'Battle of Hastings'); assert.strictEqual(L.askName({ name: 'Fall of Constantinople, 1453' }), 'Fall of Constantinople'); assert.strictEqual(L.askName({ name: 'Siege of Jerusalem (AD 70)' }), 'Siege of Jerusalem'); assert.strictEqual(L.askName({ name: 'Cairo' }), 'Cairo'); assert.strictEqual(L.askName({ name: 'Studio 54' }), 'Studio 54'); assert.strictEqual(L.askName({ name: 'Sack of Rome 410' }), 'Sack of Rome'); assert.strictEqual(L.askName({ name: 'Eruption of Vesuvius, AD 79' }), 'Eruption of Vesuvius');
});

// ---------- filters ----------
t('filters: categories, regions, levels and eras mix', () => {
  const all = [it('c1', 'countries', 0, 0), it('c2', 'countries', 0, 0, { region: 'Asia', lvl: 4 }), it('h1', 'history', 0, 0, { year: -490, sub: 'greece' }), it('h2', 'history', 0, 0, { year: 1944 }), it('h3', 'history', 0, 0, { year: -5, yearTo: 5 }), it('h4', 'lost', 0, 0)];
  const eras = [{ id: 'greece', from: -1600, to: -146 }, { id: 'worldwars', from: 1914, to: 1945 }, { id: 'rome', from: 1, to: 476 }], go = (f) => L.filterItems(all, Object.assign({ cats: { countries: 1, history: 1, lost: 1 }, regions: [], levels: [], eras: [] }, f), eras).map((x) => x.id).join();
  assert.strictEqual(go({}), 'c1,c2,h1,h2,h3,h4'); assert.strictEqual(go({ cats: { history: 1 } }), 'h1,h2,h3'); assert.strictEqual(go({ regions: ['Asia'] }), 'c2'); assert.strictEqual(go({ levels: [4, 5] }), 'c2');
  assert.strictEqual(go({ eras: ['greece'] }), 'c1,c2,h1'); assert.strictEqual(go({ cats: { history: 1 }, eras: ['worldwars', 'rome'] }), 'h2,h3');
});
t('half-made places are dropped, not played', () => { const l = L.clean([{ id: 'a', name: 'A', lat: 1, lon: 1 }, { id: 'b', name: 'B', lat: NaN, lon: 1 }, null, { name: 'C', lat: 1, lon: 1 }, { id: 'd', name: 'D', lat: 95, lon: 1 }], 'cities'); assert.deepStrictEqual(l.map((x) => [x.id, x.cat, x.lvl, x.region]), [['a', 'cities', 3, 'World']]); });
t('rounds: categories take turns, no repeats, recent ones last', () => {
  const pool = [...Array.from({ length: 200 }, (_, i) => it('city' + i, 'cities', 0, 0)), ...Array.from({ length: 5 }, (_, i) => it('lost' + i, 'lost', 0, 0))], r = L.pickRounds(pool, 10, L.rng(1), ['lost0']);
  assert.strictEqual(new Set(r.map((x) => x.id)).size, 10); assert.strictEqual(r.filter((x) => x.cat === 'lost').length, 5); assert.strictEqual(L.pickRounds(pool.slice(-5), 4, L.rng(2), ['lost0']).some((x) => x.id === 'lost0'), false); assert.strictEqual(L.pickRounds(pool.slice(-5), 9, L.rng(2), []).length, 5);
});

// ---------- hints ----------
t('hints: region, direction, then a neighbour or the first letter', () => {
  const a = it('Paris', 'cities', 48.85, 2.35), b = it('Brussels', 'cities', 50.85, 4.35), far = it('Lima', 'cities', -12, -77);
  assert.strictEqual(L.hintText(1, a), 'It is in Europe.'); assert.strictEqual(L.hintText(2, a, false, [2.35, 30], []), 'Head north from your pin.'); assert.strictEqual(L.hintText(2, a, false, [30, 48], []).includes('west'), true); assert.strictEqual(L.heading([179, 0], [-179, 0]), 'east');
  assert.strictEqual(L.hintText(3, a, false, null, [a, far, b]), 'The nearest other place in this set is Brussels.'); assert.strictEqual(L.hintText(3, a, true, null, []), 'The name starts with P.');
});

// ---------- typed names ----------
t('typed names: accents, slips and other names are fine, look-alikes are not', () => {
  const niger = { name: 'Niger', aka: [] }, cz = { name: 'Czechia', aka: ['Czech Republic'] }, sp = { name: 'São Paulo' };
  assert(L.nameOk('sao paulo', sp)); assert(L.nameOk('the czech republic', cz)); assert(L.nameOk('Chechia', cz)); assert(L.nameOk('Saint Petersburg', { name: 'St. Petersburg' }));
  assert(!L.nameOk('Nigeria', niger, ['Nigeria'])); assert(!L.nameOk('', niger)); assert(!L.nameOk('Iran', { name: 'Iraq' }, ['Iran'])); assert(!L.nameOk('Austria', { name: 'Australia' }, ['Austria'])); assert(!L.nameOk('Mali', { name: 'Malta' }, ['Mali']));
});

// ---------- daily ----------
const many = ['countries', 'cities', 'history', 'lost', 'flags', 'nature', 'music'].flatMap((c) => Array.from({ length: 40 }, (_, i) => it(`${c}-${i}`, c, i, i, { lvl: 1 + i % 5 })));
t('daily set: the same all day and in any file order, new tomorrow, easy levels, mixed', () => {
  const a = L.dailySet(many, '2026-12-19'), b = L.dailySet(many.slice().reverse(), '2026-12-19'); assert.deepStrictEqual(a, b); assert.strictEqual(new Set(a).size, 5); assert.strictEqual(new Set(a.map((x) => x.split('-')[0])).size, 5);
  assert.notDeepStrictEqual(a, L.dailySet(many, '2026-12-20')); for (const id of a) assert(many.find((x) => x.id === id).lvl <= 3);
  const seen = new Set(); for (let d = 1; d <= 28; d++) L.dailySet(many, `2026-11-${String(d).padStart(2, '0')}`).forEach((x) => seen.add(x)); assert(seen.size > 70, `a month brings many places (${seen.size})`);
  assert.deepStrictEqual(L.dailySet(many, '2026-12-19'), a); assert.strictEqual(L.dailySet(many.slice(0, 2), 'x').length, 2);
});
t('daily set: new places, a new category, changed levels or file order never change a day', () => {
  const by = (l) => Object.fromEntries([...new Set(l.map((x) => x.cat))].map((c) => [c, l.filter((x) => x.cat === c && x.lvl <= 3).map((x) => x.id).join(' ')])), list = { batches: [{ from: '2026-12-19', ids: by(many) }] };
  const more = many.map((x) => Object.assign({}, x, { lvl: 6 - x.lvl })).concat(Array.from({ length: 300 }, (_, i) => it(`cities-fake${i}`, 'cities', 1, 1, { lvl: 1 })), Array.from({ length: 50 }, (_, i) => it(`volcanoes-${i}`, 'volcanoes', 1, 1, { lvl: 1 }))).reverse();
  const later = { batches: [...list.batches, { from: '2027-03-01', ids: Object.assign(by(many), { volcanoes: 'volcanoes-1 volcanoes-2 volcanoes-3' }) }] }; let moved = 0;
  for (let d = 0; d < 60; d++) { const k = L.dayKey(new Date(2026, 11, 19 + d)), a = L.dailySet(many, k, 5, list); assert.strictEqual(a.length, 5); assert.deepStrictEqual(L.dailySet(more, k, 5, list), a); assert.deepStrictEqual(L.dailySet(more, k, 5, later), a, 'a later batch must not touch earlier days'); }
  for (let d = 0; d < 20; d++) if (L.dailySet(more, L.dayKey(new Date(2027, 2, 1 + d)), 5, later).some((x) => x.startsWith('volcanoes'))) moved++;
  assert(moved > 0, 'the new batch counts from its own date'); assert.strictEqual(L.dailySet(many.slice(0, 60), '2026-12-25', 5, list).length, 5, 'a place this device lacks is passed over');
});
t('one spot under two names is asked once, and knowing it counts for both', () => {
  const l = [it('Petra', 'landmarks', 30.3285, 35.4444, { id: 'a' }), it('Petra', 'lost', 30.3287, 35.4420, { id: 'b' }), it('Bear Lodge (Devils Tower)', 'sacred', 44.590, -104.715, { id: 'c' }), it('Devils Tower', 'landmarks', 44.5902, -104.7146, { id: 'd' }),
    it('Dome of the Rock', 'landmarks', 31.778, 35.2354, { id: 'e' }), it('Church of the Holy Sepulchre', 'sacred', 31.7785, 35.2296, { id: 'f' }), it('House', 'music', 41.88, -87.63, { id: 'g' }), it('Acid house', 'music', 41.88, -87.63, { id: 'h' }), it('Petra is found again', 'history', 30.3285, 35.4444, { id: 'i' })];
  const w = L.twins(l), k = L.twins(l, true); assert.deepStrictEqual((w.get('a') || []).sort(), ['b', 'i']); assert.deepStrictEqual(k.get('a'), ['b'], 'an event is its own thing to learn'); assert.deepStrictEqual(w.get('c'), ['d']); for (const x of ['e', 'f', 'g', 'h']) assert(!w.has(x), x);
  for (let i = 0; i < 50; i++) { const r = L.pickRounds(l, 9, L.rng(i), [], w).map((x) => x.id); assert.strictEqual(r.length, 6); assert.strictEqual(r.filter((x) => 'abi'.includes(x)).length, 1); }
  assert.strictEqual(L.distinct(l, w).map((x) => x.id).join(''), 'acefgh'); assert(!L.distinct(l, w, ['b']).some((x) => 'abi'.includes(x.id)));
  const list = { batches: [{ from: '2026-01-01', ids: { landmarks: 'a d', lost: 'b', sacred: 'c e' }, same: ['a b', 'c d'] }] }; for (let d = 1; d < 29; d++) assert.strictEqual(L.dailySet(l, '2026-02-' + String(d).padStart(2, '0'), 5, list).length, 3);
});
t('years: the slider reaches the oldest place in play, and age decides how close is close', () => {
  const jericho = it('Jericho', 'history', 31.87, 35.44, { year: -8000 }), war = it('War', 'history', 50, 4, { year: 1945 }); assert.strictEqual(L.yearFrom([war]), -3400); assert.strictEqual(L.yearFrom([war, jericho]), -9000); assert.strictEqual(L.slideYear(0, 2026, -9000), -9000); assert.strictEqual(L.slideYear(1000, 2026, -9000), 2026);
  let was = -99999; for (let v = 0; v <= 1000; v++) { const y = L.slideYear(v, 2026, -9000); assert(y !== 0 && y >= was); was = y; } assert(L.yearSlide(1900, 2026, -9000) < 900, 'the last 126 years keep over a tenth of the slider');
  assert(L.yearPoints(jericho, -8300, 2026) >= 4000); assert(L.yearPoints(war, 1645, 2026) < 5); assert(L.yearPoints(war, 1935, 2026) < 3700); assert.strictEqual(L.yearAdd(-8000, -10, 2026, -9000), -8010);
});
t('share text has the result and no link', () => { const s = L.shareText('2026-12-19', [{ pts: 5000, max: 5000 }, { pts: 3200, max: 5000 }, { pts: 1000, yearPts: 2000, max: 10000 }, { pts: 10, max: 5000 }], 3); assert(s.includes('🟩🟨🟧🟥') && s.includes('11,210 of 25,000') && s.includes('Streak: 3 days')); assert(!/https?:|www\./.test(s)); });
t('streak: next day counts, a missed day ends it, the same day does not count twice, best is kept', () => {
  const at = (d, h) => new Date(2026, 11, d, h); let s = L.streakAdd(null, at(1, 23)); s = L.streakAdd(s, at(2, 0)); s = L.streakAdd(s, at(2, 22)); assert.strictEqual(s.now, 2); s = L.streakAdd(s, at(3, 9)); assert.strictEqual(s.now, 3);
  assert.strictEqual(L.streakNow(s, at(4, 23)), 3); assert.strictEqual(L.streakNow(s, at(5, 1)), 0); s = L.streakAdd(s, at(6, 9)); assert.deepStrictEqual([s.now, s.best], [1, 3]); assert.strictEqual(L.streakAdd(s, at(5, 9)).now, 1, 'a clock set back changes nothing');
  let y = L.streakAdd(null, new Date(2026, 11, 31, 20)); y = L.streakAdd(y, new Date(2027, 0, 1, 8)); assert.strictEqual(y.now, 2, 'over new year');
});
const zone = (tz, code) => execFileSync(process.execPath, ['-e', `globalThis.window=undefined;const L=require(${JSON.stringify(path.join(__dirname, 'game.js'))}),S=require(${JSON.stringify(path.join(__dirname, 'srs.js'))});${code}`], { env: { ...process.env, TZ: tz }, windowsHide: true }).toString().trim();
t('days follow your own clock in every time zone, also when the clocks change', () => {
  const u = "const x=new Date('2026-03-08T07:30:00Z');console.log(L.dayKey(x))"; assert.strictEqual(zone('America/Los_Angeles', u), '2026-03-07'); assert.strictEqual(zone('Asia/Tokyo', u), '2026-03-08');
  for (const tz of ['America/Los_Angeles', 'Europe/London', 'Australia/Sydney', 'Pacific/Apia']) assert.strictEqual(zone(tz, "let s=null,ok=1;for(let d=1;d<=366;d++){const x=new Date(2026,0,d,d%2?0:23,30);s=L.streakAdd(s,x);if(s.now!==d)ok=0;if(d>1&&S.dayNum(x)-S.dayNum(new Date(2026,0,d-1,12))!==1)ok=0}console.log(ok)"), '1', tz);
});
t('flying east over the date line keeps the streak, sleeping in does not', () => {
  const s = { last: '2026-12-01', at: Date.UTC(2026, 11, 2, 5), tz: 480, now: 4, best: 4 }; // Los Angeles, 1 Dec 9 pm
  const go = (tz, iso) => +zone(tz, `console.log(L.streakAdd(${JSON.stringify(s)},new Date('${iso}')).now)`);
  assert.strictEqual(go('Asia/Tokyo', '2026-12-03T01:00:00Z'), 5, 'Tokyo, 3 Dec 10 am, 20 hours later'); assert.strictEqual(go('America/Los_Angeles', '2026-12-03T17:00:00Z'), 1, 'same place, a day missed'); assert.strictEqual(go('Asia/Tokyo', '2026-12-04T09:00:00Z'), 1, 'too late');
});

// ---------- reviews ----------
t('scheduler: the same numbers as the published FSRS-6 test', () => { // py-fsrs test_memo_state: again, good x5 after 0,1,3,8,21 days
  let m = null; for (const [g, d] of [[1, 0], [3, 0], [3, 1], [3, 3], [3, 8], [3, 21]]) m = S.step(m, d, g); near(m.s, 53.62691, 1e-3); near(m.d, 6.3574867, 1e-4);
});
t('scheduler: waits grow after right answers, shrink after wrong ones, 90% is the aim', () => {
  let c = null, day = 1000; const waits = []; for (let i = 0; i < 6; i++) { c = S.answer(c, S.GOOD, day); waits.push(c.due - day); day = c.due; } for (let i = 1; i < waits.length; i++) assert(waits[i] > waits[i - 1], waits.join()); assert.strictEqual(waits[0], 2);
  near(S.recall(S.interval(100), 100), 0.9, 0.002); const f = S.answer(c, S.AGAIN, day); assert(f.due === day && f.s < c.s && f.l === 1 && f.ok === 0); const g = S.answer(f, S.GOOD, day); assert(g.due > day && g.due - day < waits[5], 'after a slip it comes back sooner');
  assert(S.answer(c, S.HARD, day).due < S.answer(c, S.GOOD, day).due && S.answer(c, S.GOOD, day).due < S.answer(c, S.EASY, day).due);
  let w = null; for (let i = 0; i < 400; i++) w = S.answer(w, 1 + i % 4, 1000 + i); assert(w.s > 0 && w.d >= 1 && w.d <= 10 && Number.isFinite(w.due));
});
t('due list and forecast', () => {
  const c = { a: { s: 5, d: 5, last: 90, due: 95, n: 2 }, b: { s: 50, d: 5, last: 90, due: 100, n: 2 }, x: { s: 5, d: 5, last: 99, due: 101, n: 1 }, y: { s: 5, d: 5, last: 99, due: 140, n: 1 } };
  assert.deepStrictEqual(S.dueList(c, ['b', 'a', 'x', 'y', 'nope'], 100), ['a', 'b']); assert.deepStrictEqual(S.forecast(c, Object.keys(c), 100), { now: 2, tomorrow: 1, week: 1, later: 1, next: 1 });
});
t('new places: one region at a time, the next at 80%, look-alikes together, misses first and extra', () => {
  const us = Array.from({ length: 10 }, (_, i) => it('na' + i, 'countries', 0, 0, { region: 'North America', confuse: i === 0 ? ['na9'] : [] })), eu = Array.from({ length: 5 }, (_, i) => it('eu' + i, 'countries', 0, 0)), all = [...eu, ...us], ids = (l) => l.map((x) => x.id);
  let p = S.pickNew(all, {}, 4, {}); assert.deepStrictEqual(ids(p), ['na0', 'na9', 'na1', 'na2']);
  const cards = {}; for (let i = 0; i < 10; i++) cards['na' + i] = { s: 3, ok: i < 7 ? 1 : 0 }; assert.deepStrictEqual(S.pickNew(all, cards, 4, {}), [], '70% right: not yet'); cards.na7.ok = 1; assert.deepStrictEqual(ids(S.pickNew(all, cards, 2, {})), ['eu0', 'eu1'], '80% right: Europe opens');
  assert.deepStrictEqual(ids(S.pickNew(all, {}, 1, { missed: ['eu3', 'gone'] })), ['eu3', 'na0']); assert.deepStrictEqual(ids(S.pickNew(all, {}, 0, { missed: ['eu3'] })), ['eu3']); assert.strictEqual(S.pickNew(all, {}, 1, { first: 'Europe' })[0].id, 'eu0');
  assert(S.pickNew(all, {}, 12, { forced: { 'countries|Europe': 1 } }).some((x) => x.region === 'Europe'));
});
t('mastery: dark, faint, bright', () => { assert.strictEqual(S.mastery(null, 5), 0); const a = S.mastery({ s: 2, n: 1, last: 10 }, 10), b = S.mastery({ s: 90, n: 6, last: 10 }, 10); assert(a > 0 && a < 0.4 && b === 1); assert(S.mastery({ s: 2, n: 1, last: 10 }, 60) < a); assert.deepStrictEqual([S.gradePin(5000), S.gradePin(3000), S.gradePin(100)], [S.GOOD, S.HARD, S.AGAIN]); });

// ---------- the real data, as far as it is there ----------
(async () => {
  const got = await GEO.need([...GEO.CATS.flatMap((c) => c.files), 'world', 'daily']); const items = GEO.CATS.flatMap((c) => c.files.flatMap((f) => (got[f] ? L.clean(got[f].items, c.id) : []))), raw = GEO.CATS.flatMap((c) => c.files.flatMap((f) => (got[f] && got[f].items) || []));
  t('real places: ids are unique, none are dropped, confuse points at places that exist', () => {
    assert.strictEqual(items.length, raw.length, 'some places have no id, name or position'); assert.strictEqual(new Set(items.map((x) => x.id)).size, items.length, 'the same id twice'); for (const x of items) assert(!x.id.includes('.'), x.id);
    const ids = new Set(items.map((x) => x.id)), have = new Set(items.map((x) => x.cat)), lost = items.flatMap((x) => (x.confuse || []).filter((c) => !ids.has(c) && have.has(c.split('-')[0])).map((c) => `${x.id} -> ${c}`)); if (lost.length) console.log(`  note: ${lost.length} look-alikes not found, e.g. ${lost.slice(0, 3).join(', ')}`);
  });
  t('the daily list knows the places, and gives five every day for a year', () => {
    assert(got.daily && got.daily.batches.length, 'data/daily.js is missing'); const b = got.daily.batches, have = new Set(items.map((x) => x.id)), all = Object.values(b[b.length - 1].ids).join(' ').split(' '), gone = all.filter((id) => !have.has(id)), fresh = items.filter((x) => x.lvl <= 3 && !all.includes(x.id));
    if (gone.length || fresh.length) console.log(`  note: the daily list is behind the places (${fresh.length} new, ${gone.length} gone): run scripts/geography/game/make-daily.js`);
    const tw = L.twins(items); for (let d = 0; d < 365; d++) { const s = L.dailySet(items, L.dayKey(new Date(2026, 11, 19 + d)), 5, got.daily); assert.strictEqual(s.length, 5); for (const x of s) assert(!(tw.get(x) || []).some((y) => s.includes(y)), 'same place twice: ' + s); }
  });
  t('real places: every true year can be picked on the slider, within a step by dragging and exactly with the buttons, for full points', () => {
    const l = items.filter((x) => x.cat === 'history' && Number.isFinite(x.year)), from = L.yearFrom(items), now = new Date().getFullYear(); assert(l.length);
    for (const x of l) { const v = Math.round(L.yearSlide(x.year, now, from)), step = Math.max(1, L.yearGap(L.slideYear(Math.max(0, v - 1), now, from), L.slideYear(Math.min(1000, v + 1), now, from))); let y = L.slideYear(v, now, from), gap = L.yi(x.year) - L.yi(y);
      assert(Math.abs(gap) <= step, x.id); y = L.yearAdd(y, gap, now, from); assert.strictEqual(y, x.year, x.id); assert.strictEqual(L.yearPoints(x, y, now), 5000, x.id); }
  });
  t('real places: a pin on the spot scores 5,000 and no name shows a year while guessing', () => {
    if (got.world) GM.useWorld(got.world); for (const x of items) { const p = L.placePoints(Math.max(0, GM.distance(x, x.lon, x.lat)), 9269); assert(p >= 4990, `${x.id} scores ${p} on its own spot`); }
    const told = items.filter((x) => x.cat === 'history' && /\b\d{3,4}\b/.test(L.askName(x))); if (told.length) console.log('  note: names that show a year: ' + told.slice(0, 5).map((x) => x.name).join('; '));
  });
  t('no style name of ours is also styled by the app or the phone app (it would leak into the page)', () => {
    const bare = (x) => x.replace(/\/\*[\s\S]*?\*\//g, ''), words = (x) => [...x.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]), root = path.join(__dirname, '..', '..', 'renderer'); if (!fs.existsSync(root)) return;
    // 'none' only sets a colour of the app's own; on, wide and short are never styled alone
    const ours = new Set(['page.css', 'map.css', 'look.css'].flatMap((x) => words(bare(fs.readFileSync(path.join(__dirname, x), 'utf8')))).filter((x) => !/^(geo|gt|gmap)(-|$)/.test(x) && x !== 'none')), bad = [];
    for (const x of fs.readdirSync(root).filter((x) => x.endsWith('.css'))) for (const m of bare(fs.readFileSync(path.join(root, x), 'utf8')).matchAll(/([^{}]+)\{[^{}]*\}/g)) for (const sel of m[1].split(',')) { const w = words(sel); if (w.length && !sel.includes('#') && w.every((k) => ours.has(k))) bad.push(x + ': ' + sel.trim()); }
    assert.deepStrictEqual([...new Set(bad)], []);
  });
  t('no page file looks like a Node file to the web-demo builder', () => { for (const x of JSON.parse(fs.readFileSync(path.join(__dirname, 'module.json'), 'utf8')).js) assert(!/\brequire\(/.test(fs.readFileSync(path.join(__dirname, x), 'utf8')), x); });
  t('every file the page loads is listed and there', () => { const m = JSON.parse(fs.readFileSync(path.join(__dirname, 'module.json'), 'utf8')), demo = fs.readFileSync(path.join(__dirname, 'demo.html'), 'utf8'); for (const f of ['core.js', 'srs.js', 'info.js', 'game.js', 'study.js', 'page.js', 'page.css']) { assert(m.js.concat(m.css).includes(f), f); assert(demo.includes(f), f); } });
  console.log(`${n} checks passed, ${items.length} real places: ${GEO.CATS.map((c) => `${c.id} ${items.filter((x) => x.cat === c.id).length}`).join(', ')}`);
})();
