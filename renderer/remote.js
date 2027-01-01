// Phone mode: when the page is served by the phone-link server (no Electron preload), provide the same
// `hs` surface over HTTP. The pairing key arrives in the URL fragment once, then lives in localStorage.
(() => {
  if (window.hs) return;
  // MASTER LINK: once the pairing key works, this phone swaps it for its own long-lived token (kept under the same
  // name, hs-key), so it stays paired after restarts and address changes until FORGET on the laptop. The laptop only
  // hands tokens out over the encrypted door.
  // Encrypted only: on the plain http address (a new phone's first visit) the key is never sent anywhere.
  // The phone app shows how to reach the encrypted address instead; any other page goes there.
  // (the laptop says when this plain address came through Tailscale, which is private on its own; it checks
  // that itself on every request, so this only decides whether the page tries)
  const TAILNET = location.protocol === 'http:' && /(^|;\s*)hs-tailnet=1(;|$)/.test(document.cookie);
  const PLAIN = location.protocol === 'http:' && !TAILNET && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (PLAIN && !/\/phone\.html$/.test(location.pathname)) { location.replace(`/renderer/phone.html${location.hash}`); return; }
  let key = null;
  const m = location.hash.match(/k=([\w-]+)/);
  try {
    // (on the secure door the key stays in the address, so "Add to Home Screen" saves a paired app)
    if (m) { localStorage.setItem('hs-key', m[1]); if (location.protocol !== 'https:') history.replaceState(null, '', location.pathname + location.search); }
    key = localStorage.getItem('hs-key');
  } catch { key = m && m[1]; }

  const listeners = {};
  const emit = (ev, data) => (listeners[ev] || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });

  let gated = false;
  // PHONE PASSWORD: no key on this address (a new address, or the browser cleared its storage), or the laptop refused
  // it. The gate offers the password set in PHONE LINK on the laptop; a right one gives this phone its own token.
  // Scanning the QR code still works as before.
  function gate(wipe) {
    gated = true;
    if (wipe) wipeCopies();
    if (!document.body) { document.addEventListener('DOMContentLoaded', () => gate(false), { once: true }); return; }
    if (document.getElementById('pair-gate')) return;
    const d = document.createElement('div');
    d.id = 'pair-gate';
    d.innerHTML = '<div class="pair-box"><div class="glitch big" data-text="NOT PAIRED">NOT PAIRED</div>' +
      '<form id="pg-login" class="pg-login" hidden><p>Type the phone password you set in HYPERSPACE → <b>LINK</b> on the laptop.</p>' +
      '<input id="pg-pw" type="password" autocomplete="current-password" maxlength="200" placeholder="phone password" aria-label="phone password">' +
      '<button id="pg-go" type="submit">LOG IN</button><p id="pg-msg" class="pg-msg" role="status"></p></form>' +
      '<p id="pg-qr">Or on the laptop open HYPERSPACE → <b>LINK</b> and scan the QR code with this phone.</p>' +
      '<p class="dim">(If this phone was forgotten in TRUSTED PHONES, logging in or scanning again pairs it for good.)</p></div>';
    document.body.appendChild(d);
    const f = d.querySelector('#pg-login'), msg = d.querySelector('#pg-msg'), pw = d.querySelector('#pg-pw'), go = d.querySelector('#pg-go');
    fetch('/api/login', { cache: 'no-store' }).then((r) => r.json()).then((j) => {
      if (j && j.set) { f.hidden = false; pw.focus(); }
    }).catch(() => { msg.textContent = 'The laptop isn\'t reachable right now.'; f.hidden = false; });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!pw.value) return;
      go.disabled = true; msg.textContent = 'checking…';
      try {
        const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HS-Login': '1' }, body: JSON.stringify({ password: pw.value }), cache: 'no-store' });
        const j = await r.json().catch(() => ({}));
        if (j.ok && j.token) {
          pw.value = '';
          try { localStorage.setItem('hs-key', j.token); } catch {}
          msg.textContent = 'THIS PHONE IS TRUSTED · NO MORE SCANNING';
          setTimeout(() => location.replace(location.pathname + location.search), 400);
          return;
        }
        msg.textContent = j.error || `the laptop said no (${r.status})`;
      } catch { msg.textContent = 'The laptop isn\'t reachable right now.'; }
      pw.value = ''; go.disabled = false;
    });
  }
  function unpaired() { gate(true); }
  function wipeCopies() {
    // forgotten on the laptop (or a new pairing key): the copies of notes and LISTS kept for offline reading go too.
    // What was typed here and not sent yet (hs-outbox) stays, and goes once this phone is paired again.
    if (window.PhoneBox?.wipe) window.PhoneBox.wipe(); // (closes its database first, so the wipe isn't blocked)
    else {
      try { for (const k of ['hs-note-cache', 'hs-notes-list', 'hs-lists', 'hs-sync-cursor', 'hs-sync-at', 'hs-sync-full']) localStorage.removeItem(k); } catch {}
      try { indexedDB.deleteDatabase('hs-notes'); } catch {} // (every note kept on the phone)
      try { for (const k of Object.keys(localStorage)) if (k.startsWith('hs-m-')) localStorage.removeItem(k); } catch {}
      try { indexedDB.deleteDatabase('hs-more'); } catch {}
    }
  }

  // Every call gives up after a while. A request to a laptop that went to sleep (or a Wi-Fi that switched under it)
  // used to stay open for good; a few of those and the phone's browser stopped sending anything to the laptop
  // until the page was reloaded. err.net = the laptop didn't answer (worth trying again later), not a refusal.
  const CALL_MS = { perf: 6000 };
  const netErr = () => Object.assign(new Error('laptop not reachable'), { net: true });
  const refused = (m) => Object.assign(new Error(m), { refused: true });
  const call = (name, ...args) => send(name, args, null);
  // (op: a one-time id for a change sent from the phone's outbox; if the answer got lost and it is sent again,
  // the laptop answers from memory instead of doing it twice)
  const callOp = (op, name, ...args) => send(name, args, op);
  async function send(name, args, op) {
    if (PLAIN) throw refused('encrypted connection required');
    if (gated) throw refused('not paired'); // no more tries once refused: wrong keys count towards the lockout
    const c = new AbortController(), t = setTimeout(() => c.abort(), CALL_MS[name] || 20000);
    let j;
    try {
      const r = await fetch('/api/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-HS-Key': key || '' },
        body: JSON.stringify(op ? { name, args, op } : { name, args }),
        signal: c.signal,
        cache: 'no-store',
      });
      if (r.status === 401) { unpaired(); throw refused('not paired'); }
      if (r.status === 429) throw refused('too many wrong pairing keys: try again in 15 minutes');
      j = await r.json();
    } catch (e) { throw e.refused ? e : netErr(); }
    finally { clearTimeout(t); }
    if (!j.ok) throw new Error(j.error);
    return j.data;
  }

  // The live feed (telemetry, music, notes changes). The laptop sends a ping every 15 s, so 40 s of silence means the
  // connection died quietly (laptop asleep, phone locked, Wi-Fi changed): drop it and open a new one. Coming back to
  // the app, or the phone getting a network again, retries at once instead of waiting.
  // (only once this laptop has been heard pinging: an older HYPERSPACE doesn't, and its quiet feed is fine)
  let feed = null, lastByte = 0, nap = null, feedOpen = false, pinged = false;
  const stale = (ms) => feed && Date.now() - lastByte > ms && (pinged || !feedOpen);
  const sleep = (ms) => new Promise((res) => { const t = setTimeout(res, ms); nap = () => { clearTimeout(t); res(); }; });
  // after a minute of the feed failing to open it only retries every 20 s (a laptop that is gone was being asked every 2 s);
  // coming back to the app, a network coming back or retry() starts the quick retries again
  let deadFrom = 0;
  const retryWait = () => (deadFrom && Date.now() - deadFrom > 60000 ? 20000 : 2000);
  function wake() {
    if (deadFrom) deadFrom = Date.now(); // (only while the feed is down: start the quick retries again)
    if (stale(20000)) feed.abort();
    if (nap) { nap(); nap = null; }
    emit('wake', {});
  }
  setInterval(() => { if (stale(40000)) feed.abort(); }, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  window.addEventListener('online', wake);
  window.addEventListener('pageshow', (e) => { if (e.persisted) wake(); });

  async function stream() {
    for (;;) {
      const c = feed = new AbortController();
      feedOpen = false;
      lastByte = Date.now() - 25000; // (15 s to connect)
      try {
        const r = await fetch('/api/events', { headers: { 'X-HS-Key': key || '' }, signal: c.signal, cache: 'no-store' });
        if (r.status === 401) { unpaired(); return; }
        if (!r.ok || !r.body) throw new Error(String(r.status));
        lastByte = Date.now(); feedOpen = true; deadFrom = 0;
        emit('link', { connected: true });
        pairForGood();
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          lastByte = Date.now();
          const txt = dec.decode(value, { stream: true });
          if (!pinged && txt.includes(': ping')) pinged = true;
          buf += txt;
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            let ev = 'message', data = '';
            for (const line of chunk.split('\n')) {
              if (line.startsWith('event: ')) ev = line.slice(7);
              else if (line.startsWith('data: ')) data += line.slice(6);
            }
            if (data) { try { emit(ev, JSON.parse(data)); } catch {} }
          }
        }
      } catch {}
      feed = null;
      emit('link', { connected: false });
      if (!deadFrom) deadFrom = Date.now();
      await sleep(retryWait());
    }
  }

  let pairing = false;
  async function pairForGood() {
    if (pairing || !key || key.length === 43) return; // 43 characters = already this phone's own token
    pairing = true;
    try {
      const r = await fetch('/api/pair-phone', { method: 'POST', headers: { 'X-HS-Key': key } });
      const j = await r.json();
      if (j.ok && j.token) {
        key = j.token;
        try { localStorage.setItem('hs-key', key); } catch {}
        if (location.hash.includes('k=')) history.replaceState(null, '', location.pathname + location.search + `#k=${key}`);
        emit('paired', { name: j.name });
      }
    } catch {}
    pairing = false;
  }

  window.hs = {
    remote: true,
    call,
    callOp,
    on: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
    win: () => {},
    // CRATE tracks / covers streamed from the laptop (the key rides in the query: <audio> can't send headers)
    media: (kind, id) => (PLAIN ? '' : `/media/${kind}/${encodeURIComponent(id)}?k=${encodeURIComponent(key || '')}`),
    key: () => key,
    retry: () => wake(), // (RECONNECT: try the live feed again at once)
    plain: PLAIN,
    tailnet: TAILNET, // (over Tailscale: private without a certificate)
  };
  document.documentElement.classList.add('remote');
  window.HS_ASSET = (n) => `/assets/${n}`; // the laptop's hsmedia://asset/… as the phone link serves it
  // (no key at all: straight to the login, without a refused call: those count towards the lockout and wipe the copies)
  if (!PLAIN && !key) gate(false);
  else if (!PLAIN) stream();
})();

// ---- on the laptop: TRUSTED PHONES in the PHONE LINK modal (built here so app.js and index.html stay untouched) ----
(() => {
  if (!window.hs || window.hs.remote) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  async function render() {
    const modal = document.getElementById('link-modal');
    if (!modal || modal.classList.contains('hidden')) return;
    let box = document.getElementById('link-phones');
    if (!box) {
      box = document.createElement('div');
      box.id = 'link-phones'; box.className = 'link-sec';
      const at = modal.querySelector('.link-actions');
      at ? at.parentNode.insertBefore(box, at) : modal.querySelector('.link-body')?.appendChild(box);
      box.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-forget]'); if (!b) return;
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'SURE?'; setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.textContent = 'FORGET'; } }, 3000); return; }
        try { draw(await hs.call('remoteForget', b.dataset.forget)); } catch (err) { box.insertAdjacentHTML('beforeend', `<div class="ls-row bad">${esc(err.message)}</div>`); }
      });
    }
    try { draw(await hs.call('remoteTrusted')); } catch { box.innerHTML = ''; }
    renderLogin(modal, box);
  }
  // PHONE PASSWORD + BACKGROUND PHONE LINK, under TRUSTED PHONES
  async function renderLogin(modal, phonesBox) {
    let box = document.getElementById('link-login');
    if (!box) {
      box = document.createElement('div');
      box.id = 'link-login'; box.className = 'link-sec';
      phonesBox.parentNode.insertBefore(box, phonesBox.nextSibling);
      box.addEventListener('submit', async (e) => {
        e.preventDefault();
        const a = box.querySelector('#ll-pw'), b = box.querySelector('#ll-pw2'), msg = box.querySelector('#ll-msg');
        if (a.value !== b.value) { msg.textContent = 'the two passwords are different'; return; }
        msg.textContent = 'saving…';
        try { await hs.call('phoneLoginSet', a.value); a.value = b.value = ''; drawLogin(); }
        catch (err) { msg.textContent = String(err.message || err).replace(/^Error invoking remote method 'api': (Error: )?/, ''); }
      });
      box.addEventListener('click', async (e) => {
        const t = e.target;
        if (t.id === 'll-clear') {
          if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'SURE?'; setTimeout(() => { if (t.isConnected) { t.dataset.sure = ''; t.textContent = 'REMOVE PASSWORD'; } }, 3000); return; }
          await hs.call('phoneLoginClear').catch(() => {}); drawLogin();
        }
        if (t.id === 'll-quit') {
          if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'SURE? THE PHONE LOSES THE LAPTOP'; setTimeout(() => { if (t.isConnected) { t.dataset.sure = ''; t.textContent = 'QUIT FULLY'; } }, 4000); return; }
          hs.call('quitFully').catch(() => {});
        }
      });
      box.addEventListener('change', async (e) => {
        if (e.target.id !== 'll-bg') return;
        try { await hs.call('phoneBackground', e.target.checked); } catch {}
        drawLogin();
      });
    }
    drawLogin();
  }
  async function drawLogin() {
    const box = document.getElementById('link-login'); if (!box) return;
    let st = { set: false }, bg = { on: false };
    try { st = await hs.call('phoneLoginState'); } catch {}
    try { bg = await hs.call('phoneBackground'); } catch {}
    box.innerHTML = `<div class="ls-row ${st.set ? 'ok' : ''}">🔑 PHONE PASSWORD <span class="dim">· ${st.set ? 'set: a phone that lost its pairing logs in with it instead of scanning' : 'not set: a phone that lost its pairing has to scan the QR code'}${st.set ? ' · changing or removing it logs out the phones that used it' : ''}</span></div>
      <form class="ls-list" autocomplete="off"><span><input id="ll-pw" type="password" maxlength="200" placeholder="${st.set ? 'new phone password' : 'phone password: a short sentence (10+ characters)'}" autocomplete="new-password">
      <input id="ll-pw2" type="password" maxlength="200" placeholder="same again" autocomplete="new-password">
      <button class="act sm" type="submit">${st.set ? 'CHANGE' : 'SET'}</button>${st.set ? ' <button class="act sm" type="button" id="ll-clear">REMOVE PASSWORD</button>' : ''}</span>
      <span id="ll-msg" class="dim"></span></form>
      <label class="check"><input type="checkbox" id="ll-bg" ${bg.on ? 'checked' : ''}> keep the phone link running when HYPERSPACE is closed (starts at Windows sign-in)</label>
      <div class="ls-list dim">${bg.on ? (bg.dev ? 'on (test copy: Windows sign-in is left alone)' : bg.atSignIn ? 'on · starts at Windows sign-in, no window, and closing HYPERSPACE keeps the phone link running' : 'on, but Windows did not take the sign-in start') : 'off · closing HYPERSPACE stops the phone link'}${bg.linkOn ? '' : ' · the phone link itself is off above'}
      <button class="act sm" type="button" id="ll-quit" title="Closes HYPERSPACE and the background phone link">QUIT FULLY</button></div>`;
  }
  function draw(list) {
    const box = document.getElementById('link-phones'); if (!box) return;
    box.innerHTML = `<div class="ls-row ok">📱 TRUSTED PHONES <span class="dim">· paired once, they reconnect on their own</span></div>` + (list.length
      ? `<div class="ls-list">${list.map((p) => `<span>${esc(p.name)}${p.via === 'login' ? ' (password)' : ''} · ${esc(p.ip || '')} · ${ago(p.last)} <button class="act sm" data-forget="${esc(p.id)}" title="This phone has to log in or scan the QR code again">FORGET</button></span>`).join('')}</div>`
      : '<div class="ls-list dim">none yet: a phone that opens the encrypted link is remembered automatically</div>');
  }
  const start = () => {
    const modal = document.getElementById('link-modal');
    if (!modal) return;
    new MutationObserver(() => render()).observe(modal, { attributes: true, attributeFilter: ['class'] });
    document.getElementById('link-regen')?.addEventListener('click', () => setTimeout(render, 400)); // a new key forgets every phone
    render();
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
})();

// ---- on the laptop: SEND TO PHONE + ADD THIS LAPTOP TO A PHONE in the PHONE LINK modal ----
// Files dropped here wait on this laptop until the phone opens HYPERSPACE; it pulls them into its INBOX. The code lets a
// phone that was set up from another laptop add this one too (phone: INBOX > LAPTOPS > ADD).
(() => {
  if (!window.hs || window.hs.remote) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
  let code = null, msg = '', menuOn = null;
  function box() {
    const modal = document.getElementById('link-modal');
    if (!modal || modal.classList.contains('hidden')) return null;
    let b = document.getElementById('link-send');
    if (b) return b;
    b = document.createElement('div');
    b.id = 'link-send'; b.className = 'link-sec';
    const at = document.getElementById('link-phones') || modal.querySelector('.link-actions');
    at ? at.parentNode.insertBefore(b, at.nextSibling) : modal.querySelector('.link-body')?.appendChild(b);
    b.addEventListener('click', async (e) => {
      const t = e.target.closest('button'); if (!t) return;
      try {
        if (t.id === 'sd-pick') { const l = await hs.call('sendPick'); if (l.length) msg = `${l.length} READY FOR THE PHONE`; }
        else if (t.dataset.sdx) await hs.call('sendRemove', t.dataset.sdx);
        else if (t.id === 'sd-code') code = await hs.call('remotePairCode');
        else if (t.id === 'sd-menu') menuOn = await hs.call('sendMenu', !menuOn);
      } catch (err) { msg = `⚠ ${err.message}`; }
      draw();
    });
    b.addEventListener('dragover', (e) => { e.preventDefault(); b.classList.add('drop'); });
    b.addEventListener('dragleave', () => b.classList.remove('drop'));
    b.addEventListener('drop', async (e) => {
      e.preventDefault(); b.classList.remove('drop');
      const paths = [...(e.dataTransfer?.files || [])].map((f) => hs.pathOf?.(f) || '').filter(Boolean);
      if (!paths.length) return;
      try { const l = await hs.call('sendToPhone', paths); msg = `${l.length} READY FOR THE PHONE`; } catch (err) { msg = `⚠ ${err.message}`; }
      draw();
    });
    return b;
  }
  async function draw() {
    const b = box(); if (!b) return;
    let list = [];
    try { list = await hs.call('sendOutbox'); } catch {}
    if (menuOn == null) menuOn = await hs.call('sendMenu').catch(() => false);
    const waiting = list.filter((x) => !x.got), got = list.filter((x) => x.got);
    const live = code && code.until > Date.now();
    b.innerHTML = `<div class="ls-row ok">⇣ SEND TO PHONE <span class="dim">· drop files here; the phone picks them up when HYPERSPACE opens there</span><button class="act sm" id="sd-pick">CHOOSE FILES</button></div>`
      + (msg ? `<div class="ls-row${msg.startsWith('⚠') ? ' bad' : ''}">${esc(msg)}</div>` : '')
      + `<div class="ls-list">${waiting.length ? waiting.map((x) => `<span>${esc(x.name)} · ${size(x.size)} · waiting <button class="act sm" data-sdx="${esc(x.id)}">✕</button></span>`).join('') : '<span class="dim">nothing waiting</span>'}`
      + `${got.slice(0, 5).map((x) => `<span class="dim">✓ ${esc(x.name)} · on the phone</span>`).join('')}</div>`
      + `<div class="ls-row">RIGHT-CLICK MENU <span class="dim">· "Send to phone" on any file in Explorer</span><button class="act sm" id="sd-menu">${menuOn ? 'ON · TURN OFF' : 'OFF · TURN ON'}</button></div>`
      + `<div class="ls-row">💻 ADD THIS LAPTOP TO A PHONE <span class="dim">· only for a phone set up from another laptop. Phones under TRUSTED PHONES need no code: to send from one, open FILES › UPLOAD on it</span><button class="act sm" id="sd-code">${live ? 'NEW CODE' : 'SHOW CODE'}</button></div>`
      + (live ? (!code.tailscale
        ? '<div class="ls-row bad">Tailscale isn\'t running on this laptop: the phone can only reach it over Tailscale</div>'
        : !code.secure
        ? '<div class="ls-row bad">This laptop needs its secure Tailscale address first: switch the link on, with HTTPS Certificates turned on in Tailscale</div>'
        : `<div class="ls-list"><span>On the phone: <b>INBOX › LAPTOPS › ADD</b> · laptop <b>${esc(code.name)}</b> · code <b>${esc(code.code)}</b> · works once, for 10 minutes</span></div>`) : '');
  }
  hs.on?.('send-changed', () => draw());
  const start = () => {
    const modal = document.getElementById('link-modal');
    if (!modal) return;
    new MutationObserver(() => { if (modal.classList.contains('hidden')) { msg = ''; code = null; } else draw(); }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    draw();
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
})();

// ---- on the laptop: PHONE MOUSE in the PHONE LINK modal (src/phone-mouse.js; the phone's MOUSE page) ----
// OFF until switched on here, and only here: the phone can't read or change this switch. Turning it off ends a live session at once.
(() => {
  if (!window.hs || window.hs.remote) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let st = null, err = '';
  const BUSY = 'A phone is connected right now, or was a moment ago: close its MOUSE or SCREEN page (or press STOP), wait 10 seconds, then turn this on.';
  function box() {
    const modal = document.getElementById('link-modal');
    if (!modal || modal.classList.contains('hidden')) return null;
    let b = document.getElementById('link-mouse');
    if (b) return b;
    b = document.createElement('div');
    b.id = 'link-mouse'; b.className = 'link-sec';
    const at = document.getElementById('link-send') || document.getElementById('link-phones') || modal.querySelector('.link-actions');
    at ? at.parentNode.insertBefore(b, at.nextSibling) : modal.querySelector('.link-body')?.appendChild(b);
    b.addEventListener('click', async (e) => {
      const t = e.target.closest('button'); if (!t) return;
      err = '';
      try {
        if (t.id === 'pm-sw') st = await hs.call('phoneMouseSet', { on: !st?.enabled });
        else if (t.id === 'pm-stop') st = await hs.call('phoneMouseStop');
      } catch { err = BUSY; }
      draw();
    });
    b.addEventListener('change', async (e) => {
      if (e.target.id !== 'pm-admin') return;
      try { st = await hs.call('phoneMouseSet', { admin: e.target.checked }); err = ''; } catch { err = BUSY; }
      draw();
    });
    return b;
  }
  async function draw() {
    const b = box(); if (!b) return;
    try { st = await hs.call('phoneMouseGet'); } catch { st = null; }
    if (!st) { b.innerHTML = ''; return; }
    const who = st.who;
    b.innerHTML = `<div class="ls-row ${st.enabled ? 'ok' : ''}">🖱 PHONE MOUSE <span class="dim">· ${st.enabled ? 'ON: a trusted phone can move and click this laptop\'s mouse (typing has its own switch, below)' : 'OFF: the phone\'s MOUSE page can\'t connect'}</span><button class="act sm" id="pm-sw">${st.enabled ? 'TURN OFF' : 'TURN ON'}</button></div>`
      + (who ? `<div class="ls-row bad">📱 ${esc(who.name)} (${esc(who.ip)}) IS CONTROLLING THE MOUSE NOW <button class="act sm" id="pm-stop">STOP</button></div>` : (st.enabled ? '<div class="ls-list dim"><span>nobody is controlling it right now · your own mouse always still works</span></div>' : ''))
      + (err ? `<div class="ls-row bad">${esc(err)}</div>` : '')
      + (st.enabled && !st.helper ? '<div class="ls-row bad">HyperCore (the helper that moves the mouse) isn\'t running: restart HYPERSPACE. The phone says so too.</div>' : '')
      + (st.enabled ? `<label class="check"><input type="checkbox" id="pm-admin" ${st.admin ? 'checked' : ''} ${who ? 'disabled' : ''}> let the phone click windows that run as administrator (off again when a session ends${who ? '; locked while a phone is connected' : ''})${st.elevated ? '' : ' (HyperCore runs without admin rights, so Windows blocks those anyway)'}</label>` : '')
      + `<div class="ls-list dim"><span>A trusted phone can click anything you can click, the on-screen keyboard included. It stays on until you turn it off. Not clickable: the Windows admin prompt (UAC) and the lock screen. Turning it off, STOP, or forgetting the phone ends the session at once.</span></div>`;
  }
  hs.on?.('phone-mouse', (s) => { st = s; draw(); });
  const start = () => {
    const modal = document.getElementById('link-modal');
    if (!modal) return;
    new MutationObserver(() => { if (!modal.classList.contains('hidden')) draw(); }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    draw();
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
})();
