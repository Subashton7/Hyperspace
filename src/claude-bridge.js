// CLAUDE BRIDGE: lets Claude threads OUTSIDE HYPERSPACE read the TO-DO list and everyday notes, only while the app
// is open and only if switched on (Settings > GENERAL > CLAUDE BRIDGE; off by default). Read-only: nothing here can
// change anything. The other end is src/claude-bridge-mcp.js, which Claude starts.
// How it is guarded: a Windows named pipe (web pages cannot reach one) with a random name, plus a random token. Both are
// new at every start and written to a file in the user's own folder; the file is removed when off or on quit.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');

const MODES = ['off', 'todo', 'notes']; // 'notes' = TO-DO and everyday notes
const MAX_ASK = 4096;
const MAX_BODY = 60000;
const TELL = ' Tell the user; do not change this setting yourself.';
// stricter than the phone: anything in a notebook called Journal stays home, locked or not
const journalBook = (n) => /journal/i.test(n.notebook || '');

module.exports = function claudeBridge({ dir, getMode, getTodo, notesApi, searchIds, now = () => new Date() }) {
  const file = path.join(dir, 'claude-bridge.json');
  let server = null, token = '', lastRead = null;
  const open = new Set();

  const day = () => { const n = now(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };
  const needNotes = () => { if (getMode() !== 'notes') throw new Error('Notes are not shared with the bridge. In HYPERSPACE: Settings > GENERAL > CLAUDE BRIDGE > TO-DO AND NOTES.' + TELL); };
  const unlocked = (r) => { if (r && r.locked) throw new Error('NOTES is locked. The user can open the NOTES tab in HYPERSPACE and unlock it.' + TELL); return r; };

  const OPS = {
    todo_list: async () => {
      const s = (await getTodo()) || {}, d = day();
      const cat = new Map((s.cats || []).filter(Boolean).map((c) => [c.id, c.name]));
      return {
        open_tasks: (s.tasks || []).filter((t) => t && !t.done).slice(0, 150).map((t) => ({ text: t.text, category: cat.get(t.cat) || undefined, due: t.due || undefined, star: t.star ? true : undefined })),
        daily: (s.daily || []).filter(Boolean).slice(0, 60).map((x) => ({ text: x.text, doneToday: Array.isArray(x.days) && x.days.some((y) => String(y).startsWith(d)) })),
      };
    },
    // notesApi is src/phone-notes.js: never the journal, dated entries, or diary / password sections
    notes_search: async (a) => {
      needNotes();
      const r = unlocked(await notesApi.phoneNotes(true));
      const q = String(a.query || '').trim().slice(0, 200);
      let list = r.notes.filter((n) => !journalBook(n));
      if (q) { const ids = new Set(searchIds(q)); list = list.filter((n) => ids.has(n.id)); }
      return { total: list.length, pages: list.slice(0, 40).map(({ id, title, notebook, section, updated, preview }) => ({ id, title, notebook, section, updated, preview })) };
    },
    notes_read: async (a) => {
      needNotes();
      let n;
      try { n = unlocked(await notesApi.phoneNote(String(a.id || ''))); }
      catch (e) { throw /not available/.test(e.message) ? new Error('That page is not available (unknown id, deleted, or private).') : e; }
      if (journalBook(n)) throw new Error('That page is not available (unknown id, deleted, or private).');
      const body = String(n.body || '');
      return { id: n.id, title: n.title, notebook: n.notebook, section: n.section, updated: n.updated, body: body.slice(0, MAX_BODY), cut: body.length > MAX_BODY || undefined };
    },
  };

  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

  async function answer(line) {
    let m;
    try { m = JSON.parse(line); } catch { return { ok: false, error: 'bad request' }; }
    if (!m || !token || !same(m.token, token)) return { ok: false, error: 'not allowed' };
    if (getMode() === 'off') return { ok: false, error: 'The bridge is switched off in HYPERSPACE.' + TELL };
    if (!Object.hasOwn(OPS, m.op)) return { ok: false, error: 'unknown request' };
    try {
      const result = await OPS[m.op](m.args || {});
      lastRead = { what: m.op.startsWith('todo') ? 'TO-DO' : 'NOTES', at: now().toISOString() };
      return { ok: true, result };
    } catch (e) { return { ok: false, error: e.message }; }
  }

  function onConnection(sock) {
    if (open.size >= 8) return sock.destroy();
    open.add(sock);
    sock.setEncoding('utf8');
    sock.setTimeout(10000, () => sock.destroy());
    sock.on('error', () => {});
    sock.on('close', () => open.delete(sock));
    let buf = '', done = false;
    sock.on('data', async (d) => {
      if (done) return;
      buf += d;
      const i = buf.indexOf('\n');
      if (i < 0) { if (buf.length > MAX_ASK) sock.destroy(); return; }
      done = true;
      if (i > MAX_ASK) return sock.destroy();
      sock.end(JSON.stringify(await answer(buf.slice(0, i))) + '\n');
    });
  }

  function stop() {
    for (const s of open) s.destroy();
    if (server) { server.close(); server = null; }
    // only our own file: a second launch that quits at once must not remove the running copy's
    try { if (token && JSON.parse(fs.readFileSync(file, 'utf8')).token === token) fs.unlinkSync(file); } catch {}
    token = '';
  }

  let queue = Promise.resolve();
  const start = () => (queue = queue.catch(() => {}).then(run));
  async function run() {
    stop();
    if (getMode() === 'off') { try { fs.unlinkSync(file); } catch {} return false; } // (also clears one left by a crash)
    token = crypto.randomBytes(32).toString('hex');
    const id = `hyperspace-bridge-${crypto.randomBytes(12).toString('hex')}`;
    const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\${id}` : path.join(require('os').tmpdir(), id);
    const s = net.createServer(onConnection);
    await new Promise((res, rej) => { s.once('error', rej); s.listen(pipe, res); });
    s.on('error', () => {});
    server = s;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ pipe, token }), { mode: 0o600 });
    return true;
  }

  return { start, stop, file, status: () => ({ mode: getMode(), running: !!server, lastRead }) };
};
module.exports.MODES = MODES;
