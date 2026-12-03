// MARKETS module: small helpers every price source shares (cache that serves stale data on a hiccup, JSON fetch with
// a timeout, a request pacer for free plans with a per-minute limit, the ticker pattern).
const SYM = /^[A-Za-z0-9^=.\-/:]{1,20}$/; // NVDA, BRK-B, ^GSPC, EURUSD=X, BTC-USD, BTC/USD, BINANCE:BTCUSDT

function makeCache(max = 400) {
  const cache = new Map();
  return async function cached(key, ttl, fn) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.t < ttl) return hit.v;
    try {
      const v = await fn();
      cache.set(key, { t: Date.now(), v });
      if (cache.size > max) cache.delete(cache.keys().next().value);
      return v;
    } catch (e) { if (hit) return hit.v; throw e; } // stale beats nothing when the feed hiccups
  };
}

// never let a key reach an error message or a log
const hideKey = (s, key) => (key ? String(s).split(key).join('•••') : String(s));

async function getJson(url, key, headers) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { headers: headers || { 'User-Agent': 'HYPERSPACE-Markets/1.0' }, signal: ctl.signal });
    if (r.status === 401 || r.status === 403) throw new Error('The price service refused the key (wrong key, or this needs a paid plan).');
    if (r.status === 429) throw new Error('Too many requests for the free plan: wait a minute.');
    if (!r.ok) throw new Error(`price service answered ${r.status}`);
    return await r.json();
  } catch (e) { throw new Error(hideKey(e.name === 'AbortError' ? 'The price service did not answer.' : e.message, key)); }
  finally { clearTimeout(timer); }
}

// at most `perMin` requests a minute, the rest wait their turn (free plans count every call)
function pacer(perMin) {
  const gap = 60000 / perMin; let next = 0;
  return () => { const now = Date.now(), at = Math.max(now, next); next = at + gap; return new Promise((r) => setTimeout(r, at - now)); };
}

module.exports = { SYM, makeCache, getJson, pacer, hideKey };
