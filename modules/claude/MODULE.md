# CLAUDE module

**For:** people who use Claude (API key or Claude Code)

## Tabs / features
- CLAUDE tab: ENGINE switch CLAUDE CODE | API, chats + projects, attachments, web search, cost meter + budget
- Agent tools (54 tools, ALLOW cards)
- PROMPTER (edits ~/.claude/CLAUDE.md prompt rules)
- THREADS (which Claude threads are working / need you) and X-RAY (context window x-ray), from personal/

## Files that move here
renderer: claude.js/css, claude-settings.js, claude-prompter.js/css, claude-tools.js + claude-tools-{computer,media,lists,files,data,ui}.js
src: claude.js, claude-api.js, claude-perm.js, prompter.js
personal/threads/, personal/xray/ (generic versions)

## Settings, dock, phone, HyperCore pieces
- Settings > GENERAL > CLAUDE API card moves here
- Side dock THREADS card
- Phone CLAUDE page (own key on the phone)
- Each other module registers its own tools via hsClaudeTools.add()

## Open questions
- Tools that touch another module (music_search, fans) should only appear when that module is installed
- Strip the vault/workflow paths and the app-map text that names personal tabs
- WORKFLOW + EXPERTS stay personal; a generic EXPERTS could come later

## Move plan (written 2026-11-24, not started)
About 3-4 hours; can run as two helpers (A = engine + tab, B = tool packs) after one shared loader change.

0. **Loader first (shared):** the Claude engines attach to Core's private `local` channels (`require('./claude').attach({ local, ... })`,
   same for claude-api and prompter in src/main.js), not to the normal api object. Give modules a way to register private
   channels (e.g. `ctx.local`), or move those calls onto the api object with the `claude` prefix.
1. **Engine (background):** src/claude.js, claude-api.js, claude-perm.js, prompter.js -> modules/claude/ main.js `register(ctx)`.
2. **Tab:** CLAUDE tab markup + claude.js/css, claude-settings.js, claude-prompter.js/css via module.json `tabs` / `js` / `css`;
   Settings > GENERAL CLAUDE API card via `hsModules.settingsCard`.
3. **Tool kit:** claude-tools.js (the kit, ALLOW cards, `hsClaudeTools`) stays with the module. Of the six packs (~1,440 lines):
   computer, lists, ui, data stay in the module; media/music tools go to the music modules and file tools to OFFICE,
   each through `hsModules.claudeTools` (gaming already does this), so a tool only exists when its module is installed.
4. **Personal add-ons inside the CLAUDE tab** (THREADS, X-RAY, VAULT, WORKFLOW use `"embed": "claudetab"`): add-ons need the
   same "needs" idea as modules (skip quietly when the CLAUDE module is missing). Generic public THREADS / X-RAY later.
5. **Core leftovers to guard or strip:** welcome quiz, WHAT'S NEW, rabbit tips, FIND entries, side-dock THREADS card, the
   app-map text that names personal tabs, owner name in the prompt (personal/owner.json).
6. **Phone CLAUDE page:** phone pages are still a stub, so it stays Core for now and hides without the module.
7. **Checks:** HS_BOOTCHECK with and without the module; HS_CLAUDEAGENT / HS_CLAUDEMUSIC with the fake client
   (HS_CLAUDE_API_FAKE) for the tools; music tools absent without music-lib.

Personal build only: THREADS and VAULT live as sections of the CLAUDE tab (switch row CLAUDE | EXPERTS | WORKFLOW | THREADS | VAULT, add-on "embed": "claudetab"); they have no sidebar tabs, and showView("threads"|"vault") opens the right section. No Core copy needed.
