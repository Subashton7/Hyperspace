// CHECK MY PHOTOS: the phone-side of "make sure my photos are on the laptop" (and on to the backup drive).
// HARD LIMIT, said in the page too: a web page on an iPhone cannot read the photo library by itself. You pick (SELECT ALL) and
// ONLY WHAT YOU PICKED is checked. Nothing here ever says "all your photos".
// Flow: pick > the laptop looks at its disk for each one (batches of 300, progress) > "all N you picked are on the laptop" or
// "37 missing: BACK THEM UP" > they go over one at a time > the laptop looks at its disk again and the answer is the second look.
// Three answers per photo (src/phone-photocheck.js): THERE (file on disk, same size) / PROBABLY (iOS may hand over a converted
// copy: HEIC to JPEG; same name, same month, cannot be proven, not sent again by default) / MISSING.
// Resume: a File chosen from the photo library does not survive the page being closed, so "resumable" means: every photo goes
// over on its own, a lost laptop pauses the run and it carries on by itself when the laptop is back (also when the screen
// wakes), and after a restart you pick again: only what is still missing is sent (nothing is ever sent twice).
// The page needs no extra permission and no secret: it uses the pairing key like every other call.
(() => {
  const UI = window.PhoneUI;
  if (!UI || !window.hs || hs.plain) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const LAST = 'hs-m-photo-last', RUN = 'hs-m-photo-run', STATUS = 'hs-m-photo-status', COUNT = 'hs-m-photo-iphone';
  const bytes = (b) => { if (b == null || isNaN(b)) return '—'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; b = +b; while (b >= 1024 && i < 4) { b /= 1024; i++; } return `${b.toFixed(b >= 100 || !i ? 0 : 1)} ${u[i]}`; };
  const n0 = (n) => Number(n || 0).toLocaleString('en-US');
  const ago = (t) => { if (!t) return 'never'; const m = Math.max(0, Math.round((Date.now() - t) / 60e3)); return m < 2 ? 'just now' : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const sheet = $('#ph-sheet'), body = $('#ph-b'), pick = $('#ph-pick');
  if (!sheet || !body || !pick) return;

  // ------------------------------------------------------------------ the status card (home pages + FILES)
  let status = store.get(STATUS, null); // { at, s }
  function driveLine(s, compact) {
    const d = s && s.drive;
    if (!d) return '';
    const when = new Date(d.at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const age = d.days <= 0 ? 'today' : d.days === 1 ? 'yesterday' : `${d.days} days ago`;
    const stale = d.days >= 14 ? ' It has been a while.' : '';
    const news = d.newer == null ? '' : d.newer === 0 ? ' No photos have arrived since.' : ` ${n0(d.newer)} photo${d.newer === 1 ? '' : 's'} newer than that backup: plug in the drive and run Back Up Laptop.`;
    return `<div class="ph-drive${d.newer > 0 || d.days >= 14 ? ' warn' : ''}">DRIVE · last good backup ${esc(when)} (${esc(age)}).${esc(stale)}${esc(news)}</div>`;
  }
  function lastLine() {
    const l = store.get(LAST, null);
    if (!l) return '<div class="hint">Not checked yet. Tap the button, pick your photos, and the laptop tells you which ones it does not have.</div>';
    const parts = [`${n0(l.picked)} picked`, l.missing ? `${n0(l.missing)} still missing` : 'none missing'];
    if (l.likely) parts.push(`${n0(l.likely)} probably there`);
    return `<div class="ph-last${l.missing ? ' warn' : ''}">LAST CHECK ${esc(ago(l.at))}: ${esc(parts.join(' · '))}${l.missing ? '' : ' · all found by name and size'}</div>`;
  }
  function cardHtml() {
    const s = status && status.s;
    return `<div class="h">PHOTOS <em>${s ? `${n0(s.count)} on the laptop` : ''}</em></div>${lastLine()}
      <button class="ph-go" data-ph="check">CHECK MY PHOTOS</button>${driveLine(s)}
      ${status && !UI.up() ? `<div class="hint">as of ${esc(ago(status.at))} · laptop away</div>` : ''}`;
  }
  const cards = [];
  function ensureCards() {
    for (const [sel, id] of [['#home', 'ph-home-a'], ['#vitals', 'ph-home-b']]) {
      const at = $(sel); if (!at || $(`#${id}`)) continue;
      const c = document.createElement('div'); c.className = 'card ph-card'; c.id = id; at.after(c); cards.push(c); // (under the tiles: the one-tap button is on HOME)
    }
    cards.forEach((c) => { c.innerHTML = cardHtml(); });
    const fx = $('#fx-ph-last'); if (fx) fx.innerHTML = `${lastLine()}${driveLine(status && status.s)}`;
  }
  async function refreshStatus() {
    try { const s = await hs.call('photosStatus'); status = { at: Date.now(), s }; store.set(STATUS, status); } catch {}
    ensureCards();
  }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-ph="check"]')) open(false); });
  addEventListener('hs-tab', (e) => { if (['home', 'phone', 'files', 'laptop'].includes(e.detail)) { ensureCards(); refreshStatus(); } });
  addEventListener('hs-up', () => refreshStatus());
  addEventListener('hs-refresh', (e) => { if (['home', 'phone', 'files'].includes(e.detail.tab)) e.detail.wait.push(refreshStatus()); });
  ensureCards();

  // ------------------------------------------------------------------ the flow
  const P = { stage: 'intro', files: [], codes: null, auto: false, done: 0, total: 0, sent: 0, failed: 0, paused: '', cancel: false, running: false, sendLikely: false, note: '', verify: null, wake: null };
  const isOpen = () => !sheet.classList.contains('hidden');
  function open(auto) {
    if (P.running) { sheet.classList.remove('hidden'); draw(); return; }
    Object.assign(P, { stage: 'intro', files: [], codes: null, auto: !!auto, done: 0, total: 0, sent: 0, failed: 0, paused: '', cancel: false, sendLikely: false, note: '', verify: null });
    sheet.classList.remove('hidden'); draw();
    refreshStatus();
  }
  function close() { sheet.classList.add('hidden'); }
  $('#ph-x').addEventListener('click', () => { if (P.running && P.stage !== 'done') { P.cancel = true; } close(); });
  window.PhonePhotos = { open, state: () => P };

  const bar = (p) => `<div class="fx-ph-bar"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></div>`;
  const counts = () => { const c = { 0: 0, 1: 0, 2: 0 }; if (P.codes) for (const v of P.codes) if (v in c) c[v]++; return c; };
  const SCOPE = 'This checks the photos you pick, not your whole library: a web page on an iPhone cannot see the library on its own.';

  function draw() {
    const c = counts(), N = P.files.length, run = store.get(RUN, null);
    let h = '';
    if (P.stage === 'intro') {
      const typed = store.get(COUNT, '');
      h = `${run && run.left ? `<div class="card warn"><div class="sub nt-wrap">A backup was interrupted ${esc(ago(run.at))} with ${n0(run.left)} photo${run.left === 1 ? '' : 's'} still to send. Pick again (SELECT ALL): only what is missing is sent, nothing twice.</div></div>` : ''}
        <ol class="ph-steps"><li>Tap <b>PICK PHOTOS</b>.</li><li>On the next screen tap <b>Select</b> (top right), then <b>Select All</b>, then <b>Done</b>.</li><li>The laptop looks at its own disk for each one.</li></ol>
        <div class="hint">${esc(SCOPE)} Pick them all to check them all.</div>
        <div class="btns big"><button class="ph-go" id="ph-pickgo">PICK PHOTOS</button></div>
        <div class="ph-count"><label for="ph-iphone">Photos on this iPhone (optional, from Photos > Library)</label><input id="ph-iphone" type="number" inputmode="numeric" min="0" max="1000000" value="${esc(typed)}" placeholder="e.g. 8120"></div>
        ${driveLine(status && status.s)}`;
    } else if (P.stage === 'checking' || P.stage === 'verifying') {
      h = `<div class="card"><div class="h">${P.stage === 'verifying' ? 'LOOKING AT THE LAPTOP\'S DISK AGAIN' : 'CHECKING WITH THE LAPTOP'} <em>${n0(P.done)} of ${n0(P.total)}</em></div>${bar(P.total ? P.done / P.total * 100 : 0)}
        <div class="sub nt-wrap">${esc(P.paused || (P.stage === 'verifying' ? 'making sure each photo really is there, with the right size' : 'looking for each photo on the laptop\'s disk'))}</div></div>
        <div class="btns"><button id="ph-cancel">STOP</button></div>`;
    } else if (P.stage === 'result') {
      const likely = c[1], miss = c[2], there = c[0];
      const ph = store.get(COUNT, ''); const lf = status && status.s && status.s.laptopFiles;
      h = `<div class="card ${miss ? 'warn' : 'good'}"><div class="ph-big">${miss ? `${n0(miss)} MISSING` : likely ? 'NOTHING MISSING' : '✓ ALL FOUND'}</div>
        <div class="sub nt-wrap">${miss ? `${n0(miss)} of the ${n0(N)} you picked have no file of that name and size on the laptop yet.` : likely ? `All ${n0(N)} you picked are accounted for; ${n0(likely)} only probably.` : `All ${n0(N)} you picked have a file of the same name and the same size on the laptop. The laptop looked at its disk. It compares name and size, not the picture itself, so it cannot prove two files are identical.`}</div>
        ${[['FOUND BY NAME + SIZE', there, ''], ['PROBABLY THERE', likely, ''], ['MISSING', miss, miss ? 'bad' : '']].map(([k, v, cl]) => `<div class="nt-kv ${cl}"><span>${k}</span><b>${n0(v)}</b></div>`).join('')}</div>
        ${likely ? `<div class="hint">PROBABLY THERE: the iPhone sometimes hands a web page a converted copy (HEIC turned into JPEG) of a photo that was saved as it was. The name and month match a backed-up file, but it cannot be proven they are the same picture, so these are not sent again.</div>` : ''}
        ${ph && ph > 0 ? `<div class="hint">You said ${n0(ph)} photos are on the iPhone. You picked ${n0(N)}${+ph > N ? `: ${n0(+ph - N)} were not picked, so they were not checked` : ''}.${lf != null ? ` The backup folder on the laptop holds ${n0(lf)} files.` : ''}</div>` : ''}
        <div class="hint">${esc(SCOPE)}</div>
        <div class="btns big">${miss ? `<button class="ph-go" id="ph-send">BACK THEM UP (${n0(miss)})</button>` : ''}</div>
        ${likely ? `<div class="btns"><button id="ph-sendlikely">SEND THE ${n0(likely)} PROBABLES TOO</button></div>` : ''}
        <div class="btns"><button id="ph-again">CHECK AGAIN</button></div>${driveLine(status && status.s)}`;
    } else if (P.stage === 'sending') {
      h = `<div class="card"><div class="h">SENDING <em>${n0(P.done)} of ${n0(P.total)}</em></div>${bar(P.total ? P.done / P.total * 100 : 0)}
        <div class="sub nt-wrap">${esc(P.paused || P.note || 'one at a time: keep this page open')}</div></div>
        ${P.failed ? `<div class="hint">${n0(P.failed)} could not go: they stay on the list.</div>` : ''}<div class="btns"><button id="ph-cancel">STOP</button></div>`;
    } else if (P.stage === 'done') {
      const v = P.verify || { ok: 0, bad: 0 }, left = c[2], likely = c[1];
      h = `<div class="card ${left ? 'warn' : 'good'}"><div class="ph-big">${left ? `${n0(left)} STILL MISSING` : '✓ VERIFIED'}</div>
        <div class="sub nt-wrap">${left ? `${n0(P.sent)} sent. The laptop looked at its disk again: ${n0(left)} did not arrive.` : `${n0(P.sent)} sent. The laptop looked at its disk again: all ${n0(N)} you picked are there, file sizes right.`}</div>
        ${[['FOUND BY NAME + SIZE', c[0], ''], ['PROBABLY THERE', likely, ''], ['STILL MISSING', left, left ? 'bad' : '']].map(([k, x, cl]) => `<div class="nt-kv ${cl}"><span>${k}</span><b>${n0(x)}</b></div>`).join('')}</div>
        <div class="hint">${esc(SCOPE)} From there the photos go to the backup drive the next time you run Back Up Laptop.</div>
        <div class="btns big">${left ? `<button class="ph-go" id="ph-send">TRY THE ${n0(left)} AGAIN</button>` : ''}</div>
        <div class="btns"><button id="ph-close2">DONE</button></div>${driveLine(status && status.s)}`;
    }
    body.innerHTML = h;
  }
  body.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.id === 'ph-pickgo') pick.click();
    else if (t.id === 'ph-send') send(false);
    else if (t.id === 'ph-sendlikely') send(true);
    else if (t.id === 'ph-again') { Object.assign(P, { stage: 'intro', files: [], codes: null }); draw(); }
    else if (t.id === 'ph-cancel') { P.cancel = true; P.paused = 'stopping…'; draw(); }
    else if (t.id === 'ph-close2') close();
  });
  body.addEventListener('input', (e) => { if (e.target.id === 'ph-iphone') store.set(COUNT, e.target.value.replace(/\D/g, '').slice(0, 7)); });
  pick.addEventListener('change', () => {
    const files = [...pick.files]; pick.value = '';
    if (!files.length || P.running) return;
    P.files = files; run1(files);
  });

  // a call that waits out a lost laptop instead of failing: it tries again when the laptop is back (or every few seconds)
  async function sturdy(fn, what) {
    for (let tries = 0; ; tries++) {
      if (P.cancel) throw Object.assign(new Error('stopped'), { stop: true });
      try { P.paused = ''; return await fn(); } catch (e) {
        if (!e.net && !/laptop not reachable|fetch|network|load failed|failed to fetch/i.test(e.message)) throw e;
        P.paused = `lost the laptop: carrying on by itself when it is back (${what})`; if (isOpen()) draw();
        await Promise.race([wait(4000), new Promise((r) => addEventListener('hs-up', r, { once: true }))]);
      }
    }
  }
  const batchSize = () => Math.min(300, (status && status.s && status.s.batch) || 300);
  async function checkList(list, onStep) {
    const out = new Uint8Array(list.length), B = batchSize();
    for (let i = 0; i < list.length; i += B) {
      const part = list.slice(i, i + B);
      const r = await sturdy(() => hs.call('photosCheck', part.map((f) => [String(f.name || '').slice(0, 250), f.size, f.lastModified || 0])), 'checking');
      if (!r || typeof r.r !== 'string' || r.r.length !== part.length) throw new Error('the laptop answered something unexpected');
      for (let k = 0; k < part.length; k++) out[i + k] = r.r.charCodeAt(k) - 48;
      onStep(Math.min(list.length, i + B));
    }
    return out;
  }
  async function run1(files) {
    P.running = true; P.cancel = false; P.stage = 'checking'; P.done = 0; P.total = files.length; draw();
    try {
      P.codes = await checkList(files, (d) => { P.done = d; draw(); });
      P.stage = 'result'; save(); draw();
      if (P.auto && counts()[2]) send(false);
    } catch (e) { P.stage = 'intro'; P.note = e.stop ? '' : e.message; body.innerHTML = `<div class="card warn"><div class="sub nt-wrap">${esc(e.stop ? 'Stopped.' : `Could not check: ${e.message}`)}</div></div>`; setTimeout(draw, 2500); }
    P.running = false;
  }
  function save() {
    const c = counts();
    store.set(LAST, { at: Date.now(), picked: P.files.length, there: c[0], likely: c[1], missing: c[2] });
    ensureCards(); refreshStatus();
  }

  // send what is missing, one at a time; then look at the laptop's disk again
  async function send(withLikely) {
    if (P.running) return;
    const todo = []; P.codes.forEach((v, i) => { if (v === 2 || (withLikely && v === 1)) todo.push(i); });
    if (!todo.length) return;
    P.running = true; P.cancel = false; P.stage = 'sending'; P.done = 0; P.total = todo.length; P.sent = 0; P.failed = 0; draw();
    try { P.wake = await navigator.wakeLock?.request('screen'); } catch { P.wake = null; } // (keeps the screen on while it runs, where the phone allows)
    const total = todo.reduce((a, i) => a + P.files[i].size, 0) || 1; let doneB = 0;
    store.set(RUN, { at: Date.now(), left: todo.length });
    try {
      for (let k = 0; k < todo.length; k++) {
        if (P.cancel) break;
        const f = P.files[todo[k]];
        P.note = `${k + 1} of ${todo.length} · ${bytes(total - doneB)} to go`; draw();
        let r = null;
        for (let tries = 0; tries < 8 && !r; tries++) {
          try {
            r = await sturdy(async () => {
              let resp; try { resp = await fetch('/files/photo', { method: 'POST', body: f, headers: { 'X-HS-Key': hs.key() || '', 'Content-Type': f.type || 'application/octet-stream', 'X-HS-Name': encodeURIComponent(f.name), 'X-HS-Taken': String(f.lastModified || '') } }); } catch { throw Object.assign(new Error('laptop not reachable'), { net: true }); }
              if (resp.status === 401) throw new Error('this phone is not paired');
              return resp.json();
            }, 'sending');
            if (r && !r.ok && /another upload|try again in a moment/i.test(r.error || '')) { r = null; P.paused = 'the laptop is busy with another upload: waiting a moment'; draw(); await wait(2500); P.paused = ''; }
          } catch (e) { if (e.stop) break; r = { ok: false, error: e.message }; }
        }
        if (P.cancel && !r) break;
        if (r && r.ok) P.sent++; else P.failed++;
        P.done = k + 1; doneB += f.size;
        store.set(RUN, { at: Date.now(), left: todo.length - k - 1 });
        draw();
      }
    } finally { try { P.wake?.release(); } catch {} P.wake = null; }
    // the second look: the laptop checks its disk again for everything that was sent
    if (!P.cancel) {
      P.stage = 'verifying'; P.done = 0; P.total = todo.length; P.paused = ''; draw();
      try {
        const again = await checkList(todo.map((i) => P.files[i]), (d) => { P.done = d; draw(); });
        todo.forEach((i, j) => { P.codes[i] = again[j] === 0 ? 0 : again[j] === 1 ? 1 : 2; });
        // (a "probably" after sending: the laptop has something of that name, so it counts as accounted for, not as missing)
      } catch (e) { P.note = `could not look again: ${e.message}`; }
    }
    try { localStorage.removeItem(RUN); } catch {}
    if (P.cancel) { P.stage = 'result'; P.cancel = false; } else P.stage = 'done';
    P.verify = { ok: counts()[0], bad: counts()[2] };
    save(); P.running = false; draw();
    UI.toast(P.stage === 'done' && !counts()[2] ? 'PHOTOS FOUND ON THE LAPTOP (NAME + SIZE)' : `${counts()[2]} PHOTOS STILL MISSING`, !!counts()[2]);
  }
  // back on screen after the phone slept: a paused run is already retrying; just redraw
  document.addEventListener('visibilitychange', () => { if (!document.hidden && isOpen() && P.running) draw(); });
})();
