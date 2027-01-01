// WATCH module: checks for answering Claude with one touch (ask.js; contract, answering Claude). The real connection (link.js, hsw.js), the real
// bridge of the THREADS add-on, a pretend watch and pretend hooks. All on 127.0.0.1 with throwaway ports, keys and made-up requests.
//   node modules/watch/test-ask.js      (about 10 s). The whole way with the real Claude program: personal/threads/lab-ask.js
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const Ask = require('./ask.js');
const Link = require('./link.js');
const { createWatch, createCable } = require('./sim-hsw.js');
const { createPages } = require('./pages.js');
const { sampleApi, sampleNumbers } = require('./sim-data.js');
const watchPhone = require('../../src/watch-phone.js');
let bridgeOf = null; try { bridgeOf = require('../../personal/threads/bridge.js'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }

let checks = 0;
const ok = (c, msg) => { assert.ok(c, msg); checks++; };
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); checks++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const end = Date.now() + 4 * ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`); await sleep(10); } }
const hex = (a) => Buffer.from(Array.from({ length: 32 }, (_, i) => (a + i) & 255)).toString('hex');
const K = hex(0), K2 = hex(32), KB = hex(64), K2B = hex(96), ID = 'c7773f', IDB = 'aa11bb';
const LATE = 'Too late', LAPTOP = 'Answered on the laptop', OFF = 'Switched off on the laptop';
const Q = (question, labels, more = {}) => ({ question, header: 'H', multiSelect: false, options: labels.map((l) => ({ label: l, description: '' })), ...more });

// ---------- the texts, without any connection ----------
function textChecks() {
  const perm = (tool, input, more = {}) => Ask.form({ kind: 'perm', tool, input, name: 'Thread', ...more }).msg, q = (questions) => Ask.form({ kind: 'q', tool: 'AskUserQuestion', input: { questions }, name: 'Thread' }).msg;
  eq(perm('Bash', { command: 'npm test', description: 'Run the tests' }), { k: 'perm', x: 'Thread', w: 'wants to run a command', s: 'Run the tests', b: 'npm test', len: 8 });
  // hidden and odd characters: written out, every one. Line breaks stay, spaces are not folded
  eq(Ask.exact('a\u202Eb\u200Bc\u0000d\te\r\nf  g\u00a0h\u00adi\u{1F600}j\u0430\u2028k\u00e9'), 'a<U+202E>b<U+200B>c<U+0000>d<U+0009>e<U+000D>\nf  g<U+00A0>h<U+00AD>i<U+1F600>j<U+0430><U+2028>k\u00e9');
  let all = ''; for (let c = 0; c < 0x3000; c++) all += String.fromCharCode(c); ok(/^[\n\x20-\x7e\u00a1-\u00ac\u00ae-\u00ff]*$/.test(Ask.exact(all + '\ud800'))); eq((Ask.exact(all).match(/<U\+/g) || []).length, 0x3000 - 1 - 95 - 94, 'not one is dropped');
  // everything Claude hands over is there, by name
  const e = perm('Edit', { file_path: 'C:\\x\\a.js', old_string: 'one', new_string: 'two\nlines', replace_all: true }); eq(e.w, 'wants to change a file'); eq(e.b, 'C:\\x\\a.js\n\nTAKE OUT: one\n\nPUT IN:\ntwo\nlines\n\nreplace_all: true');
  const b = perm('Bash', { command: 'x', run_in_background: true, dangerouslyDisableSandbox: true, timeout: 5 }); eq(b.w, 'wants to run a command'); eq(b.b, 'OUTSIDE THE SANDBOX\nIN THE BACKGROUND\nx\n\nrun_in_background: true\n\ndangerouslyDisableSandbox: true\n\ntimeout: 5');
  const m = perm('mcp__mail__send', { to: 'a', nested: { deep: 1 } }); eq([m.w, m.b], ['wants to use send (mail)', 'tool: mcp__mail__send\n\nto: a\n\nnested: {"deep":1}']);
  eq(perm('constructor', { a: 1 }).b, 'tool: constructor\n\na: 1'); eq(perm('Bash', { command: { odd: 1 } }).b, 'tool: Bash\n\ncommand: {"odd":1}', 'an odd shape is shown too');
  { const d = 'long '.repeat(80), p = perm('Bash', { command: 'x', description: d }); ok(p.s === undefined && p.b.includes(d), 'a description that is too long for its line is in the text, whole'); }
  // sizes: just right, too long
  eq([perm('Bash', { command: 'x'.repeat(20000) }).big, perm('Bash', { command: 'x'.repeat(20001) }).big, perm('Bash', { command: '\u200b'.repeat(2600) }).big], [undefined, 1, 1], '20,000 letters as they are shown');
  { const p = perm('Write', { file_path: 'a', content: 'y'.repeat(3e6) }); ok(p.big === 1 && p.b.length === 1400 && p.len > 3e6); }
  // questions
  eq(q([Q('Which \u201ccolour\u201d?', ['Red', 'Blue \u{1F499}'])]).q, [{ h: 'H', x: 'Which "colour"?', m: 0, o: [['Red', ''], ['Blue', '']] }]);
  const note = (l, why) => { const n = q(l); eq([n.k, n.s], ['note', 'Answer it on the laptop'], why); return n; };
  note([Q('a?', ['Yes', 'yes '])], 'alike after folding'); note([Q('a?', ['Yes \u{1F600}', 'Yes \u{1F622}'])], 'only a little picture apart'); note([Q('a?', ['1', '2', '3', '4', '5', '6', '7'])], 'seven options'); note([Q('a?', ['x', '\u{1F600}'])], 'nothing left of a name');
  note(['a', 'b', 'c', 'd', 'e'].map((x) => Q(x, ['1', '2'])), 'five questions'); note([Q('a?', ['1']), Q('a?', ['2'])], 'the same question twice'); note([Q('a?', ['A, B', 'A', 'B'], { multiSelect: true })], 'ticks that would read as others'); note([Q('a?', [])], 'nothing to choose');
  note([{ ...Q('a?', ['1', '2']), options: [{ label: '1', preview: 'picture' }, { label: '2' }] }], 'something to look at'); note([Q('a?', ['1', '2'], { options: [{ label: '1', description: 'z'.repeat(13000) }, { label: '2' }] })], 'too big for one message'); note([null], 'nothing'); note('x', 'no list');
  eq(q([Q('P\u0430y?', ['Yes', 'No'])]).q[0].x, 'P<U+0430>y?', 'a letter that only looks like ours'); ok(note([Q('w '.repeat(3000), ['1', '1'])], 'long').b.endsWith('... more on the laptop'));
  // option numbers, nothing else
  eq(Ask.picksOf('1;0,2'), [[1], [0, 2]]); for (const t of ['', '6', '1;', ';1', '1,', '01', '-1', '1;2;3;4;5', ' 1', '1\n', 'Red', '1;0,2;']) eq(Ask.picksOf(t), null, t);
}

// ---------- a laptop with two linked watches, the real bridge, and hooks ----------
async function laptop({ k2 = K2, wait = 60e3, more = {} } = {}) {
  const s = sampleApi(), lap = { on: true, test: true, answered: new Set(), logs: [], names: { s1: 'Watch software', s2: 'New visuals' }, saves: [], hooks: 0 };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-ask-')), door = path.join(dir, 'door.json'), ears = new Set(), tell = (e) => { for (const f of ears) f(e); };
  lap.bridge = bridgeOf.createBridge({ doorFile: door, wait, lookMs: 40, firstMs: 20, nameMs: 100, may: { page: () => false, watch: () => lap.on }, nameOf: async (id) => lap.names[id] || '', isAlive: () => true,
    onNew: (i) => tell({ new: i.id }), onGone: (i, why) => tell({ gone: i.id, why }), followOf: ({ input }) => ({ settled: true, look: async () => { if (lap.gate) { lap.inside = true; await lap.gate; } return lap.answered.has(input) || lap.answered.has(JSON.stringify(input)) ? 'answered' : 'waits'; } }) });
  const asks = { on: () => lap.on, list: () => lap.bridge.waiting(), decide: (id, c, picks, still) => lap.bridge.decide(id, c, { by: 'watch', picks, still }), listen: (f) => { ears.add(f); return () => ears.delete(f); } };
  await lap.bridge.start(); const { port, token } = JSON.parse(fs.readFileSync(door, 'utf8'));
  const phone = watchPhone({ api: s.api, phone: () => s.phone }); lap.pages = createPages({ phone, show: async () => {}, numbers: sampleNumbers }); lap.cable = createCable();
  lap.link = Link.create({ bind: '127.0.0.1', httpPort: 0, httpTries: 1, helloPort: 0, beaconPort: 1, beaconEvery: 1e6, targets: () => [], addrOk: (ip) => ip === '127.0.0.1', trusted: () => true, hostname: 'DEMO', vitals: () => ({ cpu: 5 }), run: async () => {}, emit: () => {},
    log: (...a) => lap.logs.push(a.join(' ')), load: () => JSON.parse(JSON.stringify(lap.saves.at(-1) || { laptopId: 'a1b2c3d4', watches: [{ id: ID, name: 'one', key: K, k2 }, { id: IDB, name: 'two', key: KB, k2: K2B }] })), save: (d) => lap.saves.push(JSON.parse(JSON.stringify(d))),
    cable: { port: lap.cable.port, on: () => lap.test, limits: { silentMs: 500 } },
    hsw: { pages: lap.pages, pagesOn: () => true, testOn: () => lap.test, numbers: sampleNumbers, app: () => '1', media: async () => 'Done', sys: async () => 'Done', log: (...a) => lap.logs.push(a.join(' ')), asks, ...more } });
  await lap.link.start(); lap.cable.event = (e) => lap.link.cable.event(e); const beat = setInterval(() => lap.link.cable.tick(), 100);
  lap.watch = async (o = {}) => { const w = createWatch({ port: lap.link.ports().http, id: ID, K, K2, ...o }); ok(await w.connect(), 'connected'); w.hi = await w.next('hi'); return w; };
  lap.two = () => lap.watch({ id: IDB, K: KB, K2: K2B });
  // a hook: -> { said: a promise of what Claude would be told, die() }
  lap.hook = (tool, input, x = {}) => {
    const nonce = crypto.randomBytes(16).toString('hex'), body = JSON.stringify({ v: 2, entry: 'claude-desktop', pid: 1, session_id: 's1', cwd: 'C:\\dev\\some-folder', tool_name: tool, tool_input: input, permission_mode: 'default', ...x });
    let req; const said = new Promise((done) => { req = http.request({ host: '127.0.0.1', port, path: '/permission', method: 'POST', agent: false, headers: { 'x-hs-nonce': nonce, 'x-hs-sign': crypto.createHmac('sha256', token).update(`ask\n${nonce}\n${body}`).digest('hex') } }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => done(JSON.parse(t))); }); req.on('error', () => done('dead'));
      req.end(body); });
    return { said, die: () => req.destroy() };
  };
  lap.hold = () => { let go; lap.inside = false; lap.gate = new Promise((r) => { go = r; }); return () => { lap.gate = null; go(); }; }; // the last look before an answer takes as long as we like
  lap.switch = (on) => { lap.on = on; lap.bridge.review(); lap.link.control(); };
  lap.stop = () => { clearInterval(beat); lap.cable.end(); lap.link.stop(); lap.bridge.stop(); fs.rmSync(dir, { recursive: true, force: true }); };
  return lap;
}
const up = (w) => w.next('ask', 3000, (m) => m.id !== ''), gone = (w) => w.next('ask', 3000, (m) => m.id === ''), claude = (w, a, id) => w.act('claude', a, id), quiet = async (w, ms = 150) => { await sleep(ms); return !w.msgs.some((m) => m.t === 'ask'); };
const Bash = (command) => ({ command, description: 'd' });

// a list of wrong touches on a laptop of its own (they are counted): the request still waits after them
async function wrong(fn) { const lap = await laptop(), w = await lap.watch(), h = lap.hook('Bash', Bash('w')), a = await up(w); await fn(w, a); eq(lap.bridge.waiting().length, 1, 'still waiting'); h.die(); await w.close(); lap.stop(); }

async function mainChecks() {
  const lap = await laptop(), w = await lap.watch(); eq(w.hi.can.claude, 1);
  // allow, deny: once, by its own id
  let h = lap.hook('Bash', Bash('one  two\n\tthree')), a = await up(w); eq({ ...a, id: a.id.length, left: a.left > 50 && a.left <= 60 }, { t: 'ask', id: 16, n: 1, k: 'perm', x: 'Watch software', w: 'wants to run a command', s: 'd', b: 'one  two\n<U+0009>three', len: 22, left: true }, 'nothing is folded on the way');
  await wrong(async (w, a) => { for (const [act, id] of [['allow', '0'.repeat(16)], ['allow', ''], ['allow', null], ['allow', `${a.id}:1`], ['pick', `${a.id}:0`], ['yes', a.id], ['__proto__', a.id], ['allow', a.id + ' ']]) eq((await claude(w, act, id)).ok, 0, `${act} ${id}`); });
  let r = await claude(w, 'allow', a.id); eq([r.ok, r.m], [1, 'Allowed']); eq(await h.said, { decision: 'allow', by: 'watch' }); eq(await gone(w), { t: 'ask', id: '', old: a.id }, 'its own answer: gone, without words');
  r = await claude(w, 'allow', a.id); eq([r.ok, r.m], [0, LATE], 'used'); eq((await claude(w, 'deny', a.id)).ok, 0);
  h = lap.hook('Bash', Bash('x')); a = await up(w); w.send({ t: 'act', rid: 900, p: 'claude', a: 'deny', id: a.id }); w.send({ t: 'act', rid: 900, p: 'claude', a: 'deny', id: a.id }); eq(await h.said, { decision: 'deny', by: 'watch' });
  await until(() => w.msgs.filter((m) => m.t === 'res').length === 2, 2000, 'both answers'); eq(w.msgs.filter((m) => m.t === 'res').map((m) => m.ok), [1, 1], 'the same touch sent twice is one'); await gone(w); w.msgs.length = 0; w.rid = 1000;
  // questions: the answers are Claude's own words
  const odd = 'Ro\u0301t \u{1F534} \u201cwarm\u201d'; h = lap.hook('AskUserQuestion', { questions: [Q('Colour?', [odd, 'Blue']), Q('Where?', ['A', 'B', 'C'], { multiSelect: true })] }); a = await up(w); eq([a.k, a.q.length, a.q[1].m, a.b], ['q', 2, 1, undefined]);
  for (const p of ['0', '0;', '0,1;0', '2;0', '0;3', '0;0,0', '0;0;0']) eq((await claude(w, 'pick', `${a.id}:${p}`)).ok, 0, `pick ${p}`); eq((await claude(w, 'allow', a.id)).ok, 0, 'a question is never just allowed'); eq((await claude(w, 'deny', a.id)).ok, 0);
  eq((await claude(w, 'pick', `${a.id}:0;2,0`)).ok, 1); eq(await h.said, { decision: 'answer', by: 'watch', answers: { 'Colour?': odd, 'Where?': 'A, C' } }); await gone(w);
  // a question that doesn't fit: a note, only to put away
  h = lap.hook('AskUserQuestion', { questions: [Q('Same?', ['Yes', 'yes'])] }); a = await up(w); eq([a.k, a.s, a.b], ['note', 'Answer it on the laptop', 'Same?\n- Yes\n- yes']); for (const x of ['allow', 'deny']) eq((await claude(w, x, a.id)).ok, 0); eq((await claude(w, 'pick', `${a.id}:0`)).ok, 0); eq((await claude(w, 'later', a.id)).ok, 1); h.die(); eq((await gone(w)).m, 'No longer waiting', 'a hook that died');
  // plans are never asked; nor is anything that isn't the desktop app
  eq((await lap.hook('ExitPlanMode', { plan: 'x' }).said).decision, 'ask'); eq((await lap.hook('Bash', Bash('x'), { entry: 'cli' }).said).decision, 'ask'); ok(await quiet(w));
  // the queue: the oldest first, the count, put away on this watch only, the next by itself
  const l = []; for (const c of ['c1', 'c2', 'c3']) { l.push(lap.hook('Bash', Bash(c), { session_id: 'none' })); await sleep(60); }
  await until(() => w.msgs.filter((m) => m.t === 'ask').length === 3, 2000, 'three'); let m = w.msgs.filter((x) => x.t === 'ask'); eq(m.map((x) => [x.b, x.n, x.x]), [['c1', 1, 'some-folder'], ['c1', 2, 'some-folder'], ['c1', 3, 'some-folder']]); w.msgs.length = 0;
  r = await claude(w, 'later', m[0].id); eq(r.ok, 1); a = await up(w); eq(a.b, 'c2'); const second = a.id; eq((await claude(w, 'allow', m[0].id)).ok, 1, 'put away, still answerable'); eq((await l[0].said).decision, 'allow'); eq((await gone(w)).old, m[0].id); a = await up(w); eq([a.id, a.n], [second, 2]);
  // answered on the laptop first: said, the next one follows, and a touch that comes too late does nothing
  lap.answered.add(JSON.stringify(Bash('c2'))); eq(await gone(w), { t: 'ask', id: '', old: second, m: LAPTOP }); a = await up(w); eq(a.b, 'c3'); eq((await l[1].said).decision, 'ask'); r = await claude(w, 'allow', second); eq([r.ok, r.m], [0, LATE]);
  // ... also when nobody noticed yet: it is looked up at the touch itself
  lap.bridge.waiting()[0].input.command = 'c3'; lap.answered.add(JSON.stringify(Bash('c3'))); r = await claude(w, 'allow', a.id); eq(r.ok, 0); ok([LAPTOP, LATE].includes(r.m)); eq((await l[2].said).decision, 'ask'); await gone(w);
  // a long text in pieces, put together again exactly
  const long = Array.from({ length: 700 }, (_, i) => `echo ${i} \u202e \u00e9`).join('\n').slice(0, 9000), full = Ask.exact(long); h = lap.hook('Bash', { command: long }); a = await up(w); eq([a.b.length, a.len, a.big], [1400, full.length, undefined]); let got = a.b;
  r = await claude(w, 'allow', a.id); eq([r.ok, r.m], [0, 'Read all of it first']); eq((await claude(w, 'more', `${a.id}:${full.length - 10}`)).ok, 1); await w.next('askt'); eq((await claude(w, 'allow', a.id)).ok, 0, 'only the end is not all of it'); eq(lap.bridge.waiting().length, 1);
  while (got.length < a.len) { eq((await claude(w, 'more', `${a.id}:${got.length}`)).ok, 1); const x = await w.next('askt'); eq([x.id, x.off, x.len], [a.id, got.length, a.len]); got += x.b; } ok(got === full); eq((await claude(w, 'allow', a.id)).ok, 1, 'all of it went there'); eq((await h.said).decision, 'allow'); await gone(w); h = lap.hook('Bash', { command: long }); a = await up(w); for (const o of ['', `:${a.len}`, ':99999999', ':1;2']) eq((await claude(w, 'more', a.id + o)).ok, 0, o);
  eq((await claude(w, 'deny', a.id)).ok, 1); eq((await h.said).decision, 'deny'); await gone(w);
  await w.close(); lap.stop();
}

async function awayChecks() {
  const lap = await laptop(); let w = await lap.watch(), h, a, r;
  // too long to allow
  h = lap.hook('Bash', { command: 'z'.repeat(20480) }); a = await up(w); eq([a.big, a.len], [1, 20480]); eq((await claude(w, 'allow', a.id)).ok, 0); eq(lap.bridge.waiting().length, 1); eq((await claude(w, 'deny', a.id)).ok, 1); eq((await h.said).decision, 'deny'); await gone(w);
  // the switch: off = everything goes, nothing is answered; on again = nothing old comes back to life
  h = lap.hook('Bash', Bash('off')); a = await up(w); lap.switch(false); eq((await gone(w)).m, OFF); eq((await w.next('hi')).can.claude, 0); eq((await h.said).decision, 'ask'); r = await claude(w, 'allow', a.id); eq([r.ok, r.m], [0, OFF]); eq((await lap.hook('Bash', Bash('no')).said).decision, 'ask'); ok(await quiet(w));
  lap.switch(true); eq((await w.next('hi')).can.claude, 1); eq((await claude(w, 'allow', a.id)).ok, 0);
  // ... off without a word to anybody: looked at again at the touch
  h = lap.hook('Bash', Bash('off2')); a = await up(w); lap.on = false; eq((await claude(w, 'allow', a.id)).ok, 0); lap.on = true; let open = lap.hold(); const t = claude(w, 'allow', a.id); await until(() => lap.inside, 2000, 'the last look'); lap.on = false; open(); eq((await t).ok, 0, 'off while it was looked up'); lap.on = true; lap.switch(false); eq((await h.said).decision, 'ask'); lap.switch(true); w.msgs.length = 0;
  // the connection goes: the request waits on, and comes again
  h = lap.hook('Bash', Bash('again')); a = await up(w); await w.close(); await sleep(40); eq(lap.bridge.waiting().length, 1); let w2 = await lap.watch(); eq((await up(w2)).id, a.id); eq((await claude(w2, 'later', a.id)).ok, 1); await w2.close(); w2 = await lap.watch(); eq((await up(w2)).id, a.id, 'put away: told once more, the watch knows it');
  await w2.close(); await sleep(40); lap.answered.add(JSON.stringify(Bash('again'))); await h.said; w2 = await lap.watch(); eq(await gone(w2), { t: 'ask', id: '', old: a.id, m: LAPTOP }, 'what happened while it was away');
  // the watch goes in the middle of its own answer: not allowed any more; the next login may
  h = lap.hook('Bash', Bash('mid')); a = await up(w2); open = lap.hold(); w2.send({ t: 'act', rid: 50, p: 'claude', a: 'allow', id: a.id }); await until(() => lap.inside, 2000, 'the last look'); await w2.close(); await until(() => !lap.link.state().watches.some((x) => x.id === ID && x.hsw), 2000, 'the laptop knows it left'); open(); await sleep(60); eq(lap.bridge.waiting().length, 1, 'still waiting'); w2 = await lap.watch(); eq((await up(w2)).id, a.id); eq((await claude(w2, 'allow', a.id)).ok, 1); eq((await h.said).decision, 'allow'); await gone(w2);
  // guessing: after a few wrong ones nothing goes for a minute, not even the right one
  h = lap.hook('Bash', Bash('guess')); a = await up(w2); for (let i = 0; i < 8; i++) await claude(w2, 'allow', String(i).padStart(16, '0')); r = await claude(w2, 'allow', a.id); eq([r.ok, /Too many/.test(r.m)], [0, true]); h.die();
  ok(!lap.logs.some((x) => /echo|again|mid|guess|Colour|some-folder|Watch software/.test(x)), 'no text in the log'); ok(!/echo|Colour|guess/.test(JSON.stringify(lap.saves)), 'nor in what is saved'); await w2.close(); lap.stop();
}

async function whoChecks() {
  // two watches: both are asked, one answers, the other is told. What one put away stays on the other
  { const lap = await laptop(), a = await lap.watch(), b = await lap.two(); let h = lap.hook('Bash', Bash('both')), qa = await up(a), qb = await up(b); eq(qa.id, qb.id); await claude(a, 'later', qa.id); eq(await quiet(b), true); eq((await claude(b, 'allow', qb.id)).ok, 1); eq((await gone(a)).m, 'Answered on another watch'); eq((await gone(b)).m, undefined);
    h = lap.hook('Bash', Bash('race')); qa = await up(a); await up(b); const l = await Promise.all([claude(a, 'allow', qa.id), claude(b, 'deny', qa.id)]); eq(l.filter((x) => x.ok).length, 1, 'one answer'); eq((await h.said).decision, l[0].ok ? 'allow' : 'deny'); await gone(a); await gone(b);
    // an id this watch was never told of: no good to it
    h = lap.hook('Bash', Bash('n1')); qa = await up(a); await up(b); const h2 = lap.hook('Bash', Bash('n2')); await until(() => lap.bridge.waiting().length === 2, 2000, 'two'); await sleep(50); const hidden = lap.bridge.waiting()[1].id; eq((await claude(a, 'allow', hidden)).ok, 0, 'waits, but was never shown'); eq(lap.bridge.waiting().length, 2);
    // FORGET: the watch goes, the requests stay for the laptop and the other one
    await lap.link.forget(ID).catch(() => {}); await a.closed; eq(lap.bridge.waiting().length, 2); eq((await claude(b, 'allow', qa.id)).ok, 1); h.die(); h2.die(); await b.close(); lap.stop(); }
  // no key of its own, a laptop that can't: nothing is told, nothing is taken
  { const lap = await laptop({ k2: '' }), w = await lap.watch({ K2: '' }); eq(w.hi.can.claude, 0); const h = lap.hook('Bash', Bash('x')); await until(() => lap.bridge.waiting().length === 1, 2000, 'it waits'); ok(await quiet(w)); w.send({ t: 'act', rid: 1, p: 'claude', a: 'allow', id: lap.bridge.waiting()[0].id }); await sleep(100); eq(lap.bridge.waiting().length, 1); h.die(); await w.close(); lap.stop(); }
  { const lap = await laptop({ more: { asks: null } }), w = await lap.watch(); ok(!('claude' in w.hi.can)); eq((await claude(w, 'allow', '0'.repeat(16))).ok, 0); await w.close(); lap.stop(); }
  // a key that made itself over the cable (nobody compared the 6 digits): everything else may work, answering doesn't
  { const lap = await laptop({ more: { keys: (wid) => (wid === ID ? { k: K, k2: K2, pending: '', air: false } : null) } }); await until(() => lap.link.cable.here(), 2000, 'the cable'); const w = createWatch({ cable: lap.cable, id: ID, K2 }); ok(await w.connect()); eq((await w.next('hi')).can.claude, 0); const h = lap.hook('Bash', Bash('self')); await until(() => lap.bridge.waiting().length === 1, 2000, 'it waits'); ok(await quiet(w)); eq((await claude(w, 'allow', lap.bridge.waiting()[0].id)).ok, 0); eq(lap.bridge.waiting().length, 1); h.die(); await w.close(); lap.stop(); }
  // on the cable: the switch and its key count there too; TEST MODE off = gone
  { const lap = await laptop(); await until(() => lap.link.cable.here(), 2000, 'the cable'); lap.on = false; let w = createWatch({ cable: lap.cable, id: ID, K2 }); ok(await w.connect()); eq((await w.next('hi')).can.claude, 0, 'plugged in is not enough'); lap.switch(true); eq((await w.next('hi')).can.claude, 1);
    const h = lap.hook('Bash', Bash('wire')), a = await up(w); eq((await claude(w, 'allow', a.id)).ok, 1); eq((await h.said).decision, 'allow'); const h2 = lap.hook('Bash', Bash('wire2')); await up(w); lap.test = false; lap.link.control(); await w.closed; eq(lap.bridge.waiting().length, 1); h2.die(); lap.stop(); }
  // too late, and the thread's ordinary alert: held back while its request is on the watch, sent when nobody answered in time
  { const lap = await laptop({ wait: 2500, more: { lookEvery: 100 } }), w = await lap.watch(), alert = (th, id) => ({ t: 'alert', id, x: 'Claude is waiting', s: th, src: 'claude', kind: 'wait', th }); let give = [];
    lap.pages.look = async () => give.splice(0); const h = lap.hook('Bash', Bash('slow')), a = await up(w); give = [alert('Watch software', 'a1'), alert('Another thread', 'a2')];
    const x = await w.next('alert', 8000, (m) => m.src === 'claude'); eq(x && x.s, 'Another thread'); eq((await h.said).decision, 'ask'); eq((await gone(w)).m, LATE); eq((await w.next('alert', 3000, (m) => m.src === 'claude')).s, 'Watch software'); eq((await claude(w, 'allow', a.id)).ok, 0); await w.close(); lap.stop(); }
}

(async () => {
  try {
    textChecks();
    if (!bridgeOf) { console.log(`watch ask: ${checks} checks passed; the THREADS add-on isn't here, so nothing can be answered and the rest was NOT run`); process.exit(0); }
    await Promise.all([mainChecks(), awayChecks(), whoChecks()]); console.log(`watch ask: ${checks} checks, all passed`); process.exit(0);
  } catch (e) { console.error(`watch ask: FAILED after ${checks} checks\n`, e); process.exit(1); }
})();
