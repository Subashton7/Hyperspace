# FUN module

**For:** people who like a playful app. Free. **Moved 2026-11-24.**

## What lives here
| File | What |
|---|---|
| `rabbit.js/css` | The White Rabbit: sprite, burrow, Ctrl+Space assistant palette, tows dragged tabs (`window.twr`) |
| `twr-settings.js/css` | Settings > THE WHITE RABBIT page incl. the wardrobe shop (via `hsModules.settingsPage`) |
| `eggs.js/css` | typed easter eggs + hands-on ones (`window.hsEggs`), incl. the public `hsEggs.add` API below |
| `eggs-settings.js/css` | Settings > SECRETS page (via `hsModules.settingsPage`), ABOUT hint |
| `fan-eggs.js` | turbines / jet on the fan curve (`window.hsFanEggs`) |
| `hacker.js/css` | hacker terminal, Ctrl+6+7 (`window.hsHacker`) |
| `clickfx.js/css` | sacred-geometry click effects (`window.hsClickFx`) |
| `actionfx.js/css` | action animations (`window.hsActionFx`) + the Settings > DISPLAY card "CLICK EFFECTS & ANIMATIONS" |
| `settings.js` | FIND entries for the rabbit (via `hsModules.find`; moved from renderer/find.js) |

Load order: all scripts now run right after `renderer/addons.js` (before they ran after `sidebar.js` / `navfx.js`;
`twr-settings.js` used to run before addons.js). Nothing in them needs those at load time (checked).

## Adding eggs from outside: `hsEggs.add`
```js
(window.hsEggsQueue = window.hsEggsQueue || []).push({
  id: 'my-egg', words: ['word'], run(word, manual) {}, name: 'Name', kind: 'goofy', // goofy | useful | other
  hint: 'clue shown before it is found', desc: 'what it does', how: 'for eggs with no words', cd: 1500, after: 'bork',
});
```
Use the queue: add-on scripts can run before eggs.js. eggs.js empties it when it loads and then turns
`hsEggsQueue.push` into a direct add. `window.hsEggs.add(def)` works too once eggs.js is there. An id that exists is
ignored; found-state is kept by id. `hsEggs.util` = `{ el, reduced, lite, fxLvl, note, announce }`. Fires `hs-eggs-changed`.

## Decisions
- **navfx.js stays Core**: it is the sidebar tiles' hover polish, not a toy.
- **SUBASHTON Logo Rain** (type "subashton") moved to the private add-on `personal/eggs-subashton` (`"embed": "none"`).
- **merkaba** egg stays here: sacred-geometry crystal from the VJ (its colours are the SUBASHTON palette; part of the
  open SUBASHTON VJ theme question in `_personal/PERSONAL.md`).
- The sidebar medallion CSS that sat in clickfx.css is Core's look: split out to `renderer/sigil.css`.
- The DISPLAY card is still placed by actionfx.js itself (between the top card and the grid, as before), not through
  `settingsCard`, which would put it at the end of the grid.

## Still in Core
- Global Ctrl+Space key + `assistKeyGet/Set` calls in `src/main.js` (need Core's `summon`). It now only registers when
  the fun module is installed (LITE keeps the old behaviour).
- Soft, guarded mentions: `welcome.js` quiz (helper / surprises / click fx steps skip themselves), `spell.js`
  (`twr?.mock`), `tabs.js` ('twr' tow event), `claude-tools.js` click/action settings (error without the module),
  `whatsnew.js` slide text, `src/claude-api.js` prompt line, phone rabbit (`phone.js`), dev harnesses HS_SWEEP / HS_ASSIST.
