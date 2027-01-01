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
    geography: { name: 'GEOGRAPHY', ver: '0.63.1', slides: [
      { t: 'STATE MAP', b: ['The map now draws the lines of the US states, with their names after you answer.', 'Every answer says where your pin landed: the state or country, and a city nearby.', 'Pick your map with one tap on the first screen, or with the map button beside the plus and minus.'] },
      { t: 'NEW MAPS', b: ['Pick your map: the classic green, a satellite photograph, terrain, night lights or a clean atlas.', 'The photograph maps stay sharp as you zoom in, on the flat map and on the globe.', 'On the phone they come from the laptop. You can keep one on the phone for when the laptop is off.'] },
      { t: 'MAKE IT YOURS', b: ['The sliders button opens PERSONALISE: six colour themes, pin colour and shape, text size, how much motion.', 'Build your own game: rounds, a clock, kinds of questions, how hard, hints. Keep up to six under your own names.', 'Your choices stay when you reset your progress.'] },
      { t: 'PIN THE PLACE', b: ['A place comes up, you click where you think it is. Points go by how many miles off you are.', 'STUDY teaches the same places with memory tips. What you miss in the game comes back there.', 'TIME MAP: slide from 3400 BC to today and watch the borders change.'] },
    ] },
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
  const GLOBAL = [
    "STORAGE is new: your drives as colored boxes. Drag a big chunk onto another drive; it is copied, compared, then moved, and you can move it back.",
    "MEMORY (in the CLAUDE tab): see which Claude threads fill up memory and clear the quiet ones with one click.",
    "OPERATIONS looks like the old page again, with widgets that close gaps by themselves. EDIT BOARD opens a shelf of widgets.",
    "WATCH: answer Claude from your watch, and restart or power off the laptop from watch or phone.",
    "FANS are looked after at all times now, also when HYPERSPACE closes, crashes or updates.",
    "WATCH: your watch shows your HYPERSPACE pages, ticks to-dos live, sets the fans and works as a mouse. TEST MODE does it over the USB cable, on the WATCH page.",
    "PHONE SCREEN: see and use this laptop's screen from your phone. Tap to click, pinch to zoom, type. Off until you switch it on in PHONE LINK > PHONE SCREEN.",
    "GEOGRAPHY is new: pin places on a map, study them with memory tips, and slide through history. On the phone too.",
    "NOTES > CALENDAR: a calendar on the laptop and the phone, with reminders. Journal days show up on it.",
    "BACKUP: your calendar and to-do lists travel locked with every copy of NOTES. RESTORE CALENDAR OR TO-DOS is in BACKUP HEALTH.",
    "PHONE: HOME is the middle button and opens first. BACK UP PHOTOS is one tap.",
    "WATCH is easier to find. HACKING tools show their real logos. A plainer look in places.",
    "NOTES: the recovery key now stays on screen when you set up the vault. Lost yours? Vault settings > MAKE A NEW RECOVERY KEY.",
    "FIND: results that did nothing when clicked now work. Small fixes on the phone, VIDEO BENCH and MUSIC.",
    "AUTO-TAGGER starts off on a brand-new install. Yours stays as it was.",
    "PHONE MOUSE: your phone is a touchpad for the laptop. Off until you switch it on in PHONE LINK > PHONE MOUSE.",
    "PHONE: new pages for DEEP SCAN, OPERATIONS, MAPS, GIG DESK, MARKETS, WATCH, HARDWARE, CAMP, WHITEBOARD and GUITAR. MORE is grouped and searchable.",
    "PHONE: CHECK MY PHOTOS compares the photos you pick with the ones already on the laptop.",
    "DEEP SCAN: click into CPU, GPU, MEMORY, DRIVES, NETWORK or COOLING, open it in its own window, or add it to the side dock.",
    "VISUALS: a meter shows whether it hears your music, and it follows your sound output. Sensitivity is reset once.",
    "JACK IN is under GAMING now, and nothing covers the QR code.",
    "BUDGET: a NOTE button on every item. WHY I BELIEVE: sub-categories inside folders.",
    "CLAUDE: drag the tabs into your own order. The timeline fills in live during the day.",
    "The new SUBASHTON logo is in the header, VJ player, covers and icons.",
    "LEFT MENU: related pages share one button, with a slim bar at the top to switch between them. Right-click a menu button to give a page its own button, or to turn the groups off.",
    "JACK IN (under GAMING): guests join your visuals and play games from their own phones on the same Wi-Fi.",
    "THE FORGE (under CLAUDE): say what you want and Claude builds you a tab, using your own API key. 16 starter tabs are free.",
    "THE RED PILL: a new first-run film made from your own laptop.",
    "OPERATIONS is a board of widgets you can move, size and swap (EDIT BOARD), with MAPS inside it. DEEP SCAN shows heat and airflow, CHIP MAP shows the RAM.",
    "GIG RADAR is a DJ manager: from first message to paid.",
    "BUDGET reads your whole budget note. MARKETS > MY BUYS shows what each purchase has made.",
    "NOTES: WHY I BELIEVE keeps reasons, facts and screenshots in folders.",
    "PHONE: a fuller CLAUDE tab, a SHOP list, SEND A FILE TO THE LAPTOP, and a fix for the PHONE LINK code.",
    "CLAUDE BRIDGE: Claude threads can read your to-do list and notes. Off until you switch it on.",
    "WATCH: new tab that links HYPERSPACE to your DIY watch on the same Wi-Fi. Link it once with a 4-digit code, then see the live watch screen, send a message, buzz it, find it, wake it and set its time; the watch shows the laptop's numbers and gets media and lock buttons.",
    "GUITAR: new tab to learn guitar step by step: lessons, songs simplified for your level, tab search, a tuner, backing tracks and goals.",
    "CAMP: a new look, blueprint tools, arrivals, a load list and requests.",
    "CLAUDE: TIMELINE, the day-by-day history of your Claude work, now sits next to THREADS and TRAINING."];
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
