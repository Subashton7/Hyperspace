// Settings > GENERAL: two cards for the CLAUDE tab.
//  CLAUDE API: paste / test / remove your Claude Console API key (kept encrypted by src/claude-api.js; this page never
//  gets it back), default model and effort, web search, monthly budget, and your own instructions for Claude.
//  CLAUDE TAB LOOK: colour theme, font, text size, chat width, message style, glyph rain (localStorage hs-cl-look).
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (typeof hs === 'undefined' || hs.remote) return;
  const h = (tag, cls, text, kids) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; for (const k of kids || []) if (k) e.appendChild(k); return e; };
  const B = (text, fn, title) => { const b = h('button', 'act', text); if (title) b.title = title; b.addEventListener('click', fn); return b; };
  const row = (label, ...kids) => h('div', 'clset-row', null, [h('span', 'clset-l', label), ...kids]);
  const changed = (ev) => window.dispatchEvent(new Event(ev));
  let apiCard = null, lookCard = null, bridgeCard = null, busy = false;

  async function drawApi(note) {
    if (!apiCard) return;
    let A; try { A = await call('claudeApiState'); } catch (e) { apiCard.textContent = 'CLAUDE API could not load: ' + (e.message || e); return; }
    const s = A.settings || {}, m = A.month || { usd: 0, budget: s.budget };
    apiCard.textContent = '';
    const dot = A.hasKey ? '#00ff6e' : '#ffb020';
    const head = h('div', 'panel-head', null, [h('span', 'glyph', '●'), document.createTextNode(' CLAUDE API')]);
    head.firstChild.style.cssText = `color:${dot};text-shadow:0 0 8px ${dot}`;
    const body = h('div', 'set-body clset');
    apiCard.append(head, body);
    body.appendChild(h('div', 'dim tiny', 'Lets the CLAUDE tab talk to Claude with your own Claude Console key. Answers are paid from your Console credit, not your Claude subscription. Switch the CLAUDE tab to API at the top to use it.'));
    // key
    body.appendChild(row('KEY', h('b', '', A.hasKey ? 'SAVED (locked with Windows encryption)' : 'NOT SET')));
    if (!A.canEncrypt) body.appendChild(h('div', 'clset-warn', 'Windows encryption is not available right now, so a key cannot be stored.'));
    const inp = h('input', 'clset-in'); inp.type = 'password'; inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.placeholder = A.hasKey ? 'paste a new key here to replace the saved one' : 'paste your key here (starts with sk-ant-)';
    const msg = h('div', 'clset-msg', note || '');
    const save = B('SAVE KEY', async () => {
      if (!inp.value.trim()) { msg.textContent = 'Paste the key into the box first.'; return; }
      try { await call('claudeApiSetKey', inp.value); inp.value = ''; changed('hs-cl-api'); drawApi('Key saved. Press TEST to check it works.'); }
      catch (e) { inp.value = ''; msg.textContent = String(e.message || e).replace(/^.*Error:\s*/, ''); }
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); });
    body.appendChild(h('div', 'clset-row', null, [inp, save]));
    const acts = h('div', 'clset-row');
    if (A.hasKey) {
      acts.append(B(busy ? 'TESTING…' : 'TEST', async () => {
        if (busy) return; busy = true; msg.textContent = 'Asking Claude which models this key can use (free)…';
        const r = await call('claudeApiTest').catch((e) => ({ ok: false, error: String(e.message || e) }));
        busy = false; changed('hs-cl-api');
        drawApi(r.ok ? `It works. This key can use ${r.models.map((x) => x.replace('claude-', '').replace(/-(\d)-(\d)$/, ' $1.$2').toUpperCase()).join(', ')}.` : r.error);
      }, 'Checks the key with a free call'),
      B('REMOVE KEY', async () => { if (!confirm('Remove the saved API key from HYPERSPACE? (It still exists in your Console until you delete it there.)')) return; await call('claudeApiRemoveKey'); changed('hs-cl-api'); drawApi('Key removed from HYPERSPACE.'); }));
    }
    body.append(acts, msg);
    const how = h('details', 'clset-how');
    how.append(h('summary', '', 'How do I get a key?'),
      h('div', 'tiny', '1. In your browser open platform.claude.com and sign in.'),
      h('div', 'tiny', '2. Left menu: Keys, then Create key. Name: hyperspace-app. Expiration: none. Workspace: Default.'),
      h('div', 'tiny', '3. Press the copy button next to the key (it is shown only once), paste it in the box above, press SAVE KEY, then TEST.'),
      h('div', 'tiny', '4. Safety cap: in the Console, Spending & usage > Spend limits > Monthly spend limit > Set limit.'),
      h('div', 'tiny clset-warn', 'Never paste the key into a chat, a note, a file or a screenshot. If it ever leaks, delete it in the Console and make a new one.'));
    body.appendChild(how);
    // defaults
    const ms = h('select', 'clset-in');
    for (const x of A.models || []) { const o = h('option', '', `${x.label} (${x.note}) · $${x.in} in / $${x.out} out per million tokens`); o.value = x.id; ms.appendChild(o); }
    ms.value = s.model; ms.addEventListener('change', async () => { await call('claudeApiSaveSettings', { model: ms.value }); changed('hs-cl-api'); });
    body.appendChild(row('DEFAULT MODEL', ms));
    const es = h('select', 'clset-in');
    for (const [v, l] of [['low', 'LOW: quick and cheap'], ['medium', 'MEDIUM: balanced'], ['high', 'HIGH: thinks hardest, costs more']]) { const o = h('option', '', l); o.value = v; es.appendChild(o); }
    es.value = s.effort; es.addEventListener('change', async () => { await call('claudeApiSaveSettings', { effort: es.value }); changed('hs-cl-api'); });
    body.appendChild(row('DEFAULT EFFORT', es));
    const web = h('input'); web.type = 'checkbox'; web.checked = !!s.web;
    web.addEventListener('change', async () => { await call('claudeApiSaveSettings', { web: web.checked }); changed('hs-cl-api'); });
    body.appendChild(row('WEB SEARCH', h('label', 'clset-chk', null, [web, document.createTextNode(' Claude may search the web and open pages (Sonnet and Opus; about 1 cent per search)')])));
    // notes access (asked in the chat the first time; renderer/claude-tools.js)
    let nok = null; try { nok = localStorage.getItem('hs-cl-notes-ok'); } catch {}
    const ns = h('select', 'clset-in');
    for (const [v, l] of [['', 'ASK ME THE FIRST TIME'], ['always', 'ALLOWED: Claude may read and search my everyday notes'], ['no', 'OFF: Claude never sees my notes']]) { const o = h('option', '', l); o.value = v; ns.appendChild(o); }
    ns.value = nok === 'always' || nok === 'no' ? nok : '';
    ns.addEventListener('change', () => { try { if (ns.value) localStorage.setItem('hs-cl-notes-ok', ns.value); else localStorage.removeItem('hs-cl-notes-ok'); } catch {} });
    body.append(row('NOTES ACCESS', ns), h('div', 'dim tiny', 'Everyday pages only: the journal, dated entries and diary / password sections are never shared. Pages Claude opens are sent to Claude to read. Changes Claude wants to make (new pages, TO-DO, settings) always show ALLOW / DENY first.'));
    // budget
    const bud =h('input', 'clset-in clset-num'); bud.type = 'number'; bud.min = 1; bud.max = 1000; bud.value = s.budget;
    bud.addEventListener('change', async () => { await call('claudeApiSaveSettings', { budget: Number(bud.value) }); changed('hs-cl-api'); drawApi(); });
    const pct = Math.min(100, (Number(m.usd) / Math.max(1, Number(s.budget))) * 100);
    const bar = h('div', 'clset-bar', null, [h('i')]); bar.firstChild.style.width = pct + '%'; if (pct >= 80) bar.classList.add('hot');
    body.append(row('MONTHLY BUDGET $', bud, h('span', 'dim tiny', 'HYPERSPACE stops sending when this month reaches it')),
      row('THIS MONTH', h('b', '', `$${Number(m.usd || 0).toFixed(2)} of $${s.budget}`), h('span', 'dim tiny', `${m.calls || 0} answers · ${(m.tin || 0).toLocaleString()} tokens in / ${(m.tout || 0).toLocaleString()} out${m.searches ? ' · ' + m.searches + ' web searches' : ''} (estimate; the Console Usage page is exact)`)), bar);
    // instructions
    const ins = h('textarea', 'clset-in clset-ta'); ins.value = s.instructions || ''; ins.maxLength = 6000;
    ins.placeholder = 'Optional. What Claude should know about you and how to answer, e.g. "I am a DJ and VJ learning to code. Keep answers short, use plain words, give me copy-paste steps."';
    const insMsg = h('span', 'dim tiny');
    body.append(h('div', 'clset-l', 'YOUR INSTRUCTIONS FOR CLAUDE (API chats)'), ins,
      h('div', 'clset-row', null, [B('SAVE INSTRUCTIONS', async () => { await call('claudeApiSaveSettings', { instructions: ins.value }); insMsg.textContent = 'Saved. New messages use them.'; changed('hs-cl-api'); }), insMsg]));
  }

  // ---------- LOOK ----------
  const THEMES = [['matrix', 'MATRIX', '#00ff6e'], ['cyan', 'CYAN', '#22e4ff'], ['pink', 'PINK', '#ff4fd8'], ['purple', 'PURPLE', '#b26bff'], ['amber', 'AMBER', '#ffb020'], ['mono', 'MONO', '#e8e8e8']];
  const LOOK0 = { theme: 'matrix', font: 'mono', size: 13, width: 900, rain: true, bubbles: 'line' };
  const getLook = () => { try { return { ...LOOK0, ...JSON.parse(localStorage.getItem('hs-cl-look') || '{}') }; } catch { return { ...LOOK0 }; } };
  const setLook = (patch) => { const l = { ...getLook(), ...patch }; try { localStorage.setItem('hs-cl-look', JSON.stringify(l)); } catch {} changed('hs-cl-look'); drawLook(); };
  function seg(cur, opts, fn) { const w = h('div', 'clset-seg'); for (const [v, l] of opts) { const b = B(l, () => fn(v)); if (String(cur) === String(v)) b.classList.add('on'); w.appendChild(b); } return w; }
  function drawLook() {
    if (!lookCard) return;
    const l = getLook(); lookCard.textContent = '';
    const body = h('div', 'set-body clset');
    lookCard.append(h('div', 'panel-head', null, [h('span', 'glyph', '◈'), document.createTextNode(' CLAUDE TAB LOOK')]), body);
    const sw = h('div', 'clset-seg');
    for (const [v, lab, col] of THEMES) { const b = B(lab, () => setLook({ theme: v })); b.style.cssText = `color:${col};border-color:${l.theme === v ? col : ''};box-shadow:${l.theme === v ? '0 0 10px ' + col : 'none'}`; sw.appendChild(b); }
    body.append(row('COLOURS', sw),
      row('FONT', seg(l.font, [['mono', 'TERMINAL'], ['clean', 'CLEAN'], ['display', 'ORBITRON']], (v) => setLook({ font: v }))),
      row('MESSAGES', seg(l.bubbles, [['line', 'LINES'], ['card', 'CARDS']], (v) => setLook({ bubbles: v }))),
      row('CHAT WIDTH', seg(l.width, [[700, 'NARROW'], [900, 'NORMAL'], [1200, 'WIDE'], [2000, 'FULL']], (v) => setLook({ width: v }))));
    const sz = h('input'); sz.type = 'range'; sz.min = 11; sz.max = 20; sz.value = l.size; const szv = h('b', '', l.size + 'px');
    sz.addEventListener('input', () => { szv.textContent = sz.value + 'px'; }); sz.addEventListener('change', () => setLook({ size: Number(sz.value) }));
    const rn = h('input'); rn.type = 'checkbox'; rn.checked = !!l.rain; rn.addEventListener('change', () => setLook({ rain: rn.checked }));
    body.append(row('TEXT SIZE', sz, szv), row('GLYPH RAIN', h('label', 'clset-chk', null, [rn, document.createTextNode(' falling glyphs behind the chat')])),
      h('div', 'clset-row', null, [B('RESET LOOK', () => { try { localStorage.removeItem('hs-cl-look'); } catch {} changed('hs-cl-look'); drawLook(); }), B('OPEN CLAUDE TAB', () => showView('claude'))]));
  }

  // ---------- CLAUDE BRIDGE ----------
  async function drawBridge() {
    if (!bridgeCard) return;
    const st = await call('claudeBridgeGet'); bridgeCard.textContent = '';
    const body = h('div', 'set-body clset');
    const sel = h('select', 'clset-in');
    for (const [v, l] of [['off', 'OFF'], ['todo', 'TO-DO ONLY'], ['notes', 'TO-DO AND NOTES']]) { const o = h('option', '', l); o.value = v; sel.appendChild(o); }
    sel.value = st.mode;
    sel.addEventListener('change', async () => { await call('claudeBridgeSet', sel.value); drawBridge(); });
    const last = st.lastRead ? `Last read: ${st.lastRead.what}, ${new Date(st.lastRead.at).toLocaleString()}` : 'Nothing read since HYPERSPACE started.';
    body.append(row('CLAUDE MAY READ', sel), h('div', 'dim tiny', 'Lets Claude threads outside HYPERSPACE read these while the app is open (not in LITE mode or the background phone link). Reading only. What they read is sent to Claude. The journal, dated entries and diary / password pages are never shared.'), h('div', 'dim tiny', last));
    bridgeCard.append(h('div', 'panel-head', null, [h('span', 'glyph', '⇄'), document.createTextNode(' CLAUDE BRIDGE')]), body);
  }

  function mount() {
    const host = document.querySelector('#set-general'); if (!host) return;
    if (!apiCard || !host.contains(apiCard)) { apiCard = h('div', 'panel set-card'); apiCard.id = 'cl-api-card'; host.appendChild(apiCard); }
    if (!lookCard || !host.contains(lookCard)) { lookCard = h('div', 'panel set-card'); lookCard.id = 'cl-look-card'; host.appendChild(lookCard); }
    if (!bridgeCard || !host.contains(bridgeCard)) { bridgeCard = h('div', 'panel set-card'); bridgeCard.id = 'cl-bridge-card'; host.appendChild(bridgeCard); }
    drawApi(); drawLook(); drawBridge();
  }
  HS.onView((v) => { if (v === 'settings') setTimeout(mount, 250); });
  window.hsClaudeSettings = { mount };
})();
