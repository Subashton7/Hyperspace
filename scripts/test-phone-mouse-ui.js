// PHONE MOUSE page in a hidden 375x812 window (never shown, never focused, no sound), real touch events through the DevTools protocol,
// real WebSocket to a real src/remote.js on its own port; the injector only records. Screenshots of the page.
//   QUIET=1 npx electron scripts/test-phone-mouse-ui.js <shots folder>
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
// (Electron on Windows does not always pass console.log to a pipe: every line also goes to <shots folder>/ui-test.txt)
{ const _log = console.log, f = process.argv.slice(2).find((a) => !a.startsWith('-') && !/test-phone-mouse-ui/.test(a)); if (f) { fs.mkdirSync(f, { recursive: true }); try { fs.writeFileSync(path.join(f, 'ui-test.txt'), ''); } catch {} }
  console.log = (...a) => { _log(...a); if (f) { try { fs.appendFileSync(path.join(f, 'ui-test.txt'), a.join(' ') + String.fromCharCode(10)); } catch {} } }; }
const { Remote } = require('../src/remote');
const createMouse = require('../src/phone-mouse');
const shots = process.argv.slice(2).find((a) => !a.startsWith('-') && !/test-phone-mouse-ui/.test(a));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-mouseui-'));
app.setPath('userData', path.join(tmp, 'profile'));
const PORT = 7792, wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${x}`); };
const rec = { log: [], enabled: true, up: true };
const remote = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 'trusted.json'), api: { perf: async () => ({ cpu: 9, mem: { used: 8e9, total: 16e9, pct: 50 } }), getState: async () => ({}) } });
const mouse = createMouse({ remote, enabled: () => rec.enabled, admin: () => false, coreUp: () => rec.up, elevated: () => false, valid: (h) => remote.phones().some((p) => p.hash === h),
  inject: async (ops) => { rec.log.push(...ops.map((o) => o.join(' '))); return { ok: true }; }, release: async () => { rec.log.push('RELEASE'); }, alive: async () => {} });
remote.mouse = mouse;
app.whenReady().then(async () => {
  const st = await remote.start(PORT, 'k'.repeat(24), '127.0.0.1', null); console.log('laptop door:', JSON.stringify(st));
  const T = remote.trustPhone('127.0.0.1', 'Mozilla/5.0 (iPhone)');
  const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  const js = (s) => w.webContents.executeJavaScript(s);
  const dbg = w.webContents.debugger; dbg.attach('1.3'); console.log('window made');
  let emu = false;
  const touch = (type, pts) => dbg.sendCommand('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: p[2] ?? i + 1, radiusX: 8, radiusY: 8, force: 1 })) });
  const shot = async (f) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); w.webContents.invalidate(); await wait(500); fs.writeFileSync(path.join(shots, `${f}.png`), (await w.webContents.capturePage()).toPNG()); };
  const open = async () => { console.log('opening the page'); await w.loadURL('about:blank'); if (!emu) { emu = true; await dbg.sendCommand('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); } await w.loadURL(`http://127.0.0.1:${PORT}/renderer/phone.html?mode=phone#k=${T.token}`); await wait(2500); };
  const ops = () => rec.log.filter((x) => x !== 'RELEASE');
  try {
    // ---- CONTROL has the card, MORE has the tab ----
    await open();
    await js(`PhoneUI.show('control')`); await wait(300);
    ok('CONTROL has a MOUSE card with one OPEN button', await js(`!!document.querySelector('#ms-ctl #ms-open')`));
    ok('HOME lists MOUSE', await js(`PhoneUI.show('hub'), !!document.querySelector('#hub [data-go="mouse"]')`));
    await js(`document.querySelector('#ms-open').click()`); await wait(1500);
    ok('one tap opens the touchpad and it connects (the CSP lets the page open its own WebSocket)', await js(`PhoneUI.tab() === 'mouse' && /LIVE/.test(document.querySelector('#ms-st').textContent)`), await js(`document.querySelector('#ms-st').textContent`));
    ok('the laptop sees one phone controlling', !!mouse.state().who);
    // ---- layout ----
    const L = await js(`(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      return { pad: r('#ms-pad'), btns: r('.ms-btns'), set: r('.ms-set'), tabs: r('#tabs'), top: r('.top'), l: r('#ms-l'), rr: r('#ms-r'), hold: r('#ms-hold'), iw: innerWidth, ih: innerHeight, sw: document.documentElement.scrollWidth, ms: getComputedStyle(document.querySelector('main')).overflowY }; })()`);
    ok('the pad is big (more than 300 wide, 250 tall)', L.pad.w > 300 && L.pad.h > 250, JSON.stringify(L.pad));
    ok('an edge margin of 24+ px on both sides (iPhone back swipe)', L.pad.l >= 24 && L.iw - L.pad.r >= 24, `${L.pad.l} / ${L.iw - L.pad.r}`);
    ok('nothing overlaps: pad, buttons, settings, tab bar are stacked', L.pad.b <= L.btns.t + 1 && L.btns.b <= L.set.t + 1 && L.set.b <= L.tabs.t + 1, JSON.stringify([L.pad.b, L.btns.t, L.btns.b, L.set.t, L.set.b, L.tabs.t]));
    ok('LEFT, HOLD, RIGHT sit side by side, each at least 60 px tall and 80 wide', L.l.r <= L.hold.l + 1 && L.hold.r <= L.rr.l + 1 && L.l.h >= 60 && L.l.w >= 80 && L.rr.w >= 80, JSON.stringify([L.l, L.hold, L.rr]));
    ok('the page does not scroll sideways, main does not scroll', L.sw <= L.iw && L.ms === 'hidden');
    await shot('mouse-portrait-live');
    // ---- gestures through real touch events ----
    const cx = Math.round((L.pad.l + L.pad.r) / 2), cy = Math.round((L.pad.t + L.pad.b) / 2);
    rec.log.length = 0;
    await touch('touchStart', [[cx, cy]]); await wait(40); await touch('touchEnd', []); await wait(150);
    ok('a tap on the pad = left click at the laptop', ops().join() === 'd l,u l', ops().join());
    rec.log.length = 0;
    await touch('touchStart', [[cx - 60, cy]]); for (let i = 1; i <= 8; i++) { await touch('touchMove', [[cx - 60 + i * 15, cy + i * 3]]); await wait(18); } await touch('touchEnd', []); await wait(150);
    const mv = ops().filter((x) => x.startsWith('m ')).map((x) => x.split(' ').map(Number));
    ok('one finger moving moves the pointer right and down, with no click', mv.length >= 2 && mv.reduce((s, m) => s + m[1], 0) > 150 && mv.reduce((s, m) => s + m[2], 0) > 20 && !ops().some((x) => /^[du] /.test(x)), ops().join());
    ok('...and the page did not swipe to another tab or scroll', await js(`PhoneUI.tab() === 'mouse' && document.querySelector('main').scrollTop === 0`));
    rec.log.length = 0;
    await touch('touchStart', [[cx - 20, cy, 1], [cx + 20, cy, 2]]); await wait(30);
    for (let i = 1; i <= 6; i++) { await touch('touchMove', [[cx - 20, cy + i * 14, 1], [cx + 20, cy + i * 14, 2]]); await wait(18); } await touch('touchEnd', []); await wait(200);
    const wv = ops().filter((x) => x.startsWith('w ')).map((x) => +x.split(' ')[1]);
    ok('two fingers dragging down = scroll up (natural), and the page itself stayed still', wv.length >= 1 && wv.reduce((s, v) => s + v, 0) > 100 && await js(`document.querySelector('main').scrollTop === 0 && PhoneUI.tab() === 'mouse'`), ops().join());
    rec.log.length = 0;
    await touch('touchStart', [[cx - 20, cy, 1], [cx + 20, cy, 2]]); await wait(40); await touch('touchEnd', []); await wait(200);
    ok('a two-finger tap = right click', ops().join() === 'd r,u r', ops().join());
    rec.log.length = 0;
    await touch('touchStart', [[cx, cy, 1]]); for (let i = 1; i <= 10; i++) { await touch('touchMove', [[cx + i * 20, cy, 1]]); await wait(10); } await touch('touchEnd', []); await wait(200);
    ok('a fast sideways swipe on the pad does not change tab (the app\'s own swipe is off there)', await js(`PhoneUI.tab() === 'mouse'`));
    rec.log.length = 0;
    const bl = { x: Math.round((L.l.l + L.l.r) / 2), y: Math.round((L.l.t + L.l.b) / 2) };
    await touch('touchStart', [[bl.x, bl.y, 7]]); await wait(60);
    ok('LEFT held: the laptop gets the button down', ops().join() === 'd l', ops().join());
    await touch('touchStart', [[bl.x, bl.y, 7], [cx, cy, 8]]); for (let i = 1; i <= 6; i++) { await touch('touchMove', [[bl.x, bl.y, 7], [cx + i * 12, cy + i * 6, 8]]); await wait(18); }
    await touch('touchEnd', [[bl.x, bl.y, 7]]); await wait(100);
    ok('LEFT with one thumb + a finger moving on the pad = a drag (moves while the button is down, no scroll)', ops().some((x) => x.startsWith('m ')) && !ops().some((x) => x.startsWith('w ')), ops().join());
    await touch('touchEnd', []); await wait(150);
    ok('LEFT let go: the button comes up', ops().slice(-1)[0] === 'u l', ops().join());
    rec.log.length = 0;
    const hb = await js(`(() => { const b = document.querySelector('#ms-hold').getBoundingClientRect(); return [Math.round((b.left + b.right) / 2), Math.round((b.top + b.bottom) / 2)]; })()`);
    await touch('touchStart', [[hb[0], hb[1], 3]]); await wait(40); await touch('touchEnd', []); await wait(150);
    ok('HOLD on: left button down', ops().join() === 'd l', ops().join());
    await shot('mouse-portrait-holding');
    await js(`PhoneUI.show('notes')`); await wait(500);
    ok('leaving the page lets go of HOLD at once', ops().join() === 'd l,u l' || ops().slice(-1)[0] === 'u l' || rec.log.slice(-1)[0] === 'RELEASE', rec.log.join());
    ok('...and the laptop session closes', await (async () => { for (let i = 0; i < 20; i++) { if (!mouse.state().who) return true; await wait(100); } return false; })());
    // ---- hiding the app mid-hold ----
    await js(`PhoneUI.show('mouse')`); await wait(1500);
    rec.log.length = 0;
    await touch('touchStart', [[bl.x, bl.y, 7]]); await wait(100);
    await js(`Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))`); await wait(400);
    ok('the app going to the background with LEFT held: released', rec.log.slice(-1)[0] === 'RELEASE' || ops().slice(-1)[0] === 'u l', rec.log.join());
    await touch('touchEnd', []);
    await js(`Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))`); await wait(1500);
    // ---- a LEFT whose finger lifted while the link was down must work again after the reconnect ----
    ok('the page reconnected after coming back', await js(`/LIVE/.test(document.querySelector('#ms-st').textContent)`));
    rec.log.length = 0; await touch('touchStart', [[bl.x, bl.y, 9]]); await wait(80); const afterDrop = ops().join(); await touch('touchEnd', []); await wait(150);
    ok('after the reconnect LEFT works again (press = down, lift = up)', afterDrop === 'd l' && ops().join() === 'd l,u l', ops().join());
    // ---- tap, then touch down and hold still, with real touches: one clock for touches and the hold timer ----
    rec.log.length = 0;
    await touch('touchStart', [[cx, cy, 1]]); await wait(40); await touch('touchEnd', []); await wait(60);
    await touch('touchStart', [[cx, cy, 1]]); await wait(650); const heldStill = ops().join(); await touch('touchEnd', []); await wait(150);
    ok('tap, then hold still: the button goes down after the hold, up on lift', heldStill === 'd l,u l,d l' && ops().join() === 'd l,u l,d l,u l', `${heldStill} / ${ops().join()}`);
    // ---- landscape ----
    w.setContentSize(812, 375); await wait(900);
    const LS = await js(`(() => { const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      return { pad: r('#ms-pad'), btns: r('.ms-btns'), set: r('.ms-set'), tabs: r('#tabs'), top: r('.top'), l: r('#ms-l'), rr: r('#ms-r'), hold: r('#ms-hold'), iw: innerWidth, ih: innerHeight }; })()`);
    ok('landscape: the pad is at least 250 wide and 100 tall, buttons in a column to its right, edge margin kept', LS.pad.w >= 250 && LS.pad.h >= 100 && LS.btns.l >= LS.pad.r - 1 && LS.pad.l >= 24 && LS.iw - LS.btns.r >= 24, JSON.stringify(LS));
    ok('landscape: nothing overlaps (buttons stacked, all above the tab bar)', LS.l.b <= LS.hold.t + 1 && LS.hold.b <= LS.rr.t + 1 && LS.set.b <= LS.tabs.t + 1 && LS.pad.b <= LS.set.t + 1 && LS.l.h >= 40, JSON.stringify(LS));
    await shot('mouse-landscape-live');
    w.setContentSize(375, 812); await wait(700);
    // ---- the cards ----
    rec.enabled = false; mouse.setEnabled(); await wait(600);
    ok('switch turned off on the laptop: the live session ends', !mouse.state().who);
    await open(); await js(`PhoneUI.show('mouse')`); await wait(1500);
    const card = await js(`document.querySelector('#ms-msg').innerText`);
    ok('the phone says to turn it on on the laptop: PHONE LINK > PHONE MOUSE', /PHONE LINK > PHONE MOUSE/.test(card) && /OFF/.test(card), card);
    ok('...and the pad is dimmed and does nothing', await js(`document.querySelector('#ms-pad').classList.contains('off')`));
    rec.log.length = 0; await touch('touchStart', [[cx, cy]]); await wait(40); await touch('touchEnd', []); await wait(200);
    ok('...a tap while off sends nothing to the laptop', rec.log.length === 0, rec.log.join());
    await shot('mouse-portrait-off');
    rec.enabled = true; await wait(4600);
    ok('switched on at the laptop: the page connects by itself', await js(`/LIVE/.test(document.querySelector('#ms-st').textContent)`), await js(`document.querySelector('#ms-st').textContent`));
    rec.up = false; mouse.stop('x'); await wait(300); rec.up = false;
    await js(`document.querySelector('#ms-retry')?.click()`); await wait(300);
    await open(); await js(`PhoneUI.show('mouse')`); await wait(1500);
    const card2 = await js(`document.querySelector('#ms-msg').innerText`);
    ok('the helper not running is said plainly', /HELPER|HyperCore/i.test(card2), card2);
    await shot('mouse-portrait-helper');
    rec.up = true;
    // ---- the laptop's PHONE LINK card (renderer/remote.js) against a stub of the laptop API ----
    await w.loadURL('about:blank');
    await js(`(() => { window.__calls = []; window.__h = {};
      window.__st = { enabled: false, helper: true, elevated: true, admin: false, who: null };
      window.hs = { remote: false, call: (n, a) => { window.__calls.push([n, a]); if (n === 'phoneMouseGet') return Promise.resolve(window.__st);
        if (n === 'phoneMouseSet') { if (typeof a.on === 'boolean') window.__st.enabled = a.on; if (typeof a.admin === 'boolean') window.__st.admin = a.admin; return Promise.resolve(window.__st); }
        if (n === 'phoneMouseStop') { window.__st.who = null; return Promise.resolve(window.__st); } return Promise.reject(new Error('x')); }, on: (e, f) => { window.__h[e] = f; } };
      document.body.innerHTML = '<div id="link-modal" class="hidden"><div class="link-body"><div class="link-actions"></div></div></div>'; })()`);
    await js(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'remote.js'), 'utf8'));
    await js(`document.getElementById('link-modal').classList.remove('hidden')`); await wait(500);
    let card3 = await js(`document.getElementById('link-mouse')?.innerText || ''`);
    ok('PHONE LINK on the laptop has a PHONE MOUSE row, OFF by default, with a TURN ON button', /PHONE MOUSE/.test(card3) && /OFF/.test(card3) && /TURN ON/.test(card3), card3);
    await js(`document.getElementById('pm-sw').click()`); await wait(400);
    card3 = await js(`document.getElementById('link-mouse').innerText`);
    ok('TURN ON switches it on (laptop API call) and shows the admin choice and the honest note', /ON:/.test(card3) && /TURN OFF/.test(card3) && /administrator/.test(card3) && /UAC/.test(card3) && /lock screen/.test(card3), card3);
    await js(`window.__st = { enabled: true, helper: true, elevated: true, admin: false, who: { name: 'iPhone 1', ip: '192.168.1.40', since: 1 } }; window.__h['phone-mouse'](window.__st)`); await wait(400);
    card3 = await js(`document.getElementById('link-mouse').innerText`);
    ok('a phone controlling shows live, by name, with a STOP button', /iPhone 1/.test(card3) && /CONTROLLING THE MOUSE NOW/.test(card3) && /STOP/.test(card3), card3);
    await js(`document.getElementById('pm-stop').click()`); await wait(400);
    ok('STOP calls the laptop API and the row clears', (await js(`window.__calls.some((c) => c[0] === 'phoneMouseStop')`)) && !/CONTROLLING/.test(await js(`document.getElementById('link-mouse').innerText`)));
    await js(`document.getElementById('pm-sw').click()`); await wait(400);
    ok('TURN OFF switches it off', /OFF/.test(await js(`document.getElementById('link-mouse').innerText`)) && !(await js(`window.__st.enabled`)));
  } catch (e) { bad++; n++; console.log('FAIL  crashed:', e && e.stack || e); }
  try { dbg.detach(); } catch {}
  remote.stop();
  console.log(`\n${n - bad}/${n} passed${bad ? `, ${bad} FAILED` : ''}`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  app.exit(bad ? 1 : 0);
});
