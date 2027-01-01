// MARKETS module: the MY BUYS sub-tab (purchase tracker). Registers itself in window.hsMarketsTabs; markets.js builds the
// pane and calls onShow / onHide. All the working-out happens in the background (api mkBuyReport, maths in buys.js);
// this file only asks and draws. Nothing is fetched until the sub-tab is shown. Tracking only: no advice, no broker.
(() => {
  if (typeof hs === 'undefined' || hs.remote) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const B = window.hsBuys;
  const VIEWS = [['lot', 'THIS PURCHASE'], ['company', 'COMPANY'], ['day', 'DAY'], ['range', 'DATE RANGE'], ['all', 'ALL TIME']];
  const nf = (v, max) => v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: max == null ? 2 : max });
  const money = (v, cur, max) => (typeof v !== 'number' ? '—' : (!cur || cur === 'USD' ? '$' + nf(v, max) : nf(v, max) + ' ' + cur));
  const smoney = (v, cur) => (typeof v !== 'number' ? '—' : (v < 0 ? '-' : '+') + money(Math.abs(v), cur));
  const price = (v, cur) => money(v, cur, v < 1 ? 6 : 4);
  const spct = (v) => (typeof v !== 'number' ? '' : (v < 0 ? '-' : '+') + Math.abs(v).toFixed(2) + '%');
  const qty = (v) => (typeof v !== 'number' ? '—' : (+v.toFixed(6)).toLocaleString(undefined, { maximumFractionDigits: 6 }));
  const cls = (v) => (typeof v !== 'number' ? '' : v < 0 ? 'dn' : 'up');
  const when = (sec) => new Date(sec * 1000).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const nice = (d) => (d && B && B.validDay(d) ? B.nice(d) : esc(d || ''));
  const clean = (e) => String((e && e.message) || e).replace(/^(Error invoking remote method [^:]*: )?(Error: )?/, '');

  function priceLine(g) {
    if (g.nowPrice == null) return '';
    if (g.nowKind === 'live') return `live price${g.nowTime ? ' at ' + esc(when(g.nowTime)) : ''}`;
    if (g.nowKind === 'close') return `last close${g.nowDate ? ' (' + esc(nice(g.nowDate)) + ')' : ''}`;
    return `latest price${g.nowTime ? ' at ' + esc(when(g.nowTime)) : ''}`;
  }

  window.hsMarketsTabs = (window.hsMarketsTabs || []);
  window.hsMarketsTabs.push({
    key: 'buys', label: 'MY BUYS',
    build(pane, api) {
      pane.innerHTML = `
        <div class="mkb-top"><div class="mkb-views" role="tablist"></div><button class="act mkb-add">+ ADD A PURCHASE</button></div>
        <div class="mkb-formbox panel" hidden></div>
        <div class="mkb-pick"></div>
        <div class="mkb-empty panel" hidden><b>Nothing here yet</b><p>Type in what you bought and when, and this shows exactly what that purchase has made since. You can also see it by company, by day, or over a stretch of dates.</p><p class="dim tiny">It only keeps track: it never tells you to buy or sell, and it does not connect to a broker.</p><button class="act mkb-first">ADD YOUR FIRST PURCHASE</button></div>
        <div class="mkb-hero" hidden></div>
        <div class="mkb-rows"></div>
        <p class="dim tiny mkb-foot"></p>`;
      const q = (s) => pane.querySelector(s);
      const S = Object.assign({ view: 'all', lotId: '', sym: '', day: '', mode: 'since', from: '', to: '' }, (() => { try { return JSON.parse(lsGet('hs-mkb-state') || '{}'); } catch { return {}; } })());
      let info = null, rep = null, form = null, sellFor = null, arm = null, armT = null, seq = 0, timer = null, shown = false;
      const save = () => lsSet('hs-mkb-state', JSON.stringify({ view: S.view, lotId: S.lotId, sym: S.sym, day: S.day, mode: S.mode, from: S.from, to: S.to }));
      const today = () => (info && info.today) || (B ? B.todayOf() : '');

      const viewObj = () => {
        if (S.view === 'lot') return { type: 'lot', id: S.lotId };
        if (S.view === 'company') return { type: 'company', sym: S.sym };
        if (S.view === 'day') return { type: 'day', date: S.day, mode: S.mode };
        if (S.view === 'range') return { type: 'range', from: S.from, to: S.to };
        return { type: 'all' };
      };
      const lotName = (l) => `${nice(l.date)} · ${l.sym} · ${l.dollars != null ? money(l.dollars) : qty(l.shares) + ' shares'}`;

      // fill in sensible choices so a view always has something to show
      function fixSelection() {
        const lots = info.lots, t = today();
        if (!lots.some((l) => l.id === S.lotId)) S.lotId = lots.length ? lots.slice().sort((a, b) => (a.date < b.date ? 1 : -1))[0].id : '';
        const syms = [...new Set(lots.map((l) => l.sym))].sort();
        if (!syms.includes(S.sym)) S.sym = (lots.find((l) => l.id === S.lotId) || lots[0] || {}).sym || '';
        if (!S.day || S.day > t) S.day = t;
        if (!S.to || S.to > t) S.to = t;
        if (!S.from || S.from > S.to) S.from = lots.length ? lots.reduce((a, l) => (l.date < a ? l.date : a), lots[0].date) : S.to;
      }

      // ---------- loading ----------
      async function load(quiet) {
        const my = ++seq;
        try {
          info = await hs.call('mkBuys');
          if (info.needsKey && !info.hasKey) { rep = null; draw(); api.say('Set up prices first (WATCHLIST or Settings > MARKETS)', true); return; }
          if (!info.lots.length) { rep = null; draw(); api.say(''); return; }
          fixSelection(); save();
          if (!quiet) api.say('Working it out…');
          const r = await hs.call('mkBuyReport', viewObj());
          if (my !== seq) return;
          rep = r; api.say('');
        } catch (e) { if (my !== seq) return; rep = null; api.say(clean(e), true); }
        draw();
      }

      // ---------- drawing ----------
      function drawViews() {
        q('.mkb-views').innerHTML = VIEWS.map(([k, l]) => `<button role="tab" class="${S.view === k ? 'on' : ''}" data-v="${k}">${l}</button>`).join('');
      }
      function drawPick() {
        const el = q('.mkb-pick'), lots = info ? info.lots : [];
        if (!lots.length) { el.innerHTML = ''; return; }
        const t = today();
        if (S.view === 'lot') el.innerHTML = `<label>Purchase <select data-f="lotId">${lots.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).map((l) => `<option value="${esc(l.id)}" ${l.id === S.lotId ? 'selected' : ''}>${esc(lotName(l))}</option>`).join('')}</select></label>`;
        else if (S.view === 'company') el.innerHTML = `<label>Company <select data-f="sym">${[...new Set(lots.map((l) => l.sym))].sort().map((s) => `<option ${s === S.sym ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>`;
        else if (S.view === 'day') el.innerHTML = `<label>Day <input type="date" data-f="day" max="${esc(t)}" value="${esc(S.day)}"></label>
          <div class="mkb-modes"><label><input type="radio" name="mkb-mode" data-f="mode" value="since" ${S.mode === 'since' ? 'checked' : ''}> What I bought that day has made since</label>
          <label><input type="radio" name="mkb-mode" data-f="mode" value="moved" ${S.mode === 'moved' ? 'checked' : ''}> What everything I held made on that day</label></div>`;
        else if (S.view === 'range') el.innerHTML = `<label>From <input type="date" data-f="from" max="${esc(t)}" value="${esc(S.from)}"></label><label>to <input type="date" data-f="to" max="${esc(t)}" value="${esc(S.to)}"></label><span class="dim tiny">Purchases made between these dates, and what they have made since.</span>`;
        else el.innerHTML = '<span class="dim tiny">Every purchase you have recorded.</span>';
      }
      function heroLabel() {
        if (rep.view === 'DAY') return rep.mode === 'moved' ? `What everything you held made on ${nice(rep.day)}` : `What you bought on ${nice(rep.day)} has made since`;
        if (rep.view === 'THIS PURCHASE') return 'This purchase has made';
        if (rep.view === 'COMPANY') return `Everything you bought of ${esc(S.sym)} has made`;
        if (rep.view === 'DATE RANGE') return `Bought ${nice(rep.from)} to ${nice(rep.to)}: made since`;
        return 'Everything you bought has made';
      }
      function drawHero() {
        const el = q('.mkb-hero');
        if (!rep) { el.hidden = true; return; }
        el.hidden = false;
        const moved = rep.mode === 'moved';
        const blocks = rep.groups.map((g) => {
          let work = '';
          if (moved) work = `<div><i>Value at the start of that day</i><b>${esc(money(g.base, g.cur))}</b></div><div><i>Holdings counted</i><b>${g.purchases}</b></div>`;
          else {
            work = `<div><i>You paid</i><b>${esc(money(g.paid, g.cur))}</b></div><div><i>Worth now</i><b>${esc(money(g.worth, g.cur))}</b></div>`
              + (g.sold ? `<div><i>Money from sales</i><b>${esc(money(g.sold, g.cur))}</b></div>` : '')
              + `<div><i>Shares you hold</i><b>${esc(qty(g.shares))}</b></div>`
              + (g.sym && g.buyPrice != null ? `<div class="wide"><i>Price then → price now</i><b>${esc(price(g.buyPrice, g.cur))} → ${g.nowPrice != null ? esc(price(g.nowPrice, g.cur)) : '—'}</b><span class="dim tiny">${priceLine(g)}</span></div>` : '');
          }
          return `<div class="mkb-group"><div class="mkb-big ${cls(g.gain)}" data-k="big">${esc(smoney(g.gain, g.cur))}<small>${esc(spct(g.pct))}</small></div>
            ${rep.groups.length > 1 ? `<div class="mkb-cur">${esc(g.cur || 'USD')}</div>` : ''}<div class="mkb-work">${work}</div></div>`;
        }).join('');
        const none = !rep.groups.length ? `<div class="mkb-big dim">${rep.rows.length || rep.notCounted ? 'Not worked out yet' : 'Nothing to show'}</div>` : '';
        const notes = [...rep.notes, ...(rep.sourceNotes || [])].map((n) => `<li>${esc(n)}</li>`).join('');
        el.innerHTML = `<div class="mkb-label">${heroLabel()}</div>${blocks}${none}
          ${rep.notCounted ? `<div class="mkb-nc" data-k="notcounted">${esc(rep.notCounted.text)}<ul>${rep.notCounted.items.map((i) => `<li>${esc(i.sym)} ${esc(nice(i.date))}: ${esc(i.text)}</li>`).join('')}</ul></div>` : ''}
          ${notes ? `<ul class="mkb-notes">${notes}</ul>` : ''}
          <div class="mkb-div">${esc(rep.dividends)} Tracking only, not advice.</div>`;
      }
      function lotById(id) { return info.lots.find((l) => l.id === id); }
      function amountText(r) {
        const l = lotById(r.id); if (!l) return '';
        return l.dollars != null && l.shares != null ? `${money(l.dollars, r.cur)} for ${qty(l.shares)} shares` : l.dollars != null ? money(l.dollars, r.cur) : `${qty(l.shares)} shares`;
      }
      function drawRows() {
        const el = q('.mkb-rows');
        if (!rep) { el.innerHTML = ''; return; }
        if (!rep.rows.length) { el.innerHTML = ''; return; }
        const moved = rep.mode === 'moved';
        el.innerHTML = rep.rows.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).map((r) => {
          const l = lotById(r.id); if (!l) return '';
          const g = moved ? r.dayGain : r.gain, p = moved ? r.dayPct : r.pct;
          const right = r.status === 'ok' || moved ? `<span class="mkb-g ${cls(g)}">${esc(smoney(g, r.cur))} <small>${esc(spct(p))}</small></span>` : `<span class="mkb-g dim" title="${esc(r.missing ? r.missing.text : '')}">not counted: ${esc(r.missing ? r.missing.short : '')}</span>`;
          const bits = [];
          if (r.buyDayUsed && r.buyDayUsed !== r.date && r.notes[0]) bits.push(r.notes[0]);
          else if (r.notes[0] && !r.sells.some((s) => s.note === r.notes[0])) bits.push(r.notes[0]);
          if (r.flags.length) bits.push(r.flags.join(', '));
          if (r.splitsApplied && r.splitsApplied.length) bits.push(`Split${r.splitsApplied.length > 1 ? 's' : ''} since: ${r.splitsApplied.map((s) => nice(s.date)).join(', ')}`);
          if (r.status !== 'ok' && r.missing) bits.push(r.missing.text);
          if (l.note) bits.push('Note: ' + l.note);
          if (l.fee) bits.push('Fee ' + money(l.fee, r.cur));
          const sells = l.sells.map((s) => `<div class="mkb-sell"><span>Sold ${esc(qty(s.shares))} on ${esc(nice(s.date))}${s.price != null ? ' at ' + esc(price(s.price, r.cur)) : ' (that day\'s close)'}</span><button class="mkb-x" data-act="sellDel" data-id="${esc(l.id)}" data-sid="${esc(s.id)}" title="Remove this sale">REMOVE</button></div>`).join('');
          const sure = arm === l.id;
          return `<div class="mkb-row ${S.view === 'lot' && S.lotId === l.id ? 'cur' : ''}" data-id="${esc(l.id)}">
            <div class="mkb-main"><span class="mkb-d">${esc(nice(l.date))}</span><b class="mkb-s">${esc(l.sym)}</b><span class="mkb-n">${esc(l.name)}</span><span class="mkb-a">${esc(amountText(r))}</span>${right}</div>
            ${bits.length ? `<div class="mkb-bits">${bits.map((b) => `<span>${esc(b)}</span>`).join('')}</div>` : ''}${sells}
            <div class="mkb-acts"><button class="chip mini" data-act="open" data-id="${esc(l.id)}">SHOW ONLY THIS</button><button class="chip mini" data-act="sell" data-id="${esc(l.id)}">ADD A SALE</button><button class="chip mini" data-act="edit" data-id="${esc(l.id)}">EDIT</button><button class="chip mini mkb-del ${sure ? 'sure' : ''}" data-act="del" data-id="${esc(l.id)}">${sure ? 'PRESS AGAIN TO DELETE' : 'DELETE'}</button></div>
            ${sellFor === l.id ? sellFormHtml(l) : ''}
          </div>`;
        }).join('');
      }
      function sellFormHtml(l) {
        return `<form class="mkb-sellform" data-lot="${esc(l.id)}"><b>Add a sale</b>
          <label>Date <input name="date" type="date" min="${esc(l.date)}" max="${esc(today())}" value="${esc(today())}" required></label>
          <label>Shares sold <input name="shares" type="number" step="any" min="0" required></label>
          <label>Price per share <input name="price" type="number" step="any" min="0" placeholder="optional"></label>
          <button class="act" type="submit">SAVE SALE</button><button class="chip mini" type="button" data-act="sellCancel">CANCEL</button><span class="mkb-err" role="alert"></span>
          <span class="dim tiny">Leave the price empty to use that day's closing price. Shares as they were on that day.</span></form>`;
      }
      function formHtml() {
        const f = form, l = f.lot || {}, dollarsMode = f.mode === '$';
        const v = (x) => (x == null ? '' : x);
        return `<form class="mkb-form" autocomplete="off"><b>${l.id ? 'Edit this purchase' : 'Add a purchase'}</b>
          <div class="mkb-f1"><label>Company or ticker<span class="mkm-add mkb-co"><input name="sym" value="${esc(v(l.sym))}" maxlength="40" placeholder="NVDA, or a name to search" spellcheck="false" required><span class="mkm-sug" hidden></span></span></label>
            <label>Date bought <input name="date" type="date" max="${esc(today())}" value="${esc(v(l.date))}" required></label></div>
          <div class="mkb-f1"><label>How much<span class="mkb-amt"><span class="mkb-seg"><button type="button" data-m="$" class="${dollarsMode ? 'on' : ''}" title="I know how many dollars I spent">$</button><button type="button" data-m="shares" class="${dollarsMode ? '' : 'on'}" title="I know how many shares I got">SHARES</button></span>
            <input name="amount" type="number" step="any" min="0" value="${esc(v(dollarsMode ? l.dollars : l.shares))}" required></span></label></div>
          <details class="mkb-more" ${f.more ? 'open' : ''}><summary>MORE</summary>
            <div class="mkb-f1"><label>Price I paid per share <input name="price" type="number" step="any" min="0" value="${esc(v(l.price))}" placeholder="optional: as it was on that day"></label>
              <label>${dollarsMode ? 'Shares I got' : 'Total I paid'} <input name="other" type="number" step="any" min="0" value="${esc(v(dollarsMode ? l.shares : l.dollars))}" placeholder="optional"></label>
              <label>Fee <input name="fee" type="number" step="any" min="0" value="${esc(v(l.fee))}" placeholder="optional"></label></div>
            <label>Note <input name="note" maxlength="200" value="${esc(v(l.note))}" placeholder="optional"></label>
            <span class="dim tiny">If you leave the price empty, that day's closing price is used. On a weekend or holiday, the next trading day's close is used and it tells you so. Amounts are in the currency the price is quoted in.</span></details>
          <div class="mkb-fa"><button class="act" type="submit">SAVE</button><button class="chip mini" type="button" data-act="formCancel">CANCEL</button><span class="mkb-err" role="alert"></span></div></form>`;
      }
      function drawForm() {
        const fb = q('.mkb-formbox');
        fb.hidden = !form; if (!form) { fb.innerHTML = ''; return; }
        fb.innerHTML = formHtml();
      }
      function draw() {
        drawViews(); drawPick();
        const empty = !!info && !info.lots.length && !(info.needsKey && !info.hasKey);
        q('.mkb-empty').hidden = !(empty && !form); q('.mkb-pick').hidden = empty; q('.mkb-views').hidden = empty;
        q('.mkb-add').hidden = !!form;
        drawHero(); drawRows();
        q('.mkb-foot').textContent = info && info.lots.length ? `Prices from ${info.source}${info.history ? '' : '. This price service gives no past prices, so a price you paid must be typed in'}. Can be delayed up to 15 minutes. Dividends are not included. Not investment advice.` : '';
        if (info && info.readOnly) api.say(info.readOnly, true);
      }

      // ---------- form + actions ----------
      const openForm = (lot) => {
        form = { lot: lot ? { ...lot } : {}, mode: lot && lot.dollars == null && lot.shares != null ? 'shares' : '$', more: !!(lot && (lot.price != null || lot.fee != null || lot.note || (lot.dollars != null && lot.shares != null))) };
        if (!lot) form.lot.date = today();
        drawForm(); draw(); const i = q('.mkb-form input[name=sym]'); if (i) { i.focus(); q('.mkb-formbox').scrollIntoView({ block: 'nearest' }); }
      };
      const closeForm = () => { form = null; drawForm(); draw(); };
      const err = (root, m) => { const e = root.querySelector('.mkb-err'); if (e) e.textContent = m || ''; };

      async function saveForm(f) {
        const fd = new FormData(f), dollarsMode = form.mode === '$', amt = fd.get('amount'), other = fd.get('other');
        const lot = { id: form.lot.id, sym: fd.get('sym'), name: form.lot.name || '', date: fd.get('date'), price: fd.get('price'), fee: fd.get('fee'), note: fd.get('note'),
          dollars: dollarsMode ? amt : other, shares: dollarsMode ? other : amt };
        if (String(lot.sym).toUpperCase() !== String(form.lot.sym || '').toUpperCase() && form.pickedName) lot.name = form.pickedName; else if (!form.lot.id && form.pickedName) lot.name = form.pickedName;
        try { const saved = await hs.call('mkBuySet', lot); form = null; S.lotId = saved.id; S.sym = saved.sym; drawForm(); await load(); }
        catch (e) { err(f, clean(e)); }
      }

      // reuse the ticker search suggestions of the watchlist
      let sugT = null;
      pane.addEventListener('input', (e) => {
        const inp = e.target.closest('.mkb-co input[name=sym]'); if (!inp) return;
        const sug = inp.parentNode.querySelector('.mkm-sug'); clearTimeout(sugT); const v = inp.value.trim();
        if (form) form.pickedName = '';
        if (v.length < 2) { sug.hidden = true; return; }
        sugT = setTimeout(async () => {
          let r = []; try { r = await hs.call('mkSearch', v); } catch {}
          if (inp.value.trim() !== v) return;
          sug.innerHTML = r.map((x) => `<button type="button" data-s="${esc(x.s)}" data-n="${esc(x.name)}"><b>${esc(x.s)}</b> ${esc(x.name)} <i>${esc(x.type)} ${esc(x.exch)}</i></button>`).join(''); sug.hidden = !r.length;
        }, 300);
      });

      pane.addEventListener('change', (e) => {
        const f = e.target.dataset && e.target.dataset.f; if (!f) return;
        S[f] = e.target.value; if (f === 'lotId') { const l = lotById(S.lotId); if (l) S.sym = l.sym; }
        save(); load();
      });
      pane.addEventListener('submit', (e) => {
        e.preventDefault();
        if (e.target.classList.contains('mkb-form')) saveForm(e.target);
        else if (e.target.classList.contains('mkb-sellform')) {
          const f = e.target, fd = new FormData(f);
          hs.call('mkBuySell', f.dataset.lot, { date: fd.get('date'), shares: fd.get('shares'), price: fd.get('price') })
            .then(() => { sellFor = null; return load(); }).catch((x) => err(f, clean(x)));
        }
      });
      pane.addEventListener('click', async (e) => {
        const t = e.target;
        const v = t.closest('.mkb-views button[data-v]'); if (v) { S.view = v.dataset.v; save(); draw(); load(); return; }
        if (t.closest('.mkb-add') || t.closest('.mkb-first')) { openForm(null); return; }
        const sg = t.closest('.mkm-sug button[data-s]');
        if (sg) { const inp = sg.closest('.mkb-co').querySelector('input'); inp.value = sg.dataset.s; if (form) form.pickedName = sg.dataset.n; sg.parentNode.hidden = true; return; }
        const m = t.closest('.mkb-seg button[data-m]');
        if (m) { // keep what was typed while the switch flips
          const f = q('.mkb-form'), fd = new FormData(f), lot = form.lot;
          const keep = { sym: fd.get('sym'), date: fd.get('date'), price: fd.get('price'), fee: fd.get('fee'), note: fd.get('note'), name: lot.name, id: lot.id };
          form.lot = keep; form.mode = m.dataset.m; form.more = f.querySelector('details').open; drawForm(); return;
        }
        const a = t.closest('[data-act]'); if (!a) return;
        const id = a.dataset.id, act = a.dataset.act;
        try {
          if (act === 'formCancel') closeForm();
          else if (act === 'sellCancel') { sellFor = null; draw(); }
          else if (act === 'edit') openForm(lotById(id));
          else if (act === 'sell') { sellFor = sellFor === id ? null : id; draw(); }
          else if (act === 'open') { S.view = 'lot'; S.lotId = id; const l = lotById(id); if (l) S.sym = l.sym; save(); draw(); load(); }
          else if (act === 'sellDel') { await hs.call('mkBuySellDel', id, a.dataset.sid); await load(true); }
          else if (act === 'del') {
            if (arm !== id) { arm = id; clearTimeout(armT); armT = setTimeout(() => { arm = null; draw(); }, 4000); draw(); return; }
            clearTimeout(armT); arm = null; await hs.call('mkBuyDel', id); await load();
          }
        } catch (x) { api.say(clean(x), true); }
      });
      document.addEventListener('click', (e) => { if (!e.target.closest('.mkb-co')) pane.querySelectorAll('.mkb-co .mkm-sug').forEach((s) => { s.hidden = true; }); });

      // prices move while the tab is open: refresh once a minute, but only while this sub-tab is on screen
      const tick = () => { if (shown && api.visible() && !document.hidden && info && info.lots.length && !form && !sellFor) load(true); };
      timer = setInterval(tick, 60e3);
      hs.on('mk-buys-changed', () => { if (shown && api.visible() && !form) load(true); });
      this.onShow = () => { shown = true; load(); };
      this.onHide = () => { shown = false; };
      window.hsMarketsBuysTest = { state: () => ({ S, info, rep }), reload: () => load() };
    },
  });
})();
