// WATCH module: checks for round 3 of the pages (contract 11.3 and 11.4): OPERATIONS with ids, a board as a drawing, the empty
// pages, OPEN ON LAPTOP, CAMP with ids. Made-up data, 127.0.0.1 only, nothing on the screen, a few seconds.
//   node modules/watch/test-pages3.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Link = require('./link.js');
const { createPages, drawing, thin, fold, oops, MAX_BYTES } = require('./pages.js');
const { sampleApi, sampleNumbers, samples } = require('./sim-data.js');
const { createWatch } = require('./sim-hsw.js');
const watchPhone = require('../../src/watch-phone.js');
const ROOT = path.join(__dirname, '../..');

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); checks++; };
const bytes = (v) => Buffer.byteLength(JSON.stringify(v));
const T0 = new Date(2026, 11, 24, 14, 20).getTime(), HOME = { trusted: true };
const make = (more = {}, opt = {}) => { const s = sampleApi({ now: () => T0, bare: opt.bare }), phone = watchPhone({ api: s.api, phone: () => ({ ...s.phone, ...more }), now: () => T0 }); return createPages({ phone, numbers: sampleNumbers, now: () => T0, slow: opt.slow, ...(opt.show === undefined ? {} : { show: opt.show }) }); };
const refused = async (p) => { try { await p; } catch (e) { return e && e.plain ? e.message : `NOT PLAIN: ${e}`; } return 'not refused'; };
const by = (p) => Object.fromEntries(p.items.filter((i) => i.id).map((i) => [i.id, i]));

// every shape as the contract says it: whole numbers, RRGGBB, words that are not empty
const SHAPE = { r: 5, e: 5, d: 5, l: 6, p: 3, t: 6 };
function legal(d, what) {
  ok(d.k === 'draw' && Number.isInteger(d.h) && d.h >= 100 && d.h <= 3000 && Number.isInteger(d.n) && d.n >= 1, `${what}: head`);
  ok(d.o.length >= 1 && d.o.length <= 180 && bytes(fold(d)) <= 9000, `${what}: ${d.o.length} shapes, ${bytes(fold(d))} bytes`);
  eq(fold(d), d, `${what}: the last wash leaves it alone`);
  const bad = d.o.find((o) => {
    const c = o[0] === 'p' ? o[1] : o[5], nums = o.flat().filter((v) => typeof v === 'number');
    return !(o[0] in SHAPE) || o.length !== { r: 6, e: 6, d: 6, l: 7, p: 4, t: 7 }[o[0]] || !/^[0-9A-F]{6}$/.test(c) || !nums.every((v) => Number.isInteger(v) && v >= -3100 && v <= 3100)
      || (o[0] === 'p' && (o[3].length < 4 || o[3].length % 2 || o[2] < 1)) || (o[0] === 't' && (!o[6] || typeof o[6] !== 'string' || o[4] < 1 || o[3] < 1));
  });
  ok(!bad, `${what}: ${JSON.stringify(bad)}`);
}
const box = (type, x, y, w, h, more) => ({ type, color: '#00FF88', s: 1, x, y, w, h, text: '', ...more });

async function opsChecks() {
  const p = make({}, { show: async () => {} }), home = await p.build('ops', '', 0, HOME), i = by(home);
  eq(Object.keys(i), ['cpu', 'gpu', 'mem', 'cfan', 'gfan', 'cw', 'gw', 'mode', 'fmode', 'rx', 'tx', 'bat', 'up', 'p0', 'p1', 'p2', 'p3', 'm0', 'm1', 'show'], 'the ids of the contract');
  eq([i.cpu.v, i.cpu.t, i.gpu.v, i.gpu.t, i.mem.v, 't' in i.mem], [22, 61, 9, 48, 54, false]);
  eq([i.cfan.v, i.gfan.v, i.cw.v, i.gw.v, i.rx.v, i.tx.v, i.bat.v, i.p0.v, i.m0.v], [2300, 1900, 28, 14, 215000, 14300, 80, 9, 3242]);
  eq([i.cpu.s, i.cfan.s, i.rx.s, i.mode.s, i.p0.x, i.p0.s, i.m0.s], ['22% \u00b7 61 \u00b0C', '2300 rpm', '210 KB/s', 'BALANCED', 'browser', '9.4%', '3.2 GB'], 'the words of before are still there');
  ok(home.items.every((x) => !('v' in x) || Number.isInteger(x.v)) && home.items.every((x) => (x.k !== 'bar' && x.k !== 'kv') || x.id), 'whole numbers, no bar or value without an id');
  const away = await p.build('ops', '', 0, { trusted: false }); ok(!away.items.some((x) => /^[pm]\d$/.test(x.id)) && !/studio|browser/.test(JSON.stringify(away)) && by(away).cpu, 'program names stay home');
  eq(p.every('ops'), 3000);
  const cold = by(await make({ phoneOps: async () => ({ temps: { cpu: null, gpu: null, alarm: true }, fans: {}, power: {}, cpu: { pct: 5.4 }, gpu: { pct: null }, mem: {}, net: null, battery: null }) }).build('ops', '', 0, HOME));
  eq([Object.keys(cold), 't' in cold.cpu, cold.alarm.k, cold.alarm.c], [['alarm', 'cpu'], false, 'txt', 'r'], 'what is not known is not there; the alarm');
  { // the real phoneOps: one look at the numbers and one at the programs a time, no DEEP SCAN, nothing started
    const did = {}, count = (n, v) => () => { did[n] = (did[n] || 0) + 1; return v; };
    const api = { perf: count('perf', { cpu: 12, mem: { used: 1, total: 2 }, net: { rx: 5, tx: 6 }, uptime: 60 }), procs: count('procs', { list: [{ name: 'studio.exe', cpu: 3, mem: 5e8 }] }), config: count('config', {}), deepScan: count('deepScan', {}) }, real = require('../../src/phone-deep.js')({ api, getTele: () => null });
    const q = createPages({ phone: watchPhone({ api, phone: () => real }), now: () => T0 }); for (let k = 0; k < 3; k++) await q.build('ops', '', 0, HOME);
    eq(did, { perf: 3, procs: 3, config: 3 });
  }
}

async function drawChecks() {
  const s = sampleApi({ now: () => T0 }), stage = (await s.phone.phoneWhiteboard('wb-1')).board, d = drawing(stage);
  legal(d, 'stage plan'); eq([d.n, d.cut, d.h], [12, undefined, 706]);
  eq(d.o.map((o) => o[0]).join(''), 'rtppll' + 'tl' + 't' + 'rttdtrtetrtt', 'frames, pencil, arrows, boxes, each with its words');
  ok(d.o.some((o) => o[0] === 't' && o[6] === 'photo.jpg') && !JSON.stringify(d).includes('src'), 'a picture is a box with its name');
  { const one = drawing({ items: [box('rect', -50, 900, 400, 200)] }); eq(one.o, [['r', 20, 20, 960, 480, '00FF88']], 'fitted to the sheet'); eq(one.h, 520); }
  { const o = drawing({ items: [box('rect', 0, 0, 100, 100, { id: 'a' }), box('rect', 300, 0, 100, 100, { id: 'b' }), { type: 'arrow', color: '#ff00aa', x1: 9e5, y1: 9e5, x2: -9e5, y2: 7, from: 'a', to: 'b' }] }).o; eq(o[0], ['l', 274, 140, 726, 140, 'FF00AA', 1], 'an arrow that hangs on two boxes ends where the boxes are now'); }
  { const o = drawing({ items: [box('note', 0, 0, 100, 60, { s: 1, text: 'big' }), box('note', 0, 100, 10, 6, { s: 0.1, text: 'small' })] }).o.filter((x) => x[0] === 't'); ok(o[0][4] > 8 * o[1][4], `letters follow the size of their thing (${o[0][4]}, ${o[1][4]})`); }
  for (const [c, want] of [['#abcdef', 'ABCDEF'], ['red', '00FF88'], ['#12345', '00FF88'], [null, '00FF88'], ['#000000;url(x)', '00FF88']]) eq(drawing({ items: [box('rect', 0, 0, 9, 9, { color: c })] }).o[0][5], want);
  eq(drawing({ items: [box('text', 0, 0, 300, 40, { text: 'Caf\u00e9 \u{1F331} \u2013 go', size: 20 })] }).o.map((o) => o[6]), ['Caf\u00e9 - go'], 'letters the watch has');
  eq(drawing({ items: [box('text', 0, 0, 300, 40, { text: '\u{1F331}' })] }), null, 'words that have no letter on the watch leave nothing');
  // every wrapped line stays in its room, and long words end in ...
  { const o = drawing({ items: [box('note', 0, 0, 200, 90, { text: 'word '.repeat(100) })] }).o.filter((x) => x[0] === 't'); ok(o.length === 3 && /\.\.\.$/.test(o[2][6]) && o.every((x) => x[1] + x[6].length * x[4] * 0.6 <= 980), JSON.stringify(o)); }
  // thinning: a straight line is two points, a corner stays, nothing is further off than allowed
  eq(thin(Array.from({ length: 50 }, (_, i) => [i, 2 * i]), 1), [[0, 0], [49, 98]]); eq(thin([[0, 0], [5, 0.1], [10, 0], [10, 10]], 1), [[0, 0], [10, 0], [10, 10]]); eq(thin([[3, 3], [9, 9], [3, 3]], 1).length, 3, 'there and back');
  { const w = Array.from({ length: 300 }, (_, i) => [i * 3, 100 * Math.sin(i / 20)]), t = thin(w, 2), off = (p) => Math.min(...t.slice(1).map((b, i) => { const a = t[i], dx = b[0] - a[0], dy = b[1] - a[1], k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(p[0] - a[0] - k * dx, p[1] - a[1] - k * dy); })); ok(t.length < 60 && w.every((p) => off(p) <= 2.001), `${t.length} of 300 points`); }
  // too much for the sheet: under both limits, the biggest first, and it says so
  const mess = (i, size) => ({ type: 'ink', color: '#3ff2ff', s: 1, width: 3, pts: Array.from({ length: 300 }, (_, k) => [(i % 40) * 50 + Math.sin(k * 1.7 + i) * size, Math.floor(i / 40) * 50 + Math.cos(k * 2.3) * size]) });
  const huge = { items: Array.from({ length: 1500 }, (_, i) => mess(i, i === 700 ? 400 : 20)), n: 1500 }, t1 = process.hrtime.bigint(), h = drawing(huge), ms = Number(process.hrtime.bigint() - t1) / 1e6;
  legal(h, 'huge'); ok(h.cut === 1 && h.n === 1500, 'cut'); ok(ms < 5000, `1500 lines of 300 points: ${Math.round(ms)} ms`); ok(h.o.some((o) => { const x = o[3].filter((_, k) => !(k % 2)); return Math.max(...x) - Math.min(...x) > 300; }), 'the biggest is there');
  { const m = drawing({ items: Array.from({ length: 400 }, (_, i) => box('rect', (i % 20) * 120, Math.floor(i / 20) * 80, i === 5 ? 115 : 100, 60, { text: `Card ${i}` })) }); legal(m, 'many boxes'); eq([m.o.length, m.cut, m.o.filter((o) => o[0] === 'r').length], [180, 1, 180], 'the boxes before their words'); }
  { const far = drawing({ items: [...Array.from({ length: 6 }, (_, i) => box('note', i * 220, 0, 200, 120)), box('note', 1e12, 0, 200, 120), box('rect', -1e9, -1e9, 2e9, 2e9)] }); legal(far, 'far off'); ok(far.o.filter((o) => o[3] > 100 && o[3] < 200).length === 6 && far.cut === 1, 'one lost thing does not shrink the rest to a dot'); }
  legal(drawing({ items: [box('rect', 0, 0, 10, 9000)] }), 'very tall'); legal(drawing({ items: [box('rect', 0, 0, 9000, 1)] }), 'very wide');
  // broken data: never an error, never a number that isn't one
  const J = [undefined, null, NaN, Infinity, -1e308, 1e308, 5e-324, '', 'x', '12', {}, [], [[]], true, () => 1, -0]; let seed = 11; const any = () => J[(seed = (seed * 16807) % 2147483647) % J.length];
  for (const b of [undefined, null, 5, 'x', {}, { items: null }, { items: 'abc' }, { items: [null, 5, 'x', [], {}] }, { items: [{ type: 'ink' }, { type: 'constructor' }, { type: '__proto__' }] }]) eq(drawing(b), null);
  for (let i = 0; i < 3000; i++) {
    const it = () => ({ type: ['note', 'rect', 'ellipse', 'diamond', 'text', 'arrow', 'ink', 'frame', 'image', any()][seed % 10], id: i % 2 ? 'q' : any(), color: any(), s: any(), x: any(), y: any(), w: any(), h: any(), x1: any(), y1: any(), x2: any(), y2: any(), from: 'q', to: any(), text: i % 3 ? 'some words here' : any(), tag: any(), size: any(), width: any(), pts: i % 4 ? [[any(), any()], [any(), any()], any()] : any() });
    let r; try { r = drawing({ n: any(), items: [it(), it(), it()] }); } catch (e) { assert.fail(`broken board ${i}: ${e.stack}`); }
    if (r) { const was = checks; legal(r, `broken board ${i}`); checks = was; }
  }
  checks++;
}

async function boardChecks() {
  const L = 'A very long name that nobody could ever read on one small line of a watch', words = Array.from({ length: 130 }, (_, i) => box('note', (i % 13) * 220, Math.floor(i / 13) * 140, 200, 120, { id: `n${i}`, text: `\u00e9`.repeat(200) + ` ${i}` }));
  const b = { id: 'big', name: L, at: T0, items: words, n: 130, cut: false }; let asked = 0;
  const p = make({ phoneWhiteboard: async (id) => { asked++; return { boards: [], board: id ? b : null }; } }, { show: async () => {} });
  let off = 0, n = 0; const all = []; do { const q = await p.build('board', 'big', off, HOME); ok(!q.err && q.items.length <= 60 && bytes(q) <= MAX_BYTES && q.off === off, `part ${n}: ${bytes(q)} bytes`); ok(n === 0 || q.items.every((i) => i.k !== 'draw'), 'the drawing is only in the first part'); all.push(...q.items); off = q.more; n++; } while (off);
  ok(n > 2 && all[0].k === 'draw' && all[1].x === L && all[2].id === 'show', 'the drawing first, then the long name, then the button'); legal(all[0], 'big board');
  eq(new Set(all.filter((i) => i.k === 'txt' && / \d+$/.test(i.x)).map((i) => i.x)).size, 130, 'every word arrives, once'); eq(asked, n);
  const r1 = (await p.build('board', 'big', 0, HOME)).rev; eq((await p.build('board', 'big', 0, HOME)).rev, r1, 'the same board, the same rev'); const b2 = { ...b, items: [{ ...words[0], x: 40 }, ...words.slice(1)] };
  ok((await make({ phoneWhiteboard: async () => ({ boards: [], board: b2 }) }, { show: async () => {} }).build('board', 'big', 0, HOME)).rev !== r1, 'something moved: another rev');
  const ink = await make().build('board', 'wb-2', 0, HOME); eq([ink.items.map((i) => i.k), 'empty' in ink], [['draw', 'txt'], false], 'a board of drawings only is not empty');
  ok(!(await make({ phoneWhiteboard: async () => ({ boards: [], board: { id: 'x', items: [null, 7, { type: 'note', x: {}, text: 'still read' }] } }) }).build('board', 'x', 0, HOME)).err, 'a broken board still opens');
}

async function emptyChecks() {
  const show = async () => {}, p = make({}, { bare: true, show }), none = make({}, { bare: 'all', show }), said = (q) => { ok(!q.err && q.empty.x && q.empty.x.length <= 16 && q.empty.s.length <= 90 && (q.empty.s.match(/\./g) || []).length === 1, JSON.stringify(q.empty)); return q.items.map((i) => i.k + (i.id || '')); };
  const camp = await p.build('camp', '', 0, HOME); eq(said(camp), ['btnshow']); ok(/NEW CAMP.*CREATE CAMP/.test(camp.empty.s));
  eq(said(await none.build('whiteboard', '', 0, HOME)), ['btnshow']); eq((await p.build('whiteboard', '', 0, HOME)).items.map((i) => i.x), ['BOARD 1', 'OPEN ON LAPTOP']);
  const one = await p.build('board', 'wb-3', 0, HOME); eq(said(one), ['draw', 'btnshow'], 'one empty box: the box, and what to do'); eq(one.empty.x, 'ONE EMPTY BOX'); eq(one.items[0].o.length, 1);
  for (const [items, x, k] of [[[], 'EMPTY BOARD', ['btnshow']], [[box('note', 0, 0, 9, 9), box('rect', 20, 0, 9, 9, { text: ' \n ' })], 'ONLY EMPTY BOXES', ['draw', 'btnshow']]]) { const q = await make({ phoneWhiteboard: async () => ({ boards: [], board: { id: 'e', name: 'E', items } }) }, { show }).build('board', 'e', 0, HOME); eq([said(q), q.empty.x], [k, x]); }
  ok((await p.build('camp', '', 0, HOME)).rev !== (await make({}, { bare: true }).build('camp', '', 0, HOME)).rev && /^\{"t":"page"/.test(JSON.stringify(camp)));
  ok(!('empty' in (await make().build('camp', '', 0, HOME))) && !('empty' in (await make().build('todo', '', 0, HOME))), 'only when there is nothing');
  // the words are on the laptop's own pages (CAMP is not in every copy)
  const src = (f) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { return null; } }, cp = src('personal/camp/page.js'), wb = src('modules/whiteboard/page.js');
  ok(!cp || (/>New camp<\/button>/.test(cp) && />Create camp<\/button>/.test(cp) && /\.cp-btn \{[^}]*uppercase/.test(src('personal/camp/page.css'))), 'NEW CAMP and CREATE CAMP are its buttons'); ok(/addEventListener\('dblclick'/.test(wb), 'a double click writes on a board');
  { // the real safety copies, as src/phone-whiteboard.js reads them: the maker's case, a new copy, a broken one
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hsw-wb-')), put = (id, at, text) => { const d = path.join(dir, 'whiteboard-backups', id); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${at}.json`), text); };
    try {
      put('mine', '2026-12-24T10-00-00-000Z', JSON.stringify({ name: 'BOARD 1', items: [{ type: 'note', id: 'a', x: 5, y: 5, w: 200, h: 120, color: '#00ff88', text: '' }] })); put('torn', '2026-12-24T10-00-00-000Z', '{"name":"x","items":[');
      const api = { whiteboardBackupSave: () => {} }, real = require('../../src/phone-whiteboard.js')({ api, dataDir: dir }), q = createPages({ phone: watchPhone({ api, phone: () => real }), now: () => T0 });
      eq((await q.build('whiteboard', '', 0, HOME)).items.map((i) => i.arg), ['mine']); eq((await q.build('board', 'mine', 0, HOME)).empty.x, 'ONE EMPTY BOX');
      put('mine', '2026-12-24T10-01-00-000Z', JSON.stringify({ name: 'BOARD 1', items: [{ type: 'note', id: 'a', x: 5, y: 5, w: 200, h: 120, color: '#00ff88', text: 'Hello' }] }));
      const now = await q.build('board', 'mine', 0, HOME); ok(!now.empty && now.items[0].o.some((o) => o[6] === 'Hello') && now.items.some((i) => i.x === 'Hello'), 'a newer copy: a newer drawing'); ok((await q.build('board', 'torn', 0, HOME)).err);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  if (cp) { const real = require('../../src/phone-camp.js')({ api: { campLoad: () => ({ state: { events: [], campers: [], requests: [] } }) } }); eq((await make({ phoneCamp: real.phoneCamp }).build('camp', '', 0, HOME)).empty.x, 'NO CAMP YET', 'the real CAMP with nothing in it'); }
}

async function showChecks() {
  const went = [], p = make({}, { show: async (v, o) => { went.push([v, o.trusted]); } });
  for (const [id, arg] of [['camp', ''], ['whiteboard', ''], ['board', 'wb-1'], ['ops', '']]) { eq((await p.build(id, arg, 0, HOME)).items.filter((i) => i.k === 'btn'), [{ k: 'btn', id: 'show', x: 'OPEN ON LAPTOP', a: 'show' }], id); eq(await p.act(id, 'show', 'show', 1, HOME), 'Open on the laptop'); }
  eq(went, [['camp', true], ['whiteboard', true], ['whiteboard', true], ['nexus', true]]);
  const no = make(); for (const id of ['camp', 'whiteboard', 'ops']) ok(!(await no.build(id, '', 0, HOME)).items.some((i) => i.id === 'show'), 'no show(): no button'); ok(/know that/.test(await refused(no.act('camp', 'show', 'show', 1))));
  for (const [id, a, i] of [['todo', 'show', 'show'], ['camp', 'show', 'nexus'], ['camp', 'open', 'show'], ['laptop', 'show', 'show'], ['constructor', 'show', 'show']]) ok(!/NOT/.test(await refused(p.act(id, a, i, 1))), `${id} ${a} ${i}`); eq(went.length, 4, 'and nothing opened');
  eq(await refused(make({}, { show: async () => { throw oops('HYPERSPACE has no window open.'); } }).act('camp', 'show', 'show', 1)), 'HYPERSPACE has no window open.');
  eq(await refused(make({}, { show: () => ({ ok: false, m: 'Not allowed from here.' }) }).act('ops', 'show', 'show', 1)), 'Not allowed from here.'); eq(await refused(make({}, { show: () => false }).act('ops', 'show', 'show', 1)), 'The laptop could not open it.');
  // the pages it opens are really there
  ok(/data-view="nexus"/.test(fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8')) && require('../whiteboard/module.json').tabs[0].view === 'whiteboard'); const c = path.join(ROOT, 'personal/camp/addon.json'); ok(!fs.existsSync(c) || JSON.parse(fs.readFileSync(c, 'utf8')).view === 'camp');
}

async function campChecks() {
  const p = make({}, { show: async () => {} }), i = by(await p.build('camp', '', 0, HOME));
  eq([i.when.v, i.when.s, i.at.s, i.people.v, i.in.n, i.in.of, i.in.v, i.beds.v, i.built.n, i.built.of, i.urgent.v, i.spot.v, i.l0.n, i.l0.of], [160, 'in 160 days', 'Lantern Fest', 31, 5, 12, 42, 34, 3, 9, 1, 2, 4, 6]); eq([i.in.s, i.l0.s, i.people.s, i.from.x], ['5 of 12', '4 of 6', '31', 'From'], 'the words of before');
  const when = async (start, end) => { const w = by(await make({ phoneCamp: async () => ({ events: [], event: { name: 'C', start, end }, tally: {} }) }).build('camp', '', 0, HOME)).when; return w ? [w.x, w.s, w.v, w.n, w.of] : null; };
  eq(await when('2026-12-25', '2026-12-28'), ['Starts', 'tomorrow', 1, undefined, undefined]); eq(await when('2026-12-24', '2026-12-28'), ['Now', 'day 1 of 5', 0, 1, 5]); eq(await when('2026-12-20', '2026-12-24'), ['Now', 'day 5 of 5', 0, 5, 5]); eq(await when('2026-12-20', '2026-12-23'), ['Ended', 'yesterday', -1, undefined, undefined]);
  eq(await when('2026-12-24', ''), ['Now', 'day 1 of 1', 0, 1, 1], 'no last day'); eq(await when('2026-12-24', '2026-12-01'), ['Now', 'day 1 of 1', 0, 1, 1], 'ends before it starts'); eq(await when('2027-03-15', '2027-03-16'), ['Starts', 'in 81 days', 81, undefined, undefined], 'over the change of the clock'); eq(await when('', ''), null); eq(await when('soon', null), null);
  ok(!/WRITTEN|@|phone number/.test(JSON.stringify(await p.build('camp', '', 0, HOME))));
}

// over the real sealed connection: the drawing arrives as it was made, and the button works
async function linkCheck() {
  const K = '00'.repeat(31) + '01', K2 = '00'.repeat(31) + '02', id = 'c7773f', went = [], pages = make({}, { show: async (v) => { went.push(v); } });
  const link = Link.create({ bind: '127.0.0.1', httpPort: 0, httpTries: 1, helloPort: 0, beaconPort: 1, beaconEvery: 1e6, targets: () => [], addrOk: (ip) => ip === '127.0.0.1', trusted: () => true, hostname: 'DEMO', load: () => ({ laptopId: 'a1b2c3d4', watches: [{ id, name: 'w', key: K, k2: K2 }] }), save: () => {},
    hsw: { pages, pagesOn: () => true, controlOn: () => true, numbers: sampleNumbers, app: () => '0.66.0', media: async () => 'Done', sys: async () => 'Done' } });
  await link.start();
  try {
    const w = createWatch({ port: link.ports().http, id, K, K2 }); ok(await w.connect(), 'connected'); await w.next('hi');
    w.send({ t: 'sub', p: 'board', arg: 'wb-1', off: 0 }); const got = await w.next('page'), want = await pages.build('board', 'wb-1', 0, HOME); eq(got.items, want.items); legal(got.items[0], 'over the link');
    w.send({ t: 'act', rid: 1, p: 'board', a: 'show', id: 'show', v: 1 }); const res = await w.next('res'); eq([res.ok, res.m, went], [1, 'Open on the laptop', ['whiteboard']]);
  } finally { await link.stop(); }
}

async function sampleChecks() {
  const s = await samples(); ok(s.pages.board.items[0].k === 'draw' && s.empty.board.empty && s.empty.camp.empty && s.empty.whiteboard.empty, 'the watch project gets one of each');
  ok(Object.values(s.pages).every((p) => !p.err && p.items.length && bytes(p) <= MAX_BYTES));
}

Promise.all([opsChecks(), drawChecks(), boardChecks(), emptyChecks(), showChecks(), campChecks(), linkCheck(), sampleChecks()])
  .then(() => { console.log(`watch pages, round 3: ${checks} checks, all passed`); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
