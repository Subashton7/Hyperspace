// MARKETS module, price source "finnhub": Finnhub.io with the user's own free key (60 calls a minute).
// The free plan has live prices and search but NO price history, so there are no charts or sparklines with it
// (history = false: the page says so and points to Twelve Data). Same shape as source-yahoo.js.
const { SYM, makeCache, getJson, pacer } = require('./source-util');
const API = 'https://finnhub.io/api/v1';
const cached = makeCache(), wait = pacer(50);
// Yahoo-style crypto tickers (BTC-USD) -> Finnhub's exchange form
const map = (s) => { const m = /^([A-Z0-9]{2,10})-USD$/.exec(s); return m ? `BINANCE:${m[1]}USDT` : s; };
const get = async (p, key) => { await wait(); return getJson(`${API}${p}${p.includes('?') ? '&' : '?'}token=${encodeURIComponent(key)}`, key); };

async function name(sym, key) {
  if (sym.includes(':')) return sym;
  return cached(`n:${sym}`, 7 * 864e5, async () => { const p = await get(`/stock/profile2?symbol=${encodeURIComponent(sym)}`, key); return (p && p.name) || sym; }).catch(() => sym);
}

async function chart(sym, range, key) {
  if (!key) throw new Error('Paste your free Finnhub key in Settings > MARKETS first.');
  sym = String(sym || '').trim().toUpperCase();
  if (!SYM.test(sym)) throw new Error('That does not look like a ticker symbol.');
  return cached(`q:${sym}`, 50e3, async () => {
    const q = await get(`/quote?symbol=${encodeURIComponent(map(sym))}`, key);
    if (!q || !q.c) throw new Error(`No prices found for ${sym}.`);
    return { meta: { s: sym, name: await name(sym, key), type: '', cur: 'USD', price: q.c, base: q.pc, chg: q.dp ?? (q.pc ? (q.c / q.pc - 1) * 100 : 0),
      dayHigh: q.h, dayLow: q.l, time: q.t }, t: [], c: [] };
  });
}

async function search(q, key) {
  q = String(q || '').trim().slice(0, 40);
  if (!q || !key) return [];
  return cached(`s:${q.toLowerCase()}`, 300e3, async () => {
    const j = await get(`/search?q=${encodeURIComponent(q)}`, key);
    return ((j && j.result) || []).filter((x) => x.symbol && SYM.test(x.symbol) && !x.symbol.includes('.')).slice(0, 8)
      .map((x) => ({ s: x.symbol, name: x.description || x.symbol, type: x.type || '', exch: '' }));
  });
}

module.exports = { id: 'finnhub', label: 'Finnhub (free key: live prices, no charts)', needsKey: true, history: false, ranges: ['1d'],
  signup: 'https://finnhub.io/register', chart, search };
