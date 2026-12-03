// MUSIC tab shell (Core): the LIBRARY | DJ PERFORMANCE | VJ | DECK | PHOTO FX section tiles. Each tile shows only when
// its module is installed: LIBRARY needs `player`, DJ PERFORMANCE needs `dj`, VJ and PHOTO FX need `vj`; DECK (volume,
// now playing, speakers and screens; it used to be its own tab) is always there, so MUSIC is never empty. MUSIC opens
// on the section you used last, else the first one that is there.
// The VJ-only parts (VJ FULL, the mini player, ? help, VJ keys, the stage bar) live in modules/vj/vj-stage.js, which
// plugs in through HS.musicShell.vj = { full, apply(state) } and calls HS.musicShell.apply() when its state changes.
// Keeps: HS.setCrateSection(s), the 'hs-crate-section' event, showView('deck') -> MUSIC > DECK, showView('vj') -> MUSIC > VJ.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: MUSIC stays off to save memory (see LOOKS LEVEL in src/main.js)
  const $ = (s) => document.querySelector(s);
  const view = $('#view-crate'), crate = view && view.querySelector('.crate');
  if (!crate) return;
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };
  const deckWrap = $('#cr-deckwrap'), oldDeck = document.querySelector('#view-deck .deck-grid');
  if (oldDeck && deckWrap) deckWrap.appendChild(oldDeck); // the DECK panels live here now; deck.js keeps finding them by id

  const has = (id) => ((window.hs && hs.modules) || []).some((m) => m.id === id);
  const NEED = { lib: 'player', dj: 'dj', vj: 'vj', photo: 'vj' }; // deck: always there
  const there = (s) => s === 'deck' || (NEED[s] ? has(NEED[s]) : false);
  const ORDER = ['lib', 'dj', 'vj', 'deck', 'photo'];
  const first = () => ORDER.find(there);
  // a tile whose module is missing goes, and so does what only it uses (the music bar needs the player)
  for (const s of ORDER) if (!there(s)) document.querySelectorAll(`#cr-secseg [data-sec="${s}"]`).forEach((b) => { b.hidden = true; b.classList.add('hidden'); });
  if (!there('lib')) document.querySelectorAll('#view-crate .cr-player').forEach((b) => { b.hidden = true; b.classList.add('hidden'); });
  if (!there('vj')) $('#cr-fill')?.classList.add('hidden');

  // HS.crateSection is 'lib' for both LIBRARY and DJ (the player's mode tells them apart), or 'vj' | 'deck' | 'photo'
  const saved = ls('crateSection');
  if (!HS.crateSection) HS.crateSection = ['lib', 'vj', 'deck', 'photo'].includes(saved) ? saved : 'lib';
  const fix = () => { // a section whose module is missing -> the first one that is there
    const s = HS.crateSection;
    if (!(s === 'lib' ? there('lib') || there('dj') : there(s))) { const f = first(); HS.crateSection = f === 'dj' ? 'lib' : f; }
  };
  fix();
  const djMode = () => !!(window.CRATE && window.CRATE.C && window.CRATE.C.mode === 'dj');
  const secNow = () => (HS.crateSection === 'vj' ? 'vj' : HS.crateSection === 'deck' ? 'deck' : HS.crateSection === 'photo' ? 'photo' : (djMode() || !there('lib')) && there('dj') ? 'dj' : 'lib');
  let lastSec = null, lastFull = false;
  const shell = HS.musicShell = { vj: null, has: there, secNow, apply, setSection, first };

  function apply() {
    fix();
    const onCrate = HS.view === 'crate', vj = HS.crateSection === 'vj', V = shell.vj;
    if (V && (!onCrate || !vj)) V.full = false;
    const full = !!(V && vj && V.full);
    const dk = HS.crateSection === 'deck';
    crate.classList.toggle('vj-sec', vj);
    crate.classList.toggle('deck-sec', dk);
    crate.classList.toggle('photo-sec', HS.crateSection === 'photo'); // PHOTO FX (modules/vj/vj-photo.js)
    crate.classList.toggle('vj-full', full);
    view.classList.toggle('vj-full', full);
    const sec = secNow();
    view.dataset.section = sec;
    $('#cr-secseg').querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b.dataset.sec === sec); b.setAttribute('aria-selected', b.dataset.sec === sec); });
    // the help strip only shows on the first visits to LIBRARY / DJ / DECK / PHOTO; in the VJ it lives behind the ? button
    const coach = $('#cr-coach');
    if (coach) {
      if (onCrate && vj) coach.classList.add('hidden');
      else if (onCrate && !ls('hs-crate-coach') && !full) coach.classList.remove('hidden');
    }
    if (lastSec !== sec || lastFull !== full) { // a quick fade so the sections feel like different rooms
      view.classList.remove('sec-fade'); void view.offsetWidth; view.classList.add('sec-fade');
      lastSec = sec; lastFull = full;
    }
    document.body.classList.toggle('vj-mode', onCrate && vj);
    ls('crateSection', vj ? 'vj' : dk ? 'deck' : HS.crateSection === 'photo' ? 'photo' : 'lib');
    if (V && V.apply) { try { V.apply({ onCrate, vj, full, sec }); } catch (e) { console.error('VJ stage:', e); } }
    window.dispatchEvent(new Event('hs-crate-section'));
  }
  function setSection(s) {
    if (!there(s)) s = first();
    const was = secNow();
    if (s === 'dj' || s === 'lib') {
      HS.crateSection = 'lib';
      const m = s === 'dj' ? 'dj' : 'player';
      if (window.CRATE && window.CRATE.C.mode !== m) window.CRATE.setMode(m); // fires hs-crate-mode, which repaints the tiles
    } else {
      HS.crateSection = s; // 'deck' | 'photo' | 'vj'
      if (s !== 'vj' && window.CRATE && window.CRATE.C.mode !== 'player') window.CRATE.setMode('player'); // the music bar stays under the DECK / PHOTO
    }
    if (was === secNow() && s !== 'lib') return;
    apply();
    if (s !== 'vj') setTimeout(() => window.CRATE?.renderRows?.(true), 0);
  }
  window.addEventListener('hs-crate-mode', () => apply());
  HS.setCrateSection = setSection;
  // DECK has no tab of its own any more: showView('deck') (tabs, FIND, the rabbit, saved last-view) lands on MUSIC > DECK;
  // showView('vj') without the VJ module lands on MUSIC's first section instead of an empty stage
  const realShowView = window.showView;
  if (typeof realShowView === 'function') {
    window.showView = function (name) {
      if (name === 'deck') { HS.crateSection = 'deck'; name = 'crate'; }
      else if (name === 'vj' && !there('vj')) { HS.crateSection = null; fix(); name = 'crate'; }
      return realShowView.call(this, name);
    };
  }
  HS.onView(apply);
  $('#cr-secseg').addEventListener('click', (e) => { const b = e.target.closest('button[data-sec]'); if (b && !b.hidden) setSection(b.dataset.sec); });
  $('#cr-coach-x')?.addEventListener('click', () => { ls('hs-crate-coach', '1'); $('#cr-coach').classList.add('hidden'); });
  window.addEventListener('keydown', (e) => {
    if (HS.view === 'crate' && e.altKey && !e.ctrlKey && !e.metaKey && ['1', '2', '3', '4', '5'].includes(e.key)) {
      e.preventDefault();
      const s = ORDER[+e.key - 1];
      if (there(s)) setSection(s); // a missing section's key does nothing
    }
  });
  apply();
})();
