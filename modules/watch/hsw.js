// WATCH module: the laptop side of hsw/1, the sealed live connection of HYPERSPACE Watch (C:/dev/hyperspace-watch,
// contract/CONTRACT.md is the authority; ref.js there is where the crypto below comes from). Plain Node, no Electron.
//
//   GET /hsw1 on the watch's own http port -> 3 handshake messages -> one AES-256-GCM sealed JSON message per frame.
//   Two keys: K (made when the watch was linked; it once crossed the Wi-Fi in the clear) only opens the door to making
//   K2 (SECURE LINK, 6 digits on both screens). Without K2 there is nothing here but hi, ping, pong and pair1..4.
//
// What is believed, and what is not:
//   - Not one byte goes back before M1 proves the key. Nobody is "here" before M3. The laptop's hi waits for the watch's.
//   - A bad mac just closes the connection. It never counts towards the v2.2 lockout and the lockout never applies here
//     (somebody borrowing the watch's address could lock the real one out); what a stranger can cost is capped below.
//   - Once a watch has proved its K2, K is refused here for that watch until it is forgotten.
//   - TEST MODE (cable.js): the same over the watch's USB cable. There, and only there, a watch without a link may say hello with
//     a key of 32 zero bytes: while LINK was just pressed on the laptop (arm: one attempt, 90 s, 6 digits), or when link.js says the
//     watch on the cable is one that is linked by itself (auto, contract section 12: no press, no digits). Such a session is good for
//     making a link (hi, ping, pair1..4) and for nothing else.
//   - What a session may do is asked again for every message: allowed(s).
// link.js makes this and hands in everything it needs (`d`); keys never leave through a log, an event or state().
'use strict';
const crypto = require('crypto');
const net = require('net');
const { fold, oops, why } = require('./pages.js');
const Ask = require('./ask.js');

// ---------- the crypto (the same as contract/ref.js; test-hsw.js holds both to vectors.txt) ----------
const C = (() => {
  const mac16 = (k, ...m) => { const h = crypto.createHmac('sha256', k); for (const x of m) h.update(x); return h.digest().subarray(0, 16); };
  const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
  const hkdf = (ikm, salt, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n));
  const sha = (...m) => crypto.createHash('sha256').update(Buffer.concat(m)).digest();
  const PRIV = Buffer.from('302e020100300506032b656e04220420', 'hex'), PUB = Buffer.from('302a300506032b656e032100', 'hex'); // X25519 with raw 32-byte keys
  const priv = (raw) => crypto.createPrivateKey({ key: Buffer.concat([PRIV, raw]), format: 'der', type: 'pkcs8' });
  const pubOf = (raw) => crypto.createPublicKey(priv(raw)).export({ format: 'der', type: 'spki' }).subarray(12);
  const dh = (mine, theirs) => {
    const s = crypto.diffieHellman({ privateKey: priv(mine), publicKey: crypto.createPublicKey({ key: Buffer.concat([PUB, theirs]), format: 'der', type: 'spki' }) });
    if (s.every((b) => b === 0)) throw new Error('bad key');
    return s;
  };
  const pair = () => { const p = crypto.randomBytes(32); return { priv: p, pub: pubOf(p) }; };
  // handshake
  const m1 = (K, wid, eph, nW) => { const b = Buffer.concat([Buffer.from('HW\x01\x00' + wid, 'latin1'), eph, nW]); return Buffer.concat([b, mac16(K, 'hsw1 m1', b)]); };
  const m1ok = (K, M) => M.length === 74 && M.toString('latin1', 0, 4) === 'HW\x01\x00' && same(M.subarray(58), mac16(K, 'hsw1 m1', M.subarray(0, 58)));
  const m2 = (K, M1, eph, nL) => { const b = Buffer.concat([eph, nL]); return Buffer.concat([b, mac16(K, 'hsw1 m2', M1, b)]); };
  const m2ok = (K, M1, M2) => M2.length === 64 && same(M2.subarray(48), mac16(K, 'hsw1 m2', M1, M2.subarray(0, 48)));
  const m3 = (K, M1, M2) => mac16(K, 'hsw1 m3', M1, M2);
  const keys = (K, shared, M1, M2) => { const o = hkdf(Buffer.concat([shared, K]), sha(M1, M2), 'hsw1 keys', 64); return { WL: o.subarray(0, 32), LW: o.subarray(32) }; };
  // sealed frames: seal() = the whole frame with its length; open() takes what comes after the length, null = refused
  const ctr = (n) => { const b = Buffer.alloc(12); b.writeBigUInt64LE(BigInt(n), 4); return b; };
  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const frame = (b) => Buffer.concat([u16(b.length), b]);
  function seal(key, n, plain) {
    const p = Buffer.from(plain), len = u16(p.length + 16), c = crypto.createCipheriv('aes-256-gcm', key, ctr(n)); c.setAAD(len);
    return Buffer.concat([len, c.update(p), c.final(), c.getAuthTag()]);
  }
  function open(key, n, b) {
    if (b.length < 17) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', key, ctr(n), { authTagLength: 16 }); d.setAAD(u16(b.length)); d.setAuthTag(b.subarray(b.length - 16));
    try { return Buffer.concat([d.update(b.subarray(0, b.length - 16)), d.final()]); } catch { return null; }
  }
  // the watch's own key (section 2a) and the 6 digits both screens show for it
  const k2 = (K, shared, c, ephW2, ephL2) => hkdf(Buffer.concat([shared, K]), sha(c, ephW2, ephL2), 'hsw1 k2', 32);
  const code = (K2) => String(hkdf(K2, '', 'hsw1 code', 4).readUInt32BE(0) % 1000000).padStart(6, '0');
  return { mac16, same, hkdf, sha, pubOf, dh, pair, m1, m1ok, m2, m2ok, m3, keys, seal, open, frame, k2, code };
})();

const WID_RE = /^[0-9a-f]{6}$/, HEX32 = /^[0-9a-f]{64}$/;
const MAX_FRAME = 16400, MAX_PLAIN = 16384, MAX_HEAD = 1024;
const K0 = '0'.repeat(64);    // "no key yet", on the cable only
const NUMBERS_ON = new Set(['home', 'laptop', 'music', 'ops']); // ... and where the laptop's numbers can be seen at all: while one of these is open with the screen on, HYPERSPACE keeps them fresh
const LIVE_ON = new Set(['home', 'laptop', 'music']); // what the watch is showing while it wants the live numbers ("home" = its clock face)
const NO_CONTROL = 'Switch on LET MY WATCH CONTROL THIS LAPTOP on the WATCH page.';
const LOCKED = 'Windows is locked. Unlock the laptop first.';
// what changed on the laptop -> the pages that show it, and the part of the watch face
const SHOWS = { todo: [['todo', 'tasks'], 'todo'], cal: [['cal', 'event'], 'cal'], notes: [['notes', 'note'], ''], grocery: [['grocery'], ''], fans: [['fans'], ''] };
const OFF_HINT = 'Switch on LET MY WATCH READ MY PAGES on the WATCH page of HYPERSPACE.';

// The time difference now and its next change, for the watch's own clock. offsetAt(ms) = minutes from UTC at that moment.
const localOffset = (ms) => -new Date(ms).getTimezoneOffset();
function zone(ms, offsetAt = localOffset) {
  const off = offsetAt(ms), H = 36e5;
  for (let a = ms, d = 0; d < 366; d++, a += 24 * H) {
    if (offsetAt(a + 24 * H) === off) continue;
    let lo = a, hi = a + 24 * H; // still the old one at lo, changed at hi
    while (hi - lo > 1000) { const mid = Math.floor((lo + hi) / 2); if (offsetAt(mid) === off) lo = mid; else hi = mid; }
    return { off, dst: { at: Math.round(hi / 1000 / 60) * 60, off: offsetAt(hi) } };
  }
  return { off };
}

// d = { keys(wid) -> { k, k2, pending, air } (hex or ''; air false = only good on the cable) or null, proved(wid), keep(wid, k2Hex, fresh, info, auto),
//       locked() = Windows is locked, or can't say (nobody handed this in: counts as locked),
//       auto(wid, proved) -> 'yes' | 'wait' (not while Windows is locked) | 'no', plugged(wid) = it is in on the cable with its own key, addrOk(ip), trusted(ip), host, app(),
//       pages, pagesOn(), testOn() = TEST MODE, controlOn() = LET MY WATCH CONTROL THIS LAPTOP, mouse (src/watch-mouse.js) or null, power (src/laptop-power.js) or null, asks (ctx.shared.claudeAsks: answering Claude) or null, hasFans(), lid(), numbers(), media(a, v), sys(a, wid), changed(), seen(wid, info), now, log, and the limits below }
function create(d) {
  const o = { now: Date.now, log: () => {}, host: 'laptop', app: () => '', changed: () => {}, seen: () => {}, addrOk: () => true, trusted: () => false, pagesOn: () => false, testOn: () => false, controlOn: () => false, mouseOn: () => true, locked: () => true, auto: () => 'no', plugged: () => {}, mouse: null, power: null, asks: null, looks: () => {}, hasFans: () => false, lid: () => '', soonMs: 80, numbers: () => ({}), offsetAt: localOffset,
    waiting: 4, perAddress: 2, watches: 4, handshakeMs: 5000, autoMs: 10e3, idleSlotMs: 1000, warmAfter: 4000, staleMs: 250, calm: () => true, silenceMs: 150e3, pingAwake: 20e3, pingAsleep: 60e3, pingSlack: 5e3, gotMs: 3000, gotAgainMs: 15e3, mailFor: 10 * 60e3, mailMax: 20, maxQueue: 64 * 1024, secureMs: 90e3, tick: 1000, liveEvery: 2000, lookEvery: 10e3, ...d };
  const all = new Set();      // every connection: handshakes and watches
  const up = new Map();       // wid -> its connection, once M3 was good
  let timer = null, lookAt = 0, lookNo = 0, playAt = 0, playWas = '', glanceWas = '', looking = false, warming = false, ask = null, armed = null;

  const mail = new Map();     // wid -> alerts the watch has not confirmed yet (see "alerts and their receipts")
  const late = new Map();     // wid -> ids of messages from the laptop's page confirmed after it said "no answer yet"
  const lost = new Map();     // wid -> { n, x }: given up, for the page
  let sessions = 0; const counting = new Set(); // wid: this watch was told that something counts down
  function close(s, why) {
    if (s.gone) return;
    if (s.cable && why) s.sock.why = why;
    s.gone = true; s.ask = null; if (o.power) o.power.gone(s.own); if (s.hand && o.mouse) o.mouse.close(s.hand, 'the watch left'); clearTimeout(s.timer); all.delete(s);
    if (ask && ask.s === s) endAsk('gone'); // a SECURE LINK lives and ends with the connection it was started on, also when a newer login took over
    if (up.get(s.wid) === s) { up.delete(s.wid); if (s.hi && s.kind !== 'k0') o.seen(s.wid, s.info); o.changed(); look(); }
    mailClosed(s);
    try { s.sock.destroy(); } catch {}
    if (!up.size && !mail.size && timer) { clearInterval(timer); timer = null; }
  }

  // ---------- coming in ----------
  // An 'upgrade' never passes link.js's onRequest, so every rule for the address and the request is checked again here.
  function upgrade(req, sock, head) {
    sock.on('error', () => {}); // (the http server let go of this socket)
    const ip = String(sock.remoteAddress || '').replace(/^::ffff:/, ''), m = /^\/hsw1\?id=([0-9a-f]{6})$/.exec(req.url || ''), raw = req.rawHeaders || [];
    const hm = /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?$/.exec(String(req.headers.host || ''));
    const mayAir = (k) => !!k && !!k.k && k.air !== false; // (a key that was made by itself over the cable is not good for Wi-Fi: not one byte back)
    const long = raw.reduce((n, x) => n + x.length + 2, req.url.length + 16) > MAX_HEAD;
    const wid = m ? m[1] : '';
    if (req.method !== 'GET' || !wid || !hm || !net.isIPv4(hm[1]) || long || String(req.headers.upgrade).toLowerCase() !== 'hsw1' || !o.addrOk(ip) || !mayAir(o.keys(wid))) return sock.destroy();
    // At most 4 connections that have not logged in yet, 2 per address. The watch sends M1 together with its request, so when
    // all places are taken the oldest one without a valid M1 makes room at once; if all have one (somebody playing back
    // old ones) the oldest that has been hanging for a second does. Strangers can't keep the real watch out.
    const room = (max, mine) => {
      const l = [...all].filter((s) => s.state !== 'up' && !s.cable && (!mine || s.ip === ip));
      if (l.length < max) return true;
      const old = l.find((s) => s.state === 'm1') || (o.now() - l[0].at >= o.idleSlotMs ? l[0] : null);
      if (!old) return false;
      close(old); return true;
    };
    if (!room(o.perAddress, true) || !room(o.waiting, false)) return sock.destroy();
    begin(sock, ip, wid, head);
  }
  // A session on the cable (cable.js): M1 is there already, and no HTTP lines. It takes no place from the ones on Wi-Fi.
  function cable(sock, wid, M1) { if (!o.testOn() || !WID_RE.test(wid)) return sock.destroy(); for (const s of [...all]) if (s.cable) close(s); begin(sock, 'cable', wid, C.frame(M1), true); }
  function begin(sock, ip, wid, head, cable = false) {
    const s = { sock, ip, wid, cable, own: `watch:${++sessions}`, hand: null, state: 'm1', at: o.now(), rx: o.now(), buf: Buffer.alloc(0), nIn: 0, nOut: 0, sub: null, scr: 1, held: [], rids: new Map(), ridTop: -1, chain: Promise.resolve(), busy: 0, info: {}, liveAt: 0, warm: [], warmFrom: 0 };
    all.add(s);
    // (link.js's own 5-second cap on the socket stays until M3; this one also covers the watch's first hi)
    s.timer = setTimeout(() => close(s), o.handshakeMs); s.timer.unref?.();
    sock.setNoDelay(true); sock.setTimeout(0);
    sock.on('close', () => close(s)); sock.on('end', () => close(s));
    sock.on('data', (b) => { try { if (s.cable && !o.testOn()) return close(s); feed(s, b); } catch { close(s); } });
    if (head && head.length) { try { feed(s, head); } catch { close(s); } }
  }
  function feed(s, b) {
    s.buf = s.buf.length ? Buffer.concat([s.buf, b]) : b;
    while (!s.gone && s.buf.length >= 2) {
      const n = s.buf.readUInt16LE(0), want = s.state === 'm1' ? 74 : s.state === 'm3' ? 16 : 0;
      if (want ? n !== want : n < 1 || n > MAX_FRAME) return close(s);
      if (s.buf.length < n + 2) return;
      const f = s.buf.subarray(2, n + 2); s.buf = s.buf.subarray(n + 2);
      if (s.state === 'm1') hello(s, Buffer.from(f)); else if (s.state === 'm3') login(s, f); else sealed(s, f);
    }
  }
  function hello(s, M1) {
    const k = o.keys(s.wid) || (s.cable ? {} : null);
    if (!k || M1.toString('latin1', 4, 10) !== s.wid) return close(s);
    // K2 first. K is only tried while no K2 has been proved (a K2 still "pending" may have been lost on the watch's side)
    const tries = k.k2 ? [['k2', k.k2]] : [['pending', k.pending], ['k', k.k]];
    const by = s.cable ? (armedFor(s.wid) ? 'yes' : o.auto(s.wid, false)) : 'no';
    if (by !== 'no') tries.push(['k0', K0]);
    const hit = tries.find(([, hex]) => hex && C.m1ok(Buffer.from(hex, 'hex'), M1));
    if (!hit) return close(s, 'unknown');
    if (hit[0] === 'k0' && by === 'wait') return close(s, 'wait'); // (it goes on when Windows is unlocked)
    s.kind = hit[0]; s.hex = hit[1]; s.K = Buffer.from(hit[1], 'hex');
    const e = C.pair(), M2 = C.m2(s.K, M1, e.pub, crypto.randomBytes(16));
    s.keys = C.keys(s.K, C.dh(e.priv, M1.subarray(10, 42)), M1, M2); s.want = C.m3(s.K, M1, M2);
    s.state = 'm3';
    s.sock.write(s.cable ? C.frame(M2) : Buffer.concat([Buffer.from('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: hsw1\r\n\r\n'), C.frame(M2)]));
  }
  function login(s, M3) {
    const k = o.keys(s.wid);
    const zero = s.kind === 'k0' && s.cable;
    if (zero && !armedFor(s.wid) && o.auto(s.wid, false) !== 'yes') return close(s, 'unknown'); // (cancelled meanwhile)
    if (!s.cable && k && k.air === false) return close(s);
    if (!C.same(M3, s.want) || (!zero && (!k || k[s.kind] !== s.hex || (s.kind !== 'k2' && k.k2)))) return close(s); // (forgotten, or K2 proved, in between)
    const old = up.get(s.wid);
    if (!old && !s.cable && [...up.values()].filter((x) => !x.cable).length >= o.watches) return close(s);
    if (zero && old && old.sec && !quiet(old)) return close(s, 'busy'); // the real one is here with its own key: somebody without any never pushes it out
    s.state = 'up'; s.sec = s.kind === 'k2' || s.kind === 'pending'; s.want = s.K2 = null; s.rx = o.now();
    clearTimeout(s.sock.hsCap); // link.js's cap: lifted only here
    up.set(s.wid, s);
    if (old) close(old);  // a newer finished handshake takes over; never an unfinished one
    if (s.kind === 'pending') o.proved(s.wid); // from now on K is refused for this watch
    if (s.cable && s.sec) o.plugged(s.wid);
    if (!timer) { timer = setInterval(tick, o.tick); timer.unref?.(); lookAt = 0; }
  }

  // ---------- messages ----------
  function send(s, msg) {
    if (s.gone || s.state !== 'up') return false;
    if (!s.greeted && msg.t !== 'hi') { if (s.held.length < 20) s.held.push(msg); return true; } // the laptop's hi goes first
    const text = JSON.stringify(Ask.RAW.has(msg.t) ? msg : fold(msg)), n = Buffer.byteLength(text); // (ask.js has done its texts itself: there nothing may be folded away)
    if (n > MAX_PLAIN) { o.log(`a "${msg.t}" message for the watch was too long and stayed here`); return false; }
    if (s.sock.writableLength + n > o.maxQueue) { close(s); return false; } // a watch that doesn't read: start over rather than pile up
    s.sock.write(C.seal(s.keys.LW, s.nOut++, text));
    return true;
  }
  function sealed(s, f) {
    const p = C.open(s.keys.WL, s.nIn++, f);
    if (!p) return close(s); // changed, repeated, missing or out of order
    let m; try { m = JSON.parse(p.toString('utf8')); } catch { return close(s); }
    if (!m || typeof m !== 'object' || Array.isArray(m) || (!s.hi && m.t !== 'hi')) return close(s);
    s.rx = o.now();
    if (s.over) { s.over = false; counting.delete(s.wid); } // (still here after "it is over": it knows. One that had walked away is told again when it is back)
    if (m.t === 'hi') { if (s.hi) return; if (m.v !== 1) return close(s); clearTimeout(s.timer); s.hi = true; s.got = m.got === 1; s.auto = m.auto === 1; about(s, m); if (s.kind !== 'k0') o.seen(s.wid, s.info); o.changed(); return greet(s).catch(() => {}); }
    if (m.t === 'ping') return send(s, { t: 'pong', utc: Math.floor(o.now() / 1000) });
    if (m.t === 'pair2' || m.t === 'pair4') return pairMsg(s, m);
    if (!s.sec) return; // no key of its own yet: nothing else is heard or answered
    if (m.t === 'got') return got(s, m.id);
    if (m.t === 'st') { const was = s.scr; about(s, m); if (s.scr && !was) { s.liveAt = 0; if (s.sub) s.sub.at = 0; tick(); } look(); return o.changed(); }
    if (m.t === 'sub') return subscribe(s, m);
    if (m.t === 'act') return act(s, m);
    if (m.t === 'ms') return hand(s, m);
  }
  const int = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : null);
  function about(s, m) {
    const i = s.info;
    if ('bat' in m) i.battery = int(m.bat, -1, 100);
    if ('chg' in m) i.charging = !!m.chg;
    if ('rssi' in m) i.rssi = int(m.rssi, -127, 0);
    if ('scr' in m) s.scr = m.scr ? 1 : 0;
    if ('up' in m) i.uptime = int(m.up, 0, 4e9);
    if (typeof m.fw === 'string') i.fw = m.fw.replace(/[^\x21-\x7e]/g, '').slice(0, 12);
    if (typeof m.name === 'string' && /^[\x21-\x7e]{1,24}$/.test(m.name)) i.name = m.name;
  }
  // looks(true / false): somebody's watch shows the laptop's numbers right now
  let looked = false;
  function look() { const on = [...up.values()].some((s) => s.sec && !mute(s) && s.greeted && !s.gone && s.scr && !quiet(s) && s.sub && NUMBERS_ON.has(s.sub.id) && (s.sub.id !== 'ops' || pagesFor(s))); if (on !== looked) { looked = on; o.looks(on); } }
  // ---------- what a session may do (section 10) ----------
  // On the cable with TEST MODE on and Windows not locked: everything, and the place counts as home (wire). On Wi-Fi: each its own switch.
  // Locked, being plugged in is no permission: a key made with digits then has what the same watch would have on Wi-Fi, one that made
  // itself has nothing (mute: hi, ping, and STOP for a countdown). Asked again at every message; rights() tells the watch when it changes.
  const lockedNow = () => { try { return !!o.locked(); } catch { return true; } };
  const wire = (s) => !!s.cable && !!o.testOn() && !lockedNow();
  const byRules = (s) => !s.cable || (!!o.testOn() && (o.keys(s.wid) || { air: false }).air !== false);
  const mute = (s) => s.sec && !wire(s) && !byRules(s);
  const pagesFor = (s) => s.sec && (wire(s) || (byRules(s) && o.pagesOn()));
  const mayControl = (s) => s.sec && !s.closing && (wire(s) || (byRules(s) && o.controlOn()));
  const home = (s) => !!(wire(s) || (byRules(s) && o.trusted(s.ip)));
  const lockWords = (s, else_) => (s.cable && lockedNow() ? LOCKED : else_);
  // what does something to the laptop itself (ONE-TAP buttons open programs, or put it to sleep) needs more than reading pages
  const shut = (s, id) => (id === 'fans' && !canOf(s).fans) || (id === 'buttons' && !mayControl(s));
  // restart and power off: like the rest, plugged in is enough (section 12). The hold, the second yes, the countdown and STOP stay
  const mayPower = (s) => !!o.power && mayControl(s);
  const canOf = (s) => { const c = mayControl(s) ? 1 : 0; return { test: s.cable ? 1 : 0, mouse: c && o.mouse && o.mouseOn(wire(s)) ? 1 : 0, fans: c && pagesFor(s) && o.hasFans() ? 1 : 0, ...(o.power ? { power: mayPower(s) ? 1 : 0 } : {}), ...(o.asks ? { claude: mayClaude(s) ? 1 : 0 } : {}), ...(s.cable && lockedNow() ? { lock: 1 } : {}) }; };

  // answering Claude: its own switch and a key that somebody compared by its 6 digits, on the cable too. Plugged in or linked is never enough,
  // nor is a key that made itself over the cable (air: false): else anything that looks like a watch could be plugged in and allow commands. Rules: ask.js
  // Windows being locked doesn't matter here: it is a switch of its own, the same on Wi-Fi and on the cable.
  const compared = (s) => { const k = o.keys(s.wid); return !!k && k.air !== false; };
  const mayClaude = (s) => !!o.asks && s.sec && !s.gone && !s.closing && o.asks.on() === true && compared(s) && byRules(s);
  const asking = o.asks ? Ask.create({ asks: o.asks, may: mayClaude, ready: (s) => !!(s.can && s.can.claude), send, late: (s, a) => { if (pagesFor(s)) deliver(s, a); }, each: (fn) => eachSec(fn), now: o.now }) : null;

  // Windows was locked or unlocked while this watch is on the cable. Nothing is hung up and nothing is an error: it hears a new hi, a power
  // question goes, the mouse lets go (and goes on by the Wi-Fi rules if those allow it), and at the unlock everything is back.
  function rights(s) {
    s.wire = wire(s);
    if (!s.wire && o.power) o.power.gone(s.own, 'Windows was locked');
    if (s.hand && o.mouse) { o.mouse.close(s.hand, s.wire ? 'opened again' : 'Windows was locked'); s.hand = null; if (canOf(s).mouse) grip(s, true); }
    hiAgain(s).catch(() => {}); fresh(s, true).catch(() => {});
    if (!pagesFor(s)) { s.warm = []; send(s, { t: 'glance' }); } else { warmUp(s); send(s, o.pages.glance()); }
    mailAgain(s); s.liveAt = 0; look(); o.changed();
  }
  const rightsNow = () => { for (const s of [...up.values()]) if (s.cable && s.sec && s.greeted && !s.gone && wire(s) !== s.wire) rights(s); };

  // ---------- restart and power off (section 11.2) ----------
  // The question, its id, the 20 s and the countdown are in src/laptop-power.js. Here only: may this session ask, right now?
  const pw = (s, st) => { if (st.st) counting.add(s.wid); s.over = !st.st; send(s, { t: 'pw', st: st.st, ...(st.k ? { k: st.k } : {}), ...(st.st === 'count' ? { left: st.left, by: st.by } : {}), ...(!st.st && st.m ? { m: st.m } : {}) }); };
  // -> what goes back as the answer, and then (after it) what else the watch is told
  function power(s, a, id) {
    if (!o.power) throw oops('This laptop can\'t do that');
    const plainly = (r) => { if (!r.ok) throw oops(r.m); return r; };
    if (a === 'stop') { plainly(o.power.stop('watch', s.own)); return ['Stopped']; } // (always allowed, whoever started it)
    if (a !== 'ask' && a !== 'go') throw oops('This laptop doesn\'t know that');
    if (!mayPower(s)) { o.power.gone(s.own); throw oops(lockWords(s, NO_CONTROL)); }
    if (a === 'go') { plainly(o.power.go(s.own, id)); return ['Counting down']; }
    const r = plainly(o.power.ask({ owner: s.own, key: `watch:${s.wid}`, by: 'watch', name: s.info.name, kind: id, ended: (why) => { if (!s.gone) send(s, { t: 'pw', st: '', m: why }); } }));
    return ['Sure?', { t: 'pw', st: 'ask', k: id, id: r.id, left: r.left }];
  }
  const deaf = o.power ? o.power.listen((st) => eachSec((s) => pw(s, st))) : () => {};

  // ---------- the watch as a touchpad ----------
  // Every rule for what comes out of it is in src/watch-mouse.js; here only: is this session allowed to, right now?
  const whyNot = (s) => (mayControl(s) && !o.mouseOn(wire(s)) ? (wire(s) ? 'Stopped on the laptop. Unplug the watch and plug it in again.' : 'Stopped on the laptop. Allow it again on the WATCH page.') : lockWords(s, NO_CONTROL));
  const no = (s, why) => send(s, { t: 'ms', ok: 0, m: why });
  function grip(s, quietly) {
    const h = o.mouse.open({ name: s.info.name || 'watch', cable: wire(s), ended: (why) => { if (s.hand === h.id) s.hand = null; no(s, why); } });
    s.hand = h.ok ? h.id : null;
    if (!h.ok) no(s, h.why); else if (!quietly) send(s, { t: 'ms', ok: 1 });
  }
  function hand(s, m) {
    rightsNow();
    if (m.on === 0) { if (s.hand && o.mouse) o.mouse.close(s.hand, 'closed'); s.hand = null; return; }
    if (!canOf(s).mouse) { if (s.hand) { o.mouse.close(s.hand, 'switched off'); s.hand = null; } if (m.on === 1) no(s, o.mouse ? whyNot(s) : 'This laptop can\'t do that'); return; }
    if (m.on === 1) {
      if (s.hand) o.mouse.close(s.hand, 'opened again');
      return grip(s);
    }
    if (s.hand && Array.isArray(m.o)) o.mouse.steps(s.hand, m.o);
  }
  async function hiFor(s) {
    const z = zone(o.now(), o.offsetAt), pagesAll = pagesFor(s) ? await o.pages.list() : [], list = pagesFor(s) ? pagesAll.filter((p) => !shut(s, p.id)) : []; // (asked again: Windows may have been locked while it was read)
    return { t: 'hi', v: 1, app: o.app(), host: s.sec || home(s) ? o.host : '-', sec: s.sec ? 1 : 0, ...(s.cable ? { lid: o.lid() } : {}), can: canOf(s), utc: Math.floor(o.now() / 1000), ...z, pages: list, ...(s.sec && !pagesFor(s) ? { hint: lockWords(s, OFF_HINT) } : {}) };
  }
  const hiKey = (h) => JSON.stringify({ ...h, utc: 0 });
  async function greet(s) {
    s.wire = wire(s); const h = await hiFor(s);
    s.hiWas = hiKey(h); s.can = h.can; send(s, h); s.greeted = true;
    for (const m of s.held.splice(0)) send(s, m);
    if (s.kind === 'k0') {
      const a = armedFor(s.wid); if (a) { armed = null; clearTimeout(a.timer); return secure(s.wid).then(a.resolve, a.reject); } // LINK was pressed: the one attempt
      if (!s.auto || o.auto(s.wid, false) !== 'yes') return close(s, 'unknown'); // (watch software from before section 12: LINK on both)
      if (ask) return close(s, 'wait');
      return secure(s.wid, true).catch(() => {});
    }
    if (!s.sec) {
      const a = s.cable && s.auto && !ask ? o.auto(s.wid, true) : 'no';
      if (a === 'yes') secure(s.wid, true).catch(() => {}); else if (a === 'wait') close(s, 'wait'); // (it goes on when Windows is unlocked)
      return;
    }
    if (o.power) { const st = o.power.state(); if (st.st || counting.has(s.wid)) pw(s, st); } // (it may have left while something was counting)
    if (asking) asking.open(s);
    mailAgain(s);
    if (pagesFor(s)) { await lookNow(o.pages.parts()); if (pagesFor(s)) send(s, o.pages.glance()); } // (Windows may have been locked meanwhile)
    warmUp(s); playWas = ''; tick();
  }
  async function hiAgain(s) { if (!s.greeted) return; const h = await hiFor(s); if (hiKey(h) !== s.hiWas) { s.hiWas = hiKey(h); s.can = h.can; send(s, h); } if (asking) asking.after(s); }

  // ---------- pages ----------
  const optsOf = (s) => ({ trusted: home(s) });
  const offFor = (s, id) => (!pagesFor(s) ? lockWords(s, OFF_HINT) : shut(s, id) ? lockWords(s, NO_CONTROL) : '');
  function subscribe(s, m) {
    const id = typeof m.p === 'string' ? m.p.slice(0, 16) : '', arg = typeof m.arg === 'string' ? m.arg.slice(0, 64) : '', off = Number.isInteger(m.off) && m.off > 0 && m.off < 1e6 ? m.off : 0;
    s.sub = id ? { id, arg, off, rev: null, at: 0, busy: false, page: id !== 'home' } : null;
    look(); s.liveAt = 0; fresh(s, true); tick();
  }
  // build the page that is open and send it when it changed (or always, the first time)
  async function fresh(s, force) {
    const u = s.sub;
    if (!u || !u.page || s.gone) return;
    if (u.busy) { u.again = u.again || force; return; }
    if (!force && o.now() - u.at < o.pages.every(u.id)) return;
    u.busy = true; u.at = o.now();
    const shut = offFor(s, u.id), at = home(s), same = () => offFor(s, u.id) === shut && home(s) === at; // (built for what it may see now: not sent when that changed meanwhile)
    let p = !shut ? o.pages.build(u.id, u.arg, u.off, optsOf(s)) : { t: 'page', id: u.id, arg: u.arg, off: u.off, rev: '', x: '', items: [], more: 0, err: shut };
    // just asked for and slow to come: the last known copy goes first, the real one follows
    if (u.rev === null && p.then) {
      const old = o.pages.last(u.id, u.arg, u.off, optsOf(s));
      if (old && !(await Promise.race([p, new Promise((r) => { const t = setTimeout(r, o.staleMs); t.unref?.(); })])) && s.sub === u && same()) { u.rev = old.rev + old.err; send(s, old); }
    }
    p = await p; u.busy = false;
    if (s.sub !== u || s.gone) return; // the watch has moved on
    const rev = p.rev + p.err;
    if (rev !== u.rev && same()) { u.rev = rev; send(s, p); }
    if (u.again) { u.again = false; fresh(s, true); }
  }

  // ---------- taps ----------
  // Each number (rid) is done once on a connection: a repeat gets the same answer again, also when it comes in while the
  // first is still running. The last 64 are remembered; an older one that comes back is refused, never done again.
  function act(s, m) {
    const rid = m.rid;
    if (!Number.isInteger(rid) || rid < 0 || rid > 0xffffffff) return;
    const had = s.rids.get(rid);
    if (had) { had.then((r) => send(s, r)); return; }
    const res = (ok, t) => ({ t: 'res', rid, ok, m: String(t || '').slice(0, 60) });
    if (rid <= s.ridTop && s.rids.size >= 64) return send(s, res(0, 'Too late, try again'));
    // (power never waits in line behind a slow page: STOP has to work now)
    if (m.p === 'power') {
      let r, then; try { const [t, more] = power(s, m.a, m.id); r = res(1, t); then = more; } catch (e) { r = res(0, e && e.plain ? e.message : 'That didn\'t work'); }
      s.ridTop = Math.max(s.ridTop, rid); s.rids.set(rid, Promise.resolve(r)); if (s.rids.size > 64) s.rids.delete(s.rids.keys().next().value);
      send(s, r); if (then) send(s, then); return;
    }
    if (m.p === 'claude' && asking) { // (nor does this. What comes after the answer, a next request or more text, is sent after it)
      let next; const r = asking.act(s, m.a, m.id).then((x) => { next = x.next; return res(x.ok, x.m); }, () => res(0, 'That didn\'t work'));
      s.ridTop = Math.max(s.ridTop, rid); s.rids.set(rid, r); if (s.rids.size > 64) s.rids.delete(s.rids.keys().next().value);
      r.then((x) => { send(s, x); if (next) next(); asking.after(s); }); return;
    }
    if (s.busy >= 8) return send(s, res(0, 'One moment, still busy')); // (not remembered: asked again it may run)
    s.busy++; s.ridTop = Math.max(s.ridTop, rid);
    const p = typeof m.p === 'string' ? m.p : '', a = typeof m.a === 'string' ? m.a : '';
    const run = s.chain.then(() => (s.gone ? Promise.reject(oops('Gone')) : doAct(s, p, a, m.id, m.v))).then((t) => res(1, t || 'Done'), (e) => res(0, e && e.plain ? e.message : 'That didn\'t work'));
    s.chain = run.then(() => { s.busy--; });
    s.rids.set(rid, run); if (s.rids.size > 64) s.rids.delete(s.rids.keys().next().value);
    run.then((r) => { send(s, r); if (s.sub && s.sub.id === p) fresh(s, true); else if (p === 'media') { playAt = 0; tick(); } });
  }
  async function doAct(s, p, a, id, v) {
    if (mute(s)) throw oops(LOCKED);
    if (p === 'media') return o.media(a, v);
    if (p === 'sys') { if (a !== 'lock' && a !== 'find') throw oops('This laptop doesn\'t know that'); return o.sys(a, s.wid); }
    if (!pagesFor(s)) throw oops(lockWords(s, 'Pages are switched off on the laptop'));
    if (offFor(s, p)) throw oops(lockWords(s, 'Switched off on the laptop'));
    if (a === 'show' && !mayControl(s)) throw oops(lockWords(s, NO_CONTROL)); // OPEN ON LAPTOP does something on its screen
    return o.pages.act(p, a, id, v, optsOf(s)).catch((e) => { throw oops(why(e)); });
  }

  // ---------- alerts and their receipts ----------
  // A watch that says "got":1 in its hi confirms every alert. One without a receipt goes once more, with the same id, on the
  // watch's next connection within 10 minutes; then it is given up and the page says so. A buzz or "find" (once) is now or
  // never: not sent again. In memory only, 20 per watch, gone with FORGET. Any other watch: alerts are just sent.
  // deliver() resolves with 'got' | 'sent' (this watch has no receipts) | 'wait' (not confirmed, it goes once more) |
  // 'no' (not confirmed, a buzz or find) | 'dropped' (FORGET, the pages switched off, or the app closes)
  function settle(e, how) { clearTimeout(e.timer); const f = e.done; e.done = null; if (f) f(how); return !!f; }
  function mailTake(wid, e) { const l = (mail.get(wid) || []).filter((x) => x !== e); if (l.length) mail.set(wid, l); else mail.delete(wid); }
  function giveUp(wid, e) {
    mailTake(wid, e); settle(e, e.once ? 'no' : 'wait');
    if (!e.once) { const l = lost.get(wid) || { n: 0, x: '' }; lost.set(wid, { n: l.n + 1, x: e.msg.src === 'laptop' ? e.msg.x : l.x }); }
    o.changed();
  }
  function deliver(s, msg, once = false) {
    if (!s.got) return Promise.resolve(send(s, msg) ? 'sent' : 'dropped');
    return new Promise((done) => {
      const l = mail.get(s.wid) || [], e = { msg, s, once, at: o.now(), sentAt: o.now(), tries: 1, done, timer: null };
      mail.set(s.wid, [...l, e]); if (l.length >= o.mailMax) giveUp(s.wid, l[0]); // (full: the oldest one goes)
      e.timer = setTimeout(() => { e.late = true; settle(e, once ? 'no' : 'wait'); o.changed(); }, o.gotMs); e.timer.unref?.();
      send(s, msg);
    });
  }
  function got(s, id) {
    const e = (mail.get(s.wid) || []).find((x) => x.msg.id === id);
    if (!e) return; // not one of ours, or confirmed already
    if (!e.once && (e.msg.src === 'laptop' || !(lost.get(s.wid) || {}).x)) lost.delete(s.wid); // (a lost message typed on the laptop stays on the page until a newer one arrived)
    mailTake(s.wid, e);
    if (!settle(e, 'got') && e.msg.src === 'laptop') late.set(s.wid, [...(late.get(s.wid) || []), id].slice(-o.mailMax)); // the page said "no answer yet": now it can say SENT
    o.changed();
  }
  function mailAgain(s) {
    for (const e of mail.get(s.wid) || []) {
      if (e.s === s || mute(s) || (e.msg.src !== 'laptop' && !pagesFor(s))) continue; // (what it may not see right now waits; rights() comes by here again)
      if (!s.got || e.once || e.tries > 1 || o.now() - e.at > o.mailFor) { giveUp(s.wid, e); continue; }
      e.tries++; e.late = false; e.s = s; e.sentAt = o.now(); send(s, e.msg);
    }
  }
  function mailClosed(s) { for (const e of mail.get(s.wid) || []) if (e.s === s) { if (e.once || e.tries > 1) giveUp(s.wid, e); else { settle(e, 'wait'); o.changed(); } } }
  function mailTick(now) { for (const [wid, l] of [...mail]) for (const e of l) if (now - e.at > o.mailFor || ((e.once || e.tries > 1) && now - e.sentAt > o.gotAgainMs)) giveUp(wid, e); }
  function mailDrop(wid, only = () => true) { for (const e of mail.get(wid) || []) if (only(e)) { mailTake(wid, e); settle(e, 'dropped'); } }

  // ---------- keeping it fresh (only while a watch is here) ----------
  const anyPages = () => [...up.values()].some((s) => s.greeted && pagesFor(s));
  const eachSec = (fn) => { for (const s of [...up.values()]) if (s.sec && s.greeted) fn(s); };
  // at most one call every 10 s, one part after the other, whatever the number of watches
  async function lookNow(parts) {
    if (looking) return false; looking = true;
    try { for (const p of parts) { const l = await o.pages.look(p).catch(() => []); eachSec((s) => { if (pagesFor(s)) for (const a of l) if (!(asking && !quiet(s) && asking.holds(s, a))) deliver(s, a); }); } } finally { looking = false; }
    return true;
  }
  function sendGlance() { const g = o.pages.glance(), k = JSON.stringify(g); if (k !== glanceWas) { glanceWas = k; eachSec((s) => { if (pagesFor(s)) send(s, g); }); } }
  // ---------- at once: something changed on the laptop (what: a key of SHOWS) ----------
  // Several changes in a row make one look; the open page is only sent when it really is different.
  const news = new Set(); let newsAt = null;
  function touched(what) {
    if (!Object.hasOwn(SHOWS, what) || !anyPages()) return;
    news.add(what); if (newsAt) return;
    newsAt = setTimeout(async () => {
      newsAt = null; const l = [...news].map((w) => SHOWS[w]); news.clear();
      eachSec((s) => { if (s.sub && pagesFor(s) && l.some(([ids]) => ids.includes(s.sub.id))) fresh(s, true).catch(() => {}); });
      const parts = o.pages.parts().filter((p) => l.some(([, part]) => part === p)); if (!parts.length) return;
      for (let i = 0; i < 40; i++) { if (await lookNow(parts)) return sendGlance(); await new Promise((r) => { const t = setTimeout(r, 25); t.unref?.(); }); } // (the regular look is running)
    }, o.soonMs); newsAt.unref?.();
  }
  // A few pages can take seconds the first time after the app starts. They are read once in the background, one at a time, a
  // few seconds after a watch connects (or the switch goes on), so they are ready when it asks. Nothing is sent, and not on battery.
  function warmUp(s) { s.warm = pagesFor(s) ? o.pages.slow() : []; s.warmFrom = o.now() + o.warmAfter; }
  function warmNext(now) {
    if (warming || looking) return;
    const s = [...up.values()].find((x) => x.warm.length && x.greeted && pagesFor(x) && now >= x.warmFrom && !(x.sub && x.sub.busy));
    if (!s || !o.calm()) return;
    warming = true; o.pages.warm(s.warm.shift(), optsOf(s)).catch(() => {}).then(() => { warming = false; });
  }
  // A watch that walked away says no goodbye. It pings every 20 s awake and every 60 s with its screen off: heard nothing for
  // longer than that (and a little), it may be gone, so it doesn't count as here and nothing is reported as sent to it.
  const quiet = (s) => o.now() - s.rx > (s.scr ? o.pingAwake : o.pingAsleep) + o.pingSlack;
  function tick() {
    const now = o.now(); rightsNow();
    for (const s of [...up.values()]) { if (now - s.rx > o.silenceMs) close(s); else if (quiet(s) !== !!s.wasQuiet) { s.wasQuiet = !s.wasQuiet; o.changed(); } }
    mailTick(now); look();
    if (!up.size && !mail.size && timer) { clearInterval(timer); timer = null; }
    if (ask && now > ask.until) { send(ask.s, { t: 'pair4', ok: 0 }); endAsk('late'); }
    if (![...up.values()].some((s) => s.sec && s.greeted)) return;
    let n = null; const nums = () => (n ||= o.numbers() || {}); // one reading for all of them
    warmNext(now);
    const lit = [...up.values()].some((s) => s.sec && s.scr);
    if (now - playAt >= (lit ? o.liveEvery : o.lookEvery)) {
      playAt = now;
      const play = nums().play, k = JSON.stringify(play || null);
      if (play && k !== playWas) { playWas = k; eachSec((s) => { if (mute(s)) return; if (!(s.scr && s.sub && LIVE_ON.has(s.sub.id))) send(s, { t: 'live', play }); else s.liveAt = 0; }); }
    }
    eachSec((s) => {
      if (!s.scr) return;
      if (s.sub && !mute(s) && LIVE_ON.has(s.sub.id) && now - s.liveAt >= o.liveEvery && s.sock.writableLength === 0) {
        s.liveAt = now; const { cpu, ram, gpu, ct, gt, bat, plug, rx, tx, play } = nums(); send(s, { t: 'live', cpu, ram, gpu, ct, gt, bat, plug, rx, tx, play });
      }
      fresh(s, false).catch(() => {});
    });
    if (now - lookAt >= o.lookEvery) {
      lookAt = now; eachSec((s) => hiAgain(s).catch(() => {}));
      if (!anyPages()) return;
      const parts = o.pages.parts();
      if (parts.length) lookNow([parts[lookNo++ % parts.length]]).then(sendGlance);
    }
  }

  // ---------- SECURE LINK: the watch's own key (section 2a) ----------
  // One attempt per press, 90 s. Fresh keys, the laptop's one promised (its hash) before the watch shows its own, so
  // somebody in between can't pick keys until the 6 digits happen to match. Kept only when both sides said yes.
  function endAsk(why) {
    if (!ask) return;
    const a = ask; ask = null; a.K2 = a.e = null; a.why = why; o.changed(); a.done(why);
    if (a.s.kind === 'k0' && why !== 'ok' && !a.s.gone) hangUp(a.s); // it was here for this one attempt only
  }
  function hangUp(s) { s.closing = true; try { s.sock.end(); } catch {} const t = setTimeout(() => close(s), 1000); t.unref?.(); }
  // LINK on the cable: from this press on, for secureMs, the watch with this id may come without a key, once
  const armedFor = (wid) => (armed && armed.wid === wid && o.now() < armed.until ? armed : null);
  function disarm(why) { if (!armed) return false; const a = armed; armed = null; clearTimeout(a.timer); a.reject(Object.assign(new Error(why), { code: why })); o.changed(); return true; }
  function arm(wid) {
    if (ask || armed) return Promise.reject(Object.assign(new Error('busy'), { code: 'busy' }));
    return new Promise((resolve, reject) => { armed = { wid, until: o.now() + o.secureMs, resolve, reject, timer: setTimeout(() => disarm('link-late'), o.secureMs) }; armed.timer.unref?.(); o.changed(); });
  }
  // auto: over the cable, by itself. The same keys and the same promise, but nobody is asked and no digits are shown
  function secure(wid, auto = false) {
    const s = up.get(wid);
    if (!s || !s.greeted) return Promise.reject(Object.assign(new Error('nowhere'), { code: 'nowhere' }));
    // (a key that made itself is good for the cable only. Good everywhere = made once more, on top of it, with the 6 digits)
    if (s.sec && !(s.cable && !auto && (o.keys(wid) || {}).air === false)) return Promise.reject(Object.assign(new Error('secured'), { code: 'secured' }));
    if (ask) return Promise.reject(Object.assign(new Error('busy'), { code: 'busy' }));
    const e = C.pair(), c = C.sha(e.pub);
    return new Promise((resolve, reject) => {
      ask = { s, wid, e, c, auto, K2: null, code: '', mine: false, theirs: false, until: o.now() + (auto ? o.autoMs : o.secureMs),
        done: (why) => (why === 'ok' ? resolve({ ok: true }) : reject(Object.assign(new Error(why), { code: `sec-${why}` }))) };
      send(s, { t: 'pair1', c: c.toString('hex'), ...(auto ? { auto: 1 } : {}) }); o.changed();
    });
  }
  function pairMsg(s, m) {
    if (!ask || ask.s !== s) return;
    const a = ask, no = (why) => { send(s, { t: 'pair4', ok: 0 }); endAsk(why); };
    if (m.t === 'pair2') {
      if (a.K2 || typeof m.e !== 'string' || !HEX32.test(m.e)) return no('odd');
      const eW = Buffer.from(m.e, 'hex');
      try { a.K2 = C.k2(s.K, C.dh(a.e.priv, eW), a.c, eW, a.e.pub); } catch { return no('odd'); }
      send(s, { t: 'pair3', e: a.e.pub.toString('hex') }); if (a.auto) { a.mine = true; send(s, { t: 'pair4', ok: 1 }); } else a.code = C.code(a.K2);
      return o.changed();
    }
    if (m.ok !== 1) return endAsk('no');
    if (!a.K2) return; // a yes before there are digits: a late one, from the try before this one. It never counts
    a.theirs = true; both(); o.changed();
  }
  function both() {
    const a = ask;
    if (!a || !a.mine || !a.theirs) return;
    if (a.auto && o.auto(a.wid, a.s.kind === 'k') !== 'yes') { send(a.s, { t: 'pair4', ok: 0 }); return endAsk('odd'); } // (FORGET, or Windows locked, in the last moment)
    o.keep(a.wid, a.K2.toString('hex'), a.s.kind === 'k0' || a.s.sec, a.s.info, a.auto); // "pending" until a handshake with it works
    const { s } = a; endAsk('ok'); hangUp(s);
  }
  function secureAnswer(yes, code) {
    if (!ask || ask.auto) return false;
    if (!yes) { send(ask.s, { t: 'pair4', ok: 0 }); endAsk('cancelled'); return true; }
    if (!ask.K2 || ask.mine || code !== ask.code) return false; // a yes counts only for the digits that are on the screen
    ask.mine = true; send(ask.s, { t: 'pair4', ok: 1 }); both(); o.changed();
    return true;
  }

  return {
    upgrade, cable, touched, arm, disarm, secure, secureAnswer, linking: () => !!(ask || armed),
    asking: () => (ask && !ask.auto ? { id: ask.wid, code: ask.code, mine: ask.mine, left: Math.max(0, Math.ceil((ask.until - o.now()) / 1000)) } : null),
    here: (wid) => { const s = up.get(wid); return s && s.hi && !s.closing ? { sec: s.sec, cable: s.cable, bare: s.kind === 'k0', at: s.rx, quiet: quiet(s), info: s.info } : null; },
    open: (wid) => { const s = up.get(wid); return !!s && s.kind !== 'k0'; }, // a login that stands, whatever it is doing
    // a message from the laptop's page: null = no watch to send it to, else how it went (see deliver)
    alert: (wid, title, text, once) => { const s = up.get(wid); if (!s || !s.sec || !s.greeted || quiet(s) || mute(s)) return null; const m = o.pages.alert(title, text, 'laptop'); return deliver(s, m, !!once).then((how) => ({ how, id: m.id })); },
    // for the page: alerts that wait for the watch's next connection, and what was given up since the last receipt
    mail: (wid) => { const wait = (mail.get(wid) || []).filter((e) => !e.once && (e.s.gone || e.late)).length, l = lost.get(wid); return wait || l ? { wait, lost: l || null } : null; },
    late: (wid) => late.get(wid) || null,
    // the pages switch changed: the watch learns it at once. Off: an open page is replaced by the hint, the glance by an empty one.
    switched: () => {
      const on = o.pagesOn() || anyPages(), may = (wid) => { const s = up.get(wid); return o.pagesOn() || !!(s && pagesFor(s)); }; glanceWas = ''; lookAt = 0;
      if (!on) o.pages.forget();
      for (const wid of [...mail.keys()]) if (!may(wid)) { mailDrop(wid, (e) => e.msg.src !== 'laptop'); } // (off is off, also for what was still waiting)
      eachSec((s) => { hiAgain(s).catch(() => {}); fresh(s, true); warmUp(s); if (!pagesFor(s)) send(s, { t: 'glance' }); });
      tick();
    },
    // TEST MODE or LET MY WATCH CONTROL THIS LAPTOP changed. Off: the cable session ends, a touchpad is shut and every button let go
    control: () => {
      if (!o.testOn()) for (const s of [...all]) if (s.cable) close(s, 'off');
      rightsNow(); // (Windows locked or unlocked: main.js says so here at once, else the next tick sees it)
      for (const s of all) if (o.power && !mayPower(s)) o.power.gone(s.own, 'Switched off on the laptop'); // (a question is thrown away; a running countdown stays)
      eachSec((s) => { if (s.hand && !canOf(s).mouse) { o.mouse.close(s.hand, 'switched off'); s.hand = null; send(s, { t: 'ms', ok: 0, m: whyNot(s) }); } hiAgain(s).catch(() => {}); if (s.sub && s.sub.id === 'fans') fresh(s, true).catch(() => {}); });
    },
    drop: (wid) => { if (asking) asking.forget(wid); counting.delete(wid); mailDrop(wid); late.delete(wid); lost.delete(wid); for (const s of [...all]) if (s.wid === wid) close(s); },
    stop: () => { deaf(); if (asking) asking.stop(); disarm('cancelled'); for (const wid of [...mail.keys()]) mailDrop(wid); for (const s of [...all]) close(s); },
    count: () => ({ all: all.size, up: up.size }),
  };
}
module.exports = { create, C, zone, WID_RE, OFF_HINT, NO_CONTROL, LOCKED, K0, MAX_FRAME };
