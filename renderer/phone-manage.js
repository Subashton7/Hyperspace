// FILE MANAGEMENT on the phone (2026-12-01): delete, rename, move, copy, new folders and plain-text edits in FILES. The
// laptop does the work (src/phone-manage.js) and the results are on the laptop straight away.
//   SELECT   ☐ SELECT in the folder bar, or a long press on a row / tile: tick items, then DELETE · MOVE · COPY · RENAME
//   CARD     a file's card gets ✎ RENAME, ⇄ MOVE / COPY, ✕ DELETE, and ≡ EDIT TEXT for plain text files
//   DELETE   never for good: into a hidden phone-trash on the laptop. ↺ UNDO right after, RECENTLY DELETED on the FILES
//            home for 30 days (then the laptop's Recycle Bin)
//   ＋ ADD    upload files here, or a new folder
// Nothing here is kept on the phone except an unsaved edit (hs-m-: FORGET on the laptop wipes it).
(() => {
  const UI = window.PhoneUI, PF = window.PhoneFiles;
  if (!UI || !PF || !window.hs || hs.plain) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (m, bad) => UI.toast(m, bad);
  const newOp = () => `fm-${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('')}`;
  const TEXT = /\.(txt|md|csv|json|srt|cue|m3u8?)$/i;
  const DRAFT = 'hs-m-fm-draft';
  const S = { on: false, picked: new Map(), at: '', busy: false };
  const key = (it) => `${it.root}|${it.rel}`;
  const plain = (it) => ({ root: it.root, rel: it.rel });
  const count = (list) => { const n = list.length, d = list.filter((x) => x.dir).length; return `${n} ${n === 1 ? (d ? 'FOLDER' : 'FILE') : d === n ? 'FOLDERS' : d ? 'ITEMS' : 'FILES'}`; };
  const why = (e) => (e?.net ? 'LAPTOP NOT CONNECTED · OPEN HYPERSPACE THERE' : /no such call/.test(e?.message || '') ? 'UPDATE HYPERSPACE ON THE LAPTOP TO CHANGE FILES' : String(e?.message || e).toUpperCase());

  // ---------- asking the laptop: never waits on a laptop that isn't there; a retry never does it twice ----------
  async function ask(btn, name, ...args) {
    if (!UI.up()) { toast('LAPTOP NOT CONNECTED · OPEN HYPERSPACE THERE', true); return null; }
    if (S.busy || btn?.disabled) return null;
    S.busy = true; if (btn) btn.disabled = true;
    try { return await hs.callOp(newOp(), name, ...args); } catch (e) {
      // (no answer in time: the laptop may still have done it, so the folder is looked at again instead of guessing)
      if (e?.net) { toast("THE LAPTOP DIDN'T ANSWER IN TIME · IT MAY HAVE WORKED, CHECK THE FOLDER", true); PF.reload(); } else toast(why(e), true);
      return null;
    } finally { S.busy = false; if (btn) btn.disabled = false; }
  }
  // after a change: what moved or went is forgotten here, the folder is drawn again
  function after(items) { for (const it of items || []) PF.forget(it.root, it.rel); return PF.reload(); }

  // ---------- SELECT mode ----------
  const viewKey = () => { const v = PF.view(); return v.mode === 'dir' ? `${v.root}|${v.rel}` : ''; };
  function selectOn(first) {
    if (!viewKey()) return;
    S.on = true; S.at = viewKey(); S.picked.clear();
    if (first) S.picked.set(key(first), first);
    $('[data-page="files"]').classList.add('fm-sel');
    $('#fm-bar').classList.remove('hidden');
    paint();
  }
  function selectOff() {
    if (!S.on && $('#fm-bar').classList.contains('hidden')) return;
    S.on = false; S.picked.clear();
    $('[data-page="files"]').classList.remove('fm-sel');
    $('#fm-bar').classList.add('hidden');
    paint();
  }
  // the ticks on screen, and the bar's count and buttons
  function paint() {
    for (const el of document.querySelectorAll('#fx-body .fx-row[data-rel]')) el.classList.toggle('fm-on', S.on && S.picked.has(`${el.dataset.root}|${el.dataset.rel}`));
    const n = S.picked.size, list = [...S.picked.values()];
    $('#fm-count').textContent = n ? `${count(list)} PICKED` : 'TAP TO PICK';
    for (const id of ['#fm-del', '#fm-mv', '#fm-cp', '#fm-zip']) $(id).disabled = !n;
    $('#fm-ren').disabled = n !== 1;
  }
  function toggle(el) {
    const it = PF.item(el.dataset.root, el.dataset.rel);
    if (!it) return;
    if (S.picked.has(key(it))) S.picked.delete(key(it)); else S.picked.set(key(it), it);
    paint();
  }
  // long press on a row or tile: SELECT mode with that one ticked (the tap that follows is swallowed)
  const LP = { t: 0, x: 0, y: 0, el: null, fired: false };
  const body = $('#fx-body');
  body.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.fx-row[data-rel]');
    if (!el || el.dataset.note || !viewKey() || e.button > 0) return;
    LP.el = el; LP.x = e.clientX; LP.y = e.clientY; LP.fired = false;
    clearTimeout(LP.t);
    LP.t = setTimeout(() => {
      if (!LP.el || !LP.el.isConnected) return;
      LP.fired = true;
      if (!S.on) { const it = PF.item(LP.el.dataset.root, LP.el.dataset.rel); selectOn(it); } else toggle(LP.el);
      try { navigator.vibrate?.(20); } catch {}
    }, 520);
  });
  const cancelLP = () => { clearTimeout(LP.t); LP.el = null; };
  body.addEventListener('pointermove', (e) => { if (LP.el && Math.hypot(e.clientX - LP.x, e.clientY - LP.y) > 10) cancelLP(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) body.addEventListener(ev, () => { clearTimeout(LP.t); });
  body.addEventListener('scroll', cancelLP, { passive: true });
  document.querySelector('main')?.addEventListener('scroll', cancelLP, { passive: true });
  body.addEventListener('contextmenu', (e) => { if (e.target.closest('.fx-row[data-rel]') && viewKey()) e.preventDefault(); });
  // (the click that ends a long press must not also open the item)
  body.addEventListener('click', (e) => { if (LP.fired) { LP.fired = false; e.stopPropagation(); e.preventDefault(); } }, true);

  // ---------- the sheet: RENAME, NEW FOLDER, ADD, MOVE / COPY, a delete to confirm ----------
  const sheet = (title, html) => { $('#fm-title').textContent = title; $('#fm-b').innerHTML = html; $('#fm-sheet').classList.remove('hidden'); };
  const closeSheet = () => { $('#fm-sheet').classList.add('hidden'); $('#fm-b').innerHTML = ''; S.sheet = null; };
  $('#fm-x').addEventListener('click', closeSheet);

  function renameSheet(it) {
    S.sheet = { kind: 'rename', it };
    sheet('✎ RENAME', `<div class="sub fx-wrap">${it.dir ? 'Folder' : 'File'} in ${esc(PF.rootName(it.root))}${it.rel.includes('/') ? ' / ' + esc(it.rel.split('/').slice(0, -1).join(' / ')) : ''}. Never over another file.</div>
      <input class="pn-title fm-in" id="fm-name" maxlength="180" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(it.name)}">
      <div class="fx-acts fm-go"><button class="hot" data-go="rename">✎ RENAME</button></div>`);
    const i = $('#fm-name'), dot = it.dir ? -1 : it.name.lastIndexOf('.');
    setTimeout(() => { i.focus(); try { i.setSelectionRange(0, dot > 0 ? dot : it.name.length); } catch {} }, 60);
  }
  function folderSheet() {
    const v = PF.view();
    S.sheet = { kind: 'folder', root: v.root, rel: v.rel };
    sheet('▣ NEW FOLDER', `<div class="sub fx-wrap">In ${esc(PF.rootName(v.root))}${v.rel ? ' / ' + esc(v.rel.split('/').join(' / ')) : ''}.</div>
      <input class="pn-title fm-in" id="fm-name" maxlength="180" autocomplete="off" placeholder="folder name" value="">
      <div class="fx-acts fm-go"><button class="hot" data-go="folder">▣ MAKE IT</button></div>`);
    setTimeout(() => $('#fm-name')?.focus(), 60);
  }
  function addSheet() {
    const v = PF.view();
    sheet('＋ ADD HERE', `<div class="sub fx-wrap">Into ${esc(PF.rootName(v.root))}${v.rel ? ' / ' + esc(v.rel.split('/').join(' / ')) : ''} on the laptop. Uploads never replace a file: a name already there gets (2).</div>
      <div class="fx-acts fm-go"><button class="hot" data-go="upload">⇧ UPLOAD FILES</button><button data-go="newfolder">▣ NEW FOLDER</button></div>`);
  }
  // DELETE: straight away (it can be undone); many items or a folder: one tap more first
  async function del(items, btn, sure) {
    if (!items.length) return;
    if (!sure && (items.length >= 5 || items.some((x) => x.dir))) {
      S.sheet = { kind: 'delete', items };
      return sheet('✕ DELETE', `<div class="sub fx-wrap">Delete ${esc(count(items).toLowerCase())}${items.length === 1 ? `: <b>${esc(items[0].name)}</b>` : ''}${items.some((x) => x.dir) ? ' (with everything inside)' : ''}?
        They go to RECENTLY DELETED on the laptop for 30 days, then to its Recycle Bin. UNDO brings them straight back.</div>
        <div class="fx-acts fm-go"><button class="fm-danger hot" data-go="delete">✕ DELETE ${esc(count(items))}</button><button data-go="cancel">KEEP THEM</button></div>`);
    }
    const r = await ask(btn, 'filesDelete', items.map(plain));
    if (!r) return;
    closeSheet(); PF.closeCard(); selectOff();
    undoBar(`DELETED ${r.count === 1 && r.names?.[0] ? r.names[0] : count(items)}${r.fails?.length ? ` · ${r.fails.length} COULDN'T` : ''}`, r.batch);
    after(items);
  }

  // MOVE / COPY: a folder picker inside the four FILES folders
  async function pickSheet(mode, items, root, rel) {
    S.sheet = { kind: 'pick', mode, items, root, rel: rel || '' };
    const roots = PF.roots() || (await hs.call('filesRoots').then((r) => r.roots).catch(() => null)) || [];
    const ps = (rel || '').split('/').filter(Boolean);
    const crumbs = [`<button data-pr="">${esc(PF.rootName(root))}</button>`, ...ps.map((p, i) => `<button data-pr="${esc(ps.slice(0, i + 1).join('/'))}">${esc(p)}</button>`)].join(' / ');
    sheet(mode === 'move' ? '⇢ MOVE TO…' : '⧉ COPY TO…', `<div class="seg fm-seg"><button data-mode="move" class="${mode === 'move' ? 'on' : ''}">MOVE</button><button data-mode="copy" class="${mode === 'copy' ? 'on' : ''}">COPY</button></div>
      <div class="sub fx-wrap">${esc(count(items))}${items.length === 1 ? ` · ${esc(items[0].name)}` : ''}. Pick the folder, then tap ${mode === 'move' ? 'MOVE' : 'COPY'} HERE. A name already there gets (2).</div>
      <div class="td-chips">${roots.filter((r) => r.there !== false).map((r) => `<button class="td-chip${r.id === root ? ' on' : ''}" data-proot="${esc(r.id)}">${esc(r.name)}</button>`).join('')}</div>
      <div class="hint fx-crumb fm-crumb">${ps.length ? `<button data-pr="${esc(ps.slice(0, -1).join('/'))}">‹ UP</button> ` : ''}${crumbs}</div>
      <div id="fm-dirs"><div class="hint">opening…</div></div>
      <div class="fx-acts fm-go"><button class="hot" data-go="here">${mode === 'move' ? '⇢ MOVE' : '⧉ COPY'} HERE</button><button data-go="mkdir">▣ NEW FOLDER HERE</button></div>
      <div class="m-bar fm-mk hidden" id="fm-mk"><input id="fm-mkname" maxlength="180" autocomplete="off" placeholder="new folder name"><button class="td-chip" data-go="mkdo">MAKE</button></div>`);
    try {
      const r = await hs.call('filesList', root, rel || '', 'az');
      if (S.sheet?.kind !== 'pick' || S.sheet.root !== root || S.sheet.rel !== (rel || '')) return;
      const dirs = r.items.filter((x) => x.dir);
      // (a picked folder can't go inside itself: it is shown, but greyed)
      const inside = (x) => items.some((it) => it.dir && it.root === root && (x.rel === it.rel || x.rel.startsWith(`${it.rel}/`)));
      $('#fm-dirs').innerHTML = dirs.length ? dirs.map((x) => `<button class="fx-row fm-dir" data-pd="${esc(x.rel)}" ${inside(x) ? 'disabled' : ''}><span class="fx-i fx-dir">▣</span><span class="fx-t"><b>${esc(x.name)}</b></span><span class="fx-go">›</span></button>`).join('')
        : '<div class="hint">no folders in here</div>';
    } catch (e) { $('#fm-dirs').innerHTML = `<div class="hint">${esc(why(e))}</div>`; }
  }
  async function transfer(btn) {
    const s = S.sheet;
    const r = await ask(btn, 'filesTransfer', s.mode, s.items.map(plain), s.root, s.rel);
    if (!r) return;
    const where = `${PF.rootName(s.root)}${s.rel ? ' / ' + s.rel.split('/').pop().toUpperCase() : ''}`;
    closeSheet(); PF.closeCard(); selectOff();
    if (r.job) toast(`${s.mode === 'move' ? 'MOVING' : 'COPYING'} ${count(s.items)} · SEE JOBS`);
    else toast(`${s.mode === 'move' ? 'MOVED' : 'COPIED'} ${r.done.count} TO ${where}${r.done.fails?.length ? ` · ${r.done.fails.length} COULDN'T` : ''}`, !!r.done.fails?.length);
    after(s.mode === 'move' ? s.items : []);
  }

  $('#fm-b').addEventListener('click', async (e) => {
    const s = S.sheet;
    const m = e.target.closest('[data-mode]');
    if (m && s?.kind === 'pick') return pickSheet(m.dataset.mode, s.items, s.root, s.rel);
    const pr = e.target.closest('[data-proot]');
    if (pr && s?.kind === 'pick') return pickSheet(s.mode, s.items, pr.dataset.proot, '');
    const up = e.target.closest('[data-pr]');
    if (up && s?.kind === 'pick') return pickSheet(s.mode, s.items, s.root, up.dataset.pr);
    const d = e.target.closest('[data-pd]');
    if (d && !d.disabled && s?.kind === 'pick') return pickSheet(s.mode, s.items, s.root, d.dataset.pd);
    const go = e.target.closest('[data-go]'); if (!go) return;
    const g = go.dataset.go;
    if (g === 'cancel') return closeSheet();
    if (g === 'upload') { closeSheet(); return $('#fx-pick').click(); }
    if (g === 'newfolder') return folderSheet();
    if (g === 'delete' && s?.kind === 'delete') return del(s.items, go, true);
    if (g === 'here' && s?.kind === 'pick') return transfer(go);
    if (g === 'mkdir' && s?.kind === 'pick') { $('#fm-mk').classList.remove('hidden'); return $('#fm-mkname').focus(); }
    if (g === 'mkdo' && s?.kind === 'pick') {
      const name = $('#fm-mkname').value.trim();
      if (!name) return toast('TYPE A NAME', true);
      const r = await ask(go, 'filesNewFolder', s.root, s.rel, name);
      if (r) { toast(`MADE ${r.name}`); return pickSheet(s.mode, s.items, s.root, r.rel); }
      return;
    }
    if (g === 'rename' && s?.kind === 'rename') {
      const v = $('#fm-name').value.trim();
      if (!v) return toast('TYPE A NAME', true);
      if (v === s.it.name) return closeSheet();
      const r = await ask(go, 'filesRename', plain(s.it), v);
      if (!r) return;
      closeSheet(); PF.closeCard(); selectOff();
      toast(`RENAMED TO ${r.name}`);
      return after([s.it]);
    }
    if (g === 'folder' && s?.kind === 'folder') {
      const v = $('#fm-name').value.trim();
      if (!v) return toast('TYPE A NAME', true);
      const r = await ask(go, 'filesNewFolder', s.root, s.rel, v);
      if (!r) return;
      closeSheet(); toast(`MADE ${r.name}`);
      return PF.reload();
    }
  });
  $('#fm-b').addEventListener('keydown', (e) => { if (e.key !== 'Enter') return;
    if (e.target.id === 'fm-name') { e.preventDefault(); $('#fm-b [data-go="rename"], #fm-b [data-go="folder"]')?.click(); }
    if (e.target.id === 'fm-mkname') { e.preventDefault(); $('#fm-b [data-go="mkdo"]')?.click(); } });

  // ---------- the action bar ----------
  const picked = () => [...S.picked.values()];
  $('#fm-done').addEventListener('click', selectOff);
  $('#fm-all').addEventListener('click', () => {
    const all = PF.shown();
    if (all.every((it) => S.picked.has(key(it)))) S.picked.clear(); else for (const it of all) S.picked.set(key(it), it);
    paint();
  });
  $('#fm-del').addEventListener('click', (e) => del(picked(), e.currentTarget));
  $('#fm-mv').addEventListener('click', () => { const v = PF.view(); pickSheet('move', picked(), v.root, v.rel); });
  $('#fm-cp').addEventListener('click', () => { const v = PF.view(); pickSheet('copy', picked(), v.root, v.rel); });
  $('#fm-ren').addEventListener('click', () => { const p = picked(); if (p.length === 1) renameSheet(p[0]); });
  // ZIP / UNZIP: the laptop packs or unpacks as a JOBS entry (progress there, a buzz when done)
  async function zipJob(btn, name, arg, what) {
    const r = await ask(btn, name, arg);
    if (!r) return;
    PF.closeCard(); selectOff();
    toast(`${what} ON THE LAPTOP · SEE JOBS`);
  }
  $('#fm-zip').addEventListener('click', (e) => zipJob(e.currentTarget, 'filesZip', picked().map(plain), 'ZIPPING'));

  // ---------- the file card ----------
  function card(it) {
    const can = !!it && !!it.rel;
    for (const id of ['#fx-ren', '#fx-mv', '#fx-del']) $(id).classList.toggle('hidden', !can);
    $('#fx-unzip').classList.toggle('hidden', !(can && !it.dir && /\.zip$/i.test(it.name)));
    $('#fx-edit').classList.toggle('hidden', !(can && !it.dir && TEXT.test(it.name) && (it.size == null || it.size <= 1024 * 1024)));
  }
  const cur = () => PF.cur();
  $('#fx-ren').addEventListener('click', () => { const it = cur(); if (it) renameSheet(it); });
  $('#fx-mv').addEventListener('click', () => { const it = cur(); if (!it) return; const ps = it.rel.split('/'); pickSheet('move', [it], it.root, ps.slice(0, -1).join('/')); });
  $('#fx-del').addEventListener('click', (e) => { const it = cur(); if (it) del([it], e.currentTarget); });
  $('#fx-edit').addEventListener('click', () => { const it = cur(); if (it) edit(it); });
  $('#fx-unzip').addEventListener('click', (e) => { const it = cur(); if (it) zipJob(e.currentTarget, 'filesUnzip', plain(it), 'UNZIPPING'); });

  // ---------- UNDO (its own bar: the toast can't be tapped) ----------
  let undoT = 0;
  function undoBar(text, batch) {
    $('#fm-undo-t').textContent = text;
    const b = $('#fm-undo-b'); b.dataset.batch = batch || ''; b.classList.toggle('hidden', !batch); b.disabled = false;
    $('#fm-undo').classList.remove('hidden');
    clearTimeout(undoT); undoT = setTimeout(() => $('#fm-undo').classList.add('hidden'), 9000);
  }
  $('#fm-undo-b').addEventListener('click', async (e) => {
    const batch = e.currentTarget.dataset.batch; if (!batch) return;
    const r = await ask(e.currentTarget, 'filesUndo', batch);
    $('#fm-undo').classList.add('hidden');
    if (!r) return;
    toast(`PUT BACK ${r.count}`);
    if ($('#fm-edit').classList.contains('hidden')) PF.reload(); else reopen();
  });

  // ---------- EDIT plain text ----------
  const ED = { it: null, was: null, op: null, base: '' };
  // unsaved edits, one per file (the newest 5), kept on this phone until saved
  const drafts = () => { try { const d = JSON.parse(localStorage.getItem(DRAFT)); return Array.isArray(d) ? d : []; } catch { return []; } };
  const readDraft = (root, rel) => drafts().find((d) => d && d.root === root && d.rel === rel) || null;
  const writeDraft = (d, forget) => {
    try {
      const rest = drafts().filter((x) => x && !(x.root === (d || forget).root && x.rel === (d || forget).rel));
      const all = d ? [d, ...rest].slice(0, 5) : rest;
      if (all.length) localStorage.setItem(DRAFT, JSON.stringify(all)); else localStorage.removeItem(DRAFT);
    } catch {}
  };
  async function edit(it) {
    if (!UI.up()) return toast('LAPTOP NOT CONNECTED · OPEN HYPERSPACE THERE', true);
    let r;
    try { r = await hs.call('filesTextOpen', plain(it)); } catch (e) { return toast(why(e), true); }
    PF.closeCard();
    ED.it = { root: r.root, rel: r.rel, name: r.name }; ED.was = { size: r.size, mtime: r.mtime }; ED.op = null; ED.base = r.text;
    $('#fm-e-name').textContent = r.name;
    const ta = $('#fm-text'); ta.value = r.text;
    const d = readDraft(r.root, r.rel);
    let note = 'Saved on the laptop only if the file is unchanged since you opened it. The old version stays in RECENTLY DELETED.';
    if (d && d.root === r.root && d.rel === r.rel && d.size === r.size && d.mtime === r.mtime && typeof d.text === 'string') { ta.value = d.text; note = 'Your unsaved changes from before are back. SAVE ON LAPTOP to keep them.'; }
    else if (d && d.root === r.root && d.rel === r.rel) writeDraft(null, r); // (the file changed since: that old draft doesn't fit any more)
    $('#fm-e-note').textContent = note;
    $('#fm-e-st').textContent = '≡ EDIT';
    $('#fm-edit').classList.remove('hidden');
  }
  async function reopen() { if (ED.it) { const it = ED.it; $('#fm-edit').classList.add('hidden'); await edit(it); } }
  $('#fm-text').addEventListener('input', () => { ED.op = null; $('#fm-undo').classList.add('hidden'); $('#fm-e-st').textContent = '≡ EDIT · NOT SAVED'; });
  $('#fm-e-x').addEventListener('click', () => {
    const ta = $('#fm-text');
    // (closed with changes not saved: kept on this phone, back next time this file is opened unchanged)
    if (ED.it && ta.value !== ED.base) { writeDraft({ ...ED.it, ...ED.was, text: ta.value }); toast('NOT SAVED · KEPT ON THIS PHONE FOR NEXT TIME'); }
    $('#fm-edit').classList.add('hidden'); ta.value = ''; ED.it = null;
  });
  $('#fm-e-save').addEventListener('click', async (e) => {
    const b = e.currentTarget, ta = $('#fm-text');
    if (!ED.it || b.disabled) return;
    if (ta.value === ED.base) return toast('NOTHING CHANGED');
    if (!UI.up()) { writeDraft({ ...ED.it, ...ED.was, text: ta.value }); return toast('LAPTOP NOT CONNECTED · KEPT ON THIS PHONE', true); }
    if (new Blob([ta.value]).size > 1024 * 1024) return toast('TOO BIG TO SAVE FROM THE PHONE (1 MB)', true);
    ED.op = ED.op || newOp(); // (the same text sent again after a lost answer: the laptop answers the same, no second copy)
    b.disabled = true; $('#fm-e-st').textContent = '≡ SAVING…';
    const c = new AbortController(), t = setTimeout(() => c.abort(), 30000);
    try {
      const q = new URLSearchParams({ root: ED.it.root, rel: ED.it.rel, size: String(ED.was.size), mtime: String(ED.was.mtime), op: ED.op });
      const res = await fetch(`/files/text?${q}`, { method: 'POST', headers: { 'X-HS-Key': hs.key() || '', 'Content-Type': 'text/plain; charset=utf-8' }, body: ta.value, signal: c.signal });
      const j = await res.json().catch(() => ({ ok: false, error: res.status === 404 ? 'no such call' : `the laptop answered ${res.status}` }));
      if (!j.ok) throw new Error(j.error || 'not saved');
      const d = j.data;
      writeDraft(null, ED.it);
      if (d.conflict) {
        $('#fm-e-st').textContent = '≡ SAVED AS A COPY';
        $('#fm-e-note').textContent = `It had changed on the laptop since you opened it, so nothing was written over: your text is saved as "${d.name}" next to it.`;
        ED.it = { root: d.root, rel: d.rel, name: d.name }; ED.base = ta.value; ED.was = { size: -1, mtime: -1 };
        toast(`SAVED AS ${d.name}`);
        return reopen();
      }
      ED.was = { size: d.size, mtime: d.mtime }; ED.base = ta.value; ED.op = null;
      $('#fm-e-st').textContent = '≡ SAVED';
      undoBar(`SAVED ${ED.it.name}`, d.batch);
    } catch (err) {
      writeDraft({ ...ED.it, ...ED.was, text: ta.value });
      $('#fm-e-st').textContent = '≡ EDIT · NOT SAVED';
      toast(err.name === 'AbortError' || /fetch|network|load failed/i.test(err.message) ? 'LAPTOP NOT CONNECTED · KEPT ON THIS PHONE' : why(err), true);
    } finally { clearTimeout(t); b.disabled = false; }
  });

  // ---------- RECENTLY DELETED on the FILES home ----------
  const TR = { open: false };
  const ago = (t) => { const d = Math.floor((Date.now() - t) / 864e5); return d < 1 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
  async function home() {
    const box = $('#fx-trash'); if (!box || !UI.up()) return;
    let r; try { r = await hs.call('filesTrashList'); } catch { return; }
    if (!$('#fx-trash')) return;
    if (!r.items.length) { box.innerHTML = ''; return; }
    const shown = TR.open ? r.items : r.items.slice(0, 3);
    const from = (x) => `${PF.rootName(x.root)}${x.rel.includes('/') ? ' / ' + x.rel.split('/').slice(0, -1).join(' / ') : ''}`;
    box.innerHTML = `<div class="h fx-h">♻ RECENTLY DELETED <em>${r.total} · Recycle Bin after 30 days</em></div>
      ${shown.map((x) => `<div class="fx-row fm-tr"><span class="fx-i fx-${x.dir ? 'dir' : 'file'}">${x.dir ? '▣' : '◇'}</span><span class="fx-t"><b>${esc(x.name)}</b><small>${esc([x.kind === 'edit' ? 'old version before a phone edit' : x.kind === 'moved' ? 'the original of a move' : `from ${from(x)}`, ago(x.at), `${x.days} day${x.days === 1 ? '' : 's'} left`].join(' · '))}</small></span><button class="td-chip" data-restore="${esc(x.id)}">↺ PUT BACK</button></div>`).join('')}
      ${r.items.length > 3 ? `<button class="td-chip fm-more" data-trmore>${TR.open ? 'SHOW FEWER' : `SHOW ALL ${r.items.length}`}</button>` : ''}`;
  }
  $('[data-page="files"]').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-restore]');
    if (b) {
      const r = await ask(b, 'filesRestore', [b.dataset.restore]);
      if (r) { toast(`PUT BACK ${r.items[0]?.name || ''}`.trim()); PF.reload(); }
      return;
    }
    if (e.target.closest('[data-trmore]')) { TR.open = !TR.open; home(); }
  });

  // ---------- hooks from phone-files.js ----------
  window.PhoneManage = {
    // a tap in FILES: SELECT mode ticks instead of opening; the folder bar's ☐ SELECT and ＋ ADD
    tap(t) {
      if (t.matches('[data-fm]')) {
        if (t.dataset.fm === 'select') { if (S.on) selectOff(); else selectOn(null); }
        else if (t.dataset.fm === 'add') addSheet();
        return true;
      }
      if (S.on && t.matches('.fx-row[data-rel]') && !t.dataset.note && viewKey() === S.at) { toggle(t); return true; }
      return false;
    },
    // a folder was drawn: another folder leaves SELECT mode, the same one keeps its ticks
    drawn() {
      if (S.on && viewKey() !== S.at) selectOff();
      else if (S.on) { for (const k of [...S.picked.keys()]) { const [r, ...rest] = k.split('|'); if (!PF.item(r, rest.join('|'))) S.picked.delete(k); } paint(); }
    },
    home,
    card,
  };
  // a big MOVE / COPY finished in JOBS: the folder showing is drawn again, so its rows are right
  hs.on('job', (j) => { if (j && j.kind === 'files' && j.end && PF.on()) PF.reload(); });
  addEventListener('hs-tab', (e) => { if (e.detail !== 'files') { selectOff(); closeSheet(); $('#fm-undo').classList.add('hidden'); if (!$('#fm-edit').classList.contains('hidden')) $('#fm-e-x').click(); } });
  addEventListener('hs-up', (e) => { if (!e.detail) $('#fm-undo').classList.add('hidden'); });
  // (phone-files.js drew its folder bar before this loaded: draw it again with SELECT and ＋ ADD)
  if (PF.on() && PF.view().mode === 'dir') PF.reload();
})();
