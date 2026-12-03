// NOTES budget block: a fenced ```budget block in a page turns into an editable budget in VIEW mode.
// The page text stays the source of truth (encrypted, in HISTORY, readable anywhere), one entry per line:
//   total 10000
//   - Electronics | 1500            <- a group (category, sub-category or project): name | cap (cap may be blank)
//     - CYD Weather | 200           <- groups nest as deep as you like (2 spaces per level)
//       - [x] Display | 30          <- an item: [ ] planned or [x] bought, name | price | optional note
// Pure functions (parse / serialize / roll-up / html) so they run in plain Node too.
(function (root) {
  'use strict';
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (s) => {
    const t = String(s ?? '').replace(/[$,\s]/g, '');
    if (!t) return null;
    const v = Number(t);
    return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  };
  const money = (v) => {
    const n = Number(v) || 0, neg = n < 0, a = Math.abs(n);
    return `${neg ? '-' : ''}$${a.toLocaleString('en-US', { minimumFractionDigits: a % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
  };
  const clean = (s) => String(s ?? '').replace(/[|\r\n]/g, '/').trim();
  const LINE = /^(\s*)[-*]\s+(?:\[([ xX])\]\s*)?(.*)$/;

  function parse(lines) {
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
      const node = { name: (name || '').trim(), amount: num(amt), rawAmt: num(amt) == null ? clean(amt) : '', note: rest.join('|').trim(), item: m[2] != null, bought: /x/i.test(m[2] || ''), kids: [] };
      while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop();
      const parent = stack[stack.length - 1].node;
      if (parent.item) parent.item = false; // something nested under an item makes it a group
      parent.kids.push(node);
      stack.push({ depth, node });
    }
    return b;
  }

  function serialize(b) {
    const out = [`total ${b.total ?? ''}`.trimEnd()];
    const walk = (list, d) => list.forEach((n) => {
      const amt = n.amount == null ? (n.rawAmt || '') : String(n.amount); // text that isn't a number ("TBD", "~50") is kept as written
      const tail = n.note ? ` | ${amt} | ${clean(n.note)}` : ` | ${amt}`;
      out.push(`${'  '.repeat(d)}- ${n.item ? `[${n.bought ? 'x' : ' '}] ` : ''}${clean(n.name) || 'Untitled'}${tail}`.trimEnd().replace(/\s\|$/, ''));
      walk(n.kids, d + 1);
    });
    walk(b.kids, 0);
    return out.concat(b.extra);
  }

  // what a node takes out of its parent: an item = its price, a group = its cap (or what is inside it when no cap is set)
  function roll(n) {
    if (n.item) { const a = n.amount || 0; n.r = { assigned: a, spent: n.bought ? a : 0, size: a }; return n.r; }
    let assigned = 0, spent = 0;
    n.kids.forEach((k) => { const r = roll(k); assigned += r.size; spent += r.spent; });
    const cap = n.amount;
    // (a group that holds more than its cap takes the bigger number from what is above it, so the overage is never hidden)
    n.r = { assigned, spent, size: cap == null ? assigned : Math.max(cap, assigned), cap, free: cap == null ? null : cap - assigned, over: cap != null && assigned > cap + 0.004 };
    return n.r;
  }
  function totals(b) {
    let assigned = 0, spent = 0;
    b.kids.forEach((k) => { const r = roll(k); assigned += r.size; spent += r.spent; });
    const total = b.total;
    let items = 0, unread = 0;
    const walk = (list) => list.forEach((n) => { if (n.item) items += n.amount || 0; if (n.amount == null && n.rawAmt) unread++; walk(n.kids); });
    walk(b.kids);
    const cents = (v) => Math.round(v * 100) / 100;
    [assigned, spent, items] = [assigned, spent, items].map(cents);
    return { total, assigned, spent, items, unread, unassigned: total == null ? null : cents(total - assigned), left: total == null ? null : cents(total - spent), over: total != null && assigned > total + 0.004 };
  }
  const at = (b, path) => path.split('.').filter(Boolean).reduce((n, i) => n && n.kids[+i], b);

  // three-part bar: bought | planned but not bought | still free, against the cap (or what is planned when there is no cap)
  function bar(spent, assigned, cap) {
    const base = Math.max(cap || 0, assigned, 1);
    const p = (v) => `${Math.max(0, Math.min(100, (v / base) * 100)).toFixed(1)}%`;
    return `<span class="bg-bar"><i class="bg-spent" style="width:${p(spent)}"></i><i class="bg-plan" style="width:${p(assigned - spent)}"></i></span>`;
  }

  function html(lines, start, end, { ro = false } = {}) {
    const b = parse(lines), T = totals(b), dis = ro ? ' disabled' : '';
    const btn = (op, path, label, title) => (ro ? '' : `<button class="bg-btn" data-bop="${op}" data-bpath="${path}" title="${title}">${label}</button>`);
    const row = (n, path, d) => {
      const r = n.r;
      if (n.item) {
        return `<div class="bg-row bg-item${n.bought ? ' bought' : ''}" style="--d:${d}">
          <label class="bg-check" title="Tick when you have bought it"><input type="checkbox" data-bpath="${path}" data-bf="bought"${n.bought ? ' checked' : ''}${dis}></label>
          <input class="bg-name" data-bpath="${path}" data-bf="name" value="${esc(n.name)}" placeholder="item"${dis}>
          <input class="bg-amt" data-bpath="${path}" data-bf="amount" value="${n.amount ?? ''}" placeholder="$ price" inputmode="decimal"${dis}>
          <input class="bg-note" data-bpath="${path}" data-bf="note" value="${esc(n.note)}" placeholder="note / link"${dis}>
          <span class="bg-acts">${btn('del', path, '✕', 'Remove this item (press twice)')}</span>
        </div>`;
      }
      const status = r.cap == null
        ? `<em>${money(r.assigned)} planned · no cap yet</em>`
        : r.over ? `<em class="bad">OVER by ${money(-r.free)}</em>` : `<em>${money(r.free)} free</em>`;
      const kind = d === 0 ? 'CATEGORY' : 'SUB-PROJECT';
      return `<div class="bg-group${d === 0 ? ' top' : ''}${r.over ? ' over' : ''}" style="--d:${d}">
        <div class="bg-row bg-head">
          ${d > 0 && !n.kids.length && n.amount != null ? `<label class="bg-check" title="Tick when you have bought it"><input type="checkbox" data-bpath="${path}" data-bf="bought"${dis}></label>` : `<span class="bg-kind">${kind}</span>`}
          <input class="bg-name" data-bpath="${path}" data-bf="name" value="${esc(n.name)}" placeholder="name"${dis}>
          <input class="bg-amt" data-bpath="${path}" data-bf="amount" value="${n.amount ?? ''}" placeholder="$ cap" inputmode="decimal" title="How much this one is allowed to use"${dis}>
          <span class="bg-acts">${btn('item', path, '+ ITEM', 'Add something to buy here')}${btn('sub', path, '+ SUB', 'Add a sub-category or project inside this one')}${btn('del', path, '✕', 'Remove this and everything inside it (press twice)')}</span>
        </div>
        <div class="bg-sum">${bar(r.spent, r.assigned, r.cap)}<span>bought <b>${money(r.spent)}</b> · planned <b>${money(r.assigned)}</b>${r.cap != null ? ` of <b>${money(r.cap)}</b>` : ''} · ${status}</span></div>
        ${n.kids.map((k, i) => row(k, `${path}.${i}`, d + 1)).join('')}
      </div>`;
    };
    const stat = (label, v, cls = '') => `<div class="bg-stat ${cls}"><span>${label}</span><b>${v == null ? '—' : money(v)}</b></div>`;
    return `<div class="nt-budget${ro ? ' ro' : ''}" data-bstart="${start}" data-bend="${end}">
      <div class="bg-top">
        ${typeof window !== 'undefined' && window.hsMoney ? '<button class="bg-btn" data-open-budget title="The BUDGET page: SETUP there brings this block in. The note stays as it is">OPEN IN BUDGET ▸</button>' : ''}
        <div class="bg-title">▓ BUDGET <label>TOTAL <input class="bg-amt bg-total" data-bpath="" data-bf="total" value="${b.total ?? ''}" placeholder="$ total" inputmode="decimal"${dis}></label></div>
        <div class="bg-stats">${stat('ASSIGNED', T.assigned, T.over ? 'bad' : '')}${stat('ITEMS ADD UP TO', T.items)}${stat('NOT ASSIGNED YET', T.unassigned, T.over ? 'bad' : 'hot')}${stat('BOUGHT', T.spent)}${stat('LEFT TO SPEND', T.left)}</div>
        ${bar(T.spent, T.assigned, T.total)}
        ${T.over ? `<p class="bg-warn">Categories add up to ${money(T.assigned - T.total)} more than the total.</p>` : ''}
        ${T.unread ? `<p class="bg-warn">${T.unread} price${T.unread > 1 ? 's are' : ' is'} not a plain number, so ${T.unread > 1 ? 'they count' : 'it counts'} as $0.</p>` : ''}
        <p class="bg-key"><i class="bg-spent"></i> bought <i class="bg-plan"></i> planned <i></i> free</p>
      </div>
      ${b.kids.map((k, i) => row(k, String(i), 0)).join('') || '<p class="dim">No categories yet.</p>'}
      ${ro ? '' : '<button class="bg-btn bg-add" data-bop="cat" data-bpath="">+ ADD A CATEGORY</button>'}
    </div>`;
  }

  // apply one edit to the block's lines; returns { lines, focus } (focus = path of the field to put the cursor in next)
  function apply(lines, { op, path = '', field, value }) {
    const b = parse(lines);
    let focus = null;
    if (op === 'set') {
      if (field === 'total') b.total = num(value);
      else {
        const n = at(b, path);
        if (!n) return { lines, focus };
        if (field === 'name') n.name = clean(value);
        else if (field === 'note') n.note = clean(value);
        else if (field === 'amount') { n.amount = num(value); n.rawAmt = n.amount == null ? clean(value) : ''; }
        else if (field === 'bought') { n.bought = !!value; if (!n.kids.length) n.item = true; }
      }
    } else if (op === 'cat') {
      b.kids.push({ name: 'New category', amount: null, note: '', item: false, bought: false, kids: [] });
      focus = String(b.kids.length - 1);
    } else if (op === 'sub' || op === 'item') {
      const n = at(b, path);
      if (!n || n.item) return { lines, focus };
      n.kids.push({ name: op === 'sub' ? 'New sub-project' : 'New item', amount: null, note: '', item: op === 'item', bought: false, kids: [] });
      focus = `${path}.${n.kids.length - 1}`;
    } else if (op === 'del') {
      const parts = path.split('.'), i = +parts.pop(), p = parts.length ? at(b, parts.join('.')) : b;
      if (!p || !p.kids[i]) return { lines, focus };
      p.kids.splice(i, 1);
    }
    return { lines: serialize(b), focus };
  }

  // OPEN IN BUDGET: goes to the BUDGET page (only offered when that add-on is there); nothing in the note changes
  if (typeof document !== 'undefined') document.addEventListener('click', (e) => {
    if (e.target.closest?.('[data-open-budget]') && root.hsMoney) { e.preventDefault(); root.hsMoney.open('setup'); }
  });

  const api = { parse, serialize, totals, html, apply, money, num };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.hsBudget = api;
})(typeof window !== 'undefined' ? window : globalThis);
