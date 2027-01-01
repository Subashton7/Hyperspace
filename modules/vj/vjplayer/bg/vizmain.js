'use strict';
/* vizmain.js: VJ VISUALIZER, main-process side. One channel `vj:viz` (cmd, ...args) + events on `vj:vizev`.
   The rule for incoming videos: the window sends every video path it knows ("want"); anything not analysed yet joins a queue
   that runs ONE ffmpeg at a time at below-normal priority. Missing files (drive unplugged) are skipped and retried later.
   Data lives in Documents\VJ Player\Visualizer (VJ_VIZ_DIR overrides): <key>.json per video + settings.json + edits.json. */
const fs = require('fs'), path = require('path');
const A = require('./vizanalyze.js');

let dir = A.defaultDir(), queue = [], busy = null, wcs = new Set(), paused = false;
const status = new Map();  // src -> { st: 'queued'|'working'|'missing'|'broken'|'done', pct, err, at }
const RETRY_MS = 5 * 60 * 1000;

function send(ev, data) { for (const wc of wcs) { try { if (!wc.isDestroyed()) wc.send('vj:vizev', ev, data); } catch (e) {} } }
function readJson(name, dflt) { try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch (e) { return dflt; } }
function writeJson(name, obj) { fs.mkdirSync(dir, { recursive: true }); const p = path.join(dir, name); fs.writeFileSync(p + '.tmp', JSON.stringify(obj, null, 1)); fs.renameSync(p + '.tmp', p); return true; }
function queueInfo() { return { busy: busy ? { src: busy, pct: (status.get(busy) || {}).pct || 0 } : null, waiting: queue.length, paused }; }

function want(srcs) {
  let added = 0; const now = Date.now();
  for (const src of srcs || []) {
    if (!src || typeof src !== 'string' || src === busy || queue.includes(src)) continue;
    const st = status.get(src);
    if (st && st.st === 'done') continue;
    if (st && (st.st === 'missing' || st.st === 'broken') && now - st.at < RETRY_MS) continue;
    if (A.readCached(dir, src)) { status.set(src, { st: 'done', at: now }); continue; }
    status.set(src, { st: 'queued', at: now }); queue.push(src); added++;
  }
  if (added) send('queue', queueInfo());
  pump();
  return added;
}

async function pump() {
  if (busy || paused || !queue.length) return;
  busy = queue.shift();
  const src = busy; status.set(src, { st: 'working', pct: 0, at: Date.now() }); send('queue', queueInfo());
  let lastSent = 0;
  let r;
  try {
    r = await A.analyze(src, { dir, onPct: (p) => { const s = status.get(src); if (s) s.pct = p; const t = Date.now(); if (t - lastSent > 500) { lastSent = t; send('progress', { src, pct: p }); } } });
  } catch (e) { r = { ok: false, status: 'broken', err: String(e && e.message || e) }; }
  status.set(src, { st: r.ok ? 'done' : r.status, err: r.err, at: Date.now() });
  busy = null;
  send('done', { src, ok: r.ok, status: r.ok ? 'done' : r.status, err: r.err, data: r.ok ? r.data : null });
  send('queue', queueInfo());
  setTimeout(pump, 50);
}

function handle(cmd, ...a) {
  switch (cmd) {
    case 'dir': return dir;
    case 'want': return want(a[0]);
    case 'get': { const out = {}; for (const src of a[0] || []) { const d = A.readCached(dir, src); if (d) out[src] = d; } return out; }
    case 'status': { const out = {}; for (const src of a[0] || []) { const s = status.get(src); out[src] = s ? { st: s.st, pct: s.pct || 0, err: s.err } : null; } return { items: out, queue: queueInfo() }; }
    case 'redo': { for (const src of a[0] || []) { const p = A.cachePath(dir, src); try { if (p) fs.unlinkSync(p); } catch (e) {} status.delete(src); } return want(a[0]); }
    case 'pause': paused = !!a[0]; if (!paused) pump(); send('queue', queueInfo()); return paused;
    case 'settings': return readJson('settings.json', {});
    case 'saveSettings': return writeJson('settings.json', a[0] || {});
    case 'edits': return readJson('edits.json', {});
    case 'saveEdits': return writeJson('edits.json', a[0] || {});
    default: return null;
  }
}

function register(ipcMain, opts = {}) {
  if (opts.dir) dir = opts.dir;
  ipcMain.handle('vj:viz', (e, cmd, ...a) => { wcs.add(e.sender); return handle(cmd, ...a); });
}
function stop() { queue = []; A.killAll(); } // window closed / app quitting: drop the queue, end the running ffmpeg (the window asks again when it opens)

// HYPERSPACE wires its own guarded handler (paths checked there) and calls addSender(e.sender) + handle(cmd, ...)
module.exports = { register, handle, stop, addSender: (wc) => wcs.add(wc), _status: status };
