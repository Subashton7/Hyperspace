// ADDONS (renderer side): adds each addon's side-menu button, page area, styles and scripts. The list comes from the
// main process (src/addons.js); with no `personal/` folder it is empty and this does nothing. Must load before tabs.js.
// An addon with "embed": "claude" gets no menu button: it lives at the bottom of the CLAUDE tab in a folding
// "UNDER CONSTRUCTION" area (showView('<its view>') opens the CLAUDE tab with that area unfolded).
// An addon with "embed": "todo" gets no menu button either: it is its own panel under the list in the TO-DO tab (#td-addons).
// An addon with "embed": "none" gets no button and no page: only its css + js load (it plugs into a page that's there,
// e.g. personal/grab adds GET A TRACK to MUSIC's + ADD menu through CRATE.addMenuItem).
(() => {
  const list = hs.addons || [];
  if (!list.length || hs.remote) return;
  const settings = $('.nav[data-view="settings"]'), main = $('main');
  const load = (a) => {
    for (const c of a.css) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = c; document.head.appendChild(l); }
    for (const j of a.js) { const sc = document.createElement('script'); sc.src = j; sc.async = false; document.body.appendChild(sc); }
  };
  const embedded = {}; // view -> details element in the CLAUDE tab
  // GROUPS (2026-11-22): several addons share one menu button, with a sub-tab strip along the top of each page.
  // Every member keeps its own page (#view-<view>) and view name, so the pages themselves need no changes.
  // An addon joins with "group": "<key>" (and "tab": "<sub-tab label>" if it differs from its label).
  // If the key is also a member's view (videobench), that page is the group's home; otherwise the button opens
  // the member you used last.
  // A group can also be described by one member's addon.json: "groupDef": { label, order, cls, title, icon, pageCls }
  // (cls = an extra class on the menu button, pageCls = on each member page; their styles live in that addon's css).
  // The home page can also be a MODULE's tab (VIDEO BENCH is in the VIDEO module since 2026-11-24): then the module part
  // below makes its button and page, and the group's add-on pages (REEL EDITOR) join that button and get the strip.
  const GROUPS = {
    videobench: { order: ['videobench', 'reeleditor'] },
  };
  const modTabs = {}; // visible module tabs: view -> label
  for (const m of (window.hs && !hs.remote && Array.isArray(hs.modules) ? hs.modules : [])) for (const t of m.tabs || []) if (!t.hidden) modTabs[t.view] = t.label;
  const groupOf = {}; // member view -> group key
  const members = {}; // group key -> [{view, label}]
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  function strip(g) {
    const s = document.createElement('div'); s.className = `grp-strip grp-${g}`;
    for (const m of members[g]) {
      const b = document.createElement('button'); b.dataset.v = m.view; b.textContent = m.label;
      b.addEventListener('click', () => window.showView(m.view));
      s.appendChild(b);
    }
    return s;
  }
  function addStrip(g, view) { // keep the strip as the page's first child even when the page redraws itself
    const sec = document.getElementById(`view-${view}`); if (!sec) return;
    const put = () => {
      let s = sec.querySelector(':scope > .grp-strip');
      if (!s) { s = strip(g); sec.insertBefore(s, sec.firstChild); } else if (sec.firstChild !== s) sec.insertBefore(s, sec.firstChild);
      s.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
    };
    put(); new MutationObserver(put).observe(sec, { childList: true });
  }
  const claudeTabs = window.hsClaudeTabs = []; // extra pages inside the CLAUDE tab (renderer/claude.js draws their switch buttons)
  function underConstruction() {
    let d = $('#cl-uc');
    if (d) return d;
    const host = $('#view-claude'); if (!host) return null;
    d = document.createElement('details'); d.id = 'cl-uc';
    const sm = document.createElement('summary');
    sm.innerHTML = '<b>UNDER CONSTRUCTION</b><span>experimental extras, still being built</span>';
    d.appendChild(sm);
    try { d.open = localStorage.getItem('hs-cl-uc') === '1'; } catch {}
    d.addEventListener('toggle', () => { try { localStorage.setItem('hs-cl-uc', d.open ? '1' : '0'); } catch {} if (typeof HS !== 'undefined') HS.viewListeners.forEach((fn) => { try { fn(HS.view); } catch {} }); });
    host.appendChild(d);
    return d;
  }
  for (const a of list) if (a.group && a.groupDef && !GROUPS[a.group]) GROUPS[a.group] = a.groupDef; // groups an addon describes itself
  for (const a of list) {
    if (a.embed === 'none') { load(a); continue; }
    const host = a.view === 'experts' ? $('#ai-experts') : null; // EXPERTS lives inside the CLAUDE tab: no menu button of its own
    if (host) {
      const d = document.createElement('div'); d.id = `view-${a.view}`; d.className = 'ai-embed'; host.appendChild(d);
      load(a); continue;
    }
    if (a.embed === 'claudetab') { // its own page inside the CLAUDE tab, reached by a switch next to CLAUDE | EXPERTS (renderer/claude.js)
      const vc = $('#view-claude');
      if (vc) {
        const w = document.createElement('div'); w.id = `cl-${a.view}`; w.className = 'cl-subpage'; w.hidden = true;
        const d = document.createElement('div'); d.id = `view-${a.view}`; if (a.title) d.title = a.title;
        w.appendChild(d); vc.appendChild(w);
        if (a.view === 'workflow') window.hsWorkflowEl = w;
        else { claudeTabs.push({ view: a.view, label: a.tab || a.label, el: w, root: d }); embedded[a.view] = { claude: true }; }
        load(a); continue;
      }
    }
    if (a.embed === 'crate-vj') { // VJ PLAYER: a launch panel inside MUSIC > VJ instead of its own tab
      const ctrl = $('#cr-vjwrap .vj-ctrl');
      if (ctrl) {
        const d = document.createElement('div'); d.id = `view-${a.view}`; d.className = 'vjp-embed';
        if (a.title) d.title = a.title;
        ctrl.insertBefore(d, ctrl.firstChild); embedded[a.view] = { crate: true };
        load(a); continue;
      }
    }
    if (a.embed === 'claude') {
      const uc = underConstruction();
      if (uc) {
        const box = document.createElement('div'); box.className = 'cl-uc-item';
        if (a.title) box.title = a.title;
        const d = document.createElement('div'); d.id = `view-${a.view}`; d.className = 'cl-uc-body';
        box.append(d); uc.appendChild(box); embedded[a.view] = uc;
        load(a); continue;
      }
    }
    if (a.embed === 'todo') { // its own framed panel under the list in the TO-DO tab, no menu button
      const slot = $('#td-addons');
      if (slot) {
        const d = document.createElement('div'); d.id = `view-${a.view}`; d.className = 'td-addon';
        if (a.title) d.title = a.title;
        slot.appendChild(d); embedded[a.view] = { todo: d };
        load(a); continue;
      }
    }
    // "into": "<view>": when an installed module has that page (e.g. "markets"), this add-on becomes one of its
    // sub-tabs instead of getting its own menu button. The module collects window.hsInto[<view>] = [{ view, label, el }]
    // and moves the element into its page; without the module the add-on falls through to a normal button below.
    if (a.into && Array.isArray(hs.modules) && hs.modules.some((m) => (m.tabs || []).some((t) => t.view === a.into))) {
      const d = document.createElement('div'); d.id = `view-${a.view}`; d.hidden = true; if (a.title) d.title = a.title;
      main.appendChild(d); // parked here until the module's page script moves it into its own page
      const into = (window.hsInto = window.hsInto || {});
      (into[a.into] = into[a.into] || []).push({ view: a.view, label: a.tab || a.label, el: d });
      embedded[a.view] = { into: a.into };
      load(a); continue;
    }
    if (a.group && GROUPS[a.group]) { // a page with no menu button of its own: the group's button reaches it
      groupOf[a.view] = a.group;
      (members[a.group] = members[a.group] || []).push({ view: a.view, label: a.tab || a.label, a });
      const s = document.createElement('section');
      s.className = 'view'; s.id = `view-${a.view}`; if (GROUPS[a.group].pageCls) s.classList.add(GROUPS[a.group].pageCls);
      main.appendChild(s);
      load(a); continue;
    }
    const b = document.createElement('button');
    b.className = 'nav'; b.dataset.view = a.view; b.title = a.title;
    b.innerHTML = `<svg viewBox="-12 -12 24 24">${a.icon}</svg><span></span>`;
    b.querySelector('span').textContent = a.label;
    b.addEventListener('click', () => showView(a.view));
    settings.before(b);
    const s = document.createElement('section');
    s.className = 'view'; s.id = `view-${a.view}`;
    main.appendChild(s);
    load(a);
  }
  // one menu button per group, in the place of its first member
  for (const g of Object.keys(members)) {
    const G = GROUPS[g], ms = members[g];
    if (modTabs[g]) { // home = a module's tab: no group button here; its button lights for the whole group
      groupOf[g] = g; ms.push({ view: g, label: modTabs[g] });
      ms.sort((x, y) => (G.order.indexOf(x.view) + 99) % 99 - (G.order.indexOf(y.view) + 99) % 99);
      queueMicrotask(() => { // after the module part below has made the button + page
        const b = document.querySelector(`.nav[data-view="${g}"]`); if (b) b.dataset.group = g;
        for (const m of ms) addStrip(g, m.view);
      });
      continue;
    }
    ms.sort((x, y) => (G.order.indexOf(x.view) + 99) % 99 - (G.order.indexOf(y.view) + 99) % 99);
    const first = ms[0].a;
    const b = document.createElement('button');
    b.className = 'nav' + (G.cls ? ' ' + G.cls : ''); b.dataset.view = g; b.dataset.group = g;
    b.title = G.title || first.title;
    b.innerHTML = `<svg viewBox="-12 -12 24 24">${G.icon || first.icon}</svg><span></span>`;
    b.querySelector('span').textContent = G.label || first.label;
    b.addEventListener('click', () => window.showView(g));
    settings.before(b);
    for (const m of ms) addStrip(g, m.view);
  }
  if (Object.keys(members).length) {
    const st = document.createElement('style');
    st.textContent = `
      .grp-strip { position: sticky; top: 0; z-index: 30; display: flex; gap: 6px; padding: 8px 14px; margin: 0 0 6px;
        background: rgba(0,0,0,.55); backdrop-filter: blur(6px); border-bottom: 1px solid rgba(0,255,110,.18); }
      .grp-strip button { font: inherit; font-size: 11px; letter-spacing: .14em; padding: 6px 14px; cursor: pointer; color: #8fd9a8;
        background: transparent; border: 1px solid rgba(0,255,110,.25); border-radius: 3px; }
      .grp-strip button:hover { border-color: rgba(0,255,110,.6); color: #cfffe0; }
      .grp-strip button.on { color: #001a0b; background: #00ff6e; border-color: #00ff6e; }`;
    document.head.appendChild(st);
  }
  // showView('threads') etc. -> the CLAUDE tab, with the UNDER CONSTRUCTION area open and scrolled into view;
  // showView('<group>') -> the group's page you used last; a group member lights its group's menu button
  if ((Object.keys(embedded).length || Object.keys(members).length) && typeof window.showView === 'function') {
    const orig = window.showView;
    window.showView = function (name) {
      if (members[name] && !groupOf[name]) name = lsGet(`hs-grp-${name}`) || members[name][0].view;
      const g = groupOf[name];
      if (g) {
        if (!members[g].some((m) => m.view === name)) name = members[g][0].view;
        orig(name); lsSet(`hs-grp-${g}`, name);
        document.querySelectorAll(`.nav[data-group="${g}"]`).forEach((x) => x.classList.add('active'));
        return;
      }
      const uc = embedded[name];
      if (!uc) return orig(name);
      if (uc.into) { orig(uc.into); setTimeout(() => dispatchEvent(new CustomEvent('hs-into-open', { detail: { host: uc.into, view: name } })), 0); return; }
      if (uc.claude) { orig('claude'); setTimeout(() => { if (window.hsClaudeSub) window.hsClaudeSub(name); else window.__clWantSub = name; }, 30); return; }
      if (uc.crate) { HS.crateSection = 'vj'; orig('vj'); setTimeout(() => document.getElementById(`view-${name}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 80); return; }
      if (uc.todo) { orig('todo'); setTimeout(() => uc.todo.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80); return; }
      orig('claude');
      uc.open = true;
      setTimeout(() => uc.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 80);
    };
  }
})();

// MODULES (renderer side): the installed modules/<id>/ folders (list from src/addons.js loadModules, via hs.modules).
// Each module's menu buttons and pages are made here, then its css + js are written into the page right after this
// script, so they run in the same order as Core's own scripts (before sidebar.js, find.js and tabs.js).
// window.hsModules is the slot API modules plug into (always there, even with no modules); see modules/README.md.
(() => {
  const list = (window.hs && !hs.remote && Array.isArray(hs.modules)) ? hs.modules : [];
  const cards = []; // settings cards, re-attached if a settings page redraws itself
  const phonePages = [], findList = [];
  const M = window.hsModules = {
    list: list.map((m) => ({ id: m.id, label: m.label, version: m.version })),
    has: (id) => list.some((m) => m.id === id),
    // SETTINGS slot: a card on a Settings page (display, general, crate, dock, hardware, about, or a module's own page)
    settingsCard(o) {
      if (!o || !/^[a-z0-9-]{1,40}$/.test(o.id || '')) throw new Error('settingsCard needs an id');
      const c = { page: 'general', ...o, el: null };
      const el = c.el = document.createElement('div');
      el.className = 'panel set-card'; el.id = `set-mod-${c.id}`;
      if (c.wide) el.style.gridColumn = '1 / -1';
      const head = document.createElement('div'); head.className = 'panel-head';
      head.innerHTML = `<span class="glyph"></span> <b class="smc-t"></b> <span class="hint"></span>`;
      head.querySelector('.glyph').textContent = c.glyph || '◬';
      head.querySelector('.smc-t').textContent = c.title || c.id.toUpperCase();
      head.querySelector('.hint').textContent = c.hint || '';
      const body = document.createElement('div'); body.className = 'set-body';
      el.append(head, body);
      cards.push(c); place(c);
      try { c.render && c.render(body, el); } catch (e) { console.error(`settings card ${c.id}:`, e); }
      return el;
    },
    // SETTINGS slot: a whole Settings sub-page with its own button in the strip along the top
    settingsPage(o) {
      const tabs = document.getElementById('set-tabs'), about = document.getElementById('set-about');
      if (!o || !/^[a-z0-9-]{1,30}$/.test(o.key || '') || !tabs || !about) return null;
      let pg = document.getElementById(`set-${o.key}`);
      if (pg) return pg;
      const b = document.createElement('button'); b.dataset.st = o.key; b.textContent = o.label || o.key.toUpperCase();
      const ab = tabs.querySelector('[data-st="about"]'); if (ab) ab.before(b); else tabs.appendChild(b);
      pg = document.createElement('div'); pg.className = 'set-page hidden'; pg.dataset.page = o.key; pg.id = `set-${o.key}`;
      pg.innerHTML = '<div class="set-grid"></div>';
      about.before(pg);
      return pg;
    },
    // SIDE DOCK slot: cards are declared in module.json "dock" and drawn in the dock window (renderer/sidedock.js);
    // this gives Settings > SIDE DOCK their names
    dockNames: () => Object.fromEntries(list.flatMap((m) => m.dock || []).map((d) => [d.id, d.title])),
    // PHONE slot (stub): pages are declared in module.json "phone"; registered here, not yet drawn on the phone
    phonePage(o) { if (o && o.id) phonePages.push(o); },
    phonePages: () => phonePages.slice(),
    // CLAUDE slot: agent tools, only when the CLAUDE tab is there (renderer/claude-tools.js)
    claudeTools(def) { if (!window.hsClaudeTools) return false; window.hsClaudeTools.add(def); return true; },
    // FIND slot: extra FIND (Ctrl+K) entries: [title, where, search words, () => go]. Kept in their own list
    // (renderer/find.js reads findEntries()), because some add-ons replace window.FIND_EXTRA outright.
    find(entries) { if (Array.isArray(entries)) findList.push(...entries.filter((e) => Array.isArray(e) && typeof e[3] === 'function')); },
    findEntries: () => findList.slice(),
  };
  function place(c) {
    const pg = document.getElementById(`set-${c.page}`) || document.getElementById('set-general');
    if (!pg) return;
    const grid = pg.querySelector('.set-grid') || pg;
    if (!grid.contains(c.el)) grid.appendChild(c.el);
  }
  if (!list.length) return;
  if (typeof HS !== 'undefined' && HS.onView) HS.onView((v) => { if (v === 'settings') cards.forEach(place); });

  const main = document.querySelector('main'), settingsBtn = document.querySelector('.nav[data-view="settings"]');
  for (const m of list) {
    for (const t of m.tabs || []) {
      if (document.getElementById(`view-${t.view}`) || document.querySelector(`.nav[data-view="${t.view}"]`)) { console.error(`module ${m.id}: page "${t.view}" already exists`); continue; }
      const b = document.createElement('button');
      b.className = 'nav' + (t.hidden ? ' hidden' : ''); b.dataset.view = t.view; b.dataset.module = m.id; b.title = t.title;
      b.innerHTML = `<svg viewBox="-12 -12 24 24">${t.icon}</svg><span></span>`;
      b.querySelector('span').textContent = t.label;
      b.addEventListener('click', () => window.showView(t.view));
      const after = t.after && document.querySelector(`.side > .nav[data-view="${t.after}"]`);
      if (after) after.after(b); else if (settingsBtn) settingsBtn.before(b);
      const s = document.createElement('section');
      s.className = 'view'; s.id = `view-${t.view}`; s.dataset.module = m.id;
      if (main) main.appendChild(s);
    }
  }
  // css, page js, settings js, then Claude tools (only with the CLAUDE tab). While the page is still being read,
  // document.write puts them straight after this script (in order, before the rest of Core); later, plain tags.
  const tags = [];
  for (const m of list) {
    for (const c of m.css || []) tags.push(['css', c]);
    for (const j of [...(m.js || []), ...(m.settings || [])]) tags.push(['js', j]);
    if (window.hsClaudeTools) for (const j of m.claudeTools || []) tags.push(['js', j]);
  }
  const attr = (u) => String(u).replace(/[&"<>]/g, (ch) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[ch]));
  if (document.readyState === 'loading') {
    document.write(tags.map(([k, u]) => (k === 'css' ? `<link rel="stylesheet" href="${attr(u)}">` : `<script src="${attr(u)}"></script>`)).join(''));
  } else {
    for (const [k, u] of tags) {
      if (k === 'css') { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = u; document.head.appendChild(l); }
      else { const sc = document.createElement('script'); sc.src = u; sc.async = false; document.body.appendChild(sc); }
    }
  }
})();
