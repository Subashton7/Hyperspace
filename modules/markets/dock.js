// MARKETS module: side-dock card (runs in the dock window, renderer/sidedock.html). The first six watchlist tickers
// with price and today's change, fetched at most once a minute. Switch it on in Settings > SIDE DOCK.
(() => {
  if (typeof window.hsDockAdd !== 'function') return;
  let at = 0, rows = null, err = '';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  window.hsDockAdd('markets', {
    title: 'MARKETS',
    mount(el) { el.innerHTML = '<div class="m-h">\u{1F4C8} MARKETS</div><div class="mkd-list" style="font-size:11px;line-height:1.55"></div>'; },
    update(el) {
      const draw = () => {
        const box = el.querySelector('.mkd-list');
        if (!rows) { box.innerHTML = `<div class="m-sub">${esc(err || 'loading…')}</div>`; return; }
        box.innerHTML = rows.slice(0, 6).map((x) => x.error ? '' : `<div style="display:flex;gap:6px"><b style="width:62px">${esc(x.s)}</b><span style="flex:1;text-align:right">${typeof x.price === 'number' ? x.price.toFixed(2) : ''}</span><span style="width:56px;text-align:right;color:${x.chg >= 0 ? '#00ff88' : '#ff5a6e'}">${typeof x.chg === 'number' ? (x.chg >= 0 ? '+' : '') + x.chg.toFixed(2) + '%' : ''}</span></div>`).join('') || '<div class="m-sub">watchlist empty</div>';
      };
      if (Date.now() - at > 60e3) {
        at = Date.now();
        hs.call('mkGet').then((s) => { if (s.needsKey && !s.hasKey) throw new Error('set up prices in Settings > MARKETS'); return hs.call('mkQuotes', s.watch.slice(0, 6), '1d'); }).then((r) => { rows = r; err = ''; draw(); }).catch((e) => { rows = null; err = /set up/.test(e && e.message) ? 'set up prices in Settings > MARKETS' : 'prices not reachable'; draw(); });
      }
      draw();
    },
  });
})();
