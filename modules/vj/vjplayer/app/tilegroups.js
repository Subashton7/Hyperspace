'use strict';
/* Tile groups + tile scrub (2026-12-02).
   GROUPS
   - Drag a box over the grid (start on an empty slot or the space around the tiles) to highlight tiles. Shift + drag adds to what is highlighted.
   - Shift + click a tile adds it to / takes it out of the highlight (it does not switch the tile on or off).
   - Ctrl + 1..9 saves the highlighted tiles as group 1..9.
   - 1..9 switches that group: all on -> all off, otherwise the ones that are off come on (like the column button). A fading-out tile counts as off.
     The number also becomes the ACTIVE group: its tiles are highlighted and Shift + click / Shift + drag now add to or take away from THAT group.
     This works for a number that has no tiles yet too: press it, then Shift + click tiles to fill it.
   - Esc, or a click on the empty space around the grid, ends it. Right-click a number in the strip above the grid to empty that group.
   - Groups hold clip ids (S.tileGroups = { '1': [ids] }), so a tile can be moved around the grid and stays in its group.
     A group can hold tiles from several decks: switching it hops to each other deck, switches its tiles there and comes back (like Looks), so they all play.
   - The number keys 1-4 used to play MPC pads from the computer keyboard; they now belong to the groups (the Q-R / A-F / Z-V rows still play MPC pads).
   SCRUB
   - The bottom strip of every video tile is a scrub bar: drag along it to move that video to any point.
     On a playing tile it jumps the video there; on a stopped tile it sets where the video starts the next time it is switched on. */
(() => {
  const S = () => VJ.S;
  const sel = new Set();          // loose highlight (clip ids), used while no group is active
  let active = 0;                 // group number shown / edited, 0 = none
  let msgT = 0;

  const groups = () => { const s = S(); if (!s.tileGroups || typeof s.tileGroups !== 'object' || Array.isArray(s.tileGroups)) s.tileGroups = {}; return s.tileGroups; };
  const members = (n) => (groups()[n] || []);
  const names = () => { const s = S(); if (!s.tileGroupNames || typeof s.tileGroupNames !== 'object' || Array.isArray(s.tileGroupNames)) s.tileGroupNames = {}; return s.tileGroupNames; };
  const nameOf = (n) => names()[n] || '';
  const G = (n) => 'Group ' + n + (nameOf(n) ? ' "' + nameOf(n) + '"' : ''); // for messages
  function rename(n, txt) { const t = String(txt || '').trim().slice(0, 24); if (t) names()[n] = t; else delete names()[n]; VJ.changed(); paint(); tell(); return t; }
  const highlighted = () => (active ? new Set(members(active)) : sel);
  function posOf(id) {
    const L = S().layers;
    for (let l = 0; l < L.length; l++) { const c = L[l].clips.findIndex(x => x && x.id === id); if (c >= 0) return { l, c }; }
    return null;
  }
  const clipOf = (id) => { const p = posOf(id); return p ? S().layers[p.l].clips[p.c] : null; };
  // where a tile is on ANY deck: { d, l, c }
  function posAll(id) {
    const L = S().layers;
    for (let d = 0; d < S().decks.length; d++) for (let l = 0; l < L.length; l++) { const row = L[l].decks[d] || [], c = row.findIndex(x => x && x.id === id); if (c >= 0) return { d, l, c }; }
    return null;
  }
  const where = (n) => members(n).map(posAll).filter(Boolean);
  const isOn = (p) => VJ.stackEntries().some(x => x.l === p.l && x.e.deck === p.d && x.e.c === p.c && !VJ.fade.isFadingOut(x.e)); // a fading-out tile counts as off
  const allOn = (n) => { const ps = where(n); return ps.length > 0 && ps.every(isOn); };
  // switch these tiles: the open deck first, then one hop per other deck, then back (what you had picked is put back)
  function flipAll(ps) {
    if (!ps.length) return;
    const start = S().deck, sel0 = S().sel; let hops = 0;
    const byDeck = new Map(); ps.forEach(p => { const a = byDeck.get(p.d) || []; a.push(p); byDeck.set(p.d, a); });
    const order = [...byDeck.keys()].sort((a, b) => (a === start ? -1 : 0) - (b === start ? -1 : 0) || a - b);
    try { order.forEach(d => { if (d !== S().deck) { VJ.switchDeck(d); hops++; } byDeck.get(d).forEach(p => VJ.toggleClip(p.l, p.c)); }); }
    finally { if (S().deck !== start) VJ.switchDeck(start); if (hops && sel0) { S().sel = sel0; VJ.refreshLive(); } }
  }

  // ---------------- actions (also VJ.tileGroups, for tests and MIDI later)
  function toggleGroup(n) {
    const ps = where(n); if (!ps.length) return 0;
    const on = ps.every(isOn);
    flipAll(ps.filter(p => on ? isOn(p) : !isOn(p)));
    return on ? -1 : 1;
  }
  // all of group n on (want = true) or off (want = false), for hold-to-play pads. Returns how many tiles changed.
  function setGroup(n, want) {
    const ps = where(n).filter(p => isOn(p) !== want); flipAll(ps);
    paint(); tell(); return ps.length;
  }
  function press(n) {
    active = n; sel.clear();
    const had = members(n).length, decks = new Set(where(n).map(p => p.d)).size;
    const r = toggleGroup(n);
    if (!had) msg(G(n) + ' is empty. Shift + click tiles (or Shift + drag a box) to put them in it.');
    else if (!r) msg(G(n) + ': its tiles are not on the grid any more.');
    else if (decks > 1) msg(G(n) + (r > 0 ? ' ON' : ' OFF') + ' on ' + decks + ' decks · Shift + click tiles to add or take them out.');
    else msg(G(n) + (r > 0 ? ' ON' : ' OFF') + ' · Shift + click tiles to add or take them out.');
    paint(); tell();
  }
  function saveGroup(n) {
    const ids = [...highlighted()];
    if (!ids.length) { msg('Highlight some tiles first (drag a box or Shift + click), then Ctrl + ' + n + '.'); return false; }
    groups()[n] = ids; active = n; sel.clear(); VJ.changed();
    msg('Saved ' + ids.length + ' tile' + (ids.length > 1 ? 's' : '') + ' as ' + G(n).replace(/^Group/, 'group') + '. Press ' + n + ' to switch them. Right-click its number to name it.'); paint(); tell(); return true;
  }
  function clearGroup(n) { delete groups()[n]; if (active === n) active = 0; VJ.changed(); msg(G(n) + ' emptied.'); paint(); tell(); }
  function flip(id) { // Shift + click
    if (active) {
      const g = members(active).slice(), i = g.indexOf(id);
      if (i >= 0) g.splice(i, 1); else g.push(id);
      if (g.length) groups()[active] = g; else delete groups()[active];
      VJ.changed(); msg((i >= 0 ? 'Taken out of' : 'Added to') + ' ' + G(active).replace(/^Group/, 'group') + ' (' + g.length + ' tile' + (g.length === 1 ? '' : 's') + ').');
    } else if (sel.has(id)) sel.delete(id); else sel.add(id);
    paint(); tell();
  }
  function addIds(ids) {
    if (active) { const g = members(active).slice(); ids.forEach(id => { if (!g.includes(id)) g.push(id); }); if (g.length) groups()[active] = g; VJ.changed(); msg('Group ' + active + ' now has ' + g.length + ' tiles.'); tell(); }
    else ids.forEach(id => sel.add(id));
  }
  function clearAll() { active = 0; sel.clear(); msg(''); paint(); tell(); }
  const tell = () => VJ.emit('tilegroups'); // the Launchpad groups page and MPC group pads relight

  // ---------------- look
  const css = document.createElement('style');
  css.textContent = `
#tgbar{display:flex;align-items:center;gap:4px;margin:0 0 6px;flex-wrap:wrap;font-size:11px}
#tgbar .tg-t{opacity:.7;margin-right:4px;letter-spacing:.08em}
#tgbar button.tg-n{min-width:26px;padding:2px 6px;opacity:.4;background:transparent;color:inherit}
#tgbar button.tg-n.tg-set{opacity:1;color:var(--accent,#19d3e6);border-color:var(--accent,#19d3e6)}
#tgbar button.tg-n.tg-on{background:rgba(255,46,154,.22);color:#ff4fae;border-color:#ff2e9a;box-shadow:0 0 6px rgba(255,46,154,.6)}
#tgbar button.tg-n.tg-act{outline:2px solid #fff;outline-offset:1px;opacity:1}
#tgbar input.tg-name{width:90px;font:inherit;padding:0 3px;background:#000;color:#fff;border:1px solid var(--accent,#19d3e6)}
#tgbar .tg-msg{margin-left:8px;opacity:.85}
.slot.tg-sel:before{content:"";position:absolute;inset:0;pointer-events:none;z-index:3;box-shadow:inset 0 0 0 3px #19d3e6,inset 0 0 14px rgba(25,211,230,.55);background:rgba(25,211,230,.18)}
.slot .tg-badge{position:absolute;top:2px;right:2px;z-index:4;font:bold 9px/1 monospace;padding:2px 3px;border-radius:2px;background:rgba(0,0,0,.72);color:var(--accent,#19d3e6);pointer-events:none}
.slot .tg-badge:empty{display:none}
.slot .tg-scrub{position:absolute;left:0;right:0;bottom:0;height:16px;z-index:5;cursor:ew-resize}
.slot .tg-scrub:hover{background:linear-gradient(to top,rgba(0,0,0,.65),rgba(0,0,0,.25))}
.slot .tg-scrub:hover ~ .bar,.slot.tg-scrubbing .bar{height:6px}
.slot .tg-ghost{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:#fff;opacity:0;pointer-events:none}
.slot .tg-scrub:hover .tg-ghost,.slot.tg-scrubbing .tg-ghost{opacity:.9}
.slot .tg-cue{position:absolute;bottom:0;width:0;height:0;margin-left:-5px;border:5px solid transparent;border-bottom-color:#ffd23a;display:none;pointer-events:none}
.tg-box{position:fixed;z-index:9999;pointer-events:none;border:1px dashed var(--accent,#19d3e6);background:rgba(25,211,230,.12)}
`;
  document.head.appendChild(css);

  const wrap = document.getElementById('gridwrap'), grid = document.getElementById('grid');
  const bar = VJ.el('div'); bar.id = 'tgbar';
  const deckbar = document.getElementById('deckbar'); if (deckbar) deckbar.after(bar); else wrap.prepend(bar);
  bar.appendChild(VJ.el('span', 'tg-t', 'GROUPS'));
  const nb = [];
  for (let n = 1; n <= 9; n++) {
    const b = VJ.el('button', 'tg-n', String(n));
    b.onclick = () => press(n); b.dataset.vkey = 'grp:' + n; // (2026-12-03) MIDI learn: click the number in learn mode, press a key
    b.oncontextmenu = (e) => {
      e.preventDefault(); e.stopPropagation();
      const items = [[nameOf(n) ? 'Rename group ' + n + '…' : 'Name group ' + n + '…', () => startRename(n)]];
      if (nameOf(n)) items.push(['Remove the name', () => rename(n, '')]);
      if (members(n).length) items.push(['Empty group ' + n + ' (take all tiles out)', () => clearGroup(n)]);
      if (VJ.ctxMenu) VJ.ctxMenu(e.clientX, e.clientY, items); else if (members(n).length) clearGroup(n);
    };
    bar.appendChild(b); nb[n] = b;
  }
  const msgEl = VJ.el('span', 'tg-msg'); bar.appendChild(msgEl);
  function startRename(n) {
    const b = nb[n]; b.textContent = ''; const inp = VJ.el('input'); inp.className = 'tg-name'; inp.value = nameOf(n); inp.placeholder = 'Name'; inp.maxLength = 24; b.appendChild(inp); inp.focus(); inp.select();
    let done = false; const fin = (ok) => { if (done) return; done = true; const v = inp.value; inp.remove(); if (ok) { inp.value = v; const t = rename(n, inp.value); msg(t ? 'Group ' + n + ' is now "' + t + '".' : 'Group ' + n + ' has no name now.'); } else paint(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') fin(true); else if (e.key === 'Escape') fin(false); e.stopPropagation(); };
    inp.onblur = () => fin(true); inp.onclick = (e) => e.stopPropagation(); inp.onpointerdown = (e) => e.stopPropagation();
  }
  const HINT = 'Drag a box or Shift + click tiles · Ctrl + 1-9 saves · 1-9 switches · drag the bottom of a video tile to scrub';
  function msg(t) { clearTimeout(msgT); msgEl.textContent = t || HINT; if (t) msgT = setTimeout(() => { msgEl.textContent = HINT; }, 6000); }
  msg('');

  let temp = null; // highlight preview while a box is being dragged
  function paint() {
    const hl = temp || highlighted();
    const of = new Map(); for (let n = 1; n <= 9; n++) members(n).forEach(id => { if (!of.has(id)) of.set(id, []); of.get(id).push(n); });
    grid.querySelectorAll('.slot.full').forEach(s => {
      const id = s.dataset.clip; if (!id) return;
      s.classList.toggle('tg-sel', hl.has(id));
      let bd = s.querySelector('.tg-badge'); if (!bd) { bd = VJ.el('div', 'tg-badge'); s.appendChild(bd); }
      const t = (of.get(id) || []).join(' '); if (bd.textContent !== t) bd.textContent = t;
      const clip = clipOf(id);
      if (clip && clip.kind === 'video') {
        let z = s.querySelector('.tg-scrub');
        if (!z) { z = VJ.el('div', 'tg-scrub'); z.title = 'Drag to scrub this video'; z.append(VJ.el('div', 'tg-ghost'), VJ.el('div', 'tg-cue')); const b = s.querySelector('.bar'); if (b) b.before(z); else s.appendChild(z); }
        const cue = z.querySelector('.tg-cue'), show = clip._cueFrac != null && !isLiveClip(clip);
        cue.style.display = show ? 'block' : 'none'; if (show) cue.style.left = (clip._cueFrac * 100) + '%';
      }
    });
    for (let n = 1; n <= 9; n++) {
      const b = nb[n], k = members(n).length;
      if (!b.querySelector('input')) { const t = nameOf(n) ? n + ' ' + nameOf(n) : String(n); if (b.textContent !== t) b.textContent = t; }
      b.classList.toggle('tg-set', k > 0); b.classList.toggle('tg-act', active === n); b.classList.toggle('tg-on', k > 0 && allOn(n));
      b.title = (k ? G(n) + ': ' + k + ' tile' + (k > 1 ? 's' : '') + '. Click or press ' + n + ' to switch' : G(n) + ' is empty. Highlight tiles and press Ctrl + ' + n + ', or press ' + n + ' and Shift + click tiles') + ' · right-click to name' + (k ? ' or empty' : '') + ' it';
    }
  }
  const isLiveClip = (clip) => VJ.liveEntries().some(e => e.clip === clip);
  let raf = 0; const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); };
  VJ.on('state', soon); VJ.on('deck', soon); VJ.on('trigger', soon); VJ.on('stop', soon);
  VJ.on('load', () => { active = 0; sel.clear(); paint(); });

  // ---------------- scrub
  const isVid = (m) => m instanceof HTMLVideoElement;
  function seekVid(m, t) {
    if (!isVid(m) || !(m.duration > 0)) return false;
    t = Math.max(0, Math.min(m.duration - 0.001, t));
    if (m.seeking) { m._tgPend = t; if (!m._tgHook) { m._tgHook = true; m.addEventListener('seeked', function go() { if (m._tgPend != null) { const p = m._tgPend; m._tgPend = null; try { m.currentTime = p; } catch (e) {} } else { m._tgHook = false; m.removeEventListener('seeked', go); } }); } return true; }
    try { m.currentTime = t; m._trnPos = null; } catch (e) {} return true;
  }
  function scrubTo(clip, f) {
    f = Math.max(0, Math.min(1, f));
    if (isLiveClip(clip)) { const m = VJ.mediaOf(clip); if (isVid(m)) seekVid(m, f * m.duration); delete clip._cueFrac; return 'live'; }
    clip._cueFrac = f; // stopped: start here next time it is switched on
    const hm = VJ.hoverMedia && VJ.hoverMedia(); if (isVid(hm) && hm.duration > 0) { hm.pause(); seekVid(hm, f * hm.duration); }
    return 'cue';
  }
  let scrub = null;  // { clip, zone, slot }
  let box = null;    // { x0, y0, x, y, shift, moved, tile, onBg }
  let eat = false;   // swallow the click that follows a scrub / box / Shift + click
  const fracIn = (z, x) => { const r = z.getBoundingClientRect(); return r.width ? (x - r.left) / r.width : 0; };

  wrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const t = e.target;
    const z = t.closest && t.closest('.tg-scrub');
    if (z) {
      const s = z.closest('.slot'), clip = s && clipOf(s.dataset.clip); if (!clip) return;
      e.preventDefault(); e.stopPropagation(); eat = true;
      scrub = { clip, zone: z, slot: s }; s.classList.add('tg-scrubbing');
      const r = scrubTo(clip, fracIn(z, e.clientX)); if (r === 'cue') paint();
      return;
    }
    if (t.closest('button,input,select,textarea,a,.lhead,.colhead,.rowtools,#deckbar,#tgbar,.corner')) return;
    const tile = t.closest('.slot.full');
    if (tile && !e.shiftKey) return; // plain press on a tile: normal click (switch on / off) or drag to move it
    box = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, shift: e.shiftKey, moved: false, tile, onBg: !t.closest('.slot') };
    if (!tile) e.preventDefault(); // no text selection while drawing the box
  }, true);

  let boxEl = null;
  function boxRect(b) { return { l: Math.min(b.x0, b.x), t: Math.min(b.y0, b.y), r: Math.max(b.x0, b.x), b: Math.max(b.y0, b.y) }; }
  function inBox(b) {
    const R = boxRect(b), ids = [];
    grid.querySelectorAll('.slot.full').forEach(s => { const q = s.getBoundingClientRect(); if (q.right > R.l && q.left < R.r && q.bottom > R.t && q.top < R.b && s.dataset.clip) ids.push(s.dataset.clip); });
    return ids;
  }
  window.addEventListener('pointermove', (e) => {
    if (scrub) { scrubTo(scrub.clip, fracIn(scrub.zone, e.clientX)); const g = scrub.zone.querySelector('.tg-ghost'); if (g) g.style.left = Math.max(0, Math.min(100, fracIn(scrub.zone, e.clientX) * 100)) + '%'; return; }
    if (!box) {
      const z = e.target && e.target.closest && e.target.closest('.tg-scrub');
      if (z) { const g = z.querySelector('.tg-ghost'); if (g) g.style.left = Math.max(0, Math.min(100, fracIn(z, e.clientX) * 100)) + '%'; }
      return;
    }
    box.x = e.clientX; box.y = e.clientY;
    if (!box.moved && Math.hypot(box.x - box.x0, box.y - box.y0) < 5) return;
    box.moved = true;
    if (!boxEl) { boxEl = VJ.el('div', 'tg-box'); document.body.appendChild(boxEl); }
    const R = boxRect(box); Object.assign(boxEl.style, { left: R.l + 'px', top: R.t + 'px', width: (R.r - R.l) + 'px', height: (R.b - R.t) + 'px' });
    const ids = inBox(box); temp = box.shift ? new Set([...highlighted(), ...ids]) : new Set(ids); paint();
  });
  function endPointer() {
    if (scrub) { scrub.slot.classList.remove('tg-scrubbing'); scrub = null; paint(); return; }
    if (!box) return;
    const b = box; box = null; temp = null; if (boxEl) { boxEl.remove(); boxEl = null; }
    if (b.moved) {
      const ids = inBox(b);
      if (b.shift) addIds(ids); else { active = 0; sel.clear(); ids.forEach(id => sel.add(id)); msg(ids.length ? ids.length + ' tile' + (ids.length > 1 ? 's' : '') + ' highlighted. Ctrl + 1-9 saves them as a group.' : ''); }
      eat = true; paint(); return;
    }
    if (b.tile && b.shift) { flip(b.tile.dataset.clip); eat = true; return; } // Shift + click a tile
    if (b.onBg && !b.shift) clearAll();                                       // click on the empty space: let go of the highlight
  }
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  // swallow the click after a scrub / box / Shift + click, so tiles do not switch and empty slots do not open the file picker
  wrap.addEventListener('click', (e) => { if (eat || (e.target.closest && e.target.closest('.tg-scrub'))) { eat = false; e.preventDefault(); e.stopPropagation(); } }, true);
  wrap.addEventListener('pointerdown', () => { if (!scrub && !box) eat = false; });
  // no drag-to-move while scrubbing, drawing a box or holding Shift
  wrap.addEventListener('dragstart', (e) => { if (scrub || (box && (box.shift || box.moved)) || e.shiftKey) { e.preventDefault(); e.stopPropagation(); } }, true);

  // ---------------- keys: 1-9 switch, Ctrl + 1-9 save, Esc lets go
  const digit = (e) => { const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || ''); if (m) return +m[1]; return !e.code && /^[1-9]$/.test(e.key) ? +e.key : 0; };
  window.addEventListener('keydown', (e) => {
    const t = e.target; if (t && t.closest && t.closest('input,textarea,select,[contenteditable="true"]')) return;
    if (e.key === 'Escape') { if (active || sel.size) clearAll(); return; }
    const n = digit(e); if (!n || e.altKey || e.metaKey) return;
    if (e.ctrlKey && !e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) saveGroup(n); return; }
    if (e.ctrlKey || e.shiftKey) return;
    e.preventDefault(); e.stopImmediatePropagation(); // the MPC computer-key row 1-4 no longer fires: the numbers are the groups
    if (!e.repeat) press(n);
  }, true);

  VJ.tileGroups = { name: nameOf, rename, label: (n) => G(n), allOn, members: (n) => members(n).slice(), set: setGroup, press, save: saveGroup, clear: clearGroup, toggle: toggleGroup, flip, clearAll, scrubTo, groups: () => JSON.parse(JSON.stringify(groups())), active: () => active, selection: () => [...highlighted()] };
  paint();
})();
