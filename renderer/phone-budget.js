// BUDGET on the phone (with the optional budget add-on on the laptop). The laptop does the money math and sends a
// snapshot; the phone keeps the last one, so the screen works with the laptop away. Changes wait on the phone and are
// sent in order when it is back. Both keys start with "hs-m-budget" (FORGET on the laptop wipes hs-m- keys).
// The tab only exists once the laptop has answered with a budget, or a copy is already here.
// Four parts: 1 MONTHLY BUDGET (the monthly amount in the middle, tap it to change; monthly categories), 2 SPENT,
// 3 WISH LIST (the year's total and its categories, laid out like the old notes budget block), 4 THE YEAR (both
// together). Every category and amount can be added or changed from here. A date or an amount is only shown when the
// budget really has one.
(() => {
  const UI = window.PhoneUI;
  if (!UI?.addTab || !window.hs) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };
  const KEY = 'hs-m-budget', QKEY = 'hs-m-budget-q';
  const toast = (m, bad) => UI.toast(m, bad);

  const num = (v) => Number(v) || 0;
  const cents = (v) => Math.round(num(v) * 100) / 100;
  const money = (v) => {
    const n = cents(v), a = Math.abs(n);
    return `${n < 0 ? '-' : ''}$${a.toLocaleString('en-US', { minimumFractionDigits: a % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  };
  // the phone's local date
  const dayOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dateOf = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
  const monthName = (m) => dateOf(m).toLocaleDateString('en-US', { month: 'long' });
  const shortDay = (s) => (s === dayOf() ? 'Today' : dateOf(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
  const newId = () => `p${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join('')}`;
  // a typed amount: "$1,250", "1250.50", "12,5" (comma as the decimal point). null = not an amount
  const typedAmount = (raw) => {
    let t = String(raw || '').replace(/[$\s]/g, '');
    t = /^\d*,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, '');
    if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    const v = cents(t);
    return v > 1e9 ? null : v;
  };

  // ---------------- what the phone keeps ----------------
  const good = (s) => !!s && typeof s.month === 'string' && Array.isArray(s.upcoming) && Array.isArray(s.paid) && Array.isArray(s.recent);
  let base = store.get(KEY, null);
  if (!base || !good(base.s)) base = null;
  let Q = store.get(QKEY, []);
  if (!Array.isArray(Q)) Q = [];
  // edit = the one small form open right now: { k: what it changes, id: which one }
  let wipes = 0, problem = '', sure = '', sureT = 0, here = false, added = false, kindsDrawn = '', areasDrawn = '', addDay = '', pickedDay = '', lastQuick = 0, edit = null, later = false;

  const saveQ = () => { if (!store.set(QKEY, Q)) toast('THE PHONE IS OUT OF ROOM', true); };
  function setBase(s) {
    if (!good(s)) throw new Error('the laptop sent something unreadable');
    base = { at: Date.now(), s };
    store.set(KEY, base);
    addTab();
  }

  // the laptop's last copy with every waiting change done to it, where that is simple to work out
  function view() {
    const s = JSON.parse(JSON.stringify(base.s)), today = dayOf();
    const weekFrom = dayOf(new Date(Date.now() - 6 * 864e5));
    s.wishes = s.wishes || [];
    s.soon = s.soon || [];
    s.quick = s.quick || [];
    s.areas = Array.isArray(s.areas) ? s.areas : [];
    // (a copy saved by an older version has no categories yet: empty until the laptop answers)
    s.monthCats = Array.isArray(s.monthCats) ? s.monthCats : [];
    s.wish = s.wish && Array.isArray(s.wish.cats) ? s.wish : { total: s.yearTotal ?? null, assigned: 0, planned: 0, spent: 0, unassigned: null, left: null, cats: [] };
    s.year = s.year && Array.isArray(s.year.months) ? s.year : null;
    if (s.perMonth === undefined) s.perMonth = s.basis === 'month' ? s.limit : null;
    if (s.today !== today) { s.todayMisc = 0; if (today.slice(0, 7) === s.month) s.day = Number(today.slice(8)); }
    const side = (row, v) => { const k = row.side === 'want' ? 'wants' : 'bills'; s[k] = cents(num(s[k]) + v); };
    const shift = (spent, coming) => {
      s.spent = cents(num(s.spent) + spent); s.coming = cents(num(s.coming) + coming);
      if (s.left != null) s.left = cents(s.left - spent - coming);
    };
    const count = (e, sign) => {
      if (e.date.slice(0, 7) === s.month) { shift(sign * num(e.amount), 0); s.logged = Math.max(0, cents(num(s.logged) + sign * num(e.amount))); }
      if (e.date === today) s.todayMisc = Math.max(0, cents(num(s.todayMisc) + sign * num(e.amount)));
      if (e.date >= weekFrom) s.weekMisc = Math.max(0, cents(num(s.weekMisc) + sign * num(e.amount)));
      const a = e.area && s.areas.find((x) => x.id === e.area);
      if (a) { a.spent = cents(num(a.spent) + sign * num(e.amount)); a.left = cents(num(a.left) - sign * num(e.amount)); a.over = a.spent > num(a.planned) + 0.004; }
    };
    const take = (list, id) => { const i = list.findIndex((x) => x.id === id); return i < 0 ? null : list.splice(i, 1)[0]; };
    const W = s.wish;
    const wishSums = () => {
      const tops = W.cats.filter((c) => !c.depth);
      W.assigned = cents(tops.reduce((t, c) => t + Math.max(c.cap != null ? num(c.cap) : 0, num(c.assigned)), 0));
      W.spent = cents(tops.reduce((t, c) => t + num(c.spent), 0));
      W.unassigned = W.total == null ? null : cents(W.total - W.assigned);
      W.left = W.total == null ? null : cents(W.total - W.spent);
      W.over = W.total != null && W.assigned > W.total + 0.004;
    };
    const anyCat = (id) => W.cats.find((c) => c.id === id) || s.monthCats.find((c) => c.id === id);
    // a change to an item inside a category also moves the category and the ones above it
    const upward = (catId, f) => { for (let c = W.cats.find((x) => x.id === catId), n = 0; c && n < 50; c = W.cats.find((x) => x.id === c.parent), n++) f(c); };
    const wishItem = (id) => { for (const c of W.cats) { const i = c.items.find((x) => x.id === id); if (i) return [c, i]; } return [null, null]; };
    const waiting = new Set();
    for (const { op } of Q) {
      if (op.op === 'spend.add') {
        waiting.add(op.spend.id);
        if (s.recent.some((x) => x.id === op.spend.id)) continue; // (it arrived, only the answer got lost)
        s.recent.unshift({ ...op.spend });
        count(op.spend, 1);
        continue;
      }
      waiting.add(op.id);
      if (op.op === 'spend.del') { const e = take(s.recent, op.id); if (e) count(e, -1); } else if (op.op === 'buy' || (op.op === 'occ' && op.paid)) {
        const r = take(s.upcoming, op.id); if (r) { s.paid.push(r); shift(num(r.price), -num(r.price)); }
        const [c, i] = wishItem(op.id);
        if (i && !i.bought) { i.bought = true; upward(c.id, (x) => { x.spent = cents(num(x.spent) + num(i.price)); }); wishSums(); }
      } else if (op.op === 'unbuy' || (op.op === 'occ' && op.paid === false)) {
        const r = take(s.paid, op.id); if (r) { s.upcoming.push(r); shift(-num(r.price), num(r.price)); }
        const [c, i] = wishItem(op.id);
        if (i && i.bought) { i.bought = false; upward(c.id, (x) => { x.spent = cents(num(x.spent) - num(i.price)); }); wishSums(); }
      } else if (op.op === 'plan.set') {
        const v = num(op.amount);
        if (op.what === 'month') { s.perMonth = v; s.limit = v; s.basis = 'month'; s.left = cents(v - num(s.spent) - num(s.coming)); }
        else { W.total = v; s.yearTotal = v; wishSums(); }
      } else if (op.op === 'plan.add') {
        const r = { id: op.id, name: op.name, price: num(op.price), monthly: false, cat: '', side: 'budget', tags: { want: op.date }, date: op.date };
        if (op.date.slice(0, 7) === s.month) { s.upcoming.push(r); shift(0, r.price); side(r, r.price); }
        s.soon.push({ date: op.date, name: op.name, price: r.price, side: 'budget' });
      } else if (op.op === 'schedule' && op.month === s.month) {
        const w = take(s.wishes, op.id);
        if (w) { s.upcoming.push({ id: w.id, name: w.name, price: w.price, monthly: false, cat: '', side: w.side, tags: w.tags || {}, date: null }); shift(0, num(w.price)); side(w, num(w.price)); }
      } else if (op.op === 'cat.add') {
        const list = op.side === 'month' ? s.monthCats : W.cats;
        if (list.some((c) => c.id === op.id)) continue;
        const parent = list.find((c) => c.id === op.parent);
        const c = { id: op.id, parent: parent ? parent.id : null, depth: parent ? num(parent.depth) + 1 : 0, name: op.name, cap: op.cap ?? null, planned: 0, spent: 0, assigned: 0, used: 0, free: op.cap ?? null, over: false, items: [] };
        if (parent) { let at = list.indexOf(parent) + 1; while (at < list.length && num(list[at].depth) > num(parent.depth)) at++; list.splice(at, 0, c); } else list.push(c);
        if (op.side !== 'month') wishSums();
      } else if (op.op === 'cat.set') {
        const c = anyCat(op.id);
        if (c) { if (op.name) c.name = op.name; if (op.cap !== undefined) c.cap = op.cap === '' ? null : num(op.cap); wishSums(); }
      } else if (op.op === 'cat.del') {
        for (const list of [W.cats, s.monthCats]) { const i = list.findIndex((c) => c.id === op.id); if (i >= 0) { const d = num(list[i].depth); let n = 1; while (i + n < list.length && num(list[i + n].depth) > d) n++; list.splice(i, n); } }
        wishSums();
      } else if (op.op === 'item.add') {
        const c = anyCat(op.cat);
        if (c && !c.items.some((i) => i.id === op.id)) {
          c.items.push({ id: op.id, name: op.name, price: num(op.price), bought: false, monthly: !!op.monthly });
          if (W.cats.includes(c)) { upward(c.id, (x) => { x.planned = cents(num(x.planned) + num(op.price)); x.assigned = cents(num(x.assigned) + num(op.price)); }); wishSums(); }
        }
      } else if (op.op === 'item.price' || op.op === 'item.del') {
        for (const c of [...W.cats, ...s.monthCats]) {
          const i = c.items.findIndex((x) => x.id === op.id);
          if (i < 0) continue;
          if (op.op === 'item.del') c.items.splice(i, 1); else c.items[i].price = num(op.price);
        }
      }
    }
    s.waiting = waiting;
    return s;
  }

  // ---------------- talking to the laptop (one conversation at a time) ----------------
  const noAddon = (e) => /no budget|no such call/i.test(e.message || '');
  // (asked again while a call is still out, e.g. one hanging on a sleeping laptop: go round once more after it)
  let running = null, again = false;
  function sync() {
    if (running) { again = true; return running; }
    running = run().finally(() => { running = null; if (again) { again = false; sync(); } });
    return running;
  }
  async function run() {
    if (hs.plain) return;
    const gen = wipes;
    try {
      do {
        let fresh = false;
        while (Q.length) {
          const q = Q[0];
          q.tried = true; saveQ();
          let r;
          try { r = await hs.call('phoneBudgetOp', q.op); } catch (e) {
            if (gen !== wipes) return;
            if (e.net || e.refused || noAddon(e) || /busy/i.test(e.message)) throw e; // (still waiting: try again later)
            Q = Q.filter((x) => x.k !== q.k); saveQ(); fresh = false;
            toast(`BUDGET: ${q.label || 'A CHANGE'} NOT SAVED · ${e.message}`.toUpperCase(), true);
            render();
            continue;
          }
          if (gen !== wipes) return;
          Q = Q.filter((x) => x.k !== q.k); saveQ();
          setBase(r); fresh = true;
          render();
        }
        if (!fresh) { const r = await hs.call('phoneBudget'); if (gen !== wipes) return; setBase(r); }
        problem = '';
      } while (Q.length);
    } catch (e) {
      if (gen !== wipes) return;
      problem = e.net || e.refused ? '' : noAddon(e) ? 'The laptop has no budget add-on right now. This is the copy kept on the phone.' : `Can't read the budget: ${e.message}`;
    }
    render();
  }

  function queue(op, label) {
    Q.push({ k: newId(), op, label });
    saveQ();
    render();
    sync();
  }

  // ---------------- the page ----------------
  const page = document.createElement('section');
  page.className = 'page';
  page.dataset.page = 'budget';
  page.innerHTML = `
    <div class="bg-note hidden" id="bg-note"></div>
    <div id="bg-empty" class="card"><div class="h">◈ BUDGET</div><div class="hint">Waiting for the laptop's first copy.</div></div>
    <div id="bg-all" class="hidden">
      <div class="bg-head"><span>◢ BUDGET <em id="bg-ver"></em></span><span class="bg-live" id="bg-live"><i></i><b></b></span></div>
      <nav class="bg-jump no-swipe" aria-label="parts of the budget">
        <button type="button" data-act="jump" data-id="bg-p-month"><b>1</b>MONTHLY</button>
        <button type="button" data-act="jump" data-id="bg-p-spent"><b>2</b>SPENT</button>
        <button type="button" data-act="jump" data-id="bg-p-wish"><b>3</b>WISH<br>LIST</button>
        <button type="button" data-act="jump" data-id="bg-p-year"><b>4</b>THE<br>YEAR</button>
      </nav>
      <section class="bg-part p-month" id="bg-p-month">
        <h2 class="bg-ph"><b>1</b><span>MONTHLY BUDGET<small>what I can spend each month</small></span></h2>
        <div class="bg-subline" id="bg-subline"></div>
        <div id="bg-hero"></div>
        <div class="bg-sec"><div class="bg-sh"><span>MONTHLY CATEGORIES</span><span>used this month</span></div><div id="bg-mcats"></div></div>
        <div class="bg-sec"><div class="bg-sh"><span>NEXT 14 DAYS</span><span>tap a day</span></div><div class="bg-strip no-swipe" id="bg-strip"></div><div id="bg-dayinfo"></div></div>
        <div class="bg-sec"><div class="bg-sh"><span>COMING UP</span><span id="bg-up-n"></span></div><div id="bg-up"></div></div>
        <div class="bg-sec"><div class="bg-sh"><span>BILLS ⟷ WANTS</span><span>this month</span></div><div id="bg-split"></div></div>
      </section>
      <section class="bg-part p-spent" id="bg-p-spent">
        <h2 class="bg-ph"><b>2</b><span>SPENT<small>I just spent…</small></span></h2>
        <div class="bg-chips" id="bg-chips"></div>
        <form id="bg-form" autocomplete="off" novalidate>
          <label class="bg-amt"><span>$</span><input id="bg-amount" inputmode="decimal" placeholder="other amount" maxlength="12" aria-label="amount" /></label>
          <select id="bg-kind" class="bg-in" aria-label="what kind"></select>
          <input id="bg-memo" class="bg-in" maxlength="200" placeholder="note (optional)" aria-label="note" />
          <select id="bg-area" class="bg-in hidden" aria-label="also counts toward a wish list area"></select>
          <button type="submit" class="bg-add">+ ADD</button>
        </form>
        <div class="bg-totals" id="bg-totals"></div>
        <div class="bg-sec"><div class="bg-sh"><span>WHAT I SPENT</span><span>this month</span></div><div id="bg-recent"></div></div>
      </section>
      <section class="bg-part p-wish" id="bg-p-wish">
        <h2 class="bg-ph"><b>3</b><span>WISH LIST<small>areas of life: what to plan and set money aside for</small></span></h2>
        <div id="bg-wtop"></div>
        <div id="bg-wcats"></div>
        <div class="bg-sec hidden" id="bg-areas-sec"><div class="bg-sh"><span>AREAS</span><span>spent of planned</span></div><div id="bg-areas"></div></div>
        <div class="bg-sec"><div class="bg-sh"><span>PULL INTO THIS MONTH</span><span id="bg-w-n"></span></div><div class="bg-wish no-swipe" id="bg-wish"></div></div>
      </section>
      <section class="bg-part p-year" id="bg-p-year">
        <h2 class="bg-ph"><b>4</b><span>THE YEAR<small>monthly and wish list, apart and together</small></span></h2>
        <div id="bg-year"></div>
      </section>
    </div>`;
  $('main').appendChild(page);

  // ---------------- the pieces ----------------
  // one small form, opened under whatever was tapped. fields: [name, placeholder, value, money?]
  const mini = (k, id, title, fields, saveLabel = 'SAVE') => `<form class="bg-mini" data-k="${esc(k)}" data-id="${esc(id)}" autocomplete="off" novalidate>
      <label>${esc(title)}</label>
      <div>${fields.map(([n, ph, v, isMoney]) => `${isMoney ? '<span>$</span>' : ''}<input class="bg-in${isMoney ? ' m' : ''}" name="${n}" placeholder="${esc(ph)}" value="${v == null ? '' : esc(v)}" maxlength="${isMoney ? 12 : 120}"${isMoney ? ' inputmode="decimal"' : ''} aria-label="${esc(ph)}" />`).join('')}</div>
      <div class="bg-mini-b"><button type="submit">${esc(saveLabel)}</button><button type="button" class="bg-x" data-act="close">CANCEL</button></div>
    </form>`;
  const isOpen = (k, id) => !!edit && edit.k === k && edit.id === id;
  const ebtn = (k, id, label, cls = '') => `<button type="button" class="bg-eb ${cls}${isOpen(k, id) ? ' on' : ''}" data-act="edit" data-k="${esc(k)}" data-id="${esc(id)}">${label}</button>`;
  // three-part bar like the notes block: bought | still planned | free, against the cap
  function bar(spent, planned, cap) {
    const whole = Math.max(num(cap), num(planned), 1), p = (v) => `${Math.max(0, Math.min(100, (num(v) / whole) * 100)).toFixed(1)}%`;
    return `<span class="bg-bar${cap != null && num(planned) > num(cap) + 0.004 ? ' over' : ''}"><i class="s" style="width:${p(spent)}"></i><i class="p" style="width:${p(num(planned) - num(spent))}"></i></span>`;
  }

  // three rings over a faint star tetrahedron: bills inside, wants in the middle, misc outside
  const COLORS = { budget: 'var(--bg-bills)', want: 'var(--bg-mag)', misc: 'var(--amber)' };
  const tri = (o) => [0, 1, 2].map((i) => { const a = o + (i * 2 * Math.PI) / 3; return `${(120 + 62 * Math.cos(a)).toFixed(1)},${(120 + 62 * Math.sin(a)).toFixed(1)}`; }).join(' ');
  function arc(r, frac, color, w) {
    const c = 2 * Math.PI * r, len = Math.max(0, Math.min(1, frac)) * c;
    return `<circle class="bg-track" cx="120" cy="120" r="${r}" stroke-width="${w}"/>${len > 0.5 ? `<circle class="bg-arc" cx="120" cy="120" r="${r}" stroke-width="${w}" style="stroke:${color};color:${color}" stroke-dasharray="${len.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 120 120)"/>` : ''}`;
  }
  // the middle: what is left of the MONTHLY amount. Tap it to change the monthly amount
  function hero(s) {
    const none = s.perMonth == null || s.left == null;
    const over = !none && s.left < 0;
    const planned = cents(num(s.spent) + num(s.coming));
    const total = none ? 0 : num(s.perMonth);
    const whole = Math.max(total, planned, 1);
    const big = none ? 'SET IT' : money(Math.abs(s.left));
    const label = none ? 'NO MONTHLY AMOUNT YET' : over ? 'OVER THIS MONTH' : 'LEFT THIS MONTH';
    return `
      <div class="bg-rings${over ? ' over' : ''}">
        <svg viewBox="0 0 240 240" aria-hidden="true">
          <polygon class="bg-geo" points="${tri(-Math.PI / 2)}"/><polygon class="bg-geo" points="${tri(Math.PI / 2)}"/>
          ${arc(108, num(s.logged) / whole, COLORS.misc, 7)}${arc(94, num(s.wants) / whole, COLORS.want, 9)}${arc(78, num(s.bills) / whole, COLORS.budget, 11)}
        </svg>
        <button type="button" class="bg-mid" data-act="edit" data-k="plan" data-id="month" aria-label="change how much I can spend a month"><span>${label}</span><strong class="${big.length > 8 ? 'long' : ''}">${esc(big)}</strong>${none ? '' : `<small>of ${esc(money(total))} a month · ${esc(money(planned))} used</small>`}<em class="bg-tap">✎ TAP TO CHANGE</em></button>
      </div>
      ${isOpen('plan', 'month') ? mini('plan', 'month', 'HOW MUCH I CAN SPEND A MONTH', [['amount', 'amount a month', s.perMonth == null ? '' : cents(s.perMonth), true]]) : ''}
      <div class="bg-legend"><span><i style="background:var(--bg-bills)"></i>BILLS</span><span><i style="background:var(--bg-mag)"></i>WANTS</span><span><i style="background:var(--amber)"></i>MISC</span></div>`;
  }

  const delAsk = (c) => `<div class="bg-delask">Put away <b>${esc(c.name)}</b> and everything in it? It stops counting; the laptop can bring it back. <button type="button" class="bg-x danger" data-act="catdel" data-id="${esc(c.id)}">PUT AWAY</button><button type="button" class="bg-x" data-act="close">KEEP</button></div>`;
  const waitTag = (s, id) => (s.waiting.has(id) ? '<em class="bg-wait">waiting for the laptop</em>' : '');

  // MONTHLY CATEGORIES: each with its monthly cap and what is used of it, + BILL inside, + CATEGORY at the end
  function monthCatsHtml(s) {
    const rows = s.monthCats.map((c) => `<div class="bg-cat m${c.depth ? '' : ' top'}${c.over ? ' over' : ''}" style="--d:${num(c.depth)}">
        <div class="bg-ch"><b>${esc(c.name)}</b>${ebtn('cap', c.id, c.cap == null ? '+ CAP' : `${esc(money(c.cap))}/mo ✎`)}</div>
        <div class="bg-cs">${bar(c.used, c.used, c.cap)}<span>used <b>${esc(money(c.used))}</b>${c.cap != null ? ` of <b>${esc(money(c.cap))}</b> · ${c.over ? `<em class="bad">${esc(money(-num(c.free)))} over</em>` : `${esc(money(c.free))} left`}` : ''}</span></div>
        ${(c.items || []).map((i) => `<div class="bg-it"><span class="bg-rep">↻</span><b>${esc(i.name)}</b><span class="bg-ip">${esc(money(i.price))}/mo</span></div>`).join('')}
        ${waitTag(s, c.id)}
        ${isOpen('cap', c.id) ? mini('cap', c.id, `${c.name}: NAME AND MONTHLY CAP`, [['name', 'name', c.name], ['cap', 'cap a month (empty = none)', c.cap == null ? '' : c.cap, true]]) : ''}
        <div class="bg-acts">${ebtn('addbill', c.id, '+ BILL')}${ebtn('addsub', c.id, '+ SUB')}${ebtn('del', c.id, '✕', 'x')}</div>
        ${isOpen('addbill', c.id) ? mini('addbill', c.id, `NEW MONTHLY BILL IN ${c.name}`, [['name', 'what (rent, phone…)', ''], ['price', 'a month', '', true]], 'ADD') : ''}
        ${isOpen('addsub', c.id) ? mini('addsub', c.id, `NEW CATEGORY INSIDE ${c.name}`, [['name', 'name', ''], ['cap', 'cap a month (optional)', '', true]], 'ADD') : ''}
        ${isOpen('del', c.id) ? delAsk(c) : ''}
      </div>`).join('');
    return `${rows || '<div class="bg-none">No monthly categories yet (food, gas, rent, fun money…). Add one below.</div>'}
      ${isOpen('addcat', 'month') ? mini('addcat', 'month', 'NEW MONTHLY CATEGORY', [['name', 'name (food, gas, fun…)', ''], ['cap', 'cap a month (optional)', '', true]], 'ADD') : '<button type="button" class="bg-addcat" data-act="edit" data-k="addcat" data-id="month">+ ADD A MONTHLY CATEGORY</button>'}`;
  }

  // WISH LIST: the year's total at the top (tap to change) and the categories, like the old notes budget block
  function wishTopHtml(s) {
    const W = s.wish, yr = s.month.slice(0, 4);
    const st = (label, v, cls = '') => `<div class="bg-st ${cls}"><span>${label}</span><b>${v == null ? '—' : esc(money(v))}</b></div>`;
    return `<button type="button" class="bg-wtotal" data-act="edit" data-k="plan" data-id="year"><span>WISH LIST TOTAL FOR ${esc(yr)}</span><strong>${W.total == null ? 'SET IT' : esc(money(W.total))}</strong><em class="bg-tap">✎ TAP TO CHANGE</em></button>
      ${isOpen('plan', 'year') ? mini('plan', 'year', `WISH LIST TOTAL FOR ${yr}`, [['amount', 'total', W.total == null ? '' : cents(W.total), true]]) : ''}
      <div class="bg-stats">${st('ASSIGNED', W.assigned, W.over ? 'bad' : '')}${st('NOT ASSIGNED YET', W.unassigned, W.over ? 'bad' : 'hot')}${st('BOUGHT', W.spent)}${st('LEFT TO SPEND', W.left)}</div>
      ${W.total != null ? bar(W.spent, W.assigned, W.total) : ''}
      ${W.over ? `<p class="bg-warnl">Categories add up to ${esc(money(W.assigned - W.total))} more than the total.</p>` : ''}
      <p class="bg-key"><i class="s"></i> bought <i class="p"></i> planned <i></i> free</p>`;
  }
  function wishCatsHtml(s) {
    const rows = s.wish.cats.map((c) => {
      const status = c.cap == null ? 'no cap yet' : c.over ? `<em class="bad">OVER by ${esc(money(-num(c.free)))}</em>` : `${esc(money(c.free ?? c.cap))} free`;
      return `<div class="bg-cat w${c.depth ? '' : ' top'}${c.over ? ' over' : ''}" style="--d:${num(c.depth)}">
        <div class="bg-ch"><b>${esc(c.name)}</b>${ebtn('cap', c.id, c.cap == null ? '+ CAP' : `${esc(money(c.cap))} ✎`)}</div>
        <div class="bg-cs">${bar(c.spent, c.assigned, c.cap)}<span>bought <b>${esc(money(c.spent))}</b> · planned <b>${esc(money(c.assigned))}</b>${c.cap != null ? ` of <b>${esc(money(c.cap))}</b>` : ''} · ${status}</span></div>
        ${c.items.map((i) => `<div class="bg-it${i.bought ? ' done' : ''}">
          <button type="button" class="bg-box" data-act="wbuy" data-id="${esc(i.id)}" aria-label="${i.bought ? 'not bought' : 'bought'}: ${esc(i.name)}">${i.bought ? '✓' : ''}</button>
          <b>${esc(i.name)}</b>${i.monthly ? '<span class="bg-rep">↻</span>' : ''}${i.month ? `<em class="bg-tag dim">${esc(monthName(i.month).slice(0, 3).toUpperCase())}</em>` : ''}${i.someday ? '<em class="bg-tag dim">SOMEDAY</em>' : ''}
          ${ebtn('iprice', i.id, esc(money(i.price)), 'ip')}${s.waiting.has(i.id) ? '<em class="bg-wait">waiting</em>' : ''}
        </div>${isOpen('iprice', i.id) ? `${mini('iprice', i.id, `${i.name}: PRICE`, [['price', 'price', i.price, true]])}<button type="button" class="bg-x danger wide" data-act="itemdel" data-id="${esc(i.id)}">REMOVE ${esc(i.name.toUpperCase())}</button>` : ''}`).join('')}
        ${waitTag(s, c.id)}
        ${isOpen('cap', c.id) ? mini('cap', c.id, `${c.name}: NAME AND CAP`, [['name', 'name', c.name], ['cap', 'cap (empty = none)', c.cap == null ? '' : c.cap, true]]) : ''}
        <div class="bg-acts">${ebtn('additem', c.id, '+ ITEM')}${ebtn('addsub', c.id, '+ SUB')}${ebtn('del', c.id, '✕', 'x')}</div>
        ${isOpen('additem', c.id) ? mini('additem', c.id, `NEW ITEM IN ${c.name}`, [['name', 'what', ''], ['price', 'price', '', true]], 'ADD') : ''}
        ${isOpen('addsub', c.id) ? mini('addsub', c.id, `NEW CATEGORY INSIDE ${c.name}`, [['name', 'name', ''], ['cap', 'cap (optional)', '', true]], 'ADD') : ''}
        ${isOpen('del', c.id) ? delAsk(c) : ''}
      </div>`;
    }).join('');
    return `${rows || '<div class="bg-none">No wish list categories yet. Add one for each area of life you are planning for.</div>'}
      ${isOpen('addcat', 'wish') ? mini('addcat', 'wish', 'NEW WISH LIST CATEGORY', [['name', 'name (bedroom, car, studio…)', ''], ['cap', 'cap (optional)', '', true]], 'ADD') : '<button type="button" class="bg-addcat" data-act="edit" data-k="addcat" data-id="wish">+ ADD A CATEGORY</button>'}`;
  }

  // THE YEAR: monthly amount × 12, the wish list total on its own, and both together; then month by month
  function yearHtml(s) {
    const Y = s.year;
    if (!Y) return '<div class="bg-none">The laptop sends the year once it has the newer HYPERSPACE.</div>';
    const W = s.wish, wishPot = W.total != null ? num(W.total) : num(W.assigned);
    const per = s.perMonth;
    const box = (cls, title, big, lines) => `<div class="bg-yb ${cls}"><span>${title}</span><b>${big}</b>${lines.map((l) => `<small>${l}</small>`).join('')}</div>`;
    const monthlyYear = per != null ? cents(per * 12) : num(Y.monthlyYear);
    const together = cents(monthlyYear + wishPot);
    const max = Math.max(1, ...Y.months.map((m) => (per != null ? per : num(m.monthly)) + num(m.wish)), ...Y.months.map((m) => num(m.spent)));
    return `<div class="bg-ybox">
        ${box('m', 'MONTHLY', esc(money(monthlyYear)), per != null ? [`${esc(money(per))} a month × 12`, `${esc(money(per * num(Y.monthsAhead)))} still to come (${Y.monthsAhead} month${Y.monthsAhead === 1 ? '' : 's'})`] : ['no monthly amount yet: tap the middle of part 1'])}
        ${box('w', 'WISH LIST', esc(money(wishPot)), [W.total != null ? 'its own total, not spread over months' : 'what the categories hold (no total set)', `${esc(money(W.spent))} bought · ${esc(money(W.left ?? wishPot - num(W.spent)))} left`])}
        ${box('t', 'TOGETHER', esc(money(together)), [`${esc(money(Y.spentYear))} spent so far this year`])}
      </div>
      <div class="bg-sh"><span>MONTH BY MONTH</span><span>planned · spent</span></div>
      <div class="bg-months">${Y.months.map((m) => {
        const mo = per != null ? per : num(m.monthly);
        return `<div class="bg-mrow${m.now ? ' now' : ''}${m.past ? ' past' : ''}"><b>${esc(monthName(m.month).slice(0, 3).toUpperCase())}</b>
          <span class="bg-mbar"><i class="m" style="width:${((mo / max) * 100).toFixed(1)}%"></i><i class="w" style="width:${((num(m.wish) / max) * 100).toFixed(1)}%"></i>${num(m.spent) ? `<u style="left:${Math.min(100, (num(m.spent) / max) * 100).toFixed(1)}%"></u>` : ''}</span>
          <span class="bg-mv">${esc(money(mo + num(m.wish)))}${num(m.spent) ? `<small>${esc(money(m.spent))} spent</small>` : ''}</span></div>`;
      }).join('')}</div>
      <p class="bg-key"><i class="m"></i> monthly <i class="w"></i> wish list put on that month <u></u> spent</p>`;
  }

  const chip = (text, cls = '') => `<em class="bg-tag ${cls}">${esc(text)}</em>`;
  const WHEN = { someday: 'SOMEDAY', payday: 'AFTER PAYDAY', season: 'NEXT SEASON', sale: 'WHEN ON SALE', gift: 'GIFT IDEA' };
  const dayText = (d) => shortDay(d).toUpperCase();
  const chips = (t = {}) => [
    t.by ? chip(`BUY BY ${dayText(t.by)}`, 'amber') : '',
    t.after ? chip(`NOT BEFORE ${dayText(t.after)}`, 'red') : '',
    t.want ? chip(`WANT ${dayText(t.want)}`) : '',
    WHEN[t.when] ? chip(WHEN[t.when], t.when === 'payday' ? 'hot' : 'dim') : '',
  ].join('');
  const ICONS = [[/\b(rent|mortgage)\b/i, '⌂'], [/\b(dog|cat|pet)\b/i, '◉'], [/phone/i, '☏'], [/monitor|screen|projector/i, '▭'], [/chair|desk|\barm/i, '⊥'], [/power|electric|battery|\bups\b/i, '⚡'], [/drive|server|\bpc\b|computer|\bcpu\b/i, '▤'], [/music|speaker|headphone|midi|\bmic\b/i, '♫'], [/\bcar\b|\bgas\b|flight|trip/i, '➤']];
  const icon = (r) => (ICONS.find(([re]) => re.test(r.name)) || [0, r.monthly ? '↻' : r.side === 'want' ? '✦' : '◇'])[1];
  const card = (s, r, done) => `
    <div class="bg-card ${r.side === 'want' ? 'want' : 'bill'}${done ? ' done' : ''}">
      <button class="bg-tick" data-act="${done ? 'undo' : 'pay'}" data-id="${esc(r.id)}" aria-label="${done ? 'undo' : r.monthly ? 'mark paid' : 'mark bought'}: ${esc(r.name)}">${done ? '✓' : esc(icon(r))}</button>
      <div class="bg-n"><b>${esc(r.name)}</b><div>${done ? chip('✓ PAID', 'paid') : ''}${r.monthly ? chip('MONTHLY', 'teal') : ''}${chips(r.tags)}${r.date ? chip(dayText(r.date), 'plain') : ''}</div>${waitTag(s, r.id)}</div>
      <div class="bg-v">${esc(money(r.price))}</div>
    </div>`;

  function strip(s) {
    const start = dateOf(dayOf());
    return Array.from({ length: 14 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), day = dayOf(d);
      const due = s.soon.filter((x) => x.date === day).reduce((t, x) => t + num(x.price), 0), lvl = due > 200 ? 'r' : due > 100 ? 'y' : 'g';
      const dots = s.soon.filter((x) => x.date === day).slice(0, 3).map((x) => `<i style="background:${COLORS[x.side] || COLORS.budget}"></i>`).join('');
      return `<button class="bg-day lvl-${lvl}${i === 0 ? ' today' : ''}${pickedDay === day ? ' on' : ''}" data-act="day" data-id="${day}" aria-label="${esc(shortDay(day))}: ${esc(money(due))} due"><span>${'SMTWTFS'[d.getDay()]}</span><b>${d.getDate()}</b><span class="bg-dots">${dots}</span></button>`;
    }).join('');
  }
  const KIND_ICON = { Coffee: '☕', 'Food out': '🍔', Gas: '⛽', Groceries: '🛒', Parts: '🔧', 'Music gear': '🎧', Games: '🎮', Gifts: '🎁', Tools: '🛠', Subscriptions: '↻', Pets: '◉', Clothes: '👕' };

  function drawKinds(kinds) {
    const sig = JSON.stringify(kinds || []);
    if (sig === kindsDrawn) return;
    kindsDrawn = sig;
    const sel = $('#bg-kind'), was = sel.value;
    const opt = (k, sub, text) => `<option value="${esc(JSON.stringify([k, sub]))}">${esc(text)}</option>`;
    sel.innerHTML = '<option value="">What was it? (pick a kind)</option>' + (kinds || []).map((k) => (k.subs?.length
      ? `<optgroup label="${esc(k.name)}">${opt(k.name, '', k.name)}${k.subs.map((x) => opt(k.name, x, `${k.name} · ${x}`)).join('')}</optgroup>`
      : opt(k.name, '', k.name))).join('');
    sel.value = was;
    if (sel.selectedIndex < 0) sel.selectedIndex = 0;
  }

  // the "also counts toward" picker: only there when the budget has WISH LIST areas
  function drawAreas(areas) {
    const sig = JSON.stringify(areas.map((a) => [a.id, a.name]));
    if (sig === areasDrawn) return;
    areasDrawn = sig;
    const sel = $('#bg-area'), was = sel.value;
    sel.innerHTML = '<option value="">Also counts toward… (no area)</option>' + areas.map((a) => `<option value="${esc(a.id)}">→ ${esc(a.name)}</option>`).join('');
    sel.value = was;
    if (sel.selectedIndex < 0) sel.selectedIndex = 0;
    sel.classList.toggle('hidden', !areas.length);
  }

  // never redraw under a finger that is typing: an answer from the laptop arriving mid-word would wipe the box and drop
  // the keyboard. The redraw waits until the box is left
  const typing = () => { const a = document.activeElement; return !!a && page.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName); };
  page.addEventListener('focusout', () => setTimeout(() => { if (later && !typing()) render(); }, 0));

  function render() {
    if (typing()) { later = true; return; }
    later = false;
    const note = $('#bg-note');
    const n = Q.length;
    const stale = base && base.s.month !== dayOf().slice(0, 7);
    const lines = [
      n ? `⇡ ${n} CHANGE${n > 1 ? 'S' : ''} WAITING FOR THE LAPTOP` : '',
      base && !UI.up() ? `◷ COPY FROM ${new Date(base.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : '',
      stale ? `These are ${monthName(base.s.month)}'s figures until the laptop answers.` : '',
      problem,
    ].filter(Boolean);
    note.innerHTML = lines.map((l) => `<div>${esc(l)}</div>`).join('');
    note.classList.toggle('hidden', !lines.length);
    $('#bg-empty').classList.toggle('hidden', !!base);
    $('#bg-all').classList.toggle('hidden', !base);
    if (!base) return;
    const s = view();
    const live = UI.up() && !problem && !stale;
    $('#bg-live').classList.toggle('off', !live);
    $('#bg-live b').textContent = live ? 'LIVE' : 'SAVED COPY';
    const daysLeft = Math.max(0, num(s.days) - num(s.day));
    $('#bg-subline').textContent = `${monthName(s.month).toUpperCase()} ${s.month.slice(0, 4)} · ${daysLeft} DAY${daysLeft === 1 ? '' : 'S'} LEFT`;
    $('#bg-ver').textContent = s.app ? `v${s.app}` : '';
    $('#bg-hero').innerHTML = hero(s);
    $('#bg-mcats').innerHTML = monthCatsHtml(s);
    $('#bg-wtop').innerHTML = wishTopHtml(s);
    $('#bg-wcats').innerHTML = wishCatsHtml(s);
    $('#bg-year').innerHTML = yearHtml(s);

    $('#bg-strip').innerHTML = strip(s);
    const onDay = s.soon.filter((x) => x.date === pickedDay);
    $('#bg-dayinfo').innerHTML = pickedDay ? `<div class="bg-none">${esc(shortDay(pickedDay))}: ${onDay.length ? onDay.map((x) => `${esc(x.name)} ${esc(money(x.price))}`).join(' · ') : 'nothing due'}<button class="bg-plus" data-act="addday" data-id="${pickedDay}" aria-label="add something on ${esc(shortDay(pickedDay))}">+</button></div>
      ${addDay === pickedDay ? '<form class="bg-dayform" id="bg-dayform" autocomplete="off" novalidate><input id="bg-dname" class="bg-in" maxlength="120" placeholder="what" aria-label="what" /><input id="bg-dprice" class="bg-in" inputmode="decimal" maxlength="12" placeholder="$" aria-label="how much" /><button type="submit">ADD</button></form>' : ''}` : '';

    // by date (things with no date last), paid ones stay in place, dimmed
    const all = [...s.upcoming.map((r) => [r, false]), ...s.paid.map((r) => [r, true])].sort((a, b) => String(a[0].date || '9999').localeCompare(String(b[0].date || '9999')) || (a[1] - b[1]));
    $('#bg-up-n').textContent = `${s.upcoming.length} to go`;
    $('#bg-up').innerHTML = all.map(([r, done]) => card(s, r, done)).join('') || '<div class="bg-none">Nothing planned for this month.</div>';

    const parts = [['BILLS', num(s.bills), COLORS.budget], ['WANTS', num(s.wants), COLORS.want], ['MISC', num(s.logged), COLORS.misc]];
    const sumAll = parts.reduce((t, p) => t + p[1], 0) || 1;
    $('#bg-split').innerHTML = `<div class="bg-split">${parts.map((p) => `<div style="width:${((p[1] / sumAll) * 100).toFixed(1)}%;background:${p[2]}"></div>`).join('')}</div><div class="bg-splitlbl">${parts.map((p) => `<span style="color:${p[2]}">${p[0]} ${esc(money(p[1]))}</span>`).join('')}</div>`;

    $('#bg-chips').innerHTML = s.quick.map((q) => `<button type="button" class="bg-chip" data-act="quick" data-id="${esc(q.kind)}">${KIND_ICON[q.kind] || '◈'} ${esc(q.kind)}${q.amount ? ` · ${esc(money(q.amount))}` : ''}</button>`).join('');
    drawKinds(s.kinds);
    drawAreas(s.areas);
    $('#bg-areas-sec').classList.toggle('hidden', !s.areas.length);
    $('#bg-areas').innerHTML = s.areas.map((a) => `
      <div class="bg-cap bg-area${a.over ? ' over' : ''}"><div><b>${esc(a.name)}</b><span>${esc(money(a.spent))} of ${esc(money(a.planned))} · ${a.over ? `${esc(money(-num(a.left)))} over` : `${esc(money(a.left))} to go`}${num(a.toBuy) ? ` · ${esc(money(a.toBuy))} still to buy` : ''}</span></div>
        <i><u style="width:${Math.min(100, num(a.planned) ? (num(a.spent) / num(a.planned)) * 100 : 0).toFixed(1)}%"></u></i></div>`).join('');
    $('#bg-totals').innerHTML = `<div><span>MISC TODAY</span><b>${esc(money(s.todayMisc))}</b></div><div><span>LAST 7 DAYS</span><b>${esc(money(s.weekMisc))}</b></div>`;
    $('#bg-recent').innerHTML = s.recent.slice(0, 20).map((e) => `
      <div class="bg-item">
        <div class="bg-n"><b>${esc([e.kind, e.sub].filter(Boolean).join(' · ') || 'Spending')}</b><span>${esc([shortDay(e.date), e.note, s.areas.find((a) => a.id === e.area) ? `→ ${s.areas.find((a) => a.id === e.area).name}` : ''].filter(Boolean).join(' · '))}</span>${waitTag(s, e.id)}</div>
        <div class="bg-v">${esc(money(e.amount))}</div>
        <button class="bg-del${sure === e.id ? ' sure' : ''}" data-act="del" data-id="${esc(e.id)}" aria-label="remove">${sure === e.id ? 'SURE?' : '✕'}</button>
      </div>`).join('') || '<div class="bg-none">Nothing logged this month yet.</div>';

    $('#bg-w-n').textContent = s.wishes.length ? 'what fits this month' : '';
    $('#bg-wish').innerHTML = s.wishes.map((w) => `
      <div class="bg-w">
        <div class="bg-wn">${esc(w.name)}</div>
        <div class="bg-wtags">${chips(w.tags)}</div>
        <div class="bg-wp">${esc(money(w.price))}</div>
        <div class="bg-wf${w.fits ? ' fits' : ''}">${w.wait ? `wait until ${esc(shortDay(w.wait))}` : w.fits ? 'fits what is left' : s.left == null ? 'set a monthly amount to see' : 'more than what is left'}</div>
        ${waitTag(s, w.id)}
        <button class="bg-put" data-act="put" data-id="${esc(w.id)}"${s.waiting.has(w.id) ? ' disabled' : ''}>+ THIS MONTH</button>
      </div>`).join('') || '<div class="bg-none">Nothing waiting to be pulled into this month.</div>';
  }

  // open one small form (closing any other) and put the cursor in it, in the same tap so the phone's keyboard comes up
  function openForm(k, id) {
    edit = isOpen(k, id) ? null : { k, id };
    document.activeElement?.blur?.();
    render();
    if (!edit) return;
    const f = page.querySelector(`.bg-mini[data-k="${CSS.escape(k)}"][data-id="${CSS.escape(id)}"]`);
    if (f) { const x = f.querySelector('input'); x?.focus(); x?.select?.(); f.scrollIntoView({ block: 'nearest' }); }
  }
  function closeForm() { edit = null; document.activeElement?.blur?.(); render(); }

  // ---------------- taps ----------------
  function remove(id) {
    const q = Q.find((x) => x.op.op === 'spend.add' && x.op.spend.id === id);
    // never sent: just forget it. Sent without an answer: the laptop may have it, so ask it to remove it too
    if (q && !q.tried) { Q = Q.filter((x) => x !== q); saveQ(); return render(); }
    queue({ op: 'spend.del', id }, 'REMOVE');
  }
  page.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || !base) return;
    const { act, id } = b.dataset;
    if (act === 'del') {
      clearTimeout(sureT);
      if (sure !== id) { sure = id; sureT = setTimeout(() => { sure = ''; render(); }, 3000); return render(); }
      sure = '';
      return remove(id);
    }
    const s = view(), today = dayOf();
    if (act === 'edit') return openForm(b.dataset.k, id);
    if (act === 'close') return closeForm();
    if (act === 'catdel') { edit = null; queue({ op: 'cat.del', id }, 'PUT AWAY'); return toast('PUT AWAY · THE LAPTOP CAN BRING IT BACK'); }
    if (act === 'itemdel') { edit = null; queue({ op: 'item.del', id }, 'REMOVE'); return toast('REMOVED · THE LAPTOP CAN BRING IT BACK'); }
    if (act === 'wbuy') {
      const i = s.wish.cats.flatMap((c) => c.items).find((x) => x.id === id);
      if (!i) return;
      if (i.monthly) return toast('THAT ONE REPEATS: TICK IT IN COMING UP', true);
      queue(i.bought ? { op: 'unbuy', id } : { op: 'buy', id, date: today }, i.name);
      return toast(i.bought ? 'NOT BOUGHT' : 'BOUGHT ✓');
    }
    if (act === 'day') { pickedDay = pickedDay === id ? '' : id; addDay = ''; return render(); }
    if (act === 'jump') { $(`#${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (act === 'addday') { addDay = addDay === id ? '' : id; render(); $('#bg-dname')?.focus(); return; }
    if (act === 'quick') {
      const q = s.quick.find((x) => x.kind === id);
      if (!q) return;
      // never logged before: no amount is made up, the box below is filled in for you
      if (!q.amount) { $('#bg-kind').value = JSON.stringify([q.kind, '']); $('#bg-amount').focus(); return toast(`HOW MUCH FOR ${q.kind.toUpperCase()}?`); }
      if (Date.now() - lastQuick < 700) return; // (a double tap is one coffee)
      lastQuick = Date.now();
      queue({ op: 'spend.add', spend: { id: newId(), date: today, amount: q.amount, kind: q.kind, sub: '', note: '' } }, money(q.amount));
      return toast(`ADDED ${money(q.amount)} · ${q.kind.toUpperCase()} · REMOVE IT BELOW IF WRONG`);
    }
    if (act === 'put') { queue({ op: 'schedule', id, month: today.slice(0, 7) }, 'WISHLIST ITEM'); return toast('PUT IN THIS MONTH'); }
    const r = (act === 'pay' ? s.upcoming : s.paid).find((x) => x.id === id);
    if (!r) return;
    const paid = act === 'pay';
    queue(r.monthly ? { op: 'occ', id, month: s.month, paid, date: today } : paid ? { op: 'buy', id, date: today } : { op: 'unbuy', id }, r.name);
    toast(paid ? (r.monthly ? 'MARKED PAID' : 'MARKED BOUGHT') : 'UNDONE');
  });

  // the small forms: amounts, categories, items
  page.addEventListener('submit', (e) => {
    const f = e.target.closest('.bg-mini');
    if (!f) return;
    e.preventDefault();
    const { k, id } = f.dataset, s = view();
    const val = (n) => (f.elements[n] ? f.elements[n].value.trim() : '');
    const bad = (n, msg) => { f.elements[n]?.focus(); toast(msg, true); };
    const optMoney = (n) => (val(n) === '' ? '' : typedAmount(val(n)));
    const done = (op, label, msg) => { edit = null; document.activeElement?.blur?.(); queue(op, label); toast(msg); };
    if (k === 'plan') {
      const amount = typedAmount(val('amount'));
      if (!(amount > 0)) return bad('amount', 'HOW MUCH?');
      return done({ op: 'plan.set', what: id === 'year' ? 'year' : 'month', amount }, 'AMOUNT', id === 'year' ? `WISH LIST TOTAL ${money(amount)} SAVED` : `${money(amount)} A MONTH SAVED`);
    }
    if (k === 'cap') {
      const cap = optMoney('cap'), name = val('name');
      if (!name) return bad('name', 'GIVE IT A NAME');
      if (cap == null) return bad('cap', 'THAT IS NOT AN AMOUNT');
      return done({ op: 'cat.set', id, name, cap }, name, 'SAVED');
    }
    if (k === 'addcat' || k === 'addsub') {
      const cap = optMoney('cap'), name = val('name');
      if (!name) return bad('name', 'GIVE IT A NAME');
      if (cap == null) return bad('cap', 'THAT IS NOT AN AMOUNT');
      const side = k === 'addcat' ? id : s.monthCats.some((c) => c.id === id) ? 'month' : 'wish';
      return done({ op: 'cat.add', id: newId(), parent: k === 'addsub' ? id : null, name, cap: cap === '' ? null : cap, side }, name, `ADDED ${name.toUpperCase()}`);
    }
    if (k === 'additem' || k === 'addbill') {
      const price = typedAmount(val('price')), name = val('name');
      if (!name) return bad('name', 'WHAT IS IT?');
      if (price == null) return bad('price', 'HOW MUCH?');
      return done({ op: 'item.add', id: newId(), cat: id, name, price, monthly: k === 'addbill' }, name, `ADDED ${name.toUpperCase()}`);
    }
    if (k === 'iprice') {
      const price = typedAmount(val('price'));
      if (price == null) return bad('price', 'HOW MUCH?');
      return done({ op: 'item.price', id, price }, 'PRICE', 'PRICE SAVED');
    }
  });
  // the + form under a day: something planned on that day
  page.addEventListener('submit', (e) => {
    if (e.target.id !== 'bg-dayform') return;
    e.preventDefault();
    const name = $('#bg-dname').value.trim();
    const price = typedAmount($('#bg-dprice').value);
    if (!name) { $('#bg-dname').focus(); return toast('WHAT IS IT?', true); }
    if (price == null) { $('#bg-dprice').focus(); return toast('HOW MUCH WILL IT BE?', true); }
    const day = addDay;
    addDay = '';
    $('#bg-dname').value = ''; $('#bg-dprice').value = '';
    document.activeElement?.blur?.();
    queue({ op: 'plan.add', id: newId(), name, price, date: day }, name);
    toast(`ADDED TO ${shortDay(day).toUpperCase()}`);
  });
  $('#bg-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const amount = typedAmount($('#bg-amount').value);
    if (!(amount > 0)) { $('#bg-amount').focus(); return toast('HOW MUCH WAS IT?', true); }
    let kind = '', sub = '';
    try { [kind, sub] = JSON.parse($('#bg-kind').value); } catch {}
    const spend = { id: newId(), date: dayOf(), amount, kind, sub, note: $('#bg-memo').value.trim().slice(0, 200), area: $('#bg-area').value || null };
    $('#bg-amount').value = ''; $('#bg-memo').value = ''; $('#bg-area').value = '';
    document.activeElement?.blur?.();
    queue({ op: 'spend.add', spend }, money(amount));
    toast(UI.up() ? `ADDED ${money(amount)}` : 'SAVED ON PHONE · SENDS WHEN THE LAPTOP IS BACK');
  });

  // ---------------- the tab, and the laptop coming and going ----------------
  function addTab() {
    if (added) return;
    added = true;
    UI.addTab('budget', '◈', 'BUDGET');
  }
  addEventListener('hs-tab', (e) => {
    here = e.detail === 'budget';
    sure = '';
    if (here) { render(); sync(); }
  });
  addEventListener('hs-up', (e) => { if (e.detail) sync(); else if (here) render(); });
  addEventListener('hs-refresh', (e) => { if (e.detail.tab === 'budget' || Q.length) e.detail.wait.push(sync()); });
  hs.on('wake', () => { if (here || Q.length) sync(); });
  // the budget changed on the laptop: fetch it again while it is on screen (opening the tab fetches anyway)
  hs.on('budget-changed', () => { if (here) sync(); });
  setInterval(() => { if (Q.length && UI.up() && !running) sync(); }, 30000); // (a short blip that never showed as "away")
  window.PhoneBox?.on('wiped', () => {
    const lost = Q.length;
    wipes++; base = null; Q = []; problem = ''; edit = null; render();
    if (lost) setTimeout(() => toast(`${lost} UNSENT BUDGET CHANGE${lost > 1 ? 'S WERE' : ' WAS'} CLEARED WITH THE PAIRING`, true), 1500);
  });

  if (base) addTab();
  render();
  sync();
})();
