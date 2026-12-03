'use strict';
// Launchpad Mini MK1 mode.
// Page 1 (clips): 8x8 pads = 8 layer rows x 8 clip columns (scrollable window).
// Page 2 (effects): rows = layers, columns = that layer's effect chain slots (L.chain[i]).
// Page 3 (patterns): the 64 pads = the tiles of the PATTERNS tab, in order (pad 1 top-left = tile 1). Tap = on, tap again = off;
//   with Hold mode on, a tile is on only while its pad is held. Every tile has its own pad colour (tile.padColor, a THEMES number; none = by position).
// Scene buttons (right column) and the top CC buttons are described in the legend in the tab.
(() => {
  /* ---------- pure helpers (unit-tested) ---------- */
  const led = (g, r) => ((Math.max(0, Math.min(3, g)) << 4) | Math.max(0, Math.min(3, r)) | 12); // MK1 velocity, 12 = normal flags
  const padNote = (row, col) => row * 16 + col;
  const sceneNote = (row) => row * 16 + 8;
  const TOP_CC0 = 104;
  function noteToPad(note) {
    const row = note >> 4, col = note & 15;
    if (row < 0 || row > 7) return null;
    if (col < 8) return { type: 'pad', row, col };
    if (col === 8) return { type: 'scene', row };
    return null;
  }
  const ledRGB = (v) => ({ r: (v & 3) * 85, g: ((v >> 4) & 3) * 85 });

  const C = {
    off: led(0, 0), present: led(1, 0), presentOff: led(0, 1), live: led(3, 3),
    sceneIdle: led(1, 0), sceneLive: led(3, 0), sceneOff: led(0, 1),
    topDim: led(0, 1), topOn: led(3, 3), stopAll: led(0, 2), autoOn: led(3, 0), autoOff: led(1, 0)
  };
  // Per-layer colour themes: `has` = dim (clip here / effect off), `live` = bright (playing / effect on).
  const THEMES = [
    { name: 'Green', has: led(1, 0), live: led(3, 0) },
    { name: 'Amber', has: led(1, 2), live: led(2, 3) },
    { name: 'Red', has: led(0, 1), live: led(0, 3) },
    { name: 'Orange', has: led(0, 2), live: led(1, 3) },
    { name: 'Yellow', has: led(1, 1), live: led(3, 2) },
    { name: 'Lime', has: led(2, 1), live: led(3, 1) }
  ];
  // l = absolute layer index (default theme follows it); color = persisted override (integer) or null/undefined = auto
  function themeFor(l, color) {
    const i = Number.isInteger(color) ? color : l;
    return THEMES[((i % THEMES.length) + THEMES.length) % THEMES.length];
  }
  // m = { page, rowOff, colOff, fxOff, cols, hold, blackout, autopilot,
  //       layers:[{ has:[bool per clip col], live:int (clip col playing in the open deck, or -1), playing:bool, bypass, color, chain:[bool on per effect slot] }] }
  const PAT = { has: led(1, 1), live: led(3, 3) }; // page 3 before tiles had their own colours (kept for older tests; not used for lights any more)
  function computeLedsPure(m) {
    const pads = [], scene = [], top = [];
    if (m.page === 3) { // m.pat = one entry per tile: true = on. m.patColor = that tile's own colour (a THEMES number), or nothing = the colour follows its place
      for (let i = 0; i < 64; i++) {
        if (i >= m.pat.length) { pads.push(C.off); continue; }
        const th = themeFor(i, m.patColor ? m.patColor[i] : null); pads.push(m.pat[i] ? th.live : th.has); // dim = a tile is there, bright = it is on
      }
      for (let r = 0; r < 8; r++) scene.push(C.off);
      top.push(C.off, C.off, C.off, C.off, m.hold ? C.topOn : C.topDim, m.blackout ? led(0, 3) : C.topDim, C.stopAll, led(3, 0));
      return { pads, scene, top };
    }
    if (m.page === 4) { // tile groups 1-9 as a phone keypad in the top-left 3 x 3 (m.grp[n-1]: 0 = empty, 1 = has tiles, 2 = all its tiles on)
      for (let i = 0; i < 64; i++) {
        const r = Math.floor(i / 8), c = i % 8, n = r < 3 && c < 3 ? r * 3 + c + 1 : 0, st = n ? (m.grp[n - 1] || 0) : 0, th = themeFor(n - 1);
        pads.push(!st ? C.off : st === 2 ? th.live : th.has);
      }
      for (let r = 0; r < 8; r++) scene.push(C.off);
      top.push(C.off, C.off, C.off, C.off, m.hold ? C.topOn : C.topDim, m.blackout ? led(0, 3) : C.topDim, C.stopAll, led(3, 0));
      return { pads, scene, top };
    }
    const maxChain = Math.max(0, ...m.layers.map(L => L.chain.length));
    for (let r = 0; r < 8; r++) {
      const l = m.rowOff + r, L = m.layers[l], th = L ? themeFor(l, L.color) : null;
      for (let c = 0; c < 8; c++) {
        let v = C.off;
        if (L) {
          if (m.page === 1) {
            const cc = m.colOff + c;
            if (L.has[cc]) v = L.bypass ? C.presentOff : ((L.liveSet ? L.liveSet.includes(cc) : L.live === cc) ? th.live : th.has);
          } else {
            const fx = L.chain[m.fxOff + c];
            if (fx !== undefined) v = fx ? th.live : th.has;
          }
        }
        pads.push(v);
      }
      if (!L) scene.push(C.off);
      else if (m.page === 1) scene.push(L.bypass ? C.sceneOff : (L.playing ? th.live : th.has));
      else scene.push(!L.chain.length ? C.off : (L.chain.some(Boolean) ? th.live : th.has));
    }
    const left = m.page === 1 ? m.colOff > 0 : m.fxOff > 0;
    const right = m.page === 1 ? m.colOff + 8 < m.cols : m.fxOff + 8 < maxChain;
    top.push(m.rowOff > 0 ? C.sceneIdle : C.off, m.rowOff + 8 < m.layers.length ? C.sceneIdle : C.off,
      left ? C.sceneIdle : C.off, right ? C.sceneIdle : C.off,
      m.hold ? C.topOn : C.topDim, m.blackout ? led(0, 3) : C.topDim, C.stopAll, m.page === 2 ? C.topOn : C.autoOff);
    return { pads, scene, top };
  }
  // Effect board actions as pure functions on a chain array ({on} objects); `saved` remembers on/off before a chain-off.
  function toggleEffect(chain, i) { const fx = chain && chain[i]; if (!fx) return false; fx.on = !(fx.on !== false); return true; }
  function toggleChain(chain, saved) {
    if (!chain || !chain.length) return saved;
    if (chain.some(e => e.on !== false)) { const s = chain.map(e => e.on !== false); chain.forEach(e => { e.on = false; }); return s; }
    const anyTrue = saved && saved.some(Boolean);
    chain.forEach((e, i) => { e.on = anyTrue && i < saved.length ? saved[i] : true; });
    return saved;
  }
  if (typeof module !== 'undefined') module.exports = { led, padNote, sceneNote, noteToPad, ledRGB, C, PAT, TOP_CC0, THEMES, themeFor, computeLedsPure, toggleEffect, toggleChain };
  if (typeof window === 'undefined' || !window.VJ) return;

  /* ---------- module ---------- */
  const VJ = window.VJ, el = VJ.el;
  const cfg = () => VJ.S.launchpad || (VJ.S.launchpad = { inId: '', outId: '', hold: false, page: 1 });
  // page 3 = the PATTERNS tab's tiles. Only there while its switch is on (saved as patPage) and the pattern pack is loaded.
  const patOn = () => cfg().patPage !== false && !!(VJ.patterns && VJ.free);
  const grpOn = () => cfg().grpPage !== false && !!VJ.tileGroups; // page 4 = tile groups 1-9 (tilegroups.js), while its switch is on (saved as grpPage)
  const page = () => { const p = cfg().page; return p === 2 ? 2 : (p === 3 && patOn()) ? 3 : (p === 4 && grpOn()) ? 4 : 1; };
  const grpAt = (row, col) => (row < 3 && col < 3 ? row * 3 + col + 1 : 0);
  const tiles = () => (patOn() ? VJ.patterns.grid().tiles : []); // same list, same order as the PATTERNS tab
  let rowOff = 0, colOff = 0, fxOff = 0;
  const held = new Set();          // 'l,c' pads held on page 1, 'fx:l,i' on page 2 (hold mode)
  const savedChain = new Map();    // layer object -> on/off flags remembered by the scene "chain off" button
  const heldGroups = new Map();    // page 4, hold mode: 'row,col' of a group pad held right now -> group number
  const heldTiles = new Map();     // page 3, hold mode: 'row,col' of a pad held right now -> the tile OBJECT it is holding on (so a tile that moves still lets go)
  let access = null, inPort = null, outPort = null, status = '';
  const sent = new Map();          // 'n<note>' / 'c<cc>' -> last velocity sent
  let ui = null, rafPending = false;

  const on = () => VJ.feature('launchpad');
  const layers = () => VJ.S.layers;
  const clamp = () => {
    rowOff = Math.max(0, Math.min(rowOff, Math.max(0, layers().length - 8)));
    colOff = Math.max(0, Math.min(colOff, Math.max(0, VJ.S.cols - 8)));
    const maxChain = Math.max(0, ...layers().map(L => (L.chain || []).length));
    fxOff = Math.max(0, Math.min(fxOff, Math.max(0, maxChain - 8)));
  };

  /* ---------- actions ---------- */
  // bottom-right pad (both pages): music reaction on/off. Green = listening, flashes amber on each kick, dim red = off.
  const AUDIO_PAD = 63; const audioPadOn = () => cfg().audioPad !== false;
  const isAudioPad = (row, col) => row === 7 && col === 7 && audioPadOn();
  function toggleAudio() { const a = VJ.audioControl; if (!a) return; if (a.running || a.waiting) a.stop(); else a.start(); scheduleLeds(); }
  let kickGlowUntil = 0, lastAudioLit = '';
  VJ.onFrame((now) => {
    const A = VJ.audio, a = VJ.audioControl; if (!a || !audioPadOn()) return;
    if (A.kick) kickGlowUntil = now + 90;
    const lit = (a.running ? 'on' : a.waiting ? 'wait' : 'off') + (now < kickGlowUntil ? 'k' : '');
    if (lit !== lastAudioLit) { lastAudioLit = lit; scheduleLeds(); }
  });
  function audioPadLed() { const a = VJ.audioControl; if (!a) return C.off; if (a.running) return lastAudioLit.endsWith('k') ? led(3, 3) : led(3, 0); return a.waiting ? led(1, 1) : led(0, 1); }
  function padPress(row, col) {
    if (isAudioPad(row, col)) return toggleAudio();
    if (page() === 4) { // tap = the group's tiles on / off, same as the number key. Hold mode: on while the pad is held, off when you let go
      const n = grpAt(row, col); if (!n) return;
      if (cfg().hold && VJ.tileGroups.members(n).length) { heldGroups.set(row + ',' + col, n); VJ.tileGroups.set(n, true); }
      else VJ.tileGroups.press(n);
      scheduleLeds(); return;
    }
    if (page() === 3) { // the SAME tile the mouse toggles
      const t = tiles()[row * 8 + col]; if (!t) return;
      if (cfg().hold) { heldTiles.set(row + ',' + col, t); if (!VJ.free.isLive(t)) VJ.free.toggle(t); } // hold mode: on while held (already on = stays on until let go)
      else VJ.free.toggle(t); // on, or off again
      VJ.changed(); return;
    }
    const l = rowOff + row, L = layers()[l]; if (!L) return;
    if (page() === 2) return effPress(l, fxOff + col, L);
    const c = colOff + col;
    if (!L.clips[c]) return;
    if (cfg().hold) { held.add(l + ',' + c); if (!VJ.isLive(l, c)) VJ.toggleClip(l, c); }
    else VJ.toggleClip(l, c);
  }
  function padRelease(row, col) {
    const hk = row + ',' + col;
    if (heldGroups.has(hk)) { const n = heldGroups.get(hk); heldGroups.delete(hk); VJ.tileGroups.set(n, false); scheduleLeds(); return; } // a held group: let go = its tiles off (checked first, like held pattern tiles)
    if (heldTiles.has(hk)) { // a held pattern tile: let go = off. Checked first, so it still works if the page or Hold changed meanwhile
      const t = heldTiles.get(hk); heldTiles.delete(hk); if (VJ.free.isLive(t)) { VJ.free.toggle(t); VJ.changed(); } return; // already off (STOP, mouse, removed): stays off
    }
    if (isAudioPad(row, col) || page() >= 3) return; // tap mode: letting go does nothing
    const l = rowOff + row;
    if (page() === 2) {
      const i = fxOff + col, key = 'fx:' + l + ',' + i;
      if (!held.has(key)) return;
      held.delete(key); const fx = (layers()[l].chain || [])[i]; if (fx) { fx.on = false; VJ.changed(); VJ.emit('state'); }
      return;
    }
    const c = colOff + col, key = l + ',' + c;
    if (!held.has(key)) return;
    held.delete(key);
    if (VJ.isLive(l, c)) VJ.toggleClip(l, c);
  }
  // every tile that is on only because its pad is held goes off (page change, feature switched off, light show): nothing may stay stuck on
  function releaseHeldTiles() {
    if (heldGroups.size) { const ns = [...heldGroups.values()]; heldGroups.clear(); ns.forEach(n => VJ.tileGroups.set(n, false)); scheduleLeds(); }
    if (!heldTiles.size) return;
    const ts = [...heldTiles.values()]; heldTiles.clear();
    ts.forEach(t => { if (VJ.free && VJ.free.isLive(t)) VJ.free.toggle(t); }); VJ.changed(); scheduleLeds();
  }
  function effPress(l, i, L) {
    const fx = (L.chain || [])[i]; if (!fx) return;
    if (cfg().hold) { held.add('fx:' + l + ',' + i); fx.on = true; } else toggleEffect(L.chain, i);
    VJ.changed(); VJ.emit('state');
  }
  const STOP_ROW = 4; const stopAllOn = () => cfg().stopAllBtn !== false && page() !== 2;
  function scenePress(row) {
    if (row === STOP_ROW && stopAllOn()) { layers().forEach((L, i) => VJ.stopLayer(i)); if (VJ.free) VJ.free.stopAll(); VJ.emit('state'); return; }
    if (page() >= 3) return; // the other right-hand buttons do nothing on the patterns page
    const l = rowOff + row, L = layers()[l]; if (!L) return;
    if (page() === 2) { savedChain.set(L, toggleChain(L.chain, savedChain.get(L))); VJ.changed(); VJ.emit('state'); return; }
    VJ.stopLayer(l);
  }
  function setPage(p) {
    releaseHeldTiles(); cfg().page = p; VJ.changed(); held.clear(); clamp();
    if (ui && ui.pageBtns) ui.pageBtns.forEach((b, i) => b.classList.toggle('on', p === i + 1));
    refreshLabels(); scheduleLeds();
  }
  function topPress(i) {
    const pg = page(), p2 = pg === 2;
    if (i < 4 && pg >= 3) return; // nothing to scroll on the patterns / groups page
    if (i === 0) rowOff--; else if (i === 1) rowOff++;
    else if (i === 2) { if (p2) fxOff--; else colOff--; }
    else if (i === 3) { if (p2) fxOff++; else colOff++; }
    else if (i === 4) { cfg().hold = !cfg().hold; VJ.changed(); if (ui && ui.holdRow) ui.holdRow.classList.toggle('on', cfg().hold); refreshLabels(); }
    else if (i === 5) VJ.setBlackout(!VJ.isBlackout());
    else if (i === 6) { layers().forEach((L, l) => VJ.stopLayer(l, false)); VJ.refreshLive(); }
    else if (i === 7) { setPage(pg === 1 ? 2 : (pg === 2 && patOn()) ? 3 : (pg <= 3 && grpOn()) ? 4 : 1); return; }
    clamp(); scheduleLeds();
  }

  /* ---------- LED state (same for hardware and on-screen mirror) ---------- */
  function model() {
    if (page() === 4) { const T = VJ.tileGroups, g = T.groups(); return { page: 4, hold: !!cfg().hold, blackout: VJ.isBlackout(), grp: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => !(g[n] && g[n].length) ? 0 : T.allOn(n) ? 2 : 1) }; }
    if (page() === 3) return { page: 3, hold: !!cfg().hold, blackout: VJ.isBlackout(), pat: tiles().slice(0, 64).map(t => VJ.free.isLive(t)), patColor: tiles().slice(0, 64).map(t => t.padColor) };
    return {
      page: page(), rowOff, colOff, fxOff, cols: VJ.S.cols, hold: !!cfg().hold, blackout: VJ.isBlackout(), autopilot: VJ.feature('autopilot'),
      layers: layers().map((L, l) => {
        let live = -1; const liveSet = []; for (let c = 0; c < VJ.S.cols; c++) if (VJ.isLive(l, c)) { if (live < 0) live = c; liveSet.push(c); }
        return { has: L.clips.map(x => !!x), live, liveSet, playing: L.active >= 0, bypass: !!L.bypass, color: L.color, chain: (L.chain || []).map(e => e.on !== false) };
      })
    };
  }
  /* ---------- SUBASHTON show: a colour ripple from the middle, then SUBASHTON scrolls across the pads ----------
     Plays when the Launchpad connects, from the button in the Launchpad tab, or when all four corner pads are held together.
     Any other press stops it straight away. */
  const FONT = {
    S: ['01110', '10001', '10000', '01110', '00001', '10001', '01110'], U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
    B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'], A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
    H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
    O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'], N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001']
  };
  const WCOLS = []; // the word as columns of 7 dots (0 = off, n = letter number)
  'SUBASHTON'.split('').forEach((ch, li) => { const g = FONT[ch]; for (let x = 0; x < 5; x++) { const col = []; for (let y = 0; y < 7; y++) col.push(g[y][x] === '1' ? li + 1 : 0); WCOLS.push(col); } WCOLS.push([0, 0, 0, 0, 0, 0, 0]); });
  const SHOW = [led(3, 0), led(3, 2), led(2, 3), led(0, 3), led(1, 3), led(3, 1)]; // green, yellow, amber, red, orange, lime
  const RIPPLE = 30;
  let intro = null;
  function introFrame(f) {
    const pads = Array(64).fill(C.off), scene = Array(8).fill(C.off), top = Array(8).fill(C.off);
    if (f < RIPPLE) {
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
        const d = Math.abs(r - 3.5) + Math.abs(c - 3.5), w = f * 0.5 - d;
        if (w > 0 && w < 3.2) pads[r * 8 + c] = SHOW[Math.floor(w * 2 + f / 3) % SHOW.length];
      }
      for (let i = 0; i < 8; i++) { if ((f + i) % 4 === 0) top[i] = led(3, 3); if ((f + i) % 4 === 2) scene[i] = led(3, 3); }
      return { pads, scene, top };
    }
    const x0 = f - RIPPLE - 8; if (x0 >= WCOLS.length) return null; // the word has scrolled off: the show is over
    for (let c = 0; c < 8; c++) { const col = WCOLS[x0 + c]; if (!col) continue; for (let y = 0; y < 7; y++) if (col[y]) pads[y * 8 + c] = SHOW[(col[y] - 1) % SHOW.length]; }
    pads[56 + (f % 8)] = led(1, 0); scene[Math.floor(f / 2) % 8] = led(0, 2); top[7 - (Math.floor(f / 2) % 8)] = led(2, 0); // a little chase underneath
    return { pads, scene, top };
  }
  function playIntro() {
    stopIntro(true); intro = { f: 0 };
    intro.timer = setInterval(() => { if (!intro) return; intro.f++; if (!introFrame(intro.f)) stopIntro(); else scheduleLeds(); }, 75);
    scheduleLeds();
  }
  function stopIntro(quiet) { if (!intro) return; clearInterval(intro.timer); intro = null; if (!quiet) scheduleLeds(); }
  function computeLeds() { if (intro) { const fr = introFrame(intro.f); if (fr) return fr; } return computeLedsPure(model()); }
  function send(key, bytes) {
    if (!outPort) return;
    if (sent.get(key) === bytes[2]) return;
    sent.set(key, bytes[2]);
    try { outPort.send(bytes); } catch (e) { /* port went away */ }
  }
  function resetHw() { sent.clear(); if (outPort) { try { outPort.send([0xB0, 0, 0]); } catch (e) {} } }
  let lastLights = null; // what was last sent to the pads (for tests)
  // the tiles can change without a "state" message (tile added, copied, removed, renamed, project loaded): look a few times a second
  let patSig = '', listSig = '', patTick = 0;
  const tileListSig = () => (patOn() ? 'on' : 'off') + tiles().slice(0, 64).map(t => t.id + '\u0001' + t.name + '\u0001' + t.padColor).join('|'); // what the "Tile colours" list shows (not on/off)
  VJ.onFrame(() => {
    if ((heldTiles.size && (!on() || page() !== 3)) || (heldGroups.size && (!on() || page() !== 4))) releaseHeldTiles(); // safety net: left page 3 or the Launchpad was switched off while a pad was held
    if (++patTick % 10) return;
    const p3 = page() === 3, listOpen = !!(ui && ui.tileBox && ui.root.isConnected);
    if (!p3 && !listOpen) return;
    if (p3) { const sig = tiles().map(t => t.id + (VJ.free.isLive(t) ? '*' : '') + t.name + ':' + t.padColor).join('|') + (cfg().hold ? '|H' : ''); if (sig !== patSig) { patSig = sig; refreshLabels(); scheduleLeds(); } }
    if (listOpen && tileListSig() !== listSig) renderTileColors();
  });
  function pushLeds() {
    rafPending = false;
    clamp();
    const lights = on() ? computeLeds() : { pads: Array(64).fill(C.off), scene: Array(8).fill(C.off), top: Array(8).fill(C.off) };
    if (on() && stopAllOn()) lights.scene[STOP_ROW] = led(0, 3);
    if (on() && audioPadOn() && !intro) lights.pads[AUDIO_PAD] = audioPadLed();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) send('n' + padNote(r, c), [0x90, padNote(r, c), lights.pads[r * 8 + c]]);
      send('n' + sceneNote(r), [0x90, sceneNote(r), lights.scene[r]]);
    }
    for (let i = 0; i < 8; i++) send('c' + (TOP_CC0 + i), [0xB0, TOP_CC0 + i, lights.top[i]]);
    lastLights = lights; updateMirror(lights);
  }
  function scheduleLeds() { if (rafPending) return; rafPending = true; requestAnimationFrame(pushLeds); }

  /* ---------- MIDI in ---------- */
  let cornerShowAt = -1e9;
  const corners = new Map(), cornerToggled = new Map(); // corner pads held right now / corner presses that toggled a clip
  function onMidi(e) {
    if (!on()) return;
    const st = e.data[0], d1 = e.data[1], d2 = e.data[2], cmd = st & 0xf0;
    if (cmd === 0x90 || cmd === 0x80) {
      const pressed = cmd === 0x90 && d2 > 0, p = noteToPad(d1); if (!p) return;
      if (p.type === 'pad') {
        const corner = (p.row === 0 || p.row === 7) && (p.col === 0 || p.col === 7), k = p.row + ',' + p.col;
        if (corner && performance.now() - cornerShowAt < 1500) return; // the corners that started the show: don't stop it or toggle clips
        if (corner && pressed) corners.set(k, performance.now());
        const now = performance.now(), ages = [...corners.values()].map(t => now - t);
        // the corner pads pressed together: all four within 1.5 s, or three within 0.6 s (pressing all four corners of a square at
        // the same time is a combo the Launchpad Mini's button grid often can't send: the 4th press is simply lost)
        if (pressed && corner && (ages.filter(a => a < 1500).length === 4 || ages.filter(a => a < 600).length >= 3)) { // undo what the first three corner presses did, then play the show
          cornerToggled.forEach((t, ck) => { if (ck !== k && now - t < 2000) { const [r, c] = ck.split(',').map(Number); padPress(r, c); } });
          cornerToggled.clear(); corners.clear(); releaseHeldTiles(); cornerShowAt = performance.now(); playIntro(); return;
        }
        if (pressed) { if (intro) stopIntro(); padPress(p.row, p.col); if (corner) cornerToggled.set(k, performance.now()); } else padRelease(p.row, p.col);
      }
      else if (pressed) { if (intro) stopIntro(); scenePress(p.row); }
    } else if (cmd === 0xB0 && d1 >= TOP_CC0 && d1 < TOP_CC0 + 8 && d2 > 0) { if (intro) stopIntro(); topPress(d1 - TOP_CC0); }
  }

  /* ---------- ports ---------- */
  const portList = (map) => [...map.values()].filter(p => p.state !== 'disconnected');
  const isLp = (p) => /launchpad/i.test(p.name || '');
  function bind() {
    if (!access) return;
    const ins = portList(access.inputs), outs = portList(access.outputs), c = cfg();
    const pick = (list, id) => list.find(p => p.id === id) || list.find(isLp) || null;
    const nIn = pick(ins, c.inId), nOut = pick(outs, c.outId);
    if (inPort && inPort !== nIn) inPort.onmidimessage = null;
    if (nIn && nIn !== inPort) nIn.onmidimessage = onMidi;
    const outChanged = nOut !== outPort;
    inPort = nIn; outPort = nOut;
    if (inPort) c.inId = inPort.id;
    if (outPort) c.outId = outPort.id;
    if (outChanged) resetHw();
    if (outChanged && outPort && cfg().introOn !== false) setTimeout(playIntro, 400);
    status = inPort ? 'Connected: ' + inPort.name + (outPort ? '' : ' (no output port, so no lights)') : 'No Launchpad found. Plug it in, or click the on-screen pads.';
    scheduleLeds(); fillPorts();
  }
  async function init() {
    if (!navigator.requestMIDIAccess) { status = 'MIDI is not available here. The on-screen pads still work.'; fillPorts(); return; }
    try { access = await navigator.requestMIDIAccess({ sysex: false }); access.onstatechange = () => bind(); bind(); }
    catch (e) { status = 'MIDI access was refused: ' + ((e && e.message) || e); fillPorts(); }
  }

  /* ---------- mirror + tab UI ---------- */
  const rgb = (v) => { const c = ledRGB(v); return 'rgb(' + c.r + ',' + c.g + ',0)'; };
  function updateMirror(l) {
    if (!ui || !ui.root.isConnected) return;
    const paint = (b, v) => { b.style.background = v === C.off ? '' : rgb(v); };
    l.pads.forEach((v, i) => paint(ui.pads[i], v)); l.scene.forEach((v, i) => paint(ui.scene[i], v)); l.top.forEach((v, i) => paint(ui.top[i], v));
  }
  const TOPNAMES1 = ['▲', '▼', '◀', '▶', 'HOLD', 'BLK', 'STOP', 'PAGE'];
  const TOPHINT1 = ['Scroll layers up', 'Scroll layers down', 'Scroll columns left', 'Scroll columns right', 'Hold mode', 'Blackout', 'Stop all layers', 'Switch page: clips / effects'];
  const TOPHINT2 = ['Scroll layers up', 'Scroll layers down', 'Scroll effect slots left', 'Scroll effect slots right', 'Hold mode (effect on only while held)', 'Blackout', 'Stop all layers', 'Switch page: clips / effects'];
  const TOPHINT4 = ['Not used on this page', 'Not used on this page', 'Not used on this page', 'Not used on this page', 'Hold mode (a group is on only while its pad is held, and goes off when you let go)', 'Blackout', 'Stop all layers', 'Switch page: clips / effects / patterns / groups'];
  const TOPHINT3 = ['Not used on this page', 'Not used on this page', 'Not used on this page', 'Not used on this page', 'Hold mode (a tile is on only while its pad is held, and goes off when you let go)', 'Blackout', 'Stop all layers', 'Switch page: clips / effects / patterns'];
  function refreshLabels() {
    if (!ui || !ui.root.isConnected) return;
    const pg = page(), p2 = pg === 2, p3 = pg === 3, p4 = pg === 4, tl = p3 ? tiles() : [], gg = p4 ? VJ.tileGroups.groups() : {}, how = cfg().hold ? ' (hold = on, let go = off)' : ' (tap = on, tap again = off)';
    ui.top.forEach((b, i) => { b.title = (p4 ? TOPHINT4 : p3 ? TOPHINT3 : p2 ? TOPHINT2 : TOPHINT1)[i]; });
    if (p4) ui.pads.forEach((b, i) => { const n = grpAt(Math.floor(i / 8), i % 8), k = n && gg[n] ? gg[n].length : 0; b.classList.toggle('lp-pat', !!n); b.textContent = n ? String(n) : ''; b.title = !n ? '' : k ? VJ.tileGroups.label(n) + ': ' + k + ' tile' + (k > 1 ? 's' : '') + (cfg().hold ? ' (hold = on, let go = off)' : ' (tap = on, tap again = off)') : 'Group ' + n + ' is empty: tap it, then Shift + click tiles on the screen to fill it'; });
    else ui.pads.forEach((b, i) => { const t = tl[i]; b.classList.toggle('lp-pat', !!t); b.textContent = t ? String(i + 1) : ''; b.title = t ? 'Tile ' + (i + 1) + ': ' + (t.name || 'Pattern') + how : ''; });
    if (ui.pageBtns && ui.pageBtns[2]) { ui.pageBtns[2].style.display = patOn() ? '' : 'none'; if (ui.pageBtns[3]) ui.pageBtns[3].style.display = grpOn() ? '' : 'none'; ui.pageBtns.forEach((b, i) => b.classList.toggle('on', pg === i + 1)); }
    ui.scene.forEach((b, r) => { const all = r === STOP_ROW && stopAllOn(); b.title = p2 ? 'Turn this layer\'s whole effect chain off / back on' : all ? 'STOP: stops every layer and every pattern tile' : p3 || p4 ? '' : 'Stop this layer'; b.textContent = p2 ? 'FX' : all ? 'STOP' : p3 || p4 ? '' : '■'; b.classList.toggle('lp-stopall', all); });
    const ap = ui.pads[AUDIO_PAD]; if (ap) { ap.title = audioPadOn() ? 'MUSIC: visuals follow the audio interface (on / off)' : ''; ap.textContent = audioPadOn() ? '♪' : ''; ap.classList.toggle('lp-audio', audioPadOn()); }
  }
  function fillPorts() {
    if (!ui || !ui.root.isConnected) return;
    const fill = (sel, map, cur) => {
      sel.innerHTML = ''; const none = el('option', null, '(none)'); none.value = ''; sel.appendChild(none);
      if (access) portList(map).forEach(p => { const o = el('option', null, p.name); o.value = p.id; sel.appendChild(o); });
      sel.value = cur ? cur.id : '';
    };
    fill(ui.inSel, access ? access.inputs : new Map(), inPort); fill(ui.outSel, access ? access.outputs : new Map(), outPort);
    ui.status.textContent = status;
  }
  function renderThemes() {
    if (!ui || !ui.themes || !ui.root.isConnected) return;
    const box = ui.themes; box.innerHTML = '';
    layers().forEach((L, l) => {
      const r = el('div', 'lp-themerow'); const lab = el('span', 'lp-themelab', (L.name || 'Layer ' + (l + 1)));
      const auto = el('button', 'lp-sw lp-auto' + (!Number.isInteger(L.color) ? ' sel' : ''), 'Auto'); auto.title = 'Colour follows the layer position';
      auto.onclick = () => { L.color = null; VJ.changed(); renderThemes(); scheduleLeds(); };
      r.append(lab, auto);
      THEMES.forEach((t, i) => {
        const b = el('button', 'lp-sw' + (L.color === i ? ' sel' : '')); b.title = t.name; b.style.background = rgb(t.live);
        b.onclick = () => { L.color = i; VJ.changed(); renderThemes(); scheduleLeds(); };
        r.appendChild(b);
      });
      box.appendChild(r);
    });
  }
  // one row per pattern tile (page 3): Auto = the colour follows the tile's place on the pads, or one of the six colours. Saved on the tile itself (tile.padColor).
  function renderTileColors() {
    if (!ui || !ui.tileBox || !ui.root.isConnected) return;
    listSig = tileListSig();
    const box = ui.tileBox, show = patOn(); box.innerHTML = ''; ui.tileTitle.style.display = box.style.display = show ? '' : 'none'; if (!show) return;
    const tl = tiles().slice(0, 64); if (!tl.length) { box.appendChild(el('div', 'lp-status', 'No tiles yet. Add one in the PATTERNS tab.')); return; }
    tl.forEach((t, i) => {
      const r = el('div', 'lp-themerow lp-tilerow'); const lab = el('span', 'lp-themelab', (i + 1) + ' · ' + (t.name || 'Pattern')); lab.title = 'Tile ' + (i + 1) + ' = pad ' + (i + 1);
      const set = (v) => { t.padColor = v; VJ.changed(); renderTileColors(); scheduleLeds(); };
      const auto = el('button', 'lp-sw lp-auto' + (!Number.isInteger(t.padColor) ? ' sel' : ''), 'Auto'); auto.title = 'Colour follows the tile\'s place on the pads (now: ' + themeFor(i).name + ')';
      auto.onclick = () => set(null); r.append(lab, auto);
      THEMES.forEach((th, k) => { const b = el('button', 'lp-sw' + (t.padColor === k ? ' sel' : '')); b.title = th.name; b.style.background = rgb(th.live); b.onclick = () => set(k); r.appendChild(b); });
      box.appendChild(r);
    });
  }
  function render(body) {
    body.innerHTML = '';
    const wrap = el('div', 'lp-wrap'), mirror = el('div', 'lp-grid'), side = el('div', 'lp-side');
    ui = { root: wrap, pads: [], scene: [], top: [] };
    const wire = (b, down, up) => { b.onmousedown = (e) => { e.preventDefault(); down(); }; if (up) { b.onmouseup = up; b.onmouseleave = up; } };
    for (let i = 0; i < 8; i++) { const b = el('button', 'lp-btn lp-top', TOPNAMES1[i]); wire(b, () => topPress(i)); ui.top.push(b); mirror.appendChild(b); }
    mirror.appendChild(el('div'));
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const b = el('button', 'lp-btn lp-pad');
        wire(b, () => { padPress(r, c); scheduleLeds(); }, () => { padRelease(r, c); scheduleLeds(); });
        ui.pads.push(b); mirror.appendChild(b);
      }
      const s = el('button', 'lp-btn lp-scene', '■');
      wire(s, () => { scenePress(r); scheduleLeds(); }); ui.scene.push(s); mirror.appendChild(s);
    }
    const row = (lbl, sel) => { const r = el('div', 'lp-row'); r.append(el('label', null, lbl), sel); return r; };
    ui.inSel = el('select'); ui.outSel = el('select');
    ui.inSel.onchange = () => { cfg().inId = ui.inSel.value; VJ.changed(); bind(); };
    ui.outSel.onchange = () => { cfg().outId = ui.outSel.value; VJ.changed(); bind(); };
    ui.status = el('div', 'lp-status', status);
    const rescan = el('button', null, 'Rescan ports'); rescan.onclick = () => { if (access) bind(); else init(); };
    const seg = el('div', 'lp-seg'); ui.pageBtns = ['Page 1: clips', 'Page 2: effects', 'Page 3: patterns', 'Page 4: groups'].map((t, i) => {
      const b = el('button', page() === i + 1 ? 'on' : '', t); b.onclick = () => setPage(i + 1); seg.appendChild(b); return b;
    });
    side.append(seg, row('MIDI in', ui.inSel), row('MIDI out', ui.outSel), ui.status, rescan);
    const showBtn = el('button', 'accent', 'Play the SUBASHTON show'); showBtn.title = 'Ripple, then SUBASHTON scrolls across the pads (also: tap the four corner pads quickly)'; showBtn.style.margin = '6px 0'; showBtn.onclick = playIntro; side.appendChild(showBtn);
    VJ.toggleRow(side, 'Play the show when the Launchpad connects', 'Also plays when you tap or hold the four corner pads within about a second and a half', () => cfg().introOn !== false, v => { cfg().introOn = v; });
    ui.holdRow = VJ.toggleRow(side, 'Hold mode', 'A clip (page 2: an effect, page 3: a pattern tile, page 4: a group) is on only while its pad is held, and goes off when you let go', () => cfg().hold, v => { cfg().hold = v; refreshLabels(); scheduleLeds(); });
    VJ.toggleRow(side, 'Bottom-right pad = music on/off', 'Turns the visuals following your decks (audio interface) on and off. Green = listening, flashes on each kick, dim red = off', () => cfg().audioPad !== false, v => { cfg().audioPad = v; refreshLabels(); scheduleLeds(); });
    VJ.toggleRow(side, 'Stop button stops everything', 'The 5th button down on the right (labelled Stop on the Launchpad) stops every layer at once; the others stop just their row', () => cfg().stopAllBtn !== false, v => { cfg().stopAllBtn = v; refreshLabels(); scheduleLeds(); });
    VJ.toggleRow(side, 'Patterns page (page 3)', 'The pads switch the tiles of the PATTERNS tab on and off. Pad 1 (top-left) = tile 1, then left to right, row by row. Tap = on, tap again = off. With Hold mode on, a tile is on only while you hold its pad. Each tile has its own pad colour (list "Tile colours" below). Get there with the PAGE button', () => cfg().patPage !== false, v => { releaseHeldTiles(); const was3 = cfg().page === 3; cfg().patPage = v; if (!v && was3) setPage(1); refreshLabels(); renderTileColors(); scheduleLeds(); });
    VJ.toggleRow(side, 'Groups page (page 4)', 'The top-left 3 x 3 pads switch tile groups 1-9 (the number keys), laid out like a phone keypad. Switch off to keep the PAGE button going 1 > 2 > 3 like before.', () => cfg().grpPage !== false, v => { cfg().grpPage = v; if (!v && page() !== cfg().page) setPage(1); VJ.changed(); refreshLabels(); scheduleLeds(); });
    const leg = el('div', 'lp-legend');
    leg.innerHTML = '<b>Page 1 (clips)</b>: 8 columns = clip columns of the open deck, 8 rows = layers. Press a pad to start that clip on its layer (press again to stop it). Hit pads on different rows to layer clips. Right column: stop that row\'s layer.<br>' +
      '<b>Page 2 (effects)</b>: rows = layers, columns = that layer\'s effect chain slots (left to right). Press a pad to switch that effect on/off. Right column (FX): the whole chain off / back to how it was. Hold mode = effect is on only while held.<br>' +
      '<b>Page 3 (patterns)</b>: the pads are the tiles of the PATTERNS tab, in the same order (pad 1 = top-left = tile 1). Tap a pad: that tile is on. Tap again: off. With Hold mode on, a tile is on only while you hold its pad and goes off when you let go. Each tile has its own colour (pick it under "Tile colours" below): dim = the tile is there, bright = it is on. The STOP button on the right stops everything; the arrows are not used here.<br>' +
      '<b>Top row</b>: ▲▼ scroll layers, ◀▶ scroll columns (page 2: effect slots), HOLD hold mode, BLK blackout, STOP stop every layer, PAGE steps through the pages (the last button; auto-pilot is now the AUTO chip in the header).<br>' +
      '<b>Page 4: groups</b>: the top-left 3 x 3 pads are tile groups 1-9, laid out like a phone keypad (1 2 3 / 4 5 6 / 7 8 9). Tap = that group on, tap again = off, same as the number keys. With Hold mode on, a group plays only while you hold its pad. Dim = the group has tiles, bright = all its tiles are on.<br>' +
      '<b>Lights</b>: each layer has its own colour (page 3: each tile). Dim = a clip is there (page 2: effect is off), bright = playing (page 2: effect is on), dim red = layer switched off.';
    side.appendChild(leg);
    side.appendChild(el('div', 'lp-themetitle', 'Layer colours'));
    ui.themes = el('div', 'lp-themes'); side.appendChild(ui.themes);
    ui.tileTitle = el('div', 'lp-themetitle', 'Tile colours'); ui.tileTitle.title = 'The pad colour of each pattern tile on page 3'; side.appendChild(ui.tileTitle);
    ui.tileBox = el('div', 'lp-themes lp-tilecolors'); side.appendChild(ui.tileBox);
    wrap.append(mirror, side); body.appendChild(wrap);
    fillPorts(); renderThemes(); renderTileColors(); refreshLabels(); scheduleLeds();
  }

  const patCss = document.createElement('style'); patCss.textContent = '.lp-btn.lp-pat{color:#fff;font-weight:700;text-shadow:0 0 3px #000,0 0 2px #000,0 0 1px #000}'; document.head.appendChild(patCss);
  VJ.registerTab('midi', 'Launchpad', render);
  VJ.on('state', scheduleLeds);
  VJ.on('tilegroups', () => { if (page() === 4) refreshLabels(); scheduleLeds(); });
  VJ.on('deck', () => { held.clear(); clamp(); scheduleLeds(); });
  VJ.on('load', () => { held.clear(); heldTiles.clear(); rowOff = colOff = fxOff = 0; bind(); renderThemes(); renderTileColors(); });
  VJ.on('feature', (e) => { if (e && e.k === 'launchpad') { if (e.v) sent.clear(); else { releaseHeldTiles(); resetHw(); } scheduleLeds(); } });
  window.addEventListener('beforeunload', resetHw);
  window.VJ_launchpad = { playIntro, stopIntro, introFrame, onMidi, get intro() { return intro; }, setPage, padPress, padRelease, scenePress, topPress, computeLeds, get page() { return page(); }, get lights() { return lastLights; }, tiles, get heldTiles() { return heldTiles.size; } }; // handy for tests
  init();
})();
