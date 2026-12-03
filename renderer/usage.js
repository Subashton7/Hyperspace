// USAGE: quietly counts which buttons get clicked (and which never are), so we can later decide what to tuck away.
// Local only: saved in this PC's localStorage ('hs-usage'), never sent anywhere. It does not move or hide anything.
// API: window.hsUsage.report({ limit }) -> least-used first · .data() raw · .reset() · .scan() register buttons on the open page
// Settings > LAYOUT shows a read-only LEAST USED BUTTONS card with a reset.
// After 14 days of counting the card also lists SUGGESTED TO TUCK AWAY: buttons that were on screen on most visits to
// their page but were clicked 0-1 times. Only a suggestion (nothing moves); each has DISMISS. Before that it says
// "collecting, N days to go". Visits, the start date and dismissed keys live in localStorage 'hs-usage-meta'.
(() => {
  const KEY = 'hs-usage';
  const MAX = 1500; // safety cap on how many controls we remember
  const CONTROL = 'button, a[href], [role="button"], [role="tab"], select, input[type="checkbox"], input[type="radio"], input[type="range"], label.switch, .chip, .nav, [data-act], [data-view]';
  const LISTY = '.tbody, table, ul, ol, [role="list"], [role="listbox"], .sc-track, .sc-list, #sc-list, .cr-rows, .note-list, .notes-list, .todo-list';
  const today = () => new Date().toISOString().slice(0, 10);
  const META = 'hs-usage-meta', WAIT_DAYS = 14;

  let db = {};
  try { db = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { db = {}; }
  if (typeof db !== 'object' || Array.isArray(db)) db = {};
  let saveT = 0;
  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} }, 1500); };
  // meta: { start: 'YYYY-MM-DD', visits: { view: n, '*': n }, dismissed: [key] }
  let meta = {};
  try { meta = JSON.parse(localStorage.getItem(META) || '{}') || {}; } catch { meta = {}; }
  if (typeof meta !== 'object' || Array.isArray(meta)) meta = {};
  if (!meta.start) meta.start = Object.values(db).reduce((m, e) => (e && e.first && e.first < m ? e.first : m), today()); // older installs: count from the first button seen
  if (!meta.visits || typeof meta.visits !== 'object') meta.visits = {};
  if (!Array.isArray(meta.dismissed)) meta.dismissed = [];
  const saveMeta = () => { try { localStorage.setItem(META, JSON.stringify(meta)); } catch {} };
  saveMeta();
  window.addEventListener('beforeunload', () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} saveMeta(); });

  const clean = (s) => String(s || '').replace(/\s+/g, ' ').replace(/\d+([.,:]\d+)*/g, '#').trim().slice(0, 40);
  const viewOf = (el) => (el.closest('.view')?.id || '').replace(/^view-/, '') || (el.closest('.titlebar, .titlebar-ctrl') ? 'titlebar' : el.closest('nav, .sidebar, #sidebar, .side') ? 'sidebar' : 'app');
  // the panel title without its live numbers / hints
  function panelName(el) {
    const head = el.closest('.panel')?.querySelector('.panel-head');
    if (!head) return '';
    let t = '';
    for (const n of head.childNodes) if (n.nodeType === 3) t += n.textContent;
    return clean(t);
  }
  const labelOf = (el) => clean(el.getAttribute('aria-label') || el.textContent || el.title || el.getAttribute('placeholder') || el.value || el.tagName.toLowerCase());
  const DATA = ['view', 'act', 'action', 'pa', 'st', 'k', 'kind', 'mode', 'tab', 'page', 'id', 'cmd', 'sort', 'sec', 'preset'];

  // a stable name for a control: id, then data-* attributes, then page + panel + text
  function keyOf(el) {
    if (el.id && !/\d{3,}/.test(el.id)) return '#' + el.id;
    const v = viewOf(el);
    for (const d of DATA) {
      const val = el.dataset?.[d];
      if (val != null && val !== '' && val.length < 40) return `${v}:${d}=${val}`;
    }
    const p = panelName(el);
    if (el.closest(LISTY)) return `${v}:${p || 'list'}:list row`;
    const lab = labelOf(el);
    if (!lab || lab === '#') return null;
    return `${v}:${p ? p + ':' : ''}${lab}`;
  }

  function entry(el, key) {
    let e = db[key];
    if (!e) {
      if (Object.keys(db).length >= MAX) return null;
      e = db[key] = { n: 0, first: today(), last: '', label: '', view: viewOf(el) };
    }
    const lab = labelOf(el); if (lab && lab !== '#') e.label = lab;
    const p = panelName(el); if (p) e.panel = p;
    return e;
  }

  // count every click (capture phase, so controls that stop the event still count)
  document.addEventListener('click', (ev) => {
    if (!ev.isTrusted && !window.__hsUsageTest) return; // ignore clicks made by code
    const el = ev.target?.closest?.(CONTROL);
    if (!el || el.closest('.hs-usage-card')) return; // the card's own buttons don't count
    const key = keyOf(el); if (!key) return;
    const e = entry(el, key); if (!e) return;
    e.n += 1; e.last = today();
    save();
  }, true);

  // register the buttons that are on screen, so the ones never clicked show up too
  const visible = (el) => el.offsetParent !== null || el.getClientRects().length > 0;
  // visit = true when a page was just opened: then each control on screen gets seen+1 (once per visit) and the page's
  // visit count goes up, so "seen on most visits" can be worked out later.
  function scan(root, visit) {
    let added = 0;
    const roots = root ? [root] : [document.querySelector('.view.active'), document.querySelector('.titlebar-ctrl'), document.querySelector('nav')].filter(Boolean);
    const seenNow = new Set();
    for (const r of roots) {
      for (const el of r.querySelectorAll(CONTROL)) {
        if (el.closest(LISTY) || el.closest('.hs-arrange-bar, .hs-grab, .hs-usage-card') || !visible(el)) continue;
        const key = keyOf(el); if (!key) continue;
        if (!db[key]) { if (entry(el, key)) added++; }
        if (visit && db[key] && !seenNow.has(key)) { seenNow.add(key); db[key].seen = (db[key].seen || 0) + 1; }
      }
    }
    if (visit) {
      const v = (document.querySelector('.view.active')?.id || '').replace(/^view-/, '');
      if (v) meta.visits[v] = (meta.visits[v] || 0) + 1;
      meta.visits['*'] = (meta.visits['*'] || 0) + 1;
      saveMeta();
    }
    if (added || visit) save();
    return added;
  }

  // ---------- suggestions (after WAIT_DAYS) ----------
  const daysSince = (d) => Math.floor((Date.parse(today()) - Date.parse(d)) / 864e5);
  const daysLeft = () => Math.max(0, WAIT_DAYS - daysSince(meta.start || today()));
  const PAGE_WIDE = new Set(['titlebar', 'sidebar', 'app']); // on screen whatever page is open
  function suggestions() {
    if (daysLeft() > 0) return [];
    const out = [];
    for (const [key, e] of Object.entries(db)) {
      if (!e || e.n > 1 || meta.dismissed.includes(key)) continue;
      const visits = meta.visits[PAGE_WIDE.has(e.view) ? '*' : e.view] || 0;
      if (visits < 3 || !e.seen) continue;
      const share = e.seen / visits;
      if (share > 0.5) out.push({ key, ...e, visits, share: Math.min(1, share) });
    }
    out.sort((a, b) => b.share - a.share || a.n - b.n || b.seen - a.seen);
    return out;
  }
  function dismiss(key) { if (!meta.dismissed.includes(key)) meta.dismissed.push(key); saveMeta(); render(); }
  function undismissAll() { meta.dismissed = []; saveMeta(); render(); }
  let scanT = 0;
  const scanSoon = () => { clearTimeout(scanT); scanT = setTimeout(() => scan(null, true), 1200); };
  try { HS.onView(() => { scanSoon(); renderSoon(); }); } catch {}
  setTimeout(() => scan(null, true), 4000);

  function report(opts = {}) {
    const limit = opts.limit ?? 30;
    const list = Object.entries(db).map(([key, e]) => ({ key, ...e }));
    list.sort((a, b) => a.n - b.n || String(a.last || '0').localeCompare(String(b.last || '0')) || a.first.localeCompare(b.first));
    return limit ? list.slice(0, limit) : list;
  }
  function reset() { db = {}; meta = { start: today(), visits: {}, dismissed: [] }; saveMeta(); try { localStorage.setItem(KEY, '{}'); } catch {} render(); }

  // ---------- Settings > LAYOUT: read-only card ----------
  function settingsPage() {
    const wrap = document.querySelector('#view-settings .set-wrap'); const tabs = document.getElementById('set-tabs');
    if (!wrap || !tabs) return null;
    if (!tabs.querySelector('[data-st="layout"]')) {
      const b = document.createElement('button'); b.dataset.st = 'layout'; b.textContent = 'LAYOUT';
      const about = tabs.querySelector('[data-st="about"]'); tabs.insertBefore(b, about || null);
    }
    let page = document.getElementById('set-layout');
    if (!page) {
      page = document.createElement('div'); page.id = 'set-layout'; page.className = 'set-page hidden'; page.dataset.page = 'layout';
      wrap.appendChild(page);
      try { if (localStorage.getItem('settingsTab') === 'layout') tabs.querySelector('[data-st="layout"]').click(); } catch {}
    }
    return page;
  }
  window.hsSettingsLayoutPage = settingsPage;

  let card = null; let showAll = false;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function render() {
    const page = settingsPage(); if (!page) return;
    if (!card || !page.contains(card)) {
      card = document.createElement('div'); card.className = 'panel set-card hs-usage-card'; card.id = 'hs-usage-card';
      page.prepend(card);
      card.addEventListener('click', (e) => {
        if (e.target.closest('.hsu-reset')) { if (confirm('Forget all button counts and start counting again?')) { reset(); try { toast('USAGE COUNTS RESET'); } catch {} } }
        if (e.target.closest('.hsu-more')) { showAll = !showAll; render(); }
        if (e.target.closest('.hsu-refresh')) { scan(); render(); }
        const d = e.target.closest('[data-hsu-dismiss]'); if (d) dismiss(d.dataset.hsuDismiss);
        if (e.target.closest('.hsu-undismiss')) undismissAll();
      });
    }
    const all = report({ limit: 0 });
    const never = all.filter((x) => !x.n).length;
    const list = showAll ? all.slice(0, 200) : all.slice(0, 15);
    const since = all.reduce((m, x) => (x.first < m ? x.first : m), today());
    card.innerHTML = `<div class="panel-head"><span class="glyph">◔</span> LEAST USED BUTTONS <span class="hint">counting since ${esc(since)}</span></div>
      <div class="set-body hsu-body">
        <p class="hsu-note">HYPERSPACE quietly counts which buttons you click, on this PC only (nothing is ever sent anywhere). Later this helps decide what to tuck away. Nothing has been moved or hidden.</p>
        <p class="hsu-sum"><b>${all.length}</b> buttons seen · <b>${never}</b> never clicked · <b>${all.reduce((s, x) => s + x.n, 0)}</b> clicks counted</p>
        ${tuckHtml()}
        <div class="hsu-list">${list.length ? list.map((x) => `<div class="hsu-row${x.n ? '' : ' never'}"><span class="hsu-n">${x.n}</span><span class="hsu-lab" title="${esc(x.key)}">${esc(x.label || x.key)}</span><span class="hsu-where">${esc(x.view)}${x.panel ? ' · ' + esc(x.panel) : ''}</span><span class="hsu-last">${x.last ? 'last ' + esc(x.last) : 'never'}</span></div>`).join('') : '<div class="hsu-row never">Nothing counted yet. Visit a few pages first.</div>'}</div>
        <div class="hsu-acts"><button class="chip hsu-more">${showAll ? 'SHOW FEWER' : 'SHOW MORE'}</button><button class="chip hsu-refresh" title="Look for buttons on the page you are on">SCAN THIS PAGE</button><button class="chip hsu-reset">RESET COUNTS</button></div>
      </div>`;
  }
  function tuckHtml() {
    const left = daysLeft();
    if (left > 0) return `<div class="hsu-tuck"><div class="hsu-tuck-h">SUGGESTED TO TUCK AWAY</div><p class="hsu-note">collecting, <b>${left}</b> day${left === 1 ? '' : 's'} to go (counting since ${esc(meta.start)}). After two weeks this lists buttons you see on most visits but hardly ever click.</p></div>`;
    const sug = suggestions();
    const nd = meta.dismissed.length;
    return `<div class="hsu-tuck"><div class="hsu-tuck-h">SUGGESTED TO TUCK AWAY <span class="hint">on screen most visits, clicked 0-1 times · only a suggestion, nothing is moved</span></div>
      ${sug.length ? `<div class="hsu-list hsu-tuck-list">${sug.slice(0, 25).map((x) => `<div class="hsu-row hsu-trow"><span class="hsu-n">${x.n}</span><span class="hsu-lab" title="${esc(x.key)}">${esc(x.label || x.key)}</span><span class="hsu-where">${esc(x.view)}${x.panel ? ' · ' + esc(x.panel) : ''} · seen ${Math.round(x.share * 100)}% of visits</span><button class="chip hsu-dis" data-hsu-dismiss="${esc(x.key)}" title="Keep this one: stop suggesting it">DISMISS</button></div>`).join('')}</div>`
        : '<p class="hsu-note">Nothing to suggest: every button you see often gets used.</p>'}
      ${nd ? `<div class="hsu-acts"><button class="chip hsu-undismiss">SHOW ${nd} DISMISSED AGAIN</button></div>` : ''}</div>`;
  }
  let renderT = 0;
  const renderSoon = () => { clearTimeout(renderT); renderT = setTimeout(() => { if (HS.view === 'settings') render(); }, 300); };
  setTimeout(() => { try { render(); } catch {} }, 1500);

  window.hsUsage = { report, reset, scan, data: () => db, render, keyOf, suggestions, dismiss, meta: () => JSON.parse(JSON.stringify(meta)), daysLeft, _meta: () => meta /* dev/test: live object */ };
})();
