// MARKETS on the phone (the laptop's MARKETS page, read-only): WATCHLIST (price, day change, tap for a chart) and MY BUYS (what the
// purchases, each company, a chosen day and everything together have made; the maths is the module's own, worked out on the laptop).
// Adding, removing, alerts and typing purchases stay on the laptop. LIVE (every 45 s) only while this page shows (phone-native.js).
// The prices and amounts only ever come over the paired-phone door; the last copy is kept on this phone like every native page (FORGET wipes it).
(() => {
  const N = window.PhoneNative, UI = window.PhoneUI;
  if (!N || !UI) return;
  const { esc, clock, store } = N;
  let sub = 'watch';
  const charts = {}, rangeOf = {};
  const day = { date: '', mode: 'since', res: null, err: '', busy: false, asked: '' };
  const fin = (x) => typeof x === 'number' && isFinite(x);
  const money = (n, cur) => { if (!fin(n)) return '—'; try { return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur || 'USD', maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 }).format(n); } catch { return n.toFixed(2); } };
  const signed = (n, cur) => (fin(n) ? `${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n), cur)}` : '—');
  const pc = (n) => (fin(n) ? `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}%` : '—');
  const dir = (n) => (!fin(n) || Math.abs(n) < 0.005 ? 'mk-flat' : n > 0 ? 'mk-up' : 'mk-dn');
  const kv = (k, v) => `<div class="nt-kv"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
  const back = (t) => `<div class="nt-top"><button class="nt-back" data-nt="back">‹ BACK</button><span>${esc(t)}</span></div>`;
  const head = (t, em = '') => `<div class="h nt-h">${esc(t)}${em ? `<em>${esc(em)}</em>` : ''}</div>`;
  const when = (t) => { if (!fin(t) || !t) return ''; const ms = t < 1e12 ? t * 1000 : t; return clock(ms); };
  const line = (arr, w, h, pad = 3) => {
    const v = (arr || []).filter(fin); if (v.length < 2) return null;
    const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
    return v.map((y, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(h - pad - (y - lo) / span * (h - 2 * pad)).toFixed(1)}`).join(' ');
  };
  const spark = (arr, cls) => { const p = line(arr, 64, 26, 2); return p ? `<svg class="mk-spark" viewBox="0 0 64 26" aria-hidden="true"><polyline points="${p}" fill="none" stroke="${cls === 'mk-dn' ? '#ff6b88' : '#00ff6e'}" stroke-width="1.6"/></svg>` : '<span></span>'; };

  // ---- the chart for one ticker, asked for when its page opens, asked again when it is a minute old
  function getChart(sym, range, redraw) {
    const k = `${sym}|${range || ''}`; let c = charts[k];
    if (c && (c.busy || Date.now() - (c.at || 0) < (c.err && !c.data ? 30000 : 60000))) return c; // (a failed ask waits 30 s: no retry loop)
    c = charts[k] = { ...(c || {}), busy: true, err: c?.err || '' };
    hs.call('phoneMarketChart', sym, range || '').then((d) => { charts[k] = { data: d, at: Date.now(), busy: false, err: '' }; }, (e) => { charts[k] = { ...(charts[k] || {}), busy: false, err: e.net ? 'The laptop is away.' : (e.message || 'no answer'), at: Date.now() }; })
      .then(() => { const ctl = N.get('markets'); if (ctl && ctl.state.view === `q:${sym}`) ctl.draw(true); });
    return c;
  }
  function chartView(sym, d) {
    const row = (d.quotes || []).find((q) => q.s === sym) || {};
    const range = rangeOf[sym] || '', c = getChart(sym, range), data = c.data;
    const m = data && data.meta || {}, cur = m.cur || row.cur;
    const p = data && line(data.c, 335, 150, 8);
    const price = fin(m.price) ? m.price : row.price, chg = fin(row.chg) ? row.chg : m.chg;
    const ranges = (data && data.ranges) || d.ranges || [];
    return `${back(sym)}<div class="card"><div class="h">${esc(m.name || row.name || sym)}</div>
      <div class="mk-big">${money(price, cur)}</div><div class="${dir(chg)}">${pc(chg)} today${fin(row.abs) ? ` · ${signed(row.abs, cur)}` : ''}</div>
      <div class="mk-ranges">${ranges.map((r) => `<button data-rg="${esc(r)}" class="${(data && data.range === r) || (!data && r === range) ? 'on' : ''}">${esc(r.toUpperCase())}</button>`).join('')}</div>
      ${p ? `<svg class="mk-chart" viewBox="0 0 335 150" preserveAspectRatio="none" role="img" aria-label="price chart"><polygon points="0,150 ${p} 335,150" fill="rgba(0,255,110,.10)"/><polyline points="${p}" fill="none" stroke="#00ff6e" stroke-width="1.8" vector-effect="non-scaling-stroke"/></svg>`
        : `<div class="hint">${c.busy ? 'Drawing the chart…' : c.err ? esc(c.err) : 'No chart for this one.'}</div>`}
      ${data && data.c.filter(fin).length ? kv('Range', `${money(Math.min(...data.c.filter(fin)), cur)} to ${money(Math.max(...data.c.filter(fin)), cur)}`) : ''}
      ${fin(m.dayLow) ? kv('Today low / high', `${money(m.dayLow, cur)} / ${money(m.dayHigh, cur)}`) : ''}${fin(m.low52) ? kv('52 weeks low / high', `${money(m.low52, cur)} / ${money(m.high52, cur)}`) : ''}
      ${fin(m.vol) ? kv('Volume', Math.round(m.vol).toLocaleString('en-US')) : ''}${fin(m.time) && m.time ? kv('Price taken', when(m.time)) : ''}</div>
      <div class="hint">Read only. Adding tickers and alerts happen on the laptop.</div>`;
  }

  // ---- MY BUYS
  const group = (g) => `<div class="card"><div class="mk-big ${dir(g.gain)}">${signed(g.gain, g.cur)}</div><div class="${dir(g.pct)}">${pc(g.pct)}${g.cur ? ` · ${esc(g.cur)}` : ''} · ${g.purchases || 0} purchase${g.purchases === 1 ? '' : 's'}</div>
      ${fin(g.paid) ? kv('Paid', money(g.paid, g.cur)) : kv('Base (what it was worth the day before)', money(g.base, g.cur))}${fin(g.worth) ? kv('Worth now', money(g.worth, g.cur)) : ''}${g.sold ? kv('Sold for', money(g.sold, g.cur)) : ''}
      ${g.sym && fin(g.buyPrice) && fin(g.nowPrice) ? kv('Price then → now', `${money(g.buyPrice, g.cur)} → ${money(g.nowPrice, g.cur)}`) : ''}${g.live ? '<div class="mk-note">Uses the live price. It changes until the market closes.</div>' : ''}</div>`;
  const extras = (r) => `${r.notCounted ? `<div class="mk-note">${esc(r.notCounted.text)}</div>` : ''}${(r.notes || []).map((n) => `<div class="mk-note">${esc(n)}</div>`).join('')}${(r.sourceNotes || []).map((n) => `<div class="mk-note">${esc(n)}</div>`).join('')}<div class="hint">${esc(r.dividends || 'Dividends are not included.')}</div>`;
  const lotRow = (r) => `<button class="mk-row plain" data-open="l:${esc(r.id)}"><div><div class="mk-sym">${esc(r.sym)}</div><div class="mk-nm">${esc(r.date)}${r.note ? ` · ${esc(r.note)}` : ''}</div></div>
      <div class="mk-px">${r.status === 'ok' ? `${signed(r.gain, r.cur)}<span class="mk-ch ${dir(r.gain)}">${pc(r.pct)}</span>` : `<span class="mk-ch mk-flat">${esc(r.missing ? r.missing.short : 'not counted')}</span>`}</div></button>`;
  function buysView(d) {
    const b = d.buys;
    if (!b) return '<div class="card"><div class="h">MY BUYS</div><div class="sub nt-wrap">This laptop\'s MARKETS has no purchase tracker yet.</div></div>';
    if (b.error) return `<div class="card warn"><div class="h">MY BUYS</div><div class="sub nt-wrap">${esc(b.error)}</div></div>`;
    if (!b.count) return '<div class="card"><div class="h">MY BUYS</div><div class="sub nt-wrap">No purchases saved yet. Type them in MY BUYS on the laptop; they show up here.</div></div>';
    if (b.late || !b.report) return '<div class="card"><div class="h">MY BUYS</div><div class="sub nt-wrap">The price service is slow today. This fills in by itself.</div></div>';
    const r = b.report, comp = b.companies || [];
    const old = b.old ? `<div class="mk-note">The price service is slow: these are the numbers from ${esc(when(b.old))}.</div>` : '';
    return `${old}${head('ALL PURCHASES TOGETHER', r.asOf ? `prices at ${when(r.asOf)}` : '')}${r.groups.map(group).join('') || '<div class="hint">nothing could be priced yet</div>'}
      ${head('EACH COMPANY', 'tap for the list')}${comp.map((c) => { const g = c.groups[0]; return `<button class="mk-row plain" data-open="c:${esc(c.sym)}"><div><div class="mk-sym">${esc(c.sym)}</div><div class="mk-nm">${g ? `${g.purchases} purchase${g.purchases === 1 ? '' : 's'}` : 'not counted'}</div></div><div class="mk-px">${g ? `${signed(g.gain, g.cur)}<span class="mk-ch ${dir(g.pct)}">${pc(g.pct)}</span>` : '—'}</div></button>`; }).join('')}
      ${head('EACH PURCHASE')}${r.rows.map(lotRow).join('')}
      <button class="nt-link" data-open="d">WHAT DID A CERTAIN DAY MAKE? ›</button>${extras(r)}`;
  }
  const lotView = (id, d) => {
    const r = d.buys && d.buys.report && d.buys.report.rows.find((x) => x.id === id);
    if (!r) return `${back('PURCHASE')}<div class="hint">That purchase is not in the list any more.</div>`;
    const cur = r.cur;
    return `${back(`${r.sym} · ${r.date}`)}<div class="card"><div class="h">${esc(r.name || r.sym)}</div>
      ${r.status === 'ok' ? `<div class="mk-big ${dir(r.gain)}">${signed(r.gain, cur)}</div><div class="${dir(r.pct)}">${pc(r.pct)} since ${esc(r.date)}</div>` : `<div class="mk-note">Not counted: ${esc(r.missing ? r.missing.text || r.missing.short : '')}</div>`}
      ${kv('Paid', money(r.cost, cur))}${r.fee ? kv('of it fee', money(r.fee, cur)) : ''}${kv('Worth now', money(r.worth, cur))}${r.proceeds ? kv('Sold for', money(r.proceeds, cur)) : ''}
      ${fin(r.sharesBought) ? kv('Shares bought', String(Math.round(r.sharesBought * 1e4) / 1e4)) : ''}${fin(r.shares) ? kv('Shares held', String(Math.round(r.shares * 1e4) / 1e4)) : ''}
      ${fin(r.buyPrice) ? kv('Price then', `${money(r.buyPrice, cur)}${r.buyPriceHow ? ` (${r.buyPriceHow})` : ''}`) : ''}${fin(r.nowPrice) ? kv(r.nowKind === 'live' ? 'Price now (live)' : 'Price now', money(r.nowPrice, cur)) : ''}
      ${r.sold ? kv('Sales', String(r.sold)) : ''}</div>${(r.notes || []).concat(r.flags || []).map((n) => `<div class="mk-note">${esc(n)}</div>`).join('')}<div class="hint">Dividends are not included. Editing stays on the laptop.</div>`;
  };
  function companyView(sym, d) {
    const rows = (d.buys && d.buys.report ? d.buys.report.rows : []).filter((r) => r.sym === sym), c = (d.buys && d.buys.companies || []).find((x) => x.sym === sym);
    return `${back(sym)}${c ? c.groups.map(group).join('') : ''}${head('PURCHASES', `${rows.length}`)}${rows.map(lotRow).join('') || '<div class="hint">none</div>'}${c && c.notCounted ? `<div class="mk-note">${esc(c.notCounted.text)}</div>` : ''}<div class="hint">Dividends are not included.</div>`;
  }
  function dayView() {
    const r = day.res;
    return `${back('A CERTAIN DAY')}<div class="card"><div class="h">PICK THE DAY</div><div class="mk-day"><input type="date" data-dday value="${esc(day.date)}" aria-label="the day">
      <button data-dmode="since" class="${day.mode === 'since' ? 'on' : ''}">WHAT I BOUGHT THAT DAY HAS MADE SINCE</button><button data-dmode="moved" class="${day.mode === 'moved' ? 'on' : ''}">WHAT EVERYTHING I HELD MADE ON THAT DAY</button>
      <button data-dgo="1" ${day.busy || !day.date ? 'disabled' : ''}>${day.busy ? 'WORKING IT OUT…' : 'SHOW ME'}</button></div></div>
      ${day.err ? `<div class="card warn"><div class="sub nt-wrap">${esc(day.err)}</div></div>` : ''}
      ${r && r.asked && r.asked.date === day.date && r.asked.mode === day.mode ? `${r.groups.map(group).join('')}${r.mode === 'since' ? head('PURCHASES THAT DAY', `${r.rows.length}`) + r.rows.map(lotRow).join('') : ''}${extras(r)}` : ''}`;
  }
  async function askDay() {
    if (day.busy) return; day.busy = true; day.err = '';
    try { day.res = await hs.call('phoneBuys', { type: 'day', date: day.date, mode: day.mode }); } catch (e) { day.err = e.net ? 'The laptop is away. Try again when it is back.' : e.message; day.res = null; }
    day.busy = false; N.get('markets')?.draw(true);
  }

  N.page({
    id: 'markets', icon: '▲', label: 'MARKETS', group: 'MONEY', call: 'phoneMarkets', every: 45000,
    render: (d, x) => {
      const v = x.view;
      if (v.startsWith('q:')) return chartView(v.slice(2), d);
      if (v.startsWith('c:')) return companyView(v.slice(2), d);
      if (v.startsWith('l:')) return lotView(v.slice(2), d);
      if (v === 'd') return dayView();
      const seg = `<div class="mk-seg"><button data-sub="watch" class="${sub === 'watch' ? 'on' : ''}">WATCHLIST</button><button data-sub="buys" class="${sub === 'buys' ? 'on' : ''}">MY BUYS</button></div>`;
      if (sub === 'buys') return seg + buysView(d);
      const qs = d.quotes || [];
      return `${seg}${d.needsKey && !d.hasKey ? '<div class="card warn"><div class="sub nt-wrap">No price key is saved on the laptop yet, so prices cannot load. Add it in the laptop\'s Settings.</div></div>' : ''}
        ${qs.map((q) => (q.error ? `<div class="mk-row plain"><div><div class="mk-sym">${esc(q.s)}</div><div class="mk-nm">${esc(q.error)}</div></div><div class="mk-px mk-flat">no price</div></div>`
          : `<button class="mk-row" data-open="q:${esc(q.s)}"><div><div class="mk-sym">${esc(q.s)}</div><div class="mk-nm">${esc(q.name)}</div></div>${spark(q.spark, dir(q.chg))}<div class="mk-px">${money(q.price, q.cur)}<span class="mk-ch ${dir(q.chg)}">${pc(q.chg)}</span></div></button>`)).join('') || '<div class="card"><div class="sub nt-wrap">The watchlist is empty. Add tickers on the laptop.</div></div>'}
        <div class="hint">Day change. Tap one for its chart. Prices from ${esc(d.source || 'the laptop')}; they can be a few minutes late.</div>`;
    },
    click: (e, x) => {
      const rg = e.target.closest('[data-rg]'), sb = e.target.closest('[data-sub]');
      if (rg && x.view.startsWith('q:')) { rangeOf[x.view.slice(2)] = rg.dataset.rg; N.get('markets').draw(true); return; }
      if (sb) { sub = sb.dataset.sub === 'buys' ? 'buys' : 'watch'; N.get('markets').draw(true); return; }
      const dm = e.target.closest('[data-dmode]'); if (dm) { day.mode = dm.dataset.dmode === 'moved' ? 'moved' : 'since'; day.res = null; day.err = ''; N.get('markets').draw(true); return; }
      if (e.target.closest('[data-dgo]')) askDay();
    },
  });
  const ctl = N.get('markets');
  ctl?.sec.addEventListener('change', (e) => { if (e.target.matches('[data-dday]')) { day.date = String(e.target.value || '').slice(0, 10); day.res = null; day.err = ''; ctl.draw(true); } });
})();
