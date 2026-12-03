// MARKETS module, price source "twelvedata": Twelve Data with the user's own free key (free plan: 8 calls a minute,
// 800 a day). Has price history, so charts and sparklines work. Every call is paced and cached longer than the
// other sources so a watchlist stays inside the free limits. Same shape as source-yahoo.js.
const { SYM, makeCache, getJson, pacer } = require('./source-util');
const API = 'https://api.twelvedata.com';
const cached = makeCache(), wait = pacer(8);
// range -> bar size, number of bars, cache time
const PLAN = { '1d': ['5min', 80, 300e3], '5d': ['30min', 70, 900e3], '1mo': ['1day', 23, 3600e3], '3mo': ['1day', 66, 3600e3], '6mo': ['1day', 130, 3600e3],
  '1y': ['1day', 260, 3600e3], '5y': ['1week', 260, 6 * 3600e3], max: ['1month', 400, 12 * 3600e3] };
const RANGES = Object.keys(PLAN);
// Yahoo-style tickers -> Twelve Data's: BTC-USD -> BTC/USD, BRK-B -> BRK.B
const map = (s) => { const m = /^([A-Z0-9]{2,10})-(USD|EUR|GBP)$/.exec(s); return m ? `${m[1]}/${m[2]}` : s.replace(/^([A-Z]{1,5})-([A-Z])$/, '$1.$2'); };
const get = async (p, key) => {
  await wait();
  const j = await getJson(`${API}${p}&apikey=${encodeURIComponent(key)}`, key);
  if (j && j.status === 'error') throw new Error(j.code === 429 ? 'Free plan limit reached: wait a minute.' : j.code === 401 ? 'The price service refused the key.' : String(j.message || 'price service error').split(key).join('•••').slice(0, 160));
  return j;
};
const num = (v) => (v == null || v === '' ? undefined : Number(v));

async function chart(sym, range = '1y', key) {
  if (!key) throw new Error('Paste your free Twelve Data key in Settings > MARKETS first.');
  sym = String(sym || '').trim().toUpperCase();
  if (!SYM.test(sym)) throw new Error('That does not look like a ticker symbol.');
  if (!PLAN[range]) range = '1y';
  const [interval, size, ttl] = PLAN[range];
  return cached(`c:${sym}:${range}`, ttl, async () => {
    const j = await get(`/time_series?symbol=${encodeURIComponent(map(sym))}&interval=${interval}&outputsize=${size}`, key);
    const rows = ((j && j.values) || []).slice().reverse(), m = (j && j.meta) || {};
    if (!rows.length) throw new Error(`No prices found for ${sym}.`);
    const t = rows.map((r) => Math.floor(Date.parse(r.datetime.replace(' ', 'T')) / 1000)), c = rows.map((r) => Number(r.close));
    const price = c[c.length - 1];
    let base = c[0];
    if (range === '1d') { // change vs. yesterday's close, not vs. the first 5-minute bar
      const day = rows[rows.length - 1].datetime.slice(0, 10), i = rows.findIndex((r) => r.datetime.slice(0, 10) === day);
      if (i > 0) base = c[i - 1]; t.splice(0, Math.max(0, i)); c.splice(0, Math.max(0, i));
    }
    return { meta: { s: sym, name: m.symbol || sym, type: m.type || '', cur: m.currency || m.currency_quote || '', price, base, chg: base ? (price / base - 1) * 100 : 0,
      dayHigh: undefined, dayLow: undefined, time: t[t.length - 1] }, t, c };
  });
}

async function search(q, key) {
  q = String(q || '').trim().slice(0, 40);
  if (!q || !key) return [];
  return cached(`s:${q.toLowerCase()}`, 600e3, async () => {
    const j = await get(`/symbol_search?symbol=${encodeURIComponent(q)}&outputsize=8`, key);
    return ((j && j.data) || []).filter((x) => x.symbol && SYM.test(x.symbol)).slice(0, 8)
      .map((x) => ({ s: x.symbol, name: x.instrument_name || x.symbol, type: x.instrument_type || '', exch: x.exchange || '' }));
  });
}

module.exports = { id: 'twelvedata', label: 'Twelve Data (free key: prices + charts, 8 calls a minute)', needsKey: true, history: true, ranges: RANGES,
  signup: 'https://twelvedata.com/register', chart, search };
