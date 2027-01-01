// JACK IN (HYPERSPACE Core module): the JACK IN page. The big stage (WebGL scenes + a text/shape overlay for guests, votes
// and the three games) and the host controls. Everything about the room comes from the background side (main.js) through
// hs.call('jackin...') and the 'jackin' / 'jackin-state' events. Guest names are only ever drawn as canvas text or set
// with textContent; no guest text is ever put into html.
(() => {
  const root = document.getElementById('view-jackin');
  if (!root || root.dataset.jk) return;
  const H = typeof window.hs !== 'undefined' && window.hs && !window.hs.remote && typeof window.hs.call === 'function' ? window.hs : null;
  if (!H || !window.hsJackStage || !window.hsJackScenes) return;
  root.dataset.jk = '1';
  const $ = (s) => root.querySelector(s), $$ = (s) => [...root.querySelectorAll(s)];
  const SCENES = ['MATRIX RAIN', 'FLOWER OF LIFE', 'HYPER TUNNEL', 'MANDALA', 'MERKABA', 'CYMATICS', ...(window.hsJackScenes.NAMES2 || [])];
  const GAMES = { tug: 'TUG OF WAR', beat: 'BEAT TAP', last: 'LAST ONE STANDING', draw: 'DRAW IT', wall: 'FIREWALL', zap: 'REFLEX' };
  const GLYPHS = ['▲', '●', '■', '◆', '★', '✚', '✦', '☽', '♥', '☀', '✿', '♣'];

  root.innerHTML = `
  <div class="jk">
    <div class="jk-col">
    <div class="jk-stage">
      <canvas class="jk-gl"></canvas><canvas class="jk-hud"></canvas>
      <div class="jk-qr off"><img alt="QR code to join" width="300" height="300"><div class="jk-qr-cap"><span>SCAN TO</span> <span>JACK IN</span></div><div class="jk-qr-sub">same Wi-Fi · no app · no account</div><div class="jk-qr-url"></div></div>
      <div class="jk-cover off">CODE HIDDEN</div>
      <div class="jk-bar">
        <button data-do="toggle">START</button><button data-do="prev">&#9664; SCENE</button><button data-do="next">SCENE &#9654;</button>
        <button data-do="g-tug">TUG</button><button data-do="g-beat">BEAT</button><button data-do="g-last">LAST</button><button data-do="g-draw">DRAW</button><button data-do="g-wall">WALL</button><button data-do="g-zap">REFLEX</button><button data-do="g-stop">END GAME</button>
        <button data-do="lock">LOCK</button><button data-do="hide">HIDE CODE</button><button data-do="fs">EXIT FULL SCREEN</button>
      </div>
    </div>
    <div class="panel jk-guests"><div class="panel-head">GUESTS <span class="hint jk-gcount">0</span></div>
      <div class="jk-body"><div class="jk-list"></div></div></div>
    </div>
    <div class="jk-side">
      <div class="panel"><div class="panel-head"><span class="glyph">&#9670;</span> JACK IN <span class="hint jk-stat">OFF</span></div>
        <div class="jk-body">
          <div class="jk-row"><button class="jk-b jk-main" data-do="toggle">START</button><button class="jk-b" data-do="fs">FULL SCREEN</button></div>
          <select class="jk-adapter" title="Which network the room opens on" hidden></select>
          <div class="jk-note jk-info">Off by default. START opens a room for phones on this Wi-Fi only. STOP (or closing HYPERSPACE) closes it.</div>
          <div class="jk-note jk-warn"></div>
          <div class="jk-row"><button class="jk-b jk-helpbtn" data-do="help" hidden>PHONE CAN'T JOIN?</button></div>
        </div></div>
      <div class="panel jk-help off"></div>
      <div class="panel"><div class="panel-head">SCENE <span class="hint jk-vote">&nbsp;</span></div>
        <div class="jk-body"><div class="jk-grid jk-scenes"></div>
          <div class="jk-row"><button class="jk-b" data-do="votenow">VOTE NOW</button><button class="jk-b" data-do="auto">AUTO VOTE: ON</button></div></div></div>
      <div class="panel"><div class="panel-head">PARTY GAMES <span class="hint jk-gstat">&nbsp;</span></div>
        <div class="jk-body"><div class="jk-grid jk-games"></div><div class="jk-note jk-gnote"></div></div></div>
      <div class="panel"><div class="panel-head">ROOM</div>
        <div class="jk-body"><div class="jk-row"><button class="jk-b" data-do="lock">LOCK ROOM</button><button class="jk-b" data-do="hide">HIDE CODE</button></div></div></div>
    </div>
  </div>`;

  const stage = $('.jk-stage'), glc = $('.jk-gl'), hud = $('.jk-hud'), hud2d = hud.getContext('2d');
  let hc = hud2d; // (the drawing context; swapped for a sprite's own while a sprite is being made)
  const sg = window.hsJackStage.create(glc);
  if (!sg) { $('.jk-stage').textContent = 'This computer cannot draw WebGL, so JACK IN cannot show the big screen.'; return; }
  let helpOpen = false;
  const knobs = { helpAfter: 20000 }; // (ms with nobody in before the 'no phones yet' help shows; tests shorten it)
  let everN = 0;
  window.hsJack = { knobs, stage: sg, get frame() { return F; }, get state() { return ST; }, stats() { return { fps: sg.fps, renderer: sg.renderer, scale: sg.scale, frames: framesSeen, drawn: drawn, nameCss: nameCss, canvas: [cw, ch], labels: { ...labelStats } }; } };

  const labelStats = { pills: 0, overlaps: 0 };
  let qrBox = null; // where the QR card is, in stage pixels (names keep clear of it)
  let nameCss = 0; // (CSS pixels the guest names were last drawn at; the tests check they are big enough for a TV)
  let ST = { running: false, hidden: false, scenes: SCENES, games: GAMES, adapters: [] }, F = null, ro = new Map(), framesSeen = 0, drawn = 0, busy = false, kickArm = '', judge = [], beatBase = 0, beatMs = 535.7, lastRv = -1, resultSeen = 0;
  const call = async (name, ...a) => { try { return await H.call(name, ...a); } catch (e) { return { ok: false, error: String(e && e.message || e) }; } };

  // ---------- buttons ----------
  for (let i = 0; i < SCENES.length; i++) { const b = document.createElement('button'); b.className = 'jk-b'; b.textContent = SCENES[i]; b.dataset.scene = i; $('.jk-scenes').append(b); }
  for (const k of Object.keys(GAMES)) { const b = document.createElement('button'); b.className = 'jk-b'; b.textContent = GAMES[k]; b.dataset.game = k; $('.jk-games').append(b); }
  { const b = document.createElement('button'); b.className = 'jk-b'; b.textContent = 'END GAME'; b.dataset.game = 'stop'; $('.jk-games').append(b); }
  const warn = (t) => { $('.jk-warn').textContent = t || ''; };
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b || !root.contains(b)) return;
    if (b.dataset.scene !== undefined) { await call('jackinScene', Number(b.dataset.scene)); return; }
    if (b.dataset.game) { const r = await call('jackinGame', b.dataset.game); $('.jk-gnote').textContent = r && r.ok === false ? r.error || '' : ''; return; }
    if (b.dataset.kick) { const id = Number(b.dataset.kick); if (kickArm !== String(id)) { kickArm = String(id); b.textContent = 'SURE?'; setTimeout(() => { if (kickArm === String(id)) { kickArm = ''; drawList(true); } }, 3000); return; } kickArm = ''; await call('jackinKick', id); return; }
    switch (b.dataset.do) {
      case 'toggle':
        if (busy) return; busy = true; warn('');
        try { const r = ST.running ? await call('jackinStop') : await call('jackinStart', { ip: ($('.jk-adapter').value || undefined) }); if (r && r.ok === false) warn(r.error || 'Could not start.'); else apply(r); } finally { busy = false; }
        break;
      case 'prev': await call('jackinScene', (ST.scene + SCENES.length - 1) % SCENES.length); break;
      case 'next': await call('jackinScene', (ST.scene + 1) % SCENES.length); break;
      case 'g-tug': case 'g-beat': case 'g-last': case 'g-draw': case 'g-wall': case 'g-zap': { const r = await call('jackinGame', b.dataset.do.slice(2)); $('.jk-gnote').textContent = r && r.ok === false ? r.error || '' : ''; break; }
      case 'g-stop': await call('jackinGame', 'stop'); break;
      case 'lock': await call('jackinLock', !ST.locked); break;
      case 'hide': await call('jackinHide', !ST.hidden); break;
      case 'help': helpOpen = !helpOpen; paintState(); break;
      case 'auto': await call('jackinAuto', !ST.autoVote); break;
      case 'votenow': await call('jackinVoteNow'); break;
      case 'fs': if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else stage.requestFullscreen().catch(() => {}); break;
      default: break;
    }
  });
  let idle = 0;
  stage.addEventListener('mousemove', () => { stage.classList.add('act'); clearTimeout(idle); idle = setTimeout(() => stage.classList.remove('act'), 3000); });
  document.addEventListener('fullscreenchange', () => { root.classList.toggle('fs', document.fullscreenElement === stage); size(); });

  // ---------- state from the background side ----------
  function apply(s) {
    if (!s || typeof s !== 'object') return;
    const was = ST.running;
    ST = { ...ST, ...s };
    if (!ST.running && was) { F = null; ro.clear(); }
    if (ST.running && !was) everN = 0;
    paintState();
  }
  function paintState() {
    const on = ST.running, n = F ? F.n : 0;
    $$('[data-do=toggle]').forEach((b) => { b.textContent = on ? 'STOP' : 'START'; b.classList.toggle('jk-stop', on); });
    $('.jk-stat').textContent = on ? `OPEN · ${n} PHONE${n === 1 ? '' : 'S'}${ST.locked ? ' · LOCKED' : ''}` : 'OFF';
    $$('[data-do=lock]').forEach((b) => { b.textContent = ST.locked ? 'UNLOCK ROOM' : 'LOCK ROOM'; if (b.closest('.jk-bar')) b.textContent = ST.locked ? 'UNLOCK' : 'LOCK'; });
    $$('[data-do=hide]').forEach((b) => { b.textContent = ST.hidden ? 'SHOW CODE' : 'HIDE CODE'; });
    $('[data-do=auto]').textContent = 'AUTO VOTE: ' + (ST.autoVote ? 'ON' : 'OFF');
    $$('.jk-scenes button').forEach((b) => b.classList.toggle('on', on && Number(b.dataset.scene) === ST.scene));
    for (const b of $$('.jk-scenes button, .jk-games button, [data-do=votenow], [data-do=auto], .jk-bar button:not([data-do=toggle]):not([data-do=fs])')) b.disabled = !on && !b.closest('.jk-bar');
    const sel = $('.jk-adapter'), ad = ST.adapters || [];
    sel.hidden = on || ad.length < 2;
    if (!on && ad.length && sel.options.length !== ad.length) { sel.textContent = ''; for (const a of ad) { const o = document.createElement('option'); o.value = a.ip; o.textContent = `${a.name}${a.wifi ? ' (Wi-Fi)' : ''}${a.virtual ? ' (virtual)' : ''}`; sel.append(o); } }
    $('.jk-info').textContent = on ? `Room open on ${ST.adapter || 'your network'}. ${ST.hidden ? 'The code is hidden on screen.' : 'Guests scan the code on the big screen.'}` : 'Off by default. START opens a room for phones on this Wi-Fi only. STOP (or closing HYPERSPACE) closes it.';
    if (!on && ST.note) warn(ST.note);
    const q = $('.jk-qr'), img = q.querySelector('img');
    if (on && ST.qr && img.getAttribute('src') !== ST.qr) img.setAttribute('src', ST.qr);
    q.querySelector('.jk-qr-url').textContent = on && ST.url ? ST.url.replace(/^http:\/\//, '') : '';
    layoutQr();
    $('.jk-gcount').textContent = `${n} / ${ST.maxGuests || 30}`;
    const help = $('.jk-help');
    // (the help lives in the side column, never over the stage, so it can never cover the QR code)
    const stuck = on && !everN && !ST.joinedEver && Date.now() - ST.startedAt > knobs.helpAfter;
    if (!on) helpOpen = false;
    const showHelp = on && (stuck || helpOpen);
    const hb = $('.jk-helpbtn'); hb.hidden = !on; hb.classList.toggle('on', showHelp);
    help.classList.toggle('off', !showHelp);
    if (showHelp && !help.dataset.set) { help.dataset.set = '1'; helpText(help); }
    if (!showHelp) delete help.dataset.set;
  }
  function helpText(el) {
    el.textContent = '';
    const h = document.createElement('div'); h.className = 'panel-head'; h.textContent = "PHONE CAN'T JOIN?"; el.append(h);
    const body = document.createElement('div'); body.className = 'jk-body'; el.append(body);
    const ol = document.createElement('ol');
    for (const t of [
      'Phones must be on the SAME Wi-Fi as this laptop (not mobile data).',
      'Guest or cafe Wi-Fi often stops devices talking to each other. Use your own Wi-Fi or a phone hotspot.',
      'If Windows asked "Allow access?", choose Private networks and Allow, then press STOP and START. HYPERSPACE never changes the firewall by itself.',
      'You can also type the address under the code into the phone browser.']) { const li = document.createElement('li'); li.textContent = t; ol.append(li); }
    body.append(ol);
  }
  function layoutQr() {
    const on = ST.running, n = F ? F.n : 0, big = on && n === 0 && (!F || F.ph === 'vis');
    const showQr = on && !ST.hidden && !!ST.qr && (!F || F.ph === 'vis');
    const q = $('.jk-qr');
    q.classList.toggle('off', !showQr); q.classList.toggle('big', big); q.classList.toggle('locked', !!ST.locked);
    { const sp = $('.jk-qr-cap').children; sp[0].textContent = ST.locked ? 'ROOM' : 'SCAN TO'; sp[1].textContent = ST.locked ? 'LOCKED' : 'JACK IN'; }
    $('.jk-cover').classList.toggle('off', !(on && ST.hidden && (!F || F.ph === 'vis')));
  }
  // guests list
  function drawList(force) {
    const list = $('.jk-list'); const rows = [...ro.values()];
    const key = rows.map((r) => r.join('|')).join('~') + '#' + kickArm;
    if (!force && list.dataset.k === key) return; list.dataset.k = key; list.textContent = '';
    if (!rows.length) { const d = document.createElement('div'); d.className = 'jk-note'; d.textContent = ST.running ? 'Waiting for the first phone...' : 'Nobody here.'; list.append(d); return; }
    for (const r of rows) {
      const row = document.createElement('div'); row.className = 'jk-g' + (r[5] ? '' : ' away');
      const gl = document.createElement('i'); gl.textContent = GLYPHS[r[3] % GLYPHS.length]; gl.style.color = `hsl(${r[2]} 95% 58%)`;
      const nm = document.createElement('span'); nm.textContent = r[1] + (r[4] ? '  ★' + r[4] : '');
      const k = document.createElement('button'); k.className = 'jk-b jk-k'; k.dataset.kick = r[0]; k.textContent = kickArm === String(r[0]) ? 'SURE?' : 'KICK';
      row.append(gl, nm, k); list.append(row);
    }
  }

  // ---------- frames from the room ----------
  const now = () => performance.now() / 1000;
  H.on('jackin-state', apply);
  H.on('jackin', (fr) => {
    if (!fr || typeof fr !== 'object') return;
    framesSeen++; if (fr.n > everN) everN = fr.n;
    const t = now();
    if (fr.ro) { ro = new Map(fr.ro.map((r) => [r[0], r])); drawList(); }
    sg.feed(fr, t);
    if (window.hsJack2) window.hsJack2.frame(fr, t);
    for (const e of fr.ev || []) if (e.k === 'judge') judge.push({ id: e.id, j: e.j, combo: e.combo || 0, t });
    if (fr.game && fr.game.k === 'beat') { beatMs = fr.game.beat; beatBase = performance.now() + fr.game.t0; sg.setBeat(60000 / beatMs, beatBase / 1000); }
    if (fr.res && !resultSeen) resultSeen = t; if (!fr.res) resultSeen = 0;
    const was = F; F = fr;
    if (!was || was.n !== fr.n || was.lock !== fr.lock || was.ph !== fr.ph) { paintState(); }
  });
  H.call('jackinState').then(apply).catch(() => {});

  // ---------- the overlay: guests, votes, games ----------
  // Everything here is drawn for a TV across a room: big type with a dark outline, names on dark pills, no overlaps.
  let cw = 0, ch = 0, dpr = 1;
  function size() {
    const r = stage.getBoundingClientRect(); if (r.width < 4) return;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    cw = Math.round(r.width * dpr); ch = Math.round(r.height * dpr);
    sg.resize(r.width, r.height, window.devicePixelRatio || 1);
    if (hud.width !== cw || hud.height !== ch) { hud.width = cw; hud.height = ch; }
  }
  new ResizeObserver(size).observe(stage);
  const FONT = '"Share Tech Mono", ui-monospace, Consolas, monospace', DISP = 'Orbitron, "Share Tech Mono", "Segoe UI", sans-serif', SANS = '"Segoe UI Symbol", "Segoe UI", sans-serif';
  const col = (h, a = 1, l = 58, s = 95) => `hsla(${h}, ${s}%, ${l}%, ${a})`;
  const TEAM = [{ n: 'GREEN', h: 142 }, { n: 'PINK', h: 332 }];
  const INK = 'rgba(0,4,2,.85)';
  let U = 1; // 1 unit = a 540-px-high stage (or a 900-px-wide one, whichever is smaller)
  // Drawing is cached: text, name pills and guest marks are drawn ONCE into small pictures (sprites) and then just stamped,
  // because re-drawing outlined, glowing text 100 times a frame is what made the first version slow on integrated graphics.
  const sprites = new Map(); let rawOnly = 0;
  function sprite(key, w, h, draw) {
    let sp = sprites.get(key); if (sp) return sp;
    const c = document.createElement('canvas'); c.width = Math.max(2, Math.ceil(w)); c.height = Math.max(2, Math.ceil(h));
    const prev = hc; hc = c.getContext('2d'); hc.textBaseline = 'middle';
    try { draw(); } finally { hc = prev; }
    sp = { c }; sprites.set(key, sp); if (sprites.size > 700) sprites.delete(sprites.keys().next().value);
    return sp;
  }
  function textRaw(t, x, y, px, c, align, font, o) {
    hc.font = `${(o && o.w) || ''} ${px}px ${font}`.trim(); hc.textAlign = align;
    const ink = o && o.ink !== undefined ? o.ink : 3.2;
    hc.save(); if (o && o.sh) { hc.shadowColor = c; hc.shadowBlur = px * .45; }
    if (ink > 0) { hc.lineJoin = 'round'; hc.lineWidth = Math.max(2, ink * U * (px > 40 * U ? 1.6 : 1)); hc.strokeStyle = INK; hc.strokeText(t, x, y); }
    hc.fillStyle = c; hc.fillText(t, x, y); hc.restore();
  }
  function text(t, x, y, px, c = '#eafff0', align = 'center', font = FONT, o) { // o: { w: weight, ink: outline width in units (0 = none), sh: glow }
    if (rawOnly) return textRaw(t, x, y, px, c, align, font, o);
    px = Math.round(px * 2) / 2;
    const key = `t|${t}|${px}|${c}|${align}|${font}|${o && o.w}|${o && o.ink}|${o && o.sh}|${Math.round(U * 50)}`;
    let sp = sprites.get(key);
    if (!sp) {
      const m = Math.ceil(px * .9 + 6 * U); hc.save(); hc.font = `${(o && o.w) || ''} ${px}px ${font}`.trim(); const w0 = Math.ceil(hc.measureText(t).width); hc.restore();
      const W = w0 + 2 * m, H = Math.ceil(px * 1.5) + 2 * m, ax = align === 'left' ? m : align === 'right' ? m + w0 : m + w0 / 2, ay = H / 2;
      sp = sprite(key, W, H, () => textRaw(t, ax, ay, px, c, align, font, o)); sp.ax = ax; sp.ay = ay;
    }
    hc.drawImage(sp.c, Math.round(x - sp.ax), Math.round(y - sp.ay));
  }
  function glow(t, x, y, px, c, align = 'center', o) { text(t, x, y, px, c, align, DISP, { w: 700, sh: 1, ...(o || {}) }); }
  function wrapLines(t, maxW, px, font = FONT) { hc.font = `${px}px ${font}`; const out = []; let cur = ''; for (const w of String(t).split(' ')) { const test = cur ? cur + ' ' + w : w; if (cur && hc.measureText(test).width > maxW) { out.push(cur); cur = w; } else cur = test; } out.push(cur); return out; }
  const ease = (x) => 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
  const nameOf = (id) => (ro.get(id) || [0, '?'])[1];
  const hueOf = (id, d = 140) => (ro.get(id) || [0, '', d])[2];
  const trails = new Map(); // id -> [{ x, y, t }] the last 0.7 s of a finger, for the crisp comet tails
  const shade = (x0, y0, x1, y1, a) => { const gr = hc.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, `rgba(0,3,2,${a})`); gr.addColorStop(1, 'rgba(0,3,2,0)'); hc.fillStyle = gr; hc.fillRect(x0, Math.min(y0, y1), x1 - x0, Math.abs(y1 - y0)); };
  function pill(x, y, w, h, c, a = .72) { hc.beginPath(); if (hc.roundRect) hc.roundRect(x, y, w, h, Math.min(h / 2, 28 * U)); else hc.rect(x, y, w, h); hc.fillStyle = `rgba(1,5,4,${a})`; hc.fill(); if (c) { hc.lineWidth = 1.6 * U; hc.strokeStyle = c; hc.stroke(); } }

  function drawHud(t) {
    hc.clearRect(0, 0, cw, ch); if (!cw) return;
    U = Math.max(.3, Math.min(ch / 540, cw / 900));
    const u = U;
    hc.textBaseline = 'middle';
    const fr = F, on = ST.running;
    if (!on) {
      glow('PRESS START', cw / 2, ch * .5, 38 * u, '#19ff7a'); text('Guests join with their phones. No app, no account.', cw / 2, ch * .5 + 42 * u, 16 * u, 'rgba(200,255,220,.9)');
    }
    // top line (the games and the results have their own headlines)
    if (!on || !fr || fr.ph === 'vis') {
      glow('JACK IN', 20 * u, 24 * u, 17 * u, '#19ff7a', 'left');
      if (on && fr) {
        text(`${fr.n} PHONE${fr.n === 1 ? '' : 'S'}${fr.lock ? ' · LOCKED' : ''}`, 20 * u, 49 * u, 13 * u, 'rgba(200,255,220,.92)', 'left');
        glow(SCENES[fr.sc] || '', cw - 20 * u, 24 * u, 15 * u, 'rgba(200,255,220,.95)', 'right', { w: 600 });
      }
    }
    // guests: comet tail, a mark that stands out from any scene, and a name on a dark pill
    const live = [];
    for (const g of sg.guests.values()) {
      if (g.demo || g.on === false || !g.live) { trails.delete(g.id); continue; }
      let h = trails.get(g.id); if (!h) trails.set(g.id, h = []);
      if (!h.length || t - h[h.length - 1].t > .07) h.push({ x: g.x, y: g.y, t }); else { h[h.length - 1].x = g.x; h[h.length - 1].y = g.y; } while (h.length && t - h[0].t > .7) h.shift();
      if (!fr || fr.ph === 'vis') live.push(g);
    }
    for (const id of [...trails.keys()]) if (!sg.guests.has(id)) trails.delete(id);
    hc.lineCap = 'round'; hc.lineJoin = 'round';
    for (const g of live) { // tails first (under every mark)
      const h = trails.get(g.id); if (!h || h.length < 2 || !g.down) continue;
      for (let i = 1; i < h.length; i++) {
        const k = i / h.length, a = h[i - 1], b = h[i];
        hc.strokeStyle = col(g.hue, .5 * k, 55); hc.lineWidth = (3 + 9 * k) * u; hc.beginPath(); hc.moveTo(a.x * cw, a.y * ch); hc.lineTo(b.x * cw, b.y * ch); hc.stroke();
        hc.strokeStyle = col(g.hue, .95 * k, 86); hc.lineWidth = (1 + 2.6 * k) * u; hc.beginPath(); hc.moveTo(a.x * cw, a.y * ch); hc.lineTo(b.x * cw, b.y * ch); hc.stroke();
      }
    }
    // names: on dark pills next to their mark, never on top of each other, another mark or the QR card. A pill keeps the
    // side it had (so labels do not hop around from frame to frame) and only moves when something is in its way.
    const placed = [];
    if (qrBox) placed.push({ x: qrBox.x - 8 * u, y: qrBox.y - 8 * u, w: qrBox.w + 16 * u, h: qrBox.h + 16 * u });
    const order = live.slice().sort((a, b) => b.active - a.active);
    const marks = order.map((g) => ({ g, x: g.x * cw, y: g.y * ch, r: (g.down ? 19 : 14) * u, act: Math.max(0, 1 - (t - g.active) / 4) }));
    for (const g of order) {
      const m = marks.find((q) => q.g === g), { x, y, r, act } = m;
      const born = g.born !== undefined ? t - g.born : 9;
      hc.save();
      if (born < 1.4) { hc.strokeStyle = col(g.hue, (1 - born / 1.4) * .9, 75); hc.lineWidth = 3 * u; hc.beginPath(); hc.arc(x, y, r + 160 * u * ease(born / 1.4), 0, 7); hc.stroke(); }
      hc.globalAlpha = .55 + .45 * act;
      const half = Math.ceil(r + 10 * u), mk = sprite(`m|${g.hue}|${g.glyph}|${g.down ? 1 : 0}|${Math.round(u * 50)}`, half * 2, half * 2, () => {
        hc.fillStyle = 'rgba(2,6,6,.62)'; hc.beginPath(); hc.arc(half, half, r + 5 * u, 0, 7); hc.fill();
        hc.strokeStyle = col(g.hue, 1, 62); hc.lineWidth = (g.down ? 4 : 3) * u; hc.beginPath(); hc.arc(half, half, r, 0, 7); hc.stroke();
        hc.strokeStyle = 'rgba(255,255,255,.9)'; hc.lineWidth = 1.2 * u; hc.beginPath(); hc.arc(half, half, r + 5.5 * u, 0, 7); hc.stroke();
        textRaw(GLYPHS[g.glyph % GLYPHS.length], half, half + 1 * u, (g.down ? 25 : 20) * u, col(g.hue, 1, 70), 'center', SANS, { ink: 2.5 });
      });
      hc.drawImage(mk.c, Math.round(x - half), Math.round(y - half));
      hc.restore();
      if (g.chg > 0) { hc.beginPath(); hc.strokeStyle = col(g.hue, .95, 80); hc.lineWidth = 4 * u; hc.arc(x, y, r + (14 + 34 * g.chg) * u, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(.04, g.chg)); hc.stroke(); }
    }
    const markBox = marks.map((m) => ({ g: m.g, x: m.x - m.r - 7 * u, y: m.y - m.r - 7 * u, w: 2 * (m.r + 7 * u), h: 2 * (m.r + 7 * u) }));
    const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]], CAND = [];
    for (let ring = 1; ring <= 5; ring++) for (const d of DIRS) CAND.push([d[0] * ring, d[1] * ring]);
    const hitArea = (rx, ry, w, h, list, own) => { let hit = 0; for (const q of list) { if (q.g === own) continue; const ox = Math.min(rx + w, q.x + q.w) - Math.max(rx, q.x), oy = Math.min(ry + h, q.y + q.h) - Math.max(ry, q.y); if (ox > 0 && oy > 0) hit += ox * oy; } return hit; };
    const pillsDrawn = [];
    for (const m of marks) {
      const { g, x, y, r, act } = m, nm = g.name || ''; if (!nm) continue;
      const px = 15 * u; hc.font = `700 ${px}px ${FONT}`; const w = hc.measureText(nm).width + 18 * u, h = px + 10 * u;
      nameCss = px / dpr;
      const at = (ci) => { const [cx, cy] = CAND[ci]; return { x: Math.max(4 * u, Math.min(cw - w - 4 * u, x + cx * (w / 2 + r + 6 * u) - w / 2)), y: Math.max(58 * u, Math.min(ch - h - 4 * u, y + cy * (h / 2 + r + 7 * u) - h / 2)) }; };
      const tryOrder = g.lab !== undefined ? [g.lab, ...CAND.keys()] : [...CAND.keys()];
      let best = null, bestHit = 1e12, bestI = 0;
      for (const ci of tryOrder) {
        const p = at(ci), hit = hitArea(p.x, p.y, w, h, placed, null) + hitArea(p.x, p.y, w, h, markBox, g);
        if (hit < bestHit) { bestHit = hit; best = p; bestI = ci; if (hit === 0) break; }
      }
      g.lab = bestI; placed.push({ x: best.x, y: best.y, w, h }); pillsDrawn.push({ x: best.x, y: best.y, w, h });
      hc.save(); hc.globalAlpha = .78 + .22 * act;
      { const pw = Math.ceil(w), ph = Math.ceil(h), pl = sprite(`p|${nm}|${g.hue}|${Math.round(px)}`, pw + 4, ph + 4, () => { hc.translate(2, 2); pill(0, 0, w, h, col(g.hue, .95, 62), .78); textRaw(nm, w / 2, h / 2 + 1 * u, px, col(g.hue, 1, 90, 60), 'center', FONT, { w: 700, ink: 0 }); }); hc.drawImage(pl.c, Math.round(best.x) - 2, Math.round(best.y) - 2); }
      hc.restore();
    }
    labelStats.pills = pillsDrawn.length; labelStats.overlaps = 0;
    for (let i = 0; i < pillsDrawn.length; i++) for (let j = i + 1; j < pillsDrawn.length; j++) { const a = pillsDrawn[i], b = pillsDrawn[j]; if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1) labelStats.overlaps++; }
    if (!on || !fr) return;
    // vote
    if (fr.ph === 'vis' && fr.vote) {
      const v = fr.vote;
      if (v.open) {
        const w = Math.min(cw * .6, 760 * u), x0 = (cw - w) / 2, y0 = ch - 128 * u, tw = w / SCENES.length, tot = Math.max(1, v.tally.reduce((a, b) => a + b, 0));
        pill(x0 - 14 * u, y0 - 36 * u, w + 28 * u, 150 * u, 'rgba(25,255,122,.5)', .8);
        glow(`VOTE ON YOUR PHONE · ${Math.ceil(v.left / 1000)}`, cw / 2, y0 - 16 * u, 17 * u, '#19ff7a');
        for (let i = 0; i < SCENES.length; i++) {
          const x = x0 + i * tw, hgt = 8 + 44 * (v.tally[i] / tot);
          hc.fillStyle = col(150 + i * 360 / SCENES.length, .9, 55); hc.fillRect(x + 8 * u, y0 + 74 * u - hgt * u, tw - 16 * u, hgt * u);
          text(String(v.tally[i]), x + tw / 2, y0 + 10 * u, 22 * u, '#fff', 'center', FONT, { w: 700 }); SCENES[i].replace(' ', '\n').split('\n').forEach((w2, k, all) => text(w2, x + tw / 2, y0 + (all.length > 1 ? 87 + k * 13 : 92) * u, 10.5 * u, '#dfffe9', 'center', FONT, { ink: 0 }));
        }
      } else if (fr.n > 0 && v.next > 0) text(`NEXT VOTE IN ${Math.ceil(v.next / 1000)}S`, qrBox ? qrBox.x - 16 * u : cw - 20 * u, ch - 22 * u, 13 * u, 'rgba(200,255,220,.7)', 'right');
    }
    if (fr.ph === 'game' && fr.game) drawGame(fr.game, u, t);
    if (fr.ph === 'result' && fr.res) drawResult(fr.res, u, t);
    judge = judge.filter((j) => t - j.t < 1.6);
  }
  // a number that pops in every second (3, 2, 1)
  function countNum(n, frac, x, y, px, c = '#fff') { const k = 1 + .5 * Math.pow(Math.max(0, frac), 3); hc.save(); hc.translate(x, y); hc.scale(k, k); rawOnly++; glow(String(n), 0, 0, px, c, 'center', { ink: 5 }); rawOnly--; hc.restore(); }
  function banner(lines, y, px, c, t0, t) { // big centred words that slam in
    const k = ease((t - t0) / .35), s = 1.25 - .25 * k; hc.save(); hc.globalAlpha = Math.min(1, k * 1.4); hc.translate(cw / 2, y); hc.scale(s, s);
    rawOnly++; lines.forEach((l, i) => glow(l, 0, i * px * 1.15, px, c, 'center', { ink: 5 })); rawOnly--; hc.restore();
  }
  let bannerKey = '', bannerT = 0;
  const once = (key, t) => { if (key !== bannerKey) { bannerKey = key; bannerT = t; } return bannerT; };
  function intro(g, u, t, rule, extra) {
    hc.fillStyle = 'rgba(0,4,3,.5)'; hc.fillRect(0, ch * .22, cw, ch * .56);
    const t0 = once('intro' + g.k, t);
    banner([GAMES[g.k]], ch * .36, 70 * u, '#19ff7a', t0, t);
    const ls = wrapLines(rule, cw * .72, 24 * u); ls.forEach((l, i) => text(l, cw / 2, ch * .5 + i * 32 * u, 24 * u, '#eafff0', 'center', FONT, { ink: 4 }));
    if (extra) extra();
    const n = Math.ceil(g.left / 1000); text('STARTS IN', cw / 2, ch * .66, 16 * u, 'rgba(200,255,220,.85)'); countNum(n, (g.left % 1000) / 1000, cw / 2, ch * .73, 56 * u, '#fff');
  }
  function panel(u) { hc.fillStyle = 'rgba(0,10,4,.55)'; hc.fillRect(0, 0, cw, ch); } // (kept for games added later)
  const DRAW = { tug: (g, u, t) => drawTug(g, u, t), beat: (g, u, t) => drawBeat(g, u, t), last: (g, u, t) => drawLast(g, u, t) };
  function drawGame(g, u, t) {
    shade(0, 0, cw, 130 * u, .55); shade(0, ch, cw, ch - 190 * u, .5);
    if (window.hsJack2 && window.hsJack2.draw(g, { hc, cw, ch, u, t, ro, text, glow, col, GLYPHS, banner, once, countNum, confetti, pill })) return;
    if (DRAW[g.k]) return DRAW[g.k](g, u, t);
    // a game this page has no special screen for: its name, its message and the clock, so it is never a blank screen
    panel(u); const name = GAMES[g.k] || String(g.k || 'GAME').toUpperCase(); glow(name, cw / 2, ch * .38, 60 * u, '#19ff7a'); text(String(g.msg || ''), cw / 2, ch * .52, 26 * u, '#eafff0');
    if (g.left > 0) countNum(Math.ceil(g.left / 1000), (g.left % 1000) / 1000, cw / 2, ch * .7, 70 * u);
  }
  function drawTug(g, u, t) {
    const cx = cw / 2, cy = ch / 2;
    if (g.s === 'intro') {
      intro(g, u, t, 'Two teams. Tap your big button as fast as you can to drag the knot your way. Best of 3 rounds.', () => {
        glow(`TEAM GREEN  ${g.n[0]}`, cw * .08, ch * .9, 30 * u, col(TEAM[0].h, 1, 60), 'left'); glow(`${g.n[1]}  TEAM PINK`, cw * .92, ch * .9, 30 * u, col(TEAM[1].h, 1, 62), 'right');
      }); return;
    }
    const lead = g.rope > .04 ? 0 : g.rope < -.04 ? 1 : -1;
    // team banners at the two edges, with the rounds won as big lit pips
    for (let k = 0; k < 2; k++) {
      const x = k ? cw - 24 * u : 24 * u, al = k ? 'right' : 'left', c = col(TEAM[k].h, 1, 62);
      glow(`TEAM ${TEAM[k].n}`, x, 36 * u, 30 * u, c, al); text(`${g.n[k]} PLAYERS`, x, 70 * u, 15 * u, c, al, FONT, { w: 700 });
      for (let i = 0; i < 2; i++) { hc.beginPath(); hc.fillStyle = i < g.wins[k] ? c : 'rgba(255,255,255,.14)'; hc.strokeStyle = c; hc.lineWidth = 2 * u; const px = k ? x - 12 * u - i * 34 * u : x + 12 * u + i * 34 * u; hc.arc(px, 100 * u, 12 * u, 0, 7); hc.fill(); hc.stroke(); }
    }
    text(`ROUND ${g.round}`, cx, 30 * u, 20 * u, '#cfe', 'center', DISP, { w: 700 });
    // the knot (the beam in the scene) with big arrows streaming toward the team that is ahead
    const bx = cx - g.rope * (cw * .42);
    if (lead >= 0 && g.s !== 'count') {
      const dir = lead === 0 ? -1 : 1, c = col(TEAM[lead].h, .95, 66), ph = (t * 1.6) % 1;
      for (let i = 0; i < 4; i++) { const a = (i + ph) / 4, x = bx + dir * (60 + a * 340) * u, al = Math.sin(a * Math.PI); hc.save(); hc.globalAlpha = al * .95; hc.strokeStyle = c; hc.lineWidth = 9 * u; hc.lineCap = 'round'; hc.beginPath(); hc.moveTo(x - dir * 22 * u, cy - 44 * u); hc.lineTo(x + dir * 14 * u, cy); hc.lineTo(x - dir * 22 * u, cy + 44 * u); hc.stroke(); hc.restore(); }
      glow(`${Math.round(Math.abs(g.rope) * 100)}% ${TEAM[lead].n}`, bx, cy - 90 * u, 26 * u, c);
    }
    if (g.s === 'count') { text('GET READY', cx, ch * .3, 30 * u, '#fff', 'center', DISP, { w: 700 }); countNum(Math.max(1, Math.ceil(g.left / 1000)), (g.left % 1000) / 1000, cx, ch * .5, 190 * u); }
    else if (g.s === 'play') {
      hc.save(); hc.globalAlpha = .85 + .15 * Math.sin(t * 14); glow('TAP  TAP  TAP', cx, ch - 92 * u, 54 * u, '#fff'); hc.restore();
      glow(`${Math.ceil(g.left / 1000)}`, cx, 64 * u, 40 * u, g.left < 6000 ? '#ff7a8a' : '#eafff0');
      if (/DEAD EVEN/.test(g.msg)) glow('DEAD EVEN!', cx, ch * .3, 50 * u, '#ffd36a');
    } else if (g.s === 'round' || g.s === 'ending' || g.s === 'over') {
      const wnr = /GREEN/.test(g.msg) ? 0 : 1, t0 = once('r' + g.round + g.s, t);
      hc.fillStyle = 'rgba(0,4,3,.45)'; hc.fillRect(0, ch * .3, cw, ch * .34);
      banner([`TEAM ${TEAM[wnr].n}`, g.s === 'round' ? `TAKES ROUND ${g.round}` : 'WINS IT'], ch * .42, 62 * u, col(TEAM[wnr].h, 1, 64), t0, t);
      confetti(t - t0, u, [TEAM[wnr].h, TEAM[wnr].h + 20, 50], 70);
    }
  }
  function drawBeat(g, u, t) {
    const cx = cw / 2, cy = ch / 2, now = performance.now(), phase = (((now - beatBase) / beatMs) % 1 + 1) % 1, bi = Math.floor((now - beatBase) / beatMs), pulse = Math.exp(-5 * phase);
    if (g.s === 'intro') { intro(g, u, t, 'Tap your big button right on the beat. Perfect timing and long combos score the most. 32 beats.'); return; }
    // the pulse itself: a bright ring and core that the scene's rings are born from
    hc.save(); hc.strokeStyle = `rgba(255,205,90,${.55 + .45 * pulse})`; hc.lineWidth = (4 + 8 * pulse) * u; hc.beginPath(); hc.arc(cx, cy, (74 + 18 * pulse) * u, 0, 7); hc.stroke();
    hc.fillStyle = `rgba(255,236,190,${.1 + .35 * pulse})`; hc.beginPath(); hc.arc(cx, cy, (58 + 8 * pulse) * u, 0, 7); hc.fill(); hc.restore();
    if ((g.s === 'count' || g.s === 'intro') && bi < 0) { text('GET READY', cx, ch * .27, 28 * u, '#fff', 'center', DISP, { w: 700 }); countNum(Math.min(4, -bi), phase, cx, cy, 80 * u); }
    else if (g.s === 'play') { const k = Math.max(0, Math.min(g.beats, bi + 1)); text(String(k), cx, cy + 2 * u, 44 * u, '#fff', 'center', DISP, { w: 700 }); }
    glow('TAP ON THE BEAT', cx, 44 * u, 32 * u, '#ffd36a');
    // 32 beat dots along the bottom
    const bw = Math.min(cw * .8, 1100 * u), bx0 = cx - bw / 2;
    for (let i = 0; i < g.beats; i++) { const x = bx0 + (i + .5) * bw / g.beats, done = g.s === 'play' && i <= bi, cur = g.s === 'play' && i === bi; hc.beginPath(); hc.fillStyle = cur ? '#fff' : done ? 'rgba(255,205,90,.95)' : 'rgba(255,255,255,.22)'; hc.arc(x, ch - 44 * u, (cur ? 9 + 5 * pulse : 6) * u, 0, 7); hc.fill(); }
    // leaderboard: names with bars
    const top = g.top.slice(0, 5), best = Math.max(1, ...top.map((p) => p[1])); pill(cw - 330 * u, 74 * u, 312 * u, 42 * u + top.length * 40 * u, 'rgba(255,205,90,.45)', .6);
    text('LEADERS', cw - 174 * u, 96 * u, 15 * u, '#ffd36a', 'center', DISP, { w: 700 });
    top.forEach(([id, sc], i) => { const y = 128 * u + i * 40 * u, c = col(hueOf(id), 1, 72), bw2 = 280 * u * sc / best; hc.fillStyle = col(hueOf(id), .35, 50); hc.fillRect(cw - 318 * u, y - 14 * u, bw2, 28 * u); text(nameOf(id).slice(0, 11), cw - 310 * u, y, 18 * u, c, 'left', FONT, { w: 700 }); text(String(sc), cw - 28 * u, y, 18 * u, '#fff', 'right', FONT, { w: 700 }); });
    // judgements pop up and rise next to the name that earned them
    judge.slice(-6).forEach((j, i) => { const age = (t - j.t) / 1.6, r = ro.get(j.id); if (!r) return; const big = j.j === 'PERFECT', c = j.j === 'MISS' ? '#ff6b86' : big ? '#ffe08a' : col(r[2], 1, 72); hc.save(); hc.globalAlpha = Math.max(0, 1 - age * age); text(`${r[1].slice(0, 10)}  ${j.j}${j.combo > 1 ? ' x' + j.combo : ''}`, 28 * u, (160 + i * 34 - age * 26) * u, (big ? 24 : 19) * u, c, 'left', FONT, { w: 700 }); hc.restore(); });
  }
  function drawLast(g, u, t) {
    const cx = cw / 2, cy = ch * .45, alive = new Set(g.alive);
    if (g.s === 'intro') { intro(g, u, t, 'A shape is called. Tap that shape on your phone before the ring runs out. Miss it and you are out. Last one standing wins.'); return; }
    text(`ROUND ${g.round}`, cx, 36 * u, 26 * u, '#cfe', 'center', DISP, { w: 700 });
    glow(`${alive.size} STANDING`, cw - 24 * u, 38 * u, 28 * u, '#19ff7a', 'right');
    if (g.s === 'call' || g.s === 'resolve') {
      const pop = g.s === 'call' ? 1 + .25 * Math.pow(Math.max(0, 1 - (g.span - g.left) / 260), 2) : 1;
      hc.save(); hc.translate(cx, cy); hc.scale(pop, pop); hc.shadowColor = g.s === 'call' ? '#19ff7a' : '#ff4a66'; hc.shadowBlur = 50 * u;
      rawOnly++; text(GLYPHS[g.target], 0, 0, 240 * u, g.s === 'call' ? '#eafff0' : 'rgba(255,255,255,.3)', 'center', SANS, { ink: 6 }); rawOnly--; hc.restore();
      hc.fillStyle = 'rgba(0,4,3,.55)'; hc.fillRect(0, 70 * u, cw, 46 * u);
      if (g.s === 'call') glow('TAP THIS SHAPE', cx, 94 * u, 34 * u, '#fff'); else glow(g.msg, cx, 94 * u, 34 * u, g.out && g.out.length ? '#ff6b86' : '#9dffb8');
    }
    // everyone as a tile with a name: standing ones lit, out ones dark and crossed (at most 3 rows, names never smaller than 13 units)
    const rows = [...ro.values()].filter((r) => r[5] || alive.has(r[0])), n = rows.length, per = n <= 10 ? Math.max(1, n) : n <= 20 ? Math.ceil(n / 2) : 10, sz = Math.min(190 * u, (cw - 60 * u) / per);
    rows.forEach((r, i) => {
      const row = Math.floor(i / per), inRow = Math.min(per, n - row * per), x = cw / 2 + ((i % per) - (inRow - 1) / 2) * sz, y = ch - (46 + row * 58) * u, a = alive.has(r[0]), outNow = g.out && g.out.includes(r[0]);
      hc.save(); hc.globalAlpha = a ? 1 : .3;
      text(GLYPHS[r[3] % GLYPHS.length], x, y - 10 * u, 28 * u, a ? col(r[2], 1, 68) : '#889', 'center', SANS, { ink: 3 });
      let px = 15 * u, nm = r[1]; hc.font = `700 ${px}px ${FONT}`; while (hc.measureText(nm).width > sz * .96 && px > 13 * u) { px -= .5 * u; hc.font = `700 ${px}px ${FONT}`; } while (hc.measureText(nm).width > sz * .96 && nm.length > 3) nm = nm.slice(0, -2) + '…';
      text(nm, x, y + 18 * u, px, a ? col(r[2], 1, 88, 60) : '#99a', 'center', FONT, { w: 700 });
      if (!a) { hc.strokeStyle = outNow ? '#ff4a66' : 'rgba(255,255,255,.4)'; hc.lineWidth = 3 * u; hc.beginPath(); hc.moveTo(x - 18 * u, y - 26 * u); hc.lineTo(x + 18 * u, y + 28 * u); hc.stroke(); }
      hc.restore();
    });
  }
  function confetti(age, u, hues, n) { // deterministic pieces falling (no state kept)
    for (let i = 0; i < n; i++) {
      const h1 = Math.abs(Math.sin(i * 91.7) * 43758.5) % 1, h2 = Math.abs(Math.sin(i * 12.9 + 4.1) * 23421.6) % 1, h3 = Math.abs(Math.sin(i * 3.3 + 1.7) * 9731.1) % 1;
      const x = h1 * cw + Math.sin(age * (1.5 + h2 * 2) + i) * 24 * u, y = ((age * (120 + h3 * 220) * u) + h2 * ch * .6 - ch * .15) % (ch * 1.1);
      hc.save(); hc.translate(x, y); hc.rotate(age * (2 + h3 * 5) + i); hc.fillStyle = col(hues[i % hues.length] + h2 * 30, .95, 62); hc.fillRect(-6 * u, -3 * u, 12 * u, 6 * u * Math.abs(Math.cos(age * 6 + i))); hc.restore();
    }
  }
  function drawResult(r, u, t) {
    const cx = cw / 2, t0 = once('res' + r.title, t), tm = t - t0;
    hc.fillStyle = 'rgba(0,4,3,.62)'; hc.fillRect(0, 0, cw, ch);
    const wid = (r.w && r.w[0]) || (r.lines[0] && r.lines[0].id), c = /GREEN/.test(r.title) ? col(TEAM[0].h, 1, 64) : /PINK/.test(r.title) ? col(TEAM[1].h, 1, 64) : col(hueOf(wid, 140), 1, 66);
    const won = !/^(IT IS A TIE|NOBODY|NOT ENOUGH)/.test(r.title) && ((r.w && r.w.length) || /TEAM/.test(r.title));
    if (won) confetti(tm, u, [hueOf(wid, 140), 50, 190, 320], 90);
    text(won ? 'WINNER' : /TIE/.test(r.title) ? 'DEAD HEAT' : 'GAME OVER', cx, ch * .17, 26 * u, 'rgba(220,255,230,.9)', 'center', DISP, { w: 700 });
    const px = Math.min(76, 1500 / Math.max(14, r.title.length)) * u, ls = wrapLines(r.title, cw * .86, px, DISP);
    banner(ls.slice(0, 2), ch * .3, px, c, t0, t);
    const y0 = ch * .47; pill(cx - 330 * u, y0 - 28 * u, 660 * u, 44 * u + Math.min(5, r.lines.length) * 40 * u, 'rgba(25,255,122,.4)', .6);
    r.lines.slice(0, 5).forEach((l, i) => { const y = y0 + 6 * u + i * 40 * u, c2 = col(hueOf(l.id, 140), 1, 72); text(`${i + 1}`, cx - 300 * u, y, 24 * u, 'rgba(220,255,230,.7)', 'left', DISP, { w: 700 }); text(l.name.slice(0, 14), cx - 250 * u, y, 26 * u, c2, 'left', FONT, { w: 700 }); text(`${l.score} ${r.unit}`, cx + 300 * u, y, 22 * u, '#eafff0', 'right', FONT, { w: 700 }); });
    text('BACK TO THE VISUALS SHORTLY', cx, ch - 22 * u, 14 * u, 'rgba(200,255,220,.75)');
  }

  // ---------- the loop (only while this page is on screen) ----------
  const showing = () => root.offsetParent !== null && document.visibilityState === 'visible';
  let raf = 0, lastCycle = now(), lastPaint = 0, lastQr = 0;
  function loop() {
    raf = requestAnimationFrame(loop);
    if (!showing()) return;
    if (!cw) size(); if (!cw) return;
    const t = now();
    if (t - lastPaint > 1) { lastPaint = t; paintState(); }
    if (t - lastQr > .3) { lastQr = t; const q = $('.jk-qr'); if (q.classList.contains('off') || !cw) qrBox = null; else { const a = q.getBoundingClientRect(), r = stage.getBoundingClientRect(), k = cw / Math.max(1, r.width); qrBox = q.classList.contains('big') ? null : { x: (a.left - r.left) * k, y: (a.top - r.top) * k, w: a.width * k, h: a.height * k }; } }
    sg.demo(t, !ST.running);
    if (!ST.running && t - lastCycle > 25) { lastCycle = t; sg.setScene((sg.scene + 1) % SCENES.length, t); }
    sg.draw(t); drawn++;
    if (!knobs.noHud) drawHud(t); else hc.clearRect(0, 0, cw, ch);
  }
  raf = requestAnimationFrame(loop);
  paintState(); size();
})();
