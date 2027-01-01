// CLAUDE tab: a matrix-green front end for Claude Code (the CLI). The engine is src/claude.js; this file only draws.
// Everything the model writes goes in with textContent / createElement (never innerHTML), so it cannot inject markup.
// Public bits for tests: window.hsClaude = { S, ev }.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (typeof hs !== 'undefined' && hs.remote) return;
  const root = document.getElementById('view-claude');
  if (!root) return;
  const call = (n, ...a) => hs.call(n, ...a);
  const uid = () => Math.random().toString(36).slice(2, 10);
  const MODES = [
    ['plan', 'READ-ONLY', 'Claude can look and answer, but cannot change anything.'],
    ['ask', 'ASK ME FIRST', 'Claude asks you before it changes a file or runs a command: a yellow card shows what it wants, you press ALLOW or DENY.'],
    ['edits', 'EDITS OK', 'Claude may edit files in the project folder without asking. Commands still ask you first.'],
    ['full', 'FULL CONTROL', 'Claude may run any command and edit any file on this PC.'],
  ];
  const MODELS = [['', 'DEFAULT'], ['opus', 'OPUS'], ['sonnet', 'SONNET'], ['haiku', 'HAIKU']];
  const S = { projects: [], selected: '', bin: '', binHow: '', binPath: '', install: '', mode: 'ask', model: '', billing: 'sub', fullOk: false, chats: [], chat: null, running: false, queue: [], interruptPending: false, view: 'chat', ctxNext: false, t0: 0, cost: 0, tokIn: 0, tokOut: 0, started: false,
    // API engine (src/claude-api.js): your own Console key, billed to Console credit. engine: 'code' | 'api'
    engine: '', apiScope: 'general', A: null, att: [], apiModel: '', apiEffort: '' };
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };
  const isApi = () => S.engine === 'api';
  const chatScope = () => (isApi() ? S.apiScope : S.selected);
  async function apiRefresh() { try { S.A = await call('claudeApiState'); } catch { S.A = null; } return S.A; }
  // LOOK (Settings > GENERAL > CLAUDE TAB LOOK): colour theme, font, text size, chat width, glyph rain. Stored in localStorage hs-cl-look.
  const THEMES = {
    matrix: { g: '#00ff6e', dim: '#1f9d55', ghost: 'rgba(0,255,110,.08)', bg: '#000a03', text: '#c4f7d4', user: '#1de9b6' },
    cyan: { g: '#22e4ff', dim: '#1b8aa0', ghost: 'rgba(34,228,255,.08)', bg: '#00070b', text: '#c9f4ff', user: '#ff4fd8' },
    pink: { g: '#ff4fd8', dim: '#a33a8e', ghost: 'rgba(255,79,216,.08)', bg: '#0a0008', text: '#ffd6f5', user: '#22e4ff' },
    purple: { g: '#b26bff', dim: '#6f45a8', ghost: 'rgba(178,107,255,.09)', bg: '#06020c', text: '#e6d6ff', user: '#22e4ff' },
    amber: { g: '#ffb020', dim: '#a8741a', ghost: 'rgba(255,176,32,.08)', bg: '#0a0600', text: '#ffe8bf', user: '#ff7a3d' },
    mono: { g: '#e8e8e8', dim: '#8a8a8a', ghost: 'rgba(255,255,255,.06)', bg: '#0b0b0d', text: '#dedede', user: '#9ad0ff' },
  };
  const LOOK0 = { theme: 'matrix', font: 'mono', size: 13, width: 900, rain: true, bubbles: 'line' };
  function look() { let l = {}; try { l = JSON.parse(ls('hs-cl-look') || '{}'); } catch {} return { ...LOOK0, ...l }; }
  function applyLook() {
    const w = root.querySelector('.claude'); if (!w) return;
    const l = look(), t = THEMES[l.theme] || THEMES.matrix;
    const v = { '--g': t.g, '--g-dim': t.dim, '--g-ghost': t.ghost, '--cl-bg': t.bg, '--cl-text': t.text, '--cl-user': t.user, '--cl-fs': Math.max(11, Math.min(20, Number(l.size) || 13)) + 'px', '--cl-w': (Number(l.width) || 900) >= 2000 ? 'none' : Math.max(500, Number(l.width) || 900) + 'px',
      '--cl-font': l.font === 'clean' ? "'Segoe UI', system-ui, sans-serif" : l.font === 'display' ? 'var(--display), var(--nt-mono, monospace)' : 'var(--nt-mono, Consolas, monospace)', '--cl-rain': l.rain ? '0.1' : '0' };
    for (const k in v) w.style.setProperty(k, v[k]);
    w.dataset.bubbles = l.bubbles === 'card' ? 'card' : 'line';
  }
  window.addEventListener('hs-cl-look', applyLook);
  const live = {}; // streaming block key -> element
  let toolEls = {};

  function h(tag, cls, text, kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    for (const k of kids || []) if (k) e.appendChild(k);
    return e;
  }
  const btn = (text, fn, cls, title) => { const b = h('button', cls || '', text); if (title) b.title = title; b.addEventListener('click', fn); return b; };

  // ---------- markdown-lite (DOM only) ----------
  function inline(parent, s) {
    const re = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
    let last = 0, m;
    while ((m = re.exec(s))) {
      if (m.index > last) parent.appendChild(document.createTextNode(s.slice(last, m.index)));
      const t = m[0];
      parent.appendChild(t[0] === '`' ? h('code', 'cl-ic', t.slice(1, -1)) : h('b', '', t.slice(2, -2)));
      last = m.index + t.length;
    }
    if (last < s.length) parent.appendChild(document.createTextNode(s.slice(last)));
  }
  function md(el, text) {
    el.textContent = '';
    const parts = String(text).split(/^```/m);
    parts.forEach((part, i) => {
      if (i % 2 === 1) { // code block: first line = language
        const nl = part.indexOf('\n');
        const lang = nl >= 0 ? part.slice(0, nl).trim() : '';
        const code = (nl >= 0 ? part.slice(nl + 1) : part).replace(/\n$/, '');
        const box = h('div', 'cl-code');
        const bar = h('div', 'cl-code-bar', null, [h('span', '', lang || 'code'), btn('COPY', (ev) => { navigator.clipboard?.writeText(code).catch(() => {}); ev.target.textContent = 'COPIED'; setTimeout(() => (ev.target.textContent = 'COPY'), 1200); })]);
        box.appendChild(bar); box.appendChild(h('pre', '', code)); el.appendChild(box);
        return;
      }
      let list = null;
      for (const line of part.split('\n')) {
        const li = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
        if (li) {
          if (!list) { list = h('ul', 'cl-ul'); el.appendChild(list); }
          const item = h('li'); inline(item, li[1]); list.appendChild(item); continue;
        }
        list = null;
        if (!line.trim()) continue;
        const hd = /^(#{1,4})\s+(.*)$/.exec(line);
        const p = h(hd ? 'div' : 'p', hd ? 'cl-h' : 'cl-p');
        inline(p, hd ? hd[2] : line); el.appendChild(p);
      }
    });
  }

  // ---------- layout ----------
  const L = {};
  // The little tabs at the top (CLAUDE, EXPERTS, WORKFLOW, add-ons) can be dragged into any order (or Alt+Left / Alt+Right on a focused one).
  // The order is kept by each tab's stable id in localStorage hs-cl-tab-order; tabs that are new go to the end, ones that are gone are ignored.
  const TABKEY = 'hs-cl-tab-order';
  const savedTabs = () => { try { const a = JSON.parse(ls(TABKEY) || '[]'); return Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []; } catch { return []; } };
  function tabOrder(bar, items) {
    const rank = (b, i) => { const k = savedTabs().indexOf(b.dataset.tab); return k < 0 ? 1e4 + i : k; }; // not saved yet = after the saved ones, in its own order
    const resort = () => { // only touches the bar when it is out of order, so it can never loop
      const cur = [...bar.children], want = cur.map((b, i) => [rank(b, i), b]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
      if (!want.every((b, i) => b === cur[i])) want.forEach((b) => bar.append(b));
    };
    const HINT = 'Drag to move this tab, or Alt + arrow keys';
    for (const it of items) { it.b.dataset.tab = it.id; it.b.title = it.b.title || HINT; bar.append(it.b); }
    resort();
    // a button another script adds to the bar later (PROMPTER, which build() puts back each time) joins the same order
    new MutationObserver(() => {
      if (drag && drag.on) return;
      for (const b of [...bar.children]) if (b.tagName === 'BUTTON' && !b.dataset.tab) { b.dataset.tab = 'x:' + b.textContent.trim().toLowerCase().replace(/\s+/g, '-'); b.title = b.title || HINT; }
      resort();
    }).observe(bar, { childList: true });
    const save = () => { const now = [...bar.children].map((b) => b.dataset.tab).filter(Boolean); ls(TABKEY, JSON.stringify([...now, ...savedTabs().filter((x) => !now.includes(x))])); };
    let drag = null, suppress = false;
    bar.addEventListener('pointerdown', (e) => { const b = e.target.closest && e.target.closest('button'); if (!b || e.button !== 0 || b.parentNode !== bar) return; drag = { b, x: e.clientX, on: false, id: e.pointerId }; });
    bar.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.on) { if (Math.abs(e.clientX - drag.x) < 6) return; drag.on = true; try { bar.setPointerCapture(e.pointerId); } catch {} drag.b.classList.add('dragging'); bar.classList.add('sorting'); }
      const co = e.getCoalescedEvents ? e.getCoalescedEvents() : [], x = (co.length ? co[co.length - 1] : e).clientX;
      let before = null;
      for (const c of [...bar.children]) { if (c === drag.b) continue; const r = c.getBoundingClientRect(); if (x < r.left + r.width / 2) { before = c; break; } }
      if (before !== drag.b.nextElementSibling) bar.insertBefore(drag.b, before);
    });
    const end = () => {
      if (!drag) return;
      const d = drag; drag = null;
      d.b.classList.remove('dragging'); bar.classList.remove('sorting');
      if (d.on) { suppress = true; setTimeout(() => { suppress = false; }, 0); save(); }
    };
    bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
    bar.addEventListener('click', (e) => { if (suppress) { e.stopPropagation(); e.preventDefault(); } }, true); // a drag is not a click
    bar.addEventListener('keydown', (e) => {
      if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      const b = e.target.closest && e.target.closest('button'); if (!b || b.parentNode !== bar) return;
      e.preventDefault();
      if (e.key === 'ArrowLeft') { if (b.previousElementSibling) bar.insertBefore(b, b.previousElementSibling); else return; }
      else if (b.nextElementSibling) bar.insertBefore(b, b.nextElementSibling.nextElementSibling); else return;
      b.focus(); save();
    });
  }
  function build() {
    [...root.children].forEach((k) => { if (k.id !== 'cl-experts' && k.id !== 'cl-uc') k.remove(); });
    const wrap = h('div', 'claude');
    L.rain = h('canvas', 'cl-rain');
    L.side = h('div', 'cl-side'); L.main = h('div', 'cl-main');
    L.head = h('div', 'cl-head'); L.latest = h('div', 'cl-latest'); L.latest.hidden = true; L.act = h('div', 'cl-act'); L.act.hidden = true; L.tr = h('div', 'cl-tr'); L.foot = h('div', 'cl-foot'); L.strip = h('div', 'cl-strip');
    L.main.append(L.head, L.latest, L.tr, L.act, L.foot, L.strip);
    wrap.append(L.rain, L.side, L.main);
    // CHAT | EXPERTS switch (the experts page lives inside this tab)
    const hasEx = !!document.querySelector('#ai-experts > *');
    const bar = h('div', 'cl-switch');
    const bc = h('button', 'on'); bc.textContent = 'CLAUDE';
    const be = h('button'); be.textContent = 'EXPERTS';
    const ex = document.getElementById('cl-experts');
    const wf = window.hsWorkflowEl || null, bw = h('button'); if (wf && !wf.isConnected) root.appendChild(wf); bw.textContent = 'WORKFLOW';
    // extra pages from addons (X-RAY): each gets a switch button; while one is shown HS.view is its own view name,
    // so the page starts and stops itself exactly as it did when it was a tab of its own
    const extras = (window.hsClaudeTabs || []).map((t) => { if (!t.el.isConnected) root.appendChild(t.el); const b = h('button'); b.textContent = t.label; return { ...t, btn: b }; });
    let curX = null;
    const show = (e, w, x) => {
      const any = e || !!w || !!x;
      wrap.hidden = any; if (ex) ex.hidden = !e; if (wf) wf.hidden = !w; const u = document.getElementById('cl-uc'); if (u) u.hidden = any;
      bc.classList.toggle('on', !any); be.classList.toggle('on', !!e); bw.classList.toggle('on', !!w);
      for (const t of extras) { t.el.hidden = t !== x; t.btn.classList.toggle('on', t === x); t.root.classList.toggle('active', t === x); }
      if (w && window.hsWorkflowLoad) window.hsWorkflowLoad();
      const was = curX; curX = x || null;
      if (x || was) { HS.view = x ? x.view : 'claude'; HS.viewListeners.forEach((fn) => { try { fn(HS.view); } catch {} }); }
    };
    bc.onclick = () => show(false); be.onclick = () => show(true); bw.onclick = () => show(false, true);
    for (const t of extras) t.btn.onclick = () => show(false, false, t);
    tabOrder(bar, [{ id: 'chat', b: bc }, ...(hasEx && ex ? [{ id: 'experts', b: be }] : []), ...(wf ? [{ id: 'workflow', b: bw }] : []), ...extras.map((t) => ({ id: 'x:' + t.view, b: t.btn }))]);
    window.__clBackToChat = () => { if (curX) show(false); };
    if (!window.__clSubHooked) { window.__clSubHooked = true; HS.onView((v) => { if (v === 'claude') window.__clBackToChat(); }); }
    window.hsClaudeSub = (view) => { const t = extras.find((x) => x.view === view); if (t) show(false, false, t); };
    if (window.__clWantSub) { const v = window.__clWantSub; window.__clWantSub = null; setTimeout(() => window.hsClaudeSub(v), 0); }
    root.insertBefore(bar, root.firstChild); root.appendChild(wrap);
    const uc = document.getElementById('cl-uc'); if (uc) root.appendChild(uc); // UNDER CONSTRUCTION (private add-ons) stays last
    applyLook();
    window.hsClaudeExperts = () => { if (hasEx) show(true); };
    if (window.__clWantExperts) { window.__clWantExperts = false; window.hsClaudeExperts(); }
  }
  const proj = () => S.projects.find((p) => p.id === S.selected);
  const saveProjects = () => call('claudeSaveProjects', S.projects, S.selected).catch(() => {});
  let saveT; const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(saveProjects, 500); };

  // ---------- left: projects ----------
  function drawSide() {
    const s = L.side; s.textContent = '';
    if (isApi()) { // API engine: a general chat (no folder) plus the project folders (Claude may read them)
      s.appendChild(h('div', 'cl-title', 'CHAT ABOUT'));
      const g = h('div', 'cl-proj' + (S.apiScope === 'general' ? ' on' : ''), null, [h('div', 'cl-proj-top', null, [h('span', 'cl-pn', 'GENERAL'), h('span', 'cl-pp', '✦')]), h('div', 'cl-pst', 'anything, no project folder')]);
      g.addEventListener('click', () => { if (S.running || S.apiScope === 'general') return; S.apiScope = 'general'; ls('hs-cl-scope', 'general'); newChat(); drawSide(); drawHead(); drawTr(); loadChats(); });
      s.appendChild(g);
    }
    s.appendChild(h('div', 'cl-title', 'PROJECTS'));
    for (const p of S.projects) {
      const on = isApi() ? S.apiScope === p.id : p.id === S.selected;
      const row = h('div', 'cl-proj' + (on ? ' on' : ''));
      const top = h('div', 'cl-proj-top', null, [h('span', 'cl-pn', p.name), h('span', 'cl-pp', p.progress + '%')]);
      row.append(top, h('div', 'cl-bar', null, [Object.assign(h('i'), {})]));
      row.querySelector('.cl-bar i').style.width = p.progress + '%';
      row.appendChild(h('div', 'cl-pst', p.status || p.path));
      row.addEventListener('click', () => {
        if (S.running || on) return;
        S.selected = p.id; if (isApi()) { S.apiScope = p.id; ls('hs-cl-scope', p.id); }
        saveProjects(); newChat(); drawSide(); drawHead(); drawTr(); loadChats();
      });
      s.appendChild(row);
    }
    s.appendChild(h('div', 'cl-row', null, [btn('+ ADD PROJECT', addProject, '', 'Pick a folder Claude may work in')]));
    const p = isApi() && S.apiScope === 'general' ? null : proj();
    if (!p && isApi()) { drawChats(s); return; }
    if (!p) { s.appendChild(h('div', 'cl-note', 'Add a project folder to begin. Claude can only be pointed at folders you add here.')); return; }
    // progress, goals, notes of the selected project
    const box = h('div', 'cl-box');
    box.appendChild(h('div', 'cl-title', 'PROGRESS · ' + p.name));
    const sl = h('input'); sl.type = 'range'; sl.min = 0; sl.max = 100; sl.value = p.progress;
    const pct = h('span', 'cl-pp', p.progress + '%');
    sl.addEventListener('input', () => { p.progress = Number(sl.value); pct.textContent = p.progress + '%'; saveSoon(); });
    sl.addEventListener('change', drawSide);
    box.appendChild(h('div', 'cl-row', null, [sl, pct]));
    const st = h('input', 'cl-in'); st.placeholder = 'status (one line)'; st.value = p.status; st.maxLength = 200;
    st.addEventListener('input', () => { p.status = st.value; saveSoon(); }); box.appendChild(st);
    box.appendChild(h('div', 'cl-title', 'GOALS'));
    const gl = h('div', 'cl-goals');
    p.goals.forEach((g, i) => {
      const cb = h('input'); cb.type = 'checkbox'; cb.checked = g.done;
      cb.addEventListener('change', () => { g.done = cb.checked; saveSoon(); });
      const t = h('input', 'cl-in cl-gt'); t.value = g.t; t.maxLength = 200;
      t.addEventListener('input', () => { g.t = t.value; saveSoon(); });
      gl.appendChild(h('div', 'cl-goal', null, [cb, t, btn('×', () => { p.goals.splice(i, 1); saveSoon(); drawSide(); }, 'cl-x', 'remove goal')]));
    });
    box.appendChild(gl);
    const ng = h('input', 'cl-in'); ng.placeholder = '+ new goal, press Enter';
    ng.addEventListener('keydown', (e) => { if (e.key === 'Enter' && ng.value.trim()) { p.goals.push({ t: ng.value.trim(), done: false }); saveSoon(); drawSide(); } });
    box.appendChild(ng);
    box.appendChild(h('div', 'cl-title', 'NOTES'));
    const nt = h('textarea', 'cl-in cl-notes'); nt.value = p.notes; nt.placeholder = 'free notes for this project';
    nt.addEventListener('input', () => { p.notes = nt.value; saveSoon(); }); box.appendChild(nt);
    box.appendChild(btn(S.ctxNext ? 'CONTEXT QUEUED ✓' : 'SEND GOALS + NOTES TO CLAUDE', () => { S.ctxNext = !S.ctxNext; drawSide(); }, 'cl-wide' + (S.ctxNext ? ' on' : ''), 'Adds your progress, goals and notes in front of your next message'));
    box.appendChild(btn('REMOVE PROJECT', async () => {
      if (S.running) return;
      if (!confirm(`Remove "${p.name}" from this list? (The folder itself is not touched.)`)) return;
      S.projects = S.projects.filter((q) => q !== p); S.selected = S.projects[0]?.id || ''; saveProjects(); newChat(); drawSide(); drawHead(); loadChats();
    }, 'cl-wide cl-danger'));
    s.appendChild(box);
    drawChats(s);
  }
  // chat history for the current project (Claude Code) or chat scope (API)
  function drawChats(s) {
    const scope = chatScope(); if (!scope) return;
    const hist = h('div', 'cl-box'); hist.appendChild(h('div', 'cl-title', isApi() ? 'CHATS · ' + (scope === 'general' ? 'GENERAL' : (proj()?.name || '')) : 'CHATS'));
    hist.appendChild(btn('+ NEW CHAT', () => { if (!S.running) { newChat(); drawTr(); drawSide(); } }, 'cl-wide'));
    if (isApi() && S.chats.length > 6) {
      const q = h('input', 'cl-in'); q.placeholder = 'search chats'; q.value = S.chatFilter || '';
      q.addEventListener('input', () => { S.chatFilter = q.value; const v = q.value.toLowerCase(); hist.querySelectorAll('.cl-chat').forEach((r) => { r.hidden = v && !r.dataset.t.includes(v); }); });
      hist.appendChild(q);
    }
    const f = (S.chatFilter || '').toLowerCase();
    for (const c of S.chats) {
      const on = S.chat && S.chat.id === c.id;
      const row = h('div', 'cl-chat' + (on ? ' on' : ''), null, [
        btn(c.title, () => openChat(c.id), 'cl-ct', new Date(c.ts).toLocaleString()),
        btn('×', async () => { if (isApi()) await call('claudeApiChatDelete', scope, c.id); else await call('claudeChatDelete', scope, c.id); loadChats(); }, 'cl-x', 'delete this chat from history'),
      ]);
      row.dataset.t = String(c.title || '').toLowerCase(); if (f && !row.dataset.t.includes(f)) row.hidden = true;
      hist.appendChild(row);
    }
    s.appendChild(hist);
  }
  async function addProject() {
    const r = await call('claudeAddProject').catch(() => null);
    if (!r) return;
    S.projects = r.projects; S.selected = r.selected; newChat(); drawSide(); drawHead(); loadChats();
  }

  // ---------- header + mode ----------
  function drawHead() {
    const p = proj(), hd = L.head; hd.textContent = '';
    hd.appendChild(h('b', 'cl-logo', 'CLAUDE'));
    // ENGINE: CLAUDE CODE (the program, your Claude subscription, can edit files) | API (your Console key + credit, chat, read-only)
    const eng = h('span', 'cl-eng');
    for (const [k, l, t] of [['code', 'CLAUDE CODE', 'Runs the Claude Code program on your Claude subscription. Can edit files and run commands in a project.'], ['api', 'API', 'Talks to Claude directly with your Console API key (billed to your Console credit). Chat, pictures, PDFs, web search; reads project files but never changes them.']]) {
      const b = btn(l, () => setEngine(k), S.engine === k ? 'on' : '', t); b.disabled = S.running && S.engine !== k; eng.appendChild(b);
    }
    hd.appendChild(eng);
    if (isApi()) {
      hd.appendChild(h('span', 'cl-cwd', S.apiScope === 'general' ? 'general chat' : (p ? p.path + '  (read-only)' : '')));
      hd.appendChild(h('span', 'cl-grow'));
      const A = S.A || {};
      const ms = h('select', 'cl-sel'); ms.title = 'Model (price per million tokens in / out)';
      for (const m of A.models || []) { const o = h('option', '', `${m.label} · ${m.note}`); o.value = m.id; o.title = `$${m.in} in / $${m.out} out per million tokens`; ms.appendChild(o); }
      ms.value = S.apiModel || A.settings?.model || ''; ms.addEventListener('change', () => { S.apiModel = ms.value; ls('hs-cl-apimodel', ms.value); drawHead(); });
      const es = h('select', 'cl-sel'); es.title = 'Effort: how hard Claude thinks. LOW is quick and cheap, HIGH is thorough.';
      for (const e of A.efforts || ['low', 'medium', 'high']) { const o = h('option', '', 'EFFORT ' + e.toUpperCase()); o.value = e; es.appendChild(o); }
      es.value = S.apiEffort || A.settings?.effort || 'medium'; es.addEventListener('change', () => { S.apiEffort = es.value; ls('hs-cl-apieffort', es.value); });
      const webOn = !!A.settings?.web, model = (A.models || []).find((m) => m.id === ms.value);
      const wb = btn(webOn ? 'WEB ON' : 'WEB OFF', async () => { S.A = await call('claudeApiSaveSettings', { web: !webOn }).catch(() => S.A); drawHead(); }, 'cl-webbtn' + (webOn ? ' on' : ''), webOn ? (model && !model.web ? 'Web search is on, but HAIKU cannot search; pick SONNET or OPUS for it.' : 'Claude may search the web and open pages (about 1 cent per search).') : 'Web search is off.');
      hd.append(wb, ms, es);
      return;
    }
    hd.appendChild(h('span', 'cl-cwd', p ? p.path : 'no project'));
    hd.appendChild(h('span', 'cl-grow'));
    const ms = h('select', 'cl-sel'); ms.title = 'Permission level';
    for (const [k, l] of MODES) { const o = h('option', '', l); o.value = k; ms.appendChild(o); }
    ms.value = S.mode; ms.disabled = S.running;
    ms.addEventListener('change', async () => {
      if (ms.value === 'full' && !S.fullOk) { S.fullOk = !!(await call('claudeConfirmFull').catch(() => false)); if (!S.fullOk) { ms.value = S.mode; return; } }
      S.mode = ms.value; drawHead(); drawFoot();
    });
    const md_ = h('select', 'cl-sel'); md_.title = 'Model';
    for (const [k, l] of MODELS) { const o = h('option', '', l); o.value = k; md_.appendChild(o); }
    md_.value = S.model; md_.addEventListener('change', () => { S.model = md_.value; });
    // who pays: your Claude subscription (sign-in) or your Console credit (the key in Settings > CLAUDE API)
    const bl = h('select', 'cl-sel'); bl.title = 'Who pays for this chat: MY SUBSCRIPTION uses your Claude sign-in; CONSOLE CREDIT uses the key saved in Settings > GENERAL > CLAUDE API';
    for (const [k, l] of [['sub', 'MY SUBSCRIPTION'], ['console', 'CONSOLE CREDIT']]) { const o = h('option', '', l); o.value = k; bl.appendChild(o); }
    bl.value = S.billing; bl.disabled = S.running;
    bl.addEventListener('change', () => {
      if (bl.value === 'console' && !(S.hasApiKey || S.A?.hasKey)) { bl.value = 'sub'; window.toast?.('CONSOLE CREDIT needs your Claude Console key first: Settings > GENERAL > CLAUDE API.', true); return; }
      S.billing = bl.value; ls('hs-cl-billing', bl.value); drawStrip();
    });
    const badge = h('span', 'cl-badge m-' + S.mode, MODES.find((m) => m[0] === S.mode)[1]);
    badge.title = MODES.find((m) => m[0] === S.mode)[2];
    const ab = btn(S.view === 'act' ? 'BACK TO CHAT' : 'ACTIVITY', () => setView(S.view === 'act' ? 'chat' : 'act'), 'cl-actbtn' + (S.view === 'act' ? ' on' : ''), 'Mirror of your recent Claude sessions on this PC (desktop app and terminal)');
    const arb = btn(S.view === 'arch' ? 'BACK TO CHAT' : 'ARCHIVED', () => setView(S.view === 'arch' ? 'chat' : 'arch'), 'cl-actbtn' + (S.view === 'arch' ? ' on' : ''), 'Your archived Claude app chats, by the date each one started');
    hd.append(ab, arb, badge, ms, md_, bl);
  }

  // ---------- transcript ----------
  function scrollDown() { const t = L.tr; if (t.scrollHeight - t.scrollTop - t.clientHeight < 160) t.scrollTop = t.scrollHeight; }
  function drawTr() {
    const t = L.tr; t.textContent = ''; toolEls = {}; for (const k in live) delete live[k];
    if (isApi()) {
      if (!S.A || !S.A.hasKey) { t.appendChild(keyCard()); return; }
      if (!S.chat || !S.chat.msgs.length) {
        const where = S.apiScope === 'general' ? 'Ask Claude anything.' : `Ask Claude about ${proj()?.name || 'this project'}: it can read the files (never changes them).`;
        t.appendChild(h('div', 'cl-empty', `${where}\nIt can also search your NOTES, read and add to your TO-DO list, check the laptop (CPU, GPU, temps) and change app settings. Changes always ask ALLOW / DENY first.\nTry: "what did I write about the CYD weather station?" · "add buy SD cards to my to-do" · "why is my GPU busy?" · "switch the accent to cyan"\nAttach pictures, PDFs or text files with ATTACH, or paste a screenshot with Ctrl+V. Costs come from your Console credit (shown at the bottom).`));
        return;
      }
      for (const m of S.chat.msgs) addMsgEl(m);
      t.scrollTop = t.scrollHeight; return;
    }
    if (!S.bin) {
      const c = h('div', 'cl-card');
      c.append(h('div', 'cl-card-t', 'CLAUDE CODE NOT FOUND'),
        h('p', 'cl-p', 'This tab runs the Claude Code program on your PC with your own Claude login. HYPERSPACE never sees your login or keys. Install it once from a terminal:'),
        h('pre', 'cl-pre', S.install || 'npm i -g @anthropic-ai/claude-code'),
        h('p', 'cl-p', 'Then sign in once by running  claude  in a terminal. Already installed somewhere odd? Paste the full path to claude.exe here:'));
      const pi = h('input', 'cl-in'); pi.placeholder = 'C:\\path\\to\\claude.exe'; pi.value = S.binPath || '';
      const msg = h('div', 'cl-p');
      c.append(pi, h('div', 'cl-row', null, [
        btn('SAVE PATH', async () => { try { Object.assign(S, await call('claudeSetBin', pi.value)); drawTr(); drawFoot(); } catch (e) { msg.textContent = String(e.message || e).replace(/^.*Error:\s*/, ''); } }),
        btn('CHECK AGAIN', async () => { Object.assign(S, await call('claudeState')); drawTr(); drawFoot(); }),
      ]), msg);
      if (S.badSetting) c.insertBefore(h('p', 'cl-p cl-warn', 'The saved program path was not Claude Code, so it was cleared: ' + S.badSetting), c.children[1]);
      t.appendChild(c); return;
    }
    if (S.badSetting) t.appendChild(h('div', 'cl-msg e', 'The saved program path pointed at "' + S.badSetting.split(/[\/]/).pop() + '", which is not Claude Code (it is the Claude desktop app or its installer). It was cleared and Claude Code is now found automatically.'));
    if (S.loggedIn === false && (!S.chat || !S.chat.msgs.length)) { t.appendChild(signInCard()); return; }
    if (!S.chat || !S.chat.msgs.length) { t.appendChild(h('div', 'cl-empty', 'Ask Claude about ' + (proj()?.name || 'a project') + '.\nMode: ' + MODES.find((m) => m[0] === S.mode)[1] + '  ·  ' + MODES.find((m) => m[0] === S.mode)[2])); return; }
    for (const m of S.chat.msgs) addMsgEl(m);
    t.scrollTop = t.scrollHeight;
  }
  // API engine without a key yet: where to get one and where to put it (never in a chat)
  function keyCard() {
    const c = h('div', 'cl-card');
    c.append(h('div', 'cl-card-t', 'API KEY NEEDED'),
      h('p', 'cl-p', 'The API engine uses your own Claude Console key, so answers are paid from your Console credit (not your Claude subscription).'),
      h('p', 'cl-p', '1. In your browser, open platform.claude.com, click Keys (left menu), then Create key. Name it hyperspace-app, choose no expiration, and copy it (it is shown only once).'),
      h('p', 'cl-p', '2. Press OPEN SETTINGS below, paste the key into the CLAUDE API card, press SAVE KEY, then TEST.'),
      h('p', 'cl-p cl-warn', 'Never paste the key into a chat, a note or a file. HYPERSPACE keeps it locked with Windows encryption.'),
      h('div', 'cl-row', null, [btn('OPEN SETTINGS', openApiSettings, 'cl-go'), btn('CHECK AGAIN', async () => { await apiRefresh(); drawTr(); drawFoot(); drawHead(); })]));
    return c;
  }
  function openApiSettings() {
    showView('settings');
    setTimeout(() => { document.querySelector('#set-tabs [data-st="general"]')?.click(); setTimeout(() => document.getElementById('cl-api-card')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300); }, 80);
  }
  // Claude Code is installed but has never been signed in on this PC (the Claude desktop app keeps its own separate login)
  function signInCard() {
    const c = h('div', 'cl-card');
    const msg = h('div', 'cl-p');
    c.append(h('div', 'cl-card-t', 'SIGN IN NEEDED'),
      h('p', 'cl-p', 'Claude Code is installed, but it is not signed in on this PC yet. The Claude desktop app has its own separate sign-in, so this one is needed once.'),
      h('p', 'cl-p', 'Press SIGN IN: a small black window opens and your browser shows the Claude login page. Log in there, wait until the black window says it worked, close it, then press CHECK AGAIN.'),
      h('div', 'cl-row', null, [
        btn('SIGN IN', async () => { const r = await call('claudeLogin').catch((e) => ({ ok: false, error: String(e.message || e) })); msg.textContent = r && r.ok ? 'Sign-in window opened. Finish the login in your browser, then press CHECK AGAIN.' : 'Could not open the sign-in: ' + ((r && r.error) || 'unknown problem'); }, 'cl-go'),
        btn('CHECK AGAIN', () => recheck(msg)),
      ]), msg);
    return c;
  }
  async function recheck(msg) {
    if (msg) msg.textContent = 'Checking…';
    try { Object.assign(S, await call('claudeState', true)); } catch (e) { if (msg) msg.textContent = String(e.message || e); return; }
    if (msg) msg.textContent = !S.bin ? 'Claude Code was not found.' : S.loggedIn === false ? 'Still not signed in. Finish the login in the browser first.' : S.loggedIn ? 'Signed in. You can send messages now.' : 'Claude Code found.';
    if (S.loggedIn !== false && S.bin && !S.running) { drawTr(); drawFoot(); }
  }
  function addMsgEl(m) {
    const t = L.tr; if (t.querySelector('.cl-empty')) t.textContent = '';
    let el;
    if (m.role === 'user') { el = h('div', 'cl-msg u'); el.appendChild(h('div', 'cl-who', 'YOU')); el.appendChild(h('div', 'cl-pre-wrap', m.text)); if (m.files && m.files.length) el.appendChild(h('div', 'cl-files', '📎 ' + m.files.join('  ·  '))); }
    else if (m.role === 'ai') { el = h('div', 'cl-msg a'); el.appendChild(h('div', 'cl-who', 'CLAUDE')); const b = h('div', 'cl-body'); md(b, m.text); el.appendChild(b); el._b = b; }
    else if (m.role === 'think') { el = h('details', 'cl-think'); el.appendChild(h('summary', '', 'thinking…')); el.appendChild(h('div', 'cl-pre-wrap', m.text)); el._b = el.lastChild; }
    else if (m.role === 'tool') {
      el = h('details', 'cl-tool' + (m.err ? ' bad' : ''));
      el.appendChild(h('summary', '', '⚙ ' + m.name + '  ' + (m.text || '').replace(/\s+/g, ' ').slice(0, 90)));
      el.appendChild(h('pre', 'cl-tin', m.text || '')); el.appendChild(h('pre', 'cl-tres', m.res || '(running…)'));
      if (m.id) toolEls[m.id] = el;
    } else if (m.role === 'tracks') { el = trackCard(m); }
    else if (m.role === 'card') { el = infoCard(m); }
    else { el = h('div', 'cl-msg ' + (m.role === 'err' ? 'e' : 's'), m.text); }
    t.appendChild(el); scrollDown(); return el;
  }

  // songs Claude laid out (music_show): cover, title, artist, album, length, play / queue, played by MUSIC's own player
  const trackCards = new Set();
  function trackCard(m) {
    const c = h('div', 'cl-tracks'), ids = (Array.isArray(m.ids) ? m.ids : []).map(String);
    const head = h('div', 'cl-tk-head'), list = h('div', 'cl-tk-list');
    head.append(h('div', 'cl-tk-t', '♫ ' + (m.title || 'Songs')), h('span', 'cl-tk-n', ids.length + ' track' + (ids.length === 1 ? '' : 's')));
    const all = btn('▶ PLAY ALL', () => playAt(0), 'cl-go', 'play the whole list in MUSIC');
    const q = btn('+ QUEUE ALL', () => { const n = window.CRATE?.queueIds?.(ids) || 0; if (window.toast) toast(n ? `QUEUED ${n} TRACK${n > 1 ? 'S' : ''}` : 'ALREADY QUEUED'); }, '', 'add them after what is playing');
    head.append(all, q); c.append(head, list);
    function playAt(i) { const r = window.CRATE; if (!r?.playIds) return; const pl = r.playing?.(); if (pl && pl.id === ids[i] && c._rows) { r.toggle(); setTimeout(mark, 60); return; } r.playIds(ids, i); }
    function mark() {
      if (!c.isConnected) { if (c._was) trackCards.delete(c); return; } c._was = true;
      const pl = window.CRATE?.playing?.();
      (c._rows || []).forEach((row, i) => { const on = !!pl && pl.id === ids[i]; row.classList.toggle('on', on); row._pb.textContent = on && !pl.paused ? '❚❚' : '▶'; });
    }
    c._mark = mark;
    async function fill() {
      let tr = window.hsClaudeTools?.tracks(ids);
      if (!tr || !window.MusicLib?.S.lib) { list.appendChild(h('div', 'cl-tk-load', 'loading your library…')); try { await window.hsClaudeTools.lib(); } catch {} list.textContent = ''; tr = window.hsClaudeTools?.tracks(ids) || []; }
      const byId = new Map(tr.map((t) => [t.id, t])), R = window.MusicLib || window.CRATE; // names / art / fmtLen from the music-lib store
      let secs = 0;
      c._rows = ids.map((id, i) => {
        const t = byId.get(id), row = h('div', 'cl-tk-row' + (t && t.exists ? '' : ' gone'));
        if (!t) { row.append(h('i', 'cl-tk-art gen'), h('div', 'cl-tk-main', null, [h('div', 'cl-tk-ti', 'not in the library any more')])); row._pb = h('span'); return row; }
        const n = R.names(t), len = Number(t.len) || 0; secs += len;
        const artEl = document.createElement('div'); artEl.innerHTML = R.art(t, 'cr-art cl-tk-art');
        const pb = btn('▶', () => playAt(i), 'cl-tk-play', t.exists ? 'play' : 'the file is missing');
        if (!t.exists) pb.disabled = true;
        row._pb = pb;
        row.append(pb, artEl.firstChild || h('i', 'cl-tk-art gen'),
          h('div', 'cl-tk-main', null, [h('div', 'cl-tk-ti', n.title || '(no title)'), h('div', 'cl-tk-ar', [n.artist, t.album && String(t.album).toLowerCase() !== String(n.artist || '').toLowerCase() ? t.album : ''].filter(Boolean).join('  ·  ') || '—')]),
          h('span', 'cl-tk-len', len ? R.fmtLen(len) : ''),
          btn('+', () => { const k = window.CRATE?.queueIds?.([id]) || 0; if (window.toast) toast(k ? 'QUEUED' : 'ALREADY QUEUED'); }, 'cl-tk-q', 'add to the queue'));
        row.addEventListener('dblclick', (ev) => { if (!ev.target.closest('button') && t.exists) playAt(i); });
        return row;
      });
      list.append(...c._rows);
      if (secs) head.querySelector('.cl-tk-n').textContent += '  ·  ' + R.fmtLen(secs).replace(/^(\d+):(\d\d)$/, (x, mm) => (mm >= 60 ? `${Math.floor(mm / 60)} h ${mm % 60} min` : `${mm} min`));
      mark(); scrollDown();
    }
    trackCards.add(c); setTimeout(fill); // after the card is on the page
    return c;
  }
  // other tool results laid out as a panel (renderer/claude-tools.js explains the shapes): stats tiles, a table, or a
  // list whose rows can have one button (it runs a HYPERSPACE tool; anything that changes something still asks ALLOW)
  const cut = (x, n) => String(x ?? '').slice(0, n);
  function cleanCard(c) {
    c = c || {}; const kind = ['stats', 'table', 'list'].includes(c.kind) ? c.kind : 'list';
    const o = { role: 'card', kind, title: cut(c.title || '', 90), note: c.note ? cut(c.note, 300) : undefined };
    if (kind === 'stats') o.items = (Array.isArray(c.items) ? c.items : []).slice(0, 24).map((i) => ({ label: cut(i && i.label, 40), value: cut(i && i.value, 40), sub: i && i.sub ? cut(i.sub, 60) : undefined, level: ['ok', 'warn', 'bad'].includes(i && i.level) ? i.level : undefined }));
    else if (kind === 'table') { o.cols = (Array.isArray(c.cols) ? c.cols : []).slice(0, 8).map((x) => cut(x, 30)); o.rows = (Array.isArray(c.rows) ? c.rows : []).slice(0, 200).map((r) => (Array.isArray(r) ? r : []).slice(0, 8).map((x) => cut(x, 120))); }
    else o.rows = (Array.isArray(c.rows) ? c.rows : []).slice(0, 200).map((r) => ({ title: cut(r && r.title, 140), sub: r && r.sub ? cut(r.sub, 200) : undefined, badge: r && r.badge ? cut(r.badge, 24) : undefined,
      action: r && r.action && typeof r.action.tool === 'string' ? { label: cut(r.action.label || 'GO', 20), tool: cut(r.action.tool, 40), input: r.action.input && typeof r.action.input === 'object' ? r.action.input : {} } : undefined }));
    return o;
  }
  function infoCard(m) {
    const c = h('div', 'cl-tracks cl-info k-' + (m.kind || 'list')), head = h('div', 'cl-tk-head'), body = h('div', 'cl-tk-list');
    const n = m.kind === 'stats' ? (m.items || []).length : (m.rows || []).length;
    head.append(h('div', 'cl-tk-t', '◈ ' + (m.title || 'HYPERSPACE')), h('span', 'cl-tk-n', m.kind === 'stats' ? '' : n + ' row' + (n === 1 ? '' : 's')));
    if (m.kind === 'stats') {
      const g = h('div', 'cl-in-grid');
      for (const i of m.items || []) g.appendChild(h('div', 'cl-in-tile' + (i.level ? ' ' + i.level : ''), null, [h('div', 'cl-in-l', i.label), h('div', 'cl-in-v', i.value), ...(i.sub ? [h('div', 'cl-in-s', i.sub)] : [])]));
      body.appendChild(g);
    } else if (m.kind === 'table') {
      const t = document.createElement('table'); t.className = 'cl-in-tab';
      const hr = document.createElement('tr'); for (const x of m.cols || []) { const th = document.createElement('th'); th.textContent = x; hr.appendChild(th); } t.appendChild(hr);
      for (const r of m.rows || []) { const tr = document.createElement('tr'); for (const x of r) { const td = document.createElement('td'); td.textContent = x; tr.appendChild(td); } t.appendChild(tr); }
      body.appendChild(t);
    } else {
      for (const r of m.rows || []) {
        const row = h('div', 'cl-tk-row');
        row.append(h('div', 'cl-tk-main', null, [h('div', 'cl-tk-ti', r.title || '—'), ...(r.sub ? [h('div', 'cl-tk-ar', r.sub)] : [])]));
        if (r.badge) row.appendChild(h('span', 'cl-in-badge', r.badge));
        if (r.action) row.appendChild(btn(r.action.label, () => runCardAction(r.action), 'cl-tk-q', 'ask HYPERSPACE to do this'));
        body.appendChild(row);
      }
    }
    c.append(head, body);
    if (m.note) c.appendChild(h('div', 'cl-in-note', m.note));
    return c;
  }
  // a card button: runs the tool here (no Claude round trip), with the same ALLOW / DENY as when Claude asks
  function runCardAction(a) {
    const T = window.hsClaudeTools; if (!T || !S.chat) return;
    // card buttons may only run the tools cards are built with (saved chats could be edited), never notes or settings
    if (!/^(todo_done|daily_tick|game_launch|files_router_undo|sys_close_app|deck_open|music_playlists|music_play)$/.test(a.tool)) { pushMsg({ role: 'err', text: 'That button is not allowed.' }); return; }
    const go = async () => {
      try {
        const r = await T.run(a.tool, a.input);
        const text = r && typeof r === 'object' ? r.text : r;
        if (r && typeof r === 'object' && r.card) pushMsg(r.card.kind && r.card.kind !== 'tracks' ? cleanCard(r.card) : { role: 'tracks', title: r.card.title, ids: r.card.ids });
        pushMsg({ role: 'sys', text: '✓ ' + String(text || 'Done.').slice(0, 400) });
      } catch (x) { pushMsg({ role: 'err', text: String(x.message || x).replace(/^.*Error:\s*/, '') }); }
      saveChat();
    };
    if (!T.needsOk(a.tool)) return go();
    askCard('HYPERSPACE WILL', T.describe(a.tool, a.input), T.preview(a.tool, a.input), [['ALLOW', go, 'cl-go'], ['DENY', () => pushMsg({ role: 'sys', text: 'Nothing was changed.' }), 'cl-danger']]);
  }
  window.addEventListener('hs-crate-play', () => trackCards.forEach((c) => c._mark()));
  setInterval(() => { if (trackCards.size && document.visibilityState === 'visible') trackCards.forEach((c) => c._mark()); }, 1500); // pause / resume from MUSIC
  function pushMsg(m) { S.chat.msgs.push(m); return addMsgEl(m); }

  // events from the engine (already simplified in src/claude.js)
  function ev(e) {
    if (e.t === 'perm' && (!S.chat || e.key !== S.chat.id)) { window.toast?.('Claude Code is waiting for your ALLOW in another CLAUDE chat. Open that chat, or it is DENIED after 10 minutes.', true); return; }
    if (!S.chat || e.key !== S.chat.id) return;
    if (e.t === 'init') { S.chat.session = e.session || S.chat.session; }
    else if (e.t === 'text' || e.t === 'think') {
      const role = e.t === 'text' ? 'ai' : 'think';
      let o = live[e.k];
      if (!o) { const m = { role, text: '' }; S.chat.msgs.push(m); o = live[e.k] = { m, el: addMsgEl(m) }; }
      o.m.text = e.full ? e.delta : o.m.text + e.delta;
      if (role === 'ai') md(o.el._b, o.m.text); else o.el._b.textContent = o.m.text;
      scrollDown();
    } else if (e.t === 'tool') {
      if (toolEls[e.id]) { if (e.input) { const m = S.chat.msgs.find((x) => x.id === e.id); if (m) m.text = e.input; toolEls[e.id].querySelector('.cl-tin').textContent = e.input; toolEls[e.id].querySelector('summary').textContent = '⚙ ' + e.name + '  ' + e.input.replace(/\s+/g, ' ').slice(0, 90); } }
      else pushMsg({ role: 'tool', id: e.id, name: e.name, text: e.input });
    } else if (e.t === 'toolres') {
      const m = S.chat.msgs.find((x) => x.id === e.id), el = toolEls[e.id];
      if (m) { m.res = e.text || '(no output)'; m.err = e.err; }
      if (el) { el.querySelector('.cl-tres').textContent = e.text || '(no output)'; el.classList.toggle('bad', !!e.err); }
    } else if (e.t === 'sys') {
      pushMsg({ role: 'sys', text: e.text });
    } else if (e.t === 'perm') {
      permCard(e);
    } else if (e.t === 'permgone') {
      const c = permEls[e.id]; delete permEls[e.id];
      if (c && !c._answered) { c.querySelectorAll('button').forEach((b) => (b.disabled = true)); c.classList.add('cl-ask-done'); c.querySelector('.cl-ask-note').textContent = e.why === 'timeout' ? '→ no answer in 10 minutes, so it was DENIED' : '→ cancelled (stopped), so it did not run'; }
    } else if (e.t === 'apptool') {
      runAppTool(e);
    } else if (e.t === 'result') {
      S.chat.session = e.session || S.chat.session;
      if (e.month != null && S.A && S.A.month) { S.A.month.usd = e.month; S.A.month.budget = e.budget; }
      if (isApi()) S.chat.model = S.apiModel || S.A?.settings?.model || '';
      S.cost += e.cost; S.tokIn += e.tokIn; S.tokOut += e.tokOut;
      if (e.err) pushMsg({ role: 'err', text: 'Claude reported a problem' + (e.sub ? ` (${e.sub})` : '') + (e.text ? ': ' + e.text : '.') });
      else if (!S.chat.msgs.some((m) => m.role === 'ai') && e.text) pushMsg({ role: 'ai', text: e.text });
      S.running = false; S.chat.last = { cost: e.cost, ms: e.ms }; for (const k in live) delete live[k];
      saveChat(); drawFoot(); drawHead(); drawStrip(); flushQueue();
    } else if (e.t === 'err') {
      pushMsg({ role: 'err', text: e.text });
      if (e.auth) { S.loggedIn = false; L.tr.appendChild(signInCard()); scrollDown(); }
      if (e.noKey && S.A) { S.A.hasKey = false; L.tr.appendChild(keyCard()); scrollDown(); }
      if (isApi()) { for (const k in live) delete live[k]; saveChat(); }
      S.running = false; S.queue = []; S.interruptPending = false; drawFoot(); drawHead();
    } else if (e.t === 'exit') {
      if (e.stopped) pushMsg({ role: 'sys', text: 'Stopped.' });
      if (e.session) S.chat.session = e.session;
      S.running = false; for (const k in live) delete live[k]; saveChat(); drawFoot(); drawHead(); drawStrip();
      if (S.interruptPending) { S.interruptPending = false; flushQueue(); } else if (e.stopped) S.queue = [];
    }
    drawStrip();
  }

  // ---------- input ----------
  function drawFoot() {
    const f = L.foot; f.textContent = '';
    if (isApi() ? !(S.A && S.A.hasKey) : !S.bin) return;
    if (!isApi() && S.mode === 'ask') f.appendChild(h('div', 'cl-note', 'ASK ME FIRST: before Claude changes a file or runs a command, a yellow card shows what it wants. Nothing happens until you press ALLOW. No answer in 10 minutes = DENY.'));
    if (S.queue.length) {
      const qs = h('div', 'cl-queue');
      S.queue.forEach((t, i) => qs.appendChild(h('span', 'cl-qchip', null, [h('b', '', 'QUEUED'), h('span', '', ' ' + t.replace(/\s+/g, ' ').slice(0, 60)), btn('×', () => { S.queue.splice(i, 1); drawFoot(); }, 'cl-x', 'remove from the queue')])));
      f.appendChild(qs);
    }
    const q = h('div', 'cl-quick');
    if (isApi()) {
      q.append(btn('+ NEW CHAT', () => { if (!S.running) { newChat(); drawTr(); drawSide(); drawStrip(); } }, '', 'Start a fresh chat'),
        btn('ATTACH', async () => {
          const ps = await call('claudeApiPickFiles').catch(() => []);
          for (const x of ps || []) if (S.att.length < 10 && !S.att.some((a) => a.path === x.path)) S.att.push(x);
          drawFoot(); L.ta && L.ta.focus();
        }, '', 'Add pictures, PDFs or text files to your next message'),
        btn('SETTINGS', openApiSettings, '', 'Key, budget, your instructions for Claude, and the look of this tab'));
      if (S.att.length) {
        const ch = h('div', 'cl-queue');
        S.att.forEach((a, i) => ch.appendChild(h('span', 'cl-qchip cl-att', null, [h('b', '', a.kind === 'paste' ? 'PICTURE' : 'FILE'), h('span', '', ' ' + a.name), btn('×', () => { S.att.splice(i, 1); drawFoot(); }, 'cl-x', 'remove')])));
        f.appendChild(ch);
      }
    } else q.append(btn('/compact',() => send('/compact'), '', 'Shrink the conversation to save room'), btn('/clear', () => { if (!S.running) { newChat(); drawTr(); drawSide(); } }, '', 'Start a new chat here (typing /clear yourself sends it to Claude as is)'),
      btn('ATTACH', async () => {
        const ps = await call('claudePickFiles').catch(() => []);
        if (ps && ps.length) { ta.value += (ta.value && !/\s$/.test(ta.value) ? ' ' : '') + ps.map((x) => '@' + (/\s/.test(x) ? `"${x}"` : x)).join(' ') + ' '; S.draft = ta.value; ta.focus(); }
      }, '', 'Pick files or folders: adds @path to your message'));
    const ta = h('textarea', 'cl-ta'); ta.placeholder = S.running ? 'Claude is working. Enter queues your message and sends it when the turn ends (Ctrl+Enter interrupts)…' : isApi() ? 'Message Claude…  (Enter sends · Shift+Enter new line · Ctrl+V pastes a screenshot)' : 'Message Claude…  (Enter sends · Shift+Enter new line · / and ! are sent as typed)'; ta.rows = 3; ta.disabled = isApi() ? false : !proj();
    ta.value = S.draft || ''; ta.addEventListener('input', () => { S.draft = ta.value; });
    if (isApi()) ta.addEventListener('paste', (e) => { // a pasted screenshot becomes a picture attachment
      for (const it of e.clipboardData?.items || []) {
        if (it.kind !== 'file' || !/^image\/(png|jpeg|gif|webp)$/.test(it.type)) continue;
        const file = it.getAsFile(); if (!file) continue; e.preventDefault();
        if (file.size > 5 * 1024 * 1024) { window.toast?.('That picture is over 5 MB.', true); continue; }
        const rd = new FileReader();
        rd.onload = () => { if (S.att.length < 10) { S.att.push({ kind: 'paste', media_type: it.type, data: String(rd.result).split(',')[1], name: 'screenshot ' + new Date().toLocaleTimeString() }); S.draft = ta.value; drawFoot(); L.ta?.focus(); } };
        rd.readAsDataURL(file);
      }
    });
    const fire = (how) => { const v = ta.value; if (!v.trim()) return; ta.value = ''; S.draft = ''; send(v, how); setTimeout(() => L.ta && L.ta.focus(), 0); };
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); fire(e.ctrlKey && S.running ? 'interrupt' : ''); } });
    const bs = h('div', 'cl-btns');
    bs.appendChild(btn(S.running ? 'QUEUE ►' : 'SEND ►', () => fire(''), 'cl-go', S.running ? 'Sends when the current turn ends' : 'Send'));
    if (S.running) { bs.appendChild(btn('INTERRUPT & SEND', () => fire('interrupt'), 'cl-go cl-int', 'Stop the current turn now, then send this (Ctrl+Enter)')); bs.appendChild(btn('■ STOP', stop, 'cl-go cl-stop', 'Kill Claude and everything it started')); }
    f.append(q, h('div', 'cl-inrow', null, [ta, bs]));
    L.ta = ta;
  }
  function drawStrip() {
    const s = L.strip; const el = S.running ? Math.round((Date.now() - S.t0) / 1000) : (S.chat?.last ? Math.round(S.chat.last.ms / 1000) : 0);
    if (isApi()) {
      const m = S.A?.month || { usd: 0, budget: 10 };
      s.textContent = `THIS CHAT $${S.cost.toFixed(4)}   ·   TOKENS IN ${S.tokIn.toLocaleString()} / OUT ${S.tokOut.toLocaleString()}   ·   ${S.running ? 'WORKING ' : 'LAST ANSWER '}${el}s   ·   THIS MONTH $${Number(m.usd || 0).toFixed(2)} OF $${m.budget} BUDGET   ·   CONSOLE CREDIT`;
      s.classList.toggle('cl-over', Number(m.usd) >= Number(m.budget) * 0.8);
      return;
    }
    s.classList.remove('cl-over');
    s.textContent = `SESSION COST $${S.cost.toFixed(4)}   ·   TOKENS IN ${S.tokIn.toLocaleString()} / OUT ${S.tokOut.toLocaleString()}   ·   ${S.running ? 'WORKING ' : 'LAST TURN '}${el}s   ·   ${S.chat?.session ? 'session ' + S.chat.session.slice(0, 8) : 'new session'}   ·   ${S.billing === 'console' ? 'CONSOLE CREDIT' : 'MY SUBSCRIPTION'}`;
  }
  function ctxText() {
    const p = proj(); if (!p) return '';
    const g = p.goals.map((x) => `- [${x.done ? 'x' : ' '}] ${x.t}`).join('\n') || '(none)';
    return `[Project context from HYPERSPACE]\nProject: ${p.name}\nProgress: ${p.progress}%\nStatus: ${p.status || '-'}\nGoals:\n${g}\nNotes:\n${p.notes || '-'}\n[End of context]\n\n`;
  }
  // sends exactly what was typed. While a turn runs the message waits in a visible queue (or interrupts, when asked).
  function send(text, how) {
    const p = proj(); if ((!p && !isApi()) || !text.trim()) return;
    if (S.running) {
      if (how === 'interrupt') { S.queue.unshift(text); S.interruptPending = true; stopRun(); } else S.queue.push(text);
      drawFoot(); return;
    }
    return dispatch(text);
  }
  async function dispatch(text) {
    if (isApi()) return dispatchApi(text);
    const p = proj(); if (!p) return;
    if (!S.chat) newChat();
    let out = text;
    if (S.ctxNext && !/^\s*[\/!]/.test(text)) { out = ctxText() + text; S.ctxNext = false; drawSide(); }
    if (!S.chat.title) S.chat.title = text.replace(/\s+/g, ' ').slice(0, 50);
    pushMsg({ role: 'user', text });
    S.running = true; S.t0 = Date.now(); drawFoot(); drawHead();
    let r;
    try { r = await call('claudeSend', { key: S.chat.id, text: out, project: p.id, mode: S.mode, model: S.model, billing: S.billing, session: S.chat.session || '' }); }
    catch (e) { r = { ok: false, error: String(e.message || e).replace(/^.*Error:\s*/, '') }; }
    if (!r.ok) {
      S.running = false; S.queue = [];
      if (r.notFound) { Object.assign(S, await call('claudeState').catch(() => ({}))); S.chat.msgs.pop(); drawTr(); } else pushMsg({ role: 'err', text: r.error || 'Could not send.' });
      drawFoot(); drawHead();
    }
  }
  // HYPERSPACE tools (renderer/claude-tools.js): reading runs at once; anything that changes something waits for ALLOW.
  // Notes need a one-time yes. The answer goes back to src/claude-api.js, which hands it to Claude.
  function askCard(title, text, pre, buttons) {
    const c = h('div', 'cl-ask'), row = h('div', 'cl-row'), note = h('div', 'cl-ask-note');
    c.append(h('div', 'cl-ask-t', title), h('div', 'cl-ask-x', text));
    if (pre) c.appendChild(h('pre', 'cl-ask-pre', pre.length > 1500 ? pre.slice(0, 1500) + '…' : pre));
    for (const [label, fn, cls] of buttons) row.appendChild(btn(label, () => { row.querySelectorAll('button').forEach((b) => (b.disabled = true)); note.textContent = '→ ' + label; fn(); }, cls || ''));
    c.append(row, note); L.tr.appendChild(c); scrollDown();
    return c;
  }
  // CLAUDE CODE engine, ASK ME FIRST / EDITS OK: Claude Code is waiting for your answer (src/claude-perm.js)
  const permEls = {};
  function permCard(e) {
    const key = S.chat.id;
    const answer = (choice, c) => { c._answered = true; delete permEls[e.id]; call('claudePermAnswer', key, e.id, choice).then((r) => { if (r && !r.ok) c.querySelector('.cl-ask-note').textContent = '→ ' + (r.error || 'too late'); }).catch(() => {}); };
    let c = null;
    c = askCard('CLAUDE CODE WANTS TO', e.what, e.pre, [
      ['ALLOW', () => answer('allow', c), 'cl-go'],
      ['ALLOW ' + e.tool.toUpperCase() + ' FOR THIS CHAT', () => answer('chat', c), ''],
      ['DENY', () => answer('deny', c), 'cl-danger'],
    ]);
    c.title = 'Tool: ' + e.tool + '. No answer by ' + new Date(e.until).toLocaleTimeString() + ' = DENY.';
    permEls[e.id] = c;
    if (document.hidden || !root.classList.contains('active')) window.toast?.('Claude Code is waiting for your ALLOW in the CLAUDE tab.');
  }
  function runAppTool(e) {
    const T = window.hsClaudeTools, key = S.chat.id;
    const reply = (text, err) => call('claudeApiToolResult', key, e.id, { text, err }).catch(() => {});
    if (!T) { reply('HYPERSPACE tools are not available.', true); return; }
    const doRun = async () => {
      try {
        const r = await T.run(e.name, e.input);
        if (r && typeof r === 'object') { if (r.card && S.chat && S.chat.id === key) { pushMsg(r.card.kind && r.card.kind !== 'tracks' ? cleanCard(r.card) : { role: 'tracks', title: r.card.title, ids: r.card.ids }); saveChat(); } reply(r.text, false); }
        else reply(r, false);
      }
      catch (x) { reply(String(x.message || x).replace(/^.*Error:\s*/, ''), true); }
    };
    const step2 = () => {
      if (!T.needsOk(e.name)) return doRun();
      askCard('CLAUDE WANTS TO', T.describe(e.name, e.input), T.preview(e.name, e.input), [
        ['ALLOW', doRun, 'cl-go'],
        ['DENY', () => reply('The user pressed DENY, so nothing was changed.', true), 'cl-danger'],
      ]);
    };
    if (T.isNotes(e.name) && T.notesOk() !== 'always') {
      if (T.notesOk() === 'no') { reply('The user has switched off Claude reading their notes (Settings > GENERAL > CLAUDE API > NOTES ACCESS).', true); return; }
      askCard('LET CLAUDE READ YOUR NOTES?', 'Claude wants to look in your everyday NOTES pages to answer. Pages it opens are sent to Claude (Anthropic) to read, like anything you type here. Your journal, dated entries and private (diary / password) sections are never included. You can change this later in Settings > CLAUDE API.', '', [
        ['ALLOW ALWAYS', () => { T.setNotesOk('always'); step2(); }, 'cl-go'],
        ['NOT NOW', () => reply('The user said not now to reading their notes.', true)],
        ['NEVER', () => { T.setNotesOk('no'); reply('The user said no to Claude reading their notes.', true); }, 'cl-danger'],
      ]);
      return;
    }
    step2();
  }
  // API engine: one message (+ attachments) to src/claude-api.js; answers stream back as claude-ev events
  async function dispatchApi(text) {
    if (!S.chat) newChat();
    let out = text;
    const p = S.apiScope !== 'general' ? proj() : null;
    if (S.ctxNext && p) { out = ctxText() + text; S.ctxNext = false; drawSide(); }
    if (!S.chat.title) S.chat.title = text.replace(/\s+/g, ' ').slice(0, 50);
    const att = S.att.splice(0);
    const history = S.chat.msgs.filter((m) => m.role === 'user' || m.role === 'ai').map((m) => ({ role: m.role, text: m.text }));
    pushMsg({ role: 'user', text, files: att.map((a) => a.name) });
    S.running = true; S.t0 = Date.now(); drawFoot(); drawHead();
    let r;
    try { r = await call('claudeApiSend', { key: S.chat.id, text: out, scope: S.apiScope, model: S.apiModel || S.A?.settings?.model, effort: S.apiEffort || S.A?.settings?.effort, attachments: att.map((a) => (a.kind === 'paste' ? a : { path: a.path })), history, appTools: window.hsClaudeTools ? window.hsClaudeTools.defs() : [] }); }
    catch (e) { r = { ok: false, error: String(e.message || e).replace(/^.*Error:\s*/, '') }; }
    if (!r.ok) {
      S.running = false; S.queue = [];
      if (r.error) pushMsg({ role: 'err', text: r.error });
      if (r.noKey) { await apiRefresh(); drawTr(); }
      drawFoot(); drawHead();
    }
  }
  function flushQueue() { if (!S.running && S.queue.length) { const t = S.queue.shift(); dispatch(t); } }
  function stopRun() { if (S.chat) call(isApi() ? 'claudeApiStop' : 'claudeStop', S.chat.id).catch(() => {}); }
  function stop() { S.queue = []; S.interruptPending = false; stopRun(); }

  // ---------- chats ----------
  async function setEngine(k, quiet) {
    if (S.running || (k !== 'api' && k !== 'code')) return;
    if (k === S.engine && !quiet) return;
    S.engine = k; ls('hs-cl-engine', k);
    if (k === 'api') await apiRefresh();
    if (S.view === 'act') { S.view = 'chat'; L.tr.hidden = false; L.foot.hidden = false; L.act.hidden = true; }
    newChat(); drawSide(); drawHead(); drawTr(); drawFoot(); drawStrip(); loadChats();
  }
  function newChat() { S.chat ={ id: uid(), title: '', msgs: [], session: '' }; S.cost = 0; S.tokIn = 0; S.tokOut = 0; toolEls = {}; S.att = []; }
  async function loadChats() {
    if (isApi()) { S.chats = await call('claudeApiChats', S.apiScope).catch(() => []); drawSide(); return; }
    const p = proj(); S.chats = p ? await call('claudeChats', p.id).catch(() => []) : []; drawSide();
  }
  function saveChat() {
    if (!S.chat || !S.chat.msgs.length) return;
    if (isApi()) { call('claudeApiChatSave', S.apiScope, { id: S.chat.id, title: S.chat.title, msgs: S.chat.msgs }).then(loadChats).catch(() => {}); return; }
    const p = proj(); if (!p) return;
    call('claudeChatSave', p.id, { id: S.chat.id, title: S.chat.title, session: S.chat.session, msgs: S.chat.msgs }).then(loadChats).catch(() => {});
  }
  async function openChat(id) {
    if (S.running) return; const p = proj();
    if (!isApi() && !p) return;
    const c = await call(isApi() ? 'claudeApiChatGet' : 'claudeChatGet', isApi() ? S.apiScope : p.id, id).catch(() => null); if (!c) return;
    S.chat = { id: c.id, title: c.title, msgs: c.msgs || [], session: c.session || '' }; S.cost = 0; S.tokIn = 0; S.tokOut = 0;
    drawTr(); drawSide(); drawStrip();
  }

  // ---------- MIRROR: your real Claude sessions on this PC (read-only; the engine reads the transcripts) ----------
  const M = { sessions: [], sel: '', data: null, key: '', fresh: 0, latest: null, watching: false, open: false, timer: 0, bg: 0, lastFresh: 0, shown: -1,
    since: Number(localStorage.getItem('hs-claude-seen')) || Date.now(), toast: localStorage.getItem('hs-claude-toast') === '1' };
  const ago = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? s + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; };
  const tabActive = () => root.classList.contains('active') && !document.hidden;
  function setBadge(n) {
    const nav = document.querySelector('.nav[data-view="claude"]'); if (!nav) return;
    let b = nav.querySelector('.cl-navbadge');
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = h('i', 'cl-navbadge'); nav.appendChild(b); }
    b.textContent = n > 9 ? '9+' : String(n); b.title = n + ' new Claude repl' + (n === 1 ? 'y' : 'ies') + ' since you last opened this tab';
  }
  function seen() { M.since = Date.now(); try { localStorage.setItem('hs-claude-seen', String(M.since)); } catch {} M.fresh = 0; M.lastFresh = 0; setBadge(0); }
  function setView(v) {
    S.view = v; const a = v === 'act' || v === 'arch';
    if (L.tr) { L.tr.hidden = a; L.foot.hidden = a; L.act.hidden = !a; }
    drawHead(); if (v === 'act') { drawAct(); mirrorRefresh(true); } else if (v === 'arch') archLoad();
  }
  // ---------- ARCHIVED: archived Claude app chats, grouped by the day they started ----------
  const AR = { chats: [], updated: 0, ok: false, q: '' };
  const DAY = 86400000;
  const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  function archBucket(t) {
    const today = dayStart(Date.now()), d = dayStart(t);
    if (!t) return 'NO DATE';
    if (d === today) return 'TODAY';
    if (d === today - DAY) return 'YESTERDAY';
    if (d > today - 7 * DAY) return 'THIS WEEK';
    const x = new Date(t); return x.toLocaleString('en', { month: 'long' }).toUpperCase() + ' ' + x.getFullYear();
  }
  const archDate = (t) => (t ? new Date(t).toLocaleString('en', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  async function archLoad() {
    try { const r = await call('claudeArchiveList'); if (r) { AR.chats = r.chats || []; AR.updated = r.updated || 0; AR.ok = !!r.ok; } } catch {}
    if (S.view === 'arch') drawArch();
  }
  function drawArch() {
    const a = L.act; if (!a || a.hidden) return;
    a.textContent = '';
    const wrap = h('div', 'cl-arch');
    const top = h('div', 'cl-archtop');
    const q = h('input', 'cl-in cl-archq'); q.placeholder = 'search archived chats…'; q.value = AR.q;
    q.addEventListener('input', () => { AR.q = q.value; drawRows(); });
    top.append(h('div', 'cl-title', 'ARCHIVED CHATS · ' + AR.chats.length), q,
      h('div', 'cl-note', AR.updated ? 'List from ' + ago(AR.updated) + '. To update it, ask Claude: "refresh my archived chats for HYPERSPACE". Tap a chat to open it in the Claude app.' : ''));
    const rows = h('div', 'cl-archrows');
    wrap.append(top, rows); a.appendChild(wrap);
    function drawRows() {
      rows.textContent = '';
      if (!AR.ok) { rows.appendChild(h('div', 'cl-empty', 'No archived list yet.\nAsk Claude: "refresh my archived chats for HYPERSPACE" and it will fill this in.')); return; }
      const s = AR.q.trim().toLowerCase();
      const list = s ? AR.chats.filter((c) => (c.title + ' ' + c.project + ' ' + c.group).toLowerCase().includes(s)) : AR.chats;
      if (!list.length) { rows.appendChild(h('div', 'cl-empty', 'No archived chats match that.')); return; }
      let cur = '', box = null;
      for (const c of list) {
        const b = archBucket(c.created);
        if (b !== cur) { cur = b; const n = list.filter((x) => archBucket(x.created) === b).length; rows.appendChild(h('div', 'cl-archday', null, [h('b', '', b), h('span', 'cl-ago', n + (n === 1 ? ' chat' : ' chats'))])); box = h('div', 'cl-archgrid'); rows.appendChild(box); }
        const row = h('div', 'cl-asess');
        row.append(h('div', 'cl-atop', null, [h('b', '', c.group || c.project || 'CHAT'), h('span', 'cl-ago', archDate(c.created))]), h('div', 'cl-atitle', c.title));
        row.title = 'Open this chat in the Claude app';
        row.addEventListener('click', async () => { const ok = await call('claudeArchiveOpen', c.id).catch(() => false); if (!ok && typeof window.toast === 'function') window.toast('Could not open that chat in the Claude app.', true); });
        box.appendChild(row);
      }
    }
    drawRows();
  }
  function drawLatest() {
    const el = L.latest; if (!el) return; el.textContent = '';
    const l = M.latest; el.hidden = !l;
    if (!l) return;
    el.append(h('b', '', 'LATEST FROM CLAUDE'), h('span', 'cl-lp', ' · ' + l.project + ' · ' + ago(l.ts) + '  '), h('span', 'cl-lt', l.text.replace(/\s+/g, ' ')));
    el.title = 'Open the activity mirror'; el.onclick = () => { M.sel = l.id; setView('act'); };
  }
  function drawAct() {
    const a = L.act; if (!a || a.hidden) return;
    a.textContent = '';
    const list = h('div', 'cl-alist');
    const tg = h('label', 'cl-atoggle'); const cb = h('input'); cb.type = 'checkbox'; cb.checked = M.toast;
    cb.addEventListener('change', () => { M.toast = cb.checked; try { localStorage.setItem('hs-claude-toast', cb.checked ? '1' : '0'); } catch {} });
    tg.append(cb, h('span', '', ' pop-up when Claude replies in another session'));
    list.append(h('div', 'cl-title', 'RECENT ACTIVITY'), tg);
    if (!M.sessions.length) list.appendChild(h('div', 'cl-note', 'No Claude sessions found yet. They appear here when you use Claude Code or the Claude desktop app on this PC.'));
    for (const x of M.sessions) {
      const row = h('div', 'cl-asess' + (x.id === M.sel ? ' on' : ''));
      row.append(h('div', 'cl-atop', null, [h('i', 'cl-dot' + (x.running ? ' run' : '')), h('b', '', x.project), h('span', 'cl-ago', ago(x.mtime))]), h('div', 'cl-atitle', x.title));
      row.appendChild(btn('CONTINUE HERE', (ev) => { ev.stopPropagation(); continueHere(x.id); }, 'cl-cont', 'Resume this exact conversation in HYPERSPACE'));
      row.addEventListener('click', () => { M.sel = x.id; M.key = ''; drawAct(); readSel(); });
      list.appendChild(row);
    }
    const view = h('div', 'cl-aview'); L.aview = view;
    a.append(list, view); drawAview();
  }
  function drawAview() {
    const v = L.aview; if (!v) return;
    const d = M.data; const keep = v.scrollHeight - v.scrollTop - v.clientHeight < 80;
    v.textContent = '';
    if (!d) { v.appendChild(h('div', 'cl-empty', M.sel ? 'Reading…' : 'Pick a session on the left to see what Claude and you said there.')); return; }
    v.appendChild(h('div', 'cl-ahead', null, [h('b', '', d.title || 'session'), h('span', 'cl-ago', ' ' + (d.cwd || '') + (d.running ? '  ·  RUNNING NOW' : '')), d.truncated ? h('span', 'cl-ago', '  ·  showing the latest part only') : null]));
    for (const m of d.items) {
      if (m.role === 'user') v.appendChild(h('div', 'cl-msg u', null, [h('div', 'cl-who', 'YOU'), h('div', 'cl-pre-wrap', m.text)]));
      else if (m.role === 'ai') { const b = h('div', 'cl-body'); md(b, m.text); v.appendChild(h('div', 'cl-msg a', null, [h('div', 'cl-who', 'CLAUDE'), b])); }
      else if (m.role === 'tool') v.appendChild(h('div', 'cl-msg s', '⚙ ' + m.name + '  ' + m.text.replace(/\s+/g, ' ').slice(0, 140)));
      else if (m.role === 'res') v.appendChild(h('div', 'cl-msg s cl-res' + (m.err ? ' bad' : ''), '↳ ' + m.text.replace(/\s+/g, ' ').slice(0, 160)));
    }
    if (keep || !v._init) v.scrollTop = v.scrollHeight; v._init = true;
  }
  async function readSel() {
    if (!M.sel) { M.data = null; drawAview(); return; }
    const d = await call('claudeMirrorRead', M.sel).catch(() => null);
    const key = d ? d.mtime + ':' + d.items.length : '';
    if (key === M.key && M.data) return;
    M.key = key; M.data = d; drawAview();
  }
  async function mirrorRefresh(force) {
    if (!tabActive() && !force) return;
    let r; try { r = await call('claudeMirrorList', M.since); } catch { return; }
    if (!r) return;
    M.sessions = r.sessions || []; M.latest = r.latest; M.watching = !!r.watching;
    if (tabActive()) { M.since = Date.now(); M.fresh = 0; setBadge(0); } else M.fresh = r.fresh || 0;
    if (!M.sel && M.sessions[0]) M.sel = M.sessions[0].id;
    drawLatest();
    if (S.view === 'act' && L.act && !L.act.hidden) { const sc = L.act.querySelector('.cl-alist'), st = sc ? sc.scrollTop : 0; drawAct(); const sc2 = L.act.querySelector('.cl-alist'); if (sc2) sc2.scrollTop = st; readSel(); }
  }
  function mirrorOpen() {
    seen(); M.open = true;
    call('claudeMirrorWatch', true).then((w) => { M.watching = !!w; }).catch(() => {});
    if (!M.hooked && hs.on) { M.hooked = true; hs.on('claude-mirror', () => { if (tabActive()) mirrorRefresh(); }); }
    clearInterval(M.timer); M.timer = setInterval(() => { if (tabActive()) mirrorRefresh(); }, 3000);
    setTimeout(() => mirrorRefresh(true), 80);
  }
  function mirrorClose() { if (!M.open) return; M.open = false; clearInterval(M.timer); seen(); call('claudeMirrorWatch', false).catch(() => {}); }
  // badge + optional pop-up while the tab is closed: one light check every 20 s (the engine only re-reads files that changed)
  function mirrorBackground() {
    clearInterval(M.bg);
    M.bg = setInterval(async () => {
      if (root.classList.contains('active') || document.hidden) return;
      let r; try { r = await call('claudeMirrorList', M.since); } catch { return; }
      if (!r) return;
      M.latest = r.latest; M.fresh = r.fresh || 0; setBadge(M.fresh);
      if (M.toast && M.fresh > M.lastFresh && r.latest && typeof window.toast === 'function') window.toast('Claude replied in ' + r.latest.project);
      M.lastFresh = M.fresh;
    }, 20000);
  }
  async function continueHere(id) {
    if (S.running) { if (typeof window.toast === 'function') window.toast('Wait for the current turn to finish, or stop it first.', true); return; }
    const r = await call('claudeMirrorAttach', id).catch((e) => ({ ok: false, error: String(e.message || e) }));
    if (!r || !r.ok) { if (r && !r.cancelled && typeof window.toast === 'function') window.toast(r.error || 'Could not continue that session.', true); return; }
    if (isApi()) { S.engine = 'code'; ls('hs-cl-engine', 'code'); } // continuing a Claude Code session needs that engine
    S.projects = r.projects; S.selected = r.selected; newChat();
    S.chat.session = r.session; S.chat.title = r.title || 'continued session';
    S.chat.msgs = (r.items || []).filter((m) => m.role === 'user' || m.role === 'ai' || m.role === 'tool').map((m) => (m.role === 'tool' ? { role: 'tool', name: m.name, text: m.text, res: '(earlier in this session)' } : { role: m.role, text: m.text }));
    S.view = 'chat'; L.tr.hidden = false; L.foot.hidden = false; L.act.hidden = true;
    drawSide(); drawHead(); drawTr(); drawFoot(); drawStrip(); loadChats();
    S.chat.msgs.push({ role: 'sys', text: 'Continuing session ' + r.session.slice(0, 8) + '. What you send here is added to that same conversation.' }); addMsgEl(S.chat.msgs[S.chat.msgs.length - 1]);
  }

  // ---------- glyph rain (stops when the tab is hidden) ----------
  function rain() {
    const cv = L.rain; let cols = [], w = 0, hgt = 0, raf = 0, last = 0;
    const g = cv.getContext('2d'), chars = 'ｱｲｳｴｵｶｷｸｹｺ01234567ABCDEF<>/{}=';
    const size = () => { const r = cv.getBoundingClientRect(); w = cv.width = Math.max(1, r.width | 0); hgt = cv.height = Math.max(1, r.height | 0); cols = Array.from({ length: Math.ceil(w / 16) }, () => Math.random() * hgt / 16); };
    const tick = (t) => {
      raf = 0;
      if (!root.classList.contains('active') || document.hidden) return;
      raf = requestAnimationFrame(tick);
      if (t - last < 70) return; last = t;
      g.fillStyle = 'rgba(0,10,3,0.12)'; g.fillRect(0, 0, w, hgt); g.fillStyle = '#00ff6e'; g.font = '14px monospace';
      cols.forEach((y, i) => { g.fillText(chars[(Math.random() * chars.length) | 0], i * 16, y * 16); cols[i] = y * 16 > hgt && Math.random() > 0.97 ? 0 : y + 1; });
    };
    const kick = () => { if (!raf && root.classList.contains('active') && !document.hidden) { size(); raf = requestAnimationFrame(tick); } };
    HS.onView(() => setTimeout(kick, 30)); document.addEventListener('visibilitychange', kick); window.addEventListener('resize', () => { if (root.classList.contains('active')) size(); });
    kick();
  }

  // ---------- start ----------
  async function init() {
    build();
    try { Object.assign(S, await call('claudeState', true)); } catch (e) { root.appendChild(h('div', 'cl-msg e', 'The CLAUDE tab could not start: ' + String(e.message || e).replace(/^.*Error:\s*/, ''))); return; }
    await apiRefresh();
    // engine: last choice; first time, API when a key is saved, else Claude Code
    const saved = ls('hs-cl-engine');
    S.engine = saved === 'api' || saved === 'code' ? saved : (S.A && S.A.hasKey ? 'api' : 'code');
    const sc = ls('hs-cl-scope'); S.apiScope = sc && (sc === 'general' || S.projects.some((p) => p.id === sc)) ? sc : 'general';
    S.billing = ls('hs-cl-billing') === 'console' && (S.hasApiKey || S.A?.hasKey) ? 'console' : 'sub';
    S.apiModel = ls('hs-cl-apimodel') || ''; S.apiEffort = ls('hs-cl-apieffort') || '';
    if (S.A && !(S.A.models || []).some((m) => m.id === S.apiModel)) S.apiModel = '';
    // Settings > CLAUDE API changed the key / budget / instructions: refresh what this tab shows
    window.addEventListener('hs-cl-api', async () => { await apiRefresh(); if (isApi() && !S.running) { drawHead(); drawTr(); drawFoot(); drawStrip(); } });
    newChat(); drawSide(); drawHead(); drawTr(); drawFoot(); drawStrip(); loadChats(); rain(); mirrorOpen();
    hs.on('claude-ev', ev);
    setInterval(() => { if (S.running && root.classList.contains('active')) drawStrip(); }, 1000);
    S.started = true;
  }
  // build lazily the first time the tab is opened (keeps start-up fast)
  let booted = false;
  HS.onView((v) => { if (v === 'claude' && !booted) { booted = true; init(); } else if (v === 'claude') mirrorOpen(); else mirrorClose(); });
  mirrorBackground();
  // ask({ name, path, text, mode }): open the CLAUDE tab on a project folder (adding it if new), start a fresh chat and send `text`.
  // Used by private add-ons (personal/) so a button elsewhere in the app can hand Claude a job and show it working.
  async function ask(o) {
    if (booted) {} else { booted = true; await init(); }
    if (S.running) return { ok: false, error: 'Claude is already working in the CLAUDE tab. Wait for it, or press STOP there.' };
    let r;
    try { r = await call('claudeEnsureProject', o.name || 'PROJECT', o.path); } catch (e) { return { ok: false, error: String(e.message || e).replace(/^.*Error:\s*/, '') }; }
    S.projects = r.projects; S.selected = r.selected;
    if (isApi()) { S.engine = 'code'; ls('hs-cl-engine', 'code'); } // jobs from add-ons need Claude Code (they edit files)
    if (o.mode && MODES.some((m) => m[0] === o.mode)) S.mode = o.mode;
    newChat(); drawSide(); drawHead(); drawTr(); drawFoot(); loadChats();
    showView('claude');
    send(o.text);
    return { ok: true };
  }
  window.hsClaude = { ask, S, M, ev, build, mirrorRefresh: () => mirrorRefresh(true), continueHere: (id) => continueHere(id), init: () => { if (!booted) { booted = true; return init(); } } };
})();
