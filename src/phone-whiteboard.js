// WHITEBOARD on the phone (modules/whiteboard): one read-only call, phoneWhiteboard(boardId?).
// WHERE THE BOARDS ARE: the board itself lives in the laptop window's own storage (localStorage hs-wb-b-*), which the main
// process cannot read. What it CAN read is the module's safety copies: the board as plain text, written to
// <data>\whiteboard-backups\<board id>\<time>.json (at most 30 s behind the board, and on every board switch). The phone is
// shown the newest safety copy of each board, stamped with the copy's time. Boards in the browser storage that were never
// copied (never opened since the copies were added) are not listed. Pictures are not in the copies (only pointers): the phone
// shows a frame with the picture's name.
// The phone gets only: board names, times, and for the ONE board asked for the shapes, text, positions and colours (numbers
// checked, text cut, no picture data, no file paths). Nothing can be changed from the phone.
const fs = require('fs');
const path = require('path');

const ID_RE = /^[\w-]{1,40}$/;
const FILE_RE = /^\d{4}-\d\d-\d\dT[\d-]{12}Z(-deleted)?\.json$/;
const MAX_BOARDS = 60, MAX_ITEMS = 1500, MAX_PTS = 300, MAX_FILE = 6e6, MAX_SEND = 1.5e6; // (a board bigger than ~1.5 MB of shapes is cut, and says so)
const TYPES = new Set(['note', 'rect', 'ellipse', 'diamond', 'text', 'arrow', 'ink', 'frame', 'image']);
const FAR = 1e15;
const num = (v, d) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(-FAR, Math.min(FAR, +v)) : d);
const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, n);
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c).toUpperCase() : '#00FF88');
const at = (f) => Date.parse(f.slice(0, 10) + 'T' + f.slice(11, 13) + ':' + f.slice(14, 16) + ':' + f.slice(17, 19) + '.' + f.slice(20, 23) + 'Z') || 0;

// one item, checked field by field (a copy file is data, never trusted)
function cleanItem(r) {
  if (!r || typeof r !== 'object' || !TYPES.has(r.type)) return null;
  const s = num(r.s, 1) > 0 ? num(r.s, 1) : 1;
  const o = { type: r.type, color: hex(r.color), s };
  if (r.type === 'ink') {
    const pts = Array.isArray(r.pts) ? r.pts : [], step = Math.max(1, Math.ceil(pts.length / MAX_PTS));
    o.pts = []; for (let i = 0; i < pts.length; i += step) o.pts.push([num(pts[i] && pts[i][0], 0), num(pts[i] && pts[i][1], 0)]);
    if (o.pts.length < 2) return null; o.width = Math.max(1, Math.min(30, num(r.width, 3)));
  } else if (r.type === 'arrow') {
    o.x1 = num(r.x1, 0); o.y1 = num(r.y1, 0); o.x2 = num(r.x2, 100); o.y2 = num(r.y2, 0); o.text = text(r.text, 120);
    o.from = typeof r.from === 'string' ? text(r.from, 40) : ''; o.to = typeof r.to === 'string' ? text(r.to, 40) : '';
  } else {
    o.x = num(r.x, 0); o.y = num(r.y, 0); o.w = Math.max(0, num(r.w, 200)); o.h = Math.max(0, num(r.h, 110));
    if (r.type === 'image') o.text = text(r.name, 60);
    else { o.text = text(r.text, 600); if (r.tag) o.tag = text(r.tag, 60); if (r.size) o.size = Math.max(8, Math.min(120, num(r.size, 15))); }
  }
  if (typeof r.id === 'string' && ID_RE.test(r.id)) o.id = r.id;
  return o;
}

function create(dataDir) {
  const root = path.join(dataDir, 'whiteboard-backups');
  const names = (dir) => { try { return fs.readdirSync(dir).filter((f) => FILE_RE.test(f)).sort(); } catch { return []; } };
  const meta = new Map(); // "<id>/<file>" -> { name, n }
  const read = (id, file) => {
    const p = path.join(root, id, file);
    const st = fs.statSync(p); if (!st.isFile() || st.size > MAX_FILE) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  };
  function list() {
    let ids = []; try { ids = fs.readdirSync(root).filter((d) => ID_RE.test(d)); } catch {}
    const out = [];
    for (const id of ids) {
      const files = names(path.join(root, id)); const last = files[files.length - 1];
      if (!last || last.endsWith('-deleted.json')) continue; // newest copy is the "deleted" one: the board was deleted
      const k = id + '/' + last; let m = meta.get(k);
      if (!m) { try { const b = read(id, last); m = b && Array.isArray(b.items) ? { name: text(b.name || 'BOARD', 60), n: b.items.length } : { name: 'BOARD', n: 0, bad: true }; } catch { m = { name: 'BOARD', n: 0, bad: true }; } meta.set(k, m); if (meta.size > 400) meta.delete(meta.keys().next().value); }
      if (!m.bad) out.push({ id, name: m.name, n: m.n, at: at(last) });
    }
    return out.sort((a, b) => b.at - a.at).slice(0, MAX_BOARDS);
  }
  const seen = new Map(); // board id -> { file, out }: the answer for the newest copy, so an unchanged board is not read again
  function board(id) {
    const files = names(path.join(root, id)); const last = files[files.length - 1];
    if (!last || last.endsWith('-deleted.json')) { seen.delete(id); return null; }
    const hit = seen.get(id); if (hit && hit.file === last) return hit.out;
    const out = readBoard(id, last); seen.set(id, { file: last, out }); if (seen.size > 3) seen.delete(seen.keys().next().value);
    return out;
  }
  function readBoard(id, last) {
    let b; try { b = read(id, last); } catch { return null; }
    if (!b || !Array.isArray(b.items)) return null;
    const v = b.view && typeof b.view === 'object' ? b.view : {};
    const items = []; let size = 0, cut = false;
    for (const r of b.items.slice(0, MAX_ITEMS * 2)) {
      const it = cleanItem(r); if (!it) continue;
      size += JSON.stringify(it).length;
      if (items.length >= MAX_ITEMS || size > MAX_SEND) { cut = true; break; }
      items.push(it);
    }
    return { id, name: text(b.name || 'BOARD', 60), at: at(last), n: items.length, items, cut }; // (n = what can be drawn: a made-up or broken item is not counted)
  }
  return { list, board };
}

module.exports = function phoneWhiteboard({ api, dataDir }) {
  const wb = create(dataDir);
  return {
    phoneWhiteboard: async (boardId) => {
      if (typeof api.whiteboardBackupSave !== 'function') throw new Error('no such call'); // the whiteboard module is not installed
      const out = { t: Date.now(), boards: wb.list(), board: null, asked: '' };
      if (boardId != null && boardId !== '') {
        if (typeof boardId !== 'string' || !ID_RE.test(boardId)) throw new Error('bad board');
        out.asked = boardId; // (the phone checks the answer is for the board it asked about; null = no copy on the laptop any more)
        out.board = wb.board(boardId);
      }
      return out;
    },
  };
};
module.exports.create = create;
module.exports.cleanItem = cleanItem;
