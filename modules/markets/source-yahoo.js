// MARKETS module, price source "yahoo": Yahoo Finance's public chart and search addresses (no key, no sign-up).
// Not an official, supported service, so it is only offered in the owner's build (when the private personal/markets
// add-on is installed); the public module uses a key-based source instead (source-finnhub.js, source-twelvedata.js).
// Every source has the same shape: { id, label, needsKey, history, ranges, signup, chart(sym, range, key), search(q, key) }
//   chart -> { meta: { s, name, type, cur, price, base, chg, high52, low52, dayHigh, dayLow, vol, time }, t: [unix s], c: [close] }
//   search -> [{ s, name, type, exch }]
const { SYM, makeCache, getJson } = require('./source-util');
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) HYPERSPACE-Markets/1.0' };
const INTERVAL = { '1d': '5m', '5d': '15m', '1mo': '1d', '3mo': '1d', '6mo': '1d', ytd: '1d', '1y': '1d', '5y': '1wk', max: '1mo' };
const TTL = { '5m': 45e3, '15m': 120e3, '1d': 600e3, '1wk': 3600e3, '1mo': 6 * 3600e3 };
const RANGES = Object.keys(INTERVAL);
const cached = makeCache();

async function chart(sym, range = '1y') {
  sym = String(sym || '').trim().toUpperCase();
  if (!SYM.test(sym)) throw new Error('That does not look like a ticker symbol.');
  if (!RANGES.includes(range)) range = '1y';
  const interval = INTERVAL[range];
  return cached(`c:${sym}:${range}`, TTL[interval] || 600e3, async () => {
    // range=max quietly drops to quarterly bars; asking from 1970 to now keeps monthly ones
    const span = range === 'max' ? `period1=0&period2=${Math.floor(Date.now() / 1000)}` : `range=${range}`;
    const j = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?${span}&interval=${interval}&includePrePost=false`, '', UA);
    const res = j && j.chart && j.chart.result && j.chart.result[0];
    if (!res) throw new Error(`No prices found for ${sym}.`);
    const m = res.meta || {}, q = ((res.indicators || {}).quote || [{}])[0] || {}, ts = res.timestamp || [];
    const t = [], c = [];
    ts.forEach((x, i) => { if (q.close && q.close[i] != null) { t.push(x); c.push(q.close[i]); } });
    const price = m.regularMarketPrice ?? c[c.length - 1];
    const base = range === '1d' ? (m.chartPreviousClose ?? m.previousClose ?? c[0]) : c[0];
    return {
      meta: { s: m.symbol || sym, name: m.longName || m.shortName || m.symbol || sym, type: m.instrumentType || '', cur: m.currency || '', price, base,
        chg: base ? (price / base - 1) * 100 : 0, high52: m.fiftyTwoWeekHigh, low52: m.fiftyTwoWeekLow, dayHigh: m.regularMarketDayHigh,
        dayLow: m.regularMarketDayLow, vol: m.regularMarketVolume, time: m.regularMarketTime },
      t, c,
    };
  });
}

async function search(q) {
  q = String(q || '').trim().slice(0, 40);
  if (!q) return [];
  return cached(`s:${q.toLowerCase()}`, 300e3, async () => {
    const j = await getJson(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`, '', UA);
    return ((j && j.quotes) || []).filter((x) => x.symbol && SYM.test(x.symbol))
      .map((x) => ({ s: x.symbol, name: x.longname || x.shortname || x.symbol, type: x.quoteType || '', exch: x.exchDisp || x.exchange || '' }));
  });
}

module.exports = { id: 'yahoo', label: 'Yahoo Finance (free feed, owner build only)', needsKey: false, history: true, ranges: RANGES, signup: '', chart, search };
