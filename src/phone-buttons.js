// ONE-TAP BUTTONS for the phone (2026-12-01, "laptop power" round 2). The buttons are made on the laptop only
// (SETTINGS > GENERAL > PHONE ONE-TAP BUTTONS); the phone sees each button's name and icon, and sends back its id.
// No command text, no arguments, nothing typed ever travels from the phone. Off until switched on at the laptop.
//   lock      lock the laptop            sleep     put it to sleep (a few seconds after the phone hears "done")
//   backup    copy NOTES to its backups  diskcheck the weekly disk space report (report only, deletes nothing)
//   open      open one app, file or folder picked on the laptop
//   script    run one .ps1 / .bat / .cmd / .exe picked on the laptop, exactly as it was when picked: its fingerprint
//             (sha256) is kept, and a changed file is refused until it is OKed again on the laptop. Never a file inside
//             the four FILES folders (the phone can put files there).
// Each press is a JOBS entry (src/phone-jobs.js): progress, CANCEL, a done alert, a notice on the laptop.
// Kept apart from main.js so it can be tested without Electron (scripts/test-phone-buttons.js).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const IS_WIN = process.platform === 'win32';
// Windows: .ps1 / .bat / .cmd / .exe. Linux: a .sh script (run with bash) or any file marked executable
const SCRIPT_EXT = IS_WIN ? /\.(ps1|bat|cmd|exe)$/i
  : { test: (p) => { if (/\.sh$/i.test(p)) return true; try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } } };
const LIST_MAX = 24, LABEL_MAX = 28;
const RUN_MAX = 15 * 60e3; // a script still going after this long is stopped
const KINDS = {
  lock: { label: 'LOCK LAPTOP', icon: '🔒', note: 'locks Windows' },
  sleep: { label: 'SLEEP', icon: '☾', note: 'the laptop goes to sleep' },
  backup: { label: 'BACK UP NOTES', icon: '⇪', note: 'copies NOTES, the calendar and your to-dos to the backup folders' },
  diskcheck: { label: 'DISK CHECK', icon: '◔', note: 'disk space report, deletes nothing' },
  open: { label: 'OPEN', icon: '↗', note: 'opens what you pick', pick: true },
  script: { label: 'RUN SCRIPT', icon: '▶', note: 'runs the script you pick, unchanged', pick: true },
};
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const cleanLabel = (s, d) => String(s ?? '').replace(/[\x00-\x1f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX) || d;

module.exports = function phoneButtons({ getCfg, setCfg, jobs, actions, notify = () => {}, fenced = () => [], diskCheck = null, spawnFn = spawn, sleepDelay = 4000 } = {}) {
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } };
  const insideFenced = (p) => {
    const r = real(p); if (!r) return false;
    const low = r.toLowerCase();
    return fenced().map(real).filter(Boolean).some((b) => { const bl = b.toLowerCase(); return low === bl || low.startsWith(bl + path.sep); });
  };
  // ---- the list, kept in config.json (phoneButtons: { on, list }) ----
  function cfg() {
    const c = getCfg() || {};
    if (!Array.isArray(c.list)) {
      // the starter buttons (the first time): lock, sleep, back up notes, disk check (if that script is on this laptop)
      c.list = ['lock', 'sleep', 'backup'].map((k) => ({ id: newId(), kind: k, label: KINDS[k].label }));
      if (diskCheck && fs.existsSync(diskCheck)) c.list.push({ id: newId(), kind: 'diskcheck', label: KINDS.diskcheck.label, path: diskCheck, sha: sha(diskCheck) });
      c.on = !!c.on;
      setCfg(c);
    }
    return c;
  }
  const newId = () => crypto.randomBytes(6).toString('hex');
  const find = (id) => { const b = cfg().list.find((x) => x.id === String(id)); if (!b) throw new Error('that button is gone'); return b; };
  const save = (c) => { setCfg(c); return laptopView(); };
  const laptopView = () => {
    const c = cfg();
    return { on: !!c.on, kinds: Object.entries(KINDS).map(([k, v]) => ({ kind: k, ...v })), diskCheck: !!(diskCheck && fs.existsSync(diskCheck)),
      list: c.list.map((b) => ({ id: b.id, kind: b.kind, label: b.label, icon: KINDS[b.kind]?.icon || '•', path: b.path || '', changed: !!(b.sha && b.path && fs.existsSync(b.path) && safeSha(b.path) !== b.sha), missing: !!(b.path && !fs.existsSync(b.path)) })) };
  };
  const safeSha = (p) => { try { return sha(p); } catch { return null; } };

  // what a picked file or folder may be (checked when added, and again on every press)
  function checkTarget(kind, p) {
    if (!p || !path.isAbsolute(p)) throw new Error('pick it on the laptop');
    let st; try { st = fs.statSync(p); } catch { throw new Error(`${path.basename(p)} isn't on the laptop any more`); }
    if (kind === 'script' || kind === 'diskcheck') {
      if (!st.isFile() || !SCRIPT_EXT.test(p)) throw new Error(IS_WIN ? 'a script is a .ps1, .bat, .cmd or .exe file' : 'a script is a .sh file or a file marked executable');
      if (/\.(bat|cmd)$/i.test(p) && /[&|<>^%!"]/.test(p)) throw new Error('that script’s folder or name has a character Windows can’t run safely: move or rename it');
    }
    if (kind === 'open' && !st.isFile() && !st.isDirectory()) throw new Error('pick an app, a file or a folder');
    // the phone can add files to the FILES folders: nothing there may be run from a button (a folder may be opened)
    if (st.isFile() && insideFenced(p)) throw new Error('files inside Music, Documents, Downloads or Pictures can’t be a button (the phone can put files there)');
    return st;
  }

  // ---- running one: a JOBS entry ----
  function runScript(j, file) {
    const ext = path.extname(file).toLowerCase(), cwd = path.dirname(file);
    const [cmd, args, extra] = !IS_WIN ? (ext === '.sh' ? ['/bin/bash', [file], { detached: true }] : [file, [], { detached: true }])
      : ext === '.ps1'
      ? ['powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file], {}]
      : ext === '.exe' ? [file, [], {}]
        : [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${file}""`], { windowsVerbatimArguments: true }];
    return new Promise((ok, no) => {
      const t0 = Date.now();
      let p;
      try { p = spawnFn(cmd, args, { cwd, windowsHide: true, stdio: 'ignore', ...extra }); } catch (e) { return no(new Error(`couldn't start it: ${e.message}`)); }
      const kill = () => { if (!IS_WIN) { try { process.kill(-p.pid, 'SIGKILL'); } catch {} try { p.kill('SIGKILL'); } catch {} return; } try { spawnFn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on?.('error', () => {}); } catch {} try { p.kill(); } catch {} };
      j.stop = kill;
      const long = setTimeout(() => { j.timedOut = true; kill(); }, RUN_MAX);
      const tickT = setInterval(() => jobs.progress(j, null, `running · ${Math.round((Date.now() - t0) / 1000)} s`), 2000);
      p.on('error', (e) => { clearTimeout(long); clearInterval(tickT); no(new Error(`couldn't start it: ${e.message}`)); });
      p.on('close', (code) => {
        clearTimeout(long); clearInterval(tickT); j.stop = null;
        const secs = Math.max(1, Math.round((Date.now() - t0) / 1000));
        if (j.cancelled) return no(new Error('cancelled'));
        if (j.timedOut) return no(new Error('stopped: still going after 15 minutes'));
        // (only whether it worked and how long it took reaches the phone, never what the script printed)
        if (code === 0) return ok({ note: `finished · ${secs} s` });
        no(new Error(`it stopped with code ${code} after ${secs} s`));
      });
    });
  }
  async function press(j, b) {
    const k = b.kind;
    if (k === 'lock') { await actions.lock(); return { note: 'locked' }; }
    if (k === 'backup') { await actions.backupNotes(); return { note: 'NOTES, calendar and to-dos copied' }; }
    if (k === 'sleep') {
      // a few seconds to change your mind (CANCEL in JOBS), then the phone hears DONE, then the laptop sleeps
      jobs.progress(j, null, 'sleeping in a few seconds · CANCEL to stop');
      await new Promise((ok, no) => { const t = setTimeout(ok, sleepDelay); j.stop = () => { clearTimeout(t); no(new Error('cancelled')); }; });
      j.stop = null;
      setTimeout(() => { Promise.resolve().then(() => actions.sleep()).catch(() => {}); }, 1500);
      return { note: 'going to sleep now' };
    }
    if (k === 'open') {
      const st = checkTarget('open', b.path);
      if (st.isFile() && b.sha && safeSha(b.path) !== b.sha) throw new Error('it changed since the button was made: OK it again in SETTINGS on the laptop');
      await actions.openPath(b.path); return { note: 'opened on the laptop' };
    }
    if (k === 'script' || k === 'diskcheck') {
      checkTarget(k, b.path);
      if (!b.sha || safeSha(b.path) !== b.sha) throw new Error('the script changed since the button was made: OK it again in SETTINGS on the laptop');
      return runScript(j, b.path);
    }
    throw new Error('not available from the phone');
  }

  // ---- what the phone may call: the names and icons, and "press this id" ----
  const phone = {
    buttonsList: () => {
      const c = cfg();
      if (!c.on) return { on: false, list: [] };
      return { on: true, list: c.list.map((b) => ({ id: b.id, label: b.label, icon: KINDS[b.kind]?.icon || '•' })) };
    },
    buttonRun: (id) => {
      if (!cfg().on) throw new Error('ONE-TAP BUTTONS are off on the laptop');
      const b = find(id);
      if (!Object.hasOwn(KINDS, b.kind)) throw new Error('not available from the phone');
      notify(`PHONE PRESSED · ${b.label}`);
      return jobs.add('button', b.kind === 'script' || b.kind === 'diskcheck' ? 'act' : 'quick', `${KINDS[b.kind].icon} ${b.label}`, (j) => press(j, b));
    },
  };
  // ---- the laptop's settings card (never reachable from the phone) ----
  const laptop = {
    buttonsGet: () => laptopView(),
    buttonsOn: (on) => { const c = cfg(); c.on = !!on; return save(c); },
    // pick: the laptop's own file dialog (main.js); the path never comes from a page
    buttonsAdd: async (kind, label, pick) => {
      if (!Object.hasOwn(KINDS, kind)) throw new Error('not a button kind');
      const c = cfg();
      if (c.list.length >= LIST_MAX) throw new Error(`at most ${LIST_MAX} buttons`);
      const b = { id: newId(), kind, label: cleanLabel(label, KINDS[kind].label) };
      if (kind === 'diskcheck') { if (!diskCheck || !fs.existsSync(diskCheck)) throw new Error('the disk check script isn’t on this laptop'); b.path = diskCheck; }
      if (KINDS[kind].pick) { const p = await pick(kind); if (!p) return laptopView(); b.path = p; if (!label) b.label = cleanLabel(path.basename(p, path.extname(p)).toUpperCase(), KINDS[kind].label); }
      if (b.path) { const st = checkTarget(kind, b.path); if (st.isFile()) b.sha = sha(b.path); }
      c.list.push(b);
      return save(c);
    },
    buttonsRemove: (id) => { const c = cfg(); c.list = c.list.filter((b) => b.id !== String(id)); return save(c); },
    buttonsRename: (id, label) => { const c = cfg(), b = c.list.find((x) => x.id === String(id)); if (b) b.label = cleanLabel(label, b.label); return save(c); },
    buttonsMove: (id, dir) => {
      const c = cfg(), i = c.list.findIndex((b) => b.id === String(id)), to = i + (dir < 0 ? -1 : 1);
      if (i >= 0 && to >= 0 && to < c.list.length) [c.list[i], c.list[to]] = [c.list[to], c.list[i]];
      return save(c);
    },
    // a script (or app) that changed on purpose (an update): take its new fingerprint
    buttonsTrust: (id) => { const c = cfg(), b = c.list.find((x) => x.id === String(id)); if (b && b.path) { const st = checkTarget(b.kind, b.path); if (st.isFile()) b.sha = sha(b.path); } return save(c); },
  };
  return { phone, laptop, KINDS };
};
module.exports.KINDS = KINDS;
