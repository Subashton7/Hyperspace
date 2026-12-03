// CRATE ← SoundCloud artwork, into the music file itself. rekordbox (and every other DJ app) only shows a
// cover that is inside the file's tag (MP3/WAV/AIFF: ID3 APIC, M4A: covr, FLAC: PICTURE) or that it was
// handed directly; HYPERSPACE's own artwork folder is invisible to it. So once a SoundCloud match brings a
// cover, it is written into the file by HyperCore --retag, which saves every file's old tag + covers first
// (undo: HyperCore --retag-undo <backup folder>) and refuses to touch Serato's cue/grid data. Audio is never
// re-encoded. A file that already has a cover keeps it, unless that cover was put there by us (a re-link).
// On unless switched off (CRATE settings > SOUNDCLOUD METADATA). rekordbox then shows it after "Reload Tag".
// Whole library at once: PUT COVERS INTO FILES (bulkScan, then bulkRun; only ever started by its button) and
// UNDO LAST RUN (bulkUndo), backed up to Documents\HYPERSPACE Backups\artwork into files\<stamp>-library.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tick = () => new Promise((r) => setImmediate(r));
// same folder naming as the earlier backups there (UTC, to the minute); README.txt inside has the local time
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
const CHUNK = 20; // files per HyperCore run: progress and CANCEL land between chunks, never in the middle of a file

const TAGGABLE = /\.(mp3|wav|wave|aif|aiff|m4a|mp4|flac)$/i;

// true when the file already carries a picture (read-only, a few KB to a few MB)
function hasCover(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const read = (pos, len) => { const b = Buffer.alloc(Math.max(0, Math.min(len, size - pos))); fs.readSync(fd, b, 0, b.length, pos); return b; };
    const ext = path.extname(file).toLowerCase();
    const id3Pic = (b) => b.indexOf('APIC') >= 0 || (b[3] === 2 && b.indexOf('PIC') >= 0);
    if (ext === '.mp3') {
      const h = read(0, 10);
      if (h.toString('latin1', 0, 3) !== 'ID3') return false;
      const len = ((h[6] & 0x7f) << 21) | ((h[7] & 0x7f) << 14) | ((h[8] & 0x7f) << 7) | (h[9] & 0x7f);
      return id3Pic(read(0, 10 + len));
    }
    if (/^\.(wav|wave|aif|aiff)$/.test(ext)) {
      // RIFF / FORM chunks: look inside an "id3 " / "ID3 " chunk
      const be = ext.startsWith('.aif');
      for (let pos = 12; pos + 8 <= size;) {
        const h = read(pos, 8);
        const id = h.toString('latin1', 0, 4), len = be ? h.readUInt32BE(4) : h.readUInt32LE(4);
        if (/^id3 $/i.test(id)) return id3Pic(read(pos + 8, len));
        pos += 8 + len + (len & 1);
      }
      return false;
    }
    if (ext === '.flac') {
      if (read(0, 4).toString('latin1') !== 'fLaC') return false;
      for (let pos = 4; pos + 4 <= size;) {
        const h = read(pos, 4);
        if ((h[0] & 0x7f) === 6) return true;
        if (h[0] & 0x80) return false;
        pos += 4 + h.readUIntBE(1, 3);
      }
      return false;
    }
    // MP4 / M4A: the "covr" atom lives in moov, at the start or the end of the file
    const n = 4 << 20;
    return read(0, n).indexOf('covr') >= 0 || read(Math.max(0, size - n), n).indexOf('covr') >= 0;
  } catch { return null; } finally { if (fd != null) try { fs.closeSync(fd); } catch {} }
}

class ArtEmbed extends EventEmitter {
  // toJpeg(srcPath, outPath): writes a real 500×500 JPEG (SoundCloud covers are sometimes PNG)
  constructor({ dataDir, coreExe, toJpeg, backupRoot }) {
    super();
    this.coreExe = coreExe;
    this.toJpeg = toJpeg;
    this.work = path.join(dataDir, 'art-embed-work');
    this.logFile = path.join(dataDir, 'art-embed.json');
    // dev test runs (HS_SNAPSHOT + a throwaway HS_USERDATA) keep their backups in that temp folder, not in Documents
    const devTest = process.env.HS_SNAPSHOT && process.env.HS_USERDATA && path.resolve(dataDir) === path.resolve(process.env.HS_USERDATA);
    this.backupRoot = backupRoot || (devTest ? path.join(dataDir, 'test backups')
      : path.join(os.homedir(), 'Documents', 'HYPERSPACE Backups', 'artwork into files'));
    this.log = {};
    try { this.log = JSON.parse(fs.readFileSync(this.logFile, 'utf8')); } catch {}
    this.pending = new Map();
    this.timer = null;
    this.busy = false;
    this.lastFile = path.join(dataDir, 'art-embed-last.json');
    this.bulk = { phase: 'idle', done: 0, total: 0 };
    this.bulkPlan = [];
  }

  // one HyperCore run on the files at a time (the per-match queue, the library run, a SUBASHTON cover)
  async lock() { while (this.busy) await sleep(400); this.busy = true; }
  saveLog() { try { fs.writeFileSync(this.logFile, JSON.stringify(this.log)); } catch {} }
  freeDir(base) { let d = base, i = 2; while (fs.existsSync(d)) d = `${base}-${i++}`; fs.mkdirSync(d, { recursive: true }); return d; }
  prep(it, dir, n) {
    const jpg = path.join(dir, `${n}.jpg`);
    if (it.jpeg) { fs.copyFileSync(it.art, jpg); return jpg; } // already a finished JPEG (a SUBASHTON cover)
    return this.toJpeg(it.art, jpg) ? jpg : null;
  }
  // one HyperCore --retag run; returns the lower-cased paths that did NOT get their cover. If HyperCore dies
  // part-way (seen when the PC is out of memory), files it never reached are tried once more. A file already in
  // backup.jsonl is never retagged again, because a second backup line would make UNDO restore our own cover.
  async retagChunk(plan, planFile, backup, retry = true) {
    const errs = path.join(backup, 'errors.txt');
    try { fs.rmSync(errs, { force: true }); } catch {}
    try { await this.run(['--retag', planFile, backup]); } catch (e) { if (e.code === 'ENOENT') throw new Error("HyperCore is missing, so files can't be changed"); }
    if (fs.existsSync(errs)) return new Set(fs.readFileSync(errs, 'utf8').split('\n').map((l) => l.split(': ')[0].toLowerCase()).filter(Boolean));
    let seen = new Set();
    try { seen = new Set(fs.readFileSync(path.join(backup, 'backup.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => String(JSON.parse(l).path).toLowerCase())); } catch {}
    const bad = new Set(), rest = [];
    for (const p of plan) {
      const k = p.path.toLowerCase();
      if (seen.has(k)) { if (!hasCover(p.path)) bad.add(k); } else rest.push(p);
    }
    if (rest.length && retry) {
      await sleep(1500);
      const again = planFile.replace(/\.json$/, '-again.json');
      fs.writeFileSync(again, JSON.stringify(rest.map(({ _key, ...p }) => p)));
      for (const k of await this.retagChunk(rest, again, backup, false)) bad.add(k);
    } else for (const p of rest) bad.add(p.path.toLowerCase());
    return bad;
  }
  // --retag on items [{ file, art, key, jpeg }] into one backup folder, CHUNK files per HyperCore run
  async retagInto(items, backup, { onChunk, stop } = {}) {
    let ok = 0, failed = 0;
    const work = path.join(this.work, path.basename(backup));
    try {
      for (let i = 0; i < items.length; i += CHUNK) {
        if (stop && stop()) break;
        fs.mkdirSync(work, { recursive: true });
        const plan = [];
        let k = 0;
        for (const it of items.slice(i, i + CHUNK)) {
          let jpg = null;
          try { if (fs.existsSync(it.file) && fs.existsSync(it.art)) jpg = this.prep(it, work, k++); } catch {}
          if (jpg) plan.push({ path: it.file, art: jpg, _key: it.key }); else failed++;
        }
        if (plan.length) {
          const planFile = path.join(work, 'plan.json');
          fs.writeFileSync(planFile, JSON.stringify(plan.map(({ _key, ...p }) => p)));
          try { fs.rmSync(path.join(backup, 'errors.txt'), { force: true }); } catch {}
          const bad = await this.retagChunk(plan, planFile, backup);
          for (const p of plan) {
            if (bad.has(p.path.toLowerCase())) { failed++; continue; }
            this.log[path.resolve(p.path).toLowerCase()] = { scId: p._key, at: Date.now(), backup };
            ok++;
          }
          this.saveLog();
        }
        try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
        if (onChunk) onChunk(Math.min(items.length, i + CHUNK), ok, failed);
      }
    } finally { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }
    return { ok, failed };
  }

  // ---------- whole library: PUT COVERS INTO FILES ----------
  lastRun() { try { return JSON.parse(fs.readFileSync(this.lastFile, 'utf8')); } catch { return null; } }
  bulkStatus() { const { cancel, ...b } = this.bulk; return { ...b, stopping: !!cancel, last: this.lastRun() }; }
  setBulk(p) { this.bulk = { ...this.bulk, ...p }; this.emit('bulk', this.bulkStatus()); }

  // step 1 (read-only): which tracks have a HYPERSPACE cover but none inside the file.
  // items: [{ file, art, key, jpeg, replace }]; replace = a SUBASHTON cover you chose, which may swap the file's own
  async bulkScan(items) {
    if (/scan|run|undo/.test(this.bulk.phase)) return this.bulkStatus();
    this.bulkPlan = [];
    this.setBulk({ phase: 'scan', done: 0, total: items.length, ok: 0, failed: 0, found: 0, error: null, backup: null, cancel: false, cancelled: false });
    let n = 0;
    for (const it of items) {
      if (this.bulk.cancel) break;
      n++;
      if (it.file && it.art && TAGGABLE.test(it.file)) {
        const ours = this.log[path.resolve(it.file).toLowerCase()];
        if (!(ours && ours.scId === it.key) && fs.existsSync(it.file) && fs.existsSync(it.art)) {
          const cover = hasCover(it.file);
          if (cover === false || (cover && it.replace)) this.bulkPlan.push(it);
        }
      }
      if (n % 25 === 0) { this.setBulk({ done: n, found: this.bulkPlan.length }); await tick(); }
    }
    this.setBulk({ phase: this.bulk.cancel ? 'idle' : 'ready', done: n, found: this.bulkPlan.length, cancel: false });
    return this.bulkStatus();
  }

  // step 2: you pressed START. Every file's old tag + covers are saved first (HyperCore --retag); audio untouched
  async bulkRun() {
    if (this.bulk.phase !== 'ready' || !this.bulkPlan.length) throw new Error('press CHECK MY LIBRARY first');
    const items = this.bulkPlan;
    this.bulkPlan = [];
    this.setBulk({ phase: 'run', done: 0, total: items.length, ok: 0, failed: 0, cancel: false, error: null, note: 'waiting for the file writer…' });
    await this.lock();
    try {
      const backup = this.freeDir(path.join(this.backupRoot, `${stamp()}-library`));
      fs.writeFileSync(path.join(backup, 'README.txt'), [
        'HYPERSPACE · PUT COVERS INTO FILES', `Started ${new Date().toString()}`, '',
        "backup.jsonl holds every changed file's old tags; its old covers are in pictures\\ (WAV / AIFF files are copied whole into files\\).",
        'Undo: CRATE settings > COVERS INTO FILES > UNDO LAST RUN, or HyperCore.exe --retag-undo "<this folder>".',
        'The audio itself was never changed.', '', 'Files:', ...items.map((it) => it.file), ''].join('\r\n'));
      this.setBulk({ backup, note: null });
      const r = await this.retagInto(items, backup, {
        stop: () => this.bulk.cancel,
        onChunk: (done, ok, failed) => this.setBulk({ done, ok, failed }),
      });
      const rec = { backup, at: Date.now(), ok: r.ok, failed: r.failed, total: items.length, cancelled: !!this.bulk.cancel, undone: false };
      if (fs.existsSync(path.join(backup, 'backup.jsonl'))) fs.writeFileSync(this.lastFile, JSON.stringify(rec));
      this.setBulk({ phase: 'done', ...r, cancelled: rec.cancelled, cancel: false });
    } catch (e) {
      this.setBulk({ phase: 'done', error: e.message, cancel: false });
    } finally { this.busy = false; }
    return this.bulkStatus();
  }

  bulkCancel() {
    if (/scan|run/.test(this.bulk.phase)) this.setBulk({ cancel: true });
    else if (this.bulk.phase === 'ready') { this.bulkPlan = []; this.setBulk({ phase: 'idle' }); }
    return this.bulkStatus();
  }

  // puts back every file from one backup folder exactly as it was (tags, covers, file date)
  async undoBackup(backup) {
    if (!backup || !fs.existsSync(path.join(backup, 'backup.jsonl'))) throw new Error('that backup is gone');
    await this.lock();
    try {
      let out; // putting a file back twice is harmless, so a run that died part-way is simply run again
      try { out = await this.run(['--retag-undo', backup]); } catch (e) { if (e.code === 'ENOENT') throw new Error("HyperCore is missing, so files can't be changed"); await sleep(1500); out = await this.run(['--retag-undo', backup]); }
      const m = /UNDONE ok=(\d+) failed=(\d+)/.exec(out) || [];
      for (const [k, v] of Object.entries(this.log)) if (v.backup === backup) delete this.log[k];
      this.saveLog();
      return { ok: +m[1] || 0, failed: +m[2] || 0 };
    } finally { this.busy = false; }
  }

  async bulkUndo() {
    const last = this.lastRun();
    if (!last || last.undone) throw new Error('nothing to undo');
    if (/scan|run|undo/.test(this.bulk.phase)) throw new Error('wait for the current run to finish');
    this.setBulk({ phase: 'undo', error: null });
    try {
      const r = await this.undoBackup(last.backup);
      fs.writeFileSync(this.lastFile, JSON.stringify({ ...last, undone: Date.now(), undoOk: r.ok, undoFailed: r.failed }));
      this.setBulk({ phase: 'restored', ok: r.ok, failed: r.failed });
      return r;
    } catch (e) { this.setBulk({ phase: 'done', error: e.message }); throw e; }
  }

  // one file right now, into its own backup folder (a SUBASHTON cover you just chose)
  async embedNow(items, label) {
    await this.lock();
    try {
      const backup = this.freeDir(path.join(this.backupRoot, `${stamp()}-${label}`));
      const r = await this.retagInto(items, backup);
      return { ...r, backup };
    } finally { this.busy = false; }
  }

  // queue one file; flushed in one HyperCore run a few seconds after the last add
  add(file, art, scId, { replace = false } = {}) {
    if (!file || !art || !TAGGABLE.test(file)) return;
    this.pending.set(path.resolve(file).toLowerCase(), { file, art, scId: String(scId || ''), replace });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush().catch((e) => this.emit('error', e)), 5000);
  }

  async flush() {
    if (this.busy) { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush().catch(() => {}), 5000); return; }
    const items = [...this.pending.values()];
    this.pending.clear();
    if (!items.length) return;
    this.busy = true;
    try {
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const work = path.join(this.work, stamp);
      fs.mkdirSync(work, { recursive: true });
      const plan = [];
      for (const it of items) {
        const key = path.resolve(it.file).toLowerCase();
        const ours = this.log[key];
        if (!fs.existsSync(it.file) || !fs.existsSync(it.art)) continue;
        if (ours && ours.scId === it.scId) continue; // already has this exact cover
        const cover = hasCover(it.file);
        if (cover === null || (cover && !(it.replace && ours))) continue; // never replace a cover we didn't put there
        const jpg = path.join(work, `${plan.length}.jpg`);
        if (!this.toJpeg(it.art, jpg)) continue;
        plan.push({ path: it.file, art: jpg, _scId: it.scId });
      }
      if (!plan.length) return;
      const planFile = path.join(work, 'plan.json');
      fs.writeFileSync(planFile, JSON.stringify(plan.map(({ _scId, ...p }) => p)));
      const backup = path.join(this.backupRoot, stamp);
      const out = await this.run(['--retag', planFile, backup]);
      let bad = new Set();
      try { bad = new Set(fs.readFileSync(path.join(backup, 'errors.txt'), 'utf8').split('\n').map((l) => l.split(': ')[0].toLowerCase()).filter(Boolean)); } catch {}
      let ok = 0;
      for (const p of plan) {
        if (bad.has(p.path.toLowerCase())) continue;
        this.log[path.resolve(p.path).toLowerCase()] = { scId: p._scId, at: Date.now(), backup };
        ok++;
      }
      fs.writeFileSync(this.logFile, JSON.stringify(this.log));
      this.emit('done', { ok, failed: plan.length - ok, backup, out: out.trim().split('\n').pop() });
    } finally {
      this.busy = false;
      try { fs.rmSync(this.work, { recursive: true, force: true }); } catch {}
    }
  }

  run(args) {
    return new Promise((res, rej) => {
      const p = spawn(this.coreExe, args, { windowsHide: true });
      let out = '';
      p.stdout.on('data', (d) => { out += d; });
      p.stderr.on('data', (d) => { out += d; });
      p.on('error', rej);
      p.on('exit', (code) => (code === 0 ? res(out) : rej(new Error(out.trim().split('\n').pop() || `HyperCore exited ${code}`))));
    });
  }
}

module.exports = { ArtEmbed, hasCover, TAGGABLE };
