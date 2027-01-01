// VJ module: the VJ's own part of MUSIC > VJ. The section tiles are Core (renderer/music-shell.js); this file adds
// "VJ FULL" (the VJ gets most of the screen and a small music controller floats in a corner), the stage's top bar,
// the ? help popover, the VJ keys (Esc leaves VJ FULL; M , . drive the music player when it is installed) and the VJ
// PLAYER launch panel at the top of the VJ CONTROL panel. vj.js draws the canvas and the controls and hears the music
// through the laptop-output audio capture (HyperCore), so none of this needs the music library: window.CRATE (the
// MUSIC PLAYER) is used only when it is there.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  const $ = (s) => document.querySelector(s);
  const shell = window.HS && HS.musicShell;
  const wrap = $('#cr-vjwrap'), stage = $('#vj-stage'), mini = $('#cr-mini');
  if (!shell || !wrap || !stage || !mini) return;
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };
  stage.appendChild(mini); // the player floats over the visuals, so its corners are the stage's corners
  if (!shell.has('lib')) $('#cm-lib')?.classList.add('hidden'); // no MUSIC PLAYER: nothing to go back to from the mini player
  const V = shell.vj = { full: false, apply: null }; // the shell reads V.full and calls V.apply(state) on every repaint

  // VJ PLAYER: a launch panel at the top of the VJ CONTROL panel (vjplayer/page.js fills #view-vjplayer)
  const ctrl = wrap.querySelector('.vj-ctrl');
  if (ctrl && !document.getElementById('view-vjplayer')) {
    const d = document.createElement('div'); d.id = 'view-vjplayer'; d.className = 'vjp-embed';
    d.title = 'VISUALS PLAYER: clip grid, layers and an output window for live visuals (opens in its own window)';
    ctrl.insertBefore(d, ctrl.firstChild);
  }
  // showView('vjplayer') (FIND, the rabbit, an old saved view) -> MUSIC > VJ, scrolled to the VJ PLAYER panel
  const realShowView = window.showView;
  if (typeof realShowView === 'function') window.showView = function (name) {
    if (name !== 'vjplayer') return realShowView.call(this, name);
    HS.crateSection = 'vj'; realShowView.call(this, 'vj');
    setTimeout(() => document.getElementById('view-vjplayer')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 80);
  };

  // a button on the stage to hide / show the VJ CONTROL panel
  const ctrlBtn = document.createElement('button');
  ctrlBtn.className = 'chip vj-ctrlbtn'; ctrlBtn.id = 'vj-ctrlbtn'; ctrlBtn.title = 'Show / hide the VISUALS CONTROL panel';
  stage.appendChild(ctrlBtn);
  let ctrlClosed = ls('hs-vj-ctrl-closed') === '1';
  const syncCtrl = () => { wrap.classList.toggle('ctrl-closed', ctrlClosed); ctrlBtn.textContent = ctrlClosed ? '◧ CONTROLS' : '◨ HIDE'; };
  ctrlBtn.addEventListener('click', () => { ctrlClosed = !ctrlClosed; ls('hs-vj-ctrl-closed', ctrlClosed ? '1' : '0'); syncCtrl(); });
  syncCtrl();
  // one tidy strip along the top of the stage holds the stage buttons, instead of chips scattered over the visuals
  const bar = document.createElement('div'); bar.className = 'vj-bar'; stage.appendChild(bar);
  const gap = document.createElement('span'); gap.className = 'vj-bar-gap';
  // ? button (2026-11-11): the MUSIC help strip no longer sits above the VJ; it opens from here as a popover instead
  const helpBtn = document.createElement('button');
  helpBtn.className = 'chip vj-helpbtn'; helpBtn.id = 'vj-help'; helpBtn.textContent = '?'; helpBtn.title = 'Help: what the MUSIC sections do, and the VISUALS keys';
  helpBtn.setAttribute('aria-expanded', 'false');
  const helpPop = document.createElement('div');
  helpPop.className = 'vj-helppop hidden'; helpPop.id = 'vj-helppop'; helpPop.setAttribute('role', 'dialog');
  const coachText = document.querySelector('#cr-coach span');
  helpPop.innerHTML = `<div class="vjh-head"><b>HELP</b><button class="chip mini" id="vj-helpx" title="Close (Esc)">✕</button></div>
    <div class="vjh-body">${coachText ? coachText.innerHTML : ''}</div>
    <div class="vjh-keys"><div><kbd>B</kbd> blackout</div><div><kbd>F</kbd> fullscreen</div><div><kbd>Space</kbd> next theme</div><div><kbd>M</kbd> play / pause</div>
    <div><kbd>,</kbd> <kbd>.</kbd> previous / next track</div><div><kbd>Shift</kbd>+<kbd>1</kbd>-<kbd>9</kbd> control tabs</div><div><kbd>Esc</kbd> leave VISUALS FULL</div>
    <div>pads <b>1-5</b> up top: your last 5 looks (right-click forgets one)</div></div>`;
  stage.appendChild(helpPop);
  const setHelp = (on) => { helpPop.classList.toggle('hidden', !on); helpBtn.classList.toggle('on', on); helpBtn.setAttribute('aria-expanded', String(on)); };
  helpBtn.addEventListener('click', (e) => { e.stopPropagation(); setHelp(helpPop.classList.contains('hidden')); });
  helpPop.addEventListener('click', (e) => { if (e.target.id === 'vj-helpx') setHelp(false); });
  document.addEventListener('pointerdown', (e) => { if (!helpPop.classList.contains('hidden') && !helpPop.contains(e.target) && e.target !== helpBtn) setHelp(false); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !helpPop.classList.contains('hidden')) { e.stopImmediatePropagation(); e.preventDefault(); setHelp(false); } }, true);
  stage.appendChild(helpBtn);
  ['vj-blank', 'vj-recent', gap, 'vj-help', 'vj-fill', 'vj-ctrlbtn', 'vj-fs'].forEach((x) => { const b = typeof x === 'string' ? document.getElementById(x) : x; if (b) bar.appendChild(b); });

  // the shell repaints the sections; this adds the VJ's own bits (called from HS.musicShell.apply)
  V.apply = ({ onCrate, vj, full }) => {
    if (!(onCrate && vj)) setHelp(false);
    $('#cr-fill')?.classList.toggle('hidden', !vj);
    const vf = $('#vj-fill'); if (vf) vf.textContent = full ? '✕ EXIT VISUALS FULL' : '▣ VISUALS FULL';
    mini.classList.toggle('hidden', !(vj && full));
    if (full && onCrate) setTimeout(() => paintMini(true), 0); // after this file has set up the mini player
  };
  function setFull(on) {
    if (on) HS.crateSection = 'vj';
    V.full = !!on;
    shell.apply();
  }
  $('#cr-fill')?.addEventListener('click', () => setFull(true));
  $('#vj-fill')?.addEventListener('click', () => setFull(!V.full));
  $('#cm-exit')?.addEventListener('click', () => setFull(false));
  $('#cm-lib')?.addEventListener('click', () => { V.full = false; shell.setSection('lib'); });
  window.addEventListener('keydown', (e) => {
    const full = V.full;
    if (e.key === 'Escape' && full && HS.inVJ() && !document.fullscreenElement && !['TEXTAREA'].includes(e.target.tagName) && !(e.target.tagName === 'INPUT' && e.target.type !== 'range')) { setFull(false); return; }
    if (!HS.inVJ() || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === 'Escape' && full && !document.fullscreenElement) setFull(false);
    else if (e.ctrlKey || e.altKey || e.metaKey) return;
    else if (e.key === 'm' || e.key === 'M') window.CRATE?.toggle();
    else if (e.key === '.') window.CRATE?.next();
    else if (e.key === ',') window.CRATE?.prev();
  });

  // ---------------- the mini player ----------------
  const fmt = (s) => (window.CRATE ? window.CRATE.fmtLen(s) : '0:00');
  let shownId = null, seeking = false, hooked = false;
  function paintMini(force) {
    if (mini.classList.contains('hidden') || !window.CRATE) return;
    if (!hooked) { hooked = true; for (const d of window.CRATE.E.decks) for (const ev of ['play', 'pause', 'ended']) d.el.addEventListener(ev, () => paintMini(false)); } // the player may load after this file
    const { C, E, names, keyLabel, art } = window.CRATE, el = C.deck.el, t = C.cur;
    const id = t ? t.id : null;
    if (force || id !== shownId) {
      shownId = id;
      if (t) { const n = names(t); $('#cm-title').textContent = n.title; $('#cm-artist').textContent = n.artist || t.album || ''; $('#cm-art').innerHTML = art(t, 'cm-artimg'); }
      else { $('#cm-title').textContent = 'nothing playing'; $('#cm-artist').innerHTML = '&nbsp;'; $('#cm-art').innerHTML = ''; }
    }
    $('#cm-pp').textContent = el.paused ? '▶' : '❚❚'; $('#cm-pp').title = el.paused ? 'Play' : 'Pause';
    const dur = el.duration || (t && t.len) || 0;
    if (!seeking) $('#cm-pos').value = dur ? Math.round((el.currentTime / dur) * 1000) : 0;
    $('#cm-cur').textContent = fmt(el.currentTime || 0);
    $('#cm-len').textContent = fmt(dur);
    const bpm = t && t.bpm ? `${Math.round(E.bpmNow(C.deck))} BPM` : '';
    $('#cm-bpm').textContent = [bpm, t && t.key ? keyLabel(t) : '', C.mix?.synced && C.mix.phase === 'running' ? 'SYNCED' : ''].filter(Boolean).join(' · ');
    const v = document.getElementById('cr-vol');
    if (v && document.activeElement !== $('#cm-vol')) $('#cm-vol').value = v.value;
  }
  setInterval(() => { if (!document.hidden) paintMini(false); }, 400);
  $('#cm-pp').addEventListener('click', () => { window.CRATE?.toggle(); setTimeout(() => paintMini(true), 60); });
  $('#cm-prev').addEventListener('click', () => window.CRATE?.prev());
  $('#cm-next').addEventListener('click', () => window.CRATE?.next());
  $('#cm-pos').addEventListener('input', (e) => {
    if (!window.CRATE) return;
    seeking = true;
    const el = window.CRATE.C.deck.el, dur = el.duration || 0;
    if (dur) el.currentTime = (e.target.value / 1000) * dur;
  });
  $('#cm-pos').addEventListener('change', () => { seeking = false; });
  $('#cm-vol').addEventListener('input', (e) => { const v = document.getElementById('cr-vol'); if (v) { v.value = e.target.value; v.dispatchEvent(new Event('input', { bubbles: true })); } });

  // hold the header and drag the player to any corner; it snaps to the nearest one and remembers it
  const CORNERS = ['tl', 'tr', 'bl', 'br'];
  const saved = ls('hs-cratemini-corner');
  mini.dataset.corner = CORNERS.includes(saved) ? saved : 'tl';
  $('#cm-grip').addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.button !== 0) return;
    const grip = e.currentTarget, sr = stage.getBoundingClientRect(), mr = mini.getBoundingClientRect();
    const dx = e.clientX - mr.left, dy = e.clientY - mr.top;
    let moved = false;
    grip.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - e.clientX) + Math.abs(ev.clientY - e.clientY) < 4) return;
      moved = true; mini.classList.add('drag');
      mini.style.left = `${Math.max(0, Math.min(sr.width - mr.width, ev.clientX - sr.left - dx))}px`;
      mini.style.top = `${Math.max(0, Math.min(sr.height - mr.height, ev.clientY - sr.top - dy))}px`;
      mini.style.right = mini.style.bottom = 'auto';
    };
    const up = () => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      if (!moved) return;
      const r = mini.getBoundingClientRect();
      const right = r.left + r.width / 2 > sr.left + sr.width / 2, bottom = r.top + r.height / 2 > sr.top + sr.height / 2;
      mini.dataset.corner = (bottom ? 'b' : 't') + (right ? 'r' : 'l');
      ls('hs-cratemini-corner', mini.dataset.corner);
      mini.classList.remove('drag'); mini.style.left = mini.style.top = mini.style.right = mini.style.bottom = '';
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });

  shell.apply();
})();
