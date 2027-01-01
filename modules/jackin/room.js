// JACK IN: the room. Who is in, where their fingers are, charged drops, scene votes and the running game. Pure: no
// network, no screen, no HYPERSPACE; the clock and the dice come in (`now`, `rand`) so tests can run it fast.
// Everything a phone says arrives through input(id, msg, now) AFTER protocol.parse has cleaned it.
'use strict';
const crypto = require('crypto');
const P = require('./protocol.js');
const G = require('./games.js');

const CHARGE_FULL = 2500;   // ms of holding DROP for a full charge
const DROP_WINDOW = 700;    // releases this close together become ONE bigger drop
const DROP_MAX_WAIT = 1500;
const FLICK_GAP = 180;
const PAINT_STALE = 500;
const MAX_SEATS_PER_ADDR = 3; // seats one network address may hold at once (a phone that reloads or locks gets its own seat back by its key and uses no new one)

class Room {
  constructor(o = {}) {
    this.now = o.now || Date.now; this.rand = o.rand || Math.random;
    this.maxGuests = Math.max(1, Math.min(40, o.maxGuests || 30));
    this.voteEvery = o.voteEvery || 45000; this.voteLen = o.voteLen || 12000; this.awayMs = o.awayMs || 20000; this.resultMs = o.resultMs || 9000;
    this.seatsPerAddr = o.seatsPerAddr || MAX_SEATS_PER_ADDR;
    this.guests = new Map(); this.tokens = new Map(); this.banned = new Set();
    this.seq = 0; this.rv = 1; this.ev = []; this.locked = false; this.scene = 0; this.autoVote = true;
    this.ph = 'vis'; this.game = null; this.result = null; this.resultUntil = 0;
    this.vote = { open: false, endsAt: 0, nextAt: this.now() + this.voteEvery, votes: new Map() };
    this.pool = null; this.pingN = 0;
  }
  // ---- guests ----
  connected() { const a = []; for (const g of this.guests.values()) if (g.on) a.push(g); return a; }
  byId(id) { return this.guests.get(id) || null; }
  nameOf(id) { const g = this.guests.get(id); return g ? g.name : '?'; }
  get count() { return this.connected().length; }
  seatsOf(addr) { let n = 0; for (const o of this.guests.values()) if (o.addr === addr) n++; return n; }
  // name + optional rejoin token -> { g, resumed } or { err }  (a phone that comes back on a new address takes its seat along, within the new address's seat limit)
  join(name, token, now, addr = '') {
    const old = token ? this.tokens.get(token) : null;
    if (old && this.guests.has(old.id)) { if (addr && addr !== old.addr && this.seatsOf(addr) < this.seatsPerAddr) old.addr = addr; old.on = true; old.away = 0; this.rv++; if (this.game) this.game.join(old, now); return { g: old, resumed: true }; }
    if (token && this.banned.has(token)) return { err: 'kicked' };
    if (this.locked) return { err: 'locked' };
    if (this.guests.size >= this.maxGuests) return { err: 'full' };
    if (addr && this.seatsOf(addr) >= this.seatsPerAddr) return { err: 'busy' }; // one device cannot fill the room with ghosts (gone guests count until they expire)
    const seq = ++this.seq;
    const tk = crypto.randomBytes(16).toString('hex'); // (the rejoin key: real randomness, not the game dice)
    const g = { id: seq, seq, token: tk, name: name || 'GUEST ' + seq, glyph: (seq - 1) % P.GLYPHS.length, hue: Math.round(((seq - 1) * 137.508) % 360),
      addr, x: 0.5, y: 0.5, down: false, pt: 0, charge: 0, flickAt: 0, on: true, away: 0, rtt: 0, wins: 0 };
    this.guests.set(g.id, g); this.tokens.set(g.token, g); this.rv++;
    this.ev.push({ k: 'join', h: g.hue });
    if (this.game) this.game.join(g, now);
    return { g, resumed: false };
  }
  setOn(id, on, now) {
    const g = this.guests.get(id); if (!g || g.on === !!on) return;
    g.on = !!on; this.rv++;
    if (!on) { g.away = now; g.down = false; g.charge = 0; if (this.game) this.game.leave(g, now); }
  }
  remove(id) { const g = this.guests.get(id); if (!g) return; this.guests.delete(id); this.tokens.delete(g.token); this.vote.votes.delete(id); this.rv++; }
  kick(id) { // the guest, its key, and every other seat the same address holds
    const g = this.guests.get(id); if (!g) return false;
    for (const o of [...this.guests.values()]) if (o.id === id || (g.addr && o.addr === g.addr)) { this.banned.add(o.token); this.remove(o.id); }
    return true;
  }
  // ---- what phones say ----
  input(id, m, now) {
    const g = this.guests.get(id); if (!g || !g.on) return;
    if (m.t === 'p' && this.game && this.game.finger) this.game.finger(g, m, now); // (DRAW IT needs every pen stroke, not one sample a tick)
    switch (m.t) {
      case 'p':
        if (m.s === 2) { g.down = false; break; }
        g.x = m.x; g.y = m.y; g.down = true; g.pt = now; break;
      case 'f':
        if (now - g.flickAt < FLICK_GAP) break;
        g.flickAt = now; g.x = m.x; g.y = m.y;
        this.ev.push({ k: 'shock', id: g.id, x: m.x, y: m.y, dx: m.dx, dy: m.dy, p: Math.max(0.25, m.v), h: g.hue });
        break;
      case 'c':
        if (m.on) { if (!g.charge && this.ph === 'vis') g.charge = now; break; }
        if (g.charge) {
          const lvl = Math.min(1, (now - g.charge) / CHARGE_FULL); g.charge = 0;
          if (lvl >= 0.12 && this.ph === 'vis') {
            const p = this.pool || (this.pool = { sum: 0, n: 0, x: 0, y: 0, first: now, until: 0, h: g.hue });
            p.sum += lvl; p.n++; p.x += g.x; p.y += g.y; p.until = Math.min(now + DROP_WINDOW, p.first + DROP_MAX_WAIT);
          }
        }
        break;
      case 'v':
        if (this.vote.open) this.vote.votes.set(g.id, m.i);
        break;
      case 'tap': if (this.game) this.game.tap(g, m.i, now); break;
      default: break;
    }
  }
  pong(id, rtt) { const g = this.guests.get(id); if (g) g.rtt = Math.max(0, Math.min(2000, rtt)); }
  // ---- host ----
  setScene(i, now) { if (!(Number.isInteger(i) && i >= 0 && i < P.SCENES.length)) return false; this.scene = i; this.closeVote(now, false); this.ev.push({ k: 'scene', i }); return true; }
  setLocked(b) { this.locked = !!b; }
  voteNow(now) { if (this.ph === 'vis' && !this.vote.open) this.openVote(now); }
  startGame(kind, now) {
    if (!G.MAKE[kind]) return 'unknown game';
    if (this.ph !== 'vis') return 'a game is already on';
    if (this.count < G.MIN[kind]) return `${P.GAME_NAMES[kind]} NEEDS ${G.MIN[kind]}+ PHONES`;
    this.closeVote(now, false); this.pool = null;
    this.game = new G.MAKE[kind](this, now); this.ph = 'game'; this.result = null; return '';
  }
  stopGame(now) { this.game = null; this.result = null; this.ph = 'vis'; this.vote.nextAt = now + this.voteEvery / 2; }
  // ---- votes ----
  openVote(now) { this.vote.open = true; this.vote.endsAt = now + this.voteLen; this.vote.votes = new Map(); }
  tally() { const t = P.SCENES.map(() => 0); for (const v of this.vote.votes.values()) t[v]++; return t; }
  closeVote(now, apply = true) {
    if (!this.vote.open) return;
    const t = this.tally(), best = Math.max(...t);
    this.vote.open = false; this.vote.nextAt = now + this.voteEvery; this.vote.votes = new Map();
    if (!apply) return;
    let next;
    if (best === 0) next = (this.scene + 1) % P.SCENES.length; // nobody voted: on to the next one
    else { const tied = t.map((n, i) => (n === best ? i : -1)).filter((i) => i >= 0); next = tied[Math.floor(this.rand() * tied.length)]; }
    this.scene = next; this.ev.push({ k: 'scene', i: next });
  }
  // ---- the clock ----
  tick(now) {
    for (const g of this.guests.values()) {
      if (g.down && now - g.pt > PAINT_STALE) g.down = false;
      if (g.charge && now - g.charge > 6000) g.charge = now - 6000;
      if (!g.on && now - g.away > this.awayMs) this.remove(g.id);
    }
    if (this.pool && now >= this.pool.until && this.ph === 'vis') {
      const p = this.pool; this.pool = null;
      this.ev.push({ k: 'drop', p: Math.min(8, p.sum), n: p.n, x: p.x / p.n, y: p.y / p.n, h: p.h });
    } else if (this.pool && this.ph !== 'vis') this.pool = null;
    if (this.ph === 'vis') {
      if (this.vote.open && now >= this.vote.endsAt) this.closeVote(now);
      else if (!this.vote.open && this.autoVote && this.count > 0 && now >= this.vote.nextAt) this.openVote(now);
    } else if (this.ph === 'game' && this.game) {
      this.game.tick(now);
      for (const e of this.game.events()) this.ev.push({ k: 'judge', ...e });
      if (this.game.result) {
        this.result = this.game.result; this.ph = 'result'; this.resultUntil = now + this.resultMs;
        for (const id of this.result.winners) { const g = this.guests.get(id); if (g) g.wins++; }
        this.rv++;
      }
    } else if (this.ph === 'result' && now >= this.resultUntil) this.stopGame(now);
  }
  ping(now) { return ++this.pingN; }
  // ---- what goes out ----
  drain() { const e = this.ev; this.ev = []; return e; }
  roster() { return [...this.guests.values()].map((g) => [g.id, g.name, g.hue, g.glyph, g.wins, g.on ? 1 : 0]); }
  charging() { let n = 0, l = 0; const now = this.now(); for (const g of this.guests.values()) if (g.charge) { n++; l += Math.min(1, (now - g.charge) / CHARGE_FULL); } return { n, l: Math.round(l * 100) / 100 }; }
  // the big screen: one small object, 30 times a second
  frame(now) {
    const pts = []; for (const g of this.guests.values()) if (g.on) pts.push([g.id, g.x, g.y, g.down ? 1 : 0, g.charge ? Math.round(Math.min(1, (now - g.charge) / CHARGE_FULL) * 100) / 100 : 0]);
    return { ph: this.ph, sc: this.scene, n: pts.length, pts, ev: this.drain(), chg: this.charging(), game: this.game ? this.game.view(now) : null, res: this.result ? this.result : null, vote: this.voteView(now), lock: this.locked, rv: this.rv };
  }
  voteView(now) { return { open: this.vote.open, left: this.vote.open ? Math.max(0, this.vote.endsAt - now) : 0, next: this.vote.open ? 0 : Math.max(0, this.vote.nextAt - now), tally: this.vote.open ? this.tally() : null }; }
  // every phone: the shared state (the same text for all of them)
  phoneView(now) {
    return { t: 's', ph: this.ph, sc: this.scene, n: this.count, lock: this.locked, vote: this.voteView(now), game: this.game ? this.game.view(now) : null,
      res: this.result ? { title: this.result.title, lines: this.result.lines, unit: this.result.unit, w: this.result.winners } : null };
  }
  me(g) { return { t: 'me', id: g.id, wins: g.wins, g: this.game && this.ph === 'game' ? this.game.me(g) : null }; }
}

module.exports = { Room, CHARGE_FULL };
