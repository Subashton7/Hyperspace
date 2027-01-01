// PHONE SCREEN (2026-12-22): the laptop's screen, live, on the phone's SCREEN page. This file is the laptop's side and holds every
// rule; core/Screen.cs only takes the pictures. Clicks and typing do NOT come in here: they go through PHONE MOUSE
// (src/phone-mouse.js) with its own switch, so PHONE SCREEN alone is look-only.
//
// The door: wss://<laptop>:7778/api/screen, opened by src/remote.js after the same gates as /api/mouse. The first message, within
// 3 s, is {t:"auth",k:<this phone's token>}. Only a TRUSTED phone's own token counts, and only while PHONE SCREEN is on in PHONE
// LINK on the laptop. Nothing a phone can call reads or changes that switch.
//
// From the phone (anything else closes the connection):
//   {t:"auth",k}   {t:"hb",n}   {t:"bye"}
//   {t:"view",v,mon,x,y,w,h,ow}   what it looks at: monitor, the part of it (0..1), how many pixels wide it can show; v = its number
//   {t:"ack",n}                   picture n is on the phone's screen
// To the phone:
//   {t:"ok",mons,control,keys}   {t:"secure"}   {t:"hb",n}   {t:"no"|"bye",why}
//   {t:"f",n,v,ow,oh,x,y,w,h} and right after it one binary message: the JPEG of just the part that changed
//
// Never a backlog: at most two pictures are on their way, so a slow connection gets fewer pictures, never old ones. Slow
// pictures get smaller; when the screen has been still for a moment the sharp one follows. Nothing is stored or logged.
'use strict';
const crypto = require('crypto');
const { Parser, textFrame, closeFrame, frame, KEY_RE, GUID, CODE } = require('./phone-mouse');

const MAX_FRAME = 512, AUTH_MS = 3000, SILENT_MS = 8000, PRE_MAX = 6, PRE_IP_MAX = 2;
const RATE = { burst: 120, perSec: 80 };
const IN_FLIGHT = 2, GAP_MS = 40, STILL_MS = 130, SECURE_MS = 800, SLOW_MS = 500, FAST_MS = 250;
const WAIT_MS = 60; // the helper holds on this long for something to change, so the answer to a tap comes the moment it is on the screen
const LEVELS = [{ q: 40, s: 0.5 }, { q: 50, s: 0.75 }, { q: 62, s: 1 }], TOP = LEVELS.length - 1;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// a binary message to the phone, any size
function binFrame(p) {
  let head;
  if (p.length < 126) head = Buffer.from([0x82, p.length]);
  else if (p.length < 65536) head = Buffer.from([0x82, 126, p.length >> 8, p.length & 255]);
  else { head = Buffer.alloc(10); head[0] = 0x82; head[1] = 127; head.writeBigUInt64BE(BigInt(p.length), 2); }
  return Buffer.concat([head, p]);
}

// deps: enabled() coreUp() valid(hash), list() grab(args) finish() -> Promise, control() keys(), awake(on), notify(kind, who), onState(state), timing
function create(deps) {
  const T = { authMs: AUTH_MS, silentMs: SILENT_MS, gap: GAP_MS, still: STILL_MS, ...(deps.timing || {}) };
  const all = new Set(), preIp = new Map();
  let active = null, pre = 0, leftAt = -1e12;
  const stats = { frames: 0, bytes: 0, same: 0 };
  const state = () => ({ enabled: !!deps.enabled(), helper: !!deps.coreUp(), who: active ? { name: active.name, ip: active.ip, since: active.since, id: active.id } : null });
  const emit = () => { try { deps.onState?.(state()); } catch {} };

  class Conn {
    constructor(sock, ctx) {
      this.sock = sock; this.ctx = ctx; this.ip = ctx.ip; this.parser = new Parser(MAX_FRAME);
      this.authed = false; this.dead = false; this.name = this.hash = this.id = ''; this.since = 0;
      this.tokens = RATE.burst; this.tokAt = this.lastRx = Date.now();
      this.view = null; this.again = false; this.n = 0; this.out = new Map(); this.busy = false; this.timer = null;
      this.level = TOP; this.good = 0; this.still = 0; this.refine = this.refined = false; this.fails = 0; this.secure = false; this.shotAt = 0;
      pre++; preIp.set(this.ip, (preIp.get(this.ip) || 0) + 1); this.pre = true;
      all.add(this);
      this.authTimer = setTimeout(() => this.end(1008, 'no key'), T.authMs); this.authTimer.unref?.();
      sock.on('data', (c) => this.onData(c));
      sock.on('error', () => this.end(1006, 'socket error', false));
      sock.on('close', () => this.end(1006, 'closed', false));
    }
    leavePre() {
      if (!this.pre) return;
      this.pre = false; pre--; clearTimeout(this.authTimer);
      const n = (preIp.get(this.ip) || 1) - 1; n > 0 ? preIp.set(this.ip, n) : preIp.delete(this.ip);
    }
    write(b) {
      if (this.dead || this.sock.destroyed) return;
      if (this.sock.writableLength > 4e6) return this.end(1013, 'phone not keeping up'); // (it says it got the pictures but doesn't take them)
      try { this.sock.write(b); } catch { this.end(1006, 'write failed', false); } }
    send(o) { this.write(textFrame(o)); }
    onData(chunk) {
      if (this.dead) return;
      let frames;
      try { frames = this.parser.push(chunk); } catch (e) { return this.end(e.closeCode || 1002, e.message); }
      for (const f of frames) {
        if (this.dead) return;
        const t = Date.now();
        this.tokens = Math.min(RATE.burst, this.tokens + ((t - this.tokAt) / 1000) * RATE.perSec); this.tokAt = t;
        if (--this.tokens < 0) return this.end(1008, 'too fast');
        if (f.op === 8) return this.end(1000, 'bye');
        if (f.op === 9) { if (this.sock.writableLength < 65536) this.write(frame(10, f.data)); continue; }
        if (f.op === 10) continue;
        this.lastRx = t;
        let m; try { m = JSON.parse(f.data.toString('utf8')); } catch { return this.end(1003, 'not json'); }
        if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string') return this.end(1003, 'bad message');
        this.onMessage(m);
      }
    }
    onMessage(m) {
      if (!this.authed) {
        if (m.t !== 'auth' || typeof m.k !== 'string' || m.k.length > 64) return this.end(1008, 'auth first');
        return this.signIn(m.k);
      }
      if (!deps.enabled()) return this.end(CODE.off, 'off'); // (read on every message, like PHONE MOUSE)
      switch (m.t) {
        case 'hb': return isNum(m.n) ? this.send({ t: 'hb', n: m.n }) : this.end(1008, 'bad heartbeat');
        case 'view': return this.onView(m);
        case 'ack': return this.onAck(m);
        case 'bye': return this.end(1000, 'bye');
        case 'auth': return;
        default: return this.end(1003, 'unknown message');
      }
    }
    signIn(k) {
      let who = null;
      try { who = this.ctx.auth(k); } catch {}
      if (!who) return this.refuse('key', 1008);
      this.leavePre();
      if (!deps.enabled()) return this.refuse('off', CODE.off);
      if (!deps.coreUp()) return this.refuse('helper', CODE.helper);
      if (active && !active.dead) {
        if (active.hash === who.hash) active.end(CODE.taken, 'this phone connected again');
        else return this.refuse('busy', CODE.busy);
      }
      this.authed = true; this.hash = who.hash; this.name = String(who.name || 'phone'); this.id = String(who.id || ''); this.since = Date.now();
      active = this;
      try { deps.awake?.(true); } catch {}
      try { deps.notify?.('start', { name: this.name, ip: this.ip }); } catch {}
      emit();
      deps.list().then((r) => this.send({ t: 'ok', v: 1, name: this.name, mons: r.mons, control: !!deps.control(), keys: !!deps.keys() }), (e) => this.helperFailed(e, true));
    }
    refuse(why, code) { this.send({ t: 'no', why }); this.end(code, why); }
    onView(m) {
      if (![m.v, m.mon, m.x, m.y, m.w, m.h, m.ow].every(isNum)) return this.end(1008, 'bad view');
      const w = clamp(m.w, 0.02, 1), h = clamp(m.h, 0.02, 1);
      this.view = { v: m.v, mon: clamp(Math.trunc(m.mon), 0, 15), w, h, x: clamp(m.x, 0, 1 - w), y: clamp(m.y, 0, 1 - h), ow: clamp(Math.round(m.ow), 160, 2560) };
      this.still = 0; this.refine = this.refined = false; this.again = this.busy; this.next(0);
    }
    onAck(m) {
      const o = this.out.get(m.n);
      if (!o) return;
      this.out.delete(m.n);
      const ms = Date.now() - o.at;
      if (!o.refine) {
        if (ms > SLOW_MS && this.level > 0) { this.level--; this.good = 0; }
        else if (ms < FAST_MS && o.bytes > 15000 && this.level < TOP && ++this.good >= 6) { this.level++; this.good = 0; }
      }
      this.next(0);
    }
    // the mouse or keyboard did something: look again soon, the answer is what the user is waiting for
    poke() { if (!this.view) return; if (this.busy) this.again = true; else if (this.still) { this.still = 0; this.next(0); } }
    next(ms) { // (never faster than one per gap, whoever asks)
      if (this.dead) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.shoot(), Math.max(ms, this.shotAt + T.gap - Date.now())); this.timer.unref?.();
    }
    async shoot() {
      if (this.dead || this.busy || !this.view || this.out.size >= IN_FLIGHT) return; // (an ack or the end of the shot under way comes back here)
      if (!deps.enabled()) return this.end(CODE.off, 'off');
      this.busy = true;
      this.shotAt = Date.now();
      const v = this.view, refine = this.refine, L = LEVELS[refine ? TOP : this.level], t0 = Date.now();
      let r = null, wait = T.gap;
      try {
        r = await deps.grab({ mon: v.mon, x: v.x, y: v.y, w: v.w, h: v.h, ow: Math.max(160, Math.round(v.ow * L.s)), q: L.q, full: this.n === 0 || this.secure, wait: WAIT_MS });
        this.fails = 0;
      } catch (e) { this.busy = false; return this.helperFailed(e); }
      this.busy = false;
      if (this.dead) return;
      if (r.secure) { if (!this.secure) this.send({ t: 'secure' }); this.secure = true; return this.next(SECURE_MS); }
      if (r.same) {
        stats.same++; this.still++; wait = r.fast ? 0 : T.still;
        if (this.still >= (r.fast ? 9 : 5) && this.level < TOP && !this.refine) { this.refine = true; this.refined = false; } // still for a moment: the sharp picture may take its time now
      } else {
        this.secure = false;
        const sharp = refine && !this.refined; // (the one sharp picture after a still moment: slow is fine, it doesn't count)
        if (sharp) this.refined = true;
        else { this.still = 0; if (r.w * r.h > r.ow * r.oh * 0.25) this.refine = this.refined = false; } // much is moving again: back to what the connection can carry
        const jpg = Buffer.from(r.jpg, 'base64'), n = ++this.n;
        this.out.set(n, { at: Date.now(), bytes: jpg.length, refine: sharp });
        stats.frames++; stats.bytes += jpg.length;
        this.write(Buffer.concat([textFrame({ t: 'f', n, v: v.v, ow: r.ow, oh: r.oh, x: r.x, y: r.y, w: r.w, h: r.h }), binFrame(jpg)]));
      }
      if (this.again) { this.again = false; wait = 0; } // (a tap or a zoom came while this one was being taken)
      this.next(Math.max(0, wait - (Date.now() - t0)));
    }
    helperFailed(e, first) {
      if (this.dead) return;
      if (/unknown command/.test(e?.message || '')) return this.refuse('old', CODE.helper); // (an older silent-admin copy of the helper is still running)
      if (first || ++this.fails >= 4 || !deps.coreUp()) return this.end(CODE.helper, 'helper');
      this.next(500);
    }
    end(code, why, tell = true) {
      if (this.dead) return;
      this.dead = true; clearTimeout(this.timer); this.leavePre(); clearTimeout(this.authTimer); all.delete(this);
      if (this.authed) leftAt = performance.now();
      const was = active === this; if (was) active = null;
      if (tell && !this.sock.destroyed) {
        try { this.sock.write(textFrame({ t: 'bye', why })); this.sock.end(closeFrame(code, why)); } catch {}
        const t = setTimeout(() => this.sock.destroy(), 400); t.unref?.();
      } else this.sock.destroy();
      if (!was) return;
      Promise.resolve().then(() => deps.finish()).catch(() => {});
      try { deps.awake?.(false); } catch {}
      try { deps.notify?.('stop', { name: this.name, ip: this.ip, why }); } catch {}
      emit();
    }
  }

  const watch = setInterval(() => { for (const c of all) if (c.authed && Date.now() - c.lastRx > T.silentMs) c.end(CODE.silent, 'went quiet'); }, Math.max(100, Math.min(1000, T.silentMs / 5)));
  watch.unref?.();

  return {
    state, stats,
    accept(req, sock, head, ctx) {
      const no = (code, msg) => { try { sock.end(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch {} const t = setTimeout(() => sock.destroy(), 400); t.unref?.(); };
      const h = req.headers, key = String(h['sec-websocket-key'] || '');
      if (req.method !== 'GET' || String(h.upgrade || '').toLowerCase() !== 'websocket' || !/(^|,)\s*upgrade\s*(,|$)/i.test(String(h.connection || ''))
        || h['sec-websocket-version'] !== '13' || !KEY_RE.test(key)) return no(400, 'Bad Request');
      if (pre >= PRE_MAX || (preIp.get(ctx.ip) || 0) >= PRE_IP_MAX) return no(503, 'Busy');
      sock.setNoDelay?.(true); sock.setTimeout?.(0);
      sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(key + GUID).digest('base64')}\r\n\r\n`);
      const c = new Conn(sock, ctx);
      if (head && head.length) c.onData(head);
      sock.resume?.();
    },
    poke() { active?.poke(); },
    closeAll(code, why) { for (const c of [...all]) c.end(code, why); emit(); },
    setEnabled() { if (!deps.enabled()) this.closeAll(CODE.off, 'PHONE SCREEN was switched off on the laptop'); else emit(); },
    revalidate() { for (const c of [...all]) if (c.authed && !deps.valid(c.hash)) c.end(CODE.revoked, 'this phone was forgotten on the laptop'); },
    connected() { return all.size; },
    // a signed-in phone is here, or was a moment ago: no switch may go ON then (a button it held is let go only after it has left, and
    // that would finish a click on the switch). Strangers who never signed in don't count: they could block the switches for ever.
    busy() { return [...all].some((c) => c.authed) || performance.now() - leftAt < (T.coolMs ?? 10000); },
    stop(why = 'stopped on the laptop') { active?.end(CODE.stopped, why); return state(); },
  };
}
module.exports = create;
module.exports.binFrame = binFrame;
