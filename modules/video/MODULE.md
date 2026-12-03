# VIDEO module

**For:** creators cutting clips and reels. **Status:** moved (2026-11-24).

## What is in it
| File | What it is | Was |
|---|---|---|
| `videobench/main.js`, `page.js`, `page.css` | VIDEO BENCH tab: the ffmpeg bench page (C:\dev\video-bench server, 127.0.0.1:8805) in an iframe + ADD FILES / RESULTS / SOURCES / RELOAD, and a GET FFMPEG button that shows only when ffmpeg is missing | `personal/videobench/` |
| `vidpipe.js` | video pipeline: videos the FILE ROUTER drops into `Video\To Convert` become HAP .mov files in `File Router Final` (one ffmpeg at a time, never overwrites or deletes) | `src/vidpipe.js` |
| `main.js` | background side: makes the pipe, offers it as `ctx.shared.videoPipe`, registers VIDEO BENCH, dev check `HS_VIDEOCHECK` | new (pipe lines were in `src/main.js`) |

`videobench/addon.json` is left over from the add-on days (nothing reads it now; safe to delete).

## How it plugs in
- `module.json`: one tab (`videobench`, label VIDEO BENCH), `"apiPrefix": ["videobench", "pipe"]` (a list of prefixes is
  new in `src/addons.js`), so every call keeps its old name: `videobenchStart / AddFiles / OpenFolder / Ffmpeg /
  InstallFfmpeg` (+ `videobenchFrameInfo` in test runs) and `pipeGet / pipeSet / pipeOpenFinal / pipeConvertWaiting / pipeCancel`.
  Events are the same as before: `pipe` (status) and `pipe-event` (queued / start / progress / done / error / missing),
  plus `router-error` on a failed encode.
- Pipe settings stay in `config.router.pipeline` (unchanged, so nothing is lost on update).
- **REEL EDITOR** (`personal/reeleditor`) stays personal and still sits with VIDEO BENCH: its addon.json keeps
  `"group": "videobench"`. `renderer/addons.js` now lets an add-on group's home be a module's tab: when a module has a
  visible tab whose view = the group key, the module makes the button + page, the add-on pages join it, and both pages
  get the VIDEO BENCH | REEL EDITOR strip; the VIDEO BENCH button stays lit on REEL EDITOR. Without the VIDEO module the
  old behaviour is back: one group button (REEL EDITOR) with that page alone.

## ctx.shared contract
- **FILE ROUTER side** (Core's `src/main.js` today, the OFFICE module later) offers
  `ctx.shared.router = { base, cfg, popup(entry) }` (base = its `HYPERSPACE Assets` folder, `cfg.popup` = the user's pop-up
  switch, `popup()` = its corner pop-up) and calls `ctx.shared.videoPipe?.onRouted(entry)` for every routed file.
- **This module** offers `ctx.shared.videoPipe = { onRouted, status, add, convertWaiting, cancel, configure, reveal(id) }`.
  `reveal(id)` is for the router's reveal button (true when the id was a finished conversion).
- Everything is read lazily (`sh.router.base` each time), so load order does not matter. With no router at all the base
  folder is worked out like Core's router: `Documents\HYPERSPACE Assets` (`HS_ASSETS` in dev runs).

## ffmpeg: one copy for everything
Core's `src/ffmpeg.js` (offered as `ctx.shared.ffmpeg`, Core api `ffmpegGet`) finds ffmpeg/ffprobe and runs the one quiet
GET FFMPEG install (winget `Gyan.FFmpeg`, no window; test runs only pretend). Search order: `config.ffmpeg.path`, the old
`config.router.pipeline.ffmpegPath`, `<userData>\ffmpeg\bin` (drop-in folder), WinGet's packages + Links, PATH, Program
Files / C:\ffmpeg. The pipe asks it (its own `ffmpegPath` setting is passed as an override), VIDEO BENCH's server gets
its folder first on PATH, the VJ PLAYER (`modules/vj/vjplayer/bg/convert.js` `useShared`) uses it too.

## Checked 2026-11-24 (off-screen)
All modules + personal: VIDEO BENCH tab opens, bench page loads, strip VIDEO BENCH | REEL EDITOR on both pages, REEL
EDITOR keeps the VIDEO BENCH button lit; `ffmpegGet`, `pipeGet`, `vjplayerStatus`, `videobenchFfmpeg` all report the same
ffmpeg; 0 console errors. Core alone (test module only): 0 errors, FILE ROUTER loads, `routerGet` / `routerTest` /
`routerReveal` work, `pipeGet` is simply absent. VIDEO alone: same as the first run, 0 errors. Plain Node: a routed 1 s
test clip became a HAP .mov and the original moved to `Converted originals`.

## Later
- A generic REEL CUTTER based on REEL EDITOR (without Ashton's set).
- VIDEO BENCH still needs C:\dev\video-bench (server.js + index.html) on the PC: to ship this module, that bench has to
  move into the module folder (and the renderer CSP's 8805 frame-src stays).
- The FILE ROUTER's pipeline panel (renderer/router.js) still always shows; with no VIDEO module it could hide itself
  (`hsModules.has('video')`): the OFFICE worker owns that file.
