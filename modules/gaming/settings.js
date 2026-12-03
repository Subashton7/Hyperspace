// GAMING module: its pieces outside the GAMING page, through the Core slots (window.hsModules, renderer/addons.js):
//   - SETTINGS > GENERAL: the dim little CASINO tile (moved here from renderer/settings.js)
//   - the hidden ways in: typing "casino" anywhere outside a text box, or five quick clicks on the Settings button
//   - FIND (Ctrl+K) entries for GAMING and the casino games
(() => {
  if (!window.hsModules || hs.remote) return;
  const go = () => window.showView('games');
  hsModules.settingsCard({
    id: 'casino', page: 'general', glyph: '\u{1F3B0}', title: 'CASINO', hint: 'now inside GAMING',
    render(body, el) {
      el.id = 'set-casino'; el.style.opacity = '.45';
      body.innerHTML = '<p class="dim tiny">Blackjack, poker and spades with play chips. No real money, nothing online.</p><button class="act" id="casino-go">OPEN CASINO (IN GAMING)</button>';
      body.querySelector('#casino-go').addEventListener('click', go);
    },
  });
  // typing the word "casino" anywhere outside a text box opens it too
  let buf = '';
  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
    buf = (buf + e.key.toLowerCase()).slice(-6);
    if (buf === 'casino') { buf = ''; go(); }
  });
  // five quick clicks on the Settings button in the sidebar also work
  let clicks = [];
  document.querySelector('.nav[data-view="settings"]')?.addEventListener('click', () => {
    const n = Date.now(); clicks = clicks.filter((x) => n - x < 3000); clicks.push(n);
    if (clicks.length >= 5) { clicks = []; go(); }
  });
  hsModules.find([
    ['GAMING', 'your games, game mode, playtime, overlay, controller tester', 'gaming games steam epic library playtime game mode overlay fps crosshair controller', () => window.showView('gamehub')],
    ['CASINO', 'GAMING > CASINO: blackjack, spades, poker', 'games play cards casino chips', () => window.GAMES?.enter()],
    ['Blackjack', 'CASINO', '21 blackjack cards casino', () => { setTimeout(() => window.GAMES?.open('blackjack'), 80); }],
    ['Spades', 'CASINO: you + a partner vs two bots', 'spades cards partner trick', () => { setTimeout(() => window.GAMES?.open('spades'), 80); }],
    ['Poker', 'CASINO: Hold\'em, 5-card draw, video poker', 'poker holdem texas draw video jacks cards', () => { setTimeout(() => window.GAMES?.open('poker'), 80); }],
  ]);
})();
