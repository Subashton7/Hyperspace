// WATCH module: answering Claude with one touch (contract, answering Claude). What waits comes from ctx.shared.claudeAsks (personal/threads: bridge.js is
// the only one who can tell Claude something); hsw.js makes this and asks it. Plain Node, no Electron. In memory only, nothing logged.
//   form(item)         one request as the watch gets it: the exact text of a permission, a question with its options, or a note ("on the laptop")
//   open(s)  a watch with its own key is here        act(s, a, id)  a touch on it        after(s)  its hi or an answer was just sent
// Who may is asked anew for every message and every touch (may(s): K2 and the switch). A touch can only name a request this very connection was
// told of, once, by its id; an answer to a question comes as option numbers, never as words.
'use strict';
const crypto = require('crypto');
const { latin1 } = require('./pages.js');

const PIECE = 1400, MOST = 20000, READ = 200e3, Q_BYTES = 12000;
const ANSWERS = 30, WRONG = 8, PIECES = 240; // a minute, per watch
const LAPTOP = 'Answer it on the laptop';
const WHY = { answered: 'Answered on the laptop', late: 'Too late', off: 'Switched off on the laptop', ended: 'No longer waiting' };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// ---------- texts ----------
// The exact text of a command or a file: what the watch can't draw, or what hides something, is written out. Nothing is left out or made nicer
const code = (c) => `<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}>`;
const exact = (s) => String(s).replace(/[^\n\x20-\x7e\u00a1-\u00ac\u00ae-\u00ff]/gu, code);
// The words of a question: quotes, dashes and accents as everywhere, little pictures fall away, everything else that can't be drawn is written out
const EMOJI = /(?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:[\ufe0f\u200d\u20e3\u{1F3FB}-\u{1F3FF}]|\p{Extended_Pictographic}|\p{Regional_Indicator})*/gu;
const words = (s, lines) => {
  s = String(s).replace(EMOJI, (e) => latin1(e)).replace(/[^\n\x20-\x7e\u00a1-\u00ac\u00ae-\u00ff]/gu, (c) => latin1(c) || (/\s/.test(c) ? ' ' : code(c)));
  return (lines ? s.replace(/[^\S\n]+/g, ' ') : s.replace(/\s+/g, ' ')).trim();
};
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 3).trimEnd()}...` : s);
const same = (name) => latin1(name).slice(0, 100); // (either may be cut behind that)
const nameOf = (item, n = 60) => cut(latin1(item.name), n) || 'Claude';

// ---------- a permission ----------
// What it is about first (the command, the file), then everything else Claude handed over, by name. Its own description goes into `s`
const TOOLS = { Bash: ['command', 'wants to run a command'], PowerShell: ['command', 'wants to run a command'], Write: ['file_path', 'wants to write a file'], Edit: ['file_path', 'wants to change a file'], MultiEdit: ['file_path', 'wants to change a file'],
  NotebookEdit: ['notebook_path', 'wants to change a file'], Read: ['file_path', 'wants to read a file'], Glob: ['pattern', 'wants to look for files'], Grep: ['pattern', 'wants to search in files'], WebFetch: ['url', 'wants to open a web page'], WebSearch: ['query', 'wants to search the web'] };
const NAMES = { old_string: 'TAKE OUT', new_string: 'PUT IN', content: 'WRITE', new_source: 'WRITE', prompt: 'AND ASK' };
function permission(item) {
  const i = isObj(item.input) ? item.input : {}, known = Object.hasOwn(TOOLS, item.tool) ? TOOLS[item.tool] : null, mcp = /^mcp__(.+?)__(.+)$/.exec(item.tool);
  const lead = known && typeof i[known[0]] === 'string' && i[known[0]] ? known[0] : '', about = lead === 'command' && typeof i.description === 'string' && exact(i.description).length <= 240 ? exact(i.description).replace(/\n+/g, ' ') : '';
  // (what makes a command more than it looks comes before it: the headline is too short for it)
  const parts = [`${i.dangerouslyDisableSandbox === true ? 'OUTSIDE THE SANDBOX\n' : ''}${i.run_in_background === true ? 'IN THE BACKGROUND\n' : ''}${lead ? i[lead] : `tool: ${item.tool}`}`];
  for (const [k, v] of Object.entries(i)) {
    if (k === lead || (k === 'description' && about)) continue;
    const t = typeof v === 'string' ? v : JSON.stringify(v), n = Object.hasOwn(NAMES, k) ? NAMES[k] : k;
    parts.push(`\n${n}:${t.length > 60 || t.includes('\n') ? '\n' : ' '}${t}`);
  }
  const raw = parts.join('\n'), text = exact(raw.slice(0, READ)), len = text.length + Math.max(0, raw.length - READ);
  return { text, len, big: len > MOST, msg: { k: 'perm', x: nameOf(item), w: known ? known[1] : cut(words(mcp ? `wants to use ${mcp[2]} (${mcp[1]})` : `wants to use ${item.tool}`), 80), ...(about ? { s: about } : {}), b: text.slice(0, PIECE), len, ...(len > MOST ? { big: 1 } : {}) } };
}

// ---------- a question ----------
// null = it can't be asked on the watch without somebody taking one answer for another
function question(item) {
  const l = isObj(item.input) && Array.isArray(item.input.questions) ? item.input.questions : [];
  if (!l.length || l.length > 4 || new Set(l.map((q) => q && q.question)).size !== l.length) return null;
  const q = [];
  for (const a of l) {
    const o = isObj(a) && Array.isArray(a.options) ? a.options : [];
    if (!isObj(a) || typeof a.question !== 'string' || !words(a.question) || !o.length || o.length > 6 || o.some((v) => !isObj(v) || typeof v.label !== 'string' || v.preview)) return null; // (preview: something to look at that only the laptop shows)
    const x = o.map((v) => words(v.label)), many = a.multiSelect === true;
    if (x.some((t) => !t) || new Set(x.map((t) => t.toLowerCase())).size !== x.length || (many && o.some((v) => v.label.includes(', ')))) return null; // (Claude gets several ticks as one text, "A, B")
    q.push({ h: typeof a.header === 'string' ? cut(words(a.header), 40) : '', x: words(a.question, true), m: many ? 1 : 0, o: o.map((v, n) => [x[n], typeof v.description === 'string' ? words(v.description, true) : '']) });
  }
  return Buffer.byteLength(JSON.stringify(q)) <= Q_BYTES ? q : null;
}
function note(item) {
  const l = isObj(item.input) && Array.isArray(item.input.questions) ? item.input.questions.filter(isObj) : [];
  const all = l.map((a) => [words(String(a.question ?? ''), true), ...(Array.isArray(a.options) ? a.options.filter(isObj).map((o) => `- ${words(String(o.label ?? ''))}`) : [])].join('\n')).join('\n\n') || 'Claude has a question.';
  const b = all.length > PIECE ? `${all.slice(0, PIECE - 30).trimEnd()}\n... more on the laptop` : all;
  return { text: b, len: b.length, msg: { k: 'note', x: nameOf(item), w: 'has a question', s: LAPTOP, b, len: b.length } };
}
function form(item) {
  if (item.kind !== 'q') return permission(item);
  const q = question(item);
  return q ? { msg: { k: 'q', x: nameOf(item), q } } : note(item);
}

// "1;0,2" -> [[1], [0, 2]], or null
const picksOf = (t) => (/^[0-5](,[0-5]){0,5}(;[0-5](,[0-5]){0,5}){0,3}$/.test(t) ? t.split(';').map((p) => p.split(',').map(Number)) : null);
const digest = (s) => crypto.createHash('sha256').update(s).digest();
const sameId = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

// d = { asks (ctx.shared.claudeAsks), may(s), ready(s) = its last hi said so (before that the watch doesn't listen), send(s, msg), late(s, alert) = an alert held back until now, each(fn(s)), now() }
function create({ asks, may, ready = () => true, late = () => {}, send, each, now = Date.now }) {
  const forms = new WeakMap(), formOf = (i) => { let f = forms.get(i); if (!f) forms.set(i, f = form(i)); return f; };
  const mem = new Map();    // wid -> { told: id -> why it is over ('' = it still waits), sent: id -> how much of its text went there, at: what it did in the last minute }
  const taking = new Map(); // requests that a watch is answering right now -> its wid
  const memOf = (wid) => { let m = mem.get(wid); if (!m) mem.set(wid, m = { told: new Map(), sent: new Map(), at: { answer: [], wrong: [], more: [] } }); return m; };
  const waiting = () => asks.list().slice().sort((a, b) => a.at - b.at);
  const tooMany = (m, k, most) => { const t = now(); m.at[k] = m.at[k].filter((x) => t - x < 60e3); if (m.at[k].length >= most) return true; m.at[k].push(t); return false; };
  const blocked = (m) => { const t = now(); m.at.wrong = m.at.wrong.filter((x) => t - x < 60e3); return m.at.wrong.length >= WRONG; };

  // s.ask = what this connection knows: id + n = on its screen, put = put away there, over = to be told that it is gone, busy = an answer is on its way, kept = ordinary alerts held back for a request
  function open(s) {
    s.ask = { id: '', n: 0, put: new Set(), over: [], busy: 0, kept: new Map() };
    if (!may(s)) return;
    const { told } = memOf(s.wid), l = new Set(waiting().map((i) => i.id)); // (from before: what ended while it was away. The rest is told anew, also what was put away)
    for (const [id, m] of told) if (m || !l.has(id)) s.ask.over.push([id, m || WHY.ended]);
    flush(s);
  }
  function flush(s) {
    const a = s.ask; if (!a || a.busy || s.gone) return;
    if (!may(s)) for (const id of [a.id, ...a.put]) if (id && !a.over.some(([o]) => o === id)) a.over.push([id, WHY.off]);
    for (const [id, m] of a.over.splice(0)) { if (a.id === id) { a.id = ''; a.n = 0; } a.put.delete(id); memOf(s.wid).told.delete(id); memOf(s.wid).sent.delete(id); send(s, { t: 'ask', id: '', old: id, ...(m ? { m } : {}) }); const k = a.kept.get(id); a.kept.delete(id); if (k && m === WHY.late) late(s, k); }
    if (!may(s) || !ready(s)) return;
    const l = waiting(), i = l.find((x) => x.id === a.id) || l.find((x) => !a.put.has(x.id)); // (what is on its screen stays there while it waits: nothing takes its place under a finger)
    if (!i || (i.id === a.id && l.length === a.n)) return;
    a.id = i.id; a.n = l.length; memOf(s.wid).told.set(i.id, ''); if (!memOf(s.wid).sent.has(i.id)) memOf(s.wid).sent.set(i.id, PIECE);
    send(s, { t: 'ask', id: i.id, n: a.n, ...formOf(i).msg, left: Math.max(1, Math.ceil((i.until - now()) / 1000)) });
  }
  const look = () => each(flush);
  const deaf = asks.listen((e) => {
    if (e.gone) {
      const m = e.why === 'taken' ? (taking.has(e.gone) ? 'Answered on another watch' : WHY.answered) : WHY[e.why] || WHY.ended, here = new Set();
      each((s) => { if (!s.ask) return; here.add(s.wid); if (s.ask.id === e.gone || s.ask.put.has(e.gone)) s.ask.over.push([e.gone, e.why === 'taken' && s.ask.mine === e.gone ? '' : m]); });
      for (const [wid, x] of mem) if (!here.has(wid) && x.told.has(e.gone)) x.told.set(e.gone, e.why === 'taken' && taking.get(e.gone) === wid ? 'Your answer got through' : m); // (its connection broke right then)
    }
    look();
  });

  // ---------- a touch ----------
  const no = (m) => ({ ok: 0, m }), yes = (m, next) => ({ ok: 1, m, next }); // (never call that field "then": a promise would take it for its own)
  async function act(s, a, v) {
    if (!s.ask || !may(s)) return no(WHY.off);
    const m = memOf(s.wid), t = /^([0-9a-f]{16})(?::([0-9,;]{1,40}))?$/.exec(typeof v === 'string' ? v : ''), rest = t && t[2] !== undefined ? t[2] : '';
    if (!['allow', 'deny', 'pick', 'later', 'more'].includes(a)) return no('This laptop doesn\'t know that');
    if (blocked(m)) return no('Too many tries. Wait a minute.');
    let id = ''; for (const k of [s.ask.id, ...s.ask.put]) if (k && t && sameId(k, t[1])) id = k; // (only what this connection was told of)
    const item = id && asks.list().find((i) => i.id === id);
    if (!item) { tooMany(m, 'wrong', WRONG); return no(WHY.late); }
    const f = formOf(item);
    if (a === 'more') {
      const off = /^\d{1,7}$/.test(rest) ? Number(rest) : -1;
      if (f.text === undefined || off < 0 || off >= f.text.length) return no('There is no more of it here');
      if (tooMany(m, 'more', PIECES)) return no('Too many tries. Wait a minute.');
      return yes('', () => { if (off <= (m.sent.get(id) || 0)) m.sent.set(id, Math.max(m.sent.get(id) || 0, off + PIECE)); send(s, { t: 'askt', id, off, b: f.text.slice(off, off + PIECE), len: f.len }); });
    }
    if (a !== 'pick' && rest) return no('This laptop doesn\'t know that');
    if (a === 'later') { s.ask.put.add(id); if (s.ask.id === id) { s.ask.id = ''; s.ask.n = 0; } return yes('It waits in CLAUDE'); }
    const picks = a === 'pick' ? picksOf(rest) : null;
    if (a === 'pick' ? f.msg.k !== 'q' || !picks : f.msg.k !== 'perm') return no(f.msg.k === 'note' ? LAPTOP : 'That doesn\'t fit the question');
    if (a === 'allow' && f.big) return no('Too long for the watch. Look at the laptop.');
    if (a === 'allow' && (m.sent.get(id) || 0) < f.text.length) return no('Read all of it first'); // (the watch sees to that too: ALLOW sleeps until the last line was there)
    if (tooMany(m, 'answer', ANSWERS)) return no('Too many tries. Wait a minute.');
    if (s.ask.busy) return no('One moment, still busy');
    // from here on what it is told waits until after the answer to this touch (after)
    const k = s.ask; k.busy++; k.mine = id; taking.set(id, s.wid);
    let r = null; try { r = await asks.decide(id, a, picks, () => !s.gone && may(s)); } catch {} finally { taking.delete(id); k.busy--; }
    if (r && r.ok) return yes(a === 'allow' ? 'Allowed' : a === 'deny' ? 'Denied' : 'Sent');
    const o = k.over.find(([x]) => x === id);
    k.mine = '';
    return no(r && r.off ? WHY.off : r && r.late ? (o && o[1]) || WHY.late : 'That didn\'t work');
  }

  return {
    open, act, after: flush,
    // is this thread's request on this watch (on its screen, in line or put away)? Then its ordinary "Claude is waiting" alert isn't needed
    holds: (s, a) => { const i = a.src === 'claude' && a.kind === 'wait' && a.th && s.ask && may(s) && ready(s) ? asks.list().find((x) => same(x.name) === same(a.th)) : null; if (i) s.ask.kept.set(i.id, a); return !!i; },
    forget: (wid) => mem.delete(wid), stop: () => { deaf(); mem.clear(); },
  };
}
const RAW = new Set(['ask', 'askt']); // (every text in these is made here, for the watch's own letters)
module.exports = { create, RAW, form, exact, words, picksOf, PIECE, MOST };
