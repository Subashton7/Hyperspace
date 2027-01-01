// JACK IN second pack: the real pages in HIDDEN Electron windows (muted, off screen at -32000, unfocused), the real
// background side on 127.0.0.1. Rooms of 2, 8 and 30 guests (one of them a REAL 375-px phone page, the rest simulated):
// the four new scenes with the frame rate measured at about full HD, then the three new games with the phone page
// playing too. Run through test2.js. JACKIN_SHOTS=<folder> saves pictures; JACKIN_SIZES=8 runs one room size only.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

async function run(h) {
  const { ok, eq, sleep, until, Sim, seeded, brain2 } = h;
  const { app, BrowserWindow, ipcMain } = require('electron');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-jackin2-test-'));
  app.setPath('userData', path.join(tmp, 'profile'));
  await app.whenReady();
  const shots = process.env.JACKIN_SHOTS || ''; if (shots) fs.mkdirSync(shots, { recursive: true });
  let win = null;
  const ctx = { dataDir: tmp, app, snapshot: false, jackinTest: { loopback: true, port: 0, noWatch: true, adapters: [{ name: 'Wi-Fi', ip: '127.0.0.1', mask: '255.0.0.0', wifi: true, virtual: false }] },
    broadcast: (ev, data) => { if (win && !win.isDestroyed()) win.webContents.send('ev', ev, data); } };
  const api = require('./main.js').register(ctx);
  ipcMain.handle('api', (e, name, args) => (Object.prototype.hasOwnProperty.call(api, name) ? api[name](...(args || [])) : { ok: false }));
  const url = (f) => 'file:///' + path.join(__dirname, f).replace(/\\/g, '/');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'module.json'), 'utf8'));
  fs.writeFileSync(path.join(tmp, 'preload.js'), `const { contextBridge, ipcRenderer } = require('electron'); const l = {};
    ipcRenderer.on('ev', (_e, ev, data) => (l[ev] || []).forEach((fn) => fn(data)));
    contextBridge.exposeInMainWorld('hs', { remote: false, call: (name, ...args) => ipcRenderer.invoke('api', name, args), on: (ev, fn) => { (l[ev] = l[ev] || []).push(fn); } });`);
  fs.writeFileSync(path.join(tmp, 'page.html'), `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${url('../../renderer/styles.css')}"><link rel="stylesheet" href="${url('page.css')}">
    <style>html, body, main { height: 100%; margin: 0; } main { padding: 12px; box-sizing: border-box; }</style>
    <main><section class="view active" id="view-jackin"></section></main>
    <script>Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });</script>
    ${manifest.js.map((f) => `<script src="${url(f)}"></script>`).join('')}`);
  const mkWin = (w, hgt, extra) => { const b = new BrowserWindow({ show: false, x: -32000, y: -32000, focusable: false, skipTaskbar: true, width: w, height: hgt, useContentSize: true, webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, ...extra } }); b.webContents.setAudioMuted(true); b.showInactive(); return b; };
  win = mkWin(1280, 720, { preload: path.join(tmp, 'preload.js'), sandbox: false });
  const errors = [], perr = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errors.push(e.message); });
  await win.loadFile(path.join(tmp, 'page.html'));
  const js = (code) => win.webContents.executeJavaScript(code);
  await until(() => js(`!!(window.hsJack && window.hsJack.stats().drawn > 5)`), 8000, 'the stage draws');
  await js(`window.hsJack.stage.warm()`); eq(await js(`window.hsJack.stage.shaderCount`), 10, 'all ten shaders compile');
  const shot = async (name, w = win, width = 1000) => {
    if (!shots) return; const img = await w.webContents.capturePage(); const s = img.getSize();
    fs.writeFileSync(path.join(shots, name + '.png'), (s.width > width ? img.resize({ width }) : img).toPNG());
  };
  const full = async (on) => {
    if (on) { win.setContentSize(1920, 1080); await sleep(200); full.key = await win.webContents.insertCSS('#view-jackin .jk-stage { position: fixed !important; left: 0; top: 0; width: 100vw !important; height: 100vh !important; max-height: none !important; aspect-ratio: auto !important; z-index: 50; }'); }
    else { await win.webContents.removeInsertedCSS(full.key); win.setContentSize(1280, 720); }
    await sleep(500);
  };
  // how much of the picture is lit, and how much it changes: a scene must be neither black nor frozen
  const look = async () => { const a = (await win.webContents.capturePage()).resize({ width: 200 }).toBitmap(); await sleep(900); const b = (await win.webContents.capturePage()).resize({ width: 200 }).toBitmap(); let sum = 0, diff = 0, white = 0, n = 0; for (let i = 0; i < a.length; i += 4) { const v = (a[i] + a[i + 1] + a[i + 2]) / 3; sum += v; diff += Math.abs(v - (b[i] + b[i + 1] + b[i + 2]) / 3); if (v > 235) white++; n++; } return { mean: sum / n, diff: diff / n, white: white / n }; };

  const sizes = (process.env.JACKIN_SIZES || '2,8,30').split(',').map(Number);
  const table = {};
  for (const n of sizes) {
    const st = await api.jackinStart({ maxGuests: 32 }); ok(st.ok, 'room open'); await api.jackinAuto(false);
    const u = new URL(st.url), code = u.pathname.slice(1), port = +u.port;
    await until(async () => (await js(`window.hsJack.state.running`)), 3000, 'page knows');
    const phoneWin = mkWin(375, 667, { sandbox: true });
    phoneWin.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) perr.push(e.message); });
    await phoneWin.loadURL(`http://127.0.0.1:${port}/${code}/`);
    const pj = (c) => phoneWin.webContents.executeJavaScript(c);
    await pj(`document.getElementById('nm').value = 'Pixel'; document.getElementById('go').click()`);
    await until(() => pj(`!document.getElementById('play').hidden`), 5000, 'the real phone page joined');
    const phones = [], mem = [], rnd = seeded(n);
    const NAMES = ['Neo', 'Trinity', 'Morph', 'Tank', 'Dozer', 'Switch', 'Apoc', 'Mouse', 'Niobe', 'Ghost', 'Sparks', 'Zee'];
    for (let i = 0; i < n - 1; i++) { const x = await Sim.join({ port, code, name: NAMES[i % NAMES.length] + (i >= NAMES.length ? i : ''), localAddress: '127.0.0.' + (2 + i) }); ok(x.phone, 'phone ' + i); phones.push(x.phone); mem.push({ eager: 0.02 }); }
    let brain = true;
    const bt = setInterval(() => { if (brain) phones.forEach((p, i) => { if (!p.closed) brain2(p, rnd, mem[i]); }); }, 90);
    await until(() => js(`window.hsJack.frame && window.hsJack.frame.n === ${n}`), 5000, n + ' on the big screen');

    // ---- the four new scenes ----
    await full(true);
    await js('window.hsJack.stage.adaptive = false; window.hsJack.stage.setScale(1)'); await sleep(400);
    table[n] = {};
    for (let k = 6; k < 10; k++) {
      await api.jackinScene(k); await until(() => js(`window.hsJack.stage.scene === ${k}`), 3000, 'scene ' + k); await sleep(1500);
      let best = 0; for (let t = 0; t < 3 && best < 45; t++) { const d0 = await js('window.hsJack.stats().drawn'), t0 = Date.now(); await sleep(2000); best = Math.max(best, +(((await js('window.hsJack.stats().drawn')) - d0) / ((Date.now() - t0) / 1000)).toFixed(1)); }
      const l = await look();
      table[n][k] = { fps: best, mean: +l.mean.toFixed(1), moving: +l.diff.toFixed(1), white: +l.white.toFixed(3) };
      brain = false; await sleep(2600); // (the pretend guests drop all the time: for the picture, they only draw for a moment)
      for (let i = 0; i < 14; i++) { phones.forEach((p, j) => { const a = i * 0.18 + j * 2.4, x = 0.5 + 0.36 * Math.cos(a), y = 0.5 + 0.32 * Math.sin(a * 1.3); p.send({ t: 'p', x, y, s: i ? 0 : 1 }); }); await sleep(70); }
      await shot(`s${k}-n${n}`); brain = true;
      // everybody drops together
      for (const p of phones) { p.send({ t: 'f', x: rnd(), y: rnd(), dx: 1, dy: 0, v: 1 }); p.send({ t: 'c', on: 1 }); } await sleep(2200); for (const p of phones) p.send({ t: 'c', on: 0 }); await sleep(900); await shot(`s${k}-n${n}-drop`);
    }
    await js('window.hsJack.stage.adaptive = true');
    await full(false);
    // the vote with ten scenes, on both screens
    await api.jackinVoteNow(); await until(() => pj(`!document.getElementById('votes').hidden`), 4000, 'vote on the phone');
    ok(await pj(`document.getElementById('votegrid').children.length === 10 && document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1 && [...document.querySelectorAll('#votegrid button')].every((b) => b.scrollWidth <= b.clientWidth + 1 && b.scrollHeight <= b.clientHeight + 1)`), 'ten vote buttons fit 375 px, labels inside');
    await sleep(500); await shot(`vote-n${n}`); await shot(`phone-vote-n${n}`, phoneWin, 375);
    await api.jackinScene(7); await sleep(600);

    // ---- the three new games ----
    const fits = async (what) => ok(await pj(`document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 1`), what + ' fits 375 px');
    const rect = (id) => pj(`(() => { const b = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })()`);
    const mouse = (type, x, y) => phoneWin.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
    const press = async (id) => { const r = await rect(id); mouse('mouseDown', r.x + r.w / 2, r.y + r.h / 2); mouse('mouseUp', r.x + r.w / 2, r.y + r.h / 2); await sleep(60); };
    const drag = async (id, pts) => { const r = await rect(id); mouse('mouseDown', r.x + r.w * pts[0][0], r.y + r.h * pts[0][1]); for (const q of pts.slice(1)) { mouse('mouseMove', r.x + r.w * q[0], r.y + r.h * q[1]); await sleep(40); } mouse('mouseUp', r.x + r.w * pts[pts.length - 1][0], r.y + r.h * pts[pts.length - 1][1]); };
    const complete = n === 8 || (sizes.length === 1);
    const game = () => js(`window.hsJack.frame.game`);
    const start = async (key) => { await api.jackinGame(key); await until(() => js(`window.hsJack.frame.ph === 'game' && window.hsJack.frame.game.k === '${key}'`), 4000, key + ' starts'); await sleep(900); await shot(`g-${key}-intro-n${n}`); };
    const finish = async (key) => {
      if (complete) { await until(async () => { if (key === 'draw') await pj(`(() => { const b = document.querySelector('#drawgrid button'); if (b && !b.disabled && !document.getElementById('drawgrid').hidden) b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); })()`); return js(`window.hsJack.frame.ph === 'result'`); }, 200000, key + ' finishes'); await sleep(500); await shot(`g-${key}-result-n${n}`); await shot(`phone-${key}-result-n${n}`, phoneWin, 375); await fits(key + ' result on the phone'); }
      await api.jackinGame('stop'); await until(() => js(`window.hsJack.frame.ph === 'vis'`), 4000, 'back'); await sleep(500);
    };

    // DRAW IT
    await start('draw'); await fits('draw intro');
    let sawArtist = false, sawGuess = false;
    for (let turn = 0; turn < 8 && !(sawArtist && sawGuess); turn++) {
      await until(async () => { const g = await game(); return !g || g.s === 'draw'; }, 20000, 'a drawing turn');
      if (!(await game())) break;
      await sleep(400);
      const artist = await pj(`!document.getElementById('drawbox').hidden`);
      if (artist) {
        ok(await pj(`document.getElementById('drawpic').textContent.length > 0 && document.getElementById('drawgrid').hidden`), 'the artist sees the picture and no choices');
        const r = await rect('drawpad'); ok(Math.abs(r.w - r.h) < 1.5 && r.w >= 260, 'the drawing pad is square and big: ' + Math.round(r.w) + 'x' + Math.round(r.h));
        const circle = []; for (let i = 0; i <= 24; i++) circle.push([0.5 + 0.34 * Math.cos(i / 24 * 6.283), 0.5 + 0.34 * Math.sin(i / 24 * 6.283)]);
        await drag('drawpad', circle); await drag('drawpad', [[0.35, 0.4], [0.4, 0.4]]); await drag('drawpad', [[0.6, 0.4], [0.65, 0.4]]); await drag('drawpad', [[0.32, 0.62], [0.42, 0.72], [0.55, 0.74], [0.68, 0.62]]);
        await sleep(300);
        const drew = await js(`({ strokes: window.hsJack2.strokes.length, points: window.hsJack2.strokes.reduce((a, s) => a + s.length, 0), s: window.hsJack.frame.game && window.hsJack.frame.game.s, ink: window.hsJack.frame.game && window.hsJack.frame.game.ink })`);
        ok(drew.strokes >= 3 && drew.points > 15, 'what the real phone drew is on the big screen: ' + JSON.stringify(drew));
        await fits('artist screen'); await shot(`g-draw-artist-n${n}`); await shot(`phone-draw-artist-n${n}`, phoneWin, 375);
        sawArtist = true; mem.forEach((m) => { m.eager = 0.4; });
      } else if (!sawGuess) {
        brain = true; mem.forEach((m) => { m.eager = 0.004; });
        await until(() => pj(`[...document.querySelectorAll('#drawgrid button')].length === 4 && !document.querySelector('#drawgrid button').disabled`), 8000, 'choices open once there is a drawing');
        await sleep(1800);
        ok(await pj(`[...document.querySelectorAll('#drawgrid button')].every((b) => b.getBoundingClientRect().width >= 140 && b.getBoundingClientRect().height >= 100)`), 'four big choices');
        await fits('guess screen'); await shot(`g-draw-guess-n${n}`); await shot(`phone-draw-guess-n${n}`, phoneWin, 375);
        const r = await pj(`(() => { const b = document.querySelector('#drawgrid button').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`); mouse('mouseDown', r.x, r.y); mouse('mouseUp', r.x, r.y);
        await until(() => pj(`[...document.querySelectorAll('#drawgrid button')].every((b) => b.disabled)`), 4000, 'one guess only'); sawGuess = true; mem.forEach((m) => { m.eager = 0.4; });
      } else mem.forEach((m) => { m.eager = 0.4; });
      await until(async () => { const g = await game(); return !g || g.s !== 'draw'; }, 45000, 'the turn ends');
      await sleep(400); await shot(`g-draw-reveal-n${n}`);
      mem.forEach((m) => { m.eager = 0.02; });
    }
    // DRAW IT has at most 8 turns, so only a room of 8 or fewer is sure to hand every phone the pencil
    ok(sawGuess && (sawArtist || n > 8), `the real phone page guessed${n > 8 ? '' : ' and drew'} (n=${n}, drew ${sawArtist}, guessed ${sawGuess})`);
    mem.forEach((m) => { m.eager = 0.1; });
    await finish('draw');

    // FIREWALL
    await start('wall');
    await until(async () => (await game()).s === 'play', 8000, 'firewall plays');
    for (let i = 0; i < 6; i++) await drag('pad', [[0.2, 0.2], [0.5, 0.15], [0.8, 0.25], [0.85, 0.6], [0.6, 0.85], [0.25, 0.75], [0.2, 0.4]]);
    ok(await pj(`!document.getElementById('wallbar').hidden && /CORE \\d+%/.test(document.getElementById('walltxt').textContent) && document.getElementById('drop').hidden`), 'the phone shows the core and the pad');
    await fits('firewall'); await sleep(2500);
    const tg = await js(`window.hsJack2.tags`); ok(tg.length >= Math.min(n, 2), 'name tags are drawn');
    let covered = 0; for (let i = 0; i < tg.length; i++) for (let j = i + 1; j < tg.length; j++) if (Math.abs(tg[i].x - tg[j].x) < (tg[i].w + tg[j].w) / 2 - 2 && Math.abs(tg[i].y - tg[j].y) < 6) covered++;
    ok(covered <= Math.floor(n / 10), 'names do not sit on top of each other (' + covered + ' pairs of ' + tg.length + ')'); await shot(`g-wall-play-n${n}`); await shot(`phone-wall-n${n}`, phoneWin, 375);
    if (complete) { await until(async () => { const g = await game(); return !g || !!g.boss || g.s === 'end'; }, 90000, 'the big one'); await sleep(2500); await shot(`g-wall-boss-n${n}`); await until(async () => { const g = await game(); return !g || g.s === 'end' || g.s === 'over'; }, 60000, 'the end'); await sleep(300); await shot(`g-wall-end-n${n}`); }
    await finish('wall');
    ok(await pj(`document.getElementById('wallbar').hidden && !document.getElementById('padhint').classList.contains('wall')`), 'the pad is normal again afterwards');

    // REFLEX
    await start('zap');
    await until(async () => (await game()).s === 'wait', 8000, 'reflex waits'); await sleep(300); await shot(`g-zap-wait-n${n}`); await shot(`phone-zap-n${n}`, phoneWin, 375); await fits('reflex');
    ok((await rect('zapbtn')).h >= 300, 'one huge button');
    await until(async () => (await game()).s === 'go', 15000, 'GREEN'); await shot(`g-zap-go-n${n}`); await press('zapbtn');
    await until(() => pj(`/ms/.test(document.getElementById('zapbtn').textContent)`), 4000, 'the phone shows its time');
    await until(async () => (await game()).s === 'show', 8000, 'times'); await sleep(300); await shot(`g-zap-show-n${n}`);
    await finish('zap');

    brain = false; clearInterval(bt);
    phones.forEach((p) => p.close()); phoneWin.destroy();
    await api.jackinStop(); await sleep(500);
  }
  console.log('jackin2 stage (about full HD, scenes 6-9):', JSON.stringify(table), '| GPU:', (await js('window.hsJack.stats()')).renderer);
  for (const n of Object.keys(table)) for (const [k, v] of Object.entries(table[n])) {
    ok(v.fps >= 24, `scene ${k} with ${n} guests runs at ${v.fps} fps`);
    ok(v.mean > 6 && v.mean < 150 && v.white < 0.04, `scene ${k} with ${n} guests is neither black nor washed out (${v.mean}, white ${v.white})`);
    ok(v.moving > 0.4, `scene ${k} with ${n} guests moves (${v.moving})`);
  }
  eq(errors.filter((m) => !/Autofill|favicon/.test(m)), [], 'no console errors on the big-screen page: ' + errors.join(' | '));
  eq(perr, [], 'no console errors on the phone page: ' + perr.join(' | '));
  win.destroy();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  console.log(`jackin2: page + phone checks passed (${h.checks()} checks in total)`);
}
module.exports = { run };
