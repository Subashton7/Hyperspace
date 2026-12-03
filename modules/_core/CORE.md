# HYPERSPACE Core (free base app)

Everything a new user gets on first install, on any Windows 10/11 PC.

## Tabs
- **OPERATIONS** (`nexus`): live stats, temps (read-only), RAM/CPU/GPU, mic & camera shields, power modes
  (Windows plans only), USB/HARDWARE view, TOP APPS. Files: `renderer/app.js`, `opsinfo.js`, `hardware.js`,
  `afterburner.js` (read-only parts), `thermal.js` (alerts), `src/opsinfo.js`, `sysfacts.js`, `hardware.js`,
  `usb.js`, `ramwatch.js`, `hw.ps1`.
- **NOTES**: encrypted notebook + journal, attachments, templates (`renderer/notes.js`, `src/notes.js`).
- **LISTS**: to-do categories, due dates, daily repeats (`renderer/todo.js`, `todo-ops.js`, `bujo.js`).
- **SETTINGS**: DISPLAY, GENERAL (updates, startup, keys), SIDE DOCK, ABOUT. CRATE + HARDWARE settings pages
  move to their modules.

## Shell (the frame everything sits in)
Sidebar + REORDER, File Explorer-style tabs + pop-out windows (`tabs.js`, `sidebar.js`, `layout.js`),
FIND (`find.js`), right-click menu, LOOKS level LITE / NORMAL / EXTRA, accent colours + fonts, background FX
(`fx.js`, `pixelfx.js`), welcome quiz, WHAT'S NEW, backup card, UPDATE button (`src/updater.js`), side dock
with CLOCK / QUICK NOTE / TO-DO / DAILY cards, RAM toast, popup.

## Core API that modules plug into
`hs.call`, the add-on loader, `hsClaudeTools.add()` (if the Claude module is installed),
settings slot, dock slot, phone slot (to build).

## HyperCore (C# helper)
Core keeps sensors, mic/cam, procs, net adapters. Fan writes + regulator go to `fans-power`.

## Phone (decided 2026-11-23, Ashton)
The phone app frame + offline NOTES and LISTS are Core (renderer: phone.html/js/css, phone-mobile.js, phone-outbox.js, remote.js, sw.js, manifest; src: remote.js, phone-mobile.js, phone-notes.js). Each module adds its own phone page through a phone slot. LIFE check-in stays personal.

## Open questions
- Intro boot animation: keep a neutral HYPERSPACE version in Core, SUBASHTON version personal?
