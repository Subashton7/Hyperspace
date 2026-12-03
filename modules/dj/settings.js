// DJ module: its pieces outside the DJ page, through the Core slots (window.hsModules, renderer/addons.js):
//   - FIND (Ctrl+K): "DJ decks" (moved here from renderer/find.js), opens MUSIC > DJ PERFORMANCE
(() => {
  if (!window.hsModules || hs.remote || !window.CrateDJ) return;
  hsModules.find([
    ['DJ decks', 'MUSIC > DJ PERFORMANCE: 2-4 decks, sync, line up drops, keyboard control', 'dj decks mix crossfader sync drop performance keyboard',
      () => { window.showView('crate'); setTimeout(() => document.getElementById('cr-djtile')?.click(), 60); }],
  ]);
})();
