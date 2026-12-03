// ONE ffmpeg for all of HYPERSPACE (2026-11-24). ffmpeg is not bundled. The VIDEO module (VIDEO BENCH + the video
// pipeline) and the VJ module (VJ PLAYER) all find it here, and GET FFMPEG installs it once for everyone.
// src/main.js makes one helper and offers it to modules and add-ons as ctx.shared.ffmpeg:
//   find(name = 'ffmpeg', override) -> full path or null (ffprobe is looked for next to the ffmpeg that was found)
//   status()                        -> { found, path, ffprobe, installing, folder, installCmd }
//   install({ onProgress, spawn, status }) -> one quiet winget install (no window), shared by every caller at once
//   env(base)                       -> a copy of process.env (or base) with ffmpeg's folder first on PATH, for child servers
//   setPath(p)                      -> config.ffmpeg.path (a manual choice; '' = search again)
// Where it looks, in order: config.ffmpeg.path, the old pipeline setting (config.router.pipeline.ffmpegPath), the shared
// folder <userData>/ffmpeg/bin (drop ffmpeg.exe + ffprobe.exe there by hand), WinGet's package folder (where GET FFMPEG
// puts it), WinGet's Links folder, PATH, then C:\Program Files\ffmpeg\bin and C:\ffmpeg\bin.
// Tests (quiet: true) never run winget: a pretend install prints two lines and finds nothing.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

const INSTALL_CMD = 'winget install Gyan.FFmpeg';
const WINGET_ARGS = ['install', '--id', 'Gyan.FFmpeg', '-e', '--silent', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity'];
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };

function create({ config = {}, saveConfig = () => {}, dataDir = '', broadcast = () => {}, quiet = false } = {}) {
  const ext = process.platform === 'win32' ? '.exe' : '';
  const folder = dataDir ? path.join(dataDir, 'ffmpeg', 'bin') : '';
  let installing = null, cache = null;

  function places(name) {
    const exe = name + ext, out = [];
    if (folder) out.push(path.join(folder, exe));
    const local = process.env.LOCALAPPDATA;
    if (local) {
      const pk = path.join(local, 'Microsoft', 'WinGet', 'Packages');
      try {
        for (const d of fs.readdirSync(pk)) {
          if (!/ffmpeg/i.test(d)) continue;
          out.push(path.join(pk, d, 'bin', exe));
          try { for (const s of fs.readdirSync(path.join(pk, d))) out.push(path.join(pk, d, s, 'bin', exe)); } catch {}
        }
      } catch {}
      out.push(path.join(local, 'Microsoft', 'WinGet', 'Links', exe)); // winget's shortcut folder (this app's PATH is not refreshed after an install)
    }
    for (const d of (process.env.PATH || '').split(path.delimiter)) if (d) out.push(path.join(d.replace(/^"|"$/g, ''), exe));
    for (const root of [process.env.ProgramFiles, process.env.SystemDrive && process.env.SystemDrive + '\\']) if (root) out.push(path.join(root, 'ffmpeg', 'bin', exe));
    if (process.platform === 'win32') out.push('C:\\ffmpeg\\bin\\' + exe);
    return out;
  }
  const chosen = () => (config.ffmpeg && config.ffmpeg.path) || (config.router && config.router.pipeline && config.router.pipeline.ffmpegPath) || '';

  function find(name = 'ffmpeg', override = '') {
    name = name === 'ffprobe' ? 'ffprobe' : 'ffmpeg';
    if (name === 'ffmpeg' && !override && cache && isFile(cache)) return cache;
    const pick = override || chosen();
    let hit = null;
    if (pick) {
      const p = name === 'ffmpeg' ? pick : path.join(path.dirname(pick), 'ffprobe' + ext); // ffprobe sits next to the chosen ffmpeg
      if (isFile(p)) hit = p;
    }
    if (!hit && name === 'ffprobe') { const f = find('ffmpeg', override); const p = f && path.join(path.dirname(f), 'ffprobe' + ext); if (p && isFile(p)) hit = p; }
    if (!hit) hit = places(name).find(isFile) || null;
    if (name === 'ffmpeg' && !override) cache = hit;
    return hit;
  }

  async function status() {
    cache = null;
    const p = find('ffmpeg');
    return { found: !!p, path: p, ffprobe: p ? find('ffprobe') : null, installing: !!installing, folder, installCmd: INSTALL_CMD };
  }

  function fakeWinget() { // test runs: looks like winget, installs nothing
    const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => {};
    ['Found FFmpeg [Gyan.FFmpeg]', 'Installing (test run, nothing is installed)'].forEach((s, i) => setTimeout(() => p.stdout.emit('data', s + '\r\n'), 300 * (i + 1)));
    setTimeout(() => p.emit('close', 0), 1000);
    return p;
  }

  // one install at a time for the whole app: a second GET FFMPEG press (from any page) joins the running one
  function install(opts = {}) {
    if (installing) { if (opts.onProgress) installing.listeners.push(opts.onProgress); return installing.promise; }
    const run = opts.spawn || (quiet ? fakeWinget : spawn);
    const check = opts.status || (quiet ? async () => ({ found: false }) : status);
    const listeners = opts.onProgress ? [opts.onProgress] : [];
    const step = (line) => { for (const fn of listeners) { try { fn(line); } catch {} } broadcast('ffmpeg', { installing: true, line }); };
    const promise = new Promise((res) => {
      let out = '', done = false, timer = null;
      const finish = (r) => { if (done) return; done = true; clearTimeout(timer); res(r); };
      const noWinget = (e) => finish({ ok: false, error: 'Windows\' app installer (winget) is not available on this PC: ' + e.message });
      let p; try { p = run('winget', WINGET_ARGS, { windowsHide: true }); } catch (e) { return noWinget(e); }
      const take = (d) => {
        out = (out + d).slice(-4000);
        const line = String(d).split(/[\r\n]+/).map((s) => s.replace(/[^\x20-\x7e]/g, '').trim()).filter((s) => s.length > 2 && /[a-z]|\d+%/i.test(s)).pop();
        if (line) step(line.slice(0, 120));
      };
      if (p.stdout) p.stdout.on('data', take); if (p.stderr) p.stderr.on('data', take);
      p.on('error', noWinget);
      p.on('close', async (code) => {
        cache = null;
        const s = await check();
        if (s.found) return finish({ ok: true, code, path: s.path });
        const last = out.replace(/[^\x20-\x7e\n]/g, '').split('\n').map((x) => x.trim()).filter((x) => /[a-z]/i.test(x)).slice(-3).join(' / ');
        finish({ ok: false, code, error: 'The install did not finish (winget code ' + code + ').' + (last ? ' Last message: ' + last : '') });
      });
      timer = setTimeout(() => { try { p.kill(); } catch {} finish({ ok: false, error: 'The install took longer than 10 minutes and was stopped. Check your internet connection and try again.' }); }, 10 * 60000);
    }).finally(() => { installing = null; status().then((s) => broadcast('ffmpeg', s)).catch(() => {}); });
    installing = { promise, listeners };
    return promise;
  }

  function env(base) {
    const e = { ...(base || process.env) };
    const f = find('ffmpeg');
    if (f) { const k = Object.keys(e).find((x) => x.toUpperCase() === 'PATH') || 'PATH'; e[k] = path.dirname(f) + path.delimiter + (e[k] || ''); }
    return e;
  }

  function setPath(p) {
    const v = typeof p === 'string' ? p.trim() : '';
    config.ffmpeg = { ...(config.ffmpeg || {}), path: v };
    cache = null; saveConfig();
    return status();
  }

  return { find, status, install, installing: () => !!installing, env, setPath, folder, INSTALL_CMD, WINGET_ARGS };
}

module.exports = { create, INSTALL_CMD, WINGET_ARGS };
