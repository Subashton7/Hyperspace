// JACK IN: the three party games. Plain Node and pure: time comes in as `now` (ms), nobody here touches the network,
// the screen or HYPERSPACE. Each game answers the same few calls: tick(now), tap(guest, i, now), join(guest, now),
// leave(guest), view(now) (what the big screen and every phone shows), me(guest) (what one phone shows about itself),
// and when it ends `result` is set. A guest is { id, name, on (phone connected right now), rtt (ms) }.
'use strict';

const MIN_TAP_GAP = 70; // a phone cannot score faster than about 14 taps a second

class Game {
  constructor(room, now) { this.room = room; this.state = 'intro'; this.until = now + 4000; this.result = null; this.ev = []; }
  conn() { return this.room.connected(); }
  left(now) { return Math.max(0, Math.round(this.until - now)); }
  top(scores, n = 5) { // [[id, score]] best first -> lines the screen can show
    return [...scores].sort((a, b) => b[1] - a[1]).slice(0, n).map(([id, s]) => ({ id, name: this.room.nameOf(id), score: Math.round(s) }));
  }
  events() { const e = this.ev; this.ev = []; return e; }
}

// ---------- TUG OF WAR: two teams, tap as fast as you can, best of three ----------
const TEAMS = ['GREEN', 'PINK'];
class Tug extends Game {
  constructor(room, now) {
    super(room, now);
    this.kind = 'tug'; this.team = new Map(); this.taps = new Map(); this.last = new Map();
    this.rope = 0; this.round = 0; this.wins = [0, 0]; this.ext = false; this.empty = 0;
    this.msg = 'TEAMS ARE PICKED';
    for (const g of this.conn()) this.assign(g);
  }
  size(t) { let n = 0; for (const g of this.conn()) if (this.team.get(g.id) === t) n++; return n; }
  assign(g) {
    if (this.team.has(g.id)) return;
    const a = this.size(0), b = this.size(1);
    this.team.set(g.id, a === b ? (this.room.rand() < 0.5 ? 0 : 1) : a < b ? 0 : 1);
  }
  join(g) { this.assign(g); }
  leave() {}
  newRound(now) { this.round++; this.rope = 0; this.ext = false; this.state = 'count'; this.until = now + 3000; this.msg = 'ROUND ' + this.round; }
  finishRound(w, now, why) {
    this.wins[w]++; this.state = 'round'; this.until = now + 3200; this.msg = `TEAM ${TEAMS[w]} TAKES ROUND ${this.round}${why ? ' (' + why + ')' : ''}`;
    if (this.wins[w] >= 2 || this.round >= 3) this.state = 'ending';
  }
  tap(g, i, now) {
    if (this.state !== 'play' || !g.on) return;
    this.assign(g);
    if (now - (this.last.get(g.id) || 0) < MIN_TAP_GAP) return;
    this.last.set(g.id, now);
    const t = this.team.get(g.id), n = [this.size(0), this.size(1)];
    this.taps.set(g.id, (this.taps.get(g.id) || 0) + 1);
    // a smaller team pulls harder per tap, so 3 against 9 is still a game
    const norm = Math.min(4, Math.max(0.25, ((n[0] + n[1]) / 2) / Math.max(1, n[t])));
    this.rope = Math.max(-1, Math.min(1, this.rope + (t === 0 ? 1 : -1) * 0.012 * norm));
    if (this.rope >= 1) this.finishRound(0, now); else if (this.rope <= -1) this.finishRound(1, now);
  }
  tick(now) {
    if (this.result) return;
    const c = this.conn();
    if (c.length < 2 && this.state !== 'over') return this.end(now, null, 'NOT ENOUGH PLAYERS LEFT');
    if (now < this.until) {
      if (this.state === 'play') { // one whole team gone: the other takes the round
        const a = this.size(0), b = this.size(1);
        if (a === 0 || b === 0) { if ((this.empty += 1) > 40) this.finishRound(a === 0 ? 1 : 0, now, 'OTHER TEAM LEFT'); } else this.empty = 0;
      }
      return;
    }
    switch (this.state) {
      case 'intro': this.newRound(now); break;
      case 'count': this.state = 'play'; this.until = now + 25000; this.msg = 'TAP TAP TAP'; this.empty = 0; break;
      case 'play':
        if (Math.abs(this.rope) < 0.02 && !this.ext) { this.ext = true; this.until = now + 5000; this.msg = 'DEAD EVEN: 5 MORE SECONDS'; }
        else this.finishRound(Math.abs(this.rope) < 0.02 ? (this.room.rand() < 0.5 ? 0 : 1) : this.rope > 0 ? 0 : 1, now, 'TIME');
        break;
      case 'round': this.newRound(now); break;
      case 'ending': { const w = this.wins[0] > this.wins[1] ? 0 : 1; this.end(now, w, ''); break; }
      default: break;
    }
  }
  end(now, w, why) {
    this.state = 'over'; this.rope = w === 0 ? 1 : w === 1 ? -1 : 0;
    const winners = w === null ? [] : this.conn().filter((g) => this.team.get(g.id) === w).map((g) => g.id);
    this.result = { title: w === null ? why : `TEAM ${TEAMS[w]} WINS ${this.wins[w]}-${this.wins[1 - w]}`, winners, lines: this.top(this.taps), unit: 'TAPS' };
  }
  view(now) { return { k: 'tug', s: this.state, left: this.left(now), rope: Math.round(this.rope * 1000) / 1000, wins: this.wins, round: this.round, n: [this.size(0), this.size(1)], msg: this.msg }; }
  me(g) { return { team: this.team.has(g.id) ? this.team.get(g.id) : -1, taps: this.taps.get(g.id) || 0 }; }
}

// ---------- BEAT TAP: tap on the beat, 32 beats, combos ----------
const BPM = 112, BEAT = 60000 / BPM, BEATS = 32;
class Beat extends Game {
  constructor(room, now) {
    super(room, now);
    this.kind = 'beat'; this.t0 = now + 4000 + 4 * BEAT; this.score = new Map(); this.combo = new Map(); this.lastK = new Map(); this.done = new Map(); this.lastTap = new Map(); this.judge = new Map();
    this.until = this.t0 - 4 * BEAT;
    this.msg = 'TAP ON THE BEAT';
  }
  join() {}
  leave() {}
  tap(g, i, now) {
    if (this.state !== 'play' || !g.on) return;
    const at = now - Math.max(0, Math.min(150, (g.rtt || 0) / 2));
    if (now - (this.lastTap.get(g.id) || 0) < 110) return; // mashing does not help
    this.lastTap.set(g.id, now);
    const k = Math.round((at - this.t0) / BEAT);
    if (k < 0 || k >= BEATS) return;
    const d = Math.abs(at - (this.t0 + k * BEAT));
    const seen = this.done.get(g.id) || new Set();
    if (d > 210 || seen.has(k)) { this.combo.set(g.id, 0); this.judge.set(g.id, 'MISS'); this.ev.push({ id: g.id, j: 'MISS' }); return; }
    seen.add(k); this.done.set(g.id, seen);
    const prev = this.lastK.get(g.id); this.lastK.set(g.id, k);
    const combo = prev !== undefined && k - prev === 1 ? (this.combo.get(g.id) || 0) + 1 : 1;
    this.combo.set(g.id, combo);
    const base = d <= 70 ? 100 : d <= 130 ? 60 : 25, j = d <= 70 ? 'PERFECT' : d <= 130 ? 'GOOD' : 'OK';
    this.score.set(g.id, (this.score.get(g.id) || 0) + Math.round(base * (1 + Math.min(combo - 1, 9) * 0.1)));
    this.judge.set(g.id, j); this.ev.push({ id: g.id, j, combo });
  }
  tick(now) {
    if (this.result) return;
    if (this.state === 'intro' && now >= this.until) { this.state = 'count'; }
    if (this.state === 'count' && now >= this.t0 - 150) { this.state = 'play'; this.msg = 'GO'; }
    if (this.state === 'play' && now >= this.t0 + BEATS * BEAT + 250) this.end(now);
  }
  end() {
    this.state = 'over';
    const lines = this.top(this.score);
    const best = lines.length ? lines[0].score : 0;
    this.result = { title: lines.length && best > 0 ? `${lines[0].name} WINS` : 'NOBODY HIT A BEAT', winners: best > 0 ? [...this.score].filter(([, s]) => s === best).map(([id]) => id) : [], lines, unit: 'POINTS' };
    if (this.result.winners.length > 1) this.result.title = 'IT IS A TIE';
  }
  view(now) {
    return { k: 'beat', s: this.state, t0: Math.round(this.t0 - now), beat: Math.round(BEAT * 10) / 10, beats: BEATS, bpm: BPM, msg: this.msg, top: this.top(this.score, 5).map((l) => [l.id, l.score]) };
  }
  me(g) { return { score: this.score.get(g.id) || 0, combo: this.combo.get(g.id) || 0, j: this.judge.get(g.id) || '' }; }
}

// ---------- LAST ONE STANDING: the screen calls a shape, tap it before time runs out ----------
class Last extends Game {
  constructor(room, now) {
    super(room, now);
    this.kind = 'last'; this.alive = new Set(this.conn().map((g) => g.id)); this.round = 0; this.outAt = new Map(); this.tapped = new Map();
    this.target = 0; this.span = 0; this.out = []; this.mercy = false; this.msg = 'WHEN THE SHAPE IS CALLED, TAP IT';
  }
  join() {} // late joiners watch; they play the next game
  leave() {}
  next(now) {
    this.round++; this.span = Math.max(900, Math.round(2800 * Math.pow(0.88, this.round - 1)));
    this.target = Math.floor(this.room.rand() * 4); this.tapped = new Map(); this.out = []; this.mercy = false;
    this.state = 'call'; this.until = now + this.span; this.msg = 'TAP IT';
  }
  tap(g, i, now) {
    if (this.state !== 'call' || !g.on || !this.alive.has(g.id) || this.tapped.has(g.id)) return;
    this.tapped.set(g.id, i);
  }
  tick(now) {
    if (this.result) return;
    if (this.state === 'intro') { if (now >= this.until) this.next(now); return; }
    if (this.state === 'call') {
      const grace = 150;
      const allIn = [...this.alive].every((id) => this.tapped.has(id));
      if (now < this.until + grace && !(allIn && now >= this.until - this.span + 400)) return;
      const bad = [...this.alive].filter((id) => !(this.room.byId(id) && this.room.byId(id).on) || this.tapped.get(id) !== this.target);
      if (bad.length >= this.alive.size) { this.mercy = true; this.msg = 'NOBODY HIT IT: NOBODY IS OUT'; }
      else { for (const id of bad) { this.alive.delete(id); this.outAt.set(id, this.round); } this.out = bad; this.msg = bad.length ? `${bad.length} OUT` : 'EVERYONE HIT IT'; }
      this.state = 'resolve'; this.until = now + 1800;
      return;
    }
    if (this.state === 'resolve') {
      if (now < this.until) return;
      if (this.alive.size <= 1 || this.round >= 14) return this.end();
      this.next(now);
    }
  }
  end() {
    this.state = 'over';
    const winners = [...this.alive];
    const sc = new Map(); for (const id of this.outAt.keys()) sc.set(id, this.outAt.get(id)); for (const id of this.alive) sc.set(id, this.round + 1);
    this.result = { title: winners.length === 1 ? `${this.room.nameOf(winners[0])} IS THE LAST ONE STANDING` : winners.length ? `${winners.length} SURVIVORS` : 'NOBODY LEFT', winners, lines: this.top(sc), unit: 'ROUNDS' };
  }
  view(now) { return { k: 'last', s: this.state, round: this.round, target: this.target, left: this.left(now), span: this.span, alive: [...this.alive], out: this.out, msg: this.msg, mercy: this.mercy }; }
  me(g) { return { alive: this.alive.has(g.id), spec: !this.alive.has(g.id) && !this.outAt.has(g.id), done: this.tapped.has(g.id) }; }
}

const MAKE = { tug: Tug, beat: Beat, last: Last };
const MIN = { tug: 2, beat: 1, last: 2 };
const G2 = require('./games2.js'); Object.assign(MAKE, G2.MAKE); Object.assign(MIN, G2.MIN); // second pack
module.exports = { MAKE, MIN, TEAMS, BEAT, BEATS, BPM };
