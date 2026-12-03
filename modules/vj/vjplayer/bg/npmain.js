// Main-process helpers for Now Playing: read-only access to HYPERSPACE's analysis cache, folder scan,
// ffmpeg decode to 8 kHz mono float (one at a time, low priority) and ID3 tags via ffprobe.
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn, execFile } = require('child_process');

function findTool(name) {
  const c = require('./convert.js'); if (c.hasShared && c.hasShared()) return c.findTool(name); // the one shared ffmpeg (src/ffmpeg.js)
  const exe = name + '.exe';
  const base = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  try {
    for (const d of fs.readdirSync(base)) {
      if (!d.startsWith('Gyan.FFmpeg')) continue;
      for (const v of fs.readdirSync(path.join(base, d))) { const p = path.join(base, d, v, 'bin', exe); if (fs.existsSync(p)) return p; }
    }
  } catch (e) {}
  return name;
}
const MUSIC = /\.(mp3|wav|flac|m4a|aac|aif|aiff|ogg|opus|wma)$/i;

// handlers(): the same calls as a plain { channel: fn } map, so HYPERSPACE can wrap each one with its own checks.
function handlers(app, dialog, opts = {}) {
  const H = {}; const ipcMain = { handle: (ch, fn) => { H[ch] = fn; } };
  // HYPERSPACE's own analysis cache: { path(lowercase): { bpm, key, len } }. Read only.
  ipcMain.handle('vj:np:hsLibrary', async () => {
    try {
      const f = opts.analysisFile || path.join(app.getPath('appData'), 'HYPERSPACE', 'analysis.json');
      const d = JSON.parse(await fs.promises.readFile(f, 'utf8'));
      return { ok: true, tracks: Object.entries(d).map(([p, v]) => ({ file: p, bpm: v.bpm, key: v.key, len: v.len })) };
    } catch (e) { return { ok: false, error: 'HYPERSPACE analysis cache not found (' + (e.code || e.message) + ')' }; }
  });
  // size + mtime for many paths (to skip tracks that are already fingerprinted)
  ipcMain.handle('vj:np:stat', async (e, paths) => {
    const out = [];
    for (const p of paths) { try { const s = await fs.promises.stat(p); out.push({ size: s.size, mtime: Math.round(s.mtimeMs) }); } catch (er) { out.push(null); } }
    return out;
  });
  // choose a folder and list the music files in it (async walk)
  ipcMain.handle('vj:np:scan', async (e, dir) => {
    try {
      if (!dir) { const r = await dialog.showOpenDialog({ properties: ['openDirectory'], title: 'Choose your music folder' }); if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true }; dir = r.filePaths[0]; }
      const out = []; const stack = [dir];
      while (stack.length) {
        const d = stack.pop(); let ents; try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch (er) { continue; }
        for (const en of ents) { const p = path.join(d, en.name); if (en.isDirectory()) stack.push(p); else if (MUSIC.test(en.name)) out.push(p); }
        await new Promise(r => setImmediate(r));
      }
      return { ok: true, dir, files: out };
    } catch (er) { return { ok: false, error: String(er.message || er) }; }
  });
  // decode a file to 8 kHz mono float32 (max 12 minutes), one decode at a time, below-normal priority
  let active = 0; const waiting = [];
  const gate = () => new Promise(res => { const go = () => { active++; res(); }; if (active < 2) go(); else waiting.push(go); });
  const release = () => { active--; const n = waiting.shift(); if (n) n(); };
  ipcMain.handle('vj:np:decode', async (e, file, maxSec) => {
    await gate();
    const job = () => new Promise((resolve) => {
      const args = ['-v', 'error', '-protocol_whitelist', 'file', '-i', file, '-vn', '-ac', '1', '-ar', '8000', '-t', String(maxSec || 720), '-f', 'f32le', '-'];
      let p; try { p = spawn(findTool('ffmpeg'), args, { windowsHide: true }); } catch (er) { return resolve({ ok: false, error: String(er.message) }); }
      try { os.setPriority(p.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (er) {}
      const chunks = []; let err = '';
      p.stdout.on('data', d => chunks.push(d)); p.stderr.on('data', d => { err += d; });
      p.on('error', er => resolve({ ok: false, error: 'Could not run ffmpeg: ' + er.message }));
      p.on('close', code => { const b = Buffer.concat(chunks); if (code === 0 && b.length > 4000) resolve({ ok: true, pcm: new Uint8Array(b.buffer, b.byteOffset, b.length - (b.length % 4)) }); else resolve({ ok: false, error: err.slice(-200) || ('ffmpeg exit ' + code) }); });
    });
    try { return await job(); } finally { release(); }
  });
  // ID3 / tags for a matched file
  ipcMain.handle('vj:np:tags', (e, file) => new Promise((resolve) => {
    execFile(findTool('ffprobe'), ['-v', 'error', '-show_entries', 'format_tags=title,artist,album', '-of', 'json', '-protocol_whitelist', 'file', file], { maxBuffer: 1 << 20, windowsHide: true }, (err, out) => {
      if (err) return resolve({ ok: false });
      try { const t = (JSON.parse(out).format || {}).tags || {}; const g = k => t[k] || t[k.toUpperCase()] || ''; resolve({ ok: true, title: g('title'), artist: g('artist') }); } catch (er) { resolve({ ok: false }); }
    });
  }));
  return H;
}
module.exports = function register(ipcMain, app, dialog) { for (const [ch, fn] of Object.entries(handlers(app, dialog))) ipcMain.handle(ch, fn); };
module.exports.handlers = handlers;
module.exports.findTool = findTool;
