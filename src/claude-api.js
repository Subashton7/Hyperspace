// CLAUDE tab, API engine: talks to the Claude API directly with the user's own Console API key (billed to Console credit),
// next to the Claude Code engine in src/claude.js. Uses the official SDK (@anthropic-ai/sdk), streaming.
// The key: pasted by the user in Settings > CLAUDE API, stored encrypted with Electron safeStorage in userData, used only
// here in the main process. It is never sent to a page, written to a log, or returned by any call.
// Events go out on the same 'claude-ev' channel the Claude Code engine uses, so renderer/claude.js draws both.
const fs = require('fs');
const path = require('path');

// USD per million tokens (platform.claude.com/docs/en/about-claude/pricing, checked 2026-11-18).
// in = uncached input, cw = 5-minute cache write, cr = cache read, out = output. Haiku 5.5 price is for prompts up to 100k tokens.
const PRICES = {
  'claude-haiku-5-5': { label: 'HAIKU 5.5', note: 'fastest, cheapest', in: 0.10, cw: 0.125, cr: 0.01, out: 0.50, web: false },
  'claude-sonnet-5-5': { label: 'SONNET 5.5', note: 'everyday', in: 2, cw: 2.50, cr: 0.10, out: 10, web: true },
  'claude-opus-5-5': { label: 'OPUS 5.5', note: 'smartest', in: 4, cw: 5, cr: 0.20, out: 20, web: true },
};
const WEB_SEARCH_USD = 0.01; // $10 per 1,000 searches
const EFFORTS = ['low', 'medium', 'high'];
const MAX_ROUNDS = 25; // tool round-trips per message (the agent chains steps; the monthly budget still stops it)
const DEFAULTS = { model: 'claude-sonnet-5-5', effort: 'medium', budget: 10, web: true, instructions: '' };
const KEY_RE = /^sk-ant-[A-Za-z0-9_-]{20,}$/;
const IMG = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.html', '.htm', '.css', '.py', '.ino', '.c', '.h', '.cpp', '.hpp', '.cs', '.ps1', '.bat', '.cmd', '.sh', '.yml', '.yaml', '.toml', '.ini', '.cfg', '.xml', '.log', '.srt', '.sql', '.java', '.go', '.rs', '.lua', '.glsl', '.frag', '.vert']);
const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + `… (+${s.length - n} chars)` : s; };
const month = () => new Date().toISOString().slice(0, 7);
const usd = (n) => Math.round(n * 1e6) / 1e6;

module.exports.attach = ({ local, dataDir, broadcast, safeStorage, dialog, getWin, getProjects, makeClient, ownerName = '' }) => {
  // who the prompt talks about: the owner's name in the private build (personal/owner.json, passed in by main.js), else "the user"
  const U = ownerName || 'the user', UC = ownerName || 'The user', Us = ownerName ? `${ownerName}'s` : "the user's", UsC = ownerName ? `${ownerName}'s` : "The user's";
  const f = (n) => path.join(dataDir, n);
  const keyFile = f('claude-api-key.bin'), setFile = f('claude-api.json'), useFile = f('claude-api-usage.json'), chatFile = f('claude-api-chats.json');
  const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
  const writeJson = (p, v) => { try { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(v)); } catch {} };

  // ---------- settings + usage ----------
  let settings = { ...DEFAULTS, ...readJson(setFile, {}) };
  const saveSettings = () => writeJson(setFile, settings);
  let usage = readJson(useFile, { months: {} });
  if (!usage.months) usage = { months: {} };
  const thisMonth = () => (usage.months[month()] ||= { usd: 0, tin: 0, tout: 0, calls: 0, searches: 0 });
  function addUsage(model, u) {
    const p = PRICES[model] || PRICES[DEFAULTS.model];
    const tin = u.input_tokens || 0, cw = u.cache_creation_input_tokens || 0, cr = u.cache_read_input_tokens || 0, tout = u.output_tokens || 0;
    const searches = (u.server_tool_use && u.server_tool_use.web_search_requests) || 0;
    const cost = (tin * p.in + cw * p.cw + cr * p.cr + tout * p.out) / 1e6 + searches * WEB_SEARCH_USD;
    const m = thisMonth(); m.usd = usd(m.usd + cost); m.tin += tin + cw + cr; m.tout += tout; m.calls += 1; m.searches += searches;
    writeJson(useFile, usage);
    return { cost, tokIn: tin + cw + cr, tokOut: tout };
  }

  // ---------- the key (encrypted at rest, main process only) ----------
  // (Linux: only with a real keyring such as KDE Wallet; the 'basic_text' fallback uses a fixed key, so no saving then)
  // (HS_LINUX_ALLOW_BASIC: dev test runs only, in a box with no keyring; the installed app never takes it)
  const weakLinux = () => process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text' && !(process.env.HS_LINUX_ALLOW_BASIC && !require('electron').app.isPackaged);
  const canEncrypt = () => { try { return !!safeStorage && safeStorage.isEncryptionAvailable() && !weakLinux(); } catch { return false; } };
  const hasKey = () => fs.existsSync(keyFile);
  function readKey() { try { return safeStorage.decryptString(fs.readFileSync(keyFile)); } catch { return ''; } }
  let client = null, clientFor = '';
  function api() {
    const k = readKey();
    if (!k) throw Object.assign(new Error('No API key saved yet. Add it in Settings > GENERAL > CLAUDE API.'), { noKey: true });
    if (!client || clientFor !== k.slice(-8)) { client = makeClient(k); clientFor = k.slice(-8); }
    return client;
  }

  // ---------- plain-language errors ----------
  function why(e) {
    const s = Number(e && e.status), msg = String((e && e.message) || e || '');
    if (e && e.noKey) return msg;
    if (e && (e.name === 'APIUserAbortError' || /aborted/i.test(msg))) return 'Stopped.';
    if (s === 401) return 'The API key was not accepted. Make a new key in the Claude Console (platform.claude.com > Keys) and paste it in Settings > GENERAL > CLAUDE API.';
    if (s === 403) return 'This key is not allowed to do that (check the key\'s workspace in the Console).';
    if (s === 429) return /spend_limit|spend limit/i.test(msg) ? 'Your Console monthly spend limit is reached. Raise it in the Console (Spending & usage > Spend limits) or wait for next month.' : 'Too many requests right now. Wait a minute and send again.';
    if (s === 400 && /credit balance|billing/i.test(msg)) return 'Your Console credit is used up. Add credit in the Console (Billing), then send again.';
    if (s === 529 || s >= 500) return 'Claude is overloaded or having a problem right now. Try again in a minute.';
    if (!s && /connect|network|ENOTFOUND|ECONN|fetch failed|timed? ?out/i.test(msg)) return 'Could not reach Claude. Check the internet connection.';
    return 'Claude API: ' + clip(msg.replace(/^\d{3}\s*/, ''), 400);
  }

  // ---------- read-only tools for a project folder ----------
  const BLOCK_DIR = new Set(['.git', 'node_modules', '.venv', '__pycache__']);
  const BLOCK_FILE = /^(config\.h|\.env(\..*)?|.*\.(pem|key|pfx|p12|kdbx|dpapi)|id_(rsa|ed25519).*|notes-key.*|claude-api-key\.bin|.*secret.*|.*credential.*)$/i;
  const SECRET = /\b(?:sk-ant-[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/g;
  function inside(root, rel) {
    const base = fs.realpathSync(root);
    const want = path.resolve(base, String(rel || '.'));
    let real; try { real = fs.realpathSync(want); } catch { throw new Error('Not found: ' + rel); }
    if (real !== base && !real.startsWith(base + path.sep)) throw new Error('That path is outside the project folder.');
    const parts = path.relative(base, real).split(path.sep);
    if (parts.some((p) => BLOCK_DIR.has(p))) throw new Error('That folder is not readable here.');
    if (BLOCK_FILE.test(path.basename(real))) throw new Error('That file may hold passwords or keys, so it is not readable here.');
    return { base, real };
  }
  const TOOLS = [
    { name: 'list_files', description: 'List the files and folders in a folder of the current project (read-only). Use "." for the project root.', strict: true,
      input_schema: { type: 'object', properties: { path: { type: 'string', description: 'Folder path relative to the project root' } }, required: ['path'], additionalProperties: false } },
    { name: 'read_file', description: 'Read a text file from the current project (read-only). Long files are cut; use start_line to read further.', strict: true,
      input_schema: { type: 'object', properties: { path: { type: 'string', description: 'File path relative to the project root' }, start_line: { type: 'integer', description: 'First line to read, 1-based (use 1 for the start)' } }, required: ['path', 'start_line'], additionalProperties: false } },
    { name: 'find_text', description: 'Search the text files of the current project for a word or phrase (case-insensitive). Returns file:line matches.', strict: true,
      input_schema: { type: 'object', properties: { text: { type: 'string', description: 'The text to look for' } }, required: ['text'], additionalProperties: false } },
  ];
  function runTool(root, name, input) {
    input = input && typeof input === 'object' ? input : {};
    if (name === 'list_files') {
      const { real } = inside(root, input.path || '.');
      if (!fs.statSync(real).isDirectory()) throw new Error('That is a file, not a folder.');
      const items = fs.readdirSync(real, { withFileTypes: true }).filter((d) => !BLOCK_DIR.has(d.name)).slice(0, 400);
      return items.map((d) => (d.isDirectory() ? d.name + '/' : d.name)).join('\n') || '(empty folder)';
    }
    if (name === 'read_file') {
      const { real } = inside(root, input.path);
      const st = fs.statSync(real);
      if (!st.isFile()) throw new Error('That is a folder; use list_files.');
      if (st.size > 4 * 1024 * 1024) throw new Error('That file is over 4 MB, too big to read here.');
      const buf = fs.readFileSync(real);
      if (buf.subarray(0, 8000).includes(0)) throw new Error('That is not a text file.');
      const lines = buf.toString('utf8').split('\n');
      const from = Math.max(1, Number(input.start_line) || 1);
      let out = '', i = from - 1;
      for (; i < lines.length && out.length < 60000; i++) out += `${i + 1}\t${lines[i]}\n`;
      if (i < lines.length) out += `… (${lines.length - i} more lines; read again with start_line ${i + 1})`;
      return out.replace(SECRET, '[hidden]');
    }
    if (name === 'find_text') {
      const q = String(input.text || '').toLowerCase(); if (!q) throw new Error('Nothing to search for.');
      const base = fs.realpathSync(root), hits = []; let files = 0;
      const walk = (dir) => {
        let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const d of ents) {
          if (hits.length >= 150 || files >= 3000) return;
          const p = path.join(dir, d.name);
          if (d.isDirectory()) { if (!BLOCK_DIR.has(d.name) && !d.name.startsWith('.')) walk(p); continue; }
          if (!TEXT_EXT.has(path.extname(d.name).toLowerCase()) || BLOCK_FILE.test(d.name)) continue;
          let s; try { if (fs.statSync(p).size > 1024 * 1024) continue; s = fs.readFileSync(p, 'utf8'); } catch { continue; }
          files++;
          s.split('\n').forEach((ln, i) => { if (hits.length < 150 && ln.toLowerCase().includes(q)) hits.push(`${path.relative(base, p)}:${i + 1}: ${ln.trim().slice(0, 200)}`); });
        }
      };
      walk(base);
      return (hits.join('\n') || 'No matches.').replace(SECRET, '[hidden]');
    }
    throw new Error('Unknown tool ' + name);
  }

  // ---------- attachments (only files the user picked in this app run, or pasted images) ----------
  const picked = new Set();
  local.claudeApiPickFiles = async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Attach files for Claude', properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images, PDFs and text', extensions: [...Object.keys(IMG), '.pdf', ...TEXT_EXT].map((e) => e.slice(1)) }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled) return [];
    return r.filePaths.slice(0, 10).map((p) => { picked.add(p); let size = 0; try { size = fs.statSync(p).size; } catch {} return { path: p, name: path.basename(p), size }; });
  };
  function attachBlocks(list) {
    const blocks = [], names = [];
    for (const a of (Array.isArray(list) ? list : []).slice(0, 10)) {
      if (a && a.kind === 'paste' && /^image\/(png|jpeg|gif|webp)$/.test(a.media_type) && typeof a.data === 'string') {
        if (a.data.length > 7 * 1024 * 1024) throw new Error('That pasted picture is too big (over 5 MB).');
        blocks.push({ type: 'image', source: { type: 'base64', media_type: a.media_type, data: a.data } }); names.push('pasted picture'); continue;
      }
      const p = a && a.path;
      if (!p || !picked.has(p)) throw new Error('Attach files with the ATTACH button.');
      const ext = path.extname(p).toLowerCase(), size = fs.statSync(p).size, name = path.basename(p);
      if (IMG[ext]) { if (size > 5 * 1024 * 1024) throw new Error(name + ' is over 5 MB.'); blocks.push({ type: 'image', source: { type: 'base64', media_type: IMG[ext], data: fs.readFileSync(p).toString('base64') } }); }
      else if (ext === '.pdf') { if (size > 25 * 1024 * 1024) throw new Error(name + ' is over 25 MB.'); blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fs.readFileSync(p).toString('base64') }, title: name }); }
      else if (TEXT_EXT.has(ext)) { if (size > 400 * 1024) throw new Error(name + ' is over 400 KB.'); blocks.push({ type: 'text', text: `File: ${name}\n\`\`\`\n${fs.readFileSync(p, 'utf8').replace(SECRET, '[hidden]')}\n\`\`\`` }); }
      else throw new Error(name + ': Claude can read pictures, PDFs and text files only.');
      names.push(name);
    }
    return { blocks, names };
  }

  // ---------- HYPERSPACE tools (notes, to-do, app settings): defined and run by the page (renderer/claude-tools.js) ----------
  // The page sends their definitions with each message; when Claude calls one, this asks the page to run it (the page
  // shows ALLOW / DENY for anything that changes something) and waits for the answer.
  // one prefix per HYPERSPACE area (renderer/claude-tools*.js). The API takes at most 20 strict tools per request, so
  // strict (schema-checked input) goes to the tools that change something (ok: true) first; the page checks the rest.
  const APP_TOOL_RE = /^(notes|todo|app|music|vj|sys|fan|power|privacy|game|files|usb|phone|media|deck|daily|data|ui|market)_[a-z_]{2,30}$/;
  function cleanAppTools(list) {
    const out = [];
    for (const t of Array.isArray(list) ? list.slice(0, 90) : []) {
      if (!t || !APP_TOOL_RE.test(t.name) || out.some((x) => x.name === t.name) || typeof t.description !== 'string' || !t.input_schema || t.input_schema.type !== 'object') continue;
      out.push({ name: t.name, description: clip(t.description, 1200), input_schema: t.input_schema, ok: !!t.ok });
    }
    let n = 0;
    for (const pass of [true, false]) for (const t of out) if (t.ok === pass && n < 20) { t.strict = true; n++; }
    for (const t of out) delete t.ok;
    return out;
  }
  const pendingTools = new Map(); // `${key}|${tool id}` -> resolve
  function askPage(key, st, b) {
    return new Promise((resolve) => {
      const id = `${key}|${b.id}`;
      const timer = setTimeout(() => { pendingTools.delete(id); resolve({ text: `${UC} did not answer in time, so nothing was done.`, err: true }); }, 10 * 60 * 1000);
      pendingTools.set(id, (r) => { clearTimeout(timer); pendingTools.delete(id); resolve(r); });
      st.cancel = () => { for (const [k, fn] of pendingTools) if (k.startsWith(key + '|')) fn({ text: 'Stopped.', err: true }); };
      emit(key, { t: 'apptool', id: b.id, name: b.name, input: b.input ?? {} });
    });
  }
  local.claudeApiToolResult = (_e, key, id, r) => {
    const fn = pendingTools.get(`${key}|${id}`); if (!fn) return false;
    r = r || {}; fn({ text: clip(typeof r.text === 'string' ? r.text : JSON.stringify(r.text ?? ''), 60000), err: !!r.err }); return true;
  };

  // ---------- chats ----------
  const convos = new Map(); // chat key -> { messages: [...full API content...] }
  const runs = new Map(); // chat key -> { stream, stopped }
  const emit = (key, ev) => broadcast('claude-ev', { key, ...ev });
  const project = (scope) => (scope && scope !== 'general' ? (getProjects() || []).find((p) => p.id === scope) || null : null);

  function systemPrompt(proj, appTools) {
    let s = `You are Claude, running inside HYPERSPACE, ${Us} Windows control-deck app, through the Claude API. `
      + `${ownerName ? `${ownerName} is` : 'The user may be'} learning to code: explain in plain words, keep answers focused, and use Markdown (short paragraphs, lists, fenced code blocks with a language).`;
    if (proj) s += `\n\nThis chat is about the project "${proj.name}" in the folder ${proj.path}. You can look at its files with list_files, read_file and find_text (read-only). You cannot edit files or run commands here; when a change is needed, show the exact change and say that the CLAUDE CODE engine (switch at the top of the CLAUDE tab) can apply it.`;
    else s += '\n\nThis is a general chat with no project folder attached.';
    if (settings.web) s += ' You can search the web and open web pages when that helps; say where facts came from.';
    if (appTools && appTools.length) s += `\n\nYou also have HYPERSPACE tools: ${Us} everyday NOTES (search, read, add; never their journal or private sections), their TO-DO list, the app's status (CPU, GPU, temperatures), and some app settings and actions. `
      + `Use them whenever a question is about their notes, tasks, this laptop or the app. Tools that change something show ${U} an ALLOW / DENY button first: call them only when they asked for that change, `
      + 'and never say a change happened unless the tool result says it did. Quote note titles so they can find them in NOTES.'
      + ` You are the built-in HYPERSPACE agent: when ${U} asks for something the app can do (their computer, fans and power, mic and camera, music and VJ, TO-DO and notes, files, USB, games, phone), do it with these tools, chaining several calls when needed, instead of telling them which buttons to press. `
      + 'Tool results that end in a card are already shown to them in the chat as a tidy panel, so add only a short line about them. You can never see API keys, passwords, their journal or private sections.';
    if (appTools && appTools.some((t) => t.name === 'music_show')) s += `\n\nYou can see ${Us} HYPERSPACE music library (read-only) with music_search and music_artists. When they ask to find, collect or play songs, search first (try music_artists if a name finds nothing), `
      + 'then call music_show with the track ids so the songs appear in the chat with play buttons. Do not also list every song as text after music_show; a short line about what you showed is enough. You can never move, rename, delete or retag their music.';
    if (appTools && appTools.some((t) => t.name === 'ui_read')) s += `\n\nHOW TO WORK: you are an agent inside HYPERSPACE, not just a chatbot. For each request, think about what ${U} actually wants, plan the steps, then do them with your tools, chaining as many calls as it takes, and check the result before you say it is done. `
      + `Do not tell ${U} a feature is missing until you have looked: `
      + '(1) a dedicated tool if one fits; (2) data_query for ANY sorting, filtering, counting, grouping, "top N" or statistics question over music (source music_library), TO-DO, games, apps, USB, router moves or any other read-only tool\'s list; '
      + `(3) ui_read then ui_press / ui_set to use any HYPERSPACE screen directly for everything else. Read-only steps need no permission; every change shows ${U} ALLOW / DENY, so ask for exactly the change they wanted. `
      + 'If a step fails, read the error, adjust and try another way before giving up.\n\n'
      + 'THE APP (sidebar tabs): OPERATIONS = laptop overview, CPU / GPU / RAM / temps, TOP APPS (close apps), RAM clean-up, network. '
      + 'FANS = fan mode (auto / curve / max), fan curve, power presets (eco / silent / gamer), thermal alerts, the background regulator. '
      + `MUSIC = ${Us} library (rekordbox + music folders): LIBRARY (search, smart playlists, rekordbox playlists, covers), PLAYER / DJ (two decks, waveforms, key and BPM matching), VJ (visualizer looks, palettes, presets, output window, Spout). `
      + 'DECK = media keys, Windows media, saved shortcuts and scenes. GAMING = game library, playtime, launch, game mode. FILE ROUTER = sorts Downloads into folders by rules, video conversion, undo. '
      + 'SENSES = mic and camera kill switches and what uses them. NOTES = their notes vault (you only reach everyday notes through the notes_ tools). TO-DO = tasks with categories, due dates, stars, reminders, DAILY habits. '
      + 'HARDWARE = USB devices and sockets, hardware info. SETTINGS = DISPLAY (effects, accent, lite mode, fonts), GENERAL (updates, phone remote, CLAUDE API, backups), CRATE (music options), SIDE DOCK, ABOUT. '
      + 'Also: the side dock (quick note, TO-DO), the phone remote (control from their phone over Wi-Fi), the White Rabbit easter egg (keep it a secret unless they bring it up).';
    s += `\n\nToday is ${new Date().toISOString().slice(0, 10)}.`;
    const ins = String(settings.instructions || '').trim();
    if (ins) s += `\n\n${UsC} own instructions for you:\n${clip(ins, 6000)}`;
    return s;
  }

  async function turn(key, o) {
    const st = runs.get(key);
    const model = PRICES[o.model] ? o.model : settings.model;
    const effort = EFFORTS.includes(o.effort) ? o.effort : settings.effort;
    const proj = project(o.scope);
    const c = api();
    let conv = convos.get(key);
    if (!conv) { // after a restart: rebuild from the saved text of this chat
      conv = { messages: [] };
      for (const m of Array.isArray(o.history) ? o.history.slice(-60) : []) {
        if (!m || !m.text || (m.role !== 'user' && m.role !== 'ai')) continue;
        conv.messages.push({ role: m.role === 'user' ? 'user' : 'assistant', content: [{ type: 'text', text: clip(m.text, 40000) }] });
      }
      while (conv.messages.length && conv.messages[0].role !== 'user') conv.messages.shift();
      convos.set(key, conv);
    }
    const { blocks, names } = attachBlocks(o.attachments);
    conv.messages.push({ role: 'user', content: [...blocks, { type: 'text', text: clip(o.text, 200000) }] });
    if (names.length) emit(key, { t: 'sys', text: 'Attached: ' + names.join(', ') });
    const bare = o.bare && typeof o.bare.system === 'string' && o.bare.system ? o.bare : null; // FORGE: its own prompt and NO tools at all (no web, no project files, no app tools)
    const tools = [];
    if (!bare && settings.web && PRICES[model].web) tools.push({ type: 'web_search_20260209', name: 'web_search', max_uses: 5 }, { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 5 });
    if (proj && !bare) tools.push(...TOOLS);
    const appTools = bare ? [] : cleanAppTools(o.appTools), appNames = new Set(appTools.map((t) => t.name));
    tools.push(...appTools);
    const t0 = Date.now(); let cost = 0, tokIn = 0, tokOut = 0, rounds = 0, finalText = '';
    const useFallback = model !== 'claude-haiku-5-5';
    for (;;) {
      if (st.stopped) break;
      const params = {
        model, max_tokens: 32000, system: bare ? clip(bare.system, 20000) : systemPrompt(proj, appTools), messages: conv.messages,
        thinking: { type: 'adaptive', display: 'summarized' }, output_config: { effort },
        cache_control: { type: 'ephemeral' },
        ...(tools.length ? { tools } : {}),
      };
      // Opus/Sonnet 5.5: if a safety check declines, Anthropic re-runs the turn on a fallback model inside the same call.
      const stream = useFallback && !settings.noFallback
        ? c.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
        : c.messages.stream(params);
      st.stream = stream;
      let msgId = 'm' + rounds;
      stream.on('streamEvent', (e) => {
        if (!e) return;
        if (e.type === 'message_start') msgId = (e.message && e.message.id) || msgId;
        else if (e.type === 'content_block_start') {
          const b = e.content_block || {};
          if (b.type === 'tool_use' || b.type === 'server_tool_use') emit(key, { t: 'tool', id: b.id, name: b.name, input: '' });
        } else if (e.type === 'content_block_delta') {
          const d = e.delta || {}, k = `${msgId}:${e.index}`;
          if (d.type === 'text_delta') emit(key, { t: 'text', k, delta: String(d.text || '') });
          else if (d.type === 'thinking_delta') emit(key, { t: 'think', k, delta: String(d.thinking || '') });
        }
      });
      let msg;
      try { msg = await stream.finalMessage(); }
      catch (e) {
        if (useFallback && !settings.noFallback && Number(e && e.status) === 400 && /fallback/i.test(String(e.message))) { settings.noFallback = true; saveSettings(); continue; }
        throw e;
      }
      const u = addUsage(model, msg.usage || {}); cost += u.cost; tokIn += u.tokIn; tokOut += u.tokOut;
      conv.messages.push({ role: 'assistant', content: msg.content });
      const results = [];
      for (const b of msg.content || []) {
        if (b.type === 'text') finalText += b.text;
        else if (b.type === 'tool_use' || b.type === 'server_tool_use') emit(key, { t: 'tool', id: b.id, name: b.name, input: clip(JSON.stringify(b.input ?? {}), 1500), full: true });
        else if (b.type === 'web_search_tool_result') {
          const list = Array.isArray(b.content) ? b.content.map((r) => `${r.title || ''}  ${r.url || ''}`).join('\n') : 'Search failed: ' + ((b.content && b.content.error_code) || 'unknown');
          emit(key, { t: 'toolres', id: b.tool_use_id, text: clip(list, 4000), err: !Array.isArray(b.content) });
        } else if (b.type === 'web_fetch_tool_result') {
          const ok = b.content && b.content.type !== 'web_fetch_tool_result_error';
          emit(key, { t: 'toolres', id: b.tool_use_id, text: ok ? 'Opened ' + ((b.content && b.content.url) || 'the page') : 'Could not open the page: ' + ((b.content && b.content.error_code) || 'unknown'), err: !ok });
        }
      }
      if (msg.stop_reason === 'refusal') { emit(key, { t: 'sys', text: 'Claude declined to answer this one' + (msg.stop_details && msg.stop_details.category ? ` (${msg.stop_details.category})` : '') + '.' }); break; }
      if (msg.stop_reason === 'max_tokens') { emit(key, { t: 'sys', text: 'The answer hit the length limit and was cut off. Say "continue" to get the rest.' }); break; }
      if (msg.stop_reason === 'pause_turn') { rounds++; if (rounds >= MAX_ROUNDS) break; continue; } // a long web search: let it carry on
      if (msg.stop_reason !== 'tool_use') break;
      for (const b of msg.content || []) {
        if (b.type !== 'tool_use') continue;
        let text, err = false;
        if (st.stopped) { text = 'Stopped.'; err = true; }
        else if (appNames.has(b.name)) { const r = await askPage(key, st, b); text = String(r.text).replace(SECRET, '[hidden]'); err = r.err; }
        else {
          try { if (!proj) throw new Error('No project folder is attached to this chat.'); text = runTool(proj.path, b.name, b.input); }
          catch (e) { text = String(e.message || e); err = true; }
        }
        emit(key, { t: 'toolres', id: b.id, text: clip(text, 4000), err });
        results.push({ type: 'tool_result', tool_use_id: b.id, content: text, ...(err ? { is_error: true } : {}) });
      }
      conv.messages.push({ role: 'user', content: results });
      rounds++;
      if (rounds >= MAX_ROUNDS) { emit(key, { t: 'sys', text: `Stopped after ${MAX_ROUNDS} tool steps to keep the cost down. Say "continue" to let it carry on.` }); break; }
      if (thisMonth().usd >= settings.budget) { emit(key, { t: 'sys', text: 'Your HYPERSPACE monthly budget is reached, so it stopped here.' }); break; }
    }
    return { cost, tokIn, tokOut, ms: Date.now() - t0, text: finalText, model };
  }

  // ---------- IPC (own pages only, like the rest of the CLAUDE tab) ----------
  const pub = () => ({ ...settings, noFallback: undefined, instructions: settings.instructions });
  let models = Object.keys(PRICES);
  local.claudeApiState = () => {
    const m = thisMonth();
    return { hasKey: hasKey(), canEncrypt: canEncrypt(), settings: pub(), month: { ...m, budget: settings.budget }, models: models.map((id) => ({ id, ...PRICES[id] })), efforts: EFFORTS, running: [...runs.keys()] };
  };
  local.claudeApiSetKey = (_e, key) => {
    key = String(key || '').trim().replace(/^["']|["']$/g, '');
    if (!KEY_RE.test(key)) throw new Error('That does not look like a Claude Console API key. They start with sk-ant- and are long. Copy it again with the copy button.');
    if (!canEncrypt()) throw new Error(process.platform === 'linux' ? 'KDE Wallet (the password safe) is not available, so the key cannot be stored safely. It was not saved. Open KDE Wallet Manager once, then try again.' : 'Windows encryption is not available, so the key cannot be stored safely. It was not saved.');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(keyFile, safeStorage.encryptString(key));
    client = null;
    return local.claudeApiState();
  };
  local.claudeApiRemoveKey = () => { try { fs.unlinkSync(keyFile); } catch {} client = null; return local.claudeApiState(); };
  // TEST: lists the models this key can use (a free call); also refreshes the model picker
  local.claudeApiTest = async () => {
    try {
      const ids = [];
      for await (const m of api().models.list()) { if (m && m.id) ids.push(m.id); if (ids.length > 200) break; }
      const ok = Object.keys(PRICES).filter((id) => ids.includes(id));
      if (ok.length) models = ok;
      return { ok: true, models: ok, count: ids.length };
    } catch (e) { return { ok: false, error: why(e) }; }
  };
  local.claudeApiSaveSettings = (_e, o) => {
    o = o || {};
    if (PRICES[o.model]) settings.model = o.model;
    if (EFFORTS.includes(o.effort)) settings.effort = o.effort;
    if (o.budget !== undefined) settings.budget = Math.max(1, Math.min(1000, Math.round(Number(o.budget) || DEFAULTS.budget)));
    if (o.web !== undefined) settings.web = !!o.web;
    if (o.instructions !== undefined) settings.instructions = clip(o.instructions, 6000);
    saveSettings();
    return local.claudeApiState();
  };
  const chatKey = (k) => (typeof k === 'string' && /^[\w-]{1,40}$/.test(k) ? k : null);
  const scopeKey = (s) => (s === 'general' || (typeof s === 'string' && /^[\w-]{1,40}$/.test(s)) ? s : 'general');
  local.claudeApiSend = async (_e, o) => {
    o = o || {};
    const key = chatKey(o.key); if (!key) throw new Error('bad chat');
    if (!String(o.text || '').trim()) return { ok: false };
    if (runs.has(key)) return { ok: false, error: 'Claude is still answering in this chat.' };
    if (!hasKey()) return { ok: false, noKey: true, error: 'No API key saved yet. Add it in Settings > GENERAL > CLAUDE API.' };
    if (thisMonth().usd >= settings.budget) return { ok: false, error: `This month's HYPERSPACE budget ($${settings.budget}) is used up ($${thisMonth().usd.toFixed(2)} spent). Raise it in Settings > GENERAL > CLAUDE API.` };
    const st = { stopped: false, stream: null }; runs.set(key, st);
    turn(key, o).then((r) => {
      if (st.stopped) emit(key, { t: 'exit', code: 0, stopped: true });
      else emit(key, { t: 'result', err: false, text: clip(r.text, 4000), cost: r.cost, ms: r.ms, turns: 1, tokIn: r.tokIn, tokOut: r.tokOut, month: thisMonth().usd, budget: settings.budget });
    }).catch((e) => {
      if (st.stopped) emit(key, { t: 'exit', code: 0, stopped: true });
      else { emit(key, { t: 'err', text: why(e), noKey: !!(e && e.noKey) }); const c = convos.get(key); if (c && c.messages.length && c.messages[c.messages.length - 1].role === 'user') c.messages.pop(); }
    }).finally(() => { if (runs.get(key) === st) runs.delete(key); });
    return { ok: true };
  };
  local.claudeApiStop = (_e, k) => { const st = runs.get(chatKey(k)); if (!st) return false; st.stopped = true; try { st.stream && st.stream.abort(); } catch {} try { st.cancel && st.cancel(); } catch {} return true; };
  local.claudeApiForget = (_e, k) => { convos.delete(chatKey(k)); return true; };

  local.claudeApiChats = (_e, scope) => {
    const list = readJson(chatFile, {})[scopeKey(scope)] || [];
    return list.map((c) => ({ id: c.id, title: c.title, ts: c.ts, n: (c.msgs || []).length })).sort((a, b) => b.ts - a.ts);
  };
  local.claudeApiChatGet = (_e, scope, id) => (readJson(chatFile, {})[scopeKey(scope)] || []).find((c) => c.id === id) || null;
  local.claudeApiChatSave = (_e, scope, chat) => {
    if (!chat || !chatKey(chat.id)) return false;
    const all = readJson(chatFile, {}), s = scopeKey(scope), list = Array.isArray(all[s]) ? all[s] : [];
    const rec = { id: chat.id, title: clip(chat.title, 80) || 'chat', ts: Date.now(), msgs: (Array.isArray(chat.msgs) ? chat.msgs : []).slice(-300).map((m) => ({ ...m, text: clip(m.text, 40000), res: m.res ? clip(m.res, 2000) : undefined })) };
    const i = list.findIndex((c) => c.id === rec.id); if (i >= 0) list[i] = rec; else list.push(rec);
    all[s] = list.sort((a, b) => b.ts - a.ts).slice(0, 200);
    writeJson(chatFile, all); return true;
  };
  local.claudeApiChatDelete = (_e, scope, id) => { const all = readJson(chatFile, {}), s = scopeKey(scope); all[s] = (all[s] || []).filter((c) => c.id !== id); writeJson(chatFile, all); convos.delete(id); return true; };

  // the CLAUDE CODE engine's CONSOLE CREDIT switch: the key goes only into that child's environment (src/claude.js)
  return { keyForChild: () => readKey(), hasKey: () => !!readKey(), stopAll: () => { for (const st of runs.values()) { st.stopped = true; try { st.stream && st.stream.abort(); } catch {} } runs.clear(); }, _t: { runTool, why, PRICES } };
};
module.exports.PRICES = PRICES;
