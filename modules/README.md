# HYPERSPACE Core: module plan (started 2026-11-23)

HYPERSPACE Core = the free base app everyone downloads. Everything else is a **module** (like DLC) you add
for what you do: VJ/DJ, office, gaming, Claude, and more over time. the maker's own build = Core + every module +
the private `personal/` add-ons.

The loader is built and **gaming** is the first module that really lives here (2026-11-23). The other folders are
still plans: their draft `module.json` lists no code, so the loader skips them. electron-builder packages `modules/**`
(minus `_*` folders, `.md` files and the plan page); the public export copies `modules/` too (minus `_personal`).

| Folder | What it is | Status |
|---|---|---|
| `_core/` | What ships in the free base app | planned |
| `_personal/` | the maker-only parts, never shipped | planned |
| `music-lib/` | Shared music library base (store + deck engine, `window.MusicLib`); PLAYER and DJ need it, VJ uses it if there | **renderer side moved** (2026-11-23), background side next (see its MODULE.md) |
| `player/` | MUSIC PLAYER: library screen, player, Settings > CRATE player cards (needs music-lib) | **screen moved** (2026-11-24); tagger / covers / SoundCloud background still in Core. SUBASHTON bootleg covers **undecided**. GET A TRACK is now the private `personal/grab` add-on (`"embed": "none"`: no menu button) |
| `dj/` | DJ PERFORMANCE decks, beat-grid waveforms (needs music-lib + player) | **moved** (2026-11-24), see its MODULE.md |
| `vj/` | VJ visualizer, PHOTO FX, VJ PLAYER (Spout out still in Core) | **renderer side + VJ PLAYER moved** (2026-11-23), see its MODULE.md |
| `claude/` | CLAUDE tab, agent tools, PROMPTER, THREADS, X-RAY | planned |
| `gaming/` | GAMING hub, game mode, overlay, controller test, CASINO | **moved (first real module)** |
| `markets/` | MARKETS: watchlist, live prices, charts, price alerts, dock card, Claude tools (a private Market Compass deck joins as a sub-tab) | **built** (public; each user's own free price key, decided 2026-11-24) |
| `fans-power/` | Fan curves, power presets, background regulator (Acer first, one sub-module per brand) | planned |
| `privacy/` | VPN dock card, Tailscale, camera hard kill, USB history | planned |
| `office/` | FILE ROUTER, OneNote import, (later) PDF/batch rename tools | planned |
| `video/` | VIDEO BENCH (ffmpeg tools), the video pipeline (routed videos -> HAP .mov, offered as `ctx.shared.videoPipe`), a generic reel cutter later. ffmpeg comes from Core's one helper (`src/ffmpeg.js`, `ctx.shared.ffmpeg`), shared with VJ PLAYER | **moved** (2026-11-24), see its MODULE.md. REEL EDITOR stays personal but joins the VIDEO BENCH button |
| `fun/` | White Rabbit, easter eggs + SECRETS, fan eggs, click/action effects, hacker terminal (free) | **moved** (2026-11-24). SUBASHTON Logo Rain egg -> private `personal/eggs-subashton` via the new `hsEggs.add` / `hsEggsQueue`; navfx.js stays Core; see its MODULE.md |
| `jackin/` | JACK IN: guests on the same Wi-Fi scan a QR code and their phones join a shared live visual and party games. Off until START | **built** (2026-12-06), see its MODULE.md |
| `forge/` | THE FORGE: say what you want in plain words and Claude writes it as a new tab in a locked box with no internet (your own API key). Sixteen free starters | **built** (2026-12-07), see its MODULE.md |
| `geography/` | GEOGRAPHY: pin-the-place game, study with memory tips and spaced reviews, time map from 3400 BC with an illustrated textbook. Also a page in the phone app. Offline | **built** (2026-12-19), see its MODULE.md |

## How a module works (built 2026-11-23)
`src/addons.js` `loadModules()` reads every `modules/<id>/module.json` next to `personal/` (the `personal/` add-ons work
exactly as before). `renderer/addons.js` makes the menu buttons + pages and loads the module's files; `window.hsModules`
is the slot API. Dev only: `HS_MODULES_DIR=<folder>` loads modules from another folder (an empty one = Core alone).

### Which folders load
Skipped quietly: names starting with `_` or `.`; no `module.json`; `"enabled": false`; **no code listed** (no `main`, `base`,
`js`, `css`, `settings`, `claudeTools`, `dock` or `phone` file), which is how the draft plans stay out; LITE launches
(unless `"lite": true`); a `"needsCore": ">=x.y.z"` newer than the app. A broken module is skipped with one console error.

### module.json
```jsonc
{
  "id": "gaming",              // = folder name (a-z 0-9 -)
  "label": "GAMING", "version": "1.0.0", "needsCore": ">=0.33.0", "status": "moved", "description": "...",
  "enabled": true,             // optional, false switches it off
  "lite": false,               // optional, true = also loads in LITE
  "needs": ["music-lib"],       // optional: modules this one builds on; skipped without them, loads after them
  "base": ["engine.js"],       // early scripts: written in by renderer/modbase.js BEFORE Core's music pages, for shared
                               // pieces other scripts need at load time (music-lib). Everything else loads later.
  "main": "main.js",           // background side: exports.register(ctx) returns { <apiPrefix>Name: fn, ... }
  "apiPrefix": "gm",           // api names must start with this (default: the id; a list is allowed: ["videobench", "pipe"]); core names can never be replaced
  "tabs": [                    // one menu button + <section id="view-<view>"> each
    { "view": "gamehub", "label": "GAMING", "title": "tooltip", "icon": "<svg inner markup, viewBox -12 -12 24 24>",
      "after": "crate" },      // put the button after this one (default: just above SETTINGS)
    { "view": "games", "label": "CASINO", "hidden": true }   // hidden = a page with no visible button (redirect target)
  ],
  "css": ["games.css"], "js": ["games.js", "gamehub.js"],   // main window, in this order
  "settings": ["settings.js"],          // main window, after js: Settings cards / pages, FIND entries
  "claudeTools": ["claude-tools.js"],   // main window, only when the CLAUDE tab is there
  "dock": [{ "id": "gaming", "title": "NAME IN SETTINGS", "js": "dock.js" }],  // side-dock cards (id starts with the module id)
  "phone": [{ "id": "gaming", "label": "GAMES", "js": "phone.js" }]           // phone pages (stub, see below)
}
```
File names are plain paths inside the module folder (no `..`). In the page they resolve as `../modules/<id>/<file>`.
Module css/js are written in straight after `renderer/addons.js`, so they run in Core's script order
(before `sidebar.js`, `find.js`, `tabs.js`), just as when they lived in `renderer/`.

### main.js: register(ctx)
`ctx` = `shared` (one object shared by all modules and add-ons: a module offers a background piece as `ctx.shared.<name>`, others check for it), `app, config, saveConfig, broadcast(ev, data), dialog, shell, win(), getWin(), dataDir, hwState(), gpuGuard(g),
snapshot` (true in HS_SNAPSHOT test runs)`, getPerf(), getProcs(), getTele(), module: { id, dir, version }`.
Electron pieces (`screen`, windows, shortcuts) the module requires itself. Events go out with `broadcast` and arrive in
pages through `hs.on(ev, fn)`; calls come in through `hs.call(name, ...args)`.

### Slots: `window.hsModules` (main window)
| Call | What it does |
|---|---|
| `hsModules.list`, `hsModules.has(id)` | installed modules (id, label, version); Core checks `has()` instead of hard-wiring a module |
| `settingsCard({ id, page, glyph, title, hint, wide, render(body, card) })` | a card on a Settings page (`display`, `general` (default), `crate`, `dock`, `hardware`, `about`, or a module's own page); put back if the page redraws |
| `settingsPage({ key, label })` | a whole Settings sub-page with its own button (before ABOUT); returns the page, then add cards with `page: key` |
| `claudeTools(def)` | `hsClaudeTools.add(def)` when the CLAUDE tab is there, else `false`. `def` = `{ defs, run, describe, preview }` (see renderer/claude-tools.js); `K.call` only reaches allowlisted calls |
| `find([[title, where, words, go], ...])`, `findEntries()` | extra FIND (Ctrl+K) entries, in their own list that renderer/find.js adds to `window.FIND_EXTRA` (a personal add-on replaces FIND_EXTRA outright) |
| `dockNames()` | names for Settings > SIDE DOCK (from module.json `dock`) |
| `phonePage({ id, label, mount(el) })`, `phonePages()` | **stub**: a registry only. The phone app (renderer/phone.html, served by src/remote.js) doesn't load module files yet; that needs remote.js to serve `modules/<id>/` and phone.js to add a page per entry |

### Add-ons inside a module page: `"into"` (2026-11-24)
A `personal/<name>/addon.json` can say `"into": "<view>"` (+ `"tab": "<sub-tab label>"`). When an installed module has
that page, the add-on gets no menu button and becomes one of the module page's sub-tabs (the module reads
`window.hsInto[<view>]`; `showView('<add-on view>')` opens the module page on it). Without that module it gets its own
button as before. First user: personal/markets (Market Compass) inside the MARKETS module. Details in `markets/MODULE.md`.
Dev only: `HS_ADDONS_ONLY=markets,threads` loads just those personal add-ons (`none` = none) in test runs.

### Side-dock cards (dock window)
`renderer/sidedock.js` loads each `dock[].js` into the dock window. The script calls
`hsDockAdd(id, { title, mount(el), update(el, data) })` (`data` = the dock's live perf / telemetry / media feed). The id
joins the list in Settings > SIDE DOCK (`src/sidedock.js` MODULES) and is switched on and ordered there like any card.

### Not built yet
HyperCore commands per module (fans/regulator vs. core sensors); an install/remove flow (download a signed zip, unpack
to `modules/<id>/`, restart); real phone pages.

### GAMING (the first move)
`modules/gaming/`: `gamehub.js/css`, `games.js/css` (moved from renderer/), `gaming.js` (moved from src/, required by
`main.js`), `settings.js` (the CASINO tile from Settings > GENERAL, the typed "casino" / 5-clicks door, FIND entries),
`claude-tools.js` (game_list / game_launch / game_stats, moved from renderer/claude-tools-files.js), `dock.js` (new GAMING
dock card: what you're playing and for how long, via the new `gmNow` call). The api calls keep their `gm*` names.
Core keeps only soft mentions that do nothing without the module (LITE view list, tab-name maps, the rabbit's tips,
WHAT'S NEW slides, dev harnesses HS_GAMEHUB / HS_SWEEP / casino test). `showView()` falls back to OPERATIONS for any
page that isn't there.

## Order (suggested)
1. Agree the Core / module / personal split (this plan).
2. ~~Build the module slots (settings, dock, phone, Claude tools) in the loader.~~ Done 2026-11-23 (phone: stub).
3. ~~Move the easiest module first (**gaming**) to prove it.~~ Done 2026-11-23.
4. Then player, dj, vj (renderer sides done 2026-11-24, all three on the music-lib base; MUSIC's section tiles are Core's `renderer/music-shell.js`), claude, office, video, privacy, fans-power.
5. Scrub `personal` references out of core files (list in `_personal/PERSONAL.md`).
6. Public export = Core only; modules ship as separate downloads from the subashton.com HYPERSPACE page.

## Decided 2026-11-23 (the maker)
- Eggs + White Rabbit: free FUN module; SUBASHTON-themed eggs stay personal.
- Phone app with offline NOTES + LISTS: part of Core; modules add phone pages.
- Music splits into three modules: VJ, DJ, MUSIC PLAYER.
- GET A TRACK: kept out of every public module.
