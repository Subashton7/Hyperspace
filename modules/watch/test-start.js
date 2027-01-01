// WATCH module: from "HYPERSPACE starts" to "the watch is connected by cable", with a pretend HyperCore that is as slow as the real one
// was on a busy laptop: 12 s to read its own file, 2 min 25 s to get the fan hardware. Everything runs 20 times faster than that.
// It drives the real src/core.js, link.js, cable.js and hsw.js. NOTHING is started: child_process is replaced before core.js is loaded.
//   node modules/watch/test-start.js                 (about 10 s)
//   OLD=<folder with an older src/ and modules/watch/> node modules/watch/test-start.js     also times that one ("before")
'use strict';
const assert = require('assert'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), cp = require('child_process');
const FAST = 20, HASH = 12000 / FAST, HUB = 145000 / FAST;

// ---------- no program is ever started ----------
let launch = () => null; const started = []; // started = ['task' | 'uac' | 'limited', ...]
cp.execFile = (file, args, opt, done) => {
  const a = args.join(' ');
  if (/schtasks/i.test(file) && /\/query/.test(a)) return void setImmediate(done, world.task ? null : new Error('no task'), '', '');
  if (/schtasks/i.test(file) && /\/run/.test(a)) { started.push('task'); const c = JSON.parse(fs.readFileSync(world.core.connFile, 'utf8')); launch('task', c.port, c.token); return void setImmediate(done, null, '', ''); }
  if (/powershell/i.test(file) && /-Verb RunAs/.test(a)) { started.push('uac'); const m = /'--port','(\d+)','--token','([0-9a-f]+)'/.exec(a); launch('uac', +m[1], m[2]); return void setImmediate(done, null, '', ''); }
  throw new Error('this test starts nothing: ' + file);
};
cp.spawn = (file, args) => { started.push('limited'); launch('limited', +args[1], args[3]); return { on() {} }; };
let world = { task: true, core: null };

const { createCable, createWatch } = require('./sim-hsw.js'), { sampleApi, sampleNumbers } = require('./sim-data.js'), watchPhone = require('../../src/watch-phone.js'), { createPages } = require('./pages.js');
const { Core } = require('../../src/core.js');
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 60000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out waiting for: ' + what); await sleep(5); } }
const seq = (a) => Buffer.from(Array.from({ length: 32 }, (_, i) => a + i)).toString('hex');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-start-')), exe = path.join(dir, 'pretend.exe'); fs.writeFileSync(exe, 'not a program');
const EXE = require('crypto').createHash('sha256').update('not a program').digest('hex').toUpperCase();
const WAITS = { task: 10000 / FAST, admin: 15000 / FAST, plain: 10000 / FAST, greet: 90000 / FAST, settings: 360000 / FAST };

// ---------- the pretend HyperCore ----------
// kind 'new': hello at once, the cable at once, the rest when the hardware is there. 'old': all of it one after the other.
function helper(kind, port, token, { hash = HASH, hub = HUB, sum = EXE, mute = false, cable = null, log = [] } = {}) {
  const s = net.connect(port, '127.0.0.1'), h = { sock: s, gone: false, log, begun: false }, line = []; let buf = '', ready = false, reading = kind === 'new';
  const say = (o) => { if (!h.gone) s.write(JSON.stringify(o) + '\n'); }, hello = (more) => { h.begun = true; say({ hello: token, elevated: true, pid: 1, version: 3, path: 'pretend', user: 'me', ...more }); };
  s.on('error', () => {}); s.on('close', () => { h.gone = true; if (cable && cable.owner === h) { cable.owner = null; cable.port.stop(); } });
  const does = async (m) => {
    if (!/^hsw\.cable\./.test(m.cmd)) { log.push(m.cmd); return say({ id: m.id, ok: true, data: { cmd: m.cmd } }); }
    if (cable.owner && cable.owner !== h) return say({ id: m.id, ok: true, data: { on: true, open: false, now: 'busy' } });
    cable.owner = h; cable.event = (e) => say({ ev: 'hsw.cable', data: e });
    const r = m.cmd.endsWith('start') ? await cable.port.start(m.args.hello) : m.cmd.endsWith('send') ? await cable.port.send(m.args.p) : (await cable.port.stop(), {});
    say({ id: m.id, ok: true, data: { ...r, ...(kind === 'new' && m.cmd.endsWith('start') ? { now: 'listen' } : {}) } });
  };
  const eat = () => { let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (kind === 'new' && !ready && !/^hsw\.cable\./.test(m.cmd)) line.push(m); else does(m); } };
  s.on('data', (d) => { buf += d; if (reading) eat(); });
  s.on('connect', async () => {
    if (mute) return;
    if (kind === 'new') { hello({ version: 4, hashLater: true }); setTimeout(() => say({ ev: 'core.hash', data: { hash: sum } }), hash); setTimeout(() => { ready = true; for (const m of line.splice(0)) does(m); say({ ev: 'core.ready', data: {} }); }, hub); return; }
    await sleep(hash); hello({ hash: sum }); await sleep(hub); reading = true; eat();
  });
  return h;
}

// ---------- one whole start, as src/main.js and the WATCH module do it ----------
async function wholeStart(kind, { CoreOf = Core, LinkOf = require('./link.js') } = {}) {
  started.length = 0; const helpers = [], cable = createCable(), log = [], sent = {};
  launch = (mode, port, token) => { helpers.push(helper(kind, port, token, { cable, log })); };
  const core = world.core = new CoreOf({ exe, dataDir: dir, waits: WAITS }), t0 = Date.now(); let modes = [];
  core.on('online', () => { modes.push(core.status.mode); core.call('fans.set', {}, 20000 / FAST).then(() => core.call('overheat.set', {}, 20000 / FAST)).then(() => { sent.fans = true; }, () => { sent.fans = false; }); });
  const s = sampleApi(), pages = createPages({ phone: watchPhone({ api: s.api, phone: () => s.phone }), numbers: sampleNumbers });
  const link = LinkOf.create({ bind: '127.0.0.1', httpPort: 0, httpTries: 1, helloPort: 0, beaconPort: 1, beaconEvery: 1e6, targets: () => [], addrOk: () => false, trusted: () => false, hostname: 'DEMO',
    load: () => ({ laptopId: 'a1b2c3d4', watches: [{ id: 'c7773f', name: 'w', key: seq(0), k2: seq(32) }] }), save: () => {},
    cable: { on: () => true, port: { start: (hello, more) => core.call('hsw.cable.start', { ...(more || {}), hello }, 5000 / FAST), stop: () => core.call('hsw.cable.stop', {}, 5000 / FAST), send: (p) => core.call('hsw.cable.send', { p }, 5000 / FAST) } },
    hsw: { pages, testOn: () => true, numbers: sampleNumbers, app: () => 'x', handshakeMs: 30e3 } });
  core.on('event', (ev, d) => { if (ev === 'hsw.cable') link.cable.event(d); });
  await link.start(); link.cable.tick(); const tick = setInterval(() => link.cable.tick(), 2000 / FAST);
  const going = core.start({ elevate: true, useTask: true });
  // the watch: as soon as something answers its 'B', it logs in; a second between two tries
  const w = createWatch({ cable, id: 'c7773f', K2: seq(32) }); let took = 0;
  await until(async () => { if (!cable.on) return false; const r = await Promise.race([w.connect(), sleep(2000).then(() => false)]); if (!r) await sleep(1000 / FAST); return r; }, 'the watch is connected'); took = Date.now() - t0;
  await until(() => sent.fans !== undefined, 'the fan settings');
  const out = { took, launches: [...started], modes, helpers: helpers.length, log: [...log], fans: sent.fans, steps: link.cable.state().steps };
  clearInterval(tick); link.stop(); core.stop(); await going; core.server.close(); cable.end(); for (const h of helpers) h.sock.destroy();
  return out;
}
// the same with an older source tree: its fixed waits made as much faster, everything else as it was
function older(root) {
  const f = path.join(root, 'src', 'core.js'), m = new Module(f); m.filename = f; m.paths = [];
  m._compile(fs.readFileSync(f, 'utf8').replace(/waitOnline\((\d+)\)/g, (x, n) => `waitOnline(${n / FAST})`), f);
  return { CoreOf: m.exports.Core, LinkOf: require(path.join(root, 'modules', 'watch', 'link.js')) };
}

const make = () => (world.core = new Core({ exe, dataDir: dir, waits: WAITS }));
async function theRules() {
  // connected but silent: not a second copy as long as it may still say hello; then it is hung up on, before the next one is started
  let hs = []; started.length = 0; let first = null, atSecond = null;
  launch = (mode, port, token) => { if (mode === 'task') { first = helper('old', port, token, { mute: true }); hs.push(first); } else { atSecond = first.gone || world.core.greeting.size === 0; hs.push(helper('new', port, token, { hub: 1 })); } };
  let c = make(), t0 = Date.now(); await c.start({ elevate: true, useTask: true }); ok(Date.now() - t0 >= WAITS.greet - 20, 'it got its time'); eq([started, c.status.mode, atSecond], [['task', 'uac'], 'uac', true]); await until(() => first.gone, 'the silent one is hung up on'); c.stop();
  // nobody comes at all: every way is tried once, then it says so
  started.length = 0; launch = () => {}; c = make(); await c.start({ elevate: true, useTask: true }); eq([started, c.status.state], [['task', 'uac', 'limited'], 'offline']); world.task = false; started.length = 0; await c.start({ elevate: false, useTask: true }); eq(started, ['limited']); world.task = true; c.stop();
  // the task's helper connects only after the admin prompt was tried too: whoever says hello first is it, by its own name; the other is sent away
  started.length = 0; hs = []; const keys = []; launch = (mode, port, token) => { keys.push([port, token]); if (mode === 'task') setTimeout(() => hs.push(helper('new', port, token, { hub: 1 })), WAITS.task + 60); else setTimeout(() => hs.push(helper('new', port, token, { hub: 1 })), 250); };
  c = make(); await c.start({ elevate: true, useTask: true }); eq([started, c.status.mode], [['task', 'uac'], 'task'], 'named after the launch that won'); await until(() => hs.length === 2 && hs[1].gone, 'the second one is sent away'); ok(c.online && !hs[0].gone);
  // a token is good for one hello, also the one of the launch that won
  for (const [port, token] of keys) { const x = helper('new', port, token, { hub: 1 }); await until(() => x.gone, 'refused'); } ok(c.online && !hs[0].gone, 'and nobody takes the connection over'); c.stop();
  // stopped in the middle of a start: that start ends, nothing more is launched, and the helper that comes too late is refused
  started.length = 0; let late = null; launch = (mode, port, token) => { late = [port, token]; }; c = make(); const going = c.start({ elevate: true, useTask: true }); await until(() => late, 'started'); c.stop(); await going; eq([started, c.status.state], [['task'], 'offline']); const x = helper('new', ...late); await until(() => x.gone, 'too late'); eq(c.online, false);
  // the fingerprint comes later: until then no admin set-up is made with this copy, and a wrong one is found out
  for (const [sum, stale] of [[EXE, false], ['0'.repeat(64), true]]) {
    const log = []; launch = (mode, port, token) => hs.push(helper('new', port, token, { hash: 200, hub: 1, sum, log })); c = make(); const seen = []; c.on('status', (s) => { if (s.state === 'online') seen.push(s.stale); });
    await c.start({ elevate: true, useTask: true }); eq(c.status.stale, false); const asked = c.call('regulator.check').then(() => 'done', (e) => e.message); await sleep(80); eq(log, [], 'waits for the fingerprint');
    eq(/older/.test(await asked), stale); eq([c.status.stale, seen, log], [stale, stale ? [false, true] : [false], stale ? [] : ['regulator.check']], 'told once, and only when it is wrong'); c.stop();
  }
  // an older HyperCore, as before: fingerprint in the hello
  launch = (mode, port, token) => hs.push(helper('old', port, token, { hash: 5, hub: 5, sum: '1'.repeat(64) })); c = make(); await c.start({ elevate: true, useTask: true }); await until(() => c.status.stale, 'stale'); eq(c.status.ready, false); await c.call('x'); eq(c.status.ready, true, 'its first answer says it is ready'); c.stop();
  for (const h of hs) h.sock.destroy();
}

(async () => {
  try {
    const say = (name, r) => console.log(`${name}: watch connected after ${(r.took * FAST / 1000).toFixed(0)} s (${r.took} ms here), HyperCore started ${r.launches.length} time${r.launches.length > 1 ? 's' : ''} (${r.launches.join(', ')}), fan settings ${r.fans ? 'sent' : 'NOT sent'}`);
    if (process.env.OLD) say('BEFORE              ', await wholeStart('old', older(path.resolve(process.env.OLD))));
    const mixed = await wholeStart('old'); say('new app, old helper ', mixed); eq([mixed.launches, mixed.modes, mixed.fans], [['task'], ['task'], true], 'the slow one is waited for, no second copy');
    const now = await wholeStart('new'); say('NOW                 ', now); eq([now.launches, now.modes, now.fans, now.log], [['task'], ['task'], true, ['fans.set', 'overheat.set']]);
    ok(now.took < HUB / 2, 'long before the fan hardware is there'); ok(now.steps.some((x) => x.w === 'in'));
    await theRules();
    console.log(`watch start: ${checks} checks, all passed`); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0);
  } catch (e) { console.error(`watch start: FAILED after ${checks} checks\n`, e); fs.rmSync(dir, { recursive: true, force: true }); process.exit(1); }
})();
