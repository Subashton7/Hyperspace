# MARKETS module

**For:** anyone who keeps an eye on stocks, ETFs or crypto.

## What it does (built 2026-11-24; public, each user brings their own free price key)
- **WATCHLIST:** tickers with live price, change over a chosen range (1D … MAX) and a sparkline. Add by typing a ticker
  or a name (search suggestions), drag rows to reorder, ✕ to remove. Refreshes every 60 s while on screen.
  Starter list: SPY, QQQ, DIA, AAPL, MSFT, NVDA, BTC-USD.
- **CHART:** one ticker, ranges 1D … MAX, hover read-out, range/day/52-week/volume stats, SET ALERT button.
- **ALERTS:** "tell me when X rises/falls to $Y". Checked in the background every minute while the US market is open,
  every 10 minutes otherwise (only while HYPERSPACE runs). A hit = a Windows notification (never in HS_SNAPSHOT runs)
  + a pink badge on the MARKETS button. WATCH AGAIN re-arms it.
- **Side dock:** MARKETS card (first six tickers, price, change). **FIND:** MARKETS, watchlist, chart, price alerts.
  **CLAUDE tools:** `market_quotes`, `market_watchlist` (read-only; `mkGet`/`mkQuotes` are on the allowlist).
  **Settings > GENERAL:** MARKETS card (price source, counts, reset watchlist).

## Files
| File | What |
|---|---|
| `module.json` | tab `markets`, apiPrefix `mk`, dock card `markets` |
| `main.js` | background: watchlist, alerts, chosen source and the encrypted key in `<userData>/markets.json`, api `mkGet mkQuotes mkChart mkSearch mkWatchSet mkPrefs mkAlertAdd/Del/Rearm/Check mkAlertCount mkSources mkSourceSet mkKeySet mkKeyTest mkSignup`, alert checks + notifications, events `mk-alert`, `mk-changed` |
| `source-finnhub.js`, `source-twelvedata.js`, `source-yahoo.js` | the **price sources**, all the same shape (`id, label, needsKey, history, ranges, signup, chart(sym, range, key), search(q, key)`); `source-util.js` = shared cache / fetch / pacer |
| `markets.js` / `markets.css` | the page (sub-tabs WATCHLIST, CHART, ALERTS + any add-on decks) |
| `dock.js`, `settings.js`, `claude-tools.js` | dock card; Settings card + FIND; CLAUDE tools |

Nothing is fetched at boot: prices are asked for only when the page, the dock card or a waiting alert needs them.

## Generic vs. Ashton-only (the split)
| Piece | Where |
|---|---|
| Watchlist, quotes, sparklines, charts, alerts, notifications, dock card, Claude tools | **this module** |
| Market Compass deck (Pulse, Chart Lab, AI Bubble Radar, Heatmap, Values Lab, its own alerts) | **personal/markets** (unchanged deck, lives in his vault with its own local server) |
| His alerts (Market Compass `alerts.json`), research data, fund list, vault paths | **personal/markets** / his vault |

No API keys, holdings or personal data are in this module. Each user's watchlist and alerts stay in their own data
folder on their PC.

## How his deck joins the page ("into")
New Core field for `personal/<name>/addon.json`: `"into": "<module view>"`. When a module with that page is installed,
the add-on gets **no menu button**; its page becomes a sub-tab of the module page (label from `"tab"`). Without the
module it falls back to its own button, exactly as before. `personal/markets/addon.json` now says
`"view": "mkdeck", "into": "markets", "tab": "MARKET COMPASS"`, so in Ashton's build MARKETS opens on MARKET COMPASS
(first sub-tab; the page remembers the last one used) with WATCHLIST / CHART / ALERTS beside it.
Plumbing: `renderer/addons.js` parks the add-on's `<div id="view-<view>">` and lists it in `window.hsInto[<view>]`;
the module moves it into its page; `showView('<add-on view>')` opens the module page on that sub-tab (`hs-into-open`
event); the module fires `hs-into` `{ host, view, shown }` so the deck can pause itself when hidden.

## Price sources (decided by Ashton 2026-11-24: public, user's own key)
- **Public build:** the user picks **Finnhub** (free key, 60 calls/min, live prices + search, but NO history on the free
  plan, so no charts/sparklines) or **Twelve Data** (free key, 8 calls/min / 800 a day, prices + charts; calls are
  paced and cached so a watchlist fills in over about a minute). Setup = Settings > MARKETS card, also shown on the
  WATCHLIST page until a key is saved: pick a service, GET A FREE KEY (opens the sign-up page on the user's click),
  paste, SAVE + TEST.
- **The key:** stored only in `<userData>/markets.json`, encrypted with Electron `safeStorage` (Windows per-user
  protection), never returned to the page or Claude tools, scrubbed from error messages. Never in the repo.
- **Owner build:** when `personal/markets/addon.json` sits next to the app, Yahoo (no key, today's feed) is offered and
  is the default. Dev runs: `HS_ADDONS_ONLY` without `markets` = act like the public build.
- Adding a service = one `source-<name>.js` with the same shape + one line in `SOURCES` in `main.js`.
- Checked off-screen: public run shows the setup, refuses a malformed key, saves a key locked (not readable in the
  file, not in `mkGet`), a wrong key gives a plain "refused the key" message; owner run = Yahoo, 7 live rows, chart.
  **Not checked with a real Finnhub / Twelve Data key** (none available to the test).

## Not done yet
- Try both services with real free keys (Ashton or a tester).
- Phone page (the phone slot is still a stub).
- Two alert systems in his build (Market Compass's own + this module's). They don't clash, but one could feed the other later.
- Not seen on a real screen; notifications only checked as the test-run log line.
