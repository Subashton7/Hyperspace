// RESTART / POWER OFF: the phone's sheet, hold and countdown (a hidden 375x812 window on the real phone server, 127.0.0.1:7813) and the
// countdown window of the laptop itself (far off the screen, never focused). Windows is a stand-in: nothing is restarted.
//   QUIET=1 npx electron scripts/test-laptop-power-ui.js <folder for pictures>
'use strict';
const cp = require('child_process'); for (const k of ['spawn', 'exec', 'execFile']) cp[k] = () => { throw new Error('a test must never start a program'); };
const { app, BrowserWindow, screen } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const shots = process.argv.slice(2).find((a) => !a.startsWith('-') && !/test-laptop-power-ui/.test(a)) || fs.mkdtempSync(path.join(os.tmpdir(), 'hs-lpui-shots-'));
fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, 'ui-test.txt'), '');
const say = (...a) => { console.log(...a); fs.appendFileSync(path.join(shots, 'ui-test.txt'), a.join(' ') + '\n'); }; // (Electron on Windows doesn't always pass console.log on)
const P = require('../src/laptop-power'), Win = require('../src/power-window'), { Remote } = require('../src/remote');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-lpui-')); app.setPath('userData', path.join(tmp, 'profile'));
const PORT = 7813, KEY = 'k'.repeat(24), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; say(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${x}`); };
const until = async (fn, ms = 6000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await wait(40); } };

let skew = 0, auto = true, answer = { ok: true, code: 0 }, hangSave = false; const fired = [], keys = [], posts = [];
const power = P.create({ mono: () => performance.now() + skew, now: () => Date.now() + skew, limits: { gapMs: 1e9, asksPerMin: 100, asksPerMinAll: 100 }, save: () => wait(hangSave ? 5000 : 150), fire: async (k) => { fired.push(k); return answer; } });
const countdown = Win.create({ power, electron: () => ({ BrowserWindow, screen, globalShortcut: { register: (k) => { keys.push(k); return true; }, unregister: () => {}, isRegistered: () => true } }), hidden: () => true });
const remote = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 'trusted.json'), api: { perf: async () => ({ cpu: 9, mem: { used: 8e9, total: 16e9 } }), getState: async () => ({}),
  phoneOps: async () => ({ sensors: true, temps: { cpu: 55, gpu: 48 }, fans: { cpu: 2800, gpu: 2700, mode: 'auto' }, mem: { used: 9e9, total: 16e9 }, cpu: { pct: 12 }, gpu: { pct: 3 }, power: {}, preset: 'balanced', byCpu: [], byMem: [], uptime: 9000 }) } });
const door = P.phoneDoor(power, { valid: (h) => remote.phones().some((p) => p.hash === h), auto: () => auto });
remote.power = { call: (w, b) => { posts.push(b && b.a); return door.call(w, b); }, revalidate: door.revalidate };
power.listen((s) => { const { name, ...x } = s; remote.broadcast('laptop-power', x); });

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const kill = setTimeout(() => { say('FAIL timed out'); app.exit(1); }, 100e3);
  try {
    await remote.start(PORT, KEY, '127.0.0.1'); const socks = new Set(); remote.server.on('connection', (s) => socks.add(s));
    const T = remote.trustPhone('127.0.0.1', 'Mozilla/5.0 (iPhone)');
    const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
    w.webContents.setAudioMuted(true); const errs = []; w.webContents.on('console-message', (e) => { if (e.level === 'error' && /Uncaught|TypeError|ReferenceError|SyntaxError/.test(e.message || '')) errs.push(e.message); });
    const js = (s) => w.webContents.executeJavaScript(s), text = () => js(`document.querySelector('#pr-lay').innerText`), dbg = w.webContents.debugger; dbg.attach('1.3');
    const shot = async (name, x = w) => { x.webContents.invalidate(); await wait(450); fs.writeFileSync(path.join(shots, `${name}.png`), (await x.webContents.capturePage()).toPNG()); };
    const at = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]; })()`);
    const touch = (type, p) => dbg.sendCommand('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1], id: 1 }] : [] });
    const hold = async (ms) => { const p = await at('.pr-hold'); await touch('touchStart', p); await wait(ms); await touch('touchEnd'); };
    await w.loadURL('about:blank'); await dbg.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await w.loadURL(`http://127.0.0.1:${PORT}/renderer/phone.html?mode=laptop#k=${T.token}`); await until(() => js(`!!window.PhoneRestart && PhoneUI.up()`), 15000);
    await js(`PhoneUI.show('ops')`); await until(() => js(`!!document.querySelector('[data-pr=restart]')`));
    ok('OPERATIONS has RESTART and POWER OFF', await js(`!!document.querySelector('[data-page=ops] [data-pr=restart]') && !!document.querySelector('[data-pr=off]')`));
    await js(`document.querySelector('.pr-card').scrollIntoView({ block: 'center' })`); await shot('phone-1-card');

    // ---- the sheet, a hold that is too short, a whole one ----
    await js(`document.querySelector('[data-pr=restart]').click()`); await wait(200); let t = await text();
    ok('the sheet says it all: countdown, unsaved work, signing in', /15 seconds/.test(t) && /unsaved work/.test(t) && /sign in to Windows/.test(t) && !/start by itself/.test(t), t); await shot('phone-2-sheet-restart');
    ok('a tap does nothing but say so', (await hold(120), await wait(300), /Keep holding/.test(await text())) && power.state().st === '' && posts.at(-1) === 'drop', posts.join());
    { const p = await at('.pr-hold'); await touch('touchStart', p); await wait(650); await shot('phone-3-holding'); await touch('touchEnd'); await wait(300); if (power.state().st) power.stop('laptop'); await until(() => !countdown.window()); // (the picture may take longer than the hold)
      await js(`document.querySelector('.pr-back').click()`).catch(() => {}); await wait(200); await js(`PhoneRestart.open('restart')`); await wait(200);
      const q = await at('.pr-hold'), t0 = Date.now(); await touch('touchStart', q); await wait(500); await touch('touchEnd'); const held = Date.now() - t0; await wait(1200); ok('let go halfway: nothing', power.state().st === '' || held > 1100, `held ${held} ms`); if (power.state().st) { power.stop('laptop'); await wait(300); await js(`PhoneRestart.open('restart')`); await wait(200); } }
    await hold(1500); await until(() => power.state().st === 'count'); await until(async () => /RESTARTS IN/.test(await text()));
    t = await text(); ok('held: the laptop counts, the phone shows it with STOP', /LAPTOP RESTARTS IN/.test(t) && /STOP/.test(t) && /from this phone/.test(t), t); await shot('phone-4-count');

    // ---- the same on the laptop's own screen ----
    let c = await until(() => countdown.window()); await until(() => c.webContents.executeJavaScript(`!!document.querySelector('#sec').textContent`)); const cx = (s) => c.webContents.executeJavaScript(s);
    await until(() => c.isAlwaysOnTop(), 2000); ok('the laptop\'s window: above others, never focused, off this screen', c.isAlwaysOnTop() && !c.isFocusable() && !c.isFocused() && c.getPosition()[0] < -20000, JSON.stringify([c.getPosition(), 'top ' + c.isAlwaysOnTop(), 'focusable ' + c.isFocusable(), 'focused ' + c.isFocused()]));
    t = await cx('document.body.innerText'); ok('it says what, who and how long', /RESTART THIS LAPTOP/.test(t) && /your phone \(iPhone 1\)/.test(t) && /STOP/.test(t) && /^\d+$/m.test(t), t); await shot('laptop-1-count', c);
    c.setAlwaysOnTop(false); ok('pushed down: it comes back on top by itself', !!(await until(() => c.isAlwaysOnTop(), 2000)));
    ok('nothing sticks out of it', await cx('document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight'));
    { const b = await cx(`(() => { const r = document.querySelector('#stop').getBoundingClientRect(); return [Math.round(r.x + 40), Math.round(r.y + 20)]; })()`); for (const type of ['mouseDown', 'mouseUp']) c.webContents.sendInputEvent({ type, x: b[0], y: b[1], button: 'left', clickCount: 1 }); }
    await until(() => power.state().st === ''); ok('a click on STOP there stops it', power.state().m === 'Stopped on the laptop', JSON.stringify(power.state())); await until(() => !countdown.window()); ok('and the window goes away', !countdown.window());
    ok('the phone goes back to its page', !!(await until(() => js(`document.querySelector('#pr-lay').classList.contains('hidden')`)))); ok('in a test no key of the laptop is caught', !keys.length);

    // ---- a watch starts one: the phone shows it on any page; STOP on the phone; Esc on the laptop ----
    await js(`PhoneUI.show('jobs')`); const start = (k, name = 'hyperspace') => power.go('watch:1', power.ask({ owner: 'watch:1', by: 'watch', name, kind: k }).id);
    start('off'); await until(async () => /POWERS OFF IN/.test(await text())); t = await text(); ok('started on the watch: shown on every page', /from your watch/.test(t), t); await shot('phone-5-count-watch');
    c = await until(() => countdown.window()); await until(() => c.webContents.executeJavaScript(`!!document.querySelector('#sec').textContent`)); await shot('laptop-2-off', c);
    await js(`document.querySelector('.pr-stop').click()`); ok('STOP on the phone', !!(await until(() => power.state().m === 'Stopped on the phone')) && !!(await until(() => js(`document.querySelector('#pr-lay').classList.contains('hidden')`)))); await until(() => !countdown.window());
    start('off'); c = await until(() => countdown.window()); await until(() => c.webContents.executeJavaScript(`!!document.querySelector('#sec').textContent`)); await c.webContents.executeJavaScript(`dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); 1`); ok('Esc stops it', !!(await until(() => power.state().st === '')));
    await until(() => !countdown.window());
    // no countdown on the laptop's screen = no restart
    start('off'); c = await until(() => countdown.window()); await until(() => c.webContents.executeJavaScript(`!!document.querySelector('#sec').textContent`)); c.close(); ok('its window closed: stopped', !!(await until(() => power.state().st === ''))); await wait(100);
    start('off'); c = await until(() => countdown.window()); await wait(400); c.webContents.forcefullyCrashRenderer(); ok('its window crashed: cancelled', !!(await until(() => /no countdown/.test(power.state().m || '')))); await until(() => !countdown.window());

    // ---- to the end: saving, the last words, and Windows that says no ----
    await wait(300); await js(`PhoneUI.show('ops')`); hangSave = true; start('restart'); await until(async () => /RESTARTS IN/.test(await text())); skew += 15e3;
    await until(async () => /IS RESTARTING/.test(await text())); t = await text(); ok('at zero the phone says when its link comes back', /signed in to Windows/.test(t), t); await shot('phone-6-now');
    c = countdown.window(); await until(() => c.webContents.executeJavaScript(`/RESTARTING/.test(document.body.innerText)`)); await shot('laptop-3-now', c); ok('nothing yet: the pages are saving', !fired.length); answer = { ok: false, code: 5 }; await until(() => fired.length === 1);
    await until(async () => /STAYS ON/.test(await text())); t = await text(); ok('Windows said no: the phone says so', /did not allow/.test(t), t); await shot('phone-7-no'); await until(() => c.webContents.executeJavaScript(`/STAYS ON/.test(document.body.innerText)`)); await shot('laptop-4-no', c);
    await c.webContents.executeJavaScript(`document.querySelector('#stop').click()`); ok('OK closes that window', !!(await until(() => !countdown.window()))); await js(`document.querySelector('.pr-back').click()`); ok('and the phone\'s', await js(`document.querySelector('#pr-lay').classList.contains('hidden')`));

    // ---- POWER OFF, on a laptop where HYPERSPACE doesn't start by itself ----
    auto = false; hangSave = false; answer = { ok: true, code: 0 }; await w.loadURL('about:blank'); await w.loadURL(`http://127.0.0.1:${PORT}/renderer/phone.html?mode=laptop#k=${T.token}`); await until(() => js(`!!window.PhoneRestart && PhoneUI.up()`), 15000); await wait(500);
    await js(`PhoneRestart.open('off')`); await wait(300); t = await text(); ok('POWER OFF: the phone can\'t switch it on again, and HYPERSPACE has to be opened', /can't switch it on/.test(t) && /start by itself/.test(t), t); await shot('phone-8-sheet-off');
    ok('nothing sticks out at 375 wide, the buttons are on the screen', await js(`(() => { const l = document.querySelector('#pr-lay'), r = document.querySelector('.pr-back').getBoundingClientRect(), h = document.querySelector('.pr-box h2').getBoundingClientRect(); return l.scrollWidth <= l.clientWidth && r.bottom <= innerHeight && h.top >= 0; })()`));
    await w.setContentSize(320, 568); await wait(400); ok('also on a very small phone', await js(`document.querySelector('.pr-box h2').getBoundingClientRect().top >= 0 || getComputedStyle(document.querySelector('.pr-box')).overflowY === 'auto'`)); await shot('phone-9-small'); await js(`document.querySelector('.pr-box').scrollTop = 1e4`); ok('its buttons can be reached there', await js(`document.querySelector('.pr-back').getBoundingClientRect().bottom <= innerHeight`)); await w.setContentSize(375, 812);
    // the laptop goes away in the middle of the count: no STOP that pretends to work
    await js(`document.querySelector('.pr-back').click()`); start('restart'); await until(async () => /RESTARTS IN/.test(await text())); await remote.stop(); for (const s of socks) s.destroy(); await js(`document.querySelector('.pr-stop').click()`); ok('no answer to STOP: said', !!(await until(async () => /doesn't answer/.test(await text())))); power.stop('laptop');
    ok('no errors on the page', !errs.length, errs.join(' | '));
  } catch (e) { bad++; say('FAIL  crashed:', e.stack); }
  clearTimeout(kill); countdown.close(); say(`\nlaptop power screens: ${n - bad}/${n} passed`); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} app.exit(bad ? 1 : 0);
});
