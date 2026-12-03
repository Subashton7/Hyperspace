# DJ module

**For:** DJs. **Status:** moved (2026-11-23).

## What it is
MUSIC > DJ PERFORMANCE: 2-4 decks with scrolling beat-gridded waveforms, CUE / PLAY / SYNC, key lock, hot cues,
3-band mixer with kills and filter, crossfader, AUTO DROP line-up, ⚑ SET DROP, the XDJ-style TRACK BROWSER,
KEYBOARD CONTROL (DJ mode, locked until Esc) and the ? keys + how-to-mix sheet.

## Files
- `dj.js` (was `renderer/crate-dj.js`, moved with git mv): the whole DJ page, `window.CrateDJ` = `{ load, loadFree,
  addDeck, show }` (or null when it can't run).
- `settings.js`: its FIND (Ctrl+K) entry "DJ decks" (moved out of `renderer/find.js`), opens MUSIC > DJ PERFORMANCE.
- `module.json`: `"needs": ["music-lib", "player"]`, `"base": ["dj.js"]`. A base script so it runs early, straight
  after the player's `crate.js` (the loader orders bases by `needs`: music-lib → player → dj), as it did when it was
  a Core script after crate.js. Not `"lite"`: in a LITE launch the module stays off (dj.js already did that).

## Why it needs PLAYER today
`dj.js` reads `window.CRATE` (renderer/crate.js) at load time: `C` (the shared state object), `E` (the deck engine),
`names keyLabel camelot keyHue art fmtLen trackUrl fetchWave CUE_COLORS`. It follows the music-lib field rule: it
reads `C.lib C.byId C.state C.feats C.keyFmt C.clean` (music-lib's) and `C.mode` (the player's), refreshes drops only
through `MusicLib.features()`, sets `C.cur` only for the deck that is `C.deck`, and only clears `C.mix`. It also sets
`E.followGate` on the shared engine (SYNC follows only while in DJ mode). Without `window.CRATE` / `MusicLib` it
returns null and does nothing; the player only ever calls `window.CrateDJ?.x()`.

## To need only music-lib (later)
1. Take everything but `C` from MusicLib: `engine` (= E), `names keyLabel camelot keyHue art fmtLen trackUrl`,
   `wave` (= fetchWave); move `CUE_COLORS` into music-lib.
2. Read the store directly (`MusicLib.S` / `lib()` / `byId()` / `state()`), prefs from music-lib (`keyFmt`, `clean`).
3. A mode owned by music-lib (it already fires `mode`): DJ asks for `'dj'` and listens, instead of reading `C.mode`.
   `C.cur` / `C.deck` / `C.mix` become a `MusicLib.emit('load-on-deck')` the player reacts to (it already fires).
4. The player screen's DJ routing (row A/B/C/D buttons, double-click → `CrateDJ.load/loadFree`, `setMode('dj')` →
   `CrateDJ.show()`) becomes "if DJ is installed"; the `#cr-dj` box and the DJ tile/CTA buttons move out of Core's
   index.html into this module (the box made by dj.js, the tile added through a slot).

## Left outside the module (who has it)
| Where | What | Should |
|---|---|---|
| `renderer/index.html` | `#cr-dj` box, DJ tile `#cr-djtile`, `#cr-djcta`, the PLAYER / DJ PERFORMANCE switch | move here once the player is a module (another worker hides the tile when DJ is missing) |
| `renderer/crate.css` | the DJ PERFORMANCE sections (`.dj-*`, KEYBOARD CONTROL, TRACK BROWSER, decks C/D) | could become `modules/dj/dj.css` (`"css"`); left in crate.css (player-owned file) |
| `renderer/crate.js` | `CrateDJ?.load/loadFree/show`, `C.mode === 'dj'` branches | player module; already safe without DJ |
| `renderer/crate-vj.js` | section switcher (Alt+2 = DJ, `secNow`) | VJ / Core; hide the DJ section without `window.CrateDJ` |
| `renderer/eggs.js` | listens to `hs-dj-letter`, `hs-dj-loaded` | FUN module; harmless without DJ |
| `renderer/claude-tools-media.js` | reports `mode: 'DJ'` | stays (player) |
| `renderer/whatsnew.js`, `rabbit.js` | wording only | stay |
| `src/main.js` | dev checks `HS_DJKEYS`, `HS_LIBCHECK` (its state reads `#dj-tip`, so it throws without DJ) | stay; dev only |
There are no DJ Settings cards and no DJ Claude tools or dock card today.

## Ideas
- DISCOVER (similar artists, previews, wishlist).

## Decided (2026-11-23, Ashton)
- Music is split three ways: VJ, DJ, MUSIC PLAYER. DJ needs the music-lib base module.
- GET A TRACK (grab.js) is NOT in any public module; it stays in his own build.
