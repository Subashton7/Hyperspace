'use strict';
// LOOKS + show runner (2026-11-29).
// A Look is a saved picture of everything that is live right now. Click a tile to bring that exact picture back;
// click the lit tile again to switch it off. A row of looks = a show; BACK / NEXT step through them.
// State: S.looks = { list: [{ id, name, img, items: [...] }], auto: { every, onDrop, cur } }.
//   item (grid)  = { t: 'g', l, c, deck, id, lop, lblend, loff }   id = the clip that sat in that slot when saved
//   item (free)  = { t: 'f', id, lop, lblend, loff }               id = the clip in S.patGrid.tiles (pattern tile)
// Recall uses VJ.toggleClip / VJ.free.toggle, so the Fade slider gives a crossfade. Things already on are never restarted.
// Beats come only from VJ.onBeat (real beats): in silence "change every N beats" holds and says so. No timers.
(() => {
  const VJ = window.VJ; if (!VJ || !VJ.registerTab) return;
  const el = VJ.el;
  const S = () => VJ.S;
  let wrap = null, msg = '', beatsSeen = 0, lastBeatT = 0, delArm = null, delTimer = 0, uidN = 0, lastStatusT = 0;

  function st() {
    const s = S(); if (!s.looks || typeof s.looks !== 'object') s.looks = {};
    if (!Array.isArray(s.looks.list)) s.looks.list = [];
    if (!s.looks.auto || typeof s.looks.auto !== 'object') s.looks.auto = {};
    const a = s.looks.auto; if (!(a.every > 0)) a.every = 0; a.onDrop = !!a.onDrop; if (typeof a.cur !== 'string') a.cur = '';
    return s.looks;
  }
  const newId = () => 'lk' + Date.now().toString(36) + (++uidN) + Math.floor(Math.random() * 1296).toString(36);

  /* ---------- keys: one string per live thing */
  const entKey = (x) => x.l === -1 ? 'f:' + x.e.clip.id : 'g:' + x.e.deck + ':' + x.l + ':' + x.e.c;
  const itemKey = (it) => it.t === 'f' ? 'f:' + it.id : 'g:' + it.deck + ':' + it.l + ':' + it.c;
  function resolve(it) {
    const s = S();
    if (it.t === 'f') { const tiles = (s.patGrid && s.patGrid.tiles) || []; const clip = tiles.find(t => t && t.id === it.id); return clip ? { it, key: itemKey(it), free: true, clip } : null; }
    const L = s.layers[it.l]; const clip = L && L.decks && L.decks[it.deck] && L.decks[it.deck][it.c];
    return clip && clip.id === it.id ? { it, key: itemKey(it), free: false, l: it.l, c: it.c, deck: it.deck, clip } : null;
  }
  const liveNow = () => VJ.stackEntries().filter(x => !x.e.fout);

  /* ---------- saving */
  function still() {
    try {
      const cv = document.createElement('canvas'); cv.width = 160; cv.height = 90; const g = cv.getContext('2d');
      g.fillStyle = '#000'; g.fillRect(0, 0, 160, 90);
      if (VJ.comp && VJ.comp.width) g.drawImage(VJ.comp, 0, 0, 160, 90);
      for (const q of [0.7, 0.55, 0.4, 0.25]) { const u = cv.toDataURL('image/jpeg', q); if (u.length < 13000) return u; }
      return cv.toDataURL('image/jpeg', 0.15);
    } catch (e) { return ''; }
  }
  function snapshot() {
    return VJ.stackEntries().filter(x => !x.e.fout).map(({ l, e }) => {
      const k = e.clip, mix = { lop: k.lop == null ? null : k.lop, lblend: k.lblend == null ? null : k.lblend, loff: !!k.loff };
      return l === -1 ? Object.assign({ t: 'f', id: k.id }, mix) : Object.assign({ t: 'g', l, c: e.c, deck: e.deck, id: k.id }, mix);
    });
  }
  function save(name) {
    const items = snapshot(); if (!items.length) { say('Nothing is playing yet. Turn something on, then save.'); return null; }
    const L = st(); const look = { id: newId(), name: name || ('Look ' + (L.list.length + 1)), img: still(), items };
    L.list.push(look); L.auto.cur = look.id; VJ.changed(); say('Saved "' + look.name + '".'); draw(); return look;
  }
  function saveOver(look) {
    const items = snapshot(); if (!items.length) { say('Nothing is playing yet, so there is nothing to save over this look.'); return; }
    look.items = items; look.img = still(); st().auto.cur = look.id; VJ.changed(); say('"' + look.name + '" now holds what is playing.'); draw();
  }

  /* ---------- recall */
  const isVid = (clip) => clip && clip.kind === 'video';
  // Makes the live set equal to `want` (Map key -> resolved item).
  function apply(want) {
    const startDeck = S().deck, ents = VJ.stackEntries(), max = VJ.maxVideos();
    const byKey = new Map(ents.map(x => [entKey(x), x]));
    const out = ents.filter(x => !x.e.fout && !want.has(entKey(x)));
    const fadeOthers = ents.filter(x => x.e.fout && !want.has(entKey(x)));
    // video limit: outgoing entries that are fading still play, so a crossfade can double the videos
    let hard = 0;
    if (VJ.fade.ms() > 0) {
      let stay = 0, inc = 0;
      want.forEach((r, k) => { if (isVid(r.clip)) { if (byKey.has(k)) stay++; else inc++; } });
      const fading = out.filter(x => isVid(x.e.clip)).length + fadeOthers.filter(x => isVid(x.e.clip)).length;
      if (stay + inc + fading > max) {
        out.filter(x => isVid(x.e.clip)).concat(fadeOthers.filter(x => isVid(x.e.clip))).forEach(x => { VJ.removeEntry(x.l, x.e); hard++; });
        for (let i = out.length - 1; i >= 0; i--) if (isVid(out[i].e.clip)) out.splice(i, 1);
      }
    }
    const sel0 = S().sel; // a deck hop resets what the user had picked: put it back afterwards
    let hops = 0; const goDeck = (d) => { if (d !== S().deck && d >= 0 && d < S().decks.length) { VJ.switchDeck(d); hops++; } };
    try {
      // outgoing: pattern tiles first, then this deck, then the other decks (one hop per deck)
      out.filter(x => x.l === -1).forEach(x => VJ.free.toggle(x.e.clip));
      const groups = new Map(); out.filter(x => x.l !== -1).forEach(x => { const a = groups.get(x.e.deck) || []; a.push(x); groups.set(x.e.deck, a); });
      const cd = S().deck; [...groups.keys()].sort((a, b) => (a === cd ? -1 : 0) - (b === cd ? -1 : 0) || a - b).forEach(d => { goDeck(d); groups.get(d).forEach(x => VJ.toggleClip(x.l, x.e.c)); });
      // incoming, in the saved order
      want.forEach((r, k) => {
        const have = byKey.get(k); if (have && !have.e.fout) return;   // already on: leave it alone, no restart
        if (r.free) VJ.free.toggle(r.clip); else { goDeck(r.deck); VJ.toggleClip(r.l, r.c); }
      });
    } finally { if (S().deck !== startDeck) goDeck(startDeck); if (hops && sel0) S().sel = sel0; }
    // mix settings (after the toggles: toggling resets the on/off of a clip)
    want.forEach(r => {
      const k = r.clip, it = r.it;
      if (it.lop == null) delete k.lop; else k.lop = it.lop;
      if (it.lblend != null) k.lblend = it.lblend;
      k.loff = !!it.loff;
    });
    return { hard, hops, off: out.length };
  }
  function wantOf(look) {
    const want = new Map(); let missing = 0;
    look.items.forEach(it => { const r = resolve(it); if (r) want.set(r.key, r); else missing++; });
    return { want, missing };
  }
  function litLook() {
    const live = new Set(liveNow().map(entKey)); if (!live.size) return null;
    for (const look of st().list) {
      const { want } = wantOf(look); if (want.size !== live.size) continue;
      let same = true; want.forEach((r, k) => { if (!live.has(k)) same = false; }); if (same) return look;
    }
    return null;
  }
  function find(idOrIndex) { const L = st().list; return typeof idOrIndex === 'number' ? L[idOrIndex] : L.find(x => x.id === idOrIndex); }
  function recall(idOrIndex) {
    const look = find(idOrIndex); if (!look) return false;
    const { want, missing } = wantOf(look); const r = apply(want);
    st().auto.cur = look.id; beatsSeen = 0; VJ.changed();
    let m = '"' + look.name + '" is on.';
    if (missing) m += ' ' + missing + (missing === 1 ? ' thing' : ' things') + ' in this look ' + (missing === 1 ? 'is' : 'are') + ' no longer there.';
    if (r.hard) m += ' Videos were switched off hard to stay under the video limit.';
    say(m); refresh(); return true;
  }
  function recallToggle(look) {
    const lit = litLook();
    if (lit && lit.id === look.id) { apply(new Map()); beatsSeen = 0; say('"' + look.name + '" is off.'); refresh(); return false; }
    return recall(look.id);
  }
  function baseIndex() {
    const L = st().list, lit = litLook(); if (lit) return L.indexOf(lit);
    return L.findIndex(x => x.id === st().auto.cur);
  }
  function step(dir) {
    const L = st().list; if (!L.length) { say('Save a look first.'); return false; }
    const b = baseIndex(); let i;
    if (b < 0) i = dir > 0 ? 0 : L.length - 1; else i = (b + dir + L.length) % L.length;
    return recall(i);
  }
  const next = () => step(1), back = () => step(-1);
  function current() { const lit = litLook(); if (lit) return lit; return st().list.find(x => x.id === st().auto.cur) || null; }

  /* ---------- beats and drops (real ones only) */
  VJ.onBeat(() => {
    lastBeatT = performance.now();
    const a = st().auto; if (!(a.every > 0) || st().list.length < 2) { refreshStatus(); return; }
    beatsSeen++;
    if (beatsSeen >= a.every) { beatsSeen = 0; next(); } else refreshStatus();
  });
  VJ.on('drop', () => { if (st().auto.onDrop && st().list.length > 1) next(); });
  VJ.on('load', () => { beatsSeen = 0; delArm = null; draw(); });
  VJ.on('state', () => refresh());
  VJ.on('deck', () => refresh());

  /* ---------- the tab */
  function say(t) { msg = t; refreshStatus(); }
  const css = document.createElement('style');
  css.textContent = '.lk-wrap{display:flex;flex-direction:column;gap:12px}.lk-strip{display:flex;gap:12px;align-items:center;flex-wrap:wrap}' +
    '.lk-run{display:flex;flex-direction:column;gap:8px;padding:10px;border:1px solid var(--line);border-radius:6px}.lk-big{display:flex;gap:10px}' +
    '.lk-big button{font-size:18px;font-weight:700;letter-spacing:2px;padding:14px 34px;min-width:130px}' +
    '.lk-main{display:flex;gap:12px;align-items:flex-start}.lk-main>.lk-grid{flex:1 1 auto;min-width:0}.lk-main>.lk-run{flex:0 0 290px}.lk-main .lk-big button{flex:1;min-width:0;padding:12px 10px}' +
    '.lk-now{font-size:14px}.lk-now b{color:var(--hot,var(--live))}.lk-msg{color:var(--dim);font-size:12px;min-height:16px}' +
    '.lk-every{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.lk-every button.on{background:var(--hot,var(--live));color:#000}' +
    '.lk-grid{display:grid;grid-template-columns:repeat(auto-fill,176px);gap:12px}.lk-tile{width:176px}' +
    '.lk-pic{width:176px;height:99px;position:relative;border:1px solid var(--line);border-radius:4px;overflow:hidden;cursor:pointer;background:#000}' +
    '.lk-pic img{width:100%;height:100%;display:block;object-fit:cover}.lk-tile.on .lk-pic{border-color:var(--hot,var(--live));box-shadow:0 0 0 2px var(--hot,var(--live)) inset}' +
    '.lk-badge{position:absolute;right:5px;top:5px;font-size:10px;font-weight:700;letter-spacing:1px;padding:1px 6px;border-radius:3px;background:var(--hot,var(--live));color:#000;display:none}.lk-tile.on .lk-badge{display:block}' +
    '.lk-name{margin:4px 0 2px;font-size:12px;cursor:text;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.lk-name input{width:100%;box-sizing:border-box}' +
    '.lk-btns{display:flex;gap:4px;flex-wrap:wrap}.lk-btns button{font-size:11px;padding:2px 6px}.lk-btns button.arm{background:#c0392b;color:#fff}';
  document.head.appendChild(css);

  const qs = (sel) => wrap && wrap.querySelector(sel);
  function refreshStatus() {
    if (!wrap || !wrap.isConnected) return;
    const L = st().list, cur = current(), b = baseIndex(), a = st().auto;
    const nx = L.length ? L[(b + 1 + L.length) % L.length] : null;
    const now = qs('.lk-now');
    if (now) { now.textContent = ''; now.appendChild(document.createTextNode('On now: ')); now.appendChild(el('b', '', cur ? cur.name : 'no look')); now.appendChild(document.createTextNode('   Next: ')); now.appendChild(el('b', '', nx ? nx.name : 'none')); }
    const m = qs('.lk-msg'); if (!m) return;
    let t = msg;
    if (a.every > 0) {
      const heard = lastBeatT && performance.now() - lastBeatT < Math.max(2500, 2.5 * 60000 / Math.max(40, S().bpm || 120));
      const pre = L.length < 2 ? 'Needs at least two looks to change by itself.' : !heard ? 'Waiting for a beat. The look holds until music (or MIDI clock) gives beats.' : 'Next look in ' + Math.max(1, a.every - beatsSeen) + ' beats.';
      t = pre + (msg ? ' ' + msg : '');
    }
    m.textContent = t;
  }
  function refresh() {
    if (!wrap || !wrap.isConnected) return;
    const lit = litLook(); wrap.querySelectorAll('.lk-tile').forEach(t => t.classList.toggle('on', !!lit && t.dataset.id === lit.id));
    refreshStatus();
  }
  function disarm() { delArm = null; if (delTimer) { clearTimeout(delTimer); delTimer = 0; } }
  function move(i, d) { const L = st().list, j = i + d; if (j < 0 || j >= L.length) return; const t = L[i]; L[i] = L[j]; L[j] = t; VJ.changed(); draw(); }
  function startRename(look, nameEl) {
    nameEl.textContent = ''; const inp = el('input'); inp.value = look.name; nameEl.appendChild(inp); inp.focus(); inp.select();
    let done = false; const fin = (ok) => { if (done) return; done = true; if (ok) { look.name = (inp.value || '').trim() || look.name; VJ.changed(); } draw(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') fin(true); else if (e.key === 'Escape') fin(false); e.stopPropagation(); };
    inp.onblur = () => fin(true); inp.onclick = (e) => e.stopPropagation();
  }
  function draw() {
    if (!wrap || !wrap.isConnected) return;
    wrap.textContent = '';
    const L = st().list, a = st().auto;
    const strip = el('div', 'lk-strip', ''); const sv = el('button', 'lk-save', "Save what's playing as a Look"); sv.onclick = () => save(); strip.appendChild(sv);
    strip.appendChild(el('span', 'lk-hint', 'Click a look to bring it back. Click it again to switch it off.')); wrap.appendChild(strip);
    const run = el('div', 'lk-run', ''); const big = el('div', 'lk-big', '');
    const bb = el('button', 'lk-back', 'BACK'); bb.onclick = () => back(); const nb = el('button', 'lk-next', 'NEXT'); nb.onclick = () => next(); big.appendChild(bb); big.appendChild(nb); run.appendChild(big);
    run.appendChild(el('div', 'lk-now', ''));
    const ev = el('div', 'lk-every', ''); ev.appendChild(el('span', '', 'Change look every'));
    [['Off', 0], ['8', 8], ['16', 16], ['32', 32], ['64', 64]].forEach(([t, n]) => { const b = el('button', a.every === n ? 'on' : '', t); b.dataset.n = n; b.onclick = () => { a.every = n; beatsSeen = 0; VJ.changed(); draw(); }; ev.appendChild(b); });
    ev.appendChild(el('span', '', 'beats')); run.appendChild(ev);
    const dr = el('label', 'lk-drop', ''); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!a.onDrop; cb.onchange = () => { a.onDrop = cb.checked; VJ.changed(); };
    dr.appendChild(cb); dr.appendChild(document.createTextNode(' Jump to the next look on a drop')); run.appendChild(dr);
    run.appendChild(el('div', 'lk-msg', ''));
    if (!L.length) wrap.appendChild(el('div', 'empty', 'No looks yet. Turn some clips on, then press "Save what\'s playing as a Look".'));
    const grid = el('div', 'lk-grid', '');
    L.forEach((look, i) => {
      const t = el('div', 'lk-tile', ''); t.dataset.id = look.id;
      const pic = el('div', 'lk-pic', ''); if (look.img) { const im = el('img'); im.src = look.img; im.draggable = false; pic.appendChild(im); }
      pic.appendChild(el('span', 'lk-badge', 'ON')); pic.onclick = () => recallToggle(look); t.appendChild(pic);
      const nm = el('div', 'lk-name', look.name); nm.title = 'Click to rename'; nm.onclick = () => startRename(look, nm); t.appendChild(nm);
      const bt = el('div', 'lk-btns', '');
      const l = el('button', 'lk-left', '◀'); l.title = 'Move left'; l.onclick = () => move(i, -1); const r = el('button', 'lk-right', '▶'); r.title = 'Move right'; r.onclick = () => move(i, 1);
      const so = el('button', 'lk-over', 'Save over'); so.title = 'Replace this look with what is playing now'; so.onclick = () => saveOver(look);
      const dl = el('button', 'lk-del', delArm === look.id ? 'Sure?' : 'Delete');
      if (delArm === look.id) dl.classList.add('arm');
      dl.onclick = () => {
        if (delArm === look.id) { disarm(); const k = st().list.indexOf(look); if (k >= 0) st().list.splice(k, 1); if (st().auto.cur === look.id) st().auto.cur = ''; VJ.changed(); say('Deleted "' + look.name + '".'); draw(); }
        else { disarm(); delArm = look.id; delTimer = setTimeout(() => { delArm = null; delTimer = 0; draw(); }, 4000); draw(); }
      };
      [l, r, so, dl].forEach(b => bt.appendChild(b)); t.appendChild(bt); grid.appendChild(t);
    });
    const main = el('div', 'lk-main', ''); main.appendChild(grid); main.appendChild(run); wrap.appendChild(main); // look tiles first (left), show runner beside them, so the tiles are always in view
    refresh();
  }

  VJ.registerTab('looks', 'LOOKS', (body) => { wrap = el('div', 'lk-wrap', ''); body.appendChild(wrap); st(); draw(); }, { front: true });
  // keep the "Next look in N beats / waiting for a beat" line fresh (cheap, only while the tab is showing)
  VJ.onFrame((now) => { if (wrap && wrap.isConnected && now - lastStatusT > 500) { lastStatusT = now; if (st().auto.every > 0) refreshStatus(); } });

  VJ.looks = {
    save: (name) => { const l = save(name); return l ? l.id : null; },
    recall: (idOrIndex) => recall(idOrIndex),
    next, back,
    list: () => st().list.map(l => ({ id: l.id, name: l.name, count: l.items.length })),
    current: () => { const c = current(); return c ? { id: c.id, name: c.name, lit: !!litLook() } : null; },
    _lit: () => { const l = litLook(); return l ? l.id : null; }
  };
})();
