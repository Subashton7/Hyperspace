// WHITEBOARD (HYPERSPACE Core module): an endless board for sticky notes, shapes, arrows and a pencil, where Claude
// (or the offline organizer when there is no Claude) lays ideas out as steps, timelines, groups or a mind map.
// Runs in three places with the same file: the HYPERSPACE page (#view-whiteboard, add-on loader), the web demo and
// the off-screen tests. It needs organize.js loaded first (window.hsWbOrganize). The app is optional: when `hs` is
// there and has a Claude API key, ASK CLAUDE goes through HYPERSPACE's own Claude hook-up (claudeApiSend, same budget
// and cost meter as the CLAUDE tab); otherwise it uses the offline organizer, and COPY PROMPT / PASTE REPLY lets a
// Claude Code or Claude website user do the Claude step by hand.
// Boards are kept in localStorage (hs-wb-*). Export: PNG and the module's own JSON ("kind": "hyperspace-whiteboard"), which IMPORT reads back.
// Pictures: paste one (Ctrl+V), drag picture files onto the board, or the IMAGE button (I). They are shrunk to at most
// 2400 px. The picture data is kept in IndexedDB (localStorage is far too small for photos); EXPORT puts it back inside
// the file, so an exported board is still one self-contained file. The app's page rules do not allow blob: pictures, so
// files are read with createImageBitmap (data: addresses for SVG), never URL.createObjectURL.
// Infinite zoom: coordinates are doubles and everything is drawn in screen space from them (nothing is a scaled bitmap).
// Each item has a scale `s` (default 1) = how big one of its "pixels" is on the board; new things get s = 1 / zoom, so
// what you draw while zoomed in is tiny on the board and normal size on your screen. Only items in view are drawn.
// Keys (only while the board is on screen and you are not typing): V select · B box-select · N note · R box · O ellipse ·
// D diamond · A arrow · P pencil · T text · I picture · H hand · drag empty space or Space+drag pan · Shift+drag box-select ·
// wheel / pinch zoom · Ctrl+Z / Ctrl+Y undo/redo · Del delete · Ctrl+D duplicate · Ctrl+A all · 0 fit · 1 = 100% · Esc clear.
(() => {
  const root = document.getElementById('view-whiteboard');
  if (!root || root.dataset.wb) return;
  root.dataset.wb = '1';
  const O = window.hsWbOrganize;
  const H = typeof window.hs !== 'undefined' && window.hs && !window.hs.remote && typeof window.hs.call === 'function' ? window.hs : null;
  const NS = 'http://www.w3.org/2000/svg';
  const COLORS = ['#00FF88', '#3FF2FF', '#FF2E9A', '#9B4DFF', '#FFDC3C', '#BEFFD7'];
  const FONT = "'PxPlus IBM VGA 9x16', 'Courier New', monospace";
  const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } }, del(k) { try { localStorage.removeItem(k); } catch {} } };
  const uid = () => Math.random().toString(36).slice(2, 9);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  const ZMIN = 1e-9, ZMAX = 1e9; // a billion times out or in: as good as endless, and the maths stays exact
  const S = (it) => (it && it.s) || 1; // an item's scale
  const setS = (it, s) => { if (Math.abs(s - 1) > 1e-9) it.s = clamp(s, 1e-10, 1e10); else delete it.s; return it; };
  const median = (list, d) => { if (!list.length) return d; const a = list.slice().sort((x, y) => x - y); return a[a.length >> 1]; };

  root.innerHTML = `
  <div class="wb">
    <div class="wb-top">
      <span class="wb-brand">&gt; WHITEBOARD<span class="wb-cur">_</span></span>
      <select class="wb-boards" title="Your boards"></select>
      <input class="wb-name" spellcheck="false" maxlength="60" title="Board name" />
      <span class="wb-unsaved" hidden title="This board could not be saved just now. It stays here until a save works. Use EXPORT to keep a file.">NOT SAVED</span>
      <button class="wb-b" data-act="new" title="Start a new empty board">NEW</button>
      <button class="wb-b" data-act="delboard" title="Delete this board (asks first)">DELETE</button>
      <button class="wb-b" data-act="restoredel" title="Bring back the board you deleted last" hidden>RESTORE</button>
      <span class="wb-sep">//</span>
      <button class="wb-b" data-act="png" title="Save the board (or the selection) as a picture">PNG</button>
      <button class="wb-b" data-act="json" title="Save the board as a file you can import again">EXPORT</button>
      <button class="wb-b" data-act="import" title="Open a board file you exported before">IMPORT</button>
      <input type="file" class="wb-file" accept=".json,application/json" hidden />
      <span class="wb-grow"></span>
      <span class="wb-ai" title="Where ASK CLAUDE sends its work"></span>
    </div>
    <div class="wb-body">
      <div class="wb-tools">
        ${[['select', 'V', 'Select and move things; drag empty space to move around; Shift+drag to box-select', '<path d="M-5,-8 L6,2 L1,2.5 L4,8 L2,9 L-1,3.5 L-5,7 Z"/>'],
           ['area', 'B', 'Box-select: drag around things (or draw an empty box for ASK CLAUDE to fill)', '<path d="M-8,-8 H-4 M-1,-8 H3 M6,-8 H8 V-5 M8,-1 V3 M8,6 V8 H5 M1,8 H-3 M-6,8 H-8 V5 M-8,1 V-3 M-8,-6 V-8"/>'],
           ['hand', 'H', 'Move around the board (or hold Space, or drag with the middle button)', '<path d="M-4,8 V-3 M-1,8 V-7 M2,8 V-6 M5,8 V-2 M-7,1 L-4,8 H5"/>'],
           ['note', 'N', 'Sticky note', '<rect x="-7" y="-7" width="14" height="14"/><path d="M-4,-2 H4 M-4,2 H2"/>'],
           ['rect', 'R', 'Box', '<rect x="-8" y="-6" width="16" height="12"/>'],
           ['ellipse', 'O', 'Ellipse', '<ellipse rx="8" ry="6"/>'],
           ['diamond', 'D', 'Diamond (a decision)', '<path d="M0,-8 L8,0 L0,8 L-8,0 Z"/>'],
           ['arrow', 'A', 'Arrow (drag from one thing to another to connect them)', '<path d="M-8,6 L7,-5 M1,-6 L7,-5 L6,1"/>'],
           ['pen', 'P', 'Pencil', '<path d="M-7,7 L-6,3 L5,-8 L8,-5 L-3,6 Z M3,-6 L6,-3"/>'],
           ['text', 'T', 'Text', '<path d="M-6,-7 H6 M0,-7 V8 M-3,8 H3"/>']]
          .map(([t, k, tip, svg]) => `<button class="wb-tool" data-tool="${t}" title="${tip} (${k})"><svg viewBox="-10 -10 20 20">${svg}</svg><i>${k}</i></button>`).join('')}
        <button class="wb-tool" data-act="image" title="Add a picture, like your logo (I). You can also paste one or drag a picture file onto the board."><svg viewBox="-10 -10 20 20"><rect x="-8" y="-7" width="16" height="14"/><circle cx="-3" cy="-2" r="1.6"/><path d="M-8,6 L-2,1 L2,4 L5,1 L8,4"/></svg><i>I</i></button>
        <input type="file" class="wb-imgfile" accept="image/*,.heic,.heif" multiple hidden />
        <div class="wb-sw"></div>
        <button class="wb-tool" data-act="undo" title="Undo (Ctrl+Z)"><svg viewBox="-10 -10 20 20"><path d="M-6,-2 H3 A4,4 0 0 1 3,6 H-2 M-3,-6 L-7,-2 L-3,2"/></svg></button>
        <button class="wb-tool" data-act="redo" title="Redo (Ctrl+Y)"><svg viewBox="-10 -10 20 20"><path d="M6,-2 H-3 A4,4 0 0 0 -3,6 H2 M3,-6 L7,-2 L3,2"/></svg></button>
        <button class="wb-tool" data-act="fit" title="Show everything (0)"><svg viewBox="-10 -10 20 20"><path d="M-8,-4 V-8 H-4 M4,-8 H8 V-4 M8,4 V8 H4 M-4,8 H-8 V4"/></svg></button>
        <button class="wb-tool" data-act="del" title="Delete the selection (Del)"><svg viewBox="-10 -10 20 20"><path d="M-6,-5 H6 M-4,-5 L-3,8 H3 L4,-5 M-2,-5 V-8 H2 V-5"/></svg></button>
      </div>
      <div class="wb-stage" tabindex="0">
        <svg class="wb-svg"><defs>
          <pattern id="wb-dots" class="wb-dots" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1.1" fill="#1A5C38"/></pattern>
          <marker id="wb-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 Z" fill="context-stroke"/></marker>
          <filter id="wb-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
        </defs><rect class="wb-grid" width="100%" height="100%" fill="url(#wb-dots)"/><g class="wb-world"></g><g class="wb-over"></g></svg>
        <textarea class="wb-edit" spellcheck="false" hidden></textarea>
        <div class="wb-zoombar"><button class="wb-b" data-act="fit" title="Show everything on the board (0)">ZOOM TO FIT</button><button class="wb-b" data-act="zoomout" title="Zoom out">−</button><button class="wb-b wb-zoom" data-act="zoom100" title="How far you are zoomed. Click for 100% (1)"></button><button class="wb-b" data-act="zoomin" title="Zoom in">+</button></div>
        <div class="wb-hint">double-click to write · drag to move around · wheel to zoom · Shift+drag to box-select</div>
      </div>
      <div class="wb-side">
        <div class="wb-h">&gt; ASK CLAUDE</div>
        <div class="wb-scope"></div>
        <textarea class="wb-ask" spellcheck="false" placeholder="Ask for a change (&quot;put my logo in the green box&quot;, &quot;make these pink&quot;) or describe a plan / paste notes to lay out. Dates and @owners make a timeline, headings make groups, A -> B makes arrows."></textarea>
        <div class="wb-modes">${['auto', 'edit', 'flow', 'timeline', 'groups', 'mindmap'].map((m) => `<button class="wb-mode" data-mode="${m}" title="${{ auto: 'Let it tell a change (put this in that, recolour, move) from a plan to lay out', edit: 'Change the things already on the board: move, resize, recolour, put one thing inside another', flow: 'Steps in order with arrows', timeline: 'Dates along the top, one row per owner', groups: 'Cards sorted into labelled groups', mindmap: 'One idea in the middle, branches around it' }[m]}">${m === 'mindmap' ? 'MIND MAP' : m.toUpperCase()}</button>`).join('')}</div>
        <button class="wb-go">ORGANIZE ▶</button>
        <button class="wb-b wb-local" title="Lay it out right now on this PC, no Claude needed">OFFLINE ORGANIZE</button>
        <div class="wb-out"></div>
        <details class="wb-manual"><summary>USE CLAUDE BY HAND</summary>
          <p>No API key? Copy the prompt into Claude (Claude Code, the Claude app or the Claude website), then paste its reply here.</p>
          <button class="wb-b" data-act="copyprompt">COPY PROMPT</button>
          <textarea class="wb-reply" spellcheck="false" placeholder="paste Claude's reply here"></textarea>
          <button class="wb-b" data-act="applyreply">APPLY REPLY</button>
        </details>
        <div class="wb-h">&gt; SELECTION</div>
        <div class="wb-selinfo">nothing selected</div>
        <div class="wb-colors">${COLORS.map((c) => `<button class="wb-col" data-col="${c}" style="--c:${c}" title="Colour"></button>`).join('')}</div>
      </div>
    </div>
  </div>`;

  const $ = (s) => root.querySelector(s);
  const svg = $('.wb-svg'), world = $('.wb-world'), over = $('.wb-over'), stage = $('.wb-stage'), editor = $('.wb-edit');

  // ---------- boards ----------
  const IDX = 'hs-wb-boards', CUR = 'hs-wb-current';
  let boards = []; try { boards = JSON.parse(ls.get(IDX) || '[]'); } catch {} if (!Array.isArray(boards)) boards = [];
  let B = null; // { id, name, items:[], view:{x,y,z} }
  const blank = (name) => ({ id: uid(), name: name || 'BOARD ' + (boards.length + 1), items: [], view: { x: 0, y: 0, z: 1 } });
  function saveIndex() { return ls.set(IDX, JSON.stringify(boards)); }
  function openBoard(id) {
    flushSave(); flushBackups();
    let b = null; try { b = JSON.parse(ls.get('hs-wb-b-' + id) || 'null'); } catch {}
    const known = boards.find((x) => x.id === id);
    B = b && Array.isArray(b.items) ? { id, name: String(b.name || 'BOARD'), items: sanitize(b.items), view: b.view || { x: 0, y: 0, z: 1 } }
      : Object.assign(blank(known && known.name), { id: /^[\w-]{1,40}$/.test(id || '') ? id : uid() }); // listed but never saved: same id, same name
    const v = B.view; B.view = { x: num(v.x, 0), y: num(v.y, 0), z: clamp(num(v.z, 1), ZMIN, ZMAX) };
    if (!boards.find((x) => x.id === B.id)) { boards.push({ id: B.id, name: B.name, t: Date.now() }); saveIndex(); }
    if (!b) ls.set('hs-wb-b-' + B.id, JSON.stringify(B));
    ls.set(CUR, B.id); undoS = []; redoS = []; sel.clear(); lastBox = null; fillBoards(); draw(); ready = hydrate();
  }
  // ---------- safety copies ----------
  // Each board is also written (text only, pictures stay in IndexedDB) to a file in the app's data folder, at most once every
  // 30 s per board, and when you switch boards or leave. Without the app (the website demo) there is no backend: nothing here runs.
  // NOT SAVED shows while the page storage refuses a board or a safety copy failed, and goes away once saves work again.
  const BK_GAP = 30000;
  let lsBad = false; const bkFail = new Set();
  let bk = H ? (name, ...a) => { try { return Promise.resolve(H.call(name, ...a)); } catch (e) { return Promise.reject(e); } } : null;
  // the app may not have this module's background side (an older add-on copy): then there are no copies and no warning about them
  const noBackend = (e) => { if (!bk || !/no such call/i.test(String(e && e.message))) return false; bk = null; bkFail.clear(); bkText.clear(); badge(); const r = $('[data-act="restoredel"]'); if (r) r.hidden = true; return true; };
  function badge() { const el = $('.wb-unsaved'); if (el) el.hidden = !(lsBad || bkFail.size); }
  const bkLast = new Map(), bkText = new Map(), bkTimer = new Map(); // board id -> time of last copy / newest text waiting / timer
  function backupText(b) { // the board as text for a copy: pictures only as pointers
    return JSON.stringify(b, function (k, v) {
      if (k === 'ref') return undefined;
      if (k !== 'src' || typeof v !== 'string') return v;
      if (!v && this.ref) return 'idb:' + this.ref;
      return v.startsWith('data:') ? 'idb:' + picKey(v) : v;
    });
  }
  function sendBackup(id) {
    clearTimeout(bkTimer.get(id)); bkTimer.delete(id);
    const text = bkText.get(id); if (!text || !bk) return;
    bkText.delete(id); bkLast.set(id, Date.now());
    bk('whiteboardBackupSave', id, text).then(() => { bkFail.delete(id); badge(); }, (e) => {
      if (noBackend(e)) return;
      bkFail.add(id); badge();
      if (!bkText.has(id)) bkText.set(id, text);
      if (!bkTimer.has(id)) bkTimer.set(id, setTimeout(() => sendBackup(id), BK_GAP)); // try again
    });
  }
  function backupLater(id, text) {
    if (!bk) return;
    bkText.set(id, text);
    const wait = (bkLast.get(id) || 0) + BK_GAP - Date.now();
    if (wait <= 0) sendBackup(id); else if (!bkTimer.has(id)) bkTimer.set(id, setTimeout(() => sendBackup(id), wait));
  }
  const flushBackups = () => { for (const id of [...bkText.keys()]) sendBackup(id); };
  let saveT = 0;
  const boardText = (b) => JSON.stringify(b, function (k, v) {
    if (k === 'ref') return undefined;
    if (k !== 'src' || typeof v !== 'string') return v;
    if (!v && this.ref) return 'idb:' + this.ref; // the picture is still loading: keep pointing at it
    const key = v.startsWith('data:') ? picKey(v) : '';
    return key && kept.has(key) ? 'idb:' + key : v;
  });
  function writeBoard() {
    clearTimeout(saveT); saveT = 0;
    const ok = ls.set('hs-wb-b-' + B.id, boardText(B));
    const e = boards.find((x) => x.id === B.id); let okIdx = true; if (e) { e.name = B.name; e.t = Date.now(); okIdx = saveIndex(); }
    lsBad = !(ok && okIdx); badge();
    backupLater(B.id, backupText(B)); // a failed local save still gets its safety copy
    if (!ok) status('This board could not be saved on this PC (storage is full). Use EXPORT to save it as a file.', 'warn');
  }
  function save() { clearTimeout(saveT); saveT = setTimeout(writeBoard, 300); }
  const flushSave = () => { if (saveT && B) writeBoard(); flushBackups(); };
  window.addEventListener('pagehide', flushSave);
  window.addEventListener('beforeunload', flushSave);

  // picture data lives in IndexedDB, keyed by its own contents; boards in localStorage only point at it ("idb:<key>")
  const picStore = new Map(), kept = new Set(), keyMemo = new Map();
  function picKey(src) {
    let k = keyMemo.get(src); if (k) return k;
    let a = 2166136261, b = 5381;
    for (let i = 0; i < src.length; i++) { const c = src.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; }
    k = 'p' + src.length.toString(36) + '-' + (a >>> 0).toString(36) + '-' + (b >>> 0).toString(36);
    keyMemo.set(src, k); picStore.set(k, src);
    return k;
  }
  const db = new Promise((res) => {
    try {
      const o = indexedDB.open('hs-wb', 1);
      o.onupgradeneeded = () => o.result.createObjectStore('pics');
      o.onsuccess = () => res(o.result); o.onerror = () => res(null); o.onblocked = () => res(null);
    } catch { res(null); }
  });
  const tx = async (mode, fn) => {
    const d = await db; if (!d) return false;
    return new Promise((res) => { try { const t = d.transaction('pics', mode); fn(t.objectStore('pics')); t.oncomplete = () => res(true); t.onerror = t.onabort = () => res(false); } catch { res(false); } });
  };
  async function keepPic(src) { // resolves true once the picture is safely stored
    const key = picKey(src); if (kept.has(key)) return true;
    const ok = await tx('readwrite', (st) => st.put(src, key));
    if (ok) kept.add(key);
    return ok;
  }
  // only the open board's pictures are read into memory; the others stay in storage until their board is opened
  function hydrate() {
    const want = [...new Set(B.items.filter((it) => it.type === 'image' && it.ref).map((it) => it.ref))];
    if (!want.length) return Promise.resolve();
    const fill = () => {
      let changed = false;
      for (const it of B.items) if (it.type === 'image' && it.ref && picStore.has(it.ref)) { it.src = picStore.get(it.ref); delete it.ref; changed = true; }
      if (changed) draw();
    };
    return tx('readonly', (st) => { for (const k of want) if (!picStore.has(k)) { const r = st.get(k); r.onsuccess = () => { if (typeof r.result === 'string') { picStore.set(k, r.result); keyMemo.set(r.result, k); kept.add(k); } }; } }).then(fill);
  }
  let ready = Promise.resolve();
  async function startPics() {
    await tx('readonly', (st) => { const r = st.getAllKeys(); r.onsuccess = () => r.result.forEach((k) => kept.add(k)); });
    await hydrate();
    // boards saved by 1.2 and earlier carry their pictures inside localStorage: move them out
    for (const entry of boards) {
      let b = null; try { b = JSON.parse(ls.get('hs-wb-b-' + entry.id) || 'null'); } catch {}
      const inline = b && Array.isArray(b.items) ? b.items.filter((i) => i && i.type === 'image' && typeof i.src === 'string' && IMG_RE.test(i.src)) : [];
      if (!inline.length) continue;
      for (const i of inline) await keepPic(i.src);
      if (entry.id === B.id) writeBoard(); else ls.set('hs-wb-b-' + entry.id, boardText(b));
    }
    sweep();
  }
  // forget stored pictures that no saved board points at any more (only when every board can be read)
  function sweep() {
    let all = '';
    try {
      for (let n = 0; n < localStorage.length; n++) { const k = localStorage.key(n); if (!k.startsWith('hs-wb-b-')) continue; const text = localStorage.getItem(k); JSON.parse(text); all += text; }
    } catch { return; }
    if (!all) return;
    const live = new Set(B.items.map((i) => i.ref || (i.src ? picKey(i.src) : '')));
    const gone = [...kept].filter((k) => !all.includes(k) && !live.has(k));
    if (gone.length) { gone.forEach((k) => kept.delete(k)); tx('readwrite', (st) => gone.forEach((k) => st.delete(k))); }
  }
  function dropPics(gone) { // after a board is deleted: forget pictures no other board points at
    const others = boards.map((x) => ls.get('hs-wb-b-' + x.id) || '').join('');
    const keys = gone.filter((i) => i.type === 'image' && i.src).map((i) => picKey(i.src)).filter((k) => kept.has(k) && !others.includes(k));
    if (keys.length) { keys.forEach((k) => kept.delete(k)); tx('readwrite', (st) => keys.forEach((k) => st.delete(k))); }
  }
  function fillBoards() {
    const s = $('.wb-boards'); s.textContent = '';
    for (const b of boards) { const o = document.createElement('option'); o.value = b.id; o.textContent = b.name; s.appendChild(o); }
    s.value = B.id; $('.wb-name').value = B.name;
  }

  // ---------- items ----------
  const TYPES = new Set(['note', 'rect', 'ellipse', 'diamond', 'text', 'arrow', 'ink', 'frame', 'image']);
  const IMG_RE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/; // pictures only as inline raster data, never a link or an SVG
  const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.toUpperCase() : d);
  function sanitize(list) { // anything that comes from storage, a file or Claude goes through here
    const out = [], ids = new Set(), FAR = 1e15;
    const pos = (v, d) => clamp(num(v, d), -FAR, FAR);
    for (const r of (Array.isArray(list) ? list : []).slice(0, 5000)) {
      if (!r || !TYPES.has(r.type)) continue;
      const it = { id: /^[\w-]{1,40}$/.test(r.id || '') && !ids.has(r.id) ? r.id : uid(), type: r.type, color: hex(r.color, '#00FF88') };
      ids.add(it.id);
      setS(it, num(r.s, 1) > 0 ? num(r.s, 1) : 1);
      const s = S(it), dim = (v, lo, hi, d) => clamp(num(v, d * s), lo * s, hi * s); // size limits are in the item's own pixels
      if (r.type === 'ink') {
        it.pts = (Array.isArray(r.pts) ? r.pts : []).slice(0, 4000).map((p) => [pos(p && p[0], 0), pos(p && p[1], 0)]);
        it.width = clamp(num(r.width, 3), 1, 30);
        if (it.pts.length < 2) continue;
      } else if (r.type === 'arrow') {
        it.from = typeof r.from === 'string' ? r.from.slice(0, 40) : ''; it.to = typeof r.to === 'string' ? r.to.slice(0, 40) : '';
        it.x1 = pos(r.x1, 0); it.y1 = pos(r.y1, 0); it.x2 = pos(r.x2, 100); it.y2 = pos(r.y2, 0);
        it.text = String(r.text || '').slice(0, 200);
      } else if (r.type === 'image') {
        if (typeof r.src !== 'string' || r.src.length > 12e6) continue;
        const ref = /^idb:(p[\w-]{1,60})$/.exec(r.src);
        if (ref) { it.src = picStore.get(ref[1]) || ''; if (!it.src) it.ref = ref[1]; }
        else if (IMG_RE.test(r.src)) it.src = r.src;
        else if (!r.src && typeof r.ref === 'string') { it.src = ''; it.ref = r.ref.slice(0, 64); }
        else continue;
        it.name = String(r.name || 'picture').slice(0, 80);
        it.x = pos(r.x, 0); it.y = pos(r.y, 0); it.w = dim(r.w, 8, 1e6, 200); it.h = dim(r.h, 8, 1e6, 200);
      } else {
        it.x = pos(r.x, 0); it.y = pos(r.y, 0); it.w = dim(r.w, 20, 1e6, 200); it.h = dim(r.h, 16, 1e6, 110);
        it.text = String(r.text || '').slice(0, 4000);
        if (r.tag) it.tag = String(r.tag).slice(0, 80);
        if (r.size) it.size = clamp(num(r.size, 15), 8, 120);
      }
      out.push(it);
    }
    return out;
  }
  const byId = (id) => B.items.find((i) => i.id === id);
  const isBox = (it) => it && it.type !== 'arrow' && it.type !== 'ink';
  function bbox(it) {
    if (isBox(it)) return { x: it.x, y: it.y, w: it.w, h: it.h };
    if (it.type === 'ink') { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of it.pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return { x: a, y: b, w: c - a, h: d - b }; }
    const [p, q] = ends(it); return { x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(p[0] - q[0]), h: Math.abs(p[1] - q[1]) };
  }
  function edgePoint(b, tx, ty) { // where the line from the box centre towards (tx,ty) leaves the box
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2, dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return [cx, cy];
    const m = 6 * S(b), s = Math.min(Math.abs((b.w / 2 + m) / (dx || 1e-300)), Math.abs((b.h / 2 + m) / (dy || 1e-300)));
    return [cx + dx * s, cy + dy * s];
  }
  function ends(a) {
    const f = a.from && byId(a.from), t = a.to && byId(a.to);
    const fc = f ? [f.x + f.w / 2, f.y + f.h / 2] : [a.x1, a.y1], tc = t ? [t.x + t.w / 2, t.y + t.h / 2] : [a.x2, a.y2];
    return [f ? edgePoint(f, tc[0], tc[1]) : fc, t ? edgePoint(t, fc[0], fc[1]) : tc];
  }

  // ---------- drawing ----------
  const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  function wrap(text, w, size) { // monospace: ~0.6em per character
    const per = Math.max(1, Math.floor(w / (size * 0.6))), lines = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/)) {
        if (!word) continue;
        let wd = word;
        while (wd.length > per) { if (line) { lines.push(line); line = ''; } lines.push(wd.slice(0, per)); wd = wd.slice(per); }
        if (!line) line = wd; else if ((line + ' ' + wd).length <= per) line += ' ' + wd; else { lines.push(line); line = wd; }
      }
      lines.push(line);
    }
    return lines;
  }
  function textBlock(g, it, pad, size, center) {
    const lines = wrap(it.text || '', it.w - pad * 2, size), lh = size * 1.3;
    const max = Math.max(1, Math.floor((it.h - pad * 2 - (it.tag ? 18 : 0)) / lh));
    const show = lines.length > max ? lines.slice(0, max - 1).concat([(lines[max - 1] || '').slice(0, -1) + '…']) : lines;
    const top = center ? it.y + it.h / 2 - (show.length * lh) / 2 + size * 0.95 : it.y + pad + size;
    show.forEach((ln, i) => {
      const t = el('text', { x: center ? it.x + it.w / 2 : it.x + pad, y: top + i * lh, 'font-size': size, 'font-family': FONT, fill: it.type === 'text' ? it.color : '#E6FFF1', 'text-anchor': center ? 'middle' : 'start' }, g);
      t.textContent = ln;
    });
  }
  // One item as an SVG group in the item's own pixels (its anchor at 0,0); the view only moves and scales that group,
  // so shapes and letters are always redrawn sharp. lod: text = letters big enough to see, fancy = glow and dashes.
  const anchorOf = (it) => (it.type === 'ink' ? it.pts[0] : it.type === 'arrow' ? ends(it)[0] : [it.x, it.y]);
  function drawItem(it, lod) {
    const g = el('g', { 'data-id': it.id, class: 'wb-it wb-' + it.type });
    const c = it.color, s = S(it), a = anchorOf(it), L = (v, o) => (v - o) / s;
    const w = it.w / s, h = it.h / s;
    if (it.type === 'ink') {
      const d = 'M' + it.pts.map((p) => L(p[0], a[0]).toFixed(2) + ',' + L(p[1], a[1]).toFixed(2)).join(' L');
      el('path', { d, fill: 'none', stroke: c, 'stroke-width': it.width || 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g);
      el('path', { d, fill: 'none', stroke: 'transparent', 'stroke-width': 14, 'vector-effect': 'non-scaling-stroke', class: 'wb-hit' }, g);
    } else if (it.type === 'arrow') {
      const [p, q] = ends(it), x2 = L(q[0], p[0]), y2 = L(q[1], p[1]);
      el('line', { x1: 0, y1: 0, x2, y2, stroke: c, 'stroke-width': 2.2, 'marker-end': 'url(#wb-head)' }, g);
      el('line', { x1: 0, y1: 0, x2, y2, stroke: 'transparent', 'stroke-width': 14, 'vector-effect': 'non-scaling-stroke', class: 'wb-hit' }, g);
      if (it.text && lod.text) { const t = el('text', { x: x2 / 2, y: y2 / 2 - 6, 'font-size': 13, 'font-family': FONT, fill: c, 'text-anchor': 'middle' }, g); t.textContent = it.text; }
    } else if (it.type === 'image') {
      el('rect', { x: 0, y: 0, width: w, height: h, fill: 'transparent' }, g); // something to grab on see-through parts
      if (it.src) el('image', { href: it.src, x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'xMidYMid meet' }, g);
      else { el('rect', { x: 0, y: 0, width: w, height: h, fill: 'none', stroke: c, 'stroke-dasharray': '6 5' }, g); const t = el('text', { x: 8, y: 18, 'font-size': 12, 'font-family': FONT, fill: c }, g); t.textContent = 'LOADING ' + (it.name || 'PICTURE'); }
    } else if (it.type === 'frame') {
      el('rect', { x: 0, y: 0, width: w, height: h, fill: c, 'fill-opacity': 0.04, stroke: c, 'stroke-opacity': 0.6, 'stroke-width': 1.5, ...(lod.fancy ? { 'stroke-dasharray': '6 5' } : {}) }, g);
      if (lod.text) { const t = el('text', { x: 10, y: 20, 'font-size': 14, 'font-family': FONT, fill: c, 'letter-spacing': 2 }, g); t.textContent = it.text || ''; }
    } else if (it.type === 'text') {
      el('rect', { x: 0, y: 0, width: w, height: h, fill: 'transparent' }, g);
      if (lod.text) textBlock(g, { ...it, x: 0, y: 0, w, h }, 2, it.size || 18, false);
    } else {
      const common = { fill: c, 'fill-opacity': it.type === 'note' ? 0.13 : 0.07, stroke: c, 'stroke-width': it.type === 'note' ? 1.5 : 2 };
      if (it.type === 'note' || it.type === 'rect') el('rect', { x: 0, y: 0, width: w, height: h, rx: it.type === 'note' ? 2 : 0, ...common, ...(it.type === 'note' && lod.fancy ? { filter: 'url(#wb-glow)' } : {}) }, g);
      else if (it.type === 'ellipse') el('ellipse', { cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2, ...common }, g);
      else el('path', { d: `M${w / 2},0 L${w},${h / 2} L${w / 2},${h} L0,${h / 2} Z`, ...common }, g);
      if (it.type === 'note') el('path', { d: `M${w - 14},${h} L${w},${h - 14}`, stroke: c, 'stroke-opacity': 0.6 }, g);
      if (lod.text) {
        const inset = it.type === 'diamond' ? { x: w * 0.2, y: h * 0.2, w: w * 0.6, h: h * 0.6, text: it.text, tag: it.tag, type: it.type } : { ...it, x: 0, y: 0, w, h };
        textBlock(g, inset, 10, 15, it.type !== 'note');
        if (it.tag) { const t = el('text', { x: 10, y: h - 9, 'font-size': 12, 'font-family': FONT, fill: c, 'fill-opacity': 0.85 }, g); t.textContent = it.tag; }
      }
    }
    return g;
  }
  // finer detail (made while zoomed in) sits above coarser things; at one zoom level: frames, pencil, arrows, boxes
  const tier = (it) => Math.round(Math.log(S(it)) / Math.log(4));
  function ordered(list) {
    const order = { frame: 0, ink: 1, arrow: 2 };
    return list.slice().sort((a, b) => (tier(b) - tier(a)) || ((order[a.type] ?? 3) - (order[b.type] ?? 3)));
  }
  const stageSize = () => ({ W: svg.clientWidth || 1200, H: svg.clientHeight || 800 });
  // the item's group for this view, or null when it is out of view or too small to see. cache = reuse built groups
  function placeItem(it, v, W, H, cache) {
    const q = bbox(it), s = S(it), z = v.z;
    const x = v.x + q.x * z, y = v.y + q.y * z, w = q.w * z, h = q.h * z, big = Math.max(w, h), k = z * s, m = 40 + 20 * Math.min(k, 50);
    if (x > W + m || y > H + m || x + w < -m || y + h < -m) return null;
    if (big < 0.4 && !(it.type === 'arrow' && (it.from || it.to))) return null;
    if (big < 4) { // a speck: something is in there, zoom in to see it
      const g = el('g', { 'data-id': it.id, class: 'wb-it wb-speck' });
      el('rect', { x, y, width: Math.max(1, w), height: Math.max(1, h), fill: it.color, 'fill-opacity': 0.7 }, g);
      return g;
    }
    if (big > 20000 && (it.type === 'note' || it.type === 'rect' || it.type === 'frame')) { // far bigger than the screen: draw only what shows, exactly
      const g = el('g', { 'data-id': it.id, class: 'wb-it wb-' + it.type });
      const x0 = clamp(x, -200, W + 200), y0 = clamp(y, -200, H + 200), x1 = clamp(x + w, -200, W + 200), y1 = clamp(y + h, -200, H + 200);
      el('rect', { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0), fill: it.color, 'fill-opacity': it.type === 'note' ? 0.13 : it.type === 'frame' ? 0.04 : 0.07, stroke: it.color, 'stroke-width': Math.min(60, 2 * k) }, g);
      return g;
    }
    if (big > 1e7) return null;
    const size = it.type === 'text' ? it.size || 18 : 15;
    const lod = { text: size * k >= 2.5 && size * k <= 2500, fancy: big < 1600 };
    const sig = (lod.text ? 't' : '') + (lod.fancy ? 'f' : '');
    let hit = cache && cache.get(it.id);
    if (!hit || hit.sig !== sig) { hit = { sig, g: drawItem(it, lod), ...(it.type === 'image' && it.src ? { pic: it.src, look: lookOf(it) } : {}) }; if (cache) cache.set(it.id, hit); }
    const a = anchorOf(it);
    hit.g.setAttribute('transform', `translate(${v.x + a[0] * z},${v.y + a[1] * z}) scale(${k})`);
    return hit.g;
  }
  const cache = new Map(); // built groups, reused while only the view moves
  let drawQ = 0, drawT = 0, drawAll = false; // pointer moves redraw at most once per screen frame (big boards stay smooth)
  function schedule(all) {
    drawAll = drawAll || all;
    if (drawQ) return;
    const go = () => { if (!drawQ) return; cancelAnimationFrame(drawQ); clearTimeout(drawT); drawQ = 0; if (drawAll) draw(); else view(); };
    drawQ = requestAnimationFrame(go); drawT = setTimeout(go, 60);
  }
  const drawSoon = () => schedule(true), viewSoon = () => schedule(false);
  // something on the board changed: rebuild, except pictures that look the same (rebuilding them every drag frame is slow)
  const lookOf = (it) => [it.w, it.h, S(it), it.color].join();
  function forget() { for (const [id, hit] of [...cache]) { const it = hit.pic && byId(id); if (!it || it.src !== hit.pic || hit.look !== lookOf(it)) cache.delete(id); } }
  function draw() { forget(); drawAll = false; view(); }
  function view() { // only the view changed
    if (drawQ) { cancelAnimationFrame(drawQ); clearTimeout(drawT); drawQ = 0; if (drawAll) { drawAll = false; forget(); } }
    const v = B.view, { W, H } = stageSize(), nodes = [];
    for (const it of ordered(B.items)) { const g = placeItem(it, v, W, H, cache); if (g) nodes.push(g); }
    const had = world.childNodes;
    if (had.length !== nodes.length || nodes.some((n, i) => had[i] !== n)) world.replaceChildren(...nodes);
    // the dot grid re-spaces itself by 4x steps, so it looks the same however far you zoom
    let sp = 40 * v.z; const step = Math.log(sp / 24) / Math.log(4); sp /= Math.pow(4, Math.floor(step));
    const mod = (n) => ((n % sp) + sp) % sp, dots = $('.wb-dots');
    dots.setAttribute('width', sp); dots.setAttribute('height', sp); dots.setAttribute('x', mod(v.x)); dots.setAttribute('y', mod(v.y));
    $('.wb-zoom').textContent = zoomText(v.z);
    drawSel();
  }
  function zoomText(z) {
    const p = z * 100, n = (v) => v.toLocaleString('en-US', { maximumFractionDigits: v < 1 ? 3 : v < 10 ? 1 : 0 });
    if (p >= 1e9) return n(p / 1e9) + 'B%';
    if (p >= 1e6) return n(p / 1e6) + 'M%';
    if (p < 0.001) return p.toExponential(1) + '%';
    return n(p) + '%';
  }
  const screenBox = (b) => ({ x: B.view.x + b.x * B.view.z, y: B.view.y + b.y * B.view.z, w: b.w * B.view.z, h: b.h * B.view.z });
  function drawSel() { // drawn in screen pixels, so lines and the handle keep their size at any zoom
    over.textContent = '';
    const { W, H } = stageSize();
    const rect = (b, m, attrs) => {
      const q = screenBox(b), x0 = clamp(q.x - m, -50, W + 50), y0 = clamp(q.y - m, -50, H + 50), x1 = clamp(q.x + q.w + m, -50, W + 50), y1 = clamp(q.y + q.h + m, -50, H + 50);
      if (x1 > x0 && y1 > y0) el('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, ...attrs }, over);
    };
    for (const id of sel) { const it = byId(id); if (it) rect(bbox(it), 5, { fill: 'none', stroke: '#3FF2FF', 'stroke-width': 1.5, 'stroke-dasharray': '4 3', class: 'wb-selbox' }); }
    if (sel.size === 1) {
      const it = byId([...sel][0]);
      if (isBox(it)) { const q = screenBox(it); el('rect', { x: q.x + q.w - 5, y: q.y + q.h - 5, width: 10, height: 10, fill: '#3FF2FF', class: 'wb-handle', 'data-handle': it.id }, over); }
    }
    if (lastBox && !sel.size) rect(lastBox, 0, { fill: '#3FF2FF', 'fill-opacity': 0.04, stroke: '#3FF2FF', 'stroke-width': 1, 'stroke-dasharray': '6 4' });
    updSelInfo();
  }

  // ---------- undo / redo ----------
  let undoS = [], redoS = [];
  // picture data is swapped for its short key, so undo snapshots stay small
  const snap = () => JSON.stringify(B.items, (k, v) => (k === 'src' && typeof v === 'string' && v.startsWith('data:') ? 'pic:' + picKey(v) : v));
  const unsnap = (s) => JSON.parse(s, (k, v) => (k === 'src' && typeof v === 'string' && v.startsWith('pic:') ? picStore.get(v.slice(4)) || '' : v));
  function commit(before) { undoS.push(before); if (undoS.length > 150) undoS.shift(); redoS = []; save(); }
  function undo() { if (!undoS.length) return; redoS.push(snap()); B.items = unsnap(undoS.pop()); sel.clear(); draw(); save(); ready = hydrate(); }
  function redo() { if (!redoS.length) return; undoS.push(snap()); B.items = unsnap(redoS.pop()); sel.clear(); draw(); save(); ready = hydrate(); }

  // ---------- coordinates ----------
  const toWorld = (cx, cy) => { const r = svg.getBoundingClientRect(), v = B.view; return [(cx - r.left - v.x) / v.z, (cy - r.top - v.y) / v.z]; };
  function zoomAt(cx, cy, f, now) {
    const r = svg.getBoundingClientRect(), v = B.view, nz = clamp(v.z * f, ZMIN, ZMAX);
    const px = cx - r.left, py = cy - r.top;
    v.x = px - (px - v.x) * (nz / v.z); v.y = py - (py - v.y) * (nz / v.z); v.z = nz;
    if (now) view(); else viewSoon();
    save();
  }
  const zoomMid = (f) => { const r = svg.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f, true); };
  const boundsOf = (list) => {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const it of list) { const q = bbox(it); a = Math.min(a, q.x); b = Math.min(b, q.y); c = Math.max(c, q.x + q.w); d = Math.max(d, q.y + q.h); }
    return { x: a, y: b, w: c - a, h: d - b };
  };
  function fit(items) {
    const list = items || B.items; if (!list.length) { B.view = { x: 40, y: 40, z: 1 }; view(); save(); return; }
    const q = boundsOf(list), r = svg.getBoundingClientRect(), W = r.width || 1000, Hh = r.height || 700, pad = 60;
    const most = 1.5 / list.reduce((m, it) => Math.min(m, S(it)), Infinity); // never blow things up past their own size
    const z = clamp(Math.min((W - pad * 2) / (q.w || 1e-12), (Hh - pad * 2) / (q.h || 1e-12), most), ZMIN, ZMAX);
    B.view = { z, x: W / 2 - (q.x + q.w / 2) * z, y: Hh / 2 - (q.y + q.h / 2) * z };
    view(); save();
  }

  // ---------- tools + pointer ----------
  let tool = 'select', color = '#00FF88', spaceDown = false;
  const sel = new Set();
  let needFit = false; // fit the view once the page is next on screen
  let lastBox = null; // the last box-select area (even an empty one: ASK CLAUDE can fill it)
  function setTool(t) {
    tool = t; root.querySelectorAll('.wb-tool[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    stage.dataset.tool = t;
  }
  let drag = null;
  const itemAt = (e) => { const g = e.target.closest && e.target.closest('.wb-it'); return g ? byId(g.dataset.id) : null; };
  // a box that fills the whole screen is the paper you are working on, not a thing to grab
  const isBackdrop = (it) => { if (!isBox(it)) return false; const { W, H } = stageSize(); return it.w * B.view.z > W * 0.9 && it.h * B.view.z > H * 0.9; };
  function itemFromPoint(cx, cy) {
    for (const n of document.elementsFromPoint(cx, cy)) { const g = n.closest && n.closest('.wb-it'); if (g && root.contains(g)) return byId(g.dataset.id) || null; }
    return null;
  }
  function boxUnder(cx, cy, skip) {
    for (const n of document.elementsFromPoint(cx, cy)) { const g = n.closest && n.closest('.wb-it'); if (g && g.dataset.id !== skip) { const it = byId(g.dataset.id); if (isBox(it) && it.type !== 'frame' && !isBackdrop(it)) return it; } }
    return null;
  }
  const capture = (e) => { try { stage.setPointerCapture(e.pointerId); } catch {} };
  const touches = new Map(); let pinch = null; // two fingers on a touch screen
  const pinchNow = () => { const [a, b] = [...touches.values()]; return { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; };
  const panDrag = (e) => ({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: B.view.x, vy: B.view.y, moved: false });
  // what is inside a box and finer than it (made while zoomed in there) travels with it; a frame carries everything inside
  function carried(f) {
    const inside = (q) => q.x >= f.x && q.y >= f.y && q.x + q.w <= f.x + f.w && q.y + q.h <= f.y + f.h;
    return B.items.filter((x) => x !== f && (f.type === 'frame' ? isBox(x) || S(x) < S(f) / 3 : S(x) < S(f) / 3) && inside(bbox(x)));
  }
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest && e.target.closest('.wb-zoombar, .wb-edit')) return;
    if (!editor.hidden) commitEdit();
    stage.focus({ preventScroll: true });
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (touches.size === 2) { if (drag && drag.before) { B.items = unsnap(drag.before); draw(); } drag = null; pinch = pinchNow(); return; }
      if (touches.size > 2) return;
    }
    const [wx, wy] = toWorld(e.clientX, e.clientY), u = 1 / B.view.z;
    if (e.button === 1 || tool === 'hand' || spaceDown) { drag = panDrag(e); capture(e); e.preventDefault(); return; }
    if (e.button !== 0) return;
    const h = e.target.dataset && e.target.dataset.handle;
    if (h) { const it = byId(h); drag = { kind: 'resize', it, before: snap(), w: it.w, h: it.h, sx: wx, sy: wy }; capture(e); return; }
    if (tool === 'pen') { const it = setS({ id: uid(), type: 'ink', color, pts: [[wx, wy]], width: 3 }, u); drag = { kind: 'ink', it, before: snap() }; B.items.push(it); capture(e); return; }
    if (tool === 'arrow') {
      const from = itemAt(e); const it = setS({ id: uid(), type: 'arrow', color: color === '#00FF88' ? '#2FA866' : color, from: isBox(from) && from.type !== 'frame' && !isBackdrop(from) ? from.id : '', to: '', x1: wx, y1: wy, x2: wx, y2: wy, text: '' }, u);
      drag = { kind: 'arrow', it, before: snap() }; B.items.push(it); capture(e); return;
    }
    if (['note', 'rect', 'ellipse', 'diamond', 'text'].includes(tool)) {
      const before = snap();
      const size = { note: [200, 120], rect: [200, 110], ellipse: [200, 120], diamond: [220, 130], text: [260, 34] }[tool];
      const it = setS({ id: uid(), type: tool, color, x: wx - (tool === 'text' ? 0 : size[0] / 2) * u, y: wy - (tool === 'text' ? 18 : size[1] / 2) * u, w: size[0] * u, h: size[1] * u, text: '' }, u);
      if (tool === 'text') it.size = 18;
      B.items.push(it); commit(before); sel.clear(); sel.add(it.id); draw(); setTool('select'); edit(it); return;
    }
    let it = tool === 'area' ? null : itemAt(e);
    if (it && isBackdrop(it)) it = null;
    if (it) {
      if (e.shiftKey) { sel.has(it.id) ? sel.delete(it.id) : sel.add(it.id); }
      else if (!sel.has(it.id)) { sel.clear(); sel.add(it.id); }
      lastBox = null;
      if (e.altKey) { duplicate(); } // Alt+drag = drag a copy
      drag = { kind: 'move', sx: wx, sy: wy, before: snap(), moved: false, orig: [...sel].map((id) => { const x = byId(id); return [x, JSON.parse(JSON.stringify(x))]; }) };
      const have = new Set(drag.orig.map((p) => p[0]));
      for (const id of [...sel]) { const f = byId(id); if (isBox(f)) for (const x of carried(f)) if (!have.has(x)) { have.add(x); drag.orig.push([x, JSON.parse(JSON.stringify(x))]); } }
      drawSel(); capture(e); return;
    }
    if (tool !== 'area' && !e.shiftKey) { drag = { ...panDrag(e), tap: true }; capture(e); return; } // empty space: move around
    if (!e.shiftKey) sel.clear();
    drag = { kind: 'marquee', sx: wx, sy: wy, keep: new Set(sel) };
    capture(e); drawSel();
  });
  stage.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && touches.size >= 2) {
        const p = pinchNow(); B.view.x += p.x - pinch.x; B.view.y += p.y - pinch.y; zoomAt(p.x, p.y, p.d / pinch.d); pinch = p; return;
      }
    }
    if (!drag) return;
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    if (drag.kind === 'pan') {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 3) drag.moved = true;
      B.view.x = drag.vx + e.clientX - drag.sx; B.view.y = drag.vy + e.clientY - drag.sy; viewSoon(); return;
    }
    if (drag.kind === 'ink') { // every in-between point the browser bundled into this move, so fast strokes stay smooth
      const p = drag.it.pts; let added = false;
      const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
      for (const ce of evs) { const [x, y] = toWorld(ce.clientX, ce.clientY), l = p[p.length - 1]; if (Math.hypot(x - l[0], y - l[1]) > 2 / B.view.z) { p.push([x, y]); added = true; } }
      if (added) drawSoon(); return;
    }
    if (drag.kind === 'arrow') { drag.it.x2 = wx; drag.it.y2 = wy; drawSoon(); return; }
    if (drag.kind === 'resize') { const s = S(drag.it); drag.it.w = Math.max(30 * s, drag.w + wx - drag.sx); drag.it.h = Math.max(20 * s, drag.h + wy - drag.sy); drawSoon(); return; }
    if (drag.kind === 'move') {
      const dx = wx - drag.sx, dy = wy - drag.sy; if ((Math.abs(dx) + Math.abs(dy)) * B.view.z > 1) drag.moved = true;
      for (const [x, o] of drag.orig) {
        if (isBox(x)) { x.x = o.x + dx; x.y = o.y + dy; }
        else if (x.type === 'ink') x.pts = o.pts.map((p) => [p[0] + dx, p[1] + dy]);
        else { if (!x.from) { x.x1 = o.x1 + dx; x.y1 = o.y1 + dy; } if (!x.to) { x.x2 = o.x2 + dx; x.y2 = o.y2 + dy; } }
      }
      drawSoon(); return;
    }
    if (drag.kind === 'marquee') {
      const x = Math.min(drag.sx, wx), y = Math.min(drag.sy, wy), w = Math.abs(wx - drag.sx), h = Math.abs(wy - drag.sy);
      drag.box = { x, y, w, h, u: 1 / B.view.z };
      sel.clear(); for (const id of drag.keep) sel.add(id);
      for (const it of B.items) { const b = bbox(it); if (b.x >= x && b.y >= y && b.x + b.w <= x + w && b.y + b.h <= y + h) sel.add(it.id); }
      drawSel();
      const q = screenBox(drag.box);
      el('rect', { x: q.x, y: q.y, width: q.w, height: q.h, fill: '#3FF2FF', 'fill-opacity': 0.06, stroke: '#3FF2FF', 'stroke-width': 1 }, over);
    }
  });
  const endDrag = (e) => {
    if (touches.delete(e.pointerId) && pinch) { if (touches.size < 2) { pinch = null; save(); } return; }
    if (!drag) return;
    const d = drag; drag = null;
    if (d.kind === 'pan') { if (d.tap && !d.moved) { sel.clear(); lastBox = null; drawSel(); } save(); return; }
    if (d.kind === 'ink') { if (d.it.pts.length < 2) B.items.pop(); else commit(d.before); draw(); return; }
    if (d.kind === 'arrow') {
      const to = boxUnder(e.clientX, e.clientY, d.it.id);
      if (to && to.id !== d.it.from) d.it.to = to.id;
      if (!d.it.to && Math.hypot(d.it.x2 - d.it.x1, d.it.y2 - d.it.y1) * B.view.z < 8 && !d.it.from) { B.items.pop(); draw(); return; }
      if (d.it.from) { const f = byId(d.it.from); d.it.x1 = f.x + f.w / 2; d.it.y1 = f.y + f.h / 2; }
      commit(d.before); draw(); return;
    }
    if (d.kind === 'resize') { commit(d.before); draw(); return; }
    if (d.kind === 'move') { if (d.moved) commit(d.before); return; }
    if (d.kind === 'marquee') { lastBox = d.box && d.box.w * B.view.z > 20 && d.box.h * B.view.z > 20 ? d.box : null; if (tool === 'area') setTool('select'); drawSel(); }
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!editor.hidden) commitEdit();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1, dx = e.deltaX * unit, dy = e.deltaY * unit;
    if (e.ctrlKey) zoomAt(e.clientX, e.clientY, Math.exp(-clamp(dy, -60, 60) * 0.01)); // trackpad pinch (or Ctrl+wheel)
    else if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) { B.view.x -= dx || dy; viewSoon(); save(); }
    else zoomAt(e.clientX, e.clientY, Math.exp(-clamp(dy, -300, 300) * 0.0018));
  }, { passive: false });
  stage.addEventListener('dblclick', (e) => {
    if (e.target.closest && e.target.closest('.wb-zoombar, .wb-edit')) return;
    if (tool !== 'select') return;
    let it = itemFromPoint(e.clientX, e.clientY);
    if (it && isBackdrop(it) && it.type !== 'text') it = null;
    if (it && it.type !== 'ink' && it.type !== 'image') { edit(it); return; }
    if (!it) { const [wx, wy] = toWorld(e.clientX, e.clientY), u = 1 / B.view.z; const before = snap(); const n = setS({ id: uid(), type: 'note', color, x: wx - 100 * u, y: wy - 60 * u, w: 200 * u, h: 120 * u, text: '' }, u); B.items.push(n); commit(before); sel.clear(); sel.add(n.id); draw(); edit(n); }
  });

  // ---------- writing on things ----------
  let editing = null;
  function edit(it) {
    editing = { it, before: snap() };
    const r = svg.getBoundingClientRect(), sr = stage.getBoundingClientRect(), v = B.view;
    let x = it.x, y = it.y, w = it.w, h = it.h;
    const s = S(it);
    if (it.type === 'arrow') { const [p, q] = ends(it); x = (p[0] + q[0]) / 2 - 80 * s; y = (p[1] + q[1]) / 2 - 16 * s; w = 160 * s; h = 32 * s; }
    const bw = clamp(w * v.z, 80, Math.max(80, r.width - 20)), bh = clamp(h * v.z, 28, Math.max(28, r.height - 20));
    Object.assign(editor.style, { left: (r.left - sr.left + clamp(v.x + x * v.z, 0, Math.max(0, r.width - bw))) + 'px', top: (r.top - sr.top + clamp(v.y + y * v.z, 0, Math.max(0, r.height - bh))) + 'px', width: bw + 'px', height: bh + 'px', fontSize: clamp((it.type === 'text' ? it.size || 18 : 15) * s * v.z, 10, 64) + 'px', color: it.color });
    editor.value = it.text || ''; editor.hidden = false; editor.focus(); editor.select();
  }
  function commitEdit(cancel) {
    if (!editing) return;
    const { it, before } = editing; editing = null; editor.hidden = true;
    if (!cancel && editor.value !== (it.text || '')) {
      it.text = editor.value.slice(0, 4000);
      if (it.type === 'text') { const lines = wrap(it.text, 9999, it.size || 18); it.w = Math.max(60, Math.max(...lines.map((l) => l.length)) * (it.size || 18) * 0.6 + 6) * S(it); it.h = (lines.length * (it.size || 18) * 1.3 + 8) * S(it); }
      commit(before);
    }
    if (!cancel && !it.text && it.type === 'text') { B.items = B.items.filter((x) => x !== it); sel.delete(it.id); }
    draw(); stage.focus({ preventScroll: true });
  }
  editor.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); commitEdit(true); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitEdit(); }
  });
  editor.addEventListener('blur', () => commitEdit());

  // ---------- selection actions ----------
  function delSel() {
    if (!sel.size) return; const before = snap();
    B.items = B.items.filter((i) => !sel.has(i.id) && !(i.type === 'arrow' && (sel.has(i.from) || sel.has(i.to))));
    sel.clear(); commit(before); draw();
  }
  function duplicate() {
    if (!sel.size) return; const before = snap(), map = {}, added = [];
    for (const id of sel) { const o = JSON.parse(JSON.stringify(byId(id))); map[id] = o.id = uid(); added.push(o); }
    const off = 30 / B.view.z;
    for (const o of added) {
      if (isBox(o)) { o.x += off; o.y += off; } else if (o.type === 'ink') o.pts = o.pts.map((p) => [p[0] + off, p[1] + off]);
      else { o.from = map[o.from] || o.from; o.to = map[o.to] || o.to; o.x1 += off; o.y1 += off; o.x2 += off; o.y2 += off; }
    }
    B.items.push(...added); sel.clear(); added.forEach((o) => sel.add(o.id)); commit(before); draw();
  }
  function recolor(c) {
    color = c;
    root.querySelectorAll('.wb-col').forEach((b) => b.classList.toggle('on', b.dataset.col === c));
    if (!sel.size) return; const before = snap();
    for (const id of sel) byId(id).color = c;
    commit(before); draw();
  }
  function updSelInfo() {
    const n = sel.size;
    $('.wb-selinfo').textContent = n ? `${n} selected · Del deletes · Ctrl+D copies · colour:` : 'nothing selected · pick a colour for new things:';
    const sc = $('.wb-scope');
    if (n) { sc.textContent = `CHANGING ONLY THE ${n} SELECTED ITEM${n > 1 ? 'S' : ''}`; sc.className = 'wb-scope on'; $('.wb-go').textContent = 'CHANGE SELECTION ▶'; }
    else if (lastBox) { sc.textContent = 'FILLING THE AREA YOU DREW'; sc.className = 'wb-scope on'; $('.wb-go').textContent = 'FILL AREA ▶'; }
    else { sc.textContent = 'WHOLE BOARD · Shift+drag a box first to change just one part'; sc.className = 'wb-scope'; $('.wb-go').textContent = 'ORGANIZE ▶'; }
  }

  // ---------- keys ----------
  const KEYS = { v: 'select', b: 'area', h: 'hand', n: 'note', r: 'rect', o: 'ellipse', d: 'diamond', a: 'arrow', p: 'pen', t: 'text' };
  const onScreen = () => root.offsetParent !== null || getComputedStyle(root).position === 'fixed';
  const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable); };
  document.addEventListener('keydown', (e) => {
    if (!onScreen() || typing()) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (e.key === ' ') { spaceDown = true; stage.dataset.pan = '1'; e.preventDefault(); return; }
    if (mod && k === 'z' && !e.shiftKey) { undo(); e.preventDefault(); return; }
    if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { redo(); e.preventDefault(); return; }
    if (mod && k === 'd') { duplicate(); e.preventDefault(); return; }
    if (mod && k === 'a') { sel.clear(); B.items.forEach((i) => sel.add(i.id)); drawSel(); e.preventDefault(); return; }
    if (mod) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { delSel(); e.preventDefault(); return; }
    if (e.key === 'Escape') { sel.clear(); lastBox = null; setTool('select'); drawSel(); return; }
    if (e.key === 'Enter' && sel.size === 1) { const it = byId([...sel][0]); if (it.type !== 'ink' && it.type !== 'image') { edit(it); e.preventDefault(); } return; }
    if (k === '0') { fit(); return; }
    if (k === '1') { zoomMid(1 / B.view.z); return; }
    if (k === 'i') { $('.wb-imgfile').click(); e.preventDefault(); return; }
    if (KEYS[k]) { setTool(KEYS[k]); e.preventDefault(); }
  });
  document.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; delete stage.dataset.pan; } });
  const HEIC_RE = /\.(heic|heif)$/i, PIC_RE = /\.(png|jpe?g|webp|gif|svg|bmp|avif|heic|heif|tiff?)$/i;
  const isPic = (f) => /^image\//.test(f.type) || PIC_RE.test(f.name || '');
  document.addEventListener('paste', (e) => { // a pasted picture goes on the board; pasted text becomes a note in the middle of the view
    if (!onScreen() || !e.clipboardData) return;
    const a = document.activeElement;
    if (a && a !== document.body && !root.contains(a)) return; // typing somewhere else in the app
    let pics = [...(e.clipboardData.files || [])];
    if (!pics.length) pics = [...(e.clipboardData.items || [])].filter((i) => i.kind === 'file').map((i) => i.getAsFile()).filter(Boolean);
    pics = pics.filter(isPic);
    const t = e.clipboardData.getData('text/plain');
    if (pics.length && !(typing() && t)) { e.preventDefault(); addImages(pics); return; } // pictures work even with the ASK box focused
    if (typing() || !t || !t.trim()) return;
    const r = svg.getBoundingClientRect(), [wx, wy] = toWorld(r.left + r.width / 2, r.top + r.height / 2), u = 1 / B.view.z, before = snap();
    const n = setS({ id: uid(), type: 'note', color, x: wx - 110 * u, y: wy - 70 * u, w: 220 * u, h: 140 * u, text: t.slice(0, 4000) }, u);
    B.items.push(n); commit(before); sel.clear(); sel.add(n.id); draw(); e.preventDefault();
  });

  // ---------- ASK CLAUDE ----------
  let mode = ls.get('hs-wb-mode') || 'auto', aiState = 'off', busy = false;
  function setMode(m) { mode = m; ls.set('hs-wb-mode', m); root.querySelectorAll('.wb-mode').forEach((b) => b.classList.toggle('on', b.dataset.mode === m)); }
  function status(msg, cls) { const o = $('.wb-out'); o.textContent = msg; o.className = 'wb-out ' + (cls || ''); }
  async function checkAi() {
    const chip = $('.wb-ai');
    if (!H) { aiState = 'off'; chip.textContent = 'OFFLINE ORGANIZER'; chip.className = 'wb-ai'; return; }
    try { const s = await H.call('claudeApiState'); aiState = s && s.hasKey ? 'api' : 'nokey'; } catch { aiState = 'off'; }
    chip.textContent = aiState === 'api' ? '● CLAUDE API READY' : aiState === 'nokey' ? 'NO CLAUDE KEY · OFFLINE ORGANIZER' : 'OFFLINE ORGANIZER';
    chip.className = 'wb-ai ' + (aiState === 'api' ? 'ok' : '');
    chip.title = aiState === 'api' ? 'ASK CLAUDE uses your Claude API key from Settings > GENERAL > CLAUDE API (counts toward the monthly budget there)' : 'ASK CLAUDE lays things out on this PC. Add a Claude API key in Settings > GENERAL > CLAUDE API for smarter layouts, or use "USE CLAUDE BY HAND".';
  }
  const target = () => {
    if (sel.size) {
      const items = [...sel].map(byId).filter(Boolean);
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (const it of items) { const q = bbox(it); a = Math.min(a, q.x); b = Math.min(b, q.y); c = Math.max(c, q.x + q.w); d = Math.max(d, q.y + q.h); }
      return { kind: 'sel', items, box: { x: a, y: b, w: c - a, h: d - b } };
    }
    if (lastBox) return { kind: 'area', items: [], box: lastBox };
    return { kind: 'board', items: [], box: null };
  };
  // Claude (and the offline editor) work in "view units": the pixels of whatever you are changing, counted from its own
  // corner, so a plan made deep inside a zoomed-in spot reads like any other board. At normal zoom they are board units.
  function frameFor(t) {
    if (t.kind === 'area') { const u = t.box.u || 1 / B.view.z; return { x: t.box.x, y: t.box.y, u }; }
    let items = t.kind === 'sel' ? t.items : B.items;
    if (t.kind !== 'sel') { const { W, H } = stageSize(); const seen = items.filter((i) => { const q = screenBox(bbox(i)); return q.x < W && q.y < H && q.x + q.w > 0 && q.y + q.h > 0; }); if (seen.length) items = seen; }
    const u = median(items.map(S), 1);
    if (!items.length) return { x: 0, y: 0, u: 1 };
    const q = boundsOf(items);
    if (u > 0.2 && u < 5 && Math.abs(q.x) < 1e5 && Math.abs(q.y) < 1e5) return { x: 0, y: 0, u: 1 };
    return { x: q.x, y: q.y, u };
  }
  const units = (i, f) => { const n = (v) => Math.round(v * 100) / 100; return { x: n((i.x - f.x) / f.u), y: n((i.y - f.y) / f.u), w: n(i.w / f.u), h: n(i.h / f.u) }; };
  function regionOf(t, f) {
    if (t.kind !== 'sel') return t.kind === 'area' ? [] : null;
    const ids = new Set(t.items.map((i) => i.id));
    const cards = t.items.filter((i) => isBox(i)).map((i) => brief(i, f));
    const links = B.items.filter((i) => i.type === 'arrow' && ids.has(i.from) && ids.has(i.to)).map((i) => [i.from, i.to, i.text || '']);
    return cards.concat(links.length ? [{ arrows: links }] : []);
  }
  const brief = (i, f) => i.type === 'image' ? { id: i.id, kind: 'image', name: i.name || 'picture', ...units(i, f) }
    : { id: i.id, kind: i.type, text: i.text || '', tag: i.tag || undefined, color: i.color, ...units(i, f) };
  const boardItems = (f) => B.items.filter(isBox).slice(0, 150).map((i) => brief(i, f)); // nothing selected: what an EDIT may touch
  const boardContext = () => B.items.filter((i) => isBox(i) && i.text && !sel.has(i.id)).slice(0, 60).map((i) => i.text.slice(0, 50)).join(' | ');
  function place(plan, t) { // plan -> items on the board, replacing the selection when there is one
    const before = snap();
    const keepIds = new Set(t.kind === 'sel' ? t.items.map((i) => i.id) : []);
    // u = how big the new cards are: like what they replace, like the area you drew, or like the rest of the board
    const u = t.kind === 'sel' ? median(t.items.map(S), 1) : t.kind === 'area' ? t.box.u || 1 / B.view.z : median(B.items.map(S), 1 / B.view.z);
    let origin;
    if (t.box) origin = { x: t.box.x, y: t.box.y };
    else if (B.items.length) { const q = boundsOf(B.items); origin = { x: q.x + q.w + 120 * u, y: q.y }; } // whole board: to the right of what is there
    else origin = { x: 0, y: 0 };
    const width = t.box ? Math.max(600, t.box.w / u) : 1400;
    const laid = O.layout(plan, { x: 0, y: 0 }, width).map((it) => {
      const o = { ...it };
      if (o.type === 'arrow') { for (const [k, c] of [['x1', 'x'], ['y1', 'y'], ['x2', 'x'], ['y2', 'y']]) o[k] = origin[c] + (o[k] || 0) * u; }
      else { o.x = origin.x + o.x * u; o.y = origin.y + o.y * u; o.w *= u; o.h *= u; }
      return setS(o, u);
    });
    const keyToId = {};
    for (const it of laid) if (it.key) keyToId[it.key] = it.key !== '__center' && keepIds.has(it.key) ? it.key : uid();
    if (t.kind === 'sel') {
      const gone = new Set(t.items.filter((i) => isBox(i) && i.type !== 'image').map((i) => i.id));
      const reused = new Set(Object.values(keyToId).filter((id) => gone.has(id)));
      // drop the old cards (and their arrows unless the card comes back with the same id)
      B.items = B.items.filter((i) => !gone.has(i.id) && !(i.type === 'arrow' && ((gone.has(i.from) && !reused.has(i.from)) || (gone.has(i.to) && !reused.has(i.to)) || (gone.has(i.from) && gone.has(i.to)))));
    }
    const added = [];
    for (const it of laid) {
      const o = { ...it }; delete o.key;
      o.id = it.key ? keyToId[it.key] : uid();
      if (o.type === 'arrow') { o.from = it.fromKey ? keyToId[it.fromKey] || '' : ''; o.to = it.toKey ? keyToId[it.toKey] || '' : ''; delete o.fromKey; delete o.toKey; }
      added.push(o);
    }
    const clean = sanitize(added);
    B.items.push(...clean);
    sel.clear(); clean.forEach((i) => sel.add(i.id)); lastBox = null;
    commit(before); draw();
    if (t.kind === 'board') fit(clean);
    return clean.length;
  }
  function planText() {
    const t = $('.wb-ask').value.trim();
    if (t) return t;
    const tg = target(); // nothing typed: organize the selected notes' own text
    return tg.kind === 'sel' ? tg.items.filter(isBox).map((i) => i.text).filter(Boolean).join('\n') : '';
  }
  function offline(why) {
    if (wantsEdit()) { offlineEditNow(why); return; } // a change request is never turned into a diagram of its steps
    const t = target(), text = planText();
    if (!text) { status('Type a plan or some notes first (or select notes to sort).', 'warn'); return; }
    const plan = O.parse(text, mode === 'auto' ? '' : mode);
    if (!plan.nodes.length) { status('Nothing to lay out in that text.', 'warn'); return; }
    if (t.kind === 'sel') { // keep the ids of selected notes whose text came straight through
      const pool = t.items.filter(isBox);
      for (const n of plan.nodes) { const m = pool.find((i) => (i.text || '').trim() === n.text); if (m) { n.id = m.id; n.color = m.color; pool.splice(pool.indexOf(m), 1); } }
    }
    const n = place(plan, t);
    status(`${why ? why + ' ' : ''}Laid out ${plan.nodes.length} card${plan.nodes.length === 1 ? '' : 's'} as ${plan.layout.toUpperCase()} on this PC (${n} items). Ctrl+Z undoes it.`, 'ok');
  }
  let sentFrame = null; // the units Claude was given, to read its answer back with
  function promptFor(t) {
    const f = frameFor(t); sentFrame = { board: B.id, f };
    return O.prompt({ text: planText() || '(no extra words: tidy and organize these cards)', mode, region: regionOf(t, f), items: t.kind === 'board' && (mode === 'auto' || mode === 'edit') ? boardItems(f) : [], context: t.kind !== 'board' ? boardContext() : '' });
  }
  const PIC_WORDS = /\b(logo|picture|pic|image|photo|icon|png|jpe?g)s?\b/i;
  function needsPicture() {
    if (!PIC_WORDS.test($('.wb-ask').value)) return false;
    const t = target(), pool = t.kind === 'sel' ? t.items : B.items;
    if (pool.some((i) => i.type === 'image')) return false;
    status(B.items.some((i) => i.type === 'image')
      ? 'Select your picture too (Shift+click it), then ask again. Nothing was changed.'
      : 'There is no picture on the board yet. Add your logo first: the picture button on the left (I), paste it with Ctrl+V, or drag the file onto the board. Then ask again. Nothing was changed.', 'warn');
    return true;
  }
  const wantsEdit = () => mode === 'edit' || (mode === 'auto' && O.looksLikeEdit($('.wb-ask').value));
  // EDIT: change, add and remove items in place (one undo step). Ids Claude made up are ignored; adds get fresh ids.
  function applyEdit(ed, f) {
    f = f || { x: 0, y: 0, u: 1 }; // the units the numbers are in
    const X = (v) => clamp(f.x + v * f.u, -1e15, 1e15), Y = (v) => clamp(f.y + v * f.u, -1e15, 1e15);
    const before = snap(), keyToId = {}, touched = [];
    let changed = 0, added = 0, removed = 0;
    const gone = new Set((ed.remove || []).filter((id) => byId(id)));
    for (const c of ed.change || []) {
      const it = byId(c.id); if (!it || gone.has(it.id)) continue;
      if (isBox(it)) {
        if (c.x !== undefined) it.x = X(c.x); if (c.y !== undefined) it.y = Y(c.y);
        if (c.w !== undefined || c.h !== undefined) {
          const w = c.w !== undefined ? Math.max(c.w * f.u, 0) : it.w, h = c.h !== undefined ? Math.max(c.h * f.u, 0) : it.h;
          // something resized a lot takes on the scale of its new size (a picture shrunk into a tiny box stays on top of it)
          if (it.type === 'image') setS(it, Math.min(f.u, Math.max(w, h, 1e-12) / 200));
          else if (w < 20 * S(it) || h < 16 * S(it)) setS(it, Math.min(w / 20, h / 16));
          it.w = clamp(w, (it.type === 'image' ? 8 : 20) * S(it), 1e6 * S(it)); it.h = clamp(h, (it.type === 'image' ? 8 : 16) * S(it), 1e6 * S(it));
        }
      }
      if (c.color && it.type !== 'image') it.color = c.color;
      if (typeof c.text === 'string' && it.type !== 'image' && it.type !== 'ink') it.text = c.text;
      if (c.front) { B.items = B.items.filter((x) => x !== it); B.items.push(it); }
      changed++; touched.push(it.id);
    }
    if (gone.size) { B.items = B.items.filter((i) => !gone.has(i.id) && !(i.type === 'arrow' && (gone.has(i.from) || gone.has(i.to)))); removed = gone.size; }
    const adds = [];
    for (const a of ed.add || []) {
      const id = uid(); keyToId[a.key] = id;
      if (a.kind === 'arrow') adds.push({ id, type: 'arrow', s: f.u, color: a.color || '#2FA866', from: a.from, to: a.to, x1: X(a.x), y1: Y(a.y), x2: X(a.x + a.w), y2: Y(a.y + a.h), text: a.text });
      else adds.push({ id, type: a.kind, s: f.u, color: a.color || '#00FF88', x: X(a.x), y: Y(a.y), w: (a.w || 200) * f.u, h: (a.h || 110) * f.u, text: a.text, size: a.kind === 'text' ? 18 : undefined });
    }
    for (const o of adds) if (o.type === 'arrow') { o.from = keyToId[o.from] || (byId(o.from) ? o.from : ''); o.to = keyToId[o.to] || (byId(o.to) ? o.to : ''); }
    const clean = sanitize(adds);
    // new boxes drawn around something go underneath it, so a box made "around my logo" does not cover the logo
    const under = clean.filter((o) => o.type === 'rect' || o.type === 'ellipse' || o.type === 'frame' || o.type === 'diamond');
    B.items.unshift(...under); B.items.push(...clean.filter((o) => !under.includes(o)));
    added = clean.length; touched.push(...clean.map((o) => o.id));
    if (!changed && !added && !removed) return 0;
    sel.clear(); touched.filter(byId).forEach((id) => sel.add(id)); lastBox = null;
    commit(before); draw();
    return { changed, added, removed };
  }
  const editWords = (r) => [r.changed && `changed ${r.changed}`, r.added && `added ${r.added}`, r.removed && `removed ${r.removed}`].filter(Boolean).join(', ');
  // the offline "put X in Y" / "make it pink", on the selection (or the whole board when nothing is selected)
  function offlineEditNow(why) {
    if (needsPicture()) return false;
    const t = target(), pool = t.kind === 'sel' ? t.items : B.items;
    const f = frameFor(t);
    const ed = O.offlineEdit($('.wb-ask').value, pool.filter(isBox).map((i) => ({ id: i.id, type: i.type, ...units(i, f), color: i.color })));
    const r = ed && applyEdit(ed, f);
    if (!r) { status(`${why ? why + ' ' : ''}On this PC I can only do "put the picture in the box" and colour changes. Select the two things first, or add a Claude key for other changes. Nothing was changed.`, 'warn'); return false; }
    status(`${why ? why + ' ' : ''}Done on this PC: ${editWords(r)}. Ctrl+Z undoes it.`, 'ok');
    return true;
  }
  const money = (r) => r && Number.isFinite(r.cost) ? ` · cost $${r.cost < 0.01 ? r.cost.toFixed(4) : r.cost.toFixed(3)} on your Claude API key${Number.isFinite(r.month) ? ` ($${r.month.toFixed(2)} this month)` : ''}` : '';
  let evHooked = false; const waits = new Map();
  function askApi(text) {
    return new Promise((resolve, reject) => {
      const key = 'wb-' + uid();
      if (!evHooked && H.on) { evHooked = true; H.on('claude-ev', (ev) => { const w = ev && waits.get(ev.key); if (w) w(ev); }); }
      let acc = '', timer = setTimeout(() => done(new Error('Claude took longer than 3 minutes.')), 180000);
      const done = (err, val) => { clearTimeout(timer); waits.delete(key); try { H.call('claudeApiForget', key); } catch {} err ? reject(err) : resolve(val); };
      waits.set(key, (ev) => {
        if (ev.t === 'text') { acc += ev.delta || ''; status(`Claude is drawing… ${acc.length} characters`, 'busy'); }
        else if (ev.t === 'result') done(null, { text: acc || ev.text || '', cost: ev.cost, month: ev.month });
        else if (ev.t === 'err') done(Object.assign(new Error(ev.text || 'Claude error'), { noKey: !!ev.noKey }));
        else if (ev.t === 'exit') done(new Error('stopped'));
      });
      H.call('claudeApiSend', { key, scope: 'general', text, effort: 'low', history: [] })
        .then((r) => { if (!r || !r.ok) done(Object.assign(new Error((r && r.error) || 'Claude did not start.'), { noKey: !!(r && r.noKey) })); })
        .catch((e) => done(e));
    });
  }
  async function organize() {
    if (busy) return;
    const t = target();
    if (!planText() && t.kind !== 'sel') { status('Type a plan or some notes first (or select notes to sort).', 'warn'); return; }
    if (aiState !== 'api') { offline(aiState === 'nokey' ? 'No Claude key, so:' : ''); return; }
    const edit = wantsEdit();
    if (edit && needsPicture()) return;
    busy = true; $('.wb-go').disabled = true; status('Asking Claude…', 'busy');
    try {
      const reply = await askApi(promptFor(t));
      const got = O.readReply(reply.text);
      if (got && got.edit) {
        const r = applyEdit(got.edit, sentFrame && sentFrame.board === B.id ? sentFrame.f : frameFor(t));
        if (r) status(`Claude ${editWords(r)} on the board. Ctrl+Z undoes it${money(reply)}.`, 'ok');
        else status(`Claude's change pointed at nothing on the board, so nothing changed${money(reply)}.`, 'warn');
      } else if (got && got.plan && !edit) {
        const n = place(got.plan, t);
        status(`Claude laid out ${got.plan.nodes.length} cards as ${got.plan.layout.toUpperCase()} (${n} items). Ctrl+Z undoes it${money(reply)}.`, 'ok');
      } else if (edit) offlineEditNow(`Claude's answer was not a change I could use${money(reply)}.`);
      else { status(`Claude's answer was not a board layout, so the offline organizer did it instead${money(reply)}.`, 'warn'); offline(); }
    } catch (e) {
      if (e && e.noKey) { aiState = 'nokey'; checkAi(); }
      offline(`Claude could not answer (${String(e && e.message || e).slice(0, 120)}).`);
    } finally { busy = false; $('.wb-go').disabled = false; }
  }
  async function copyPrompt() {
    const t = target(); const p = promptFor(t);
    try { await navigator.clipboard.writeText(p); status('Prompt copied. Paste it into Claude, then paste the reply below and press APPLY REPLY.', 'ok'); }
    catch { $('.wb-reply').value = p; status('Could not reach the clipboard: the prompt is in the box below, copy it from there.', 'warn'); }
  }
  function applyReply() {
    const got = O.readReply($('.wb-reply').value);
    if (got && got.edit) { const r = applyEdit(got.edit, sentFrame && sentFrame.board === B.id ? sentFrame.f : frameFor(target())); $('.wb-reply').value = ''; status(r ? `Applied Claude's change: ${editWords(r)}.` : 'That change pointed at nothing on this board.', r ? 'ok' : 'warn'); return; }
    const plan = got && got.plan;
    if (!plan || !plan.nodes.length) {
      // a whole exported board pasted in works too
      try { const j = JSON.parse($('.wb-reply').value); if (j && j.kind === 'hyperspace-whiteboard') { importBoard(j); return; } } catch {}
      status('That reply has no board layout or change in it (it needs the {"layout": …, "nodes": […]} or {"edit": …} part).', 'warn'); return;
    }
    const n = place(plan, target()); $('.wb-reply').value = '';
    status(`Applied Claude's layout: ${plan.nodes.length} cards (${n} items).`, 'ok');
  }

  // ---------- export / import ----------
  function download(name, blob) { const a = document.createElement('a'), url = URL.createObjectURL(blob); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); }
  const fileName = (ext) => (B.name || 'board').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + ext;
  async function exportJson() {
    await ready;
    const data = { kind: 'hyperspace-whiteboard', version: 1, name: B.name, saved: new Date().toISOString(), items: B.items };
    download(fileName('.hswb.json'), new Blob([JSON.stringify(data, (k, v) => (k === 'ref' ? undefined : v), 1)], { type: 'application/json' }));
    status('Board saved as a file. IMPORT opens it again, here or on another PC.', 'ok');
  }
  function svgFor(items, scale) { // drawn fresh from the items (the screen only holds what is in view)
    const q = boundsOf(items), pad = 40, u = median(items.map(S), 1);
    let z = 1 / u;
    z = Math.min(z, (8000 / scale - pad * 2) / Math.max(q.w, q.h, 1e-12)); // keep huge boards under the browser's canvas limit
    const W = Math.max(1, Math.ceil(q.w * z + pad * 2)), Hh = Math.max(1, Math.ceil(q.h * z + pad * 2));
    const v = { z, x: pad - q.x * z, y: pad - q.y * z }, ids = new Set(items.map((i) => i.id));
    const g = el('g', {});
    for (const it of ordered(B.items)) { if (!ids.has(it.id)) continue; const n = placeItem(it, v, W, Hh, null); if (n) { n.querySelectorAll('.wb-hit').forEach((h) => h.remove()); g.appendChild(n); } }
    const defs = svg.querySelector('defs').cloneNode(true), dots = defs.querySelector('.wb-dots');
    for (const [k, val] of [['width', 40], ['height', 40], ['x', 0], ['y', 0]]) dots.setAttribute(k, val);
    const s = `<svg xmlns="${NS}" width="${W * scale}" height="${Hh * scale}" viewBox="0 0 ${W} ${Hh}">${new XMLSerializer().serializeToString(defs)}<rect width="100%" height="100%" fill="#000"/><rect width="100%" height="100%" fill="url(#wb-dots)"/>${new XMLSerializer().serializeToString(g)}</svg>`;
    return { s, W: W * scale, H: Hh * scale };
  }
  async function exportPng() {
    await ready;
    const items = sel.size ? [...sel].map(byId).filter(Boolean) : B.items;
    if (!items.length) { status('The board is empty: nothing to save yet.', 'warn'); return; }
    const { s, W, H: Hh } = svgFor(items, 2);
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
      const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
      cv.toBlob((blob) => {
        if (!blob) { status('Could not make the picture: the board is too big. Select a part and try again.', 'warn'); return; }
        download(fileName(sel.size ? '-selection.png' : '.png'), blob); status(`Saved a ${W}×${Hh} picture${sel.size ? ' of the selection' : ''}.`, 'ok');
      }, 'image/png');
    };
    img.onerror = () => status('Could not make the picture.', 'warn');
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
  }
  function importBoard(j) {
    if (!j || j.kind !== 'hyperspace-whiteboard' || !Array.isArray(j.items)) { status('That file is not a HYPERSPACE whiteboard export.', 'warn'); return false; }
    const nb = blank(String(j.name || 'IMPORTED').slice(0, 60));
    nb.items = sanitize(j.items);
    boards.push({ id: nb.id, name: nb.name, t: Date.now() }); saveIndex();
    // an export with many photos is far bigger than localStorage: write pointers now, store the pictures right after
    const pics = nb.items.filter((i) => i.type === 'image' && i.src).map((i) => i.src);
    ls.set('hs-wb-b-' + nb.id, JSON.stringify(nb, (k, v) => (k === 'src' && typeof v === 'string' && v.startsWith('data:') ? 'idb:' + picKey(v) : v)));
    openBoard(nb.id); fit();
    Promise.all(pics.map(keepPic)).then((ok) => { if (B.id === nb.id) writeBoard(); if (ok.includes(false)) status('This PC could not store every picture: keep the file you imported.', 'warn'); });
    status(`Imported "${nb.name}" (${nb.items.length} items) as a new board.`, 'ok');
    return true;
  }
  function readFile(f) {
    if (!f) return;
    if (f.size > 100e6) { status('That file is too big for a board (over 100 MB).', 'warn'); return; }
    const r = new FileReader();
    r.onload = () => { try { importBoard(JSON.parse(r.result)); } catch { status('That file is not valid JSON.', 'warn'); } };
    r.readAsText(f);
  }
  $('.wb-file').addEventListener('change', (e) => { readFile(e.target.files[0]); e.target.value = ''; });
  const board = $('.wb'); // drop anywhere on the whiteboard page, not only on the drawing area
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  for (const ev of ['dragenter', 'dragover']) board.addEventListener(ev, (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  board.addEventListener('drop', (e) => {
    const files = e.dataTransfer ? [...e.dataTransfer.files] : []; if (!files.length) return;
    e.preventDefault();
    const json = files.find((f) => /\.json$/i.test(f.name)); if (json) { readFile(json); return; }
    const pics = files.filter(isPic);
    if (!pics.length) { status(`"${files[0].name}" is not a picture or a board file, so nothing was added.`, 'warn'); return; }
    addImages(pics, stage.contains(e.target) ? toWorld(e.clientX, e.clientY) : null);
  });
  $('.wb-imgfile').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) addImages(files); });

  // ---------- pictures ----------
  // Any picture the browser can open (PNG, JPG, WebP, GIF, SVG, BMP, AVIF) is redrawn onto a canvas, so what the board
  // keeps is plain pixels (an SVG's scripts or links never come along), at most 2400 px on its long side.
  const MAXPX = 2400;
  const loadImg = (src) => new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = () => rej(new Error('decode')); img.src = src; });
  const asDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('read')); r.readAsDataURL(blob); });
  async function decode(file) {
    const svgFile = /svg/i.test(file.type) || /\.svg$/i.test(file.name || '');
    if (!svgFile) { try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {} } // turned the right way up, like the phone shows it
    return loadImg(await asDataUrl(svgFile ? new Blob([file], { type: 'image/svg+xml' }) : file));
  }
  async function readPicture(file) {
    const name = file.name || 'picture';
    if (file.size > 80e6) throw new Error(`"${name}" is over 80 MB, too big for a board.`);
    let pic;
    try { pic = await decode(file); }
    catch {
      if (HEIC_RE.test(name) || /hei[cf]/i.test(file.type)) throw new Error(`"${name}" is an iPhone HEIC photo, which the whiteboard cannot open. Send or export it as JPG, or on the iPhone pick Settings > Camera > Formats > Most Compatible.`);
      throw new Error(`"${name}" could not be opened as a picture. JPG, PNG, WebP, GIF, BMP and SVG work.`);
    }
    let w = pic.naturalWidth || pic.width || 512, h = pic.naturalHeight || pic.height || 512;
    const k = Math.min(1, MAXPX / Math.max(w, h)); w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(pic, 0, 0, w, h);
    if (pic.close) pic.close();
    const jpg = /jpe?g/i.test(file.type) || /\.jpe?g$/i.test(name);
    let src = jpg ? cv.toDataURL('image/jpeg', 0.9) : cv.toDataURL('image/png');
    if (src.length > 2.5e6) src = cv.toDataURL('image/webp', 0.85); // big picture: smaller, still see-through where it was
    return { src, w, h };
  }
  async function addImage(file, at, quiet) {
    try {
      const p = await readPicture(file);
      if (!IMG_RE.test(p.src)) throw new Error('That picture could not be read.');
      const stored = await keepPic(p.src), u = 1 / B.view.z;
      const k = Math.min(1, 320 / Math.max(p.w, p.h)), w = p.w * k * u, h = p.h * k * u;
      const r = svg.getBoundingClientRect(), c = at || toWorld(r.left + r.width / 2, r.top + r.height / 2), before = snap();
      const it = setS({ id: uid(), type: 'image', color: '#00FF88', src: p.src, name: String(file.name || 'picture').slice(0, 80), x: c[0] - w / 2, y: c[1] - h / 2, w, h }, u);
      B.items.push(it); commit(before); writeBoard(); sel.clear(); sel.add(it.id); lastBox = null; setTool('select'); draw();
      if (!quiet) status(stored ? `Added the picture "${it.name}". Drag it to move, drag the corner to resize, or ask Claude to put it somewhere.` : `Added "${it.name}", but this PC would not store it safely: use EXPORT to keep the board.`, stored ? 'ok' : 'warn');
      return it.id;
    } catch (e) { status(String(e && e.message || e), 'warn'); return null; }
  }
  async function addImages(files, at) { // several at once fan out so none hides another
    const bad = []; let n = 0;
    const r = svg.getBoundingClientRect(), c = at || toWorld(r.left + r.width / 2, r.top + r.height / 2), step = 40 / B.view.z;
    if (files.length > 1 || files[0].size > 3e6) status(`Loading ${files.length > 1 ? files.length + ' pictures' : 'the picture'}…`, 'busy');
    for (const f of files.slice(0, 30)) {
      if (await addImage(f, [c[0] + n * step, c[1] + n * step], files.length > 1)) n++;
      else bad.push($('.wb-out').textContent);
    }
    if (files.length > 1) status(`Added ${n} of ${files.length} pictures.${bad.length ? ' ' + bad[0] : ''}`, bad.length ? 'warn' : 'ok');
  }

  // ---------- buttons ----------
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !root.contains(b)) return;
    if (b.dataset.tool) return setTool(b.dataset.tool);
    if (b.dataset.mode) return setMode(b.dataset.mode);
    if (b.dataset.col) return recolor(b.dataset.col);
    if (b.classList.contains('wb-go')) return organize();
    if (b.classList.contains('wb-local')) return offline();
    const act = b.dataset.act;
    if (act === 'undo') undo(); else if (act === 'redo') redo(); else if (act === 'fit') fit(); else if (act === 'del') delSel();
    else if (act === 'image') $('.wb-imgfile').click();
    else if (act === 'zoomin') zoomMid(2); else if (act === 'zoomout') zoomMid(0.5); else if (act === 'zoom100') zoomMid(1 / B.view.z);
    else if (act === 'png') exportPng(); else if (act === 'json') exportJson(); else if (act === 'import') $('.wb-file').click();
    else if (act === 'copyprompt') copyPrompt(); else if (act === 'applyreply') applyReply();
    else if (act === 'new') { const nb = blank(); boards.push({ id: nb.id, name: nb.name, t: Date.now() }); saveIndex(); ls.set('hs-wb-b-' + nb.id, JSON.stringify(nb)); openBoard(nb.id); fit(); }
    else if (act === 'delboard') delBoard();
    else if (act === 'restoredel') restoreDeleted();
  });
  // DELETE keeps a copy in the app's data folder first; RESTORE brings the last deleted board back (not available without the app)
  async function delBoard() {
    if (!confirm(`Delete the board "${B.name}"? ${bk ? 'A copy is kept: RESTORE brings it back.' : 'Export it first if you might want it back.'}`)) return;
    const id = B.id, gone = B.items, name = B.name;
    clearTimeout(saveT); saveT = 0; // a save still waiting would bring the board back
    let copied = false;
    if (bk) {
      try { await bk('whiteboardBackupSave', id, backupText(B), 'deleted'); copied = true; } catch (e) { noBackend(e); }
      if (!copied && bk && !confirm('A safety copy of this board could not be made, so RESTORE will not work for it. Delete it anyway?')) return;
      if (!B || B.id !== id) return;
      bkText.delete(id); clearTimeout(bkTimer.get(id)); bkTimer.delete(id); bkFail.delete(id); // the waiting rolling copy is not needed any more
    }
    ls.del('hs-wb-b-' + id); boards = boards.filter((x) => x.id !== id); saveIndex();
    if (!copied) dropPics(gone); // with a copy the pictures stay until the next start, so RESTORE can show them again
    if (!boards.length) { const nb = blank('BOARD 1'); boards.push({ id: nb.id, name: nb.name, t: Date.now() }); saveIndex(); ls.set('hs-wb-b-' + nb.id, JSON.stringify(nb)); }
    openBoard(boards[0].id); fit(); badge(); showRestore();
    if (copied) status(`Deleted "${name}". RESTORE brings it back.`, 'ok');
  }
  async function showRestore() {
    const btn = $('[data-act="restoredel"]'); if (!btn || !bk) return;
    try { const l = await bk('whiteboardBackupDeleted'); btn.hidden = !(l && l.length); } catch (e) { btn.hidden = true; noBackend(e); }
  }
  async function restoreDeleted() {
    if (!bk) return;
    let last = null, b = null;
    try { last = ((await bk('whiteboardBackupDeleted')) || [])[0]; if (last) b = JSON.parse(await bk('whiteboardBackupLoad', last.id, last.file)); } catch { b = null; }
    if (!last) { showRestore(); return status('There is no deleted board to bring back.', 'warn'); }
    if (!b || !Array.isArray(b.items)) return status('That saved copy could not be read.', 'warn');
    const id = boards.some((x) => x.id === last.id) ? uid() : last.id; // never lands on a board that exists
    b.id = id; b.name = String(b.name || last.name || 'BOARD').slice(0, 60);
    boards.push({ id, name: b.name, t: Date.now() }); saveIndex();
    if (!ls.set('hs-wb-b-' + id, JSON.stringify(b))) { boards = boards.filter((x) => x.id !== id); saveIndex(); return status('There is no room in this PC\'s storage to bring the board back. Delete a board you do not need first.', 'warn'); }
    openBoard(id); fit();
    try { await bk('whiteboardBackupRestored', last.id, last.file); } catch {}
    showRestore();
    status(`Brought back "${b.name}". A picture only that board used may need adding again.`, 'ok');
  }
  $('.wb-boards').addEventListener('change', (e) => openBoard(e.target.value));
  $('.wb-name').addEventListener('input', (e) => { B.name = e.target.value.slice(0, 60) || 'BOARD'; const o = $('.wb-boards').selectedOptions[0]; if (o) o.textContent = B.name; save(); });
  $('.wb-ask').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); organize(); } });

  // ---------- start ----------
  const start = ls.get(CUR);
  openBoard(start && boards.find((x) => x.id === start) ? start : boards[0] ? boards[0].id : blank().id);
  setTool('select'); setMode(mode); recolor('#00FF88'); checkAi(); showRestore();
  if (H && H.on) H.on('claude-api-state', checkAi);
  // the page may be hidden at first (another tab is open): fit once it gets a real size
  let fitted = !!B.items.length && B.view && B.view.z !== 1;
  new ResizeObserver(() => {
    if (svg.clientWidth <= 50) return;
    if (needFit) { needFit = false; fitted = true; fit(); return; } // something drew on the board while the page was hidden
    if (!fitted) { fitted = true; if (B.items.length) fit(); else { B.view = { x: 60, y: 60, z: 1 }; view(); } return; }
    view(); // a bigger or smaller board shows more or less
  }).observe(svg);
  ready = startPics(); // this board's pictures in, old ones moved out of localStorage, unused ones dropped
  window.hsWhiteboard = { // small API for tests, the web demo and other modules (e.g. a Claude tool later)
    get board() { return B; }, select: (ids) => { sel.clear(); ids.forEach((i) => sel.add(i)); drawSel(); }, area: (b) => { sel.clear(); lastBox = b; drawSel(); },
    ask: (t, m) => { $('.wb-ask').value = t; if (m) setMode(m); return organize(); }, offline: (t, m) => { $('.wb-ask').value = t; if (m) setMode(m); offline(); },
    importBoard, exportJson: () => ({ kind: 'hyperspace-whiteboard', version: 1, name: B.name, items: B.items }), pngSvg: () => svgFor(B.items, 1).s,
    undo, redo, fit, get ready() { return ready; }, view, toWorld, zoomAt: (cx, cy, f) => zoomAt(cx, cy, f, true), sync: () => { view(); flushSave(); }, add: (items) => { const before = snap(); const c = sanitize(items); B.items.push(...c); commit(before); draw(); return c.map((i) => i.id); },
    applyReply: (txt) => { $('.wb-reply').value = txt; applyReply(); }, setTool, addImages,
    edit: (e) => { const c = O.cleanEdit(e); return c ? applyEdit(c) : 0; }, addImage, // addImage(File or Blob with a name, [x, y]?)
    // open({ board: 'new' | 'current' | <board name>, name, plan | text, mode, replace: [ids] }): draw on a board from
    // another part of the app (a Claude tool, VAULT, THREADS) without touching the ASK box, the saved layout mode or
    // the selection. plan = { layout, title, nodes, edges } (organize.js); text = notes for the offline organizer.
    // replace = ids of cards on that board to swap for the new ones (a region change). Returns what it did.
    open(o) {
      o = o || {};
      const want = String(o.board || 'new');
      if (want === 'new') {
        const nb = blank(String(o.name || '').trim().slice(0, 60) || undefined);
        boards.push({ id: nb.id, name: nb.name, t: Date.now() }); saveIndex(); ls.set('hs-wb-b-' + nb.id, JSON.stringify(nb)); openBoard(nb.id);
      } else if (want !== 'current') {
        const hit = boards.find((x) => x.name.toLowerCase() === want.toLowerCase());
        if (!hit) throw new Error(`There is no board called "${want}". Boards: ${boards.map((x) => x.name).join(', ')}`);
        if (hit.id !== B.id) openBoard(hit.id);
      }
      let plan = o.plan ? O.clean(o.plan) : null;
      if (!plan && String(o.text || '').trim()) plan = O.parse(o.text, O.LAYOUTS.includes(o.mode) ? o.mode : '');
      if (!plan || !plan.nodes.length) { needFit = true; fit(); return { board: B.name, cards: 0, items: 0 }; }
      const ids = (Array.isArray(o.replace) ? o.replace : []).map(String).filter((id) => byId(id));
      let t = { kind: 'board', items: [], box: null };
      if (ids.length) { sel.clear(); ids.forEach((i) => sel.add(i)); t = target(); }
      const n = place(plan, t);
      sel.clear(); lastBox = null; drawSel(); needFit = true; fit();
      return { board: B.name, cards: plan.nodes.length, items: n, layout: plan.layout };
    },
    boards: () => boards.map((x) => ({ name: x.name, current: x.id === B.id, items: x.id === B.id ? B.items.length : undefined })),
    show: () => { if (typeof window.showView === 'function') window.showView('whiteboard'); },
  };
})();
