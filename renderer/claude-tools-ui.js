// CLAUDE tab agent: use ANY HYPERSPACE screen like the user would, for the many features that have no tool of their own.
// ui_read lists a tab's visible text and its controls (buttons, switches, boxes, menus) with a number each; ui_press
// presses one and ui_set fills / picks / ticks one, both only after the user's ALLOW. Never reachable: NOTES (journal and
// private pages), the CLAUDE tab itself, password boxes, and anything about keys, tokens, passwords or the notes vault
// (the CLAUDE API key card in Settings included). Popup windows and file dialogs a button opens are the user's to answer.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (typeof hs === 'undefined' || hs.remote || !window.hsClaudeTools) return;
  const T = window.hsClaudeTools, K = T.KIT;
  const TABS = { operations: 'nexus', fans: 'afterburner', music: 'crate', deck: 'deck', gaming: 'gamehub', router: 'router', senses: 'senses', todo: 'todo', hardware: 'hardware', settings: 'settings' };
  const NAMES = Object.keys(TABS);
  // never read or touched: the notes vault, this chat, the API key card, anything secret-looking
  const OFF = '#view-notes, #view-claude, #cl-api-card, #cl-bridge-card, [data-private], .nt-lock, [type=password]';
  const SECRETY = /pass(word|phrase)?|api.?key|secret|token|vault|journal|diary|pin\b|recovery|credential|rabbit|twr|easter|egg/i; // the White Rabbit and eggs stay a surprise
  const CTRL = 'button, input, select, textarea, [role=button], [role=switch], [role=tab], [contenteditable=true], .seg > *[data-v]';

  const viewEl = (tab) => document.getElementById('view-' + TABS[tab]);
  // visible inside its tab, even while the tab itself is hidden behind the CLAUDE tab (so the user keeps their chat in view)
  function shown(el, v) {
    for (let n = el; n && n !== v; n = n.parentElement) { if (n.hidden || getComputedStyle(n).display === 'none' || getComputedStyle(n).visibility === 'hidden') return false; }
    return true;
  }
  function labelOf(el) {
    const id = el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    const raw = el.getAttribute('aria-label') || (id && id.textContent) || (el.closest('label') && el.closest('label').textContent) || el.textContent || el.title || el.placeholder || el.name || el.dataset.v || el.dataset.st || '';
    let l = raw.replace(/\s+/g, ' ').trim();
    if (!l) { // a slider / menu / box with no words of its own: the label text just before it in its row
      for (let p = el.parentElement, d = 0; p && d < 3 && !l; p = p.parentElement, d++) {
        const prev = [...p.querySelectorAll('.set-l, label, .lbl, .k, h3, h4, b, span')].filter((x) => x !== el && !x.contains(el) && (x.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) && x.textContent.trim() && !/^[\d.,:%°]+\s?[a-z°%]{0,3}$/i.test(x.textContent.trim())).pop(); // not a value readout like 70% / 0.55
        if (prev) l = prev.textContent.replace(/\s+/g, ' ').trim();
      }
    }
    return l.slice(0, 60);
  }
  // section switches inside a tab (Settings DISPLAY / GENERAL…, MUSIC LIBRARY / PLAYER / VJ): only change what is shown
  const isSection = (el) => el.matches('#set-tabs > button[data-st], #cr-secseg > button[data-sec]'); // exact list: these only switch which page shows
  function blocked(el) {
    if (el.closest(OFF)) return true;
    const hint = [el.id, el.className && String(el.className), el.name, el.getAttribute('aria-label'), el.placeholder, el.title, el.closest('[id]')?.id].join(' ');
    return SECRETY.test(hint) || SECRETY.test(labelOf(el));
  }
  function kind(el) {
    const t = el.tagName.toLowerCase(), ty = (el.type || '').toLowerCase();
    if (t === 'select') return 'menu';
    if (t === 'textarea' || el.isContentEditable) return 'text box';
    if (t === 'input') return ty === 'checkbox' ? 'tick box' : ty === 'radio' ? 'choice' : ty === 'range' ? 'slider' : ty === 'color' ? 'colour' : ty === 'file' ? 'file picker' : 'text box';
    return isSection(el) ? 'section tab' : el.getAttribute('role') === 'switch' ? 'switch' : t === 'a' ? 'link' : 'button';
  }
  // the tab's controls in page order; the same numbers come back on the next scan unless the page changed
  function scan(tab) {
    const v = viewEl(tab); if (!v) return [];
    return [...v.querySelectorAll(CTRL)].filter((el) => !blocked(el) && shown(el, v) && kind(el) !== 'file picker').slice(0, 300);
  }
  function stateOf(el) {
    const k = kind(el);
    if (k === 'tick box' || k === 'choice') return el.checked ? 'on' : 'off';
    if (k === 'menu') return 'now: ' + (el.selectedOptions[0]?.textContent.trim() || el.value) + ' | options: ' + [...el.options].slice(0, 20).map((o) => o.textContent.trim()).join(' / ');
    if (k === 'slider') return `now ${el.value} (${el.min || 0}-${el.max || 100})`;
    if (k === 'text box') return el.value ? 'now: ' + String(el.value).slice(0, 80) : 'empty';
    const on = el.classList.contains('on') || el.classList.contains('active') || el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true';
    return (on ? 'selected' : '') + (el.disabled ? (on ? ', ' : '') + 'disabled' : '');
  }
  function pageText(tab) {
    const v = viewEl(tab); if (!v) return '';
    // only text the user could see on that tab: hidden sections, the notes vault, password boxes and secret-looking blocks are skipped
    const ok = new Map(), parts = [];
    const vis = (el) => { if (!el || el === v) return true; if (ok.has(el)) return ok.get(el); const r = !el.matches(OFF + ', script, style, svg, canvas, .sealed-canvas') && !(el.id && SECRETY.test(el.id)) && !el.hidden && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && vis(el.parentElement); ok.set(el, r); return r; };
    const w = document.createTreeWalker(v, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(), len = 0; n && len < 6000; n = w.nextNode()) { const t = n.nodeValue.replace(/\s+/g, ' ').trim(); if (t && vis(n.parentElement)) { parts.push(t); len += t.length + 1; } }
    return K.scrub(parts.join('\n')).slice(0, 5000);
  }
  // tabs that only build their page the first time they are opened: open once, then go back to where the user was
  async function open(tab) {
    if (!TABS[tab]) throw new Error('No such tab. Tabs: ' + NAMES.join(', ') + ' (NOTES and CLAUDE are never available).');
    if (HS.view === TABS[tab] || scan(tab).length > 2) return;
    const was = HS.view; showView(TABS[tab]); await new Promise((r) => setTimeout(r, 900)); if (was && was !== HS.view) showView(was);
  }
  function find(tab, index, label) {
    const list = scan(tab), el = list[index - 1];
    if (!el) throw new Error(`There is no control number ${index} on ${tab.toUpperCase()} now. Read the tab again with ui_read.`);
    const l = labelOf(el);
    if (!String(label || '').trim()) throw new Error('Give the name of the control as well as its number (from ui_read).');
    if (l.toLowerCase() !== String(label).trim().toLowerCase()) throw new Error(`Control ${index} is now "${l}", not "${label}". The page changed: read it again with ui_read.`);
    if (el.disabled) throw new Error(`"${l}" is switched off (disabled) right now.`);
    return el;
  }
  const last = {}; // what the ALLOW card names: tab -> labels from the last ui_read
  const after = async (tab) => { await new Promise((r) => setTimeout(r, 900)); return pageText(tab).slice(0, 1500); };

  T.add({
    defs: [
      { name: 'ui_read', ok: false, description: 'Read one HYPERSPACE tab (in the background; the user stays on their chat) the way they would see it: its text and a numbered list of its controls (buttons, switches, menus, sliders, text boxes) with their current state. '
          + 'Use it for any feature that has no tool of its own (e.g. Settings options, HARDWARE fan curve controls, DECK scenes, HARDWARE info, SENSES, router rules), then ui_press / ui_set. NOTES and CLAUDE can never be read.',
        input_schema: K.obj({ tab: K.str('Which tab', { enum: NAMES }), find: K.str('Only list controls whose name contains this, or ""') }) },
      { name: 'ui_show', ok: false, description: 'Switch to another section of a HYPERSPACE tab (a control ui_read lists as "section tab", e.g. Settings GENERAL / CRATE / ABOUT, MUSIC LIBRARY / PLAYER / VJ) so its controls can be read. Changes nothing else, so it needs no permission. Returns the tab again like ui_read.',
        input_schema: K.obj({ tab: K.str('Which tab', { enum: NAMES }), index: { type: 'integer', description: 'Number of the section tab from ui_read' }, label: K.str('Its name exactly as ui_read showed it') }) },
      { name: 'ui_press', ok: true, description: 'Press one button / switch / link on a HYPERSPACE tab, by its number and name from ui_read (both must still match). Asks the user first. Returns the tab\'s text afterwards so you can check it worked.',
        input_schema: K.obj({ tab: K.str('Which tab', { enum: NAMES }), index: { type: 'integer', description: 'The control\'s number from ui_read' }, label: K.str('The control\'s name exactly as ui_read showed it') }) },
      { name: 'ui_set', ok: true, description: 'Change one menu, slider, tick box, choice or text box on a HYPERSPACE tab, by its number and name from ui_read. Value: the option text for a menu, a number for a slider, "on"/"off" for a tick box or choice, any text for a text box. Asks the user first.',
        input_schema: K.obj({ tab: K.str('Which tab', { enum: NAMES }), index: { type: 'integer', description: 'The control\'s number from ui_read' }, label: K.str('The control\'s name exactly as ui_read showed it'), value: K.str('The new value') }) },
    ],
    async run(name, i) {
      i = i || {};
      const tab = String(i.tab || '').toLowerCase();
      await open(tab);
      if (name === 'ui_read') {
        const q = String(i.find || '').trim().toLowerCase();
        const ctrls = scan(tab).map((el, n) => ({ n: n + 1, kind: kind(el), name: labelOf(el) || '(no name)', state: stateOf(el) || undefined })).filter((c) => !q || c.name.toLowerCase().includes(q));
        last[tab] = Object.fromEntries(ctrls.map((c) => [c.n, c.name]));
        return K.J({ tab, text: pageText(tab), controls: ctrls.slice(0, 200), note: ctrls.length > 200 ? 'More controls: use "find" to narrow.' : undefined });
      }
      const el = find(tab, K.clamp(i.index, 1, 999, 0), i.label), l = labelOf(el), k = kind(el);
      if (name === 'ui_show') {
        if (k !== 'section tab') throw new Error(`"${l}" is a ${k}, not a section tab; pressing it needs ui_press (with the user's ALLOW).`);
        el.click(); await new Promise((r) => setTimeout(r, 500));
        return T.run('ui_read', { tab, find: '' });
      }
      if (name === 'ui_press') {
        if (!/button|switch|link/.test(k)) throw new Error(`"${l}" is a ${k}; use ui_set for it.`);
        el.scrollIntoView({ block: 'nearest' }); el.click();
        return `Pressed "${l}" on ${tab.toUpperCase()}. The tab now says:\n` + await after(tab);
      }
      const v = String(i.value ?? '');
      if (k === 'menu') {
        const o = [...el.options].find((x) => x.textContent.trim().toLowerCase() === v.trim().toLowerCase() || x.value.toLowerCase() === v.trim().toLowerCase());
        if (!o) throw new Error(`"${l}" has no option "${v}". Options: ${[...el.options].map((x) => x.textContent.trim()).join(', ')}`);
        el.value = o.value;
      } else if (k === 'tick box' || k === 'choice') { const on = /^(on|true|yes|1|tick|ticked|checked)$/i.test(v.trim()); if (el.checked !== on) el.click(); return `"${l}" is now ${el.checked ? 'ON' : 'OFF'}.\n` + await after(tab); }
      else if (k === 'slider') { const n = Number(v); if (!Number.isFinite(n)) throw new Error('A slider needs a number.'); el.value = String(n); }
      else if (k === 'text box') { if (el.isContentEditable) el.textContent = v.slice(0, 2000); else el.value = v.slice(0, 2000); }
      else throw new Error(`"${l}" is a ${k}; use ui_press for it.`);
      el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
      return `Set "${l}" to ${v.slice(0, 80)} on ${tab.toUpperCase()}. The tab now says:\n` + await after(tab);
    },
    describe(name, i) {
      // named from the page as it is right now (the same control run() will press), with the words around it so
      // two controls with the same name can be told apart
      const tab = String(i?.tab || '').toLowerCase(), T2 = String(i?.tab || '').toUpperCase();
      let el = null; try { el = TABS[tab] ? scan(tab)[K.clamp(i?.index, 1, 999, 0) - 1] : null; } catch {}
      const lab = el ? labelOf(el) : `control ${i?.index}`;
      const row = el ? (el.closest('.set-row, .row, tr, li, .card, section, .set-card') || el.parentElement)?.textContent.replace(/\s+/g, ' ').trim().slice(0, 90) : '';
      const where = row && row !== lab ? ` (in: "${row}")` : '';
      const warn = el && i?.label && lab.toLowerCase() !== String(i.label).trim().toLowerCase() ? ` [Claude asked for "${String(i.label).slice(0, 40)}", which no longer matches: this will be refused]` : '';
      return (name === 'ui_press' ? `Press "${lab}" on the ${T2} tab` : `Set "${lab}" on the ${T2} tab to ${String(i?.value ?? '').slice(0, 60).toUpperCase()}`) + where + warn;
    },
  });
})();
