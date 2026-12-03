// SET PREP on the phone (2026-12-01, "laptop power" round 2): while a track plays, tap ✎ PREP under its name in NOW
// PLAYING to give it stars, tags and a note. They save into CRATE's own data on the laptop (src/crate-prep.js), never
// into rekordbox or the music file. Saved on the phone first (phone-outbox.js), so it works with the laptop off and
// goes over when the laptop is back. The lists to browse (STARRED, 4+ STARS, each tag) are in MUSIC's list picker.
(() => {
  const UI = window.PhoneUI, PM = window.PhoneMusic;
  if (!UI || !PM || !window.PhoneBox || !window.hs || hs.plain) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sheet = $('#prep-sheet');
  const P = { id: null, noteT: 0 };
  const STARTERS = ['warmup', 'peak', 'closer', 'vocal', 'dubby', 'heavy', 'melodic', 'tool'];

  function status() {
    const waiting = !!PhoneBox.pendingPrep()[P.id];
    $('#pp-st').textContent = waiting ? (UI.up() ? 'SENDING…' : '✓ SAVED ON PHONE · LAPTOP NOT CONNECTED · SENDS LATER') : UI.up() ? '✓ SAVED IN CRATE ON THE LAPTOP' : '✓ UP TO DATE';
  }
  function draw() {
    const t = PM.byId(P.id) || PM.track();
    if (!t) return close();
    $('#pp-name').textContent = `${t.title || 'untitled'}${t.artist ? ` · ${t.artist}` : ''}`;
    const s = t.stars || 0;
    $('#pp-stars').innerHTML = [1, 2, 3, 4, 5].map((n) => `<button data-star="${n}" class="${n <= s ? 'on' : ''}" aria-label="${n} star${n > 1 ? 's' : ''}">${n <= s ? '★' : '☆'}</button>`).join('') + `<button data-star="0" class="pp-clear" aria-label="no stars">✕</button>`;
    const mine = t.tags || [];
    const known = [...new Set([...mine, ...PM.tags().map((x) => x.tag), ...STARTERS])].slice(0, 30);
    $('#pp-tags').innerHTML = known.map((g) => `<button class="td-chip${mine.includes(g) ? ' on' : ''}" data-tag="${esc(g)}">#${esc(g)}</button>`).join('');
    // (never over a note still being typed: it is sent a moment after the last key)
    if (document.activeElement !== $('#pp-note') && !P.noteDirty) $('#pp-note').value = t.note || '';
    status();
  }
  function open(t) {
    if (!t) return UI.toast('PLAY A TRACK FIRST', true);
    P.id = t.id; P.noteDirty = false; draw();
    sheet.classList.remove('hidden');
  }
  function close() { flushNote(); sheet.classList.add('hidden'); P.id = null; }
  // one change: on the phone at once (list, player), then into the outbox for the laptop
  function change(patch) {
    const t = PM.byId(P.id); if (!t) return;
    Object.assign(t, patch);
    PhoneBox.prep(P.id, patch);
    draw(); PM.redraw();
  }
  function flushNote() {
    clearTimeout(P.noteT); P.noteDirty = false;
    const t = P.id && PM.byId(P.id); if (!t) return;
    const v = $('#pp-note').value.slice(0, 2000);
    if (v.trim() !== (t.note || '').trim()) change({ note: v.trim() });
  }

  document.addEventListener('click', (e) => { if (e.target.closest('#np-prep')) open(PM.track()); });
  $('#pp-x').addEventListener('click', close);
  $('#pp-stars').addEventListener('click', (e) => {
    const b = e.target.closest('[data-star]'); if (!b) return;
    const t = PM.byId(P.id), n = +b.dataset.star;
    change({ stars: t && t.stars === n ? 0 : n }); // (tap the same star again: no stars)
  });
  $('#pp-tags').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tag]'); if (!b) return;
    const t = PM.byId(P.id); if (!t) return;
    const g = b.dataset.tag, cur = t.tags || [];
    if (!cur.includes(g) && cur.length >= 12) return UI.toast('AT MOST 12 TAGS ON A TRACK', true);
    change({ tags: cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g] });
  });
  function addTag() {
    const inp = $('#pp-new'), g = inp.value.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 24);
    if (!g) return;
    const t = PM.byId(P.id); if (!t) return;
    const cur = t.tags || [];
    inp.value = '';
    if (cur.includes(g)) return;
    if (cur.length >= 12) return UI.toast('AT MOST 12 TAGS ON A TRACK', true);
    change({ tags: [...cur, g] });
  }
  $('#pp-add').addEventListener('click', addTag);
  $('#pp-new').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } });
  $('#pp-note').addEventListener('input', () => { P.noteDirty = true; clearTimeout(P.noteT); P.noteT = setTimeout(flushNote, 1200); });
  $('#pp-note').addEventListener('blur', flushNote);

  // the laptop's answer: its tag list, and the track as saved there
  PhoneBox.on('prep', (r) => {
    if (!r || !r.id) return;
    if (Array.isArray(r.prepTags)) PM.setTags(r.prepTags);
    const t = PM.byId(r.id);
    if (t && !PhoneBox.pendingPrep()[r.id]) Object.assign(t, { stars: r.stars, tags: r.tags, note: r.note });
    if (P.id) draw();
    PM.redraw();
  });
  PhoneBox.on('change', () => { if (P.id) status(); });
  addEventListener('hs-up', () => { if (P.id) status(); });
  window.PhonePrep = { open: (id) => open(PM.byId(id)) };
})();
