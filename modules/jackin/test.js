// JACK IN module checks. Everything stays on this computer (127.0.0.x, throwaway ports); no real phone, no Wi-Fi.
//   node modules/jackin/test.js                    protocol, hostile input, the room and three games (fake clock), the guest
//                                                  door against real sockets (limits, locks), simulated phones 1 / 8 / 30
//   QUIET=1 NODE_PATH=<a node_modules with qrcode> electron modules/jackin/test.js
//                                                  the same, then the real page + the real phone page in HIDDEN windows:
//                                                  every scene and game, stage fps, console errors, phone page at 375 px
'use strict';
// every window the page tests open stays hidden (show:false), off-screen, unfocused and out of the taskbar
if (process.versions.electron) {
  process.env.QUIET = '1';
  if (process.env.NODE_PATH) require('module')._initPaths(); // (qrcode comes from NODE_PATH when this folder has no node_modules)
  require('electron').app.on('browser-window-created', (_e, w) => { try { w.setFocusable(false); w.setSkipTaskbar(true); w.setPosition(-32000, -32000); w.blur(); } catch (e) {} });
}
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const http = require('http');
const path = require('path');
const P = require('./protocol.js');
const G = require('./games.js');
const { Room } = require('./room.js');
const Server = require('./server.js');
const Sim = require('./sim-phones.js');
const W = require('./ws.js');

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); checks++; };
const sleep = Sim.sleep, until = Sim.until;
const seeded = (s = 7) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const files = () => { const f = {}; for (const n of Object.keys(Server.FILES)) f[n] = fs.readFileSync(path.join(__dirname, n)); return f; };

// ---------------------------------------------------------------- protocol, framing, room, games (pure, fake clock) ----------------
function protocolChecks() {
  const J = JSON.stringify;
  eq(P.parse(J({ t: 'hi', n: 'Ash', k: 'a'.repeat(32) })), { t: 'hi', n: 'Ash', k: 'a'.repeat(32) });
  eq(P.parse(J({ t: 'hi' })), { t: 'hi', n: '', k: '' });
  eq(P.parse(J({ t: 'p', x: 0.5, y: 2, s: 1 })), { t: 'p', x: 0.5, y: 1, s: 1 }, 'numbers are clamped');
  eq(P.parse(J({ t: 'p', x: -9, y: 0.12345678, s: 0 })), { t: 'p', x: 0, y: 0.123, s: 0 });
  eq(P.parse(J({ t: 'f', x: 0.2, y: 0.3, dx: 5, dy: -5, v: 9 })), { t: 'f', x: 0.2, y: 0.3, dx: 1, dy: -1, v: 1 });
  eq(P.parse(J({ t: 'c', on: 1 })), { t: 'c', on: 1 });
  eq(P.parse(J({ t: 'v', i: P.SCENES.length - 1 })), { t: 'v', i: P.SCENES.length - 1 });
  eq(P.parse(J({ t: 'tap' })), { t: 'tap', i: 0 });
  eq(P.parse(J({ t: 'tap', i: 3 })), { t: 'tap', i: 3 });
  eq(P.parse(J({ t: 'pg', n: 7 })), { t: 'pg', n: 7 });
  const bad = [
    'not json', '', '[]', 'null', '1', '"hi"', '{}', J({ t: 'zzz' }), J({ t: 5 }), J({ t: 'p' }),
    J({ t: 'p', x: '0.5', y: 0.5, s: 1 }), J({ t: 'p', x: 0.5, y: 0.5, s: 3 }), J({ t: 'p', x: 0.5, y: 0.5, s: 1.5 }), J({ t: 'p', x: null, y: 0, s: 0 }),
    '{"t":"p","x":1e999,"y":0,"s":0}', '{"t":"p","x":-1e999,"y":0,"s":0}', J({ t: 'p', x: 0.5, y: 0.5, s: 1, extra: 1 }),
    J({ t: 'v', i: P.SCENES.length }), J({ t: 'v', i: -1 }), J({ t: 'v', i: 'a' }), J({ t: 'v', i: 1.2 }), J({ t: 'v' }),
    J({ t: 'tap', i: 4 }), J({ t: 'tap', i: '1' }), J({ t: 'tap', x: 1 }), J({ t: 'c', on: 2 }), J({ t: 'c', on: true }),
    J({ t: 'hi', n: 5 }), J({ t: 'hi', k: 'nothex' }), J({ t: 'hi', k: 'A'.repeat(32) }), J({ t: 'hi', n: 'x', zz: 1 }),
    J({ t: 'pg', n: -1 }), J({ t: 'pg', n: 1e12 }), J({ t: 'f', x: 0, y: 0, dx: 0, dy: 0 }),
    '{"t":"p","x":0.5,"y":0.5,"s":1,"__proto__":{"admin":1}}', '{"__proto__":{"t":"v"},"t":"v","i":1,"constructor":1}',
    J({ t: 'hi', n: 'x'.repeat(500) }), '{"t":"hi","n":"' + 'a'.repeat(P.MAX_MSG) + '"}', '['.repeat(5000), '{"t":"p"' + ',"a":1'.repeat(2000) + '}',
    J({ t: ['hi'] }), J({ t: { toString: 1 } }), '\u0000', '{"t":"hi"}\u0000',
  ];
  for (const b of bad) eq(P.parse(b), null, 'refused: ' + String(b).slice(0, 50));
  eq(P.parse(Buffer.from('{"t":"c","on":1}')), null, 'only text is accepted, not a Buffer');
  eq(P.cleanName('Ash'), 'Ash');
  eq(P.cleanName('  Mo   Bear  '), 'Mo Bear');
  eq(P.cleanName('<img src=x onerror=alert(1)>'), 'img srcx one', 'html is stripped, then cut at 12');
  eq(P.cleanName('<script>alert(1)</script>'), 'scriptalert1');
  ok(!/[<>"'&`;=\/\\]/.test(P.cleanName('"><svg/onload=1>&amp;`x`;\\/')), 'no html or script characters survive');
  eq(P.cleanName('a‮b‭c​d'), 'abcd', 'direction and zero-width characters are removed');
  ok(!/\p{M}/u.test(P.cleanName('Z̀́̂̃ālgo')), 'combining marks are removed');
  eq(P.cleanName('😀 hi 👍'), 'hi', 'emoji are removed');
  eq(Array.from(P.cleanName('a'.repeat(100))).length, P.MAX_NAME, 'names are cut at ' + P.MAX_NAME);
  eq(P.cleanName('\u0000\u0007\n\t'), '');
  eq(P.cleanName(null), ''); eq(P.cleanName({}), ''); eq(P.cleanName(5), '');
  eq(P.cleanName('محمد'), 'محمد', 'other languages keep working');
  eq(P.cleanName('あい'), 'あい');
  eq(P.cleanName('ＡＢ'), 'AB', 'full-width letters are folded');
}

function wsChecks() {
  eq(W.acceptKey('dGhlIHNhbXBsZSBub25jZQ=='), 's3pPLMBiTxaQ9kYGzzhZRbK+xOo=', 'the RFC 6455 example');
  ok(W.KEY_RE.test('dGhlIHNhbXBsZSBub25jZQ==') && !W.KEY_RE.test('short') && !W.KEY_RE.test('dGhlIHNhbXBsZSBub25jZQ=x'));
  const mk = (s, o = {}) => { const p = Buffer.from(s); const mask = [9, 8, 7, 6]; const b0 = (o.fin === false ? 0 : 0x80) | (o.rsv || 0) | (o.op === undefined ? 1 : o.op); const head = p.length < 126 ? [b0, (o.nomask ? 0 : 0x80) | p.length] : [b0, (o.nomask ? 0 : 0x80) | 126, p.length >> 8, p.length & 255]; return Buffer.concat([Buffer.from(head), ...(o.nomask ? [p] : [Buffer.from(mask), Buffer.from(p.map((c, i) => c ^ mask[i & 3]))])]); };
  const code = (fn) => { try { fn(); } catch (e) { return e.closeCode; } return 0; };
  eq(new W.Parser(160).push(mk('hello')).map((f) => f.data.toString()), ['hello']);
  eq(new W.Parser(160).push(Buffer.concat([mk('a'), mk('b'), mk('c')])).length, 3, 'three frames in one read');
  { const p = new W.Parser(160), b = mk('split'); eq(p.push(b.subarray(0, 3)), []); eq(p.push(b.subarray(3, 6)), []); eq(p.push(b.subarray(6)).map((f) => f.data.toString()), ['split'], 'a frame split over reads'); }
  eq(code(() => new W.Parser(160).push(mk('x', { nomask: true }))), 1002, 'unmasked is refused');
  eq(code(() => new W.Parser(160).push(mk('x', { fin: false }))), 1003, 'fragments are refused');
  eq(code(() => new W.Parser(160).push(mk('x', { op: 0 }))), 1003, 'continuation frames are refused');
  eq(code(() => new W.Parser(160).push(mk('x', { op: 2 }))), 1003, 'binary is refused');
  eq(code(() => new W.Parser(160).push(mk('x', { rsv: 0x40 }))), 1002, 'extension bits are refused');
  eq(code(() => new W.Parser(160).push(mk('x'.repeat(161)))), 1009, 'over the size cap');
  eq(code(() => new W.Parser(160).push(Buffer.from([0x81, 0x80 | 127, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 1, 2, 3, 4]))), 1009, '64-bit lengths are refused');
  eq(code(() => new W.Parser(160).push(Buffer.from([0x81, 0x80 | 126, 0xff, 0xff]))), 1009, 'a huge announced length is refused before anything is buffered');
  eq(code(() => new W.Parser(160).push(mk('x'.repeat(126), { op: 9 }))), 1002, 'long control frames are refused');
  eq(code(() => new W.Parser(160).push(Buffer.concat(Array.from({ length: 500 }, () => mk('a'))))), 1008, 'a flood in one read is refused');
  eq(new W.Parser(160).push(mk('', { op: 9 }))[0].op, 9);
  eq(W.frame(1, 'hi'), Buffer.from([0x81, 2, 104, 105]));
  eq(W.close(1000, 'bye').subarray(0, 4), Buffer.from([0x88, 5, 0x03, 0xe8]));
}

function mkRoom(n, o = {}) {
  const T = { t: 1e6 }; const r = new Room({ now: () => T.t, rand: seeded(o.seed || 3), ...o });
  const gs = []; for (let i = 0; i < n; i++) { const j = r.join('P' + i, '', T.t); gs.push(j.g); }
  const step = (ms, fn) => { for (let e = 0; e < ms; e += 33) { T.t += 33; if (fn) fn(T.t); r.tick(T.t); if (r.result) r.lastRes = r.result; } };
  return { r, T, gs, step };
}

function roomChecks() {
  { // joining, colours, glyphs, rejoin, lock, full, kick
    const { r, T, gs } = mkRoom(3, { maxGuests: 4 });
    eq(gs.map((g) => g.id), [1, 2, 3]); ok(new Set(gs.map((g) => g.hue)).size === 3 && new Set(gs.map((g) => g.glyph)).size === 3, 'each guest has their own colour and glyph');
    ok(/^[0-9a-f]{32}$/.test(gs[0].token) && new Set(gs.map((g) => g.token)).size === 3);
    const rj = r.join('x', gs[1].token, T.t); ok(rj.resumed && rj.g === gs[1], 'the token brings a guest back as themselves');
    r.setOn(2, false, T.t); eq(r.count, 2); r.join('', gs[1].token, T.t); eq(r.count, 3);
    r.setLocked(true); eq(r.join('late', '', T.t).err, 'locked'); ok(r.join('', gs[0].token, T.t).resumed, 'a locked room still lets known guests back');
    r.setLocked(false); ok(r.join('d', '', T.t).g, '4th fits'); eq(r.join('e', '', T.t).err, 'full', 'the 5th does not');
    ok(r.kick(1) && !r.byId(1)); eq(r.join('', gs[0].token, T.t).err, 'kicked', 'a kicked guest cannot come back with the token');
    r.setOn(3, false, T.t); r.tick(T.t + 5000); ok(r.byId(3), 'away guests are kept for a while'); r.tick(T.t + 21000); ok(!r.byId(3), 'then removed');
  }
  { // paint, flick, drop, votes
    const { r, T, gs } = mkRoom(4);
    r.input(1, { t: 'p', x: 0.3, y: 0.4, s: 1 }, T.t); eq([gs[0].x, gs[0].y, gs[0].down], [0.3, 0.4, true]);
    r.tick(T.t + 600); ok(!gs[0].down, 'a finger that stops reporting is not stuck down');
    r.drain(); r.input(1, { t: 'f', x: 0.5, y: 0.5, dx: 1, dy: 0, v: 0.8 }, T.t); r.input(1, { t: 'f', x: 0.5, y: 0.5, dx: 1, dy: 0, v: 0.8 }, T.t + 10);
    eq(r.drain().filter((e) => e.k === 'shock').length, 1, 'flicks are rate limited');
    const hold = (ids, ms) => { for (const id of ids) r.input(id, { t: 'c', on: 1 }, T.t); T.t += ms; for (const id of ids) r.input(id, { t: 'c', on: 0 }, T.t + 20 * id); r.tick(T.t + 1800); T.t += 2000; return r.drain().filter((e) => e.k === 'drop'); };
    const one = hold([1], 2500); eq(one.length, 1); ok(one[0].n === 1 && one[0].p > 0.9);
    const four = hold([1, 2, 3, 4], 2500); eq(four.length, 1, 'four people releasing together make ONE drop'); eq(four[0].n, 4); ok(four[0].p > one[0].p * 3, 'a joint drop is much bigger');
    eq(hold([1], 100).length, 0, 'a tiny tap is not a drop');
    r.voteNow(T.t); ok(r.vote.open); r.input(1, { t: 'v', i: 2 }, T.t); r.input(2, { t: 'v', i: 2 }, T.t); r.input(3, { t: 'v', i: 4 }, T.t); r.input(3, { t: 'v', i: 2 }, T.t);
    eq(r.tally(), P.SCENES.map((_, i) => (i === 2 ? 3 : 0)), 'one vote each, changing it replaces it'); r.tick(T.t + 13000); eq(r.scene, 2, 'the most votes wins'); ok(!r.vote.open);
    const before = r.scene; r.voteNow(T.t + 20000); r.tick(T.t + 40000); eq(r.scene, (before + 1) % P.SCENES.length, 'no votes: on to the next scene');
    r.voteNow(T.t + 50000); r.input(1, { t: 'v', i: 0 }, T.t); r.input(2, { t: 'v', i: 5 }, T.t); r.tick(T.t + 70000); ok([0, 5].includes(r.scene), 'a tie picks one of the tied');
    r.input(1, { t: 'v', i: 3 }, T.t + 80000); eq(r.tally().reduce((a, b) => a + b), 0, 'votes outside a vote are ignored');
    ok(r.setScene(3, T.t) && r.scene === 3 && !r.setScene(P.SCENES.length, T.t) && !r.setScene(-1, T.t) && !r.setScene(1.5, T.t) && !r.setScene('1', T.t), 'host scene picks are checked');
  }
}

function gameChecks() {
  for (const n of [2, 8, 30]) { // TUG
    const { r, T, gs, step } = mkRoom(n);
    eq(r.startGame('tug', T.t), '', `tug with ${n}`);
    const team = (g) => r.game.team.get(g.id); const a = gs.filter((g) => team(g) === 0).length;
    ok(Math.abs(a - (n - a)) <= 1, 'teams are balanced');
    let maxSeen = 0;
    step(60000, (t) => { if (r.ph === 'game' && r.game.state === 'play') for (const g of gs) if (team(g) === 0 || r.rand() < 0.25) r.input(g.id, { t: 'tap', i: 0 }, t); if (r.game) maxSeen = Math.max(maxSeen, Math.abs(r.game.rope)); });
    ok(r.ph === 'result' || r.ph === 'vis', 'the game ended on its own');
    ok(maxSeen <= 1, 'the rope stays between -1 and 1');
  }
  { const { r, T, gs, step } = mkRoom(6); r.startGame('tug', T.t); const team = (g) => r.game.team.get(g.id); const green = gs.filter((g) => team(g) === 0);
    step(40000, (t) => { if (r.game && r.game.state === 'play') for (const g of gs) if (team(g) === 0) r.input(g.id, { t: 'tap', i: 0 }, t); });
    ok(r.lastRes && /TEAM GREEN WINS 2-0/.test(r.lastRes.title), 'the team that taps wins best of three: ' + (r.lastRes && r.lastRes.title));
    eq(r.lastRes.winners.length, 3); ok(green.every((g) => g.wins === 1), 'winners get a win');
    step(10000); eq(r.ph, 'vis', 'the room goes back to the visuals after the results'); }
  { const { r, T, gs, step } = mkRoom(6); r.startGame('tug', T.t);
    step(7500); eq(r.game.state, 'play'); const g0 = gs[0]; const r0 = r.game.rope; for (let i = 0; i < 50; i++) r.input(g0.id, { t: 'tap', i: 0 }, T.t); ok(Math.abs(r.game.rope - r0) < 0.05, 'mashing in one instant counts once');
    const late = r.join('Late', '', T.t).g; ok(r.game.team.has(late.id), 'a late joiner is put on a team at once'); r.input(late.id, { t: 'tap', i: 0 }, T.t + 100); eq(r.game.me(late).taps, 1);
    for (const g of gs.filter((x) => r.game.team.get(x.id) === 1)) r.setOn(g.id, false, T.t); // the whole other team leaves
    step(40000, (t) => { if (r.game && r.game.state === 'play') r.input(late.id, { t: 'tap', i: 0 }, t); }); ok(r.lastRes, 'a game with a team gone still finishes (' + (r.lastRes && r.lastRes.title) + ')'); }
  { const { r, T, gs, step } = mkRoom(2); r.startGame('tug', T.t); step(7500); r.setOn(gs[1].id, false, T.t); step(300); ok(r.lastRes && /NOT ENOUGH PLAYERS/.test(r.lastRes.title), 'fewer than 2 players ends it'); }
  eq(mkRoom(1).r.startGame('tug', 0), 'TUG OF WAR NEEDS 2+ PHONES');
  for (const n of [1, 8, 30]) { // BEAT
    const { r, T, gs, step } = mkRoom(n); eq(r.startGame('beat', T.t), '', `beat with ${n}`);
    const t0 = r.game.t0, beat = G.BEAT;
    step(Math.ceil(t0 - T.t + 32 * beat + 1500), (t) => {
      for (let k = 0; k < 32; k++) { const bt = t0 + k * beat; if (t - 33 < bt && t >= bt && r.game.state === 'play') { r.input(gs[0].id, { t: 'tap', i: 0 }, bt + 5); if (n > 1 && k % 3) r.input(gs[1].id, { t: 'tap', i: 0 }, bt + 180); } }
    });
    ok(r.lastRes, 'beat game ended'); eq(r.lastRes.winners, [gs[0].id], 'the steady player wins'); ok(r.game.score.get(gs[0].id) > 3000, 'combos build the score: ' + r.game.score.get(gs[0].id));
    if (n > 1) ok(r.game.score.get(gs[1].id) < r.game.score.get(gs[0].id));
  }
  { const { r, T, step } = mkRoom(3); r.startGame('beat', T.t); step(r.game.t0 - T.t + 17000 + 1000); ok(/NOBODY HIT A BEAT/.test(r.lastRes.title), 'nobody tapped'); }
  { const { r, T, gs } = mkRoom(2); r.startGame('beat', T.t); const g = r.game; T.t = g.t0 - 100; r.tick(T.t); eq(g.state, 'play');
    const t = g.t0 + 3 * G.BEAT; r.input(gs[0].id, { t: 'tap', i: 0 }, t + 10); const s1 = g.score.get(gs[0].id); r.input(gs[0].id, { t: 'tap', i: 0 }, t + 60); eq(g.score.get(gs[0].id), s1, 'tapping twice for one beat does not score twice');
    r.input(gs[1].id, { t: 'tap', i: 0 }, g.t0 + 3 * G.BEAT + G.BEAT / 2); eq(g.score.get(gs[1].id) || 0, 0, 'a tap between beats scores nothing');
    gs[1].rtt = 100; r.input(gs[1].id, { t: 'tap', i: 0 }, g.t0 + 6 * G.BEAT + 55 + 50); ok(g.score.get(gs[1].id) >= 100, 'a slow phone link is allowed for'); }
  for (const n of [2, 8, 30]) { // LAST ONE STANDING
    const { r, T, gs, step } = mkRoom(n); eq(r.startGame('last', T.t), '', `last with ${n}`);
    let outEver = 0;
    step(120000, (t) => { const g = r.game; if (!g) return; outEver = Math.max(outEver, gs.length - g.alive.size); if (g.state !== 'call') return; for (const p of gs) { const ix = gs.indexOf(p); if (g.alive.has(p.id) && !g.tapped.has(p.id)) r.input(p.id, { t: 'tap', i: r.rand() < Math.min(0.97, 0.45 + ix / (n * 1.1)) ? g.target : (g.target + 1) % 4 }, t); } });
    ok(r.lastRes, 'last-one-standing ended'); ok(r.lastRes.winners.length >= 1, 'has a winner (' + r.lastRes.title + ')'); ok(outEver >= 1, 'people got knocked out');
  }
  { const { r, T, gs, step } = mkRoom(4); r.startGame('last', T.t);
    const to = (st) => { for (let i = 0; i < 900 && !(r.game && r.game.state === st); i++) step(33); eq(r.game.state, st); };
    const all = (ids, right) => { for (const g of ids) r.input(g.id, { t: 'tap', i: right ? r.game.target : (r.game.target + 1) % 4 }, T.t); };
    to('call'); const spec = r.join('Spec', '', T.t).g; ok(!r.game.alive.has(spec.id) && r.game.me(spec).spec, 'a late joiner watches this one');
    r.input(spec.id, { t: 'tap', i: r.game.target }, T.t); ok(!r.game.tapped.has(spec.id), 'spectators cannot tap');
    all(gs.slice(0, 3), true); to('resolve'); ok(!r.game.alive.has(gs[3].id) && r.game.alive.size === 3, 'the one who did not tap is out'); eq(r.game.out, [gs[3].id]);
    to('call'); all(gs.slice(0, 3), false); to('resolve'); eq(r.game.alive.size, 3, 'when everyone misses, nobody is out'); ok(r.game.mercy);
    to('call'); r.setOn(gs[0].id, false, T.t); all(gs.slice(1, 3), true); to('resolve'); ok(!r.game.alive.has(gs[0].id), 'a leaver is out'); eq(r.game.alive.size, 2);
    to('call'); all(gs.slice(1, 2), true); to('resolve'); to('over'); ok(r.lastRes && r.lastRes.winners.length === 1 && r.lastRes.winners[0] === gs[1].id, 'the last one standing wins: ' + (r.lastRes && r.lastRes.title)); }
  eq(mkRoom(1).r.startGame('last', 0), 'LAST ONE STANDING NEEDS 2+ PHONES');
  { const { r, T } = mkRoom(2); eq(r.startGame('nope', T.t), 'unknown game'); r.startGame('beat', T.t); eq(r.startGame('tug', T.t), 'a game is already on'); }
}


const AD = { ip: '127.0.0.1', mask: '255.0.0.0', name: 'test' };
async function boot(extra = {}, roomOpts = {}) {
  const room = new Room(roomOpts), frames = [];
  const srv = Server.create({ room, files: files(), allowLoopback: true, onFrame: (f) => frames.push(f), ...extra });
  const info = await srv.start(AD, 0);
  return { room, srv, info, frames };
}
const rawReq = (port, method, p, headers = {}, local) => new Promise((resolve) => {
  const req = http.request({ host: '127.0.0.1', port, method, path: p, headers, agent: false, timeout: 2000, ...(local ? { localAddress: local } : {}), setHost: !('Host' in headers) }, (res) => { const bufs = []; res.on('data', (c) => bufs.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(bufs) })); });
  req.on('timeout', () => req.destroy()); req.on('error', () => resolve({ status: 0, dropped: true })); req.end();
});
const portState = (port, host = '127.0.0.1') => new Promise((r) => { const s = net.connect(port, host); s.on('connect', () => { s.destroy(); r('open'); }); s.on('error', () => r('closed')); });

async function doorChecks() {
  eq(await portState(47900), 'closed', 'nothing listens before START (47900)');
  const B = await boot({}, { maxGuests: 20, seatsPerAddr: 99 }); // (these older checks reuse a few test addresses on purpose; the seat limit has its own checks below)
  const { port, code } = B.info, host = '127.0.0.1:' + port, base = '/' + code;
  eq(B.info.url, `http://${host}/${code}`); ok(/^[A-HJKMNP-TV-Z2-9]{10}$/.test(code), 'room code: 10 characters from a clear alphabet');
  const B2 = await boot({}); ok(B2.info.code !== code, 'every session has its own code'); B2.srv.stop();
  let r = await rawReq(port, 'GET', base + '/'); eq(r.status, 200); ok(r.body.equals(fs.readFileSync(path.join(__dirname, 'phone.html'))), 'serves phone.html');
  const csp = r.headers['content-security-policy']; ok(csp.includes("default-src 'none'") && csp.includes("script-src 'self'") && !/unsafe/.test(csp) && csp.includes(`connect-src ws://${host}`), 'strict CSP: ' + csp);
  ok(r.headers['x-content-type-options'] === 'nosniff' && r.headers['cache-control'] === 'no-store' && r.headers['x-frame-options'] === 'DENY' && !r.headers['set-cookie'], 'safe headers, no cookie');
  ok(!/<script>|onclick=| on\w+=|style=/i.test(r.body.toString()), 'the phone page has no inline script or style');
  eq((await rawReq(port, 'GET', base + '/phone.js')).status, 200); eq((await rawReq(port, 'GET', base + '/phone.css')).status, 200);
  r = await rawReq(port, 'GET', base); eq([r.status, r.headers.location], [302, base + '/'], '/code goes to /code/');
  for (const bad of ['/server.js', '/main.js', '/room.js', '/phone.html', '/phone.js', '/', '/favicon.ico', base + '/main.js', base + '/PHONE.js', base + '/../server.js', base + '/%2e%2e/server.js', base + '/__proto__', base + '/constructor', base + '/phone.js/', base + '/phone.js%00.html', base + '//phone.js', base + '/ws2', base + '/.git/config', base + '/test.js', base + '/module.json']) {
    const x = await rawReq(port, 'GET', bad); ok(x.status === 404 || x.status === 0, `refused ${bad}: ${x.status}`);
  }
  for (const m of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'HEAD', 'PATCH']) { const x = await rawReq(port, m, base + '/', {}, '127.0.0.9'); ok(x.status === 404 || x.status === 0, `${m} is refused (${x.status})`); }
  ok((await rawReq(port, 'GET', base + '/', { Host: 'evil.example' })).dropped, 'wrong Host is cut off');
  ok((await rawReq(port, 'GET', base + '/', { Host: '127.0.0.1:1' })).dropped, 'wrong port in Host is cut off');
  ok((await rawReq(port, 'GET', base + '/', { Host: 'localhost:' + port })).dropped, 'a name instead of the address is cut off');
  ok((await rawReq(port, 'GET', base + '/', { Origin: 'http://evil.example' })).dropped, 'another site\'s Origin is cut off');
  eq((await rawReq(port, 'GET', base + '/', { Origin: 'http://' + host })).status, 200, 'our own Origin is fine');
  ok((await rawReq(port, 'GET', '/' + 'A'.repeat(300), {}, '127.0.0.8')).dropped, 'absurdly long addresses are cut off');
  { const x = await new Promise((res) => { const s = net.connect(port, '127.0.0.1'); let got = ''; s.on('data', (d) => (got += d)); s.on('close', () => res(got)); s.on('error', () => res('err')); s.write('GET ' + base + '/ HTTP/1.1\r\nHost: ' + host + '\r\nX-A: ' + 'a'.repeat(9000) + '\r\n\r\n'); setTimeout(() => s.destroy(), 1500); }); ok(!/200 OK/.test(x), 'a 9 KB header is not served'); }
  { const L = '127.0.0.20'; const wrong = base.slice(0, -1) + (base.slice(-1) === 'A' ? 'B' : 'A'); for (let i = 0; i < 9; i++) eq((await rawReq(port, 'GET', wrong + '/', {}, L)).status, 404);
    await rawReq(port, 'GET', wrong + '/', {}, L); ok((await rawReq(port, 'GET', base + '/', {}, L)).dropped, 'after 10 wrong codes the address is shut out, even with the right one');
    eq((await rawReq(port, 'GET', base + '/', {}, '127.0.0.21')).status, 200, 'other addresses are not affected'); }
  { const L = '127.0.0.22'; let dropped = 0; for (let i = 0; i < 80; i++) { const x = await rawReq(port, 'GET', base + '/phone.css', {}, L); if (x.dropped) dropped++; } ok(dropped > 10, 'request floods are cut off (' + dropped + ' refused of 80)'); }

  const J = (o) => Sim.join({ port, code, ...o });
  { const x = await Sim.rawUpgrade({ port, path: base + '/ws', origin: null, localAddress: '127.0.0.30' }); ok(x.status !== 101, 'no Origin: refused'); }
  { const x = await Sim.rawUpgrade({ port, path: base + '/ws', origin: 'http://evil.example', localAddress: '127.0.0.30' }); ok(x.status !== 101, 'foreign Origin: refused'); }
  { const x = await Sim.rawUpgrade({ port, path: base + '/ws', host: 'evil.example', localAddress: '127.0.0.30' }); ok(x.status !== 101, 'foreign Host: refused'); }
  { const x = await Sim.rawUpgrade({ port, path: base + '/wss', localAddress: '127.0.0.30' }); ok(x.status !== 101, 'wrong path: refused'); }
  { const x = await Sim.rawUpgrade({ port, path: '/WRONGCODE1/ws', localAddress: '127.0.0.30' }); ok(x.status !== 101, 'wrong code: refused'); }
  { const x = await Sim.rawUpgrade({ port, path: base + '/ws', key: 'short', localAddress: '127.0.0.30' }); ok(x.status !== 101, 'bad key: refused'); }
  { const x = await Sim.rawUpgrade({ port, path: base + '/ws', headers: { 'Sec-WebSocket-Version': '8' }, localAddress: '127.0.0.30' }); ok(x.status !== 101, 'old version is refused'); }
  eq(B.srv.info().phones, 0, 'none of those became a phone');
  const a = (await J({ name: 'Ash', localAddress: '127.0.0.31' })).phone; await until(() => a.welcome && a.state && a.me, 2000, 'welcome');
  ok(a.welcome.token.length === 32 && a.welcome.name === 'Ash' && a.welcome.scenes.length === P.SCENES.length && a.welcome.glyphs.length === 12, 'welcome message');
  eq(a.state.ph, 'vis'); eq(B.srv.info().joinedEver, 1);
  const g1 = B.room.byId(a.welcome.id);
  a.send('not json'); a.send('{"t":"p","x":"a"}'); a.send('{"t":"p","x":1e999,"y":0,"s":1}'); a.send({ t: 'hi', n: 'Evil' }); a.send({ t: 'p', x: 9, y: -9, s: 1 }); await sleep(120);
  eq([g1.x, g1.y, g1.name], [1, 0, 'Ash'], 'clamped to the screen; names cannot be changed after joining; junk is ignored'); ok(!a.closed, 'junk does not close the line');
  { const p = (await J({ name: '<b>x</b>', localAddress: '127.0.0.32' })).phone; await until(() => p.welcome, 2000, 'w'); eq(p.welcome.name, 'bxb', 'names are cleaned on the way in'); p.close(); }
  for (const [label, frame, code_] of [
    ['oversize message', Sim.maskedFrame(1, JSON.stringify({ t: 'hi', n: 'x'.repeat(200) })), 1009],
    ['unmasked frame', Buffer.from([0x81, 2, 123, 125]), 1002],
    ['fragment', Buffer.from([0x01, 0x80, 0, 0, 0, 0]), 1003],
    ['binary', Buffer.from([0x82, 0x80, 0, 0, 0, 0]), 1003],
  ]) { const p = (await J({ name: 'z', localAddress: '127.0.0.33' })).phone; await until(() => p.welcome, 2000, 'w'); p.raw(frame); await until(() => p.closed, 2000, label); eq(p.closed.code, code_, label); p.close(); }
  { const p = (await J({ hi: false, localAddress: '127.0.0.34' })).phone; p.send({ t: 'p', x: 0.5, y: 0.5, s: 1 }); await until(() => p.closed, 2000, 'not hi first'); eq(p.closed.code, 1008, 'anything before the first hello closes the line'); }
  { const p = (await J({ hi: false, localAddress: '127.0.0.35' })).phone; p.send('garbage'); await until(() => p.closed, 2000, 'garbage first'); eq(p.closed.code, 1008); }
  { const p = (await J({ name: 'flood', localAddress: '127.0.0.36' })).phone; await until(() => p.welcome, 2000, 'w');
    for (let i = 0; i < 6; i++) p.raw(Buffer.concat(Array.from({ length: 100 }, () => Sim.maskedFrame(1, '{"t":"c","on":1}')))); await until(() => p.closed || p.sock.destroyed, 3000, 'flood'); ok(true, 'a flood cuts the line (' + (p.closed ? p.closed.code : 'dropped') + ')'); p.close(); }
  { const L = '127.0.0.40', ph = []; for (let i = 0; i < 3; i++) { const x = await J({ name: 'm' + i, localAddress: L }); if (x.phone) ph.push(x.phone); } eq(ph.length, 3, 'three phones from one address');
    const x = await J({ name: 'm4', localAddress: L }); ok(!x.phone, 'the 4th connection from one address is refused'); ph.forEach((p) => p.close()); }
  await sleep(150);
  [...B.room.guests.keys()].forEach((id) => { if (id !== a.welcome.id) B.room.remove(id); });
  B.room.maxGuests = 3;
  const b = (await J({ name: 'Bo', localAddress: '127.0.0.41' })).phone, c = (await J({ name: 'Cy', localAddress: '127.0.0.42' })).phone; await until(() => b.welcome && c.welcome, 2000, 'b,c');
  { const d = (await J({ name: 'Di', localAddress: '127.0.0.43' })).phone; await until(() => d.msgs.some((m) => m.t === 'err'), 2000, 'full'); eq(d.msgs.find((m) => m.t === 'err').c, 'full', 'room full: plain refusal'); await until(() => d.closed, 1000, 'closed'); }
  B.room.setLocked(true); b.close(); await until(() => !B.room.byId(b.welcome.id).on, 2000, 'b away'); eq(B.room.count, 2);
  { const b2 = (await J({ name: 'Bo', token: b.welcome.token, localAddress: '127.0.0.41' })).phone; await until(() => b2.welcome, 2000, 'resume'); ok(b2.welcome.resumed && b2.welcome.id === b.welcome.id && b2.welcome.hue === b.welcome.hue, 'a locked room still takes its own guest back, same colour');
    const b3 = (await J({ name: 'Bo', token: b.welcome.token, localAddress: '127.0.0.44' })).phone; await until(() => b3.welcome, 2000, 'second tab'); await until(() => b2.closed, 2000, 'old tab closed'); eq(b2.closed.code, 4000, 'a second tab replaces the first'); await sleep(100); eq(B.room.byId(b.welcome.id).on, true, 'and the guest stays in'); b3.close(); }
  B.room.setLocked(false);
  { await sleep(100); const kb = c.welcome.id; B.srv.kick(kb); await until(() => c.closed, 2000, 'kicked'); eq(c.closed.code, 4002); ok(!B.room.byId(kb));
    const again = await J({ name: 'Cy', token: c.welcome.token, localAddress: '127.0.0.42' }); ok(!again.phone, 'a kicked address is shut out for the session'); }
  const port0 = port; B.srv.stop(); await until(() => a.closed || a.sock.destroyed, 2000, 'stop closes phones');
  eq(await portState(port0), 'closed', 'after STOP nothing listens');
  ok(B.frames.length > 5 && B.frames.every((f) => typeof f.n === 'number' && Array.isArray(f.pts)), 'the big screen got clean frames (' + B.frames.length + ')');
  { const T = await boot({ limits: { helloMs: 300 } }); const p = (await Sim.join({ port: T.info.port, code: T.info.code, hi: false })).phone; await until(() => p.closed, 3000, 'hello timeout'); eq(p.closed.code, 1001, 'no hello in time: cut'); T.srv.stop(); }
  { const T = await boot({ limits: { idleMs: 500, pingMs: 100 } }); const p = (await Sim.join({ port: T.info.port, code: T.info.code })).phone; p.autoPong = false; await until(() => p.welcome, 2000, 'w'); await until(() => p.closed, 3000, 'idle'); eq(p.closed.code, 1001, 'a silent phone is dropped');
    await sleep(50); ok(T.room.byId(p.welcome.id) && !T.room.byId(p.welcome.id).on, 'and marked away, not lost'); T.srv.stop(); }
  { const T = await boot({}, { awayMs: 300 }); const p = (await Sim.join({ port: T.info.port, code: T.info.code })).phone; await until(() => p.welcome, 2000, 'w'); const id = p.welcome.id; p.close(); await until(() => !T.room.byId(id), 3000, 'removed'); ok(true, 'a guest who leaves is removed after the away time'); T.srv.stop(); }
  { // a phone that stops reading: the server counts what it sent since the phone last answered a ping, so the OS socket buffer cannot hide it
    const T = await boot({ limits: { unackedMax: 3000, pingMs: 100000 }, phoneMs: 2 }); const p = (await Sim.join({ port: T.info.port, code: T.info.code })).phone; await until(() => p.welcome, 2000, 'w'); p.sock.pause();
    const t0 = Date.now(); await until(() => T.srv.info().phones === 0, 15000, 'slow reader dropped');  { const inf = T.srv.info(); console.log('jackin slow reader: dropped after ' + (Date.now() - t0) + ' ms; most unread bytes ever sent ' + inf.peakUnacked + ' (limit 3000), most queued in our own memory ' + inf.peakQueued + ' (limit 65536)'); ok(inf.peakUnacked <= 3000 + 2000 && inf.peakQueued <= 64 * 1024, 'memory per stuck phone is bounded: at most ' + inf.peakUnacked + ' unread bytes sent, ' + inf.peakQueued + ' queued in our own memory'); } p.close(); T.srv.stop(); }
  { const T = await boot({ limits: { pongMs: 600, pingMs: 100, idleMs: 100000 }, phoneMs: 100000 }); const p = (await Sim.join({ port: T.info.port, code: T.info.code })).phone; p.autoPong = false; await until(() => p.welcome, 2000, 'w');
    const keep = setInterval(() => { try { p.send({ t: 'p', x: .5, y: .5, d: 1 }); } catch {} }, 100); await until(() => p.closed, 4000, 'no pong'); clearInterval(keep); eq(p.closed.code, 1001, 'a phone that chats but never answers pings is cut off'); T.srv.stop(); }
}

// ---------- seats, kick, slow lines, adapters, names (from the independent review of the first commit) ----------
async function seatChecks() {
  { // room level: one address can never hold more than 3 seats, ghosts included
    const T = { t: 1e6 }; const r = new Room({ now: () => T.t, rand: seeded(3), awayMs: 20000 }); const A = '10.0.0.5', a = [];
    for (let i = 0; i < 3; i++) { const j = r.join('x' + i, '', T.t, A); ok(!j.err, 'seat ' + i + ' from one address'); a.push(j.g); }
    eq(r.join('x3', '', T.t, A).err, 'busy', 'a 4th seat for the same address is refused');
    ok(!r.join('friend', '', T.t, '10.0.0.6').err, 'a different address still gets in');
    for (const g of a) r.setOn(g.id, false, T.t);
    eq(r.join('ghostloop', '', T.t, A).err, 'busy', 'seats of guests who left still count (no ghost loop)');
    const back = r.join('x0', a[0].token, T.t + 5000, A); ok(back.resumed && back.g.id === a[0].id, 'a phone that locked or reloaded gets its OWN seat back by its key and needs no new one');
    const again = r.join('Second person', a[0].token, T.t + 6000, A); ok(again.resumed && again.g.id === a[0].id, 'people passing one phone around keep using that phone\'s seat');
    T.t += 25000; r.tick(T.t); ok(!r.join('later', '', T.t, A).err, 'when the ghosts expire (20 s) the address can join again');
    const k = new Room({ now: () => T.t, rand: seeded(3) }); const ks = [0, 1, 2].map((i) => k.join('k' + i, '', T.t, '10.0.0.9').g); k.setOn(ks[1].id, false, T.t);
    ok(k.kick(ks[0].id) && ![...k.guests.values()].some((g) => g.addr === '10.0.0.9'), 'KICK also removes every other seat the same device holds, away ones too');
  }
  { // door level: join / leave in a loop from one address
    const B = await boot({}, { maxGuests: 30 }); const { port, code } = B.info; let busy = 0, joined = 0;
    for (let i = 0; i < 8; i++) { const x = await Sim.join({ port, code, name: 'loop' + i, localAddress: '127.0.0.31' }); if (!x.phone) continue; await sleep(60); if (x.phone.msgs.some((m) => m.t === 'err' && m.c === 'busy')) busy++; else if (x.phone.welcome) joined++; x.phone.close(); await sleep(40); }
    ok(joined <= 3 && busy >= 4, `join/leave loop from one device: ${joined} seats, ${busy} refused`); ok([...B.room.guests.values()].filter((g) => g.addr === '127.0.0.31').length <= 3, 'never more than 3 guests from that address');
    const friend = await Sim.join({ port, code, name: 'Friend', localAddress: '127.0.0.32' }); await until(() => friend.phone && friend.phone.welcome, 2000, 'friend joins while the loop runs'); ok(true, 'a friend on another address can still join');
    const me = await Sim.join({ port, code, name: 'Me', localAddress: '127.0.0.33' }); await until(() => me.phone.welcome, 2000, 'w'); const tk = me.phone.welcome.token, id = me.phone.welcome.id; me.phone.close(); await sleep(150);
    const back = await Sim.join({ port, code, name: 'Me', token: tk, localAddress: '127.0.0.33' }); await until(() => back.phone.welcome, 2000, 'rejoin'); ok(back.phone.welcome.resumed && back.phone.welcome.id === id, 'a phone that dropped (screen lock) is welcomed back to the same seat');
    friend.phone.close(); back.phone.close(); B.srv.stop();
  }
  { // KICK: an away phone and a spare connection cannot dodge it
    const B = await boot({}); const { port, code } = B.info;
    const g1 = (await Sim.join({ port, code, name: 'Gone', localAddress: '127.0.0.34' })).phone; await until(() => g1.welcome, 2000, 'w'); const id1 = g1.welcome.id; g1.close(); await sleep(150);
    B.srv.kick(id1); const again = await Sim.join({ port, code, name: 'Gone', localAddress: '127.0.0.34' }); ok(!again.phone, 'a phone that was away when kicked is still shut out (new tab, no key)');
    const g2 = (await Sim.join({ port, code, name: 'Two', localAddress: '127.0.0.35' })).phone; await until(() => g2.welcome, 2000, 'w2');
    const spare = (await Sim.join({ port, code, hi: false, localAddress: '127.0.0.35' })).phone; ok(spare, 'a spare line from the same address was open');
    B.srv.kick(g2.welcome.id); await until(() => spare.closed || spare.sock.destroyed, 2000, 'spare cut'); ok(true, 'KICK also cut the spare connection');
    const after = await Sim.join({ port, code, name: 'Two', localAddress: '127.0.0.35' }); ok(!after.phone, 'and it cannot come back'); B.srv.stop();
  }
  { // a phone that came back on a new address: KICK shuts out the address it is on now, not the old one
    const B = await boot({}); const { port, code } = B.info;
    const m1 = (await Sim.join({ port, code, name: 'Mover', localAddress: '127.0.0.51' })).phone; await until(() => m1.welcome, 2000, 'w'); const tk = m1.welcome.token, id = m1.welcome.id; m1.close(); await sleep(150);
    const m2 = (await Sim.join({ port, code, name: 'Mover', token: tk, localAddress: '127.0.0.52' })).phone; await until(() => m2.welcome, 2000, 'moved'); eq(m2.welcome.id, id, 'same seat on the new address');
    B.srv.kick(id); await until(() => m2.closed || m2.sock.destroyed, 2000, 'kicked');
    ok(!(await Sim.join({ port, code, name: 'Mover', localAddress: '127.0.0.52' })).phone, 'the new address is shut out');
    const other = (await Sim.join({ port, code, name: 'Other', localAddress: '127.0.0.51' })).phone; await until(() => other && other.welcome, 2000, 'old address'); ok(true, 'whoever has the old address now can still join'); B.srv.stop();
    const k = new Room({ seatsPerAddr: 2 }); const a = [0, 1, 2].map((i) => k.join('m' + i, '', 0, i < 2 ? 'x' : 'y').g); for (const g of a) k.join('', g.token, 0, 'y'); eq(k.seatsOf('y'), 2, 'moving seats cannot beat the seat limit');
  }
  { // a slow phone (answers pings later than the ping interval) stays in
    const T = await boot({ limits: { pingMs: 100, pingWaitMs: 900, pongMs: 1200, idleMs: 100000 } }); const p = (await Sim.join({ port: T.info.port, code: T.info.code })).phone; p.autoPong = false; await until(() => p.welcome, 2000, 'w');
    const done = new Set(), iv = setInterval(() => { for (const m of p.msgs) if (m.t === 'ping' && !done.has(m.n)) { done.add(m.n); setTimeout(() => { try { p.send({ t: 'pg', n: m.n }); } catch {} }, 300); } }, 20);
    await sleep(2600); clearInterval(iv); ok(!p.closed && done.size >= 3, 'a phone three ping intervals slow is not cut off'); p.close(); T.srv.stop();
  }
  { // a waiting line that never says hello makes room for a real phone (the oldest goes)
    const B = await boot({ limits: { pendingWs: 2, perAddrWs: 3 } }); const { port, code } = B.info;
    const s1 = (await Sim.join({ port, code, hi: false, localAddress: '127.0.0.41' })).phone; await sleep(30); const s2 = (await Sim.join({ port, code, hi: false, localAddress: '127.0.0.42' })).phone; await sleep(30);
    const real = (await Sim.join({ port, code, name: 'Real', localAddress: '127.0.0.43' })).phone; ok(real, 'a real phone gets a line even when all waiting slots are used');
    await until(() => s1.closed || s1.sock.destroyed, 2000, 'oldest waiting line dropped'); ok(!s2.closed, 'the newer waiting line stays'); await until(() => real.welcome, 2000, 'real joined'); [s2, real].forEach((p) => p.close()); B.srv.stop();
  }
  { // headers that trickle in are cut after about 5 s, not 30
    const B = await boot({}); const t0 = Date.now(); const s = net.connect(B.info.port, '127.0.0.1'); let closed = 0; s.on('close', () => { closed = Date.now() - t0; }); s.on('error', () => {});
    s.on('connect', () => s.write('GET / HTTP/1.1\r\nHost: x')); await until(() => closed, 12000, 'trickling headers cut'); ok(closed < 9000, 'a slow header is cut after ' + closed + ' ms (about 5 s)'); B.srv.stop();
  }
  { // a room code with high bytes cannot crash the door
    const B = await boot({}); const s = net.connect(B.info.port, '127.0.0.1'); s.on('error', () => {}); s.on('connect', () => s.write(Buffer.from('GET /\xe9\xe9\xe9\xe9\xe9\xe9\xe9\xe9\xe9\xe9 HTTP/1.1\r\nHost: 127.0.0.1:' + B.info.port + '\r\n\r\n', 'latin1'))); await sleep(300); s.destroy();
    const ok2 = await rawReq(B.info.port, 'GET', '/' + B.info.code + '/'); eq(ok2.status, 200, 'the door still works after a high-byte code'); B.srv.stop();
  }
  { // names that are only invisible filler characters become a normal GUEST name
    eq(P.cleanName('ㅤᅟᅠﾠ'), '', 'Hangul filler characters are stripped'); eq(P.parse(JSON.stringify({ t: 'hi', n: 'ㅤㅤ' })).n, '', 'a hi with only fillers has an empty name');
    const r = new Room({ now: () => 1e6 }); ok(/^GUEST \d+$/.test(r.join('', '', 1e6).g.name), 'and the room gives it a visible GUEST name');
  }
  { // adapters: VPNs never picked by themselves
    const list = Server.adapters({ NordLynx: [{ address: '10.5.0.2', netmask: '255.255.255.0', family: 'IPv4' }], Ethernet: [{ address: '192.168.1.20', netmask: '255.255.255.0', family: 'IPv4' }] });
    eq(list.map((a) => a.name), ['Ethernet', 'NordLynx'], 'NordLynx counts as a VPN and sorts last'); ok(list[1].virtual, 'and is marked virtual');
    const mk = (adapters, T = {}) => require('./main.js').register({ broadcast() {}, jackinTest: { loopback: true, port: 0, noQr: true, noWatch: true, adapters, ...T } });
    const onlyVpn = await mk([{ name: 'NordLynx', ip: '127.0.0.1', mask: '255.0.0.0', wifi: false, virtual: true }]).jackinStart({}); ok(!onlyVpn.ok && /VPN or virtual/.test(onlyVpn.error), 'only a VPN: not opened by itself, plain-words error');
    const gone = await mk([{ name: 'Wi-Fi', ip: '127.0.0.1', mask: '255.0.0.0', wifi: true, virtual: false }]).jackinStart({ ip: '192.168.9.9' }); ok(!gone.ok && /not there any more/.test(gone.error), 'a chosen network that vanished is an error, not a silent switch');
    const ads = [{ name: 'Wi-Fi', ip: '127.0.0.1', mask: '255.0.0.0', wifi: true, virtual: false }]; const a = mk(ads, { noWatch: false, watchMs: 80 }); const r = await a.jackinStart({}); ok(r.ok, 'started'); ads[0] = { ...ads[0], name: 'Ethernet' };
    await until(async () => !(await a.jackinState()).running, 3000, 'stops when the adapter name changes even if the address is the same'); ok(true, 'a different network with the same address also stops the room');
    const ads2 = [{ name: 'Wi-Fi', ip: '127.0.0.1', mask: '255.0.0.0', wifi: true, virtual: false }]; const a2 = mk(ads2, { noWatch: false, watchMs: 80 }); await a2.jackinStart({}); ads2[0] = { ...ads2[0], mask: '255.255.0.0' };
    await until(async () => !(await a2.jackinState()).running, 3000, 'stops when the mask changes'); ok(true, 'and when the subnet changes');
  }
}

async function bindChecks() {
  // the real subnet filter (no loopback shortcut): a /24 around the bound address lets 127.0.0.x in and keeps 127.0.1.x out
  const room = new Room(); const srv = Server.create({ room, files: files() });
  const info = await srv.start({ ip: '127.0.0.1', mask: '255.255.255.0', name: 'subnet' }, 0);
  const inside = await Sim.join({ port: info.port, code: info.code, localAddress: '127.0.0.7' }); ok(inside.phone, 'an address on the same subnet joins');
  const outside = await Sim.join({ port: info.port, code: info.code, localAddress: '127.0.1.7' }); ok(!outside.phone, 'an address on another subnet is cut off');
  ok((await rawReq(info.port, 'GET', '/' + info.code + '/', {}, '127.0.1.8')).dropped, 'and gets no web page either');
  eq((await rawReq(info.port, 'GET', '/' + info.code + '/', {}, '127.0.0.8')).status, 200, 'while the same subnet does');
  // one address only: the same port on another address of this computer is closed
  eq(await portState(info.port, '127.0.0.2'), 'closed', 'bound to the chosen address only: 127.0.0.2 on the same port is closed');
  eq(await portState(info.port, '127.0.0.1'), 'open', 'and the chosen address answers');
  inside.phone.close(); srv.stop();
}

function sourceChecks() {
  for (const f of ['protocol.js', 'ws.js', 'games.js', 'room.js', 'server.js']) {
    const s = fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    ok(!/require\(\s*['"](electron|child_process|fs|vm|worker_threads|cluster|\.\.\/|\.\/main|\.\/page)/.test(s), f + ': no way back into HYPERSPACE, files or processes');
    ok(!/\b(eval|Function)\s*\(|process\.|ipcMain|shell\.|netsh/i.test(s), f + ': no eval, process, shell or firewall calls');
  }
  const main = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  ok(!/ctx\.shared|netsh|PHONE_EVENTS/.test(main), 'main.js: no phone-remote pieces, no firewall');
  const srv = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  ok(/host: ip, port: p/.test(srv) && !/0\.0\.0\.0|'::'/.test(srv), 'the server binds one address, never all');
  const phone = fs.readFileSync(path.join(__dirname, 'phone.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|DeviceMotion|DeviceOrientation|getUserMedia|geolocation|wakeLock|serviceWorker|localStorage|document\.cookie/.test(phone), 'phone page: text only, no sensors / camera / https-only APIs / cookies');
  const pg = fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8').split('\n');
  const inner = pg.filter((l) => /innerHTML/.test(l)); eq(inner.length, 1, 'host page: one innerHTML, the fixed layout (' + inner.length + ')');
  const mj = JSON.parse(fs.readFileSync(path.join(__dirname, 'module.json'), 'utf8')); eq(mj.phone, []); eq(mj.claudeTools, []); eq(mj.dock, []);
  for (const f of mj.files) ok(fs.existsSync(path.join(__dirname, f)), 'listed file exists: ' + f);
}

async function simRun(n, speed) {
  const t0 = Date.now(), clock = () => t0 + (Date.now() - t0) * speed;
  const room = new Room({ now: clock, maxGuests: 40, voteLen: 2500, voteEvery: 600000, resultMs: 900 });
  const ticks = []; let frames = 0, maxFrame = 0;
  const rt = room.tick.bind(room); room.tick = (t) => { const s = process.hrtime.bigint(); rt(t); ticks.push(Number(process.hrtime.bigint() - s) / 1e6); };
  const srv = Server.create({ room, files: files(), allowLoopback: true, clock, phoneMs: 40, limits: { pingMs: 1500 }, onFrame: (f) => { frames++; maxFrame = Math.max(maxFrame, JSON.stringify(f).length); } });
  const info = await srv.start(AD, 0);
  const phones = [], rnd = seeded(n);
  const add = async (i, name) => { const x = await Sim.join({ port: info.port, code: info.code, name: name || 'G' + i, localAddress: '127.0.' + Math.floor(i / 200) + '.' + (2 + (i % 200)) }); ok(x.phone, `phone ${i} connected`); phones.push(x.phone); return x.phone; };
  for (let i = 0; i < n; i++) await add(i);
  await until(() => phones.every((p) => p.welcome && p.state), 5000, 'welcomes'); eq(room.count, n, `${n} phones in`);
  let brainOn = true; const bt = setInterval(() => { if (brainOn) for (const p of phones) if (!p.closed) Sim.brain(p, rnd); }, 70);
  room.autoVote = false; // (the automatic vote has its own checks; here an automatic vote opening by chance would race the explicit one below)
  for (let s = 0; s < 6; s++) { room.setScene(s, clock()); await sleep(250); ok(phones.every((p) => !p.closed), `scene ${s}: nobody dropped`); await until(() => phones.every((p) => !p.state || p.state.sc === s), 3000, 'scene ' + s + ' reached the phones'); }
  brainOn = false; room.voteNow(clock()); await until(() => room.vote.open, 1000, 'vote open'); await until(() => phones.every((p) => p.state && p.state.vote && p.state.vote.open), 2000, 'phones see the vote');
  for (const p of phones) p.send({ t: 'v', i: 4 }); await until(() => !room.vote.open, 8000, 'vote closes'); eq(room.scene, 4, 'the phones voted the next scene'); brainOn = true;
  const results = {};
  for (const kind of ['tug', 'beat', 'last']) {
    const err = room.startGame(kind, clock());
    if (n < G.MIN[kind]) { ok(/NEEDS 2\+ PHONES/.test(err), `${kind} with ${n}: plain refusal "${err}"`); results[kind] = 'needs 2+ phones'; continue; }
    eq(err, '', `${kind} starts with ${n}`);
    await until(() => phones.every((p) => p.closed || (p.state && p.state.ph === 'game')), 3000, 'phones see the game');
    let extra = null;
    if (n === 8 && kind !== 'beat') { await sleep(400); extra = await add(500, 'Late'); await until(() => extra.me, 2000, 'late joiner'); phones[1].close(); }
    await until(() => room.ph === 'result', 120000, kind + ' ends'); ok(room.result && room.result.title, 'result: ' + room.result.title); results[kind] = room.result.title;
    await until(() => room.ph === 'vis', 5000, 'back to visuals');
    if (extra) { phones.splice(phones.indexOf(extra), 1); extra.close(); }
  }
  brainOn = false; clearInterval(bt);
  ticks.sort((a, b) => a - b); const p95 = ticks[Math.floor(ticks.length * 0.95)], p99 = ticks[Math.floor(ticks.length * 0.99)], max = ticks[ticks.length - 1];
  const last = phones[phones.length - 1], kbs = last.bytes / ((Date.now() - last.start) / 1000) / 1024;
  // (the room's own work is judged by p95 / p99; one slow tick is the operating system or the garbage collector stalling this whole test process, so the single worst tick only has to stay far below a frozen room)
  ok(p95 < 5 && p99 < 25 && max < 500, `room tick time with ${n}: p95 ${p95.toFixed(2)} ms, p99 ${p99.toFixed(2)} ms, max ${max.toFixed(1)} ms`);
  ok(phones.filter((p) => !p.closed).length >= n - 1, 'phones stayed connected');
  const out = { n, results, tickP95ms: +p95.toFixed(2), tickMaxMs: +max.toFixed(1), frames, frameBytesMax: maxFrame, phoneKBperSec: +kbs.toFixed(1) };
  phones.forEach((p) => p.close()); srv.stop();
  return out;
}

async function mainChecks() {
  const events = [];
  const ctx = { broadcast: (ev, d) => events.push([ev, d]), app: { once() {} }, jackinTest: { loopback: true, port: 0, noQr: true, noWatch: true, adapters: [{ name: 'Wi-Fi', ip: '127.0.0.1', mask: '255.0.0.0', wifi: true, virtual: false }] } };
  const api = require('./main.js').register(ctx);
  ok(Object.keys(api).every((k) => k.startsWith('jackin')), 'every background call starts with "jackin"');
  const s0 = await api.jackinState(); eq(s0.running, false, 'off by default'); eq(events.length, 0, 'registering does nothing and listens to nothing');
  eq((await api.jackinScene(1)).ok, false, 'host calls need a room first');
  const st = await api.jackinStart({}); ok(st.ok && st.running && /^http:\/\/127\.0\.0\.1:\d+\/[A-Z2-9]{10}$/.test(st.url), 'START opens a room: ' + st.url);
  eq((await api.jackinStart({})).ok, false, 'a second START is refused');
  const url = new URL(st.url), code = url.pathname.slice(1);
  const ph = (await Sim.join({ port: +url.port, code, name: 'Zed', localAddress: '127.0.0.5' })).phone; await until(() => ph.welcome, 2000, 'w');
  await sleep(150);
  ok(events.some(([e, d]) => e === 'jackin' && d.n === 1), 'the big screen gets frames'); ok(events.some(([e]) => e === 'jackin-state'));
  ok(!events.some(([e]) => !['jackin', 'jackin-state'].includes(e)), 'only jackin events leave');
  eq((await api.jackinScene(3)).ok, true); eq((await api.jackinScene(P.SCENES.length)).ok, false); eq((await api.jackinScene('2')).ok, false); eq((await api.jackinScene(1.5)).ok, false);
  eq((await api.jackinGame('beat')).ok, true); eq((await api.jackinGame('tug')).ok, false); eq((await api.jackinGame({ toString: 1 })).ok, false); await api.jackinGame('stop');
  eq((await api.jackinKick('1')).ok, false, 'kick needs a real number'); eq((await api.jackinKick(-3)).ok, false);
  await api.jackinLock(true); eq((await api.jackinState()).locked, true); await api.jackinHide(true); eq((await api.jackinState()).hidden, true);
  await api.jackinLock('yes'); eq((await api.jackinState()).locked, false, 'only a real true locks');
  eq((await api.jackinKick(ph.welcome.id)).ok, true); await until(() => ph.closed, 2000, 'kicked');
  const stp = await api.jackinStop(); eq(stp.running, false);
  eq(await portState(+url.port), 'closed', 'STOP closes the port');
  const list = Server.adapters({ 'vEthernet (WSL)': [{ address: '172.20.0.1', netmask: '255.255.240.0', family: 'IPv4', internal: false }], Tailscale: [{ address: '100.64.0.5', netmask: '255.192.0.0', family: 'IPv4' }], Ethernet: [{ address: '169.254.3.3', netmask: '255.255.0.0', family: 'IPv4' }, { address: '192.168.1.20', netmask: '255.255.255.0', family: 'IPv4' }], 'Wi-Fi': [{ address: '192.168.0.50', netmask: '255.255.255.0', family: 'IPv4', internal: false }, { address: 'fe80::1', family: 'IPv6', netmask: 'ffff::' }], lo: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', internal: true }] });
  eq(list.map((a) => a.ip), ['192.168.0.50', '192.168.1.20', '172.20.0.1'], 'Wi-Fi first, wired next, virtual switches last; no 169.254, loopback or non-private');
{ // the Wi-Fi goes away while the room is open: the room closes itself and says why
    const adapters = [{ name: 'Wi-Fi', ip: '127.0.0.1', mask: '255.0.0.0', wifi: true, virtual: false }];
    const evs = []; const a3 = require('./main.js').register({ broadcast: (e, d) => evs.push([e, d]), jackinTest: { loopback: true, port: 0, noQr: true, watchMs: 80, adapters } });
    const r = await a3.jackinStart({}); ok(r.ok, 'started for the network-change check'); const p3 = +new URL(r.url).port;
    adapters.length = 0; await until(async () => !(await a3.jackinState()).running, 3000, 'the room closes when its network goes away');
    ok(/network changed/.test((await a3.jackinState()).note), 'and says so in plain words'); eq(await portState(p3), 'closed', 'and the port is closed');
  }
  { const a2 = require('./main.js').register({ broadcast() {}, jackinTest: { adapters: [] } }); const r = await a2.jackinStart({}); ok(!r.ok && /No Wi-Fi or network/.test(r.error), 'no network: plain words'); }
}

(async () => {
  const inElectron = !!process.versions.electron;
  try {
    const only = process.env.JACKIN_UI_ONLY === '1'; // (page checks alone, while working on the pages)
    if (!only) {
      protocolChecks(); wsChecks(); const cp = checks; roomChecks(); gameChecks(); const cl = checks;
      sourceChecks();
      await doorChecks();
      await bindChecks();
      await seatChecks();
      await mainChecks();
      const c1 = checks;
      for (const n of [1, 8, 30]) { const r = await simRun(n, 5); console.log('jackin sim', JSON.stringify(r)); }
      console.log(`jackin: ${cp} protocol + framing checks, ${cl - cp} room + game checks, ${c1 - cl} door + source + main checks, ${checks - c1} simulated-phone checks: all passed`);
    }
    if (inElectron) await require('./ui-test.js').run({ ok, eq, sleep, until, files, seeded, AD, Room, Server, Sim, checks: () => checks });
    if (inElectron) require('electron').app.exit(0); else process.exit(0);
  } catch (e) {
    console.error(`jackin: FAILED after ${checks} checks\n`, e);
    if (inElectron) require('electron').app.exit(1); else process.exit(1);
  }
})();
