// MARKETS module: its pieces outside the MARKETS page, through the Core slots (window.hsModules):
//   - SETTINGS > GENERAL: the MARKETS card = the price-source setup (pick a service, paste your own free key, TEST),
//     plus reset watchlist. The same setup is drawn on the MARKETS page until a key is saved (window.hsMarketsSetup).
//   - FIND (Ctrl+K) entries
(() => {
  if (!window.hsModules || hs.remote) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clean = (e) => String(e && e.message || e).replace(/^.*Error:\s*/, '');
  const go = (k) => { window.showView('markets'); if (k) setTimeout(() => window.hsMarketsShow && window.hsMarketsShow(k), 40); };
  const NOTE = {
    finnhub: 'Free sign-up, no card. Live prices and search. Its free plan has no price history, so no charts or trend lines.',
    twelvedata: 'Free sign-up, no card. Prices, charts and trend lines. Free plan: 8 requests a minute, so a long watchlist fills in over about a minute.',
    yahoo: 'No key needed (the feed your own build has always used).',
  };

  // draws the setup into el; onDone() after a key tests fine
  async function setup(el, onDone) {
    let S; try { S = await hs.call('mkSources'); } catch (e) { el.textContent = clean(e); return; }
    let pick = S.current;
    const draw = () => {
      const x = S.list.find((y) => y.id === pick) || S.list[0];
      el.innerHTML = `
        <p class="dim tiny">Where prices come from. Pick a service; the key-based ones need your own free key (a key is like a password the
          service gives you, so it knows the requests are yours). It is stored locked on this PC only and never shared.</p>
        <div class="mkm-srcs">${S.list.map((y) => `<label><input type="radio" name="mkm-src" value="${y.id}" ${y.id === pick ? 'checked' : ''}/> ${esc(y.label)}${y.needsKey ? (y.hasKey ? ' <b class="mkm-ok">KEY SAVED</b>' : '') : ''}</label>`).join('')}</div>
        <p class="dim tiny">${esc(NOTE[x.id] || '')}</p>
        ${x.needsKey ? `<ol class="dim tiny mkm-steps"><li>Click GET A FREE KEY and sign up (your browser opens).</li><li>Copy the API key from the service's dashboard.</li><li>Paste it below and click SAVE + TEST.</li></ol>
          <div class="mkm-keyrow"><button class="act" data-a="signup">GET A FREE KEY</button>
          <input type="password" class="mkm-key" placeholder="${x.hasKey ? 'key saved: paste a new one to replace it' : 'paste your key here'}" autocomplete="off" spellcheck="false" maxlength="80" />
          <button class="act" data-a="save">SAVE + TEST</button>${x.hasKey ? '<button class="chip mini" data-a="forget" title="Delete the saved key from this PC">FORGET KEY</button>' : ''}</div>` : ''}
        ${x.id !== S.current || !x.needsKey || x.hasKey ? `<button class="act" data-a="use">${x.id === S.current ? 'TEST' : 'USE THIS ONE'}</button>` : ''}
        <p class="tiny mkm-res"></p>`;
    };
    const res = (t, bad) => { const r = el.querySelector('.mkm-res'); if (r) { r.textContent = t; r.style.color = bad ? '#ff6e6e' : ''; } };
    async function test(id) {
      res('Testing…');
      try { const r = await hs.call('mkKeyTest', id); res(`Works: ${r.s} is at ${Number(r.price).toFixed(2)}.`); return true; }
      catch (e) { res(clean(e), true); return false; }
    }
    el.onchange = (e) => { if (e.target.name === 'mkm-src') { pick = e.target.value; draw(); } };
    el.onclick = async (e) => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      try {
        if (a.dataset.a === 'signup') { await hs.call('mkSignup', pick); return; }
        if (a.dataset.a === 'forget') { await hs.call('mkKeySet', pick, ''); S = await hs.call('mkSources'); draw(); res('Key deleted from this PC.'); return; }
        if (a.dataset.a === 'save') {
          const k = el.querySelector('.mkm-key').value.trim(); if (!k) { res('Paste the key first.', true); return; }
          await hs.call('mkKeySet', pick, k); await hs.call('mkSourceSet', pick);
        } else if (a.dataset.a === 'use') await hs.call('mkSourceSet', pick);
        S = await hs.call('mkSources'); draw();
        if (await test(pick) && onDone) onDone();
      } catch (err) { res(clean(err), true); }
    };
    draw();
  }
  window.hsMarketsSetup = setup;

  hsModules.settingsCard({
    id: 'markets', page: 'general', glyph: '\u{1F4C8}', title: 'MARKETS', hint: 'price source, your key, watchlist', wide: true,
    render(body) {
      body.innerHTML = `<div class="mkm-setup"></div>
        <p class="dim tiny">Your watchlist and alerts are kept on this PC only. Prices can be up to 15 minutes late. Not investment advice.</p>
        <button class="act" data-b="open">OPEN MARKETS</button> <button class="act" data-b="reset" title="Put the starter watchlist back">RESET WATCHLIST</button>`;
      setup(body.querySelector('.mkm-setup'));
      body.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-b]'); if (!a) return;
        if (a.dataset.b === 'open') go('watch');
        if (a.dataset.b === 'reset' && confirm('Put the starter watchlist back (SPY, QQQ, DIA, AAPL, MSFT, NVDA, BTC-USD)? Alerts stay.')) await hs.call('mkWatchSet', ['SPY', 'QQQ', 'DIA', 'AAPL', 'MSFT', 'NVDA', 'BTC-USD']);
      });
    },
  });
  hsModules.find([
    ['MARKETS', 'watchlist, live prices, charts, price alerts', 'markets stocks stock market shares crypto bitcoin etf ticker watchlist prices', () => go()],
    ['Market watchlist', 'MARKETS > WATCHLIST', 'watchlist tickers quotes prices add stock', () => go('watch')],
    ['Stock chart', 'MARKETS > CHART', 'chart price history graph stock', () => go('chart')],
    ['Price alerts', 'MARKETS > ALERTS: tell me when a price is reached', 'alert price notify notification target stock', () => go('alerts')],
    ['Market price key', 'SETTINGS > MARKETS: where prices come from, your free key', 'markets key api finnhub twelve data price source setup', () => window.showView('settings')],
  ]);
})();
