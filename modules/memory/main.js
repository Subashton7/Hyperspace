// MEMORY module, background side. Looks once a minute at what the laptop has promised its programs, which Claude thread
// each part belongs to and what has been quiet for hours; keeps two weeks of readings; clears ONLY what the page asks for
// after a click, and checks every item again right before touching it. Nothing here goes online.
//
// PUT TO SLEEP = ending an idle thread's Claude Code program. Tested 2026-12-25 on a throwaway thread: it stays in the
// Claude app's list without an error, and the next message starts it again with its whole conversation.
// Never offered: a thread that is working, has a question open, runs a job, is open in a terminal, or has a timer set.
//
// Reads: HyperCore's 'procs.tree' (one Windows call, no program is opened), Electron's memory totals, and
// ~/.claude/sessions/<pid>.json. The .key files beside those are never opened.
// Dev (unpackaged only): HS_MEMORY_FAKE=<file.js> exports { tree(), mem(), sessions(), now(), transcript(sid) }: a made-up laptop. With it
// nothing is ever ended (the calls are only written down in memoryTestLog).
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const readline = require('readline');
const L = require('./logic');

const LOOK_MS = 60e3, KEEP_EVERY = 5 * 60e3, KEEP_DAYS = 14;
const DEEP_RE = /^claude:\/\/code\/continue\?session=local_[A-Za-z0-9-]{1,64}$/;
const DEFAULT = { quietH: 2, popup: true, shield: [], base: null, owners: [] };

exports.register = (ctx) => {
  const dir = path.join(ctx.dataDir, 'memory'), stateFile = path.join(dir, 'state.json'), histFile = path.join(dir, 'history.jsonl');
  const fake = !ctx.app.isPackaged && process.env.HS_MEMORY_FAKE ? require(path.resolve(process.env.HS_MEMORY_FAKE)) : null;
  const quietRun = !!ctx.snapshot || !!fake; // test runs: nothing on a screen, nothing opened, nothing ended
  const log = { ended: [], opened: [], popups: 0 };
  const now = () => (fake && fake.now ? fake.now() : Date.now());
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

  let st = { ...DEFAULT }, hist = [], owners = new Map(), last = null, lastKept = 0, pop = {}, loaded = null, toast = null, toastT = null, sent = '';
  const load = () => (loaded ||= (async () => {
    if (fake && fake.history) { hist = [...fake.history]; owners = new Map(fake.owners); st = { ...DEFAULT, base: fake.base(L) }; return; }
    try {
      const j = JSON.parse(await fsp.readFile(stateFile, 'utf8'));
      st = { ...DEFAULT, ...j, quietH: [1, 2, 4, 8].includes(j.quietH) ? j.quietH : 2, popup: j.popup !== false, shield: Array.isArray(j.shield) ? j.shield.filter((x) => typeof x === 'string').slice(0, 300) : [] };
      owners = new Map(Array.isArray(j.owners) ? j.owners : []);
    } catch {}
    try {
      const from = now() - KEEP_DAYS * 24 * L.HOUR, lines = (await fsp.readFile(histFile, 'utf8')).split('\n');
      for (const l of lines) { try { const x = JSON.parse(l); if (x.t > from && x.c > 0 && x.b > 0) hist.push(x); } catch {} }
      hist.sort((a, b) => a.t - b.t);
      if (lines.length > hist.length + 300) { await fsp.writeFile(histFile + '.tmp', hist.map((x) => JSON.stringify(x)).join('\n') + '\n'); await fsp.rename(histFile + '.tmp', histFile); } // drop what is older than two weeks
      lastKept = hist.length ? hist[hist.length - 1].t : 0;
    } catch {}
  })());
  let saving = Promise.resolve();
  const save = () => (saving = saving.then(async () => {
    try { await fsp.mkdir(dir, { recursive: true }); await fsp.writeFile(stateFile + '.tmp', JSON.stringify({ ...st, owners: [...owners] })); 
      for (let i = 0; ; i++) try { await fsp.rename(stateFile + '.tmp', stateFile); break; } catch (e) { if (i > 4) throw e; await new Promise((r) => setTimeout(r, 100)); } // a virus scanner may hold the file for a moment
    } catch (e) { console.warn('memory: settings not saved:', e.message); }
  }));

  const mem = () => { // KB -> MB. "swap" is Windows' whole promise: RAM + page file
    const m = fake ? fake.mem() : process.getSystemMemoryInfo();
    return { limit: m.swapTotal / 1024, commit: (m.swapTotal - m.swapFree) / 1024, ramFree: m.free / 1024, ramTotal: m.total / 1024, up: fake ? fake.uptime() : os.uptime() };
  };
  async function sessions() {
    if (fake) return fake.sessions();
    let names = []; try { names = await fsp.readdir(path.join(claudeDir, 'sessions')); } catch { return []; }
    const out = await Promise.all(names.filter((n) => /^\d{1,10}\.json$/.test(n)).slice(0, 400).map(async (n) => {
      try { const j = JSON.parse(await fsp.readFile(path.join(claudeDir, 'sessions', n), 'utf8')); return j && j.pid === +n.slice(0, -5) ? j : null; } catch { return null; }
    }));
    return out.filter(Boolean);
  }
  async function tree() {
    if (fake) return { rows: fake.tree(), full: true };
    try { const rows = await ctx.shared.procTree(); if (Array.isArray(rows) && rows.length > 10) return { rows, full: true }; } catch {}
    return { rows: [], full: false }; // helper not running, or an older one: totals only, and nothing is offered
  }

  async function look() {
    await load();
    const [t, ss] = await Promise.all([tree(), sessions()]), m = mem(), at = now();
    const b = L.build({ tree: t.rows, sessions: ss, owners, now: at, quietH: st.quietH, shield: st.shield });
    const boot = at - m.up * 1000;
    if (b.appRun && (!st.base || st.base.run !== b.appRun)) st.base = { run: b.appRun, mb: at - b.appStart < 30 * L.MIN ? b.groups.windows : 0 };
    else if (b.appRun && st.base.mb && at - b.appStart < 30 * L.MIN) st.base.mb = Math.max(st.base.mb, b.groups.windows); // still opening its windows
    last = { at, boot, full: t.full, m, ...b };
    return last;
  }

  async function tick() {
    let s; try { s = await look(); } catch (e) { console.warn('memory:', e.message); return; }
    if (s.at - lastKept >= KEEP_EVERY - 5e3) {
      lastKept = s.at;
      const x = L.sample(s); hist.push(x);
      while (hist.length && hist[0].t < s.at - KEEP_DAYS * 24 * L.HOUR) hist.shift();
      try { await fsp.mkdir(dir, { recursive: true }); await fsp.appendFile(histFile, JSON.stringify(x) + '\n'); } catch {}
      save();
    }
    const pct = (s.m.commit / s.m.limit) * 100;
    if (L.popup(pop, pct, s.at) && st.popup) showToast(s, pct);
    tell(s, pct);
  }
  function tell(s, pct = (s.m.commit / s.m.limit) * 100) { // the badge: only when something changed
    const d = { n: s.clearable.n, level: L.level(pct) }, k = JSON.stringify(d);
    if (k !== sent) { sent = k; ctx.broadcast('memory-badge', d); }
  }

  const view = (s) => L.view(s, hist, st);

  // why this thread can't sleep after all, from its saved conversation ('' = it can)
  async function holds(sid) {
    const sc = L.scanner();
    if (fake) { const l = fake.transcript(sid); if (!l) return 'has no saved conversation to wake up with'; l.forEach(sc.line); return sc.end(now()); }
    if (!/^[\w-]{8,64}$/.test(sid)) return 'could not be checked';
    const root = path.join(claudeDir, 'projects');
    for (const d of await fsp.readdir(root)) {
      const f = path.join(root, d, sid + '.jsonl');
      let s; try { s = await fsp.stat(f); } catch { continue; }
      const sub = path.join(root, d, sid, 'subagents'), helpers = await Promise.all((await fsp.readdir(sub).catch(() => [])).map((n) => fsp.stat(path.join(sub, n)).then((x) => x.mtimeMs, () => 0)));
      if (now() - helpers.reduce((x, y) => Math.max(x, y), s.mtimeMs) < 10 * L.MIN) return 'is in use again'; // it or one of its helper agents just wrote something
      for await (const line of readline.createInterface({ input: fs.createReadStream(f, 'utf8'), crlfDelay: Infinity })) sc.line(line);
      return sc.end(now());
    }
    return 'has no saved conversation to wake up with';
  }
  const end = (pid) => { if (quietRun) log.ended.push(pid); else process.kill(pid); };
  const gone = (pid) => { if (quietRun) return true; try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };

  let clearing = null;
  async function clear(keys) {
    const want = [...new Set((Array.isArray(keys) ? keys : []).filter((k) => typeof k === 'string'))].slice(0, 100), done = [], skipped = [];
    for (const k of want) {
      const s = await look(); // fresh for every item: something may have woken up since the click
      const it = s.threads.find((t) => t.key === k) || s.leftovers.find((x) => x.key === k);
      if (!it) { skipped.push({ name: 'One item', why: 'was already gone' }); continue; }
      if (!it.can) { skipped.push({ name: it.name, why: it.why ? `is ${it.why}` : (it.state === 'waiting' ? 'has a question open' : 'is in use again') }); continue; }
      try {
        if (it.sid) {
          const why = await holds(it.sid);
          if (why) { skipped.push({ name: it.name, why }); continue; }
          const again = (await sessions()).find((x) => x.pid === it.pid); // the very last look
          if (!again || again.status !== 'idle' || String(again.procStart) !== it.start) { skipped.push({ name: it.name, why: 'is in use again' }); continue; }
          end(it.pid);
        } else for (const p of [...it.parts].reverse()) { try { end(p.pid); } catch (e) { if (e.code !== 'ESRCH') throw e; } }
        const pid = it.sid ? it.pid : it.parts[0].pid;
        for (let i = 0; i < 20 && !gone(pid); i++) await new Promise((r) => setTimeout(r, 100));
        if (gone(pid)) done.push({ name: it.name, mb: it.sid ? it.own : it.mb, thread: !!it.sid }); else skipped.push({ name: it.name, why: 'did not close' });
      } catch (e) { skipped.push({ name: it.name, why: e.code === 'EPERM' ? 'Windows did not allow it' : 'could not be closed' }); }
    }
    const s = await look(); tell(s);
    return { done, skipped, mb: done.reduce((a, x) => a + x.mb, 0), view: view(s) };
  }

  // ---------- the corner pop-up: same shape and manners as the RAM warning (never takes focus, no sound, closes itself) ----------
  const closeToast = () => { clearTimeout(toastT); if (toast && !toast.isDestroyed()) toast.destroy(); toast = null; };
  function openPage() {
    const w = ctx.win && ctx.win(); if (!w || w.isDestroyed() || quietRun) return;
    if (w.isMinimized()) w.restore(); w.show(); w.focus(); w.webContents.send('ev', 'memory-open');
  }
  function showToast(s, pct) {
    log.popups++;
    if (quietRun && !process.env.HS_MEMORY_SHOT) return;
    const w0 = ctx.win && ctx.win(); if (!w0 || w0.isDestroyed()) return; // the windowless background run has no page to open
    const { BrowserWindow, screen } = require('electron');
    closeToast();
    const a = screen.getPrimaryDisplay().workArea, W = 400, H = 132;
    const w = toast = new BrowserWindow({ x: quietRun ? -32000 : a.x + a.width - W - 16, y: quietRun ? -32000 : a.y + a.height - H - 16, width: W, height: H, frame: false, resizable: false, movable: false,
      minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, focusable: false, show: false, alwaysOnTop: true, backgroundColor: '#000400', title: 'HYPERSPACE memory warning',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
    w.hsToast = true; w.setAlwaysOnTop(true, 'screen-saver');
    w.webContents.on('page-title-updated', (e, t) => { if (t === 'open') { closeToast(); openPage(); } else if (t === 'close') closeToast(); });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.once('ready-to-show', () => {
      if (w.isDestroyed()) return;
      if (quietRun) { setTimeout(() => { if (!w.isDestroyed()) w.webContents.capturePage().then((i) => fs.writeFileSync(process.env.HS_MEMORY_SHOT, i.toPNG())).catch(() => {}); }, 700); return; }
      w.showInactive();
    });
    w.loadFile(path.join(__dirname, 'toast.html'), { query: { pct: String(Math.round(pct)), left: L.size(Math.max(0, s.m.limit - s.m.commit)), n: String(s.clearable.n), mb: L.size(s.clearable.mb) } });
    toastT = setTimeout(closeToast, 12000);
  }

  const timer = setInterval(tick, LOOK_MS); if (timer.unref) timer.unref();
  const firstT = setTimeout(tick, fake ? 300 : 25e3); if (firstT.unref) firstT.unref(); // let the app start first

  return {
    memoryGet: async () => { const s = last && now() - last.at < 4000 ? last : await look(); tell(s); return view(s); },
    memoryBadge: () => (last ? { n: last.clearable.n, level: L.level((last.m.commit / last.m.limit) * 100) } : null),
    memoryClear: (keys) => { if (clearing) return clearing; clearing = clear(keys).finally(() => { clearing = null; }); return clearing; },
    memorySet: async (p) => {
      await load();
      if (p && [1, 2, 4, 8].includes(p.quietH)) st.quietH = p.quietH;
      if (p && typeof p.popup === 'boolean') st.popup = p.popup;
      await save(); return view(await look());
    },
    memoryShield: async (key, on) => { // "never touch": a thread by itself, a leftover by its program name
      const s = await look(), it = s.threads.find((t) => t.key === key) || s.leftovers.find((x) => x.key === key);
      if (it) { const tag = it.tag || it.key; st.shield = st.shield.filter((x) => x !== tag); if (on) st.shield.push(tag); await save(); }
      return view(await look());
    },
    memoryOpen: async (key) => { // jump to a thread in the Claude app; only ever from a click on the page
      const t = (await look()).threads.find((x) => x.key === key), url = t && t.host ? `claude://code/continue?session=${t.host}` : '';
      if (!DEEP_RE.test(url)) return { ok: false };
      if (quietRun) log.opened.push(url); else await ctx.shell.openExternal(url);
      return { ok: true };
    },
    memoryTestLog: () => (quietRun ? log : null),
    ...(fake ? { memoryTestTick: () => tick() } : {}),
  };
};
