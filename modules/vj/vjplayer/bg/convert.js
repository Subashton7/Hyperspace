// Converts videos Chromium can't play (ProRes .mov etc.) into a cached playable file using ffmpeg.
const { spawn, execFile, spawnSync } = require('child_process');
const fs = require('fs'), path = require('path'), crypto = require('crypto');

// ONE ffmpeg (2026-11-24): inside HYPERSPACE the VJ PLAYER uses Core's shared helper (src/ffmpeg.js, ctx.shared.ffmpeg),
// handed in by ../main.js through useShared(). The search below is only the fallback when no helper is there.
let shared = null;
function useShared(h) { shared = h && typeof h.find === 'function' ? h : null; }
// GPU video encoding (2026-12-01): the NVIDIA card's own video encoder (NVENC) makes the H.264 copies so the CPU stays free.
// Checked once; if the card is missing or busy the old CPU encoder (libx264) is used. NO_GPU_ENCODE=1 turns it off.
let NVENC = null;
function hasNvenc() {
  if (NVENC === null) { try { NVENC = !process.env.NO_GPU_ENCODE && spawnSync(findTool('ffmpeg'), ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=256x256:d=0.1', '-c:v', 'h264_nvenc', '-f', 'null', '-'], { windowsHide: true, timeout: 15000 }).status === 0; } catch (e) { NVENC = false; } }
  return NVENC;
}
function findTool(name) {
  if (shared) return shared.find(name) || name; // not found: the bare name, so the error says "ffmpeg" as before
  const exe = name + '.exe';
  const base = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  try {
    for (const d of fs.readdirSync(base)) {
      if (!d.startsWith('Gyan.FFmpeg')) continue;
      for (const v of fs.readdirSync(path.join(base, d))) {
        const p = path.join(base, d, v, 'bin', exe);
        if (fs.existsSync(p)) return p;
      }
    }
  } catch (e) {}
  const link = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', exe); // winget's shortcut folder (this app's PATH is not refreshed after an install)
  try { if (fs.existsSync(link)) return link; } catch (e) {}
  return name; // fall back to PATH
}

// ---- ffmpeg is not bundled. ffmpegStatus() says whether it can be found; installFfmpeg() gets it quietly through winget
// (no window: --silent + windowsHide). opts.spawn / opts.status replace the real ones in tests, so a test never installs anything.
function ffmpegStatus() {
  if (shared) return shared.status().then((s) => ({ found: !!s.found, path: s.path }));
  return new Promise((res) => {
    const p = findTool('ffmpeg');
    if (p !== 'ffmpeg') return res({ found: true, path: p });
    execFile('ffmpeg', ['-version'], { windowsHide: true, timeout: 8000 }, (err) => res(err ? { found: false } : { found: true, path: 'ffmpeg (on PATH)' }));
  });
}
const WINGET_ARGS = ['install', '--id', 'Gyan.FFmpeg', '-e', '--silent', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity'];
let installing = null;
function installFfmpeg(opts = {}) {
  if (shared) return shared.install(opts); // one install for all of HYPERSPACE (same opts: spawn / status / onProgress)
  if (installing) return installing;
  const run = opts.spawn || spawn, status = opts.status || ffmpegStatus, onStep = opts.onProgress || (() => {});
  installing = new Promise((res) => {
    let out = '', done = false, timer = null;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); res(r); };
    let p; try { p = run('winget', WINGET_ARGS, { windowsHide: true }); } catch (e) { return finish({ ok: false, error: 'Windows\' app installer (winget) is not available on this PC: ' + e.message }); }
    const take = (d) => {
      out = (out + d).slice(-4000);
      const line = String(d).split(/[\r\n]+/).map((s) => s.replace(/[^\x20-\x7e]/g, '').trim()).filter((s) => s.length > 2 && /[a-z]|\d+%/i.test(s)).pop();
      if (line) onStep(line.slice(0, 120));
    };
    if (p.stdout) p.stdout.on('data', take); if (p.stderr) p.stderr.on('data', take);
    p.on('error', (e) => finish({ ok: false, error: 'Windows\' app installer (winget) is not available on this PC: ' + e.message }));
    p.on('close', async (code) => {
      const s = await status();
      if (s.found) return finish({ ok: true, code, path: s.path });
      const last = out.replace(/[^\x20-\x7e\n]/g, '').split('\n').map((x) => x.trim()).filter((x) => /[a-z]/i.test(x)).slice(-3).join(' / ');
      finish({ ok: false, code, error: 'The install did not finish (winget code ' + code + ').' + (last ? ' Last message: ' + last : '') });
    });
    timer = setTimeout(() => { try { p.kill(); } catch (e) {} finish({ ok: false, error: 'The install took longer than 10 minutes and was stopped. Check your internet connection and try again.' }); }, 10 * 60000);
  }).finally(() => { installing = null; });
  return installing;
}
const ffmpegInstalling = () => (shared ? shared.installing() : !!installing);
// DXV HQ stores colour as YCoCg, which ffmpeg's scaler cannot convert ("Impossible to convert between the formats").
// Relabel it, keep the planes as they are, then do the YCoCg -> RGB maths ourselves (U plane = Cg, V plane = Co).
const YCGCO = 'setparams=colorspace=bt709:range=pc,';
const YCGCO_RGB = ",format=yuva444p,mergeplanes=0x00010203:gbrap,geq=r='clip(g(X,Y)+r(X,Y)-b(X,Y),0,255)':g='clip(g(X,Y)+b(X,Y)-128,0,255)':b='clip(g(X,Y)-r(X,Y)-b(X,Y)+256,0,255)':a='alpha(X,Y)'";
function probe(file) {
  return new Promise((res, rej) => {
    const ch = execFile(findTool('ffprobe'), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,pix_fmt,color_space:format=duration', '-of', 'json', '-protocol_whitelist', 'file', file],
      { maxBuffer: 1 << 20, windowsHide: true }, (err, out, serr) => {
        if (current === ch) current = null;
        // (2026-11-15 AQ) only blame a missing ffmpeg when ffprobe itself could not start; a broken clip says so
        if (err) return rej(new Error(err.code === 'ENOENT' ? 'ffprobe failed (is ffmpeg installed?)' : 'This file could not be read (damaged or not a video): ' + (String(serr || '').trim().split(/\r?\n/).pop() || err.message).slice(0, 200)));
        try { const j = JSON.parse(out); if (!j.streams || !j.streams[0]) return rej(new Error('This file has no video in it.')); res({ codec: j.streams[0].codec_name, pix: j.streams[0].pix_fmt || '', cs: j.streams[0].color_space || '', dur: +j.format.duration || 0 }); } catch (e) { rej(e); }
      });
    current = ch;
  });
}
function hasRealAlpha(file) {
  return new Promise((res) => {
    // look at the alpha plane of the first few seconds (and a middle slice); opaque = every pixel is 255
    // format=gray: 10/12-bit alpha (ProRes 4444) is measured in 8-bit, else its values (256..3760) never read as transparent (2026-11-15 fix)
    const args = ['-v', 'error', '-t', '6', '-protocol_whitelist', 'file', '-i', file, '-vf', 'alphaextract,format=gray,signalstats,metadata=print:key=lavfi.signalstats.YMIN:file=-', '-an', '-f', 'null', '-'];
    const ch = execFile(findTool('ffmpeg'), args, { maxBuffer: 1 << 24, windowsHide: true, timeout: 60000 }, (err, out) => {
      if (current === ch) current = null;
      if (err && !out) return res(true); // can't tell: keep transparency to be safe
      const mins = String(out).split(/\r?\n/).map((l) => /YMIN=([\d.]+)/.exec(l)).filter(Boolean).map((m) => +m[1]);
      res(mins.length ? mins.some((v) => v < 250) : true);
    });
    current = ch;
  });
}
let chain = Promise.resolve(); // conversions run ONE at a time so a big import can't eat all the RAM/CPU
function convert(file, cacheDir, onProgress) { const p = chain.then(() => { cancelFlag = false; return convertNow(file, cacheDir, onProgress); }).catch((e) => { if (cancelFlag) { cancelFlag = false; throw new Error('cancelled'); } throw e; }); chain = p.catch(() => {}); return p; }
let wantCancel = false;
async function convertNow(file, cacheDir, onProgress) {
  wantCancel = false;
  const st = fs.statSync(file);
  const key = crypto.createHash('sha1').update('v3|' + file + '|' + st.size + '|' + st.mtimeMs).digest('hex').slice(0, 16);
  for (const ext of ['.mp4', '.webm']) { const hit = path.join(cacheDir, key + ext); if (fs.existsSync(hit) && fs.statSync(hit).size > 1000) return { path: hit, alpha: ext === '.webm' }; } // already converted: no ffprobe, no ffmpeg
  const info = await probe(file);
  // Many packs (DXV, ProRes 4444) store an alpha channel that is 100% opaque. Only keep transparency when a frame really has some.
  const alpha = /^(yuva|rgba|bgra|argb|abgr|gbrap)/.test(info.pix) && await hasRealAlpha(file);
  const out = path.join(cacheDir, key + (alpha ? '.webm' : '.mp4'));
  fs.mkdirSync(cacheDir, { recursive: true });
  if (fs.existsSync(out) && fs.statSync(out).size > 1000) return { path: out, alpha };
  for (;;) { // another app (or the batch job) is already making this exact copy: wait for it instead of doing the work twice
    const others = () => fs.readdirSync(cacheDir).filter((f) => f.startsWith(key + '.') && f.endsWith('.part') && !f.includes('.' + process.pid + '.')).map((f) => { try { return f + ':' + fs.statSync(path.join(cacheDir, f)).size; } catch (e) { return ''; } }).join('|');
    const before = others(); if (!before) break;
    if (onProgress) onProgress(0);
    await new Promise((r) => setTimeout(r, 10000)); // Windows does not update a growing file's date, so watch its size instead
    if (wantCancel) { wantCancel = false; throw new Error('cancelled'); }
    for (const ext of ['.mp4', '.webm']) { const hit = path.join(cacheDir, key + ext); if (fs.existsSync(hit) && fs.statSync(hit).size > 1000) return { path: hit, alpha: ext === '.webm' }; }
    if (others() === before) break; // nothing is growing: a leftover from a crash, make our own
  }
  const tmp = out + '.' + process.pid + '.part'; // per process, so two apps converting the same clip never write into one file
  const args = ['-y', '-v', 'error', '-progress', 'pipe:1', '-nostats', '-protocol_whitelist', 'file', '-i', file, '-an',
    '-vf', (info.cs === 'ycgco' ? YCGCO : '') + "scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2" + (info.cs === 'ycgco' ? ':in_range=pc:out_range=pc' + YCGCO_RGB : '')]; // v3: 4K packs come down to 1080p (the output is 1080p anyway)
  if (alpha) args.push('-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '34', '-deadline', 'good', '-cpu-used', '5', '-row-mt', '1', '-tile-columns', '2', '-threads', '2', '-auto-alt-ref', '0', '-g', '60', '-f', 'webm', tmp);
  const cpuArgs = alpha ? null : args.concat('-c:v', 'libx264', '-preset', 'veryfast', '-threads', '2', '-crf', '21', '-pix_fmt', 'yuv420p', '-g', '30', '-movflags', '+faststart', '-f', 'mp4', tmp);
  if (!alpha) args.push(...(hasNvenc() ? ['-c:v', 'h264_nvenc', '-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', '21', '-b:v', '0'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-threads', '2', '-crf', '21']), '-pix_fmt', 'yuv420p', '-g', '30', '-movflags', '+faststart', '-f', 'mp4', tmp);
  if (wantCancel) { wantCancel = false; throw new Error('cancelled'); } // asked to stop while still probing: never start the encode
  const encode = (args) => new Promise((res, rej) => {
    const p = spawn(findTool('ffmpeg'), args, { windowsHide: true });
    current = p; cancelled = false;
    try { require('os').setPriority(p.pid, require('os').constants.priority.PRIORITY_LOW); } catch (e) {}
    let err = '';
    p.stdout.on('data', d => { const m = /out_time_us=(\d+)/.exec(String(d)); if (m && info.dur && onProgress) onProgress(Math.min(99, Math.round(+m[1] / 1e6 / info.dur * 100))); });
    p.stderr.on('data', d => { err += d; });
    p.on('error', e => rej(new Error('Could not run ffmpeg: ' + e.message)));
    p.on('close', c => { current = null; if (cancelled) { cancelled = false; try { fs.unlinkSync(tmp); } catch (e) {} return rej(new Error('cancelled')); } if (c === 0) return res(); try { fs.unlinkSync(tmp); } catch (e) {} rej(new Error('ffmpeg failed: ' + err.slice(-300))); });
  });
  try { await encode(args); }
  catch (e) { // graphics card encoder failed (busy, driver update): make this copy on the CPU instead
    if (e.message === 'cancelled' || !cpuArgs || args.indexOf('h264_nvenc') < 0 || !/nvenc|encoder|cuda|capable devices|OpenEncodeSession/i.test(e.message)) throw e;
    await encode(cpuArgs);
  }
  fs.renameSync(tmp, out);
  return { path: out, alpha };
}
// Where converted copies go: the D: drive when it is plugged in, else the app's own folder on C:.
// 'all' also lists the C: folder so old copies there are still found and can be freed.
function cacheDirs(fallback) {
  const pref = path.resolve(process.env.VJ_CACHE_DIR || 'D:/VJ Player cache');
  try { if (fs.existsSync(path.parse(pref).root)) { fs.mkdirSync(pref, { recursive: true }); return { main: pref, all: [pref, fallback] }; } } catch (e) {}
  return { main: fallback, all: [fallback] };
}
let current = null, cancelled = false, cancelFlag = false;
function cancelCurrent() { wantCancel = true; cancelFlag = true; if (!current) return true; cancelled = true; try { if (process.platform === 'win32') execFile('taskkill', ['/PID', String(current.pid), '/T', '/F'], { windowsHide: true }, () => {}); else current.kill('SIGKILL'); } catch (e) {} return true; }
module.exports = { useShared, hasShared: () => !!shared, YCGCO, YCGCO_RGB, convert, findTool, cacheDirs, cancelCurrent, ffmpegStatus, installFfmpeg, ffmpegInstalling, WINGET_ARGS };
