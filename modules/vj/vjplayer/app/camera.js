'use strict';
// Camera tab: one-click CapCut-style looks for a webcam (or any) clip, each with a small LIVE preview.
// A look is just a named effect chain (effects live in fx.js), so everything stays editable in the Effects tab.
(() => {
  const S = () => VJ.S;
  const SW = 224, SH = 126;
  const look = (name, desc, main, chain) => ({ name, desc, main, chain });
  const LOOKS = [
    look('Neon outline', 'Glowing line art on dark', [0, 'strength'], [{ id: 'neonoutline', p: {} }]),
    look('Neon strobe', 'Colour flips every beat', [0, 'strength'], [{ id: 'neonstrobe', p: {} }, { id: 'vignette', p: { amount: 0.5 } }]),
    look('Cyber glitch cam', 'Split + glitch on the beat', [0, 'amount'], [{ id: 'glitch', p: { amount: 0.45, beat: 1 } }, { id: 'rgbsplit', p: { amount: 0.015, beat: 1 } }, { id: 'bloom', p: { thr: 0.6, intensity: 1 } }]),
    look('Thermal', 'Heat-camera colours', [0, 'contrast'], [{ id: 'thermal', p: {} }]),
    look('VHS tape', 'Wobble, bleed, scanlines', [0, 'amount'], [{ id: 'vhs', p: {} }]),
    look('Cartoon', 'Comic colours + ink lines', [0, 'ink'], [{ id: 'cartoon', p: {} }]),
    look('Sketch', 'Pencil on paper', [0, 'strength'], [{ id: 'sketch', p: {} }]),
    look('Ghost trails', 'Glowing echoes behind you', [0, 'echo'], [{ id: 'ghost', p: { echo: 0.8 } }]),
    look('Kaleido me', 'Mirror-flower of you', [0, 'zoom'], [{ id: 'kaleido', p: { seg: 6, spin: 15 } }, { id: 'bloom', p: { intensity: 0.8 } }]),
    look('Night vision', 'Green goggles', [0, 'gain'], [{ id: 'nightvision', p: {} }]),
    look('Pop-art halftone', 'Comic-book dots', [0, 'size'], [{ id: 'halftone', p: {} }, { id: 'posterize', p: { levels: 6 } }]),
    look('Matrix green', 'Green tint + tape', [0, 'contrast'], [{ id: 'duotone', p: { hueA: 130, hueB: 120, sat: 0.9 } }, { id: 'vhs', p: { amount: 0.4, noise: 0.08, bleed: 0.4, scan: 0.6 } }]),
    look('Silhouette', 'Dark cut-out with glow', [0, 'glow'], [{ id: 'silhouette', p: {} }]),
    look('Pixel smear', 'Bright pixels drip', [0, 'len'], [{ id: 'pixelsort', p: {} }, { id: 'bloom', p: { intensity: 0.8 } }]),
    look('Solar neon', 'Inverted tones + neon edge', [1, 'strength'], [{ id: 'solarize', p: { thr: 0.55, cycle: 30 } }, { id: 'neonoutline', p: { dark: 0.3, strength: 2 } }]),
    look('Strobe pop', 'Colour flash on the beat', [0, 'amount'], [{ id: 'colorstrobe', p: { rate: 0.5, amount: 0.9 } }, { id: 'bloom', p: {} }])
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function buildChain(lk, k) {
    return lk.chain.map((it, idx) => {
      const p = { ...it.p };
      if (lk.main && lk.main[0] === idx) {
        const spec = VJ.EFFECTS[it.id]; const q = spec && spec.params.find(x => x.key === lk.main[1]);
        if (q) { const base = p[q.key] != null ? p[q.key] : q.def; p[q.key] = clamp(base * k, q.min, q.max); }
      }
      return { id: it.id, on: true, p };
    }).filter(it => VJ.EFFECTS[it.id]);
  }
  function target() {
    const sel = S().sel;
    if (sel.type === 'clip') { const clip = S().layers[sel.l] && S().layers[sel.l].clips[sel.c]; if (clip) return { clip, name: 'clip "' + clip.name + '"' }; }
    if (sel.type === 'layer' && S().layers[sel.l]) return { layer: S().layers[sel.l], name: S().layers[sel.l].name };
    return null;
  }
  function applyLook(lk, add) {
    const T = target(); if (!T) return;
    if (!VJ.feature('fx')) { const c = document.querySelector('.chip[data-k="fx"]'); if (c) c.click(); }
    const chain = buildChain(lk, S().camStrength || 1);
    if (T.clip) { T.clip.chain = add ? (T.clip.chain || []).concat(chain) : chain; T.clip.camLook = add ? (T.clip.camLook || '') + '+' + lk.name : lk.name; }
    else { T.layer.chain = add ? (T.layer.chain || []).concat(chain) : chain; T.layer.camLook = lk.name; }
    VJ.changed(); mark();
  }
  function clearFilters() {
    const T = target(); if (!T) return;
    if (T.clip) { T.clip.chain = []; T.clip.camLook = ''; } else { T.layer.chain = []; T.layer.camLook = ''; }
    VJ.changed(); mark();
  }

  // ---- live thumbnails
  let ui = null, rr = 0;
  const srcCv = document.createElement('canvas'); srcCv.width = SW; srcCv.height = SH; const sg = srcCv.getContext('2d');
  function drawTestPattern(now) {
    const t = now / 1000; const gr = sg.createLinearGradient(0, 0, SW, SH);
    gr.addColorStop(0, 'hsl(' + ((t * 20) % 360) + ',60%,35%)'); gr.addColorStop(1, 'hsl(' + ((t * 20 + 120) % 360) + ',70%,55%)');
    sg.fillStyle = gr; sg.fillRect(0, 0, SW, SH);
    sg.fillStyle = '#111'; sg.fillRect(SW * 0.62, SH * 0.25, SW * 0.25, SH * 0.6);
    sg.fillStyle = '#fff'; sg.beginPath(); sg.arc(SW * (0.3 + 0.15 * Math.sin(t * 1.7)), SH * (0.5 + 0.2 * Math.cos(t * 1.3)), SH * 0.22, 0, 7); sg.fill();
    sg.fillStyle = '#ff3d9a'; sg.fillRect(SW * 0.05, SH * 0.78, SW * 0.5, SH * 0.08);
  }
  function fillSource(now) {
    const sel = S().sel; let m = null;
    if (sel.type === 'clip') { const clip = S().layers[sel.l] && S().layers[sel.l].clips[sel.c]; if (clip && (clip.kind === 'webcam' || VJ.isLive(sel.l, sel.c))) m = VJ.mediaOf(clip); }
    const w = m instanceof HTMLVideoElement ? m.videoWidth : m instanceof HTMLCanvasElement ? m.width : m ? m.naturalWidth : 0;
    const ok = m && w > 0 && (!(m instanceof HTMLVideoElement) || m.readyState >= 2);
    if (ok) {
      const h = m instanceof HTMLVideoElement ? m.videoHeight : m instanceof HTMLCanvasElement ? m.height : m.naturalHeight; const k = Math.max(SW / w, SH / h);
      sg.fillStyle = '#000'; sg.fillRect(0, 0, SW, SH); sg.drawImage(m, (SW - w * k) / 2, (SH - h * k) / 2, w * k, h * k);
    } else drawTestPattern(now);
    return ok;
  }
  function renderThumb(i, now) {
    const lk = LOOKS[i]; const cv = ui.thumbs[i]; if (!cv) return;
    const chain = buildChain(lk, S().camStrength || 1); let cur = srcCv;
    chain.forEach((it, k) => {
      const spec = VJ.EFFECTS[it.id]; const p = {}; spec.params.forEach(q => { p[q.key] = q.def; }); Object.assign(p, it.p);
      try { const out = spec.apply(cur, SW, SH, p, now, 'camthumb:' + i + ':' + k + ':' + it.id); if (out) cur = out; } catch (e) { console.error('camera look', lk.name, e); }
    });
    const g = cv.getContext('2d'); g.clearRect(0, 0, SW, SH); g.drawImage(cur, 0, 0, SW, SH);
  }
  let lastBatch = 0;
  // Thumbnails refresh in small batches (4 looks every ~125 ms, about 2 updates a second each) so the shared GL canvas is
  // resized only once per batch and the main picture keeps its frame rate.
  VJ.onFrame((now) => {
    if (!ui || !document.body.contains(ui.grid) || document.hidden || now - lastBatch < 125) return;
    lastBatch = now;
    ui.live = fillSource(now);
    ui.liveLabel.textContent = ui.live ? 'Previews are live from your camera.' : 'Previews use a test picture. Click the webcam clip in the grid to see yourself here.';
    for (let n = 0; n < 4; n++) { renderThumb(rr % LOOKS.length, now); rr++; }
  });

  function mark() {
    if (!ui) return; const T = target(); const cur = T ? (T.clip ? T.clip.camLook : T.layer.camLook) : '';
    ui.btns.forEach((b, i) => b.classList.toggle('on', !!cur && cur.split('+').includes(LOOKS[i].name)));
    ui.who.textContent = T ? 'Filters go on ' + T.name + (cur ? ' · now: ' + cur : '') : 'Select a webcam clip in the grid first.';
    ui.grid.classList.toggle('dim', !T);
  }

  async function addWebcam() {
    const st = VJ.sourceTypes.find(s => /webcam/i.test(s.label));
    if (!st) { alert('The webcam source is not loaded.'); return; }
    const clip = await st.create(); if (!clip) return;
    const sel = S().sel; const l = sel.l != null && S().layers[sel.l] ? sel.l : 0; const L = S().layers[l];
    let c = L.clips.findIndex(x => !x); if (c < 0) c = S().cols;
    VJ.addClip(clip, l, c);
    VJ.select({ type: 'clip', l, c }); VJ.trigger(l, c); VJ.renderTab();
  }

  function render(body) {
    const w = VJ.el('div', 'cam-wrap');
    const top = VJ.el('div', 'cam-top');
    const add = VJ.el('button', 'accent', '+ Add my webcam to a layer…'); add.onclick = addWebcam;
    const clr = VJ.el('button', null, 'Clear filters'); clr.onclick = clearFilters;
    const who = VJ.el('span', 'cam-who', ''); const liveLabel = VJ.el('span', 'cam-who cam-live', '');
    top.append(add, clr, who); w.appendChild(top);
    const sw = VJ.el('div'); sw.style.maxWidth = '420px';
    VJ.slider(sw, 'Strength', 0.2, 2, 0.05, () => S().camStrength || 1, v => {
      S().camStrength = v; const T = target(); const cur = T ? (T.clip ? T.clip.camLook : T.layer.camLook) : '';
      const lk = cur && !cur.includes('+') ? LOOKS.find(x => x.name === cur) : null; if (lk) { const ch = buildChain(lk, v); if (T.clip) T.clip.chain = ch; else T.layer.chain = ch; }
    }, v => Math.round(v * 100) + '%', 'cam|strength');
    w.append(sw, liveLabel);
    const grid = VJ.el('div', 'cam-grid'); const btns = [], thumbs = [];
    LOOKS.forEach((lk) => {
      const b = VJ.el('button', 'cam-look'); b.title = lk.desc + ' · click = use, shift-click = add on top';
      const cv = VJ.el('canvas'); cv.width = SW; cv.height = SH; thumbs.push(cv);
      b.append(cv, VJ.el('span', 'cam-nm', lk.name), VJ.el('span', 'cam-ds', lk.desc));
      b.onclick = (e) => applyLook(lk, e.shiftKey);
      grid.appendChild(b); btns.push(b);
    });
    w.appendChild(grid); body.appendChild(w);
    ui = { grid, btns, thumbs, who, liveLabel, live: false }; mark();
  }
  VJ.registerTab('cam', 'Camera', render);
  VJ.on('state', () => { if (ui && document.body.contains(ui.grid)) mark(); });
  VJ.camLooks = LOOKS; VJ.camApply = applyLook;
})();
