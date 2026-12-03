// WHITEBOARD background side: keeps safety copies of each board as plain files in HYPERSPACE's own data folder, so a full
// or cleared browser storage cannot take a board with it. Text only (pictures stay in the page's IndexedDB). Nothing here
// goes online. Files: <data>/whiteboard-backups/<board id>/<timestamp>.json  (a copy made when a board is deleted ends in
// "-deleted.json" and is kept apart from the rolling 20).
'use strict';
const fs = require('fs');
const path = require('path');

const KEEP = 20;          // rolling copies per board
const KEEP_DELETED = 5;   // copies of deleted boards per board id
const MAX_BYTES = 30e6;   // a board bigger than this is refused (pictures are not in it, so real boards are far smaller)
const ID_RE = /^[\w-]{1,40}$/;                // same shape the page accepts for a board id
const FILE_RE = /^\d{4}-\d\d-\d\dT[\d-]{12}Z(-deleted)?\.json$/;

function register(ctx) {
  const root = path.join(ctx.dataDir, 'whiteboard-backups');

  const dirOf = (id) => {
    if (typeof id !== 'string' || !ID_RE.test(id)) throw new Error('bad board id');
    return path.join(root, id);
  };
  // temp file first, then rename: a crash half way never leaves a torn backup
  const write = (to, content) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(`${to}.tmp`, content); fs.renameSync(`${to}.tmp`, to); };
  const names = (dir) => { try { return fs.readdirSync(dir).filter((f) => FILE_RE.test(f)).sort(); } catch { return []; } };
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
  const at = (f) => Date.parse(f.slice(0, 10) + 'T' + f.slice(11, 13) + ':' + f.slice(14, 16) + ':' + f.slice(17, 19) + '.' + f.slice(20, 23) + 'Z') || 0;
  const info = (f) => ({ file: f, at: at(f), deleted: f.endsWith('-deleted.json') });
  const prune = (dir, deleted, keep) => { for (const f of names(dir).filter((x) => x.endsWith('-deleted.json') === deleted).slice(0, -keep)) { try { fs.unlinkSync(path.join(dir, f)); } catch {} } };

  return {
    // text = the board as JSON; kind = 'deleted' for the copy made when a board is deleted
    whiteboardBackupSave: (id, text, kind) => {
      const dir = dirOf(id);
      if (typeof text !== 'string' || !text || text.length > MAX_BYTES) throw new Error('that is not a board');
      const b = JSON.parse(text);
      if (!b || typeof b !== 'object' || !Array.isArray(b.items)) throw new Error('that is not a board');
      const deleted = kind === 'deleted';
      const last = names(dir).filter((f) => f.endsWith('-deleted.json') === deleted).pop();
      // nothing changed since the newest copy: no new file (keeps the rolling 20 for real changes)
      if (last && !deleted) { try { if (fs.readFileSync(path.join(dir, last), 'utf8') === text) return info(last); } catch {} }
      const file = `${stamp()}${deleted ? '-deleted' : ''}.json`;
      write(path.join(dir, file), text);
      prune(dir, deleted, deleted ? KEEP_DELETED : KEEP);
      return info(file);
    },
    // one board's copies, newest first
    whiteboardBackupList: (id) => names(dirOf(id)).reverse().map(info),
    // the most recently deleted boards (all boards), newest first, with the name read from the copy
    whiteboardBackupDeleted: () => {
      const out = [];
      let ids = []; try { ids = fs.readdirSync(root).filter((d) => ID_RE.test(d)); } catch {}
      for (const id of ids) for (const f of names(path.join(root, id)).filter((x) => x.endsWith('-deleted.json'))) {
        let name = 'BOARD'; try { name = String(JSON.parse(fs.readFileSync(path.join(root, id, f), 'utf8')).name || 'BOARD').slice(0, 60); } catch {}
        out.push({ id, name, ...info(f) });
      }
      return out.sort((a, b) => b.at - a.at).slice(0, 10);
    },
    // after RESTORE: the deleted-board copy becomes an ordinary rolling copy, so RESTORE does not offer it again
    whiteboardBackupRestored: (id, file) => {
      const dir = dirOf(id);
      if (typeof file !== 'string' || !FILE_RE.test(file) || !file.endsWith('-deleted.json') || !names(dir).includes(file)) throw new Error('that copy is gone');
      fs.renameSync(path.join(dir, file), path.join(dir, file.replace('-deleted.json', '.json')));
      prune(dir, false, KEEP);
      return true;
    },
    // the text of one copy (the page checks it again with its own sanitizer)
    whiteboardBackupLoad: (id, file) => {
      const dir = dirOf(id);
      if (typeof file !== 'string' || !FILE_RE.test(file) || !names(dir).includes(file)) throw new Error('that copy is gone');
      return fs.readFileSync(path.join(dir, file), 'utf8');
    },
  };
}

module.exports = { register };
