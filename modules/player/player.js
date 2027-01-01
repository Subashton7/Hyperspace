// CRATE: a music player for your downloaded tracks with everything rekordbox knows about them (BPM, key in
// Camelot or musical, rating, colour, plays, hot/memory cues, playlists, history, the colour waveform) plus
// what SoundCloud knows (artwork, release date, genre, tags, label, stats, links). Plays through the
// two-deck engine in crate-engine.js, so tracks can hand over with a crossfade (bass swap, tempo match,
// beat-aligned start). Side panel: INFO, MIX NEXT (harmonic), DOUBLES (what layers well on top) and UP NEXT.
// The DJ DECKS sub-tab (crate-dj.js, the DJ module) uses the same decks by hand.
// MUSIC PLAYER module (modules/player, was renderer/crate.js): a module.json "base" script, so it runs before the DJ and
// VJ pages that read window.CRATE at load time. Needs the music-lib module. See modules/player/MODULE.md.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (!document.getElementById('view-crate')) return;
  // the library itself (tracks, play counts, smart-list rules, doubles, waveforms, the decks) lives in the music-lib base
  // module (modules/music-lib, window.MusicLib); this file is the MUSIC PLAYER's screen on top of it
  const ML = window.MusicLib;
  if (!ML || !ML.engine) { const src = document.getElementById('cr-src'); if (src) src.textContent = 'the MUSIC LIBRARY module is not installed'; return; }
  const E = ML.engine;
  const rowH = 38;
  const XF_DEFAULTS = { T: 8, beatStart: true, bassSwap: true, matchTempo: true, skipTail: true };
  const C = {
    list: [], view: { kind: 'all' }, sort: null, query: '',
    queue: [], qi: -1, shuffle: false, repeat: 'off', cur: null,
    deck: E.A, sel: null, side: 'info', mode: 'player', mix: null, xf: { ...XF_DEFAULTS }, vol: 1,
  };
  // WHO OWNS WHAT (modules/music-lib/MODULE.md): C.lib / C.byId / C.state / C.feats and the display prefs C.keyFmt /
  // C.clean are the music-lib store's (ML.S); these accessors keep the old C.* names working for this file, the DJ page
  // and the VJ mini player. Everything else on C is the player's own screen state.
  for (const k of ['lib', 'byId', 'state', 'feats', 'keyFmt', 'clean']) Object.defineProperty(C, k, { get: () => ML.S[k], set: (v) => { ML.S[k] = v; }, enumerable: true });
  try {
    const p = JSON.parse(localStorage.getItem('crate') || '{}');
    Object.assign(C, { keyFmt: p.keyFmt || 'camelot', clean: p.clean !== false, repeat: p.repeat || 'off', shuffle: !!p.shuffle, out: p.out || '', vol: p.vol ?? 1, xf: { ...XF_DEFAULTS, ...(p.xf || {}) } });
  } catch {}
  const savePrefs = () => { try { localStorage.setItem('crate', JSON.stringify({ keyFmt: C.keyFmt, clean: C.clean, repeat: C.repeat, shuffle: C.shuffle, vol: C.vol, out: C.out || '', xf: C.xf })); } catch {} };
  const au = () => C.deck.el;

  // ---------------- keys + display helpers (shared, from music-lib) ----------------
  const { camelot, keyHue, keyLabel, keyDist, names, fmtLen, released, hashHue, media, artUrl, art, plays, trackUrl } = ML;
  const compatible = (a, b) => { const k = keyDist(a, b); return !!k && ((k.d === 0) || (k.d === 1 && !k.rel)); };
  const fmtLong = (s) => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} h ${m} min` : `${m} min`; };
  const fmtNum = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));
  const fmtDate = (s) => (s ? new Date(s).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : '');
  const COLORS = { 1: '#ff4fa3', 2: '#ff3b3b', 3: '#ff9a1f', 4: '#ffe11f', 5: '#2ef06a', 6: '#22e4e4', 7: '#3c7dff', 8: '#a64dff' };
  const CUE_COLORS = ['#2ef06a', '#ff4fa3', '#ff3b3b', '#ff9a1f', '#ffe11f', '#22e4e4', '#3c7dff', '#a64dff'];

  // ---------------- loading ----------------
  async function load(refresh = false) {
    $('#cr-src').textContent = 'reading rekordbox + scanning folders…';
    C.loading = true;
    try {
      const lib = await ML.load(refresh);
      painted(lib);
    } catch (e) { $('#cr-src').textContent = `couldn't read the library: ${e.message}`; C.lib = C.lib || { tracks: [], playlists: [], history: [], folders: [], error: e.message }; C.byId = C.byId || new Map(); if (!C.list.length) { renderNav(); setView(C.view, true); } } finally { C.loading = false; }
  }
  const NO_RB = /starting|no rekordbox library/; // not an error for the person looking: the helper is waking up, or they simply don't use rekordbox
  // draw everything that shows the library (after this file's own read, or one music-lib did by itself)
  function painted(lib, fromStore = false) {
    const sk = lib.scan?.skipped ? ` · ${lib.scan.skipped} skipped` : '';
    $('#cr-src').textContent = !lib.tracks.length ? (lib.error && !NO_RB.test(lib.error) ? lib.error : 'no music yet') : lib.source === 'rekordbox' ? `REKORDBOX + FOLDERS · ${lib.tracks.length}${sk}` : `${lib.tracks.length} tracks${sk}`;
    if (!lib.tracks.length) discover();
    renderNav();
    setView(C.view, true);
    if (!fromStore) ML.emit('lib-changed', { lib }); // also fires the old hs-crate-lib window event (a store re-read already did)
    renderSettings();
    renderMineList();
  }
  ML.on('features', () => renderSide()); // music-lib re-reads the energy / drop numbers after every library read

  // ---------------- empty library: big buttons, scan progress, auto-discovered places ----------------
  C.scan = null; C.found = null;
  const scanLine = (p) => (!p ? '' : p.running ? `scanning… ${p.found} songs found${p.skipped ? ` · ${p.skipped} skipped` : ''}` : `${p.found} songs found${p.skipped ? ` · ${p.skipped} unreadable skipped` : ''}`);
  function emptyHtml() {
    const busy = C.scan && C.scan.running, f = C.found || [];
    const spots = f.filter((d) => d.count > 0);
    return `<div class="cr-empty big" id="cr-emptybox">
      <h3>${busy ? 'LOOKING FOR YOUR MUSIC…' : 'NO MUSIC IN HERE YET'}</h3>
      <p class="cr-scanline" id="cr-scanline">${busy ? esc(scanLine(C.scan)) : C.lib?.error && !NO_RB.test(C.lib.error) ? esc("couldn't read rekordbox: " + C.lib.error) : 'pick where your songs live, or just drag song files and folders from Explorer onto this page'}</p>
      <div class="cr-bigbtns">
        <button class="act big" data-em="scan"${busy ? ' disabled' : ''}>⟳ SCAN MY MUSIC FOLDER</button>
        <button class="act big" data-em="folder">＋ ADD FOLDER…</button>
        <button class="act big" data-em="files">＋ ADD FILES…</button>
      </div>
      ${spots.length ? `<div class="cr-spots"><span>FOUND ON THIS PC:</span>${spots.map((d) => `<em>${esc(d.label)} · ${d.count >= 5000 ? '5000+' : d.count} songs${d.watched ? ' · in your library' : ''}</em>`).join('')}</div>` : ''}
      <div class="dim tiny">drag song files or whole folders from Explorer straight onto this page</div>
    </div>`;
  }
  async function discover() { C.found = await ML.discover(); if (C.lib && !C.lib.tracks.length) renderRows(true); }
  async function scanMine() {
    C.scan = { running: true, found: 0, skipped: 0 }; C.scanBusy = true; renderRows(true);
    $('#cr-src').textContent = 'scanning your music…';
    try { const r = await ML.scanMine({ reload: false }); toast(`FOUND ${r.count} SONGS${r.scan?.skipped ? ` · ${r.scan.skipped} UNREADABLE SKIPPED` : ''}`); } catch (e) { toast(`SCAN FAILED · ${e.message}`, true); }
    C.scan = null; C.scanBusy = false; await load();
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-em]');
    if (!b) return;
    const k = b.dataset.em;
    if (k === 'scan') return scanMine();
    if (k === 'folder') { await ML.addFolders({ reload: false }); return load(); }
    if (k === 'files') { const r = await ML.addFiles({ reload: false }); if (r.added) { toast(`ADDED ${r.added} ITEM${r.added > 1 ? 'S' : ''}`); load(); } }
  });
  ML.on('lib-scan', (p) => {
    C.scan = p;
    const src = $('#cr-src');
    if (p.running && (C.loading || C.scanBusy)) { src.textContent = scanLine(p); const l = document.getElementById('cr-scanline'); if (l) l.textContent = scanLine(p); }
  });
  // Explorer drag-and-drop: song files and folders dropped anywhere on MUSIC (LIBRARY or DJ PERFORMANCE) join the library
  const crateEl = document.querySelector('.crate');
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  let dropDepth = 0;
  const viewEl = document.getElementById('view-crate');
  viewEl.addEventListener('dragenter', (e) => { if (hasFiles(e)) { dropDepth++; crateEl.classList.add('drop-files'); } });
  viewEl.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  viewEl.addEventListener('dragleave', (e) => { if (hasFiles(e) && --dropDepth <= 0) { dropDepth = 0; crateEl.classList.remove('drop-files'); } });
  viewEl.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); e.stopPropagation(); dropDepth = 0; crateEl.classList.remove('drop-files');
    const paths = [...e.dataTransfer.files].map((f) => (hs.pathOf ? hs.pathOf(f) : f.path)).filter(Boolean);
    if (!paths.length) return toast("COULDN'T READ THE DROPPED FILES", true);
    C.scan = { running: true, found: 0, skipped: 0 };
    toast(`ADDING ${paths.length} ITEM${paths.length > 1 ? 'S' : ''}…`);
    try {
      const r = await ML.dropPaths(paths, { reload: false });
      if (!r.added) { C.scan = null; return toast('NO SONGS IN WHAT YOU DROPPED (mp3 wav flac m4a aac ogg opus aif wma)', true); }
      await load();
      toast(`ADDED ${r.folders ? r.folders + ' FOLDER' + (r.folders > 1 ? 'S' : '') : ''}${r.folders && r.files ? ' + ' : ''}${r.files ? r.files + ' SONG' + (r.files > 1 ? 'S' : '') : ''}`);
    } catch (err) { C.scan = null; toast(`DROP FAILED · ${err.message}`, true); }
  });
  // double-click / A B C D buttons / drag to a deck all live on the track list; this line says so in DJ PERFORMANCE
  { const hint = document.createElement('div'); hint.className = 'cr-djhint'; hint.innerHTML = 'LOAD A TRACK: <b>double-click</b> a row · press <b>A</b> <b>B</b> <b>C</b> <b>D</b> on it · or <b>drag</b> it onto a deck'; $('#cr-thead').before(hint); }

  // ---------------- sidebar ----------------
  const doublesPlaylists = ML.doublesPlaylists;
  // rekordbox folders start closed (the HYPERSPACE one alone holds ~100 lists); which ones you opened is remembered
  let openFolders = new Set();
  try { openFolders = new Set(JSON.parse(localStorage.getItem('crate-folders') || '[]')); } catch {}
  const saveFolders = () => { try { localStorage.setItem('crate-folders', JSON.stringify([...openFolders])); } catch {} };
  function renderNav() {
    const L = C.lib;
    const missing = L.tracks.filter((t) => !t.exists).length;
    const item = (kind, label, n, extra = '') => `<button class="cr-item" data-kind="${kind}" ${extra}><span>${label}</span>${n != null ? `<em>${n}</em>` : ''}</button>`;
    const tg = C.tagger || L.tagger;
    const tagLog = (tg?.log || []).filter((e) => !e.undone).slice(0, 4);
    let h = `<div class="cr-tagger${tg?.enabled ? ' on' : ''}">
        <div class="cr-tg-h"><b>AUTO-TAGGER</b><button class="chip mini" id="cr-tg-toggle" title="Songs you download get BPM + key, a clean name, and go into your Music folder">${tg?.enabled ? 'ON' : 'OFF'}</button></div>
        <div class="dim tiny">${tg?.enabled ? (tg.now ? `tagging ${esc(tg.now)}…` : `New songs in Downloads are renamed and moved to Music / ${esc((tg.dest || '').split(/[\\/]/).pop())}. Press ON to turn this off.`) : 'off: downloads stay where they land'}</div>
        ${tagLog.map((e) => `<div class="cr-tg-row" title="${esc(e.newName)}"><span>${esc(e.newName.replace(/\.[^.]+$/, ''))}</span><button class="cr-tg-undo" data-undo="${esc(e.id)}" title="Put it back in Downloads with its old name">↶</button></div>`).join('')}
      </div>`;
    h += '<div class="cr-sec">LIBRARY</div>' + item('new', '★ NEW MUSIC', newList().length) +
      item('all', '◎ ALL TRACKS', L.tracks.length) + item('added', '✦ RECENTLY ADDED') + item('newest', '☄ NEWEST RELEASES') + item('top', '▲ MOST PLAYED') +
      item('recent', '◷ PLAYED IN HYPERSPACE', (C.state.recent || []).length) + item('liked', '♥ LIKED', (C.state.loved || []).length) +
      (missing ? item('missing', '⚠ MISSING FILES', missing) : '');
    const kids = new Map(), byId = new Map();
    for (const p of L.playlists || []) { const k = p.parent || 'root'; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(p); byId.set(p.id, p); }
    // the folders holding the playlist you're on stay open so it's never hidden
    const shown = new Set();
    for (let p = C.view.kind === 'pl' ? byId.get(C.view.id) : null; p && p.parent; p = byId.get(p.parent)) shown.add(p.parent);
    const tree = (parent, depth) => (kids.get(parent) || []).map((p) => {
      if (p.kind !== 1) return item('pl', `${p.kind === 4 ? '⚙' : '≡'} ${esc(p.name)}`, p.tracks.length, `data-id="${esc(p.id)}" style="--d:${depth}"`);
      const open = openFolders.has(p.id) || shown.has(p.id);
      return `<button class="cr-folder${open ? ' open' : ''}" data-fid="${esc(p.id)}" style="--d:${depth}"><span>${open ? '▾' : '▸'} ${esc(p.name)}</span><em>${(kids.get(p.id) || []).length}</em></button>${open ? tree(p.id, depth + 1) : ''}`;
    }).join('');
    h += smartNavHtml(item);
    if (L.playlists?.length) h += `<div class="cr-sec">PLAYLISTS</div>${tree('root', 0)}`;
    if (L.history?.length) h += '<div class="cr-sec">REKORDBOX HISTORY</div>' + L.history.slice(0, 12).map((x) => item('hist', `◴ ${esc(x.name || x.date)}`, x.tracks.length, `data-id="${esc(x.id)}"`)).join('');
    h += `<div class="cr-sec">FOLDERS <button class="chip mini" id="cr-addfolder" title="Add a folder of music that isn't in rekordbox">+ ADD</button></div>` +
      (L.folders || []).map((f) => `<div class="cr-fold">${item('folder', `▸ ${esc(f.split(/[\\/]/).pop())}`, null, `data-id="${esc(f)}" title="${esc(f)}"`)}<button class="cr-unfold" data-dir="${esc(f)}" title="Remove this folder">✕</button></div>`).join('') +
      (!(L.folders || []).length ? '<div class="dim tiny cr-pad">your Music folder and rekordbox show up automatically · drag folders here to add more</div>' : '');
    $('#cr-nav').innerHTML = h;
    markNav();
  }
  function markNav() {
    $$('#cr-nav .cr-item').forEach((b) => b.classList.toggle('on', b.dataset.kind === C.view.kind && (b.dataset.id || null) === (C.view.id || null)));
  }
  $('#cr-nav').addEventListener('click', async (e) => {
    if (e.target.id === 'cr-addfolder') { C.lib.folders = await hs.call('libAddFolder'); return load(); }
    if (e.target.id === 'cr-tg-toggle') { C.tagger = await hs.call('taggerSet', { enabled: !(C.tagger || C.lib.tagger)?.enabled }); return renderNav(); }
    const ud = e.target.closest('[data-undo]');
    if (ud) { try { const r = await hs.call('taggerUndo', ud.dataset.undo); toast(`BACK IN DOWNLOADS · ${r.oldName}`); } catch (err) { toast(String(err.message || err).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''), true); } C.tagger = await hs.call('taggerGet'); return renderNav(); }
    const un = e.target.closest('.cr-unfold');
    if (un) { await hs.call('libRemoveFolder', un.dataset.dir); return load(); }
    const fo = e.target.closest('.cr-folder');
    if (fo) {
      const id = fo.dataset.fid, sc = $('#cr-nav').scrollTop;
      if (fo.classList.contains('open')) openFolders.delete(id); else openFolders.add(id);
      saveFolders(); renderNav(); $('#cr-nav').scrollTop = sc;
      return;
    }
    const b = e.target.closest('.cr-item');
    if (b) setView({ kind: b.dataset.kind, id: b.dataset.id || null });
  });

  // ---------------- SMART PLAYLISTS: rule-based lists that re-run every time you open them ----------------
  // saved in localStorage 'hs-crate-smart' as [{ id, name, root:{op,items}, sort:{k,dir}, limit }]; a rule is { f, o, v }
  const SF = {
    bpm: { l: 'BPM', ops: [['between', 'between', 'range'], ['gte', 'at least', 'num'], ['lte', 'at most', 'num'], ['near', 'within ±3 of', 'num']] },
    key: { l: 'KEY', ops: [['compat', 'compatible with (Camelot)', 'key'], ['same', 'same key as', 'key'], ['pm1', '±1 on the wheel of', 'key'], ['now', 'compatible with NOW PLAYING', 'none']] },
    energy: { l: 'ENERGY %', ops: [['gte', 'at least', 'num'], ['lte', 'at most', 'num'], ['between', 'between', 'range']] },
    genre: { l: 'GENRE / TAGS', ops: [['has', 'contains', 'text'], ['hasnot', 'does not contain', 'text']] },
    artist: { l: 'ARTIST', ops: [['has', 'contains', 'text'], ['hasnot', 'does not contain', 'text']] },
    title: { l: 'TITLE', ops: [['has', 'contains', 'text'], ['hasnot', 'does not contain', 'text']] },
    year: { l: 'RELEASE YEAR', ops: [['between', 'between', 'range'], ['gte', 'from', 'num'], ['lte', 'up to', 'num']] },
    added: { l: 'DATE ADDED', ops: [['within', 'in the last (days)', 'num'], ['older', 'more than (days) ago', 'num']] },
    rating: { l: 'RATING ★', ops: [['gte', 'at least', 'num'], ['lte', 'at most', 'num'], ['is', 'exactly', 'num']] },
    plays: { l: 'PLAYED', ops: [['never', 'never', 'none'], ['ever', 'at least once', 'none'], ['gte', 'at least (times)', 'num'], ['lte', 'at most (times)', 'num']] },
  };
  const SORTS = { added: 'DATE ADDED', bpm: 'BPM', key: 'KEY', rating: 'RATING', plays: 'PLAYED', title: 'TITLE', artist: 'ARTIST', energy: 'ENERGY', random: 'RANDOM' };
  const grp = (op, items) => ({ op, items });
  const rl = (f, o, v) => ({ f, o, v });
  // the lists, their rules and how they run are music-lib's (shared with the DJ browser); the editor below is the player's
  const smart = ML.smartLists(), saveSmart = ML.saveSmart, smartUsesNow = ML.smartUsesNow, smartBy = ML.smartBy;
  const nowTrack = () => C.cur || (C.sel && C.byId.get(C.sel)) || null; // what "NOW PLAYING" rules follow
  const smartRun = (sp) => ML.smartRun(sp, nowTrack());
  // sidebar section
  function smartNavHtml(item) {
    return `<div class="cr-sec">SMART PLAYLISTS <button class="chip mini" id="cr-sm-new" title="Build a playlist from rules; it re-fills itself">+ NEW</button></div>` +
      smart.map((s) => item('smart', esc(s.name), smartRun(s).length, `data-id="${esc(s.id)}"`)).join('');
  }
  function smartMenu(e, s) {
    window.hsMenu?.(e, [
      { label: '▶ Play', run: () => { const l = smartRun(s); if (l.length) playFrom(l, 0); else toast('NOTHING MATCHES YET', true); } },
      { label: 'Edit rules…', run: () => smartEdit(s.id) },
      { label: 'Rename…', run: () => smartEdit(s.id, true) },
      { label: 'Duplicate', run: () => { const c = JSON.parse(JSON.stringify(s)); c.id = `sm-${Date.now().toString(36)}`; c.name = `${s.name} COPY`; smart.splice(smart.indexOf(s) + 1, 0, c); saveSmart(); renderNav(); } },
      '-',
      { label: 'Delete', danger: true, run: () => {
        if (!confirm(`Delete the smart playlist "${s.name}"? (Your tracks are not touched.)`)) return;
        smart = smart.filter((x) => x !== s); saveSmart(); if (C.view.kind === 'smart' && C.view.id === s.id) C.view = { kind: 'all' }; renderNav(); setView(C.view); } },
    ], s.name);
  }
  $('#cr-nav').addEventListener('contextmenu', (e) => { const b = e.target.closest('.cr-item[data-kind="smart"]'); if (b) { const s = smartBy(b.dataset.id); if (s) smartMenu(e, s); } });
  $('#cr-nav').addEventListener('click', (e) => { if (e.target.id === 'cr-sm-new') smartEdit(null); });
  // the current track changed: lists that follow it re-run
  function smartOnTrack() {
    if (!smart.some((s) => smartUsesNow(s.root))) return;
    if (C.lib) { const sc = $('#cr-nav').scrollTop; renderNav(); $('#cr-nav').scrollTop = sc; }
    if (C.view.kind === 'smart' && smartUsesNow(smartBy(C.view.id)?.root || { items: [] })) setView(C.view, true);
  }
  // editor
  let sd = null; // { id, draft }
  const smartAt = (path) => path.reduce((n, i) => n.items[i], sd.draft.root);
  const pth = (s) => (s === '' || s == null ? [] : String(s).split(',').map(Number));
  function smartEdit(id, focusName = false) {
    const src = id ? smartBy(id) : null;
    const draft = src ? JSON.parse(JSON.stringify(src)) : { id: `sm-${Date.now().toString(36)}`, name: 'NEW SMART PLAYLIST', root: grp('and', [rl('bpm', 'between', [120, 130])]), sort: { k: 'added', dir: -1 }, limit: 0 };
    sd = { id: src ? src.id : null, draft };
    let m = $('#cr-smart');
    if (!m) { m = document.createElement('div'); m.id = 'cr-smart'; m.className = 'cr-smart-modal'; $('#view-crate').appendChild(m); wireSmart(m); }
    m.classList.remove('hidden');
    paintSmart();
    const nm = $('#sm-name'); if (nm && focusName) { nm.focus(); nm.select(); }
  }
  const optsHtml = (pairs, cur) => pairs.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const KEYS = Array.from({ length: 12 }, (_, i) => [`${i + 1}A`, `${i + 1}B`]).flat();
  function ruleHtml(r, p) {
    const F = SF[r.f] || SF.bpm, op = F.ops.find((o) => o[0] === r.o) || F.ops[0], kind = op[2];
    const a = Array.isArray(r.v) ? r.v : [r.v, null];
    let val = '';
    if (kind === 'range') val = `<input class="sm-v" data-role="v0" type="number" value="${a[0] ?? ''}" placeholder="from"><span class="dim">to</span><input class="sm-v" data-role="v1" type="number" value="${a[1] ?? ''}" placeholder="to">`;
    else if (kind === 'num') val = `<input class="sm-v" data-role="v0" type="number" value="${Array.isArray(r.v) ? '' : r.v ?? ''}">`;
    else if (kind === 'text') val = `<input class="sm-v wide" data-role="v0" type="text" value="${esc(r.v ?? '')}" placeholder="text">`;
    else if (kind === 'key') val = `<select class="sm-v" data-role="v0">${optsHtml(KEYS.map((k) => [k, k]), r.v || '8A')}</select>`;
    return `<div class="sm-r" data-p="${p}"><select data-role="f">${optsHtml(Object.entries(SF).map(([k, f]) => [k, f.l]), r.f)}</select>
      <select data-role="o">${optsHtml(F.ops.map((o) => [o[0], o[1]]), op[0])}</select>${val}<button class="sm-x" data-act="del" title="Remove this rule">✕</button></div>`;
  }
  function groupHtml(g, p, depth) {
    return `<div class="sm-g d${depth}" data-p="${p}"><div class="sm-gh">MATCH <select data-role="gop"><option value="and"${g.op === 'and' ? ' selected' : ''}>ALL (AND)</option><option value="or"${g.op === 'or' ? ' selected' : ''}>ANY (OR)</option></select> OF
      <button class="chip mini" data-act="addr">+ RULE</button>${depth < 2 ? '<button class="chip mini" data-act="addg">+ GROUP</button>' : ''}${depth ? '<button class="sm-x" data-act="del" title="Remove this group">✕</button>' : ''}</div>
      ${g.items.map((n, i) => { const q = p === '' ? String(i) : `${p},${i}`; return n.items ? groupHtml(n, q, depth + 1) : ruleHtml(n, q); }).join('') || '<div class="dim tiny cr-pad">no rules: matches every track</div>'}</div>`;
  }
  function paintSmart() {
    const d = sd.draft, m = $('#cr-smart');
    m.innerHTML = `<div class="cr-smart"><div class="cr-sm-head"><b>SMART PLAYLIST</b><input id="sm-name" type="text" maxlength="60" value="${esc(d.name)}"><span class="sm-count" id="sm-count"></span></div>
      <div class="sm-body">${groupHtml(d.root, '', 0)}</div>
      <div class="sm-foot"><label>SORT <select id="sm-sort">${optsHtml(Object.entries(SORTS), d.sort.k)}</select></label>
        <button class="chip mini" id="sm-dir" title="Flip the order">${d.sort.dir < 0 ? '▼ HIGH → LOW' : '▲ LOW → HIGH'}</button>
        <label>LIMIT <input id="sm-limit" type="number" min="0" value="${d.limit || ''}" placeholder="all" title="Keep only the first N, e.g. 50 for a top 50"></label>
        <span class="sm-sp"></span><button class="chip" id="sm-cancel">CANCEL</button><button class="chip on" id="sm-save">SAVE</button></div>
      <div class="dim tiny sm-note">NOW PLAYING rules use the selected track until something plays · ENERGY rules need the drop scan to have finished</div></div>`;
    smartCount();
  }
  function smartCount() {
    const n = smartRun(sd.draft).length, el = $('#sm-count');
    if (el) el.textContent = `${n} TRACK${n === 1 ? '' : 'S'} MATCH`;
  }
  function wireSmart(m) {
    m.addEventListener('mousedown', (e) => { if (e.target === m) m.classList.add('hidden'); });
    m.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || !sd) return;
      if (b.id === 'sm-cancel') return m.classList.add('hidden');
      if (b.id === 'sm-dir') { sd.draft.sort.dir *= -1; return paintSmart(); }
      if (b.id === 'sm-save') {
        const d = sd.draft; d.name = (d.name || '').trim() || 'SMART PLAYLIST';
        const i = smart.findIndex((s) => s.id === sd.id);
        if (i >= 0) smart[i] = d; else smart.push(d);
        saveSmart(); m.classList.add('hidden'); renderNav(); setView({ kind: 'smart', id: d.id }); return;
      }
      const act = b.dataset.act; if (!act) return;
      const p = pth(b.closest('[data-p]').dataset.p);
      if (act === 'addr') smartAt(p).items.push(rl('bpm', 'between', [120, 130]));
      else if (act === 'addg') smartAt(p).items.push(grp('and', [rl('genre', 'has', '')]));
      else if (act === 'del') smartAt(p.slice(0, -1)).items.splice(p[p.length - 1], 1);
      paintSmart();
    });
    m.addEventListener('input', (e) => {
      if (!sd) return; const t = e.target, role = t.dataset.role;
      if (t.id === 'sm-name') sd.draft.name = t.value;
      else if (t.id === 'sm-limit') sd.draft.limit = Math.max(0, parseInt(t.value, 10) || 0);
      else if (role === 'v0' || role === 'v1') {
        const r = smartAt(pth(t.closest('[data-p]').dataset.p)), kind = SF[r.f].ops.find((o) => o[0] === r.o)[2];
        if (kind === 'range') { const a = Array.isArray(r.v) ? r.v : [null, null]; a[role === 'v0' ? 0 : 1] = t.value === '' ? null : +t.value; r.v = a; }
        else r.v = kind === 'num' ? (t.value === '' ? null : +t.value) : t.value;
      } else return;
      smartCount();
    });
    m.addEventListener('change', (e) => {
      if (!sd) return; const t = e.target, role = t.dataset.role;
      if (t.id === 'sm-sort') { sd.draft.sort.k = t.value; return smartCount(); }
      if (role === 'gop') { smartAt(pth(t.closest('[data-p]').dataset.p)).op = t.value; return smartCount(); }
      if (role === 'v0' && t.tagName === 'SELECT') { smartAt(pth(t.closest('[data-p]').dataset.p)).v = t.value; return smartCount(); }
      if (role !== 'f' && role !== 'o') return;
      const r = smartAt(pth(t.closest('[data-p]').dataset.p));
      if (role === 'f') { r.f = t.value; r.o = SF[r.f].ops[0][0]; } else r.o = t.value;
      const kind = SF[r.f].ops.find((o) => o[0] === r.o)[2];
      r.v = kind === 'range' ? [null, null] : kind === 'key' ? '8A' : kind === 'text' ? '' : kind === 'none' ? null : r.f === 'added' ? 30 : r.f === 'rating' ? 3 : r.f === 'plays' ? 1 : r.f === 'energy' ? 60 : r.f === 'year' ? 2020 : 120;
      paintSmart();
    });
  }

  // ---------------- views ----------------
  // NEW MUSIC: everything that reached your library in the last 30 days, newest first (▶ plays it like a radio)
  const newList = ML.newList;
  const baseList = (v) => ML.baseList(v, nowTrack());
  const matches = ML.matches;
  function setView(v, keepScroll = false) {
    C.view = v;
    const b = baseList(v);
    let list = b.list;
    const q = C.query.toLowerCase().split(/\s+/).filter(Boolean);
    if (q.length) list = list.filter((t) => matches(t, q));
    if (C.sort) {
      const { key, dir } = C.sort;
      const val = (t) => (key === 'title' ? names(t).title.toLowerCase() : key === 'key' ? (camelot(t.key) || 'zz').padStart(3, '0')
        : key === 'plays' ? plays(t) : key === 'released' ? released(t) || '' : key === 'genre' ? (t.genre || t.sc?.genre || '').toLowerCase() : t[key] ?? '');
      list = [...list].sort((x, y) => { const a = val(x), c = val(y); return (a < c ? -1 : a > c ? 1 : 0) * dir; });
    }
    C.list = list;
    $('#cr-title').textContent = b.title.toUpperCase();
    $('#cr-kicker').textContent = b.kicker;
    const total = list.reduce((s, t) => s + (t.len || 0), 0);
    $('#cr-meta').textContent = `${list.length} tracks · ${fmtLong(total)}${q.length ? ' · filtered' : ''}`;
    $('#cr-cover').style.setProperty('--h', (hashHue(b.title) % 80) + 110);
    $$('#cr-thead [data-sort]').forEach((h) => { h.classList.toggle('asc', C.sort?.key === h.dataset.sort && C.sort.dir > 0); h.classList.toggle('desc', C.sort?.key === h.dataset.sort && C.sort.dir < 0); });
    if (!keepScroll) $('#cr-body').scrollTop = 0;
    markNav();
    renderRows(true);
  }

  // ---------------- virtual track table ----------------
  let lastRange = '';
  function renderRows(force = false) {
    const body = $('#cr-body');
    const first = Math.max(0, Math.floor(body.scrollTop / rowH) - 8);
    const last = Math.min(C.list.length, Math.ceil((body.scrollTop + body.clientHeight) / rowH) + 8);
    const key = `${first}:${last}:${C.list.length}:${C.cur?.id}:${C.sel}:${C.keyFmt}:${C.clean}:${C.mode}`;
    if (!force && key === lastRange) return;
    lastRange = key;
    const rows = $('#cr-rows');
    rows.style.height = `${C.list.length * rowH}px`;
    let h = '';
    for (let i = first; i < last; i++) {
      const t = C.list[i], n = names(t), cam = camelot(t.key);
      const playing = C.cur?.id === t.id;
      const rel = released(t);
      h += `<div class="cr-row cr-tr${playing ? ' playing' : ''}${C.sel === t.id ? ' sel' : ''}${t.exists ? '' : ' gone'}" data-i="${i}" draggable="${C.mode === 'dj'}" style="top:${i * rowH}px;--tc:${COLORS[t.color] || 'transparent'}">
        <div class="c-n">${playing ? '<span class="eq"><i></i><i></i><i></i></span>' : i + 1}</div>
        <div class="c-t">${art(t)}<div><b>${esc(n.title)}</b><span>${t.sc ? '<em class="scb" title="found on SoundCloud">☁</em>' : ''}${esc(n.artist || t.album || '')}</span></div>${C.mode === 'dj' ? '<span class="ld"><button data-ld="A" title="Load on deck A">A</button><button data-ld="B" title="Load on deck B">B</button><button data-ld="C" class="ld-c" title="Load on deck C">C</button><button data-ld="D" class="ld-d" title="Load on deck D">D</button></span>' : ''}</div>
        <div class="c-b">${t.bpm ? t.bpm.toFixed(t.bpm % 1 ? 1 : 0) : '—'}</div>
        <div class="c-k">${t.key || cam ? `<span class="kb" style="--kh:${keyHue(cam)}">${esc(keyLabel(t))}</span>` : '—'}</div>
        <div class="c-l">${t.len ? fmtLen(t.len) : '—'}</div>
        <div class="c-g">${esc(t.genre || t.sc?.genre || '')}</div>
        <div class="c-r">${t.rating ? '★'.repeat(Math.min(5, t.rating)) : t.stars ? `<span class="prep-star" title="set prep stars (HYPERSPACE)" style="opacity:.7">${'☆'.repeat(Math.min(5, t.stars))}</span>` : ''}</div>
        <div class="c-p">${plays(t) || ''}</div>
        <div class="c-a">${rel ? esc(String(rel).slice(0, 10)) : ''}</div>
      </div>`;
    }
    rows.innerHTML = h || (C.lib && !C.lib.tracks.length ? emptyHtml() : `<div class="cr-empty">${C.lib ? (C.query ? 'nothing matches that search' : C.view.kind === 'all' ? 'no tracks here yet' : 'nothing in this list yet: pick ◎ ALL TRACKS on the left') : 'loading…'}</div>`);
  }
  $('#cr-body').addEventListener('scroll', () => renderRows());
  new ResizeObserver(() => renderRows(true)).observe($('#cr-body'));
  $('#cr-rows').addEventListener('click', (e) => {
    const r = e.target.closest('.cr-tr');
    if (!r) return;
    const t = C.list[+r.dataset.i];
    const ld = e.target.closest('[data-ld]');
    if (ld) return window.CrateDJ?.load(ld.dataset.ld, t);
    C.sel = t.id;
    // re-highlight in place: rebuilding the rows here would swap the element out from under a double-click
    $$('#cr-rows .cr-tr.sel').forEach((x) => x.classList.remove('sel'));
    r.classList.add('sel');
    renderSide();
  });
  $('#cr-rows').addEventListener('dblclick', (e) => {
    const r = e.target.closest('.cr-tr');
    if (!r || e.target.closest('[data-ld]')) return;
    if (C.mode === 'dj') return window.CrateDJ?.loadFree(C.list[+r.dataset.i]);
    playFrom(C.list, +r.dataset.i);
  });
  $('#cr-rows').addEventListener('contextmenu', (e) => {
    const r = e.target.closest('.cr-tr');
    if (!r) return;
    e.preventDefault();
    const t = C.list[+r.dataset.i];
    C.queue.splice(C.qi + 1, 0, t.id);
    renderQueue();
    toast(`UP NEXT · ${names(t).title.toUpperCase()}`);
  });
  $('#cr-rows').addEventListener('dragstart', (e) => {
    const r = e.target.closest('.cr-tr');
    if (r) e.dataTransfer.setData('text/hs-track', C.list[+r.dataset.i].id);
  });
  $$('#cr-thead [data-sort]').forEach((h) => h.addEventListener('click', () => {
    const k = h.dataset.sort;
    if (C.sort?.key === k) C.sort = C.sort.dir > 0 ? { key: k, dir: -1 } : null;
    else C.sort = { key: k, dir: ['bpm', 'rating', 'plays', 'len', 'added', 'released'].includes(k) ? -1 : 1 };
    setView(C.view);
  }));
  let qTimer;
  $('#cr-search').addEventListener('input', (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { C.query = e.target.value.trim(); setView(C.view); }, 120); });
  // key format + clean titles are the library's display prefs: music-lib saves them and fires 'prefs' (Settings > CRATE's
  // DISPLAY card, from the music-lib module, changes them the same way)
  $('#cr-keyfmt').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) ML.setPrefs({ keyFmt: b.dataset.v }); });
  $('#cr-clean').addEventListener('click', () => ML.setPrefs({ clean: !C.clean }));
  ML.on('prefs', () => { syncTools(); renderRows(true); renderPlayer(); renderSide(); });
  $('#cr-refresh').addEventListener('click', () => load(true));
  $('#cr-settings').addEventListener('click', () => HS.actions.openSettings?.('crate'));
  // the big play button follows the real state: pause while playing, resume (same spot) while paused, start the list only when nothing is loaded
  $('#cr-playall').addEventListener('click', () => {
    if (C.cur && !(au().paused && !C.list.some((x) => x.id === C.cur.id) && !C.queue.includes(C.cur.id))) { toggle(); return; }
    if (C.list.length) playFrom(C.list, 0);
  });
  $('#cr-shuffleall').addEventListener('click', () => { if (!C.list.length) return; C.shuffle = true; savePrefs(); playFrom(C.list, (Math.random() * C.list.length) | 0); });
  function syncTools() {
    $$('#cr-keyfmt button').forEach((b) => b.classList.toggle('on', b.dataset.v === C.keyFmt));
    $('#cr-clean').classList.toggle('on', C.clean);
    $('#cr-shuf').classList.toggle('on', C.shuffle);
    $('#cr-rep').classList.toggle('on', C.repeat !== 'off');
    $('#cr-rep').textContent = C.repeat === 'one' ? '↻¹' : '↻';
    $('#cr-xfade').textContent = C.xf.T > 0 ? `XFADE ${C.xf.T}s` : 'NO XFADE';
    $$('#cr-modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === C.mode));
  }

  // ---------------- PLAYER / DJ sub-tabs ----------------
  // DJ PERFORMANCE is its own module (crate-dj.js, window.CrateDJ, loads after this file): without it the player
  // never goes into DJ mode and hides its DJ buttons (checked when used, and once the page has loaded)
  const hasDJ = () => !!window.CrateDJ;
  function setMode(m) {
    if (m === 'dj' && !hasDJ()) m = 'player';
    C.mode = m;
    $('.crate').classList.toggle('dj-mode', m === 'dj');
    $('#cr-dj').classList.toggle('hidden', m !== 'dj');
    syncTools();
    renderRows(true);
    if (m === 'dj') { cancelMix(true); window.CrateDJ?.show(); }
    try { localStorage.setItem('crateMode', m); } catch {}
    ML.emit('mode', m); // also the old hs-crate-mode window event
  }
  $('#cr-modes').addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });

  // ---------------- playback (the player uses deck A and B in turn) ----------------
  function playFrom(list, i) {
    const playable = list.filter((t) => t.exists);
    const start = list[i];
    let ids = playable.map((t) => t.id);
    if (C.shuffle) { ids = ids.filter((id) => id !== start.id).sort(() => Math.random() - 0.5); ids.unshift(start.id); }
    C.queue = ids;
    C.qi = Math.max(0, ids.indexOf(start.id));
    playId(C.queue[C.qi]);
  }
  async function playId(id, { deck = null, at = 0 } = {}) {
    const t = C.byId.get(id);
    if (!t) return;
    if (!t.exists) { toast(`MISSING FILE · ${names(t).title}`, true); return next(); }
    cancelMix(true);
    const d = deck || C.deck;
    const other = E.other(d);
    if (!deck) { other.el.pause(); E.resetDeck(other); }
    C.deck = d;
    C.cur = t;
    E.resetDeck(d);
    E.setFader(d, 1);
    E.setXf(d === E.A ? 0 : 1);
    await E.load(d, t, trackUrl(t));
    if (at) d.el.currentTime = at;
    E.resume();
    try { await d.el.play(); } catch (e) { toast(`CAN'T PLAY THIS FILE (${e.name})`, true); }
    afterStart(t);
  }
  function afterStart(t) {
    renderPlayer(); renderRows(true); renderQueue(); renderMix(); renderSide(); smartOnTrack();
    loadWave(C.deck, t);
    ML.played(t.id).catch(() => {});
    mediaSession(t);
    ML.emit('now-playing', t); // also the old hs-crate-play event: the CLAUDE tab's track cards highlight what is playing
  }
  function next(auto = false) {
    if (!C.queue.length) return;
    if (auto && C.repeat === 'one') { au().currentTime = 0; au().play(); return; }
    if (C.qi + 1 >= C.queue.length) { if (C.repeat === 'all') C.qi = -1; else { au().pause(); renderPlayer(); return; } }
    C.qi++;
    playId(C.queue[C.qi]);
  }
  function prev() {
    if (au().currentTime > 3 || C.qi <= 0) { au().currentTime = 0; return; }
    C.qi--;
    playId(C.queue[C.qi]);
  }
  function toggle() {
    if (!C.cur) { if (C.list.length) playFrom(C.list, 0); return; }
    E.resume();
    if (au().paused) { au().play(); if (C.mix?.phase === 'running') E.other(C.deck).el.play(); } else { au().pause(); if (C.mix?.phase === 'running') E.other(C.deck).el.pause(); }
  }
  for (const d of E.decks) {
    d.el.addEventListener('ended', () => { if (C.mode === 'player' && d === C.deck && !C.mix) next(true); });
    d.el.addEventListener('play', () => { if (d === C.deck) renderPlayer(); });
    d.el.addEventListener('pause', () => { if (d === C.deck) renderPlayer(); });
    d.el.addEventListener('ended', () => { if (d === C.deck) renderPlayer(); });
    d.el.addEventListener('loadedmetadata', () => { if (d === C.deck && C.cur && !C.cur.len) C.cur.len = Math.round(d.el.duration); if (d === C.deck) renderPlayer(); });
    d.el.addEventListener('error', () => { if (d === C.deck && C.cur && d.el.src) toast(`CAN'T PLAY ${names(C.cur).title.toUpperCase()} · FORMAT NOT SUPPORTED`, true); });
  }
  $('#cr-play').addEventListener('click', toggle);
  $('#cr-next').addEventListener('click', () => next());
  $('#cr-prev').addEventListener('click', prev);
  $('#cr-shuf').addEventListener('click', () => {
    C.shuffle = !C.shuffle; savePrefs(); syncTools();
    if (C.cur && C.queue.length) {
      const rest = C.queue.slice(C.qi + 1);
      if (C.shuffle) rest.sort(() => Math.random() - 0.5);
      C.queue = [...C.queue.slice(0, C.qi + 1), ...rest];
      renderQueue();
    }
  });
  $('#cr-rep').addEventListener('click', () => { C.repeat = { off: 'all', all: 'one', one: 'off' }[C.repeat]; savePrefs(); syncTools(); });
  $('#cr-vol').value = Math.round(C.vol * 100);
  E.setMaster(C.vol);
  $('#cr-vol').addEventListener('input', (e) => { C.vol = e.target.value / 100; E.setMaster(C.vol); savePrefs(); });
  $('#cr-love').addEventListener('click', () => {
    if (!C.cur) return;
    const loved = new Set(C.state.loved || []);
    loved.has(C.cur.id) ? loved.delete(C.cur.id) : loved.add(C.cur.id);
    C.state.loved = [...loved];
    HS.saveConfig({ crate: { loved: C.state.loved } });
    renderPlayer(); renderNav();
  });
  // the SIDE DOCK's CRATE module: what's playing (sent when it changes), and its buttons
  let dockLast = '';
  setInterval(() => {
    if (HS.solo) return;
    const t = C.cur, n = t ? names(t) : null;
    const s = t ? { id: t.id, title: n.title, artist: n.artist, bpm: t.bpm, key: keyLabel(t), playing: !au().paused, pos: Math.round(au().currentTime || 0), len: Math.round(au().duration || t.len || 0), art: !!t.art } : null;
    const k = JSON.stringify(s);
    if (k !== dockLast) { dockLast = k; hs.call('dockData', 'crate', s).catch(() => {}); }
  }, 1000);
  // the dock's and the phone's buttons
  hs.on('dock-cmd', (c) => {
    if (HS.solo || c.key !== 'crate') return;
    if (c.action === 'toggle') toggle(); else if (c.action === 'next') next(); else if (c.action === 'prev') prev();
    else if (c.action === 'seek' && C.cur && isFinite(c.arg)) au().currentTime = Math.max(0, +c.arg);
    else if (c.action === 'play' && c.arg?.id) {
      const list = (c.arg.ids || [c.arg.id]).map((id) => C.byId.get(id)).filter(Boolean);
      const i = list.findIndex((t) => t.id === c.arg.id);
      if (i >= 0) { E.resume(); playFrom(list, i); }
    }
  });
  HS.actions.crateToggle = toggle;
  HS.actions.crateNext = () => next();

  // ---------------- transitions: beatmatched blends, counted in bars ----------------
  // The next track starts on the other deck at its first downbeat, time-stretched (key lock) to this track's tempo
  // (half/double-time folded, at most +-8%), and it is released exactly on OUR next downbeat. Both beat grids come from
  // rekordbox, or from listening (E.detectGrid) for files it never analysed. While the two play together a small
  // phase-lock loop nudges the incoming deck's speed so the kicks stay on top of each other. The crossfader moves over
  // 1-32 BARS (not seconds), the bass swaps over one bar in the middle, the outgoing deck is filtered thin at the
  // end, then the borrowed tempo eases back to the track's own.
  const BAR_STEPS = [1, 2, 4, 8, 16, 32];
  const MAX_STRETCH = 0.08;
  const LEAD = 14; // seconds of warning to load, listen to and line up the next track
  const dbCache = new WeakMap();
  const downbeatsOf = (d) => { const g = E.gridOf(d); if (!g) return []; let r = dbCache.get(g); if (!r) dbCache.set(g, r = g.filter((b) => b[1] === 1).map((b) => b[0] / 1000)); return r; };
  const nearestBars = (x) => BAR_STEPS.reduce((a, c) => (Math.abs(Math.log(c / Math.max(0.5, x))) < Math.abs(Math.log(a / Math.max(0.5, x))) ? c : a), 1);
  function musicEnd(t, d) {
    const f = C.feats[t.id];
    const dur = d.el.duration || t.len || 0;
    return C.xf.skipTail && f?.endMs > 0 ? Math.min(dur, f.endMs / 1000 + 1) : dur;
  }
  // where the blend starts on the outgoing track: { at (track s), T (real s), bars, span (track s) }
  function mixPoint(t, d) {
    const end = musicEnd(t, d), rate = d.el.playbackRate || 1, bpm = E.bpmNative(d);
    const dbs = C.xf.beatStart ? downbeatsOf(d) : [];
    if (!dbs.length || !bpm) { const T = Math.min(C.xf.T, Math.max(0, end - 1)); return { at: end - T, T, bars: 0, span: T }; }
    const barS = 240 / bpm; // one bar, in track seconds
    for (let bars = nearestBars(C.xf.T / (barS / rate)); bars >= 1; bars = bars > 1 ? bars / 2 : 0) {
      let at = -1;
      for (let i = dbs.length - 1; i >= 0; i--) if (dbs[i] + bars * barS <= end + 0.3) { at = dbs[i]; break; }
      if (at >= 0) return { at, T: bars * barS / rate, bars, span: bars * barS };
    }
    const T = Math.min(C.xf.T, Math.max(0, end - 1));
    return { at: end - T, T, bars: 0, span: T };
  }
  // seconds into the bar (real time) for a deck, with the real length of one of its beats
  const barSec = (d) => { const p = E.phase(d); return p ? { s: ((p.inBar - 1) + p.frac) * p.len / (d.el.playbackRate || 1), beat: p.len / (d.el.playbackRate || 1) } : null; };
  const wrapTo = (v, P) => { v %= P; if (v > P / 2) v -= P; else if (v < -P / 2) v += P; return v; };
  let glideId = 0;
  async function startMix() {
    const outD = C.deck, inD = E.other(outD);
    const nt = C.byId.get(C.queue[C.qi + 1]);
    if (!nt?.exists) return;
    const outT = C.cur;
    const mix = C.mix = { outD, inD, track: nt, phase: 'loading', status: 'PREPARING MIX…', T: Math.max(1, mixPoint(outT, outD).T), bars: 0, synced: false, err: 0, fix: 0, fold: 1, base: 1 };
    glideId++; // a tempo glide left over from the last blend must not fight this one
    E.resetDeck(inD);
    E.setFader(inD, 1);
    await E.load(inD, nt, trackUrl(nt));
    if (C.mix !== mix) return;
    inD.wave = await fetchWave(nt).catch(() => null);
    if (C.mix !== mix) return;
    let synced = false;
    if (C.xf.beatStart) {
      const [gi0, go0] = await Promise.all([E.ensureGrid(inD, 'start', trackUrl(nt)), E.ensureGrid(outD, 'end', trackUrl(outT))]);
      synced = !!(gi0?.length && go0?.length);
    }
    if (C.mix !== mix) return;
    // tempo: the incoming deck takes ours (folded to within +-8%)
    let fold = 1, base = 1;
    const bOut = E.bpmNow(outD), bIn = E.bpmNative(inD);
    if (synced && bOut && bIn) {
      let r = bOut / bIn;
      while (r > 1.41) { r /= 2; fold *= 2; }
      while (r < 0.71) { r *= 2; fold /= 2; }
      if (Math.abs(r - 1) <= MAX_STRETCH && C.xf.matchTempo) base = r;
      else synced = false; // too far apart to stretch: a time blend instead
    } else synced = false;
    const nowOut = outD.el.currentTime, end = musicEnd(outT, outD);
    let at = nowOut + 0.1, bars = 0, T = Math.max(1, Math.min(C.xf.T, end - nowOut - 0.5));
    if (synced) {
      const mp = mixPoint(outT, outD), dbs = downbeatsOf(outD), barS = 240 / E.bpmNative(outD);
      let start = mp.at;
      if (start < nowOut + 0.35) start = dbs.find((x) => x >= nowOut + 0.35) ?? -1; // loading took long: the next bar line
      bars = mp.bars || 1;
      while (bars > 1 && start + bars * barS > end + 0.3) bars /= 2;
      if (start < 0 || start + barS > end + 0.5) synced = false;
      else { at = start; T = bars * barS / (outD.el.playbackRate || 1); }
    }
    if (!synced) { // no beat grid, or tempos too far apart: blend by time, still matching the tempo when it is close
      bars = 0; fold = 1; base = 1;
      if (C.xf.matchTempo && bOut && bIn) { let r = bOut / bIn; if (r > 1.5) r /= 2; else if (r < 0.67) r *= 2; if (Math.abs(r - 1) <= 0.1) base = r; }
    }
    E.setPitch(inD, (base - 1) * 100);
    const gi = E.gridOf(inD);
    const inStart = ((gi || []).find((b) => b[1] === 1)?.[0] ?? 0) / 1000;
    inD.el.currentTime = inStart;
    if (C.xf.bassSwap && T >= 3) E.setKill(inD, 'low', true);
    Object.assign(mix, { phase: 'armed', synced, fold, at, T, bars, base, status: synced ? `SYNCED ${bOut.toFixed(0)} BPM` : 'TIME BLEND' });
    E.resume();
    // now it waits: stepMix releases the new track on the downbeat
  }
  function releaseMix(m) {
    m.phase = 'running';
    m.t0 = performance.now();
    m.started = true;
    m.inD.el.play().catch(() => {});
    toast(m.synced ? `MIXING → ${names(m.track).title.toUpperCase()} · SYNCED ${E.bpmNow(m.outD).toFixed(0)} BPM · ${m.bars} BAR${m.bars === 1 ? '' : 'S'}` : `MIXING → ${names(m.track).title.toUpperCase()} · ${Math.round(m.T)} s BLEND`);
  }
  function stepMix() {
    const m = C.mix;
    if (!m) return;
    if (m.phase === 'armed') {
      if (m.outD.el.paused && !m.outD.el.ended) return;
      const wait = m.synced ? m.at - m.outD.el.currentTime : 0;
      if (wait <= 0.045) releaseMix(m); // ~45 ms: the audio element's start-up delay
      return;
    }
    if (m.phase !== 'running') return;
    const { outD, inD } = m, fromA = outD === E.A;
    let p;
    if (m.synced) {
      const outRate = outD.el.playbackRate || 1;
      // phase-lock: keep the incoming deck's bar position on top of the outgoing one's
      const a = barSec(outD), b = barSec(inD);
      m.base = outRate * (E.bpmNative(outD) / E.bpmNative(inD)) / m.fold;
      if (a && b && !inD.el.paused) {
        const P = m.fold === 1 ? a.beat * 4 : Math.max(a.beat, b.beat);
        const err = wrapTo(b.s - a.s, P);
        m.err = err;
        if (Math.abs(err) > 0.09 && m.fix < 4 && performance.now() - m.t0 > 120) { // late out of the gate: jump the difference
          inD.el.currentTime = Math.max(0, inD.el.currentTime - err * (inD.el.playbackRate || 1)); m.fix++;
        } else {
          const nudge = Math.abs(err) < 0.004 ? 0 : Math.max(-0.035, Math.min(0.035, -err * 0.6));
          const want = m.base * (1 + nudge);
          if (Math.abs(inD.el.playbackRate - want) > 0.0002) inD.el.playbackRate = want;
        }
      }
      p = (outD.el.currentTime - m.at) / (m.bars * 240 / E.bpmNative(outD));
    } else p = (performance.now() - m.t0) / 1000 / Math.max(0.1, m.T);
    p = Math.max(0, Math.min(1, p));
    const e = p * p * (3 - 2 * p); // eased; the mixer's gains are still equal-power
    E.setXf(fromA ? e : 1 - e);
    if (C.xf.bassSwap && m.T >= 3) { // the kicks trade places over one bar around the middle
      const half = m.bars ? 0.5 / m.bars : 0.1, q = Math.max(0, Math.min(1, (p - (0.5 - half)) / (2 * half)));
      if (q <= 0) E.setKill(inD, 'low', true);
      else if (q >= 1) { if (!m.swapped) { m.swapped = true; E.setKill(inD, 'low', false); E.setEq(inD, 'low', 0); E.setKill(outD, 'low', true); } }
      else { E.setKill(inD, 'low', false); E.setKill(outD, 'low', false); E.setEq(inD, 'low', -26 * Math.pow(1 - q, 1.5)); E.setEq(outD, 'low', -26 * Math.pow(q, 1.5)); }
    }
    if (m.synced && p > 0.75) E.setFilter(outD, Math.min(0.55, (p - 0.75) * 2.2)); // the outgoing track thins out last
    if (p >= 1 || outD.el.ended) finishMix();
  }
  function finishMix() {
    const m = C.mix;
    C.mix = null;
    m.outD.el.pause();
    E.resetDeck(m.outD);
    C.deck = m.inD;
    C.cur = m.track;
    C.qi++;
    // ease the borrowed tempo back to the track's own (smoothstep over ~16 s)
    const d = m.inD, from = d.pitch, id = ++glideId;
    d.el.playbackRate = 1 + from / 100;
    if (Math.abs(from) > 0.05) { const t0 = performance.now(); const glide = () => { if (C.deck !== d || id !== glideId) return; const k = Math.min(1, (performance.now() - t0) / 16000); E.setPitch(d, from * (1 - k * k * (3 - 2 * k))); if (k < 1) setTimeout(glide, 150); }; setTimeout(glide, 1500); }
    afterStart(C.cur);
  }
  function cancelMix(keepCurrent) {
    const m = C.mix;
    if (!m) return;
    C.mix = null;
    m.inD.el.pause();
    E.resetDeck(m.inD);
    E.setKill(m.outD, 'low', false); E.setEq(m.outD, 'low', 0); E.setFilter(m.outD, 0);
    if (keepCurrent) E.setXf(m.outD === E.A ? 0 : 1);
  }
  let preloadFor = null;
  function checkMix() {
    if (C.mode !== 'player' || !C.cur || C.mix || au().paused || C.xf.T <= 0 || C.repeat === 'one') return;
    if (C.qi + 1 >= C.queue.length) return;
    const { at, bars } = mixPoint(C.cur, C.deck);
    if (!isFinite(at) || at <= 1) return;
    const go = at - (bars ? LEAD * (au().playbackRate || 1) : 0);
    if (au().currentTime >= go && preloadFor !== C.cur.id + at) { preloadFor = C.cur.id + at; startMix(); }
  }

  // output device: preview on headphones while the room hears something else
  async function loadOutputs() {
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
      $('#cr-out').innerHTML = '<option value="">default output</option>' + devs.map((d) => `<option value="${esc(d.deviceId)}">${esc(d.label || 'output')}</option>`).join('');
      if (C.out && devs.some((d) => d.deviceId === C.out)) { $('#cr-out').value = C.out; E.setSink(C.out).catch(() => {}); }
    } catch {}
  }
  $('#cr-out').addEventListener('change', async (e) => {
    try { await E.setSink(e.target.value); C.out = e.target.value; savePrefs(); toast('PLAYING THROUGH ' + e.target.selectedOptions[0].textContent.toUpperCase()); }
    catch (er) { toast(`COULDN'T SWITCH OUTPUT: ${er.message}`, true); }
  });

  function mediaSession(t) {
    if (!('mediaSession' in navigator)) return;
    const n = names(t);
    navigator.mediaSession.metadata = new MediaMetadata({ title: n.title, artist: n.artist || '', album: t.album || 'HYPERSPACE CRATE', artwork: t.art ? [{ src: artUrl(t) }] : [] });
    navigator.mediaSession.setActionHandler('play', () => au().play());
    navigator.mediaSession.setActionHandler('pause', () => au().pause());
    navigator.mediaSession.setActionHandler('nexttrack', () => next());
    navigator.mediaSession.setActionHandler('previoustrack', prev);
    navigator.mediaSession.setActionHandler('seekto', (d) => { au().currentTime = d.seekTime; });
  }

  // ---------------- now playing ----------------
  function renderPlayer() {
    const t = C.cur;
    $('#cr-play').textContent = au().paused ? '▶' : '❚❚';
    $('#cr-play').classList.toggle('on', !au().paused);
    const bp = $('#cr-playall'), pl = !!C.cur && !au().paused;
    bp.textContent = pl ? '❚❚' : '▶'; bp.classList.toggle('on', pl);
    bp.title = pl ? 'Pause' : (C.cur && au().currentTime > 0 ? 'Resume' : 'Play this list');
    if (!t) return;
    const n = names(t), cam = camelot(t.key);
    $('#cr-npart').innerHTML = art(t, 'cr-npimg');
    $('#cr-nptitle').textContent = n.title;
    $('#cr-npartist').textContent = n.artist || t.album || '';
    $('#cr-badges').innerHTML = [t.bpm ? `<span class="bdg">${t.bpm.toFixed(t.bpm % 1 ? 1 : 0)} BPM</span>` : '', t.key ? `<span class="bdg kb" style="--kh:${keyHue(cam)}">${esc(keyLabel(t))}${C.keyFmt === 'camelot' && cam ? ` · ${esc(t.key)}` : ''}</span>` : '',
      (t.genre || t.sc?.genre) ? `<span class="bdg dim">${esc(t.genre || t.sc.genre)}</span>` : '', released(t) ? `<span class="bdg dim">${esc(String(released(t)).slice(0, 4))}</span>` : ''].join('');
    $('#cr-love').textContent = (C.state.loved || []).includes(t.id) ? '♥' : '♡';
    $('#cr-love').classList.toggle('on', (C.state.loved || []).includes(t.id));
    const hot = (t.cues || []).filter((c) => c[1] > 0).sort((a, b) => a[1] - b[1]);
    $('#cr-cues').innerHTML = hot.length ? hot.map((c) => `<button class="cue" data-ms="${c[0]}" style="--cc:${CUE_COLORS[(c[2] || c[1]) % 8]}" title="${esc(c[3] || '')} · ${fmtLen(c[0] / 1000)}">${String.fromCharCode(64 + c[1])}</button>`).join('') : '<span class="dim tiny">no hot cues</span>';
    $('#cr-tlen').textContent = fmtLen(au().duration || t.len);
    HS.data.crate = { ...(HS.data.crate || {}), playing: !au().paused, title: n.title, artist: n.artist, bpm: t.bpm, key: keyLabel(t) };
  }
  $('#cr-cues').addEventListener('click', (e) => { const b = e.target.closest('.cue'); if (b) { au().currentTime = +b.dataset.ms / 1000; if (au().paused) au().play(); } });

  // ---------------- waveforms ----------------
  const fetchWave = (t, cols = 1600) => ML.wave(t, cols); // rekordbox's waveform, or a decoded one (music-lib)
  async function loadWave(d, t) {
    const w = await fetchWave(t).catch(() => null);
    if (d.track?.id === t.id) { d.wave = w; drawWave(); }
    if (d === C.deck && C.xf.T > 0 && C.xf.beatStart && !w?.beats?.length && d.track?.id === t.id) E.ensureGrid(d, 'end', trackUrl(t)).then(() => { if (d.track?.id === t.id) drawWave(); }); // files rekordbox never analysed: listen for the beat grid now, so the mix is ready
  }
  const wc = $('#cr-wave');
  let hoverX = null;
  function drawWave() {
    const box = wc.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (wc.width !== Math.round(box.width * dpr) || wc.height !== Math.round(box.height * dpr)) { wc.width = Math.round(box.width * dpr); wc.height = Math.round(box.height * dpr); }
    const ctx = wc.getContext('2d'), W = wc.width, H = wc.height, mid = H * 0.62;
    ctx.clearRect(0, 0, W, H);
    const t = C.cur, el = au(), dur = el.duration || t?.len || 0;
    const pos = dur ? el.currentTime / dur : 0;
    const w = C.deck.wave;
    if (w?.bytes) {
      const bars = Math.floor(W / (3 * dpr));
      for (let b = 0; b < bars; b++) {
        const c = Math.floor((b / bars) * w.cols) * 4;
        const r = w.bytes[c], g = w.bytes[c + 1], bl = w.bytes[c + 2], h = w.bytes[c + 3] / 255;
        const played = b / bars < pos;
        const x = b * 3 * dpr, hh = Math.max(1, h * mid * 0.96);
        ctx.fillStyle = played ? `rgb(${r},${g},${bl})` : `rgba(${r},${g},${bl},0.38)`;
        ctx.fillRect(x, mid - hh, 2 * dpr, hh);
        ctx.fillStyle = played ? `rgba(${r},${g},${bl},0.45)` : `rgba(${r},${g},${bl},0.15)`;
        ctx.fillRect(x, mid + 1 * dpr, 2 * dpr, hh * 0.42);
      }
      if (w.beats?.length && dur) { // phrase lines every 16 bars
        ctx.fillStyle = 'rgba(234,255,240,0.18)';
        let bar = 0;
        for (const [ms, beat] of w.beats) if (beat === 1 && bar++ % 16 === 0) ctx.fillRect((ms / 1000 / dur) * W, 0, 1, H);
      }
      const f = t && C.feats[t.id]; // the drop, marked
      if (f?.d1ms > 0 && dur) { ctx.fillStyle = 'rgba(255,196,0,0.85)'; const x = (f.d1ms / 1000 / dur) * W; ctx.fillRect(x, H - 4 * dpr, 2 * dpr, 4 * dpr); ctx.font = `${8 * dpr}px "Share Tech Mono", monospace`; ctx.fillText('DROP', x + 3 * dpr, H - 1 * dpr); }
      if (C.xf.T > 0 && t && C.mode === 'player' && C.qi + 1 < C.queue.length && dur) { // where the crossfade starts
        const { at } = mixPoint(t, C.deck);
        ctx.fillStyle = 'rgba(29,233,182,0.18)';
        ctx.fillRect((at / dur) * W, 0, W - (at / dur) * W, H);
      }
    } else {
      ctx.fillStyle = 'rgba(0,255,110,0.15)'; ctx.fillRect(0, mid - 1, W, 2);
      ctx.fillStyle = 'rgba(0,255,110,0.8)'; ctx.fillRect(0, mid - 1, W * pos, 2);
    }
    if (t?.cues && dur) for (const [ms, kind, col] of t.cues) {
      const x = (ms / 1000 / dur) * W;
      if (kind > 0) {
        ctx.fillStyle = CUE_COLORS[(col || kind) % 8];
        ctx.fillRect(x, 0, 1.5 * dpr, H);
        ctx.fillRect(x, 0, 11 * dpr, 11 * dpr);
        ctx.fillStyle = '#001a08'; ctx.font = `bold ${9 * dpr}px "Share Tech Mono", monospace`; ctx.textBaseline = 'top';
        ctx.fillText(String.fromCharCode(64 + kind), x + 2.5 * dpr, 1 * dpr);
      } else {
        ctx.fillStyle = '#ff3b3b';
        ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x - 4 * dpr, H - 6 * dpr); ctx.lineTo(x + 4 * dpr, H - 6 * dpr); ctx.fill();
      }
    }
    ctx.fillStyle = '#eafff0';
    ctx.fillRect(W * pos - dpr, 0, 2 * dpr, H);
    if (hoverX != null && dur) {
      ctx.fillStyle = 'rgba(234,255,240,0.35)'; ctx.fillRect(hoverX * dpr, 0, dpr, H);
      ctx.font = `${10 * dpr}px "Share Tech Mono", monospace`; ctx.fillStyle = '#eafff0'; ctx.textBaseline = 'top';
      ctx.fillText(fmtLen((hoverX / box.width) * dur), hoverX * dpr + 4 * dpr, 2 * dpr);
    }
  }
  function seekAt(e) {
    const r = wc.getBoundingClientRect(), dur = au().duration || C.cur?.len;
    if (!dur) return;
    cancelMix(true);
    au().currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur;
    preloadFor = null;
    drawWave();
  }
  let dragging = false;
  wc.addEventListener('pointerdown', (e) => { dragging = true; wc.setPointerCapture(e.pointerId); seekAt(e); });
  wc.addEventListener('pointermove', (e) => { hoverX = e.offsetX; if (dragging) seekAt(e); });
  wc.addEventListener('pointerup', () => { dragging = false; });
  wc.addEventListener('pointerleave', () => { hoverX = null; });

  function barPos() {
    const p = E.phase(C.deck);
    if (!p) return C.mix ? C.mix.status : '';
    let bar = 0;
    const beats = E.gridOf(C.deck);
    for (let i = 0; i <= p.i; i++) if (beats[i][1] === 1) bar++;
    const mx = C.mix && C.mix.phase !== 'loading' ? ` · MIXING → ${C.mix.status}${C.mix.synced && C.mix.phase === 'running' ? ` · ${C.mix.bars} BARS · Δ${Math.round(Math.abs(C.mix.err) * 1000)} ms` : ''}` : C.mix ? ` · ${C.mix.status}` : '';
    return `BAR ${bar} · ${p.inBar}/4 · ${E.bpmNow(C.deck).toFixed(1)} BPM${mx}`;
  }
  let barTick = 0;
  function tick() {
    // nothing playing, no mix, MUSIC not on screen: check 4x a second instead of every screen refresh (144/s here)
    let idle = false; try { idle = !C.mix && HS.view !== 'crate' && (!C.cur || au().paused); } catch {}
    if (idle) { setTimeout(() => requestAnimationFrame(tick), 250); return; }
    requestAnimationFrame(tick);
    stepMix();
    if (++barTick % 10 === 0) checkMix();
    if (HS.view !== 'crate' || !C.cur || C.mode !== 'player') return;
    $('#cr-tcur').textContent = fmtLen(au().currentTime);
    drawWave();
    if (barTick % 6 === 0) $('#cr-pos').textContent = barPos();
  }
  requestAnimationFrame(tick);

  // crossfade settings, quick access from the player bar
  function xfadeHtml(prefix) {
    return `<label class="set-l">CROSSFADE LENGTH <b id="${prefix}-tv">${C.xf.T ? `${C.xf.T} s` : 'OFF'}</b></label>
      <input type="range" class="slider" id="${prefix}-t" min="0" max="30" step="1" value="${C.xf.T}" />
      <label class="check"><input type="checkbox" data-xf="beatStart"${C.xf.beatStart ? ' checked' : ''} /> beatmatch: bars, not seconds (grid + downbeats line up)</label>
      <label class="check"><input type="checkbox" data-xf="matchTempo"${C.xf.matchTempo ? ' checked' : ''} /> stretch tempo to match (up to ±8%)</label>
      <label class="check"><input type="checkbox" data-xf="bassSwap"${C.xf.bassSwap ? ' checked' : ''} /> bass swap in the middle (no clashing kicks)</label>
      <label class="check"><input type="checkbox" data-xf="skipTail"${C.xf.skipTail ? ' checked' : ''} /> skip the silent tail of each track</label>`;
  }
  function bindXfade(root, prefix) {
    root.querySelector(`#${prefix}-t`).addEventListener('input', (e) => { C.xf.T = +e.target.value; root.querySelector(`#${prefix}-tv`).textContent = C.xf.T ? `${C.xf.T} s` : 'OFF'; savePrefs(); syncTools(); });
    root.querySelectorAll('[data-xf]').forEach((x) => x.addEventListener('change', () => { C.xf[x.dataset.xf] = x.checked; savePrefs(); }));
  }
  $('#cr-xfade').addEventListener('click', () => {
    const p = $('#cr-xpop');
    if (!p.classList.contains('hidden')) return p.classList.add('hidden');
    p.innerHTML = `<div class="cr-sub">TRANSITIONS</div>${xfadeHtml('xp')}`;
    bindXfade(p, 'xp');
    p.classList.remove('hidden');
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#cr-xpop, #cr-xfade')) $('#cr-xpop').classList.add('hidden'); });

  // ---------------- side panel: INFO · MIX NEXT · DOUBLES · UP NEXT ----------------
  $('#cr-stabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-side]');
    if (!b) return;
    C.side = b.dataset.side;
    $$('#cr-stabs button').forEach((x) => x.classList.toggle('on', x === b));
    $$('.cr-sidepage').forEach((p) => p.classList.toggle('hidden', p.dataset.sidep !== C.side));
    renderSide();
  });
  const focusTrack = () => C.byId.get(C.sel) || C.cur;
  function renderSide() {
    if (C.side === 'info') renderInfo();
    else if (C.side === 'doubles') renderDoubles();
    else if (C.side === 'mix') renderMix();
    else renderQueue();
  }
  function renderInfo() {
    const t = focusTrack(), box = $('#cr-info');
    if (!t) { box.innerHTML = '<div class="dim tiny cr-pad">click a track to see everything about it</div>'; return; }
    const n = names(t), s = t.sc, cam = camelot(t.key), f = C.feats[t.id];
    const row = (k, v) => (v || v === 0 ? `<div><span>${k}</span><b>${v}</b></div>` : '');
    const sizeMb = t.size ? `${(t.size / 1048576).toFixed(1)} MB` : '';
    box.innerHTML = `
      <div class="ci-art">${t.art ? `<img src="${artUrl(t)}" alt="" />` : art(t, 'ci-gen')}</div>
      <div class="ci-title">${esc(n.title)}</div><div class="ci-artist">${esc(n.artist || '')}</div>
      <div class="cr-badges">${t.bpm ? `<span class="bdg">${t.bpm.toFixed(t.bpm % 1 ? 1 : 0)} BPM</span>` : ''}${t.key ? `<span class="bdg kb" style="--kh:${keyHue(cam)}">${esc(cam || '')} · ${esc(t.key)}</span>` : ''}${t.len ? `<span class="bdg dim">${fmtLen(t.len)}</span>` : ''}${t.rating ? `<span class="bdg dim">${'★'.repeat(t.rating)}</span>` : ''}${t.stars ? `<span class="bdg dim" title="set prep stars (HYPERSPACE)">☆ ${t.stars}</span>` : ''}${(t.tags || []).map((g) => `<span class="bdg dim" title="set prep tag">#${esc(g)}</span>`).join('')}</div>${t.note ? `<div class="dim tiny cr-pad" title="set prep note" style="white-space:pre-wrap">✎ ${esc(t.note)}</div>` : ''}
      <div class="ci-btns"><button class="act" data-ci="play">▶ PLAY</button><button class="act" data-ci="next">+ NEXT</button>${C.mode === 'dj' ? '<button class="act" data-ci="A">DECK A</button><button class="act" data-ci="B">DECK B</button>' : ''}</div>
      ${mineInfoHtml(t)}
      <div class="ci-sec">SOUNDCLOUD ${s ? `<em>${s.s === 'manual' ? 'linked by you' : `match ${Math.round((s.c || 0) * 100)}%`}</em>` : ''}</div>
      ${s ? `<div class="core-rows ci-rows">
          ${row('released', fmtDate(s.released))}${row('uploaded by', `${esc(s.user || '')}${s.verified ? ' ✓' : ''}`)}${row('genre', esc(s.genre || ''))}
          ${row('label', esc(s.label || ''))}${row('album', esc(s.album || ''))}${row('plays', fmtNum(s.plays))}${row('likes', fmtNum(s.likes))}${row('reposts', fmtNum(s.reposts))}${row('comments', fmtNum(s.comments))}${row('ISRC', esc(s.isrc || ''))}
        </div>
        ${s.tags?.length ? `<div class="ci-tags">${s.tags.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
        ${s.desc ? `<div class="ci-desc">${esc(s.desc)}</div>` : ''}
        <div class="ci-btns"><button class="act" data-ci="sc">OPEN ON SOUNDCLOUD</button>${s.buy ? `<button class="act" data-ci="buy" title="${esc(s.buy.url)}">${esc(s.buy.title.slice(0, 24).toUpperCase())}</button>` : ''}${s.userUrl ? '<button class="act" data-ci="artist">ARTIST</button>' : ''}</div>`
        : `<div class="dim tiny cr-pad">${t.sc === undefined && C.lib?.sc?.running ? 'looking it up…' : 'not looked up yet'} · <button class="chip mini" data-ci="fetch">FETCH FROM SOUNDCLOUD</button></div>`}
      <div class="ci-fix"><input class="rt-input" id="ci-url" placeholder="${s ? 'wrong match? paste the right soundcloud link' : 'or paste its soundcloud link'}" spellcheck="false" /><button class="act" data-ci="url">LINK</button></div>
      <div class="ci-sec">REKORDBOX</div>
      <div class="core-rows ci-rows">
        ${row('drop', f?.d1 > 0 ? `bar ${f.d1} · ${fmtLen(f.d1ms / 1000)}${f.fx1 ? ' ✓ yours' : ''}${f.d2 > 0 ? ` · 2nd at bar ${f.d2} · ${fmtLen(f.d2ms / 1000)}${f.fx2 ? ' ✓' : ''}` : ''}` : '')}${row('energy', f ? `${f.e}%` : '')}
        ${row('genre', esc(t.genre || ''))}${row('label', esc(t.label || ''))}${row('remixer', esc(t.remixer || ''))}${row('comment', esc(t.comment || ''))}
        ${row('added', esc(String(t.added || '').slice(0, 10)))}${row('plays', plays(t) || '')}${row('file', `${esc((t.path || '').split(/[\\/]/).pop())}`)}${row('quality', [t.bitrate ? `${t.bitrate} kbps` : '', t.rate ? `${(t.rate / 1000).toFixed(1)} kHz` : '', sizeMb].filter(Boolean).join(' · '))}
      </div>
      <div class="ci-btns"><button class="act" data-ci="reveal">SHOW IN FOLDER</button></div>`;
  }
  $('#cr-info').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ci]');
    const t = focusTrack();
    if (!b || !t) return;
    const a = b.dataset.ci;
    if (a === 'play') { const i = C.list.findIndex((x) => x.id === t.id); i >= 0 ? playFrom(C.list, i) : playId(t.id); }
    else if (a === 'next') { C.queue.splice(C.qi + 1, 0, t.id); renderQueue(); toast('PLAYS NEXT'); }
    else if (a === 'A' || a === 'B') window.CrateDJ?.load(a, t);
    else if (a === 'sc') hs.call('scOpen', t.sc.url);
    else if (a === 'buy') hs.call('scOpen', t.sc.buy.url);
    else if (a === 'artist') hs.call('scOpen', t.sc.userUrl);
    else if (a === 'reveal') hs.call('libReveal', t.id);
    else if (a === 'fetch') startFetch();
    else if (a === 'mine') mineModal(t);
    else if (a === 'unmine') unMine(t);
    else if (a === 'url') {
      const url = $('#ci-url').value.trim();
      if (!url) return toast('PASTE A SOUNDCLOUD TRACK LINK', true);
      try { t.sc = await hs.call('scSetUrl', t.id, url); if (t.sc?.art) t.art = true; toast('LINKED TO SOUNDCLOUD'); renderInfo(); renderRows(true); }
      catch (er) { toast(er.message, true); }
    }
  });

  // DOUBLES: what layers well on top of a track. In dubstep a double is two tunes played at once, so beyond
  // the usual key + tempo it matters that the phrases line up (drops on the same 8-bar grid), that the two
  // aren't fighting in the same register, that the energy is comparable, and what you've paired yourself.
  const doubles = ML.doubles;
  function renderDoubles() {
    const t = focusTrack();
    if (!t || !C.lib) { $('#cr-dbl').innerHTML = '<div class="dim tiny cr-pad">select or play a track</div>'; return; }
    $('#cr-dbl-for').innerHTML = `doubles for <b>${esc(names(t).title)}</b>${Object.keys(C.feats).length ? '' : ' · <span class="dim">reading drops…</span>'}`;
    const list = doubles(t);
    $('#cr-dbl').innerHTML = list.length ? list.map(({ o, s, why }) => { const n = names(o);
      return `<div class="cr-q dbl" data-id="${esc(o.id)}">${art(o, 'cr-art sm')}<div><b>${esc(n.title)}</b><span>${o.bpm.toFixed(0)} · <i class="kb" style="--kh:${keyHue(camelot(o.key))}">${esc(keyLabel(o))}</i> · ${esc(why.slice(0, 3).join(' · '))}</span></div><span class="dsc" title="match score">${Math.max(1, Math.min(99, Math.round(s)))}</span><button class="x add" title="${C.mode === 'dj' ? 'Load on the other deck' : 'Play next'}">＋</button></div>`; }).join('')
      : '<div class="dim tiny cr-pad">nothing at this tempo in your library yet</div>';
  }
  $('#cr-dbl').addEventListener('click', (e) => {
    const q = e.target.closest('.cr-q');
    if (!q) return;
    const o = C.byId.get(q.dataset.id);
    if (e.target.classList.contains('add')) {
      if (C.mode === 'dj') return window.CrateDJ?.loadFree(o);
      C.queue.splice(C.qi + 1, 0, o.id); renderQueue(); toast('PLAYS NEXT'); return;
    }
    C.sel = o.id; renderRows(true);
    $('#cr-stabs [data-side="info"]').click();
  });

  function renderQueue() {
    const ids = C.queue.slice(C.qi + 1, C.qi + 41);
    $('#cr-queue').innerHTML = ids.length ? ids.map((id, k) => { const t = C.byId.get(id); if (!t) return ''; const n = names(t);
      return `<div class="cr-q" data-q="${C.qi + 1 + k}">${art(t, 'cr-art sm')}<div><b>${esc(n.title)}</b><span>${t.bpm ? Math.round(t.bpm) + ' · ' : ''}${esc(keyLabel(t))}</span></div><button class="x" title="Remove">✕</button></div>`; }).join('')
      : '<div class="dim tiny cr-pad">nothing queued · right-click a track to add it</div>';
  }
  $('#cr-queue').addEventListener('click', (e) => {
    const q = e.target.closest('.cr-q');
    if (!q) return;
    const i = +q.dataset.q;
    if (e.target.classList.contains('x')) { C.queue.splice(i, 1); return renderQueue(); }
    C.qi = i; playId(C.queue[i]);
  });
  $('#cr-qclear').addEventListener('click', () => { C.queue = C.queue.slice(0, C.qi + 1); renderQueue(); });
  function renderMix() {
    const t = C.cur;
    if (!t || !C.lib) return;
    const cam = camelot(t.key);
    const scored = [];
    for (const o of C.lib.tracks) {
      if (o.id === t.id || !o.exists) continue;
      const oc = camelot(o.key);
      const k = keyDist(cam, oc);
      if (!k || !(k.d === 0 || (k.d === 1 && !k.rel)) || !t.bpm || !o.bpm) continue;
      let ratio = o.bpm / t.bpm;
      if (ratio > 1.6) ratio /= 2; else if (ratio < 0.625) ratio *= 2;
      const diff = Math.abs(ratio - 1) * 100;
      if (diff > 6) continue;
      scored.push({ o, diff, same: oc === cam });
    }
    scored.sort((a, b) => a.diff - b.diff + (b.same - a.same) * 0.8);
    $('#cr-mix').innerHTML = scored.length ? scored.slice(0, 20).map(({ o, diff }) => { const n = names(o), oc = camelot(o.key);
      return `<div class="cr-q" data-id="${esc(o.id)}">${art(o, 'cr-art sm')}<div><b>${esc(n.title)}</b><span>${o.bpm.toFixed(0)} BPM ${diff < 0.5 ? '= ' : `(${(o.bpm > t.bpm ? '+' : '−') + diff.toFixed(1)}%) `}· <i class="kb" style="--kh:${keyHue(oc)}">${esc(keyLabel(o))}</i></span></div><button class="x add" title="Play next">＋</button></div>`; }).join('')
      : `<div class="dim tiny cr-pad">${cam ? 'no key + tempo matches in your library' : 'this track has no key: analyse it in rekordbox'}</div>`;
  }
  $('#cr-mix').addEventListener('click', (e) => {
    const q = e.target.closest('.cr-q');
    if (!q) return;
    if (e.target.classList.contains('add')) { C.queue.splice(C.qi + 1, 0, q.dataset.id); renderQueue(); toast('PLAYS NEXT'); return; }
    C.queue.splice(C.qi + 1, 0, q.dataset.id); C.qi++; playId(q.dataset.id);
  });

  // ---------------- SoundCloud lookups ----------------
  async function startFetch(redo = false) {
    try { const s = await hs.call('scFetch', { redo }); toast(s.total ? `LOOKING UP ${s.total} TRACKS ON SOUNDCLOUD · ABOUT ${Math.ceil(s.total * 1.1 / 60)} MIN` : 'EVERY TRACK IS ALREADY LOOKED UP'); }
    catch (e) { toast(e.message, true); }
  }
  // Results land in the library on the next load. While a scan runs, CRATE reloads every 25 tracks if it's
  // on screen; from any other page it's marked stale and reloads the moment you look at it (or when done).
  let scLast = null, stale = false;
  hs.on('sc-embed', (r) => { if (r.error) toast('COVER INTO FILE FAILED · ' + r.error, true); else if (r.ok) toast(`${r.ok} COVER${r.ok > 1 ? 'S' : ''} PUT INTO FILES · RELOAD TAG IN REKORDBOX`); });
  hs.on('sc-progress', (p) => {
    scLast = p;
    if (C.lib) C.lib.sc = p;
    $('#cr-src').textContent = p.running ? `SOUNDCLOUD ${p.done}/${p.total}` : C.lib ? `REKORDBOX · ${C.lib.tracks.length}` : '';
    renderScStatus();
    if (p.done) stale = true;
    if (!C.lib) return;
    if (p.finished) {
      stale = false;
      load();
      toast(p.error ? `SOUNDCLOUD STOPPED: ${p.error}` : `SOUNDCLOUD DONE · ${p.matched} TRACKS HAVE ARTWORK + INFO`);
    } else if (HS.view === 'crate' && p.done % 25 === 0) { stale = false; load(); }
  });

  // ---------------- ＋ ADD MUSIC menu (library header and DJ page) ----------------
  const addMenu = document.createElement('div');
  addMenu.className = 'cr-addmenu hidden';
  addMenu.innerHTML = `<button data-am="folder"><b>＋ ADD A FOLDER</b><span>every song inside shows up here</span></button>
    <button data-am="scan"><b>⟳ RESCAN LIBRARY</b><span>pick up songs you just copied in</span></button>
    <div class="am-tip">TIP: to add single song files, copy them into any added folder (or your Music folder). They appear here by themselves, no restart. Drag any row onto a deck in DJ PERFORMANCE to load it.</div>`;
  document.body.appendChild(addMenu);
  function toggleAddMenu(anchor) {
    if (!addMenu.classList.contains('hidden') && addMenu._a === anchor) return addMenu.classList.add('hidden');
    const r = anchor.getBoundingClientRect();
    addMenu._a = anchor;
    addMenu.classList.remove('hidden');
    addMenu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - addMenu.offsetWidth - 8))}px`;
    addMenu.style.top = `${Math.min(r.bottom + 4, window.innerHeight - addMenu.offsetHeight - 8)}px`;
  }
  addMenu.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-am]');
    if (!b) return;
    addMenu.classList.add('hidden');
    if (b.dataset.am === 'folder') { C.lib.folders = await hs.call('libAddFolder'); load(); }
    else if (b.dataset.am === 'scan') load();
    else { const x = extraAdd.find((o) => o.id === b.dataset.am); if (x) try { x.run(); } catch (err) { console.error(`add menu ${x.id}:`, err); } }
  });
  // more entries for the ＋ ADD MUSIC menu from add-ons (e.g. a private one that fetches tracks): CRATE.addMenuItem(
  // { id, title, hint, run }). They go above RESCAN; with no add-on the menu is just ADD A FOLDER + RESCAN.
  const extraAdd = [];
  function addMenuItem(o) {
    if (!o || !/^[a-z0-9-]{1,30}$/.test(o.id || '') || typeof o.run !== 'function' || ['folder', 'scan'].includes(o.id) || extraAdd.some((x) => x.id === o.id)) return false;
    extraAdd.push(o);
    const btn = document.createElement('button'); btn.dataset.am = o.id;
    btn.innerHTML = '<b></b><span></span>';
    btn.querySelector('b').textContent = o.title || o.id.toUpperCase(); btn.querySelector('span').textContent = o.hint || '';
    addMenu.insertBefore(btn, addMenu.querySelector('[data-am="scan"]'));
    return true;
  }
  document.addEventListener('pointerdown', (e) => { if (!addMenu.classList.contains('hidden') && !addMenu.contains(e.target) && !e.target.closest('.js-addmusic, #cr-add')) addMenu.classList.add('hidden'); }, true);
  $('#cr-add').addEventListener('click', (e) => toggleAddMenu(e.currentTarget));
  document.addEventListener('click', (e) => { const b = e.target.closest('.js-addmusic'); if (b) toggleAddMenu(b); });
  $('#cr-djcta').addEventListener('click', () => { if (hasDJ()) (HS.setCrateSection ? HS.setCrateSection('dj') : setMode('dj')); });
  const djButtons = () => {
    const on = hasDJ();
    $('#cr-djcta')?.classList.toggle('hidden', !on);
    document.querySelector('#cr-modes [data-mode="dj"]')?.classList.toggle('hidden', !on);
    if (!on && C.mode === 'dj') setMode('player');
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', djButtons, { once: true }); else djButtons();
  try { if (localStorage.getItem('hs-dj-seen')) document.getElementById('cr-djtile')?.classList.add('seen'); } catch {}

  // ---------------- SETTINGS → CRATE ----------------
  function renderScStatus() {
    const el = document.getElementById('scs-status');
    if (!el) return;
    const p = scLast || C.lib?.sc || {};
    el.innerHTML = p.running ? `<b>looking up ${p.done} / ${p.total}</b><br><span class="dim">${esc(p.current || '')}</span>${p.note ? `<br>${esc(p.note)}` : ''}`
      : `${p.matched || 0} tracks matched · ${p.none || 0} not found${p.error ? ` · <span class="bad">${esc(p.error)}</span>` : ''}`;
    document.getElementById('scs-go')?.classList.toggle('hidden', !!p.running);
    document.getElementById('scs-stop')?.classList.toggle('hidden', !p.running);
  }
  function renderSettings() {
    const box = document.getElementById('set-crate');
    if (!box || box.dataset.ready) return;
    box.dataset.ready = '1';
    // the player's cards go first in the page's grid; modules add their own cards to the same grid (hsModules.settingsCard,
    // e.g. music-lib's DISPLAY card), so this adds to it instead of replacing the page
    let grid = box.querySelector('.set-grid');
    if (!grid) { grid = document.createElement('div'); grid.className = 'set-grid'; box.prepend(grid); }
    grid.insertAdjacentHTML('afterbegin', `
      <div class="panel set-card"><div class="panel-head"><span class="glyph">☁</span> SOUNDCLOUD METADATA</div><div class="set-body">
        <p class="dim tiny">Looks every track up on SoundCloud by its name and length, and brings back the artwork, release date, genre, tags, label, plays, likes and buy / free-download links. About one track a second; it carries on in the background and new tracks are looked up on their own afterwards. rekordbox is never changed.</p>
        <label class="check" title="rekordbox only shows covers that are inside the music file. Only adds a cover where the file has none; old tags are backed up to Documents\HYPERSPACE Backups\artwork into files. The audio is never touched."><input type="checkbox" id="scs-embed" /> put the artwork into the music file too (rekordbox shows it after <b>Reload Tag</b>)</label>
        <div class="sc-status" id="scs-status"></div>
        <div class="core-actions" style="padding:4px 0 0"><button class="act" id="scs-go">FETCH FOR MY LIBRARY</button><button class="act hidden" id="scs-stop">STOP</button><button class="act" id="scs-redo" title="Look everything up again (keeps links you pasted yourself)">REDO ALL</button></div>
      </div></div>
      ${coversCardsHtml()}
      <div class="panel set-card"><div class="panel-head"><span class="glyph">⇄</span> TRANSITIONS</div><div class="set-body">${xfadeHtml('sx')}</div></div>`);
    bindXfade(box, 'sx');
    bindCovers(box);
    box.querySelector('#scs-go').addEventListener('click', () => startFetch(false));
    box.querySelector('#scs-redo').addEventListener('click', () => startFetch(true));
    const emb = box.querySelector('#scs-embed');
    hs.call('scEmbedGet').then((on) => { emb.checked = on; C.embedOn = on; }).catch(() => {});
    emb.addEventListener('change', async () => { try { emb.checked = C.embedOn = await hs.call('scEmbedSet', emb.checked); toast(emb.checked ? 'NEW SOUNDCLOUD COVERS GO INTO THE FILES' : 'COVERS STAY IN HYPERSPACE ONLY'); } catch (e) { toast(e.message, true); } });
    box.querySelector('#scs-stop').addEventListener('click', () => hs.call('scStop'));
    renderScStatus();
  }

  // ---------------- keys ----------------
  window.addEventListener('keydown', (e) => {
    if (HS.view !== 'crate' || HS.inVJ() || C.mode !== 'player' || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === ' ') { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowRight') { cancelMix(true); au().currentTime = Math.min(au().duration || 0, au().currentTime + (e.shiftKey ? 30 : 5)); }
    else if (e.key === 'ArrowLeft') { cancelMix(true); au().currentTime = Math.max(0, au().currentTime - (e.shiftKey ? 30 : 5)); }
    else if (e.key === 'n' || e.key === 'N') next();
    else if (e.key === 'p' || e.key === 'P') prev();
    else if (/^[1-8]$/.test(e.key) && C.cur) { const c = (C.cur.cues || []).find((x) => x[1] === +e.key); if (c) { au().currentTime = c[0] / 1000; if (au().paused) au().play(); } }
    else if (e.key === '/') { e.preventDefault(); $('#cr-search').focus(); }
  });

  // ---------------- covers: PUT COVERS INTO FILES (whole library) + SUBASHTON covers for your own bootlegs ----------------
  // Main side: src/covers.js + src/artembed.js. Nothing here starts on its own; every file change is behind a button.
  (function coverCss() {
    if (document.getElementById('cr-covers-css')) return;
    const st = document.createElement('style');
    st.id = 'cr-covers-css';
    st.textContent = `
.cv-bar { height: 6px; border: 1px solid var(--g-dim, #0a5); margin: 8px 0 4px; position: relative; overflow: hidden; }
.cv-bar i { position: absolute; left: 0; top: 0; bottom: 0; width: 0; background: linear-gradient(90deg, var(--g, #00ff6e), #22e4e4); box-shadow: 0 0 8px var(--g, #00ff6e); transition: width .3s; }
.cv-bar.idle { opacity: .25; }
.cv-path { word-break: break-all; color: var(--g-soft, #2a9d5a); }
.mine-list { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; max-height: 280px; overflow: auto; }
.mine-row { display: flex; align-items: center; gap: 8px; padding: 4px 6px; border: 1px solid rgba(0,255,110,.18); }
.mine-row .cr-art { width: 28px; height: 28px; flex: none; }
.mine-row div { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mine-row em { font-style: normal; font-size: 9px; letter-spacing: 2px; color: #22e4e4; margin-right: 6px; }
.mine-modal { position: fixed; inset: 0; z-index: 70; background: rgba(0,10,4,.82); display: flex; align-items: center; justify-content: center; }
.mine-box { width: min(720px, 94vw); max-height: 92vh; overflow: auto; display: flex; gap: 16px; padding: 16px; background: #031208; border: 1px solid var(--g, #00ff6e); box-shadow: 0 0 24px rgba(0,255,110,.25); }
.mine-box canvas { width: 320px; height: 320px; flex: none; border: 1px solid rgba(34,228,228,.45); box-shadow: 0 0 18px rgba(34,228,228,.2); }
.mine-side { flex: 1; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.mine-side b { font-family: var(--display); letter-spacing: 3px; color: var(--g-hot, #b8ffd0); }
.mine-side label { font-size: 10px; letter-spacing: 2px; color: var(--g-soft, #2a9d5a); }
.mine-side .rt-input { width: 100%; }
.mine-side .core-actions { margin-top: auto; display: flex; gap: 8px; flex-wrap: wrap; }
@media (max-width: 640px) { .mine-box { flex-direction: column; align-items: center; } }`;
    document.head.appendChild(st);
  })();

  // a track is "probably yours" when SUBASHTON is in its name (Subashton edit / bootleg / flip / VIP …)
  const MINE_RX = /subashton/i;
  const looksMine = (t) => MINE_RX.test(`${t.title || ''} ${t.artist || ''} ${t.remixer || ''} ${t.album || ''} ${(t.path || '').split(/[\\/]/).pop()}`);
  function mineDefaults(t) {
    const raw = `${t.title || ''} ${(t.path || '').split(/[\\/]/).pop()}`;
    const kind = /\bflip\b/i.test(raw) ? 'FLIP' : /\bbootleg\b/i.test(raw) ? 'BOOTLEG' : /\bvip\b/i.test(raw) ? 'VIP' : /\bremix\b/i.test(raw) ? 'REMIX' : 'EDIT';
    // the credit goes on its own line, so it comes out of the title: "Song (Subashton Flip)" → "Song"
    const title = names(t).title.replace(/[([{][^)\]}]*subashton[^)\]}]*[)\]}]/ig, '').replace(/\bsubashton\b\s*(edit|bootleg|flip|vip|remix)?/ig, '').replace(/\s*[-–—]\s*$/, '').replace(/\s{2,}/g, ' ').trim();
    return { title: t.mine?.title || title || names(t).title, line: t.mine?.line || `SUBASHTON ${kind}` };
  }

  let logoP = null;
  const logoImg = () => (logoP = logoP || hs.call('bootlegLogo').then((src) => new Promise((res) => {
    if (!src) return res(null);
    const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src;
  })).catch(() => null));

  // the cover itself: 1000×1000, medallion on dark matrix rain + sacred-geometry rings, credit line + track name
  function drawMine(cv, logo, { title, line }) {
    const S = 1000, x = cv.getContext('2d');
    cv.width = S; cv.height = S;
    let seed = hashHue(title + line) + 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    x.fillStyle = '#010604'; x.fillRect(0, 0, S, S);
    let g = x.createRadialGradient(500, 400, 40, 500, 400, 700);
    g.addColorStop(0, 'rgba(0,90,60,.55)'); g.addColorStop(.55, 'rgba(0,40,30,.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, S, S);
    // matrix rain, faint so the medallion and the name stay the story
    const glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789';
    x.font = '22px "Share Tech Mono", Consolas, monospace'; x.textAlign = 'center'; x.textBaseline = 'top';
    for (let c = 14; c < S; c += 28) {
      const len = 6 + Math.floor(rnd() * 22), head = Math.floor(rnd() * 44) - 6;
      for (let k = 0; k < len; k++) {
        const row = head - k; if (row < 0 || row > 44) continue;
        const a = k === 0 ? 0.55 : 0.32 * (1 - k / len);
        x.fillStyle = k === 0 ? `rgba(200,255,220,${a})` : `rgba(0,255,110,${a * 0.75})`;
        x.fillText(glyphs[Math.floor(rnd() * glyphs.length)], c, row * 23);
      }
    }
    // darken behind the text block
    g = x.createLinearGradient(0, 640, 0, S);
    g.addColorStop(0, 'rgba(1,6,4,0)'); g.addColorStop(.35, 'rgba(1,6,4,.86)'); g.addColorStop(1, 'rgba(1,6,4,.96)');
    x.fillStyle = g; x.fillRect(0, 640, S, S - 640);
    // sacred-geometry rings + hexagram around the medallion
    const cx = 500, cy = 392;
    x.save();
    x.strokeStyle = 'rgba(34,228,228,.55)'; x.lineWidth = 2; x.shadowColor = '#22e4e4'; x.shadowBlur = 18;
    x.beginPath(); x.arc(cx, cy, 318, 0, Math.PI * 2); x.stroke();
    x.shadowBlur = 0; x.strokeStyle = 'rgba(0,255,110,.28)'; x.lineWidth = 1;
    x.beginPath(); x.arc(cx, cy, 340, 0, Math.PI * 2); x.stroke();
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; x.beginPath(); x.arc(cx + Math.cos(a) * 340, cy + Math.sin(a) * 340, 7, 0, Math.PI * 2); x.stroke(); }
    x.strokeStyle = 'rgba(34,228,228,.16)';
    for (const off of [0, Math.PI / 3]) { x.beginPath(); for (let i = 0; i <= 3; i++) { const a = off - Math.PI / 2 + i * 2 * Math.PI / 3; x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * 340, cy + Math.sin(a) * 340); } x.stroke(); }
    x.restore();
    // the medallion, cut to its circle
    if (logo) {
      x.save(); x.beginPath(); x.arc(cx, cy, 304, 0, Math.PI * 2); x.clip();
      x.fillStyle = '#000'; x.fillRect(cx - 310, cy - 310, 620, 620);
      const d = 660; x.drawImage(logo, cx - d / 2, cy - d / 2, d, d);
      x.restore();
    } else {
      x.fillStyle = '#ff6ec7'; x.font = '700 88px Bahnschrift, "Segoe UI", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('SUBASHTON', cx, cy);
    }
    // credit line
    x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    x.save();
    x.font = '600 30px Bahnschrift, "Segoe UI", sans-serif';
    try { x.letterSpacing = '10px'; } catch {}
    x.fillStyle = '#22e4e4'; x.shadowColor = '#22e4e4'; x.shadowBlur = 14;
    x.fillText(String(line || '').toUpperCase(), cx + 5, 782);
    x.restore();
    g = x.createLinearGradient(260, 0, 740, 0);
    g.addColorStop(0, 'rgba(0,255,110,0)'); g.addColorStop(.5, 'rgba(0,255,110,.8)'); g.addColorStop(1, 'rgba(34,228,228,0)');
    x.fillStyle = g; x.fillRect(260, 804, 480, 2);
    // track name: shrink to fit, then two lines
    const maxW = 860;
    let size = 72, lines = [String(title || '').toUpperCase()];
    const fit = () => { x.font = `700 ${size}px Bahnschrift, "Segoe UI", sans-serif`; return lines.every((l) => x.measureText(l).width <= maxW); };
    while (!fit() && size > 46) size -= 2;
    if (!fit()) {
      const w = lines[0].split(' '); let best = 1, diff = 1e9;
      for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' '), b = w.slice(i).join(' '); const dd = Math.abs(a.length - b.length); if (dd < diff) { diff = dd; best = i; } }
      lines = w.length > 1 ? [w.slice(0, best).join(' '), w.slice(best).join(' ')] : lines;
      size = 60; while (!fit() && size > 26) size -= 2;
    }
    x.save();
    x.fillStyle = '#eafff0'; x.shadowColor = 'rgba(0,255,110,.85)'; x.shadowBlur = 16;
    const top = lines.length > 1 ? 872 : 892;
    lines.forEach((l, i) => x.fillText(l, cx, top + i * (size + 8), maxW));
    x.restore();
    // frame with corner ticks
    x.strokeStyle = 'rgba(0,255,110,.22)'; x.lineWidth = 2; x.strokeRect(22, 22, S - 44, S - 44);
    x.strokeStyle = 'rgba(34,228,228,.8)'; x.lineWidth = 3;
    for (const [px, py, sx, sy] of [[22, 22, 1, 1], [S - 22, 22, -1, 1], [22, S - 22, 1, -1], [S - 22, S - 22, -1, -1]]) { x.beginPath(); x.moveTo(px, py + sy * 46); x.lineTo(px, py); x.lineTo(px + sx * 46, py); x.stroke(); }
  }

  // preview first; APPLY marks the track as yours and uses the cover
  async function mineModal(t) {
    let m = document.getElementById('mine-modal');
    if (!m) { m = document.createElement('div'); m.id = 'mine-modal'; m.className = 'mine-modal'; document.body.appendChild(m); }
    const d = mineDefaults(t);
    m.classList.remove('hidden');
    m.innerHTML = `<div class="mine-box"><canvas id="mine-cv" width="1000" height="1000"></canvas><div class="mine-side">
      <b>SUBASHTON COVER</b>
      <div class="dim tiny">${esc(names(t).title)}${t.artist ? ` · ${esc(t.artist)}` : ''}</div>
      <label>CREDIT LINE</label><input class="rt-input" id="mine-line" maxlength="40" spellcheck="false" value="${esc(d.line)}">
      <label>TRACK NAME</label><input class="rt-input" id="mine-title" maxlength="90" spellcheck="false" value="${esc(d.title)}">
      <p class="dim tiny">This becomes the track's cover in HYPERSPACE${C.embedOn !== false ? ', and inside the music file too (the old cover is backed up, and NOT MINE puts it back)' : '. "Put the artwork into the music file" is off, so the file keeps its own cover'}.</p>
      <div class="core-actions"><button class="act" id="mine-apply">USE THIS COVER</button><button class="act" id="mine-cancel">CANCEL</button></div>
    </div></div>`;
    const cv = m.querySelector('#mine-cv'), logo = await logoImg();
    const paint = () => drawMine(cv, logo, { title: m.querySelector('#mine-title').value, line: m.querySelector('#mine-line').value });
    paint();
    m.querySelector('#mine-title').addEventListener('input', paint);
    m.querySelector('#mine-line').addEventListener('input', paint);
    const close = () => { m.classList.add('hidden'); m.innerHTML = ''; };
    m.querySelector('#mine-cancel').addEventListener('click', close);
    m.addEventListener('click', (e) => { if (e.target === m) close(); });
    m.querySelector('#mine-apply').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        paint();
        const r = await hs.call('bootlegSave', t.id, cv.toDataURL('image/jpeg', 0.9), { title: m.querySelector('#mine-title').value.trim(), line: m.querySelector('#mine-line').value.trim() });
        t.mine = r.mark; t.art = true; t.artV = r.mark.at;
        close(); toast(r.embedding ? 'SUBASHTON COVER SET · PUTTING IT INTO THE FILE…' : 'SUBASHTON COVER SET');
        renderRows(true); renderSide(); renderMineList(); if (C.cur?.id === t.id) renderPlayer();
      } catch (er) { e.target.disabled = false; toast(er.message, true); }
    });
    window.__mineModalReady = true; // dev checks (HS_EVAL) wait for this
  }
  async function unMine(t) {
    if (!confirm(`"${names(t).title}" is not one of your bootlegs / edits?\nIts SUBASHTON cover is removed${t.mine?.backup ? ' and the file gets its old cover back' : ''}.`)) return;
    try {
      const r = await hs.call('bootlegClear', t.id);
      delete t.mine; toast(r.restored ? 'NOT MINE · OLD COVER PUT BACK IN THE FILE' : 'NOT MINE · COVER REMOVED');
      load();
    } catch (e) { toast(e.message, true); }
  }
  // INFO panel: the MY BOOTLEG / EDIT section
  function mineInfoHtml(t) {
    if (t.mine) return `<div class="ci-sec">MY BOOTLEG / EDIT <em>${esc(t.mine.line || 'yours')}</em></div><div class="ci-btns"><button class="act" data-ci="mine">CHANGE COVER</button><button class="act" data-ci="unmine">NOT MINE</button></div>`;
    if (looksMine(t)) return `<div class="ci-sec">MY BOOTLEG / EDIT <em>looks like one of yours</em></div><div class="ci-btns"><button class="act" data-ci="mine">MAKE SUBASHTON COVER</button></div>`;
    return '<div class="ci-btns"><button class="chip mini" data-ci="mine" title="Mark it as your own bootleg / edit and give it a SUBASHTON cover">MY BOOTLEG / EDIT?</button></div>';
  }

  // CRATE settings: two cards
  function coversCardsHtml() {
    return `<div class="panel set-card"><div class="panel-head"><span class="glyph">▣</span> COVERS INTO FILES</div><div class="set-body">
        <p class="dim tiny">rekordbox only shows a cover that is inside the music file. This puts every cover HYPERSPACE has (SoundCloud matches and your SUBASHTON covers) into the files that don't have one yet. It only runs when you press START. Every file's old tags and covers are backed up first to Documents\\HYPERSPACE Backups\\artwork into files; the audio is never touched.</p>
        <div class="cv-bar idle" id="cv-bar"><i id="cv-fill"></i></div>
        <div class="sc-status" id="cv-status"></div>
        <div class="core-actions" style="padding:4px 0 0"><button class="act" id="cv-check">PUT COVERS INTO FILES</button><button class="act hidden" id="cv-start">START</button><button class="act hidden" id="cv-cancel">CANCEL</button><button class="act" id="cv-undo" title="Put the files from the last run back exactly as they were">UNDO LAST RUN</button></div>
      </div></div>
      <div class="panel set-card"><div class="panel-head"><span class="glyph">✦</span> MY BOOTLEGS &amp; EDITS</div><div class="set-body">
        <p class="dim tiny">Your own bootlegs, flips and edits get a SUBASHTON cover (your medallion + the track name) instead of the original's art. Tracks with SUBASHTON in the name are suggested here; any track can be marked from its INFO panel.</p>
        <div class="mine-list" id="mine-list"></div>
      </div></div>`;
  }
  function renderMineList() {
    const box = document.getElementById('mine-list');
    if (!box || !C.lib) return;
    const all = C.lib.tracks || [];
    const mine = all.filter((t) => t.mine), sug = all.filter((t) => !t.mine && looksMine(t)).slice(0, 40);
    const row = (t, tag, btns) => `<div class="mine-row" data-id="${esc(t.id)}">${art(t)}<div><em>${tag}</em>${esc(names(t).title)}<span class="dim"> · ${esc(names(t).artist || '')}</span></div>${btns}</div>`;
    box.innerHTML = !mine.length && !sug.length ? '<div class="dim tiny">nothing with SUBASHTON in its name yet</div>'
      : mine.map((t) => row(t, esc(t.mine.line || 'MINE'), '<button class="chip mini" data-mine="edit">CHANGE</button><button class="chip mini" data-mine="un">NOT MINE</button>')).join('')
        + sug.map((t) => row(t, 'SUGGESTED', '<button class="chip mini" data-mine="edit">MAKE COVER</button>')).join('');
  }
  function renderCovers(s) {
    if (!s) return;
    C.covers = s;
    const st = document.getElementById('cv-status');
    if (!st) return;
    const busy = /scan|run|undo/.test(s.phase);
    const pct = s.total ? Math.round(((s.done || 0) / s.total) * 100) : 0;
    document.getElementById('cv-bar').classList.toggle('idle', !busy);
    document.getElementById('cv-fill').style.width = `${busy || s.phase === 'done' ? (s.phase === 'done' ? 100 : pct) : 0}%`;
    const last = s.last;
    const lastLine = last ? `last run ${fmtDate(last.at)}: ${last.ok} cover${last.ok === 1 ? '' : 's'} put in${last.failed ? ` · ${last.failed} couldn't` : ''}${last.undone ? ' · <b>undone</b>' : ''}<br><span class="cv-path">${esc(last.backup)}</span>` : 'no runs yet';
    st.innerHTML = s.phase === 'scan' ? `<b>checking files… ${s.done} / ${s.total}</b><br><span class="dim">${s.found || 0} need a cover so far · only reading, nothing changes yet</span>`
      : s.phase === 'ready' ? (s.found ? `<b>${s.found} track${s.found === 1 ? '' : 's'} can get ${s.found === 1 ? 'its' : 'their'} cover.</b> Press START to put ${s.found === 1 ? 'it' : 'them'} in (about ${Math.max(1, Math.round(s.found / 40))} min, in the background).` : '<b>every cover is already in its file.</b> Nothing to do.')
        : s.phase === 'run' ? `<b>putting covers in… ${s.done} / ${s.total}</b> · ${s.ok || 0} done${s.failed ? ` · ${s.failed} couldn't` : ''}${s.stopping ? '<br>stopping after the files in hand…' : ''}${s.note ? `<br><span class="dim">${esc(s.note)}</span>` : ''}`
          : s.phase === 'undo' ? '<b>putting the old covers back…</b>'
            : s.phase === 'restored' ? `<b>undone · ${s.ok} file${s.ok === 1 ? '' : 's'} back as they were</b>${s.failed ? ` · ${s.failed} couldn't (open in another app?)` : ''}<br>in rekordbox: select them · right-click · Reload Tag`
              : s.phase === 'done' ? `${s.error ? `<span class="bad">${esc(s.error)}</span><br>` : ''}<b>${s.cancelled ? 'stopped' : 'done'} · ${s.ok || 0} cover${s.ok === 1 ? '' : 's'} put into files</b>${s.failed ? ` · ${s.failed} couldn't (in use or read-only)` : ''}<br>in rekordbox: select the tracks · right-click · Reload Tag<br><span class="dim">${lastLine}</span>`
                : `<span class="dim">${lastLine}</span>`;
    document.getElementById('cv-check').classList.toggle('hidden', busy || (s.phase === 'ready' && s.found > 0));
    document.getElementById('cv-check').textContent = s.phase === 'ready' && !s.found ? 'CHECK AGAIN' : 'PUT COVERS INTO FILES';
    document.getElementById('cv-start').classList.toggle('hidden', !(s.phase === 'ready' && s.found > 0));
    document.getElementById('cv-start').textContent = `START · ${s.found || 0} FILE${s.found === 1 ? '' : 'S'}`;
    document.getElementById('cv-cancel').classList.toggle('hidden', !(/scan|run/.test(s.phase) || (s.phase === 'ready' && s.found > 0)));
    document.getElementById('cv-cancel').textContent = s.phase === 'run' ? 'STOP' : 'CANCEL';
    const u = document.getElementById('cv-undo');
    u.disabled = busy || !last || !!last.undone;
    u.classList.toggle('dim', u.disabled);
  }
  function bindCovers(box) {
    box.querySelector('#cv-check').addEventListener('click', async () => { try { renderCovers(await hs.call('coversCheck')); } catch (e) { toast(e.message, true); } });
    box.querySelector('#cv-start').addEventListener('click', async () => { try { renderCovers(await hs.call('coversStart')); } catch (e) { toast(e.message, true); } });
    box.querySelector('#cv-cancel').addEventListener('click', async () => { try { renderCovers(await hs.call('coversCancel')); } catch (e) { toast(e.message, true); } });
    box.querySelector('#cv-undo').addEventListener('click', async () => {
      const last = C.covers?.last;
      if (!last || last.undone) return;
      if (!confirm(`Put the ${last.ok} file${last.ok === 1 ? '' : 's'} from the last run (${fmtDate(last.at)}) back exactly as they were?\nTag changes made to those files since then are undone too.`)) return;
      try { const r = await hs.call('coversUndo'); toast(`UNDONE · ${r.ok} FILE${r.ok === 1 ? '' : 'S'} BACK AS THEY WERE`); } catch (e) { toast(e.message, true); }
    });
    box.querySelector('#mine-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-mine]'), r = e.target.closest('.mine-row');
      const t = r && C.byId.get(r.dataset.id);
      if (!b || !t) return;
      if (b.dataset.mine === 'un') unMine(t); else mineModal(t);
    });
    hs.call('coversStatus').then(renderCovers).catch(() => {});
    renderMineList();
  }
  hs.on('covers-bulk', renderCovers);

  // shared with the DJ page
  window.CRATE = { C, E, names, keyLabel, camelot, keyHue, art, fmtLen, fetchWave, trackUrl, renderRows, renderSide, toggle, next, prev, renderPlayer, doubles, CUE_COLORS, setMode, toggleAddMenu, addMenuItem, baseList, matches, smartList: () => smart, plays,
    // for add-ons: read the library again now if MUSIC is on screen, else the moment it is next opened
    reload: (refresh = false) => { if (HS.view === 'crate') load(refresh); else stale = true; } }; // baseList/matches/smartList: the DJ browser's sources and search

  syncTools();
  let loaded = false;
  HS.onView((v) => {
    if (v === 'crate' || v === 'settings') {
      if (!loaded) { loaded = true; load(); loadOutputs(); }
      else if (v === 'crate' && stale) { stale = false; load(); }
      else if (v === 'crate') { renderRows(true); drawWave(); }
    }
  });
  // new songs in Music (or tagged from Downloads), or HyperCore coming online: music-lib reads the library again by
  // itself (modules/music-lib/music-lib.js reload) and says so here
  ML.on('lib-changed', (e) => { if (e?.auto && loaded && ML.S.lib) painted(ML.S.lib, true); });
  // CLAUDE tab (renderer/claude-tools.js): read the library without opening MUSIC, and play / queue a list of track ids
  // in MUSIC's own player (switches a DJ-mode MUSIC tab back to the plain player first)
  window.CRATE.ensureLib = async () => {
    if (!loaded) { loaded = true; loadOutputs(); await load(); }
    else if (!C.lib) await ML.ensure().catch(() => {});
    for (let k = 0; k < 600 && (C.loading || !C.lib); k++) await new Promise((r) => setTimeout(r, 100));
    return C.lib;
  };
  window.CRATE.playIds = (ids, i = 0) => {
    const list = ids.map((id) => C.byId.get(id)).filter(Boolean);
    if (!list.length) return false;
    if (C.mode === 'dj') setMode('player');
    playFrom(list, Math.max(0, Math.min(list.length - 1, i)));
    return true;
  };
  window.CRATE.queueIds = (ids) => {
    const ok = ids.filter((id) => C.byId.get(id)?.exists && !C.queue.includes(id));
    if (!C.cur) return window.CRATE.playIds(ok, 0) ? ok.length : 0;
    C.queue.push(...ok); renderQueue();
    return ok.length;
  };
  window.CRATE.playing = () => (C.cur ? { id: C.cur.id, paused: au().paused } : null);
  // the player's controls, for anything that only knows music-lib (CLAUDE tools, other modules)
  ML.setTransport({ toggle, next: () => next(), prev, playIds: window.CRATE.playIds, queueIds: window.CRATE.queueIds, playing: window.CRATE.playing, now: () => C.cur, mode: () => C.mode, setMode });
  hs.on('tagger', (s) => { C.tagger = s; if (C.lib) renderNav(); });
  hs.on('tagged', (e) => toast(`TAGGED · ${e.newName.replace(/\.[^.]+$/, '')}`));
  try { if (localStorage.getItem('crateMode') === 'dj') setTimeout(() => { if (hasDJ()) setMode('dj'); }, 0); } catch {}
})();
