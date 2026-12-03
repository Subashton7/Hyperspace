# MUSIC LIBRARY (music-lib) base module

**For:** everyone who adds MUSIC PLAYER or DJ. It has no tab of its own: it is the shared library the music modules
stand on. VJ does not need it (VJ hears the laptop's sound through HyperCore's audio capture) and only uses it when
it is there (the mini player in VJ FULL, the M , . keys).

## What is in it (built 2026-11-23)
- `engine.js`: the A-D deck engine (`window.CrateEngine`, was `renderer/crate-engine.js`).
- `music-lib.js`: the headless store, `window.MusicLib` (full list of calls in the file header):
  - data: `S` (the store), `ensure()`, `load(refresh)`, `byId(id)`, `state()`, `lib()`, `tracks()`
  - helpers: `names`, `keyLabel`, `camelot`, `keyDist`, `keyHue`, `art`, `artUrl`, `trackUrl`, `media`, `fmtLen`, `plays`
  - queries: `baseList(view, nowTrack)`, `matches(t, words)`, `smartLists()`/`saveSmart()`/`smartRun()`, `doubles(t)`,
    `features()`, `wave(t, cols)`
  - actions: `discover()`, `scanMine()`, `addFolders()`, `addFiles()`, `dropPaths(paths)`, `played(id)`
    (each reloads the store and fires `lib-changed`; pass `{ reload: false }` when the caller reloads itself)
  - `engine` (= CrateEngine), `transport` (null until the MUSIC PLAYER calls `setTransport({ toggle, next, prev,
    playIds, queueIds, playing, now, mode, setMode })`)
  - events: `on(ev, fn)` (returns an unsubscribe), `emit(ev, data)`: `lib-changed` `{ auto?, why? }`, `lib-scan`,
    `features`, `now-playing` (track), `mode` ('player' | 'dj'), `load-on-deck` `{ deck, track }`.
    `lib-changed`, `mode` and `now-playing` also fire the old window events `hs-crate-lib`, `hs-crate-mode`,
    `hs-crate-play`, so older listeners keep working.
- `settings.js`: its card on Settings > CRATE, **DISPLAY** (Camelot / musical keys, clean up titles). Changes go
  through `MusicLib.setPrefs()`, which saves them and fires `prefs`; the player's toolbar buttons use the same call.
- It re-reads the library by itself when new songs arrive (`crate-changed`) or HyperCore comes online, but only after
  something has used it once (nothing is read at startup).

`module.json` `"base"` is a new loader field: base scripts are written into the page by `renderer/modbase.js`, early,
before Core's music pages (`crate.js`, `crate-vj.js`, `crate-dj.js`), because those build on them at load time.

## Who owns what (the shared `C` object in modules/player/player.js)
`window.CRATE.C` is still the object the player, the DJ page and the VJ mini player share. The rule:

| Field | Owner | Others may |
|---|---|---|
| `C.lib`, `C.byId`, `C.state` | **music-lib** (`MusicLib.S`; `C.*` are accessors onto it) | read only. Change them through MusicLib actions (`load`, `played`, ...) |
| `C.feats` | **music-lib** | read; ask for a fresh copy with `MusicLib.features()` (the DJ page does after SET DROP) |
| `C.keyFmt`, `C.clean` | **music-lib** (display prefs; the player's settings write them and save them in localStorage `crate`) | read |
| `C.cur`, `C.deck`, `C.queue`, `C.qi`, `C.mode` | **MUSIC PLAYER** (crate.js) | the DJ page sets `C.cur` only for the deck that is `C.deck` when it loads one, and changes `C.mode` only through `CRATE.setMode` |
| `C.mix` | **MUSIC PLAYER** (auto-mix transitions) | the DJ page may clear it (`C.mix = null`) when it takes a deck over by hand, nothing else |
| `C.list`, `C.view`, `C.sel`, `C.side`, `C.xf`, `C.vol`, `C.scan`, `C.found`, ... | **MUSIC PLAYER** (its screen) | read |

The decks themselves (`CrateEngine.decks`, A-D) are shared hardware: whoever is on screen drives them (player mode:
A/B in turn; DJ mode: by hand).

## Who uses it
- `modules/player/player.js` (MUSIC PLAYER screen): reads everything through MusicLib; with no MusicLib it stops and the
  library line says the module is not installed.
- `modules/dj/dj.js` (DJ): needs both MusicLib and CRATE; `load-on-deck` when a track goes on a deck.
- `renderer/music-shell.js + modules/vj/vj-stage.js` (VJ): without a library it hides the LIBRARY and DJ tiles and the music bar, and MUSIC
  opens on VJ.
- CLAUDE tab (`renderer/claude-tools.js`, `claude.js`): music_search / music_library / track cards read MusicLib;
  play/queue still go through the player (`CRATE` / `MusicLib.transport`).
- Unchanged, already safe without it: phone MUSIC (`libLite` in the background process), the side dock's crate card
  (`crateNow`, fed by the player), rabbit.js (only wording).

## Not moved yet (next steps)
1. **Background side** (`src/main.js` into `modules/music-lib/main.js`): the analysis queue + Music folder watcher,
   `lib` / `crateCfg`, `scanFolders` / `discoverMusic` / `loadLibrary`, the `lib*` + `crateState` api calls and the
   `hsmedia://track|art` part of the protocol. Blocked on: covers.js, soundcloud, the tagger, GET A TRACK, the phone
   (`libLite`, `crateNow`) and the VJ pictures (`hsmedia://vjimg`) share `lib` / `crateCfg` / the protocol, so they
   need a small shared interface first; and the api prefix rule (one prefix per module: `lib*` plus `crateState`).
2. HyperCore parts (`Library.cs`, `Analyze.cs`, `RbProbe.cs`): need per-module HyperCore commands (not built).
3. Split `crate.js` into the MUSIC PLAYER module (player, tagger, covers, settings) and move `crate-dj.js` into DJ;
   `crate-vj.js`'s LIBRARY | DJ | VJ | DECK | PHOTO switcher stays in Core or here.
4. ~~Settings > CRATE split~~ (done 2026-11-23): DISPLAY is music-lib's card; SOUNDCLOUD METADATA, COVERS INTO FILES,
   MY BOOTLEGS & EDITS (personal: SUBASHTON covers) and TRANSITIONS stay the player's (crate.js adds them to the same
   grid, no longer replacing the page). There are no DJ or VJ cards on that page today. With no music modules the
   CRATE button is hidden (renderer/settings.js hideEmpty).
5. `"needsLib"` version range in player/dj module.json once they ship apart.
