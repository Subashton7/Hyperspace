// Video pipeline: turns videos the router drops into "To Convert" into HAP .mov files (Resolume plays HAP natively
// at full GPU speed) in the "File Router Final" folder. One ffmpeg at a time, low priority, never overwrites,
// never deletes: after a good encode the original moves to "Converted originals"; on failure it stays put.
// Needs ffmpeg (with the hap encoder); it is never downloaded automatically. Part of the VIDEO module (modules/video/main.js
// makes it and offers it as ctx.shared.videoPipe); ffmpeg itself is found by Core's one helper (src/ffmpeg.js, ctx.shared.ffmpeg).
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const EventEmitter = require('events');

const VIDEO_EXT = /\.(mp4|mov|webm|mkv|avi|m4v|wmv)$/i;
const FORMATS = ['hap', 'hap_alpha', 'hap_q'];
const INSTALL_CMD = 'winget install Gyan.FFmpeg';
// without a helper passed in (plain tests): a private one with the same search order
const ownFinder = () => { const h = require('../../src/ffmpeg.js').create(); return (override) => h.find('ffmpeg', override); };

function exists(f) { try { return fs.statSync(f).isFile(); } catch { return false; } }

class VidPipe extends EventEmitter {
  // base: the router's folder ("HYPERSPACE Assets"), a string or a function read each time (the router may come later)
  // findFfmpeg(override): the shared ffmpeg finder (ctx.shared.ffmpeg.find)
  constructor({ base, findFfmpeg }) {
    super();
    this._base = base;
    this.findFfmpeg = findFfmpeg || ownFinder();
    this.cfg = { enabled: true, hapFormat: 'hap', finalDir: '', ffmpegPath: '' };
    this.queue = [];      // { id, file, name, state: queued|encoding, percent, eta }
    this.current = null;
    this.child = null;
    this.running = false;
    this.log = [];
    this.warnedMissing = false;
    this.ffmpeg = null;
  }

  get base() { return typeof this._base === 'function' ? this._base() : this._base; }
  get toConvert() { return path.join(this.base, 'Video', 'To Convert'); }
  get originals() { return path.join(this.base, 'Video', 'Converted originals'); }
  get finalDir() { return this.cfg.finalDir || path.join(this.base, 'File Router Final'); }

  configure(cfg) {
    const c = { ...this.cfg, ...(cfg || {}) };
    if (!FORMATS.includes(c.hapFormat)) c.hapFormat = 'hap';
    c.enabled = c.enabled !== false;
    this.cfg = c;
    this.ffmpeg = this.findFfmpeg(c.ffmpegPath);
    if (c.enabled) this.ensureDirs();
    this.emit('change', this.status());
  }

  ensureDirs() {
    for (const d of [this.finalDir, this.toConvert, this.originals]) { try { fs.mkdirSync(d, { recursive: true }); } catch {} }
  }

  status() {
    return {
      enabled: this.cfg.enabled, hapFormat: this.cfg.hapFormat, finalDir: this.finalDir, toConvert: this.toConvert,
      ffmpeg: this.ffmpeg, installCmd: INSTALL_CMD,
      queue: this.queue.map((q) => ({ id: q.id, name: q.name, state: q.state, percent: q.percent, eta: q.eta })),
      log: this.log.slice(0, 50),
    };
  }

  note(type, data = {}) {
    const e = { type, time: Date.now(), ...data };
    if (['done', 'error'].includes(type)) { this.log.unshift(e); this.log = this.log.slice(0, 50); }
    this.emit(type, e);
    this.emit('change', this.status());
    return e;
  }

  // called with a router 'routed' entry
  onRouted(entry) {
    if (!this.cfg.enabled || !entry || entry.ruleId !== 'video' || entry.undone) return;
    this.add(entry.to);
  }

  add(file) {
    if (!this.cfg.enabled || !VIDEO_EXT.test(file)) return false;
    if (this.queue.some((q) => q.file.toLowerCase() === file.toLowerCase())) return false;
    this.ffmpeg = this.ffmpeg && exists(this.ffmpeg) ? this.ffmpeg : this.findFfmpeg(this.cfg.ffmpegPath);
    if (!this.ffmpeg) {
      this.note('missing', { file, name: path.basename(file), installCmd: INSTALL_CMD, message: 'ffmpeg not found' });
      return false;
    }
    const q = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, file, name: path.basename(file), state: 'queued', percent: 0, eta: null };
    this.queue.push(q);
    this.note('queued', { id: q.id, file, name: q.name });
    this.pump();
    return true;
  }

  // explicit user action: everything sitting in To Convert
  async convertWaiting() {
    let n = 0;
    let files = [];
    try { files = await fsp.readdir(this.toConvert); } catch {}
    for (const f of files.sort()) if (this.add(path.join(this.toConvert, f))) n++;
    return n;
  }

  cancel(id) {
    const i = this.queue.findIndex((q) => (id ? q.id === id : true));
    if (id) {
      const q = this.queue[i];
      if (!q) return false;
      if (q === this.current) { this.cancelled = q; try { this.child?.kill(); } catch {} } else { this.queue.splice(i, 1); this.note('cancelled', { id: q.id, name: q.name }); }
      return true;
    }
    // no id: cancel everything
    const cur = this.current;
    this.queue = this.queue.filter((q) => q === cur);
    if (cur) { this.cancelled = cur; try { this.child?.kill(); } catch {} }
    this.note('cancelled', {});
    return true;
  }

  async unique(target) {
    const p = path.parse(target);
    let c = target, n = 2;
    for (;;) { try { await fsp.access(c); c = path.join(p.dir, `${p.name} (${n++})${p.ext}`); } catch { return c; } }
  }

  async pump() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const q = this.queue.find((x) => x.state === 'queued');
        if (!q) break;
        this.current = q;
        try { await this.encode(q); }
        catch (e) { if (this.cancelled === q) this.note('cancelled', { id: q.id, name: q.name }); else this.note('error', { id: q.id, name: q.name, file: q.file, message: e.message }); }
        this.cancelled = null;
        this.queue = this.queue.filter((x) => x !== q);
        this.current = null;
        this.child = null;
        this.emit('change', this.status());
      }
    } finally { this.running = false; }
  }

  // ffmpeg -i prints Duration and the streams on stderr; that is all the probing needed.
  // Async (the main process must never wait on a bad file); killed after 8 s. -protocol_whitelist keeps a crafted
  // playlist-style file from making ffmpeg open other files or the internet.
  probe(file) {
    return new Promise((resolve) => {
      execFile(this.ffmpeg, ['-hide_banner', '-protocol_whitelist', 'file,pipe', '-i', file], { encoding: 'utf8', windowsHide: true, timeout: 8000, killSignal: 'SIGKILL', maxBuffer: 4e6 },
        (err, stdout, stderr) => resolve(this.parseProbe((stderr || '') + (stdout || ''))));
    });
  }
  parseProbe(t) {
    const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(t);
    const v = /Stream #[^\n]*Video:\s*([\w]+)/.exec(t);
    return {
      duration: d ? (+d[1]) * 3600 + (+d[2]) * 60 + parseFloat(d[3]) : 0,
      video: v ? v[1].toLowerCase() : null,
      audio: /Stream #[^\n]*Audio:/.test(t),
    };
  }

  async encode(q) {
    let st;
    try { st = await fsp.stat(q.file); } catch { throw new Error('the file is gone'); }
    if (!st.isFile()) throw new Error('not a file');
    this.ensureDirs();
    const info = await this.probe(q.file);
    if (!info.video) throw new Error('no video stream found (is the file complete?)');
    const stem = path.parse(q.file).name;
    const finalDir = this.finalDir;
    const out = await this.unique(path.join(finalDir, `${stem}.mov`));
    const part = `${out}.part`;
    q.state = 'encoding';
    q.t0 = Date.now();
    this.note('start', { id: q.id, name: q.name, file: q.file, out, hapFormat: this.cfg.hapFormat, duration: info.duration });
    const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe', '-i', q.file, '-map', '0:v:0'];
    if (info.audio) args.push('-map', '0:a:0');
    args.push('-vf', 'scale=trunc(iw/4)*4:trunc(ih/4)*4', '-c:v', 'hap', '-format', this.cfg.hapFormat);
    if (info.audio) args.push('-c:a', 'pcm_s16le'); else args.push('-an');
    args.push('-n', '-f', 'mov', '-progress', 'pipe:1', '-nostats', part);

    await new Promise((resolve, reject) => {
      const child = spawn(this.ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.child = child;
      try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
      let err = '', buf = '', lastEmit = 0;
      child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
      child.stdout.on('data', (d) => {
        buf += d;
        const lines = buf.split(/\r?\n/);
        buf = lines.pop();
        for (const l of lines) {
          const m = /^out_time_(?:us|ms)=(\d+)/.exec(l);
          if (!m || !info.duration) continue;
          const pct = Math.max(0, Math.min(99, (+m[1] / 1e6 / info.duration) * 100));
          const now = Date.now();
          if (now - lastEmit < 400) continue;
          lastEmit = now;
          q.percent = Math.round(pct * 10) / 10;
          const el = (now - q.t0) / 1000;
          q.eta = pct > 2 ? Math.round(el * (100 - pct) / pct) : null;
          this.note('progress', { id: q.id, name: q.name, percent: q.percent, eta: q.eta });
        }
      });
      child.on('error', reject);
      child.on('close', (code) => code === 0 ? resolve() : reject(new Error(this.cancelled === q ? 'cancelled' : (err.trim().split('\n').pop() || `ffmpeg exited ${code}`))));
    }).catch(async (e) => { await fsp.unlink(part).catch(() => {}); throw e; });

    await fsp.rename(part, out);
    const size = (await fsp.stat(out)).size;
    // the original steps aside (never deleted)
    let moved = null;
    try {
      moved = await this.unique(path.join(this.originals, path.basename(q.file)));
      await fsp.mkdir(this.originals, { recursive: true });
      try { await fsp.rename(q.file, moved); }
      catch (e) { if (e.code !== 'EXDEV') throw e; await fsp.copyFile(q.file, moved); await fsp.unlink(q.file); }
    } catch { moved = null; }
    q.percent = 100;
    this.note('done', { id: q.id, name: path.basename(out), source: q.name, file: out, original: moved, size, seconds: Math.round((Date.now() - q.t0) / 1000) });
  }
}

module.exports = { VidPipe, FORMATS, INSTALL_CMD };
