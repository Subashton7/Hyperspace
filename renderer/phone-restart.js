// RESTART and POWER OFF for the laptop, on the phone (2026-12-25). The rules are on the laptop: src/laptop-power.js.
//   OPERATIONS > POWER: tap -> a sheet that says what happens -> hold the button 1.2 s -> the laptop counts down 15 s -> it goes.
//   The countdown with STOP shows on every page of the phone app, also when the watch started it.
// Its own door on the laptop (POST /api/power): only this phone's own token opens it, never the pairing key. The one-use id is asked
// for when the finger goes down and sent back when the hold is complete; let go early and it is taken back.
(() => {
  const UI = window.PhoneUI;
  if (!UI || !window.hs || hs.plain) return;
  const HOLD_MS = 1200, COUNT_S = 15;
  const css = document.createElement('style');
  css.textContent = `.pr-card .btns button{min-height:52px}.pr-card .sub{white-space:normal;line-height:1.45;margin-top:8px;color:var(--g-mid)}
.pr-lay{position:fixed;inset:0;z-index:40;display:flex;flex-direction:column;justify-content:flex-end;background:rgba(0,4,0,.78)}.pr-lay.full{justify-content:center;background:#000400}
.pr-box{max-height:100%;overflow-y:auto;scrollbar-width:none;padding:20px 20px calc(20px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--amber);background:#000a04}.pr-lay.full .pr-box{border:0;background:none;text-align:center}
.pr-box h2{margin:0;font:800 20px/1.25 var(--display);letter-spacing:1px;color:var(--amber)}
.pr-box ul{margin:16px 0 0;padding:0;list-style:none}.pr-box li{position:relative;margin:0 0 12px;padding-left:18px;font-size:15px;line-height:1.45;color:#d8ffe6}.pr-box li::before{content:'';position:absolute;left:0;top:.55em;width:7px;height:7px;background:var(--g-mid)}
.pr-box p{margin:12px 0 0;font-size:15px;line-height:1.5;color:#d8ffe6}
.pr-hold,.pr-stop,.pr-back{position:relative;display:block;width:100%;overflow:hidden;font:800 16px var(--display);letter-spacing:2px;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.pr-hold{min-height:64px;margin-top:18px;border:1px solid var(--amber);color:#fff3c4;touch-action:none}.pr-hold i{position:absolute;inset:0;background:rgba(255,196,0,.42);transform:scaleX(0);transform-origin:left}.pr-hold.on i{transform:scaleX(1);transition:transform ${HOLD_MS}ms linear}.pr-hold span{position:relative}
.pr-back{min-height:52px;margin-top:10px;border:1px solid var(--edge);color:var(--g-hot);font-weight:500;font-size:13px}
.pr-lay.full .pr-back{margin-top:28px}
.pr-stop{min-height:84px;margin-top:30px;background:var(--g);color:#001a08;font-size:26px;letter-spacing:8px;box-shadow:0 0 22px rgba(0,255,110,.35)}
.pr-num{font:800 104px/1 var(--display);color:#fff3c4;text-shadow:0 0 26px rgba(255,196,0,.55);margin:26px 0 4px}.pr-msg{min-height:1.5em;color:#ffb3c1!important}`;
  document.head.appendChild(css);

  const lay = document.createElement('div');
  lay.className = 'pr-lay hidden no-swipe'; lay.id = 'pr-lay'; lay.setAttribute('role', 'dialog'); lay.setAttribute('aria-modal', 'true');
  document.body.appendChild(lay);
  const $ = (s) => lay.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const S = { view: '', kind: '', by: '', until: 0, mine: false, timer: null, hold: null, auto: null };
  const verb = (k) => (k === 'off' ? 'POWER OFF' : 'RESTART');

  // ---------------- talking to the laptop ----------------
  async function ask(body) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
    try {
      const r = await fetch('/api/power', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HS-Key': hs.key?.() || '' }, body: JSON.stringify(body), signal: c.signal, cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j;
      return { ok: false, m: r.status === 404 ? 'Update HYPERSPACE on the laptop first.' : r.status === 403 ? 'Only a phone in TRUSTED PHONES can do this. Pair this phone again.' : r.status === 429 ? 'Too many wrong keys. Try again in 15 minutes.' : 'The laptop doesn\'t know this phone any more.' };
    } catch { return { ok: false, net: true, m: 'The laptop doesn\'t answer.' }; } finally { clearTimeout(t); }
  }

  // ---------------- what is on the screen ----------------
  function shut() { letGo(true); clearInterval(S.timer); S.timer = null; S.view = ''; lay.className = 'pr-lay hidden no-swipe'; lay.replaceChildren(); }
  function put(view, full, ...kids) {
    letGo(true); clearInterval(S.timer); S.timer = null; S.view = view;
    const box = el('div', 'pr-box'); box.append(...kids); lay.replaceChildren(box); lay.className = `pr-lay no-swipe${full ? ' full' : ''}`;
  }
  const button = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };

  // the explaining sheet
  function sheet(kind) {
    if (!UI.up()) return UI.toast('LAPTOP NOT CONNECTED', true);
    if (S.view === 'count' || S.view === 'now') return;
    const off = kind === 'off', ul = el('ul'), li = (t) => ul.append(el('li', '', t));
    li('The laptop counts down 15 seconds. You can stop it here, on the laptop and on your watch.');
    li('Your programs are closed. One with unsaved work can hold it back: then Windows asks on the laptop.');
    if (off) li('This phone can\'t switch it on again. That takes the power button on the laptop.');
    li(`${off ? 'After switching it on' : 'After the restart'}, sign in to Windows on the laptop. HYPERSPACE only runs after that, so this phone has no link until then.`);
    if (S.auto === false) li('HYPERSPACE doesn\'t start by itself on this laptop: open it after signing in.');
    const h = el('button', 'pr-hold'); h.type = 'button'; h.append(el('i'), el('span', '', `HOLD TO ${verb(kind)}`));
    put('sheet', false, el('h2', '', off ? 'POWER OFF THE LAPTOP?' : 'RESTART THE LAPTOP?'), ul, h, el('p', 'pr-msg', ''), button('pr-back', 'CANCEL', shut));
    S.kind = kind; holdable(h, kind);
    if (S.auto === null) ask({ a: 'state' }).then((r) => { if (!r.ok) return; S.auto = r.auto !== false; if (S.auto === false && S.view === 'sheet' && !S.hold) sheet(S.kind); });
  }
  const say = (m) => { const p = $('.pr-msg'); if (p) p.textContent = m; };

  // hold: the question goes out when the finger goes down, the yes when it stayed there long enough
  function holdable(b, kind) {
    const down = (e) => {
      e.preventDefault(); if (S.hold) return;
      const h = S.hold = { b, kind, done: false, t: 0, id: ask({ a: 'ask', k: kind }) };
      say(''); b.classList.add('on');
      h.t = setTimeout(async () => {
        h.done = true; const r = await h.id;
        if (S.hold !== h) { if (r.ok) ask({ a: 'drop' }); return; }
        S.mine = r.ok; const g = r.ok ? await ask({ a: 'go', id: r.id }) : r; if (!g.ok) S.mine = false;
        if (S.hold !== h) return;
        S.hold = null; b.classList.remove('on');
        if (g.ok) { count({ k: kind, left: g.left, by: 'phone' }); } else say(g.m || 'That didn\'t work.');
      }, HOLD_MS);
    };
    const up = (e) => { e.preventDefault(); if (S.hold && !S.hold.done) letGo(); };
    b.addEventListener('pointerdown', (e) => { try { b.setPointerCapture(e.pointerId); } catch {} down(e); });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, up);
    b.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) down(e); });
    b.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') up(e); });
    for (const n of ['contextmenu', 'selectstart']) b.addEventListener(n, (e) => e.preventDefault());
  }
  function letGo(quiet) {
    const h = S.hold; if (!h) return; S.hold = null;
    clearTimeout(h.t); h.b.classList.remove('on');
    if (!h.done) { h.id.then((r) => { if (r.ok) ask({ a: 'drop' }); }); if (!quiet) say('Keep holding until the bar is full.'); }
  }

  // the countdown, whoever started it
  function count(s) {
    const until = performance.now() + s.left * 1000;
    if (S.view === 'count' && S.kind === s.k) { S.until = until; S.by = s.by; return; }
    const off = s.k === 'off', num = el('div', 'pr-num', String(s.left)), stop = button('pr-stop', 'STOP', async () => {
      stop.disabled = true; const r = await ask({ a: 'stop' }); stop.disabled = false;
      if (S.view !== 'count' && S.view !== 'now') return;
      if (r.ok || !r.net) return look(); // (stopped, or it is over already: the laptop says where it stands)
      say('The laptop doesn\'t answer. Press STOP again.');
    });
    put('count', true, el('h2', '', off ? 'LAPTOP POWERS OFF IN' : 'LAPTOP RESTARTS IN'), num, el('p', '', s.by === 'watch' ? 'Asked from your watch.' : S.mine ? 'Asked from this phone.' : 'Asked from a phone.'), stop, el('p', 'pr-msg', ''));
    S.kind = s.k; S.by = s.by; S.until = until;
    S.timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((S.until - performance.now()) / 1000)); num.textContent = String(Math.min(COUNT_S, left));
      if (performance.now() - S.until > 4000) { S.until = performance.now(); look(); } // (nothing heard since zero)
    }, 200);
    try { navigator.vibrate?.(40); } catch {}
  }
  function now(k) {
    if (S.view === 'now') return;
    const off = k === 'off';
    put('now', true, el('h2', '', off ? 'THE LAPTOP IS POWERING OFF' : 'THE LAPTOP IS RESTARTING'), el('p', '', off ? 'Switch it on with its power button and sign in to Windows. HYPERSPACE and this phone\'s link come back after that.' : 'HYPERSPACE and this phone\'s link come back when somebody has signed in to Windows on the laptop.'),
      ...(S.auto === false ? [el('p', '', 'HYPERSPACE doesn\'t start by itself there: open it after signing in.')] : []), button('pr-back', 'OK', shut));
    S.kind = k;
  }
  function over(s) {
    const was = S.view === 'count' || S.view === 'now'; S.mine = false;
    if (!was) return;
    if (!s.bad) { shut(); if (s.m) UI.toast(s.m.toUpperCase()); return; }
    put('end', true, el('h2', '', 'THE LAPTOP STAYS ON'), el('p', '', s.m || 'It did not happen.'), button('pr-back', 'OK', shut));
  }
  function hear(s) {
    if (!s || typeof s !== 'object') return;
    if (s.st === 'count') count(s); else if (s.st === 'now') now(s.k); else if (s.st === '') over(s);
  }
  // where does the laptop stand? Asked when the link comes (back), so a countdown is never missed and never left standing
  async function look() { const r = await ask({ a: 'state' }); if (r.ok) { S.auto = r.auto !== false; hear(r); } else if (r.net && S.view === 'count' && performance.now() > S.until) now(S.kind); }
  hs.on('laptop-power', hear);
  hs.on('link', (l) => { if (l?.connected && (hs.key?.() || '').length === 43) look(); });

  window.PhoneRestart = {
    open: (k) => sheet(k === 'off' ? 'off' : 'restart'),
    card: () => '<div class="card pr-card"><div class="h">POWER</div><div class="btns"><button data-pr="restart">RESTART</button><button data-pr="off">POWER OFF</button></div><div class="sub">You see what happens first, and can stop it for 15 seconds.</div></div>',
  };
})();
