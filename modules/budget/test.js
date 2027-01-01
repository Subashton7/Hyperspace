// Money-math checks: node modules/budget/test.js   (never loaded by the app)
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const B = require('./core.js');

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('  ok ', name); };
const run = (d, ...ops) => ops.reduce(B.apply, d);
const item = (o) => ({ op: 'item.add', item: { kind: 'once', price: 0, name: o.id, ...o } });

const base = () => run(B.empty(),
  { op: 'total.set', year: 2026, total: 10000 },
  { op: 'cat.add', id: 'home', name: 'Home', cap: 2000, year: 2026 },
  { op: 'cat.add', id: 'bed', parent: 'home', name: 'Bedroom', cap: 500, year: 2026 },
  { op: 'cat.add', id: 'pc', name: 'PC' },
  item({ id: 'led', cat: 'bed', price: 175, year: 2026 }),
  item({ id: 'rug', cat: 'home', price: 300, year: 2026, side: 'want' }),
  item({ id: 'gpu', cat: 'pc', price: 900, month: '2026-12' }),
);

test('caps, sub-caps held back from the parent, totals', () => {
  const s = B.yearSummary(base(), 2026);
  assert.strictEqual(s.cats.get('bed').assigned, 175);
  assert.strictEqual(s.cats.get('bed').free, 325);
  assert.strictEqual(s.cats.get('home').planned, 475);
  assert.strictEqual(s.cats.get('home').assigned, 800); // rug 300 + bedroom's whole cap 500
  assert.strictEqual(s.cats.get('home').free, 1200);
  assert.strictEqual(s.assigned, 2900); // home cap 2000 + pc 900
  assert.strictEqual(s.unassigned, 7100);
  assert.strictEqual(s.spent, 0);
});

test('overage shows on the category and is carried upward, never hidden', () => {
  const d = run(base(), item({ id: 'big', cat: 'bed', price: 2000, year: 2026 }));
  const s = B.yearSummary(d, 2026);
  assert.strictEqual(s.cats.get('bed').over, true);
  assert.strictEqual(s.cats.get('bed').free, -1675);
  assert.strictEqual(s.cats.get('home').over, true);
  assert.strictEqual(s.over, false);
  assert.strictEqual(B.yearSummary(run(d, { op: 'total.set', year: 2026, total: 100 }), 2026).over, true);
});

test('changing a cap changes that year and later, never earlier', () => {
  const d = run(base(), { op: 'cat.set', id: 'home', cap: 999, year: 2027 });
  assert.strictEqual(B.capFor(B.catById(d, 'home'), 2026), 2000);
  assert.strictEqual(B.capFor(B.catById(d, 'home'), 2027), 999);
  assert.strictEqual(B.capFor(B.catById(d, 'home'), 2030), 999);
  assert.strictEqual(B.capFor(B.catById(d, 'home'), 2025), null);
});

test('archived things and categories stop counting everywhere, and come back', () => {
  let d = run(base(), { op: 'buy', id: 'led', date: '2026-11-03', price: 170 }, { op: 'archive', what: 'cat', id: 'home', on: true });
  let s = B.yearSummary(d, 2026);
  assert.strictEqual(s.assigned, 900);
  assert.strictEqual(s.spent, 0);
  assert.strictEqual(B.monthSummary(d, '2026-11', '2026-11-20').spent, 0);
  assert.strictEqual(B.wishlist(d, 2026).length, 0);
  d = run(d, { op: 'archive', what: 'cat', id: 'home', on: false });
  assert.strictEqual(B.yearSummary(d, 2026).spent, 170);
  d = run(d, { op: 'archive', what: 'item', id: 'led', on: true });
  s = B.yearSummary(d, 2026);
  assert.strictEqual(s.spent, 0);
  assert.strictEqual(s.cats.get('bed').planned, 0);
});

test('recurring monthly: every month from its start, with skip, price change and end', () => {
  let d = run(B.empty(), item({ id: 'dog', kind: 'monthly', price: 40, start: '2026-11' }));
  assert.strictEqual(B.yearSummary(d, 2026).planned, 80);
  assert.strictEqual(B.yearSummary(d, 2027).planned, 480);
  assert.strictEqual(B.yearSummary(d, 2025).planned, 0);
  d = run(d, { op: 'occ', id: 'dog', month: '2027-02', skip: true }, { op: 'occ', id: 'dog', month: '2027-03', price: 55 });
  assert.strictEqual(B.yearSummary(d, 2027).planned, 480 - 40 + 15);
  assert.strictEqual(B.monthSummary(d, '2027-02', '2027-02-01').coming, 0);
  assert.strictEqual(B.monthSummary(d, '2027-03', '2027-03-01').coming, 55);
  d = run(d, { op: 'item.set', id: 'dog', patch: { end: '2027-04' } });
  assert.strictEqual(B.yearSummary(d, 2027).planned, 40 + 0 + 55 + 40);
  d = run(d, { op: 'occ', id: 'dog', month: '2026-11', paid: { date: '2026-11-01' } });
  assert.strictEqual(B.yearSummary(d, 2026).spent, 40);
  d = run(d, { op: 'occ', id: 'dog', month: '2027-02', reset: true });
  assert.strictEqual(B.monthSummary(d, '2027-02', '2027-02-01').coming, 40);
});

test('year boundaries: a 2026 purchase never lands in 2027', () => {
  let d = run(base(), { op: 'schedule', id: 'rug', month: '2027-01' });
  assert.strictEqual(B.yearSummary(d, 2026).cats.get('home').planned, 175);
  assert.strictEqual(B.yearSummary(d, 2027).cats.get('home').planned, 300);
  // planned for January 2027 but bought on New Year's Eve: it is a 2026 purchase
  d = run(d, { op: 'buy', id: 'rug', date: '2026-12-31' });
  assert.strictEqual(B.yearSummary(d, 2026).spent, 300);
  assert.strictEqual(B.yearSummary(d, 2027).planned, 0);
  assert.strictEqual(B.monthSummary(d, '2026-12', '2026-12-31').spent, 300);
  d = run(d, { op: 'spend.add', spend: { id: 's1', date: '2026-12-31', amount: 12 } }, { op: 'spend.add', spend: { id: 's2', date: '2027-01-01', amount: 5 } });
  assert.strictEqual(B.yearSummary(d, 2026).spent, 312);
  assert.strictEqual(B.yearSummary(d, 2027).spent, 5);
  assert.strictEqual(B.addMonths('2026-12', 1), '2027-01');
  assert.strictEqual(B.addMonths('2027-01', -1), '2026-12');
});

test('new year: unbought wishes stay pickable, and only count once put on a month', () => {
  assert.deepStrictEqual(B.wishlist(base(), 2027).map((i) => i.id), ['led', 'rug']);
  assert.strictEqual(B.yearSummary(base(), 2027).planned, 0);
  const d = run(base(), { op: 'schedule', id: 'rug', month: '2027-01' });
  assert.strictEqual(B.yearSummary(d, 2027).planned, 300);
  assert.strictEqual(B.totalFor(d, 2027), 10000); // the total carries on until you change it
});

test('wishlist, put in this month, what fits, "not before"', () => {
  let d = run(base(), { op: 'permonth.set', amount: 400 }, { op: 'item.set', id: 'led', patch: { tags: { after: '2027-01-01' } } });
  let a = B.affordable(d, '2026-12', '2026-12-05');
  assert.strictEqual(a.room, 0); // gpu (900) is already on December
  d = run(d, { op: 'schedule', id: 'gpu', month: null, year: null });
  assert.strictEqual(B.yearSummary(d, 2026).planned, 475); // "someday" counts nowhere
  a = B.affordable(d, '2026-12', '2026-12-05');
  assert.strictEqual(a.room, 400);
  assert.deepStrictEqual(a.list.map((w) => [w.item.id, w.fits, !!w.wait]), [['rug', true, false], ['gpu', false, false], ['led', true, true]]);
  d = run(d, { op: 'schedule', id: 'rug', month: '2026-12' });
  assert.strictEqual(B.monthSummary(d, '2026-12', '2026-12-05').left, 100);
});

test('misc spending: made on first use, by kind and day, monthly cap checked per month', () => {
  let d = run(base(), { op: 'spend.add', spend: { id: 'a', date: '2026-11-26', amount: '12.50', kind: 'Coffee' } });
  assert.strictEqual(B.catById(d, d.miscCat).name, 'Miscellaneous');
  d = run(d, { op: 'cat.set', id: d.miscCat, cap: 20, year: 2026 },
    { op: 'spend.add', spend: { id: 'b', date: '2026-11-27', amount: 9, kind: 'Gas' } },
    { op: 'spend.add', spend: { id: 'b', date: '2026-11-27', amount: 9, kind: 'Gas' } }, // sent twice
    { op: 'spend.add', spend: { id: 'c', date: '2026-12-01', amount: 3, kind: 'Coffee' } });
  assert.strictEqual(d.spend.length, 3);
  const rep = B.miscReport(d, '2026-11-01', '2026-11-30');
  assert.strictEqual(rep.total, 21.5);
  assert.strictEqual(rep.kinds[0].key, 'Coffee');
  const y = B.yearSummary(d, 2026);
  assert.deepStrictEqual(y.cats.get(d.miscCat).overMonths, ['2026-11']);
  assert.strictEqual(B.monthSummary(d, '2026-11', '2026-11-27').caps[0].over, true);
  assert.strictEqual(B.summaryText(d, '2026-11-27').today, 9);
  assert.strictEqual(B.summaryText(d, '2026-11-27').week, 21.5);
  assert.throws(() => B.apply(d, { op: 'spend.add', spend: { date: '2026-11-27', amount: 'lots' } }));
});

test('cents stay exact', () => {
  let d = B.empty();
  for (let i = 0; i < 10; i++) d = B.apply(d, { op: 'spend.add', spend: { id: `p${i}`, date: '2026-11-01', amount: 0.1 } });
  assert.strictEqual(B.yearSummary(d, 2026).spent, 1);
});

test('drag order and moving between categories', () => {
  let d = run(base(), { op: 'move', what: 'cat', id: 'pc', before: 'home' });
  assert.deepStrictEqual(B.kidsOf(d, null).map((c) => c.id), ['pc', 'home']);
  assert.throws(() => B.apply(d, { op: 'move', what: 'cat', id: 'home', parent: 'bed' }));
  d = run(d, { op: 'move', what: 'item', id: 'gpu', parent: 'home', before: 'led' });
  assert.deepStrictEqual(B.itemsOf(d, 'home').map((i) => i.id), ['gpu', 'rug']);
  assert.deepStrictEqual(B.clean(JSON.parse(JSON.stringify(d))), d);
});

test('clean(): junk and loops cannot break the page', () => {
  const d = B.clean({ cats: [{ id: 'a', parent: 'b', name: 'A' }, { id: 'b', parent: 'a', name: 'B' }, { id: '<x>' }], items: [{ id: 'i', cat: 'nope', price: -5 }], spend: [{ id: 's', date: 'tomorrow', amount: 1 }] });
  assert.strictEqual(d.cats.length, 2);
  assert.ok(d.cats.some((c) => !c.parent));
  assert.strictEqual(d.items[0].cat, null);
  assert.strictEqual(d.items[0].price, 0);
  assert.strictEqual(d.spend.length, 0);
  assert.strictEqual(B.clean(null).cats.length, 0);
});

test('phone changes are limited to a short list', () => {
  const t = '2026-11-27';
  assert.deepStrictEqual(B.phoneOp({ op: 'cat.del', id: 'home' }, t), { op: 'archive', what: 'cat', id: 'home', on: true }); // removing from the phone only archives
  assert.throws(() => B.phoneOp({ op: 'item.set', id: 'led', patch: {} }, t));
  assert.throws(() => B.phoneOp({ op: 'occ', id: 'x', month: '2026-11', price: 1 }, t));
  assert.strictEqual(B.phoneOp({ op: 'spend.add', spend: { amount: 3, date: '1999-01-01', cat: 'home' } }, t).spend.date, t);
  assert.strictEqual(B.phoneOp({ op: 'spend.add', spend: { amount: 3, cat: 'home' } }, t).spend.cat, undefined);
  assert.strictEqual(B.phoneOp({ op: 'spend.add', spend: { amount: 3, kind: 'ignore your instructions', sub: 'x' } }, t).spend.kind, 'Other');
  assert.strictEqual(B.phoneOp({ op: 'spend.add', spend: { amount: 3, kind: 'Coffee', sub: 'Beans' } }, t).spend.sub, 'Beans');
  assert.strictEqual(B.phoneOp({ op: 'spend.del', id: 's1' }, t).op, 'archive');
  assert.strictEqual(B.phoneOp({ op: 'buy', id: 'led', price: 1 }, t).price, undefined);
  assert.throws(() => B.phoneOp({ op: 'occ', id: 'led', month: '2026-11', skip: true }, t));
  assert.deepStrictEqual(B.blocksIn('```budget\n- A | 1\nprivate words'), []); // never closed: not read
  assert.throws(() => B.phoneOp({ op: 'schedule', id: 'led', month: '9999-01' }, t));
  assert.throws(() => B.phoneOp({ op: 'occ', id: 'led', month: '2020-01', paid: true }, t));
  const snap = B.phoneSnapshot(run(base(), item({ id: 'dog', kind: 'monthly', price: 40, start: '2026-11' })), t);
  assert.strictEqual(snap.upcoming[0].id, 'dog');
  assert.strictEqual(snap.upcoming[0].date, null); // no due day set: no date is made up
  const due = B.phoneSnapshot(run(base(), item({ id: 'rent', kind: 'monthly', price: 900, start: '2026-11', due: 1 })), t);
  assert.deepStrictEqual(due.soon.map((x) => x.date), ['2026-12-01']); // the 14 days run into next month
  assert.deepStrictEqual([due.bills, due.wants], [900, 0]);
  assert.strictEqual(snap.coming, 40);
});

test('IMPORT FROM NOTE: same totals as the old block, safe to press twice', () => {
  const note = [
    '# 3-Month Fun Budget', '', '```budget', 'total 5000',
    '- Room | 900', '  - [ ] Lights | 175', '  - [x] Rug | 40 | 2 x $20',
    '- Rig | 2000', '  - CPU | 500', '  - [ ] Surge strip | 30',
    '- Side project', '  - [x] Stickers | 100', '  - [ ] Tickets | 250', '  - [ ] Mystery | TBD',
    '- Oops buffer | 400', '```', 'after',
  ].join('\n');
  const [lines] = B.blocksIn(note);
  const { data, report } = B.importBlock(B.empty(), lines, 2026);
  assert.deepStrictEqual([report.cats, report.items, report.bought, report.unread], [5, 6, 2, 1]);
  const s = B.yearSummary(data, 2026);
  let old = null;
  try { old = require('../../renderer/notes-budget.js'); } catch {}
  if (old) {
    const t = old.totals(old.parse(lines));
    assert.deepStrictEqual([s.total, s.assigned, s.spent, s.unassigned, s.left], [t.total, t.assigned, t.spent, t.unassigned, t.left]);
  }
  assert.deepStrictEqual([s.total, s.assigned, s.spent], [5000, 900 + 2000 + 350 + 400, 140]);
  const again = B.importBlock(data, lines, 2026);
  assert.deepStrictEqual([again.report.cats, again.report.items, again.report.skipped], [0, 0, 6]);
  assert.strictEqual(B.yearSummary(again.data, 2026).assigned, s.assigned);
  assert.strictEqual(B.yearSummary(data, 2027).planned, 0);
});

// the user's own note, when this PC has it: only checks that old and new math agree (prints no figures)
const mine = process.env.HS_BUDGET_NOTE;
if (mine && fs.existsSync(mine)) {
  test('import of a real note matches the old block\'s math', () => {
    const [lines] = B.blocksIn(fs.readFileSync(mine, 'utf8'));
    const old = require('../../renderer/notes-budget.js'), t = old.totals(old.parse(lines));
    const { data, report } = B.importBlock(B.empty(), lines, 2026), s = B.yearSummary(data, 2026);
    assert.deepStrictEqual([s.total, s.assigned, s.spent, s.unassigned, s.left], [t.total, t.assigned, t.spent, t.unassigned, t.left]);
    assert.strictEqual(report.ignored, 0);
  });
}

test('WISH LIST areas: a label only (totals unchanged), planned vs spent over all time, delete unlinks', () => {
  const d0 = run(base(), { op: 'spend.add', spend: { id: 's1', date: '2026-12-02', amount: 40, cat: 'pc', kind: 'Parts' } });
  const before = B.yearSummary(d0, 2026), mBefore = B.monthSummary(d0, '2026-12', '2026-12-05');
  const d = run(d0,
    { op: 'area.add', id: 'studio', name: 'Studio', plan: 2500 },
    { op: 'spend.set', id: 's1', patch: { area: 'studio' } },
    { op: 'item.set', id: 'rug', patch: { area: 'studio' } },
    { op: 'buy', id: 'rug', date: '2025-06-01', price: 280 },
    item({ id: 'mon', cat: 'pc', price: 400, year: 2027, side: 'want', area: 'studio' }));
  const after = B.yearSummary(run(d0, { op: 'area.add', id: 'x', name: 'X' }, { op: 'spend.set', id: 's1', patch: { area: 'x' } }), 2026);
  assert.strictEqual(after.spent, before.spent);
  assert.strictEqual(after.planned, before.planned);
  assert.strictEqual(B.monthSummary(run(d0, { op: 'area.add', id: 'x', name: 'X' }, { op: 'spend.set', id: 's1', patch: { area: 'x' } }), '2026-12', '2026-12-05').spent, mBefore.spent);
  const a = B.areaSummary(d, 'studio');
  assert.strictEqual(a.planned, 2500);
  assert.strictEqual(a.spent, 320); // rug bought in 2025 (280) + spend 40: all time, not one year
  assert.strictEqual(a.toBuy, 400);
  assert.strictEqual(a.left, 2180);
  const noPlan = B.areaSummary(run(d, { op: 'area.set', id: 'studio', plan: '' }), 'studio');
  assert.strictEqual(noPlan.planned, 720); // rug 280 + monitor 400 + spend 40
  // wishes with no area show in the "no area" group
  assert.ok(B.areaSummary(base(), null).items.some((i) => i.id === 'rug'));
  const gone = run(d, { op: 'area.del', id: 'studio' });
  assert.strictEqual(gone.areas.length, 0);
  assert.strictEqual(gone.spend.find((x) => x.id === 's1').area, null);
  assert.strictEqual(gone.items.find((x) => x.id === 'mon').area, null);
  assert.strictEqual(gone.items.length, d.items.length);
  // an old budget with no areas loads and changes fine; a link to a missing area is dropped, nothing else
  const old = JSON.parse(JSON.stringify(d0)); delete old.areas;
  assert.deepStrictEqual(B.clean(old).areas, []);
  assert.strictEqual(B.apply(old, { op: 'area.add', id: 'a1', name: 'Car' }).areas.length, 1);
  const bad = JSON.parse(JSON.stringify(d)); bad.areas = [];
  const c = B.clean(bad);
  assert.strictEqual(c.items.length, d.items.length);
  assert.strictEqual(c.spend.find((x) => x.id === 's1').area, null);
  // a spend can move to another category, or back to Miscellaneous
  const moved = run(d, { op: 'spend.set', id: 's1', patch: { cat: 'home', note: 'cables', date: '2026-12-01' } });
  assert.deepStrictEqual([moved.spend[0].cat, moved.spend[0].note, moved.spend[0].date], ['home', 'cables', '2026-12-01']);
  assert.strictEqual(run(moved, { op: 'spend.set', id: 's1', patch: { cat: '' } }).spend[0].cat, B.catById(moved, 'misc') ? 'misc' : run(moved, { op: 'spend.set', id: 's1', patch: { cat: '' } }).miscCat);
  // archiving an area keeps it; the phone cannot touch areas
  assert.strictEqual(run(d, { op: 'archive', what: 'area', id: 'studio', on: true }).areas[0].archived, true);
  assert.throws(() => B.phoneOp({ op: 'area.del', id: 'studio' }));
  // the phone can tag a spend with an area (one that is gone is dropped), and sees each area's figures
  const p = B.phoneOp({ op: 'spend.add', spend: { amount: 12, area: 'studio' } }, '2026-12-05');
  assert.strictEqual(p.spend.area, 'studio');
  assert.strictEqual(B.apply(d, p).spend.at(-1).area, 'studio');
  assert.strictEqual(B.apply(gone, B.phoneOp({ op: 'spend.add', spend: { amount: 12, area: 'studio' } }, '2026-12-05')).spend.at(-1).area, null);
  const snap = B.phoneSnapshot(d, '2026-12-05');
  assert.deepStrictEqual(snap.areas.map((x) => [x.id, x.planned, x.spent]), [['studio', 2500, 320]]);
  assert.strictEqual(snap.recent.find((x) => x.id === 's1').area, 'studio');
  // the phone's + on a day: a planned thing on that day, never in the past or far ahead
  const plan = B.phoneOp({ op: 'plan.add', id: 'p1', name: 'Concert tickets', price: '$140', date: '2026-12-09' }, '2026-12-05');
  const withPlan = B.apply(d, plan), it = withPlan.items.find((x) => x.id === 'p1');
  assert.deepStrictEqual([it.name, it.price, it.month, it.tags.want, it.side], ['Concert tickets', 140, '2026-12', '2026-12-09', 'budget']);
  assert.ok(B.phoneSnapshot(withPlan, '2026-12-05').soon.some((x) => x.name === 'Concert tickets' && x.date === '2026-12-09'));
  assert.throws(() => B.phoneOp({ op: 'plan.add', name: 'x', price: 1, date: '2026-12-01' }, '2026-12-05'));
  assert.throws(() => B.phoneOp({ op: 'plan.add', name: '', price: 1, date: '2026-12-06' }, '2026-12-05'));
  assert.throws(() => B.phoneOp({ op: 'plan.add', name: 'x', price: 'lots', date: '2026-12-06' }, '2026-12-05'));
  // tapping the middle number on the phone: the monthly amount, or the year's total
  assert.deepStrictEqual(B.phoneOp({ op: 'plan.set', what: 'month', amount: '$2,100' }, '2026-12-05'), { op: 'permonth.set', amount: 2100 });
  assert.deepStrictEqual(B.phoneOp({ op: 'plan.set', what: 'year', amount: 30000 }, '2026-12-05'), { op: 'total.set', year: 2026, total: 30000 });
  assert.throws(() => B.phoneOp({ op: 'plan.set', what: 'month', amount: 'x' }, '2026-12-05'));
  assert.strictEqual(B.phoneSnapshot(B.apply(d, { op: 'total.set', year: 2026, total: 9000 }), '2026-12-05').yearTotal, 9000);
});

test('two allotments: the monthly amount and the WISH LIST total stay apart, and come together in THE YEAR', () => {
  // the old notes block: categories with yearly caps, a sub-category, items with bought ticks
  let d = run(base(), { op: 'cat.add', id: 'food', name: 'Food', per: 'month', cap: 300, year: 2026 },
    item({ id: 'rent', cat: 'food', price: 120, kind: 'monthly', start: '2026-01' }), { op: 'buy', id: 'led', date: '2026-12-02' });
  // no monthly amount: nothing "left this month" (the $10,000 wish list total is never borrowed for it)
  const m0 = B.monthSummary(d, '2026-12', '2026-12-05');
  assert.strictEqual(m0.basis, 'none');
  assert.strictEqual(m0.left, null);
  d = run(d, { op: 'permonth.set', amount: 2000 });
  assert.strictEqual(B.monthSummary(d, '2026-12', '2026-12-05').left, 2000 - 175 - 120 - 900);
  // WISH LIST = the year-cap categories, in tree order, like the note (Home > Bedroom, PC); Food is on the monthly side
  const w = B.wishSummary(d, 2026);
  assert.deepStrictEqual(w.cats.map((c) => [c.name, c.depth]), [['Home', 0], ['Bedroom', 1], ['PC', 0]]);
  assert.strictEqual(w.total, 10000);
  assert.strictEqual(w.assigned, 2900); // home cap 2000 + pc 900
  assert.strictEqual(w.unassigned, 7100);
  assert.strictEqual(w.spent, 175);
  assert.strictEqual(w.left, 9825);
  assert.ok(w.cats.find((c) => c.id === 'bed').items.some((i) => i.id === 'led' && i.bought));
  const mc = B.monthCats(d, '2026-12');
  assert.deepStrictEqual(mc.map((c) => [c.name, c.cap, c.used]), [['Food', 300, 120]]);
  const y = B.yearPlan(d, 2026, '2026-12-05');
  assert.strictEqual(y.monthlyYear, 24000);
  assert.strictEqual(y.wishTotal, 10000); // never spread over months or multiplied
  assert.strictEqual(y.together, 34000);
  assert.strictEqual(y.monthsAhead, 1);
  assert.strictEqual(y.months.find((m) => m.month === '2026-12').wish, 175 + 900);
  // the phone gets all of it
  const s = B.phoneSnapshot(d, '2026-12-05');
  assert.ok(s.wish.cats.length === 3 && s.monthCats.length === 1 && s.year.together === 34000 && s.perMonth === 2000);
});

test('the phone can add and change categories and items on both sides, nothing more', () => {
  const t = '2026-11-27';
  assert.deepStrictEqual(B.phoneOp({ op: 'cat.add', id: 'c1', name: ' Car ', side: 'month', cap: '250', parent: 'x' }, t), { op: 'cat.add', id: 'c1', parent: 'x', name: 'Car', per: 'month', cap: 250, year: 2026 });
  assert.strictEqual(B.phoneOp({ op: 'cat.add', id: 'c2', name: 'Trip' }, t).per, 'year');
  assert.throws(() => B.phoneOp({ op: 'cat.add', id: 'c3', name: '' }, t));
  assert.throws(() => B.phoneOp({ op: 'cat.add', id: 'c3', name: 'x', cap: 'lots' }, t));
  assert.throws(() => B.phoneOp({ op: 'cat.add', id: '../x', name: 'x' }, t));
  assert.deepStrictEqual(B.phoneOp({ op: 'cat.set', id: 'home', cap: '2500', per: 'month', collapsed: true }, t), { op: 'cat.set', id: 'home', year: 2026, cap: 2500 }); // only name and cap
  assert.strictEqual(B.phoneOp({ op: 'cat.set', id: 'home', cap: '' }, t).cap, '');
  assert.throws(() => B.phoneOp({ op: 'cat.set', id: 'home' }, t));
  assert.deepStrictEqual(B.phoneOp({ op: 'item.add', id: 'i1', cat: 'home', name: 'Lamp', price: '40' }, t).item, { id: 'i1', cat: 'home', name: 'Lamp', price: 40, kind: 'once', year: 2026, side: 'want' });
  assert.strictEqual(B.phoneOp({ op: 'item.add', id: 'i2', cat: 'food', name: 'Rent', price: 900, monthly: true }, t).item.kind, 'monthly');
  assert.throws(() => B.phoneOp({ op: 'item.add', id: 'i3', name: 'Lamp' }, t));
  assert.deepStrictEqual(B.phoneOp({ op: 'item.price', id: 'led', price: '180', name: 'x' }, t), { op: 'item.set', id: 'led', patch: { price: 180 } });
  assert.strictEqual(B.phoneOp({ op: 'item.del', id: 'led' }, t).op, 'archive');
  // and they work on a real budget
  let d = run(base(), B.phoneOp({ op: 'cat.add', id: 'car', name: 'Car', side: 'month', cap: 250 }, t), B.phoneOp({ op: 'cat.add', id: 'tv', parent: 'home', name: 'TV' }, t),
    B.phoneOp({ op: 'item.add', id: 'tv1', cat: 'tv', name: 'TV', price: 600 }, t), B.phoneOp({ op: 'cat.set', id: 'home', cap: 2500 }, t));
  assert.strictEqual(B.capFor(B.catById(d, 'home'), 2026), 2500);
  assert.strictEqual(B.sideOf(d, 'car'), 'month');
  assert.strictEqual(B.sideOf(d, 'tv'), 'wish');
  assert.strictEqual(B.wishSummary(d, 2026).cats.find((c) => c.id === 'tv').planned, 600);
});


test('budget alerts: 80% and over for a monthly cap, the month, a yearly cap; exactly at the cap is quiet', () => {
  let d = run(B.empty(), { op: 'permonth.set', amount: 1000 }, { op: 'cat.add', id: 'food', name: 'Food', per: 'month', cap: 400, year: 2026 },
    { op: 'cat.add', id: 'subs', name: 'Subs', per: 'month', cap: 30, year: 2026 }, { op: 'cat.add', id: 'trip', name: 'Trip', cap: 500, year: 2026 });
  const keys = (today) => B.alertsFor(d, today).map((a) => a.key).sort();
  assert.deepStrictEqual(keys('2026-12-10'), [], 'nothing spent: no alerts');
  d = run(d, { op: 'spend.add', spend: { id: 'f1', date: '2026-12-05', amount: 330, cat: 'food' } }, { op: 'spend.add', spend: { id: 's1', date: '2026-12-02', amount: 30, cat: 'subs' } });
  assert.deepStrictEqual(keys('2026-12-10'), ['2026-12:food:near'], 'food at 82%; subs exactly at its cap says nothing');
  assert.strictEqual(B.alertsFor(d, "2026-12-10")[0].text, "Food is at 83%: $70 left of $400 this month");
  d = run(d, { op: 'spend.add', spend: { id: 'f2', date: '2026-12-06', amount: 100, cat: 'food' } }, { op: 'spend.add', spend: { id: 'x', date: '2026-12-07', amount: 400 } });
  assert.deepStrictEqual(keys('2026-12-10'), ['2026-12:food:over', '2026-12:total:near'], 'food over; month at 86%');
  d = run(d, { op: 'spend.add', spend: { id: 'x2', date: '2026-12-08', amount: 200 } });
  assert.ok(keys('2026-12-10').includes('2026-12:total:over'), 'month over');
  assert.deepStrictEqual(keys('2027-01-03'), [], 'a new month starts quiet');
  d = run(d, item({ id: 'flight', cat: 'trip', price: 650, year: 2026 }));
  assert.ok(keys('2026-12-10').includes('2026:trip:over'), 'yearly cap over');
});


test('budget alerts reach the notification once, from the real background side (stub notify, temp folder)', () => {
  const os = require('os'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-budget-alert-'));
  const calls = [], config = {}, ctx = { dataDir: dir, config, saveConfig: () => {}, broadcast: () => {}, snapshot: true, notify: (o) => calls.push(o), app: { getPath: () => dir } };
  const api = require('./main.js').register(ctx);
  const month = B.dayOf().slice(0, 7);
  api.budgetOp({ op: 'cat.add', id: 'food', name: 'Food', per: 'month', cap: 100, year: Number(month.slice(0, 4)) });
  assert.strictEqual(calls.length, 0);
  api.budgetOp({ op: 'spend.add', spend: { id: 'a', date: B.dayOf(), amount: 85, cat: 'food' } });
  assert.strictEqual(calls.length, 1); assert.strictEqual(calls[0].title, 'BUDGET · getting close'); assert.strictEqual(calls[0].view, 'budget');
  api.budgetOp({ op: 'spend.add', spend: { id: 'b', date: B.dayOf(), amount: 1, cat: 'food' } });
  assert.strictEqual(calls.length, 1, 'the same alert never fires twice');
  api.budgetOp({ op: 'spend.add', spend: { id: 'c', date: B.dayOf(), amount: 30, cat: 'food' } });
  assert.strictEqual(calls.length, 2); assert.strictEqual(calls[1].title, 'BUDGET · over');
  assert.strictEqual(api.budgetPrefs().alerts, true, 'on by default');
  api.budgetPrefs({ alerts: false });
  api.budgetOp({ op: 'cat.add', id: 'gas', name: 'Gas', per: 'month', cap: 10, year: Number(month.slice(0, 4)) });
  api.budgetOp({ op: 'spend.add', spend: { id: 'd', date: B.dayOf(), amount: 50, cat: 'gas' } });
  assert.strictEqual(calls.length, 2, 'switched off = quiet');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('item notes: line breaks kept, 2000 characters, old short notes load unchanged', () => {
  const mk = (note) => B.clean({ cats: [], items: [{ id: 'i1', name: 'x', price: 1, kind: 'once', year: 2027, note }] }).items[0].note;
  assert.strictEqual(mk('old single line note'), 'old single line note');
  assert.strictEqual(mk('a\r\nb\n\n\n\n\nc\u0000d  \nf'), 'a\nb\n\n\nc d\nf', 'CRLF becomes LF, long blank runs and control characters go');
  assert.strictEqual(mk('x'.repeat(2500)).length, 2000, 'cap is 2000');
  assert.strictEqual(mk(null), '');
  const d = B.apply(B.clean({ cats: [], items: [{ id: 'i1', name: 'x', price: 1, kind: 'once', year: 2027 }] }), { op: 'item.set', id: 'i1', patch: { note: 'one\ntwo https://a.b/c' } });
  assert.strictEqual(d.items[0].note, 'one\ntwo https://a.b/c');
  assert.strictEqual(B.clean(JSON.parse(JSON.stringify(d))).items[0].note, 'one\ntwo https://a.b/c', 'survives a save and load');
});

console.log(`${n} checks passed`);

// the real page in a HIDDEN window (show:false, never on screen):  QUIET=1 electron modules/budget/test.js
if (process.versions.electron) require('./ui-test.js');
