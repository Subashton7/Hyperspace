// WATCH module: what the page says about the watch on the cable. Every state once, in a hidden window (show: false) with made-up states:
// the line, what to do, the steps, LOOK AGAIN, "What happened", and that nothing is cut off. No cable, no HyperCore, no link.
//   node modules/watch/test-cable-page.js                        the words only
//   QUIET=1 npx electron modules/watch/test-cable-page.js        the page too; SHOTS=<folder> also saves a picture of each state
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const L = require('./logic.js');
let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now(), ID = 'c7773f';
const steps = ['start', 'helper', 'none', 'listen', 'found', 'wait', 'in', 'broke', 'in', 'quiet', 'silent', 'look', 'listen', 'found', 'key', 'busy', 'listen', 'found', 'try', 'in'].map((w, i) => ({ at: T0 - (20 - i) * 61e3, w, n: i === 10 ? 14 : 1 }));
const W = (o = {}) => ({ id: ID, name: 'hyperspace', hsw: false, link: false, cable: false, secure: true, air: true, old: false, found: false, linked: true, mine: true, elsewhere: false, fw: '1.0.0', seen: T0 - 3600e3, battery: 82, charging: false, rssi: null, ...o });
const S = (c, w, o = {}) => ({ running: true, trusted: true, network: 'home', now: T0, pairing: null, securing: null, mouse: null, switches: { pages: true, wifi: false, test: true, control: false, mouse: true }, watches: w ? [w] : [],
  cable: { on: true, id: '', fw: '', session: false, left: '', helper: 'up', now: 'none', why: '', fails: 0, since: T0 - 1000, steps, ...c }, ...o });
const on = { id: ID, fw: '1.0.0', now: 'open' }, here = { cable: true }, up = { hsw: true, sec: true, cable: true, found: true, seen: T0, quiet: false };
// name, state, the line, how many steps are lit, LOOK AGAIN, words that must be in what to do
const ALL = [
  ['starting', S({ helper: 'start', now: '' }, W()), 'HYPERSPACE\'S HELPER IS STARTING', 0, false, /^$/],
  ['starting-long', S({ helper: 'start', now: '', since: T0 - 60e3 }, W()), 'HYPERSPACE\'S HELPER IS STARTING', 0, false, /a few minutes/],
  ['too-old', S({ helper: 'old', now: '' }, W()), 'HYPERSPACE\'S HELPER IS TOO OLD', 0, false, /next time HYPERSPACE starts/],
  ['none', S({}, W()), 'NO WATCH ON THE CABLE', 1, false, /Plug the watch/],
  ['none-never-linked', S({}, null), 'NO WATCH ON THE CABLE', 1, false, /Plug the watch/],
  ['none-other-wifi', S({}, W(), { trusted: false, network: 'cafe' }), 'NO WATCH ON THE CABLE', 1, false, /Plug the watch/],
  ['busy', S({ now: 'busy' }, W()), 'ANOTHER PROGRAM IS USING THE CABLE', 1, false, /Serial Monitor/],
  ['fault', S({ now: 'fault' }, W()), 'WINDOWS CAN\'T OPEN THE CABLE', 1, true, /Unplug/],
  ['listening', S({ now: 'listen' }, W()), 'LISTENING', 2, false, /^$/],
  ['listening-long', S({ now: 'listen', since: T0 - 15e3 }, W()), 'LISTENING', 2, true, /TEST MODE/],
  ['silent', S({ now: 'silent' }, W()), 'THE WATCH SAYS NOTHING', 2, true, /every 10 seconds/],
  ['other', S({ now: 'other' }, null), 'SOMETHING ELSE IS ON THE CABLE', 2, true, /LOOK AGAIN/],
  ['restarts', S({ now: 'restarts' }, W()), 'THE WATCH KEEPS RESTARTING', 2, true, /plug it in again/],
  ['found', S(on, W({ ...here, link: true, linked: false, mine: false, secure: false, found: true, self: true })), 'FOUND ON THE CABLE', 3, false, /links itself in a moment/],
  ['found-other', S(on, W({ ...here, link: true, linked: false, mine: false, secure: false, found: true })), 'FOUND ON THE CABLE', 3, false, /Open LINK on the watch, then press/],
  ['forgotten', S(on, W({ ...here, link: true, linked: false, mine: false, secure: false, found: true, forgot: true })), 'FOUND ON THE CABLE', 3, false, /stays out.*LINK THIS WATCH/],
  ['connecting', S(on, W(here)), 'CONNECTING', 3, false, /^$/],
  ['connecting-long', S({ ...on, since: T0 - 30e3 }, W(here)), 'CONNECTING', 3, true, /longer than usual/],
  ['connecting-busy', S({ ...on, why: 'wait', fails: 2 }, W(here)), 'CONNECTING', 3, false, /tries again by itself/],
  ['key', S({ ...on, why: 'key', fails: 1 }, W(here)), 'THE KEY DOESN\'T FIT', 3, false, /FORGET/],
  ['breaking-off', S({ ...on, why: 'broke', fails: 3 }, W(here)), 'IT KEEPS BREAKING OFF', 3, true, /Another cable/],
  ['connected', S({ ...on, session: true }, W(up)), 'CONNECTED BY CABLE', 4, false, /^On the cable: everything works/],
  ['by itself', S({ ...on, session: true }, W({ ...up, air: false })), 'CONNECTED BY CABLE', 4, false, /^It linked itself.*on the cable only/],
];

function logicChecks() {
  for (const [name, s, head, lit, again] of ALL) { const l = L.cableLine(s, s.watches[0] || null); eq([l.head, l.step, l.again], [head, lit, again], name); }
  // the cable has nothing to say: the page's usual words
  const no = (c, w, o) => eq(L.cableLine(S(c, w, o), w), null);
  no({ on: false }, W()); no({ now: '' }, W()); no({ now: 'constructor' }, W()); no({}, W({ hsw: true, sec: true, found: true })); no({}, W({ found: true })); no(on, W({ ...up, quiet: true })); no(on, W({ ...up, sec: false }));
  eq(L.cableLine({ watches: [], now: T0 }, null), null); const other = W({ id: 'aaaaaa', found: true }); eq(L.cableLine(S(on, other), other), null, 'another watch than the one picked on the page');
  for (const x of steps) ok(L.didWords(x) !== 'Something else', x.w);
  eq([L.didWords({ w: 'silent', n: 14 }), L.didWords({ w: '__proto__', n: 1 })], ['The watch says nothing ×14', 'Something else']);
  // every word cable.js can write down has its own words here
  const src = fs.readFileSync(path.join(__dirname, 'cable.js'), 'utf8') + fs.readFileSync(path.join(__dirname, 'link.js'), 'utf8');
  for (const m of src.matchAll(/note\('([a-z]+)'\)/g)) ok(L.didWords({ w: m[1], n: 1 }) !== 'Something else', m[1]);
  for (const m of src.match(/NOWS = new Set\(\[([^\]]+)/)[1].matchAll(/'([a-z]+)'/g)) if (m[1] !== 'open') ok(L.didWords({ w: m[1], n: 1 }) !== 'Something else' && L.cableLine(S({ now: m[1] }, null), null), m[1]);
}

async function pageChecks() {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-cable-page-')); app.setPath('userData', path.join(tmp, 'profile')); await app.whenReady();
  let now = ALL[0][1], looked = 0, lookOk = true, win = null;
  const url = (f) => 'file:///' + path.join(__dirname, f).replace(/\\/g, '/');
  ipcMain.handle('api', (e, name) => { if (name === 'watchState') return now; if (name === 'watchLook') { looked++; return { ok: lookOk }; } return { ok: true }; });
  fs.writeFileSync(path.join(tmp, 'preload.js'), `const { contextBridge, ipcRenderer } = require('electron'); const l = {};
    ipcRenderer.on('ev', (_e, ev, data) => (l[ev] || []).forEach((fn) => fn(data)));
    contextBridge.exposeInMainWorld('hs', { remote: false, call: (name, ...args) => ipcRenderer.invoke('api', name, args), on: (ev, fn) => { (l[ev] = l[ev] || []).push(fn); } });`);
  fs.writeFileSync(path.join(tmp, 'page.html'), `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${url('../../renderer/styles.css')}"><link rel="stylesheet" href="${url('page.css')}">
    <style>html, body, main { height: 100%; margin: 0; } main { padding: 12px; box-sizing: border-box; }</style><main><section class="view active" id="view-watch"></section></main>
    <script>Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });</script><script src="${url('logic.js')}"></script><script src="${url('page.js')}"></script>`);
  win = new BrowserWindow({ show: false, width: 1080, height: 600, webPreferences: { preload: path.join(tmp, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false } });
  win.webContents.setAudioMuted(true);
  const errors = []; win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errors.push(e.message); });
  await win.loadFile(path.join(tmp, 'page.html'));
  const js = (c) => win.webContents.executeJavaScript(c), text = (q) => js(`(document.querySelector(${JSON.stringify(q)}) || {}).textContent || ''`), press = (q) => js(`document.querySelector(${JSON.stringify(q)}).click()`);
  const until = async (fn, what) => { for (let i = 0; i < 400; i++) { if (await fn()) return; await sleep(25); } throw new Error('timed out waiting for: ' + what); };
  const show = async (s) => { now = s; win.webContents.send('ev', 'watch', s); await sleep(30); };
  const shot = async (n) => { if (!process.env.SHOTS) return; await sleep(250); await win.webContents.capturePage(); await sleep(150); fs.writeFileSync(path.join(process.env.SHOTS, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const cut = () => js(`[...document.querySelectorAll('.wt .panel, .wt-side, .wt-state b, .wt-steps, .wt-note, .wt-did ol')].filter((p) => p.offsetParent && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1))
    .map((p) => p.className + ' ' + p.scrollWidth + '/' + p.clientWidth + ' ' + p.scrollHeight + '/' + p.clientHeight).concat(document.documentElement.scrollHeight > innerHeight ? ['page'] : [])`);
  const bad = [];
  for (const [name, s, head, lit, again, tell] of ALL) {
    await show(s); await until(async () => (await text('.wt-state b')) === head, name);
    eq(await js(`[document.querySelectorAll('.wt-steps .on').length, !document.querySelector('.wt-look').hidden]`), [lit, again], name);
    ok(tell.test(await text('.wt-note')), `${name}: ${await text('.wt-note')}`); eq(await js(`document.querySelector('.wt-air').hidden`), name !== 'by itself', name); for (const c of await cut()) bad.push(`${name}: ${c}`); await shot(name);
    if (lit === 3) ok(!/NOT FOUND/.test(await text('.wt-over')), name + ': the round screen says the same');
  }
  eq(bad, [], 'nothing is cut off');
  // LOOK AGAIN, and a helper that isn't there yet
  await show(ALL.find((x) => x[0] === 'silent')[1]); await press('.wt-look'); await until(async () => looked === 1 && (await text('.wt-msg')) === 'LOOKING AGAIN', 'asked');
  lookOk = false; await press('.wt-look'); await until(async () => /ISN'T READY/.test(await text('.wt-msg')), 'said so');
  // What happened: closed to begin with, all 20, the newest first
  eq(await js(`document.querySelector('.wt-did').hidden`), true); await press('.wt-did-open'); eq(await js(`document.querySelectorAll('.wt-did li').length`), 20);
  ok(/Connected by cable$/.test(await text('.wt-did li'))); eq(await cut(), [], 'the list is not cut off');
  ok(await js(`(() => { const o = document.querySelector('.wt-did ol').getBoundingClientRect(); return [...document.querySelectorAll('.wt-did li')].every((l) => { const r = l.getBoundingClientRect(); return r.right <= o.right + 1 && r.bottom <= o.bottom + 1 && l.scrollWidth <= l.clientWidth; }); })()`), 'every step can be read');
  await shot('what-happened'); await press('.wt-did-shut'); eq(await js(`document.querySelector('.wt-did').hidden`), true);
  // the 6 digits come up while the list is open: it goes out of their way
  await press('.wt-did-open'); eq(await js(`document.querySelector('.wt-did').hidden`), false); const sw = ALL.find((x) => x[0] === 'by itself')[1];
  await show({ ...sw, securing: { id: ID, code: '123456', mine: false, at: T0 } }); await until(async () => js(`document.querySelector('.wt-did').hidden`), 'the digits can be seen');
  // TEST MODE off: none of it
  await show(S({ on: false }, W())); await until(async () => (await text('.wt-state b')) === 'NOT FOUND · LINKED', 'the usual words'); eq(await js(`document.querySelector('.wt-steps').hidden`), true); ok(/^Off/.test(await text('.wt-cable')));
  eq(errors, []); win.destroy(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}

(async () => {
  const el = !!process.versions.electron, end = (n) => (el ? require('electron').app.exit(n) : process.exit(n));
  try {
    logicChecks(); if (el) await pageChecks();
    console.log(`watch cable page: ${checks} checks, all passed${el ? '' : ' (the words only; electron checks the page itself)'}`); end(0);
  } catch (e) { console.error(`watch cable page: FAILED after ${checks} checks\n`, e); end(1); }
})();
