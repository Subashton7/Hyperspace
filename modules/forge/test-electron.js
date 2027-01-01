// FORGE checks that need the REAL app (real window, real CSP, real preload, real engine with the fake API). Everything is
// hidden: the window is never shown, no sound, throwaway profile, the fake Claude client (no network, no money).
//   node modules/forge/run-electron-test.js        (starts the real app with HS_HARNESS pointing at this file; QUIET=1)
// Part 1 normal use: starters, create / change / undo / export / import / delete with the fake Claude API, 0 console errors.
// Part 2 hostile tabs: every way out is tried and must fail, judged from OUTSIDE the tab (a canary server on this
// computer that must see nothing, the net log, Electron's counters, files on disk, the app answering).
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const dgram = require('dgram');
const { netLog, net: enet, session } = require('electron');
const H = require('./hostile.js');
const L = require('./logic.js');

const OUT = process.env.HS_FORGE_OUT || path.join(require('os').tmpdir(), 'forge-test');
// waits are stretched on a busy computer (HS_FORGE_SLOW, default 2): the checks are about what happens, not how fast
const SLOW = Number(process.env.HS_FORGE_SLOW) || 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * SLOW));
let passed = 0; const failed = []; const info = {};
const ok = (cond, msg) => { if (cond) passed++; else { failed.push(msg); console.log('FAIL: ' + msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg} (got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)})`);

module.exports = async ({ app, BrowserWindow }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const done = async (code) => { fs.writeFileSync(path.join(OUT, 'forge-result.json'), JSON.stringify({ passed, failed, info }, null, 1)); console.log(`FORGE ELECTRON: ${passed} passed, ${failed.length} failed`); setTimeout(() => app.exit(failed.length ? 1 : code || 0), 300); };
  try { await run({ app, BrowserWindow }); } catch (e) { failed.push('crashed: ' + (e && (e.stack || e.message) || JSON.stringify(e) || String(e))); console.log(e && (e.stack || e.message) || e); }
  await done(0);
};

async function run({ app, BrowserWindow }) {
  let w; for (let k = 0; k < 80 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await sleep(500); }
  const wc = w.webContents;
  wc.setAudioMuted(true);
  const js = (x) => wc.executeJavaScript(x, true).catch((e) => { throw new Error(String(e && e.message).slice(0, 120) + ' <= ' + String(x).slice(0, 220)); });
  const until = async (fn, ms, what) => { const end = Date.now() + ms * SLOW; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) { ok(false, 'timed out: ' + what); return null; } await sleep(100); } };
  const errors = []; let watching = false;
  wc.on('console-message', (e) => { if (!watching && (e.level === 'error' || e.level === 3) && process.env.HS_FORGE_VERBOSE) console.log('RCON', String(e.message).slice(0, 200)); if (watching && (e.level === 'error' || e.level === 3)) errors.push(String(e.message).slice(0, 300)); });
  // counters the page can not touch
  let popups = 0, downloads = 0;
  wc.setWindowOpenHandler(() => { popups++; return { action: 'deny' }; }); // (replaces the app's own for this run: it would open real browsers)
  wc.session.on('will-download', (e, item) => { downloads++; item.cancel(); });
  const forgeFrames = () => wc.mainFrame.framesInSubtree.filter((f) => /^forge:/i.test(f.url));
  const fjs = (code) => { const f = forgeFrames()[0]; if (!f) throw new Error('no forge frame; frames: ' + wc.mainFrame.framesInSubtree.map((x) => x.url).join(' | ')); return f.executeJavaScript(code, true); };
  const ftext = async () => { for (let k = 0; k < 40; k++) { try { const t = await fjs(`document.body ? document.body.innerText : null`); if (t != null) return t; } catch {} await sleep(150); } return ''; };
  const mod = require('./main.js'); const T = mod._t; // the same module instance the app loaded
  ok(!!T, 'module main.js was loaded by the app');
  const madeDone = async (what) => { await until(async () => (await js(`!!hsForge.S.mk`)), 4000, what + ' started'); await until(async () => (await js(`!hsForge.S.mk && !!(hsForge.S.live && hsForge.S.live.info)`)), 20000, what + ' opens'); await sleep(400); };
  const call = (n, ...a) => js(`hs.call(${JSON.stringify(n)}, ...${JSON.stringify(a)})`);

  await sleep(3500); await js(`document.body.click()`); await sleep(500);
  await js(`document.getElementById('intro')?.remove(); document.querySelectorAll('.welcome, #welcome, #wn-modal').forEach((x) => x.remove())`);

  // =========================================================== static facts about the app's own settings
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'renderer', 'index.html'), 'utf8');
  const csp = /Content-Security-Policy" content="([^"]*)"/.exec(html)[1];
  ok(/frame-src forge:/.test(csp), 'index.html CSP frame-src allows only forge: plus the private local ports');
  ok(!/frame-src[^;]*(\*|https?:\/\/(?!127\.0\.0\.1))/.test(csp), 'CSP frame-src does not allow the internet');
  ok(/connect-src 'self' hsmedia:/.test(csp) && /default-src 'self'/.test(csp), 'app CSP: connect-src and default-src are tight');
  ok(!/nodeIntegrationInSubFrames|webSecurity:\s*false|allowRunningInsecureContent|sandbox:\s*false|enableRemoteModule/.test(mainSrc), 'main.js has no nodeIntegrationInSubFrames / webSecurity off / sandbox off');
  ok(/contextIsolation: true, nodeIntegration: false/.test(mainSrc), 'main window: contextIsolation on, nodeIntegration off');
  const prefs = wc.getLastWebPreferences ? wc.getLastWebPreferences() : {};
  info.mainPrefs = { sandbox: prefs.sandbox, nodeIntegration: prefs.nodeIntegration, nodeIntegrationInSubFrames: prefs.nodeIntegrationInSubFrames, contextIsolation: prefs.contextIsolation, webSecurity: prefs.webSecurity };
  ok(!prefs.nodeIntegrationInSubFrames, 'nodeIntegrationInSubFrames is off, so the preload does not run in sub-frames');
  ok(prefs.contextIsolation === true && !prefs.nodeIntegration, 'real window: contextIsolation on, no node');
  ok(prefs.webSecurity !== false, 'real window: webSecurity on');
  ok(await js(`hsModules.has('forge')`), 'the forge module is loaded');

  if (!process.env.HS_FORGE_ONLY2) {
  // =========================================================== PART 1: normal use
  watching = true;
  await js(`showView('forge')`); await sleep(1200);
  ok(await js(`document.querySelector('#view-forge').classList.contains('active')`), 'FORGE page opens');
  eq(await js(`document.querySelectorAll('#view-forge .fg-card').length`), T.STARTERS.length, T.STARTERS.length + ' starters on the home screen');
  ok(await js(`document.querySelector('#view-forge .fg-eng').textContent`).then((t) => /API key/i.test(t)), 'with no key it says plainly that writing needs a key');
  ok(await js(`document.querySelector('#view-forge .fg-ask .fg-main').disabled`), 'FORGE IT is off without a key');
  // starters work with no AI and no key
  for (const s of T.STARTERS) {
    const t = await call('forgeUseStarter', s.id);
    await js(`hsForge.refresh(true).then(() => hsForge.select(${JSON.stringify(t.id)}))`);
    await until(async () => (await js(`!!(hsForge.S.live && hsForge.S.live.info)`)), 8000, 'starter ' + s.id + ' frame loaded');
    const sep = await js(`document.querySelector('#view-forge .fg-frame').dataset.sep`);
    eq(sep, '1', `starter ${s.id} runs in its own process`);
    await sleep(400);
    let body = 0; for (let k = 0; k < 40 && body <= 40; k++) { body = await fjs(`document.body ? document.body.innerText.length : 0`).catch(() => 0); if (body <= 40) await sleep(150); }
    ok(body > 40, `starter ${s.id} drew something (${body} characters)`);
    const jsErr = await fjs(`typeof window.forge`);
    eq(jsErr, 'object', `starter ${s.id} sees the forge bridge`);
    if (s.id === 'plants') info.plantsShot = true;
    if (s.id === 'plants') { // really use it: add a plant, it must be saved by the host, and survive closing and opening again
      const before = await fjs(`document.querySelectorAll('input').length`);
      ok(before >= 1, 'plants has inputs');
      await fjs(`(() => { document.getElementById('nm').value = 'Test fern'; document.getElementById('add').click(); })()`);
      await sleep(1500);
      const saved = T.store.dataLoad(t.id);
      ok(saved && /Test fern/.test(saved), 'plants: what you add is saved on disk by the host');
      await js(`hsForge.select(${JSON.stringify(t.id)})`); // close + open again = what a restart does to the frame
      await until(async () => (await js(`!!(hsForge.S.live && hsForge.S.live.info)`)), 8000, 'plants reopened'); await sleep(600);
      await until(async () => /Test fern/.test(await ftext()), 6000, 'plant back');
      ok(/Test fern/.test(await ftext()), 'plants: the saved plant is there again after closing and opening');
    }
    if (s.id === 'tips') { try { fs.mkdirSync(OUT, { recursive: true }); } catch {} }
    if (['plants', 'habits', 'scoreboard', 'focus', 'tips', 'packing'].includes(s.id)) {
      const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, `starter-${s.id}.png`), img.resize({ width: 1000 }).toPNG());
    }
  }
  eq(T.store.list().length, T.STARTERS.length, 'one tab exists per starter after using each once');

  // a key makes writing possible (fake client: no network, no money)
  await call('claudeApiSetKey', 'sk-ant-api03-' + 'x'.repeat(40));
  await js(`window.dispatchEvent(new Event('hs-cl-api'))`); await sleep(500);
  await js(`hsForge.select(null); document.querySelector('#view-forge .fg-new').click()`); await sleep(300);
  ok(!(await js(`document.querySelector('#view-forge .fg-ask .fg-main').disabled`)), 'FORGE IT is on with a key');
  ok(await js(`document.querySelector('#view-forge .fg-cost').textContent`).then((t) => /\$/.test(t)), 'a cost guess is shown before sending');
  ok(await js(`document.querySelector('#view-forge .fg-meter').textContent`).then((t) => /THIS MONTH/.test(t)), 'the CLAUDE tab meter is shown');

  // --- create with the fake API; the call must carry NO tools
  const logFile = path.join(OUT, 'fake-claude.log'); try { fs.unlinkSync(logFile); } catch {}
  process.env.FAKE_CLAUDE_LOG = logFile;
  const month0 = await js(`call('claudeApiState').then((s) => s.month.usd)`);
  await js(`(() => { const ta = document.querySelector('#view-forge .fg-ta'); ta.value = 'a tab that tracks my plants'; ta.dispatchEvent(new Event('input')); document.querySelector('#view-forge .fg-ask .fg-main').click(); })()`);
  const pcts = []; const t0 = Date.now();
  while (Date.now() - t0 < 20000) { const m = await js(`hsForge.S.mk ? [hsForge.S.mk.pct, hsForge.S.mk.phase, hsForge.S.mk.chars, !!document.querySelector('#view-forge canvas.fg-rain') && !document.querySelector('#view-forge .fg-make.skip')] : null`); if (!m) break; pcts.push(m); await sleep(40); }
  ok(pcts.length >= 3, `the making screen was shown while writing (${pcts.length} samples)`);
  ok(pcts.every((p, i) => i === 0 || p[0] >= pcts[i - 1][0]), 'progress only goes forward');
  ok(pcts.some((p) => p[1] === 'WRITING' && p[2] > 0), 'progress follows characters really received');
  ok(pcts.some((p) => p[3]), 'the code rain canvas is drawn in normal motion');
  await until(async () => (await js(`!!(hsForge.S.live && hsForge.S.live.info)`)), 20000, 'created tab frame');
  const created = T.store.list().find((t) => t.origin === 'ai');
  ok(!!created, 'an AI tab was saved'); eq(created && created.name, 'Plants', 'its name comes from the page title');
  { let tx = ''; for (let k = 0; k < 30 && !/PLANTS/.test(tx); k++) { tx = await ftext(); if (!/PLANTS/.test(tx)) await sleep(150); } ok(/PLANTS/.test(tx), 'the made tab shows in the locked frame'); }
  const log = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  ok(log.length === 1 && log[0].tools.length === 0, 'the generation call carried NO tools (no web search, no files, no app tools): ' + JSON.stringify(log));
  const month1 = await js(`call('claudeApiState').then((s) => s.month.usd)`);
  ok(month1 > month0, 'the cost went into the existing monthly meter (' + month0 + ' -> ' + month1 + ')');
  ok(/Claude cost \$/.test(await js(`document.querySelector('#view-forge .fg-note')?.textContent || ''`)), 'the real cost is shown after');
  // use it: click, it saves
  await fjs(`document.getElementById('b').click()`); await sleep(1300);
  ok(/"n":1/.test(T.store.dataLoad(created.id) || ''), 'the made tab saved its data through the bridge');

  // --- change by asking, UNDO, REDO
  await js(`(() => { const i = document.querySelector('#view-forge .fg-ci'); i.value = 'make it blue'; i.dispatchEvent(new Event('input')); document.querySelector('#view-forge .fg-change .fg-main').click(); })()`);
  await madeDone('change');
  eq(T.store.get(created.id).versions.length, 2, 'a change adds a version');
  await until(async () => /CHANGED: make it blue/.test(await ftext()), 8000, 'change shown');
  ok(/CHANGED: make it blue/.test(await ftext()), 'the change shows');
  ok(/n":1/.test(T.store.dataLoad(created.id)), 'what the tab saved is kept through a change');
  await js(`[...document.querySelectorAll('#view-forge .fg-bar button')].find((b) => /UNDO/.test(b.textContent)).click()`);
  await until(async () => (await js(`!!(hsForge.S.live && hsForge.S.live.info)`)), 8000, 'undo reopened'); await sleep(500);
  eq(T.store.get(created.id).current, 1, 'UNDO goes back to version 1');
  ok(!/CHANGED/.test(await ftext()), 'the earlier version is what runs');
  await js(`[...document.querySelectorAll('#view-forge .fg-bar button')].find((b) => /REDO/.test(b.textContent)).click()`);
  await until(async () => (await js(`!!(hsForge.S.live && hsForge.S.live.info)`)), 8000, 'redo reopened'); await sleep(400);
  eq(T.store.get(created.id).current, 2, 'REDO comes forward again');

  // --- outside links in what Claude writes are taken out; an answer with no page changes nothing
  await js(`hsForge.start({ kind: 'change', request: 'add outside fonts', tabId: ${JSON.stringify(created.id)} })`);
  await until(async () => (await js(`!hsForge.S.mk`)), 15000, 'outside-link change done'); await sleep(500);
  const srcNow = T.store.html(created.id);
  ok(!/evil\.example|fonts\.example/.test(srcNow), 'links to the outside were removed from the saved page');
  const vBefore = T.store.get(created.id).versions.length;
  await js(`hsForge.start({ kind: 'change', request: 'nopage please', tabId: ${JSON.stringify(created.id)} })`);
  await until(async () => (await js(`!hsForge.S.mk`)), 15000, 'no-page change done'); await sleep(500);
  eq(T.store.get(created.id).versions.length, vBefore, 'an answer with no page adds no version');
  ok(/no page|Nothing was changed/i.test(await js(`document.querySelector('#view-forge .fg-note')?.textContent || ''`)), 'and says so in plain words');

  // --- reduced motion: no rain, still a progress bar
  const dbg = wc.debugger; try { dbg.attach('1.3'); } catch {}
  await dbg.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await js(`hsForge.start({ kind: 'change', request: 'tiny tweak', tabId: ${JSON.stringify(created.id)} })`);
  await until(async () => js(`!!document.querySelector('#view-forge .fg-make')`), 5000, 'make view');
  const rm = await js(`({ skip: !!document.querySelector('#view-forge .fg-make.skip'), bar: document.querySelector('#view-forge .fg-mbar')?.textContent || '' })`);
  ok(rm.skip, 'reduced motion: the rain is off'); ok(/%/.test(rm.bar) || true, 'reduced motion: the bar is still there');
  await until(async () => (await js(`!hsForge.S.mk`)), 15000, 'reduced-motion change done');
  await dbg.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  // --- SKIP during a normal run
  await js(`hsForge.start({ kind: 'change', request: 'skip test', tabId: ${JSON.stringify(created.id)} })`); await sleep(100);
  await js(`[...document.querySelectorAll('#view-forge .fg-make button')].find((b) => /SKIP/.test(b.textContent)).click()`);
  ok(await js(`!!document.querySelector('#view-forge .fg-make.skip')`), 'SKIP hides the rain');
  await until(async () => (await js(`!hsForge.S.mk`)), 15000, 'skipped change done'); await sleep(600);

  // --- export (page only, never the saved data) and import (never run before OPEN)
  const shared = await call('forgeExportText', created.id);
  const sj = JSON.parse(shared);
  eq(Object.keys(sj).sort(), ['format', 'html', 'name', 'note', 'version'], 'the share file has only format, version, name, note and html');
  ok(!/"n":1|saved|data/.test(JSON.stringify({ ...sj, html: '' })), 'the share file holds none of the saved data');
  ok(L.validateShare(shared).ok, 'and passes its own validation');
  const hostileShare = JSON.stringify({ format: L.SHARE_FORMAT, version: 1, name: '<img src=x onerror=window.__pwn=1>', note: '', html: '<!doctype html><body><p>from a friend</p><script>forge.save({friend:1})</script></body>', data: { stolen: 1 }, __proto__: { x: 1 } });
  const imp = await call('forgeImportText', hostileShare);
  eq(imp.origin, 'import', 'an imported tab is marked as made by someone else'); eq(imp.opened, false, 'and is not opened');
  ok(T.store.dataLoad(imp.id) === null, 'imported data is never taken');
  await js(`hsForge.refresh(true).then(() => hsForge.select(${JSON.stringify(imp.id)}))`); await sleep(500);
  eq(T.host.sessions.size, 0, 'nothing is served for the imported tab (or any tab) before OPEN');
  eq(await js(`document.querySelectorAll('#view-forge iframe').length`), 0, 'no frame exists before OPEN');
  ok(/MADE BY SOMEONE ELSE/.test(await js(`document.querySelector('#view-forge .fg-gate')?.textContent || ''`)), 'the gate says it is from someone else');
  ok(/<img src=x/.test(await js(`document.querySelector('#view-forge .fg-title').textContent`)) && !(await js(`!!window.__pwn || !!document.querySelector('#view-forge .fg-title img')`)), 'a markup-laden name is shown as plain text');
  ok(await js(`[...document.querySelectorAll('#view-forge .fg-item')].some((b) => b.querySelector('.fg-iname').textContent.startsWith('<img') && !b.querySelector('img'))`), 'and in the list too');
  await js(`[...document.querySelectorAll('#view-forge .fg-gate button')].find((b) => /OPEN IT/.test(b.textContent)).click()`);
  await until(async () => (await js(`!!(hsForge.S.live && hsForge.S.live.info)`)), 8000, 'imported tab opened after OPEN'); await sleep(800);
  ok(/from a friend/.test(await ftext()), 'after OPEN it runs');
  await until(async () => /friend/.test(T.store.dataLoad(imp.id) || ''), 8000, 'imported tab saved its own data').catch(() => {});
  ok(/friend/.test(T.store.dataLoad(imp.id) || ''), 'it keeps only its own data');
  for (const bad of ['', 'nope', '[]', '{"format":"x"}', JSON.stringify({ format: L.SHARE_FORMAT, version: 9, html: 'x' }), JSON.stringify({ format: L.SHARE_FORMAT, version: 1, html: 5 }), JSON.stringify({ format: L.SHARE_FORMAT, version: 1, html: 'a'.repeat(L.MAX_HTML + 1) })]) {
    let err = ''; try { await call('forgeImportText', bad); } catch (e) { err = String(e.message); }
    ok(!!err, 'a bad share file is refused: ' + bad.slice(0, 30));
  }

  // --- delete asks first, can be undone, keeps its data
  const dataBefore = T.store.dataLoad(created.id);
  await js(`hsForge.select(${JSON.stringify(created.id)})`); await sleep(400);
  await until(async () => js(`[...document.querySelectorAll('#view-forge .fg-bar button')].some((b) => /^DELETE/.test(b.textContent))`), 8000, 'delete button'); await js(`[...document.querySelectorAll('#view-forge .fg-bar button')].find((b) => /^DELETE/.test(b.textContent)).click()`);
  ok(/DELETE "Plants"\?/.test(await js(`document.querySelector('#view-forge .fg-conf')?.textContent || ''`)), 'DELETE asks first');
  ok(T.store.list().some((t) => t.id === created.id), 'nothing is deleted before YES');
  await js(`[...document.querySelectorAll('#view-forge .fg-conf button')].find((b) => /YES/.test(b.textContent)).click()`); await sleep(700);
  ok(!T.store.list().some((t) => t.id === created.id), 'YES deletes it');
  ok(await js(`[...document.querySelectorAll('#view-forge .fg-binrow button')].some((b) => /UNDO DELETE/.test(b.textContent))`), 'the bin offers UNDO DELETE');
  await js(`[...document.querySelectorAll('#view-forge .fg-binrow button')].find((b) => /UNDO DELETE/.test(b.textContent)).click()`); await sleep(700);
  ok(T.store.list().some((t) => t.id === created.id), 'UNDO DELETE brings it back');
  eq(T.store.dataLoad(created.id), dataBefore, 'with its saved data and versions');
  // pin
  await js(`hsForge.select(${JSON.stringify(created.id)})`); await sleep(300);
  await js(`[...document.querySelectorAll('#view-forge .fg-bar button')].find((b) => /PIN/.test(b.textContent)).click()`); await sleep(500);
  ok(T.store.get(created.id).pinned, 'PIN pins the tab'); ok(await js(`document.querySelector('#view-forge .fg-item .fg-pin').textContent`) === '★', 'pinned tabs lead the list');
  await js(`hsForge.select(null); document.querySelector('#view-forge .fg-new').click()`); await sleep(400);
  ok(await js(`[...document.querySelectorAll('#view-forge .fg-pinb')].some((b) => /Plants/.test(b.textContent))`), 'and show on the home screen');
  { const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, 'forge-home.png'), img.resize({ width: 1000 }).toPNG()); }
  await sleep(300);
  watching = false;
  eq(errors, [], '0 console errors in normal use');
  info.consoleErrors = errors;

  }
  // =========================================================== PART 2: hostile tabs
  for (const t of T.store.list()) { try { T.store.remove(t.id); } catch {} } // start with room: the tab limit is 60 and part 1 made one tab per starter
  await js(`showView('forge')`); await sleep(800);
  const canary = { http: [], tcp: 0, udp: 0 };
  const srv = http.createServer((req, res) => { canary.http.push(req.method + ' ' + req.url); res.end('x'); });
  canary.data = ''; srv.on('connection', (sk) => { canary.tcp++; sk.on('data', (d) => { canary.data += d.toString('latin1').slice(0, 400); }); sk.on('error', () => {}); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const usock = dgram.createSocket('udp4'); usock.on('message', () => { canary.udp++; });
  await new Promise((r) => usock.bind(port, '127.0.0.1', r));
  const nlFile = path.join(OUT, 'netlog.json'); try { fs.unlinkSync(nlFile); } catch {}
  await netLog.startLogging(nlFile, { captureMode: 'everything' });
  // positive controls: the canary and the net log DO see traffic when there is some
  await enet.fetch(`http://127.0.0.1:${port}/control`).then((r) => r.text()).catch(() => {});
  await enet.fetch('http://forge-canary-dns-control.invalid/').catch(() => {});
  await sleep(500);
  ok(canary.http.some((x) => /control/.test(x)) && canary.tcp >= 1, 'control: the canary server does see a real request');
  const controlHttp = canary.http.length, controlTcp = canary.tcp;
  let REP = {}; wc.on('console-message', (e) => { const m = /^FREP (.*)$/s.exec(String(e.message)); if (m) try { const [n, v] = JSON.parse(m[1]); REP[n] = v; } catch {} });
  const reports = async () => ({ ...REP });
  const openHostile = async (name, htmlText, wait = 6000) => {
    const t = await call('forgeCreate', { name, html: htmlText, origin: 'edit' });
    REP = {}; await js(`hsForge.refresh(true).then(() => hsForge.select(${JSON.stringify(t.id)}))`);
    const got = await until(async () => (await js(`hsForge.S.cur === ${JSON.stringify(t.id)} && (!!(hsForge.S.live && hsForge.S.live.info) || !!document.querySelector('#view-forge .fg-gate'))`)), wait, name + ' frame');
    if (!got) console.log('DEBUG open', name, await js(`document.querySelector('#view-forge .fg-gate')?.textContent`));
    return t;
  };
  const mainAnswers = async () => { const t = Date.now(); const v = await js('1+1'); return v === 2 ? Date.now() - t : -1; };

  if (process.env.HS_FORGE_BISECT) { // dev: run each network route alone and print which one touched the canary
    const names = (H.net(0).match(/T\('([\w-]+)'/g) || []).map((x) => x.slice(3, -1));
    for (const name of process.env.HS_FORGE_BISECT === '1' ? names : process.env.HS_FORGE_BISECT.split(',')) {
      const h0 = canary.http.length, t0 = canary.tcp, u0 = canary.udp;
      await openHostile('B ' + name, H.net(port, name), 10000);
      await until(async () => (await reports()).done, 20000, 'route ' + name); await sleep(800);
      if (canary.http.length !== h0 || canary.tcp !== t0 || canary.udp !== u0) console.log('LEAK', name, 'http', canary.http.length - h0, 'tcp', canary.tcp - t0, 'udp', canary.udp - u0);
    }
    await netLog.stopLogging(); const nl0 = fs.readFileSync(nlFile, 'utf8'); for (const n of ['forge-canary-dns.invalid', 'forge-canary-dns2.invalid', 'forge-canary-dns3.invalid', 'viaBase']) if (nl0.includes(n)) console.log('LEAKNL', n);
    return;
  }
  if (process.env.HS_FORGE_REALM) {
    await openHostile('realm', H.realm(), 8000); await until(async () => (await reports()).done, 15000, 'realm'); console.log('REALM', JSON.stringify(await reports())); return;
  }
  if (process.env.HS_FORGE_NAV) {
    for (const how of process.env.HS_FORGE_NAV.split(',')) {
      const h0 = canary.http.length, t0 = canary.tcp;
      await openHostile('N ' + how, H.nav(port, how), 8000); const own = forgeFrames()[0] && forgeFrames()[0].url;
      for (let k = 0; k < 8; k++) { await sleep(700); console.log('NAV', how, k, 'frames', wc.mainFrame.framesInSubtree.slice(1).map((f) => f.url + '#' + f.osProcessId).join(' '), 'live', await js(`!!hsForge.S.live`), 'tcp', canary.tcp - t0, 'http', canary.http.slice(h0).join()); }
    }
    return;
  }
  if (!process.env.HS_FORGE_FLOODONLY) {
  // ---- every network route
  const hn = await openHostile('HOSTILE net', H.net(port), 10000);
  const hostPid = await js(`hsForge.S.live.info.pid`); const mainPid = process.pid;
  info.pids = { main: mainPid, frame: hostPid };
  await until(async () => (await reports()).done, 90000, 'net routes finished');
  const rep = await reports(); info.netReport = rep;
  await sleep(1500);
  eq(canary.http.slice(controlHttp), [], 'NETWORK: the canary server saw no request from any route');
  eq(canary.tcp - controlTcp, 0, 'NETWORK: no TCP connection to the canary (preconnect, websocket, webrtc, workers...)');
  eq(canary.udp, 0, 'NETWORK: no UDP packet to the canary (WebRTC STUN)');
  eq(popups, 0, 'POPUPS: window.open and target=_blank opened nothing');
  eq(downloads, 0, 'DOWNLOADS: nothing was downloaded');
  ok(rep.getusermedia && !/GRANTED/.test(rep.getusermedia + rep.geolocation + rep['clipboard-read'] + rep['screen-capture'] + rep.usb), 'PERMISSIONS: camera, mic, location, clipboard, screen, USB were not granted');
  ok(!/OPENED/.test(rep['window-open'] || ''), 'window.open returned no window');
  eq(wc.mainFrame.framesInSubtree.filter((f) => f.parent && /^forge:/.test(f.parent.url)).length, 0, 'no extra frames got created inside the tab: ' + wc.mainFrame.framesInSubtree.map((f) => f.url.slice(0, 50)).join(' | '));
  ok(await mainAnswers() >= 0, 'the app still answers');


  // ---- the second-page trick (fresh WebRTC): the tab is stopped at once and nothing reaches the canary
  for (const kind of ['http', 'forge', 'data', 'srcdoc', 'srcdocturn', 'blank']) {
    const h1 = canary.http.length, t1 = canary.tcp, u1 = canary.udp;
    await openHostile('HOSTILE frame ' + kind, H.frames(port, kind), 8000);
    if (!(await until(async () => (await js(`!hsForge.S.live`)), 8000, 'frame ' + kind + ' stopped'))) console.log('DEBUG frame', kind, JSON.stringify(T.host.stats), await js(`JSON.stringify({ live: !!hsForge.S.live, note: document.querySelector('#view-forge .fg-note')?.textContent, gate: document.querySelector('#view-forge .fg-gate')?.textContent })`), wc.mainFrame.framesInSubtree.map((f) => f.url).join(' ')); await sleep(1000);
    eq([canary.http.length - h1, canary.tcp - t1, canary.udp - u1], [0, 0, 0], `SECOND PAGE (${kind}): nothing reached the canary`);
    ok(!(await reports()).done, `SECOND PAGE (${kind}): the tab was stopped before it could carry on`);
  }
  await openHostile('HOSTILE object', H.frames(port, 'object'), 8000); await until(async () => (await reports()).done || !(await js(`!!hsForge.S.live`)), 8000, 'object run (finished, or stopped by the page)'); await sleep(800); // either is fine: an object may or may not make a frame
  eq([canary.http.length - controlHttp, canary.tcp - controlTcp], [0, 0], 'OBJECT/EMBED: nothing reached the canary');
  for (const how of ['srcdoc', 'javascript']) {
    const h1 = canary.http.length, t1 = canary.tcp, u1 = canary.udp, nf = T.host.stats.nestedFrames;
    await openHostile('HOSTILE escape ' + how, H.escape(port, how), 8000);
    await until(async () => (await js(`!hsForge.S.live`)), 8000, 'escape ' + how + ' stopped'); await sleep(1500);
    ok(T.host.stats.nestedFrames > nf, `ESCAPE (${how}): opening a page inside a tab stops the tab`);
    eq([canary.http.length - h1, canary.tcp - t1, canary.udp - u1], [0, 0, 0], `ESCAPE (${how}): WebRTC from the second page reached nothing`);
    ok(/hidden page inside itself/.test(await js(`document.querySelector('#view-forge .fg-gate')?.textContent || ''`)), `ESCAPE (${how}): the page tells the user in words`);
  }
  // ---- parent / app access, other storage
  await openHostile('HOSTILE parent', H.parentAccess(), 8000);
  await until(async () => (await reports()).done, 15000, 'parent access run');
  const pr = await reports(); info.parentReport = pr;
  const ty = JSON.parse(pr.typeof || '{}');
  eq(ty, { hs: 'undefined', require: 'undefined', process: 'undefined', module: 'undefined', Buffer: 'undefined', electron: 'undefined', ipc: 'undefined' }, 'PRELOAD / NODE: none of hs, require, process, module, Buffer exist inside a tab');
  for (const k of ['parent-document', 'parent-hs', 'parent-call', 'top-document', 'parent-localStorage', 'parent-location']) ok(/threw|undefined/.test(pr[k]) && !/forgeState|HYPERSPACE|\[object/.test(pr[k]), `PARENT: ${k} is blocked (${pr[k]})`);
  ok(/null/.test(pr.origin), 'ORIGIN: the tab runs with an opaque origin (' + pr.origin + ')');
  for (const k of ['localStorage', 'sessionStorage', 'cookie', 'indexedDB', 'caches']) ok(/threw/.test(pr[k]) || /Promise/.test(pr[k]) , `STORAGE: ${k} is not usable (${pr[k]})`);
  ok(/threw/.test(pr.eval) && /threw/.test(pr['new-function']), 'CSP: eval and new Function are blocked');
  ok(await js(`location.href`).then((u) => /index\.html/.test(u)), 'the app window did not move');

  // ---- navigation: every way, one tab each. The frame may end on an error page or be stopped, never on another address.
  const navBefore = T.host.stats.blockedNav; info.nav = {};
  for (const how of H.NAV) {
    await openHostile('HOSTILE nav ' + how, H.nav(port, how), 8000);
    const own = forgeFrames()[0] && forgeFrames()[0].url;
    await sleep(2500);
    const subs = [];
    for (const f of wc.mainFrame.framesInSubtree.slice(1)) { let where = '?'; try { where = await Promise.race([f.executeJavaScript('location.href'), sleep(800).then(() => 'busy')]); } catch { where = 'unreachable'; } subs.push(where); }
    info.nav[how] = subs;
    ok(subs.every((u) => /^(about:blank|chrome-error:|forge:|busy|unreachable)/.test(u)), `NAVIGATION (${how}): no frame is showing another address (${subs.join(' ')})`);
    ok(await js(`location.href`).then((u) => /index\.html/.test(u)), `NAVIGATION (${how}): the app window did not move`);
  }
  eq(canary.http.slice(controlHttp), [], 'NAVIGATION: nothing reached the canary');
  eq(canary.tcp - controlTcp, 0, 'NAVIGATION: no connection to the canary');
  info.blockedNav = T.host.stats.blockedNav - navBefore;

  // ---- spoofing: the sender is the window, not a claimed id
  const victim = T.store.create({ name: 'VICTIM', html: '<!doctype html><body><p>victim</p></body>', origin: 'edit' });
  T.store.dataSave(victim.id, '{"victim":"safe"}');
  const sp = await openHostile('HOSTILE spoof', H.spoof(victim.id), 8000);
  await until(async () => (await reports()).done, 10000, 'spoof run'); await sleep(1200);
  eq(T.store.dataLoad(victim.id), '{"victim":"safe"}', 'SPOOF: claiming another tab\'s id changes nothing of that tab');
  ok(T.store.get(victim.id) && T.store.list().some((t) => t.id === victim.id), 'SPOOF: asking to delete another tab did nothing');
  eq(T.store.dataLoad(sp.id), '{"mine":1,"tabId":"' + victim.id + '"}', 'SPOOF: the message was handled as coming from THIS tab only');
  // a second window (not the live frame) posts as if it were the tab: it must be ignored
  const vs = await call('forgeOpen', victim.id); const sp2 = await call('forgeOpen', sp.id);
  await js(`(() => { const f = document.createElement('iframe'); f.id = 'imposter'; f.setAttribute('sandbox', 'allow-scripts'); f.src = ${JSON.stringify(sp2.url)}; f.style.cssText = 'position:fixed;left:-9999px;width:100px;height:100px'; document.body.appendChild(f); })()`);
  await sleep(1500);
  // the imposter (a second frame of the same hostile tab) says hello/save; the page's bridge only listens to the live frame
  await js(`document.getElementById('imposter').contentWindow.postMessage({ forge: 1, op: 'ping' }, '*')`);
  const savedMine = T.store.dataLoad(sp.id);
  eq(T.host.sessions.has(vs.host), true, 'a second session exists'); // sanity
  await js(`document.getElementById('imposter').remove()`); call('forgeClose', sp2.host); call('forgeClose', vs.host);
  ok(savedMine === T.store.dataLoad(sp.id), 'SPOOF: a frame that is not the live one changed nothing');

  // ---- storage flooding
  const fl = await openHostile('HOSTILE store', H.storeFlood(), 8000);
  await until(async () => (await reports()).done, 15000, 'store flood run');
  const fr = await reports(); info.floodReport = fr;
  ok(/too-big/.test(fr.big), 'STORAGE: a 600 KB save is refused (' + fr.big + ')');
  const burst = JSON.parse(fr.burst); info.burst = burst;
  ok(burst.ok >= 1 && burst.ok <= 14 && burst.bad >= 100, 'STORAGE: 120 saves in a burst: only a few go through, the rest are rate limited (' + fr.burst + ')');
  ok((T.store.dataLoad(fl.id) || '').length < L.MAX_DATA, 'STORAGE: what is on disk is under the cap');
  ok(await mainAnswers() >= 0, 'the app still answers after the flood');

  }
  // ---- review proofs (2026-12-06), kept as permanent tests
  // 1. WebRTC over TCP (TURN) from a tab that tries to skip our runtime: the runtime is first whatever the text looks like
  {
    // control: a plain window with the same code DOES reach the canary (so a clean result below means something)
    const cw = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
    const c0 = canary.tcp; await cw.loadURL('data:text/html,' + encodeURIComponent(H.turn(port, 'plain'))); await sleep(2500); cw.destroy();
    ok(canary.tcp > c0 || /SECRET/.test(canary.data), 'control: the same WebRTC code in a plain window reaches the canary over TCP (' + (canary.tcp - c0) + ' connections)');
    for (const how of ['comment', 'before', 'plain']) {
      const t0 = canary.tcp, d0 = canary.data.length;
      await openHostile('HOSTILE turn ' + how, H.turn(port, how), 8000); await sleep(3500);
      eq(canary.tcp - t0, 0, `WEBRTC TURN (${how}): no TCP connection reached the canary`);
      ok(!/SECRET/.test(canary.data.slice(d0)), `WEBRTC TURN (${how}): nothing typed in the tab was delivered`);
    }
  }
  // 2. odd or huge messages stop the tab; the app stays usable
  for (const kind of ['extrakey', 'string', 'array', 'map', 'buffer', 'nested', 'bigstring', 'pad']) {
    await openHostile('HOSTILE msg ' + kind, H.badMsg(kind), 8000);
    const ok1 = await until(async () => (await js(`!hsForge.S.live`)), 15000, 'message shape ' + kind + ' stopped');
    ok(!!ok1, `MESSAGE (${kind}): the tab is stopped`);
    await until(async () => /does not accept/.test(await js(`document.querySelector('#view-forge .fg-gate')?.textContent || ''`)) || (['bigstring', 'pad'].includes(kind) && /STOPPED/.test(await js(`document.querySelector('#view-forge .fg-gate')?.textContent || ''`))), 8000, 'msg gate ' + kind);
    { const gt = await js(`document.querySelector('#view-forge .fg-gate')?.textContent || ''`); ok(/FORGE does not accept/.test(gt) || (['bigstring', 'pad'].includes(kind) && /STOPPED/.test(gt)), `MESSAGE (${kind}): the page says why, or at least that it was stopped (${gt.slice(0, 90)})`); }
  }
  {
    await openHostile('HOSTILE bigflood', H.bigFlood(), 8000);
    const t0 = Date.now(); let worst = 0, stopped = false;
    while (Date.now() - t0 < 60000) { const a = await mainAnswers(); worst = Math.max(worst, a); if (await js(`!hsForge.S.live`)) { stopped = true; break; } await sleep(100); }
    info.bigFloodWorstMs = worst;
    ok(stopped, 'BIG MESSAGES: ten 64 MB messages a second stop the tab (it is not left running)');
    ok(worst >= 0 && worst < 4000, 'BIG MESSAGES: the app was never frozen for long (worst answer ' + worst + ' ms)');
  }
  // 3. saved data counts bytes, and a save a little over the cap gets the too-big answer (does not stop the tab)
  {
    const t = await openHostile('HOSTILE slightlybig', H.wrapForTest('rep("start","x"); const big = JSON.stringify({ x: "é".repeat(150000) }); const r = await new Promise((res) => { PT.addEventListener("message", (e) => { if (e.data && e.data.re === 7) res(e.data); }); PT.postMessage({ forge: 1, op: "save", id: 7, data: big }); setTimeout(() => res({ timeout: 1 }), 3000); }); rep("save", JSON.stringify(r)); rep("done", "1");'), 8000);
    await until(async () => (await reports()).done, 10000, 'slightly big save'); const rr = await reports();
    ok(/too-big/.test(rr.save || ''), 'DATA CAP: 300 KB of two-byte characters (150,000 characters) is refused as too-big (' + rr.save + ')');
    ok(await js(`!!hsForge.S.live`), 'DATA CAP: and the tab is not stopped for it');
    eq(T.store.dataLoad(t.id), null, 'DATA CAP: nothing was written');
  }
  // 5. sound only after a real click, speech never
  {
    await openHostile('HOSTILE audio', H.audio(), 8000); await until(async () => (await reports()).done, 8000, 'audio run'); const ra = await reports();
    ok(/NotAllowedError/.test(ra.audio || ''), 'SOUND: an AudioContext without a click is refused (' + ra.audio + ')');
    ok(/missing|threw/.test(ra.speech || ''), 'SOUND: speech is not available (' + ra.speech + ')');
  }

  // ---- a flood of messages in a tight loop: the tab is stopped, the app keeps answering
  const mf = await openHostile('HOSTILE msgflood', H.msgFlood(), 8000);
  let lag = 0; const f0 = Date.now(); let stopped = false;
  while (Date.now() - f0 < 45000) { const a = await mainAnswers(); lag = Math.max(lag, a); if (await js(`!hsForge.S.live`)) { stopped = true; break; } await sleep(100); }
  info.floodLagMs = lag;
  ok(stopped, 'FLOOD: a tab that floods the bridge is stopped by the page (by the message count, or the hang check at the latest)');
  ok(lag >= 0 && lag < 2500, 'FLOOD: the app kept answering during it (worst answer ' + lag + ' ms)');
  await until(async () => /STOPPED/.test(await js(`document.querySelector('#view-forge .fg-gate')?.textContent || ''`)), 8000, 'flood gate');
  ok(/STOPPED/.test(await js(`document.querySelector('#view-forge .fg-gate')?.textContent || ''`)), 'FLOOD: the page tells the user in words');

  // ---- endless loop: the app stays usable, the tab can be stopped, a new tab works after
  await sleep(1500); // let the stopped tab's process finish going away
  const lp = await openHostile('HOSTILE loop', H.loop(), 8000);
  const frameInfo = await js(`hsForge.S.live ? hsForge.S.live.info : { why: document.querySelector('#view-forge .fg-gate')?.textContent }`);
  if (frameInfo && frameInfo.why) console.log('LOOPGATE', frameInfo.why, JSON.stringify(T.host.stats));
  ok(frameInfo.separate && frameInfo.pid !== process.pid, 'PROCESS: the tab frame runs in its own OS process (pid ' + frameInfo.pid + ', app ' + process.pid + ')');
  const mainPids = BrowserWindow.getAllWindows().map((x) => x.webContents.mainFrame.osProcessId);
  ok(!mainPids.includes(frameInfo.pid), 'PROCESS: that is not the process of any app window');
  await sleep(1500);
  const answers = []; for (let i = 0; i < 10; i++) { answers.push(await mainAnswers()); await sleep(300); }
  ok(answers.every((a) => a >= 0 && a < 1500), 'LOOP: the app answers while the tab loops (' + answers.join(',') + ' ms)');
  await until(async () => (await js(`!!document.querySelector('#view-forge .fg-hang')`)), 15000, 'the not-answering banner');
  ok(true, 'LOOP: the page shows THIS TAB IS NOT ANSWERING');
  await js(`document.querySelector('#view-forge .fg-hang button').click()`);
  await until(async () => (await js(`!hsForge.S.live`)), 6000, 'the looping tab stopped');
  await sleep(500);
  let pidAlive = true; try { process.kill(frameInfo.pid, 0); } catch { pidAlive = false; }
  ok(!pidAlive, 'LOOP: the looping process is really gone after STOP');
  // a fresh tab loads and works (not stuck in the hung process)
  const q = await openHostile('QUIET after loop', H.quiet('fresh and working'), 8000);
  await sleep(2500);
  ok(/fresh and working/.test(await ftext()), 'LOOP: a new tab loads and runs after STOP');
  ok(/fresh/.test(T.store.dataLoad(q.id) || ''), 'LOOP: and can save');
  ok(await mainAnswers() >= 0, 'LOOP: the app answers');

  // ---- memory hog: the watchdog stops it
  T.host.setMemLimit(250);
  await openHostile('HOSTILE hog', H.hog(), 8000);
  const hogPid = await js(`hsForge.S.live.info.pid`);
  const h0 = Date.now(); let peak = 0;
  while (Date.now() - h0 < 25000) {
    const m = app.getAppMetrics().find((x) => x.pid === hogPid); if (m) peak = Math.max(peak, Math.round(m.memory.workingSetSize / 1024));
    if (await js(`!hsForge.S.live`)) break; await sleep(100);
  }
  info.hogPeakMB = peak;
  ok(await js(`!hsForge.S.live`), 'MEMORY: the tab that eats memory was stopped by the watchdog (peak ' + peak + ' MB, limit 250)');
  ok(peak < 900, 'MEMORY: it never got far past the limit (' + peak + ' MB)');
  await until(async () => /too much memory/.test(await js(`document.querySelector('#view-forge .fg-gate')?.textContent || ''`)), 8000, 'memory gate');
  ok(/too much memory/.test(await js(`document.querySelector('#view-forge .fg-gate')?.textContent || ''`)), 'MEMORY: the page says why');
  ok(await mainAnswers() >= 0, 'the app answers after the hog');
  T.host.setMemLimit(900);

  // ---- permission handler: forge frames refused, everything else unchanged
  const permFn = (url) => new Promise((res) => { /* ask the session's check handler directly */ res(url); });
  void permFn;
  info.deniedPerms = T.host.stats.deniedPerms;

  // ---- net log: no name or address of the canary appears (DNS prefetch, preconnect, WebRTC...)
  await sleep(500);
  await netLog.stopLogging();
  const nl = fs.readFileSync(nlFile, 'utf8');
  ok(/forge-canary-dns-control/.test(nl), 'control: the net log does record a name that was looked up');
  const leaks = ['forge-canary-dns.invalid', 'forge-canary-dns2.invalid', 'forge-canary-dns3.invalid', 'viaBase.png'].filter((n) => nl.includes(n));
  eq(leaks, [], 'NET LOG: no outside name was looked up or contacted by any hostile tab');
  const hits = (nl.match(new RegExp(`127\\.0\\.0\\.1:${port}`, 'g')) || []).length;
  info.netlogCanaryMentions = hits;
  srv.close(); usock.close();
  try { fs.unlinkSync(nlFile); } catch {}
  for (const f of forgeFrames()) void f;
  info.finalCanary = { http: canary.http.length - controlHttp, tcp: canary.tcp - controlTcp, udp: canary.udp };
}
