// CLAUDE tab (API engine): the HYPERSPACE tools Claude may use. src/claude-api.js sends Claude these definitions; when
// Claude calls one, renderer/claude.js runs it here. Tools that only read run at once; tools that change something wait
// for the user's ALLOW click (claude.js draws the card from describe()). Notes: everyday notes only (src/main.js
// claudeNotes uses the phone link's rules: never the journal, dated entries, diary or password sections), and only after
// the user said yes once (localStorage hs-cl-notes-ok: 'always' | 'no').
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (typeof hs === 'undefined' || hs.remote) return;
  const obj = (props, req) => ({ type: 'object', properties: props, required: req || Object.keys(props), additionalProperties: false });
  const str = (d, extra) => ({ type: 'string', description: d, ...(extra || {}) });
  const TABS = { operations: 'nexus', fans: 'afterburner', music: 'crate', deck: 'software', gaming: 'gamehub', router: 'router', senses: 'senses', notes: 'notes', todo: 'todo', hardware: 'hardware', settings: 'settings', claude: 'claude' };
  // app settings Claude may change (each one asks first). get() = current value, set(v) = change it
  const fun = (k) => { if (!window[k]) throw new Error('click effects and animations come with the FUN module, which is not installed'); return window[k]; };
  const SETTINGS = {
    fx: { label: 'Animated effects (FX)', values: ['high', 'low', 'off'], get: () => HS.fxLevel?.(), set: (v) => HS.actions.setFx(v) },
    lite_mode: { label: 'Looks level (EXTRA full looks, NORMAL looks off, LITE essentials only after a restart, AUTO)', values: ['auto', 'extra', 'normal', 'lite'], get: () => HS.lite?.mode, set: (v) => call('liteSet', { mode: v }) },
    accent: { label: 'Accent colour', values: ['green', 'cyan', 'blue', 'purple', 'pink', 'red', 'amber', 'white'], get: () => window.accentName?.(HS.config?.look), set: (v) => window.setAccent(v) },
    click_effects: { label: 'Click effects', values: ['off', 'low', 'normal', 'max'], get: () => window.hsClickFx?.get().level, set: (v) => fun('hsClickFx').set({ level: v }) },
    action_effects: { label: 'Action animations', values: ['off', 'low', 'normal'], get: () => window.hsActionFx?.get().level, set: (v) => fun('hsActionFx').set({ level: v }) },
    fan_mode: { label: 'Fan mode', values: ['auto', 'curve', 'max'], get: () => null, set: (v) => HS.actions.fanMode(v) },
    power_preset: { label: 'Power preset', values: ['eco', 'silent', 'gamer'], get: () => null, set: (v) => HS.actions.preset(v) },
    claude_theme: { label: 'CLAUDE tab colours', values: ['matrix', 'cyan', 'pink', 'purple', 'amber', 'mono'], get: () => look().theme, set: (v) => setLook({ theme: v }) },
    claude_messages: { label: 'CLAUDE tab message style', values: ['line', 'card'], get: () => look().bubbles, set: (v) => setLook({ bubbles: v }) },
    volume: { label: 'System volume (0-100)', values: null, get: () => null, set: (v) => HS.actions.volume(Math.max(0, Math.min(100, Math.round(Number(v))))) },
  };
  function look() { try { return { theme: 'matrix', bubbles: 'line', ...JSON.parse(localStorage.getItem('hs-cl-look') || '{}') }; } catch { return { theme: 'matrix', bubbles: 'line' }; } }
  function setLook(p) { try { localStorage.setItem('hs-cl-look', JSON.stringify({ ...look(), ...p })); } catch {} window.dispatchEvent(new Event('hs-cl-look')); }

  const DEFS = [
    { name: 'notes_search', ok: false, description: 'Search the user\'s everyday NOTES pages (title and text). Use an empty query to list the most recently changed pages. Returns id, title, notebook, section, last change and a short preview. The journal and private sections are never included.',
      input_schema: obj({ query: str('Words to look for; empty for recent pages') }) },
    { name: 'notes_read', ok: false, description: 'Read one NOTES page in full by its id (from notes_search). Pictures show as [picture N].',
      input_schema: obj({ id: str('The page id from notes_search') }) },
    { name: 'notes_create', ok: true, description: 'Make a new NOTES page (in the notebook "Notes"). Asks the user first. Use Markdown in the body. The title must not be a date.',
      input_schema: obj({ title: str('Page title'), body: str('Page text (Markdown)') }) },
    { name: 'notes_append', ok: true, description: 'Add text to the end of an existing NOTES page. Asks the user first.',
      input_schema: obj({ id: str('The page id from notes_search'), text: str('Text to add at the end (Markdown)') }) },
    { name: 'todo_list', ok: false, description: 'The user\'s TO-DO list: open tasks (id, text, category, due date, star) and today\'s DAILY items with whether they are ticked.',
      input_schema: obj({}) },
    { name: 'todo_add', ok: true, description: 'Add a task to the user\'s TO-DO list. Asks the user first.',
      input_schema: obj({ text: str('The task, short') }) },
    { name: 'todo_done', ok: true, description: 'Tick a task off on the TO-DO list by its id (from todo_list). Asks the user first.',
      input_schema: obj({ id: str('Task id from todo_list') }) },
    { name: 'app_status', ok: false, description: 'The laptop and app right now: CPU and GPU load, temperatures, RAM, disk, fan speeds when known, HYPERSPACE version, lite mode, effects, accent colour, which tab is open, whether NOTES is unlocked, and every app setting Claude can change with its current value.',
      input_schema: obj({}) },
    { name: 'app_set', ok: true, description: 'Change one HYPERSPACE setting. Asks the user first. Settings: ' + Object.entries(SETTINGS).map(([k, s]) => `${k} (${s.label}: ${s.values ? s.values.join(' | ') : 'a number'})`).join('; ') + '.',
      input_schema: obj({ setting: str('Which setting', { enum: Object.keys(SETTINGS) }), value: str('The new value, exactly as listed') }) },
    { name: 'app_open_tab', ok: false, description: 'Switch HYPERSPACE to one of its tabs so the user can see it.',
      input_schema: obj({ tab: str('Which tab', { enum: Object.keys(TABS) }) }) },
    { name: 'music_search', ok: false, description: 'Search, filter and SORT the user\'s HYPERSPACE music library (the MUSIC tab: rekordbox and their music folders). Read-only. Text filters are optional (empty string = any), match part of the word and ignore case; "text" looks in title, artist, album and genre together. '
      + 'key: a Camelot key (e.g. "8A") or musical key (e.g. "Am", "F#m"), empty = any; key_match "exact" = that key only, "compatible" = keys that mix well with it (same, ±1 on the Camelot wheel, or the relative major/minor). bpm_min / bpm_max: 0 = no limit. '
      + 'sort: artist (default), title, key (Camelot wheel order 1A, 1B, 2A…), bpm, plays (most first), length, added (newest first). To sort the WHOLE library leave every filter empty and set limit 200. '
      + 'Returns the number of matches and up to "limit" tracks (id, title, artist, album, genre, length, BPM, key, camelot, plays, missing when the file is gone). To lay songs out in the chat for the user to play, pass their ids (in this order) to music_show.',
      input_schema: obj({ artist: str('Part of the artist name, or empty'), title: str('Part of the song title, or empty'), album: str('Part of the album / folder name, or empty'), genre: str('Part of the genre, or empty'), text: str('Words to find anywhere, or empty'),
        key: str('Camelot ("8A") or musical ("Am") key, or empty for any'), key_match: str('How to use "key"', { enum: ['exact', 'compatible'] }),
        bpm_min: { type: 'number', description: 'Lowest BPM, 0 = no limit' }, bpm_max: { type: 'number', description: 'Highest BPM, 0 = no limit' },
        sort: str('Sort order', { enum: ['artist', 'title', 'key', 'bpm', 'plays', 'length', 'added'] }), descending: { type: 'boolean', description: 'Reverse the order' },
        limit: { type: 'integer', description: 'Most tracks to return, 1-200 (50 is a good default)' } }) },
    { name: 'music_artists', ok: false, description: 'List the artists in the user\'s music library with how many tracks each has, most tracks first. Read-only. "text" filters by part of the name (empty = all). Useful when a name might be spelled differently.',
      input_schema: obj({ text: str('Part of an artist name, or empty for all') }) },
    { name: 'music_show', ok: false, description: 'Show a tidy list of songs right in this chat (cover art, title, artist, album, length) with a play button on each and PLAY ALL / QUEUE ALL. It plays through HYPERSPACE\'s own MUSIC player. Use it whenever the user asks to see, collect or play songs. Give track ids from music_search, in the order to show them (max 200).',
      input_schema: obj({ title: str('A short heading for the list, e.g. "All songs by Subtronics"'), ids: { type: 'array', items: { type: 'string' }, description: 'Track ids from music_search' } }) },
    { name: 'app_ram_cleanup', ok: true, description: 'Run HYPERSPACE\'s RAM clean-up (frees memory that idle apps hold). Asks the user first.',
      input_schema: obj({}) },
  ];
  const byName = Object.fromEntries(DEFS.map((d) => [d.name, d]));
  const J = (x) => JSON.stringify(x, null, 1);
  const notesOk = () => { try { return localStorage.getItem('hs-cl-notes-ok'); } catch { return null; } };

  async function notesCall(op, a, b) {
    const r = await call('claudeNotes', op, a, b);
    if (r && r.locked) throw new Error('NOTES is locked. The user needs to open the NOTES tab and unlock it first.');
    return r;
  }
  function perfSummary() {
    const p = HS.data?.perf || {}, out = {};
    for (const k of ['cpu', 'gpu', 'ram', 'mem', 'temps', 'temp', 'cpuTemp', 'gpuTemp', 'fans', 'battery', 'uptime', 'disk']) if (p[k] != null) out[k] = p[k];
    if (Array.isArray(p.drives)) out.drives = p.drives.map((d) => ({ mount: d.mount, usedGB: Math.round(d.used / 1073741824), sizeGB: Math.round(d.size / 1073741824) }));
    return Object.keys(out).length ? out : p;
  }

  // music (read-only): the MUSIC tab's own library index (renderer/crate.js); Claude gets tags and ids, never file paths
  // (the store is the music-lib base module, window.MusicLib; without that module there is no library to read)
  async function lib() {
    if (!window.MusicLib) throw new Error('The MUSIC library is not available (the MUSIC LIBRARY module is not installed).');
    const l = window.CRATE?.ensureLib ? await window.CRATE.ensureLib() : await window.MusicLib.ensure();
    if (!l || !l.tracks) throw new Error('The music library could not be read.');
    return l.tracks;
  }
  const low = (x) => String(x || '').toLowerCase();
  function trackInfo(t) {
    const n = window.MusicLib.names(t), len = Number(t.len) || 0;
    return { id: t.id, title: n.title, artist: n.artist || undefined, album: t.album || undefined, genre: t.genre || undefined, length: len ? window.MusicLib.fmtLen(len) : undefined,
      bpm: t.bpm ? Math.round(t.bpm * 10) / 10 : undefined, key: t.key ? window.MusicLib.keyLabel(t) : undefined, camelot: (t.key && window.MusicLib.camelot(t.key)) || undefined, plays: window.MusicLib.plays(t) || undefined, missing: t.exists ? undefined : true };
  }
  const sortKey = (i) => low(i.artist || '~') + ' | ' + low(i.title);

  async function run(name, input) {
    input = input || {};
    switch (name) {
      case 'notes_search': { const r = await notesCall('list', input.query || ''); return J({ total: r.total, pages: r.notes.map(({ id, title, notebook, section, updated, preview }) => ({ id, title, notebook, section, updated, preview })) }); }
      case 'notes_read': { const r = await notesCall('read', input.id); return J({ id: r.id, title: r.title, notebook: r.notebook, section: r.section, updated: r.updated, body: r.body }); }
      case 'notes_create': { const r = await notesCall('new', input.title, input.body); return `Made the page "${String(input.title || 'New page')}" (id ${r.id}) in NOTES.`; }
      case 'notes_append': { const r = await notesCall('append', input.id, input.text); if (r && r.conflict) throw new Error('The page changed while this was running; nothing was added. Try again.'); return 'Added the text to the end of the page.'; }
      case 'todo_list': {
        const s = (await call('todoGet')) || {}, n = new Date(), day = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
        const tasks = (s.tasks || []).filter((t) => t && !t.done).slice(0, 150).map((t) => ({ id: t.id, text: t.text, cat: t.cat, due: t.due || undefined, star: !!t.star || undefined }));
        const daily = (s.daily || []).filter(Boolean).slice(0, 60).map((d) => ({ id: d.id, text: d.text, doneToday: Array.isArray(d.days) && d.days.some((x) => String(x).startsWith(day)) }));
        return J({ open_tasks: tasks, daily });
      }
      case 'todo_add': { await call('todoDockAdd', input.text); return `Added "${input.text}" to the TO-DO list.`; }
      case 'todo_done': { await call('todoDockTick', 'task', input.id, true); return 'Ticked off.'; }
      case 'app_status': {
        let ver = ''; try { ver = (await call('appInfo')).version; } catch {}
        let notes = 'unknown'; try { const n = await call('notesState'); notes = !n?.exists ? 'not set up' : n.open ? `unlocked (${n.count} pages)` : 'locked'; } catch {}
        const settings = Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => { let v = null; try { v = s.get(); } catch {} return [k, v ?? '(not readable)']; }));
        return J({ version: ver, tab: HS.view, notes, lite: HS.lite ? { mode: HS.lite.mode, on: !!HS.lite.on } : undefined, settings, laptop: perfSummary() });
      }
      case 'app_set': {
        const s = SETTINGS[input.setting]; if (!s) throw new Error('No such setting.');
        let v = String(input.value || '').trim().toLowerCase();
        if (s.values && !s.values.includes(v)) throw new Error(`${s.label} can be: ${s.values.join(', ')}.`);
        if (!s.values && !Number.isFinite(Number(v))) throw new Error(`${s.label} needs a number.`);
        await s.set(v);
        return `${s.label} is now ${v}.`;
      }
      case 'app_open_tab': { const v = TABS[input.tab]; if (!v) throw new Error('No such tab.'); showView(v); return `Opened ${String(input.tab).toUpperCase()}.`; }
      case 'music_search': {
        const all = await lib(), f = { artist: low(input.artist).trim(), title: low(input.title).trim(), album: low(input.album).trim(), genre: low(input.genre).trim(), text: low(input.text).trim() };
        const lim = Math.max(1, Math.min(200, Math.round(Number(input.limit) || 50)));
        const cam = (k) => (k ? window.MusicLib.camelot(String(k).trim()) || null : null);
        let want = null;
        if (String(input.key || '').trim()) { want = cam(input.key) || cam(String(input.key).trim().replace(/^(.)/, (c) => c.toUpperCase())); if (!want) throw new Error(`"${input.key}" is not a key I know. Use Camelot like 8A or musical like Am.`); }
        const wn = want && parseInt(want, 10), wl = want && want.slice(-1);
        const keyOk = (c) => { if (!want) return true; if (!c) return false; if (input.key_match !== 'compatible') return c === want;
          const n = parseInt(c, 10), l = c.slice(-1), d = Math.min((n - wn + 12) % 12, (wn - n + 12) % 12); return (l === wl && d <= 1) || (n === wn); };
        const lo = Number(input.bpm_min) || 0, hi = Number(input.bpm_max) || 0;
        const added = new Map(all.map((t) => [t.id, Date.parse(t.added) || 0]));
        const hits = all.map(trackInfo).filter((i) => (!f.artist || low(i.artist).includes(f.artist)) && (!f.title || low(i.title).includes(f.title)) && (!f.album || low(i.album).includes(f.album)) && (!f.genre || low(i.genre).includes(f.genre))
          && (!f.text || f.text.split(/\s+/).every((w) => low(`${i.title} ${i.artist} ${i.album} ${i.genre}`).includes(w)))
          && keyOk(i.camelot) && (!lo || (i.bpm && i.bpm >= lo)) && (!hi || (i.bpm && i.bpm <= hi)));
        const camVal = (c) => (c ? parseInt(c, 10) * 2 + (c.endsWith('B') ? 1 : 0) : 999);
        const lenS = (i) => { const m = /^(\d+):(\d\d)$/.exec(i.length || ''); return m ? +m[1] * 60 + +m[2] : 0; };
        const SORTS = { artist: (a, b) => (sortKey(a) < sortKey(b) ? -1 : 1), title: (a, b) => (low(a.title) < low(b.title) ? -1 : 1), key: (a, b) => camVal(a.camelot) - camVal(b.camelot) || (a.bpm || 999) - (b.bpm || 999),
          bpm: (a, b) => (a.bpm || 9999) - (b.bpm || 9999), plays: (a, b) => (b.plays || 0) - (a.plays || 0), length: (a, b) => lenS(a) - lenS(b), added: (a, b) => added.get(b.id) - added.get(a.id) };
        const sort = SORTS[input.sort] ? input.sort : 'artist';
        hits.sort(SORTS[sort]); if (input.descending) hits.reverse();
        const noKey = sort === 'key' ? hits.filter((i) => !i.camelot).length : undefined;
        return J({ library_size: all.length, matches: hits.length, sorted_by: sort + (input.descending ? ' (reversed)' : ''), without_key: noKey, shown: Math.min(lim, hits.length), tracks: hits.slice(0, lim) });
      }
      case 'music_artists': {
        const all = await lib(), q = low(input.text).trim(), n = new Map();
        for (const t of all) { const a = window.MusicLib.names(t).artist || '(no artist)'; if (!q || low(a).includes(q)) n.set(a, (n.get(a) || 0) + 1); }
        const list = [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
        return J({ artists: list.length, list: list.slice(0, 150).map(([artist, tracks]) => ({ artist, tracks })) });
      }
      case 'music_show': {
        const all = await lib(), byId = new Map(all.map((t) => [t.id, t]));
        const ids = [...new Set((Array.isArray(input.ids) ? input.ids : []).map(String))].filter((id) => byId.has(id)).slice(0, 200);
        if (!ids.length) throw new Error('None of those ids are in the library. Use the ids music_search returned.');
        const title = String(input.title || 'Songs').slice(0, 80);
        return { text: `Showed "${title}" with ${ids.length} track${ids.length > 1 ? 's' : ''} in the chat. The user can press play on any of them.`, card: { title, ids } };
      }
      case 'app_ram_cleanup': { await HS.actions.vacuum(); return 'RAM clean-up started (see the toast for how much was freed).'; }
    }
    const a = AREA.get(name);
    if (a) return a.run(name, input, KIT, run);
    throw new Error('Unknown tool ' + name);
  }

  // ---------- area modules (renderer/claude-tools-*.js) ----------
  // Each calls hsClaudeTools.add({ defs: [{ name, ok, description, input_schema }], run(name, input, kit), describe(name, input), preview?(name, input) }).
  // run() returns text, or { text, card } where card is one of:
  //   { kind: 'stats', title, items: [{ label, value, sub?, level?: 'ok' | 'warn' | 'bad' }] }
  //   { kind: 'table', title, cols: [..], rows: [[..], ..], note? }
  //   { kind: 'list', title, rows: [{ title, sub?, badge?, action?: { label, tool, input } }], note? }   (action re-runs a tool, ALLOW if it changes things)
  //   { kind: 'tracks', title, ids }
  const AREA = new Map(), AREA_DEFS = [];
  // main-process calls the agent may NEVER make (keys, passwords, the raw notes vault incl. journal, Claude's own engine)
  // the ONLY main-process calls area tools may make (an allowlist: never keys, passwords, the raw notes vault, Claude's own
  // engine). HyperCore ('core') only for the two Windows-media commands.
  const ALLOWED = new Set(['perf', 'procs', 'procClose', 'thermalHistory', 'hwState', 'opsNet', 'todoGet', 'todoSave', 'todoSaveNotify', 'todoDockTick',
    'gmGet', 'gmLaunch', 'mkGet', 'mkQuotes', 'openTarget', 'pipeGet', 'portNames', 'remoteInfo', 'remoteTrusted', 'routerGet', 'routerRunNow', 'routerUndo',
    'spoutGet', 'usbHistory', 'usbTree', 'vjDisplays', 'wallGet', 'core']);
  const CORE_OK = new Set(['media.get', 'media.cmd']);
  const SECRET_FILE = /(^|[\\/])(config\.h|\.env(\..*)?|\.npmrc|\.pgpass|\.git-credentials|\.netrc|.*\.(key|pem|pfx|p12|kdbx|ppk|keystore|jks|ovpn|conf)|credentials?(\.json)?|secrets?(\.json)?|id_(rsa|ed25519|ecdsa|dsa).*|wg\d*\.conf)$/i;
  const SECRET_TXT = /\b(?:sk-ant-[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/g;
  function safeCall(name, ...args) {
    if (!ALLOWED.has(String(name)) || (name === 'core' && !CORE_OK.has(String(args[0])))) return Promise.reject(new Error('HYPERSPACE does not let Claude use that.'));
    return call(name, ...args);
  }
  const KIT = {
    call: safeCall, J, obj, str, low,
    int: (d, min, max) => ({ type: 'integer', description: `${d} (${min}-${max})` }),
    clamp: (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; },
    secretFile: (p) => SECRET_FILE.test(String(p || '')),
    scrub: (t) => String(t ?? '').replace(SECRET_TXT, '[hidden]'),
    fmtBytes: (b) => { b = Number(b) || 0; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < 4) { b /= 1024; i++; } return `${b.toFixed(i && b < 10 ? 1 : 0)} ${u[i]}`; },
    ago: (ms) => { const s = Math.round((Date.now() - Number(ms)) / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; },
  };
  function add(m) {
    for (const d of m.defs || []) {
      if (byName[d.name] || AREA.has(d.name)) { console.warn('claude tool twice', d.name); continue; }
      AREA.set(d.name, m); AREA_DEFS.push(d);
    }
  }

  // what the ALLOW card says, in plain words
  function describe(name, i) {
    i = i || {};
    switch (name) {
      case 'notes_create': return `Make a new NOTES page "${i.title}"`;
      case 'notes_append': return 'Add text to the end of a NOTES page';
      case 'todo_add': return `Add to TO-DO: "${i.text}"`;
      case 'todo_done': return 'Tick off a TO-DO task';
      case 'app_set': { const s = SETTINGS[i.setting]; return `Change ${s ? s.label : i.setting} to ${String(i.value).toUpperCase()}`; }
      case 'app_ram_cleanup': return 'Run the RAM clean-up';
    }
    const a = AREA.get(name);
    if (a && a.describe) { try { return a.describe(name, i) || name; } catch {} }
    return name;
  }
  const preview = (name, i) => {
    if (name === 'notes_create') return String(i?.body || '');
    if (name === 'notes_append') return String(i?.text || '');
    const a = AREA.get(name); if (a && a.preview) { try { return a.preview(name, i) || ''; } catch {} }
    return '';
  };

  window.hsClaudeTools = {
    defs: () => [...DEFS, ...AREA_DEFS].map(({ name, description, input_schema, ok }) => ({ name, description, input_schema, ok: !!ok })),
    needsOk: (name) => !!(byName[name] || AREA_DEFS.find((d) => d.name === name))?.ok,
    add, KIT,
    allTracks: async () => (await lib()).map(trackInfo), // data_query's music_library source (tags only, never paths)
    isNotes: (name) => /^notes_/.test(name),
    lib, // the music library (loads it if MUSIC was never opened); tracks(ids) = those tracks, or null before it is loaded
    tracks: (ids) => (window.MusicLib?.S.lib ? ids.map((id) => window.MusicLib.S.byId.get(id)).filter(Boolean) : null),
    notesOk, setNotesOk: (v) => { try { localStorage.setItem('hs-cl-notes-ok', v); } catch {} },
    describe, preview, run, SETTINGS,
  };
})();
