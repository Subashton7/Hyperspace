// MARKETS module: the MARKETS page. Sub-tabs along the top: WATCHLIST (live prices + sparklines, add/remove,
// search), CHART (one ticker, ranges 1D..MAX, hover read-out), ALERTS (tell me when X goes above/below a price).
// Extra decks can join as more sub-tabs: an add-on whose addon.json says "into": "markets" gets its page put here
// (renderer/addons.js collects them in window.hsInto.markets). Each time one is shown or hidden, window gets an
// "hs-into" event { host: 'markets', view, shown } so it can pause itself. Nothing is fetched until the page is open.
(() => {
  const root = document.getElementById('view-markets');
  if (!root || hs.remote) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const money = (v, cur) => (typeof v === 'number' ? (cur && cur !== 'USD' ? '' : '$') + v.toLocaleString(undefined, { minimumFractionDigits: v < 10 ? 2 : 2, maximumFractionDigits: v < 1 ? 4 : 2 }) + (cur && cur !== 'USD' ? ' ' + cur : '') : '—');
  const pct = (v) => (typeof v === 'number' ? (v >= 0 ? '+' : '') + v.toFixed(2) + '%' : '');
  const RANGE_LABEL = { '1d': '1D', '5d': '5D', '1mo': '1M', '3mo': '3M', '6mo': '6M', ytd: 'YTD', '1y': '1Y', '5y': '5Y', max: 'MAX' };

  const extra = ((window.hsInto || {}).markets || []); // [{ view, label, el }] from add-ons
  const tabs = [...extra.map((x) => ({ key: x.view, label: x.label, el: x.el, extra: true })),
    { key: 'watch', label: 'WATCHLIST' }, { key: 'chart', label: 'CHART' }, { key: 'alerts', label: 'ALERTS' },
    ...(window.hsMarketsTabs || []).map((t) => ({ key: t.key, label: t.label, own: t }))]; // own = built by another file of this module (MY BUYS: buys-ui.js)
  root.innerHTML = `
    <div class="mkm-strip">${tabs.map((t) => `<button data-k="${esc(t.key)}">${esc(t.label)}</button>`).join('')}<span class="mkm-msg"></span></div>
    <div class="mkm-pane" data-p="watch" hidden>
      <div class="mkm-bar">
        <div class="mkm-ranges" data-for="watch"></div>
        <div class="mkm-add"><input class="mkm-q" placeholder="add a ticker or search (NVDA, bitcoin, s&amp;p 500)" maxlength="40" spellcheck="false" /><div class="mkm-sug" hidden></div></div>
        <button class="chip mini mkm-refresh" title="Fetch prices again">REFRESH</button>
      </div>
      <div class="panel mkm-setupbox" hidden><div class="panel-head"><b>SET UP PRICES</b> <span class="hint">one time, about 2 minutes</span></div><div class="mkm-setup"></div></div>
      <div class="mkm-list"></div>
      <p class="dim tiny mkm-src"></p>
    </div>
    <div class="mkm-pane" data-p="chart" hidden>
      <div class="mkm-bar"><div class="mkm-head"></div><div class="mkm-ranges" data-for="chart"></div><button class="chip mini mkm-setalert">SET ALERT</button></div>
      <div class="mkm-chartbox"><canvas class="mkm-canvas"></canvas><div class="mkm-tip" hidden></div></div>
      <div class="mkm-stats"></div>
    </div>
    <div class="mkm-pane" data-p="alerts" hidden>
      <div class="mkm-bar mkm-alertform">
        <input class="mkm-as" placeholder="ticker" maxlength="15" spellcheck="false" />
        <select class="mkm-ad"><option value="above">rises to</option><option value="below">falls to</option></select>
        <input class="mkm-at" type="number" step="any" min="0" placeholder="price" />
        <input class="mkm-an" placeholder="note (optional)" maxlength="140" />
        <button class="act mkm-aadd">ADD ALERT</button>
      </div>
      <div class="mkm-alist"></div>
      <p class="dim tiny">HYPERSPACE checks every minute while the US market is open (every 10 minutes otherwise) and shows a Windows notification when a price is reached. Only while HYPERSPACE is running.</p>
    </div>`;
  const q = (s) => root.querySelector(s);
  const say = (t, bad) => { const m = q('.mkm-msg'); m.textContent = t || ''; m.classList.toggle('bad', !!bad); };
  for (const t of tabs) if (t.own) { // MY BUYS and friends: a pane each, drawn by their own file
    const el = document.createElement('div'); el.className = 'mkm-pane mkm-own'; el.dataset.p = t.key; el.hidden = true; root.appendChild(el);
    t.own.build(el, { say, visible: () => root.classList.contains('active'), esc });
  }
  for (const t of tabs) if (t.extra) { t.el.classList.add('mkm-pane', 'mkm-extra'); t.el.dataset.p = t.key; t.el.hidden = true; root.appendChild(t.el); }

  let st = null, quotes = [], chartSym = lsGet('hs-mkm-sym') || 'SPY', chartRange = lsGet('hs-mkm-crange') || '1y', chartData = null;
  let cur = lsGet('hs-mkm-tab'); if (!tabs.some((t) => t.key === cur)) cur = tabs[0].key;
  const visible = () => root.classList.contains('active');

  // ---------- sub-tabs ----------
  function show(k) {
    if (!tabs.some((t) => t.key === k)) k = 'watch';
    const was = cur; cur = k; lsSet('hs-mkm-tab', k);
    root.querySelectorAll('.mkm-strip button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
    root.querySelectorAll(':scope > .mkm-pane').forEach((p) => { p.hidden = p.dataset.p !== k; });
    for (const t of tabs) if (t.extra && (t.key === k || t.key === was)) dispatchEvent(new CustomEvent('hs-into', { detail: { host: 'markets', view: t.key, shown: t.key === k && visible() } }));
    say('');
    for (const t of tabs) if (t.own) { if (t.key === k) t.own.onShow && t.own.onShow(); else if (t.key === was) t.own.onHide && t.own.onHide(); }
    if (k === 'watch') refresh(); else if (k === 'chart') loadChart(); else if (k === 'alerts') drawAlerts();
  }
  root.querySelector('.mkm-strip').addEventListener('click', (e) => { const b = e.target.closest('button[data-k]'); if (b) show(b.dataset.k); });
  window.hsMarketsShow = show; // showView('<add-on view>') lands here through renderer/addons.js
  addEventListener('hs-into-open', (e) => { if (e.detail && e.detail.host === 'markets') show(e.detail.view); });

  function ranges(el, sel, onPick) {
    el.innerHTML = ((st && st.ranges) || Object.keys(RANGE_LABEL)).filter((r) => RANGE_LABEL[r]).map((r) => `<button class="${r === sel ? 'on' : ''}" data-r="${r}">${RANGE_LABEL[r]}</button>`).join('');
    el.onclick = (e) => { const b = e.target.closest('button[data-r]'); if (b) onPick(b.dataset.r); };
  }

  // ---------- watchlist ----------
  async function getState() { st = await hs.call('mkGet'); return st; }
  let busy = false, lastFetch = 0;
  async function refresh(force) {
    if (busy || (!force && Date.now() - lastFetch < 20e3 && quotes.length)) { drawList(); return; }
    busy = true; say('Fetching prices…');
    try {
      await getState();
      ranges(q('.mkm-ranges[data-for="watch"]'), st.range, async (r) => { await hs.call('mkPrefs', { range: r }); refresh(true); });
      q('.mkm-src').textContent = `Prices from ${st.source}. Can be delayed up to 15 minutes. Not investment advice.`;
      const sb = q('.mkm-setupbox');
      if (st.needsKey && !st.hasKey) { // first run on a public build: no key yet, so show the setup instead of a list of errors
        if (sb.hidden) { sb.hidden = false; if (window.hsMarketsSetup) window.hsMarketsSetup(sb.querySelector('.mkm-setup'), () => { sb.hidden = true; refresh(true); }); }
        quotes = []; say(''); return;
      }
      sb.hidden = true;
      if (st.sourceId === 'twelvedata' && st.watch.length > 8) say('Free plan: prices fill in over about a minute…');
      quotes = await hs.call('mkQuotes', null, st.range); lastFetch = Date.now();
      const bad = quotes.filter((x) => x.error).length;
      say(bad === quotes.length && quotes.length ? 'Prices are not reachable right now' : bad ? `${bad} ticker${bad > 1 ? 's' : ''} not found` : '', bad === quotes.length);
    } catch (e) { say(String(e.message || e).replace(/^.*Error:\s*/, ''), true); } finally { busy = false; }
    drawList();
  }
  function sparkSvg(a, up) {
    if (!a || a.length < 2) return '';
    const lo = Math.min(...a), hi = Math.max(...a), w = 120, h = 28, k = hi - lo || 1;
    const pts = a.map((v, i) => `${(i / (a.length - 1) * w).toFixed(1)},${(h - (v - lo) / k * (h - 2) - 1).toFixed(1)}`).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="${up ? 'up' : 'dn'}"><polyline points="${pts}"/></svg>`;
  }
  function drawList() {
    const el = q('.mkm-list');
    if (!st || (st.needsKey && !st.hasKey)) { el.innerHTML = ''; return; }
    if (!st.watch.length) { el.innerHTML = '<p class="dim">Your watchlist is empty. Type a ticker or a company name above.</p>'; return; }
    const by = Object.fromEntries(quotes.map((x) => [x.s, x]));
    el.innerHTML = st.watch.map((s, i) => {
      const x = by[s] || { s }, up = (x.chg || 0) >= 0;
      return `<div class="mkm-row" data-s="${esc(s)}" draggable="true" title="Click for the chart · drag to reorder">
        <b class="mkm-sym">${esc(s)}</b><span class="mkm-name">${esc(x.error ? x.error : x.name || '')}</span>
        <span class="mkm-spark">${sparkSvg(x.spark, up)}</span>
        <span class="mkm-price">${x.error ? '' : money(x.price, x.cur)}</span><span class="mkm-chg ${up ? 'up' : 'dn'}">${x.error ? '' : pct(x.chg)}</span>
        <button class="mkm-x" data-i="${i}" title="Remove from the watchlist">✕</button></div>`;
    }).join('');
  }
  q('.mkm-list').addEventListener('click', async (e) => {
    const x = e.target.closest('.mkm-x');
    if (x) { e.stopPropagation(); const w = st.watch.slice(); w.splice(+x.dataset.i, 1); st.watch = await hs.call('mkWatchSet', w); quotes = quotes.filter((z) => st.watch.includes(z.s)); drawList(); return; }
    const row = e.target.closest('.mkm-row'); if (row) openChart(row.dataset.s);
  });
  let dragS = null; // drag a row onto another to reorder
  q('.mkm-list').addEventListener('dragstart', (e) => { const r = e.target.closest('.mkm-row'); dragS = r && r.dataset.s; });
  q('.mkm-list').addEventListener('dragover', (e) => { if (dragS) e.preventDefault(); });
  q('.mkm-list').addEventListener('drop', async (e) => {
    const r = e.target.closest('.mkm-row'); if (!dragS || !r || r.dataset.s === dragS) return;
    e.preventDefault(); const w = st.watch.filter((s) => s !== dragS); w.splice(w.indexOf(r.dataset.s), 0, dragS); dragS = null;
    st.watch = await hs.call('mkWatchSet', w); drawList();
  });
  q('.mkm-refresh').addEventListener('click', () => refresh(true));
  // add box: Enter adds what's typed; typing 2+ letters shows search suggestions
  const box = q('.mkm-q'), sug = q('.mkm-sug');
  async function add(s) {
    s = String(s || '').trim().toUpperCase(); if (!s) return;
    try { st.watch = await hs.call('mkWatchSet', [...st.watch.filter((x) => x !== s), s]); box.value = ''; sug.hidden = true; refresh(true); }
    catch (e) { say(String(e.message || e).replace(/^.*Error:\s*/, ''), true); }
  }
  let sugT = null;
  box.addEventListener('input', () => {
    clearTimeout(sugT); const v = box.value.trim(); if (v.length < 2) { sug.hidden = true; return; }
    sugT = setTimeout(async () => {
      let r = []; try { r = await hs.call('mkSearch', v); } catch {}
      if (box.value.trim() !== v) return;
      sug.innerHTML = r.map((x) => `<button data-s="${esc(x.s)}"><b>${esc(x.s)}</b> ${esc(x.name)} <i>${esc(x.type)} ${esc(x.exch)}</i></button>`).join('');
      sug.hidden = !r.length;
    }, 300);
  });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const f = sug.hidden ? null : sug.querySelector('button'); add(f && !/^[A-Z0-9^=.\-]{1,15}$/.test(box.value.trim()) ? f.dataset.s : box.value); } if (e.key === 'Escape') sug.hidden = true; });
  sug.addEventListener('click', (e) => { const b = e.target.closest('button[data-s]'); if (b) add(b.dataset.s); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.mkm-add')) sug.hidden = true; });

  // ---------- chart ----------
  function openChart(s) { chartSym = s; lsSet('hs-mkm-sym', s); show('chart'); }
  async function loadChart() {
    if (!st) { try { await getState(); } catch {} }
    ranges(q('.mkm-ranges[data-for="chart"]'), chartRange, (r) => { chartRange = r; lsSet('hs-mkm-crange', r); loadChart(); });
    q('.mkm-head').innerHTML = `<b>${esc(chartSym)}</b>`;
    if (st && st.needsKey && !st.hasKey) { chartData = null; drawChart(); say('Set up prices first (WATCHLIST or Settings > MARKETS)', true); return; }
    say('Loading chart…');
    try { chartData = await hs.call('mkChart', chartSym, chartRange); say(''); }
    catch (e) { chartData = null; say(String(e.message || e).replace(/^.*Error:\s*/, ''), true); }
    drawChart();
  }
  function drawChart() {
    const cv = q('.mkm-canvas'), boxEl = q('.mkm-chartbox'), dpr = window.devicePixelRatio || 1;
    const W = boxEl.clientWidth || 800, H = boxEl.clientHeight || 380;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const d = chartData;
    if (!d || d.c.length < 2) {
      q('.mkm-stats').innerHTML = d && st && !st.history ? `<div style="grid-column:1/-1"><i>No chart with this price service</i><b>${esc(st.source)} has no price history on its free plan. Twelve Data's free key has charts: switch in Settings > MARKETS.</b></div>` : '';
      if (d) q('.mkm-head').innerHTML = `<b>${esc(d.meta.s)}</b> <span class="dim">${esc(d.meta.name)}</span> <span class="mkm-price">${money(d.meta.price, d.meta.cur)}</span> <span class="mkm-chg ${d.meta.chg >= 0 ? 'up' : 'dn'}">${pct(d.meta.chg)}</span>`;
      return;
    }
    const m = d.meta, up = m.chg >= 0, col = up ? '#00ff88' : '#ff5a6e';
    q('.mkm-head').innerHTML = `<b>${esc(m.s)}</b> <span class="dim">${esc(m.name)}</span> <span class="mkm-price">${money(m.price, m.cur)}</span> <span class="mkm-chg ${up ? 'up' : 'dn'}">${pct(m.chg)}</span>`;
    const lo = Math.min(...d.c), hi = Math.max(...d.c), pad = (hi - lo) * 0.08 || 1, L = 8, R = 64, T = 10, B = 22;
    const x = (i) => L + i / (d.c.length - 1) * (W - L - R), y = (v) => T + (hi + pad - v) / (hi - lo + 2 * pad) * (H - T - B);
    g.font = '11px ' + getComputedStyle(document.body).getPropertyValue('--mono'); g.fillStyle = 'rgba(160,255,200,.55)'; g.strokeStyle = 'rgba(0,255,110,.08)'; g.lineWidth = 1;
    for (let k = 0; k <= 4; k++) { const v = lo - pad + (hi - lo + 2 * pad) * k / 4, yy = y(v); g.beginPath(); g.moveTo(L, yy); g.lineTo(W - R, yy); g.stroke(); g.fillText(v.toFixed(v < 10 ? 2 : 0), W - R + 6, yy + 4); }
    const grad = g.createLinearGradient(0, T, 0, H - B); grad.addColorStop(0, up ? 'rgba(0,255,136,.28)' : 'rgba(255,90,110,.28)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.beginPath(); d.c.forEach((v, i) => (i ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v)))); g.lineTo(x(d.c.length - 1), H - B); g.lineTo(x(0), H - B); g.closePath(); g.fillStyle = grad; g.fill();
    g.beginPath(); d.c.forEach((v, i) => (i ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v)))); g.strokeStyle = col; g.lineWidth = 1.6; g.shadowColor = col; g.shadowBlur = 6; g.stroke(); g.shadowBlur = 0;
    g.fillStyle = 'rgba(160,255,200,.5)'; // a few dates along the bottom
    for (let k = 0; k < 5; k++) { const i = Math.round(k / 4 * (d.t.length - 1)); g.fillText(when(d.t[i], true), Math.min(x(i), W - R - 60), H - 6); }
    const stat = (k, v) => `<div><i>${k}</i><b>${v}</b></div>`;
    q('.mkm-stats').innerHTML = [stat('Range low', money(lo, m.cur)), stat('Range high', money(hi, m.cur)), stat('Day', `${money(m.dayLow, m.cur)} – ${money(m.dayHigh, m.cur)}`),
      stat('52 weeks', `${money(m.low52, m.cur)} – ${money(m.high52, m.cur)}`), stat('Volume', m.vol ? m.vol.toLocaleString() : '—'), stat('Type', esc(m.type || '—'))].join('');
    cv.onmousemove = (e) => {
      const r = cv.getBoundingClientRect(), i = Math.max(0, Math.min(d.c.length - 1, Math.round((e.clientX - r.left - L) / (W - L - R) * (d.c.length - 1))));
      const tip = q('.mkm-tip'); tip.hidden = false; tip.style.left = Math.min(x(i) + 10, W - 150) + 'px'; tip.style.top = Math.max(0, y(d.c[i]) - 34) + 'px';
      tip.textContent = `${when(d.t[i])} · ${money(d.c[i], m.cur)}`;
    };
    cv.onmouseleave = () => { q('.mkm-tip').hidden = true; };
  }
  function when(t, short) {
    const dt = new Date(t * 1000), intraday = chartRange === '1d' || chartRange === '5d';
    if (intraday) return dt.toLocaleString([], short ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return dt.toLocaleDateString([], short ? { month: 'short', year: '2-digit' } : { year: 'numeric', month: 'short', day: 'numeric' });
  }
  new ResizeObserver(() => { if (cur === 'chart' && visible()) drawChart(); }).observe(q('.mkm-chartbox'));
  q('.mkm-setalert').addEventListener('click', () => {
    show('alerts'); q('.mkm-as').value = chartSym; if (chartData) q('.mkm-at').value = chartData.meta.price.toFixed(2); q('.mkm-at').focus();
  });

  // ---------- alerts ----------
  async function drawAlerts() {
    try { await getState(); } catch { return; }
    const el = q('.mkm-alist');
    if (!st.alerts.length) { el.innerHTML = '<p class="dim">No alerts yet. Add one above, or use SET ALERT on a chart.</p>'; return; }
    el.innerHTML = st.alerts.map((a) => `<div class="mkm-arow ${a.status}">
      <b>${esc(a.s)}</b><span>${a.dir === 'below' ? 'falls to' : 'rises to'} ${money(a.target)}</span>
      <span class="dim">${a.status === 'hit' ? `HIT at ${money(a.hitPrice)} · ${new Date(a.hitAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : `now ${money(a.last)}`}</span>
      <span class="dim">${esc(a.note)}</span>
      ${a.status === 'hit' ? `<button class="chip mini" data-re="${esc(a.id)}">WATCH AGAIN</button>` : ''}<button class="mkm-x" data-del="${esc(a.id)}" title="Delete this alert">✕</button></div>`).join('');
  }
  q('.mkm-alist').addEventListener('click', async (e) => {
    const d = e.target.closest('[data-del]'), r = e.target.closest('[data-re]');
    if (d) await hs.call('mkAlertDel', d.dataset.del); else if (r) await hs.call('mkAlertRearm', r.dataset.re); else return;
    drawAlerts(); badge();
  });
  q('.mkm-aadd').addEventListener('click', async () => {
    try {
      await hs.call('mkAlertAdd', { s: q('.mkm-as').value, dir: q('.mkm-ad').value, target: q('.mkm-at').value, note: q('.mkm-an').value });
      q('.mkm-at').value = ''; q('.mkm-an').value = ''; say('Alert added'); drawAlerts(); badge();
    } catch (e) { say(String(e.message || e).replace(/^.*Error:\s*/, ''), true); }
  });

  // ---------- badge on the MARKETS button: alerts watching (pink once one has hit) ----------
  async function badge() {
    let r; try { r = await hs.call('mkAlertCount'); } catch { return; }
    const nav = document.querySelector('.nav[data-view="markets"]'); if (!nav) return;
    let b = nav.querySelector('.mkm-navbadge');
    if (!b) { b = document.createElement('i'); b.className = 'mkm-navbadge'; nav.appendChild(b); }
    const n = r.hit || r.watching; b.hidden = !n; b.textContent = n; b.classList.toggle('hit', !!r.hit);
    b.title = r.hit ? `${r.hit} price alert${r.hit > 1 ? 's' : ''} hit` : `${r.watching} price alert${r.watching > 1 ? 's' : ''} watching`;
  }
  hs.on('mk-alert', () => { badge(); if (cur === 'alerts' && visible()) drawAlerts(); });
  hs.on('mk-changed', () => { if (!visible()) { quotes = []; lastFetch = 0; return; } if (cur === 'alerts') drawAlerts(); else if (cur === 'watch' && !busy) refresh(true); });
  badge(); setInterval(badge, 60e3);

  // auto-refresh the watchlist every 60 s while it is on screen
  setInterval(() => { if (visible() && cur === 'watch' && !document.hidden) refresh(true); }, 60e3);
  HS.onView((v) => {
    const on = v === 'markets';
    for (const t of tabs) if (t.extra && t.key === cur) dispatchEvent(new CustomEvent('hs-into', { detail: { host: 'markets', view: t.key, shown: on } }));
    for (const t of tabs) if (t.own && t.key === cur && !on) t.own.onHide && t.own.onHide();
    if (on) show(cur);
  });
  if (visible()) show(cur);
})();
