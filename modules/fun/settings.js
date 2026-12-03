// FUN module: its pieces outside its own files, through the Core slots (window.hsModules, renderer/addons.js).
//   - FIND (Ctrl+K) entries for the White Rabbit (moved here from renderer/find.js). Typing "twr" or "rabbit" in FIND
//     finds these; rabbit.js itself also watches FIND for "twr".
//   (Settings > THE WHITE RABBIT and Settings > SECRETS are made by twr-settings.js / eggs-settings.js through
//   hsModules.settingsPage; the DISPLAY card "CLICK EFFECTS & ANIMATIONS" is placed by actionfx.js itself, right under
//   the top card, as before.)
(() => {
  if (!window.hsModules || (window.hs && (hs.remote || hs.liteBoot))) return;
  const set = (tab) => () => { document.querySelector('.nav[data-view="settings"]')?.click(); setTimeout(() => document.querySelector(`#set-tabs [data-st="${tab}"]`)?.click(), 50); };
  hsModules.find([
    ['WAKE THE WHITE RABBIT', 'twr: turns the mascot + assistant on (Ctrl+Space also opens the assistant)', 'twr white rabbit rabbit wake mascot burrow assistant easter egg follow', () => { try { window.twr?.wake(); } catch {} }],
    ['THE WHITE RABBIT (settings)', 'SETTINGS → THE WHITE RABBIT: on/off, how to wake him, assistant key', 'twr white rabbit rabbit settings switch hotkey ctrl space assistant', set('rabbit')],
  ]); // (no entries for SECRETS or the hacker terminal on purpose: they are eggs to stumble on)
})();
