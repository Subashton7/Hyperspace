// GEOGRAPHY game. Two parts in this file:
//   1. GeoLogic: the rules, no page code (tested in Node): which places are in play, scoring, years with BC, the daily set,
//      the streak, hints, checking typed names.
//   2. GEO.screens.game / GEO.screens.play: choosing a game and playing it.
(() => {
  const root = typeof window !== 'undefined' ? window : globalThis;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const math = () => root.GeoMath;

  // ===================================================== 1. rules =====================================================
  const WORLD_D = 9269, MAX = 5000;

  // ---------- places ----------
  // Data files come from several hands: skip anything half-made instead of letting it break a round.
  const pt = (it) => [it.lon, it.lat];
  function clean(list, cat) {
    return (list || []).filter((it) => it && it.id && it.name && Number.isFinite(it.lat) && Number.isFinite(it.lon) && Math.abs(it.lat) <= 90 && Math.abs(it.lon) <= 180)
      .map((it) => (it.cat === cat && it.lvl && it.region ? it : Object.assign({}, it, { cat, lvl: it.lvl || 3, region: it.region || 'World' })));
  }
  const HISTORIC = ['history', 'sacred', 'lost'];
  const FILTERS = { cats: { countries: 1, cities: 1, landmarks: 1, history: 1 }, regions: [], levels: [1, 2, 3], eras: [] };
  // eras: [{ id, from, to }] for every known era. Places without any date are not touched by the era filter.
  function filterItems(items, f, eras) {
    const regs = f.regions || [], lv = f.levels || [], on = (f.eras || []).map((id) => (eras || []).find((e) => e.id === id) || { id });
    return items.filter((it) => f.cats[it.cat] && (!regs.length || regs.includes(it.region)) && (!lv.length || lv.includes(it.lvl)) && (!on.length || inEra(it, on)));
  }
  function inEra(it, on) {
    const dated = Number.isFinite(it.year);
    if (!HISTORIC.includes(it.cat)) return true;
    if (on.some((e) => e.id === it.sub || e.id === it.era)) return true;
    if (!dated) return false;
    const a = it.year, b = Number.isFinite(it.yearTo) ? it.yearTo : it.year;
    return on.some((e) => Number.isFinite(e.from) && b >= e.from && a <= (e.to === undefined ? 9999 : e.to));
  }

  // ---------- chance you can repeat ----------
  function hash(str) { let a = 0x811c9dc5, b = 0x41c6ce57; for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 13; } a ^= b >>> 15; a = Math.imul(a ^ (a >>> 16), 0x85ebca6b); return (a ^ (a >>> 13)) >>> 0; }
  function rng(seed) { let t = typeof seed === 'number' ? seed : hash(String(seed)); return () => { t = (t + 0x6D2B79F5) | 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
  function shuffle(list, rnd) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // ---------- one spot under two names ----------
  // Petra is a landmark and a lost city. Two entries within 2 miles that share a word of their names are one place: a game, a day
  // or a study session asks only one of them. (Music styles are left out: house and acid house are two things to know.)
  // The words that many names share do not count.
  const COMMON = new Set('the and for from into its new old great big first last city town temple church churches cathedral mosque monastery shrine palace castle tower bridge mount mountain lake river island islands house hall rock caves national park holy sacred saint san santa royal'.split(' '));
  const nameWords = (it) => askName(it).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !COMMON.has(w));
  function twins(items, knows) { // id -> [ids of the same spot]. knows: only pairs where knowing one is knowing the other
    const out = new Map(), l = items.filter((it) => (knows ? KNOWS.includes(it.cat) : it.cat !== 'music')).sort((a, b) => a.lat - b.lat), w = l.map(nameWords);
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length && l[j].lat - l[i].lat < 0.03; j++) {
      const a = l[i], b = l[j]; if (knows && a.cat === b.cat) continue;
      if (plain(a.name) !== plain(b.name) && !w[i].some((x) => w[j].includes(x))) continue;
      if (math().miles(pt(a), pt(b)) > 2) continue;
      for (const [x, y] of [[a, b], [b, a]]) { if (!out.has(x.id)) out.set(x.id, []); out.get(x.id).push(y.id); }
    }
    return out;
  }
  const KNOWS = ['landmarks', 'nature', 'sacred', 'lost'];
  function distinct(list, tw, used) { // the list without a second entry for a spot; used = ids already asked
    const seen = new Set(used || []);
    return list.filter((it) => { if (seen.has(it.id) || ((tw && tw.get(it.id)) || []).some((id) => seen.has(id))) return false; seen.add(it.id); return true; });
  }

  // n places, categories taking turns so 500 cities do not drown 7 wonders; places seen lately come last
  function pickRounds(pool, n, rnd, recent, tw) {
    const old = new Set(recent || []), lanes = new Map();
    for (const it of shuffle(pool, rnd)) { if (!lanes.has(it.cat)) lanes.set(it.cat, []); lanes.get(it.cat).push(it); }
    for (const [k, l] of lanes) lanes.set(k, l.filter((x) => !old.has(x.id)).concat(l.filter((x) => old.has(x.id))));
    const turns = shuffle([...lanes.values()], rnd), out = [], used = new Set(), free = (it) => !((tw && tw.get(it.id)) || []).some((id) => used.has(id));
    while (out.length < n && turns.some((l) => l.length)) for (const l of turns) { while (l.length && !free(l[0])) l.shift(); if (l.length && out.length < n) { used.add(l[0].id); out.push(l.shift()); } }
    return shuffle(out, rnd);
  }

  // ---------- the map in play: what to show first, and D, the size that makes points fair ----------
  const BOX = { Africa: [-19, -35.5, 52, 38], Asia: [44, -11, 150, 56], Europe: [-25, 34, 46, 71.5], 'Middle East': [25, 12, 64, 43], 'North America': [-168, 7, -52, 73], 'South America': [-82, -56, -34, 13.5], Oceania: [112, -48, 180, 21] };
  const boxD = (b) => math().diagonal([[b[0], b[1]], [b[2], b[3]]]);
  function boxOf(points) { // smallest box round the points, also across the date line
    const lons = points.map((p) => p[0]).sort((a, b) => a - b), lats = points.map((p) => p[1]);
    let gap = lons[0] + 360 - lons[lons.length - 1], west = lons[0];
    for (let i = 1; i < lons.length; i++) if (lons[i] - lons[i - 1] > gap) { gap = lons[i] - lons[i - 1]; west = lons[i]; }
    return [west, Math.min(...lats), west + 360 - gap, Math.max(...lats)];
  }
  function mapInPlay(pool, regions) {
    const world = { box: [-170, -56, 190, 76], D: WORLD_D, world: true };
    if (!pool.length) return world;
    let b = null;
    if (regions && regions.length && regions.every((r) => BOX[r])) {
      const all = regions.map((r) => BOX[r]);
      b = [Math.min(...all.map((x) => x[0])), Math.min(...all.map((x) => x[1])), Math.max(...all.map((x) => x[2])), Math.max(...all.map((x) => x[3]))];
    }
    const c = boxOf(pool.map(pt)), few = pool.length < 6, room = (span, least) => Math.max(span * 0.12, few ? (least - span) / 2 : 1.5), pw = room(c[2] - c[0], 30), ph = room(c[3] - c[1], 20); // a handful of places: never a map so tight it gives them away
    const tight = [c[0] - pw, Math.max(-85, c[1] - ph), c[2] + pw, Math.min(85, c[3] + ph)];
    if (!b || (tight[2] - tight[0] < b[2] - b[0] && tight[3] - tight[1] < b[3] - b[1])) b = tight;
    if (b[2] - b[0] > 150) return world;
    return { box: b, D: Math.round(clamp(boxD(b), 400, WORLD_D)), world: false };
  }

  // ---------- points ----------
  const COST = [1, 0.85, 0.7, 0.5]; // what is left of the place points after 0, 1, 2, 3 hints
  const placePoints = (miles, D, hints) => Math.round(math().score(miles, D) * COST[clamp(hints || 0, 0, 3)]);
  // there is no year 0: 1 BC is followed by AD 1. yi = a plain counting line through it.
  const yi = (y) => (y < 0 ? y + 1 : y);
  const fromYi = (i) => (i <= 0 ? i - 1 : i);
  const yearGap = (a, b) => Math.abs(yi(a) - yi(b));
  function yearOff(it, guess) { // 0 anywhere inside the event's own years
    const a = it.year, b = Number.isFinite(it.yearTo) ? it.yearTo : it.year;
    if (yi(guess) >= yi(a) && yi(guess) <= yi(b)) return 0;
    return Math.min(yearGap(guess, a), yearGap(guess, b));
  }
  // 300 years off is far for a world war and very good for the first towns, so the older, the more room (and more again before
  // about 1000 BC, where the books themselves are unsure)
  const yearPoints = (it, guess, now) => { const age = Math.max(0, yearGap(now || new Date().getFullYear(), it.year)); return Math.round(MAX * Math.exp(-yearOff(it, guess) / (20 + 0.08 * age + 0.08 * Math.max(0, age - 3000)))); };
  const yearText = (y) => (Number.isFinite(y) ? math().yearText(y) : '');
  function yearSpan(a, b) { if (!Number.isFinite(b) || b === a) return yearText(a); return a < 0 && b < 0 ? `${-a} to ${-b} BC` : `${yearText(a)} to ${yearText(b)}`; }
  // The year slider runs 0..1000 from `from` to now, with more room for the recent end. from = 3400 BC, or further back when any
  // place that could come up is older: the same for every round of a game, so a long slider never tells on one question.
  const OLDEST = -3400, bend = (from) => (from < OLDEST ? 2.2 : 1.8);
  const yearFrom = (items) => { const old = items.reduce((m, it) => (Number.isFinite(it.year) && it.cat === 'history' ? Math.min(m, it.year) : m), OLDEST); return old < OLDEST ? Math.floor((old - 500) / 1000) * 1000 : OLDEST; };
  function slideYear(v, now, from) { const f = from || OLDEST, top = now || new Date().getFullYear(), span = top - yi(f); return fromYi(Math.round(top - span * Math.pow(1 - clamp(v, 0, 1000) / 1000, bend(f)))); }
  function yearSlide(y, now, from) { const f = from || OLDEST, top = now || new Date().getFullYear(), span = top - yi(f); return 1000 * (1 - Math.pow(clamp((top - yi(y)) / span, 0, 1), 1 / bend(f))); }
  function yearAdd(y, n, now, from) { return fromYi(clamp(yi(y) + n, yi(from || OLDEST), now || new Date().getFullYear())); }

  // ---------- what may be shown while guessing ----------
  // "Battle of Hastings (1066)" would give the year away
  const askName = (it) => String(it.name).replace(/\s*[(\[][^)\]]*\d{2,}[^)\]]*[)\]]/g, '').replace(/,?\s+(?:c\.\s*)?(?:(?:AD|CE)\s+\d{1,4}|\d{1,4}\s*(?:BC|BCE|AD|CE)|\d{3,4}(?:\s*(?:to|-|–)\s*\d{2,4})?)$/i, '').trim() || it.name;
  const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  function heading(from, to) {
    const r = Math.PI / 180, dl = (to[0] - from[0]) * r, a = from[1] * r, b = to[1] * r;
    const deg = Math.atan2(Math.sin(dl) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dl)) / r;
    return COMPASS[Math.round(((deg + 360) % 360) / 45) % 8];
  }
  function hintText(n, it, hidden, guess, pool) {
    if (n === 1) return it.region && it.region !== 'World' ? `It is in ${it.region === 'Middle East' ? 'the Middle East' : it.region}.` : `It is in the ${it.lat >= 0 ? 'northern' : 'southern'} and ${it.lon >= 0 ? 'eastern' : 'western'} half of the world.`;
    if (n === 2) return guess ? (math().distance(it, guess[0], guess[1]) < 1 ? 'Your pin is right on it.' : `Head ${heading(guess, pt(it))} from your pin.`) : '';
    if (hidden) return `The name starts with ${[...askName(it)][0].toUpperCase()}.`;
    const tip = (it.tips || []).find((t) => t.k === 'neighbour'); if (tip) return tip.t;
    let best = null, bd = Infinity;
    for (const o of pool) { if (o.id === it.id || o.name === it.name) continue; const d = math().miles(pt(o), pt(it)); if (d < bd && d > 3) { bd = d; best = o; } }
    return best ? `The nearest other place in this set is ${askName(best)}.` : `The name starts with ${[...askName(it)][0].toUpperCase()}.`;
  }

  // ---------- typed names ----------
  const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\bst\b\.?/g, 'saint').replace(/&/g, 'and').replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  function near(a, b) { // edit distance, small words only
    const m = a.length, n = b.length, row = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) { let prev = row[0]; row[0] = i; for (let j = 1; j <= n; j++) { const t = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; } }
    return row[n];
  }
  // others: names of other places, so "Niger" is never taken for "Nigeria"
  function nameOk(typed, it, others) {
    const t = plain(typed); if (!t) return false;
    const names = [it.name, askName(it), ...(it.aka || [])].map(plain).filter(Boolean);
    if (names.includes(t)) return true;
    if ((others || []).some((o) => plain(o) === t)) return false;
    return names.some((n) => { const room = n.length >= 9 ? 2 : n.length >= 5 ? 1 : 0; return room > 0 && near(t, n) <= room; });
  }

  // ---------- daily challenge ----------
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (t) => { const d = t instanceof Date ? t : new Date(t === undefined ? Date.now() : t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const keyNum = (k) => { const [y, m, d] = k.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
  // Five places, made from the date alone. Each place gets a number from date + id and the lowest wins, so the set is the same
  // all day and on every device, whatever order the files loaded in.
  // Which places may come up is a fixed list (data/daily.js), not "whatever is in the files": adding, moving or re-grading a
  // place never changes a day. New places join through a later batch that only counts from its own date.
  // list = { batches: [{ from: '2026-12-19', ids: { countries: 'id id id' }, same: ['id id'] }] }; same = pairs that are one spot.
  // Without the list, the places themselves are used.
  const dailyBatch = (key, list) => { const all = ((list && list.batches) || []).filter((b) => b && b.from && b.ids); return all.filter((x) => x.from <= key).pop() || all[0] || null; };
  function dailyPool(items, key, list) {
    const b = dailyBatch(key, list);
    if (!b) return items.filter((it) => it.lvl <= 3).map((it) => ({ id: it.id, cat: it.cat }));
    const here = new Set(items.map((it) => it.id));
    return Object.entries(b.ids).flatMap(([cat, ids]) => ids.split(' ').filter((id) => here.has(id)).map((id) => ({ id, cat })));
  }
  function dailySet(items, key, n, list) {
    const want = n || 5, easy = dailyPool(items, key, list), cats = [...new Set(easy.map((it) => it.cat))];
    const by = (a, b) => hash(key + '|' + a) - hash(key + '|' + b) || (a < b ? -1 : 1);
    cats.sort(by);
    const lanes = cats.map((c) => easy.filter((it) => it.cat === c).map((it) => it.id).sort(by)), out = [], not = new Set(), same = ((dailyBatch(key, list) || {}).same || []).map((p) => p.split(' '));
    for (let i = 0; out.length < want && lanes.some((l) => l.length > i); i++) for (const l of lanes) {
      const id = l[i]; if (!id || out.length >= want || not.has(id)) continue;
      out.push(id); for (const p of same) if (p.includes(id)) p.forEach((x) => not.add(x));
    }
    return out;
  }
  // s = { last: day key, at: time, tz: minutes, now: streak, best }. Counts calendar days where you are. Flying east can skip
  // a calendar day: if the clock's zone changed and under 36 hours really passed, the streak lives on.
  // day = the day the daily belongs to: one begun at 23:55 and finished at 00:05 counts for the day it began.
  function streakAdd(s, t, day) {
    const d = t instanceof Date ? t : new Date(t === undefined ? Date.now() : t), key = day || dayKey(d), tz = d.getTimezoneOffset();
    const was = s && s.last ? s : null;
    if (!was) return { last: key, at: +d, tz, now: 1, best: Math.max(1, (s && s.best) || 0) };
    const gap = keyNum(key) - keyNum(was.last);
    if (gap <= 0) return Object.assign({}, was); // same day again, or the clock went back
    const now = alive(was, d, gap) ? was.now + 1 : 1;
    return { last: key, at: +d, tz, now, best: Math.max(now, was.best || 0) };
  }
  const alive = (s, d, gap) => gap <= 1 || (gap === 2 && d.getTimezoneOffset() !== s.tz && d - s.at < 36 * 36e5);
  function streakNow(s, t) { // what to show today: alive if played today or yesterday
    if (!s || !s.last) return 0;
    const d = t instanceof Date ? t : new Date(t === undefined ? Date.now() : t);
    return alive(s, d, keyNum(dayKey(d)) - keyNum(s.last)) ? s.now : 0;
  }
  const square = (share) => (share >= 0.9 ? '🟩' : share >= 0.6 ? '🟨' : share >= 0.25 ? '🟧' : '🟥');
  const num = (n) => Math.round(n).toLocaleString('en-US');
  function shareText(key, results, streak) {
    const got = results.reduce((a, r) => a + r.pts + (r.yearPts || 0), 0), max = results.reduce((a, r) => a + r.max, 0);
    return [`GEOGRAPHY daily ${key}`, results.map((r) => square((r.pts + (r.yearPts || 0)) / r.max)).join('') + `  ${num(got)} of ${num(max)}`, `Streak: ${streak} day${streak === 1 ? '' : 's'}`].join('\n');
  }

  // ---------- where a pin landed ----------
  // at = map.at(lon, lat), places = today's cities to name one nearby, land = [[key, name]] of all countries (for a pin in the sea)
  // -> { short: 'Kansas', text: 'Kansas, United States, 84 miles from Wichita' }
  function landed(lon, lat, at, places, land, unit) {
    const G = root.GeoMath, a = at || {}, st = a.state && a.state.name, c = a.country && a.country.name; let short, text;
    if (st || c) { short = st || c; text = st ? (st === c ? st : `${st}, United States`) : c; } else {
      let best = null; for (const [key, name] of land || []) { const d = G.toShape(key, lon, lat); if (Number.isFinite(d) && (!best || d < best[0])) best = [d, name]; }
      if (!best) return null; short = 'the sea'; return { short, text: best[0] < 1 ? `the coast of ${best[1]}` : `the sea, ${distText(best[0], unit)} from ${best[1]}` };
    }
    let near = null; for (const p of places || []) { const d = G.miles([p.lon, p.lat], [lon, lat]); if (d < 250 && (!near || d < near[0])) near = [d, askName(p)]; }
    if (near && near[1] !== short) text += near[0] < 6 ? `, right by ${near[1]}` : `, ${distText(near[0], unit)} from ${near[1]}`;
    if (a.disputed && a.disputed.name && a.disputed.name !== short) text += ` (${a.disputed.name}, disputed)`;
    return { short, text };
  }

  // ---------- distance words ----------
  function distText(miles, unit) {
    const v = unit === 'km' ? miles * 1.609344 : miles, t = v < 10 && v > 0 ? v.toFixed(1).replace(/\.0$/, '') : num(v);
    return `${t} ${unit === 'km' ? 'km' : t === '1' ? 'mile' : 'miles'}`;
  }

  const LOGIC = { landed, WORLD_D, MAX, FILTERS, HISTORIC, COST, BOX, clean, filterItems, hash, rng, shuffle, pickRounds, twins, distinct, boxOf, mapInPlay, placePoints, yi, fromYi, yearGap, yearOff, yearPoints, yearText, yearSpan, yearFrom, slideYear, yearSlide, yearAdd, askName, heading, hintText, plain, nameOk, dayKey, keyNum, dailyPool, dailySet, streakAdd, streakNow, shareText, square, num, distText };
  root.GeoLogic = LOGIC;
  if (typeof module !== 'undefined' && module.exports) { module.exports = LOGIC; return; }

  // ===================================================== 2. screens ====================================================
  const GEO = root.GEO, L = LOGIC, store = GEO.store;
  GEO.screens = GEO.screens || {};
  const SPEED = 90; // seconds
  const opts = () => Object.assign({ photo: true, year: true, hints: true }, store.get('game.opt', {}));

  // ---------- choosing a game ----------
  GEO.screens.game = (ctx) => {
    const { h, icon, toggle } = GEO.ui;
    const body = h('div', { class: 'geo-col' });
    const picker = ctx.picker({ onChange: draw });
    const top = h('div', { class: 'geo-stack' }), set = h('section', { class: 'geo-card' }), build = GEO.look.builder(ctx);
    body.append(top, build.el, h('section', { class: 'geo-card' }, h('h2', { class: 'geo-h' }, 'What comes up'), picker.el), set);
    ctx.page(body, { title: 'GAME', tab: 'game' });

    const put = (k) => (v) => store.set('game.opt', Object.assign(opts(), { [k]: v }));
    const o = opts();
    set.append(h('h2', { class: 'geo-h' }, 'Rules'),
      toggle('Guess the year too', 'History places score twice: 5,000 for the spot, 5,000 for the year', o.year, put('year')),
      toggle('Photo rounds', 'Some places show only a picture, no name', o.photo, put('photo')),
      toggle('Hints', 'Up to three a round. They leave you 85%, 70% or 50% of the points', o.hints, put('hints')));

    function draw() {
      const none = ctx.pool().length === 0, best = store.get('game.best', {}), key = L.dayKey(), day = store.get('daily.days', {})[key], st = L.streakNow(store.get('daily.streak', null));
      const modes = [['five', '5', '5 rounds', { mode: 'five', n: 5 }], ['ten', '10', '10 rounds', { mode: 'ten', n: 10 }], ['speed', `${SPEED}s`, 'Speed round', { mode: 'speed' }]];
      top.replaceChildren(
        h('button', { class: 'geo-big daily' + (day && day.done ? ' done' : ''), dataset: { act: 'daily' }, onclick: () => ctx.go('play', { mode: 'daily' }) },
          h('span', { class: 'geo-big-t' }, 'DAILY CHALLENGE'),
          h('span', { class: 'geo-big-s' }, day && day.done ? `Done today: ${L.num(day.total)} of ${L.num(day.max)}` : day && day.res.length ? `Round ${day.res.length + 1} is waiting` : '5 places, the same for everyone today'),
          h('span', { class: 'geo-flame' }, icon('flame'), `${st}`, h('small', {}, st === 1 ? 'day in a row' : 'days in a row'), GEO.look.week(h))),
        h('div', { class: 'geo-trio' }, ...modes.map(([id, big, small, a]) => h('button', { class: 'geo-big', disabled: none, dataset: { act: id }, onclick: () => ctx.go('play', a) },
          h('span', { class: 'geo-big-n' }, big), h('span', { class: 'geo-big-s' }, small), h('span', { class: 'geo-best' }, best[id] ? 'best ' + L.num(best[id]) : 'no score yet')))));
      if (none) top.append(h('p', { class: 'geo-note' }, 'Nothing matches these switches yet. Turn on another category, region or level below.'));
      build.draw();
    }
    draw();
    return { refresh: draw };
  };

  // ---------- playing ----------
  const CAT_ASK = { countries: 'Where is this country?', capitals: 'Where is this capital?', states: 'Where is this state?', cities: 'Where is this city?', landmarks: 'Where is this landmark?', nature: 'Where is this?', history: 'Where did this happen?', sacred: 'Where is this sacred site?', lost: 'Where was this lost city?', music: 'Where was this music born?' };
  GEO.screens.play = (ctx, args) => {
    const { h, icon, btn } = GEO.ui, o = opts(), map = ctx.map, unit = ctx.unit;
    const mode = args.mode, daily = mode === 'daily', speed = mode === 'speed', now = new Date().getFullYear(), Look = GEO.look;
    const cu = mode === 'custom' ? Look.custom.norm(args.custom) : null, hintsOn = cu ? cu.hints : o.hints, secs = cu ? cu.secs : 0, timed = speed || secs > 0; // cu = a custom game: its own rounds, clock, kinds and level
    let pool, play, rounds, i = 0, results = [], phase = 'guess', dead = false;
    let left = speed ? SPEED : secs, tick = 0, flash = 0, guess = null, year = null, hints = [], yrow = null;
    const dKey = args.key || L.dayKey();

    function makeRound(it, fixed, rnd) {
      if (cu) return { it, kind: Look.custom.kind(it, cu, rnd()) || 'name', year: !!cu.kinds.year && it.cat === 'history' && Number.isFinite(it.year) };
      const canPhoto = it.pic && !['flags', 'countries', 'states'].includes(it.cat);
      const kind = it.cat === 'flags' && it.pic ? 'flag' : canPhoto && (fixed ? L.hash(dKey + it.id) % 3 === 0 : o.photo && rnd() < 0.4) ? 'photo' : 'name';
      return { it, kind, year: !speed && (fixed || o.year) && it.cat === 'history' && Number.isFinite(it.year) };
    }
    if (daily) {
      pool = ctx.items.filter((it) => it.lvl <= 3); play = L.mapInPlay([], []);
      const saved = store.get('daily.days', {})[dKey], ids = saved ? saved.ids : L.dailySet(ctx.items, dKey, 5, GEO.get('daily'));
      rounds = ids.map((id) => ctx.byId.get(id)).filter(Boolean).map((it) => makeRound(it, true));
      if (saved) results = saved.res.slice(0, rounds.length); else if (rounds.length) saveDaily({ ids, res: [], done: false });
      i = results.length;
    } else {
      pool = args.ids ? args.ids.map((id) => ctx.byId.get(id)).filter(Boolean) : cu ? Look.custom.pool(ctx, cu) : ctx.pool();
      play = L.mapInPlay(pool, args.ids ? [] : ctx.filters.regions);
      const rnd = L.rng((Date.now() ^ (Math.random() * 1e9)) >>> 0);
      rounds = L.pickRounds(pool, speed ? Math.min(60, pool.length) : cu ? cu.n : args.n || 5, rnd, store.get('game.recent', []), ctx.twins).map((it) => makeRound(it, false, rnd));
    }
    if (!rounds.length) { ctx.toast('No places to play with yet.'); setTimeout(() => ctx.go('game')); return {}; }

    const from = L.yearFrom([...pool, ...rounds.map((r) => r.it)]); // how far back the year slider goes in this game
    ctx.stage();
    map.labels(false); map.glow({}); map.setGlobe(false);
    ctx.onTap = (lon, lat) => {
      if (phase === 'shown') ctx.dispute(lon, lat);
      if (phase !== 'guess') return;
      guess = ctx.lastPin = [lon, lat]; map.pin('guess', { lon, lat, kind: 'guess' }); panel();
    };
    ctx.onKey = (e) => {
      if (e.key !== 'Enter' || (e.target && e.target.closest && e.target.closest('button,input,textarea,a'))) return;
      e.preventDefault(); if (phase === 'guess') confirm(); else if (phase === 'shown') next();
    };
    const clockEl = h('span', { class: 'geo-clock', 'aria-label': 'Seconds left' });
    if (i >= rounds.length) finish(); else start();
    if (timed) tick = setInterval(() => { if (phase === 'guess' && !document.hidden && ctx.el.offsetWidth) { // rests while another tab is open
      left -= 0.25; clock(); if (left <= 0) { if (speed) finish(); else timeUp(); } } }, 250);

    function clearMap() { map.pin('guess', null); map.pin('answer', null); map.line('miss', null); map.markers('done', []); }
    function start() {
      phase = 'guess'; guess = null; hints = []; yrow = null; year = rounds[i].year ? L.slideYear(500, now, from) : null; if (secs) left = secs;
      clearMap(); map.labels(false); head(); panel();
      const reg = !daily && !args.ids && L.BOX[ctx.filters.regions[0]], at = ctx.lastPin ? ctx.lastPin[0] : !play.world ? undefined : reg ? (reg[0] + reg[2]) / 2 : 15;
      ctx.afterSheet(() => ctx.frame(play.box, speed ? 150 : 350, at)); // short: a tap while the map glides only stops it
    }
    function total() { return results.reduce((a, x) => a + x.pts + (x.yearPts || 0), 0); }
    function clock() { clockEl.textContent = `${Math.max(0, Math.ceil(left))}`; clockEl.classList.toggle('low', left <= 10); }
    function head(was) { // was = the points before this answer: the score counts up from there
      const { it, kind } = rounds[i], show = phase === 'shown', cat = GEO.CATS.find((c) => c.id === it.cat), score = h('span', { class: 'geo-score', 'aria-label': 'Points' }, L.num(total())); clock();
      const ask = kind === 'flag' ? 'Whose flag is this? Pin the country.' : CAT_ASK[it.cat] || 'Where is this?';
      const pic = kind !== 'name' && !show ? h('button', { class: 'geo-ask-pic ' + kind, 'aria-label': 'Make the picture bigger', onclick: () => ctx.zoomPic(GEO.asset(it.pic), kind === 'flag' ? 'A flag' : 'A photo of the place') }, h('img', { src: GEO.asset(it.pic), alt: kind === 'flag' ? 'A flag' : 'A photo of the place', draggable: 'false', onerror: () => { if (dead || !rounds[i] || rounds[i].it !== it || phase !== 'guess') return; rounds[i].kind = 'name'; head(); panel(); } })) : null;
      ctx.hud(h('div', { class: 'geo-bar' },
        btn('', { icon: 'close', cls: 'geo-ic', label: 'Leave the game', onclick: () => ctx.leave(results.length && !daily ? 'Leave this game? Its points are not kept.' : '', 'game') }),
        speed ? h('span', { class: 'geo-bar-t' }, `${results.length} done`) : h('span', { class: 'geo-prog', role: 'img', 'aria-label': `Round ${i + 1} of ${rounds.length}` }, ...rounds.map((_, k) => h('i', { class: k < i || (k === i && show) ? 'on' : k === i ? 'geo-nowstep' : '' }))),
        timed ? clockEl : null, score),
      h('div', { class: 'geo-ask' + (pic ? ' has-pic' : '') }, pic, h('div', { class: 'geo-ask-t' },
        h('span', { class: 'geo-ask-k' }, icon('cat-' + it.cat), cat ? cat.label : ''),
        kind === 'name' || show ? h('strong', {}, show ? it.name : L.askName(it)) : null,
        show ? null : h('span', { class: 'geo-ask-q' }, ask))));
      if (was !== undefined) Look.countUp(score, total(), { from: was });
    }

    // ---------- the panel under your thumb ----------
    function yearRow() {
      const out = h('output', { class: 'geo-year-v' }), range = h('input', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': 'Year', class: 'geo-range' });
      const set = (y, move) => { year = y; out.textContent = L.yearText(y); range.setAttribute('aria-valuetext', L.yearText(y)); if (move) range.value = L.yearSlide(y, now, from); range.style.setProperty('--at', range.value / 10 + '%'); };
      range.addEventListener('input', () => set(L.slideYear(+range.value, now, from)));
      const nudge = (n, t) => {
        const b = h('button', { class: 'geo-nudge', 'aria-label': `${Math.abs(n)} year${Math.abs(n) === 1 ? '' : 's'} ${n > 0 ? 'later' : 'earlier'}` }, t);
        let hold = 0; const stop = () => { clearTimeout(hold); hold = 0; };
        const run = (ms) => { if (dead || phase !== 'guess') return stop(); set(L.yearAdd(year, n, now, from), true); hold = setTimeout(() => run(70), ms); };
        b.addEventListener('pointerdown', (e) => { if (e.button) return; stop(); run(420); });
        for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
        b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set(L.yearAdd(year, n, now, from), true); } });
        return b;
      };
      set(year, true);
      return h('div', { class: 'geo-year' }, h('div', { class: 'geo-year-t' }, h('span', {}, 'What year?'), out), range,
        h('div', { class: 'geo-year-b' }, nudge(-10, '−10'), nudge(-1, '−1'), h('span', { class: 'geo-year-e' }, `${L.yearText(from)} to today`), nudge(1, '+1'), nudge(10, '+10')));
    }
    function panel() {
      const { it, kind, year: askYear } = rounds[i];
      if (askYear && !yrow) yrow = yearRow();
      const n = hints.length, nextHint = n + 1, hidden = kind !== 'name', wait = nextHint === 2 && !guess;
      const label = ['Region', 'Direction', hidden ? 'First letter' : 'Neighbour'][n], long = ['Which part of the world?', 'Which way from my pin?', hidden ? 'The first letter' : 'What is next to it?'][n];
      const hintBtn = hintsOn && !speed && n < 3 ? h('button', { class: 'geo-hint', dataset: { act: 'hint' }, 'aria-label': `Hint. ${long} Keeps ${Math.round(L.COST[nextHint] * 100)}% of the points`, disabled: wait, onclick: () => { hints.push(L.hintText(nextHint, it, hidden, guess, pool)); panel(); } },
        icon('bulb'), h('span', {}, label, h('i', { class: 'geo-hint-w' }, ' hint')), h('small', {}, wait ? 'pin first' : `keeps ${Math.round(L.COST[nextHint] * 100)}%`)) : null;
      ctx.sheet(h('div', { class: 'geo-play' },
        hints.length ? h('ul', { class: 'geo-hints' }, ...hints.map((t) => h('li', {}, t))) : null,
        askYear ? yrow : null,
        h('div', { class: 'geo-acts' }, hintBtn,
          btn(guess ? 'CONFIRM' : 'TAP THE MAP', { main: true, cls: 'geo-go', act: 'confirm', disabled: !guess, onclick: confirm }))));
    }

    function confirm() {
      if (phase !== 'guess' || !guess) return;
      phase = 'shown';
      const { it, year: askYear } = rounds[i], miles = Math.max(0, root.GeoMath.distance(it, guess[0], guess[1])), was = total(), land = ctx.landed(...guess);
      const res = { id: it.id, miles: +miles.toFixed(2), pts: L.placePoints(miles, play.D, hints.length), hints: hints.length, at: guess.map((v) => +v.toFixed(3)), max: askYear ? 2 * MAX : MAX };
      if (askYear) { res.year = year; res.yearPts = L.yearPoints(it, year, now); }
      results.push(res);
      if (GEO.study) GEO.study.fromGame(it, res.pts);
      if (daily) saveDaily({ res: results });
      head(was);
      if (speed) {
        ctx.sheet(h('div', { class: 'geo-flash ' + tone(res.pts) }, h('strong', {}, '+' + L.num(res.pts)), h('span', {}, res.miles < 0.05 ? 'Direct hit' : (land ? `You pinned ${land.short}, ` : '') + L.distText(miles, unit()) + ' away')));
        flash = setTimeout(next, 1500);
      } else { shown(it, res, land); if (land && miles > 60) map.pin('guess', { lon: guess[0], lat: guess[1], kind: 'guess', label: 'You: ' + land.short }); }
      reveal(it, miles, res);
    }
    function timeUp() { // a custom game with a clock: the pin that is there counts; no pin, no points
      if (phase !== 'guess') return; if (guess) return confirm();
      phase = 'shown'; const { it, year: askYear } = rounds[i], was = total(), res = { id: it.id, miles: null, pts: 0, hints: hints.length, at: null, max: askYear ? 2 * MAX : MAX, out: true };
      if (askYear) { res.year = null; res.yearPts = 0; }
      results.push(res); if (GEO.study) GEO.study.fromGame(it, 0); head(was); shown(it, res);
      map.pin('answer', { lon: it.lon, lat: it.lat, kind: 'answer', label: it.name }); if (it.shape) map.glow({ [it.shape]: 1 }); ctx.names(true);
      ctx.afterSheet(() => { if (!dead && phase === 'shown') map.fit([[it.lon - 22, Math.max(-84, it.lat - 14)], [it.lon + 22, Math.min(84, it.lat + 14)]], 700); });
    }
    const tone = (p) => (p >= 4000 ? 'good' : p >= 2000 ? 'mid' : 'bad');
    function reveal(it, miles, res) {
      const hit = miles < 0.05, to = [it.lon, it.lat], far = hit && it.shape, alive = () => !dead && phase === 'shown' && !!rounds[i] && rounds[i].it === it;
      map.pin('answer', { lon: it.lon, lat: it.lat, kind: 'answer', label: it.name });
      if (it.shape) map.glow({ [it.shape]: 1 }); if (!speed) ctx.names(true);
      if (!far) Look.fly(map, 'miss', guess, to, hit ? '' : L.distText(miles, unit()), alive); // the line flies from the guess to the answer
      if (hit || res.pts >= 4900) setTimeout(() => { if (alive()) Look.burst(ctx, it.lon, it.lat); }, ctx.calm() ? 60 : 840);
      const b = L.boxOf([guess, to]), w = Math.max(6, (b[2] - b[0]) * 0.25), v = Math.max(4, (b[3] - b[1]) * 0.25);
      ctx.afterSheet(() => { if (!dead && phase === 'shown') map.fit([[b[0] - w, Math.max(-84, b[1] - v)], [b[2] + w, Math.min(84, b[3] + v)]], 700); });
    }
    const word = (res) => (res.out ? ['bad', 'clock', 'Out of time', 'It waits for you in STUDY.'] : res.miles < 0.05 ? ['good', 'target', 'Bullseye', ''] : res.pts >= 4900 ? ['good', 'target', 'Right on it', ''] : res.pts >= 4000 ? ['good', 'check', 'Great pin', ''] : res.pts >= 2000 ? ['mid', 'check', 'Close', ''] : res.pts >= 500 ? ['bad', 'game', 'Some way off', 'It waits for you in STUDY.'] : ['bad', 'game', 'Far off this time', 'It waits for you in STUDY, so next time you will know.']);
    function shown(it, res, land) {
      const off = res.yearPts === undefined || res.out ? 0 : L.yearOff(it, res.year), w = word(res), hit = !res.out && res.miles < 0.05, pts = h('b', {}, L.num(res.pts));
      pts.style.minWidth = L.num(res.pts).length + 'ch';
      ctx.sheet(h('div', { class: 'geo-play shown' + (w[1] === 'target' ? ' geo-bull' : '') }, h('div', { class: 'geo-scroll' },
        h('p', { class: 'geo-verdict geo-word ' + w[0] }, icon(w[1]), h('span', {}, w[2]), w[3] ? h('small', {}, w[3]) : null),
        h('div', { class: 'geo-res-n ' + tone(res.pts) },
          h('div', {}, h('b', {}, res.out ? 'No pin' : hit ? 'Direct hit' : L.distText(res.miles, unit())), h('small', {}, res.out ? 'the clock ran out' : hit ? 'right on it' : 'away')),
          h('div', {}, pts, h('small', {}, res.hints ? `points after ${res.hints} hint${res.hints > 1 ? 's' : ''}` : 'points'))),
        ctx.landedRow(land),
        res.yearPts !== undefined && !res.out ? h('div', { class: 'geo-res-n ' + tone(res.yearPts) },
          h('div', {}, h('b', {}, L.yearSpan(it.year, it.yearTo)), h('small', {}, `you said ${L.yearText(res.year)}${off ? `, ${L.num(off)} year${off === 1 ? '' : 's'} off` : ''}`)),
          h('div', {}, h('b', {}, L.num(res.yearPts)), h('small', {}, 'year points'))) : null,
        ctx.placeCard(it, { short: true, tip: true, noYear: res.yearPts !== undefined })),
      h('div', { class: 'geo-acts' }, ctx.infoBtn(it), btn(i + 1 >= rounds.length ? 'SEE THE RESULT' : 'NEXT', { main: true, cls: 'geo-go', act: 'next', onclick: next }))));
      Look.countUp(pts, res.pts);
    }
    function next() {
      if (phase !== 'shown' || dead) return;
      clearTimeout(flash); map.glow({});
      i++; if (i >= rounds.length) finish(); else start();
    }

    // ---------- the end ----------
    function saveDaily(part) {
      const days = Object.assign({}, store.get('daily.days', {}));
      days[dKey] = Object.assign({}, days[dKey], part);
      for (const k of Object.keys(days).sort().slice(0, -40)) delete days[k];
      store.set('daily.days', days); if (part.done) store.flush();
    }
    function finish() {
      if (phase === 'over') return;
      phase = 'over'; clearInterval(tick); clearTimeout(flash); clearMap(); map.glow({}); map.labels(true);
      const sum = total(), max = results.reduce((a, x) => a + x.max, 0);
      let record = false;
      if (daily) {
        if (!store.get('daily.days', {})[dKey].done) { store.set('daily.streak', L.streakAdd(store.get('daily.streak', null), undefined, dKey)); saveDaily({ done: true, total: sum, max }); }
      } else if (!args.ids) {
        const key = 'game.best.' + (cu ? Look.custom.sig(cu) : mode), b = store.get(key, 0); record = sum > b && results.length > 0; if (record) store.set(key, sum);
        store.set('game.plays', store.get('game.plays', 0) + 1);
        store.set('game.recent', results.map((x) => x.id).concat(store.get('game.recent', [])).slice(0, 80));
      }
      const share = (x) => (x.pts + (x.yearPts || 0)) / x.max, order = results.slice().sort((a, b) => share(b) - share(a));
      const best = order.length > 1 ? order[0] : null, worst = order.length > 1 ? order[order.length - 1] : null;
      const missed = results.filter((x) => x.pts < 4000).map((x) => x.id), streak = L.streakNow(store.get('daily.streak', null));
      const row = (x) => { const it = ctx.byId.get(x.id); return h('li', { class: x === best ? 'best' : x === worst ? 'worst' : '' }, h('button', { onclick: () => GEO.emit('info', { item: it }) }, h('span', { class: 'geo-li-t' }, it.name, x === best ? h('em', {}, 'best') : x === worst ? h('em', {}, 'worst') : null), h('span', { class: 'geo-li-d' }, x.out ? 'out of time' : x.miles < 0.05 ? 'direct hit' : (x.at && ctx.landed(...x.at) ? `you said ${ctx.landed(...x.at).short}, ` : '') + L.distText(x.miles, unit()) + ' away'), h('span', { class: 'geo-li-p' }, L.num(x.pts + (x.yearPts || 0))))); };
      ctx.hud(h('div', { class: 'geo-bar' }, btn('', { icon: 'close', cls: 'geo-ic', label: 'Back to the games', onclick: () => ctx.go('game') }), h('span', { class: 'geo-bar-t' }, daily ? `DAILY ${dKey}` : speed ? 'SPEED ROUND' : cu ? (args.name ? String(args.name).toUpperCase() : 'CUSTOM GAME') : `${rounds.length} ROUNDS`)));
      const part = max ? sum / max : 0, grade = !results.length ? '' : part >= 0.9 ? 'Cartographer' : part >= 0.75 ? 'Navigator' : part >= 0.5 ? 'Explorer' : part >= 0.25 ? 'Wanderer' : 'Just setting out', sumEl = h('b', {}, L.num(sum));
      sumEl.style.minWidth = L.num(sum).length + 'ch';
      ctx.sheet(h('div', { class: 'geo-play over' }, h('div', { class: 'geo-scroll' },
        h('div', { class: 'geo-sum' }, results.length ? Look.ring(part) : null,
          h('div', { class: 'geo-total' }, sumEl, h('small', {}, speed ? `points, ${results.length} place${results.length === 1 ? '' : 's'}` : `of ${L.num(max)}`), grade ? h('strong', { class: 'geo-grade' }, grade) : null, record ? h('em', {}, 'your best yet') : null, daily ? h('em', { class: 'geo-flame' }, icon('flame'), `${streak} day${streak === 1 ? '' : 's'} in a row`, Look.week(h)) : null),
          results.length > 1 && results.length <= 12 ? h('div', { class: 'geo-bars', 'aria-hidden': 'true' }, ...results.map((x) => h('i', { class: share(x) >= 0.8 ? 'good' : share(x) >= 0.4 ? 'mid' : 'bad', style: `--v:${Math.max(0.05, share(x)).toFixed(3)}` }))) : null),
        results.length ? h('ul', { class: 'geo-list' }, ...results.map(row)) : h('p', { class: 'geo-note' }, 'No pins this time.')),
      h('div', { class: 'geo-acts wrap' },
        missed.length ? btn(missed.length === 1 ? 'STUDY THE MISS' : `STUDY ${missed.length} MISSES`, { act: 'study-missed', cls: 'full', onclick: () => ctx.go('session', { kind: 'missed', ids: missed }) }) : null,
        daily ? btn('SHARE', { icon: 'share', act: 'share', onclick: () => ctx.share(L.shareText(dKey, results, streak)) }) : null,
        daily ? btn('DONE', { main: true, act: 'again', onclick: () => ctx.go('game') }) : btn('PLAY AGAIN', { main: true, act: 'again', onclick: () => ctx.go('play', args) }))));
      Look.countUp(sumEl, sum, { ms: 900 });
      if (!results.length) return;
      const pts = results.map((x) => { const it = ctx.byId.get(x.id); return { lon: it.lon, lat: it.lat, kind: x.pts >= 4000 ? 'lit' : 'due', label: it.name, data: it }; });
      map.markers('done', pts, ctx.openMarker);
      const b = L.boxOf(pts.map((p) => [p.lon, p.lat]));
      ctx.afterSheet(() => { if (dead) return; if (b[2] - b[0] > 150) map.fit([[play.box[0], play.box[1]], [play.box[2], play.box[3]]], 700); else map.fit([[b[0] - 6, Math.max(-84, b[1] - 5)], [b[2] + 6, Math.min(84, b[3] + 5)]], 700); });
    }
    return { destroy() { dead = true; clearInterval(tick); clearTimeout(flash); clearMap(); map.glow({}); map.labels(false); }, busy: () => phase !== 'over' && results.length > 0 && !daily, debug: () => ({ phase, i, from, secs, custom: cu, n: rounds.length, round: rounds[i], play, results, guess, year, left }) };
  };
})();
