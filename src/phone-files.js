// FILES over the phone link: browse, search, open, save and upload inside a few chosen laptop folders
// (Music, Documents, Downloads, Pictures). Nothing outside them, nothing hidden, no shortcuts/links that lead out.
// Files stay on the laptop: the phone streams them, and keeps a copy only when you tap SAVE TO PHONE.
// Kept apart from main.js so it can be tested against real folders without starting Electron.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const DEFAULT_ROOTS = [['music', 'Music', '♫'], ['documents', 'Documents', '▤'], ['downloads', 'Downloads', '⇩'], ['pictures', 'Pictures', '◩']];
// hidden, system and tool folders never show (and can't be asked for by name)
const SKIP = /^(\.|~\$|\$recycle\.bin$|node_modules$|desktop\.ini$|thumbs\.db$|system volume information$)/i;
const BAD_NAME = /[<>:"/\\|?*\x00-\x1f]/;
const INDEX_MAX = 150000; // entries kept for search / recent, per folder (so one big folder can't crowd out the rest)
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d|conin\$|conout\$)(\.|$)/i; // Windows device names
// uploads that could run something if double-clicked on the laptop get ".txt" added, so they open as text instead
const RUNNABLE = /\.(exe|com|bat|cmd|ps1|psm1|psd1|ps1xml|psc1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|url|scr|pif|msi|msp|msix|msixbundle|appx|appxbundle|application|cpl|msc|chm|reg|jar|jnlp|dll|appref-ms|library-ms|settingcontent-ms|search-ms|scf|inf|gadget|py|pyw|xll|iqy|docm|dotm|xlsm|xltm|xlam|pptm|potm|ppam|sldm)$/i;
const INDEX_AGE = 10 * 60e3; // look again after this long

// what a file is, for the icon and how the phone shows it
const KINDS = {
  audio: /\.(mp3|wav|flac|m4a|aac|ogg|opus|aif|aiff)$/i,
  image: /\.(png|jpe?g|gif|webp|heic|bmp)$/i,
  video: /\.(mp4|m4v|mov|webm)$/i,
  pdf: /\.pdf$/i,
  text: /\.(txt|md|csv|log|json|srt|cue|m3u8?|nfo|ini|ya?ml)$/i,
};
const RECENT = /\.(mp3|wav|flac|m4a|aac|ogg|opus|aif|aiff|png|jpe?g|gif|webp|heic|mp4|m4v|mov|webm|mkv|pdf|docx?|xlsx?|pptx?|txt|zip|rar|7z|psd|ai|blend|als|flp|exe)$/i;
const kindOf = (name) => Object.keys(KINDS).find((k) => KINDS[k].test(name)) || 'file';
// a name that is safe to create in one of the folders: no folder parts, no characters Windows refuses, not hidden,
// not a device name, and anything that could run when double-clicked gets ".txt" added (uploads, downloads, jobs)
function cleanName(name, fallback = 'file') {
  let clean = path.basename(String(name || '').replace(/\\/g, '/')).replace(new RegExp(BAD_NAME.source, 'g'), '_').replace(/[. ]+$/, '').slice(0, 180) || fallback;
  if (SKIP.test(clean)) clean = `_${clean.replace(/^[.~$]+/, '')}`;
  if (RESERVED.test(clean)) clean = `_${clean}`;
  if (RUNNABLE.test(clean)) clean += '.txt';
  return clean;
}

// how the phone link serves each kind. Only these open in the browser; everything else (web pages, SVG, scripts,
// documents) comes down as a download, so nothing from a folder can ever run inside the HYPERSPACE page
const INLINE = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.aif': 'audio/aiff', '.aiff': 'audio/aiff',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic', '.bmp': 'image/bmp',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.pdf': 'application/pdf',
};
const contentType = (file) => {
  const ext = path.extname(file).toLowerCase();
  if (INLINE[ext]) return { type: INLINE[ext], inline: true };
  if (KINDS.text.test(file)) return { type: 'text/plain; charset=utf-8', inline: true };
  return { type: 'application/octet-stream', inline: false };
};

module.exports = function phoneFiles({ home = os.homedir(), stateFile, roots, thumb = null, driveStamp = null } = {}) {
  const ROOTS = (roots || DEFAULT_ROOTS.map(([id, dir, icon]) => ({ id, name: dir.toUpperCase(), icon, dir: path.join(home, dir) })));
  const rootOf = (id) => { const r = ROOTS.find((x) => x.id === id); if (!r) throw new Error('no such folder'); return r; };
  const realRoot = (r) => { try { return fs.realpathSync.native(r.dir); } catch { return null; } };
  const inside = (base, p) => p === base || p.startsWith(base + path.sep);
  const parts = (rel) => String(rel || '').split(/[\\/]+/).filter(Boolean);

  // rootId + "a/b/c.mp3" → the real file on disk, only if it is really inside that folder
  function resolve(rootId, rel) {
    const base = realRoot(rootOf(rootId));
    if (!base) throw new Error('that folder is missing on the laptop');
    const ps = parts(rel);
    if (ps.some((p) => p === '..' || p === '.' || BAD_NAME.test(p) || SKIP.test(p) || RESERVED.test(p))) throw new Error('not available from the phone');
    let real;
    try { real = fs.realpathSync.native(path.join(base, ...ps)); } catch { throw new Error('not found on the laptop'); }
    if (!inside(base, real)) throw new Error('not available from the phone'); // (a shortcut/junction leading out)
    // and the real names on the way, not just the typed ones (a short name like NODE_M~1 can't reach a hidden folder)
    if (path.relative(base, real).split(path.sep).some((p) => p && SKIP.test(p))) throw new Error('not available from the phone');
    return real;
  }
  const relOf = (rootId, real) => path.relative(realRoot(rootOf(rootId)), real).split(path.sep).join('/');

  // ---- pins (kept on the laptop, so every phone sees the same ones) ----
  // (a damaged file falls back to the copy from the save before, so pins and the photo list aren't wiped)
  const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  const loadState = () => { try { return readJson(stateFile); } catch { try { return readJson(`${stateFile}.bak`); } catch { return {}; } } };
  const saveState = (s) => {
    if (!stateFile) return;
    try { readJson(stateFile); fs.copyFileSync(stateFile, `${stateFile}.bak`); } catch {}
    const tmp = `${stateFile}.tmp`; fs.writeFileSync(tmp, JSON.stringify(s, null, 1)); fs.renameSync(tmp, stateFile);
  };

  // ---- the index behind search + recent: walked in the background, never blocks a call ----
  const IX = { items: [], at: 0, building: null, totals: {} };
  async function walk() {
    const items = [], totals = {};
    for (const r of ROOTS) {
      const base = realRoot(r); totals[r.id] = { files: 0, bytes: 0 };
      if (!base) continue;
      const stack = [''], cap = items.length + INDEX_MAX;
      while (stack.length && items.length < cap) {
        const rel = stack.pop();
        let ents; try { ents = await fsp.readdir(path.join(base, rel), { withFileTypes: true }); } catch { continue; }
        for (const e of ents) {
          if (SKIP.test(e.name) || e.isSymbolicLink()) continue; // (junctions/shortcuts: never followed)
          const r2 = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) { stack.push(r2); items.push({ root: r.id, rel: r2, name: e.name, dir: true }); continue; }
          if (!e.isFile()) continue;
          let st; try { st = await fsp.stat(path.join(base, r2)); } catch { continue; }
          totals[r.id].files++; totals[r.id].bytes += st.size;
          items.push({ root: r.id, rel: r2, name: e.name, size: st.size, mtime: st.mtimeMs });
        }
      }
    }
    IX.items = items; IX.totals = totals; IX.at = Date.now(); IX.peek = null;
  }
  // PREVIEWS: for every folder, its newest few pictures anywhere inside it (sub-folders too), so a folder row can show
  // what is in there without opening five folders deep. Built once per walk, from the walk itself.
  const PEEK_N = 4, PEEKABLE = /\.(jpe?g|png|gif|webp|heic|bmp)$/i;
  function peeks() {
    if (IX.peek) return IX.peek;
    const m = new Map(); // "root|rel of a folder" → [{ rel, mtime }] newest first, at most PEEK_N
    for (const it of IX.items) {
      if (it.dir || !PEEKABLE.test(it.name)) continue;
      const ps = it.rel.split('/');
      for (let d = 1; d < ps.length; d++) {
        const k = `${it.root}|${ps.slice(0, d).join('/')}`;
        let l = m.get(k); if (!l) m.set(k, (l = []));
        if (l.length < PEEK_N) { l.push(it); l.sort((a, b) => b.mtime - a.mtime); }
        else if (it.mtime > l[PEEK_N - 1].mtime) { l[PEEK_N - 1] = it; l.sort((a, b) => b.mtime - a.mtime); }
      }
    }
    IX.peek = m;
    return m;
  }
  // a small JPEG of a picture, video or PDF (main.js makes it with Windows' own thumbnails), kept in memory a while
  const THUMB_OK = /\.(jpe?g|png|gif|webp|heic|bmp|mp4|m4v|mov|webm|pdf)$/i;
  const thumbs = new Map(); // "real|size|mtime|w" → data: URL ('' = none; { until } = timed out, try again later)
  const making = new Map(); // the same key asked twice at once: one job
  let running = 0; const waitq = []; // at most 3 previews made at once, across every call
  const THUMB_SIZE = { image: 40 * 1024 ** 2, video: 4 * 1024 ** 3, pdf: 60 * 1024 ** 2 };
  // the file's first bytes must match its ending, so a renamed program or junk never reaches a picture reader
  const magicOk = (b, name) => {
    const n = name.toLowerCase(), s4 = b.subarray(4, 8).toString('latin1');
    if (/\.jpe?g$/.test(n)) return b[0] === 0xff && b[1] === 0xd8;
    if (/\.png$/.test(n)) return b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
    if (/\.gif$/.test(n)) return b.subarray(0, 3).toString('latin1') === 'GIF';
    if (/\.webp$/.test(n)) return b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP';
    if (/\.bmp$/.test(n)) return b.subarray(0, 2).toString('latin1') === 'BM';
    if (/\.pdf$/.test(n)) return b.subarray(0, 5).toString('latin1') === '%PDF-';
    if (/\.webm$/.test(n)) return b.subarray(0, 4).toString('hex') === '1a45dfa3';
    if (/\.(heic|mp4|m4v|mov)$/.test(n)) return s4 === 'ftyp' || (/\.mov$/.test(n) && /^(moov|mdat|wide|free|skip)$/.test(s4));
    return false;
  };
  async function thumbOf(real, w) {
    let st; try { st = await fsp.stat(real); } catch { return null; }
    if (!st.isFile() || st.size > (THUMB_SIZE[kindOf(real)] || 0)) return null;
    const k = `${real}|${st.size}|${st.mtimeMs}|${w}`;
    if (thumbs.has(k)) {
      const v = thumbs.get(k);
      if (typeof v === 'string') { thumbs.delete(k); thumbs.set(k, v); return v || null; }
      if (v.until > Date.now()) return null; // (timed out a moment ago: not again yet)
    }
    if (making.has(k)) return making.get(k);
    const job = (async () => {
      let head = Buffer.alloc(16);
      try { const fh = await fsp.open(real, 'r'); try { await fh.read(head, 0, 16, 0); } finally { await fh.close(); } } catch { return null; }
      if (!magicOk(head, real)) { thumbs.set(k, ''); return null; }
      if (running >= 3) await new Promise((r) => waitq.push(r));
      running++;
      let url = '', timedOut = false;
      try {
        const jpg = await Promise.race([thumb(real, w), new Promise((r) => setTimeout(() => { timedOut = true; r(null); }, 6000))]);
        if (jpg && jpg.length) url = `data:image/jpeg;base64,${jpg.toString('base64')}`;
      } catch {} finally { running--; const next = waitq.shift(); if (next) next(); }
      thumbs.set(k, timedOut && !url ? { until: Date.now() + 5 * 60e3 } : url);
      while (thumbs.size > 800) thumbs.delete(thumbs.keys().next().value);
      return url || null;
    })().finally(() => making.delete(k));
    making.set(k, job);
    return job;
  }
  function index() {
    if (!IX.building && Date.now() - IX.at > INDEX_AGE) IX.building = walk().catch(() => {}).finally(() => { IX.building = null; });
    return IX.at ? Promise.resolve() : IX.building; // the first time, wait for it; after that, answer with the last one
  }
  const pub = (it) => ({ root: it.root, rel: it.rel, name: it.name, dir: !!it.dir, size: it.size, mtime: it.mtime, kind: it.dir ? 'dir' : kindOf(it.name) });

  const api = {
    // the four folders, their sizes, pins
    filesRoots: async () => {
      index(); // (warm it up; the sizes fill in once it has run)
      const pins = (loadState().pins || []).filter((p) => { try { resolve(p.root, p.rel); return true; } catch { return false; } })
        .map((p) => { const real = resolve(p.root, p.rel); const dir = fs.statSync(real).isDirectory(); return { root: p.root, rel: p.rel, name: path.basename(real), dir, kind: dir ? 'dir' : kindOf(real), where: rootOf(p.root).name }; });
      return { roots: ROOTS.map((r) => ({ id: r.id, name: r.name, icon: r.icon, there: !!realRoot(r), ...(IX.totals[r.id] || {}) })), pins, indexed: !!IX.at };
    },
    // one folder's contents: folders first, then files, A–Z (or newest first)
    filesList: async (rootId, rel, sort) => {
      const dir = resolve(rootId, rel);
      if (!fs.statSync(dir).isDirectory()) throw new Error('not a folder');
      const ents = await fsp.readdir(dir, { withFileTypes: true });
      const out = [];
      for (const e of ents) {
        if (SKIP.test(e.name) || e.isSymbolicLink() || !(e.isDirectory() || e.isFile())) continue;
        let st = null; try { st = await fsp.stat(path.join(dir, e.name)); } catch { continue; }
        const r2 = rel && parts(rel).length ? `${parts(rel).join('/')}/${e.name}` : e.name;
        out.push(pub({ root: rootId, rel: r2, name: e.name, dir: e.isDirectory(), size: e.isFile() ? st.size : undefined, mtime: st.mtimeMs }));
      }
      // (folders: the newest pictures inside them, for the previews; once the background walk has run)
      if (IX.at) { const pm = peeks(); for (const it of out) if (it.dir) { const l = pm.get(`${rootId}|${it.rel}`); if (l) it.peek = l.map((x) => x.rel); } }
      else index();
      const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      out.sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : sort === 'new' ? (b.mtime || 0) - (a.mtime || 0) : byName(a, b)));
      return { root: rootId, rel: relOf(rootId, dir), items: out.slice(0, 3000), total: out.length };
    },
    // every word has to appear somewhere in the name or its folder path
    filesSearch: async (q) => {
      const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
      if (!words.length) return { items: [] };
      await index();
      const hits = [];
      for (const it of IX.items) {
        const hay = `${it.root}/${it.rel}`.toLowerCase();
        if (words.every((w) => hay.includes(w))) { hits.push(it); if (hits.length >= 300) break; }
      }
      // names that match beat paths that match
      const score = (it) => words.filter((w) => it.name.toLowerCase().includes(w)).length;
      hits.sort((a, b) => score(b) - score(a) || (b.mtime || 0) - (a.mtime || 0));
      return { items: hits.slice(0, 150).map(pub), indexing: !!IX.building };
    },
    // changed in the last 7 days, newest first: things a person makes or grabs (music, pictures, video, PDFs, office
    // files, zips), not the settings/log/notes files apps rewrite in the background every few minutes
    filesRecent: async () => {
      await index();
      const since = Date.now() - 7 * 864e5, seen = new Set();
      const items = IX.items.filter((it) => !it.dir && it.mtime >= since && RECENT.test(it.name)).sort((a, b) => b.mtime - a.mtime)
        .filter((it) => { const k = it.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
      return { items: items.slice(0, 25).map(pub) };
    },
    // PREVIEWS: small pictures for up to 30 files at once (pictures, videos, PDFs), each checked like any other file.
    // Answers { "root|rel": "data:image/jpeg;base64,…" }; a file with no preview is simply left out
    filesThumbs: async (items, w) => {
      if (!thumb) return {};
      const size = [96, 160, 320].includes(+w) ? +w : 160;
      const out = {};
      const list = (Array.isArray(items) ? items : []).slice(0, 30).filter((x) => x && typeof x.root === 'string' && typeof x.rel === 'string' && THUMB_OK.test(x.rel));
      // (three at a time: quick, without flooding the laptop)
      for (let i = 0; i < list.length; i += 3) {
        await Promise.all(list.slice(i, i + 3).map(async ({ root, rel }) => {
          let real; try { real = resolve(root, rel); } catch { return; }
          const u = await thumbOf(real, size);
          if (u) out[`${root}|${rel}`] = u;
        }));
      }
      return out;
    },
    filesPin: async (rootId, rel, on) => {
      const real = resolve(rootId, rel); const r2 = relOf(rootId, real);
      const s = loadState(); s.pins = (s.pins || []).filter((p) => !(p.root === rootId && p.rel === r2));
      if (on) s.pins.unshift({ root: rootId, rel: r2 });
      s.pins = s.pins.slice(0, 40); saveState(s);
      return { ok: true };
    },
  };

  // UPLOAD from the phone into a folder: a new file only (an existing name gets " (2)"), never over the top of one
  let uploading = false;
  async function upload(rootId, rel, name, body, limit = 4 * 1024 ** 3, expect = 0) {
    if (uploading) throw new Error('another upload is still going: try again in a moment');
    uploading = true;
    try { return await uploadOne(rootId, rel, name, body, limit, expect); } finally { uploading = false; }
  }
  async function uploadOne(rootId, rel, name, body, limit, expect) {
    const dir = resolve(rootId, rel);
    if (!fs.statSync(dir).isDirectory()) throw new Error('not a folder');
    if (expect > limit) throw new Error('too large');
    // keep at least 2 GB free on the laptop's drive
    let free = Infinity;
    try { const fsx = fs.statfsSync(dir); free = fsx.bavail * fsx.bsize; } catch {}
    if (free - expect < 2 * 1024 ** 3) throw new Error('the laptop is nearly out of space');
    const clean = cleanName(name, 'from-phone');
    const ext = path.extname(clean), stem = clean.slice(0, clean.length - ext.length);
    let fh = null, dest = null;
    for (let n = 1; n < 1000 && !fh; n++) {
      dest = path.join(dir, n === 1 ? clean : `${stem} (${n})${ext}`);
      try { fh = await fsp.open(dest, 'wx'); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    if (!fh) throw new Error('too many files with that name');
    let size = 0;
    try {
      let nextLook = 64 * 1024 ** 2;
      for await (const chunk of body) {
        size += chunk.length;
        if (size > limit) throw new Error('too large');
        await fh.write(chunk);
        // (an upload that didn't say its size up front: look at the free space again every 64 MB)
        if (size >= nextLook) {
          nextLook += 64 * 1024 ** 2;
          try { const fsx = fs.statfsSync(dir); if (fsx.bavail * fsx.bsize < 2 * 1024 ** 3) throw new Error('the laptop is nearly out of space'); } catch (e) { if (/out of space/.test(e.message)) throw e; }
        }
      }
      await fh.close();
    } catch (e) { await fh.close().catch(() => {}); await fsp.unlink(dest).catch(() => {}); throw e; }
    const rel2 = relOf(rootId, dest);
    if (IX.at) IX.items.push({ root: rootId, rel: rel2, name: path.basename(dest), size, mtime: Date.now() }); // (search / recent see it at once)
    return { ok: true, name: path.basename(dest), rel: rel2, size };
  }

  // ---- PHOTO BACKUP: iPhone photos and videos into Pictures / iPhone Backup / <year-month>, each one only once ----
  // Two ways in: the BACK UP PHOTOS button on the phone page (pairing key), or an iPhone Shortcut that runs when the
  // phone starts charging (a backup-only key that can do nothing but add photos).
  const PHOTO_DIR = 'iPhone Backup';
  const PHOTO_EXT = /\.(heic|heif|jpe?g|png|gif|webp|dng|tiff?|mov|mp4|m4v|hevc)$/i;
  const TYPE_EXT = { 'image/heic': '.heic', 'image/heif': '.heif', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'video/quicktime': '.mov', 'video/mp4': '.mp4', 'image/x-adobe-dng': '.dng', 'image/tiff': '.tiff' };
  // what the first bytes say it is (a Shortcut may send a name without an ending, or a vague type)
  const sniff = (b) => {
    if (b[0] === 0xff && b[1] === 0xd8) return '.jpg';
    if (b.slice(0, 4).toString('hex') === '89504e47') return '.png';
    if (b.slice(0, 3).toString() === 'GIF') return '.gif';
    if (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return '.webp';
    if (b.slice(4, 8).toString() === 'ftyp') {
      const brand = b.slice(8, 12).toString();
      if (/^(heic|heix|hevc|hevx|mif1|msf1)$/.test(brand)) return '.heic';
      if (brand === 'qt  ') return '.mov';
      return '.mp4';
    }
    return '';
  };
  const photoState = () => { const s = loadState(); s.photos = s.photos || {}; s.photos.have = s.photos.have || {}; return s; };
  // seen: name + size (what the phone can tell before sending). have: name + size + a fingerprint of the first 64 KB,
  // so a different photo that happens to share a name and size (camera numbers roll over, a second phone) is kept
  const photoKey = (name, size) => `${String(name || '').toLowerCase().replace(/\.[^.]+$/, '')}|${+size || 0}`;
  const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
  const month = (taken) => {
    const t = String(taken || '').replace(/\s+at\s+/i, ' ').trim();
    const now = new Date(), thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    let y, mo;
    const iso = /^(\d{4})-(\d\d)/.exec(t);
    if (iso) { y = +iso[1]; mo = +iso[2]; } else { const d = t && !isNaN(+t) ? new Date(+t) : new Date(Date.parse(t)); if (isNaN(d)) return thisMonth; y = d.getFullYear(); mo = d.getMonth() + 1; }
    // (only real months, 2000 to next year: nothing else becomes a folder)
    return y >= 2000 && y <= now.getFullYear() + 1 && mo >= 1 && mo <= 12 ? `${y}-${String(mo).padStart(2, '0')}` : thisMonth;
  };

  async function uploadPhoto(name, taken, type, body, expect = 0) {
    return uploadPhotoOne(name, taken, type, body, expect);
  }
  async function uploadPhotoOne(name, taken, type, body, expect) {
    const pics = ROOTS.find((r) => r.id === 'pictures'), base = pics && realRoot(pics);
    if (!base) throw new Error('the Pictures folder is missing on the laptop');
    // read the first piece to see what it is, then hand the whole thing on
    const it = body[Symbol.asyncIterator]();
    const first = await it.next();
    const head = first.done ? Buffer.alloc(0) : Buffer.from(first.value);
    let clean = path.basename(String(name || 'photo').replace(/\\/g, '/'));
    if (!PHOTO_EXT.test(clean)) {
      const ext = TYPE_EXT[String(type || '').split(';')[0].trim().toLowerCase()] || sniff(head);
      if (!ext) throw new Error('only photos and videos can be backed up');
      clean += ext;
    }
    const m = month(taken), rel = `${PHOTO_DIR}/${m}`;
    await fsp.mkdir(path.join(base, PHOTO_DIR, m), { recursive: true });
    const fp = crypto.createHash('sha256'); let fpLeft = 65536;
    const take = (b) => { if (fpLeft > 0) { fp.update(b.subarray(0, fpLeft)); fpLeft -= Math.min(fpLeft, b.length); } return b; };
    const rest = { async *[Symbol.asyncIterator]() { if (head.length) yield take(head); for (;;) { const n = await it.next(); if (n.done) return; yield take(Buffer.from(n.value)); } } };
    const r = await upload('pictures', rel, clean, rest, 8 * 1024 ** 3, expect);
    const s = photoState(), seen = photoKey(clean, r.size), k = `${seen}|${fp.digest('hex').slice(0, 24)}`;
    s.photos.seen = s.photos.seen || {};
    // Drop this upload ONLY when a file already on the laptop has exactly the same content (compared byte for byte). The same
    // name and size, or the same first 64 KB, is only a reason to look: a different photo that shares them is kept.
    const cands = [];
    const had = s.photos.have[k]; if (had && had !== r.rel) cands.push(had);
    for (const c of photoCheck.sameNameSize(clean, r.size)) if (c !== r.rel && !cands.includes(c)) cands.push(c);
    for (const c of cands) if (await photoCheck.identical(r.rel, c)) {
      await fsp.unlink(resolve('pictures', r.rel)).catch(() => {});
      IX.items = IX.items.filter((x) => !(x.root === 'pictures' && x.rel === r.rel));
      return { ok: true, dup: true };
    }
    s.photos.have[k] = r.rel; s.photos.seen[seen] = 1; s.photos.count = (s.photos.count || 0) + 1; s.photos.last = Date.now();
    saveState(s);
    return { ok: true, name: r.name, rel: r.rel };
  }
  // the backup-only key (only its fingerprint is kept on the laptop)
  const photoTokenOk = (t) => {
    const want = photoState().photos.token;
    if (!want || typeof t !== 'string' || t.length < 20) return false;
    const a = Buffer.from(sha(t)), b = Buffer.from(want);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  // CHECK MY PHOTOS + the backup-drive line (src/phone-photocheck.js)
  const photoCheck = require('./phone-photocheck')({ photoState, resolve, ix: () => IX, walkNow: () => walkNow(), photoDir: PHOTO_DIR, month, driveStamp });
  Object.assign(api, {
    photosStatus: async () => { if (!IX.at && !IX.building) refresh(); /* (the first look at the folders, for the drive line: the next status has it) */ const p = photoState().photos; return { count: p.count || 0, last: p.last || 0, auto: !!p.token, autoAt: p.tokenAt || 0, shortcutAt: p.shortcutAt || 0, since: photoSince(), folder: `PICTURES / ${PHOTO_DIR.toUpperCase()}`, laptopFiles: photoCheck.folderCount(), drive: photoCheck.drive(), batch: photoCheck.BATCH }; },
    // which of these [name, size, taken] the laptop really has on disk: one character each (0 there, 1 likely, 2 missing)
    photosCheck: (list) => photoCheck.check(list),
    // which of these (name, size) pairs are already on the laptop, so the phone only sends the new ones
    photosHave: async (list) => {
      const seen = photoState().photos.seen || {};
      return (Array.isArray(list) ? list.slice(0, 5000) : []).map((x) => Array.isArray(x) && !!seen[photoKey(x[0], x[1])]);
    },
    // a new backup-only key for the iPhone Shortcut (any older one stops working)
    photoKeyNew: async () => {
      const t = crypto.randomBytes(24).toString('base64url');
      const s = photoState(); s.photos.token = sha(t); s.photos.tokenAt = Date.now(); saveState(s);
      return { key: t };
    },
    photoKeyOff: async () => { const s = photoState(); delete s.photos.token; delete s.photos.tokenAt; saveState(s); return { ok: true }; },
  });
  // ONE-TAP BACKUP: the iPhone Shortcut first asks "since when?" (GET /files/photo/since), then sends only photos added to the
  // iPhone after that. Answer: when the last photo arrived, one day back for safety (a photo sent twice is dropped by the byte check
  // above), at most SINCE_MAX_DAYS back (an older gap is for CHECK MY PHOTOS). Nothing backed up yet: the last 30 days.
  const SINCE_MAX_DAYS = 60;
  function photoSince(now = Date.now()) {
    const p = photoState().photos, floor = now - SINCE_MAX_DAYS * 864e5;
    const t = p.last ? Math.max(floor, p.last - 864e5) : now - 30 * 864e5;
    const d = new Date(t), z = (n) => String(n).padStart(2, '0');
    return { at: t, text: `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`, capped: !!p.last && p.last - 864e5 < floor };
  }
  // the Shortcut (backup-only key) was heard from: lets the phone say the one-tap backup really works
  function photoShortcutSeen(sent) { const s = photoState(); s.photos.shortcutAt = Date.now(); if (sent) s.photos.shortcutSent = (s.photos.shortcutSent || 0) + 1; saveState(s); }

  // a new file made on the laptop (a download or a job's result) shows in search / recent at once
  // (dir: a new folder from the phone's FILE MANAGEMENT, src/phone-manage.js)
  const added = (rootId, real, size, dir) => {
    if (!IX.at) return;
    IX.items.push(dir ? { root: rootId, rel: relOf(rootId, real), name: path.basename(real), dir: true } : { root: rootId, rel: relOf(rootId, real), name: path.basename(real), size, mtime: Date.now() });
    IX.peek = null;
    if (!dir && IX.totals[rootId]) { IX.totals[rootId].files++; IX.totals[rootId].bytes += size || 0; }
  };
  // FILE MANAGEMENT: something (and everything inside it) is gone, or now lives somewhere else. Search, recent, the
  // folder previews, the folder sizes and the pins follow at once, without waiting for the next walk
  const under = (it, rootId, rel) => it.root === rootId && (it.rel === rel || it.rel.startsWith(`${rel}/`));
  function removed(rootId, rel) {
    if (!rel) return;
    const keep = [];
    for (const it of IX.items) {
      if (!under(it, rootId, rel)) { keep.push(it); continue; }
      if (!it.dir && IX.totals[rootId]) { IX.totals[rootId].files--; IX.totals[rootId].bytes -= it.size || 0; }
    }
    IX.items = keep; IX.peek = null;
    // (its pin stays: FILES hides a pin whose item is gone, and shows it again if the item is put back)
  }
  function moved(rootId, rel, root2, rel2) {
    if (!rel || !rel2) return;
    for (const it of IX.items) {
      if (!under(it, rootId, rel)) continue;
      if (!it.dir && rootId !== root2) {
        if (IX.totals[rootId]) { IX.totals[rootId].files--; IX.totals[rootId].bytes -= it.size || 0; }
        if (IX.totals[root2]) { IX.totals[root2].files++; IX.totals[root2].bytes += it.size || 0; }
      }
      it.root = root2; it.rel = rel2 + it.rel.slice(rel.length);
      if (it.rel === rel2) it.name = rel2.split('/').pop();
    }
    IX.peek = null;
    repin(rootId, rel, root2, rel2);
  }
  // pins that pointed at it (or inside it) follow it, or go when it is deleted
  function repin(rootId, rel, root2, rel2) {
    const s = loadState();
    if (!Array.isArray(s.pins) || !s.pins.some((p) => under(p, rootId, rel))) return;
    s.pins = s.pins.map((p) => (!under(p, rootId, rel) ? p : root2 ? { root: root2, rel: rel2 + p.rel.slice(rel.length) } : null)).filter(Boolean);
    saveState(s);
  }
  // a copied folder: look at the folders again soon (in the background), so what is inside it can be found too
  const refresh = () => { if (!IX.building && IX.at) IX.building = walk().catch(() => {}).finally(() => { IX.building = null; }); };
  // SEARCH INSIDE FILES (src/phone-content.js) walks with this same index: a fresh look now (at most once a minute)
  async function walkNow() {
    if (!IX.building && Date.now() - IX.at > 60e3) IX.building = walk().catch(() => {}).finally(() => { IX.building = null; });
    if (IX.building) await IX.building;
  }
  const rootList = () => ROOTS.map((r) => ({ id: r.id, name: r.name }));
  return { api, resolve, relOf, added, removed, moved, refresh, upload, uploadPhoto, photoTokenOk, photoSince, photoShortcutSeen, contentType, kindOf, roots: rootList, walkNow, _index: () => IX };
};
module.exports.contentType = contentType;
module.exports.cleanName = cleanName;
module.exports.SKIP = SKIP;
module.exports.BAD_NAME = BAD_NAME;
module.exports.RESERVED = RESERVED;
