// PHONE MOUSE (2026-12-07): the phone is a touchpad for this laptop's mouse. This file is the laptop's side of it and holds
// every rule; src/main.js only wires it up and core/Mouse.cs only injects what it is handed.
//
// The door: ONE small WebSocket, wss://<laptop>:7778/api/mouse (ws:// over Tailscale's private plain door), opened by
// src/remote.js after its usual gates (home Wi-Fi or Tailscale only, encrypted-or-private, wrong-key lockout) and a
// same-origin check. A WebSocket from a phone browser can't carry a header and a key never goes in an address, so the
// first frame, within 3 s, is {t:"auth",k:<this phone's token>}. Only a phone that is already TRUSTED (its own token,
// never the pairing key) gets in, and only while PHONE MOUSE is switched on in PHONE LINK on the laptop. The switch is
// read on every message. It is not reachable from the phone: nothing here is in remote.api or the phone's core allowlist.
//
// Why a WebSocket and not a POST per move: a POST carries ~600 bytes of headers and a promise round trip each; a frame
// is 2 + 4 + ~40 bytes on a connection that stays open (see scripts/test-phone-mouse.js for the measured comparison).
//
// What may be said (everything else closes the connection):
//   {t:"auth",k}                          first, once
//   {t:"m",s,dx,dy,wx,wy}                 relative movement (px) and scroll (wheel ticks); any subset; merged on the way
//   {t:"b",s,b:"l"|"r",d:1|0}             a button down / up. Never merged, never reordered; a repeat (down while down) is ignored
//   {t:"a",s,x,y,n}                       put the pointer at x, y (0..1) of monitor n: a tap on the live picture. Only while PHONE SCREEN is on
//   {t:"x",s,c}                           type this text (64 characters at most)  | only while the KEYBOARD switch is on; the text
//   {t:"k",s,k}                           one named key (list below)              |  is never logged or kept
//   {t:"rel"}                             let go of everything
//   {t:"hb",n}                            heartbeat, ~1 per second; answered with the same n
//   {t:"bye"}
// "s" counts up for every m / b: a number that is not higher than the last is a repeat and is ignored.
// (KEYBOARD on means a trusted phone can do whatever someone sitting at the laptop can. That is why it is its own switch.)
//
// Never a stuck button: held with no word from the phone for 2.5 s, or the phone leaving, the switch going off, a phone
// being forgotten, the link stopping, STOP on the laptop, the helper stopping answering, HyperCore or HYPERSPACE exiting:
// the laptop lets go. (core/Mouse.cs has its own 3 s watchdog for the case where this process itself hangs.)
'use strict';
const crypto = require('crypto');

// ---- a small WebSocket (RFC 6455), the same subset as modules/jackin/ws.js: masked text frames up to a small size, ping /
// pong, close. No fragments, no extensions, no binary. (Copied, not required: that folder is an optional add-on.)
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const KEY_RE = /^[A-Za-z0-9+/]{22}==$/;
class WsError extends Error { constructor(code, msg) { super(msg); this.closeCode = code; } }
class Parser {
  constructor(maxPayload, maxFramesPerPush = 100) { this.max = maxPayload; this.maxFrames = maxFramesPerPush; this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    for (;;) {
      const b = this.buf;
      if (b.length < 2) break;
      const op = b[0] & 0x0f, fin = b[0] & 0x80, rsv = b[0] & 0x70, masked = b[1] & 0x80;
      let len = b[1] & 0x7f, head = 2;
      if (rsv) throw new WsError(1002, 'reserved bits');
      if (!masked) throw new WsError(1002, 'unmasked');
      if (!fin || op === 0) throw new WsError(1003, 'fragments');
      if (op !== 1 && op !== 8 && op !== 9 && op !== 10) throw new WsError(1003, 'opcode');
      if (len === 127) throw new WsError(1009, 'too big');
      if (len === 126) { if (b.length < 4) break; len = b.readUInt16BE(2); head = 4; }
      if (op >= 8 && len > 125) throw new WsError(1002, 'control frame too long');
      if (len > this.max) throw new WsError(1009, 'too big');
      if (b.length < head + 4 + len) break;
      const mask = b.subarray(head, head + 4), data = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) data[i] = b[head + 4 + i] ^ mask[i & 3];
      out.push({ op, data });
      if (out.length > this.maxFrames) throw new WsError(1008, 'flood');
      this.buf = b.subarray(head + 4 + len);
    }
    if (this.buf.length > this.max + 14) throw new WsError(1009, 'too big');
    return out;
  }
}
function frame(op, payload) {
  const p = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  if (p.length > 65535) throw new Error('frame too big');
  const head = p.length < 126 ? Buffer.from([0x80 | op, p.length]) : Buffer.from([0x80 | op, 126, p.length >> 8, p.length & 255]);
  return Buffer.concat([head, p]);
}
const textFrame = (o) => frame(1, JSON.stringify(o));
const closeFrame = (code, why = '') => { const r = Buffer.from(String(why).slice(0, 60), 'utf8'); const b = Buffer.alloc(2 + r.length); b.writeUInt16BE(code); r.copy(b, 2); return frame(8, b); };

// ---- limits ----
const MAX_FRAME = 512;               // bytes of one message (the biggest real one is ~90)
const MOVE_MAX = 300;                // px in one message (a flick across the phone is ~40 per 16 ms)
const WHEEL_MAX = 20;                // wheel ticks in one message
const MERGE_MAX = 3000, WHEEL_MERGE_MAX = 60; // after merging, while the helper is busy
const RATE = { burst: 240, perSec: 200 }; // messages (the phone sends at most ~125 a second)
const QUEUE_BUTTONS_MAX = 100;       // button events waiting for the helper
const KEYS_PER_CALL = 6;            // text / keys in one helper call: each may wait 150 ms for a window, and the helper gives up at 1.2 s (core/Mouse.cs)
const WHEEL_UNIT = 120;              // Windows: one tick = 120
const AUTH_MS = 3000, SILENT_MS = 2500, PRE_MAX = 6, PRE_IP_MAX = 2;
// close codes the phone understands
const CODE = { off: 4001, revoked: 4002, stopped: 4003, busy: 4004, helper: 4005, link: 4006, silent: 4008, taken: 4009 };

const TEXT_MAX = 64;
const KEYS = new Set(['enter', 'back', 'tab', 'esc', 'del', 'left', 'up', 'right', 'down', 'home', 'end', 'pgup', 'pgdn', 'win', 'copy', 'cut', 'paste', 'undo', 'all', 'save', 'alttab']); // (= Named in core/Mouse.cs)

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lim) => Math.max(-lim, Math.min(lim, v));

// deps: other() = is something else than a phone controlling the mouse (src/watch-mouse.js), remote (for phones()), enabled() admin() coreUp() elevated(), inject(ops, admin, keys) screen() keys() poke() release() alive() -> Promise, notify(kind, who),
//       onState(state), timing { authMs, silentMs }, now()
function create(deps) {
  const T = { authMs: AUTH_MS, silentMs: SILENT_MS, ...(deps.timing || {}) };
  const now = deps.now || Date.now;
  const all = new Set();           // every open connection, signed in or not
  const preIp = new Map();
  let active = null;               // the one phone that is controlling
  let pre = 0, leftAt = -1e12;
  let chain = Promise.resolve();   // every call to the helper, one at a time, in the order made
  let waiting = 0;                 // helper calls not finished yet: a phone's last click can land well after it has left
  const mono = () => performance.now(); // (not the clock: changing the laptop's time must not skip or stretch the wait)
  const serial = (fn) => {
    waiting++;
    const p = chain.then(fn), done = () => { waiting--; leftAt = mono(); }; // (the quiet time counts from the last thing really done)
    chain = p.then(done, done); return p;
  };
  const stats = { sent: 0, calls: 0, merged: 0, dropped: 0 };

  const state = () => ({
    enabled: !!deps.enabled(), helper: !!deps.coreUp(), elevated: !!deps.elevated?.(), admin: !!deps.admin?.(), keys: !!deps.keys?.(),
    who: active ? { name: active.name, ip: active.ip, since: active.since, id: active.id } : null,
  });
  const emit = () => { try { deps.onState?.(state()); } catch {} };

  class Conn {
    constructor(sock, ctx) {
      this.sock = sock; this.ctx = ctx; this.ip = ctx.ip;
      this.parser = new Parser(MAX_FRAME);
      this.authed = false; this.dead = false;
      this.held = { l: false, r: false };
      this.q = []; this.busy = false; this.btnQ = 0;
      this.seq = 0; this.cx = 0; this.cy = 0; this.cv = 0; this.ch = 0;
      this.tokens = RATE.burst; this.tokAt = now();
      this.lastRx = now(); this.warnAt = 0;
      this.name = ''; this.hash = ''; this.id = ''; this.since = 0;
      pre++; preIp.set(this.ip, (preIp.get(this.ip) || 0) + 1); this.pre = true;
      all.add(this);
      this.authTimer = setTimeout(() => this.end(1008, 'no key'), T.authMs); this.authTimer.unref?.();
      sock.on('data', (c) => this.onData(c));
      sock.on('error', () => this.end(1006, 'socket error', false));
      sock.on('close', () => this.end(1006, 'closed', false));
    }
    leavePre() {
      if (!this.pre) return;
      this.pre = false; pre--;
      const n = (preIp.get(this.ip) || 1) - 1; n > 0 ? preIp.set(this.ip, n) : preIp.delete(this.ip);
      clearTimeout(this.authTimer);
    }
    send(o) {
      if (this.dead || this.sock.destroyed) return;
      try {
        if (this.sock.writableLength > 65536) return this.end(1013, 'phone not keeping up'); // (a phone that stopped reading)
        this.sock.write(textFrame(o));
      } catch { this.end(1006, 'write failed', false); }
    }
    onData(chunk) {
      if (this.dead) return;
      let frames;
      try { frames = this.parser.push(chunk); } catch (e) { return this.end(e.closeCode || 1002, e.message); }
      for (const f of frames) {
        if (this.dead) return;
        // a message budget for EVERY frame (pings too, signed in or not): far above what the phone sends, so a flood is cut, not queued
        const t = now();
        this.tokens = Math.min(RATE.burst, this.tokens + ((t - this.tokAt) / 1000) * RATE.perSec); this.tokAt = t;
        if (--this.tokens < 0) return this.end(1008, 'too fast');
        if (f.op === 8) return this.end(1000, 'bye');
        if (f.op === 9) {
          if (this.sock.writableLength > 65536) return this.end(1013, 'phone not keeping up');
          try { this.sock.write(frame(10, f.data)); } catch {}
          continue;
        }
        if (f.op === 10) continue;
        this.lastRx = now();
        let m;
        try { m = JSON.parse(f.data.toString('utf8')); } catch { return this.end(1003, 'not json'); }
        if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string') return this.end(1003, 'bad message');
        this.onMessage(m);
      }
    }
    onMessage(m) {
      if (!this.authed) {
        if (m.t !== 'auth' || typeof m.k !== 'string' || m.k.length > 64) return this.end(1008, 'auth first');
        return this.signIn(m.k);
      }
      // the switch is read on every message: turned off, the very next thing from the phone ends the session (and
      // setEnabled() has already cut it the moment the switch went off)
      if (!deps.enabled()) return this.end(CODE.off, 'off');
      switch (m.t) {
        case 'hb':
          if (!isNum(m.n)) return this.end(1008, 'bad heartbeat');
          this.send({ t: 'hb', n: m.n });
          if (this.held.l || this.held.r) serial(() => deps.alive?.()).catch(() => {}); // (keeps the helper's own watchdog fed, only while the phone is really there)
          return;
        case 'm': return this.onMove(m);
        case 'b': return this.onButton(m);
        case 'a': return this.onPlace(m);
        case 'x': case 'k': return this.onKey(m);
        case 'rel': return this.onRelease();
        case 'bye': return this.end(1000, 'bye');
        case 'auth': return; // (already signed in)
        default: return this.end(1003, 'unknown message');
      }
    }
    signIn(k) {
      let who = null;
      try { who = this.ctx.auth(k); } catch { who = null; }
      if (!who) return this.refuse('key', 1008);
      this.leavePre();
      if (!deps.enabled()) return this.refuse('off', CODE.off);
      if (!deps.coreUp()) return this.refuse('helper', CODE.helper);
      if (deps.other?.()) return this.refuse('busy', CODE.busy); // (a HYPERSPACE Watch has the mouse right now: one at a time)
      if (active && !active.dead) {
        if (active.hash === who.hash) active.end(CODE.taken, 'this phone connected again'); // the same phone coming back replaces its old connection
        else if (now() - active.lastRx < T.silentMs) return this.refuse('busy', CODE.busy);
        else active.end(CODE.silent, 'went quiet');
      }
      this.authed = true; this.hash = who.hash; this.name = String(who.name || 'phone'); this.id = String(who.id || ''); this.since = now();
      active = this;
      this.send({ t: 'ok', v: 1, name: this.name, hb: 1000, silent: T.silentMs, admin: !!deps.admin?.(), elevated: !!deps.elevated?.(), keys: !!deps.keys?.() });
      try { deps.notify?.('start', { name: this.name, ip: this.ip }); } catch {}
      emit();
    }
    refuse(why, code) { this.send({ t: 'no', why }); this.end(code, why); }
    // ---- control messages ----
    nextSeq(m) {
      if (!Number.isInteger(m.s) || m.s < 1 || m.s > 2 ** 31) { this.end(1008, 'bad sequence'); return false; }
      if (m.s <= this.seq) { stats.dropped++; return false; } // a repeat: ignored, never applied twice
      this.seq = m.s; return true;
    }
    onMove(m) {
      if (!this.nextSeq(m)) return;
      const f = [m.dx, m.dy, m.wx, m.wy].map((v) => (v === undefined ? 0 : v));
      if (!f.every(isNum)) return this.end(1008, 'bad number');
      const dx = clamp(f[0], MOVE_MAX), dy = clamp(f[1], MOVE_MAX), wx = clamp(f[2], WHEEL_MAX), wy = clamp(f[3], WHEEL_MAX);
      if (!dx && !dy && !wx && !wy) return;
      const last = this.q[this.q.length - 1];
      if (last && last.k === 'm') {
        last.dx = clamp(last.dx + dx, MERGE_MAX); last.dy = clamp(last.dy + dy, MERGE_MAX);
        last.wx = clamp(last.wx + wx, WHEEL_MERGE_MAX); last.wy = clamp(last.wy + wy, WHEEL_MERGE_MAX); stats.merged++;
      } else this.q.push({ k: 'm', dx, dy, wx, wy });
      this.pump();
    }
    onButton(m) {
      if (!this.nextSeq(m)) return;
      const b = m.b;
      if ((b !== 'l' && b !== 'r') || (m.d !== 1 && m.d !== 0)) return this.end(1008, 'bad button');
      if (m.d === 1 ? this.held[b] : !this.held[b]) { stats.dropped++; return; } // down while down / up while up: nothing to do
      if (this.btnQ >= QUEUE_BUTTONS_MAX) return this.end(CODE.helper, 'helper too slow');
      this.held[b] = m.d === 1;
      this.q.push({ k: m.d === 1 ? 'd' : 'u', b }); this.btnQ++;
      this.pump();
    }
    onPlace(m) {
      if (!this.nextSeq(m)) return;
      if (![m.x, m.y, m.n].every(isNum) || m.x < 0 || m.x > 1 || m.y < 0 || m.y > 1 || !Number.isInteger(m.n) || m.n < 0 || m.n > 15) return this.end(1008, 'bad place');
      if (!deps.screen?.()) return this.tellWarn('screen');
      const last = this.q[this.q.length - 1];
      if (last && last.k === 'a') { last.x = m.x; last.y = m.y; last.n = m.n; stats.merged++; } else this.q.push({ k: 'a', x: m.x, y: m.y, n: m.n });
      this.pump();
    }
    onKey(m) {
      if (!this.nextSeq(m)) return;
      if (m.t === 'x' ? typeof m.c !== 'string' || !m.c || m.c.length > TEXT_MAX : !KEYS.has(m.k)) return this.end(1008, 'bad key');
      if (!deps.keys?.()) return this.tellWarn('keys');
      if (this.btnQ >= QUEUE_BUTTONS_MAX) return this.end(CODE.helper, 'helper too slow');
      this.q.push(m.t === 'x' ? { k: 't', b: m.c } : { k: 'k', b: m.k }); this.btnQ++;
      this.pump();
    }
    tellWarn(why) { if (now() - this.warnAt > 2000) { this.warnAt = now(); this.send({ t: 'warn', why }); } }
    onRelease() {
      for (const b of ['l', 'r']) if (this.held[b]) { this.held[b] = false; this.q.push({ k: 'u', b }); this.btnQ++; }
      this.pump();
    }
    // ---- to the helper: one call in flight; what arrives meanwhile is merged (moves) or kept in order (buttons) ----
    pump() {
      if (this.busy || this.dead || !this.q.length) return;
      let cut = 0, typed = 0;
      while (cut < this.q.length && (!'tk'.includes(this.q[cut].k) || ++typed <= KEYS_PER_CALL)) cut++;
      const take = this.q.splice(0, cut); this.btnQ = this.q.filter((e) => e.k !== 'm' && e.k !== 'a').length;
      const ops = [];
      for (const e of take) {
        if (e.k === 'm') {
          // whole pixels / wheel units go out, the fraction waits for the next message (slow movement is never lost)
          const tx = this.cx + e.dx, ty = this.cy + e.dy, tv = this.cv + e.wy * WHEEL_UNIT, th = this.ch + e.wx * WHEEL_UNIT;
          const ix = Math.trunc(tx), iy = Math.trunc(ty), iv = Math.trunc(tv), ih = Math.trunc(th);
          this.cx = tx - ix; this.cy = ty - iy; this.cv = tv - iv; this.ch = th - ih;
          if (ix || iy) ops.push(['m', ix, iy]);
          if (iv || ih) ops.push(['w', iv, ih]);
        } else if (e.k === 'a') ops.push(['a', e.x, e.y, e.n]);
        else ops.push([e.k, e.b]);
      }
      if (!ops.length) return this.pump();
      this.busy = true; stats.calls++; stats.sent += ops.length;
      // (a phone that has left does nothing more: what it still had in the line is dropped, only its release goes through)
      serial(() => (this.dead ? null : deps.inject(ops, !!deps.admin?.(), !!deps.keys?.()))).then((r) => {
        try { deps.poke?.(); } catch {}
        if (r && r.blocked) this.tellWarn('admin');
      }, () => { this.end(CODE.helper, 'helper'); }).then(() => { this.busy = false; this.pump(); });
    }
    // ---- the end of a connection ----
    end(code, why, tell = true) {
      if (this.dead) return;
      this.dead = true;
      this.leavePre(); clearTimeout(this.authTimer);
      all.delete(this);
      const was = this.authed && active === this;
      if (was) active = null;
      // anything this phone held goes up, whatever else is in the line (the line is dropped: moves after a goodbye are not wanted)
      this.q = []; this.held = { l: false, r: false };
      if (this.authed) { leftAt = mono(); releaseCore(); }
      if (tell && !this.sock.destroyed) {
        try { this.sock.write(textFrame({ t: 'bye', why })); this.sock.end(closeFrame(code, why)); } catch {}
        const t = setTimeout(() => this.sock.destroy(), 400); t.unref?.();
      } else this.sock.destroy();
      if (was) { try { deps.notify?.('stop', { name: this.name, ip: this.ip, why }); } catch {} emit(); }
    }
  }
  // a release is retried once if the helper didn't answer (it has its own 3 s watchdog as well)
  function releaseCore() {
    serial(() => deps.release()).catch(() => new Promise((ok) => { const t = setTimeout(ok, 700); t.unref?.(); }).then(() => serial(() => deps.release())).catch(() => {}));
  }

  const watch = setInterval(() => {
    for (const c of all) if (!c.dead && c.authed && now() - c.lastRx > T.silentMs) c.end(CODE.silent, 'went quiet');
  }, Math.max(100, Math.min(500, T.silentMs / 5)));
  watch.unref?.();

  return {
    state, stats, serial,
    // src/remote.js, after its gates and the same-origin check. ctx: { ip, auth(k) -> {hash,name,id}|null }
    accept(req, sock, head, ctx) {
      const refuseHttp = (code, msg) => { try { sock.end(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch {} const t = setTimeout(() => sock.destroy(), 400); t.unref?.(); };
      const h = req.headers;
      const key = String(h['sec-websocket-key'] || '');
      if (req.method !== 'GET' || String(h.upgrade || '').toLowerCase() !== 'websocket' || !/(^|,)\s*upgrade\s*(,|$)/i.test(String(h.connection || ''))
        || h['sec-websocket-version'] !== '13' || !KEY_RE.test(key)) return refuseHttp(400, 'Bad Request');
      if (pre >= PRE_MAX || (preIp.get(ctx.ip) || 0) >= PRE_IP_MAX) return refuseHttp(503, 'Busy');
      sock.setNoDelay?.(true); sock.setTimeout?.(0);
      sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(key + GUID).digest('base64')}\r\n\r\n`);
      const c = new Conn(sock, ctx);
      if (head && head.length) c.onData(head);
      sock.resume?.();
    },
    // PHONE MOUSE switched off, a phone forgotten, the key changed, the link stopped: each of those lands here
    closeAll(code, why) { for (const c of [...all]) c.end(code, why); emit(); },
    setEnabled() { if (!deps.enabled()) this.closeAll(CODE.off, 'PHONE MOUSE was switched off on the laptop'); else emit(); },
    revalidate() { for (const c of [...all]) if (c.authed && !deps.valid(c.hash)) c.end(CODE.revoked, 'this phone was forgotten on the laptop'); },
    connected() { return all.size; },
    // a signed-in phone is here, or was a moment ago: no switch may go ON then (a button it held is let go only after it has left, and
    // that would finish a click on the switch). Strangers who never signed in don't count: they could block the switches for ever.
    busy() { return waiting > 0 || [...all].some((c) => c.authed) || mono() - leftAt < (T.coolMs ?? 10000); },
    stop(why = 'stopped on the laptop') { if (active) active.end(CODE.stopped, why); return state(); },
    // everything a hung or stopped session might have left held (also at HYPERSPACE exit)
    releaseNow() { releaseCore(); },
    CODE, WsError, Parser, frame, textFrame, closeFrame, KEY_RE, GUID,
  };
}

module.exports = create;
module.exports.create = create;
module.exports.CODE = CODE;
Object.assign(module.exports, { Parser, frame, textFrame, closeFrame, KEY_RE, GUID, KEYS }); // (src/phone-screen.js speaks the same small WebSocket)
module.exports.limits = { MAX_FRAME, MOVE_MAX, WHEEL_MAX, RATE, AUTH_MS, SILENT_MS };
