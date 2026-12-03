# WHITEBOARD module (built 2026-11-25)

**For:** anyone who plans things: sets, releases, tours, projects. Free, works offline.

An endless board with sticky notes, boxes, ellipses, diamonds, text, arrows and a freehand pencil. Zoom without end
(wheel, pinch), drag empty space to move around, Shift+drag or the box-select tool (B), undo/redo, duplicate, colours,
resize handle. **ASK CLAUDE** turns a plan
or pasted notes into a layout: FLOW (steps with arrows, branches stack), TIMELINE (dates along the top, one lane per
owner), GROUPS (labelled frames) or MIND MAP. **Box-select** part of the board (or draw an empty box) and ASK CLAUDE
changes or fills only that part; cards Claude keeps keep their id, so arrows from the rest of the board stay attached.
Export **PNG** (the whole board or the selection) and the module's own **JSON**, and **IMPORT** that JSON back (also by
dropping the file on the board, or pasting it into APPLY REPLY). Several boards, kept in the page's localStorage.

**Pictures (1.3.0):** paste (Ctrl+V, also with the ASK box focused), drag one or several files anywhere onto the page, or
the IMAGE button (I). Redrawn to plain pixels (max 2400 px; phone photos stand the right way up; an SVG's scripts never
come along). The picture data lives in IndexedDB `hs-wb`; the board in localStorage only points at it (`idb:<key>`).
EXPORT puts the pictures back inside the file. HEIC and unreadable files get a plain message. Old boards move over by
themselves.
**Why photos never loaded before 1.3.0:** the app page's rule `img-src 'self' data: ...` blocks `blob:` pictures, and
1.2.0 read files through `URL.createObjectURL`. The tests missed it because `demo.html` had no such rule; it has now.

**Endless zoom (1.3.0):** 1e-9 to 1e9 (a billion times each way). Coordinates stay doubles; the view is drawn in screen
space and only what is in view is drawn. Each item has a scale `s` (default 1): new things get `s = 1/zoom`, so detail
written while zoomed in is tiny on the board and normal on screen. A box that fills the screen counts as paper (drag
pans, double-click writes on it). Dragging a box takes the finer detail inside it along. ZOOM TO FIT, −, % (click = 100%),
+ at the bottom right; keys 0 and 1. Claude and the offline editor see coordinates in "view units" of what they change
(`frameFor`), so a deep spot reads like any board. Limits worth knowing: notes, boxes and frames stay visible however far in you are (their letters stop being drawn once
one letter is far bigger than the screen), but pictures, ellipses, diamonds, pencil and arrows stop being drawn past
10 million screen pixels across and can jitter by a few pixels before that. SAVE TO VAULT (personal/vault) leaves out
the JSON file for boards over 20 MB (many photos).
**Changes, not diagrams (1.2.0):** ASK CLAUDE can answer with an EDIT (move / resize / recolour / rename / remove / add a
box, "put my logo in the green box") instead of a LAYOUT. AUTO lets it pick (a change request is never drawn as a flowchart
of its steps); EDIT forces it. Claude sees pictures by name and position only, never their pixels. With no Claude the
offline helper does "put X in/inside Y" (fits and centres it, or draws a box around it) and "make it <colour>", and
otherwise says it changed nothing. A LAYOUT over a selection never deletes pictures or pencil lines. After a Claude
answer the status line shows what it cost on the API key and the month so far.

## How Claude is reached (and what happens without it)
1. **Claude API key in HYPERSPACE** (Settings > GENERAL > CLAUDE API): `claudeApiSend` with its own chat key, effort
   low. Same budget and cost meter as the CLAUDE tab. The chip top-right says CLAUDE API READY.
2. **No key / no CLAUDE module / web demo / offline**: the built-in organizer (`organize.js`) reads lines, dates
   (2026-12-03, 12/3, Dec 3, Q1, week 2, Friday), owners (@name, (Name), owner: X, "- Name"), headings and A -> B chains.
3. **USE CLAUDE BY HAND**: COPY PROMPT, paste it into Claude Code / the Claude app / the Claude website, paste the reply into
   APPLY REPLY. Claude's reply is read as data (sanitised), never as code.

## Files
| File | What |
|---|---|
| `module.json` | Core module manifest (HYPERSPACE Core loader on the `claude/core-modules-*` branches) |
| `addon.json` | an older copy of the manifest for the add-on loader (no longer used while this loads as a module) |
| `organize.js` | offline organizer + layouts + the Claude prompt / reply reader. Pure, also runs in Node |
| `main.js` | background side: the safety copies above (nothing goes online) |
| `page.js`, `page.css` | the board (crt look, all css scoped to `#view-whiteboard`) |
| `claude-tools.js` | CLAUDE tab tools: `app_whiteboard_read` (read-only) and `app_whiteboard_draw` (ALLOW card). Named `app_` because src/claude-api.js only passes tools whose names start with an allowed prefix |
| `demo.html` | standalone page: open it from a local web server to try the board with no app |
| `test.js` | checks (see below). Never loaded by the app; the web-demo builder skips it (it uses `require`) |

**Safety copies (added 2026-11-29):** `main.js` keeps the last 20 copies of each board (text only; pictures stay in IndexedDB) in the app's data folder, `whiteboard-backups/<board id>/<timestamp>.json`, written to a temp file then renamed. The page sends a copy at most every 30 s per board, and when you switch boards or leave. DELETE keeps a separate copy and RESTORE (next to DELETE) brings the last deleted board back; pictures only that board used survive until the next app start. If the page storage refuses a save or a copy fails, a NOT SAVED badge sits in the toolbar until a save works. Calls: `whiteboardBackupSave / List / Deleted / Load / Restored`. Without the app (the website demo) there is no backend and none of this runs; nothing breaks.

## Hooks for other parts of the app
Items may carry `s` (see Endless zoom). `ready` resolves when the open board's pictures are loaded. Also
`addImages(files, at)`, `zoomAt(clientX, clientY, factor)`, `toWorld`, `view()`, `sync()`.
`window.hsWhiteboard.open({ board: 'new'|'current'|<name>, name, plan | text, mode, replace: [ids] })` draws without touching the
ASK box, the saved layout mode or the selection (VAULT / THREADS links and the Claude tool use it). Also `boards()`, `show()`,
`exportJson()`, `importBoard()`, `fit()`, `undo()`, `redo()`.

## INSTALL
WHITEBOARD loads as a module in both Ashton's build and Core: keep the folder at `modules/whiteboard/` as it is, restart
HYPERSPACE (dev: `npm start`; installed copy: rebuild with `npm run installer` and run the installer silently,
`MSYS_NO_PATHCONV=1 ./installer/HYPERSPACE-Setup-<ver>-x64.exe /S`). The loader reads `module.json` (tab after LISTS/TO-DO,
loads `page.css`, `organize.js`, `page.js`). Remove it = delete the folder. A WHITEBOARD button appears above SETTINGS.
Check: `node modules/whiteboard/test.js` and `QUIET=1 npx electron modules/whiteboard/test.js` (hidden window).
Off-screen look in the real app: `HS_SNAPSHOT` run with `HS_EVAL` clicking `.nav[data-view=whiteboard]` and throwaway
`HS_USERDATA` / `HS_NOTES_DIR` (that is how it was checked on 2026-11-25).

**Never keep `personal/whiteboard/` as well** (two pages with the same id). Boards survive a move (same localStorage keys `hs-wb-*`).

## Web demo (subashton.com/hyperspace TRY IT NOW)
Listed in the site's `tools/hs-demo/recorded-modules.json`; the files come from `C:\dev\hs-demo-src\modules\whiteboard`
via `node tools/build-hs-demo.js`. Visitors add it from the demo's MODULES page; it runs on the offline organizer.

## Speed (2026-11-27, 1.3.0)
Panning a 3,000 card board: about 3 ms a frame (only on-screen cards are drawn).

## Speed (2026-11-25)
Files ~10 ms each, page ready 29 ms, organizing 40 cards 25 ms, 1,500 notes added 78 ms, undo+redo 89 ms, fit 153 ms.
Pointer drags redraw at most once per frame.

## Later ideas
- Phone page (view-only board) once the phone slot loads module files.
- Live share between two PCs (needs a sync service, out of scope for an offline module).

## Claude draws on boards (1.1.0, 2026-11-25)
Tested: hidden-window test (tools on a stand-in hsClaudeTools) and the real app off-screen with the fake Claude client:
the ALLOW card reads "Draw 3 cards as TIMELINE on a new board ...", and after ALLOW the board is there.
Found on the way: MARKETS module tools are named `market_*`, which src/claude-api.js drops (not in its prefix list).
