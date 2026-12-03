// PHONE ONE-TAP BUTTONS: the laptop settings card (SETTINGS > GENERAL). The only place buttons are made: the phone just
// sees their names and presses them (src/phone-buttons.js). Off until the switch here is on.
(() => {
  if (!window.hs || hs.remote) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const msg = (e) => String(e?.message || e).replace(/^Error invoking remote method 'api': (Error: )?/, '');
  const ADD = [['lock', '🔒 LOCK LAPTOP'], ['sleep', '☾ SLEEP'], ['backup', '⇪ BACK UP NOTES'], ['diskcheck', '◔ DISK CHECK'], ['open:file', '↗ OPEN AN APP OR FILE…'], ['open:folder', '↗ OPEN A FOLDER…'], ['script', '▶ RUN A SCRIPT…']];
  let card = null, st = null, note = '';
  async function draw() {
    if (!card) return;
    try { st = await hs.call('buttonsGet'); } catch (e) { card.innerHTML = `<div class="panel-head"><span class="glyph">⚡</span> PHONE ONE-TAP BUTTONS</div><div class="set-body dim">${esc(msg(e))}</div>`; return; }
    const rows = st.list.map((b, i) => `<div class="pb-row" data-id="${esc(b.id)}" style="display:flex;gap:6px;align-items:center;padding:4px 0;border-bottom:1px solid rgba(0,255,110,.08)">
        <span style="width:22px;text-align:center">${esc(b.icon)}</span>
        <span style="flex:1;min-width:0"><b>${esc(b.label)}</b>${b.path ? `<br><span class="dim tiny" style="word-break:break-all">${esc(b.path)}</span>` : ''}${b.missing ? '<br><span class="tiny" style="color:#ff3b5c">not on this laptop any more</span>' : b.changed ? '<br><span class="tiny" style="color:#ffc400">changed since the button was made: the phone can’t run it until you OK it</span>' : ''}</span>
        ${b.changed && !b.missing ? '<button class="act sm" data-do="trust" title="Use the file as it is now">OK AGAIN</button>' : ''}
        <button class="act sm" data-do="rename" title="Rename">✎</button>
        <button class="act sm" data-do="up" ${i ? '' : 'disabled'} title="Move up">▲</button>
        <button class="act sm" data-do="down" ${i < st.list.length - 1 ? '' : 'disabled'} title="Move down">▼</button>
        <button class="act sm" data-do="del" title="Remove">✕</button></div>`).join('');
    card.innerHTML = `<div class="panel-head"><span class="glyph" style="${st.on ? 'color:#00ff6e;text-shadow:0 0 8px #00ff6e' : ''}">⚡</span> PHONE ONE-TAP BUTTONS</div><div class="set-body">
      <label class="check"><input type="checkbox" id="pb-on" ${st.on ? 'checked' : ''}> my phone may press these buttons (in its JOBS tab)</label>
      <div class="dim tiny" style="padding:4px 0 8px">The phone only ever sends which button was pressed: no commands, nothing typed. Each press shows on the phone as a job, and here as a notice. A script runs exactly as it was when you picked it; if it changes, it waits for OK AGAIN here. Nothing inside Music, Documents, Downloads or Pictures can be run (the phone can put files there).</div>
      <div id="pb-list">${rows || '<div class="dim">no buttons</div>'}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;padding:8px 0 0;align-items:center">
        <select id="pb-kind">${ADD.filter(([k]) => k !== 'diskcheck' || st.diskCheck).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
        <input id="pb-label" class="rt-input" maxlength="28" placeholder="name on the phone (optional)" spellcheck="false" style="flex:1;min-width:140px">
        <button class="act" id="pb-add">+ ADD</button></div>
      <div class="dim tiny" id="pb-msg" style="padding-top:6px">${esc(note)}</div></div>`;
    note = '';
  }
  async function act(fn) { try { st = await fn(); note = ''; } catch (e) { note = msg(e); } draw(); }
  function mount() {
    const host = $('#set-general'); if (!host) return;
    if (!card || !host.contains(card)) {
      card = document.createElement('div'); card.className = 'panel set-card pb-card'; host.appendChild(card);
      card.addEventListener('change', (e) => { if (e.target.id === 'pb-on') act(() => hs.call('buttonsOn', e.target.checked)); });
      card.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b || b.disabled) return;
        if (b.id === 'pb-add') {
          const [kind, what] = $('#pb-kind', card).value.split(':');
          return act(() => hs.call('buttonsAdd', kind, $('#pb-label', card).value.trim(), what || ''));
        }
        const id = b.closest('.pb-row')?.dataset.id; if (!id) return;
        const d = b.dataset.do;
        if (d === 'del') {
          if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'SURE?'; setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.textContent = '✕'; } }, 3000); return; }
          return act(() => hs.call('buttonsRemove', id));
        }
        if (d === 'up' || d === 'down') return act(() => hs.call('buttonsMove', id, d === 'up' ? -1 : 1));
        if (d === 'trust') return act(() => hs.call('buttonsTrust', id));
        if (d === 'rename') {
          const row = b.closest('.pb-row'), cur = st.list.find((x) => x.id === id)?.label || '';
          const inp = document.createElement('input'); inp.className = 'rt-input'; inp.maxLength = 28; inp.value = cur;
          const label = row.querySelector('b'); label.replaceWith(inp); inp.focus(); inp.select();
          const done = (save) => { if (inp.dataset.done) return; inp.dataset.done = '1'; if (save && inp.value.trim() && inp.value.trim() !== cur) act(() => hs.call('buttonsRename', id, inp.value.trim())); else draw(); };
          inp.addEventListener('keydown', (k) => { if (k.key === 'Enter') done(true); if (k.key === 'Escape') done(false); });
          inp.addEventListener('blur', () => done(true));
        }
      });
    }
    draw();
  }
  HS.onView((v) => { if (v === 'settings') setTimeout(mount, 300); });
})();
