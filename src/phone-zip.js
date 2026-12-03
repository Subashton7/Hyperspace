// ZIP / UNZIP for the phone's FILES (2026-12-01), with Node's own zlib (no library).
//   writeZip   files and folders into one new .zip (pictures, music and video are stored as they are: they don't shrink)
//   readZip    the table of contents of a .zip, checked: no encryption, no ZIP64, only stored / deflated entries
//   extract    into a new folder; every name made safe (no "..", no drive letters, nothing hidden, programs get .txt),
//              never over a file, and a "zip bomb" (far more data than it says) is stopped as soon as it lies
// Kept apart so it can be tested without Electron (scripts/test-phone-manage.js).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const stream = require('stream');

const STORE_ONLY = /\.(mp3|m4a|aac|ogg|opus|flac|jpe?g|png|gif|webp|heic|mp4|m4v|mov|webm|mkv|zip|rar|7z|gz|docx|xlsx|pptx|pdf)$/i;
const MAX_ENTRIES = 20000;
const MAX_BYTES = 4 * 1024 ** 3 - 64 * 1024 ** 2; // (no ZIP64: everything stays under 4 GB)

function dosTime(ms) {
  const d = new Date(ms || Date.now()), y = Math.max(1980, d.getFullYear());
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

// entries: [{ name: 'a/b.txt', file: real path, size, mtime } | { name: 'a/', dir: true, mtime }]
// out: an open file handle (made 'wx' by the caller). tick(bytesDone). stop(): true to cancel
async function writeZip(fh, entries, { tick = () => {}, stop = () => false } = {}) {
  if (entries.length > 20000) throw new Error('too many files for one zip (the most is 20,000)');
  let off = 0, done = 0;
  const central = [];
  const put = async (b) => { for (let o = 0; o < b.length;) { const { bytesWritten } = await fh.write(b, o, b.length - o); o += bytesWritten; } off += b.length; };
  for (const e of entries) {
    if (stop()) throw new Error('cancelled');
    const name = Buffer.from(e.name, 'utf8'), { time, date } = dosTime(e.mtime);
    const method = e.dir || STORE_ONLY.test(e.name) ? 0 : 8;
    const start = off;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0808, 6); h.writeUInt16LE(method, 8);
    h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt16LE(name.length, 26);
    await put(h); await put(name);
    let crc = 0, raw = 0, packed = 0;
    if (!e.dir) {
      const rd = fs.createReadStream(e.file, { highWaterMark: 1 << 20 });
      const big = () => { if (off > MAX_BYTES || raw > MAX_BYTES) throw new Error('too big for one zip (the most is about 4 GB)'); };
      let def = null;
      try {
        if (method === 8) {
          def = zlib.createDeflateRaw({ level: 6 });
          const d = def;
          const pump = (async () => { for await (const c of rd) { if (stop()) throw new Error('cancelled'); crc = zlib.crc32(c, crc); raw += c.length; done += c.length; tick(done); if (!d.write(c)) await new Promise((r, x) => { d.once('drain', r); d.once('close', () => x(new Error('stopped'))); }); } d.end(); })();
          pump.catch((err) => d.destroy(err));
          for await (const c of d) { await put(c); packed += c.length; big(); }
          await pump;
        } else {
          for await (const c of rd) { if (stop()) throw new Error('cancelled'); crc = zlib.crc32(c, crc); raw += c.length; done += c.length; tick(done); await put(c); big(); }
          packed = raw;
        }
      } finally { try { rd.destroy(); def?.destroy(); } catch {} } // (the picked file is never left open)
    }
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0); dd.writeUInt32LE(crc >>> 0, 4); dd.writeUInt32LE(packed, 8); dd.writeUInt32LE(raw, 12);
    await put(dd);
    central.push({ name, method, time, date, crc: crc >>> 0, packed, raw, start, dir: !!e.dir });
  }
  const cdStart = off;
  for (const c of central) {
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(20, 6); h.writeUInt16LE(0x0808, 8); h.writeUInt16LE(c.method, 10);
    h.writeUInt16LE(c.time, 12); h.writeUInt16LE(c.date, 14); h.writeUInt32LE(c.crc, 16); h.writeUInt32LE(c.packed, 20); h.writeUInt32LE(c.raw, 24);
    h.writeUInt16LE(c.name.length, 28); h.writeUInt32LE(c.dir ? 0x10 : 0x20, 38); h.writeUInt32LE(c.start, 42);
    await put(h); await put(c.name);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10); end.writeUInt32LE(off - cdStart, 12); end.writeUInt32LE(cdStart, 16);
  await put(end);
  return { size: off, count: central.length };
}

// the table of contents, read from the end of the file (no ZIP64, no encryption)
async function readZip(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    if (size < 22) throw new Error("that isn't a zip file");
    const tail = Buffer.alloc(Math.min(size, 65557));
    await fh.read(tail, 0, tail.length, size - tail.length);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("that isn't a zip file (or it is damaged)");
    const n = tail.readUInt16LE(eocd + 10), cdSize = tail.readUInt32LE(eocd + 12), cdOff = tail.readUInt32LE(eocd + 16);
    if (n === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) throw new Error('that zip is in the big ZIP64 format: unzip it on the laptop');
    if (n > MAX_ENTRIES) throw new Error(`that zip has too many files (the most is ${MAX_ENTRIES.toLocaleString()})`);
    // (a table of contents that claims to be huge is a lie: never read gigabytes into memory for it)
    if (cdOff + cdSize > size || cdSize > 32 * 1024 * 1024 || cdSize < n * 46) throw new Error('that zip is damaged');
    const cd = Buffer.alloc(cdSize);
    const { bytesRead } = await fh.read(cd, 0, cdSize, cdOff);
    if (bytesRead !== cdSize) throw new Error('that zip is damaged');
    const out = [];
    let p = 0, total = 0;
    for (let k = 0; k < n; k++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw new Error('that zip is damaged');
      const flags = cd.readUInt16LE(p + 8), method = cd.readUInt16LE(p + 10), crc = cd.readUInt32LE(p + 16), packed = cd.readUInt32LE(p + 20), raw = cd.readUInt32LE(p + 24);
      const nl = cd.readUInt16LE(p + 28), xl = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32), at = cd.readUInt32LE(p + 42);
      const nameBuf = cd.subarray(p + 46, p + 46 + nl);
      const name = flags & 0x800 ? nameBuf.toString('utf8') : nameBuf.toString('latin1');
      p += 46 + nl + xl + cl;
      if (flags & 1) throw new Error('that zip has a password: unzip it on the laptop');
      if (packed === 0xffffffff || raw === 0xffffffff || at === 0xffffffff) throw new Error('that zip is in the big ZIP64 format: unzip it on the laptop');
      const dir = /[\\/]$/.test(name);
      if (!dir && method !== 0 && method !== 8) throw new Error('that zip uses a packing this laptop does not read: unzip it on the laptop');
      if (at + 30 > size) throw new Error('that zip is damaged');
      total += raw;
      out.push({ name, dir, method, crc, packed, raw, at });
    }
    if (total > MAX_BYTES) throw new Error('that zip would unpack to more than 4 GB: unzip it on the laptop');
    return { entries: out, total };
  } finally { await fh.close(); }
}

// an entry's name → safe folder parts, or null to leave it out ("..", drive letters, empty)
function safeParts(name, clean) {
  const ps = String(name).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
  if (!ps.length || ps.some((x) => x === '..' || /^[a-z]:$/i.test(x))) return null;
  if (/^[a-z]:/i.test(String(name)) || /^[\\/]/.test(String(name))) return null; // (absolute: left out)
  // (very deep or very long: left out, so Explorer and the Recycle Bin can still handle what comes out)
  if (ps.length > 20 || ps.join('/').length > 200) return null;
  return ps.map((x, i) => clean(x, i < ps.length - 1 ? 'folder' : 'file'));
}

// unpack into dest (a new, empty folder made by the caller). Every file opened 'wx'; a name already used gets " (2)".
// zone: the "from the internet" mark of the zip, copied onto what comes out of it
async function extract(file, list, dest, { clean, tick = () => {}, stop = () => false, zone = null } = {}) {
  const fh = await fsp.open(file, 'r');
  let done = 0, made = 0, skipped = 0;
  const lowerSeen = new Set();
  try {
    for (const e of list) {
      if (stop()) throw new Error('cancelled');
      const ps = safeParts(e.name, clean);
      if (!ps) { skipped++; continue; }
      let dir = dest;
      const folders = e.dir ? ps : ps.slice(0, -1);
      for (const f of folders) { dir = path.join(dir, f); await fsp.mkdir(dir).catch((err) => { if (err.code !== 'EEXIST') throw err; }); }
      if (e.dir) continue;
      // (the local header says where the data really starts)
      const lh = Buffer.alloc(30);
      await fh.read(lh, 0, 30, e.at);
      if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error('that zip is damaged');
      const start = e.at + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
      const leaf = ps[ps.length - 1], ext = path.extname(leaf), stem = leaf.slice(0, leaf.length - ext.length);
      let out = null, target = null;
      for (let n = 1; n < 1000 && !out; n++) {
        target = path.join(dir, n === 1 ? leaf : `${stem} (${n})${ext}`);
        if (lowerSeen.has(target.toLowerCase())) continue;
        try { out = await fsp.open(target, 'wx'); } catch (err) { if (err.code !== 'EEXIST') throw err; }
      }
      if (!out) throw new Error('too many files with the same name in that zip');
      lowerSeen.add(target.toLowerCase());
      let crc = 0, got = 0, rd = null, inf = null;
      try {
        if (e.packed) {
          rd = fs.createReadStream(file, { start, end: start + e.packed - 1, highWaterMark: 1 << 20 });
          // (a read error reaches the loop: a zip that vanishes mid-way fails the job instead of hanging it)
          const src = e.method === 8 ? stream.compose(rd, (inf = zlib.createInflateRaw())) : rd;
          for await (const c of src) {
            if (stop()) throw new Error('cancelled');
            got += c.length;
            // (more than it said: a zip bomb, or damaged. Stopped here, nothing more is written)
            if (got > e.raw) throw new Error('that zip is damaged or unsafe (a file is bigger than it says)');
            crc = zlib.crc32(c, crc);
            for (let o = 0; o < c.length;) { const { bytesWritten } = await out.write(c, o, c.length - o); o += bytesWritten; }
            done += c.length; tick(done);
          }
        }
        if (got !== e.raw || (crc >>> 0) !== e.crc) throw new Error('that zip is damaged (a file did not check out)');
        await out.close(); out = null;
        // marked "from the internet", so Windows asks before running anything that came out of a zip
        try { await fsp.writeFile(`${target}:Zone.Identifier`, zone || '[ZoneTransfer]\r\nZoneId=3\r\n'); } catch {}
        made++;
      } finally {
        try { rd?.destroy(); inf?.destroy(); } catch {} // (the zip is never left open)
        if (out) { await out.close().catch(() => {}); await fsp.unlink(target).catch(() => {}); }
      }
    }
    return { made, skipped };
  } finally { await fh.close(); }
}

module.exports = { writeZip, readZip, extract, safeParts, MAX_BYTES, MAX_ENTRIES };
