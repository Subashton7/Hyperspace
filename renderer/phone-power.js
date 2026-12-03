// JOBS on the phone (2026-11-30, "laptop power" round 1): the laptop does the work, the phone asks and watches.
//   CLIPBOARD  send text or a link to the laptop's clipboard (↗ OPEN: a link opens in the laptop's browser); GET brings
//              the laptop's clipboard here, only when tapped
//   DOWNLOAD   paste a link: the laptop saves the file into its Downloads
//   CONVERT    from a file's card in FILES (⚙ CONVERT): shrink a video, pull out its audio, resize pictures, photos → one PDF
//   JOBS       every job with progress and CANCEL; a finished one buzzes, shows a toast and puts a badge on MORE
// The laptop's side is src/phone-jobs.js. Nothing here is kept on the phone except the picked-files list (hs-m-: FORGET
// on the laptop wipes it). Alerts only while this page is open: nothing is pushed from outside.
(() => {
  const UI = window.PhoneUI;
  if (!UI?.addTab || !window.hs || hs.plain) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const toast = (m, bad) => UI.toast(m, bad);
  const VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi)$/i, IMAGE = /\.(jpe?g|png|webp|bmp|gif|tiff?|heic|heif)$/i;
  const PICK_KEY = 'hs-m-power-pick', PICK_MAX = 60;
  const newOp = () => `pw-${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('')}`;

  UI.addTab('jobs', '⧗', 'JOBS');
  const J = { list: [], known: new Map(), alerted: new Set(), base: false, badge: 0, picked: store.get(PICK_KEY, []), where: 'here', size: 1600, cur: null, ff: true };
  if (!Array.isArray(J.picked)) J.picked = [];

  // ---------------- talking to the laptop: never waits on a laptop that isn't there ----------------
  function need() {
    if (UI.up()) return true;
    toast('LAPTOP NOT CONNECTED · OPEN HYPERSPACE THERE', true); away(true);
    return false;
  }
  const why = (e) => (e?.net ? 'LAPTOP NOT REACHABLE' : /no such call/.test(e?.message || '') ? 'UPDATE HYPERSPACE ON THE LAPTOP TO GET JOBS' : String(e?.message || e).toUpperCase());
  // one tap = one request: the button rests until the laptop answers (or gives up), a retry can't start a job twice
  async function ask(btn, name, ...args) {
    if (!need() || btn?.disabled) return null;
    if (btn) btn.disabled = true;
    // (clipboard calls go without a one-time id, so the laptop never keeps their answer, and the clipboard text, in memory)
    try { return await (/^clip/.test(name) ? hs.call(name, ...args) : hs.callOp(newOp(), name, ...args)); } catch (e) { toast(why(e), true); return null; } finally { if (btn) btn.disabled = false; }
  }
  function away(on) { $('#pw-away').classList.toggle('hidden', !on); }

  // ---------------- the jobs list ----------------
  const STATE = { waiting: 'WAITING', running: 'WORKING', done: '✓ DONE', failed: '✕ FAILED', cancelled: 'CANCELLED' };
  function draw() {
    const box = $('#pw-jobs');
    if (!J.list.length) { box.innerHTML = '<div class="hint">nothing yet: jobs you start show here, with progress</div>'; return; }
    box.innerHTML = J.list.map((j) => {
      const live = !j.end, pct = j.pct != null ? Math.round(j.pct * 100) : null;
      const line = j.state === 'failed' ? j.error || 'failed' : j.note || '';
      return `<div class="pw-job s-${esc(j.state)}" data-id="${esc(j.id)}">
        <div class="pw-jt"><b>${esc(j.title)}</b><small>${STATE[j.state] || ''}${live && pct != null ? ` · ${pct}%` : ''}${line && line !== 'done' ? ` · ${esc(line)}` : ''}</small></div>
        ${live ? `<div class="pw-bar${pct == null ? ' wait' : ''}"><i style="width:${pct == null ? 30 : pct}%"></i></div>` : ''}
        <div class="pw-ja">${live ? '<button data-cancel>✕ CANCEL</button>' : ''}${j.state === 'done' && j.result ? '<button data-show>▦ SHOW IN FILES</button>' : ''}</div></div>`;
    }).join('');
  }
  // a job changed: alert when one this phone started or saw working is finished (once; also when the finish was missed
  // while the phone slept), keep the list in order, newest first
  function merge(j, quiet) {
    const prev = J.known.get(j.id);
    // (a quick job can finish before the answer that started it arrives: never put a finished job back to working)
    if (prev && prev.end && !j.end) return;
    J.known.set(j.id, j);
    const i = J.list.findIndex((x) => x.id === j.id);
    if (i >= 0) J.list[i] = j; else J.list.unshift(j);
    J.list.sort((a, b) => b.at - a.at);
    if (!quiet && j.end && j.state !== 'cancelled' && !J.alerted.has(j.id) && prev && !prev.end) alert(j);
    if (j.end) J.alerted.add(j.id);
  }
  function alert(j) {
    J.alerted.add(j.id);
    toast(`${j.state === 'done' ? '✓ DONE' : '✕ FAILED'} · ${j.title}`, j.state !== 'done');
    buzz();
    if (UI.tab() !== 'jobs' || document.hidden) { J.badge++; badge(); }
  }
  // a buzz where the phone allows one (Android vibrates; an iPhone gives its small tap only right after a touch)
  function buzz() { try { if (navigator.vibrate) navigator.vibrate([40, 60, 40]); else $('#haptic-l')?.click(); } catch {} }
  // the badge: on MORE (JOBS lives in its drawer) and on JOBS itself; the bar is rebuilt on a mode switch, so it is put back
  function badge() {
    for (const b of document.querySelectorAll('#tab-more, #tabs [data-tab="jobs"], #more-grid [data-tab="jobs"]')) {
      let i = b.querySelector('.pw-badge');
      if (!J.badge) { i?.remove(); continue; }
      if (!i) { i = document.createElement('i'); i.className = 'pw-badge'; b.appendChild(i); }
      i.textContent = J.badge > 9 ? '9+' : String(J.badge);
    }
  }
  // the laptop's list (on open, on reconnect, back in the app): finishes missed while the phone slept still alert
  let refreshing = null;
  function refresh() {
    if (!UI.up()) { away(true); return Promise.resolve(); }
    return refreshing || (refreshing = hs.call('jobsList').then((r) => {
      away(false);
      const ids = new Set(r.jobs.map((j) => j.id));
      J.list = J.list.filter((j) => ids.has(j.id)); // (cleared on the laptop or by another phone)
      for (const j of r.jobs.slice().reverse()) merge(j, !J.base);
      J.base = true; J.ff = r.ffmpeg;
      $('#pw-ff').textContent = r.ffmpeg ? '' : 'ffmpeg missing on the laptop';
      draw();
    }).catch((e) => { if (e?.net) away(true); else if (/no such call/.test(e?.message || '')) { $('#pw-jobs').innerHTML = '<div class="hint">update HYPERSPACE on the laptop to get JOBS</div>'; } })
      .finally(() => { refreshing = null; }));
  }
  hs.on('job', (j) => { if (!j || !j.id) return; merge(j); if (UI.tab() === 'jobs') draw(); });
  hs.on('link', (l) => { if (l?.connected) refresh(); });
  hs.on('wake', () => refresh());
  addEventListener('hs-up', (e) => { if (e.detail) refresh(); else away(true); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && UI.tab() === 'jobs' && J.badge) { J.badge = 0; badge(); } });

  $('#pw-jobs').addEventListener('click', async (e) => {
    const row = e.target.closest('.pw-job'); if (!row) return;
    const j = J.known.get(row.dataset.id); if (!j) return;
    if (e.target.closest('[data-cancel]')) { const r = await ask(e.target.closest('button'), 'jobCancel', j.id); if (r) { merge(r, true); draw(); } }
    else if (e.target.closest('[data-show]') && j.result) window.PhoneFiles?.show(j.result.root, j.result.rel);
  });
  $('#pw-clear').addEventListener('click', async (e) => { const r = await ask(e.currentTarget, 'jobsClear'); if (r) { J.list = J.list.filter((j) => !j.end); draw(); } });
  async function started(r, what) {
    if (!r) return;
    J.alerted.delete(r.id); merge(r, true); if (UI.tab() === 'jobs') draw();
    toast(`${what} · SEE JOBS`);
  }

  // ---------------- CLIPBOARD ----------------
  const clipBox = () => $('#pw-clip');
  $('#pw-send').addEventListener('click', async (e) => {
    const t = clipBox().value;
    if (!t.trim()) return toast('TYPE OR PASTE SOMETHING FIRST', true);
    if (await ask(e.currentTarget, 'clipSend', t, false)) { toast('ON THE LAPTOP CLIPBOARD'); $('#pw-clip-st').textContent = 'sent'; }
  });
  $('#pw-open').addEventListener('click', async (e) => {
    const t = clipBox().value.trim();
    if (!/^https?:\/\/\S+$/i.test(t)) return toast('ONLY ONE http(s) LINK OPENS ON THE LAPTOP', true);
    if (await ask(e.currentTarget, 'clipSend', t, true)) { toast('OPENED ON THE LAPTOP'); $('#pw-clip-st').textContent = 'opened'; }
  });
  $('#pw-get').addEventListener('click', async (e) => {
    const r = await ask(e.currentTarget, 'clipGet');
    if (!r) return;
    if (!r.text) { $('#pw-clip-st').textContent = 'laptop clipboard is empty'; return toast("THE LAPTOP'S CLIPBOARD HAS NO TEXT"); }
    clipBox().value = r.text;
    $('#pw-clip-st').textContent = r.cut ? 'from the laptop (cut short)' : 'from the laptop';
    // (copying onto the phone may need a fresh tap: over plain Tailscale the browser has no clipboard access at all)
    try { await navigator.clipboard.writeText(r.text); toast('COPIED FROM THE LAPTOP'); } catch { toast('HERE BELOW · TAP ⧉ COPY HERE'); }
  });
  $('#pw-copy').addEventListener('click', async () => {
    const box = clipBox();
    if (!box.value) return toast('NOTHING TO COPY', true);
    try { await navigator.clipboard.writeText(box.value); toast('COPIED'); }
    catch { box.focus(); box.select(); try { document.execCommand('copy'); toast('COPIED'); } catch { toast('SELECTED · USE COPY', true); } }
  });

  // ---------------- DOWNLOAD ON LAPTOP ----------------
  async function dl(e) {
    const u = $('#pw-url').value.trim();
    if (!/^https?:\/\/\S+$/i.test(u)) return toast('PASTE A LINK STARTING http:// OR https://', true);
    const r = await ask($('#pw-dl'), 'downloadStart', u);
    if (r) { $('#pw-url').value = ''; started(r, 'SAVING ON THE LAPTOP'); }
  }
  $('#pw-dl').addEventListener('click', dl);
  $('#pw-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dl(); } });

  // ---------------- CONVERT: the picked files (for one PDF, or many pictures at once) ----------------
  const savePick = () => store.set(PICK_KEY, J.picked);
  const segs = () => `<div class="h pw-sh">SAVE THE RESULT</div><div class="seg pw-seg" data-seg="where"><button data-v="here" class="${J.where === 'here' ? 'on' : ''}">NEXT TO IT</button><button data-v="downloads" class="${J.where === 'downloads' ? 'on' : ''}">DOWNLOADS</button></div>`;
  const sizes = () => `<div class="h pw-sh">LONGEST SIDE</div><div class="seg pw-seg" data-seg="size">${[1080, 1600, 2400].map((n) => `<button data-v="${n}" class="${J.size === n ? 'on' : ''}">${n} PX</button>`).join('')}</div>`;
  function drawPicked() {
    const box = $('#pw-picked'), n = J.picked.length;
    $('#pw-pick-clear').classList.toggle('hidden', !n);
    if (!n) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="h pw-sh">PICKED <em>${n} picture${n > 1 ? 's' : ''}</em></div>
      ${J.picked.map((p, i) => `<div class="pw-pick"><span>${i + 1}. ${esc(p.name)}</span><button data-unpick="${i}" aria-label="take it off">✕</button></div>`).join('')}
      ${segs()}${sizes()}
      <button class="pw-opt" data-do="pdf"><b>▤ MAKE ONE PDF</b><small>one picture per page, in this order</small></button>
      <button class="pw-opt" data-do="resize"><b>◩ RESIZE ALL</b><small>smaller copies, never bigger than they are</small></button>`;
  }
  function pick(items) {
    let added = 0;
    for (const it of items) {
      if (!it || !IMAGE.test(it.name || '') || J.picked.some((p) => p.root === it.root && p.rel === it.rel)) continue;
      if (J.picked.length >= PICK_MAX) { toast(`AT MOST ${PICK_MAX} PICTURES`, true); break; }
      J.picked.push({ root: it.root, rel: it.rel, name: it.name }); added++;
    }
    savePick(); drawPicked();
    if (added) toast(`PICKED ${J.picked.length} · MAKE THE PDF IN JOBS`);
    else if (items.length) toast('ALREADY PICKED');
    return added;
  }
  async function convert(kind, items, btn) {
    const r = await ask(btn, 'convertStart', kind, items.map(({ root, rel }) => ({ root, rel })), { where: J.where, size: J.size });
    if (!r) return false;
    started(r, { shrink: 'SHRINKING', audio: 'PULLING OUT THE AUDIO', resize: 'RESIZING', pdf: 'MAKING THE PDF' }[kind] || 'STARTED');
    return true;
  }
  // the seg rows (where / size) in the picked card and the sheet
  function segTap(e) {
    const b = e.target.closest('.pw-seg button'); if (!b) return false;
    const seg = b.parentElement.dataset.seg;
    if (seg === 'where') J.where = b.dataset.v; else J.size = +b.dataset.v;
    for (const s of document.querySelectorAll(`.pw-seg[data-seg="${seg}"] button`)) s.classList.toggle('on', s.dataset.v === b.dataset.v);
    return true;
  }
  $('#pw-picked').addEventListener('click', async (e) => {
    if (segTap(e)) return;
    const un = e.target.closest('[data-unpick]');
    if (un) { J.picked.splice(+un.dataset.unpick, 1); savePick(); return drawPicked(); }
    const d = e.target.closest('[data-do]');
    if (d && await convert(d.dataset.do, J.picked, d)) { J.picked = []; savePick(); drawPicked(); }
  });
  $('#pw-pick-clear').addEventListener('click', () => { J.picked = []; savePick(); drawPicked(); });
  $('#pw-files').addEventListener('click', () => UI.show('files'));

  // ---------------- CONVERT one file (its sheet, opened from FILES) ----------------
  function sheet(it) {
    J.cur = it;
    const v = VIDEO.test(it.name), img = IMAGE.test(it.name);
    $('#pw-s-name').textContent = it.name;
    $('#pw-s-body').innerHTML = !v && !img ? '<div class="hint">only videos and pictures can be converted</div>' : `${segs()}
      ${v ? `<button class="pw-opt" data-do="shrink"><b>▼ SHRINK VIDEO</b><small>a smaller MP4 for sending · up to 1280 px</small></button>
        <button class="pw-opt" data-do="audio"><b>♫ PULL OUT THE AUDIO</b><small>the sound as an MP3 (320k)</small></button>` : ''}
      ${img ? `${sizes()}<button class="pw-opt" data-do="resize"><b>◩ RESIZE</b><small>a smaller copy, never bigger than it is</small></button>
        <button class="pw-opt" data-do="pdf"><b>▤ MAKE A PDF</b><small>this picture on one page</small></button>
        <button class="pw-opt" data-do="pick"><b>＋ PICK FOR ONE PDF</b><small>pick more in FILES, then MAKE ONE PDF in JOBS (${J.picked.length} picked)</small></button>` : ''}`;
    $('#pw-sheet').classList.remove('hidden');
  }
  const closeSheet = () => { $('#pw-sheet').classList.add('hidden'); J.cur = null; };
  $('#pw-s-x').addEventListener('click', closeSheet);
  $('#pw-sheet').addEventListener('click', async (e) => {
    if (segTap(e)) return;
    const d = e.target.closest('[data-do]'); if (!d || !J.cur) return;
    if (d.dataset.do === 'pick') { pick([J.cur]); return closeSheet(); }
    if (await convert(d.dataset.do, [J.cur], d)) closeSheet();
  });

  // ---------------- ONE-TAP buttons (made on the laptop; src/phone-buttons.js) ----------------
  // The phone only ever sends a button's id. A first tap arms it ("TAP AGAIN"), the second presses it, so a stray
  // touch in a pocket can't lock or sleep the laptop. The last list seen is kept here (hs-m-: FORGET wipes it).
  const BTN_KEY = 'hs-m-buttons';
  J.btns = store.get(BTN_KEY, null);
  function drawBtns() {
    const box = $('#pw-btns'), st = $('#pw-btn-st'), b = J.btns;
    if (!b) { box.innerHTML = '<div class="hint">asking the laptop…</div>'; st.textContent = ''; return; }
    if (b.old) { box.innerHTML = '<div class="hint">update HYPERSPACE on the laptop to get ONE-TAP buttons</div>'; st.textContent = ''; return; }
    if (!b.on) { box.innerHTML = '<div class="sub fx-wrap">Off. Turn them on at the laptop: SETTINGS › GENERAL › PHONE ONE-TAP BUTTONS. They are made there too.</div>'; st.textContent = 'OFF'; return; }
    st.textContent = UI.up() ? 'TAP TWICE' : 'LAPTOP NOT CONNECTED';
    box.innerHTML = b.list.length ? b.list.map((x) => `<button class="pw-btn" data-btn="${esc(x.id)}" ${UI.up() ? '' : 'disabled'}><span>${esc(x.icon)}</span><b>${esc(x.label)}</b></button>`).join('')
      : '<div class="hint">no buttons yet: add them on the laptop</div>';
  }
  let btnsLoading = null;
  function loadBtns() {
    if (!UI.up()) { drawBtns(); return Promise.resolve(); }
    return btnsLoading || (btnsLoading = hs.call('buttonsList').then((r) => { J.btns = { on: !!r.on, list: Array.isArray(r.list) ? r.list : [] }; store.set(BTN_KEY, J.btns); })
      .catch((e) => { if (/no such call/.test(e?.message || '')) J.btns = { old: true }; })
      .finally(() => { btnsLoading = null; drawBtns(); }));
  }
  $('#pw-btns').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-btn]'); if (!b || b.disabled) return;
    if (!b.classList.contains('sure')) {
      for (const o of document.querySelectorAll('.pw-btn.sure')) o.classList.remove('sure');
      b.classList.add('sure'); b.dataset.was = b.querySelector('b').textContent; b.querySelector('b').textContent = 'TAP AGAIN';
      clearTimeout(b._t); b._t = setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.querySelector('b').textContent = b.dataset.was; } }, 3000);
      return;
    }
    clearTimeout(b._t); b.classList.remove('sure'); b.querySelector('b').textContent = b.dataset.was;
    const r = await ask(b, 'buttonRun', b.dataset.btn);
    if (r) started(r, `⚡ ${b.dataset.was}`);
    else loadBtns(); // (turned off or changed on the laptop meanwhile: show what is there now)
  });
  hs.on('link', (l) => { if (l?.connected && UI.tab() === 'jobs') loadBtns(); else drawBtns(); });
  addEventListener('hs-up', () => { if (UI.tab() === 'jobs') loadBtns(); });

  // ---------------- the tab ----------------
  addEventListener('hs-tab', (e) => {
    if (e.detail !== 'jobs') closeSheet();
    if (e.detail === 'jobs') { J.badge = 0; drawPicked(); draw(); refresh(); drawBtns(); loadBtns(); }
    badge(); // (the bar may have been rebuilt)
  });
  addEventListener('hs-refresh', (e) => { if (e.detail.tab === 'jobs') e.detail.wait.push(refresh(), loadBtns()); });
  window.PhonePower = { convert: sheet, pick, can: (it) => !!it && (VIDEO.test(it.name || '') || IMAGE.test(it.name || '')), image: (it) => !!it && IMAGE.test(it.name || '') };
  drawPicked();
  if (UI.tab() === 'jobs') { draw(); refresh(); drawBtns(); loadBtns(); } else setTimeout(refresh, 1500); // (the baseline: what is already running)
})();
