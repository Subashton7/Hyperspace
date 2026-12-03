// LAPTOP JOBS for the phone (2026-11-30, "laptop power" round 1). The phone asks, the laptop does the work:
//   CONVERT & SHRINK  shrink a video, pull the audio out of a clip, photos into one PDF, resize pictures (the one ffmpeg)
//   DOWNLOAD          a link pasted on the phone is saved into Downloads (files only, never opened by itself)
//   CLIPBOARD         text or a link from the phone onto the laptop's clipboard (a link can open in the laptop's
//                     browser), and the laptop's clipboard text back to the phone, only when the phone asks
// Every job has an id, a kind, progress, a result and CANCEL, and sends a "job" event to the phone when it changes.
// Everything goes through the phone link's /api/call allowlist (src/remote.js): same key, doors and lockout.
// Files: only inside the FILES folders (src/phone-files.js resolve), results next to the source or in Downloads.
// Kept apart from main.js so it can be tested without Electron (scripts/test-phone-jobs.js).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const net = require('net');
const dns = require('dns');
const { route } = require('./route-log'); // ROUTING MAP: one line per CPU/GPU choice
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { cleanName } = require('./phone-files');

// what ffmpeg may read, and with which reader. The reader is fixed by the file's ending (never guessed from the
// contents), and only plain files may be opened, so a renamed playlist can't make ffmpeg fetch anything else
const VIDEO_IN = { '.mp4': 'mov', '.m4v': 'mov', '.mov': 'mov', '.webm': 'matroska', '.mkv': 'matroska', '.avi': 'avi' };
const IMAGE_IN = { '.jpg': 'jpeg_pipe', '.jpeg': 'jpeg_pipe', '.png': 'png_pipe', '.webp': 'webp_pipe', '.bmp': 'bmp_pipe', '.gif': 'gif', '.tif': 'tiff_pipe', '.tiff': 'tiff_pipe', '.heic': 'mov', '.heif': 'mov' };
const SIZES = [1080, 1600, 2400]; // RESIZE: the longest side, in pixels
const KEEP_FREE = 2 * 1024 ** 3; // never fill the laptop's drive past this
const DL_MAX = 4 * 1024 ** 3; // the biggest download
const DL_IDLE = 30e3; // a download that sends nothing for this long is stopped
const DL_TOTAL = 6 * 3600e3; // and any download still going after this long
const FF_MAX = 2 * 3600e3; // one ffmpeg run, at most
const HOPS = 5; // redirects followed
const CLIP_MAX = 100000; // characters, either way
const KEEP_JOBS = 40;
const LANES = { cpu: 1, net: 2, act: 1, quick: 3, disk: 1 }; // one ffmpeg at a time; two downloads; one ONE-TAP script; lock / sleep / open never wait behind a script; one big phone MOVE / COPY
const QUEUE_MAX = 20; // jobs waiting or running

// ---------------- which addresses a download may reach ----------------
// Only the open internet: never this laptop, the home network, Tailscale devices, or anything local or reserved.
// Checked on the address the name really points to (after the DNS lookup), and on every redirect.
// (two lists: Node checks an IPv4 address against IPv6 rules too, as if mapped, so one list would block everything)
const BLOCK4 = new net.BlockList(), BLOCK6 = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) BLOCK4.addSubnet(a, n, 'ipv4');
// (::/96 covers :: and ::1 and the old IPv4-compatible form; ::ffff:0:0/96 every IPv4-mapped one; NAT64, Teredo and
// 6to4 can carry a private IPv4 inside, so they are refused whole)
for (const [a, n] of [['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32], ['2001:db8::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]]) BLOCK6.addSubnet(a, n, 'ipv6');
// the networks this laptop sits on right now (a printer or NAS can have a public-looking IPv6 address at home)
function ownNets() {
  const b = new net.BlockList();
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) {
    if (!a.cidr || a.internal) continue;
    const [addr, bits] = a.cidr.split('/');
    try { b.addSubnet(addr.replace(/%.*$/, ''), +bits, a.family === 'IPv6' || a.family === 6 ? 'ipv6' : 'ipv4'); } catch {}
  }
  return b;
}
function isBlockedIp(ip) {
  const a = String(ip || '').replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const v = net.isIP(a);
  if (!v) return true; // (not an address at all: refused)
  try { const own = ownNets(); return v === 4 ? BLOCK4.check(a, 'ipv4') || own.check(a, 'ipv4') : BLOCK6.check(a, 'ipv6') || own.check(a, 'ipv6'); } catch { return true; }
}

// a DNS lookup that refuses names pointing anywhere private (all answers checked, not just the first). Node's http calls
// this for each connection it makes, so the address checked is the address connected to (no second lookup to trick)
function guardedLookup(blocked, lookup = dns.lookup) {
  return (host, opts, cb) => {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    lookup(host, { all: true, verbatim: true, family: opts?.family || 0 }, (err, addrs) => {
      if (err) return cb(err);
      if (!addrs.length || addrs.some((x) => blocked(x.address))) return cb(Object.assign(new Error('that link points to a private or local address'), { code: 'EHSPRIVATE' }));
      if (opts?.all) return cb(null, addrs);
      cb(null, addrs[0].address, addrs[0].family);
    });
  };
}

// a pasted link → a URL the laptop may fetch (or a plain reason why not)
function checkUrl(s, blocked = isBlockedIp) {
  let u;
  try { u = new URL(String(s || '').trim()); } catch { throw new Error("that isn't a link"); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('only http and https links');
  if (u.username || u.password) throw new Error('links with a name or password in them are refused');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host) throw new Error("that isn't a link");
  if (net.isIP(host) && blocked(host)) throw new Error('that link points to a private or local address');
  if (/^localhost$|\.localhost$|\.local$|\.internal$|\.home\.arpa$/i.test(host)) throw new Error('that link points to a private or local address');
  u.hash = '';
  return u;
}

// the file name a download should get: what the server says, else the end of the address, else the site's name
const TYPE_EXT = { 'application/pdf': '.pdf', 'application/zip': '.zip', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp',
  'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/flac': '.flac', 'audio/mp4': '.m4a', 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'text/plain': '.txt', 'text/csv': '.csv', 'application/json': '.json' };
// downloads keep their ending only when it is a plain file type; anything else (programs, installers, scripts, disk
// images, macro documents...) gets ".txt" added, so a double-click can't run it
const DL_SAFE = /\.(pdf|jpe?g|png|gif|webp|heic|heif|bmp|tiff?|mp3|wav|flac|m4a|aac|ogg|opus|aiff?|mp4|m4v|mov|webm|mkv|avi|zip|rar|7z|txt|csv|json|md|srt|cue|m3u8?|nfo|docx|xlsx|pptx|odt|ods|odp|rtf|epub|psd|ai|eps|blend|als|alp|adg|flp|mid|midi|vital|fxp|ttf|otf|woff2?)$/i;
function downloadName(u, headers) {
  let name = '';
  const cd = String(headers['content-disposition'] || '');
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(cd), plain = /filename\s*=\s*"?([^";]+)"?/i.exec(cd);
  try { if (star) name = decodeURIComponent(star[1].trim()); } catch {}
  if (!name && plain) name = plain[1].trim();
  if (!name) { const last = u.pathname.split('/').filter(Boolean).pop() || ''; try { name = decodeURIComponent(last); } catch { name = last; } }
  if (!name) name = `download (${u.hostname})`; // (not the bare site name: "x.com" would look like a program)
  const type = String(headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!path.extname(name) && TYPE_EXT[type]) name += TYPE_EXT[type];
  const clean = cleanName(name, 'download');
  return DL_SAFE.test(clean) ? clean : `${clean}.txt`;
}

// ---------------- a PDF out of JPEG pictures (no library: one JPEG per page, A4, fitted with a small margin) ----------------
function jpegInfo(buf) {
  for (let i = 2; i + 9 < buf.length;) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), comps: buf[i + 9] };
    }
    i += 2 + len;
  }
  return null;
}
class PdfWriter {
  constructor(fh, pages) { this.fh = fh; this.pos = 0; this.offs = []; this.pages = pages; this.n = 0; }
  async put(b) {
    if (typeof b === 'string') b = Buffer.from(b, 'latin1');
    for (let off = 0; off < b.length;) { const { bytesWritten } = await this.fh.write(b, off, b.length - off); if (!bytesWritten) throw new Error("couldn't write the PDF"); off += bytesWritten; }
    this.pos += b.length;
  }
  async obj(num, parts) { this.offs[num] = this.pos; await this.put(`${num} 0 obj\n`); for (const p of parts) await this.put(p); await this.put('\nendobj\n'); }
  async start() {
    await this.put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    await this.obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
    await this.obj(2, [`<< /Type /Pages /Count ${this.pages} /Kids [${Array.from({ length: this.pages }, (_, i) => `${3 + 3 * i} 0 R`).join(' ')}] >>`]);
  }
  async page(jpg) {
    const im = jpegInfo(jpg);
    if (!im || !im.w || !im.h || ![1, 3].includes(im.comps)) throw new Error('a picture came out unreadable');
    const i = this.n++, p = 3 + 3 * i, land = im.w > im.h, PW = land ? 842 : 595, PH = land ? 595 : 842, M = 18;
    const s = Math.min((PW - 2 * M) / im.w, (PH - 2 * M) / im.h), dw = im.w * s, dh = im.h * s;
    await this.obj(p, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im${i} ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`]);
    const cs = `q ${dw.toFixed(2)} 0 0 ${dh.toFixed(2)} ${((PW - dw) / 2).toFixed(2)} ${((PH - dh) / 2).toFixed(2)} cm /Im${i} Do Q`;
    await this.obj(p + 1, [`<< /Length ${cs.length} >>\nstream\n`, cs, '\nendstream']);
    await this.obj(p + 2, [`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.comps === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream']);
  }
  async end() {
    if (this.n !== this.pages) throw new Error('not every picture made it in');
    const xref = this.pos, total = 3 + 3 * this.pages;
    let t = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let k = 1; k < total; k++) t += `${String(this.offs[k]).padStart(10, '0')} 00000 n \n`;
    await this.put(`${t}trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  }
}

module.exports = function phoneJobs({ files, ffmpeg, send = () => {}, clipboard, openExternal, notify = () => {}, blocked = isBlockedIp, lookup = dns.lookup, dlMax = DL_MAX } = {}) {
  const jobs = new Map(); // id → job (newest last)
  const running = { cpu: 0, net: 0, act: 0, quick: 0, disk: 0 };
  const sent = new Map(); // id → last progress event time (progress is sent at most ~1.5 times a second)

  const pub = (j) => ({ id: j.id, kind: j.kind, title: j.title, state: j.state, pct: j.pct, note: j.note, result: j.result || null, error: j.error || null, at: j.at, end: j.end || 0 });
  function tell(j, force) {
    const now = Date.now();
    if (!force && now - (sent.get(j.id) || 0) < 700) return;
    sent.set(j.id, now);
    try { send('job', pub(j)); } catch {}
  }
  function trim() {
    const done = [...jobs.values()].filter((j) => j.end);
    while (jobs.size > KEEP_JOBS && done.length) { const j = done.shift(); jobs.delete(j.id); sent.delete(j.id); }
  }
  function add(kind, lane, title, work) {
    const active = [...jobs.values()].filter((j) => !j.end).length;
    if (active >= QUEUE_MAX) throw new Error(`already ${QUEUE_MAX} jobs waiting: let some finish first`);
    const j = { id: crypto.randomBytes(8).toString('hex'), kind, lane, title, state: 'waiting', pct: null, note: 'waiting for its turn', at: Date.now(), work, stop: null, cancelled: false };
    jobs.set(j.id, j); trim(); tell(j, true); pump();
    return pub(j);
  }
  function finish(j, state, extra = {}) {
    if (j.end) return;
    Object.assign(j, { state, end: Date.now(), stop: null }, extra);
    if (state === 'done') j.pct = 1;
    running[j.lane]--; tell(j, true); pump();
  }
  let closing = false;
  function pump() {
    if (closing) return;
    for (const j of jobs.values()) {
      if (j.state !== 'waiting' || running[j.lane] >= LANES[j.lane]) continue;
      running[j.lane]++; j.state = 'running'; j.note = 'starting…'; tell(j, true);
      Promise.resolve().then(() => j.work(j)).then((result) => finish(j, 'done', { result, note: result?.note || 'done' }),
        (e) => finish(j, j.cancelled ? 'cancelled' : 'failed', { note: j.cancelled ? 'cancelled' : '', error: j.cancelled ? null : plainError(e) }));
    }
  }
  // what went wrong, in a line, without the laptop's folder names
  const plainError = (e) => String(e?.message || e || 'failed').replace(/(['"])([a-z]:\\[^'"]*)\1/gi, (m, q, p) => q + path.basename(p) + q).replace(/[a-z]:\\[^\s'"]*/gi, (p) => path.basename(p)).replace(/\s+/g, ' ').trim().slice(0, 200);
  const progress = (j, pct, note) => { if (j.end) return; if (pct != null) j.pct = Math.max(0, Math.min(0.999, pct)); if (note) j.note = note; tell(j); };
  const checkCancel = (j) => { if (j.cancelled) throw new Error('cancelled'); };

  // ---------------- files: in, out ----------------
  // (each item is { root, rel } inside the FILES folders; never a path from the phone)
  function source(it, table) {
    if (!it || typeof it.root !== 'string' || typeof it.rel !== 'string') throw new Error('pick a file in FILES first');
    const real = files.resolve(it.root, it.rel);
    let st; try { st = fs.statSync(real); } catch { throw new Error('not found on the laptop'); }
    if (!st.isFile()) throw new Error('that is a folder, not a file');
    const ext = path.extname(real).toLowerCase();
    if (!table[ext]) throw new Error(`${path.basename(real)}: that kind of file can't do this`);
    return { root: it.root, real, name: path.basename(real), ext, demux: table[ext], size: st.size };
  }
  // where the result goes: next to the (first) source, or the top of Downloads
  function target(where, src) {
    if (where === 'downloads') return { root: 'downloads', dir: files.resolve('downloads', '') };
    return { root: src.root, dir: path.dirname(src.real) };
  }
  function roomFor(dir, need = 0) {
    try { const s = fs.statfsSync(dir); if (s.bavail * s.bsize - need < KEEP_FREE) throw new Error('the laptop is nearly out of space'); } catch (e) { if (/out of space/.test(e.message)) throw e; }
  }
  // a working file next to where the result goes, ending in .part (the File Router leaves those alone), never over another
  async function partFile(dir, name) {
    for (let n = 0; n < 50; n++) {
      const p = path.join(dir, `${name}.${crypto.randomBytes(3).toString('hex')}.part`);
      try { return { p, fh: await fsp.open(p, 'wx') }; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    throw new Error("couldn't make a working file");
  }
  // the finished working file takes its real name: "name", or "name (2)" … if that is taken (never over another file)
  async function place(part, dir, name) {
    const ext = path.extname(name), stem = name.slice(0, name.length - ext.length);
    for (let n = 1; n < 1000; n++) {
      const dest = path.join(dir, n === 1 ? name : `${stem} (${n})${ext}`);
      try { await fsp.link(part, dest); await fsp.unlink(part).catch(() => {}); return dest; } catch (e) {
        if (e.code === 'EEXIST') continue;
        if (!['EPERM', 'ENOTSUP', 'EXDEV', 'ENOSYS', 'EINVAL'].includes(e.code)) throw e;
        // (a drive without hard links: claim the name first, then move the work onto it)
        let fh; try { fh = await fsp.open(dest, 'wx'); } catch (e2) { if (e2.code === 'EEXIST') continue; throw e2; }
        await fh.close();
        try { await fsp.rename(part, dest); } catch (e3) { await fsp.unlink(dest).catch(() => {}); throw e3; }
        return dest;
      }
    }
    throw new Error('too many files with that name');
  }
  function resultOf(root, real, note) {
    const size = fs.statSync(real).size;
    files.added?.(root, real, size);
    return { root, rel: files.relOf(root, real), name: path.basename(real), size, note };
  }

  // ---------------- ffmpeg ----------------
  function ff() { const exe = ffmpeg(); if (!exe) throw new Error("ffmpeg isn't on the laptop yet: open VIDEO BENCH there and press GET FFMPEG"); return exe; }
  const input = (src) => ['-protocol_whitelist', 'file', '-f', src.demux, '-i', `file:${src.real}`];
  // one ffmpeg run, quietly (no window), a little below normal priority. collect: the picture comes back on stdout
  function runFf(j, args, { duration = 0, collect = false, base = 0, span = 1 } = {}) {
    checkCancel(j);
    return new Promise((ok, no) => {
      const head = ['-hide_banner', '-nostdin', '-y'];
      const p = spawn(ff(), collect ? [...head, ...args] : [...head, '-progress', 'pipe:1', '-nostats', ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
      j.stop = () => { try { p.kill(); } catch {} };
      const tooLong = setTimeout(() => { j.timedOut = true; try { p.kill(); } catch {} }, FF_MAX); // (a file that would take forever)
      let err = '', out = [], outLen = 0, dur = duration;
      p.stderr.on('data', (d) => {
        err = (err + d).slice(-6000);
        if (!dur) { const m = /Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(err); if (m) dur = +m[1] * 3600 + +m[2] * 60 + +m[3]; }
      });
      p.stdout.on('data', (d) => {
        if (collect) { outLen += d.length; if (outLen > 64 * 1024 ** 2) { try { p.kill(); } catch {} } else out.push(d); return; }
        const m = /out_time_us=(\d+)/.exec(String(d));
        if (m && dur) progress(j, base + span * Math.min(1, +m[1] / 1e6 / dur), `${Math.round(Math.min(1, +m[1] / 1e6 / dur) * 100)}%`);
      });
      p.on('error', (e) => no(new Error(`ffmpeg couldn't start: ${e.message}`)));
      p.on('close', (code) => {
        j.stop = null; clearTimeout(tooLong);
        if (j.timedOut && !j.cancelled) return no(new Error('stopped: it was taking more than 2 hours'));
        if (j.cancelled) return no(new Error('cancelled'));
        if (code === 0) return ok(collect ? Buffer.concat(out) : null);
        if (/matches no streams|Output file does not contain any stream|does not contain any stream/i.test(err)) return no(new Error('there is no sound in that clip'));
        let last = err.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !/^(Input|Output|Stream|Duration|Metadata|  )/.test(s)).pop() || `ffmpeg stopped (${code})`;
        for (const a of args) if (a.startsWith('file:')) last = last.split(a).join(path.basename(a.slice(5))).split(a.slice(5)).join(path.basename(a.slice(5))); // (names only, never folders)
        no(new Error(last));
      });
    });
  }
  async function ffToFile(j, src, outDir, name, args, opts) {
    roomFor(outDir, src.size);
    const { p, fh } = await partFile(outDir, name);
    await fh.close();
    try {
      await runFf(j, [...input(src), ...args, `file:${p}`], opts);
      checkCancel(j);
      if (!fs.statSync(p).size) throw new Error('ffmpeg made an empty file');
      return await place(p, outDir, name);
    } catch (e) { await fsp.unlink(p).catch(() => {}); throw e; }
  }
  const stemOf = (src) => src.name.slice(0, src.name.length - path.extname(src.name).length);

  // GPU video encoding (2026-12-01): SHRINK uses the NVIDIA card's video encoder (NVENC) so the laptop stays quick; CPU x264 if the
  // card is missing or fails (checked once, NO_GPU_ENCODE=1 turns it off). Same quality number (28) either way.
  let nvenc = null;
  const shrinkVideo = (cpu) => {
    if (nvenc === null && !cpu) { try { nvenc = !process.env.NO_GPU_ENCODE && spawnSync(ff(), ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=256x256:d=0.1', '-c:v', 'h264_nvenc', '-f', 'null', '-'], { windowsHide: true, timeout: 15000 }).status === 0; } catch (e) { /* no ffmpeg yet: ask again next time */ } }
    route({ job: 'Phone SHRINK (video copy)', key: 'shrink', to: nvenc && !cpu ? 'gpu' : 'cpu', was: 'cpu', why: nvenc && !cpu ? 'The graphics card has a free video encoder, about 5x faster than the CPU, and the CPU stays cool.' : cpu && nvenc ? 'The graphics card encoder failed on this file, so the same copy was redone on the CPU.' : process.env.NO_GPU_ENCODE ? 'Graphics-card encoding is switched off, so the CPU does it.' : 'No graphics-card video encoder was found, so the CPU does it.' });
    return nvenc && !cpu ? ['-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', '28', '-b:v', '0'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28'];
  };
  const CONVERT = {
    // a smaller copy for sending: the long side at most 1280 px, H.264 + AAC in an MP4 that starts playing at once
    shrink: { lane: 'cpu', max: 1, table: VIDEO_IN, title: (s) => `SHRINK · ${s[0].name}`, async run(j, srcs, where) {
      const src = srcs[0], t = target(where, src);
      const lim = "if(gte(iw,ih),trunc(min(1280,iw)/2)*2,-2)", limH = "if(gte(iw,ih),-2,trunc(min(1280,ih)/2)*2)";
      const shrinkOnce = (cpu) => ffToFile(j, src, t.dir, cleanName(`${stemOf(src)} (small).mp4`), ['-map', '0:v:0', '-map', '0:a:0?', '-vf', `scale='${lim}':'${limH}'`, ...shrinkVideo(cpu), '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-map_metadata', '-1', '-movflags', '+faststart', '-f', 'mp4']);
      let out;
      try { out = await shrinkOnce(false); }
      catch (e) { if (j.cancelled || j.timedOut || !nvenc || !/nvenc|encoder|cuda|capable devices|OpenEncodeSession/i.test(e.message)) throw e; out = await shrinkOnce(true); } // graphics card failed: same copy on the CPU
      const r = resultOf(t.root, out); r.note = `${mb(src.size)} → ${mb(r.size)}`; return r;
    } },
    // the sound of a clip as an MP3 (320k)
    audio: { lane: 'cpu', max: 1, table: VIDEO_IN, title: (s) => `AUDIO · ${s[0].name}`, async run(j, srcs, where) {
      const src = srcs[0], t = target(where, src);
      const out = await ffToFile(j, src, t.dir, cleanName(`${stemOf(src)}.mp3`), ['-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', '320k', '-f', 'mp3']);
      const r = resultOf(t.root, out); r.note = `MP3 · ${mb(r.size)}`; return r;
    } },
    // each picture no bigger than SIZE on its long side (never made bigger); PNGs stay PNG (see-through parts), the rest JPEG
    resize: { lane: 'cpu', max: 60, table: IMAGE_IN, title: (s, o) => `RESIZE ${o.size}px · ${s.length === 1 ? s[0].name : `${s.length} pictures`}`, async run(j, srcs, where, o) {
      const outs = [];
      for (const [i, src] of srcs.entries()) {
        checkCancel(j); progress(j, i / srcs.length, `${i + 1} of ${srcs.length}`);
        const png = src.ext === '.png', t = target(where, src);
        const out = await ffToFile(j, src, t.dir, cleanName(`${stemOf(src)} (${o.size}px).${png ? 'png' : 'jpg'}`), ['-frames:v', '1', '-vf', `scale='min(${o.size},iw)':'min(${o.size},ih)':force_original_aspect_ratio=decrease`,
          ...(png ? ['-c:v', 'png'] : ['-c:v', 'mjpeg', '-q:v', '3']), '-f', 'image2pipe']);
        outs.push(resultOf(t.root, out));
      }
      const r = outs[0]; r.count = outs.length; r.note = outs.length > 1 ? `${outs.length} pictures` : mb(r.size); return r;
    } },
    // photos → one PDF, one photo per page, in the order they were picked
    pdf: { lane: 'cpu', max: 60, table: IMAGE_IN, title: (s) => `PDF · ${s.length} photo${s.length > 1 ? 's' : ''}`, async run(j, srcs, where) {
      const t = target(where, srcs[0]);
      roomFor(t.dir, srcs.reduce((a, s) => a + s.size, 0));
      const name = cleanName(`${stemOf(srcs[0])}${srcs.length > 1 ? ` + ${srcs.length - 1} more` : ''}.pdf`);
      const { p, fh } = await partFile(t.dir, name);
      try {
        const pdf = new PdfWriter(fh, srcs.length);
        await pdf.start();
        for (const [i, src] of srcs.entries()) {
          checkCancel(j); progress(j, i / srcs.length, `${i + 1} of ${srcs.length}`);
          let jpg;
          try {
            jpg = await runFf(j, [...input(src), '-frames:v', '1', '-vf', "scale='min(2000,iw)':'min(2000,ih)':force_original_aspect_ratio=decrease", '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2pipe', 'pipe:1'], { collect: true });
          } catch (e) { if (j.cancelled) throw e; throw new Error(`${src.name}: couldn't read that picture`); }
          await pdf.page(jpg);
        }
        await pdf.end(); await fh.close();
        checkCancel(j);
        const out = await place(p, t.dir, name);
        const r = resultOf(t.root, out); r.note = `${srcs.length} page${srcs.length > 1 ? 's' : ''} · ${mb(r.size)}`; return r;
      } catch (e) { await fh.close().catch(() => {}); await fsp.unlink(p).catch(() => {}); throw e; }
    } },
  };
  const mb = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(b >= 100 * 1024 ** 2 ? 0 : 1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

  // ---------------- DOWNLOAD ----------------
  const lookupFn = guardedLookup(blocked, lookup);
  function fetchOnce(j, u) {
    return new Promise((ok, no) => {
      const mod = u.protocol === 'https:' ? https : http;
      const req = mod.request(u, { method: 'GET', agent: false, lookup: lookupFn, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) HYPERSPACE', Accept: '*/*', 'Accept-Encoding': 'identity' } });
      req.setTimeout(DL_IDLE, () => req.destroy(new Error('the site stopped answering')));
      req.on('response', ok);
      req.on('error', (e) => no(e.code === 'EHSPRIVATE' ? e : /ENOTFOUND|EAI_AGAIN/.test(e.code || '') ? new Error("couldn't find that site") : e));
      j.stop = () => req.destroy(new Error('cancelled'));
      req.end();
    });
  }
  async function download(j, first) {
    let u = first, res;
    for (let hop = 0; ; hop++) {
      checkCancel(j);
      res = await fetchOnce(j, u);
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (hop >= HOPS) throw new Error('that link sends you round too many times');
        u = checkUrl(new URL(res.headers.location, u).href, blocked); // (every hop is checked again, its address too)
        continue;
      }
      break;
    }
    const drop = (m) => { res.destroy(); throw new Error(m); };
    if (res.statusCode < 200 || res.statusCode > 299) drop(`the site answered ${res.statusCode}${res.statusCode === 404 ? ' (not found)' : res.statusCode === 403 ? ' (not allowed)' : ''}`);
    const type = String(res.headers['content-type'] || '').toLowerCase();
    if (/^text\/html|application\/xhtml/.test(type)) drop('that link opens a web page, not a file');
    const len = +res.headers['content-length'] || 0;
    if (len > dlMax) drop(`too big: ${mb(len)} (the most is ${mb(dlMax)})`);
    const dir = files.resolve('downloads', '');
    try { roomFor(dir, len); } catch (e) { drop(e.message); }
    const name = downloadName(u, res.headers);
    j.title = `DOWNLOAD · ${name}`;
    const { p, fh } = await partFile(dir, name);
    let got = 0;
    try {
      j.stop = () => res.destroy(new Error('cancelled'));
      res.setTimeout?.(DL_IDLE, () => res.destroy(new Error('the site stopped sending')));
      let nextLook = 256 * 1024 ** 2;
      const t0 = Date.now();
      for await (const chunk of res) {
        if (Date.now() - t0 > DL_TOTAL) throw new Error('stopped: still going after 6 hours');
        got += chunk.length;
        if (got > dlMax) throw new Error(`too big (the most is ${mb(dlMax)})`);
        await fh.write(chunk);
        if (got >= nextLook) { nextLook += 256 * 1024 ** 2; roomFor(dir); }
        progress(j, len ? got / len : null, len ? `${mb(got)} of ${mb(len)}` : mb(got));
      }
      if (len && got < len) throw new Error('the download was cut short');
      await fh.close();
      checkCancel(j);
      const out = await place(p, dir, name);
      // marked as "from the internet", like a browser download: Windows asks before running anything from it
      try { if (process.platform === 'win32') fs.writeFileSync(`${out}:Zone.Identifier`, `[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=${u.origin}/\r\n`); } catch {}
      notify(`PHONE SAVED A DOWNLOAD · ${path.basename(out)}`);
      const r = resultOf('downloads', out); r.note = `${mb(r.size)} · from ${u.hostname}`; return r;
    } catch (e) {
      await fh.close().catch(() => {}); await fsp.unlink(p).catch(() => {});
      throw j.cancelled ? new Error('cancelled') : e;
    }
  }

  // ---------------- what the phone may call ----------------
  const api = {
    jobsList: () => ({ jobs: [...jobs.values()].reverse().map(pub), ffmpeg: !!ffmpeg() }),
    jobCancel: (id) => {
      const j = jobs.get(String(id));
      if (!j) throw new Error('that job is gone');
      if (j.end) return pub(j);
      j.cancelled = true;
      if (j.state === 'waiting') { running[j.lane]++; finish(j, 'cancelled', { note: 'cancelled' }); } // (never started: nothing to stop)
      else { j.note = 'stopping…'; tell(j, true); try { j.stop?.(); } catch {} }
      return pub(j);
    },
    jobsClear: () => { for (const j of [...jobs.values()]) if (j.end) { jobs.delete(j.id); sent.delete(j.id); } return api.jobsList(); },
    // kind: shrink | audio | resize | pdf; items: [{ root, rel }] from FILES; opts: { where: 'here' | 'downloads', size }
    convertStart: (kind, items, opts) => {
      const c = Object.hasOwn(CONVERT, kind) ? CONVERT[kind] : null;
      if (!c) throw new Error('not available from the phone');
      if (!Array.isArray(items) || !items.length) throw new Error('pick a file in FILES first');
      if (items.length > c.max) throw new Error(`at most ${c.max} at a time`);
      ff();
      const o = { where: opts?.where === 'downloads' ? 'downloads' : 'here', size: SIZES.includes(+opts?.size) ? +opts.size : 1600 };
      const seen = new Set();
      const srcs = items.map((it) => source(it, c.table)).filter((s) => !seen.has(s.real) && seen.add(s.real));
      return add(kind, c.lane, c.title(srcs, o), (j) => c.run(j, srcs, o.where, o));
    },
    downloadStart: (link) => {
      const u = checkUrl(link, blocked);
      files.resolve('downloads', ''); // (the Downloads folder is there)
      return add('download', 'net', `DOWNLOAD · ${u.hostname}`, (j) => download(j, u));
    },
    // CLIPBOARD: phone → laptop. open: a single http(s) link also opens in the laptop's own browser (nothing else ever runs)
    clipSend: (text, open) => {
      const t = String(text ?? '');
      if (!t.trim()) throw new Error('nothing to send');
      if (t.length > CLIP_MAX) throw new Error('too long for the clipboard from the phone');
      let u = null;
      if (open) {
        const s = t.trim();
        if (/\s/.test(s)) throw new Error('only a single link can be opened');
        try { u = new URL(s); } catch { throw new Error("that isn't a link"); }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('only http and https links open on the laptop');
        u = checkUrl(s, blocked); // (no name or password in it, nothing on this laptop or the home network)
      }
      clipboard.writeText(t);
      if (u) { openExternal(u.href); notify(`PHONE OPENED A LINK · ${u.hostname}`); } else notify('PHONE PUT TEXT ON THE CLIPBOARD');
      return { ok: true, opened: !!u };
    },
    // CLIPBOARD: laptop → phone, only when the phone taps GET (never sent by itself)
    clipGet: () => { const t = String(clipboard.readText() || ''); notify('PHONE READ THE CLIPBOARD'); return { text: t.slice(0, CLIP_MAX), cut: t.length > CLIP_MAX }; },
  };
  // the app is closing: stop every job (their working files are removed as they stop)
  function stopAll() {
    closing = true; // (nothing new starts)
    for (const j of jobs.values()) if (j.state === 'waiting') { running[j.lane]++; j.cancelled = true; finish(j, 'cancelled', { note: 'cancelled' }); }
    for (const j of jobs.values()) if (!j.end) { j.cancelled = true; try { j.stop?.(); } catch {} }
  }
  // ONE-TAP BUTTONS (src/phone-buttons.js) run as jobs too; busy: a CONVERT job is working (SEARCH INSIDE FILES waits)
  return { api, stopAll, add, progress, busy: () => running.cpu > 0, _jobs: jobs };
};
module.exports.isBlockedIp = isBlockedIp;
module.exports.checkUrl = checkUrl;
module.exports.downloadName = downloadName;
module.exports.jpegInfo = jpegInfo;
module.exports.guardedLookup = guardedLookup;
