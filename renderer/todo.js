// LISTS: a personal to-do list in colour-coded categories. The quest line "DE-BIG-TECH MY LIFE": stages from quick wins to running
// your own cloud, every quest rated for difficulty and impact, with XP, ranks, badges and a live percentage.
// Progress is saved in todo.json next to the app's settings (it holds checkmarks, nothing private).
(() => {
  const view = $('#view-todo');
  if (!view) return;
  // the list draws into #td-main; #td-addons below it is a slot that private add-ons (personal/) may fill and that the
  // list never redraws (an iframe there would reload on every redraw). Empty slot = nothing shows.
  const root = document.createElement('div'); root.id = 'td-main';
  const slot = document.createElement('div'); slot.id = 'td-addons';
  view.append(root, slot);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------------- the quest line ----------------
  // d = difficulty 1-5 (how hard / how long), i = impact 1-5 (how much big tech it actually cuts out)
  const STAGES = [
    { n: 1, name: 'QUICK WINS', sub: 'minutes each · big effect for almost no effort' },
    { n: 2, name: 'MOVE YOUR STUFF', sub: 'an afternoon each · get your data out' },
    { n: 3, name: 'LOCK IT DOWN', sub: 'make what you own private and safe' },
    { n: 4, name: 'YOUR OWN CLOUD', sub: 'the home server replaces their servers' },
    { n: 5, name: 'ENDGAME', sub: 'the hard, life-changing ones' },
  ];
  const Q = [
    // stage 1
    { id: 'browser', need: 'brave', s: 1, d: 1, i: 4, t: '5 min', name: 'Make Brave your default browser', why: 'Your browser sees everything you do online. Brave blocks trackers and ads out of the box.', spot: 'Brave is installed and you use it already: tick this if it\'s also the default on the laptop and phone.',
      steps: ['Laptop: Settings → Apps → Default apps → Brave → Set default', 'iPhone: Settings → Apps → Default Apps → Browser App → Brave', 'Move your bookmarks over (Brave: Settings → Import bookmarks)'] },
    { id: 'search', s: 1, d: 1, i: 4, t: '5 min', name: 'Search without Google or Bing', why: 'Search history is one of the most personal things they keep on you.',
      steps: ['In Brave: Settings → Search engine → Brave Search (or DuckDuckGo / Startpage)', 'Same on the iPhone in Brave', 'If you still use Safari: Settings → Apps → Safari → Search Engine → DuckDuckGo'] },
    { id: 'vpn', need: 'protonvpn', s: 1, d: 1, i: 3, t: '5 min', name: 'Run a no-logs VPN (Proton VPN)', why: 'Hides what you do from your internet provider and public Wi-Fi.', spot: 'HYPERSPACE sees Proton VPN on this computer.',
      steps: ['Proton VPN on the laptop: turn on "Start on boot" and the kill switch', 'Proton VPN on the iPhone, set to always-on'] },
    { id: 'signal', need: 'signal', s: 1, d: 2, i: 4, t: '1 hour', name: 'Move your close chats to Signal', why: 'End-to-end encrypted and run by a non-profit: nobody can read or sell your messages.', spot: 'Signal is installed on this computer.',
      steps: ['Signal on your phone and laptop', 'Get your 5 most-messaged people on it', 'Make a group chat for your crew / gigs'] },
    { id: 'passwords', s: 1, d: 2, i: 5, t: '1 hour', name: 'Passwords out of Google / Apple / Microsoft', why: 'Whoever holds your passwords holds every account. Proton Pass or Bitwarden are independent.', help: 'proton-pass',
      steps: ['Export saved passwords from Chrome / Edge / iCloud Keychain', 'Import them into Proton Pass', 'Delete them from the browser and turn off "offer to save passwords"', 'Proton Pass on the iPhone: Settings → General → AutoFill & Passwords'] },
    { id: 'winprivacy', s: 1, d: 1, i: 3, t: '15 min', name: 'Turn off Windows ads and tracking', why: 'Windows sends a stream of usage data to Microsoft and shows ads in Start.',
      steps: ['Settings → Privacy & security → General: turn everything off', 'Privacy & security → Diagnostics & feedback: required data only, tailored experiences off', 'Privacy & security → Search permissions: cloud content search off', 'Personalization → Start: recommendations and tips off', 'Personalization → Lock screen: "fun facts, tips" off'] },
    { id: 'iphone', s: 1, d: 1, i: 3, t: '15 min', name: 'Tighten the iPhone\'s privacy', why: 'Apps track you across each other unless you say no.',
      steps: ['Settings → Privacy & Security → Tracking: "Allow apps to request" off', 'Location Services: set each app to "While Using" or Never', 'Privacy & Security → Analytics & Improvements: all off', 'Privacy & Security → Apple Advertising: Personalized Ads off'] },
    { id: 'bloat', s: 1, d: 1, i: 2, t: '15 min', name: 'Uninstall big-tech apps you don\'t use', why: 'Fewer apps phoning home, more space and memory.',
      steps: ['Settings → Apps → Installed apps', 'Remove: Microsoft Teams (personal), Clipchamp, News, Microsoft To Do, anything else you never open', 'Chrome too, once Brave has your bookmarks'] },
    // stage 2
    { id: 'onedrive', need: 'fromonedrive', s: 2, d: 2, i: 5, t: '2 hours', name: 'Get your files out of OneDrive', why: 'Your documents shouldn\'t live on Microsoft\'s servers by default.', spot: 'There\'s a "From OneDrive" folder in Documents: looks like you\'ve started.',
      steps: ['Copy everything onto the laptop', 'Check nothing is missing (open a few folders)', 'Settings → Accounts → (OneDrive) → Unlink this PC', 'Uninstall OneDrive'], pre: [0] },
    { id: 'onenote', s: 2, d: 2, i: 5, t: '30 min', name: 'Replace OneNote with HYPERSPACE NOTES', why: 'Your journal belongs on your own drives, encrypted with a password only you know.', help: 'notes',
      steps: ['Open NOTES and make your master password', 'Write your recovery key on paper', 'IMPORT ONENOTE', 'Add the SSD as a copy', 'Spot-check a few journal pages, then stop using OneNote'] },
    { id: 'music', s: 2, d: 2, i: 4, t: '1 hour', name: 'Back up your music library to the SSD', why: 'Your tracks, crates and cue points are your livelihood: keep them on hardware you own.',
      steps: ['Copy your music folders to the SSD', 'rekordbox: File → Library → Backup Library, save it to the SSD', 'Repeat after big download sessions'] },
    { id: 'email', s: 2, d: 4, i: 5, t: 'a few weeks, bit by bit', name: 'Make Proton Mail your main email', why: 'Email is the key to every account. Proton can\'t read yours; Gmail and Outlook scan it.',
      steps: ['Gmail / Outlook: forward everything to Proton Mail', 'Tell your contacts and bookings people your new address', 'Change the login email on each account (bank, SoundCloud, Beatport, stores…) one at a time', 'After a few quiet months, stop the forwarding'] },
    { id: 'calendar', s: 2, d: 2, i: 3, t: '1 hour', name: 'Calendar and contacts to Proton', why: 'Your gig schedule and contacts say a lot about you.',
      steps: ['Export your calendar (.ics) and contacts (.vcf) from Google / Outlook', 'Import them into Proton Calendar and Proton Contacts', 'Add Proton Calendar on the iPhone'] },
    { id: 'photos', s: 2, d: 3, i: 5, t: 'an evening + downloads', name: 'Get your photos out of Google Photos / iCloud', why: 'Photos are the biggest pile of personal data most people have in the cloud.',
      steps: ['Google: takeout.google.com → only Google Photos → export', 'iCloud: privacy.apple.com → request a copy of your photos', 'Unzip onto the laptop and copy to the SSD', 'Later: Immich on the home server (stage 4)'] },
    { id: 'office', s: 2, d: 2, i: 3, t: '30 min', name: 'LibreOffice instead of Word, Excel and PowerPoint', why: 'Free, open-source, opens your existing files, no account.',
      steps: ['Install LibreOffice (libreoffice.org)', 'Open a few of your documents to check they look right', 'Make it the default for .docx / .xlsx / .pptx'] },
    { id: 'twofa', s: 2, d: 2, i: 4, t: '1 hour', name: 'Move your 2-step codes off Google / Microsoft Authenticator', why: 'If those apps lock you out, so does every account behind them.',
      steps: ['Install Ente Auth (open-source) or use Proton Pass\'s built-in codes', 'For each account: Security settings → set up the authenticator again with the new app', 'Write each site\'s backup codes on paper', 'Delete the old authenticator only when everything is moved'] },
    { id: 'youtube', s: 2, d: 1, i: 2, t: '10 min', name: 'Watch YouTube without the tracking', why: 'No account, no watch-history profile, no ads.',
      steps: ['Laptop: FreeTube (freetubeapp.io), import your subscriptions', 'iPhone: watch YouTube in Brave instead of the app'] },
    { id: 'maps', s: 2, d: 1, i: 2, t: '10 min', name: 'Maps without Google: Organic Maps', why: 'Works offline, no location history sent anywhere.',
      steps: ['Install Organic Maps on the iPhone', 'Download your city\'s map for offline use'] },
    // stage 3
    { id: 'diskenc', s: 3, d: 3, i: 5, t: '1 hour', name: 'Encrypt the laptop\'s drive', why: 'If the laptop is lost or stolen, nothing on it can be read.',
      steps: ['Settings → Privacy & security → Device encryption → On (if it\'s listed)', 'Not listed? VeraCrypt (veracrypt.fr) can encrypt the whole drive', 'Keep the recovery key on paper, NOT only in your Microsoft account'] },
    { id: 'ssdenc', s: 3, d: 3, i: 4, t: '1 hour + copying', name: 'Encrypt the backup SSD', why: 'A portable SSD is easy to lose. HYPERSPACE NOTES is already encrypted; this covers everything else on it.',
      steps: ['VeraCrypt: make an encrypted container (or encrypt the whole drive)', 'Move your backups into it', 'Test opening it on the laptop'] },
    { id: 'domain', s: 3, d: 3, i: 4, t: '1 hour', name: 'Your own email address (e.g. you@yourname.com)', why: 'Own your address: you can switch email providers forever without telling anyone. Looks pro for bookings too.',
      steps: ['Buy the domain (an independent registrar like Porkbun or Namecheap)', 'Add it to Proton Mail (needs a paid plan)', 'Use it for new accounts and bookings'] },
    { id: 'localacct', s: 3, d: 3, i: 4, t: '30 min', name: 'Sign in to Windows with a local account', why: 'A Microsoft account ties your Windows login, settings and activity to Microsoft.',
      steps: ['First: OneDrive unlinked and Store purchases sorted', 'Settings → Accounts → Your info → "Sign in with a local account instead"', 'Pick a strong password'] },
    { id: 'dns', s: 3, d: 2, i: 3, t: '20 min', name: 'Private DNS for the whole house', why: 'Every website lookup goes through DNS; your provider logs it unless you change it.',
      steps: ['Router settings → DNS → Quad9: 9.9.9.9 and 149.112.112.112', 'Or NextDNS for blocking trackers on every device'] },
    { id: 'accounts', s: 3, d: 3, i: 3, t: 'an evening', name: 'Close the accounts you don\'t use', why: 'Every forgotten account is a leak waiting to happen.',
      steps: ['Go through your password manager list', 'Delete accounts you don\'t need (justdeleteme.xyz shows how for each site)', 'Remove them from the password manager'] },
    // stage 4
    { id: 'server', s: 4, d: 2, i: 3, t: 'research + order', name: 'Pick your home server hardware', why: 'A small quiet box at home that holds your files, photos and notes.',
      steps: ['A used mini PC (Lenovo / Dell / HP "tiny") with 16 GB RAM is plenty', 'Two drives, so one can fail without losing anything', 'Or start with an old laptop to learn'] },
    { id: 'serveros', s: 4, d: 4, i: 4, t: 'a weekend', name: 'Install the server\'s system', why: 'Free, open-source systems made for exactly this.',
      steps: ['TrueNAS SCALE (point-and-click NAS) or Debian / Ubuntu Server', 'Set up two drives mirrored', 'Share a folder on your home network'] },
    { id: 'syncthing', s: 4, d: 3, i: 5, t: '1 hour', name: 'Sync the laptop with the server (Syncthing)', why: 'Your own Dropbox / OneDrive: files copy between your devices directly, no company in the middle.',
      steps: ['Syncthing on the laptop and the server', 'Share Documents, your music and From OneDrive', 'Optional: Möbius Sync on the iPhone'] },
    { id: 'notesmirror', s: 4, d: 1, i: 4, t: '5 min', name: 'Add the server as a NOTES copy', why: 'Your journal on a third device: laptop, SSD and home.', help: 'notes',
      steps: ['NOTES → ⚙ VAULT → CHOOSE A FOLDER → the server share', 'Check it shows ✓ in the copies bar'] },
    { id: 'immich', s: 4, d: 4, i: 5, t: 'an evening', name: 'Immich: your own Google Photos', why: 'Auto-backs up the iPhone camera roll to your server, with face search and albums.',
      steps: ['Install Immich on the server', 'Immich app on the iPhone, turn on backup', 'Import the Google / iCloud export from stage 2'] },
    { id: 'remote', s: 4, d: 4, i: 4, t: 'an evening', name: 'Reach home from anywhere (WireGuard)', why: 'Your files and notes from the road, without opening your home to the internet.',
      steps: ['WireGuard on the server (or Headscale / Tailscale)', 'WireGuard on the iPhone and laptop', 'Test from mobile data'] },
    { id: 'backups', s: 4, d: 4, i: 5, t: 'an evening', name: 'Real backups: 3-2-1', why: '3 copies, on 2 kinds of storage, 1 away from home. The rule that saves people.',
      steps: ['Laptop + server + SSD = 3 copies', 'Automate it (restic or Borg on the server)', 'Keep the SSD at family / a friend\'s, swap it monthly'] },
    // stage 5
    { id: 'hostages', s: 5, d: 1, i: 3, t: '20 min', name: 'List your "hostage" apps', why: 'Know exactly what still keeps you on Windows, Apple or Google, and what could replace each one.',
      steps: ['Write the list in NOTES (rekordbox, Serato, Resolume, iCloud for the iPhone, games…)', 'Next to each: an open alternative, or "keep for now"'] },
    { id: 'linux', s: 5, d: 5, i: 5, t: 'a weekend', name: 'Try Linux (dual boot Linux Mint)', why: 'The biggest single step away from Microsoft. Dual boot keeps Windows for the apps that need it.',
      steps: ['Back up everything first (stage 4)', 'Make a Linux Mint USB stick and try it live', 'Install alongside Windows', 'Use Linux for everyday things; boot Windows for DJ software'] },
    { id: 'phone', s: 5, d: 5, i: 5, t: 'when the iPhone is due', name: 'A de-Googled phone (GrapheneOS)', why: 'A phone with no Google or Apple services at all. It runs on Pixel hardware but without Google\'s software.',
      steps: ['When it\'s time for a new phone: a Pixel', 'Install GrapheneOS (grapheneos.org, web installer)', 'Your apps: Signal, Proton, Organic Maps, Immich…'] },
    { id: 'ownsearch', need: 'searxng', s: 5, d: 3, i: 2, t: 'an evening', name: 'Your own private search (SearXNG)', why: 'A search engine on your server that asks many engines for you, without profiling.', spot: 'There\'s a searxng-master folder on your desktop: you may have started this.',
      steps: ['Run SearXNG on the home server (Docker)', 'Set it as Brave\'s search engine'] },
  ];
  const XP = (q) => q.d * 10 + q.i * 15;
  const TOTAL = Q.reduce((a, q) => a + XP(q), 0);
  const RANKS = [
    { at: 0, name: 'DATA SERF', line: 'They know everything. Time to change that.' },
    { at: 0.1, name: 'GLITCH IN THE FEED', line: 'The algorithm just lost track of you for a second.' },
    { at: 0.25, name: 'SIGNAL RUNNER', line: 'Your messages, your passwords, your rules.' },
    { at: 0.45, name: 'OFF-GRID OPERATOR', line: 'Your data lives on hardware you own.' },
    { at: 0.7, name: 'SOVEREIGN NODE', line: 'You run your own cloud now.' },
    { at: 1, name: 'GHOST IN THE MACHINE', line: 'Fully de-big-teched. Legend.' },
  ];
  const BADGES = [
    { id: 'first', name: 'FIRST BREAKOUT', how: 'finish any quest', test: (d) => d.length >= 1 },
    { id: 'quick', name: 'QUICK DRAW', how: 'clear every quick win', test: () => stageDone(1) },
    { id: 'heavy', name: 'HEAVY HITTER', how: '5 impact-5 quests', test: (d) => d.filter((q) => q.i === 5).length >= 5 },
    { id: 'mover', name: 'DATA EXODUS', how: 'clear MOVE YOUR STUFF', test: () => stageDone(2) },
    { id: 'vault', name: 'VAULT KEEPER', how: 'clear LOCK IT DOWN', test: () => stageDone(3) },
    { id: 'cloud', name: 'CLOUD BREAKER', how: 'clear YOUR OWN CLOUD', test: () => stageDone(4) },
    { id: 'days', name: 'COMMITTED', how: 'finish quests on 5 different days', test: () => new Set(Object.values(st.quests).filter((x) => x.done).map((x) => new Date(x.at).toDateString())).size >= 5 },
    { id: 'half', name: 'HALFWAY THERE', how: 'reach 50%', test: () => pct() >= 50 },
    { id: 'boss', name: 'BOSS FIGHT', how: 'finish a difficulty-5 quest', test: (d) => d.some((q) => q.d === 5) },
    { id: 'ghost', name: 'GHOST', how: 'reach 100%', test: () => pct() >= 100 },
  ];

  // ---------------- state ----------------
  let st = { quests: {}, tasks: [], badges: {}, rank: 0, sort: 'stage', hideDone: false, open: {}, cats: [], tcat: 'all', tcol: {}, daily: [] };
  let saveWarned = 0;
  const save = () => call('todoSave', st).catch((e) => { if (Date.now() - saveWarned > 4000) { saveWarned = Date.now(); try { toast('COULD NOT SAVE YOUR LISTS: ' + String((e && e.message) || e).slice(0, 80).toUpperCase(), true); } catch {} } });
  const done = () => Q.filter((q) => st.quests[q.id]?.done);
  const xp = () => done().reduce((a, q) => a + XP(q), 0);
  const pct = () => Math.round((xp() / TOTAL) * 100);
  const stageDone = (n) => Q.filter((q) => q.s === n).every((q) => st.quests[q.id]?.done);
  const rankAt = (p) => RANKS.reduce((r, x, k) => (p / 100 >= x.at ? k : r), 0);
  const value = (q) => q.i / q.d;
  const dots = (n, ch, cls) => `<span class="td-dots ${cls}">${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= n ? 'on' : ''}">${ch}</i>`).join('')}</span>`;

  function nextMove() {
    const open = Q.filter((q) => !st.quests[q.id]?.done);
    if (!open.length) return null;
    const lowest = Math.min(...open.map((q) => q.s));
    return open.filter((q) => q.s <= lowest + 1).sort((a, b) => value(b) - value(a) || a.s - b.s)[0];
  }

  // ---------------- render ----------------
  function render() { renderTodo(); renderQuest(); }
  // The quest line is not part of the LISTS page any more: SETTINGS mounts it into its own tile (window.hsQuestMount).
  let qroot = null;
  window.hsQuestMount = (el) => { qroot = el || null; renderQuest(); };
  function renderQuest() {
    if (!qroot) return;
    const root = qroot;
    const p = pct(), r = rankAt(p), nm = nextMove(), nextRank = RANKS[r + 1];
    const toNext = nextRank ? Math.max(0, Math.ceil(nextRank.at * TOTAL - xp())) : 0;
    const C = 2 * Math.PI * 52;
    root.innerHTML = `<div class="td-wrap td-qwrap">
      <div class="td-hero panel">
        <div class="td-ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" class="bg"/><circle cx="60" cy="60" r="52" class="fg" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - p / 100)}"/>
          <g class="geo">${[0, 60, 120].map((a) => `<ellipse cx="60" cy="60" rx="34" ry="13" transform="rotate(${a} 60 60)"/>`).join('')}</g></svg>
          <div class="td-pct"><b>${p}%</b><span>DE-BIG-TECHED</span></div></div>
        <div class="td-who">
          <div class="td-kicker">GLITCH IN THE FEED · DE-BIG-TECH MY LIFE</div>
          <div class="td-rank glitch" data-text="${RANKS[r].name}">${RANKS[r].name}</div>
          <div class="td-line">${RANKS[r].line}</div>
          <div class="td-xp"><b>${xp()}</b> / ${TOTAL} XP · ${done().length} of ${Q.length} quests${nextRank ? ` · <span>${toNext} XP to ${nextRank.name}</span>` : ''}</div>
          <div class="td-lvl"><i style="width:${nextRank ? Math.min(100, ((xp() - RANKS[r].at * TOTAL) / ((nextRank.at - RANKS[r].at) * TOTAL)) * 100) : 100}%"></i></div>
          ${nm ? `<div class="td-next"><span>NEXT BEST MOVE</span> <b>${esc(nm.name)}</b> · ${esc(nm.t)} · <em>+${XP(nm)} XP</em> <button class="act" data-jump="${nm.id}">GO</button></div>` : '<div class="td-next"><b>Every quest done.</b></div>'}
        </div>
        <div class="td-badges">${BADGES.map((b) => `<div class="td-badge ${st.badges[b.id] ? 'got' : ''}" title="${esc(b.how)}${st.badges[b.id] ? ` · earned ${new Date(st.badges[b.id]).toLocaleDateString()}` : ''}"><i>⬢</i><span>${b.name}</span></div>`).join('')}</div>
      </div>
      <div class="td-tabs"><span class="grow"></span><div class="seg small" id="td-sort">${[['stage', 'BY STAGE'], ['value', 'BEST VALUE'], ['easy', 'EASIEST'], ['impact', 'BIGGEST IMPACT']].map(([k, l]) => `<button data-sort="${k}" class="${st.sort === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <label class="td-hide"><input type="checkbox" id="td-hide" ${st.hideDone ? 'checked' : ''}> hide done</label></div>
      <div class="td-body">${questsHtml()}</div></div>`;
    wireQuest(root);
  }
  function questCard(q) {
    const s = st.quests[q.id] || {}, steps = s.steps || {}, isOpen = st.open[q.id];
    const best = value(q) >= 2;
    return `<div class="td-q ${s.done ? 'done' : ''} ${isOpen ? 'open' : ''}" id="q-${q.id}">
      <div class="td-qhead">
        <label class="td-check"><input type="checkbox" data-q="${q.id}" ${s.done ? 'checked' : ''}><i></i></label>
        <div class="td-qname" data-toggle="${q.id}"><b>${esc(q.name)}</b>
          <div class="td-rate">DIFFICULTY ${dots(q.d, '●', 'diff')} IMPACT ${dots(q.i, '⚡', 'imp')}<span class="td-time">${esc(q.t)}</span>${best ? '<span class="td-best">BEST VALUE</span>' : ''}${spotted(q) && !s.done ? '<span class="td-spot">SPOTTED</span>' : ''}</div></div>
        <div class="td-xpc">+${XP(q)}<span>XP</span></div>
      </div>
      ${isOpen ? `<div class="td-qbody"><p>${esc(q.why)}</p>${spotted(q) ? `<p class="td-spotline">◈ ${esc(q.spot)}</p>` : ''}
        <ol>${q.steps.map((x, k) => `<li><label><input type="checkbox" data-step="${q.id}:${k}" ${steps[k] ? 'checked' : ''}> <span>${esc(x)}</span></label></li>`).join('')}</ol>
        ${q.help === 'notes' ? '<button class="act" data-open="notes">OPEN NOTES ›</button>' : ''}</div>` : ''}
    </div>`;
  }
  function questsHtml() {
    let list = Q.filter((q) => !(st.hideDone && st.quests[q.id]?.done));
    if (st.sort !== 'stage') {
      const f = { value: (a, b) => value(b) - value(a) || b.i - a.i, easy: (a, b) => a.d - b.d || b.i - a.i, impact: (a, b) => b.i - a.i || a.d - b.d }[st.sort];
      return `<div class="td-stage">${list.sort(f).map(questCard).join('') || '<p class="dim">All done here.</p>'}</div>`;
    }
    return STAGES.map((sg) => {
      const all = Q.filter((q) => q.s === sg.n), dn = all.filter((q) => st.quests[q.id]?.done).length, sp = Math.round((dn / all.length) * 100);
      const shown = list.filter((q) => q.s === sg.n);
      return `<div class="td-stage ${dn === all.length ? 'clear' : ''}">
        <div class="td-shead"><span class="td-sn">STAGE ${sg.n}</span><b>${sg.name}</b><span class="dim">${sg.sub}</span><span class="grow"></span>
          ${dn === all.length ? '<span class="td-clear">STAGE CLEAR</span>' : `<span class="dim">${dn}/${all.length}</span>`}<div class="td-sbar"><i style="width:${sp}%"></i></div></div>
        ${shown.map(questCard).join('') || '<p class="dim td-alldone">All done in this stage.</p>'}</div>`;
    }).join('');
  }
  function wireQuest(root) {
    root.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => { st.sort = b.dataset.sort; save(); renderQuest(); }));
    root.querySelector('#td-hide')?.addEventListener('change', (e) => { st.hideDone = e.target.checked; save(); renderQuest(); });
    root.querySelectorAll('[data-toggle]').forEach((el) => el.addEventListener('click', () => { st.open[el.dataset.toggle] = !st.open[el.dataset.toggle]; renderQuest(); }));
    root.querySelectorAll('[data-jump]').forEach((b) => b.addEventListener('click', () => {
      st.sort = 'stage'; st.hideDone = false; st.open[b.dataset.jump] = true; renderQuest();
      root.querySelector(`#q-${b.dataset.jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
    root.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => $(`.nav[data-view="${b.dataset.open}"]`)?.click()));
    root.querySelectorAll('[data-q]').forEach((cb) => cb.addEventListener('change', () => setQuest(cb.dataset.q, cb.checked)));
    root.querySelectorAll('[data-step]').forEach((cb) => cb.addEventListener('change', () => {
      const [id, k] = cb.dataset.step.split(':');
      const s = (st.quests[id] ||= {}); (s.steps ||= {})[k] = cb.checked;
      const q = Q.find((x) => x.id === id);
      if (cb.checked && !s.done && q.steps.every((_, j) => s.steps[j])) return setQuest(id, true); // every step ticked: quest done
      save();
    }));
  }

  // ---------------- the personal to-do list, in categories ----------------
  const COLORS = ['#00ff6e', '#c6ff00', '#19e6ff', '#ff4fd8', '#b388ff', '#ff8a65', '#ffd54f', '#7fd8a0'];
  const COLORNAME = { '#00ff6e': 'green', '#c6ff00': 'lime', '#19e6ff': 'cyan', '#ff4fd8': 'pink', '#b388ff': 'violet', '#ff8a65': 'orange', '#ffd54f': 'gold', '#7fd8a0': 'mint' };
  const catOf = (id) => st.cats.find((c) => c.id === id) || st.cats[0];
  const tcat = (t) => catOf(t.cat).id;
  // General is the built-in fallback list: it can be deleted too (st.hideGeneral remembers it, so it never comes back by itself).
  // It only shows again if some item lands in it.
  const visCats = () => st.cats.filter((c) => !(c.id === 'general' && st.hideGeneral && !st.tasks.some((t) => tcat(t) === 'general')));
  let manage = false; // the MANAGE CATEGORIES page is open
  const mSel = new Set();
  const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  function ensureCats() {
    if (!Array.isArray(st.cats) || !st.cats.length) st.cats = [{ id: 'general', name: 'General', color: COLORS[0] }];
    if (!st.cats.some((c) => c.id === 'general')) st.cats.unshift({ id: 'general', name: 'General', color: COLORS[0] });
    if (st.tcat !== 'all' && !st.cats.some((c) => c.id === st.tcat)) st.tcat = 'all';
    st.tcol ||= {};
  }
  // little pop-up asking for a name (the browser prompt() does not exist in Electron)
  function askName(title, initial, cb, withColor) {
    const el = document.createElement('div');
    el.className = 'td-ask';
    let color = withColor ? COLORS[st.cats.length % COLORS.length] : null;
    el.innerHTML = `<div class="panel"><div class="td-kicker">${esc(title)}</div><input maxlength="30" value="${esc(initial || '')}" placeholder="name…">
      ${withColor ? `<div class="td-colors">${COLORS.map((c) => `<i data-c="${c}" style="background:${c}" class="${c === color ? 'on' : ''}"></i>`).join('')}</div>` : ''}
      <div class="td-askb"><button class="act" data-ok>OK</button><button class="act" data-no>CANCEL</button></div></div>`;
    document.body.appendChild(el);
    const inp = el.querySelector('input'); inp.focus(); inp.select();
    const close = () => el.remove();
    const ok = () => { const v = inp.value.trim(); if (!v) return inp.focus(); close(); cb(v, color); };
    el.querySelector('[data-ok]').addEventListener('click', ok);
    el.querySelector('[data-no]').addEventListener('click', close);
    el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
    el.querySelectorAll('[data-c]').forEach((i) => i.addEventListener('click', () => { color = i.dataset.c; el.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('on', x === i)); }));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); else if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  }
  // NEW CATEGORY: a little form right on the page (no pop-up that can hide behind something). Made categories are stamped
  // by:'me' + made:<time> so TIDY UP can tell yours from ones Claude or the phone made.
  let adding = false, addErr = '', addColor = null, addVal = '';
  const catFormHtml = () => { addColor ||= COLORS[st.cats.length % COLORS.length];
    return `<span class="td-catform"><input id="tc-name" maxlength="30" value="${esc(addVal)}" placeholder="new category name…" autocomplete="off" spellcheck="false"><span class="td-colors">${COLORS.map((c) => `<i data-tc="${c}" style="background:${c}" class="${c === addColor ? 'on' : ''}"></i>`).join('')}</span><button class="act" id="tc-ok">ADD</button><button class="act" id="tc-no" title="cancel">✕</button><em class="td-caterr" id="tc-err">${esc(addErr)}</em></span>`; };
  function wireCatForm() {
    const inp = $('#tc-name'); if (!inp) return;
    const err = (m) => { addErr = m; const e = $('#tc-err'); if (e) e.textContent = m; try { if (m) toast(m.toUpperCase(), true); } catch {} };
    const stop = () => { adding = false; addErr = ''; addVal = ''; renderTodo(); };
    const ok = () => {
      const name = inp.value.trim().replace(/\s+/g, ' ');
      if (!name) return err('Type a name first.');
      if (st.cats.some((x) => x.name.toLowerCase() === name.toLowerCase())) return err(`There is already a category called "${name}".`);
      const c = { id: newId(), name, color: addColor, by: 'me', made: Date.now() }; st.cats.push(c); st.draftCat = c.id; if (!manage) st.tcat = c.id; // show the new (empty) list so you can see it worked
      adding = false; addErr = ''; addColor = null; addVal = ''; save(); renderTodo(); try { toast(`CATEGORY ADDED · ${name.toUpperCase()}`); } catch {}
    };
    $('#tc-ok').addEventListener('click', ok);
    $('#tc-no').addEventListener('click', stop);
    root.querySelectorAll('[data-tc]').forEach((i) => i.addEventListener('click', () => { addColor = i.dataset.tc; root.querySelectorAll('[data-tc]').forEach((x) => x.classList.toggle('on', x === i)); inp.focus(); }));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); else if (e.key === 'Escape') { e.stopPropagation(); stop(); } });
    inp.addEventListener('input', () => { if (addErr) err(''); });
    inp.focus();
  }
  function addCat() { adding = true; addErr = ''; renderTodo(); }
  function catMenu(e, c) {
    window.hsMenu?.(e, [
      { label: 'Rename…', run: () => askName('RENAME CATEGORY', c.name, (v) => { c.name = v; save(); renderTodo(); }) },
      '-',
      ...COLORS.map((x) => ({ label: `Colour: ${COLORNAME[x]}${x === c.color ? ' (now)' : ''}`, off: x === c.color, run: () => { c.color = x; save(); renderTodo(); } })),
      '-',
      ...projMenu(c, 'this whole list'),
      '-',
      { label: 'Mark all done', run: () => { st.tasks.forEach((t) => { if (tcat(t) === c.id && !t.done) { t.done = true; t.doneAt = Date.now(); touch(t); } }); save(); renderTodo(); } },
      '-', { label: 'Delete category…', danger: true, run: () => deleteCats([c.id]) },
      { label: 'Manage all categories…', run: () => { manage = true; mSel.clear(); renderTodo(); } },
    ], c.name);
  }
  // ---------------- delete / manage categories ----------------
  const itemsIn = (id) => st.tasks.filter((t) => tcat(t) === id);
  // ids: categories to delete. mode: 'move' (items go to moveTo; 'general' = uncategorised) or 'items' (the items are deleted too)
  function doDelete(ids, mode, moveTo) {
    const set = new Set(ids);
    if (mode === 'items') st.tasks = st.tasks.filter((t) => !set.has(tcat(t)));
    else st.tasks.forEach((t) => { if (set.has(tcat(t))) t.cat = moveTo && !set.has(moveTo) ? moveTo : 'general'; });
    if (set.has('general')) st.hideGeneral = true; // General stays as a hidden fallback (the phone and Claude need one) but is not shown
    st.cats = st.cats.filter((c) => !set.has(c.id) || c.id === 'general');
    if (st.tcat !== 'all' && set.has(st.tcat)) st.tcat = 'all';
    if (st.draftCat && set.has(st.draftCat)) st.draftCat = null;
    ids.forEach((id) => mSel.delete(id));
    save(); renderTodo();
    try { toast(`DELETED ${ids.length} CATEGOR${ids.length === 1 ? 'Y' : 'IES'}`); } catch {}
  }
  // asks what to do with the items first, saying how many go with it
  function deleteCats(ids) {
    ids = ids.filter((id) => st.cats.some((c) => c.id === id)); if (!ids.length) return;
    const n = st.tasks.filter((t) => ids.includes(tcat(t))).length, names = ids.map((id) => catOf(id).name);
    if (!n) return doDelete(ids, 'move', 'general');
    const others = st.cats.filter((c) => !ids.includes(c.id) && !(c.id === 'general' && st.hideGeneral && !itemsIn('general').length));
    const el = document.createElement('div');
    el.className = 'td-ask';
    el.innerHTML = `<div class="panel"><div class="td-kicker">DELETE ${ids.length === 1 ? 'CATEGORY' : ids.length + ' CATEGORIES'}</div>
      <div class="td-msg">${esc(names.slice(0, 4).join(', '))}${names.length > 4 ? ` +${names.length - 4} more` : ''} holds <b>${n}</b> item${n === 1 ? '' : 's'}. What happens to ${n === 1 ? 'it' : 'them'}?</div>
      <select data-to><option value="general" selected>Move to General (uncategorised)</option>${others.filter((c) => c.id !== 'general').map((c) => `<option value="${esc(c.id)}">Move to ${esc(c.name)}</option>`).join('')}</select>
      <div class="td-askb"><button class="act" data-mv>MOVE &amp; DELETE</button><button class="act danger" data-all>DELETE ${n} ITEM${n === 1 ? '' : 'S'} TOO</button><button class="act" data-no>CANCEL</button></div></div>`;
    document.body.appendChild(el);
    const close = () => el.remove();
    el.querySelector('[data-mv]').addEventListener('click', () => { const to = el.querySelector('[data-to]').value; close(); doDelete(ids, 'move', to); });
    el.querySelector('[data-all]').addEventListener('click', () => { close(); doDelete(ids, 'items'); });
    el.querySelector('[data-no]').addEventListener('click', close);
    el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  }
  // TIDY UP (the MANAGE page). Tells apart categories you made (by:'me') from ones Claude or the phone made, and from old ones
  // whose maker was never recorded; shows when each was made (read from its id for old ones); one click selects the lot.
  let mFilter = 'all'; // all | flag | empty
  const idTime = (id) => { const n = parseInt(String(id).slice(0, -3), 36); return n > 1.6e12 && n < 4e12 ? n : 0; };
  const madeAt = (c) => c.made || idTime(c.id);
  const dayTxt = (ms) => (ms ? new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '');
  const flagged = (c) => c.id !== 'general' && c.by !== 'me';
  const originOf = (c) => (c.id === 'general' ? 'BUILT-IN' : c.by === 'me' ? 'MADE BY YOU' : c.by === 'claude' ? 'MADE BY CLAUDE' : c.by === 'phone' ? 'MADE ON THE PHONE' : 'MAKER NOT RECORDED');
  const mRows = () => visCats().filter((c) => (mFilter === 'flag' ? flagged(c) : mFilter === 'empty' ? !itemsIn(c.id).length : true));
  function manageHtml() {
    const all = visCats(), rows = mRows(), emptyN = all.filter((c) => !itemsIn(c.id).length).length, flagN = all.filter(flagged).length;
    const fb = (k, l) => `<button class="td-chip ${mFilter === k ? 'on' : ''}" data-mfil="${k}" style="--cc:var(--g)">${l}</button>`;
    return `<div class="td-wrap td-manage">
      <div class="td-top"><div><div class="td-kicker">LISTS</div><h2>TIDY UP CATEGORIES</h2></div><span class="grow"></span>
        <div class="td-stat"><b>${all.length}</b><span>CATEGORIES</span></div><div class="td-stat"><b>${emptyN}</b><span>EMPTY</span></div><div class="td-stat ${flagN ? 'bad' : ''}"><b>${flagN}</b><span>NOT MARKED MINE</span></div></div>
      <div class="td-msg td-mhelp">Nothing is ever removed on its own. Tick the ones you don't want and press DELETE SELECTED: it asks first and offers to move the items into General. Press <b>MINE</b> on a category you made so it stops being flagged.</div>
      <div class="td-mbar"><button class="act" id="tm-back">◂ BACK TO LISTS</button>${adding ? catFormHtml() : '<button class="act" id="tm-new">+ NEW CATEGORY</button>'}<span class="grow"></span>
        ${fb('all', 'ALL')}${fb('flag', 'NOT MARKED MINE')}${fb('empty', 'EMPTY')}</div>
      <div class="td-mbar"><button class="act" id="tm-flag" ${flagN ? '' : 'disabled'}>SELECT ALL NOT MARKED MINE (${flagN})</button><span class="grow"></span>
        <button class="act" id="tm-all">${mSel.size && rows.length && rows.every((c) => mSel.has(c.id)) ? 'SELECT NONE' : 'SELECT ALL SHOWN'}</button>
        <button class="act danger" id="tm-sel" ${mSel.size ? '' : 'disabled'}>DELETE SELECTED (${mSel.size})</button>
        <button class="act" id="tm-empty" ${emptyN ? '' : 'disabled'}>DELETE ALL EMPTY (${emptyN})</button></div>
      ${rows.map((c) => { const m = itemsIn(c.id), d = m.filter((t) => t.done).length, when = dayTxt(madeAt(c)); return `<div class="td-mrow panel ${mSel.has(c.id) ? 'sel' : ''}" data-mrow="${esc(c.id)}" style="--cc:${c.color}">
        <label class="td-check"><input type="checkbox" data-msel="${esc(c.id)}" ${mSel.has(c.id) ? 'checked' : ''}><i></i></label><i class="td-mdot"></i>
        <b class="td-mname">${esc(c.name)}</b>${projChip(c.project, 'list')}<span class="td-origin ${flagged(c) ? 'flag' : ''}">${originOf(c)}${when ? ' · ' + when : ''}</span><span class="grow"></span>
        <span class="td-mcnt">${m.length ? `${m.length - d} open · ${d} done` : 'empty'}</span>
        ${flagged(c) ? `<button class="act" data-mmine="${esc(c.id)}" title="I made this one: stop flagging it">MINE</button>` : ''}<button class="act" data-mren="${esc(c.id)}">RENAME</button><button class="act danger" data-mdel="${esc(c.id)}">DELETE</button></div>`; }).join('') || `<div class="td-empty"><b>${all.length ? 'NOTHING MATCHES THIS FILTER' : 'NO CATEGORIES'}</b><span>${all.length ? 'Press ALL to see every category.' : 'Every category is deleted. Add one with the button above, or just add an item (it goes to General).'}</span></div>`}
    </div>`;
  }
  function wireManage() {
    $('#tm-back').addEventListener('click', () => { manage = false; mFilter = 'all'; adding = false; renderTodo(); });
    $('#tm-new')?.addEventListener('click', addCat);
    if (adding) wireCatForm();
    root.querySelectorAll('[data-mfil]').forEach((b) => b.addEventListener('click', () => { mFilter = b.dataset.mfil; renderTodo(); }));
    $('#tm-flag').addEventListener('click', () => { visCats().filter(flagged).forEach((c) => mSel.add(c.id)); mFilter = 'flag'; renderTodo(); });
    $('#tm-all').addEventListener('click', () => { const rows = mRows(); if (rows.length && rows.every((c) => mSel.has(c.id))) rows.forEach((c) => mSel.delete(c.id)); else rows.forEach((c) => mSel.add(c.id)); renderTodo(); });
    $('#tm-sel').addEventListener('click', () => deleteCats([...mSel]));
    $('#tm-empty').addEventListener('click', () => { const ids = visCats().filter((c) => !itemsIn(c.id).length).map((c) => c.id); if (ids.length) doDelete(ids, 'move', 'general'); });
    root.querySelectorAll('[data-mmine]').forEach((b) => b.addEventListener('click', () => { const c = st.cats.find((x) => x.id === b.dataset.mmine); if (c) { c.by = 'me'; save(); renderTodo(); } }));
    root.querySelectorAll('[data-msel]').forEach((b) => b.addEventListener('change', () => { if (b.checked) mSel.add(b.dataset.msel); else mSel.delete(b.dataset.msel); renderTodo(); }));
    root.querySelectorAll('[data-mren]').forEach((b) => b.addEventListener('click', () => { const c = st.cats.find((x) => x.id === b.dataset.mren); if (c) askName('RENAME CATEGORY', c.name, (v) => { c.name = v; save(); renderTodo(); }); }));
    root.querySelectorAll('[data-mdel]').forEach((b) => b.addEventListener('click', () => deleteCats([b.dataset.mdel])));
  }
  // ---------------- link to a vault project (VAULT tab shows linked items on that project's page) ----------------
  // t.project / c.project = a vault project folder name. Old items have none. The list comes from the VAULT add-on;
  // without it (friends' copies) none of this shows.
  let PROJS = null;
  call('vaultProjects').then((l) => { PROJS = Array.isArray(l) ? l : []; if (PROJS.length && root.innerHTML) renderTodo(); }).catch(() => { PROJS = []; });
  // the PROJECT picker lists only projects already in use (plus the picked one) until "more vault projects…" is chosen:
  // the vault has dozens of project folders, and listing them all looked like categories nobody made
  let allProj = false;
  const projOpts = () => {
    if (allProj) return PROJS;
    const used = new Set([st.draftProj, ...st.tasks.map((t) => t.project), ...st.cats.map((c) => c.project)].filter(Boolean));
    return PROJS.filter((p) => used.has(p));
  };
  const projChip = (p, what) => (p ? `<span class="td-proj" title="linked ${what}: shows on the ${esc(p)} page in VAULT" style="font-size:10px;letter-spacing:1px;padding:0 6px;margin:0 6px;border:1px solid currentColor;border-radius:999px;opacity:.75;white-space:nowrap">◈ ${esc(p)}</span>` : '');
  function projMenu(o, what) {
    if (!PROJS || !PROJS.length) return [];
    return ['-', { label: o.project ? `Linked to ${o.project}: change…` : `Link ${what} to vault project…`, run: () => askProject(o) },
      ...(o.project ? [{ label: 'Unlink from ' + o.project, run: () => { delete o.project; save(); renderTodo(); } }] : [])];
  }
  function askProject(o) {
    const el = document.createElement('div');
    el.className = 'td-ask';
    el.innerHTML = `<div class="panel"><div class="td-kicker">LINK TO VAULT PROJECT</div>
      <select style="width:100%">${['', ...PROJS].map((p) => `<option value="${esc(p)}" ${p === (o.project || '') ? 'selected' : ''}>${p ? '◈ ' + esc(p) : 'no project'}</option>`).join('')}</select>
      <div class="td-askb"><button class="act" data-ok>OK</button><button class="act" data-no>CANCEL</button></div></div>`;
    document.body.appendChild(el);
    const sel = el.querySelector('select'); sel.focus();
    const close = () => el.remove();
    const ok = () => { if (sel.value) o.project = sel.value; else delete o.project; if (o.id && o.text) touch(o); close(); save(); renderTodo(); };
    el.querySelector('[data-ok]').addEventListener('click', ok);
    el.querySelector('[data-no]').addEventListener('click', close);
    el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
    sel.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); else if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  }
  // VAULT's "linked in HYPERSPACE" list jumps here: show the item (unfold its category / done pile) and flash it
  window.hsTodoFocus = (id) => {
    const t = st.tasks.find((x) => x.id === id); if (!t) return false;
    manage = false; st.tcat = 'all'; st.tcol['c:' + tcat(t)] = false; if (t.done) st.tcol['d:' + tcat(t)] = false;
    renderTodo();
    const r = root.querySelector(`[data-row="${CSS.escape(id)}"]`);
    if (r) { r.scrollIntoView({ block: 'center' }); r.style.transition = 'box-shadow .3s'; r.style.boxShadow = '0 0 0 1px var(--cc), 0 0 16px var(--cc)'; setTimeout(() => { r.style.boxShadow = ''; }, 1600); }
    return !!r;
  };
  const noteOpen = new Set();
  // click an item's text: its details open under it (made when / by whom, category, due, last changed, done). Older items have no
  // stamps: they show "not recorded". From now on new items carry by + at, and every change stamps `changed` (touch).
  const infoOpen = new Set();
  const touch = (t) => { t.changed = Date.now(); };
  const stamp = (ms) => { const d = new Date(ms); return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`; };
  const WHO = { me: 'me', claude: 'Claude', phone: 'my phone' };
  function infoHtml(t) {
    const at = Number(t.at) > 1e12 ? Number(t.at) : 0, ch = Number(t.changed) > 1e12 ? Number(t.changed) : 0, dn = t.done && Number(t.doneAt) > 1e12 ? Number(t.doneAt) : 0;
    const NR = '<i class="td-nr">not recorded</i>', row = (k, v) => `<div class="td-ir"><b>${k}</b><span>${v}</span></div>`;
    const dm = dueMs(t), c = catOf(t.cat);
    const dueTxt = dm >= 1e15 ? 'no due date' : `${esc(stamp(dm))}${t.done ? '' : dueState(t) === 'over' ? ' · OVERDUE' : ''}${t.reminded ? ' · reminder already shown' : ' · reminder on'}`;
    return `<div class="td-info" data-infobox="${t.id}">${row('MADE', at ? esc(stamp(at)) : NR)}${row('MADE BY', WHO[t.by] || (t.by ? esc(String(t.by)) : NR))}${row('CATEGORY', esc(c.name))}${row('DUE / REMINDER', dueTxt)}${row('LAST CHANGED', ch ? esc(stamp(ch)) : NR)}${t.done ? row('DONE', dn ? esc(stamp(dn)) : NR) : ''}</div>`;
  }
  function taskRow(t) {
    const c = catOf(t.cat);
    return `<div class="td-t ${t.done ? 'done' : ''} ${t.star ? 'star' : ''}" draggable="true" data-row="${t.id}" style="--cc:${c.color}"><label class="td-check"><input type="checkbox" data-t="${t.id}" ${t.done ? 'checked' : ''}><i></i></label><span class="td-tx" data-info="${t.id}" title="click for details: when it was made, by whom, due date…">${esc(t.text)}</span>${projChip(t.project, 'item')}${dueChip(t)}<button class="td-notebtn ${t.note ? 'has' : ''}" data-note="${t.id}" title="${t.note ? 'edit note' : 'add a note'}">${t.note ? '✎ NOTE' : '+ NOTE'}</button><button class="td-star" data-star="${t.id}" title="${t.star ? 'remove priority' : 'mark as priority'}">${t.star ? '★' : '☆'}</button><button data-del="${t.id}" title="remove">✕</button>${t.note && !noteOpen.has(t.id) ? `<div class="td-npre" data-note="${t.id}" title="click to edit">${esc(String(t.note).split(/\r?\n/)[0].slice(0, 90))}</div>` : ''}${noteOpen.has(t.id) ? `<textarea class="td-ntx" data-ntx="${t.id}" maxlength="2000" placeholder="note for this to-do…">${esc(t.note || '')}</textarea>` : ''}${infoOpen.has(t.id) ? infoHtml(t) : ''}</div>`;
  }
  function sectionHtml(c) {
    const mine = st.tasks.filter((t) => tcat(t) === c.id);
    const open = mine.filter((t) => !t.done).sort(st.tsort === 'due' ? (a, b) => dueMs(a) - dueMs(b) || a.at - b.at : (a, b) => (b.star ? 1 : 0) - (a.star ? 1 : 0) || a.at - b.at);
    const fin = mine.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    const total = mine.length, pc = total ? Math.round((fin.length / total) * 100) : 0;
    const col = !!st.tcol['c:' + c.id], dcol = st.tcol['d:' + c.id] !== false; // the done pile is folded by default
    return `<div class="td-sec ${col ? 'folded' : ''}" data-sec="${c.id}" style="--cc:${c.color}">
      <div class="td-sh" data-cat="${c.id}" title="click to fold · right-click for rename, colour, delete"><span class="td-arrow" role="button" title="fold or unfold">${col ? '▸' : '▾'}</span><b>${esc(c.name)}</b>${projChip(c.project, 'list')}<span class="td-cnt">${fin.length}/${total}</span>${col ? `<span class="td-cnt td-colcnt">${total} item${total === 1 ? '' : 's'} · ${fin.length} done</span>` : ''}<div class="td-sbar"><i style="width:${pc}%"></i></div></div>
      ${col ? '' : `<div class="td-sb">${open.map(taskRow).join('') || `<p class="dim td-none">${total ? 'All done here.' : 'Empty. Drag an item here or add one above.'}</p>`}
      ${fin.length ? `<div class="td-dh" data-dfold="${c.id}"><span>${dcol ? '▸' : '▾'}</span> DONE <em>${fin.length}</em></div>${dcol ? '' : fin.slice(0, 40).map(taskRow).join('')}` : ''}</div>`}
    </div>`;
  }
  function renderTodo() {
    ensureCats();
    const tn = $('#tc-name'); if (tn) addVal = tn.value; // keep what was typed if the page redraws (phone or Claude changed something)
    if (manage) { root.innerHTML = manageHtml(); return wireManage(); }
    const openAll = st.tasks.filter((t) => !t.done), overdueN = openAll.filter((t) => dueState(t) === 'over').length, doneToday = st.tasks.filter((t) => t.done && (t.doneAt || 0) >= dayStart()).length;
    const cnt = (id) => openAll.filter((t) => tcat(t) === id).length;
    const shown = st.tcat === 'all' ? visCats().filter((c) => st.tasks.some((t) => tcat(t) === c.id)) : st.cats.filter((c) => c.id === st.tcat);
    const pick = st.draftCat && visCats().some((c) => c.id === st.draftCat) ? st.draftCat : (st.tcat !== 'all' && visCats().some((c) => c.id === st.tcat) ? st.tcat : (visCats()[0] || { id: 'general' }).id);
    const empty = !st.tasks.length;
    root.innerHTML = `<div class="td-wrap">
      <div class="td-top"><div><div class="td-kicker">PERSONAL LIST</div><h2>LISTS</h2></div><span class="grow"></span>
        <div class="td-stat"><b>${openAll.length}</b><span>OPEN</span></div><div class="td-stat ${overdueN ? 'bad' : ''}"><b>${overdueN}</b><span>OVERDUE</span></div><div class="td-stat"><b>${doneToday}</b><span>DONE TODAY</span></div></div>
      ${dailyHtml()}
      <div class="td-add panel"><input id="td-new" placeholder="add a to-do and press Enter…" maxlength="200">
        <input type="datetime-local" id="td-due" value="${dueDraft}" title="optional: due date and time">
        <label class="td-fld" title="which of your lists the new to-do goes in"><span>CATEGORY <em>your list</em></span><select id="td-pick">${visCats().map((c) => `<option value="${c.id}" ${c.id === pick ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="__new">+ NEW CATEGORY…</option></select></label>
        ${PROJS && PROJS.length ? `<label class="td-fld" title="optional: also show this to-do on that project's page in VAULT. It does not change which list it is in."><span>PROJECT <em>optional · vault link</em></span><select id="td-proj" style="max-width:170px"><option value="">no project</option>${projOpts().map((p) => `<option value="${esc(p)}" ${p === st.draftProj ? 'selected' : ''}>◈ ${esc(p)}</option>`).join('')}${projOpts().length < PROJS.length ? '<option value="__more">more vault projects…</option>' : ''}</select></label>` : ''}<button class="td-starb" id="td-prio" title="priority (shows first)">☆</button><button class="act" id="td-addb">ADD</button></div>
      <div class="td-quick"><span>DUE</span>${[['today', 'Today'], ['tomorrow', 'Tomorrow'], ['week', 'Next week']].map(([k, l]) => `<button class="td-chip" data-q="${k}" style="--cc:var(--g)">${l}</button>`).join('')}<button class="td-chip" id="td-qpick" style="--cc:var(--g)">Pick…</button><span class="grow"></span><button class="td-chip ${st.tsort === 'due' ? 'on' : ''}" id="td-sortdue" style="--cc:var(--g)" title="order each list by due date">SORT: ${st.tsort === 'due' ? 'DUE' : 'DEFAULT'}</button></div>
      <div class="td-chips"><button class="td-chip ${st.tcat === 'all' ? 'on' : ''}" data-chip="all" style="--cc:var(--g)">ALL <em>${openAll.length}</em></button>
        ${visCats().map((c) => `<button class="td-chip ${st.tcat === c.id ? 'on' : ''}" data-chip="${c.id}" style="--cc:${c.color}"><i></i>${esc(c.name)} <em>${cnt(c.id)}</em></button>`).join('')}
        ${adding ? catFormHtml() : '<button class="td-chip plus" id="td-newcat" title="new category">+</button>'}<button class="act" id="td-manage" title="rename, delete or tidy up all categories">TIDY UP CATEGORIES</button><span class="grow"></span>
        <button class="act" id="td-collapse" title="fold every category">COLLAPSE ALL</button><button class="act" id="td-expand" title="unfold every category">EXPAND ALL</button>
        ${st.tasks.some((t) => t.done) ? '<button class="act" id="td-clear">CLEAR DONE</button>' : ''}</div>
      ${empty ? `<div class="td-empty"><svg viewBox="0 0 120 120"><g fill="none" stroke="currentColor" stroke-width="1.2">${[0, 60, 120].map((a) => `<ellipse cx="60" cy="60" rx="40" ry="15" transform="rotate(${a} 60 60)"/>`).join('')}<circle cx="60" cy="60" r="50"/></g></svg><b>NOTHING TO DO. YET.</b><span>Type something above, pick a category, press Enter. Right-click anything for more.</span></div>`
        : shown.map(sectionHtml).join('') || '<div class="td-empty"><b>NOTHING IN THIS CATEGORY</b><span>Add something above, or drag an item onto its chip.</span></div>'}
    </div>`;
    wireTodo();
  }
  function wireTodo() {
    wireDaily();
    let prio = false;
    const inp = $('#td-new');
    const add = () => {
      const v = inp.value.trim(); if (!v) return;
      const cat = $('#td-pick').value === '__new' ? 'general' : $('#td-pick').value;
      const task = { id: newId(), text: v, done: false, at: Date.now(), by: 'me', cat, star: prio };
      const pj = $('#td-proj')?.value; if (pj) task.project = pj;
      if (dueDraft) { const ms = Date.parse(dueDraft); if (!isNaN(ms)) { task.due = new Date(ms).toISOString(); if (ms <= Date.now()) task.reminded = true; } }
      dueDraft = ''; st.tasks.push(task);
      st.draftCat = cat; save(); renderTodo(); $('#td-new')?.focus();
    };
    $('#td-addb').addEventListener('click', add);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    $('#td-prio').addEventListener('click', (e) => { prio = !prio; e.target.textContent = prio ? '★' : '☆'; e.target.classList.toggle('on', prio); });
    $('#td-pick').addEventListener('change', (e) => { if (e.target.value === '__new') { e.target.value = (visCats()[0] || { id: 'general' }).id; addCat(); } else st.draftCat = e.target.value; });
    $('#td-newcat')?.addEventListener('click', addCat);
    if (adding) wireCatForm();
    $('#td-manage').addEventListener('click', () => { manage = true; mSel.clear(); renderTodo(); });
    $('#td-proj')?.addEventListener('change', (e) => { if (e.target.value === '__more') { allProj = true; renderTodo(); $('#td-proj')?.focus(); return; } st.draftProj = e.target.value || null; });
    $('#td-due').addEventListener('change', (e) => { dueDraft = e.target.value; });
    root.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { dueDraft = toLocalInput(quickDue(b.dataset.q)); $('#td-due').value = dueDraft; $('#td-new').focus(); }));
    $('#td-qpick').addEventListener('click', () => { const d = $('#td-due'); d.focus(); try { d.showPicker(); } catch {} });
    $('#td-sortdue').addEventListener('click', () => { st.tsort = st.tsort === 'due' ? 'default' : 'due'; save(); renderTodo(); });
    root.querySelectorAll('[data-chip]').forEach((b) => {
      b.addEventListener('click', () => { st.tcat = b.dataset.chip; st.draftCat = null; save(); renderTodo(); });
      b.addEventListener('contextmenu', (e) => { const c = st.cats.find((x) => x.id === b.dataset.chip); if (c) catMenu(e, c); });
      b.addEventListener('dragover', (e) => { if (b.dataset.chip !== 'all') { e.preventDefault(); b.classList.add('over'); } });
      b.addEventListener('dragleave', () => b.classList.remove('over'));
      b.addEventListener('drop', (e) => { e.preventDefault(); b.classList.remove('over'); if (b.dataset.chip !== 'all') moveTask(drag, b.dataset.chip); });
    });
    root.querySelectorAll('[data-cat]').forEach((h) => {
      const c = st.cats.find((x) => x.id === h.dataset.cat);
      h.addEventListener('click', () => { st.tcol['c:' + c.id] = !st.tcol['c:' + c.id]; save(); renderTodo(); });
      h.addEventListener('contextmenu', (e) => catMenu(e, c));
    });
    const foldAll = (v) => { st.cats.forEach((c) => { st.tcol['c:' + c.id] = v; }); save(); renderTodo(); };
    $('#td-collapse')?.addEventListener('click', () => foldAll(true));
    $('#td-expand')?.addEventListener('click', () => foldAll(false));
    root.querySelectorAll('[data-note]').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.note; if (noteOpen.has(id)) noteOpen.delete(id); else noteOpen.add(id); renderTodo(); root.querySelector(`[data-ntx="${id}"]`)?.focus(); }));
    root.querySelectorAll('[data-ntx]').forEach((a) => {
      a.addEventListener('input', () => { const t = st.tasks.find((x) => x.id === a.dataset.ntx); if (t) { t.note = a.value; clearTimeout(a._s); a._s = setTimeout(save, 400); } });
      a.addEventListener('blur', () => { const t = st.tasks.find((x) => x.id === a.dataset.ntx); if (t) { t.note = a.value.trim(); if (!t.note) delete t.note; touch(t); save(); } });
      a.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); a.blur(); noteOpen.delete(a.dataset.ntx); renderTodo(); } });
      a.addEventListener('mousedown', (e) => e.stopPropagation()); a.addEventListener('dragstart', (e) => e.stopPropagation());
    });
    root.querySelectorAll('[data-dfold]').forEach((h) => h.addEventListener('click', () => { const k = 'd:' + h.dataset.dfold; st.tcol[k] = st.tcol[k] === false; save(); renderTodo(); }));
    root.querySelectorAll('[data-sec]').forEach((s) => {
      s.addEventListener('dragover', (e) => { e.preventDefault(); s.classList.add('over'); });
      s.addEventListener('dragleave', (e) => { if (!s.contains(e.relatedTarget)) s.classList.remove('over'); });
      s.addEventListener('drop', (e) => { e.preventDefault(); s.classList.remove('over'); moveTask(drag, s.dataset.sec); });
    });
    root.querySelectorAll('[data-row]').forEach((r) => {
      r.addEventListener('dragstart', (e) => { drag = r.dataset.row; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', drag); } catch {} r.classList.add('drag'); });
      r.addEventListener('dragend', () => { r.classList.remove('drag'); drag = null; });
    });
    root.querySelectorAll('[data-t]').forEach((cb) => cb.addEventListener('change', () => { const t = st.tasks.find((x) => x.id === cb.dataset.t); t.done = cb.checked; t.doneAt = Date.now(); touch(t); save(); renderTodo(); }));
    root.querySelectorAll('[data-info]').forEach((x) => x.addEventListener('click', () => { const id = x.dataset.info; if (infoOpen.has(id)) infoOpen.delete(id); else infoOpen.add(id); renderTodo(); }));
    root.querySelectorAll('[data-star]').forEach((b) => b.addEventListener('click', () => { const t = st.tasks.find((x) => x.id === b.dataset.star); t.star = !t.star; touch(t); save(); renderTodo(); }));
    root.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => { st.tasks = st.tasks.filter((x) => x.id !== b.dataset.del); save(); renderTodo(); twr({ do: 'react', name: 'deleted' }); }));
    root.querySelectorAll('[data-row]').forEach((r) => r.addEventListener('contextmenu', (e) => {
      const id = r.dataset.row, t = st.tasks.find((x) => x.id === id);
      if (!t) return;
      window.hsMenu?.(e, [
        { label: t.done ? 'Mark as not done' : 'Mark as done', run: () => { t.done = !t.done; t.doneAt = Date.now(); touch(t); save(); renderTodo(); } },
        { label: t.star ? 'Remove priority star' : 'Priority star', run: () => { t.star = !t.star; touch(t); save(); renderTodo(); } },
        '-',
        ...visCats().map((c) => ({ label: `Move to ${c.name}`, off: c.id === tcat(t), run: () => moveTask(id, c.id) })),
        '-',
        { label: 'Set due date…', run: () => dueDialog(t) },
        ...projMenu(t, 'this item'),
        ...(t.due ? [{ label: 'Clear due date', run: () => setDue(t, null) }] : []),
        { label: 'Copy text', run: () => navigator.clipboard.writeText(t.text).catch(() => {}) },
        { label: 'Delete', danger: true, run: () => { st.tasks = st.tasks.filter((x) => x.id !== id); save(); renderTodo(); } },
      ], t.text.slice(0, 40));
    }));
    $('#td-clear')?.addEventListener('click', (e) => {
      if (e.target.dataset.armed !== '1') { e.target.dataset.armed = '1'; e.target.textContent = 'SURE? CLEARS ALL DONE'; setTimeout(() => { e.target.dataset.armed = ''; e.target.textContent = 'CLEAR DONE'; }, 3000); return; }
      st.tasks = st.tasks.filter((t) => !t.done); save(); renderTodo();
    });
  }
  let drag = null;
  // ---------------- DAILY: things to do every day ----------------
  // st.daily = [{ id, text, days: ['YYYY-MM-DD', ...] }]: the days each one was ticked (last 400 kept). "Done today" simply
  // means today's date is in the list, so everything starts unticked again after midnight without any clean-up.
  const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dailyList = () => (Array.isArray(st.daily) ? st.daily : (st.daily = []));
  const doneOn = (it, day) => Array.isArray(it.days) && it.days.includes(day);
  // how many days in a row, counting back from today (or from yesterday while today is not ticked yet)
  function streak(it) {
    const d = new Date(); let n = 0;
    if (!doneOn(it, ymd(d))) d.setDate(d.getDate() - 1);
    while (doneOn(it, ymd(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function dailyHtml() {
    const l = dailyList(), t = ymd(), n = l.filter((it) => doneOn(it, t)).length, col = !!st.tcol?.daily;
    const rows = l.map((it) => {
      const on = doneOn(it, t), k = streak(it);
      return `<div class="td-d ${on ? 'done' : ''}" data-drow="${it.id}"><label class="td-check"><input type="checkbox" data-dt="${it.id}" ${on ? 'checked' : ''}><i></i></label><span class="td-tx">${esc(it.text)}</span>`
        + `${k ? `<span class="td-streak" title="${k} ${k === 1 ? 'day' : 'days'} in a row">🔥 ${k}</span>` : ''}<span class="td-dtot" title="ticked on ${(it.days || []).length} days in all">${(it.days || []).length}×</span>`
        + `<button class="td-dbtn" data-dren="${it.id}" title="Rename">✎</button><button class="td-dbtn del" data-ddel="${it.id}" title="Remove this daily item">×</button></div>`;
    }).join('');
    return `<div class="td-daily panel ${col ? 'folded' : ''} ${l.length && n === l.length ? 'all' : ''}">
      <div class="td-dhd" id="td-dfold" title="click to fold"><span class="td-arrow">${col ? '▸' : '▾'}</span><b>DAILY</b><span class="dim">every day · starts fresh at midnight</span><span class="grow"></span>${l.length ? `<span class="td-cnt">${n}/${l.length} TODAY</span>` : ''}</div>
      ${col ? '' : `${rows || '<p class="dim td-none">Things you want to do every day, like “check bullet journal”. Add one below.</p>'}
      <div class="td-dadd"><input id="td-dnew" placeholder="add a daily item and press Enter…" maxlength="120"><button class="act" id="td-daddb">ADD DAILY</button></div>`}</div>`;
  }
  function wireDaily() {
    const t = ymd(), find = (id) => dailyList().find((x) => x.id === id);
    $('#td-dfold')?.addEventListener('click', () => { st.tcol ||= {}; st.tcol.daily = !st.tcol.daily; save(); renderTodo(); });
    const inp = $('#td-dnew');
    const add = () => { const v = inp.value.trim(); if (!v) return; dailyList().push({ id: newId(), text: v, days: [] }); save(); renderTodo(); $('#td-dnew')?.focus(); };
    $('#td-daddb')?.addEventListener('click', add);
    inp?.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    root.querySelectorAll('[data-dt]').forEach((cb) => cb.addEventListener('change', () => {
      const it = find(cb.dataset.dt); if (!it) return;
      it.days = (Array.isArray(it.days) ? it.days : []).filter((d) => d !== t);
      if (cb.checked) { it.days.push(t); it.days = it.days.slice(-400); }
      save(); renderTodo();
      const l = dailyList();
      if (cb.checked && l.length > 1 && l.every((x) => doneOn(x, t))) { try { toast('DAILY LIST DONE FOR TODAY'); } catch {} twr({ do: 'react', name: 'done' }); }
    }));
    const rename = (id) => { const it = find(id); if (it) askName('RENAME DAILY ITEM', it.text, (v) => { it.text = v; save(); renderTodo(); }); };
    const remove = (id) => { st.daily = dailyList().filter((x) => x.id !== id); save(); renderTodo(); };
    root.querySelectorAll('[data-dren]').forEach((b) => b.addEventListener('click', () => rename(b.dataset.dren)));
    root.querySelectorAll('[data-ddel]').forEach((b) => b.addEventListener('click', () => remove(b.dataset.ddel)));
    root.querySelectorAll('[data-drow]').forEach((r) => r.addEventListener('contextmenu', (e) => {
      const it = find(r.dataset.drow); if (!it) return;
      window.hsMenu?.(e, [
        { label: doneOn(it, t) ? 'Untick for today' : 'Tick for today', run: () => { const was = doneOn(it, t); it.days = (it.days || []).filter((d) => d !== t); if (!was) it.days.push(t); save(); renderTodo(); } },
        { label: 'Rename…', run: () => rename(it.id) },
        { label: 'Move up', off: dailyList()[0] === it, run: () => { const l = dailyList(), i = l.indexOf(it); if (i > 0) { l.splice(i, 1); l.splice(i - 1, 0, it); save(); renderTodo(); } } },
        '-',
        { label: 'Remove', danger: true, run: () => remove(it.id) },
      ], it.text.slice(0, 40));
    }));
  }
  // past midnight: redraw so yesterday's ticks clear (checked every minute)
  let shownDay = ymd();
  setInterval(() => { const d = ymd(); if (d !== shownDay) { shownDay = d; if (!root.contains(document.activeElement)) renderTodo(); else setTimeout(renderTodo, 0); } }, 60000);
  window.hsTodoDaily = () => { const t = ymd(); return dailyList().map((it) => ({ id: it.id, text: it.text, done: doneOn(it, t), streak: streak(it) })); };
  // ---------------- due dates + reminders ----------------
  let dueDraft = '';
  const dueMs = (t) => { const m = t.due ? Date.parse(t.due) : NaN; return isNaN(m) ? 1e15 : m; };
  const pad2 = (n) => String(n).padStart(2, '0');
  const toLocalInput = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const dueState = (t) => { const m = dueMs(t); if (m >= 1e15 || t.done) return ''; if (m < Date.now()) return 'over'; return new Date(m).toDateString() === new Date().toDateString() ? 'today' : ''; };
  const dueLabel = (ms) => { const d = new Date(ms); return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`; };
  function dueChip(t) { const m = dueMs(t); return m >= 1e15 ? '' : `<span class="td-due ${dueState(t)}" title="due ${esc(new Date(m).toLocaleString())}">⏰ ${esc(dueLabel(m))}</span>`; }
  function quickDue(k) {
    const d = new Date();
    if (k === 'today') { d.setHours(18, 0, 0, 0); if (d.getTime() <= Date.now()) d.setHours(23, 59, 0, 0); }
    else if (k === 'tomorrow') { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); }
    else { d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(9, 0, 0, 0); }
    return d.getTime();
  }
  function setDue(t, iso) {
    delete t.reminded;
    if (iso) { t.due = iso; if (Date.parse(iso) <= Date.now()) t.reminded = true; } else delete t.due;
    touch(t); save(); renderTodo();
  }
  function dueDialog(t) {
    const m = document.createElement('div'); m.className = 'td-duedlg';
    m.innerHTML = `<div class="panel"><b>DUE DATE · ${esc(t.text.slice(0, 40))}</b><input type="datetime-local" value="${dueMs(t) < 1e15 ? toLocalInput(dueMs(t)) : ''}"><div class="row"><button class="act" data-ok>SET</button><button class="act" data-no>CANCEL</button></div></div>`;
    document.body.appendChild(m);
    const inp = m.querySelector('input'); inp.focus();
    const ok = () => { const ms = Date.parse(inp.value); m.remove(); if (!isNaN(ms)) setDue(t, new Date(ms).toISOString()); };
    m.querySelector('[data-ok]').addEventListener('click', ok);
    m.querySelector('[data-no]').addEventListener('click', () => m.remove());
    m.addEventListener('click', (e) => { if (e.target === m) m.remove(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') m.remove(); });
  }
  // fire a twr event (mascot); never throws
  const twr = (detail) => { try { document.dispatchEvent(new CustomEvent('twr', { detail })); } catch {} };
  // tow: remember where an element was, re-render, then ask the rabbit to tow the new node from there to its new spot
  const towFrom = (el) => { try { return el ? el.getBoundingClientRect() : null; } catch { return null; } };
  const towTo = (from, el) => { try { if (!from || !el) return; const to = el.getBoundingClientRect(); if (Math.hypot(to.left - from.left, to.top - from.top) < 8) return; twr({ do: 'tow', el, from, to }); } catch {} };
  function moveTask(id, cat) {
    const t = st.tasks.find((x) => x.id === id);
    if (!t || !cat || tcat(t) === cat) return;
    let from = null; try { from = towFrom(root.querySelector(`[data-row="${id}"]`)); } catch {}
    t.cat = cat; touch(t); save(); renderTodo();
    try { towTo(from, root.querySelector(`[data-row="${id}"]`)); } catch {}
  }
  // tiny read-only API for other pages
  // for the rabbit / dock: what is overdue and what is due today (open items only)
  window.hsTodoDue = () => {
    const items = st.tasks.filter((t) => !t.done && dueMs(t) < 1e15).sort((a, b) => dueMs(a) - dueMs(b)).map((t) => ({ id: t.id, text: t.text, due: t.due, overdue: dueState(t) === 'over', today: dueState(t) === 'today' }));
    return { overdue: items.filter((x) => x.overdue).length, today: items.filter((x) => x.today).length, items };
  };
  // reminder: when an item's time comes, say so once (the item remembers it was reminded)
  function checkDue() {
    const now = Date.now(); let hit = false;
    for (const t of st.tasks) {
      if (t.done || !t.due || t.reminded) continue;
      const m = Date.parse(t.due);
      if (isNaN(m) || m > now) continue;
      t.reminded = true; hit = true;
      try { toast(`DUE NOW · ${String(t.text).slice(0, 60).toUpperCase()}`, false, { view: 'todo', item: t.id }); } catch {}
      // HYPERSPACE in the background: a silent Windows notification too; clicking it opens this to-do
      if (document.hidden || !document.hasFocus()) call('todoRemind', String(t.text).slice(0, 200), t.id).catch(() => {});
      twr({ say: `${t.text} is due` });
    }
    if (hit) { save(); if (!root.contains(document.activeElement) || document.activeElement?.tagName !== 'INPUT') renderTodo(); }
  }
  setInterval(checkDue, 30000); setTimeout(checkDue, 5000);
  window.hsTodoOpen = () => st.tasks.filter((t) => !t.done).map((t) => ({ id: t.id, text: t.text, category: catOf(t.cat).name, star: !!t.star }));


  function setQuest(id, on) {
    const q = Q.find((x) => x.id === id), before = rankAt(pct());
    const s = (st.quests[id] ||= {});
    s.done = on; s.at = Date.now();
    if (on) toast(`QUEST COMPLETE · ${q.name.toUpperCase()} · +${XP(q)} XP`);
    // new badges
    const d = done();
    for (const b of BADGES) if (!st.badges[b.id] && b.test(d)) { st.badges[b.id] = Date.now(); setTimeout(() => celebrate('BADGE UNLOCKED', b.name), 900); }
    const after = rankAt(pct());
    if (after > before) setTimeout(() => celebrate('RANK UP', RANKS[after].name), 300);
    st.rank = after;
    save(); render();
  }
  function celebrate(kind, name) {
    const el = document.createElement('div');
    el.className = 'td-celebrate';
    el.innerHTML = `<div><span>${kind}</span><b class="glitch" data-text="${esc(name)}">${esc(name)}</b></div>`;
    document.body.appendChild(el);
    if (!document.body.classList.contains('lite')) for (let k = 0; k < 40; k++) { const g = document.createElement('i'); g.textContent = '⬢✦◈⟁'[k % 4]; g.style.left = `${Math.random() * 100}%`; g.style.animationDelay = `${Math.random() * 0.6}s`; el.appendChild(g); }
    el.addEventListener('click', () => el.remove());
    setTimeout(() => el.remove(), 3200);
  }

  // what's really on this computer (Brave, Proton VPN, Signal…): hints only show when it's found
  let found = {};
  const spotted = (q) => !!q.spot && (!q.need || !!found[q.need]);
  Promise.all([call('todoGet'), call('todoDetect').catch(() => ({}))]).then(([s, f]) => {
    found = f || {};
    if (s) st = { ...st, ...s };
    if (!Array.isArray(st.daily)) st.daily = [];
    // quests HYPERSPACE already knows part of: pre-tick those steps (never the whole quest)
    for (const q of Q) if (q.pre && spotted(q) && !st.quests[q.id]) st.quests[q.id] = { steps: Object.fromEntries(q.pre.map((k) => [k, true])) };
    ensureCats(); render();
  }).catch(render);
  // the phone ticked or added something: reload from todo.json so a later tick here doesn't overwrite it
  if (window.hs && hs.on) hs.on('todo-changed', () => call('todoGet').then((s) => {
    if (!s) return; st = { ...st, ...s }; if (!Array.isArray(st.daily)) st.daily = []; ensureCats(); render();
  }).catch(() => {}));
})();
