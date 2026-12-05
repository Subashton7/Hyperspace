// SEARCH INSIDE FILES for the phone (2026-12-01, "laptop power" round 2): the words inside documents, not just names.
//   files   .txt .md .csv .docx .pdf (text layer) inside the FILES folders only (src/phone-files.js: the same fencing,
//           hidden and system files skipped), read in the background by src/content-worker.js into an index
//   notes   the everyday NOTES pages (never the journal, dated or private ones), searched straight from memory at the
//           moment of asking: note text is never written into the index file
// Files whose NAME suggests secrets (passwords, bank, tax, wallet, seed, recovery codes…) are never read at all.
// The reader runs as its own process (killed past 400 MB or 30 s a file), so a bad document can't harm the app.
// The index lives in the laptop's settings folder (phone-content.idx: name, size, date and up to 200,000 characters
// of text per file), ENCRYPTED with Windows' own per-user protection when main.js hands over seal / unseal; it can
// always be rebuilt, so there is no backup copy. It keeps up as files change (a folder watcher, and the FILES walk
// every 10 minutes) and pauses while the laptop is on battery, busy, or running a CONVERT job: nothing is read then.
// Kept apart from main.js so it can be tested without Electron (scripts/test-phone-content.js).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn, fork } = require('child_process');
const { SKIP } = require('./phone-files');

const CONTENT = /\.(txt|md|csv|docx|pdf)$/i;
// names that suggest secrets: never read into the index, never found by their words
const SENSITIVE = /(?<![a-z])(pass(word|wd|code|phrase)?s?|passwd|pins?|bank(ing)?|tax(es)?|w-?2|1099|wallet|seed(phrase)?|mnemonic|secrets?|recovery|backup.?codes?|2fa|mfa|ssn|social.?security|credentials?|logins?|account.?numbers?|private.?keys?)(?![a-z])/i;
const SIZE_MAX = { '.txt': 20 * 1024 ** 2, '.md': 20 * 1024 ** 2, '.csv': 50 * 1024 ** 2, '.docx': 40 * 1024 ** 2, '.pdf': 60 * 1024 ** 2 };
const TOTAL_MAX = 12e6; // characters kept in all; past this, more files wait
const FILES_MAX = 20000;
const FILE_TIME = 30e3; // one file may take this long to read, then the reader is stopped and the file skipped
const MEM_MAX = 400 * 1024 ** 2; // the reader process is stopped if it grows past this
const GAP = 150; // a short rest between files, so the indexer never takes a whole CPU core
const IDLE_STOP = 60e3; // the reader process is closed after this long with nothing to do
const SAVE_AFTER = 5 * 60e3; // the index file is written at most this often while reading (and when a run finishes)

// a phone search → lower-case words (up to 8)
const wordsOf = (q) => String(q || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 2).slice(0, 8);

// a short piece of text around the first match, with where each word sits in it: the phone escapes the text itself
// and only then marks those places, so nothing from a document can ever become part of the page
function snippet(text, words, width = 70, lowText = null) {
  const low = lowText || text.toLowerCase();
  let at = -1;
  for (const w of words) { const i = low.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; }
  if (at < 0) return null;
  let a = Math.max(0, at - width), b = Math.min(text.length, at + width * 2);
  // (start and end on a word edge where there is one nearby)
  if (a > 0) { const s = text.lastIndexOf(' ', a + 12); if (s > a - 20 && s >= 0) a = s + 1; }
  if (b < text.length) { const s = text.indexOf(' ', b - 12); if (s > 0 && s < b + 20) b = s; }
  const raw = text.slice(a, b);
  const snip = (a > 0 ? '… ' : '') + raw.replace(/\s+/g, ' ') + (b < text.length ? ' …' : '');
  const lowSnip = snip.toLowerCase(), hits = [];
  for (const w of words) for (let i = lowSnip.indexOf(w); i >= 0 && hits.length < 24; i = lowSnip.indexOf(w, i + w.length)) hits.push([i, w.length]);
  hits.sort((x, y) => x[0] - y[0]);
  // (overlapping marks merged)
  const merged = [];
  for (const h of hits) { const l = merged[merged.length - 1]; if (l && h[0] <= l[0] + l[1]) l[1] = Math.max(l[1], h[0] + h[1] - l[0]); else merged.push([...h]); }
  return { snip, hits: merged };
}

// the reader as a plain Node child process (tests, and anywhere without Electron). main.js passes an Electron utility
// process instead. Either way: { pid, send(m), onMessage(fn), onExit(fn), kill() }
function forkReader(file) {
  const c = fork(file, [], { execArgv: ['--max-old-space-size=192'], stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true, serialization: 'json' });
  return { get pid() { return c.pid; }, send: (m) => c.send(m), onMessage: (f) => c.on('message', f), onExit: (f) => { c.on('exit', f); c.on('error', f); }, kill: () => { try { c.kill(); } catch {} } };
}

module.exports = function phoneContent({ files, cacheFile, notes = () => null, paused = () => '', watch = true, hiddenList = listHidden, workerFile = path.join(__dirname, 'content-worker.js'),
  startReader = forkReader, memOf = () => 0, seal = (s) => Buffer.from(s, 'utf8'), unseal = (b) => b.toString('utf8'), log = () => {} } = {}) {
  // (inside the packed app the reader and pdf.js sit outside app.asar)
  workerFile = workerFile.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  const IX = new Map(); // "root|rel" → { root, rel, name, size, mtime, text } (+ low: the lower-case text, kept in memory only)
  const st = { queue: [], queued: new Set(), total: 0, running: false, started: false, pause: '', done: 0, failed: new Map(), hidden: new Map(), watchers: [], lastWalk: 0, ready: false, walking: null };
  let dirty = false, saveT = null;

  // ---------- the index file (sealed; rebuildable, so a damaged one is simply started over) ----------
  function load() {
    let d = null;
    try { d = JSON.parse(unseal(fs.readFileSync(cacheFile))); } catch { d = null; }
    if (!d || !Array.isArray(d.items)) return;
    for (const it of d.items) {
      if (!it || typeof it.text !== 'string' || typeof it.root !== 'string' || typeof it.rel !== 'string' || typeof it.name !== 'string') continue;
      if (SENSITIVE.test(it.name)) continue;
      IX.set(`${it.root}|${it.rel}`, { root: it.root, rel: it.rel, name: it.name, size: it.size, mtime: it.mtime, text: it.text }); st.total += it.text.length;
    }
    for (const [k, v] of Object.entries(d.failed || {})) st.failed.set(k, v);
  }
  function save() {
    clearTimeout(saveT); saveT = null;
    if (!cacheFile || !dirty) return;
    dirty = false;
    try {
      const items = [...IX.values()].map(({ root, rel, name, size, mtime, text }) => ({ root, rel, name, size, mtime, text }));
      const sealed = seal(JSON.stringify({ v: 2, items, failed: Object.fromEntries(st.failed) }));
      if (!sealed) return; // (no way to seal it right now: not written at all)
      const tmp = `${cacheFile}.tmp`;
      fs.writeFileSync(tmp, sealed);
      fs.renameSync(tmp, cacheFile);
    } catch (e) { log(`content index save: ${e.message}`); }
  }
  const saveSoon = () => { dirty = true; if (!saveT) { saveT = setTimeout(save, SAVE_AFTER); saveT.unref?.(); } };
  const drop = (k) => { const it = IX.get(k); if (it) { st.total -= it.text.length; IX.delete(k); dirty = true; } };

  // ---------- which files: from the FILES walk (same folders, same skips), minus hidden / system / secret ones ----------
  const sizeOk = (name, size) => { const ext = path.extname(name).toLowerCase(); return CONTENT.test(name) && size > 0 && size <= (SIZE_MAX[ext] || 0); };
  const isHidden = (root, rel) => {
    const h = st.hidden.get(root); if (!h) return true; // (not checked yet: treated as hidden)
    // Linux / Mac: a name starting with a dot is hidden (that is the whole mark there)
    if (process.platform !== 'win32' && rel.split('/').some((x) => x.startsWith('.'))) return true;
    if (!h.size) return false;
    const ps = rel.toLowerCase().split('/'); for (let i = 1; i <= ps.length; i++) if (h.has(ps.slice(0, i).join('/'))) return true;
    return false;
  };
  const allowed = (root, rel, name, size) => sizeOk(name, size) && !SENSITIVE.test(name) && !isHidden(root, rel);
  // every folder's hidden list, fresh; false if any of them couldn't be made (then nothing new is read this run)
  async function refreshHidden() {
    let ok = true;
    for (const r of files.roots()) {
      let base; try { base = files.resolve(r.id, ''); } catch { st.hidden.set(r.id, new Set()); continue; } // (folder missing: nothing in it)
      const set = await hiddenList(base);
      if (set) st.hidden.set(r.id, set); else ok = false;
    }
    return ok;
  }
  // bring the index in line with the folders: new or changed files queued, gone ones dropped. Skipped while paused.
  function reconcile() { return st.walking || (st.walking = reconcileNow().finally(() => { st.walking = null; })); }
  async function reconcileNow() {
    const why = paused();
    if (why) { st.pause = why; return; }
    await files.walkNow();
    if (!(await refreshHidden())) { log('content index: the hidden-files check did not finish, trying again later'); return; }
    const want = new Map();
    for (const it of files._index().items) {
      if (it.dir || !allowed(it.root, it.rel, it.name, it.size)) continue;
      want.set(`${it.root}|${it.rel}`, it);
    }
    for (const k of [...IX.keys()]) if (!want.has(k)) drop(k);
    for (const [k, it] of want) {
      const have = IX.get(k), bad = st.failed.get(k);
      if (have && have.size === it.size && have.mtime === it.mtime) continue;
      if (bad && bad.size === it.size && bad.mtime === it.mtime) continue; // (couldn't be read last time: not again until it changes)
      enqueue(it.root, it.rel);
    }
    for (const k of st.failed.keys()) if (!want.has(k)) st.failed.delete(k);
    if (dirty) saveSoon();
    st.lastWalk = Date.now(); st.ready = true;
    startWatch();
    pump();
  }
  function enqueue(root, rel) {
    const k = `${root}|${rel}`;
    if (st.queued.has(k)) return;
    st.queued.add(k); st.queue.push({ root, rel });
  }

  // ---------- the reader process ----------
  let reader = null, idleT = null, seq = 0;
  const waiting = new Map(); // id → finish(answer)
  function getReader() {
    clearTimeout(idleT);
    if (reader) return reader;
    const r = startReader(workerFile);
    reader = r;
    r.onMessage((m) => { if (reader !== r || !m) return; const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w(m); } });
    r.onExit(() => {
      if (reader !== r) return; // (an older reader that was already replaced)
      reader = null;
      for (const [id, w] of waiting) { waiting.delete(id); w({ id, error: 'the reader stopped' }); }
    });
    return r;
  }
  function stopReader() { clearTimeout(idleT); if (reader) { const r = reader; reader = null; for (const [id, w] of waiting) { waiting.delete(id); w({ id, error: 'the reader stopped' }); } r.kill(); } }
  function read(real, ext) {
    const r = getReader(), id = ++seq;
    return new Promise((ok) => {
      let watchT = null;
      const end = (m) => { clearTimeout(t); clearInterval(watchT); ok(m); };
      const fail = (why) => { if (waiting.has(id)) { waiting.delete(id); end({ id, error: why }); if (reader === r) stopReader(); } };
      const t = setTimeout(() => fail('took too long'), FILE_TIME);
      // (a file that unpacks into something huge: the reader is stopped before it eats the laptop's memory)
      watchT = setInterval(() => { try { if (memOf(r.pid) > MEM_MAX) fail('too big to read'); } catch {} }, 1000);
      waiting.set(id, end);
      try { r.send({ id, file: real, ext }); } catch { fail('the reader stopped'); }
    });
  }

  // one file at a time, with a rest between; stops while paused (battery, busy, a CONVERT job)
  async function pump() {
    if (st.running || !st.started) return;
    st.running = true;
    try {
      while (st.queue.length && st.started) {
        const why = paused();
        st.pause = why || '';
        if (why) { stopReader(); await new Promise((r) => setTimeout(r, 30e3)); continue; }
        const { root, rel } = st.queue.shift(), k = `${root}|${rel}`;
        st.queued.delete(k);
        let real, s;
        try { real = files.resolve(root, rel); s = await fsp.stat(real); } catch { drop(k); continue; }
        if (!s.isFile() || !allowed(root, rel, path.basename(real), s.size)) { drop(k); continue; }
        const have = IX.get(k);
        if (have && have.size === s.size && have.mtime === s.mtimeMs) continue;
        if (!have && (IX.size >= FILES_MAX || st.total >= TOTAL_MAX)) continue; // (full: waits for room)
        const m = await read(real, path.extname(real).toLowerCase());
        if (m.error) { st.failed.set(k, { size: s.size, mtime: s.mtimeMs, why: m.error }); dirty = true; log(`content index: skipped one file (${m.error})`); }
        else {
          if (have) st.total -= have.text.length;
          const text = String(m.text || '');
          IX.set(k, { root, rel, name: path.basename(real), size: s.size, mtime: s.mtimeMs, text });
          st.total += text.length; st.failed.delete(k); st.done++; dirty = true;
        }
        if (dirty) saveSoon();
        await new Promise((r) => setTimeout(r, GAP));
      }
    } finally {
      st.running = false;
      if (!st.queue.length) st.pause = '';
      clearTimeout(idleT); idleT = setTimeout(stopReader, IDLE_STOP); idleT.unref?.();
      if (dirty && !st.queue.length) save(); // (a run finished: written once, now)
    }
  }

  // ---------- keeping up: a watcher per folder (debounced), plus the FILES walk every 10 minutes ----------
  const changed = new Map(); let changeT = null;
  function onChange(root, rel) {
    if (!rel) return;
    const r = String(rel).split(path.sep).join('/');
    if (r.split('/').some((p) => SKIP.test(p))) return;
    if (!CONTENT.test(r)) return;
    changed.set(`${root}|${r}`, { root, rel: r });
    clearTimeout(changeT);
    changeT = setTimeout(() => {
      const list = [...changed.values()]; changed.clear();
      for (const c of list) enqueue(c.root, c.rel);
      pump();
    }, 5000);
  }
  function startWatch() {
    if (!watch || st.watchers.length || !st.started) return;
    for (const r of files.roots()) {
      try {
        const base = files.resolve(r.id, '');
        const w = fs.watch(base, { recursive: true, persistent: false }, (ev, name) => { if (name) onChange(r.id, String(name)); });
        w.on('error', () => {});
        st.watchers.push(w);
      } catch {}
    }
  }
  let walkT = null;

  const api = {
    // the phone's search: files whose text (or name) has every word, plus everyday NOTES pages
    filesFind: async (q) => {
      const words = wordsOf(q);
      if (!words.length) return { items: [], notes: [], status: api._status() };
      if (!st.started) start(0);
      const hits = [];
      // (only once this run has checked which files are hidden: a saved index is never searched blind)
      if (st.ready) for (const it of IX.values()) {
        if (!it.low) it.low = it.text.toLowerCase();
        const name = it.name.toLowerCase();
        if (!words.every((w) => it.low.includes(w) || name.includes(w))) continue;
        if (SENSITIVE.test(it.name) || isHidden(it.root, it.rel)) continue;
        let score = 0; for (const w of words) { let n = 0; for (let i = it.low.indexOf(w); i >= 0 && n < 50; i = it.low.indexOf(w, i + w.length)) n++; score += n; if (name.includes(w)) score += 20; }
        hits.push({ it, score });
      }
      hits.sort((a, b) => b.score - a.score || b.it.mtime - a.it.mtime);
      const items = [];
      for (const { it } of hits) {
        if (items.length >= 60) break;
        try { files.resolve(it.root, it.rel); } catch { continue; } // (still inside the folders, still there)
        const sn = snippet(it.text, words, 70, it.low) || { snip: it.text.slice(0, 140).replace(/\s+/g, ' '), hits: [] };
        items.push({ root: it.root, rel: it.rel, name: it.name, size: it.size, mtime: it.mtime, kind: files.kindOf(it.name), snip: sn.snip, hits: sn.hits });
      }
      // NOTES: everyday pages only (main.js hands over just those), read from memory, never saved here
      const nl = [];
      let notesNote = '';
      try {
        const list = notes();
        if (list === null) notesNote = 'locked';
        for (const n of list || []) {
          const body = String(n.body || ''), title = String(n.title || ''), low = `${title}\n${body}`.toLowerCase();
          if (!words.every((w) => low.includes(w))) continue;
          const sn = snippet(body, words) || snippet(title, words) || { snip: body.slice(0, 140), hits: [] };
          nl.push({ id: n.id, title, notebook: n.notebook || '', updated: n.updated || '', snip: sn.snip, hits: sn.hits });
          if (nl.length >= 30) break;
        }
      } catch {}
      return { items, more: hits.length > items.length, notes: nl, notesNote, status: api._status() };
    },
    _status: () => ({ files: IX.size, waiting: st.queue.length, paused: st.pause, ready: st.ready, full: IX.size >= FILES_MAX || st.total >= TOTAL_MAX }),
  };

  function start(delay = 0) {
    if (st.started) return;
    st.started = true;
    load();
    const t = setTimeout(() => {
      if (!st.started) return;
      reconcile().catch((e) => log(`content index: ${e.message}`));
      walkT = setInterval(() => reconcile().catch(() => {}), 10 * 60e3);
      walkT.unref?.();
    }, delay);
    t.unref?.();
  }
  function stop() {
    st.started = false;
    clearInterval(walkT); clearTimeout(changeT);
    for (const w of st.watchers) { try { w.close(); } catch {} }
    st.watchers = [];
    stopReader();
    save();
  }
  // FILE MANAGEMENT from the phone (src/phone-manage.js): a deleted item (and everything inside it) leaves the index at
  // once; a moved or renamed one keeps its text under its new place (unless its new name or kind may not be read);
  // an edited one is read again
  const under = (it, root, rel) => it.root === root && (it.rel === rel || it.rel.startsWith(`${rel}/`));
  function forget(root, rel) {
    if (!rel) return;
    for (const [k, it] of [...IX]) if (under(it, root, rel)) drop(k);
    for (const k of [...st.failed.keys()]) { const i = k.indexOf('|'); if (under({ root: k.slice(0, i), rel: k.slice(i + 1) }, root, rel)) { st.failed.delete(k); dirty = true; } }
    if (dirty) saveSoon();
  }
  function moved(root, rel, root2, rel2) {
    if (!rel || !rel2) return;
    for (const [k, it] of [...IX]) {
      if (!under(it, root, rel)) continue;
      drop(k);
      const n = { ...it, root: root2, rel: rel2 + it.rel.slice(rel.length) };
      n.name = n.rel.split('/').pop();
      if (!allowed(n.root, n.rel, n.name, n.size)) continue;
      IX.set(`${n.root}|${n.rel}`, n); st.total += n.text.length;
    }
    if (dirty) saveSoon();
  }
  function touched(root, rel) { if (!st.started || !CONTENT.test(rel)) return; enqueue(root, rel); pump(); }
  return { api, start, stop, reconcile, save, forget, moved, touched, _ix: IX, _st: st, pump };
};

// the hidden or system files and folders under a folder (Node can't see those marks): one quiet "dir" per folder,
// read as UTF-16 so any name comes through. Paths come back relative, lower-case, with "/".
// null when the check didn't finish (couldn't start, took over a minute, or listed too much): the caller then
// reads nothing new, rather than risk reading a hidden file.
function listHidden(base) {
  if (process.platform !== 'win32') return Promise.resolve(new Set());
  const one = (attr) => new Promise((ok) => {
    let p;
    // (the folder is the working folder, never part of cmd's command line: a name with & in it can't run anything)
    try { p = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/u', '/c', 'dir', '/s', '/b', `/a:${attr}`], { cwd: base, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ok(null); }
    const out = []; let len = 0, bad = false;
    p.stdout.on('data', (d) => { len += d.length; if (len < 32 * 1024 ** 2) out.push(d); else if (!bad) { bad = true; try { p.kill(); } catch {} } });
    const t = setTimeout(() => { bad = true; try { p.kill(); } catch {} }, 60e3);
    p.on('error', () => { clearTimeout(t); ok(null); });
    // (exit code 1 = nothing hidden there: fine)
    p.on('close', () => { clearTimeout(t); ok(bad ? null : Buffer.concat(out).toString('utf16le').split(/\r?\n/).filter(Boolean)); });
  });
  return Promise.all([one('h'), one('s')]).then(([h, s]) => {
    if (!h || !s) return null;
    const set = new Set(), pre = base.toLowerCase().replace(/[\\/]+$/, '') + path.sep;
    for (const line of [...h, ...s]) { const l = line.trim().toLowerCase(); if (l.startsWith(pre)) set.add(l.slice(pre.length).split(path.sep).join('/')); }
    return set;
  });
}
module.exports.snippet = snippet;
module.exports.wordsOf = wordsOf;
module.exports.listHidden = listHidden;
module.exports.SENSITIVE = SENSITIVE;
