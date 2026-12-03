// FILE MANAGEMENT from the phone (2026-12-01): change the laptop's FILES folders from the phone, the laptop does the work.
//   DELETE      never for good: the item moves into a hidden phone-trash inside the same FILES folder (".hs-phone-trash",
//               a rename, so it is instant). UNDO right after, RECENTLY DELETED on the FILES home, and after 30 days the
//               laptop moves it on to the Windows Recycle Bin.
//   RENAME      Windows-safe names (cleanName), never over another file, the ending kept unless it is changed on purpose
//   MOVE / COPY into any folder inside the four FILES folders; a name already there gets " (2)". Many items, big
//               copies and moves to another drive run as a JOBS entry with progress and a done alert.
//   NEW FOLDER
//   EDIT        plain text (.txt .md .csv .json .srt .cue .m3u, up to 1 MB, UTF-8 only). Saved only if the file is unchanged
//               since it was opened; if it changed on the laptop meanwhile, both are kept. The old version goes to the
//               phone-trash, so a save can be undone too.
// Every change shows a notice on the laptop. Everything stays inside the FILES fencing (src/phone-files.js resolve):
// never the folder roots themselves, never hidden or system items, never shortcuts / links / junctions.
// Kept apart from main.js so it can be tested without Electron (scripts/test-phone-manage.js).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { cleanName, SKIP, BAD_NAME, RESERVED } = require('./phone-files');

const TRASH = '.hs-phone-trash';
const INFO = '.hs-info.json'; // what each trashed item was (inside its own trash folder: the trash explains itself)
const KEEP_MS = 30 * 864e5; // then on to the Windows Recycle Bin
const BATCH_MAX = 500; // items in one request
const TEXT_EDIT = /\.(txt|md|csv|json|srt|cue|m3u8?)$/i;
const TEXT_MAX = 1024 * 1024;
const JOB_ITEMS = 5, JOB_BYTES = 20 * 1024 ** 2; // past this, a MOVE / COPY runs as a JOBS entry
const KEEP_FREE = 2 * 1024 ** 3;
const ID = /^[a-f0-9]{16}$/;
// secrets stay put: passwords, keys, Wi-Fi settings (config.h / secrets.h in the Arduino sketches), .env files. The
// phone can't delete, rename, move, copy or edit them (the same words SEARCH INSIDE FILES never reads, and a few more)
const { SENSITIVE } = require('./phone-content');
const zipKit = require('./phone-zip');
const SECRET = (name) => SENSITIVE.test(name) || /^(config|secrets?)\.h$|^\.env|credential|\.(pem|key|pfx|p12|kdbx|ovpn)$/i.test(name);
// the laptop's folder names never reach the phone in an error, only the item's own name
const safeMsg = (e) => String(e?.message || e || 'failed').replace(/([a-z]:\\|\\\\)[^'"\n]*/gi, (p) => path.basename(p.replace(/[\\/]+$/, ''))).replace(/\s+/g, ' ').trim().slice(0, 200);
const plainErr = (e) => {
  const c = e?.code;
  if (c === 'ENOENT') return new Error('not found on the laptop');
  if (c === 'EACCES' || c === 'EPERM') return new Error('Windows refused: it may be open in another program, or read-only');
  if (c === 'EBUSY') return new Error('it is open in another program on the laptop');
  if (c === 'ENOSPC') return new Error('the laptop is out of space');
  return new Error(safeMsg(e));
};

// the hidden and system names directly inside one folder (Node can't see those marks): one quiet "dir" each.
// null = couldn't tell (then nothing is changed there)
function hiddenWin(dir) {
  if (process.platform !== 'win32') return Promise.resolve(new Set());
  const one = (attr) => new Promise((ok) => {
    let p;
    // (the folder is the working folder, never part of cmd's command line: a folder named "x&something" can't run anything)
    try { p = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/u', '/c', 'dir', '/b', `/a:${attr}`], { cwd: dir, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ok(null); }
    const out = []; let bad = false, len = 0;
    p.stdout.on('data', (d) => { len += d.length; if (len < 8 * 1024 ** 2) out.push(d); else if (!bad) { bad = true; try { p.kill(); } catch {} } });
    const t = setTimeout(() => { bad = true; try { p.kill(); } catch {} }, 15e3);
    p.on('error', () => { clearTimeout(t); ok(null); });
    // (exit code 1 = nothing hidden there: fine)
    p.on('close', () => { clearTimeout(t); ok(bad ? null : Buffer.concat(out).toString('utf16le').split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean)); });
  });
  return Promise.all([one('h'), one('s')]).then(([h, s]) => (h && s ? new Set([...h, ...s]) : null));
}

module.exports = function phoneManage({ files, jobs = null, notify = () => {}, trashItem = null, content = null, now = Date.now, hiddenIn = hiddenWin, hideFolder = null } = {}) {
  const base = (root) => files.resolve(root, ''); // (the real folder, or a plain error when it is missing)
  const partsOf = (rel) => String(rel || '').split(/[\\/]+/).filter(Boolean);
  const lower = (s) => s.toLowerCase();
  const plural = (n, list) => {
    const dirs = list.filter((x) => x.dir).length;
    const what = n === 1 ? (dirs ? 'FOLDER' : 'FILE') : dirs === n ? 'FOLDERS' : dirs ? 'ITEMS' : 'FILES';
    return `${n} ${what}`;
  };
  const where = (root, rel) => [root.toUpperCase(), ...partsOf(rel)].join(' / ');

  // one change at a time (a big MOVE / COPY job runs in the JOBS lane, one at a time too)
  let chain = Promise.resolve();
  const serial = (fn) => { const r = chain.then(fn, fn); chain = r.catch(() => {}); return r; };

  // ---------- what may be changed ----------
  // hidden-mark lookups, kept for half a minute (a batch in one folder asks Windows once)
  const HID = new Map(); // folder → { set, at }
  const hidCache = () => HID;
  async function hiddenName(dir, name, cache) {
    const k = lower(dir), have = cache.get(k);
    let set = have && now() - have.at < 30e3 ? have.set : null;
    if (!set) {
      set = await hiddenIn(dir);
      if (!set) throw new Error("couldn't check that folder on the laptop: try again");
      cache.set(k, { set, at: now() });
      while (cache.size > 300) cache.delete(cache.keys().next().value);
    }
    return set.has(lower(name));
  }
  // every folder from the root down to real (and real itself) must be a plain, visible one
  async function plainChain(rootBase, real, cache) {
    const rel = path.relative(rootBase, real);
    if (!rel) return;
    let dir = rootBase;
    for (const p of rel.split(path.sep)) {
      if (await hiddenName(dir, p, cache)) throw new Error(`${p}: hidden or system items can't be changed from the phone`);
      dir = path.join(dir, p);
    }
  }
  // { root, rel } from the phone → the real item, only if it may be changed: inside a FILES folder, not the folder itself,
  // no shortcut / link / junction anywhere on the way, not hidden or system
  async function item(it, cache) {
    if (!it || typeof it.root !== 'string' || typeof it.rel !== 'string') throw new Error('pick something in FILES first');
    const ps = partsOf(it.rel);
    if (!ps.length) throw new Error("the main folders themselves can't be changed from the phone");
    const rootBase = base(it.root);
    const real = files.resolve(it.root, it.rel);
    // (the typed way and the real way must be the same: a link or junction anywhere on it would differ)
    if (lower(real) !== lower(path.join(rootBase, ...ps)) || real === rootBase) throw new Error('not available from the phone');
    let st; try { st = await fsp.lstat(real); } catch { throw new Error('not found on the laptop'); }
    if (st.isSymbolicLink() || !(st.isFile() || st.isDirectory())) throw new Error('not available from the phone');
    if (SECRET(path.basename(real))) throw new Error(`${path.basename(real)}: files that look like passwords or keys can't be changed from the phone`);
    await plainChain(rootBase, real, cache);
    return { root: it.root, rel: files.relOf(it.root, real), real, name: path.basename(real), dir: st.isDirectory(), size: st.isFile() ? st.size : 0, dev: st.dev, st };
  }
  // a folder things may go into (the root itself is fine here)
  async function folder(root, rel, cache) {
    if (typeof root !== 'string') throw new Error('pick a folder');
    const rootBase = base(root);
    const ps = partsOf(rel);
    const real = files.resolve(root, rel || '');
    if (lower(real) !== lower(path.join(rootBase, ...ps))) throw new Error('not available from the phone');
    const st = await fsp.lstat(real).catch(() => null);
    if (!st || !st.isDirectory() || st.isSymbolicLink()) throw new Error('not a folder');
    await plainChain(rootBase, real, cache);
    return { root, rel: files.relOf(root, real), real, dev: st.dev };
  }
  // the same item twice, or a folder and something inside it both picked: only the outer one, once
  const outer = (xs) => {
    const seen = new Set();
    return xs.filter((x) => { const k = lower(x.real); if (seen.has(k)) return false; seen.add(k); return true; })
      .filter((x) => !xs.some((y) => y !== x && lower(x.real).startsWith(lower(y.real) + path.sep)));
  };
  const list = (items) => {
    if (!Array.isArray(items) || !items.length) throw new Error('pick something in FILES first');
    if (items.length > BATCH_MAX) throw new Error(`at most ${BATCH_MAX} at a time`);
    return items;
  };
  // a new name typed on the phone → a safe one (no folder parts, nothing Windows refuses, not hidden, programs get .txt)
  function newName(typed, fallback) {
    const t = String(typed ?? '').trim();
    if (!t) throw new Error('type a name');
    if (/[\\/]/.test(t)) throw new Error('a name can\'t have / or \\ in it');
    return cleanName(t, fallback);
  }

  // ---------- putting things somewhere without ever going over another file ----------
  const stemExt = (name, dir) => { const ext = dir ? '' : path.extname(name); return [name.slice(0, name.length - ext.length), ext]; };
  const nth = (name, n, dir) => { if (n === 1) return name; const [s, e] = stemExt(name, dir); return `${s} (${n})${e}`; };
  const exists = async (p) => { try { await fsp.lstat(p); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } };
  // move one file or folder to dest; false if dest is taken. Files: a hard link then unlinking the old name (a link never
  // replaces anything); drives without hard links, and folders: checked first, then renamed
  async function moveTo(src, dest, isDir) {
    if (!isDir) {
      try { await fsp.link(src, dest); } catch (e) {
        if (e.code === 'EEXIST') return false;
        if (e.code === 'EXDEV') throw e;
        if (!['EPERM', 'ENOTSUP', 'ENOSYS', 'EINVAL', 'EACCES'].includes(e.code)) throw e;
        // (a drive or synced folder without hard links: a copy that refuses to replace anything, then the old name goes)
        try { await fsp.copyFile(src, dest, fs.constants.COPYFILE_EXCL); } catch (e2) { if (e2.code === 'EEXIST') return false; throw e2; }
        try { const st = await fsp.stat(src); await fsp.utimes(dest, st.atime, st.mtime); } catch {}
        try { await fsp.unlink(src); } catch (e3) { await fsp.unlink(dest).catch(() => {}); throw e3; }
        return true;
      }
      try { await fsp.unlink(src); } catch (e) { await fsp.unlink(dest).catch(() => {}); throw e.code === 'EBUSY' || e.code === 'EPERM' ? new Error(`${path.basename(src)} is open in another program on the laptop`) : e; }
      return true;
    }
    if (await exists(dest)) return false;
    try { await fsp.rename(src, dest); } catch (e) { if (e.code === 'EPERM' || e.code === 'EBUSY') throw new Error(`${path.basename(src)} is open in another program on the laptop`); throw e; }
    return true;
  }
  // into dir under name, or "name (2)" … if taken
  async function moveFree(src, dir, name, isDir) {
    for (let n = 1; n < 1000; n++) { const dest = path.join(dir, nth(name, n, isDir)); if (await moveTo(src, dest, isDir)) return dest; }
    throw new Error('too many items with that name');
  }

  // ---------- the phone-trash ----------
  // <FILES folder>/.hs-phone-trash/<id>/<the item>  +  <id>/.hs-info.json  { id, batch, root, rel, name, dir, size, at, kind }
  const trashDir = (root) => path.join(base(root), TRASH);
  async function ensureTrash(root) {
    const d = trashDir(root);
    if (!(await exists(d))) {
      await fsp.mkdir(d, { recursive: true });
      // (hidden in Explorer too, so it doesn't sit in Documents looking like clutter)
      try { if (hideFolder) await hideFolder(d); } catch {}
    }
    return d;
  }
  let TR = null; // id → info (read from the trash folders the first time it is needed)
  async function trashLoad() {
    if (TR) return TR;
    const m = new Map();
    for (const r of files.roots()) {
      let ents; try { ents = await fsp.readdir(trashDir(r.id), { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (!e.isDirectory() || !ID.test(e.name)) continue;
        try {
          const i = JSON.parse(await fsp.readFile(path.join(trashDir(r.id), e.name, INFO), 'utf8'));
          // (each record checked as if it came from outside: a plain name that matches the end of its place, a real date)
          const okName = typeof i?.name === 'string' && i.name && !BAD_NAME.test(i.name) && !SKIP.test(i.name) && !RESERVED.test(i.name) && i.name !== '.' && i.name !== '..';
          if (i && i.id === e.name && i.root === r.id && okName && typeof i.rel === 'string' && partsOf(i.rel).pop() === i.name && Number.isFinite(i.at) && typeof i.dir === 'boolean'
            && typeof i.batch === 'string' && /^[a-f0-9]{12}$/.test(i.batch) && ['delete', 'edit', 'moved'].includes(i.kind)) m.set(i.id, i);
        } catch {}
      }
    }
    TR = m;
    return m;
  }
  const trashed = (i) => path.join(trashDir(i.root), i.id, i.name);
  // move one checked item into the trash; returns its info
  async function toTrash(x, batch, kind = 'delete') {
    await ensureTrash(x.root);
    const id = crypto.randomBytes(8).toString('hex'), d = path.join(trashDir(x.root), id);
    await fsp.mkdir(d);
    const info = { id, batch, root: x.root, rel: x.rel, name: x.name, dir: x.dir, size: x.size || 0, at: now(), kind };
    try {
      await fsp.writeFile(path.join(d, INFO), JSON.stringify(info));
      if (!(await moveTo(x.real, path.join(d, x.name), x.dir))) throw new Error("couldn't move it");
    } catch (e) {
      await fsp.rm(d, { recursive: true, force: true }).catch(() => {});
      throw e.code === 'EXDEV' ? new Error(`${x.name} is on another drive inside that folder: it can't be deleted from the phone`) : e;
    }
    (await trashLoad()).set(id, info);
    return info;
  }
  // put one trashed item back where it was ("name (2)" if that name is taken now). Its folder comes back if it is gone.
  async function fromTrash(info, cache, exact = false) {
    const src = trashed(info);
    if (!(await exists(src))) { await forgetTrash(info); throw new Error(`${info.name} isn't in the phone-trash any more`); }
    const rootBase = base(info.root), ps = partsOf(info.rel).slice(0, -1);
    if (ps.some((p) => SKIP.test(p) || BAD_NAME.test(p) || RESERVED.test(p) || p === '..' || p === '.')) throw new Error('not available from the phone');
    let dir = rootBase;
    for (const p of ps) {
      dir = path.join(dir, p);
      const st = await fsp.lstat(dir).catch(() => null);
      if (!st) await fsp.mkdir(dir);
      else if (!st.isDirectory() || st.isSymbolicLink()) throw new Error(`${info.name}: its folder isn't a plain folder any more`);
    }
    const f = await folder(info.root, ps.join('/'), cache);
    const dest = exact ? path.join(f.real, info.name) : await moveFree(src, f.real, info.name, info.dir);
    if (exact && !(await moveTo(src, dest, info.dir))) throw new Error(`${info.name}: that name is taken`);
    await forgetTrash(info);
    const rel = files.relOf(info.root, dest);
    files.added?.(info.root, dest, info.size, info.dir);
    if (info.dir) files.refresh?.();
    content?.touched?.(info.root, rel);
    return { root: info.root, rel, name: path.basename(dest) };
  }
  async function forgetTrash(info) {
    (await trashLoad()).delete(info.id);
    await fsp.rm(path.join(trashDir(info.root), info.id), { recursive: true, force: true }).catch(() => {});
  }
  // 30 days on: into the Windows Recycle Bin (and anything in the trash folders nobody knows about, after 30 days too)
  async function sweep() {
    if (!trashItem) return { binned: 0 };
    const m = await trashLoad();
    let binned = 0;
    for (const i of [...m.values()]) {
      if (now() - i.at < KEEP_MS) continue;
      const p = trashed(i);
      try {
        if (await exists(p)) await trashItem(p);
        m.delete(i.id); binned++;
        await fsp.rm(path.join(trashDir(i.root), i.id), { recursive: true, force: true }).catch(() => {});
      } catch {}
    }
    for (const r of files.roots()) {
      let ents; try { ents = await fsp.readdir(trashDir(r.id), { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (e.isDirectory() && ID.test(e.name) && m.has(e.name)) continue;
        const p = path.join(trashDir(r.id), e.name);
        try { const st = await fsp.lstat(p); if (now() - st.mtimeMs >= KEEP_MS && !st.isSymbolicLink()) { await trashItem(p); binned++; } } catch {}
      }
    }
    if (binned) notify(`PHONE-TRASH · ${binned} ITEM${binned > 1 ? 'S' : ''} OLDER THAN 30 DAYS MOVED TO THE RECYCLE BIN`);
    return { binned };
  }
  const gone = (x) => { files.removed?.(x.root, x.rel); content?.forget?.(x.root, x.rel); };

  // ---------- MOVE / COPY ----------
  // a folder's size and count (links and hidden-named things left out, like everywhere else)
  async function measure(real) {
    let bytes = 0, count = 0, skipped = 0;
    const stack = [real];
    while (stack.length) {
      if (count >= 50000) throw new Error('that folder is too big to copy from the phone (over 50,000 files)');
      const d = stack.pop();
      let ents; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { skipped++; continue; }
      for (const e of ents) {
        if (SKIP.test(e.name) || e.isSymbolicLink() || (!e.isDirectory() && SECRET(e.name))) { skipped++; continue; }
        const p = path.join(d, e.name);
        if (e.isDirectory()) { stack.push(p); continue; }
        if (!e.isFile()) continue;
        try { bytes += (await fsp.stat(p)).size; count++; } catch {}
      }
    }
    return { bytes, count, skipped };
  }
  function roomFor(dir, need) {
    try { const s = fs.statfsSync(dir); if (s.bavail * s.bsize - need < KEEP_FREE) throw new Error('the laptop is nearly out of space'); } catch (e) { if (/out of space/.test(e.message)) throw e; }
  }
  const cancelled = (j) => { if (j.cancelled) throw new Error('cancelled'); };
  const tick = (j, pct, note) => { if (j.real) jobs.progress(j, pct, note); };
  // one file, copied by streaming (progress as it goes), into a name nobody has ('wx'), with its date kept
  async function copyFile(j, src, dest, done) {
    const st = await fsp.stat(src);
    const fh = await fsp.open(dest, 'wx');
    let ok = false;
    try {
      const rd = fs.createReadStream(src, { highWaterMark: 1024 * 1024 });
      j.stop = () => rd.destroy(new Error('cancelled'));
      for await (const chunk of rd) {
        cancelled(j);
        for (let off = 0; off < chunk.length;) { const { bytesWritten } = await fh.write(chunk, off, chunk.length - off); off += bytesWritten; }
        done.bytes += chunk.length; tick(j, done.total ? done.bytes / done.total : null, `${mb(done.bytes)} of ${mb(done.total)}`);
      }
      await fh.close();
      await fsp.utimes(dest, st.atime, st.mtime).catch(() => {});
      ok = true;
    } finally { j.stop = null; if (!ok) { await fh.close().catch(() => {}); await fsp.unlink(dest).catch(() => {}); } }
  }
  async function copyFree(j, src, dir, name, done) {
    for (let n = 1; n < 1000; n++) {
      const dest = path.join(dir, nth(name, n, false));
      try { await copyFile(j, src, dest, done); return dest; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    throw new Error('too many files with that name');
  }
  // a whole folder, copied: links, hidden-named things and password-like files are left out. A copy that stops halfway
  // is taken away again
  async function copyDir(j, src, dir, name, done) {
    let dest = null;
    for (let n = 1; n < 1000 && !dest; n++) { const d = path.join(dir, nth(name, n, true)); try { await fsp.mkdir(d); dest = d; } catch (e) { if (e.code !== 'EEXIST') throw e; } }
    if (!dest) throw new Error('too many folders with that name');
    try {
      const stack = [[src, dest]];
      while (stack.length) {
        const [from, to] = stack.pop();
        for (const e of await fsp.readdir(from, { withFileTypes: true })) {
          cancelled(j);
          if (SKIP.test(e.name) || e.isSymbolicLink() || (!e.isDirectory() && SECRET(e.name))) continue;
          if (e.isDirectory()) { await fsp.mkdir(path.join(to, e.name)); stack.push([path.join(from, e.name), path.join(to, e.name)]); }
          else if (e.isFile()) await copyFile(j, path.join(from, e.name), path.join(to, e.name), done);
        }
      }
      return dest;
    } catch (e) { await fsp.rm(dest, { recursive: true, force: true }).catch(() => {}); throw e; }
  }
  const mb = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(b >= 100 * 1024 ** 2 ? 0 : 1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);

  // the work itself (the same for a quick one and a JOBS entry)
  async function transfer(j, mode, srcs, dest) {
    const done = { bytes: 0, total: j.total || 0 }, out = [], fails = [];
    const batch = crypto.randomBytes(6).toString('hex');
    for (const [i, x] of srcs.entries()) {
      cancelled(j);
      if (!j.total) tick(j, i / srcs.length, `${i + 1} of ${srcs.length}`);
      try {
        // (still there and still the same thing: checked again, the list may have waited in JOBS)
        const now2 = await fsp.lstat(x.real).catch(() => null);
        if (!now2 || now2.isSymbolicLink() || now2.isDirectory() !== x.dir) throw new Error(`${x.name} isn't there any more`);
        let to;
        if (mode === 'copy') to = x.dir ? await copyDir(j, x.real, dest.real, x.name, done) : await copyFree(j, x.real, dest.real, x.name, done);
        else if (x.dev === dest.dev) {
          try { to = await moveFree(x.real, dest.real, x.name, x.dir); } catch (e) { if (e.code !== 'EXDEV') throw e; }
        }
        if (mode === 'move' && !to) {
          // another drive: copy, then the original goes to the phone-trash (so nothing is lost if anything went wrong)
          to = x.dir ? await copyDir(j, x.real, dest.real, x.name, done) : await copyFree(j, x.real, dest.real, x.name, done);
          await toTrash(x, batch, 'moved');
        }
        const rel = files.relOf(dest.root, to);
        if (mode === 'move') { files.moved?.(x.root, x.rel, dest.root, rel); content?.moved?.(x.root, x.rel, dest.root, rel); }
        else { files.added?.(dest.root, to, x.size, x.dir); content?.touched?.(dest.root, rel); }
        if (x.dir && mode === 'copy') files.refresh?.();
        out.push({ root: dest.root, rel, name: path.basename(to), dir: x.dir });
      } catch (e) {
        if (j.cancelled) break;
        fails.push(`${x.name}: ${plainErr(e).message}`);
      }
    }
    const verb = mode === 'move' ? 'MOVED' : 'COPIED';
    if (out.length) notify(`PHONE ${verb} ${plural(out.length, out)} TO ${where(dest.root, dest.rel)}${j.cancelled ? ' (STOPPED PART WAY)' : ''}`);
    if (j.cancelled) throw new Error(`cancelled after ${out.length} of ${srcs.length}`);
    if (!out.length) throw new Error(fails[0] || 'nothing was done');
    const first = out[0];
    return { root: first.root, rel: first.rel, name: first.name, count: out.length, fails, note: `${out.length} ${mode === 'move' ? 'moved' : 'copied'}${fails.length ? ` · ${fails.length} couldn't` : ''}`, items: out };
  }

  // ---------- EDIT ----------
  const recent = new Map(); // one-time id of a text save → its answer (a retried save never makes a second copy)
  function decode(buf) {
    if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) throw new Error('that file is saved as UTF-16: the phone editor can only keep plain UTF-8 text safe');
    const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bom ? buf.subarray(3) : buf); } catch { throw new Error('that file isn\'t plain UTF-8 text (an older text format): open it on the laptop to change it'); }
    if (text.includes('\u0000')) throw new Error("that isn't a plain text file");
    const crlf = (text.match(/\r\n/g) || []).length, lf = (text.match(/\n/g) || []).length;
    // (some lines ending one way and some the other: saving would change them all, so it is left to the laptop)
    if (crlf && crlf !== lf) throw new Error('that file mixes two kinds of line endings: open it on the laptop to change it');
    return { text, bom, crlf: crlf > 0 };
  }
  async function textFile(it, cache) {
    const x = await item(it, cache);
    if (x.dir || !TEXT_EDIT.test(x.name)) throw new Error('only plain text files can be edited on the phone (.txt .md .csv .json .srt .cue .m3u)');
    if (x.size > TEXT_MAX) throw new Error('too big to edit on the phone (the most is 1 MB)');
    return x;
  }

  const api = {
    // DELETE: into the phone-trash (UNDO / RECENTLY DELETED); nothing is ever deleted for good from the phone
    filesDelete: (items) => serial(async () => {
      const cache = hidCache(), xs = [];
      for (const it of list(items)) xs.push(await item(it, cache));
      const top = outer(xs);
      const batch = crypto.randomBytes(6).toString('hex'), out = [], fails = [];
      for (const x of top) {
        try { await toTrash(x, batch); gone(x); out.push(x); } catch (e) { fails.push(`${x.name}: ${plainErr(e).message}`); }
      }
      if (!out.length) throw new Error(fails[0] || 'nothing was deleted');
      notify(`PHONE DELETED ${plural(out.length, out)} · UNDO IN FILES`);
      return { batch, count: out.length, fails, names: out.slice(0, 3).map((x) => x.name) };
    }),
    // UNDO right after a delete (or a text save): everything from that one tap comes back
    filesUndo: (batch) => serial(async () => {
      if (typeof batch !== 'string' || !/^[a-f0-9]{12}$/.test(batch)) throw new Error('nothing to undo');
      const m = await trashLoad(), cache = hidCache();
      const these = [...m.values()].filter((i) => i.batch === batch);
      if (!these.length) throw new Error('nothing to undo: it was already put back');
      const out = [];
      for (const i of these) {
        if (i.kind === 'edit') {
          // (a text save: the phone's version steps aside into the trash, the old one comes back under its own name)
          const cur = await item({ root: i.root, rel: i.rel }, cache).catch(() => null);
          if (cur && !cur.dir) { await toTrash(cur, crypto.randomBytes(6).toString('hex'), 'edit'); gone(cur); }
          out.push(await fromTrash(i, cache, true).catch(() => fromTrash(i, cache)));
        } else if (i.kind === 'moved') continue; // (a move to another drive: its copy is in place; the original stays in RECENTLY DELETED)
        else out.push(await fromTrash(i, cache));
      }
      if (out.length) notify(`PHONE UNDID A CHANGE · ${plural(out.length, these)} BACK`);
      return { count: out.length, items: out };
    }),
    // RECENTLY DELETED (newest first), with how many days are left before the Recycle Bin
    filesTrashList: async () => {
      const m = await trashLoad();
      const items = [...m.values()].sort((a, b) => b.at - a.at).slice(0, 200).map((i) => ({ id: i.id, root: i.root, rel: i.rel, name: i.name, dir: !!i.dir, size: i.size, at: i.at, kind: i.kind,
        days: Math.max(0, Math.ceil((i.at + KEEP_MS - now()) / 864e5)) }));
      return { items, total: m.size };
    },
    filesRestore: (ids) => serial(async () => {
      if (!Array.isArray(ids) || !ids.length || ids.length > BATCH_MAX || ids.some((id) => typeof id !== 'string' || !ID.test(id))) throw new Error('pick something in RECENTLY DELETED');
      const m = await trashLoad(), cache = hidCache(), out = [], fails = [];
      for (const id of ids) {
        const i = m.get(id);
        if (!i) { fails.push('already put back'); continue; }
        try { out.push(await fromTrash(i, cache)); } catch (e) { fails.push(`${i.name}: ${plainErr(e).message}`); }
      }
      if (!out.length) throw new Error(fails[0] || 'nothing was put back');
      notify(`PHONE PUT BACK ${plural(out.length, out)} FROM RECENTLY DELETED`);
      return { count: out.length, items: out, fails };
    }),
    // RENAME: one item, never over another; the ending stays unless a new one is typed
    filesRename: (it, typed) => serial(async () => {
      const x = await item(it, hidCache());
      let t = String(typed ?? '').trim();
      const oldExt = x.dir ? '' : path.extname(x.name);
      // (the ending was left off: keep it. "Mix 2.0" has no real ending, so it stays "Mix 2.0.mp3")
      if (t && oldExt && !/^\.[a-z][a-z0-9]{0,7}$/i.test(path.extname(t))) t += oldExt;
      const name = newName(t, x.dir ? 'folder' : 'file');
      if (name === x.name) return { root: x.root, rel: x.rel, name, same: true };
      const dir = path.dirname(x.real), dest = path.join(dir, name);
      if (lower(name) === lower(x.name)) {
        // (only the capitals change: through a hidden temporary name, as Windows sees both as the same name)
        const tmp = path.join(dir, `.hs-rename-${crypto.randomBytes(4).toString('hex')}`);
        await fsp.rename(x.real, tmp);
        try { await fsp.rename(tmp, dest); } catch (e) { await fsp.rename(tmp, x.real).catch(() => {}); throw e; }
      } else if (!(await moveTo(x.real, dest, x.dir))) throw new Error(`there is already something called ${name} there`);
      const rel = files.relOf(x.root, dest);
      files.moved?.(x.root, x.rel, x.root, rel); content?.moved?.(x.root, x.rel, x.root, rel);
      notify(`PHONE RENAMED ${x.name} → ${name}`);
      return { root: x.root, rel, name };
    }),
    filesNewFolder: (root, rel, typed) => serial(async () => {
      const f = await folder(root, rel, hidCache());
      const name = newName(typed, 'New folder');
      let dest = null;
      for (let n = 1; n < 1000 && !dest; n++) { const d = path.join(f.real, nth(name, n, true)); try { await fsp.mkdir(d); dest = d; } catch (e) { if (e.code !== 'EEXIST') throw e; } }
      if (!dest) throw new Error('too many folders with that name');
      files.added?.(root, dest, 0, true);
      notify(`PHONE MADE A FOLDER · ${where(root, files.relOf(root, dest))}`);
      return { root, rel: files.relOf(root, dest), name: path.basename(dest) };
    }),
    // MOVE / COPY into a folder inside the FILES folders. Quick ones answer straight away ({ done }); many items, big
    // copies and moves to another drive become a JOBS entry ({ job })
    filesTransfer: (mode, items, destRoot, destRel) => serial(async () => {
      if (mode !== 'move' && mode !== 'copy') throw new Error('not available from the phone');
      const cache = hidCache(), xs = [];
      for (const it of list(items)) xs.push(await item(it, cache));
      const dest = await folder(destRoot, destRel, cache);
      const top = outer(xs);
      for (const x of top) {
        if (x.dir && (dest.real === x.real || lower(dest.real).startsWith(lower(x.real) + path.sep))) throw new Error(`${x.name} can't go inside itself`);
        if (mode === 'move' && lower(path.dirname(x.real)) === lower(dest.real)) throw new Error(`${x.name} is already in that folder`);
      }
      let total = 0;
      for (const x of top) {
        const copying = mode === 'copy' || x.dev !== dest.dev;
        if (!copying) continue;
        if (!x.dir) { total += x.size; continue; }
        const m = await measure(x.real);
        // (a move to another drive is a copy: what a copy leaves out would be left behind, so such a folder stays put)
        if (mode === 'move' && m.skipped) throw new Error(`${x.name} has hidden, linked or password-like items in it: move it on the laptop`);
        total += m.bytes;
      }
      if (total) roomFor(dest.real, total);
      const title = `${mode === 'move' ? 'MOVE' : 'COPY'} · ${top.length === 1 ? top[0].name : `${top.length} items`} → ${where(dest.root, dest.rel)}`;
      if (jobs && (top.length > JOB_ITEMS || total > JOB_BYTES)) {
        // (the space is looked at again when the job starts: another copy may have run first)
        const job = jobs.add('files', 'disk', title, (j) => { j.real = true; j.total = total; if (total) roomFor(dest.real, total); return transfer(j, mode, top, dest); });
        return { job };
      }
      const r = await transfer({ cancelled: false, total: 0 }, mode, top, dest);
      return { done: r };
    }),
    // ZIP: the picked files and folders into one new .zip next to the first one (a JOBS entry). Hidden things, links and
    // password-like files are left out, like everywhere else
    filesZip: (items) => serial(async () => {
      if (!jobs) throw new Error('not available from the phone');
      const cache = hidCache(), xs = [];
      for (const it of list(items)) xs.push(await item(it, cache));
      const top = outer(xs), dir = path.dirname(top[0].real), root = top[0].root;
      const entries = [], used = new Set(); let total = 0, skipped = 0;
      for (const x of top) {
        // (two picked items with the same name from different folders: the second is "name (2)" inside the zip)
        let zname = x.name; for (let n = 2; used.has(zname.toLowerCase()); n++) zname = nth(x.name, n, x.dir);
        used.add(zname.toLowerCase());
        if (!x.dir) { entries.push({ name: zname, file: x.real, size: x.size, mtime: x.st.mtimeMs }); total += x.size; continue; }
        entries.push({ name: `${zname}/`, dir: true, mtime: x.st.mtimeMs });
        const stack = [[x.real, zname]];
        while (stack.length) {
          const [d, zn] = stack.pop();
          let ents; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { skipped++; continue; }
          for (const e of ents) {
            if (SKIP.test(e.name) || e.isSymbolicLink() || (!e.isDirectory() && SECRET(e.name))) { skipped++; continue; }
            const p = path.join(d, e.name), n = `${zn}/${e.name}`;
            if (e.isDirectory()) { entries.push({ name: `${n}/`, dir: true }); stack.push([p, n]); continue; }
            if (!e.isFile()) continue;
            let st; try { st = await fsp.stat(p); } catch { continue; }
            entries.push({ name: n, file: p, size: st.size, mtime: st.mtimeMs }); total += st.size;
          }
          if (entries.length > 20000) throw new Error('too many files for one zip (the most is 20,000)');
        }
      }
      if (total > zipKit.MAX_BYTES) throw new Error('too big for one zip (the most is about 4 GB)');
      roomFor(dir, total);
      const parent = path.basename(dir);
      const name = cleanName(top.length === 1 ? `${top[0].dir ? top[0].name : stemExt(top[0].name, false)[0]}.zip` : `${parent} (${top.length} items).zip`, 'files.zip');
      const job = jobs.add('files', 'disk', `ZIP · ${name}`, async (j) => {
        roomFor(dir, total);
        const part = path.join(dir, `.hs-zip-${crypto.randomBytes(4).toString('hex')}.part`);
        const fh = await fsp.open(part, 'wx');
        try {
          await zipKit.writeZip(fh, entries, { tick: (b) => jobs.progress(j, total ? b / total : null, `${mb(b)} of ${mb(total)}`), stop: () => j.cancelled });
          await fh.close();
          const dest = await moveFree(part, dir, name, false);
          const size = (await fsp.stat(dest)).size, rel = files.relOf(root, dest);
          files.added?.(root, dest, size);
          notify(`PHONE MADE A ZIP · ${path.basename(dest)} (${entries.filter((e) => !e.dir).length} FILES)`);
          return { root, rel, name: path.basename(dest), size, note: `${entries.filter((e) => !e.dir).length} files · ${mb(size)}${skipped ? ` · ${skipped} hidden or private left out` : ''}` };
        } finally { await fh.close().catch(() => {}); await fsp.unlink(part).catch(() => {}); }
      });
      return { job };
    }),
    // UNZIP: a .zip into a new folder next to it, named after it (a JOBS entry). Never over anything, nothing outside it
    filesUnzip: (it) => serial(async () => {
      if (!jobs) throw new Error('not available from the phone');
      const x = await item(it, hidCache());
      if (x.dir || !/\.zip$/i.test(x.name)) throw new Error('only .zip files can be unzipped');
      const toc = await zipKit.readZip(x.real);
      const dir = path.dirname(x.real);
      roomFor(dir, toc.total);
      let zone = null; try { zone = fs.readFileSync(`${x.real}:Zone.Identifier`, 'utf8'); } catch {}
      const job = jobs.add('files', 'disk', `UNZIP · ${x.name}`, async (j) => {
        roomFor(dir, toc.total);
        const stem = stemExt(x.name, false)[0];
        let dest = null;
        for (let n = 1; n < 1000 && !dest; n++) { const d = path.join(dir, nth(cleanName(stem, 'unzipped'), n, true)); try { await fsp.mkdir(d); dest = d; } catch (e) { if (e.code !== 'EEXIST') throw e; } }
        if (!dest) throw new Error('too many folders with that name');
        let r;
        // (stopped or failed: only the brand-new folder this job made is taken away again)
        try { r = await zipKit.extract(x.real, toc.entries, dest, { clean: cleanName, zone, tick: (b) => jobs.progress(j, toc.total ? b / toc.total : null, `${mb(b)} of ${mb(toc.total)}`), stop: () => j.cancelled }); }
        catch (e) { await fsp.rm(dest, { recursive: true, force: true }).catch(() => {}); throw plainErr(e); }
        const rel = files.relOf(x.root, dest);
        try { files.added?.(x.root, dest, 0, true); files.refresh?.(); notify(`PHONE UNZIPPED ${x.name} · ${r.made} FILES`); } catch {}
        return { root: x.root, rel, name: path.basename(dest), dir: true, note: `${r.made} files${r.skipped ? ` · ${r.skipped} unsafe names left out` : ''}` };
      });
      return { job };
    }),
    // EDIT: open a text file for the editor (its size and date come back with the save)
    filesTextOpen: async (it) => {
      const x = await textFile(it, hidCache());
      const d = decode(await fsp.readFile(x.real));
      return { root: x.root, rel: x.rel, name: x.name, text: d.text.replace(/\r\n/g, '\n'), size: x.st.size, mtime: x.st.mtimeMs };
    },
    filesTrashSweep: () => serial(sweep),
  };

  // EDIT: save (through its own door, /files/text, as 1 MB of text is too much for a normal call). Saved only if the file
  // is unchanged since it was opened; else the phone's text is kept next to it as "name (phone copy)". The old version
  // goes into the phone-trash, so the save can be undone.
  async function textSave(it, text, was, op) {
    if (typeof op !== 'string' || !/^[\w.:-]{6,100}$/.test(op)) op = null;
    if (op && recent.has(op)) return recent.get(op);
    const r = serial(async () => {
      if (typeof text !== 'string') throw new Error('nothing to save');
      const x = await textFile(it, hidCache());
      const cur = decode(await fsp.readFile(x.real)); // (still plain UTF-8: its line endings and BOM are kept)
      let t = text.replace(/\r\n/g, '\n');
      if (cur.crlf) t = t.replace(/\n/g, '\r\n');
      const buf = Buffer.concat([cur.bom ? Buffer.from([0xef, 0xbb, 0xbf]) : Buffer.alloc(0), Buffer.from(t, 'utf8')]);
      if (buf.length > TEXT_MAX) throw new Error('too big to save from the phone (the most is 1 MB)');
      const st = await fsp.stat(x.real);
      const same = was && +was.size === st.size && Math.abs(+was.mtime - st.mtimeMs) < 1;
      if (same && buf.equals(await fsp.readFile(x.real))) return { root: x.root, rel: x.rel, name: x.name, size: st.size, mtime: st.mtimeMs, unchanged: true };
      // the new text into a hidden working file next to it first
      const dir = path.dirname(x.real), part = path.join(dir, `.hs-edit-${crypto.randomBytes(4).toString('hex')}.part`);
      await fsp.writeFile(part, buf, { flag: 'wx' });
      try {
        if (!same) {
          // changed on the laptop since the phone opened it: keep both
          const [s, e] = stemExt(x.name, false);
          const dest = await moveFree(part, dir, `${s} (phone copy)${e}`, false);
          const rel = files.relOf(x.root, dest);
          files.added?.(x.root, dest, buf.length); content?.touched?.(x.root, rel);
          notify(`PHONE SAVED A COPY · ${path.basename(dest)} (${x.name} HAD CHANGED ON THE LAPTOP)`);
          return { conflict: true, root: x.root, rel, name: path.basename(dest) };
        }
        const batch = crypto.randomBytes(6).toString('hex');
        const old = await toTrash(x, batch, 'edit');
        let placed;
        // (if the new text can't be put in place, the old file goes straight back: the name is never left empty)
        try { placed = await moveTo(part, x.real, false); } catch (e) { await fromTrash(old, hidCache(), true).catch(() => {}); throw e; }
        if (!placed) {
          // (something took the name in between: the old one goes back, the new text is kept next to it)
          await fromTrash(old, hidCache(), true).catch(() => {});
          const [s, e] = stemExt(x.name, false);
          const dest = await moveFree(part, dir, `${s} (phone copy)${e}`, false);
          return { conflict: true, root: x.root, rel: files.relOf(x.root, dest), name: path.basename(dest) };
        }
        const st2 = await fsp.stat(x.real);
        content?.touched?.(x.root, x.rel);
        notify(`PHONE EDITED ${x.name} · OLD VERSION IN RECENTLY DELETED`);
        return { root: x.root, rel: x.rel, name: x.name, size: st2.size, mtime: st2.mtimeMs, batch };
      } finally { await fsp.unlink(part).catch(() => {}); }
    });
    // (kept from the moment it starts: a retry sent while the first is still saving waits for the same answer)
    if (op) { recent.set(op, r); r.catch(() => recent.delete(op)); while (recent.size > 50) recent.delete(recent.keys().next().value); }
    try { return await r; } catch (e) { throw plainErr(e); }
  }
  // every answer to the phone: plain words, never the laptop's folder names
  for (const k of Object.keys(api)) { const f = api[k]; api[k] = async (...a) => { try { return await f(...a); } catch (e) { throw plainErr(e); } }; }

  let sweepT = null;
  function start(first = 120e3) {
    if (sweepT) return;
    const run = () => serial(sweep).catch(() => {});
    const t = setTimeout(run, first); t.unref?.();
    sweepT = setInterval(run, 6 * 3600e3); sweepT.unref?.();
  }
  function stop() { clearInterval(sweepT); sweepT = null; }
  return { api, textSave, start, stop, sweep, TEXT_MAX, _trash: trashLoad, _reset: () => { TR = null; } };
};
module.exports.hiddenWin = hiddenWin;
module.exports.TRASH = TRASH;
