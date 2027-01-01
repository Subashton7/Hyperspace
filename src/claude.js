// CLAUDE tab engine: drives the Claude Code CLI as a child process (headless, streaming JSON) inside a project folder
// the user added. HYPERSPACE never touches logins or API keys: the CLI uses the user's own existing Claude sign-in.
// Registered into main.js's `local` table (own pages only; the phone remote's allowlist does not include any of this).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');

const MODES = { plan: 'plan', ask: 'default', edits: 'acceptEdits', full: 'bypassPermissions' };
const MODELS = new Set(['', 'opus', 'sonnet', 'haiku']);
const uid = () => Math.random().toString(36).slice(2, 10);
const clip = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n) + `… (+${s.length - n} chars)` : s; };

module.exports.attach = ({ local, dataDir, broadcast, dialog, getWin, env = process.env, getApiKey = () => '', hasApiKey = () => false }) => {
  // ASK mode (and EDITS OK, for commands): each run gets a PermissionRequest hook that asks HYPERSPACE (src/claude-perm.js)
  const perm = require('./claude-perm').createPermBridge({
    tmpDir: path.join(dataDir, 'claude-perm'),
    onAsk: (key, r) => broadcast('claude-ev', { key, t: 'perm', ...r }),
    onGone: (key, id, why) => broadcast('claude-ev', { key, t: 'permgone', id, why }),
    wait: Number(env.HS_PERM_WAIT_MS) > 0 && env.HS_CLAUDETEST ? Number(env.HS_PERM_WAIT_MS) : undefined,
  });
  try { for (const f of fs.readdirSync(path.join(dataDir, 'claude-perm'))) if (/^hs-perm-/.test(f)) fs.unlinkSync(path.join(dataDir, 'claude-perm', f)); } catch {} // left over from a crash
  const projFile = path.join(dataDir, 'claude-projects.json');
  const chatFile = path.join(dataDir, 'claude-chats.json');
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const writeJson = (f, v) => { try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); } catch {} };

  // ---------- projects ----------
  let store = readJson(projFile, null);
  if (!store || !Array.isArray(store.projects)) {
    store = { projects: [], binPath: '', selected: '' };
    const home = os.homedir();
    const dev = process.platform === 'win32' ? 'C:\\dev' : path.join(home, 'dev');
    for (const [name, p] of [['HYPERSPACE', path.join(dev, 'hyperspace')], ['CYD WEATHER', path.join(dev, 'cyd_weather')], ['ARDUINO', path.join(home, process.platform === 'win32' ? 'Documents' : '', 'Arduino')]]) {
      try { if (fs.statSync(p).isDirectory()) store.projects.push(mkProject(name, p)); } catch {}
    }
    store.selected = store.projects[0]?.id || '';
    writeJson(projFile, store);
  }
  function mkProject(name, p) { return { id: uid(), name, path: p, progress: 0, status: '', goals: [], notes: '' }; }
  const saveStore = () => writeJson(projFile, store);
  const proj = (id) => store.projects.find((p) => p.id === id);

  // ---------- finding the CLI ----------
  const newest = (dir, file) => { // dir/<version>/file, highest version first
    try {
      const vs = fs.readdirSync(dir).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
      for (const v of vs) { const f = path.join(dir, v, file); if (fs.existsSync(f)) return f; }
    } catch {}
    return null;
  };
  // Only files named like the Claude Code program are ever run from a typed-in path. (2026-11 bug: the saved path was the
  // Claude DESKTOP APP installer, "Claude Setup.exe", so every message started that installer instead of Claude Code.)
  const looksLikeCli = (f) => /^claude(-code)?(\.exe|\.cmd)?$/i.test(path.basename(String(f || '')));
  let badSetting = ''; // a saved path that was not Claude Code; shown once in the tab, then forgotten
  async function findBin() {
    const tried = [];
    const ok = (f) => { try { return f && fs.statSync(f).isFile() ? f : null; } catch { return null; } };
    if (env.HS_CLAUDE_BIN && ok(env.HS_CLAUDE_BIN)) return { path: env.HS_CLAUDE_BIN, how: 'HS_CLAUDE_BIN' };
    if (store.binPath && !looksLikeCli(store.binPath)) { badSetting = store.binPath; store.binPath = ''; saveStore(); }
    if (store.binPath && ok(store.binPath)) return { path: store.binPath, how: 'your setting' };
    if (process.platform !== 'win32') {
      // Linux: Anthropic's installer puts claude in ~/.local/bin; npm puts it on the PATH
      const h = os.homedir();
      const which = await new Promise((res) => execFile('which', ['-a', 'claude'], { timeout: 4000 }, (e, out) => res(e ? [] : String(out).split('\n').map((s) => s.trim()).filter(Boolean))));
      for (const c of [...which, path.join(h, '.local', 'bin', 'claude'), path.join(h, '.claude', 'local', 'claude'), '/usr/local/bin/claude', '/usr/bin/claude']) { tried.push(c); if (ok(c)) return { path: c, how: 'found automatically' }; }
      return null;
    }
    const where = await new Promise((res) => execFile('where', ['claude'], { timeout: 4000, windowsHide: true }, (e, out) => res(e ? [] : String(out).split(/\r?\n/).map((s) => s.trim()).filter(Boolean))));
    const ad = env.APPDATA || '', la = env.LOCALAPPDATA || '', up = env.USERPROFILE || os.homedir();
    const cands = [
      // `where` also lists the extensionless bash script npm puts next to claude.cmd; Windows cannot start that one
      // (it was picked first and every message failed). Only real launchers count: .exe first, then .cmd.
      ...where.filter((f) => process.platform !== 'win32' || /\.(exe|cmd|bat)$/i.test(f)).sort((a, b) => /\.exe$/i.test(b) - /\.exe$/i.test(a)),
      newest(path.join(ad, 'Claude', 'claude-code'), 'claude.exe'),
      path.join(up, '.claude', 'local', 'claude.exe'), path.join(up, '.claude', 'local', 'claude'),
      path.join(up, '.local', 'bin', 'claude.exe'),
      path.join(ad, 'npm', 'claude.cmd'),
    ];
    try { for (const d of fs.readdirSync(la)) if (/^claude/i.test(d)) { const f = ok(path.join(la, d, 'claude.exe')) || newest(path.join(la, d, 'claude-code'), 'claude.exe'); if (f) cands.push(f); } } catch {}
    // the copy the Claude desktop app keeps: %LOCALAPPDATA%\Claude-Data\claude_<id>\claude-code\<version>\<hash>\claude.exe
    try {
      const cd = path.join(la, 'Claude-Data');
      for (const d of fs.readdirSync(cd)) {
        const base = path.join(cd, d, 'claude-code');
        let vs = []; try { vs = fs.readdirSync(base).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })); } catch { continue; }
        for (const v of vs) { let hs = []; try { hs = fs.readdirSync(path.join(base, v)); } catch {} const f = hs.map((x) => path.join(base, v, x, 'claude.exe')).find((x) => ok(x)); if (f) { cands.push(f); break; } }
      }
    } catch {}
    for (const c of cands) { tried.push(c); if (ok(c)) return { path: c, how: 'found automatically' }; }
    return null;
  }
  // run the CLI once for a quick answer (version, sign-in status); hidden window, short timeout
  function runOnce(bin, args, ms = 20000) {
    return new Promise((res) => {
      let spec; try { spec = launchSpec(bin, args); } catch (e) { res({ code: -1, out: '', err: e.message }); return; }
      execFile(spec.cmd, spec.args, { timeout: ms, windowsHide: true, env: childEnv(spec.env), maxBuffer: 1 << 20 }, (e, out, err) => res({ code: e ? (typeof e.code === 'number' ? e.code : -1) : 0, out: String(out || ''), err: String(err || (e && !out ? e.message : '')) }));
    });
  }
  // Signed in? `claude auth status` prints JSON ({ loggedIn, authMethod }). Unknown (older CLI, test fake) never blocks.
  let authCache = { t: 0, bin: '', v: null };
  async function authStatus(bin, force) {
    if (!force && authCache.bin === bin && Date.now() - authCache.t < 60000) return authCache.v;
    const r = await runOnce(bin, ['auth', 'status']);
    let v = { loggedIn: null };
    try { const j = JSON.parse(r.out.slice(r.out.indexOf('{'))); if (typeof j.loggedIn === 'boolean') v = { loggedIn: j.loggedIn, method: String(j.authMethod || '') }; } catch {}
    authCache = { t: Date.now(), bin, v };
    return v;
  }
  // the child gets the user's normal environment, minus the marker that makes Claude Code think it is nested in another session
  // billing: 'sub' (default) = the Claude sign-in only, so any ANTHROPIC_API_KEY in the environment is removed;
  // 'console' = the key saved in Settings > CLAUDE API (safeStorage), put into THIS child's environment only.
  function childEnv(extra, billing) {
    const e = { ...env, ...extra }; delete e.CLAUDECODE; delete e.CLAUDE_CODE_ENTRYPOINT; delete e.ANTHROPIC_API_KEY; // (never taken for a thread of the Claude app: its permission hook would wait too)
    if (billing === 'console') {
      const k = env.HS_CLAUDETEST && env.HS_FAKE_API_KEY ? env.HS_FAKE_API_KEY : getApiKey(); // dev test: a fake, never the real key
      if (!k) throw new Error('CONSOLE CREDIT needs your Claude Console key: Settings > GENERAL > CLAUDE API.');
      e.ANTHROPIC_API_KEY = k;
    }
    return e;
  }
  // .exe runs as is; an npm .cmd shim is resolved to the package's real file (a shell string is never built); .js (test fakes) run via Electron-as-node
  function launchSpec(bin, args) {
    if (process.platform === 'win32' && !path.extname(bin) && fs.existsSync(bin + '.cmd')) bin += '.cmd'; // npm's bash script -> its .cmd twin
    const ext = path.extname(bin).toLowerCase();
    if (ext === '.js' || ext === '.mjs') return { cmd: process.execPath, args: [bin, ...args], env: { ELECTRON_RUN_AS_NODE: '1' } };
    if (ext === '.cmd' || ext === '.bat') {
      const pkg = path.join(path.dirname(bin), 'node_modules', '@anthropic-ai', 'claude-code');
      const exe = path.join(pkg, 'bin', 'claude.exe');
      if (fs.existsSync(exe)) return { cmd: exe, args, env: {} };
      const js = path.join(pkg, 'cli.js');
      if (fs.existsSync(js)) return { cmd: process.execPath, args: [js, ...args], env: { ELECTRON_RUN_AS_NODE: '1' } };
      throw new Error('Found a .cmd launcher but not the program behind it. Point the path box at claude.exe instead.');
    }
    return { cmd: bin, args, env: {} };
  }

  // ---------- running chats ----------
  const runs = new Map(); // chatKey -> { child, buf, state }
  const emit = (key, ev) => broadcast('claude-ev', { key, ...ev });

  function blockText(c) { // tool_result content -> plain text
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.map((b) => (b && typeof b.text === 'string' ? b.text : b && b.type === 'image' ? '[image]' : '')).join('\n');
    return '';
  }
  // one JSON line from the CLI -> zero or more simplified events for the UI
  function handleLine(key, st, line) {
    let o; try { o = JSON.parse(line); } catch { return; }
    if (!o || typeof o !== 'object') return;
    if (o.type === 'system' && o.subtype === 'init') {
      st.session = o.session_id || st.session; st.gotInit = true;
      emit(key, { t: 'init', session: o.session_id, model: o.model, cwd: o.cwd, permissionMode: o.permissionMode, tools: Array.isArray(o.tools) ? o.tools.length : 0 });
    } else if (o.type === 'stream_event' && o.event) {
      const e = o.event;
      if (e.type === 'message_start') st.msg = e.message?.id || uid();
      else if (e.type === 'content_block_start') {
        const b = e.content_block || {};
        st.blocks[e.index] = b.type;
        if (b.type === 'tool_use') emit(key, { t: 'tool', id: b.id, name: b.name, input: b.input && Object.keys(b.input).length ? clip(JSON.stringify(b.input), 1500) : '' });
      } else if (e.type === 'content_block_delta') {
        const d = e.delta || {}, k = `${st.msg}:${e.index}`;
        if (d.type === 'text_delta') { st.streamed.add(st.msg); emit(key, { t: 'text', k, delta: String(d.text || '') }); }
        else if (d.type === 'thinking_delta') { st.streamed.add(st.msg); emit(key, { t: 'think', k, delta: String(d.thinking || '') }); }
      }
    } else if (o.type === 'assistant' && o.message && o.message.model === '<synthetic>') {
      // not a real reply: Claude Code's own notice (e.g. "Not logged in · Please run /login", usage limit reached)
      const t = (Array.isArray(o.message.content) ? o.message.content : []).map((b) => (b && b.type === 'text' ? String(b.text || '') : '')).join(' ').trim();
      if (t) { st.synth = true; emit(key, { t: 'err', soft: true, auth: /not logged in|\/login|log in again|authenticat/i.test(t), text: /not logged in|\/login/i.test(t) ? 'Claude Code is not signed in on this PC yet. Press SIGN IN above (a small sign-in window opens), then send your message again.' : 'Claude Code says: ' + clip(t, 600) }); }
    } else if (o.type === 'assistant' && o.message) {
      const m = o.message, id = m.id || st.msg;
      (Array.isArray(m.content) ? m.content : []).forEach((b, i) => {
        const k = `${id}:${i}`;
        if (b.type === 'tool_use') emit(key, { t: 'tool', id: b.id, name: b.name, input: clip(JSON.stringify(b.input ?? {}), 1500), full: true });
        else if (!st.streamed.has(id) && b.type === 'text') emit(key, { t: 'text', k, delta: String(b.text || ''), full: true });
        else if (!st.streamed.has(id) && b.type === 'thinking') emit(key, { t: 'think', k, delta: String(b.thinking || ''), full: true });
      });
    } else if (o.type === 'user' && o.message && Array.isArray(o.message.content)) {
      for (const b of o.message.content) if (b && b.type === 'tool_result') emit(key, { t: 'toolres', id: b.tool_use_id, text: clip(blockText(b.content), 4000), err: !!b.is_error });
    } else if (o.type === 'result') {
      const u = o.usage || {};
      const synth = st.synth; st.synth = false; st.gotResult = true;
      emit(key, {
        t: 'result', session: o.session_id, err: !synth && (!!o.is_error || (o.subtype && o.subtype !== 'success')), text: synth ? '' : clip(o.result || '', 4000), sub: o.subtype || '',
        cost: Number(o.total_cost_usd ?? o.cost_usd) || 0, ms: Number(o.duration_ms) || 0, turns: Number(o.num_turns) || 0,
        tokIn: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), tokOut: u.output_tokens || 0,
      });
      st.session = o.session_id || st.session;
      st.streamed.clear();
    }
  }

  function killTree(child) {
    if (!child || child.exitCode !== null || child.killed && !child.pid) return;
    try {
      if (process.platform === 'win32' && child.pid) execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
      else if (child.pid) { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
      else child.kill('SIGKILL');
    } catch {}
  }

  let fullOk = false; // the user confirmed FULL CONTROL in this app run (never saved)
  function start(key, o) {
    const p = proj(o.project);
    if (!p) throw new Error('Pick a project first.');
    if (!fs.existsSync(p.path)) throw new Error('That project folder is gone: ' + p.path);
    const mode = MODES[o.mode] ? o.mode : 'plan';
    if (mode === 'full' && !fullOk) throw new Error('FULL CONTROL has not been confirmed.');
    const model = MODELS.has(o.model || '') ? o.model || '' : '';
    const billing = o.billing === 'console' ? 'console' : 'sub';
    return findBin().then(async (bin) => {
      if (!bin) throw new Error('NOT_FOUND');
      const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-mode', MODES[mode]];
      if (o.session && /^[\w-]{8,64}$/.test(o.session)) args.push('--resume', o.session);
      if (model) args.push('--model', model);
      for (const d of Array.isArray(o.addDirs) ? o.addDirs.slice(0, 5) : []) if (typeof d === 'string' && fs.existsSync(d) && store.projects.some((q) => q.path.toLowerCase() === d.toLowerCase())) args.push('--add-dir', d);
      // ASK and EDITS OK: anything Claude Code would normally ask about comes to HYPERSPACE as an ALLOW card
      const pr = mode === 'ask' || mode === 'edits' ? await perm.open(key) : null;
      if (pr) args.push('--settings', pr.file);
      const spec = launchSpec(bin.path, args);
      let cenv; try { cenv = childEnv(spec.env, billing); } catch (e) { if (pr) perm.close(pr.runId); throw e; }
      // (Linux: its own process group, so STOP also ends anything Claude started, like taskkill /T on Windows)
      const child = spawn(spec.cmd, spec.args, { cwd: p.path, shell: false, windowsHide: true, env: cenv, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
      const st = { child, buf: '', err: '', msg: '', blocks: [], streamed: new Set(), session: o.session || '', stopped: false, mode, model, billing, project: p.id, gotInit: false, gotResult: false, permRun: pr && pr.runId };
      child.on('close', () => { if (st.permRun) perm.close(st.permRun, 'ended'); });
      runs.set(key, st);
      // a program that never says hello (wrong file, stuck sign-in) would leave the tab "working" forever
      const watchdog = setTimeout(() => { if (!st.gotInit && runs.get(key) === st) { emit(key, { t: 'err', text: 'Claude Code did not answer within 60 seconds, so it was stopped. Press CHECK in this tab to test the setup.' }); st.stopped = true; killTree(child); } }, 60000);
      child.on('close', () => clearTimeout(watchdog));
      child.stdout.on('data', (d) => {
        st.buf += d.toString('utf8');
        let i; while ((i = st.buf.indexOf('\n')) >= 0) { const line = st.buf.slice(0, i).trim(); st.buf = st.buf.slice(i + 1); if (line) handleLine(key, st, line); }
      });
      child.stderr.on('data', (d) => { st.err = (st.err + d.toString('utf8')).slice(-3000); });
      child.stdin.on('error', () => {});
      child.on('error', (e) => { st.spawnErr = true; emit(key, { t: 'err', text: 'Could not start Claude Code (' + bin.path + '): ' + e.message }); });
      child.on('close', (code) => {
        if (st.buf.trim()) handleLine(key, st, st.buf.trim());
        if (runs.get(key) === st) runs.delete(key);
        const why = st.err.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trim();
        if (!st.stopped && !st.gotInit && !st.spawnErr) emit(key, { t: 'err', text: `Claude Code closed without answering (exit ${code ?? '?'}). ${why ? clip(why, 800) : 'Check the program path in this tab, or run  claude  once in a terminal to see what it says.'}`.trim() });
        else if (!st.stopped && code) emit(key, { t: 'err', text: `Claude Code stopped (exit ${code}). ${why ? clip(why, 800) : ''}`.trim() });
        emit(key, { t: 'exit', code: code ?? 0, stopped: st.stopped, session: st.session });
      });
      return { bin: bin.path, how: bin.how };
    });
  }
  const chatKey = (k) => (typeof k === 'string' && /^[\w-]{1,40}$/.test(k) ? k : null);

  // ---------- IPC (via the `api` bridge; own pages only) ----------
  // check=true also asks the CLI whether it is signed in (about a second); the page does that when the tab opens and on CHECK
  local.claudeState = async (_e, check) => {
    const bin = await findBin();
    if (bin && !store.selected && store.projects[0]) store.selected = store.projects[0].id;
    if (store.selected && !proj(store.selected)) store.selected = store.projects[0]?.id || '';
    const auth = bin && check ? await authStatus(bin.path, true) : bin ? authCache.bin === bin.path ? authCache.v : null : null;
    const r = { hasApiKey: hasApiKey(), projects: store.projects, selected: store.selected, bin: bin ? bin.path : '', binHow: bin ? bin.how : '', binPath: store.binPath, install: 'npm i -g @anthropic-ai/claude-code', active: [...runs.keys()], loggedIn: auth ? auth.loggedIn : null, badSetting };
    badSetting = '';
    return r;
  };
  local.claudeSetBin = async (_e, p) => {
    p = String(p || '').trim().replace(/^"|"$/g, '');
    if (p && !(fs.existsSync(p) && fs.statSync(p).isFile())) throw new Error('No file at that path.');
    if (p && !looksLikeCli(p)) throw new Error('That file is not Claude Code (the program is called claude.exe). The Claude desktop app or its installer will not work here. Leave the box empty and press SAVE PATH to find Claude Code automatically.');
    if (p) { const r = await runOnce(p, ['--version']); if (!/claude code|^\s*\d+\.\d+\.\d+/i.test(r.out)) throw new Error('That program did not answer like Claude Code does. ' + clip((r.err || r.out).trim(), 200)); }
    store.binPath = p; saveStore();
    return local.claudeState(null, true);
  };
  // SIGN IN: opens Claude Code's own sign-in in a small console window of its own (the browser opens for the Claude login).
  // Only ever runs when the user presses the button. HYPERSPACE never sees the login.
  local.claudeLogin = async () => {
    const bin = await findBin();
    if (!bin) return { ok: false, error: 'Claude Code is not installed yet.' };
    let spec; try { spec = launchSpec(bin.path, ['auth', 'login']); } catch (e) { return { ok: false, error: e.message }; }
    try {
      if (process.platform === 'linux') {
        // sign-in needs a terminal window to type in: Konsole on Kubuntu, else whatever terminal is set as default
        const term = ['/usr/bin/konsole', '/usr/bin/x-terminal-emulator', '/usr/bin/gnome-terminal', '/usr/bin/xterm'].find((t) => fs.existsSync(t));
        if (!term) return { ok: false, error: 'No terminal found. Open Konsole and type: claude auth login' };
        const c = spawn(term, [/gnome-terminal/.test(term) ? '--' : '-e', spec.cmd, ...spec.args], { detached: true, stdio: 'ignore', env: childEnv(spec.env) });
        c.on('error', () => {}); c.unref();
        authCache.t = 0;
        return { ok: true };
      }
      const c = spawn(spec.cmd, spec.args, { detached: true, windowsHide: false, stdio: 'ignore', env: childEnv(spec.env) });
      c.on('error', () => {}); c.unref();
    } catch (e) { return { ok: false, error: e.message }; }
    authCache.t = 0;
    return { ok: true };
  };
  // used by hsClaude.ask (private add-ons): make sure a folder is one of the projects, without a picker
  local.claudeEnsureProject = (_e, name, dir) => {
    dir = String(dir || '');
    let isDir = false; try { isDir = path.isAbsolute(dir) && fs.statSync(dir).isDirectory(); } catch {}
    if (!isDir) throw new Error('That folder does not exist: ' + dir);
    let p = store.projects.find((q) => samePath(q.path, dir));
    if (!p) { p = mkProject(clip(String(name || path.basename(dir)).toUpperCase(), 40), dir); store.projects.push(p); }
    store.selected = p.id; saveStore();
    return { projects: store.projects, selected: p.id };
  };
  local.claudeAddProject = async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Add a project folder for Claude', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const dir = r.filePaths[0];
    let p = store.projects.find((q) => q.path.toLowerCase() === dir.toLowerCase());
    if (!p) { p = mkProject(path.basename(dir).toUpperCase().slice(0, 40) || dir, dir); store.projects.push(p); }
    store.selected = p.id; saveStore();
    return { projects: store.projects, selected: p.id };
  };
  // the page may edit names, progress, goals, notes and remove projects: never change a folder path
  local.claudeSaveProjects = (_e, list, selected) => {
    if (!Array.isArray(list)) return false;
    const next = [];
    for (const x of list.slice(0, 40)) {
      const p = x && proj(String(x.id)); if (!p) continue;
      next.push({
        ...p, name: clip(x.name, 40) || p.name, progress: Math.max(0, Math.min(100, Math.round(Number(x.progress) || 0))), status: clip(x.status, 200), notes: clip(x.notes, 8000),
        goals: (Array.isArray(x.goals) ? x.goals : []).slice(0, 60).map((g) => ({ t: clip(g && g.t, 200), done: !!(g && g.done) })),
      });
    }
    store.projects = next;
    if (typeof selected === 'string') store.selected = selected;
    saveStore(); return true;
  };
  local.claudeConfirmFull = async () => {
    const r = await dialog.showMessageBox(getWin(), {
      type: 'warning', buttons: ['Cancel', 'I understand, allow FULL CONTROL'], defaultId: 0, cancelId: 0, title: 'FULL CONTROL',
      message: 'FULL CONTROL lets Claude run any command and edit any file on this PC without asking you first.',
      detail: 'It can install or delete things, change settings and use your files. Only use it in a project you trust. It is never the default and is forgotten when HYPERSPACE closes.',
    });
    fullOk = r.response === 1; return fullOk;
  };
  // send one user message; starts the process when this chat has none (or when mode/model/project changed)
  local.claudeSend = async (_e, o) => {
    o = o || {};
    const key = chatKey(o.key); if (!key) throw new Error('bad chat');
    const text = clip(o.text, 2000000); if (!text.trim()) return { ok: false };
    let st = runs.get(key);
    if (st && (st.mode !== o.mode || st.model !== (MODELS.has(o.model || '') ? o.model || '' : '') || st.project !== o.project || st.billing !== (o.billing === 'console' ? 'console' : 'sub'))) {
      if (st.permRun) perm.close(st.permRun);
      st.stopped = true; killTree(st.child); runs.delete(key); o = { ...o, session: st.session || o.session }; st = null;
    }
    let info = {};
    if (!st) {
      try { info = await start(key, o); }
      catch (e) { return { ok: false, notFound: e.message === 'NOT_FOUND', error: e.message === 'NOT_FOUND' ? '' : e.message }; }
      st = runs.get(key);
      if (!st) return { ok: false, error: 'Claude Code did not start.' };
    }
    const msg = { type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } };
    try { st.child.stdin.write(JSON.stringify(msg) + '\n'); } catch (e) { return { ok: false, error: e.message }; }
    return { ok: true, ...info };
  };
  local.claudeStop = (_e, k) => { const key = chatKey(k), st = key && runs.get(key); if (st) { st.stopped = true; if (st.permRun) perm.close(st.permRun); killTree(st.child); runs.delete(key); } return !!st; };
  // a click on an ALLOW card in the CLAUDE tab. choice: allow | chat (allow this tool for the rest of this chat) | deny
  local.claudePermAnswer = (_e, k, id, choice) => { const key = chatKey(k); if (!key) return { ok: false }; return perm.decide(key, String(id || ''), ['allow', 'chat', 'deny'].includes(choice) ? choice : 'deny'); };
  local.claudePermForget = (_e, k) => { const key = chatKey(k); if (key) perm.forgetChat(key); return true; };

  // ---------- chat history (per project) ----------
  local.claudeChats = (_e, projectId) => {
    const all = readJson(chatFile, {}); const list = Array.isArray(all[projectId]) ? all[projectId] : [];
    return list.map((c) => ({ id: c.id, title: c.title, ts: c.ts, session: c.session, n: (c.msgs || []).length })).sort((a, b) => b.ts - a.ts);
  };
  local.claudeChatGet = (_e, projectId, id) => (readJson(chatFile, {})[projectId] || []).find((c) => c.id === id) || null;
  local.claudeChatSave = (_e, projectId, chat) => {
    if (!proj(projectId) || !chat || !chatKey(chat.id)) return false;
    const all = readJson(chatFile, {}); const list = Array.isArray(all[projectId]) ? all[projectId] : [];
    const rec = { id: chat.id, title: clip(chat.title, 80) || 'chat', ts: Date.now(), session: /^[\w-]{0,64}$/.test(chat.session || '') ? chat.session || '' : '', msgs: (Array.isArray(chat.msgs) ? chat.msgs : []).slice(-300).map((m) => ({ ...m, text: clip(m.text, 20000), res: m.res ? clip(m.res, 2000) : undefined })) };
    const i = list.findIndex((c) => c.id === rec.id); if (i >= 0) list[i] = rec; else list.push(rec);
    all[projectId] = list.sort((a, b) => b.ts - a.ts).slice(0, 40);
    writeJson(chatFile, all); return true;
  };
  local.claudeChatDelete = (_e, projectId, id) => {
    const all = readJson(chatFile, {}); all[projectId] = (all[projectId] || []).filter((c) => c.id !== id); writeJson(chatFile, all); return true;
  };

  // ---------- MIRROR: read-only view of the Claude Code transcripts already on disk ----------
  // Files are only ever found by listing <claude home>/projects/<folder>/<id>.jsonl; the page passes a session id, never a path.
  const claudeHome = env.HS_CLAUDE_HOME || path.join(env.USERPROFILE || os.homedir(), '.claude');
  const projRoot = path.join(claudeHome, 'projects');
  const TAIL = 200 * 1024;
  let dirCache = { t: 0, files: [] };
  function listFiles() { // [{ id, file, folder, mtime, size }] newest first
    if (Date.now() - dirCache.t < 1500) return dirCache.files;
    const out = [];
    try {
      for (const d of fs.readdirSync(projRoot, { withFileTypes: true })) {
        if (!d.isDirectory()) continue;
        let names = []; try { names = fs.readdirSync(path.join(projRoot, d.name)); } catch { continue; }
        for (const n of names) {
          if (!/^[\w-]{8,64}\.jsonl$/.test(n)) continue;
          const file = path.join(projRoot, d.name, n);
          try { const st = fs.statSync(file); if (st.isFile()) out.push({ id: n.slice(0, -6), file, folder: d.name, mtime: st.mtimeMs, size: st.size }); } catch {}
        }
      }
    } catch {}
    out.sort((a, b) => b.mtime - a.mtime);
    dirCache = { t: Date.now(), files: out };
    return out;
  }
  const findSession = (id) => (typeof id === 'string' && /^[\w-]{8,64}$/.test(id) ? listFiles().find((f) => f.id === id) || null : null);
  function readRange(file, from, len) {
    const fd = fs.openSync(file, 'r');
    try { const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, from); return b.toString('utf8', 0, n); } finally { fs.closeSync(fd); }
  }
  const SECRET = /((?:api[_-]?key|secret|token|passw(?:or)?d|authorization|bearer|private[_-]?key|client[_-]?secret)\w*["']?\s*[=:]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s"',;]+)|\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})/gi;
  const scrub = (s) => String(s).replace(SECRET, (m, p1) => (p1 ? p1 + '[hidden]' : '[hidden]'));
  const userText = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n') : '');
  const isMetaText = (t) => /^\s*<(command-|local-command|system-reminder|user-prompt-submit-hook)/.test(t) || /^Caveat:/.test(t);
  // one JSONL line -> display items [{ role: user|ai|tool|res, text, ts, name?, mid? }]
  function lineItems(line) {
    let o; try { o = JSON.parse(line); } catch { return []; }
    if (!o || (o.type !== 'user' && o.type !== 'assistant') || !o.message || o.isMeta) return [];
    const ts = Date.parse(o.timestamp) || 0, c = o.message.content, out = [];
    if (o.type === 'user') {
      const t = userText(c);
      if (t.trim() && !isMetaText(t)) out.push({ role: 'user', text: clip(scrub(t), 6000), ts });
      if (Array.isArray(c)) for (const b of c) if (b && b.type === 'tool_result') out.push({ role: 'res', text: clip(scrub(blockText(b.content)), 400), ts, err: !!b.is_error });
    } else {
      for (const b of Array.isArray(c) ? c : typeof c === 'string' ? [{ type: 'text', text: c }] : []) {
        if (!b) continue;
        if (b.type === 'text' && String(b.text || '').trim()) out.push({ role: 'ai', text: clip(scrub(b.text), 6000), ts, mid: o.message.id || '' });
        else if (b.type === 'tool_use') out.push({ role: 'tool', name: String(b.name || '').slice(0, 40), text: clip(scrub(JSON.stringify(b.input ?? {})), 300), ts });
      }
    }
    return out;
  }
  const tailCache = new Map(); // file -> { key, items }
  function tailItems(f) {
    const key = f.mtime + ':' + f.size, c = tailCache.get(f.file);
    if (c && c.key === key) return c.items;
    let text = '';
    try {
      const from = Math.max(0, f.size - TAIL);
      text = readRange(f.file, from, Math.min(f.size, TAIL));
      if (from > 0) text = text.slice(text.indexOf('\n') + 1); // the first line is cut in half
    } catch {}
    const items = [];
    for (const ln of text.split('\n')) if (ln.length > 1 && ln.length < 400000) items.push(...lineItems(ln));
    if (tailCache.size > 60) tailCache.clear();
    tailCache.set(f.file, { key, items });
    return items;
  }
  const headCache = new Map(); // file -> { title, cwd }
  function headInfo(f) {
    if (headCache.has(f.file)) return headCache.get(f.file);
    let title = '', cwd = '';
    try {
      const text = readRange(f.file, 0, Math.min(f.size, 96 * 1024));
      for (const ln of text.split('\n')) {
        if (title && cwd) break;
        let o; try { o = JSON.parse(ln); } catch { continue; }
        if (!o) continue;
        if (!cwd && typeof o.cwd === 'string') cwd = o.cwd;
        if (!title && o.type === 'user' && !o.isMeta && o.message) { const t = userText(o.message.content); if (t.trim() && !isMetaText(t)) title = t.replace(/\s+/g, ' ').trim().slice(0, 90); }
      }
    } catch {}
    const r = { title: scrub(title), cwd };
    if (cwd) { if (headCache.size > 300) headCache.clear(); headCache.set(f.file, r); }
    return r;
  }
  const ours = () => new Set([...runs.values()].map((r) => r.session).filter(Boolean));
  // sessions list + how many assistant replies arrived after `since` (ms) in sessions that are not HYPERSPACE's own running chats
  local.claudeMirrorList = (_e, since) => {
    since = Number(since) || 0;
    const files = listFiles().slice(0, 40), mine = ours(), now = Date.now();
    let fresh = 0, latest = null;
    const sessions = files.map((f, i) => {
      const h = headInfo(f), r = { id: f.id, folder: f.folder, project: path.basename(h.cwd || '') || f.folder.replace(/^.*-/, ''), cwd: h.cwd, title: h.title || '(no title yet)', mtime: f.mtime, running: now - f.mtime < 20000, ours: mine.has(f.id) };
      if (i < 10) {
        const asst = tailItems(f).filter((x) => x.role === 'ai'), last = asst[asst.length - 1];
        if (last) { r.last = clip(last.text, 220); r.lastTs = last.ts; if (!latest || last.ts > latest.ts) latest = { id: f.id, project: r.project, text: r.last, ts: last.ts }; }
        if (!r.ours) { const ids = new Set(); for (const a of asst) if (a.ts > since) ids.add(a.mid || a.ts); fresh += ids.size; r.fresh = ids.size; }
      }
      return r;
    });
    return { sessions, fresh, latest, watching: !!watcher };
  };
  local.claudeMirrorRead = (_e, id) => {
    const f = findSession(id); if (!f) return null;
    const h = headInfo(f);
    return { id: f.id, cwd: h.cwd, title: h.title, mtime: f.mtime, running: Date.now() - f.mtime < 20000, truncated: f.size > TAIL, items: tailItems(f).slice(-80) };
  };
  // ARCHIVED: the Claude desktop app keeps its archive marks in private app storage, so Claude writes a copy
  // to <claude home>/hyperspace-archived.json ({ updated, chats: [{ id, title, cwd, group, created, last }] }) when asked.
  const archFile = path.join(claudeHome, 'hyperspace-archived.json');
  const appId = (id) => typeof id === 'string' && /^local_[\w-]{8,64}$/.test(id);
  local.claudeArchiveList = () => {
    const d = readJson(archFile, null);
    if (!d || !Array.isArray(d.chats)) return { ok: false, chats: [], updated: 0 };
    const chats = d.chats.filter((c) => c && appId(c.id)).map((c) => ({
      id: c.id, title: scrub(String(c.title || '(no title)')).slice(0, 140), project: path.basename(String(c.cwd || '')) || '',
      group: String(c.group || '').slice(0, 40), created: Date.parse(c.created) || Date.parse(c.last) || 0, last: Date.parse(c.last) || 0,
    })).sort((a, b) => b.created - a.created);
    return { ok: true, chats, updated: Date.parse(d.updated) || 0 };
  };
  // opens that chat in the Claude desktop app (its own claude:// link); only ids from the list above are accepted
  local.claudeArchiveOpen = async (_e, id) => {
    if (!appId(id)) return false;
    try { await require('electron').shell.openExternal('claude://claude.ai/epitaxy/' + id); return true; } catch { return false; }
  };
  // CONTINUE HERE: which of the user's added projects owns this session's folder? (adding a new one asks via a native dialog)
  const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  local.claudeMirrorAttach = async (_e, id) => {
    const f = findSession(id); if (!f) return { ok: false, error: 'That session is no longer on disk.' };
    const h = headInfo(f);
    if (!h.cwd) return { ok: false, error: 'This transcript does not say which folder it ran in.' };
    let isDir = false; try { isDir = fs.statSync(h.cwd).isDirectory(); } catch {}
    if (!isDir) return { ok: false, error: "That session's folder no longer exists: " + h.cwd };
    let p = store.projects.find((q) => samePath(q.path, h.cwd));
    if (!p) {
      const r = await dialog.showMessageBox(getWin(), { type: 'question', buttons: ['Cancel', 'Add this folder'], defaultId: 0, cancelId: 0, title: 'Add project folder', message: 'Add this folder to your CLAUDE projects so you can continue the session here?', detail: h.cwd });
      if (r.response !== 1) return { ok: false, cancelled: true };
      p = mkProject(path.basename(h.cwd).toUpperCase().slice(0, 40) || h.cwd, h.cwd); store.projects.push(p);
    }
    store.selected = p.id; saveStore();
    return { ok: true, projects: store.projects, selected: p.id, session: f.id, title: h.title, items: tailItems(f).slice(-40) };
  };
  local.claudePickFiles = async () => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Attach files or folders to your message', properties: ['openFile', 'openDirectory', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths.slice(0, 20);
  };
  // fs.watch on the transcripts folder (recursive works on Windows/macOS); the page also polls as a fallback
  let watcher = null, wTimer = null;
  local.claudeMirrorWatch = (_e, on) => {
    if (on && !watcher) {
      try {
        watcher = fs.watch(projRoot, { recursive: true }, () => { if (wTimer) return; wTimer = setTimeout(() => { wTimer = null; dirCache.t = 0; broadcast('claude-mirror', {}); }, 600); });
        watcher.on('error', () => { try { watcher.close(); } catch {} watcher = null; });
      } catch { watcher = null; }
    } else if (!on && watcher) { try { watcher.close(); } catch {} watcher = null; }
    return !!watcher;
  };

  return { projects: () => store.projects.map((p) => ({ id: p.id, name: p.name, path: p.path })), stopAll: () => { perm.stopAll(); if (watcher) { try { watcher.close(); } catch {} watcher = null; } for (const st of runs.values()) { st.stopped = true; killTree(st.child); } runs.clear(); }, _t: { lineItems, scrub } };
};
