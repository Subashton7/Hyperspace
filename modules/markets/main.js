// MARKETS module, background side. Keeps the user's watchlist, price alerts, chosen price source and key
// (markets.json in HYPERSPACE's own data folder, never in the app folder; the key is encrypted with Windows' own
// per-user protection and never sent to the page), fetches prices through the chosen price source and turns a price
// alert that hits into a Windows notification.
// Price sources (source-*.js, all the same shape): finnhub and twelvedata need the user's own free key (the public
// module); yahoo needs none but is only offered when the owner's private personal/markets add-on is installed. Nothing is fetched until the MARKETS page, the dock card or an alert asks.
// Loaded by src/addons.js loadModules (module.json "main"); every api name starts with "mk".
const fs = require('fs');
const path = require('path');
const { Notification, safeStorage } = require('electron');
const { SYM } = require('./source-util');
const B = require('./buys');
const { createStore } = require('./buys-store');
const REAL_SOURCES = { finnhub: require('./source-finnhub'), twelvedata: require('./source-twelvedata'), yahoo: require('./source-yahoo') };

const DEFAULT = { watch: ['SPY', 'QQQ', 'DIA', 'AAPL', 'MSFT', 'NVDA', 'BTC-USD'], range: '1d', alerts: [] };
const MAX_WATCH = 40, MAX_ALERTS = 40;

exports.register = (ctx) => {
  const file = path.join(ctx.dataDir, 'markets.json');
  // test runs of an unpackaged app may hand in made-up price sources; a packaged app never looks at this
  const SOURCES = !ctx.app.isPackaged && ctx.testSources ? ctx.testSources : REAL_SOURCES;
  const buys = createStore(ctx.dataDir); // MY BUYS: <userData>/markets-buys.json
  // the owner's build (private Market Compass add-on next to the app) keeps today's free feed; everyone else picks a key source
  // (dev test runs: HS_ADDONS_ONLY without "markets" = act like the public build)
  const only = !ctx.app.isPackaged && process.env.HS_ADDONS_ONLY ? process.env.HS_ADDONS_ONLY.split(',').map((x) => x.trim()) : null;
  const owner = (() => { try { return (!only || only.includes('markets')) && fs.existsSync(path.join(ctx.app.getAppPath(), 'personal', 'markets', 'addon.json')); } catch { return false; } })();
  const offered = Object.values(SOURCES).filter((x) => x.needsKey || owner);
  let st = load();
  const src = () => { const x = SOURCES[st.source]; return x && (x.needsKey || owner) ? x : (owner ? SOURCES.yahoo : SOURCES.finnhub); };
  const keyOf = (id) => {
    const k = (st.keys || {})[id]; if (!k) return '';
    try { return k.enc && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(k.enc, 'base64')) : ''; } catch { return ''; }
  };
  const key = () => keyOf(src().id);
  const ranges = () => src().ranges;
  function load() {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      return { ...DEFAULT, ...j, watch: Array.isArray(j.watch) ? j.watch.filter((s) => SYM.test(s)).slice(0, MAX_WATCH) : DEFAULT.watch.slice(),
        alerts: Array.isArray(j.alerts) ? j.alerts.slice(0, MAX_ALERTS) : [] };
    } catch { return { ...DEFAULT, watch: DEFAULT.watch.slice(), alerts: [] }; }
  }
  let saveT = null;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { fs.mkdirSync(ctx.dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(st, null, 1)); } catch {} }, 300); };
  const sym = (s) => { s = String(s || '').trim().toUpperCase(); if (!SYM.test(s)) throw new Error('That does not look like a ticker symbol (like NVDA or BTC-USD).'); return s; };
  const spark = (a, n = 48) => { if (a.length <= n) return a; const out = [], step = (a.length - 1) / (n - 1); for (let i = 0; i < n; i++) out.push(a[Math.round(i * step)]); return out; };

  async function quotes(list, range) {
    list = (Array.isArray(list) && list.length ? list : st.watch).slice(0, MAX_WATCH);
    return Promise.all(list.map(async (s) => {
      try { const d = await src().chart(s, range || (ranges().includes(st.range) ? st.range : '1d'), key()); return { ...d.meta, spark: spark(d.c) }; } catch (e) { return { s, error: e.message }; }
    }));
  }

  // ---------- price alerts ----------
  function notify(a) {
    const title = `${a.s} ${a.dir === 'below' ? 'fell to' : 'reached'} $${Number(a.target).toFixed(2)}`;
    const body = [`Now $${Number(a.hitPrice).toFixed(2)}`, a.note || ''].filter(Boolean).join('. ');
    if (ctx.snapshot || !Notification.isSupported()) { console.log('MARKETS ALERT ' + title + ' | ' + body); return; } // test runs never pop anything up
    const n = new Notification({ title, body });
    n.on('click', () => {
      const w = ctx.getWin && ctx.getWin();
      if (w && !w.isDestroyed()) { w.show(); w.focus(); w.webContents.executeJavaScript("typeof showView === 'function' && showView('markets')").catch(() => {}); }
    });
    n.show();
  }
  let checking = false;
  async function checkAlerts() {
    const live = st.alerts.filter((a) => a.status === 'watching');
    if (!live.length || checking) return;
    checking = true;
    try {
      for (const s of [...new Set(live.map((a) => a.s))]) {
        let price; try { price = (await src().chart(s, '1d', key())).meta.price; } catch { continue; }
        if (typeof price !== 'number') continue;
        for (const a of live.filter((x) => x.s === s)) {
          a.last = price; a.lastAt = Date.now();
          if (a.dir === 'below' ? price <= a.target : price >= a.target) {
            a.status = 'hit'; a.hitPrice = price; a.hitAt = Date.now(); notify(a);
            ctx.broadcast('mk-alert', { id: a.id, s: a.s });
          }
        }
      }
      save();
    } finally { checking = false; }
  }
  // US market hours (Mon-Fri 9:30-16:00 New York) get a check every minute, other times every 10 minutes
  const open = () => {
    const ny = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })), d = ny.getDay(), m = ny.getHours() * 60 + ny.getMinutes();
    return d > 0 && d < 6 && m >= 570 && m < 960;
  };
  let lastCheck = 0;
  setInterval(() => { if (Date.now() - lastCheck >= (open() ? 60e3 : 600e3)) { lastCheck = Date.now(); checkAlerts().catch(() => {}); } }, 30e3);

  // ---------- MY BUYS ----------
  const MAX_LOTS = 2000;
  const plain = (e) => { if (e && e.plain) throw e; throw new Error(String((e && e.message) || e).replace(/^.*Error: */, '')); };
  const buyDeps = {
    daily: async (s, from) => { const x = src(); if (!x.history || typeof x.daily !== 'function') { const e = new Error('no history'); e.code = 'nohistory'; throw e; } return x.daily(s, from, key()); },
    quote: async (s) => { const d = await src().chart(s, '1d', key()); return { price: d.meta.price, time: d.meta.time, cur: d.meta.cur }; },
  };
  const today = () => B.todayOf(new Date());
  const buyInfo = () => ({ lots: buys.list(), source: src().label, sourceId: src().id, history: !!src().history && typeof src().daily === 'function', needsKey: src().needsKey, hasKey: !src().needsKey || !!key(), today: today(), ...buys.status() });
  const changed = () => ctx.broadcast('mk-buys-changed', {});
  const findLot = (id) => { const l = buys.get(id); if (!l) throw new Error('That purchase was not found.'); return l; };
  async function saveLot(lot) { await B.checkSales(lot, buyDeps); buys.put(lot); changed(); return lot; }
  const buyApi = {
    mkBuys: () => buyInfo(),
    mkBuySet: async (input) => {
      try {
        input = input || {};
        const old = input.id ? buys.get(String(input.id)) : null;
        if (!old && buys.list().length >= MAX_LOTS) throw new Error('That is the most purchases (' + MAX_LOTS + ').');
        const lot = B.cleanLot({ ...input, id: old ? old.id : undefined, sells: old ? old.sells : [] }, today()); // sales change only through mkBuySell
        return await saveLot(lot);
      } catch (e) { plain(e); }
    },
    mkBuyDel: (id) => { const ok = buys.del(String(id)); if (ok) changed(); return ok; },
    mkBuySell: async (lotId, sell) => {
      try {
        const lot = findLot(String(lotId)), s = B.cleanSell({ ...(sell || {}), id: undefined }, lot.date, today());
        if (lot.sells.length >= 200) throw new Error('That is the most sales for one purchase.');
        lot.sells = lot.sells.concat(s); await saveLot(lot); return s;
      } catch (e) { plain(e); }
    },
    mkBuySellDel: (lotId, sellId) => { try { const lot = findLot(String(lotId)), n = lot.sells.length; lot.sells = lot.sells.filter((x) => x.id !== sellId); if (lot.sells.length === n) return false; buys.put(lot); changed(); return true; } catch (e) { plain(e); } },
    mkBuyReport: async (view) => { try { return await B.build(buys.list(), buyDeps, view, { today: today() }); } catch (e) { plain(e); } },
  };

  const counts = () => ({ watching: st.alerts.filter((a) => a.status === 'watching').length, hit: st.alerts.filter((a) => a.status === 'hit').length });
  return {
    mkGet: () => {
      const x = src();
      return { watch: st.watch.slice(), range: x.ranges.includes(st.range) ? st.range : '1d', alerts: st.alerts.slice(), ranges: x.ranges, source: x.label,
        sourceId: x.id, needsKey: x.needsKey, hasKey: !x.needsKey || !!key(), history: x.history, ...counts() };
    },
    // the price-source setup (Settings > MARKETS): never hands the key itself back, only whether one is saved
    mkSources: () => ({ current: src().id, list: offered.map((x) => ({ id: x.id, label: x.label, needsKey: x.needsKey, history: x.history, signup: x.signup, hasKey: !x.needsKey || !!keyOf(x.id) })) }),
    mkSourceSet: (id) => { if (!offered.some((x) => x.id === id)) throw new Error('Unknown price source.'); st.source = id; save(); ctx.broadcast('mk-changed', {}); return src().id; },
    mkKeySet: (id, k) => {
      if (!SOURCES[id] || !SOURCES[id].needsKey) throw new Error('That price source needs no key.');
      k = String(k || '').trim();
      st.keys = st.keys || {};
      if (!k) { delete st.keys[id]; save(); ctx.broadcast('mk-changed', {}); return false; }
      if (!/^[A-Za-z0-9_\-]{8,80}$/.test(k)) throw new Error('That does not look like a key (letters and numbers, copied from the service dashboard).');
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows could not lock the key away safely, so it was not saved.');
      st.keys[id] = { enc: safeStorage.encryptString(k).toString('base64'), at: Date.now() };
      save(); ctx.broadcast('mk-changed', {}); return true;
    },
    // GET A FREE KEY button: opens the service's sign-up page, only ever on the user's own click (never in test runs)
    mkSignup: (id) => { const x = SOURCES[id]; if (!x || !x.signup || ctx.snapshot) return false; ctx.shell.openExternal(x.signup); return true; },
    mkKeyTest: async (id) => {
      const x = SOURCES[id] || src();
      const d = await x.chart('AAPL', '1d', keyOf(x.id));
      return { ok: true, price: d.meta.price, s: d.meta.s };
    },
    mkAlertCount: counts,
    mkQuotes: (list, range) => quotes(Array.isArray(list) ? list.map(sym) : null, ranges().includes(range) ? range : null),
    mkChart: (s, range) => src().chart(sym(s), ranges().includes(range) ? range : (ranges().includes('1y') ? '1y' : ranges()[0]), key()),
    mkSearch: (q) => src().search(q, key()),
    mkWatchSet: (list) => {
      if (!Array.isArray(list)) throw new Error('watchlist must be a list');
      st.watch = [...new Set(list.map(sym))].slice(0, MAX_WATCH); save(); ctx.broadcast('mk-changed', {}); return st.watch.slice();
    },
    mkPrefs: (p) => { if (p && ranges().includes(p.range)) st.range = p.range; save(); return { range: st.range }; },
    mkAlertAdd: async (a) => {
      a = a || {};
      const s = sym(a.s), target = Number(a.target), dir = a.dir === 'below' ? 'below' : 'above';
      if (!(target > 0)) throw new Error('Give the price to watch for.');
      if (st.alerts.length >= MAX_ALERTS) throw new Error(`That is the most alerts (${MAX_ALERTS}). Delete one first.`);
      let start = null; try { start = (await src().chart(s, '1d', key())).meta.price; } catch {}
      const al = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), s, target, dir, note: String(a.note || '').slice(0, 140),
        created: Date.now(), startPrice: start, last: start, status: 'watching' };
      st.alerts.push(al); save(); ctx.broadcast('mk-changed', {}); return al;
    },
    mkAlertDel: (id) => { st.alerts = st.alerts.filter((a) => a.id !== id); save(); ctx.broadcast('mk-changed', {}); return true; },
    mkAlertRearm: (id) => { const a = st.alerts.find((x) => x.id === id); if (a) { a.status = 'watching'; delete a.hitPrice; delete a.hitAt; save(); } return !!a; },
    mkAlertCheck: () => checkAlerts().then(() => counts()),
    ...buyApi,
  };
};
