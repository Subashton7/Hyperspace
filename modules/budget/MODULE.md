# BUDGET module (built 2026-11-27)

**For:** anyone saving up for things while paying monthly bills. Free, works offline, the data stays on your computer.

The page has **three parts** across the top (rebuilt 2026-12-01 so the three jobs are apart):
- **MONTHLY BUDGET**: the plan, month by month. Its pages: **THIS MONTH** (what's left, what's coming, the latest spending,
  what fits from the wish list), **CATEGORIES** (categories and sub-categories that fold and drag, editable caps, ADD box,
  archive), **BILLS** (the bills that repeat: add a bill or a category, due day, tick paid, skip a month), **GRAPHS**
  (months, categories, burn-down, wants vs budget, calendar (each day coloured by the money on it: up to $100 green, over $100 yellow, over $200 red; + on an empty day adds something there), goal rings, timeline, treemap, what can I afford).
- **SPENT**: "I just spent…" (how much, on what, which budget category or Miscellaneous it comes out of, kind, and
  optionally a WISH LIST area it also counts toward), then the month's list where every line opens with ✎ EDIT (day,
  amount, note, category, kind, area), archive, delete; by category, by kind, by area.
- **WISH LIST**: **AREAS** (one part of life over all time, not by month: planned vs spent so far, its wishes, the
  spending tagged with it; add / rename / re-plan / archive / delete an area, add / edit / tick wishes) and **BY YEAR**
  (the old wishlist: drag a wish onto a month, or PUT IN; "someday" shelf).
- Bar on the right: **STYLE** (roomy or compact, five accent colours, glow on/off, text size S–XL; kept per window, never
  in the budget, never undone), **SETUP** (IMPORT FROM NOTE, reminders, export / restore), UNDO (the last 30 changes).
Older saved tab names still open the right page (`hsMoney.open('setup')` etc.).
The phone remote gets a BUDGET tab (since 2026-12-01 it also shows each WISH LIST area, spent of planned, and "also counts toward…" tags a spend with an area; NEXT 14 DAYS are coloured the same way as the calendar, and + next to a picked day plans something on it: phone op `plan.add`, today up to two months ahead) (this month, ticks, "I spent", put a wish in the month; works with the laptop away).

## Two allotments: MONTHLY BUDGET and WISH LIST (kept apart, brought together in THE YEAR)
- **Monthly amount** (`perMonth`) = the number in the middle of THIS MONTH (laptop and phone; tap it to change). "Left this
  month" is only ever the monthly amount minus what is spent and coming. The wish list total is never borrowed for it.
- **Wish list total** (`totals[year]`) = the WISH LIST's own pot, shown at the top of WISH LIST > CATEGORIES.
- A category is on the side of its top category: cap **a month** = MONTHLY BUDGET, cap **for the year** = WISH LIST
  (`sideOf`). WISH LIST > CATEGORIES is laid out like the old notes budget block (assigned / not assigned / bought / left,
  categories with caps, sub-categories, items with bought ticks).
- **THE YEAR** (`yearPlan`): monthly × 12, the wish list total on its own (never spread over months), both together,
  and month by month.
- Phone: four parts (MONTHLY, SPENT, WISH LIST, THE YEAR). From the phone: monthly amount, wish list total, add /
  rename / re-cap categories on both sides (and sub-categories), add items and monthly bills, change a price, tick
  bought, put away (archive) a category or item. All through `phoneOp`, rebuilt field by field.

## Data model (`core.js`)
One JSON object. Money is dollars rounded to cents. Dates are plain text (`YYYY-MM-DD`, `YYYY-MM`).

```
{ v, name, rev,
  totals: { "2026": 10000 },        // the whole plan's cap, per year
  perMonth: null | 2400,            // optional "I can spend this much a month"
  cats:  [{ id, parent, name, caps: {"2026": 500}, per: "year"|"month", collapsed, archived }],   // array order = your order
  items: [{ id, cat, name, price, side: "budget"|"want", kind: "once"|"monthly", note, archived,
            tags: { want, by, after: "date", when: "someday"|"payday"|"season"|"sale"|"gift" },     // all optional
            area: null|"areaId",                                                                   // optional WISH LIST area
            // once:    month: "YYYY-MM"|null, year: 2026|null, bought: { date|null, price }|null
            // monthly: start: "YYYY-MM", end: "YYYY-MM"|null, due: 1-31|null, over: { "YYYY-MM": { skip, price, paid:{date,price} } } }],
  spend: [{ id, date, amount, cat, kind, sub, note, archived, area }],     // the spending log (area: optional WISH LIST area)
  areas: [{ id, name, plan: null|2500, note, archived }],            // WISH LIST areas, array order = your order
  miscCat, kinds: [{ name, subs: [] }] }
```

Rules the math follows (each has a test in `test.js`):
- **Side:** `budget` = bills and things you set money aside for; `want` = wishlist things.
- **A one-time thing is in one of three places:** on a month; on a year's wishlist (counted in that year, no month);
  or "someday" (`year: null`, counted nowhere).
- **Bought** things belong to the date they were bought, whatever they were planned for. A 2026 purchase never counts in 2027.
- **Monthly** things appear in every month from `start` to `end`; one month can be skipped, re-priced or marked paid.
- **Caps** are set per year and carry forward until changed; changing 2027 never changes 2026. A cap is for the year, or per month.
- **Roll-up:** planned = everything priced (bought, still to buy, logged). Assigned = the same, but a sub-category with a
  yearly cap holds its whole cap inside its parent. Over the cap shows on the category and counts upward.
- **Archived** things (and everything inside an archived category) stay visible, struck through in red, and count nowhere.
- **Areas** are labels, not a second ledger: tagging a spend or a wish with an area never changes a month or year total.
  An area's planned = its own amount, or (empty) what its wishes add up to plus tagged spending; spent = wishes bought +
  monthly things paid + tagged spending, over all time. Deleting an area only removes the label. A budget saved before
  areas existed loads with `areas: []`; wants with no area show under NOT IN AN AREA YET.
- Every change is one **op** through `apply(data, op)`; the page, the phone and the demo all use it. The phone may only
  send the short list in `phoneOp()`.

## IMPORT FROM NOTE
Reads ```` ```budget ```` blocks (the NOTES budget block) from a page you pick, or pasted text. The note is not changed.
A copy of the budget before, and of the budget blocks only (never the rest of the page), goes to `budget-backups`. Categories merge by name; the same item is
never added twice. Imported items are wants on that year's wishlist; ticked ones are bought with no date.

## Where things are kept
HYPERSPACE's own data folder: `budget.json`, `budget-backups/` (one per day, 30 days, plus copies before imports,
deletes, restores). A file that can't be read is set aside, never written over. In a browser (demo): localStorage.
The file is plain JSON (not encrypted), like the to-do list.

## Reminders and other programs
Both off until switched on in SETUP: a **daily or weekly (Sunday) pop-up** with the spending summary, and
**`budget-summary.md`** written into the Life dashboard folder (only offered when that folder exists), which an
evening check-in or weekly review can read.

## Files
| File | What |
|---|---|
| `module.json` / `addon.json` | Core manifest / the same for today's add-on loader |
| `core.js` | data model + money math, pure (page, background, demo, tests) |
| `main.js` | background: the file, backups, import, reminders, phone calls |
| `page.js`, `page.css` | the page |
| `views.js`, `views.css` | the VIEWS graphs (plain SVG/HTML, no libraries) |
| `sample.js` | made-up data for the demos |
| `demo.html`, `demo-flag.js` | the page alone in a browser |
| `test.js`, `ui-test.js` | `node modules/budget/test.js`; `QUIET=1 electron modules/budget/test.js` (hidden window) |
| `phone-test.js` | the phone BUDGET page alone in a hidden phone-sized window, against a pretend laptop: `QUIET=1 npx electron modules/budget/phone-test.js` |

Outside this folder: `renderer/phone-budget.js/.css` and `src/phone-budget.js` (phone tab, only shows when this module
is installed), a few lines in the phone files, and an OPEN IN BUDGET button in `renderer/notes-budget.js`.

## INSTALL
- **Today's build and Core:** BUDGET loads as a module. Keep `modules/budget/`, restart, and a BUDGET button appears in the side menu.
  There is no `personal/budget/` copy any more (never keep both: two pages with the same id).

## Not built yet
Core's module loader does not yet hand `ctx.notify` or serve phone pages from modules; the phone tab lives in the app.
Several currencies, bank imports, shared budgets.
