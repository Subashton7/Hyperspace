// The watch comes back by itself: HyperCore is brought back after it went away (src/core-keeper.js), and what cable.js asks of the port
// really reaches HyperCore (src/watch-port.js). Nothing real is started.   node scripts/test-watch-recover.js
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), { EventEmitter } = require('events');
const keep = require('../src/core-keeper.js'), watchPort = require('../src/watch-port.js'), Cable = require('../modules/watch/cable.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (f, m, ms = 4000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(3)) if (f()) return ok(true, m); ok(false, m); };

class Core extends EventEmitter {
  constructor() { super(); this.status = { state: 'offline', error: null }; }
  is(state, error = null) { this.status = { state, error }; this.emit('status', { ...this.status }); }
}
async function helper() {
  const c = new Core(); let starts = 0, quitting = false; const at = [];
  const k = keep(c, { start: () => { starts++; at.push(Date.now()); c.is('starting'); }, quitting: () => quitting, waits: [10, 10, 20, 40, 80], goodMs: 150 });
  c.is('online'); c.is('offline', 'core exited'); await until(() => starts === 1, 'crashed: started again');
  // far more than three times, and also when it never connected
  for (let i = 2; i <= 9; i++) { c.is('offline', i % 2 ? 'core exited' : 'core did not connect'); await until(() => starts === i, `gone for the ${i}th time: started again`); }
  ok(at[8] - at[7] >= 70, 'less and less often'); c.is('online'); await sleep(220); eq(k.tries(), 0, 'a good while: counted from the start');
  c.is('offline', 'core exited'); c.is('offline', 'core exited'); await until(() => starts === 10, 'again'); await sleep(60); eq(starts, 10, 'said twice: started once');
  c.is('offline', 'core exited'); c.is('online'); await sleep(60); eq(starts, 10, 'it came by itself meanwhile: not a second one');
  c.is('offline', null); await sleep(60); eq(starts, 10, 'HYPERSPACE stopped it: left alone'); c.is('offline', 'HyperCore.exe is missing (an antivirus may have removed it: reinstall HYPERSPACE)'); await sleep(60); eq(starts, 10, 'no program: nothing to start');
  c.is('online'); c.is('offline', 'core exited'); quitting = true; await sleep(60); eq(starts, 10, 'closing: never started again');
}
async function port() {
  const calls = [], w = watchPort(async (cmd, args) => { calls.push([cmd, args]); return { on: true, open: false, now: 'listen' }; });
  const c = Cable.create({ port: w.port, on: () => true, hello: () => 'HSWLAPTOP 1 a1b2c3d4 DEMO', known: () => ['c7773f', 'not an id'], accept: () => {} });
  w.port.listen((e) => c.event(e)); c.tick(); await until(() => calls.length === 1, 'asked');
  eq(calls[0], ['hsw.cable.start', { hello: 'HSWLAPTOP 1 a1b2c3d4 DEMO', known: ['c7773f'] }], 'HyperCore hears which watches are linked');
  await c.look(); eq(calls[1][1].again, true, 'and LOOK AGAIN'); w.event({ st: 'now', why: 'silent' }); eq(c.state().now, 'silent', 'its events arrive'); w.event(null); w.event({ st: 'now', why: 'none' }); eq(c.state().now, 'none', 'a strange one breaks nothing');
  eq(Object.keys(w.port).sort(), ['listen', 'send', 'start', 'stop'], 'a module gets these four and nothing else'); await c.off();
}
function wiring() { // main.js can't run here: that it uses these two, and has no second copy of either
  const m = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  ok(/moduleShared\.cable = watchPort\.port;/.test(m) && /ev === 'hsw\.cable'\) return watchPort\.event\(data\)/.test(m) && !/'hsw\.cable\.start'/.test(m), 'main.js: the port');
  ok(/require\('\.\/core-keeper'\)\(core, \{ start: \(\) => core\.start\(\{ elevate: false,/.test(m) && !/restarts\+\+/.test(m), 'main.js: the helper is brought back, never with an admin prompt');
}
Promise.all([helper(), port(), wiring()]).then(() => { console.log(`watch recovery: ${n} checks, all passed`); process.exit(0); }, (e) => { console.error('FAILED', e.message); process.exit(1); });
