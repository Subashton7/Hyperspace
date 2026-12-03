'use strict';
// Folder imports: a whole VJ pack at once (videos + images), "one subfolder = one layer", and a conversion queue tab.
(() => {
  const VJ = window.VJ, el = VJ.el;
  const S = () => VJ.S;
  const MEDIA = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|mxf|png|jpe?g|gif|webp|bmp)$/i;
  const IMAGE = /\.(png|jpe?g|gif|webp|bmp)$/i;
  const isMedia = (f) => /^(video|image)\//.test(f.type || '') || MEDIA.test(f.name);
  const relOf = (f) => f.webkitRelativePath || f.__rel || f.name;
  const tick = () => new Promise(r => setTimeout(r, 0));

  /* ---------------- pick a folder (hidden <input webkitdirectory>) ---------------- */
  function pickFolder() {
    return new Promise((res) => {
      const inp = el('input'); inp.type = 'file'; inp.webkitdirectory = true; inp.multiple = true; inp.hidden = true; inp.id = 'fol-input';
      document.body.appendChild(inp);
      let done = false;
      const fin = (v) => { if (done) return; done = true; inp.remove(); res(v); };
      inp.onchange = () => fin([...inp.files]);
      inp.addEventListener('cancel', () => fin([]));
      inp.click();
    });
  }

  /* ---------------- plan: which file goes to which (layer, column) ---------------- */
  function groupFiles(files, perSub) {
    const media = files.filter(isMedia).sort((a, b) => relOf(a).localeCompare(relOf(b), undefined, { numeric: true }));
    if (!perSub) return [{ name: '', files: media }];
    const groups = new Map();
    media.forEach(f => { const parts = relOf(f).split('/'); const sub = parts.length > 2 ? parts[1] : ''; if (!groups.has(sub)) groups.set(sub, []); groups.get(sub).push(f); });
    return [...groups.entries()].map(([name, fl]) => ({ name, files: fl }));
  }
  function subfolderCount(files) { const s = new Set(); files.filter(isMedia).forEach(f => { const p = relOf(f).split('/'); if (p.length > 2) s.add(p[1]); }); return s.size; }
  function clipFor(f) {
    const real = typeof File !== 'undefined' && f instanceof File;
    const kind = (/^image\//.test(f.type || '') || IMAGE.test(f.name)) ? 'image' : 'video';
    return {
      name: f.name.replace(/\.[^.]+$/, ''),
      url: real ? VJ.fileUrl(f) : (f.__url || ''),
      src: real ? (window.vjapi ? window.vjapi.pathFor(f) : '') : (f.__path || ''),
      kind, loop: true, speed: 1, fit: 'contain'
    };
  }
  function ensureLayerRow(l) {
    while (l >= S().layers.length) { VJ.addLayer(); VJ.moveLayer(0, S().layers.length - 1); } // addLayer puts it on top; send it to the bottom
  }
  function nextEmpty(l, from) { const row = S().layers[l].clips; for (let c = from; c < row.length; c++) if (!row[c]) return c; return -1; }

  /* ---------------- do the import ---------------- */
  async function importFiles(files, opts = {}) {
    const startLayer = Math.max(0, opts.layer | 0), perSub = !!opts.perSubfolder;
    const groups = groupFiles(files, perSub).filter(g => g.files.length);
    let n = 0, row = startLayer, skipped = 0;
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      let l = perSub ? startLayer + gi : row;
      ensureLayerRow(l);
      let c = 0, tY = performance.now();
      for (const f of g.files) {
        // next free slot, going right then down (flat mode) / right only with new columns (one-subfolder-per-layer mode)
        let slot = nextEmpty(l, c);
        while (slot < 0 && !perSub && l < S().layers.length - 1) { l++; c = 0; slot = nextEmpty(l, 0); }
        if (slot < 0) slot = Math.max(S().cols, c); // run out of room: new columns are added by VJ.addClip
        const clip = clipFor(f);
        if (!clip.url) { skipped++; continue; }
        VJ.addClip(clip, l, slot); n++; c = slot + 1;
        if (performance.now() - tY > 40) { await tick(); tY = performance.now(); }
      }
      row = l;
    }
    VJ.changed(); VJ.renderTab();
    return { imported: n, skipped, groups: groups.length };
  }

  /* ---------------- confirm dialog ---------------- */
  function confirmImport(files, title, hint) {
    return new Promise((res) => {
      const media = files.filter(isMedia); const vids = media.filter(f => !IMAGE.test(f.name) && !/^image\//.test(f.type || '')).length;
      const ov = el('div', 'fol-modal'); const box = el('div', 'fol-box'); ov.appendChild(box);
      box.appendChild(el('div', 'ptitle', title));
      if (hint) box.appendChild(el('div', 'src-hint', hint));
      if (!media.length) {
        box.appendChild(el('div', 'fol-msg', 'No videos or images found in that folder.'));
        const ok = el('button', 'accent', 'OK'); ok.onclick = () => { ov.remove(); res(null); }; box.appendChild(ok); document.body.appendChild(ov); return;
      }
      const s = S(); const subs = subfolderCount(files);
      const deck = s.decks && s.decks[s.deck] ? s.decks[s.deck].name : 'this deck';
      const sum = el('div', 'fol-msg'); box.appendChild(sum);
      const row1 = el('div', 'ctlrow sel'); row1.append(el('label', null, 'Start at layer'));
      const sel = el('select'); s.layers.forEach((L, i) => { const o = el('option', null, L.name); o.value = i; sel.appendChild(o); }); row1.appendChild(sel); box.appendChild(row1);
      let perSub = false, subRow = null;
      if (subs > 0) {
        subRow = el('label', 'fol-check'); const cb = el('input'); cb.type = 'checkbox';
        cb.onchange = () => { perSub = cb.checked; refresh(); };
        subRow.append(cb, document.createTextNode(' One subfolder = one layer (' + subs + ' subfolders)')); box.appendChild(subRow);
      }
      function refresh() {
        const l = s.layers[+sel.value];
        sum.textContent = 'Import ' + media.length + ' clips (' + vids + ' videos, ' + (media.length - vids) + ' images) into ' + deck + ', ' + (l ? l.name : 'layer 1') +
          (perSub ? ' and the layers below it, one subfolder per layer' : ' starting at the first empty slot, filling right then down') + '?';
      }
      sel.onchange = refresh; refresh();
      box.appendChild(el('div', 'src-hint', 'ProRes .mov files are converted automatically (see the Convert tab).'));
      const row = el('div', 'row'); row.style.marginTop = '10px';
      const go = el('button', 'accent', 'Import'), no = el('button', null, 'Cancel');
      go.onclick = () => { ov.remove(); res({ layer: +sel.value, perSubfolder: perSub }); }; no.onclick = () => { ov.remove(); res(null); };
      row.append(go, no); box.appendChild(row); document.body.appendChild(ov);
    });
  }
  async function folderFlow(title, hint) {
    const files = await pickFolder(); if (!files.length) return null;
    const opts = await confirmImport(files, title, hint); if (!opts) return null;
    const r = await importFiles(files, opts);
    toast(r.imported + ' clips imported' + (r.skipped ? ', ' + r.skipped + ' skipped' : '') + '.');
    return null;
  }
  function toast(msg) { const t = el('div', 'fol-toast', msg); document.body.appendChild(t); setTimeout(() => t.remove(), 4000); }

  VJ.registerSourceType({ label: 'Folder of clips', create: () => folderFlow('Import a folder of clips', 'Pick the folder; every video and image inside it (including subfolders) is added to the library and the grid.') });
  // HYPERSPACE's own visuals are drawn live by its code (renderer/crate-vj.js), not stored as video/image files,
  // so there is nothing to browse inside C:\dev\hyperspace. This entry imports loops you have exported or saved from it.
  VJ.registerSourceType({ label: 'HYPERSPACE visuals folder', create: () => folderFlow('Import HYPERSPACE visuals', 'HYPERSPACE draws its visuals live, so there are no loop files in C:\\dev\\hyperspace. Pick the folder where you keep exported HYPERSPACE loops (or use "+ HYPERSPACE" to capture its window live).') });

  /* ---------------- Convert tab (conversion queue) ---------------- */
  const jobs = new Map(); // src path -> { name, pct, state }
  const nameFor = (src) => { let nm = src.split(/[\\/]/).pop(); try { const all = [...S().library]; S().layers.forEach(L => L.decks.forEach(d => d.forEach(c => c && all.push(c)))); const c = all.find(x => x.src === src); if (c) nm = c.name; } catch (e) {} return nm; };
  // a clip counts as converted once its url no longer points at the original file
  const norm = (x) => String(x || '').split(String.fromCharCode(92)).join('/').toLowerCase();
  const isOriginal = (c) => { try { return norm(VJ.urlToPath ? VJ.urlToPath(c.url) : decodeURIComponent(c.url).replace(/^file:\/\/\//, '')) === norm(c.src); } catch (e) { return false; } };
  const convertedUrl = (c) => !isOriginal(c);
  function sweep() { // mark finished / failed jobs by looking at the clips and slot labels
    const all = [...S().library]; S().layers.forEach(L => L.decks.forEach(d => d.forEach(c => c && all.push(c))));
    jobs.forEach((j, src) => {
      const cl = all.filter(c => c.src === src);
      if (cl.length && cl.every(c => convertedUrl(c))) j.state = 'done';
      else if (j.state !== 'done') { const bad = [...document.querySelectorAll('.slot .nm')].some(n => n.textContent === 'Cannot play'); if (bad && j.pct >= 99) j.state = 'failed'; }
    });
  }
  if (window.vjapi && window.vjapi.onProgress) window.vjapi.onProgress((src, pct) => { const j = jobs.get(src) || { name: nameFor(src), pct: 0, state: 'working' }; j.pct = pct; if (j.state !== 'done') j.state = 'working'; jobs.set(src, j); });
  VJ.on('state', () => { if (jobs.size) sweep(); });
  let view = null;
  VJ.registerTab('convert', 'Convert', (body) => {
    const note = el('div', 'src-hint', 'Videos the player cannot play directly (ProRes .mov and similar) are converted once to a smooth H.264 / VP9 copy, then cached. Clips appear in the grid straight away and start working when their conversion finishes.');
    const list = el('div', 'fol-queue'); body.append(note, list); view = list;
    const clearBtn = el('button', null, 'Clear finished'); clearBtn.style.marginTop = '8px'; clearBtn.onclick = () => { jobs.forEach((j, k) => { if (j.state !== 'working') jobs.delete(k); }); draw(); }; body.appendChild(clearBtn);
    draw();
  });
  function draw() {
    if (!view || !document.body.contains(view)) return;
    sweep();
    if (!jobs.size) { view.innerHTML = ''; view.appendChild(el('div', 'empty', 'Nothing converting right now.')); return; }
    const sig = [...jobs.entries()].map(([k, j]) => k + j.state + j.pct).join('|');
    if (view.dataset.sig === sig) return; view.dataset.sig = sig; view.innerHTML = '';
    jobs.forEach((j) => {
      const r = el('div', 'fol-job'); r.appendChild(el('span', 'fol-jn', j.name));
      const bar = el('div', 'src-bar'); const f = el('div'); f.style.width = (j.state === 'done' ? 100 : j.pct) + '%'; bar.appendChild(f); r.appendChild(bar);
      r.appendChild(el('span', 'fol-js', j.state === 'done' ? 'Done' : j.state === 'failed' ? 'Failed' : j.pct + '%')); view.appendChild(r);
    });
  }
  VJ.onFrame(() => { if (view) { const now = performance.now(); if (!draw.t || now - draw.t > 300) { draw.t = now; draw(); } } });

  VJ.folders = { importFiles, groupFiles, pickFolder, jobs };
})();
