/* recmain.js: main side of output recording (2026-11-29). One IPC channel: vj:rec(cmd, ...args).
   Writes only inside the VJ Player videos folder, only with names made here. No delete command. */
const { app, ipcMain, shell } = require('electron');
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const GB = 1024 * 1024 * 1024, MIN_START = 5 * GB;
const sessions = new Map(); let nextId = 1; let QUIET = false; let fixChild = null;

function dir() { const d = process.env.VJ_REC_DIR || path.join(app.getPath('videos'), 'VJ Player'); fs.mkdirSync(d, { recursive: true }); return d; }
function free(d) {
  if (process.env.VJ_REC_FAKE_FREE != null && process.env.VJ_REC_FAKE_FREE !== '') return Number(process.env.VJ_REC_FAKE_FREE);
  try { const s = fs.statfsSync(d || dir()); return Number(s.bavail) * Number(s.bsize); } catch (e) { return -1; }
}
const p2 = (n) => String(n).padStart(2, '0');
function stamp() { const t = new Date(); return t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate()) + '_' + p2(t.getHours()) + '-' + p2(t.getMinutes()) + '-' + p2(t.getSeconds()); }
function uniqueName(d, prefix, ext) { let n = prefix + stamp(), name = n + ext, k = 2; while (fs.existsSync(path.join(d, name))) name = n + '_' + (k++) + ext; return name; }
function inside(d, name) { return typeof name === 'string' && name === path.basename(name) && /^VJ_[\w.-]+\.(mp4|webm|png)$/.test(name) && fs.existsSync(path.join(d, name)); }
// half-written rewrite copies left by a quit in the middle of 'fix' (our own temp names only)
function sweepLeftovers(d) { try { fs.readdirSync(d).filter(n => /^\.fixing-VJ_[\w.-]+\.(mp4|webm)$/.test(n)).forEach(n => { try { fs.unlinkSync(path.join(d, n)); } catch (e) {} }); } catch (e) {} }
function closeSession(s) { if (!s || s.closed) return; s.closed = true; try { fs.closeSync(s.fd); } catch (e) {} }

function findTool(name) { try { return require('./convert').findTool(name); } catch (e) { return name; } }
function probeDuration(file) {
  return new Promise((res) => {
    execFile(findTool('ffprobe'), ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { windowsHide: true, timeout: 60000 }, (err, out) => {
      if (err) return res(null); const v = parseFloat(String(out).trim()); res(isFinite(v) && v > 0 ? v : 0);
    });
  });
}
async function fix(d, name) {
  if (!inside(d, name) || name.endsWith('.png')) return { ok: false, error: 'bad file' };
  const src = path.join(d, name), ext = path.extname(name), tmp = path.join(d, '.fixing-' + name);
  const before = await probeDuration(src);
  if (before === null) return { ok: true, fixed: false, note: 'ffmpeg tools not found: left the file as it is' };
  const args = ['-y', '-v', 'error', '-i', src, '-c', 'copy'].concat(ext === '.mp4' ? ['-movflags', '+faststart'] : [], [tmp]);
  const run = await new Promise((res) => { fixChild = execFile(findTool('ffmpeg'), args, { windowsHide: true, timeout: 600000, maxBuffer: 1 << 22 }, (err, o, e) => { fixChild = null; res({ err, e }); }); });
  let good = false, after = null;
  try { if (!run.err && fs.existsSync(tmp) && fs.statSync(tmp).size > 1000) { after = await probeDuration(tmp); good = !!(after && after > 0 && (!before || after > before * 0.9 - 1)); } } catch (e) {}
  if (!good) { try { fs.unlinkSync(tmp); } catch (e) {} return { ok: true, fixed: false, rawDuration: before, note: 'could not rewrite the file: left the original as it is' }; }
  try { fs.renameSync(tmp, src); } catch (e) { try { fs.unlinkSync(tmp); } catch (e2) {} return { ok: true, fixed: false, note: 'could not replace the file: left the original' }; }
  return { ok: true, fixed: true, file: name, bytes: fs.statSync(src).size, rawDuration: before, duration: after };
}

async function handle(e, cmd, a, b) {
  try {
    const d = dir();
    switch (cmd) {
      case 'start': {
        for (const s of [...sessions.values()]) { closeSession(s); sessions.delete(s.id); }
        sweepLeftovers(d);
        const f = free(d);
        if (f >= 0 && f < MIN_START) return { ok: false, error: 'Not enough free disk space to record (' + (f / GB).toFixed(1) + ' GB left, ' + (MIN_START / GB) + ' GB needed). Free some space first.', free: f };
        const ext = a && a.ext === '.webm' ? '.webm' : '.mp4';
        const name = uniqueName(d, 'VJ_', ext), fd = fs.openSync(path.join(d, name), 'w'), id = nextId++;
        const s = { id, fd, file: name, bytes: 0, closed: false };
        sessions.set(id, s);
        try { e.sender.once('destroyed', () => closeSession(s)); } catch (er) {}
        return { ok: true, id, file: name, dir: d, free: f };
      }
      case 'chunk': {
        const s = sessions.get(a); if (!s || s.closed) return { ok: false, error: 'no such recording' };
        const buf = Buffer.isBuffer(b) ? b : Buffer.from(b instanceof ArrayBuffer ? new Uint8Array(b) : b);
        fs.writeSync(s.fd, buf, 0, buf.length); s.bytes += buf.length;
        return { ok: true, bytes: s.bytes, free: free(d) };
      }
      case 'stop': {
        const s = sessions.get(a); if (!s) return { ok: false, error: 'no such recording' };
        closeSession(s); sessions.delete(a);
        return { ok: true, file: s.file, bytes: s.bytes, dir: d };
      }
      case 'fix': return await fix(d, a);
      case 'still': {
        const buf = Buffer.isBuffer(a) ? a : Buffer.from(a instanceof ArrayBuffer ? new Uint8Array(a) : a || []);
        if (buf.length < 100 || buf.readUInt32BE(0) !== 0x89504e47) return { ok: false, error: 'not a PNG picture' };
        const f = free(d); if (f >= 0 && f < 1 * GB) return { ok: false, error: 'Not enough free disk space for a picture.' };
        const name = uniqueName(d, 'VJ_still_', '.png'); fs.writeFileSync(path.join(d, name), buf);
        return { ok: true, file: name, bytes: buf.length, dir: d };
      }
      case 'info': {
        let recent = []; try { recent = fs.readdirSync(d).filter(n => /^VJ_[\w.-]+\.(mp4|webm|png)$/.test(n)).map(n => { const st = fs.statSync(path.join(d, n)); return { name: n, bytes: st.size, time: st.mtimeMs }; }).sort((x, y) => y.time - x.time).slice(0, 5); } catch (er) {}
        return { ok: true, dir: d, free: free(d), recent };
      }
      case 'show': {
        if (QUIET) return { ok: true, quiet: true };
        if (!inside(d, a)) return { ok: false, error: 'file not found' };
        shell.showItemInFolder(path.join(d, a)); return { ok: true };
      }
      default: return { ok: false, error: 'unknown command: ' + cmd };
    }
  } catch (err) { return { ok: false, error: String(err && err.message || err) }; }
}
// init(): settings + finish files on quit. HYPERSPACE calls init() and routes vj:rec through its own VJ-window-only guard to handle().
let inited = false;
function init(opts) {
  QUIET = !!(opts && opts.QUIET); if (inited) return; inited = true;
  app.on('will-quit', () => { for (const s of sessions.values()) closeSession(s); if (fixChild) { try { fixChild.kill(); } catch (e) {} } });
}
function register(opts) {
  init(opts);
  try { ipcMain.removeHandler('vj:rec'); } catch (e) {}
  ipcMain.handle('vj:rec', handle);
}
module.exports = { register, init, handle };
