// THUMB GESTURES on the phone (2026-11-26):
//   swipe left / right in the middle of a page  → the next / previous main tab (the five on the bar)
//   pull down at the top of a page              → sync that page with the laptop now (hs-refresh, each file does its own)
//   swipe up on the bottom bar                  → the MORE drawer
// Touch events, because iPhone Safari decides between "our gesture" and "scrolling" on the first moves: the page waits
// a few px to see which way the finger goes and only then claims it. Left alone: vertical scrolling, the iPhone's own
// back swipe from the screen edge, text boxes, sliders, sideways-scrolling rows, the VJ, any open sheet, the setup guide
// and NOW PLAYING. The music mini bar and NOW PLAYING live outside <main> and keep their own drags (phone.js).
(() => {
  const UI = window.PhoneUI;
  if (!UI || !UI.show) return;
  const $ = (s, r = document) => r.querySelector(s);
  const main = $('main'), bar = $('#tabs'), ptr = $('#ptr');
  if (!main || !bar || !ptr) return;
  const EDGE = 24;   // px from the screen's side edges that belong to the iPhone (back / forward swipe)
  const LOCK = 8;    // px before the direction is decided
  const PULL = 70;   // px of (damped) pull that syncs on release
  const SHEETS = ['#note-sheet', '#td-sheet', '#rd-sheet', '#save-sheet', '#fx-sheet', '#fx-auto', '#pw-sheet', '#more-drawer', '#wiz'];
  const sheetOpen = () => SHEETS.some((s) => { const el = $(s); return el && !el.classList.contains('hidden'); })
    || $('#np')?.getAttribute('aria-hidden') === 'false';
  const NO_TOUCH = 'input, textarea, select, [contenteditable], canvas, .vj, video, audio, .no-swipe';
  // something between the finger and <main> that scrolls sideways (chip rows, wide tables) keeps its own swipe
  function sideScroller(el) {
    for (; el && el !== main; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 2) { const o = getComputedStyle(el).overflowX; if (o === 'auto' || o === 'scroll') return true; }
    }
    return false;
  }
  const onPages = () => [...document.querySelectorAll('.page.on')];
  const setShift = (dx) => onPages().forEach((p) => { p.style.transform = dx ? `translate3d(${dx}px, 0, 0)` : ''; p.style.opacity = dx ? String(Math.max(0.35, 1 - Math.abs(dx) / 420)) : ''; });
  // a handled gesture never also counts as a tap on whatever was under the finger
  let quietUntil = 0;
  document.addEventListener('click', (e) => { if (performance.now() < quietUntil) { e.preventDefault(); e.stopPropagation(); } }, true);
  const quiet = () => { quietUntil = performance.now() + 450; };
  // iPhone haptics: the iOS 18 switch-checkbox tap (phone.html), where there is one
  const tick = () => { const q = quietUntil; quietUntil = 0; try { if (navigator.vibrate) navigator.vibrate(8); else $('#haptic-l')?.click(); } catch {} quietUntil = q; };
  addEventListener('hs-tab', () => document.querySelectorAll('.page:not(.on)').forEach((p) => p.classList.remove('in-l', 'in-r')));

  // ---------------- swipe between tabs + pull to refresh (on the page) ----------------
  let g = null;
  main.addEventListener('touchstart', (e) => {
    g = null;
    if (e.touches.length !== 1 || sheetOpen()) return;
    const t = e.touches[0], tgt = e.target;
    const typing = !!tgt.closest(NO_TOUCH);
    const mainTabs = UI.main(), i = mainTabs.indexOf(UI.tab());
    g = {
      x: t.clientX, y: t.clientY, t: performance.now(), mode: null, dx: 0, dy: 0, pull: 0, i, mainTabs,
      swipeOk: i >= 0 && !typing && t.clientX > EDGE && t.clientX < innerWidth - EDGE && !sideScroller(tgt),
      pullOk: !typing && main.scrollTop <= 0,
    };
  }, { passive: true });
  main.addEventListener('touchmove', (e) => {
    if (!g || g.mode === 'none') return;
    if (e.touches.length !== 1) { finish(true); return; }
    const t = e.touches[0];
    g.dx = t.clientX - g.x; g.dy = t.clientY - g.y;
    if (!g.mode) {
      if (Math.abs(g.dx) < LOCK && Math.abs(g.dy) < LOCK) return;
      if (g.swipeOk && Math.abs(g.dx) > Math.abs(g.dy) * 1.2) g.mode = 'x';
      else if (g.pullOk && g.dy > 0 && g.dy > Math.abs(g.dx) && main.scrollTop <= 0) g.mode = 'pull';
      else { g.mode = 'none'; return; }
    }
    if (e.cancelable) e.preventDefault();
    if (g.mode === 'x') {
      // past the first or last tab the page only gives a little (rubber band)
      const edge = (g.dx > 0 && g.i === 0) || (g.dx < 0 && g.i === g.mainTabs.length - 1);
      setShift(edge ? g.dx * 0.12 : g.dx * 0.4);
    } else {
      g.pull = Math.min(120, g.dy * 0.5);
      const ready = g.pull >= PULL;
      if (ready && !g.ready) tick();
      g.ready = ready;
      ptr.className = `ptr show${ready ? ' ready' : ''}`;
      ptr.style.setProperty('--pull', String(g.pull));
      ptr.style.setProperty('--fill', String(Math.min(1, g.pull / PULL)));
      ptr.lastChild.textContent = ready ? '↻ LET GO TO SYNC' : '↓ PULL TO SYNC';
    }
  }, { passive: false });
  function finish(cancel) {
    const d = g; g = null;
    if (!d || !d.mode || d.mode === 'none') return;
    quiet();
    if (d.mode === 'x') {
      const dt = Math.max(1, performance.now() - d.t), fast = Math.abs(d.dx) > 35 && Math.abs(d.dx) / dt > 0.45;
      const next = d.i + (d.dx < 0 ? 1 : -1);
      onPages().forEach((p) => { p.style.transition = 'transform 0.18s, opacity 0.18s'; });
      setShift(0);
      setTimeout(() => onPages().forEach((p) => { p.style.transition = ''; }), 200);
      if (cancel || !(Math.abs(d.dx) > 70 || fast) || next < 0 || next >= d.mainTabs.length) return;
      tick();
      onPages().forEach((p) => { p.style.transition = ''; });
      UI.show(d.mainTabs[next]);
      onPages().forEach((p) => p.classList.add(d.dx < 0 ? 'in-l' : 'in-r'));
      return;
    }
    if (!cancel && d.pull >= PULL) refresh();
    else { ptr.className = 'ptr gone'; }
  }
  main.addEventListener('touchend', () => finish(false));
  main.addEventListener('touchcancel', () => finish(true));

  // every page's own "bring it up to date" (phone.js, phone-mobile.js, phone-files.js listen for hs-refresh)
  let refreshing = false;
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    ptr.className = 'ptr busy'; ptr.lastChild.textContent = 'SYNCING…';
    const detail = { tab: UI.tab(), wait: [] };
    dispatchEvent(new CustomEvent('hs-refresh', { detail }));
    await Promise.race([Promise.allSettled(detail.wait), new Promise((r) => setTimeout(r, 10000))]);
    ptr.className = 'ptr busy done';
    ptr.lastChild.textContent = UI.up() ? '✓ UP TO DATE' : 'LAPTOP NOT FOUND · PHONE COPY';
    setTimeout(() => { ptr.className = 'ptr gone'; refreshing = false; }, UI.up() ? 700 : 1600);
  }

  // ---------------- swipe up on the bar → MORE ----------------
  let b = null;
  bar.addEventListener('touchstart', (e) => { b = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, up: false } : null; }, { passive: true });
  bar.addEventListener('touchmove', (e) => {
    if (!b) return;
    const dx = e.touches[0].clientX - b.x, dy = e.touches[0].clientY - b.y;
    if (!b.up && dy < -LOCK && Math.abs(dy) > Math.abs(dx)) b.up = true;
    if (b.up) { if (e.cancelable) e.preventDefault(); b.dy = dy; }
  }, { passive: false });
  bar.addEventListener('touchend', () => {
    const d = b; b = null;
    if (!d || !d.up) return;
    quiet();
    if (d.dy < -36) { tick(); UI.moreDrawer(true); }
  });
  bar.addEventListener('touchcancel', () => { b = null; });
})();
