// CHECK MY PHOTOS (phone > FILES / home): which of the photos the phone picked are really on the laptop.
// HARD LIMIT: a web page on an iPhone cannot read the photo library by itself. The person picks (Select All), and only what
// was picked is checked. This file never says "all your photos", and never claims more than it saw.
//
// A photo counts as THERE only after the laptop has looked at the disk: the file is there (not merely remembered) with the
// right size, in Pictures / iPhone Backup, or anywhere else under Pictures with the same name and size (the person may have
// filed it). A photo recorded earlier but since moved out of Pictures or deleted is MISSING.
//   0 THERE    verified on disk, same name and same size
//   1 LIKELY   a backed-up file with the same name (other ending or size) in the same month folder: iOS may hand a web page a
//              converted copy (HEIC -> JPEG) of a photo that was saved as it was. It cannot be proven, so it is its own group
//              and is not sent again by default
//   2 MISSING  nothing like it on the laptop
// Reads only. The only thing handed back is one character per photo: no file names, no paths.
const fs = require('fs');
const fsp = fs.promises;

const IMG = /^(heic|heif|jpe?g|png|webp|gif|dng|tiff?)$/, VID = /^(mov|mp4|m4v|hevc)$/;
const fam = (ext) => (IMG.test(ext) ? 'i' : VID.test(ext) ? 'v' : '');
const stemOf = (n) => String(n || '').toLowerCase().replace(/\.[^.]+$/, '');
const extOf = (n) => { const m = /\.([^.]+)$/.exec(String(n || '')); return m ? m[1].toLowerCase() : ''; };
const BATCH = 300; // photos per call: a few hundred, so a big library goes over in steps with progress

module.exports = function photoCheck({ photoState, resolve, ix, walkNow, photoDir, month, driveStamp }) {
  const sizeOf = async (rel) => { try { const st = await fsp.stat(resolve('pictures', rel)); return st.isFile() ? st.size : -1; } catch { return -1; } };

  // lookups from the folder index, rebuilt only when the index was
  let built = { at: -1, n: -1, byName: new Map(), outside: new Map(), byStem: new Map(), inBk: new Map(), backup: 0 };
  function lookups() {
    if (built.at === ix().at && built.n === ix().items.length) return built; // (an upload adds to the index without a new walk)
    const byName = new Map(), outside = new Map(), byStem = new Map(), inBk = new Map(), pre = `${photoDir}/`;
    let backup = 0;
    for (const it of ix().items) {
      if (it.dir || it.root !== 'pictures') continue;
      const nk = `${it.name.toLowerCase()}|${it.size}`;
      if (!byName.has(nk)) byName.set(nk, it.rel);
      if (!it.rel.startsWith(pre)) { const l = outside.get(nk); if (l) { if (l.length < 8) l.push(it.rel); } else outside.set(nk, [it.rel]); }
      if (it.rel.startsWith(pre)) {
        backup++;
        { const bk = `${stemOf(it.name).replace(/ \(\d+\)$/, '')}|${it.size}`, l = inBk.get(bk); if (l) { if (l.length < 8) l.push(it.rel); } else inBk.set(bk, [it.rel]); }
        const seg = it.rel.slice(pre.length).split('/');
        const mon = seg.length > 1 && /^\d{4}-\d\d$/.test(seg[0]) ? seg[0] : '';
        const sk = stemOf(it.name);
        let l = byStem.get(sk); if (!l) byStem.set(sk, (l = []));
        l.push({ rel: it.rel, size: it.size, ext: extOf(it.name), mon });
      }
    }
    return (built = { at: ix().at, n: ix().items.length, byName, outside, byStem, inBk, backup });
  }
  // what the laptop remembers (stem|size|fingerprint -> where it put it), keyed by stem|size. Rebuilt only when the backup
  // record changed (an upload or a check bumps count / last), not on every call.
  let rem = { key: '', map: new Map() };
  function remembered() {
    const ph = photoState().photos, key = `${ph.count || 0}|${ph.last || 0}|${Object.keys(ph.have).length}`;
    if (rem.key === key) return rem.map;
    const m = new Map();
    for (const [k, rel] of Object.entries(ph.have || {})) {
      const p = k.split('|'); if (p.length < 3) continue;
      p.pop(); const size = p.pop(), kk = `${p.join('|')}|${size}`;
      let l = m.get(kk); if (!l) m.set(kk, (l = []));
      l.push(rel);
    }
    rem = { key, map: m };
    return m;
  }

  // list: [[name, size, taken], ...] (taken = the file's date in ms, or text); at most BATCH
  async function check(list) { // (a name and a size only: THERE means a file of that name and size is on the disk, not that the pictures are identical)
    if (!Array.isArray(list) || list.length > BATCH) throw new Error(`send at most ${BATCH} photos at a time`);
    // the folder index is walked in the background; wait for the very first one only, and not for long
    if (!ix().at) await Promise.race([walkNow(), new Promise((r) => setTimeout(r, 12000))]).catch(() => {});
    const L = lookups(), have = remembered();
    const out = new Array(list.length).fill('2');
    const one = async (x, at) => {
      const name = Array.isArray(x) ? x[0] : '', size = Array.isArray(x) ? x[1] : NaN;
      if (typeof name !== 'string' || !name || name.length > 260 || !Number.isInteger(size) || size < 0) return;
      const stem = stemOf(name), ext = extOf(name);
      let code = '2';
      // 1. a copy this laptop remembers, and really has, with the same size
      for (const rel of have.get(`${stem}|${size}`) || []) if ((await sizeOf(rel)) === size) { code = '0'; break; }
      // 2. the same name and size anywhere under Pictures (filed somewhere else), looked at on disk
      if (code === '2') { const rel = L.byName.get(`${name.toLowerCase()}|${size}`); if (rel && (await sizeOf(rel)) === size) code = '0'; }
      // 3. same name, another ending or size, in the same month folder: likely the same photo
      if (code === '2') {
        const mon = x[2] ? month(x[2]) : '';
        const f = fam(ext);
        if (mon && f) for (const c of L.byStem.get(stem) || []) if (c.mon === mon && fam(c.ext) === f && (await sizeOf(c.rel)) >= 0) { code = '1'; break; }
      }
      out[at] = code;
    };
    for (let i = 0; i < list.length; i += 24) await Promise.all(list.slice(i, i + 24).map((x, j) => one(x, i + j))); // a few at a time: the laptop's window keeps breathing
    return { r: out.join(''), index: { files: L.backup, at: ix().at } };
  }
  // for the dup check on upload: files OUTSIDE the backup folder with this name and this size (candidates only: name + size never
  // decides anything by itself; see identical())
  const sameNameSize = (name, size) => [...(lookups().outside.get(`${String(name).toLowerCase()}|${size}`) || []), ...(lookups().inBk.get(`${stemOf(name).replace(/ \(\d+\)$/, '')}|${size}`) || [])];
  // full-content comparison of two files under Pictures, in pieces (sizes first). The only thing that may drop an upload.
  async function identical(relA, relB) {
    let a, b;
    try {
      a = await fsp.open(resolve('pictures', relA), 'r'); b = await fsp.open(resolve('pictures', relB), 'r');
      const [sa, sb] = [await a.stat(), await b.stat()]; if (!sa.isFile() || !sb.isFile() || sa.size !== sb.size) return false;
      const A = Buffer.alloc(1 << 20), B = Buffer.alloc(1 << 20);
      for (let pos = 0; pos < sa.size; pos += A.length) {
        const [x, y] = [await a.read(A, 0, A.length, pos), await b.read(B, 0, B.length, pos)];
        if (x.bytesRead !== y.bytesRead || A.compare(B, 0, y.bytesRead, 0, x.bytesRead) !== 0) return false;
      }
      return true;
    } catch { return false; } finally { await a?.close().catch(() => {}); await b?.close().catch(() => {}); }
  }

  // ---- the drive line: when the last good backup of the laptop to the drive ran, and what came after it ----
  // stamp: a text file with one line "yyyy-MM-dd HH:mm" (local time), written by the backup tool after a good run. Read only.
  // No path configured, or no file: no line at all.
  function drive() {
    if (!driveStamp) return null;
    let txt; try { txt = fs.readFileSync(driveStamp, 'utf8').slice(0, 200); } catch { return null; }
    const m = /(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/.exec(txt);
    if (!m) return null;
    const at = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
    if (isNaN(at) || at > Date.now() + 864e5) return null;
    const pre = `${photoDir}/`;
    let newer = 0, known = ix().at > 0;
    for (const it of ix().items) if (!it.dir && it.root === 'pictures' && it.rel.startsWith(pre) && it.mtime > at) newer++;
    return { at, newer: known ? newer : null, days: Math.floor((Date.now() - at) / 864e5) };
  }
  const folderCount = () => (ix().at ? lookups().backup : null);
  return { check, sameNameSize, identical, drive, folderCount, sizeOf, BATCH };
};
module.exports.stemOf = stemOf;
