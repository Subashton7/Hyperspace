# VJ module

**For:** VJs and live visual artists. **Status:** renderer side + VJ PLAYER moved (2026-11-23).

## What is in it
| File | What it is | Was |
|---|---|---|
| `vj.js` | the visualizer: themes, looks, show presets, pads, pictures, output / Spout / wallpaper controls | `renderer/vj.js` |
| `vj-stage.js` | the VJ's part of MUSIC > VJ: VJ FULL + the mini player, the stage's top bar, ? help, VJ keys (Esc, M , .), the VJ PLAYER launch panel (`#view-vjplayer` at the top of VJ CONTROL) and `showView('vjplayer')` | VJ half of `renderer/crate-vj.js` |
| `vj-photo.js/.css` | PHOTO FX (MUSIC > PHOTO FX) + most VJ control styles; its FIND entry goes through `hsModules.find` | `renderer/vj-photo.*` |
| `vjplayer/` | VJ PLAYER: clip grid, layers, output window, in its own window + session (`main.js` register, `page.js/css` launch panel, `preload.js`, `app/`, `bg/`, `sync.js`) | `personal/vjplayer/` |
| `main.js` | background side: registers the VJ PLAYER (`vjplayerOpen`, `vjplayerStatus`, `vjplayerInstallFfmpeg`, all under apiPrefix `vj`) | new |

**ffmpeg (2026-11-24):** the VJ PLAYER no longer looks for ffmpeg itself. `main.js` hands `bg/convert.js` Core's one helper
(`ctx.shared.ffmpeg`, `src/ffmpeg.js`) through `useShared()`; `findTool`, `ffmpegStatus`, `installFfmpeg` (GET FFMPEG) and
`bg/npmain.js` / `bg/dxvlive.js` all go through it, so VIDEO BENCH, the video pipeline and the VJ PLAYER share one copy and
one install. The old WinGet search in `bg/convert.js` is only the fallback when no helper is there.

**HYPERSPACE-patched files (sync.js guards them):** `vjplayer/sync.js` overwrites `bg/` from the standalone VJ Player,
which does not have the ONE-ffmpeg patch. Before copying, it checks the source for the marker below; if it is missing it
KEEPS our copy, prints a loud warning and exits 2. Fix = port the patch into the VJ Player, then sync again.
`--dry-run` checks only and writes nothing.
| File | Marker sync.js looks for | What the patch is |
|---|---|---|
| `bg/convert.js` | `function useShared(` | `useShared` / `hasShared`; shared ffmpeg in `findTool`, `ffmpegStatus`, `installFfmpeg`, `ffmpegInstalling` |
| `bg/npmain.js` | `c.hasShared` | tool lookup goes through `convert.findTool` when the shared helper is there |
(`bg/dxvlive.js` has no patch: it is copied as is.) New patched file = add it to `PATCHED` in sync.js and to this table.

`vjplayer/addon.json` is left over from the add-on days (nothing reads it now; safe to delete).

## How it plugs in
- The MUSIC section tiles are **Core** (`renderer/music-shell.js`): a tile shows only when its module is there (LIBRARY =
  `player`, DJ PERFORMANCE = `dj`, VJ + PHOTO FX = `vj`, DECK always). `vj-stage.js` hooks in through
  `HS.musicShell.vj = { full, apply(state) }` and calls `HS.musicShell.apply()` when VJ FULL changes.
- No `needs`: the VJ hears the laptop's sound through HyperCore's audio capture. It uses `window.CRATE` (the MUSIC
  PLAYER) only when it is there: the VJ FULL mini player and the M , . keys.
- Script order: the module's js loads after `renderer/addons.js` (no longer before deck.js / router.js). Nothing needs
  vj.js at load time (`HS.inVJ` is in app.js, `HS.actions.vjNext` / `vjRecall` are looked up when used).
- The VJ markup (`#cr-vjwrap`, `#vj-stage`, `#cr-mini`, `#cr-photowrap`) is still in `renderer/index.html`; without the
  module it just stays hidden.
- The VJ output window (`renderer/vj-out.html`) loads `../modules/vj/vj.js`.

## Still in Core (left)
- `renderer/vj-themes.js`: the geometry pack; the phone (`phone.html`, `phone-vj.js`, `sw.js`) and `vj-out.html` use it too,
  so it stays in Core for now.
- `src/main.js`: the `vjplayer://` scheme in `registerSchemesAsPrivileged` (must run before the app is ready, i.e. before
  modules load); the VJ output window, **Spout sender**, live wallpaper (they open `vj-out.html`, which shows black without
  this module: guard them with `modules has vj` when the main side moves), `vjDisplays`, `vjImages` / `hsmedia://vjimg`.
- Phone VJ page (`renderer/phone-vj.js`): waits for real phone module pages.
- Settings > CRATE has no VJ cards today; the VJ's own settings live in its VJ CONTROL panel.
- `renderer/addons.js` / `src/addons.js` still know the old `"embed": "crate-vj"` (no add-on uses it now).
- Dev harnesses in `src/main.js` (HS_CRATEVJ, HS_VJUI, HS_MUSICLIB, HS_SWEEP 'vj' step) still apply.

## SUBASHTON theme: **undecided**
The SUBASHTON VJ theme, palette and `@logo` / `@text` pictures (in `vj.js`, `vj-themes.js`, `phone-vj.js`) and the
VJ PLAYER's `app/assets/SUBASHTON-LIVE.html` + logo files now sit in this module, so they would ship with it. Ashton
decides: keep them as the maker's signature, rename, or move them to `personal/`.

## Not here on purpose
- 4.9 GB VJ Player clip cache: user data on Ashton's PC (`<userData>/vjplayer`, `D:\VJ Player`), never in the module.
- GET A TRACK (grab.js): in no public module.

## Checked 2026-11-23 (off-screen, HS_MUSICLIB / HS_CRATEVJ / HS_VJUI)
VJ alone: MUSIC opens on VJ (tiles VJ, DECK, PHOTO), visuals draw, VJ PLAYER panel + bar button there, VJ FULL / Esc,
0 errors. VJ + music-lib + gaming (+ stand-in player/dj): all five tiles, 0 errors. Without VJ: VJ and PHOTO tiles gone,
`showView('vj')` lands on LIBRARY, 0 errors. No music modules: MUSIC shows DECK only.

## Decided (2026-11-23, Ashton)
- Music is split three ways: VJ, DJ, MUSIC PLAYER.
- GET A TRACK (grab.js) is NOT in any public module; it stays in his own build.
