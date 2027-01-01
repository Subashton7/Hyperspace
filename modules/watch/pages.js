// WATCH module: the pages of HYPERSPACE Watch (hsw/1, CONTRACT.md sections 6 and 7). Each page here takes what the phone
// gets (Core's ctx.shared.phone, a short allow-list of the phone's own functions: src/watch-phone.js) and turns it into the
// few item kinds the watch can draw. Plain Node, no Electron, nothing kept on disk, nothing logged.
//   list()                    the pages this laptop has (a page whose call is missing is not in it)
//   build(id, arg, off, o)    one page, ready to send: at most 60 items and 12 KB, "more" = where to go on
//   act(p, a, id, v, o)       a tap: resolves with a few words for the toast, or fails with plain words
//   glance() / look()         the small numbers on the watch face / what is worth an alert since the last look
// show(view, o) = brings a page of HYPERSPACE to the front on the laptop (main.js): a promise. It says no by failing with oops('why') or
//   with { ok: false, m: 'why' }; whether this watch may is asked there and in hsw.js. Without it there is no OPEN ON LAPTOP button.
// o.trusted = this Wi-Fi is on the trusted list: only then program names go along (the same rule as /w).
'use strict';
const crypto = require('crypto');
const MAX_ITEMS = 60, MAX_BYTES = 12000, TXT = 3500, SLOW_MS = 20e3, OLD_MS = 60e3;

// ---------- text the watch can draw: printable Latin-1 ----------
// The one place it happens: every message goes through fold() on its way out (hsw.js send). Accents of Latin-1 stay,
// others fall off their letter, a few signs get a plain stand-in, and what is left (emoji...) is dropped.
const SIGNS = { '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u2013': '-', '\u2014': '-', '\u2212': '-', '\u2010': '-', '\u2011': '-', '\u2026': '...', '\u2022': '\u00b7',
  '\u2192': '>', '\u25b6': '>', '\u203a': '>', '\u2190': '<', '\u2039': '<', '\u2713': '+', '\u2714': '+', '\u2605': '*', '\u20ac': 'EUR', '\u0141': 'L', '\u0142': 'l', '\u0110': 'D', '\u0111': 'd', '\u0152': 'OE', '\u0153': 'oe', '\u0131': 'i', '\u2122': 'TM', '\u266f': '#', '\u266d': 'b' };
function latin1(text, lines) {
  let s = String(text ?? '').replace(/\r\n?/g, '\n').normalize('NFC').replace(/[^\n\x20-\x7e\u00a1-\u00ac\u00ae-\u00ff]/gu, (c) => {
    if (c in SIGNS) return SIGNS[c];
    if (/\s/.test(c)) return ' ';
    return c.normalize('NFKD').replace(/[^\x20-\x7e\u00a1-\u00ac\u00ae-\u00ff]/g, '');
  });
  if (!lines) s = s.replace(/\s+/g, ' ').trim();
  return s;
}
// every text in a message; line breaks stay only in the x of a "txt" item
function fold(v, lines = false) {
  if (typeof v === 'string') return latin1(v, lines);
  if (Array.isArray(v)) return v.map((x) => fold(x));
  if (!v || typeof v !== 'object') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = fold(x, k === 'x' && v.k === 'txt');
  return out;
}

// ---------- small helpers ----------
const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const cut = (s, n) => { s = latin1(s); return s.length > n ? s.slice(0, n - 3).trimEnd() + '...' : s; };
const join = (...a) => a.filter((x) => x !== null && x !== undefined && x !== '').join(' \u00b7 ');
const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);
const hot = (v, warn, bad) => (v >= bad ? 'r' : v >= warn ? 'a' : 'g');
const hash = (v) => crypto.createHash('sha1').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');
// What fits on the glass: the watch's reading letters are all equally wide, so they can be counted. The second line of a row holds
// 24 (a picture and an arrow), 27 (a picture) or 31; a heading 31; the name and the value of a bar 25 together; a button 19.
const LINK = 24, PIC = 27, ALONE = 31, PAIR = 25, VALUE = 21;
// as many of these as fit, the most important first. What is left out is on the page behind the row
const few = (n, ...a) => a.reduce((s, p) => { p = latin1(p); if (!p) return s; const t = s ? `${s} \u00b7 ${p}` : cut(p, n); return t.length <= n ? t : s; }, '');
const head = (x) => ({ k: 'h', x: cut(x, ALONE) });
const row = (x, s, more = {}) => ({ k: 'row', x: cut(x, 120), ...(s ? { s: cut(s, more.go || more.a ? LINK : more.ic ? PIC : ALONE) } : {}), ...more });
// a row whose words may be too long for it: then they follow as a text (no page behind it)
const tell = (x, s, more = {}) => { const bigX = latin1(x).length > (more.ic ? 32 : 38), bigS = latin1(s).length > (more.ic ? PIC : ALONE); return [row(x, bigS ? '' : s, more), ...(bigX ? [say(x)] : []), ...(bigS ? [say(s)] : [])]; };
// side by side, or the value under its name; a longer value becomes a row, which has two lines for it
const kv = (x, s, c) => { x = cut(x, ALONE); s = latin1(s); return s.length > VALUE && x.length + s.length > PAIR ? row(s, x) : { k: 'kv', x, s, ...(c ? { c } : {}) }; };
// s = the value, or a list of ways to write it: the first one that leaves room for the name
const bar = (x, v, s, c) => { const l = arr(s).length ? s : [s], name = latin1(x); s = cut(l.find((t) => t.length <= 17 && t.length + name.length <= PAIR) || l.at(-1), 17); return { k: 'bar', x: cut(name, PAIR - s.length), v: Math.max(0, Math.min(100, Math.round(v))), s, c }; };
// The name on top of a page has 250 dots of wide letters: about 12 to 17. A longer one is cut at a word and stands in full below
const wide = (s) => [...s].reduce((n, c) => n + (c === 'W' ? 28 : c === 'w' || c === 'V' ? 25 : /[Mm%&]/.test(c) ? 23 : /[ iljI.,:;'!|()"]/.test(c) ? 8 : /[a-z\u00df-\u00ff]/.test(c) ? 16 : 20), 0);
const short = (s) => { if (wide(s) <= 246) return s; let t = ''; for (const w of s.split(' ')) { if (wide(`${t} ${w}...`) > 246) break; t = `${t} ${w}`.trim(); } if (!t) { t = s; while (wide(`${t}...`) > 246) t = t.slice(0, -1); } return `${t.replace(/[\s\u00b7:,-]+$/, '')}...`; };
const say = (x) => ({ k: 'txt', x: String(x).slice(0, TXT) });
// a long text in pieces of at most 3500 characters, cut at a line or a word where there is one
function pieces(text) {
  const out = []; let s = String(text ?? '').trim();
  while (s.length > TXT) {
    let n = s.lastIndexOf('\n', TXT); if (n < TXT / 2) n = s.lastIndexOf(' ', TXT); if (n < TXT / 2) n = TXT;
    out.push(say(s.slice(0, n))); s = s.slice(n).trimStart();
  }
  if (s) out.push(say(s));
  return out;
}
// markdown signs mean nothing on the watch
const plain = (md) => String(md ?? '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^#{1,6}\s+/gm, '').replace(/^(\s*)[-*]\s+\[( |x)\]\s+/gim, (m, a, b) => `${a}${b === ' ' ? '[ ]' : '[x]'} `).replace(/^(\s*)[*+]\s+/gm, '$1- ').replace(/(\*\*|__|`)/g, '').replace(/\n{3,}/g, '\n\n');
const size = (b) => (num(b) === null ? '' : b >= 2 ** 40 ? `${(b / 2 ** 40).toFixed(1)} TB` : b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(1)} GB` : `${Math.round(b / 2 ** 20)} MB`);
const span = (sec) => { const h = Math.floor(sec / 3600), d = Math.floor(h / 24); return d ? `${d} d ${h % 24} h` : h ? `${h} h ${Math.floor(sec / 60) % 60} min` : `${Math.max(0, Math.floor(sec / 60))} min`; };
const money = (v, cur = '$') => (num(v) === null ? '--' : `${v < 0 ? '-' : ''}${cur}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const clock = (ms) => { const d = new Date(ms); return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`; };
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayWord = (key) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(key || ''); if (!m) return ''; const d = new Date(+m[1], m[2] - 1, +m[3]); return `${DOW[d.getDay()]} ${MON[d.getMonth()]} ${d.getDate()}`; };
const oops = (text) => Object.assign(new Error(text), { plain: true });
// what went wrong in a few words. Only sentences written for the watch go out; anything else (it could hold a folder name, an
// address or a piece of somebody's text) becomes one fixed sentence
const why = (e) => (e && e.plain ? cut(e.message, 120) : 'The laptop could not do this.');
const within = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(oops('The laptop is slow to answer.')), ms); })]).finally(() => clearTimeout(t)); };

// ---------- a board as a drawing: item "draw" (contract 11.3) ----------
// The same picture as on the phone (renderer/phone-whiteboard.js: order, letter sizes, where an arrow ends), on a sheet 1000 wide. Boards have
// no turned things; the size of a thing's own "pixel" is its s. Whatever comes in is checked again here: it never throws and its work has a
// limit, because it runs in HYPERSPACE's main thread: only the 180 biggest things get worked out, the points of a line 300 at most (fewer on a very full board).
// Letters: one line of words each, x and y = the top left corner, already wrapped and shortened as on the phone (a letter is 0.6 of its size wide).
const SHEET = 1000, EDGE = 20, TALL = 3000, SHAPES = 180, DRAW_BYTES = 9000, FAR = 1e15;
const numOr = (v, d) => (typeof v === 'number' && v > -FAR && v < FAR ? v : v === null || v === '' || typeof v === 'object' || !Number.isFinite(+v) ? d : Math.max(-FAR, Math.min(FAR, +v)));
const ink6 = (c) => (/^#?[0-9a-f]{6}$/i.test(String(c)) ? String(c).slice(-6).toUpperCase() : '00FF88');
const BOXES = new Set(['note', 'rect', 'ellipse', 'diamond', 'text', 'frame', 'image']);
function things(b) { // the board's things with every number there
  const out = [], items = arr(b && b.items).slice(0, 1500), most = Math.max(60, Math.min(300, Math.floor(1e5 / items.length)));
  for (const r of items) {
    if (!r || typeof r !== 'object') continue;
    const t = { type: r.type, id: typeof r.id === 'string' ? r.id : '', s: Math.max(1e-9, numOr(r.s, 1) > 0 ? numOr(r.s, 1) : 1), c: ink6(r.color), text: typeof r.text === 'string' ? r.text.slice(0, 600) : '', tag: typeof r.tag === 'string' ? r.tag.slice(0, 60) : '' };
    if (r.type === 'ink') {
      const p = arr(r.pts), step = Math.max(1, Math.ceil(p.length / most)); t.pts = []; t.wide = Math.max(1, Math.min(30, numOr(r.width, 3)));
      for (let i = 0; i < p.length; i += step) if (Array.isArray(p[i])) t.pts.push([numOr(p[i][0], 0), numOr(p[i][1], 0)]);
      if (step > 1 && Array.isArray(p.at(-1))) t.pts.push([numOr(p.at(-1)[0], 0), numOr(p.at(-1)[1], 0)]); // (the end of the line stays its end)
      if (t.pts.length < 2) continue;
    } else if (r.type === 'arrow') Object.assign(t, { x1: numOr(r.x1, 0), y1: numOr(r.y1, 0), x2: numOr(r.x2, 100), y2: numOr(r.y2, 0), from: r.from, to: r.to });
    else if (BOXES.has(r.type)) Object.assign(t, { x: numOr(r.x, 0), y: numOr(r.y, 0), w: Math.max(0, numOr(r.w, 200)), h: Math.max(0, numOr(r.h, 110)), size: Math.max(8, Math.min(120, numOr(r.size, 18))) });
    else continue;
    out.push(t);
  }
  return out;
}
// nothing to read and nothing drawn: no words, no line, no arrow, no picture. A board of drawings only is not blank
const blank = (l) => l.every((t) => BOXES.has(t.type) && t.type !== 'image' && !t.text.trim() && !t.tag.trim());
function wrapped(text, w, size) { // (as on the phone: all letters equally wide)
  const per = Math.max(2, Math.floor(w / (size * 0.6))), out = [];
  for (const para of latin1(text, true).split('\n')) {
    let line = '';
    for (let wd of para.split(/\s+/)) {
      while (wd.length > per) { if (line) { out.push(line); line = ''; } out.push(wd.slice(0, per)); wd = wd.slice(per); }
      if (!line) line = wd; else if (line.length + 1 + wd.length <= per) line += ` ${wd}`; else { out.push(line); line = wd; }
    }
    out.push(line);
  }
  return out;
}
// Douglas-Peucker: leaves out every point that lies closer than tol to the line without it. With a list of its own, not by calling itself
function thin(pts, tol) {
  const keep = new Uint8Array(pts.length), todo = [[0, pts.length - 1]]; keep[0] = keep[pts.length - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop(), [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, len = dx * dx + dy * dy; let far = tol * tol, at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax, py = pts[i][1] - ay, k = len ? Math.max(0, Math.min(1, (px * dx + py * dy) / len)) : 0, d = (px - k * dx) ** 2 + (py - k * dy) ** 2;
      if (d > far) { far = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function drawing(b, l = things(b)) {
  if (!l.length) return null;
  const ids = new Map(l.filter((t) => t.id && BOXES.has(t.type)).map((t) => [t.id, t])), mid = (t) => [t.x + t.w / 2, t.y + t.h / 2];
  const edge = (t, [tx, ty]) => { const [cx, cy] = mid(t), dx = tx - cx, dy = ty - cy; if (!dx && !dy) return [cx, cy]; const m = 6 * t.s, k = Math.min(Math.abs((t.w / 2 + m) / (dx || 1e-300)), Math.abs((t.h / 2 + m) / (dy || 1e-300))); return [cx + dx * k, cy + dy * k]; };
  for (const t of l) { // where each one is. An arrow that hangs on a box goes where the box is now
    let p = t.pts;
    if (t.type === 'arrow') { const f = ids.get(t.from), g = ids.get(t.to), a = f ? mid(f) : [t.x1, t.y1], z = g ? mid(g) : [t.x2, t.y2]; p = t.ends = [f ? edge(f, z) : a, g ? edge(g, a) : z]; }
    if (!p) { t.box = [t.x, t.y, t.x + t.w, t.y + t.h]; continue; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < p.length; i++) { const x = p[i][0], y = p[i][1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } t.box = [x0, y0, x1, y1];
  }
  // one far-off or enormous thing must not shrink the rest to a dot (the phone's rule: within 200 times the usual size around the middle)
  const mean = (f) => { const v = l.map(f).sort((p, q) => p - q); return v[v.length >> 1]; }, cxOf = (t) => (t.box[0] + t.box[2]) / 2, cyOf = (t) => (t.box[1] + t.box[3]) / 2, big = (t) => Math.max(t.box[2] - t.box[0], t.box[3] - t.box[1]);
  const mx = mean(cxOf), my = mean(cyOf), lim = Math.max(mean(big), 1e-6) * 200, near = l.filter((t) => Math.abs(cxOf(t) - mx) <= lim && Math.abs(cyOf(t) - my) <= lim && big(t) <= lim), use = near.length ? near : l, inside = new Set(use);
  const all = [Infinity, Infinity, -Infinity, -Infinity]; let unit = Infinity;
  for (const t of use) { all[0] = Math.min(all[0], t.box[0]); all[1] = Math.min(all[1], t.box[1]); all[2] = Math.max(all[2], t.box[2]); all[3] = Math.max(all[3], t.box[3]); unit = Math.min(unit, t.s); }
  const bw = Math.max(all[2] - all[0], 30 * unit), bh = Math.max(all[3] - all[1], 1e-12), z = Math.min((SHEET - 2 * EDGE) / bw, (TALL - 2 * EDGE) / bh), H = Math.max(100, Math.min(TALL, Math.round(bh * z + 2 * EDGE)));
  const cx = (all[0] + all[2]) / 2, cy = (all[1] + all[3]) / 2, X = (x) => SHEET / 2 + (x - cx) * z, Y = (y) => H / 2 + (y - cy) * z;
  // the biggest things only, then their shapes. round 0 = the thing itself, 1 = the first line of its words, 2 = the rest of them
  const ORDER = { frame: 0, ink: 1, arrow: 2 }, some = l.filter((t) => inside.has(t) || ['note', 'rect', 'frame', 'image'].includes(t.type)).sort((p, q) => big(q) - big(p)).slice(0, SHAPES);
  // (with many lines there is room for a few points each, so there is no use in weighing them all)
  const points = Math.max(60, Math.floor(9000 / Math.max(1, some.filter((t) => t.type === 'ink').length))), every = (p) => { const n = Math.ceil(p.length / points); return n > 1 ? p.filter((_, i) => i % n === 0 || i === p.length - 1) : p; };
  let cut2 = some.length < l.length || !!(b && b.cut); const made = [];
  const words = (t, out, n, x, y, size, room, c, s, center) => { // one line of letters
    s = latin1(s); size = Math.floor(size); if (!s || !(size >= 3 && size <= H)) return; // (under 3 nobody can read it, also not from close by)
    const per = Math.max(3, Math.floor(room / (size * 0.6) + 0.01)); if (s.length > per) s = `${s.slice(0, Math.max(1, per - 3)).trimEnd()}...`;
    const long = s.length * size * 0.6; if (center) x -= long / 2;
    x = Math.max(0, Math.min(x, SHEET - long)); y = Math.max(0, Math.min(y, H - size));
    out.push({ round: n, v: ['t', x, y, Math.max(1, Math.min(SHEET - x, center ? long + 1 : room)), size, c, s] });
  };
  some.sort((p, q) => (ORDER[p.type] ?? 3) - (ORDER[q.type] ?? 3) || l.indexOf(p) - l.indexOf(q)).forEach((t) => {
    const out = [], s = t.s * z, x = X(t.box[0]), y = Y(t.box[1]), w = (t.box[2] - t.box[0]) * z, h = (t.box[3] - t.box[1]) * z;
    if (!inside.has(t)) { // far bigger than the rest: the part of it that is on the sheet
      const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(SHEET, x + w), y1 = Math.min(H, y + h); if (!(x1 > x0 && y1 > y0)) { cut2 = true; return; }
      out.push({ round: 0, v: ['r', x0, y0, x1 - x0, y1 - y0, t.c] });
    } else if (t.type === 'ink') out.push({ round: 0, ink: every(t.pts).map((p) => [X(p[0]), Y(p[1])]), size: Math.max(w, h), v: ['p', t.c, Math.max(2, Math.min(60, t.wide * s))] });
    else if (t.type === 'arrow') { const [p, q] = t.ends; out.push({ round: 0, v: ['l', X(p[0]), Y(p[1]), X(q[0]), Y(q[1]), t.c, 1] }); words(t, out, 1, X((p[0] + q[0]) / 2), Y((p[1] + q[1]) / 2) - 19 * s, 13 * s, SHEET, t.c, t.text, true); }
    else {
      if (t.type !== 'text') out.push({ round: 0, v: [t.type === 'ellipse' ? 'e' : t.type === 'diamond' ? 'd' : 'r', x, y, w, h, t.c] });
      if (t.type === 'image') words(t, out, 1, x + 8 * s, y + 6 * s, 12 * s, w - 16 * s, t.c, t.text || 'PICTURE');
      else if (t.type === 'frame') words(t, out, 1, x + 10 * s, y + 6 * s, 14 * s, SHEET - x - 10 * s, t.c, t.text);
      else {
        const free = t.type === 'text', center = !free && t.type !== 'note', pad = (free ? 2 : 10) * s, size = (free ? t.size : 15) * s, [bx, by, wide2, high] = t.type === 'diamond' ? [x + w * 0.2, y + h * 0.2, w * 0.6, h * 0.6] : [x, y, w, h];
        if (t.text.trim() && size >= 2.5) {
          const lh = size * 1.3, most = Math.min(40, Math.max(1, Math.floor((high - pad * 2 - (t.tag ? 18 * s : 0)) / lh + 1e-6))); let lines = wrapped(t.text, wide2 - pad * 2, size);
          if (lines.length > most) lines = [...lines.slice(0, most - 1), `${lines[most - 1].slice(0, -3).trimEnd()}...`];
          const top = center ? by + high / 2 - (lines.length * lh) / 2 : by + pad; let n = 0;
          for (const [i, ln] of lines.entries()) if (ln) words(t, out, n++ ? 2 : free ? 0 : 1, center ? bx + wide2 / 2 : bx + pad, top + i * lh, size, Math.max(wide2 - pad * 2, ln.length * size * 0.6 + 1), free ? t.c : 'E6FFF1', ln, center);
        }
        if (t.tag) words(t, out, 2, x + 10 * s, y + h - 21 * s, 12 * s, w - 20 * s, t.c, t.tag);
      }
    }
    for (const o of out) made.push({ ...o, big: big(t), no: made.length });
  });
  // whole numbers; long lines get rougher in steps until everything fits. A small line keeps its shape: at most an eighth of its own size off
  const put = (o, tol) => {
    if (!o.ink) return o.v.map((n) => (typeof n === 'number' ? Math.round(n) : n));
    const l = thin(o.ink, Math.min(tol, o.size / 8)), p = []; if (tol === 1) o.ink = l; // (the rougher steps start from the finest one)
    for (const [x, y] of l) { const a = Math.round(x), c = Math.round(y); if (!p.length || p.at(-2) !== a || p.at(-1) !== c) p.push(a, c); }
    return ['p', o.v[1], Math.round(o.v[2]), p.length > 2 ? p : [p[0], p[1], p[0] + 1, p[1]]];
  };
  const fine = (v) => v.flat().every((n) => typeof n === 'string' || Math.abs(n) <= TALL), // (nothing way off the sheet, and nothing that is no number)
    weigh = (v) => Buffer.byteLength(JSON.stringify(v)) + 1;
  const queue = made.slice().sort((p, q) => p.round - q.round || q.big - p.big || p.no - q.no), room = DRAW_BYTES - 60;
  for (const tol of [1, 2, 3.5, 6, 10]) { let sum = 0; for (const o of queue) { if (!o.ready || o.ink) { o.ready = put(o, tol); o.bytes = fine(o.ready) ? weigh(o.ready) : 0; } sum += o.bytes; } if (sum <= room) break; }
  const took = []; let bytes = 0;
  for (const o of queue) { if (!o.bytes) continue; if (took.length >= SHAPES || bytes + o.bytes > room) { cut2 = true; continue; } bytes += o.bytes; took.push(o); }
  if (!took.length) return null;
  return { k: 'draw', h: H, n: Math.max(l.length, Math.min(99999, Math.round(num(b && b.n) || 0))), ...(cut2 ? { cut: 1 } : {}), o: took.sort((p, q) => p.no - q.no).map((o) => o.ready) };
}

// phone = { has(name), call(name, ...args) } or null, numbers() = the laptop's own numbers (main.js), now = the clock
function createPages({ phone = null, fans: air = null, show = null, numbers = () => ({}), now = Date.now, slow = SLOW_MS } = {}) {
  const has = (n) => { try { return !!phone && phone.has(n); } catch { return false; } };
  const call = (n, ...a) => within(Promise.resolve().then(() => { if (!phone) throw new Error('no such call'); return phone.call(n, ...a); }), slow);
  const today = () => dayKey(now());
  // the big read-only ones (vault, experts, timeline, music library...) are asked for again after a minute at the earliest
  const kept = new Map();
  async function keep(key, load, ms = OLD_MS) {
    const k = kept.get(key);
    if (k && k.busy) return k.busy; // (two pages want the same: read once)
    if (k && now() - k.at < ms) return k.v;
    const busy = (async () => load(k && k.v))(), mine = { ...k, busy }; kept.set(key, mine);
    try { const v = await busy; if (kept.get(key) === mine) kept.set(key, { at: now(), v }); return v; } catch (e) { if (kept.get(key) === mine) { if (k) kept.set(key, k); else kept.delete(key); } throw e; }
  }
  const forget = () => { kept.clear(); copies.clear(); flying.clear(); era++; };
  // VAULT and EXPERTS come from one call of the phone's, which reads both every time: asked once, kept for both
  async function reads(name) {
    const got = await keep('reads', async (old = {}) => {
      const r = await call(name, { vault: old.vault && old.vault.v, experts: old.experts && old.experts.v }), out = {};
      for (const k of ['vault', 'experts']) out[k] = r[k] && r[k].same ? old[k] : r[k];
      return out;
    }), r = got[name];
    if (r && r.error) { kept.delete('reads'); throw oops('The laptop could not read this.'); }
    if (!r || r.missing) throw oops('This laptop doesn\'t have that.');
    return r.data;
  }
  const days = () => keep('timeline', async (old) => { const r = await call('timeline', old && old.v); if (r.error) throw oops('The laptop could not read this.'); return r.days ? { v: r.v, days: r.days } : old; }).then((r) => arr(r && r.days));
  const vid = (rel) => hash(String(rel)).slice(0, 12); // a vault note by a short made-up name: its real one can be long or hold any letter

  // OPEN ON LAPTOP: the page of the watch -> the page of HYPERSPACE (OPERATIONS is called nexus there). Without show() there is no button
  const SHOWS = { ops: 'nexus', camp: 'camp', whiteboard: 'whiteboard', board: 'whiteboard' };
  const door = () => (typeof show === 'function' ? [{ k: 'btn', id: 'show', x: 'OPEN ON LAPTOP', a: 'show' }] : []);
  // nothing there yet: a few big words and what to do next in one sentence; the items are only what goes with it
  const nothing = (x, s, first = []) => ({ empty: { x, s }, first, items: door() });
  // the value beside the words, as a whole number, for a screen that draws it itself
  const tag = (it, id, v, more) => ({ ...it, id, ...(num(v) !== null ? { v: Math.round(v) } : {}), ...more });

  // ---------- everyday ----------
  // (words for the eye, "at" for the watch: the same moment in UTC seconds, so it can write the time its own way)
  const ago = (ms) => { if (!num(ms)) return ''; const m = Math.floor((now() - ms) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };
  const alone = (w) => (w ? { w: cut(w, 120) } : {}); // `w`: the words alone, for a screen that writes the time or the steps itself
  const sec = (ms) => (num(ms) && ms > 0 ? { at: Math.floor(ms / 1000) } : {});
  const dueWords = (due) => { const ms = Date.parse(due || ''); if (!ms) return ''; const k = dayKey(ms), here = k === today(); return `${ms < now() ? 'late, ' : ''}${here ? `today ${clock(ms)}` : ms < now() ? dayWord(k) : `${dayWord(k)} ${clock(ms)}`}`; };
  const inFull = (t) => latin1(t.text).length > 20 || !!t.note; // (a to-do has one line on the watch)
  const when = (t) => Date.parse(t.due || '') || Infinity, first = (a, b) => !!b.star - !!a.star || (when(a) === when(b) ? (b.at || 0) - (a.at || 0) : when(a) - when(b));
  async function todo() {
    const s = await call('todo'), cat = new Map(arr(s.cats).map((c) => [c.id, c.name])), items = [], day = s.day || today();
    const tasks = arr(s.tasks), open = tasks.filter((t) => !t.done), done = tasks.filter((t) => t.done && t.doneAt && dayKey(t.doneAt) === day);
    if (arr(s.daily).length) items.push(head('DAILY'), ...s.daily.map((d) => { const n = streak(arr(d.days), day); return { k: 'chk', id: `d:${d.id}`, x: cut(d.text, 120), ...(n > 1 ? { s: `${n} days in a row` } : {}), on: arr(d.days).includes(day) ? 1 : 0, a: 'tick' }; }));
    open.sort(first);
    const line = (t) => { const s2 = few(26, dueWords(t.due), t.cat && t.cat !== 'general' ? cat.get(t.cat) : ''); return { k: 'chk', id: t.id, x: cut(t.text, 160), ...(s2 ? { s: s2 } : {}), on: t.done ? 1 : 0, a: 'tick', star: t.star ? 1 : 0, ...sec(when(t)), ...alone(t.cat && t.cat !== 'general' ? cat.get(t.cat) : ''), ...(t.done ? { c: 'm' } : when(t) < now() ? { c: 'r' } : t.star ? { c: 'l' } : {}) }; };
    items.push(head('OPEN'), ...(open.length ? open.map(line) : [say('Nothing open.')]));
    const long = open.filter(inFull).length;
    if (long) items.push(row('Read in full', `${long} with more to read`, { id: 'full', ic: 'note', go: 'tasks', arg: '' }));
    if (done.length) items.push(head('DONE TODAY'), ...done.map(line)); // (still here, so a slip can be un-ticked)
    return { items };
  }
  // the open to-dos that are longer than their line, with their note, to read
  async function tasks() {
    const s = await call('todo'), cat = new Map(arr(s.cats).map((c) => [c.id, c.name])), l = arr(s.tasks).filter((t) => !t.done && inFull(t)).sort(first);
    return { items: l.length ? l.flatMap((t) => [head(few(ALONE, dueWords(t.due), cat.get(t.cat)) || 'TO-DO'), say(t.text), ...pieces(t.note)]) : [say('Every open to-do fits on its line.')] };
  }
  function streak(list, day) { // days in a row, ending today, or yesterday when today isn't ticked yet (as on the phone)
    const set = new Set(list), d = new Date(`${day}T12:00:00`); let n = 0;
    if (!set.has(day)) d.setDate(d.getDate() - 1);
    while (set.has(dayKey(d.getTime())) && n < 1000) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  async function cal() {
    const list = await call('cal', 30), items = []; let day = '';
    for (const e of arr(list)) {
      if (e.day !== day) { day = e.day; items.push(head(day <= today() ? 'TODAY' : day === dayKey(now() + 864e5) ? `TOMORROW \u00b7 ${e.word}` : e.word)); }
      const on = !e.allDay && e.at <= now() && e.end > now();
      items.push(row(e.title, few(LINK, e.allDay ? 'All day' : e.time, e.where), { id: vid(e.key), ic: 'cal', go: 'event', arg: vid(e.key), ...sec(e.at), ...(e.end ? { end: Math.floor(e.end / 1000) } : {}), ...(e.allDay ? { all: 1 } : {}), ...alone(e.where), ...(on ? { c: 'l' } : !e.allDay && e.end <= now() ? { c: 'm' } : {}) }));
    }
    return { items: items.length ? items : [say('Nothing in the next 30 days.')] };
  }
  async function event(arg) {
    const e = arr(await call('cal', 31)).find((x) => vid(x.key) === arg);
    if (!e) throw oops('That event is gone.');
    const items = [kv('Day', e.word), kv('Time', e.allDay ? 'All day' : `${e.time} - ${e.till}`)];
    if (e.where) items.push(head('WHERE'), say(e.where));
    if (e.remindAt) items.push(kv('Reminder', `${e.day === dayKey(e.remindAt) ? '' : `${dayWord(dayKey(e.remindAt)).slice(4)}, `}${clock(e.remindAt)}`));
    if (e.repeat) items.push(head('REPEATS'), say(e.repeat));
    if (e.notes) items.push(head('NOTES'), ...pieces(plain(e.notes)));
    return { x: e.title, items };
  }
  async function notes() {
    const r = await call('notes');
    if (r.locked) return { items: [say('NOTES is locked. Open it on the laptop.')] };
    return { items: arr(r.notes).length ? r.notes.map((n) => row(n.title || 'Untitled', few(LINK, dayWord(n.updated), n.section || n.notebook), { id: String(n.id), ic: 'note', go: 'note', arg: String(n.id), ...sec(Date.parse(n.updated || '')) })) : [say('No notes yet.')] };
  }
  async function note(arg) {
    const n = await call('note', arg);
    if (n.locked) return { items: [say('NOTES is locked. Open it on the laptop.')] };
    const p = pieces(plain(n.body));
    return { x: n.title || 'NOTE', items: p.length ? p : [say('This page is empty.')], per: 1 };
  }
  async function grocery() {
    const g = await call('grocery'), list = arr(g && g.items).filter((i) => i && i.n), left = list.filter((i) => !i.on), got = list.filter((i) => i.on);
    if (!list.length) return { items: [say('Nothing on the list.\nIt is made on the phone.')] };
    return { items: [head(`${left.length} TO GET`), ...left.map((i) => row(i.n, '', { ic: 'cart' })), ...(got.length ? [head('IN THE CART'), ...got.map((i) => row(i.n, '', { ic: 'check', c: 'm' }))] : [])] };
  }
  const SCALES = [['energy', 'Energy', 1, 5], ['mood', 'Mood', 1, 5], ['focus', 'Focus', 1, 5], ['sleep_hours', 'Sleep, hours', 0, 14]];
  const filled = (r, id) => (r && r[id] !== undefined && r[id] !== '' && Number.isFinite(+r[id]) ? +r[id] : null);
  async function life() {
    const l = await call('life');
    if (!l.exists) return { items: [say('The LIFE folder is not on this laptop.')] };
    const day = l.today || today(), r = arr(l.rows).find((x) => x.date === day) || {}, tags = String(r.habits || '').split(';');
    return { items: [head(dayWord(day)), ...SCALES.map(([id, x, lo, hi]) => { const v = filled(r, id); return { k: 'num', id, x, v: v === null ? -1 : Math.round(v), lo, hi, a: 'set' }; }), // (-1, under every scale: not filled in)
      ...(arr(l.habits).length ? [head('HABITS'), ...l.habits.map((h) => ({ k: 'chk', id: `h:${h}`, x: h.replace(/-/g, ' '), on: tags.includes(h) ? 1 : 0, a: 'set' }))] : []),
      row('Last 7 days', 'numbers and lines', { id: 'week', ic: 'chart', go: 'lifeweek', arg: '' })] };
  }
  async function lifeweek() { // (the numbers only: what was written with a check-in never leaves the laptop)
    const l = await call('life'), items = [], day = l.today || today(), from = dayKey(Date.parse(`${day}T12:00:00`) - 6 * 864e5);
    const rows = arr(l.rows).filter((r) => r.date >= from && r.date <= day).sort((a, b) => a.date.localeCompare(b.date));
    const all = (id) => rows.map((r) => filled(r, id)).filter((v) => v !== null), mean = (v) => Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10;
    for (const [id, x, , hi] of SCALES) { const v = all(id); if (!v.length) continue; items.push(kv(id === 'sleep_hours' ? 'Sleep' : x, id === 'sleep_hours' ? `${mean(v)} h a night` : `${mean(v)} of ${hi}`)); if (v.length > 2) items.push({ k: 'spark', x: `${x.split(',')[0].toUpperCase()}, DAY BY DAY`, v: v.map((n) => pct(n, hi)) }); }
    const spend = all('spend'), made = all('creative_min'), sum = (v) => v.reduce((a, b) => a + b, 0);
    if (spend.length) items.push(kv('Spent', money(sum(spend)))); if (made.length) items.push(kv('Making things', span(sum(made) * 60)));
    const days2 = rows.slice().reverse().map((r) => [r, few(ALONE, ...SCALES.slice(0, 3).map(([id, x]) => (filled(r, id) === null ? '' : `${x.toLowerCase()} ${filled(r, id)}`))), filled(r, 'sleep_hours')]).filter(([, s, h]) => s || h !== null);
    if (days2.length) items.push(head('DAY BY DAY'), ...days2.map(([r, s, h]) => row(dayWord(r.date) + (h === null ? '' : ` \u00b7 ${h} h`), s)));
    return { items: items.length ? items : [say('No check-ins in the last 7 days.')] };
  }
  // JOBS: what the laptop is busy with for the phone or a button. The name can hold a file's name: only at home. Reasons for a
  // failure stay on the laptop (they can hold folder names).
  const JOB = { running: ['RUNNING', 'l'], waiting: ['WAITING', 'a'], done: ['DONE', 'g'], failed: ['DIDN\'T WORK', 'r'], cancelled: ['STOPPED', 'm'] };
  async function jobs(arg, o) {
    const l = arr((await call('jobs')).jobs), items = [], other = (j) => !Object.hasOwn(JOB, j.state);
    for (const [st, [name, c]] of [...Object.entries(JOB), ['', ['OTHER', 'm']]]) {
      const part = l.filter((j) => (st ? j.state === st : other(j)));
      if (part.length) items.push(head(name), ...part.slice(0, 20).flatMap((j) => { const x = o.trusted && j.title ? j.title : String(j.kind || 'job').toUpperCase();
        return [row(x, ago(j.end || j.at), { ic: 'bolt', c, ...sec(j.end || j.at) }), ...(st === 'running' && num(j.pct) !== null ? [bar('So far', j.pct * 100, `${Math.round(j.pct * 100)}%`, 'l')] : [])]; }));
    }
    return { items: items.length ? items : [say('The laptop has no jobs right now.')] };
  }

  // ---------- music ----------
  const lib = () => keep('library', () => call('library'), 10 * OLD_MS);
  async function music() {
    const l = await lib(), lists = arr(l.playlists).filter((p) => p.kind !== 1 && arr(p.tracks).length), names = new Map(arr(l.playlists).map((p) => [p.id, p.name]));
    return { items: lists.length ? [head('PLAYLISTS'), ...lists.map((p) => row(p.name, few(LINK, `${p.tracks.length} tracks`, names.get(p.parent)), { id: vid(p.id), ic: 'music', go: 'playlist', arg: vid(p.id) }))] : [say('No playlists on this laptop.')] };
  }
  const listOf = async (arg) => { const l = await lib(), p = arr(l.playlists).find((x) => vid(x.id) === arg); if (!p) throw oops('That playlist is gone.'); const by = new Map(arr(l.tracks).map((t) => [t.id, t])); return { p, tracks: arr(p.tracks).map((i) => by.get(i)).filter(Boolean) }; };
  async function playlist(arg) { // (rows, not buttons: a row has two lines for the name and one for the artist)
    const { p, tracks } = await listOf(arg);
    return { x: p.name, items: tracks.length ? tracks.map((t) => row(t.title || 'Untitled', cut(t.artist || '', LINK), { ...(num(+t.bpm) && +t.bpm > 0 ? { n: `${Math.round(+t.bpm)}` + (t.key ? ` ${cut(t.key, 6)}` : '') } : {}), id: `${arg}:${vid(t.id)}`, ic: 'play', a: 'play' })) : [say('No tracks here.')] };
  }

  // ---------- laptop ----------
  const gb = (used, all) => [`${(used / 2 ** 30).toFixed(1)} of ${Math.round(all / 2 ** 30)} GB`, `${Math.round(used / 2 ** 30)} of ${Math.round(all / 2 ** 30)} GB`];
  const deg = (v) => (num(v) === null ? '' : `${Math.round(v)} \u00b0C`);
  async function laptop(arg, o) {
    const n = numbers() || {}, items = [], up = num(n.up);
    if (num(n.cpu) !== null) items.push(bar('CPU', n.cpu, join(`${Math.round(n.cpu)}%`, deg(n.ct)), hot(n.cpu, 70, 90)));
    if (num(n.gpu) !== null) items.push(bar('GPU', n.gpu, join(`${Math.round(n.gpu)}%`, deg(n.gt)), hot(n.gpu, 80, 97)));
    if (num(n.ram) !== null) items.push(bar('MEMORY', n.ram, num(n.ramu) !== null ? `${n.ramu.toFixed(1)} of ${Math.round(n.ramt)} GB` : `${Math.round(n.ram)}%`, hot(n.ram, 80, 92)));
    if (num(n.disk) !== null) items.push(bar('DISK', n.disk, `${Math.round(n.diskf || 0)} GB free`, hot(n.disk, 85, 95)));
    if (num(n.bat) !== null) items.push(bar('BATTERY', n.bat, `${Math.round(n.bat)}%${n.plug ? ', plugged in' : ''}`, n.bat <= 15 ? 'r' : n.bat <= 30 ? 'a' : 'g'));
    if (arr(n.past).length > 4) items.push({ k: 'spark', x: 'CPU, LAST MINUTES', v: n.past.slice(-60) });
    if (num(n.rx) !== null) items.push(kv('In', `${Math.round(n.rx)} KB/s`), kv('Out', `${Math.round(n.tx || 0)} KB/s`));
    if (up !== null) items.push(kv('Up for', span(up)));
    if (o.trusted && has('ops')) { // (program names stay home)
      const r = await call('ops').catch(() => null);
      if (r && arr(r.byCpu).length) items.push(head('BUSIEST PROGRAMS'), ...r.byCpu.slice(0, 6).map((p) => kv(p.name, `${num(p.cpu) ?? 0}%`)));
    }
    return { items: items.length ? items : [say('No numbers from the laptop yet.')] };
  }
  // The fans: what COOLING on the laptop offers, and one speed for both by hand (src/watch-fans.js). Only for a watch that may control (hsw.js).
  const FAN = { auto: 'AUTO', quiet: 'QUIET', balanced: 'BALANCED', aggressive: 'COOL', max: 'MAX' };
  async function fans() {
    const f = await within(Promise.resolve().then(() => air.get()), 8000), items = [], put = (id, x, v, u) => { if (num(v) !== null) items.push({ ...kv(x, `${v} ${u}`), id }); };
    put('cpu', 'CPU fan', f.cpu, 'rpm'); put('gpu', 'GPU fan', f.gpu, 'rpm'); put('ct', 'CPU', f.ct, '\u00b0C'); put('gt', 'GPU', f.gt, '\u00b0C');
    if (!f.ok) return { items: [...items, say(f.online ? 'HYPERSPACE needs admin rights to change the fans. Turn them on in HYPERSPACE on the laptop.' : 'HYPERSPACE\'s helper isn\'t running on the laptop.')] };
    for (const [id, x] of Object.entries(FAN)) items.push({ k: 'btn', id, x, a: 'mode', c: f.mode === id ? 'l' : 'g' });
    return { items: [...items, { k: 'num', id: 'speed', x: 'By hand', v: f.hand, lo: 0, hi: 100, a: 'set' }] };
  }
  async function hw() {
    const h = await call('hardware'), items = [], put = (x, v, u) => { if (num(v)) items.push(kv(x, `${v} ${u}`)); };
    for (const b of arr(h.batteries)) {
      items.push(head('BATTERY'), bar('CHARGE', b.pct || 0, join(`${Math.round(b.pct || 0)}%`, b.charging ? 'charging' : b.plugged ? 'plugged in' : ''), b.pct <= 15 ? 'r' : b.pct <= 30 ? 'a' : 'g'));
      put(b.charging ? 'Charging with' : 'Using', b.watts, 'W');
      const m = b.charging ? b.minutesToFull : b.minutesLeft;
      if (num(m)) items.push(kv(b.charging ? 'Full in' : 'Time left', span(m * 60)));
      if (num(b.remainWh) && num(b.fullWh)) items.push(kv('Holds now', `${b.remainWh} of ${b.fullWh} Wh`));
      if (num(b.health) !== null) items.push(kv('Health', `${Math.round(b.health)}%`, b.health < 60 ? 'a' : 'g'));
      if (num(b.cycles)) items.push(kv('Charge cycles', String(b.cycles)));
      put('Volts', b.volts, 'V');
    }
    const dev = (d) => (!d ? [] : [row(d.name, few(PIC, d.speed, num(d.maxMa) ? `${d.maxMa} mA` : '', arr(d.drives).map((x) => x.letter).join(' ')), { ic: 'hw' }), ...arr(d.hub && d.hub.ports).flatMap((p) => dev(p.device))]);
    if (h.usb) for (const s of arr(h.sockets)) items.push(head(s.label || 'USB'), ...(s.device ? dev(s.device) : [row('Empty', s.kind, { ic: 'hw', c: 'm' })]), ...(num(s.usedMa) && num(s.supplyMa) ? [bar('Power asked', pct(s.usedMa, s.supplyMa), `${s.usedMa} mA`, hot(pct(s.usedMa, s.supplyMa), 80, 100))] : []));
    else if (h.error) items.push(say('The USB sockets could not be read.'));
    if (arr(h.builtin).length) items.push(head('BUILT IN'), ...h.builtin.flatMap(dev));
    return { items: items.length ? items : [say('No battery and no USB sockets found.')] };
  }
  // OPERATIONS: the phone's page of that name (what stands now); DEEP SCAN is the long one
  async function ops(arg, o) {
    const d = await call('ops'), items = [], T = d.temps || {}, f = d.fans || {}, w = d.power || {}, m = d.mem || {}, n = d.net, c = d.cpu || {}, g = d.gpu || {}, put = (id, x, v, u) => { if (num(v) !== null) items.push(tag(kv(x, `${Math.round(v)} ${u}`), id, v)); }, heat = (v) => (num(v) !== null ? { t: Math.round(v) } : {});
    if (T.alarm) items.push({ ...say('TOO HOT: the heat alarm is on.'), id: 'alarm', c: 'r' });
    if (num(c.pct) !== null) items.push({ ...bar('CPU', c.pct, join(`${Math.round(c.pct)}%`, deg(T.cpu)), hot(c.pct, 70, 90)), id: 'cpu', ...heat(T.cpu) });
    if (num(g.pct) !== null) items.push({ ...bar('GPU', g.pct, join(`${Math.round(g.pct)}%`, deg(T.gpu)), hot(g.pct, 80, 97)), id: 'gpu', ...heat(T.gpu) });
    if (num(m.total)) items.push({ ...bar('MEMORY', pct(m.used, m.total), gb(m.used, m.total), hot(pct(m.used, m.total), 80, 92)), id: 'mem' });
    put('cfan', 'CPU fan', f.cpu, 'rpm'); put('gfan', 'GPU fan', f.gpu, 'rpm'); put('cw', 'CPU power', w.cpuW, 'W'); put('gw', 'GPU power', w.gpuW, 'W');
    if (f.preset) items.push(tag(kv('Mode', String(f.preset).toUpperCase()), 'mode')); if (f.mode) items.push(tag(kv('Fan mode', String(f.mode).toUpperCase()), 'fmode'));
    if (n && num(n.rx) !== null) items.push(tag(kv('In', rate(n.rx)), 'rx', n.rx), tag(kv('Out', rate(n.tx || 0)), 'tx', n.tx || 0));
    if (d.battery && num(d.battery.pct) !== null) items.push(tag(kv('Battery', `${Math.round(d.battery.pct)}%${d.battery.charging ? ', charging' : ''}`), 'bat', d.battery.pct));
    if (num(d.uptime) !== null) items.push(tag(kv('Up for', span(d.uptime)), 'up'));
    if (o.trusted && arr(d.byCpu).length) items.push(head('BUSIEST PROGRAMS'), ...d.byCpu.slice(0, 8).map((p, i) => tag(kv(p.name, `${num(p.cpu) ?? 0}%`), `p${i}`, num(p.cpu) ?? 0)));
    if (o.trusted && arr(d.byMem).length) items.push(head('BIGGEST PROGRAMS'), ...d.byMem.slice(0, 8).map((p, i) => tag(kv(p.name, size(p.mem)), `m${i}`, (num(p.mem) ?? 0) / 2 ** 20)));
    return { items: [...(items.length ? items : [say('No numbers from the laptop yet.')]), ...door()] };
  }
  const rate = (b) => (b >= 2 ** 20 ? `${(b / 2 ** 20).toFixed(1)} MB/s` : `${Math.round(b / 1024)} KB/s`);
  async function deep(arg, o) {
    const d = await call('deep');
    if (d.warming) return { items: [say('The laptop is starting its deep scan. It shows here in a moment.')] };
    const items = [], c = d.cpu || {}, g = d.gpu || {}, m = d.mem || {}, cool = d.cool || {}, v = d.verdict, t = (x, n, u, warn, bad) => { if (num(n) !== null) items.push(kv(x, `${Math.round(n)} ${u}`.trim(), warn ? hot(n, warn, bad) : undefined)); };
    const part = (name, f) => { const at = items.length; items.push(head(name)); f(); if (items.length === at + 1) items.pop(); };
    if (cool.alarm) items.push({ ...say('TOO HOT: the heat alarm is on.'), c: 'r' });
    // why it is loud or slow, in the phone's words. The reasons can name programs: only at home
    if (v) part('DIAGNOSIS', () => { if (v.w) items.push(kv('State', v.w)); if (o.trusted) { if (v.say) items.push(say(v.say)); for (const x of arr(v.causes).slice(0, 3)) items.push(...tell(x.t, x.why, { ic: 'info', c: 'a' })); } });
    part('HEAT AND FANS', () => { t('CPU', c.temp, '\u00b0C', 80, 93); t('GPU', g.temp, '\u00b0C', 75, 86); t('CPU fan', cool.cpuFan, 'rpm'); t('GPU fan', cool.gpuFan, 'rpm'); t('CPU power', c.power, 'W'); t('GPU power', g.power, 'W'); });
    part('CPU', () => {
      if (num(c.pct) !== null) items.push(bar('BUSY', c.pct, `${Math.round(c.pct)}%`, hot(c.pct, 70, 90)));
      if (arr(c.cores).length > 1) items.push({ k: 'spark', x: 'CORE BY CORE', v: c.cores.slice(0, 60).map((x) => pct(x, 100)) });
      if (num(c.clock || c.freq)) items.push(kv('Clock', `${((c.clock || c.freq) / 1000).toFixed(2)} GHz`));
      t('Waiting for a core', c.queue, ''); t('Processes', c.procs, ''); t('Threads', c.threads, '');
    });
    part('GPU', () => { if (num(g.util) !== null) items.push(bar('BUSY', g.util, `${Math.round(g.util)}%`, hot(g.util, 80, 97))); t('Clock', g.clock, 'MHz'); if (arr(g.throttle).length) items.push(kv('Held back by', g.throttle.join(', '), 'a')); });
    part('MEMORY', () => {
      if (num(m.total)) items.push(bar('IN USE', pct(m.used, m.total), gb(m.used, m.total), hot(pct(m.used, m.total), 80, 92)));
      if (num(m.commitLimit)) items.push(bar('PROMISED', pct(m.committed, m.commitLimit), `${pct(m.committed, m.commitLimit)}%`, hot(pct(m.committed, m.commitLimit), 80, 92)));
      if (num(m.standby)) items.push(kv('Standby cache', size(m.standby))); if (num(m.compressed)) items.push(kv('Compressed', size(m.compressed)));
      if (num(m.hardFaults) !== null) items.push(kv('Reads for memory', `${m.hardFaults}/s`));
    });
    part('DRIVES', () => {
      for (const x of arr(d.drives)) { items.push(bar(x.name, x.busy || 0, `${Math.round(x.busy || 0)}% busy`, hot(x.busy || 0, 70, 95))); if (num(x.read) || num(x.write)) items.push(kv('Read', rate(x.read || 0)), kv('Write', rate(x.write || 0))); }
      for (const x of arr(d.space)) if (x.size) items.push(bar(x.mount || 'Disk', pct(x.used, x.size), `${size(x.size - x.used)} free`, hot(pct(x.used, x.size), 85, 95)));
    });
    if (o.trusted) for (const [name, list, f] of [['BUSIEST PROGRAMS', d.appsCpu, (a) => `${num(a.cpu) ?? 0}%`], ['MOST MEMORY', d.apps, (a) => size(a.mem)], ['BUSIEST ON THE DISKS', d.io, (a) => rate(a.io || 0)]]) part(name, () => items.push(...arr(list).slice(0, 6).map((a) => kv(a.name, f(a)))));
    return { items: items.length ? items : [say('No numbers from the laptop yet.')] };
  }
  // MAPS: which programs make sound, talk to the network or start with Windows. All of it is program names: only at home
  const HOME_ONLY = 'This page is about your programs. It only shows on your home Wi-Fi.';
  const MAPS = { audio: ['SOUND', 'which ones play', 'vol'], network: ['NETWORK', 'which ones are online', 'wifi'], startup: ['STARTUP', 'starts with Windows', 'power'] };
  async function maps(arg, o) { return { items: o.trusted ? Object.entries(MAPS).map(([id, [x, s, ic]]) => row(x, s, { id, ic, go: 'map', arg: id })) : [say(HOME_ONLY)] }; }
  async function map(arg, o) {
    if (!Object.hasOwn(MAPS, arg)) throw oops('This laptop doesn\'t have that.');
    if (!o.trusted) return { items: [say(HOME_ONLY)] };
    const d = await call('maps', arg), items = [], [x, , ic] = MAPS[arg];
    if (d.err) items.push(say('The sound reader is not running on the laptop.'));
    if (arg === 'audio') for (const r of arr(d.rows)) items.push(row(r.app || 'Windows', few(PIC, r.open ? 'playing' : 'quiet', r.device), { ic, c: r.open ? 'g' : 'm' }));
    if (arg === 'network') for (const a of arr(d.apps)) items.push(...tell(a.app, few(PIC, a.internet ? `${a.internet} internet` : '', a.lan ? `${a.lan} at home` : '', !a.internet && !a.lan ? 'only listening' : ''), { ic, c: a.internet ? 'g' : 'm' }), ...(arr(a.hosts).length ? [say(`Talks to ${a.hosts.join(', ')}`)] : []));
    if (arg === 'startup') for (const i of arr(d.items)) items.push(row(i.name, few(PIC, i.on ? 'on' : 'off', i.who), { ic, c: i.on ? 'g' : 'm' }));
    return { x, items: items.length ? items : [say('Nothing here right now.')] };
  }
  const BTN = { '\u{1F512}': 'lock', '\u263e': 'power', '\u21ea': 'note', '\u25d4': 'hw', '\u2197': 'link', '\u25b6': 'bolt' }; // (the phone's signs, src/phone-buttons.js)
  async function buttons() {
    const b = await call('buttons');
    if (!b.on) return { items: [say('ONE-TAP BUTTONS are off. Switch them on in the laptop\'s settings.')] };
    return { items: arr(b.list).length ? b.list.flatMap((x) => [...(latin1(x.label).length > 19 ? [say(x.label)] : []), { k: 'btn', id: String(x.id), x: cut(x.label, 19), a: 'run', sure: 1, ...(BTN[x.icon] ? { ic: BTN[x.icon] } : {}) }]) : [say('No buttons made yet.')] };
  }
  async function vpn() {
    const v = await call('vpn') || {}, since = num(v.since) || Date.parse(v.since || '');
    return { items: [kv('VPN', v.on ? 'ON' : 'OFF', v.on ? 'g' : 'a'), ...(v.on && v.provider ? [kv('Through', v.provider)] : []), ...(v.on && since ? [kv('On for', span((now() - since) / 1000))] : []), ...(arr(v.apps).length ? [head('OPEN'), ...v.apps.map((a) => row(a, '', { ic: 'vpn' }))] : [])] };
  }

  // ---------- Claude ----------
  const STATE = { waiting: ['WAITING FOR YOU', 'a'], working: ['WORKING', 'l'], done: ['DONE', 'g'], idle: ['RESTING', 'm'], quiet: ['QUIET', 'm'] };
  // the phone's list has no ids: a thread is known by its name (and by its turn, when two have the same one)
  async function threadList() { const n = new Map(); return arr(await call('threads')).map((t) => { const x = t.title || 'A thread', i = n.get(x) || 0; n.set(x, i + 1); return { ...t, title: x, key: vid(i ? `${x}#${i}` : x) }; }); }
  async function threads() {
    const list = await threadList(), items = [];
    for (const [st, [name, c]] of Object.entries(STATE)) {
      const l = list.filter((t) => t.status === st);
      if (l.length) items.push(head(name), ...l.map((t) => row(t.title, few(LINK, t.all ? `${t.done}/${t.all} steps` : '', ago(t.at)) || t.text, { id: t.key, ic: 'claude', go: 'thread', arg: t.key, c, ...sec(t.at), st: { waiting: 'wait', working: 'work', done: 'done' }[st] || 'rest', ...alone(t.text), ...(t.all ? { n: Math.min(t.done, t.all), of: t.all } : {}) })));
    }
    return { items: items.length ? items : [say('No Claude threads right now.')] };
  }
  async function thread(arg) {
    const t = (await threadList()).find((x) => x.key === arg);
    if (!t) throw oops('That thread is gone.');
    const [name, c] = STATE[t.status] || ['QUIET', 'm'];
    return { x: t.title, items: [kv('State', name, c), ...(t.all ? [bar('STEPS', pct(t.done, t.all), `${t.done} of ${t.all}`, t.done >= t.all ? 'g' : 'l')] : []), ...(ago(t.at) ? [kv('Last work', ago(t.at))] : []),
      ...(t.text ? [head(t.status === 'waiting' ? 'IT ASKS' : 'DOING NOW'), say(t.text)] : []), ...(t.status === 'waiting' ? [say('Answer it on the laptop or the phone.')] : [])] };
  }
  const BUSY = { h: 'l', m: 'g', l: 't' };
  async function timeline() {
    const l = (await days()).filter((d) => d && d.d).sort((a, b) => String(b.d).localeCompare(String(a.d)));
    return { items: l.length ? l.map((d) => row(dayWord(d.d), d.word || d.line, { id: d.d, ic: 'time', go: 'day', arg: d.d, ...(BUSY[d.lv] ? { c: BUSY[d.lv] } : { c: 'm' }) })) : [say('No days recorded yet.')] };
  }
  async function day(arg) {
    const d = (await days()).find((x) => x.d === arg);
    if (!d) throw oops('That day is not recorded.');
    const h = arr(d.h).map((x) => +x || 0), top = Math.max(1, ...h), items = [], part = (t, l) => { if (l.length) items.push(head(t), ...l.flat()); };
    if (d.line) items.push(say(d.line));
    if (h.some(Boolean)) items.push({ k: 'spark', x: 'HOUR BY HOUR', v: h.slice(0, 60).map((x) => pct(x, top)) });
    part('WAITING ON YOU', arr(d.wait).map((w) => tell(arr(w)[0], arr(w)[1], { ic: 'bell', c: 'a' })));
    part('SHIPPED', arr(d.ship).map((s) => tell(join(arr(s)[0], arr(s)[1]), arr(s)[3], { ic: 'check', c: s[2] === 'x' ? 'm' : 'g' })));
    part('WHERE THE HOURS WENT', arr(d.tiles).map((t) => tell(arr(t)[0], arr(t)[2])));
    part('FIRSTS', arr(d.firsts).map((x) => say(cut(x, 400))));
    part('LEARNED', arr(d.learn).map((x) => say(cut(x, 400))));
    return { x: dayWord(d.d), items: items.length ? items : [say('Nothing written down for this day.')] };
  }
  async function experts() {
    const e = arr((await reads('experts')).experts);
    return { items: e.length ? e.map((x) => row(x.name || x.project, x.project, { id: vid(x.dir), ic: 'expert', go: 'expert', arg: vid(x.dir) })) : [say('No experts yet.')] };
  }
  async function expert(arg) {
    const e = arr((await reads('experts')).experts).find((x) => vid(x.dir) === arg);
    if (!e) throw oops('That expert is gone.');
    return { x: e.name || e.project, items: [kv('Project', e.project || ''), ...(e.title ? [kv('Who', e.title)] : []), ...pieces(plain(e.body || e.intro || 'Nothing written yet.'))] };
  }
  async function vault() {
    const v = await reads('vault');
    if (v.missing) return { items: [say('The vault is not on this laptop.')] };
    return { items: arr(v.notes).length ? v.notes.map((n) => row(n.title || 'Untitled', few(LINK, num(n.mtime) ? dayWord(dayKey(n.mtime)) : '', n.folder), { id: vid(n.rel), ic: 'vault', go: 'vnote', arg: vid(n.rel), ...sec(n.mtime) })) : [say('The vault is empty.')] };
  }
  async function vnote(arg) {
    const n = arr((await reads('vault')).notes).find((x) => vid(x.rel) === arg);
    if (!n) throw oops('That note is gone.');
    const p = pieces(plain(n.body));
    return { x: n.title || 'NOTE', items: p.length ? p : [say('This note is empty.')], per: 1 };
  }

  // ---------- money and work ----------
  const UP = (v) => (num(v) === null ? undefined : v < 0 ? 'r' : 'g'), sign = (v) => (num(v) === null ? '' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
  const line60 = (v) => { v = arr(v).filter((x) => num(x) !== null); if (v.length > 60) { const all = v; v = Array.from({ length: 60 }, (_, i) => all[Math.round((i * (all.length - 1)) / 59)]); } const lo = Math.min(...v), hi = Math.max(...v); return v.length > 4 && hi > lo ? v.map((x) => pct(x - lo, hi - lo)) : null; };
  async function markets() {
    const m = await keep('markets', () => call('markets')), items = [], mine = arr(m.buys && m.buys.companies);
    for (const g of arr(m.buys && m.buys.report && m.buys.report.groups)) if (num(g.worth) !== null) items.push(...(items.length ? [] : [head('MY BUYS')]), kv(g.cur || 'Total', join(money(g.worth, ''), sign(g.pct)), UP(g.gain)));
    if (mine.length && has('company')) items.push(...(items.length ? [] : [head('MY BUYS')]), ...mine.map((c) => { const g = arr(c.groups)[0] || {}; return row(c.sym, few(LINK, num(g.worth) !== null ? `${money(g.worth, '')} ${g.cur || ''}`.trim() : 'no price', sign(g.pct)), { id: `b:${c.sym}`, ic: 'money', c: UP(g.gain) || 'm', go: 'company', arg: c.sym }); }));
    if (arr(m.quotes).length) items.push(head('WATCHLIST'));
    for (const q of arr(m.quotes)) {
      const s = q.error ? 'no price' : few(LINK, `${num(q.price) ?? '--'} ${q.cur || ''}`.trim(), sign(q.chg)), v = q.error ? null : line60(q.spark);
      items.push(row(q.s, s, { id: `q:${q.s}`, ic: 'chart', c: UP(q.chg) || 'm', ...(has('chart') ? { go: 'ticker', arg: q.s } : {}) }));
      if (v) items.push({ k: 'spark', x: cut(q.name || q.s, ALONE), v, c: UP(q.chg) });
    }
    return { items: items.length ? items : [say('The watchlist is empty.')] };
  }
  async function ticker(arg) {
    const d = await keep(`chart ${arg}`, () => call('chart', arg, '1mo')), m = d.meta || {}, v = line60(d.c), cur = m.cur || '', items = [], put = (x, n, c) => { if (num(n) !== null) items.push(kv(x, `${Math.round(n * 100) / 100} ${cur}`.trim(), c)); };
    if (m.name) items.push(say(m.name));
    put('Price', m.price, UP(m.chg)); if (num(m.chg) !== null) items.push(kv('Change', sign(m.chg), UP(m.chg)));
    if (v) items.push({ k: 'spark', x: { '1mo': 'LAST MONTH', '1y': 'LAST YEAR', '1d': 'TODAY' }[d.range] || 'PRICE', v, c: UP(m.chg) });
    put('Highest today', m.dayHigh); put('Lowest today', m.dayLow); put('Highest in a year', m.high52); put('Lowest in a year', m.low52);
    return { x: arg, items: items.length ? items : [say('No price for this one right now.')] };
  }
  async function company(arg) {
    const r = await keep(`company ${arg}`, () => call('company', arg)), items = [];
    for (const g of arr(r.groups)) {
      const m = (v) => `${money(v, '')} ${g.cur || ''}`.trim();
      if (num(g.worth) !== null) items.push(kv('Worth now', m(g.worth))); if (num(g.paid) !== null) items.push(kv('Paid', m(g.paid))); if (num(g.gain) !== null) items.push(kv('Up or down', m(g.gain), UP(g.gain)));
      if (num(g.pct) !== null) items.push(kv('In percent', sign(g.pct), UP(g.gain))); if (num(g.shares) !== null) items.push(kv('Shares', String(Math.round(g.shares * 1e4) / 1e4)));
      if (num(g.buyPrice) !== null) items.push(kv('Bought at', m(g.buyPrice))); if (num(g.nowPrice) !== null) items.push(kv('Price now', m(g.nowPrice)));
    }
    if (arr(r.rows).length) items.push(head('PURCHASES'), ...r.rows.slice(0, 40).map((x) => row(dayWord(x.date) ? `${dayWord(x.date).slice(4)}, ${x.date.slice(0, 4)}` : 'No date', few(PIC, num(x.cost) !== null ? `${money(x.cost, '')} paid` : '', sign(x.pct)), { ic: 'money', c: UP(x.gain) || 'm' })));
    return { x: arg, items: items.length ? items : [say('Nothing bought here.')] };
  }
  const whole = (v) => money(num(v) === null ? null : Math.round(v)), spendKey = (x) => vid(x.id || JSON.stringify([x.date, x.amount, x.kind, x.note]));
  async function budget() {
    const b = await call('budget'), items = [];
    if (num(b.limit)) items.push(bar('THIS MONTH', pct(b.spent, b.limit), [`${whole(b.spent)} of ${whole(b.limit)}`, `${pct(b.spent, b.limit)}%`], hot(pct(b.spent, b.limit), 80, 100)));
    items.push(kv('Left', money(b.left), b.left < 0 ? 'r' : 'g'), kv('Spent', money(b.spent)), kv('Still coming', money(b.coming)), kv('Spent today', money(b.todayMisc)), kv('Past 7 days', money(b.weekMisc)));
    items.push(row('The whole plan', 'categories, wishes, year', { id: 'plan', ic: 'chart', go: 'plan', arg: '' }));
    if (arr(b.soon).length) items.push(head('COMING UP'), ...b.soon.slice(0, 20).map((x) => row(x.name, join(money(x.price), dayWord(x.date)), { ic: 'money' })));
    if (arr(b.recent).length) items.push(head('LAST SPENDING'), ...b.recent.map((x) => row(join(x.kind, x.sub) || 'Spending', join(money(x.amount), dayWord(x.date)), { ic: 'money', c: 'm', ...(x.note ? { go: 'spend', arg: spendKey(x) } : {}) })));
    return { items };
  }
  async function spend(arg) {
    const x = arr((await call('budget')).recent).find((r) => spendKey(r) === arg);
    if (!x) throw oops('That is not in the last spending any more.');
    return { x: x.kind || 'SPENDING', items: [kv('Amount', money(x.amount)), kv('Day', dayWord(x.date)), ...(x.sub ? [kv('What', x.sub)] : []), ...(x.note ? [say(x.note)] : [])] };
  }
  async function plan() {
    const b = await call('budget'), items = [], y = b.year || {}, put = (l, x, v) => { if (num(v) !== null) l.push(kv(x, money(v))); }, part = (t, l) => { if (l.length) items.push(head(t), ...l); };
    const month = []; put(month, 'Bills', b.bills); put(month, 'Wants', b.wants); put(month, 'Logged', b.logged); part('THIS MONTH', month);
    part('BY CATEGORY', arr(b.monthCats).filter((c) => num(c.cap) || c.used).map((c) => (num(c.cap) ? bar(c.name, pct(c.used, c.cap), [`${whole(c.used)} of ${whole(c.cap)}`, whole(c.used)], hot(pct(c.used, c.cap), 80, 101)) : kv(c.name, money(c.used)))));
    part('STILL TO PAY', arr(b.upcoming).slice(0, 25).map((x) => row(x.name, few(PIC, money(x.price), dayWord(x.date)), { ic: 'money', c: 'a' })));
    part('PAID', arr(b.paid).slice(0, 25).map((x) => row(x.name, few(PIC, money(x.price), dayWord(x.date)), { ic: 'check', c: 'm' })));
    part('WISH LIST', arr(b.wishes).map((w) => row(w.name, few(PIC, money(w.price), w.wait ? `after ${dayWord(w.wait).slice(4)}` : w.fits ? 'fits this month' : 'not this month'), { ic: 'star', c: w.fits && !w.wait ? 'g' : 'm' })));
    part('AREAS', arr(b.areas).map((a) => (num(a.planned) ? bar(a.name, pct(a.spent, a.planned), [`${whole(a.spent)} of ${whole(a.planned)}`, whole(a.spent)], hot(pct(a.spent, a.planned), 80, 101)) : kv(a.name, money(a.spent)))));
    const year = []; put(year, 'Year in all', b.yearTotal); put(year, 'A month', y.perMonth); put(year, 'Months, all year', y.monthlyYear); put(year, 'Wish list', y.wishTotal); put(year, 'Wishes bought', y.wishSpent); part('THE YEAR', year);
    return { items: items.length ? items : [say('Nothing planned yet.')] };
  }
  const gigDay = (d) => (d ? dayWord(d) || String(d) : ''), dealKey = (stage, d) => vid(`${stage}|${d.name}|${d.date}`), todoKey = (t) => vid(`today|${t.kind}|${t.title}`);
  async function gig() {
    const g = await call('gig'), items = [];
    if (arr(g.today).length) items.push(head('TODAY'), ...g.today.map((t) => row(t.title, t.why, { ic: 'gig', c: t.quiet ? 'm' : 'l', go: 'deal', arg: todoKey(t) })));
    for (const k of arr(g.order)) { const l = arr((g.stages || {})[k]); if (l.length) items.push(head(String(k).toUpperCase()), ...l.map((d) => row(d.name, few(LINK, gigDay(d.date), d.owed ? `${money(d.owed)} owed` : num(d.fee) !== null ? money(d.fee) : '', d.venue), { ic: 'gig', go: 'deal', arg: dealKey(k, d) }))); }
    return { items: items.length ? items : [say('Nothing on the desk today.')] };
  }
  async function deal(arg) {
    const g = await call('gig'), t = arr(g.today).find((x) => todoKey(x) === arg);
    if (t) return { x: 'TODAY', items: [say(t.title), ...(t.why ? [head('WHY'), say(t.why)] : [])] };
    for (const k of arr(g.order)) for (const d of arr((g.stages || {})[k])) if (dealKey(k, d) === arg) {
      return { x: d.name, items: [kv('Stage', String(k).toUpperCase()), ...(d.date ? [kv('Day', gigDay(d.date))] : []), ...(d.venue ? [kv('Where', d.venue)] : []), ...(num(d.fee) !== null ? [kv('Fee', money(d.fee))] : []), ...(d.owed ? [kv('Still owed', money(d.owed), 'a')] : []), ...(num(d.days) !== null ? [kv('In this stage', `${Math.round(d.days)} days`)] : [])] };
    }
    throw oops('That is not on the desk any more.');
  }
  // how many days from one day to another, by the calendar (a day of 23 or 25 hours is a day)
  const between = (a, b) => { const [x, y] = [a, b].map((k) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(k || ''); return m ? Date.UTC(+m[1], m[2] - 1, +m[3]) : NaN; }); return Number.isFinite(y - x) ? Math.round((y - x) / 864e5) : null; };
  const inDays = (n) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : n === -1 ? 'yesterday' : n > 0 ? `in ${n} days` : `${-n} days ago`);
  function campWhen(e) { // before: v = days to go; during: n of; after: v = days ago, below 0
    const to = between(today(), e.start), len = Math.max(0, between(e.start, e.end) || 0); if (to === null) return [];
    return [to > 0 ? tag(kv('Starts', inDays(to)), 'when', to) : -to <= len ? tag(kv('Now', `day ${1 - to} of ${len + 1}`, 'l'), 'when', 0, { n: 1 - to, of: len + 1 }) : tag(kv('Ended', inDays(to + len), 'm'), 'when', to + len)];
  }
  async function camp(arg) {
    const c = await call('camp', arg), e = c.event, t = c.tally || {}, items = [];
    if (!e) return nothing('NO CAMP YET', 'On the laptop, open CAMP, press NEW CAMP, give it a name and press CREATE CAMP.');
    const part = (it, id, n, of) => ({ ...it, id, n: num(n) || 0, of: num(of) || 0 });
    items.push(...campWhen(e)); if (e.festival) items.push(tag(kv('At', e.festival), 'at'));
    items.push(tag(kv('From', dayWord(e.start)), 'from'), tag(kv('To', dayWord(e.end)), 'to'), tag(kv('People', String(t.people || 0)), 'people', num(t.people) || 0), part(bar('CHECKED IN', pct(t.checkedIn, t.orders), `${t.checkedIn || 0} of ${t.orders || 0}`, 'g'), 'in', t.checkedIn, t.orders));
    for (const [id, x, v, col] of [['way', 'On the way', t.waiting, 't'], ['left', 'Left again', t.checkedOut], ['spot', 'Need a spot', t.needsSpot, 'a'], ['urgent', 'Urgent requests', t.urgentOpen, 'r'], ['beds', 'Beds', t.beds]]) if (v) items.push(tag(kv(x, String(v), col), id, v));
    if (t.buildable) items.push(part(bar('BUILT', pct(t.built, t.buildable), `${t.built || 0} of ${t.buildable}`, 'g'), 'built', t.built, t.buildable));
    items.push(...door()); // (here and not at the end: a camp with many people is more than one part long)
    if (arr(c.flags).length) items.push(head('LOOK AT THIS'), ...c.flags.map((f) => say(f.text)));
    const open = arr(c.requests).filter((r) => r.open);
    if (open.length) items.push(head('REQUESTS'), ...open.flatMap((r) => tell(r.text || r.kind, few(PIC, r.who, r.spot), { ic: 'camp', c: r.urgent ? 'r' : 'a' })));
    if (arr(c.load).length) items.push(head('LOAD LIST'), ...c.load.map((l, i) => part(bar(l.label, pct(l.packed, l.need), `${l.packed} of ${l.need}`, l.packed >= l.need ? 'g' : 'a'), `l${i}`, l.packed, l.need)));
    const ST = { in: ['here', 'g'], out: ['left', 'm'], wait: ['on the way', 't'], x: ['cancelled', 'm'] };
    if (arr(c.campers).length) items.push(head('CAMPERS'), ...c.campers.map((p) => row(p.n || 'Camper', few(PIC, (ST[p.st] || [''])[0], p.spot, p.party > 1 ? `${p.party} people` : '', p.pkg), { ic: 'camp', c: (ST[p.st] || [])[1] })));
    const more = arr(c.events).filter((x) => x.id !== c.sel);
    if (more.length) items.push(head('OTHER CAMPS'), ...more.map((x) => row(x.name || 'Camp', few(LINK, dayWord(x.start), x.festival), { id: x.id, ic: 'camp', go: 'camp', arg: x.id })));
    return { x: e.name || 'CAMP', items };
  }
  // WHITEBOARD: a board is a drawing (above) and, below it, its words from the top down
  async function whiteboard() {
    const b = arr((await call('board')).boards);
    if (!b.length) return nothing('NO BOARDS YET', 'On the laptop, open WHITEBOARD, double-click the board and type.');
    return { items: [...b.map((x) => row(x.name || 'Board', few(LINK, `${x.n} thing${x.n === 1 ? '' : 's'}`, num(x.at) ? dayWord(dayKey(x.at)) : ''), { id: x.id, ic: 'note', go: 'board', arg: x.id, ...sec(x.at) })), ...door()] };
  }
  // (the phone's side gives the same board object until there is a new copy, so its drawing is worked out once, also for the later parts)
  const drawn = new WeakMap();
  const pictureOf = (b) => { let p = drawn.get(b); if (!p) { p = { draw: null, l: [] }; try { p.l = things(b); p.draw = drawing(b, p.l); } catch {} drawn.set(b, p); } return p; };
  async function board(arg) {
    const b = (await call('board', arg)).board;
    if (!b) throw oops('That board is gone.');
    const l = arr(b.items).filter((i) => i && i.text && String(i.text).trim() && i.type !== 'image').map((i) => ({ y: num(i.y) ?? num(i.y1) ?? 0, x: num(i.x) ?? num(i.x1) ?? 0, t: i.text, tag: i.tag, h: i.type === 'frame' })).sort((a, c) => a.y - c.y || a.x - c.x);
    const p = pictureOf(b), first = p.draw ? [p.draw] : [], x = b.name || 'BOARD';
    if (!l.length && blank(p.l)) return { x, ...nothing(p.l.length > 1 ? 'ONLY EMPTY BOXES' : p.l.length ? 'ONE EMPTY BOX' : 'EMPTY BOARD', `On the laptop, open WHITEBOARD, double-click ${p.l.length > 1 ? 'a box' : p.l.length ? 'the box' : 'the board'} and type.`, first) };
    return { x, first, items: [...door(), ...(l.length ? l.flatMap((i) => (i.h ? [head(i.t)] : [say(i.tag ? `${i.t}\n(${i.tag})` : i.t)])) : [say('Only drawings on this board. Look at it on the laptop.')])] };
  }
  // GUITAR. A chord is written as its six strings from the thickest to the thinnest: x = don't play, 0 = open, else the fret
  const frets = (g, name) => { const s = arr((g.chords || {})[name])[0]; return s ? arr(s.f).map((n) => (n < 0 ? 'x' : n)).join(' ') : ''; };
  async function guitar() {
    const g = await call('guitar'), items = []; let stage = null;
    if (arr(g.roots).length) items.push(row('Chords', 'fingers and tunings', { id: 'chords', ic: 'guitar', go: 'chords', arg: '' }));
    for (const l of arr(g.lessons)) { if (l.stage !== stage) { stage = l.stage; items.push(head(arr(g.stages)[stage - 1] || arr(g.stages)[stage] || 'LESSONS')); } items.push(row(l.title, few(LINK, `${l.mins} min`, arr(l.chords).join(' ')), { id: l.id, ic: 'guitar', go: 'lesson', arg: l.id })); }
    if (arr(g.songs).length) items.push(head('SONGS'), ...g.songs.map((s) => row(s.title, few(LINK, s.artist, s.key && `key ${s.key}`), { id: s.id, ic: 'music', go: 'song', arg: s.id })));
    return { items: items.length ? items : [say('No lessons on this laptop.')] };
  }
  async function chords(arg) {
    const g = await call('guitar');
    if (!arg) return { items: [say('Six strings, thickest first.\nx = leave it out\n0 = open, else the fret'), ...arr(g.roots).map((r) => row(r, 'every kind', { id: r, ic: 'guitar', go: 'chords', arg: r })), ...(arr(g.tunings).length ? [head('TUNINGS'), ...g.tunings.map((t) => kv(t.name, arr(t.notes).join(' ')))] : [])] };
    if (!arr(g.roots).includes(arg)) throw oops('That chord is gone.');
    return { x: `${arg} CHORDS`, items: arr(g.types).flatMap((t) => { const f = frets(g, arg + t.suf); return f ? [kv(`${arg}${t.suf} ${String(t.label).toLowerCase()}`, f)] : []; }) };
  }
  async function lesson(arg) {
    const g = await call('guitar'), l = arr(g.lessons).find((x) => x.id === arg);
    if (!l) throw oops('That lesson is gone.');
    return { x: l.title, items: [kv('Takes', `${l.mins} min`), ...(l.why ? [say(l.why)] : []), ...(arr(l.chords).length ? [head('CHORDS'), ...l.chords.map((c) => kv(c, frets(g, c) || '-'))] : []), head('STEPS'), ...arr(l.steps).map((s, i) => say(`${i + 1}. ${s}`))] };
  }
  async function song(arg) {
    const s = arr((await call('guitar')).songs).find((x) => x.id === arg);
    if (!s) throw oops('That song is gone.');
    const line = (l) => { if (l.k === 'c') { let t = ''; for (const c of arr(l.ch)) t = t.padEnd(c.c) + (t.length > c.c && t ? ' ' : '') + c.n; return l.ly ? `${t}\n${l.ly}` : t; } return l.k === 's' ? `[${l.t}]` : l.k === 't' ? l.t : ''; };
    return { x: s.title, items: [...(s.artist ? [kv('By', s.artist)] : []), kv('Key', join(s.key, s.bpm ? `${s.bpm} bpm` : '')), ...pieces(arr(s.lines).map(line).join('\n'))] };
  }

  // id -> [name, icon, group, the phone call it needs, every how many seconds it is looked at again while it is open, how]
  // Names and order are the phone's (HOME there). The groups are the ones the watch knows: the phone's MONEY and WORK are MORE.
  // (no group: opened from another page only, not in the list)
  const PAGES = {
    notes: ['NOTES', 'note', 'EVERYDAY', 'notes', 30, notes], cal: ['CALENDAR', 'cal', 'EVERYDAY', 'cal', 30, cal], todo: ['TO-DO', 'todo', 'EVERYDAY', 'todo', 10, todo],
    grocery: ['SHOP', 'cart', 'EVERYDAY', 'grocery', 20, grocery], life: ['LIFE', 'heart', 'EVERYDAY', 'life', 30, life], jobs: ['JOBS', 'timer', 'EVERYDAY', 'jobs', 5, jobs],
    music: ['MUSIC', 'music', 'MUSIC', 'library', 600, music], guitar: ['GUITAR', 'guitar', 'MUSIC', 'guitar', 3600, guitar],
    laptop: ['LAPTOP', 'laptop', 'LAPTOP', '', 10, laptop], deep: ['DEEP SCAN', 'find', 'LAPTOP', 'deep', 10, deep], ops: ['OPERATIONS', 'ops', 'LAPTOP', 'ops', 3, ops], hw: ['HARDWARE', 'hw', 'LAPTOP', 'hardware', 15, hw],
    fans: ['FANS', 'ops', 'LAPTOP', ':fans', 2, fans],
    maps: ['MAPS', 'spec', 'LAPTOP', 'maps', 600, maps], buttons: ['BUTTONS', 'bolt', 'LAPTOP', 'buttons', 60, buttons], vpn: ['VPN', 'vpn', 'LAPTOP', 'vpn', 10, vpn],
    budget: ['BUDGET', 'money', 'MORE', 'budget', 60, budget], markets: ['MARKETS', 'chart', 'MORE', 'markets', 60, markets],
    gig: ['GIG DESK', 'gig', 'MORE', 'gig', 60, gig], camp: ['CAMP', 'camp', 'MORE', 'camp', 60, camp], whiteboard: ['WHITEBOARD', 'note', 'MORE', 'board', 60, whiteboard],
    timeline: ['TIMELINE', 'time', 'CLAUDE', 'timeline', 300, timeline], threads: ['THREADS', 'claude', 'CLAUDE', 'threads', 10, threads], vault: ['VAULT', 'vault', 'CLAUDE', 'vault', 300, vault], experts: ['EXPERTS', 'expert', 'CLAUDE', 'experts', 300, experts],
    note: ['NOTE', 'note', '', 'note', 30, note], event: ['EVENT', 'cal', '', 'cal', 30, event], tasks: ['IN FULL', 'todo', '', 'todo', 30, tasks], lifeweek: ['7 DAYS', 'heart', '', 'life', 60, lifeweek], playlist: ['PLAYLIST', 'music', '', 'library', 600, playlist],
    thread: ['THREAD', 'claude', '', 'threads', 10, thread], day: ['DAY', 'time', '', 'timeline', 300, day], expert: ['EXPERT', 'expert', '', 'experts', 300, expert], vnote: ['NOTE', 'vault', '', 'vault', 300, vnote],
    // (map: the network view lists every connection and program on the laptop, so it isn't asked for again while somebody reads it)
    map: ['MAP', 'spec', '', 'maps', 300, map], ticker: ['PRICE', 'chart', '', 'chart', 120, ticker], company: ['MY BUYS', 'money', '', 'company', 120, company], spend: ['SPENDING', 'money', '', 'budget', 60, spend], plan: ['PLAN', 'money', '', 'budget', 60, plan],
    deal: ['GIG', 'gig', '', 'gig', 60, deal], board: ['BOARD', 'note', '', 'board', 60, board], lesson: ['LESSON', 'guitar', '', 'guitar', 3600, lesson], song: ['SONG', 'music', '', 'guitar', 3600, song], chords: ['CHORDS', 'guitar', '', 'guitar', 3600, chords],
  };
  const page = (id) => (Object.hasOwn(PAGES, id) && (!PAGES[id][3] || (PAGES[id][3] === ':fans' ? !!air : has(PAGES[id][3]))) ? PAGES[id] : null);
  async function list() {
    const noLife = has('life') && !(await keep('life?', async () => !!(await call('life')).exists, 10 * OLD_MS).catch(() => true)); // (the call is always there, the folder isn't)
    return Object.keys(PAGES).filter((id) => PAGES[id][2] && page(id) && !(id === 'life' && noLife)).map((id) => ({ id, x: PAGES[id][0], ic: PAGES[id][1], g: PAGES[id][2] }));
  }
  const every = (id) => (page(id) ? page(id)[4] * 1000 : 60e3);

  // The last good copy of the pages that can be slow, in memory only, for a watch that is waiting (hsw.js fresh). Home and
  // away are kept apart (program names), notes are never kept (their vault can be locked), and the switch going off empties it.
  const KEEP = new Set(['laptop', 'ops', 'deep', 'hw', 'map', 'threads', 'timeline', 'experts', 'vault', 'gig', 'markets', 'ticker', 'company', 'music']);
  // read ahead: the slow ones people open most. Not EXPERTS and VAULT: that call reads and sorts the whole vault in HYPERSPACE's own
  // main thread, so it only happens when somebody asks for it
  const SLOW = ['laptop', 'threads', 'timeline'];
  const copies = new Map(), flying = new Map(); let era = 0;
  const nameOf = (id, arg, off, o) => JSON.stringify([id, arg, off, !!o.trusted]);
  const last = (id, arg = '', off = 0, o = {}) => (copies.get(nameOf(id, arg, off, o)) || {}).page || null;
  async function build(id, arg = '', off = 0, o = {}) {
    const name = nameOf(id, arg, off, o), was = era;
    if (flying.has(name)) return flying.get(name); // the warm-up is at this very page: wait for that one
    const p = await make(id, arg, off, o);
    if (KEEP.has(id) && !p.err && was === era) { copies.delete(name); copies.set(name, { page: p, at: now() }); if (copies.size > 30) copies.delete(copies.keys().next().value); }
    return p;
  }
  // read a slow page ahead of time, unless there is a copy of the last 10 minutes
  async function warm(id, o = {}) {
    const name = nameOf(id, '', 0, o), have = copies.get(name);
    if (!page(id) || flying.has(name) || (have && now() - have.at < 10 * OLD_MS)) return;
    const p = build(id, '', 0, o); flying.set(name, p);
    try { await p; } finally { if (flying.get(name) === p) flying.delete(name); }
  }
  async function make(id, arg, off, o) {
    const p = page(id), out = { t: 'page', id: String(id).slice(0, 16), arg, off, rev: '', x: p ? p[0] : '', items: [], more: 0, err: '' };
    if (!p) return { ...out, err: 'This laptop doesn\'t have that.' };
    let r;
    try { r = await p[5](arg, o); } catch (e) { return { ...out, err: why(e) }; }
    // (r.first = what must stand before everything else, also before a long name: the drawing)
    const full = latin1(r.x || p[0]), title = short(full), all = [...arr(r.first), ...(title === full ? [] : [full.length <= ALONE ? head(full) : say(full)]), ...arr(r.items)];
    const per = Math.min(MAX_ITEMS, r.per ? r.per + (title !== full && !off ? 1 : 0) : MAX_ITEMS);
    if (r.empty && !off) out.empty = fold(r.empty);
    let n = off, bytes = out.empty ? Buffer.byteLength(JSON.stringify(out.empty)) + 10 : 0;
    for (; n < all.length && n - off < per; n++) {
      const it = fold(all[n]), b = Buffer.byteLength(JSON.stringify(it)) + 1;
      if (out.items.length && bytes + b > MAX_BYTES - 400) break; // (400: the page's own name, arg and so on)
      bytes += b; out.items.push(it);
    }
    out.x = title; out.more = n < all.length ? n : 0;
    out.rev = hash([out.x, out.items, out.more, ...(out.empty ? [out.empty] : [])]).slice(0, 8);
    return out;
  }

  // ---------- taps ----------
  async function act(p, a, id, v, o = {}) {
    if (!page(p)) throw oops('This laptop doesn\'t have that.');
    id = String(id ?? '').slice(0, 64); const on = !!+v;
    if (p === 'todo') {
      if (a === 'add') { const t = cut(v, 300); if (!t) throw oops('Nothing to add.'); await call('todoAdd', t); return 'Added'; }
      const s = await call('todo'), daily = id.startsWith('d:') ? id.slice(2) : '';
      if (daily ? !arr(s.daily).some((d) => d.id === daily) : !arr(s.tasks).some((t) => t.id === id)) throw oops('That item is gone.');
      if (a === 'tick') { await (daily ? call('dailyTick', daily, on, s.day || today()) : call('todoTick', id, on)); return on ? 'Done' : 'Open again'; }
      if (a === 'star' && !daily) { await call('todoStar', id, on); return on ? 'Starred' : 'Star off'; }
    }
    if (a === 'show' && id === 'show' && Object.hasOwn(SHOWS, p) && typeof show === 'function') {
      const r = await within(Promise.resolve().then(() => show(SHOWS[p], o)), 8000);
      if (r === false || (r && r.ok !== undefined && !r.ok)) throw oops(cut((r && r.m) || 'The laptop could not open it.', 60));
      return 'Open on the laptop';
    }
    if (p === 'fans') {
      if (a === 'mode' && Object.hasOwn(FAN, id)) { await air.mode(id); return `Fans: ${FAN[id]}`; }
      if (a === 'set' && id === 'speed') { await air.hand(v); return `Fans: ${v}%`; }
    }
    if (p === 'life' && a === 'set') {
      const l = await call('life'), day2 = l.today || today();
      if (id.startsWith('h:')) {
        const h = id.slice(2); if (!arr(l.habits).includes(h)) throw oops('That habit is gone.');
        const r = arr(l.rows).find((x) => x.date === day2) || {}, had = String(r.habits || '').split(';').filter((x) => x && x !== h);
        await call('lifeSet', day2, 'habits', on ? [...had, h] : had); return 'Saved';
      }
      const f = SCALES.find((x) => x[0] === id); if (!f || !Number.isInteger(v) || v < f[2] || v > f[3]) throw oops('That value doesn\'t fit.');
      await call('lifeSet', day2, id, v); return 'Saved';
    }
    if (p === 'buttons' && a === 'run') { // (the id is the button's own, made with it and kept; the list may have changed since the watch drew it)
      const b = await call('buttons'); if (!b.on || !arr(b.list).some((x) => String(x.id) === id)) throw oops('That button is gone.');
      await call('buttonRun', id); return 'Started';
    }
    if (p === 'playlist' && a === 'play') {
      const [l, t] = id.split(':'), { tracks } = await listOf(l), hit = tracks.find((x) => vid(x.id) === t);
      if (!hit) throw oops('That track is gone.');
      await call('playTrack', hit.id, tracks.map((x) => x.id)); return cut(`Playing ${hit.title}`, 60);
    }
    throw oops('This laptop doesn\'t know that.');
  }

  // ---------- the watch face and alerts ----------
  // One part at a time (hsw.js asks for one every 10 s, and for all three when a watch connects), each at most one call.
  // The first look at a thing is quiet; after that a change since the LAST look counts, also when the watch was away.
  const seen = { threads: null, told: new Map() }, face = {};
  // An alert's id is never used again, also not after HYPERSPACE was closed and opened: the watch skips an id it knows. It is the
  // second this start happened (6 or 7 signs) and a count: at most 15 signs, the part of this start within the first 12.
  // at = when it is about, in UTC seconds; go and arg = the page that shows it (as in a row)
  const START = Math.floor(now() / 1000).toString(36); let alertNo = 0;
  const alert = (x, s, src, more) => ({ t: 'alert', id: `${START}-${(++alertNo).toString(36)}`, x: cut(x, 60), s: cut(s, 240), src, buzz: 1, ...sec(now()), ...more });
  const due = (key, at) => { const n = now(); if (!at || at > n || at < n - 30 * 60e3 || seen.told.has(key)) return false; seen.told.set(key, at); for (const [k, t] of seen.told) if (t < n - 2 * 864e5) seen.told.delete(k); return true; };
  const LOOK = {
    async threads() {
      const l = await threadList(), out = [], st = new Map();
      for (const t of l) if (!st.has(t.title) || t.status === 'waiting') st.set(t.title, t); // (two with one name: the one that waits counts)
      if (seen.threads) for (const [name, t] of st) {
        const was = seen.threads.get(name);
        if (was === undefined || was === t.status) continue;
        if (t.status === 'waiting') out.push(alert('Claude is waiting', join(name, t.text), 'claude', { go: 'thread', arg: t.key, kind: 'wait', th: cut(t.title, 120) }));
        else if (t.status === 'done' && was !== 'idle' && was !== 'quiet') out.push(alert('Claude is finished', name, 'claude', { go: 'thread', arg: t.key, kind: 'done', th: cut(t.title, 120) }));
      }
      seen.threads = new Map([...st].map(([k, t]) => [k, t.status]));
      const n = (s) => l.filter((t) => t.status === s).length;
      face.claude = { work: n('working'), wait: n('waiting') };
      return out;
    },
    async todo() {
      const s = await call('todo'), open = arr(s.tasks).filter((t) => !t.done), d = arr(s.daily);
      face.todo = { open: open.length, daily: d.filter((x) => arr(x.days).includes(s.day)).length, dailyN: d.length };
      return open.filter((t) => due(`t|${t.id}|${t.due}`, Date.parse(t.due || ''))).map((t) => alert('To-do', t.text, 'todo', { ...sec(Date.parse(t.due)), go: 'todo', arg: '' }));
    },
    async cal() {
      const l = arr(await call('cal', 7)), next = l.find((e) => !e.allDay && e.at > now());
      if (next) face.next = { x: cut(next.title, 60), s: `${next.day === today() ? '' : `${next.word.split(' ')[0]} `}${next.time}`, at: Math.floor(next.at / 1000) }; else delete face.next;
      return l.filter((e) => due(`c|${e.key}|${e.remindAt}`, e.remindAt)).map((e) => alert(e.title, join(e.allDay ? 'All day' : e.time, e.where), 'cal', { ...sec(e.at), go: 'event', arg: vid(e.key) }));
    },
  };
  const parts = () => Object.keys(LOOK).filter(has);
  const look = (part) => (LOOK[part] && has(part) ? LOOK[part]() : Promise.resolve([]));
  return { list, every, build, last, warm, slow: () => SLOW.filter(page), act, parts, look, glance: () => ({ t: 'glance', ...face }), alert, forget, has: (id) => !!page(id) };
}
module.exports = { createPages, drawing, thin, fold, latin1, plain, pieces, why, oops, MAX_BYTES };
