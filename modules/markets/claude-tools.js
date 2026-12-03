// MARKETS module: the CLAUDE tab's market tools (market_quotes, market_watchlist). Read-only: they never change the
// watchlist or alerts. Loaded only when the CLAUDE tab is there (module.json "claudeTools"). Uses only the
// allowlisted mkGet / mkQuotes calls (renderer/claude-tools.js).
(() => {
  if (typeof hs === 'undefined' || hs.remote || !window.hsClaudeTools || !window.hsModules) return;
  const K = window.hsClaudeTools.KIT;
  const n2 = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : undefined);
  const row = (x) => (x.error ? { symbol: x.s, error: x.error } : { symbol: x.s, name: x.name, price: n2(x.price), currency: x.cur, change_pct: n2(x.chg), day_low: n2(x.dayLow), day_high: n2(x.dayHigh), week52_low: n2(x.low52), week52_high: n2(x.high52) });
  const card = (title, list) => ({ kind: 'list', title, rows: list.map((x) => ({ title: x.s, sub: x.error ? x.error : `${x.name || ''} · ${n2(x.price)} ${x.cur || ''}`, badge: x.error ? '' : `${x.chg >= 0 ? '+' : ''}${(x.chg || 0).toFixed(2)}%` })) });
  hsModules.claudeTools({
    defs: [
      { name: 'market_quotes', ok: false, description: 'Live (up to 15 min late) price and % change for 1-10 ticker symbols, e.g. NVDA, SPY, BTC-USD, ^GSPC. Range sets what the change is measured over (default 1d = today).', input_schema: K.obj({ symbols: { type: 'array', items: { type: 'string' }, description: 'Ticker symbols' }, range: K.str('Change measured over', { enum: ['1d', '5d', '1mo', '6mo', 'ytd', '1y', '5y'] }) }) },
      { name: 'market_watchlist', ok: false, description: 'The user\'s MARKETS watchlist with live prices, plus how many price alerts are watching or have hit.', input_schema: K.obj({}) },
    ],
    async run(name, input) {
      input = input || {};
      if (name === 'market_quotes') {
        const syms = (Array.isArray(input.symbols) ? input.symbols : []).map((s) => String(s).trim().toUpperCase()).filter(Boolean).slice(0, 10);
        if (!syms.length) throw new Error('Give 1-10 ticker symbols.');
        const r = await K.call('mkQuotes', syms, input.range || '1d');
        return { text: K.J({ range: input.range || '1d', quotes: r.map(row), note: 'Prices can be up to 15 minutes late.' }), card: card('QUOTES', r) };
      }
      if (name === 'market_watchlist') {
        const s = await K.call('mkGet'), r = s.watch.length ? await K.call('mkQuotes', s.watch, '1d') : [];
        return { text: K.J({ watchlist: r.map(row), alerts_watching: s.watching, alerts_hit: s.hit, price_source: s.source }), card: card('WATCHLIST', r) };
      }
      throw new Error('Unknown tool ' + name);
    },
    describe: (name) => name,
  });
})();
