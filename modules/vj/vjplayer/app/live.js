'use strict';
// SUBASHTON LIVE inside the VJ Player: the playable, beat-reactive WebGL visual (10 scenes: SIGNAL, RAIN, VORTEX,
// IGNITION, BLOOM, DECODE, WARP, THIRD EYE, SYSTEM DECK, LIQUID) runs as a layer. It is the same page as C:\dev\subashton-live, loaded in "embed" mode
// (no controls, we drive its frames) and fed the VJ Player's beat and audio (decks), so it follows the music you play.
(() => {
  if (!window.VJ) return;
  const W = 1280, H = 720;
  const SCENES = ['SIGNAL', 'RAIN', 'VORTEX', 'IGNITION', 'BLOOM', 'DECODE', 'WARP', 'THIRD EYE', 'SYSTEM DECK', 'LIQUID'];
  const PALS = ['SUBASHTON', 'HYPERSPACE', 'BLOOD', 'ACID', 'ICE', 'GOLD', 'VOORHEES'];
  const FX = ['DECODE', 'GLITCH', 'ECHO', 'WAVE', 'NEON', 'STROBE', 'SCROLL', 'TYPE', 'SPIN', 'FIRE', 'CHROME', 'EXPLODE'];
  // look, words and see-through are kept on the clip and pushed into the page whenever they change
  function applyLook(st, clip, win) {
    const key = JSON.stringify([clip.palette, clip.mirror, clip.logoMix, clip.sceneCol, clip.clear, clip.logo, clip.words, clip.fx, clip.match, clip.textPos, clip.skin, clip.centre]);
    if (st.applied === key || !win.LIVE_LOOK || !win.LIVE_TEXT) return; st.applied = key;
    const L = win.LIVE_LOOK, T = win.LIVE_TEXT;
    L.palette = clip.palette || 'SUBASHTON'; L.mirror = clip.mirror | 0; L.logoMix = clip.logoMix == null ? 0.75 : clip.logoMix; L.sceneCol = clip.sceneCol !== false; L.clear = !!clip.clear; L.logo = clip.logo !== false; L.skin = clip.skin ? 'VOORHEES' : ''; L.centre = clip.centre || 'LOGO';
    T.text = clip.words || ''; T.fx = Array.isArray(clip.fx) ? clip.fx : ['DECODE']; T.match = !!clip.match; T.pos = clip.textPos || 'BOTTOM';
    if (win.LIVE_api && win.LIVE_api.drawText) win.LIVE_api.drawText();
  }
  const DEV = 'C:/dev/subashton-live/SUBASHTON-LIVE.html';          // newest version, if that project is on this PC
  const BUNDLED = new URL('assets/SUBASHTON-LIVE.html', location.href).href.split('?')[0]; // copy that ships inside the VJ Player
  const inst = new Map(); // our canvas -> { clip, frame, ready, error, ctx }
  let pathChecked = null;

  // only the standalone app may load the dev copy; inside HYPERSPACE a file:// page would be cut off from ours, so it uses the bundled copy
  async function livePath() {
    if (pathChecked) return pathChecked;
    let url = BUNDLED;
    try { if (location.protocol === 'file:' && window.vjapi && window.vjapi.exists) { const e = await window.vjapi.exists(DEV.replace(/\//g, '\\')); if (e.ok) url = 'file:///' + DEV; } } catch (e) {}
    return (pathChecked = url);
  }
  function query(clip) {
    const q = ['embed=1', 'clean=1', 'w=' + W, 'h=' + H, 'scene=' + (clip.scene | 0), 'bpm=' + Math.round(VJ.S.bpm)];
    if (clip.auto) q.push('auto=1'); if (clip.logo === false) q.push('logo=0');
    return q.join('&');
  }
  function msg(st, text) { const g = st.ctx; g.fillStyle = '#05080a'; g.fillRect(0, 0, W, H); g.fillStyle = '#19d3e6'; g.font = 'bold 34px Segoe UI'; g.textAlign = 'center'; g.fillText('SUBASHTON LIVE', W / 2, H / 2 - 20); g.fillStyle = '#d7dce4'; g.font = '22px Segoe UI'; g.fillText(text, W / 2, H / 2 + 24); }

  async function open(st) {
    if (st.frame || st.opening) return; st.opening = true; st.stopped = false;
    const url = await livePath();
    if (st.stopped) { st.opening = false; return; } // (2026-11-15) turned off while we were looking for the page: don't leave a hidden page running
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
    // kept in the page (not display:none) so its animation keeps running, but invisible and out of the way
    f.style.cssText = 'position:fixed;left:0;top:0;width:' + W + 'px;height:' + H + 'px;border:0;opacity:0.01;pointer-events:none;z-index:-5';
    f.onload = () => { st.ready = true; st.applied = null; };
    f.onerror = () => { st.error = 'Could not open SUBASHTON LIVE'; };
    f.src = url + '?' + query(st.clip);
    document.body.appendChild(f); st.frame = f; st.opening = false; st.loadStart = performance.now();
  }
  function close(st) { if (st.frame) { try { st.frame.remove(); } catch (e) {} st.frame = null; st.ready = false; } }

  VJ.registerSource('subashton-live', {
    label: 'SUBASHTON LIVE',
    create(clip) { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const st = { clip, cv, ctx: cv.getContext('2d'), frame: null, ready: false, error: '', last: 0 }; inst.set(cv, st); msg(st, 'Starting\u2026'); return cv; },
    start(clip, cv) { const st = inst.get(cv); if (st) { st.clip = clip; st.error = ''; open(st); } },
    stop(clip, cv) { const st = inst.get(cv); if (st) { st.stopped = true; close(st); } },
    tick(clip, cv, now) {
      const st = inst.get(cv); if (!st) return; st.clip = clip;
      if (!st.frame) { open(st); return; }
      let win, fn; try { win = st.frame.contentWindow; fn = win && win.LIVE_frame; } catch (e) { win = null; if (!st.error) { st.error = 'blocked'; msg(st, 'This copy of the app does not allow the SUBASHTON LIVE page in a layer'); } return; }
      if (!st.ready || !win || typeof fn !== 'function') {
        if (st.loadStart && performance.now() - st.loadStart > 20000 && !st.error) { st.error = 'not found'; msg(st, 'Page did not load. Check ' + DEV.replace(/\//g, '\\')); }
        return;
      }
      try {
        const E = win.LIVE_EXT, A = VJ.audio, B = VJ.beat;
        const sy = VJ.S.sync && VJ.S.sync.source, ext = sy && !['audio', 'none', 'manual'].includes(sy);
        const kickFresh = B.lastKickT && (now - B.lastKickT) < Math.max(2500, 240000 / Math.max(40, VJ.S.bpm));
        // (the maker 2026-11-11) no internal clock: the page always follows the player's beat, which moves only with real audio (or a live MIDI clock)
        E.bpm = VJ.S.bpm; E.beat = B.count + B.phase; E.fresh = !!(ext || kickFresh);
        E.audio = !!(VJ.feature('audio') && A.running); E.bass = A.bass || 0; E.hi = A.high || 0; if (A.kick) E.kick = true;
        applyLook(st, clip, win);
        if (st.error === 'not found') st.error = ''; // it was just slow to load
        win.LIVE_frame(now);
        if (clip.clear) st.ctx.clearRect(0, 0, W, H);                             // see-through: black is clear, so layers below show
        st.ctx.drawImage(win.document.getElementById('gl'), 0, 0, W, H);      // copy into our own canvas (the page's canvas lives in another window)
      } catch (e) { if (!st.error) { st.error = String(e.message || e); msg(st, st.error); } }
    }
  });
  VJ.registerSourceType({ label: 'SUBASHTON LIVE (the live visual)', create: () => ({ kind: 'subashton-live', name: 'SUBASHTON LIVE', scene: 0, auto: true, logo: true, speed: 1, loop: true, fit: 'stretch' }) });

  // ---- control tab: scenes, auto story, DROP
  function selClip() { const s = VJ.S.sel; return s && s.type === 'clip' && VJ.S.layers[s.l] ? VJ.S.layers[s.l].clips[s.c] : null; }
  function stOf(clip) { return inst.get(VJ.mediaOf(clip)); }
  function api(clip) { const st = stOf(clip); try { return st && st.frame && st.frame.contentWindow.LIVE_api; } catch (e) { return null; } }
  VJ.registerTab('live', 'SUBASHTON LIVE', (body) => {
    const clip = selClip();
    if (!clip || clip.kind !== 'subashton-live') { body.appendChild(VJ.el('div', 'empty', 'Click a SUBASHTON LIVE tile in the grid to control it. Add one from the Library: "+ SUBASHTON LIVE (the live visual)".')); return; }
    const w = VJ.el('div');
    w.appendChild(VJ.el('div', 'ptitle', 'Scene'));
    const row = VJ.el('div', 'row'); row.style.cssText = 'flex-wrap:wrap;max-width:640px;margin:6px 0 10px';
    SCENES.forEach((n, i) => { const b = VJ.el('button', clip.scene === i ? 'on' : '', n); b.onclick = () => { clip.scene = i; VJ.changed(); const a = api(clip); if (a) a.setScene(i); row.querySelectorAll('button').forEach((x, k) => x.classList.toggle('on', k === i)); }; row.appendChild(b); });
    w.appendChild(row);
    VJ.toggleRow(w, 'Auto story', 'Plays the scenes in order over 16 bars (signal to warp)', () => !!clip.auto, v => { clip.auto = v; const a = api(clip); if (a) a.setAuto(v); });
    VJ.toggleRow(w, 'SUBASHTON logo', 'Shows the logo in the picture', () => clip.logo !== false, v => { clip.logo = v; });
    const chips = (title, items, get, set) => { w.appendChild(VJ.el('div', 'ptitle', title)); const r = VJ.el('div', 'row'); r.style.cssText = 'flex-wrap:wrap;max-width:640px;margin:6px 0 10px';
      items.forEach(([label, val]) => { const b = VJ.el('button', get(val) ? 'on' : '', label); b.onclick = () => { set(val); VJ.changed(); [...r.children].forEach((x, k) => x.classList.toggle('on', get(items[k][1]))); }; r.appendChild(b); });
      w.appendChild(r); };
    chips('Colours', PALS.map(n => [n, n]), v => (clip.palette || 'SUBASHTON') === v, v => { clip.palette = v; });
    chips('Centre', [['Logo', 'LOGO'], ['Star', 'STAR'], ['Third eye', 'EYE'], ['Pyramid', 'PYRAMID'], ['Flower of life', 'FLOWER'], ['Eclipse', 'SUN'], ['Moon', 'MOON'], ['Skull', 'SKULL'], ['Hockey mask', 'MASK'], ['Change with the scene', 'MATCH']], v => (clip.centre || 'LOGO') === v, v => { clip.centre = v; });
    chips('Mirror', [['Off', 0], ['2', 2], ['4', 4], ['6', 6], ['8', 8], ['12', 12]], v => (clip.mirror | 0) === v, v => { clip.mirror = v; });
    w.appendChild(VJ.el('div', 'ptitle', 'Words'));
    const inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = 160; inp.value = clip.words || ''; inp.placeholder = 'Type words here (put / between phrases to swap them every 4 bars)';
    inp.style.cssText = 'width:100%;max-width:640px;margin:6px 0 10px;padding:8px 10px;background:#000;color:#fff;border:1px solid #345;border-radius:8px;font:600 15px Segoe UI';
    inp.oninput = () => { clip.words = inp.value; VJ.changed(); }; inp.onkeydown = e => e.stopPropagation(); w.appendChild(inp);
    chips('Word effects (mix as many as you like)', FX.map(n => [n, n]), v => (clip.fx || ['DECODE']).includes(v), v => { const f = clip.fx || ['DECODE']; clip.fx = f.includes(v) ? f.filter(x => x !== v) : [...f, v]; });
    chips('Words position', [['Top', 'TOP'], ['Middle', 'MIDDLE'], ['Bottom', 'BOTTOM']], v => (clip.textPos || 'BOTTOM') === v, v => { clip.textPos = v; });
    VJ.toggleRow(w, 'Word effects follow the scene', 'Each scene picks the effects that suit it (fire in IGNITION, decode in RAIN...)', () => !!clip.match, v => { clip.match = v; });
    VJ.toggleRow(w, 'Scene colours', 'RAIN and DECODE go matrix green, IGNITION hot, WARP icy', () => clip.sceneCol !== false, v => { clip.sceneCol = v; });
    VJ.toggleRow(w, 'VOORHEES skin (Friday the 13th)', 'His hockey mask in the middle, machete cuts on the snare and a worn VHS tape look. Pick the VOORHEES colours to go with it', () => !!clip.skin, v => { clip.skin = v; if (v) { clip.palette = 'VOORHEES'; clip.sceneCol = false; } });
    VJ.toggleRow(w, 'See-through background', 'Black becomes clear, so this layer can sit on top of your other clips', () => !!clip.clear, v => { clip.clear = v; });
    const d = VJ.el('button', 'accent', 'DROP'); d.style.marginTop = '8px'; d.title = 'The scene you are on goes into its own drop mode: flash, colour swap and a burst of energy'; d.onclick = () => { const a = api(clip); if (a) a.doDrop(); };
    w.appendChild(d); w.appendChild(VJ.el('div', 'hint', 'It follows the beat from your decks (audio input) or the BPM clock. If the SUBASHTON LIVE project is on this PC (C:\\dev\\subashton-live) the newest version is used; otherwise the copy inside the VJ Player.')).style.marginTop = '10px';
    body.appendChild(w);
  });

  /* ---- the standalone SUBASHTON LIVE app, direct link (no window capture) ---- */
  const feed = { bmp: null, ts: 0, frames: 0, busy: false };
  if (window.vjapi && window.vjapi.onLiveFrame) window.vjapi.onLiveFrame((buf) => {
    if (feed.busy) return; feed.busy = true;   // always show the newest frame, never queue them up
    createImageBitmap(new Blob([buf], { type: 'image/jpeg' })).then((b) => { if (feed.bmp) feed.bmp.close(); feed.bmp = b; feed.ts = performance.now(); feed.frames++; }).catch(() => {}).finally(() => { feed.busy = false; });
  });
  const apps = new Map();
  VJ.registerSource('subashton-live-app', {
    label: 'SUBASHTON LIVE app',
    create(clip) { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; apps.set(cv, { ctx: cv.getContext('2d') }); return cv; },
    tick(clip, cv) {
      const a = apps.get(cv); if (!a) return; const g = a.ctx;
      if (feed.bmp && performance.now() - feed.ts < 2500) {
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        const k = Math.min(W / feed.bmp.width, H / feed.bmp.height), dw = feed.bmp.width * k, dh = feed.bmp.height * k;
        g.drawImage(feed.bmp, (W - dw) / 2, (H - dh) / 2, dw, dh);
      } else { msg({ ctx: g }, 'Waiting for the SUBASHTON LIVE app: open it and press SEND TO VJ PLAYER'); }
    }
  });
  VJ.registerSourceType({ label: 'SUBASHTON LIVE app (direct link)', create: () => ({ kind: 'subashton-live-app', name: 'SUBASHTON LIVE app', speed: 1, loop: true, fit: 'contain' }) });
  VJ.liveFeed = feed;
  VJ.subashtonLive = { inst, SCENES };
})();
