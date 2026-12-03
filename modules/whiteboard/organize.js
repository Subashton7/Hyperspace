// WHITEBOARD organizer: turns a plan (or pasted notes) into a "shape" of the board, then lays that shape out.
// Two halves, both pure (no page, no app), so the same file runs in HYPERSPACE, the web demo and the tests:
//   parse(text, mode)        offline: reads lines, dates, owners and headings, guesses steps / timeline / groups / mind map
//   layout(plan, origin, w)  turns { layout, title, nodes, edges } into board items (notes, shapes, frames, arrows)
//   prompt(...) / fromReply  the words sent to Claude and the reading of its answer (same plan shape as parse)
//   readReply / offlineEdit  Claude may answer with an EDIT instead (move / resize / recolour / put one thing inside
//                            another); offlineEdit does the simple ones ("put my logo in the box") with no Claude
// A "plan" is: { layout: 'flow'|'timeline'|'groups'|'mindmap', title, nodes: [{ id, text, owner, date, group, kind }], edges: [[from, to]] }
(function (g) {
  const LAYOUTS = ['flow', 'timeline', 'groups', 'mindmap'];
  const COLORS = ['#00FF88', '#3FF2FF', '#FF2E9A', '#9B4DFF', '#FFDC3C', '#BEFFD7'];
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const clip = (s, n) => String(s == null ? '' : s).slice(0, n);

  // ---------- reading dates and owners out of a line ----------
  const DATE_RES = [
    /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/,                                   // 2026-12-03
    /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/,                          // 12/3 or 12/3/2026
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i, // Dec 3
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/i,    // 3 Dec
    /\b(q[1-4])\b/i,                                                       // Q1
    /\b(week|wk|day|month|phase|sprint)\s*(\d{1,3})\b/i,                   // week 2
    /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/i,                            // Friday
  ];
  const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  function findDate(line) {
    for (let i = 0; i < DATE_RES.length; i++) {
      const m = line.match(DATE_RES[i]); if (!m) continue;
      let sort = 0;
      if (i === 0) sort = (+m[1]) * 400 + (+m[2]) * 32 + (+m[3]);
      else if (i === 1) sort = (m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : 0) * 400 + (+m[1]) * 32 + (+m[2]);
      else if (i === 2) sort = (MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1) * 32 + (+m[2]);
      else if (i === 3) sort = (MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1) * 32 + (+m[1]);
      else if (i === 4) sort = (+m[1][1]) * 100;
      else if (i === 5) sort = (+m[2]) * ({ day: 1, week: 7, wk: 7, sprint: 14, month: 30, phase: 60 }[m[1].toLowerCase()] || 1);
      else sort = DAYS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
      return { text: m[0], sort, kind: i };
    }
    return null;
  }
  function findOwner(line) {
    let m = line.match(/@([A-Za-z][\w.-]{0,30})/); if (m) return { text: m[0], name: m[1] };
    m = line.match(/\b(?:owner|who|lead|by|assigned to)\s*[:=]\s*([A-Za-z][\w .-]{0,30}?)(?=[,;)\]]|$|\s+(?:on|by|due)\b)/i); if (m) return { text: m[0], name: m[1].trim() };
    m = line.match(/\(([A-Z][a-z]{1,20}(?:\s[A-Z][a-z]{1,20})?)\)\s*$/); if (m) return { text: m[0], name: m[1] };
    m = line.match(/\s[-–—]\s*([A-Z][a-z]{1,20})\s*$/); if (m) return { text: m[0], name: m[1] };
    return null;
  }
  const tidy = (s) => s.replace(/\s{2,}/g, ' ').replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '').replace(/\(\s*\)|\[\s*\]/g, '').trim();

  // ---------- offline parse ----------
  function parse(text, mode) {
    const raw = String(text || '').replace(/\r/g, '');
    let lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 1) { // one long sentence: split on "then", ";", "->", or ". "
      lines = lines[0].split(/\s*(?:;|->|→|\bthen\b|\band then\b|\.\s+(?=[A-Z]))\s*/i).map((l) => l.trim()).filter(Boolean);
    }
    let title = '';
    const bullet = (l) => /^(?:[-*•▪◦>]+|\d{1,3}[.)]|\[[ xX]?\])\s/.test(l);
    if (lines.length >= 3 && !bullet(lines[0]) && !/^#/.test(lines[0]) && lines[0].length < 70 && lines.slice(1).filter(bullet).length >= 2) title = clip(lines.shift().replace(/:$/, ''), 80);
    const nodes = [], edges = [];
    let group = '', explicitArrows = 0, headings = 0;
    for (let l of lines.slice(0, 120)) {
      const head = l.match(/^#{1,6}\s+(.+)$/) || (l.length < 60 && !/^[-*•\d]/.test(l) && /:$/.test(l) ? [l, l.slice(0, -1)] : null);
      if (head) {
        if (!title && !nodes.length && /^#\s/.test(l)) { title = clip(head[1], 80); continue; }
        group = clip(tidy(head[1]), 40); headings++; continue;
      }
      l = l.replace(/^(?:[-*•▪◦>]+|\d{1,3}[.)]|\[[ xX]?\])\s*/, '');
      if (/->|→/.test(l)) { // "A -> B -> C" on one line = a chain
        const parts = l.split(/\s*(?:->|→)\s*/).map(tidy).filter(Boolean);
        let prev = null;
        for (const p of parts) {
          let n = nodes.find((x) => x.text.toLowerCase() === p.toLowerCase());
          if (!n) { n = { id: 'n' + (nodes.length + 1), text: clip(p, 200), group }; if (/\?\s*$/.test(p)) n.kind = 'decision'; nodes.push(n); }
          if (prev) edges.push([prev.id, n.id]);
          prev = n;
        }
        explicitArrows++; continue;
      }
      const d = findDate(l), o = findOwner(l);
      let t = l;
      if (o) t = t.replace(o.text, ' ');
      if (d && d.kind !== 6) t = t.replace(d.text, ' ').replace(/\b(?:by|on|due|before|until|at)\s*$/i, ' ');
      t = tidy(t) || tidy(l);
      const n = { id: 'n' + (nodes.length + 1), text: clip(t, 200), group };
      if (d) { n.date = clip(d.text, 30); n._sort = d.sort; }
      if (o) n.owner = clip(o.name, 30);
      if (/\?\s*$/.test(t) || /^(?:if|decide|choose|whether)\b/i.test(t)) n.kind = 'decision';
      nodes.push(n);
    }
    const dated = nodes.filter((n) => n.date).length;
    let layout = LAYOUTS.includes(mode) ? mode : '';
    if (!layout) layout = dated >= 2 && dated >= nodes.length / 2 ? 'timeline' : headings >= 2 ? 'groups' : 'flow';
    if (layout === 'flow' && !explicitArrows) for (let i = 1; i < nodes.length; i++) if (nodes[i].group === nodes[i - 1].group || !headings) edges.push([nodes[i - 1].id, nodes[i].id]);
    if (layout === 'timeline') nodes.sort((a, b) => (a._sort ?? 1e9) - (b._sort ?? 1e9));
    if (layout === 'mindmap' && !title && nodes.length > 1) title = nodes.shift().text;
    if (layout === 'groups' && !headings) nodes.forEach((n) => { n.group = n.owner || (n.kind === 'decision' ? 'QUESTIONS' : 'IDEAS'); });
    nodes.forEach((n) => delete n._sort);
    return { layout, title, nodes, edges: layout === 'flow' ? edges : layout === 'mindmap' ? [] : layout === 'groups' ? [] : edges.filter(() => false) };
  }

  // ---------- plan -> board items ----------
  const NW = 200, NH = 110, GAP = 70;
  function clean(plan) {
    const p = plan && typeof plan === 'object' ? plan : {};
    const nodes = (Array.isArray(p.nodes) ? p.nodes : []).slice(0, 150).map((n, i) => ({
      id: clip(n && n.id != null ? n.id : 'n' + (i + 1), 40), text: clip(n && n.text, 400),
      owner: n && n.owner ? clip(n.owner, 30) : '', date: n && n.date ? clip(n.date, 30) : '',
      group: n && n.group ? clip(n.group, 40) : '', kind: n && n.kind === 'decision' ? 'decision' : n && n.kind === 'start' ? 'start' : '',
      color: n && /^#[0-9a-f]{6}$/i.test(n.color || '') ? n.color.toUpperCase() : '',
    }));
    const ids = new Set(nodes.map((n) => n.id));
    const edges = (Array.isArray(p.edges) ? p.edges : []).slice(0, 300)
      .map((e) => Array.isArray(e) ? [String(e[0]), String(e[1]), clip(e[2], 40)] : e && typeof e === 'object' ? [String(e.from), String(e.to), clip(e.label, 40)] : null)
      .filter((e) => e && ids.has(e[0]) && ids.has(e[1]) && e[0] !== e[1]);
    return { layout: LAYOUTS.includes(p.layout) ? p.layout : 'flow', title: clip(p.title, 80), nodes, edges };
  }
  const ownerColor = (owners) => { const m = new Map(); owners.forEach((o, i) => m.set(o, COLORS[i % COLORS.length])); return m; };

  function layout(plan, origin, width) {
    const P = clean(plan), ox = Math.round(origin && origin.x || 0), oy = Math.round(origin && origin.y || 0);
    const items = [], byId = {};
    let y0 = oy;
    if (P.title) { items.push({ type: 'text', x: ox, y: oy, w: Math.max(400, P.title.length * 16), h: 40, text: P.title.toUpperCase(), color: '#00FF88', size: 26 }); y0 += 60; }
    const note = (n, x, y, extra) => {
      const it = Object.assign({ key: n.id, type: n.kind === 'decision' ? 'diamond' : 'note', x: Math.round(x), y: Math.round(y), w: NW, h: NH, text: n.text, color: n.color || '#00FF88' }, extra || {});
      if (n.owner || n.date) it.tag = [n.date, n.owner ? '@' + n.owner : ''].filter(Boolean).join('  ');
      if (it.type === 'diamond') { it.w = 220; it.h = 130; }
      items.push(it); byId[n.id] = it; return it;
    };
    const L = P.layout, N = P.nodes;
    const outs = {}, ins = {};
    for (const [a, b] of P.edges) { outs[a] = (outs[a] || 0) + 1; ins[b] = (ins[b] || 0) + 1; }
    const branchy = Object.values(outs).some((v) => v > 1) || Object.values(ins).some((v) => v > 1);
    if (L === 'flow' && branchy) { // layered: each step one column right of the step before it, branches stacked
      const depth = {}, ids = N.map((n) => n.id);
      ids.forEach((id) => { depth[id] = 0; });
      for (let pass = 0; pass < ids.length; pass++) { let ch = false; for (const [a, b] of P.edges) if (depth[b] < depth[a] + 1 && depth[a] + 1 < ids.length) { depth[b] = depth[a] + 1; ch = true; } if (!ch) break; }
      const rows = {};
      N.forEach((n, i) => { const d = depth[n.id], r = rows[d] = (rows[d] || 0) + 1; note(n, ox + d * (NW + GAP), y0 + (r - 1) * (NH + GAP), i === 0 && !n.color ? { color: '#3FF2FF' } : null); });
    } else if (L === 'flow') {
      const per = Math.max(2, Math.min(6, Math.floor((width || 1400) / (NW + GAP)) || 5));
      N.forEach((n, i) => {
        const row = Math.floor(i / per), col = i % per, c = row % 2 ? per - 1 - col : col; // snake so the arrows stay short
        note(n, ox + c * (NW + GAP), y0 + row * (NH + GAP + 20), i === 0 && !n.color ? { color: '#3FF2FF' } : null);
      });
    } else if (L === 'timeline') {
      const owners = [...new Set(N.map((n) => n.owner || ''))];
      const col = ownerColor(owners.filter(Boolean));
      const laneH = NH + 50, left = 150, step = NW + 40, axisY = y0 + 30;
      const datesSeen = [];
      N.forEach((n) => { const k = n.date || '·'; if (!datesSeen.includes(k)) datesSeen.push(k); });
      const xOf = (n) => ox + left + datesSeen.indexOf(n.date || '·') * step;
      const right = ox + left + Math.max(1, datesSeen.length) * step;
      items.push({ type: 'arrow', x1: ox + left - 30, y1: axisY, x2: right, y2: axisY, color: '#2FA866', text: '' });
      datesSeen.forEach((d, i) => items.push({ type: 'text', x: ox + left + i * step, y: axisY - 32, w: NW, h: 24, text: d === '·' ? 'NO DATE' : d.toUpperCase(), color: '#FFDC3C', size: 15 }));
      let ly = axisY + 30;
      owners.forEach((o) => {
        const inLane = N.filter((n) => (n.owner || '') === o);
        const per = {}; inLane.forEach((n) => { const k = n.date || '·'; per[k] = (per[k] || 0) + 1; });
        const deep = Math.max(1, ...Object.values(per)), h = 32 + deep * (NH + 2) + 8;
        items.push({ type: 'frame', x: ox, y: ly, w: right - ox + 20, h, text: o ? o.toUpperCase() : 'ANYONE', color: o ? col.get(o) : '#1A5C38' });
        const used = {};
        inLane.forEach((n) => { const k = n.date || '·'; const s = used[k] = (used[k] || 0) + 1; note(n, xOf(n), ly + 30 + (s - 1) * (NH + 2), { color: n.color || (o ? col.get(o) : '#00FF88'), h: NH - 10 }); });
        ly += h + 14;
      });
      void laneH;
    } else if (L === 'groups') {
      const groups = [...new Set(N.map((n) => n.group || 'IDEAS'))];
      const col = ownerColor(groups);
      const perRow = Math.max(1, Math.min(4, Math.floor((width || 1600) / (2 * (NW + 20) + 60)) || 3));
      let gx = ox, gy = y0, rowH = 0;
      groups.forEach((gname, gi) => {
        const inG = N.filter((n) => (n.group || 'IDEAS') === gname);
        const cols = inG.length > 4 ? 3 : 2, rows = Math.ceil(inG.length / cols);
        const fw = cols * (NW + 20) + 20, fh = 50 + rows * (NH + 20);
        if (gi && gi % perRow === 0) { gx = ox; gy += rowH + 40; rowH = 0; }
        items.push({ type: 'frame', x: gx, y: gy, w: fw, h: fh, text: gname.toUpperCase(), color: col.get(gname) });
        inG.forEach((n, i) => note(n, gx + 20 + (i % cols) * (NW + 20), gy + 40 + Math.floor(i / cols) * (NH + 20), { color: n.color || col.get(gname) }));
        gx += fw + 40; rowH = Math.max(rowH, fh);
      });
    } else { // mindmap
      const cx = ox + 520, cy = y0 + 380;
      const center = { type: 'ellipse', key: '__center', x: cx - 130, y: cy - 60, w: 260, h: 120, text: P.title || (N[0] && N[0].text) || 'IDEA', color: '#3FF2FF' };
      items.push(center);
      const kids = P.title ? N : N.slice(1), R = 240 + Math.max(0, kids.length - 6) * 22;
      kids.forEach((n, i) => {
        const a = -Math.PI / 2 + (i / Math.max(1, kids.length)) * Math.PI * 2;
        const it = note(n, cx + Math.cos(a) * R * 1.35 - NW / 2, cy + Math.sin(a) * R - NH / 2, { color: n.color || COLORS[i % COLORS.length] });
        items.push({ type: 'arrow', fromKey: '__center', toKey: n.id, color: '#2FA866', text: '' });
        void it;
      });
    }
    for (const [a, b, label] of P.edges) if (byId[a] && byId[b]) items.push({ type: 'arrow', fromKey: a, toKey: b, color: '#2FA866', text: label || '' });
    return items;
  }

  // ---------- edits: change what is already on the board ----------
  // An "edit" is: { change: [{ id, x, y, w, h, color, text, front }], add: [{ key, kind, text, color, x, y, w, h, from, to }], remove: [ids] }.
  // Only the fields given change. Used for "put my logo in the box", "make these pink", "move this left" and so on.
  const EDIT_KINDS = ['note', 'rect', 'ellipse', 'diamond', 'text', 'frame', 'arrow'];
  const COLOR_WORDS = [[/\b(green|matrix)\b/, '#00FF88'], [/\b(cyan|blue|teal|aqua)\b/, '#3FF2FF'], [/\b(pink|magenta|red|hot pink)\b/, '#FF2E9A'],
    [/\b(purple|violet)\b/, '#9B4DFF'], [/\b(yellow|gold|orange)\b/, '#FFDC3C'], [/\b(mint|white|pale)\b/, '#BEFFD7']];
  const colourIn = (t) => { for (const [re, c] of COLOR_WORDS) if (re.test(t)) return c; return ''; };
  const EDIT_RE = /\b(put|place|move|fit|cent(?:er|re)|align|resize|bigger|smaller|shrink|grow|enlarge|recolou?r|colou?r|paint|delete|remove|rename|swap|inside|into|make (?:it|them|this|these|that|those|the|my)|turn (?:it|them|this|these))\b/i;
  // a one-line plan ("book venue then move gear into the van; soundcheck") is steps, not a change
  const looksLikeEdit = (text) => { const t = String(text || '').trim(); return !!t && t.split('\n').filter((l) => l.trim()).length <= 2 && !/\bthen\b|;|->|→/i.test(t) && EDIT_RE.test(t); };
  const fin = (v) => (Number.isFinite(+v) ? Math.round(+v * 100) / 100 : undefined); // keep fractions: zoomed-in detail needs them
  const hexOk = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.toUpperCase() : undefined);
  function cleanEdit(e) {
    const p = e && typeof e === 'object' ? e : {};
    const change = (Array.isArray(p.change) ? p.change : []).slice(0, 300).filter((c) => c && c.id != null).map((c) => {
      const o = { id: clip(c.id, 40) };
      for (const k of ['x', 'y', 'w', 'h']) { const v = fin(c[k]); if (v !== undefined) o[k] = v; }
      const col = hexOk(c.color); if (col) o.color = col;
      if (typeof c.text === 'string') o.text = clip(c.text, 4000);
      if (c.front) o.front = true;
      return o;
    });
    const add = (Array.isArray(p.add) ? p.add : []).slice(0, 60).filter((a) => a && EDIT_KINDS.includes(a.kind)).map((a, i) => {
      const o = { key: clip(a.key != null ? a.key : 'a' + (i + 1), 40), kind: a.kind, text: clip(a.text, 4000), color: hexOk(a.color) || '' };
      for (const k of ['x', 'y', 'w', 'h']) o[k] = fin(a[k]) ?? 0;
      if (a.kind === 'arrow') { o.from = clip(a.from, 40); o.to = clip(a.to, 40); }
      return o;
    });
    const remove = (Array.isArray(p.remove) ? p.remove : []).slice(0, 300).map((x) => clip(x, 40)).filter(Boolean);
    return change.length || add.length || remove.length ? { change, add, remove } : null;
  }
  // Offline (no Claude): "put X in/inside Y" and "make it <colour>". items = [{ id, type, x, y, w, h, color }].
  // Returns an edit, or null when it can't tell what is meant (it never guesses a diagram for an edit request).
  function offlineEdit(text, items) {
    const t = String(text || '').toLowerCase(), list = Array.isArray(items) ? items : [];
    const col = colourIn(t);
    const SHAPES = ['rect', 'ellipse', 'frame', 'note', 'diamond'];
    const imgs = list.filter((i) => i.type === 'image'), boxes = list.filter((i) => SHAPES.includes(i.type));
    const area = (i) => i.w * i.h;
    if (/\b(put|place|move|fit|cent(?:er|re)|drop|stick|frame)\b/.test(t) && /\b(in|into|inside|within)\b/.test(t)) {
      let inner = imgs.length === 1 ? imgs[0] : !imgs.length && boxes.length >= 2 ? boxes.slice().sort((a, b) => area(a) - area(b))[0] : null;
      if (!inner) return null;
      const cands = boxes.filter((b) => b !== inner && area(b) > area(inner) * 0.2);
      const mid = (i) => [i.x + i.w / 2, i.y + i.h / 2];
      const near = (a, b) => Math.hypot(mid(a)[0] - mid(b)[0], mid(a)[1] - mid(b)[1]);
      const outer = (col && cands.find((b) => b.color === col)) || cands.slice().sort((a, b) => near(a, inner) - near(b, inner))[0];
      if (!outer) { // no box yet: draw one around it
        if (!/\b(box|square|frame|border|rect(?:angle)?|card)\b/.test(t)) return null;
        const pad = 24;
        return { change: [{ id: inner.id, front: true }], add: [{ key: 'a1', kind: 'rect', text: '', color: col || '#00FF88', x: Math.round(inner.x - pad), y: Math.round(inner.y - pad), w: Math.round(inner.w + pad * 2), h: Math.round(inner.h + pad * 2) }], remove: [] };
      }
      const k = outer.type === 'diamond' ? 0.5 : outer.type === 'ellipse' ? 0.7 : 1; // round shapes have less room
      const m = 20, aw = Math.max(10, outer.w * k - m * 2), ah = Math.max(10, outer.h * k - m * 2), ratio = inner.w / Math.max(1, inner.h);
      let w = Math.min(aw, ah * ratio); let h = w / ratio;
      if (outer.type === 'frame') { h = Math.min(h, ah - 24); w = h * ratio; } // leave the frame's label clear
      const x = outer.x + (outer.w - w) / 2, y = outer.y + (outer.h - h) / 2 + (outer.type === 'frame' ? 12 : 0);
      const change = [{ id: inner.id, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), front: true }];
      if (col && outer.color !== col) change.push({ id: outer.id, color: col });
      return { change, add: [], remove: [] };
    }
    if (col && /\b(make|turn|colou?r|recolou?r|paint|change)\b/.test(t)) {
      const ch = list.filter((i) => i.type !== 'image').map((i) => ({ id: i.id, color: col }));
      return ch.length ? { change: ch, add: [], remove: [] } : null;
    }
    return null;
  }

  // ---------- Claude ----------
  function prompt(o) {
    const mode = LAYOUTS.includes(o.mode) || o.mode === 'edit' ? o.mode : 'auto';
    const items = Array.isArray(o.items) ? o.items : [];
    let s = 'You work on a whiteboard. Reply with ONE JSON object and nothing else (no prose, no code fence, no tools).\n'
      + 'There are two kinds of answer.\n'
      + 'EDIT: when the user wants to change what is already on the board (move, resize, recolour, rename, align, delete, put one thing inside another, draw a box or label around something):\n'
      + '{"edit":{"change":[{"id":"existing id","x":0,"y":0,"w":0,"h":0,"color":"#RRGGBB","text":"new text","front":true}],"add":[{"key":"a1","kind":"rect|note|ellipse|diamond|text|frame|arrow","text":"","color":"#RRGGBB","x":0,"y":0,"w":0,"h":0,"from":"id or key (arrows only)","to":"id or key (arrows only)"}],"remove":["id"]}}\n'
      + 'In an EDIT list only the fields you change. Board units are pixels: x,y is the top-left corner, y grows downward. To put A inside B, size A to fit inside B with about 20px of margin, centred, keep a picture\'s width:height ratio, and set "front":true on A. Pictures (kind "image") can only be moved, resized or removed.\n'
      + 'LAYOUT: when the user wants ideas, a plan or notes laid out as a diagram:\n'
      + '{"layout":"flow|timeline|groups|mindmap","title":"short title or empty","nodes":[{"id":"n1","text":"short card text (max ~12 words)","owner":"person or empty","date":"short date or empty","group":"group name or empty","kind":"decision|start|empty","color":"#RRGGBB or empty"}],"edges":[["n1","n2","optional label"]]}\n'
      + 'LAYOUT rules: flow = steps in order, add edges for the order and for branches; timeline = every node has a date (and an owner when known), in date order; groups = every node has a group (an affinity map); mindmap = title is the centre idea, nodes are branches. '
      + 'Keep the user\'s own words where you can, split long items into separate cards, max 40 nodes.\n'
      + 'Colors only from #00FF88 (green) #3FF2FF (cyan) #FF2E9A (pink) #9B4DFF (purple) #FFDC3C (yellow) #BEFFD7 (mint).\n';
    s += mode === 'edit' ? 'Answer with an EDIT.\n'
      : mode === 'auto' ? 'Pick EDIT or LAYOUT. A request about the things already there ("put my logo in the box", "make these pink") is an EDIT, never a diagram of the steps. For a LAYOUT pick the layout that fits best.\n'
      : `Answer with a LAYOUT, layout "${mode}".\n`;
    if (o.region && o.region.length) {
      s += '\nChange ONLY this part of the board. These are the selected items (for a LAYOUT: keep the "id" of any card you keep, so arrows from the rest of the board stay attached; drop cards the user wants gone; add new ones):\n'
        + JSON.stringify(o.region).slice(0, 20000) + '\n';
    } else if (o.region) s += '\nThe user drew an empty area on the board: fill just that area.\n';
    if (items.length) s += '\nNothing is selected. Items on the board you may change in an EDIT:\n' + JSON.stringify(items).slice(0, 20000) + '\n';
    if (o.context) s += '\nRest of the board, for context only (do not repeat it): ' + clip(o.context, 3000) + '\n';
    s += '\nWhat the user wants:\n' + clip(o.text, 20000);
    return s;
  }
  function json(txt) {
    const s = String(txt || '');
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  }
  function fromReply(txt) { const j = json(txt); return j && Array.isArray(j.nodes) ? clean(j) : null; }
  // either kind of answer: { plan } or { edit }, or null
  function readReply(txt) {
    const j = json(txt); if (!j) return null;
    if (j.edit && typeof j.edit === 'object') { const e = cleanEdit(j.edit); return e ? { edit: e } : null; }
    if (Array.isArray(j.change) || Array.isArray(j.add) || Array.isArray(j.remove)) { const e = cleanEdit(j); return e ? { edit: e } : null; }
    if (Array.isArray(j.nodes)) { const p = clean(j); return p.nodes.length ? { plan: p } : null; }
    return null;
  }

  const api = { parse, layout, prompt, fromReply, readReply, cleanEdit, offlineEdit, looksLikeEdit, colourIn, clean, findDate, findOwner, LAYOUTS, COLORS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.hsWbOrganize = api;
})(typeof window !== 'undefined' ? window : globalThis);
