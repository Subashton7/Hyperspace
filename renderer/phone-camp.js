// CAMP on the phone (the laptop's CAMP add-on): who is arriving, who is here, what goes on the truck, what people asked for.
// READ ONLY this round. Live (every 15 s) only while this page shows (phone-native.js); with the laptop off it keeps the last copy
// with its time. The laptop sends only what is drawn here (src/phone-camp.js): no phone numbers, no emails, no camper notes.
// The tab only appears when the laptop has the CAMP add-on (otherwise "no such call" hides it).
(() => {
  const N = window.PhoneNative, UI = window.PhoneUI;
  if (!N || !UI) return;
  const { esc, store } = N;
  const st = document.createElement('style');
  st.textContent = `.cp-chips::-webkit-scrollbar{display:none}.cp-chips{scrollbar-width:none;display:flex;gap:6px;overflow-x:auto;margin:0 0 10px;padding-bottom:2px}.cp-chip{flex:0 0 auto;min-height:44px;padding:0 12px;border:1px solid var(--edge);color:var(--g-mid);font:500 11px var(--display);letter-spacing:1.5px;max-width:70vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cp-chip.on{border-color:var(--g);color:var(--g-hot);background:rgba(0,255,110,.12)}.cp-sub{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:6px;margin:12px 0 8px}.cp-sub .cp-chip{max-width:none;padding:0 2px;text-align:center;letter-spacing:1px}
.cp-row{padding:10px 0;border-bottom:1px solid rgba(0,255,110,.1)}.cp-r1{display:flex;justify-content:space-between;gap:10px;font-size:14px;color:#eafff0}.cp-r1 span{min-width:0;overflow-wrap:anywhere}.cp-r1 b{font-weight:400;color:var(--g-hot);white-space:nowrap}
.cp-row small{display:block;margin-top:3px;font-size:11px;line-height:1.4;color:var(--g-mid);overflow-wrap:anywhere}.cp-tag{display:inline-block;margin:3px 4px 0 0;padding:1px 6px;border:1px solid var(--edge);font-size:10px;color:var(--g-mid)}
.cp-urg{border-left:3px solid var(--red);padding-left:8px}.cp-done{opacity:.55}.cp-late{color:var(--amber)}.cp-load{display:grid;grid-template-columns:1fr repeat(3,56px);gap:4px 6px;align-items:center;font-size:12px;padding:6px 0;border-bottom:1px solid rgba(0,255,110,.1)}
.cp-load b{font-weight:400;text-align:right;color:var(--g-hot)}.cp-load.hd{font:500 8px var(--display);letter-spacing:0;color:var(--g-dim)}.cp-load span{overflow-wrap:anywhere}.cp-load i{font-style:normal;text-align:right;color:var(--g-mid)}`;
  document.head.appendChild(st);
  const KEY = 'hs-m-camp-ui';
  const ui = Object.assign({ sel: '', sub: 'wait' }, store.get(KEY, {}));
  const save = () => store.set(KEY, ui);
  const day = (s) => { const d = new Date(String(s).length === 10 ? s + 'T12:00' : s); return isNaN(d) ? '' : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
  const when = (s) => { const d = new Date(s); return isNaN(d) ? esc(s || '') : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  const eta = (s) => (s ? when(s) : 'no time given');
  const tile = (t, big, sub, cls = '') => `<div class="nt-tile ${cls}"><div class="h">${esc(t)}</div><div class="big">${big}</div><div class="sub nt-wrap">${esc(sub)}</div></div>`;
  const tags = (c) => (c.tags.length ? c.tags.map((x) => `<span class="cp-tag">${esc(x)}</span>`).join('') : '');
  const person = (c, now) => {
    const late = c.st === 'wait' && c.eta && +new Date(c.eta) + 90 * 60000 < now;
    return `<div class="cp-row"><div class="cp-r1"><span>${esc(c.n || 'Order ' + c.o)}${c.party > 1 ? ` · ${c.party} people` : ''}</span><b>${c.st === 'in' ? '✓ HERE' : c.st === 'out' ? 'LEFT' : c.st === 'x' ? 'CANCELLED' : ''}</b></div>
      <small>${c.o ? `Order ${esc(c.o)} · ` : ''}${c.st === 'wait' ? `<span class="${late ? 'cp-late' : ''}">${late ? 'LATE · ' : ''}arriving ${eta(c.eta)}</span>` : c.at ? `arrived ${when(c.at)}` : ''}${c.spot ? ` · spot: ${esc(c.spot)}` : c.st === 'wait' || c.st === 'in' ? ' · no spot yet' : ''}</small>
      ${c.pkg ? `<small>${esc(c.pkg)}</small>` : ''}${tags(c)}</div>`;
  };
  const byEta = (a, b) => (a.eta || '9').localeCompare(b.eta || '9') || a.n.localeCompare(b.n);

  addEventListener('hs-up', (e) => { const c = N.get('camp'); if (c && !e.detail && c.state.data && c.state.live) { c.state.live = false; c.draw(); } }); // the laptop just went: say AS OF now
  const ctl = N.page({
    id: 'camp', icon: '⛺', label: 'CAMP', group: 'WORK', call: 'phoneCamp', every: 15000, args: () => [ui.sel || ''],
    render: (d, c) => {
      if (!d.event) return '<div class="card"><div class="h">NO CAMP EVENT YET</div><div class="sub nt-wrap">Make an event in CAMP on the laptop. It shows up here by itself.</div></div>';
      const T = d.tally, now = Date.now();
      const chips = d.events.length > 1 ? `<div class="cp-chips">${d.events.map((e) => `<button class="cp-chip ${e.id === d.sel ? 'on' : ''}" data-ev="${esc(e.id)}">${esc(e.name)}</button>`).join('')}</div>` : '';
      const dates = d.event.start ? `${day(d.event.start)}${d.event.end ? ' – ' + day(d.event.end) : ''}` : '';
      const head = `<div class="card"><div class="h">${esc(d.event.name)}</div><div class="sub nt-wrap">${esc([d.event.festival, dates, d.event.on ? 'on site' : 'planning'].filter(Boolean).join(' · '))}</div></div>
        <div class="nt-tiles" style="margin-top:10px">${tile('HERE', `${T.checkedIn}/${T.orders}`, `${T.people} people booked`, '')}${tile('STILL COMING', T.waiting, T.waiting ? 'not checked in yet' : 'everyone is in', '')}
        ${tile('NEED A SPOT', T.needsSpot, T.needsSpot ? 'no spot on the map' : 'all placed', T.needsSpot ? 'warm' : '')}${tile('REQUESTS', T.requestsOpen, T.urgentOpen ? `${T.urgentOpen} urgent` : 'open', T.urgentOpen ? 'hot' : T.requestsOpen ? 'warm' : '')}</div>`;
      const sub = (id, label) => `<button class="cp-chip ${ui.sub === id ? 'on' : ''}" data-sub="${id}">${label}</button>`;
      const subs = `<div class="cp-sub">${sub('wait', `COMING ${T.waiting}`)}${sub('in', `HERE ${T.checkedIn}`)}${sub('load', 'LOAD')}${sub('req', `ASKS ${T.requestsOpen}`)}</div>`;
      let body = '';
      if (ui.sub === 'wait') {
        const l = d.campers.filter((x) => x.st === 'wait').sort(byEta);
        body = (l.length ? l.map((x) => person(x, now)).join('') : '<div class="hint">Nobody is still to come.</div>');
        const fl = d.flags;
        if (fl.length) body += `<div class="h nt-h">NEEDS A LOOK <em>${fl.length}</em></div>${fl.map((f) => `<div class="cp-row"><small class="${f.k === 'late' ? 'cp-late' : ''}">${esc(f.text)}</small></div>`).join('')}`;
      } else if (ui.sub === 'in') {
        const l = d.campers.filter((x) => x.st === 'in' || x.st === 'out').sort((a, b) => String(b.at).localeCompare(String(a.at)));
        body = l.length ? l.map((x) => person(x, now)).join('') : '<div class="hint">Nobody has checked in yet.</div>';
        if (T.cancelled) body += `<div class="hint">${T.cancelled} cancelled order${T.cancelled === 1 ? '' : 's'} are not listed.</div>`;
      } else if (ui.sub === 'load') {
        body = d.load.length ? `<div class="cp-load hd"><span>ITEM</span><i>NEED</i><i>PACKED</i><i>LOADED</i></div>${d.load.map((r) => `<div class="cp-load"><span>${esc(r.label)}</span><b>${r.need}</b><b>${r.packed}</b><b>${r.loaded}</b></div>`).join('')}<div class="hint">Counts are set on the laptop. Tents, canopies and the rest come from the camp plan.</div>` : '<div class="hint">The load list fills in from the camp plan (the tents, tables and other pieces on the map).</div>';
      } else {
        body = d.requests.length ? d.requests.map((r) => `<div class="cp-row ${r.urgent && r.open ? 'cp-urg' : ''} ${r.open ? '' : 'cp-done'}"><div class="cp-r1"><span>${esc(r.text)}</span><b>${r.open ? (r.urgent ? 'URGENT' : 'OPEN') : '✓ DONE'}</b></div><small>${esc(r.kind)}${r.who ? ' · ' + esc(r.who) : ''}${r.spot ? ' · ' + esc(r.spot) : ''} · ${when(r.at)}</small></div>`).join('') : '<div class="hint">No requests or problems logged.</div>';
      }
      return `${chips}${head}${subs}${body}${d.more ? '<div class="hint">The list is long: only the first part is shown here.</div>' : ''}<div class="hint">VIEW ONLY. Check-in and changes are made on the laptop.</div>`;
    },
    click: (e) => {
      const ev = e.target.closest('[data-ev]'), sb = e.target.closest('[data-sub]');
      if (ev) { ui.sel = ev.dataset.ev; save(); ctl.draw(true); ctl.load().then(() => { if (ui.sel && ctl.state.data && ctl.state.data.sel !== ui.sel) ctl.load(); }); } // (a poll under way may answer for the old event: ask again once)
      else if (sb) { ui.sub = sb.dataset.sub; save(); ctl.draw(true); }
    },
  });
})();
