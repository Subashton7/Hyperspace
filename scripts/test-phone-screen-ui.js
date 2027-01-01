// The phone's SCREEN page in a hidden 375x812 window: real touches (DevTools protocol), real WebSockets to a real src/remote.js, a made-up
// desktop as the laptop's screen (never the real one), clicks and keys only recorded.  QUIET=1 npx electron scripts/test-phone-screen-ui.js <folder>
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const out = process.argv.slice(2).find((a) => !a.startsWith('-') && !/test-phone-screen-ui/.test(a)) || path.join(os.tmpdir(), 'hs-screen-ui');
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-screenui-')); app.setPath('userData', path.join(tmp, 'p'));
const LOG = path.join(out, 'ui-test.txt'); fs.writeFileSync(LOG, '');
const say = (...a) => { console.log(...a); fs.appendFileSync(LOG, a.join(' ') + '\n'); };
const { Remote } = require('../src/remote'), PORT = 7795, wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, bad = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; say(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${x}`); };
const DESK = `<body style="margin:0;width:1920px;height:1080px;overflow:hidden;background:linear-gradient(135deg,#0b2a3a,#102018);font:15px Segoe UI;color:#111">
<div style="position:absolute;left:140px;top:90px;width:900px;height:640px;background:#fff"><div style="background:#ddd;padding:8px">Notes (made-up test window) <span style="float:right">_ &#9633; X</span></div>
<div style="padding:20px"><h2>Packing list</h2>${['Headphones', 'USB stick', 'Charger', 'Water bottle', 'Earplugs'].map((x) => `<p>&#9744; ${x}</p>`).join('')}
<p style="font-size:11px">This line is very small on purpose: it should be easy to read after zooming in.</p><button style="font-size:11px">Save</button> <button style="font-size:11px">Cancel</button></div></div>
<div style="position:absolute;left:1120px;top:200px;width:620px;height:460px;background:#1c1c28;color:#dde;padding:20px"><h2>Music player</h2>Track 4 of 12</div>
<div style="position:absolute;bottom:0;width:100%;height:48px;background:#181818;color:#eee;text-align:center;line-height:48px">Start &nbsp; Search &nbsp; Files &nbsp; Notes &nbsp; Music</div></body>`;
process.on('unhandledRejection', (e) => { say('FAIL  crashed', e?.stack || e); app.exit(1); });
app.whenReady().then(async () => {
  const d = new BrowserWindow({ show: false, width: 1920, height: 1080, useContentSize: true, webPreferences: { offscreen: true } });
  let pic = null; d.webContents.on('paint', (e, r, img) => { if (!img.isEmpty()) pic = img; });
  await d.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(DESK));
  for (let i = 0; i < 40 && (!pic || i < 5); i++) { d.webContents.invalidate(); await wait(150); }
  if (!pic) { say('FAIL  no made-up desktop'); return app.exit(1); }
  const desk = pic.resize({ width: 1920, height: 1080 }); d.webContents.stopPainting();
  const S = { on: true, mouse: true, keys: true, ops: [], vols: [], lapVol: 0.9, song: 'First song', grabs: [], last: '', secure: false, mons: [[1920, 1080], [1920, 1080]] };
  const remote = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: { core: async (cmd, a) => { if (cmd === 'audio.volume') { S.vols.push(a); if (S.volBad) throw new Error('no sound device'); await wait(30); return { level: a.level ?? 0.5, muted: !!a.muted }; } if (cmd === 'audio.getVolume') return { level: S.lapVol, muted: false }; if (cmd === 'media.get') return { available: true, title: S.song, artist: 'Test', status: 'playing' }; if (cmd === 'media.cmd') { S.media = a.action; S.song = 'Second song'; return { available: true, title: S.song, artist: 'Test', status: 'playing' }; } return {}; }, perf: async () => ({ cpu: 9, mem: { used: 8e9, total: 16e9, pct: 50 } }), getState: async () => ({}) } });
  const valid = (h) => remote.phones().some((p) => p.hash === h);
  const grab = async (a) => {
    S.grabs.push(a);
    if (S.secure) { S.last = ''; return { secure: true }; }
    const k = [a.mon, a.x, a.y, a.w, a.h, a.ow].join(); if (!a.full && k === S.last) return { same: true }; S.last = k;
    const w = Math.round(a.w * 1920), h = Math.round(a.h * 1080);
    const i = desk.crop({ x: Math.min(1920 - w, Math.floor(a.x * 1920)), y: Math.min(1080 - h, Math.floor(a.y * 1080)), width: w, height: h }).resize({ width: Math.min(w, a.ow), quality: 'best' }), z = i.getSize();
    return { ow: z.width, oh: z.height, x: 0, y: 0, w: z.width, h: z.height, jpg: i.toJPEG(a.q).toString('base64') };
  };
  remote.screen = require('../src/phone-screen')({ enabled: () => S.on, coreUp: () => true, valid, control: () => S.mouse, keys: () => S.keys, list: async () => ({ mons: S.mons }), finish: async () => { S.last = ''; }, grab });
  remote.mouse = require('../src/phone-mouse')({ remote, enabled: () => S.mouse, screen: () => S.on, keys: () => S.keys, admin: () => false, coreUp: () => true, valid, inject: async (ops) => { S.ops.push(...ops); return {}; }, release: async () => { S.ops.push(['RELEASE']); }, alive: async () => {} });
  await remote.start(PORT, 'k'.repeat(24), '127.0.0.1', null); const T = remote.trustPhone('127.0.0.1', 'iPhone');
  const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } }); w.webContents.setAudioMuted(true);
  const errs = []; w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errs.push(e.message); });
  const js = (s) => w.webContents.executeJavaScript(s), dbg = w.webContents.debugger; dbg.attach('1.3');
  const touch = (type, pts = []) => dbg.sendCommand('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: p[2] ?? i + 1 })) });
  const tap = async (x, y) => { await touch('touchStart', [[x, y]]); await wait(40); await touch('touchEnd'); await wait(120); };
  const shot = async (f) => { w.webContents.invalidate(); await wait(400); for (let i = 0; i < 4; i++) { try { fs.writeFileSync(path.join(out, f + '.png'), (await w.webContents.capturePage()).toPNG()); return; } catch { await wait(300); } } say('      no picture of', f); };
  const st = () => js(`document.querySelector('#sc-st').textContent`), ops = () => S.ops.filter((o) => o[0] !== 'RELEASE'), J = JSON.stringify;
  const box = (s) => js(`(() => { const b = document.querySelector('${s}').getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height, x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 }; })()`);
  try {
    await w.loadURL('data:text/html,x').catch(() => {}); await dbg.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await w.loadURL(`http://127.0.0.1:${PORT}/renderer/phone.html?mode=phone#k=${T.token}`); await wait(2000);
    ok('HOME lists SCREEN', await js(`PhoneUI.show('hub'), !!document.querySelector('#hub [data-go="screen"]')`));
    await js(`PhoneUI.show('screen')`); await wait(1500);
    ok('the page connects, pictures and clicks', /^LIVE · /.test(await st()) && !/NO CLICKS/.test(await st()), await st());
    ok('the made-up desktop is really drawn', await js(`(() => { const c = document.querySelector('#sc-cv'), x = c.getContext('2d').getImageData(0, c.height >> 1, c.width, 1).data; let lo = 255, hi = 0; for (let i = 0; i < x.length; i += 4) { lo = Math.min(lo, x[i]); hi = Math.max(hi, x[i]); } return hi - lo > 150; })()`));
    let s = await box('#sc-stage'); const bar = await box('.sc-bar'), tabs = await box('#tabs');
    ok('nothing overlaps: picture, bar, tab bar', s.h > 400 && s.b <= bar.t + 1 && bar.b <= tabs.t + 1, J([s, bar, tabs]));
    ok('nothing runs off the side', await js(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.sc-bar button')].every((b) => b.getBoundingClientRect().right <= innerWidth + 1)`));
    await shot('1-whole');
    // ---- the spot: a quarter across the laptop's screen, half down ----
    const spot = [s.l + s.w * 0.25, s.y], [px, py] = spot; S.ops.length = 0; await tap(...spot);
    ok('a tap clicks exactly there on the laptop', ops().map((o) => o[0]).join('') === 'adu' && Math.abs(ops()[0][1] - 0.25) < 0.004 && Math.abs(ops()[0][2] - 0.5) < 0.004, J(ops()));
    await wait(400); S.ops.length = 0; await tap(px, s.t + 15); ok('a tap on the black edge does nothing', !ops().length, J(ops()));
    await wait(400); S.ops.length = 0; await touch('touchStart', [spot]); await wait(750); await touch('touchEnd'); await wait(120);
    ok('press and hold = right click', J(ops().slice(1)) === '[["d","r"],["u","r"]]', J(ops()));
    // ---- pinch ----
    S.ops.length = 0; S.grabs.length = 0;
    await touch('touchStart', [[px - 15, py, 1], [px + 15, py, 2]]);
    for (let i = 1; i <= 12; i++) { await touch('touchMove', [[px - 15 - i * 5, py, 1], [px + 15 + i * 5, py, 2]]); await wait(16); }
    await touch('touchEnd'); await wait(900);
    const g = S.grabs.at(-1); ok('pinching zooms in, and the laptop is asked for just that part', g?.w < 0.4 && !ops().length, J([g, ops()]));
    await shot('2-zoomed');
    S.ops.length = 0; await tap(px, py); const at0 = ops()[0]; ok('zoomed in, a tap still lands on the spot under the finger', Math.abs(at0[1] - 0.25) < 0.01 && Math.abs(at0[2] - 0.5) < 0.01, J(ops()));
    await wait(400); S.ops.length = 0; await tap(px + 10, py); const step = (ops()[0][1] - at0[1]) * 1920;
    ok('zoomed in, 10 points of finger are few laptop pixels (51 when not zoomed)', step > 2 && step < 22, step); say('      10 points of finger =', step.toFixed(1), 'laptop pixels');
    await wait(400); S.ops.length = 0; await touch('touchStart', [[px + 60, py]]);
    for (let i = 1; i <= 6; i++) { await touch('touchMove', [[px + 60 - i * 12, py]]); await wait(16); }
    await touch('touchEnd'); await wait(500); ok('one finger moves the zoomed picture, no click', !ops().length && S.grabs.at(-1).x > g.x, J([g.x, S.grabs.at(-1).x, ops()]));
    // ---- drag, scroll ----
    S.ops.length = 0; await tap(px, py); await touch('touchStart', [[px, py]]);
    for (let i = 1; i <= 6; i++) { await touch('touchMove', [[px + i * 12, py]]); await wait(20); }
    await touch('touchEnd'); await wait(150); const seq = ops().map((o) => o[0]).join(''); ok('tap, then hold and slide = drag', /^aduada+u$/.test(seq), seq);
    await wait(400); S.ops.length = 0; await touch('touchStart', [[px, py, 1], [px + 40, py, 2]]);
    for (let i = 1; i <= 6; i++) { await touch('touchMove', [[px, py + i * 14, 1], [px + 40, py + i * 14, 2]]); await wait(16); }
    await touch('touchEnd'); await wait(200); ok('two fingers together scroll, no click', ops().some((o) => o[0] === 'w' && o[1] > 0) && !ops().some((o) => o[0] === 'd'), J(ops()));
    let b = await box('#sc-fit'); await tap(b.x, b.y); await wait(500); ok('WHOLE shows the whole screen again', S.grabs.at(-1).w === 1, J(S.grabs.at(-1)));
    b = await box('#sc-mon'); await tap(b.x, b.y); await wait(500); ok('the second monitor is one tap away', S.grabs.at(-1).mon === 1 && /2/.test(await js(`document.querySelector('#sc-mon').textContent`)), J(S.grabs.at(-1))); await tap(b.x, b.y);
    // ---- keyboard ----
    S.ops.length = 0; await js(`document.querySelector('#sc-kb').click()`); await wait(400); w.webContents.focus();
    ok('KEYBOARD opens the box and the key row', await js(`!document.querySelector('#sc-keys').classList.contains('hidden') && document.activeElement.id === 'sc-type'`));
    await dbg.sendCommand('Input.insertText', { text: 'helo' }); await wait(100); await js(`(() => { const t = document.querySelector('#sc-type'); t.value = 'hello '; t.dispatchEvent(new Event('input')); })()`); await wait(150);
    ok('typing goes across, a correction takes back only what changed', J(ops()) === '[["t","helo"],["k","back"],["t","lo "]]', J(ops()));
    S.ops.length = 0; b = await box('[data-key="tab"]'); await tap(b.x, b.y); ok('a key in the row is pressed once and the box keeps the focus', J(ops()) === '[["k","tab"]]' && await js(`document.activeElement.id === 'sc-type'`), J(ops()));
    S.ops.length = 0; for (const type of ['keyDown', 'keyUp']) await dbg.sendCommand('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wait(100); ok('Enter goes across and empties the box', J(ops()) === '[["k","enter"]]' && await js(`document.querySelector('#sc-type').value === ''`), J(ops()));
    await shot('3-keyboard'); await js(`document.querySelector('#sc-kb').click()`); await wait(300);
    // ---- sideways ----
    w.setContentSize(812, 375); await wait(900); s = await box('#sc-stage');
    ok('sideways the picture gets the whole phone', s.t < 2 && s.h > 300 && s.w > 780 && await js(`getComputedStyle(document.querySelector('#tabs')).display === 'none'`), J(s));
    S.ops.length = 0; await tap(s.x, s.y); ok('sideways a tap in the middle is the middle', Math.abs(ops()[0]?.[1] - 0.5) < 0.004 && Math.abs(ops()[0]?.[2] - 0.5) < 0.004, J(ops())); await shot('4-sideways');
    w.setContentSize(375, 812); await wait(700);
    // ---- locked, leaving, look only, off ----
    S.secure = true; await wait(1300); S.ops.length = 0; ok('a locked laptop is said plainly', /LOCKED/.test(await js(`document.querySelector('#sc-msg').innerText`))); await tap(...spot); ok('...and taps do nothing', !ops().length); await shot('5-locked');
    S.secure = false; await wait(1300); ok('...and the picture comes back by itself', await js(`document.querySelector('#sc-msg').classList.contains('hidden')`));
    await touch('touchStart', [spot]); await wait(40); await touch('touchEnd'); await wait(60); await touch('touchStart', [spot]); await wait(600); const held = ops().at(-1)?.[0]; await js(`PhoneUI.show('hub')`); await wait(500);
    ok('leaving the page in the middle of a drag lets go', held === 'd' && ['RELEASE', 'u'].includes(S.ops.at(-1)[0]), J([held, S.ops.slice(-3)])); await touch('touchEnd');
    ok('...and nobody is watching any more', !remote.screen.state().who && !remote.mouse.state().who);
    S.mouse = false; S.keys = false; await js(`PhoneUI.show('screen')`); await wait(1300); S.ops.length = 0; await tap(...spot); ok('PHONE MOUSE off: LOOK ONLY, taps do nothing', (await st()) === 'LOOK ONLY' && !S.ops.length, await st());
    S.on = false; remote.screen.setEnabled(); await wait(500); ok('switched off: says where to switch it on', /PHONE LINK > PHONE SCREEN/.test(await js(`document.querySelector('#sc-msg').innerText`))); await shot('6-off');
    ok('no errors in the page', !errs.filter((e) => !/WebSocket|favicon|404|Failed to load/.test(e)).length, errs.join(' | ').slice(0, 400));
    // ---- the laptop's switches ----
    // ---- the laptop's volume (CONTROL): the finger may start anywhere on the bar ----
    await js(`PhoneUI.show('laptop')`); await wait(900); await js(`document.querySelector('#vol').scrollIntoView({ block: 'center' })`); await wait(300);
    const v = await box('#vol'), val = () => js(`+document.querySelector('#vol').value`), at = (f) => v.l + 14 + (v.w - 28) * f; S.vols.length = 0;
    ok('volume shows what the laptop has', (await val()) === 90, await val());
    await touch('touchStart', [[at(0.2), v.y]]); for (const f of [0.25, 0.3, 0.4, 0.5]) { await touch('touchMove', [[at(f), v.y]]); await wait(30); } await touch('touchEnd'); await wait(300);
    ok('a drag that starts far from the knob moves the volume, and it ends where the finger ended', Math.abs(S.vols.at(-1)?.level - 0.5) < 0.02 && Math.abs((await val()) - 50) <= 1, J([S.vols, await val()]));
    S.vols.length = 0; await tap(at(0.3), v.y); await wait(200); ok('a tap on the bar sets it there', Math.abs(S.vols.at(-1)?.level - 0.3) < 0.02, J(S.vols));
    S.vols.length = 0; await touch('touchStart', [[at(0.8), v.y]]); for (const dy of [10, 25, 45]) { await touch('touchMove', [[at(0.8), v.y - dy]]); await wait(30); } await touch('touchEnd'); await wait(200);
    ok('scrolling the page across it changes nothing', !S.vols.length, J(S.vols));
    S.volBad = true; await js(`document.querySelector('#vol').scrollIntoView({ block: 'center' })`); await wait(200); const v2 = await box('#vol'); await tap(at(0.6), v2.y); await wait(250);
    ok('when the laptop says no, the phone says so', /VOLUME: no sound device/i.test(await js(`document.body.innerText`))); S.volBad = false; await wait(1500);
    S.song = 'Third song'; S.lapVol = 0.42; await wait(4800); ok('a new song and a volume changed on the laptop show up by themselves', /Third song/.test(await js(`document.querySelector('#wm').innerText`)) && (await val()) === 42, J([await js(`document.querySelector('#wm').innerText`), await val()]));
    await js(`document.querySelector('[data-wm="next"]').click()`); await wait(300); ok('NEXT reaches the laptop and the card follows', S.media === 'next' && /Second song/.test(await js(`document.querySelector('#wm').innerText`))); await shot('9-volume');
    await w.loadURL('about:blank');
    await js(`(() => { window.__c = []; window.__s = { enabled: false, helper: true, mouse: true, keys: false, who: null }; window.hs = { remote: false, on: () => {}, call: async (n, a) => { __c.push([n, a]); if (n === 'phoneScreenSet') { if (window.__no) throw new Error('x'); if (a.on != null) __s.enabled = a.on; if (a.keys != null) __s.keys = a.keys; } return { ...__s }; } }; document.body.innerHTML = '<div id="link-modal"><div class="link-body"><div id="link-mouse"></div></div></div>'; })()`);
    await js(fs.readFileSync(path.join(__dirname, '../renderer/phone-screen-link.js'), 'utf8')); await wait(200); const txt = () => js(`document.querySelector('#link-screen').innerText`);
    ok('the laptop\'s switch is off at first and hides KEYBOARD until it is on', /OFF/.test(await txt()) && !(await js(`!!document.querySelector('#ps-keys')`)), await txt());
    await js(`document.querySelector('#ps-sw').click()`); await wait(150); ok('TURN ON works, KEYBOARD is still off', await js(`__s.enabled && !__s.keys && !!document.querySelector('#ps-keys')`));
    await js(`window.__no = 1; document.querySelector('#ps-keys').click()`); await wait(150); ok('refused while a phone is connected: says why', /connected right now/.test(await txt()), await txt());
  } catch (e) { bad++; say('FAIL  crashed', e.stack || e); }
  remote.stop(); say(`\n${n - bad}/${n} passed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  app.exit(bad ? 1 : 0);
});
