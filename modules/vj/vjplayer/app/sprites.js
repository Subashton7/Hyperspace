'use strict';
// Sprites: import images / sprite sheets, draw your own pixel sprites, place them over the layers, make them move to the beat.
(() => {
  const VJ = window.VJ; if (!VJ) return;
  const el = VJ.el;
  const list = () => (VJ.S.sprites = VJ.S.sprites || []);
  const BEATS = [['None', 'none'], ['Bounce (pop on beat)', 'bounce'], ['Pulse (opacity)', 'pulse'], ['Spin (4 beats / turn)', 'spin'], ['Shake', 'shake'], ['Bass pump', 'bass']];
  const PALETTE = ['#19d3e6', '#ff3d9a', '#8a5cff', '#35e08a', '#ffffff', '#000000', '#ffd23d', '#ff6a3d'];
  let selectedId = null;
  let editor = null; // active pixel editor state, or null

  /* ---------- images ---------- */
  const imgCache = new Map();
  function getImg(url) {
    let i = imgCache.get(url);
    if (!i) { i = new Image(); i.src = url; imgCache.set(url, i); }
    return i;
  }
  const uid = () => 's' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
  function newSprite(name, url, extra) {
    return Object.assign({ id: uid(), name, url, frames: 1, cols: 1, fps: 8, x: 0.5, y: 0.5, scale: 1, rot: 0, opacity: 1, beat: 'none', on: true, flip: false, smooth: false }, extra || {});
  }
  function add(sp) { list().push(sp); selectedId = sp.id; VJ.changed(); return sp; }
  const isDrawn = (sp) => /^data:image\/png/.test(sp.url || '');
  const isActive = () => { const b = document.querySelector('#tabs button.on'); return !!b && b.dataset.tab === 'sprites'; };
  const rerender = () => { if (isActive()) VJ.renderTab(); };

  /* ---------- drawing on the output ---------- */
  VJ.registerDraw((g, W, H, now) => {
    if (!VJ.feature('sprites')) return;
    const sprites = list(); if (!sprites.length) return;
    const bc = VJ.beat, au = VJ.audio;
    const base = g.globalAlpha;
    g.save();
    for (const sp of sprites) {
      if (!sp.on) continue;
      const img = getImg(sp.url); if (!img.complete || !img.naturalWidth) continue;
      const frames = Math.max(1, sp.frames | 0), cols = Math.max(1, Math.min(frames, sp.cols | 0 || frames)), rows = Math.ceil(frames / cols);
      const fw = img.naturalWidth / cols, fh = img.naturalHeight / rows;
      const fi = frames > 1 ? Math.floor(now / 1000 * Math.max(0.1, sp.fps || 8)) % frames : 0;
      const sx = (fi % cols) * fw, sy = Math.floor(fi / cols) * fh;
      let scale = sp.scale, rot = sp.rot, alpha = sp.opacity, dx = 0, dy = 0;
      const pulse = bc ? bc.pulse : 0;
      if (sp.beat === 'bounce') scale *= 1 + 0.35 * pulse;
      else if (sp.beat === 'pulse') alpha *= 0.35 + 0.65 * pulse;
      else if (sp.beat === 'spin') rot += 360 * (((bc.count % 4) + bc.phase) / 4);
      else if (sp.beat === 'shake') { dx = (Math.random() - 0.5) * pulse * 0.05 * W; dy = (Math.random() - 0.5) * pulse * 0.05 * H; }
      else if (sp.beat === 'bass') scale *= 1 + 0.5 * (au.bass || 0);
      const dh = H * 0.25 * scale, dw = dh * fw / fh;
      g.globalAlpha = base * Math.max(0, Math.min(1, alpha));
      g.imageSmoothingEnabled = !!sp.smooth;
      g.save();
      g.translate(sp.x * W + dx, sp.y * H + dy);
      g.rotate(rot * Math.PI / 180);
      if (sp.flip) g.scale(-1, 1);
      g.drawImage(img, sx, sy, fw, fh, -dw / 2, -dh / 2, dw, dh);
      g.restore();
    }
    g.restore();
  });

  /* ---------- import ---------- */
  function importFiles(files) {
    [...files].filter(f => /^image\//.test(f.type)).forEach(f => {
      const url = VJ.fileUrl(f);
      const name = f.name.replace(/\.[^.]+$/, '');
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth, h = img.naturalHeight;
        const extra = {};
        if (!/gif/i.test(f.type) && h > 0 && w > h && w % h === 0) { extra.frames = w / h; extra.cols = w / h; }
        add(newSprite(name, url, extra)); rerender();
      };
      img.onerror = () => alert('Could not read "' + f.name + '" as an image.');
      img.src = url;
    });
  }
  function browse() {
    const p = el('input'); p.type = 'file'; p.accept = 'image/png,image/gif,image/webp,image/jpeg'; p.multiple = true;
    p.onchange = () => { if (p.files.length) importFiles(p.files); };
    p.click();
  }

  /* ---------- pixel editor ---------- */
  function openEditor(sp) {
    const size = sp && sp.size ? sp.size : 16;
    editor = { size, px: new Array(size * size).fill(null), color: PALETTE[0], tool: 'paint', mirror: false, id: sp ? sp.id : null, name: sp ? sp.name : 'My sprite' };
    if (sp && isDrawn(sp)) {
      const img = getImg(sp.url);
      const load = () => {
        const c = document.createElement('canvas'); const n = Math.min(64, img.naturalWidth || size); c.width = c.height = n;
        const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, n, n);
        editor.size = n; editor.px = new Array(n * n).fill(null);
        const d = g.getImageData(0, 0, n, n).data;
        for (let i = 0; i < n * n; i++) if (d[i * 4 + 3] > 8) editor.px[i] = '#' + [0, 1, 2].map(k => d[i * 4 + k].toString(16).padStart(2, '0')).join('');
        rerender();
      };
      if (img.complete && img.naturalWidth) load(); else img.onload = load;
    }
    rerender();
  }
  function pixelsToDataUrl(px, n) {
    const c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    px.forEach((col, i) => { if (col) { g.fillStyle = col; g.fillRect(i % n, Math.floor(i / n), 1, 1); } });
    return c.toDataURL('image/png');
  }
  function saveEditor() {
    const e = editor; if (!e) return;
    const url = pixelsToDataUrl(e.px, e.size);
    const existing = e.id && list().find(s => s.id === e.id);
    if (existing) { existing.url = url; existing.name = e.name; existing.size = e.size; existing.frames = 1; existing.cols = 1; existing.smooth = false; selectedId = existing.id; VJ.changed(); }
    else add(newSprite(e.name || 'My sprite', url, { size: e.size }));
    editor = null; rerender();
  }
  function renderEditor(body) {
    const e = editor;
    const wrap = el('div', 'sp-editor');
    const left = el('div', 'sp-edcanvas');
    const cv = el('canvas'); const DISP = 208; cv.width = cv.height = DISP; cv.style.width = DISP + 'px'; cv.style.height = DISP + 'px';
    left.appendChild(cv);
    const draw = () => {
      const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; const cell = DISP / e.size;
      for (let y = 0; y < e.size; y++) for (let x = 0; x < e.size; x++) {
        g.fillStyle = (x + y) % 2 ? '#20242b' : '#171a1f'; g.fillRect(x * cell, y * cell, cell, cell);
        const col = e.px[y * e.size + x]; if (col) { g.fillStyle = col; g.fillRect(x * cell, y * cell, cell, cell); }
      }
      g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1;
      for (let i = 0; i <= e.size; i++) { g.beginPath(); g.moveTo(i * cell, 0); g.lineTo(i * cell, DISP); g.stroke(); g.beginPath(); g.moveTo(0, i * cell); g.lineTo(DISP, i * cell); g.stroke(); }
    };
    const put = (x, y, erase) => {
      if (x < 0 || y < 0 || x >= e.size || y >= e.size) return;
      const v = erase ? null : e.color;
      e.px[y * e.size + x] = v; if (e.mirror) e.px[y * e.size + (e.size - 1 - x)] = v;
    };
    let down = null;
    const at = (ev) => { const r = cv.getBoundingClientRect(); return [Math.floor((ev.clientX - r.left) / r.width * e.size), Math.floor((ev.clientY - r.top) / r.height * e.size)]; };
    cv.onpointerdown = (ev) => { ev.preventDefault(); cv.setPointerCapture(ev.pointerId); down = { erase: ev.button === 2 || e.tool === 'erase' }; const [x, y] = at(ev); put(x, y, down.erase); draw(); };
    cv.onpointermove = (ev) => { if (!down) return; const [x, y] = at(ev); put(x, y, down.erase); draw(); };
    cv.onpointerup = () => { down = null; };
    cv.oncontextmenu = (ev) => ev.preventDefault();
    draw();

    const right = el('div', 'sp-edtools');
    const nameIn = el('input'); nameIn.type = 'text'; nameIn.value = e.name; nameIn.oninput = () => { e.name = nameIn.value; };
    const r1 = el('div', 'sp-row'); r1.append(el('label', null, 'Name'), nameIn);
    const sizeSel = el('select'); [16, 32].forEach(n => { const o = el('option', null, n + ' x ' + n); o.value = n; sizeSel.appendChild(o); }); sizeSel.value = String(e.size);
    sizeSel.onchange = () => { const n = +sizeSel.value; e.size = n; e.px = new Array(n * n).fill(null); rerender(); };
    const r2 = el('div', 'sp-row'); r2.append(el('label', null, 'Grid'), sizeSel);
    const pal = el('div', 'sp-pal');
    const swatch = (c) => { const b = el('button', 'sp-sw-c' + (c === e.color ? ' on' : '')); b.style.background = c; b.title = c; b.onclick = () => { e.color = c; e.tool = 'paint'; colorIn.value = c; renderTools(); }; return b; };
    const colorIn = el('input'); colorIn.type = 'color'; colorIn.value = e.color; colorIn.oninput = () => { e.color = colorIn.value; e.tool = 'paint'; renderTools(true); };
    const toolRow = el('div', 'sp-row');
    const renderTools = (keepColor) => {
      pal.innerHTML = ''; PALETTE.forEach(c => pal.appendChild(swatch(c))); pal.appendChild(colorIn);
      toolRow.innerHTML = '';
      const paint = el('button', e.tool === 'paint' ? 'on' : null, 'Paint'); paint.onclick = () => { e.tool = 'paint'; renderTools(); };
      const erase = el('button', e.tool === 'erase' ? 'on' : null, 'Erase'); erase.onclick = () => { e.tool = 'erase'; renderTools(); };
      const mir = el('button', e.mirror ? 'on' : null, 'Mirror'); mir.title = 'Paint both sides at once'; mir.onclick = () => { e.mirror = !e.mirror; renderTools(); };
      const clr = el('button', null, 'Clear'); clr.onclick = () => { e.px.fill(null); draw(); };
      toolRow.append(paint, erase, mir, clr);
    };
    renderTools();
    const hint = el('div', 'hint', 'Click or drag to paint. Right-click erases.');
    const act = el('div', 'sp-row');
    const save = el('button', 'accent', e.id ? 'Save changes' : 'Save sprite'); save.onclick = saveEditor;
    const cancel = el('button', null, 'Cancel'); cancel.onclick = () => { editor = null; rerender(); };
    act.append(save, cancel);
    right.append(r1, r2, pal, toolRow, hint, act);
    wrap.append(left, right); body.appendChild(wrap);
  }

  /* ---------- sprite list ---------- */
  function thumb(sp) {
    const c = el('canvas', 'sp-thumb'); c.width = c.height = 56;
    const img = getImg(sp.url);
    const paint = () => {
      const g = c.getContext('2d'); g.clearRect(0, 0, 56, 56); g.imageSmoothingEnabled = !!sp.smooth;
      const frames = Math.max(1, sp.frames | 0), cols = Math.max(1, Math.min(frames, sp.cols | 0 || frames)), rows = Math.ceil(frames / cols);
      const fw = img.naturalWidth / cols, fh = img.naturalHeight / rows; if (!fw || !fh) return;
      const s = Math.min(56 / fw, 56 / fh);
      g.drawImage(img, 0, 0, fw, fh, (56 - fw * s) / 2, (56 - fh * s) / 2, fw * s, fh * s);
    };
    if (img.complete && img.naturalWidth) paint(); else img.addEventListener('load', paint, { once: true });
    return c;
  }
  function numInput(parent, label, get, set, min, max) {
    const r = el('div', 'ctlrow sel'); const i = el('input'); i.type = 'number'; i.min = min; i.max = max; i.value = get();
    i.onchange = () => { set(Math.max(min, Math.min(max, +i.value || min))); i.value = get(); VJ.changed(); };
    r.append(el('label', null, label), i); parent.appendChild(r);
  }
  function renderRow(sp) {
    const row = el('div', 'sp-item' + (sp.id === selectedId ? ' sel' : '') + (sp.on ? '' : ' off')); row.dataset.spid = sp.id;
    const head = el('div', 'sp-head');
    const sw = el('button', 'sp-sw' + (sp.on ? ' on' : ''), sp.on ? 'ON' : 'OFF'); sw.title = 'Click to show or hide this sprite';
    sw.onclick = (e) => { e.stopPropagation(); sp.on = !sp.on; VJ.changed(); rerender(); };
    const nm = el('input'); nm.type = 'text'; nm.value = sp.name; nm.className = 'sp-name'; nm.oninput = () => { sp.name = nm.value; VJ.changed(); };
    nm.onclick = (e) => e.stopPropagation();
    const b = el('div', 'sp-btns');
    if (isDrawn(sp)) { const ed = el('button', null, 'Edit'); ed.onclick = (e) => { e.stopPropagation(); openEditor(sp); }; b.appendChild(ed); }
    const dup = el('button', null, 'Copy'); dup.onclick = (e) => { e.stopPropagation(); const c = Object.assign({}, sp, { id: uid(), name: sp.name + ' copy', x: Math.min(0.95, sp.x + 0.08), y: Math.min(0.95, sp.y + 0.08) }); const i = list().indexOf(sp); list().splice(i + 1, 0, c); selectedId = c.id; VJ.changed(); rerender(); };
    const del = el('button', null, 'Delete'); del.onclick = (e) => { e.stopPropagation(); const i = list().indexOf(sp); if (i >= 0) list().splice(i, 1); if (selectedId === sp.id) selectedId = null; VJ.changed(); rerender(); };
    b.append(dup, del);
    head.append(sw, thumb(sp), nm, b);
    row.appendChild(head);
    row.onclick = () => { selectedId = sp.id; document.querySelectorAll('.sp-item').forEach(r => r.classList.toggle('sel', r.dataset.spid === sp.id)); };
    const ctl = el('div', 'sp-ctl');
    VJ.slider(ctl, 'Left / right', 0, 1, 0.005, () => sp.x, v => sp.x = v, v => Math.round(v * 100) + '%');
    VJ.slider(ctl, 'Up / down', 0, 1, 0.005, () => sp.y, v => sp.y = v, v => Math.round(v * 100) + '%');
    VJ.slider(ctl, 'Size', 0.1, 4, 0.05, () => sp.scale, v => sp.scale = v, v => v.toFixed(2) + '×');
    VJ.slider(ctl, 'Rotation', -180, 180, 1, () => sp.rot, v => sp.rot = v, v => v + '°');
    VJ.slider(ctl, 'Opacity', 0, 1, 0.01, () => sp.opacity, v => sp.opacity = v, v => Math.round(v * 100) + '%');
    if ((sp.frames | 0) > 1) VJ.slider(ctl, 'Animation fps', 1, 30, 1, () => sp.fps, v => sp.fps = v, v => v + ' fps');
    VJ.selectRow(ctl, 'Moves to beat', BEATS, () => sp.beat, v => sp.beat = v);
    numInput(ctl, 'Sheet frames', () => sp.frames, v => { sp.frames = v; if (!sp.cols || sp.cols > v) sp.cols = v; }, 1, 256);
    numInput(ctl, 'Frames per row', () => sp.cols || sp.frames, v => sp.cols = v, 1, 256);
    VJ.check(ctl, 'Flip', () => sp.flip, v => sp.flip = v);
    VJ.check(ctl, 'Smooth (off = crisp pixels)', () => sp.smooth, v => sp.smooth = v);
    row.appendChild(ctl);
    return row;
  }

  function render(body) {
    if (editor) { renderEditor(body); return; }
    if (!VJ.feature('sprites')) {
      const ban = el('button', 'sp-banner', 'Sprites are OFF — click here to turn them on');
      ban.onclick = () => { const chip = document.querySelector('#chips .chip[data-k="sprites"]'); if (chip) chip.click(); else { VJ.S.features.sprites = true; VJ.changed(); } rerender(); };
      body.appendChild(ban);
    }
    const bar = el('div', 'sp-bar');
    const imp = el('button', 'accent', '+ Import image'); imp.onclick = browse;
    const dr = el('button', null, '+ Draw sprite'); dr.onclick = () => openEditor(null);
    bar.append(imp, dr, el('span', 'hint', 'Drop PNG / WebP / GIF files here. Sprite sheets (frames side by side) animate; a GIF is used as a single still unless you set its frames.'));
    body.appendChild(bar);
    const items = list();
    if (!items.length) body.appendChild(el('div', 'empty', 'No sprites yet. Import an image or draw one, then drag it on the output preview or use the sliders.'));
    const wrap = el('div', 'sp-list'); items.forEach(sp => wrap.appendChild(renderRow(sp))); body.appendChild(wrap);
    body.ondragover = (e) => { e.preventDefault(); body.classList.add('sp-over'); };
    body.ondragleave = () => body.classList.remove('sp-over');
    body.ondrop = (e) => { e.preventDefault(); body.classList.remove('sp-over'); if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files); };
  }
  VJ.registerTab('sprites', 'Sprites', render);

  /* ---------- drag the selected sprite on the output preview ---------- */
  const prev = document.getElementById('prev');
  if (prev) {
    let drag = false;
    const move = (e) => {
      const sp = list().find(s => s.id === selectedId); if (!sp) return;
      const r = prev.getBoundingClientRect();
      sp.x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); sp.y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    };
    prev.addEventListener('pointerdown', (e) => { if (!isActive() || !selectedId || !VJ.feature('sprites')) return; drag = true; prev.setPointerCapture(e.pointerId); move(e); });
    prev.addEventListener('pointermove', (e) => { if (drag) move(e); });
    prev.addEventListener('pointerup', () => { if (!drag) return; drag = false; VJ.changed(); rerender(); });
  }

  VJ.on('feature', (e) => { if (e && e.k === 'sprites') rerender(); });
  VJ.on('load', () => { selectedId = null; editor = null; imgCache.clear(); rerender(); });

  VJ.sprites = { add, newSprite, list, openEditor, pixelsToDataUrl, getImg, importFiles, select: (id) => { selectedId = id; }, get editor() { return editor; } };
})();
