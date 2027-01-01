// SEND TO PHONE: files waiting on this laptop for the phone. Drop them on the PHONE LINK window (or right-click a file
// in Explorer > Send to phone); the phone pulls them into its INBOX the next time it opens, from this laptop or from
// any other laptop it trusts. Copies live in <userData>/phone-outbox (index.json + one file per id): the original
// can be moved or deleted after sending. A delivered file stays a day (another phone may want it), anything else 14.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const MAX_FILE = 2 * 1024 ** 3; // 2 GB a file
const MAX_ALL = 8 * 1024 ** 3; // 8 GB waiting at once
const KEEP_GOT = 864e5, KEEP = 14 * 864e5;

module.exports = ({ dir, onChange = () => {} }) => {
  const idxFile = path.join(dir, 'index.json');
  const load = () => { try { const j = JSON.parse(fs.readFileSync(idxFile, 'utf8')); return Array.isArray(j) ? j.filter((x) => x && /^[0-9a-f]{24}$/.test(x.id)) : []; } catch { return []; } };
  const save = (l) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(idxFile + '.tmp', JSON.stringify(l)); fs.renameSync(idxFile + '.tmp', idxFile); };
  // old ones go (their copy too)
  function tidy() {
    const now = Date.now(), l = load(), keep = [];
    for (const x of l) {
      if ((x.got && now - x.got > KEEP_GOT) || now - x.added > KEEP) { try { fs.unlinkSync(path.join(dir, x.id)); } catch {} }
      else keep.push(x);
    }
    if (keep.length !== l.length) save(keep);
    return keep;
  }
  const pub = (x) => ({ id: x.id, name: x.name, size: x.size, added: x.added, got: x.got || 0 });

  async function add(paths) {
    if (!Array.isArray(paths) || !paths.length) throw new Error('no files');
    let l = tidy(), total = l.reduce((a, x) => a + (x.size || 0), 0);
    const out = [];
    for (const p of paths.slice(0, 200)) {
      const st = await fs.promises.stat(String(p));
      if (!st.isFile()) throw new Error(`${path.basename(String(p))} is a folder: send the files inside it`);
      if (st.size > MAX_FILE) throw new Error(`${path.basename(String(p))} is over 2 GB`);
      if (total + st.size > MAX_ALL) throw new Error('8 GB is already waiting for the phone: let it pick those up first');
      const id = crypto.randomBytes(12).toString('hex');
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.copyFile(String(p), path.join(dir, id));
      const it = { id, name: path.basename(String(p)).replace(/[\u0000-\u001f]/g, '').slice(0, 200) || 'file', size: st.size, added: Date.now(), got: 0 };
      l = load(); l.push(it); save(l); total += st.size; out.push(pub(it));
    }
    onChange();
    return out;
  }
  function remove(id) {
    const l = load(), i = l.findIndex((x) => x.id === id);
    if (i < 0) return list();
    try { fs.unlinkSync(path.join(dir, id)); } catch {}
    l.splice(i, 1); save(l); onChange();
    return list();
  }
  const list = () => tidy().map(pub).reverse();
  // remote.js streams it: /send/<id> (with the phone's key)
  function file(id) {
    const x = load().find((y) => y.id === id);
    return x ? { path: path.join(dir, x.id), name: x.name, size: x.size } : null;
  }

  const out = {
    add, remove, list, file,
    names: () => [], // what this laptop is called on the network (main.js: remote.names)
    // what the phone may call (remote.api)
    api: {
      sendList: () => ({ laptop: os.hostname(), names: out.names(), items: tidy().filter((x) => !x.got).map(pub) }),
      sendGot: (id) => {
        const l = load(), x = l.find((y) => y.id === String(id));
        if (x && !x.got) { x.got = Date.now(); save(l); onChange(); }
        return { ok: true };
      },
    },
  };
  return out;
};
