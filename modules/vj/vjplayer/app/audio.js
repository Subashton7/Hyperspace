'use strict';
// Audio input + beat detection. Plug your decks/mixer into the audio interface, pick that input here.
// Nothing is played back through the laptop (no echo, no feedback): we only listen.
(() => {
  const A = VJ.audio;
  const S = () => VJ.S;
  let stream = null, srcNode = null, gainNode = null, analyser = null, freq = null, running = false;
  const SR_BIN = () => (A.ctx ? A.ctx.sampleRate : 48000) / (analyser ? analyser.fftSize : 2048);
  let devices = [];
  let status = 'Not listening';

  // ---- analysis state
  let prevBass = 0, fluxHist = [], lastKick = 0, kickTimes = [];
  const smooth = { bass: 0, mid: 0, high: 0, level: 0 };
  let lastBpmPush = 0;
  // ---- drops / breakdowns
  const sect = { breakdown: false, t0: 0, ref: 0, last: 0 };
  let flash = 0, dimmed = null;
  A.section = 'normal';
  function sectionLogic(now) {
    const dt = sect.last ? Math.min(200, now - sect.last) : 16; sect.last = now;
    sect.ref = Math.max(A.bass, sect.ref * Math.pow(0.97, dt / 1000));
    const beatMs = 60000 / S().bpm;
    const sinceKick = lastKick ? now - lastKick : 0;
    if (!sect.breakdown) {
      if (lastKick && sinceKick > beatMs * 4 && A.bass < sect.ref * 0.45 && A.level > 0.02) {
        sect.breakdown = true; sect.t0 = now; A.section = 'breakdown'; VJ.emit('breakdown');
        if (S().audioIn.dropDim) { dimmed = S().master; S().master = Math.min(S().master, 0.4); }
      }
    } else if (A.kick && now - sect.t0 > beatMs * 3.5) {
      sect.breakdown = false; A.section = 'drop'; A.dropAt = now; VJ.emit('drop');
      if (dimmed != null) { S().master = dimmed; dimmed = null; }
      if (S().audioIn.dropFlash !== false) flash = 0.85;
      if (S().audioIn.dropFire) fireNewClips();
      setTimeout(() => { if (A.section === 'drop') A.section = 'normal'; }, 4000);
    }
  }
  function fireNewClips() {
    S().layers.forEach((L, l) => {
      if (L.bypass) return;
      const idx = L.clips.map((c, i) => c ? i : -1).filter(i => i >= 0 && i !== L.active);
      if (idx.length) VJ.trigger(l, idx[Math.floor(Math.random() * idx.length)]);
    });
  }
  VJ.registerDraw((g, W, H) => { if (flash > 0.01) { g.save(); g.globalAlpha = flash; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.restore(); flash *= 0.86; } });

  async function listDevices() {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      devices = all.filter(d => d.kind === 'audioinput');
    } catch (e) { devices = []; }
    return devices;
  }

  function attach(node) { // exposed: any AudioNode can feed the analyser (used by tests too)
    if (!A.ctx) A.ctx = new AudioContext({ latencyHint: 'interactive' });
    if (A.ctx.state === 'suspended') A.ctx.resume();
    detach(true);
    gainNode = A.ctx.createGain(); gainNode.gain.value = S().audioIn.gain;
    analyser = A.ctx.createAnalyser(); analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.4; analyser.minDecibels = -75; analyser.maxDecibels = -15;
    freq = new Uint8Array(analyser.frequencyBinCount);
    node.connect(gainNode); gainNode.connect(analyser); // deliberately NOT connected to speakers
    A.node = gainNode; A.analyser = analyser; srcNode = node; running = true; A.running = true;
  }
  function detach(keepCtx) {
    try { if (srcNode) srcNode.disconnect(); if (gainNode) gainNode.disconnect(); } catch (e) {}
    srcNode = null; running = false; A.running = false; A.kick = false;
    A.bass = A.mid = A.high = A.level = 0;
    if (!keepCtx) A.node = null;
  }

  // ---- plug and play: an audio interface that gets plugged in is picked up and listened to straight away,
  // an unplugged one is waited for and reconnects by itself, and HYPERSPACE's mic switch is respected.
  const INTERFACE = /scarlett|focusrite|umc|behringer|audient|presonus|motu|m-audio|steinberg|\bur\d|komplete|traktor|native instruments|pioneer|alphatheta|ddj|djm|xdj|cdj|opus|rane|denon|numark|reloop|allen|xone|roland|tascam|\bssl\b|arturia|mackie|zoom|line ?in|blineb|rec out|usb audio codec|usb audio|audio interface|xlr/i;
  const NOT_INTERFACE = /webcam|camera|c9[0-9]{2}|brio|microphone array|headset|hands-?free|stereo mix|virtual|nvidia broadcast|steam streaming|oculus|bluetooth/i;
  const isInterface = (d) => !!d && !!d.label && INTERFACE.test(d.label) && !NOT_INTERFACE.test(d.label);
  const real = (d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications';
  let waiting = false, retryTimer = 0, starting = false;
  function toast(msg) {
    let t = document.getElementById('aud-toast');
    if (!t) { t = document.createElement('div'); t.id = 'aud-toast'; t.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:9999;max-width:440px;background:#0f1d14;border:1px solid #35e08a;color:#d7f5e2;padding:9px 13px;border-radius:6px;font:13px Segoe UI;box-shadow:0 4px 18px #0008;pointer-events:none;transition:opacity .4s'; document.body.appendChild(t); }
    t.textContent = msg; t.style.opacity = '1'; clearTimeout(t._h); t._h = setTimeout(() => { t.style.opacity = '0'; }, 6000);
  }
  function wait(why) { waiting = true; running = false; A.running = false; status = why; refreshUI(); }
  async function start(opts = {}) {
    if (starting) return; starting = true;
    clearTimeout(retryTimer);
    try {
      status = 'Starting\u2026'; refreshUI();
      if (!opts.auto) S().audioIn.userOff = false;
      S().audioIn.on = true;
      await listDevices();
      const want = S().audioIn.deviceLabel;
      let dev = want ? devices.find(d => d.label === want) : devices.find(d => d.deviceId === S().audioIn.deviceId);
      if (!dev && want && devices.some(d => d.label)) { // the remembered interface is not plugged in: use another interface if there is one, else wait for it
        dev = devices.find(isInterface);
        if (!dev) { if (stream) { stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; } detach(true); wait('Waiting for ' + want + ' \u2014 plug it in and the visuals pick it up by themselves'); VJ.changed(); return; }
      }
      const id = dev ? dev.deviceId : (S().audioIn.deviceId || '');
      if (stream) { stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 8 } } // every input channel is heard (decks on inputs 3-4 too)
      });
      await listDevices();
      if (!A.ctx) A.ctx = new AudioContext({ latencyHint: 'interactive' });
      attach(A.ctx.createMediaStreamSource(stream));
      waiting = false;
      const t = stream.getAudioTracks()[0];
      if (t) {
        const st = t.getSettings ? t.getSettings() : {};
        if (t.label) S().audioIn.deviceLabel = t.label;
        if (st.deviceId) S().audioIn.deviceId = st.deviceId;
        t.onended = () => { if (S().audioIn.on) { detach(true); wait('Audio input unplugged \u2014 it reconnects by itself when you plug it back in'); toast('Audio input unplugged. Plug it back in and the visuals follow the music again.'); } };
      }
      VJ.changed();
      status = 'Listening to: ' + (t && t.label ? t.label : 'input');
    } catch (e) {
      const blocked = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      if (blocked && window.vjapi && window.vjapi.inHyperspace) { wait('HYPERSPACE\u2019s mic switch is off. Turn it on and the visuals start following the music (checked every few seconds).'); retryTimer = setTimeout(() => { if (S().audioIn.on && !running) start({ auto: true }); }, 4000); }
      else if (e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError')) wait('That audio input is not plugged in \u2014 waiting for it');
      else { status = 'Could not open that input: ' + (e && e.message ? e.message : e); running = false; A.running = false; waiting = false; }
    } finally { starting = false; refreshUI(); }
  }
  function stop() {
    clearTimeout(retryTimer); waiting = false;
    if (stream) { stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; }
    detach(false); S().audioIn.on = false; S().audioIn.userOff = true; VJ.changed(); status = 'Not listening'; refreshUI();
  }
  let known = null; // device ids seen before the last change
  async function onDevicesChanged() {
    const before = known; await listDevices(); known = new Set(devices.filter(real).map(d => d.deviceId));
    if (!before) return;
    const added = devices.filter(d => real(d) && !before.has(d.deviceId) && (!d.label || !NOT_INTERFACE.test(d.label)));
    const want = S().audioIn.deviceLabel;
    if (waiting && S().audioIn.on && (!want || devices.some(d => d.label === want) || devices.some(isInterface))) { start({ auto: true }); return; }
    const fresh = added.find(isInterface) || added.find(d => d.label && !NOT_INTERFACE.test(d.label));
    if (!fresh || S().audioIn.autoPlug === false) return;
    if (running && stream && stream.getAudioTracks()[0] && stream.getAudioTracks()[0].label === fresh.label) return;
    S().audioIn.deviceId = fresh.deviceId; S().audioIn.deviceLabel = fresh.label; VJ.changed();
    await start({ auto: true });
    if (running) toast('Audio interface connected: ' + fresh.label + ' \u2014 the visuals now follow the music. (Bottom-right Launchpad pad turns this on/off.)');
  }

  // ---- per-frame analysis
  function band(lo, hi) {
    const b = SR_BIN(); const i0 = Math.max(1, Math.floor(lo / b)), i1 = Math.min(freq.length - 1, Math.ceil(hi / b));
    let sum = 0; for (let i = i0; i <= i1; i++) sum += freq[i];
    return sum / Math.max(1, (i1 - i0 + 1)) / 255;
  }
  function peak(lo, hi) {
    const b = SR_BIN(); const i0 = Math.max(1, Math.floor(lo / b)), i1 = Math.min(freq.length - 1, Math.ceil(hi / b));
    let m = 0; for (let i = i0; i <= i1; i++) if (freq[i] > m) m = freq[i];
    return m / 255;
  }
  function frame(now) {
    A.kick = false;
    if (!running || !VJ.feature('audio') || !analyser) { A.bass = A.mid = A.high = A.level = 0; return; }
    analyser.getByteFrequencyData(freq);
    const sens = S().audioIn.sens;
    const kickBand = peak(40, 130) * sens;
    const raw = { bass: (band(30, 150) + peak(30, 150)) / 2 * sens, mid: band(150, 2000) * sens, high: band(2000, 9000) * sens };
    raw.level = (raw.bass + raw.mid + raw.high) / 3;
    for (const k in raw) { const v = Math.min(1, raw[k] * 1.4); smooth[k] = v > smooth[k] ? v : smooth[k] * 0.86 + v * 0.14; A[k] = smooth[k]; }
    // kick = sudden rise of low-frequency energy above its recent average
    const flux = Math.max(0, kickBand - prevBass); prevBass = kickBand;
    fluxHist.push(flux); if (fluxHist.length > 60) fluxHist.shift();
    const avg = fluxHist.reduce((a, b) => a + b, 0) / fluxHist.length;
    const thr = avg * 2.2 + 0.03 / Math.max(0.3, sens);
    if (flux > thr && kickBand > 0.25 && now - lastKick > 240) {
      A.kick = true; lastKick = now;
      kickTimes.push(now); if (kickTimes.length > 40) kickTimes.shift();
      estimateBpm(now);
    }
    sectionLogic(now);
  }
  function estimateBpm(now) {
    if (kickTimes.length < 8) return;
    const bpms = [];
    for (let i = 1; i < kickTimes.length; i++) {
      let iv = (kickTimes[i] - kickTimes[i - 1]) / 1000; if (iv <= 0.2 || iv > 2.5) continue;
      let b = 60 / iv; while (b < 75) b *= 2; while (b > 175) b /= 2; bpms.push(b);
    }
    if (bpms.length < 6) return;
    // most common tempo bucket (±3 BPM), then average inside it
    let best = 0, bestN = 0;
    for (const c of bpms) { const n = bpms.filter(x => Math.abs(x - c) < 3).length; if (n > bestN) { bestN = n; best = c; } }
    if (bestN < Math.max(4, bpms.length * 0.4)) return;
    const grp = bpms.filter(x => Math.abs(x - best) < 3); const est = grp.reduce((a, b) => a + b, 0) / grp.length;
    A.bpmEstimate = est;
    if (S().audioIn.autoBpm && VJ.feature('audio')) {
      S().bpm += (est - S().bpm) * 0.15;
      if (now - lastBpmPush > 400) { lastBpmPush = now; const i = document.getElementById('bpm'); if (i && document.activeElement !== i) i.value = S().bpm.toFixed(1); }
    }
  }
  VJ.onFrame(frame);

  // ---- tab UI
  let ui = null;
  function refreshUI() { if (ui && ui.status && document.body.contains(ui.status)) { ui.status.textContent = status; ui.btn.textContent = running || waiting ? 'Stop listening' : 'Start listening'; ui.btn.classList.toggle('on', running || waiting); } }
  function render(body) {
    const w = VJ.el('div', 'aud');
    const help = VJ.el('div', 'hint', 'Setup: decks → DJ mixer → audio interface line-in. Pick that input below. The visuals follow the beat; nothing is played back through the laptop, so there is no echo.');
    help.style.marginBottom = '10px'; w.appendChild(help);
    const row = VJ.el('div', 'row'); row.style.maxWidth = '620px'; row.style.marginBottom = '8px';
    const sel = VJ.el('select'); sel.style.flex = '2';
    const fill = () => {
      sel.innerHTML = ''; const d0 = VJ.el('option', null, devices.length ? 'Default input' : 'Default input (click Refresh to list)'); d0.value = ''; sel.appendChild(d0);
      devices.forEach(d => { const o = VJ.el('option', null, d.label || ('Input ' + d.deviceId.slice(0, 6))); o.value = d.deviceId; sel.appendChild(o); });
      sel.value = S().audioIn.deviceId || '';
    };
    fill();
    sel.onchange = () => { S().audioIn.deviceId = sel.value; const d = devices.find(x => x.deviceId === sel.value); S().audioIn.deviceLabel = d ? d.label : ''; VJ.changed(); if (running || waiting) start(); };
    const ref = VJ.el('button', null, 'Refresh'); ref.onclick = async () => { if (!devices.some(d => d.label)) { try { const t = await navigator.mediaDevices.getUserMedia({ audio: true }); t.getTracks().forEach(x => x.stop()); } catch (e) {} } await listDevices(); fill(); };
    const btn = VJ.el('button', 'accent', 'Start listening'); btn.onclick = () => running || waiting ? stop() : start();
    row.append(sel, ref, btn); w.appendChild(row);
    const st = VJ.el('div', 'hint', status); st.style.marginBottom = '8px'; w.appendChild(st);
    VJ.slider(w, 'Input gain', 0, 4, 0.05, () => S().audioIn.gain, v => { S().audioIn.gain = v; if (gainNode) gainNode.gain.value = v; }, v => v.toFixed(2) + '×');
    VJ.slider(w, 'Beat sensitivity', 0.3, 3, 0.05, () => S().audioIn.sens, v => S().audioIn.sens = v, v => v.toFixed(2) + '×');
    VJ.toggleRow(w, 'Plug and play', 'When you plug in an audio interface, the visuals start following it straight away (and reconnect if it is unplugged and plugged back in)', () => S().audioIn.autoPlug !== false, v => { S().audioIn.autoPlug = v; });
    VJ.toggleRow(w, 'Flash the screen on a drop', 'When the bass and kick come back after a breakdown', () => S().audioIn.dropFlash !== false, v => { S().audioIn.dropFlash = v; });
    VJ.toggleRow(w, 'Fire new clips on a drop', 'Every layer jumps to a different clip when the drop hits', () => !!S().audioIn.dropFire, v => { S().audioIn.dropFire = v; });
    VJ.toggleRow(w, 'Dim the visuals in a breakdown', 'Master fades to 40% while the bass is out, back to normal on the drop', () => !!S().audioIn.dropDim, v => { S().audioIn.dropDim = v; });
    VJ.toggleRow(w, 'Follow the beat automatically', 'Tempo (BPM) and beat position lock to what the decks play', () => S().audioIn.autoBpm, v => { S().audioIn.autoBpm = v; });
    const meter = VJ.el('canvas'); meter.width = 620; meter.height = 70; meter.style.cssText = 'width:100%;max-width:620px;height:70px;background:#0b0d10;border:1px solid #2d323b;border-radius:4px;margin-top:8px';
    const info = VJ.el('div', 'hint', ''); info.style.marginTop = '6px';
    w.append(meter, info);
    body.appendChild(w);
    ui = { status: st, btn, meter, info };
    btn.textContent = running ? 'Stop listening' : 'Start listening'; btn.classList.toggle('on', running);
    if (!devices.length) listDevices().then(fill);
  }
  VJ.onFrame(() => {
    if (!ui || !document.body.contains(ui.meter)) return;
    const g = ui.meter.getContext('2d'), W = ui.meter.width, H = ui.meter.height;
    g.fillStyle = '#0b0d10'; g.fillRect(0, 0, W, H);
    [['BASS', A.bass, '#ff3d9a'], ['MID', A.mid, '#19d3e6'], ['HIGH', A.high, '#35e08a']].forEach(([n, v, c], i) => {
      g.fillStyle = c; g.fillRect(50, 8 + i * 20, Math.max(2, v * (W - 110)), 14); g.fillStyle = '#8a919e'; g.font = '11px Segoe UI'; g.fillText(n, 8, 19 + i * 20);
    });
    g.fillStyle = A.kick || VJ.beat.pulse > 0.6 ? '#ff3d9a' : '#333'; g.beginPath(); g.arc(W - 30, H / 2, 14, 0, 7); g.fill();
    ui.info.textContent = running ? ('Detected tempo: ' + (A.bpmEstimate ? A.bpmEstimate.toFixed(1) : '…') + ' BPM · Using: ' + S().bpm.toFixed(1) + ' BPM · Section: ' + A.section) : 'Press Start listening, then play a deck.';
  });

  VJ.registerTab('audio', 'Audio', render);
  VJ.audioControl = { start, stop, attach, listDevices, onDevicesChanged, isInterface, get running() { return running; }, get waiting() { return waiting; }, get stream() { return stream; } };
  navigator.mediaDevices && navigator.mediaDevices.addEventListener && navigator.mediaDevices.addEventListener('devicechange', () => onDevicesChanged());
  // at launch: reconnect to the last input, or (unless you switched listening off yourself) start on an audio interface that is already plugged in
  setTimeout(async () => {
    await listDevices(); known = new Set(devices.filter(real).map(d => d.deviceId));
    if (S().audioIn.on) return start({ auto: true });
    if (S().audioIn.userOff || S().audioIn.autoPlug === false) return;
    const dev = devices.find(isInterface);
    if (dev) { S().audioIn.deviceId = dev.deviceId; S().audioIn.deviceLabel = dev.label; await start({ auto: true }); if (running) toast('Listening to ' + dev.label + ' — the visuals follow the music.'); }
  }, 600);
})();
