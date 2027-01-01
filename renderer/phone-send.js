// INBOX on the phone: files sent from any laptop you trust (PHONE LINK > SEND TO PHONE, or right-click > Send to phone).
// The phone pulls them when it opens (a laptop can't push to a closed app), keeps them in IndexedDB "hs-inbox" so they
// open with every laptop off, then tells the laptop "got it". LAPTOPS: the one this app came from, plus any other
// laptop added with its one-time code (the phone keeps that laptop's own token; the laptop keeps only its hash).
// Other laptops are reached over Tailscale only, straight from this page (their CORS allows your own tailnet).
(() => {
  const UI = window.PhoneUI;
  if (!UI?.addTab || !window.hs || hs.plain) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };
  const toast = (m, bad) => UI.toast(m, bad);
  const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
  const ago = (t) => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const KEEP_MAX = 300 * 1048576; // bigger files are saved straight to Files instead of kept in the app

  // ---------------- what the phone keeps ----------------
  const LKEY = 'hs-m-laptops';
  let laptops = store.get(LKEY, []);
  if (!Array.isArray(laptops)) laptops = [];
  const saveLaps = () => store.set(LKEY, laptops);
  const home = () => ({ id: 'home', origin: location.origin, name: store.get('hs-m-home-name', 'THIS LAPTOP'), home: true });
  const all = () => [home(), ...laptops];
  const db = () => new Promise((res) => {
    try {
      const o = indexedDB.open('hs-inbox', 1);
      o.onupgradeneeded = () => o.result.createObjectStore('files', { keyPath: 'key' });
      o.onsuccess = () => res(o.result); o.onerror = () => res(null);
    } catch { res(null); }
  });
  async function tx(mode, fn) {
    const d = await db(); if (!d) throw new Error('this phone won\'t let the app keep files');
    return new Promise((res, rej) => {
      const t = d.transaction('files', mode), s = t.objectStore('files');
      let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => { d.close(); res(out); };
      t.onerror = () => { d.close(); rej(t.error || new Error('could not save on the phone')); };
      t.onabort = () => { d.close(); rej(t.error || new Error('the phone is out of room')); };
    });
  }
  const getAll = () => tx('readonly', (s) => s.getAll()).catch(() => []);
  const put = (v) => tx('readwrite', (s) => s.put(v));
  const del = (key) => tx('readwrite', (s) => s.delete(key));

  // ---------------- talking to a laptop ----------------
  const timed = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  async function call(lap, name, args = []) {
    if (lap.home) return hs.call(name, args);
    const r = await fetch(`${lap.origin}/api/call`, { method: 'POST', signal: timed(8000), headers: { 'Content-Type': 'application/json', 'X-HS-Key': lap.token }, body: JSON.stringify({ name, args }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw new Error('that laptop forgot this phone: add it again');
    if (!j.ok) throw new Error(j.error || `error ${r.status}`);
    return j.data;
  }
  const keyOf = (lap) => (lap.home ? hs.key() : lap.token);

  // ---------------- pulling new files ----------------
  const S = { busy: false, here: false, view: store.get('hs-m-inbox-view', 'files'), st: {}, prog: '', open: null };
  async function pull(quiet) {
    if (S.busy) return; S.busy = true; render();
    let fresh = 0;
    try {
      const have = new Set((await getAll()).map((f) => f.key));
      for (const lap of all()) {
        try {
          const r = await call(lap, 'sendList');
          if (lap.home && r.laptop) { store.set('hs-m-home-name', r.laptop); store.set('hs-m-home-names', r.names || []); }
          if (!lap.home && r.laptop && lap.name !== r.laptop) { lap.name = r.laptop; saveLaps(); }
          if (!lap.home) { lap.last = Date.now(); saveLaps(); }
          S.st[lap.id] = 'ok';
          for (const it of r.items || []) {
            const key = `${lap.id}:${it.id}`;
            if (have.has(key)) { call(lap, 'sendGot', [it.id]).catch(() => {}); continue; }
            const rec = { key, id: it.id, lap: lap.id, from: r.laptop || lap.name, name: it.name, size: it.size, at: Date.now(), blob: null, big: it.size > KEEP_MAX };
            if (!rec.big) {
              S.prog = `getting ${it.name} (${size(it.size)})…`; render();
              const res = await fetch(`${lap.origin}/send/${it.id}`, { headers: { 'X-HS-Key': keyOf(lap) } });
              if (!res.ok) throw new Error(`${it.name}: the laptop said ${res.status}`);
              rec.blob = await res.blob();
              await put(rec);
              await call(lap, 'sendGot', [it.id]).catch(() => {});
            } else await put(rec); // (too big to keep: SAVE fetches it from the laptop when tapped)
            fresh++;
          }
        } catch (e) { S.st[lap.id] = e.name === 'AbortError' || e instanceof TypeError || e.net ? 'away' : e.message; }
      }
    } finally { S.busy = false; S.prog = ''; render(); }
    if (fresh) toast(`${fresh} NEW FILE${fresh > 1 ? 'S' : ''} IN INBOX`);
    else if (!quiet) toast(all().some((l) => S.st[l.id] === 'ok') ? 'NOTHING NEW' : 'NO LAPTOP ANSWERED', !all().some((l) => S.st[l.id] === 'ok'));
  }

  // ---------------- adding another laptop ----------------
  function originFor(name) {
    const n = String(name || '').trim().toLowerCase();
    // (a full address only for one of your own Tailscale laptops: the code never goes anywhere else)
    if (/^https?:\/\//.test(n)) {
      const u = new URL(n), me = location.hostname.toLowerCase(), net = me.endsWith('.ts.net') ? me.slice(me.indexOf('.')) : '';
      const local = /^(localhost|127\.0\.0\.\d+)$/; // (dev checks: only from a page that is itself on this computer)
      if (!(net && u.protocol === 'https:' && u.hostname.endsWith(net)) && !(local.test(me) && local.test(u.hostname))) throw new Error('type just the laptop name the laptop shows');
      return u.origin;
    }
    if (!/^[a-z0-9-]{1,63}$/.test(n)) throw new Error('type the laptop name exactly as the laptop shows it');
    const h = location.hostname.toLowerCase();
    // (the page may only connect to other addresses over https: the secure Tailscale address has it, the plain one doesn't)
    // (and the other laptop only answers a page that came from your own Tailscale network)
    if (!h.endsWith('.ts.net') && !/^(localhost|127\.0\.0\.1)$/.test(h)) throw new Error('to add a second laptop, open this app from its secure Tailscale address first: scan the AWAY FROM HOME code in PHONE LINK on the laptop you already use');
    const port = location.port ? `:${location.port}` : '';
    if (h.endsWith('.ts.net')) return `https://${n}${h.slice(h.indexOf('.'))}${port}`;
    return `${location.protocol}//${n}${port}`;
  }
  // the laptop this app came from goes by several names (Windows, Tailscale, its address): it tells the phone which
  async function isHome(n) {
    if (n === location.hostname.toLowerCase()) return true;
    let names = store.get('hs-m-home-names', []);
    try { const r = await Promise.race([hs.call('sendList'), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 4000))]); names = r.names || []; store.set('hs-m-home-names', names); } catch {}
    return Array.isArray(names) && names.includes(n);
  }
  async function pair(typed, code) {
    let name = String(typed || '').trim().toLowerCase();
    const h = location.hostname.toLowerCase(), net = h.endsWith('.ts.net') ? h.slice(h.indexOf('.')) : '';
    if (!name) throw new Error('type the laptop name first');
    // already set up: the code is not needed, so it isn't sent anywhere
    if (await isHome(name)) return { home: true, name: home().name };
    if (net && name.endsWith(net)) name = name.slice(0, -net.length); // (the full Tailscale name)
    const origin = originFor(name);
    if (origin === location.origin) return { home: true, name: home().name };
    // (phones swap the dash for a long one, which can't travel in a request: only letters and numbers count)
    const c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length !== 8) throw new Error(`the code is 8 letters and numbers: you typed ${c.length}`);
    let r;
    try { r = await fetch(`${origin}/api/pair-code`, { method: 'POST', signal: timed(10000), headers: { 'X-HS-Code': c } }); }
    catch { throw new Error('could not reach that laptop: is HYPERSPACE open on it, and Tailscale on on both?'); }
    const j = await r.json().catch(() => ({}));
    if (!j.ok || !j.token) throw new Error(j.error || `the laptop said ${r.status}`);
    laptops = laptops.filter((l) => l.origin !== origin);
    laptops.push({ id: `l${Date.now().toString(36)}`, origin, name: j.laptop || name, token: j.token, added: Date.now(), last: Date.now() });
    saveLaps();
    return { name: j.laptop || name };
  }

  // ---------------- opening, sharing, saving ----------------
  // what OPEN may show inside the app: pictures, PDFs, plain text, sound and video only. Anything else (web pages,
  // SVGs, scripts) stays a plain download, so a sent file can never run inside the app (where the keys live)
  const SAFE = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf',
    txt: 'text/plain', md: 'text/plain', csv: 'text/plain', log: 'text/plain', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac', mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4' };
  const typeOf = (name) => SAFE[String(name).toLowerCase().split('.').pop()] || 'application/octet-stream';
  const fileOf = (f) => new File([f.blob], f.name, { type: typeOf(f.name) });
  async function blobFor(f) {
    if (f.blob) return f.blob;
    const lap = all().find((l) => l.id === f.lap);
    if (!lap) throw new Error('that laptop was removed from this phone');
    toast(`GETTING ${f.name} FROM THE LAPTOP…`);
    const r = await fetch(`${lap.origin}/send/${f.id}`, { headers: { 'X-HS-Key': keyOf(lap) } });
    if (!r.ok) throw new Error(r.status === 404 ? 'it is gone from the laptop' : `the laptop said ${r.status}`);
    const b = await r.blob();
    call(lap, 'sendGot', [f.id]).catch(() => {});
    return b;
  }
  function saveBlob(b, name) {
    const u = URL.createObjectURL(b), a = document.createElement('a');
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  }

  // ---------------- the page ----------------
  function render() {
    if (!S.here || !$('#ib-list')) return;
    document.querySelectorAll('#ib-seg [data-ib]').forEach((b) => b.classList.toggle('on', b.dataset.ib === S.view));
    $('#ib-st').textContent = S.busy ? (S.prog || 'checking your laptops…') : `${all().length} laptop${all().length > 1 ? 's' : ''} · files stay on this phone`;
    if (S.view === 'laptops') return renderLaps();
    getAll().then((l) => {
      l.sort((a, b) => b.at - a.at);
      $('#ib-list').innerHTML = l.length ? l.map((f) => `<div class="pn-note ib-f"><b>${esc(f.name)}</b><span>${size(f.size)} · from ${esc(f.from)} · ${ago(f.at)}${f.big ? ' · big: stays on the laptop until saved' : ''}</span>
        <div class="btns">${f.big ? '' : `<button data-ibo="${esc(f.key)}">OPEN</button><button data-ibs="${esc(f.key)}">SHARE</button>`}<button data-ibv="${esc(f.key)}">SAVE</button><button data-ibd="${esc(f.key)}">✕</button></div></div>`).join('')
        : '<div class="pn-msg">Nothing yet. On a laptop: PHONE LINK › SEND TO PHONE (drop files), or right-click a file › Send to phone. It lands here the next time this app opens.</div>';
    });
  }
  function renderLaps() {
    const st = (l) => { const s = S.st[l.id]; return s === 'ok' ? '● answering' : s === 'away' ? '○ not reachable right now' : s ? `⚠ ${s}` : ''; };
    // (the form is drawn once and left alone: checking for files must never wipe what is being typed)
    if (!$('#ib-laps')) $('#ib-list').innerHTML = LAP_FORM;
    $('#ib-laps').innerHTML = all().map((l) => `<div class="pn-note"><b>${esc(l.name)}${l.home ? ' · this app\'s laptop' : ''}</b><span>${esc(st(l))}${l.home ? '' : ` · added ${ago(l.added)}`}</span>${l.home ? '' : `<div class="btns"><button data-ibx="${esc(l.id)}">REMOVE</button></div>`}</div>`).join('');
  }
  const LAP_FORM = `<div id="ib-laps"></div>
      <div class="td-gh">ADD A SECOND LAPTOP</div><div class="hint">The laptop at the top needs no code. For another one: HYPERSPACE › PHONE LINK › ADD THIS LAPTOP TO A PHONE › SHOW CODE on that laptop. Tailscale has to be on, on both.</div>
      <div class="m-bar pn-add"><input id="ib-name" placeholder="laptop name" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" /></div>
      <div class="m-bar pn-add"><input id="ib-code" placeholder="code (like K7QP-2M9X)" autocapitalize="characters" autocorrect="off" autocomplete="off" spellcheck="false" /><button id="ib-pair">ADD</button></div>
      <div class="pn-msg" id="ib-msg" role="status"></div>`;
  async function act(e) {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.ib) { S.view = b.dataset.ib; store.set('hs-m-inbox-view', S.view); return render(); }
      if (b.id === 'ib-sync') return pull(false);
      if (b.id === 'ib-up') { UI.show('files'); return $('#fx-up')?.click(); } // (FILES › UPLOAD: no code, the phone is already trusted)
      if (b.id === 'ib-pair') {
        const say = (t) => { if ($('#ib-msg')) $('#ib-msg').textContent = t; };
        b.disabled = true; say('checking…');
        try {
          const r = await pair($('#ib-name').value, $('#ib-code').value);
          say(r.home ? `${r.name} is already connected to this phone: no code needed. Tap SEND A FILE TO THE LAPTOP above.` : `${r.name} added.`);
          if ($('#ib-code')) { $('#ib-name').value = ''; $('#ib-code').value = ''; }
          if (!r.home) { toast(`${r.name} ADDED`); pull(true); }
        } catch (err) { say(`⚠ ${err.message || err}`); }
        finally { b.disabled = false; }
        return render();
      }
      if (b.dataset.ibx) {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'SURE?'; return; }
        laptops = laptops.filter((l) => l.id !== b.dataset.ibx); saveLaps(); return render();
      }
      const key = b.dataset.ibo || b.dataset.ibs || b.dataset.ibv || b.dataset.ibd; if (!key) return;
      const f = (await getAll()).find((x) => x.key === key); if (!f) return render();
      if (b.dataset.ibd) {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'SURE?'; return; }
        await del(key); return render();
      }
      if (b.dataset.ibo) {
        if (typeOf(f.name) === 'application/octet-stream') return saveBlob(f.blob, f.name); // (can't be shown safely: save it instead)
        const u = URL.createObjectURL(new Blob([f.blob], { type: typeOf(f.name) }));
        window.open(u, '_blank') || saveBlob(f.blob, f.name); setTimeout(() => URL.revokeObjectURL(u), 120000); return;
      }
      if (b.dataset.ibs) {
        const file = fileOf(f);
        if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file], title: f.name }).catch(() => {});
        return saveBlob(f.blob, f.name);
      }
      if (b.dataset.ibv) return saveBlob(await blobFor(f), f.name);
    } catch (err) { toast(String(err.message || err).toUpperCase(), true); }
  }

  UI.addTab('inbox', '⇣', 'INBOX');
  document.addEventListener('click', (e) => { if (e.target.closest('[data-page="inbox"]')) act(e); });
  addEventListener('hs-tab', (e) => { S.here = e.detail === 'inbox'; if (S.here) { render(); pull(true); } });
  addEventListener('hs-up', (e) => { if (e.detail) pull(true); });
  addEventListener('hs-refresh', (e) => { if (e.detail.tab === 'inbox') e.detail.wait.push(pull(false)); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(true); });
  setTimeout(() => pull(true), 3000); // (opening the app checks every laptop)
  window.PhoneInbox = { pull, laptops: () => all().map(({ token, ...l }) => l) }; // (dev checks; never the tokens)
})();
