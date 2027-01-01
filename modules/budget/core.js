// BUDGET: the data model and all the money math. No page, no files, no clock of its own (dates come in as arguments),
// so the same code runs in the HYPERSPACE page, the laptop's background side (main.js), the web demo and the tests.
// The model is described in MODULE.md. Every change to the data is one "op" through apply(), so the desktop page, the
// phone and the demo all change it the same way.
(function (root) {
  'use strict';
  const VERSION = 1;
  const cents = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const num = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? cents(v) : null;
    const t = String(v ?? '').replace(/[$,\s]/g, '');
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? cents(n) : null;
  };
  const amount = (v) => { const n = num(v); return n == null || n < 0 || n > 1e9 ? null : n; };
  const money = (v) => {
    const n = cents(v), a = Math.abs(n);
    return `${n < 0 ? '-' : ''}$${a.toLocaleString('en-US', { minimumFractionDigits: a % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  };
  const text = (s, max = 120) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
  // a longer note: line breaks stay, other control characters go, at most 2000 characters
  const longText = (s, max = 2000) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim().slice(0, max).trim();
  let seq = 0;
  const uid = (p = 'b') => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(s);

  // ---------- dates (plain strings: 'YYYY-MM-DD', 'YYYY-MM', 'YYYY') ----------
  const isDay = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s) && Number(s.slice(8)) <= daysIn(s.slice(0, 7));
  const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
  const isYear = (y) => Number.isInteger(y) && y >= 2000 && y <= 2200;
  const dayOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const daysIn = (m) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
  const yearOf = (s) => Number(String(s).slice(0, 4));
  const monthsOfYear = (y) => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
  const addMonths = (m, n) => { const t = yearOf(m) * 12 + Number(m.slice(5, 7)) - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };

  // ---------- what the quick "I spent..." box offers (editable; stored in the data) ----------
  const KINDS = [
    ['Food out', ['Lunch', 'Dinner', 'Fast food', 'Takeout', 'Dessert']],
    ['Groceries', ['Weekly shop', 'Snacks', 'Drinks', 'Household']],
    ['Gas', ['Car', 'Charging', 'Car wash']],
    ['Coffee', ['Coffee shop', 'Beans', 'Energy drink']],
    ['Subscriptions', ['Streaming', 'Software', 'Music service', 'Cloud', 'Membership']],
    ['Gifts', ['Birthday', 'Holiday', 'Just because']],
    ['Tools', ['Hand tools', 'Power tools', 'Consumables']],
    ['Parts', ['Computer', 'Electronics', 'Car', 'Home']],
    ['Music gear', ['Cables', 'Plugins', 'Controllers', 'Samples', 'Audio']],
    ['Games', ['Game', 'In-game', 'Hardware']],
    ['Going out', ['Show ticket', 'Bar', 'Event', 'Movie']],
    ['Clothes', ['Everyday', 'Shoes', 'Merch']],
    ['Health', ['Pharmacy', 'Gym', 'Doctor']],
    ['Pets', ['Food', 'Vet', 'Toys']],
    ['Transport', ['Parking', 'Ride share', 'Transit', 'Tolls']],
    ['Other', []],
  ].map(([name, subs]) => ({ name, subs }));
  const WHEN = { someday: 'Someday', payday: 'After payday', season: 'Next season', sale: 'When on sale', gift: 'Gift idea' };

  const empty = () => ({ v: VERSION, name: 'MY BUDGET', totals: {}, perMonth: null, cats: [], items: [], spend: [], areas: [], miscCat: null, kinds: KINDS.map((k) => ({ name: k.name, subs: [...k.subs] })), rev: 0 });

  // ---------- reading untrusted data (a file, an import, the web demo's storage) ----------
  const cleanTags = (t) => {
    const out = {};
    if (!t || typeof t !== 'object') return out;
    for (const k of ['want', 'by', 'after']) if (isDay(t[k])) out[k] = t[k];
    if (Object.hasOwn(WHEN, t.when)) out.when = t.when;
    return out;
  };
  const cleanPaid = (p) => (p && typeof p === 'object' ? { date: isDay(p.date) ? p.date : null, price: amount(p.price) ?? 0 } : null);
  function cleanItem(i) {
    if (!i || !isId(i.id)) return null;
    const kind = i.kind === 'monthly' ? 'monthly' : 'once';
    const o = { id: i.id, cat: isId(i.cat) ? i.cat : null, name: text(i.name) || 'Untitled', price: amount(i.price) ?? 0, side: i.side === 'want' ? 'want' : 'budget', kind, note: longText(i.note), tags: cleanTags(i.tags), archived: !!i.archived, area: isId(i.area) ? i.area : null };
    if (kind === 'monthly') {
      o.start = isMonth(i.start) ? i.start : dayOf().slice(0, 7);
      o.end = isMonth(i.end) && i.end >= o.start ? i.end : null;
      o.due = Number.isInteger(Number(i.due)) && Number(i.due) >= 1 && Number(i.due) <= 31 ? Number(i.due) : null; // day of the month, optional
      o.over = {};
      for (const [m, v] of Object.entries(i.over && typeof i.over === 'object' ? i.over : {})) {
        if (!isMonth(m) || !v || typeof v !== 'object') continue;
        const x = {};
        if (v.skip) x.skip = true;
        if (amount(v.price) != null) x.price = amount(v.price);
        if (v.paid) x.paid = cleanPaid(v.paid);
        if (Object.keys(x).length) o.over[m] = x;
      }
    } else {
      o.month = isMonth(i.month) ? i.month : null;
      o.year = o.month ? yearOf(o.month) : isYear(i.year) ? i.year : null;
      o.bought = cleanPaid(i.bought);
    }
    return o;
  }
  function clean(d) {
    const out = empty();
    if (!d || typeof d !== 'object') return out;
    out.name = text(d.name, 60) || out.name;
    for (const [y, v] of Object.entries(d.totals || {})) if (isYear(Number(y)) && amount(v) != null) out.totals[y] = amount(v);
    out.perMonth = amount(d.perMonth);
    const ids = new Set();
    for (const c of Array.isArray(d.cats) ? d.cats : []) {
      if (!c || !isId(c.id) || ids.has(c.id)) continue;
      ids.add(c.id);
      const caps = {};
      for (const [y, v] of Object.entries(c.caps || {})) if (isYear(Number(y))) caps[y] = v == null ? null : amount(v);
      out.cats.push({ id: c.id, parent: isId(c.parent) ? c.parent : null, name: text(c.name) || 'Untitled', caps, per: c.per === 'month' ? 'month' : 'year', collapsed: !!c.collapsed, archived: !!c.archived });
    }
    // a parent that is missing, or a loop, lands the category at the top level
    const byId = new Map(out.cats.map((c) => [c.id, c]));
    for (const c of out.cats) {
      const seen = new Set([c.id]);
      for (let p = c.parent; p; p = byId.get(p).parent) {
        if (!byId.has(p) || seen.has(p)) { c.parent = null; break; }
        seen.add(p);
      }
    }
    // WISH LIST areas: money for one part of life over time (a studio, the car, a trip), not by month
    const areaIds = new Set();
    for (const a of Array.isArray(d.areas) ? d.areas : []) {
      if (!a || !isId(a.id) || areaIds.has(a.id)) continue;
      areaIds.add(a.id);
      out.areas.push({ id: a.id, name: text(a.name) || 'Untitled', plan: amount(a.plan), note: text(a.note, 600), archived: !!a.archived });
    }
    const items = new Set();
    for (const raw of Array.isArray(d.items) ? d.items : []) {
      const i = cleanItem(raw);
      if (!i || items.has(i.id)) continue;
      items.add(i.id);
      if (i.cat && !byId.has(i.cat)) i.cat = null;
      if (i.area && !areaIds.has(i.area)) i.area = null;
      out.items.push(i);
    }
    const sp = new Set();
    for (const s of Array.isArray(d.spend) ? d.spend : []) {
      if (!s || !isId(s.id) || sp.has(s.id) || !isDay(s.date) || amount(s.amount) == null) continue;
      sp.add(s.id);
      out.spend.push({ id: s.id, date: s.date, amount: amount(s.amount), cat: byId.has(s.cat) ? s.cat : null, kind: text(s.kind, 40), sub: text(s.sub, 40), note: text(s.note, 200), archived: !!s.archived, area: areaIds.has(s.area) ? s.area : null });
    }
    // which line of a budget note became which item (note-read.js), so reading the note again adds nothing twice
    const lines = d.noteLines && typeof d.noteLines === 'object' ? Object.entries(d.noteLines).filter(([k, v]) => k.length <= 300 && k !== '__proto__' && isId(v)).slice(0, 5000) : [];
    if (lines.length) out.noteLines = Object.fromEntries(lines);
    out.miscCat = byId.has(d.miscCat) ? d.miscCat : null;
    if (Array.isArray(d.kinds) && d.kinds.length) out.kinds = d.kinds.slice(0, 60).map((k) => ({ name: text(k?.name, 40), subs: (Array.isArray(k?.subs) ? k.subs : []).slice(0, 40).map((s) => text(s, 40)).filter(Boolean) })).filter((k) => k.name);
    out.rev = Number.isInteger(d.rev) && d.rev >= 0 ? d.rev : 0;
    return out;
  }

  // ---------- looking things up ----------
  const catById = (d, id) => d.cats.find((c) => c.id === id) || null;
  const kidsOf = (d, id) => d.cats.filter((c) => (c.parent || null) === (id || null));
  const itemsOf = (d, id) => d.items.filter((i) => (i.cat || null) === (id || null));
  const subtree = (d, id) => { const out = [id]; for (let n = 0; n < out.length; n++) for (const k of d.cats) if (k.parent === out[n] && !out.includes(k.id)) out.push(k.id); return out; };
  const catPath = (d, id) => { const names = []; for (let c = catById(d, id), n = 0; c && n < 50; c = catById(d, c.parent), n++) names.unshift(c.name); return names; };
  const catArchived = (d, id) => { for (let c = catById(d, id), n = 0; c && n < 50; c = catById(d, c.parent), n++) if (c.archived) return true; return false; };
  const live = (d, thing) => !thing.archived && !catArchived(d, thing.cat);
  // a cap or total set for a year stays in force for later years until changed; earlier years are never touched
  const carried = (map, year) => { const ys = Object.keys(map || {}).map(Number).filter((y) => y <= year).sort((a, b) => b - a); return ys.length ? map[ys[0]] : null; };
  const capFor = (cat, year) => carried(cat.caps, year);
  const totalFor = (d, year) => carried(d.totals, year);

  // ---------- what one item costs, and when ----------
  // each row: { item, month ('YYYY-MM' or null = not on a month yet), year, price, state: 'planned' | 'paid' | 'skipped', date }
  function occurrences(item, year) {
    if (item.kind === 'monthly') {
      return monthsOfYear(year).filter((m) => m >= item.start && (!item.end || m <= item.end)).map((month) => {
        const o = item.over[month] || {};
        const price = o.paid ? o.paid.price : o.price ?? item.price;
        return { item, month, year, price: o.skip && !o.paid ? 0 : price, state: o.paid ? 'paid' : o.skip ? 'skipped' : 'planned', date: o.paid?.date || null };
      });
    }
    // bought: it belongs to the day it was bought, whatever it had been planned for
    if (item.bought) {
      const y = item.bought.date ? yearOf(item.bought.date) : item.year;
      return y === year ? [{ item, month: item.bought.date ? item.bought.date.slice(0, 7) : item.month, year, price: item.bought.price, state: 'paid', date: item.bought.date }] : [];
    }
    return item.year === year ? [{ item, month: item.month, year, price: item.price, state: 'planned', date: null }] : [];
  }
  const rowsForYear = (d, year, { archived = false } = {}) => d.items.filter((i) => archived || live(d, i)).flatMap((i) => occurrences(i, year));
  const spendForYear = (d, year) => d.spend.filter((s) => live(d, s) && yearOf(s.date) === year);
  const monthRows = (d, month) => rowsForYear(d, yearOf(month)).filter((r) => r.month === month && r.state !== 'skipped');
  const monthSpend = (d, month) => d.spend.filter((s) => live(d, s) && s.date.slice(0, 7) === month);
  const sum = (list, f) => cents(list.reduce((t, x) => t + f(x), 0));

  // ---------- a year: every category rolled up ----------
  // planned  = everything with a price in it that year (bought, still to buy, and logged spending)
  // spent    = the part already bought / paid / logged
  // assigned = like planned, but a sub-category with a yearly cap holds on to its whole cap (money set aside)
  // A category with a monthly cap is checked month by month instead.
  function yearSummary(d, year) {
    const rows = rowsForYear(d, year), spend = spendForYear(d, year);
    const by = new Map(), loose = { planned: 0, spent: 0 };
    const bucket = (id) => { if (!by.has(id)) by.set(id, { own: [], ownSpend: [] }); return by.get(id); };
    rows.forEach((r) => bucket(r.item.cat).own.push(r));
    spend.forEach((s) => bucket(s.cat).ownSpend.push(s));
    const cats = new Map();
    const walk = (cat) => {
      const b = by.get(cat.id) || { own: [], ownSpend: [] };
      let planned = sum(b.own, (r) => r.price) + sum(b.ownSpend, (s) => s.amount);
      let spent = sum(b.own.filter((r) => r.state === 'paid'), (r) => r.price) + sum(b.ownSpend, (s) => s.amount);
      let assigned = planned;
      const months = {};
      const addMonth = (m, v) => { if (m) months[m] = cents((months[m] || 0) + v); };
      b.own.forEach((r) => addMonth(r.month, r.price));
      b.ownSpend.forEach((s) => addMonth(s.date.slice(0, 7), s.amount));
      for (const k of kidsOf(d, cat.id)) {
        if (k.archived) continue;
        const r = walk(k);
        planned += r.planned; spent += r.spent; assigned += r.size;
        for (const [m, v] of Object.entries(r.months)) addMonth(m, v);
      }
      [planned, spent, assigned] = [cents(planned), cents(spent), cents(assigned)];
      const cap = capFor(cat, year);
      const r = { id: cat.id, planned, spent, assigned, months, cap, per: cat.per, free: null, over: false, overMonths: [], size: assigned };
      if (cap != null) {
        if (cat.per === 'month') {
          r.overMonths = Object.keys(months).filter((m) => months[m] > cap + 0.004).sort();
          r.over = r.overMonths.length > 0;
        } else {
          r.free = cents(cap - assigned);
          r.over = assigned > cap + 0.004;
          r.size = Math.max(cap, assigned); // an overage is never hidden from what is above it
        }
      }
      cats.set(cat.id, r);
      return r;
    };
    const top = kidsOf(d, null).filter((c) => !c.archived).map(walk);
    const nocat = by.get(null);
    if (nocat) {
      loose.planned = cents(sum(nocat.own, (r) => r.price) + sum(nocat.ownSpend, (s) => s.amount));
      loose.spent = cents(sum(nocat.own.filter((r) => r.state === 'paid'), (r) => r.price) + sum(nocat.ownSpend, (s) => s.amount));
    }
    const planned = cents(top.reduce((t, r) => t + r.planned, 0) + loose.planned);
    const spent = cents(top.reduce((t, r) => t + r.spent, 0) + loose.spent);
    const assigned = cents(top.reduce((t, r) => t + r.size, 0) + loose.planned);
    const total = totalFor(d, year);
    return {
      year, total, planned, spent, assigned, loose, cats,
      unassigned: total == null ? null : cents(total - assigned),
      left: total == null ? null : cents(total - spent),
      over: total != null && assigned > total + 0.004,
    };
  }

  // the twelve months of a year, plus what has no month yet
  function byMonth(d, year) {
    const rows = rowsForYear(d, year), spend = spendForYear(d, year);
    const months = monthsOfYear(year).map((month) => {
      const r = rows.filter((x) => x.month === month), s = spend.filter((x) => x.date.slice(0, 7) === month);
      const logged = sum(s, (x) => x.amount);
      return {
        month, planned: cents(sum(r, (x) => x.price) + logged), spent: cents(sum(r.filter((x) => x.state === 'paid'), (x) => x.price) + logged),
        budget: sum(r.filter((x) => x.item.side === 'budget'), (x) => x.price), want: sum(r.filter((x) => x.item.side === 'want'), (x) => x.price), logged,
      };
    });
    const loose = rows.filter((x) => !x.month);
    return { months, noMonth: { planned: sum(loose, (x) => x.price), spent: sum(loose.filter((x) => x.state === 'paid'), (x) => x.price) } };
  }

  // THIS MONTH: what has gone out, what is still coming, what is left
  function monthSummary(d, month, today = dayOf()) {
    const rows = monthRows(d, month), spend = monthSpend(d, month);
    const upcoming = rows.filter((r) => r.state === 'planned'), paid = rows.filter((r) => r.state === 'paid');
    const logged = sum(spend, (s) => s.amount);
    const spent = cents(sum(paid, (r) => r.price) + logged), coming = sum(upcoming, (r) => r.price);
    const year = yearOf(month), ys = yearSummary(d, year);
    const limit = d.perMonth;
    // the monthly amount and the WISH LIST total are kept apart: "left" is only ever what is left of the monthly amount.
    // With none set there is nothing left to show (the wish list total is never borrowed for it)
    const left = limit != null ? cents(limit - spent - coming) : null;
    const misc = new Set(d.miscCat ? subtree(d, d.miscCat) : []);
    const miscSpend = spend.filter((s) => misc.has(s.cat));
    const caps = d.cats.filter((c) => c.per === 'month' && !c.archived && !catArchived(d, c.id) && capFor(c, year) != null).map((c) => {
      const used = ys.cats.get(c.id)?.months[month] || 0, cap = capFor(c, year);
      return { id: c.id, name: c.name, cap, used, free: cents(cap - used), over: used > cap + 0.004 };
    });
    const day = today.slice(0, 7) === month ? Number(today.slice(8)) : today.slice(0, 7) > month ? daysIn(month) : 0;
    return {
      month, limit, spent, coming, logged, left, basis: limit != null ? 'month' : 'none',
      upcoming, paid, spend: [...spend].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1)),
      misc: sum(miscSpend, (s) => s.amount), caps, day, days: daysIn(month),
    };
  }

  // the wishlist: one-time things not bought and not on a month. `year` = null means "someday" (counted nowhere).
  // A wish from an earlier year stays pickable (it counts in the new year only once it is put on a month)
  const wishlist = (d, year) => d.items.filter((i) => i.kind === 'once' && !i.bought && !i.month && live(d, i) && (i.year == null || i.year <= year));
  function affordable(d, month, today = dayOf()) {
    const m = monthSummary(d, month, today);
    const room = m.left == null ? null : Math.max(0, m.left);
    const asOf = today.slice(0, 7) === month ? today : `${month}-${String(daysIn(month)).padStart(2, '0')}`;
    const list = wishlist(d, yearOf(month)).map((i) => ({ item: i, fits: room != null && i.price <= room + 0.004, wait: i.tags.after && i.tags.after > asOf ? i.tags.after : null, due: i.tags.by || null }));
    list.sort((a, b) => (!!a.wait - !!b.wait) || (b.fits - a.fits) || String(a.due || '9999').localeCompare(String(b.due || '9999')) || a.item.price - b.item.price);
    return { month, room, basis: m.basis, list };
  }

  // spending logged under Miscellaneous (or any category), grouped by day and by kind
  function miscReport(d, from, to) {
    const ids = new Set(d.miscCat ? subtree(d, d.miscCat) : []);
    const list = d.spend.filter((s) => ids.has(s.cat) && live(d, s) && s.date >= from && s.date <= to).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const group = (f) => { const m = new Map(); list.forEach((s) => m.set(f(s), cents((m.get(f(s)) || 0) + s.amount))); return [...m].map(([key, total]) => ({ key, total })); };
    return { from, to, list, total: sum(list, (s) => s.amount), kinds: group((s) => s.kind || 'Other').sort((a, b) => b.total - a.total), days: group((s) => s.date) };
  }
  // WISH LIST: one area over all time (never cut by year or month). An area link is only a label: the same money still
  // counts once, in its budget category and month, exactly as before.
  //   planned = the area's own amount when set, otherwise what its wishes add up to (plus logged spending)
  //   spent   = wishes bought + monthly things paid + logged spending tagged with the area
  // id = null: the wishes that are in no area yet
  const areaById = (d, id) => (d.areas || []).find((a) => a.id === id) || null;
  function areaSummary(d, id) {
    const items = d.items.filter((i) => (id ? i.area === id : !i.area && i.side === 'want' && i.kind === 'once'));
    const spends = id ? d.spend.filter((s) => s.area === id) : [];
    const liveItems = items.filter((i) => live(d, i)), liveSpend = spends.filter((s) => live(d, s));
    const paidOf = (i) => (i.kind === 'monthly' ? sum(Object.values(i.over).filter((o) => o.paid), (o) => o.paid.price) : i.bought ? i.bought.price : 0);
    const bought = sum(liveItems, paidOf), logged = sum(liveSpend, (s) => s.amount);
    const wishes = sum(liveItems.filter((i) => i.kind === 'once'), (i) => (i.bought ? i.bought.price : i.price));
    const toBuy = sum(liveItems.filter((i) => i.kind === 'once' && !i.bought), (i) => i.price);
    const a = id ? areaById(d, id) : null;
    const planned = a && a.plan != null ? a.plan : cents(wishes + logged);
    const spent = cents(bought + logged);
    return { id: id || null, area: a, items, spends, planned, own: a ? a.plan : null, wishes, toBuy, bought, logged, spent, left: cents(planned - spent), over: spent > planned + 0.004 };
  }
  const addDays = (day, n) => dayOf(new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8)) + n));

  // short plain-text summary for a notification, a file the evening check-in can read, or the phone
  function summaryText(d, today = dayOf()) {
    const week = miscReport(d, addDays(today, -6), today), day = miscReport(d, today, today);
    const m = monthSummary(d, today.slice(0, 7), today);
    const kinds = week.kinds.slice(0, 4).map((k) => `${k.key} ${money(k.total)}`).join(', ');
    const line = `Today ${money(day.total)} misc · last 7 days ${money(week.total)}` + (m.left == null ? '' : ` · ${money(m.left)} left ${m.basis === 'month' ? 'this month' : 'in the plan'}`);
    return { line, today: day.total, week: week.total, kinds, month: m.month, monthSpent: m.spent, monthComing: m.coming, left: m.left, basis: m.basis };
  }

  // BUDGET ALERTS (2026-12-04): what deserves a nudge right now. A monthly-cap category at 80% and again when it goes
  // over, the monthly amount going over (spent, not counting what is still coming), and a yearly-cap category going
  // over. Each alert has a key that includes the month (or year), so the caller fires it once and it can come back next month.
  function alertsFor(d, today = dayOf(), near = 0.8) {
    const month = today.slice(0, 7), year = yearOf(month), m = monthSummary(d, month, today), out = [];
    for (const c of m.caps) {
      if (!(c.cap > 0)) continue;
      if (c.over) out.push({ key: `${month}:${c.id}:over`, level: 'over', cat: c.id, text: `${c.name} is over its cap: ${money(c.used)} of ${money(c.cap)} this month` });
      else if (c.used >= c.cap * near - 0.004 && c.used < c.cap - 0.004) out.push({ key: `${month}:${c.id}:near`, level: 'near', cat: c.id, text: `${c.name} is at ${Math.round((c.used / c.cap) * 100)}%: ${money(c.free)} left of ${money(c.cap)} this month` });
    }
    if (m.limit != null && m.limit > 0) {
      if (m.spent > m.limit + 0.004) out.push({ key: `${month}:total:over`, level: 'over', cat: null, text: `This month is over budget: ${money(m.spent)} spent of ${money(m.limit)}` });
      else if (m.spent >= m.limit * near - 0.004 && m.spent < m.limit - 0.004) out.push({ key: `${month}:total:near`, level: 'near', cat: null, text: `This month is at ${Math.round((m.spent / m.limit) * 100)}% of its budget: ${money(cents(m.limit - m.spent))} left` });
    }
    const ys = yearSummary(d, year);
    for (const c of d.cats) {
      if (c.per === 'month' || c.archived || catArchived(d, c.id)) continue;
      const r = ys.cats.get(c.id); if (!r || r.cap == null || !r.over) continue;
      out.push({ key: `${year}:${c.id}:over`, level: 'over', cat: c.id, text: `${c.name} is over its ${year} cap: ${money(r.assigned)} of ${money(r.cap)}` });
    }
    return out;
  }
  function summaryMarkdown(d, today = dayOf()) {
    const s = summaryText(d, today);
    return [
      `# Budget summary (${today})`, '', 'Written by HYPERSPACE. Safe to delete; it is rewritten after each change.', '',
      `- Miscellaneous today: ${money(s.today)}`,
      `- Miscellaneous, last 7 days: ${money(s.week)}${s.kinds ? ` (${s.kinds})` : ''}`,
      `- ${s.month}: spent ${money(s.monthSpent)}, still coming ${money(s.monthComing)}`,
      ...(s.left == null ? [] : [`- Left ${s.basis === 'month' ? 'this month' : 'in the whole plan'}: ${money(s.left)}`]),
      '',
    ].join('\n');
  }

  // ---------- changes ----------
  const find = (list, id) => { const x = list.find((y) => y.id === id); if (!x) throw new Error('that entry is gone'); return x; };
  const need = (v, msg) => { if (v == null) throw new Error(msg); return v; };
  const reorder = (list, moved, before) => {
    list.splice(list.indexOf(moved), 1);
    const at = before ? list.findIndex((x) => x.id === before) : -1;
    list.splice(at < 0 ? list.length : at, 0, moved);
  };
  function ensureMisc(d) {
    if (d.miscCat && catById(d, d.miscCat)) return d.miscCat;
    const have = d.cats.find((c) => /^misc/i.test(c.name) && !c.parent);
    const id = have ? have.id : 'misc';
    if (!have) d.cats.push({ id: catById(d, id) ? uid('c') : id, parent: null, name: 'Miscellaneous', caps: {}, per: 'month', collapsed: false, archived: false });
    d.miscCat = have ? id : d.cats[d.cats.length - 1].id;
    return d.miscCat;
  }
  const OPS = {
    'name.set': (d, o) => { d.name = need(text(o.name, 60) || null, 'a name is needed'); },
    'total.set': (d, o) => { if (!isYear(o.year)) throw new Error('bad year'); const v = o.total === '' || o.total == null ? null : need(amount(o.total), 'that is not an amount'); if (v == null) delete d.totals[o.year]; else d.totals[o.year] = v; },
    'permonth.set': (d, o) => { d.perMonth = o.amount === '' || o.amount == null ? null : need(amount(o.amount), 'that is not an amount'); },
    'cat.add': (d, o) => {
      const id = isId(o.id) ? o.id : uid('c');
      if (catById(d, id)) return;
      const parent = o.parent && catById(d, o.parent) ? o.parent : null;
      const caps = {};
      if (amount(o.cap) != null && isYear(o.year)) caps[o.year] = amount(o.cap);
      d.cats.push({ id, parent, name: text(o.name) || 'New category', caps, per: o.per === 'month' ? 'month' : 'year', collapsed: false, archived: false });
    },
    'cat.set': (d, o) => {
      const c = find(d.cats, o.id);
      if (o.name !== undefined) c.name = text(o.name) || c.name;
      if (o.cap !== undefined) { if (!isYear(o.year)) throw new Error('bad year'); c.caps[o.year] = o.cap === '' || o.cap == null ? null : need(amount(o.cap), 'that is not an amount'); }
      if (o.per !== undefined) c.per = o.per === 'month' ? 'month' : 'year';
      if (o.collapsed !== undefined) c.collapsed = !!o.collapsed;
    },
    'cat.collapse': (d, o) => { d.cats.forEach((c) => { c.collapsed = !!o.on; }); },
    'cat.del': (d, o) => {
      find(d.cats, o.id);
      const gone = new Set(subtree(d, o.id));
      d.cats = d.cats.filter((c) => !gone.has(c.id));
      d.items = d.items.filter((i) => !gone.has(i.cat));
      d.spend = d.spend.filter((s) => !gone.has(s.cat));
      if (gone.has(d.miscCat)) d.miscCat = null;
    },
    'item.add': (d, o) => {
      const i = cleanItem({ ...o.item, id: isId(o.item?.id) ? o.item.id : uid('i') });
      if (!i || d.items.some((x) => x.id === i.id)) return;
      if (i.cat && !catById(d, i.cat)) i.cat = null;
      if (i.area && !d.areas.some((a) => a.id === i.area)) i.area = null;
      d.items.push(i);
    },
    'item.set': (d, o) => {
      const i = find(d.items, o.id), p = o.patch || {};
      const next = { ...i, ...p, id: i.id };
      if (p.price !== undefined) next.price = need(amount(p.price === '' ? 0 : p.price), 'that is not an amount');
      if (p.cat !== undefined) next.cat = p.cat && catById(d, p.cat) ? p.cat : null;
      if (p.area !== undefined) next.area = p.area && d.areas.some((a) => a.id === p.area) ? p.area : null;
      if (p.kind === 'monthly' && i.kind !== 'monthly') { next.start = isMonth(p.start) ? p.start : i.month || (i.year ? `${i.year}-01` : dayOf().slice(0, 7)); next.over = i.bought?.date ? { [i.bought.date.slice(0, 7)]: { paid: i.bought } } : {}; }
      if (p.kind === 'once' && i.kind !== 'once') { next.month = null; next.year = yearOf(i.start); next.bought = null; }
      d.items[d.items.indexOf(i)] = cleanItem(next);
    },
    'item.del': (d, o) => { find(d.items, o.id); d.items = d.items.filter((i) => i.id !== o.id); },
    // put a one-time thing on a month (month), on a year's wishlist (year) or on the "someday" shelf (neither)
    schedule: (d, o) => {
      const i = find(d.items, o.id);
      if (i.kind !== 'once') throw new Error('that one repeats every month');
      if (i.bought) throw new Error('that one is already bought');
      i.month = isMonth(o.month) ? o.month : null;
      i.year = i.month ? yearOf(i.month) : isYear(o.year) ? o.year : null;
    },
    buy: (d, o) => {
      const i = find(d.items, o.id);
      if (i.kind !== 'once') throw new Error('that one repeats every month');
      const date = isDay(o.date) ? o.date : null;
      i.bought = { date, price: amount(o.price) ?? i.price };
      if (date) i.year = yearOf(date);
      else if (!i.year) i.year = isYear(o.year) ? o.year : yearOf(dayOf());
    },
    unbuy: (d, o) => { const i = find(d.items, o.id); i.bought = null; if (i.month) i.year = yearOf(i.month); },
    // one month of a repeating item: paid, skipped, a different price, or back to normal
    occ: (d, o) => {
      const i = find(d.items, o.id);
      if (i.kind !== 'monthly' || !isMonth(o.month)) throw new Error('that month does not exist for it');
      const x = { ...(i.over[o.month] || {}) };
      if (o.reset) { delete i.over[o.month]; return; }
      if (o.skip !== undefined) { if (o.skip) { x.skip = true; delete x.paid; } else delete x.skip; }
      if (o.price !== undefined) { if (o.price === '' || o.price == null) delete x.price; else x.price = need(amount(o.price), 'that is not an amount'); }
      if (o.paid !== undefined) { if (o.paid) { x.paid = { date: isDay(o.paid.date) ? o.paid.date : null, price: amount(o.paid.price) ?? x.price ?? i.price }; delete x.skip; } else delete x.paid; }
      if (Object.keys(x).length) i.over[o.month] = x; else delete i.over[o.month];
    },
    archive: (d, o) => {
      const list = o.what === 'cat' ? d.cats : o.what === 'spend' ? d.spend : o.what === 'area' ? d.areas : d.items;
      find(list, o.id).archived = !!o.on;
    },
    // drag and drop: `before` = the id it now sits in front of (null = last), `parent` = the category it is now in
    move: (d, o) => {
      if (o.what === 'cat') {
        const c = find(d.cats, o.id);
        if (o.parent !== undefined) {
          const p = o.parent && catById(d, o.parent) ? o.parent : null;
          if (p && subtree(d, c.id).includes(p)) throw new Error('a category cannot go inside itself');
          c.parent = p;
        }
        reorder(d.cats, c, o.before);
      } else {
        const i = find(d.items, o.id);
        if (o.parent !== undefined) i.cat = o.parent && catById(d, o.parent) ? o.parent : null;
        reorder(d.items, i, o.before);
      }
    },
    'spend.add': (d, o) => {
      const s = o.spend || {};
      const id = isId(s.id) ? s.id : uid('s');
      if (d.spend.some((x) => x.id === id)) return; // sent twice by the phone: once is enough
      const value = need(amount(s.amount), 'how much was it?');
      if (!value) throw new Error('how much was it?');
      if (!isDay(s.date)) throw new Error('bad date');
      const cat = s.cat && catById(d, s.cat) ? s.cat : ensureMisc(d);
      d.spend.push({ id, date: s.date, amount: value, cat, kind: text(s.kind, 40), sub: text(s.sub, 40), note: text(s.note, 200), archived: false, area: s.area && d.areas.some((a) => a.id === s.area) ? s.area : null });
    },
    'spend.set': (d, o) => {
      const s = find(d.spend, o.id), p = o.patch || {};
      if (p.amount !== undefined) s.amount = need(amount(p.amount), 'that is not an amount');
      if (p.date !== undefined) { if (!isDay(p.date)) throw new Error('bad date'); s.date = p.date; }
      if (p.cat !== undefined) s.cat = p.cat && catById(d, p.cat) ? p.cat : ensureMisc(d);
      if (p.area !== undefined) s.area = p.area && d.areas.some((a) => a.id === p.area) ? p.area : null;
      for (const k of ['kind', 'sub', 'note']) if (p[k] !== undefined) s[k] = text(p[k], k === 'note' ? 200 : 40);
    },
    'spend.del': (d, o) => { d.spend = d.spend.filter((s) => s.id !== o.id); },
    'area.add': (d, o) => {
      const id = isId(o.id) ? o.id : uid('a');
      if (d.areas.some((a) => a.id === id)) return;
      d.areas.push({ id, name: text(o.name) || 'New area', plan: amount(o.plan), note: text(o.note, 600), archived: false });
    },
    'area.set': (d, o) => {
      const a = find(d.areas, o.id);
      if (o.name !== undefined) a.name = text(o.name) || a.name;
      if (o.plan !== undefined) a.plan = o.plan === '' || o.plan == null ? null : need(amount(o.plan), 'that is not an amount');
      if (o.note !== undefined) a.note = text(o.note, 600);
    },
    // deleting an area only takes the label off its wishes and spending: nothing else is deleted
    'area.del': (d, o) => {
      find(d.areas, o.id);
      d.areas = d.areas.filter((a) => a.id !== o.id);
      d.items.forEach((i) => { if (i.area === o.id) i.area = null; });
      d.spend.forEach((s) => { if (s.area === o.id) s.area = null; });
    },
    'area.move': (d, o) => { reorder(d.areas, find(d.areas, o.id), o.before); },
    'misc.set': (d, o) => { if (catById(d, o.id)) d.miscCat = o.id; },
    'misc.ensure': (d) => { ensureMisc(d); },
    'kind.add': (d, o) => {
      const name = need(text(o.kind, 40) || null, 'a name is needed');
      let k = d.kinds.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!k) { k = { name, subs: [] }; d.kinds.push(k); }
      const sub = text(o.sub, 40);
      if (sub && !k.subs.some((x) => x.toLowerCase() === sub.toLowerCase())) k.subs.push(sub);
    },
  };
  // returns the changed copy; the data passed in is left alone. Throws a plain-words error when the change makes no sense
  function apply(data, op) {
    if (!op || !Object.hasOwn(OPS, op.op)) throw new Error('unknown change');
    const d = JSON.parse(JSON.stringify(data));
    if (!Array.isArray(d.areas)) d.areas = []; // a budget saved before WISH LIST areas
    OPS[op.op](d, op);
    d.rev = (d.rev || 0) + 1;
    return d;
  }

  // ---------- IMPORT FROM NOTE: the old ```budget block ----------
  //   total 10000
  //   - Electronics | 1800            <- a category: name | cap (cap may be blank)
  //     - [x] Display | 30 | note     <- an item: [ ] planned or [x] bought, name | price | note
  const LINE = /^(\s*)[-*]\s+(?:\[([ xX])\]\s*)?(.*)$/;
  function blocksIn(body) {
    const out = [];
    const lines = String(body || '').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (!/^\s*```\s*budget\s*$/i.test(lines[i])) continue;
      let j = i + 1;
      while (j < lines.length && !/^\s*```\s*$/.test(lines[j])) j++;
      // never closed: not a block (otherwise the rest of a private page would be read, and copied to the backup)
      if (j >= lines.length) break;
      out.push(lines.slice(i + 1, j));
      i = j;
    }
    return out;
  }
  function parseBlock(lines) {
    const b = { total: null, kids: [], extra: [] };
    const stack = [{ depth: -1, node: b }];
    for (const raw of lines) {
      const l = String(raw).replace(/\t/g, '  ');
      const t = /^\s*total\b[:\s]*(.*)$/i.exec(l);
      if (t && b.total == null && !b.kids.length) { b.total = num(t[1]); continue; }
      const m = LINE.exec(l);
      if (!m) { if (l.trim()) b.extra.push(l.trim()); continue; }
      const depth = Math.floor(m[1].length / 2);
      const [name, amt, ...rest] = m[3].split('|');
      const node = { name: (name || '').trim(), amount: num(amt), rawAmt: num(amt) == null ? String(amt || '').trim() : '', note: rest.join('|').trim(), item: m[2] != null, bought: /x/i.test(m[2] || ''), kids: [] };
      while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop();
      const parent = stack[stack.length - 1].node;
      if (parent.item) parent.item = false;
      parent.kids.push(node);
      stack.push({ depth, node });
    }
    return b;
  }
  // adds a block to the data. Categories with the same name in the same place are reused, and an item already there
  // (same name and price) is skipped, so pressing import twice changes nothing.
  function importBlock(data, lines, year) {
    if (!isYear(year)) throw new Error('bad year');
    const b = parseBlock(lines);
    const d = JSON.parse(JSON.stringify(data));
    const report = { cats: 0, items: 0, skipped: 0, bought: 0, unread: 0, ignored: b.extra.length, total: b.total };
    if (b.total != null && totalFor(d, year) == null) d.totals[year] = b.total;
    else if (b.total != null && totalFor(d, year) !== b.total) report.keptTotal = totalFor(d, year);
    const walk = (list, parent) => {
      const used = new Set(); // two lines with the same name are two things
      for (const n of list) {
        const name = text(n.name) || 'Untitled';
        const note = [n.note, n.rawAmt ? `price in the note: ${n.rawAmt}` : ''].filter(Boolean).join(' · ');
        if (n.rawAmt) report.unread++;
        if (n.item) {
          const price = Math.max(0, n.amount || 0);
          const same = d.items.find((i) => !used.has(i.id) && (i.cat || null) === parent && i.name.toLowerCase() === name.toLowerCase() && (i.price === price || i.bought?.price === price));
          if (same) { used.add(same.id); report.skipped++; continue; }
          const item = cleanItem({ id: uid('i'), cat: parent, name, price, side: 'want', kind: 'once', month: null, year, note, tags: {}, bought: n.bought ? { date: null, price } : null });
          d.items.push(item); used.add(item.id);
          report.items++; if (n.bought) report.bought++;
          continue;
        }
        let c = d.cats.find((x) => !used.has(x.id) && (x.parent || null) === parent && x.name.toLowerCase() === name.toLowerCase());
        if (!c) {
          c = { id: uid('c'), parent, name, caps: n.amount != null && n.amount >= 0 ? { [year]: n.amount } : {}, per: 'year', collapsed: false, archived: false };
          d.cats.push(c); report.cats++;
        } else if (capFor(c, year) == null && n.amount != null && n.amount >= 0) c.caps[year] = n.amount;
        used.add(c.id);
        walk(n.kids, c.id);
      }
    };
    walk(b.kids, null);
    d.rev = (d.rev || 0) + 1;
    return { data: d, report };
  }

  // ---------- the two allotments: MONTHLY BUDGET and WISH LIST ----------
  // A category belongs to the side its top category is on: a cap "a month" = MONTHLY BUDGET, a cap for the year (or no
  // per set) = WISH LIST, like the categories of the old notes budget block (Bedroom, Desk, Custom PC...).
  const topOf = (d, id) => { let c = catById(d, id); for (let n = 0; c && c.parent && n < 50; n++) { const p = catById(d, c.parent); if (!p) break; c = p; } return c; };
  const sideOf = (d, id) => { const t = topOf(d, id); return t && t.per === 'month' ? 'month' : 'wish'; };
  // every category on one side, as a flat list in tree order with its depth (archived ones left out)
  function catTree(d, side, year, ys = yearSummary(d, year)) {
    const out = [];
    const walk = (parent, depth) => kidsOf(d, parent).forEach((c) => {
      if (c.archived || (depth === 0 && sideOf(d, c.id) !== side)) return;
      const r = ys.cats.get(c.id) || { planned: 0, spent: 0, assigned: 0, free: null, over: false, months: {} };
      const items = itemsOf(d, c.id).filter((i) => live(d, i) && (i.kind === 'monthly' || i.bought || i.year == null || i.year === year || (i.month && yearOf(i.month) === year)));
      out.push({
        id: c.id, parent: c.parent || null, depth, name: c.name, per: c.per, cap: capFor(c, year), planned: r.planned, spent: r.spent, assigned: r.assigned,
        free: r.free, over: r.over, months: r.months,
        items: items.map((i) => ({ id: i.id, name: i.name, price: i.bought ? i.bought.price : i.price, bought: !!i.bought, monthly: i.kind === 'monthly', month: i.month || null, someday: i.kind === 'once' && !i.bought && i.year == null && !i.month })),
      });
      walk(c.id, depth + 1);
    });
    walk(null, 0);
    return out;
  }
  // WISH LIST: the year's total and its categories, worked out like the notes block (assigned / not assigned / bought / left)
  function wishSummary(d, year) {
    const ys = yearSummary(d, year), cats = catTree(d, 'wish', year, ys), tops = cats.filter((c) => c.depth === 0);
    const total = totalFor(d, year);
    const assigned = cents(tops.reduce((t, c) => t + Math.max(c.cap != null && c.per !== 'month' ? c.cap : 0, c.assigned), 0));
    const planned = cents(tops.reduce((t, c) => t + c.planned, 0)), spent = cents(tops.reduce((t, c) => t + c.spent, 0));
    return {
      year, total, assigned, planned, spent, cats,
      unassigned: total == null ? null : cents(total - assigned), left: total == null ? null : cents(total - spent), over: total != null && assigned > total + 0.004,
    };
  }
  // MONTHLY BUDGET categories in one month: how much of each one's monthly cap is used
  function monthCats(d, month) {
    const year = yearOf(month), ys = yearSummary(d, year);
    return catTree(d, 'month', year, ys).map((c) => {
      const used = cents(c.months[month] || 0), cap = c.per === 'month' ? c.cap : null;
      return { id: c.id, parent: c.parent, depth: c.depth, name: c.name, cap, used, free: cap == null ? null : cents(cap - used), over: cap != null && used > cap + 0.004, items: c.items.filter((i) => i.monthly).map(({ id, name, price }) => ({ id, name, price })) };
    });
  }
  // THE YEAR: the two allotments apart and together. Monthly = the monthly amount for each month (or, before one is set,
  // what is planned in that month). Wish list = its own total (never spread over months or multiplied), plus what of it
  // is already put on a month
  function yearPlan(d, year, today = dayOf()) {
    const per = d.perMonth, bm = byMonth(d, year), wish = wishSummary(d, year);
    const wishIds = new Set(wish.cats.flatMap((c) => c.items.map((i) => i.id)));
    const rows = rowsForYear(d, year), nowM = today.slice(0, 7);
    const months = bm.months.map((m) => {
      const w = sum(rows.filter((r) => r.month === m.month && wishIds.has(r.item.id) && r.item.kind === 'once'), (r) => r.price);
      return { month: m.month, monthly: per != null ? per : cents(m.planned - w), wish: w, spent: m.spent, past: m.month < nowM, now: m.month === nowM };
    });
    const monthlyYear = per != null ? cents(per * 12) : cents(months.reduce((t, m) => t + m.monthly, 0));
    const ahead = months.filter((m) => m.month >= nowM).length;
    return {
      year, perMonth: per, monthlyYear, monthlyAhead: per != null ? cents(per * ahead) : null, monthsAhead: ahead,
      wishTotal: wish.total, wishPlanned: wish.assigned, wishSpent: wish.spent, wishOnMonths: cents(months.reduce((t, m) => t + m.wish, 0)),
      together: cents(monthlyYear + (wish.total != null ? wish.total : wish.assigned)), spentYear: yearSummary(d, year).spent, months, // (counts things bought with no date too)
    };
  }

  // ---------- the phone ----------
  // only these changes are accepted from the phone, rebuilt field by field. `kinds` = the list of spending kinds: free
  // text from a phone never goes through (it would reach the summary file other programs read)
  function phoneOp(o, today = dayOf(), kinds = KINDS) {
    const nearMonth = (m) => isMonth(m) && m >= addMonths(today.slice(0, 7), -2) && m <= addMonths(today.slice(0, 7), 12);
    if (!o || typeof o !== 'object') throw new Error('not available from the phone');
    const day = isDay(o.date) && o.date <= addDays(today, 1) && o.date >= addDays(today, -60) ? o.date : today;
    if (o.op === 'spend.add') {
      const s = o.spend || {};
      const known = kinds.find((k) => k.name === s.kind), kind = known ? known.name : s.kind ? 'Other' : '';
      const sub = known && known.subs.includes(s.sub) ? s.sub : '';
      return { op: 'spend.add', spend: { id: isId(s.id) ? s.id : null, date: isDay(s.date) && s.date <= addDays(today, 1) && s.date >= addDays(today, -60) ? s.date : today, amount: amount(s.amount), kind, sub, note: text(s.note, 200), area: isId(s.area) ? s.area : null } };
    }
    // tapping the middle number: the monthly amount, or this year's total
    if (o.op === 'plan.set') {
      const v = amount(o.amount);
      if (!v) throw new Error('how much?');
      return o.what === 'year' ? { op: 'total.set', year: yearOf(today), total: v } : { op: 'permonth.set', amount: v };
    }
    // the + next to a day in NEXT 14 DAYS: something planned on that day (from today up to two months ahead)
    if (o.op === 'plan.add') {
      const name = text(o.name), price = amount(o.price);
      if (!name || price == null || !isDay(o.date) || o.date < today || o.date > addDays(today, 62)) throw new Error('not available from the phone');
      return { op: 'item.add', item: { id: isId(o.id) ? o.id : null, cat: null, name, price, kind: 'once', month: o.date.slice(0, 7), side: 'budget', tags: { want: o.date } } };
    }
    // categories, on either side: add one (top level or inside another), rename it, change its cap
    if (o.op === 'cat.add') {
      const name = text(o.name);
      if (!name || !isId(o.id)) throw new Error('give the category a name');
      const cap = o.cap === '' || o.cap == null ? null : amount(o.cap);
      if (o.cap !== '' && o.cap != null && cap == null) throw new Error('that is not an amount');
      return { op: 'cat.add', id: o.id, parent: isId(o.parent) ? o.parent : null, name, per: o.side === 'month' ? 'month' : 'year', cap, year: yearOf(today) };
    }
    if (o.op === 'cat.set' && isId(o.id)) {
      const out = { op: 'cat.set', id: o.id };
      if (o.name !== undefined) { out.name = text(o.name); if (!out.name) throw new Error('give the category a name'); }
      if (o.cap !== undefined) { out.year = yearOf(today); out.cap = o.cap === '' || o.cap == null ? '' : amount(o.cap); if (out.cap == null) throw new Error('that is not an amount'); }
      if (out.name === undefined && out.cap === undefined) throw new Error('not available from the phone');
      return out;
    }
    // something to buy in a category (wish list), or a bill that repeats every month (monthly)
    if (o.op === 'item.add') {
      const name = text(o.name), price = amount(o.price);
      if (!name || !isId(o.id) || price == null) throw new Error('give it a name and a price');
      if (o.monthly) return { op: 'item.add', item: { id: o.id, cat: isId(o.cat) ? o.cat : null, name, price, kind: 'monthly', start: today.slice(0, 7), side: 'budget' } };
      return { op: 'item.add', item: { id: o.id, cat: isId(o.cat) ? o.cat : null, name, price, kind: 'once', year: yearOf(today), side: 'want' } };
    }
    if (o.op === 'item.price' && isId(o.id)) {
      const price = amount(o.price);
      if (price == null) throw new Error('that is not an amount');
      return { op: 'item.set', id: o.id, patch: { price } };
    }
    if (!isId(o.id)) throw new Error('not available from the phone');
    // removing from the phone archives: it stops counting, and the laptop can bring it back
    if (o.op === 'spend.del') return { op: 'archive', what: 'spend', id: o.id, on: true };
    if (o.op === 'item.del') return { op: 'archive', what: 'item', id: o.id, on: true };
    if (o.op === 'cat.del') return { op: 'archive', what: 'cat', id: o.id, on: true };
    if (o.op === 'buy') return { op: 'buy', id: o.id, date: day }; // the price stays the laptop's
    if (o.op === 'unbuy') return { op: 'unbuy', id: o.id };
    if (o.op === 'occ' && nearMonth(o.month) && o.paid !== undefined) return { op: 'occ', id: o.id, month: o.month, paid: o.paid ? { date: day } : null };
    if (o.op === 'schedule' && nearMonth(o.month)) return { op: 'schedule', id: o.id, month: o.month };
    throw new Error('not available from the phone');
  }
  // the day an item belongs to in a month, only when something real says so: the day it was paid, a monthly item's due
  // day, or a "buy by" / "want it on" date inside that month. null = no date (none is ever made up)
  function rowDate(r) {
    if (r.date) return r.date;
    if (r.item.kind === 'monthly') return r.item.due ? `${r.month}-${String(Math.min(r.item.due, daysIn(r.month))).padStart(2, '0')}` : null;
    return [r.item.tags.by, r.item.tags.want].find((x) => x && x.slice(0, 7) === r.month) || null;
  }
  // the one-tap chips: the kinds you log most, each with the amount you logged last (null = never logged: the phone asks)
  function quickKinds(d, n = 6) {
    const seen = new Map();
    for (const s of d.spend.filter((x) => live(d, x) && x.kind).sort((a, b) => a.date.localeCompare(b.date))) {
      const k = seen.get(s.kind) || { kind: s.kind, count: 0, amount: null };
      k.count++; k.amount = s.amount; seen.set(s.kind, k);
    }
    const used = [...seen.values()].sort((a, b) => b.count - a.count);
    const rest = ['Coffee', 'Food out', 'Gas', 'Groceries', 'Parts', 'Music gear'].filter((k) => !seen.has(k) && d.kinds.some((x) => x.name === k)).map((kind) => ({ kind, amount: null }));
    return [...used, ...rest].slice(0, n).map(({ kind, amount: v }) => ({ kind, amount: v }));
  }
  // everything the phone shows, already worked out (the phone does no money math of its own)
  function phoneSnapshot(d, today = dayOf()) {
    const month = today.slice(0, 7), m = monthSummary(d, month, today), a = affordable(d, month, today), s = summaryText(d, today);
    const row = (r) => ({ id: r.item.id, name: r.item.name, price: r.price, monthly: r.item.kind === 'monthly', side: r.item.side, cat: catPath(d, r.item.cat).join(' / '), date: rowDate(r), tags: r.item.tags });
    const until = addDays(today, 13);
    const soon = [...m.upcoming, ...(until.slice(0, 7) === month ? [] : monthRows(d, until.slice(0, 7)).filter((r) => r.state === 'planned'))]
      .map((r) => ({ date: rowDate(r), name: r.item.name, price: r.price, side: r.item.side })).filter((x) => x.date && x.date >= today && x.date <= until);
    const side = (k) => sum([...m.paid, ...m.upcoming].filter((r) => r.item.side === k), (r) => r.price);
    const week = miscReport(d, addDays(today, -6), today);
    return {
      today, month, name: d.name, yearTotal: totalFor(d, yearOf(month)), spent: m.spent, coming: m.coming, left: m.left, limit: m.limit, basis: m.basis, day: m.day, days: m.days, misc: m.misc,
      bills: side('budget'), wants: side('want'), logged: m.logged, soon, quick: quickKinds(d),
      weekMisc: s.week, todayMisc: s.today, weekKinds: week.kinds.slice(0, 5),
      upcoming: m.upcoming.map(row), paid: m.paid.map(row),
      recent: m.spend.slice(0, 20).map(({ id, date, amount: v, kind, sub, note, area }) => ({ id, date, amount: v, kind, sub, note, area: area || null })),
      // WISH LIST areas, worked out here (over all time): the phone only shows them and can tag a spend with one
      areas: (d.areas || []).filter((a) => !a.archived).slice(0, 30).map((a) => { const r = areaSummary(d, a.id); return { id: a.id, name: a.name, planned: r.planned, spent: r.spent, toBuy: r.toBuy, left: r.left, over: r.over }; }),
      wishes: a.list.slice(0, 12).map((w) => ({ id: w.item.id, name: w.item.name, price: w.item.price, fits: w.fits, wait: w.wait, tags: w.item.tags, side: w.item.side })),
      caps: m.caps, kinds: d.kinds,
      // the two allotments apart, and the year with both together
      perMonth: d.perMonth, monthCats: monthCats(d, month).slice(0, 60), year: yearPlan(d, yearOf(month), today),
      wish: (() => { const w = wishSummary(d, yearOf(month)); return { ...w, cats: w.cats.slice(0, 80).map(({ months, ...c }) => ({ ...c, items: c.items.slice(0, 60) })) }; })(),
    };
  }

  const api = {
    VERSION, KINDS, WHEN, empty, clean, apply, num, amount, money, cents, uid, dayOf, daysIn, yearOf, monthsOfYear, addMonths, addDays, isDay, isMonth,
    catById, kidsOf, itemsOf, subtree, catPath, catArchived, live, capFor, totalFor,
    occurrences, rowsForYear, spendForYear, monthRows, monthSpend, yearSummary, byMonth, monthSummary, wishlist, affordable, miscReport, areaById, areaSummary, summaryText, alertsFor, summaryMarkdown,
    text, longText, isYear, cleanItem, blocksIn, parseBlock, importBlock, ensureMisc, phoneOp, phoneSnapshot, rowDate, quickKinds, topOf, sideOf, catTree, wishSummary, monthCats, yearPlan,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.hsBudgetCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
