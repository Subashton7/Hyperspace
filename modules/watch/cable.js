// WATCH module: TEST MODE, the same sealed connection (hsw.js) over the watch's USB cable (contract section 10). HyperCore
// (core/WatchCable.cs) owns the port and the packets; this file turns one session on it into something that looks like a
// socket, so hsw.js needs no second set of rules. Plain Node.
//
//   'B' the watch is on the cable (every second)    'O' a new session: sid, watch id, M1    'D' bytes of the session's stream
//   'C' closed    'A' how many bytes the watch has taken: at most 2048 are on their way, so a slow watch never loses any
// Nothing here is believed: a 'B' only says that some watch calls itself that. The keys decide, in hsw.js.
// The reasons in a 'C': "wait" = HYPERSPACE is there but can't take it right now (the watch tries again in a second and doesn't count it
// as a failure), "off" = TEST MODE is off, "unknown" = no key fits, "busy" = another login stands. Anything else = it broke off.
// "What happened" keeps the last 20 steps: a time, a word and how many times in a row. Never an id, a name or a key.
'use strict';
const { Duplex } = require('stream');

const WINDOW = 2048, PART = 500, SILENT_MS = 4000, MAX_IN = 64 * 1024;
const NOWS = new Set(['none', 'busy', 'fault', 'listen', 'open', 'silent', 'other', 'restarts']), STEPS = 20;
const B_RE = /^HSWCABLE 1 ([0-9a-f]{6}) ([\x21-\x7e]{1,16}) ([0-9a-f]{8}|-)$/;

// d = { port: { start(hello, { known, again }) -> { on, open, now }, stop(), send([[type, base64]]) -> { ok } } (promises), hello() -> 'HSWLAPTOP 1 ...',
//       on() = is TEST MODE on, ready() = can a login be taken now, known() = ids of the watches linked here, accept(sock, wid, M1) (hsw.js),
//       heard(wid, fw, paired), out(chip) = a watch was unplugged ('' = nothing was plugged in when we started), changed(), now, silentMs, quickMs }
function create(d) {
  const o = { now: Date.now, changed: () => {}, heard: () => {}, out: () => {}, silentMs: SILENT_MS, quickMs: 350, outMs: 4000, log: () => {}, ready: () => true, known: () => [], ...d };
  let here = null;                   // { wid, fw, paired, chip, at }: the watch that said 'B' last (chip = HyperCore's mark for the chip itself, '' = can't tell)
  let first = true, bare = null;     // nothing heard yet about what is plugged in; a timer: nothing plugged in, for how long already
  let cur = null, left = '';         // the running session; why HyperCore leaves the device alone
  let later = 0;                     // an older HyperCore doesn't know this yet: ask once a minute, not every 2 s
  let running = false, asked = false, line = [], busy = false, sending = null;
  let helper = 'start', now = '';    // HyperCore: 'start' (not there yet) | 'up' | 'old' (doesn't know this); what it says about the cable
  let why = '', fails = 0;           // why the last login didn't work, how many in a row
  let since = o.now(), lineWas = ''; // since when the page's line says what it says
  let quick = null, quickTill = 0, doubt = null;
  const steps = [];
  function note(w) {
    const l = steps.at(-1);
    if (l && l.w === 'try' && w !== 'try') steps.pop();
    const p = steps.at(-1);
    if (p && p.w === w) { p.n++; p.at = o.now(); } else { steps.push({ at: o.now(), w, n: 1 }); if (steps.length > STEPS) steps.shift(); }
  }
  // every change of the road goes through here, so "since" is always right
  function moved() { const k = [helper, now, here ? here.wid : '', why, cur && cur.joined].join(); if (k !== lineWas) { lineWas = k; since = o.now(); } o.changed(); }
  function setHelper(h) { if (h === helper) return; helper = h; if (h !== 'up') { now = ''; clearTimeout(bare); bare = null; } note(h === 'up' ? 'helper' : h === 'old' ? 'old' : 'start'); moved(); }
  const out = (chip) => { try { o.out(chip); } catch {} };
  // Nothing plugged in: at the very start that is enough (whatever was there before HYPERSPACE closed has been unplugged since), later on it
  // has to stay so for a few seconds. A watch that starts again, or a laptop that wakes up, is gone for a moment too.
  function setNow(w) {
    if (!NOWS.has(w)) return;
    if (w !== 'none') { clearTimeout(bare); bare = null; } else if (first) out(''); else if (!bare) { bare = setTimeout(() => { bare = null; if (now === 'none') out(''); }, o.outMs); bare.unref?.(); }
    first = false; if (w === now) return; now = w; if (w !== 'silent' && w !== 'other' && w !== 'restarts') left = ''; if (w !== 'open') note(w); moved(); }

  // One call at a time: HyperCore handles calls on several threads, two at once could overtake each other.
  function push(type, buf) { line.push([type, buf.toString('base64')]); if (!busy) sending = pump(); }
  async function pump() {
    busy = true;
    while (line.length) {
      const l = line.splice(0, 16), of = cur;
      const r = await Promise.resolve().then(() => o.port.send(l)).catch(() => null);
      if (!r || r.ok !== true) { line = []; if (cur && cur === of) { cur.why = 'wait'; cur.destroy(); } } // bytes were lost: this session can't go on (the 'C' still tries)
    }
    busy = false;
  }

  class Sock extends Duplex {
    constructor(sid, wid) {
      super({ autoDestroy: false, emitClose: false, allowHalfOpen: true, writableHighWaterMark: 256 * 1024, readableHighWaterMark: MAX_IN });
      this.sid = sid; this.wid = wid; this.sent = 0; this.taken = 0; this.wait = null; this.told = false; this.joined = false;
    }
    setNoDelay() { return this; }
    setTimeout() { return this; }
    _read() {}
    // (done() only when all of it is on its way: writableLength is then what the watch has not made room for yet, as on a real socket)
    _write(b, enc, done) { this.wait = { b, done }; this.flow(); }
    flow() {
      const w = this.wait; if (!w || this.destroyed) return;
      while (w.b.length) {
        const room = WINDOW - (this.sent - this.taken); if (room <= 0) return;
        const p = w.b.subarray(0, Math.min(PART, room)); w.b = w.b.subarray(p.length); this.sent += p.length;
        push('D', Buffer.concat([Buffer.from([this.sid]), p]));
      }
      this.wait = null; w.done();
    }
    took(n) { if (n > this.taken && n <= this.sent) { this.taken = n; this.flow(); } }
    bye(why) { if (this.told) return; this.told = true; told = { sid: this.sid, at: o.now() }; push('C', Buffer.concat([Buffer.from([this.sid]), Buffer.from(String(why).replace(/[^\x20-\x7e]/g, '').slice(0, 40), 'latin1')])); }
    _final(done) { this.bye('done'); done(); }
    _destroy(e, done) { if (cur === this) { this.bye(this.why || 'closed'); cur = null; ended(this); } this.wait = null; done(null); setImmediate(() => this.emit('close')); }
  }
  // the other side is gone (or never heard us): no 'C' back
  function drop(s) { s.told = true; s.destroy(); }
  function ended(s) {
    const w = s.why === 'unknown' ? 'key' : s.why === 'busy' ? 'taken' : s.why === 'wait' ? 'wait' : s.why === 'off' ? 'off' : 'broke';
    if (s.replaced) { moved(); return; } // (the next one is there already)
    if (!s.joined && w !== 'off') { why = w; fails++; }
    note(w); moved();
  }
  const refuse = (sid, w) => push('C', Buffer.concat([Buffer.from([sid]), Buffer.from(w)]));

  // The watch is still in a session nobody here knows (HYPERSPACE started again, too quickly for it to notice): it is told so and logs in anew
  // at once, instead of waiting for an answer to its ping. Once a second for the same one: what was on its way needs no more words
  let told = { sid: -1, at: 0 };
  function lostOne(b, why) { if (b.length < 1 || (told.sid === b[0] && o.now() - told.at < 1000)) return; told = { sid: b[0], at: o.now() }; refuse(b[0], why); }
  function packet(type, b, mark) {
    if (b.length > 512) return;
    if (!o.on()) { if (type === 'O' && b.length === 81) refuse(b[0], 'off'); else if (type === 'D' || type === 'A') lostOne(b, 'off'); return; }
    if (type === 'B') {
      const m = B_RE.exec(b.toString('latin1')); if (!m) return;
      const was = here, chip = typeof mark === 'string' && /^[0-9a-f]{16}$/.test(mark) ? mark : '';
      if (was && (was.wid !== m[1] || was.chip !== chip) && cur) drop(cur); // another watch on the same cable
      here = { wid: m[1], fw: m[2], paired: m[3] === '-' ? '' : m[3], chip, at: o.now() }; left = ''; first = false; clearTimeout(bare); bare = null;
      try { o.heard(here.wid, here.fw, here.paired); } catch {}
      if (!was || was.wid !== here.wid) { why = ''; fails = 0; note('found'); }
      if (!was || was.wid !== here.wid || was.fw !== here.fw || was.paired !== here.paired) moved();
      return;
    }
    if (type === 'O') {
      if (b.length !== 81) return;
      const wid = b.toString('latin1', 1, 7);
      if (cur) { cur.replaced = true; drop(cur); }
      if (!here || !o.ready()) { note('wait'); return refuse(b[0], 'wait'); } // (we missed its 'B', or HYPERSPACE is still starting)
      const s = new Sock(b[0], wid); s.on('error', () => {}); cur = s; note('try');
      if (wid !== here.wid) { s.why = 'wrong id'; return s.destroy(); }
      here.at = o.now();
      try { o.accept(s, wid, Buffer.from(b.subarray(7))); } catch { s.why = 'wait'; s.destroy(); }
      return moved();
    }
    if (!cur || b.length < 1 || b[0] !== cur.sid) { if (type === 'D' || type === 'A') lostOne(b, o.ready() ? 'broke' : 'wait'); return; } // not the running session
    if (here) here.at = o.now(); // (whatever it says: it is there)
    if (type === 'D') { if (cur.readableLength + b.length > MAX_IN) return cur.destroy(); cur.push(Buffer.from(b.subarray(1))); }
    else if (type === 'A' && b.length === 5) cur.took(b.readUInt32LE(1));
    else if (type === 'C') drop(cur);
  }
  function gone() { const was = here || cur; here = null; line = []; if (cur) drop(cur); if (was) moved(); }
  // Nothing heard for too long. That can be us: when HYPERSPACE itself stood still for some seconds, the watch's messages are waiting
  // unread and this timer comes first. So it only counts after a few short turns in a row that came on time: by then what was waiting is
  // in. (Never on time, a laptop that is far too busy: after five times as long it counts anyway.) The watch is told, because it may
  // still think it is connected.
  const TURN = 50, TURNS = 5, tooLong = () => !!here && o.now() - here.at > o.silentMs;
  function silent() {
    if (doubt || !tooLong()) return;
    const from = o.now(); let good = 0;
    const turn = () => { const t = o.now(); doubt = setTimeout(() => {
      doubt = null; if (!tooLong()) return;
      good = o.now() - t < 3 * TURN ? good + 1 : 0;
      if (good < TURNS && o.now() - from < 5 * o.silentMs) return turn();
      here = null; note('quiet'); if (cur) { cur.why = 'wait'; cur.told = cur.told || !running; cur.destroy(); } moved();
    }, TURN); doubt.unref?.(); };
    turn();
  }
  // HyperCore isn't there yet: asked again soon, for the first two minutes. That is what makes the watch connect right after the start.
  function soon() {
    if (quick || !o.on() || o.now() > quickTill) return;
    quick = setTimeout(() => { quick = null; ask(); }, o.quickMs); quick.unref?.();
  }
  function ask(again = false) {
    if (!o.on() || (asked && !again) || (!again && o.now() < later)) return Promise.resolve(false);
    asked = true;
    return Promise.resolve().then(() => o.port.start(o.hello(), { known: o.known(), ...(again ? { again: true } : {}) })).then((r) => {
      running = !!(r && r.on); setHelper('up'); if (r && typeof r.now === 'string') setNow(r.now); return running;
    }, (e) => {
      // only a late answer: that is no proof that the helper is gone (HYPERSPACE may have stood still), and a watch that is really gone is noticed by its silence
      if (running && /timed out/i.test(String(e && e.message))) return true;
      running = false; gone();
      if (/unknown/i.test(String(e && e.message))) { later = o.now() + 60e3; setHelper('old'); }
      else { if (helper !== 'start' || !quickTill) quickTill = o.now() + 120e3; if (!steps.length) { note('start'); moved(); } setHelper('start'); soon(); }
      return false;
    }).then((ok) => { asked = false; if (!o.on() && running) off('off'); return ok; });
  }
  // TEST MODE off, or the app closes ("wait": the other HYPERSPACE takes over): the watch hears why, then the port is let go
  async function off(reason = 'off') {
    const was = running; running = false; left = ''; now = ''; clearTimeout(quick); quick = null; quickTill = 0;
    if (cur) { cur.why = cur.why || reason; cur.destroy(); } // (what is still in line goes out first, the 'C' is the last of it)
    here = null; why = ''; fails = 0; first = true; clearTimeout(bare); bare = null; moved(); // (what is plugged in: from here on nobody knows)
    if (!was) return;
    if (busy) await Promise.race([sending, new Promise((r) => { const t = setTimeout(r, 1000); t.unref?.(); })]);
    line = [];
    if (running) return; // (switched on again meanwhile)
    try { await o.port.stop(); } catch { running = true; }
  }

  return {
    // what HyperCore says ("hsw.cable" events)
    event(e) {
      if (!e || typeof e !== 'object') return;
      if (Array.isArray(e.p) && /^[BODCA]$/.test(e.p[0]) && typeof e.p[1] === 'string') return packet(e.p[0], Buffer.from(e.p[1], 'base64'), e.chip);
      if (e.st === 'closed') gone();
      if (e.st === 'out') { first = false; out(typeof e.chip === 'string' ? e.chip : ''); }
      if (e.st === 'now') { setHelper('up'); setNow(e.why); }
      if (e.st === 'left' && left !== e.why) { left = e.why === 'restarts' ? 'restarts' : 'silent'; moved(); }
    },
    // every few seconds, for as long as the app runs: HyperCore may start late or start again, and "start" said twice does nothing
    tick() {
      silent();
      if (o.on()) ask(); else if (running && !asked) off('off');
    },
    off,
    // LOOK AGAIN on the WATCH page: also what was left alone is listened to once more
    look() { later = 0; why = ''; fails = 0; left = ''; note('look'); moved(); return ask(true); },
    // hsw.js let it in (link.js sees that): the login worked
    joined() { if (!cur || cur.joined) return; cur.joined = true; why = ''; fails = 0; note('in'); moved(); },
    note(w) { note(w); moved(); },
    here: () => here,
    state: () => ({ on: !!o.on(), id: here ? here.wid : '', fw: here ? here.fw : '', session: !!cur, left, helper, now, why, fails, since, steps: steps.map((x) => ({ ...x })) }),
  };
}
module.exports = { create, WINDOW, PART };
