'use strict';
// Tempo sync with Ableton Live (or any DAW / drum machine) by MIDI clock.
// Ableton Link itself is NOT available in this build (see the Sync tab for why); MIDI clock is the dependable route.
// (2026-11-15) OSC over UDP: rkbx_link (Rekordbox on this laptop) and Beat Link Trigger (real CDJs) drive the same beat clock.
(() => {
  const S = () => VJ.S;
  const PPQN = 24;
  let access = null, input = null, midiStatus = 'MIDI not started';
  let ticks = [], tickCount = 0, running = true, lastMsg = 0, lastBpmPush = 0, wasManaged = false, lastTickT = 0;
  let inputs = [];

  function cfg() { const st = S(); if (!st.sync) st.sync = { source: 'audio', midiIn: '', prevAuto: true }; if (!st.sync.osc) st.sync.osc = { port: 4460, deck: 'master', lan: false }; return st.sync; }

  // ---- pure math (exposed for tests)
  function bpmFromTicks(ts) {
    if (!ts || ts.length < 12) return 0;
    const span = ts[ts.length - 1] - ts[0];
    if (span <= 0) return 0;
    const bpm = 60000 * (ts.length - 1) / (span * PPQN);
    return bpm >= 30 && bpm <= 300 ? bpm : 0;
  }
  function wrapErr(e) { return e - Math.round(e); }

  function handleClock(bytes, now) {
    if (cfg().source !== 'midi') return;
    const b = bytes[0];
    now = now == null ? performance.now() : now;
    if (b === 0xF8) {
      lastMsg = now;
      if (lastTickT && now - lastTickT > 400) { ticks = []; }          // clock was paused: restart the tempo window
      lastTickT = now;
      ticks.push(now); if (ticks.length > 2 * PPQN) ticks.shift();
      if (!running && ticks.length > PPQN) running = true;             // ticks keep coming after Stop: treat as running again
      const bpm = bpmFromTicks(ticks);
      if (bpm) {
        const st = S();
        st.bpm = Math.abs(bpm - st.bpm) > 5 ? bpm : st.bpm + (bpm - st.bpm) * 0.25;
        if (now - lastBpmPush > 300) { lastBpmPush = now; const i = document.getElementById('bpm'); if (i && document.activeElement !== i) i.value = st.bpm.toFixed(1); }
      }
      if (running) {
        VJ.beat.extAt = now;                     // a real clock is arriving: the beat clock may follow it (app.js stepBeat)
        tickCount++;
        const target = (tickCount % PPQN) / PPQN;
        const err = wrapErr(target - VJ.beat.phase);
        if (Math.abs(err) > 0.15) VJ.beat.phase = target < 0.5 / PPQN ? 0.9999 : target; // snap (0.9999 lets the free-run fire the beat)
        else VJ.beat.phase += err * 0.3;
        if (VJ.beat.phase < 0) VJ.beat.phase += 1;
      }
    } else if (b === 0xFA) {                       // Start: next beat is the top of a bar
      lastMsg = now; running = true; tickCount = 0; ticks = []; lastTickT = 0;
      VJ.beat.phase = 0.9999; VJ.beat.count = Math.ceil((VJ.beat.count + 1) / 4) * 4 - 1;
    } else if (b === 0xFB) { lastMsg = now; running = true; }
    else if (b === 0xFC) { lastMsg = now; running = false; }
    else if (b === 0xF2 && bytes.length >= 3) {    // Song position (16th notes)
      lastMsg = now; const pos = bytes[1] | (bytes[2] << 7);
      tickCount = pos * 6; VJ.beat.count = Math.max(0, Math.floor(pos / 4) - 1);
    }
  }

  // ---- OSC (rkbx_link / Beat Link Trigger / Resolume-style taps / plain /bpm /beat /phase)
  // Formats understood (addresses are case-insensitive):
  //   rkbx_link  /<deck>/bpm/current f, /<deck>/beat/subdiv/1 f (0-1 ramp each beat = phase), /<deck>/beat/subdiv/4 f (0-1 each bar),
  //              /<deck>/beat/trigger/1 f (1.0 on each beat). <deck> = master or 1-4 (Sync tab picks one). Its default target is 127.0.0.1:4460.
  //   Beat Link Trigger (the user writes a beat expression; Chromatik/LX style): /lx/tempo/beat i (beat-within-bar 1-4), /lx/tempo/setBPM f.
  //   Resolume-style taps: /composition/tempocontroller/tempotap, /playbackcontroller/tap (one per beat).
  //   Plain: /bpm or /tempo f, /beat [i beat-in-bar], /phase f (0-1), also under /vj/...
  const osc = { msgs: 0, lastT: 0, lastAddr: '', from: '', format: '', bpmAt: 0, phaseAt: 0, taps: [], barBeat: 0, status: 'OSC is off', net: null, bound: false };
  function lockPhase(target, now) {                // continuous phase (0-1 within the beat) from the sender
    const B = VJ.beat; B.extAt = now; B.hold = false;
    if (target < B.phase - 0.5) { B.phase = 0.9999; return; }      // sender already wrapped: let the clock fire this beat now
    const err = wrapErr(target - B.phase);
    let p = B.phase + (Math.abs(err) > 0.15 ? err : err * 0.3);
    if (p < 0) p = 0;                              // we fired a hair early: wait at the beat instead of going back over it (no double beat)
    B.phase = Math.min(0.9999, p);
  }
  function alignBar(barBeat) {                     // make beat count % 4 match the sender's beat-in-bar (0-3), forward only
    const B = VJ.beat, d = ((barBeat - (B.count % 4)) % 4 + 4) % 4;
    if (d) B.count += d;
  }
  function onsetBeat(now, barBeat) {               // one message per beat (BLT beat expression, taps, rkbx trigger)
    const B = VJ.beat; B.extAt = now; B.hold = true;   // hold: stepBeat waits for this message instead of firing beats on its own
    if (B.phase < 0.25) {                          // our clock fired this beat a moment ago (a late message): just pull it in
      B.phase *= 0.5; if (barBeat != null) alignBar(barBeat);
    } else {                                       // fire it now (stepBeat fires on the next frame)
      B.phase = 1; B.onsetDue = true; if (barBeat != null) alignBar(((barBeat - 1) % 4 + 4) % 4);
    }
    if (osc.taps.length && now - osc.taps[osc.taps.length - 1] > 2000) osc.taps = [];   // after a pause, start the tempo guess again
    osc.taps.push(now); if (osc.taps.length > 6) osc.taps.shift();
    if (now - osc.bpmAt > 2000 && osc.taps.length >= 3) {          // nobody sends a tempo: work it out from the beat gaps
      const g = []; for (let i = 1; i < osc.taps.length; i++) g.push(osc.taps[i] - osc.taps[i - 1]);
      g.sort((a, b) => a - b); const med = g[g.length >> 1];
      if (med > 200 && med < 2000) setBpm(60000 / med, now, true);
    }
  }
  function setBpm(bpm, now, fromTaps) {
    if (!(bpm >= 30 && bpm <= 300)) return;
    const st = S(); st.bpm = (!fromTaps || Math.abs(bpm - st.bpm) > 3) ? bpm : st.bpm + (bpm - st.bpm) * 0.3;
    if (!fromTaps) osc.bpmAt = now;
    if (now - lastBpmPush > 300) { lastBpmPush = now; const i = document.getElementById('bpm'); if (i && document.activeElement !== i) i.value = st.bpm.toFixed(1); }
  }
  const num = (v) => { const x = Number(v && v[0]); return isFinite(x) ? x : NaN; };
  const frac1 = (x) => ((x % 1) + 1) % 1;
  function handleOsc(m, now) {                     // m = { a: address, v: [args], from }; returns true when it was understood
    if (cfg().source !== 'osc') return false;
    now = now == null ? performance.now() : now;
    const a = String(m.a || '').toLowerCase(), v = m.v || [];
    osc.msgs++; osc.lastT = now; osc.lastAddr = m.a; if (m.from) osc.from = m.from;
    const want = String(cfg().osc.deck || 'master').toLowerCase();
    const r = /^\/(master|[1-4])\/(bpm\/current|beat\/subdiv\/1|beat\/subdiv\/4|beat\/trigger\/1)$/.exec(a);
    if (r) {
      if (r[1] !== want) return true;              // another deck: ignore (still counts as traffic)
      osc.format = 'rkbx_link (' + (want === 'master' ? 'master deck' : 'deck ' + want) + ')';
      const x = num(v); if (isNaN(x)) return true;
      const phaseLive = now - osc.phaseAt < 500;
      if (r[2] === 'bpm/current') setBpm(x, now);
      else if (r[2] === 'beat/subdiv/1') { osc.phaseAt = now; lockPhase(frac1(x), now); }
      else if (r[2] === 'beat/subdiv/4') {
        const q = frac1(x) * 4, bb = Math.floor(q), f = q - bb;
        osc.barBeat = bb + 1;
        if (phaseLive) { if (f > 0.1 && f < 0.9) alignBar(bb); }    // not near a beat edge
        else { lockPhase(f, now); if (f > 0.1 && f < 0.9) alignBar(bb); }   // subdiv/1 switched off in rkbx_link: use the bar ramp
      }
      else if (r[2] === 'beat/trigger/1') { if (x > 0.5 && !phaseLive) onsetBeat(now, null); }
      return true;
    }
    if (a === '/lx/tempo/setbpm' || a === '/bpm' || a === '/tempo' || a === '/vj/bpm' || a === '/vj/tempo') {
      if (!osc.format || osc.format.startsWith('plain')) osc.format = a.startsWith('/lx') ? 'Beat Link Trigger (LX style)' : 'plain /bpm';
      setBpm(num(v), now); return true;
    }
    if (a === '/lx/tempo/beat' || a === '/beat' || a === '/vj/beat') {
      osc.format = a.startsWith('/lx') ? 'Beat Link Trigger (LX style)' : 'plain /beat';
      const x = num(v); let bb = null;
      if (!isNaN(x) && x >= 1 && x <= 4 && Math.floor(x) === x) { bb = x - 1; osc.barBeat = x; }  // beat-within-bar 1-4
      else if (!isNaN(x) && x <= 0) return true;                                                // release / zero = not a beat
      onsetBeat(now, bb); return true;
    }
    if (a === '/composition/tempocontroller/tempotap' || a === '/playbackcontroller/tap') {
      osc.format = 'tempo taps'; const x = num(v);
      if (isNaN(x) || x > 0.5) onsetBeat(now, null); return true;
    }
    if (a === '/phase' || a === '/vj/phase') { osc.format = 'plain /phase'; const x = num(v); if (!isNaN(x)) lockPhase(frac1(x), now); return true; }
    return false;
  }
  function oscNetLabel() {
    const n = osc.net; if (cfg().source !== 'osc') return 'OSC is off';
    if (!n) return 'OSC starting…';
    if (n.error) return 'OSC NOT listening: ' + n.error;
    return n.on ? 'OSC listening on ' + (n.host === '0.0.0.0' ? 'all network cards' : 'this computer only (127.0.0.1)') + ', port ' + n.port : 'OSC not listening';
  }
  async function openOsc() {
    const api = window.vjapi; if (!api || !api.oscStart) { osc.net = { error: 'needs the desktop app' }; return; }
    if (!osc.bound) { osc.bound = true; api.onOsc((list) => { const now = performance.now(); for (const m of list) { try { handleOsc(m, now); } catch (e) {} } }); }
    const o = cfg().osc; osc.net = null;
    try { osc.net = await api.oscStart({ port: o.port, lan: !!o.lan }); } catch (e) { osc.net = { error: String(e && e.message || e) }; }
    if (cfg().source !== 'osc') closeOsc();        // switched away while it was starting
    refreshUI(true);
  }
  function closeOsc() { const api = window.vjapi; if (osc.net && api && api.oscStop) { try { api.oscStop(); } catch (e) {} } osc.net = null; }

  // ---- source switching (clock overrides audio auto-BPM; restore when going back)
  function applySource(initial) {
    const c = cfg();
    if (c.source === 'audio') {
      if (wasManaged) { S().audioIn.autoBpm = c.prevAuto !== false; wasManaged = false; }
    } else {
      if (!wasManaged && !initial) { c.prevAuto = S().audioIn.autoBpm; }
      wasManaged = true; S().audioIn.autoBpm = false;
    }
    if (c.source === 'midi') openMidi(); else closeInput();
    if (c.source === 'osc') openOsc(); else closeOsc();
  }
  function setSource(src) { cfg().source = src; applySource(false); VJ.changed(); refreshUI(true); }

  // ---- Web MIDI
  async function openMidi() {
    if (!navigator.requestMIDIAccess) { midiStatus = 'This app cannot use MIDI here.'; return; }
    try {
      if (!access) {
        access = await navigator.requestMIDIAccess({ sysex: false });
        access.onstatechange = () => { scan(); if (cfg().source === 'midi') bind(); refreshUI(true); };
      }
      scan(); bind();
    } catch (e) { midiStatus = 'MIDI is blocked or unavailable: ' + (e && e.message ? e.message : e); }
    refreshUI(true);
  }
  function scan() { inputs = access ? [...access.inputs.values()] : []; }
  function bind() {
    closeInput();
    const c = cfg(); const want = c.midiIn;
    let pick = inputs.find(i => i.id === want) || inputs.find(i => i.name === c.midiInName) || null;
    if (!pick && !want) pick = inputs.find(i => /loop|ableton|live/i.test(i.name)) || null;
    if (!pick) { midiStatus = inputs.length ? 'Pick a MIDI input below.' : 'No MIDI inputs found. Plug in a device or create a loopMIDI port.'; return; }
    input = pick; c.midiIn = pick.id; c.midiInName = pick.name;
    pick.onmidimessage = (e) => handleClock(e.data, e.timeStamp);
    midiStatus = 'Listening for clock on: ' + pick.name;
  }
  function closeInput() { if (input) { try { input.onmidimessage = null; } catch (e) {} input = null; } }

  // ---- tab
  let ui = null;
  function refreshUI(rebuild) { if (rebuild && ui && ui.body && document.body.contains(ui.body)) VJ.renderTab(); }
  function render(body) {
    const c = cfg();
    const w = VJ.el('div', 'lnk');
    w.appendChild(VJ.el('div', 'ptitle', 'Where does the tempo come from?'));
    const row = VJ.el('div', 'row'); row.style.cssText = 'max-width:760px;margin:6px 0 10px';
    [['audio', 'Audio (default)'], ['midi', 'MIDI clock (Ableton)'], ['osc', 'OSC (rkbx_link / CDJs)'], ['none', 'Manual / tap']].forEach(([k, t]) => {
      const b = VJ.el('button', c.source === k ? 'on' : '', t); b.onclick = () => setSource(k); row.appendChild(b);
    });
    const lk = VJ.el('button', '', 'Ableton Link'); lk.disabled = true; lk.style.opacity = '.45'; lk.title = 'Not available in this build'; row.appendChild(lk);
    w.appendChild(row);
    const why = VJ.el('div', 'hint', 'Ableton Link is not in this build: its Node add-on has to be compiled from source (needs Visual Studio C++ tools) and has no ready-made version for this app, so it is switched off rather than faked (checked again 2026-11-15: abletonlink, @ktamas77/abletonlink, aalink, abletonlink-addon and @mirage-xr/node-abletonlink all compile with node-gyp on install; none is pure JS or ships a ready Windows build). MIDI clock gives the same tempo and beat lock from Ableton; rkbx_link and Beat Link Trigger can use OSC instead of Link.');
    why.style.cssText = 'max-width:760px;margin-bottom:10px'; w.appendChild(why);
    if (c.source === 'midi') {
      const r2 = VJ.el('div', 'row'); r2.style.cssText = 'max-width:620px;margin-bottom:8px';
      const sel = VJ.el('select'); sel.style.flex = '2';
      const o0 = VJ.el('option', null, inputs.length ? 'Choose a MIDI input…' : 'No MIDI inputs found'); o0.value = ''; sel.appendChild(o0);
      inputs.forEach(i => { const o = VJ.el('option', null, i.name || i.id); o.value = i.id; sel.appendChild(o); });
      sel.value = c.midiIn || '';
      sel.onchange = () => { c.midiIn = sel.value; VJ.changed(); bind(); refreshUI(true); };
      const rs = VJ.el('button', null, 'Rescan'); rs.onclick = () => openMidi();
      r2.append(sel, rs); w.appendChild(r2);
    }
    if (c.source === 'osc') {
      const o = c.osc, r3 = VJ.el('div', 'row'); r3.style.cssText = 'max-width:760px;margin-bottom:8px;align-items:center;gap:6px';
      const pl = VJ.el('span', 'hint', 'Port'); const pi = VJ.el('input'); pi.type = 'number'; pi.min = 1024; pi.max = 65535; pi.value = o.port; pi.style.width = '90px';
      pi.onchange = () => { const p = pi.value | 0; if (p >= 1024 && p <= 65535) { o.port = p; VJ.changed(); openOsc(); } else pi.value = o.port; };
      const dl = VJ.el('span', 'hint', 'Deck'); const ds = VJ.el('select');
      [['master', 'Master deck'], ['1', 'Deck 1'], ['2', 'Deck 2'], ['3', 'Deck 3'], ['4', 'Deck 4']].forEach(([k, t]) => { const op = VJ.el('option', null, t); op.value = k; ds.appendChild(op); });
      ds.value = o.deck || 'master'; ds.onchange = () => { o.deck = ds.value; VJ.changed(); };
      const lb = VJ.el('button', o.lan ? 'on' : '', o.lan ? 'Other computers: ON' : 'Other computers: OFF');
      lb.title = 'Turn on only when the OSC sender runs on another computer. Windows Firewall asks once the first time.';
      lb.onclick = () => { o.lan = !o.lan; VJ.changed(); openOsc(); };
      r3.append(pl, pi, dl, ds, lb); w.appendChild(r3);
    }
    const st = VJ.el('div', 'hint', c.source === 'osc' ? oscNetLabel() : midiStatus); st.style.marginBottom = '6px';
    const info = VJ.el('div', 'lnk-info', ''); const bar = VJ.el('div', 'lnk-bar'); const fill = VJ.el('div', 'lnk-fill'); bar.appendChild(fill);
    w.append(st, info, bar);
    const g = VJ.el('div', 'hint');
    g.style.cssText = 'max-width:760px;margin-top:12px;line-height:1.5';
    g.innerHTML = '<b>Set up in Ableton Live</b> (about 2 minutes):<br>1. Install <i>loopMIDI</i> (free) and create a port, for example "VJ clock".<br>2. In Live: Preferences → Link, Tempo &amp; MIDI → under MIDI Ports find that port → turn <b>Sync</b> ON for its <b>Output</b>.<br>3. Here: choose <b>MIDI clock (Ableton)</b> and pick the same port. Press play in Live: the tempo and the beat follow it.<br>Using a hardware mixer or drum machine instead? Pick its MIDI port; anything that sends MIDI clock works.<br>While MIDI clock is on, the audio auto-tempo is paused; it comes back when you switch to Audio.';
    if (c.source === 'osc') g.innerHTML = '<b>OSC tempo from the decks</b><br><b>rkbx_link</b> (Rekordbox on this laptop): turn on OSC in its config; it sends to 127.0.0.1:4460 by default, which is this port. It sends BPM, beat phase and bar for the master deck (or pick a deck above).<br><b>Beat Link Trigger</b> (real CDJs on a network cable): in a trigger, Setup expression <code>(swap! locals assoc :vj (osc/osc-client "localhost" 4460))</code>, Beat expression <code>(when trigger-active? (osc/osc-send (:vj @locals) "/lx/tempo/beat" beat-within-bar) (osc/osc-send (:vj @locals) "/lx/tempo/setBPM" effective-tempo))</code>.<br>Also understood: Resolume tap messages and plain <code>/bpm</code>, <code>/beat</code>, <code>/phase</code>. When no OSC arrives for 2-3 beats, beats come from the audio input again.';
    w.appendChild(g);
    if (VJ.setFollow) VJ.setFollow.render(w);   // SET panel (setfollow.js): follow a DJ Set Prep set
    body.appendChild(w);
    ui = { body: w, info, fill, st };
  }
  VJ.onFrame((now) => {
    if (!ui || !document.body.contains(ui.body)) return;
    const c = cfg();
    if (c.source === 'osc') {
      const ago = osc.lastT ? (performance.now() - osc.lastT) / 1000 : null, B = VJ.beat;
      const live = B.extAt && performance.now() - B.extAt < Math.max(1000, 150000 / Math.max(40, S().bpm));
      ui.info.textContent = 'Tempo ' + S().bpm.toFixed(1) + ' BPM · ' + (ago == null ? 'no OSC received yet' : (ago < 1 ? 'OSC live' : 'last OSC ' + ago.toFixed(1) + ' s ago')) + ' · ' + osc.msgs + ' messages' + (osc.from ? ' from ' + osc.from : '') + (osc.format ? ' · ' + osc.format : '') + ' · beats ' + (live ? 'FOLLOWING OSC' : 'from audio') + (osc.barBeat ? ' · beat ' + osc.barBeat + ' of 4' : '') + (osc.lastAddr ? ' · last ' + osc.lastAddr : '');
      ui.st.textContent = oscNetLabel();
      ui.fill.style.width = (VJ.beat.phase * 100).toFixed(0) + '%';
      return;
    }
    if (c.source === 'midi') {
      const ago = lastMsg ? ((performance.now() - lastMsg) / 1000) : null;
      ui.info.textContent = 'Tempo ' + S().bpm.toFixed(1) + ' BPM · ' + (ago == null ? 'no clock received yet' : (ago < 1 ? 'clock live' : 'last clock message ' + ago.toFixed(1) + ' s ago')) + ' · ' + (running ? 'running' : 'stopped');
    } else ui.info.textContent = 'Tempo ' + S().bpm.toFixed(1) + ' BPM · source: ' + (c.source === 'audio' ? 'audio' : 'manual');
    ui.fill.style.width = (VJ.beat.phase * 100).toFixed(0) + '%';
    ui.st.textContent = midiStatus;
  });

  VJ.registerTab('sync', 'Sync', render);
  VJ.sync = { handleClock, handleOsc, setSource, bpmFromTicks, applySource, oscState: osc, oscNetLabel, get running() { return running; }, get lastMsg() { return lastMsg; } };
  VJ.on('load', () => { cfg(); applySource(true); });
  cfg(); applySource(true);
})();
