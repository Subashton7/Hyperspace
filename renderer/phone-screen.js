// SCREEN on the phone (2026-12-22): the laptop's screen, live, and your finger is the mouse. Needs PHONE SCREEN switched on in PHONE LINK
// on the laptop; clicking needs PHONE MOUSE too, typing needs KEYBOARD too (each only from the laptop). Rules: src/phone-screen.js.
//   Touch   tap = click right there · tap twice = double click · press and hold = right click · tap, then hold and drag = drag
//           one finger moves the picture when zoomed in · pinch = zoom · two fingers together = scroll
//   Zoom    the laptop is asked for just the part on show, in its real pixels, so small text gets sharp instead of blurry
//   Links   two: pictures (/api/screen) and clicks (/api/mouse, the same Link as the MOUSE page, with its never-a-stuck-button rules)
// Touch and Port are plain classes (no page needed): scripts/test-phone-screen.js drives them.
(() => {
  'use strict';
  const hypot = Math.hypot, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const C = { SLOP: 12, HOLD_MS: 550, DOUBLE_MS: 350, DOUBLE_PX: 40, PRESS_MS: 380, PINCH: 14, TWO: 10, SCROLL_PX: 28, SNAP: 2.5 };

  // ================= fingers -> what is meant =================
  class Touch {
    // emit: {k:'click',x,y,b,again} {k:'grab'|'drag'|'drop',x,y} {k:'pan',dx,dy} {k:'pinch',x,y,r,dx,dy} {k:'scroll',x,y,wx,wy}
    constructor(emit) { this.emit = emit; this.reset(); }
    reset() { this.mode = 'idle'; this.one = this.two = this.last = null; }
    start(ts, t) {
      if (this.mode === 'dead' || !ts.length) return;
      if (ts.length > 2) return this._dead();
      if (ts.length === 2) {
        if (this.mode === 'one' && this.one.grabbed) return; // (a second finger during a drag is ignored)
        const [a, b] = ts;
        this.one = this.last = null; this.mode = 'two';
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = hypot(a.x - b.x, a.y - b.y);
        this.two = { ids: [a.id, b.id], cx, cy, d, cx0: cx, cy0: cy, d0: d, kind: '' };
        return;
      }
      const p = ts[0], l = this.last;
      const again = l && t - l.t <= C.DOUBLE_MS && hypot(p.x - l.x, p.y - l.y) <= C.DOUBLE_PX ? l : null;
      this.last = null; this.mode = 'one';
      this.one = { id: p.id, x0: p.x, y0: p.y, x: p.x, y: p.y, t0: t, moved: false, grabbed: false, again };
    }
    move(ts) {
      if (this.mode === 'one') {
        const o = this.one, p = ts.find((q) => q.id === o.id); if (!p) return;
        const dx = p.x - o.x, dy = p.y - o.y;
        if (!o.moved && hypot(p.x - o.x0, p.y - o.y0) <= C.SLOP) return;
        o.x = p.x; o.y = p.y;
        if (!o.moved) { o.moved = true; if (o.again && !o.grabbed) this._grab(o); }
        if (o.grabbed) this.emit({ k: 'drag', x: p.x, y: p.y }); else this.emit({ k: 'pan', dx, dy });
      } else if (this.mode === 'two') {
        const w = this.two, a = ts.find((q) => q.id === w.ids[0]), b = ts.find((q) => q.id === w.ids[1]); if (!a || !b) return;
        const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, d = Math.max(1, hypot(a.x - b.x, a.y - b.y));
        if (!w.kind) {
          const spread = Math.abs(d - w.d0), slid = hypot(cx - w.cx0, cy - w.cy0);
          if (spread > C.PINCH && spread >= slid) w.kind = 'pinch'; else if (slid > C.TWO && slid > spread) w.kind = 'scroll'; else return;
        }
        let dx = cx - w.cx, dy = cy - w.cy;
        if (w.kind === 'pinch') this.emit({ k: 'pinch', x: cx, y: cy, r: d / w.d, dx, dy });
        else {
          if (Math.abs(dy) > C.SNAP * Math.abs(dx)) dx = 0; else if (Math.abs(dx) > C.SNAP * Math.abs(dy)) dy = 0;
          this.emit({ k: 'scroll', x: w.cx0, y: w.cy0, wx: -dx / C.SCROLL_PX, wy: dy / C.SCROLL_PX }); // (the page follows the fingers)
        }
        w.cx = cx; w.cy = cy; w.d = d;
      }
    }
    end(ts, t) {
      if (this.mode === 'one') {
        const o = this.one;
        if (ts.some((q) => q.id === o.id)) return;
        this.one = null;
        if (o.grabbed) this.emit({ k: 'drop', x: o.x, y: o.y });
        else if (!o.moved && !o.again && t - o.t0 >= C.HOLD_MS) this.emit({ k: 'click', x: o.x0, y: o.y0, b: 'r' }); // (let go before poll saw the hold)
        else if (!o.moved) { // every press shorter than a hold is a click: none may vanish
          const at = o.again || { x: o.x0, y: o.y0 }; // the second tap of a double click lands exactly on the first
          this.emit({ k: 'click', x: at.x, y: at.y, b: 'l', again: !!o.again });
          if (!o.again) this.last = { x: o.x0, y: o.y0, t };
        }
      }
      if (this.mode === 'two') this.two = null;
      this.mode = ts.length ? 'dead' : 'idle';
    }
    poll(t) { // (a finger that stays still)
      const o = this.one;
      if (this.mode !== 'one' || o.moved || o.grabbed) return;
      if (o.again) { if (t - o.t0 >= C.PRESS_MS) this._grab(o); }
      else if (t - o.t0 >= C.HOLD_MS) { this.one = null; this.mode = 'dead'; this.emit({ k: 'click', x: o.x0, y: o.y0, b: 'r' }); }
    }
    cancel() { const o = this.one; this.reset(); if (o && o.grabbed) this.emit({ k: 'drop', x: o.x, y: o.y }); }
    _grab(o) { o.grabbed = true; this.emit({ k: 'grab', x: o.again.x, y: o.again.y }); }
    _dead() { this.cancel(); this.mode = 'dead'; }
  }

  // ================= where the laptop's screen sits on the phone's =================
  class Port {
    constructor() { this.sw = this.sh = 1; this.mw = 16; this.mh = 9; this.z = 1; this.ox = this.oy = 0; }
    get bw() { return Math.min(this.sw, this.sh * this.mw / this.mh); }
    get w() { return this.bw * this.z; }
    get h() { return this.w * this.mh / this.mw; }
    get max() { return Math.max(4, this.mw * 2.5 / this.bw); }
    size(sw, sh) { const c = this.at(this.sw / 2, this.sh / 2, true); this.sw = Math.max(1, sw); this.sh = Math.max(1, sh); this.center(c.x, c.y); }
    monitor(mw, mh) { this.mw = mw; this.mh = mh; this.fit(); }
    fit() { this.z = 1; this.ox = this.oy = 0; this._keep(); }
    center(x, y) { this.z = clamp(this.z, 1, this.max); this.ox = this.sw / 2 - x * this.w; this.oy = this.sh / 2 - y * this.h; this._keep(); }
    pan(dx, dy) { this.ox += dx; this.oy += dy; this._keep(); }
    zoom(r, x, y) { const u = (x - this.ox) / this.w, v = (y - this.oy) / this.h; this.z = clamp(this.z * r, 1, this.max); this.ox = x - u * this.w; this.oy = y - v * this.h; this._keep(); }
    _keep() {
      this.ox = this.w <= this.sw ? (this.sw - this.w) / 2 : clamp(this.ox, this.sw - this.w, 0);
      this.oy = this.h <= this.sh ? (this.sh - this.h) / 2 : clamp(this.oy, this.sh - this.h, 0);
    }
    // a point on the phone -> 0..1 on the laptop's screen (null beside the picture, unless loose)
    at(px, py, loose) {
      const x = (px - this.ox) / this.w, y = (py - this.oy) / this.h;
      if (!loose && (x < 0 || x > 1 || y < 0 || y > 1)) return null;
      return { x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
    }
    // the part on show, and how many pixels wide it is worth asking for
    region(dpr) {
      const x = clamp(-this.ox / this.w, 0, 1), y = clamp(-this.oy / this.h, 0, 1), w = Math.min(1 - x, this.sw / this.w), h = Math.min(1 - y, this.sh / this.h);
      const whole = this.z < 1.02;
      return { whole, x: whole ? 0 : x, y: whole ? 0 : y, w: whole ? 1 : w, h: whole ? 1 : h, ow: Math.round(Math.min(1920, (whole ? this.w : w * this.w) * dpr)) };
    }
  }

  // what was typed into the box since last time: how many letters to take back, and what to add (autocorrect and dictation change earlier letters too)
  function typed(was, now) {
    const a = Array.from(was), b = Array.from(now); let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    return { back: a.length - i, add: b.slice(i).join('') };
  }

  const api = { Touch, Port, typed, C };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  window.PhoneScreen = api;

  // ================= the page =================
  const UI = window.PhoneUI, PM = window.PhoneMouse;
  if (!UI?.addTab || !window.hs || !PM) return;
  const $ = (s, r = document) => r.querySelector(s);
  const PROBLEM = {
    off: ['PHONE SCREEN IS OFF', 'Turn it on on the laptop: PHONE LINK > PHONE SCREEN. It can only be switched on there, never from the phone.'],
    helper: ['THE LAPTOP CAN\'T SHOW ITS SCREEN', 'HyperCore, the helper that takes the picture, isn\'t running or is still the old version. Restart HYPERSPACE on the laptop.'],
    busy: ['ANOTHER PHONE IS WATCHING', 'Only one phone can watch the screen at a time. This tries again by itself.'],
    key: ['THIS PHONE ISN\'T TRUSTED BY THE LAPTOP', 'Pair it again from PHONE LINK on the laptop.'],
    stopped: ['STOPPED ON THE LAPTOP', 'The laptop ended this session.'],
    net: ['CAN\'T REACH THE LAPTOP', 'Is it awake, with HYPERSPACE running? Away from home, is Tailscale on? This keeps trying.'],
    plain: ['NEEDS THE SECURE CONNECTION', 'The screen only comes over the encrypted address (the home screen app) or Tailscale.'],
    secure: ['WINDOWS IS LOCKED OR ASKING FOR PERMISSION', 'The lock screen and admin prompts can only be answered at the laptop. The picture comes back by itself.'],
  };
  UI.addTab('screen', '▭', 'SCREEN');
  const sec = document.createElement('section');
  sec.className = 'page'; sec.dataset.page = 'screen';
  const K = (k, t, name) => `<button class="no-swipe" data-key="${k}"${name ? ` aria-label="${name}"` : ''}>${t}</button>`;
  sec.innerHTML = `<div class="sc-wrap" id="sc-wrap">
    <div class="sc-stage no-swipe" id="sc-stage" aria-label="the laptop's screen"><canvas id="sc-cv"></canvas><i class="sc-ring" id="sc-ring"></i>
      <div class="sc-msg hidden" id="sc-msg"><b></b><span></span><button id="sc-retry">TRY AGAIN</button></div></div>
    <div class="sc-keys hidden" id="sc-keys">
      <input id="sc-type" class="no-swipe" type="text" placeholder="TYPE HERE, IT APPEARS ON THE LAPTOP" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="enter" aria-label="type on the laptop">
      <div class="sc-row no-swipe">${K('esc', 'ESC')}${K('tab', 'TAB')}${K('back', '⌫', 'backspace')}${K('del', 'DEL')}${K('enter', '⏎', 'enter')}${K('left', '←', 'left')}${K('up', '↑', 'up')}${K('down', '↓', 'down')}${K('right', '→', 'right')}${K('all', 'ALL')}${K('copy', 'COPY')}${K('cut', 'CUT')}${K('paste', 'PASTE')}${K('undo', 'UNDO')}${K('save', 'SAVE')}${K('home', 'HOME')}${K('end', 'END')}${K('pgup', 'PG↑', 'page up')}${K('pgdn', 'PG↓', 'page down')}${K('alttab', 'ALT+TAB')}${K('win', 'WIN')}</div></div>
    <div class="sc-bar"><button class="no-swipe" id="sc-back" aria-label="back">‹</button><span id="sc-st" role="status"></span>
      <button class="no-swipe hidden" id="sc-mon">SCREEN 1</button><button class="no-swipe" id="sc-fit">WHOLE</button><button class="no-swipe" id="sc-kb" aria-pressed="false">KEYBOARD</button></div></div>`;
  $('main').appendChild(sec);
  const stage = $('#sc-stage'), cv = $('#sc-cv'), g = cv.getContext('2d', { alpha: false }), stEl = $('#sc-st'), msg = $('#sc-msg'), ring = $('#sc-ring'), type = $('#sc-type'), keysBox = $('#sc-keys'), kbBtn = $('#sc-kb'), monBtn = $('#sc-mon');

  const port = new Port(), OK = !hs.plain, root = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/`;
  let mons = [], mon = 0, control = false, keysOn = false, secure = false, lastAt = null;
  // two pictures: the whole screen, and on top of it the sharp part the user is zoomed into
  const layer = () => ({ cv: document.createElement('canvas'), reg: null });
  let base = layer(), tile = layer();
  const dpr = () => Math.min(3, window.devicePixelRatio || 1);

  let drawT = 0;
  const redraw = () => { if (!drawT) drawT = requestAnimationFrame(() => { drawT = 0; draw(); }); };
  function draw() {
    const d = dpr(), W = Math.round(port.sw * d), H = Math.round(port.sh * d);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    for (const l of [base, tile]) {
      if (!l.reg || (l === tile && port.z < 1.02)) continue;
      g.drawImage(l.cv, (port.ox + l.reg.x * port.w) * d, (port.oy + l.reg.y * port.h) * d, l.reg.w * port.w * d, l.reg.h * port.h * d);
    }
  }

  // ---- the pictures ----
  class ScreenLink extends PM.Link {
    _msg(data) {
      if (typeof data !== 'string') { this.rx = this.now(); const f = this.meta; this.meta = null; if (f) picture(f, data, this.ws); return; }
      let m; try { m = JSON.parse(data); } catch { return; }
      if (m.t === 'f') { this.rx = this.now(); this.meta = m; return; }
      if (m.t === 'secure') { this.rx = this.now(); secure = true; return show(); }
      if (m.t === 'ok') {
        mons = Array.isArray(m.mons) && m.mons.length ? m.mons : [[1920, 1080]]; control = !!m.control; keysOn = !!m.keys; secure = false;
        mon = Math.min(mon, mons.length - 1); views.clear(); asked = '';
        const same = port.mw === mons[mon][0] && port.mh === mons[mon][1];
        if (!same) port.monitor(...mons[mon]);
      }
      super._msg(data);
    }
    view(o) { return this.ready && this._out(o); }
  }
  const views = new Map(); let vn = 0, asked = '', askT = 0, askedAt = 0;
  let line = Promise.resolve();
  function picture(f, data, ws) {
    line = line.then(async () => {
      if (link.ws !== ws) return; // (from a connection that is gone)
      const v = views.get(f.v); if (!v) return;
      let bmp = null; try { bmp = await createImageBitmap(new Blob([data], { type: 'image/jpeg' })); } catch {}
      if (link.ws !== ws) return;
      if (bmp && v.mon === mon) {
        const l = v.whole ? base : tile;
        if (f.w === f.ow && f.h === f.oh && (l.cv.width !== f.ow || l.cv.height !== f.oh)) { l.cv.width = f.ow; l.cv.height = f.oh; }
        if (l.cv.width === f.ow && l.cv.height === f.oh) { l.cv.getContext('2d').drawImage(bmp, f.x, f.y); l.reg = v; }
        if (secure) { secure = false; show(); }
        redraw();
      }
      bmp?.close?.();
      link.view({ t: 'ack', n: f.n });
    }).catch(() => {});
  }
  // tell the laptop what is on show; while fingers move, at most every 120 ms
  function ask(force) {
    if (!link.ready) return;
    const r = port.region(dpr()), key = [mon, r.x.toFixed(4), r.y.toFixed(4), r.w.toFixed(4), r.h.toFixed(4), r.ow].join();
    if (key === asked && !force) return;
    clearTimeout(askT);
    const wait = 120 - (performance.now() - askedAt);
    if (wait > 0 && !force) { askT = setTimeout(ask, wait); return; }
    asked = key; askedAt = performance.now(); vn++;
    views.set(vn, { ...r, mon }); if (views.size > 40) views.delete(views.keys().next().value);
    const p = (n) => Math.round(n * 1e5) / 1e5;
    link.view({ t: 'view', v: vn, mon, x: p(r.x), y: p(r.y), w: p(r.w), h: p(r.h), ow: Math.max(160, r.ow) });
  }

  const link = new ScreenLink({
    url: root + 'screen', key: () => hs.key?.(), dead: 9000,
    WS: function (url) { const w = new WebSocket(url); w.binaryType = 'arraybuffer'; return w; },
    onState: (s) => { if (s === 'ready') { ask(true); if (control) hand.show(); } else { hand.hide(); link.meta = null; } show(); },
    onRtt: () => { if (link.ready) status(); },
  });
  // ---- the hand: clicks and keys ----
  const hand = new PM.Link({
    url: root + 'mouse', key: () => hs.key?.(),
    onState: (s, info) => { if (s === 'ready') keysOn = !!info.keys; else touch.cancel(); show(); },
    onWarn: (w) => UI.toast(w === 'admin' ? 'THAT WINDOW RUNS AS ADMIN · BLOCKED · ALLOW IT IN PHONE LINK > PHONE MOUSE ON THE LAPTOP' : w === 'keys' ? 'TYPING IS OFF · TURN ON KEYBOARD IN PHONE LINK ON THE LAPTOP' : 'PHONE SCREEN IS OFF ON THE LAPTOP', true),
  });
  function status() {
    const s = link.state;
    stEl.textContent = !OK ? 'OFFLINE' : s === 'ready' ? (!control ? 'LOOK ONLY' : hand.ready ? `LIVE · ${link.rtt == null ? '…' : link.rtt + ' ms'}` : 'LIVE · NO CLICKS YET') : s === 'connecting' ? 'JOINING…' : s === 'closed' ? '' : 'OFFLINE';
    stEl.classList.toggle('bad', s !== 'ready' && s !== 'connecting' && s !== 'closed');
  }
  function show() {
    status();
    const why = !OK ? 'plain' : secure && link.ready ? 'secure' : link.state, p = PROBLEM[why];
    msg.classList.toggle('hidden', !p);
    if (p) { msg.children[0].textContent = p[0]; msg.children[1].textContent = p[1]; msg.children[2].classList.toggle('hidden', !['key', 'stopped'].includes(why)); }
    stage.classList.toggle('off', !link.ready || secure);
    monBtn.classList.toggle('hidden', mons.length < 2); monBtn.textContent = `SCREEN ${mon + 1}`;
    if (!hand.ready || !keysOn) closeKeys();
  }

  // ---- fingers ----
  const blip = (x, y, right) => { ring.style.transform = `translate(${x}px, ${y}px)`; ring.className = 'sc-ring'; void ring.offsetWidth; ring.className = `sc-ring go${right ? ' right' : ''}`; };
  let told = 0;
  const canTouch = () => { if (hand.ready && !secure) return true; if (link.ready && !control && Date.now() - told > 4000) { told = Date.now(); UI.toast('LOOK ONLY · TO CLICK, TURN ON PHONE MOUSE IN PHONE LINK ON THE LAPTOP', true); } return false; };
  let dragging = false, dragTo = null, dragT = 0;
  const dragSend = () => { clearTimeout(dragT); dragT = 0; if (dragTo) { hand.place(dragTo.x, dragTo.y, mon); dragTo = null; } };
  const touch = new Touch((e) => {
    if (e.k === 'pan') { port.pan(e.dx, e.dy); redraw(); return ask(); }
    if (e.k === 'pinch') { port.zoom(e.r, e.x, e.y); port.pan(e.dx, e.dy); redraw(); return ask(); }
    if (e.k === 'drag') { if (dragging) { dragTo = port.at(e.x, e.y, true); if (!dragT) dragT = setTimeout(dragSend, 16); } return; }
    if (e.k === 'drop') { if (dragging) { dragging = false; dragSend(); hand.up('l'); } return; }
    if (!canTouch()) return;
    const p = port.at(e.x, e.y); if (!p) return; // (beside the picture)
    if (e.k !== 'scroll') lastAt = p;
    hand.place(p.x, p.y, mon);
    if (e.k === 'click') { hand.down(e.b); hand.up(e.b); blip(e.x, e.y, e.b === 'r'); }
    else if (e.k === 'grab') { dragging = true; hand.down('l'); blip(e.x, e.y); }
    else if (e.k === 'scroll') hand.move(0, 0, e.wx, e.wy);
  });
  const list = (e) => { const r = stage.getBoundingClientRect(); return Array.from(e.targetTouches, (t) => ({ id: t.identifier, x: t.clientX - r.left, y: t.clientY - r.top })); };
  const onStage = (f) => (e) => { if (e.target.closest?.('#sc-msg')) return; e.preventDefault(); f(e); };
  // the ring shows under the finger at once, before the laptop has answered
  stage.addEventListener('touchstart', onStage((e) => { const l = list(e); touch.start(l, performance.now()); if (l.length === 1 && hand.ready && !secure && port.at(l[0].x, l[0].y)) { ring.style.transform = `translate(${l[0].x}px, ${l[0].y}px)`; ring.className = 'sc-ring press'; } else ring.className = 'sc-ring'; }), { passive: false });
  stage.addEventListener('touchmove', onStage((e) => { touch.move(list(e)); if (touch.mode !== 'one' || touch.one?.moved) ring.classList.remove('press'); }), { passive: false });
  stage.addEventListener('touchend', onStage((e) => { touch.end(list(e), performance.now()); ring.classList.remove('press'); }), { passive: false });
  stage.addEventListener('touchcancel', () => { touch.cancel(); ring.classList.remove('press'); });
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'contextmenu', 'dragstart']) sec.addEventListener(ev, (e) => e.preventDefault());
  setInterval(() => { if (touch.mode === 'one') touch.poll(performance.now()); }, 40);

  // ---- the bar ----
  // (acts on touchend without the browser's own click, so a key never takes the focus out of the typing box)
  const press = (el, f) => { el.addEventListener('touchend', (e) => { e.preventDefault(); f(); }, { passive: false }); el.addEventListener('click', f); };
  press($('#sc-fit'), () => { port.fit(); redraw(); ask(); });
  press(monBtn, () => { if (mons.length < 2) return; mon = (mon + 1) % mons.length; base = layer(); tile = layer(); port.monitor(...mons[mon]); redraw(); ask(true); show(); });
  press($('#sc-back'), () => UI.show('hub'));
  $('#sc-retry').addEventListener('click', () => link.retry());

  // ---- typing ----
  let was = '';
  const clearType = () => { type.value = was = ''; };
  function closeKeys() { if (keysBox.classList.contains('hidden')) return; keysBox.classList.add('hidden'); kbBtn.classList.remove('on'); kbBtn.setAttribute('aria-pressed', 'false'); clearType(); type.blur(); requestAnimationFrame(fitStage); }
  kbBtn.addEventListener('click', () => { // (a real click: iPhone only opens its keyboard from one)
    if (!keysBox.classList.contains('hidden')) return closeKeys();
    if (!control || !hand.ready) return UI.toast('TO TYPE, TURN ON PHONE MOUSE AND KEYBOARD IN PHONE LINK ON THE LAPTOP', true);
    if (!keysOn) return UI.toast('TYPING IS OFF · TURN ON KEYBOARD IN PHONE LINK ON THE LAPTOP', true);
    keysBox.classList.remove('hidden'); kbBtn.classList.add('on'); kbBtn.setAttribute('aria-pressed', 'true'); clearType(); type.focus(); fitStage();
  });
  type.addEventListener('input', () => { const d = typed(was, type.value); was = type.value; for (let i = 0; i < d.back; i++) hand.key('back'); if (d.add) hand.text(d.add); });
  type.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); hand.key('enter'); clearType(); }
    else if (e.key === 'Backspace' && !type.value) { e.preventDefault(); hand.key('back'); }
  });
  type.addEventListener('blur', clearType); // (nothing typed stays on the phone's page)
  // (the row scrolls sideways: a finger that moved was scrolling, not pressing)
  let rowX = null;
  keysBox.addEventListener('touchstart', (e) => { rowX = e.touches[0]?.clientX ?? null; }, { passive: true });
  for (const b of keysBox.querySelectorAll('[data-key]')) {
    b.addEventListener('mousedown', (e) => e.preventDefault());
    const hit = () => { hand.key(b.dataset.key); clearType(); b.classList.add('down'); setTimeout(() => b.classList.remove('down'), 120); };
    b.addEventListener('touchend', (e) => { e.preventDefault(); if (rowX != null && Math.abs(e.changedTouches[0].clientX - rowX) < 10) hit(); }, { passive: false });
    b.addEventListener('click', hit);
  }

  // ---- size: turning the phone, the phone's keyboard coming up ----
  function fitStage() {
    const vv = window.visualViewport, kb = vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0;
    sec.style.setProperty('--kb', `${Math.round(kb)}px`); sec.classList.toggle('typing', kb > 80);
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    port.size(r.width, r.height);
    if (kb > 80 && port.z > 1.02 && lastAt) port.center(lastAt.x, lastAt.y); // (what the user is typing into stays in sight)
    redraw(); ask();
  }
  new ResizeObserver(fitStage).observe(stage);
  window.visualViewport?.addEventListener('resize', fitStage);
  window.visualViewport?.addEventListener('scroll', fitStage);

  // ---- coming and going: not in front = no picture, no clicks, every button let go ----
  const sync = () => {
    const here = UI.tab() === 'screen';
    document.body.classList.toggle('sc-on', here);
    if (here && !document.hidden && OK) { fitStage(); link.show(); }
    else { touch.cancel(); dragging = false; closeKeys(); hand.hide(); link.hide(); }
    if (!here) { base = layer(); tile = layer(); redraw(); } // (the last picture doesn't stay behind)
    show();
  };
  addEventListener('hs-tab', sync);
  document.addEventListener('visibilitychange', sync);
  addEventListener('pagehide', () => { touch.cancel(); hand.hide(); link.hide(); });
  sync();

  const ctl = $('[data-page="control"]');
  if (ctl) {
    const card = document.createElement('div');
    card.className = 'card'; card.id = 'sc-ctl';
    card.innerHTML = '<div class="h">SCREEN</div><div class="sub">See the laptop\'s screen here and click on it with your finger. Needs PHONE SCREEN switched on in PHONE LINK on the laptop.</div><div class="btns"><button id="sc-open">OPEN THE SCREEN</button></div>';
    ctl.insertBefore(card, ctl.firstChild);
    $('#sc-open').addEventListener('click', () => UI.show('screen'));
  }
})();
