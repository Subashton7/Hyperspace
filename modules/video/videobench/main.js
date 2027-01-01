// VIDEO BENCH (VIDEO module, moved from personal/videobench 2026-11-24): the ffmpeg test bench inside HYPERSPACE.
// Registered by ../main.js; its api calls keep their videobench* names. ffmpeg: the child server gets Core's one ffmpeg
// (ctx.ffmpeg = ctx.shared.ffmpeg, src/ffmpeg.js) first on its PATH, so it uses the same copy as the VJ PLAYER and the pipe.
// The bench itself lives in C:\dev\video-bench (server.js + index.html, plain Node, 127.0.0.1:8805). This addon never
// edits those files. It starts that server hidden when the tab opens, shows the page in an iframe (renderer CSP allows
// frames from 127.0.0.1:8805 only) and stops the server again when HYPERSPACE quits (unless it was already running).
// ADD FILES uses the normal Windows picker and puts a hard link (no extra disk space) in the bench's work\in folder.
// All ffmpeg work runs in the bench's own process, one job at a time, so nothing here can freeze the app.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const DEFAULT_DIR = require('../../../src/paths').fromWin('C:\\dev\\video-bench');
const PORT = +process.env.HS_VIDEOBENCH_PORT || 8805; // env override only for off-screen tests (the tab CSP allows 8805)
const BASE = `http://127.0.0.1:${PORT}/`;
const MEDIA = ['mp4', 'mov', 'm4v', 'mkv', 'webm', 'avi', 'gif', 'mp3', 'm4a', 'wav'];

function register({ app, config, dialog, shell, win, snapshot, ffmpeg }) {
  const dir = () => (config.videobench && config.videobench.dir) || DEFAULT_DIR;
  let child = null, starting = null, lastError = '';
  // most PCs never had the bench program: say so plainly, and never make its folders there
  const here = () => fs.existsSync(path.join(dir(), 'server.js'));
  const NOT_HERE = 'VIDEO BENCH needs a separate helper program that is not part of this HYPERSPACE. Nothing is broken, and there is nothing you need to fix. Everything else works without it.';
  const need = () => { if (!here()) throw new Error(NOT_HERE); };

  const alive = () => new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/files', timeout: 1500 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false)); req.on('timeout', () => { req.destroy(); resolve(false); });
  });
  const nodeBin = () => {
    for (const d of (process.env.PATH || '').split(path.delimiter)) { const f = path.join(d, process.platform === 'win32' ? 'node.exe' : 'node'); if (d && fs.existsSync(f)) return f; }
    for (const f of ['C:\\Program Files\\nodejs\\node.exe', 'C:\\Program Files (x86)\\nodejs\\node.exe']) if (fs.existsSync(f)) return f;
    return null;
  };

  async function ensureServer() {
    if (await alive()) return { ok: true, url: BASE };
    const js = path.join(dir(), 'server.js');
    if (!here()) return { ok: false, missing: true, msg: NOT_HERE };
    const node = nodeBin();
    if (!node) return { ok: false, msg: 'VIDEO BENCH needs Node.js, and it was not found on this PC. Install Node.js (nodejs.org, the LTS button), then press RETRY.' };
    if (!child) {
      lastError = '';
      try {
        child = spawn(node, [js], { cwd: dir(), stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, env: { ...(ffmpeg ? ffmpeg.env() : process.env), VB_PORT: String(PORT) } });
        child.stderr.on('data', (d) => { lastError = (lastError + d).slice(-600); });
        child.on('error', (e) => { lastError = e.message; child = null; });
        child.on('exit', () => { child = null; });
      } catch (e) {
        child = null;
        return { ok: false, msg: 'VIDEO BENCH did not start: ' + e.message + (/UNKNOWN/.test(e.message) ? ' (the PC is very low on memory: close something big, then press RETRY)' : '') };
      }
    }
    for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 200)); if (await alive()) return { ok: true, url: BASE }; if (!child) break; }
    return { ok: false, msg: /EADDRINUSE/.test(lastError)
      ? `Something else is using port ${PORT}, so VIDEO BENCH could not start. Close the other program (or restart the PC), then press RETRY.`
      : 'VIDEO BENCH did not start. Press RETRY.' + (lastError ? ' (Details: ' + lastError.trim().split('\n').pop().slice(0, 200) + ')' : '') };
  }
  const start = () => (starting = starting || ensureServer().finally(() => { starting = null; }));
  app.on('will-quit', () => { if (child) { try { child.kill(); } catch {} child = null; } });

  const frameInfo = async () => { // dev check only (HS_SNAPSHOT runs)
    const w = win(); if (!w) return null;
    const f = w.webContents.mainFrame.framesInSubtree.find((x) => x.url.startsWith(BASE));
    if (!f) return { found: false };
    return { found: true, url: f.url, text: await f.executeJavaScript('document.title + " | " + document.body.innerText.slice(0, 300)').catch((e) => 'ERR ' + e.message) };
  };

  return {
    ...(snapshot ? { videobenchFrameInfo: frameInfo } : {}),
    videobenchStart: () => start(),
    videobenchFfmpeg: async () => (ffmpeg ? ffmpeg.status() : { found: false, path: null }), // the one ffmpeg (src/ffmpeg.js)
    videobenchInstallFfmpeg: async () => { // GET FFMPEG: the same single quiet install the VJ PLAYER uses; then the bench restarts with it
      if (!ffmpeg) return { ok: false, error: 'This HYPERSPACE has no shared ffmpeg helper.' };
      const r = await ffmpeg.install();
      if (r.ok && child) { try { child.kill(); } catch {} child = null; }
      return r;
    },
    videobenchAddFiles: async () => {
      need();
      const r = await dialog.showOpenDialog(win(), { title: 'Add clips to VIDEO BENCH', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Video, GIF or audio', extensions: MEDIA }] });
      if (r.canceled) return [];
      const inDir = path.join(dir(), 'work', 'in'); fs.mkdirSync(inDir, { recursive: true });
      const added = [];
      for (const f of r.filePaths) {
        if (!MEDIA.includes(path.extname(f).slice(1).toLowerCase())) continue;
        const name = path.basename(f).replace(/[^\w.\- ()]/g, '_'), to = path.join(inDir, name);
        if (!fs.existsSync(to)) { try { fs.linkSync(f, to); } catch { await fs.promises.copyFile(f, to); } } // hard link = no extra space; other drives get a copy
        added.push(name);
      }
      return added;
    },
    videobenchOpenFolder: async (which) => {
      need();
      const p = path.join(dir(), 'work', which === 'in' ? 'in' : 'out'); fs.mkdirSync(p, { recursive: true });
      const e = await shell.openPath(p); if (e) throw new Error(e); return true;
    },
  };
}
module.exports = { register };
