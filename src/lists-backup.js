// BACKUP of the calendar and the to-do lists.
// Both live in plain files next to the settings (calendar.json, todo.json), outside the encrypted notes folder, so the
// copies on the SSD / home server never had them. Before each copy run, what changed is written into the notes folder as
// well, encrypted with the everyday notes key; from there it travels to every copy together with the notes.
//   <notes folder>/lists/<kind>-<laptop>-<slot>.hsl
//     kind    calendar | todo
//     laptop  a random name this install gave itself. A new or second laptop writes its own files, so it can never
//             write over the copies another one made.
//     slot    d0..d6 (one per weekday), m01..m12 (one per month), big1..3 (before most of it was cleared),
//             undo1..3 (what a restore replaced). Fixed names on purpose: a file deleted here would come back from the drive.
// A missing, damaged or empty list is never written, so it can't replace a good copy.
// No Electron in here, so tests can load it on its own.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const NAME_RE = /^(calendar|todo)-([0-9a-f]{8})-(d[0-6]|m(?:0[1-9]|1[0-2])|(?:big|undo)[1-3])\.hsl$/;
const MAX = 64 * 1048576;
const pad = (n) => String(n).padStart(2, '0');

// how much is in it (0 = nothing worth keeping a copy of)
const COUNT = {
  calendar: (s) => ({ events: s.events.filter((e) => e && !e.deleted).length }),
  todo: (s) => ({ open: s.tasks.filter((t) => t && !t.done).length, done: s.tasks.filter((t) => t && t.done).length, daily: Array.isArray(s.daily) ? s.daily.filter(Boolean).length : 0 }),
};
const GOOD = {
  calendar: (s) => !!s && typeof s === 'object' && Array.isArray(s.events) && s.events.every((e) => e && typeof e === 'object' && e.id),
  todo: (s) => !!s && typeof s === 'object' && Array.isArray(s.tasks) && (s.daily == null || Array.isArray(s.daily)) && s.tasks.every((t) => t && typeof t === 'object' && t.id),
};
const total = (c) => Object.values(c).reduce((a, b) => a + b, 0);

// notes: the NotesVault. get / put: { calendar, todo } → read the live list / put a restored one in its place.
// idFile: where this install keeps its random name. host: the computer's name, shown next to copies from another laptop.
module.exports = ({ notes, get, put, idFile, host = '', now = () => Date.now() }) => {
  const dir = () => path.join(notes.dir, 'lists');
  let me = null;
  function laptop() {
    if (me) return me;
    try { const t = fs.readFileSync(idFile, 'utf8').trim(); if (/^[0-9a-f]{8}$/.test(t)) return (me = t); } catch {}
    me = crypto.randomBytes(4).toString('hex');
    fs.mkdirSync(path.dirname(idFile), { recursive: true });
    fs.writeFileSync(idFile, me);
    return me;
  }

  // what each file holds, remembered until the file changes (so a look every few minutes doesn't decrypt them all again)
  const seen = new Map();
  async function look(name) {
    const st = await fsp.lstat(path.join(dir(), name));
    if (!st.isFile() || st.size > MAX) return null;
    const tag = `${st.mtimeMs}|${st.size}`, had = seen.get(name);
    if (had && had.tag === tag) return had.info;
    let info = null;
    try { const d = await read(name); info = { name, kind: d.kind, slot: name.match(NAME_RE)[3], mine: name.match(NAME_RE)[2] === laptop(), at: d.at, host: d.host, count: COUNT[d.kind](d.data), hash: d.hash }; } catch {}
    seen.set(name, { tag, info });
    return info;
  }
  async function read(name) {
    const m = NAME_RE.exec(String(name));
    if (!m) throw new Error('no such copy');
    const d = JSON.parse(notes.openEveryday(await fsp.readFile(path.join(dir(), name)), `lists/${name}`).toString('utf8'));
    if (d.kind !== m[1] || !GOOD[d.kind](d.data)) throw new Error('that copy can not be read');
    return d;
  }
  async function all() {
    let names = []; try { names = (await fsp.readdir(dir())).filter((n) => NAME_RE.test(n)); } catch {}
    const out = [];
    for (const n of names) { const i = await look(n).catch(() => null); if (i) out.push(i); }
    return out.sort((a, b) => b.at - a.at);
  }
  async function write(kind, slot, d) {
    const name = `${kind}-${laptop()}-${slot}.hsl`, file = path.join(dir(), name);
    const old = await fsp.lstat(file).catch(() => null);
    const sealed = notes.sealEveryday(Buffer.from(JSON.stringify(d), 'utf8'), `lists/${name}`);
    await fsp.mkdir(dir(), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, sealed);
    // (the copying only takes a file that is more than 2 s newer: two changes right after each other must both count)
    const t = new Date(Math.max(Date.now(), old ? old.mtimeMs + 2500 : 0));
    await fsp.utimes(tmp, t, t);
    await fsp.rename(tmp, file);
  }
  // (rev is the calendar's change counter: the same calendar put back has another one)
  const hashOf = (data) => crypto.createHash('sha256').update(JSON.stringify({ ...data, rev: undefined })).digest('hex');
  // big / undo: the last three, so doing it twice in a row never loses the first one
  async function keep(kind, what, d) {
    const had = (await all()).filter((i) => i.mine && i.kind === kind && i.slot.startsWith(what));
    if (had.some((i) => i.hash === d.hash)) return;
    const free = ['1', '2', '3'].find((n) => !had.some((i) => i.slot === what + n));
    await write(kind, free ? what + free : had[had.length - 1].slot, d); // (newest first: the last one is the oldest)
  }
  const pack = (kind, data) => ({ v: 1, kind, at: now(), host, hash: hashOf(data), data });
  const live = (kind) => { let s = null; try { s = get[kind](); } catch {} return GOOD[kind](s) ? JSON.parse(JSON.stringify(s)) : null; };

  async function saveNow() {
    if (!notes.isOpen) return { waiting: true };
    const have = await all(), done = [];
    for (const kind of ['calendar', 'todo']) {
      const data = live(kind);
      if (!data) continue;
      const n = total(COUNT[kind](data));
      const last = have.find((i) => i.kind === kind && i.mine && /^[dm]/.test(i.slot));
      const d = pack(kind, data);
      if (last && last.hash === d.hash) continue;
      const before = last ? total(last.count) : 0;
      // most of it is gone since the last copy: keep that one on its own, today's copy is about to replace it
      if (before >= 4 && n < before / 2) await keep(kind, 'big', await read(last.name));
      if (!n) continue;
      const t = new Date(d.at);
      await write(kind, `m${pad(t.getMonth() + 1)}`, d);
      await write(kind, `d${t.getDay()}`, d);
      done.push(kind);
    }
    return { saved: done };
  }
  let line = Promise.resolve();
  const inLine = (fn) => { const r = line.then(fn, fn); line = r.catch(() => {}); return r; };
  const save = () => inLine(saveNow);

  const api = {
    // for BACKUP HEALTH: the copies there are, newest first, one per version (today's copy and this month's are the same)
    listsCopies: () => inLine(async () => {
      if (!notes.isOpen) return { open: false, copies: [] };
      await saveNow();
      const once = new Set();
      const rank = (i) => (i.slot.startsWith('undo') ? 0 : i.slot.startsWith('big') ? 1 : 2);
      const copies = (await all()).sort((a, b) => b.at - a.at || rank(a) - rank(b))
        .filter((i) => { const k = `${i.kind}|${i.hash}`; if (once.has(k)) return false; once.add(k); return true; });
      const cur = {}; for (const kind of ['calendar', 'todo']) { const s = live(kind); cur[kind] = s ? hashOf(s) : null; }
      return { open: true, copies: copies.map(({ hash, ...i }) => ({ ...i, current: hash === cur[i.kind] })) };
    }),
    // puts a copy back. What is there now is kept as a copy too ("undo"), so this can be taken back.
    listsRestore: (name) => inLine(async () => {
      if (!notes.isOpen) throw new Error('NOTES is locked');
      const d = await read(name);
      const cur = live(d.kind);
      if (cur && total(COUNT[d.kind](cur))) await keep(d.kind, 'undo', pack(d.kind, cur));
      put[d.kind](d.data);
      await saveNow();
      return { kind: d.kind, at: d.at, count: COUNT[d.kind](d.data) };
    }),
  };
  return { api, save };
};
