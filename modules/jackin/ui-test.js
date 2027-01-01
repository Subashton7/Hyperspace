// JACK IN: the real pages in HIDDEN Electron windows (show:false, muted, never on screen). Runs after the node checks:
//   QUIET=1 NODE_PATH=<a node_modules that has qrcode> <electron> modules/jackin/test.js
// The big-screen page runs against the real background side (main.js, real server on 127.0.0.1) with 30 simulated phones;
// a second hidden 375-px window is a REAL phone page that joins the same room. It clicks START, every scene and every game,
// measures the stage frame rate, checks the console for errors, and saves a few pictures (JACKIN_SHOTS=<folder>).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

async function run(h) {
  const { ok, eq, sleep, until, Sim, seeded } = h;
  const { app, BrowserWindow, ipcMain } = require('electron');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-jackin-test-'));
  app.setPath('userData', path.join(tmp, 'profile'));
  await app.whenReady();
  const shots = process.env.JACKIN_SHOTS || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
  let win = null; const evlog = []; let lastRo = [], lastPts = [];
  const ctx = { dataDir: tmp, app, snapshot: false, jackinTest: { loopback: true, port: 0, noWatch: true, adapters: [{ name: 'Wi-Fi', ip: '127.0.0.1', mask: '255.0.0.0', wifi: true, virtual: false }] },
    broadcast: (ev, data) => { if (ev === 'jackin') { for (const e of data.ev || []) evlog.push(e); if (data.ro) lastRo = data.ro; lastPts = data.pts; } if (win && !win.isDestroyed()) win.webContents.send('ev', ev, data); } };
  const api = require('./main.js').register(ctx);
  ipcMain.handle('api', (e, name, args) => (Object.prototype.hasOwnProperty.call(api, name) ? api[name](...(args || [])) : { ok: false }));
  const url = (f) => 'file:///' + path.join(__dirname, f).replace(/\\/g, '/');
  fs.writeFileSync(path.join(tmp, 'preload.js'), `const { contextBridge, ipcRenderer } = require('electron'); const l = {};
    ipcRenderer.on('ev', (_e, ev, data) => (l[ev] || []).forEach((fn) => fn(data)));
    contextBridge.exposeInMainWorld('hs', { remote: false, call: (name, ...args) => ipcRenderer.invoke('api', name, args), on: (ev, fn) => { (l[ev] = l[ev] || []).push(fn); } });`);
  fs.writeFileSync(path.join(tmp, 'page.html'), `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${url('../../renderer/styles.css')}"><link rel="stylesheet" href="${url('page.css')}">
    <style>html, body, main { height: 100%; margin: 0; } main { padding: 12px; box-sizing: border-box; }</style>
    <main><section class="view active" id="view-jackin"></section></main>
    <script>Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });</script>
    <script src="${url('scenes.js')}"></script><script src="${url('scenes2.js')}"></script><script src="${url('stage.js')}"></script><script src="${url('page2.js')}"></script><script src="${url('page.js')}"></script>`);
  win = new BrowserWindow({ show: false, x: -32000, y: -32000, focusable: false, skipTaskbar: true, width: 1280, height: 720, webPreferences: { preload: path.join(tmp, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false } });
  win.webContents.setAudioMuted(true); if (process.env.JACKIN_HIDDEN !== '1') win.showInactive(); // (off-screen at -32000, unfocused: a fully hidden window only draws about 1 frame a second, so fps would mean nothing)
  const errors = [], logs = [];
  win.webContents.on('console-message', (e) => { const lvl = e.level; if (lvl === 'error' || lvl === 3) errors.push(e.message); else if (lvl === 'warning' || lvl === 2) logs.push(e.message); });
  await win.loadFile(path.join(tmp, 'page.html'));
  const js = (code) => win.webContents.executeJavaScript(code);
  const text = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
  const click = async (sel, w = win) => {
    const r = await w.webContents.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || el.hidden || el.disabled) return null; el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
    if (!r) throw new Error('cannot click ' + sel);
    w.webContents.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    w.webContents.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    await sleep(80);
  };
  const shot = async (name, w = win, width = 1000) => {
    if (!shots) return; const img = await w.webContents.capturePage(); const s = img.getSize();
    fs.writeFileSync(path.join(shots, name + '.png'), (s.width > width ? img.resize({ width }) : img).toPNG());
  };

  // QR CODE MUST NEVER BE COVERED (2026-12-07): at several window sizes (and the full-screen layout, emulated: a real full screen on a hidden
  // window would grab a monitor) nothing may intersect the visible QR code, the QR lies inside the stage, and the no-phones help is not on the stage.
  const qrCheck = async (tag) => {
    const css = fs.readFileSync(path.join(__dirname, 'page.css'), 'utf8').replace(/\.jk-stage:fullscreen/g, '.jk-stage.fsx') + '\n#view-jackin .jk-stage.fsx { position: fixed !important; left: 0; top: 0; z-index: 99; }';
    await js(`(() => { let s = document.getElementById('fsx-css'); if (!s) { s = document.createElement('style'); s.id = 'fsx-css'; document.head.append(s); } s.textContent = ${JSON.stringify(css)}; })()`);
    const probe = () => js(`(() => {
      const R = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const vis = (e) => { const c = getComputedStyle(e); return c.display !== 'none' && c.visibility !== 'hidden' && parseFloat(c.opacity) > 0.05 && e.getBoundingClientRect().width > 0; };
      const stage = document.querySelector('.jk-stage'), qr = document.querySelector('.jk-qr'), q = R(qr), s = R(stage);
      const hit = (a, b) => a.l < b.r - 0.5 && a.r > b.l + 0.5 && a.t < b.b - 0.5 && a.b > b.t + 0.5;
      const over = [...stage.querySelectorAll('*')].filter((e) => e !== qr && !qr.contains(e) && e.tagName !== 'CANVAS' && vis(e) && (e.children.length === 0 || e.matches('.jk-bar, .jk-cover')) && hit(R(e), q)).map((e) => e.className || e.tagName);
      const help = document.querySelector('.jk-help'), hv = vis(help);
      return { qrVisible: vis(qr), inside: q.l >= s.l - 0.5 && q.r <= s.r + 0.5 && q.t >= s.t - 0.5 && q.b <= s.b + 0.5, q: [q.l, q.t, q.w, q.h].map(Math.round), stage: [s.l, s.t, s.w, s.h].map(Math.round), over,
        helpVisible: hv, helpInStage: stage.contains(help), helpHitsQr: hv && hit(R(help), q), help: [R(help).l, R(help).t, R(help).w, R(help).h].map(Math.round), win: [innerWidth, innerHeight] };
    })()`);
    for (const [w, h, full] of [[800, 640, 0], [1366, 768, 0], [1920, 1080, 0], [1366, 768, 1], [1920, 1080, 1]]) {
      win.setContentSize(w, h); await sleep(500);
      await js(`(() => { const st = document.querySelector('.jk-stage'); st.classList.toggle('fsx', ${!!full}); st.classList.toggle('act', ${!!full}); window.dispatchEvent(new Event('resize')); })()`); await sleep(600);
      const r = await probe(); const label = `${tag} @${w}x${h}${full ? ' full screen' : ''}`;
      ok(r.qrVisible && r.inside, `${label}: the QR is visible and fully inside the stage ${JSON.stringify({ q: r.q, stage: r.stage })}`);
      eq(r.over, [], `${label}: nothing intersects the QR (${r.over.join(', ')})`);
      ok(!r.helpInStage, `${label}: the help is not on the stage`);
      ok(!r.helpHitsQr, `${label}: the help does not touch the QR ${JSON.stringify(r)}`);
      if (tag.includes('help on')) ok(r.helpVisible, `${label}: the help is showing (state on)`);
      if ((w === 1366 || w === 800) && !full) await shot('02c-qr-' + tag.replace(/\W+/g, '-') + '-' + w);
    }
    await js(`(() => { const st = document.querySelector('.jk-stage'); st.classList.remove('fsx', 'act'); document.getElementById('fsx-css').textContent = ''; })()`);
    win.setContentSize(1280, 720); await sleep(500);
  };
  // 1. the page draws (and the hidden window really runs animation frames)
  await until(() => js(`!!(window.hsJack && window.hsJack.stats().drawn > 5)`), 8000, 'the stage draws frames while idle');
  const idle = await js(`window.hsJack.stats()`); ok(idle.renderer && idle.fps > 0, `idle stage runs: ${Math.round(idle.fps)} fps on "${idle.renderer}"`);
  await js(`window.hsJack.stage.warm()`); eq(await js(`window.hsJack.stage.shaderCount`), 10, 'all ten scene shaders compile and link');
  eq(await text('.jk-stat'), 'OFF', 'JACK IN is off by default');
  ok(await js(`document.querySelector('.jk-qr').classList.contains('off')`), 'no code is shown while it is off');
  await shot('01-off');
  if (shots) for (let i = 0; i < 6; i++) { await js(`window.hsJack.stage.setScene(${i}, performance.now() / 1000 - 5)`); await sleep(700); await shot('01-idle-' + i); }

  // 2. START
  await click('.jk-side [data-do=toggle]');
  await until(async () => /^OPEN/.test(await text('.jk-stat')), 8000, 'START opens the room');
  await js(`window.hsJack.knobs.helpAfter = 1500`);
  const st = await api.jackinState(); const u = new URL(st.url), code = u.pathname.slice(1), port = +u.port;
  ok(st.qr.startsWith('data:image/png;base64,'), 'a QR code was made');
  await until(() => js(`(() => { const i = document.querySelector('.jk-qr img'); return i.complete && i.naturalWidth > 100; })()`), 4000, 'the QR picture loads');
  ok(await js(`document.querySelector('.jk-qr').classList.contains('big') && !document.querySelector('.jk-qr').classList.contains('off')`), 'a big QR code is shown while the room is empty');
  eq(await text('.jk-qr-url'), `127.0.0.1:${port}/${code}`);
  await sleep(600); await shot('02-qr');
  // hide code
  await click('.jk-side [data-do=hide]'); await until(async () => !(await js(`document.querySelector('.jk-cover').classList.contains('off')`)), 3000, 'cover');
  ok(await js(`document.querySelector('.jk-qr').classList.contains('off')`), 'HIDE CODE hides the QR'); await click('.jk-side [data-do=hide]');
  await until(() => js(`!document.querySelector('.jk-qr').classList.contains('off')`), 3000, 'shown again');

  await until(() => js(`!document.querySelector('.jk-help').classList.contains('off')`), 6000, 'the no-phones-yet help shows by itself');
  ok(/SAME Wi-Fi/.test(await text('.jk-help')) && /Private networks/.test(await text('.jk-help')) && /never changes the firewall/.test(await text('.jk-help')), 'the help says: same Wi-Fi, guest Wi-Fi, Private networks, no firewall changes');
  await shot('02b-help');
  await qrCheck('big code with the help on');
  // 3. phones join (the page sees them)
  const N = 29, phones = []; const rnd = seeded(5); let brain = false;
  for (let i = 0; i < N; i++) { const x = await Sim.join({ port, code, name: 'Guest' + i, localAddress: '127.0.0.' + (2 + i) }); ok(x.phone, 'phone ' + i); phones.push(x.phone); }
  const bt = setInterval(() => { if (brain) for (const p of phones) if (!p.closed) Sim.brain(p, rnd); }, 90);
  // 30 fingers that keep dragging all over the screen (the worst case for the stage), used while the frame rate is measured
  let wander = false; const wt0 = Date.now();
  const wt = setInterval(() => { if (!wander) return; const s = (Date.now() - wt0) / 1000;
    phones.forEach((p, i) => { if (p.closed || !p.state || p.state.ph !== 'vis') return; const f = .25 + (i % 7) * .08, ph = i * 1.7;
      p.send({ t: 'p', x: .5 + .44 * Math.sin(s * f + ph) * Math.cos(s * .21 + i), y: .5 + .42 * Math.sin(s * f * .8 + ph * 1.3), s: p.dn ? 0 : 1 }); p.dn = true; }); }, 100);
  await until(async () => (await text('.jk-stat')).startsWith('OPEN · 29 PHONES'), 5000, 'the page counts 29 phones');
  eq((await js(`document.querySelectorAll('.jk-g').length`)), 29, '29 guests are listed'); ok(await js(`!document.querySelector('.jk-qr').classList.contains('big')`), 'the QR shrinks to the corner once phones are in');
  ok(await js(`document.documentElement.scrollWidth <= innerWidth`), 'no sideways scrolling');
  await until(() => js(`document.querySelector('.jk-help').classList.contains('off')`), 4000, 'the help goes away once phones are in');
  await click('.jk-helpbtn'); await until(() => js(`!document.querySelector('.jk-help').classList.contains('off')`), 3000, 'the host can open the help by hand with the PHONE CANNOT JOIN button');
  await qrCheck('small code with the help on'); await click('.jk-helpbtn'); await until(() => js(`document.querySelector('.jk-help').classList.contains('off')`), 3000, 'the help closes again');
  brain = true;
  { // the host page uses its space: the guest list sits right under the stage, and the small QR card's words do not wrap badly
    const L = await js(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const st = r('.jk-stage'), gp = r('.jk-guests'), col = r('.jk-col'); return { stW: st.width, stH: st.height, gap: gp.top - st.bottom, below: col.bottom - gp.bottom, w: innerWidth, h: innerHeight }; })()`);
    ok(L.stW > L.w * .55 && L.gap >= 0 && L.gap < 24 && L.below < 24 && L.stH > 300, 'the stage and the guest list fill the page, no empty black: ' + JSON.stringify(L));
    const cap = await js(`(() => { const sp = [...document.querySelectorAll('.jk-qr-cap span')]; const fs = parseFloat(getComputedStyle(sp[0]).fontSize); return { n: sp.length, lines: sp.map((s) => Math.round(s.getBoundingClientRect().height / fs * 10) / 10), cardW: document.querySelector('.jk-qr').getBoundingClientRect().width, wordW: Math.max(...sp.map((s) => s.getBoundingClientRect().width)) }; })()`);
    ok(cap.n === 2 && cap.lines.every((h) => h < 1.7) && cap.wordW < cap.cardW - 8, 'SCAN TO / JACK IN sit on two clean lines in the small card: ' + JSON.stringify(cap));
  }

  // 4. every scene (clicked), then fps at a near-full-screen stage
  for (let k = 0; k < 6; k++) { await click(`.jk-scenes [data-scene="${k}"]`); await until(() => js(`window.hsJack.stage.scene === ${k}`), 3000, 'scene ' + k); await sleep(700); await shot('03-scene-' + k); }
  const fps = {};
  win.setContentSize(1920, 1080); await sleep(300);
  const cssKey = await win.webContents.insertCSS('#view-jackin .jk-stage { position: fixed !important; left: 0; top: 0; width: 100vw !important; height: 100vh !important; max-height: none !important; aspect-ratio: auto !important; z-index: 50; }');
  await sleep(600);
  const px = await js('window.hsJack.stage.pixels'); ok(px[0] >= 1500 && px[1] >= 800, 'the stage renders about full HD: ' + px.join('x'));
  brain = false; wander = true; await js('window.hsJack.stage.adaptive = false; window.hsJack.stage.setScale(1)'); await sleep(900);
  { const np = (await js('window.hsJack.stats()')).nameCss; ok(np >= 26, 'guest names are drawn at ' + Math.round(np) + ' px on a full-HD stage (readable from across a room)'); } // (measure the full-quality stage; other programs on this computer can steal the GPU, so the best of 3 tries counts)
  for (let k = 0; k < 6; k++) {
    await api.jackinScene(k); await until(() => js(`window.hsJack.stage.scene === ${k}`), 3000, 'scene ' + k); await sleep(800);
    let best = 0; for (let tryN = 0; tryN < 4 && best < 45; tryN++) { const d0 = await js('window.hsJack.stats().drawn'); const t0 = Date.now(); await sleep(2500); const d1 = await js('window.hsJack.stats().drawn'); best = Math.max(best, +((d1 - d0) / ((Date.now() - t0) / 1000)).toFixed(1)); }
    fps[k] = best; if (k === 4) await shot('03b-merkaba-fullhd');
  }
  await js('window.hsJack.stage.adaptive = true');
  const stats = await js('window.hsJack.stats()'); const px2 = await js('window.hsJack.stage.pixels');
  console.log('jackin stage fps, 29 simulated + 1 real guest, stage ' + px2.join('x') + ' px (full-HD stage in an off-screen window):', JSON.stringify(fps), '| GPU:', stats.renderer, '| scale', stats.scale);
  for (const k of Object.keys(fps)) ok(fps[k] >= 30, 'scene ' + k + ' runs at ' + fps[k] + ' fps at ' + px2.join('x') + (fps[k] < 38 ? ' (the stage would lower its own resolution here)' : ''));
  { let worst = 0, pills = 0; for (let i = 0; i < 12; i++) { const l = (await js('window.hsJack.stats()')).labels; worst = Math.max(worst, l.overlaps); pills = Math.max(pills, l.pills); await sleep(120); } ok(pills >= 24 && worst <= 1, 'with ' + pills + ' guests dragging on a full-HD stage at most ' + worst + ' pair of name labels overlaps in the worst of 12 frames'); }
  wander = false; brain = true;
  { // never more than 3 full-screen flashes a second, even if 30 people drop at once and the scene changes meanwhile
    const r = await js(`(() => { const s = window.hsJack.stage; s.resetFlash(); const n0 = 0, t0 = performance.now() / 1000 - 30; for (let i = 0; i < 30; i++) { s.feed({ ev: [{ k: 'drop', x: .5, y: .5, p: 3, n: 30 }] }, t0 + i * .033); if (i % 7 === 3) s.feed({ ev: [{ k: 'scene', i: (i % 5) + 1 }] }, t0 + i * .033); }
      for (let i = 0; i < 40; i++) s.feed({ ev: [{ k: 'drop', x: .3, y: .4, p: 1 }] }, t0 + 1.5 + i * .09); const L = s.flashLog.slice(n0).filter((x) => x >= t0); let worst = 0; for (const a of L) worst = Math.max(worst, L.filter((b) => b >= a && b < a + 1).length); s.resetFlash(); return { total: L.length, worst }; })()`);
    ok(r.worst <= 3 && r.total >= 2, 'a storm of 70 drops and scene changes flashes the screen at most ' + r.worst + ' times in any second (limit 3), ' + r.total + ' flashes in all');
    await js('window.hsJack.stage.setScene(1, performance.now() / 1000)');
  }
  // the low-quality fallback must not blank the stage
  await js('window.hsJack.stage.lower()'); await sleep(900);
  { const px3 = await js('window.hsJack.stage.pixels'); ok(px3[0] > 100 && px3[1] > 100 && px3[0] < px2[0], 'the lower-quality fallback keeps a real canvas: ' + px3.join('x')); const img = await win.webContents.capturePage(); const bm = img.toBitmap(); let sum = 0, n = 0; for (let i = 0; i < bm.length; i += 4 * 97) { sum += bm[i] + bm[i + 1] + bm[i + 2]; n++; } ok(sum / n > 4, 'and the stage is not black (mean ' + (sum / n).toFixed(1) + ')'); }
  await win.webContents.removeInsertedCSS(cssKey); win.setContentSize(1280, 720); await sleep(500); await api.jackinScene(1); await sleep(500);
  // flick + drop reach the screen
  for (const p of phones) p.send({ t: 'f', x: 0.5, y: 0.5, dx: 1, dy: 0, v: 1 }); for (const p of phones) p.send({ t: 'c', on: 1 }); await sleep(1500); for (const p of phones) p.send({ t: 'c', on: 0 }); await sleep(400); await shot('04-drop');

  // 5. the real phone page at 375 px, in its own hidden window
  const phoneWin = new BrowserWindow({ show: false, x: -32000, y: -32000, focusable: false, skipTaskbar: true, width: 375, height: 700, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  phoneWin.webContents.setAudioMuted(true); phoneWin.showInactive(); const perr = [];
  phoneWin.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) perr.push(e.message); });
  await phoneWin.loadURL(`http://127.0.0.1:${port}/${code}/`);
  const pj = (c) => phoneWin.webContents.executeJavaScript(c);
  { const m = await pj(`({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight })`); ok(m.sw <= m.iw && m.sh <= m.ih + 1, 'phone join screen fits the window: ' + JSON.stringify(m)); }
  await shot('05-phone-join', phoneWin, 375);
  await pj(`document.getElementById('nm').value = 'Pixel'`); await click('#go', phoneWin);
  try { await until(() => pj(`!document.getElementById('play').hidden`), 5000, 'the phone joined'); } catch (e) { throw new Error(e.message + ' | ' + (await pj(`document.getElementById('joinmsg').textContent + ' / go.disabled=' + document.getElementById('go').disabled`)) + ' | console: ' + perr.join(' ; ')); }
  ok(await pj(`document.documentElement.scrollWidth <= innerWidth`), 'phone play screen fits 375 px');
  const me = await pj(`document.getElementById('name').textContent`); eq(me, 'Pixel');
  const dims = await pj(`(() => { const r = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return { width: b.width, height: b.height }; }; return { pad: r('pad'), drop: r('drop') }; })()`);
  ok(dims.drop.height >= 64 && dims.drop.width >= 300 && dims.pad.height > 250, 'big touch targets (drop ' + Math.round(dims.drop.width) + 'x' + Math.round(dims.drop.height) + ', pad ' + Math.round(dims.pad.width) + 'x' + Math.round(dims.pad.height) + ')');
  await until(async () => (await js(`document.querySelectorAll('.jk-g').length`)) === 30, 5000, 'the page lists the real phone: 30 guests');
  const mine = [...(await js(`[...document.querySelectorAll('.jk-g span')].map((s) => s.textContent)`))]; ok(mine.includes('Pixel'), 'the real phone page shows up on the big screen');
  // draw with the mouse (the same pointer events a finger makes), flick, hold DROP, vote
  const dragPad = async (pts) => { const r = await pj(`(() => { const b = document.getElementById('pad').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })()`); const P = (q) => ({ x: Math.round(r.x + r.w * q[0]), y: Math.round(r.y + r.h * q[1]) });
    phoneWin.webContents.sendInputEvent({ type: 'mouseDown', ...P(pts[0]), button: 'left', clickCount: 1 }); for (const q of pts.slice(1)) { phoneWin.webContents.sendInputEvent({ type: 'mouseMove', ...P(q), button: 'left' }); await sleep(20); } phoneWin.webContents.sendInputEvent({ type: 'mouseUp', ...P(pts[pts.length - 1]), button: 'left', clickCount: 1 }); await sleep(60); };
  brain = false; await sleep(400); evlog.length = 0;
  const mineId = (lastRo.find((r) => r[1] === 'Pixel') || [0])[0]; ok(mineId > 0, 'the room knows the real phone as Pixel (id ' + mineId + ')');
  await dragPad([[0.2, 0.7], [0.3, 0.6], [0.4, 0.5], [0.5, 0.45], [0.6, 0.4]]);
  { const me = lastPts.find((p) => p[0] === mineId); ok(me && Math.abs(me[1] - 0.6) < 0.12 && Math.abs(me[2] - 0.4) < 0.12, 'a drag on the real phone page moved Pixel on the big screen: ' + JSON.stringify(me)); }
  await dragPad([[0.2, 0.5], [0.3, 0.5], [0.5, 0.5], [0.8, 0.5], [0.95, 0.5]]); // a quick flick
  await until(() => evlog.some((e) => e.k === 'shock' && e.id === mineId && e.dx > 0.5), 2000, 'a flick from the real phone page makes a shockwave');
  const pad = await pj(`(() => { const b = document.getElementById('drop').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
  phoneWin.webContents.sendInputEvent({ type: 'mouseDown', ...pad, button: 'left', clickCount: 1 }); await sleep(700); ok(await pj(`parseFloat(document.getElementById('dropfill').style.width) > 10`), 'the DROP bar fills while held'); phoneWin.webContents.sendInputEvent({ type: 'mouseUp', ...pad, button: 'left', clickCount: 1 });
  await until(() => evlog.some((e) => e.k === 'drop' && e.n >= 1 && e.p > 0.2), 3000, 'holding DROP on the real phone page makes a drop'); await sleep(200);
  await api.jackinVoteNow(); await until(() => pj(`!document.getElementById('votes').hidden`), 4000, 'the vote shows on the phone');
  ok(await pj(`document.getElementById('votegrid').children.length === 10 && document.documentElement.scrollWidth <= innerWidth`), 'ten scene buttons on the phone, still 375 px wide');
  await shot('06-phone-vote', phoneWin, 375); await click('#votegrid button:nth-child(5)', phoneWin); await sleep(300);
  ok(await js(`window.hsJack.frame.vote.tally[4] >= 1`), 'the real phone page voted and the big screen counted it'); await shot('07-vote', win);
  // 6. games with the real phone in the room
  brain = true;
  for (const [key, label] of [['tug', 'TUG'], ['beat', 'BEAT'], ['last', 'LAST']]) {
    await until(() => js(`window.hsJack.frame && window.hsJack.frame.ph === 'vis' && !window.hsJack.frame.vote.open`), 20000, 'back to visuals');
    await click(`.jk-games [data-game="${key}"]`); await until(() => js(`window.hsJack.frame.ph === 'game'`), 4000, key + ' starts');
    await until(() => js(`['play', 'call'].includes(window.hsJack.frame.game.s)`), 15000, key + ' plays');
    await sleep(1800); await shot('08-game-' + key); await shot('09-phone-' + key, phoneWin, 375);
    ok(await pj(`document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1`), 'phone ' + key + ' screen fits 375 px');
    if (key === 'tug') { await click('#tugbtn', phoneWin); } if (key === 'beat') { await click('#beatbtn', phoneWin); }
    await until(() => js(`window.hsJack.frame.ph === 'result'`), 120000, key + ' result'); await sleep(500); await shot('10-result-' + key); if (key === 'last') await shot('11-phone-result', phoneWin, 375);
  }
  brain = false; clearInterval(bt); clearInterval(wt);
  // 7. kick from the page, lock, STOP
  await until(() => js(`window.hsJack.frame.ph === 'vis'`), 15000, 'visuals');
  const before = await js(`document.querySelectorAll('.jk-g').length`);
  await click('.jk-k'); await click('.jk-k'); await until(async () => (await js(`document.querySelectorAll('.jk-g').length`)) === before - 1, 4000, 'KICK removes a guest (two clicks)');
  await click('.jk-side [data-do=lock]'); await until(async () => /LOCKED/.test(await text('.jk-stat')), 3000, 'locked');
  { const x = await Sim.join({ port, code, name: 'Late', localAddress: '127.0.0.60' }); await sleep(300); ok(!x.phone || x.phone.msgs.some((m) => m.t === 'err' && m.c === 'locked'), 'a locked room refuses new guests'); if (x.phone) x.phone.close(); }
  await click('.jk-side [data-do=toggle]'); await until(async () => (await text('.jk-stat')) === 'OFF', 5000, 'STOP');
  ok((await new Promise((r) => { require('net').connect(port, '127.0.0.1').on('connect', function () { this.destroy(); r('open'); }).on('error', () => r('closed')); })) === 'closed', 'STOP closed the port');
  await sleep(400); await shot('12-stopped');
  const bad = errors.filter((m) => !/Autofill|favicon/.test(m)); eq(bad, [], 'no console errors on the big-screen page: ' + bad.join(' | '));
  eq(perr, [], 'no console errors on the phone page: ' + perr.join(' | '));
  if (logs.length) console.log('jackin: page warnings:', logs.slice(0, 5).join(' | '));
  phones.forEach((p) => p.close()); phoneWin.destroy(); win.destroy();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  console.log(`jackin: page + phone checks passed (${h.checks()} checks in total)`);
}
module.exports = { run };
