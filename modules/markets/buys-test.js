// MARKETS > MY BUYS maths and storage checks. No network, no Electron:   node modules/markets/buys-test.js
// Every expected number is worked out by hand in the comment above it.
'use strict';
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const B = require('./buys.js');
const { createStore } = require('./buys-store.js');

let n = 0;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m || ''}: got ${a}, wanted ${b}`);
const test = async (name, fn) => { await fn(); n++; console.log('  ok ', name); };
const unix = (iso) => Math.floor(Date.parse(iso) / 1000);

// ---------- made-up prices (dates are the exchange's own days) ----------
// AAA, no splits. Calendar: Wed 2025-12-31, Thu 2026-01-01 holiday, Fri 01-02, Sat 01-03, Sun 01-04, Mon 01-05, Tue 01-06, Wed 01-07, Thu 01-08.
const AAA = { '2025-12-31': 9, '2026-01-02': 10, '2026-01-05': 11, '2026-01-06': 12, '2026-01-07': 12, '2026-01-08': 15, '2026-12-03': 19, '2026-12-04': 20 };
// BBB: a 2-for-1 split on Mon 2026-06-15. Closes are as Yahoo gives them: split-adjusted (so 01-02's real price was 20, shown as 10).
const BBB = { '2026-01-02': 10, '2026-03-02': 12, '2026-06-12': 15, '2026-06-15': 16, '2026-09-01': 18, '2026-12-03': 19, '2026-12-04': 20 };
// CCC: a 10-for-1 split on Mon 2026-03-02 (real price on 01-02 was 100, shown as 10).
const CCC = { '2026-01-02': 10, '2026-03-02': 12, '2026-12-04': 20 };
const raw = (bars, o) => ({ meta: { cur: 'USD', tz: 'America/New_York', regEnd: unix('2026-12-04T21:00:00Z'), ...(o && o.meta) }, d: Object.keys(bars), t: null, c: Object.values(bars), splits: o && o.splits !== undefined ? o.splits : [] });
const splitOn = (date, ratio) => ({ date, ratio });
const SETS = {
  AAA: raw(AAA),
  BBB: raw(BBB, { splits: [splitOn('2026-06-15', 2)] }),
  CCC: raw(CCC, { splits: [splitOn('2026-03-02', 10)] }),
  'SAP.DE': raw({ '2026-01-02': 100, '2026-12-04': 150 }, { meta: { cur: 'EUR', tz: 'Europe/Berlin' } }),
  NOHIST: null, // a source with no daily history (Finnhub free)
  NOSPLIT: raw(AAA, { splits: null }), // history yes, split list not given
};
const QUOTES = { AAA: 20, BBB: 20, CCC: 20, 'SAP.DE': 150, NOHIST: 20, NOSPLIT: 20 };
const FRI_AFTER_CLOSE = unix('2026-12-04T21:30:00Z'); // Fri 4 Dec 2026 4:30 pm New York: the session is over
const SUNDAY = unix('2026-12-06T15:00:00Z');
const deps = (extra) => ({
  daily: async (s) => { const r = SETS[s]; if (r === null) { const e = new Error('no history'); e.code = 'nohistory'; throw e; } if (!r) throw new Error('no such ticker'); return r; },
  quote: async (s) => { if (!(s in QUOTES)) throw new Error('no quote'); return { price: QUOTES[s], time: FRI_AFTER_CLOSE - 1800, cur: (SETS[s] && SETS[s].meta.cur) || 'USD' }; },
  ...extra,
});
let idn = 0;
const lot = (o) => ({ id: 'l' + ++idn, sym: 'AAA', name: '', date: '2026-01-02', dollars: null, shares: null, price: null, fee: null, note: '', sells: [], ...o });
const sell = (date, shares, price) => ({ id: 's' + ++idn, date, shares, price: price ?? null });
const rep = (lots, view, o) => B.build(lots, deps(o && o.deps), view || { type: 'all' }, { now: (o && o.now) || FRI_AFTER_CLOSE, today: (o && o.today) || '2026-12-04' });
const one = async (l, o) => { const r = await rep([l], { type: 'lot', id: l.id }, o); return { r, row: r.rows[0], g: r.groups[0] }; };
const rejects = async (fn, re, m) => { try { await fn(); } catch (e) { assert.ok(re.test(e.message), `${m}: wrong message "${e.message}"`); return; } assert.fail(`${m}: should have been refused`); };

(async () => {
  // ================= buys =================
  await test('dollars buy: $100 on Fri 2 Jan at close 10 -> 10 shares; now 20 -> worth 200; gain 100 (+100%)', async () => {
    const { row, g } = await one(lot({ dollars: 100 }));
    near(row.sharesBought, 10); near(row.cost, 100); near(row.worth, 200); near(g.gain, 100); near(g.pct, 100);
    assert.strictEqual(row.nowKind, 'close'); assert.strictEqual(g.nowPrice, 20); assert.ok(g.nowTime > 0, 'the time of the price is reported');
  });
  await test('shares buy: 5 shares on Mon 5 Jan (close 11) -> cost 55, worth 100, gain 45 (+81.8%)', async () => {
    const { g } = await one(lot({ date: '2026-01-05', shares: 5 }));
    near(g.paid, 55); near(g.worth, 100); near(g.gain, 45); near(g.pct, 45 / 55 * 100);
  });
  await test('typed price: $100 at 8 -> 12.5 shares, worth 250, gain 150; 5 shares at 8 -> cost 40, gain 60', async () => {
    const a = await one(lot({ dollars: 100, price: 8 })); near(a.row.sharesBought, 12.5); near(a.g.gain, 150); near(a.g.pct, 150);
    const b = await one(lot({ shares: 5, price: 8 })); near(b.g.paid, 40); near(b.g.gain, 60);
  });
  await test('fee: $100 with $5 fee at close 10 -> 9.5 shares (190 worth), gain 90; 5 shares at 11 + $2 fee -> cost 57, gain 43', async () => {
    const a = await one(lot({ dollars: 100, fee: 5 })); near(a.row.sharesBought, 9.5); near(a.g.worth, 190); near(a.g.gain, 90);
    const b = await one(lot({ date: '2026-01-05', shares: 5, fee: 2 })); near(b.g.paid, 57); near(b.g.gain, 43);
  });
  await test('dollars AND shares typed = the exact price: $100 for 8 shares -> 12.50 each, worth 160, gain 60; price lookup not needed', async () => {
    const { row, g } = await one(lot({ date: '2026-01-03', dollars: 100, shares: 8 })); // a Saturday: no shifting note because no close was used
    near(row.buyPrice, 12.5); near(g.gain, 60); assert.deepStrictEqual(row.notes, []);
  });

  // ================= splits =================
  await test('2-for-1 after the buy (BBB): $100 on 2 Jan at adjusted close 10 -> 10 of today\'s shares, worth 200, gain 100', async () => {
    near((await one(lot({ sym: 'BBB', dollars: 100 }))).g.gain, 100);
  });
  await test('2-for-1: 5 shares typed as they were on 2 Jan at the old price 20 -> 10 shares today (cost 100), gain 100; same with $100 at price 20', async () => {
    const a = await one(lot({ sym: 'BBB', shares: 5, price: 20 })); near(a.row.sharesBought, 10); near(a.g.paid, 100); near(a.g.gain, 100); near(a.row.buyPrice, 10);
    assert.strictEqual(a.row.splitsApplied.length, 1);
    const b = await one(lot({ sym: 'BBB', dollars: 100, price: 20 })); near(b.row.sharesBought, 10); near(b.g.gain, 100);
  });
  await test('split on the buy day itself is already in that day\'s units: 3 shares at 16 on 15 Jun -> 3 shares, cost 48, worth 60, gain 12', async () => {
    const { row, g } = await one(lot({ sym: 'BBB', date: '2026-06-15', shares: 3, price: 16 })); near(row.sharesBought, 3); near(g.gain, 12);
  });
  await test('10-for-1 (CCC): 3 shares at the old price 100 -> 30 shares, price 10, cost 300, worth 600, gain 300 (+100%)', async () => {
    const { row, g } = await one(lot({ sym: 'CCC', shares: 3, price: 100 })); near(row.sharesBought, 30); near(row.buyPrice, 10); near(g.gain, 300); near(g.pct, 100);
  });
  await test('Saturday buy, shares typed, before a Monday split: they meet Monday\'s close in the same units (5 x 16 = 80, worth 100, gain 20)', async () => {
    const { row, g } = await one(lot({ sym: 'BBB', date: '2026-06-13', shares: 5 }));
    near(row.sharesBought, 5); near(g.paid, 80); near(g.gain, 20); assert.strictEqual(row.buyDayUsed, '2026-06-15');
  });
  await test('split between buy and sale (BBB): buy 10 at 20 -> 20 shares, cost 200. Sell 5 on 2 Mar (before the split) at 24 -> 10 shares gone, +120. Sell 4 on 1 Sep (after) at 18 -> +72. Held 6 -> 120. Gain 120+120+72-200 = 112 (+56%)', async () => {
    const l = lot({ sym: 'BBB', shares: 10, price: 20, sells: [sell('2026-03-02', 5, 24), sell('2026-09-01', 4, 18)] });
    const { row, g } = await one(l);
    near(row.shares, 6); near(g.sold, 192); near(g.worth, 120); near(g.gain, 112); near(g.pct, 56);
    assert.strictEqual(await B.checkSales(l, deps(), { now: FRI_AFTER_CLOSE }), undefined);
  });
  await test('sale with no typed price uses that day\'s close and the split rule of that day: sell 2 on 2 Mar (BBB, adjusted close 12, pre-split) -> 4 shares gone at 12 = +48', async () => {
    const l = lot({ sym: 'BBB', shares: 10, price: 20, sells: [sell('2026-03-02', 2)] });
    const { row, g } = await one(l); near(row.shares, 16); near(g.sold, 48); near(g.gain, 16 * 20 + 48 - 200); // 320+48-200 = 168
  });

  // ================= sells =================
  await test('partial sell (AAA): $100 -> 10 shares. Sell 4 on 8 Jan at the close 15 -> +60; held 6 worth 120; gain 120+60-100 = 80. With typed price 16 -> +64, gain 84', async () => {
    const a = await one(lot({ dollars: 100, sells: [sell('2026-01-08', 4)] })); near(a.g.sold, 60); near(a.g.gain, 80); near(a.row.shares, 6);
    const b = await one(lot({ dollars: 100, sells: [sell('2026-01-08', 4, 16)] })); near(b.g.sold, 64); near(b.g.gain, 84);
  });
  await test('sold everything: needs no current price (NOHIST with typed price: 10 shares at 8, sold 10 at 9 -> +10)', async () => {
    const { g, row } = await one(lot({ sym: 'NOHIST', shares: 10, price: 8, sells: [sell('2026-01-08', 10, 9)] }));
    near(g.gain, 10); assert.strictEqual(row.shares, 0);
  });

  // ================= several buys of one company =================
  await test('company view: $100 on 2 Jan (10 sh) + 5 shares on 5 Jan (cost 55) -> paid 155, 15 shares worth 300, gain 145 (+93.5%), average price 155/15', async () => {
    const lots = [lot({ dollars: 100 }), lot({ date: '2026-01-05', shares: 5 }), lot({ sym: 'BBB', dollars: 50 })];
    const r = await rep(lots, { type: 'company', sym: 'AAA' });
    assert.strictEqual(r.rows.length, 2); const g = r.groups[0];
    near(g.paid, 155); near(g.worth, 300); near(g.gain, 145); near(g.pct, 145 / 155 * 100); near(g.shares, 15); near(g.buyPrice, 155 / 15); near(g.nowPrice, 20);
    assert.strictEqual(g.sym, 'AAA');
  });

  // ================= weekend, holiday, today =================
  // 10 shares bought 2 Jan at 10; all sold "Sat 3 Jan" with no price typed = Monday's close 11. Monday's move: 10 x (11 - 10) = 10; Tuesday: nothing held
  await test('a weekend sale counts on the Monday, not nowhere', async () => {
    const l = lot({ dollars: 100, sells: [sell('2026-01-03', 10)] });
    near((await rep([l], { type: 'day', mode: 'moved', date: '2026-01-05' })).groups[0].gain, 10);
    assert.strictEqual((await rep([l], { type: 'day', mode: 'moved', date: '2026-01-06' })).groups.length, 0);
  });
  // history fetched before the bell says 20 for today; the newer quote after the bell says 21: $100 at 10 = 10 shares, today's move 10 x (21 - 19) = 20
  await test('an older copy of today takes the newer closing quote', async () => {
    const l = lot({ dollars: 100 }), r = await rep([l], { type: 'day', mode: 'moved', date: '2026-12-04' }, { deps: { quote: async () => ({ price: 21, time: FRI_AFTER_CLOSE - 1800, cur: 'USD' }), daily: async () => JSON.parse(JSON.stringify(SETS.AAA)) } });
    near(r.groups[0].gain, 20);
  });
  await test('Saturday buy uses Monday\'s close and says so: $100 on Sat 3 Jan -> close 11 on Mon 5 Jan, 9.0909 shares, worth 181.82, gain 81.82', async () => {
    const { row, g } = await one(lot({ date: '2026-01-03', dollars: 100 }));
    near(row.sharesBought, 100 / 11); near(g.gain, 2000 / 11 - 100); assert.strictEqual(row.buyDayUsed, '2026-01-05');
    assert.ok(/Saturday 3 Jan 2026 was a weekend/.test(row.notes[0]) && /Monday 5 Jan 2026/.test(row.notes[0]), row.notes[0]);
  });
  await test('holiday (Thu 1 Jan, no bar) uses Fri 2 Jan: $100 -> 10 shares', async () => {
    const { row } = await one(lot({ date: '2026-01-01', dollars: 100 }));
    near(row.sharesBought, 10); assert.strictEqual(row.buyDayUsed, '2026-01-02'); assert.ok(/market was closed/.test(row.notes[0]));
  });
  await test('a day whose next trading day has not happened yet has no price (Sunday 6 Dec, bought Sat 5 Dec): counted out, never guessed', async () => {
    const r = await rep([lot({ date: '2026-12-05', dollars: 100 })], { type: 'all' }, { now: SUNDAY, today: '2026-12-06' });
    assert.strictEqual(r.groups.length, 0); assert.strictEqual(r.notCounted.count, 1); assert.strictEqual(r.rows[0].missing.code, 'notyet');
    assert.strictEqual(r.notCounted.text, '1 purchase not counted: price not out yet');
  });
  await test('crypto trades every day: a Sunday bar is used as is', async () => {
    SETS['BTC-USD'] = raw({ '2026-12-05': 90000, '2026-12-06': 100000 }, { meta: { tz: 'UTC', regEnd: null } }); QUOTES['BTC-USD'] = 100000;
    const { row, g } = await one(lot({ sym: 'BTC-USD', date: '2026-12-06', dollars: 1000 }), { now: SUNDAY, today: '2026-12-06' });
    assert.strictEqual(row.buyDayUsed, '2026-12-06'); near(row.sharesBought, 0.01); near(g.gain, 0); assert.strictEqual(row.nowKind, 'live');
    const sat = await one(lot({ sym: 'BTC-USD', date: '2026-12-05', dollars: 900 }), { now: SUNDAY, today: '2026-12-06' }); near(sat.row.sharesBought, 0.01); near(sat.g.gain, 100);
  });
  await test('buy day = today, market open: the bar is the LIVE price (not a close) and says so. $210 at live 21 -> 10 shares, gain 0; with typed price 21 and live 22 -> gain 10', async () => {
    const open = unix('2026-12-04T17:00:00Z'), end = unix('2026-12-04T21:00:00Z');
    SETS.LIVE = raw({ '2026-12-03': 19, '2026-12-04': 20.5 }, { meta: { regEnd: end } }); QUOTES.LIVE = 21;
    const a = await one(lot({ sym: 'LIVE', date: '2026-12-04', dollars: 210 }), { now: open });
    near(a.row.sharesBought, 10); near(a.g.gain, 0); assert.strictEqual(a.row.nowKind, 'live'); assert.ok(/live|so far/i.test(a.row.notes.join(' ')));
    QUOTES.LIVE = 22; const b = await one(lot({ sym: 'LIVE', date: '2026-12-04', dollars: 210, price: 21 }), { now: open }); near(b.g.gain, 10, 'typed 21, live 22: 10 shares gain 10');
    const c = await one(lot({ sym: 'LIVE', date: '2026-12-04', dollars: 220 }), { now: open }); near(c.g.gain, 0, 'bought at the live price: nothing made yet');
  });
  await test('after the session ends the same bar is a close, not live', async () => {
    const H = B.prepareHistory(SETS.LIVE, { now: unix('2026-12-04T21:30:00Z'), quote: { price: 21, time: 1 } });
    assert.strictEqual(H.liveBar, null); assert.strictEqual(H.latest.kind, 'close');
    const H2 = B.prepareHistory(SETS.LIVE, { now: unix('2026-12-04T17:00:00Z'), quote: { price: 21, time: 1 } });
    assert.ok(H2.liveBar); near(H2.byDate.get('2026-12-04').close, 21, 'the live bar takes the live quote');
  });
  await test('exchange time zones: a stamp 04:30Z on 1 Jul is 00:30 on 1 Jul in New York (summer time), not 30 Jun; Tokyo 15:00Z on 1 Mar is 2 Mar', () => {
    assert.strictEqual(B.localDate(unix('2026-07-01T04:30:00Z'), 'America/New_York', -18000), '2026-07-01');
    assert.strictEqual(B.localDate(unix('2026-03-01T15:00:00Z'), 'Asia/Tokyo', 32400), '2026-03-02');
    assert.strictEqual(B.localDate(unix('2026-03-01T15:00:00Z'), '', 32400), '2026-03-02', 'offset used when no zone name');
  });
  await test('Yahoo-shaped answer (real NVDA numbers from the live check, 10-for-1 on 2024-06-10): $1000 on Fri 7 Jun 2024 at adjusted close 120.888 -> 8.2718 shares; 10 old shares typed at 1208.88 -> 100 shares', async () => {
    const t = ['2024-06-06', '2024-06-07', '2024-06-10', '2024-06-11'].map((d) => unix(d + 'T13:30:00Z'));
    const yahoo = { meta: { cur: 'USD', tz: 'America/New_York', gmtoffset: -18000, regEnd: null, name: 'NVIDIA' }, t, c: [120.998, 120.888, 121.79, 120.91], splits: [{ t: 1718026200, num: 10, den: 1 }] };
    const d = { daily: async () => yahoo, quote: async () => ({ price: 138.81, time: FRI_AFTER_CLOSE, cur: 'USD' }) };
    const mk = (o) => B.build([lot({ sym: 'NVDA', date: '2024-06-07', ...o })], d, { type: 'all' }, { now: FRI_AFTER_CLOSE, today: '2026-12-04' });
    const a = (await mk({ dollars: 1000 })).rows[0]; near(a.sharesBought, 1000 / 120.888); assert.strictEqual(a.buyDayUsed, '2024-06-07');
    const b = (await mk({ shares: 10, price: 1208.88 })).rows[0]; near(b.sharesBought, 100); near(b.buyPrice, 120.888); near(b.cost, 12088.8);
    assert.deepStrictEqual(b.splitsApplied.map((s) => [s.date, s.ratio]), [['2024-06-10', 10]]);
  });

  // ================= DAY, both meanings =================
  const dayLots = () => [lot({ dollars: 100 }), lot({ date: '2026-01-05', shares: 5 })]; // 10 sh bought 2 Jan, 5 sh bought 5 Jan
  await test('DAY "what I bought that day has made since": 2 Jan -> only the $100 lot, gain 100', async () => {
    const r = await rep(dayLots(), { type: 'day', date: '2026-01-02', mode: 'since' });
    assert.strictEqual(r.rows.length, 1); near(r.groups[0].gain, 100);
    const none = await rep(dayLots(), { type: 'day', date: '2026-01-07', mode: 'since' }); assert.strictEqual(none.groups.length, 0); assert.ok(/did not record a purchase/.test(none.notes[0]));
  });
  await test('DAY "what everything I held made on that day": Thu 8 Jan close 15 vs Wed 7 Jan 12 -> 15 shares x 3 = 45; base 15 x 12 = 180 (+25%)', async () => {
    const r = await rep(dayLots(), { type: 'day', date: '2026-01-08', mode: 'moved' }); near(r.groups[0].gain, 45); near(r.groups[0].pct, 25);
  });
  await test('DAY moved: a lot bought that day = close minus what was paid: $140 with typed price 14 -> 10 shares, 15-14 = +10; plus the old ones (10 sh x 3) = 40', async () => {
    const r = await rep([lot({ dollars: 100 }), lot({ date: '2026-01-08', dollars: 140, price: 14 })], { type: 'day', date: '2026-01-08', mode: 'moved' });
    near(r.groups[0].gain, 40); near(r.groups[0].base, 10 * 12 + 140);
  });
  await test('DAY moved with a sale that day: 10 held, sell 4 on 8 Jan at 16 -> 6 x (15-12) + 4 x (16-12) = 18 + 16 = 34', async () => {
    const r = await rep([lot({ dollars: 100, sells: [sell('2026-01-08', 4, 16)] })], { type: 'day', date: '2026-01-08', mode: 'moved' }); near(r.groups[0].gain, 34);
  });
  await test('DAY moved on a closed day (Sat 3 Jan): says the market was closed, no fake zero; before anything held: nothing', async () => {
    const r = await rep(dayLots(), { type: 'day', date: '2026-01-03', mode: 'moved' });
    assert.strictEqual(r.groups.length, 0); assert.ok(/market was closed/.test(r.notes[0]));
    const early = await rep(dayLots(), { type: 'day', date: '2025-12-31', mode: 'moved' }); assert.strictEqual(early.groups.length, 0); assert.ok(/did not hold anything/.test(early.notes.join(' ')));
  });
  await test('DAY moved across a split: BBB 15 Jun (2-for-1 day) uses adjusted closes 15 -> 16: 10 shares today x 1 = +10', async () => {
    const r = await rep([lot({ sym: 'BBB', dollars: 100 })], { type: 'day', date: '2026-06-15', mode: 'moved' }); near(r.groups[0].gain, 10);
  });
  await test('DAY moved on a day with no closing price yet is counted out, not zero', async () => {
    const r = await rep(dayLots(), { type: 'day', date: '2026-12-05', mode: 'moved' }, { now: SUNDAY, today: '2026-12-06' });
    assert.strictEqual(r.groups.length, 0); assert.strictEqual(r.notCounted.count, 2);
  });

  // ================= date range, all time, text =================
  await test('DATE RANGE 2 Jan - 6 Jan includes both lots (gain 100 + 45 = 145); 3 Jan - 4 Jan includes none; ALL TIME includes all; dividends are stated', async () => {
    const r = await rep(dayLots(), { type: 'range', from: '2026-01-02', to: '2026-01-06' }); near(r.groups[0].gain, 145); assert.strictEqual(r.dividends, 'Dividends are not included.');
    assert.strictEqual((await rep(dayLots(), { type: 'range', from: '2026-01-03', to: '2026-01-04' })).rows.length, 0);
    near((await rep(dayLots(), { type: 'all' })).groups[0].gain, 145);
  });

  // ================= missing prices, sources that cannot =================
  await test('missing price: a source with no history leaves "$100, no price" out of the totals with a plain reason; a typed price makes it count, flagged "splits not checked"', async () => {
    const r = await rep([lot({ sym: 'NOHIST', dollars: 100 }), lot({ dollars: 100 })]);
    near(r.groups[0].gain, 100); assert.strictEqual(r.notCounted.count, 1); assert.strictEqual(r.notCounted.text, '1 purchase not counted: no price history');
    assert.ok(r.sourceNotes.some((x) => /NOHIST/.test(x)));
    const { row, g } = await one(lot({ sym: 'NOHIST', dollars: 100, price: 8 })); near(row.sharesBought, 12.5); near(g.gain, 150); assert.ok(row.flags.includes('splits not checked'));
  });
  await test('history without a split list: bars work, typed shares are flagged "splits not checked"; dollars-only is not flagged', async () => {
    const a = await one(lot({ sym: 'NOSPLIT', shares: 5, price: 8 })); assert.ok(a.row.flags.includes('splits not checked')); near(a.g.gain, 60);
    assert.deepStrictEqual((await one(lot({ sym: 'NOSPLIT', dollars: 100 }))).row.flags, []);
  });
  await test('price service unreachable: purchase counted out with that reason (never 0); no quote: "no current price"', async () => {
    const r = await rep([lot({ dollars: 100 })], null, { deps: { daily: async () => { throw new Error('offline'); }, quote: async () => { throw new Error('offline'); } } });
    assert.strictEqual(r.rows[0].missing.code, 'unreachable'); assert.strictEqual(r.groups.length, 0);
    const q = await rep([lot({ dollars: 100 })], null, { deps: { quote: async () => { throw new Error('x'); } } }); // history works, so the last close is used
    near(q.groups[0].gain, 100); assert.strictEqual(q.rows[0].nowKind, 'close');
  });
  await test('mixed currency: EUR and USD are separate groups, never added (USD +100, EUR 10 shares at 100 -> worth 1500 = +500 EUR)', async () => {
    const r = await rep([lot({ dollars: 100 }), lot({ sym: 'SAP.DE', dollars: 1000 })]);
    assert.strictEqual(r.groups.length, 2); const usd = r.groups.find((g) => g.cur === 'USD'), eur = r.groups.find((g) => g.cur === 'EUR');
    near(usd.gain, 100); near(eur.gain, 500); assert.ok(r.notes.some((x) => /never added/.test(x)));
  });
  await test('oversold lots are counted out', async () => {
    const r = await rep([lot({ dollars: 100, sells: [sell('2026-01-08', 11, 16)] })]); assert.strictEqual(r.rows[0].missing.code, 'oversold');
  });
  await test('bad views are refused', async () => {
    await rejects(() => rep([lot({ dollars: 1 })], { type: 'day', date: '2026-12-31', mode: 'since' }), /not happened/, 'future day');
    await rejects(() => rep([lot({ dollars: 1 })], { type: 'range', from: '2026-02-01', to: '2026-01-01' }), /before the second/, 'reversed range');
    await rejects(() => rep([lot({ dollars: 1 })], { type: 'lot', id: 'nope' }), /not found/, 'no such lot');
  });

  // ================= input checks =================
  const TODAY = '2026-12-04';
  await test('invalid input is refused with plain words', () => {
    const bad = (o, re, m) => assert.throws(() => B.cleanLot({ sym: 'AAA', date: '2026-01-02', dollars: 100, ...o }, TODAY), re, m);
    bad({ date: '2026-12-05' }, /future/, 'future date'); bad({ date: '2026-02-30' }, /real date/, 'impossible date'); bad({ date: 'yesterday' }, /real date/, 'junk date');
    bad({ dollars: 0 }, /more than zero/, 'zero'); bad({ dollars: -5 }, /more than zero/, 'negative'); bad({ dollars: 'abc' }, /must be a number/, 'not a number');
    bad({ dollars: NaN }, /number/, 'NaN'); bad({ dollars: Infinity }, /number/, 'Infinity'); bad({ dollars: null, shares: null }, /how much/, 'no amount');
    bad({ dollars: '', shares: '' }, /how much/, 'empty amount'); bad({ price: 0 }, /more than zero/, 'zero price'); bad({ fee: -1 }, /more than zero/, 'negative fee');
    bad({ fee: 100 }, /fee has to be less/, 'fee swallows the amount'); bad({ sym: 'NV DA' }, /ticker/, 'bad ticker'); bad({ sym: '' }, /ticker/, 'no ticker');
    bad({ dollars: 1e15 }, /too big/, 'huge');
    bad({ sells: [{ date: '2026-01-01', shares: 1 }] }, /before the purchase/, 'sale before buy'); bad({ sells: [{ date: '2026-12-09', shares: 1 }] }, /future/, 'sale in the future');
    bad({ sells: [{ date: '2026-01-03', shares: 0 }] }, /more than zero/, 'zero shares sold');
  });
  await test('clean lot: typed text kept as text (escaping happens on screen), "$1,000" read, tidy values, ids made', () => {
    const l = B.cleanLot({ sym: ' nvda ', name: '<b>x</b>\n', date: '2026-01-02', dollars: '$1,000.50', fee: '0', note: 'a\tb', extra: 'dropped' }, TODAY);
    assert.strictEqual(l.sym, 'NVDA'); assert.strictEqual(l.dollars, 1000.5); assert.strictEqual(l.fee, null); assert.strictEqual(l.name, '<b>x</b>'); assert.strictEqual(l.note, 'a b');
    assert.ok(/^[a-z0-9]{4,24}$/.test(l.id)); assert.ok(!('extra' in l));
  });
  await test('selling more than held is refused (today\'s shares, split aware); exactly all is fine; unknown size cannot be sold from', async () => {
    const d = deps(), o = { now: FRI_AFTER_CLOSE };
    await rejects(() => B.checkSales(lot({ shares: 10, price: 8, sells: [sell('2026-01-08', 11, 9)] }), d, o), /cannot sell more/, 'AAA 11 of 10');
    await B.checkSales(lot({ shares: 10, price: 8, sells: [sell('2026-01-08', 10, 9)] }), d, o);
    // BBB: 5 old shares = 10 today. After the split, 10 may go, 11 may not.
    await B.checkSales(lot({ sym: 'BBB', shares: 5, price: 20, sells: [sell('2026-09-01', 10, 18)] }), d, o);
    await rejects(() => B.checkSales(lot({ sym: 'BBB', shares: 5, price: 20, sells: [sell('2026-09-01', 11, 18)] }), d, o), /cannot sell more/, 'BBB 11 of 10');
    await B.checkSales(lot({ sym: 'BBB', shares: 5, price: 20, sells: [sell('2026-03-02', 5, 24)] }), d, o); // before the split: 5 old shares = 10 today, 5 of 5 old is fine
    await rejects(() => B.checkSales(lot({ sym: 'BBB', shares: 5, price: 20, sells: [sell('2026-03-02', 6, 24)] }), d, o), /cannot sell more/, 'BBB 6 old of 5 old');
    await rejects(() => B.checkSales(lot({ sym: 'NOHIST', dollars: 100, sells: [sell('2026-01-08', 1, 9)] }), d, o), /cannot be checked yet/, 'size unknown');
    await B.checkSales(lot({ dollars: 100, sells: [sell('2026-01-08', 10, 9)] }), d, o); // dollars lot, size from the 2 Jan close = 10
    await rejects(() => B.checkSales(lot({ dollars: 100, sells: [sell('2026-01-08', 10.5, 9)] }), d, o), /cannot sell more/, 'dollars lot 10.5 of 10');
  });

  // ================= storage =================
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mk-buys-'));
  await test('store: atomic save, reload, delete; no temp file left behind', () => {
    const dir = tmp(), s = createStore(dir), l = B.cleanLot({ sym: 'AAA', date: '2026-01-02', dollars: 100 }, TODAY);
    s.put(l); assert.deepStrictEqual(createStore(dir).list(), [l]); s.put({ ...l, note: 'x' }); assert.strictEqual(createStore(dir).get(l.id).note, 'x');
    assert.ok(!fs.existsSync(s.file + '.tmp')); assert.strictEqual(s.del(l.id), true); assert.strictEqual(s.del(l.id), false); assert.deepStrictEqual(createStore(dir).list(), []);
  });
  await test('store: a daily backup before the first change of a day (one per day), newest 14 kept', () => {
    const dir = tmp(); let day = new Date(2026, 0, 1, 10);
    const s = createStore(dir, { now: () => day }), l = B.cleanLot({ sym: 'AAA', date: '2026-01-02', dollars: 100 }, TODAY);
    s.put(l); assert.strictEqual(fs.readdirSync(dir).filter((f) => /backup/.test(f)).length, 0, 'nothing to back up on the very first save');
    s.put({ ...l, note: 'a' }); s.put({ ...l, note: 'b' }); assert.strictEqual(fs.readdirSync(dir).filter((f) => /backup/.test(f)).length, 1, 'one a day');
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'markets-buys.backup-2026-01-01.json'), 'utf8')).lots[0].note; assert.strictEqual(saved, '', 'the backup holds the state BEFORE that day\'s first change');
    for (let i = 2; i <= 20; i++) { day = new Date(2026, 0, i, 10); s.put({ ...l, note: 'n' + i }); }
    const left = fs.readdirSync(dir).filter((f) => /backup/.test(f)).sort(); assert.strictEqual(left.length, 14); assert.strictEqual(left[13], 'markets-buys.backup-2026-01-20.json');
  });
  await test('store: an unreadable file is set aside, never overwritten; the new file starts empty and the bad bytes survive', () => {
    const dir = tmp(); fs.writeFileSync(path.join(dir, 'markets-buys.json'), '{"version":1,"lots":[ broken');
    const s = createStore(dir); assert.deepStrictEqual(s.list(), []); assert.ok(s.status().setAside && !s.status().readOnly);
    assert.strictEqual(fs.readFileSync(path.join(dir, s.status().setAside), 'utf8'), '{"version":1,"lots":[ broken');
    const l = B.cleanLot({ sym: 'AAA', date: '2026-01-02', dollars: 100 }, TODAY); s.put(l); assert.strictEqual(createStore(dir).list().length, 1);
    assert.strictEqual(fs.readFileSync(path.join(dir, s.status().setAside), 'utf8'), '{"version":1,"lots":[ broken');
    const dir2 = tmp(); fs.writeFileSync(path.join(dir2, 'markets-buys.json'), JSON.stringify({ version: 2, lots: 'x' })); assert.ok(createStore(dir2).status().setAside, 'wrong shape counts as unreadable');
  });

  console.log(`\n${n} checks passed`);
})().catch((e) => { console.error('FAILED:', e.stack || e); process.exit(1); });
