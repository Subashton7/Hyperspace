'use strict';
// Crop tab: drag a box over the clip, pick an aspect, and the crop is remembered for every copy of that file.
// Crops live in VJ.S.crops[clip.src || clip.url] = {x,y,w,h} (0..1 of the source frame); app.js applies them everywhere.
(() => {
  const S = () => VJ.S;
  const MIN = 12; // smallest box, in source pixels
  const ASPECTS = [['Fill screen 16:9', 16 / 9], ['9:16 vertical', 9 / 16], ['1:1 square', 1], ['4:3', 4 / 3], ['21:9 wide', 21 / 9]];
  const HANDLES = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  const CUR = { '-1,-1': 'nwse-resize', '0,-1': 'ns-resize', '1,-1': 'nesw-resize', '-1,0': 'ew-resize', '1,0': 'ew-resize', '-1,1': 'nesw-resize', '0,1': 'ns-resize', '1,1': 'nwse-resize' };
  let ui = null;
  let lock = null; // aspect (w/h in pixels) kept while resizing, or null for free

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function selClip() {
    const s = S().sel; if (!s || s.type !== 'clip') return null;
    const L = S().layers[s.l]; return (L && L.clips[s.c]) || null;
  }
  function srcDims(m) {
    if (!m) return [0, 0];
    if (m instanceof HTMLVideoElement) return [m.videoWidth, m.videoHeight];
    if (m instanceof HTMLCanvasElement) return [m.width, m.height];
    return [m.naturalWidth || 0, m.naturalHeight || 0];
  }
  const FULL = () => ({ x: 0, y: 0, w: 1, h: 1 });
  function getCrop(clip) { const c = VJ.cropOf(clip); return c ? { x: c.x, y: c.y, w: c.w, h: c.h } : FULL(); }
  function isFull(r) { return r.x < 0.0005 && r.y < 0.0005 && r.w > 0.9995 && r.h > 0.9995; }
  function setCrop(clip, r, quiet) {
    r = { x: clamp(r.x, 0, 1), y: clamp(r.y, 0, 1), w: clamp(r.w, 0.005, 1), h: clamp(r.h, 0.005, 1) };
    if (r.x + r.w > 1) r.x = 1 - r.w; if (r.y + r.h > 1) r.y = 1 - r.h;
    const key = clip.src || clip.url;
    if (key) { if (isFull(r)) delete S().crops[key]; else S().crops[key] = r; delete clip.crop; }
    else { if (isFull(r)) delete clip.crop; else clip.crop = r; }
    // the same file used in other slots / the library shares S.crops; clips without a path keep their own clip.crop
    if (!quiet) VJ.changed();
    return r;
  }
  // largest centred rect of the given pixel aspect inside a W x H source
  function centred(W, H, A) {
    let w, h;
    if (W / H > A) { h = 1; w = (A * H) / W; } else { w = 1; h = W / (A * H); }
    return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
  }
  function dimsOf(clip) { const m = VJ.mediaOf(clip); return srcDims(m); }

  /* ---------- test / external API ---------- */
  function apiSet(rect) { const c = selClip(); if (!c) return null; const r = setCrop(c, rect); VJ.refreshThumbs(); return r; }
  function apiAutoFit() { const c = selClip(); if (!c) return null; const [W, H] = dimsOf(c); if (!W) return null; return apiSet(centred(W, H, 16 / 9)); }
  function apiReset() { const c = selClip(); if (!c) return null; return apiSet(FULL()); }
  VJ.crop = { set: apiSet, autoFit: apiAutoFit, reset: apiReset, get: () => { const c = selClip(); return c ? getCrop(c) : null; } };

  /* ---------- geometry between canvas and source ---------- */
  function fitGeom(cw, ch, W, H) { const s = Math.min(cw / W, ch / H); return { s, ox: (cw - W * s) / 2, oy: (ch - H * s) / 2 }; }
  function rectToCanvas(r, W, H, g) { return { x: g.ox + r.x * W * g.s, y: g.oy + r.y * H * g.s, w: r.w * W * g.s, h: r.h * H * g.s }; }

  function hit(px, py, rc) {
    const R = 9;
    for (const [dx, dy] of HANDLES) {
      const hx = rc.x + (dx + 1) / 2 * rc.w, hy = rc.y + (dy + 1) / 2 * rc.h;
      if (Math.abs(px - hx) <= R && Math.abs(py - hy) <= R) return { type: 'h', dx, dy };
    }
    if (px >= rc.x && px <= rc.x + rc.w && py >= rc.y && py <= rc.y + rc.h) return { type: 'move' };
    return null;
  }

  /* ---------- drawing ---------- */
  function frameReady(m) {
    if (!m) return false;
    if (m instanceof HTMLVideoElement) return m.readyState >= 2 && m.videoWidth > 0;
    if (m instanceof HTMLCanvasElement) return m.width > 0;
    return m.complete && m.naturalWidth > 0;
  }
  function prepFrame(m) { // a paused video needs a frame to show: jump to ~0.5 s once
    if (m instanceof HTMLVideoElement && m.paused && !m._cropSeek && m.readyState >= 1 && m.duration) { m._cropSeek = true; try { m.currentTime = Math.min(0.5, m.duration / 4); } catch (e) {} }
  }
  function draw() {
    if (!ui || !document.body.contains(ui.stage)) return;
    const clip = ui.clip; if (!clip) return;
    const m = VJ.mediaOf(clip); prepFrame(m);
    const sg = ui.stage.getContext('2d'), cw = ui.stage.width, ch = ui.stage.height;
    sg.fillStyle = '#05070a'; sg.fillRect(0, 0, cw, ch);
    if (!frameReady(m)) { sg.fillStyle = '#8a919e'; sg.font = '13px Segoe UI'; sg.textAlign = 'center'; sg.fillText('Loading…', cw / 2, ch / 2); drawPreview(null, clip); return; }
    const [W, H] = srcDims(m); const g = fitGeom(cw, ch, W, H);
    sg.drawImage(m, g.ox, g.oy, W * g.s, H * g.s);
    const r = getCrop(clip), rc = rectToCanvas(r, W, H, g);
    // dim everything outside the box
    sg.fillStyle = 'rgba(0,0,0,0.58)';
    sg.fillRect(g.ox, g.oy, W * g.s, rc.y - g.oy);
    sg.fillRect(g.ox, rc.y + rc.h, W * g.s, g.oy + H * g.s - rc.y - rc.h);
    sg.fillRect(g.ox, rc.y, rc.x - g.ox, rc.h);
    sg.fillRect(rc.x + rc.w, rc.y, g.ox + W * g.s - rc.x - rc.w, rc.h);
    sg.strokeStyle = '#19d3e6'; sg.lineWidth = 2; sg.strokeRect(rc.x + 1, rc.y + 1, rc.w - 2, rc.h - 2);
    sg.strokeStyle = 'rgba(25,211,230,.35)'; sg.lineWidth = 1; sg.beginPath(); // thirds
    for (let i = 1; i < 3; i++) { sg.moveTo(rc.x + rc.w * i / 3, rc.y); sg.lineTo(rc.x + rc.w * i / 3, rc.y + rc.h); sg.moveTo(rc.x, rc.y + rc.h * i / 3); sg.lineTo(rc.x + rc.w, rc.y + rc.h * i / 3); }
    sg.stroke();
    sg.fillStyle = '#ff3d9a';
    HANDLES.forEach(([dx, dy]) => { const hx = rc.x + (dx + 1) / 2 * rc.w, hy = rc.y + (dy + 1) / 2 * rc.h; sg.fillRect(hx - 4, hy - 4, 8, 8); });
    ui.geom = { W, H, g };
    drawPreview(m, clip);
  }
  function drawPreview(m, clip) {
    const pc = ui.prev, pg = pc.getContext('2d'), pw = pc.width, ph = pc.height;
    pg.fillStyle = '#000'; pg.fillRect(0, 0, pw, ph);
    if (!m) return;
    const [w, h] = srcDims(m); if (!w || !h) return;
    const r = getCrop(clip); const sx = r.x * w, sy = r.y * h, sw = r.w * w, sh = r.h * h;
    const fit = clip.fit || 'contain';
    let dw = pw, dh = ph;
    if (fit !== 'stretch') { const k = fit === 'cover' ? Math.max(pw / sw, ph / sh) : Math.min(pw / sw, ph / sh); dw = sw * k; dh = sh * k; }
    pg.drawImage(m, sx, sy, sw, sh, (pw - dw) / 2, (ph - dh) / 2, dw, dh);
  }
  VJ.onFrame(draw);

  /* ---------- drag handling ---------- */
  function startDrag(e) {
    if (!ui || !ui.geom) return;
    const clip = ui.clip; const { W, H, g } = ui.geom;
    const b = ui.stage.getBoundingClientRect(); const px = (e.clientX - b.left) * (ui.stage.width / b.width), py = (e.clientY - b.top) * (ui.stage.height / b.height);
    const r = getCrop(clip), rc = rectToCanvas(r, W, H, g);
    const h = hit(px, py, rc); if (!h) return;
    ui.stage.setPointerCapture(e.pointerId);
    ui.drag = { h, r0: r, px0: (px - g.ox) / g.s, py0: (py - g.oy) / g.s };
    e.preventDefault();
  }
  function moveDrag(e) {
    if (!ui || !ui.geom) return;
    const { W, H, g } = ui.geom; const clip = ui.clip;
    const b = ui.stage.getBoundingClientRect(); const px = (e.clientX - b.left) * (ui.stage.width / b.width), py = (e.clientY - b.top) * (ui.stage.height / b.height);
    if (!ui.drag) { // hover cursor
      const h = hit(px, py, rectToCanvas(getCrop(clip), W, H, g));
      ui.stage.style.cursor = !h ? 'default' : h.type === 'move' ? 'move' : CUR[h.dx + ',' + h.dy];
      return;
    }
    const sx = (px - g.ox) / g.s, sy = (py - g.oy) / g.s; // pointer in source pixels
    const d = ui.drag, r0 = d.r0;
    let L = r0.x * W, T = r0.y * H, R = (r0.x + r0.w) * W, B = (r0.y + r0.h) * H;
    if (d.h.type === 'move') {
      const dx = sx - d.px0, dy = sy - d.py0, w = R - L, h = B - T;
      L = clamp(L + dx, 0, W - w); T = clamp(T + dy, 0, H - h); R = L + w; B = T + h;
    } else {
      const { dx, dy } = d.h;
      const ax = dx < 0 ? R : L, ay = dy < 0 ? B : T; // anchor corner/edge stays put
      let nL = L, nR = R, nT = T, nB = B;
      if (dx < 0) nL = clamp(sx, 0, R - MIN); if (dx > 0) nR = clamp(sx, L + MIN, W);
      if (dy < 0) nT = clamp(sy, 0, B - MIN); if (dy > 0) nB = clamp(sy, T + MIN, H);
      if (lock) {
        let w = nR - nL, h = nB - nT;
        if (dx !== 0 && dy !== 0) { // corner: grow from the anchor, follow the larger drag
          if (w / lock > h) h = w / lock; else w = h * lock;
          const maxW = dx < 0 ? ax : W - ax, maxH = dy < 0 ? ay : H - ay;
          const k = Math.min(1, maxW / w, maxH / h); w *= k; h *= k;
          nL = dx < 0 ? ax - w : ax; nR = nL + w; nT = dy < 0 ? ay - h : ay; nB = nT + h;
        } else if (dx !== 0) { // side: keep centre line vertically
          h = w / lock; const cy = (T + B) / 2;
          const k = Math.min(1, H / h, (Math.min(cy, H - cy) * 2) / h); w *= k; h *= k;
          nL = dx < 0 ? ax - w : ax; nR = nL + w; nT = cy - h / 2; nB = cy + h / 2;
          nL = clamp(nL, 0, W - w); nR = nL + w;
        } else {
          w = h * lock; const cx = (L + R) / 2;
          const k = Math.min(1, W / w, (Math.min(cx, W - cx) * 2) / w); w *= k; h *= k;
          nT = dy < 0 ? ay - h : ay; nB = nT + h; nL = cx - w / 2; nR = cx + w / 2;
          nT = clamp(nT, 0, H - h); nB = nT + h;
        }
      }
      L = nL; R = nR; T = nT; B = nB;
    }
    setCrop(clip, { x: L / W, y: T / H, w: (R - L) / W, h: (B - T) / H }, true);
    syncFields();
  }
  function endDrag() { if (ui && ui.drag) { ui.drag = null; commit(); } }
  function commit() { const c = ui && ui.clip; if (c) { VJ.changed(); VJ.refreshThumbs(); } }

  function wheelZoom(e) {
    if (!ui || !ui.geom) return;
    e.preventDefault();
    const clip = ui.clip, r = getCrop(clip), k = e.deltaY < 0 ? 0.92 : 1 / 0.92;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    let w = clamp(r.w * k, 0.02, 1), h = clamp(r.h * k, 0.02, 1);
    if (r.w * k > 1 || r.h * k > 1) { const kk = Math.min(1 / r.w, 1 / r.h); w = r.w * kk; h = r.h * kk; }
    setCrop(clip, { x: cx - w / 2, y: cy - h / 2, w, h }, true); syncFields();
    clearTimeout(ui.wheelT); ui.wheelT = setTimeout(commit, 350);
  }

  /* ---------- fields ---------- */
  function syncFields() {
    if (!ui || !ui.fields) return;
    const r = getCrop(ui.clip);
    ['x', 'y', 'w', 'h'].forEach(k => { const f = ui.fields[k]; if (document.activeElement !== f) f.value = (r[k] * 100).toFixed(1); });
    if (ui.zoom) { ui.zoom.value = clamp(1 / r.w, 1, 8); ui.zoomOut.textContent = (1 / r.w).toFixed(2) + '×'; }
    if (ui.info) { const [W, H] = dimsOf(ui.clip); ui.info.textContent = W ? 'Source ' + W + '×' + H + ' · crop ' + Math.round(r.w * W) + '×' + Math.round(r.h * H) + (isFull(r) ? ' · no crop' : '') : ''; }
  }

  /* ---------- the tab ---------- */
  function render(body) {
    ui = null;
    const clip = selClip();
    if (!clip) { body.appendChild(VJ.el('div', 'empty', 'Click a clip in the grid, then open this tab to crop it to size.')); return; }
    const wrap = VJ.el('div', 'crp-wrap');
    // left: stage
    const left = VJ.el('div', 'crp-left');
    const stage = VJ.el('canvas', 'crp-stage'); stage.width = 440; stage.height = 248; stage.style.width = '440px'; stage.style.height = '248px';
    left.appendChild(stage);
    const info = VJ.el('div', 'hint'); left.appendChild(info);
    // middle: presets + fields
    const mid = VJ.el('div', 'crp-mid');
    mid.appendChild(VJ.el('div', 'ptitle', 'Crop: ' + (clip.name || 'clip')));
    const pre = VJ.el('div', 'crp-presets');
    const btns = [];
    const setLockBtn = (b) => btns.forEach(x => x.classList.toggle('on', x === b));
    ASPECTS.forEach(([label, A]) => {
      const b = VJ.el('button', 'crp-btn', label);
      b.onclick = () => {
        const [W, H] = dimsOf(clip); if (!W) { info.textContent = 'Wait for the clip to load, then try again.'; return; }
        lock = A; setLockBtn(b); setCrop(clip, centred(W, H, A)); syncFields(); commit();
      };
      pre.appendChild(b); btns.push(b);
    });
    const free = VJ.el('button', 'crp-btn', 'Free'); free.onclick = () => { lock = null; setLockBtn(free); }; pre.appendChild(free); btns.push(free);
    const reset = VJ.el('button', 'crp-btn', 'Reset (no crop)'); reset.onclick = () => { lock = null; setLockBtn(free); setCrop(clip, FULL()); syncFields(); commit(); }; pre.appendChild(reset);
    const auto = VJ.el('button', 'crp-btn accent', 'Auto-fit to screen'); auto.title = 'Crop the largest centred 16:9 area so the clip fills the output with no black bars';
    auto.onclick = () => { const [W, H] = dimsOf(clip); if (!W) { info.textContent = 'Wait for the clip to load, then try again.'; return; } lock = 16 / 9; setLockBtn(btns[0]); setCrop(clip, centred(W, H, 16 / 9)); syncFields(); commit(); };
    pre.appendChild(auto);
    setLockBtn(lock === null ? free : (btns[ASPECTS.findIndex(a => Math.abs(a[1] - lock) < 1e-6)] || free));
    mid.appendChild(pre);
    const fields = {}; const frow = VJ.el('div', 'crp-fields');
    [['x', 'X %'], ['y', 'Y %'], ['w', 'W %'], ['h', 'H %']].forEach(([k, lab]) => {
      const f = VJ.el('input'); f.type = 'number'; f.min = 0; f.max = 100; f.step = 0.5;
      f.onchange = () => {
        const r = getCrop(clip), v = clamp(parseFloat(f.value) || 0, 0, 100) / 100; r[k] = v;
        if (lock && (k === 'w' || k === 'h')) { const [W, H] = dimsOf(clip); if (W) { if (k === 'w') r.h = r.w * W / (lock * H); else r.w = r.h * lock * H / W; } }
        setCrop(clip, r); syncFields(); commit();
      };
      fields[k] = f; const lab2 = VJ.el('label', null, lab); lab2.appendChild(f); frow.appendChild(lab2);
    });
    mid.appendChild(frow);
    const zrow = VJ.el('div', 'ctlrow'); const zin = VJ.el('input'); zin.type = 'range'; zin.min = 1; zin.max = 8; zin.step = 0.05; const zout = VJ.el('div', 'v', '');
    zin.oninput = () => {
      const r = getCrop(clip), z = +zin.value, cx = r.x + r.w / 2, cy = r.y + r.h / 2, k = (1 / z) / r.w;
      let w = r.w * k, h = r.h * k; if (h > 1) { w /= h; h = 1; }
      setCrop(clip, { x: cx - w / 2, y: cy - h / 2, w, h }, true); syncFields();
    };
    zin.onchange = commit;
    zrow.append(VJ.el('label', null, 'Zoom'), zin, zout); mid.appendChild(zrow);
    const apply = VJ.el('button', 'crp-btn', 'Apply to all clips in this layer');
    apply.onclick = () => {
      const s = S().sel, L = S().layers[s.l]; const r = getCrop(clip); const [W0, H0] = dimsOf(clip);
      const A = lock || (W0 ? (r.w * W0) / (r.h * H0) : 16 / 9); let n = 0;
      L.clips.forEach(c => { if (!c) return; const [W, H] = dimsOf(c); if (!W) return; setCrop(c, isFull(r) ? FULL() : centred(W, H, A), true); n++; });
      VJ.changed(); VJ.refreshThumbs(); apply.textContent = 'Applied to ' + n + ' clips';
    };
    mid.appendChild(apply);
    mid.appendChild(VJ.el('div', 'hint', 'Saved automatically for every copy of this file until you change it.'));
    // right: live preview
    const right = VJ.el('div', 'crp-right');
    right.appendChild(VJ.el('div', 'ptitle', 'Result on screen (16:9)'));
    const prev = VJ.el('canvas', 'crp-prev'); prev.width = 240; prev.height = 135; right.appendChild(prev);
    right.appendChild(VJ.el('div', 'hint', 'Drag the box to move it, drag a pink square to resize, scroll to zoom.'));
    wrap.append(left, mid, right); body.appendChild(wrap);
    ui = { clip, stage, prev, fields, zoom: zin, zoomOut: zout, info, geom: null, drag: null };
    stage.addEventListener('pointerdown', startDrag);
    stage.addEventListener('pointermove', moveDrag);
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('wheel', wheelZoom, { passive: false });
    syncFields();
  }
  VJ.registerTab('crop', 'Crop', render);
  // re-open on a new selection while the Crop tab is showing: select() already re-renders the tab
})();
