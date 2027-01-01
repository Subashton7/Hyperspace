// MEMORY module checks. Two parts:
//   node modules/memory/test.js            rules and the background side with a made-up laptop (plain Node)
//   npx electron modules/memory/test.js    also the page and the corner pop-up in HIDDEN windows (show:false), with real clicks
// Nothing real is ever ended: the background side runs in its test mode, which only writes down what it would have done.
const assert = require('assert'), path = require('path'), fs = require('fs'), os = require('os');
const L = require('./logic.js');
const HOUR = L.HOUR, MIN = L.MIN, MB = 1048576, NOW = Date.now();
const ft = (ms) => String((BigInt(Math.round(ms)) + 11644473600000n) * 10000n);
const row = (pid, ppid, name, ageH, cpu = 1000, mb = 250) => [pid, ppid, name + '.exe', ft(NOW - ageH * HOUR), cpu, mb * MB];
const sess = (pid, ageH, o = {}) => ({ pid, sessionId: 'sid-' + pid, procStart: ft(NOW - ageH * HOUR), name: 'Thread ' + pid, status: 'idle', statusUpdatedAt: NOW - 5 * HOUR, entrypoint: 'claude-desktop', hostSessionId: 'local_' + pid, ...o });

// ---------- which threads are offered ----------
{
  const app = row(10, 4, 'claude', 12), one = (s, extra = [], opt = {}) => L.build({ tree: [app, row(20, 10, 'claude', 10), ...extra], sessions: [sess(20, 10, s)], now: NOW, ...opt }).threads[0];
  assert.ok(one({}).can, 'quiet for 5 hours: offered');
  assert.strictEqual(one({ status: 'busy' }).can, false); assert.strictEqual(one({ status: 'busy' }).state, 'working');
  assert.strictEqual(one({ status: 'waiting' }).can, false, 'a question is open');
  assert.strictEqual(one({ status: 'something new' }).can, false, 'an unknown state counts as working');
  assert.strictEqual(one({ statusUpdatedAt: undefined }).can, false, 'no time known: not offered');
  assert.strictEqual(one({ statusUpdatedAt: NOW - HOUR }).can, false, 'only an hour');
  assert.ok(one({ statusUpdatedAt: NOW - 1.1 * HOUR }, [], { quietH: 1 }).can, 'follows the setting');
  assert.strictEqual(one({ entrypoint: 'cli', hostSessionId: undefined }).why, 'open in a terminal');
  assert.strictEqual(one({}, [row(30, 20, 'node', 9)]).why, 'still running node');
  assert.ok(one({}, [row(30, 20, 'conhost', 9)]).can, 'its own console window is not a job');
  assert.strictEqual(one({}, [], { shield: ['t:sid-20'] }).why, 'on your never-touch list');
  assert.strictEqual(one({}, [row(31, 30, 'python', 8), row(30, 20, 'bash', 9)]).helpers, 2, 'helpers of helpers count');
  // an old record whose number was given to another program
  assert.strictEqual(L.build({ tree: [app, row(20, 10, 'claude', 3)], sessions: [sess(20, 10)], now: NOW }).threads.length, 0, 'another start time');
  assert.strictEqual(L.build({ tree: [app, row(20, 10, 'node', 10)], sessions: [sess(20, 10)], now: NOW }).threads.length, 0, 'another program');
  // a parent number that was reused by a younger program is not the parent
  assert.ok(one({}, [row(30, 20, 'node', 11)]).can, 'older than its "parent": not its helper');
}

// ---------- leftovers ----------
{
  const app = row(10, 4, 'claude', 12), owners = new Map(), look = (tree, h, opt = {}) => L.build({ tree, sessions: opt.s ? [opt.s] : [], owners, now: NOW + h * HOUR, ...opt });
  const eng = row(20, 10, 'claude', 10), s = sess(20, 10, { name: 'Landing page' }), py = (cpu) => row(30, 25, 'python', 9, cpu, 96), sh = row(25, 20, 'bash', 9, 50, 8);
  // one look a minute, like the app
  const until = (from, to, cpu) => { let v; for (let h = from; h <= to + 1e-9; h += 1 / 60) v = look([app, py(cpu(h))], h); return v; };
  look([app, eng, sh, py(1000)], 0, { s });
  assert.strictEqual(until(1 / 60, 0.1, () => 1000).leftovers.length, 0, 'just orphaned: not yet');
  assert.strictEqual(until(0.1, 0.9, (h) => 1000 + h * HOUR * 0.05).leftovers.length, 0, 'busy');
  assert.strictEqual(until(0.92, 1.5, () => 400000).leftovers.length, 0, 'was busy 36 minutes ago');
  const kept = new Map([...owners].map(([k, o]) => [k, { ...o }]));
  assert.strictEqual(look([], 1.52).leftovers.length, 0); assert.strictEqual(owners.size, 1, 'one missed answer forgets nothing');
  const l = until(1.53, 2, () => 400000).leftovers;
  assert.strictEqual(l.length, 1); assert.strictEqual(l[0].name, 'python'); assert.strictEqual(l[0].from, 'Landing page'); assert.ok(l[0].can);
  assert.strictEqual(look([app, py(400000)], 2.02, { shield: ['n:python'] }).leftovers[0].can, false);
  assert.strictEqual(L.build({ tree: [app, py(1000)], owners: new Map(), now: NOW }).leftovers.length, 0, 'never seen under a thread: never called a leftover');
  assert.strictEqual(L.build({ tree: [app, py(400000)], owners: kept, now: NOW + 4 * HOUR }).leftovers.length, 0, 'the laptop slept: idle time starts again');
  // a program with a window of its own is never offered, nor a group that holds one
  for (const kid of ['Blender', 'pythonw', 'electron', 'HYPERSPACE', 'Code']) {
    const own = new Map(), go = (tree, h, ss = []) => L.build({ tree, sessions: ss, owners: own, now: NOW + h * HOUR });
    const node = row(30, 20, 'node', 9, 10, 90), win = row(31, 30, kid, 8, 10, 900);
    go([app, eng, node, win], 0, [s]); let v; for (let h = 0.1; h < 3; h += 0.05) v = go([app, node, win], h);
    assert.strictEqual(v.leftovers.length, 0, kid);
  }
}

// ---------- numbers ----------
{
  const line = (perH, n = 24) => Array.from({ length: n }, (_, i) => ({ t: NOW - (n - 1 - i) * 5 * MIN, c: 25000 + (perH * i) / 12 }));
  assert.strictEqual(Math.round(L.eta(line(1000), 27000, 34000, NOW).h), 7);
  assert.strictEqual(L.eta(line(50), 27000, 34000, NOW), null, 'flat'); assert.strictEqual(L.eta(line(-900), 27000, 34000, NOW), null, 'falling');
  assert.strictEqual(L.eta(line(1000, 4), 27000, 34000, NOW), null, 'too little to go on');
  const day = (ago, k) => Array.from({ length: 60 }, (_, i) => ({ t: NOW - ago * HOUR + i * 5 * MIN, b: NOW - ago * HOUR, c: 10000 + k * i }));
  const u = L.usual([...day(72, 10), ...day(48, 30), ...day(4, 99)], NOW - 4 * HOUR, 4);
  assert.strictEqual(u[0][1], 10000); assert.strictEqual(u[u.length - 1][0], 4); assert.strictEqual(u[u.length - 1][1], 10960, 'the middle of the earlier days, today left out');
  assert.deepStrictEqual(L.usual(day(48, 30), NOW, 1), [], 'one earlier day is not "usual"');
  assert.strictEqual(L.restartTip(6000, 2400, 1500).mb, 3600); assert.strictEqual(L.restartTip(6000, 0, 0), null); assert.strictEqual(L.restartTip(3000, 2400, 0), null);
  const st = {}, p = (pct, min) => L.popup(st, pct, NOW + min * MIN);
  assert.deepStrictEqual([p(94, 0), p(94, 1), p(95, 2), p(92, 3), p(95, 4), p(95, 5), p(80, 6), p(94, 7), p(94, 8), p(80, 40), p(94, 41), p(94, 42)], [false, true, false, false, false, false, false, false, false, false, false, true]);
  assert.strictEqual(L.size(999), '999 MB'); assert.strictEqual(L.size(1536), '1.5 GB'); assert.strictEqual(L.hours(0.5), '30 min'); assert.strictEqual(L.hours(72), '3 days');
  assert.strictEqual(L.tidy('🧠  Memory   page'), 'Memory page');
}

// ---------- what a thread would lose ----------
const line = (c, minAgo) => JSON.stringify({ timestamp: new Date(NOW - minAgo * MIN).toISOString(), message: { content: [c] } });
const use = (name, input, minAgo, id = name + minAgo) => line({ type: 'tool_use', name, id, input }, minAgo);
const res = (id, content, minAgo, o = {}) => line({ type: 'tool_result', tool_use_id: id, content, ...o }, minAgo);
const cronAt = (d) => `${d.getMinutes()} ${d.getHours()} ${d.getDate()} ${d.getMonth() + 1} *`;
const set = (cron, minAgo, no, recurring) => [use('CronCreate', { cron, recurring }, minAgo, 'c' + no), res('c' + no, `Scheduled task ${no} (${cron}).`, minAgo)];
{
  const scan = (...l) => { const s = L.scanner(); l.flat().forEach(s.line); return s.end(NOW); }, TIMER = 'has a timer set, which would be lost', OPEN = 'has something open that needs an answer', every = '*/5 * * * *';
  const soon = cronAt(new Date(NOW + 3 * HOUR)), past = cronAt(new Date(NOW - 2 * HOUR)), del = (no, minAgo) => [use('CronDelete', { id: no }, minAgo), res('CronDelete' + minAgo, 'Cancelled job ' + no, minAgo)], wake = (i, minAgo) => [use('ScheduleWakeup', i, minAgo), res('ScheduleWakeup' + minAgo, 'ok', minAgo)];
  assert.strictEqual(scan('', 'not json "CronCreate"', '{"message":{"content":"CronCreate"}}'), '');
  assert.strictEqual(scan(set(soon, 60, 'aa11', false)), TIMER); assert.strictEqual(scan(set(past, 180, 'aa11', false)), '', 'already rang');
  assert.strictEqual(scan(set(every, 600, 'aa11')), TIMER, 'repeating'); assert.strictEqual(scan(set(every, 20 * 24 * 60, 'aa11')), TIMER, 'three weeks old'); assert.strictEqual(scan(set(every, 32 * 24 * 60, 'aa11')), '', 'ended by itself after 30 days');
  assert.strictEqual(scan(set(every, 600, 'aa11'), Array(5000).fill('{"x":1}')), TIMER, 'set long before the end of the conversation');
  assert.strictEqual(scan(set(every, 600, 'aa11'), del('aa11', 500)), '');
  assert.strictEqual(scan(set(every, 600, 'aa11'), del('bb22', 500)), TIMER, 'another one was taken away');
  assert.strictEqual(scan(set(past, 180, 'aa11', false), del('aa11', 170), set(soon, 100, 'bb22', false)), TIMER, 'an old one taken away, a new one set');
  assert.strictEqual(scan(use('CronCreate', { cron: every }, 60, 'c1'), res('c1', 'denied', 60, { is_error: true })), '', 'never set');
  assert.strictEqual(scan(wake({ delaySeconds: 3600 }, 30)), TIMER); assert.strictEqual(scan(wake({ delaySeconds: 60 }, 30)), ''); assert.strictEqual(scan(wake({ delaySeconds: 3600 }, 30), wake({ stop: true }, 20)), '');
  assert.strictEqual(scan(use('AskUserQuestion', {}, 90, 'q')), OPEN); assert.strictEqual(scan(use('AskUserQuestion', {}, 90, 'q'), res('q', 'A', 80)), '');
}
console.log('rules: ok');

// ---------- the background side, with a made-up laptop ----------
async function background() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-test-')), fakeFile = path.join(dir, 'fake.js');
  fs.writeFileSync(fakeFile, 'module.exports = {};');
  const app = row(10, 4, 'claude', 12), T = { tree: [app], sess: [], used: 20000, tr: {} };
  const add = (pid, o) => { T.tree.push(row(pid, 10, 'claude', 10)); T.sess.push(sess(pid, 10, o)); };
  add(20); add(21); add(22, { status: 'busy' }); add(23); add(24);
  Object.assign(require(fakeFile), { tree: () => T.tree, sessions: () => T.sess, uptime: () => 12 * 3600, transcript: (sid) => (sid in T.tr ? T.tr[sid] : []),
    mem: () => ({ swapTotal: 34000 * 1024, swapFree: (34000 - T.used) * 1024, free: 4e6, total: 3.2e7 }) });
  T.tr['sid-21'] = set('*/5 * * * *', 60, 'aa11'); T.tr['sid-24'] = null;
  process.env.HS_MEMORY_FAKE = fakeFile;
  const events = [], api = require('./main.js').register({ app: { isPackaged: false }, dataDir: dir, broadcast: (ev, d) => events.push([ev, d]), shared: {}, snapshot: false, win: () => null, shell: {} });
  assert.ok(Object.keys(api).every((k) => k.startsWith('memory')), 'names the loader accepts');
  const v = await api.memoryGet();
  assert.strictEqual(v.clearable.n, 4); assert.ok(v.full); assert.deepStrictEqual(events[0], ['memory-badge', { n: 4, level: 'ok' }]);
  assert.ok(!JSON.stringify(v).includes('procStart') && v.threads.every((t) => t.pid === undefined), 'the page gets no program numbers');
  let r = await api.memoryClear(['t:sid-20', 't:sid-20', 't:sid-21', 't:sid-22', 't:sid-24', 't:nope', 5, 'p:10:1']);
  assert.deepStrictEqual(api.memoryTestLog().ended, [20], 'only the one that is safe, once');
  assert.deepStrictEqual(r.skipped.map((x) => x.why), ['has a timer set, which would be lost', 'is in use again', 'has no saved conversation to wake up with', 'was already gone', 'was already gone']);
  assert.strictEqual(r.done[0].thread, true);
  const v2 = await api.memoryShield('t:sid-23', true); assert.strictEqual(v2.threads.find((t) => t.key === 't:sid-23').can, false);
  r = await api.memoryClear(['t:sid-23']); assert.strictEqual(r.done.length, 0); assert.strictEqual(r.skipped[0].why, 'is on your never-touch list');
  assert.deepStrictEqual(api.memoryTestLog().ended, [20]);
  T.sess.find((s) => s.pid === 23).status = 'busy'; await api.memoryShield('t:sid-23', false);
  await api.memoryClear(['t:sid-23']); assert.deepStrictEqual(api.memoryTestLog().ended, [20], 'woke up between the look and the click');
  T.used = 32500; await api.memoryTestTick(); await api.memoryTestTick(); await api.memoryTestTick();
  assert.strictEqual(api.memoryTestLog().popups, 1, 'one pop-up, not three');
  await api.memorySet({ popup: false, quietH: 8 }); const v3 = await api.memorySet({ quietH: 7 }); assert.deepStrictEqual(v3.cfg, { quietH: 8, popup: false });
  assert.strictEqual((await api.memoryOpen('t:sid-20')).ok, true); assert.strictEqual((await api.memoryOpen('t:nope')).ok, false);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'memory', 'state.json'), 'utf8')); assert.strictEqual(saved.quietH, 8);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'memory', 'history.jsonl'), 'utf8').trim().split('\n').length, 1, 'one reading kept per 5 minutes');
  // helper not answering: totals only, nothing offered, nothing ended
  delete process.env.HS_MEMORY_FAKE; const cfg = process.env.CLAUDE_CONFIG_DIR; process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'none');
  const real = process.getSystemMemoryInfo; process.getSystemMemoryInfo = () => ({ swapTotal: 34e6, swapFree: 9e6, free: 4e6, total: 3.2e7 });
  const off = require('./main.js').register({ app: { isPackaged: true }, dataDir: path.join(dir, 'b'), broadcast() {}, shared: { procTree: async () => { throw new Error('gone'); } }, snapshot: true, win: () => null, shell: {} });
  const v4 = await off.memoryGet(); assert.strictEqual(v4.full, false); assert.strictEqual(v4.clearable.n, 0); assert.ok(v4.pct > 70);
  process.getSystemMemoryInfo = real; if (cfg === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = cfg;
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('background side: ok');
}

// ---------- the page, hidden ----------
async function page() {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mm-el-'))); await app.whenReady();
  const errs = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const w = new BrowserWindow({ show: false, width: 1240, height: 1080, webPreferences: { offscreen: true, contextIsolation: true, sandbox: true } });
  w.webContents.on('console-message', (e) => { if ((e.level === 'error' || e.level === 'warning') && !/Electron Security Warning/.test(e.message)) errs.push(e.message); });
  const js = (s) => w.webContents.executeJavaScript(s);
  const click = async (sel, i = 0) => { const p = await js(`(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${i}]; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); const at = { x: Math.round(p[0]), y: Math.round(p[1]), button: 'left', clickCount: 1 }; w.webContents.sendInputEvent({ type: 'mouseDown', ...at }); w.webContents.sendInputEvent({ type: 'mouseUp', ...at }); await wait(150); };
  await w.loadFile(path.join(__dirname, 'demo.html')); await wait(600);
  const go = () => js(`document.getElementById('mm-go').textContent + '|' + document.getElementById('mm-go').disabled`), rows = () => js(`document.querySelectorAll('#mm-list li').length`);
  assert.strictEqual(await rows(), 8); assert.strictEqual(await go(), 'TICK WHAT TO CLEAR|true');
  await click('#mm-list .mm-row', 0); assert.match(await go(), /^CLEAR 1 · \d+ MB\|false$/);
  await click('#mm-list .mm-row', 0); assert.strictEqual(await go(), 'TICK WHAT TO CLEAR|true', 'a second click unticks');
  await js(`window.k = document.querySelector('#mm-list .mm-row').dataset.k; [...document.querySelectorAll('.node')].forEach((n) => n.dataset.k === k && n.classList.add('testme')); 1`);
  await click('.testme circle'); assert.match(await go(), /^CLEAR 1/, 'a circle in the orbit ticks too');
  await click('#mm-list .mm-keep', 0); assert.strictEqual(await go(), 'TICK WHAT TO CLEAR|true', 'never-touch unticks it');
  assert.ok(await js(`[...document.querySelectorAll('#mm-list li.no small')].some((x) => x.textContent.includes('never-touch'))`));
  await click('#mm-all'); assert.match(await go(), /^CLEAR 4/, 'threads only'); await js(`[...document.querySelectorAll('#mm-list li')].findIndex((x) => /leftover/.test(x.textContent))`).then((i) => click('#mm-list .mm-row', i)); assert.match(await go(), /^CLEAR 5/); await click('#mm-go'); await wait(200);
  assert.strictEqual(await rows(), 3); assert.match(await js(`document.getElementById('mm-said').textContent`), /^Gave back about .* 4 threads asleep: .* 1 leftover closed\.$/);
  assert.strictEqual(await go(), 'TICK WHAT TO CLEAR|true'.replace('TICK WHAT TO CLEAR', 'NOTHING TO CLEAR'));
  await js(`{ const s = document.getElementById('mm-qh'); s.value = '8'; s.dispatchEvent(new Event('change')); } 1`); await wait(150);
  assert.ok(await rows() <= 1, 'the setting changes the list');
  for (const width of [1240, 760, 375]) { w.setContentSize(width, 900); await wait(350); assert.ok(await js(`document.documentElement.scrollWidth <= innerWidth`), `nothing sticks out at ${width}`); }
  assert.deepStrictEqual(errs, []);
  await w.loadFile(path.join(__dirname, 'toast.html'), { query: { pct: '94', left: '1.9 GB', n: '6', mb: '1.6 GB' } }); w.setContentSize(400, 132); await wait(400);
  assert.match(await js('document.body.innerText'), /94%[\s\S]*1\.9 GB left\. 1\.6 GB can be cleared\./); assert.ok(await js('document.documentElement.scrollHeight <= innerHeight'), 'the pop-up fits');
  fs.writeFileSync(path.join(os.tmpdir(), 'mm-toast.png'), (await w.webContents.capturePage()).toPNG());
  await click('#open'); assert.strictEqual(await js('document.title'), 'open'); assert.deepStrictEqual(errs, []);
  console.log('page: ok'); app.exit(0);
}
background().then(() => (process.versions.electron ? page() : 0)).catch((e) => { console.error(e); process.exitCode = 1; if (process.versions.electron) require('electron').app.exit(1); });
