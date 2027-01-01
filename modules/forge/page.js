// FORGE (HYPERSPACE Core module): the page. Say what you want, code rain falls and becomes a small working tab you can
// use, keep, change by asking again, undo, and send to a friend as one file. Tabs run ONLY in a sandboxed frame
// (sandbox="allow-scripts", no allow-same-origin) served by the app as forge://<random>/ with a strict CSP (serve.js).
// The only bridge is postMessage: load / save this tab's own data, plus theme colours. The sender is found by window
// reference (event.source), never by an id the tab claims. Needs logic.js loaded first (window.hsForgeLogic).
(() => {
  const root = document.getElementById('view-forge');
  if (!root || root.dataset.fg) return;
  const H = typeof window.hs !== 'undefined' && window.hs && !window.hs.remote && typeof window.hs.call === 'function' ? window.hs : null;
  const L = window.hsForgeLogic;
  if (!H || !L) return;
  root.dataset.fg = '1';
  const call = (n, ...a) => H.call(n, ...a);
  const plain = (e) => String((e && e.message) || e || 'Something went wrong').replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^(Uncaught )?Error:\s*/, '');
  const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('lite');
  const shown = () => root.classList.contains('active') && document.visibilityState === 'visible';
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (text, cls, fn, title) => { const b = h('button', 'fg-b' + (cls ? ' ' + cls : ''), text); if (title) b.title = title; b.addEventListener('click', fn); return b; };
  const ago = (t) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
  const ORIGIN = { ai: 'MADE BY CLAUDE', starter: 'STARTER', import: 'FROM SOMEONE ELSE', edit: 'EDITED BY HAND' };

  const S = { tabs: [], bin: [], starters: [], limits: {}, cur: null, view: 'home', live: null, mk: null, eng: null, model: ls.get('hs-forge-model') || '', notice: '', undoDel: null, codeOpen: false, verOpen: false };

  root.innerHTML = `
  <div class="fg">
    <div class="fg-side panel">
      <div class="panel-head"><span class="glyph">&#9874;</span> FORGE <span class="hint fg-meter"></span></div>
      <div class="fg-sidebody">
        <button class="fg-b fg-main fg-new">+ NEW TAB</button>
        <div class="fg-h">YOUR TABS</div><div class="fg-list"></div>
        <div class="fg-h fg-binh" hidden>RECENTLY DELETED</div><div class="fg-bin"></div>
        <div class="fg-btns"><button class="fg-b fg-imp" title="Open a tab a friend sent you (one file)">IMPORT A TAB</button></div>
      </div>
    </div>
    <div class="fg-stage panel">
      <div class="panel-head fg-head"></div>
      <div class="fg-body"></div>
    </div>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const el = { list: $('.fg-list'), bin: $('.fg-bin'), binh: $('.fg-binh'), head: $('.fg-head'), body: $('.fg-body'), meter: $('.fg-meter') };
  $('.fg-new').addEventListener('click', () => { closeLive(); S.cur = null; S.view = 'home'; draw(); });
  $('.fg-imp').addEventListener('click', doImport);

  // ---------------------------------------------------------------- engine (the CLAUDE tab's own API engine)
  async function engine() {
    try { S.eng = await call('claudeApiState'); } catch { S.eng = null; }
    const ms = (S.eng && S.eng.models) || [];
    if (!ms.some((m) => m.id === S.model)) S.model = (S.eng && S.eng.settings && S.eng.settings.model) || (ms[0] && ms[0].id) || '';
    return S.eng;
  }
  const model = () => ((S.eng && S.eng.models) || []).find((m) => m.id === S.model) || null;
  const ready = () => !!(S.eng && S.eng.hasKey);
  function drawMeter() {
    const m = S.eng && S.eng.month;
    el.meter.textContent = ready() && m ? `THIS MONTH ${L.money(m.usd)} OF $${m.budget}` : '';
    el.meter.title = 'Your CLAUDE tab meter: what Claude cost this month on your own API key, and the monthly budget you set.';
  }
  window.addEventListener('hs-cl-api', async () => { await engine(); drawMeter(); if (S.view === 'home') draw(); });

  // ---------------------------------------------------------------- state
  async function refresh(keepView) {
    const st = await call('forgeState');
    S.tabs = st.tabs; S.bin = st.bin; S.starters = st.starters; S.limits = st.limits;
    if (S.cur && !S.tabs.some((t) => t.id === S.cur)) { closeLive(); S.cur = null; S.view = 'home'; }
    if (!keepView) draw(); else drawList();
  }
  const tab = () => S.tabs.find((t) => t.id === S.cur) || null;

  // ---------------------------------------------------------------- the left list
  function drawList() {
    el.list.textContent = '';
    if (!S.tabs.length) el.list.appendChild(h('div', 'fg-empty', 'Nothing here yet. Describe a tab, or pick a starter.'));
    for (const t of S.tabs) {
      const b = h('button', 'fg-item' + (t.id === S.cur ? ' on' : '') + (t.origin === 'import' ? ' foreign' : ''));
      b.appendChild(h('span', 'fg-pin', t.pinned ? '★' : ''));
      b.appendChild(h('span', 'fg-iname', t.name));
      if (t.origin === 'import') b.appendChild(h('span', 'fg-tag', t.opened ? 'FRIEND' : 'NOT OPENED'));
      b.title = ORIGIN[t.origin] || '';
      b.addEventListener('click', () => select(t.id));
      el.list.appendChild(b);
    }
    el.bin.textContent = ''; el.binh.hidden = !S.bin.length;
    for (const t of S.bin.slice(0, 6)) {
      const r = h('div', 'fg-binrow'); r.appendChild(h('span', 'fg-iname', t.name));
      r.appendChild(btn('UNDO DELETE', 'mini', async () => { try { await call('forgeUndelete', t.id); await refresh(); } catch (e) { note(plain(e), true); } }));
      el.bin.appendChild(r);
    }
  }
  function note(text, bad) { S.notice = text ? { text, bad: !!bad } : ''; drawNotice(); }
  let noticeEl = null;
  function drawNotice() {
    if (noticeEl) noticeEl.remove(); noticeEl = null;
    if (!S.notice) return;
    noticeEl = h('div', 'fg-note' + (S.notice.bad ? ' bad' : ''), S.notice.text);
    el.body.prepend(noticeEl);
  }

  // ---------------------------------------------------------------- views
  function draw() {
    drawList(); drawMeter();
    el.head.textContent = ''; el.body.textContent = ''; noticeEl = null;
    if (S.view === 'make') return drawMake();
    const t = tab();
    if (!t) return drawHome();
    drawTab(t);
    drawNotice();
  }
  function drawHome() {
    el.head.append(h('span', 'glyph', '◈'), document.createTextNode(' WHAT DO YOU WANT?'));
    const wrap = h('div', 'fg-home');
    const ask = h('div', 'fg-ask');
    const ta = h('textarea', 'fg-ta'); ta.rows = 3; ta.maxLength = 1500; ta.placeholder = 'Say it in plain words. For example: a tab that tracks my plants';
    ta.setAttribute('aria-label', 'What tab do you want?');
    const row = h('div', 'fg-row');
    const go = btn('FORGE IT', 'fg-main', () => start({ kind: 'create', request: ta.value }));
    go.disabled = !ready();
    const cost = h('span', 'fg-cost');
    row.append(go, cost);
    ask.append(ta, row, engineLine());
    ta.addEventListener('input', () => { cost.textContent = costText('create', ta.value); });
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !go.disabled) go.click(); });
    cost.textContent = costText('create', '');
    wrap.appendChild(ask);
    const pinned = S.tabs.filter((t) => t.pinned);
    if (pinned.length) {
      wrap.appendChild(h('div', 'fg-h', 'PINNED'));
      const pr = h('div', 'fg-pins');
      for (const t of pinned) pr.appendChild(btn('★ ' + t.name, 'fg-pinb', () => select(t.id)));
      wrap.appendChild(pr);
    }
    wrap.appendChild(h('div', 'fg-h', 'STARTERS (NO AI NEEDED: OPEN ONE, THEN CHANGE IT)'));
    const g = h('div', 'fg-grid');
    for (const s of S.starters) {
      const c = h('button', 'fg-card');
      c.append(h('span', 'fg-glyph', s.glyph), h('b', '', s.name), h('span', 'fg-blurb', s.blurb));
      c.addEventListener('click', async () => {
        try { const t = await call('forgeUseStarter', s.id); await refresh(true); select(t.id); } catch (e) { note(plain(e), true); }
      });
      g.appendChild(c);
    }
    wrap.appendChild(g);
    el.body.appendChild(wrap);
    if (ready()) ta.focus({ preventScroll: true });
  }
  function engineLine() {
    const d = h('div', 'fg-eng');
    if (!S.eng) { d.textContent = 'The Claude hook-up did not answer, so writing new tabs is off. Starters and imported tabs still work.'; return d; }
    if (!ready()) {
      d.classList.add('warn');
      d.textContent = 'Writing new tabs needs your own Claude API key (Settings > GENERAL > CLAUDE API). It is not set up yet, so FORGE IT is off. The starters below, tabs from friends, and editing code by hand all work without it.';
      return d;
    }
    const ms = (S.eng.models || []);
    d.append(document.createTextNode('ENGINE: your own API key.  MODEL '));
    const sel = h('select', 'fg-sel'); sel.setAttribute('aria-label', 'Model');
    for (const m of ms) { const o = h('option', '', `${m.label} (${m.note})`); o.value = m.id; if (m.id === S.model) o.selected = true; sel.appendChild(o); }
    sel.addEventListener('change', () => { S.model = sel.value; ls.set('hs-forge-model', S.model); });
    d.append(sel);
    d.appendChild(h('div', 'fg-fine', 'Claude gets no tools here: it can only write the page. Each try is billed to your key and counted in the CLAUDE tab meter and monthly budget.'));
    return d;
  }
  function costText(kind, req) {
    const m = model(); if (!m) return '';
    const tab0 = tab();
    const inChars = L.SYSTEM.length + String(req).length + (kind === 'change' && tab0 ? (tab0.versions.find((v) => v.n === tab0.current) || {}).bytes || 0 : 0);
    const lo = L.estimateCost(m, inChars, kind === 'change' ? 6000 : 5000), hi = L.estimateCost(m, inChars, 22000);
    return `Guess before sending: ${L.money(lo)} to ${L.money(hi)} on ${m.label}. The real cost is shown after.`;
  }

  function drawTab(t) {
    el.head.append(h('span', 'glyph', '◈'), document.createTextNode(' '));
    el.head.append(h('b', 'fg-title', t.name));
    el.head.append(h('span', 'fg-origin' + (t.origin === 'import' ? ' foreign' : ''), ORIGIN[t.origin] || ''));
    const bar = h('div', 'fg-bar');
    const idx = t.versions.findIndex((v) => v.n === t.current);
    const vn = h('span', 'fg-ver', `VERSION ${idx + 1} OF ${t.versions.length}`);
    bar.append(vn,
      btn('◀ UNDO', '', () => versionOp('forgeUndo'), 'Go back to the version before this one'),
      btn('REDO ▶', '', () => versionOp('forgeRedo')),
      btn('VERSIONS', S.verOpen ? 'on' : '', () => { S.verOpen = !S.verOpen; draw(); }),
      btn('CODE', S.codeOpen ? 'on' : '', () => { S.codeOpen = !S.codeOpen; draw(); }),
      btn(t.pinned ? '★ PINNED' : '☆ PIN', '', async () => { await call('forgePin', t.id, !t.pinned); await refresh(true); draw(); }),
      btn('RENAME', '', () => rename(t)),
      btn('SEND TO A FRIEND', '', () => doExport(t), 'Saves this tab as ONE file. It holds the page only, never your saved data.'),
      btn('DELETE', 'danger', () => confirmDelete(t)));
    idxBtns(bar, idx, t);
    el.body.appendChild(bar);
    if (S.verOpen) el.body.appendChild(versionList(t));
    if (S.codeOpen) { el.body.appendChild(codeEditor(t)); return; }
    // change bar
    const chg = h('div', 'fg-change');
    const ci = h('input', 'fg-ci'); ci.type = 'text'; ci.maxLength = 1500; ci.disabled = !ready();
    ci.placeholder = ready() ? 'Ask for a change: make the buttons bigger, add a total at the bottom...' : 'Changing a tab by asking needs your Claude API key (CODE still works)';
    ci.setAttribute('aria-label', 'Ask for a change');
    const cg = btn('CHANGE IT', 'fg-main', () => { if (ci.value.trim()) start({ kind: 'change', request: ci.value, tabId: t.id }); });
    cg.disabled = !ready();
    ci.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !cg.disabled && ci.value.trim()) cg.click(); });
    const cc = h('span', 'fg-cost'); ci.addEventListener('input', () => { cc.textContent = costText('change', ci.value); });
    chg.append(ci, cg, cc);
    el.body.appendChild(chg);
    // the frame, or the gate for a tab that has not been opened
    const box = h('div', 'fg-frame'); el.body.appendChild(box);
    if (t.origin === 'import' && !t.opened) {
      const g = h('div', 'fg-gate');
      g.append(h('div', 'fg-gt', 'THIS TAB WAS MADE BY SOMEONE ELSE'),
        h('div', 'fg-gp', 'Never type a password, card number or any secret into it: it could draw a fake sign-in box. It has not been opened. It will only run inside a locked box: no internet, no access to your files or to the rest of HYPERSPACE, and it keeps only its own small saved data. Its name and text are shown as plain text. You can still stop or delete it at any time.'),
        btn('OPEN IT', 'fg-main', () => openTab(t.id)));
      box.appendChild(g); return;
    }
    openTab(t.id, box);
  }
  function idxBtns(bar, idx, t) {
    const [u, r] = [...bar.querySelectorAll('button')].slice(0, 2);
    u.disabled = idx <= 0; r.disabled = idx >= t.versions.length - 1;
  }
  async function versionOp(name, n) {
    const t = tab(); if (!t) return;
    try { await call(name, t.id, n); await refresh(true); draw(); } catch (e) { note(plain(e), true); }
  }
  function versionList(t) {
    const d = h('div', 'fg-vers');
    for (const v of [...t.versions].reverse()) {
      const r = h('div', 'fg-vrow' + (v.n === t.current ? ' on' : ''));
      r.append(h('span', 'fg-vn', 'v' + (t.versions.indexOf(v) + 1)), h('span', 'fg-vt', ago(v.ts)), h('span', 'fg-vs', { ai: 'CLAUDE', starter: 'STARTER', import: 'IMPORTED', edit: 'BY HAND' }[v.source] || ''), h('span', 'fg-vnote', v.note || ''));
      r.appendChild(v.n === t.current ? h('span', 'fg-vcur', 'SHOWING') : btn('GO BACK TO THIS', 'mini', () => versionOp('forgeSetVersion', v.n)));
      d.appendChild(r);
    }
    return d;
  }
  function codeEditor(t) {
    const d = h('div', 'fg-code');
    const ta = h('textarea', 'fg-src'); ta.spellcheck = false; ta.value = 'loading...'; ta.disabled = true;
    call('forgeSource', t.id).then((s) => { ta.value = s; ta.disabled = false; }).catch((e) => { ta.value = plain(e); });
    const row = h('div', 'fg-row');
    row.append(btn('SAVE AS A NEW VERSION', 'fg-main', async () => {
      const c = L.cleanHtml(ta.value); const bad = L.checkHtml(c.html);
      if (bad) return note(bad, true);
      try { await call('forgeAddVersion', t.id, c.html, 'edited by hand', 'edit'); S.codeOpen = false; await refresh(true); draw(); note(c.removed ? `Saved. ${c.removed} link(s) to the outside were taken out (tabs have no internet).` : 'Saved as a new version. UNDO goes back.'); } catch (e) { note(plain(e), true); }
    }), h('span', 'fg-fine', 'This is the whole page. Change it, then save. The old version stays in VERSIONS.'));
    d.append(ta, row); return d;
  }
  async function rename(t) {
    const b = el.head.querySelector('.fg-title'); if (!b) return;
    const i = h('input', 'fg-ci'); i.value = t.name; i.maxLength = L.MAX_NAME; b.replaceWith(i); i.focus(); i.select();
    const done = async (ok) => { if (ok && i.value.trim()) { try { await call('forgeRename', t.id, i.value); } catch {} } await refresh(true); draw(); };
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); });
    i.addEventListener('blur', () => done(true), { once: true });
  }
  function confirmDelete(t) {
    const bar = el.body.querySelector('.fg-bar'); if (!bar || bar.querySelector('.fg-conf')) return;
    const c = h('span', 'fg-conf');
    c.append(h('b', '', `DELETE "${t.name}"?`), btn('YES, DELETE', 'danger', async () => {
      try { closeLive(); await call('forgeDelete', t.id); S.cur = null; S.view = 'home'; await refresh(); note(`Deleted "${t.name}". It is under RECENTLY DELETED if you want it back.`); } catch (e) { note(plain(e), true); }
    }), btn('KEEP IT', '', () => c.remove()));
    bar.appendChild(c);
  }
  async function doExport(t) {
    try { const r = await call('forgeExport', t.id); if (r && r.ok) note(`Saved "${r.name}". It holds the page only. Your saved data is not in it. Send that one file to a friend.`); } catch (e) { note(plain(e), true); }
  }
  async function doImport() {
    try {
      const r = await call('forgeImport'); if (!r || !r.ok) return;
      await refresh(true); select(r.tab.id); note('Imported. It has NOT been opened. Read the warning, then press OPEN IT if you want to run it.');
    } catch (e) { note(plain(e), true); }
  }
  function select(id) { closeLive(); S.cur = id; S.view = 'tab'; S.verOpen = false; S.codeOpen = false; S.notice = ''; draw(); }

  // ---------------------------------------------------------------- running a tab (the cage)
  function themeNow() {
    const cs = getComputedStyle(document.documentElement), v = (n) => cs.getPropertyValue(n).trim();
    return L.cleanTheme({ bg: v('--void'), fg: v('--g-hot'), accent: v('--g'), dim: v('--g-soft'), panel: v('--panel'), edge: v('--panel-edge'), warn: v('--amber'), bad: v('--red') });
  }
  function closeLive() {
    const lv = S.live; if (!lv) return;
    S.live = null; clearInterval(lv.timer); try { lv.relay.terminate(); } catch {}
    try { lv.frame.remove(); } catch {}
    call('forgeClose', lv.host).catch(() => {});
  }
  async function stopLive(why, box, only) {
    const lv = S.live; if (!lv || (only && only !== lv)) return; // `only`: a late call about an older tab must not stop the new one
    const host = lv.host, id = lv.tabId;
    S.live = null; clearInterval(lv.timer); try { lv.relay.terminate(); } catch {} // at once: nothing more from this tab is listened to while the kill is on its way
    try { await call('forgeKill', host); } catch {}
    try { lv.frame.remove(); } catch {}
    call('forgeClose', host).catch(() => {});
    const b = box || lv.box; if (!b || !b.isConnected || S.cur !== id) return; // a late stop must never write into another tab's view
    b.textContent = '';
    const g = h('div', 'fg-gate');
    g.append(h('div', 'fg-gt', 'THIS TAB WAS STOPPED'), h('div', 'fg-gp', why), btn('OPEN IT AGAIN', 'fg-main', () => { b.textContent = ''; openTab(id, b); }));
    b.appendChild(g);
  }
  // the bridge: one handler for the whole page. Whoever is not the live frame's own window is ignored.
  // A tab has no reason to message this window, and e.data must NEVER be read here: reading it is what unpacks it on this page's own thread.
  window.addEventListener('message', (e) => {
    const lv = S.live; if (lv && e.source === lv.frame.contentWindow) stopLive('It sent a message FORGE does not accept, so HYPERSPACE stopped it.', null, lv);
  });
  function fromRelay(lv, d) { // checked and copied by relay.js
    if (S.live !== lv) return;
    if (d.bad) { stopLive(d.bad === 'many' ? 'It sent far too many messages in one second, so HYPERSPACE stopped it.' : 'It sent a message FORGE does not accept, so HYPERSPACE stopped it.', null, lv); return; }
    const m = d.m, now = Date.now();
    if (m.forge !== 1 || typeof m.op !== 'string') return;
    const reply = (o) => { try { lv.relay.postMessage({ forge: 1, re: m.id, ...o }); } catch {} };
    const idOk = Number.isSafeInteger(m.id);
    if (m.op === 'nested') { stopLive('It tried to open a hidden page inside itself, which is a way to get around the locked box, so HYPERSPACE stopped it.', null, lv); return; }
    if (m.op === 'pong') { lv.pong = now; return; }
    if (m.op === 'hello') { lv.pong = now; try { lv.relay.postMessage({ forge: 1, op: 'theme', theme: themeNow() }); } catch {} return; }
    if (!idOk) return;
    if (m.op === 'load') { call('forgeDataLoad', lv.tabId).then((d) => reply({ ok: true, data: d })).catch(() => reply({ ok: false, error: 'failed' })); return; }
    if (m.op === 'save') {
      if (typeof m.data !== 'string' || L.byteLen(m.data) > L.MAX_DATA) return reply({ ok: false, error: 'too-big' });
      if (!lv.lim.take()) return reply({ ok: false, error: 'rate' });
      call('forgeDataSave', lv.tabId, m.data).then((r) => reply(r)).catch(() => reply({ ok: false, error: 'failed' }));
    }
  }
  async function openTab(id, box, tries = 0) {
    box = box || el.body.querySelector('.fg-frame'); if (!box) return;
    closeLive(); box.textContent = '';
    let r; try { r = await call('forgeOpen', id); } catch (e) { note(plain(e), true); return; }
    if (S.cur !== id) { call('forgeClose', r.host).catch(() => {}); return; }
    const f = document.createElement('iframe');
    f.className = 'fg-iframe'; f.title = r.tab.name;
    f.setAttribute('sandbox', 'allow-scripts'); // no allow-same-origin, no popups, no top navigation, no forms, no downloads
    f.setAttribute('referrerpolicy', 'no-referrer'); f.setAttribute('allow', '');
    const lv = S.live = { box, frame: f, host: r.host, tabId: id, pong: Date.now(), lim: L.makeLimiter(8, 4), winStart: Date.now(), t0: Date.now(), count: 0, chars: 0, miss: 0, timer: 0, lastTheme: '' };
    lv.timer = setInterval(() => {
      if (S.live !== lv) return;
      const now = Date.now();
      try { lv.relay.postMessage({ forge: 1, op: 'ping', n: now }); } catch {}
      let w = box.querySelector('.fg-hang');
      if (now - lv.pong > 6000 && !w) { w = h('div', 'fg-hang'); w.append(h('span', '', 'THIS TAB IS NOT ANSWERING.'), btn('STOP IT', 'danger', () => stopLive('It stopped answering, so you stopped it.', box, lv))); box.appendChild(w); }
      else if (now - lv.pong <= 6000 && w) w.remove();
      call('forgeInfo', lv.host).then((i) => { if (i && i.found) { lv.miss = 0; lv.seen = true; } else if (i && i.transient) lv.miss = 0; else if (S.live === lv && i && ++lv.miss >= 3 && now - lv.t0 > 4000) { if (!lv.seen && tries < 1) { closeLive(); openTab(id, box, tries + 1); return; } stopLive('It tried to go to another address, so HYPERSPACE stopped it. (It could not reach anything: the box stays shut.)', box, lv); } }).catch(() => {});
      if (now - lv.pong > 30000) stopLive('It did not answer for 30 seconds, so HYPERSPACE stopped it.', box, lv);
      const th = JSON.stringify(themeNow()); if (th !== lv.lastTheme && now - lv.pong < 6000) { lv.lastTheme = th; try { lv.relay.postMessage({ forge: 1, op: 'theme', theme: JSON.parse(th) }); } catch {} }
    }, 2000);
    const verify = async () => { // the frame must run in its own process, or it does not run at all (checked in the main process from the frame tree)
      let info = null; for (let k = 0; k < 40 && S.live === lv; k++) { try { info = await call('forgeInfo', r.host); } catch {} if (info && info.found) break; await new Promise((x) => setTimeout(x, 150)); }
      if (S.live !== lv) return;
      if (info && info.found) lv.seen = true; lv.info = info; box.dataset.sep = info && info.separate ? '1' : '0';
      if ((!info || !info.found) && tries < 1) { closeLive(); openTab(id, box, tries + 1); return; } // the frame never showed up (a process that was just stopped): try once more
      if (!info || !info.found || !info.separate) stopLive('HYPERSPACE could not confirm this tab runs in its own separate process on this computer, so it was stopped at once.', box, lv);
      else { const s = box.querySelector('.fg-sepnote') || box.appendChild(h('div', 'fg-sepnote')); s.textContent = `LOCKED BOX · own process ${info.pid} · no internet · never type a password or card number into a tab`; }
    };
    lv.relay = new Worker('../modules/forge/relay.js'); lv.relay.onmessage = (e) => fromRelay(lv, e.data);
    lv.relay.onerror = () => stopLive('It sent a message FORGE does not accept, so HYPERSPACE stopped it.', null, lv);
    const ch = new MessageChannel(); lv.relay.postMessage(0, [ch.port1]);
    f.addEventListener('load', () => { try { f.contentWindow.postMessage({ forge: 1, op: 'port' }, '*', [ch.port2]); } catch {} }, { once: true });
    f.src = r.url;
    box.appendChild(f);
    verify();
    refresh(true);
  }
  H.on && H.on('forge', (ev) => {
    if (!ev || ev.t !== 'killed' || !S.live || S.live.host !== ev.host) return;
    stopLive(ev.why === 'memory' ? 'It used too much memory, so HYPERSPACE stopped it.' : ev.why === 'frame' ? 'It tried to open a hidden page inside itself, which is a way to get around the locked box, so HYPERSPACE stopped it.' : 'It was stopped.');
  });

  // ---------------------------------------------------------------- writing with Claude (no tools) + the code rain
  const waits = new Map(); let evHooked = false;
  function askClaude({ system, text, onText }) {
    return new Promise((resolve, reject) => {
      const key = 'forge-' + Math.random().toString(36).slice(2, 12);
      if (!evHooked) { evHooked = true; H.on('claude-ev', (ev) => { const w = ev && waits.get(ev.key); if (w) w(ev); }); }
      let acc = '';
      const done = (err, val) => { waits.delete(key); clearTimeout(timer); try { call('claudeApiForget', key); } catch {} err ? reject(err) : resolve(val); };
      const timer = setTimeout(() => { try { call('claudeApiStop', key); } catch {} done(new Error('Claude took longer than 4 minutes.')); }, 240000);
      waits.set(key, (ev) => {
        if (ev.t === 'text') { acc += ev.delta || ''; onText(acc, false); }
        else if (ev.t === 'think') onText(acc, true);
        else if (ev.t === 'result') done(null, { text: acc, cost: ev.cost, month: ev.month, budget: ev.budget });
        else if (ev.t === 'err') done(Object.assign(new Error(ev.text || 'Claude error'), { noKey: !!ev.noKey }));
        else if (ev.t === 'exit') done(Object.assign(new Error('Stopped.'), { stopped: true }));
      });
      call('claudeApiSend', { key, scope: 'general', text, effort: 'low', model: S.model || undefined, history: [], bare: { system } })
        .then((r) => { if (!r || !r.ok) done(Object.assign(new Error((r && r.error) || 'Claude did not start.'), { noKey: !!(r && r.noKey) })); })
        .catch(done);
      S.mk && (S.mk.key = key);
    });
  }
  async function start({ kind, request, tabId }) {
    request = String(request || '').trim(); if (!request || S.mk) return;
    await engine();
    if (!ready()) { note('Writing tabs needs your Claude API key first (Settings > GENERAL > CLAUDE API).', true); return; }
    let base = ''; if (kind === 'change') base = await call('forgeSource', tabId);
    if (base.length > L.MAX_CHANGE) { note(`This tab is too big to change by asking (over ${Math.round(L.MAX_CHANGE / 1000)},000 characters): the answer would not fit and you would pay for nothing. Edit its CODE by hand, or ask for a new smaller tab.`, true); return; }
    const prev = tabId ? tab() : null;
    S.mk = { kind, request, tabId, t0: Date.now(), chars: 0, thinking: false, phase: 'ASKING', pct: 3, code: '', skipped: reduced(), expect: kind === 'change' ? Math.max(6000, base.length * 1.05) : 9000, key: '' };
    closeLive(); S.view = 'make'; draw();
    const mk = S.mk;
    try {
      const text = kind === 'change' ? L.changePrompt(base, request) : L.createPrompt(request);
      const r = await askClaude({ system: L.SYSTEM, text, onText: (acc, think) => {
        mk.thinking = think && !acc; mk.chars = acc.length; mk.code = acc;
        if (acc) { mk.phase = 'WRITING'; mk.pct = Math.min(92, 6 + 86 * Math.min(1, acc.length / mk.expect)); } else mk.phase = think ? 'THINKING' : 'ASKING';
      } });
      mk.phase = 'CHECKING'; mk.pct = 96; mk.code = r.text;
      let html = L.extractHtml(r.text); const bad = html ? L.checkHtml(html) : 'Claude answered, but there was no page in the answer. Try asking again in other words.';
      if (bad) throw Object.assign(new Error(bad), { soft: true, cost: r.cost });
      const c = L.cleanHtml(html); html = c.html;
      let saved;
      if (kind === 'change') { await call('forgeAddVersion', tabId, html, request, 'ai'); saved = tabId; }
      else { const m = /<title[^>]*>([^<]{1,60})<\/title>/i.exec(html); const t = await call('forgeCreate', { name: (m && m[1].trim()) || request.slice(0, 40), html, note: request, origin: 'ai' }); saved = t.id; }
      mk.phase = 'READY'; mk.pct = 100; mk.done = true; mk.cost = r.cost; mk.removed = c.removed;
      await engine(); await refresh(true);
      mk.finish = () => { S.mk = null; S.cur = saved; S.view = 'tab'; draw(); note(`${kind === 'change' ? 'Changed' : 'Made'} it. Claude cost ${L.money(r.cost)} on your key${r.month != null ? ` (${L.money(r.month)} this month)` : ''}.${c.removed ? ` ${c.removed} link(s) to the outside were taken out: tabs have no internet.` : ''} UNDO is in the bar if you do not like it.`); };
      paintMake(true);
      setTimeout(() => { if (S.mk === mk) mk.finish(); }, mk.skipped ? 250 : 1100);
    } catch (e) {
      const stopped = e && e.stopped; S.mk = null; stopRain();
      S.cur = prev ? prev.id : null; S.view = prev ? 'tab' : 'home'; await engine(); draw();
      note(stopped ? 'Stopped. Nothing was changed.' : plain(e) + (e && e.soft ? ' Nothing was changed.' : '') + (e && e.cost ? ` (That try cost ${L.money(e.cost)}.)` : ''), !stopped);
    }
  }
  let rain = null;
  function drawMake() {
    const mk = S.mk; if (!mk) { S.view = 'home'; return draw(); }
    el.head.append(h('span', 'glyph', '◈'), document.createTextNode(mk.kind === 'change' ? ' CHANGING YOUR TAB' : ' FORGING YOUR TAB'));
    const w = h('div', 'fg-make');
    const cv = h('canvas', 'fg-rain'); cv.setAttribute('aria-hidden', 'true');
    const box = h('div', 'fg-mbox');
    box.append(h('div', 'fg-mreq', mk.request), h('div', 'fg-mbar', ''), h('div', 'fg-mline', ''), h('div', 'fg-mfine', ''));
    const row = h('div', 'fg-row');
    row.append(btn('STOP', 'danger', () => { if (mk.key) call('claudeApiStop', mk.key); }), btn(mk.skipped ? 'SHOW THE RAIN' : 'SKIP THE ANIMATION', '', (e) => { mk.skipped = !mk.skipped; e.target.textContent = mk.skipped ? 'SHOW THE RAIN' : 'SKIP THE ANIMATION'; w.classList.toggle('skip', mk.skipped); startRain(cv); }));
    box.appendChild(row);
    w.append(cv, box); w.classList.toggle('skip', mk.skipped);
    el.body.appendChild(w);
    startRain(cv); paintMake();
  }
  function paintMake(final) {
    const mk = S.mk; if (!mk) return;
    const bar = el.body.querySelector('.fg-mbar'), line = el.body.querySelector('.fg-mline'), fine = el.body.querySelector('.fg-mfine');
    if (!bar) return;
    const n = Math.round(mk.pct / 10);
    bar.textContent = '█'.repeat(n) + '░'.repeat(10 - n) + ' ' + Math.round(mk.pct) + '%';
    const secs = Math.round((Date.now() - mk.t0) / 1000);
    line.textContent = `${mk.phase} · ${mk.chars.toLocaleString()} characters written · ${secs}s`;
    fine.textContent = mk.done ? (mk.kind === 'change' ? 'Done. Opening your changed tab.' : 'Done. Opening your tab.') : 'This follows what Claude has really sent so far. It can take a minute or two.';
  }
  function startRain(cv) {
    stopRain(); const mk = S.mk;
    if (!mk || mk.skipped || reduced()) return;
    const ctx = cv.getContext('2d'); const fs = 14; let cols = [], W = 0, Hh = 0, last = 0;
    const KANA = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ01';
    const size = () => { const r = cv.getBoundingClientRect(); W = cv.width = Math.max(100, r.width | 0); Hh = cv.height = Math.max(100, r.height | 0); cols = Array.from({ length: Math.ceil(W / fs) }, (_, i) => ({ y: -Math.random() * Hh, v: 5 + Math.random() * 9, p: (i * 131) % 997 })); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, Hh); };
    size();
    const step = (t) => {
      if (!rain || S.mk !== mk) return;
      rain.raf = requestAnimationFrame(step);
      if (!shown() || t - last < 45) return; last = t;
      if (cv.clientWidth !== W) size();
      ctx.fillStyle = mk.done ? 'rgba(0,0,0,.22)' : 'rgba(0,4,0,.16)'; ctx.fillRect(0, 0, W, Hh);
      ctx.font = fs + 'px monospace';
      // the rain is made of the code that is really arriving; before any arrives it is katakana
      const src = mk.code.replace(/\s+/g, ' ').slice(-4000);
      for (const c of cols) {
        const x = cols.indexOf(c) * fs;
        const g = src.length > 40 ? src[(c.p += 1 + (c.v | 0)) % src.length] : KANA[(Math.random() * KANA.length) | 0];
        ctx.fillStyle = '#eafff0'; ctx.fillText(g, x, c.y);
        ctx.fillStyle = mk.done ? '#9dffb8' : '#00ff6e'; ctx.fillText(src.length > 40 ? src[(c.p + 7) % src.length] : KANA[(Math.random() * KANA.length) | 0], x, c.y - fs);
        c.y += c.v * 0.9;
        if (c.y > Hh + fs) { c.y = -Math.random() * 120; c.v = 5 + Math.random() * 9; }
      }
    };
    rain = { raf: requestAnimationFrame(step) };
  }
  function stopRain() { if (rain) cancelAnimationFrame(rain.raf); rain = null; }
  setInterval(() => { if (S.mk && shown()) paintMake(); }, 250);

  // ---------------------------------------------------------------- start
  let booted = false;
  async function boot() {
    if (booted) { await refresh(true); await engine(); draw(); return; }
    booted = true;
    try { await refresh(); await engine(); drawMeter(); if (S.view === 'home') draw(); } catch (e) { el.body.textContent = 'FORGE could not start: ' + plain(e); }
  }
  if (typeof HS !== 'undefined' && HS.onView) HS.onView((v) => { if (v === 'forge') boot(); else if (S.live) closeLive(); });
  window.hsForge = { S, boot, start, openTab, stopLive, refresh, select, draw, themeNow };
})();
