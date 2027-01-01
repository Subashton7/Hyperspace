// FILES on the phone: the laptop's Music, Documents, Downloads and Pictures folders (src/phone-files.js on the laptop).
// Browse, search every folder, open / play right here, SAVE TO PHONE, SHARE, PIN, and UPLOAD from the phone.
// Files stay on the laptop: nothing is copied to the phone unless you tap SAVE TO PHONE (or SHARE).
(() => {
  if (!window.hs) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const bytes = (b) => { if (b == null || isNaN(b)) return ''; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return `${b.toFixed(b >= 100 || !i ? 0 : 1)} ${u[i]}`; };
  const when = (t) => {
    if (!t) return '';
    const d = new Date(t), now = new Date(), days = Math.floor((now - d) / 864e5);
    if (now - d < 3600e3) return `${Math.max(1, Math.round((now - d) / 60e3))} min ago`;
    if (d.toDateString() === now.toDateString()) return `${Math.round((now - d) / 3600e3)} h ago`;
    if (days < 1) return 'yesterday';
    if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
  };
  let toastT;
  const toast = (m, bad) => { const t = $('#toast'); if (!t) return; t.textContent = m; t.className = `show${bad ? ' bad' : ''}`; clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, 2600); };
  const ICON = { dir: '▣', audio: '♫', image: '◩', video: '▶', pdf: '▤', text: '≡', file: '◇' };
  // a file's address: a ticket for just that file (asked for when its card opens), never the pairing key
  const TIX = new Map();
  async function ticket(it) {
    const k = `${it.root}|${it.rel}`, have = TIX.get(k);
    if (have && have.until > Date.now()) return have.t;
    const r = await (await fetch('/files/ticket', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HS-Key': hs.key() || '' }, body: JSON.stringify({ root: it.root, rel: it.rel }) })).json();
    if (!r.ok) throw new Error(r.error || 'not available');
    TIX.set(k, { t: r.t, until: Date.now() + 5 * 3600e3 });
    return r.t;
  }
  const raw = (it, dl) => `/files/raw/${it.t}/${encodeURIComponent(it.name)}${dl ? '?dl=1' : ''}`;

  const F = { on: false, view: { mode: 'home' }, roots: null, pins: [], cur: null, sort: 'az', items: [], filter: '', seen: new Map(), grid: false };
  const body = () => $('#fx-body');
  const rootName = (id) => F.roots?.find((r) => r.id === id)?.name || id.toUpperCase();
  // the FILES home kept on the phone for a fast open (starts with hs-m-: FORGET on the laptop wipes it)
  const HOME_KEY = 'hs-m-files-home';
  const readKept = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  F.grid = readKept('hs-m-files-grid') === true; // (GRID or LIST, remembered on this phone)
  const writeKept = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  function away(e) {
    const net = e && (e.net || /fetch|network|timeout|not paired/i.test(e.message || ''));
    body().innerHTML = `<div class="card"><div class="h">${net ? 'LAPTOP NOT CONNECTED' : 'COULDN\'T LOAD'}</div><div class="sub fx-wrap">${net ? 'FILES lives on the laptop: open HYPERSPACE there and join home Wi-Fi or Tailscale.' : /no such call/.test(e?.message || '') ? 'Update HYPERSPACE on the laptop to get FILES.' : esc(e?.message || '')}</div></div>`;
  }
  // PREVIEWS: pictures, videos and PDFs show a small picture instead of their icon; a folder shows its newest pictures
  // (from anywhere inside it), so you can see what is in there before opening it
  const PREVIEW = new Set(['image', 'video', 'pdf']);
  const thKey = (root, rel) => esc(`${root}|${rel}`);
  const row = (it, sub, hit) => {
    F.seen.set(`${it.root}|${it.rel}`, it);
    const th = !it.dir && PREVIEW.has(it.kind);
    const peek = it.dir && Array.isArray(it.peek) && it.peek.length ? `<span class="fx-peek">${it.peek.slice(0, 3).map((r) => `<i data-th="${thKey(it.root, r)}"></i>`).join('')}</span>` : '';
    return `<button class="fx-row" data-root="${esc(it.root)}" data-rel="${esc(it.rel)}" data-dir="${it.dir ? 1 : ''}">
      <span class="fx-i fx-${it.kind}${th ? ' fx-th' : ''}"${th ? ` data-th="${thKey(it.root, it.rel)}"` : ''}>${ICON[it.kind] || ICON.file}</span>
      <span class="fx-t"><b>${esc(it.name)}</b><small>${esc(sub)}</small>${hit ? snipHtml(hit) : ''}</span>${peek}<span class="fx-go">›</span></button>`;
  };
  // GRID view (a folder's pictures as tiles): files only; folders stay rows above them
  const cell = (it) => {
    F.seen.set(`${it.root}|${it.rel}`, it);
    const th = PREVIEW.has(it.kind);
    return `<button class="fx-row fx-cell" data-root="${esc(it.root)}" data-rel="${esc(it.rel)}" data-dir="">
      <i class="fx-ci fx-${it.kind}"${th ? ` data-th="${thKey(it.root, it.rel)}"` : ''}>${th ? '' : ICON[it.kind] || ICON.file}</i><small>${esc(it.name)}</small></button>`;
  };
  // the previews come from the laptop in small batches, only for what is on screen, and are kept for this visit
  const TH = new Map(); // "root|rel" → data: URL ('' = has none)
  const thWant = new Map(); // key → [elements]
  let thT = 0, thBusy = false;
  const thObs = 'IntersectionObserver' in window ? new IntersectionObserver((ents) => {
    for (const e of ents) if (e.isIntersecting) { thObs.unobserve(e.target); want(e.target); }
  }, { rootMargin: '300px 0px' }) : null;
  function paint(el, url) { if (url) { el.style.backgroundImage = `url("${url}")`; el.classList.add('has'); } }
  function want(el) {
    const k = el.dataset.th; if (!k) return;
    if (TH.has(k)) return paint(el, TH.get(k));
    if (!thWant.has(k)) thWant.set(k, []);
    thWant.get(k).push(el);
    clearTimeout(thT); thT = setTimeout(fetchThumbs, 60);
  }
  async function fetchThumbs() {
    if (thBusy || !thWant.size || !window.PhoneUI?.up?.()) return;
    thBusy = true;
    const keys = [...thWant.keys()].slice(0, 30);
    try {
      const items = keys.map((k) => { const i = k.indexOf('|'); return { root: k.slice(0, i), rel: k.slice(i + 1) }; });
      const r = await hs.call('filesThumbs', items, 160);
      for (const k of keys) {
        const url = typeof r?.[k] === 'string' && r[k].startsWith('data:image/jpeg;base64,') ? r[k] : '';
        TH.set(k, url);
        for (const el of thWant.get(k) || []) if (el.isConnected) paint(el, url);
        thWant.delete(k);
      }
      while (TH.size > 600) TH.delete(TH.keys().next().value);
    } catch { for (const k of keys) thWant.delete(k); } // (laptop away or not updated: the icons stay)
    thBusy = false;
    if (thWant.size) fetchThumbs();
  }
  // after anything is drawn: ask for the previews of what is (nearly) on screen
  function thumbs() {
    for (const el of body().querySelectorAll('[data-th]:not(.has)')) { if (thObs) thObs.observe(el); else want(el); }
  }
  new MutationObserver(() => { clearTimeout(thumbs.t); thumbs.t = setTimeout(thumbs, 30); }).observe(body(), { childList: true, subtree: true });
  const fileSub = (it, where) => [where, it.dir ? 'folder' : bytes(it.size), when(it.mtime)].filter(Boolean).join(' · ');

  // ---------- HOME: the four folders, recent, pinned ----------
  async function home(quiet) {
    F.view = { mode: 'home' }; $('#fx-crumb').textContent = '';
    if (!quiet) pushView();
    $('#fx-photo').classList.remove('hidden'); photoSum();
    $('#fx-q').placeholder = 'search every folder…';
    // FAST OPEN: the last FILES home seen on this phone shows at once (marked), the laptop's answer replaces it
    const saved = readKept(HOME_KEY);
    const live = body().querySelector('.fx-tile') && !body().querySelector('.stale-note');
    if (saved && saved.r && !live) paintHome(saved.r, saved.rec, saved.at);
    try {
      const r = await hs.call('filesRoots');
      if (F.view.mode !== 'home') return;
      paintHome(r, null, 0);
      if (!r.indexed) setTimeout(() => { if (F.on && F.view.mode === 'home') home(true); }, 6000); // (sizes come once the first count is done)
      const rec = await hs.call('filesRecent');
      if (F.view.mode !== 'home' || !$('#fx-recent')) return;
      paintRecent(rec.items);
      writeKept(HOME_KEY, { at: Date.now(), r: { roots: r.roots, pins: r.pins || [] }, rec: rec.items.slice(0, 8) });
    } catch (e) {
      if (F.view.mode !== 'home') return;
      if (!(saved && saved.r) || !body().querySelector('.stale-note')) return away(e);
      // (keep the saved copy up and say why it isn't live)
      body().querySelector('.stale-note').textContent = `AS OF ${new Date(saved.at).toLocaleString([], { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })} · LAPTOP NOT FOUND`;
    }
  }
  function paintHome(r, rec, at) {
    F.roots = r.roots; F.pins = r.pins || [];
    const tiles = r.roots.map((x) => `<button class="tile fx-tile" data-root="${esc(x.id)}" ${x.there ? '' : 'disabled'}>
        <div class="fx-ti">${esc(x.icon)}</div><div class="fx-tn">${esc(x.name)}</div>
        <div class="sub">${!x.there ? 'not on this laptop' : x.files != null ? `${x.files.toLocaleString()} files · ${bytes(x.bytes)}` : 'counting…'}</div></button>`).join('');
    const pins = F.pins.length ? `<div class="h fx-h">★ PINNED</div>${F.pins.map((p) => row(p, `${p.dir ? 'folder' : 'file'} · ${p.where}`)).join('')}` : '';
    const stale = at ? '<div class="stale-note">SAVED ON THIS PHONE · CHECKING THE LAPTOP…</div>' : '';
    body().innerHTML = `${stale}<div class="h fx-h">LAPTOP FOLDERS</div><div class="grid">${tiles}</div>
      <div class="h fx-h">RECENT ON LAPTOP <em>last 7 days</em></div><div id="fx-recent"><div class="hint">looking…</div></div>${pins}<div id="fx-trash"></div>`;
    if (rec) paintRecent(rec);
    if (!at) window.PhoneManage?.home?.(); // (RECENTLY DELETED: phone-manage.js)
  }
  function paintRecent(items) {
    $('#fx-recent').innerHTML = items.length ? items.slice(0, 8).map((it) => row(it, fileSub(it, rootName(it.root)))).join('') : '<div class="hint">nothing changed this week</div>';
  }

  // ---------- PHOTO BACKUP ----------
  // BACK UP PHOTOS: pick photos (Select All works), the laptop says which it already has, the rest go over one by one.
  // AUTO BACKUP: an iPhone Shortcut that does the same by itself whenever the phone starts charging.
  const PH = { busy: false };
  const ago = (t) => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60e3); return m < 2 ? 'just now' : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  async function photoSum() {
    if (PH.busy) return;
    try {
      const s = await hs.call('photosStatus'); PH.s = s;
      $('#fx-ph-sum').textContent = `${s.count.toLocaleString()} backed up · last ${ago(s.last)}`;
      $('#fx-ph-st').textContent = `Into ${s.folder} on the laptop, one folder per month. Each photo goes over once.`;
      $('#fx-ph-auto').textContent = s.auto ? 'SHORTCUT SETUP' : 'SET UP ONE-TAP BACKUP';
      $('#fx-ph-go').textContent = s.auto ? 'BACK UP PHOTOS' : 'BACK UP PHOTOS (SET UP ONCE)';
    } catch { $('#fx-photo').classList.add('hidden'); }
  }
  // BACK UP PHOTOS and CHECK MY PHOTOS are one flow (phone-photos.js): pick, the laptop looks at its disk, the missing ones go over,
  // the laptop looks again. BACK UP sends what is missing at once; CHECK shows the answer first.
  // ONE-TAP BACKUP (one button, no picking photos): a web page cannot read the photo
  // library, the iPhone's Shortcuts app can. So BACK UP PHOTOS starts the "HYPERSPACE backup" Shortcut (built once, steps below):
  // it asks the laptop since when (/files/photo/since), finds the photos added after that and sends them; no picker.
  // Coming back to this page, the laptop's count says how many arrived.
  const SC_NAME = 'HYPERSPACE backup', RUNKEY = 'hs-m-photo-tap';
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  async function oneTap() {
    let s = PH.s;
    try { s = PH.s = await hs.call('photosStatus'); } catch { if (!s) return toast('LAPTOP NOT CONNECTED', true); }
    if (!s.auto) { if (PhoneUI.tab() !== 'files') PhoneUI.show('files'); return autoSheet(false, true); }
    try { localStorage.setItem(RUNKEY, JSON.stringify({ at: Date.now(), count: s.count || 0 })); } catch {}
    // (Safari tab: Shortcuts comes back here when it is done. The home-screen app cannot be reopened by a link: you switch back.)
    const back = standalone() ? '' : `&x-success=${encodeURIComponent(`${location.origin}${location.pathname}?ph=done`)}&x-error=${encodeURIComponent(`${location.origin}${location.pathname}?ph=err`)}`;
    location.href = `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(SC_NAME)}${back}`;
  }
  // back from Shortcuts: watch the laptop's count for a little while and say what arrived
  let watching = false;
  async function afterTap() {
    let run; try { run = JSON.parse(localStorage.getItem(RUNKEY) || 'null'); } catch {}
    if (!run || watching || Date.now() - run.at > 30 * 60e3) return;
    watching = true;
    let last = -1, still = 0;
    for (let i = 0; i < 40 && still < 3; i++) {
      try { const s = PH.s = await hs.call('photosStatus'); const n = (s.count || 0) - run.count; if (n === last) still++; else { still = 0; last = n; } } catch {}
      await new Promise((r) => setTimeout(r, 3000));
    }
    try { localStorage.removeItem(RUNKEY); } catch {}
    watching = false; photoSum();
    if (last > 0) toast(`${last} NEW PHOTO${last === 1 ? '' : 'S'} BACKED UP`);
    else if (last === 0) toast(PH.s?.shortcutAt > run.at ? 'NOTHING NEW TO BACK UP' : 'THE SHORTCUT DID NOT REACH THE LAPTOP', !(PH.s?.shortcutAt > run.at));
    dispatchEvent(new Event('hs-photos-changed'));
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) afterTap(); });
  if (/[?&]ph=(done|err)/.test(location.search)) { history.replaceState(null, '', location.pathname + location.hash); setTimeout(afterTap, 800); }
  window.PhonePhotoTap = { run: oneTap, setup: () => { if (PhoneUI.tab() !== 'files') PhoneUI.show('files'); autoSheet(false, true); }, status: () => PH.s || null, refresh: async () => (PH.s = await hs.call('photosStatus')) };
  $('#fx-ph-go').addEventListener('click', oneTap);
  $('#fx-ph-check').addEventListener('click', () => window.PhonePhotos?.open(false));

  // AUTO BACKUP: make the backup-only key and show the Shortcut steps with the values to copy
  async function autoSheet(fresh, first) {
    const b = $('#fx-auto-b');
    $('#fx-auto').classList.remove('hidden');
    if (PH.s?.auto && !fresh) {
      const heard = PH.s.shortcutAt ? `The Shortcut last reached the laptop ${ago(PH.s.shortcutAt)}.` : 'The laptop has not heard from the Shortcut yet: run it once from the Shortcuts app to test it.';
      b.innerHTML = `<div class="sub fx-wrap">Set up since ${new Date(PH.s.autoAt).toLocaleDateString()}. ${heard}</div>
        <div class="fx-acts"><button class="ph-go" id="fx-auto-run">BACK UP NOW</button></div>
        <div class="fx-acts"><button id="fx-auto-new">NEW KEY + STEPS</button><button id="fx-auto-off">TURN OFF</button></div>`;
      return;
    }
    b.innerHTML = '<div class="hint">making a backup-only key…</div>';
    try {
      const [{ key }, info] = await Promise.all([hs.call('photoKeyNew'), fetch('/setup/info').then((r) => r.json()).catch(() => ({}))]);
      const t = info.tail, addr = t ? `${t.secure ? 'https' : 'http'}://${t.host}:${t.port}/files/photo` : `${location.origin}/files/photo`, since = `${addr}/since`;
      const cp = (id, v) => `<div class="fx-cp"><input readonly id="${id}" value="${esc(v)}"><button data-copy="${id}">COPY</button></div>`;
      b.innerHTML = `${first ? '<div class="fx-first">ONE-TIME SETUP · ABOUT 5 MINUTES · AFTER THIS, BACK UP PHOTOS IS ONE TAP</div>' : ''}
        <div class="sub fx-wrap">Build this once in the iPhone's <b>Shortcuts</b> app. Its key can only add photos.</div>
        <ol class="fx-steps">
          <li>Shortcuts › <b>+</b> › name it <b>${SC_NAME}</b> (exactly, so the button can find it).</li>
          <li>Add <b>Get Contents of URL</b>. URL:${cp('fx-c-since', since)}Tap <b>Show More</b> › Headers › <b>X-HS-Photo</b> =${cp('fx-c-key', key)}</li>
          <li>Add <b>Get Dates from Input</b> (it takes the answer above).</li>
          <li>Add <b>Find Photos</b> › <b>Add Filter</b> › <b>Date Added</b> · <b>is after</b> › tap the date › <b>Select Variable</b> › <b>Dates</b>. Sort by <b>Date Added</b>, <b>Oldest First</b>.</li>
          <li>Add <b>Repeat with Each</b> (it takes the photos).</li>
          <li>Inside the repeat, add <b>Get Contents of URL</b>. URL:${cp('fx-c-url', addr)}Show More › Method <b>POST</b> › Request Body <b>File</b> › <b>Repeat Item</b>.</li>
          <li>Headers, three of them:<br><b>X-HS-Photo</b> = the same key<br><b>X-HS-Name</b> = Repeat Item › <b>Name</b><br><b>X-HS-Taken</b> = Repeat Item › <b>Date Taken</b></li>
          <li>Run it once with ▶ and tap <b>Always Allow</b> when it asks.</li>
          <li>Optional: <b>Automation</b> › <b>+</b> › <b>Charger</b> › <b>Is Connected</b> › <b>Run Immediately</b> › <b>${SC_NAME}</b>, and it also runs by itself on the charger.</li>
        </ol>
        <div class="sub fx-wrap">Needs Tailscale on (or home Wi-Fi) and HYPERSPACE running on the laptop. Already backed-up photos are skipped. Older gaps: CHECK MY PHOTOS.</div>
        <div class="sub fx-wrap">If step 4 won't take <b>Dates</b>, pick <b>is in the last</b> · <b>7 days</b> instead.</div>
        <div class="sub fx-wrap">⚠ Making a new key stops the old one: put the new key in the Shortcut straight away, or the old Shortcut can lock this phone out of HYPERSPACE for 15 minutes.</div>`;
      photoSum();
    } catch (e) { b.innerHTML = `<div class="sub fx-wrap">${esc(e.message)}</div>`; }
  }
  $('#fx-ph-auto').addEventListener('click', () => autoSheet(false));
  $('#fx-auto-x').addEventListener('click', () => $('#fx-auto').classList.add('hidden'));
  $('#fx-auto').addEventListener('click', async (e) => {
    const c = e.target.closest('[data-copy]');
    if (c) { const v = $(`#${c.dataset.copy}`).value; try { await navigator.clipboard.writeText(v); toast('COPIED'); } catch { $(`#${c.dataset.copy}`).select(); } return; }
    if (e.target.closest('#fx-auto-new')) return autoSheet(true);
    if (e.target.closest('#fx-auto-run')) { $('#fx-auto').classList.add('hidden'); return oneTap(); }
    if (e.target.closest('#fx-auto-off')) { try { await hs.call('photoKeyOff'); toast('AUTO BACKUP OFF: THE SHORTCUT STOPS WORKING'); $('#fx-auto').classList.add('hidden'); photoSum(); } catch (err) { toast(err.message, true); } }
  });

  // ---------- inside a folder ----------
  async function open(root, rel, quiet) {
    $('#fx-photo').classList.add('hidden');
    F.view = { mode: 'dir', root, rel: rel || '' }; F.filter = ''; $('#fx-q').value = '';
    if (!quiet) pushView();
    $('#fx-q').placeholder = 'filter this folder…';
    crumb();
    body().innerHTML = '<div class="hint">opening…</div>';
    try {
      const r = await hs.call('filesList', root, rel || '', F.sort);
      if (F.view.mode !== 'dir' || F.view.root !== root || F.view.rel !== (rel || '')) return;
      F.items = r.items; F.total = r.total;
      drawDir();
    } catch (e) { away(e); }
    $('main').scrollTop = 0;
  }
  function crumb() {
    const v = F.view, ps = (v.rel || '').split('/').filter(Boolean);
    const bits = [`<button class="fx-back" data-back aria-label="Back">‹ BACK</button> <button data-cr="home">FILES</button>`, `<button data-cr="">${esc(rootName(v.root))}</button>`,
      ...ps.map((p, i) => `<button data-cr="${esc(ps.slice(0, i + 1).join('/'))}">${esc(p)}</button>`)];
    $('#fx-crumb').innerHTML = `${bits.join(' / ')} <button class="fx-sort" data-sort>${F.sort === 'new' ? 'NEWEST ▾' : 'A–Z ▾'}</button><button class="fx-sort fx-gridb" data-grid aria-label="${F.grid ? 'show as a list' : 'show as picture tiles'}">${F.grid ? '≡ LIST' : '▦ GRID'}</button>`
      + (window.PhoneManage ? '<span class="fx-tools"><button class="fx-sort" data-fm="select">☐ SELECT</button><button class="fx-sort" data-fm="add">＋ ADD</button></span>' : '');
  }
  function drawDir() {
    const f = F.filter.toLowerCase();
    const list = f ? F.items.filter((it) => it.name.toLowerCase().includes(f)) : F.items;
    // (a folder with pictures: pick them all at once for one PDF, in JOBS)
    const pics = window.PhonePower ? list.filter((it) => !it.dir && window.PhonePower.image(it)) : [];
    const pickAll = pics.length > 1 ? `<button class="td-chip pw-pickall" data-pickall>＋ PICK ALL ${Math.min(pics.length, 60)} PICTURES FOR ONE PDF</button>` : '';
    // GRID: folders as rows on top, the files as picture tiles under them
    const shown = list.slice(0, 400);
    const items = F.grid ? shown.filter((it) => it.dir).map((it) => row(it, fileSub(it))).join('') + `<div class="fx-grid">${shown.filter((it) => !it.dir).map(cell).join('')}</div>`
      : shown.map((it) => row(it, fileSub(it))).join('');
    body().innerHTML = list.length
      ? pickAll + items + (list.length > 400 ? `<div class="hint">showing 400 of ${list.length}: type to narrow it down</div>` : '') + (F.total > F.items.length ? `<div class="hint">this folder has ${F.total} items: the first ${F.items.length} are listed</div>` : '')
      : `<div class="hint">${f ? 'nothing here matches' : 'this folder is empty'}</div>`;
    window.PhoneManage?.drawn?.(); // (FILE MANAGEMENT: the ticks of what is picked)
  }

  // ---------- search every folder ----------
  let qT;
  async function search(q, quiet) {
    $('#fx-photo').classList.add('hidden');
    F.view = { mode: 'search', q }; $('#fx-crumb').innerHTML = '<button class="fx-back" data-back aria-label="Back">‹ BACK</button> <button data-cr="home">FILES</button> / SEARCH';
    if (!quiet) pushView();
    body().innerHTML = '<div class="hint">searching…</div>';
    const where = (it) => `${rootName(it.root)}${it.rel.includes('/') ? ' / ' + it.rel.split('/').slice(0, -1).join('/') : ''}`;
    try {
      // names (as before) and, at the same time, the words INSIDE documents and NOTES pages (src/phone-content.js)
      const [r, c] = await Promise.all([hs.call('filesSearch', q), hs.call('filesFind', q).catch((e) => ({ error: e }))]);
      if (F.view.mode !== 'search' || F.view.q !== q) return;
      const named = r.items.length ? `<div class="h fx-h">NAMES</div>${r.items.map((it) => row(it, fileSub(it, where(it)))).join('')}` : '';
      let inside = '';
      if (c.error) inside = /no such call/.test(c.error.message || '') ? '<div class="hint">update HYPERSPACE on the laptop to search inside files</div>' : '';
      else {
        const st = c.status || {};
        const sub = st.paused ? `paused: ${st.paused}` : !st.ready ? 'still reading the folders' : st.waiting ? `${st.files} read, ${st.waiting} to go` : `${st.files} documents`;
        inside = `<div class="h fx-h">INSIDE FILES <em>${esc(sub)}</em></div>` + (c.items.length
          ? c.items.map((it) => row(it, fileSub(it, where(it)), it)).join('') + (c.more ? '<div class="hint">more matches: add a word to narrow it down</div>' : '')
          : '<div class="hint">no document has all of those words</div>');
        if (c.notes.length || c.notesNote) {
          inside += `<div class="h fx-h">NOTES</div>` + (c.notes.length ? c.notes.map((n) => `<button class="fx-row" data-note="${esc(n.id)}">
            <span class="fx-i fx-text">✎</span><span class="fx-t"><b>${esc(n.title || 'untitled')}</b><small>${esc([n.notebook, n.updated && when(Date.parse(n.updated))].filter(Boolean).join(' · '))}</small>${snipHtml(n)}</span><span class="fx-go">›</span></button>`).join('')
            : '<div class="hint">NOTES is locked on the laptop</div>');
        }
      }
      const none = !c.error && !r.items.length && !(c.items || []).length && !(c.notes || []).length;
      body().innerHTML = none ? `<div class="hint">nothing found${c.status && !c.status.ready ? ' yet: the laptop is still reading the folders' : ''}</div>` : named + inside || `<div class="hint">nothing found${r.indexing ? ' yet: still counting the folders, try again in a moment' : ''}</div>`;
    } catch (e) { away(e); }
  }
  // a match's snippet: the text escaped first, then only the marked places wrapped (nothing from a file becomes page)
  function snipHtml(x) {
    const s = String(x.snip || ''), hits = Array.isArray(x.hits) ? x.hits : [];
    if (!s) return '';
    let out = '', at = 0;
    for (const [a, n] of hits) {
      if (!(a >= at) || !(n > 0) || a + n > s.length) continue;
      out += esc(s.slice(at, a)) + '<mark>' + esc(s.slice(a, a + n)) + '</mark>'; at = a + n;
    }
    return `<span class="fx-snip">${out + esc(s.slice(at))}</span>`;
  }

  // ---------- one file: preview + actions ----------
  async function sheet(it) {
    try { it = { ...it, t: await ticket(it) }; } catch (e) { return toast(String(e.message).toUpperCase(), true); }
    F.cur = it;
    const k = it.kind;
    $('#fx-s-kind').textContent = { audio: '♫ AUDIO', image: '◩ PICTURE', video: '▶ VIDEO', pdf: '▤ PDF', text: '≡ TEXT' }[k] || '◇ FILE';
    $('#fx-s-name').textContent = it.name;
    $('#fx-s-meta').textContent = `${[bytes(it.size), when(it.mtime) && `changed ${when(it.mtime)}`].filter(Boolean).join(' · ')} · on the laptop, not on this phone`;
    const pv = $('#fx-prev'); pv.innerHTML = ''; pv.className = 'fx-prev';
    if (k === 'image') pv.innerHTML = `<img src="${esc(raw(it))}" alt="">`;
    else if (k === 'audio') pv.innerHTML = `<audio controls playsinline preload="metadata" src="${esc(raw(it))}"></audio>`;
    else if (k === 'video') pv.innerHTML = `<video controls playsinline preload="metadata" src="${esc(raw(it))}"></video>`;
    else if (k === 'text') {
      pv.innerHTML = '<pre>loading…</pre>';
      fetch(raw(it), { headers: { Range: 'bytes=0-65535' } }).then((r) => r.text()).then((t) => { if (F.cur === it) $('pre', pv).textContent = t + (it.size > 65536 ? '\n\n… (tap OPEN for the rest)' : ''); }).catch(() => { $('pre', pv).textContent = "couldn't load it"; });
    } else { pv.classList.add('none'); pv.textContent = k === 'pdf' ? 'tap OPEN to read it' : 'no preview for this kind of file: SAVE TO PHONE to open it in another app'; }
    $('#fx-open').classList.toggle('hidden', !['pdf', 'image', 'video', 'text', 'audio'].includes(k));
    $('#fx-share').classList.toggle('hidden', !navigator.canShare);
    // JOBS (phone-power.js): convert this file on the laptop, or pick it for one PDF
    $('#fx-conv').classList.toggle('hidden', !window.PhonePower?.can(it));
    $('#fx-pickone').classList.toggle('hidden', !window.PhonePower?.image(it));
    window.PhoneManage?.card?.(it); // (RENAME, MOVE, DELETE, EDIT)
    const pinned = F.pins.some((p) => p.root === it.root && p.rel === it.rel);
    $('#fx-pin').textContent = pinned ? '★ UNPIN' : '★ PIN';
    $('#fx-sheet').classList.remove('hidden');
  }
  function closeSheet() { $('#fx-sheet').classList.add('hidden'); $('#fx-prev').innerHTML = ''; F.cur = null; }
  $('#fx-s-x').addEventListener('click', closeSheet);
  $('#fx-open').addEventListener('click', () => { if (F.cur) window.open(raw(F.cur), '_blank', 'noopener'); });
  $('#fx-save').addEventListener('click', () => {
    if (!F.cur) return;
    const a = document.createElement('a'); a.href = raw(F.cur, true); a.download = F.cur.name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    toast('SAVING TO PHONE…');
  });
  $('#fx-share').addEventListener('click', async () => {
    const it = F.cur; if (!it) return;
    if (it.size > 150 * 1024 * 1024) return toast('TOO BIG TO SHARE: USE SAVE TO PHONE', true);
    try {
      toast('GETTING IT FROM THE LAPTOP…');
      const r = await fetch(raw(it)); if (!r.ok) throw new Error('not found');
      const file = new File([await r.blob()], it.name, { type: r.headers.get('Content-Type') || 'application/octet-stream' });
      if (navigator.canShare && !navigator.canShare({ files: [file] })) throw new Error("this phone can't share that kind of file");
      await navigator.share({ files: [file] });
    } catch (e) { if (e.name !== 'AbortError') toast(String(e.message || e).toUpperCase(), true); }
  });
  $('#fx-conv').addEventListener('click', () => { const it = F.cur; if (!it) return; closeSheet(); window.PhonePower?.convert(it); });
  $('#fx-pickone').addEventListener('click', () => { const it = F.cur; if (it) window.PhonePower?.pick([it]); });
  $('#fx-pin').addEventListener('click', async () => {
    const it = F.cur; if (!it) return;
    const on = !F.pins.some((p) => p.root === it.root && p.rel === it.rel);
    try { await hs.call('filesPin', it.root, it.rel, on); toast(on ? 'PINNED' : 'UNPINNED'); if (on) F.pins.unshift({ ...it }); else F.pins = F.pins.filter((p) => !(p.root === it.root && p.rel === it.rel)); $('#fx-pin').textContent = on ? '★ UNPIN' : '★ PIN'; }
    catch (e) { toast(e.message, true); }
  });

  // ---------- UPLOAD from the phone ----------
  $('#fx-up').addEventListener('click', () => $('#fx-pick').click());
  $('#fx-pick').addEventListener('change', async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    // into the folder you're in; from the main screen, into Downloads
    const root = F.view.mode === 'dir' ? F.view.root : 'downloads', rel = F.view.mode === 'dir' ? F.view.rel : '';
    let n = 0;
    for (const f of files) {
      toast(`UPLOADING ${n + 1} OF ${files.length}…`);
      try {
        const r = await fetch(`/files/upload?root=${encodeURIComponent(root)}&rel=${encodeURIComponent(rel)}&name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'X-HS-Key': hs.key() || '', 'Content-Type': 'application/octet-stream' }, body: f });
        const j = await r.json(); if (!j.ok) throw new Error(j.error || 'upload failed');
        n++;
      } catch (err) { toast(`${f.name}: ${err.message}`.toUpperCase(), true); return; }
    }
    toast(`UPLOADED ${n} TO ${rootName(root)}${rel ? ' / ' + rel.split('/').pop().toUpperCase() : ''}`);
    if (F.view.mode === 'dir') open(F.view.root, F.view.rel, true); else home(true);
  });

  // ---------- BACK: the ‹ BACK button and the phone's own Back (swipe from the left edge on an iPhone) ----------
  // Every folder or search opened in FILES is one step back. Back from a folder goes to where you were before; past
  // the first one, to the FILES home; from the home, the phone's Back does what it always did.
  // (Sheets on top, like a file's card, close first: phone-mobile.js handles those.)
  const NAV = { stack: [], n: 0 }; // [{ id, view }], the newest last; each has its own history entry
  const sameView = (a, b) => a && b && a.mode === b.mode && a.root === b.root && a.rel === b.rel && a.q === b.q;
  function pushView() {
    if (!F.on) return;
    const top = NAV.stack[NAV.stack.length - 1], v = { ...F.view };
    if (top && sameView(top.view, v)) return;
    // (typing a search changes it letter by letter: one step, not one per letter)
    if (top && top.view.mode === 'search' && v.mode === 'search' && history.state?.hsFx === top.id) { top.view = v; return; }
    const id = `fx${++NAV.n}`;
    NAV.stack.push({ id, view: v });
    try { history.pushState({ hsFx: id }, ''); } catch {}
  }
  function showView(v) {
    if (v.mode === 'dir') return open(v.root, v.rel, true);
    if (v.mode === 'search') { $('#fx-q').value = v.q; return search(v.q, true); }
    $('#fx-q').value = ''; return home(true);
  }
  function goBack() {
    const top = NAV.stack[NAV.stack.length - 1];
    if (top && history.state?.hsFx === top.id) { try { history.back(); return; } catch {} }
    // (no step of ours to go back to: one level up)
    if (F.view.mode === 'dir') { const ps = F.view.rel.split('/').filter(Boolean); if (ps.length) return open(F.view.root, ps.slice(0, -1).join('/')); }
    $('#fx-q').value = ''; return home();
  }
  window.addEventListener('popstate', () => {
    const s = history.state, top = NAV.stack[NAV.stack.length - 1];
    if (s && s.hsFx && top && s.hsFx === top.id) return; // (something on top of FILES closed: FILES stays where it is)
    if (s && s.hsSub) return; // (a sheet's own step: phone-mobile.js looks after those)
    const i = s && s.hsFx ? NAV.stack.findIndex((x) => x.id === s.hsFx) : -1;
    if (i >= 0) { NAV.stack.length = i + 1; if (F.on) showView(NAV.stack[i].view); return; }
    // back past the first FILES step: the FILES home
    NAV.stack = [];
    if (F.on && F.view.mode !== 'home') showView({ mode: 'home' });
  });

  // ---------- taps ----------
  $('[data-page="files"]').addEventListener('click', (e) => {
    const t = e.target.closest('.fx-tile, .fx-row, [data-back], [data-cr], [data-sort], [data-grid], [data-pickall], [data-fm]');
    if (!t) return;
    if (window.PhoneManage?.tap?.(t)) return; // (FILE MANAGEMENT: SELECT mode ticks instead of opening; its buttons)
    if (t.dataset.note) return window.PhoneUI?.openNote?.(t.dataset.note); // (a NOTES page from SEARCH INSIDE FILES)
    if (t.matches('[data-pickall]')) { const f = F.filter.toLowerCase(); return window.PhonePower?.pick(F.items.filter((it) => !it.dir && window.PhonePower.image(it) && (!f || it.name.toLowerCase().includes(f))).slice(0, 60)); }
    if (t.matches('[data-grid]')) { F.grid = !F.grid; writeKept('hs-m-files-grid', F.grid); crumb(); return drawDir(); }
    if (t.matches('[data-back]')) return goBack();
    if (t.matches('[data-sort]')) { F.sort = F.sort === 'new' ? 'az' : 'new'; return open(F.view.root, F.view.rel, true); }
    if (t.matches('[data-cr]')) { const c = t.dataset.cr; $('#fx-q').value = ''; return c === 'home' ? home() : open(F.view.root, c); }
    if (t.matches('.fx-tile')) return open(t.dataset.root, '');
    const root = t.dataset.root, rel = t.dataset.rel;
    if (rel == null) return; // (a plain line in the list, not a file)
    if (t.dataset.dir) return open(root, rel);
    const it = F.seen.get(`${root}|${rel}`) || null;
    if (it && !it.dir && it.size != null) return sheet(it);
    // (recent / search / pinned rows: ask the folder for the full details)
    const parent = rel.split('/').slice(0, -1).join('/'), name = rel.split('/').pop();
    hs.call('filesList', root, parent).then((r) => { const x = r.items.find((i) => i.name === name); if (x) sheet(x); else toast('NOT THERE ANY MORE', true); }).catch((err) => toast(err.message, true));
  });
  $('#fx-q').addEventListener('input', (e) => {
    const q = e.target.value.trim();
    clearTimeout(qT);
    if (F.view.mode === 'dir') { F.filter = q; return drawDir(); }
    qT = setTimeout(() => (q.length >= 2 ? search(q) : home()), 300);
  });

  addEventListener('hs-tab', (e) => {
    F.on = e.detail === 'files';
    if (!F.on) { closeSheet(); $('#fx-auto').classList.add('hidden'); return; }
    if (F.view.mode === 'dir') open(F.view.root, F.view.rel, true); else if (F.view.mode === 'search') search(F.view.q, true); else home(true);
  });
  // pull to refresh (phone-thumb.js): the folder, search or home showing, asked again
  addEventListener('hs-refresh', (e) => {
    if (e.detail.tab !== 'files') return;
    e.detail.wait.push(F.view.mode === 'dir' ? open(F.view.root, F.view.rel, true) : F.view.mode === 'search' ? search(F.view.q, true) : home(true));
  });
  // a finished job's result (phone-power.js SHOW IN FILES): open its folder, then its card
  window.PhoneFiles = {
    async show(root, rel) {
      window.PhoneUI?.show('files');
      const ps = String(rel || '').split('/'), name = ps.pop();
      await open(root, ps.join('/'));
      const x = F.view.mode === 'dir' && F.view.root === root ? F.items.find((i) => i.name === name) : null;
      if (x && x.dir) open(root, x.rel); else if (x) sheet(x); else toast('NOT THERE ANY MORE (MOVED OR DELETED ON THE LAPTOP?)', true);
    },
    // for FILE MANAGEMENT (phone-manage.js): what is showing, and drawing it again after a change
    view: () => ({ ...F.view }),
    item: (root, rel) => F.seen.get(`${root}|${rel}`) || null,
    shown: () => { const f = F.filter.toLowerCase(); return (f ? F.items.filter((it) => it.name.toLowerCase().includes(f)) : F.items).slice(0, 400); },
    cur: () => F.cur,
    closeCard: closeSheet,
    rootName,
    roots: () => F.roots,
    reload: () => (F.view.mode === 'dir' ? open(F.view.root, F.view.rel, true) : F.view.mode === 'search' ? search(F.view.q, true) : home(true)),
    // (an item that moved or went: its old address and details are dropped)
    forget: (root, rel) => { for (const k of [...F.seen.keys()]) if (k === `${root}|${rel}` || k.startsWith(`${root}|${rel}/`)) F.seen.delete(k); for (const k of [...TIX.keys()]) if (k === `${root}|${rel}` || k.startsWith(`${root}|${rel}/`)) TIX.delete(k); },
    on: () => F.on,
  };
  // (phone.js may have opened FILES before this script loaded)
  if ($('[data-page="files"]').classList.contains('on')) { F.on = true; home(true); }
})();
