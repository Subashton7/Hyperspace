// FIND (Ctrl+K or the ⌕ FIND chip): type what you're after ("fans", "phone", "journal", "blackjack") and jump
// straight there. Made for people who don't know the layout yet: every page and the main features are listed
// in plain words, with the extra words people might search for.
(() => {
  const view = (v) => () => $(`.nav[data-view="${v}"]`)?.click();
  const set = (tab) => () => { view('settings')(); setTimeout(() => $(`#set-tabs [data-st="${tab}"]`)?.click(), 50); };
  const click = (sel, v) => () => { if (v) view(v)(); setTimeout(() => $(sel)?.click(), v ? 120 : 0); };
  const scrollTo = (v, sel) => () => { view(v)(); setTimeout(() => { const el = window.hsOpsReveal ? hsOpsReveal(sel) : $(sel); if (!window.hsBoard) el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 150); }; // hsOpsReveal opens the widget; the board scrolls by itself (a second scroll hid BACK TO THE BOARD)
  const E = [
    ['OPERATIONS', 'home: live stats, mic & camera shields', 'operations nexus home dashboard overview start cpu memory gpu', view('nexus')],
    ['Mic & camera kill switches', 'OPERATIONS', 'privacy microphone webcam shield block', scrollTo('nexus', '.panel.shield')],
    ['Cooling & fans', 'OPERATIONS > HARDWARE: one-click QUIET / BALANCED / COOL / MAX, set each fan, who is in control', 'burner afterburner fan fans cooling temperature temp hot loud quiet noise nitrosense hardware control custom manual speed cpu gpu', scrollTo('afterburner', '.ab-cool')],
    ['HARDWARE', 'now inside OPERATIONS: fans, temps, power modes, USB ports and devices', 'hardware fans tab machine laptop specs', scrollTo('afterburner', '.ab-cool')],
    ['Background fan regulator', 'OPERATIONS > HYPERCORE: keeps your fan setting while HYPERSPACE is closed', 'regulator background closed task night quiet hours fan health dust', scrollTo('afterburner', '.ab-core')],
    ['Hardware settings', 'SETTINGS > HARDWARE: every hardware setting in one list', 'settings hardware fans power usb nitrosense key admin', set('hardware')],
    ['Fan curves (advanced)', 'OPERATIONS > HARDWARE: draw your own fan curve', 'curve custom fan rpm', scrollTo('afterburner', '.ab-fans')],
    ['Overheat protocol', 'OPERATIONS > HARDWARE: alarm + max fans when too hot', 'overheat alarm throttle temperature safety', scrollTo('afterburner', '.ab-heat')],
    ['Power modes & clocks', 'OPERATIONS > HARDWARE: GAMER / SILENT / ECO, GPU clocks', 'power mode performance battery eco silent gamer overclock gpu clock', scrollTo('afterburner', '.ab-modes')],
    ['Clean up RAM (vacuum)', 'OPERATIONS: frees memory', 'ram memory vacuum clean speed', scrollTo('nexus', '.on-head')],
    ['Task manager', 'OPERATIONS: what\'s running, end tasks', 'processes task manager kill end close app running entities', scrollTo('nexus', '#panel-ops-apps')],
    ['Privacy: mic & camera', 'SENSES: seal the mic or camera, see which apps used them', 'senses privacy mic microphone camera webcam listened watched', view('senses')],
    ['Accent colour', 'SETTINGS → LOOK: pick purple, cyan, pink, amber… or any colour', 'purple color colour theme accent look style violet cyan pink amber red blue', () => HS.actions.purpleToggle?.()],
    ['VISUALS', 'MUSIC > VISUALS: visuals that dance to music', 'vj visuals visualizer lights spout resolume obs wallpaper', view('vj')],
    ['Live wallpaper', 'MUSIC > VISUALS: visuals behind your desktop', 'wallpaper desktop background', view('vj')],
    ['CRATE: your music', 'rekordbox library, BPM, keys, cues', 'music library rekordbox tracks songs bpm key crate', view('crate')],
    ['Audio, media & displays', 'DECK: volume, now playing, screens', 'audio sound volume media spotify display monitor screen', () => window.showView('deck')],
    ['File router', 'auto-sort your downloads', 'router file downloads sort files organize', view('router')],
    ['NOTES', 'your encrypted notebook (OneNote replacement)', 'notes notebook onenote write diary', view('notes')],
    ['Journal entry', 'NOTES: today\'s page', 'journal diary today entry write', click('#nt-journal', 'notes')],
    ['Import OneNote', 'NOTES: bring your notebooks over', 'onenote import microsoft', click('#nt-import', 'notes')],
    ['CLAUDE', 'Claude Code in your project folders, with goals & progress', 'claude ai chat assistant code anthropic agent project coding', view('claude')],
    ['LISTS', 'your list + the De-Big-Tech quest line', 'todo to-do tasks list checklist', view('todo')],
    ['De-Big-Tech My Life', 'LISTS: quests, XP, ranks', 'quest de-big-tech degoogle privacy google microsoft apple xp level', view('todo')],
    ['USB PORTS & POWER', 'OPERATIONS > HARDWARE: every USB socket, hub and device, with speed and power', 'usb ports hub hubs power voltage volts amps watts battery type-c devices hardware', view('hardware')],
    ['Connect VPN', 'side dock: one-click CONNECT / DISCONNECT (WireGuard)', 'vpn connect proton wireguard disconnect private', () => hs.call('vpnWgInfo').then((i) => (i.profile ? hs.call(i.state === 'RUNNING' ? 'vpnWgDown' : 'vpnWgUp') : hs.call('vpnWgImport'))).then(() => toast('VPN SWITCHED')).catch((e) => toast(e.message.toUpperCase(), true))],
    ['Phone link', 'control HYPERSPACE from your phone', 'phone iphone remote qr link mobile', click('#link-btn')],
    ['Lite mode', 'turn the looks down while something heavy runs', 'lite performance slow lag fast battery', set('general')],
    ['Visual effects', 'SETTINGS → DISPLAY: rain, tunnel, glow', 'effects display background rain matrix tunnel look theme', set('display')],
    ['Startup animation', 'SETTINGS → GENERAL', 'intro startup animation boot', set('general')],
    ['NitroSense key', 'SETTINGS → GENERAL: make it open HYPERSPACE', 'nitrosense key button', set('general')],
    ['Graphics card / safe drawing', 'SETTINGS → GENERAL: UI RENDERS ON', 'gpu graphics nvidia integrated safe freeze crash', set('general')],
    ['Side dock', 'SETTINGS → SIDE DOCK', 'dock sidebar side panel widget', set('dock')],
    ['Widgets', 'add or move cards on a page', 'widgets cards customize layout', click('#widgets-btn')],
    ['About HYPERSPACE', 'SETTINGS → ABOUT', 'about version help', set('about')],
    // (the White Rabbit's two entries now come from modules/fun/settings.js through hsModules.find)
  ];
  // ---------------- the search engine (shared by FIND and the Ctrl+Space assistant) ----------------
  // window.hsSearch.query("deap scan") -> [{ t, h, run, score }]. Three sources, merged:
  //  1. the hand-written entries above (plain words + extra words people might type),
  //  2. FIND_EXTRA / add-on entries (hsModules.find),
  //  3. an automatic read of the real page: every sidebar tab, every heading, SETTINGS tab and panel, OPERATIONS drawer,
  //     BUDGET part. New pages and sections show up without anyone listing them.
  // Matching forgives typos, partial words ("deep sc"), joined words ("deepscan"), plurals and synonyms ("graphics card" = GPU).
  const STOP = new Set(['the', 'a', 'an', 'my', 'to', 'of', 'for', 'in', 'on', 'and', 'open', 'go', 'show', 'me', 'find', 'page', 'tab', 'where', 'is', 'how', 'do', 'i', 'what', 'with', 'it', 'at', 'all', 'or', 'goes', 'go', 'does', 'can', 'you', 'get', 'need', 'want', 'please']);
  const SYN = [
    'fan fans cooling cooler airflow blower rpm', 'cpu processor chip core cores', 'gpu graphics nvidia geforce rtx video card', 'ram memory', 'mic microphone audio-in', 'camera webcam cam',
    'settings options preferences prefs config configure setup', 'todo todos task tasks checklist list lists', 'budget money spend spending finance finances expense expenses bills cash wishlist',
    'phone mobile iphone android remote qr', 'scan diagnose diagnostic analyse analyze inspect xray', 'route routing routed map assigned', 'temp temps temperature heat hot thermal thermals overheat overheating warm',
    'loud noisy noise quiet silent', 'music songs song tracks track library crate', 'notes note notebook journal diary', 'dj decks rekordbox', 'vj visuals visualizer', 'wallpaper background',
    'update upgrade version', 'game games gaming play', 'password passwords vault secret', 'usb ports port', 'colour color theme accent look style', 'backup restore export import',
    'battery power watts volts', 'slow lag laggy freeze stutter performance fast', 'network wifi internet', 'files file folder folders downloads', 'screen display monitor',
  ].map((g) => g.split(' '));
  const SYNOF = new Map();
  SYN.forEach((g, i) => g.forEach((w) => { if (!SYNOF.has(w)) SYNOF.set(w, []); SYNOF.get(w).push(i); }));
  const norm = (s) => String(s == null ? '' : s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const toks = (s) => norm(s).split(' ').filter(Boolean);
  const stem = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
  function dl(a, b) { // edit distance where swapping two neighbouring letters costs 1 ("scna" -> "scan")
    const n = a.length, m = b.length; if (!n) return m; if (!m) return n;
    const d = []; for (let i = 0; i <= n; i++) { d[i] = [i]; } for (let j = 1; j <= m; j++) d[0][j] = j;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[n][m];
  }
  // how well does one typed word match one word of an entry? 0..1
  function wordScore(qw, tw) {
    if (qw === tw) return 1;
    const qs = stem(qw), ts = stem(tw);
    if (qs === ts) return 0.95;
    if (qw.length >= 2 && tw.startsWith(qw)) return 0.9 - Math.min(0.2, (tw.length - qw.length) * 0.02);
    if (qw.length >= 3 && tw.includes(qw)) return 0.6;
    if (tw.length >= 4 && qw.startsWith(tw) && qw.length - tw.length <= 3) return 0.6; // "fanning" ~ "fan" is too loose, "fansx" ok
    if (qw.length >= 3 && tw.length >= (qw.length === 3 ? 4 : 3) && qw[0] === tw[0]) {
      const lim = qw.length <= 5 ? 1 : 2, d = dl(qw, tw);
      if (d <= lim) return 0.62 - 0.1 * (d - 1);
      const p = tw.slice(0, qw.length); if (qw.length >= 4 && p.length === qw.length && dl(qw, p) <= (qw.length <= 5 ? 1 : 2)) return 0.5; // typo while still typing
    }
    const sa = SYNOF.get(qw) || SYNOF.get(qs);
    if (sa && sa.some((i) => SYN[i].includes(tw) || SYN[i].includes(ts))) return 0.7;
    return 0;
  }
  // entry = { t, h, k, ... } -> prepared word lists once
  function prep(e) {
    e._t = toks(e.t); e._h = toks(e.h); e._k = toks(e.k);
    e._tj = e._t.join(''); // "deepscan" matches "DEEP SCAN"
    return e;
  }
  function scoreEntry(e, qt, qraw) {
    if (!e._t) prep(e);
    const words = qt.filter((w) => !STOP.has(w)); const use = words.length ? words : qt; if (!use.length) return 0;
    let sum = 0, inTitle = 0, miss = use.length >= 3 ? Math.floor(use.length / 3) : 0;
    for (const qw of use) {
      let best = 0, tBest = 0;
      for (const w of e._t) { const s = wordScore(qw, w); if (s > tBest) tBest = s; }
      best = tBest;
      for (const w of e._k) { const s = wordScore(qw, w) * 0.72; if (s > best) best = s; }
      for (const w of e._h) { const s = wordScore(qw, w) * 0.5; if (s > best) best = s; }
      if (best < 0.3) { if (miss-- > 0) continue; return 0; }
      if (tBest >= 0.6) inTitle++;
      sum += best;
    }
    let sc = sum / use.length;
    const j = use.join('');
    if (j.length >= 4 && (e._tj.includes(j) || j.includes(e._tj) && e._tj.length >= 4)) sc = Math.max(sc, 0.85); // joined / split words
    if (e._t.join(' ').startsWith(use.join(' '))) sc += 0.4; else if (e._t.join(' ').includes(use.join(' '))) sc += 0.2;
    if (inTitle === use.length) sc += 0.15;
    sc -= Math.min(0.1, e._t.length * 0.01); // shorter titles first
    return sc + (e.bonus || 0);
  }

  // ---- the automatic part: read the live page
  const clean = (el) => { const c = el.cloneNode(true); c.querySelectorAll('.hint, .right, .glyph, em, small, button, input, select, svg, i, .grow, [data-no-index]').forEach((n) => n.remove()); return (c.textContent || '').replace(/\s+/g, ' ').trim(); };
  const navName = (v) => { const n = $(`.nav[data-view="${v}"]`); if (!n) return v.toUpperCase(); const t = (n.getAttribute('title') || '').split(':')[0].trim(); return t && t.length <= 24 ? t.toUpperCase() : (n.textContent || v).trim().toUpperCase(); };
  const HEAD = 'h1, h2, h3, h4, .panel-head, .set-l, legend, .dp-title b, .od-btn, .bz-part, .bz-tab, .dj-h, .td-kicker';
  const flash = (el) => { try { el.classList.add('fd-flash'); setTimeout(() => el.classList.remove('fd-flash'), 2200); } catch {} };
  if (!document.getElementById('fd-flash-css')) { const st = document.createElement('style'); st.id = 'fd-flash-css'; st.textContent = '.fd-flash { outline: 2px solid var(--g, #00ff6e) !important; outline-offset: 4px; box-shadow: 0 0 22px var(--g, #00ff6e) !important; transition: box-shadow .3s; }'; document.head.appendChild(st); }
  function reveal(v, text) { // go to the page, find the heading again by its words, open what hides it, scroll, flash
    view(v)();
    const tryFind = (n) => {
      const root = $(`#view-${v}`); if (!root) return;
      const el = [...root.querySelectorAll(HEAD)].find((h) => clean(h).toLowerCase() === text.toLowerCase());
      if (!el) return n < 5 ? setTimeout(() => tryFind(n + 1), 200) : undefined;
      const pg = el.closest('.set-page'); if (pg && pg.dataset.page) $(`#set-tabs [data-st="${pg.dataset.page}"]`)?.click();
      if (el.matches('.od-btn') && el.getAttribute('aria-expanded') !== 'true') el.click();
      else if (el.matches('.bz-part, .bz-tab')) el.click();
      else window.hsOpsReveal?.(el);
      setTimeout(() => { try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {} flash(el); }, 120);
    };
    setTimeout(() => tryFind(0), v === 'settings' ? 80 : 150);
  }
  let scanned = [], scanT = 0;
  function scanPage(force) {
    if (!force && Date.now() - scanT < 8000) return scanned;
    scanT = Date.now(); const out = [], seen = new Set();
    const add = (t, h, v, k) => { const key = norm(t) + '|' + v; if (!t || t.length < 3 || t.length > 50 || /^[\d\s%.:/-]+$/.test(t) || seen.has(key)) return; seen.add(key); out.push({ t, h, k: k || '', auto: true, run: () => reveal(v, t) }); };
    try {
      document.querySelectorAll('.nav[data-view]').forEach((n) => {
        if (n.classList.contains('sealed')) return;
        const v = n.dataset.view, tt = (n.getAttribute('title') || '');
        if (/just redirects|redirect/i.test(tt)) return;
        const label = (n.textContent || '').trim().replace(/\s+/g, ' ') || v.toUpperCase();
        seen.add(norm(label) + '|' + v);
        out.push({ t: label.toUpperCase(), h: (tt.split(':').slice(1).join(':').trim() || 'page').slice(0, 110), k: `${v} tab page`, auto: true, bonus: 0.05, run: view(v) });
      });
      document.querySelectorAll('section.view[id^="view-"]').forEach((root) => {
        const v = root.id.slice(5), name = navName(v);
        root.querySelectorAll(HEAD).forEach((h) => {
          const t = clean(h); if (!t) return;
          let hint = name; const pg = h.closest('.set-page');
          if (pg && pg.dataset.page) hint = `SETTINGS > ${(($(`#set-tabs [data-st="${pg.dataset.page}"]`) || {}).textContent || pg.dataset.page).toUpperCase()}`;
          const em = h.matches('.od-btn, .bz-part') ? (h.querySelector('em, small')?.textContent || '').trim() : '';
          add(t, em ? `${hint}: ${em}` : hint, v, em);
        });
      });
      document.querySelectorAll('#set-tabs [data-st]').forEach((b) => { const t = (b.textContent || '').trim(); if (t) { const st = b.dataset.st; seen.add(norm(t) + '|settings'); out.push({ t: `Settings: ${t}`, h: 'SETTINGS tab', k: 'settings ' + st, auto: true, run: set(st) }); } });
    } catch {}
    scanned = out; return out;
  }

  // ---- extra hand-written entries for things the page scan cannot see (they only appear after you open them)
  const budget = (id) => () => { view('budget')(); setTimeout(() => $(`[data-act="tab"][data-id="${id}"]`)?.click(), 400); };
  const deepScan = (then) => () => { view('nexus')(); setTimeout(() => { const d = window.hsOpsReveal ? hsOpsReveal('#deep') : $('#deep'); if (d) { try { d.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch {} flash(d.querySelector('.dp-head') || d); } if (then) setTimeout(then, 350); }, 220); };
  const phone = () => $('#link-btn')?.click();
  const X = (t, h, k, run, o) => Object.assign({ t, h, k, run }, o || {});
  const EXTRA = [
    X('DEEP SCAN', 'OPERATIONS (bottom): why it is loud, what is on the graphics card, where every byte of RAM went', 'deep scan deepscan diagnose why loud fans gpu vram ram hogs processes analyse analyze x-ray second screen', deepScan(), { bonus: 0.2 }),
    X('Deep Scan on a second screen', 'DEEP SCAN: pop it onto your other monitor while you game', 'second screen monitor pop out window gaming overlay deep scan', deepScan(() => $('#dp-pop')?.click())),
    X('Routing map: what goes to CPU or GPU and why', 'DEEP SCAN: which chip does which job', 'routing map route cpu gpu chip assigned why which processor decides offload', deepScan(() => window.hsRouteMap?.open()), { ok: () => !!window.hsRouteMap, bonus: 0.2 }),
    X('CHIP MAP', 'OPERATIONS: the layout of your processor and graphics chip', 'chip map chipmap cpu gpu die cores layout silicon', () => scrollTo('nexus', '#chipmap, .chipmap, [data-chipmap]')(), { ok: () => !!$('#chipmap, .chipmap, [data-chipmap]') }),
    X('Why is my PC loud?', 'DEEP SCAN: finds what is making the fans spin', 'loud noisy noise fans spinning hot why what is using cpu', deepScan()),
    X('What is using my graphics card?', 'DEEP SCAN > graphics memory (VRAM)', 'vram gpu graphics card memory hogs what is using', deepScan()),
    X('Where did my RAM go?', 'DEEP SCAN: memory breakdown, and FREE UP RAM', 'ram memory used full leak where went free up clean', deepScan()),
    X('BUDGET', 'the plan month by month, spending log, wish list', 'budget money finance spending bills wishlist', view('budget'), { ok: () => !!$('.nav[data-view="budget"]') }),
    X('BUDGET: This month', 'BUDGET > MONTHLY BUDGET: what is left to spend this month', 'budget month this month left remaining spend plan', budget('month'), { ok: () => !!$('.nav[data-view="budget"]') }),
    X('BUDGET: Categories & caps', 'BUDGET > MONTHLY BUDGET > CATEGORIES: how much each category may use', 'budget categories caps limit per month plan groceries', budget('plan'), { ok: () => !!$('.nav[data-view="budget"]') }),
    X('BUDGET: Bills', 'BUDGET > MONTHLY BUDGET > BILLS: what is due and paid', 'budget bills due paid rent subscriptions recurring', budget('bills'), { ok: () => !!$('.nav[data-view="budget"]') }),
    X('BUDGET: Graphs', 'BUDGET > MONTHLY BUDGET > GRAPHS', 'budget graphs charts spending over time', budget('views'), { ok: () => !!$('.nav[data-view="budget"]') }),
    X('BUDGET: I just spent…', 'BUDGET > SPENT: log a purchase', 'budget spent log purchase expense receipt quick add i just spent', budget('spent'), { ok: () => !!$('.nav[data-view="budget"]') }),
    X('BUDGET: Wish list', 'BUDGET > WISH LIST: areas of life and bigger buys', 'budget wish list wishlist want buy save for areas', budget('wishcats'), { ok: () => !!$('.nav[data-view="budget"]') }),
    X('BUDGET: Wish list by year', 'BUDGET > WISH LIST > BY YEAR', 'budget wish list year planned someday', budget('wishyear'), { ok: () => !!$('.nav[data-view="budget"]') }),
    X('BUDGET: The year', 'BUDGET > THE YEAR: monthly and wish list together', 'budget year yearly annual overview', budget('year'), { ok: () => !!$('.nav[data-view="budget"]') }),
    X('BUDGET: Setup', 'BUDGET > SETUP: income, how much you can spend a month', 'budget setup income per month settings', budget('setup'), { ok: () => !!$('.nav[data-view="budget"]') }),
    X('Tidy up list categories', 'LISTS > TIDY UP CATEGORIES: remove ones you did not make', 'lists categories tidy clean delete remove rename extra', () => { view('todo')(); setTimeout(() => $('#td-manage')?.click(), 300); }),
    X('New list category', 'LISTS: press + next to the categories', 'lists new category add create', () => { view('todo')(); setTimeout(() => $('#td-newcat')?.click(), 300); }),
    X('Phone: your lists and daily habits', 'PHONE: tick things off, add to-dos, from your phone', 'phone lists todo daily habits tick add category mobile', phone),
    X('Phone: budget (This Month)', 'PHONE > BUDGET: what is left, log what you spent', 'phone budget this month spent log mobile', phone),
    X('Phone: remote buttons', 'PHONE: music, volume, fans and VISUALS buttons from the couch', 'phone remote buttons volume music fans vj mobile control', phone),
    X('Phone: send files', 'PHONE: send photos and files between phone and laptop', 'phone send files photos transfer inbox jobs mobile', phone),
    X('Pair a new phone', 'press LINK to show the QR code', 'phone pair qr code link connect new mobile', phone),
  ];
  let curatedCache = null;
  function allEntries(forceScan) {
    const cur = [];
    for (const e of E) cur.push({ t: e[0], h: e[1], k: e[2], run: e[3], cur: true });
    for (const e of (window.FIND_EXTRA || [])) cur.push({ t: e[0], h: e[1], k: e[2], run: e[3], cur: true });
    for (const e of (window.hsModules?.findEntries() || [])) if (!e[4] || e[4]()) cur.push({ t: e[0], h: e[1], k: e[2], run: e[3], cur: true });
    for (const e of EXTRA) if (!e.ok || e.ok()) cur.push(Object.assign({ cur: true }, e));
    const have = new Set(cur.map((e) => norm(e.t)));
    const auto = scanPage(forceScan).filter((e) => !have.has(norm(e.t)));
    return cur.concat(auto);
  }
  function query(q, n = 8) {
    const qt = toks(q); if (!qt.length) return [];
    const rows = [];
    for (const e of allEntries()) { const s = scoreEntry(e, qt, q); if (s >= 0.3) rows.push({ t: e.t, h: e.h, run: e.run, score: s + (e.cur ? 0.03 : 0) }); }
    rows.sort((a, b) => b.score - a.score);
    const seen = new Set(), out = [];
    for (const r of rows) { const k = norm(r.t); if (seen.has(k)) continue; seen.add(k); out.push(r); if (out.length >= n) break; }
    return out;
  }
  window.hsSearch = { query, entries: () => allEntries(true), rescan: () => scanPage(true) };
  let box = null, sel = 0, hits = [];
  function draw() {
    const q = box.querySelector('input').value.trim(); if (!q) window.hsSearch.rescan();
    hits = q ? window.hsSearch.query(q, 8).map((r) => [r.t, r.h, '', r.run]) : E.slice(0, 7);
    // and always: look for the words inside your own stuff
    if (q) {
      const fill = (v, sel) => () => { view(v)(); setTimeout(() => { const i = $(sel); if (i) { i.value = q; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); } }, 250); };
      hits.push([`Search your music for “${q}”`, 'CRATE: tracks, artists, genres', '', fill('crate', '#cr-search')]);
      hits.push([`Search your notes for “${q}”`, 'NOTES: every page (unlock first)', '', fill('notes', '#nt-q')]);
    }
    sel = Math.min(sel, Math.max(0, hits.length - 1));
    box.querySelector('.fd-list').innerHTML = hits.length ? hits.map((e, k) => `<div class="fd-row ${k === sel ? 'on' : ''}" data-k="${k}"><b>${e[0]}</b><span>${e[1]}</span></div>`).join('') : '<div class="fd-none">Type what you want, like "fans", "phone" or a song name.</div>';
    box.querySelectorAll('.fd-row').forEach((r) => r.addEventListener('click', () => go(+r.dataset.k)));
  }
  function go(k) { const e = hits[k]; close(); if (e) e[3](); }
  function open() {
    if (box?.isConnected) return; // (a box removed some other way counts as closed)
    box = document.createElement('div');
    box.className = 'fd-wrap';
    box.innerHTML = '<div class="fd panel"><input placeholder="what are you looking for? (fans, phone, journal, blackjack…)" spellcheck="false"><div class="fd-list"></div><div class="fd-tip">↑↓ to pick · Enter to go · Esc to close · Ctrl+F opens this anywhere</div></div>';
    document.body.appendChild(box);
    const inp = box.querySelector('input');
    inp.addEventListener('input', () => { sel = 0; draw(); });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { sel = Math.min(hits.length - 1, sel + 1); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
      else if (e.key === 'Enter') go(sel);
      else if (e.key === 'Escape') close();
    });
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    draw(); inp.focus();
  }
  function close() { box?.remove(); box = null; }
  $('#find-btn')?.addEventListener('click', open);
  // Ctrl+F (what everyone tries first) and Ctrl+K both open FIND, from any page
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && ['k', 'f'].includes(e.key.toLowerCase())) { e.preventDefault(); box?.isConnected ? close() : open(); } }, true);
  window.FIND = { open };
})();
