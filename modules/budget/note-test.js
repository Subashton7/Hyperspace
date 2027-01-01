// the whole-note reader: node modules/budget/note-test.js (made-up data)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const B = require('./core.js'), R = require('./note-read.js'), note = require('./note-sample.js');
const test = (n, f) => { try { f(); console.log('ok  ', n); } catch (e) { console.error('FAIL', n, '\n', e.message); process.exitCode = 1; } };
const read = R.readNote(note), row = (n) => read.rows.find((r) => r.name === n) || assert.fail(`no row ${n}: ${read.rows.map((r) => r.name).join(', ')}`);
const pickNew = (d, y = 2027, rd = read) => Object.fromEntries([...R.compareNote(d, rd, y).filter((r) => r.status === 'new').map((r) => [r.key, r.price]), ...R.loneGroups(d, rd).map((g) => [g.key, g.cap])]);

test('prices the way people write them', () => {
  for (const [s, price, name, check] of [
    ['CDJ 3000 - $2,400', 2400, 'CDJ 3000'], ['CDJ-3000: 2400', 2400, 'CDJ-3000'], ['2x CDJ 3000 $2400 each', 4800, '2x CDJ 3000'], ['CDJ 3000 2 x $2400', 4800, 'CDJ 3000'], ['Decks 2 @ 2400', 4800, 'Decks'],
    ['Decks $2400 x 2', 4800, 'Decks'], ['Decks ~$5k', 5000, 'Decks'], ['Decks $1.5k', 1500, 'Decks'], ['Decks 500 dollars', 500, 'Decks'], ['Decks $400-500', 500, 'Decks'], ['Decks = 99.99', 99.99, 'Decks'],
    ['4k monitor $300', 300, '4k monitor'], ['Decks 2400', 2400, 'Decks 2400', true], ['CDJ 3000', 3000, 'CDJ 3000', true], ['Due: 2027', 2027, 'Due', true], ['Was $500 now $400', 500, 'Was', true],
  ]) { const p = R.priceIn(s); assert.ok(p, s); assert.deepStrictEqual([p.price, p.name, p.check], [price, name, !!check], s); }
  for (const s of ['CDJ-3000', 'CDJ-3000 decks', '16gb ram stick', 'ready by 10:30 tonight or so', 'about 2 things I like']) assert.strictEqual(R.priceIn(s), null, s);
});
test('every line lands in the right place', () => {
  const g = (n) => { const r = row(n); return [r.path.join('/'), r.price, r.check]; };
  assert.deepStrictEqual(g('Decks XZ-3000 x2'), ['DJ gear', 2200, false]);
  assert.match(row('Decks XZ-3000 x2').note, /used.*shop downtown/);
  assert.deepStrictEqual(g('Mixer'), ['DJ gear', 1200, false]); assert.match(row('Mixer').note, /example\.com\/mixer\/4500/);
  assert.deepStrictEqual([row('Headphones').price, row('Headphones').bought], [150, true]);
  assert.strictEqual(row('Booth 900').check, true); assert.strictEqual(row('Case').check, true);
  assert.deepStrictEqual(g('Desk'), ['DJ gear/Studio', 300, false]); assert.deepStrictEqual(g('Panels'), ['DJ gear/Studio', 100, false]);
  assert.deepStrictEqual(g('Tires'), ['DJ gear/Car', 1200, false]); assert.strictEqual(row('Insurance').monthly, true);
  assert.deepStrictEqual(g('Oil change'), ['DJ gear/Car', 60, false]);
  assert.deepStrictEqual([row('Tent').price, row('Tent').note, row('Stove').price], [220, '4 person', 45]); assert.match(row('Stove').note, /example\.com\/s/);
  assert.deepStrictEqual(g('Rug'), ['Room', 120, false]); assert.strictEqual(row('Lamp').price, 40); assert.strictEqual(row('Art').check, true);
  assert.strictEqual(row('After the block: Cables').price, 35);
  assert.deepStrictEqual(read.skipped.map((s) => s.reason.split(/[:,]/)[0]).sort(), ['a total', 'a total', 'crossed out in the note', 'money coming in'].sort());
});
test('no priced line is lost: each $ line is a row, a group or on the skipped list', () => {
  const seen = [...read.rows.map((r) => r.line), ...read.skipped.map((s) => s.line)].join('\n');
  for (const l of note.split('\n').filter((x) => /\$\s*\d/.test(x) && !/^\$60$/.test(x))) {
    const t = l.replace(/^[\s\-*|]+|\[[ x]\]\s*|\|.*$/g, '').trim().slice(0, 12);
    assert.ok(seen.includes(t) || /^Studio/.test(t), l);
  }
});
test('adds once; a second run adds nothing; ticks, prices, renames and deletes here win', () => {
  const a = R.applyNote(B.empty(), read, 2027, pickNew(B.empty()));
  assert.ok(a.report.items >= 12); assert.strictEqual(a.data.cats.find((c) => c.name === 'Studio').caps[2027], 2000); assert.ok(a.data.cats.some((c) => c.name === 'Buffer' && c.caps[2027] === 400));
  assert.deepStrictEqual(pickNew(a.data), {});
  let d = B.clean(JSON.parse(JSON.stringify(a.data)));
  const id = (n) => d.items.find((i) => i.name === n).id;
  d = B.apply(d, { op: 'buy', id: id('Desk'), date: '2027-01-05', price: 280 });
  d = B.apply(d, { op: 'item.set', id: id('Tires'), patch: { price: 999, name: 'New tires' } });
  d = B.apply(d, { op: 'item.del', id: id('Tent') });
  assert.deepStrictEqual(pickNew(d), {});
  const edited = R.readNote(note.replace('Desk | 300', 'Desk | 350\n- Stool $40'));
  const p = pickNew(d, 2027, edited);
  assert.deepStrictEqual(Object.values(p), [40]);
  const b = R.applyNote(d, edited, 2027, p).data;
  assert.strictEqual(b.items.length, d.items.length + 1);
  for (const i of d.items) assert.deepStrictEqual(b.items.find((x) => x.id === i.id), i);
});
test('an older import under another year is not doubled, and its ticks and caps stay', () => {
  const old = B.importBlock(B.empty(), B.blocksIn(note)[0], 2026).data, p = pickNew(old);
  for (const n of ['Paint', 'Rug', 'Lamp']) assert.ok(!Object.hasOwn(p, row(n).key), n);
  const out = R.applyNote(old, read, 2027, p).data;
  for (const i of old.items) assert.deepStrictEqual(out.items.find((x) => x.id === i.id), i);
  for (const c of old.cats) assert.deepStrictEqual(out.cats.find((x) => x.id === c.id), c);
  assert.deepStrictEqual(out.totals, old.totals);
});
test('same name in two groups, or twice in one group, is two things', () => {
  const r = R.readNote('## A\n- Cable $5\n- Cable $9\n## B\n- Cable $5'), x = R.applyNote(B.empty(), r, 2027, pickNew(B.empty(), 2027, r));
  assert.strictEqual(x.data.items.length, 3); assert.deepStrictEqual(pickNew(x.data, 2027, r), {});
});
test('the background side keeps a copy before adding, and picks only what was ticked', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-bnote-')), ctx = { dataDir: dir, config: { budget: { alerts: false } }, saveConfig() {}, broadcast() {}, snapshot: true, app: { getPath: () => dir } };
  const start = B.apply(B.empty(), { op: 'cat.add', id: 'c1', name: 'DJ gear' });
  fs.writeFileSync(path.join(dir, 'budget.json'), JSON.stringify(start));
  const api = require('./main.js').register(ctx), k = row('Mixer').key;
  const r = api.budgetNoteImport(note, 2027, { [k]: 1000 });
  assert.deepStrictEqual([r.report.items, r.data.items[0].price, r.data.items[0].cat], [1, 1000, 'c1']);
  const bak = fs.readdirSync(path.join(dir, 'budget-backups')).find((f) => f.startsWith('before-import'));
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'budget-backups', bak))).items.length, 0);
  assert.strictEqual(api.budgetNoteImport(note, 2027, { [k]: 1000 }).report.items, 0);
  assert.throws(() => api.budgetNoteImport(note, 2027, null));
  fs.rmSync(dir, { recursive: true, force: true });
});
