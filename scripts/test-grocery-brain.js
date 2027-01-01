// GROCERIES guesses: node scripts/test-grocery-brain.js   (made-up shopping, nothing on screen)
const B = require('../renderer/phone-grocery-brain');
let bad = 0, n = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${JSON.stringify(x)}`); };
const DAY = 864e5, H = 36e5, T0 = Date.UTC(2026, 0, 1, 17), names = (s, o) => B.guess(s, o).map((x) => x.n);
const shop = (s, text, t) => { B.touch(s, t); B.put(s, text, t); s.items.forEach((x) => { x.on = true; }); B.finish(s, t); };
let s = B.fresh();
ok('day one: there are guesses', B.guess(s, { now: T0 }).length === 12);
ok('day one: plant foods only until a food style is picked', !names(s, { now: T0, max: 99 }).some((x) => /^(Eggs|Milk|Cheese|Chicken|Bacon|Honey)$/.test(x)));
s.style = 'veggie'; ok('vegetarian adds eggs, not meat', names(s, { now: T0, max: 99 }).includes('Eggs') && !names(s, { now: T0, max: 99 }).includes('Chicken'));
s.style = 'any'; ok('anything adds meat', names(s, { now: T0, max: 99 }).includes('Chicken'));
ok('same food, other spelling', B.keyOf('Eggs') === B.keyOf('egg') && B.keyOf('Tomatoes') === B.keyOf('tomato') && B.keyOf('Blueberries') === B.keyOf('blueberry') && B.keyOf('Hummus') === 'hummus');
s = B.fresh(); B.put(s, '2 oat milk, mac and cheese\nBread', T0); B.put(s, 'breads', T0);
ok('several at once, amounts, no doubles', s.items.length === 3 && s.items[0].q === 2 && s.items[1].n === 'Mac and cheese', s.items);
// learning how often
s = B.fresh(); for (let i = 0; i < 4; i++) shop(s, i % 2 ? 'Kombucha' : 'Kombucha, Seitan', T0 + i * 7 * DAY);
const last = T0 + 21 * DAY; B.touch(s, last + DAY);
ok('just bought: not suggested', !names(s, { now: last + DAY }).includes('Kombucha'));
let g = B.guess(s, { now: last + 7 * DAY }); ok('a week later it is first, and says why', g[0].n === 'Kombucha' && /every 7 days/.test(g[0].why), g.slice(0, 3));
// learning what goes together
s = B.fresh(); for (let i = 0; i < 3; i++) shop(s, 'Nori, Wasabi', T0 + i * 10 * DAY); shop(s, 'Candles', T0 + 21 * DAY);
const t1 = T0 + 27 * DAY; const rank = (o) => names(s, { now: t1, max: 99, ...o }).indexOf('Wasabi');
B.touch(s, t1); s.known[B.keyOf('Wasabi')].buys = [T0]; B.put(s, 'Nori', t1);
g = B.guess(s, { now: t1 }); ok('bought together: suggested together', rank() < 2 && /goes with nori/.test(g.find((x) => x.n === 'Wasabi').why), g.slice(0, 3));
s = B.fresh(); B.put(s, 'Pasta, Coffee', T0); ok('the item you tap steers the guesses', /goes with pasta/.test(B.guess(s, { now: T0, focus: 'pasta' })[0].why) && /goes with coffee/.test(B.guess(s, { now: T0, focus: 'coffee' })[0].why));
// looking at a recipe
s = B.fresh(); ok('one food word in a note is ignored', !B.look(s, 'Laptop', 'apple watch idea', T0));
B.look(s, 'Friday chili', 'kidney beans, Lentils and chili powder. SECRET', T0); g = B.guess(s, { now: T0 });
ok('a recipe you had open comes first', ['Kidney beans', 'Lentils', 'Chili powder'].every((x) => g.slice(0, 3).some((y) => y.n === x)) && /Friday chili/.test(g[0].why), g.slice(0, 4));
ok('the note itself is not kept; the laptop copy has no titles', !/SECRET/.test(JSON.stringify(s)) && !/Friday/.test(JSON.stringify(B.forLaptop(s))));
ok('and fades after two days', !/Friday/.test(JSON.stringify(B.guess(s, { now: T0 + 3 * DAY }))));
// ✕ for this session only
s = B.fresh(); B.touch(s, T0); B.hide(s, 'banana');
ok('✕ hides it', !names(s, { now: T0, max: 99 }).includes('Bananas')); B.touch(s, T0 + 3 * H); s = B.clean(JSON.parse(JSON.stringify(s)));
ok('still hidden 3 hours later, app reopened', !names(s, { max: 99 }).includes('Bananas')); B.touch(s, T0 + 8 * H);
ok('back after 4 quiet hours', names(s, { max: 99 })[0] === 'Bananas'); B.hide(s, 'banana'); B.finish(s, T0 + 9 * H);
ok('back after DONE SHOPPING', names(s, { max: 99 })[0] === 'Bananas');
B.hide(s, 'banana'); ok('typing it still finds it', names(s, { q: 'ban' })[0] === 'Bananas');
s = B.fresh(); B.touch(s, T0); B.put(s, 'Rice, Salt', T0); s.items[0].on = true; B.touch(s, T0 + 5 * H);
ok('forgot DONE: ticked counts as bought, the rest stays', s.items.length === 1 && s.items[0].n === 'Salt' && s.known.rice.buys.length === 1);
// putting it right
B.put(s, 'Durian', T0); B.drop(s, 'durian', T0 + 1000); ok('added by mistake: nothing learned', !s.known.durian);
B.forget(s, 'rice'); ok('FORGET: gone from the guesses', !names(s, { max: 99, now: T0 + 40 * DAY }).includes('Rice')); B.put(s, 'rice', T0); ok('adding it again brings it back', !s.known.rice.no);
const m = B.merge(B.fresh(), B.forLaptop(s)); ok('new phone takes over the laptop copy', m.items.length === s.items.length && !!m.known.salt);
ok('broken saved data does not break it', B.guess(B.clean({ items: 'x', known: [1], pairs: null, sess: 4 })).length === 12 && B.clean(null).v === 1);
s = B.fresh(); const big = Date.now(); for (let i = 0; i < 60; i++) shop(s, Array.from({ length: 30 }, (_, j) => `thing${i}q${j}z`).join(','), T0 + i * DAY);
const t = Date.now(); B.put(s, 'thing59q1z, pasta', T0); B.guess(s, { now: T0 + 70 * DAY }); ok('years of shopping stay small and fast', JSON.stringify(s).length < 300000 && Date.now() - t < 60, [JSON.stringify(s).length, Date.now() - t]);
console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASS`); process.exit(bad ? 1 : 0);
