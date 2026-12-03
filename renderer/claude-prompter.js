// CLAUDE tab > PROMPTER: the `prompter` skill set-up (engine: src/prompter.js). Adds a PROMPTER button to the
// CLAUDE | EXPERTS switch from outside renderer/claude.js (a MutationObserver puts it back if the tab redraws).
// Typed edits are never lost: nothing reloads over unsaved boxes; RELOAD asks first; saves refuse if the file changed elsewhere.
// Test hook: window.hsPrompter = { show, draw, dirty }.
(() => {
  if (window.hs && hs.liteBoot) return;
  if (typeof hs === 'undefined' || hs.remote) return;
  const root = document.getElementById('view-claude');
  if (!root) return;
  const call = (n, ...a) => hs.call(n, ...a);
  const h = (tag, cls, text, kids) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; for (const k of kids || []) if (k) e.appendChild(k); return e; };
  const B = (text, fn, cls, title) => { const b = h('button', cls || '', text); if (title) b.title = title; b.addEventListener('click', fn); return b; };
  const errText = (e) => String((e && e.message) || e).replace(/^.*Error:\s*/, '');

  const panel = h('div', 'cl-prompter'); panel.id = 'cl-prompter'; panel.hidden = true;
  let S = null, names = null, dirty = false, msg = '', msgBad = false, btn = null, shown = false;

  function say(t, bad) { msg = t; msgBad = !!bad; const m = panel.querySelector('.clp-msg'); if (m) { m.textContent = t; m.classList.toggle('bad', !!bad); } }
  function setDirty(d) { dirty = d; const s = panel.querySelector('.clp-save'); if (s) s.disabled = !d; const u = panel.querySelector('.clp-unsaved'); if (u) u.hidden = !d; }

  async function load(force) {
    if (dirty && !force) { say('You have unsaved name edits, so the page did not reload. SAVE them, or press RELOAD to throw them away.', true); return; }
    try { S = await call('prompterState'); } catch (e) { S = null; say('Could not read the prompter files: ' + errText(e), true); }
    names = S && S.names ? S.names.map((n) => ({ name: n.name, heard: n.heard.join(', ') })) : null;
    setDirty(false); draw();
  }

  function card(title, kids, cls) { return h('div', 'clp-card' + (cls ? ' ' + cls : ''), null, [h('div', 'clp-h', title), ...kids]); }

  function draw() {
    panel.textContent = '';
    const top = h('div', 'clp-top', null, [h('span', 'clp-logo', 'PROMPTER'), h('span', 'clp-sub', 'tidies your prompts before Claude runs them'), h('span', 'clp-grow'),
      B('RELOAD', () => { if (dirty && !confirm('Throw away your unsaved name edits and reload from the files?')) return; load(true); }, '', 'Read the files again')]);
    panel.appendChild(top);
    const m = h('div', 'clp-msg' + (msgBad ? ' bad' : ''), msg); panel.appendChild(m);
    if (!S) return;
    const grid = h('div', 'clp-grid'); panel.appendChild(grid);

    // ON / OFF
    const on = !!S.on;
    const sw = h('button', 'clp-switch' + (on ? ' on' : ''), null, [h('i'), h('b', '', on ? 'ON' : 'OFF')]);
    sw.title = on ? 'Turn prompter off (removes the Prompt Rewriting part of your Claude instructions; a copy is kept to put back)' : 'Turn prompter on (puts the Prompt Rewriting part back into your Claude instructions)';
    sw.disabled = !S.hasClaudeMd;
    sw.addEventListener('click', async () => {
      sw.disabled = true;
      try { const r = await call('prompterSetOn', !on, S.mdStamp); S = { ...S, ...r, names: S.names }; say(r.on ? 'Prompter is ON. New Claude sessions will use it.' : 'Prompter is OFF. New Claude sessions will skip it. (A copy is kept, so ON puts it back.)'); }
      catch (e) { say(errText(e), true); }
      drawKeepNames();
    });
    grid.appendChild(card('STATUS', [
      h('div', 'clp-row', null, [sw, h('span', 'clp-dim', on ? 'Claude checks each prompt and fixes, rewrites or asks when it helps.' : 'Claude runs your prompts exactly as typed.')]),
      h('div', 'clp-dim tiny', S.hasClaudeMd ? 'Switch lives in your Claude instructions file (CLAUDE.md, "Prompt Rewriting" part). Applies to new sessions.' : 'No Claude instructions file (CLAUDE.md) found on this PC.'),
      S.hasSkill ? null : h('div', 'clp-warn', 'The prompter skill is not installed on this PC.'),
    ]));

    // DELAY + ALWAYS WAIT
    const d = S.delay || {};
    grid.appendChild(card('AUTO-SEND', [
      h('div', 'clp-big', d.text || '?'),
      h('div', 'clp-dim', 'After a rewrite, Claude waits this long for your answer, then runs the rewrite.' + (d.cronMin ? ` (The timer is set ${d.cronMin} min ahead, since it counts in whole minutes.)` : '')),
      h('div', 'clp-sub2', 'ALWAYS WAITS FOR YOU (no timer)'),
      S.waits && S.waits.length ? h('ul', 'clp-waits', null, S.waits.map((w) => { const li = h('li', '', null, [h('b', '', w.title.replace(/\bhe\b/g, 'you'))]); li.title = w.text.replace(/\bhe\b/g, 'you').replace(/\bhis\b/g, 'your'); return li; })) : h('div', 'clp-dim', 'not found in the skill'),
    ]));

    // NAMES
    const list = h('div', 'clp-names');
    const nameCard = card('VOICE-TYPING NAMES', [
      h('div', 'clp-dim', 'Names Claude fixes quietly when speech-to-text gets them wrong. Left: the right spelling. Right: what it sometimes hears, split by commas.'),
      list,
    ], 'wide');
    grid.appendChild(nameCard);
    if (!names) { list.appendChild(h('div', 'clp-warn', S.hasSkill ? 'Could not find the name list in the prompter skill.' : 'Prompter skill not installed.')); }
    else {
      names.forEach((n, i) => {
        const a = h('input', 'cl-in clp-nm'); a.value = n.name; a.placeholder = 'NAME'; a.spellcheck = false;
        const b = h('input', 'cl-in clp-hd'); b.value = n.heard; b.placeholder = 'heard as… (optional)'; b.spellcheck = false;
        a.addEventListener('input', () => { n.name = a.value; setDirty(true); });
        b.addEventListener('input', () => { n.heard = b.value; setDirty(true); });
        list.appendChild(h('div', 'clp-nrow', null, [a, b, B('×', () => { names.splice(i, 1); setDirty(true); draw(); }, 'clp-x', 'Remove this name')]));
      });
      const save = B('SAVE NAMES', saveNames, 'clp-save'); save.disabled = !dirty;
      const un = h('span', 'clp-unsaved', '● unsaved'); un.hidden = !dirty;
      nameCard.appendChild(h('div', 'clp-row', null, [B('+ ADD NAME', () => { names.push({ name: '', heard: '' }); setDirty(true); draw(); const ins = list.querySelectorAll('.clp-nm'); ins[ins.length - 1]?.focus(); }), h('span', 'clp-grow'), un, save]));
    }

    // LOG
    const L = S.log || [];
    grid.appendChild(card('CORRECTIONS LOG', [
      h('div', 'clp-dim', 'Each time you corrected a rewrite or a name guess. Newest first. Claude reads this before rewriting.'),
      L.length ? h('div', 'clp-log', null, L.map((e) => h('div', 'clp-le', null, [
        h('div', 'clp-lt', null, [h('b', '', e.date), document.createTextNode(e.project ? ' · ' + e.project : '')]),
        e.wrote || e.wanted ? h('div', '', null, [h('span', 'clp-dim', 'wrote '), document.createTextNode(e.wrote || '?'), h('span', 'clp-dim', '  →  you wanted '), document.createTextNode(e.wanted || '?')]) : h('div', '', e.raw),
        e.lesson ? h('div', 'clp-lesson', 'lesson: ' + e.lesson) : null,
      ]))) : h('div', 'clp-empty', S.hasLog ? 'No corrections yet.' : 'No corrections log on this PC yet.'),
    ], 'wide'));
  }
  // after ON/OFF: redraw but keep any typed names
  function drawKeepNames() { draw(); setDirty(dirty); }

  async function saveNames() {
    const list = names.map((n) => ({ name: n.name.trim(), heard: n.heard.split(',').map((x) => x.trim()).filter(Boolean) })).filter((n) => n.name);
    if (!list.length) { say('Keep at least one name.', true); return; }
    try {
      const r = await call('prompterSetNames', list, S.skStamp);
      S = r; names = r.names ? r.names.map((n) => ({ name: n.name, heard: n.heard.join(', ') })) : names;
      setDirty(false); say('Names saved (' + list.length + '). New Claude sessions use them.'); draw();
    } catch (e) { say(errText(e), true); } // boxes keep what you typed
  }

  function others(hide) { // everything else in the CLAUDE tab (chat, experts, other sections)
    for (const k of root.children) if (k !== panel && !k.classList.contains('cl-switch')) { if (hide) { if (!k.hidden) { k.dataset.clpHid = '1'; k.hidden = true; } } }
  }
  function show(v) {
    shown = v; panel.hidden = !v;
    if (btn) btn.classList.toggle('on', v);
    if (v) {
      others(true);
      root.querySelectorAll('.cl-switch button').forEach((b) => { if (b !== btn) b.classList.remove('on'); });
      if (!S) load(); else if (!dirty) load(); // fresh read each time, never over unsaved edits
    }
  }
  function mount() {
    const bar = root.querySelector('.cl-switch');
    if (!bar) return;
    if (!btn || !bar.contains(btn)) {
      btn = h('button', '', 'PROMPTER'); btn.title = 'Prompter: how Claude tidies your prompts (on/off, names, corrections)';
      btn.addEventListener('click', () => show(true));
      bar.appendChild(btn);
      bar.addEventListener('click', (e) => { // another section's button: hide this one, and un-hide what we hid if their code doesn't
        const b = e.target.closest('button'); if (!b || b === btn || !shown) return;
        shown = false; panel.hidden = true; btn.classList.remove('on');
        if (/^CLAUDE$/.test(b.textContent.trim())) for (const k of root.children) if (k.dataset.clpHid && k.classList.contains('claude')) { k.hidden = false; }
        for (const k of root.children) delete k.dataset.clpHid;
      }, true);
    }
    if (panel.parentNode !== root) root.appendChild(panel);
  }
  new MutationObserver(mount).observe(root, { childList: true });
  mount();
  window.hsPrompter = { show, draw, load, get dirty() { return dirty; } };
})();
