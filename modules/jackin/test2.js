// JACK IN second pack checks (four scenes, DRAW IT, FIREWALL, REFLEX). Everything stays on this computer.
//   node modules/jackin/test2.js                    the three games on a fake clock (2 / 8 / 30, joiners, leavers),
//                                                  hostile and junk input, source rules, simulated phones over real sockets
//   QUIET=1 NODE_PATH=<node_modules with qrcode> electron modules/jackin/test2.js
//                                                  the same, then the real pages in hidden windows (ui-test2.js)
'use strict';
if (process.versions.electron) {
  process.env.QUIET = '1';
  if (process.env.NODE_PATH) require('module')._initPaths();
  require('electron').app.on('browser-window-created', (_e, w) => { try { w.setFocusable(false); w.setSkipTaskbar(true); w.setPosition(-32000, -32000); w.blur(); } catch (e) {} });
}
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const P = require('./protocol.js');
const G = require('./games.js');
const G2 = require('./games2.js');
const { Room } = require('./room.js');
const Server = require('./server.js');
const Sim = require('./sim-phones.js');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks++; };
const sleep = Sim.sleep, until = Sim.until;
const seeded = (s = 7) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const files = () => { const f = {}; for (const n of Object.keys(Server.FILES)) f[n] = fs.readFileSync(path.join(__dirname, n)); return f; };
const ASP = 16 / 9;

function mkRoom(n, seed = 3) {
  const T = { t: 1e6 }; const r = new Room({ now: () => T.t, rand: seeded(seed), maxGuests: 40 });
  const gs = []; for (let i = 0; i < n; i++) gs.push(r.join('P' + i, '', T.t).g);
  const step = (ms, fn) => { for (let e = 0; e < ms; e += 33) { T.t += 33; if (fn) fn(T.t); r.tick(T.t); if (r.result) r.lastRes = r.result; if (r.ph === 'vis') break; } };
  const to = (state, fn) => { for (let i = 0; i < 4000 && !(r.game && r.game.state === state); i++) step(33, fn); eq(r.game && r.game.state, state, 'reaches ' + state); };
  return { r, T, gs, step, to };
}
const msg = (o) => { const m = P.parse(JSON.stringify(o)); assert.ok(m, 'valid message ' + JSON.stringify(o)); return m; };
const finger = (r, g, x, y, t, s = 0) => r.input(g.id, msg({ t: 'p', x, y, s }), t);
const tap = (r, g, i, t) => r.input(g.id, msg({ t: 'tap', i }), t);

function registrationChecks() {
  eq(P.SCENES.slice(6), ['CODE MOUNTAINS', 'GOLDEN SPIRAL', 'LIQUID LIGHT', 'FRACTAL GATE']);
  eq(P.GAMES.slice(3), ['draw', 'wall', 'zap']);
  for (const k of P.GAMES) ok(typeof G.MAKE[k] === 'function' && G.MIN[k] >= 1 && P.GAME_NAMES[k], 'game registered: ' + k);
  for (const k of ['draw', 'wall', 'zap']) eq(mkRoom(1).r.startGame(k, 0), `${P.GAME_NAMES[k]} NEEDS 2+ PHONES`);
  // no new message types: things a pack like this might have added are all refused
  for (const bad of [{ t: 'draw', x: 1 }, { t: 'guess', w: 'cat' }, { t: 'guess', i: 1 }, { t: 'zap', i: 0 }, { t: 'wall' }, { t: 'tap', i: 4 }, { t: 'tap', i: -1 }, { t: 'tap', i: 0, ms: 1 },
    { t: 'p', x: 0.5, y: 0.5, s: 0, score: 9999 }, { t: 'v', i: 10 }, { t: 'p', x: 'NaN', y: 0, s: 0 }, { t: 'p', pic: '🍕' }, { t: 'hi', pic: 1 }]) eq(P.parse(JSON.stringify(bad)), null, 'refused: ' + JSON.stringify(bad));
  eq(P.parse(JSON.stringify({ t: 'v', i: 9 })), { t: 'v', i: 9 }, 'the tenth scene can be voted');
}

// ---------------------------------------------------------------- DRAW IT ----------------
function drawChecks() {
  for (const n of [2, 8, 30]) {
    const { r, T, gs, step } = mkRoom(n); eq(r.startGame('draw', T.t), '', `draw with ${n}`);
    const turns = r.game.turns; eq(turns, Math.max(4, Math.min(8, n)), 'turn count for ' + n);
    const drawers = []; let leaks = 0, selfPoints = 0;
    step(600000, (t) => {
      const g = r.game; if (!g || g.state !== 'draw') return;
      const artist = r.byId(g.drawer); if (drawers[g.turn - 1] === undefined) drawers[g.turn - 1] = g.drawer;
      const v = g.view(t); if (v.answer !== -1 || v.got.length) leaks++;
      for (const p of gs) { const me = g.me(p); if (p.id !== g.drawer && me.pic) leaks++; if (p.id === g.drawer && me.pic !== g.opts[g.answer]) leaks++; }
      finger(r, artist, 0.3 + 0.3 * r.rand(), 0.4, t);
      const before = g.score.get(artist.id) || 0; tap(r, artist, g.answer, t); if ((g.score.get(artist.id) || 0) !== before) selfPoints++;
      for (const p of gs) if (p.id !== g.drawer && g.inked && r.rand() < 0.08) tap(r, p, p.id === gs[0].id || r.rand() < 0.3 ? g.answer : (g.answer + 1) % 4, t);
    });
    eq(leaks, 0, 'the answer is never in the shared view, and only the artist gets the picture');
    eq(selfPoints, 0, 'the artist cannot guess their own picture');
    ok(r.lastRes && r.lastRes.lines.length >= 1 && r.lastRes.winners.length >= 1, `draw ends with a winner: ${r.lastRes && r.lastRes.title}`);
    eq(drawers.length, turns, 'every turn happened');
    eq(new Set(drawers).size, Math.min(n, turns), 'the pencil moves around');
    eq(r.ph, 'vis', 'and the room goes back to the visuals');
  }
  { // one guess each, none before there is ink, points for speed
    const { r, T, gs, step, to } = mkRoom(4); r.startGame('draw', T.t); to('draw');
    const g = r.game, artist = r.byId(g.drawer), others = gs.filter((p) => p !== artist);
    tap(r, others[0], g.answer, T.t); eq(g.picks.size, 0, 'no guessing before anything is drawn');
    finger(r, artist, 0.5, 0.5, T.t, 1); step(40); ok(g.inked, 'ink seen');
    step(800, (t) => finger(r, artist, 0.5, 0.5, t));
    tap(r, others[0], (g.answer + 1) % 4, T.t); tap(r, others[0], g.answer, T.t); eq([g.picks.size, g.score.get(others[0].id) || 0], [1, 0], 'one guess: a wrong one cannot be taken back');
    tap(r, others[1], g.answer, T.t); const fast = g.score.get(others[1].id);
    step(15000, (t) => finger(r, artist, 0.5, 0.6, t)); tap(r, others[2], g.answer, T.t); const slow = g.score.get(others[2].id);
    ok(fast > slow && slow >= 100, `quicker guesses score more (${fast} > ${slow})`);
    step(40); eq(g.state, 'reveal', 'everyone has guessed: reveal at once'); ok(g.score.get(artist.id) > 0, 'the artist scores for being understood');
    eq(g.view(T.t).answer, g.answer, 'the answer is shown at the reveal'); eq(g.view(T.t).got.sort(), [others[1].id, others[2].id].sort());
  }
  { const { r, T, step, to } = mkRoom(2); r.startGame('draw', T.t); to('draw'); step(9500); step(5000); to('draw');
    const late = r.join('Late', '', T.t).g; step(9500); step(5000); to('draw'); eq(r.game.drawer, late.id, 'a late joiner draws before anyone gets a second go'); }
  { // leavers, late joiners, an artist who does nothing
    const { r, T, gs, step, to } = mkRoom(4); r.startGame('draw', T.t); to('draw');
    let g = r.game; const first = g.drawer;
    r.setOn(first, false, T.t); step(40); eq([g.state, g.why], ['reveal', 'left'], 'the artist leaving ends the turn');
    to('draw'); ok(g.drawer !== first, 'someone else draws');
    const late = r.join('Late', '', T.t).g; finger(r, r.byId(g.drawer), 0.5, 0.5, T.t, 1); step(900, (t) => finger(r, r.byId(g.drawer), 0.5, 0.5, t));
    tap(r, late, g.answer, T.t); ok(g.score.get(late.id) > 0, 'a late joiner can guess at once');
    step(36000); to('draw');
    step(9500); eq([g.state, g.why], ['reveal', 'slow'], 'an artist who draws nothing is skipped');
    for (const p of [...r.connected()].slice(1)) r.setOn(p.id, false, T.t); step(100); ok(r.lastRes && /NOT ENOUGH PLAYERS/.test(r.lastRes.title), 'one player left: the game ends');
  }
}

function inkChecks() {
  const { r, T, gs, step, to } = mkRoom(3); r.startGame('draw', T.t); to('draw'); const g = r.game, a = r.byId(g.drawer), other = gs.find((p) => p !== a);
  r.drain();
  finger(r, a, 0.1, 0.1, T.t, 1); finger(r, a, 0.2, 0.1, T.t, 0); finger(r, a, 0.2, 0.1, T.t, 2); finger(r, a, 0.6, 0.6, T.t, 1); finger(r, a, 0.7, 0.6, T.t, 0); // two strokes inside one tick
  finger(r, other, 0.9, 0.9, T.t, 1);
  step(40); const ink = r.drain().filter((e) => e.k === 'ink');
  eq(ink.map((e) => [e.x, e.n]), [[0.1, 1], [0.2, 0], [0.6, 1], [0.7, 0]], 'every point of the artist arrives, in order, strokes kept apart; nobody else draws');
  for (let i = 0; i < 9000; i++) finger(r, a, 0.5, 0.5, T.t, 0);
  step(40); ok(r.drain().filter((e) => e.k === 'ink').length <= 4000 && g.ink === 4000, 'the picture is capped');
}

// ---------------------------------------------------------------- FIREWALL ----------------
// pretend defenders: how = 'hunt' (go to the nearest sentinel at finger speed), 'idle' (never touch), 'core' (sit on it),
// 'still' (touch once and hold), 'scribble' (random)
function playWall(n, how, seed) {
  const { r, T, gs, step } = mkRoom(n, seed); eq(r.startGame('wall', T.t), '');
  const rnd = seeded(seed + 11), pos = gs.map((_, i) => [0.5 + 0.3 * Math.cos(i * 2.4), 0.5 + 0.3 * Math.sin(i * 2.4)]);
  let maxFoes = 0, minHp = 100, boss = false, frameMax = 0, k = 0;
  step(200000, (t) => {
    const g = r.game; if (!g) return; maxFoes = Math.max(maxFoes, g.foes.length); minHp = Math.min(minHp, g.hp); boss = boss || !!g.boss;
    if (++k % 30 === 0) frameMax = Math.max(frameMax, JSON.stringify(g.view(t)).length);
    gs.forEach((p, i) => {
      if (!p.on || how === 'idle' || (k + i) % 2) return;
      const q = pos[i];
      if (how === 'core') { q[0] = 0.5 + rnd() * 0.04; q[1] = 0.5 + rnd() * 0.04; }
      else if (how === 'scribble') { q[0] = Math.max(0, Math.min(1, q[0] + (rnd() - 0.5) * 0.12)); q[1] = Math.max(0, Math.min(1, q[1] + (rnd() - 0.5) * 0.18)); }
      else if (how === 'still') { if (k > 2) return; }
      else {
        let goal = g.boss ? [g.boss.x, g.boss.y] : null;
        if (!goal) { // each defender watches their own slice of the sky and takes the closest threat in it
          const slice = (f) => Math.abs(Math.atan2(Math.sin(Math.atan2(f.y - 0.5, (f.x - 0.5) * ASP) - i * 6.283 / n), Math.cos(Math.atan2(f.y - 0.5, (f.x - 0.5) * ASP) - i * 6.283 / n)));
          const near = g.foes.map((f) => [f, slice(f) * 0.5 + Math.hypot((f.x - q[0]) * ASP, f.y - q[1]) + Math.hypot((f.x - 0.5) * ASP, f.y - 0.5)]).sort((a, b) => a[1] - b[1])[0];
          goal = near ? [near[0].x, near[0].y] : [0.5 + 0.17 * Math.cos(i * 6.283 / n), 0.5 + 0.3 * Math.sin(i * 6.283 / n)]; }
        const dx = (goal[0] - q[0]) * ASP, dy = goal[1] - q[1], d = Math.hypot(dx, dy) || 1, m = Math.min(d, 0.55 * 0.066);
        q[0] += (dx / d) * m / ASP + (rnd() - 0.5) * 0.004; q[1] += (dy / d) * m + (rnd() - 0.5) * 0.004;
        q[0] = Math.max(0, Math.min(1, q[0])); q[1] = Math.max(0, Math.min(1, q[1]));
      }
      finger(r, p, q[0], q[1], t);
    });
  });
  ok(r.lastRes, `firewall ${n} ${how}: ends`);
  ok(maxFoes <= 110 && minHp >= 0, 'bounded: never more than 110 sentinels, core never below 0');
  return { won: r.lastRes.winners.length > 0, res: r.lastRes, maxFoes, minHp: Math.round(minHp), boss, frameMax, r };
}
function wallChecks() {
  const table = {};
  for (const n of [2, 8, 30]) {
    const rows = {};
    for (const how of ['idle', 'core', 'still', 'scribble', 'hunt']) {
      let wins = 0, hp = 0;
      for (const seed of [3, 9, 21]) { const x = playWall(n, how, seed); wins += x.won ? 1 : 0; hp += x.minHp; if (how === 'hunt') { ok(x.boss, 'the big one arrives'); ok(x.frameMax < 6000, 'the shared view stays small: ' + x.frameMax + ' bytes'); } }
      rows[how] = `${wins}/3 won, core ${Math.round(hp / 3)}%`;
      if (how === 'idle' || how === 'core' || how === 'still') eq(wins, 0, `${n} players who are ${how} lose`);
      if (how === 'hunt') ok(wins >= 2, `${n} players who play win (${rows[how]})`);
    }
    table[n] = rows;
  }
  console.log('jackin2 firewall balance:', JSON.stringify(table));
  { const x = playWall(8, 'hunt', 5); eq(x.res.winners.length, 8, 'the whole room wins together'); ok(x.res.lines.length > 0 && x.res.unit === 'ZAPS' && /ROOM WINS/.test(x.res.title)); }
  { const x = playWall(4, 'idle', 5); eq(x.res.winners, []); ok(/MACHINE GOT IN/.test(x.res.title)); }
  { const { r, T, gs, step } = mkRoom(5); r.startGame('wall', T.t); step(8000);
    const late = r.join('Late', '', T.t).g; finger(r, late, 0.2, 0.2, T.t, 1); step(40); ok(r.game.nodes.some((l) => l.id === late.id && l.live), 'a late joiner has a light at once');
    r.setOn(late.id, false, T.t); step(40); ok(!r.game.nodes.some((l) => l.id === late.id), 'a leaver takes their light with them');
    for (const p of gs.slice(1)) r.setOn(p.id, false, T.t); step(100); ok(r.lastRes && /NOT ENOUGH PLAYERS/.test(r.lastRes.title)); }
}

// ---------------------------------------------------------------- REFLEX ----------------
function zapChecks() {
  for (const n of [2, 8, 30]) {
    const { r, T, gs, step } = mkRoom(n); eq(r.startGame('zap', T.t), '', `reflex with ${n}`);
    const delay = new Map(gs.map((g, i) => [g.id, 200 + i * 40])); let rounds = 0, toldTime = 0, last = '';
    step(200000, (t) => {
      const g = r.game; if (!g) return;
      if (g.state === 'wait' && g.view(t).left !== 0) toldTime++;
      if (g.state === 'go' && last !== 'go') rounds++;
      last = g.state;
      if (g.state === 'go') for (const p of gs) if (t - g.goAt >= delay.get(p.id)) tap(r, p, 0, t);
    });
    eq(rounds, G2.ROUNDS, 'every round ran'); eq(toldTime, 0, 'the view never says when GREEN is coming');
    eq(r.lastRes.winners, [gs[0].id], 'the quickest hand wins: ' + r.lastRes.title);
  }
  { const { r, T, gs, step, to } = mkRoom(3); r.startGame('zap', T.t); to('wait'); const g = r.game;
    tap(r, gs[0], 0, T.t); ok(g.me(gs[0]).early, 'tapping before GREEN locks you out'); eq(g.score.get(gs[0].id), 0, 'and never takes a score below zero');
    to('go'); tap(r, gs[0], 0, T.t); eq(g.me(gs[0]).ms, -1, 'locked out for this round');
    T.t += 300; tap(r, gs[1], 0, T.t); const s1 = g.score.get(gs[1].id); tap(r, gs[1], 0, T.t + 50); eq(g.score.get(gs[1].id), s1, 'one tap per round');
    gs[2].rtt = 200; T.t += 60; tap(r, gs[2], 0, T.t); eq(g.me(gs[2]).ms, g.me(gs[1]).ms - 40, 'a slow phone link is allowed for');
    to('show'); eq(g.view(T.t).fast.map((f) => f[0]), [gs[2].id, gs[1].id]);
    to('wait'); ok(!g.me(gs[0]).early, 'back in the next round');
    const late = r.join('Late', '', T.t).g; to('go'); T.t += 200; tap(r, late, 0, T.t); ok(g.score.get(late.id) > 0, 'a late joiner plays at once');
    r.setOn(gs[1].id, false, T.t); const before = g.score.get(gs[1].id); tap(r, gs[1], 0, T.t); eq(g.score.get(gs[1].id), before, 'a phone that left cannot tap');
    for (const p of [gs[2], late]) r.setOn(p.id, false, T.t); step(100); ok(r.lastRes && /NOT ENOUGH PLAYERS/.test(r.lastRes.title));
  }
  { // false alarms happen, only from round 3, and never touch the real signal
    let fakes = 0; for (let seed = 1; seed < 30; seed++) { const { r, T, step } = mkRoom(2, seed); r.startGame('zap', T.t); step(200000, (t) => { const g = r.game; if (g && g.state === 'wait') { for (const f of g.fakes) assert.ok(g.round > 2 && f.at + 650 < g.goAt); if (g.fake(t)) fakes++; } }); }
    ok(fakes > 100, 'false alarms show up'); }
}

// ---------------------------------------------------------------- junk and cheating ----------------
function junkChecks() {
  const rnd = seeded(99);
  const junk = () => { const k = Math.floor(rnd() * 7), q = () => rnd() * 6 - 3;
    return P.parse(JSON.stringify([{ t: 'p', x: q(), y: q(), s: Math.floor(rnd() * 3) }, { t: 'tap', i: Math.floor(rnd() * 4) }, { t: 'f', x: q(), y: q(), dx: q(), dy: q(), v: q() }, { t: 'c', on: rnd() < 0.5 ? 1 : 0 }, { t: 'v', i: Math.floor(rnd() * 10) }, { t: 'pg', n: 1 }, { t: 'tap' }][k])); };
  for (const kind of ['draw', 'wall', 'zap']) {
    const { r, T, gs, step } = mkRoom(12); r.startGame(kind, T.t); let sent = 0, biggest = 0;
    step(400000, (t) => {
      for (let i = 0; i < 6; i++) { const m = junk(); assert.ok(m); r.input(gs[Math.floor(rnd() * gs.length)].id, m, t); sent++; }
      r.input(9999, junk(), t);
      if (rnd() < 0.01) { const p = gs[Math.floor(rnd() * gs.length)]; r.setOn(p.id, false, t); }
      if (rnd() < 0.02) { const p = gs[Math.floor(rnd() * gs.length)]; if (!p.on && r.byId(p.id)) r.setOn(p.id, true, t); }
      if (rnd() < 0.002) r.join('J', '', t);
      if (r.game && rnd() < 0.05) biggest = Math.max(biggest, JSON.stringify(r.game.view(t)).length);
      for (const v of r.game ? r.game.score.values() : []) assert.ok(Number.isFinite(v) && v >= 0 && v < 100000);
      r.drain();
    });
    ok(r.lastRes && r.ph === 'vis', `${kind}: ${sent} junk messages, phones coming and going: it still finishes (${r.lastRes && r.lastRes.title})`);
    ok(biggest > 0 && biggest < 6000, kind + ': shared view stays small');
  }
}

// the one full-screen tint these games have besides the single GREEN of a REFLEX round
function flashChecks() {
  const sandbox = { window: {} }; new Function('window', fs.readFileSync(path.join(__dirname, 'page2.js'), 'utf8'))(sandbox.window);
  for (let i = 0; i < 300; i++) sandbox.window.hsJack2.frame({ ph: 'game', game: { k: 'wall' }, ev: [{ k: 'hurt' }] }, 100 + i / 30); // ten seconds of the core being hit non-stop
  const f = sandbox.window.hsJack2.flashes; ok(f >= 10 && f <= 20, 'at most two full-screen flashes a second, however often the core is hit (' + f + ' in 10 s)');
}

function sourceChecks() {
  const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const g = read('games2.js');
  ok(!/require\(/.test(g), 'games2.js requires nothing at all');
  ok(!/\b(eval|Function)\s*\(|process\.|ipcMain|shell\.|netsh/i.test(g), 'games2.js: no eval, process or shell');
  for (const f of ['phone2.js', 'page2.js']) ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|DeviceMotion|DeviceOrientation|getUserMedia|geolocation|wakeLock|serviceWorker|localStorage|document\.cookie|https?:\/\/|fetch\(|WebSocket|XMLHttpRequest/.test(read(f)), f + ': text and canvas only, no sensors, storage or network');
  eq(Object.keys(Server.FILES).sort(), ['phone.css', 'phone.html', 'phone.js', 'phone2.js'], 'the guest door serves exactly these');
  const mj = JSON.parse(fs.readFileSync(path.join(__dirname, 'module.json'), 'utf8'));
  for (const f of ['games2.js', 'scenes2.js', 'page2.js', 'phone2.js']) ok(mj.files.includes(f), 'listed in module.json: ' + f);
  ok(mj.js.indexOf('scenes2.js') > mj.js.indexOf('scenes.js') && mj.js.indexOf('page2.js') < mj.js.indexOf('page.js'), 'load order');
  eq(JSON.parse(fs.readFileSync(path.join(__dirname, 'addon.json'), 'utf8')).js, mj.js, 'both manifests load the same scripts');
}

// ---------------------------------------------------------------- simulated phones over real sockets ----------------
// a guest who plays all six kinds of thing; `mem` remembers where its finger is
const HOUSE = [[0.2, 0.8], [0.2, 0.45], [0.5, 0.2], [0.8, 0.45], [0.8, 0.8], [0.2, 0.8], [0.2, 0.45], [0.8, 0.45]];
function brain2(ph, rnd, mem) {
  const s = ph.state; if (!s) return;
  if (s.ph !== 'game' || !s.game) return Sim.brain(ph, rnd);
  const g = s.game, me = ph.me && ph.me.g;
  if (g.k === 'draw' && g.s === 'draw' && me) {
    if (me.role === 'draw') {
      if (mem.turn !== g.turn) { mem.turn = g.turn; mem.i = 0; }
      const a = HOUSE[Math.floor(mem.i / 6) % HOUSE.length], b = HOUSE[(Math.floor(mem.i / 6) + 1) % HOUSE.length], f = (mem.i % 6) / 6;
      if (mem.i < (HOUSE.length - 1) * 6) ph.send({ t: 'p', x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, s: mem.i ? 0 : 1 });
      mem.i++;
    } else if (g.ink && me.pick < 0 && rnd() < (mem.eager || 0.06)) ph.send({ t: 'tap', i: Math.floor(rnd() * 4) });
  } else if (g.k === 'wall') {
    if (!mem.q) mem.q = [0.15 + rnd() * 0.7, 0.15 + rnd() * 0.7];
    const q = mem.q, near = (g.boss ? [[g.boss[0], g.boss[1]]] : g.e.slice()).sort((a, b) => Math.hypot(a[0] - q[0], a[1] - q[1]) - Math.hypot(b[0] - q[0], b[1] - q[1]))[Math.floor(rnd() * Math.min(3, g.boss ? 1 : g.e.length || 1))];
    const goal = near || [0.5 + (rnd() - 0.5) * 0.7, 0.5 + (rnd() - 0.5) * 0.7];
    q[0] += (goal[0] - q[0]) * 0.35 + (rnd() - 0.5) * 0.03; q[1] += (goal[1] - q[1]) * 0.35 + (rnd() - 0.5) * 0.03;
    ph.send({ t: 'p', x: q[0], y: q[1], s: 0 });
  } else if (g.k === 'zap') {
    if (g.s === 'go' && rnd() < 0.35) ph.send({ t: 'tap', i: 0 });
    else if (g.s === 'wait' && rnd() < 0.004) ph.send({ t: 'tap', i: 0 });
  }
}

async function simRun(n, speed) {
  const t0 = Date.now(), clock = () => t0 + (Date.now() - t0) * speed;
  const room = new Room({ now: clock, maxGuests: 40, voteLen: 2500, voteEvery: 600000, resultMs: 900 });
  const ticks = []; let frameMax = 0, ink = 0;
  const rt = room.tick.bind(room); room.tick = (t) => { const s = process.hrtime.bigint(); rt(t); ticks.push(Number(process.hrtime.bigint() - s) / 1e6); };
  const srv = Server.create({ room, files: files(), allowLoopback: true, clock, phoneMs: 40, limits: { pingMs: 1500 }, onFrame: (f) => { frameMax = Math.max(frameMax, JSON.stringify(f).length); if (f.game && f.game.k === 'draw' && f.pts.some((p) => p[0] === f.game.drawer && p[3])) ink++; } });
  const info = await srv.start({ ip: '127.0.0.1', mask: '255.0.0.0', name: 'test' }, 0);
  const phones = [], mem = [], rnd = seeded(n + 1);
  let secretLeak = 0;
  const add = async (i, name) => {
    const x = await Sim.join({ port: info.port, code: info.code, name: name || 'G' + i, localAddress: '127.0.' + Math.floor(i / 200) + '.' + (2 + (i % 200)) }); ok(x.phone, `phone ${i} connected`);
    const ph = x.phone, feed = ph.feed.bind(ph); ph.artist = 0; phones.push(ph); mem.push({ eager: 0.12 });
    ph.sock.removeAllListeners('data'); ph.sock.on('data', (d) => { feed(d);
      const s = ph.state; if (s && s.game && s.game.k === 'draw' && s.game.s === 'draw' && (s.game.answer !== -1 || /"pic"/.test(JSON.stringify(s)))) secretLeak++;
      const me = ph.me && ph.me.g; if (me && me.pic && me.role !== 'draw') secretLeak++; if (me && me.role === 'draw') ph.artist = 1; });
    return ph;
  };
  for (let i = 0; i < n; i++) await add(i);
  await until(() => phones.every((p) => p.welcome && p.state), 5000, 'welcomes'); eq(room.count, n, `${n} phones in`);
  let on = true; const bt = setInterval(() => { if (on) phones.forEach((p, i) => { if (!p.closed) brain2(p, rnd, mem[i]); }); }, 60);
  for (let s = 6; s < 10; s++) {
    room.setScene(s, clock()); await until(() => phones.every((p) => p.state && p.state.sc === s), 3000, 'scene ' + s + ' reached the phones');
    for (const p of phones) { p.send({ t: 'f', x: 0.5, y: 0.5, dx: 1, dy: 0, v: 1 }); p.send({ t: 'c', on: 1 }); }
    await sleep(300); for (const p of phones) p.send({ t: 'c', on: 0 }); await sleep(250);
    ok(phones.every((p) => !p.closed), `scene ${s}: nobody dropped`);
  }
  const results = {};
  for (const kind of ['draw', 'wall', 'zap']) {
    eq(room.startGame(kind, clock()), '', `${kind} starts with ${n}`);
    await until(() => phones.every((p) => p.closed || (p.state && p.state.ph === 'game')), 3000, 'phones see the game');
    let extra = null;
    if (n === 8) { await sleep(900); extra = await add(500, 'Late'); await until(() => extra.me && extra.me.g, 3000, 'late joiner gets the game'); phones[1].close(); }
    await until(() => room.ph === 'result', 150000, kind + ' ends'); results[kind] = room.result.title; ok(room.result.title, 'result: ' + room.result.title);
    await until(() => room.ph === 'vis', 6000, 'back to visuals');
    await until(() => phones.every((p) => p.closed || p.state.ph === 'vis'), 3000, 'phones are back');
    if (extra) { const i = phones.indexOf(extra); phones.splice(i, 1); mem.splice(i, 1); extra.close(); }
  }
  on = false; clearInterval(bt);
  eq(secretLeak, 0, 'no phone ever received the answer unless it was the artist');
  ok(ink > 10, 'the artist\'s finger reaches the big screen (' + ink + ' frames)');
  ticks.sort((a, b) => a - b); const p95 = ticks[Math.floor(ticks.length * 0.95)], max = ticks[ticks.length - 1];
  ok(p95 < 6 && max < 80, `room tick time with ${n}: p95 ${p95.toFixed(2)} ms, max ${max.toFixed(1)} ms`);
  ok(phones.filter((p) => !p.closed).length >= n - 1, 'phones stayed connected');
  const out = { n, results, tickP95ms: +p95.toFixed(2), tickMaxMs: +max.toFixed(1), frameBytesMax: frameMax };
  phones.forEach((p) => p.close()); srv.stop();
  return out;
}

(async () => {
  const inElectron = !!process.versions.electron;
  try {
    if (process.env.JACKIN_UI_ONLY !== '1') {
      registrationChecks(); drawChecks(); inkChecks(); wallChecks(); zapChecks(); junkChecks(); flashChecks(); sourceChecks();
      const c1 = checks;
      for (const n of [2, 8, 30]) console.log('jackin2 sim', JSON.stringify(await simRun(n, 5)));
      console.log(`jackin2: ${c1} game + junk + source checks, ${checks - c1} simulated-phone checks: all passed`);
    }
    if (inElectron) await require('./ui-test2.js').run({ ok, eq, sleep, until, seeded, Sim, brain2, checks: () => checks });
    if (inElectron) require('electron').app.exit(0); else process.exit(0);
  } catch (e) {
    console.error(`jackin2: FAILED after ${checks} checks\n`, e);
    if (inElectron) require('electron').app.exit(1); else process.exit(1);
  }
})();
