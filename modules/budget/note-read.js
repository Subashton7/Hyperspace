// BUDGET: reads a whole budget note the way people really write one, not only a ```budget block. Pure (no page, no files).
//   readNote(body)               every line as a row: what it is called, its price, its group, its link / comment
//   compareNote(data, rows, year) which rows the budget already has (so nothing is added twice)
//   applyNote(data, rows, year, picks) adds the picked rows; never changes or removes anything already there
// A priced line is never dropped in silence: it becomes a row to add, a row to check, or a row in `skipped` with a reason.
(function (root) {
  'use strict';
  const B = typeof module === 'object' && module.exports ? require('./core.js') : root.hsBudgetCore;
  const N = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?';
  const MONEY = `(?:\\$\\s*${N}\\s*k?\\b|${N}\\s*k?\\s*(?:\\$(?!\\s*\\d)|(?:dollars|bucks|usd)\\b))`;
  const BARE = `${N}k?`;
  const val = (s) => { const t = String(s).replace(/[$,\s]|dollars|bucks|usd/gi, ''); return Math.round(parseFloat(t) * (/k$/i.test(t) ? 1000 : 1) * 100) / 100; };
  const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const trimSep = (s) => s.replace(/^[\s\-–—:=|,;.~≈]+|[\s\-–—:=|,;~≈]+$/g, '').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').trim();

  // links and pictures out of the text (a number inside a web address is not a price)
  function links(s) {
    const urls = [];
    let t = s.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, (_, a, u) => { if (/^https?:/i.test(u)) urls.push(u); return /^https?:/i.test(a) ? ' ' : a; })
      .replace(/<?(https?:\/\/[^\s<>|]+)>?/gi, (_, u) => { urls.push(u); return ' '; });
    t = t.replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|\s)[*_](\S.*?)[*_](?=\s|$)/g, '$1$2').replace(/`/g, '');
    return { t, urls };
  }

  // the price in one line of text → { price, name, after, hint, check }, or null when there is no price in it
  function priceIn(s) {
    const out = (m, price, hint, check) => ({ price, name: trimSep(s.slice(0, m.index)), after: trimSep(s.slice(m.index + m[0].length)), hint: hint || '', check: !!check });
    const re = (src) => new RegExp(src, 'i').exec(s);
    let m;
    const amounts = s.match(new RegExp(MONEY, 'gi')) || [];
    if ((m = re(`(\\$\\s*${N}\\s*k?)\\s*(?:-|–|—|to)\\s*(\\$?\\s*${N}\\s*k?)(?![\\w.,]*\\d)`)) && amounts.length <= 2 && val(m[2]) > val(m[1])) return out(m, val(m[2]), `the note says ${m[0].trim()}: the higher one is used`);
    if (amounts.length <= 1) {
      if ((m = re(`(?:^|[\\s(|:=-])(\\d{1,2})\\s*[x×@]\\s*(\\$\\s*${N}\\s*k?)\\b`)) || (m = re(`(?:^|[\\s(|:=-])(\\d{1,2})\\s*@\\s*(${BARE})\\b`))) return out(m, Math.round(+m[1] * val(m[2]) * 100) / 100, `${m[1]} × ${m[2].trim()}`);
      if ((m = re(`(\\$\\s*${N}\\s*k?)\\s*[x×]\\s*(\\d{1,2})\\b`))) return out(m, Math.round(+m[2] * val(m[1]) * 100) / 100, `${m[2]} × ${m[1].trim()}`);
    }
    if ((m = re(MONEY))) {
      if (amounts.length > 1) return out(m, val(m[0]), 'more than one price on this line: check it', true);
      const r = out(m, val(m[0]));
      const q = /(?:^|\s|\()(?:(\d{1,2})\s*[x×]|[x×]\s*(\d{1,2}))(?=\s|\)|$)/i.exec(`${r.name} `), qty = q ? +(q[1] || q[2]) : 0;
      if (/(^|\W)(each|ea|apiece)\b/i.test(r.after)) {
        if (qty > 1) { r.hint = `${qty} × ${m[0].trim()}`; r.price = Math.round(r.price * qty * 100) / 100; } else { r.hint = 'price for one: how many?'; r.check = true; }
      } else if (qty > 1) r.hint = `${qty} of them: is this the price for all?`;
      return r;
    }
    // no $ sign: a number after a dash, colon, equals sign or bar is a price ("CDJ 3000" alone is a model, not a price)
    if ((m = re(`(?:\\s[-–—]+\\s+|:\\s*|\\s*=\\s*|\\s*\\|\\s*|\\t\\s*|\\s[~≈]\\s*)(${BARE})(?=\\s*(?:$|\\(|\\||,\\s|/|\\s(?:a|per|each|ea)\\b))`))) {
      const v = val(m[1]);
      if (trimSep(s.slice(0, m.index))) return /^20[2-3]\d$/.test(m[1]) ? out(m, v, 'a price or a year? check it', true) : out(m, v);
    }
    if ((m = re(`\\s(${BARE})\\s*$`)) && trimSep(s.slice(0, m.index))) return { ...out(m, val(m[1]), 'a price or part of the name? check it', true), name: trimSep(s) };
    return null;
  }
  const onlyPrice = (s) => new RegExp(`^\\s*(?:[-–—=:~]\\s*)?(?:${MONEY}|${BARE})\\s*$`, 'i').test(s);
  const TOTAL = /^\W*(?:(?:grand|sub|overall|yearly|monthly)[\s-]*)?total\b|\btotal\s*[:=]/i;
  const INCOME = /\b(income|paychecks?|salary|wages|take[\s-]?home)\b/i;
  const MONTHLY = /(?:\/|\bper\s+|\ba\s+|\beach\s+|\bevery\s+)mo(?:nth)?\b|\bmonthly\b/i;
  const WEEKLY = /(?:\/|\bper\s+|\ba\s+|\beach\s+|\bevery\s+)(?:wk|week|day)\b|\b(?:weekly|daily|biweekly)\b/i;

  // one line or table row → node
  function node(raw, depth, kind, box) {
    const struck = /^\s*~~.*~~\s*$/.test(raw), { t, urls } = links(raw.replace(/~~/g, '')), p = priceIn(t);
    const n = { raw: raw.trim(), depth, kind, box: box != null, bought: /x/i.test(box || ''), struck, kids: [], name: trimSep(p ? p.name : t), price: p ? p.price : null, hint: p ? p.hint : '', check: !!(p && p.check), note: p ? p.after : '', urls };
    if (p && !n.name) { n.name = n.note; n.note = ''; } // "$40 - shelf"
    return n;
  }
  function cells(line, head) {
    const c = line.includes('|') ? line.trim().replace(/^\||\|$/g, '').split('|') : line.split('\t');
    const list = c.map((x) => x.trim());
    const numeric = (x) => new RegExp(`^[~≈]?\\s*(?:${MONEY}|${BARE})\\s*$`, 'i').test(links(x).t);
    let pi = head ? head.findIndex((h) => /price|cost|amount|budget|\$/i.test(h)) : -1;
    if (pi < 0) pi = list.findIndex((x, i) => i > 0 && /\$/.test(x) && priceIn(links(x).t));
    if (pi < 0) pi = list.findIndex((x, i) => i > 0 && numeric(x));
    let ni = head ? head.findIndex((h) => /item|name|what|thing|product/i.test(h)) : -1;
    if (ni < 0 || ni === pi) ni = list.findIndex((x, i) => i !== pi && x);
    const { t, urls } = links(list[ni] || ''), pc = pi < 0 ? '' : links(list[pi] || '').t, p = pc.trim() ? priceIn(numeric(pc) ? `x: ${pc.replace(/[~≈]/g, '')}` : pc) : null;
    const rest = list.filter((x, i) => x && i !== ni && i !== pi).map((x) => { const l = links(x); urls.push(...l.urls); return l.t.trim(); }).filter(Boolean);
    const qi = head ? head.findIndex((h) => /qty|quantity|how many|^#$/i.test(h)) : -1, qty = qi >= 0 ? Number(list[qi]) : 0;
    return { raw: line.trim(), depth: 0, kind: 'text', box: false, bought: false, struck: /^~~.*~~$/.test(list[ni] || ''), kids: [], name: trimSep(t.replace(/~~/g, '')), price: p ? p.price : null,
      hint: qty > 1 ? `${qty} of them: is this the price for all?` : p && !numeric(pc) ? p.hint : '', check: !!(p && p.check && !numeric(pc)) || qty > 1, note: rest.join(' · '), urls };
  }

  function readNote(body) {
    const rows = [], skipped = [], groups = [];
    const counts = new Map();
    const key = (path, name) => { const k = [...path, name].map(norm).join('>'), n = (counts.get(k) || 0) + 1; counts.set(k, n); return `${k}#${n}`.slice(0, 300); };
    const priced = (n) => n.price != null || n.kids.some(priced);
    const words = (n) => [n.raw.replace(/^\s*[-*+•]\s+/, ''), ...n.kids.flatMap(words)];
    function emit(n, path, blockTop) {
      if (n.kids.some(priced) || blockTop) {
        const p = [...path, B.text(n.name) || 'Untitled'];
        groups.push({ path: p, cap: n.price, per: n.price != null && MONTHLY.test(n.raw) ? 'month' : 'year', key: key(p, '(group)') });
        return n.kids.forEach((k) => emit(k, p));
      }
      const say = (reason) => skipped.push({ line: n.raw.slice(0, 200), reason });
      if (n.struck) return n.price != null ? say('crossed out in the note') : null;
      if (n.price != null && TOTAL.test(n.raw.replace(/^[\s\-*+•#]+/, ''))) return say('a total: the budget adds things up itself');
      if (n.price != null && INCOME.test(n.name)) return say('money coming in, not something to buy');
      if (n.price == null && n.kind === 'text' && !n.unread) return null; // a plain sentence
      const monthly = n.price != null && MONTHLY.test(n.raw), weekly = n.price != null && !monthly && WEEKLY.test(n.raw);
      const name = B.text(n.name) || (path.length ? path[path.length - 1] : 'Untitled');
      const urls = [...n.urls, ...n.kids.flatMap((k) => k.urls)];
      const note = [n.note, ...n.kids.flatMap(words).map((w) => links(w).t.trim()), ...urls].filter(Boolean).join(' · ');
      rows.push({ key: key(path, name), path, name, price: n.price, note: B.text(note, 600), bought: n.bought, monthly, line: n.raw.slice(0, 200), hint: weekly ? 'this looks weekly: put in the amount you want' : n.unread ? `price in the note: ${n.unread}` : n.hint, check: n.check || weekly || !!n.unread });
      return null;
    }
    // the ```budget block: name | price | note, 2 spaces a level
    function block(lines) {
      const b = B.parseBlock(lines);
      const conv = (n, d) => {
        const { t, urls } = links(n.name), nt = links(n.note), guess = n.rawAmt ? priceIn(`x: ${n.rawAmt.replace(/^[~≈]\s*/, '')}`) : null;
        const struck = /^~~.*~~$/.test(n.name);
        return { raw: [n.name, n.amount ?? n.rawAmt, n.note].filter((x) => x !== '' && x != null).join(' | '), depth: d, kind: 'bullet', box: n.item, bought: n.bought, struck, name: t.replace(/~~/g, '').trim(), price: n.amount ?? (guess ? guess.price : null), hint: guess ? `the note says ${n.rawAmt}` : '', check: false, unread: n.rawAmt && !guess ? n.rawAmt : '', note: nt.t.trim(), urls: [...urls, ...nt.urls], kids: n.kids.map((k) => conv(k, d + 1)) };
      };
      b.kids.forEach((n) => emit(conv(n, 0), [], !n.item));
      if (b.total != null) skipped.push({ line: `total ${b.total}`, reason: 'a total: set it at the top of WISH LIST' });
      return b.extra;
    }

    const lines = String(body || '').slice(0, 500000).split(/\r?\n/);
    let heads = [], forest = [], stack = [], table = null;
    const flush = () => { forest.forEach((n) => emit(n, heads.map((h) => h.name))); forest = []; stack = []; };
    const put = (n) => {
      while (stack.length && stack[stack.length - 1].depth >= n.depth) stack.pop();
      (stack.length ? stack[stack.length - 1].kids : forest).push(n);
      stack.push(n);
    };
    const heading = (level, raw) => {
      flush();
      const { t } = links(raw), p = priceIn(t), name = trimSep(p && !p.check ? p.name || p.after : t);
      heads = heads.filter((h) => h.level < level);
      // "# 2027 Budget" is the page's title, not a group
      if (!name || (/budget/i.test(name) && !norm(name).replace(/\b(20\d\d|my|the|budget|for|year|plan|wish|list)\b/g, '').trim())) {
        if (p && !p.check) skipped.push({ line: raw.trim().slice(0, 200), reason: 'a total: set it at the top of WISH LIST' });
        return;
      }
      heads.push({ level, name: B.text(name) });
      if (p && !p.check) groups.push({ path: heads.map((h) => h.name), cap: p.price, per: MONTHLY.test(raw) ? 'month' : 'year', key: key(heads.map((h) => h.name), '(group)') });
    };
    const isBullet = (l) => /^\s*(?:[-*+•▪◦]|\d{1,2}[.)])\s+/.test(l || '');
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].replace(/^(\s*>)+\s?/, '').replace(/ /g, ' ');
      const fence = /^\s*(```|~~~)\s*(\w*)/.exec(l);
      if (fence) {
        let j = i + 1;
        while (j < lines.length && !lines[j].trim().startsWith(fence[1])) j++;
        if (j < lines.length) {
          if (/^budget$/i.test(fence[2])) { flush(); const keep = heads; heads = []; const extra = block(lines.slice(i + 1, j)); extra.forEach((x) => put(node(x, 0, 'text'))); flush(); heads = keep; }
          else lines.slice(i + 1, j).filter((x) => priceIn(links(x).t)).forEach((x) => skipped.push({ line: x.trim().slice(0, 200), reason: 'inside a code box' }));
          i = j;
        }
        continue;
      }
      if (!l.trim()) { if (table) table = null; continue; }
      if (/^\s*([-*_=])(\s*\1){2,}\s*$/.test(l)) continue; // a drawn line
      if ((/^\s*\|.*\|/.test(l) || (table && l.includes('|')) || /\S\t+\S/.test(l)) && !isBullet(l)) {
        if (/^[\s|:-]+$/.test(l)) continue;
        const list = (l.includes('|') ? l.trim().replace(/^\||\|$/g, '').split('|') : l.split('\t')).map((x) => x.trim());
        if (!table && (/^[\s|:-]+$/.test(lines[i + 1] || 'x') || (list.some((x) => /^(price|cost|amount)/i.test(x)) && !/\d/.test(l)))) { table = { head: list }; continue; }
        table = table || { head: null };
        const n = cells(l, table.head); stack = [];
        if (n.name || n.price != null) { if (n.price == null) n.kind = 'bullet'; forest.push(n); }
        continue;
      }
      table = null;
      const h = /^\s*(#{1,6})\s+(.*)$/.exec(l);
      if (h) { heading(h[1].length, h[2]); continue; }
      const m = /^(\s*)(?:(?:[-*+•▪◦]|\d{1,2}[.)])\s+)?(?:\[([ xX])\]\s*)?(.*)$/.exec(l.replace(/\t/g, '  '));
      const bullet = isBullet(l) || m[2] != null, textOnly = m[3];
      // a price alone on its line belongs to the line above it (tables copied from other programs look like this)
      const last = stack[stack.length - 1];
      if (onlyPrice(textOnly) && last && last.price == null && !last.kids.length) { last.price = val(textOnly.replace(/^[^\d$]+/, '')); if (!/\$/.test(textOnly)) { last.check = true; last.hint = 'a price? check it'; } continue; }
      if (onlyPrice(textOnly) && !bullet) { skipped.push({ line: l.trim(), reason: 'a number with no name next to it' }); continue; }
      if (!bullet) {
        const p = priceIn(links(textOnly).t), next = lines.slice(i + 1).find((x) => x.trim()) || '';
        const bold = /^\s*(\*\*|__).+\1:?\s*$/.test(l);
        const total = TOTAL.test(textOnly) || INCOME.test(textOnly);
        if (!total && ((!p && (bold || /:\s*$/.test(textOnly) || (isBullet(next) && textOnly.length < 60) || (/^[^a-z]{3,40}$/.test(textOnly) && !onlyPrice(next)))) || (p && !p.check && isBullet(next) && !MONTHLY.test(textOnly) && !/^\s*(?:[-*+•]\s+)?\$?[\d,.]+\s*$/.test(next)))) { heading(7, textOnly.replace(/:\s*$/, '')); continue; }
      }
      put(node(textOnly, m[1].length + (bullet ? 1 : 0), bullet ? 'bullet' : 'text', m[2]));
    }
    flush();
    return { rows, groups, skipped };
  }

  const findCat = (d, path, okArchived) => {
    let parent = null;
    for (const name of path) {
      const c = d.cats.find((x) => (x.parent || null) === parent && norm(x.name) === norm(name) && (okArchived || !x.archived));
      if (!c) return undefined;
      parent = c.id;
    }
    return parent;
  };
  // status: have (already in the budget) · maybe (looks the same, but another group or year) · check · noprice · new
  function compareNote(data, read, year) {
    const known = data.noteLines || {}, used = new Set(Object.values(known)), out = new Map();
    const where = (i) => [B.catPath(data, i.cat).join(' / ') || 'no category', i.kind === 'monthly' ? 'monthly' : i.year || 'someday', B.money(i.price)].join(', ');
    for (const r of read.rows) if (Object.hasOwn(known, r.key)) { const i = data.items.find((x) => x.id === known[r.key]); out.set(r, i ? { status: 'have', why: where(i) } : { status: 'gone', why: 'brought in before, then deleted here' }); }
    const pass = (test, status) => read.rows.forEach((r) => {
      if (out.has(r)) return;
      const i = data.items.find((x) => !used.has(x.id) && norm(x.name) === norm(r.name) && test(r, x));
      if (i) { used.add(i.id); out.set(r, { status, why: where(i) }); }
    });
    const inGroup = (r, i) => norm(B.catPath(data, i.cat).slice(-1)[0]) === norm(r.path[r.path.length - 1]);
    const sameYear = (i) => i.kind === 'monthly' || i.year == null || i.year === year;
    pass((r, i) => inGroup(r, i) && sameYear(i), 'have');
    pass((r, i) => inGroup(r, i), 'maybe');
    pass(() => true, 'maybe');
    return read.rows.map((r) => {
      if (out.has(r)) return { ...r, ...out.get(r) };
      const cat = findCat(data, [...r.path, r.name], true);
      if (cat) return { ...r, status: 'have', why: `a category here: ${B.catPath(data, cat).join(' / ')}` };
      return { ...r, status: r.price == null && !r.check ? 'noprice' : r.check ? 'check' : 'new', why: r.hint };
    });
  }
  // picks: { rowKey: price }. Only adds: existing things, ticks, prices and caps stay as they are
  function applyNote(data, read, year, picks) {
    if (!B.isYear(year)) throw new Error('bad year');
    const d = B.clean(JSON.parse(JSON.stringify(data))), report = { items: 0, cats: 0, again: 0 };
    d.noteLines = d.noteLines || {};
    const rows = read.rows.filter((r) => picks && Object.hasOwn(picks, r.key));
    const status = new Map(compareNote(data, read, year).map((r) => [r.key, r.status]));
    const make = (path, per) => {
      let parent = null;
      path.forEach((name, n) => {
        const here = path.slice(0, n + 1);
        let id = findCat(d, here, false);
        if (id === undefined) {
          const g = read.groups.find((x) => x.path.map(norm).join('>') === here.map(norm).join('>') && x.cap != null);
          id = B.uid('c');
          d.cats.push({ id, parent, name: B.text(name) || 'Untitled', caps: g ? { [year]: g.cap } : {}, per: g ? g.per : per, collapsed: false, archived: false });
          report.cats++;
        }
        parent = id;
      });
      return parent;
    };
    for (const r of rows) {
      if (status.get(r.key) === 'have') { report.again++; continue; }
      const price = B.amount(picks[r.key]);
      if (price == null) throw new Error(`"${r.name}" needs a price (0 is fine)`);
      const per = rows.filter((x) => norm(x.path[0]) === norm(r.path[0])).every((x) => x.monthly) ? 'month' : 'year';
      const base = { id: B.uid('i'), cat: make(r.path, per), name: r.name, price, note: r.note, tags: {} };
      d.items.push(B.cleanItem(r.monthly ? { ...base, side: 'budget', kind: 'monthly', start: `${year}-01` } : { ...base, side: 'want', kind: 'once', month: null, year, bought: r.bought ? { date: null, price } : null }));
      d.noteLines[r.key] = base.id;
      report.items++;
    }
    // a group with its own amount and nothing priced inside ("Oops buffer | 400")
    for (const g of read.groups) if (g.cap != null && Object.hasOwn(picks || {}, g.key) && findCat(d, g.path, true) === undefined) make(g.path, g.per);
    d.rev = (data.rev || 0) + 1;
    return { data: d, report };
  }
  // amounts set on a group the budget has no category for yet, when nothing inside it will create it
  const loneGroups = (data, read) => read.groups.filter((g) => g.cap != null && findCat(data, g.path, true) === undefined && !read.rows.some((r) => g.path.every((p, i) => norm(p) === norm(r.path[i]))));
  // groups that exist here with another amount: shown, never changed
  const capNotes = (data, read, year) => read.groups.filter((g) => g.cap != null).map((g) => { const id = findCat(data, g.path, true), c = id && B.catById(data, id); return c && B.capFor(c, year) !== g.cap ? { name: g.path.join(' / '), cap: g.cap, here: B.capFor(c, year) } : null; }).filter(Boolean);

  const api = { readNote, compareNote, applyNote, loneGroups, capNotes, priceIn };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.hsBudgetNote = api;
})(typeof window !== 'undefined' ? window : globalThis);
