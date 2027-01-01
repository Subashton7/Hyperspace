// MARKETS on the phone: three read-only calls over what the MARKETS module already keeps. They exist only when the module is
// loaded (looked up by name when called, so a laptop without it answers "no such call" and the phone hides the page).
//   phoneMarkets()            watchlist with price and day change + MY BUYS summary (all purchases, and one line per company)
//   phoneMarketChart(sym, r)  one ticker's chart, thinned to <= 90 points
//   phoneBuys(view)           one MY BUYS view: a purchase, a company, or a day (the maths is the module's own mkBuyReport / buys.js)
// Nothing here changes anything: no watchlist edits, no alerts, no purchases, no keys. The price-source key never leaves the laptop
// (the module only says whether one is saved). Amounts travel only over the paired-phone door (remote.api), like every call.
const SYM = /^(?!.*\.\.)[A-Za-z0-9^=.\-:]{1,20}(\/[A-Za-z0-9]{1,10})?$/; // tickers like NVDA, BRK-B, ^GSPC, EURUSD=X, BTC/USD (never '..')
const ID = /^[\w.-]{1,60}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
const str = (x, n) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f]/g, ' ').slice(0, n) : '');
const thin = (a, n) => { a = a.filter((x) => num(x) != null); if (a.length <= n) return a; const out = [], step = (a.length - 1) / (n - 1); for (let i = 0; i < n; i++) out.push(a[Math.round(i * step)]); return out; };
const slimRow = (r) => ({
  id: str(r.id, 60), sym: str(r.sym, 20), name: str(r.name, 60), date: str(r.date, 10), note: str(r.note, 80), cur: cur(r.cur) || null, status: r.status === 'ok' ? 'ok' : 'missing',
  missing: r.missing ? { short: str(r.missing.short, 80), text: str(r.missing.text, 200) } : null, flags: (r.flags || []).slice(0, 4).map((x) => str(x, 60)), notes: (r.notes || []).slice(0, 3).map((x) => str(x, 200)),
  shares: num(r.shares), sharesBought: num(r.sharesBought), cost: num(r.cost), fee: num(r.fee), buyPrice: num(r.buyPrice), buyPriceHow: str(r.buyPriceHow, 80), worth: num(r.worth), proceeds: num(r.proceeds),
  gain: num(r.gain), pct: num(r.pct), nowPrice: num(r.nowPrice), nowTime: num(r.nowTime), nowDate: str(r.nowDate, 10), nowKind: str(r.nowKind, 10), sold: (r.sells || []).length,
  dayGain: num(r.dayGain), dayBase: num(r.dayBase), dayPct: num(r.dayPct), boughtThatDay: !!r.boughtThatDay, live: !!r.live });
const slimGroup = (g) => ({ cur: g.cur ? cur(g.cur) || null : null, paid: num(g.paid), worth: num(g.worth), sold: num(g.sold), gain: num(g.gain), base: num(g.base), pct: num(g.pct), purchases: num(g.purchases), shares: num(g.shares),
  sym: g.sym ? str(g.sym, 20) : null, buyPrice: num(g.buyPrice), nowPrice: num(g.nowPrice), nowTime: num(g.nowTime), nowKind: str(g.nowKind, 10), live: !!g.live });
const slimReport = (r, rows) => ({ view: str(r.view, 20), mode: r.mode === 'moved' || r.mode === 'since' ? r.mode : null, day: r.day || null, asOf: num(r.asOf), today: str(r.today, 10),
  groups: (r.groups || []).slice(0, 6).map(slimGroup), rows: rows ? (r.rows || []).slice(0, 200).map(slimRow) : [], notCounted: r.notCounted ? { count: num(r.notCounted.count), text: str(r.notCounted.text, 300) } : null,
  notes: (r.notes || []).slice(0, 6).map((x) => str(x, 240)), sourceNotes: (r.sourceNotes || []).slice(0, 8).map((x) => str(x, 160)), dividends: 'Dividends are not included.' });
const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r({ __late: true }), ms))]);
// a laptop that is slow must not hang the phone: past the limit the call fails plainly, and the phone keeps its last good copy
const within = (p, ms, msg) => { let t; return Promise.race([Promise.resolve(p), new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })]).finally(() => clearTimeout(t)); };
const cur = (x) => (typeof x === 'string' && /^[A-Za-z]{3,5}$/.test(x) ? x.toUpperCase() : '');

module.exports = function phoneMarkets({ api, ms = 15000, ttl = 40000 }) {
  const need = (name) => { if (typeof api[name] !== 'function') throw new Error('no such call'); return api[name]; };
  let buysCache = null, buysGood = null;
  // a view the phone may ask for; anything else is refused before the module is touched
  function cleanView(v) {
    if (!v || typeof v !== 'object') throw new Error('Unknown view.');
    if (v.type === 'all') return { type: 'all' };
    if (v.type === 'company') { const s = String(v.sym || '').toUpperCase(); if (!SYM.test(s)) throw new Error('Pick a company.'); return { type: 'company', sym: s }; }
    if (v.type === 'lot') { if (typeof v.id !== 'string' || !ID.test(v.id)) throw new Error('That purchase was not found.'); return { type: 'lot', id: v.id }; }
    if (v.type === 'day') {
      if (typeof v.date !== 'string' || !DAY.test(v.date) || Number.isNaN(Date.parse(v.date))) throw new Error('Pick a real date.');
      if (v.mode !== 'moved' && v.mode !== 'since') throw new Error('Pick which day number you want.');
      return { type: 'day', date: v.date, mode: v.mode };
    }
    throw new Error('Unknown view.');
  }
  async function buysSummary() {
    const info = await Promise.resolve(need('mkBuys')());
    const lots = Array.isArray(info.lots) ? info.lots : [];
    const out = { count: lots.length, source: str(info.source, 60), history: !!info.history, hasKey: !!info.hasKey, needsKey: !!info.needsKey, report: null, companies: [], late: false };
    if (!lots.length) return out;
    if (buysCache && Date.now() - buysCache.at < ttl && buysCache.n === lots.length) return { ...out, ...buysCache.v };
    const run = async () => {
      const rep = await need('mkBuyReport')({ type: 'all' });
      const syms = [...new Set(lots.map((l) => String(l.sym)))].filter((s) => SYM.test(s)).slice(0, 12);
      const comps = await Promise.all(syms.map((s) => Promise.resolve(api.mkBuyReport({ type: 'company', sym: s })).then((r) => ({ sym: s, groups: (r.groups || []).map(slimGroup), notCounted: r.notCounted ? { count: num(r.notCounted.count), text: str(r.notCounted.text, 300) } : null })).catch(() => ({ sym: s, groups: [], notCounted: null }))));
      return { report: slimReport(rep, true), companies: comps };
    };
    const r = await withTimeout(run().catch((e) => ({ __err: str(e.message, 160) })), ms);
    // slow or failed: the last good report goes out again, marked, so the phone's copy is never replaced by an empty one
    if (r.__late || r.__err) return buysGood && buysGood.n === lots.length ? { ...out, ...buysGood.v, old: buysGood.at } : r.__late ? { ...out, late: true } : { ...out, error: r.__err };
    buysCache = { at: Date.now(), n: lots.length, v: r }; buysGood = buysCache;
    return { ...out, ...r };
  }
  async function phoneMarkets() {
    const g = await within(need('mkGet')(), ms, 'The laptop is slow to answer. Showing the last copy.');
    need('mkQuotes');
    const list = (Array.isArray(g.watch) ? g.watch : []).filter((s) => SYM.test(s)).slice(0, 40);
    const [qs, buys] = await Promise.all([
      list.length ? within(api.mkQuotes(list, '1d'), ms, 'The price service is slow. Showing the last copy.') : [],
      typeof api.mkBuys === 'function' && typeof api.mkBuyReport === 'function' ? buysSummary().catch((e) => ({ count: 0, error: str(e.message, 160), companies: [] })) : null,
    ]);
    const quotes = (Array.isArray(qs) ? qs : []).map((q) => (q && q.error ? { s: str(q.s, 20), error: str(q.error, 120) }
      : { s: str(q.s, 20), name: str(q.name, 60), cur: cur(q.cur), price: num(q.price), chg: num(q.chg), abs: num(q.price) != null && num(q.base) != null ? q.price - q.base : null, time: num(q.time), spark: thin(Array.isArray(q.spark) ? q.spark : [], 48) }));
    return { t: Date.now(), source: str(g.source, 60), hasKey: !!g.hasKey, needsKey: !!g.needsKey, ranges: (Array.isArray(g.ranges) ? g.ranges : []).slice(0, 10).map((x) => str(x, 6)), quotes, buys };
  }
  async function phoneMarketChart(s, range) {
    const g = await within(need('mkGet')(), ms, 'The laptop is slow to answer.'); need('mkChart');
    s = String(s || '').trim().toUpperCase();
    if (!SYM.test(s)) throw new Error('That does not look like a ticker symbol.');
    const ranges = Array.isArray(g.ranges) ? g.ranges : [];
    if (!ranges.includes(range)) range = ranges.includes('1y') ? '1y' : ranges[0];
    const d = await within(api.mkChart(s, range), ms, 'The price service is slow. Try again in a minute.'), m = d.meta || {};
    return { s, range, ranges: ranges.slice(0, 10).map((x) => str(x, 6)), t: Date.now(), c: thin(d.c || [], 90), ts: (d.t && d.t.length ? [num(d.t[0]), num(d.t[d.t.length - 1])] : null),
      meta: { name: str(m.name, 60), cur: cur(m.cur), price: num(m.price), base: num(m.base), chg: num(m.chg), high52: num(m.high52), low52: num(m.low52), dayHigh: num(m.dayHigh), dayLow: num(m.dayLow), vol: num(m.vol), time: num(m.time) } };
  }
  async function phoneBuys(view) {
    need('mkBuyReport');
    const v = cleanView(view);
    const r = await within(api.mkBuyReport(v), ms + 10000, 'The price service is slow. Try again in a minute.');
    return { ...slimReport(r, true), asked: v };
  }
  return { phoneMarkets, phoneMarketChart, phoneBuys };
};
module.exports.slimRow = slimRow;
