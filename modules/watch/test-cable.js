// WATCH module: checks for TEST MODE (hsw/1 section 10): the connection over the USB cable, LINK there, what a session may do, the
// watch as touchpad (src/watch-mouse.js), the fans (src/watch-fans.js) and changes that show at once. No real port, mouse or fan is
// ever touched: everything outside the code under test is a stand-in.
//   node modules/watch/test-cable.js       (about 5 s, longer on a busy laptop; can run next to test.js and test-hsw.js)
'use strict';
const assert = require('assert');
const net = require('net');
const Link = require('./link.js');
const Cable = require('./cable.js');
const { K0, OFF_HINT, NO_CONTROL, C } = require('./hsw.js');
const { createPages } = require('./pages.js');
const { sampleApi, sampleNumbers } = require('./sim-data.js');
const { createWatch, createCable } = require('./sim-hsw.js');
const watchPhone = require('../../src/watch-phone.js');
const watchFans = require('../../src/watch-fans.js');
const watchMouse = require('../../src/watch-mouse.js');
const phoneMouse = require('../../src/phone-mouse.js');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A busy laptop gives this process no time for a moment, or for seconds. The code under test is right to count that as time gone by, but
// a check must not fail for it: this clock only counts while the process really gets to run. Used for every limit here, and handed to
// the parts whose silence is measured. (What a real freeze does to the connection has its own check: aFreeze.)
let ran = Date.now(), beatAt = ran; setInterval(() => { const n = Date.now(); ran += Math.min(n - beatAt, 16); beatAt = n; }, 4).unref();
const clock = () => ran;
async function until(fn, what, ms = 8000) { const end = clock() + ms; for (;;) { const v = await fn(); if (v) return v; if (clock() > end) throw new Error('timed out waiting for: ' + what); await sleep(5); } }
const seq = (a) => Buffer.from(Array.from({ length: 32 }, (_, i) => a + i)).toString('hex');
const K = seq(0), K2 = seq(32), ID = 'c7773f';

const CURVES = { quiet: { cpu: [[50, 0], [95, 100]], gpu: [[50, 0], [90, 100]] }, balanced: { cpu: [[40, 5], [92, 100]], gpu: [[40, 5], [88, 100]] }, aggressive: { cpu: [[40, 10], [88, 100]], gpu: [[40, 10], [84, 100]] } };
// config.fans, HyperCore and the telemetry, pretended
function pretendFans() {
  const f = { cfg: { mode: 'auto', cpu: null, gpu: null }, calls: [], saves: 0, elevated: true, online: true, fail: false };
  f.fans = watchFans({ online: () => f.online, elevated: () => f.elevated, tele: () => ({ cpu: { temp: 55, fanRpm: 2810 }, gpuTemp: 48, gpuFanRpm: 2790 }), saved: () => f.cfg, save: async (x) => { f.saves++; f.cfg = { ...f.cfg, ...x }; f.changed && f.changed(); },
    call: async (cmd, a) => { f.calls.push([cmd, a]); if (cmd === 'status') return { curves: CURVES }; if (f.fail) throw new Error('core offline'); return { mode: a.mode }; } });
  return f;
}
function pretendMouse(more = {}) {
  const m = { ops: [], calls: 0, releases: 0, alive: 0, notes: [], allow: { cable: true, wifi: false }, up: true, other: false, slow: 0, stand: 0 }; let line = Promise.resolve();
  m.mouse = watchMouse({ now: () => m.stand || clock(), allowed: (c) => (c ? m.allow.cable : m.allow.wifi), coreUp: () => m.up, others: () => m.other, serial: (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; },
    inject: async (ops) => { m.calls++; if (m.slow) await sleep(m.slow); if (m.dead) throw new Error('gone'); m.ops.push(...ops); return { ok: true, blocked: !!m.blocked }; }, release: async () => { m.releases++; m.ops.push('REL'); }, alive: async () => { m.alive++; }, notify: (k) => m.notes.push(k), ...more });
  return m;
}
// the pretend watch, waiting by the fair clock too
function patient(w) {
  const next = w.next; w.next = async (t, ms = 2000, test) => { const end = clock() + ms; for (;;) { const m = await next(t, 50, test); if (m || clock() > end || !w.sock || w.sock.destroyed) return m; } };
  return w;
}
async function laptop(more = {}) {
  const s = sampleApi(); const lap = { s, saves: [], trusted: false, pagesOn: false, test: true, control: false, fan: pretendFans(), m: pretendMouse(more.mouse), cable: more.cable || createCable() };
  const phone = watchPhone({ api: s.api, phone: () => s.phone });
  const pages = createPages({ phone, fans: lap.fan.fans, numbers: sampleNumbers });
  lap.link = Link.create({ bind: '127.0.0.1', httpPort: 0, httpTries: 1, helloPort: 0, beaconPort: 1, beaconEvery: 1e6, targets: () => [], addrOk: (ip) => ip === '127.0.0.1', trusted: () => lap.trusted, hostname: 'DEMO', ...(more.link || {}),
    load: () => ({ laptopId: 'a1b2c3d4', watches: more.watches || [] }), save: (d) => lap.saves.push(JSON.parse(JSON.stringify(d))), cable: { port: lap.cable.port, on: () => lap.test, limits: { silentMs: 500, outMs: 200, now: more.now || clock } },
    hsw: { pages, pagesOn: () => lap.pagesOn, testOn: () => lap.test, controlOn: () => lap.control, mouse: { ...lap.m.mouse, open: (a) => lap.m.mouse.open({ ...a, guard: () => lap.m.guardIs || '' }) }, hasFans: () => true, numbers: sampleNumbers, media: async () => 'Done', sys: async () => 'Done', app: () => '0.65.0', tick: 50, handshakeMs: 30e3, ...(more.hsw || {}) } });
  lap.cable.event = (e) => lap.link.cable.event(e);
  await lap.link.start(); lap.port = lap.link.ports().http; lap.link.cable.tick(); lap.timer = setInterval(() => lap.link.cable.tick(), 100);
  lap.watch = (o = {}) => patient(createWatch({ cable: lap.cable, id: ID, ...o }));
  lap.row = () => lap.link.state().watches.find((w) => w.id === ID);
  lap.stop = () => { clearInterval(lap.timer); lap.cable.end(); lap.link.stop(); };
  await until(() => lap.link.cable.here(), 'the watch says B');
  return lap;
}
// ---------- plugged in = linked, with nobody pressing anything (section 12) ----------
const CHIP = '0123456789abcdef', CHIP2 = 'fedcba9876543210';
async function byItself() {
  const gone = async (lap, w, why, m) => { ok(!(await w.connect()) || !(await w.next('page', 60)), m); await until(() => lap.cable.why === why, `${m}: ${why}`); };
  const rows = (lap) => (lap.saves.at(-1) || { watches: [] }).watches;
  let locked = false, off = 0, told = 0;
  const lap = await laptop({ cable: createCable({ chip: CHIP }), link: { locked: () => locked, unplugged: () => { off++; }, itself: () => { told++; } } });
  const asked = () => { throw new Error('digits were shown'); };
  // the very first watch, Windows locked: not now. Unlocked: a key of its own, no digits anywhere, and everything works
  locked = true; const w = lap.watch({ K: K0, code: asked }); await gone(lap, w, 'wait', 'locked'); eq(rows(lap).filter((x) => x.key), []);
  locked = false; ok(await w.connect()); eq((await w.next('hi')).sec, 0); w.send({ t: 'sub', p: 'todo' }); w.send({ t: 'ms', on: 1 }); await w.closed;
  ok(!w.msgs.some((m) => ['page', 'ms', 'glance'].includes(m.t)), 'nothing else before the key'); ok(w.pending && !w.code); eq(told, 1, 'and it is said on the laptop'); eq(lap.link.state().securing, null);
  let e = rows(lap)[0]; eq([e.k2new, e.air, e.old, e.chip, !!e.forgot], [w.pending, false, false, CHIP, false]);
  ok(await w.connect()); let hi = await w.next('hi'); eq([hi.sec, hi.can], [1, { test: 1, mouse: 1, fans: 1 }]); eq((await w.act('buttons', 'run', '4f1c09ae')).ok, 1, 'ONE-TAP'); w.send({ t: 'ms', on: 1 }); eq((await w.next('ms')).ok, 1);
  let r = lap.row(); eq([r.linked, r.secure, r.air, r.cable], [true, true, false, true]);
  // Wi-Fi: that key opens nothing there, not one byte back, and the Wi-Fi handover leaves it out, until somebody says so on the page
  const air = () => new Promise((res) => { const x = createWatch({ port: lap.port, id: ID, K2: w.K2 }); x.connect().then((y) => res([y, x.bytesIn, x])); });
  lap.trusted = true; eq((await air()).slice(0, 2), [false, 0]); eq(lap.link.secured(), []); ok(lap.row().sec, 'and the one on the cable stays');
  const free = async (x) => { let d = ''; x.opts.code = (c) => { d = c; return true; }; const p = lap.link.secure(ID); await until(() => d && (lap.link.state().securing || {}).code === d, 'digits'); eq(lap.link.secureAnswer(true, d), true); await p; await x.closed; ok(await x.connect()); eq((await x.next('hi')).sec, 1); await until(() => rows(lap)[0].k2 === x.K2 && rows(lap)[0].air !== false, 'good everywhere'); };
  { let d = ''; w.opts.code = (c) => { d = c; return false; }; const p = lap.link.secure(ID).catch((x) => x.code); eq(await p, 'sec-no'); ok(d); eq([lap.row().sec, rows(lap)[0].air, rows(lap)[0].k2], [true, false, w.K2], 'NO on the watch: it stays as it was, and connected'); }
  await free(w); eq(await lap.link.secure(ID).catch((x) => x.code), 'secured', 'once is enough'); { const [y, , x] = await air(); eq(y, true); eq(lap.link.secured().length, 1); await x.close(); } lap.trusted = false;
  // the watch was wiped: the same chip gets a new key by itself (cable only again), and the old one is dead
  await w.close(); await until(() => !lap.row().hsw, 'gone'); const was = w.K2, n = lap.watch({ K: K0, code: asked }); ok(await n.connect()); await n.closed; ok(n.pending && n.pending !== was); ok(await n.connect()); eq((await n.next('hi')).sec, 1); eq(rows(lap)[0].air, false); await n.close(); await until(() => !lap.row().hsw, 'gone');
  ok(!(await lap.watch({ K2: was }).connect()));
  // the real one is connected over Wi-Fi with its own key: somebody without any on the cable never pushes it out
  ok(await n.connect()); await n.next('hi'); await free(n); await n.close(); await until(() => !lap.row().hsw, 'gone'); lap.trusted = true; { const x = patient(createWatch({ port: lap.port, id: ID, K2: n.K2 })); ok(await x.connect()); await x.next('hi'); await gone(lap, lap.watch({ K: K0 }), 'busy', 'busy'); ok(x.open); await x.close(); await until(() => !lap.row().hsw, 'gone'); } lap.trusted = false;
  // another chip that calls itself the same: no. A helper that can't tell the chip: no. Another watch while this one is linked: no
  for (const [chip, m] of [[CHIP2, 'another chip'], ['', 'no mark'], ['0123456789ABCDEF', 'a strange mark']]) { lap.cable.chip = chip; await until(() => (lap.link.cable.here() || {}).chip === (chip === CHIP2 ? CHIP2 : ''), m); await gone(lap, lap.watch({ K: K0 }), 'unknown', m); }
  eq(rows(lap)[0].k2, n.K2, 'nothing changed'); eq(rows(lap)[0].chip, CHIP); ok(await n.connect()); eq((await n.next('hi')).sec, 1, 'its own key always opens'); await n.close(); await until(() => !lap.row().hsw, 'gone');
  lap.cable.chip = CHIP; await until(() => (lap.link.cable.here() || {}).chip === CHIP, 'back');
  // watch software from before this: it doesn't say so, gets nothing by itself, and LINK with digits works as before
  { const x = lap.watch({ K: K0, auto: false, code: asked }); await gone(lap, x, 'unknown', 'older watch'); eq(rows(lap)[0].k2, n.K2); }
  // LINK pressed on the page: that one attempt is with digits, and that key is good everywhere
  { let d = ''; const x = lap.watch({ K: K0, paired: '-', code: (c) => { d = c; return true; } }), p = lap.link.pair(ID); ok(await x.connect()); await until(() => d && (lap.link.state().securing || {}).code === d, 'digits'); lap.link.secureAnswer(true, d); await p; await x.closed; ok(await x.connect()); await x.next('hi'); eq([rows(lap)[0].k2, rows(lap)[0].air !== false], [x.K2, true]);
    // FORGET is a decision: it doesn't come back by itself. Not at once, not after TEST MODE off and on, a restart of HYPERSPACE or unplugging
    await lap.link.forget(ID); await x.closed; const y = lap.watch({ K: K0, code: asked }); await gone(lap, y, 'unknown', 'forgotten'); eq([lap.row().forgot, lap.row().linked, lap.row().self, rows(lap)[0].forgot], [true, false, false, true]);
    lap.test = false; lap.link.control(); lap.test = true; lap.link.control(); await until(() => lap.link.cable.here(), 'TEST MODE on'); await gone(lap, y, 'unknown', 'TEST MODE off and on');
    { const l2 = await laptop({ watches: rows(lap), cable: createCable({ chip: CHIP }) }); await gone(l2, l2.watch({ K: K0 }), 'unknown', 'after a restart'); for (let i = 0; i < 6; i++) { l2.cable.up('B', `HSWCABLE 1 aaaa0${i} 1.0.0 -`); await sleep(3); } await until(() => (l2.link.cable.here() || {}).wid === ID, 'itself again'); eq(l2.row().forgot, true, 'others don\'t push that out'); l2.stop(); }
    const before = off, replug = async () => { lap.cable.unplug(); await until(() => !lap.link.cable.here(), 'unplugged'); await sleep(250); lap.cable.plugged = true; await until(() => lap.link.cable.here(), 'plugged in'); };
    await replug(); await gone(lap, y, 'unknown', 'forgotten, then unplugged'); eq([rows(lap)[0].forgot, off - before], [true, 0]);
    // the only watch was linked with digits and is forgotten: another one needs LINK
    { const l3 = await laptop({ watches: rows(lap), cable: createCable({ chip: CHIP2, wid: 'aaaaaa' }) }); await gone(l3, l3.watch({ id: 'aaaaaa', K: K0 }), 'unknown', 'a gadget after FORGET'); l3.stop(); }
    // LINK and the digits take it back, and it is recognised as before; forgotten while it is unplugged: it stays out too
    { let d = ''; const z = lap.watch({ K: K0, paired: '-', code: (c) => { d = c; return true; } }), q = lap.link.pair(ID); ok(await z.connect()); await until(() => d && (lap.link.state().securing || {}).code === d, 'digits'); lap.link.secureAnswer(true, d); await q; await z.closed; ok(await z.connect()); eq((await z.next('hi')).sec, 1); eq([!!rows(lap)[0].forgot, rows(lap)[0].own], [false, true]);
      lap.cable.unplug(); await until(() => off === before + 1, 'told: the mouse on the cable is allowed again'); await lap.link.forget(ID); eq(rows(lap)[0].forgot, true); lap.cable.plugged = true; await until(() => lap.link.cable.here(), 'back'); await gone(lap, y, 'unknown', 'forgotten while it was unplugged'); } }
  lap.stop();
  // a gadget came first, linked itself and was forgotten: it stays out, and the real watch still counts as the first one ever
  { const l = await laptop({ cable: createCable({ chip: CHIP2, wid: 'aaaaaa' }) }), g = l.watch({ id: 'aaaaaa', K: K0 }); ok(await g.connect()); await g.closed; ok(await g.connect()); eq((await g.next('hi')).sec, 1); await l.link.forget('aaaaaa'); await g.closed; g.K2 = ''; await gone(l, g, 'unknown', 'the gadget'); eq([rows(l)[0].forgot, !!rows(l)[0].own], [true, false]);
    const l2 = await laptop({ watches: rows(l), cable: createCable({ chip: CHIP }) }), x = l2.watch({ K: K0, code: asked }); eq(l2.row().self, true, 'the page says so'); ok(await x.connect()); await x.closed; ok(await x.connect()); eq((await x.next('hi')).sec, 1, 'the real one'); const kept = rows(l2); l2.stop();
    const l3 = await laptop({ watches: kept, cable: createCable({ chip: CHIP2, wid: 'aaaaaa' }) }); await gone(l3, l3.watch({ id: 'aaaaaa', K: K0 }), 'unknown', 'and the gadget still not'); l3.stop();
    const l4 = await laptop({ watches: rows(l), cable: createCable({ chip: CHIP2, wid: 'bbbbbb' }) }); await gone(l4, l4.watch({ id: 'bbbbbb', K: K0 }), 'unknown', 'nor under another name'); l4.stop(); l.stop(); }
  // linked with digits, its key can't be read any more and its chip was never learned: LINK
  { const l = await laptop({ watches: [{ id: ID, name: 'w', key: '', own: true }], cable: createCable({ chip: CHIP }) }); await gone(l, l.watch({ K: K0 }), 'unknown', 'only its name fits'); l.stop(); }
  // two watches: the second one needs LINK
  { const l = await laptop({ watches: [{ id: 'aaaaaa', name: 'other', key: K, k2: K2, chip: CHIP2 }], cable: createCable({ chip: CHIP }) }); await gone(l, l.watch({ K: K0 }), 'unknown', 'a second watch'); l.stop(); }
  // a link from before chips were known: with its key it is recognised from then on; without it, not
  { const l = await laptop({ watches: known(), cable: createCable({ chip: CHIP }) }); await gone(l, l.watch({ K: K0 }), 'unknown', 'never seen with its key'); const x = l.watch({ K2 }); ok(await x.connect()); await x.next('hi'); await until(() => rows(l)[0].chip === CHIP, 'learned'); eq(rows(l)[0].air === false, false, 'its Wi-Fi rights stay'); l.stop(); }
  // linked in the oldest way (K): it proves that, and gets its own key by itself
  { const l = await laptop({ watches: known(''), cable: createCable({ chip: CHIP }) }), x = l.watch({ K, code: asked }); ok(await x.connect()); await x.closed; ok(x.pending); ok(await x.connect()); eq((await x.next('hi')).sec, 1); l.stop(); }
  // the watch says no, or breaks off half-way: nothing is kept; FORGET or the lock in the last moment: neither
  for (const k of ['no', 'cut', 'lock']) { let lk = false; const l = await laptop({ cable: createCable({ chip: CHIP }), link: { locked: () => lk } }), x = l.watch({ K: K0 }), real = x.send; let hit = false; x.send = (m) => { if (m.t === 'pair4' && !hit) { hit = true; if (k === 'no') m = { ...m, ok: 0 }; if (k === 'lock') lk = true; if (k === 'cut') return x.sock.destroy(); } return real(m); }; ok(await x.connect()); await x.closed; ok(hit); eq(l.saves.flatMap((s) => s.watches).filter((s) => s.key), [], k); l.stop(); }
}
const known = (k2 = K2) => [{ id: ID, name: 'w', key: K, k2 }];

// ---------- Windows is locked: being plugged in is no permission then (12.1) ----------
async function whileLocked() {
  const LaptopPower = require('../../src/laptop-power.js');
  for (const air of [true, false]) {
    let locked = false, numbers = 0, fired = 0; const power = LaptopPower.create({ fire: async () => { fired++; return { ok: true, code: 0 }; } });
    const lap = await laptop({ watches: [{ id: ID, name: 'w', key: K, k2: K2, chip: CHIP, air }], cable: createCable({ chip: CHIP }), link: { locked: () => { if (locked === 'odd') throw new Error('can\'t say'); return locked; } }, hsw: { power, liveEvery: 60, numbers: () => { numbers++; return sampleNumbers(); } } });
    lap.m.allow.wifi = true; const w = lap.watch({ K2 }); ok(await w.connect()); let hi = await w.next('hi'); eq(hi.can, { test: 1, mouse: 1, fans: 1, power: 1 }); const all = hi.pages.length, s0 = w.sock;
    w.send({ t: 'sub', p: 'todo' }); ok((await w.next('page')).items.length); w.send({ t: 'ms', on: 1 }); eq((await w.next('ms')).ok, 1); w.send({ t: 'ms', o: [['d', 'l']] }); await until(() => lap.m.ops.some((o) => o[0] === 'd'), 'holding'); eq((await w.act('power', 'ask', 'off')).ok, 1); const q = await w.next('pw');
    // locked: said at once, with no word of an error; the mouse lets go, the question is gone, the page is empty
    w.msgs.length = 0; locked = true; hi = await w.next('hi'); eq([hi.can, hi.pages, /locked/.test(hi.hint)], [{ test: 1, mouse: 0, fans: 0, power: 0, lock: 1 }, [], true]); await until(() => lap.m.ops.at(-1) === 'REL', 'let go'); eq(lap.m.mouse.state().who, null);
    await until(() => w.msgs.some((m) => m.t === 'page' && /locked/.test(m.err) && !m.items.length) && w.msgs.some((m) => m.t === 'pw'), 'the page goes'); eq(w.msgs.filter((m) => m.t === 'pw'), [{ t: 'pw', st: '', m: 'Windows was locked' }], 'the question goes'); ok(!w.msgs.some((m) => m.t === 'ms'), 'and so does the mouse');
    for (const [p, a, id] of [['power', 'go', q.id], ['power', 'ask', 'off'], ['buttons', 'run', '4f1c09ae'], ['todo', 'tick', 'x'], ['fans', 'mode', 'max'], ['notes', 'show', 'x']]) { const r = await w.act(p, a, id); eq([r.ok, /locked/i.test(r.m)], [0, true], `${p} ${a}: ${r.m}`); }
    lap.m.ops.length = 0; w.send({ t: 'ms', on: 1 }); eq((await w.next('ms')).ok, 0); w.send({ t: 'ms', o: [['m', 5, 5]] }); lap.link.touched('todo'); w.send({ t: 'ping' }); ok(await w.next('pong')); eq(lap.m.ops, []); eq(lap.fan.calls.filter(([c]) => c === 'fans.set'), []);
    // music and FIND, and the laptop's numbers: what any linked watch has on Wi-Fi. A key that made itself has nothing there, so nothing here
    w.msgs.length = 0; w.send({ t: 'sub', p: 'laptop' }); if (air) ok(await w.next('live')); else { await sleep(200); ok(!w.msgs.some((m) => ['live', 'glance', 'alert'].includes(m.t)), 'silence'); } eq([(await w.act('media', 'play')).ok, (await w.act('sys', 'find')).ok], air ? [1, 1] : [0, 0]);
    // LET MY WATCH CONTROL and LET MY WATCH READ, the Wi-Fi rules, count for a key made with digits, and for no other
    lap.control = lap.pagesOn = true; lap.link.control(); lap.link.switched(); w.msgs.length = 0; w.send({ t: 'ms', on: 1 }); eq((await w.next('ms')).ok, air ? 1 : 0); w.send({ t: 'sub', p: 'todo' }); eq(!!(await w.next('page', 2000, (m) => m.id === 'todo')).items.length, air); eq((await w.act('power', 'ask', 'off')).ok, air ? 1 : 0); power.gone('nobody');
    // STOP of a countdown somebody else started: always
    if (air) { w.send({ t: 'ms', on: 0 }); await w.act('power', 'go', (await w.next('pw', 2000, (m) => m.st === 'ask')).id); } else { const a = power.ask({ owner: 'x', by: 'phone', kind: 'off' }); power.go('x', a.id); }
    ok(await w.next('pw', 2000, (m) => m.st === 'count')); eq((await w.act('power', 'stop')).ok, 1); eq([power.state().st || '', fired], ['', 0]);
    // unlocked: everything is back on the same connection
    lap.control = lap.pagesOn = false; lap.link.control(); lap.link.switched(); await sleep(60); w.msgs.length = 0; locked = false; await until(() => w.msgs.some((m) => m.t === 'hi' && m.can.mouse && m.can.power && !m.can.lock && m.pages.length === all), 'back'); await until(() => w.msgs.some((m) => m.t === 'page' && m.items.length), 'the page too'); ok(w.sock === s0 && !s0.destroyed, 'nothing was hung up');
    w.send({ t: 'ms', on: 1 }); eq((await w.next('ms')).ok, 1); eq((await w.act('buttons', 'run', '4f1c09ae')).ok, 1);
    // Windows doesn't say: the same as locked. And a login while it is locked
    w.msgs.length = 0; locked = 'odd'; eq((await w.next('hi')).can.power, 0); await w.close(); await until(() => !lap.row().hsw, 'gone'); locked = true; ok(await w.connect()); hi = await w.next('hi'); eq([hi.sec, hi.can.mouse, hi.can.lock, hi.pages], [1, 0, 1, []]); lap.stop();
  }
  // the mouse in use, allowed on Wi-Fi too: the button is let go, and it goes on by those rules without a word
  { let locked = false; const lap = await laptop({ watches: known(), link: { locked: () => locked } }); lap.m.allow.wifi = lap.control = true; const w = lap.watch({ K2 }); ok(await w.connect()); await w.next('hi'); w.send({ t: 'ms', on: 1 }); await w.next('ms'); w.send({ t: 'ms', o: [['d', 'l']] }); await until(() => lap.m.ops.some((o) => o[0] === 'd'), 'holding');
    w.msgs.length = 0; locked = true; await until(() => lap.m.ops.at(-1) === 'REL', 'let go'); w.send({ t: 'ms', o: [['m', 3, 3]] }); await until(() => lap.m.ops.at(-1)[0] === 'm', 'goes on'); ok(!w.msgs.some((m) => m.t === 'ms')); eq(lap.m.mouse.state().who.cable, false); lap.stop(); }
}

// ---------- the watch is still in a session this HYPERSPACE never had (it started again within a second) ----------
async function lostSession() {
  const lap = await laptop({ watches: known() }), c = lap.cable, said = (sid) => c.sent.filter(([t, b]) => t === 'C' && b[0] === sid).map(([, b]) => b.toString('latin1', 1));
  const w = lap.watch({ K2 }); ok(await w.connect()); await w.next('hi');
  for (let i = 0; i < 3; i++) c.up('D', Buffer.from([200, 1, 2])); await until(() => said(200).length, 'told'); await sleep(60); eq(said(200), ['broke'], 'once, not for every piece'); c.up('A', Buffer.from([201, 0, 0, 0, 0])); await until(() => said(201).length, 'an A too'); eq(said(201), ['broke']);
  c.up('C', Buffer.from([202, 65])); w.send({ t: 'ping' }); ok(await w.next('pong'), 'the running session goes on'); eq(said(202), []);
  // the whole way: a new HYPERSPACE on the same cable, the watch notices nothing, says something, and is back
  clearInterval(lap.timer); const s = c.s, real = { ...c.port }; Object.assign(c.port, { stop: async () => {}, send: async () => ({ ok: true }) }); lap.link.stop(); await sleep(50); ok(!s.destroyed, 'the watch doesn\'t know');
  Object.assign(c.port, real); const l2 = await laptop({ watches: known(), cable: c }); const t = clock(); w.send({ t: 'ping' }); await w.closed; eq(c.why, 'broke'); ok(await w.connect()); eq((await w.next('hi')).sec, 1); ok(clock() - t < 1500, `back ${clock() - t} ms after its next word`);
  // TEST MODE off: "off", whatever the session
  l2.test = false; c.on = true; c.sent.length = 0; l2.link.cable.event({ p: ['D', Buffer.from([203, 1]).toString('base64')] }); await until(() => said(203).length, 'off'); eq(said(203), ['off']); l2.stop(); lap.cable.end();
}

// ---------- a watch that was never linked: a row, LINK, 6 digits, its own key ----------
async function firstLink() {
  const lap = await laptop(), c = lap.cable; let digits = '';
  eq(c.hello, 'HSWLAPTOP 1 a1b2c3d4 DEMO');
  let r = lap.row(); eq([r.linked, r.cable, r.found], [false, true, true], 'the cable alone makes a row'); eq(lap.saves.flatMap((x) => x.watches).filter((w) => w.key), []);
  const w = lap.watch({ K: K0, code: (x) => { digits = x; return true; } });
  ok(!(await w.connect()), 'LINK was not pressed here: the zero key opens nothing'); await until(() => lap.cable.why === 'unknown', 'told why'); eq([lap.row().link, lap.row().hsw], [true, false]);
  { const late = lap.link.pair(ID).catch((e) => e.code); lap.link.pairCancel(); eq(await late, 'cancelled'); ok(!(await w.connect()), 'nor after CANCEL'); const p = lap.link.pair(ID).catch((e) => e.code); eq(await lap.link.pair(ID).catch((e) => e.code), 'busy'); eq(lap.link.linking(), true); const other = lap.watch({ id: 'aaaaaa', K: K0 }); ok(!(await other.connect()), 'nor for another watch'); lap.link.pairCancel(); await p; eq(lap.link.linking(), false); }
  const done = lap.link.pair(ID); ok(await w.connect(), 'no key yet: 32 zero bytes'); let hi = await w.next('hi'); eq([hi.sec, hi.lid, hi.host, hi.pages, hi.can], [0, 'a1b2c3d4', 'DEMO', [], { test: 1, mouse: 0, fans: 0 }]);
  w.send({ t: 'ping' }); ok(await w.next('pong')); w.send({ t: 'sub', p: 'todo' }); w.send({ t: 'ms', on: 1 }); w.send({ t: 'act', rid: 1, p: 'sys', a: 'lock' }); await sleep(150);
  eq(w.msgs.map((m) => m.t).filter((t) => !/^pair/.test(t)), [], 'and nothing else is heard'); eq(lap.m.notes, []);
  r = lap.row(); eq([r.bare, r.linked, r.sec], [true, false, false]);
  await until(() => digits && (lap.link.state().securing || {}).code === digits, 'the same digits on both'); // (not a trusted Wi-Fi: not needed)
  eq(lap.saves.flatMap((x) => x.watches).filter((x) => x.key), [], 'nothing kept before both said yes'); ok(!lap.link.secureAnswer(true, '000000') || digits === '000000'); ok(lap.link.secureAnswer(true, digits)); eq(await done, { ok: true });
  await w.closed; ok(!(await lap.watch({ K: K0 }).connect()), 'one attempt'); const e = lap.saves.at(-1).watches[0]; ok(/^[0-9a-f]{64}$/.test(e.key) && e.key !== K0 && e.k2 === '' && e.k2new === w.pending && e.old === false, 'a key nobody was told, the old road shut');
  { // it broke off right after both said yes, and HYPERSPACE was closed: the new key is on disk, also with no older one, and opens
    const l2 = await laptop({ watches: [e] }), w2 = l2.watch({ K: K0, pending: w.pending }); ok(await w2.connect()); eq((await w2.next('hi')).sec, 1); eq(l2.saves.at(-1).watches[0].k2, w2.K2); await w2.close(); l2.stop(); }
  ok(await w.connect()); hi = await w.next('hi'); eq([hi.sec, hi.can], [1, { test: 1, mouse: 1, fans: 1 }]); ok(hi.pages.some((p) => p.id === 'fans') && hi.pages.some((p) => p.id === 'todo'), 'TEST MODE: the pages are there with every other switch off');
  eq(lap.saves.at(-1).watches[0].k2, w.K2); r = lap.row(); eq([r.linked, r.secure, r.cable, r.sec, r.fw, r.battery], [true, true, true, true, '0.1.0', 87]);
  // linked: the zero key still opens only the way to a new link, and changes nothing by itself
  const was = JSON.stringify(lap.saves.at(-1)); await w.close(); await until(() => !lap.row().hsw, 'gone'); let said; const z = lap.watch({ K: K0, hi: { name: 'evil', fw: '9.9' }, code: () => new Promise((r) => { said = r; }) });
  ok(lap.row().link, 'a watch that says it is not linked: LINK is there again'); const no = lap.link.pair(ID).then(() => 'made', (x) => x.code); ok(await z.connect()); eq((await z.next('hi')).sec, 0); await sleep(80);
  r = lap.row(); eq([r.linked, r.secure, r.sec, r.name, r.fw], [true, true, false, 'hyperspace', '0.1.0'], 'its record stays as it was');
  await until(() => z.code && (lap.link.state().securing || {}).code, 'digits'); lap.link.secureAnswer(false); eq(await no, 'sec-cancelled'); eq(JSON.stringify(lap.saves.at(-1)), was, 'NO: the old key stays');
  await z.closed; ok(await w.connect(), 'and still opens');
  await w.close(); lap.stop();
}
// ---------- the watch as it is today: linked in the old way (K), no key of its own ----------
async function oldLink() {
  const lap = await laptop({ watches: known('') }), w = lap.watch({ K }); ok(await w.connect()); eq((await w.next('hi')).sec, 0); eq([lap.row().linked, lap.row().hsw, lap.row().sec], [true, true, false]);
  const p = lap.link.secure(ID); await until(() => w.code && (lap.link.state().securing || {}).code === w.code, 'digits'); lap.link.secureAnswer(true, w.code); await p; await w.closed; ok(await w.connect()); eq((await w.next('hi')).sec, 1);
  await w.close(); ok(!(await lap.watch({ K }).connect()), 'from now on K opens nothing'); ok(await until(() => lap.cable.why === 'unknown', 'told why'), 'and the watch learns why');
  ok(!(await lap.watch({ K2: seq(99) }).connect())); lap.stop();
}
// ---------- the zero key on Wi-Fi: not one byte back ----------
async function neverOnWifi() {
  const lap = await laptop({ watches: known() }); lap.trusted = true; lap.pagesOn = true;
  for (const id of [ID, 'aaaaaa']) eq(await new Promise((r) => { const s = net.connect({ port: lap.port, host: '127.0.0.1' }); let n = 0; s.on('data', (d) => { n += d.length; }); s.on('error', () => {}); s.on('close', () => r(n)); const e = C.pair(); s.write(Buffer.concat([Buffer.from(`GET /hsw1?id=${id} HTTP/1.1\r\nHost: 127.0.0.1:${lap.port}\r\nConnection: Upgrade\r\nUpgrade: hsw1\r\n\r\n`), C.frame(C.m1(Buffer.alloc(32), id, e.pub, Buffer.alloc(16, 7)))])); }), 0);
  // the real watch is on Wi-Fi with its key: somebody on the cable without one does not push it out
  const real = patient(createWatch({ port: lap.port, id: ID, K2 })); await real.connect(); let hi = await real.next('hi'); eq([hi.can, hi.lid], [{ test: 0, mouse: 0, fans: 0 }, undefined]); ok(!hi.pages.some((p) => p.id === 'fans'));
  const z = lap.watch({ K: K0 }); ok(!(await z.connect())); ok(real.open && lap.row().sec); eq(await lap.link.pair(ID).catch((e) => e.code), 'has-key');
  // on Wi-Fi: mouse and fans only with their switch, checked at every message
  real.send({ t: 'ms', on: 1 }); eq(await real.next('ms'), { t: 'ms', ok: 0, m: NO_CONTROL }); real.send({ t: 'ms', o: [['m', 5, 5]] }); eq((await real.act('fans', 'mode', 'max')).ok, 0); eq((await real.act('buttons', 'run', '4f1c09ae')).ok, 0, 'ONE-TAP buttons too'); ok(!lap.s.calls.some((x) => x[0] === 'button') && !hi.pages.some((p) => p.id === 'buttons')); real.send({ t: 'sub', p: 'fans' }); eq((await real.next('page')).err, NO_CONTROL); eq([lap.m.ops, lap.fan.saves], [[], 0]);
  lap.control = lap.m.allow.wifi = true; lap.link.control(); hi = await real.next('hi'); eq(hi.can, { test: 0, mouse: 1, fans: 1 }, 'told at once'); ok(hi.pages.some((p) => p.id === 'buttons')); eq((await real.act('buttons', 'run', '4f1c09ae')).ok, 1); real.send({ t: 'ms', on: 1 }); eq((await real.next('ms')).ok, 1); real.send({ t: 'ms', o: [['d', 'l'], ['m', 5, 5]] }); await until(() => lap.m.ops.length === 2, 'moved');
  lap.control = lap.m.allow.wifi = false; real.send({ t: 'ms', o: [['m', 9, 9]] }); await until(() => lap.m.ops.length >= 3, 'let go'); await sleep(60); eq(lap.m.ops, [['d', 'l'], ['m', 5, 5], 'REL'], 'switched off: the very next message counts for nothing, and the button is let go'); lap.link.control();
  // the same watch on the cable: the newer connection takes over
  const w = lap.watch({ K2 }); ok(await w.connect()); ok((await w.next('hi')).sec); await until(() => !real.open, 'the other one is shut'); ok(!real.open && lap.row().cable); await w.close(); lap.stop();
}
// ---------- the road itself ----------
async function theRoad() {
  const lap = await laptop({ watches: known() }), c = lap.cable, w = lap.watch({ K2 }); await w.connect(); await w.next('hi');
  w.send({ t: 'sub', p: 'laptop' }); const p = await w.next('page'); ok(p.items.length > 3 && !p.err); ok(c.most > 0 && c.most <= Cable.WINDOW, `never more than ${Cable.WINDOW} on the way (${c.most})`);
  // a watch that takes nothing: the laptop waits with the rest, and goes on when it does
  c.ack = false; await sleep(60); c.s.took(); await sleep(20); c.most = 0; for (const id of ['notes', 'ops', 'hw', 'cal']) { w.send({ t: 'sub', p: id }); await sleep(80); } await until(() => c.most > 1500, 'full'); ok(c.most <= Cable.WINDOW && c.most > 1500, 'full'); await sleep(80); const had = w.msgs.length; await sleep(80); eq(w.msgs.length, had);
  c.ack = true; const kick = setInterval(() => c.s && c.s.took(), 5); ok(await w.next('page', 3000, (x) => x.id === 'cal'), 'then the rest, in order and whole'); clearInterval(kick);
  // a packet of another session, and rubbish: nothing happens
  lap.link.cable.event({ p: ['D', Buffer.from([99, 1, 2, 3]).toString('base64')] }); for (const e of [null, {}, { p: ['Z', ''] }, { p: ['D', ''] }, { p: ['O', 'AAAA'] }, { p: ['A', 'AAAA'] }, { p: ['B', Buffer.from('HSWCABLE 1 nope').toString('base64')] }]) lap.link.cable.event(e);
  w.send({ t: 'ping' }); ok(await w.next('pong'), 'still there');
  // a changed byte ends it
  c.up('D', Buffer.concat([Buffer.from([c.sid]), C.frame(Buffer.alloc(40, 3))])); await w.closed; ok(await w.connect(), 'and a new one starts');
  // a newer session takes over
  await w.next('hi'); const x = lap.watch({ K2 }); ok(await x.connect()); ok(await x.next('hi')); eq(lap.link.hswCount(), { all: 1, up: 1 });
  // the watch goes silent, then is unplugged and comes back
  clearInterval(c.timer); await until(() => !lap.link.cable.here() && lap.link.hswCount().up === 0, 'no B: closed'); c.timer = setInterval(() => c.beat(), 100); await until(() => lap.link.cable.here(), 'back'); ok(await x.connect());
  c.unplug(); await until(() => lap.link.hswCount().up === 0 && !lap.row().cable, 'unplugged'); c.plugged = true; await until(() => lap.link.cable.here(), 'plugged in'); ok(await x.connect() && await x.next('hi'));
  // TEST MODE off: shut at once, the port let go, and nothing opens it again until it is on
  lap.test = false; lap.link.control(); await x.closed; await until(() => c.stops === 1, 'the port is free'); { const { steps, since, ...st } = lap.link.cable.state(); eq(st, { on: false, id: '', fw: '', session: false, left: '', helper: 'up', now: '', why: '', fails: 0 }); eq(c.why, 'off', 'the watch hears why'); } const n = c.starts; await sleep(300); eq(c.starts, n);
  lap.test = true; lap.link.control(); await until(() => lap.link.cable.here(), 'on again'); ok(await x.connect()); lap.stop(); await until(() => c.stops === 2, 'closing the app frees it too');
}
// ---------- at once ----------
async function atOnce() {
  // (the regular look is a minute away here: what comes, comes because of the change)
  const lap = await laptop({ watches: known(), hsw: { tick: 60e3 } }), w = lap.watch({ K2 }); await w.connect(); await w.next('hi'); await w.next('glance');
  lap.s.api.todoSave = undefined; w.send({ t: 'sub', p: 'todo' }); let p = await w.next('page'); const all = (x) => x.items.filter((i) => i.k === 'chk'), one = all(p).find((i) => !i.on && !i.id.startsWith('d:'));
  // ticked on the laptop (its own function), then only the name of what changed is told
  lap.s.phone.phoneTodoOp({ a: 'tick', id: one.id, on: true }); let t0 = clock(); lap.link.touched('todo'); p = await w.next('page'); const ms = clock() - t0; ok(p && ms < 300, `the open page follows in ${ms} ms`); ok(!all(p).some((i) => i.id === one.id && !i.on)); ok(await w.next('glance', 1000), 'and the watch face');
  lap.link.touched('cal'); lap.link.touched('todo'); lap.link.touched('constructor'); await sleep(300); eq(w.msgs.filter((m) => m.t === 'page'), [], 'nothing new: nothing sent');
  w.send({ t: 'sub', p: 'fans' }); await w.next('page'); await lap.fan.fans.mode('max'); t0 = clock(); lap.link.touched('fans'); p = await w.next('page', 1000); ok(p.items.find((i) => i.id === 'max').c === 'l' && clock() - t0 < 300, 'the fans changed on the laptop');
  await w.close(); lap.stop();
}
// ---------- the fans ----------
async function theFans() {
  const lap = await laptop({ watches: known() }), f = lap.fan, w = lap.watch({ K2 }); await w.connect(); await w.next('hi'); w.send({ t: 'sub', p: 'fans' }); let p = await w.next('page');
  eq(p.items, [{ k: 'kv', x: 'CPU fan', s: '2810 rpm', id: 'cpu' }, { k: 'kv', x: 'GPU fan', s: '2790 rpm', id: 'gpu' }, { k: 'kv', x: 'CPU', s: '55 \u00b0C', id: 'ct' }, { k: 'kv', x: 'GPU', s: '48 \u00b0C', id: 'gt' },
    ...[['auto', 'AUTO', 'l'], ['quiet', 'QUIET', 'g'], ['balanced', 'BALANCED', 'g'], ['aggressive', 'COOL', 'g'], ['max', 'MAX', 'g']].map(([id, x, c]) => ({ k: 'btn', id, x, a: 'mode', c })), { k: 'num', id: 'speed', x: 'By hand', v: -1, lo: 0, hi: 100, a: 'set' }], 'as the contract says');
  const last = () => f.calls.filter((c) => c[0] === 'fans.set').at(-1)[1];
  eq((await w.act('fans', 'mode', 'quiet')).ok, 1); eq([last(), f.cfg], [{ mode: 'curve', ...CURVES.quiet }, { mode: 'curve', ...CURVES.quiet }], 'HyperCore first, then the setting'); p = await w.next('page'); eq(p.items.filter((i) => i.c === 'l').map((i) => i.id), ['quiet']);
  eq((await w.act('fans', 'set', 'speed', 45)).m, 'Fans: 45%'); eq(f.cfg, { mode: 'curve', cpu: [[40, 45], [95, 45]], gpu: [[40, 45], [95, 45]] }, 'exactly what the page\'s sliders make'); p = await w.next('page'); eq([p.items.at(-1).v, p.items.filter((i) => i.c === 'l')], [45, []]);
  eq((await w.act('fans', 'mode', 'max')).ok, 1); ok(f.cfg.cpu && f.cfg.mode === 'max', 'always with curves: HARDWARE only follows a complete setting');
  const n = f.saves, c0 = f.calls.length; for (const [a, id, v] of [['mode', 'turbo'], ['mode', 'constructor'], ['mode', 'curve'], ['set', 'speed', 101], ['set', 'speed', -1], ['set', 'speed', '50'], ['set', 'speed', 1.5], ['set', 'speed', null], ['set', 'x', 5], ['fans.set', 'auto']]) eq((await w.act('fans', a, id, v)).ok, 0, `${a} ${id} ${v}`); eq([f.saves, f.calls.filter((c, i) => i >= c0 && c[0] === 'fans.set')], [n, []]);
  f.fail = true; eq((await w.act('fans', 'mode', 'auto')).ok, 0); eq(f.saves, n, 'HyperCore said no: nothing is saved'); f.fail = false;
  f.elevated = false; const r = await w.act('fans', 'mode', 'auto'); eq([r.ok, r.m], [0, 'HYPERSPACE needs admin rights for the fans.']); w.msgs.length = 0; w.send({ t: 'sub', p: 'fans' }); p = await w.next('page'); ok(!p.items.some((i) => i.k === 'btn') && /admin rights/.test(p.items.at(-1).x)); eq(f.saves, n);
  await w.close(); lap.stop();
}
// ---------- the touchpad, over the cable ----------
async function theMouse() {
  const lap = await laptop({ watches: known(), mouse: { silentMs: 600 } }), m = lap.m, w = lap.watch({ K2 }); await w.connect(); await w.next('hi');
  w.send({ t: 'ms', o: [['m', 5, 5]] }); await sleep(40); eq(m.ops, [], 'not open: nothing moves');
  w.send({ t: 'ms', on: 1 }); eq(await w.next('ms'), { t: 'ms', ok: 1 }); eq([m.notes, lap.link.state().watches.length], [['start'], 1]);
  w.send({ t: 'ms', o: [['m', 3, -4], ['m', 2, 0], ['d', 'l'], ['m', 1, 1], ['u', 'l'], ['w', 120, 0], ['d', 'r'], ['u', 'r']] }); await until(() => m.ops.length === 7, 'done'); eq(m.ops, [['m', 5, -4], ['d', 'l'], ['m', 1, 1], ['u', 'l'], ['w', 120, 0], ['d', 'r'], ['u', 'r']], 'in order, moves in a row as one');
  m.ops.length = 0; w.send({ t: 'ms', o: [['d', 'l'], ['d', 'l'], ['u', 'r'], ['m', 9999, -9999], ['m', 0.4, 0], ['m', 0.7, 0]] }); await until(() => m.ops.length === 2, 'clamped'); eq(m.ops, [['d', 'l'], ['m', 301, -300]], 'a press is a press, and no jump across the screen');
  w.send({ t: 'ms', o: [] }); await until(() => m.alive === 1, 'the helper is told the button is really held'); await until(() => m.releases === 1, 'silent: let go'); eq(m.notes.at(-1), 'stop'); eq(m.mouse.active(), false); ok(m.mouse.busy(), 'just left still counts');
  m.ops.length = 0; w.send({ t: 'ms', o: [['m', 1, 0]] }); await until(() => m.ops.length === 1, 'and on it goes'); w.send({ t: 'ms', on: 0 }); await until(() => m.releases === 2, 'closed'); w.send({ t: 'ms', o: [['m', 1, 0]] }); await sleep(40); eq(m.ops.length, 2);
  // whatever is wrong ends it, nothing of that message is done
  for (const bad of [[['m', 1, 1], ['k', 'win']], [['t', 'text']], [['a', 0.5, 0.5, 0]], [['d', 'x']], [['m', 1, null]], [['m', '1', 1]], ['m'], Array(17).fill(['m', 1, 1]), [['m', 1, 1, 1]]]) { m.ops.length = 0; w.send({ t: 'ms', on: 1 }); eq((await w.next('ms')).ok, 1); w.send({ t: 'ms', o: bad }); eq((await w.next('ms')).ok, 0, JSON.stringify(bad).slice(0, 30)); await sleep(5); eq(m.ops.filter((x) => x !== 'REL'), []); }
  // STOP on the laptop, the helper gone, TEST MODE off, a flood
  const open = async () => { w.send({ t: 'ms', on: 1 }); eq((await w.next('ms')).ok, 1); w.send({ t: 'ms', o: [['d', 'l']] }); await until(() => m.ops.at(-1)[0] === 'd', 'held'); return m.releases; };
  { const was = m.guardIs; for (const [g, want] of [['clicks', [['m', 2, 0]]], ['all', []]]) { await open(); w.send({ t: 'ms', o: [['u', 'l']] }); await until(() => m.ops.at(-1)[0] === 'u', 'up'); m.ops.length = 0; m.guardIs = g; w.send({ t: 'ms', o: [['d', 'l'], ['u', 'l'], ['m', 2, 0]] }); await until(() => m.ops.length >= 1, 'heard'); await sleep(40); eq(m.ops.filter((o) => o !== 'REL'), want, `the watch can't click for itself (${g})`); m.guardIs = was; } eq((await w.next('ms')).m, 'Not while a watch is being linked'); }
  let r = await open(); m.mouse.stop(); eq((await w.next('ms')).m, 'Stopped on the laptop'); await until(() => m.releases > r, 'let go');
  r = await open(); m.dead = true; w.send({ t: 'ms', o: [['m', 1, 1]] }); eq((await w.next('ms')).ok, 0); m.dead = false; await until(() => m.releases > r, 'let go');
  // (its clock stands still meanwhile: 400 messages at once stay a flood however slowly this computer hands them over)
  r = await open(); m.stand = clock(); for (let i = 0; i < 400; i++) w.send({ t: 'ms', o: [['m', 1, 0]] }); eq((await w.next('ms', 5000)).m, 'Too fast for the laptop'); m.stand = 0; await until(() => m.releases > r, 'let go');
  m.up = false; w.send({ t: 'ms', on: 1 }); eq((await w.next('ms')).ok, 0); m.up = true; m.other = true; w.send({ t: 'ms', on: 1 }); eq((await w.next('ms')).m, 'A phone is using the mouse'); m.other = false;
  r = await open(); await w.close(); await until(() => m.releases > r, 'the cable session ends: let go'); await w.connect(); await w.next('hi');
  { const f = await laptop({ watches: known() }), x = f.watch({ K2 }); await x.connect(); await x.next('hi'); x.send({ t: 'ms', on: 1 }); await x.next('ms'); x.send({ t: 'ms', o: [['d', 'l']] }); await until(() => f.m.ops.length === 1, 'held'); await f.link.forget(ID); await until(() => f.m.ops.at(-1) === 'REL', 'FORGET: let go'); f.stop(); } r = await open(); lap.test = m.allow.cable = false; lap.link.control(); await w.closed; await until(() => m.releases > r, 'TEST MODE off: let go');
  // a slow helper: moves melt together, clicks keep their place
  const s = pretendMouse(); s.slow = 60; const h = s.mouse.open({ name: 'w', cable: true, ended: () => {} }).id; for (let i = 0; i < 20; i++) s.mouse.steps(h, i === 10 ? [['d', 'l'], ['u', 'l']] : [['m', 1, 0]]); await until(() => s.ops.filter((o) => o[0] === 'm').reduce((n, o) => n + o[1], 0) === 19, 'all of it arrives'); ok(s.calls <= 4, `${s.calls} calls`); eq(s.ops.map((o) => o[0]).join('').replace(/m+/g, 'm'), 'mdum');
  s.mouse.close(h); lap.stop();
}
// ---------- one at a time: the watch and a phone (the real phone-mouse.js) ----------
async function onePointer() {
  let on = true; const m = { ops: [] }, sockets = []; let watch = null;
  const phone = phoneMouse({ enabled: () => true, coreUp: () => true, valid: () => true, other: () => watch.active(), inject: async (o, admin, keys) => { m.ops.push(o); eq([admin, keys], [false, false]); }, release: async () => { m.ops.push('REL'); }, alive: async () => {} });
  watch = watchMouse({ allowed: () => on, coreUp: () => true, others: () => !!phone.state().who, serial: phone.serial, inject: async (o) => { m.ops.push(o); }, release: async () => { m.ops.push('REL'); }, alive: async () => {} });
  const sign = () => { const s = new (require('events').EventEmitter)(); Object.assign(s, { destroyed: false, writableLength: 0, out: [], setNoDelay() {}, setTimeout() {}, resume() {}, write(b) { s.out.push(b); }, end(b) { if (b) s.out.push(b); }, destroy() { s.destroyed = true; } }); sockets.push(s);
    phone.accept({ method: 'GET', headers: { upgrade: 'websocket', connection: 'Upgrade', 'sec-websocket-version': '13', 'sec-websocket-key': 'AAAAAAAAAAAAAAAAAAAAAA==' } }, s, null, { ip: '192.168.1.5', auth: () => ({ hash: 'h', name: 'phone', id: 'i' }) });
    const p = Buffer.from('{"t":"auth","k":"x"}'); s.emit('data', Buffer.concat([Buffer.from([0x81, 0x80 | p.length, 0, 0, 0, 0]), p])); return s; };
  const h = watch.open({ name: 'w', cable: true, ended: () => {} }); ok(h.ok); let s = sign(); ok(/"why":"busy"/.test(Buffer.concat(s.out.filter(Buffer.isBuffer)).toString('latin1')) && !phone.state().who, 'the watch has it: no phone');
  watch.close(h.id); s = sign(); ok(phone.state().who, 'free again'); eq(watch.open({ name: 'w', cable: true, ended: () => {} }), { ok: false, why: 'A phone is using the mouse' }); phone.stop(); ok(watch.open({ name: 'w', cable: true, ended: () => {} }).ok); on = false; watch.stop(); await sleep(20);
}
// ---------- HYPERSPACE itself stands still for a moment ----------
async function aFreeze() {
  // Longer than a watch may be silent: its messages are waiting unread then, and the watch is not to blame.
  const lap = await laptop({ watches: known(), now: Date.now }), c = lap.cable, w = lap.watch({ K2 }); ok(await w.connect()); await w.next('hi');
  for (let i = 0; i < 3; i++) { const e = Date.now() + 700; while (Date.now() < e); await sleep(30); }
  await sleep(400); ok(w.open && lap.link.hswCount().up === 1, 'still connected'); w.send({ t: 'ping' }); ok(await w.next('pong'), 'and heard');
  // really silent, the cable still in: the watch hears "wait", so it comes back at once instead of talking to nobody
  clearInterval(c.timer); await until(() => !w.open, 'told'); eq(c.why, 'wait'); eq([lap.link.cable.state().session, lap.link.cable.here()], [false, null]);
  c.timer = setInterval(() => c.beat(), 100); await until(() => lap.link.cable.here(), 'back'); ok(await w.connect(), 'and in again'); lap.stop();
}
// ---------- what the page is told, "What happened", LOOK AGAIN ----------
async function theStory() {
  const c = createCable(), calls = [], real = c.port.start; let up = false, ready = true; const at = [];
  c.port.start = async (hello, more) => { at.push(clock()); if (!up) throw new Error('core offline'); calls.push(more); return { ...(await real(hello)), now: 'none' }; };
  let took = 0; const cable = Cable.create({ now: clock, port: c.port, on: () => on, hello: () => 'HSWLAPTOP 1 a1b2c3d4 DEMO', ready: () => ready, known: () => [ID], silentMs: 500, quickMs: 30, accept: (s) => { took++; if (took === 2) throw new Error('not yet'); if (took === 3) { s.why = 'unknown'; s.destroy(); } } }); let on = true; c.event = (e) => cable.event(e);
  const words = () => cable.state().steps.map((x) => x.w + (x.n > 1 ? x.n : '')).join(' ');
  eq([cable.state().helper, cable.state().now], ['start', '']); cable.tick(); await until(() => at.length >= 4, 'asked again by itself, not only every 2 s'); up = true; await until(() => cable.state().helper === 'up', 'there'); eq(calls[0], { known: [ID] }, 'which watches are linked here'); eq(cable.state().now, 'none');
  clearInterval(c.timer); for (const why of ['listen', 'silent', 'silent', 'nonsense', '__proto__', 'busy', 'open']) cable.event({ st: 'now', why }); eq(cable.state().now, 'open');
  c.beat(); await until(() => cable.here(), 'B'); const say = async () => { c.dial(ID, Buffer.alloc(74)); const s = c.s; await until(() => s.destroyed, 'an answer'); return c.why; };
  const M1 = Buffer.alloc(74); c.dial(ID, M1); await until(() => took === 1 && cable.state().session, 'one goes in');
  ready = false; eq(await say(), 'wait', 'not ready'); ready = true; eq(took, 1); eq(await say(), 'wait', 'it broke while taking it'); eq(await say(), 'unknown'); eq([cable.state().why, cable.state().fails], ['key', 2]);
  eq(await cable.look(), true); eq(calls.at(-1), { known: [ID], again: true }); eq(cable.state().why, '');
  const st = cable.state(); eq(words().replace(' found', ''), 'start helper none listen silent busy wait2 key look none', 'What happened'); ok(words().includes(' found')); for (const x of st.steps) { eq(Object.keys(x).sort(), ['at', 'n', 'w']); ok(/^[a-z]+$/.test(x.w)); } ok(!JSON.stringify(st.steps).includes(ID));
  for (let i = 0; i < 60; i++) cable.event({ st: 'now', why: i % 2 ? 'busy' : 'listen' }); eq(cable.state().steps.length, 20, 'the last 20');
  // TEST MODE off while a login comes in: "off". HYPERSPACE closes: "wait"
  took = 0; const s = c.dial(ID, M1); await until(() => cable.state().session, 'in'); cable.joined(); eq(cable.state().steps.at(-1).w, 'in'); on = false; const sid = s.sid; cable.event({ p: ['O', Buffer.concat([Buffer.from([sid + 1]), Buffer.from(ID), M1]).toString('base64')] }); await until(() => c.sent.some(([t, b]) => t === 'C' && b[0] === sid + 1 && b.toString('latin1', 1) === 'off'), 'off');
  cable.tick(); await until(() => c.stops === 1, 'free'); eq(c.why, 'off'); on = true; cable.tick(); await until(() => c.on, 'on'); c.beat(); await until(() => cable.here(), 'B'); took = 0; c.dial(ID, M1); await until(() => cable.state().session, 'in'); { const was = c.port.start; let n = 0; c.port.start = async () => { n++; throw new Error('hsw.cable.start timed out'); }; cable.tick(); await until(() => n === 1, 'asked'); await sleep(30); ok(cable.state().session && cable.here() && cable.state().helper === 'up', 'a late answer ends nothing'); c.port.start = was; }
  cable.off('wait'); await until(() => c.stops === 2, 'closed'); eq(c.why, 'wait', 'said before the port is let go');
  // an older helper: said so, asked once a minute
  up = true; c.port.start = async () => { at.push(0); throw new Error('unknown command hsw.cable.start'); }; const n = at.length; cable.tick(); await until(() => cable.state().helper === 'old', 'old'); cable.tick(); await sleep(100); eq(at.length, n + 1); c.end();
}
// ---------- the copy without a window hands over to the full app ----------
async function handOver() {
  // one port, one watch, one watch.json. A second copy that asks while the first has the port gets "busy", as from HyperCore.
  const c = createCable(), disk = { laptopId: 'a1b2c3d4', watches: known() }; let owner = null, two = 0;
  const copy = async (name) => { let l = null, want = false; const port = {
      start: async (hello) => { want = true; if (owner && owner !== name) return { on: true, open: false, now: 'busy' }; if (!owner) { owner = name; c.event = (e) => l.cable.event(e); return { ...(await c.port.start(hello)), now: 'listen' }; } return { on: true, open: true }; },
      stop: async () => { want = false; if (owner !== name) return; await c.port.stop(); owner = null; }, send: async (x) => { if (owner !== name) { two++; return { ok: false }; } return c.port.send(x); } };
    const s = sampleApi(), pages = createPages({ phone: watchPhone({ api: s.api, phone: () => s.phone }), numbers: sampleNumbers });
    l = Link.create({ bind: '127.0.0.1', httpPort: 0, httpTries: 1, helloPort: 0, beaconPort: 1, beaconEvery: 1e6, targets: () => [], addrOk: () => false, trusted: () => false, hostname: 'DEMO', load: () => JSON.parse(JSON.stringify(disk)), save: (d) => Object.assign(disk, JSON.parse(JSON.stringify(d))),
      cable: { port, on: () => true, limits: { now: clock, silentMs: 2000 } }, hsw: { pages, testOn: () => true, numbers: sampleNumbers, app: () => name, tick: 50, handshakeMs: 30e3 } });
    await l.start(); l.cable.tick(); l.timer = setInterval(() => l.cable.tick(), 100); return l; };
  const a = await copy('server'); await until(() => a.cable.here(), 'B'); const w = patient(createWatch({ cable: c, id: ID, K2 })); ok(await w.connect()); eq((await w.next('hi')).app, 'server');
  const b = await copy('full'); await until(() => b.cable.state().now === 'busy', 'the new copy waits its turn'); ok(w.open, 'and takes nothing away');
  const t0 = clock(); clearInterval(a.timer); a.stop(); await w.closed; eq(c.why, 'wait', 'the old copy says: come back'); await until(() => owner === 'full', 'the port changed hands'); await until(() => b.cable.here(), 'B'); ok(await w.connect(), 'the same key opens'); eq((await w.next('hi')).app, 'full'); ok(clock() - t0 < 3000, `within ${clock() - t0} ms`); eq([owner, two], ['full', 0], 'never two at once'); eq(a.cable.state().session, false);
  clearInterval(b.timer); b.stop(); await until(() => !owner, 'free'); c.end();
}
// ---------- the switches in main.js ----------
async function theSwitches() {
  const s = sampleApi(), cable = createCable(), m = pretendMouse(), config = {}; let held = false, saved = 0;
  const T = { http: 1, hello: 1, beacon: 1, watch: 1, trust: 0, ran: [], link: { httpPort: 0, helloPort: 0 }, phone: watchPhone({ api: s.api, phone: () => s.phone }), numbers: sampleNumbers, mouse: m.mouse, fans: pretendFans().fans, controlled: () => held, cable: { port: cable.port }, hsw: { tick: 50 }, noEncrypt: true };
  const dir = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'hs-cable-')), api = require('./main.js').register({ dataDir: dir, app: null, config, saveConfig: () => { saved++; }, shared: {}, snapshot: false, watchTest: T, broadcast: () => {} });
  let st = await api.watchState(); eq(st.switches, { pages: false, wifi: false, test: true, control: false, mouse: true }, 'TEST MODE is on to begin with, everything else off');
  held = true; for (const k of ['pages', 'wifi', 'control', 'test']) eq((await api.watchSwitch(k, true)).code, 'controlled', 'a watch that has the mouse can\'t click a switch on'); eq([(await api.watchPair(ID)).code, (await api.watchSecure(ID)).code, (await api.watchSecureAnswer(true, '1')).code], ['controlled', 'controlled', 'controlled']);
  ok((await api.watchSwitch('test', false)).ok, 'off always works'); held = false; eq([config.watch, saved], [{ test: false }, 1]); ok((await api.watchSwitch('test', true)).ok); eq((await api.watchSwitch('__proto__', true)).ok, false); ok((await api.watchMouseStop()).ok); eq(config.watch.mouse, false, 'STOP stays'); eq([T.mouseOn(true), T.mouseOn(false)], [false, false]); T.unplugged(); eq([config.watch.mouse, T.mouseOn(true), T.mouseOn(false)], [false, true, false], 'on the cable a STOP lasts until it is unplugged, on Wi-Fi until it is allowed again'); ok((await api.watchMouseStop()).ok); eq(T.mouseOn(true), false, 'STOP again'); T.unplugged(); held = true; eq((await api.watchSwitch('mouse', true)).ok, false); held = false; ok((await api.watchSwitch('mouse', true)).ok); eq(config.watch, { test: true, mouse: true }); T.unplugged(); eq(config.watch, { test: true, mouse: true }); ok((await api.watchLook()).ok, 'LOOK AGAIN');
  eq(T.guard(), ''); await api.watchFront(true); eq(T.guard(), 'clicks'); await api.watchFront(false); eq(T.guard(), '');
  st = await api.watchState(); eq([st.cable.on, st.mouse], [true, null]);
  // a test run without a pretend cable has none, whatever the app offers: no real port is ever looked for
  const asked = []; const other = require('./main.js').register({ dataDir: dir, app: null, config: {}, shared: { cable: { start: async () => { asked.push('start'); }, stop: async () => {}, send: async () => {}, listen: () => asked.push('listen') } }, snapshot: true, broadcast: () => {} }); eq((await other.watchState()).off, true); await sleep(50); eq(asked, []);
  { // what is on disk: which chip, cable only, forgotten; no key in it as plain text
    const f = require('path').join(dir, 'w.json'), safe = { isEncryptionAvailable: () => true, encryptString: (x) => Buffer.from(x).reverse(), decryptString: (b) => Buffer.from(b).reverse().toString() }, store = require('./main.js').makeStore(f, () => safe, 'win32');
    store.save({ laptopId: 'a1b2c3d4', watches: [{ id: ID, key: K, k2: K2, chip: CHIP, air: false }, { id: 'aaaaaa', key: '', chip: CHIP2, forgot: true }, { id: 'bbbbbb', key: K, k2: K2 }] }); const l = store.load().watches; eq(l.map((x) => [x.chip, x.air, x.forgot, x.k2]), [[CHIP, false, undefined, K2], [CHIP2, undefined, true, ''], [undefined, undefined, undefined, K2]]); ok(!require('fs').readFileSync(f, 'utf8').includes(K2)); }
  cable.end(); require('fs').rmSync(dir, { recursive: true, force: true });
}

(async () => {
  try { await Promise.all([byItself(), whileLocked(), lostSession(), firstLink(), oldLink(), neverOnWifi(), theRoad(), atOnce(), theFans(), theMouse(), onePointer(), theSwitches(), theStory(), handOver()]); await aFreeze(); // (alone: it freezes everything)
   console.log(`watch cable: ${checks} checks, all passed`); process.exit(0); } catch (e) { console.error(`watch cable: FAILED after ${checks} checks\n`, e); process.exit(1); }
})();
