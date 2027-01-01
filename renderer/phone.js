// HYPERSPACE on the phone (served by the phone link). Two modes, switched at the top:
//   ⌨ LAPTOP  HOME (the laptop's stats) · MUSIC · CONTROL · FULL (the complete desktop interface)
//   ▣ PHONE   PHONE (this phone) · MUSIC · VJ · LAPTOP (the laptop's stats + controls, when it's around)
// MUSIC keeps its ON PHONE / ON LAPTOP switch in both. In PHONE mode the library is saved on the phone
// (SYNC copies every track and cover over Wi-Fi), so with the app on the home screen it plays with the laptop
// off. That needs the secure address https://hyperspace.local (iPhones only keep web apps that work offline
// from secure sites): the MOBILE MODE card walks through the one-time setup.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pct = (v) => (v == null || isNaN(v) ? '--' : `${Math.round(v)}%`);
  const bytes = (b) => { if (b == null || isNaN(b)) return '—'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return `${b.toFixed(b >= 100 || !i ? 0 : 1)} ${u[i]}`; };
  const core = (cmd, args) => hs.call('core', cmd, args);
  let toastT;
  const toast = (m, bad) => { const t = $('#toast'); t.textContent = m; t.className = `show${bad ? ' bad' : ''}`; clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, 2600); };
  const D = { perf: null, tele: null, vpn: null };
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const SECURE = location.protocol === 'https:' && 'caches' in window;
  const STANDALONE = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const QS = new URLSearchParams(location.search);
  // Brave can't add web apps to the home screen, so its icon is a Shortcuts shortcut opening this page with
  // ?app=brave: that counts as installed. ?via= carries the browser picked on the MOBILE MODE card across to
  // the secure address (each address keeps its own settings)
  const SHORTCUT = QS.get('app') === 'brave';
  const INSTALLED = STANDALONE || SHORTCUT;
  // the secure anywhere address (https://<name>.<tailnet>.ts.net): Tailscale's real certificate, so no setup needed
  const ANYWHERE = SECURE && /\.ts\.net$/i.test(location.hostname);
  if (QS.get('via')) store.set('setup-browser', QS.get('via'));

  // ---------------- the secure, offline-capable app ----------------
  if (SECURE && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  // Add to Home Screen picks up this description, with the pairing key, so the installed app starts paired
  if (SECURE && hs.key?.()) $('#manifest').href = `manifest.webmanifest?k=${encodeURIComponent(hs.key())}`;

  // ---------------- modes + tabs ----------------
  const TABS = {
    laptop: [['hub', '◈', 'HOME'], ['home', '◈', 'STATS'], ['music', '◎', 'MUSIC'], ['files', '▦', 'FILES'], ['notes', '✎', 'NOTES'], ['lists', '☑', 'LISTS'], ['grocery', '🛒︎', 'SHOP'], ['life', '✦', 'LIFE'], ['claude', '✧', 'CLAUDE'], ['more', '◇', 'MORE'], ['control', '⚙', 'CONTROL'], ['full', '⊞', 'FULL']],
    phone: [['hub', '◈', 'HOME'], ['phone', '▣', 'PHONE'], ['music', '◎', 'MUSIC'], ['vj', '✺', 'VJ'], ['files', '▦', 'FILES'], ['notes', '✎', 'NOTES'], ['lists', '☑', 'LISTS'], ['grocery', '🛒︎', 'SHOP'], ['life', '✦', 'LIFE'], ['claude', '✧', 'CLAUDE'], ['more', '◇', 'MORE'], ['laptop', '⌨', 'LAPTOP']],
  };
  // THUMB BAR: seven buttons, HOME in the middle (2026-12-10, the maker: "a home in the middle bottom ... a central hub ... the default
  // tab"). HOME (phone-home.js) shows every page of HYPERSPACE MOBILE; it replaced the MORE drawer.
  // START is where the app lands every time it is opened, the fallback tab, and where the setup card lives: always HOME.
  const MAIN = { laptop: ['notes', 'lists', 'claude', 'hub', 'music', 'files', 'home'], phone: ['notes', 'lists', 'grocery', 'hub', 'music', 'files', 'claude'] };
  const START = () => 'hub';
  const HOME_NAME = { more: 'GIG RADAR' }; // (the old MORE page keeps its id; VAULT and EXPERTS moved into CLAUDE)
  // the groups on HOME. A page that cannot exist here (the laptop has no such add-on) is not listed.
  const GROUPS = ['EVERYDAY', 'MUSIC', 'LAPTOP + DEVICES', 'MONEY', 'WORK', 'CLAUDE', 'OTHER'];
  const GROUP_OF = { notes: 'EVERYDAY', lists: 'EVERYDAY', grocery: 'EVERYDAY', life: 'EVERYDAY', files: 'EVERYDAY', inbox: 'EVERYDAY', jobs: 'EVERYDAY',
    music: 'MUSIC', vj: 'MUSIC', guitar: 'MUSIC', gigdesk: 'WORK',
    phone: 'LAPTOP + DEVICES', home: 'LAPTOP + DEVICES', laptop: 'LAPTOP + DEVICES', control: 'LAPTOP + DEVICES', watch: 'LAPTOP + DEVICES', mouse: 'LAPTOP + DEVICES', screen: 'LAPTOP + DEVICES',
    ops: 'LAPTOP + DEVICES', deep: 'LAPTOP + DEVICES', maps: 'LAPTOP + DEVICES', hardware: 'LAPTOP + DEVICES', full: 'LAPTOP + DEVICES',
    claude: 'CLAUDE', budget: 'MONEY', markets: 'MONEY', more: 'WORK', camp: 'WORK', whiteboard: 'WORK' };
  const FORCED_GROUP = new Set(Object.keys(GROUP_OF)); // (a page's own group choice in addTab never moves one of these)
  const KEYWORDS = { phone: 'this phone battery vitals', home: 'laptop stats cpu gpu temps', control: 'volume mic camera fans power presets keep awake', files: 'photos backup pictures folders', jobs: 'clipboard download convert',
    watch: 'diy watch wrist battery ring find', hub: 'home start everything',
    inbox: 'send files', claude: 'chat timeline threads vault experts', more: 'gig radar bookings pipeline today', full: 'desktop whole interface' };
  const AVAIL_KEY = 'hs-m-avail'; // { tabId: false } = the laptop has no such page (learned from its answers)
  const gone = store.get(AVAIL_KEY, {});
  const qsMode = QS.get('mode');
  let mode = qsMode || store.get('phone-mode', INSTALLED ? 'phone' : 'laptop');
  let tab = null;
  const icon = (id, ic) => (id === 'hub' ? '<img class="tb-mark" src="icons/icon-180.png" alt="">' : window.PhoneIcon ? PhoneIcon(id, ic) : ic);
  const tabBtn = ([id, ic, label], name = label) => (id === 'full' ? `<a href="index.html"><span>${icon(id, ic)}</span>${name}</a>` : `<button data-tab="${id}"${id === 'hub' ? ' class="tb-hub" aria-label="HOME: every page"' : ''}><span>${icon(id, ic)}</span>${name}</button>`);
  function setMode(m, opening) {
    mode = m; store.set('phone-mode', m);
    $$('#mode button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    const byId = new Map(TABS[m].map((x) => [x[0], x]));
    $('#tabs').innerHTML = MAIN[m].map((id) => tabBtn(byId.get(id))).join('');
    pagesChanged();
    $('#top-vpn').classList.toggle('hidden', m === 'phone' && !laptopUp);
    const keep = TABS[m].some(([id]) => id === tab) ? tab : START(m);
    show(opening ? START(m) : store.get(`phone-tab-${m}`, keep)); // (opening the app always lands on HOME)
    renderSetup();
  }
  // the list of pages changed (an add-on's page, or one this laptop does not have): HOME redraws (phone-home.js)
  const pagesChanged = () => dispatchEvent(new Event('hs-tabs-changed'));
  // a tab the laptop cannot have (its add-on is missing) leaves HOME: no dead buttons
  function avail(id, ok) {
    if ((gone[id] !== false) === !!ok) return;
    if (ok) delete gone[id]; else gone[id] = false;
    store.set(AVAIL_KEY, gone); pagesChanged();
  }
  // a tab shows one or more pages (LAPTOP in phone mode = the laptop's stats + its controls)
  const PAGES = { laptop: ['home', 'control'] };
  function show(t) {
    if (!TABS[mode].some(([id]) => id === t && id !== 'full')) t = START(mode);
    tab = t; store.set(`phone-tab-${mode}`, t);
    $$('#tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    // a page that is not on the bar lights HOME up, so you can see where you came from
    $('#tabs .tb-hub')?.classList.toggle('from', !MAIN[mode].includes(t));
    const pages = PAGES[t] || [t];
    $$('.page').forEach((p) => p.classList.toggle('on', pages.includes(p.dataset.page)));
    $('#setup').classList.toggle('off-tab', t !== START(mode)); // the setup card lives on the start tab only
    if (t !== 'music') $('#save-sheet').classList.add('hidden');
    if (t !== 'notes') closeNote();
    if (t === 'notes') loadNotes();
    if (t === 'music') loadLib();
    if (t === 'control' || t === 'laptop') refreshControl();
    if (t === 'phone') renderVitals();
    if (t === 'vj') { PhoneVJ.start(); $('#vj-name').textContent = PhoneVJ.name(); } else PhoneVJ.stop();
    $('main').scrollTop = 0;
    dispatchEvent(new CustomEvent('hs-tab', { detail: t })); // (LISTS, LIFE, CLAUDE, MORE: phone-mobile.js)
  }
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab);
  });
  $('#mode').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b && b.dataset.m !== mode) setMode(b.dataset.m); });

  // ---------------- is the laptop around? ----------------
  // The status line in the top bar always says; after 5 quiet seconds a card names the likely cause and the one thing to do.
  // The X on the card makes it small again (the status line stays red); tapping the status line brings the card back.
  let laptopUp = false, ping = null, lostSince = Date.now(), lostSmall = false, seenAt = store.get('hs-seen', 0), seenSaved = 0;
  let tryFrom = Date.now(), diag = null, diagRun = null, notPaired = false;
  const onTailnet = () => /^100\./.test(location.hostname) || /\.ts\.net$/i.test(location.hostname) || !!hs.tailnet;
  const agoText = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just now' : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  // One quick knock on the laptop's front door (/setup/info, answered by HYPERSPACE itself, no key needed). Only what it
  // shows is reported: an answer, a quick failure, or nothing for 4 s. (fetch cannot tell "refused" from "unreachable",
  // so a quick network error is only called quick.)
  async function probe() {
    const t0 = performance.now(), c = new AbortController(), to = setTimeout(() => c.abort(), 4000);
    try {
      const r = await fetch(`/setup/info?now=${Date.now()}`, { cache: 'no-store', signal: c.signal });
      if (r.status === 429) return { kind: 'locked' };
      let j = null; try { j = await r.json(); } catch {}
      return { kind: j && j.port !== undefined ? 'door' : 'other' };
    } catch { return { kind: c.signal.aborted ? 'timeout' : performance.now() - t0 < 2500 ? 'fast' : 'timeout' }; }
    finally { clearTimeout(to); }
  }
  function checks() {
    if (!diagRun) diagRun = probe().then((d) => { diag = d; renderLost(); }).finally(() => { diagRun = null; });
    return diagRun;
  }
  // [what is going on, the one thing to do]
  function reason() {
    if (navigator.onLine === false) return ['This phone has no internet connection right now.', 'Switch on Wi-Fi or mobile data.'];
    if (!diag) return ['Checking what is wrong…', ''];
    const t = onTailnet();
    if (diag.kind === 'locked') return ['The laptop is not letting this phone in for a while, after some wrong pairing tries.', 'Try again in about 15 minutes.'];
    if (diag.kind === 'door') return ['The laptop answers, but HYPERSPACE is not ready to talk yet.', 'Wait a minute, then tap RECONNECT.'];
    if (diag.kind === 'other') return ['Something answers at this address, but it does not look like HYPERSPACE.', 'Open HYPERSPACE on the laptop, then tap RECONNECT.'];
    if (diag.kind === 'fast') return t
      ? ['This phone could not reach the laptop over Tailscale.', 'Check that Tailscale is switched on in this phone. If it is, open HYPERSPACE on the laptop.']
      : ['The connection to the laptop was turned away at once.', 'Open HYPERSPACE on the laptop, and check this phone is on the same Wi-Fi.'];
    return ['No answer at all.', `The laptop may be asleep or off, or HYPERSPACE may be closed. Wake it and open HYPERSPACE.${t ? ' Also check Tailscale is on in this phone.' : ' Also check this phone is on the same Wi-Fi.'}`];
  }
  function renderLost() {
    const el = $('#lost'), st = $('#top-stat'); if (!el) return;
    const seenTxt = seenAt ? `last seen ${agoText(seenAt)}` : 'not seen yet on this phone';
    const long = !laptopUp && !notPaired && Date.now() - lostSince >= 5000; // (not paired has its own screen)
    const hereOnly = hs.plain && diag?.kind === 'door'; // (the plain address: the laptop is there, it just needs the secure link)
    let cls = 'amber', txt = 'laptop: checking…';
    if (laptopUp) { cls = ''; txt = 'laptop: connected'; lostSmall = false; diag = null; }
    else if (hereOnly) txt = 'laptop: here · use the secure link';
    else if (long) { cls = 'red'; txt = `laptop: ${seenTxt}`; }
    if (st) { st.className = `stat ${cls}`; st.lastElementChild.textContent = txt; }
    if (!long || hereOnly) { el.classList.add('hidden'); return; }
    if (!diag && !diagRun) checks();
    el.classList.toggle('hidden', lostSmall);
    const [why, todo] = reason();
    $('#lost-seen').textContent = seenAt ? `Last seen ${agoText(seenAt)} (${new Date(seenAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}).` : 'This phone has not seen the laptop yet.';
    $('#lost-why').textContent = why;
    $('#lost-do').textContent = todo;
  }
  $('#lost-x').addEventListener('click', () => { lostSmall = true; renderLost(); });
  $('#top-stat').addEventListener('click', () => { if (laptopUp) return; lostSmall = false; diag = null; renderLost(); });
  setInterval(renderLost, 1000);
  $('#lost-go').addEventListener('click', async () => {
    const b = $('#lost-go'); b.disabled = true; b.textContent = 'LOOKING…';
    lostSmall = false; tryFrom = Date.now(); diag = null; hs.retry?.(); pollLoop(); renderLost();
    await tick();
    if (!laptopUp) {
      await checks();
      // the laptop answers a plain knock but the app is still stuck: start the app fresh once (what you typed is saved first)
      let again = false; try { again = Date.now() - (+sessionStorage.getItem('hs-fresh') || 0) < 120e3; } catch {}
      if (diag?.kind === 'door' && !again) { try { sessionStorage.setItem('hs-fresh', String(Date.now())); } catch {} saveNote(); location.reload(); return; }
    }
    b.disabled = false; b.textContent = '⟳ RECONNECT';
    renderLost();
  });
  function setUp(v) {
    if (v) { seenAt = Date.now(); if (seenAt - seenSaved > 15e3) { seenSaved = seenAt; store.set('hs-seen', seenAt); } }
    if (v === laptopUp) return;
    laptopUp = v;
    if (!v) { lostSince = tryFrom = Date.now(); store.set('hs-seen', seenAt); } else { tryFrom = Date.now(); lostSmall = false; }
    $('#top-link').classList.toggle('on', v);
    $('#top-vpn').classList.toggle('hidden', mode === 'phone' && !v);
    renderLost();
    renderList(); renderPlayer(); renderVitals();
    if (v && tab === 'notes') loadNotes();
    // keep a fresh copy of LISTS on the phone whenever the laptop is around, so it's there when it isn't
    dispatchEvent(new CustomEvent('hs-up', { detail: v })); // (phone-mobile.js keeps its copies fresh)
    if (NE.id && !NE.dirty) noteLine();
    renderBox();
    if (v) { if (mode === 'phone' && SECURE && store.get('auto-sync', true)) setTimeout(() => sync(false), 3000); }
  }
  let tickP = null;
  function tick() { return tickP || (tickP = look().finally(() => { tickP = null; })); } // (the last look is still waiting: share it, don't stack them up)
  // back in the app, or the phone found a network again: look right away instead of waiting, and go back to the fast pace
  hs.on('wake', () => { tryFrom = Date.now(); pollLoop(); tick(); if (!laptopUp && diag) { diag = null; renderLost(); } if (tab === 'notes') loadNotes(); if (tab === 'lists') window.PhoneMobile?.loadTodo(); });
  // FAST OPEN: the laptop's last stats show at once (marked with their time) until it answers again
  const perfSaved = store.get('hs-m-perf', null);
  let perfAt = 0, perfKept = 0;
  if (perfSaved && perfSaved.p && perfSaved.p.mem) { D.perf = perfSaved.p; perfAt = perfSaved.at || 0; }
  async function look() {
    const t0 = performance.now();
    try {
      D.perf = await hs.call('perf'); ping = Math.round(performance.now() - t0); perfAt = Date.now();
      if (perfAt - perfKept > 30e3) { perfKept = perfAt; store.set('hs-m-perf', { at: perfAt, p: D.perf }); }
      notPaired = false; setUp(true);
    } catch (e) { notPaired = e.message === 'not paired'; setUp(false); }
    renderLost();
    renderHome();
    if (tab === 'phone') renderVitals();
  }
  // every 2.5 s while the laptop answers; after a minute of no answer only every 20 s (the page coming back to the
  // front, RECONNECT or an answer puts it back to normal at once)
  let pollT = null;
  const pollWait = () => (!laptopUp && Date.now() - tryFrom > 60e3 ? 20e3 : 2500);
  function pollLoop() { clearTimeout(pollT); pollT = setTimeout(async () => { await tick(); pollLoop(); }, pollWait()); }
  pollLoop();

  // ---------------- HOME (the laptop) ----------------
  const tiles = [
    ['vpn', 'wide', 'VPN'], ['temps', 'wide', 'TEMPS'], ['cpu', '', 'CPU'], ['gpu', '', 'GPU'], ['ram', '', 'MEMORY'],
    ['fans', '', 'FANS'], ['net', 'wide', 'NETWORK'], ['batt', '', 'BATTERY'], ['up', '', 'UPTIME'],
  ];
  $('#home').innerHTML = tiles.map(([id, w, h]) => `<div class="tile ${w}" id="t-${id}"><div class="h">${h} <em></em></div><div class="big">--</div><div class="sub"></div></div>`).join('');
  const T = (id) => ({ el: $(`#t-${id}`), big: $(`#t-${id} .big`), sub: $(`#t-${id} .sub`), em: $(`#t-${id} em`) });
  function heat(el, v, lim) { el.classList.toggle('hot', v != null && v >= lim); el.classList.toggle('warm', v != null && v >= lim - 8 && v < lim); }
  function renderHome() {
    const p = D.perf, t = D.tele, v = D.vpn;
    let st = $('#home-stale');
    if (!st) { st = document.createElement('div'); st.id = 'home-stale'; st.className = 'stale-note'; $('#home').before(st); }
    st.textContent = p && !laptopUp && perfAt ? `AS OF ${new Date(perfAt).toLocaleString([], { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })} · WAITING FOR THE LAPTOP` : '';
    st.classList.toggle('hidden', !st.textContent);
    const vp = T('vpn');
    vp.el.classList.toggle('vpn-on', !!v?.on); vp.el.classList.toggle('vpn-off', !!v && !v.on);
    vp.big.textContent = !v ? '…' : v.on ? `${v.provider || 'VPN'} ON` : 'NOT PROTECTED';
    vp.sub.textContent = !v ? '' : v.on ? `${v.adapter} · tunnel ${v.ip}` : v.apps?.length ? `${v.apps.join(', ')} open, not connected` : 'no VPN connected';
    const pill = $('#top-vpn');
    pill.className = `pill vpn ${v ? (v.on ? 'on' : 'off') : ''}${mode === 'phone' && !laptopUp ? ' hidden' : ''}`;
    pill.textContent = !v ? 'VPN' : v.on ? '⛨ VPN' : '⚠ VPN';
    pill.title = !v ? '' : v.on ? `${v.provider || 'VPN'} on` : 'the laptop is not on a VPN';
    const c = t?.cpu?.temp, g = t?.gpuTemp, a = t?.alarm, tm = T('temps');
    tm.big.innerHTML = `<span class="tc">${c != null ? c + '°' : '--'}</span> <small>CPU</small> &nbsp; <span class="tg">${g != null ? g + '°' : '--'}</span> <small>GPU</small>`;
    heat($('.tc', tm.el), c, a?.cpuLimit ?? 95); heat($('.tg', tm.el), g, a?.gpuLimit ?? 87);
    tm.sub.textContent = a?.active ? '⚠ OVERHEAT PROTOCOL ACTIVE' : '';
    if (p) {
      const cpu = T('cpu'); cpu.big.textContent = pct(p.cpu); cpu.sub.textContent = t?.cpu?.clock ? `${(t.cpu.clock / 1000).toFixed(1)} GHz` : '';
      const gpu = T('gpu'); gpu.big.textContent = pct(t?.gpu?.util ?? p.gpu); gpu.sub.textContent = t?.gpu?.memUsed ? `VRAM ${bytes(t.gpu.memUsed)}` : '';
      const ram = T('ram'); ram.big.textContent = pct((p.mem.used / p.mem.total) * 100); ram.sub.textContent = `${bytes(p.mem.used)} / ${bytes(p.mem.total)}`;
      const net = T('net'); net.big.textContent = `↓ ${bytes(p.net?.rx)}/s`; net.sub.textContent = `↑ ${bytes(p.net?.tx)}/s`;
      const b = T('batt'); b.big.textContent = p.battery ? pct(p.battery.pct) : '—'; b.sub.textContent = p.battery ? (p.battery.charging ? 'charging' : 'on battery') : 'no battery';
      const u = T('up'), s = p.uptime || 0; u.big.textContent = `${Math.floor(s / 86400) ? Math.floor(s / 86400) + 'd ' : ''}${Math.floor((s % 86400) / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
    }
    const f = T('fans');
    f.big.textContent = t?.cpu?.fanRpm != null ? `${t.cpu.fanRpm}` : '--';
    f.sub.textContent = `GPU ${t?.gpuFanRpm ?? '--'} rpm`; f.em.textContent = (t?.fans?.mode || '').toUpperCase();
    $('#fan-rpm').textContent = t?.cpu?.fanRpm != null ? `${t.cpu.fanRpm} / ${t.gpuFanRpm ?? '--'} rpm` : '';
  }
  hs.on('telemetry', (t) => { D.tele = t; });
  hs.on('vpn', (v) => { D.vpn = v; renderHome(); });

  // ---------------- the library: from the laptop, or saved on the phone ----------------
  const CAM = { Abm: '1A', 'G#m': '1A', Ebm: '2A', 'D#m': '2A', Bbm: '3A', 'A#m': '3A', Fm: '4A', Cm: '5A', Gm: '6A', Dm: '7A', Am: '8A', Em: '9A', Bm: '10A', 'F#m': '11A', Gbm: '11A', Dbm: '12A', 'C#m': '12A',
    B: '1B', 'F#': '2B', Gb: '2B', Db: '3B', 'C#': '3B', Ab: '4B', 'G#': '4B', Eb: '5B', 'D#': '5B', Bb: '6B', 'A#': '6B', F: '7B', C: '8B', G: '9B', D: '10B', A: '11B', E: '12B' };
  const cam = (k) => CAM[(k || '').trim()] || '';
  const clean = (s) => String(s || '').replace(/_/g, ' ').replace(/\s*(klickaud|\(?free\s*(dl|download)\)?|\[free\s*(dl|download)\])\s*/gi, ' ').replace(/\s{2,}/g, ' ').trim();
  const M = { tracks: [], byId: new Map(), playlists: [], view: [], shown: 120, out: store.get('phone-out', 'phone'), queue: [], qi: -1, laptop: null, saved: new Set() };
  const trackKey = (id) => `/media/track/${encodeURIComponent(id)}`;
  const artKey = (id) => `/media/art/${encodeURIComponent(id)}`;
  const music = () => (SECURE ? caches.open('hs-music') : null);

  async function savedIds() {
    if (!SECURE) return new Set();
    const c = await music();
    return new Set((await c.keys()).map((r) => new URL(r.url).pathname).filter((p) => p.startsWith('/media/track/')).map((p) => decodeURIComponent(p.slice(13))));
  }
  function useLib(L) {
    M.tracks = L.tracks.map((t) => ({ ...t, title: clean(t.title), artist: clean(t.artist), cam: cam(t.key) }));
    M.byId = new Map(M.tracks.map((t) => [t.id, t]));
    M.playlists = L.playlists || [];
    // SET PREP (phone-prep.js): stars / tags / note; changes still waiting on the phone show on top
    M.prepTags = Array.isArray(L.prepTags) ? L.prepTags : [];
    for (const [id, p] of Object.entries(PhoneBox.pendingPrep?.() || {})) { const t = M.byId.get(id); if (t) Object.assign(t, p); }
    const kids = new Map();
    for (const p of M.playlists) { const k = p.parent || 'root'; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(p); }
    const opts = [];
    const walk = (parent, depth) => (kids.get(parent) || []).forEach((p) => {
      if (p.kind === 1) { opts.push(`<option disabled>${'  '.repeat(depth)}▸ ${esc(p.name)}</option>`); walk(p.id, depth + 1); }
      else opts.push(`<option value="${esc(p.id)}">${'  '.repeat(depth)}${esc(p.name)} (${p.tracks.length})</option>`);
    });
    walk('root', 0);
    $('#pl').innerHTML = '<option value="">ALL TRACKS</option>' + prepOpts() + (opts.length ? `<optgroup label="PLAYLISTS">${opts.join('')}</optgroup>` : '');
    $('#pl').value = store.get('phone-pl', '');
    filter();
  }
  let libLoading = null;
  function loadLib(fresh = false) {
    if (libLoading && !fresh) return libLoading;
    libLoading = (async () => {
      M.saved = await savedIds().catch(() => new Set());
      // FAST OPEN: the copy saved on the phone shows at once, the laptop's answer replaces it when it comes
      // (was: wait for the laptop first, up to its time limit, and only then fall back to the saved copy)
      const meta = 'caches' in window ? await caches.open('hs-meta').catch(() => null) : null;
      let shown = null;
      if (meta && !M.tracks.length) {
        try { const r = await meta.match('/meta/library'); if (r) { shown = await r.text(); useLib(JSON.parse(shown)); } } catch { shown = null; }
      }
      try {
        const L = await hs.call('libLite');
        const txt = JSON.stringify(L);
        if (txt !== shown) useLib(L); // (the same library as the saved copy: no redraw under the thumb)
        if (meta) meta.put('/meta/library', new Response(txt, { headers: { 'Content-Type': 'application/json' } })).catch(() => {});
      } catch (e) {
        // the laptop is away: the saved copy (already showing if there is one)
        if (!shown && !M.tracks.length) { $('#count').textContent = SECURE ? 'the laptop is away and nothing is saved on this phone yet: SYNC while on its Wi-Fi' : `couldn't reach the laptop (${e.message})`; libLoading = null; }
      }
    })();
    return libLoading;
  }
  // SET PREP lists: new in the last 30 days, starred, 4+ stars, with a note, each tag
  function prepOpts() {
    const n = (f) => M.tracks.filter(f).length, starred = n((t) => t.stars > 0), noted = n((t) => t.note);
    const tags = M.prepTags.length ? M.prepTags : [...new Set(M.tracks.flatMap((t) => t.tags || []))].map((tag) => ({ tag }));
    const o = ['<option value="prep:new">NEW · LAST 30 DAYS</option>'];
    if (starred) o.push(`<option value="prep:stars">☆ STARRED (${starred})</option>`, `<option value="prep:top">☆ 4+ STARS (${n((t) => t.stars >= 4)})</option>`);
    if (noted) o.push(`<option value="prep:notes">WITH A NOTE (${noted})</option>`);
    for (const { tag } of tags.slice(0, 60)) o.push(`<option value="prep:tag:${esc(tag)}"># ${esc(tag)} (${n((t) => (t.tags || []).includes(tag))})</option>`);
    return `<optgroup label="SET PREP">${o.join('')}</optgroup>`;
  }
  function prepList(pl) {
    const byNew = (a, b) => String(b.added).localeCompare(String(a.added));
    if (pl === 'prep:new') { const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10); return M.tracks.filter((t) => String(t.added || '') >= since).sort(byNew); }
    if (pl === 'prep:stars') return M.tracks.filter((t) => t.stars > 0).sort((a, b) => b.stars - a.stars || byNew(a, b));
    if (pl === 'prep:top') return M.tracks.filter((t) => t.stars >= 4).sort((a, b) => b.stars - a.stars || byNew(a, b));
    if (pl === 'prep:notes') return M.tracks.filter((t) => t.note).sort(byNew);
    if (pl.startsWith('prep:tag:')) { const tag = pl.slice(9); return M.tracks.filter((t) => (t.tags || []).includes(tag)).sort(byNew); }
    return [];
  }
  function filter() {
    const pl = $('#pl').value;
    let list = pl.startsWith('prep:') ? prepList(pl) : pl ? (M.playlists.find((p) => p.id === pl)?.tracks || []).map((id) => M.byId.get(id)).filter(Boolean) : [...M.tracks].sort((a, b) => String(b.added).localeCompare(String(a.added)));
    const q = $('#q').value.trim().toLowerCase();
    for (const tok of q.split(/\s+/).filter(Boolean)) {
      let m;
      if ((m = tok.match(/^bpm:(\d+)(?:-(\d+))?$/))) { const lo = +m[1], hi = m[2] ? +m[2] : null; list = list.filter((t) => (hi ? t.bpm >= lo && t.bpm <= hi : Math.abs(t.bpm - lo) <= 1.5)); }
      else if ((m = tok.match(/^key:(\d{1,2}[ab])$/))) list = list.filter((t) => t.cam.toLowerCase() === m[1]);
      else if (tok === 'saved' || tok === 'offline') list = list.filter((t) => M.saved.has(t.id));
      else if ((m = tok.match(/^tag:(.+)$/))) list = list.filter((t) => (t.tags || []).some((x) => x.includes(m[1])));
      else if ((m = tok.match(/^(?:☆|★|stars:)(\d)$/))) list = list.filter((t) => (t.stars || 0) >= +m[1]);
      else list = list.filter((t) => `${t.title} ${t.artist} ${t.genre || ''} ${(t.tags || []).join(' ')} ${t.note || ''}`.toLowerCase().includes(tok));
    }
    M.view = list;
    M.shown = 120;
    renderList();
  }
  function renderList() {
    if (!M.tracks.length) return;
    const cur = curId(), off = !laptopUp;
    const nSaved = M.view.filter((t) => M.saved.has(t.id)).length;
    $('#count').textContent = `${M.view.length} track${M.view.length === 1 ? '' : 's'}${SECURE ? ` · ${nSaved} on this phone` : ''}${M.out === 'laptop' ? ' · tap to play on the laptop' : off ? ' · laptop away: saved tracks play' : ''}`;
    $('#save-files').textContent = M.view.length === 1 ? '⇩ SAVE THIS TRACK TO FILES' : `⇩ SAVE THESE ${M.view.length} TO FILES`;
    $('#list').innerHTML = M.view.slice(0, M.shown).map((t, i) => {
      const has = M.saved.has(t.id), dead = off && !has;
      return `<div class="row${t.id === cur ? ' cur' : ''}${dead ? ' dead' : ''}" data-i="${i}">
        <i class="art" ${t.art ? `style="background-image:url('${hs.media('art', t.id)}')"` : ''}></i>
        <div class="n"><div class="t">${esc(t.title)}</div><div class="a">${esc(t.artist || '')}${t.stars ? ` <b class="pp-st">${'☆'.repeat(t.stars)}</b>` : ''}${(t.tags || []).slice(0, 3).map((g) => ` <i class="pp-tg">#${esc(g)}</i>`).join('')}${t.note ? ' <i class="pp-tg">✎</i>' : ''}</div></div>
        <div class="k"><b>${t.bpm ? Math.round(t.bpm) : ''}</b><br>${esc(t.cam)}${SECURE ? `<br><i class="sv${has ? ' on' : ''}">${has ? '●' : '○'}</i>` : ''}</div></div>`;
    }).join('') + (M.view.length > M.shown ? `<button class="more">SHOW ${Math.min(200, M.view.length - M.shown)} MORE</button>` : '');
  }
  let qT;
  $('#q').addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(filter, 180); });
  $('#pl').addEventListener('change', () => { store.set('phone-pl', $('#pl').value); filter(); });
  $('#list').addEventListener('click', (e) => {
    if (e.target.closest('.more')) { M.shown += 200; return renderList(); }
    const row = e.target.closest('.row');
    if (!row) return;
    if (held) { held = false; return; } // that was a hold: SAVE TO FILES, not play
    const i = +row.dataset.i, t = M.view[i];
    if (M.out === 'laptop') {
      if (!laptopUp) return toast('THE LAPTOP IS AWAY', true);
      const ids = M.view.slice(Math.max(0, i - 50), i + 250).map((x) => x.id);
      hs.call('crateRemote', 'play', { id: t.id, ids }).then(() => toast(`▶ ON LAPTOP · ${t.title.toUpperCase()}`)).catch((er) => toast(er.message, true));
    } else {
      M.queue = M.view.slice(); M.orig = null;
      if (M.shuffle) { shuffleFrom(i); playAt(0); } else playAt(i);
    }
  });
  function setOut(o) {
    M.out = o; store.set('phone-out', o);
    $$('#out button').forEach((b) => b.classList.toggle('on', b.dataset.v === o));
    if (o === 'laptop') audio.pause();
    renderPlayer(); renderList();
  }
  $('#out').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setOut(b.dataset.v); });

  // ----- SAVE TO FILES: real copies in the iPhone's Files app -----
  // The laptop packs the shown list into a .zip (one track: the file itself). The links go on a sheet to tap by hand,
  // since a browser only saves a download the user tapped. Tapping the .zip in Files unzips it into a folder.
  const where = 'It goes to the <b>Files</b> app: from Brave, <b>On My iPhone → Brave → Downloads</b>.';
  function saveSheet(html) { $('#save-body').innerHTML = html; $('#save-sheet').classList.remove('hidden'); }
  $('#save-x').addEventListener('click', () => $('#save-sheet').classList.add('hidden'));
  function saveOne(t) {
    if (!laptopUp) return toast('SAVING TO FILES NEEDS THE LAPTOP ON THIS WI-FI', true);
    saveSheet(`<a class="act" href="${esc(hs.media('track', t.id))}&dl=1" download>⇩ ${esc(t.artist ? `${t.artist} - ${t.title}` : t.title)}</a><p>${where}</p>`);
  }
  $('#save-files').addEventListener('click', async () => {
    const list = M.view;
    if (!list.length) return toast('NOTHING TO SAVE', true);
    if (list.length === 1) return saveOne(list[0]);
    if (!laptopUp) return toast('SAVING TO FILES NEEDS THE LAPTOP ON THIS WI-FI', true);
    const pl = M.playlists.find((p) => p.id === $('#pl').value);
    const name = [pl ? pl.name : 'HYPERSPACE', $('#q').value.trim()].filter(Boolean).join(' - ');
    saveSheet(`<p>packing ${list.length} tracks…</p>`);
    try {
      const r = await fetch('/media/zip', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HS-Key': hs.key() || '' }, body: JSON.stringify({ ids: list.map((t) => t.id), name }) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || `HTTP ${r.status}`);
      if (!j.parts.length) throw new Error("none of these files are on the laptop's disk");
      saveSheet(j.parts.map((p) => `<a class="act" href="${esc(p.url)}" download>⇩ ${esc(p.name)} · ${p.count} tracks · ${bytes(p.size)}</a>`).join('')
        + `<p>${where} Tap the .zip there and it opens into a folder of the real files.${j.parts.length > 1 ? ' It comes in parts because one .zip holds up to 4 GB: tap each.' : ''}${j.missing ? ` ${j.missing} track${j.missing === 1 ? " wasn't" : "s weren't"} found on the laptop.` : ''}</p>`);
    } catch (e) { saveSheet(`<p class="bad">couldn't pack them: ${esc(e.message)}</p>`); }
  });
  // hold a track: save just that one
  let holdT = null, held = false, hx = 0, hy = 0;
  $('#list').addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.row');
    if (!row) return;
    held = false; hx = e.clientX; hy = e.clientY;
    clearTimeout(holdT);
    holdT = setTimeout(() => { const t = M.view[+row.dataset.i]; if (t) { held = true; saveOne(t); } }, 600);
  });
  $('#list').addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - hx) + Math.abs(e.clientY - hy) > 12) clearTimeout(holdT); });
  ['pointerup', 'pointercancel'].forEach((ev) => $('#list').addEventListener(ev, () => clearTimeout(holdT)));
  $('#list').addEventListener('contextmenu', (e) => { if (e.target.closest('.row')) e.preventDefault(); });

  // ----- on the phone: from what's saved here, else streamed from the laptop -----
  const audio = $('#audio');
  let blobUrl = null;
  const phoneTrack = () => M.queue[M.qi] || null;
  async function srcFor(t) {
    if (SECURE) {
      const r = await (await music()).match(trackKey(t.id));
      if (r) { if (blobUrl) URL.revokeObjectURL(blobUrl); blobUrl = URL.createObjectURL(await r.blob()); return blobUrl; }
    }
    if (!laptopUp) return null;
    return hs.media('track', t.id);
  }
  async function playAt(i, tries = 0) {
    const t = M.queue[i];
    if (!t) return;
    const src = await srcFor(t);
    if (!src) { // not saved and the laptop is away: skip ahead to one that is
      if (tries < M.queue.length) return playAt(i + 1, tries + 1);
      return toast('NOTHING SAVED ON THIS PHONE YET', true);
    }
    M.qi = i;
    audio.src = src;
    audio.play().catch((e) => toast(`can't play: ${e.message}`, true));
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist || '', album: 'HYPERSPACE · CRATE', artwork: t.art ? [{ src: new URL(hs.media('art', t.id), location.href).href, sizes: '500x500', type: 'image/jpeg' }] : [] });
    }
    renderPlayer(); renderList(); renderQueue();
  }
  // SHUFFLE (like Spotify: what's playing stays, the rest of the list is mixed after it; off puts the list back)
  // and REPEAT (off → all → one). On the phone only: the laptop's player has its own.
  M.shuffle = !!store.get('phone-shuf', false); M.repeat = store.get('phone-rep', 'off'); M.orig = null;
  function shuffleFrom(i) {
    const cur = M.queue[i], rest = M.queue.filter((_, k) => k !== i);
    for (let k = rest.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [rest[k], rest[j]] = [rest[j], rest[k]]; }
    M.orig = M.queue.slice(); M.queue = cur ? [cur, ...rest] : rest; M.qi = cur ? 0 : -1;
  }
  function unshuffle() {
    if (!M.orig) return;
    const cur = phoneTrack(); M.queue = M.orig; M.orig = null; M.qi = cur ? M.queue.indexOf(cur) : -1;
  }
  function phoneNext(auto) {
    if (auto && M.repeat === 'one') { audio.currentTime = 0; return audio.play().catch(() => {}); }
    if (M.qi < M.queue.length - 1) return playAt(M.qi + 1);
    if (M.repeat !== 'off' && M.queue.length) return playAt(0);
    if (!auto) toast('END OF THE LIST');
  }
  function phonePrev() {
    if (audio.currentTime > 4 || M.qi <= 0) { audio.currentTime = 0; return; }
    playAt(M.qi - 1);
  }
  audio.addEventListener('ended', () => phoneNext(true));
  audio.addEventListener('play', renderPlayer);
  audio.addEventListener('pause', renderPlayer);
  audio.addEventListener('loadedmetadata', renderPlayer);
  audio.addEventListener('timeupdate', () => {
    if (M.out !== 'phone' || !('mediaSession' in navigator) || !audio.duration || !navigator.mediaSession.setPositionState) return;
    try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: 1 }); } catch {}
  });
  // the lock screen / Control Center buttons
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession, on = (a, fn) => { try { ms.setActionHandler(a, fn); } catch {} };
    on('play', () => audio.play());
    on('pause', () => audio.pause());
    on('nexttrack', () => phoneNext());
    on('previoustrack', () => phonePrev());
    on('seekto', (d) => { audio.currentTime = d.seekTime; });
    on('seekbackward', (d) => { audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10)); });
    on('seekforward', (d) => { audio.currentTime = Math.min(audio.duration || 1e9, audio.currentTime + (d.seekOffset || 10)); });
  }

  // ----- on the laptop -----
  hs.on('crate-now', (c) => { M.laptop = c; M.lapAt = performance.now(); if (M.out === 'laptop') { renderPlayer(); renderList(); } });
  hs.call('crateNow').then((c) => { M.laptop = c; M.lapAt = performance.now(); renderPlayer(); }).catch(() => {});

  // ----- the MINI PLAYER and NOW PLAYING -----
  const curId = () => (M.out === 'laptop' ? M.laptop?.id : phoneTrack()?.id);
  const lapNow = () => (laptopUp ? M.laptop : null);
  const curTrack = () => (M.out === 'laptop' ? lapNow() : phoneTrack());
  const isPlaying = () => (M.out === 'laptop' ? !!lapNow()?.playing : !!phoneTrack() && !audio.paused);
  // where we are in the track: the phone's own audio, or the laptop's last report moved on by the time since
  function timeNow() {
    if (M.out === 'laptop') {
      const t = lapNow(); if (!t) return { pos: 0, len: 0 };
      const pos = (t.pos || 0) + (t.playing && M.lapAt ? (performance.now() - M.lapAt) / 1000 : 0);
      return { pos: Math.min(pos, t.len || pos), len: t.len || 0 };
    }
    return { pos: audio.currentTime || 0, len: audio.duration || phoneTrack()?.len || 0 };
  }
  const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const NP = { open: false, seeking: false, seekF: 0, raf: 0 };
  const np = $('#np'), mini = $('#player'), stage = $('#np-stage');
  // one tiny tap feeling: Android vibrates; iPhone (no vibrate there) gets the iOS 18 switch-checkbox tap
  function haptic() { try { if (navigator.vibrate) navigator.vibrate(8); else $('#haptic-l').click(); } catch {} }
  function progress() {
    const { pos, len } = timeNow(), f = NP.seeking ? NP.seekF : len ? Math.min(1, pos / len) : 0;
    $('#p-prog i').style.transform = `scaleX(${f})`;
    if (!NP.open) return;
    $('#np-fill').style.transform = `scaleX(${f})`;
    $('#np-knob').style.transform = `translateX(${f * $('#np-seek').clientWidth}px)${NP.seeking ? ' scale(1.5)' : ''}`;
    const p = f * len;
    $('#np-pos').textContent = mmss(p); $('#np-left').textContent = `-${mmss(len - p)}`;
  }
  // smooth bars: redraw every frame while something plays (or the scrubber is held), stop otherwise
  function npTick() { progress(); NP.raf = (isPlaying() || NP.seeking) && !document.hidden ? requestAnimationFrame(npTick) : 0; }
  function kick() { if (!NP.raf) NP.raf = requestAnimationFrame(npTick); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { progress(); kick(); } });
  function renderPlayer() {
    const lap = M.out === 'laptop', t = curTrack();
    mini.classList.toggle('hidden', !t);
    if (!t) { if (NP.open) closeNP(); return; }
    const full = M.byId.get(t.id) || t, art = (full.art ?? t.art) ? `url('${hs.media('art', t.id)}')` : '';
    const playing = isPlaying(), title = full.title || t.title || '', artist = full.artist || t.artist || '';
    $('#p-title').textContent = title;
    $('#p-sub').textContent = [lap ? 'LAPTOP' : 'PHONE', artist, full.bpm ? `${Math.round(full.bpm)} BPM` : null].filter(Boolean).join(' · ');
    $('#p-art').style.backgroundImage = art;
    $('#p-play').textContent = $('#np-play').textContent = playing ? '❚❚' : '▶';
    $('#np-title').textContent = title || 'untitled'; $('#np-artist').textContent = artist;
    $('#np-art').style.backgroundImage = art; $('#np-art').classList.toggle('has', !!art);
    const bpm = full.bpm || t.bpm, key = full.cam || t.key;
    $('#np-chips').innerHTML = [bpm ? `${Math.round(bpm)} BPM` : '', key || '', full.stars ? '☆'.repeat(full.stars) : '', ...(full.tags || []).slice(0, 4).map((g) => `#${g}`)].filter(Boolean).map((c) => `<em>${esc(c)}</em>`).join('')
      + '<button class="pp-chip" id="np-prep" aria-label="set prep: stars, tags, note">PREP</button>';
    $('#np-where').textContent = lap ? 'PLAYING ON THE LAPTOP' : 'PLAYING ON THIS PHONE';
    np.classList.toggle('playing', playing);
    $('#np-shuf').classList.toggle('on', !lap && M.shuffle); $('#np-rep').classList.toggle('on', !lap && M.repeat !== 'off'); $('#np-rep').classList.toggle('one', !lap && M.repeat === 'one');
    $('#np-shuf').classList.toggle('off', lap); $('#np-rep').classList.toggle('off', lap);
    if ('mediaSession' in navigator && !lap) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    progress(); kick();
  }
  // SET PREP (phone-prep.js) reaches the library and the player through this
  window.PhoneMusic = {
    track: () => { const t = curTrack(); return t ? M.byId.get(t.id) || t : null; },
    byId: (id) => M.byId.get(id), tags: () => M.prepTags || [], setTags: (l) => { if (Array.isArray(l)) M.prepTags = l; },
    redraw: () => {
      const v = $('#pl').value, g = $('#pl').querySelector('optgroup[label="SET PREP"]');
      if (g) g.outerHTML = prepOpts();
      $('#pl').value = v; if ($('#pl').value !== v) $('#pl').value = '';
      filter(); renderPlayer();
    },
  };
  const cmd = (a, arg) => hs.call('crateRemote', a, arg).catch((e) => toast(e.message, true));
  const doPlay = () => (M.out === 'laptop' ? cmd('toggle') : audio.paused ? audio.play().catch((e) => toast(`can't play: ${e.message}`, true)) : audio.pause());
  const doNext = () => (M.out === 'laptop' ? cmd('next') : phoneNext());
  const doPrev = () => (M.out === 'laptop' ? cmd('prev') : phonePrev());
  function seekTo(f) {
    f = Math.max(0, Math.min(1, f));
    if (M.out === 'laptop') { const t = lapNow(); if (t?.len) { cmd('seek', f * t.len); t.pos = f * t.len; M.lapAt = performance.now(); } }
    else if (audio.duration) audio.currentTime = f * audio.duration;
    progress();
  }
  $('#p-play').addEventListener('click', doPlay);
  $('#p-next').addEventListener('click', doNext);
  $('#p-prev').addEventListener('click', doPrev);
  $('#np-play').addEventListener('click', doPlay);
  $('#np-next').addEventListener('click', doNext);
  $('#np-prev').addEventListener('click', doPrev);
  $('#p-prog').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); seekTo((e.clientX - r.left) / r.width); });
  $('#np-shuf').addEventListener('click', () => {
    if (M.out === 'laptop') return toast("SHUFFLE IS ON THE LAPTOP'S OWN PLAYER");
    M.shuffle = !M.shuffle; store.set('phone-shuf', M.shuffle);
    if (M.shuffle && M.queue.length) shuffleFrom(Math.max(0, M.qi)); else unshuffle();
    toast(M.shuffle ? 'SHUFFLE ON' : 'SHUFFLE OFF'); renderPlayer(); renderQueue();
  });
  $('#np-rep').addEventListener('click', () => {
    if (M.out === 'laptop') return toast("REPEAT IS ON THE LAPTOP'S OWN PLAYER");
    M.repeat = { off: 'all', all: 'one', one: 'off' }[M.repeat] || 'off'; store.set('phone-rep', M.repeat);
    toast({ off: 'REPEAT OFF', all: 'REPEAT THE LIST', one: 'REPEAT THIS TRACK' }[M.repeat]); renderPlayer();
  });

  // the scrubber: hold and drag, it seeks when you let go (the times follow your finger)
  const seekEl = $('#np-seek');
  const seekF = (e) => { const r = seekEl.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  seekEl.addEventListener('pointerdown', (e) => { if (!timeNow().len) return; NP.seeking = true; NP.seekF = seekF(e); seekEl.classList.add('drag'); try { seekEl.setPointerCapture(e.pointerId); } catch {} kick(); });
  seekEl.addEventListener('pointermove', (e) => { if (NP.seeking) NP.seekF = seekF(e); });
  const seekEnd = (e, go) => { if (!NP.seeking) return; NP.seeking = false; seekEl.classList.remove('drag'); if (go) { seekTo(NP.seekF); haptic(); } else progress(); };
  seekEl.addEventListener('pointerup', (e) => seekEnd(e, true));
  seekEl.addEventListener('pointercancel', (e) => seekEnd(e, false));

  // VOLUME: the laptop's volume when it plays there. On the phone, iPhones only take the side buttons
  // (a web page can't set the volume there), so the slider only shows where it works.
  const canVol = (() => { try { const a = new Audio(); a.volume = 0.5; return a.volume === 0.5; } catch { return false; } })();
  audio.volume = canVol ? store.get('phone-vol', 1) : 1;
  // A SLIDER YOU CAN GRAB ANYWHERE: an iPhone only moves one when the finger starts exactly on its small knob. A sideways drag or a tap
  // anywhere on the bar counts here; a finger scrolling the page up or down across it never changes anything.
  function easySlider(el) {
    let d = null;
    const set = (x) => { const r = el.getBoundingClientRect(), k = 14, min = +el.min || 0, max = +el.max || 100, v = Math.round(min + (max - min) * Math.max(0, Math.min(1, (x - r.left - k) / Math.max(1, r.width - 2 * k)))); if (d) d.v = v; if (+el.value !== v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } };
    const mine = (e) => [...e.changedTouches].find((t) => d && t.identifier === d.id);
    el.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; d = e.touches.length === 1 ? { id: t.identifier, x: t.clientX, y: t.clientY, v: +el.value, on: false, off: false } : null; if (d) el.dataset.held = '1'; else delete el.dataset.held; }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      const t = mine(e); if (!t || d.off) return;
      if (!d.on) { const dx = Math.abs(t.clientX - d.x), dy = Math.abs(t.clientY - d.y); if (dx < 6 && dy < 6) return; if (dy > dx) { d.off = true; return; } d.on = true; }
      if (e.cancelable) e.preventDefault(); set(t.clientX);
    }, { passive: false });
    el.addEventListener('touchend', (e) => { const t = mine(e); if (!t) return; if (!d.off) { if (e.cancelable) e.preventDefault(); set(t.clientX); } d = null; delete el.dataset.held; }, { passive: false });
    el.addEventListener('touchcancel', () => { d = null; delete el.dataset.held; });
    // (the browser's own idea of where the finger put it doesn't count while a finger is down: Android jumps on the first touch of a scroll)
    el.addEventListener('input', (e) => { if (e.isTrusted && d) { e.stopImmediatePropagation(); el.value = d.v; } });
  }
  // the laptop's volume follows the finger: one call at a time, always ending on the last value; a refusal is said out loud
  let volAt = 0;
  const lapVolume = (() => {
    let want = null, going = false;
    return async (level, then) => {
      want = level; volAt = Date.now(); if (going) return; going = true;
      try { while (want != null) { const v = want; want = null; const r = await core('audio.volume', { level: v }); if (want == null) then?.(r); } }
      catch (er) { want = null; toast(`VOLUME: ${er.message}`, true); } finally { going = false; }
    };
  })();
  easySlider($('#np-vol'));
  async function renderVol() {
    const lap = M.out === 'laptop';
    $('#np-volrow').classList.toggle('hidden', !lap && !canVol); $('#np-volhint').classList.toggle('hidden', lap || canVol);
    if (!lap) { $('#np-vol').value = Math.round(audio.volume * 100); return; }
    try { const v = await core('audio.getVolume'); if (v && v.level != null) $('#np-vol').value = Math.round(v.level * 100); } catch { $('#np-volrow').classList.add('hidden'); }
  }
  $('#np-vol').addEventListener('input', (e) => {
    const v = e.target.value / 100;
    if (M.out !== 'laptop') { audio.volume = v; store.set('phone-vol', v); return; }
    lapVolume(v, (r) => { vol = r; });
  });

  // UP NEXT: the rest of the list on the phone (tap one to jump to it)
  function renderQueue() {
    if (!NP.open || $('#np-q').classList.contains('hidden')) return;
    if (M.out === 'laptop') { $('#np-qn').textContent = ''; $('#np-ql').innerHTML = '<div class="np-qm">The laptop keeps its own queue. Switch MUSIC to ▶ ON PHONE to see one here.</div>'; return; }
    const next = M.queue.slice(M.qi + 1, M.qi + 151);
    $('#np-qn').textContent = `${Math.max(0, M.queue.length - M.qi - 1)} tracks${M.shuffle ? ' · shuffled' : ''}${M.repeat === 'all' ? ' · repeats' : ''}`;
    $('#np-ql').innerHTML = next.map((t, k) => `<button class="np-qi" data-q="${M.qi + 1 + k}"><i ${t.art ? `style="background-image:url('${hs.media('art', t.id)}')"` : ''}></i><div><b>${esc(t.title)}</b><span>${esc([t.artist, t.bpm ? `${Math.round(t.bpm)} BPM` : ''].filter(Boolean).join(' · '))}</span></div></button>`).join('')
      || '<div class="np-qm">Nothing after this one. Pick a track in MUSIC to start a list.</div>';
  }
  $('#np-qb').addEventListener('click', () => {
    const open = $('#np-q').classList.toggle('hidden') === false;
    $('#np-qb').classList.toggle('on', open); stage.classList.toggle('hidden', open);
    if (open) { renderQueue(); $('#np-ql').scrollTop = 0; }
  });
  $('#np-ql').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b) playAt(+b.dataset.q); });

  // ----- open / close, and the drags -----
  // Everything moves with transform only (no layout work while a finger is down), drawn once per frame.
  const H = () => window.innerHeight || 800;
  let npFrame = 0, pend = null;
  const paint = (fn) => { pend = fn; if (!npFrame) npFrame = requestAnimationFrame(() => { npFrame = 0; const f = pend; pend = null; if (f) f(); }); };
  function setSheet(y, anim) { // y = how far down the sheet is, 0 = fully open
    np.classList.toggle('anim', !!anim); mini.classList.toggle('anim', !!anim);
    np.style.transform = `translate3d(0, ${y}px, 0)`;
    const p = 1 - Math.min(1, y / H()); // 0 closed … 1 open
    mini.style.opacity = String(1 - p); mini.style.transform = `translate3d(0, ${-p * 40}px, 0)`;
  }
  function openNP(anim = true) {
    if (!curTrack()) return;
    const was = NP.open;
    NP.open = true; np.classList.add('show'); np.setAttribute('aria-hidden', 'false');
    if (!was) { try { history.pushState({ np: 1 }, ''); } catch {} }
    renderPlayer(); renderVol(); renderQueue();
    void np.offsetHeight; // start from where it is now
    setSheet(0, anim);
  }
  function hideNP(anim = true) {
    NP.open = false; np.setAttribute('aria-hidden', 'true');
    setSheet(H(), anim);
    const done = () => { if (!NP.open) { np.classList.remove('show'); mini.style.transform = ''; mini.style.opacity = ''; } };
    if (anim) setTimeout(done, 360); else done();
  }
  // closing goes through the browser's back step we added on open, so the back swipe closes it too
  function closeNP() { if (history.state && history.state.np) history.back(); else hideNP(); }
  window.addEventListener('popstate', () => { if (NP.open) hideNP(); });
  $('#np-x').addEventListener('click', closeNP);
  setSheet(H(), false);
  window.addEventListener('resize', () => { if (!NP.open) setSheet(H(), false); });

  // one drag helper: works out the direction after 8 px, then follows the finger
  function dragger(el, { skip, start, move, end }) {
    let d = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || (skip && skip(e))) return;
      d = { x: e.clientX, y: e.clientY, t: performance.now(), axis: null, id: e.pointerId, lx: e.clientX, ly: e.clientY, lt: performance.now(), vx: 0, vy: 0 };
      start && start(d, e);
    });
    el.addEventListener('pointermove', (e) => {
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y, now = performance.now(), dt = Math.max(1, now - d.lt);
      d.vx = 0.7 * ((e.clientX - d.lx) / dt) + 0.3 * d.vx; d.vy = 0.7 * ((e.clientY - d.ly) / dt) + 0.3 * d.vy;
      d.lx = e.clientX; d.ly = e.clientY; d.lt = now;
      if (!d.axis) { if (Math.abs(dx) + Math.abs(dy) < 8) return; d.axis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x'; try { el.setPointerCapture(d.id); } catch {} }
      d.dx = dx; d.dy = dy; move(d, e);
    });
    const fin = (e, cancel) => { if (!d || e.pointerId !== d.id) return; const x = d; d = null; end(x, e, cancel); };
    el.addEventListener('pointerup', (e) => fin(e, false));
    el.addEventListener('pointercancel', (e) => fin(e, true));
  }
  const onCtl = (e) => !!e.target.closest('button, input, #p-prog, #np-seek, .np-ql');

  // the MINI PLAYER: drag up to open, tap to open, swipe sideways to skip
  const prow = $('.p-row', mini);
  dragger(mini, {
    skip: onCtl,
    move: (d) => {
      if (d.axis === 'y') { np.classList.add('show'); paint(() => setSheet(Math.max(0, H() + Math.min(0, d.dy)), false)); }
      else paint(() => { prow.style.transform = `translate3d(${d.dx * 0.6}px, 0, 0)`; });
    },
    end: (d, e, cancel) => {
      pend = null;
      if (!d.axis) { if (!cancel) { haptic(); openNP(); } return; }
      if (d.axis === 'y') {
        if (!cancel && (d.dy < -H() * 0.22 || d.vy < -0.45)) { haptic(); openNP(); } else hideNP();
        return;
      }
      prow.style.transition = 'transform 0.25s'; prow.style.transform = '';
      setTimeout(() => { prow.style.transition = ''; }, 260);
      if (!cancel && Math.abs(d.dx) > 70) { haptic(); (d.dx < 0 ? doNext : doPrev)(); }
    },
  });
  // NOW PLAYING: drag down anywhere (not on the controls) to close; swipe the cover sideways for next / previous
  dragger(np, {
    skip: onCtl,
    move: (d) => {
      if (d.axis === 'y') paint(() => setSheet(Math.max(0, d.dy), false));
      else if (!stage.classList.contains('hidden')) paint(() => { stage.style.transform = `translate3d(${d.dx}px, 0, 0) rotate(${d.dx / 40}deg)`; });
    },
    end: (d, e, cancel) => {
      pend = null;
      if (!d.axis) return;
      if (d.axis === 'y') {
        if (!cancel && (d.dy > H() * 0.2 || d.vy > 0.45)) { haptic(); closeNP(); } else setSheet(0, true);
        return;
      }
      const w = stage.offsetWidth || 300, go = !cancel && (Math.abs(d.dx) > w * 0.28 || Math.abs(d.vx) > 0.5) && (M.out === 'laptop' || M.queue.length > 1);
      stage.style.transition = 'transform 0.22s ease-out';
      if (!go) { stage.style.transform = ''; return setTimeout(() => { stage.style.transition = ''; }, 230); }
      haptic();
      const dir = d.dx < 0 ? -1 : 1;
      stage.style.transform = `translate3d(${dir * w * 1.3}px, 0, 0) rotate(${dir * 8}deg)`;
      setTimeout(() => {
        (dir < 0 ? doNext : doPrev)();
        stage.style.transition = 'none'; stage.style.transform = `translate3d(${-dir * w * 1.3}px, 0, 0)`;
        void stage.offsetWidth; // (lands the jump before the slide back in)
        stage.style.transition = 'transform 0.3s cubic-bezier(0.2, 0.85, 0.25, 1)'; stage.style.transform = ''; setTimeout(() => { stage.style.transition = ''; }, 320);
      }, 200);
    },
  });

  // ---------------- SYNC: every track and cover onto the phone ----------------
  const SY = { running: false, stop: false, done: 0, total: 0, bytes: 0, error: null, started: 0 };
  async function sync(manual = true) {
    if (!SECURE) return toast('SYNC NEEDS THE SECURE APP · SEE MOBILE MODE', true);
    if (SY.running) { if (manual) { SY.stop = true; toast('SYNC PAUSED'); } return; }
    if (!laptopUp) return manual && toast('SYNC NEEDS THE LAPTOP ON THIS WI-FI', true);
    try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch {}
    await loadLib(true);
    const c = await music();
    M.saved = await savedIds();
    const want = new Set(M.tracks.map((t) => t.id));
    // tracks gone from the library leave the phone too
    for (const id of M.saved) if (!want.has(id)) { await c.delete(trackKey(id)); await c.delete(artKey(id)); M.saved.delete(id); }
    const todo = M.tracks.filter((t) => !M.saved.has(t.id));
    Object.assign(SY, { running: true, stop: false, done: 0, total: todo.length, bytes: 0, error: null, started: Date.now() });
    renderVitals();
    const one = async (t) => {
      const r = await fetch(hs.media('track', t.id));
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const blob = await r.blob();
      await c.put(trackKey(t.id), new Response(blob, { headers: { 'Content-Type': r.headers.get('Content-Type') || 'audio/mpeg' } }));
      if (t.art) { const a = await fetch(hs.media('art', t.id)).catch(() => null); if (a?.ok) await c.put(artKey(t.id), a); }
      SY.bytes += blob.size; M.saved.add(t.id);
    };
    let i = 0;
    const worker = async () => {
      while (!SY.stop && i < todo.length) {
        const t = todo[i++];
        try { await one(t); } catch (e) {
          SY.error = /quota/i.test(e.name + e.message) ? 'the phone is out of space for HYPERSPACE' : e.message;
          if (/quota/i.test(e.name + e.message) || !laptopUp) { SY.stop = true; break; }
        }
        SY.done++;
        if (SY.done % 5 === 0 || SY.done === todo.length) { renderVitals(); if (tab === 'music') renderList(); }
      }
    };
    await Promise.all([worker(), worker()]);
    SY.running = false;
    renderVitals(); renderList();
    if (!SY.stop) toast(todo.length ? `SYNCED · ${M.saved.size} TRACKS ON THIS PHONE` : 'EVERYTHING IS ALREADY ON THIS PHONE');
    else if (SY.error) toast(`SYNC STOPPED: ${SY.error}`, true);
  }

  // ---------------- PHONE (this phone) ----------------
  let est = null;
  async function renderVitals() {
    if (mode !== 'phone' && tab !== 'phone') return;
    if (SECURE && navigator.storage?.estimate) { try { est = await navigator.storage.estimate(); } catch {} }
    const n = M.tracks.length || (await loadLib().then(() => M.tracks.length).catch(() => 0));
    const saved = M.saved.size, now = new Date();
    const pt = phoneTrack();
    const eta = SY.running && SY.done > 2 ? Math.round(((Date.now() - SY.started) / SY.done) * (SY.total - SY.done) / 60000) : null;
    $('#vitals').innerHTML = `
      <div class="tile wide"><div class="h">${now.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }).toUpperCase()}</div><div class="big">${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })}</div></div>
      <div class="tile wide ${laptopUp ? 'vpn-on' : ''}"><div class="h">LAPTOP <em>${laptopUp && ping != null ? `${ping} ms` : ''}</em></div><div class="big">${laptopUp ? 'IN RANGE' : 'AWAY'}</div>
        <div class="sub">${laptopUp ? `${esc(location.host)}${/^100\./.test(location.hostname) ? ' · via Tailscale' : ''} · controls on the LAPTOP tab` : `offline music and the VJ keep working${/^100\./.test(location.hostname) ? ' · to reach the laptop, switch Tailscale on and make sure the laptop is awake' : ''}`}</div></div>
      <div class="tile wide"><div class="h">ON THIS PHONE <em>${SECURE ? (store.get('auto-sync', true) ? 'AUTO-SYNC ON' : 'AUTO-SYNC OFF') : ''}</em></div>
        <div class="big">${SECURE ? `${saved} <small>/ ${n} tracks</small>` : '—'}</div>
        <div class="bar"><i style="width:${n ? (saved / n) * 100 : 0}%"></i></div>
        <div class="sub">${!SECURE ? 'needs the secure app (MOBILE MODE above)' : SY.running ? `syncing ${SY.done} / ${SY.total} · ${bytes(SY.bytes)}${eta != null ? ` · about ${eta} min left` : ''}` : SY.error ? `stopped: ${esc(SY.error)}` : saved >= n && n ? 'everything is here' : 'SYNC copies the rest over Wi-Fi'}</div>
        ${SECURE ? `<div class="btns"><button id="sync-go">${SY.running ? '❚❚ PAUSE' : '⇩ SYNC NOW'}</button><button id="sync-auto">${store.get('auto-sync', true) ? 'AUTO: ON' : 'AUTO: OFF'}</button></div>` : ''}</div>
      <div class="tile"><div class="h">STORAGE</div><div class="big">${est ? bytes(est.usage) : '—'}</div><div class="sub">${est?.quota ? `of ${bytes(est.quota)} allowed` : 'used by HYPERSPACE'}</div></div>
      <div class="tile"><div class="h">PLAYING</div><div class="big small">${pt && !audio.paused ? '●' : '❚❚'}</div><div class="sub">${pt ? esc(pt.title) : 'nothing yet'}</div></div>
      <div class="tile wide"><div class="h">THIS PHONE</div><div class="sub">${STANDALONE ? 'running as the home-screen app' : SHORTCUT ? 'running in Brave from the home screen' : 'running in the browser'} · ${screen.width}×${screen.height} · ${navigator.onLine ? 'online' : 'offline'}</div>
        <div class="sub">iPhone doesn't share battery or Wi-Fi details with web apps, so those can't be shown here.</div></div>`;
    $('#sync-go')?.addEventListener('click', () => sync(true));
    $('#sync-auto')?.addEventListener('click', () => { store.set('auto-sync', !store.get('auto-sync', true)); renderVitals(); });
  }
  setInterval(() => { if (tab === 'phone' && !SY.running) renderVitals(); }, 15000);

  // ---------------- MOBILE MODE setup ----------------
  // copy text, also on the plain http page where the clipboard API is switched off (falls back to the box's selection)
  async function copy(text, box) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    try { // iPhones only select inside a box that is briefly editable
      box.readOnly = false; box.contentEditable = 'true'; box.focus(); box.setSelectionRange(0, text.length);
      return document.execCommand('copy');
    } catch { return false; } finally { box.contentEditable = 'false'; box.readOnly = true; box.blur(); }
  }
  // A guided setup, one thing per screen ("STEP 3 OF 10"), opened from a small card on the first tab.
  // Brave can't add web apps to the home screen, so its route makes the tile with Apple's Shortcuts app.
  let setupInfo = null;
  const ROUTES = {
    brave: ['browser', 'cert', 'install', 'trust', 'secure', 'copy', 'icon', 'shortcut', 'tile', 'done'],
    safari: ['cert', 'install', 'trust', 'secure', 'add', 'done'],
  };
  const afterSecure = (via) => ROUTES[via].indexOf('secure') + 1;
  const crumbs = (...p) => `<div class="crumbs">${p.map((x, i) => `<span${i === p.length - 1 ? ' class="end"' : ''}>${x}</span>`).join('<i>›</i>')}</div>`;
  const taps = (...t) => `<ol class="taps">${t.map((x) => `<li>${x}</li>`).join('')}</ol>`;
  function setupStep(id, via) {
    const k = encodeURIComponent(hs.key?.() || ''), info = setupInfo || {};
    const page = (host) => `https://${host}:${info.port}/renderer/phone.html?mode=phone&via=${via}&step=${afterSecure(via)}#k=${k}`;
    const n = (step) => ROUTES[via].indexOf(step) + 1;
    switch (id) {
      case 'browser': return { title: 'Make Brave your browser', body: `
        <p>The HYPERSPACE tile opens in your phone's main browser, so that has to be Brave.</p>
        <p>Leave Brave, open the grey <b>Settings</b> app and tap:</p>${crumbs('Apps', 'Default Apps', 'Browser App', 'Brave')}
        <p class="dim">Already Brave? Just tap NEXT.</p>` };
      case 'cert': return { title: 'Download the certificate', body: `
        <p>It lets this phone talk to your laptop securely. It only works on your own Wi-Fi, never for anything on the internet.</p>
        <a class="go" href="/setup/hyperspace-ca.cer">GET THE CERTIFICATE</a>
        <p>If the phone asks about a configuration profile, tap <b>Allow</b>, then <b>Close</b>. Then come back here and tap NEXT.</p>
        ${via === 'brave' ? `<details><summary>Nothing happened?</summary><p>Copy this link, paste it into Safari's address bar and tap <b>Allow</b>. Safari is only needed for this one step.</p>
          <input class="cp" id="cp-cert" readonly value="${esc(`${location.origin}/setup/hyperspace-ca.cer`)}"><button class="go ghost" data-copy="cp-cert">COPY THE LINK</button></details>` : ''}` };
      case 'install': return { title: 'Install the certificate', body: `
        <p>Open the <b>Settings</b> app. Right under your name at the top there's a new line, <b>Profile Downloaded</b>. Tap:</p>
        ${crumbs('Profile Downloaded', 'Install', 'your passcode', 'Install', 'Done')}
        <details><summary>No Profile Downloaded line?</summary><p>Open the <b>Files</b> app and tap:</p>${crumbs('Browse', 'On My iPhone', 'Brave', 'Downloads', 'HYPERSPACE.cer')}<p>Then look in Settings again.</p></details>` };
      case 'trust': return { title: 'Turn on trust', body: `
        <p>In the <b>Settings</b> app tap:</p>${crumbs('General', 'About', 'Certificate Trust Settings')}
        <p class="dim">Certificate Trust Settings is the very last line of About: scroll all the way down.</p>
        <p>Turn on the switch next to <b>HYPERSPACE Local CA</b>, then tap <b>Continue</b>.</p>` };
      case 'secure':
        if (SECURE) return { title: 'Secure HYPERSPACE: open', body: '<p>You\'re on it already. Tap NEXT.</p>' };
        // the button is filled in by reachSecure() once the phone has tried both addresses
        return { title: 'Open the secure HYPERSPACE', body: info.secure ? `
          <p>This opens HYPERSPACE at its secure address. This guide carries on there at step ${afterSecure(via) + 1}.</p>
          <div id="reach" data-name="${esc(page(info.host))}" data-ip="${esc(page(info.ips?.[0] || info.host))}" data-ipname="${esc(info.ips?.[0] || '')}" data-port="${info.port}" data-trust="${n('trust')}">
            <p class="dim">Checking that this phone can reach it…</p></div>`
          : '<p class="bad">The laptop isn\'t offering the secure address. Update HYPERSPACE on the laptop, then try again.</p>' };
      case 'copy': return SECURE ? { title: 'Copy the app link', body: `
        <p>This is the address your tile will open. Tap the button: it goes on your clipboard, like copying text.</p>
        <input class="cp" id="cp-app" readonly value="${esc(`${location.origin}/renderer/phone.html?mode=phone&app=brave#k=${k}`)}">
        <button class="go" data-copy="cp-app">COPY THE APP LINK</button>` }
        : { title: 'Copy the app link', body: `<p class="bad">This step needs the secure HYPERSPACE. Go back to step ${n('secure')}.</p>` };
      case 'icon': return { title: 'Save the tile picture', body: `
        <img class="wiz-icon" src="icons/icon-512.png" alt="">
        <p>This is how your tile will look. Tap the button to save the picture to your phone.</p>
        <a class="go" href="icons/icon-512.png" download="HYPERSPACE icon.png">SAVE THE PICTURE</a>
        <p>Brave keeps it in the <b>Files</b> app (On My iPhone › Brave › Downloads). You'll pick it in step ${n('tile')}.</p>
        <p class="dim">Optional: skip it and the tile gets a plain Shortcuts icon. If Brave just shows the picture instead, press on it until a menu appears and choose Save to Photos.</p>` };
      case 'shortcut': return { title: 'Make the shortcut', body: `
        <p>Apple's <b>Shortcuts</b> app is already on your phone. It will open a blank new shortcut.</p>
        <a class="go" href="shortcuts://create-shortcut">OPEN SHORTCUTS</a>
        ${taps('If Shortcuts opens on a list instead, tap <b>+</b> at the top right.', 'Tap the <b>Search Actions</b> bar at the bottom and type <b>Open URLs</b>.', 'Tap <b>Open URLs</b> in the results. A block appears that says <b>Open URL</b>.', 'Tap the faded word <b>URL</b> in that block, then tap <b>Paste</b>.')}
        <p class="dim">No Paste? Come back here, go back to step ${n('copy')} and copy the link again. Then come back here and tap NEXT.</p>` };
      case 'tile': return { title: 'Put it on your home screen', body: `
        <p>Still in Shortcuts:</p>
        ${taps('Tap the name at the very top of the shortcut (it says <b>Open URLs</b>).', 'Tap <b>Rename</b>, type <b>HYPERSPACE</b>, tap <b>Done</b>.', 'Tap the name again, then <b>Add to Home Screen</b>.', 'Tap the small icon on the left, then <b>Choose File</b> › On My iPhone › Brave › Downloads › <b>HYPERSPACE icon</b>. (Saved it to Photos? Choose Photo.)', 'Tap <b>Add</b> at the top right.')}` };
      case 'add': return { title: 'Add it to your home screen', body: `
        <p>Right here in Safari:</p>
        ${taps('Tap <b>⋯</b> at the bottom right, next to the address bar.', 'Tap <b>Share</b>.', 'Tap <b>Add to Home Screen</b>. Not in the list? Tap <b>View More</b> first.', 'Leave <b>Open as Web App</b> on and tap <b>Add</b>.')}
        <p class="dim">Older iPhones: the Share button is the square with an arrow on the bottom bar.</p>` };
      default: return { title: 'Open it from the tile', body: `
        <p>Go to your home screen and tap the new <b>HYPERSPACE</b> tile. It opens on the PHONE tab and this guide goes away.</p>
        <p>Then tap <b>SYNC NOW</b> to copy your music to the phone. Keep the screen on until it finishes.</p>
        ${via === 'brave' ? '<p class="dim">If the tile opens Safari, Brave isn\'t your main browser yet: see step 1.</p>' : ''}` };
    }
  }
  // step 5: try the secure door by name and by number, then offer the one that answers. Both failing almost
  // always means the phone doesn't trust the certificate yet; only the name failing means the Wi-Fi doesn't
  // pass the laptop's name along (then the number works, as long as the laptop keeps that address)
  async function reachSecure(el) {
    const d = el.dataset;
    el.innerHTML = '<p class="dim">Checking that this phone can reach it…</p>';
    const ok = async (host) => {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 5000);
      try { return (await fetch(`https://${host}:${d.port}/setup/info`, { signal: c.signal, cache: 'no-store' })).ok; } catch { return false; } finally { clearTimeout(t); }
    };
    const [byName, byIp] = await Promise.all([ok('hyperspace.local'), d.ipname ? ok(d.ipname) : false]);
    const retry = '<button class="go ghost" data-recheck>CHECK AGAIN</button>';
    el.innerHTML = byName
      ? `<p class="okay">✓ This phone can reach it.</p><a class="go" href="${esc(d.name)}">OPEN THE SECURE HYPERSPACE</a>`
      : byIp
        ? `<p class="okay">✓ This phone can reach it by the laptop's number address.</p><a class="go" href="${esc(d.ip)}">OPEN THE SECURE HYPERSPACE</a>
           <p class="dim">${/^100\./.test(d.ipname) ? `This goes through Tailscale (${esc(d.ipname)}), so it works at home and away. Add this one to your home screen.` : `Your Wi-Fi doesn't pass the laptop's name (hyperspace.local) along, so this uses ${esc(d.ipname)}. If the laptop gets a different address one day, run this setup again.`}</p>`
        : `<p class="bad">✗ This phone can't open the secure address yet.</p>${tailLink()}
           <p>Almost always the trust switch is still off. In <b>Settings</b> tap:</p>${crumbs('General', 'About', 'Certificate Trust Settings')}
           <p>Turn on <b>HYPERSPACE Local CA</b>, tap <b>Continue</b>, then come back and tap CHECK AGAIN.</p>
           <p class="dim">No HYPERSPACE Local CA in that list? The certificate isn't installed: go back to step 2.</p>${retry}
           <details><summary>Try opening it anyway</summary><a class="go ghost" href="${esc(d.name)}">BY NAME</a><a class="go ghost" href="${esc(d.ip)}">BY NUMBER ADDRESS</a></details>`;
  }
  function wizard(open = true) {
    const w = $('#wiz');
    if (!open) { w.classList.add('hidden'); renderSetup(); return; }
    w.classList.remove('hidden');
    const via = store.get('setup-browser', null);
    if (!ROUTES[via]) {
      w.innerHTML = `<div class="wiz-top"><span>MOBILE MODE SETUP</span><button class="x" data-w="close">✕</button></div>
        <div class="wiz-body"><div class="wiz-n">BEFORE YOU START</div><h2>Which browser do you use on this phone?</h2>
          <div class="choice"><button data-w="pick" data-v="brave"><span class="ic">🦁</span><span><b>BRAVE</b><span class="sub2">The tile is made with Apple's Shortcuts app. 10 short steps.</span></span></button>
          <button data-w="pick" data-v="safari"><span class="ic">🧭</span><span><b>SAFARI</b><span class="sub2">Safari adds the tile itself. 6 short steps.</span></span></button></div>
          <p class="dim" style="margin-top:16px">Keep the laptop on, with HYPERSPACE open, and the phone on the same Wi-Fi.</p></div>`;
    } else {
      const steps = ROUTES[via], i = Math.min(store.get('setup-step', 0), steps.length - 1), s = setupStep(steps[i], via);
      w.innerHTML = `<div class="wiz-top"><span>MOBILE MODE SETUP · ${via.toUpperCase()}</span><button class="x" data-w="close">✕</button></div>
        <div class="wiz-bar">${steps.map((_, j) => `<i class="${j < i ? 'done' : j === i ? 'cur' : ''}"></i>`).join('')}</div>
        <div class="wiz-body"><div class="wiz-n">STEP ${i + 1} OF ${steps.length}</div><h2>${s.title}</h2>${s.body}</div>
        <div class="wiz-nav"><button data-w="back">‹ BACK</button><button class="next" data-w="next">${i === steps.length - 1 ? 'FINISH' : 'NEXT ›'}</button></div>`;
    }
    if ($('#reach')) reachSecure($('#reach'));
    w.onclick = async (e) => {
      if (e.target.closest('[data-recheck]')) return reachSecure($('#reach'));
      const b = e.target.closest('[data-w], [data-copy]');
      if (!b) return;
      if (b.dataset.copy) { const box = $(`#${b.dataset.copy}`); b.textContent = (await copy(box.value, box)) ? '✓ COPIED' : 'PRESS ON THE LINK ABOVE TO COPY IT'; return; }
      const v = store.get('setup-browser', null), i = store.get('setup-step', 0);
      switch (b.dataset.w) {
        case 'close': return wizard(false);
        case 'pick': store.set('setup-browser', b.dataset.v); store.set('setup-step', SECURE ? afterSecure(b.dataset.v) : 0); break;
        case 'back': if (i > 0) store.set('setup-step', i - 1); else store.set('setup-browser', null); break;
        case 'next': if (i >= ROUTES[v].length - 1) { store.set('setup-hidden', true); return wizard(false); } store.set('setup-step', i + 1); break;
      }
      wizard();
    };
  }
  // the small card on the first tab: where you are, and the way in
  async function renderSetup() {
    const el = $('#setup');
    // AT THE ANYWHERE ADDRESS nothing needs setting up: in Brave, how to put it on the Home Screen; in the Home
    // Screen app, the reminders switch until it's been answered (iPhones only allow notifications there)
    if (ANYWHERE) {
      const ask = STANDALONE && 'Notification' in window && Notification.permission === 'default';
      if ((STANDALONE && !ask) || store.get('anywhere-card-hidden', false)) { el.classList.add('hidden'); return; }
      el.classList.remove('hidden');
      el.innerHTML = STANDALONE ? `<div class="h">REMINDERS <button class="x" id="setup-x">✕</button></div>
        <p>Get a notification when a to-do is due.</p><button class="go" id="setup-remind">⏰ TURN ON REMINDERS</button><p>Then tap <b>Allow</b>.</p>`
        : `<div class="h">PUT HYPERSPACE ON YOUR HOME SCREEN <button class="x" id="setup-x">✕</button></div>
        ${taps('Tap <b>•••</b> (bottom right), then <b>Share</b>.', 'Tap <b>Add to Home Screen</b>. (Not in the list? Scroll down.)',
          'If you see <b>Open as Web App</b>, turn it on. Then tap <b>Add</b>.', 'Open HYPERSPACE from the new icon on your Home Screen.',
          'Tap <b>TURN ON REMINDERS</b>, then <b>Allow</b>.')}`;
      $('#setup-remind')?.addEventListener('click', async () => {
        try {
          const p = await Notification.requestPermission();
          toast(p === 'granted' ? '✓ REMINDERS ON' : 'REMINDERS OFF · TURN THEM ON IN SETTINGS › NOTIFICATIONS › HYPERSPACE', p !== 'granted');
        } catch { toast('REMINDERS NEED THE HOME SCREEN APP · OPEN HYPERSPACE FROM ITS ICON', true); }
        renderSetup();
      });
      $('#setup-x').addEventListener('click', () => { store.set('anywhere-card-hidden', true); el.classList.add('hidden'); });
      return;
    }
    // (over Tailscale the remote works as it is; MOBILE MODE's certificate setup isn't needed, and Brave can't use it)
    if ((SECURE && INSTALLED) || hs.tailnet || store.get('setup-hidden', false)) { el.classList.add('hidden'); return; }
    if (!setupInfo) { try { setupInfo = await (await fetch('/setup/info')).json(); } catch { setupInfo = {}; } }
    const via = store.get('setup-browser', null), steps = ROUTES[via];
    const i = steps ? Math.min(store.get('setup-step', 0), steps.length - 1) : 0;
    el.classList.remove('hidden');
    el.innerHTML = `<div class="h">MOBILE MODE <em>works with the laptop off</em> <button class="x" id="setup-x">✕</button></div>
      ${steps ? `<div class="wiz-bar">${steps.map((_, j) => `<i class="${j < i ? 'done' : j === i ? 'cur' : ''}"></i>`).join('')}</div>
        <p>Step ${i + 1} of ${steps.length}: <b>${setupStep(steps[i], via).title}</b></p>`
        : '<p>Put HYPERSPACE on your home screen, with your music saved on the phone. One time, about 5 minutes.</p>'}
      <button class="go" id="setup-go">${steps && i ? 'CONTINUE SETUP ›' : 'START SETUP ›'}</button>`;
    $('#setup-go').addEventListener('click', () => wizard());
    $('#setup-x').addEventListener('click', () => { store.set('setup-hidden', true); el.classList.add('hidden'); });
  }
  // ---------------- encrypted only ----------------
  // On the plain address nothing private is sent, so instead of the app this shows the way to the encrypted one
  // The Tailscale way in: private without a certificate, so it works in Brave (which ignores installed ones)
  function tailLink() {
    const t = setupInfo?.tail;
    if (!t || !/^[\w.-]+$/.test(String(t.host)) || !Number.isInteger(+t.port)) return '';
    const k = encodeURIComponent(hs.key?.() || '');
    return `<div class="tail-way"><p><b>Using Brave, or stuck here?</b> With Tailscale switched on, open HYPERSPACE through Tailscale instead. No certificate needed.</p>
      <a class="go" href="${t.secure ? 'https' : 'http'}://${esc(t.host)}:${+t.port}/renderer/phone.html#k=${k}">OPEN OVER TAILSCALE</a></div>`;
  }
  async function lockGate() {
    if (!hs.plain) return;
    if (!setupInfo) { try { setupInfo = await (await fetch('/setup/info')).json(); } catch { setupInfo = {}; } }
    const k = encodeURIComponent(hs.key?.() || ''), i = setupInfo;
    const at = (host) => `https://${host}:${i.port}/renderer/phone.html?mode=phone#k=${k}`;
    const g = document.createElement('div');
    g.className = 'wiz lock';
    g.innerHTML = `<div class="wiz-top"><span>🔒 ENCRYPTED ONLY</span></div>
      <div class="wiz-body"><div class="wiz-n">PHONE LINK</div><h2>HYPERSPACE only talks over an encrypted connection</h2>
        <p>This address isn't encrypted, so nothing of yours goes over it: no pairing key, no music, no controls.</p>
        ${i.secure ? '' : tailLink()}
        ${i.secure ? `<div id="lock-reach" data-name="${esc(at(i.host))}" data-ip="${esc(at(i.ips?.[0] || i.host))}" data-ipname="${esc(i.ips?.[0] || '')}" data-port="${Number(i.port)}"></div>`
          : '<p class="bad">The laptop isn\'t offering its encrypted address. Update HYPERSPACE on the laptop.</p>'}
        <p class="dim" style="margin-top:18px">First time on this phone? The one-time setup gets it ready, about 5 minutes.</p>
        <button class="go ghost" id="lock-setup">SET UP THIS PHONE</button></div>`;
    document.body.appendChild(g);
    $('#lock-setup').addEventListener('click', () => wizard());
    const r = $('#lock-reach');
    if (r) { reachSecure(r); g.addEventListener('click', (e) => { if (e.target.closest('[data-recheck]')) reachSecure(r); }); }
  }
  lockGate();
  // arriving at the secure address from the guide (?step=): carry on where it left off
  if (QS.get('step') && !INSTALLED && !ANYWHERE) { store.set('setup-step', +QS.get('step')); setTimeout(() => wizard(), 400); }
  else if (SECURE && !INSTALLED && ROUTES[store.get('setup-browser', null)] && store.get('setup-step', 0) < afterSecure(store.get('setup-browser', null))) store.set('setup-step', afterSecure(store.get('setup-browser', null)));

  // ---------------- VJ ----------------
  PhoneVJ.mount($('#vj'), () => (phoneTrack() && !audio.paused ? { bpm: phoneTrack().bpm, pos: audio.currentTime, playing: true } : null));
  $('#vj-next').addEventListener('click', () => { $('#vj-name').textContent = PhoneVJ.next(1); });
  $('#vj-prev').addEventListener('click', () => { $('#vj-name').textContent = PhoneVJ.next(-1); });
  $('#vj-pal').addEventListener('click', () => { PhoneVJ.palette(); $('#vj-name').textContent = PhoneVJ.name(); });
  $('#vj').addEventListener('pointerup', () => setTimeout(() => { $('#vj-name').textContent = PhoneVJ.name(); }, 0));
  $('#vj-mic').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    try { const on = await PhoneVJ.mic(!b.classList.contains('on')); b.classList.toggle('on', on); toast(on ? 'VJ LISTENS TO THE MIC' : 'VJ FOLLOWS THE MUSIC'); }
    catch { toast(SECURE ? 'MIC NOT ALLOWED' : 'THE MIC NEEDS THE SECURE APP (MOBILE MODE)', true); }
  });

  // ---------------- CONTROL (the laptop) ----------------
  let vol = null, hw = null, cfg = null, reg = null;
  async function refreshControl() {
    if (!laptopUp && D.perf == null) return;
    try { vol = await core('audio.getVolume'); } catch {}
    try { hw = await hs.call('hwState'); } catch {}
    try { cfg = await hs.call('config'); } catch {}
    window.applyAccent(cfg?.look);
    refreshMedia();
    try { renderAwake(await hs.call('phoneAwake')); } catch {}
    try { reg = await hs.call('regGet'); } catch { reg = null; }
    renderControl();
    renderReg();
  }
  function renderMedia(m) {
    $('#wm').innerHTML = m?.available ? `<b>${esc(m.title || '—')}</b><span>${esc(m.artist || '')}</span>` : '<span>nothing playing</span>';
    $('#wm-st').textContent = !m?.available ? '' : m.status === 'playing' ? '● PLAYING' : '❚❚ PAUSED';
  }
  async function refreshMedia() { try { renderMedia(await core('media.get')); } catch {} }
  // (LAPTOP in phone mode shows these cards too). The volume is read again as well: it may have been changed on the laptop
  setInterval(async () => {
    if ((tab !== 'control' && tab !== 'laptop') || !laptopUp || document.hidden) return;
    refreshMedia();
    if ($('#vol').dataset.held) return;
    try { const v = await core('audio.getVolume'); if (!$('#vol').dataset.held && Date.now() - volAt > 1500) { vol = v; renderControl(); } } catch {}
  }, 3000);
  let awake = null;
  function renderAwake(a) {
    awake = a;
    $('#awake-go').textContent = a.on ? 'KEEP AWAKE: ON' : 'KEEP AWAKE: OFF';
    $('#awake-go').classList.toggle('on', !!a.on);
    $('#awake-st').textContent = !a.on ? '' : a.holding ? '● holding it awake' : a.battery ? 'waiting: on battery' : '';
  }
  $('#awake-go').addEventListener('click', async () => { try { renderAwake(await hs.call('phoneAwake', !awake?.on)); } catch (e) { toast(e.message, true); } });
  // background regulator (fans + power while HYPERSPACE is closed): status + POWER BY LOAD on/off
  function renderReg() {
    $('#reg-card').classList.toggle('hidden', !reg || !reg.task); // never set up (not an Acer, or no admin yet): no card
    if (!reg) return;
    $('#reg-st').textContent = !reg.enabled ? 'off: the laptop runs the fans when HYPERSPACE closes'
      : !reg.running ? 'not running right now'
        : reg.state === 'standby' ? '● standing by (HYPERSPACE has the fans)'
          : reg.state === 'regulating' ? `● regulating${reg.hot ? ' · OVERHEAT: fans MAX' : ''}${reg.fanPct >= 0 && reg.fanPct != null ? ` · fans ${reg.fanPct}%` : ''}${reg.night ? ' · quiet night' : ''}`
            : `● ${reg.state || 'starting'}`;
    $('#reg-st').style.color = reg.hot ? 'var(--red)' : '';
    $('#reg-lvl').textContent = reg.running && reg.level ? String(reg.level).toUpperCase() : '';
    const b = $('#reg-pwr');
    b.classList.toggle('on', reg.power === 'auto');
    b.textContent = reg.power === 'auto' ? 'POWER BY LOAD: ON' : reg.power === 'preset' ? 'POWER: MY PRESET · TAP FOR BY LOAD' : 'POWER BY LOAD: OFF';
    b.disabled = !reg.enabled;
  }
  $('#reg-pwr').addEventListener('click', async () => {
    if (!reg) return;
    try { reg = await hs.call('regPower', reg.power !== 'auto'); renderReg(); toast(reg.power === 'auto' ? 'POWER BY LOAD ON' : 'POWER BY LOAD OFF · FANS ONLY'); } catch (e) { toast(e.message, true); }
  });
  function renderControl() {
    if (vol) { if (!$('#vol').dataset.held) $('#vol').value = Math.round(vol.level * 100); $('#vol-v').textContent = vol.muted ? 'MUTED' : pct(vol.level * 100); $('#vol-mute').classList.toggle('on', !!vol.muted); }
    if (hw) $$('[data-hw]').forEach((b) => { const on = hw[b.dataset.hw].on; b.classList.toggle('on', on); b.classList.toggle('off', !on); b.textContent = `${b.dataset.hw.toUpperCase()} ${on ? 'OPEN' : 'SEALED'}`; });
    if (cfg) {
      $$('[data-preset]').forEach((b) => b.classList.toggle('on', cfg.preset === b.dataset.preset));
      $$('[data-fan]').forEach((b) => b.classList.toggle('on', (D.tele?.fans?.mode || cfg.fans?.mode) === b.dataset.fan));
    }
  }
  easySlider($('#vol'));
  $('#vol').addEventListener('input', (e) => { $('#vol-v').textContent = pct(+e.target.value); lapVolume(e.target.value / 100, (r) => { vol = r; renderControl(); }); });
  $('#vol-mute').addEventListener('click', async () => { try { vol = await core('audio.volume', { muted: !vol?.muted }); renderControl(); } catch (e) { toast(e.message, true); } });
  $$('[data-wm]').forEach((b) => b.addEventListener('click', async () => { try { renderMedia(await core('media.cmd', { action: b.dataset.wm })); } catch (e) { toast(e.message, true); } }));
  $$('[data-hw]').forEach((b) => b.addEventListener('click', async () => {
    if (!hw) return;
    const k = b.dataset.hw;
    try { hw = await hs.call(k === 'mic' ? 'setMic' : 'setCam', !hw[k].on); renderControl(); toast(`${k.toUpperCase()} ${hw[k].on ? 'OPEN' : 'SEALED'}`, !hw[k].on); } catch (e) { toast(e.message, true); }
  }));
  $$('[data-preset]').forEach((b) => b.addEventListener('click', async () => {
    try { await core('preset.apply', { name: b.dataset.preset }); await hs.call('setConfig', { preset: b.dataset.preset }); cfg = { ...cfg, preset: b.dataset.preset }; renderControl(); toast(`${b.dataset.preset.toUpperCase()} MODE`); } catch (e) { toast(e.message, true); }
  }));
  $$('[data-fan]').forEach((b) => b.addEventListener('click', async () => {
    const f = { ...(cfg?.fans || {}), mode: b.dataset.fan };
    try { await core('fans.set', { mode: f.mode, cpu: f.cpu, gpu: f.gpu }); await hs.call('setConfig', { fans: f }); cfg = { ...cfg, fans: f }; renderControl(); toast(`FANS: ${f.mode.toUpperCase()}`); } catch (e) { toast(e.message, true); }
  }));
  hs.on('config', (c) => { cfg = c; window.applyAccent(c?.look); renderControl(); });

  // ---------------- matrix rain + faint flower of life (30 fps cap, paused when hidden, off for low power / reduced motion) ----------------
  const cv = $('#rain'), ctx = cv.getContext('2d');
  let drops = [], lowBatt = false, lastT = 0, raf = 0, tick7 = 0;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const saver = () => reduce.matches || lowBatt || (navigator.connection && navigator.connection.saveData);
  const flower = () => { // faint petals, redrawn now and then so the rain's fade doesn't erase them
    const cx = cv.width / 2, cy = cv.height * 0.45, r = Math.min(cv.width, cv.height) * 0.16;
    ctx.save(); ctx.strokeStyle = 'rgba(0,255,110,0.10)'; ctx.lineWidth = 1;
    const c = (x, y) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.stroke(); };
    c(cx, cy); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; c(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
    ctx.restore();
  };
  function size() { cv.width = innerWidth; cv.height = innerHeight; drops = Array.from({ length: Math.ceil(innerWidth / 16) }, () => Math.random() * innerHeight / 16); ctx.fillStyle = '#000400'; ctx.fillRect(0, 0, cv.width, cv.height); flower(); }
  size(); addEventListener('resize', size);
  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (t - lastT < 33) return; lastT = t; // about 30 fps
    ctx.fillStyle = 'rgba(0,4,0,0.16)'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#00ff6e'; ctx.font = '14px monospace';
    if (++tick7 % 8 === 0) flower();
    for (let i = 0; i < drops.length; i++) { const y = drops[i]; ctx.fillText(String.fromCharCode(0x30a0 + Math.random() * 96), i * 16, y * 16); drops[i] = y * 16 > cv.height && Math.random() > 0.97 ? 0 : y + 0.5; }
  }
  function rainSync() {
    const go = !document.hidden && tab !== 'vj' && !saver();
    if (go && !raf) { lastT = 0; raf = requestAnimationFrame(frame); }
    if (!go && raf) { cancelAnimationFrame(raf); raf = 0; }
    cv.style.opacity = saver() ? '0.25' : '';
  }
  document.addEventListener('visibilitychange', rainSync);
  if (reduce.addEventListener) reduce.addEventListener('change', rainSync);
  if (navigator.getBattery) navigator.getBattery().then((b) => { const f = () => { lowBatt = !b.charging && b.level < 0.2; rainSync(); }; b.addEventListener('levelchange', f); b.addEventListener('chargingchange', f); f(); }).catch(() => {});
  addEventListener('hs-tab', () => setTimeout(rainSync, 0)); // the rain rests while the VJ owns the screen (bar or MORE drawer)
  $('#mode').addEventListener('click', () => setTimeout(rainSync, 0));

  // ---------------- haptics: a tiny tick on button taps, where the phone supports it ----------------
  document.addEventListener('click', (e) => { if (e.isTrusted && e.target.closest('button, .row, a.go')) haptic(); }, true); // a tiny tap on every button (iPhone too)

  // ---------------- twr: a pixel rabbit, hidden until the title is tapped 7 times ----------------
  (() => {
    const KEY = 'hs-twr-phone';
    const SPR = ['..#..#....', '..#..#....', '..#..#....', '..####....', '.######...', '.#.##.#...', '.######...', '.##..##...', '..####....', '.######.#.', '########..', '########..', '.######...', '..#..#....'];
    const peek = document.createElement('button'); peek.id = 'twr-peek'; peek.setAttribute('aria-label', 'rabbit'); peek.className = 'hidden';
    const c = document.createElement('canvas'); c.width = 10; c.height = 14; peek.appendChild(c);
    const g = c.getContext('2d'); g.fillStyle = '#9dffb8'; SPR.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') g.fillRect(x, y, 1, 1); }));
    g.fillStyle = '#000400'; g.fillRect(3, 5, 1, 1); g.fillRect(6, 5, 1, 1);
    const say = document.createElement('div'); say.id = 'twr-say';
    document.body.append(peek, say);
    const JOKES = ['Why did the rabbit use Wi-Fi? To hop online.', 'There is no spoon. Only carrots.', 'I would tell a UDP joke, but you might not get it.', 'Follow the white rabbit. Mind the cables.', 'A bit and a byte walk into a bar. The bit says: I am parity.'];
    let ji = Math.floor(Math.random() * JOKES.length), st;
    const on = () => store.get(KEY, false) === true;
    const sync = () => { peek.classList.toggle('hidden', !on()); requestAnimationFrame(() => peek.classList.toggle('up', on())); };
    peek.addEventListener('click', () => { say.textContent = JOKES[ji++ % JOKES.length]; say.classList.add('show'); clearTimeout(st); st = setTimeout(() => say.classList.remove('show'), 4200); });
    let taps = 0, tt;
    $('.top b').addEventListener('click', () => {
      clearTimeout(tt); tt = setTimeout(() => { taps = 0; }, 1500);
      if (++taps >= 7) { taps = 0; store.set(KEY, !on()); sync(); toast(on() ? 'THE WHITE RABBIT IS HERE' : 'THE RABBIT HOPPED AWAY'); }
    });
    sync();
  })();

  // ---------------- NOTES (everyday notes; the journal never comes over) ----------------
  // The phone keeps ALL of them (phone-outbox.js: its own database), so NOTES opens, searches and edits anywhere,
  // with the laptop off. Typing is saved on the phone at once and sent when the laptop answers; what changed on the
  // laptop comes over the same way (PhoneBox.sync), whenever the two can reach each other.
  const N = { list: null, msg: '', live: false, syncing: false };
  const away = 'The laptop isn\'t reachable right now. Everything here is on this phone: read and write as usual, it syncs when the laptop is back.';
  const lockMsg = (r) => (r.exists === false ? 'NOTES isn\'t set up on the laptop yet. Open NOTES there once.'
    : 'NOTES is locked on the laptop. Open NOTES there once (everyday notes open without the journal password). What you write here waits on the phone.');
  const when = (iso) => { const t = Date.parse(iso); if (!t) return ''; const d = new Date(t); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }); };
  // show what's on the phone straight away, then bring it up to date
  async function loadNotes() {
    await PhoneBox.cache.ready();
    N.list = PhoneBox.cache.list()?.notes || null;
    renderNotes();
    N.syncing = true; renderNotes();
    try {
      const r = await PhoneBox.sync();
      if (r.locked) { N.msg = lockMsg(r); N.live = false; } else { N.msg = ''; N.live = true; }
    } catch (e) {
      const c = PhoneBox.cache.list();
      N.live = false;
      N.msg = /not paired/.test(e.message) ? '' : e.net ? `${away}${c?.at ? ` Last synced ${when(c.at)}.` : ''}` : `Can't sync notes: ${e.message}`;
    }
    N.syncing = false;
    N.list = PhoneBox.cache.list()?.notes || null;
    renderNotes();
  }
  PhoneBox.on('syncing', (s) => { if (tab === 'notes' && s.got) { N.list = PhoneBox.cache.list()?.notes || null; renderNotes(); } });
  PhoneBox.on('synced', () => { if (tab === 'notes' && !N.syncing) { N.list = PhoneBox.cache.list()?.notes || null; renderNotes(); } });
  function renderNotes() {
    const st = PhoneBox.state();
    const banner = [N.msg, st.n ? `⇡ ${st.n} change${st.n > 1 ? 's' : ''} saved on this phone, ${laptopUp ? 'sending…' : 'sent when the laptop is back'}` : '',
      st.failed ? `⚠ ${st.failed} couldn't be sent (kept on the phone)` : ''].filter(Boolean);
    const fresh = PhoneBox.newPages().map((o) => ({ id: o.tmp, title: o.title, preview: String(o.body || '').slice(0, 80), waiting: true }));
    const all = [...fresh, ...(N.list || [])];
    const top = banner.map((b) => `<div class="pn-msg">${esc(b)}</div>`).join('');
    if (!all.length) { $('#n-count').textContent = N.syncing ? 'bringing your notes onto this phone…' : ''; $('#n-list').innerHTML = top; return; }
    // search looks through the whole text of every page, not just the titles
    const w = $('#nq').value.toLowerCase().split(/\s+/).filter(Boolean);
    const l = !w.length ? all : all.filter((n) => { const t = `${n.title} ${n.notebook} ${n.section} ${n.waiting ? n.preview : PhoneBox.cache.body(n.id)}`.toLowerCase(); return w.every((x) => t.includes(x)); });
    $('#n-count').textContent = `${l.length} of ${all.length} notes${l.length > 150 ? ' · showing the newest 150' : ''} · ${N.syncing ? 'syncing…' : N.live ? 'all on this phone, up to date' : 'all on this phone'}`;
    $('#n-list').innerHTML = top + (l.slice(0, 150).map((n) => {
      const wait = n.waiting || PhoneBox.pendingFor(n.id);
      return `<button class="pn-note${wait ? ' waiting' : ''}" data-note="${esc(n.id)}"><b>${esc(n.title || 'untitled')}</b><span>${esc([wait ? '⇡ on phone' : when(n.updated), n.notebook, n.preview].filter(Boolean).join(' · '))}</span></button>`;
    }).join('') || '<div class="pn-msg">No notes match.</div>');
  }
  $('#nq').addEventListener('input', renderNotes);
  // EDIT a page: the text box is the page. 2 s after you stop typing (and on SAVE, close, or leaving the app) it is
  // saved on the phone straight away and then sent. If the laptop changed the same page meanwhile, both are kept:
  // yours arrives as "… (phone copy)". Pictures show as [picture 1]…; leave the tag and the picture stays.
  var NE = { id: null, base: null, dirty: false, timer: 0 };
  const noteSt = (txt, dirty) => { $('#note-st').textContent = txt; $('#note-st').classList.toggle('dirty', !!dirty); };
  function noteLine() { if (!NE.id) return; noteSt(PhoneBox.pendingFor(NE.id) ? (laptopUp ? 'SENDING…' : '✓ SAVED ON PHONE · SYNCS LATER') : laptopUp ? '✓ SAVED ON LAPTOP' : '✓ ON THIS PHONE'); }
  function openEditor(n) {
    clearTimeout(NE.timer);
    Object.assign(NE, { id: n.id || null, base: n.updated || null, dirty: false });
    $('#note-t').value = n.title || ''; $('#note-body').value = n.body || '';
    dispatchEvent(new CustomEvent('hs-looking', { detail: { title: n.title || '', text: n.body || '' } })); // (GROCERIES: foods in a recipe)
    // (a page too big for the phone came over cut: read it here, change it on the laptop)
    $('#note-t').readOnly = $('#note-body').readOnly = !!n.cut;
    if (n.cut) noteSt('TOO BIG TO EDIT ON THE PHONE · READ ONLY');
    else if (!n.id) noteSt('✎ NEW PAGE');
    else noteLine();
    $('#note-sheet').classList.remove('hidden');
    // a page opens at the bottom, cursor after the last word (the keyboard only comes up when you tap)
    const body = $('#note-body'); body.setSelectionRange(body.value.length, body.value.length);
    body.scrollTop = body.scrollHeight; requestAnimationFrame(() => { body.scrollTop = body.scrollHeight; });
  }
  // instant and offline-proof: only writes to the phone, the sending happens on its own
  function saveNote() {
    if (!NE.dirty) return true;
    clearTimeout(NE.timer);
    const title = $('#note-t').value, body = $('#note-body').value;
    if (!NE.id) { if (!title.trim() && !body.trim()) { NE.dirty = false; return true; } NE.id = PhoneBox.newNote(title, body); }
    else {
      NE.id = PhoneBox.saveNote(NE.id, NE.base, title, body);
      const c = PhoneBox.cache.note(NE.id);
      if (c) PhoneBox.cache.setNote({ ...c, title, body });
    }
    NE.dirty = false;
    noteLine();
    return true;
  }
  function schedule() { NE.dirty = true; noteSt('✎ EDITING…', true); clearTimeout(NE.timer); NE.timer = setTimeout(saveNote, 2000); }
  function closeNote() {
    if (!$('#note-sheet') || $('#note-sheet').classList.contains('hidden')) return;
    saveNote();
    clearTimeout(NE.timer); NE.dirty = false; NE.id = null;
    $('#note-sheet').classList.add('hidden'); $('#note-body').blur();
    loadNotes();
  }
  PhoneBox.on('sent', (s) => {
    if (s.k === 'new' && NE.id === s.tmp) NE.id = s.id;
    if ((s.k === 'save' || s.k === 'new') && NE.id === s.id) NE.base = s.updated || NE.base;
    if (s.k === 'copy') {
      toast(`CHANGED ON THE LAPTOP TOO · YOURS IS SAVED AS "${s.title.toUpperCase()}"`);
      if (NE.id === s.from || NE.id === PhoneBox.real(s.from)) { NE.id = s.id; NE.base = s.updated; $('#note-t').value = s.title; }
    }
    if (NE.id && !NE.dirty) noteLine();
  });
  PhoneBox.on('failed', (o) => toast(`COULDN'T SEND ${o.k === 'item' || o.k === 'todo' ? 'A LISTS CHANGE' : o.k === 'life' ? 'A LIFE CHECK-IN' : 'A NOTE'}${o.why ? ` (${o.why})` : ''} · KEPT ON THE PHONE`, true));
  PhoneBox.on('change', () => { if (tab === 'notes') renderNotes(); renderBox(); });
  $('#note-t').addEventListener('input', schedule);
  $('#note-body').addEventListener('input', schedule);
  $('#note-save').addEventListener('click', () => { if (NE.dirty) saveNote(); else noteLine(); });
  $('#note-x').addEventListener('click', closeNote);
  $('#note-top').addEventListener('click', () => { $('#note-body').scrollTop = 0; });
  $('#note-end').addEventListener('click', () => { const b = $('#note-body'); b.scrollTop = b.scrollHeight; });
  ['#note-top', '#note-end'].forEach((s) => $(s).addEventListener('pointerdown', (e) => e.preventDefault())); // (the keyboard stays up)
  // leaving the page (switching apps, locking the phone, closing the tab): save what's there, on the phone at once
  document.addEventListener('visibilitychange', () => { if (document.hidden && NE.dirty) saveNote(); });
  window.addEventListener('pagehide', () => { if (NE.dirty) saveNote(); });
  window.addEventListener('beforeunload', () => { if (NE.dirty) saveNote(); });
  $('#n-new').addEventListener('click', () => { openEditor({}); $('#note-t').focus(); });
  $('#n-list').addEventListener('click', (e) => { const b = e.target.closest('[data-note]'); if (b) openNote(b.dataset.note); });
  // (also from SEARCH INSIDE FILES in FILES: a NOTES page that matched)
  async function openNote(id) {
    const pend = PhoneBox.pendingFor(id);
    // still waiting on the phone: that's the newest version there is
    if (pend) return openEditor({ id, updated: pend.base, title: pend.title, body: pend.body });
    const c = PhoneBox.cache.note(id);
    if (c) return openEditor(c);
    // (not on the phone yet: the first sync is still bringing it over)
    try {
      const n = await hs.call('phoneNote', id);
      if (!n.locked) { PhoneBox.cache.setNote(n); return openEditor(n); }
      N.msg = lockMsg(n); renderNotes();
    } catch (err) { toast(err.net ? 'THIS PAGE ISN\'T ON THE PHONE YET · IT COMES OVER WITH THE NEXT SYNC' : err.message, true); }
  }
  $('#qn-add').addEventListener('click', () => {
    const v = $('#qn').value.trim(); if (!v) return;
    PhoneBox.addLine(v);
    $('#qn').value = ''; toast(laptopUp ? 'NOTE ADDED TO "PHONE NOTES"' : 'SAVED ON PHONE · SENDS WHEN THE LAPTOP IS BACK');
  });

  // ---------------- LISTS: the full TO-DO lives in phone-mobile.js (with LIFE, CLAUDE and MORE) ----------------
  // PULL TO REFRESH (phone-thumb.js): bring this page up to date without reopening it (no scroll reset)
  addEventListener('hs-refresh', (e) => {
    const t = e.detail.tab, w = e.detail.wait;
    w.push(tick());
    if (t === 'notes') w.push(loadNotes());
    if (t === 'music') w.push(loadLib(true));
    if (t === 'control' || t === 'laptop') w.push(refreshControl());
    if (t === 'phone') renderVitals();
  });
  // a page that comes with an optional add-on (phone-budget.js): both modes, in front of MORE
  function addTab(id, ic, label, group) {
    if (group && !FORCED_GROUP.has(id)) GROUP_OF[id] = group === 'THE LAPTOP' ? 'LAPTOP + DEVICES' : group;
    for (const list of Object.values(TABS)) if (!list.some(([x]) => x === id)) list.splice(list.findIndex(([x]) => x === 'more'), 0, [id, ic, label]);
    pagesChanged();
  }
  // HOME (phone-home.js) reads the same list the bar uses, so a page is never in one and missing from the other
  const pages = () => TABS[mode].filter(([id]) => gone[id] !== false).map(([id, ic, label]) => ({ id, ic, label: HOME_NAME[id] || label, group: GROUP_OF[id] || 'OTHER', words: KEYWORDS[id] || '', bar: MAIN[mode].includes(id) }));
  window.PhoneUI = { toast, up: () => laptopUp, tab: () => tab, mode: () => mode, main: () => MAIN[mode].slice(), show, addTab, avail, openNote, pages, groups: () => GROUPS.slice(), icon };

  // the ⇡ badge in the top bar: how many changes are waiting on the phone
  function renderBox() {
    const b = $('#top-box'); if (!b) return;
    const s = PhoneBox.state();
    b.classList.toggle('hidden', !s.n && !s.failed);
    b.classList.toggle('bad', !!s.failed || s.full);
    b.textContent = s.failed ? `⚠ ${s.failed}` : `⇡ ${s.n}`;
  }
  $('#top-box')?.addEventListener('click', () => {
    const s = PhoneBox.state();
    toast(s.full ? 'THE PHONE IS OUT OF ROOM FOR NOTES · CONNECT TO THE LAPTOP TO SEND THEM'
      : s.failed ? `${s.failed} CHANGE${s.failed > 1 ? 'S' : ''} COULDN'T BE SENT · KEPT ON THE PHONE` : s.locked ? `${s.n} WAITING · NOTES IS LOCKED ON THE LAPTOP`
      : `${s.n} CHANGE${s.n > 1 ? 'S' : ''} SAVED ON THE PHONE · ${laptopUp ? 'SENDING NOW' : 'SENT WHEN THE LAPTOP IS BACK'}`, !!s.failed);
    if (laptopUp) PhoneBox.kick();
  });
  renderBox();

  // MASTER LINK: this phone just swapped the pairing key for its own token (the home-screen app gets the same one)
  hs.on('paired', () => {
    if (SECURE && hs.key?.()) $('#manifest').href = `manifest.webmanifest?k=${encodeURIComponent(hs.key())}`;
    toast('THIS PHONE IS TRUSTED · NO MORE SCANNING');
  });

  // ---------------- start ----------------
  setOut(M.out);
  setMode(mode, true);
  renderHome(); // (the laptop's last stats, marked AS OF, before it answers)
  hs.call('vpnStatus').then((v) => { D.vpn = v; renderHome(); }).catch(() => {});
  // The first look for the laptop waits until every page script is in: a fast answer used to send 'hs-up' before the later pages
  // were listening. Opening on the last-used page hid that; opening on HOME does not (SHOP missed taking over the laptop's copy).
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick, { once: true }); else tick();
})();
