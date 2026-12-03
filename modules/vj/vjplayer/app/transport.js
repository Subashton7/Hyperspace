'use strict';
// Transport: DJ-deck style scrub, loops, hot cues, reverse and beat loops for the selected clip.
// Clip fields (persisted on the clip): loopIn, loopOut (seconds), loopOn, cues[8], reverse, beats (existing).
(() => {
  const S = () => VJ.S;
  const FPS = 30;
  const state = { step: '1s', applyAll: false, beatsSync: 4 };
  let ui = null; // { bar, head, region, hIn, hOut, time, cues, loopInfo }

  const isVid = (m) => m instanceof HTMLVideoElement;
  const bpm = () => Math.max(40, S().bpm || 120);
  const beatSec = () => 60 / bpm();
  const selClip = () => { const s = S().sel; if (!s || s.type !== 'clip') return null; const L = S().layers[s.l]; return (L && L.clips[s.c]) || null; };
  const stepSec = () => ({ '1s': 1, '5s': 5, '1beat': beatSec(), '4beats': beatSec() * 4, '1bar': beatSec() * 4 }[state.step] || 1);
  const dur = (m) => (m && isFinite(m.duration) ? m.duration : 0);
  const hasRegion = (c) => c && c.loopOut > c.loopIn;
  const lenOk = (c, m) => hasRegion(c) && dur(m) > 0;

  // targets = the selected clip, or every playing video when "Apply to every playing clip" is on
  function targets() {
    if (state.applyAll) {
      const out = []; const seen = new Set();
      VJ.liveEntries().forEach(e => { if (isVid(e.media) && !seen.has(e.clip.id)) { seen.add(e.clip.id); out.push({ clip: e.clip, m: e.media }); } });
      if (out.length) return out;
    }
    const c = selClip(); if (!c) return [];
    const m = VJ.mediaOf(c); return isVid(m) ? [{ clip: c, m }] : [];
  }
  const applyLoopFlag = (c, m) => { m.loop = !!c.loop && !(c.loopOn && c.loopOut > c.loopIn); };
  const save = () => { VJ.changed(); };
  const clampT = (m, t) => Math.max(0, Math.min(Math.max(0, dur(m) - 0.001), t));
  const seek = (m, t) => { try { m.currentTime = clampT(m, t); } catch (e) {} };
  const each = (fn) => { targets().forEach(fn); save(); paint(true); };

  // ---------------- actions (also exported as VJ.transport for MIDI mapping and tests)
  const A = {
    jump(dir) { each(({ m }) => seek(m, m.currentTime + dir * stepSec())); },
    frame(dir) { each(({ m }) => { m.pause(); seek(m, m.currentTime + dir / FPS); }); },
    playPause() { each(({ clip, m }) => { if (clip.reverse) { setReverse(clip, m, false); return; } if (m.paused) m.play().catch(() => {}); else m.pause(); }); },
    restart() { each(({ clip, m }) => { seek(m, clip.loopOn && clip.loopIn > 0 ? clip.loopIn : 0); if (m.paused && !clip.reverse) m.play().catch(() => {}); }); },
    setIn() { each(({ clip, m }) => { clip.loopIn = m.currentTime; if (!(clip.loopOut > clip.loopIn)) { clip.loopOut = Math.min(dur(m), clip.loopIn + 4 * beatSec()); } applyLoopFlag(clip, m); }); },
    setOut() { each(({ clip, m }) => { clip.loopOut = m.currentTime; if (!(clip.loopIn >= 0) || clip.loopIn >= clip.loopOut) clip.loopIn = Math.max(0, clip.loopOut - 4 * beatSec()); clip.loopOn = true; applyLoopFlag(clip, m); }); },
    loopToggle() {
      each(({ clip, m }) => {
        if (!clip.loopOn && !hasRegion(clip)) { clip.loopIn = m.currentTime; clip.loopOut = Math.min(dur(m), clip.loopIn + beatSec() * 4); }
        clip.loopOn = !clip.loopOn; applyLoopFlag(clip, m);
      });
    },
    exitLoop() { each(({ clip, m }) => { clip.loopOn = false; applyLoopFlag(clip, m); }); },
    halve() { each(({ clip, m }) => { if (!hasRegion(clip)) return; clip.loopOut = clip.loopIn + (clip.loopOut - clip.loopIn) / 2; clip.loopOn = true; applyLoopFlag(clip, m); if (m.currentTime > clip.loopOut) seek(m, clip.loopIn); }); },
    double() { each(({ clip, m }) => { if (!hasRegion(clip)) return; clip.loopOut = Math.min(dur(m) || 1e9, clip.loopIn + (clip.loopOut - clip.loopIn) * 2); clip.loopOn = true; applyLoopFlag(clip, m); }); },
    autoLoop(beats) {
      each(({ clip, m }) => {
        const len = beats * beatSec(); const d = dur(m);
        let a = m.currentTime; if (d && a + len > d) a = Math.max(0, d - len);
        clip.loopIn = a; clip.loopOut = a + len; clip.loopOn = true; applyLoopFlag(clip, m);
        if (m.currentTime < a || m.currentTime > a + len) seek(m, a);
      });
    },
    rollStart(beats) {
      targets().forEach(({ clip, m }) => {
        const len = beats * beatSec(); const rate = m.playbackRate || 1;
        clip._roll = { pos: m.currentTime, t: performance.now(), rate, prev: { i: clip.loopIn, o: clip.loopOut, on: clip.loopOn } };
        clip.loopIn = m.currentTime; clip.loopOut = Math.min(dur(m) || 1e9, m.currentTime + len); clip.loopOn = true; applyLoopFlag(clip, m);
      });
    },
    rollEnd() {
      targets().forEach(({ clip, m }) => {
        const r = clip._roll; if (!r) return;
        clip.loopIn = r.prev.i; clip.loopOut = r.prev.o; clip.loopOn = r.prev.on; applyLoopFlag(clip, m);
        const d = dur(m); let t = r.pos + (performance.now() - r.t) / 1000 * r.rate; if (d) t %= d; seek(m, t); delete clip._roll;
      });
      save(); paint(true);
    },
    reverse(on) { each(({ clip, m }) => setReverse(clip, m, on == null ? !clip.reverse : on)); },
    cueSet(i) { each(({ clip, m }) => { clip.cues = clip.cues || []; clip.cues[i] = m.currentTime; }); renderIfOpen(); },
    cueJump(i) { each(({ clip, m }) => { const t = clip.cues && clip.cues[i]; if (t != null) { seek(m, t); if (m.paused && !clip.reverse) m.play().catch(() => {}); } }); },
    cueClear(i) { each(({ clip }) => { if (clip.cues) clip.cues[i] = null; }); renderIfOpen(); },
    syncBeats(n) { const c = selClip(); if (!c) return; c.beats = n; if (n && !VJ.feature('beatsync')) { const b = document.querySelector('#chips .chip[data-k="beatsync"]'); if (b) b.click(); } save(); renderIfOpen(); },
    seekFraction(f) { each(({ m }) => seek(m, f * dur(m))); }
  };
  function setReverse(clip, m, on) {
    clip.reverse = !!on; m._trnPos = null;
    if (on) m.pause(); else m.play().catch(() => {});
  }

  // ---------------- per-frame work: loop enforcement + reverse emulation
  let last = performance.now(), lastUi = 0;
  VJ.onFrame((now) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const live = VJ.liveEntries();
    for (let i = 0; i < live.length; i++) {
      const { clip, media: m } = live[i];
      if (!isVid(m)) continue;
      m._trnClip = clip;
      if (!m._trnVfc && m.requestVideoFrameCallback) { // frame-accurate loop point
        m._trnVfc = true;
        const cb = () => { const c = m._trnClip; if (c && c.loopOn && c.loopOut > c.loopIn && m.currentTime >= c.loopOut) { try { m.currentTime = c.loopIn; } catch (e) {} } m.requestVideoFrameCallback(cb); };
        m.requestVideoFrameCallback(cb);
      }
      const d = dur(m);
      if (clip.reverse && d) { // reverse is emulated: Chromium can't play with a negative rate, so we step back each frame (a little stuttery)
        if (!m.paused) m.pause();
        const rate = Math.max(0.0625, (clip.speed || 1) * (S().speed || 1));
        const looping = clip.loopOn && clip.loopOut > clip.loopIn;
        const lo = looping ? clip.loopIn : 0, hi = looping ? clip.loopOut : d;
        // keep our own virtual playhead so reverse runs at real speed even while the video is still finishing a seek
        if (m._trnPos == null || (!m.seeking && Math.abs(m._trnPos - m.currentTime) > 0.75)) m._trnPos = m.currentTime;
        m._trnPos -= dt * rate; if (m._trnPos <= lo) m._trnPos = Math.max(lo, hi - 0.04);
        if (!m.seeking) { try { m.currentTime = m._trnPos; } catch (e) {} }
      } else if (clip.loopOn && clip.loopOut > clip.loopIn && m.currentTime >= clip.loopOut) {
        try { m.currentTime = clip.loopIn; } catch (e) {}
      }
    }
    if (now - lastUi >= 33) { lastUi = now; paint(false); }
  });

  // ---------------- UI
  const fmt = (t) => { if (!isFinite(t) || t < 0) t = 0; const m = Math.floor(t / 60); const s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3); };
  function renderIfOpen() { if (ui && document.body.contains(ui.bar)) VJ.renderTab(); }
  function paint(force) {
    if (!ui || !document.body.contains(ui.bar)) return;
    const c = selClip(); if (!c) return; const m = VJ.mediaOf(c); if (!isVid(m)) return;
    const d = dur(m); const f = d ? m.currentTime / d : 0;
    ui.head.style.left = (f * 100) + '%';
    ui.time.textContent = fmt(m.currentTime) + ' / ' + fmt(d) + '   ·   frame ' + Math.round(m.currentTime * FPS) + (m.paused ? '   ·   paused' : '') + (c.reverse ? '   ·   REVERSE' : '');
    const on = hasRegion(c) && d;
    ui.region.style.display = on ? 'block' : 'none'; ui.hIn.style.display = ui.hOut.style.display = on ? 'block' : 'none';
    if (on) {
      ui.region.style.left = (c.loopIn / d * 100) + '%'; ui.region.style.width = ((c.loopOut - c.loopIn) / d * 100) + '%';
      ui.hIn.style.left = (c.loopIn / d * 100) + '%'; ui.hOut.style.left = (c.loopOut / d * 100) + '%';
      ui.region.classList.toggle('trn-on', !!c.loopOn);
    }
    ui.loopInfo.textContent = hasRegion(c) ? ('Loop ' + (c.loopOn ? 'ON' : 'off') + ': ' + fmt(c.loopIn) + ' to ' + fmt(c.loopOut) + '  (' + (c.loopOut - c.loopIn).toFixed(2) + ' s = ' + ((c.loopOut - c.loopIn) / beatSec()).toFixed(2) + ' beats at ' + bpm().toFixed(1) + ' BPM)') : 'No loop set';
  }

  function render(body) {
    ui = null;
    const w = VJ.el('div', 'trn');
    const clip = selClip();
    if (!clip) { w.appendChild(VJ.el('div', 'empty', 'Click a clip in the grid first, then open Transport.')); body.appendChild(w); return; }
    const m = VJ.mediaOf(clip);
    if (!isVid(m)) { w.appendChild(VJ.el('div', 'trn-banner', '"' + clip.name + '" is a ' + (clip.kind === 'image' ? 'picture' : 'generator or live source') + ', so it has no timeline to scrub or loop.')); body.appendChild(w); return; }

    const btn = (label, title, fn, cls) => { const b = VJ.el('button', cls || null, label); b.title = title || ''; b.onclick = fn; return b; };
    const row = (cls) => VJ.el('div', 'trn-row' + (cls ? ' ' + cls : ''));

    // seek bar
    const bar = VJ.el('div', 'trn-bar');
    const region = VJ.el('div', 'trn-region'), hIn = VJ.el('div', 'trn-h trn-in', 'IN'), hOut = VJ.el('div', 'trn-h trn-out', 'OUT'), head = VJ.el('div', 'trn-head');
    const cueMarks = VJ.el('div', 'trn-cuemarks');
    bar.append(region, cueMarks, head, hIn, hOut);
    const frac = (e) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    let drag = null;
    bar.onpointerdown = (e) => { drag = 'seek'; bar.setPointerCapture(e.pointerId); A.seekFraction(frac(e)); };
    bar.onpointermove = (e) => {
      if (!drag) return; const d = dur(m); if (!d) return; const t = frac(e) * d;
      if (drag === 'seek') A.seekFraction(frac(e));
      else if (drag === 'in') { clip.loopIn = Math.min(t, clip.loopOut - 0.02); applyLoopFlag(clip, m); }
      else if (drag === 'out') { clip.loopOut = Math.max(t, clip.loopIn + 0.02); applyLoopFlag(clip, m); }
      paint(true);
    };
    bar.onpointerup = bar.onpointercancel = () => { if (drag && drag !== 'seek') save(); drag = null; };
    hIn.onpointerdown = (e) => { e.stopPropagation(); drag = 'in'; bar.setPointerCapture(e.pointerId); };
    hOut.onpointerdown = (e) => { e.stopPropagation(); drag = 'out'; bar.setPointerCapture(e.pointerId); };
    w.appendChild(bar);
    const time = VJ.el('div', 'trn-time', ''); const loopInfo = VJ.el('div', 'hint', ''); w.append(time, loopInfo);
    (clip.cues || []).forEach((t, i) => { if (t != null && dur(m)) { const k = VJ.el('span', 'trn-cuemark', String(i + 1)); k.style.left = (t / dur(m) * 100) + '%'; cueMarks.appendChild(k); } });

    // transport row
    const r1 = row();
    r1.append(btn('Restart', 'Back to the start (or the loop start)', () => A.restart()),
      btn('◀◀', 'Jump back by the step', () => A.jump(-1)),
      btn('◀|', 'One frame back', () => A.frame(-1)),
      btn('Play / Pause', '', () => A.playPause(), 'accent'),
      btn('|▶', 'One frame forward', () => A.frame(1)),
      btn('▶▶', 'Jump forward by the step', () => A.jump(1)));
    const stepSel = VJ.el('select'); [['1 second', '1s'], ['5 seconds', '5s'], ['1 beat', '1beat'], ['4 beats', '4beats'], ['1 bar', '1bar']].forEach(([t, v]) => { const o = VJ.el('option', null, t); o.value = v; stepSel.appendChild(o); });
    stepSel.value = state.step; stepSel.onchange = () => { state.step = stepSel.value; }; stepSel.title = 'Jump step';
    const rev = btn('Reverse', 'Plays backwards. Emulated by stepping back every frame, so it looks a little stuttery.', () => { A.reverse(); rev.classList.toggle('on', !!clip.reverse); }); rev.classList.toggle('on', !!clip.reverse);
    r1.append(stepSel, rev); w.appendChild(r1);

    // loop row
    w.appendChild(VJ.el('div', 'ptitle trn-t', 'Loop'));
    const r2 = row();
    const loopBtn = btn('LOOP', 'Loop on / off', () => { A.loopToggle(); loopBtn.classList.toggle('on', !!clip.loopOn); }); loopBtn.classList.toggle('on', !!clip.loopOn);
    r2.append(btn('IN', 'Set the loop start here', () => A.setIn()), btn('OUT', 'Set the loop end here and start looping', () => { A.setOut(); loopBtn.classList.toggle('on', !!clip.loopOn); }), loopBtn,
      btn('Exit loop', 'Stop looping and keep playing', () => { A.exitLoop(); loopBtn.classList.remove('on'); }), btn('÷2', 'Halve the loop', () => A.halve()), btn('×2', 'Double the loop', () => A.double()));
    w.appendChild(r2);
    const r3 = row(); r3.appendChild(VJ.el('span', 'trn-lbl', 'Beat loop'));
    [[0.25, '1/4'], [0.5, '1/2'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16']].forEach(([n, t]) => r3.appendChild(btn(t, 'Loop ' + t + ' beat(s) from here, at the tempo heard from the decks', () => { A.autoLoop(n); loopBtn.classList.add('on'); })));
    w.appendChild(r3);
    const r4 = row(); r4.appendChild(VJ.el('span', 'trn-lbl', 'Loop roll (hold)'));
    [[0.25, '1/4'], [0.5, '1/2'], [1, '1'], [2, '2']].forEach(([n, t]) => { const b = btn(t, 'Hold to loop; let go and the clip carries on from where it would have been', () => {}); b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); A.rollStart(n); b.classList.add('on'); }; b.onpointerup = b.onpointercancel = () => { A.rollEnd(); b.classList.remove('on'); }; r4.appendChild(b); });
    w.appendChild(r4);

    // hot cues
    w.appendChild(VJ.el('div', 'ptitle trn-t', 'Hot cues'));
    const r5 = row('trn-cues');
    for (let i = 0; i < 8; i++) {
      const has = clip.cues && clip.cues[i] != null;
      const b = VJ.el('button', 'trn-cue' + (has ? ' set' : ''), String(i + 1)); b.title = has ? ('Cue ' + (i + 1) + ' at ' + fmt(clip.cues[i]) + ' · click jumps · shift-click sets here · right-click clears') : 'Empty · click sets it here · shift-click sets it here';
      b.onclick = (e) => { if (e.shiftKey || !(clip.cues && clip.cues[i] != null)) A.cueSet(i); else A.cueJump(i); };
      b.oncontextmenu = (e) => { e.preventDefault(); A.cueClear(i); };
      r5.appendChild(b);
    }
    w.appendChild(r5);

    // speed + beat sync + apply to all
    w.appendChild(VJ.el('div', 'ptitle trn-t', 'Speed and sync'));
    const sp = VJ.el('div'); VJ.slider(sp, 'Speed', 0.1, 4, 0.05, () => clip.speed || 1, v => { clip.speed = v; }, v => v.toFixed(2) + '×', 'trn|speed'); w.appendChild(sp);
    const r6 = row(); r6.appendChild(VJ.el('span', 'trn-lbl', 'Sync to beat'));
    const nSel = VJ.el('select'); [1, 2, 4, 8, 16, 32].forEach(n => { const o = VJ.el('option', null, n + ' beats'); o.value = n; nSel.appendChild(o); }); nSel.value = clip.beats > 0 ? clip.beats : state.beatsSync; nSel.onchange = () => { state.beatsSync = +nSel.value; if (clip.beats > 0) A.syncBeats(state.beatsSync); };
    const sb = btn(clip.beats > 0 ? 'Synced: ' + clip.beats + ' beats (click to turn off)' : 'Make the clip last exactly N beats', 'The whole clip is stretched so it plays in exactly this many beats at the detected tempo', () => A.syncBeats(clip.beats > 0 ? 0 : +nSel.value)); sb.classList.toggle('on', clip.beats > 0);
    r6.append(nSel, sb); w.appendChild(r6);
    VJ.toggleRow(w, 'Apply to every playing clip', 'Jump, loop and cue buttons act on all playing videos instead of just this clip', () => state.applyAll, v => { state.applyAll = v; });
    w.appendChild(VJ.el('div', 'hint', 'Drag on the bar to scrub forwards or backwards. Drag the IN / OUT handles to move the loop. Beat loops use the tempo heard from your decks. Note: a clip with "Make the clip last exactly N beats" on is stretched in speed, so loops keep their beat length.'));

    body.appendChild(w);
    ui = { bar, head, region, hIn, hOut, time, loopInfo };
    paint(true);
  }

  VJ.registerTab('trn', 'Transport', render);
  VJ.transport = A;
})();
