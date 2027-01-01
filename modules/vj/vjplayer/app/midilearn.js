'use strict';
// MIDI learn for ANY controller: click a control, move a knob / press a pad, done.
(() => {
  const S = () => VJ.S;
  // (2026-12-03, the maker) tile keys follow the open deck: a key means "row R, column C of whatever deck is open" (target s:<row>:<col>).
  // Old bindings to one fixed tile (c:<clipId>) are turned into the slot that tile sits in.
  const map = () => { const m = (S().midiMap = S().midiMap || {}); for (const k in m) { const t = m[k] && m[k].target; if (t && t.startsWith('c:')) { const p = tilePos(t.slice(2)); if (p) m[k].target = 's:' + p.l + ':' + p.c; } } return m; };
  const opts = () => (S().midiOpts = S().midiOpts || { takeover: 'jump' });
  const el = VJ.el;

  let learn = false, injecting = false;  // injecting: our own .click() must pass the learn-mode swallow
  let armed = null;                 // { t: target string, el, label }
  const live = {};                  // msgKey -> 0..1 for the meters
  const heldSlot = {};              // msgKey -> { d, l, c } a hold-mode tile key switched on
  const held = {};                  // msgKey -> pressed state (edge detection for buttons)
  const pick = {};                  // msgKey -> pickup state
  let access = null, midiNote = 'Starting MIDI…', inputCount = 0;
  let banner = null, learnBtn = null, tabBody = null, meters = {};

  const SEL = '[data-pkey],[data-tkey],[data-vkey],#btnBlack,.deck:not(.add),#grid .slot[data-l][data-c]';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ---------- extra jobs (2026-12-03): deck / look stepping, knob effects ---------- */
  // Knob effects: the knob adds that effect to every layer (one chain item per layer, marked knob:true)
  // and sweeps its main setting; turned all the way down the effect switches off.
  const KNOB_FX = {
    rgbsplit: { label: 'RGB split', key: 'amount', lo: 0, hi: 0.06 },
    glitch: { label: 'Glitch', key: 'amount', lo: 0, hi: 1 },
    kaleido: { label: 'Kaleidoscope', key: 'seg', lo: 2, hi: 12, round: true },
    feedback: { label: 'Trails', key: 'decay', lo: 0.3, hi: 0.95 },
    colorize: { label: 'Hue cycle', key: 'speed', lo: 0, hi: 360 },
    pixelate: { label: 'Pixelate', key: 'size', lo: 2, hi: 60, round: true },
    zoomshake: { label: 'Zoom pulse', key: 'zoom', lo: 0, hi: 1 },
    wave: { label: 'Wave', key: 'amp', lo: 0, hi: 0.15 },
    bloom: { label: 'Glow', key: 'intensity', lo: 0, hi: 4 },
    vignette: { label: 'Vignette', key: 'amount', lo: 0, hi: 1 }
  };
  const BTN_JOBS = { 'deck+': 'Next deck', 'deck-': 'Previous deck', 'look+': 'Next look', 'look-': 'Previous look', 'stopall': 'STOP ALL (clears every layer)' };
  function knobFx(id, n) {
    const k = KNOB_FX[id]; if (!k || !VJ.EFFECTS[id]) return { kind: 'missing' };
    const on = n > 0.02;
    let v = k.lo + n * (k.hi - k.lo); if (k.round) v = Math.round(v);
    S().layers.forEach(L => {
      L.chain = L.chain || [];
      let it = L.chain.find(x => x.knob && x.id === id);
      if (!it) { if (!on) return; it = { id, on: true, p: {}, knob: true }; L.chain.push(it); }
      it.on = on; it.p = it.p || {}; it.p[k.key] = v;
    });
    if (on && VJ.feature && !VJ.feature('fx')) status('Effects are switched OFF in the top bar (FX), so ' + k.label + ' will not show yet.');
    VJ.changed(); return { kind: 'fx', id, norm: n };
  }
  function stepDeck(dir) {
    const n = S().decks.length; if (n < 2) { status('There is only one deck. Add one with the + next to the deck names.'); return { kind: 'deck', d: S().deck }; }
    const d = (S().deck + dir + n) % n; VJ.switchDeck(d); status('Deck: ' + (S().decks[d].name || d + 1)); return { kind: 'deck', d };
  }
  function stepLook(dir) { if (!VJ.looks) return { kind: 'missing' }; dir > 0 ? VJ.looks.next() : VJ.looks.back(); return { kind: 'look' }; }

  /* ---------- tiles (piano keys / pads switch grid tiles, on any deck) ---------- */
  function tilePos(id) {
    const L = S().layers;
    for (let d = 0; d < S().decks.length; d++) for (let l = 0; l < L.length; l++) { const row = L[l].decks[d] || [], c = row.findIndex(x => x && x.id === id); if (c >= 0) return { d, l, c }; }
    return null;
  }
  const tileOn = (p) => VJ.stackEntries().some(x => x.l === p.l && x.e.deck === p.d && x.e.c === p.c && !VJ.fade.isFadingOut(x.e));
  function tileFlip(p) {   // other deck: hop there, switch, hop back (what you had picked is put back)
    const start = S().deck, sel0 = S().sel;
    if (p.d === start) { VJ.toggleClip(p.l, p.c); return; }
    try { VJ.switchDeck(p.d); VJ.toggleClip(p.l, p.c); } finally { VJ.switchDeck(start); S().sel = sel0; VJ.refreshLive(); }
  }
  function tileName(id) { const p = tilePos(id); const clip = p && S().layers[p.l].decks[p.d][p.c]; return clip ? clip.name : null; }

  /* ---------- targets ---------- */
  function targetFor(node) {
    if (!node || !node.closest) return null;
    let n = node.closest('[data-vkey]'); if (n) return { t: 'v:' + n.dataset.vkey, el: n };
    n = node.closest('#grid .slot[data-l][data-c]'); if (n) return { t: 's:' + n.dataset.l + ':' + n.dataset.c, el: n };
    n = node.closest('[data-pkey]'); if (n) return { t: 'p:' + n.dataset.pkey, el: n };
    n = node.closest('[data-tkey]'); if (n) return { t: 't:' + n.dataset.tkey, el: n };
    n = node.closest('#btnBlack'); if (n) return { t: 'b:blackout', el: n };
    n = node.closest('.deck:not(.add)');
    if (n) { const i = [...document.querySelectorAll('.deck:not(.add)')].indexOf(n); return { t: 'd:' + i, el: n }; }
    return null;
  }
  function labelFor(t, node) {
    if (t.startsWith('p:')) { const q = VJ.PARAMS.get(t.slice(2)); return q ? q.label : t.slice(2).split('|').pop(); }
    if (t.startsWith('t:')) {
      const k = t.slice(2);
      if (k.startsWith('layerpower:')) { const L = S().layers[+k.split(':')[1]]; return (L ? L.name : 'Layer') + ' on/off'; }
      if (k.startsWith('feature:')) return 'Feature ' + k.slice(8).toUpperCase();
      return k;
    }
    if (t === 'b:blackout') return 'Blackout';
    if (t.startsWith('d:')) { const d = S().decks[+t.slice(2)]; return 'Deck: ' + (d ? d.name : t.slice(2)); }
    if (t.startsWith('c:')) { const n = tileName(t.slice(2)); return 'Tile: ' + (n || '(tile removed)'); }
    if (t.startsWith('s:')) { const [l, c] = t.slice(2).split(':').map(Number); const Lr = S().layers[l], clip = Lr && (Lr.clips || [])[c]; return 'Tile key: row ' + (l + 1) + ', column ' + (c + 1) + (clip ? ' (now: ' + clip.name + ')' : ' (empty on this deck)'); }
    if (t.startsWith('v:fx:')) { const k = KNOB_FX[t.slice(5)]; return 'Knob effect: ' + (k ? k.label : t.slice(5)); }
    if (t.startsWith('v:grp:')) { const n = +t.slice(6); return 'Tile group ' + (VJ.tileGroups ? VJ.tileGroups.label(n) : n); }
    if (t.startsWith('v:')) return BTN_JOBS[t.slice(2)] || t.slice(2);
    return t;
  }
  function resolveEl(t) {
    if (t.startsWith('t:')) return document.querySelector('[data-tkey="' + CSS.escape(t.slice(2)) + '"]');
    if (t === 'b:blackout') return document.getElementById('btnBlack');
    if (t.startsWith('d:')) return document.querySelectorAll('.deck:not(.add)')[+t.slice(2)] || null;
    return null;
  }

  /* ---------- message parsing ---------- */
  function parse(data) {
    const st = data[0];
    if (st === undefined || st < 0x80 || st >= 0xF0) return null;
    const type = st & 0xF0, ch = (st & 0x0F) + 1;
    if (type === 0xB0) return { kind: 'cc', ch, num: data[1], val: data[2], norm: data[2] / 127, on: data[2] > 63 };
    if (type === 0x90) return { kind: 'note', ch, num: data[1], val: data[2], norm: data[2] / 127, on: data[2] > 0 };
    if (type === 0x80) return { kind: 'note', ch, num: data[1], val: 0, norm: 0, on: false };
    if (type === 0xE0) { const v = data[1] | (data[2] << 7); return { kind: 'pb', ch, num: 0, val: v, norm: v / 16383, on: v > 8192 }; }
    return null;
  }
  const isLP = (input) => !!(input && /launchpad/i.test(input.name || ''));
  const keyOf = (ev, lp) => (lp ? 'lp|' : '') + ev.kind + ':' + ev.ch + ':' + ev.num;
  function describe(key) {
    const lp = key.startsWith('lp|'); const [kind, ch, num] = key.replace('lp|', '').split(':');
    const nm = kind === 'cc' ? 'CC ' + num : kind === 'note' ? 'Note ' + num : 'Pitch bend';
    return (lp ? 'Launchpad · ' : '') + nm + ' · ch ' + ch;
  }

  /* ---------- main entry for every incoming message ---------- */
  function handle(msg) {
    const ev = parse(msg.data); if (!ev) return { kind: 'ignored' };
    const lp = isLP(msg.input), key = keyOf(ev, lp);
    live[key] = ev.kind === 'note' ? (ev.on ? 1 : 0) : ev.norm;
    if (armed) {
      if (ev.kind === 'note' && !ev.on) return { kind: 'wait' };       // wait for a press
      return bind(key, ev);
    }
    const b = map()[key]; if (!b) return { kind: 'ignored' };
    return apply(key, b, ev);
  }

  function bind(key, ev) {
    const m = map(), t = armed.t, label = armed.label;
    Object.keys(m).forEach(k => { if (m[k].target === t) { delete m[k]; delete pick[k]; delete held[k]; } });
    m[key] = { target: t, label, takeover: opts().takeover, relative: false };
    if (armed.el) armed.el.classList.remove('ml-armed');
    armed = null; VJ.changed(); markBound();
    if (queue && queue.list.length) { queue.done++; nextInQueue('Got it (' + describe(key) + '). '); }
    else { if (queue) endQueue(); status('Bound ' + label + ' ← ' + describe(key)); }
    refreshTab();
    return { kind: 'bound', key, target: t };
  }

  /* ---------- quick setup: arm a list of jobs one after another (no guessing which knob sends what) ---------- */
  let queue = null;   // { name, list: [{ t, label, ask }], done }
  function armTarget(t, label, ask) {
    disarm(); const e = document.querySelector('[data-vkey="' + CSS.escape(t.replace(/^v:/, '')) + '"]') || (t.startsWith('c:') ? document.querySelector('#grid .slot.full[data-clip="' + CSS.escape(t.slice(2)) + '"]') : t.startsWith('s:') ? document.querySelector('#grid .slot[data-l="' + t.split(':')[1] + '"][data-c="' + t.split(':')[2] + '"]') : null);
    armed = { t, el: e, label }; if (e) e.classList.add('ml-armed');
    status(ask || ('Move a knob or press a pad for “' + label + '”…'));
  }
  function nextInQueue(pre) {
    const j = queue.list.shift();
    armTarget(j.t, j.label, (pre || '') + queue.name + ': ' + j.ask + '   (Esc = skip, click Stop to end)');
  }
  function endQueue(msg) { const q = queue; queue = null; disarm(); status(msg || (q ? q.name + ' finished: ' + q.done + ' set.' : baseStatus())); refreshTab(); }
  function startQueue(name, list) {
    if (!list.length) { status(name + ': nothing to set up (the open deck has no tiles yet).'); return; }
    if (!learn) setLearn(true);
    queue = { name, list: list.slice(), done: 0 }; nextInQueue(''); refreshTab();
  }
  function presets() {
    const L = S().layers;
    const opL = (i) => L[i] ? { t: 'p:layerop:' + i, label: L[i].name + ' opacity' } : null;
    return [
      { id: 'mix', name: 'Knobs: mix', tip: 'Master, Fade length, Speed, and the opacity of the first 5 rows', list: [
        { t: 'p:master|Master', label: 'Master' }, { t: 'p:master|Fade', label: 'Fade (how many beats tiles take to fade)' }, { t: 'p:master|Speed', label: 'Speed' },
        opL(0), opL(1), opL(2), opL(3), opL(4)].filter(Boolean).map((j, i) => Object.assign(j, { ask: 'turn knob ' + (i + 1) + ' for ' + j.label })) },
      { id: 'fx', name: 'Knobs: effects', tip: 'Eight effects on the whole picture; knob all the way down = effect off', list:
        ['rgbsplit', 'glitch', 'kaleido', 'feedback', 'colorize', 'zoomshake', 'wave', 'bloom'].map((id, i) => ({ t: 'v:fx:' + id, label: 'Knob effect: ' + KNOB_FX[id].label, ask: 'turn knob ' + (i + 1) + ' for ' + KNOB_FX[id].label })) },
      { id: 'nav', name: 'Buttons: decks & looks', tip: 'Track ◄ ► step through decks; the two arrow buttons step through Looks', list: [
        { t: 'v:deck-', label: 'Previous deck', ask: 'press Track ◄ (previous deck)' }, { t: 'v:deck+', label: 'Next deck', ask: 'press Track ► (next deck)' },
        { t: 'v:look-', label: 'Previous look', ask: 'press the button for previous Look' }, { t: 'v:look+', label: 'Next look', ask: 'press the button for next Look' },
        { t: 'b:blackout', label: 'Blackout', ask: 'press the button for Blackout' }] },
      { id: 'keys', name: 'Keys: tiles', tip: 'Press piano keys (or pads) left to right; each one takes the next tile of the open deck, row by row', list: (() => {
        const out = []; L.forEach((Lr, l) => (Lr.clips || []).forEach((clip, c) => { if (clip) out.push({ t: 's:' + l + ':' + c, label: 'Tile key: row ' + (l + 1) + ', column ' + (c + 1), ask: 'press the key for tile ' + (out.length + 1) + ' “' + clip.name + '” (row ' + (l + 1) + ', column ' + (c + 1) + ')' }); }));
        return out.slice(0, 25);
      })() }
    ];
  }

  function apply(key, b, ev) {
    const t = b.target;
    if (t.startsWith('p:')) return applySlider(key, b, ev, t.slice(2));
    if (t.startsWith('v:fx:')) {   // knob effect; a pad or key bound to it switches it full on / off
      if (ev.kind === 'note') { if (!ev.on) return { kind: 'ignored' }; const L0 = S().layers[0], it = L0 && (L0.chain || []).find(x => x.knob && x.id === t.slice(5)); return knobFx(t.slice(5), it && it.on ? 0 : 1); }
      return knobFx(t.slice(5), ev.norm);
    }
    const pressed = ev.on, was = !!held[key]; held[key] = pressed;
    if (t.startsWith('s:')) {   // slot on the OPEN deck; hold remembers which deck it switched on, so letting go after a deck change still turns that one off
      const [l, c] = t.slice(2).split(':').map(Number);
      if (b.hold && !pressed && was && heldSlot[key]) { const p = heldSlot[key]; delete heldSlot[key]; if (tileOn(p)) tileFlip(p); return { kind: 'tile', on: false }; }
      const p = { d: S().deck, l, c }, Lr = S().layers[l], clip = Lr && Lr.decks[p.d] && Lr.decks[p.d][c];
      if (!clip) { if (pressed && !was) status('Row ' + (l + 1) + ', column ' + (c + 1) + ' is empty on this deck.'); return { kind: 'empty' }; }
      if (b.hold) { if (pressed && !was) { heldSlot[key] = p; if (!tileOn(p)) tileFlip(p); } return { kind: 'tile', on: pressed }; }
      if (pressed && !was) { tileFlip(p); return { kind: 'tile', on: tileOn(p) }; }
      return { kind: 'held' };
    }
    if (t.startsWith('c:')) {
      const p = tilePos(t.slice(2)); if (!p) { if (pressed && !was) status('That tile is gone (it was removed from the grid).'); return { kind: 'missing' }; }
      if (b.hold) { if (pressed !== was && tileOn(p) !== pressed) tileFlip(p); return { kind: 'tile', on: pressed }; }   // hold: on while the key is down
      if (pressed && !was) { tileFlip(p); return { kind: 'tile', on: tileOn(p) }; }
      return { kind: 'held' };
    }
    if (t.startsWith('v:grp:')) {   // tile group 1-9: tap = like pressing the number; hold = all its tiles on while the key is down
      const n = +t.slice(6), G = VJ.tileGroups; if (!G) return { kind: 'missing' };
      if (b.hold) { if (pressed !== was) G.set(n, pressed); return { kind: 'group', n, on: pressed }; }
      if (pressed && !was) { G.press(n); return { kind: 'group', n }; }
      return { kind: 'held' };
    }
    if (t.startsWith('v:')) {
      if (!pressed || was) return { kind: 'held' };
      const j = t.slice(2);
      if (j === 'stopall') { VJ.stopAll(); return { kind: 'stopall' }; }
      if (j === 'deck+' || j === 'deck-') return stepDeck(j === 'deck+' ? 1 : -1);
      if (j === 'look+' || j === 'look-') return stepLook(j === 'look+' ? 1 : -1);
      return { kind: 'ignored' };
    }
    if (pressed && !was) { const e = resolveEl(t); if (e) { injecting = true; try { e.click(); } finally { injecting = false; } return { kind: 'click', target: t }; } }
    return { kind: 'held' };
  }

  function applySlider(key, b, ev, pkey) {
    const q = VJ.PARAMS.get(pkey); if (!q) return { kind: 'missing' };
    if (ev.kind === 'note' && !ev.on) return { kind: 'ignored' };
    const range = q.max - q.min;
    if (b.relative && ev.kind === 'cc') {
      const d = ev.val === 64 ? 0 : ev.val > 64 ? ev.val - 64 : -(64 - ev.val);
      q.apply(clamp(+q.el.value + d * range / 100, q.min, q.max)); return { kind: 'rel', delta: d };
    }
    const n = ev.kind === 'note' ? ev.norm : ev.norm;
    if (b.takeover === 'pickup') {
      const cur = (+q.el.value - q.min) / range;
      const st = pick[key] || (pick[key] = { picked: false, last: null, lastSet: null });
      if (st.lastSet !== null && Math.abs(+q.el.value - st.lastSet) > Math.max(q.step, range * 0.01)) { st.picked = false; st.last = null; } // value changed elsewhere: re-pickup
      if (!st.picked) {
        if (Math.abs(n - cur) <= 0.03 || (st.last !== null && (st.last - cur) * (n - cur) <= 0)) st.picked = true;
        st.last = n; if (!st.picked) return { kind: 'pickup-wait' };
      }
      VJ.setParam(pkey, n); st.lastSet = +q.el.value; return { kind: 'set', norm: n };
    }
    VJ.setParam(pkey, n); return { kind: 'set', norm: n };
  }

  /* ---------- learn mode (UI) ---------- */
  function status(txt) { if (banner) banner.textContent = txt; }
  function baseStatus() {
    return inputCount
      ? 'MIDI Learn ON — click a highlighted control, then move a knob or press a pad. Right-click a control to clear it. (' + inputCount + ' MIDI input' + (inputCount > 1 ? 's' : '') + ')'
      : 'MIDI Learn ON — ' + midiNote;
  }
  function setLearn(on) {
    learn = on; document.body.classList.toggle('ml-learn', on);
    if (learnBtn) learnBtn.classList.toggle('on', on);
    if (!on) { queue = null; disarm(); if (banner) banner.hidden = true; }
    else { if (banner) { banner.hidden = false; status(baseStatus()); } markBound(); }
  }
  function disarm() { if (armed && armed.el) armed.el.classList.remove('ml-armed'); armed = null; }
  function arm(node) {
    const tg = targetFor(node); if (!tg) return false;
    if (armed && armed.t === tg.t) { disarm(); status(baseStatus()); return true; }   // click again = cancel
    disarm();
    armed = { t: tg.t, el: tg.el, label: labelFor(tg.t, tg.el) };
    tg.el.classList.add('ml-armed'); status('Move a knob or press a pad for “' + armed.label + '”…'); return true;
  }
  function clearTarget(t) {
    const m = map(); let n = 0;
    Object.keys(m).forEach(k => { if (m[k].target === t) { delete m[k]; delete pick[k]; delete held[k]; n++; } });
    if (n) { VJ.changed(); markBound(); refreshTab(); }
    return n;
  }
  function markBound() {
    const bound = new Set(Object.values(map()).map(b => b.target));
    document.querySelectorAll(SEL).forEach(n => { const tg = targetFor(n); n.classList.toggle('ml-bound', !!(tg && bound.has(tg.t))); });
  }

  // while learn mode is on, controls are selected instead of operated
  const swallow = (e) => {
    if (!learn || injecting) return;
    const tg = targetFor(e.target); if (!tg) return;
    e.preventDefault(); e.stopPropagation();
    if (e.type === 'mousedown' && e.button === 0) arm(e.target);
    if (e.type === 'contextmenu') { const n = clearTarget(tg.t); status(n ? 'Cleared ' + labelFor(tg.t, tg.el) : baseStatus()); }
  };
  ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'dragstart', 'input'].forEach(t => document.addEventListener(t, swallow, true));
  document.addEventListener('keydown', (e) => { if (learn && e.key === 'Escape') { if (queue) { queue.list.length ? nextInQueue('Skipped. ') : endQueue(); } else if (armed) { disarm(); status(baseStatus()); } else setLearn(false); } });
  setInterval(() => { if (learn) markBound(); }, 700);

  /* ---------- MIDI access ---------- */
  const attached = new WeakSet();
  function attach() {
    inputCount = 0;
    for (const inp of access.inputs.values()) {
      inputCount++;
      if (attached.has(inp)) continue; attached.add(inp);
      inp.addEventListener('midimessage', (e) => handle({ data: e.data, input: inp }));
      try { inp.open().catch(() => {}); } catch (e) {}
    }
    if (learn && !armed) status(baseStatus());
    refreshTab();
  }
  async function initMidi() {
    if (!navigator.requestMIDIAccess) { midiNote = 'this browser has no MIDI support'; return; }
    try { access = await navigator.requestMIDIAccess({ sysex: false }); attach(); access.addEventListener('statechange', attach); midiNote = 'no MIDI input found — plug in a controller'; }
    catch (e) { midiNote = 'MIDI access was refused (' + (e && e.message || e) + ')'; }
  }

  /* ---------- tab ---------- */
  function refreshTab() { if (tabBody && document.body.contains(tabBody)) render(tabBody); }
  function render(body) {
    tabBody = body; body.innerHTML = ''; meters = {};
    const hint = el('div', 'hint', 'Press “MIDI Learn” in the top bar, click a slider or button, then move a knob or press a pad. Sliders are matched by tab + selection + name (for example the Layer tab’s “Opacity” for layer 2), so a knob follows the same control even after the screen redraws. Endless encoders: tick “Relative”.');
    hint.style.marginBottom = '8px'; body.appendChild(hint);
    const top = el('div', 'row'); top.style.cssText = 'max-width:620px;margin-bottom:8px;align-items:center';
    const lab = el('label', null, 'New bindings use'); lab.style.flex = '0 0 auto';
    const sel = el('select'); [['Jump (value follows the knob at once)', 'jump'], ['Pickup (wait until the knob reaches the value)', 'pickup']].forEach(([t, v]) => { const o = el('option', null, t); o.value = v; sel.appendChild(o); });
    sel.value = opts().takeover; sel.onchange = () => { opts().takeover = sel.value; VJ.changed(); };
    const lr = el('button', learn ? 'on' : '', learn ? 'Learn: ON' : 'Learn: OFF'); lr.onclick = () => setLearn(!learn);
    const ca = el('button', null, 'Clear all'); ca.onclick = () => { if (!Object.keys(map()).length || confirm('Remove every MIDI binding?')) { S().midiMap = {}; VJ.changed(); markBound(); refreshTab(); } };
    top.append(lab, sel, lr, ca); body.appendChild(top);
    body.appendChild(el('div', 'hint', inputCount ? inputCount + ' MIDI input' + (inputCount > 1 ? 's' : '') + ' connected.' : 'No MIDI input yet: ' + midiNote + '.'));

    // quick setup: one click, then just turn / press the controls in the order asked
    const bound = new Set(Object.values(map()).map(b => b.target));
    const qs = el('div', 'ml-quick'); qs.appendChild(el('b', null, 'Quick setup'));
    qs.appendChild(el('span', 'hint', queue ? 'Running “' + queue.name + '” — follow the yellow bar at the top. Esc skips one.' : 'Click one, then turn or press your controls in the order the yellow bar asks. Works with any controller.'));
    const qrow = el('div', 'ml-chips');
    presets().forEach(p => { const b = el('button', 'accent', p.name + ' (' + p.list.length + ')'); b.title = p.tip; b.onclick = () => startQueue(p.name, p.list); qrow.appendChild(b); });
    if (queue) { const st = el('button', null, 'Stop'); st.onclick = () => endQueue(); qrow.appendChild(st); }
    qs.appendChild(qrow);
    const chip = (vkey, text, tip) => { const b = el('button', 'ml-chip' + (bound.has('v:' + vkey) ? ' ml-bound' : '') + (armed && armed.t === 'v:' + vkey ? ' ml-armed' : ''), text); b.dataset.vkey = vkey; b.title = tip; b.onclick = () => { setLearn(true); arm(b); }; return b; };
    qs.appendChild(el('div', 'ml-sub', 'Buttons (click one, then press a button on the controller):'));
    const brow = el('div', 'ml-chips'); Object.keys(BTN_JOBS).forEach(j => brow.appendChild(chip(j, BTN_JOBS[j], j === 'stopall' ? 'Stops every tile on every layer at once.' : j.startsWith('deck') ? 'Steps through your decks (wraps round). Good for the Track ◄ ► buttons.' : 'Steps through your saved Looks (LOOKS tab).'))); qs.appendChild(brow);
    qs.appendChild(el('div', 'ml-sub', 'Knob effects (click one, then turn a knob; all the way down = off; on every row):'));
    const frow = el('div', 'ml-chips'); Object.keys(KNOB_FX).forEach(id => { if (VJ.EFFECTS[id]) frow.appendChild(chip('fx:' + id, KNOB_FX[id].label, 'A knob adds ' + KNOB_FX[id].label + ' to the whole picture and sets how strong it is')); }); qs.appendChild(frow);
    qs.appendChild(el('div', 'ml-sub', 'Tiles: with MIDI Learn on, click any tile in the grid, then press a piano key or pad. Fade length: the Master box “Fade” slider or the Fade picker in the top bar.'));
    body.appendChild(qs);

    const keys = Object.keys(map());
    if (!keys.length) { const e = el('div', 'empty', 'No bindings yet.'); e.style.marginTop = '10px'; body.appendChild(e); return; }
    const list = el('div', 'ml-list');
    keys.forEach(k => {
      const b = map()[k]; const row = el('div', 'ml-row');
      const nm = el('div', 'ml-name'); nm.append(el('b', null, b.target.startsWith('p:') ? (VJ.PARAMS.get(b.target.slice(2)) || {}).label || b.label : labelFor(b.target) || b.label), el('span', null, b.target.startsWith('p:') ? b.target.slice(2) : b.target));
      const msg = el('div', 'ml-msg', describe(k));
      const m = el('div', 'ml-meter'); const f = el('i'); m.appendChild(f); meters[k] = f;
      const isSl = b.target.startsWith('p:');
      const isTile = b.target.startsWith('c:') || b.target.startsWith('s:') || b.target.startsWith('v:grp:');
      const tk = el('select');
      if (isTile) { [['Tap = on / off', 'tap'], ['Hold = on while held', 'hold']].forEach(([t, v]) => { const o = el('option', null, t); o.value = v; tk.appendChild(o); }); tk.value = b.hold ? 'hold' : 'tap'; tk.onchange = () => { b.hold = tk.value === 'hold'; VJ.changed(); }; }
      else { [['Jump', 'jump'], ['Pickup', 'pickup']].forEach(([t, v]) => { const o = el('option', null, t); o.value = v; tk.appendChild(o); }); tk.value = b.takeover; tk.disabled = !isSl; tk.onchange = () => { b.takeover = tk.value; delete pick[k]; VJ.changed(); }; }
      const rl = el('label', 'ml-rel'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!b.relative; cb.disabled = !isSl; cb.onchange = () => { b.relative = cb.checked; VJ.changed(); }; rl.append(cb, document.createTextNode(' Relative'));
      const rm = el('button', null, '✕'); rm.title = 'Remove this binding'; rm.onclick = () => { delete map()[k]; VJ.changed(); markBound(); refreshTab(); };
      row.append(nm, msg, m, tk, rl, rm); list.appendChild(row);
    });
    body.appendChild(list);
  }
  VJ.onFrame(() => { if (!tabBody || !document.body.contains(tabBody)) return; for (const k in meters) meters[k].style.width = Math.round((live[k] || 0) * 100) + '%'; });
  VJ.on('load', () => { markBound(); refreshTab(); });
  VJ.on('deck', () => { if (learn) markBound(); });
  VJ.registerTab('mmap', 'MIDI Map', render);

  /* ---------- header button + banner ---------- */
  const grp = document.getElementById('btnSave') && document.getElementById('btnSave').parentElement;
  learnBtn = el('button', null, 'MIDI Learn'); learnBtn.id = 'btnMidiLearn'; learnBtn.title = 'Click a control, then move a knob or press a pad to bind it';
  learnBtn.onclick = () => setLearn(!learn);
  if (grp) grp.appendChild(learnBtn); else document.getElementById('top').appendChild(learnBtn);
  banner = el('div', 'ml-banner'); banner.hidden = true; document.body.appendChild(banner);

  VJ.midiLearn = { handle, setLearn, arm, armTarget, startQueue, endQueue, presets, knobFx, get queue() { return queue; }, bindings: () => map(), keyOf, parse, get learn() { return learn; }, get armed() { return armed; } };
  initMidi();
})();
