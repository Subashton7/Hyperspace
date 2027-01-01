// VJ PLAYER (VJ module, registered by ../main.js; was the personal add-on): background side. Opens the VJ Player (copied into ./app by sync.js) in its own window,
// in its own browser session, with its own preload and its own vj:* calls. Nothing here touches HYPERSPACE's
// default session or its other windows.
//
// Safety, compared with the standalone VJ Player:
// - pages and clips load through vjplayer://, a scheme that exists only in this addon's session (no file:/// pages,
//   no allow-file-access-from-files). vjplayer://app/ = the bundled app, vjplayer://app/media/<path> = video and picture
//   files only (by extension), never folders, programs or network paths. Same origin as the page, so clips can feed
//   WebGL effects, thumbnails and the output window.
// - microphone / camera are granted to this session only, and only while HYPERSPACE's mic / camera switch is ON.
// - every vj:* call checks it came from the VJ Player window; calls that take a path accept only the media files
//   they are meant for (video/picture, or music for the Now Playing fingerprints).
const { app, BrowserWindow, ipcMain, session, desktopCapturer, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { execFile, spawn } = require('child_process');

const APP = path.join(__dirname, 'app');
const PART = 'persist:vjplayer';
const ORIGIN = 'vjplayer://app/';
const VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|mpg|mpeg|mxf|flv|ogv|3gp|dv|gif|png|jpe?g|webp|bmp|avif)$/i;
const MUSIC = /\.(mp3|wav|flac|m4a|aac|aif|aiff|ogg|opus|wma)$/i;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.ogv': 'video/ogg' };
const BG = path.join(__dirname, 'bg'); // convert.js + npmain.js (background code, never served to the page)
const PAGE_FILE = /\.(html|js|css|json|png|jpe?g|gif|webp|svg|woff2)$/i; // the only file types ./app serves
// pages may load only from the VJ Player itself (plus blob/data/camera streams): no network, no frames, no plug-ins
const CSP = "default-src 'self' blob: data: mediastream:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' blob: data:; media-src 'self' blob: mediastream:; connect-src 'self' blob: data:; worker-src 'self' blob:; font-src 'self' data:; frame-src 'self'; object-src 'none'; base-uri 'none'";

// a real, existing file on a local drive with one of the allowed extensions (no UNC/network paths, no folders)
function okFile(p, re) {
  if (typeof p !== 'string' || !p || p.length > 2000 || p.includes('\0')) return null;
  const n = path.normalize(p);
  if (!/^[A-Za-z]:\\/.test(n) || !re.test(n)) return null;
  return fs.promises.stat(n).then((st) => (st.isFile() ? n : null), () => null);
}
async function serve(file, range, extra = {}) {
  const st = await fs.promises.stat(file);
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (m && (m[1] || m[2])) {
    let start, end;
    if (m[1]) { start = +m[1]; end = m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1; } else { start = Math.max(0, st.size - +m[2]); end = st.size - 1; }
    if (start > end || start >= st.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${st.size}` } });
    return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: 206, headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', ...extra } });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(st.size), 'Accept-Ranges': 'bytes', ...extra } });
}

function register(ctx) {
  const DATA = path.join(ctx.dataDir, 'vjplayer');
  const convDir = path.join(DATA, 'converted');
  const stateFile = path.join(DATA, 'autosave.json');
  const quiet = !!ctx.snapshot || process.env.QUIET === '1'; // test runs: every window off-screen, unfocused, out of the taskbar
  const quietOpts = quiet ? { x: -32000, y: -32000, show: false, focusable: false, skipTaskbar: true } : {};
  let convertMod = null, npHandlers = null;
  const conv = () => { if (!convertMod) { convertMod = require('./bg/convert'); convertMod.useShared(ctx.shared && ctx.shared.ffmpeg); } return convertMod; } // the one ffmpeg (src/ffmpeg.js)
  const np = () => npHandlers || (npHandlers = require('./bg/npmain').handlers(app, ctx.dialog, { analysisFile: path.join(ctx.dataDir, 'analysis.json') }));
  let vjWin = null, outWin = null, ses = null, pendingCaptureId = null, crashes = [];
  const alive = (w) => !!w && !w.isDestroyed();
  const ownWc = (wc) => !!wc && [vjWin, outWin].some((w) => alive(w) && w.webContents === wc);
  const fromVj = (e) => alive(vjWin) && e.sender === vjWin.webContents && String(e.senderFrame?.url || '').startsWith(ORIGIN);

  // ---- mic / camera follow HYPERSPACE's switches (fail closed: no answer = no access)
  let hw = { mic: false, cam: false };
  const hwNow = async () => { try { const v = await ctx.hwState(); hw = { mic: !!v?.mic?.on, cam: !!v?.cam?.on }; } catch { hw = { mic: false, cam: false }; } return hw; };

  function setupSession() {
    if (ses) return ses;
    ses = session.fromPartition(PART);
    ses.protocol.handle('vjplayer', async (req) => {
      try {
        const u = new URL(req.url);
        if (u.host === 'app' && u.pathname.startsWith('/media/')) {
          const f = await okFile(decodeURIComponent(u.pathname.slice(7)), VIDEO);
          return f ? await serve(f, req.headers.get('range')) : new Response('not a video or picture file', { status: 404 });
        }
        if (u.host === 'app') {
          const rel = decodeURIComponent(u.pathname).replace(/^[/\\]+/, '') || 'index.html';
          const f = path.normalize(path.join(APP, rel));
          if (!f.startsWith(APP + path.sep) || !PAGE_FILE.test(f) || !fs.existsSync(f)) return new Response('not found', { status: 404 });
          return await serve(f, req.headers.get('range'), /\.html$/i.test(f) ? { 'Content-Security-Policy': CSP } : {});
        }
      } catch (e) { return new Response('error', { status: 500 }); }
      return new Response('not found', { status: 404 });
    });
    const okOrigin = (u) => String(u || '').startsWith(ORIGIN) || String(u || '') === 'vjplayer://app';
    ses.setPermissionRequestHandler((wc, perm, cb, details) => {
      if (!ownWc(wc) || !okOrigin(details?.requestingUrl)) return cb(false);
      if (perm === 'midi' || perm === 'midiSysex' || perm === 'display-capture') return cb(true); // Launchpad, window capture
      if (perm === 'media') {
        const types = details?.mediaTypes || [];
        return hwNow().then((s) => cb(types.length > 0 && types.every((t) => (t === 'audio' ? s.mic : t === 'video' ? s.cam : false)))).catch(() => cb(false));
      }
      cb(false);
    });
    ses.setPermissionCheckHandler((wc, perm, origin, details) => {
      if (wc && !ownWc(wc)) return false;
      if (!okOrigin(origin) && !okOrigin(details?.requestingUrl)) return false;
      if (perm === 'midi' || perm === 'midiSysex') return true;
      if (perm === 'media') return details?.mediaType === 'audio' ? hw.mic : details?.mediaType === 'video' ? hw.cam : hw.mic || hw.cam;
      return false;
    });
    ses.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        if (!alive(vjWin)) return callback({}); // only this addon's windows use this session
        const srcs = await desktopCapturer.getSources({ types: ['window', 'screen'] });
        const s = srcs.find((x) => x.id === pendingCaptureId) || null; // only the window/screen picked in the VJ Player's own picker
        pendingCaptureId = null; // used once: a later capture needs a new pick
        callback(s ? { video: s } : {});
      } catch { callback({}); }
    }, { useSystemPicker: false });
    return ses;
  }

  // Our windows (the only ones in this session) are marked hsGrab the moment they exist: HYPERSPACE then keeps its
  // app events away from them and leaves their navigation to us. We allow only vjplayer://app/ pages, nothing else.
  app.on('browser-window-created', (_e, w) => {
    if (!ses || w.webContents.session !== ses) return;
    w.hsGrab = true;
    const guard = (e, u) => { if (!String(u).startsWith(ORIGIN)) e.preventDefault(); };
    w.webContents.on('will-navigate', guard); w.webContents.on('will-redirect', guard); w.webContents.on('will-frame-navigate', (e) => { if (!String(e.url).startsWith(ORIGIN)) e.preventDefault(); });
  });

  function importStandalone() { // first run: bring over the project from the standalone VJ Player (a copy; the original stays)
    try {
      if (fs.existsSync(stateFile)) return;
      const old = path.join(app.getPath('appData'), 'VJ Player', 'autosave.json');
      if (fs.existsSync(old)) { fs.mkdirSync(DATA, { recursive: true }); fs.copyFileSync(old, stateFile); }
    } catch {}
  }

  function open() {
    if (alive(vjWin)) { if (!quiet) { vjWin.show(); vjWin.focus(); } return { ok: true, already: true }; }
    setupSession(); if (!quiet) importStandalone(); hwNow();
    vjWin = new BrowserWindow({
      width: 1500, height: 900, minWidth: 1100, minHeight: 700, backgroundColor: '#000400', title: 'VISUALS Player', autoHideMenuBar: true, ...quietOpts,
      webPreferences: { partition: PART, preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', spellcheck: false },
    });
    const wc = vjWin.webContents;
    // HYPERSPACE refuses every pop-up; the VJ Player may open exactly one: its own output window, same session.
    wc.setWindowOpenHandler(({ url }) => (url === ORIGIN + 'output.html' && !alive(outWin) ? {
      action: 'allow',
      overrideBrowserWindowOptions: { width: 960, height: 540, backgroundColor: '#000000', title: 'VISUALS Output', autoHideMenuBar: true, ...quietOpts,
        webPreferences: { partition: PART, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } },
    } : { action: 'deny' }));
    wc.on('did-create-window', (w) => { outWin = w; w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.on('closed', () => { if (outWin === w) outWin = null; }); if (quiet) w.once('ready-to-show', () => w.showInactive()); });
    // out of memory / crash: come straight back (autosave restores the project), at most 3 times a minute
    let rcrash = [];
    wc.on('render-process-gone', (_e, d) => {
      if (d.reason === 'clean-exit') return;
      const now = Date.now(); rcrash = rcrash.filter((t) => now - t < 60000);
      if (rcrash.length < 3) { rcrash.push(now); setTimeout(() => { try { if (alive(vjWin)) wc.reload(); } catch {} }, 600); }
    });
    const hwTimer = setInterval(hwNow, 4000); // the permission check reads this: follow the switches within a few seconds
    vjWin.on('closed', () => { try { dxv().stopAll(); } catch {} try { if (vizMod) vizMod.stop(); } catch {} clearInterval(hwTimer); vjWin = null; if (alive(outWin)) outWin.close(); });
    if (quiet) vjWin.once('ready-to-show', () => vjWin.showInactive());
    vjWin.loadURL(ORIGIN + 'index.html');
    return { ok: true };
  }

  // ---- GPU crashes: the VJ Player rebuilds its videos by itself, so the first crash while it is open does not
  // restart HYPERSPACE in safe drawing. A second one within 2 minutes goes the normal HYPERSPACE way.
  app.on('child-process-gone', (_e, d) => {
    if (d?.type !== 'GPU') return;
    for (const w of [vjWin, outWin]) if (alive(w)) { try { w.webContents.send('vj:gpuLost', d.reason, d.exitCode); } catch {} }
  });
  if (ctx.gpuGuard) ctx.gpuGuard(() => {
    if (!alive(vjWin)) return false;
    const now = Date.now(); crashes = crashes.filter((t) => now - t < 120000); crashes.push(now);
    return crashes.length < 2;
  });

  // ---- vj:* calls, from the VJ Player window only
  const H = (ch, fn) => ipcMain.handle(ch, (e, ...a) => { if (!fromVj(e)) throw new Error('not allowed'); return fn(e, ...a); });
  function writeState(txt) {
    if (typeof txt !== 'string' || txt.length > 64 * 1048576) return { ok: false, error: 'bad project' };
    try {
      fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(stateFile + '.tmp', txt); fs.renameSync(stateFile + '.tmp', stateFile);
      const d = path.join(DATA, 'backups'); const last = writeState.last || 0;
      if (Date.now() - last > 5 * 60 * 1000) { // rolling backups, newest 20
        writeState.last = Date.now(); fs.mkdirSync(d, { recursive: true });
        fs.writeFileSync(path.join(d, 'autosave-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'), txt);
        const all = fs.readdirSync(d).sort(); while (all.length > 20) fs.unlinkSync(path.join(d, all.shift()));
      }
      return { ok: true };
    } catch (err) { return { ok: false, error: String(err.message || err) }; }
  }
  H('vj:saveState', (e, t) => writeState(t));
  ipcMain.on('vj:saveStateSync', (e, t) => { e.returnValue = fromVj(e) ? writeState(t) : { ok: false }; });
  ipcMain.on('vj:loadStateSync', (e) => { try { e.returnValue = fromVj(e) && fs.statSync(stateFile).size <= 64 * 1048576 ? fs.readFileSync(stateFile, 'utf8') : null; } catch { e.returnValue = null; } });
  H('vj:exists', async (e, f) => { const p = await okFile(f, VIDEO); if (!p) return { ok: false }; try { return { ok: true, size: (await fs.promises.stat(p)).size }; } catch { return { ok: false }; } });
  const CACHE = /^[0-9a-f]{16}\.(mp4|webm)$/;
  const convDirs = () => conv().cacheDirs(convDir); // shared D:\VJ Player cache when plugged in, else this add-on's own folder
  H('vj:cacheList', () => { const out = []; for (const d of convDirs().all) { try { for (const f of fs.readdirSync(d)) if (CACHE.test(f)) out.push({ name: f, size: fs.statSync(path.join(d, f)).size }); } catch {} } return out; });
  H('vj:cacheDelete', (e, names) => { let freed = 0, n = 0; for (const f of Array.isArray(names) ? names : []) { if (typeof f !== 'string' || !CACHE.test(f)) continue; for (const d of convDirs().all) { const fp = path.join(d, f); try { freed += fs.statSync(fp).size; fs.unlinkSync(fp); n++; } catch {} } } return { deleted: n, freed }; });
  const dxv = () => { conv(); return require(path.join(__dirname, 'bg', 'dxvlive.js')); } // conv() first: it hands bg/ the shared ffmpeg
  H('vj:dxvStart', async (e, id, file, opts) => { const p = await okFile(file, VIDEO); if (!p) return { ok: false, error: 'Not a video file on this PC' }; const wc = e.sender; return dxv().start(id, p, opts || {}, (i, buf) => { if (wc.isDestroyed() || !alive(vjWin)) return false; try { wc.send('vj:dxvFrame', i, buf); return true; } catch { return false; } }); });
  H('vj:dxvStop', (e, id) => dxv().stop(id));
  // record the output (2026-11-29): files only in Videos\VJ Player with names made by bg/recmain.js; ffmpeg found through convert.js (the shared one)
  let recMod = null; const rec = () => { if (!recMod) { conv(); recMod = require('./bg/recmain'); recMod.init({ QUIET: quiet }); } return recMod; };
  H('vj:rec', (e, cmd, a, b) => rec().handle(e, cmd, a, b));
  // VJ VISUALIZER (2026-12-03): chill/build/drop sections per video. bg/vizmain.js analyses one video at a time with the shared ffmpeg;
  // every path the window sends is checked with okFile (videos on this PC only); results live in DocumentsVJ PlayerVisualizer.
  let vizMod = null; const viz = () => { if (!vizMod) { conv(); vizMod = require('./bg/vizmain'); } return vizMod; };
  const vizPaths = async (list) => { const out = []; for (const f of Array.isArray(list) ? list.slice(0, 5000) : []) if (typeof f === 'string' && f.length < 1024 && await okFile(f, VIDEO)) out.push(f); return out; };
  H('vj:viz', async (e, cmd, a) => {
    const v = viz(); v.addSender(e.sender);
    if (['want', 'get', 'status', 'redo'].includes(cmd)) return v.handle(cmd, await vizPaths(a));
    if (cmd === 'saveSettings' || cmd === 'saveEdits') { if (!a || typeof a !== 'object' || JSON.stringify(a).length > 4 * 1048576) return false; return v.handle(cmd, a); }
    if (['settings', 'edits', 'dir'].includes(cmd)) return v.handle(cmd);
    if (cmd === 'pause') return v.handle(cmd, !!a);
    return null;
  });
  H('vj:convert', async (e, file) => {
    const p = await okFile(file, VIDEO); if (!p) return { ok: false, error: 'Not a video file on this PC' };
    try {
      const r = await conv().convert(p, convDirs().main, (pct) => { try { e.sender.send('vj:progress', file, pct); } catch {} });
      return { ok: true, url: ORIGIN + 'media/' + encodeURIComponent(r.path), alpha: r.alpha };
    } catch (err) { return { ok: false, error: String(err.message || err) }; }
  });
  H('vj:listSources', async () => {
    const srcs = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 240, height: 135 } });
    return srcs.filter((s) => !/^(VJ|VISUALS) Player$|^(VJ|VISUALS) Output$/.test(s.name)).map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() }));
  });
  H('vj:pickSource', (e, id) => { pendingCaptureId = typeof id === 'string' && id.length < 200 ? id : null; return true; });
  H('vj:outputFullscreen', (e, on) => {
    if (!alive(outWin)) return { ok: false, error: 'Open the output window first.' };
    if (quiet) return { ok: false, error: 'not in test runs' }; // never move a test window onto a real screen
    if (!on) { outWin.setFullScreen(false); return { ok: true }; }
    const disps = screen.getAllDisplays(); const here = screen.getDisplayMatching(vjWin.getBounds());
    const target = disps.find((d) => d.id !== here.id) || here;
    outWin.setBounds(target.bounds); outWin.setFullScreen(true);
    return { ok: true, screens: disps.length };
  });
  // Now Playing: HYPERSPACE's own analysis.json for BPM/key, plus fingerprints of music files only
  H('vj:np:hsLibrary', (e) => np()['vj:np:hsLibrary'](e));
  H('vj:np:scan', (e) => np()['vj:np:scan'](e)); // always asks with a folder picker; a folder sent by the page is ignored
  H('vj:np:stat', async (e, paths) => { const list = Array.isArray(paths) ? paths.slice(0, 500) : []; const ok = []; for (const p of list) ok.push((await okFile(p, MUSIC)) || '\0'); return np()['vj:np:stat'](e, ok); });
  H('vj:np:decode', async (e, file, maxSec) => { const p = await okFile(file, MUSIC); if (!p) return { ok: false, error: 'not a music file' }; return np()['vj:np:decode'](e, p, Math.max(1, Math.min(720, +maxSec || 720))); });
  H('vj:np:tags', async (e, file) => { const p = await okFile(file, MUSIC); return p ? np()['vj:np:tags'](e, p) : { ok: false }; });

  // ---- ffmpeg (not bundled): Core's one helper (src/ffmpeg.js, ctx.shared.ffmpeg) finds it and installs it once for all of
  // HYPERSPACE (VIDEO BENCH and the video pipeline use the same copy); bg/convert.js has a fallback search for when it's missing.
  // The HYPERSPACE tab and the VJ Player's own GET FFMPEG button share one install. Test runs never run winget:
  // a pretend installer prints a few lines and fails, so the buttons can be checked safely.
  const ffmpegPath = async () => { const s = await conv().ffmpegStatus(); return s.found ? s.path : null; };
  function fakeWinget() {
    const { EventEmitter } = require('events'); const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => {};
    ['Found FFmpeg [Gyan.FFmpeg]', 'Installing (test run, nothing is installed)'].forEach((s, i) => setTimeout(() => p.stdout.emit('data', s + '\r\n'), 300 * (i + 1)));
    setTimeout(() => p.emit('close', 1), 900); return p;
  }
  function installFfmpeg(onProgress) {
    return conv().installFfmpeg({ spawn: quiet ? fakeWinget : undefined, status: quiet ? async () => ({ found: false }) : undefined, onProgress });
  }
  H('vj:ffmpegStatus', async () => ({ ...(await conv().ffmpegStatus()), installing: conv().ffmpegInstalling() }));
  H('vj:ffmpegInstall', (e) => installFfmpeg((line) => { try { e.sender.send('vj:ffmpegProgress', line); } catch {} }));

  return {
    vjplayerOpen: () => open(),
    vjplayerStatus: async () => ({ open: alive(vjWin), output: alive(outWin), ffmpeg: await ffmpegPath(), installing: !!convertMod && conv().ffmpegInstalling(), data: DATA }),
    vjplayerInstallFfmpeg: () => installFfmpeg(),
  };
}
module.exports = { register };
