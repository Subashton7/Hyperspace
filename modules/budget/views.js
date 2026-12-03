// BUDGET views: graphs and other "lenses" on the same data. Drawing only: all money math comes from core.js.
// page.js calls window.hsBudgetViews.render(id, el, ctx) after every change.
//   ctx = { data, year, month 'YYYY-MM', today 'YYYY-MM-DD', core, op(change), setMonth('YYYY-MM') }
// Everything is built with DOM calls and textContent, so names and notes the user typed are never read as HTML.
(function (root) {
  'use strict';

  const LIST = [
    { id: 'months', label: 'MONTHS', hint: 'Planned and spent, month by month' },
    { id: 'categories', label: 'CATEGORIES', hint: 'Each category against its cap' },
    { id: 'burndown', label: 'BURNDOWN', hint: 'How the year adds up against your total' },
    { id: 'split', label: 'SPLIT', hint: 'Wants and "budget for", and where spending went' },
    { id: 'calendar', label: 'CALENDAR', hint: 'The selected month, day by day' },
    { id: 'rings', label: 'RINGS', hint: 'How far along each goal is' },
    { id: 'timeline', label: 'TIMELINE', hint: 'The year as a line of purchases and plans' },
    { id: 'treemap', label: 'TREEMAP', hint: 'Bigger box, more money' },
    { id: 'afford', label: 'AFFORD?', hint: 'What fits in the selected month' },
  ];

  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const PALETTE = ['#00FF88', '#3FF2FF', '#FFDC3C', '#FF2E9A', '#B48CFF', '#FF9F43', '#BEFFD7', '#4D9BFF', '#2FA866'];
  const NS = 'http://www.w3.org/2000/svg';

  // choices made inside a lens; kept here because the page redraws from scratch after every change
  const state = { burnCat: '', treeMode: 'SPENT' };
  let last = null; // { id, el, ctx, width }
  let watcher = null;

  // ---------- building blocks ----------
  function build(node, attrs, kids) {
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'on') for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
      else if (k === 'style') for (const [p, x] of Object.entries(v)) node.style.setProperty(p, String(x));
      else node.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false || kid === '') continue;
      node.appendChild(typeof kid === 'object' ? kid : document.createTextNode(String(kid)));
    }
    return node;
  }
  const h = (tag, attrs, ...kids) => build(document.createElement(tag), attrs, kids);
  const s = (tag, attrs, ...kids) => build(document.createElementNS(NS, tag), attrs, kids);
  const svg = (w, ht, label, ...kids) => s('svg', { width: w, height: ht, viewBox: `0 0 ${w} ${ht}`, role: 'img', 'aria-label': label }, ...kids);
  const empty = (title, words) => h('div', { class: 'bv-empty' }, h('div', { class: 'bv-empty-t' }, title), h('p', null, words));
  const head = (title, sub, ...right) => h('div', { class: 'bv-head' }, h('div', null, h('div', { class: 'bv-title' }, title), sub ? h('div', { class: 'bv-sub' }, sub) : null), right.length ? h('div', { class: 'bv-tools' }, ...right) : null);
  const legend = (...entries) => h('div', { class: 'bv-legend' }, entries.filter(Boolean).map(([cls, words]) => h('span', null, h('i', { class: `bv-key ${cls}` }), words)));
  const stat = (label, value, cls) => h('div', { class: `bv-stat ${cls || ''}` }, h('span', null, label), h('b', null, value));
  const pct = (v, max) => (max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0);

  // ---------- small helpers ----------
  const sum = (core, list, f) => core.cents(list.reduce((t, x) => t + f(x), 0));
  const short = (n) => {
    const a = Math.abs(n), sign = n < 0 ? '-' : '';
    if (a >= 1e6) return `${sign}$${+(a / 1e6).toFixed(1)}M`;
    if (a >= 10000) return `${sign}$${Math.round(a / 1000)}k`;
    if (a >= 1000) return `${sign}$${+(a / 1000).toFixed(1)}k`;
    return `${sign}$${Math.round(a)}`;
  };
  const monthName = (m) => `${MONTH[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const dayName = (d, year) => `${MON[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}${year != null && Number(d.slice(0, 4)) !== year ? ` ${d.slice(0, 4)}` : ''}`;
  // this year's items without the skipped months (they cost nothing and did not happen)
  const rowsOf = (ctx) => ctx.core.rowsForYear(ctx.data, ctx.year).filter((r) => r.state !== 'skipped');
  const pathName = (ctx, id) => ctx.core.catPath(ctx.data, id).join(' / ') || 'No category';
  const topOf = (ctx, id) => {
    let c = ctx.core.catById(ctx.data, id);
    for (let n = 0; c && c.parent && n < 50; n++) c = ctx.core.catById(ctx.data, c.parent);
    return c;
  };
  // the categories the year summary counted (not archived), as a flat tree
  function tree(ctx, ys) {
    const out = [];
    const walk = (parent, depth) => {
      for (const c of ctx.core.kidsOf(ctx.data, parent)) {
        const r = ys.cats.get(c.id);
        if (!r || c.archived) continue;
        out.push({ cat: c, r, depth });
        walk(c.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  }

  // ---------- 1. months ----------
  function months(box, ctx) {
    const { core, data, year } = ctx;
    const b = core.byMonth(data, year);
    const limit = data.perMonth;
    box.appendChild(head(`MONTH BY MONTH ${year}`, 'Click a month to select it.'));
    if (!b.months.some((m) => m.planned || m.spent) && !b.noMonth.planned && !b.noMonth.spent) {
      box.appendChild(empty(`Nothing in ${year} yet`, 'Plan a purchase or log some spending and each month gets its own bars here. You can still click a month below to select it.'));
    }
    const max = Math.max(1, limit || 0, ...b.months.map((m) => Math.max(m.planned, m.spent)));
    const cols = b.months.map((m, i) => h('button', {
      type: 'button',
      class: `bv-mcol${m.month === ctx.month ? ' on' : ''}${m.month === ctx.today.slice(0, 7) ? ' now' : ''}`,
      'data-month': m.month,
      title: `${monthName(m.month)}: planned ${core.money(m.planned)}, spent ${core.money(m.spent)}`,
      on: { click: () => ctx.setMonth(m.month) },
    },
    h('span', { class: 'bv-mbars' },
      h('span', { class: 'bv-bar plan', style: { height: `${pct(m.planned, max)}%` } }),
      h('span', { class: `bv-bar spent${limit != null && m.spent > limit + 0.004 ? ' over' : ''}`, style: { height: `${pct(m.spent, max)}%` } }),
      limit != null ? h('span', { class: 'bv-limit', style: { bottom: `${pct(limit, max)}%` } }) : null),
    h('span', { class: 'bv-mname' }, MON[i]),
    h('span', { class: 'bv-mval plan' }, m.planned ? short(m.planned) : '-'),
    h('span', { class: 'bv-mval spent' }, m.spent ? short(m.spent) : '-')));
    box.appendChild(h('div', { class: 'bv-scroll' }, h('div', { class: 'bv-months' }, cols)));
    box.appendChild(legend(['plan', 'planned (top number)'], ['spent', 'spent (bottom number)'], limit != null ? ['limit', `monthly amount ${core.money(limit)}`] : null));
    if (b.noMonth.planned || b.noMonth.spent) {
      box.appendChild(h('div', { class: 'bv-note' }, `Not on a month yet: ${core.money(b.noMonth.planned)} planned, ${core.money(b.noMonth.spent)} of it already bought.`));
    }
  }

  // ---------- 2. categories ----------
  function categories(box, ctx) {
    const { core, data, year } = ctx;
    const ys = core.yearSummary(data, year);
    const list = tree(ctx, ys);
    box.appendChild(head(`CATEGORIES ${year}`, 'Solid is spent, faint is still planned. The yellow mark is the cap.'));
    if (!list.length && !ys.loose.planned) {
      box.appendChild(empty('No categories yet', 'Make a category (for example Groceries or Music gear) and its bar appears here.'));
      return;
    }
    const yearly = (r) => r.cap != null && r.per !== 'month';
    const max = Math.max(1, ys.loose.planned, ...list.map(({ r }) => Math.max(r.planned, r.assigned, yearly(r) ? r.cap : 0)));
    const row = (name, full, depth, r) => {
      const cap = yearly(r) ? r.cap : null;
      const bar = (cls, from, to) => (to > from + 0.004 ? h('span', { class: `bv-seg ${cls}`, style: { left: `${pct(from, max)}%`, width: `${pct(to, max) - pct(from, max)}%` } }) : null);
      const within = cap != null ? Math.min : (v) => v;
      let words = 'no cap', cls = '';
      if (r.per === 'month' && r.cap != null) {
        words = r.over ? `over ${core.money(r.cap)} a month in ${r.overMonths.map((m) => MON[Number(m.slice(5, 7)) - 1]).join(', ')}` : `cap ${core.money(r.cap)} a month`;
        cls = r.over ? 'over' : '';
      } else if (cap != null) {
        words = r.over ? `over by ${core.money(-r.free)}` : `${core.money(r.free)} free of ${core.money(cap)}`;
        cls = r.over ? 'over' : '';
      }
      const aside = core.cents(r.assigned - r.planned);
      return h('div', { class: `bv-crow ${cls}`, title: full },
        h('div', { class: 'bv-cname', style: { 'padding-left': `${Math.min(depth, 5) * 14}px` } }, depth ? h('span', { class: 'bv-twig' }, '└ ') : null, name),
        h('div', { class: 'bv-track' },
          bar('plan', 0, within(r.planned, cap)),
          bar('aside', within(r.planned, cap), within(r.assigned, cap)),
          bar('spent', 0, within(r.spent, cap)),
          cap != null && r.assigned > cap + 0.004 ? bar('over', cap, r.assigned) : null,
          cap != null ? h('span', { class: 'bv-cap', style: { left: `${pct(cap, max)}%` } }) : null),
        h('div', { class: 'bv-cnums' },
          h('div', null, `spent ${core.money(r.spent)} · planned ${core.money(r.planned)}`),
          h('div', { class: 'bv-cstat' }, words, aside > 0 ? ` · ${core.money(aside)} set aside` : '')));
    };
    const rows = list.map(({ cat, r, depth }) => row(cat.name, pathName(ctx, cat.id), depth, r));
    if (ys.loose.planned) rows.push(row('No category', 'Not in any category', 0, { planned: ys.loose.planned, spent: ys.loose.spent, assigned: ys.loose.planned, cap: null, per: 'year', over: false, overMonths: [] }));
    box.appendChild(h('div', { class: 'bv-cats' }, rows));
    box.appendChild(legend(['spent', 'spent'], ['plan', 'still planned'], ['aside', 'set aside by a sub-category cap'], ['limit', 'cap'], ['over', 'over the cap']));
  }

  // ---------- 3. burndown ----------
  function burndown(box, ctx) {
    const { core, data, year } = ctx;
    const ys = core.yearSummary(data, year);
    const tops = tree(ctx, ys).filter((t) => t.depth === 0);
    if (state.burnCat && !tops.some((t) => t.cat.id === state.burnCat)) state.burnCat = '';
    const pick = h('select', { class: 'bv-select', 'aria-label': 'Category', on: { change: (e) => { state.burnCat = e.target.value; draw(); } } },
      h('option', { value: '' }, 'Everything'),
      tops.map((t) => h('option', { value: t.cat.id }, t.cat.name)));
    pick.value = state.burnCat;
    box.appendChild(head(`BURNDOWN ${year}`, 'Running total through the year.', pick));

    const ids = state.burnCat ? new Set(core.subtree(data, state.burnCat)) : null;
    const rows = rowsOf(ctx).filter((r) => !ids || ids.has(r.item.cat));
    const spend = core.spendForYear(data, year).filter((x) => !ids || ids.has(x.cat));
    const slot = (m) => {
      const r = rows.filter((x) => x.month === m), sp = m ? spend.filter((x) => x.date.slice(0, 7) === m) : [];
      const logged = sum(core, sp, (x) => x.amount);
      return { planned: core.cents(sum(core, r, (x) => x.price) + logged), spent: core.cents(sum(core, r.filter((x) => x.state === 'paid'), (x) => x.price) + logged) };
    };
    const per = core.monthsOfYear(year).map(slot);
    const loose = slot(null);
    if (loose.planned || loose.spent) per.push(loose);
    const planned = sum(core, per, (x) => x.planned), spent = sum(core, per, (x) => x.spent);

    const cr = state.burnCat ? ys.cats.get(state.burnCat) : null;
    const limit = cr ? (cr.per === 'month' ? null : cr.cap) : ys.total;
    const over = cr ? cr.over : ys.over;
    const stats = [stat('Spent', core.money(spent)), stat('Planned', core.money(planned), 'cyan')];
    if (limit != null) {
      stats.push(stat(cr ? 'Cap' : 'Yearly total', core.money(limit), 'yellow'));
      const remain = core.cents(limit - spent);
      stats.push(stat(remain < 0 ? 'Spent past it' : 'Left to spend', core.money(Math.abs(remain)), remain < 0 ? 'pink' : ''));
      const held = cr ? cr.assigned : ys.assigned;
      const free = core.cents(limit - held);
      stats.push(stat(over ? 'Plan is over by' : 'Not yet spoken for', core.money(Math.abs(free)), over ? 'pink' : ''));
    }
    box.appendChild(h('div', { class: 'bv-stats' }, stats));
    if (!planned && !spent) {
      box.appendChild(empty('No money in this view yet', `Add a plan or log spending for ${year} and the lines start climbing.`));
      return;
    }

    const W = Math.max(560, box.bvWidth), H = 320, L = 56, R = 16, T = 14;
    const max = Math.max(1, limit || 0, planned, spent) * 1.08;
    const n = per.length;
    const B = n > 12 ? 44 : 30; // the "no month" label sits on its own line so it never runs into Dec
    const x = (i) => L + ((W - L - R) * i) / (n - 1);
    const y = (v) => T + (H - T - B) * (1 - v / max);
    let a = 0, b = 0;
    const planPts = per.map((p) => { a += p.planned; return a; });
    const spentPts = per.map((p) => { b += p.spent; return b; });
    // the solid line never runs into months that have not happened (unless something there is already paid)
    let lastPaid = -1;
    per.slice(0, 12).forEach((p, i) => { if (p.spent) lastPaid = i; });
    const nowYear = Number(ctx.today.slice(0, 4));
    const upTo = year < nowYear ? n - 1 : year === nowYear ? Math.max(Number(ctx.today.slice(5, 7)) - 1, lastPaid) : lastPaid;
    const line = (pts) => pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');

    const chart = svg(W, H, `Running total for ${year}: spent ${core.money(spent)}, planned ${core.money(planned)}`);
    for (let i = 0; i <= 4; i++) {
      const v = (max * i) / 4;
      chart.appendChild(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'bv-grid' }));
      chart.appendChild(s('text', { x: L - 8, y: y(v) + 4, class: 'bv-axis', 'text-anchor': 'end' }, short(v)));
    }
    per.forEach((p, i) => chart.appendChild(s('text', { x: x(i), y: H - B + (i < 12 ? 20 : 35), class: 'bv-axis', 'text-anchor': i < 12 ? 'middle' : 'end' }, i < 12 ? MON[i] : 'no month')));
    if (limit != null) {
      chart.appendChild(s('line', { x1: L, x2: W - R, y1: y(limit), y2: y(limit), class: 'bv-l-limit' }));
      chart.appendChild(s('text', { x: L + 6, y: y(limit) - 6, class: 'bv-axis yellow' }, `${cr ? 'cap' : 'total'} ${core.money(limit)}`));
    }
    chart.appendChild(s('path', { d: line(planPts), class: 'bv-l-plan' }));
    if (upTo >= 0) {
      const pts = spentPts.slice(0, upTo + 1);
      chart.appendChild(s('path', { d: `${line(pts)} L${x(upTo).toFixed(1)},${y(0)} L${x(0)},${y(0)} Z`, class: 'bv-l-area' }));
      chart.appendChild(s('path', { d: line(pts), class: `bv-l-spent${limit != null && spent > limit + 0.004 ? ' over' : ''}` }));
      pts.forEach((v, i) => chart.appendChild(s('circle', { cx: x(i), cy: y(v), r: 3, class: 'bv-dot' }, s('title', null, `${i < 12 ? MON[i] : 'No month'}: ${core.money(v)} spent so far`))));
    }
    box.appendChild(h('div', { class: 'bv-scroll' }, chart));
    box.appendChild(legend(['spent', 'spent so far'], ['dash', 'planned'], limit != null ? ['limit', cr ? 'category cap' : 'yearly total'] : null));
    if (loose.spent && upTo < n - 1) box.appendChild(h('div', { class: 'bv-note' }, `${core.money(loose.spent)} was bought without a date, so it is in "Spent" but not on the solid line.`));
    if (cr && cr.per === 'month' && cr.cap != null) box.appendChild(h('div', { class: 'bv-note' }, `This category has a cap of ${core.money(cr.cap)} a month, so there is no yearly cap line.`));
    if (!cr && ys.total == null) box.appendChild(h('div', { class: 'bv-note' }, 'Set a yearly total to see a limit line and how much is left.'));
  }

  // ---------- 4. split ----------
  function donut(core, title, sub, parts, emptyWords) {
    const card = h('div', { class: 'bv-card' }, h('div', { class: 'bv-card-t' }, title), h('div', { class: 'bv-sub' }, sub));
    const list = parts.filter((p) => p.value > 0);
    const total = sum(core, list, (p) => p.value);
    if (!total) { card.appendChild(h('p', { class: 'bv-note' }, emptyWords)); return card; }
    const r = 78, C = 2 * Math.PI * r;
    const chart = svg(220, 220, `${title}: ${list.map((p) => `${p.name} ${core.money(p.value)}`).join(', ')}`,
      s('polygon', { points: poly(110, 110, 106, 6, -90), class: 'bv-geo' }),
      s('circle', { cx: 110, cy: 110, r: 58, class: 'bv-geo' }));
    let at = 0;
    list.forEach((p) => {
      const len = (p.value / total) * C;
      chart.appendChild(s('circle', { cx: 110, cy: 110, r, fill: 'none', stroke: p.color, 'stroke-width': 26, 'stroke-dasharray': `${Math.max(0.5, len - (list.length > 1 ? 2 : 0))} ${C}`, 'stroke-dashoffset': -at, transform: 'rotate(-90 110 110)' }, s('title', null, `${p.name}: ${core.money(p.value)}`)));
      at += len;
    });
    chart.appendChild(s('text', { x: 110, y: 110, class: 'bv-center', 'text-anchor': 'middle' }, short(total)));
    chart.appendChild(s('text', { x: 110, y: 128, class: 'bv-axis', 'text-anchor': 'middle' }, 'total'));
    card.appendChild(chart);
    card.appendChild(h('div', { class: 'bv-keys' }, list.map((p) => h('div', null,
      h('i', { class: 'bv-key', style: { background: p.color } }),
      h('span', { class: 'bv-keyname' }, p.name),
      h('span', null, `${core.money(p.value)} · ${Math.round((p.value / total) * 100)}%`)))));
    return card;
  }
  const poly = (cx, cy, r, n, start) => Array.from({ length: n }, (_, i) => {
    const t = ((start + (360 / n) * i) * Math.PI) / 180;
    return `${(cx + r * Math.cos(t)).toFixed(1)},${(cy + r * Math.sin(t)).toFixed(1)}`;
  }).join(' ');

  function split(box, ctx) {
    const { core, data, year } = ctx;
    const rows = rowsOf(ctx), spend = core.spendForYear(data, year);
    const logged = sum(core, spend, (x) => x.amount);
    box.appendChild(head(`SPLIT ${year}`, 'Two ways to cut the same money.'));
    if (!sum(core, rows, (r) => r.price) && !logged) {
      box.appendChild(empty(`Nothing to split in ${year}`, 'Plan something or log spending and the circles fill in.'));
      return;
    }
    const sides = [
      { name: 'Budget for', value: sum(core, rows.filter((r) => r.item.side === 'budget'), (r) => r.price), color: PALETTE[0] },
      { name: 'Wants', value: sum(core, rows.filter((r) => r.item.side === 'want'), (r) => r.price), color: PALETTE[3] },
      { name: 'Logged spending (not marked either way)', value: logged, color: PALETTE[8] },
    ];
    const by = new Map();
    const add = (cat, v) => { const top = topOf(ctx, cat); const key = top ? top.id : ''; by.set(key, core.cents((by.get(key) || 0) + v)); };
    rows.filter((r) => r.state === 'paid').forEach((r) => add(r.item.cat, r.price));
    spend.forEach((x) => add(x.cat, x.amount));
    let cats = [...by].map(([id, value]) => ({ name: id ? core.catById(data, id).name : 'No category', value })).sort((a, b) => b.value - a.value);
    if (cats.length > 8) cats = [...cats.slice(0, 7), { name: 'Everything else', value: sum(core, cats.slice(7), (c) => c.value) }];
    cats.forEach((c, i) => { c.color = PALETTE[i % PALETTE.length]; });
    box.appendChild(h('div', { class: 'bv-pair' },
      donut(core, 'WANTS vs BUDGET FOR', 'Everything planned or bought this year', sides, 'Nothing planned or bought yet.'),
      donut(core, 'SPENT BY CATEGORY', 'Only money already spent', cats, 'Nothing spent yet this year.')));
  }

  // ---------- 5. calendar ----------
  function calendar(box, ctx) {
    calCtx = ctx;
    const { core, data, month } = ctx;
    const rows = core.monthRows(data, month), spend = core.monthSpend(data, month);
    const nav = (n, words) => h('button', { type: 'button', class: 'bv-btn', 'data-nav': n, on: { click: () => ctx.setMonth(core.addMonths(month, n)) } }, words);
    box.appendChild(head(monthName(month).toUpperCase(), 'Items with no particular day sit in the strip above the grid.', nav(-1, '◄ PREVIOUS'), nav(1, 'NEXT ►')));

    const days = new Map(), strip = [];
    const put = (day, chip) => { const n = Number(day.slice(8)); if (!days.has(n)) days.set(n, []); days.get(n).push(chip); };
    const inMonth = (d) => !!d && d.slice(0, 7) === month;
    for (const r of rows) {
      const paid = r.state === 'paid';
      const chip = { cls: paid ? 'paid' : 'plan', name: r.item.name, price: r.price, words: paid ? 'paid' : 'coming up' };
      if (paid && inMonth(r.date)) put(r.date, chip);
      else if (!paid && inMonth(r.item.tags.want)) put(r.item.tags.want, { ...chip, words: 'wanted this day' });
      else if (!paid && inMonth(r.item.tags.by)) put(r.item.tags.by, { ...chip, words: 'buy by this day' });
      else strip.push(chip);
    }
    for (const x of spend) put(x.date, { cls: 'spend', name: x.note || x.sub || x.kind || 'Spending', price: x.amount, words: 'logged spending' });

    const paid = sum(core, rows.filter((r) => r.state === 'paid'), (r) => r.price);
    const coming = sum(core, rows.filter((r) => r.state === 'planned'), (r) => r.price);
    box.appendChild(h('div', { class: 'bv-stats' }, stat('Paid', core.money(paid)), stat('Still coming', core.money(coming), 'cyan'), stat('Logged spending', core.money(sum(core, spend, (x) => x.amount)), 'yellow')));
    const chipNode = (c) => h('div', { class: `bv-chip ${c.cls}`, title: `${c.name}: ${core.money(c.price)} (${c.words})` }, h('span', { class: 'bv-chipname' }, c.name), h('span', { class: 'bv-chipval' }, short(c.price)));
    if (strip.length) box.appendChild(h('div', { class: 'bv-strip' }, h('span', { class: 'bv-sub' }, 'NO SET DAY'), strip.map(chipNode)));
    if (!rows.length && !spend.length) box.appendChild(h('div', { class: 'bv-note' }, 'Nothing planned or spent in this month yet.'));

    const first = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1).getDay();
    const cells = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => h('div', { class: 'bv-dow' }, d));
    for (let i = 0; i < first; i++) cells.push(h('div', { class: 'bv-day blank' }));
    for (let n = 1; n <= core.daysIn(month); n++) {
      const list = days.get(n) || [];
      const day = `${month}-${String(n).padStart(2, '0')}`, today = ctx.today === day;
      // the day's colour: how much is on it. Up to $100 green, over $100 yellow, over $200 red
      const total = list.reduce((t, c) => t + c.price, 0), lvl = total > 200 ? 'r' : total > 100 ? 'y' : 'g';
      const cell = h('div', { class: `bv-day lvl-${lvl}${today ? ' today' : ''}` },
        h('div', { class: 'bv-daynum', title: `${core.money(total)} on this day` }, h('span', {}, n, today ? ' today' : ''), total ? h('span', { class: 'bv-daytot' }, short(total)) : null),
        list.slice(0, 3).map(chipNode));
      if (!list.length) cell.appendChild(dayPlus(cell, day));
      if (list.length > 3) {
        const rest = list.slice(3);
        cell.appendChild(h('button', { type: 'button', class: 'bv-more', on: { click: (e) => { e.target.remove(); rest.forEach((c) => cell.appendChild(chipNode(c))); } } }, `+${rest.length} more`));
      }
      cells.push(cell);
    }
    box.appendChild(h('div', { class: 'bv-cal' }, cells));
    box.appendChild(legend(['spent', 'paid'], ['planbox', 'coming up'], ['limit', 'logged spending']));
  }

  // the + on an empty day: a small form right in the day, for something planned on that day
  function dayPlus(cell, day) {
    const b = h('button', { type: 'button', class: 'bv-plus', title: 'Add something to this day', 'aria-label': `Add something on ${day}` }, '+');
    b.addEventListener('click', () => {
      const ctx = calCtx, core = ctx.core;
      const name = h('input', { class: 'bv-in', placeholder: 'what', maxlength: '120' }), price = h('input', { class: 'bv-in', placeholder: '$', inputmode: 'decimal' });
      const form = h('form', { class: 'bv-dayform' }, name, price, h('button', { type: 'submit', class: 'bv-btn' }, 'ADD'));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!name.value.trim()) return name.focus();
        const p = core.amount(price.value);
        if (price.value.trim() && p == null) return price.focus();
        ctx.op({ op: 'item.add', item: { id: core.uid('i'), cat: null, name: name.value, price: p || 0, kind: 'once', month: day.slice(0, 7), side: 'budget', tags: { want: day } } });
      });
      b.replaceWith(form);
      name.focus();
    });
    return b;
  }
  let calCtx = null;

  // ---------- 6. rings ----------
  function thermometer(core, ys) {
    const target = ys.total != null ? ys.total : ys.planned;
    const share = (v) => (target > 0 ? Math.min(1, v / target) : v > 0 ? 1 : 0);
    const color = ys.total != null && ys.spent > ys.total + 0.004 ? '#FF2E9A' : '#00FF88';
    const top = 34, bottom = 232, span = bottom - top;
    const chart = svg(240, 300, `Whole plan: bought ${core.money(ys.spent)} of ${core.money(target)}`,
      s('circle', { cx: 120, cy: 142, r: 112, class: 'bv-geo' }),
      s('circle', { cx: 120, cy: 142, r: 64, class: 'bv-geo' }),
      s('polygon', { points: poly(120, 142, 112, 3, -90), class: 'bv-geo strong' }),
      s('polygon', { points: poly(120, 142, 112, 3, 90), class: 'bv-geo strong' }),
      s('rect', { x: 104, y: top - 10, width: 32, height: span + 30, rx: 16, class: 'bv-glass' }),
      s('circle', { cx: 120, cy: 260, r: 28, class: 'bv-glass' }),
      s('circle', { cx: 120, cy: 260, r: 20, fill: ys.spent > 0 ? color : '#06150D' }),
      s('rect', { x: 111, y: bottom - span * share(ys.spent), width: 18, height: ys.spent > 0 ? span * share(ys.spent) + 12 : 0, fill: color }));
    if (ys.planned > 0) {
      const y = bottom - span * share(ys.planned);
      chart.appendChild(s('line', { x1: 92, x2: 148, y1: y, y2: y, class: `bv-l-plan${ys.over ? ' over' : ''}` }));
      chart.appendChild(s('text', { x: 154, y: y + 4, class: 'bv-axis cyan' }, 'planned'));
    }
    [0, 0.25, 0.5, 0.75, 1].forEach((f) => {
      const y = bottom - span * f;
      chart.appendChild(s('line', { x1: 96, x2: 104, y1: y, y2: y, class: 'bv-tick' }));
      chart.appendChild(s('text', { x: 90, y: y + 4, class: 'bv-axis', 'text-anchor': 'end' }, short(target * f)));
    });
    const free = ys.total == null ? null : ys.unassigned;
    return h('div', { class: 'bv-card bv-thermo' },
      h('div', { class: 'bv-card-t' }, 'THE WHOLE PLAN'),
      chart,
      h('div', { class: 'bv-big' }, target > 0 ? `${Math.round((ys.spent / target) * 100)}%` : '-'),
      h('div', null, `${core.money(ys.spent)} bought of ${core.money(target)}`),
      h('div', { class: `bv-sub${ys.over ? ' pink' : ''}` }, ys.total == null ? 'No yearly total set, so this measures against what you planned.' : ys.over ? `The plan is ${core.money(-free)} over your total.` : `${core.money(free)} of the total is not spoken for.`));
  }
  function ring(ctx, name, r) {
    const { core } = ctx;
    const capped = r.cap != null && r.per !== 'month';
    const target = capped ? r.cap : r.planned;
    const share = target > 0 ? r.spent / target : r.spent > 0 ? 1 : 0;
    const R = 40, C = 2 * Math.PI * R;
    const color = r.over ? '#FF2E9A' : share >= 1 ? '#3FF2FF' : '#00FF88';
    const chart = svg(104, 104, `${name}: ${Math.round(share * 100)}% bought`,
      s('polygon', { points: poly(52, 52, 33, 3, -90), class: 'bv-geo' }),
      s('polygon', { points: poly(52, 52, 33, 3, 90), class: 'bv-geo' }),
      s('circle', { cx: 52, cy: 52, r: R, class: 'bv-ringbase' }),
      share > 0 ? s('circle', { cx: 52, cy: 52, r: R, fill: 'none', stroke: color, 'stroke-width': 9, 'stroke-dasharray': `${C * Math.min(1, share)} ${C}`, transform: 'rotate(-90 52 52)' }) : null,
      s('text', { x: 52, y: 57, class: 'bv-center small', 'text-anchor': 'middle' }, target > 0 || r.spent > 0 ? (target > 0 ? `${Math.round(share * 100)}%` : 'over') : '-'));
    let words = capped ? `of ${core.money(target)} cap` : `of ${core.money(target)} planned`;
    if (r.per === 'month' && r.cap != null) words += ` · cap ${core.money(r.cap)} a month`;
    return h('div', { class: `bv-ring${r.over ? ' over' : ''}` }, chart,
      h('div', { class: 'bv-ringname' }, name),
      h('div', null, core.money(r.spent)),
      h('div', { class: 'bv-sub' }, words),
      r.over ? h('div', { class: 'bv-sub pink' }, r.per === 'month' ? 'over the monthly cap in some months' : r.spent > r.cap + 0.004 ? 'over the cap' : 'the plan is over the cap') : null);
  }
  function rings(box, ctx) {
    const { core, data, year } = ctx;
    const ys = core.yearSummary(data, year);
    const list = tree(ctx, ys);
    box.appendChild(head(`GOALS ${year}`, 'How much of each goal is already bought.'));
    const cards = list.map(({ cat, r }) => ring(ctx, pathName(ctx, cat.id), r));
    if (ys.loose.planned) cards.push(ring(ctx, 'No category', { cap: null, per: 'year', planned: ys.loose.planned, spent: ys.loose.spent, over: false }));
    const nothing = !cards.length && ys.total == null && !ys.planned;
    if (nothing) {
      box.appendChild(empty('No goals yet', 'Set a yearly total or add a category with something in it, and its ring shows up here.'));
      return;
    }
    box.appendChild(h('div', { class: 'bv-goals' }, thermometer(core, ys), h('div', { class: 'bv-ringgrid' }, cards.length ? cards : h('p', { class: 'bv-note' }, 'Add categories to get a ring for each one.'))));
  }

  // ---------- 7. timeline ----------
  function timeline(box, ctx) {
    const { core, data, year } = ctx;
    const start = Date.UTC(year, 0, 1), span = Date.UTC(year + 1, 0, 1) - start;
    const pos = (day) => Math.max(0, Math.min(100, ((Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8))) - start) / span) * 100));
    const here = (day) => !!day && Number(day.slice(0, 4)) === year;
    const mid = (m) => `${m}-15`;

    const lanes = new Map();
    const lane = (item) => { if (!lanes.has(item.id)) lanes.set(item.id, { item, rows: [] }); return lanes.get(item.id); };
    rowsOf(ctx).forEach((r) => lane(r.item).rows.push(r));
    // things still waiting for a month: this year's wishlist, and "someday" things with a date tag in this year
    data.items.filter((i) => i.kind === 'once' && !i.bought && !i.month && core.live(data, i))
      .filter((i) => i.year === year || (i.year == null && ['want', 'by', 'after'].some((k) => here(i.tags[k]))))
      .forEach((i) => lane(i));
    const spend = core.spendForYear(data, year);
    box.appendChild(head(`TIMELINE ${year}`, 'One line per thing, from January to December.'));
    if (!lanes.size && !spend.length) {
      box.appendChild(empty(`The line for ${year} is clear`, 'Plan a purchase or add something to your wishlist and it appears on the timeline.'));
      return;
    }
    const mark = (cls, day, title) => h('span', { class: `bv-mark ${cls}`, style: { left: `${pos(day)}%` }, title });
    const nowAt = here(ctx.today) ? pos(ctx.today) : null;
    const track = (...marks) => h('div', { class: 'bv-ltrack' }, nowAt != null ? h('span', { class: 'bv-now', style: { left: `${nowAt}%` } }) : null, marks);

    const order = [...lanes.values()].map((l) => {
      const dates = l.rows.filter((r) => r.month).map((r) => r.date || mid(r.month));
      const tags = [l.item.tags.want, l.item.tags.by, l.item.tags.after].filter(here);
      return { ...l, sort: (dates.length ? dates : tags).sort()[0] || '9999' };
    }).sort((a, b) => a.sort.localeCompare(b.sort) || a.item.name.localeCompare(b.item.name));

    const out = order.map(({ item, rows }) => {
      const t = item.tags, marks = [], words = [];
      const open = rows.length ? rows.some((r) => r.state === 'planned') : !item.bought;
      if (open && t.after && t.after > `${year}-01-01`) {
        marks.push(h('span', { class: 'bv-block', style: { width: `${t.after > `${year}-12-31` ? 100 : pos(t.after)}%` }, title: `Don't buy before ${dayName(t.after, year)}` }));
      }
      for (const r of rows) {
        if (!r.month) continue;
        const day = r.date && here(r.date) ? r.date : mid(r.month);
        const paid = r.state === 'paid';
        marks.push(mark(`${paid ? 'paid' : 'plan'}${item.kind === 'monthly' ? ' rep' : ''}`, day, `${item.name}: ${paid ? 'bought' : 'planned'} ${r.date ? dayName(r.date, year) : monthName(r.month)}, ${core.money(r.price)}`));
      }
      if (open && here(t.want)) marks.push(mark('want', t.want, `Wanted on ${dayName(t.want, year)}`));
      if (open && here(t.by)) marks.push(mark('by', t.by, `Buy by ${dayName(t.by, year)}`));

      if (item.kind === 'monthly') words.push(`every month, ${core.money(sum(core, rows, (r) => r.price))} this year`);
      else if (item.bought) words.push(`bought ${core.money(item.bought.price)}${item.bought.date ? ` on ${dayName(item.bought.date, year)}` : ', no date'}`);
      else words.push(`${core.money(item.price)}${item.month ? ` in ${MON[Number(item.month.slice(5, 7)) - 1]}` : ', no month yet'}`);
      if (open && t.by) words.push(`buy by ${dayName(t.by, year)}`);
      if (open && t.after) words.push(`not before ${dayName(t.after, year)}`);
      if (open && t.want) words.push(`want ${dayName(t.want, year)}`);
      if (open && t.when) words.push(core.WHEN[t.when]);
      return h('div', { class: 'bv-lane' },
        h('div', { class: 'bv-lname', title: `${item.name} (${pathName(ctx, item.cat)})${item.note ? `\n${item.note}` : ''}` }, h('b', null, item.name), h('span', null, words.join(' · '))),
        track(marks));
    });
    if (spend.length) {
      out.push(h('div', { class: 'bv-lane' },
        h('div', { class: 'bv-lname' }, h('b', null, 'Logged spending'), h('span', null, `${spend.length} ${spend.length === 1 ? 'entry' : 'entries'}, ${core.money(sum(core, spend, (x) => x.amount))}`)),
        track(spend.map((x) => mark('spend', x.date, `${dayName(x.date, year)}: ${x.note || x.sub || x.kind || 'Spending'}, ${core.money(x.amount)}`)))));
    }
    const axis = h('div', { class: 'bv-lane axis' }, h('div', { class: 'bv-lname' }, nowAt != null ? h('span', null, `blue line = today, ${dayName(ctx.today, year)}`) : null),
      h('div', { class: 'bv-ltrack' }, MON.map((m, i) => h('span', { class: 'bv-tmonth', style: { left: `${(i / 12) * 100}%` } }, m))));
    box.appendChild(h('div', { class: 'bv-scroll' }, h('div', { class: 'bv-timeline' }, axis, out)));
    box.appendChild(legend(['spent', 'bought'], ['planbox', 'planned'], ['limit', 'buy by'], ['block', "don't buy before"], ['want', 'wanted on'], ['spend', 'logged spending']));
  }

  // ---------- 8. treemap ----------
  // squarified treemap: list sorted big to small, each { value }; returns the same entries with x, y, w, h
  function squarify(list, x, y, w, ht) {
    const total = list.reduce((t, n) => t + n.value, 0);
    if (!total || w <= 0 || ht <= 0) return [];
    const nodes = list.map((n) => ({ ...n, area: (n.value / total) * w * ht }));
    const out = [];
    const worst = (row, side) => {
      const a = row.reduce((t, n) => t + n.area, 0);
      const max = Math.max(...row.map((n) => n.area)), min = Math.min(...row.map((n) => n.area));
      return Math.max((side * side * max) / (a * a), (a * a) / (side * side * min));
    };
    let i = 0;
    while (i < nodes.length) {
      const side = Math.max(0.001, Math.min(w, ht));
      const row = [nodes[i++]];
      while (i < nodes.length && worst([...row, nodes[i]], side) <= worst(row, side)) row.push(nodes[i++]);
      const area = row.reduce((t, n) => t + n.area, 0);
      const thick = area / side;
      let at = 0;
      for (const n of row) {
        const len = n.area / thick;
        out.push(w >= ht ? { ...n, x, y: y + at, w: thick, h: len } : { ...n, x: x + at, y, w: len, h: thick });
        at += len;
      }
      if (w >= ht) { x += thick; w -= thick; } else { y += thick; ht -= thick; }
    }
    return out;
  }
  function treemap(box, ctx) {
    const { core, data, year } = ctx;
    const spentOnly = state.treeMode === 'SPENT';
    const toggle = ['SPENT', 'PLANNED'].map((m) => h('button', { type: 'button', class: `bv-btn${state.treeMode === m ? ' on' : ''}`, 'data-mode': m, 'aria-pressed': state.treeMode === m, on: { click: () => { state.treeMode = m; draw(); } } }, m));
    box.appendChild(head(`TREEMAP ${year}`, spentOnly ? 'Where the money went. Bigger box, more money.' : 'Where the money is planned to go, including what is already bought.', ...toggle));

    const groups = new Map();
    const add = (cat, key, name, v) => {
      if (!(v > 0)) return;
      const top = topOf(ctx, cat), id = top ? top.id : '';
      if (!groups.has(id)) groups.set(id, { name: top ? top.name : 'No category', items: new Map() });
      const items = groups.get(id).items;
      if (!items.has(key)) items.set(key, { name, value: 0 });
      items.get(key).value = core.cents(items.get(key).value + v);
    };
    rowsOf(ctx).filter((r) => !spentOnly || r.state === 'paid').forEach((r) => add(r.item.cat, r.item.id, r.item.name, r.price));
    core.spendForYear(data, year).forEach((x) => add(x.cat, `spend:${x.kind}`, x.kind || 'Logged spending', x.amount));

    const list = [...groups.values()].map((g) => {
      const items = [...g.items.values()].sort((a, b) => b.value - a.value);
      return { name: g.name, items, value: sum(core, items, (i) => i.value) };
    }).sort((a, b) => b.value - a.value);
    list.forEach((g, i) => { g.color = PALETTE[i % PALETTE.length]; });
    if (!list.length) {
      box.appendChild(empty(spentOnly ? `Nothing spent in ${year} yet` : `Nothing planned in ${year} yet`, spentOnly ? 'Mark something as bought or log spending. PLANNED shows what you intend to buy.' : 'Add something to your plan and it gets a box here.'));
      return;
    }
    const W = Math.max(320, box.bvWidth), H = 440;
    const map = h('div', { class: 'bv-map', style: { height: `${H}px` } });
    const place = (node, r) => { Object.assign(node.style, { left: `${(r.x / W) * 100}%`, top: `${r.y}px`, width: `${(r.w / W) * 100}%`, height: `${r.h}px` }); return node; };
    for (const g of squarify(list, 0, 0, W, H)) {
      const group = place(h('div', { class: 'bv-group', title: `${g.name}: ${core.money(g.value)}` }), g);
      group.style.setProperty('--bv-c', g.color);
      const titled = g.w >= 60 && g.h >= 44;
      if (titled) group.appendChild(h('div', { class: 'bv-grouphead' }, `${g.name} ${core.money(g.value)}`));
      const top = titled ? 18 : 0, iw = Math.max(0, g.w - 4), ih = Math.max(0, g.h - 4 - top);
      for (const t of squarify(g.items, 0, 0, iw, ih)) {
        const tile = h('div', { class: 'bv-tile', title: `${g.name} / ${t.name}: ${core.money(t.value)}` },
          t.w >= 48 && t.h >= 20 ? h('span', { class: 'bv-tname' }, t.name) : null,
          t.w >= 48 && t.h >= 36 ? h('span', null, core.money(t.value)) : null);
        Object.assign(tile.style, { left: `${(t.x / iw) * 100}%`, top: `${top + t.y}px`, width: `${(t.w / iw) * 100}%`, height: `${t.h}px` });
        group.appendChild(tile);
      }
      map.appendChild(group);
    }
    box.appendChild(map);
    box.appendChild(h('div', { class: 'bv-legend' }, list.map((g) => h('span', null, h('i', { class: 'bv-key', style: { background: g.color } }), `${g.name} ${core.money(g.value)}`))));
  }

  // ---------- 9. what can I afford ----------
  function afford(box, ctx) {
    const { core, data, month } = ctx;
    const a = core.affordable(data, month, ctx.today);
    box.appendChild(head('WHAT CAN I AFFORD', `Looking at ${monthName(month)}.`,
      h('button', { type: 'button', class: 'bv-btn', 'data-nav': -1, on: { click: () => ctx.setMonth(core.addMonths(month, -1)) } }, '◄ PREVIOUS'),
      h('button', { type: 'button', class: 'bv-btn', 'data-nav': 1, on: { click: () => ctx.setMonth(core.addMonths(month, 1)) } }, 'NEXT ►')));
    if (a.room == null) {
      box.appendChild(empty('I need a limit first', `Set a total for ${core.yearOf(month)} or a monthly spending amount. Then this page can work out how much room is left and what fits in it.`));
    } else {
      box.appendChild(h('div', { class: `bv-room${a.room > 0 ? '' : ' none'}` },
        h('span', null, 'ROOM LEFT'), h('b', null, core.money(a.room)),
        h('span', { class: 'bv-sub' }, a.basis === 'month' ? 'Your monthly amount, minus what is spent and still coming this month.' : "Your yearly total, minus what is spent so far and this month's bills.")));
    }
    if (!a.list.length) {
      box.appendChild(empty('Your wishlist is empty', 'Add a one-time thing without giving it a month, and it shows up here when you want to know if it fits.'));
      return;
    }
    const card = (w, kind) => {
      const t = w.item.tags, year = core.yearOf(month);
      const info = [pathName(ctx, w.item.cat), w.item.side === 'want' ? 'want' : 'budget for'];
      if (w.due) info.push(`buy by ${dayName(w.due, year)}`);
      if (t.when) info.push(core.WHEN[t.when]);
      let tail = null;
      if (kind === 'fits') {
        tail = h('button', { type: 'button', class: 'bv-btn go', 'data-id': w.item.id, on: { click: (e) => { e.currentTarget.disabled = true; ctx.op({ op: 'schedule', id: w.item.id, month }); } } }, 'PUT IN THIS MONTH');
      } else if (kind === 'wait') tail = h('span', { class: 'bv-tag' }, `not before ${dayName(w.wait, year)}`);
      else if (kind === 'big') tail = h('span', { class: 'bv-tag' }, `${core.money(core.cents(w.item.price - a.room))} more than the room left`);
      return h('div', { class: `bv-wish ${kind}` },
        h('div', { class: 'bv-wishmain' }, h('b', null, w.item.name), h('span', { class: 'bv-sub' }, info.join(' · ')), w.item.note ? h('span', { class: 'bv-sub' }, w.item.note) : null),
        h('div', { class: 'bv-price' }, core.money(w.item.price)),
        h('div', { class: 'bv-tail' }, tail));
    };
    const section = (title, items, kind) => (items.length ? [h('div', { class: 'bv-card-t' }, title), items.map((w) => card(w, kind))] : []);
    const waiting = a.list.filter((w) => w.wait), ready = a.list.filter((w) => !w.wait);
    const list = h('div', { class: 'bv-wishes' });
    if (a.room == null) build(list, null, [section('ON YOUR WISHLIST', ready, 'plain')]);
    else {
      const fits = ready.filter((w) => w.fits);
      build(list, null, [
        fits.length ? section('FITS RIGHT NOW', fits, 'fits') : h('p', { class: 'bv-note' }, 'Nothing on your wishlist fits in the room left.'),
        fits.length > 1 ? h('p', { class: 'bv-sub' }, 'Each one fits on its own. Adding one makes the room smaller.') : null,
        section('TOO BIG FOR NOW', ready.filter((w) => !w.fits), 'big'),
      ]);
    }
    build(list, null, [section('WAITING', waiting, 'wait')]);
    box.appendChild(list);
  }

  // ---------- drawing ----------
  const LENSES = { months, categories, burndown, split, calendar, rings, timeline, treemap, afford };
  function draw() {
    if (!last) return;
    const { id, el, ctx } = last;
    el.textContent = '';
    const box = h('div', { class: `bv bv-lens-${LENSES[id] ? id : 'unknown'}` });
    el.appendChild(box);
    box.bvWidth = Math.floor((box.clientWidth || 924) - 24); // inside the padding
    last.width = el.clientWidth;
    if (LENSES[id]) LENSES[id](box, ctx);
    else box.appendChild(empty('That view does not exist', 'Pick one of the other view buttons.'));
  }
  function render(id, el, ctx) {
    if (!el) return;
    last = { id, el, ctx, width: 0 };
    draw();
    // the drawn graphs are sized in pixels, so draw again when the space changes width
    if (typeof ResizeObserver !== 'function') return;
    if (!watcher) {
      watcher = new ResizeObserver(() => {
        if (!last || !last.el.clientWidth || Math.abs(last.el.clientWidth - last.width) <= 20) return;
        requestAnimationFrame(draw);
      });
    }
    watcher.disconnect();
    watcher.observe(el);
  }

  root.hsBudgetViews = { list: LIST, render };
})(window);
