'use strict';
// MIDI learn for ANY controller: click a control, move a knob / press a pad, done.
(() => {
  const S = () => VJ.S;
  const map = () => (S().midiMap = S().midiMap || {});
  const opts = () => (S().midiOpts = S().midiOpts || { takeover: 'jump' });
  const el = VJ.el;

  let learn = false, injecting = false;  // injecting: our own .click() must pass the learn-mode swallow
  let armed = null;                 // { t: target string, el, label }
  const live = {};                  // msgKey -> 0..1 for the meters
  const held = {};                  // msgKey -> pressed state (edge detection for buttons)
  const pick = {};                  // msgKey -> pickup state
  let access = null, midiNote = 'Starting MIDI…', inputCount = 0;
  let banner = null, learnBtn = null, tabBody = null, meters = {};

  const SEL = '[data-pkey],[data-tkey],#btnBlack,.deck:not(.add)';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ---------- targets ---------- */
  function targetFor(node) {
    if (!node || !node.closest) return null;
    let n = node.closest('[data-pkey]'); if (n) return { t: 'p:' + n.dataset.pkey, el: n };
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
    armed = null; VJ.changed(); status('Bound ' + label + ' ← ' + describe(key)); markBound(); refreshTab();
    return { kind: 'bound', key, target: t };
  }

  function apply(key, b, ev) {
    const t = b.target;
    if (t.startsWith('p:')) return applySlider(key, b, ev, t.slice(2));
    const pressed = ev.on, was = !!held[key]; held[key] = pressed;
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
    if (!on) { disarm(); if (banner) banner.hidden = true; }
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
  document.addEventListener('keydown', (e) => { if (learn && e.key === 'Escape') { if (armed) { disarm(); status(baseStatus()); } else setLearn(false); } });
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
    const keys = Object.keys(map());
    if (!keys.length) { const e = el('div', 'empty', 'No bindings yet.'); e.style.marginTop = '10px'; body.appendChild(e); return; }
    const list = el('div', 'ml-list');
    keys.forEach(k => {
      const b = map()[k]; const row = el('div', 'ml-row');
      const nm = el('div', 'ml-name'); nm.append(el('b', null, b.target.startsWith('p:') ? (VJ.PARAMS.get(b.target.slice(2)) || {}).label || b.label : labelFor(b.target) || b.label), el('span', null, b.target.startsWith('p:') ? b.target.slice(2) : b.target));
      const msg = el('div', 'ml-msg', describe(k));
      const m = el('div', 'ml-meter'); const f = el('i'); m.appendChild(f); meters[k] = f;
      const isSl = b.target.startsWith('p:');
      const tk = el('select'); [['Jump', 'jump'], ['Pickup', 'pickup']].forEach(([t, v]) => { const o = el('option', null, t); o.value = v; tk.appendChild(o); });
      tk.value = b.takeover; tk.disabled = !isSl; tk.onchange = () => { b.takeover = tk.value; delete pick[k]; VJ.changed(); };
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

  VJ.midiLearn = { handle, setLearn, arm, bindings: () => map(), keyOf, parse, get learn() { return learn; }, get armed() { return armed; } };
  initMidi();
})();
