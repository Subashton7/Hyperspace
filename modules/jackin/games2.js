// JACK IN, second pack: three more party games. Plain Node and pure like games.js: time comes in as `now`, nobody
// here touches the network, the screen or HYPERSPACE. They use only the messages the room already takes (tap 0-3 and
// the finger on the paint pad, read from the room's guest list), so protocol.js gains no new message type.
//   DRAW IT   one phone draws a picture, everyone else picks it from four
//   FIREWALL  the whole room against the machine: move your light, keep the sentinels off the core
//   REFLEX    wait... GREEN... tap
// Same calls as games.js: tick(now), tap(guest, i, now), join, leave, view(now) (goes to the big screen AND to every
// phone, so no secrets in it), me(guest) (one phone only), events(), and `result` when it is over.
'use strict';

const r3 = (v) => Math.round(v * 1000) / 1000;

class Base {
  constructor(room, now) { this.room = room; this.state = 'intro'; this.until = now + 4000; this.result = null; this.ev = []; this.score = new Map(); }
  conn() { return this.room.connected(); }
  isOn(id) { const g = this.room.byId(id); return !!(g && g.on); }
  left(now) { return Math.max(0, Math.round(this.until - now)); }
  add(id, n) { this.score.set(id, (this.score.get(id) || 0) + n); }
  top(n = 5) { return [...this.score].sort((a, b) => b[1] - a[1]).slice(0, n).map(([id, s]) => ({ id, name: this.room.nameOf(id), score: Math.round(s) })); }
  events() { const e = this.ev; this.ev = []; return e; }
  join() {}
  leave() {}
  tap() {} // (the room hands every tap to the game, also games that only use the finger)
  // highest score wins; used by DRAW IT and REFLEX
  finish(unit, empty) {
    this.state = 'over';
    const best = Math.max(0, ...this.score.values());
    const winners = best > 0 ? [...this.score].filter(([id, s]) => s === best && this.room.byId(id)).map(([id]) => id) : [];
    const title = !winners.length ? empty : winners.length === 1 ? `${this.room.nameOf(winners[0])} WINS` : 'IT IS A TIE';
    this.result = { title, winners, lines: this.top(), unit };
  }
  abort() { this.state = 'over'; this.result = { title: 'NOT ENOUGH PLAYERS LEFT', winners: [], lines: this.top(), unit: this.unit }; }
}

// ---------- DRAW IT ----------
const PICS = ['🌙', '⭐', '🏠', '🐟', '🌳', '🌂', '🍕', '🚀', '🐱', '🔑', '⚡', '🌸', '🎸', '👻', '🍄', '⛵', '👑', '🦋', '☕', '🍎', '🎈', '🐍', '🌵', '🔥', '🌈', '👓', '🐘', '🍌', '⏰', '🚲', '🎩', '🐙'];
const DRAW_MS = 32000, NO_INK_MS = 9000, REVEAL_MS = 4500, MAX_INK = 4000;
class Draw extends Base {
  constructor(room, now) {
    super(room, now);
    this.kind = 'draw'; this.unit = 'POINTS'; this.until = now + 4500;
    this.order = this.shuffle(this.conn().map((g) => g.id));
    this.turns = Math.max(4, Math.min(8, this.order.length));
    this.turn = 0; this.drawer = 0; this.deck = this.shuffle(PICS.map((_, i) => i)); this.opts = []; this.answer = 0;
    this.picks = new Map(); this.inked = false; this.inkAt = 0; this.startAt = 0; this.why = ''; this.drew = new Map();
  }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.room.rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  // whoever has drawn least goes next (late joiners get a turn, leavers are skipped)
  nextDrawer() {
    const c = this.conn().map((g) => g.id);
    const at = (id) => { const k = this.order.indexOf(id); return k < 0 ? 1000 + id : k; };
    c.sort((a, b) => ((this.drew.get(a) || 0) - (this.drew.get(b) || 0)) || (at(a) - at(b)));
    return c[0];
  }
  next(now) {
    if (this.turn >= this.turns) return this.finish(this.unit, 'NOBODY GUESSED ONE');
    this.turn++;
    this.drawer = this.nextDrawer(); this.drew.set(this.drawer, (this.drew.get(this.drawer) || 0) + 1);
    if (this.deck.length < 4) this.deck = this.shuffle(PICS.map((_, i) => i));
    const four = this.deck.splice(0, 4); // (four fresh pictures every turn, so earlier answers can not be ruled out)
    this.answer = Math.floor(this.room.rand() * 4); this.opts = four.map((i) => PICS[i]);
    this.picks = new Map(); this.inked = false; this.why = ''; this.pen = false; this.ink = 0;
    this.state = 'draw'; this.startAt = now; this.until = now + DRAW_MS;
  }
  // the artist's finger, every message in order (already clamped by protocol.js); each point goes once to the big screen
  finger(g, m, now) {
    if (this.state !== 'draw' || !g.on || g.id !== this.drawer) return;
    if (m.s === 2) { this.pen = false; return; }
    if (this.ink >= MAX_INK) return;
    const start = m.s === 1 || !this.pen; this.pen = true; this.ink++;
    this.ev.push({ k: 'ink', x: m.x, y: m.y, n: start ? 1 : 0 });
    if (!this.inked) { this.inked = true; this.inkAt = now; }
  }
  guessers() { return this.conn().filter((g) => g.id !== this.drawer); }
  tap(g, i, now) {
    if (this.state !== 'draw' || !this.inked || !g.on || g.id === this.drawer || this.picks.has(g.id)) return;
    if (now - this.inkAt < 600) return; // look at the drawing first
    this.picks.set(g.id, i);
    if (i === this.answer) this.add(g.id, 100 + Math.round(200 * Math.max(0, this.until - now) / DRAW_MS));
  }
  reveal(now, why) {
    const right = [...this.picks].filter(([, i]) => i === this.answer).map(([id]) => id);
    const of = Math.max(this.picks.size, this.guessers().length);
    if (right.length) this.add(this.drawer, Math.round(250 * right.length / Math.max(1, of)));
    this.why = why || ''; this.state = 'reveal'; this.until = now + REVEAL_MS;
  }
  tick(now) {
    if (this.result) return;
    if (this.conn().length < 2) return this.abort();
    if (this.state === 'intro') { if (now >= this.until) this.next(now); return; }
    if (this.state === 'draw') {
      if (!this.isOn(this.drawer)) return this.reveal(now, 'left');
      if (!this.inked && now - this.startAt > NO_INK_MS) return this.reveal(now, 'slow');
      const gs = this.guessers();
      if (gs.length && gs.every((g) => this.picks.has(g.id))) return this.reveal(now, '');
      if (now >= this.until) this.reveal(now, '');
      return;
    }
    if (this.state === 'reveal' && now >= this.until) this.next(now);
  }
  view(now) {
    const show = this.state === 'reveal' || this.state === 'over';
    const right = show ? [...this.picks].filter(([, i]) => i === this.answer).map(([id]) => id) : [];
    return { k: 'draw', s: this.state, left: this.left(now), span: DRAW_MS, turn: this.turn, turns: this.turns, drawer: this.drawer, opts: this.opts, ink: this.inked,
      done: this.picks.size, of: this.guessers().length, answer: show ? this.answer : -1, got: right, why: this.why };
  }
  me(g) {
    const drawing = g.id === this.drawer && this.state !== 'intro';
    const pick = this.picks.has(g.id) ? this.picks.get(g.id) : -1;
    return { role: drawing ? 'draw' : 'guess', turn: this.turn, pic: drawing ? this.opts[this.answer] : '', pick, right: pick >= 0 && pick === this.answer, score: this.score.get(g.id) || 0 };
  }
}

// ---------- FIREWALL: everyone together against the machine ----------
// The field is the screen: x 0..1 across, y 0..1 down; distances are measured in screen heights (x times ASP).
const ASP = 16 / 9, KEEP_OUT = 0.17, ZAP_R = 0.068, LINK_R = 0.42, LIVE_MS = 1600, MAX_FOES = 110;
const WAVES = 4, WAVE_MS = 14000;
const BOSS_HITS = 7;
const RATE = [0.8, 1.0, 1.2, 1.4];
const perSecond = (n) => 0.7 + 0.4 * n;                  // sentinels a second: more people, more sentinels
const reach = (n) => Math.max(0.55, Math.min(1, Math.pow(6 / Math.max(1, n), 0.3))); // in a crowd each light is smaller
const dist = (ax, ay, bx, by) => Math.hypot((ax - bx) * ASP, ay - by);
function segDist(px, py, ax, ay, bx, by) {
  const x = (px - ax) * ASP, y = py - ay, dx = (bx - ax) * ASP, dy = by - ay;
  const h = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - dx * h, y - dy * h);
}
class Wall extends Base {
  constructor(room, now) {
    super(room, now);
    this.kind = 'wall'; this.unit = 'ZAPS'; this.hp = 100; this.wave = 0; this.foes = []; this.boss = null; this.spawn = 0; this.lastT = now; this.fid = 0; this.nodes = []; this.links = []; this.hitAt = new Map(); this.won = false; this.swarmAt = 0;
  }
  // a guest's light: where their finger last was. It only works while the finger keeps moving, and not on top of the core.
  lights(now) {
    const out = [];
    for (const g of this.conn()) {
      if (!g.pt) continue;
      const live = now - g.pt < LIVE_MS && dist(g.x, g.y, 0.5, 0.5) > KEEP_OUT;
      out.push({ id: g.id, x: g.x, y: g.y, live, hue: g.hue });
    }
    return out;
  }
  // two lights near each other make a beam between them: each light links to its nearest neighbour
  beams(l) {
    const live = l.filter((n) => n.live), seen = new Set(), out = [];
    for (const a of live) {
      let best = null, bd = LINK_R;
      for (const b of live) { if (a === b) continue; const d = dist(a.x, a.y, b.x, b.y); if (d < bd) { bd = d; best = b; } }
      if (!best) continue;
      const key = a.id < best.id ? a.id + ':' + best.id : best.id + ':' + a.id;
      if (!seen.has(key)) { seen.add(key); out.push([a, best]); }
    }
    return out;
  }
  newFoe(n, from) { // from = [side, where along it] for a swarm
    const r = this.room.rand, side = from ? from[0] : Math.floor(r() * 4), u = from ? Math.max(0, Math.min(1, from[1] + (r() - 0.5) * 0.3)) : r();
    const x = side === 0 ? u : side === 1 ? u : side === 2 ? -0.03 : 1.03, y = side === 0 ? -0.05 : side === 1 ? 1.05 : u;
    const d = dist(x, y, 0.5, 0.5);
    const secs = (6.5 - this.wave * 0.45 + r() * 2) / (1 + 0.03 * Math.max(0, Math.min(30, n) - 4)); // faster against a crowd
    this.foes.push({ id: ++this.fid, x, y, v: d / secs, wob: r() * 6.28 });
  }
  zap(f, who, how) {
    this.foes.splice(this.foes.indexOf(f), 1);
    for (const w of who) this.add(w.id, 1 / who.length);
    this.ev.push({ k: 'zap', x: r3(f.x), y: r3(f.y), h: who[0].hue, b: how });
  }
  tick(now) {
    if (this.result) return;
    const n = this.conn().length;
    if (n < 2) return this.abort();
    const dt = Math.max(0, Math.min(0.25, (now - this.lastT) / 1000)); this.lastT = now;
    this.nodes = this.lights(now); this.links = this.beams(this.nodes);
    if (this.state === 'intro') { if (now >= this.until) { this.state = 'play'; this.wave = 1; this.until = now + WAVE_MS; this.swarmAt = now + 7000; } return; }
    if (this.state === 'end') { if (now >= this.until) this.close(); return; }
    // the machine sends more the more of you there are
    const expected = (WAVES * WAVE_MS / 1000) * perSecond(n) * 1.1 + 9 * (1 + 0.7 * n);
    const damage = 100 / Math.max(12, expected * 0.32);
    const R = ZAP_R * reach(n);
    if (!this.boss) {
      this.spawn += dt * perSecond(n) * RATE[this.wave - 1];
      while (this.spawn >= 1) { this.spawn -= 1; if (this.foes.length < MAX_FOES) this.newFoe(n); }
      if (now >= this.swarmAt) { // now and then a whole pack from one side: somebody has to get over there
        this.swarmAt = now + 6500 - this.wave * 500;
        const from = [Math.floor(this.room.rand() * 4), this.room.rand()];
        for (let i = 0; i < 1 + Math.round(n * 0.7) && this.foes.length < MAX_FOES; i++) this.newFoe(n, from);
      }
    }
    for (const f of [...this.foes]) {
      const dx = (0.5 - f.x) * ASP, dy = 0.5 - f.y, d = Math.hypot(dx, dy) || 1;
      const sway = Math.sin(now / 350 + f.wob) * 0.35;
      f.x += ((dx / d - (dy / d) * sway) * f.v * dt) / ASP; f.y += (dy / d + (dx / d) * sway) * f.v * dt;
      const hit = this.nodes.find((l) => l.live && dist(l.x, l.y, f.x, f.y) < R);
      if (hit) { this.zap(f, [hit], 0); continue; }
      const beam = this.links.find(([a, b]) => segDist(f.x, f.y, a.x, a.y, b.x, b.y) < 0.03 * reach(n));
      if (beam) { this.zap(f, beam, 1); continue; }
      if (dist(f.x, f.y, 0.5, 0.5) < 0.085) { this.foes.splice(this.foes.indexOf(f), 1); this.hp -= damage; this.ev.push({ k: 'hurt' }); }
    }
    if (this.boss) this.fight(now, dt);
    if (this.hp <= 0) { this.hp = 0; return this.over(now, false); }
    if (this.boss && this.boss.hp <= 0) return this.over(now, true);
    if (!this.boss && now >= this.until) {
      if (this.wave < WAVES) { this.wave++; this.until = now + WAVE_MS; this.ev.push({ k: 'wave', n: this.wave }); }
      else { // the last thing the machine sends: one big one that needs everybody
        const side = this.room.rand() < 0.5 ? 0.04 : 0.96, max = 10 + BOSS_HITS * n;
        this.boss = { x: side, y: 0.2 + this.room.rand() * 0.6, hp: max, max, d0: 0 }; this.boss.d0 = dist(this.boss.x, this.boss.y, 0.5, 0.5);
        this.wave = WAVES + 1; this.until = now + 20000; this.ev.push({ k: 'wave', n: this.wave });
      }
    }
  }
  fight(now, dt) {
    const b = this.boss, dx = (0.5 - b.x) * ASP, dy = 0.5 - b.y, d = Math.hypot(dx, dy) || 1, v = b.d0 / 20;
    b.x += (dx / d) * v * dt / ASP; b.y += (dy / d) * v * dt;
    for (const l of this.nodes) {
      if (!l.live || dist(l.x, l.y, b.x, b.y) > 0.15 || now - (this.hitAt.get(l.id) || 0) < 380) continue;
      this.hitAt.set(l.id, now); b.hp -= 1; this.add(l.id, 1); this.ev.push({ k: 'zap', x: r3(l.x), y: r3(l.y), h: l.hue, b: 0 });
    }
    if (d < 0.09 && b.hp > 0) this.hp = 0;
  }
  over(now, won) { this.won = won; this.state = 'end'; this.until = now + 2500; if (won) { this.foes = []; if (this.boss) this.boss.hp = 0; } this.ev.push({ k: won ? 'win' : 'lose' }); }
  close() {
    this.state = 'over';
    const winners = this.won ? this.conn().map((g) => g.id) : []; // the room wins or loses together
    this.result = { title: this.won ? 'FIREWALL HELD. THE ROOM WINS' : 'THE MACHINE GOT IN', winners, lines: this.top(), unit: this.unit };
  }
  view(now) {
    return { k: 'wall', s: this.state, size: r3(reach(this.conn().length)), left: this.left(now), hp: Math.round(Math.max(0, this.hp)), wave: Math.min(this.wave, WAVES), waves: WAVES, won: this.won,
      boss: this.boss ? [r3(this.boss.x), r3(this.boss.y), r3(Math.max(0, this.boss.hp) / this.boss.max)] : null,
      e: this.foes.map((f) => [r3(f.x), r3(f.y)]), nodes: this.nodes.map((l) => [l.id, l.x, l.y, l.live ? 1 : 0]), links: this.links.map(([a, b]) => [a.id, b.id]) };
  }
  me(g) { return { zaps: Math.floor(this.score.get(g.id) || 0), core: dist(g.x, g.y, 0.5, 0.5) <= KEEP_OUT }; }
}

// ---------- REFLEX ----------
const ROUNDS = 8, GO_MS = 2200, SHOW_MS = 2800, FAKE_MS = 650;
class Zap extends Base {
  constructor(room, now) {
    super(room, now);
    this.kind = 'zap'; this.unit = 'POINTS'; this.round = 0; this.fakes = []; this.times = new Map(); this.early = new Set(); this.goAt = 0;
  }
  next(now) {
    this.round++; this.times = new Map(); this.early = new Set(); this.state = 'wait';
    const r = this.room.rand;
    this.goAt = now + 2200 + r() * 3300; this.until = this.goAt;
    // false alarms (never in the first two rounds), clear of the real one
    this.fakes = [];
    if (this.round > 2) { const n = r() < 0.4 ? 0 : r() < 0.7 ? 1 : 2; for (let i = 0; i < n; i++) { const at = now + 900 + r() * Math.max(0, this.goAt - now - 900 - FAKE_MS - 400); if (at + FAKE_MS < this.goAt - 300 && !this.fakes.some((f) => Math.abs(f.at - at) < FAKE_MS + 250)) this.fakes.push({ at, kind: 1 + Math.floor(r() * 2) }); } }
  }
  fake(now) { if (this.state !== 'wait') return 0; const f = this.fakes.find((x) => now >= x.at && now < x.at + FAKE_MS); return f ? f.kind : 0; }
  tap(g, i, now) {
    if (!g.on || this.early.has(g.id) || this.times.has(g.id)) return;
    if (this.state === 'wait') { this.early.add(g.id); this.add(g.id, -Math.min(25, this.score.get(g.id) || 0)); return; }
    if (this.state !== 'go') return;
    const ms = Math.max(0, now - this.goAt - Math.max(0, Math.min(150, (g.rtt || 0) / 2)));
    this.times.set(g.id, Math.round(ms));
    const first = this.times.size === 1;
    const pts = Math.max(20, Math.min(100, Math.round(130 - ms / 10))) + (first ? 30 : 0);
    this.add(g.id, pts * (this.round === ROUNDS ? 2 : 1));
  }
  tick(now) {
    if (this.result) return;
    if (this.conn().length < 2) return this.abort();
    if (this.state === 'intro') { if (now >= this.until) this.next(now); return; }
    if (this.state === 'wait') { if (now >= this.goAt) { this.state = 'go'; this.goAt = now; this.until = now + GO_MS; } return; }
    if (this.state === 'go') {
      const all = this.conn().every((g) => this.times.has(g.id) || this.early.has(g.id));
      if (now >= this.until || all) { this.state = 'show'; this.until = now + SHOW_MS; }
      return;
    }
    if (this.state === 'show' && now >= this.until) { if (this.round >= ROUNDS) this.finish(this.unit, 'NOBODY WAS FAST ENOUGH'); else this.next(now); }
  }
  fastest() { return [...this.times].sort((a, b) => a[1] - b[1]).slice(0, 3); }
  view(now) {
    return { k: 'zap', s: this.state, round: this.round, rounds: ROUNDS, fake: this.fake(now), left: this.state === 'wait' ? 0 : this.left(now), // (how long until GREEN is never told)
      fast: this.state === 'show' || this.state === 'go' ? this.fastest() : [], early: this.early.size, tapped: this.times.size, top: this.top(5).map((l) => [l.id, l.score]) };
  }
  me(g) { return { early: this.early.has(g.id), ms: this.times.has(g.id) ? this.times.get(g.id) : -1, score: this.score.get(g.id) || 0 }; }
}

const MAKE = { draw: Draw, wall: Wall, zap: Zap };
const MIN = { draw: 2, wall: 2, zap: 2 };
module.exports = { MAKE, MIN, PICS, ROUNDS, WAVES, KEEP_OUT };
