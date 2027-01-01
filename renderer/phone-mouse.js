// MOUSE on the phone (2026-12-07): this phone is a touchpad for the laptop's mouse. Needs PHONE MOUSE switched on in PHONE LINK
// on the laptop (off by default, and only the laptop can switch it); the rules live in src/phone-mouse.js.
//   Pad     one finger moves the pointer (gentle acceleration, speed slider), tap = left click, two-finger tap = right click,
//           two fingers drag = scroll (up/down and sideways, natural direction or not), double tap = double click,
//           tap then hold and drag = drag. HOLD keeps the left button down until tapped again. LEFT / RIGHT are real buttons
//           for the other thumb.
//   Link    one WebSocket to the laptop, the key in the first message (never in the address). Moves are merged, buttons are
//           never merged or reordered, and nothing is replayed after a reconnect. Leaving the page, hiding the app, locking
//           the phone: every held button is let go (the laptop lets go on its own too if the phone just goes quiet).
// Pad and Link are plain classes (no page needed): scripts/test-phone-mouse.js drives them with synthetic touches.
// No keyboard, no typing: this is the mouse only.
(() => {
  'use strict';
  const hypot = Math.hypot;

  // ================= the gesture recogniser =================
  const C = {
    SLOP: 6,        // px a finger may wander before it is "moving" (not a tap)
    TAP_MS: 250,    // a touch shorter than this, that didn't move, is a tap
    DOUBLE_MS: 320, // a second touch this soon after a tap is "tap then hold / double tap"
    DOUBLE_PX: 45,
    HOLD_MS: 380,   // second touch held this long without moving presses the button (drag)
    TWO_SLOP: 9,    // two fingers: px before it is a scroll (not a right-click tap)
    TAP2_MS: 320,
    BASE: 2.0,      // pointer px per finger px at speed 1 and a slow finger
    ACCEL: 0.6, VMAX: 2.5, // + up to 150% more for a fast flick (v in px/ms)
    SCROLL_PX: 30,  // finger px per wheel tick
    SNAP: 2.5,      // scroll: one direction this much stronger than the other wins
  };

  class Pad {
    // emit({k:'move',dx,dy}) | ({k:'scroll',wx,wy}) | ({k:'down'|'up',b:'l'|'r'}); speed(): 0.4..3, natural(): true|false
    constructor(emit, o = {}) {
      this.emit = emit; this.o = o;
      this.mode = 'idle'; this.one = null; this.two = null; this.lastTap = null; this.locked = false;
    }
    get speed() { const v = this.o.speed ? +this.o.speed() : 1; return v > 0 && v < 10 ? v : 1; }
    get natural() { return this.o.natural ? !!this.o.natural() : true; }
    _click(b) { this.emit({ k: 'down', b }); this.emit({ k: 'up', b }); }
    _press() { this.emit({ k: 'down', b: 'l' }); }
    _release() { this.emit({ k: 'up', b: 'l' }); }

    start(ts, t) {
      const n = ts.length;
      if (!n || this.mode === 'dead') return;
      if (n >= 3) return this._dead();
      if (this.mode === 'idle') {
        if (n === 2) { // (both fingers landed in the same event)
          const [a, b] = ts;
          this.mode = 'two'; this.lastTap = null;
          this.two = { ids: [a.id, b.id], t0: t, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, lt: t, tx: 0, ty: 0, scrolling: false };
          return;
        }
        const p = ts[0], lt = this.lastTap;
        const tapDrag = !!lt && t - lt.t <= C.DOUBLE_MS && hypot(p.x - lt.x, p.y - lt.y) <= C.DOUBLE_PX;
        this.lastTap = null;
        this.mode = 'one';
        this.one = { id: p.id, t0: t, x0: p.x, y0: p.y, lx: p.x, ly: p.y, lt: t, tx: 0, ty: 0, moved: false, drag: false, tapDrag };
      } else if (this.mode === 'one' && n === 2) {
        if (this.one.moved || this.one.drag) return; // a finger already moving the pointer: the second one is ignored
        // two fingers on the pad: a right-click tap or a scroll
        this.mode = 'two';
        const [a, b] = ts;
        this.two = { ids: [a.id, b.id], t0: this.one.t0, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, lt: t, tx: 0, ty: 0, scrolling: false };
        this.one = null;
      } else if (this.mode === 'two') this._dead(); // a third finger
    }

    move(ts, t) {
      if (this.mode === 'one') {
        const o = this.one, p = ts.find((x) => x.id === o.id);
        if (!p) return;
        const dx = p.x - o.lx, dy = p.y - o.ly, dt = t - o.lt;
        o.lx = p.x; o.ly = p.y; o.lt = t;
        if (!o.moved) {
          o.tx += dx; o.ty += dy;
          if (hypot(o.tx, o.ty) <= C.SLOP) return;
          o.moved = true;
          if (o.tapDrag && !o.drag) { o.drag = true; this._press(); } // tap, then touch down and drag: the button goes down first
          this._move(o.tx, o.ty, dt);
        } else this._move(dx, dy, dt);
      } else if (this.mode === 'two') {
        const w = this.two, a = ts.find((x) => x.id === w.ids[0]), b = ts.find((x) => x.id === w.ids[1]);
        if (!a || !b) return;
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, dx = cx - w.cx, dy = cy - w.cy, dt = t - w.lt;
        w.cx = cx; w.cy = cy; w.lt = t;
        if (!w.scrolling) {
          w.tx += dx; w.ty += dy;
          if (hypot(w.tx, w.ty) <= C.TWO_SLOP) return;
          w.scrolling = true;
          this._scroll(w.tx, w.ty, dt);
        } else this._scroll(dx, dy, dt);
      }
    }

    _move(dx, dy, dt) {
      const v = hypot(dx, dy) / Math.max(dt, 8);
      const g = this.speed * C.BASE * (1 + C.ACCEL * Math.min(v, C.VMAX));
      this.emit({ k: 'move', dx: Math.round(dx * g * 100) / 100, dy: Math.round(dy * g * 100) / 100 });
    }
    _scroll(dx, dy, dt) {
      if (Math.abs(dy) > C.SNAP * Math.abs(dx)) dx = 0; else if (Math.abs(dx) > C.SNAP * Math.abs(dy)) dy = 0;
      const v = hypot(dx, dy) / Math.max(dt, 8), g = (1 + 0.5 * Math.min(v, 2)) / C.SCROLL_PX;
      // wheel: up (away) is positive, right is positive. Natural = the page follows the fingers.
      const s = this.natural ? 1 : -1;
      this.emit({ k: 'scroll', wx: Math.round(-dx * g * s * 1000) / 1000, wy: Math.round(dy * g * s * 1000) / 1000 });
    }

    end(ts, t) {
      if (this.mode === 'one') {
        const o = this.one;
        if (ts.some((x) => x.id === o.id)) return; // (an ignored second finger lifted)
        this.one = null;
        if (o.drag) this._release(); // (the pad lets go of what IT pressed; if HOLD is on the link still counts the button as down)
        else if (!o.moved && t - o.t0 <= C.TAP_MS && !this.locked) { this._click('l'); this.lastTap = { t, x: o.x0, y: o.y0 }; }
        this.mode = ts.length ? 'dead' : 'idle';
      } else if (this.mode === 'two') {
        const w = this.two; this.two = null;
        if (!w.scrolling && t - w.t0 <= C.TAP2_MS) this._click('r');
        this.mode = ts.length ? 'dead' : 'idle';
      } else if (this.mode === 'dead' && !ts.length) this.mode = 'idle';
    }

    // timers: a second touch held still presses the button (tap-and-hold, then drag)
    poll(t) {
      const o = this.one;
      if (this.mode === 'one' && o.tapDrag && !o.moved && !o.drag && t - o.t0 >= C.HOLD_MS) { o.drag = true; this._press(); }
    }
    cancel() {
      const o = this.one; this.one = null; this.two = null; this.mode = 'idle'; this.lastTap = null;
      if (o && o.drag) this._release();
    }
    _dead() {
      const o = this.one; this.one = null; this.two = null; this.mode = 'dead';
      if (o && o.drag) this._release();
    }
    // HOLD: the left button stays down (drag windows, select text) until switched off
    setLock(on) {
      on = !!on;
      if (on === this.locked) return;
      this.locked = on;
      on ? this._press() : this._release();
    }
    // the page is leaving / hiding: everything this pad holds goes up
    releaseAll() {
      const o = this.one;
      if (o && o.drag) { o.drag = false; this._release(); }
      if (this.locked) { this.locked = false; this._release(); this.o.onLock?.(false); }
      this.one = null; this.two = null; this.mode = 'idle'; this.lastTap = null;
    }
  }

  // ================= the connection =================
  const HB_MS = 1000, DEAD_MS = 3500, MIN_GAP = 8, SEND_MAX = 250;
  const REASON = { 4001: 'off', 4002: 'key', 4003: 'stopped', 4004: 'busy', 4005: 'helper', 4006: 'net', 4008: 'net', 4009: 'stopped' };
  const RETRY = { net: [500, 1000, 2000, 3000], off: [4000], helper: [4000], busy: [3000] };

  class Link {
    // o: { url, key(): token, WS, onState(state, info), now(), timers { setTimeout, clearTimeout, setInterval, clearInterval } }
    constructor(o) {
      this.o = o; this.WS = o.WS || (typeof WebSocket !== 'undefined' ? WebSocket : null);
      const g = typeof window !== 'undefined' ? window : globalThis;
      this.tm = o.timers || { setTimeout: g.setTimeout.bind(g), clearTimeout: g.clearTimeout.bind(g), setInterval: g.setInterval.bind(g), clearInterval: g.clearInterval.bind(g) };
      this.now = o.now || (() => Date.now());
      this.state = 'closed'; this.want = false; this.ws = null; this.rtt = null; this.warn = null;
      this.tries = 0; this._reset();
    }
    _reset() { this.seq = 0; this.acc = { dx: 0, dy: 0, wx: 0, wy: 0 }; this.held = { l: 0, r: 0 }; this.lastSend = -1e9; this.flushT = null; this.hbN = 0; this.hbAt = 0; this.rx = 0; }
    _set(state, info) { if (this.state === state && !info) return; this.state = state; this.o.onState?.(state, info || {}); }
    get ready() { return this.state === 'ready'; }

    // the page is on screen: connect (and keep trying while it stays)
    show() { this.want = true; if (!this.ws) this._open(); }
    // the page left or the app went to the background: let go of everything, close politely, no reconnect
    hide() {
      this.want = false; this.tm.clearTimeout(this.retryT);
      this.releaseAll();
      this._drop('hidden', true);
      this._set('closed');
    }
    _open() {
      if (!this.WS || this.ws) return;
      const key = this.o.key?.();
      if (!key) return this._set('key');
      this._reset();
      this._set('connecting');
      let ws;
      try { ws = new this.WS(this.o.url); } catch { return this._fail('net'); }
      this.ws = ws; this.reason = null;
      ws.onopen = () => { if (this.ws === ws) ws.send(JSON.stringify({ t: 'auth', k: key, v: 1 })); };
      ws.onmessage = (e) => { if (this.ws === ws) this._msg(e.data); };
      ws.onerror = () => {};
      ws.onclose = (e) => { if (this.ws === ws) this._closed(e.code, ws); };
    }
    _msg(data) {
      let m; try { m = JSON.parse(data); } catch { return; }
      this.rx = this.now();
      if (m.t === 'ok') {
        this.tries = 0; this.warn = null;
        this.hbTimer = this.tm.setInterval(() => this._beat(), HB_MS);
        this._set('ready', { name: m.name, admin: !!m.admin, elevated: !!m.elevated, keys: !!m.keys });
        this._beat();
      } else if (m.t === 'hb') {
        if (m.n === this.hbN && this.hbAt) { const r = this.now() - this.hbAt; this.rtt = this.rtt == null ? r : Math.round(this.rtt * 0.6 + r * 0.4); this.o.onRtt?.(this.rtt); }
      } else if (m.t === 'no') this.reason = m.why;
      else if (m.t === 'bye') this.reason = this.reason || m.why;
      else if (m.t === 'warn') { this.warn = m.why; this.o.onWarn?.(m.why); }
    }
    _beat() {
      if (!this.ws || this.ws.readyState !== 1) return;
      if (this.now() - this.rx > (this.o.dead || DEAD_MS)) { return this._fail('net'); } // nothing back for 3.5 s: the connection is dead
      this.hbN++; this.hbAt = this.now();
      try { this.ws.send(JSON.stringify({ t: 'hb', n: this.hbN })); } catch {}
    }
    _closed(code, ws) {
      this._drop('', false);
      const why = REASON[code] || (this.reason === 'busy' ? 'busy' : this.reason === 'off' ? 'off' : this.reason === 'helper' ? 'helper' : this.reason === 'key' ? 'key' : 'net');
      this._fail(why);
    }
    _fail(why) {
      this._drop('', true);
      this._set(why);
      const list = RETRY[why];
      if (!this.want || !list) return;
      const wait = list[Math.min(this.tries++, list.length - 1)];
      this.tm.clearTimeout(this.retryT);
      this.retryT = this.tm.setTimeout(() => { if (this.want && !this.ws) this._open(); }, wait);
    }
    // drop the socket: nothing queued survives it (a button event is never replayed into a new session)
    _drop(why, close) {
      this.tm.clearInterval(this.hbTimer); this.tm.clearTimeout(this.flushT); this.flushT = null;
      const ws = this.ws; this.ws = null;
      this.acc = { dx: 0, dy: 0, wx: 0, wy: 0 }; this.held = { l: 0, r: 0 };
      if (ws && close) { try { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'bye' })); ws.close(1000, why); } catch {} }
    }
    // the user pressed RECONNECT
    retry() { if (!this.ws) { this.tries = 0; this.want = true; this._open(); } }

    // ---- what the pad says ----
    _out(o) { try { this.ws.send(JSON.stringify(o)); return true; } catch { return false; } }
    // movement and scroll: merged until it can go out; sent at most every 8 ms, and not at all while the socket is backed up
    move(dx, dy, wx = 0, wy = 0) {
      if (!this.ready) return;
      const a = this.acc; a.dx += dx; a.dy += dy; a.wx += wx; a.wy += wy;
      const wait = MIN_GAP - (this.now() - this.lastSend);
      if (wait <= 0) this.flush(); else if (!this.flushT) this.flushT = this.tm.setTimeout(() => { this.flushT = null; this.flush(); }, wait);
    }
    flush() {
      if (!this.ready || !this.ws) return;
      const a = this.acc;
      if (!a.dx && !a.dy && !a.wx && !a.wy) return;
      if (this.ws.bufferedAmount > 8192) { // the phone's own send queue is backed up: keep merging, try again shortly
        if (!this.flushT) this.flushT = this.tm.setTimeout(() => { this.flushT = null; this.flush(); }, 16);
        return;
      }
      const r2 = (v) => Math.round(v * 100) / 100;
      for (let n = 0; n < 40 && (a.dx || a.dy || a.wx || a.wy); n++) { // (a huge merged move goes out in pieces the laptop accepts)
        const c = (v, l) => Math.max(-l, Math.min(l, v));
        const dx = c(a.dx, SEND_MAX), dy = c(a.dy, SEND_MAX), wx = c(a.wx, 15), wy = c(a.wy, 15);
        a.dx -= dx; a.dy -= dy; a.wx -= wx; a.wy -= wy;
        this._out({ t: 'm', s: ++this.seq, dx: r2(dx), dy: r2(dy), wx: r2(wx), wy: r2(wy) });
      }
      a.dx = a.dy = a.wx = a.wy = 0;
      this.lastSend = this.now();
    }
    // ---- the SCREEN page (renderer/phone-screen.js): a place on monitor n (0..1), text, a named key ----
    place(x, y, n) {
      if (!this.ready) return;
      this.flush();
      const r = (v) => Math.round(Math.max(0, Math.min(1, v)) * 1e5) / 1e5;
      this._out({ t: 'a', s: ++this.seq, x: r(x), y: r(y), n });
    }
    text(str) {
      if (!this.ready) return;
      this.flush();
      let part = '';
      for (const ch of str) { if (part.length + ch.length > 60) { this._out({ t: 'x', s: ++this.seq, c: part }); part = ''; } part += ch; } // (never cuts an emoji in two)
      if (part) this._out({ t: 'x', s: ++this.seq, c: part });
    }
    key(k) { if (!this.ready) return; this.flush(); this._out({ t: 'k', s: ++this.seq, k }); }
    // buttons: several things may press the same one (LEFT, HOLD, a tap-drag): it goes down on the first and up on the last
    down(b) {
      if (!this.ready) return;
      if (this.held[b]++ > 0) return;
      this.flush();
      this._out({ t: 'b', s: ++this.seq, b, d: 1 });
    }
    up(b) {
      if (!this.ready || !this.held[b]) return;
      if (--this.held[b] > 0) return;
      this.flush();
      this._out({ t: 'b', s: ++this.seq, b, d: 0 });
    }
    releaseAll() {
      if (this.ready && this.ws && (this.held.l || this.held.r)) { this.flush(); this._out({ t: 'rel' }); }
      this.held = { l: 0, r: 0 };
    }
    // the one place a pad event becomes a message
    apply(e) {
      if (e.k === 'move') this.move(e.dx, e.dy);
      else if (e.k === 'scroll') this.move(0, 0, e.wx, e.wy);
      else if (e.k === 'down') this.down(e.b);
      else if (e.k === 'up') this.up(e.b);
    }
  }

  const api = { Pad, Link, C };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  window.PhoneMouse = api;

  // ================= the page =================
  const UI = window.PhoneUI;
  if (!UI?.addTab || !window.hs) return;
  const $ = (s, r = document) => r.querySelector(s);
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const PROBLEM = {
    off: ['PHONE MOUSE IS OFF', 'Turn it on on the laptop: PHONE LINK > PHONE MOUSE. It can only be switched on there, never from the phone.'],
    helper: ['THE LAPTOP\'S HELPER ISN\'T RUNNING', 'HyperCore, the part of HYPERSPACE that can move the mouse, isn\'t running on the laptop. Restart HYPERSPACE there.'],
    busy: ['ANOTHER PHONE IS CONTROLLING THE LAPTOP', 'Only one phone can drive the mouse at a time. This tries again by itself.'],
    key: ['THIS PHONE ISN\'T TRUSTED BY THE LAPTOP', 'Only a phone that is already paired (it has its own token) can use the mouse. Pair it again from PHONE LINK on the laptop.'],
    stopped: ['STOPPED ON THE LAPTOP', 'The laptop ended this mouse session (STOP, the switch, or this phone was forgotten).'],
    net: ['CAN\'T REACH THE LAPTOP\'S MOUSE', 'Is HYPERSPACE open on the laptop (and updated to the version that has PHONE MOUSE)? On the home Wi-Fi or Tailscale? This keeps trying.'],
    plain: ['NEEDS THE SECURE CONNECTION', 'The mouse only works over the encrypted address (the home screen app), never the plain one.'],
  };
  let speed = +store.get('hs-mouse-speed', 1), natural = store.get('hs-mouse-natural', true) !== false;
  if (!(speed >= 0.4 && speed <= 3)) speed = 1;

  UI.addTab('mouse', '⌖', 'MOUSE');
  const main = $('main');
  const sec = document.createElement('section');
  sec.className = 'page'; sec.dataset.page = 'mouse';
  sec.innerHTML = `<div class="ms-wrap" id="ms-wrap">
    <div class="ms-top"><b>MOUSE</b><span id="ms-st" role="status">CONNECTING…</span></div>
    <div class="ms-msg hidden" id="ms-msg"><b></b><span></span><button id="ms-retry">TRY AGAIN</button></div>
    <div class="ms-body">
      <div class="ms-pad no-swipe off" id="ms-pad" aria-label="touchpad"><i class="ms-dot" id="ms-dot"></i><div class="ms-hint">ONE FINGER MOVES · TAP CLICKS<br>TWO FINGERS SCROLL · TWO-FINGER TAP RIGHT-CLICKS<br>TAP, THEN HOLD AND DRAG TO DRAG</div></div>
      <div class="ms-btns">
        <button class="no-swipe" id="ms-l" data-b="l">LEFT</button>
        <button class="no-swipe" id="ms-hold" aria-pressed="false">HOLD</button>
        <button class="no-swipe" id="ms-r" data-b="r">RIGHT</button>
      </div>
    </div>
    <div class="ms-set">
      <label>SPEED <input type="range" id="ms-speed" class="no-swipe" min="0.4" max="3" step="0.1" aria-label="pointer speed"></label>
      <button id="ms-nat" class="no-swipe" aria-pressed="true">NATURAL SCROLL</button>
    </div></div>`;
  main.appendChild(sec);
  const pad = $('#ms-pad'), stEl = $('#ms-st'), msg = $('#ms-msg'), dot = $('#ms-dot'), hold = $('#ms-hold'), spd = $('#ms-speed'), nat = $('#ms-nat');
  spd.value = String(speed);
  const natDraw = () => { nat.setAttribute('aria-pressed', String(natural)); nat.textContent = natural ? 'NATURAL SCROLL: ON' : 'NATURAL SCROLL: OFF'; nat.classList.toggle('on', natural); };
  natDraw();

  const SECURE_OK = !hs.plain;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const link = new Link({
    url: `${proto}://${location.host}/api/mouse`, key: () => hs.key?.(),
    onState: (s, info) => show(s, info),
    onRtt: (r) => { if (link.ready) stEl.textContent = `LIVE · ${r} ms`; },
    onWarn: () => UI.toast('THAT WINDOW RUNS AS ADMIN · THE CLICK WAS BLOCKED · ALLOW IT IN PHONE LINK > PHONE MOUSE ON THE LAPTOP', true),
  });
  const padObj = new Pad((e) => { link.apply(e); if (e.k === 'down') flash(); }, { speed: () => speed, natural: () => natural, onLock: () => lockDraw(false) });
  function flash() { pad.classList.add('hit'); setTimeout(() => pad.classList.remove('hit'), 120); }
  function show(s, info = {}) {
    const ready = s === 'ready';
    pad.classList.toggle('off', !ready);
    for (const b of [$('#ms-l'), $('#ms-r'), hold]) { b.classList.toggle('dis', !ready); b.setAttribute('aria-disabled', String(!ready)); } // (not the disabled attribute: a touchend must always reach them)
    stEl.textContent = ready ? `LIVE · ${link.rtt == null ? '…' : link.rtt + ' ms'}` : s === 'connecting' ? 'CONNECTING…' : s === 'closed' ? '' : 'NOT CONNECTED';
    stEl.classList.toggle('bad', !ready && s !== 'connecting' && s !== 'closed');
    const p = PROBLEM[s];
    msg.classList.toggle('hidden', !p || !SECURE_OK);
    if (p && SECURE_OK) { msg.firstChild.textContent = p[0]; msg.children[1].textContent = p[1]; msg.querySelector('button').classList.toggle('hidden', s === 'busy' || s === 'net' || s === 'off' || s === 'helper'); }
    if (!ready) { padObj.releaseAll(); lockDraw(false); }
    $('#ms-ctl-st') && ($('#ms-ctl-st').textContent = ready ? 'LIVE' : '');
  }
  if (!SECURE_OK) { msg.classList.remove('hidden'); msg.firstChild.textContent = PROBLEM.plain[0]; msg.children[1].textContent = PROBLEM.plain[1]; msg.querySelector('button').classList.add('hidden'); stEl.textContent = 'NOT CONNECTED'; }
  $('#ms-retry').addEventListener('click', () => link.retry());

  // ---- touches on the pad ----
  const list = (e) => Array.from(e.targetTouches, (t) => ({ id: t.identifier, x: t.clientX, y: t.clientY }));
  const T = () => performance.now(); // (one clock for the touches and for poll())
  const ring = (t) => { const r = pad.getBoundingClientRect(); dot.style.transform = `translate(${t.clientX - r.left}px, ${t.clientY - r.top}px)`; dot.classList.add('on'); };
  pad.addEventListener('touchstart', (e) => { e.preventDefault(); padObj.start(list(e), T(e)); if (e.touches[0]) ring(e.touches[0]); }, { passive: false });
  pad.addEventListener('touchmove', (e) => { e.preventDefault(); padObj.move(list(e), T(e)); if (e.touches[0]) ring(e.touches[0]); }, { passive: false });
  const ended = (e) => { e.preventDefault(); padObj.end(list(e), T(e)); if (!e.targetTouches.length) dot.classList.remove('on'); };
  pad.addEventListener('touchend', ended, { passive: false });
  pad.addEventListener('touchcancel', (e) => { padObj.cancel(); dot.classList.remove('on'); }, { passive: false });
  // no zoom, no text selection, no callout, no context menu on the pad
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'contextmenu', 'selectstart', 'dragstart']) sec.addEventListener(ev, (e) => e.preventDefault());
  // the clock for "tap, then hold" (only runs while a finger is on the pad)
  setInterval(() => { if (padObj.mode === 'one') padObj.poll(performance.now()); }, 40);

  // ---- LEFT / RIGHT: real buttons for the other thumb ----
  for (const el of [$('#ms-l'), $('#ms-r')]) {
    let id = null;
    el.addEventListener('touchstart', (e) => { e.preventDefault(); if (id !== null || !link.ready) return; id = e.changedTouches[0].identifier; el.classList.add('down'); link.down(el.dataset.b); flash(); }, { passive: false });
    const up = (e) => { e.preventDefault(); if (id === null || ![...e.changedTouches].some((t) => t.identifier === id)) return; id = null; el.classList.remove('down'); link.up(el.dataset.b); };
    el.addEventListener('touchend', up, { passive: false }); el.addEventListener('touchcancel', up, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  // ---- HOLD: the left button stays down until tapped again ----
  function lockDraw(on) { hold.classList.toggle('on', on); hold.setAttribute('aria-pressed', String(on)); hold.textContent = on ? 'HOLDING · TAP TO DROP' : 'HOLD'; }
  hold.addEventListener('touchstart', (e) => { e.preventDefault(); }, { passive: false });
  hold.addEventListener('touchend', (e) => { e.preventDefault(); if (!link.ready) return; padObj.setLock(!padObj.locked); lockDraw(padObj.locked); }, { passive: false });
  hold.addEventListener('click', (e) => { if (e.detail === 0) { padObj.setLock(!padObj.locked); lockDraw(padObj.locked); } }); // (keyboard / assistive tap)
  spd.addEventListener('input', () => { speed = +spd.value; store.set('hs-mouse-speed', speed); });
  nat.addEventListener('click', () => { natural = !natural; store.set('hs-mouse-natural', natural); natDraw(); });

  // ---- coming and going: every held button is let go the moment this page isn't the one in front ----
  const on = () => UI.tab() === 'mouse' && !document.hidden;
  const sync = () => {
    document.body.classList.toggle('ms-on', UI.tab() === 'mouse');
    if (on() && SECURE_OK) link.show(); else { padObj.releaseAll(); lockDraw(false); link.hide(); }
  };
  addEventListener('hs-tab', sync);
  document.addEventListener('visibilitychange', sync);
  addEventListener('pagehide', () => { padObj.releaseAll(); link.hide(); });
  addEventListener('blur', () => { padObj.releaseAll(); lockDraw(false); });
  sync();

  // ---- CONTROL: one tap from there too ----
  const ctl = $('[data-page="control"]');
  if (ctl) {
    const card = document.createElement('div');
    card.className = 'card'; card.id = 'ms-ctl';
    card.innerHTML = '<div class="h">MOUSE <em id="ms-ctl-st"></em></div><div class="sub">Use this phone as the laptop\'s touchpad and mouse buttons. Needs PHONE MOUSE switched on in PHONE LINK on the laptop.</div><div class="btns"><button id="ms-open">OPEN TOUCHPAD</button></div>';
    ctl.insertBefore(card, ctl.firstChild);
    $('#ms-open').addEventListener('click', () => UI.show('mouse'));
  }
})();
