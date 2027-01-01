// BUDGET page: THIS MONTH, PLAN (categories you can fold and drag), WISHLIST, MONTHLY (the bills that repeat), SPENT (the quick "I spent..." log),
// VIEWS (graphs, views.js) and SETUP (import from a note, reminders, backups). All money math is core.js; this file
// only draws it and sends changes. In HYPERSPACE the data lives with the background side (main.js); in a plain browser
// (demo.html, the web demo) it lives in that browser's own storage.
(() => {
  const root = document.getElementById('view-budget');
  const B = window.hsBudgetCore, R = window.hsBudgetNote;
  if (!root || !B || root.dataset.bz) return;
  root.dataset.bz = '1';
  const H = window.hs && !window.hs.remote && typeof window.hs.call === 'function' ? window.hs : null;
  const LS = 'hs-budget-data';
  const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (s, r = root) => r.querySelector(s);
  const money = B.money;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthName = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const dayName = (d) => (d ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}` : 'no date');
  const today = () => B.dayOf();
  // three parts, each with its own pages. A "tab" is one page; the part it belongs to is worked out from it
  // (so older saved tabs and links like open('setup') keep working)
  const PARTS = [
    ['budget', 'MONTHLY BUDGET', 'the plan, month by month', [['month', 'THIS MONTH'], ['plan', 'CATEGORIES'], ['bills', 'BILLS'], ['views', 'GRAPHS']]],
    ['spent', 'SPENT', '“I just spent…”', [['spent', 'SPENT']]],
    ['wish', 'WISH LIST', 'areas of life and bigger buys', [['wishcats', 'CATEGORIES'], ['wish', 'AREAS'], ['wishyear', 'BY YEAR']]],
    ['year', 'THE YEAR', 'monthly + wish list together', [['year', 'THE YEAR']]],
  ];
  const TABS = [...PARTS.flatMap((p) => p[3]), ['setup', 'SETUP']];
  const partOf = (tab) => (PARTS.find((p) => p[3].some((t) => t[0] === tab)) || ['setup'])[0];
  // STYLE: only how the page looks, kept in this window's own storage (never in the budget, never undone)
  const ACCENTS = { green: '#00FF88', cyan: '#3FF2FF', pink: '#FF2E9A', violet: '#B46BFF', amber: '#FFC83C' };
  const SIZES = [0.9, 1, 1.1, 1.2];

  const saved = (() => { try { return JSON.parse(ls.get('hs-budget-ui')) || {}; } catch { return {}; } })();
  const st = saved.style || {};
  const S = {
    data: null, app: false, tab: TABS.some((t) => t[0] === saved.tab) ? saved.tab : 'month',
    month: today().slice(0, 7), year: Number(today().slice(0, 4)), archived: saved.archived !== false, lens: saved.lens || 'months',
    open: new Set(), noteOpen: new Set(), noteDraft: new Map(), undo: [], addKind: 'once', msg: '', found: null, review: null, prefs: null, backups: null, wishTag: '', miscKind: '', miscSub: '', spendCat: '',
    last: { budget: 'month', ...(saved.last || {}), wish: saved.last?.wish === 'wishyear' ? 'wishyear' : 'wishcats' }, styleOpen: false,
    style: { density: st.density === 'compact' ? 'compact' : 'roomy', accent: Object.hasOwn(ACCENTS, st.accent) ? st.accent : 'green', glow: st.glow !== false, size: SIZES.includes(st.size) ? st.size : 1 },
  };
  const keepUi = () => ls.set('hs-budget-ui', JSON.stringify({ tab: S.tab, archived: S.archived, lens: S.lens, last: S.last, style: S.style }));

  // ---------------- the data ----------------
  let queue = Promise.resolve();
  const looksRight = (d) => d && Array.isArray(d.cats) && Array.isArray(d.items);
  async function load() {
    let d = null;
    if (H) { try { d = await H.call('budgetGet'); } catch {} }
    S.app = looksRight(d);
    if (!S.app) {
      try { d = JSON.parse(ls.get(LS)); } catch { d = null; }
      if (!looksRight(d)) d = (window.HSWEB || window.HS_BUDGET_DEMO) && window.hsBudgetSample ? window.hsBudgetSample(today()) : B.empty();
    }
    S.data = B.clean(d);
    draw();
  }
  function store(next) {
    S.data = next;
    if (!ls.set(LS, JSON.stringify(next))) say('This browser would not save that.', true);
  }
  // one change; they are done one after another so quick taps never overtake each other
  function change(op, { quiet = false, merge = '' } = {}) {
    queue = queue.then(async () => {
      const before = S.data;
      try {
        if (S.app) S.data = B.clean(await H.call('budgetOp', op));
        else store(B.apply(S.data, op));
        if (!/^(cat\.collapse|misc\.ensure)$/.test(op.op) && op.collapsed === undefined) { if (!merge || S.mergeKey !== merge) { S.undo.push(before); if (S.undo.length > 30) S.undo.shift(); } S.mergeKey = merge; }
        if (!quiet) S.msg = '';
      } catch (e) { say(plain(e), true); }
      draw();
    });
    return queue;
  }
  async function putAll(next) {
    if (S.app) S.data = B.clean(await H.call('budgetPut', next));
    else store(B.clean(next));
    draw();
  }
  const plain = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
  let sayTimer = 0;
  function say(text, bad) {
    S.msg = text;
    const el = $('.bz-msg');
    if (el) { el.textContent = text; el.classList.toggle('bad', !!bad); }
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => { S.msg = ''; if ($('.bz-msg')) $('.bz-msg').textContent = ''; }, 7000);
  }

  // ---------------- small pieces ----------------
  const btn = (act, label, title, extra = '', cls = '') => `<button class="bz-b ${cls}" data-act="${act}" title="${esc(title || '')}" ${extra}>${label}</button>`;
  const opt = (v, label, sel) => `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(label)}</option>`;
  // three-part bar: bought | still to buy | free, against the cap (or what is planned when there is no cap)
  // drawn as a 20-segment meter (page.css); pace = how far through the month today is (0..1): a tick where spending
  // "should" be if it ran evenly, only on things that are per month
  function bar(spent, planned, cap, pace = null) {
    const base = Math.max(cap || 0, planned, 1), p = (v) => `${Math.max(0, Math.min(100, (v / base) * 100)).toFixed(1)}%`;
    const tick = pace != null && cap ? `<u class="pace" style="left:${p(cap * Math.min(1, pace))}" title="today's pace: ${money(cap * Math.min(1, pace))}"></u>` : '';
    return `<span class="bz-bar${cap != null && planned > cap + 0.004 ? ' over' : ''}"><i class="s" style="width:${p(spent)}"></i><i class="p" style="width:${p(Math.max(0, planned - spent))}"></i>${tick}</span>`;
  }
  // how far through the shown month today is (0 for a month still to come, 1 for one that is over)
  const paceOf = (m) => (m.days ? m.day / m.days : null);
  // RUNWAY: what is left after the bills still coming, divided by the day-to-day spending logged so far this month.
  // Every figure comes from the month summary; nothing is guessed.
  function runway(m) {
    const big = `<button class="bz-ro-big${m.left != null && m.left < 0 ? ' bad' : ''}" data-act="ring" title="Change how much you can spend a month">${m.left == null ? '—' : money(m.left)}</button>`;
    if (m.limit == null) return `<div class="bz-ro"><span class="bz-lbl">LEFT THIS MONTH</span>${big}<span class="bz-ro-line">Set how much you can spend a month to see what is left and how long it lasts.</span></div>`;
    const toEnd = m.days - m.day, burn = m.day > 0 ? m.logged / m.day : 0;
    let led = 'ok', line;
    if (m.left < 0) { led = 'bad'; line = `OVER BY ${money(-m.left)}`; }
    else if (m.day === 0) line = 'MONTH NOT STARTED';
    else if (m.day >= m.days) line = 'MONTH CLOSED';
    else if (burn < 0.01) line = `NO DAY-TO-DAY SPENDING LOGGED · ${toEnd} DAYS TO GO`;
    else {
      const days = Math.floor(m.left / burn);
      if (days < toEnd) led = 'bad';
      line = `RUNWAY <b>${days >= 1000 ? '999+' : days} D</b> AT ${money(burn)}/DAY · ${toEnd} D TO MONTH END`;
    }
    return `<div class="bz-ro"><span class="bz-lbl">LEFT THIS MONTH <i class="bz-led ${led}"></i></span>${big}<span class="bz-ro-line">${line}</span>
      ${bar(m.spent, m.spent + m.coming, m.limit, paceOf(m))}
      <span class="bz-ro-scale"><span>SPENT ${money(m.spent)}</span><span>COMING ${money(m.coming)}</span><span>OF ${money(m.limit)}</span></span></div>`;
  }
  // a small ledger of label / figure pairs (instead of boxed tiles)
  const kv = (pairs) => `<dl class="bz-kv">${pairs.filter(Boolean).map(([k, v, cls]) => `<dt>${k}</dt><dd class="${cls || ''}">${v}</dd>`).join('')}</dl>`;
  const stat = (label, value, cls = '') => `<div class="bz-stat ${cls}"><span>${label}</span><b>${value}</b></div>`;
  const catOptions = (sel, none = '(no category)', skip = null, side = null) => {
    const out = [opt('', none, sel || '')], skipped = new Set(skip ? B.subtree(S.data, skip) : []);
    const walk = (parent, depth) => B.kidsOf(S.data, parent).forEach((c) => {
      if (skipped.has(c.id) || (c.archived && c.id !== sel) || (side && !parent && B.sideOf(S.data, c.id) !== side)) return;
      out.push(opt(c.id, `${'· '.repeat(depth)}${c.name}`, sel));
      walk(c.id, depth + 1);
    });
    walk(null, 0);
    return out.join('');
  };
  const years = () => {
    const now = Number(today().slice(0, 4)), set = new Set([now, now + 1, S.year]);
    S.data.items.forEach((i) => { if (i.year) set.add(i.year); if (i.start) set.add(B.yearOf(i.start)); });
    S.data.spend.forEach((s) => set.add(B.yearOf(s.date)));
    return [...set].sort();
  };
  // where a one-time thing sits: a month, the year's wishlist, or "someday"
  const whenOptions = (i) => {
    const v = i.month || (i.year ? `y${i.year}` : 'someday');
    const y = i.year || S.year, list = [opt(`y${y}`, `wishlist ${y}`, v), opt('someday', 'someday (not in the plan)', v)];
    for (const yy of [...new Set([y, S.year, S.year + 1])].sort()) for (const m of B.monthsOfYear(yy)) list.push(opt(m, monthName(m), v));
    return list.join('');
  };
  const scheduleFrom = (id, v) => ({ op: 'schedule', id, month: B.isMonth(v) ? v : null, year: /^y\d{4}$/.test(v) ? Number(v.slice(1)) : null });
  const tagChips = (i) => {
    const t = i.tags, out = [];
    if (t.want) out.push(`want ${dayName(t.want)}`);
    if (t.by) out.push(`buy by ${dayName(t.by)}`);
    if (t.after) out.push(`not before ${dayName(t.after)}`);
    if (t.when) out.push(B.WHEN[t.when].toLowerCase());
    return out.map((x) => `<em class="bz-tag">${esc(x)}</em>`).join('');
  };

  // ---------------- a note on any item (same field as item.note: a longer note, links shown safely) ----------------
  // text stays text: split on web addresses, escape every piece, and only http / https become links
  function linkNote(t) {
    return String(t ?? '').split(/(https?:\/\/[^\s<>"'`]+)/g).map((p, n) => {
      if (n % 2 === 0) return esc(p);
      const m = /^(.*?)([.,;:!?)\]]*)$/.exec(p);
      let ok = false;
      try { const u = new URL(m[1]); ok = u.protocol === 'http:' || u.protocol === 'https:'; } catch {}
      return ok ? `<a class="bz-link" href="${esc(m[1])}" target="_blank" rel="noopener noreferrer">${esc(m[1])}</a>${esc(m[2])}` : esc(p);
    }).join('');
  }
  const noteOf = (i) => (S.noteDraft.has(i.id) ? S.noteDraft.get(i.id) : i.note);
  const noteBtn = (i) => btn('note', i.note || S.noteDraft.get(i.id) ? '✎ NOTE' : '+ NOTE', i.note ? 'Read or change the note on this one' : 'Add a note to this one (as long as you like; links work)', `data-id="${i.id}"`, `bz-notebtn${i.note ? ' has' : ''}${S.noteOpen.has(i.id) ? ' on' : ''}`);
  const noteBox = (i) => S.noteOpen.has(i.id)
    ? `<div class="bz-notebox"><textarea data-act="notearea" data-id="${i.id}" data-k="nota-${i.id}" rows="3" maxlength="2000" placeholder="A note, a reason, a link…">\n${esc(noteOf(i))}</textarea><small>Saves as you type. Esc or Ctrl+Enter closes it.</small></div>`
    : i.note ? `<div class="bz-notetext" data-act="note" data-id="${i.id}" title="Click to change the note">${linkNote(i.note)}</div>` : '';
  let noteTimers = {};
  // save what is typed now (never loses text: the draft stays until the box is closed, and a redraw puts it back)
  function flushNote(id) {
    clearTimeout(noteTimers[id]);
    const i = S.data && thing(id);
    if (!i || !S.noteDraft.has(id)) return Promise.resolve();
    const v = S.noteDraft.get(id);
    if (B.longText(v) === i.note) return Promise.resolve();
    return change({ op: 'item.set', id, patch: { note: v } }, { quiet: true, merge: 'note-' + id });
  }
  function closeNote(id) {
    clearTimeout(noteTimers[id]);
    flushNote(id).then(() => {
      // the save did not go through: keep the box open with the typed text instead of throwing it away
      const i = S.data && thing(id), v = S.noteDraft.get(id);
      if (i && v !== undefined && B.longText(v) !== i.note) { S.noteOpen.add(id); draw(); return; }
      S.mergeKey = ''; S.noteOpen.delete(id); S.noteDraft.delete(id); draw();
    });
  }

  // ---------------- the frame ----------------
  function draw() {
    if (!S.data) return;
    S.drawing = true;
    const el = document.activeElement, key = el && root.contains(el) ? el.dataset.k : null;
    const sel = key && typeof el.selectionStart === 'number' ? [el.selectionStart, el.selectionEnd] : null;
    const old = $('.bz-body'), scroll = old && old.dataset.tab === S.tab ? old.scrollTop : 0, page = root.closest('main'), pageTop = page?.scrollTop;
    const typed = [...root.querySelectorAll('[data-draft]')].map((x) => [x.dataset.draft, x.value]); // half-typed new entries survive
    const y = B.yearSummary(S.data, S.year), part = partOf(S.tab), P = PARTS.find((p) => p[0] === part);
    const sty = S.style, a = ACCENTS[sty.accent];
    root.innerHTML = `
      <div class="bz ${sty.density}${sty.glow ? '' : ' noglow'}" data-accent="${sty.accent}" style="--bz-g:${a};--bz-zoom:${sty.size}">
        <div class="bz-top">
          <span class="bz-brand">&gt; BUDGET<span class="bz-cur">_</span></span>
          <nav class="bz-parts">${PARTS.map(([id, label, hint]) => `<button class="bz-part${part === id ? ' on' : ''}" data-act="tab" data-id="${id === 'budget' ? S.last.budget : id === 'wish' ? S.last.wish : id}" title="${esc(hint)}">${label}<small>${hint}</small></button>`).join('')}</nav>
          <span class="bz-grow"></span>
          ${btn('style', '◐ STYLE', 'How the page looks: roomy or compact, colour, glow, text size', '', S.styleOpen ? 'on' : '')}
          ${btn('tab', '⚙ SETUP', 'Import from a note, reminders, save and restore', 'data-id="setup"', part === 'setup' ? 'on' : '')}
          ${btn('undo', '↶ UNDO', 'Take back the last change', S.undo.length ? '' : 'disabled')}
        </div>
        ${S.styleOpen ? styleBar() : ''}
        ${P && P[3].length > 1 || part === 'budget' || part === 'year' ? `<div class="bz-subbar">
          ${P && P[3].length > 1 ? `<nav class="bz-tabs">${P[3].map(([id, label]) => `<button class="bz-tab${S.tab === id ? ' on' : ''}" data-act="tab" data-id="${id}">${label}</button>`).join('')}</nav>` : ''}
          <span class="bz-grow"></span>
          ${part === 'budget' || part === 'year' || S.tab === 'wishyear' || S.tab === 'wishcats' ? `<label class="bz-year">YEAR <select data-act="year" data-k="year">${years().map((v) => opt(v, v, S.year)).join('')}</select></label>` : ''}
        </div>` : ''}
        ${part === 'budget' ? monthHead() : part === 'wish' ? wishHead() : ''}
        ${noteStrip()}
        <div class="bz-msg" role="status">${esc(S.msg)}</div>
        <div class="bz-body" data-tab="${S.tab}">${({ month: tabMonth, plan: tabPlan, wishcats: tabWishCats, wish: tabAreas, wishyear: tabWish, year: tabYear, bills: tabBills, spent: tabSpent, views: tabViews, setup: tabSetup })[S.tab](y)}</div>
      </div>`;
    for (const [k, v] of typed) { const x = root.querySelector(`[data-draft="${k}"]`); if (x && v && (x.tagName !== 'SELECT' || [...x.options].some((o) => o.value === v))) x.value = v; }
    const body = $('.bz-body');
    body.scrollTop = scroll;
    if (page && pageTop != null) page.scrollTop = pageTop;
    if (key) { const x = root.querySelector(`[data-k="${CSS.escape(key)}"]`); if (x) { x.focus({ preventScroll: true }); if (sel && x.setSelectionRange) try { x.setSelectionRange(...sel); } catch {} } }
    S.drawing = false;
    if (S.tab === 'views') drawLens();
  }

  // ---------------- the two allotments, kept apart ----------------
  // MONTHLY BUDGET: how much can be spent each month (the middle of THIS MONTH and of the phone)
  function monthHead() {
    const m = B.monthSummary(S.data, S.month, today()), per = S.data.perMonth;
    return `<div class="bz-head">
      <div class="bz-stats">
        <div class="bz-stat total"><span>I CAN SPEND A MONTH</span><input data-act="permonth" data-k="permonth-head" value="${per ?? ''}" placeholder="$ set it" inputmode="decimal" title="Your monthly amount. The WISH LIST has its own total"></div>
        ${stat(`SPENT IN ${monthName(S.month).toUpperCase()}`, money(m.spent))}
        ${stat('STILL COMING', money(m.coming))}
        ${stat('LEFT THIS MONTH', m.left == null ? '—' : money(m.left), m.left != null && m.left < 0 ? 'bad' : 'hot')}
        ${stat('× 12 MONTHS', per == null ? '—' : money(per * 12))}
      </div>
      ${per != null ? bar(m.spent, m.spent + m.coming, per, paceOf(m)) : '<p class="bz-dim">Type how much you can spend a month above. The wish list total is kept apart from it.</p>'}
    </div>`;
  }
  // WISH LIST: the year's total and what its categories hold, like the old notes budget block
  function wishHead() {
    const w = B.wishSummary(S.data, S.year);
    return `<div class="bz-head">
      <div class="bz-stats">
        <div class="bz-stat total"><span>WISH LIST TOTAL ${S.year}</span><input data-act="total" data-k="total" value="${w.total ?? ''}" placeholder="$ set a total" inputmode="decimal" title="What you set aside for the wish list this year. Kept apart from the monthly amount"></div>
        ${stat('ASSIGNED', money(w.assigned), w.over ? 'bad' : '')}
        ${stat('NOT ASSIGNED YET', w.unassigned == null ? '—' : money(w.unassigned), w.over ? 'bad' : 'hot')}
        ${stat('BOUGHT', money(w.spent))}
        ${stat('LEFT TO SPEND', w.left == null ? '—' : money(w.left), w.left != null && w.left < 0 ? 'bad' : '')}
      </div>
      ${bar(w.spent, w.assigned, w.total)}
      ${w.over ? `<p class="bz-warn">Your wish list categories add up to ${money(w.assigned - w.total)} more than the total.</p>` : ''}
    </div>`;
  }

  // ---------------- THIS MONTH ----------------
  const monthNav = () => `<div class="bz-mnav">${btn('month', '‹', 'Month before', 'data-step="-1"')}<b>${monthName(S.month)}</b>${btn('month', '›', 'Month after', 'data-step="1"')}${S.month === today().slice(0, 7) ? '' : btn('month-now', 'BACK TO NOW', 'This month')}</div>`;
  function occRow(r) {
    const i = r.item, paid = r.state === 'paid';
    return `<li class="bz-line${paid ? ' done' : ''}${S.noteOpen.has(i.id) || i.note ? ' hasnote' : ''}" data-id="${i.id}">
      <input type="checkbox" data-act="pay" data-id="${i.id}" data-m="${r.month}" data-k="pay-${i.id}-${r.month}" ${paid ? 'checked' : ''} title="${paid ? 'Take the tick off' : 'Tick when it is paid / bought'}">
      <span class="bz-what"><b>${esc(i.name)}</b><small>${esc(B.catPath(S.data, i.cat).join(' / '))}${i.kind === 'monthly' ? ' · every month' : ''}${i.side === 'want' ? ' · want' : ''}</small>${tagChips(i)}</span>
      <span class="bz-money">${money(r.price)}</span>
      ${noteBtn(i)}
      ${paid ? '' : i.kind === 'monthly'
        ? btn('skip', 'SKIP', 'Leave this one month out', `data-id="${i.id}" data-m="${r.month}"`)
        : btn('unschedule', 'BACK TO WISH LIST', 'Take it off this month', `data-id="${i.id}"`)}
      ${noteBox(i)}
    </li>`;
  }
  function tabMonth() {
    const m = B.monthSummary(S.data, S.month, today()), a = B.affordable(S.data, S.month, today());
    const skipped = B.rowsForYear(S.data, B.yearOf(S.month)).filter((r) => r.month === S.month && r.state === 'skipped');
    const base = Math.max(m.spent + m.coming + Math.max(0, m.left || 0), 1);
    const upcoming = m.upcoming.map(occRow).join('') || '<li class="bz-empty">Nothing else is planned for this month.</li>';
    const fits = a.list.filter((w) => w.fits && !w.wait).slice(0, 8);
    return `${monthNav()}
      <div class="bz-cols">
        <section class="bz-card hero">
          ${runway(m)}
          ${kv([['SPENT', money(m.spent)], ['STILL COMING', money(m.coming)], ['MISC', money(m.misc)], m.day && m.day < m.days ? ['DAYS LEFT', m.days - m.day] : null])}
          <label class="bz-field">I can spend per month <input data-act="permonth" data-k="permonth" data-field value="${S.data.perMonth ?? ''}" placeholder="$ (optional)" inputmode="decimal"></label>
          ${m.caps.length ? `<span class="bz-lbl">CAPS · TICK = TODAY'S PACE</span>` : ''}${m.caps.map((c) => `<div class="bz-cap${c.over ? ' over' : ''}"><span class="bz-capn">${esc(c.name)}</span><span class="bz-capv">${money(c.used)} / ${money(c.cap)}</span>${bar(c.used, c.used, c.cap, paceOf(m))}<span class="bz-capp">${c.over ? `<em class="bad">OVER ${money(-c.free)}</em>` : c.cap ? `${Math.round((c.used / c.cap) * 100)}%` : ''}</span></div>`).join('')}
        </section>
        <section class="bz-card">
          <h3>COMING UP</h3><ul class="bz-list">${upcoming}</ul>
          ${skipped.length ? `<p class="bz-dim">Skipped this month: ${skipped.map((r) => `${esc(r.item.name)} ${btn('unskip', 'PUT BACK', '', `data-id="${r.item.id}" data-m="${S.month}"`)}`).join(' ')}</p>` : ''}
          ${m.paid.length ? `<h3>DONE</h3><ul class="bz-list">${m.paid.map(occRow).join('')}</ul>` : ''}
        </section>
        <section class="bz-card">
          <h3>SPENT THIS MONTH <small>${money(m.logged)} logged</small></h3>
          <ul class="bz-list">${m.spend.filter((s) => B.live(S.data, s)).slice(0, 5).map((s) => `<li class="bz-line"><span class="bz-what"><b>${esc(s.note || s.kind || 'Spent')}</b><small>${dayName(s.date)} · ${esc(B.catPath(S.data, s.cat).join(' / ') || 'Miscellaneous')}</small></span><span class="bz-money">${money(s.amount)}</span></li>`).join('') || '<li class="bz-empty">Nothing logged yet this month.</li>'}</ul>
          ${btn('tab', '+ I JUST SPENT…', 'Open SPENT to add or edit spending', 'data-id="spent"', 'go')}
          <h3>WHAT FITS FROM THE WISH LIST</h3>
          <ul class="bz-list">${fits.map((w) => `<li class="bz-line"><span class="bz-what"><b>${esc(w.item.name)}</b>${tagChips(w.item)}</span><span class="bz-money">${money(w.item.price)}</span>${btn('put', 'PUT IN THIS MONTH', '', `data-id="${w.item.id}"`)}</li>`).join('')
            || `<li class="bz-empty">${a.room == null ? 'Set how much you can spend a month to see what fits.' : 'Nothing on the wishlist fits what is left.'}</li>`}</ul>
        </section>
      </div>`;
  }

  // ---------------- the quick "I spent" form ----------------
  const areaOptions = (sel, none = '— no area —') => [opt('', none, sel || ''), ...S.data.areas.filter((a) => !a.archived || a.id === sel).map((a) => opt(a.id, a.name, sel))].join('');
  function spendForm() {
    const kinds = S.data.kinds, kind = kinds.find((k) => k.name === S.miscKind) || kinds[0];
    return `<form class="bz-spend" data-form="spend">
      <label class="bz-f amt"><span>HOW MUCH</span><input data-draft="amt" data-k="amt" name="amount" inputmode="decimal" placeholder="$ 0.00" autocomplete="off"></label>
      <label class="bz-f wide"><span>ON WHAT</span><input data-draft="note" data-k="note" name="note" placeholder="tacos after the gig, XLR cables…" maxlength="200" autocomplete="off"></label>
      <label class="bz-f"><span>COMES OUT OF</span><select name="cat" data-draft="cat" data-k="cat" title="The budget category it counts in. Miscellaneous = everyday spending outside the plan">${catOptions(S.data.miscCat, 'Miscellaneous (other spending)')}</select></label>
      <label class="bz-f"><span>KIND</span><select name="kind" data-act="kind" data-k="kind" title="What sort of spending">${kinds.map((k) => opt(k.name, k.name, kind?.name)).join('')}</select></label>
      <label class="bz-f"><span>MORE EXACTLY</span><select name="sub" data-draft="sub" data-k="sub"><option value="">—</option>${(kind?.subs || []).map((s) => opt(s, s, '')).join('')}</select></label>
      <label class="bz-f"><span>ALSO COUNTS TOWARD</span><select name="area" data-draft="area" data-k="area" title="A WISH LIST area this money goes toward (optional). It still counts only once">${areaOptions('')}</select></label>
      <label class="bz-f"><span>DAY</span><input type="date" data-draft="date" data-k="date" name="date" value="${today()}"></label>
      <button class="bz-b go big" type="submit">ADD</button>
    </form>`;
  }

  // ---------------- PLAN ----------------
  function itemRow(i, depth, y) {
    const dead = !B.live(S.data, i), open = S.open.has(i.id), monthly = i.kind === 'monthly';
    const occ = B.occurrences(i, S.year);
    if (!monthly && !i.bought && i.year && i.year !== S.year) return ''; // another year's thing
    if (!monthly && i.bought && !occ.length) return '';
    if (monthly && !occ.length && i.start.slice(0, 4) > String(S.year)) return '';
    const yearTotal = occ.reduce((t, r) => t + r.price, 0);
    return `<div class="bz-item${dead ? ' archived' : ''}${i.bought ? ' done' : ''}" style="--d:${depth}" data-drag="item" data-id="${i.id}">
      <div class="bz-row">
        <span class="bz-grip" draggable="true" title="Drag to move">⠿</span>
        ${monthly ? '<span class="bz-rep" title="Every month">↻</span>' : `<input type="checkbox" data-act="buy" data-id="${i.id}" data-k="buy-${i.id}" ${i.bought ? 'checked' : ''} title="Tick when you have bought it">`}
        <input class="bz-name" data-act="iname" data-id="${i.id}" data-k="iname-${i.id}" data-field value="${esc(i.name)}" maxlength="120">
        <input class="bz-amt" data-act="iprice" data-id="${i.id}" data-k="iprice-${i.id}" data-field value="${i.price}" inputmode="decimal" title="${monthly ? 'Each month' : 'Price'}">
        ${monthly
          ? `<span class="bz-whenl">a month · ${money(yearTotal)} in ${S.year}</span>`
          : i.bought ? `<span class="bz-whenl">bought ${i.bought.date ? dayName(i.bought.date) : S.year}</span>`
          : `<select class="bz-when" data-act="when" data-id="${i.id}" data-k="when-${i.id}">${whenOptions(i)}</select>`}
        <button class="bz-side ${i.side}" data-act="side" data-id="${i.id}" title="Something I budget for, or something I want">${i.side === 'want' ? 'WANT' : 'BUDGET'}</button>
        ${noteBtn(i)}
        ${btn('open', open ? '▾' : '▸', monthly ? 'Months and details' : 'Details', `data-id="${i.id}"`)}
        ${btn('archive', i.archived ? 'UN-ARCHIVE' : 'ARCHIVE', 'Archived things stay visible but stop counting', `data-what="item" data-id="${i.id}"`)}
      </div>
      <div class="bz-tags">${tagChips(i)}</div>${noteBox(i)}
      ${open ? itemDetails(i, occ) : ''}
    </div>`;
  }
  function itemDetails(i, occ) {
    const monthly = i.kind === 'monthly';
    const date = (k, label) => `<label>${label}<input type="date" data-act="tag" data-tag="${k}" data-id="${i.id}" data-k="tag-${k}-${i.id}" value="${i.tags[k] || ''}"></label>`;
    return `<div class="bz-details">
      <div class="bz-grid">
        <label>Repeats<select data-act="repeat" data-id="${i.id}" data-k="repeat-${i.id}">${opt('once', 'one time', i.kind)}${opt('monthly', 'every month', i.kind)}</select></label>
        <label>Category<select data-act="icat" data-id="${i.id}" data-k="icat-${i.id}">${catOptions(i.cat)}</select></label>
        <label>Wish list area<select data-act="iarea" data-id="${i.id}" data-k="iarea-${i.id}">${areaOptions(i.area)}</select></label>
        ${monthly ? `<label>From<input type="month" data-act="start" data-id="${i.id}" data-k="start-${i.id}" value="${i.start}"></label>
          <label>Until (empty = ongoing)<input type="month" data-act="end" data-id="${i.id}" data-k="end-${i.id}" value="${i.end || ''}"></label>
          <label>Due on day (optional)<select data-act="due" data-id="${i.id}" data-k="due-${i.id}">${opt('', '—', i.due || '')}${Array.from({ length: 31 }, (_, n) => opt(n + 1, n + 1, i.due)).join('')}</select></label>` : ''}
        ${!monthly && i.bought ? `<label>Bought on<input type="date" data-act="bdate" data-id="${i.id}" data-k="bdate-${i.id}" value="${i.bought.date || ''}"></label>
          <label>Paid<input data-act="bprice" data-id="${i.id}" data-k="bprice-${i.id}" data-field value="${i.bought.price}" inputmode="decimal"></label>` : ''}
        ${date('want', 'I want to buy it on')}${date('by', 'Buy by')}${date('after', 'Don’t buy before')}
        <label>Some time<select data-act="tag" data-tag="when" data-id="${i.id}" data-k="tag-when-${i.id}">${opt('', '—', i.tags.when || '')}${Object.entries(B.WHEN).map(([k, v]) => opt(k, v, i.tags.when)).join('')}</select></label>
      </div>
      ${monthly ? `<div class="bz-months">${occ.map((r) => `<div class="bz-mo ${r.state}">
          <b>${MONTHS[Number(r.month.slice(5)) - 1]}</b>
          <input data-act="oprice" data-id="${i.id}" data-m="${r.month}" data-k="oprice-${i.id}-${r.month}" data-field value="${r.state === 'skipped' ? '' : r.price}" inputmode="decimal" title="Price for just this month">
          <label><input type="checkbox" data-act="pay" data-id="${i.id}" data-m="${r.month}" data-k="opay-${i.id}-${r.month}" ${r.state === 'paid' ? 'checked' : ''}> paid</label>
          ${btn(r.state === 'skipped' ? 'unskip' : 'skip', r.state === 'skipped' ? 'PUT BACK' : 'SKIP', '', `data-id="${i.id}" data-m="${r.month}"`)}
        </div>`).join('') || `<p class="bz-dim">No months in ${S.year}.</p>`}</div>` : ''}
      <div class="bz-del">${btn('del', 'DELETE FOR GOOD', 'Press twice. Archive keeps it visible instead', `data-what="item" data-id="${i.id}"`, 'danger')}</div>
    </div>`;
  }
  function catBlock(c, depth, y) {
    const archived = c.archived || B.catArchived(S.data, c.id);
    if (archived && !S.archived) return '';
    const r = y.cats.get(c.id), cap = B.capFor(c, S.year);
    const status = !r ? 'archived · not counted'
      : c.per === 'month' ? (cap == null ? 'no cap' : r.over ? `<em class="bad">over in ${r.overMonths.map((m) => MONTHS[Number(m.slice(5)) - 1]).join(', ')}</em>` : 'inside the monthly cap')
      : cap == null ? 'no cap yet' : r.over ? `<em class="bad">OVER by ${money(-r.free)}</em>` : `${money(r.free)} free`;
    const items = B.itemsOf(S.data, c.id).filter((i) => S.archived || !i.archived);
    const kids = B.kidsOf(S.data, c.id);
    return `<div class="bz-cat${depth ? '' : ' top'}${archived ? ' archived' : ''}${r?.over ? ' over' : ''}" style="--d:${depth}" data-drag="cat" data-id="${c.id}">
      <div class="bz-row head">
        <span class="bz-grip" draggable="true" title="Drag to move">⠿</span>
        ${btn('fold', c.collapsed ? '▸' : '▾', c.collapsed ? 'Open' : 'Fold away', `data-id="${c.id}"`, 'fold')}
        <input class="bz-name" data-act="cname" data-id="${c.id}" data-k="cname-${c.id}" data-field value="${esc(c.name)}" maxlength="120">
        <input class="bz-amt" data-act="cap" data-id="${c.id}" data-k="cap-${c.id}" data-field value="${cap ?? ''}" placeholder="$ cap" inputmode="decimal" title="The most this one may use">
        <select data-act="per" data-id="${c.id}" data-k="per-${c.id}" title="Is the cap for the year or for each month?">${opt('year', `in ${S.year}`, c.per)}${opt('month', 'a month', c.per)}</select>
        ${btn('add-item', '+ ITEM', 'Add something here', `data-id="${c.id}"`)}
        ${btn('add-cat', '+ SUB', 'Add a sub-category inside this one', `data-id="${c.id}"`)}
        ${btn('archive', c.archived ? 'UN-ARCHIVE' : 'ARCHIVE', 'Archived things stay visible but stop counting', `data-what="cat" data-id="${c.id}"`)}
        ${btn('del', '✕', 'Delete this and everything in it (press twice)', `data-what="cat" data-id="${c.id}"`, 'danger')}
      </div>
      <div class="bz-sum">${r ? bar(r.spent, c.per === 'month' ? r.planned : r.assigned, c.per === 'month' ? null : cap) : ''}
        <span>${r ? `spent <b>${money(r.spent)}</b> · planned <b>${money(r.planned)}</b>${cap != null && c.per === 'year' ? ` of <b>${money(cap)}</b>` : ''} · ` : ''}${status}</span></div>
      ${c.collapsed ? `<div class="bz-folded">${kids.length ? `${kids.length} sub · ` : ''}${items.length} item${items.length === 1 ? '' : 's'}</div>`
        : `${items.map((i) => itemRow(i, depth + 1, y)).join('')}${kids.map((k) => catBlock(k, depth + 1, y)).join('')}`}
    </div>`;
  }
  function tabPlan(y) { return catTab(y, 'month'); }
  function tabWishCats(y) { return catTab(y, 'wish'); }
  function catTab(y, side) {
    const month = side === 'month';
    const loose = month ? B.itemsOf(S.data, null).filter((i) => S.archived || !i.archived) : [];
    const tops = B.kidsOf(S.data, null).filter((c) => B.sideOf(S.data, c.id) === side).map((c) => catBlock(c, 0, y)).join('');
    return `
      <form class="bz-add" data-form="item">
        <b>ADD</b>
        <input data-draft="n" data-k="n" name="name" placeholder="${month ? 'what (groceries, gas, phone…)' : 'what (monitor, LED strips, rug…)'}" maxlength="120" autocomplete="off">
        <input data-draft="p" data-k="p" name="price" placeholder="$ price" inputmode="decimal" autocomplete="off">
        <select name="cat" data-draft="c" data-k="c">${catOptions('', '(no category)', null, side)}</select>
        <select name="kind" data-act="addkind" data-k="addkind">${opt('once', 'one time', S.addKind)}${opt('monthly', 'every month', S.addKind)}</select>
        ${S.addKind === 'monthly'
          ? `<label>from <input type="month" name="start" data-draft="s" data-k="s" value="${S.month}"></label>`
          : `<select name="when" data-draft="w" data-k="w">${opt(`y${S.year}`, `wishlist ${S.year}`, '')}${opt('someday', 'someday', '')}${B.monthsOfYear(S.year).map((m) => opt(m, monthName(m), '')).join('')}</select>`}
        <select name="side" data-draft="sd" data-k="sd">${opt('budget', 'I budget for it', month ? 'budget' : 'want')}${opt('want', 'I want it', month ? 'budget' : 'want')}</select>
        <button class="bz-b go" type="submit">ADD</button>
      </form>
      <div class="bz-tools">
        ${btn('add-cat', '+ CATEGORY', month ? 'A new monthly category (food, gas, fun money…)' : 'A new wish list category: an area of life you plan for', `data-id="" data-per="${month ? 'month' : 'year'}"`, 'go')}
        ${btn('fold-all', 'FOLD ALL', 'Fold every category', 'data-on="1"')}
        ${btn('fold-all', 'OPEN ALL', 'Open every category', 'data-on=""')}
        <label class="bz-switch"><input type="checkbox" data-act="showarch" data-k="showarch" ${S.archived ? 'checked' : ''}> show archived</label>
        <span class="bz-dim">Drag ⠿ to reorder. Drop on a category’s name to put something inside it.</span>
      </div>
      <div class="bz-tree">
        ${tops}
        ${loose.length ? `<div class="bz-cat top" data-drag="loose"><div class="bz-row head"><b>NOT IN A CATEGORY</b></div>${loose.map((i) => itemRow(i, 1, y)).join('')}</div>` : ''}
        ${!tops && !loose.length ? `<p class="bz-empty">${month ? 'No monthly categories yet. Press + CATEGORY (food, gas, fun money…). A category with a cap “a month” lives here; one with a cap for the year lives in the WISH LIST.' : 'No wish list categories yet. Press + CATEGORY for each area of life you plan for, or open SETUP to bring in a budget from your notes.'}</p>` : ''}
      </div>`;
  }

  // ---------------- WISH LIST > BY YEAR (the year's wishlist and the month strip) ----------------
  function tabWish() {
    const all = B.wishlist(S.data, S.year).filter((i) => !S.wishTag || (S.wishTag === 'dated' ? i.tags.want || i.tags.by || i.tags.after : i.tags.when === S.wishTag));
    const group = (title, list, hint) => `<section class="bz-card"><h3>${title} <small>${money(list.reduce((t, i) => t + i.price, 0))}</small></h3><p class="bz-dim">${hint}</p>
      <ul class="bz-list">${list.map((i) => `<li class="bz-line wish" draggable="true" data-wish="${i.id}">
        <span class="bz-grip">⠿</span>
        <span class="bz-what"><b>${esc(i.name)}</b><small>${esc(B.catPath(S.data, i.cat).join(' / '))}</small>${tagChips(i)}</span>
        <button class="bz-side ${i.side}" data-act="side" data-id="${i.id}">${i.side === 'want' ? 'WANT' : 'BUDGET'}</button>
        <span class="bz-money">${money(i.price)}</span>
        ${btn('put', `PUT IN ${monthName(S.month).toUpperCase()}`, '', `data-id="${i.id}"`)}
        ${btn('someday', i.year == null ? `COUNT IN ${S.year}` : 'SOMEDAY', i.year == null ? 'Back into this year’s plan' : 'Park it: counted nowhere', `data-id="${i.id}"`)}
        ${btn('edit', 'DETAILS', 'Open it in PLAN', `data-id="${i.id}"`)}
      </li>`).join('') || '<li class="bz-empty">Empty.</li>'}</ul></section>`;
    const m = B.byMonth(S.data, S.year).months;
    return `
      <div class="bz-tools">${monthNav()}
        <label>Show <select data-act="wishtag" data-k="wishtag">${opt('', 'everything', S.wishTag)}${opt('dated', 'with a date', S.wishTag)}${Object.entries(B.WHEN).map(([k, v]) => opt(k, v.toLowerCase(), S.wishTag)).join('')}</select></label>
      </div>
      <p class="bz-dim">Drag a wish onto a month below, or press PUT IN.</p>
      <div class="bz-drops">${m.map((x) => `<div class="bz-drop${x.month === S.month ? ' on' : ''}" data-drop="${x.month}" data-act="pick-month" data-m="${x.month}"><b>${MONTHS[Number(x.month.slice(5)) - 1]}</b><small>${money(x.planned)}</small></div>`).join('')}</div>
      <div class="bz-cols two">
        ${group(`WISHLIST ${S.year}`, all.filter((i) => i.year === S.year), 'Part of this year’s plan, no month picked yet.')}
        ${group('SOMEDAY', all.filter((i) => i.year == null), 'Parked. Not counted in any total.')}
        ${all.some((i) => i.year && i.year < S.year) ? group('LEFT OVER FROM EARLIER YEARS', all.filter((i) => i.year && i.year < S.year), 'Not bought yet. They count in a new year only once you put them on a month.') : ''}
      </div>`;
  }

  // ---------------- MONTHLY: the bills that come back every month (rent, a card, dog food) ----------------
  const dueSelect = (attrs, sel) => `<label class="bz-due">due <select ${attrs} title="Day of the month it is due (optional)">${opt('', '—', sel || '')}${Array.from({ length: 31 }, (_, n) => opt(n + 1, n + 1, sel)).join('')}</select></label>`;
  function billRow(i) {
    const r = B.occurrences(i, B.yearOf(S.month)).find((x) => x.month === S.month), dead = !B.live(S.data, i);
    const paid = r?.state === 'paid', skipped = r?.state === 'skipped';
    const note = !r ? (i.start > S.month ? `starts ${monthName(i.start)}` : `ended ${monthName(i.end)}`)
      : skipped ? `skipped in ${monthName(S.month)}` : r.price !== i.price ? `${money(r.price)} in ${monthName(S.month)}` : '';
    return `<div class="bz-item bz-bill${dead ? ' archived' : ''}${paid ? ' done' : ''}${!r || skipped ? ' off' : ''}" data-id="${i.id}">
      <div class="bz-row">
        <input type="checkbox" data-act="pay" data-id="${i.id}" data-m="${S.month}" data-k="bpay-${i.id}" ${paid ? 'checked' : ''} ${!r || skipped || dead ? 'disabled' : ''} title="Tick when ${esc(monthName(S.month))} is paid">
        <input class="bz-name" data-act="iname" data-id="${i.id}" data-k="iname-${i.id}" data-field value="${esc(i.name)}" maxlength="120">
        <input class="bz-amt" data-act="iprice" data-id="${i.id}" data-k="iprice-${i.id}" data-field value="${i.price}" inputmode="decimal" title="Each month">
        <span class="bz-dim">a month</span>
        ${dueSelect(`data-act="due" data-id="${i.id}" data-k="due-${i.id}"`, i.due)}
        ${note ? `<em class="bz-tag">${esc(note)}</em>` : ''}
        ${r && !paid && !dead ? btn(skipped ? 'unskip' : 'skip', skipped ? 'PUT BACK' : 'SKIP', skipped ? '' : 'Leave this one month out', `data-id="${i.id}" data-m="${S.month}"`) : ''}
        ${noteBtn(i)}
        ${btn('edit', 'DETAILS', 'Open it in PLAN: end date, one month at a different price', `data-id="${i.id}"`)}
        ${btn('archive', i.archived ? 'UN-ARCHIVE' : 'ARCHIVE', 'Archived things stay visible but stop counting', `data-what="item" data-id="${i.id}"`)}
      </div>${noteBox(i)}
    </div>`;
  }
  function tabBills() {
    const d = S.data, y = B.yearOf(S.month);
    const mine = (id) => B.itemsOf(d, id).filter((i) => i.kind === 'monthly' && (S.archived || B.live(d, i)));
    const rows = d.items.filter((i) => i.kind === 'monthly' && B.live(d, i)).flatMap((i) => B.occurrences(i, y));
    const now = rows.filter((r) => r.month === S.month && r.state !== 'skipped');
    const sum = (list) => list.reduce((t, r) => t + r.price, 0);
    const group = (c, list) => `<div class="bz-cat top${c && B.catArchived(d, c.id) ? ' archived' : ''}" data-bills="${c ? c.id : ''}">
      <div class="bz-row head">
        ${c ? `<input class="bz-name" data-act="cname" data-id="${c.id}" data-k="cname-${c.id}" data-field value="${esc(c.name)}" maxlength="120">` : '<b class="bz-name">NOT IN A CATEGORY</b>'}
        ${c && c.parent ? `<span class="bz-dim">in ${esc(B.catPath(d, c.parent).join(' / '))}</span>` : ''}
        <span class="bz-money">${money(sum(now.filter((r) => (r.item.cat || null) === (c ? c.id : null))))} a month</span>
        ${btn('add-bill', '+ ITEM', 'Add a monthly bill here', `data-id="${c ? c.id : ''}"`)}
      </div>
      ${list.map(billRow).join('') || '<p class="bz-folded">Nothing in here yet. Press + ITEM.</p>'}
    </div>`;
    // a category shows here when it holds a monthly bill, or when it is brand new (still empty)
    const groups = [];
    const walk = (parent) => B.kidsOf(d, parent).forEach((c) => {
      const list = mine(c.id), fresh = !B.itemsOf(d, c.id).length && !B.kidsOf(d, c.id).length && !B.catArchived(d, c.id) && c.id !== d.miscCat && !d.spend.some((x) => x.cat === c.id);
      if (list.length || fresh) groups.push(group(c, list));
      walk(c.id);
    });
    walk(null);
    const loose = mine(null);
    if (loose.length) groups.push(group(null, loose));
    const paid = now.filter((r) => r.state === 'paid');
    return `${monthNav()}
      <div class="bz-hero-stats wide">${stat('EVERY MONTH', money(sum(now)))}${stat('PAID', money(sum(paid)))}${stat('STILL TO PAY', money(sum(now) - sum(paid)), 'hot')}${stat(`ALL OF ${y}`, money(sum(rows)))}</div>
      <form class="bz-add" data-form="bill">
        <b>ADD A MONTHLY BILL</b>
        <input data-draft="bn" data-k="bn" name="name" placeholder="what (rent, credit card, dog food…)" maxlength="120" autocomplete="off">
        <input data-draft="bp" data-k="bp" name="price" placeholder="$ a month" inputmode="decimal" autocomplete="off">
        <select name="cat" data-draft="bc" data-k="bc" title="Which category it goes in">${catOptions('')}</select>
        ${dueSelect('name="due" data-draft="bd" data-k="bd"', '')}
        <button class="bz-b go" type="submit">ADD</button>
      </form>
      <div class="bz-tools">
        ${btn('add-cat', '+ CATEGORY', 'A new category for monthly bills', 'data-id=""')}
        <label class="bz-switch"><input type="checkbox" data-act="showarch" data-k="showarch" ${S.archived ? 'checked' : ''}> show archived</label>
        <span class="bz-dim">Tick a bill when it is paid for ${esc(monthName(S.month))}. Each bill counts in every month of the year’s plan.</span>
      </div>
      <div class="bz-tree">${groups.join('') || '<p class="bz-empty">No monthly bills yet. Type one above and press ADD, or press + CATEGORY to make a group first (Home, Pets, Cards…).</p>'}</div>`;
  }

  // ---------------- SPENT: "I just spent…", and everything logged, each line editable ----------------
  function spentEdit(s) {
    const kinds = S.data.kinds, k = kinds.find((x) => x.name === s.kind);
    const kindList = [...kinds.map((x) => x.name), ...(s.kind && !k ? [s.kind] : [])];
    const subList = [...(k?.subs || []), ...(s.sub && !(k?.subs || []).includes(s.sub) ? [s.sub] : [])];
    return `<li class="bz-edit"><div class="bz-grid">
      <label>Day<input type="date" data-act="sdate" data-id="${s.id}" data-k="sdate-${s.id}" value="${s.date}"></label>
      <label>How much<input data-act="samt" data-id="${s.id}" data-k="samt2-${s.id}" data-field value="${s.amount}" inputmode="decimal"></label>
      <label class="wide">On what / note<input data-act="snote" data-id="${s.id}" data-k="snote-${s.id}" data-field value="${esc(s.note)}" maxlength="200"></label>
      <label>Comes out of<select data-act="scat" data-id="${s.id}" data-k="scat-${s.id}">${catOptions(s.cat, 'Miscellaneous (other spending)')}</select></label>
      <label>Kind<select data-act="skind" data-id="${s.id}" data-k="skind-${s.id}">${opt('', '—', s.kind)}${kindList.map((n) => opt(n, n, s.kind)).join('')}</select></label>
      <label>More exactly<select data-act="ssub" data-id="${s.id}" data-k="ssub-${s.id}">${opt('', '—', s.sub)}${subList.map((n) => opt(n, n, s.sub)).join('')}</select></label>
      <label>Also counts toward<select data-act="sarea" data-id="${s.id}" data-k="sarea-${s.id}">${areaOptions(s.area)}</select></label>
    </div></li>`;
  }
  function tabSpent() {
    const t = today(), m = S.month, from = `${m}-01`, to = `${m}-${String(B.daysIn(m)).padStart(2, '0')}`;
    const liveAll = S.data.spend.filter((s) => B.live(S.data, s));
    const tot = (f, tt) => liveAll.filter((s) => s.date >= f && s.date <= tt).reduce((a, s) => a + s.amount, 0);
    const shown = S.data.spend.filter((s) => s.date >= from && s.date <= to && (S.archived || B.live(S.data, s))).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const live = shown.filter((s) => B.live(S.data, s));
    const group = (f) => { const g = new Map(); live.forEach((s) => g.set(f(s), (g.get(f(s)) || 0) + s.amount)); return [...g].sort((a, b) => b[1] - a[1]); };
    const bars = (list, empty) => { const max = Math.max(1, ...list.map((x) => x[1])); return list.map(([k, v]) => `<div class="bz-kbar"><span>${esc(k)}</span><i style="width:${(v / max) * 100}%"></i><b>${money(v)}</b></div>`).join('') || `<p class="bz-empty">${empty}</p>`; };
    // month-to-date running total, oldest first, live entries only (an archived one shows no balance)
    const running = new Map(); let acc = 0;
    [...live].reverse().forEach((s) => { acc += s.amount; running.set(s.id, acc); });
    let last = '';
    const rows = shown.map((s) => {
      const head = s.date !== last ? `<li class="bz-day">${dayName(s.date)}</li>` : '';
      last = s.date;
      const area = s.area && B.areaById(S.data, s.area), open = S.open.has(s.id);
      return `${head}<li class="bz-line bz-spent${B.live(S.data, s) ? '' : ' archived'}${open ? ' open' : ''}" data-id="${s.id}">
        <span class="bz-what"><b>${esc(s.note || s.kind || 'Spent')}</b>
          <span class="bz-chips">${s.note && s.kind ? `<em class="bz-chip">${esc(s.kind)}${s.sub ? ` · ${esc(s.sub)}` : ''}</em>` : s.sub ? `<em class="bz-chip">${esc(s.sub)}</em>` : ''}<em class="bz-chip cat">${esc(B.catPath(S.data, s.cat).join(' / ') || 'Miscellaneous')}</em>${area ? `<em class="bz-chip area">→ ${esc(area.name)}</em>` : ''}</span></span>
        <span class="bz-money">${money(s.amount)}</span><span class="bz-runbal" title="Spent this month up to and including this one">${running.has(s.id) ? money(running.get(s.id)) : ''}</span>
        ${btn('open', open ? 'CLOSE' : '✎ EDIT', 'Change the day, amount, category, kind, area or note', `data-id="${s.id}"`, open ? 'on' : '')}
        ${btn('archive', s.archived ? 'UN-ARCHIVE' : 'ARCHIVE', 'Archived spending stays visible but stops counting', `data-what="spend" data-id="${s.id}"`)}
        ${btn('del', '✕', 'Delete (press twice)', `data-what="spend" data-id="${s.id}"`, 'danger')}</li>${open ? spentEdit(s) : ''}`;
    }).join('');
    return `
      <section class="bz-card bz-quick"><h3>I JUST SPENT…</h3>${spendForm()}
        <form class="bz-kind" data-form="kind"><span class="bz-dim">Missing a kind?</span>
          <input data-draft="kn" data-k="kn" name="kind" placeholder="kind (e.g. Coffee)" maxlength="40" value="">
          <input data-draft="ks" data-k="ks" name="sub" placeholder="more exactly (optional)" maxlength="40">
          <button class="bz-b" type="submit">ADD KIND</button></form>
      </section>
      <div class="bz-spentnav">${monthNav()}<div class="bz-hero-stats wide">${stat('TODAY', money(tot(t, t)))}${stat('LAST 7 DAYS', money(tot(B.addDays(t, -6), t)))}${stat(`ALL OF ${MONTHS[Number(m.slice(5)) - 1].toUpperCase()}`, money(tot(from, to)), 'hot')}${stat('ENTRIES', live.length)}</div></div>
      <div class="bz-cols spent">
        <section class="bz-card"><h3>WHAT I SPENT <small>${esc(monthName(m))} · press ✎ EDIT to change anything</small></h3>
          <label class="bz-switch"><input type="checkbox" data-act="showarch" data-k="showarch" ${S.archived ? 'checked' : ''}> show archived</label>
          <ul class="bz-list">${rows || '<li class="bz-empty">Nothing logged this month yet. Type an amount above and press ADD.</li>'}</ul>
        </section>
        <section class="bz-card"><h3>BY CATEGORY</h3>${bars(group((s) => B.catPath(S.data, s.cat).join(' / ') || 'Miscellaneous'), 'Nothing logged this month.')}
          <h3>BY KIND</h3>${bars(group((s) => s.kind || 'Other'), 'Nothing logged this month.')}
          ${S.data.areas.length ? `<h3>TOWARD WISH LIST AREAS</h3>${bars(group((s) => B.areaById(S.data, s.area)?.name || '').filter(([k]) => k), 'None of this month’s spending counts toward an area.')}` : ''}
        </section>
      </div>`;
  }

  // ---------------- WISH LIST: areas of life and bigger buys, over all time (not by month) ----------------
  function wishRow(i) {
    const dead = !B.live(S.data, i), open = S.open.has(i.id), monthly = i.kind === 'monthly';
    const status = monthly ? `<span class="bz-whenl">${money(i.price)} a month</span>`
      : i.bought ? `<span class="bz-whenl">bought ${i.bought.date ? dayName(i.bought.date) : i.year || ''}</span>`
      : `<select class="bz-when" data-act="when" data-id="${i.id}" data-k="wwhen-${i.id}" title="Someday = not in any monthly budget yet. Pick a month to plan it there">${whenOptions(i)}</select>`;
    return `<div class="bz-item bz-wish${dead ? ' archived' : ''}${i.bought ? ' done' : ''}" data-id="${i.id}">
      <div class="bz-row">
        ${monthly ? '<span class="bz-rep" title="Every month">↻</span>' : `<input type="checkbox" data-act="buy" data-id="${i.id}" data-k="wbuy-${i.id}" ${i.bought ? 'checked' : ''} title="Tick when you have bought it">`}
        <input class="bz-name" data-act="iname" data-id="${i.id}" data-k="wname-${i.id}" data-field value="${esc(i.name)}" maxlength="120">
        <input class="bz-amt" data-act="${i.bought ? 'bprice' : 'iprice'}" data-id="${i.id}" data-k="wprice-${i.id}" data-field value="${i.bought ? i.bought.price : i.price}" inputmode="decimal" title="${i.bought ? 'What it cost' : 'Price'}">
        ${status}
        <select class="bz-areasel" data-act="iarea" data-id="${i.id}" data-k="warea-${i.id}" title="Which area it belongs to">${areaOptions(i.area)}</select>
        ${noteBtn(i)}
        ${btn('open', open ? '▾' : '▸', 'Details: dates, category, delete', `data-id="${i.id}"`)}
      </div>
      ${tagChips(i) ? `<div class="bz-tags">${tagChips(i)}</div>` : ''}${noteBox(i)}
      ${open ? itemDetails(i, B.occurrences(i, S.year)) : ''}
    </div>`;
  }
  function areaCard(id) {
    const r = B.areaSummary(S.data, id), a = r.area;
    if (a && a.archived && !S.archived) return '';
    const items = r.items.filter((i) => S.archived || B.live(S.data, i));
    if (!a && !items.length) return '';
    const spends = r.spends.filter((s) => S.archived || B.live(S.data, s)).sort((x, y) => (x.date < y.date ? 1 : -1));
    const sk = `sp-${id}`, showSp = S.open.has(sk);
    const pct = r.planned ? Math.round((r.spent / r.planned) * 100) : 0;
    return `<section class="bz-card bz-area${a ? "" : " loose"}${a && a.archived ? ' archived' : ''}${r.over ? ' over' : ''}" data-area="${id || ''}">
      <div class="bz-row head">
        ${a ? `<input class="bz-name" data-act="aname" data-id="${id}" data-k="aname-${id}" data-field value="${esc(a.name)}" maxlength="120">` : '<b class="bz-name">NOT IN AN AREA YET</b>'}
        ${a ? `<label class="bz-plan">planned <input class="bz-amt" data-act="aplan" data-id="${id}" data-k="aplan-${id}" data-field value="${a.plan ?? ''}" placeholder="${money(r.planned)}" inputmode="decimal" title="How much you plan to put into this area in all. Empty = what its wishes add up to"></label>` : ''}
      </div>
      <div class="bz-areafig"><b class="${r.over ? 'bad' : ''}">${money(r.spent)}</b><span>${a ? `spent of ${money(r.planned)}${r.planned ? ` · ${pct}%` : ''}` : `bought · wishes add up to ${money(r.wishes)}`}</span></div>
      <div class="bz-sum">${bar(r.spent, r.spent + r.toBuy, a ? r.planned || null : null)}
        <span>${a ? (r.over ? `<em class="bad">over by ${money(-r.left)}</em>` : `${money(r.left)} to go`) : ''}${r.toBuy ? `${a ? ' · ' : ''}still to buy <b>${money(r.toBuy)}</b>` : ''}${r.logged ? ` · ${money(r.logged)} from SPENT` : ''}</span></div>
      ${a ? `<input class="bz-anote" data-act="anote" data-id="${id}" data-k="anote-${id}" data-field value="${esc(a.note)}" placeholder="note (optional)" maxlength="600">` : ''}
      <div class="bz-wishes">${items.map(wishRow).join('') || '<p class="bz-folded">No wishes in here yet. Press + WISH.</p>'}</div>
      ${spends.length ? `${btn('open', `${showSp ? '▾' : '▸'} ${spends.length} SPENT ENTR${spends.length === 1 ? 'Y' : 'IES'} TOWARD THIS`, 'Spending you logged in SPENT that counts toward this area', `data-id="${sk}"`, 'ghost')}
        ${showSp ? `<ul class="bz-list">${spends.map((s) => `<li class="bz-line${B.live(S.data, s) ? '' : ' archived'}"><span class="bz-what"><b>${esc(s.note || s.kind || 'Spent')}</b><small>${dayName(s.date)} ${s.date.slice(0, 4)}</small></span><span class="bz-money">${money(s.amount)}</span>${btn('spend-edit', '✎', 'Change it in SPENT', `data-id="${s.id}"`)}</li>`).join('')}</ul>` : ''}` : ''}
      <div class="bz-tools end">
        ${btn('add-wish', '+ WISH', 'Add something to buy here', `data-id="${id || ''}"`)}
        ${a ? `${btn('archive', a.archived ? 'UN-ARCHIVE' : 'ARCHIVE', 'Archived areas stay visible but are put away', `data-what="area" data-id="${id}"`)}
        ${btn('del', 'DELETE AREA', 'Press twice. Its wishes and spending stay, just without the area', `data-what="area" data-id="${id}"`, 'danger')}` : ''}
      </div>
    </section>`;
  }
  function tabAreas() {
    const d = S.data, list = d.areas.filter((a) => !a.archived).map((a) => B.areaSummary(d, a.id));
    const loose = B.areaSummary(d, null);
    const total = (k) => list.reduce((t, r) => t + r[k], 0);
    return `
      <div class="bz-hero-stats wide">${stat('AREAS', list.length)}${stat('PLANNED IN ALL', money(total('planned')))}${stat('SPENT SO FAR', money(total('spent')), 'hot')}${stat('STILL TO BUY', money(total('toBuy') + loose.toBuy))}</div>
      <div class="bz-addrow">
        <form class="bz-add" data-form="wish"><b>NEW WISH</b>
          <input data-draft="wn" data-k="wn" name="name" placeholder="what (monitors, new tyres…)" maxlength="120" autocomplete="off">
          <input data-draft="wp" data-k="wp" name="price" placeholder="$ price" inputmode="decimal" autocomplete="off">
          <select name="area" data-draft="wa" data-k="wa" title="Which area">${areaOptions('', 'no area')}</select>
          <select name="when" data-draft="ww" data-k="ww" title="Someday = not in any monthly budget">${opt('someday', 'someday', '')}${opt(`y${S.year}`, `sometime in ${S.year}`, '')}${B.monthsOfYear(S.year).filter((m) => m >= today().slice(0, 7)).map((m) => opt(m, monthName(m), '')).join('')}</select>
          <button class="bz-b go" type="submit">ADD</button>
        </form>
        <form class="bz-add" data-form="area"><b>NEW AREA</b>
          <input data-draft="an" data-k="an" name="name" placeholder="studio, car, Denver trip…" maxlength="120" autocomplete="off">
          <input data-draft="ap" data-k="ap" name="plan" placeholder="$ planned (optional)" inputmode="decimal" autocomplete="off">
          <button class="bz-b go" type="submit">ADD AREA</button>
        </form>
      </div>
      <div class="bz-tools"><label class="bz-switch"><input type="checkbox" data-act="showarch" data-k="showarch" ${S.archived ? 'checked' : ''}> show archived</label>
        <span class="bz-dim">An area is one part of life you put money into over time, not month by month. Tick a wish when it is bought. In SPENT, “also counts toward” adds spending to an area.</span></div>
      <div class="bz-areas">${d.areas.map((a) => areaCard(a.id)).join('')}${areaCard(null)}
        ${!d.areas.length && !loose.items.length ? '<p class="bz-empty">Nothing here yet. Make an area (studio, car, a trip) or add a wish above.</p>' : ''}</div>`;
  }

  // ---------------- THE YEAR: both allotments, apart and together ----------------
  function tabYear() {
    const Y = B.yearPlan(S.data, S.year, today()), w = B.wishSummary(S.data, S.year);
    const wishPot = w.total != null ? w.total : w.assigned;
    const max = Math.max(1, ...Y.months.map((m) => m.monthly + m.wish), ...Y.months.map((m) => m.spent));
    const pct = (v) => `${Math.max(0, Math.min(100, (v / max) * 100)).toFixed(1)}%`;
    return `
      <div class="bz-cols">
        <section class="bz-card bz-yr m"><h3>MONTHLY BUDGET</h3>
          <div class="bz-areafig"><b>${money(Y.monthlyYear)}</b><span>${Y.perMonth != null ? `${money(Y.perMonth)} a month × 12` : 'no monthly amount yet: what is planned month by month'}</span></div>
          <label class="bz-field">I can spend per month <input data-act="permonth" data-k="permonth-year" data-field value="${S.data.perMonth ?? ''}" placeholder="$ set it" inputmode="decimal"></label>
          ${Y.monthlyAhead != null && S.year === Number(today().slice(0, 4)) ? `<p class="bz-dim">${money(Y.monthlyAhead)} still to come this year (${Y.monthsAhead} month${Y.monthsAhead === 1 ? '' : 's'}).</p>` : ''}
        </section>
        <section class="bz-card bz-yr w"><h3>WISH LIST</h3>
          <div class="bz-areafig"><b>${money(wishPot)}</b><span>${w.total != null ? 'its own total, never spread over the months' : 'what its categories hold (no total set)'}</span></div>
          <p class="bz-dim">${money(w.spent)} bought · ${money(w.assigned)} assigned to ${w.cats.filter((c) => !c.depth).length} categories · ${money(Y.wishOnMonths)} of it put on a month</p>
          ${btn('tab', 'OPEN THE WISH LIST', '', 'data-id="wishcats"')}
        </section>
        <section class="bz-card bz-yr t"><h3>TOGETHER ${S.year}</h3>
          <div class="bz-areafig"><b>${money(Y.monthlyYear + wishPot)}</b><span>monthly × 12 + wish list</span></div>
          <p class="bz-dim">${money(Y.spentYear)} spent so far in ${S.year}.</p>
        </section>
      </div>
      <section class="bz-card"><h3>MONTH BY MONTH <small>monthly amount · wish list things put on that month · spent</small></h3>
        <div class="bz-yrows">${Y.months.map((m) => `<div class="bz-yrow${m.now ? ' now' : ''}${m.past ? ' past' : ''}" data-act="pick-month" data-m="${m.month}" title="Open ${monthName(m.month)}">
          <b>${MONTHS[Number(m.month.slice(5)) - 1]}</b>
          <span class="bz-ybar"><i class="m" style="width:${pct(m.monthly)}"></i><i class="w" style="width:${pct(m.wish)}"></i>${m.spent ? `<u style="left:${pct(m.spent)}"></u>` : ''}</span>
          <span class="bz-money">${money(m.monthly + m.wish)}${m.spent ? `<small> · ${money(m.spent)} spent</small>` : ''}</span></div>`).join('')}</div>
      </section>`;
  }

  // ---------------- STYLE ----------------
  function styleBar() {
    const s = S.style;
    const pick = (k, v, label, title = '') => `<button class="bz-b${s[k] === v ? ' go' : ''}" data-act="sty" data-key="${k}" data-v="${v}" title="${esc(title)}">${label}</button>`;
    return `<div class="bz-style">
      <span><b>LAYOUT</b>${pick('density', 'roomy', 'ROOMY', 'More space between things')}${pick('density', 'compact', 'COMPACT', 'More on the screen at once')}</span>
      <span><b>COLOUR</b>${Object.entries(ACCENTS).map(([k, c]) => `<button class="bz-sw${s.accent === k ? ' on' : ''}" data-act="sty" data-key="accent" data-v="${k}" title="${k}" style="--sw:${c}"></button>`).join('')}</span>
      <span><b>GLOW</b>${pick('glow', true, 'ON')}${pick('glow', false, 'OFF', 'Flat, no neon glow')}</span>
      <span><b>TEXT</b>${SIZES.map((z, n) => pick('size', z, ['S', 'M', 'L', 'XL'][n])).join('')}</span>
      ${btn('sty-reset', 'RESET', 'Back to the normal look')}
    </div>`;
  }

  // ---------------- VIEWS ----------------
  function tabViews() {
    const V = window.hsBudgetViews;
    if (!V) return '<p class="bz-empty">The graphs did not load.</p>';
    if (!V.list.some((l) => l.id === S.lens)) S.lens = V.list[0].id;
    return `<div class="bz-lenses">${V.list.map((l) => `<button class="bz-tab${l.id === S.lens ? ' on' : ''}" data-act="lens" data-id="${l.id}" title="${esc(l.hint || '')}">${esc(l.label)}</button>`).join('')}</div>
      <div class="bz-lens"></div>`;
  }
  function drawLens() {
    const el = $('.bz-lens');
    if (!el || !window.hsBudgetViews) return;
    try {
      window.hsBudgetViews.render(S.lens, el, { data: S.data, year: S.year, month: S.month, today: today(), core: B, op: change, setMonth });
    } catch (e) { el.textContent = `This view could not be drawn: ${e.message}`; console.error(e); }
  }
  function setMonth(m) {
    if (!B.isMonth(m)) return;
    S.month = m; S.year = B.yearOf(m);
    draw();
  }

  // ---------------- SETUP ----------------
  function tabSetup() {
    if (S.review) return tabReview();
    const p = S.prefs;
    return `
      <div class="bz-cols two">
        <section class="bz-card">
          <h3>IMPORT FROM NOTE</h3>
          <p class="bz-dim">Reads a whole budget note: lists, tables, headings and budget blocks. You see every line first and pick what to add. The note stays as it is.</p>
          ${S.app ? `${btn('find-notes', 'FIND MY BUDGET NOTES', '')}
            <ul class="bz-list">${S.found == null ? '' : S.found.map((n) => `<li class="bz-line"><span class="bz-what"><b>${esc(n.title || 'Untitled')}</b><small>${n.priced} priced lines, ${n.fresh ? `${n.fresh} not in the budget` : 'all here'}</small></span>${btn('import-note', 'REVIEW', '', `data-id="${esc(n.id)}"`, 'go')}</li>`).join('') || '<li class="bz-empty">No note with “budget” in its title and prices in it. You can paste one below.</li>'}</ul>` : ''}
          <textarea data-draft="paste" data-k="paste" class="bz-paste" rows="6" placeholder="…or paste the note here"></textarea>
          ${btn('import-paste', 'REVIEW PASTED TEXT', '')}
        </section>
        <section class="bz-card">
          <h3>REMINDERS</h3>
          ${!S.app ? '<p class="bz-dim">Reminders are part of the HYPERSPACE desktop app.</p>' : !p ? '<p class="bz-dim">Loading…</p>' : `
            <label class="bz-switch"><input type="checkbox" data-act="alerts" data-k="alerts" ${p.alerts !== false ? 'checked' : ''}> budget alerts: a pop-up when a monthly cap reaches 80% or goes over, the month goes over, or a yearly cap goes over (once each)</label>
            <label class="bz-field">Spending summary pop-up <select data-act="notify" data-k="notify">${opt('off', 'off', p.notify)}${opt('daily', 'every day', p.notify)}${opt('weekly', 'Sundays', p.notify)}</select></label>
            <label class="bz-field">After <select data-act="hour" data-k="hour">${Array.from({ length: 24 }, (_, h) => opt(h, `${((h + 11) % 12) + 1} ${h < 12 ? 'am' : 'pm'}`, p.hour)).join('')}</select></label>
            ${p.hasLifeFolder ? `<label class="bz-switch"><input type="checkbox" data-act="sumfile" data-k="sumfile" ${p.summaryFile ? 'checked' : ''}> keep a short money summary in my Life folder, for the evening check-in</label>` : ''}
            <p class="bz-dim">Pop-ups only show while HYPERSPACE is running. Alerts are on; the summary and the file are off until you switch them on.</p>`}
          <h3>SAVE AND RESTORE</h3>
          <div class="bz-tools">${btn('export', 'EXPORT TO A FILE', 'Save a copy of the whole budget')}<label class="bz-b">IMPORT A SAVED FILE<input type="file" accept=".json,application/json" data-act="file" hidden></label></div>
          ${S.app ? `${btn('backups', 'SHOW BACKUPS', 'Copies kept automatically')}<ul class="bz-list">${(S.backups || []).map((b) => `<li class="bz-line"><span class="bz-what"><b>${esc(new Date(b.at).toLocaleString())}</b><small>${esc(b.name.replace(/-\d{4}-.*$|\.json$/g, ''))}</small></span>${btn('restore', 'RESTORE', 'Press twice', `data-id="${esc(b.name)}"`)}</li>`).join('')}</ul>` : '<p class="bz-dim">Saved in this browser only.</p>'}
        </section>
      </div>`;
  }
  async function loadPrefs() {
    if (!S.app) return;
    try { S.prefs = await H.call('budgetPrefs'); } catch {}
    if (S.tab === 'setup') draw();
  }
  // budget notes: any everyday page with "budget" in its title, or with a budget block (never the journal or passwords)
  async function findNotes(quiet) {
    try {
      const list = (await H.call('notesList')) || [];
      const ids = new Set(quiet ? [] : ((await H.call('notesSearch', '```budget')) || []).slice(0, 40));
      const out = [];
      for (const n of list.filter((x) => !x.deleted && !x.journal && !x.dated && !/diary|password|journal/i.test(x.notebook + ' ' + x.section) && (/budget/i.test(x.title) || ids.has(x.id))).slice(0, 40)) {
        const full = await H.call('notesGet', n.id);
        if (!full || !full.body) continue;
        const year = noteYear(n.title), read = R.readNote(full.body), rows = R.compareNote(S.data, read, year);
        const fresh = rows.filter((r) => r.status === 'new' || r.status === 'check').length;
        if (rows.some((r) => r.price != null)) out.push({ id: n.id, title: n.title, year, fresh, priced: rows.filter((r) => r.price != null).length, updated: full.updated });
      }
      S.found = out.sort((x, y) => y.fresh - x.fresh);
    } catch (e) { if (!quiet) say('Could not look through NOTES: ' + plain(e), true); S.found = null; }
    draw();
  }
  const noteYear = (title) => Number((/\b(20\d\d)\b/.exec(title || '') || [])[1]) || S.year;
  // the strip over the page: a note for a year ("2027 Budget") has things the budget does not
  function noteStrip() {
    const n = !S.review && S.tab !== 'setup' && (S.found || []).find((x) => x.fresh && /\b20\d\d\b/.test(x.title) && x.year >= Number(today().slice(0, 4)) && ls.get('hs-budget-note-later') !== x.id + x.updated);
    return n ? `<div class="bz-strip"><span>Your note <b>${esc(n.title)}</b> has <b>${n.fresh}</b> priced ${n.fresh === 1 ? 'line' : 'lines'} that ${n.fresh === 1 ? 'is' : 'are'} not in the budget.</span>${btn('import-note', 'REVIEW', 'See every line before anything is added', `data-id="${esc(n.id)}"`, 'go')}${btn('note-later', 'NOT NOW', 'Hide this until the note changes', `data-id="${esc(n.id + n.updated)}"`)}</div>` : '';
  }
  function review(body, title) {
    const read = R.readNote(body);
    if (!read.rows.length && !read.groups.length && !read.skipped.length) return say('No prices found in there.', true);
    S.review = { body, title, read, year: noteYear(title || String(body).trim().slice(0, 60)), picks: new Map() };
    pickNew();
    S.tab = 'setup'; draw();
    return null;
  }
  function pickNew() {
    const v = S.review;
    v.picks = new Map(R.compareNote(S.data, v.read, v.year).filter((r) => r.status === 'new').map((r) => [r.key, r.price]));
    R.loneGroups(S.data, v.read).forEach((g) => v.picks.set(g.key, g.cap));
  }
  // every line of the note: what is added, what is already here, what is left out and why
  function tabReview() {
    const v = S.review, rows = R.compareNote(S.data, v.read, v.year), lone = R.loneGroups(S.data, v.read), caps = R.capNotes(S.data, v.read, v.year);
    const line = (r) => `<li class="bz-rv"><input type="checkbox" data-act="rv-pick" data-id="${esc(r.key)}" data-k="rp-${esc(r.key)}" aria-label="Add ${esc(r.name)}"${v.picks.has(r.key) ? ' checked' : ''}>
      <span class="bz-what"><b>${esc(r.name)}</b><small>${esc([r.path.join(' / ') || 'no category', r.monthly ? 'every month' : '', r.bought ? 'bought' : '', r.note].filter(Boolean).join(' · '))}</small>${r.why ? `<small class="bz-why">${esc(r.why)}</small>` : ''}</span>
      <input class="bz-rvp" data-act="rv-price" data-id="${esc(r.key)}" data-k="rv-${esc(r.key)}" inputmode="decimal" placeholder="$" aria-label="Price" value="${esc(v.picks.get(r.key) ?? r.price ?? '')}"></li>`;
    const part = (title, list, dim) => (list.length ? `<h3>${title} · ${list.length}</h3>${dim ? `<p class="bz-dim">${dim}</p>` : ''}<ul class="bz-list">${list.map(line).join('')}</ul>` : '');
    const of = (...s) => rows.filter((r) => s.includes(r.status)), have = of('have');
    const plainList = (title, list) => (list.length ? `<details class="bz-rvd"${list.length < 13 ? ' open' : ''}><summary>${title} · ${list.length}</summary><ul class="bz-list">${list.map(([x, y]) => `<li class="bz-line"><span class="bz-what"><b>${esc(x)}</b><small>${esc(y)}</small></span></li>`).join('')}</ul></details>` : '');
    const sum = [...v.picks].reduce((t, [k, p]) => t + (rows.some((r) => r.key === k) ? B.amount(p) || 0 : 0), 0);
    return `<section class="bz-card bz-review"><h3>FROM YOUR NOTE: ${esc(v.title || 'pasted text')}</h3>
      <p class="bz-dim">Only ticked lines are added. Nothing already in the budget changes, the note stays as it is, and a copy of the budget is kept first.</p>
      <div class="bz-tools"><label class="bz-field">Year <select data-act="rv-year" data-k="rv-year">${[...new Set([...years(), v.year])].sort().map((y) => opt(y, y, v.year)).join('')}</select></label>
        ${btn('rv-add', `ADD ${v.picks.size} · ${money(sum)}`, '', v.picks.size ? '' : 'disabled', 'go')}${btn('rv-close', 'CLOSE', 'Add nothing')}</div>
      ${part('NEW', [...of('new'), ...lone.map((g) => ({ key: g.key, name: g.path[g.path.length - 1], path: g.path.slice(0, -1), price: g.cap, note: 'a category with this amount set aside', why: '' }))])}
      ${part('CHECK THESE', of('check'), 'Not sure about the price. Fix it and tick the ones you want.')}
      ${part('MAYBE ALREADY HERE', of('maybe'), 'The same name is in another category or year. Tick it only if this is a second one.')}
      ${part('NO PRICE', of('noprice'))}
      ${part('DELETED HERE BEFORE', of('gone'))}
      ${plainList('ALREADY IN THE BUDGET', have.map((r) => [r.name, r.why]))}
      ${plainList('CATEGORY AMOUNTS THAT DIFFER (left as they are)', caps.map((c) => [c.name, `note ${money(c.cap)}, budget ${c.here == null ? 'not set' : money(c.here)}`]))}
      ${plainList('LEFT OUT', v.read.skipped.map((s) => [s.line, s.reason]))}
    </section>`;
  }
  async function addReview() {
    const v = S.review, picks = Object.fromEntries(v.picks), before = S.data;
    try {
      let r;
      if (S.app) { r = await H.call('budgetNoteImport', v.body, v.year, picks); S.data = B.clean(r.data); }
      else { r = R.applyNote(S.data, v.read, v.year, picks); store(r.data); }
      S.undo.push(before); S.year = v.year; S.review = null; S.tab = 'wishcats'; S.last.wish = 'wishcats'; keepUi(); draw();
      say('Added ' + r.report.items + ' things from the note to ' + v.year + '. UNDO takes them out again.');
      if (S.app) findNotes(true);
    } catch (e) { say('Nothing added: ' + plain(e), true); }
  }

  // ---------------- clicks, edits, forms, drags ----------------
  const armed = (el, label) => { // dangerous buttons want a second press
    if (el.dataset.sure === '1') return true;
    const old = el.textContent;
    el.dataset.sure = '1'; el.textContent = label || 'SURE?';
    setTimeout(() => { if (el.isConnected) { el.dataset.sure = ''; el.textContent = old; } }, 3000);
    return false;
  };
  const thing = (id) => S.data.items.find((i) => i.id === id);
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !root.contains(el) || /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || e.target.closest('a.bz-link')) return;
    const { act, id, m, what } = el.dataset;
    if (act === 'note') {
      if (S.noteOpen.has(id)) closeNote(id);
      else { S.noteOpen.add(id); draw(); const x = root.querySelector(`[data-k="nota-${id}"]`); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }
    } else if (act === 'tab') { if (id === 'setup' && S.tab === 'setup') { S.tab = S.last.budget; } else { S.tab = id; const p = partOf(id); if (p === 'budget' || p === 'wish') S.last[p] = id; } keepUi(); draw(); if (S.tab === 'setup') loadPrefs(); }
    else if (act === 'style') { S.styleOpen = !S.styleOpen; draw(); }
    else if (act === 'ring') { const x = $('[data-k="permonth-head"]'); if (x) { x.focus(); x.select(); } }
    else if (act === 'sty') { const k = el.dataset.key, v = el.dataset.v; S.style[k] = k === 'glow' ? v === 'true' : k === 'size' ? Number(v) : v; keepUi(); draw(); }
    else if (act === 'sty-reset') { S.style = { density: 'roomy', accent: 'green', glow: true, size: 1 }; keepUi(); draw(); }
    else if (act === 'spend-edit') { const x = S.data.spend.find((v) => v.id === id); if (x) { S.tab = 'spent'; S.month = x.date.slice(0, 7); S.open.add(id); keepUi(); draw(); root.querySelector(`.bz-spent[data-id="${id}"]`)?.scrollIntoView({ block: 'center' }); } }
    else if (act === 'add-wish') {
      const nid = B.uid('i');
      change({ op: 'item.add', item: { id: nid, cat: null, area: id || null, name: 'New wish', price: 0, kind: 'once', year: null, side: 'want' } }).then(() => { const x = root.querySelector(`[data-k="wname-${nid}"]`); x?.focus(); x?.select(); });
    }
    else if (act === 'lens') { S.lens = id; keepUi(); draw(); }
    else if (act === 'undo') { S.noteDraft.clear(); S.mergeKey = ''; const prev = S.undo.pop(); if (prev) putAll(prev).then(() => say('Undone.')).catch((err) => say(plain(err), true)); }
    else if (act === 'month') setMonth(B.addMonths(S.month, Number(el.dataset.step)));
    else if (act === 'month-now') setMonth(today().slice(0, 7));
    else if (act === 'pick-month') setMonth(m);
    else if (act === 'put') change({ op: 'schedule', id, month: S.month }).then(() => say(`Put on ${monthName(S.month)}.`));
    else if (act === 'unschedule') change({ op: 'schedule', id, month: null, year: S.year });
    else if (act === 'someday') change({ op: 'schedule', id, month: null, year: thing(id).year == null ? S.year : null });
    else if (act === 'skip' || act === 'unskip') change({ op: 'occ', id, month: m, skip: act === 'skip' });
    else if (act === 'open') { S.open.has(id) ? S.open.delete(id) : S.open.add(id); draw(); }
    else if (act === 'edit') { S.tab = 'plan'; S.open.add(id); keepUi(); for (let c = B.catById(S.data, thing(id).cat); c; c = B.catById(S.data, c.parent)) if (c.collapsed) change({ op: 'cat.set', id: c.id, collapsed: false }); draw(); root.querySelector(`[data-drag="item"][data-id="${id}"]`)?.scrollIntoView({ block: 'center' }); }
    else if (act === 'side') change({ op: 'item.set', id, patch: { side: thing(id).side === 'want' ? 'budget' : 'want' } });
    else if (act === 'fold') change({ op: 'cat.set', id, collapsed: !B.catById(S.data, id).collapsed });
    else if (act === 'fold-all') change({ op: 'cat.collapse', on: !!el.dataset.on });
    else if (act === 'add-cat') {
      const nid = B.uid('c');
      if (id && B.catById(S.data, id)?.collapsed) change({ op: 'cat.set', id, collapsed: false });
      const per = id ? B.catById(S.data, id)?.per || 'year' : el.dataset.per || (S.tab === 'plan' || S.tab === 'bills' ? 'month' : 'year');
      change({ op: 'cat.add', id: nid, parent: id || null, name: 'New category', per }).then(() => { const x = root.querySelector(`[data-k="cname-${nid}"]`); x?.focus(); x?.select(); });
    } else if (act === 'add-item') {
      const nid = B.uid('i');
      if (B.catById(S.data, id)?.collapsed) change({ op: 'cat.set', id, collapsed: false });
      change({ op: 'item.add', item: { id: nid, cat: id, name: 'New item', price: 0, kind: 'once', year: S.year, side: B.sideOf(S.data, id) === 'wish' ? 'want' : 'budget' } }).then(() => { const x = root.querySelector(`[data-k="iname-${nid}"]`); x?.focus(); x?.select(); });
    } else if (act === 'add-bill') {
      const nid = B.uid('i');
      change({ op: 'item.add', item: { id: nid, cat: id || null, name: 'New bill', price: 0, kind: 'monthly', start: S.month, side: 'budget' } }).then(() => { const x = root.querySelector(`[data-k="iname-${nid}"]`); x?.focus(); x?.select(); });
    } else if (act === 'archive') {
      const list = what === 'cat' ? S.data.cats : what === 'spend' ? S.data.spend : what === 'area' ? S.data.areas : S.data.items;
      const x = list.find((v) => v.id === id), on = !x.archived;
      change({ op: 'archive', what, id, on }).then(() => { if (on && !S.archived) say('Archived: it no longer counts. Tick “show archived” to see it or bring it back.'); });
    } else if (act === 'del') {
      if (armed(el)) change({ op: what === 'cat' ? 'cat.del' : what === 'spend' ? 'spend.del' : what === 'area' ? 'area.del' : 'item.del', id }).then(() => say(what === 'area' ? 'Area deleted. Its wishes and spending are still here. UNDO brings it back.' : 'Deleted. UNDO brings it back.'));
    } else if (act === 'find-notes') findNotes();
    else if (act === 'import-note') H.call('notesGet', id).then((n) => review(n?.body || '', n?.title), (err) => say(plain(err), true));
    else if (act === 'import-paste') {
      const t = $('.bz-paste').value;
      review(!/```/.test(t) && /^\s*[-*].*\|/m.test(t) ? `\`\`\`budget\n${t}\n\`\`\`` : t, '');
    } else if (act === 'rv-add') { el.disabled = true; addReview(); }
    else if (act === 'rv-close') { S.review = null; draw(); }
    else if (act === 'note-later') { ls.set('hs-budget-note-later', id); draw(); }
    else if (act === 'export') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(S.data, null, 1)], { type: 'application/json' }));
      a.download = `budget-${today()}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } else if (act === 'backups') H.call('budgetBackups').then((l) => { S.backups = l; draw(); if (!l.length) say('No backups yet.'); }, (err) => say(plain(err), true));
    else if (act === 'restore') {
      if (armed(el)) { const before = S.data; H.call('budgetRestore', id).then((d) => { S.undo.push(before); S.data = B.clean(d); draw(); say('Restored. UNDO takes it back.'); }, (err) => say(plain(err), true)); }
    }
  });

  root.addEventListener('change', (e) => {
    const el = e.target, { act, id, m } = el.dataset, v = el.value;
    if (!act) return;
    // (a moment later: Tab has moved on by then, and the redraw keeps the cursor where you went)
    setTimeout(() => {
      const set = (patch) => change({ op: 'item.set', id, patch });
      if (act === 'year') { S.year = Number(v); S.month = S.year === Number(today().slice(0, 4)) ? today().slice(0, 7) : `${S.year}-01`; draw(); }
      else if (act === 'rv-year') { S.review.year = Number(v); pickNew(); draw(); }
      else if (act === 'rv-pick') {
        const P = S.review.picks, price = $(`[data-k="rv-${CSS.escape(id)}"]`)?.value;
        if (!el.checked) P.delete(id); else P.set(id, price || 0);
        draw();
      } else if (act === 'rv-price') { if (B.amount(v) == null) { S.review.picks.delete(id); say('That is not a price.', true); } else S.review.picks.set(id, v); draw(); }
      else if (act === 'total') change({ op: 'total.set', year: S.year, total: v });
      else if (act === 'permonth') change({ op: 'permonth.set', amount: v });
      else if (act === 'cname') change({ op: 'cat.set', id, name: v });
      else if (act === 'cap') change({ op: 'cat.set', id, cap: v, year: S.year });
      else if (act === 'per') change({ op: 'cat.set', id, per: v });
      else if (act === 'iname') set({ name: v });
      else if (act === 'iprice') set({ price: v });
      else if (act === 'icat') set({ cat: v || null });
      else if (act === 'repeat') set({ kind: v, start: S.month });
      else if (act === 'start') { if (B.isMonth(v)) set({ start: v }); }
      else if (act === 'end') set({ end: B.isMonth(v) ? v : null });
      else if (act === 'due') set({ due: v ? Number(v) : null });
      else if (act === 'tag') set({ tags: { ...thing(id).tags, [el.dataset.tag]: v || undefined } });
      else if (act === 'when') change(scheduleFrom(id, v));
      else if (act === 'buy') {
        // ticked for another month than now: it counts in the month it was planned for
        const i = thing(id), now = today(), date = i.month && i.month !== now.slice(0, 7) ? `${i.month}-01` : !i.month && i.year && i.year !== Number(now.slice(0, 4)) ? null : now;
        change(el.checked ? { op: 'buy', id, date, year: S.year } : { op: 'unbuy', id });
      } else if (act === 'bdate') change({ op: 'buy', id, date: v || null, price: thing(id).bought.price });
      else if (act === 'bprice') change({ op: 'buy', id, date: thing(id).bought.date, price: v });
      else if (act === 'pay') {
        const i = thing(id), date = m === today().slice(0, 7) ? today() : `${m}-01`;
        if (i.kind === 'monthly') change({ op: 'occ', id, month: m, paid: el.checked ? { date } : null });
        else change(el.checked ? { op: 'buy', id, date } : { op: 'unbuy', id });
      } else if (act === 'oprice') change({ op: 'occ', id, month: m, price: v });
      else if (act === 'samt') change({ op: 'spend.set', id, patch: { amount: v } });
      else if (act === 'sdate') { if (B.isDay(v)) change({ op: 'spend.set', id, patch: { date: v } }); }
      else if (act === 'snote') change({ op: 'spend.set', id, patch: { note: v } });
      else if (act === 'scat') change({ op: 'spend.set', id, patch: { cat: v } });
      else if (act === 'skind') change({ op: 'spend.set', id, patch: { kind: v, sub: '' } });
      else if (act === 'ssub') change({ op: 'spend.set', id, patch: { sub: v } });
      else if (act === 'sarea') change({ op: 'spend.set', id, patch: { area: v || null } });
      else if (act === 'iarea') set({ area: v || null });
      else if (act === 'aname') change({ op: 'area.set', id, name: v });
      else if (act === 'aplan') change({ op: 'area.set', id, plan: v });
      else if (act === 'anote') change({ op: 'area.set', id, note: v });
      else if (act === 'kind') { S.miscKind = v; draw(); }
      else if (act === 'addkind') { S.addKind = v; draw(); }
      else if (act === 'wishtag') { S.wishTag = v; draw(); }
      else if (act === 'showarch') { S.archived = el.checked; keepUi(); draw(); }
      else if (act === 'notify') H.call('budgetPrefs', { notify: v }).then((p) => { S.prefs = p; draw(); });
      else if (act === 'hour') H.call('budgetPrefs', { hour: Number(v) }).then((p) => { S.prefs = p; draw(); });
      else if (act === 'alerts') H.call('budgetPrefs', { alerts: el.checked }).then((p) => { S.prefs = p; draw(); });
      else if (act === 'sumfile') H.call('budgetPrefs', { summaryFile: el.checked }).then((p) => { S.prefs = p; draw(); });
      else if (act === 'file') {
        const f = el.files?.[0];
        if (!f) return;
        f.text().then((t) => {
          const d = JSON.parse(t);
          if (!looksRight(d)) throw new Error('that file is not a saved budget');
          S.undo.push(S.data);
          return putAll(d).then(() => say('Loaded. UNDO takes it back.'));
        }).catch((err) => say(`Could not load it: ${plain(err)}`, true));
      }
    }, 0);
  });

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input[data-field]')) e.target.blur();
    else if (e.target.matches('textarea[data-act=notearea]') && (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey)))) { e.preventDefault(); e.stopPropagation(); closeNote(e.target.dataset.id); }
  });
  // typing in a note: kept as a draft at once, saved a moment after you pause and when you leave the box
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (!t.matches || !t.matches('textarea[data-act=notearea]')) return;
    const id = t.dataset.id;
    S.noteDraft.set(id, t.value);
    clearTimeout(noteTimers[id]);
    noteTimers[id] = setTimeout(() => flushNote(id), 600);
  });
  root.addEventListener('focusout', (e) => {
    const t = e.target;
    if (!t.matches || !t.matches('textarea[data-act=notearea]') || S.drawing) return;
    if (t.isConnected && !t.value.trim() && !thing(t.dataset.id)?.note) closeNote(t.dataset.id); else flushNote(t.dataset.id);
  });

  root.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target, f = Object.fromEntries(new FormData(form));
    const clear = (...names) => names.forEach((n) => { if (form.elements[n]) form.elements[n].value = ''; });
    if (form.dataset.form === 'spend') {
      const value = B.amount(f.amount);
      if (!value) return say('Type how much it was first.', true);
      const kind = f.kind || '';
      clear('amount', 'note', 'area');
      change({ op: 'spend.add', spend: { id: B.uid('s'), date: B.isDay(f.date) ? f.date : today(), amount: value, kind, sub: f.sub || '', note: f.note || '', cat: f.cat || null, area: f.area || null } })
        .then(() => say(`Logged ${money(value)}${f.note ? ` · ${f.note}` : kind ? ` · ${kind}` : ''}${f.area ? ` · also toward ${B.areaById(S.data, f.area)?.name || ''}` : ''}.`));
    } else if (form.dataset.form === 'item') {
      if (!String(f.name || '').trim()) return say('Give it a name first.', true);
      if (String(f.price || '').trim() && B.amount(f.price) == null) return say('That price is not a plain number.', true);
      const item = { id: B.uid('i'), cat: f.cat || null, name: f.name, price: B.amount(f.price) || 0, side: f.side, kind: f.kind };
      if (f.kind === 'monthly') item.start = B.isMonth(f.start) ? f.start : S.month;
      else if (B.isMonth(f.when)) item.month = f.when;
      else item.year = f.when === 'someday' ? null : S.year;
      clear('name', 'price');
      change({ op: 'item.add', item }).then(() => say(`Added ${item.name}.`));
    } else if (form.dataset.form === 'bill') {
      if (!String(f.name || '').trim()) return say('Give it a name first.', true);
      if (String(f.price || '').trim() && B.amount(f.price) == null) return say('That price is not a plain number.', true);
      const item = { id: B.uid('i'), cat: f.cat || null, name: f.name, price: B.amount(f.price) || 0, side: 'budget', kind: 'monthly', start: S.month, due: f.due ? Number(f.due) : null };
      clear('name', 'price', 'due');
      change({ op: 'item.add', item }).then(() => say(`Added ${item.name}: ${money(item.price)} every month from ${monthName(item.start)}.`));
    } else if (form.dataset.form === 'area') {
      if (!String(f.name || '').trim()) return say('Give the area a name first.', true);
      if (String(f.plan || '').trim() && B.amount(f.plan) == null) return say('That amount is not a plain number.', true);
      clear('name', 'plan');
      change({ op: 'area.add', id: B.uid('a'), name: f.name, plan: B.amount(f.plan) }).then(() => say(`Added the area ${String(f.name).trim()}.`));
    } else if (form.dataset.form === 'wish') {
      if (!String(f.name || '').trim()) return say('Give it a name first.', true);
      if (String(f.price || '').trim() && B.amount(f.price) == null) return say('That price is not a plain number.', true);
      const item = { id: B.uid('i'), cat: null, area: f.area || null, name: f.name, price: B.amount(f.price) || 0, side: 'want', kind: 'once' };
      if (B.isMonth(f.when)) item.month = f.when; else item.year = /^y\d{4}$/.test(f.when) ? Number(f.when.slice(1)) : null;
      clear('name', 'price');
      change({ op: 'item.add', item }).then(() => say(`Added ${item.name} to the wish list.`));
    } else if (form.dataset.form === 'kind') {
      if (!String(f.kind || '').trim()) return say('Type the new kind first.', true);
      clear('kind', 'sub');
      S.miscKind = f.kind.trim();
      change({ op: 'kind.add', kind: f.kind, sub: f.sub }).then(() => say('Added to the list.'));
    }
  });

  // drag and drop: ⠿ on categories and items in PLAN; wishes onto months
  let drag = null;
  const clearMarks = () => root.querySelectorAll('.drop-before, .drop-in').forEach((x) => x.classList.remove('drop-before', 'drop-in'));
  root.addEventListener('dragstart', (e) => {
    const wish = e.target.closest?.('[data-wish]');
    const box = e.target.classList?.contains('bz-grip') ? e.target.closest('[data-drag]') : null;
    if (wish) drag = { what: 'wish', id: wish.dataset.wish };
    else if (box) { drag = { what: box.dataset.drag, id: box.dataset.id }; e.dataTransfer.setDragImage(box.firstElementChild, 10, 10); }
    else return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', drag.id);
  });
  function target(e) {
    if (!drag) return null;
    if (drag.what === 'wish') { const d = e.target.closest('[data-drop]'); return d ? { el: d, month: d.dataset.drop } : null; }
    const box = e.target.closest('[data-drag]');
    if (!box || box.dataset.id === drag.id) return null;
    const kind = box.dataset.drag, onRow = e.target.closest('.bz-row')?.parentElement === box;
    if (kind === 'loose') return drag.what === 'item' ? { el: box, move: { parent: null, before: null } } : null;
    const list = kind === 'cat' ? S.data.cats : S.data.items, t = list.find((x) => x.id === box.dataset.id);
    if (drag.what === 'item') {
      if (kind === 'item') return { el: box, mark: 'drop-before', move: { parent: t.cat, before: t.id } };
      return onRow ? { el: box, mark: 'drop-in', move: { parent: t.id, before: null } } : null;
    }
    // a category onto a category: upper part = in front of it, lower part = inside it
    if (kind !== 'cat' || !onRow || B.subtree(S.data, drag.id).includes(t.id)) return null;
    const rect = e.target.closest('.bz-row').getBoundingClientRect();
    return e.clientY < rect.top + rect.height * 0.55 ? { el: box, mark: 'drop-before', move: { parent: t.parent, before: t.id } } : { el: box, mark: 'drop-in', move: { parent: t.id, before: null } };
  }
  root.addEventListener('dragover', (e) => {
    const t = target(e);
    clearMarks();
    if (!t) return;
    e.preventDefault();
    t.el.classList.add(t.mark || 'drop-in');
  });
  root.addEventListener('drop', (e) => {
    const t = target(e), d = drag;
    drag = null;
    clearMarks();
    if (!t) return;
    e.preventDefault();
    if (d.what === 'wish') change({ op: 'schedule', id: d.id, month: t.month }).then(() => say(`Put on ${monthName(t.month)}.`));
    else change({ op: 'move', what: d.what, id: d.id, ...t.move });
  });
  root.addEventListener('dragend', () => { drag = null; clearMarks(); });

  // look through the budget notes once NOTES is open (it opens a moment after the app), and when BUDGET is opened again
  let looked = 0;
  const look = () => { if (!S.app || S.review || Date.now() - looked < 60e3 || !root.offsetParent) return; looked = Date.now(); findNotes(true).then(() => { if (!S.found?.length) looked = Date.now() - 55e3; }); };
  if (H && H.on) H.on('notes-state', look);
  new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) look(); }).observe(root);

  // changes from the phone (or another window) show at once
  if (H && H.on) H.on('budget-changed', () => { queue = queue.then(async () => { try { const d = await H.call('budgetGet'); if (looksRight(d) && d.rev !== S.data?.rev) { S.data = B.clean(d); draw(); } } catch {} }); });
  // (a new day: redraw when the window is looked at again)
  let day = today();
  addEventListener('focus', () => { if (today() !== day) { day = today(); draw(); } });

  window.hsMoney = {
    open(tab) { if (tab) S.tab = tab; if (typeof window.showView === 'function') window.showView('budget'); draw(); if (S.tab === 'setup') loadPrefs(); },
    data: () => S.data,
    change,
    ready: null,
  };
  window.hsMoney.ready = load().then(() => { look(); if (S.tab === 'setup') loadPrefs(); });
})();
