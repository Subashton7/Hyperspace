// WHAT'S NEW: a short global note after an update (localStorage 'hs-last-version'), plus a slide show per tab
// (seen version in 'hs-wn-<view>'). The chip in the title bar reopens the current tab's slides. Content: TABS below.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (hs.remote) return;
  const VER = '0.16.0';
  // One entry per view. Each slide: t = title, b = up to 3 bullets. ver (optional) = this tab's own slide version,
  // so new slides for one tab do not re-show every other tab's old ones.
  const tv = (v) => (TABS[v] && TABS[v].ver) || VER;
  const TABS = {
    nexus: { name: 'OPERATIONS', slides: [
      { t: 'THE GRAPH LIVES', b: ['The graph backdrop now reacts to each line you watch.', 'SENSES and FILE ROUTER are sections below, not separate tabs.'] },
      { t: 'SMALL THINGS', b: ['Double-click the HYPERSPACE title to skip the intro.', 'New side dock module: memory vacuum, to free up RAM in one click.'] },
    ] },
    afterburner: { name: 'HARDWARE', slides: [
      { t: 'FANS IS NOW HARDWARE', b: ['The FANS tab is now called HARDWARE: fans, temps, power, USB ports and devices in one place.', 'Hardware settings are here and still listed in SETTINGS > HARDWARE.'] },
      { t: 'WHO IS IN CONTROL', b: ['A line on top of COOLING says what drives the fans right now: you, a HYPERSPACE curve, the safety net, the background regulator or the laptop itself.', 'Both fans (CPU and GPU) show their own speed. LINK BOTH FANS moves them together.'] },
    ] },
    crate: { name: 'MUSIC', slides: [
      { t: 'DJ PERFORMANCE', b: ['A new DJ PERFORMANCE tile: easy to find on the MUSIC tab.', 'ADD DECK to run up to 4 decks.'] },
      { t: 'KEYBOARD CONTROL', b: ['Click the box to arm it. Keys 1-4 pick a deck, arrows skip.', '+ / - change the BPM, / and * change the step.', 'Caps Lock is a shift layer. Keys 5-9 are hot cues.'] },
      { t: 'ADD MUSIC + AUTO MIX', b: ['The ADD MUSIC menu replaces the old GET button.', 'Auto transitions are now beatmatched. Look for the SYNCED badge.'] },
      { t: 'DECK AND VJ', b: ['DECK is now a section inside MUSIC.', 'VJ got a record loop, build/drop moments and new loop themes.'] },
    ] },
    gamehub: { name: 'GAMING', slides: [
      { t: 'THE CASINO DOOR', b: ['CASINO is now a button inside GAMING.', 'Click it and a door opens with a little entrance animation.'] },
    ] },
    notes: { name: 'NOTES', slides: [
      { t: 'THE VAULT + JOURNAL', b: ['THE VAULT holds your journal and unlocks faster.', 'New BULLET JOURNAL page style.'] },
      { t: 'MOVE THINGS AROUND', b: ['Drag notes to move them between folders.', 'The divider between list and editor is draggable.'] },
      { t: 'WRITE BETTER', b: ['Spell check is on while you type.', 'Split view shows two notes side by side, with note tabs and Ctrl+Tab to switch.'] },
    ] },
    todo: { name: 'LISTS', slides: [
      { t: 'TIDIER LISTS', b: ['COLLAPSE ALL / EXPAND ALL for long lists.', 'Every item can carry its own notes.'] },
    ] },
    claude: { name: 'CLAUDE', slides: [
      { t: 'A NEW TAB', b: ['Chat with Claude Code from inside HYPERSPACE.', 'Keep projects, goals and notes next to the chat.'] },
      { t: 'MODES AND EXPERTS', b: ['Pick a mode to change how Claude works with you.', 'EXPERTS is now a section here.', 'Recent chats are mirrored here: open ACTIVITY and press CONTINUE HERE.'] },
    ] },
    vault: { name: 'VAULT', ver: '0.28.1', slides: [
      { t: 'WRITE IN THE VAULT', b: ['+ NOTE makes a note and saves as you type. Rename it, move it to a folder or delete it (deleted notes go to the vault\'s trash).', 'Notes made by the sync open their original note, so your edit sticks.'] },
      { t: 'NOTES FOR CLAUDE', b: ['Each project page has a NOTES FOR CLAUDE list.', 'UPDATE sends the new ones to Claude; finished ones come back marked DONE with a short reply.'] },
      { t: 'IT LEARNS', b: ['The tab notices which notes, projects and sections you use most and puts them first.', 'Opens faster too: the note list now loads in the background.'] },
    ] },
    settings: { name: 'SETTINGS', slides: [
      { t: 'CLICK EFFECTS', b: ['A size slider for click effects: 10% to 120%.', 'New geometry-only click effects.'] },
      { t: 'RABBIT TIPS', b: ['A short tips tutorial from the rabbit. Replay it any time from ABOUT.'] },
    ] },
  };
  const GLOBAL = ["DEEP SCAN: new neon HEAT FLOW and GRAPHICS ENGINE ROOM that follow the real temperatures, fan speeds and graphics load. RAM sticks drawn like your real modules, GPU list words no longer cut off, the verdict glows for 2 seconds when it changes.",
    "ROUTING MAP: the new button by DEEP SCAN opens a box showing what work goes to the CPU, the built-in graphics or the graphics card, what moved, and why.",
    "NOTES: the shelf. With no notebook open you see only notebook cards; open one to see just its pages, with a link back. Recent notebooks glow, drag cards to reorder, right-click for a cover colour.",
    "LISTS: add a category right on the page; TIDY UP marks categories you did not make so you can clear them out (nothing goes without your OK).",
    "SEARCH: Ctrl+Space and FIND now find every page and section (DEEP SCAN, BUDGET, phone, settings), even with typos or half words.",
    "LOOK: one-click CLAUDE CODE look on the PIXEL chip, and a bigger, sharper SUBASHTON logo in the corner."];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

  function show(ver) { // global note, short
    if (document.querySelector('.wn-modal')) return;
    const m = document.createElement('div');
    m.className = 'wn-modal';
    m.innerHTML = `<div class="wn-box"><h2>WHAT'S NEW</h2><div class="wn-v">HYPERSPACE ${esc(ver || VER)}</div><ul>${GLOBAL.map((i) => `<li>${esc(i)}</li>`).join('')}</ul><button class="act" id="wn-ok">GOT IT</button></div>`;
    document.body.appendChild(m);
    const close = () => m.remove();
    m.querySelector('#wn-ok').addEventListener('click', close);
    m.addEventListener('mousedown', (ev) => { if (ev.target === m) close(); });
  }

  function showTab(view) {
    const tab = TABS[view];
    if (!tab || document.querySelector('.wn-modal')) return;
    ls.set('hs-wn-' + view, tv(view));
    let i = 0;
    const n = tab.slides.length;
    const m = document.createElement('div');
    m.className = 'wn-modal';
    m.innerHTML = `<div class="wn-box wn-slides"><h2>WHAT'S NEW</h2><div class="wn-v">${esc(tab.name)} · ${tv(view)}</div><div class="wn-slide"></div><div class="wn-dots"></div><div class="wn-nav"><button class="act" data-a="skip">SKIP</button><span class="wn-sp"></span><button class="act" data-a="back">BACK</button><button class="act" data-a="next"></button></div></div>`;
    document.body.appendChild(m);
    const q = (s) => m.querySelector(s);
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); next(); }
      else if (e.key === 'ArrowLeft' && i) { e.preventDefault(); e.stopPropagation(); i--; render(); }
    };
    function close() { m.remove(); document.removeEventListener('keydown', key, true); }
    function render() {
      const s = tab.slides[i];
      q('.wn-slide').innerHTML = `<h3>${esc(s.t)}</h3><ul>${s.b.slice(0, 3).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
      q('.wn-dots').innerHTML = tab.slides.map((_, k) => `<i class="${k === i ? 'on' : ''}" data-k="${k}"></i>`).join('');
      q('.wn-dots').style.display = n > 1 ? '' : 'none';
      q('[data-a=back]').style.visibility = i ? 'visible' : 'hidden';
      q('[data-a=next]').textContent = i === n - 1 ? 'DONE' : 'NEXT';
      q('[data-a=skip]').style.visibility = i === n - 1 ? 'hidden' : 'visible';
    }
    function next() { if (i >= n - 1) close(); else { i++; render(); } }
    document.addEventListener('keydown', key, true);
    m.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a, k = e.target.dataset?.k;
      if (a === 'next') next(); else if (a === 'back' && i) { i--; render(); } else if (a === 'skip') close();
      else if (k != null) { i = +k; render(); }
    });
    m.addEventListener('mousedown', (ev) => { if (ev.target === m) close(); });
    render();
  }

  window.HS_WHATSNEW = show;
  window.HS_WHATSNEW_TAB = showTab;

  // title-bar chip: reopens this tab's slides
  let chip = null;
  function updateChip(v) {
    if (HS.solo) return;
    if (!chip) {
      const anchor = document.getElementById('fx-btn');
      if (!anchor) return;
      chip = document.createElement('button');
      chip.className = 'chip wn-chip';
      chip.textContent = "WHAT'S NEW";
      chip.title = 'What changed on this tab in this version';
      chip.addEventListener('click', () => showTab(HS.view));
      anchor.parentNode.insertBefore(chip, anchor);
    }
    chip.style.display = TABS[v] ? '' : 'none';
  }

  let fresh = false; // brand-new install: the welcome flow handles it, so nothing pops up
  let ready = false;
  HS.onView((v) => {
    updateChip(v);
    if (!ready || HS.solo || fresh || !TABS[v] || ls.get('hs-wn-' + v) === tv(v)) return;
    setTimeout(() => { if (HS.view === v && !document.querySelector('.wn-modal, .welcome, #welcome')) showTab(v); }, 700);
  });

  (async () => {
    let ver = ''; try { ver = (await call('appInfo')).version; } catch {}
    if (!ver) return;
    const last = ls.get('hs-last-version');
    ls.set('hs-last-version', ver);
    fresh = !last;
    if (fresh) Object.keys(TABS).forEach((k) => ls.set('hs-wn-' + k, tv(k)));
    ready = true;
    updateChip(HS.view);
    if (last && last !== ver && !HS.solo) setTimeout(() => show(ver), 6000);
  })();
})();
