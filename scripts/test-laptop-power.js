// RESTART / POWER OFF (src/laptop-power.js): the rules with a pretend clock and a pretend Windows, the one door to the real Windows call,
// and the phone's road through the real phone server on 127.0.0.1. Nothing real is ever called: child_process.spawn is replaced
// before anything else is loaded, and every call that reaches it counts as a failure.
//   node scripts/test-laptop-power.js        (about 3 s)
'use strict';
const cp = require('child_process');
const REAL = []; for (const k of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) cp[k] = (...a) => { REAL.push([k, ...a]); throw new Error('a test must never start a program'); };
const assert = require('assert'), EventEmitter = require('events'), fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const P = require('../src/laptop-power');
const { Remote } = require('../src/remote');
const ROOT = path.join(__dirname, '..');

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

// a laptop with a clock that only moves when told to
function pretend(more = {}) {
  const t = { m: 1000, w: 1.7e12, tick: null, fired: [], said: [], saves: 0, answer: { ok: true, code: 0 } };
  t.power = P.create({ mono: () => t.m, now: () => t.w, every: (fn) => { t.tick = fn; return () => { t.tick = null; }; }, save: async () => { t.saves++; if (more.save) await more.save(); }, fire: more.noFire ? null : async (k) => { t.fired.push(k); if (t.answer instanceof Error) throw t.answer; return t.answer; }, limits: more.limits });
  t.power.listen((s) => t.said.push(s));
  // seconds go by, a look every quarter of a second
  t.run = async (sec) => { for (let i = 0; i < sec * 4; i++) { t.m += 250; t.w += 250; if (t.tick) t.tick(); if (i % 4 === 0) await settle(); } await settle(); };
  t.ask = (owner = 'A', kind = 'restart', by = 'watch', x = {}) => t.power.ask({ owner, key: owner, by, name: 'w', kind, ...x });
  return t;
}
const LATE = { ok: false, m: 'That was too late. Ask again.' };

async function rules() {
  // the whole way
  let t = pretend(), r = t.ask(); eq([r.ok, r.left, /^[0-9a-f]{8}$/.test(r.id)], [true, 20, true]); eq(t.power.state(), { st: '' }, 'a question is nobody else\'s business'); await settle(); eq(t.said, []);
  eq(t.power.go('A', r.id), { ok: true, left: 15 }); await settle(); eq(t.said, [{ st: 'count', k: 'restart', left: 15, by: 'watch', name: 'w' }]); ok(!JSON.stringify(t.said).includes(r.id));
  await t.run(14); eq([t.fired, t.saves, t.power.state().left], [[], 0, 1], '14 s: nothing yet'); await t.run(1.5); eq([t.saves, t.fired], [1, ['restart']], 'at zero: the pages save first, then once'); eq(t.said.at(-1).st, 'now');
  eq(t.power.stop('laptop').ok, false, 'too late to stop'); eq(t.ask('B').ok, false); await t.run(29); eq(t.power.state().st, 'now'); await t.run(2); eq([t.power.state().bad, /holding it back/.test(t.power.state().m)], [1, true], 'still on after 30 s: said'); eq(t.fired, ['restart'], 'and not tried again');
  await t.run(1); t.m += 120e3; eq(t.power.state(), { st: '' }, 'old news goes away');
  // the pages: slow, failing, never answering
  for (const save of [() => new Promise(() => {}), async () => { throw new Error('x'); }]) { t = pretend({ save }); r = t.ask('A', 'off'); t.power.go('A', r.id); await t.run(19); eq(t.fired, ['off'], 'a page that hangs doesn\'t stop it'); }
  { let go; t = pretend({ save: () => new Promise((f) => { go = f; }) }); r = t.ask(); t.power.go('A', r.id); await t.run(15.25); eq([t.power.state().st, t.fired], ['now', []]); ok(t.power.stop('phone').ok, 'while it saves it can still be stopped'); go(); await t.run(5); eq(t.fired, []); eq(t.power.state().m, 'Stopped on the phone'); }
  // Windows says no
  for (const [a, m] of [[{ ok: false, code: 5 }, 'Windows did not allow it'], [{ ok: false, code: 1115 }, 'Windows is already busy closing'], [{ ok: false, code: 1271 }, 'Windows won\'t do it while the laptop is locked'], [{ ok: false, code: 87 }, 'Windows said no (87). The laptop stays on.'], [new Error('gone'), 'Windows said no. The laptop stays on.'], [undefined, 'Windows said no. The laptop stays on.']]) {
    t = pretend(); t.answer = a; r = t.ask(); t.power.go('A', r.id); await t.run(17); eq(t.power.state(), { st: '', m, bad: 1 }, 'never said it worked'); ok(m.length <= 60);
  }
  t = pretend({ noFire: true }); r = t.ask(); t.power.go('A', r.id); await t.run(17); eq(t.power.state().m, 'Test run: nothing happens to the laptop');

  // the id: once, in time, only for who asked, one try
  t = pretend(); r = t.ask(); t.power.go('A', r.id); eq(t.power.go('A', r.id), LATE, 'used'); t.power.stop('watch'); eq(t.power.go('A', r.id), LATE, 'used, after a stop'); await t.run(20); eq(t.fired, []);
  t = pretend(); r = t.ask(); await t.run(19); eq(t.power.go('A', r.id).ok, true, '19 s'); t = pretend(); r = t.ask(); await t.run(20.5); eq(t.power.go('A', r.id), LATE, 'late'); t = pretend(); r = t.ask(); t.m += 20e3; t.w += 20e3; eq(t.power.go('A', r.id), LATE, 'late, also when no look came in between');
  t = pretend(); r = t.ask(); eq(t.power.go('B', r.id), LATE, 'somebody else with the right id'); eq(t.power.go('A', r.id).ok, true, 'and it did no harm to the question');
  for (const bad of ['', 'zzzzzzzz', undefined, null, 5, {}, ['x'], 'x'.repeat(5000)]) { t = pretend(); r = t.ask(); eq(t.power.go('A', bad), LATE); eq(t.power.go('A', r.id), LATE, 'one wrong try and the question is gone'); }
  t = pretend(); r = t.ask(); const r2 = t.ask('A', 'off'); eq(t.power.go('A', r.id), LATE, 'an older question of his own'); t = pretend(); t.ask(); r = t.ask('A', 'off'); ok(r2.ok && t.power.go('A', r.id).ok); eq(t.power.state().k, 'off');
  // odd questions
  t = pretend(); for (const k of ['', 'sleep', '/f', 'constructor', '__proto__', 5, null, ['off'], { toString: () => 'off' }]) eq(t.ask('A', k).ok, false); eq(t.power.ask(null).ok, false); eq(t.power.ask({ kind: 'off' }).ok, false); eq(t.power.go('A', 'x'), LATE);
  // two at once
  t = pretend(); r = t.ask('A'); eq(t.ask('B', 'off', 'phone'), { ok: false, m: 'Somebody else is asking right now. Try again.' }); ok(t.power.go('A', r.id).ok); eq(t.ask('B').m, 'It is already counting down'); eq(t.ask('A').m, 'It is already counting down'); await t.run(17); eq(t.fired, ['restart'], 'one plan, once');
  // stop from every side; a question can only be taken back by its asker
  for (const [by, m] of [['watch', 'Stopped on the watch'], ['phone', 'Stopped on the phone'], ['laptop', 'Stopped on the laptop'], ['<b>', 'Stopped on the laptop']]) { t = pretend(); r = t.ask(); t.power.go('A', r.id); await t.run(5); ok(t.power.stop(by).ok); await settle(); eq(t.said.at(-1), { st: '', m }); eq(t.power.stop(by).ok, false, 'nothing left to stop'); await t.run(60); eq(t.fired, []); }
  t = pretend(); r = t.ask(); eq(t.power.stop('phone', 'B').ok, false); ok(t.power.stop('watch', 'A').ok); eq(t.power.go('A', r.id), LATE);
  // the asker leaves
  const told = []; t = pretend(); r = t.ask('A', 'off', 'watch', { ended: (m) => told.push(m) }); t.power.gone('B'); eq(t.power.go('A', r.id).ok, true); t.power.gone('A'); await t.run(17); eq(t.fired, ['off'], 'a running countdown goes on when he leaves');
  t = pretend(); r = t.ask('A', 'off', 'watch', { ended: (m) => told.push(m) }); t.power.gone('A', 'Switched off'); eq(t.power.go('A', r.id), LATE); t.ask('A', 'off', 'watch', { ended: (m) => told.push(m) }); await t.run(21); eq(told, ['Switched off', 'Too late. Ask again.'], 'and he is told'); eq(t.power.state(), { st: '' });
  // asking again and again
  t = pretend(); for (let i = 0; i < 6; i++) ok(t.ask('A').ok); eq(t.ask('A').m, 'Too many tries. Wait a minute.'); eq(t.power.go('A', 'x'), LATE); for (const o of ['B', 'C']) for (let i = 0; i < 3; i++) { ok(t.ask(o).ok); t.power.gone(o); } eq(t.ask('D').ok, false, 'also all together'); t.m += 61e3; t.w += 61e3; ok(t.ask('A').ok);

  // never late: sleep, a changed clock, a program that hung
  for (const [what, jump] of [['slept', (x) => { x.m += 8 * 3600e3; x.w += 8 * 3600e3; }], ['slept, with a clock that stood still', (x) => { x.w += 3600e3; }], ['hung for 5 s', (x) => { x.m += 5000; x.w += 5000; }], ['clock forward', (x) => { x.w += 60e3; }], ['clock back', (x) => { x.w -= 60e3; }]]) {
    for (const at of [1, 14.75]) { t = pretend(); r = t.ask(); t.power.go('A', r.id); await t.run(at); jump(t); if (t.tick) t.tick(); await t.run(40); eq([t.fired, t.power.state().bad], [[], 1], `${what} at ${at} s: cancelled`); }
    t = pretend(); r = t.ask(); jump(t); eq(t.power.go('A', r.id), LATE, `${what}: the question is over`);
  }
  { let go; t = pretend({ save: () => new Promise((f) => { go = f; }) }); r = t.ask(); t.power.go('A', r.id); await t.run(15.25); t.m += 3600e3; t.w += 3600e3; go(); await t.run(5); eq(t.fired, [], 'asleep while the pages were saving: cancelled too'); }
  t = pretend(); r = t.ask(); t.power.go('A', r.id); await t.run(3); t.power.cancel('Cancelled: the laptop went to sleep'); await t.run(30); eq(t.fired, []); eq(t.power.state().bad, 1); t.power.cancel('x'); eq(t.power.state().m, 'Cancelled: the laptop went to sleep');
  eq(pretend().power.state(), { st: '' }, 'a new start knows nothing of an old one');
}

// ---------- the one door to Windows ----------
async function door() {
  const good = { app: { isPackaged: true }, env: { SystemRoot: 'C:\\Windows' }, platform: 'win32', argv: ['HYPERSPACE.exe', '--server'] }, ran = [];
  const run = (...a) => { ran.push(a); const c = new EventEmitter(); setImmediate(() => c.emit('exit', 0)); return c; };
  const fire = P.windowsDoor({ ...good, run }); eq(await fire('restart'), { ok: true, code: 0 }); await fire('off');
  eq(ran.map((a) => a.slice(0, 2)), [['C:\\Windows\\System32\\shutdown.exe', ['/r', '/t', '0']], ['C:\\Windows\\System32\\shutdown.exe', ['/s', '/t', '0']]], 'exactly these two, never /f, never a time'); ok(ran.every((a) => !a[2].shell && a[2].windowsHide));
  for (const k of ['', '/f', 'constructor', null, ['off']]) await assert.rejects(fire(k)); eq(ran.length, 2);
  eq(await P.windowsDoor({ ...good, run: () => { const c = new EventEmitter(); setImmediate(() => c.emit('exit', 5)); return c; } })('off'), { ok: false, code: 5 }); await assert.rejects(P.windowsDoor({ ...good, run: () => { const c = new EventEmitter(); setImmediate(() => c.emit('error', new Error('missing'))); return c; } })('off'));
  // every kind of test run: there is no call at all, not even one that would say no
  const not = [{ app: { isPackaged: false } }, { app: null }, { app: undefined }, { app: {} }, { app: { isPackaged: 'yes' } }, { platform: 'linux' }, { env: null }, { argv: null }, { argv: ['x', '--user-data-dir=C:\\t'] }, ...['HS_SNAPSHOT', 'HS_SERVER', 'CLAUDECODE', 'HS_USERDATA', 'HS_WATCH_TEST'].map((k) => ({ env: { [k]: '1' } }))];
  for (const x of not) eq(P.windowsDoor({ ...good, ...x, run }), null, JSON.stringify(x)); eq(P.windowsDoor({ run }), null); eq(P.windowsDoor(), null); eq(ran.length, 2);
  // even when somebody hands in a pretend "installed app" and forgets the stand-in, the running program itself is looked at
  await assert.rejects(P.windowsDoor(good)('off'), /not in a test run/); eq(REAL, [], 'nothing was started');
  // and nobody else in the app calls it
  const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'vendor') walk(f); } else if (/\.(js|html|ps1)$/.test(e.name) && !/^test/.test(e.name)) files.push(f); } };
  for (const d of ['src', 'modules', 'renderer', 'personal']) if (fs.existsSync(path.join(ROOT, d))) walk(path.join(ROOT, d));
  eq(files.filter((f) => /'shutdown\.exe'|shutdown(\.exe)? \/[srf]|\/[sr]'\s*,\s*'\/t'/.test(fs.readFileSync(f, 'utf8').replace(/^\s*\/\/.*$/gm, ''))).map((f) => path.relative(ROOT, f)), [path.join('src', 'laptop-power.js')], 'one file');
  const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8'), power = fs.readFileSync(path.join(ROOT, 'src/laptop-power.js'), 'utf8');
  ok(!/\/f'/.test(power) && (main.match(/windowsDoor\(/g) || []).length === 1 && main.includes('LaptopPower.windowsDoor({ app })'), 'main.js asks for the door once, with the real app');
  ok(!/moduleShared\.power = [^\n]*(fire|cancel|windowsDoor)/.test(main) && !/remote\.api = \{[\s\S]{0,20000}?laptopPower/.test(main), 'neither the watch module nor the phone\'s ordinary calls get at it');
  const wm = fs.readFileSync(path.join(ROOT, 'modules/watch/main.js'), 'utf8'); ok(/const power = T \? T\.power \|\| null : shared\(\)\.power \|\| null;/.test(wm), 'a test of the watch module only ever has a stand-in');
}

// ---------- the phone's road: the real server ----------
async function phone() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-lp-')), KEY = 'k'.repeat(24), PORT = 7811, called = [];
  const r = new Remote({ root: ROOT, trustFile: path.join(tmp, 't.json'), api: { getState: async () => ({}), power: async () => { called.push('api'); } } });
  let t; const fresh = () => { t = pretend(); r.power = P.phoneDoor(t.power, { valid: (h) => r.phones().some((p) => p.hash === h), auto: () => false }); r.fails.clear(); };
  fresh(); await r.start(PORT, KEY, '127.0.0.1');
  const A = r.trustPhone('127.0.0.1', 'iPhone'), B = r.trustPhone('127.0.0.1', 'Android'), HOST = `127.0.0.1:${PORT}`;
  const post = (key, body, h = {}, method = 'POST', at = '/api/power') => new Promise((res, rej) => { const q = http.request({ host: '127.0.0.1', port: PORT, path: at, method, headers: { Host: HOST, Origin: `http://${HOST}`, 'Content-Type': 'application/json', ...(key ? { 'X-HS-Key': key } : {}), ...h } }, (a) => { let s = ''; a.on('data', (d) => { s += d; }); a.on('end', () => { let j = {}; try { j = JSON.parse(s); } catch {} res([a.statusCode, j]); }); }); q.on('error', rej); q.end(typeof body === 'string' ? body : JSON.stringify(body)); });
  const ask = async (p, k = 'restart') => (await post(p.token, { a: 'ask', k }))[1];
  try {
    // who gets in: a trusted phone, nobody else
    eq((await post('', { a: 'ask', k: 'off' }))[0], 401); eq((await post('x'.repeat(43), { a: 'ask', k: 'off' }))[0], 401, 'a wrong token'); eq((await post(KEY, { a: 'ask', k: 'off' })), [403, { ok: false, error: 'only a trusted phone can do this' }], 'the bare pairing key'); eq((await post(KEY, { a: 'stop' }))[0], 403); eq((await post(KEY, { a: 'state' }))[0], 403);
    for (const h of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { Origin: '' }, { Host: 'evil.example', Origin: 'http://evil.example' }, { 'Content-Type': 'text/plain' }]) eq((await post(A.token, { a: 'ask', k: 'off' }, h))[0], 403, JSON.stringify(h));
    eq((await post(A.token, { a: 'ask', k: 'off' }, {}, 'GET'))[0], 404); eq((await post(A.token, 'x'.repeat(5000)).catch((e) => [e.code === 'ECONNRESET' ? 413 : e.code]))[0], 413, 'too long: told so or simply hung up on');
    for (const b of ['', 'not json', '[]', '5', 'null', '{"a":"go"}', '{"a":"cancel"}', '{"a":"ask","k":"sleep"}', '{"a":"ask","k":["off"]}', '{"a":["ask"],"k":"off"}']) eq((await post(A.token, b))[1].ok, false, b);
    eq(t.power.state(), { st: '' }); eq((await post(A.token, { name: 'power', args: [] }, {}, 'POST', '/api/call'))[1].ok, true); eq(called, ['api'], '(the ordinary calls are another road)'); ok(!Object.hasOwn(r.api, 'laptopPower'));
    // the whole way, and what comes back
    let q = await ask(A); eq(Object.keys(q).sort(), ['id', 'left', 'ok']); eq((await post(A.token, { a: 'state' }))[1], { ok: true, st: '', auto: false }); eq((await post(A.token, { a: 'go', id: q.id }))[1], { ok: true, left: 15 });
    eq((await post(B.token, { a: 'state' }))[1], { ok: true, st: 'count', k: 'restart', left: 15, by: 'phone', name: A.name, auto: false }); eq((await post(A.token, { a: 'go', id: q.id }))[1], LATE, 'the same id again'); eq((await ask(B)).m, 'It is already counting down'); eq((await post(B.token, { a: 'stop' }))[1], { ok: true }, 'the other phone stops it'); await t.run(20); eq(t.fired, []);
    // the wrong phone, a late id, two askers, stop from the laptop and the watch
    q = await ask(A); eq((await post(B.token, { a: 'go', id: q.id }))[1], LATE, 'the id on another phone'); eq((await ask(B)).ok, false, 'one question at a time'); eq((await post(B.token, { a: 'stop' }))[1].ok, false); await post(B.token, { a: 'drop' }); eq((await post(A.token, { a: 'go', id: q.id }))[1].ok, true); await t.run(3); ok(t.power.stop('laptop').ok);
    q = await ask(A); await t.run(21); eq((await post(A.token, { a: 'go', id: q.id }))[1], LATE, 'late'); q = await ask(A); await post(A.token, { a: 'drop' }); eq((await post(A.token, { a: 'go', id: q.id }))[1], LATE, 'let go too early');
    fresh(); q = t.ask('watch:1'); eq((await ask(A)).ok, false); eq((await post(A.token, { a: 'go', id: q.id }))[1], LATE, 'the watch\'s id on the phone'); t.power.go('watch:1', q.id); eq((await post(A.token, { a: 'stop' }))[1].ok, true, 'the phone stops the watch\'s'); await t.run(20); eq(t.fired, []);
    q = await ask(A, 'off'); await post(A.token, { a: 'go', id: q.id }); t.power.stop('watch'); eq((await post(A.token, { a: 'state' }))[1].m, 'Stopped on the watch');
    // forgotten in between
    fresh(); q = await ask(A); r.forgetPhone(A.id); eq((await post(A.token, { a: 'go', id: q.id }))[0], 401, 'FORGET'); eq(t.power.ask({ owner: 'x', by: 'watch', kind: 'off' }).ok, true, 'and its question is gone, nobody waits for it'); eq(t.fired, []);
    // guessing keys ends in the usual lockout, for the right key too
    fresh(); for (let i = 0; i < 30; i++) await post('y'.repeat(43), { a: 'ask', k: 'off' }); eq((await post(B.token, { a: 'ask', k: 'off' }))[0], 429);
    // LIVE FEED: the countdown without a name or an id
    const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8'); ok(main.includes('laptopPower.listen((s) => { const { name, ...say } = s; remote.broadcast(\'laptop-power\', say); });'));
    const sw = fs.readFileSync(path.join(ROOT, 'renderer/sw.js'), 'utf8'), html = fs.readFileSync(path.join(ROOT, 'renderer/phone.html'), 'utf8'); ok(sw.includes('phone-restart.js') && html.indexOf('phone-restart.js') < html.indexOf('phone-ops.js'), 'the phone keeps the new file too');
  } finally { r.stop(); fs.rmSync(tmp, { recursive: true, force: true }); }
}

// ---------- Esc: caught for the whole laptop, so only while it counts, and given back at every ending ----------
async function esc() {
  const set = (over = {}) => {
    const t = pretend(over.t), g = t.g = { fn: null, log: [], refuse: over.refuse }; let last = null;
    class Win extends EventEmitter { constructor(o) { super(); if (over.noWindow) throw new Error('no window'); this.o = o; last = this; this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {}, executeJavaScript: async () => {} }); }
      isDestroyed() { return !!this.dead; } destroy() { if (!this.dead) { this.dead = true; this.emit('closed'); } } isAlwaysOnTop() { return true; } setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} setPosition() {} showInactive() {} loadFile() { return Promise.resolve(); } }
    t.win = () => last; t.view = require('../src/power-window').create({ power: t.power, hidden: () => !!over.hidden, electron: () => ({ BrowserWindow: Win, screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) }, globalShortcut: { register: (k, fn) => { g.log.push('+' + k); if (g.refuse) return false; g.fn = fn; return true; }, unregister: (k) => { g.log.push('-' + k); g.fn = null; }, isRegistered: () => !!g.fn } }) });
    t.start = async () => { const r = t.ask(); await settle(); eq(g.log, [], 'a question catches nothing'); t.power.go('A', r.id); await settle(); if (last) last.webContents.emit('did-finish-load'); return t; };
    return t;
  };
  let t = await set().start(); eq(t.g.log, ['+Escape']); ok(!t.win().o.focusable && t.win().o.x >= 0, 'on the screen, without the keyboard'); t.g.fn(); await settle(); eq([t.power.state().m, t.g.log, t.g.fn, t.view.window()], ['Stopped on the laptop', ['+Escape', '-Escape'], null, null], 'Esc stops it and is given back'); await t.run(20); eq(t.fired, []);
  const free = (what) => eq([t.g.fn, t.g.log], [null, ['+Escape', '-Escape']], `Esc is free again: ${what}`);
  t = await set().start(); t.power.stop('phone'); await settle(); free('stopped elsewhere');
  t = await set().start(); t.power.cancel('x'); await settle(); free('cancelled'); t.view.close();
  t = await set().start(); t.win().destroy(); await settle(); free('its window closed'); eq(t.power.state().m, 'Stopped on the laptop');
  t = await set().start(); t.win().webContents.emit('render-process-gone'); await settle(); free('its window crashed'); await t.run(20); eq(t.fired, []);
  t = await set().start(); t.win().webContents.emit('did-fail-load'); await settle(); free('its page missing'); await t.run(20); eq(t.fired, []);
  t = set(); t.answer = { ok: false, code: 5 }; await t.start(); await t.run(17); free('Windows said no'); eq(t.fired, ['restart']); t.view.close();
  t = await set().start(); await t.run(17); eq(t.power.state().st, 'now'); await new Promise((r) => setTimeout(r, 300)); eq(t.g.log.length, 2, 'given back as soon as Windows has been told'); eq(t.fired, ['restart']); await t.run(31); free('a program holds it back'); t.view.close();
  t = await set({ refuse: true }).start(); eq(t.power.state().st, 'count', 'another program has Esc: STOP is still there'); t.power.stop('laptop'); await settle(); t = await set({ hidden: true }).start(); eq(t.g.log, []); t.power.stop('laptop'); await settle();
  t = await set({ noWindow: true }).start(); await settle(); eq([t.power.state().m, t.g.fn], ['Cancelled: no countdown on the laptop', null], 'no window, no restart');
}

// ---------- main.js itself: its own lines, cut out and run with stand-ins (HYPERSPACE is not started) ----------
async function wiring() {
  const src = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8').replace(/\r\n/g, '\n'), from = src.indexOf("const LaptopPower = require('./laptop-power');"), to = src.indexOf('\nconst addons = liteBoot'); ok(from > 0 && to > from);
  const make = (serverBoot) => {
    const hub = new EventEmitter(), t = { sent: [], opened: [], js: [], order: [], wins: [], view: [], summoned: 0 }; hub.isPackaged = false; hub.getVersion = () => '1';
    class Win extends EventEmitter { constructor(o) { super(); this.o = o; t.opened.push(this); t.wins.push(this); this.webContents = Object.assign(new EventEmitter(), { session: { flushStorageData: () => t.order.push('flush') }, mainFrame: { framesInSubtree: [] }, setWindowOpenHandler() {}, setAudioMuted() {}, executeJavaScript: async () => {}, isDestroyed: () => false, send: (...x) => t.view.push(x) }); }
      static getAllWindows() { return t.wins; } isDestroyed() { return !!this.dead; } destroy() { this.dead = true; t.wins = t.wins.filter((w) => w !== this); this.emit('closed'); } close() { this.destroy(); }
      loadFile() { return Promise.resolve(); } showInactive() { this.shown = true; } show() { throw new Error('never takes the keyboard'); } focus() { throw new Error('never takes the keyboard'); } setAlwaysOnTop() {} setPosition() {} setBounds() {} setMenu() {} moveTop() {} setVisibleOnAllWorkspaces() {} isAlwaysOnTop() { return true; } getBounds() { return { x: 0, y: 0, width: 460, height: 300 }; } }
    const page = new Win({}); t.opened = []; page.webContents.mainFrame.framesInSubtree = ['file:///x/index.html', 'http://127.0.0.1:7788/a', 'https://127.0.0.1.evil.example/', 'https://example.com/'].map((url) => ({ url, executeJavaScript: async (c) => { t.js.push([url, c]); } }));
    const remote = { broadcast: (...x) => t.sent.push(x), phones: () => [{ hash: 'h', name: 'iPhone' }] }, moduleShared = {};
    const names = { require: (m) => require(m.startsWith('./') ? path.join(ROOT, 'src', m) : m), console: { log() {}, warn() {}, error() {} }, app: hub, BrowserWindow: Win, screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }), getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) }, globalShortcut: { register: () => true, unregister() {}, isRegistered: () => true }, remote, moduleShared, config: { startup: {} }, serverState: () => ({ atSignIn: true }), saveThermal: () => t.order.push('fans'), cratePrep: { saveNow: () => t.order.push('crate') }, saveTimer: null, writeConfigNow: () => t.order.push('settings'), serverBoot, win: serverBoot ? null : page, summon: () => { t.summoned++; } };
    t.out = new Function(...Object.keys(names), `${src.slice(from, to)}\nreturn { saveForShutdown, laptopPower };`)(...Object.values(names)); return Object.assign(t, { hub, remote, moduleShared });
  };
  // (a test run, whatever started it)
  const had = process.env.CLAUDECODE; process.env.CLAUDECODE = '1';
  try {
    for (const server of [false, true]) {
      const t = make(server), who = { hash: 'h', name: 'iPhone' }; eq(Object.keys(t.moduleShared.power).sort(), ['ask', 'go', 'gone', 'listen', 'state', 'stop'], 'the module gets no way to Windows'); ok(Object.values(t.moduleShared.power).every((f) => typeof f === 'function'));
      const q = await t.remote.power.call(who, { a: 'ask', k: 'restart' }); ok(q.ok); eq((await t.remote.power.call(who, { a: 'go', id: q.id })).ok, true); await settle(); eq(t.sent[0], ['laptop-power', { st: 'count', k: 'restart', left: 15, by: 'phone' }], 'the news to all phones has no name in it'); eq(t.opened.length, 1, server ? 'a countdown without any other window too (--server)' : 'one countdown window'); eq((await t.remote.power.call(who, { a: 'state' })).auto, true);
      t.hub.emit('before-quit'); await settle(); eq(t.sent.at(-1)[1].m, 'HYPERSPACE was closed', 'closing HYPERSPACE ends it');
      eq(['camp', 'whiteboard', 'nexus'].map((v) => t.moduleShared.showView(v)), [!server, !server, !server]); for (const v of ['watch', 'settings', '', null, '__proto__']) eq(t.moduleShared.showView(v), false);
      eq(t.summoned, server ? 0 : 3); if (!server) { await new Promise((r) => setTimeout(r, 350)); eq(t.view.map((x) => x[2]), ['camp', 'whiteboard', 'nexus']); }
      t.wins = t.wins.filter((w) => !w.dead); await t.out.saveForShutdown(); eq(t.js.map((x) => x[0]), ['file:///x/index.html', 'http://127.0.0.1:7788/a'], 'its own pages are asked to save, strangers\' are left alone'); ok(/beforeunload/.test(t.js[0][1]) && /pagehide/.test(t.js[0][1])); eq(t.order.slice(0, 3), ['fans', 'crate', 'settings']); ok(t.order.includes('flush'));
    }
  } finally { if (had === undefined) delete process.env.CLAUDECODE; else process.env.CLAUDECODE = had; }
  // everything those lines use straight away stands above them in the file
  for (const d of ['const remote = new Remote(', 'const moduleShared = {}', 'const cratePrep = ', 'let saveTimer', 'const serverBoot = ']) { const i = src.indexOf(d); ok(i > 0 && i < from, d); } ok(/for \(const ev of \['suspend', 'resume'\]\) powerMonitor\.on\(ev, \(\) => laptopPower\.cancel\(/.test(src));
}

(async () => {
  try { await rules(); await door(); await esc(); await phone(); await wiring(); eq(REAL, [], 'no program was ever started'); console.log(`laptop power: ${n} checks, all passed`); process.exit(0); } catch (e) { console.error(`laptop power: FAILED after ${n} checks\n`, e); process.exit(1); }
})();
