# MUSIC PLAYER module (player)

**For:** anyone with a music library. **Needs:** the music-lib base module (`window.MusicLib`).

## What is in it (moved 2026-11-23)
- `player.js` (was `renderer/crate.js`): the MUSIC tab's LIBRARY screen and player: browse, search, smart playlists,
  queue, crossfade transitions, INFO / MIX NEXT / DOUBLES / UP NEXT, the tagger readout, the covers editor, and its
  Settings > CRATE cards: **SOUNDCLOUD METADATA, COVERS INTO FILES, MY BOOTLEGS & EDITS, TRANSITIONS** (drawn into the
  same grid as music-lib's DISPLAY card, after the library has loaded once).
- Loaded through module.json `"base"` (with `"needs": ["music-lib"]`), so `renderer/modbase.js` writes it in right after
  music-lib's base scripts and before Core's `crate-vj.js` / the DJ page, which read `window.CRATE` at load time.
- `window.CRATE` = the player's API (C, E, names, ..., setMode, toggleAddMenu, playIds, queueIds, playing, ensureLib) plus:
  - `CRATE.addMenuItem({ id, title, hint, run })`: an extra entry in the ＋ ADD MUSIC menu (above RESCAN). Used by the
    private GET A TRACK add-on (`personal/grab`); with no add-on the menu is ADD A FOLDER + RESCAN only.
  - `CRATE.reload(refresh)`: re-read the library now if MUSIC is on screen, else the next time it opens.
- It fills in `MusicLib.setTransport(...)`, so the CLAUDE tools and other modules can play / queue without knowing it.

## Without the DJ module
`hasDJ()` = `!!window.CrateDJ` (crate-dj.js loads after the player), checked when used and once the page has loaded:
no DJ = the DJ PERFORMANCE button (`#cr-djcta`) and the PLAYER | DJ switch's DJ half are hidden, `setMode('dj')` stays in
the player, and a saved `crateMode = dj` is ignored. The A/B/C/D load buttons on rows and DECK A/B in INFO only ever
show in DJ mode, so they are gone too. (The DJ tile on MUSIC's switcher, `#cr-djtile`, belongs to crate-vj.js.)

## Without this module
- Core keeps the MUSIC tab markup (`#view-crate`) and `renderer/crate.css`; nothing draws the LIBRARY.
- CLAUDE music tools: `claude-tools-media.js` says "The MUSIC player is not available."; music_search / library read
  MusicLib directly when only music-lib is there.
- Side-dock crate card: shows nothing playing (`crateNow` is only fed by the player). Phone MUSIC: `libLite` in the
  background keeps working (the library background stays in Core).
- Settings > CRATE: only music-lib's DISPLAY card (or the CRATE button is hidden with no music modules).

## SUBASHTON bootleg covers: **undecided**
"MY BOOTLEG / EDIT" (the drawn SUBASHTON cover, `MINE_RX = /subashton/i`, the MY BOOTLEGS & EDITS card) still lives in
`player.js` and `src/covers.js` / `src/artembed.js`. Undecided (Ashton): either a public player feature with the
artist name as a setting, or moved to a personal add-on. Listed in `modules/_personal/PERSONAL.md` too.

## GET A TRACK: not here
GET A TRACK (paste a SoundCloud link, klickaud, rekordbox hand-over) is **never in a public module** (decided
2026-11-23). It is the private add-on `personal/grab` (`grab.js` was `src/grab.js`; `main.js` registers the `grab*`
calls; `page.js` makes the modal and adds the menu entry; `addon.json` `"embed": "none"` = no menu button).

## Not moved yet
- Background parts: `src/tagger.js`, `covers.js`, `artembed.js`, `soundcloud.js` and the `lib*` / `sc*` / `cv*` calls in
  `src/main.js` (they share `lib` / `crateCfg` / the `hsmedia://` protocol with music-lib's background side; see
  modules/music-lib/MODULE.md "Not moved yet").
- Player-only CSS still in `renderer/crate.css` (shared with the DJ / VJ sections).
- Claude tools music_search / music_library still live in Core's claude-tools files.
