// MARKETS module, MY BUYS storage: the user's purchases in their own file (markets-buys.json in HYPERSPACE's data
// folder, never in the app folder). Plain Node (fs only) so buys-test.js can run it without Electron.
//   - every change is written at once: a temp file, then renamed over the old one (a crash never leaves half a file)
//   - before the first change of a day the file is copied to markets-buys.backup-YYYY-MM-DD.json; the newest 14 are kept
//   - a file that cannot be read is moved aside (markets-buys.unreadable-<time>.json), never overwritten; if even that
//     fails, the store goes read-only (changes are refused) so nothing can be lost
const fs = require('fs');
const path = require('path');

const KEEP = 14, FILE = 'markets-buys.json';
const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function createStore(dir, opts) {
  opts = opts || {};
  const now = opts.now || (() => new Date());
  const file = path.join(dir, FILE);
  let lots = [], readOnly = null, setAside = null, dirty = false;

  function load() {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return; readOnly = 'Your purchases file could not be opened (' + e.code + '), so nothing was changed.'; return; }
    try {
      const j = JSON.parse(raw);
      if (!j || j.version !== 1 || !Array.isArray(j.lots)) throw new Error('not a purchases file');
      lots = j.lots;
    } catch {
      const aside = path.join(dir, `markets-buys.unreadable-${now().getTime()}.json`);
      try { fs.renameSync(file, aside); setAside = path.basename(aside); }
      catch { readOnly = 'Your purchases file could not be read and could not be set aside, so it was left alone and nothing can be saved.'; }
    }
  }
  function backup() {
    if (!fs.existsSync(file)) return;
    const name = `markets-buys.backup-${stamp(now())}.json`, dest = path.join(dir, name);
    if (!fs.existsSync(dest)) fs.copyFileSync(file, dest);
    const old = fs.readdirSync(dir).filter((f) => /^markets-buys\.backup-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    for (const f of old.slice(0, Math.max(0, old.length - KEEP))) { try { fs.unlinkSync(path.join(dir, f)); } catch { /* leave it */ } }
  }
  function write(next) {
    if (readOnly) throw new Error(readOnly);
    fs.mkdirSync(dir, { recursive: true });
    backup();
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, lots: next }, null, 1));
    fs.renameSync(tmp, file);
    lots = next;
  }
  load();
  return {
    file, KEEP,
    list: () => JSON.parse(JSON.stringify(lots)),
    get: (id) => { const l = lots.find((x) => x.id === id); return l ? JSON.parse(JSON.stringify(l)) : null; },
    put: (lot) => { const i = lots.findIndex((x) => x.id === lot.id); const next = lots.slice(); if (i < 0) next.push(lot); else next[i] = lot; write(next); },
    del: (id) => { if (!lots.some((x) => x.id === id)) return false; write(lots.filter((x) => x.id !== id)); return true; },
    status: () => ({ readOnly, setAside }),
  };
}

module.exports = { createStore, FILE };
