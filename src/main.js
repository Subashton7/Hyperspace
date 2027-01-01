const { app, BrowserWindow, ipcMain, shell, globalShortcut, screen, dialog, protocol, Menu, safeStorage, webContents, nativeImage } = require('electron');
// Started by a Claude Code session on the REAL data folder: that copy runs inside Claude's sandboxed view of AppData, so
// whatever it saves (the CLAUDE API key, chats, settings) lands in Claude's private copy, invisible to the HYPERSPACE copy the user
// opens themselves, and it then hides their real files from Claude's tools (2026-11-18: the key "vanished" this way). It would also
// break the no-pop-ups rule. So it quits at once. Test runs with a throwaway profile (HS_USERDATA in dev, or --user-data-dir)
// still run. (The installer's "open after install" goes through Explorer, without CLAUDECODE, so it is a normal launch.)
if (process.env.CLAUDECODE && !(!app.isPackaged && process.env.HS_USERDATA) && !process.argv.some((a) => a.startsWith('--user-data-dir'))) {
  console.error('HYPERSPACE: started from a Claude session without a throwaway profile (HS_USERDATA); quitting so the real settings stay untouched.');
  process.exit(0);
}
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { Readable } = require('stream');
const hw = require('./hardware');
const { Core } = require('./core');
// Kubuntu: the Linux pieces live in their own files (src/linux-*.js); Windows code paths are unchanged.
const IS_LINUX = process.platform === 'linux';
const linuxNet = IS_LINUX ? require('./linux-net') : null;
// start at sign-in: Electron's login items do nothing on Linux, so the XDG autostart file stands in for them
if (IS_LINUX) { const la = require('./linux-autostart'); app.setLoginItemSettings = la.set; app.getLoginItemSettings = la.get; }
// an AppImage runs from a temporary mount that is gone once the app quits: every restart must start the AppImage file itself
if (IS_LINUX && process.env.APPIMAGE) { const again = app.relaunch.bind(app); app.relaunch = (o = {}) => again({ ...o, execPath: process.env.APPIMAGE }); }
if (IS_LINUX && process.env.HS_LINUX_ALLOW_BASIC && !app.isPackaged) { try { safeStorage.setUsePlainTextEncryption(true); } catch {} } // dev test box only
const linuxWeakStore = () => { if (!IS_LINUX || (process.env.HS_LINUX_ALLOW_BASIC && !app.isPackaged)) return false; try { return safeStorage.getSelectedStorageBackend() === 'basic_text'; } catch { return true; } };
const { Remote } = require('./remote');
const { Router } = require('./router');
const { usbTree, UsbHistory } = require('./usb');
const { Tagger, analyze, fromName, clean: cleanName, AUDIO: AUDIO_FILE } = require('./tagger');
const { SoundCloud } = require('./soundcloud');
const { ArtEmbed } = require('./artembed');
const { Vpn } = require('./vpn');
const { SideDock } = require('./sidedock');
const { NotesVault, isPrivate, isDateTitle } = require('./notes');
const { Updater } = require('./updater');
const { loadAddons, loadModules } = require('./addons');

// LAST-RESORT ERROR CATCHER: an error nobody caught used to pop the default error box or kill a background job without a
// trace. Now it is written as one short line to main-errors.log in the app data folder (kept under ~200 KB) and the
// app keeps running. An error before the app is ready (a startup failure) is logged too, and also printed.
const ERR_LOG_MAX = 200 * 1024;
function logMainError(kind, err) {
  try {
    const early = !app.isReady();
    const stack = String((err && err.stack) || err).split('\n').slice(0, 4).join(' | ').slice(0, 800);
    const line = `${new Date().toISOString()} ${kind}${early ? ' [during startup]' : ''}: ${(err && err.message) || err} :: ${stack}\n`;
    if (early) console.error(line.trim());
    const file = path.join(app.getPath('userData'), 'main-errors.log');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try { if (fs.statSync(file).size > ERR_LOG_MAX) fs.writeFileSync(file, fs.readFileSync(file).subarray(-ERR_LOG_MAX / 2)); } catch {} // too big: keep the newest half
    fs.appendFileSync(file, line);
  } catch {} // the catcher itself must never throw
}
process.on('uncaughtException', (err) => {
  const early = !app.isReady();
  logMainError('uncaughtException', err);
  // a failure while starting up must not leave an invisible process behind: say so (installed copy) and quit
  if (early) { try { if (app.isPackaged) require('electron').dialog.showErrorBox('HYPERSPACE could not start', String((err && err.message) || err)); } catch {} app.exit(1); }
});
process.on('unhandledRejection', (err) => logMainError('unhandledRejection', err));

const ROOT = path.join(__dirname, '..');
// HYPERSPACE's own pages: the only place the bridge to the laptop (preload → api) answers
const RENDERER_URL = require('url').pathToFileURL(path.join(ROOT, 'renderer') + path.sep).href.toLowerCase();
// (a broken %-code in an address makes decodeURIComponent throw: that counts as "not ours", never as "let it through")
// and a "..", which can only be there hidden as %2E%2E / %2F (real ones are tidied away before we see the address), too
const ownPage = (u) => {
  try { const d = typeof u === 'string' && decodeURIComponent(u).toLowerCase(); return !!d && d.startsWith(decodeURIComponent(RENDERER_URL)) && !/[\\/]\.\.([\\/?#]|$)/.test(d); } catch { return false; }
};
let win, vjWin;
// test runs get their own profile so they never touch the real settings
if (!app.isPackaged && process.env.HS_USERDATA) app.setPath('userData', process.env.HS_USERDATA);

// ---------- config ----------
const dataDir = app.getPath('userData');
const usbHist = new UsbHistory(dataDir);
const configFile = path.join(dataDir, 'config.json');
const DEFAULTS = {
  fx: 'high',
  vitalsMode: 'graphs',
  core: { elevate: false, useTask: false }, // admin only when asked for (FANS → HARDWARE CORE, or the status bar chip)
  fans: { mode: 'auto', cpu: null, gpu: null },
  regulator: { enabled: true, power: 'auto' }, // background regulator while HYPERSPACE is closed (HyperCore --regulator)
  overheat: { enabled: true, cpu: 95, gpu: 87, maxFans: true, throttle: false },
  vacuum: { trim: true },
  remote: { enabled: false, port: 7777, key: null },
  vj: {},
};
let config = DEFAULTS;
// a brand-new install starts with the AUTO-TAGGER off (it renames and moves downloads); anyone with a settings file keeps what they had
if (!fs.existsSync(configFile)) config = { ...DEFAULTS, tagger: { enabled: false } };
try { config = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(configFile, 'utf8')) }; } catch {}
// SKIP ADMIN PROMPT is only in the private build (package.json "publicBuild" is written by scripts/export-public.js)
const SILENT_ADMIN = !require('../package.json').publicBuild;
if (!SILENT_ADMIN && config.core?.useTask) config.core = { ...config.core, useTask: false };
// LOOKS LEVEL: EXTRA (full looks) / NORMAL (looks off) / LITE (looks off AND the heavy parts never start), plus AUTO
// (EXTRA that drops to NORMAL while the laptop is busy). LITE is decided at launch: no graphics process, no side dock,
// no MUSIC / VJ / GAMING / CLAUDE / mascot / effects / addons, no music-folder watcher, no live wallpaper or Spout.
// OPERATIONS, FANS, HARDWARE, NOTES, LISTS, DECK, FILE ROUTER, SETTINGS and the phone link keep working.
// Older saves said 'on' (now NORMAL) and 'off' (now EXTRA).
const LITE_OLD = { on: 'normal', off: 'extra' };
const liteMode = (m) => LITE_OLD[m] || (['auto', 'extra', 'normal', 'lite'].includes(m) ? m : 'auto');
// BACKGROUND PHONE LINK (--server): no window at all, only what the phone needs: HyperCore, the phone link, NOTES
// (opened by itself) + its inbox, the network watch and keep-awake. Started at Windows sign-in when PHONE LINK's
// "keep the phone link running when HYPERSPACE is closed" is on, or when the full app is closed with that switch on.
// Same program, same one-at-a-time lock: opening HYPERSPACE normally swaps it for the full app (see second-instance).
// HS_SERVER does the same in dev runs.
const serverBoot = process.argv.includes('--server') || (!app.isPackaged && !!process.env.HS_SERVER);
const liteBoot = serverBoot || liteMode(config.lite?.mode) === 'lite' || (!app.isPackaged && !!process.env.HS_LITE_BOOT);
if (liteBoot) app.commandLine.appendSwitch('js-flags', '--optimize-for-size'); // V8 trades a little speed for a smaller heap

// Which GPU draws the UI. Unless you picked one (FANS > HYPERCORE), it's the Intel chip: the laptop screen is wired
// to it, so drawing on the RTX meant waking it up and copying every frame across (2026-11-18 measurement: about
// 50% GPU busy vs 18% on Intel for the same idle dashboard, and the RTX is then busy when a game wants it).
// Spout or the live wallpaper render 4K video off-screen, which the Intel chip can't carry: those keep the RTX.
// Applies at launch.
const autoGpu = () => (config.spout?.enabled || config.wallpaper?.enabled ? 'nvidia' : 'integrated');
const renderGpu = process.env.HS_GPU || config.renderGpu || autoGpu();
if (liteBoot) {} // LITE draws without the graphics card (below), so no GPU is picked
else if (renderGpu === 'nvidia') app.commandLine.appendSwitch('force_high_performance_gpu');
else if (renderGpu === 'integrated') app.commandLine.appendSwitch('force_low_power_gpu');

const routeLog = require('./route-log'); // ROUTING MAP (renderer/route-map.js): one line per CPU/GPU choice
routeLog.route(liteBoot ? { job: 'Drawing the HYPERSPACE window', to: 'cpu', was: 'igpu', why: 'LITE mode is on, so the graphics process is switched off: the biggest single memory saving.' }
  : { job: 'Drawing the HYPERSPACE window', to: renderGpu === 'nvidia' ? 'gpu' : renderGpu === 'safe' ? 'cpu' : 'igpu', was: 'gpu', why: renderGpu === 'nvidia' ? 'Spout, the live wallpaper or your FANS setting needs the graphics card (4K off-screen video is too much for the built-in graphics).' : renderGpu === 'safe' ? 'Safe drawing: the graphics process crashed, so the window is drawn in software to stay up.' : 'The laptop screen is wired to the built-in graphics: about 18% busy there vs 50% on the card, and the card stays free for games.' });
// ---------- safe drawing: when the graphics card can't keep up, draw without it ----------
// When Windows runs short of memory the graphics process can't build its shaders and dies, and the app froze
// behind it (2026-10-25: memory 96% committed, 4 GB page file). Now HYPERSPACE restarts at once without the
// graphics card ("safe drawing") and keeps it that way for 6 hours, then tries the card again. 'safe' in
// settings makes it permanent. A new launch that finds an older HYPERSPACE frozen takes over the same way.
const safeFile = path.join(dataDir, 'gpu-safe.json');
const heartFile = path.join(dataDir, 'heartbeat.json');
const SAFE_FOR = 6 * 3600e3;
let safeInfo = null;
try { safeInfo = JSON.parse(fs.readFileSync(safeFile, 'utf8')); } catch {}
// a new version (the update may have fixed what crashed it) tries the graphics card again straight away
if (safeInfo && (Date.now() - safeInfo.at > SAFE_FOR || safeInfo.v !== app.getVersion())) { safeInfo = null; try { fs.unlinkSync(safeFile); } catch {} }
let safeDrawing = renderGpu === 'safe' || !!safeInfo || process.argv.includes('--hs-safe-gpu');
if (safeDrawing || liteBoot) app.disableHardwareAcceleration(); // LITE: no graphics process (its memory is the biggest single saving)
function rememberSafe(reason) {
  safeInfo = { at: Date.now(), reason, v: app.getVersion() };
  try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(safeFile, JSON.stringify(safeInfo)); } catch {}
}
// an addon that can recover from a GPU restart by itself (the VJ Player) may say "leave it to me" for one crash
const gpuGuards = [];
app.on('child-process-gone', (e, d) => {
  if (d.type !== 'GPU' || safeDrawing || liteBoot || (process.env.HS_SNAPSHOT && !process.env.HS_GPUTEST)) return;
  if (gpuGuards.some((g) => { try { return g(d) === true; } catch { return false; } })) return;
  rememberSafe(`the graphics process ${d.reason.replace(/-/g, ' ')}`);
  app.relaunch({ args: [...process.argv.slice(1).filter((a) => a !== '--relaunched' && a !== '--hs-safe-gpu'), '--relaunched', '--hs-safe-gpu'] });
  app.exit(0);
});
// the live wallpaper sits under the desktop icons: occlusion tracking would think it's hidden and freeze it
if (config.wallpaper?.enabled || (!app.isPackaged && (process.env.HS_REEL || process.env.HS_CPUPROF_SHOWN))) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); // HS_REEL: keep painting the off-screen window so it can be recorded
// CRATE streams your music files to the player through this scheme (with seeking)
// (CORS on, so pictures can feed the VJ's WebGL and tracks can feed the DJ decks' Web Audio graph)
// vjplayer:// = the VJ Player addon's own pages and clips, only inside its own session (modules/vj/vjplayer; declared here because this must run before the app is ready, before modules load)
protocol.registerSchemesAsPrivileged([
  { scheme: 'hsmedia', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true } },
  { scheme: 'vjplayer', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);
let saveTimer;
function saveConfig() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { fs.mkdirSync(dataDir, { recursive: true }); writeConfigNow(); } catch {} }, 400);
}
// whole-file swap: the background fan regulator reads config.json while we write it, and a half-written file used to
// read as "all defaults" (fans: auto), handing the fans back to the laptop
function writeConfigNow() { const tmp = `${configFile}.tmp`; fs.writeFileSync(tmp, JSON.stringify(config, null, 2)); fs.renameSync(tmp, configFile); }

// ---------- event fan-out: every HYPERSPACE window (tabs popped out, VJ output, Spout, wallpaper) + phones ----------
function broadcast(ev, data) {
  for (const w of BrowserWindow.getAllWindows()) if (w !== popWin && !w.hsGrab && !w.isDestroyed()) w.webContents.send('ev', ev, data);
  if (PHONE_EVENTS.has(ev)) remote.broadcast(ev, ev === 'config' ? phoneConfig() : data);
  tellModules(ev);
}
// For a module that shows the same things somewhere else (WATCH): that something changed, by a short name and nothing more. Never the data.
const CHANGED = { 'todo-changed': 'todo', 'cal-changed': 'cal', 'notes-state': 'notes', 'notes-remote-edit': 'notes', 'grocery-changed': 'grocery' };
const changeHooks = new Set(); let fansWere = null;
function tellModules(ev) {
  if (!changeHooks.size) return;
  let what = CHANGED[ev];
  if (ev === 'config') { const f = JSON.stringify(config.fans || null); if (f !== fansWere) { fansWere = f; what = 'fans'; } }
  if (what) for (const fn of changeHooks) { try { fn(what); } catch {} }
}

// ---------- what a paired phone may do ----------
// An allowlist: exactly what the phone page uses. Nothing that runs programs, touches files, reads notes or reaches
// the admin helper beyond media, volume, fan presets, the mic/camera soft switches and status (a stolen pairing key
// gets no further than that).
const PHONE_EVENTS = new Set(['config', 'crate-now', 'telemetry', 'vpn', 'audio', 'budget-changed', 'cal-changed']); // (budget-changed: only a version number)
const PHONE_CORE = new Set(['media.get', 'media.cmd', 'audio.getVolume', 'audio.volume', 'fans.set', 'preset.apply', 'status', 'power.get']);
const PHONE_CONFIG = ['preset', 'fans', 'vj', 'look', 'vitalsMode'];
function phoneConfig() { return Object.fromEntries(PHONE_CONFIG.filter((k) => k in config).map((k) => [k, config[k]])); }

// ---------- HyperCore ----------
const coreExe = app.isPackaged
  ? path.join(process.resourcesPath, 'HyperCore.exe')
  : path.join(ROOT, 'core', 'dist', 'HyperCore.exe');
app.setAppUserModelId('com.hyperspace.systemshaman');
const core = new Core({ exe: coreExe, dataDir });
const rbLib = new (require('./rb-library').RbLibrary)(coreExe); // rekordbox's library: read by a non-admin process of its own
app.on('will-quit', () => rbLib.stop());
hw.setCore(core); // mic / camera state is read in the core when it runs (no reg.exe / PowerShell every few seconds)
// camera hard kill goes through the elevated core when it can, instead of its own admin prompt
hw.setElevatedCamHook(async (enable, ids) => {
  if (!core.online || !core.status.elevated) return null;
  const r = await core.call('cam.hard', { enable, ids });
  return r.every((x) => x.ok);
});
let lastTelemetry = null;
const watchPort = require('./watch-port')((cmd, args, ms) => core.call(cmd, args, ms));
core.on('event', (ev, data) => {
  if (ev === 'hsw.cable') return watchPort.event(data); // the watch's cable: for the WATCH module alone, never for a page
  if (ev === 'telemetry') { lastTelemetry = data; recordThermal(data); liteTick(data); }
  // Windows' mic / camera consent keys changed (an app opened the mic, the switch was flipped in Settings)
  if (ev === 'privacy') { if (!hw.viaCore()) return; hwCache = { t: Date.now(), v: hw.fromCore(data) }; broadcast('hw-state', hwCache.v); return; }
  if (ev === 'audio') return sendAudio(data);
  broadcast(ev, data);
});

// ---------- LITE MODE: the looks off (background, motion, glow), every feature still working ----------
// AUTO goes lite while something heavy runs and comes back once the laptop has been calm for a while.
// The defaults suit gaming laptops: they run near 92°C when an AI model or a game
// keeps it busy, so lite starts a little before that and full looks wait for a properly cool, quiet minute.
// Memory is Windows' committed memory (RAM + page file): near full, the graphics process starts failing. On Linux it is the
// RAM really in use: swap there can sit nearly full with plenty of RAM free, and many PCs have no swap at all.
const LITE_DEFAULTS = { mode: 'auto', cpu: 70, temp: 88, gpu: 80, mem: 90, enterSec: 15, cpuCalm: 45, tempCalm: 80, gpuCalm: 50, memCalm: 85, leaveSec: 60 };
function memCommitted() {
  if (IS_LINUX) { try { const m = fs.readFileSync('/proc/meminfo', 'utf8'), kb = (k) => +m.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm'))[1]; return Math.round(100 * (1 - kb('MemAvailable') / kb('MemTotal'))); } catch { return null; } }
  try { const m = process.getSystemMemoryInfo(); return m.swapTotal ? Math.round(100 * (1 - m.swapFree / m.swapTotal)) : null; } catch { return null; }
}
const liteCfg = () => { const c = { ...LITE_DEFAULTS, ...(config.lite || {}) }; c.mode = liteMode(c.mode); return c; };
const lookOff = (m) => m === 'normal' || m === 'lite'; // NORMAL and LITE both have the looks off
let lite = { on: false, why: null }, liteHot = 0, liteCalm = 0, liteLast = 0;
function setLite(on, why) {
  if (on === lite.on && why === lite.why) return;
  lite = { on, why };
  broadcast('lite', liteState());
}
// boot = the level this launch started in (LITE only changes at a restart); restart = the saved choice needs one
const liteState = () => { const c = liteCfg(); return { ...c, on: lite.on, why: lite.why, defaults: LITE_DEFAULTS, boot: liteBoot ? 'lite' : 'full', restart: (c.mode === 'lite') !== liteBoot }; };
// No graphics chip helping (safe drawing, or no working graphics driver): the processor draws every frame, and the full looks
// then keep about one whole core busy for as long as the window is open. AUTO keeps the looks calm there; EXTRA still forces them.
const SOFT_WHY = 'no graphics acceleration';
let gpuKnown = false; // the answer only counts once the graphics process has reported
const softDrawing = () => {
  if (process.env.HS_SNAPSHOT && !process.env.HS_SOFTLOOK) return false; // dev test runs expect full looks
  if (safeDrawing) return true;
  if (!gpuKnown) return false;
  try { return /^disabled/.test(app.getGPUFeatureStatus().gpu_compositing || ''); } catch { return false; }
};
app.on('gpu-info-update', () => { gpuKnown = true; if (!liteBoot && liteCfg().mode === 'auto' && softDrawing()) setLite(true, SOFT_WHY); });
function liteTick(t) {
  const c = liteCfg(), now = Date.now(), dt = liteLast ? Math.min(10, (now - liteLast) / 1000) : 2;
  liteLast = now;
  if (liteBoot) { liteHot = liteCalm = 0; return setLite(true, 'switched on'); } // a LITE launch keeps the looks off until it restarts
  if (c.mode !== 'auto') { liteHot = liteCalm = 0; return setLite(lookOff(c.mode), lookOff(c.mode) ? 'switched on' : null); }
  if (softDrawing()) { liteHot = liteCalm = 0; return setLite(true, SOFT_WHY); }
  const cpu = t?.cpu?.util, temp = t?.cpu?.temp, gpu = t?.gpu?.util, mem = t?.mem ?? memCommitted();
  const hot = cpu >= c.cpu ? `CPU at ${Math.round(cpu)}%` : temp >= c.temp ? `CPU at ${Math.round(temp)}°C` : gpu >= c.gpu ? `GPU at ${Math.round(gpu)}%` : mem >= c.mem ? `memory ${mem}% full` : null;
  const calm = !(cpu >= c.cpuCalm) && !(temp >= c.tempCalm) && !(gpu >= c.gpuCalm) && !(mem >= c.memCalm);
  liteHot = hot ? liteHot + dt : 0;
  liteCalm = calm ? liteCalm + dt : 0;
  if (!lite.on && liteHot >= c.enterSec) setLite(true, hot);
  else if (lite.on && liteCalm >= c.leaveSec) setLite(false, null);
  else if (lite.on && hot && lite.why !== hot && lite.why !== 'switched on') { lite.why = hot; }
}

// ---------- thermal history: a sample every 2 s, kept 12 h and across restarts (NitroSense-style monitor) ----------
const thermalFile = path.join(dataDir, 'thermal-history.json');
const THERMAL_KEEP = 12 * 3600e3;
let thermal = [];
try { thermal = JSON.parse(fs.readFileSync(thermalFile, 'utf8')).filter((r) => Date.now() - r[0] < THERMAL_KEEP); } catch {}
let thermalLast = 0;
function recordThermal(t) {
  const now = Date.now();
  if (now - thermalLast < 1900) return;
  thermalLast = now;
  const n = (v) => (v == null || isNaN(v) ? null : Math.round(v));
  // [time, cpu °C, gpu °C, cpu fan rpm, gpu fan rpm, cpu load %, gpu load %]
  thermal.push([now, n(t.cpu?.temp), n(t.gpuTemp), n(t.cpu?.fanRpm), n(t.gpuFanRpm), n(t.cpu?.util), n(t.gpu?.util)]);
  // old samples go 10 minutes' worth at a time (21,600 kept: shifting one off the front every 2 s moved them all)
  if (thermal.length && now - thermal[0][0] > THERMAL_KEEP + 10 * 60e3) {
    let i = 0;
    while (i < thermal.length && now - thermal[i][0] > THERMAL_KEEP) i++;
    thermal.splice(0, i);
  }
}
// every 5 minutes in the background; on quit it's written at once (the app is about to end)
function saveThermal(quitting = false) {
  try { fs.mkdirSync(dataDir, { recursive: true }); } catch {}
  if (quitting) { try { fs.writeFileSync(thermalFile, JSON.stringify(thermal)); } catch {} return; }
  fs.promises.writeFile(thermalFile + '.tmp', JSON.stringify(thermal)).then(() => fs.promises.rename(thermalFile + '.tmp', thermalFile)).catch(() => {});
}
setInterval(() => saveThermal(), 5 * 60e3);
// Silent admin (opt-in: FANS → SKIP ADMIN PROMPT): a scheduled task starts the core with admin rights without a
// prompt. The elevated core (re)registers it on a copy of itself in Program Files\HYPERSPACE Core, so nothing
// running as you can swap the program the task starts. Done again whenever that copy is from an older version.
// The public build has no silent admin (SILENT_ADMIN, above): a task made by an older version is not used any more, and is
// removed the next time the core has admin anyway.
let silentAdminTried = false, oldTaskGone = false, oldTaskSaid = false;
async function dropSilentAdmin() {
  if (oldTaskGone || !app.isPackaged || process.env.HS_SNAPSHOT) return;
  oldTaskGone = true;
  try { if (await core.taskExists()) await core.call('task.remove', {}, 40000); } catch (e) { oldTaskGone = false; console.warn('silent admin:', e.message); }
}
async function setupSilentAdmin(quiet = false) {
  if (!SILENT_ADMIN || silentAdminTried || !app.isPackaged || !config.core.useTask) return; // dev runs never touch the real task
  silentAdminTried = true;
  try {
    await core.call('task.install', { conn: core.connFile, app: process.execPath });
    if (!quiet) broadcast('toast', 'SILENT ADMIN READY · HYPERSPACE STARTS WITH FULL CONTROL, NO PROMPT');
  } catch (e) { broadcast('toast', `COULDN'T SET UP SILENT ADMIN: ${e.message}`); }
}
let staleFixTried = false;

let quitting = false;
core.on('status', (s) => {
  broadcast('core', s);
  if (!SILENT_ADMIN && s.state === 'online' && s.elevated) dropSilentAdmin();
  else if (!SILENT_ADMIN && s.state === 'online' && !oldTaskSaid && app.isPackaged && !IS_LINUX && !process.env.HS_SNAPSHOT) {
    oldTaskSaid = true;
    core.taskExists().then((t) => { if (t) broadcast('toast', 'SKIP ADMIN PROMPT IS NO LONGER USED · PRESS REMOVE SILENT ADMIN IN OPERATIONS > HYPERCORE'); }).catch(() => {});
  }
  if (s.state === 'online' && s.elevated && s.mode === 'uac') setupSilentAdmin();
  if (s.state === 'online' && s.elevated && !s.stale) setTimeout(() => { if (!core.status.stale) ensureRegulator().catch(() => {}); }, 8000); // after silent-admin setup settles
  // a silent-admin task from before the Program Files copy existed: move it there (no prompt: the core is admin now)
  if (s.state === 'online' && s.elevated && s.mode === 'task' && !/[\\/]HYPERSPACE Core[\\/]/i.test(s.path || '')) setupSilentAdmin(true);
  // the Program Files copy is from an older HYPERSPACE: one admin prompt refreshes it
  if (s.state === 'online' && s.mode === 'task' && s.stale && !staleFixTried && !process.env.HS_SNAPSHOT) {
    staleFixTried = true;
    broadcast('toast', 'HYPERSPACE WAS UPDATED · WINDOWS WILL ASK ONCE TO REFRESH SILENT ADMIN');
    setTimeout(() => core.restart({ elevate: true, useTask: false }), 1500);
  }
});
// crashed, ended from outside, or it never connected: bring it back, but never with a surprise admin prompt
const coreKeeper = require('./core-keeper')(core, { start: () => core.start({ elevate: false, useTask: config.core.useTask }), quitting: () => quitting });
// Curves saved from the v0.5 templates assumed 0% meant a stopped fan; Acer's 0% is really the idle speed,
// so they ran ~2,000 rpm too fast. Swap any untouched old template for its re-tuned version.
const OLD_CPU_CURVES = {
  '[[40,10],[55,20],[65,32],[75,50],[85,75],[95,100]]': 'quiet',
  '[[40,20],[55,30],[65,45],[75,65],[85,90],[92,100]]': 'balanced',
  '[[40,30],[50,45],[60,60],[70,80],[78,95],[85,100]]': 'aggressive',
};
core.on('online', async () => {
  try {
    const tpl = OLD_CPU_CURVES[JSON.stringify(config.fans.cpu)];
    if (tpl) {
      const c = (await core.call('status')).curves[tpl];
      config.fans = { ...config.fans, cpu: c.cpu, gpu: c.gpu };
      saveConfig();
      broadcast('config', config);
    }
  } catch {}
  // push saved fan curve + overheat settings to the fresh core
  try {
    const f = config.fans;
    await core.call('fans.set', { mode: f.mode, cpu: f.cpu, gpu: f.gpu });
    await core.call('overheat.set', config.overheat);
    if (config.vacuum.exclude) await core.call('mem.exclude', { list: config.vacuum.exclude });
  } catch {}
});

// ---------- audio capture leases: the FFT only runs while a VJ view (window, output, phone) is showing ----------
const leases = new Map(); // id -> expiry ms
let capture = { on: false, source: 'default', res: null, err: '', at: 0 };
let audioSource = 'default';
let captureChain = Promise.resolve();
let capErrLogged = '';
function updateCapture(force = false, restart = false) {
  // serialized: overlapping start/stop requests would race inside the core
  captureChain = captureChain.then(async () => {
    const now = Date.now();
    for (const [k, exp] of leases) if (exp < now) leases.delete(k);
    const want = leases.size > 0;
    if (!core.online) { if (want) capture.err = 'core offline'; return capture; }
    if (!force && want === capture.on && audioSource === capture.source) return capture;
    try {
      const res = await core.call('audio.capture', { on: want, source: audioSource, ...(restart ? { restart: true } : {}) });
      capture = { on: want, source: audioSource, res: res || null, err: (res && res.error) || '', at: now };
    } catch (e) {
      // never silent: keep it for the VISUALS status, write it once to the error log, and the 5 s timer tries again (capture.on stays as it was)
      capture.err = String((e && e.message) || e); capture.at = now;
    }
    if (capture.err && capture.err !== capErrLogged) { capErrLogged = capture.err; logMainError('audio capture', capture.err); } else if (!capture.err) capErrLogged = '';
    return capture;
  });
  return captureChain;
}
// what the VISUALS page shows: is the sound helper there, is something listening, which device, did it fail
function audioStatus() {
  const r = capture.res || {};
  return { coreOnline: !!core.online, coreState: core.status && core.status.state, wanted: leases.size > 0, on: capture.on, source: audioSource,
    device: r.device || '', requested: r.requested || audioSource, fellBack: !!r.fellBack, running: !!r.running, level: r.level || 0, error: capture.err || r.error || '' };
}
setInterval(updateCapture, 5000);
core.on('online', () => { capture.on = false; updateCapture(true); });
// The FFT arrives ~60 times a second: only the windows (and phones) holding a lease get it, not every window.
// Window leases are "<webContents id>:<name>"; phone leases start with "phone".
function sendAudio(data) {
  const ids = new Set();
  let phones = false;
  for (const k of leases.keys()) { if (k.startsWith('phone')) phones = true; else ids.add(Number(k.split(':')[0])); }
  for (const id of ids) {
    const wc = webContents.fromId(id);
    if (wc && !wc.isDestroyed()) wc.send('ev', 'audio', data);
  }
  if (phones) remote.broadcast('audio', data);
}

// ---------- asset router + its on-screen popup ----------
const router = new Router({ downloads: app.getPath('downloads'), base: (!app.isPackaged && process.env.HS_ASSETS) || path.join(app.getPath('documents'), 'HYPERSPACE Assets') }); // HS_ASSETS: dev tests use a throwaway folder
let popWin = null, popTimer = null;
function showPopup(entry) {
  const wa = screen.getPrimaryDisplay().workArea;
  const w = 410, h = 300;
  if (!popWin || popWin.isDestroyed()) {
    popWin = new BrowserWindow({
      width: w, height: h, x: wa.x + wa.width - w - 10, y: wa.y + wa.height - h - 10,
      frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
    });
    popWin.setAlwaysOnTop(true, 'screen-saver');
    popWin.loadFile(path.join(ROOT, 'renderer', 'popup.html'));
  }
  const send = () => { popWin.webContents.send('ev', 'popup', entry); popWin.showInactive(); };
  if (popWin.webContents.isLoading()) popWin.webContents.once('did-finish-load', send); else send();
  clearTimeout(popTimer);
  popTimer = setTimeout(() => { if (popWin && !popWin.isDestroyed()) popWin.hide(); }, 5600);
}
router.on('routed', (e) => {
  broadcast('routed', e);
  broadcast('router', router.status());
  if (router.cfg.popup) showPopup(e);
});
router.on('status', (s) => broadcast('router', s));
// video pipeline (routed videos -> HAP .mov in "File Router Final"): the VIDEO module's (modules/video/vidpipe.js). It offers
// ctx.shared.videoPipe; the router hands it every routed file. Its pipe* calls, events and pop-up are in the module.
router.on('routed', (e) => moduleShared.videoPipe?.onRouted(e));
// ONE ffmpeg for everything (src/ffmpeg.js): found once, GET FFMPEG installs it once; offered to modules as ctx.shared.ffmpeg
const ffmpeg = require('./ffmpeg').create({ config, saveConfig, dataDir, broadcast, quiet: !app.isPackaged && !!process.env.HS_SNAPSHOT });
router.on('error', (m) => broadcast('router-error', m));

// ---------- CRATE track auto-tagger + Music folder watcher (see tagger.js) ----------
const musicDir = (!app.isPackaged && process.env.HS_MUSIC_DIR) || app.getPath('music'); // HS_MUSIC_DIR: dev tests use a throwaway folder
const tagger = new Tagger({ downloads: app.getPath('downloads'), music: musicDir, coreExe, dataDir });
router.claim = (f) => tagger.claims(f);
// what HYPERSPACE worked out about files rekordbox hasn't seen: { path(lowercase): { bpm, key, len } }
const anaFile = path.join(dataDir, 'analysis.json');
let ana = {};
try { ana = JSON.parse(fs.readFileSync(anaFile, 'utf8')); } catch {}
let anaSaveT = null;
const saveAna = () => { clearTimeout(anaSaveT); anaSaveT = setTimeout(() => fs.promises.writeFile(anaFile, JSON.stringify(ana)).catch(() => {}), 2000); };
tagger.on('short', (f) => { if (router.cfg.enabled) router.route(f).catch(() => {}); }); // a sample, not a song
tagger.on('tagged', (e) => {
  ana[e.to.toLowerCase()] = { bpm: e.bpm, key: e.key, len: e.len };
  saveAna();
  broadcast('tagged', e);
  showPopup({ ...e, glyph: '♫', rule: `TAGGED → ${path.basename(path.dirname(e.to))}` });
  musicChanged();
});
tagger.on('status', (s) => broadcast('tagger', s));
tagger.on('error', (m) => broadcast('router-error', m));
// new files in Music (dragged in, bought, from the tagger): analysed once, then CRATE reloads
const anaQueue = [];
let anaBusy = false;
// two tracks at a time: the analyser (see tagger.js) works on two at once
async function anaPump() {
  if (anaBusy) return;
  anaBusy = true;
  let did = 0;
  const worker = async () => {
    while (anaQueue.length) {
      const p = anaQueue.shift();
      if (ana[p.toLowerCase()] || !(await fs.promises.access(p).then(() => true, () => false))) continue;
      const r = await analyze(coreExe, p);
      ana[p.toLowerCase()] = r.ok ? { bpm: Math.round(r.bpm * 10) / 10, key: r.key, len: r.len } : { failed: true };
      did++;
      if (did % 40 === 0) { saveAna(); musicChanged(); }
    }
  };
  await Promise.all([worker(), worker()]);
  anaBusy = false;
  if (did) { saveAna(); musicChanged(); }
}
function queueAnalysis(paths) {
  for (const p of paths) if (!ana[p.toLowerCase()] && !fromName(p) && !anaQueue.includes(p)) anaQueue.push(p);
  anaPump();
}
let musicT = null;
function musicChanged() {
  clearTimeout(musicT);
  musicT = setTimeout(async () => { await loadLibrary(false).catch(() => {}); broadcast('crate-changed', {}); }, 2500);
}
let musicWatch = null;
function watchMusic() {
  try { musicWatch?.close(); } catch {}
  musicWatch = null;
  if (crateCfg().watchMusic === false) return;
  try {
    musicWatch = fs.watch(musicDir, { recursive: true }, (ev, name) => {
      if (!name || !AUDIO_FILE.test(name) || /(^|[\\/])[._]/.test(name)) return;
      const p = path.join(musicDir, String(name));
      setTimeout(() => { if (fs.existsSync(p)) { queueAnalysis([p]); musicChanged(); } }, 3000);
    });
    musicWatch.on('error', () => {});
  } catch {}
}

// ---------- NOTES: the encrypted notebook + journal (replaces OneNote) ----------
// The main copy lives in Documents\HYPERSPACE Notes; mirrors (the SSD, later the home server) get every change.
config.notes = { dir: path.join(app.getPath('documents'), 'HYPERSPACE Notes'), mirrors: [], autoLockMin: 15, ...(config.notes || {}) };
// Everyday notes open by themselves on this laptop (their key is kept in a file only this Windows account can
// read, and it stays out of the mirrored folder); the JOURNAL still needs the password.
// A dev run with a throwaway HS_NOTES_DIR keeps its laptop key copies in that folder: once one wrote its test key over
// the real notes-key.bin / .dpapi, and the real NOTES then asked for the password to open at all.
const notesKeyDir = (!app.isPackaged && process.env.HS_NOTES_DIR) ? path.join(process.env.HS_NOTES_DIR, '.test-laptop-key') : dataDir;
const notes = new NotesVault({
  dir: (!app.isPackaged && process.env.HS_NOTES_DIR) || config.notes.dir, mirrors: config.notes.mirrors, autoLockMin: config.notes.autoLockMin,
  localKeyFile: path.join(notesKeyDir, 'notes-key.bin'),
  // (Linux: safeStorage uses KDE Wallet. With no wallet it falls back to a fixed key, which is no lock at all, so
  // then the laptop copy is simply not kept and NOTES asks for the password instead)
  protect: (b) => { if (linuxWeakStore()) throw new Error('no KDE Wallet: not keeping a laptop copy of the key'); return safeStorage.encryptString(b.toString('base64')); },
  unprotect: (buf) => Buffer.from(safeStorage.decryptString(buf), 'base64'),
  // a second copy sealed by Windows itself (DPAPI): survives app / Electron updates that change safeStorage's key
  dpapi: (() => {
    const file = path.join(notesKeyDir, 'notes-key.dpapi');
    const { execFileSync } = require('child_process');
    return {
      has: () => fs.existsSync(file) && fs.existsSync(coreExe),
      load: () => Buffer.from(execFileSync(coreExe, ['--dpapi', 'unprotect', file], { windowsHide: true, timeout: 15000 }).toString().trim(), 'base64'),
      // started in the background: waiting for HyperCore to start made every journal unlock hang for a second or more
      save: (k) => { if (fs.existsSync(coreExe)) { const c = require('child_process').execFile(coreExe, ['--dpapi', 'protect', file], { windowsHide: true, timeout: 15000 }, () => {}); c.stdin.on('error', () => {}); c.stdin.end(k.toString('base64')); } },
    };
  })(),
});
const notesState = () => ({ exists: notes.exists() || (() => { try { notes.readMeta(); return true; } catch { return false; } })(), open: notes.isOpen, unlocked: notes.unlocked, lockedJournal: notes.unlocked ? 0 : notes.lockedJournal || 0, dir: notes.dir, count: notes.notes.size, unreadable: notes.unreadable || 0, autoLockMin: notes.autoLockMin, mirrors: notes.syncState(), importing: !!notesImport });
// the backup-drive watcher only looks every 20 s while a HYPERSPACE window is showing (every 5 min otherwise)
notes.windowShown = () => !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized();
notes.on('change', (c) => { if (!notes.unlocked) clearOpenedNoteFiles(); broadcast('notes-state', { ...notesState(), why: c.why }); });
// files attached to pages
const NOTE_FILE_MAX = 250 * 1048576;
const { isRunnableName, markFromOutside } = require('./note-files');
const NOTE_OPEN_DIR =path.join(app.getPath('temp'), 'HYPERSPACE opened notes');
const NOTE_MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', zip: 'application/zip', mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', mp4: 'video/mp4', mov: 'video/quicktime', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
const mimeOfName = (n) => NOTE_MIME[(n.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase()] || 'application/octet-stream';
// a safe file name that keeps its extension (the OneNote import's links say "Open the section PDF", with none)
function blobFileName(bid, name, mime) {
  let n = String(name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 120) || `note-${bid}`;
  const ext = Object.keys(NOTE_MIME).find((k) => NOTE_MIME[k] === mime);
  if (ext && !/\.[a-z0-9]{1,5}$/i.test(n)) n += `.${ext}`;
  return n;
}
function clearOpenedNoteFiles() { try { fs.rmSync(NOTE_OPEN_DIR, { recursive: true, force: true }); } catch {} }
clearOpenedNoteFiles();
app.on('will-quit', clearOpenedNoteFiles);
notes.on('sync', () => broadcast('notes-state', notesState()));
// NOTES inbox: a .md / .txt page dropped into <userData>\notes-inbox becomes an everyday note (notebook "Notes", or a first
// line "Notebook: X"; title = first "# heading" or the file name), then the plain-text file is deleted. Checked when the
// notes open and every 30 s. Lets Claude hand the user a finished page without their password. Never lands in the journal.
const notesInboxDir = path.join(dataDir, 'notes-inbox');
let inboxBusy = false;
// _status.log in the inbox says what the last check did (no note text in it), so a page that doesn't arrive can be diagnosed
const inboxStatus = (msg) => { try { fs.writeFileSync(path.join(notesInboxDir, '_status.log'), `${new Date().toISOString()} ${msg}\n`); } catch {} };
async function drainNotesInbox(why = 'timer') {
  let files = [];
  try { files = fs.readdirSync(notesInboxDir).filter((f) => /\.(md|txt)$/i.test(f) && !f.startsWith('_')); } catch { return; }
  if (!files.length) return;
  if (inboxBusy) return inboxStatus(`${why}: busy`);
  if (!notes.isOpen) return inboxStatus(`${why}: waiting, NOTES not open yet (${files.length} file(s))`);
  inboxBusy = true;
  let added = 0;
  const errs = [];
  try {
    for (const f of files) {
      const p = path.join(notesInboxDir, f);
      try {
        let body = fs.readFileSync(p, 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
        let notebook = 'Notes';
        const nb = /^Notebook:[ \t]*(.*)\n/i.exec(body);
        if (nb) { notebook = nb[1].trim().slice(0, 80) || 'Notes'; body = body.slice(nb[0].length); }
        if (isPrivate(notebook, '')) notebook = 'Notes';
        const h = /^#[ \t]+(.+)$/m.exec(body);
        let title = (h ? h[1] : path.basename(f, path.extname(f))).trim().slice(0, 200) || 'Untitled';
        // pushed twice: the same text is not added again; changed text is named so the two can't be mixed up
        const twins = [...notes.notes.values()].filter((n) => !n.deleted && !n.journal && n.notebook === notebook && (n.title === title || String(n.title).startsWith(`${title} (new copy`)));
        if (!twins.some((n) => String(n.body || '').trim() === body.trim())) {
          if (twins.length) title = `${title} (new copy, ${new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })})`;
          await notes.save({ title, notebook, body }); added++;
        }
        fs.unlinkSync(p);
      } catch (e) { errs.push(`${f}: ${e.message}`); }
    }
  } finally { inboxBusy = false; }
  inboxStatus(`${why}: added ${added} of ${files.length}${errs.length ? ' · ' + errs.join(' · ') : ''}`);
  if (added) broadcast('notes-state', notesState());
}
notes.on('change', (c) => { if (c && (c.open || c.unlocked)) setTimeout(() => drainNotesInbox('notes opened').catch((e) => inboxStatus('error ' + e.message)), 1500); });
let notesImport = null;
// OneNote → NOTES: PowerShell reads OneNote, HyperCore turns pages into Markdown, and each page is encrypted
// here the moment it arrives (pipes only, nothing unencrypted on disk). Running it again only picks up pages
// that changed in OneNote, and never overwrites a page you've edited here since.
function importOneNote() {
  if (!notes.unlocked) throw new Error('unlock the journal first (the import may hold journal pages)');
  if (notesImport) return notesImport;
  const script = path.join(__dirname, 'onenote.ps1').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
  const line = `powershell -NoProfile -ExecutionPolicy Bypass -File "${script}" | "${coreExe}" --onenote-convert`;
  const p = spawn('cmd.exe', ['/d', '/s', '/c', `"${line}"`], { windowsHide: true, windowsVerbatimArguments: true });
  const byOne = new Map([...notes.notes.values()].filter((n) => n.oneId).map((n) => [n.oneId, n]));
  const st = { total: 0, done: 0, added: 0, updated: 0, skipped: 0, kept: 0, pictures: 0, errors: 0 };
  const tell = () => broadcast('notes-import', { ...st });
  let chain = Promise.resolve();
  const page = async (o) => {
    const prev = byOne.get(o.oneId);
    if (prev && prev.importedFrom === o.modified) { st.skipped++; return; } // unchanged in OneNote
    if (prev && prev.updated !== prev.importedAt) { st.kept++; return; } // you've edited it here: yours wins
    let body = o.md || '';
    const blobs = [], jr = isPrivate(o.notebook, (o.path || []).join(' / '));
    for (const im of o.images || []) {
      const bid = await notes.putBlob(Buffer.from(im.b64, 'base64'), im.mime, jr);
      blobs.push(bid); st.pictures++;
      body = body.split(`hs-image:${im.name}`).join(`hs-blob:${bid}`);
    }
    if (o.pdf) { const bid = await notes.putBlob(Buffer.from(o.pdf, 'base64'), 'application/pdf', jr); blobs.push(bid); body += `\n\n[Handwritten page (PDF)](hs-blob:${bid})\n`; }
    const when = (s) => (s && !isNaN(Date.parse(s)) ? new Date(s).toISOString() : new Date().toISOString());
    const updated = when(o.modified);
    const saved = await notes.save({
      id: prev?.id, oneId: o.oneId, source: 'onenote', title: (o.title || '').trim() || 'Untitled', notebook: o.notebook || 'OneNote',
      section: (o.path || []).join(' / '), body, blobs, journal: jr, created: when(o.created), updated, keepDates: true, importedFrom: o.modified, importedAt: updated,
    });
    byOne.set(o.oneId, saved);
    if (prev) st.updated++; else st.added++;
  };
  notesImport = new Promise((resolve, reject) => {
    let buf = '', err = null;
    p.stdout.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const s = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!s) continue;
        let o; try { o = JSON.parse(s); } catch { continue; }
        if (o.type === 'start') { st.total = o.total; tell(); }
        else if (o.type === 'page') chain = chain.then(() => page(o)).catch(() => { st.errors++; }).then(() => { st.done++; if (st.done % 5 === 0 || st.done === st.total) tell(); });
        else if (o.type === 'page-error') { st.errors++; st.done++; }
        else if (o.type === 'error') err = o.error;
      }
    });
    p.on('error', (e) => { err = e.message; });
    p.on('exit', () => chain.then(async () => {
      notesImport = null;
      await notes.syncAll().catch(() => {});
      const r = { ...st, error: err && !st.done ? err : null, finished: true };
      broadcast('notes-import', r);
      broadcast('notes-state', notesState());
      if (r.error) reject(new Error(r.error)); else resolve(r);
    }));
  });
  notesImport.catch(() => {});
  return notesImport;
}
// A folder of exported OneNote pages → NOTES. Layout: <root>\<Notebook>\<Section>[\<Section>…]\<Page>.txt, where a
// page starts with its title, then "Date: <ISO time>", then the text; pictures sit beside it as
// "<Page> - picture N.png", and "<Section> (full section).pdf" is a snapshot of the whole section (kept as its own
// page, since it shows handwriting and layout the text can't). Running it again skips pages already imported.
let folderImport = null;
function importFolder(root) {
  if (!notes.unlocked) throw new Error('unlock the journal first (the import may hold journal pages)');
  if (folderImport) return folderImport;
  const IMG = /\.(png|jpe?g|gif|webp)$/i;
  const mimeOf = (f) => ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf' }[path.extname(f).toLowerCase()] || 'application/octet-stream');
  const done = new Set([...notes.notes.values()].filter((n) => n.importPath).map((n) => n.importPath.toLowerCase()));
  const st = { total: 0, done: 0, added: 0, skipped: 0, pictures: 0, pdfs: 0, errors: 0 };
  const jobs = [];
  const walk = (dir, notebook, sec) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!/recyclebin/i.test(e.name)) walk(p, notebook, [...sec, e.name]); continue; }
      if (/\.txt$/i.test(e.name) || /\(full section\)\.pdf$/i.test(e.name)) jobs.push({ p, notebook, sec, dir });
    }
  };
  for (const nb of fs.readdirSync(root, { withFileTypes: true })) if (nb.isDirectory() && !/recyclebin/i.test(nb.name)) walk(path.join(root, nb.name), nb.name, []);
  st.total = jobs.length;
  folderImport = (async () => {
    broadcast('notes-import', { ...st });
    for (const j of jobs) {
      const rel = path.relative(root, j.p);
      try {
        if (done.has(rel.toLowerCase())) { st.skipped++; continue; }
        const section = j.sec.join(' / '), jr = isPrivate(j.notebook, section);
        const mtime = fs.statSync(j.p).mtime.toISOString();
        if (/\.pdf$/i.test(j.p)) {
          const bid = await notes.putBlob(fs.readFileSync(j.p), 'application/pdf', jr);
          await notes.save({ title: `${j.sec[j.sec.length - 1] || j.notebook}: whole section (PDF)`, notebook: j.notebook, section, body: `A snapshot of the whole section as it looked in OneNote, handwriting and drawings included.\n\n[Open the section PDF](hs-blob:${bid})\n`, blobs: [bid], journal: jr, created: mtime, updated: mtime, keepDates: true, importPath: rel, source: 'onenote-export' });
          st.pdfs++; st.added++;
        } else {
          const lines = fs.readFileSync(j.p, 'utf8').replace(/^﻿/, '').replace(/\r/g, '').split('\n');
          const title = (lines[0] || path.basename(j.p, '.txt')).trim();
          let i = 1, date = null;
          const m = /^Date:\s*(\S+)/.exec(lines[1] || '');
          if (m && !isNaN(Date.parse(m[1]))) { date = new Date(m[1]).toISOString(); i = 2; }
          let body = lines.slice(i).join('\n').replace(/^\n+/, '');
          const base = path.basename(j.p, '.txt');
          const pics = fs.readdirSync(j.dir).filter((f) => IMG.test(f) && f.toLowerCase().startsWith(`${base.toLowerCase()} - picture`)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
          const blobs = [];
          for (const f of pics) { const bid = await notes.putBlob(fs.readFileSync(path.join(j.dir, f)), mimeOf(f), jr); blobs.push(bid); body += `\n\n![${f.replace(/\.[^.]+$/, '')}](hs-blob:${bid})`; st.pictures++; }
          await notes.save({ title: title || 'Untitled', notebook: j.notebook, section, body: body.trimEnd() + '\n', blobs, journal: jr, created: date || mtime, updated: date || mtime, keepDates: true, importPath: rel, source: 'onenote-export' });
          st.added++;
        }
      } catch { st.errors++; }
      st.done++;
      if (st.done % 5 === 0) broadcast('notes-import', { ...st });
    }
    folderImport = null;
    // say "done" as soon as the pages are in; the copy to the SSD carries on in the background
    const r = { ...st, finished: true };
    broadcast('notes-import', r);
    broadcast('notes-state', notesState());
    notes.syncAll().then(() => broadcast('notes-state', notesState())).catch(() => {});
    return r;
  })();
  return folderImport;
}
// which drives could hold a copy (the SSD, a USB stick, a mapped server drive)
// Every drive is asked at the same time, off the main thread, with a 2 s limit each: a sleeping USB stick or a dead
// network drive used to freeze the whole app here. A drive that does not answer in time is simply left out.
async function driveList() {
  const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);
  const volLabel = (L) => new Promise((res) => {
    require('child_process').execFile('cmd.exe', ['/d', '/c', `vol ${L}:`], { windowsHide: true, timeout: 2000 }, (e, out) => {
      res(e ? '' : String(out).split(/\r?\n/)[0].replace(/^.*is\s+/, '').trim());
    });
  });
  const one = async (L) => {
    const root = `${L}:\\`;
    const here = await within(fs.promises.access(root).then(() => true, () => false), 2000);
    if (!here) return null;
    const label = (await within(volLabel(L), 2500)) || '';
    return { root, label, suggest: path.join(root, 'HYPERSPACE Notes') };
  };
  return (await Promise.all([...'DEFGHIJKLMNOPQRSTUVWXYZ'].map(one))).filter(Boolean);
}
// the Windows "start when I sign in" entry for the main app (the separate "HYPERSPACE Key" helper has its own).
// --startup is passed so a later tray / minimised start can recognise a sign-in launch; for now it starts normally.
function applyStartup() {
  if (!app.isPackaged || process.env.HS_SNAPSHOT || process.env.CLAUDECODE) return;
  try { app.setLoginItemSettings({ openAtLogin: !!config.startup?.onSignIn, path: process.execPath, args: ['--startup'], name: 'HYPERSPACE' }); } catch {}
}
const TODO_FILE = path.join(dataDir, 'todo.json');
// CALENDAR (NOTES > CALENDAR): calendar.json next to todo.json, its reminders, and the phone's copy (src/calendar.js)
const calendar = require('./calendar')({ file: path.join(dataDir, 'calendar.json'), broadcast: (...a) => broadcast(...a), notify: (o) => osNotify(o),
  exportDir: () => (!app.isPackaged && process.env.HS_SNAPSHOT ? process.env.HS_CALTEST || null : app.getPath('downloads')) });
app.whenReady().then(() => calendar.start());
// BACKUP: the calendar and the to-do lists travel with the encrypted copies of NOTES (src/lists-backup.js)
const listsBackup = require('./lists-backup')({
  notes, idFile: path.join(dataDir, 'lists-backup-id'), host: os.hostname(),
  get: { calendar: () => calendar.state(), todo: () => api.todoGet() },
  put: {
    calendar: (s) => calendar.replace(s),
    // (a to-do whose time is long gone: no reminder pops up for it again)
    todo: (s) => { for (const t of s.tasks) if (t.due && Date.parse(t.due) <= Date.now()) t.reminded = true; try { if (!api.todoGet() && fs.existsSync(TODO_FILE)) fs.copyFileSync(TODO_FILE, `${TODO_FILE}.damaged-${Date.now()}`); } catch {} api.todoSave(s); broadcast('todo-changed', { from: 'restore' }); },
  },
});
notes.beforeCopy = () => listsBackup.save();

// ---------- phone link ----------
const remote = new Remote({ root: ROOT, api: null, trustFile: path.join(dataDir, 'trusted-phones.json'), // TRUSTED PHONES (pair once)
  loginFile: path.join(dataDir, 'phone-login.json'), // PHONE PASSWORD: log in instead of scanning again (a scrypt hash only)
  // the phone streams CRATE tracks and covers (paths are known once a library load has run)
  media: (kind, id) => (kind === 'track' ? lib.paths.get(id) : lib.art.get(id) || sc.artPath(id)),
  // every paired device is remembered; one HYPERSPACE hasn't seen before gets announced on the laptop
  onDevice: (ip, ua) => {
    const kind = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : /Windows/.test(ua) ? 'Windows PC' : /Mac/.test(ua) ? 'Mac' : 'device';
    const list = config.remote.devices || [];
    const d = list.find((x) => x.ip === ip && x.kind === kind);
    if (d) d.last = Date.now();
    else {
      list.push({ ip, kind, first: Date.now(), last: Date.now() });
      if (!isLoopbackIp(ip)) broadcast('toast', `NEW DEVICE PAIRED · ${kind.toUpperCase()} · ${ip} · NOT YOU? LINK → NEW PAIRING KEY`);
    }
    config.remote.devices = list.slice(-20);
    saveConfig();
  } });
const isLoopbackIp = (ip) => ip === '::1' || ip.startsWith('127.');

// ---------- trusted networks: the phone link only runs on Wi-Fi you've approved ----------
// On any other network (a café, a hotel, a friend's) it stays off until you trust that network in LINK.
let network = null; // the current network's name (a Wi-Fi name, or "wired network")
function readNetwork() {
  if (IS_LINUX) return linuxNet.readNetwork();
  return new Promise((res) => require('child_process').execFile('netsh', ['wlan', 'show', 'interfaces'], { windowsHide: true, timeout: 8000 }, (e, out = '') => {
    const ssid = /^\s*SSID\s*:\s*(.+)$/m.exec(out), state = /^\s*State\s*:\s*(.+)$/m.exec(out);
    // half-way through joining (waking up, Wi-Fi blip): not known yet. It used to read as "wired network", which
    // isn't trusted, so the phone link paused itself and could stay paused for minutes
    if (state && /^(associating|authenticating|discovering|connecting|disconnecting)/i.test(state[1].trim())) return res(null);
    // (just after waking, Wi-Fi reads "disconnected" for a moment before it rejoins: that's not a wired network either)
    if (state && /^disconnected/i.test(state[1].trim()) && Date.now() - wokeAt < 60e3) return res(null);
    res(ssid && state && /^connected/i.test(state[1].trim()) ? ssid[1].trim() : 'wired network');
  }));
}
// (not known yet counts as paused: the link never starts on a network it hasn't checked; it looks every 10 s)
let wokeAt = 0;
const linkPaused = () => network === null || !(config.remote.trusted || []).includes(network);
// netsh only runs when it can matter: the phone link is on, and the adapters or their addresses changed since the
// last look (joining another Wi-Fi always changes the address). Was: netsh every 10 s, link on or off.
let netSig = null, netAt = 0, tsSeen = null;
const netSignature = () => Object.entries(os.networkInterfaces()).map(([n, a]) => `${n}=${a.map((x) => x.address).join(',')}`).sort().join('|');
async function watchNetwork(force = false) {
  if (!force && !config.remote.enabled) return;
  const sig = netSignature();
  // (and once every 5 minutes anyway, in case two networks happened to hand out the same address)
  // (while the link is paused it looks every 10 s, so it comes back as soon as the trusted Wi-Fi does)
  if (!force && sig === netSig && network !== null && !linkPaused() && Date.now() - netAt < 300e3) return;
  const moved = netSig !== null && sig !== netSig;
  netSig = sig;
  netAt = Date.now();
  const n = await readNetwork();
  if (n === null) { netSig = null; return; } // still joining: look again in 10 s
  // same Wi-Fi, new connection (a blip, a rejoin): hyperspace.local has to be announced afresh
  if (moved && n === network && remote.running) remote.reannounce();
  // Tailscale switched on, off or got a new address: restart the link so the away-from-home door (and its
  // certificate) match it
  const ts = require('./remote').tailscaleAddresses().map((a) => a.address).join(',');
  const tsMoved = tsSeen !== null && ts !== tsSeen;
  tsSeen = ts;
  if (n === network) {
    if (tsMoved && config.remote.enabled && !linkPaused()) { await applyRemote(); broadcast('link-network', { network, paused: linkPaused() }); }
    return;
  }
  const was = linkPaused();
  network = n;
  // the network this update first runs on is the one you've been using: trust it so nothing changes
  if (!Array.isArray(config.remote.trusted)) { config.remote.trusted = [n]; saveConfig(); }
  if (config.remote.enabled) {
    await applyRemote();
    if (linkPaused() && !was) broadcast('toast', `PHONE LINK PAUSED · "${n}" ISN'T A TRUSTED NETWORK · TRUST IT IN LINK`);
  }
  broadcast('link-network', { network, paused: linkPaused() });
}
setInterval(() => watchNetwork().catch(() => {}), 10000);
setInterval(() => {
  if (!config.remote?.enabled || !remote.tailHost) return;
  let age = 0; try { age = Date.now() - fs.statSync(path.join(tsCertDir, 'cert.pem')).mtimeMs; } catch {}
  if (age > 30 * 864e5) tailCert().then((c) => { if (c) applyRemote().catch(() => {}); }).catch(() => {});
}, 12 * 3600e3).unref?.();

// One (re)start at a time: two overlapping starts used to leave the encrypted door running and the plain door
// (what the QR codes open) closed. (The network is looked up first, outside the queue: that look can itself
// restart the link.)
let remoteQueue = Promise.resolve();
async function applyRemote(opts) {
  if (config.remote.enabled && network === null) await watchNetwork(true).catch(() => {});
  const run = remoteQueue.then(() => applyRemoteNow(opts));
  remoteQueue = run.catch(() => {});
  return run;
}
async function applyRemoteNow({ newCa = false } = {}) {
  const r = config.remote;
  if (!r.enabled) { remote.stop(); return { ok: true }; }
  if (linkPaused()) { remote.stop(); return { ok: false, paused: true, error: network === null ? 'paused: checking which network this is' : `paused: "${network}" isn't a trusted network` }; }
  if (!r.key) { r.key = crypto.randomBytes(18).toString('base64url'); saveConfig(); }
  let tls = await phoneCerts({ newCa }).catch(() => null);
  // (the anywhere address rides on the encrypted door; the 15 s cap keeps a slow Tailscale from holding up the link)
  let late = false;
  const tail = await Promise.race([tailCert().catch(() => null), new Promise((res) => setTimeout(() => { late = true; res(null); }, 15000))]);
  // (the certificate came after the cap: restart once more when it's in, so the anywhere address still appears)
  if (late && tsCertRun) tsCertRun.then(() => tailCert()).then((c) => { if (c && remote.running && !linkFreshRun && remote.tailHost !== c.host) applyRemote().then(() => broadcast('link-network', { network, paused: linkPaused() })); }).catch(() => {});
  // (the home certificate couldn't be made: the encrypted door still opens with Tailscale's, for the anywhere address)
  if (!tls && tail) tls = { port: (r.port || 7777) + 1, dir: tlsDir };
  if (tls) tls.tail = tail;
  const started = await remote.start(r.port, r.key, '0.0.0.0', tls);
  remote.tailName = await tailName().catch(() => null); // (for the Tailscale links: see awayUrl)
  return started;
}
// ---------- AWAY FROM HOME: Windows Firewall and the Tailscale network ----------
// Windows sorts every network into Public or Private and keeps separate firewall rules for each. The rule Windows
// made for HYPERSPACE when it first asked usually covers only one of them, and Tailscale's network is often the
// other one. So PHONE LINK can add one narrow rule of its own: the phone link's two ports, only from Tailscale
// addresses (100.64.0.0/10), only for this program. Adding it needs admin once, and only when you press the button.
const TS_RULE = 'HYPERSPACE phone link (Tailscale)';
// the laptop's short Tailscale name (MagicDNS), e.g. "mylaptop": asked of the Tailscale app, kept 10 minutes
// (force: ask now, e.g. PHONE LINK just opened, right after HTTPS was switched on in the Tailscale account)
let tsName = null, tsNameAt = 0, tsNameRun = null;
async function tailName(force = false) {
  if (tsNameRun) return tsNameRun;
  if (!force && Date.now() - tsNameAt < 600e3) return tsName;
  tsNameRun = tailNameNow().finally(() => { tsNameRun = null; });
  return tsNameRun;
}
async function tailNameNow() {
  tsNameAt = Date.now();
  const exe = (IS_LINUX ? (linuxNet.tailscaleExe() || '/usr/bin/tailscale') : path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'));
  if (!fs.existsSync(exe)) return (tsName = null);
  const out = await new Promise((res) => execFile(exe, ['status', '--json'], { windowsHide: true, timeout: 8000, maxBuffer: 4e6 }, (e, o = '') => res(e ? '' : String(o))));
  try {
    const j = JSON.parse(out);
    const label = String(j.Self?.DNSName || '').split('.')[0].toLowerCase();
    tsName = j.CurrentTailnet?.MagicDNSEnabled !== false && /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label) ? label : null;
    // (the full name, e.g. mylaptop.tail1234.ts.net, and whether the Tailscale account hands out HTTPS certificates for it)
    const full = String(j.Self?.DNSName || '').replace(/\.$/, '').toLowerCase();
    tsFull = tsName && /^[a-z0-9.-]+\.ts\.net$/.test(full) ? full : null;
    tsCertOk = !!tsFull && (j.CertDomains || []).map((d) => String(d).toLowerCase()).includes(tsFull);
  } catch { tsName = null; tsFull = null; tsCertOk = false; }
  return tsName;
}
// ANYWHERE ADDRESS: with HTTPS switched on in the Tailscale account (admin console > DNS > HTTPS Certificates),
// Tailscale gives this laptop a real certificate for https://<name>.<tailnet>.ts.net. Phones trust it out of the box
// (Safari and Brave, no profile to install), and a secure address is what lets the phone app keep itself and all
// the notes, so it opens and works with the laptop off. Renewed every 30 days (the certificate lasts 90).
let tsFull = null, tsCertOk = false, tsCertRun = null, tsCertFails = 0, tsCertNext = 0;
const tsCertDir = path.join(dataDir, 'ts-cert');
async function tailCert() {
  await tailName().catch(() => null);
  if (!tsCertOk || !tsFull) return null;
  const crt = path.join(tsCertDir, 'cert.pem'), key = path.join(tsCertDir, 'key.pem');
  const fresh = () => { try { return fs.existsSync(crt) && fs.existsSync(key) && Date.now() - fs.statSync(crt).mtimeMs < 30 * 864e5 && fs.readFileSync(crt, 'utf8').length > 100; } catch { return false; } };
  if (!fresh()) {
    // (one ask at a time, and after a failure wait longer each time: 5 min, 10, 20… up to a day)
    if (!tsCertRun) {
      if (Date.now() < tsCertNext) return null;
      const exe = (IS_LINUX ? (linuxNet.tailscaleExe() || '/usr/bin/tailscale') : path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'));
      fs.mkdirSync(tsCertDir, { recursive: true });
      tsCertRun = new Promise((res) => execFile(exe, ['cert', '--cert-file', crt, '--key-file', key, tsFull], { windowsHide: true, timeout: 90000 }, () => res()))
        .then(() => { if (fresh()) tsCertFails = 0; else { tsCertFails++; tsCertNext = Date.now() + Math.min(864e5, 5 * 60e3 * 2 ** (tsCertFails - 1)); } })
        .finally(() => { tsCertRun = null; });
    }
    await tsCertRun;
    if (!fresh()) return null;
  }
  return { cert: fs.readFileSync(crt), key: fs.readFileSync(key), host: tsFull };
}
// PHONE LINK opened: look at Tailscale again now (not the answer from up to 10 minutes ago) and, when it hands out
// HTTPS certificates but the link doesn't have one yet, fetch it (or pick up the one already on disk) and restart
// the link once, so the secure anywhere address appears. Each step is told to the open window ('link-progress',
// ending with done: true); one run at a time.
let linkFreshRun = null, linkFreshForcedAt = 0;
function linkFresh() {
  if (linkFreshRun) return linkFreshRun;
  const step = (id, text, eta) => broadcast('link-progress', { step: id, text, eta });
  const capped = (p, ms) => Promise.race([p.catch(() => null), new Promise((res) => setTimeout(() => res(null), ms))]);
  linkFreshRun = (async () => {
    try {
      if (!config.remote.enabled || !remote.running || !require('./remote').tailscaleAddresses().length) return { changed: false };
      step('tailscale', 'CHECKING TAILSCALE', 'a few seconds');
      await capped(tailName(true), 9000);
      if (!tsCertOk || !tsFull) return { changed: false, https: false };
      if (remote.tailHost === tsFull) return { changed: false, anywhere: true };
      step('cert', 'GETTING THE SECURE CERTIFICATE FROM TAILSCALE', 'up to a minute');
      // (opened on purpose, so a fresh try now instead of waiting out the backoff after a failure; at most once a minute)
      if (Date.now() - linkFreshForcedAt > 60e3) { linkFreshForcedAt = Date.now(); tsCertNext = 0; }
      const c = await capped(tailCert(), 95000);
      if (!c) return { changed: false, https: true, certFailed: true };
      step('restart', 'RESTARTING THE PHONE LINK', 'a few seconds');
      await applyRemote();
      broadcast('link-network', { network, paused: linkPaused() });
      return { changed: true, anywhere: remote.tailHost === tsFull };
    } finally { broadcast('link-progress', { done: true }); }
  })().finally(() => { linkFreshRun = null; });
  return linkFreshRun;
}
let tsFw = null, tsFwAt = 0, tailRetryAt = 0;
const psRun = (cmd, timeout = 20000) => new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout }, (e, out = '') => res({ ok: !e, out: String(out) })));
async function tailscaleFirewall(force = false) {
  if (!force && tsFw && Date.now() - tsFwAt < 60e3) return tsFw;
  if (IS_LINUX) { tsFw = await linuxNet.firewall(); tsFwAt = Date.now(); return tsFw; }
  const r = await psRun(`$p = (Get-NetConnectionProfile -InterfaceAlias 'Tailscale' -ErrorAction SilentlyContinue | Select-Object -First 1).NetworkCategory; $g = @(Get-NetFirewallRule -DisplayName '${TS_RULE}' -ErrorAction SilentlyContinue | Where-Object { "$($_.Enabled)" -eq 'True' } | Get-NetFirewallApplicationFilter | ForEach-Object { $_.Program }) -join '*'; "$p|$g"`);
  const [profile, progs = ''] = r.out.trim().split('|');
  // (the rule counts only when it's for this copy of HYPERSPACE: an install in another folder needs a new one)
  tsFw = { profile: profile || null, rule: progs.split('*').some((p) => p && p.toLowerCase() === process.execPath.toLowerCase()) };
  tsFwAt = Date.now();
  return tsFw;
}

// The secure door's certificate (see core/PhoneCerts.cs): made once, renewed when it's within a month of
// expiring or the laptop's Wi-Fi address changes. The authority the phone trusts is kept across renewals.
const tlsDir = path.join(dataDir, 'phone-tls');
// The authority is fenced in (see PhoneCerts.cs): it may only vouch for *.local names and private addresses, and
// a phone rejects the WHOLE certificate if it lists even one address outside that fence (another VPN's address
// did exactly that, and the phone link stopped opening). So only fenced-in addresses go in. Tailscale addresses
// (100.64.0.0/10) are only inside the fence of an authority made for AWAY MODE (meta.caTailnet); making one
// (newCa) means the phone installs the new certificate once.
const privateIp = (ip) => /^(10|127)\./.test(ip) || /^192\.168\./.test(ip) || /^169\.254\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
function certMeta() { try { return JSON.parse(fs.readFileSync(path.join(tlsDir, 'meta.json'), 'utf8')); } catch { return null; } }
async function phoneCerts({ newCa = false } = {}) {
  const { lanAddresses, tailscaleAddresses } = require('./remote');
  let meta = certMeta();
  const away = newCa || !!meta?.caTailnet;
  const ips = [...new Set([...lanAddresses().map((a) => a.address).filter(privateIp), ...(away ? tailscaleAddresses().map((a) => a.address) : []), '127.0.0.1'])].sort();
  const names = ['hyperspace.local', `${os.hostname().toLowerCase()}.local`, 'localhost'];
  const metaFile = path.join(tlsDir, 'meta.json');
  // (the same addresses, not just "at least these": a stale outside address must drop out again)
  const fresh = !newCa && meta && fs.existsSync(path.join(tlsDir, 'server.pfx')) && meta.until - Date.now() > 30 * 864e5 && ips.join() === [...(meta.ips || [])].sort().join();
  if (!fresh) {
    const out = IS_LINUX ? await require('./linux-certs').make(tlsDir, names, ips, { newCa }) : await new Promise((res, rej) => {
      const p = spawn(coreExe, ['--make-certs', tlsDir, names.join(','), ips.join(','), ...(newCa ? ['--new-ca'] : [])], { windowsHide: true });
      let o = '';
      p.stdout.on('data', (d) => { o += d; });
      p.on('error', rej);
      p.on('exit', (code) => (code === 0 && /^OK/m.test(o) ? res(o) : rej(new Error(o || `exit ${code}`))));
    });
    meta = { ips, until: Date.now() + 397 * 864e5, caTailnet: /\btailnet=yes\b/.test(out) };
    fs.writeFileSync(metaFile, JSON.stringify(meta));
  }
  return { pfx: fs.readFileSync(path.join(tlsDir, 'server.pfx')), passphrase: 'hyperspace', port: (config.remote.port || 7777) + 1, dir: tlsDir };
}

// ---------- system info ----------
// CPU / OS / GPU / machine from the registry, once per run (and cached on disk): no WMI, no PowerShell.
// (It used `systeminformation`, which left ~10 hung powershell.exe behind per call when WMI was slow.)
const sysfacts = require('./sysfacts');
sysfacts.setDataDir(dataDir);
const getStaticInfo = () => sysfacts.staticInfo();

// CPU load straight from os.cpus() tick deltas: instant, no child process.
let prevTicks = null;
function sampleCpu() {
  const now = os.cpus().map((c) => {
    const t = c.times;
    return { idle: t.idle, total: t.user + t.nice + t.sys + t.idle + t.irq };
  });
  const prev = prevTicks || now.map(() => ({ idle: 0, total: 0 }));
  prevTicks = now;
  const cores = now.map((c, i) => {
    const dt = c.total - prev[i].total;
    return dt > 0 ? (1 - (c.idle - prev[i].idle) / dt) * 100 : 0;
  });
  return { cores, load: cores.reduce((a, c) => a + c, 0) / cores.length };
}
sampleCpu();

// Slow sources. Drives + battery come from the core every ~20 s; the PowerShell helper (disk / net / GPU load) and
// sysfacts.js are only the fallback when the core isn't running. At launch the core gets a few seconds to
// come online before any of that fallback starts (it used to start a PowerShell at once, during the launch burst).
const slow = { extra: { ok: false }, drives: [], battery: null, n: 0 };
const coreLate = () => !core.online && process.uptime() < 8; // (the core is usually online ~1-2 s after launch)
async function slowLoop() {
  try {
    // WMI perf classes are heavy for WmiPrvSE: every 6 s, not every 2 s
    if (!core.online && !coreLate() && (anyoneLooking() || watchGpu.on()) && slow.n % 3 === 0) slow.extra = await hw.helper('perf');
    // with the core online it reads only the NVIDIA card (NVML), which shows 0% while the Intel/AMD iGPU does the work
    // (desktop, browser, video): Windows' all-GPU 3D counter, every 10 s while someone is looking, fills that gap
    else if (core.online && anyoneLooking() && slow.n % 5 === 0) { const x = await hw.helper('perf').catch(() => null); if (x && x.ok) slow.extra = { ...x, t: Date.now() }; }
    if (slow.n % 10 === 0 || (slow.n % 2 === 0 && !slow.got)) {
      if (core.online) {
        const r = await core.call('sys.slow');
        slow.drives = r.drives || [];
        slow.battery = r.battery;
        slow.got = true;
      } else if (!coreLate()) {
        // in-process statfs for drives; battery through one guarded, time-limited PowerShell (sysfacts.js)
        const [d, b] = await Promise.all([sysfacts.drives(), sysfacts.battery()]);
        slow.drives = d;
        slow.battery = b;
        slow.got = true;
      }
    }
  } catch {}
  slow.n++;
  setTimeout(slowLoop, 2000);
}

// a watch that shows the laptop's numbers (modules/watch says when): a fresher GPU number, see src/watch-gpu.js
const watchGpu = require('./watch-gpu')({ online: () => core.online, procs: async () => { const r = await getProcesses({ gpu: true }); if (!r.gpu) throw new Error('no GPU numbers'); return r.list; } }); // (the one sample everybody shares: two looks shortly after each other would spoil each other's CPU numbers)

// several windows poll this: share one sample per ~second so CPU deltas stay meaningful
let perfCache = null;
function getPerf() {
  if (perfCache && Date.now() - perfCache.t < 700) return perfCache;
  return (perfCache = samplePerf());
}
function samplePerf() {
  const { load, cores } = sampleCpu();
  const t = core.online ? lastTelemetry : null;
  const e = slow.extra;
  const io = t?.io;
  return {
    t: Date.now(),
    cpu: load,
    cores,
    mem: { used: os.totalmem() - os.freemem(), total: os.totalmem() },
    net: io ? io.net : { rx: e.ok ? e.netRx : 0, tx: e.ok ? e.netTx : 0 },
    disk: io ? io.disk : e.ok ? { pct: e.diskPct, read: e.diskRead, write: e.diskWrite } : { pct: 0, read: 0, write: 0 },
    gpu: t && watchGpu.pct() != null ? Math.max(t.gpu?.util || 0, watchGpu.pct()) : t?.gpu ? Math.max(t.gpu.util || 0, e.ok && (!e.t || Date.now() - e.t < 30000) ? e.gpuPct || 0 : 0) : e.ok ? e.gpuPct : 0,
    temps: t ? { cpu: t.cpu.temp, gpu: t.gpuTemp } : null,
    selfGpu: core.online ? selfGpu : null,
    drives: slow.drives,
    battery: slow.battery,
    uptime: os.uptime(),
  };
}

// ---------- one sample per source, shared by every window, skipped while nobody can see it ----------
// The main window and the side dock both poll the process list and the mic / camera state. Each source is
// sampled at most once per ~2 s (both get the same sample), and a window that can't be seen (minimised, hidden,
// the dock slid away) just gets the last sample back instead of starting a new one.
function seenWin(w) {
  if (!w || w.isDestroyed() || !w.isVisible() || w.isMinimized()) return false;
  if (w.hsDock && dock.autoHide() && !dock.open) return false; // slid away: only its glowing edge shows
  return true;
}
const seen = (e) => seenWin(BrowserWindow.fromWebContents(e.sender));
const anyoneLooking = () => BrowserWindow.getAllWindows().some((w) => (w === win || w.hsDock || popouts.has(w.id)) && seenWin(w)) || remote.clients.size > 0;
// shares one in-flight request and keeps its answer for `ttl` ms
function shared(ttl, fn) {
  const c = { t: 0, v: undefined, p: null };
  const get = (...args) => {
    if (c.v !== undefined && Date.now() - c.t < ttl && c.ok?.(...args) !== false) return Promise.resolve(c.v);
    if (!c.p) c.p = Promise.resolve(fn(...args)).then((v) => { c.v = v; c.t = Date.now(); return v; }).finally(() => { c.p = null; });
    return c.p;
  };
  get.cache = c;
  return get;
}

// GPU used by HYPERSPACE itself (all its Electron processes + the core), from the core's per-process counters.
// The GPU columns cost the core more than everything else, so they're only asked for while the task list is on
// screen (the renderer passes { gpu: true }); a sample with GPU numbers also serves a request without.
let selfGpu = null;
const getProcesses = shared(1800, async ({ gpu = false } = {}) => {
  if (core.online) {
    try {
      const list = await core.call('procs', { gpu });
      if (gpu) {
        const mine = new Set(app.getAppMetrics().map((m) => m.pid));
        if (core.status.pid) mine.add(core.status.pid);
        selfGpu = list.filter((p) => mine.has(p.pid)).reduce((a, p) => a + (p.gpu || 0), 0);
      }
      return { total: list.length, gpu, list: list.map((p) => ({ pid: p.pid, name: p.name, cpu: p.cpu, mem: p.mem, vram: p.vram, gpu: p.gpu })) };
    } catch {}
  }
  if (coreLate()) return { total: 0, list: [] }; // the core is still starting: don't start PowerShell for one look
  const r = await hw.helper('procs');
  const list = r.ok ? (r.list || []).map(([pid, name, cpu, mem]) => ({ pid, name, cpu: Math.min(100, cpu), mem })) : [];
  return { total: list.length, list };
});
getProcesses.cache.ok = (o) => !o?.gpu || getProcesses.cache.v.gpu; // a sample without GPU numbers can't answer { gpu: true }

// mic / camera state (also pushed by the core the moment Windows' consent keys change: see core.on('event'))
let hwCache = null;
const hwShared = shared(1800, async () => {
  if (coreLate()) await core.waitOnline(3000); // at launch: the core reads it in-process, PowerShell would be a burst
  const v = await hw.getState();
  hwCache = { t: Date.now(), v };
  return v;
});
const getHwState = () => (hwCache && Date.now() - hwCache.t < 1800 ? Promise.resolve(hwCache.v) : hwShared());
const keepHw = (v) => { hwCache = { t: Date.now(), v }; broadcast('hw-state', v); return v; };

// ---------- VJ output window (fullscreen on another display) ----------
function openVjOut(displayId) {
  if (vjWin && !vjWin.isDestroyed()) vjWin.close();
  if (displayId == null) return { ok: true, open: false };
  const d = screen.getAllDisplays().find((x) => x.id === displayId) || screen.getPrimaryDisplay();
  vjWin = new BrowserWindow({
    x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height,
    frame: false, fullscreen: true, backgroundColor: '#000000', title: 'HYPERSPACE // VISUALS OUT',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  vjWin.loadFile(path.join(ROOT, 'renderer', 'vj-out.html'));
  vjWin.on('closed', () => { vjWin = null; broadcast('vj-out', { open: false }); });
  broadcast('vj-out', { open: true, display: d.id });
  return { ok: true, open: true };
}

// ---------- Spout output ----------
// A hidden VJ renderer streams frames to `HyperCore --spout` (a separate NON-elevated process), which publishes
// them as a Spout source for Resolume, MilkDrop, OBS, TouchDesigner. Every frame is copied off the graphics chip,
// which is heavy (a 4K frame is 33 MB), so by default it only runs while a VJ app is open (when: 'vjapp').
const SPOUT_DEFAULTS = { enabled: false, name: 'HYPERSPACE', width: 1920, height: 1080, fps: 60, gpu: 'nvidia', when: 'vjapp' };
// process names (lower case, without .exe) of apps that can receive Spout
const VJ_APPS = /^(arena|avenue|wire|alley|obs64|obs32|obs|touchdesigner\w*|touchplayer\w*|milkdrop\w*|md3\w*|nestdrop\w*|notch\w*|madmapper|magic|vmix\w*|synesthesia|millumin\w*|smode\w*|vdmx\w*|spoutreceiver|spout ?demo\w*)$/i;
let vjApp = null, vjAppGone = 0;
let spoutWin = null;
let spout = { proc: null, port: null, token: null, adapter: null, fps: 0, size: null, error: null, lastFrames: 0, lastT: 0 };
const spoutCfg = () => ({ ...SPOUT_DEFAULTS, ...(config.spout || {}) });
function spoutStatus() {
  const c = spoutCfg(), calmed = c.when === 'always' && lookOff(liteCfg().mode); // see spoutTick
  return { ...c, running: !!(spout.proc && spout.port), adapter: spout.adapter, fps: spout.fps, size: spout.size, error: spout.error || (c.enabled && safeDrawing ? 'paused: HYPERSPACE is drawing without the graphics card (safe drawing)' : null), waiting: c.enabled && (c.when === 'vjapp' || calmed) && !spout.proc, calmed, vjApp };
}
// every 5 s: start the sender when a VJ app opens, stop it 15 s after the last one closes
function spoutTick() {
  const c = { ...spoutCfg() };
  // 'always' copies a full frame off the graphics chip 30-60 times a second (4K = 33 MB each), VJ app or not. With the
  // looks set to NORMAL or LITE that was the biggest drain on an idle laptop (2026-11-23: ~3x the CPU and ~5x the GPU of
  // everything else together), so there 'always' waits for a VJ app like 'vjapp' does. EXTRA keeps it truly always on.
  if (c.when === 'always' && lookOff(liteCfg().mode)) { c.when = 'vjapp'; c.calmed = true; }
  const decide = () => {
    // without the graphics card (safe drawing) the hidden 4K renderer would be drawn by the processor: never
    const want = c.enabled && !safeDrawing && (c.when === 'always' || !!vjApp);
    // a sender that just failed (wrong graphics chip, Spout missing) gets a minute before the next try, not 5 s
    if (want && !spout.proc && !(spout.error && Date.now() - (spout.errorAt || 0) < 60000)) startSpout();
    else if (!want && spout.proc && (!c.enabled || c.when === 'always' || Date.now() - vjAppGone > 15000)) { stopSpout(); broadcast('spout', spoutStatus()); }
  };
  if (!c.enabled || c.when === 'always') { vjApp = null; return decide(); }
  runningNames().then((list) => {
    if (!list) return;
    const found = list.map((n) => n.replace(/\.exe$/i, '')).find((n) => VJ_APPS.test(n)) || null;
    if (vjApp && !found) vjAppGone = Date.now();
    const changed = found !== vjApp;
    vjApp = found;
    decide();
    if (changed) broadcast('spout', spoutStatus());
  });
}
// The running programs' file names, lower case ("obs64.exe"): from the core (one system call), else tasklist.
// Shared for ~2 s between the Spout and VPN checks. null = couldn't tell.
const runningNames = shared(2000, async () => {
  if (core.online) { try { return await core.call('procs.names'); } catch {} }
  return new Promise((res) => execFile('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 8000, maxBuffer: 4 << 20 }, (err, out) => {
    res(err ? null : String(out).split(/\r?\n/).map((l) => ((l.match(/^"([^"]+)"/) || [])[1] || '').toLowerCase()).filter(Boolean));
  }));
});
function stopSpout() {
  if (spoutWin && !spoutWin.isDestroyed()) spoutWin.destroy();
  spoutWin = null;
  const p = spout.proc;
  if (p) {
    try { p.stdin.end(); } catch {} // the sender unregisters itself from Spout when its stdin closes
    setTimeout(() => { try { p.kill(); } catch {} }, 1500);
  }
  spout = { proc: null, port: null, token: null, adapter: null, fps: 0, size: null, error: null, lastFrames: 0, lastT: 0 };
}
function startSpout() {
  const c = spoutCfg();
  if (!c.enabled) return broadcast('spout', spoutStatus());
  if (!fs.existsSync(coreExe)) { spout.error = 'HyperCore.exe is missing'; return broadcast('spout', spoutStatus()); }
  spout.token = crypto.randomBytes(18).toString('hex');
  spout.error = null; // (a retry after a failure starts clean)
  const proc = spawn(coreExe, ['--spout', '--token', spout.token, '--name', c.name, '--gpu', c.gpu], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  spout.proc = proc;
  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { onSpoutLine(buf.slice(0, i).trim()); buf = buf.slice(i + 1); }
  });
  proc.on('exit', (code) => {
    if (spout.proc !== proc) return;
    const err = spout.error || (code ? `Spout sender stopped (${code})` : null);
    stopSpout();
    spout.error = err;
    spout.errorAt = Date.now();
    broadcast('spout', spoutStatus());
  });
}
function onSpoutLine(line) {
  let m;
  if ((m = line.match(/^PORT (\d+) ADAPTER (.*)$/))) {
    spout.port = +m[1];
    spout.adapter = m[2];
    const c = spoutCfg();
    spoutWin = new BrowserWindow({
      show: false, width: 640, height: 360, title: 'HYPERSPACE // SPOUT',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    spoutWin.loadFile(path.join(ROOT, 'renderer', 'vj-out.html'), { query: { mode: 'spout', w: String(c.width), h: String(c.height), fps: String(c.fps) } });
    spoutWin.on('closed', () => { spoutWin = null; });
  } else if ((m = line.match(/^STATS (\d+) (\d+)x(\d+)$/))) {
    const now = Date.now(), frames = +m[1];
    if (spout.lastT) spout.fps = Math.round(((frames - spout.lastFrames) * 1000) / (now - spout.lastT));
    spout.lastFrames = frames;
    spout.lastT = now;
    spout.size = +m[2] ? `${m[2]}×${m[3]}` : null;
  } else if (line.startsWith('ERROR')) spout.error = line.slice(6);
  broadcast('spout', spoutStatus());
}

// ---------- live wallpaper ----------
// One borderless VJ renderer per chosen screen, re-parented by `HyperCore --wallpaper attach` into the
// desktop's wallpaper layer: under the icons and every app. Pauses while a game/video covers that screen.
const WALL_DEFAULTS = {
  enabled: false, screens: null, sameOnAll: true, autostart: true, fps: 30, quality: 'eco',
  pauseCovered: true, pauseBattery: true, pauseLocked: true,
  dim: 0.25, blur: 0, opacity: 1, speed: 1, palette: '', theme: '', preset: '', react: 'music', per: {},
};
const WALL_EFF_KEYS = ['fps', 'quality', 'dim', 'blur', 'opacity', 'speed', 'palette', 'theme', 'preset', 'react'];
const wall = { wins: new Map(), error: null, timer: null, battery: false, locked: false, rebuild: null };
function wallCfg() {
  const c = { ...WALL_DEFAULTS, ...(config.wallpaper || {}) };
  const ids = screen.getAllDisplays().map((d) => String(d.id));
  c.screens = (c.screens || []).filter((s) => ids.includes(s));
  if (!c.screens.length) c.screens = [String(screen.getPrimaryDisplay().id)];
  // "same wallpaper on all screens" (default): picking one screen also paints the other
  c.targets = c.sameOnAll !== false ? ids : c.screens;
  if (!c.per || typeof c.per !== 'object') c.per = {};
  return c;
}
// the settings one screen actually uses: the shared ones with that screen's own overrides on top
function wallEff(c, id) {
  const o = c.per?.[id] || {}, e = {};
  for (const k of WALL_EFF_KEYS) e[k] = o[k] !== undefined && o[k] !== '' && o[k] !== null ? o[k] : c[k];
  return e;
}
function wallDisplays() {
  const prim = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id, name: d.label || (d.internal ? 'Laptop screen' : `Screen ${i + 1}`), internal: !!d.internal, primary: d.id === prim,
    width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor), scale: d.scaleFactor, hz: d.displayFrequency || 0,
    label: `${i + 1}: ${d.size.width}×${d.size.height}${d.internal ? ' (laptop)' : ''}`,
  }));
}
function wallStatus() {
  const all = [...wall.wins.values()];
  const c = wallCfg();
  const eff = {};
  for (const d of screen.getAllDisplays()) eff[String(d.id)] = wallEff(c, String(d.id));
  return {
    ...c, displays: wallDisplays(), eff, live: all.filter((w) => w.attached).length, paused: all.some((w) => w.paused),
    pausedBy: [...new Set(all.map((w) => w.why).filter(Boolean))], onBattery: wall.battery, locked: wall.locked,
    liveIds: all.filter((w) => w.attached).map((w) => String(w.display.id)), error: wall.error,
  };
}
function stopWall() {
  clearInterval(wall.timer);
  wall.timer = null;
  const had = wall.wins.size;
  for (const w of wall.wins.values()) { w.stopping = true; if (!w.win.isDestroyed()) w.win.destroy(); }
  wall.wins.clear();
  if (had) spawn(coreExe, ['--wallpaper', 'refresh'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
}
function startWall() {
  const c = wallCfg();
  if (!c.enabled || (process.env.HS_SNAPSHOT && !process.env.HS_WALLTEST)) return broadcast('wallpaper', wallStatus());
  wall.error = null;
  for (const d of screen.getAllDisplays()) {
    const id = String(d.id);
    if (!c.targets.includes(id)) continue;
    // created off-screen so nothing flashes on top before it moves under the icons
    const w = new BrowserWindow({
      x: -32000, y: -32000, width: d.bounds.width, height: d.bounds.height, frame: false, show: false, skipTaskbar: true,
      focusable: false, resizable: false, backgroundColor: '#000000', title: 'HYPERSPACE // WALLPAPER',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    const entry = { win: w, display: d, attached: false, paused: false };
    wall.wins.set(id, entry);
    w.loadFile(path.join(ROOT, 'renderer', 'vj-out.html'), { query: { mode: 'wallpaper', d: id, fps: String(wallEff(c, id).fps), q: wallEff(c, id).quality } });
    w.once('ready-to-show', () => attachWall(entry));
    w.on('closed', () => {
      if (entry.stopping || wall.wins.get(id) !== entry) return;
      wall.wins.delete(id);
      // Explorer restarting takes the wallpaper layer (and our window with it): rebuild
      if (wallCfg().enabled && !quitting) setTimeout(() => { if (!wall.wins.size) startWall(); }, 3000);
    });
  }
  wall.timer = setInterval(checkCovered, 2000);
  broadcast('wallpaper', wallStatus());
}
function attachWall(entry) {
  const buf = entry.win.getNativeWindowHandle();
  const hwnd = buf.length >= 8 ? buf.readBigUInt64LE(0) : BigInt(buf.readUInt32LE(0));
  const r = screen.dipToScreenRect(null, entry.display.bounds);
  entry.win.showInactive();
  const p = spawn(coreExe, ['--wallpaper', 'attach', hwnd.toString(), r.x, r.y, r.width, r.height].map(String), { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.on('error', (e) => { out = 'ERROR ' + e.message; });
  p.on('close', () => {
    if (out.startsWith('OK')) entry.attached = true;
    else {
      wall.error = out.replace(/^ERROR\s*/, '').trim() || 'could not reach the desktop';
      entry.stopping = true;
      if (!entry.win.isDestroyed()) entry.win.destroy();
    }
    broadcast('wallpaper', wallStatus());
  });
}
async function checkCovered() {
  const c = wallCfg();
  let cov = null;
  if (c.pauseCovered && core.online) { try { cov = (await core.call('desk.covered')).covered; } catch {} }
  let changed = false;
  for (const [id, e] of wall.wins) {
    const r = screen.dipToScreenRect(null, e.display.bounds);
    const covered = !!cov && Math.abs(cov[0] - r.x) < 3 && Math.abs(cov[1] - r.y) < 3 && Math.abs(cov[2] - r.width) < 3 && Math.abs(cov[3] - r.height) < 3;
    const why = covered ? 'a game or app fills the screen' : c.pauseBattery && wall.battery ? 'on battery' : c.pauseLocked && wall.locked ? 'screen locked or asleep' : '';
    const paused = !!why;
    if (why !== e.why) { e.why = why; changed = true; }
    if (paused !== e.paused) { e.paused = paused; broadcast('wallpaper-pause', { id, paused }); }
  }
  if (changed) broadcast('wallpaper', wallStatus());
}
// screens plugged in/out or resized (DPI, resolution): rebuild the windows once things settle
function wallRebuildSoon() {
  if (!config.wallpaper?.enabled || quitting) return;
  clearTimeout(wall.rebuild);
  wall.rebuild = setTimeout(() => { stopWall(); setTimeout(startWall, 400); }, 1500);
}
async function wallPreview(id) {
  const e = wall.wins.get(String(id));
  if (!e || !e.attached || e.win.isDestroyed()) return null;
  try { const img = await e.win.webContents.capturePage(); return 'data:image/jpeg;base64,' + img.resize({ width: 260 }).toJPEG(55).toString('base64'); } catch { return null; }
}

// ---------- NitroSense key → HYPERSPACE ----------
// A small non-elevated `HyperCore --keyagent` starts at logon (HKCU Run) and swaps NitroSense for HYPERSPACE.
// A per-user scheduled task "HYPERSPACE Key" also starts it at logon and every 5 minutes, so if it ever dies it comes
// back by itself without HYPERSPACE being opened (a second copy just exits: the helper holds a mutex).
const agentFile = path.join(process.env.LOCALAPPDATA || os.homedir(), 'HYPERSPACE', 'keyagent.json');
// allowStart on by default: opening NitroSense yourself (Start menu, "NitroSense (open)") still works
const nsCfg = () => ({ enabled: false, mode: 'key', allowStart: true, ...(config.nsKey || {}) });
const KEY_TASK = 'HYPERSPACE Key';
const nitroLink = path.join(process.env.APPDATA || os.homedir(), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'NitroSense (open).lnk');
let keyTaskSig = ''; // what the task was last registered with in this run, so the 1-minute check doesn't re-register it
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Task Scheduler gets one argument string: quote the parts with spaces (the dev `--app-args "<ROOT>"` is already quoted)
const argLine = (a) => a.map((x) => (/\s/.test(x) && !/^".*"$/.test(x) ? `"${x}"` : x)).join(' ');
function keyTaskXml(args) {
  const user = `${process.env.USERDOMAIN || os.hostname()}\\${process.env.USERNAME || os.userInfo().username}`;
  const rep = '<Repetition><Interval>PT5M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>';
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>HYPERSPACE: keeps the NitroSense-key helper running (opens HYPERSPACE on the key).</Description></RegistrationInfo>
  <Triggers>
    <LogonTrigger><Enabled>true</Enabled><UserId>${xmlEsc(user)}</UserId>${rep}</LogonTrigger>
    <TimeTrigger><Enabled>true</Enabled><StartBoundary>2020-01-01T00:00:00</StartBoundary>${rep}</TimeTrigger>
  </Triggers>
  <Principals><Principal id="Author"><UserId>${xmlEsc(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author"><Exec><Command>${xmlEsc(coreExe)}</Command><Arguments>${xmlEsc(argLine(args))}</Arguments></Exec></Actions>
</Task>
`;
}
// register / refresh / remove the task (schtasks wants the XML as UTF-16 with a BOM)
async function syncKeyTask(enabled, args) {
  const sig = enabled ? coreExe + '\n' + argLine(args) : 'off';
  if (sig === keyTaskSig) return;
  if (!enabled) { await schtasks(['/Delete', '/TN', KEY_TASK, '/F']); keyTaskSig = sig; return; }
  const file = path.join(os.tmpdir(), `hs-keytask-${process.pid}.xml`);
  try {
    fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(keyTaskXml(args), 'utf16le')]));
    if ((await schtasks(['/Create', '/F', '/TN', KEY_TASK, '/XML', file])).ok) keyTaskSig = sig;
  } catch {} finally { try { fs.unlinkSync(file); } catch {} }
}
// Start-menu "NitroSense (open)": lets you open NitroSense on purpose while the key helper is on
function syncNitroLink(enabled) {
  try {
    if (enabled && fs.existsSync(coreExe)) shell.writeShortcutLink(nitroLink, 'create', { target: coreExe, args: '--open-nitrosense', icon: coreExe, iconIndex: 0, description: 'Open NitroSense (the HYPERSPACE key helper lets it stay open)' });
    else if (!enabled && fs.existsSync(nitroLink)) fs.unlinkSync(nitroLink);
  } catch {}
}
function agentArgs(mode) {
  const a = ['--keyagent', '--mode', mode, '--app', process.execPath];
  if (nsCfg().allowStart) a.push('--allow-start'); // config.nsKey.allowStart: let NitroSense open when YOU start it from the Start menu
  if (!app.isPackaged) a.push('--app-args', `"${ROOT}"`);
  return a;
}
function keyStatus() {
  let st = null;
  try { st = JSON.parse(fs.readFileSync(agentFile, 'utf8')); process.kill(st.pid, 0); } catch { st = null; }
  return { ...nsCfg(), running: !!st, acerEvents: st?.acerEvents ?? 0, triggers: st?.triggers ?? 0 };
}
async function applyKeyAgent(restart = true) {
  // Linux: no key helper program. The NitroSense key is bound in KDE (System Settings > Shortcuts > Custom) to run
  // `hyperspace`, which brings the open window forward (single instance). See docs/linux-nitrosense-key.md.
  if (IS_LINUX) return { ...keyStatus(), linux: true };
  const c = nsCfg();
  // test runs (off-screen dev checks, or a Claude session testing the installed exe with a throwaway --user-data-dir)
  // must never swap out the real key helper: a helper started from Claude carries CLAUDECODE, so every key press then
  // launched a HYPERSPACE that quit at once (2026-11-19: "hyperspace isn't opening when i hit the button")
  if (process.env.HS_SNAPSHOT || process.env.CLAUDECODE) return keyStatus();
  if (restart) await new Promise((res) => { const p = spawn(coreExe, ['--keyagent-stop'], { windowsHide: true, stdio: 'ignore' }); p.on('exit', res); p.on('error', res); });
  try { app.setLoginItemSettings({ openAtLogin: c.enabled, path: coreExe, args: agentArgs(c.mode), name: 'HYPERSPACE Key' }); } catch {}
  await syncKeyTask(c.enabled, agentArgs(c.mode)); // the safety net that restarts it every 5 min
  syncNitroLink(c.enabled);
  if (c.enabled && (restart || !keyStatus().running)) {
    await new Promise((r) => setTimeout(r, 300));
    const env = { ...process.env }; delete env.CLAUDECODE; delete env.CLAUDE_CODE_ENTRYPOINT; // the app it launches must be a normal one
    spawn(coreExe, agentArgs(c.mode), { detached: true, windowsHide: true, stdio: 'ignore', env }).on('error', () => {}).unref();
    await new Promise((r) => setTimeout(r, 900));
  }
  return keyStatus();
}

// ---------- background regulator: `HyperCore --regulator`, scheduled task "HYPERSPACE Regulator" ----------
// Keeps the fan curve, load-based power modes and the overheat safety net going while HYPERSPACE is closed.
// It stands by by itself whenever this app's admin core has the fans. Settings live in config.regulator; it reads
// config.json, and writes its status to Program Files\HYPERSPACE Core\regulator.json (admin-only folder).
const REG_TASK = 'HYPERSPACE Regulator';
// dev checks may point at a `--regulator-test` folder instead (HS_REG_DIR, unpackaged runs only)
const regDir = (!app.isPackaged && process.env.HS_REG_DIR) || path.join(process.env.ProgramFiles || 'C:\\Program Files', 'HYPERSPACE Core');
const regStatusFile = path.join(regDir, 'regulator.json');
const REG_QUIET = { enabled: false, from: '23:00', to: '07:00', maxPct: 35 }; // night quiet hours: fan curve capped
const REG_LOAD = { quietBelow: 8, perfAbove: 55 }; // power by load: CPU % (quiet under / performance from)
const regCfg = () => {
  const r = config.regulator || {};
  return { enabled: true, power: 'auto', healthCheck: true, ...r, quiet: { ...REG_QUIET, ...(r.quiet || {}) }, thresholds: { ...REG_LOAD, ...(r.thresholds || {}) } };
};
const readSmallJson = (f, max = 512 * 1024) => { try { if (fs.statSync(f).size > max) return null; return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
// what the regulator did while HYPERSPACE was closed (it keeps the newest 300; the panel shows the latest few)
function regEvents(n = 60) {
  const a = readSmallJson(path.join(regDir, 'regulator-events.json'));
  return Array.isArray(a) ? a.slice(-n).filter((e) => e && typeof e.t === 'number' && typeof e.k === 'string').map((e) => ({ t: e.t, k: String(e.k).slice(0, 12), v: String(e.v || '').slice(0, 200), p: e.p, c: e.c, g: e.g })) : [];
}
// weekly fan health check (dust / fan wear): last result + baseline date
function regHealth() {
  const j = readSmallJson(path.join(regDir, 'fan-health.json'), 64 * 1024);
  if (!j || typeof j !== 'object') return null;
  const pick = (r) => (r && typeof r === 'object' ? { t: r.t, status: String(r.status || ''), text: String(r.text || '').slice(0, 300) } : null);
  return { last: pick(j.last), stopped: pick(j.stopped), baseline: j.baseline?.t || null };
}
const schtasks = (args) => new Promise((res) => execFile('schtasks.exe', args, { windowsHide: true, timeout: 15000 }, (e, out) => res({ ok: !e, out: String(out || '') })));
async function regStatus() {
  let st = null;
  try { st = JSON.parse(fs.readFileSync(regStatusFile, 'utf8')); } catch {}
  const running = !!st && Date.now() - (st.updated || 0) < 150e3; // it writes a heartbeat at least once a minute
  const task = (await schtasks(['/query', '/tn', REG_TASK])).ok;
  return {
    ...regCfg(), task, running, canAdmin: core.online && !!core.status.elevated,
    ...(running ? { state: st.state, fans: st.fans, fanPct: st.fanPct, cpuPct: st.cpuPct ?? null, gpuPct: st.gpuPct ?? null, boost: !!st.boost, resets: st.resets || 0, level: st.power, hot: !!st.hot, note: st.note, cpuTemp: st.cpuTemp, gpuTemp: st.gpuTemp, night: !!st.quiet } : {}),
    events: regEvents(), health: regHealth(),
  };
}
// FANS > RUN CHECK NOW: through this app's admin core (which has the fans while HYPERSPACE is open)
async function regHealthRun() {
  if (!core.online || !core.status.elevated) throw new Error('needs the admin core: RESTART AS ADMIN first');
  const r = await core.call('fans.health', {}, 90000);
  return { result: r, status: await regStatus() };
}
// the phone's view: just enough to show it and flip POWER BY LOAD (no schtasks prompts, no admin calls from the phone)
async function regPhone() {
  const s = await regStatus();
  return { enabled: !!s.enabled, power: s.power, task: !!s.task, running: !!s.running, state: s.state || null, level: s.level || null, hot: !!s.hot, fanPct: s.fanPct ?? null, night: !!s.night };
}
let regEnsured = false;
// once per launch, with an admin core (no prompt): refresh the task after an update. Setting it up the first time (force)
// only happens when ON is pressed: it is a program with admin rights that starts by itself, so nobody gets it unasked.
async function ensureRegulator(force = false) {
  if ((regEnsured && !force) || !regCfg().enabled || process.env.HS_SNAPSHOT || !app.isPackaged) return;
  if (!core.online || !core.status.elevated) return;
  regEnsured = true;
  try {
    const c = await core.call('regulator.check', {}, 20000);
    if (force || (c.task && !c.current)) await core.call('regulator.install', { app: process.execPath }, 60000);
  } catch (e) { regEnsured = false; console.warn('regulator:', e.message); }
}
async function regSet(patch) {
  const p = patch || {};
  const next = { ...regCfg() };
  if (typeof p.enabled === 'boolean') next.enabled = p.enabled;
  if (['auto', 'preset', 'off'].includes(p.power)) next.power = p.power;
  if (typeof p.healthCheck === 'boolean') next.healthCheck = p.healthCheck;
  const hm = (v, d) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);
  const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);
  if (p.quiet && typeof p.quiet === 'object') {
    const q = next.quiet;
    next.quiet = { enabled: typeof p.quiet.enabled === 'boolean' ? p.quiet.enabled : q.enabled, from: hm(p.quiet.from, q.from), to: hm(p.quiet.to, q.to), maxPct: num(p.quiet.maxPct ?? q.maxPct, 20, 80, q.maxPct) };
  }
  if (p.thresholds && typeof p.thresholds === 'object') {
    const t = next.thresholds;
    const quietBelow = num(p.thresholds.quietBelow ?? t.quietBelow, 2, 40, t.quietBelow);
    next.thresholds = { quietBelow, perfAbove: Math.max(quietBelow + 15, num(p.thresholds.perfAbove ?? t.perfAbove, 30, 95, t.perfAbove)) };
  }
  const settingsOnly = !('enabled' in p); // quiet hours / thresholds / weekly check: the regulator picks them up from config.json
  config.regulator = next;
  saveConfig();
  if (next.enabled && !settingsOnly && !process.env.HS_SNAPSHOT && !IS_LINUX) { // (no background regulator on Linux: the laptop keeps its own fan control)
    if (core.online && core.status.elevated) await ensureRegulator(true);
    else if (!(await schtasks(['/query', '/tn', REG_TASK])).ok) await core.elevatedCore(['--regulator-install', '--app', process.execPath]); // one Windows prompt
    else await schtasks(['/run', '/tn', REG_TASK]); // registered but stopped (switched off earlier): start it now
    await new Promise((r) => setTimeout(r, 1500));
  }
  return regStatus();
}

// ---------- CRATE: music library (rekordbox via the core + plain folders) ----------
const AUDIO_EXT = new Set(['.mp3', '.wav', '.flac', '.m4a', '.aac', '.ogg', '.opus', '.aif', '.aiff', '.wma']);
const MIME = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.wma': 'audio/x-ms-wma', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jfif': 'image/jpeg' };
const lib = { paths: new Map(), art: new Map(), tracks: [] };
let lastPlaylists = [];
let libRbReady = false; // rekordbox was read (or there is none to read): an unknown track id then really is gone
// SET PREP: HYPERSPACE's own stars / tags / note per track (phone or laptop), crate-prep.json; rekordbox and the files untouched
const cratePrep = require('./crate-prep')({ file: path.join(dataDir, 'crate-prep.json') });
const prepKey = (t) => (t.folder && t.path ? `${path.basename(t.path)}|${t.size}` : null);
// SoundCloud metadata + artwork for the library (fetched on request, then kept)
const sc = new SoundCloud(dataDir);
const scArt = (id) => sc.artPath(id);
sc.on('progress', (p) => broadcast('sc-progress', p));
sc.on('track', (id) => { const p = sc.artPath(id); if (p && !covers.art(id)) lib.art.set(id, p); embedArt(id); });
// …and, when switched on, into the music file too, so rekordbox shows it after "Reload Tag" (see artembed.js)
const artEmbed = new ArtEmbed({
  dataDir, coreExe,
  toJpeg: (src, out) => { const img = nativeImage.createFromPath(src); if (img.isEmpty()) return false; fs.writeFileSync(out, img.resize({ width: 500, height: 500, quality: 'best' }).toJPEG(90)); return true; },
});
artEmbed.on('done', (r) => broadcast('sc-embed', r));
artEmbed.on('error', (e) => broadcast('sc-embed', { error: e.message }));
// PUT COVERS INTO FILES (whole library, by button only) + SUBASHTON covers for your own bootlegs (see covers.js)
const covers = require('./covers').create({ artEmbed, lib, sc, dataDir, root: ROOT, embedOn: () => crateCfg().scEmbed !== false, broadcast });
function embedArt(id, replace = false) {
  if (crateCfg().scEmbed === false || covers.mark(id)) return; // on unless you switched it off; never over a SUBASHTON cover
  const m = sc.get(id), file = lib.paths.get(id), art = sc.artPath(id);
  if (m && m.s !== 'none' && m.art && file && art) artEmbed.add(file, art, m.id, { replace });
}
const crateCfg = () => ({ folders: [], files: [], plays: {}, recent: [], ...(config.crate || {}) });
// ⇩ GET A TRACK (SoundCloud → folder → rekordbox) is a private add-on now (personal/grab, gets dataDir / coreExe / sc
// through the add-on ctx below); the public copy has none, and MUSIC's + ADD menu then shows no GET entry

// ---------- SIDE DOCK + VPN status (see sidedock.js / vpn.js) ----------
const vpn = new Vpn({
  adapters: async () => { if (coreLate()) await core.waitOnline(3000); return core.online ? core.call('net.adapters') : null; },
  names: async () => (core.online ? runningNames() : null),
});
vpn.on('change', (s) => broadcast('vpn', s));
const dock = new SideDock({ root: ROOT, core, mainWin: () => win, getConfig: () => config.sidedock, setConfig: (c) => { config.sidedock = c; saveConfig(); } });
// what the main window knows (CRATE's player) for the dock, and the dock's buttons back to it
let crateNow = null;
const dockSend = (ev, data) => { if (dock.win && !dock.win.isDestroyed()) dock.win.webContents.send('ev', ev, data); };
// ---------- one-click VPN: a WireGuard config (e.g. from your Proton account) switched on and off by the core ----------
// The config is copied to <app data>\vpn\<tunnel>.conf (WireGuard names the tunnel after the file). It holds the
// VPN's private key, so it stays in your own app-data folder and never goes over the phone link.
const vpnDir = path.join(dataDir, 'vpn');
function wgInfo() {
  const p = config.vpnwg;
  const conf = p?.name ? path.join(vpnDir, `${p.name}.conf`) : null;
  return { installed: fs.existsSync(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'WireGuard', 'wireguard.exe')), profile: conf && fs.existsSync(conf) ? { name: p.name, label: p.label } : null, conf };
}
async function wgImport(file) {
  if (!file) {
    // the picker belongs to the main window: when that's minimised or in the tray (the usual case when you click the
    // side dock) Windows hides the picker with it, so bring HYPERSPACE up first
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    const r = await dialog.showOpenDialog(win, { title: 'Choose your WireGuard config (.conf) from Proton', defaultPath: app.getPath('downloads'), properties: ['openFile'], filters: [{ name: 'WireGuard config', extensions: ['conf'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    file = r.filePaths[0];
  }
  const text = fs.readFileSync(file, 'utf8');
  if (!/\[Interface\]/i.test(text) || !/PrivateKey\s*=/i.test(text) || !/\[Peer\]/i.test(text)) throw new Error("that file isn't a WireGuard config");
  const proton = /10\.2\.0\.1|proton/i.test(text) || /proton|wg-/i.test(path.basename(file));
  const name = proton ? 'ProtonVPN-WG' : 'HYPERSPACE-VPN';
  if (config.vpnwg?.name) await core.call('vpn.wg', { action: 'down', name: config.vpnwg.name }).catch(() => {}); // swap cleanly
  fs.mkdirSync(vpnDir, { recursive: true });
  fs.writeFileSync(path.join(vpnDir, `${name}.conf`), text, { mode: 0o600 });
  config.vpnwg = { name, label: `${proton ? 'Proton VPN' : 'WireGuard'} · ${path.basename(file, '.conf')}` };
  saveConfig();
  return wgInfo();
}
async function wgSwitch(on) {
  const i = wgInfo();
  if (!i.installed) throw new Error('WireGuard isn\'t installed');
  if (!i.profile) throw new Error('add your WireGuard config first');
  if (!core.status?.elevated) throw new Error('the VPN switch needs HYPERSPACE\'s core running as admin');
  const r = await core.call('vpn.wg', { action: on ? 'up' : 'down', conf: i.conf, name: i.profile.name });
  if (!r.ok) throw new Error(r.error || 'the tunnel didn\'t start');
  setTimeout(() => vpn.poll?.(), 800);
  return { ...wgInfo(), state: r.state };
}
function vpnOpen(provider) {
  // the VPN's own app (where you press Connect). Known installs first, then the Start menu by name: names are
  // compared without spaces or dots, since the app calls itself "ProtonVPN.Client" but the Start menu says "Proton VPN"
  const PF = process.env.ProgramFiles || 'C:/Program Files', PF86 = process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)';
  const known = [
    ['proton', path.join(PF, 'Proton', 'VPN', 'ProtonVPN.Launcher.exe')],
    ['express', path.join(PF86, 'ExpressVPN', 'expressvpn-ui', 'ExpressVPN.exe')],
    ['express', path.join(PF, 'ExpressVPN', 'expressvpn-ui', 'ExpressVPN.exe')],
  ];
  const want = String(provider || '').toLowerCase().replace(/[^a-z]/g, '');
  const hit = known.find(([k, exe]) => (!want || want.includes(k)) && fs.existsSync(exe));
  if (hit) { spawn(hit[1], [], { detached: true, stdio: 'ignore' }).unref(); return true; }
  const key = (want.replace(/vpn|client|app/g, '') || 'vpn').replace(/[^a-z]/g, '');
  // the Start menu search answers whether it found one, so "no VPN app" can say so instead of doing nothing
  return new Promise((resolve) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-Command', `$a = Get-StartApps | Where-Object { ($_.Name -replace '[^a-zA-Z]','') -like '*${key}*' -and $_.Name -match 'vpn' } | Select-Object -First 1; if ($a) { Start-Process ('shell:AppsFolder\\' + $a.AppID); 'OK' } else { 'NONE' }`], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    ps.stdout.on('data', (d) => { out += d; });
    ps.on('error', () => resolve(false));
    ps.on('close', () => { if (/OK/.test(out)) resolve(true); else reject(); });
    const reject = () => resolve(Promise.reject(new Error('no VPN app found on this computer')));
  });
}
// ---------- VPN on/off through the Proton VPN app you're already signed into ----------
// Proton has no command line, so this presses its own Connect / Disconnect button through Windows UI Automation
// (the same thing screen readers use), then puts its window back how it was: in the tray, minimised or open.
const PROTON_PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]; $S = [System.Windows.Automation.TreeScope]
$WP = [System.Windows.Automation.WindowPattern]::Pattern; $IP = [System.Windows.Automation.InvokePattern]::Pattern
function Win { $p = Get-Process ProtonVPN.Client -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($p) { $A::RootElement.FindFirst($S::Children, (New-Object System.Windows.Automation.PropertyCondition($A::ProcessIdProperty, [int]$p.Id))) } }
function Id($id) { $w.FindFirst($S::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::AutomationIdProperty, $id))) }
function Until($ms, $test) { $t = [Diagnostics.Stopwatch]::StartNew(); while ($t.ElapsedMilliseconds -lt $ms) { $r = & $test; if ($r) { return $r }; Start-Sleep -Milliseconds 250 } }
$launcher = Join-Path $env:ProgramFiles 'Proton\VPN\ProtonVPN.Launcher.exe'
if (-not (Test-Path $launcher)) { 'NOAPP'; exit }
$w = Win; $had = 'tray'
if ($w) { if ($w.GetCurrentPattern($WP).Current.WindowVisualState -eq 'Minimized') { $had = 'min' } else { $had = 'shown' } }
else { Start-Process $launcher -WindowStyle Minimized; $w = Until 25000 { Win } }
if (-not $w) { 'NOWINDOW'; exit }
$card = Until 15000 { Id 'ProtectionTitle' }
if (-not $card) { $w.GetCurrentPattern($WP).SetWindowVisualState('Normal'); 'SIGNIN'; exit }
if ($want -eq 'on') { $btn = Id 'ConnectionCardConnectButton'; $goal = 'Protected' }
else { $btn = Id 'ConnectionCardDisconnectButton'; if (-not $btn) { $btn = Id 'ConnectionCardCancelButton' }; $goal = 'Unprotected' }
if ($btn) { $btn.GetCurrentPattern($IP).Invoke() }
$null = Until 30000 { (Id 'ProtectionTitle').Current.Name -eq $goal }
$state = (Id 'ProtectionTitle').Current.Name
if ($had -eq 'tray') { $w.GetCurrentPattern($WP).Close() } elseif ($had -eq 'min') { $w.GetCurrentPattern($WP).SetWindowVisualState('Minimized') }
'STATE:' + $state
`;
function protonSwitch(on) {
  const script = `$want = '${on ? 'on' : 'off'}'\n${PROTON_PS}`;
  return new Promise((resolve, reject) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    const timer = setTimeout(() => ps.kill(), 75000);
    ps.stdout.on('data', (d) => { out += d; });
    ps.on('error', (e) => { clearTimeout(timer); reject(e); });
    ps.on('close', () => {
      clearTimeout(timer);
      setTimeout(() => vpn.poll?.(), 500);
      if (/NOAPP/.test(out)) return reject(new Error('the Proton VPN app isn\'t installed'));
      if (/NOWINDOW/.test(out)) return reject(new Error('Proton VPN didn\'t open'));
      if (/SIGNIN/.test(out)) return reject(new Error('sign in to Proton VPN once (it\'s open now)'));
      const state = (out.match(/STATE:(.*)/) || [])[1]?.trim();
      if (!state) return reject(new Error('Proton VPN didn\'t answer'));
      if ((state === 'Protected') !== on) return reject(new Error(`Proton VPN says: ${state}`));
      resolve({ state });
    });
  });
}
function vpnToggle(on) {
  on = !!on;
  // a WireGuard profile set up earlier still works; otherwise the Proton app does it
  return wgInfo().profile ? wgSwitch(on) : protonSwitch(on);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_OFFLINETEST) { // dev check: MOBILE MODE, offline, end to end
  setTimeout(async () => {
    const dir = process.env.HS_OFFLINETEST, out = {};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const { session } = require('electron');
      const ses = session.fromPartition('phonetest');
      // trust exactly what an iPhone with the HYPERSPACE certificate installed would
      ses.setCertificateVerifyProc((req, cb) => cb(req.certificate.issuerName === 'HYPERSPACE Local CA' ? 0 : -2));
      const port = config.remote.port + 1;
      const url = `https://127.0.0.1:${port}/renderer/phone.html?mode=phone#k=${config.remote.key}`;
      const p = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { session: ses, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
      p.hsGrab = true;
      const js = (s) => p.webContents.executeJavaScript(s);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `off-${n}.png`), (await p.webContents.capturePage()).toPNG());
      await p.loadURL(url); await wait(6000);
      out.secure = await js(`({ secure: isSecureContext, sw: !!navigator.serviceWorker && !!navigator.serviceWorker.controller, caches: 'caches' in window })`);
      await shot('phone');
      // sync a handful of tracks, then pause
      await js(`document.querySelector('#sync-go') && document.querySelector('#sync-go').click()`); await wait(12000);
      await js(`document.querySelector('#sync-go') && document.querySelector('#sync-go').click()`); await wait(3000);
      out.saved = await js(`caches.open('hs-music').then(c => c.keys()).then(k => ({ tracks: k.filter(r => r.url.includes('/media/track/')).length, covers: k.filter(r => r.url.includes('/media/art/')).length }))`);
      out.meta = await js(`caches.open('hs-meta').then(c => c.match('/meta/library')).then(r => r ? r.json() : null).then(j => j && j.tracks.length)`);
      await shot('synced');
      // the laptop goes away
      remote.stop(); await wait(4000);
      await p.webContents.reload(); await wait(7000);
      out.offlineReload = await js(`({ title: document.title, tabs: [...document.querySelectorAll('#tabs > *')].map(x => x.textContent.trim()), link: document.querySelector('#top-link').classList.contains('on') })`);
      await js(`document.querySelector('[data-tab="music"]').click()`); await wait(3000);
      await js(`document.querySelector('#q').value = 'saved'; document.querySelector('#q').dispatchEvent(new Event('input'))`); await wait(800);
      out.offlineList = await js(`document.querySelector('#count').textContent`);
      await js(`document.querySelector('#list .row') && document.querySelector('#list .row').click()`); await wait(3000);
      out.offlinePlay = await js(`({ src: document.querySelector('#audio').src.slice(0, 5), playing: !document.querySelector('#audio').paused, t: document.querySelector('#audio').currentTime, err: document.querySelector('#audio').error && document.querySelector('#audio').error.message, title: document.querySelector('#p-title').textContent })`);
      await js(`document.querySelector('#audio').pause()`);
      await shot('offline-music');
      await js(`document.querySelector('[data-tab="vj"]').click()`); await wait(2500); await shot('vj');
      await js(`document.querySelector('[data-tab="laptop"]').click()`); await wait(1500); await shot('laptop-away');
      out.laptopTab = await js(`({ pages: [...document.querySelectorAll('.page.on')].map(p => p.dataset.page), tab: [...document.querySelectorAll('#tabs .on')].map(b => b.textContent.trim()), away: !document.querySelector('#away').classList.contains('hidden') })`);
      p.destroy();
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'offline.json'), JSON.stringify(out, null, 1));
  }, 7000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_PHONETEST) { // dev check: the phone app in a phone-sized window
  setTimeout(async () => {
    const dir = process.env.HS_PHONETEST, out = {};
    try {
      const url = `http://127.0.0.1:${config.remote.port}/renderer/phone.html#k=${config.remote.key}`;
      const p = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
      p.hsGrab = true; // keep app events away from it (it gets them over the phone link like a real phone)
      await p.loadURL(url);
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const shot = async (n) => fs.writeFileSync(path.join(dir, `phone-${n}.png`), (await p.webContents.capturePage()).toPNG());
      const js = (s) => p.webContents.executeJavaScript(s);
      await wait(5000); await shot('home');
      await js(`document.querySelector('[data-tab="music"]').click()`); await wait(6000);
      out.musicCount = await js(`document.querySelector('#count').textContent`);
      await js(`document.querySelector('#q').value='bpm:140'; document.querySelector('#q').dispatchEvent(new Event('input'))`); await wait(800);
      out.filtered = await js(`document.querySelector('#count').textContent`);
      await js(`document.querySelector('#list .row')?.click()`); await wait(4000); // (no row when the test library is empty)
      out.phonePlayback = await js(`({ src: !!document.querySelector('#audio').src, paused: document.querySelector('#audio').paused, t: document.querySelector('#audio').currentTime, err: document.querySelector('#audio').error && document.querySelector('#audio').error.message, title: document.querySelector('#p-title').textContent })`);
      await js(`document.querySelector('#audio').pause()`);
      await shot('music');
      await js(`document.querySelector('[data-tab="control"]').click()`); await wait(2500); await shot('control');
      // NOTES + LISTS pages, and the MASTER LINK swap (the stored key is now this phone's own 43-character token)
      out.storedKeyLength = await js(`localStorage.getItem('hs-key').length`);
      await js(`document.querySelector('[data-tab="notes"]').click()`); await wait(2500); await shot('notes');
      out.notes = await js(`document.querySelector('[data-page="notes"]').innerText`);
      await js(`document.querySelector('#n-list [data-note]')?.click()`); await wait(1500); await shot('note-open');
      out.noteOpen = await js(`document.querySelector('#note-sheet').classList.contains('hidden') ? null : document.querySelector('#note-sheet').innerText`);
      await js(`document.querySelector('#note-x').click(); document.querySelector('[data-tab="lists"]').click()`); await wait(2500); await shot('lists');
      out.lists = await js(`document.querySelector('[data-page="lists"]').innerText`);
      await js(`document.querySelector('#l-daily input[data-kind]')?.click(); document.querySelector('#l-new').value = 'from the phone'; document.querySelector('#l-add').click()`); await wait(1500); await shot('lists-after');
      await js(`document.querySelector('[data-tab="notes"]').click(); document.querySelector('#qn').value = 'quick phone note'; document.querySelector('#qn-add').click()`); await wait(2000);
      out.todoAfter = api.todoGet(); out.noteTitles = (notes.isOpen ? notes.list() : []).map((n) => n.title);
      out.trusted = remote.trustedPhones();
      p.destroy();
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'phone.json'), JSON.stringify(out, null, 1));
  }, 6000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_POWERTEST && process.env.HS_USERDATA && process.env.HS_FILES_HOME) { // dev check: phone JOBS (clipboard, download, convert, alerts, laptop off) in a hidden 375x812 phone; throwaway profile + FILES folders, pretend clipboard and browser
  setTimeout(async () => {
    const dir = process.env.HS_POWERTEST, out = { checks: {}, errors: [] };
    const okc = (name, v, info) => { out.checks[name] = v ? 'PASS' : `FAIL ${info === undefined ? '' : JSON.stringify(info).slice(0, 300)}`; };
    let p;
    try {
      const url = `http://127.0.0.1:${config.remote.port}/renderer/phone.html#k=${config.remote.key}`;
      p = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { backgroundThrottling: false } });
      p.hsGrab = true;
      p.webContents.setAudioMuted(true);
      p.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 200)); });
      await p.loadURL(url);
      p.webContents.debugger.attach('1.3');
      await p.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: false });
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = (s) => p.webContents.executeJavaScript(s, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `power-${n}.png`), (await p.webContents.capturePage()).toPNG());
      const until = async (expr, ms = 20000) => { const t = Date.now(); for (;;) { const v = await js(expr).catch(() => null); if (v) return v; if (Date.now() - t > ms) return v; await wait(200); } };
      const toastNow = () => js(`document.querySelector('#toast').textContent`);
      await until(`window.PhoneUI && window.PhoneUI.up() && !!window.PhonePower`);
      out.width = await js('innerWidth');
      // JOBS is a tile on HOME
      await js(`document.querySelector('#tabs .tb-hub').click()`); await wait(400);
      okc('JOBS is on HOME', await js(`!!document.querySelector('#hub [data-go="jobs"]')`));
      await js(`document.querySelector('#hub [data-go="jobs"]').click()`); await wait(1200);
      okc('JOBS page opens', await js(`document.querySelector('[data-page="jobs"]').classList.contains('on')`));
      await shot('1-jobs');
      // CLIPBOARD: phone → laptop, open a link, laptop → phone
      await js(`document.querySelector('#pw-clip').value = 'hello from the phone ✦'; document.querySelector('#pw-send').click()`); await wait(1200);
      okc('clipboard: phone text lands on the laptop', phoneTestSide.clip === 'hello from the phone ✦', phoneTestSide.clip);
      await js(`document.querySelector('#pw-clip').value = 'javascript:alert(1)'; document.querySelector('#pw-open').click()`); await wait(600);
      okc('clipboard: a non-http link is not opened', phoneTestSide.opened.length === 0 && /ONLY ONE/.test(await toastNow()), await toastNow());
      await js(`document.querySelector('#pw-clip').value = 'https://example.com/from-phone'; document.querySelector('#pw-open').click()`); await wait(1200);
      okc('clipboard: a link opens in the laptop browser', phoneTestSide.opened[0] === 'https://example.com/from-phone', phoneTestSide.opened);
      phoneTestSide.clip = 'copied on the laptop';
      await js(`document.querySelector('#pw-get').click()`); await wait(1200);
      okc('clipboard: laptop clipboard comes to the phone', (await js(`document.querySelector('#pw-clip').value`)) === 'copied on the laptop');
      await shot('2-clipboard');
      // DOWNLOAD ON LAPTOP: a private address is refused; a public file (HS_POWER_DL, optional) is saved
      await js(`document.querySelector('#pw-url').value = 'http://127.0.0.1:${config.remote.port}/renderer/phone.html'; document.querySelector('#pw-dl').click()`); await wait(1000);
      okc('download: this laptop\'s own address is refused', /PRIVATE OR LOCAL/.test(await toastNow()), await toastNow());
      if (process.env.HS_POWER_DL) {
        await js(`document.querySelector('#pw-url').value = ${JSON.stringify(process.env.HS_POWER_DL)}; document.querySelector('#pw-dl').click()`);
        const dl = await until(`(() => { const r = [...document.querySelectorAll('.pw-job')].find((x) => /DOWNLOAD/.test(x.innerText)); return r && /DONE|FAILED/.test(r.innerText) ? r.innerText : null; })()`, 60000);
        okc('download: a public file is saved into Downloads', /DONE/.test(dl || '') && fs.readdirSync(path.join(process.env.HS_FILES_HOME, 'Downloads')).some((f) => !f.endsWith('.part')), dl);
        out.download = dl;
      }
      // CONVERT: FILES → DOCUMENTS → the clip → ⚙ CONVERT → SHRINK, then stay on FILES so the finish shows as a badge
      await js(`window.PhoneUI.show('files')`); await wait(1500);
      await js(`document.querySelector('.fx-tile[data-root="documents"]').click()`);
      await until(`document.querySelector('.fx-row[data-rel="clip.mp4"]')`);
      await js(`document.querySelector('.fx-row[data-rel="clip.mp4"]').click()`);
      await until(`!document.querySelector('#fx-sheet').classList.contains('hidden')`);
      okc('file card offers ⚙ CONVERT for a video', await js(`!document.querySelector('#fx-conv').classList.contains('hidden')`));
      await shot('3-filecard');
      await js(`document.querySelector('#fx-conv').click()`); await wait(400);
      await shot('4-convert-sheet');
      okc('convert sheet: shrink + audio for a video', await js(`!!document.querySelector('#pw-sheet [data-do="shrink"]') && !!document.querySelector('#pw-sheet [data-do="audio"]')`));
      await js(`document.querySelector('#pw-sheet [data-do="shrink"]').click()`);
      const doneToast = await until(`/DONE/.test(document.querySelector('#toast').textContent) ? document.querySelector('#toast').textContent : null`, 90000);
      okc('done alert: toast when the job finishes', /✓ DONE · SHRINK/.test(doneToast || ''), doneToast);
      okc('done alert: badge on HOME', await js(`document.querySelector('#tabs .tb-hub .pw-badge')?.textContent === '1'`), await js(`document.querySelector('#tabs .tb-hub').innerHTML`));
      okc('shrink result next to the video', fs.existsSync(path.join(process.env.HS_FILES_HOME, 'Documents', 'clip (small).mp4')));
      await shot('5-badge');
      // PICTURES → PICK ALL → JOBS → MAKE ONE PDF → SHOW IN FILES
      await js(`document.querySelector('[data-cr="home"]').click()`); await wait(800);
      await js(`document.querySelector('.fx-tile[data-root="pictures"]').click()`);
      await until(`document.querySelector('[data-pickall]')`);
      await js(`document.querySelector('[data-pickall]').click()`); await wait(300);
      await js(`window.PhoneUI.show('jobs')`); await wait(800);
      okc('opening JOBS clears the badge', await js(`!document.querySelector('#tabs .tb-hub .pw-badge')`));
      okc('picked pictures listed', (await js(`document.querySelectorAll('.pw-pick').length`)) === 2);
      await js(`document.querySelector('#pw-picked [data-v="downloads"]').click(); document.querySelector('#pw-picked [data-do="pdf"]').click()`);
      const pdfRow = await until(`(() => { const r = [...document.querySelectorAll('.pw-job')].find((x) => /PDF/.test(x.innerText)); return r && /DONE|FAILED/.test(r.innerText) ? r.innerText : null; })()`, 60000);
      okc('photos → one PDF in Downloads', /DONE/.test(pdfRow || '') && fs.readdirSync(path.join(process.env.HS_FILES_HOME, 'Downloads')).some((f) => f.endsWith('.pdf')), pdfRow);
      okc('no badge while JOBS is open', await js(`!document.querySelector('#tabs .tb-hub .pw-badge')`));
      await shot('6-jobs-list');
      await js(`[...document.querySelectorAll('.pw-job')].find((x) => /PDF/.test(x.innerText)).querySelector('[data-show]').click()`);
      const card = await until(`!document.querySelector('#fx-sheet').classList.contains('hidden') ? document.querySelector('#fx-s-name').textContent : null`);
      okc('SHOW IN FILES opens the result\'s card', /\.pdf$/.test(card || ''), card);
      await js(`document.querySelector('#fx-s-x').click()`);
      // LAPTOP OFF: the phone says so at once and never waits on it
      await js(`window.PhoneUI.show('jobs')`); await wait(400);
      // (stop the link and drop the connections the phone already holds open, as a laptop that went away would)
      remote.handle = async (req) => { req.socket.destroy(); };
      remote.stop();
      out.offAfter = Date.now();
      await until(`!window.PhoneUI.up()`, 30000);
      out.offAfter = Date.now() - out.offAfter;
      const t0 = Date.now();
      await js(`document.querySelector('#pw-clip').value = 'x'; document.querySelector('#pw-send').click()`);
      const offToast = await toastNow(), ms = Date.now() - t0;
      okc('laptop off: a tap answers at once with LAPTOP NOT CONNECTED', /LAPTOP NOT CONNECTED/.test(offToast) && ms < 1500, { offToast, ms });
      okc('laptop off: JOBS shows the not-connected card', await js(`!document.querySelector('#pw-away').classList.contains('hidden')`));
      await until(`!document.querySelector('#lost').classList.contains('hidden')`, 15000);
      okc('laptop off: the LAPTOP NOT ANSWERING card shows too', await js(`!document.querySelector('#lost').classList.contains('hidden')`));
      await shot('7-laptop-off');
      out.jobs = phoneJobs.api.jobsList().jobs.map((j) => `${j.state} ${j.title} ${j.error || ''}`);
    } catch (e) { out.error = e.stack; }
    try { p?.destroy(); } catch {}
    fs.writeFileSync(path.join(dir, 'power.json'), JSON.stringify(out, null, 1));
    app.exit(0);
  }, 6000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_R2TEST && process.env.HS_USERDATA && process.env.HS_FILES_HOME && process.env.HS_MUSIC_DIR) { // dev check: phone round 2 (SEARCH INSIDE FILES, SET PREP, ONE-TAP buttons, laptop off) in a hidden 375x812 phone; throwaway profile, FILES folders and music, pretend lock/sleep/open
  setTimeout(async () => {
    const dir = process.env.HS_R2TEST, out = { checks: {}, errors: [] };
    const musicBefore = Object.fromEntries(fs.readdirSync(process.env.HS_MUSIC_DIR).map((f) => [f, fs.statSync(path.join(process.env.HS_MUSIC_DIR, f)).mtimeMs]));
    const okc = (name, v, info) => { out.checks[name] = v ? 'PASS' : `FAIL ${info === undefined ? '' : JSON.stringify(info).slice(0, 300)}`; };
    let p;
    try {
      const url = `http://127.0.0.1:${config.remote.port}/renderer/phone.html#k=${config.remote.key}`;
      p = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { backgroundThrottling: false } });
      p.hsGrab = true;
      p.webContents.setAudioMuted(true);
      p.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 200)); });
      await p.loadURL(url);
      p.webContents.debugger.attach('1.3');
      await p.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: false });
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = (s) => p.webContents.executeJavaScript(s, true);
      // (a hidden window paints late: the DevTools screenshot draws a fresh frame)
      const shot = async (n) => { const r = await p.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(dir, `r2-${n}.png`), Buffer.from(r.data, 'base64')); };
      const until = async (expr, ms = 20000) => { const t = Date.now(); for (;;) { const v = await js(expr).catch(() => null); if (v) return v; if (Date.now() - t > ms) return v; await wait(200); } };
      const untilMain = async (fn, ms = 30000) => { const t = Date.now(); for (;;) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() - t > ms) return v; await wait(250); } };
      const toastNow = () => js(`document.querySelector('#toast').textContent`);
      const type = (sel, v) => js(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await until(`window.PhoneUI && window.PhoneUI.up() && !!window.PhonePower && !!window.PhonePrep`);
      out.width = await js('innerWidth');

      // ---------- SEARCH INSIDE FILES ----------
      const ix = await untilMain(() => phoneContent._st.lastWalk && !phoneContent._st.queue.length && !phoneContent._st.running && phoneContent._ix.size >= 3, 90000);
      okc('search: the laptop indexed the test documents', ix, phoneContent.api._status());
      let made = null; try { made = await remote.api.phoneNoteNew('Gig ideas', 'Ask about the quokka backdrop for Friday'); } catch (e) { made = { error: e.message }; }
      out.noteMade = made && (made.locked ? 'locked' : made.error || 'ok');
      await js(`window.PhoneUI.show('files')`); await wait(1200);
      await type('#fx-q', 'tangerine smoke');
      const hit = await until(`document.querySelector('.fx-snip mark') ? [...document.querySelectorAll('.fx-snip mark')].map((m) => m.textContent).join('|') : null`, 15000);
      okc('search: a PDF found by the words inside it, words highlighted', /tangerine/i.test(hit || '') && /smoke/i.test(hit || ''), hit);
      okc('search: INSIDE FILES heading with a count', /INSIDE FILES/.test(await js(`document.querySelector('#fx-body').innerText`)));
      await wait(800); await shot('1-search-pdf');
      await type('#fx-q', 'xsscheck');
      await until(`document.querySelector('.fx-snip mark')?.textContent.toLowerCase() === 'xsscheck'`, 10000);
      okc('search: document text shows as text, never as page code', await js(`!document.querySelector('#fx-body img') && /<img/.test(document.querySelector('.fx-snip').textContent)`), await js(`document.querySelector('.fx-snip')?.innerHTML`));
      okc('search: a file named like passwords is never read', !(await phoneContent.api.filesFind('zanzibar')).items.length && ![...phoneContent._ix.values()].some((x) => /passwords/i.test(x.name)));
      await type('#fx-q', 'marmalade');
      await until(`document.querySelector('.fx-snip mark')?.textContent.toLowerCase() === 'marmalade'`, 10000);
      await js(`document.querySelector('.fx-snip').closest('.fx-row').click()`);
      const card = await until(`!document.querySelector('#fx-sheet').classList.contains('hidden') ? document.querySelector('#fx-s-name').textContent : null`);
      okc('search: tapping a match opens the FILES file card (docx)', card === 'contract.docx', card);
      await shot('2-filecard');
      await js(`document.querySelector('#fx-s-x').click()`);
      if (out.noteMade === 'ok') {
        await type('#fx-q', 'quokka backdrop');
        const nrow = await until(`document.querySelector('.fx-row[data-note]') ? document.querySelector('.fx-row[data-note]').innerText : null`, 10000);
        okc('search: a NOTES page found, marked', /Gig ideas/.test(nrow || '') && (await js(`!!document.querySelector('.fx-row[data-note] mark')`)), nrow);
        await shot('3-search-notes');
        await js(`document.querySelector('.fx-row[data-note]').click()`);
        const opened = await until(`!document.querySelector('#note-sheet').classList.contains('hidden') ? document.querySelector('#note-t').value : null`, 10000);
        okc('search: tapping a NOTES match opens the page', opened === 'Gig ideas', opened);
        await js(`document.querySelector('#note-x').click()`); await wait(300);
      } else okc('search: NOTES (skipped: notes not open in the throwaway profile)', true);
      phoneContent.save();
      const ixFile = path.join(dataDir, 'phone-content.idx'), ixRaw = fs.existsSync(ixFile) ? fs.readFileSync(ixFile) : null;
      okc('index file written and sealed (no document text readable in it)', ixRaw && !ixRaw.toString('latin1').includes('tangerine') && !ixRaw.toString('utf8').includes('marmalade'), ixRaw && ixRaw.length);
      okc('index file holds no note text', ixRaw && !require('electron').safeStorage.decryptString(ixRaw).includes('quokka'));

      // ---------- FILES PREVIEWS (Windows' own thumbnails, in the real app) ----------
      await type('#fx-q', ''); await wait(700);
      await until(`document.querySelector('.fx-tile[data-root="pictures"]')`, 10000);
      await js(`document.querySelector('.fx-tile[data-root="pictures"]').click()`);
      const peek = await until(`document.querySelectorAll('.fx-row[data-rel="Shows"] .fx-peek i.has').length`, 20000);
      okc('previews: a folder row shows pictures from deep inside it', peek >= 3, peek);
      await wait(900); await shot('p1-folder-peek');
      for (const rel of ['Shows', 'Shows/2025', 'Shows/2025/Gig']) {
        await until(`document.querySelector('.fx-row[data-rel=${JSON.stringify(rel)}]')`, 10000);
        await js(`document.querySelector('.fx-row[data-rel=${JSON.stringify(rel)}]').click()`);
      }
      const rowsTh = await until(`document.querySelectorAll('.fx-i.fx-th.has').length >= 5 ? document.querySelectorAll('.fx-i.fx-th.has').length : 0`, 20000);
      okc('previews: every picture in a folder has its own small picture', rowsTh >= 5, rowsTh);
      await wait(900); await shot('p2-rows');
      await js(`document.querySelector('[data-grid]').click()`);
      const cells = await until(`document.querySelectorAll('.fx-grid .fx-ci.has').length >= 5 ? document.querySelectorAll('.fx-grid .fx-ci.has').length : 0`, 10000);
      okc('previews: GRID shows the pictures as tiles', cells >= 5, cells);
      await wait(900); await shot('p3-grid');
      await js(`document.querySelector('.fx-grid .fx-cell').click()`);
      okc('previews: tapping a tile opens its file card', !!(await until(`!document.querySelector('#fx-sheet').classList.contains('hidden')`, 10000)));
      okc('the upload box stays hidden when a picture card opens', await js(`document.querySelector('input#fx-pick').classList.contains('hidden') && !document.querySelector('#fx-pickone').classList.contains('hidden')`));
      okc('back: the file card has a ‹ BACK button', await js(`!!document.querySelector('#fx-sheet .m-back')`));
      await js(`history.back()`);
      okc('back: the phone\'s Back closes the card, the folder stays', !!(await until(`document.querySelector('#fx-sheet').classList.contains('hidden') && !!document.querySelector('.fx-cell')`, 5000)));
      await js(`document.querySelector('[data-grid]').click()`); await wait(300);
      okc('back: a ‹ BACK button in the folder bar', await js(`!!document.querySelector('#fx-crumb [data-back]')`));
      await js(`document.querySelector('#fx-crumb [data-back]').click()`);
      okc('back: ‹ BACK goes up to the folder before (2025)', !!(await until(`document.querySelector('.fx-row[data-rel="Shows/2025/Gig"]')`, 8000)));
      await js(`history.back()`);
      okc('back: the phone\'s Back goes one more step (Shows)', !!(await until(`document.querySelector('.fx-row[data-rel="Shows/2025"]')`, 8000)));
      await js(`history.back()`); await js(`history.back()`);
      okc('back: past the first folder, the FILES home', !!(await until(`document.querySelector('.fx-tile[data-root="pictures"]') && !document.querySelector('#fx-crumb [data-back]')`, 8000)));
      await wait(900); await shot('p4-back-home');

      // ---------- SET PREP ----------
      await js(`window.PhoneUI.show('music')`);
      await until(`document.querySelectorAll('#list .row').length >= 2`, 30000);
      await js(`document.querySelector('#list .row').click()`); await wait(800);
      const tid = await until(`window.PhoneMusic.track()?.id`, 10000);
      okc('prep: a track plays on the phone, ✎ PREP shows in its chips', tid && (await js(`!!document.querySelector('#np-prep')`)), tid);
      await js(`document.querySelector('#np-prep').click()`); await wait(400);
      okc('prep: the sheet opens with the track name', await js(`!document.querySelector('#prep-sheet').classList.contains('hidden') && document.querySelector('#pp-name').textContent.length > 0`));
      await js(`document.querySelector('#pp-stars [data-star="4"]').click()`); await wait(200);
      await js(`document.querySelector('#pp-tags [data-tag="warmup"]').click()`); await wait(200);
      await js(`document.querySelector('#pp-new').value = 'Sunrise Set'; document.querySelector('#pp-add').click()`); await wait(200);
      await js(`(() => { const n = document.querySelector('#pp-note'); n.value = 'mix out at the second drop'; n.dispatchEvent(new Event('input')); n.blur(); })()`);
      const saved = await untilMain(() => { const g = cratePrep.get(tid); return g.stars === 4 && g.tags.includes('warmup') && g.tags.includes('sunrise set') && g.note === 'mix out at the second drop' ? g : null; }, 15000);
      okc('prep: stars, tags, note saved in CRATE\'s data on the laptop', saved, cratePrep.get(tid));
      okc('prep: the laptop library has them too (CRATE list)', lib.tracks.find((t) => t.id === tid)?.stars === 4);
      const tf = lib.paths.get(tid);
      okc('prep: nothing written into the music file', tf && fs.statSync(tf).mtimeMs === musicBefore[path.basename(tf)], { tf: tf && path.basename(tf) });
      await until(`/SAVED IN CRATE/.test(document.querySelector('#pp-st').textContent)`, 10000);
      await shot('4-prep-sheet');
      await js(`document.querySelector('#pp-x').click()`); await wait(300);
      const opts = await js(`[...document.querySelectorAll('#pl option')].map((o) => o.textContent).join('|')`);
      okc('prep: STARRED and tag lists in the list picker', /STARRED \(1\)/.test(opts) && /# warmup \(1\)/.test(opts) && /# sunrise set/.test(opts), opts);
      await js(`(() => { const s = document.querySelector('#pl'); s.value = 'prep:stars'; s.dispatchEvent(new Event('change')); })()`); await wait(400);
      okc('prep: STARRED shows just that track', (await js(`document.querySelectorAll('#list .row').length`)) === 1 && /☆☆☆☆/.test(await js(`document.querySelector('#list .row').innerText`)));
      await type('#q', 'tag:sunrise'); await wait(400);
      okc('prep: search tag:… finds it', (await js(`document.querySelectorAll('#list .row').length`)) === 1);
      await shot('5-starred');
      await type('#q', '');
      await js(`(() => { const s = document.querySelector('#pl'); s.value = ''; s.dispatchEvent(new Event('change')); })()`);

      // ---------- ONE-TAP BUTTONS ----------
      await js(`window.PhoneUI.show('jobs')`);
      await until(`/Off\\./.test(document.querySelector('#pw-btns').innerText)`, 10000);
      okc('buttons: off by default, the phone says where to turn them on', await js(`/SETTINGS/.test(document.querySelector('#pw-btns').innerText) && !document.querySelector('[data-btn]')`));
      let refused = null; try { await remote.api.buttonRun(phoneButtons.laptop.buttonsGet().list[0].id); } catch (e) { refused = e.message; }
      okc('buttons: off, a press by id is refused on the laptop', /off/.test(refused || ''), refused);
      phoneButtons.laptop.buttonsOn(true);
      await js(`window.PhoneUI.show('files')`); await wait(300); await js(`window.PhoneUI.show('jobs')`);
      await until(`document.querySelectorAll('[data-btn]').length >= 3`, 10000);
      const labels = await js(`[...document.querySelectorAll('[data-btn] b')].map((b) => b.textContent).join('|')`);
      okc('buttons: on, the starter buttons show', /LOCK LAPTOP/.test(labels) && /SLEEP/.test(labels) && /BACK UP NOTES/.test(labels), labels);
      const lockSel = `[...document.querySelectorAll('[data-btn]')].find((b) => /LOCK/.test(b.innerText))`;
      await js(`${lockSel}.click()`); await wait(300);
      okc('buttons: first tap only arms it (TAP AGAIN), nothing runs', /TAP AGAIN/.test(await js(`${lockSel}?.innerText || document.querySelector('.pw-btn.sure').innerText`)) && !phoneTestSide.pressed.includes('lock'));
      await js(`document.querySelector('.pw-btn.sure').click()`); // (armed for 3 s: pressed straight away)
      const lockRow = await until(`(() => { const r = [...document.querySelectorAll('.pw-job')].find((x) => /LOCK/.test(x.innerText)); return r && /DONE|FAILED/.test(r.innerText) ? r.innerText : null; })()`, 15000);
      okc('buttons: second tap runs it as a JOBS entry (pretend lock)', /DONE/.test(lockRow || '') && phoneTestSide.pressed.includes('lock'), { lockRow, pressed: phoneTestSide.pressed, jobs: await js('document.querySelector("#pw-jobs").innerText.slice(0, 300)') });
      okc('buttons: what the phone was told holds no paths or commands', !JSON.stringify(remote.api.buttonsList()).match(/[a-z]:\\|powershell|\.ps1/i));
      let bogus = null; try { await remote.api.buttonRun('../../etc'); } catch (e) { bogus = e.message; }
      okc('buttons: an unknown id is refused', /gone/.test(bogus || ''), bogus);
      okc('buttons: the editor calls are not on the phone link', !['buttonsAdd', 'buttonsOn', 'buttonsRemove', 'buttonsTrust', 'buttonsGet', 'cratePrep'].some((k) => Object.hasOwn(remote.api, k)));
      await shot('7-buttons-done');
      // the laptop's own settings card (SETTINGS > GENERAL), in the hidden main window
      if (win && !win.isDestroyed()) {
        await win.webContents.executeJavaScript(`showView('settings')`, true).catch(() => {});
        const t1 = Date.now(); let cardTxt = '';
        while (Date.now() - t1 < 8000 && !/LOCK LAPTOP/.test(cardTxt)) { await wait(300); cardTxt = await win.webContents.executeJavaScript(`document.querySelector('.pb-card')?.innerText || ''`, true).catch(() => ''); }
        okc('laptop: SETTINGS card lists the buttons with its on/off switch', /PHONE ONE-TAP BUTTONS/.test(cardTxt) && /LOCK LAPTOP/.test(cardTxt) && await win.webContents.executeJavaScript(`document.querySelector('#pb-on')?.checked === true`, true), cardTxt.slice(0, 200));
        await win.webContents.executeJavaScript(`document.querySelector('#set-tabs [data-st="general"]')?.click()`, true).catch(() => {});
        await wait(500);
        await win.webContents.executeJavaScript(`document.querySelector('.pb-card')?.scrollIntoView()`, true).catch(() => {});
        await wait(400);
        fs.writeFileSync(path.join(dir, 'r2-laptop-card.png'), (await win.webContents.capturePage()).toPNG());
      }

      // ---------- FILE MANAGEMENT (its own throwaway sub-folder: Documents / Manage) ----------
      const MG = path.join(process.env.HS_FILES_HOME, 'Documents', 'Manage');
      const mg = (...p) => path.join(MG, ...p);
      if (fs.existsSync(MG)) {
        const rowSel = (rel) => `document.querySelector('#fx-body .fx-row[data-rel=${JSON.stringify(rel)}]')`;
        // (a row is tapped once it is drawn: the folder may still be redrawing after a change)
        const tapRow = async (rel) => { await until(rowSel(rel), 10000); await wait(150); await js(`${rowSel(rel)}?.click()`); };
        const openManage = async () => {
          await js(`window.PhoneUI.show('files')`); await wait(300);
          await type('#fx-q', ''); await wait(500);
          await js(`document.querySelector('#fx-crumb [data-cr="home"]')?.click()`); await wait(300);
          await until(`document.querySelector('.fx-tile[data-root="documents"]')`, 10000);
          await js(`document.querySelector('.fx-tile[data-root="documents"]').click()`);
          await until(rowSel('Manage'), 10000); await tapRow('Manage');
          return until(rowSel('Manage/flyer.txt'), 10000);
        };
        okc('manage: the Manage folder opens', !!(await openManage()));
        okc('manage: ☐ SELECT and ＋ ADD in the folder bar', await js(`!!document.querySelector('#fx-crumb [data-fm="select"]') && !!document.querySelector('#fx-crumb [data-fm="add"]')`));
        await js(`document.querySelector('#fx-crumb [data-fm="select"]').click()`); await wait(200);
        await tapRow('Manage/flyer.txt'); await tapRow('Manage/b-side.txt'); await wait(200);
        const bar = await js(`!document.querySelector('#fm-bar').classList.contains('hidden') ? document.querySelector('#fm-count').textContent : null`);
        okc('manage: SELECT shows ticks and the action bar (2 FILES PICKED)', bar === '2 FILES PICKED' && (await js(`document.querySelectorAll('#fx-body .fx-row.fm-on').length`)) === 2, bar);
        okc('manage: RENAME only works with one picked', await js(`document.querySelector('#fm-ren').disabled && !document.querySelector('#fm-del').disabled`));
        await wait(500); await shot('m1-select');
        await js(`document.querySelector('#fm-del').click()`);
        const undoTxt = await until(`!document.querySelector('#fm-undo').classList.contains('hidden') ? document.querySelector('#fm-undo').innerText : null`, 10000);
        okc('manage: DELETE moves both into the hidden phone-trash, UNDO shows', /UNDO/.test(undoTxt || '') && !fs.existsSync(mg('flyer.txt')) && !fs.existsSync(mg('b-side.txt'))
          && fs.readdirSync(path.join(process.env.HS_FILES_HOME, 'Documents', '.hs-phone-trash')).length === 2, undoTxt);
        okc('manage: the laptop shows PHONE DELETED 2 FILES · UNDO IN FILES', phoneTestSide.notices.some((m) => /PHONE DELETED 2 FILES · UNDO IN FILES/.test(m)), phoneTestSide.notices);
        okc('manage: the folder on the phone no longer lists them', !!(await until(`!${rowSel('Manage/flyer.txt')}`, 8000)));
        await wait(300); await shot('m2-undo');
        await js(`document.querySelector('#fm-undo-b').click()`);
        okc('manage: ↺ UNDO puts both back on the laptop', !!(await untilMain(() => fs.existsSync(mg('flyer.txt')) && fs.existsSync(mg('b-side.txt')), 10000)));
        okc('manage: …and the folder lists them again', !!(await until(rowSel('Manage/flyer.txt'), 8000)));
        // long press on a folder: SELECT mode with it ticked, then MOVE through the folder picker
        await js(`(() => { const r = ${rowSel('Manage/Old Sets')}; const b = r.getBoundingClientRect(); r.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: b.x + 40, clientY: b.y + 10, pointerType: 'touch' })); })()`);
        await wait(800);
        await js(`(() => { const r = ${rowSel('Manage/Old Sets')}; r.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' })); r.click(); })()`);
        await wait(200);
        okc('manage: a long press starts SELECT with that folder ticked (and does not open it)', await js(`!document.querySelector('#fm-bar').classList.contains('hidden') && document.querySelector('#fm-count').textContent === '1 FOLDER PICKED' && !!${rowSel('Manage/Old Sets')}`));
        await js(`document.querySelector('#fm-mv').click()`);
        await until(`!document.querySelector('#fm-sheet').classList.contains('hidden') && document.querySelectorAll('#fm-dirs .fm-dir').length`, 8000);
        okc('manage: the picker greys out the picked folder itself', await js(`document.querySelector('#fm-dirs [data-pd="Manage/Old Sets"]')?.disabled === true`));
        await js(`document.querySelector('[data-proot="music"]').click()`);
        await until(`document.querySelector('#fm-dirs .hint, #fm-dirs .fm-dir') && document.querySelector('[data-proot="music"]').classList.contains('on')`, 8000);
        await wait(400); await shot('m3-picker');
        await js(`document.querySelector('[data-go="here"]').click()`);
        okc('manage: MOVE HERE moved the folder into Music on the laptop', !!(await untilMain(() => fs.existsSync(path.join(process.env.HS_FILES_HOME, 'Music', 'Old Sets', 'warmup.txt')), 10000)) && !fs.existsSync(mg('Old Sets')));
        okc('manage: the phone says MOVED 1 TO MUSIC', /MOVED 1 TO MUSIC/.test(await toastNow()), await toastNow());
        // the file card: EDIT plain text
        await until(`!document.querySelector('#fm-bar') || document.querySelector('#fm-bar').classList.contains('hidden')`, 5000);
        await tapRow('Manage/setlist.txt');
        await until(`!document.querySelector('#fx-sheet').classList.contains('hidden')`, 8000);
        okc('manage: the file card has RENAME, MOVE / COPY, DELETE and EDIT TEXT', await js(`['#fx-ren', '#fx-mv', '#fx-del', '#fx-edit'].every((s) => !document.querySelector(s).classList.contains('hidden'))`));
        await js(`document.querySelector('#fx-edit').click()`);
        const etxt = await until(`!document.querySelector('#fm-edit').classList.contains('hidden') ? document.querySelector('#fm-text').value : null`, 8000);
        okc('manage: EDIT opens the text in the editor', etxt === '1. intro\n2. drop\n', etxt);
        await js(`(() => { const t = document.querySelector('#fm-text'); t.value = '1. intro\\n2. drop\\n3. encore\\n'; t.dispatchEvent(new Event('input')); })()`);
        await js(`document.querySelector('#fm-e-save').click()`);
        await until(`/SAVED/.test(document.querySelector('#fm-e-st').textContent)`, 10000);
        okc('manage: SAVE ON LAPTOP writes it (Windows line endings kept)', fs.readFileSync(mg('setlist.txt'), 'utf8') === '1. intro\r\n2. drop\r\n3. encore\r\n', fs.readFileSync(mg('setlist.txt'), 'utf8'));
        await wait(300); await shot('m4-editor');
        await js(`document.querySelector('#fm-e-x').click()`); await wait(300);
        // RENAME from the card (the ending kept)
        await tapRow('Manage/flyer.txt');
        await until(`!document.querySelector('#fx-sheet').classList.contains('hidden')`, 8000);
        await js(`document.querySelector('#fx-ren').click()`);
        await until(`document.querySelector('#fm-name')`, 5000);
        await js(`document.querySelector('#fm-name').value = 'poster'; document.querySelector('[data-go="rename"]').click()`);
        okc('manage: RENAME (ending kept: poster.txt)', !!(await untilMain(() => fs.existsSync(mg('poster.txt')) && !fs.existsSync(mg('flyer.txt')), 8000)));
        // ＋ ADD → NEW FOLDER
        await until(rowSel('Manage/poster.txt'), 8000);
        await js(`document.querySelector('#fx-crumb [data-fm="add"]').click()`); await wait(200);
        okc('manage: ＋ ADD offers UPLOAD FILES and NEW FOLDER', await js(`!!document.querySelector('[data-go="upload"]') && !!document.querySelector('[data-go="newfolder"]')`));
        await js(`document.querySelector('[data-go="newfolder"]').click()`); await wait(200);
        await js(`document.querySelector('#fm-name').value = 'Gigs'; document.querySelector('[data-go="folder"]').click()`);
        okc('manage: NEW FOLDER made on the laptop', !!(await untilMain(() => fs.existsSync(mg('Gigs')), 8000)));
        // DELETE from the card, then RECENTLY DELETED on the FILES home puts it back
        await until(rowSel('Manage/b-side.txt'), 8000);
        await tapRow('Manage/b-side.txt');
        await until(`!document.querySelector('#fx-sheet').classList.contains('hidden')`, 8000);
        await js(`document.querySelector('#fx-del').click()`);
        await untilMain(() => !fs.existsSync(mg('b-side.txt')), 8000);
        await js(`document.querySelector('#fx-crumb [data-cr="home"]').click()`);
        const trTxt = await until(`/RECENTLY DELETED/.test(document.querySelector('#fx-trash')?.innerText || '') ? document.querySelector('#fx-trash').innerText : null`, 10000);
        okc('manage: RECENTLY DELETED on the FILES home lists it, with days left', /b-side\.txt/.test(trTxt || '') && /30 days left/.test(trTxt || ''), trTxt);
        await js(`document.querySelector('#fx-trash').scrollIntoView()`); await wait(400); await shot('m5-recently-deleted');
        await js(`[...document.querySelectorAll('#fx-trash .fm-tr')].find((r) => /b-side/.test(r.innerText)).querySelector('[data-restore]').click()`);
        okc('manage: ↺ PUT BACK restores it on the laptop', !!(await untilMain(() => fs.existsSync(mg('b-side.txt')), 8000)));
        okc('manage: nothing went to the real Recycle Bin', phoneTestSide.binned.length === 0);
        okc('manage: the phone-trash is hidden from FILES', !(await remote.api.filesList('documents', '')).items.some((x) => /hs-phone-trash/.test(x.name)));
        // ZIP two files from SELECT, then UNZIP from the zip's card (both JOBS entries)
        await openManage();
        await js(`document.querySelector('#fx-crumb [data-fm="select"]').click()`); await wait(200);
        await tapRow('Manage/poster.txt'); await tapRow('Manage/b-side.txt');
        okc('zip: ▦ ZIP in the action bar, ready with 2 picked', await js(`!document.querySelector('#fm-zip').disabled`));
        await wait(300); await shot('m7-zip-bar');
        await js(`document.querySelector('#fm-zip').click()`);
        const zipOk = await untilMain(() => fs.existsSync(mg('Manage (2 items).zip')), 15000);
        okc('zip: the laptop made "Manage (2 items).zip" next to them', !!zipOk, fs.readdirSync(MG));
        okc('zip: the phone says ZIPPING · SEE JOBS', /ZIPPING ON THE LAPTOP|DONE · ZIP/.test(await toastNow()), await toastNow());
        await wait(1500);
        await tapRow('Manage/Manage (2 items).zip');
        await until(`!document.querySelector('#fx-sheet').classList.contains('hidden')`, 8000);
        okc('unzip: a .zip\'s card has ⇲ UNZIP', await js(`!document.querySelector('#fx-unzip').classList.contains('hidden')`));
        await js(`document.querySelector('#fx-unzip').click()`);
        okc('unzip: the laptop unpacked it into a new folder next to it', !!(await untilMain(() => fs.existsSync(mg('Manage (2 items)', 'poster.txt')) && fs.existsSync(mg('Manage (2 items)', 'b-side.txt')), 15000)));
        okc('zip / unzip: the laptop showed a notice for each', phoneTestSide.notices.some((m) => /PHONE MADE A ZIP/.test(m)) && phoneTestSide.notices.some((m) => /PHONE UNZIPPED/.test(m)));
        // left open on purpose: the editor, for the laptop-off check below
        await openManage();
        await tapRow('Manage/setlist.txt');
        await until(`!document.querySelector('#fx-sheet').classList.contains('hidden')`, 8000);
        await js(`document.querySelector('#fx-edit').click()`);
        await until(`!document.querySelector('#fm-edit').classList.contains('hidden')`, 8000);
        // (FILES back on its main screen under the editor, so the laptop-off search below is a real search, not a folder filter)
        await js(`document.querySelector('#fx-crumb [data-cr="home"]')?.click()`);
        await until(`document.querySelector('.fx-tile[data-root="documents"]')`, 8000);
      } else okc('manage: (skipped: no Documents / Manage test folder)', false);

      // ---------- LAPTOP OFF ----------
      remote.handle = async (req) => { req.socket.destroy(); };
      remote.stop();
      await until(`!window.PhoneUI.up()`, 30000);
      await js(`window.PhoneUI.show('files')`); await wait(300);
      const t0 = Date.now();
      await type('#fx-q', 'tangerine');
      const offTxt = await until(`/LAPTOP NOT CONNECTED/.test(document.querySelector('#fx-body').innerText) ? document.querySelector('#fx-body').innerText : null`, 25000);
      okc('laptop off: search shows LAPTOP NOT CONNECTED (no hang)', !!offTxt, { offTxt, ms: Date.now() - t0 });
      out.searchOffMs = Date.now() - t0;
      await shot('8-off-search');
      if (fs.existsSync(MG)) {
        // the editor left open: a save with the laptop gone is kept on the phone, never hangs
        await js(`(() => { const t = document.querySelector('#fm-text'); t.value = 'offline words'; t.dispatchEvent(new Event('input')); })()`);
        const t1 = Date.now();
        await js(`document.querySelector('#fm-e-save').click()`);
        const offEd = await until(`/LAPTOP NOT CONNECTED/.test(document.querySelector('#toast').textContent) ? document.querySelector('#toast').textContent : null`, 35000);
        okc('laptop off: an edit save says LAPTOP NOT CONNECTED, keeps the text on the phone', !!offEd && (await js(`(JSON.parse(localStorage.getItem('hs-m-fm-draft') || '[]')[0] || {}).text === 'offline words'`)) && !/offline/.test(fs.readFileSync(mg('setlist.txt'), 'utf8')), { offEd, ms: Date.now() - t1 });
        await shot('m6-off-edit');
        await js(`document.querySelector('#fm-e-x').click()`);
      }
      await js(`window.PhoneUI.show('jobs')`); await wait(500);
      okc('laptop off: ONE-TAP says LAPTOP NOT CONNECTED, buttons greyed', await js(`/LAPTOP NOT CONNECTED/.test(document.querySelector('#pw-btn-st').textContent) && [...document.querySelectorAll('[data-btn]')].every((b) => b.disabled)`));
      await shot('9-off-buttons');
      await js(`window.PhoneUI.show('music')`); await wait(500);
      // (the 6-second test tones may have moved on to the next track: open the same one by id)
      await js(`window.PhonePrep.open(${JSON.stringify(tid)})`); await wait(300);
      await js(`document.querySelector('#pp-stars [data-star="2"]').click()`); await wait(400);
      okc('laptop off: a prep change is kept on the phone to send later', await js(`window.PhoneBox.pendingPrep()[${JSON.stringify(tid)}]?.stars === 2 && /LAPTOP NOT CONNECTED/.test(document.querySelector('#pp-st').textContent)`), await js(`JSON.stringify({ p: window.PhoneBox.pendingPrep(), id: ${JSON.stringify(tid)}, st: window.PhoneBox.state() })`));
      okc('laptop off: the laptop still has the old stars', cratePrep.get(tid).stars === 4);
      await shot('10-off-prep');
    } catch (e) { out.error = e.stack; }
    try { p?.destroy(); } catch {}
    fs.writeFileSync(path.join(dir, 'r2.json'), JSON.stringify(out, null, 1));
    app.exit(0);
  }, 6000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_SETUPTEST) { // dev check: the MOBILE MODE card's Safari and Brave routes
  setTimeout(async () => {
    const dir = process.env.HS_SETUPTEST, out = {};
    const { session, clipboard } = require('electron');
    const before = clipboard.readText(); // the copy buttons write to the real clipboard: put it back after
    try {
      const ses = session.fromPartition('setuptest');
      ses.setCertificateVerifyProc((req, cb) => cb(req.certificate.issuerName === 'HYPERSPACE Local CA' ? 0 : -2));
      const p = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { session: ses, backgroundThrottling: false } });
      p.hsGrab = true;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = (s) => p.webContents.executeJavaScript(s, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `setup-${n}.png`), (await p.webContents.capturePage()).toPNG());
      const card = () => js(`(() => { const s = document.querySelector('#setup'); return { shown: !s.classList.contains('hidden') && !s.classList.contains('off-tab'), text: s.innerText.slice(0, 160) }; })()`);
      const step = () => js(`(() => { const w = document.querySelector('#wiz'); return w.classList.contains('hidden') ? null : (w.querySelector('.wiz-n')?.textContent + ' · ' + w.querySelector('h2')?.textContent); })()`);
      const click = (sel) => js(`document.querySelector('${sel}').click()`);
      const copied = async (id) => { clipboard.writeText(''); await click(`[data-copy="${id}"]`); await wait(500); return clipboard.readText(); };
      const k = config.remote.key, http = `http://127.0.0.1:${config.remote.port}`, https = `https://127.0.0.1:${config.remote.port + 1}`;
      out.steps = [];
      // the QR code's plain address: the card, the browser question, then Brave steps 1-5
      await p.loadURL(`${http}/renderer/phone.html#k=${k}`); await wait(4000); await shot('0-card');
      out.card = await card();
      await click('#setup-go'); await wait(600); await shot('0-choose');
      await click('[data-v="brave"]'); await wait(600);
      for (let n = 1; n <= 5; n++) {
        out.steps.push(await step()); await shot(`b${n}`);
        if (n === 2) out.certCopy = await js(`document.querySelector('#cp-cert').value`);
        if (n === 5) { await wait(6000); await shot('b5-checked'); out.reach = await js(`document.querySelector('#reach').innerText`); out.secureLink = await js(`document.querySelector('#reach a.go')?.getAttribute('href')`); }
        else { await click('[data-w="next"]'); await wait(400); }
      }
      // the secure link carries on at step 6, by itself
      await p.loadURL(out.secureLink.replace(/^https:\/\/[^/]+/, https)); await wait(4000);
      for (let n = 6; n <= 10; n++) {
        out.steps.push(await step()); await shot(`b${n}`);
        if (n === 6) out.appCopy = await copied('cp-app');
        if (n === 7) out.iconOk = await js(`document.querySelector('.wiz-icon').naturalWidth`);
        if (n < 10) { await click('[data-w="next"]'); await wait(400); }
      }
      // a phone that doesn't trust the certificate: step 5 says so instead of a dead button
      const q = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { partition: 'setuptest-untrusted', backgroundThrottling: false } });
      q.hsGrab = true;
      await q.loadURL(`${http}/renderer/phone.html#k=${k}`); await wait(3000);
      await q.webContents.executeJavaScript(`localStorage.setItem('setup-browser', '"brave"'); localStorage.setItem('setup-step', '4'); document.querySelector('#setup-go').click()`, true); await wait(8000);
      out.reachUntrusted = await q.webContents.executeJavaScript(`document.querySelector('#reach').innerText`);
      fs.writeFileSync(path.join(dir, 'setup-b5-untrusted.png'), (await q.webContents.capturePage()).toPNG());
      q.destroy();
      await click('[data-w="back"]'); await wait(300); out.back = await step();
      await click('[data-w="close"]'); await wait(800); await shot('card-later'); out.cardLater = await card();
      // the Brave home-screen tile opens the copied link: no card, PHONE mode
      await p.loadURL(out.appCopy); await wait(4000); await shot('brave-app');
      out.braveApp = { card: await card(), mode: await js(`document.querySelector('#mode .on')?.dataset.m`), phone: await js(`document.querySelector('#vitals')?.innerText.includes('running in Brave from the home screen')`) };
      p.destroy();
    } catch (e) { out.error = e.stack; }
    clipboard.writeText(before);
    fs.writeFileSync(path.join(dir, 'setup.json'), JSON.stringify(out, null, 1));
  }, 6000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_NOTESTEST) { // dev check: NOTES vault (sample notes only) + the TO-DO page
  setTimeout(async () => {
    const dir = process.env.HS_NOTESTEST, out = {};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      await wait(2000);
      const js = (s) => w.webContents.executeJavaScript(s, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `notes-${n}.png`), (await w.webContents.capturePage()).toPNG());
      const mirror = path.join(dir, 'mirror', 'HYPERSPACE Notes');
      await js(`document.querySelector('.nav[data-view="notes"]').click()`); await wait(1200); await shot('1-setup');
      const t0 = Date.now();
      const { recovery } = await api.notesCreate('purple monkey dishwasher 42', [mirror]);
      out.createMs = Date.now() - t0; out.recoveryShape = recovery.replace(/[A-Z0-9]/g, 'X');
      const secret = 'SECRET-JOURNAL-LINE-7731';
      const png = fs.readFileSync(path.join(ROOT, 'assets', 'icon.png'));
      const bid = await notes.putBlob(png, 'image/png');
      await api.notesSave({ title: 'Saturday, October 25, 2026', notebook: 'Journal', section: '2026', journal: true, body: `Played a set tonight.\n\n${secret}\n\n- [x] pack the controller\n- [ ] send the mix\n\n![picture](hs-blob:${bid})`, blobs: [bid] });
      await api.notesSave({ title: 'Set ideas', notebook: 'DJ Notes', section: 'Halloween', body: '## Openers\n\n**Dubstep** into *riddim*.\n\n| BPM | Key |\n| --- | --- |\n| 140 | 8A |\n\n> keep it dark' });
      await api.notesSave({ title: 'Shopping', notebook: 'Notes', body: '- headphones pads\n- SD cards' });
      const pdfId = await api.notesAttach('Setlist.pdf', Buffer.from('%PDF-1.4 test'), false);
      await api.notesSave({ title: 'Rider', notebook: 'DJ Notes', section: 'Halloween', body: `Contract below.\n\n[Setlist.pdf](hs-blob:${pdfId})\n`, blobs: [pdfId] });
      out.attachMime = (await notes.getBlob(pdfId)).mime;
      // nothing readable on disk
      const files = []; const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else files.push(p); } };
      walk(notes.dir);
      out.files = files.length;
      out.secretVisibleOnDisk = files.some((f) => fs.readFileSync(f).includes(Buffer.from(secret))) || files.some((f) => fs.readFileSync(f).includes(Buffer.from('Set ideas')));
      out.pngVisibleOnDisk = files.some((f) => fs.readFileSync(f).includes(png.subarray(0, 64)));
      // copies
      await notes.syncAll();
      const mfiles = []; const walk2 = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk2(p); else mfiles.push(p); } };
      walk2(mirror); out.mirrorFiles = mfiles.length;
      // lock / wrong password / right password / recovery key
      api.notesLock(); out.listWhileLocked = await Promise.resolve().then(() => api.notesList().length);
      try { await api.notesUnlock('wrong password here'); out.wrongPw = 'UNLOCKED?!'; } catch (e) { out.wrongPw = e.message; }
      await api.notesUnlock('purple monkey dishwasher 42'); out.afterUnlock = api.notesList().length;
      api.notesLock(); await api.notesUnlock(recovery.toLowerCase(), true); out.afterRecovery = api.notesList().length;
      out.search = api.notesSearch('riddim').length;
      // restore onto an empty laptop folder, from the SSD copy alone
      const fresh = new NotesVault({ dir: path.join(dir, 'fresh'), mirrors: [mirror], autoLockMin: 0 });
      await fresh.syncAll(); await fresh.unlock('purple monkey dishwasher 42');
      out.restoredFromCopy = fresh.list().length; out.restoredBody = fresh.list().some((n) => fresh.get(n.id).body.includes(secret));
      fresh.stop();
      // the page
      await js(`document.querySelector('.nav[data-view="todo"]').click(); document.querySelector('.nav[data-view="notes"]').click()`); await wait(1500);
      await js(`[...document.querySelectorAll('.nt-b')].find((b) => /JOURNAL/.test(b.textContent))?.click()`); await wait(500);
      await js(`document.querySelector('.nt-p')?.click()`); await wait(1500);
      out.imgShown = await js(`!!document.querySelector('.nt-read img[data-blob]')?.src?.startsWith('data:image/png')`);
      await shot('2-journal');
      await js(`[...document.querySelectorAll('.nt-b')].find((b) => /DJ Notes/.test(b.textContent))?.click()`); await wait(400);
      await js(`document.querySelector('.nt-p')?.click()`); await wait(800); await shot('3-read'); out.fileCard = await js(`!!document.querySelector('.nt-file [data-fact="open"]')`);
      await js(`document.querySelector('.nt-b.book[data-book="DJ Notes"]')?.click()`); await wait(300); await js(`document.querySelector('.nt-b.sec[data-sec="Halloween"]')?.click()`); await wait(400); await shot('3b-tree');
      out.treeSections = await js(`[...document.querySelectorAll('.nt-b.sec')].map((x) => x.textContent)`);
      await js(`document.querySelector('[data-mode="edit"]')?.click()`); await wait(500); await shot('4-edit');
      api.notesLock(); await wait(800);
      out.journalLockedList = api.notesList().map((n) => n.title); out.journalRow = await js(`[...document.querySelectorAll('.nt-b')].find((b) => /JOURNAL/.test(b.textContent))?.textContent`);
      await js(`[...document.querySelectorAll('.nt-b')].find((b) => /JOURNAL/.test(b.textContent))?.click()`); await wait(600);
      out.journalPrompt = await js(`!!document.querySelector('#nt-junl .nt-pw')`); await shot('5-journal-locked');
      // a second start of the app: the notes open from this laptop's own key file, no password
      const again = new NotesVault({ dir: notes.dir, mirrors: [], autoLockMin: 0, localKeyFile: path.join(notesKeyDir, 'notes-key.bin'), protect: (b) => safeStorage.encryptString(b.toString('base64')), unprotect: (buf) => Buffer.from(safeStorage.decryptString(buf), 'base64') });
      out.reopenedWithoutPassword = await again.openNotes(); out.reopenedList = again.list().map((n) => n.title); again.stop();
      await js(`document.querySelector('#nt-junl .nt-pw').value = 'purple monkey dishwasher 42'; document.querySelector('#nt-junl .nt-open').click()`); await wait(2500);
      out.afterPromptUnlock = api.notesList().length; await shot('5b-journal-unlocked');
      // TO-DO page: tick a few quests
      await js(`document.querySelector('.nav[data-view="todo"]').click()`); await wait(1000); await shot('6-todo');
      for (const q of ['browser', 'search', 'vpn']) { await js(`document.querySelector('[data-q="${q}"]').click()`); await wait(400); }
      await wait(3600);
      out.todoPct = await js(`document.querySelector('.td-pct b')?.textContent`);
      out.todoRank = await js(`document.querySelector('.td-rank')?.textContent`);
      out.badges = await js(`[...document.querySelectorAll('.td-badge.got span')].map((x) => x.textContent)`);
      await js(`document.querySelector('[data-toggle="passwords"]').click()`); await wait(400); await shot('7-todo-ticked');
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify(out, null, 1));
  }, 12000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_LISTSTEST) require('../scripts/test-lists-backup-ui')({ app, BrowserWindow, api: () => api, remoteApi: () => remote.api }); // dev check: BACKUP HEALTH > RESTORE, off-screen
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_CALTEST) require('../scripts/test-notes-cal')({ app, BrowserWindow, api: () => api }); // dev check: NOTES > CALENDAR with real clicks and drags, off-screen
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_WATCHLIVE && process.env.HS_USERDATA) require('../scripts/test-watch-live')({ app, BrowserWindow, api: () => api }); // dev check: a tick on the watch in the open TO-DO page, and back (throwaway profile only)
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_BOARDTEST) require('../scripts/test-opsboard')({ app, BrowserWindow }); // dev check: the OPERATIONS widget board
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_DEEPAREAS) require('../scripts/test-deepscan')({ app, BrowserWindow, screen, getWin: () => win, getDeepWin: () => deepWin, getConfig: () => config }); // dev check: DEEP SCAN areas, own window, side dock module (hidden)
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_DEEPTEST) { // dev check: OPERATIONS > DEEP SCAN live, a pretend hot gaming moment, and its second-screen window (all off-screen)
  setTimeout(async () => {
    const dir = process.env.HS_DEEPTEST, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (wc, n) => fs.writeFileSync(path.join(dir, `deep-${n}.png`), (await wc.capturePage()).toPNG());
      await js(`document.querySelector('.nav[data-view="nexus"]').click()`); await wait(1500);
      await js(`document.getElementById("deep").scrollIntoView()`); await wait(14000);
      out.live = await js(`({ say: document.getElementById('dp-say').innerText, causes: document.getElementById('dp-causes').innerText.slice(0, 600), ram: document.getElementById('dp-ram-legend').innerText, sticks: document.getElementById('dp-sticks').innerText, gpu: document.getElementById('dp-gpu-apps').innerText.slice(0, 500), cpu: document.getElementById('dp-cpu-facts').innerText.slice(0, 400), state: hsDeepScan.state(), last: document.getElementById("view-nexus").lastElementChild.id })`);
      await shot(w.webContents, '1-live');
      // what DEEP SCAN itself costs: HYPERSPACE's own graphics use (selfGpu) and CPU, with the section out of view and at each animation level
      const cost = async (label) => {
        const g = [], c = [];
        for (let k = 0; k < 4; k++) { await wait(2500); await getProcesses({ gpu: true }); g.push(selfGpu || 0); c.push(app.getAppMetrics().reduce((a, m) => a + m.cpu.percentCPUUsage, 0)); }
        const list = (await getProcesses({ gpu: true })).list.filter((p) => /powershell/i.test(p.name));
        out.cost = out.cost || {};
        out.cost[label] = { selfGpu: Math.round(g.reduce((a, b) => a + b, 0) / g.length * 10) / 10, appCpu: Math.round(c.reduce((a, b) => a + b, 0) / c.length * 10) / 10, powershell: list.map((p) => ({ mb: Math.round(p.mem / 1048576), cpu: p.cpu })) };
      };
      await js(`document.getElementById('view-nexus').scrollTop = 0`); await cost('out-of-view');
      for (const lv of ['full', 'low', 'off']) { await js(`document.getElementById('deep').scrollIntoView(); document.querySelector('#dp-anim [data-v="${lv}"]').click()`); await cost(lv); }
      await js(`document.querySelector('#dp-anim [data-v="full"]').click()`);
      // pretend: a game on the graphics card, OBS recording, RAM nearly full, everything hot
      out.fed = await js(`(async () => {
        const d = await hs.call('deepScan');
        const card = (d.gpu.adapters.find((a) => a.ded > 64 * 1024 * 1024) || d.gpu.adapters[0]).luid;
        const igp = (d.gpu.adapters.find((a) => a.luid !== card && a.shared > 32 * 1024 * 1024) || {}).luid || 'none';
        d.gpu.apps = d.gpu.apps.filter((a) => !/reliccardinal/i.test(a.name || ''));
        d.first = false;
        d.gpu.apps.unshift({ pid: 9001, name: 'reliccardinal', luid: igp, eng: { '3d': 9 }, ded: 0, shared: 6e7 }, { pid: 9004, name: 'brave', luid: card, eng: { '3d': 3 }, ded: 2e8, shared: 1e7 }, { pid: 9001, name: 'reliccardinal', luid: card, eng: { '3d': 94, copy: 12 }, ded: 3.1e9, shared: 4e8 }, { pid: 9002, name: 'obs64', luid: card, eng: { videoencode: 38, '3d': 6 }, ded: 2e8, shared: 1e8 });
        d.gpu.adapters.forEach((a) => { if (a.luid === card) Object.assign(a.eng, { '3d': 97, copy: 14, videoencode: 38 }); a.ded = a.luid === card ? 3.6e9 : a.ded; });
        d.procs.unshift({ pid: 9001, name: 'reliccardinal', priv: 6.2e9, ws: 6.6e9, commit: 7.4e9, cpu: 38, io: 2e6, faults: 900, th: 88, h: 2100 });
        d.mem.hardFaults = 820; d.mem.avail = 1.4e9; d.mem.standbyNormal = 0.9e9; d.mem.free = 0.12e9;
        const tele = { cpu: { temp: 93, power: 58, util: 71, fanRpm: 6100, clock: 4100 }, gpuTemp: 86, gpuFanRpm: 6400, gpu: { power: 78, powerLimit: 80, util: 97, clock: 1785, memClock: 6001, pstate: 0, throttle: ['power cap'] } };
        const perf = await hs.call('perf'); perf.cpu = 71; perf.cores = perf.cores.map((c, i) => 40 + ((i * 37) % 60));
        const procs = [{ pid: 9001, name: 'RelicCardinal.exe', cpu: 38, mem: 6.2e9, gpu: 94 }, { pid: 9002, name: 'obs64.exe', cpu: 9, mem: 4e8, gpu: 6 }, { pid: 9003, name: 'MsMpEng.exe', cpu: 8, mem: 3e8 }, ...(HS.data.procs || [])];
        const hist = [{ t: Date.now() - 60000, ct: 80, gt: 74, cw: 40, gw: 60, cf: 3000, gf: 3200 }];
        hsDeepScan.feed({ tele, deep: d, perf, procs, hist });
        await new Promise((r) => setTimeout(r, 2500));
        return { say: document.getElementById('dp-say').innerText, causes: document.getElementById('dp-causes').innerText, state: hsDeepScan.state(), log: document.getElementById('dp-log').innerText.slice(0, 500) };
      })()`);
      await shot(w.webContents, '2-hot');
      out.gpuRow = await js(`[...document.querySelectorAll('#dp-gpu-apps .dt-row')].slice(1, 3).map((r) => r.innerText.replace(/\\s+/g, ' '))`);
      out.seesaw = await js(`(async () => {
        const tops = [];
        for (let i = 0; i < 8; i++) {
          const t = { cpu: { temp: 88, power: i % 2 ? 50 : 44, util: 60, fanRpm: 5200 }, gpuTemp: 80, gpuFanRpm: 5300, gpu: { power: i % 2 ? 40 : 56, powerLimit: 80, util: 90 } };
          hsDeepScan.feed({ tele: t });
          await new Promise((r) => setTimeout(r, 300));
          tops.push(hsDeepScan.causes()[0]?.t);
        }
        return { tops, flips: tops.filter((x, i) => i && x !== tops[i - 1]).length };
      })()`);
      await js(`document.getElementById('dp-ram-apps').scrollIntoView()`); await wait(1200); await shot(w.webContents, '3-hot-lower');
      // the second-screen window
      await js(`document.getElementById('dp-pop').click()`); await wait(9000);
      const pw = BrowserWindow.getAllWindows().find((x) => /deep=1/.test(x.webContents.getURL()));
      out.popped = !!pw;
      if (pw) {
        pw.setSize(1600, 900); await wait(3000);
        pw.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push('pop: ' + String(e.message).slice(0, 300)); });
        out.pop = await pw.webContents.executeJavaScript(`({ solo: document.body.classList.contains('deep-solo'), scrollH: document.getElementById('view-nexus').scrollHeight, clientH: document.getElementById('view-nexus').clientHeight, say: document.getElementById('dp-say').innerText.slice(0, 200) })`, true);
        await shot(pw.webContents, '4-second-screen');
        await js(`document.getElementById('view-nexus').scrollTop = 0`); await wait(1000);
        await cost('second-screen-alone (LOW default)');
      }
      out.selfCpu = app.getAppMetrics().map((m) => ({ type: m.type, cpu: Math.round(m.cpu.percentCPUUsage * 10) / 10 }));
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'deep.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 9000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_NOTESLOOK) { // dev check: NOTES screen with sample pages, off-screen: console errors, what the sidebar and list show, a screenshot
  setTimeout(async () => {
    const dir = process.env.HS_NOTESLOOK, out = { errors: [] };
    fs.writeFileSync(path.join(dir, 'trace.txt'), 'started ' + BrowserWindow.getAllWindows().map((x) => x.webContents.getURL()).join(' | '));
    const tr = (m) => fs.appendFileSync(path.join(dir, 'trace.txt'), ' / ' + m);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    app.on('before-quit', () => tr('before-quit')); process.on('exit', (c) => tr('exit ' + c));
    app.on('render-process-gone', (e, wc, d) => tr('gone ' + JSON.stringify(d)));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      w.webContents.on('preload-error', (e, f, er) => out.errors.push(String(er)));
      tr('window found'); await wait(2000);
      const js = (x) => w.webContents.executeJavaScript(x, true);
      await js(`document.body.click()`); tr('clicked'); await wait(1500);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `look-${n}.png`), (await w.webContents.capturePage()).toPNG());
      tr('create'); await api.notesCreate('purple monkey dishwasher 42', []);
      await api.notesSave({ title: 'Shopping', notebook: 'Notes', body: '- pads, - cards' });
      await api.notesSave({ title: 'Set ideas', notebook: 'DJ Notes', section: 'Halloween', body: '## Openers **bold** {c:#ff0|yellow} ++under++' });
      await api.notesSave({ title: 'Old imported', notebook: 'Journal', section: '2024', body: 'x', journal: true, source: 'onenote-export' });
      await api.notesSave({ title: 'Mon', notebook: 'Me', section: 'Journal', body: 'secret day' });
      tr('saved'); broadcast('notes-state', notesState());
      await js(`document.querySelector('.nav[data-view="notes"]').click()`); tr('navd'); await wait(2500);
      fs.writeFileSync(path.join(dir, 'look.json'), JSON.stringify(out));
      out.books = await js(`document.querySelector('#nt-books')?.innerText`);
      out.list = await js(`[...document.querySelectorAll('#nt-list .nt-p b')].map((x) => x.textContent)`);
      out.view = await js(`document.querySelector('#view-notes')?.innerText.slice(0, 300)`);
      await shot('1-open');
      tr('opened'); await js(`document.querySelector('#nt-list .nt-p')?.click()`); await wait(800); await shot('2-page');
      out.edit = await js(`document.querySelector('#nt-edit')?.innerText.slice(0, 400)`);
      notes.lock('locked'); await wait(1500);
      out.lockedBooks = await js(`document.querySelector('#nt-books')?.innerText`);
      await shot('3-locked');
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'look.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_NOTESBUDGET && process.env.HS_NOTES_DIR && process.env.HS_USERDATA) { // only ever with a throwaway vault + profile // dev check: a ```budget block in VIEW, then add / edit / tick through the page, off-screen; writes budget.json + screenshots
  setTimeout(async () => {
    const dir = process.env.HS_NOTESBUDGET, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      await wait(2000);
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `budget-${n}.png`), (await w.webContents.capturePage()).toPNG());
      await js(`document.body.click()`); await wait(1500);
      await api.notesCreate('purple monkey dishwasher 42', []);
      if (process.env.HS_INBOX_TEST) { // the NOTES inbox: a dropped file becomes a page in its notebook and the file is gone
        fs.mkdirSync(notesInboxDir, { recursive: true });
        fs.writeFileSync(path.join(notesInboxDir, 'drop.md'), 'Notebook: Plans\n# Inbox test page\nhello from the inbox');
        notes.emit('change', { open: true }); await wait(3000); // the same signal a real start sends when the notes open
        out.inbox = { left: fs.readdirSync(notesInboxDir), found: notes.list().filter((n) => n.title === 'Inbox test page').map((n) => n.notebook), all: notes.list().map((n) => n.title) };
      }
      const own = path.join(dir, 'body.txt'); // optional: a page text of your own to look at instead of the sample
      const body = fs.existsSync(own) ? fs.readFileSync(own, 'utf8') : ['# Sample budget', '', '```budget', 'total 5000', '- Workshop | 1200', '  - [x] Soldering station | 90', '  - [ ] Multimeter | 45 | the good one', '  - Lamp project | 300', '    - [ ] LED strip | 60', '- Desk | 800', '  - [ ] Chair | 950', '- Fun', '  - [x] Stickers | 100', '```', '', 'Notes after the block stay plain text.'].join('\n');
      await api.notesSave({ title: 'Budget test', notebook: 'Notes', body });
      broadcast('notes-state', notesState());
      await js(`document.querySelector('.nav[data-view="notes"]').click()`); await wait(2000);
      await js(`[...document.querySelectorAll('#nt-list .nt-p')].find((x) => /Budget test/.test(x.textContent))?.click()`); await wait(800);
      out.openedInView = await js(`!!document.querySelector('.nt-work.viewing')`); // a budget page should open as the budget by itself
      if (!out.openedInView) { await js(`document.querySelector('#nt-prev').click()`); await wait(800); }
      out.stats = await js(`document.querySelector('.nt-budget .bg-stats')?.innerText`);
      out.groups = await js(`document.querySelectorAll('.nt-budget .bg-group').length`);
      await shot('1-view');
      const set = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await js(`document.querySelector('.nt-budget [data-bop="sub"][data-bpath="1"]').click()`); await wait(300);
      out.focusAfterAdd = await js(`document.activeElement?.dataset?.bpath + '/' + document.activeElement?.dataset?.bf`);
      await set('.nt-budget [data-bpath="1.1"][data-bf="name"]', 'Monitor arm');
      await set('.nt-budget [data-bpath="1.1"][data-bf="amount"]', '$120');
      await js(`(() => { const c = document.querySelector('.nt-budget [data-bpath="0.1"][data-bf="bought"]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await set('.nt-budget [data-bf="total"]', '6,000');
      await js(`document.querySelector('.nt-budget [data-bop="cat"]').click()`); await wait(300);
      const del = `document.querySelector('.nt-budget [data-bop="del"][data-bpath="2"]')`;
      await js(`${del}.click()`); out.sure = await js(`${del}.textContent`); await js(`${del}.click()`); await wait(300);
      out.text = await js(`document.querySelector('#nt-body').value`);
      out.stats2 = await js(`document.querySelector('.nt-budget .bg-stats')?.innerText`);
      await shot('2-edited');
      await js(`document.querySelector('#nt-prev').click()`); await wait(500); // back to EDIT, then the $ BUDGET button adds a second block and flips to VIEW
      await js(`(() => { const t = document.querySelector('#nt-body'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); document.querySelector('[data-f="budget"]').click(); })()`); await wait(800);
      out.blocksAfterButton = await js(`document.querySelectorAll('.nt-work.viewing .nt-budget').length`);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'budget.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 3000);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_NOTESTYPE) { // dev check: typing into NOTES keeps every letter (the "everything deletes" bug), with real key input
  setTimeout(async () => {
    const dir = process.env.HS_NOTESTYPE, out = {};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    var w;
    try {
      for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      await wait(2000);
      const js = (s) => w.webContents.executeJavaScript(s, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `type-${n}.png`), (await w.webContents.capturePage()).toPNG());
      w.show(); w.focus(); w.webContents.focus();
      await api.notesCreate('purple monkey dishwasher 42', []);
      broadcast('notes-state', notesState());
      await js(`document.querySelector('.nav[data-view="notes"]').click()`); await wait(1500);
      // everything below is done the way a person does it: click, then real keystrokes into the focused box
      const click = async (sel) => { await js(`document.querySelector(${JSON.stringify(sel)}).click()`); await wait(400); };
      const clickPage = async (title) => { out.step = `open ${title}`; await js(`[...document.querySelectorAll('.nt-p')].find((x) => x.querySelector('b').textContent === ${JSON.stringify(title)}).click()`); await wait(500); await js(`document.querySelector('[data-mode="edit"]')?.click()`); await wait(300); };
      const focusEnd = (sel) => js(`(() => { const t = document.querySelector(${JSON.stringify(sel)}); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()`);
      const typeIn = async (sel, text) => { await focusEnd(sel); w.webContents.insertText(text); await wait(200); };
      const shown = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.value ?? null`);
      const find = (title) => [...notes.notes.values()].find((n) => n.title === title);
      const stored = async (title) => { await notes.load(); return find(title); };
      out.step = 'new Alpha'; await click('#nt-addpage');
      await typeIn('#nt-title', 'Alpha'); await typeIn('#nt-body', 'first line');
      await wait(1900); // the autosave fires here
      await typeIn('#nt-body', ' second line');
      out.typed = await shown('#nt-body');
      out.step = 'new Bravo'; await click('#nt-addpage');
      await typeIn('#nt-title', 'Bravo'); await typeIn('#nt-body', 'bravo body'); await wait(300);
      await clickPage('Alpha'); out.alphaBack = await shown('#nt-body');
      out.alphaStored = (await stored('Alpha'))?.body;
      // a third edit, then leave the NOTES tab and come back
      await typeIn('#nt-body', ' third');
      await click('.nav[data-view="todo"]'); await wait(600);
      await click('.nav[data-view="notes"]'); await wait(1000);
      out.afterTabSwitch = await shown('#nt-body');
      out.afterTabSwitchStored = (await stored('Alpha'))?.body;
      // retitle it, hop to the other page and back
      await typeIn('#nt-title', ' RENAMED'); await wait(200);
      await clickPage('Bravo'); out.bravoShown = await shown('#nt-body');
      out.step = 'back to renamed'; await clickPage('Alpha RENAMED');
      out.bravoStored = (await stored('Bravo'))?.body;
      out.renamedStored = (await stored('Alpha RENAMED'))?.body;
      out.count = notes.notes.size;
      // ---- notebooks, sections, lists, to-dos, filter + sort, accent colour: all with real clicks and keys ----
      const key = async (k) => { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: k }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(250); };
      const q = (expr) => js(expr);
      out.step = 'new notebook'; await click('#nt-addbook');
      out.nameBoxShown = await q(`!!document.querySelector('#nt-name')`);
      await js(`document.querySelector('#nt-name').focus()`); w.webContents.insertText('Gigs'); await wait(200); await key('Return'); await wait(900);
      out.bookRow = await q(`!!document.querySelector('.nt-b.book[data-book="Gigs"]')`);
      out.bookTitle = await shown('#nt-title');
      out.bookFocus = await q(`document.activeElement?.id`);
      out.step = 'new section'; await click('#nt-addsec');
      await js(`document.querySelector('#nt-name').focus()`); w.webContents.insertText('Halloween'); await wait(200); await key('Return'); await wait(900);
      out.secRow = await q(`!!document.querySelector('.nt-b.sec[data-sec="Halloween"].on')`);
      out.step = 'list + to-dos'; await typeIn('#nt-body', '- [ ] pack cables'); await key('Return'); w.webContents.insertText('charge laptop'); await wait(300);
      out.listBody = await shown('#nt-body');
      out.boxes = await q(`document.querySelectorAll('#nt-read input[type=checkbox]').length`);
      await js(`document.querySelector('#nt-read input[type=checkbox]').click()`); await wait(300);
      out.ticked = await shown('#nt-body');
      await wait(1200);
      out.todoMeta = (await stored('First page'))?.body;
      out.step = 'filter + sort';
      await js(`(() => { const s = document.querySelector('#nt-filter'); s.value = 'todos'; s.dispatchEvent(new Event('change')); })()`); await wait(300);
      out.todoRows = await q(`[...document.querySelectorAll('.nt-p b')].map((x) => x.textContent)`);
      await js(`(() => { const s = document.querySelector('#nt-filter'); s.value = 'all'; s.dispatchEvent(new Event('change')); const t = document.querySelector('#nt-sort'); t.value = 'title-az'; t.dispatchEvent(new Event('change')); document.querySelector('.nt-b[data-book="all"]').click(); })()`); await wait(300);
      out.az = await q(`[...document.querySelectorAll('.nt-p b')].map((x) => x.textContent)`);
      await js(`(() => { const t = document.querySelector('#nt-sort'); t.value = 'title-za'; t.dispatchEvent(new Event('change')); })()`); await wait(300);
      out.za = await q(`[...document.querySelectorAll('.nt-p b')].map((x) => x.textContent)`);
      out.sortSaved = await q(`localStorage.getItem('hs-notes-view')`);
      out.step = 'empty page cleanup'; const before = (await stored('Alpha RENAMED')) && notes.notes.size;
      await click('#nt-addpage'); await wait(300); out.emptyShown = await q(`document.activeElement?.id`);
      await clickPage('Alpha RENAMED'); await wait(500); await notes.load();
      out.countAfterEmpty = notes.notes.size; out.countBefore = before;
      out.step = 'accent'; await click('.nav[data-view="notes"]');
      await js(`document.querySelector('#nt-acc [data-acc="cyan"]').click()`); await wait(600);
      out.accVar = await q(`document.body.style.getPropertyValue('--acc')`);
      out.accSaved = JSON.stringify(api.config().look);
      await js(`document.querySelector('#nt-acc [data-acc="green"]').click()`); await wait(300);
      out.accOff = await q(`document.body.classList.contains('purple')`);
      await js(`document.querySelector('#nt-acc [data-acc="pink"]').click()`); await wait(400);
      out.step = 'tab-bar plus'; await click('#tabstrip .tadd'); out.tabMenu = await q(`document.querySelectorAll('#tabstrip .tmenu button').length || (document.querySelector('#toast')?.textContent ?? 'toast')`);
      await click('.nav[data-view="notes"]');
      out.step = 'settings swatches'; await click('.nav[data-view="settings"]'); await wait(600); out.setRow = await q(`document.querySelectorAll('#sg-accent .acc-dot').length`);
      await click('.nav[data-view="notes"]'); await wait(500);
      out.noDeadPlus = await q(`[...document.querySelectorAll('#view-notes button')].filter((b) => b.textContent.trim() === '+').length`);
      await shot('1');
      out.pass = out.alphaBack === 'first line second line' && out.alphaStored === 'first line second line' && out.afterTabSwitchStored === 'first line second line third' && out.afterTabSwitch === out.afterTabSwitchStored && out.bravoStored === 'bravo body' && out.renamedStored === 'first line second line third' && out.count === 2;
    } catch (e) { out.error = String(e.stack || e).slice(0, 300); }
    fs.writeFileSync(path.join(dir, 'notes-type.json'), JSON.stringify(out, null, 1));
  }, 12000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_FINDTEST) { // dev check: FIND with real clicks and keystrokes
  setTimeout(async () => {
    const out = {};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL()));
      const js = (s) => w.webContents.executeJavaScript(s, true);
      const errs = []; w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errs.push(String(e.message).slice(0, 200)); });
      w.show(); w.focus(); w.webContents.focus(); await wait(500);
      const rect = await js(`(() => { const r = document.querySelector('#find-btn').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
      w.webContents.sendInputEvent({ type: 'mouseDown', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
      w.webContents.sendInputEvent({ type: 'mouseUp', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }); await wait(500);
      out.openedByClick = await js(`!!document.querySelector('.fd-wrap')`);
      out.atPoint = await js(`(() => { const e = document.elementFromPoint(${rect.x}, ${rect.y}); return e ? e.tagName + '#' + e.id + '.' + e.className : null; })()`);
      out.openedByDomClick = await js(`document.querySelector('.fd-wrap')?.remove(); document.querySelector('#find-btn').click(); !!document.querySelector('.fd-wrap')`);
      out.handlers = await js(`typeof window.FIND`);
      out.focused = await js(`document.activeElement?.tagName + '.' + (document.activeElement?.parentElement?.className || '')`);
      for (const ch of 'fans') w.webContents.sendInputEvent({ type: 'char', keyCode: ch });
      await wait(400);
      out.typed = await js(`document.querySelector('.fd input')?.value`);
      out.firstHit = await js(`document.querySelector('.fd-row b')?.textContent`);
      w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); await wait(1200);
      out.viewAfterEnter = await js(`HS.view`);
      w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'K', modifiers: ['control'] }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'K', modifiers: ['control'] }); await wait(500);
      out.openedByCtrlK = await js(`!!document.querySelector('.fd-wrap')`);
      out.errors = errs;
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(process.env.HS_FINDTEST, 'find.json'), JSON.stringify(out, null, 1));
  }, 12000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_LINUXSWEEP) require('./linux-sweep')({ BrowserWindow, dir: process.env.HS_LINUXSWEEP }); // dev check: every tab, errors + shots
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_SWEEP) { // dev check: visit TO-DO, SETTINGS, games, NOTES off-screen with the White Rabbit active; console errors + screenshots
  setTimeout(async () => {
    const dir = process.env.HS_SWEEP, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `sw-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      await wait(2500); await js(`document.body.click()`); await wait(1500);
      await js(`window.twr && window.twr.setCfg({ on: true, found: true })`);
      await api.notesCreate('purple monkey dishwasher 42', []);
      await api.notesSave({ title: 'Shopping', notebook: 'Notes', body: 'pads' });
      await api.notesSave({ title: '2024-03-04', notebook: 'Journal', section: 'Journal', body: 'secret day' });
      broadcast('notes-state', notesState());
      for (const v of ['notes', 'todo', 'settings']) { await js(`document.querySelector('.nav[data-view="${v}"]').click()`); await wait(4000); await shot(v); }
      out.todoText = await js(`document.querySelector('#view-todo').innerText.slice(0, 500)`);
      out.settingsTiles = await js(`[...document.querySelectorAll('#view-settings *')].filter((e) => /GLITCH|casino/i.test(e.textContent) && e.children.length < 3).length`);
      await js(`document.dispatchEvent(new CustomEvent('twr',{detail:{do:'saved'}}))`); await wait(1200); await shot('rabbit-saved');
      await js(`window.twr.popBehind('panel')`); await wait(1500); await shot('rabbit-pop');
      out.hasTwr = await js(`typeof window.twr`);
      out.twrApi = await js(`JSON.stringify({ antics: (window.twr.antics || []).length, cat: Object.keys(window.TWR_CATALOG || {}), lvl: window.twr.level && window.twr.level() })`);
      await js(`document.querySelector('.nav[data-view="settings"]').click()`); await wait(1500);
      out.twrTab = await js(`(() => { const b = [...document.querySelectorAll('#view-settings button')].find((x) => /WHITE RABBIT/i.test(x.textContent)); if (!b) return 'no tab'; b.click(); return 'clicked'; })()`); await wait(2500); await shot('twr-tab');
      await js(`window.twr.stage.demo('dance')`); await wait(1200); await shot('twr-dance');
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true, bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: '6', code: 'Digit6', ctrlKey: true, bubbles: true })); window.dispatchEvent(new KeyboardEvent('keydown', { key: '7', code: 'Digit7', ctrlKey: true, bubbles: true }))`); await wait(800);
      for (let i = 0; i < 20; i++) await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))`);
      await wait(800); await shot('hacker');
      await js(`window.hsHacker && window.hsHacker.close()`);
      await js(`document.querySelector('.nav[data-view="nexus"]').click()`); await wait(3000);
      out.home = await js(`JSON.stringify({ rect: window.twr.home && window.twr.home(), pt: window.twr.homePoint && window.twr.homePoint(), fx: !!window.hsClickFx })`);
      await shot('home');
      await js(`document.querySelector('.nav[data-view="vj"]').click()`); await wait(300);
      await js(`window.hsClickFx && window.hsClickFx.burst(600, 300, 'button')`); await wait(250); await shot('clickfx');
      await js(`document.querySelector('.nav[data-view="crate"]').click()`); await wait(2500); await shot('crate');
      await js(`window.twr.assistant.open()`); await wait(600);
      out.cmd = await js(`(async () => { try { return String(await window.twr.assistant.run('joke')).slice(0, 120); } catch (e) { return 'ERR ' + e.message; } })()`); await wait(700); out.ast = await js(`(() => { const a = document.querySelector('#twr-ast'), h = document.querySelector('#twr-home'); const r = (e) => e && { disp: getComputedStyle(e).display, rect: JSON.stringify(e.getBoundingClientRect()), top: (() => { const b = e.getBoundingClientRect(); const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return t && (t.id || t.className || t.tagName); })() }; return JSON.stringify({ ast: r(a), home: r(h), win: [innerWidth, innerHeight] }); })()`); await shot('assistant');
      await js(`document.querySelector('#view-games') && (document.querySelector('.nav[data-view="games"]').click())`); await wait(1500); await shot('games');
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'sweep.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_TABS22) { // dev check (2026-11-22): tab groups (SUBASHTON, VIDEO BENCH | REEL EDITOR), X-RAY in CLAUDE, VJ PLAYER in MUSIC > VJ, OPERATIONS merge, MARKETS
  setTimeout(async () => {
    const dir = process.env.HS_TABS22, out = { errors: [], checks: {} };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `t-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      await wait(2500); await js(`document.body.click()`); await wait(1000);
      out.checks.intro = await js(`localStorage.getItem('intro')`);
      out.checks.navs = await js(`[...document.querySelectorAll('nav.side > .nav')].filter((b) => !b.classList.contains('hidden') && b.offsetParent).map((b) => b.dataset.view + ':' + b.textContent.trim())`);
      const step = async (name, code, ms = 3000) => { try { out.checks[name] = await js(code); } catch (e) { out.checks[name] = 'ERR ' + e.message; } await wait(ms); await shot(name); };
      await step('nexus', `showView('nexus'); HS.view`, 4000);
      await step('nexus-scroll', `(() => { const v = document.querySelector('#view-nexus'); v.scrollTop = 900; return v.scrollHeight; })()`, 1200);
      await step('afterburner-redirect', `showView('afterburner'); HS.view`);
      await step('subashton', `document.querySelector('.nav[data-view="subashton"]').click(); [HS.view, document.querySelector('.view.active .grp-strip')?.innerText]`);
      await step('site', `showView('site'); [HS.view, !!document.querySelector('.nav[data-view="subashton"].active'), document.querySelector('#view-site > .grp-strip button.on')?.textContent]`);
      await step('epk', `showView('siteepk'); [HS.view, !!document.querySelector('#ek-edit'), !!document.querySelector('#ek-update'), document.querySelector('#ek-stats')?.innerText, !!document.querySelector('#ek-fold')]`, 4000);
      await step('videobench', `document.querySelector('.nav[data-view="videobench"]').click(); [HS.view, document.querySelector('#view-videobench > .grp-strip')?.innerText]`);
      await step('reel', `document.querySelector('#view-videobench > .grp-strip button[data-v="reeleditor"]').click(); [HS.view, !!document.querySelector('.nav[data-view="videobench"].active')]`);
      await step('xray', `showView('xray'); [HS.view, [...document.querySelectorAll('.cl-switch button')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : ''))]`, 5000);
      await step('claude-back', `showView('claude'); [HS.view, document.querySelector('#cl-xray')?.hidden]`, 1500);
      await step('workflow', `[...document.querySelectorAll('.cl-switch button')].find((b) => b.textContent === 'WORKFLOW')?.click(); 1`);
      await step('vj', `showView('vj'); [HS.view, HS.crateSection, !!document.querySelector('#cr-vjwrap #view-vjplayer'), !!document.querySelector('.vjp-barbtn')]`, 3500);
      await step('markets', `showView('markets'); HS.view`, 6000);
      await step('vault', `showView('vault'); [HS.view, document.querySelector('#cl-vault') && !document.querySelector('#cl-vault').hidden, !!document.querySelector('.nav[data-view="vault"]')]`, 4000);
      await step('threads', `showView('threads'); [HS.view, document.querySelector('#cl-threads') && !document.querySelector('#cl-threads').hidden, !!document.querySelector('.nav[data-view="threads"]'), [...document.querySelectorAll('.cl-switch button')].map((b) => b.textContent)]`, 3000);
      await js(`[...document.querySelectorAll('button')].filter((b) => /GOT IT/i.test(b.textContent)).forEach((b) => b.click())`); await wait(800);
      await step('pix-crt', `showView('nexus'); HSPixel.set({ mode: 'crt', cc: true }); [document.body.className, !!document.getElementById('px-btn')]`, 2500);
      await step('pix-pixel', `document.body.classList.remove('lite'); HSPixel.set({ mode: 'pixel', size: 3 }); document.body.className`, 1200);
      await step('pix-off', `HSPixel.set({ mode: 'off', cc: false }); document.body.className`, 1500);
      await step('notes', `showView('notes'); HS.view`, 3000);
      await step('todo', `showView('todo'); HS.view`, 3000);
      await step('manage', `document.querySelector('#td-manage')?.click(); [document.querySelector('#view-todo')?.innerText.slice(0, 300)]`, 2000);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'tabs22.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_TIMELINETEST) { // dev check (2026-12-02): TIMELINE tab frames the vault's Day History, off-screen
  setTimeout(async () => {
    const dir = process.env.HS_TIMELINETEST, out = { errors: [], checks: {} };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      await wait(2500); await js(`document.body.click()`); await wait(800);
      out.checks.ownMenuButton = await js(`!!document.querySelector('.nav[data-view="timeline"]')`);
      await js(`showView('claude')`); await wait(1200); out.checks.switchBtn = await js(`[...document.querySelectorAll('.cl-switch button')].map((b) => b.textContent).join(' | ')`); out.checks.view = await js(`window.hsClaudeSub('timeline'); HS.view`);
      await wait(14000);
      out.checks.msg = await js(`document.querySelector('#tl-msg')?.textContent`);
      const f = w.webContents.mainFrame.framesInSubtree.find((x) => x.url.startsWith('http://127.0.0.1:8811/'));
      out.checks.frame = f ? await f.executeJavaScript(`({ text: document.body.innerText.slice(0, 120), bg: getComputedStyle(document.body).backgroundColor, color: getComputedStyle(document.body).color, w: innerWidth, h: innerHeight, at: (() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 3); return e ? [e.tagName, e.className, getComputedStyle(e).opacity, getComputedStyle(e).visibility, (e.innerText || '').slice(0, 60)] : null; })(), bodyKids: [...document.body.children].map((k) => k.tagName + '.' + k.className + ':' + Math.round(k.getBoundingClientRect().height)).join(' '), cells: document.querySelectorAll('[class*=cell], [class*=day], [class*=block]').length, firstBox: (() => { const e = document.querySelector('h1, h2, button'); if (!e) return null; const r = e.getBoundingClientRect(); return [e.tagName, Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), getComputedStyle(e).color]; })() })`).catch((e) => 'ERR ' + e.message) : 'no frame';
      fs.writeFileSync(path.join(dir, 'timeline.png'), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'timeline.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_ARCHTEST) { // dev check (2026-11-24): CLAUDE tab > ARCHIVED, grouped by start date, search; off-screen, never opens a chat
  setTimeout(async () => {
    const dir = process.env.HS_ARCHTEST, out = { errors: [], checks: {} };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `a-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      await wait(2500); await js(`document.body.click()`); await wait(1000);
      await js(`[...document.querySelectorAll('button')].filter((b) => /GOT IT/i.test(b.textContent)).forEach((b) => b.click())`);
      await js(`showView('claude')`); await wait(2500);
      out.checks.button = await js(`!![...document.querySelectorAll('.cl-actbtn')].find((b) => b.textContent === 'ARCHIVED')`);
      await js(`[...document.querySelectorAll('.cl-actbtn')].find((b) => b.textContent === 'ARCHIVED').click()`); await wait(2000);
      out.checks.view = await js(`({ title: document.querySelector('.cl-archtop .cl-title')?.textContent, days: [...document.querySelectorAll('.cl-archday b')].map((b) => b.textContent), rows: document.querySelectorAll('.cl-archrows .cl-asess').length, first: document.querySelector('.cl-archrows .cl-asess')?.innerText })`);
      await shot('archived');
      await js(`document.querySelector('.cl-archrows').scrollTop = 1400`); await wait(600); await shot('archived-scroll');
      await js(`(() => { const q = document.querySelector('.cl-archq'); q.value = 'vj'; q.dispatchEvent(new Event('input')); })()`); await wait(600);
      out.checks.search = await js(`document.querySelectorAll('.cl-archrows .cl-asess').length`); await shot('archived-search');
      await js(`[...document.querySelectorAll('.cl-actbtn')].find((b) => b.textContent === 'BACK TO CHAT').click()`); await wait(800);
      out.checks.back = await js(`document.querySelector('.cl-act')?.hidden`);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'arch.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_REEL) { // dev only: record short frame sequences of each tab off-screen for the website (HS_REEL = output dir; frames <view>-NNN.png)
  setTimeout(async () => {
    const dir = process.env.HS_REEL, out = { errors: [], views: {} };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const views = (process.env.HS_REEL_VIEWS || 'nexus,afterburner,hardware,crate,vj,gamehub,notes,todo,router,senses,settings,software').split(',');
    const N = +(process.env.HS_REEL_FRAMES || 40), GAP = +(process.env.HS_REEL_GAP || 100);
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.setBackgroundThrottling(false);
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 200)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      await wait(3000); await js(`document.body.click()`); await wait(1500);
      // sample content so Notes and To-do aren't empty (throwaway HS_NOTES_DIR / HS_USERDATA only)
      try {
        await api.notesSave({ title: 'Set list: Friday the 13th', notebook: 'Notes', body: 'Open with the Godhead visuals\nDrop at 12:45\nClose on Sessions Vol. 1' });
        await api.notesSave({ title: 'VJ ideas', notebook: 'Notes', body: 'Sacred geometry tunnel on the bass drops' });
        broadcast('notes-state', notesState());
      } catch (e) { out.errors.push('notes ' + e.message); }
      for (const v of views) {
        const ok = await js(`(() => { const b = document.querySelector('.nav[data-view="${v}"]'); if (!b) return false; b.click(); return true; })()`);
        if (!ok) { out.views[v] = 'missing'; continue; }
        await wait(3500);
        let n = 0; const t0 = Date.now();
        for (let i = 0; i < N; i++) {
          const img = await w.webContents.capturePage();
          fs.writeFileSync(path.join(dir, `${v}-${String(i).padStart(3, '0')}.jpg`), img.toJPEG(85)); n++;
          await wait(GAP);
        }
        out.views[v] = { frames: n, fps: +(n / ((Date.now() - t0) / 1000)).toFixed(1) };
      }
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'reel.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_ASSIST) { // dev check: Ctrl+Space assistant with the rabbit OFF, 'twr' in palette / FIND / typed; results in HS_ASSIST/assist.json (off-screen)
  setTimeout(async () => {
    const dir = process.env.HS_ASSIST, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      await wait(2500);
      out.start = await js(`JSON.stringify({ on: twr.cfg().on, found: twr.cfg().found })`);
      const cs = `(el) => { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, bubbles: true, cancelable: true })); }`;
      const open = () => js(`!!(document.querySelector('#twr-ast') && document.querySelector('#twr-ast').classList.contains('on'))`);
      const close = () => js(`twr.assistant.close()`);
      out.textarea = await js(`(() => { const t = document.createElement('textarea'); document.body.appendChild(t); (${cs})(t); t.remove(); return 1; })()`); out.textareaOpen = await open(); await close();
      out.bodyOpen = await (async () => { await js(`(${cs})(document.body)`); return open(); })(); await close();
      await js(`document.querySelector('.nav[data-view="notes"]').click()`); await wait(1500);
      out.notesEditor = await js(`(() => { const e = document.querySelector('#view-notes [contenteditable="true"], #view-notes textarea, #view-notes input'); if (!e) return 'no editor element'; (${cs})(e); return e.tagName + '#' + (e.id || e.className); })()`); out.notesOpen = await open(); await close();
      out.palette = await js(`(async () => { twr.assistant.open('spot'); const i = document.querySelector('#twr-ast input'); i.value = 'twr'; i.dispatchEvent(new Event('input', { bubbles: true })); const first = document.querySelector('#twr-ast .ta-r.on b').textContent; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 700)); return JSON.stringify({ first, on: twr.cfg().on, found: twr.cfg().found, out: document.querySelector('#twr-ast .ta-out').innerText.slice(-80) }); })()`);
      await close(); await js(`twr.setCfg({ on: false })`); await wait(3500);
      out.offAgain = await js(`twr.cfg().on`);
      out.find = await js(`(async () => { FIND.open(); const i = document.querySelector('.fd input'); i.value = 'twr'; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 400)); return JSON.stringify({ on: twr.cfg().on, rows: [...document.querySelectorAll('.fd-row b')].map((b) => b.textContent) }); })()`);
      await js(`document.querySelectorAll('.fd-wrap').forEach((n) => n.remove()); twr.setCfg({ on: false })`); await wait(3500);
      out.typed = await js(`(async () => { for (const k of ['t', 'w', 'r']) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: 'Key' + k.toUpperCase(), bubbles: true })); await new Promise((r) => setTimeout(r, 800)); return twr.cfg().on; })()`);
      await js(`twr.setCfg({ on: false })`); await wait(3500);
      out.findWake = await js(`(async () => { twr.setCfg({ on: false }); const e = (window.FIND_EXTRA || []); return 'ok'; })()`);
      out.settingsTab = await js(`(() => { const b = document.querySelector('#set-tabs [data-st="rabbit"]'); return JSON.stringify({ btn: !!b, display: b && getComputedStyle(b).display, how: /HOW TO WAKE/.test((document.getElementById('set-rabbit') || {}).innerText || '') }); })()`);
      out.settingsRender = await js(`(async () => { document.querySelector('.nav[data-view="settings"]').click(); await new Promise((r) => setTimeout(r, 300)); document.querySelector('#set-tabs [data-st="rabbit"]').click(); await new Promise((r) => setTimeout(r, 1200)); const p = document.getElementById('set-rabbit'); return JSON.stringify({ how: /HOW TO WAKE/.test(p.innerText), akey: (document.getElementById('twrs-akey') || {}).value, st: (document.getElementById('twrs-akey-st') || {}).innerText }); })()`);
      out.assistKey = JSON.stringify(api.assistKeyGet());
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'assist.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_REDPILLTEST) require('./redpill-test').run({ app, BrowserWindow }); // dev check: RED PILL START (scripts/redpill-test/)
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_WELCOME) { // dev check: first-run welcome quiz, every step (off-screen); screenshots + console errors in HS_WELCOME folder
  setTimeout(async () => {
    const dir = process.env.HS_WELCOME, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `wq-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      await wait(2500);
      await js(`window.hsWelcome.open()`); await wait(900);
      await shot('1-vibe');
      await js(`document.querySelector('#hsw [data-id="playful"]').click()`); await wait(200);
      for (const [n, pickId] of [['3-anim', 'full'], ['4-sound', 'silent'], ['5-help', 'yes'], ['6-dock', 'off'], ['7-accent', 'pink'], ['8-surprises', 'meet']]) {
        await js(`document.querySelector('#hsw-next').click()`); await wait(300);
        await js(`(() => { const c = document.querySelector('#hsw [data-id="${pickId}"]'); if (c) c.click(); })()`); await wait(250);
        await shot(n);
      }
      await js(`document.querySelector('#hsw-next').click()`); await wait(400); await shot('9-summary');
      await js(`document.querySelector('#hsw-go').click()`); await wait(800); await shot('10-after');
      out.stored = await js(`JSON.stringify({ w: localStorage.getItem('hs-welcome'), done: localStorage.getItem('hs-welcome-done'), intro: localStorage.getItem('intro'), hid: localStorage.getItem('hs-nav-hidden'), eggs: localStorage.getItem('hs-eggs'), view: localStorage.getItem('view'), click: localStorage.getItem('hs-clickfx') })`);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'welcome.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, Number(process.env.HS_WELCOME_WAIT || 8000));
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_CLAUDEMUSIC) { // dev check: CLAUDE tab API engine finds songs (music_search) and lays them out (music_show) with play buttons; fake client, HS_MUSIC_DIR + HS_USERDATA temp dirs, audio muted and play() stubbed
  setTimeout(async () => {
    const dir = process.env.HS_CLAUDEMUSIC, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.setAudioMuted(true);
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `cmus-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      await js(`HTMLMediaElement.prototype.play = function () { this.muted = true; window.__plays = (window.__plays || 0) + 1; return Promise.resolve(); }; 1`); // never any sound
      await wait(3000); await js(`document.body.click()`); await wait(1000);
      await js(`document.getElementById('intro')?.remove(); document.querySelectorAll('.welcome, #welcome, #wn-modal').forEach((x) => x.remove())`);
      local.claudeApiSetKey(null, 'sk-ant-api03-' + 'x'.repeat(40)); // a fake key; the fake client never calls the network
      await js(`showView('claude')`); await wait(1500);
      await js(`[...document.querySelectorAll('.cl-eng button')].find((b) => b.textContent === 'API').click()`); await wait(1000);
      out.engine = await js(`hsClaude.S.engine`);
      out.defs = await js(`hsClaudeTools.defs().map((d) => d.name).filter((n) => /^music_/.test(n)).join()`);
      await js(`(() => { const ta = document.querySelector('.cl-ta'); ta.value = 'music: collect all my songs by test artist'; ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
      for (let k = 0; k < 40; k++) { await wait(500); if (await js(`document.querySelectorAll('.cl-tracks .cl-tk-row').length > 0 && !hsClaude.S.running`)) break; }
      await wait(800);
      out.card = await js(`JSON.stringify({ title: document.querySelector('.cl-tk-t')?.textContent, n: document.querySelector('.cl-tk-n')?.textContent, rows: [...document.querySelectorAll('.cl-tk-row')].map((r) => r.querySelector('.cl-tk-ti').textContent + ' / ' + r.querySelector('.cl-tk-ar').textContent) })`);
      out.searchResult = await js(`hsClaude.S.chat.msgs.find((m) => m.name === 'music_search')?.res || ''`);
      out.leaksPath = /[A-Za-z]:\\\\|hs-music|\.wav/i.test(out.searchResult);
      out.tail = await js(`document.querySelector('.cl-tr').innerText.slice(-400)`);
      await shot('card');
      await js(`document.querySelectorAll('.cl-tk-row')[1].querySelector('.cl-tk-play').click()`); await wait(1500);
      out.afterPlay = await js(`JSON.stringify({ cur: CRATE.C.cur && CRATE.C.cur.title, queue: CRATE.C.queue.length, qi: CRATE.C.qi, mode: CRATE.C.mode, on: [...document.querySelectorAll('.cl-tk-row')].findIndex((r) => r.classList.contains('on')), btn: document.querySelectorAll('.cl-tk-play')[1].textContent, plays: window.__plays || 0 })`);
      await shot('playing');
      await js(`[...document.querySelectorAll('.cl-tracks button')].find((b) => /PLAY ALL/.test(b.textContent)).click()`); await wait(1200);
      out.afterPlayAll = await js(`JSON.stringify({ cur: CRATE.C.cur && CRATE.C.cur.title, qi: CRATE.C.qi })`);
      out.artists = await js(`hsClaudeTools.run('music_artists', { text: '' })`);
      out.saved = await js(`call('claudeApiChatGet', 'general', hsClaude.S.chat.id).then((c) => JSON.stringify((c && c.msgs || []).filter((m) => m.role === 'tracks').map((m) => ({ title: m.title, n: m.ids.length }))))`);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'claudemusic.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_CLAUDEAGENT) { // dev check: CLAUDE tab agent tools end to end. Fake client (HS_CLAUDE_API_FAKE) + throwaway HS_USERDATA / HS_NOTES_DIR / HS_MUSIC_DIR.
  // HS_CLAUDEAGENT=<dir> holding steps.json: [{ "say": "agent sys_overview {}", "press": "ALLOW" | "DENY" | "", "shot": "name" }]. Writes agent.json + agent-<shot>.png there. Audio muted, play() stubbed.
  setTimeout(async () => {
    const dir = process.env.HS_CLAUDEAGENT, out = { errors: [], steps: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const steps = JSON.parse(fs.readFileSync(path.join(dir, 'steps.json'), 'utf8'));
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.setAudioMuted(true);
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      await js(`HTMLMediaElement.prototype.play = function () { this.muted = true; return Promise.resolve(); }; 1`);
      await wait(3000); await js(`document.body.click()`); await wait(1000);
      await js(`document.getElementById('intro')?.remove(); document.querySelectorAll('.welcome, #welcome, #wn-modal').forEach((x) => x.remove())`);
      local.claudeApiSetKey(null, 'sk-ant-api03-' + 'x'.repeat(40)); // fake key; the fake client never calls the network
      await js(`showView('claude')`); await wait(1500);
      await js(`[...document.querySelectorAll('.cl-eng button')].find((b) => b.textContent === 'API').click()`); await wait(1000);
      await js(`hsClaudeTools.setNotesOk('always')`);
      out.tools = await js(`hsClaudeTools.defs().map((d) => d.name + (d.ok ? '*' : ''))`);
      for (const st of steps) {
        const n0 = await js(`hsClaude.S.chat ? hsClaude.S.chat.msgs.length : 0`);
        await js(`(() => { const ta = document.querySelector('.cl-ta'); ta.value = ${JSON.stringify(st.say)}; ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
        const r = { say: st.say };
        for (let k = 0; k < 40; k++) {
          await wait(400);
          if (st.press && await js(`!!document.querySelector('.cl-ask:last-of-type button:not([disabled])')`)) {
            r.ask = await js(`document.querySelector('.cl-ask:last-of-type').innerText.slice(0, 300)`);
            await js(`[...document.querySelectorAll('.cl-ask:last-of-type button')].find((b) => b.textContent === ${JSON.stringify(st.press)})?.click()`); st.press = '';
          }
          if (!await js(`hsClaude.S.running`) && k > 2) break;
        }
        await wait(500);
        r.msgs = await js(`JSON.stringify(hsClaude.S.chat.msgs.slice(${n0}).map((m) => ({ role: m.role, name: m.name, kind: m.kind, title: m.title, n: (m.items || m.rows || m.ids || []).length, text: String(m.text || m.res || '').slice(0, 300) })))`);
        r.cards = await js(`document.querySelectorAll('.cl-info').length`);
        if (st.shot) fs.writeFileSync(path.join(dir, `agent-${st.shot}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
        out.steps.push(r);
      }
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'agent.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_CLAUDEAPITEST) { // dev check: CLAUDE tab API engine against the fake client (HS_CLAUDE_API_FAKE), off-screen, throwaway HS_USERDATA
  setTimeout(async () => {
    const dir = process.env.HS_CLAUDEAPITEST, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `capi-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      const say = async (t) => { await js(`(() => { const ta = document.querySelector('.cl-ta'); ta.value = ${JSON.stringify(t)}; ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`); };
      await wait(3000); await js(`document.body.click()`); await wait(1500);
      await js(`document.querySelector('.nav[data-view="claude"]').click()`); await wait(2000);
      await js(`[...document.querySelectorAll('.cl-eng button')].find((b) => b.textContent === 'API').click()`); await wait(800);
      out.keyCard = await js(`document.querySelector('.cl-card-t')?.textContent || ''`);
      await shot('nokey');
      await js(`showView('settings')`); await wait(600); await js(`document.querySelector('#set-tabs [data-st="general"]').click(); hsClaudeSettings.mount()`); await wait(800);
      await js(`(() => { const i = document.querySelector('#cl-api-card input[type=password]'); i.value = 'sk-ant-api03-' + 'x'.repeat(40); [...document.querySelectorAll('#cl-api-card button')].find((b) => b.textContent === 'SAVE KEY').click(); })()`); await wait(800);
      await js(`[...document.querySelectorAll('#cl-api-card button')].find((b) => b.textContent === 'TEST').click()`); await wait(1000);
      out.testMsg = await js(`document.querySelector('#cl-api-card .clset-msg').textContent`);
      out.cardHasKey = await js(`/sk-ant/.test(document.querySelector('#cl-api-card').innerText + document.querySelector('#cl-api-card input[type=password]').value)`);
      await js(`document.getElementById('cl-api-card').scrollIntoView()`); await wait(300); await shot('settings');
      await js(`document.getElementById('cl-look-card').scrollIntoView()`); await wait(300); await shot('look-card');
      await js(`showView('claude')`); await wait(1000);
      out.engine = await js(`hsClaude.S.engine`);
      await say('hello'); await wait(1500);
      out.text1 = await js(`document.querySelector('.cl-tr').innerText`);
      out.strip = await js(`document.querySelector('.cl-strip').innerText`);
      await shot('chat');
      await say('slow please'); await wait(1200);
      out.runningBeforeStop = await js(`hsClaude.S.running`);
      await js(`document.querySelector('.cl-stop').click()`); await wait(1500);
      out.runningAfterStop = await js(`hsClaude.S.running`);
      out.chats = await js(`hsClaude.S.chats.length`);
      // HYPERSPACE tools: ALLOW cards, notes consent, status
      const clickAsk = (label) => js(`(() => { const b = [...document.querySelectorAll('.cl-ask button')].filter((x) => !x.disabled).find((x) => x.textContent === ${JSON.stringify(label)}); if (b) b.click(); return !!b; })()`);
      await js(`(() => { const b = [...document.querySelectorAll('.cl-quick button')].find((x) => x.textContent === '+ NEW CHAT'); b && b.click(); })()`); await wait(300);
      const todoBefore = await js(`call('todoGet').then((s) => (s && s.tasks || []).length)`);
      await say('add it to my todo'); await wait(1200);
      out.askTodo = await js(`document.querySelector('.cl-ask .cl-ask-x')?.textContent || ''`);
      out.clickedAllow = await clickAsk('ALLOW'); await wait(1500);
      out.todoAdded = (await js(`call('todoGet').then((s) => (s && s.tasks || []).length)`)) - todoBefore;
      await say('change the accent please'); await wait(1200);
      out.askAccent = await js(`[...document.querySelectorAll('.cl-ask .cl-ask-x')].pop()?.textContent || ''`);
      await clickAsk('ALLOW'); await wait(1500);
      out.accentNow = await js(`window.accentName(HS.config && HS.config.look)`);
      await say('search my notes'); await wait(1200);
      out.notesConsent = await js(`[...document.querySelectorAll('.cl-ask .cl-ask-t')].pop()?.textContent || ''`);
      await clickAsk('ALLOW ALWAYS'); await wait(1500);
      await say('status check'); await wait(2000);
      out.toolsTail = await js(`document.querySelector('.cl-tr').innerText.slice(-900)`);
      await shot('tools');
      await js(`window.setAccent('green')`);
      await js(`localStorage.setItem('hs-cl-look', JSON.stringify({ theme: 'cyan', bubbles: 'card', font: 'clean', size: 15 })); window.dispatchEvent(new Event('hs-cl-look'))`); await wait(500);
      out.lookVar = await js(`document.querySelector('.claude').style.getPropertyValue('--g')`);
      await shot('look-cyan');
      await js(`[...document.querySelectorAll('.cl-eng button')].find((b) => b.textContent === 'CLAUDE CODE').click()`); await wait(800);
      out.backToCode = await js(`hsClaude.S.engine`);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'claudeapitest.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_CLAUDETEST) { // dev check: CLAUDE tab against a fake CLI (HS_CLAUDE_BIN), off-screen; stream parsing, stop, resume
  setTimeout(async () => {
    const dir = process.env.HS_CLAUDETEST, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => { try { fs.writeFileSync(path.join(dir, `cl-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG()); } catch (e) { out.errors.push('shot ' + n + ': ' + e.message); } };
      const say = async (t) => { await js(`(() => { const ta = document.querySelector('.cl-ta'); ta.value = ${JSON.stringify(t)}; ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`); };
      await wait(3000); await js(`document.body.click()`); await wait(1500);
      await js(`document.querySelector('.nav[data-view="claude"]').click()`); await wait(1500);
      out.bin = await js(`hsClaude.S.bin`);
      await say('hello'); await wait(2500); await shot('chat');
      out.text1 = await js(`document.querySelector('.cl-tr').innerText`);
      out.injected = await js(`document.querySelectorAll('.cl-tr img').length`);
      out.strip = await js(`document.querySelector('.cl-strip').innerText`);
      await say('slow please'); await wait(1500);
      out.runningBeforeStop = await js(`hsClaude.S.running`);
      await js(`document.querySelector('.cl-stop').click()`); await wait(2500);
      out.runningAfterStop = await js(`hsClaude.S.running`);
      out.tail = await js(`document.querySelector('.cl-tr').innerText.slice(-80)`);
      await say('again'); await wait(2500);
      out.resumeSeen = await js(`/resume=sess-/.test(document.querySelector('.cl-tr').innerText)`);
      out.chats = await js(`hsClaude.S.chats.length`);
      await shot('after');
      if (process.env.HS_CLAUDEPERM) { // ALLOW cards (ASK ME FIRST): the fake CLI asks through the --settings PermissionRequest hook
        const pd = process.env.HS_CLAUDEPERM, mk = path.join(pd, 'perm-marker.txt'), has = () => fs.existsSync(mk), rm = () => { try { fs.unlinkSync(mk); } catch {} };
        const cards = () => js(`document.querySelectorAll('.cl-ask').length`);
        const click = (label) => js(`(() => { const c = [...document.querySelectorAll('.cl-ask')].pop(); const b = [...c.querySelectorAll('button')].find((x) => x.textContent.startsWith(${JSON.stringify(label)})); b.click(); return !!b; })()`);
        const lastNote = () => js(`[...document.querySelectorAll('.cl-ask')].pop()?.querySelector('.cl-ask-note').textContent || ''`);
        await js(`hs.call('claudeEnsureProject', 'PERMTEST', ${JSON.stringify(pd)})`); w.webContents.reload(); await wait(6000);
        await js(`document.body.click()`); await js(`document.querySelector('.nav[data-view="claude"]').click()`); await wait(1500);
        out.p_defaultMode = await js(`hsClaude.S.mode`); out.p_project = await js(`hsClaude.S.selected && hsClaude.S.projects.find((p) => p.id === hsClaude.S.selected).name`);
        rm(); await say('please write'); await wait(2000);
        out.p_cardShown = (await cards()) === 1; out.p_ranBeforeAllow = has(); await shot('perm-card');
        await click('DENY'); await wait(1500); out.p_afterDeny = has(); out.p_denyNote = await lastNote();
        await say('please write'); await wait(1500); await click('ALLOW'); await wait(1500); out.p_afterAllow = has(); rm();
        await say('please run'); await wait(1500); out.p_bashCard = /Run a command/.test(await js(`[...document.querySelectorAll('.cl-ask')].pop().innerText`));
        await click('ALLOW BASH FOR THIS CHAT'); await wait(1500); out.p_afterChatAllow = has(); rm();
        const n0 = await cards(); await say('please run'); await wait(2000); out.p_secondBashNoCard = (await cards()) === n0; out.p_secondBashRan = has(); rm();
        await say('please write'); await wait(1500); await js(`document.querySelector('.cl-stop').click()`); await wait(2000);
        out.p_afterStop = has(); out.p_stopNote = await lastNote();
        await say('please write'); await wait(Number(process.env.HS_PERM_WAIT_MS || 4000) + 2000); out.p_afterTimeout = has(); out.p_timeoutNote = await lastNote();
        await js(`hsClaude.S.billing = 'console'; hsClaude.S.hasApiKey = true`); await say('hello again'); await wait(2000);
        out.p_billing = process.env.HS_FAKE_BILLING_OUT && fs.existsSync(process.env.HS_FAKE_BILLING_OUT) ? fs.readFileSync(process.env.HS_FAKE_BILLING_OUT, 'utf8') : '?';
        out.p_strip = await js(`document.querySelector('.cl-strip').innerText`);
        out.p_tempLeft = fs.readdirSync(path.join(app.getPath('userData'), 'claude-perm')).length;
        await shot('perm-end');
      }
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'claudetest.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_GAMEHUB) { // dev check: GAMING hub tabs off-screen; console errors + screenshots (never launches a game)
  setTimeout(async () => {
    const dir = process.env.HS_GAMEHUB, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `gh-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      await wait(3000); await js(`document.body.click()`); await wait(1500);
      await js(`document.querySelector('.nav[data-view="gamehub"]').click()`); await wait(6000);
      out.gm = await api.gmTest();
      for (const t of ['library', 'mode', 'play', 'perf', 'tools']) { await js(`document.querySelector('.gh-tabs [data-t="${t}"]').click()`); await wait(2500); await shot(t); }
      await api.gmSet({ settings: { overlay: { on: true }, crosshair: { on: true, hotkey: true }, track: true } }); await wait(800);
      out.status = await api.gmStatus();
      await api.gmSet({ settings: { overlay: { on: false }, crosshair: { on: false, hotkey: false }, track: false } }); await wait(500);
      out.status2 = await api.gmStatus();
      out.sample = await js(`JSON.stringify(window.hsGameHub.state.d.games.slice(0, 6).map((g) => [g.id, g.name, (g.exes || []).join('|'), g.size]))`);
      out.tabsText = await js(`document.querySelector('#view-gamehub').innerText.slice(0, 300)`);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'gamehub.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_CRATEVJ) { // dev check: CRATE > VJ section, VJ FULL + mini player, show presets (off-screen); console errors + screenshots
  setTimeout(async () => {
    const dir = process.env.HS_CRATEVJ, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `cv-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      await wait(2500); await js(`document.body.click()`); await wait(1500);
      await js(`document.querySelector('.nav[data-view="crate"]').click()`); await wait(1500); await shot('1-library');
      out.navVjHidden = await js(`document.querySelector('.nav[data-view="vj"]').classList.contains('hidden')`);
      await js(`document.querySelector('#cr-secseg [data-sec="vj"]').click()`); await wait(2500); await shot('2-vj-section');
      out.afterSection = await js(`JSON.stringify({ view: HS.view, sec: HS.crateSection, inVJ: HS.inVJ(), cls: document.body.classList.contains('vj-mode'), canvases: document.querySelectorAll('#vj-canvas').length })`);
      await js(`document.querySelector('#cr-fill').click()`); await wait(2000); await shot('3-vj-full');
      out.mini = await js(`JSON.stringify({ hidden: document.querySelector('#cr-mini').classList.contains('hidden'), corner: document.querySelector('#cr-mini').dataset.corner })`);
      await js(`document.querySelector('#vj-controls').scrollTop = 0; (() => { const h = [...document.querySelectorAll('#vj-controls h5')].find((x) => /SHOW PRESETS/.test(x.textContent)); h && h.scrollIntoView(); })()`);
      await js(`document.querySelector('#vj-spname').value = 'drop one'; document.querySelector('#vj-spsave').click()`); await wait(300);
      await js(`document.querySelector('[data-theme]') && document.querySelectorAll('[data-theme]')[3].click()`); await wait(300);
      await js(`document.querySelector('#vj-spname').value = 'second'; document.querySelector('#vj-spsave').click()`); await wait(300);
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }))`); await wait(300);
      out.presets = await js(`localStorage.getItem('hs-vj-presets').length + ' ' + document.querySelectorAll('#vj-splist [data-sp]').length + ' theme=' + document.querySelector('#vj-theme-name').textContent`);
      await shot('4-presets');
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(500);
      out.afterEsc = await js(`document.querySelector('#cr-mini').classList.contains('hidden') + ' ' + document.querySelector('.crate').classList.contains('vj-full')`);
      await js(`window.showView ? 0 : 0; document.querySelector('.nav[data-view="vj"]').click()`); await wait(600);
      out.redirect = await js(`HS.view + ' ' + HS.crateSection`);
      await js(`document.querySelector('#cr-secseg [data-sec="lib"]').click()`); await wait(800); await shot('5-back-to-library');
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'cratevj.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_FAKEAUDIO) { // dev check: fake music + telemetry (128 BPM kick, CPU/GPU readings) so the VJ sees what a real session sends
  let n = 0, t0 = Date.now();
  setInterval(() => {
    const t = (Date.now() - t0) / 1000, ph = (t * 128 / 60) % 1, kick = Math.exp(-ph * 6), beat = ph < 0.03;
    if (beat) n++;
    const b = [+(0.3 + 0.7 * kick).toFixed(3), +(0.4 + 0.2 * Math.sin(t * 2)).toFixed(3), +(0.3 + 0.3 * ((ph + 0.5) % 1 < 0.1)).toFixed(3), 0];
    b[3] = +((b[0] + b[1] + b[2]) / 3).toFixed(3);
    const s = Array.from({ length: 48 }, (_, i) => Math.round(255 * Math.min(1, b[0] * Math.exp(-i / 6) + 0.3 * Math.random())));
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) { w.webContents.send('ev', 'audio', { b, s, beat, n, silent: false }); if (n % 30 === 0) w.webContents.send('ev', 'telemetry', { cpu: { util: 20 + 30 * Math.random() }, gpuTemp: 60 }); }
  }, 16);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_PHOTOFX) { // dev check: PHOTO FX (off-screen). Runs <dir>/step*.js in the page in order (each may await, result saved), screenshot after each (1000px), console errors -> photofx.json
  setTimeout(async () => {
    const dir = process.env.HS_PHOTOFX, out = { errors: [], steps: {} };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      await wait(2500); await w.webContents.executeJavaScript(`document.body.click(); document.querySelector('.nav[data-view="crate"]').click(); setTimeout(() => HS.setCrateSection('photo'), 300)`, true); await wait(1500);
      for (const f of fs.readdirSync(dir).filter((n) => /^step.*\.js$/.test(n)).sort()) {
        try { out.steps[f] = await w.webContents.executeJavaScript(fs.readFileSync(path.join(dir, f), 'utf8'), true); } catch (e) { out.steps[f] = 'ERROR ' + e.message; }
        await wait(700); fs.writeFileSync(path.join(dir, f.replace(/\.js$/, '.png')), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      }
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'photofx.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_SMART) { // dev check: CRATE smart playlists (off-screen)
  setTimeout(async () => {
    const dir = process.env.HS_SMART, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      await wait(2500); await js(`document.body.click()`); await wait(1500);
      await js(`document.querySelector('.nav[data-view="crate"]').click()`); await wait(2500);
      out.nav = await js(`[...document.querySelectorAll('#cr-nav .cr-item[data-kind="smart"]')].map((b) => b.textContent).join(' | ')`);
      await js(`document.querySelector('#cr-sm-new').click()`); await wait(400);
      await js(`document.querySelector('#cr-smart [data-act="addg"]').click()`); await wait(200);
      out.count = await js(`document.querySelector('#sm-count').textContent`);
      fs.writeFileSync(path.join(dir, 'smart-1.png'), (await w.webContents.capturePage()).resize({ width: 800 }).toPNG());
      await js(`document.querySelector('#sm-save').click()`); await wait(600);
      out.view = await js(`document.querySelector('#cr-title').textContent + ' / ' + document.querySelector('#cr-meta').textContent + ' / ' + localStorage.getItem('hs-crate-smart').length`);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'smart.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_UITEST) { // dev check: COOLING, FIND and the games
  setTimeout(async () => {
    const dir = process.env.HS_UITEST, out = {};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL()));
      const js = (s) => w.webContents.executeJavaScript(s, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `ui-${n}.png`), (await w.webContents.capturePage()).toPNG());
      const err = []; w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) err.push(e.message); });
      await js(`document.querySelector('.nav[data-view="afterburner"]').click()`); await wait(2500);
      await js(`document.querySelector('.ab-cool').scrollIntoView()`); await wait(400); await shot('1-cooling');
      await js(`window.FIND.open(); const i = document.querySelector('.fd input'); i.value = 'fan'; i.dispatchEvent(new Event('input'))`); await wait(400); await shot('2-find');
      out.findHits = await js(`[...document.querySelectorAll('.fd-row b')].map((b) => b.textContent)`);
      await js(`document.querySelector('.fd-wrap').click()`);
      await js(`document.querySelector('.nav[data-view="games"]').click()`); await wait(600); await shot('3-lobby');
      await js(`GAMES.open('blackjack'); document.querySelector('[data-add="25"]').click()`); await wait(200);
      await js(`document.querySelector('#bj-deal').click()`); await wait(500); await shot('4-blackjack');
      out.bj = await js(`document.querySelector('.gm-msg').textContent + ' | ' + [...document.querySelectorAll('.gm-actions button')].map((b) => b.textContent).join(',')`);
      await js(`GAMES.open('poker')`); await wait(300); await js(`document.querySelector('#pk-deal').click()`); await wait(4500); await shot('5-holdem');
      out.pk = await js(`[...document.querySelectorAll('.gm-actions button')].map((b) => b.textContent).join(',') + ' | ' + document.querySelector('.pk-log').innerText.replace(/\\n/g, ' / ')`);
      // play a few hold'em decisions automatically (always call), to make sure a hand finishes
      for (let k = 0; k < 20; k++) { const b = await js(`(document.querySelector('[data-pa="call"]') || document.querySelector('#pk-deal')) ? 1 : 0`); if (!b) { await wait(800); continue; } const done = await js(`!!document.querySelector('#pk-deal')`); if (done) break; await js(`document.querySelector('[data-pa="call"]').click()`); await wait(2500); }
      out.pkResult = await js(`document.querySelector('.gm-msg').textContent`); await shot('6-holdem-end');
      await js(`document.querySelector('[data-mode="video"]').click()`); await wait(200); await js(`document.querySelector('#vp-go').click()`); await wait(300); await shot('7-video');
      await js(`GAMES.open('spades')`); await wait(200); await js(`document.querySelector('#sp-deal').click()`); await wait(2500); await shot('8-spades-bid');
      await js(`document.querySelector('[data-bid="3"]')?.click()`); await wait(4000);
      for (let k = 0; k < 13; k++) { await js(`document.querySelector('[data-pc]')?.click()`); await wait(4200); }
      out.spades = await js(`document.querySelector('.gm-actions').innerText.replace(/\\n/g, ' / ')`); await shot('9-spades-end');
      out.consoleErrors = err.slice(0, 5);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'ui.json'), JSON.stringify(out, null, 1));
  }, 12000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_NOTESIMPORT) { // dev check: import the real OneNote into a throwaway vault (counts only)
  setTimeout(async () => {
    const dir = process.env.HS_NOTESIMPORT, out = {};
    try {
      await api.notesCreate('throwaway test vault 123', []);
      const t0 = Date.now();
      if (process.env.HS_IMPORT_FOLDER) { // the exported-folder path, then lock/unlock and what the NOTES page shows
        out.folder = await api.notesImportFolder(process.env.HS_IMPORT_FOLDER);
        out.listAfterImport = api.notesList().length;
        api.notesLock(); await api.notesUnlock('throwaway test vault 123');
        out.listAfterUnlock = api.notesList().length; out.unreadable = notes.unreadable;
        const w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL()));
        const js = (q) => w.webContents.executeJavaScript(q, true);
        await js(`document.querySelector('.nav[data-view="notes"]').click()`); await new Promise((r) => setTimeout(r, 3000));
        out.page = await js(`({ app: !!document.querySelector('.nt-app'), lock: !!document.querySelector('.nt-card'), rows: document.querySelectorAll('.nt-p').length, books: document.querySelectorAll('.nt-b').length })`);
        const errs = []; w.webContents.on('console-message', (e) => errs.push(String(e.message).slice(0, 300)));
        await js(`document.querySelector('.nt-b.book')?.click()`); await new Promise((r) => setTimeout(r, 1500));
        out.pageAfterBook = await js(`({ rows: document.querySelectorAll('.nt-p').length, tabs: document.querySelectorAll('.nt-tab').length })`);
        out.consoleErrors = errs;
        fs.writeFileSync(path.join(dir, 'import.json'), JSON.stringify(out, null, 1));
        return;
      }
      const r = await api.notesImport();
      out.import = r; out.seconds = Math.round((Date.now() - t0) / 1000);
      const l = api.notesList();
      out.notes = l.length; out.notebooks = [...new Set(l.map((n) => n.notebook))].length; out.withPictures = l.filter((n) => n.pics).length;
      out.datesKept = l.filter((n) => !String(n.created).startsWith(new Date().toISOString().slice(0, 10))).length;
      const t1 = Date.now(); const r2 = await api.notesImport(); out.reimport = { added: r2.added, updated: r2.updated, skipped: r2.skipped, seconds: Math.round((Date.now() - t1) / 1000) };
      let plain = 0; const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (fs.readFileSync(p).subarray(0, 4).toString() !== 'HSN1' && f.name !== 'vault.json') plain++; } };
      walk(notes.dir); out.unencryptedFiles = plain;
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'import.json'), JSON.stringify(out, null, 1));
  }, 8000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_LITETEST) { // dev check: LITE MODE switches on and off, and what it saves
  setTimeout(async () => {
    const dir = process.env.HS_LITETEST, out = {};
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL()));
      const js = (s) => w.webContents.executeJavaScript(s, true);
      const cpuOf = async () => { // the main window's renderer CPU over 8 s
        const pid = w.webContents.getOSProcessId();
        app.getAppMetrics(); await wait(8000);
        return Math.round((app.getAppMetrics().find((m) => m.pid === pid)?.cpu.percentCPUUsage || 0) * 10) / 10;
      };
      out.defaults = api.liteGet();
      api.liteSet({ mode: 'off' }); await wait(1500);
      out.cpuFullLooks = await cpuOf();
      api.liteSet({ mode: 'on' }); await wait(1500);
      out.bodyLiteOn = await js(`document.body.classList.contains('lite')`);
      out.button = await js(`document.querySelector('#lite-btn').textContent`);
      out.cpuLite = await cpuOf();
      // AUTO: 20 s of a busy CPU goes lite; a calm minute brings the looks back
      api.liteSet({ mode: 'auto' });
      const feed = (t, secs) => { for (let s = 0; s < secs; s += 2) { liteLast = Date.now() - 2000; liteTick(t); } };
      feed({ cpu: { util: 85, temp: 80 }, gpu: { util: 20 }, mem: 50 }, 10); out.after10sBusy = lite.on;
      feed({ cpu: { util: 85, temp: 80 }, gpu: { util: 20 }, mem: 50 }, 10); out.after20sBusy = lite.on; out.why = lite.why;
      feed({ cpu: { util: 30, temp: 70 }, gpu: { util: 10 }, mem: 50 }, 40); out.after40sCalm = lite.on;
      feed({ cpu: { util: 30, temp: 70 }, gpu: { util: 10 }, mem: 50 }, 30); out.after70sCalm = lite.on;
      feed({ cpu: { util: 40, temp: 90 }, gpu: { util: 10 }, mem: 50 }, 16); out.hotCpu16s = lite.on; out.why2 = lite.why;
      feed({ cpu: { util: 30, temp: 70 }, gpu: { util: 10 }, mem: 50 }, 70); out.calmAgain = lite.on;
      feed({ cpu: { util: 30, temp: 70 }, gpu: { util: 10 }, mem: 95 }, 16); out.memFull16s = lite.on; out.why3 = lite.why; out.realMem = memCommitted();
      await wait(800);
      out.bodyLiteAuto = await js(`document.body.classList.contains('lite')`);
      await js(`document.querySelector('[data-view="settings"]')?.click(); document.querySelector('[data-set="general"], [data-tab="general"]')?.click()`); await wait(1200);
      await js(`document.querySelector('#sg-lite')?.scrollIntoView()`); await wait(400);
      fs.writeFileSync(path.join(dir, 'lite-settings.png'), (await w.webContents.capturePage()).toPNG());
      out.settingsText = await js(`document.querySelector('#sg-lite')?.innerText.slice(0, 300)`);
      api.liteSet({ reset: true });
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'lite.json'), JSON.stringify(out, null, 1));
  }, 15000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_CPUPROF) { // dev check: where the idle CPU goes. Per-process CPU + a 10 s renderer profile (top functions). Throwaway HS_USERDATA.
  setTimeout(async () => {
    const dir = process.env.HS_CPUPROF, out = { boot: liteBoot ? 'lite' : 'full', lite: liteState() };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL()));
      if (process.env.HS_CPUPROF_SHOWN) { w.setFocusable(false); w.setSkipTaskbar(true); w.setPosition(-32000, -32000); w.showInactive(); w.setPosition(-32000, -32000); await wait(4000); out.shown = w.isVisible(); } // painted like a real window, but off every screen and never focused
      if (process.env.HS_CPUPROF_VIEW) { await w.webContents.executeJavaScript(`showView(${JSON.stringify(process.env.HS_CPUPROF_VIEW)})`, true).catch(() => {}); await wait(3000); }
      if (process.env.HS_CPUPROF_JS) { out.js = await w.webContents.executeJavaScript(process.env.HS_CPUPROF_JS, true).catch((e) => String(e)); await wait(3000); }
      const pids = new Set([process.pid, ...app.getAppMetrics().map((m) => m.pid)]);
      const gpuP = new Promise((r) => require('child_process').execFile('powershell', ['-NoProfile', '-Command', "(Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -SampleInterval 8 -MaxSamples 1).CounterSamples | % { $_.InstanceName + '=' + $_.CookedValue }"], { windowsHide: true, timeout: 30000 }, (err, so) => {
        const per = {}; String(so || '').split(/\r?\n/).forEach((l) => { const m = /pid_(\d+).*engtype_([a-z0-9]+)=([\d.]+)/i.exec(l); if (m && pids.has(+m[1])) { const k = m[2]; per[k] = (per[k] || 0) + +m[3]; } });
        r(err && !so ? String(err.message).slice(0, 100) : Object.fromEntries(Object.entries(per).map(([k, v]) => [k, Math.round(v * 10) / 10])));
      }));
      app.getAppMetrics(); await wait(10000);
      out.gpuBusy = await gpuP;
      out.procs = app.getAppMetrics().map((m) => ({ type: m.type, name: m.name || '', cpu: Math.round(m.cpu.percentCPUUsage * 10) / 10, mb: Math.round(m.memory.workingSetSize / 1024) }));
      const d = w.webContents.debugger; d.attach('1.3');
      await d.sendCommand('Profiler.enable'); await d.sendCommand('Profiler.setSamplingInterval', { interval: 500 }); await d.sendCommand('Profiler.start');
      await wait(10000);
      const { profile } = await d.sendCommand('Profiler.stop'); d.detach();
      const dt = (profile.endTime - profile.startTime) / 1000, per = {}, byId = new Map(profile.nodes.map((n) => [n.id, n]));
      const counts = {}; profile.samples.forEach((id) => { counts[id] = (counts[id] || 0) + 1; });
      const ms = dt / profile.samples.length;
      for (const [id, c] of Object.entries(counts)) { const f = byId.get(+id).callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`; per[k] = (per[k] || 0) + c * ms; }
      out.profileMs = Math.round(dt);
      out.top = Object.entries(per).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `${(v / dt * 100).toFixed(1)}%  ${k}`);
      out.raf = await w.webContents.executeJavaScript(`new Promise((r) => { let n = 0; const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else r(n / 2); }; const t0 = performance.now(); requestAnimationFrame(f); })`, true);
      out.anims = await w.webContents.executeJavaScript(`document.getAnimations().filter((a) => a.playState === 'running').map((a) => (a.animationName || a.constructor.name) + ' @' + ((a.effect && a.effect.target && (a.effect.target.id || a.effect.target.className || a.effect.target.tagName)) + '').slice(0, 40)).slice(0, 40)`, true);
      out.canvases = await w.webContents.executeJavaScript(`[...document.querySelectorAll('canvas')].filter((c) => c.offsetParent || getComputedStyle(c).position === 'fixed').map((c) => (c.id || c.className) + ' ' + c.width + 'x' + c.height)`, true);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'cpu.json'), JSON.stringify(out, null, 1));
    app.exit(0);
  }, +(process.env.HS_CPUPROF_AT || 20000));
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_SECTEST) { // dev check: the phone link pauses on an untrusted network
  setTimeout(async () => {
    const out = {};
    try {
      // what a phone sees on the plain address: the lock screen, and no key sent
      const { lanAddresses } = require('./remote');
      const g = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { partition: 'sectest', backgroundThrottling: false } });
      g.hsGrab = true;
      const sent = [];
      g.webContents.session.webRequest.onBeforeSendHeaders((d, cb) => { if (d.requestHeaders['X-HS-Key'] || /[?&]k=/.test(d.url)) sent.push(d.url); cb({ requestHeaders: d.requestHeaders }); });
      await g.loadURL(`http://${lanAddresses()[0].address}:${config.remote.port}/renderer/phone.html#k=${config.remote.key}`);
      await new Promise((r) => setTimeout(r, 9000));
      fs.writeFileSync(path.join(process.env.HS_SECTEST, 'lock.png'), (await g.webContents.capturePage()).toPNG());
      out.lock = await g.webContents.executeJavaScript(`document.querySelector('.wiz.lock')?.innerText.slice(0, 400)`);
      out.keySentOverPlain = sent.filter((u) => u.startsWith('http:'));
      g.destroy();
      out.network = network; out.trusted = config.remote.trusted; out.runningAtStart = remote.running;
      const keep = config.remote.trusted;
      config.remote.trusted = ['Some Café Wi-Fi'];
      out.untrusted = await applyRemote(); out.runningUntrusted = remote.running;
      out.info = await api.remoteInfo();
      delete out.info.qr; delete out.info.urls;
      await api.remoteSet({ trust: true }); out.runningAfterTrust = remote.running; out.trustedAfter = config.remote.trusted;
      config.remote.trusted = keep; saveConfig();
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(process.env.HS_SECTEST, 'sec.json'), JSON.stringify(out, null, 1));
  }, 40000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_SAVETEST) { // dev check: SAVE TO FILES (a playlist .zip, and hold-to-save one track)
  setTimeout(async () => {
    const dir = process.env.HS_SAVETEST, out = {};
    try {
      const http = require('http');
      const base = `http://127.0.0.1:${config.remote.port}`;
      const p = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { backgroundThrottling: false } });
      p.hsGrab = true;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = (s) => p.webContents.executeJavaScript(s, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `save-${n}.png`), (await p.webContents.capturePage()).toPNG());
      const get = (u, file) => new Promise((ok, bad) => http.get(base + u, (r) => { const w = fs.createWriteStream(file); r.pipe(w); w.on('finish', () => ok({ status: r.statusCode, headers: r.headers })); }).on('error', bad));
      await p.loadURL(`${base}/renderer/phone.html?mode=laptop#k=${config.remote.key}`); await wait(4000);
      await js(`document.querySelector('[data-tab="music"]').click()`); await wait(5000);
      // a playlist of a few tracks
      out.playlist = await js(`(() => { const s = document.querySelector('#pl'); const o = [...s.options].find((o) => o.value && +((o.textContent.match(/\\((\\d+)\\)$/) || [])[1]) >= 3 && +((o.textContent.match(/\\((\\d+)\\)$/) || [])[1]) <= 8); if (!o) return null; s.value = o.value; s.dispatchEvent(new Event('change')); return o.textContent.trim(); })()`);
      await wait(800);
      out.button = await js(`document.querySelector('#save-files').textContent`);
      await js(`document.querySelector('#save-files').click()`); await wait(2500);
      out.sheet = await js(`[...document.querySelectorAll('#save-body a.act')].map((a) => ({ href: a.getAttribute('href'), text: a.textContent }))`);
      await shot('sheet');
      const token = out.sheet[0].href.split('/')[3];
      out.expected = remote.zips.get(token).files.map((f) => ({ file: f.file, name: f.name, size: f.size }));
      const z = await get(out.sheet[0].href, path.join(dir, 'test.zip'));
      out.zip = { status: z.status, type: z.headers['content-type'], length: +z.headers['content-length'], disposition: z.headers['content-disposition'], onDisk: fs.statSync(path.join(dir, 'test.zip')).size };
      // hold a track: one file, not a .zip, and no playback
      await js(`document.querySelector('#save-x').click()`);
      await js(`(() => { const r = document.querySelector('#list .row'); const o = { bubbles: true, clientX: 50, clientY: 50, pointerId: 1 }; r.dispatchEvent(new PointerEvent('pointerdown', o)); })()`); await wait(900);
      await js(`(() => { const r = document.querySelector('#list .row'); const o = { bubbles: true, clientX: 50, clientY: 50, pointerId: 1 }; r.dispatchEvent(new PointerEvent('pointerup', o)); r.click(); })()`); await wait(800);
      out.hold = await js(`({ links: [...document.querySelectorAll('#save-body a.act')].map((a) => ({ href: a.getAttribute('href'), text: a.textContent })), playing: !!document.querySelector('#audio').src })`);
      await shot('hold');
      const one = await get(out.hold.links[0].href.replace('/renderer/', '/'), path.join(dir, 'one.bin'));
      out.one = { status: one.status, disposition: one.headers['content-disposition'], size: fs.statSync(path.join(dir, 'one.bin')).size };
      p.destroy();
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'save.json'), JSON.stringify(out, null, 1));
  }, 6000);
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_DOCKTEST) { // dev check: capture the side dock
  setTimeout(async () => {
    const out = {};
    try {
      const all = screen.getAllDisplays(), last = all[all.length - 1], first = all[0];
      // where would a drop land?
      const mb = win.getBounds();
      out.targets = {
        rightEdgeLastScreen: (await dock.targetAt({ x: last.workArea.x + last.workArea.width - 10, y: last.workArea.y + 300 })).label,
        leftEdgeFirstScreen: (await dock.targetAt({ x: first.workArea.x + 5, y: first.workArea.y + 300 })).label,
        hyperspaceTopRight: (await dock.targetAt({ x: mb.x + mb.width - 60, y: mb.y + 120 })).label,
        hyperspaceBottomLeft: (await dock.targetAt({ x: mb.x + 60, y: mb.y + mb.height - 60 })).label,
        otherAppCentreScreen2: all[1] ? (await dock.targetAt({ x: all[1].workArea.x + all[1].workArea.width / 2, y: all[1].workArea.y + all[1].workArea.height / 2 })).label : null,
      };
      // drop it on HYPERSPACE's top-right corner and follow the window when it moves
      const t = await dock.targetAt({ x: mb.x + mb.width - 60, y: mb.y + 120 });
      dock.host = t.host; dock.setConfig({ ...dock.cfg(), place: t.place, pin: null }); dock.place();
      out.attached = { main: win.getBounds(), dock: dock.win.getBounds(), pinned: dock.pinned() };
      win.setPosition(mb.x + 80, mb.y + 40);
      await new Promise((r) => setTimeout(r, 600));
      out.afterMove = { main: win.getBounds(), dock: dock.win.getBounds() };
      fs.writeFileSync(path.join(dataDir, 'dock.png'), (await dock.win.webContents.capturePage()).toPNG());
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dataDir, 'dock.json'), JSON.stringify(out, null, 1));
  }, 9000);
}
// HS_GRABWIN / HS_GRABTEST (GET A TRACK dev checks) live in the personal/grab add-on now; nothing happens without it
// folders inside Music that belong to other apps (stems, lighting, sampler packs), not songs
const MUSIC_SKIP = /^(_|\.)|^(dj\.studio|soundswitch|rekordbox|pioneerdj|itunes|sidify|trash|tracktion loops)$/i;
// async on purpose: thousands of files read in one go would freeze the app (the NitroSense key, clicks) for seconds
async function scanFolders(folders, known, opts = {}) {
  const out = [];
  const files = []; // [path, folder it's in], in the order they're found
  const info = opts.info || {}; info.dirs = info.dirs || 0; info.skipped = info.skipped || 0; info.found = info.found || 0;
  let lastTick = 0;
  const tick = (force) => { if (opts.onProgress && (force || Date.now() - lastTick > 250)) { lastTick = Date.now(); opts.onProgress({ ...info }); } };
  const add = (p, dir) => { if (known.has(p.toLowerCase())) return; known.add(p.toLowerCase()); files.push([p, dir]); info.found = files.length; tick(); };
  const walk = async (dir, depth) => {
    if (depth > 12 || files.length > 40000) return;
    let ents;
    try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { info.skipped++; return; } // unreadable folder: counted, not fatal
    info.dirs++;
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!e.name.startsWith('.') && !(dir === musicDir && MUSIC_SKIP.test(e.name))) await walk(p, depth + 1); continue; }
      if (!AUDIO_EXT.has(path.extname(e.name).toLowerCase())) continue;
      add(p, dir);
    }
  };
  for (const f of folders) { try { await walk(f, 0); } catch { info.skipped++; } }
  for (const f of opts.files || []) { if (AUDIO_EXT.has(path.extname(f).toLowerCase())) add(f, path.dirname(f)); }
  tick(true);
  // size + date added: 16 files at a time (one by one, a big Music folder took seconds of waiting on the disk)
  const stats = new Array(files.length);
  let next = 0;
  const statWorker = async () => {
    while (next < files.length) {
      const i = next++;
      try { stats[i] = await fs.promises.stat(files[i][0]); } catch { stats[i] = null; info.skipped++; }
    }
  };
  await Promise.all(Array.from({ length: 16 }, statWorker));
  files.forEach(([p, dir], i) => {
    if (!stats[i]) return; // can't be read (gone, locked, no permission): skipped and counted above
    const base = cleanName(path.basename(p, path.extname(p)));
    const m = base.match(/^(.+?)\s+-\s+(.+)$/);
    const st = stats[i];
    // BPM / key: from the tagger's file name, else from HYPERSPACE's own analysis
    const a = fromName(p) || ana[p.toLowerCase()] || {};
    out.push({ id: 'f' + crypto.createHash('md5').update(p.toLowerCase()).digest('hex').slice(0, 14), path: p, exists: true, title: m ? m[2] : base, artist: m ? m[1] : null,
      album: path.basename(dir), genre: null, bpm: a.bpm || 0, key: a.key || null, len: a.len || 0, rating: 0, color: 0, plays: 0, art: null, wave: false,
      size: st.size, added: st.birthtime.toISOString().slice(0, 10), folder: true });
  });
  return out;
}
// places music usually lives: found read-only, offered in the LIBRARY's empty state and by SCAN MY MUSIC
async function discoverMusic() {
  const docs = app.getPath('documents');
  const cands = [
    ['Music folder', musicDir], ['Downloads', app.getPath('downloads')],
    ['grqz downloads', path.join(app.getPath('downloads'), 'grqz-downloads')],
    ['HYPERSPACE Samples', path.join(docs, 'HYPERSPACE Assets', 'Samples')], ['HYPERSPACE Audio', path.join(docs, 'HYPERSPACE Assets', 'Audio')],
    ['rekordbox', path.join(docs, 'rekordbox')],
  ];
  const out = [];
  for (const [label, dir] of cands) {
    try { if (!(await fs.promises.stat(dir)).isDirectory()) continue; } catch { continue; }
    let n = 0;
    const maxDepth = dir === app.getPath('downloads') ? 1 : 6; // Downloads is huge and mixed: only its top level counts
    const walk = async (d, depth) => {
      if (depth > maxDepth || n >= 5000) return;
      let ents; try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return; }
      for (const e of ents) {
        if (e.isDirectory()) { if (!e.name.startsWith('.') && !(d === musicDir && MUSIC_SKIP.test(e.name))) await walk(path.join(d, e.name), depth + 1); }
        else if (AUDIO_EXT.has(path.extname(e.name).toLowerCase())) n++;
      }
    };
    await walk(dir, 0);
    out.push({ label, path: dir, count: n, music: dir === musicDir, watched: dir === musicDir ? crateCfg().watchMusic !== false : crateCfg().folders.some((f) => f.toLowerCase() === dir.toLowerCase()) });
  }
  return out;
}
let scanInfo = null; // last scan: { found, skipped, dirs, ms, running, error }
let libLoading = null;
async function loadLibrary(refresh) {
  if (libLoading) return libLoading; // two screens asking at once share one scan
  libLoading = loadLibraryNow(refresh).finally(() => { libLoading = null; });
  return libLoading;
}
async function loadLibraryNow(refresh) {
  let rb = { ok: false, source: 'none', tracks: [], playlists: [], history: [], colors: {} };
  const t0 = Date.now();
  const info = { found: 0, skipped: 0, dirs: 0, running: true };
  scanInfo = info;
  const watchM = crateCfg().watchMusic !== false;
  // rekordbox (via its reader) and the plain-folder scan run side by side: a slow or locked rekordbox must not hold the folders back
  const rbP = (async () => {
    if (!app.isPackaged && process.env.HS_NO_RB) rb.error = 'rekordbox off (HS_NO_RB)';
    else { try { rb = await rbLib.call('lib.load', { refresh: !!refresh }); } catch (e) { rb.error = e.message; } }
  })();
  const scanP = (async () => {
    try { return await scanFolders([...crateCfg().folders, ...(watchM ? [musicDir] : [])], new Set(), { files: crateCfg().files || [], info, onProgress: (p) => broadcast('lib-scan', { ...p, running: true }) }); }
    catch (e) { info.error = e.message; return []; }
  })();
  await Promise.all([rbP, scanP]);
  rb.tracks = rb.tracks || [];
  const known = new Set(rb.tracks.map((t) => (t.path || '').toLowerCase()));
  const extra = (await scanP).filter((t) => !known.has(t.path.toLowerCase()));
  info.running = false; info.ms = Date.now() - t0; info.found = extra.length;
  broadcast('lib-scan', { ...info });
  // songs that arrived in the last 30 days and haven't been analysed yet get their BPM / key in the background
  const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  queueAnalysis(extra.filter((t) => !t.bpm && t.added >= cutoff).slice(0, 300).map((t) => t.path));
  const tracks = [...rb.tracks, ...extra];
  lib.paths.clear(); lib.art.clear();
  for (const t of tracks) {
    // SoundCloud artwork stands in wherever rekordbox has none
    const m = sc.get(t.id);
    if (m && m.s !== 'none') { t.sc = m; if (!t.art) t.art = sc.artPath(t.id); }
    const mine = covers.mark(t.id); if (mine) { t.mine = mine; if (covers.art(t.id)) { t.art = covers.art(t.id); t.artV = mine.at; } }
    if (t.path) lib.paths.set(t.id, t.path);
    if (t.art) lib.art.set(t.id, t.art);
  }
  cratePrep.merge(tracks, prepKey);
  lib.tracks = tracks;
  lastPlaylists = rb.playlists || [];
  libRbReady = !!rb.ok || !/starting/i.test(rb.error || '');
  // new tracks get looked up on their own once you've fetched the library the first time
  if (crateCfg().scAuto && tracks.some((t) => t.exists && !sc.get(t.id))) setTimeout(() => sc.fetchAll(lib.tracks), 4000);
  return { ...rb, tracks, folders: crateCfg().folders, files: (crateCfg().files || []).length, music: watchM ? musicDir : null, scan: { ...info }, tagger: tagger.status(), sc: sc.status() };
}
async function serveFile(file, range) {
  const st = await fs.promises.stat(file);
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  let start = 0, end = st.size - 1, status = 200;
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m) {
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(+m[2], end); }
    else if (m[2]) start = Math.max(0, st.size - +m[2]);
    status = 206;
  }
  const headers = { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' };
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status, headers });
}

// ---------- VJ pictures: copies of your images, mixed into the visuals ----------
const vjImgDir = path.join(dataDir, 'vj-images');
const IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.jfif', '.webp', '.gif', '.bmp', '.avif', '.svg', '.ico']);
// what a picture really is, from its first bytes (a ".jpg" from a phone can be HEIC inside; the app's image engine can't read that)
function sniffImage(b) {
  if (!b || b.length < 12) return { error: b && b.length ? 'the file is too small to be a picture' : 'the file is empty (0 bytes)' };
  const a4 = b.toString('latin1', 0, 4), ft = b.toString('latin1', 4, 12);
  if (b[0] === 0x89 && a4.slice(1) === 'PNG') return { ext: '.png' };
  if (b[0] === 0xff && b[1] === 0xd8) return { ext: '.jpg' };
  if (a4 === 'GIF8') return { ext: '.gif' };
  if (a4 === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { ext: '.webp' };
  if (a4.slice(0, 2) === 'BM') return { ext: '.bmp' };
  if (ft.startsWith('ftyp')) {
    const brand = ft.slice(4, 8);
    if (brand === 'avif' || brand === 'avis') return { ext: '.avif' };
    return { error: 'this is a HEIC/HEIF photo (iPhone format), which HYPERSPACE cannot show. Save or export it as JPG or PNG first' };
  }
  if (a4 === 'II*\0' || a4 === 'MM\0*') return { error: 'TIFF pictures cannot be shown. Save or export it as PNG or JPG first' };
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return { ext: '.ico' };
  const head = b.toString('utf8', 0, Math.min(b.length, 600)).toLowerCase();
  if (head.includes('<svg')) return { ext: '.svg' };
  return { error: 'this does not look like a picture file (PNG, JPG, WebP, GIF, BMP, AVIF or SVG)' };
}
// copy picture bytes into the VJ pictures folder under a safe, unique name; { name } or { error }
function vjImgStore(origName, buf) {
  try {
    if (buf.length > 80 * 1024 * 1024) return { error: 'the file is bigger than 80 MB' };
    const sn = sniffImage(buf);
    if (sn.error) return { error: sn.error };
    fs.mkdirSync(vjImgDir, { recursive: true });
    let base = path.parse(String(origName || 'picture')).name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\-]+/g, ' ').trim().replace(/\s+/g, ' ').slice(0, 60) || 'picture';
    let name = base + sn.ext;
    for (let i = 2; fs.existsSync(path.join(vjImgDir, name)); i++) name = `${base} (${i})${sn.ext}`;
    fs.writeFileSync(path.join(vjImgDir, name), buf);
    return { name };
  } catch (e) { return { error: String((e && e.message) || e).slice(0, 160) }; }
}
function vjImages() {
  try { return fs.readdirSync(vjImgDir).filter((f) => IMG_EXT.has(path.extname(f).toLowerCase())).map((name) => ({ name })); } catch { return []; }
}

// ---------- API (shared by the window over IPC and phones over HTTP) ----------
const updater = new Updater();
updater.on('state', (st) => broadcast('update-state', st));
const deepScan = require('./deepscan').attach();
app.on('will-quit', () => deepScan.stop());
const api = {
  updateState: () => ({ ...updater.state, available: updater.available }),
  updateCheck: () => updater.check().then((st) => ({ ...st, available: updater.available })),
  updateInstall: () => updater.install().then((st) => ({ ...st, available: updater.available })),
  info: () => getStaticInfo(),
  perf: () => getPerf(),
  ...require('./opsinfo').attach({ hw }), // OPERATIONS: memory details, CPU facts, network (opsMem / opsCpu / opsNet)
  ...require('./display').attach({ readOnly: !!process.env.HS_SNAPSHOT }).api, // OPERATIONS > DISPLAY: screen brightness and the like (displayList / displaySet / displayOff)
  ...deepScan.api, // OPERATIONS > DEEP SCAN: RAM breakdown, graphics engines per app, CPU internals (deepScan / deepStatic)
  ...require('./ramwatch').api, // RAM warning toast on every screen (ramWatchGet / ramWatchSet / ramWatchTest)
  thermalHistory: (since = 0) => {
    if (!since) return thermal;
    let i = thermal.length;
    while (i > 0 && thermal[i - 1][0] > since) i--;
    return thermal.slice(i);
  },
  // RED PILL START (renderer/redpill.js, src/redpill.js): ONE read-only call, one reading per ask; the file is only loaded on first use
  rpProbe: (name) => { const rp = (api.rpProbe.rp ||= require('./redpill').attach({ packaged: app.isPackaged, staticInfo: getStaticInfo, gpuInfo: () => app.getGPUInfo('complete'), drives: sysfacts.drives, battery: sysfacts.battery, run: sysfacts.run, perf: getPerf, displays: () => screen.getAllDisplays() })); return rp.rpProbe(name); },
  procs: (opts) => getProcesses({ gpu: !!opts?.gpu }),
  hwState: () => getHwState(),
  setMic: async (on) => keepHw(await hw.setMic(on)),
  setCam: async (on, hard, softOnly) => keepHw(await hw.setCam(on, hard, softOnly)),
  kill: async (pid) => {
    // the core goes first: it refuses the processes Windows can't live without
    if (core.online) { try { await core.call('proc.kill', { pid }); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } }
    try { process.kill(pid); return { ok: true }; } catch (err) { return { ok: false, error: err.code || err.message }; }
  },
  // OPERATIONS > TOP APPS "close this app" (every process of the app). Asks nicely first: taskkill without /F sends the
  // app's windows the same close as their X button, so it can save. If some are still running after ~6 s (an app asking
  // "save changes?", or a helper with no window) it says so, and only force: true ends them, through kill() above (the
  // core's proc.kill, which refuses what Windows needs). Never HYPERSPACE itself, never the protected system processes.
  procClose: async (pids, opts = {}) => {
    const PROT = new Set(['system', 'idle', 'registry', 'smss', 'csrss', 'wininit', 'winlogon', 'services', 'lsass', 'lsaiso', 'svchost', 'dwm', 'fontdrvhost',
      'memory compression', 'msmpeng', 'sihost', 'hypercore', 'hyperspace', 'explorer', 'ctfmon', 'taskhostw', 'spoolsv', 'audiodg', 'searchhost',
      'startmenuexperiencehost', 'shellexperiencehost', 'textinputhost', 'runtimebroker', 'wudfhost', 'mpdefendercoreservice', 'securityhealthservice', 'lsm', 'conhost',
      'wmiprvse', 'dllhost', 'dashost', 'unsecapp', 'searchindexer', 'searchprotocolhost', 'searchfilterhost', 'smartscreen', 'sppsvc', 'wlanext', 'msdtc']);
    const want = [...new Set((Array.isArray(pids) ? pids : [pids]).map(Number).filter((p) => Number.isInteger(p) && p > 4))].slice(0, 64);
    if (!want.length) throw new Error('nothing to close');
    const mine = new Set([process.pid, ...app.getAppMetrics().map((m) => m.pid)]);
    if (core.status.pid) mine.add(core.status.pid);
    const names = new Map(((await getProcesses({})).list || []).map((p) => [p.pid, String(p.name || '').replace(/\.exe$/i, '')]));
    const alive = (p) => { try { process.kill(p, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
    for (const p of want) {
      const n = names.get(p) || '';
      if (mine.has(p)) throw new Error("that's HYPERSPACE itself");
      // not in the process list (list still loading, or a brand-new process): don't close what we can't name
      if (!n && alive(p)) throw new Error("couldn't tell which app that is: refresh the list and try again");
      if (PROT.has(n.toLowerCase())) throw new Error(`Windows needs ${n} running, so HYPERSPACE won't touch it`);
    }
    let left = want.filter(alive);
    if (!left.length) return { ok: true, left: 0 };
    if (opts.force) {
      const errs = [];
      for (const p of left) { const r = await api.kill(p); if (!r.ok) errs.push(r.error); }
      await new Promise((r) => setTimeout(r, 400));
      left = left.filter(alive);
      return left.length ? { ok: false, left: left.length, error: errs[0] || 'still running' } : { ok: true, left: 0, forced: true };
    }
    await new Promise((res) => require('child_process').execFile('taskkill', left.flatMap((p) => ['/PID', String(p)]), { windowsHide: true, timeout: 8000 }, () => res()));
    for (let i = 0; i < 24 && left.some(alive); i++) await new Promise((r) => setTimeout(r, 250));
    left = left.filter(alive);
    return { ok: !left.length, left: left.length };
  },
  reveal: async (pid) => {
    let p = null;
    if (core.online) { try { p = await core.call('proc.path', { pid }); } catch {} }
    if (!p) { const r = await hw.helper('path', String(Number(pid))); p = r.ok ? r.path : null; }
    if (p) { shell.showItemInFolder(p); return true; }
    return false;
  },
  core: (cmd, args) => core.call(cmd, args || {}),
  routeLog: () => routeLog.snapshot(safeDrawing ? 'safe' : renderGpu),
  coreStatus: async () => ({ ...core.status, silentAdmin: SILENT_ADMIN, task: await core.taskExists(), exe: fs.existsSync(coreExe), renderGpu: safeDrawing ? 'safe' : renderGpu, safeReason: safeInfo?.reason || null }),
  setRenderGpu: (v) => {
    config.renderGpu = ['integrated', 'nvidia', 'safe'].includes(v) ? v : 'integrated';
    if (v !== 'safe') try { fs.unlinkSync(safeFile); } catch {} // picking a card means: try the graphics card again now
    fs.mkdirSync(dataDir, { recursive: true });
    writeConfigNow();
    // GPU choice only applies at launch
    setTimeout(() => { app.relaunch({ args: [...process.argv.slice(1).filter((a) => a !== '--relaunched'), '--relaunched'] }); app.quit(); }, 300);
    return { restarting: true };
  },
  coreRestart: async (opts) => {
    config.core = { ...config.core, ...(opts || {}) };
    saveConfig();
    coreKeeper.reset();
    await core.restart(config.core);
    // asked for admin and Windows said no (or the prompt was closed): don't ask again at every launch
    if (opts?.elevate && !core.status.elevated) { config.core = { ...config.core, elevate: false }; saveConfig(); }
    return api.coreStatus();
  },
  coreTask: async (action) => {
    if (action === 'install' && !SILENT_ADMIN) throw new Error('this version always asks Windows for admin');
    let ok;
    if (core.online && core.status.elevated) {
      // the core already has admin: no prompt needed
      try { await core.call(action === 'install' ? 'task.install' : 'task.remove', { conn: core.connFile, app: process.execPath }); ok = true; } catch { ok = false; }
    } else ok = action === 'install' ? await core.installTask(process.execPath) : await core.removeTask();
    config.core.useTask = action === 'install' && ok;
    saveConfig();
    return { ok, ...(await api.coreStatus()) };
  },
  config: () => config,
  setConfig: async (patch) => {
    if (patch && 'claudeBridge' in patch) { patch = { ...patch }; delete patch.claudeBridge; } // only CLAUDE BRIDGE's own card
    if (patch?.remote && typeof patch.remote === 'object') { // only PHONE LINK's own switches (phoneMouseSet / phoneScreenSet: never while a phone is connected)
      const { mouse: _m, mouseAdmin: _a, screen: _s, keys: _k, ...rest } = patch.remote; patch = { ...patch, remote: rest };
    }
    for (const [k, v] of Object.entries(patch || {})) {
      config[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...(config[k] || {}), ...v } : v;
    }
    saveConfig();
    broadcast('config', config);
    if ('remote' in patch) await applyRemote();
    return config;
  },
  // ---- NOTES ----
  notesState: () => notesState(),
  notesCreate: async (password, mirrors) => {
    if (Array.isArray(mirrors)) { config.notes.mirrors = notes.mirrors = mirrors.filter(Boolean); saveConfig(); }
    const r = await notes.create(password);
    broadcast('notes-state', notesState());
    return r;
  },
  notesUnlock: async (secret, recovery) => {
    // a laptop with no vault yet but a copy on the SSD: bring the copy over first
    if (!notes.exists()) await notes.syncAll().catch(() => {});
    const r = await notes.unlock(secret, { recovery: !!recovery });
    broadcast('notes-state', notesState());
    // tidy-up and copying happen after the unlock answers, so the password box never waits for them
    notes.relaxImported().then((n) => { if (n) broadcast('notes-state', { ...notesState(), count: -1 }); }).catch(() => {});
    notes.syncAll().catch(() => {});
    return r;
  },
  notesLock: () => { notes.lock('locked'); return notesState(); }, // the journal only
  notesPassword: async (oldPw, newPw) => {
    try { await notes.unwrap(notes.readMeta().pw, String(oldPw)); } catch { throw new Error('the current password is wrong'); }
    await notes.setPassword(newPw);
    return true;
  },
  notesNewRecovery: (password) => notes.newRecoveryKey(password), // own pages only: never add this to the phone's list
  notesList: () => notes.list(),
  notesSearch: (q) => { const w = String(q || '').toLowerCase().split(/\s+/).filter(Boolean); return [...notes.notes.values()].filter((n) => !n.deleted && w.every((x) => `${n.title} ${n.body} ${n.notebook} ${n.section}`.toLowerCase().includes(x))).map((n) => n.id); },
  notesGet: (i) => notes.get(i),
  notesSave: (n) => notes.save(n),
  notesDelete: (i, forever) => notes.remove(i, !!forever),
  // (the other windows showing a changed page reload it, so their older copy is not saved back over it)
  notesMerge: async (from, into) => { const r = await notes.mergePages(String(from), String(into)); broadcast('notes-remote-edit', { id: r.id }); notes.syncAll().catch(() => {}); return r; },
  notesMergeBook: async (from, into) => { const r = await notes.mergeNotebooks(from, into); for (const id of r.ids) broadcast('notes-remote-edit', { id }); notes.syncAll().catch(() => {}); return r; },
  notesRestore: async (i) => { const n = notes.get(i); if (n) await notes.save({ ...n, deleted: false }); return true; },
  notesBlob: async (bid) => { const b = await notes.getBlob(bid); return `data:${b.mime};base64,${b.data.toString('base64')}`; },
  notesPicture: async (dataUrl, journal) => {
    const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(String(dataUrl || ''));
    if (!m || !m[1].startsWith('image/')) throw new Error('not a picture');
    return notes.putBlob(Buffer.from(m[2], 'base64'), m[1], !!journal);
  },
  // any file dropped or picked on a page (PDF, Word, audio, zip…): encrypted like the pictures
  notesAttach: async (name, bytes, journal) => {
    const buf = Buffer.from(bytes || []);
    if (!buf.length) throw new Error('that file is empty');
    if (buf.length > NOTE_FILE_MAX) throw new Error(`files up to ${NOTE_FILE_MAX / 1048576} MB`);
    return notes.putBlob(buf, mimeOfName(String(name || '')), !!journal);
  },
  notesSaveBlob: async (bid, name) => {
    const b = await notes.getBlob(bid);
    const r = await dialog.showSaveDialog(win, { defaultPath: blobFileName(bid, name, b.mime) });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, b.data);
    return true;
  },
  // opens a file in its own app (Word, a PDF reader…) from a temporary unencrypted copy, deleted when the journal
  // locks and when HYPERSPACE closes
  notesOpenBlob: async (bid, name) => {
    // OPEN hands the file to Windows, so a program or script would just run: those can only be saved, never opened
    if (isRunnableName(name)) throw new Error('programs and scripts can only be saved, not opened from a note');
    const b = await notes.getBlob(bid);
    const fname = blobFileName(bid, name, b.mime);
    if (isRunnableName(fname)) throw new Error('programs and scripts can only be saved, not opened from a note'); // (the name Windows will see)
    const dir = path.join(NOTE_OPEN_DIR, crypto.randomBytes(6).toString('hex'));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, fname);
    fs.writeFileSync(file, b.data);
    markFromOutside(file);
    const err = await shell.openPath(file);
    if (err) throw new Error(err);
    return true;
  },
  notesHistory: (i) => notes.history(i),
  notesVersion: (i, at) => notes.version(i, at),
  notesImport: () => importOneNote(),
  notesImportFolder: async (dir) => {
    let root = dir;
    if (!root) {
      const guess = path.join(app.getPath('documents'), 'OneNote Notes');
      const r = await dialog.showOpenDialog(win, { title: 'Choose the folder of exported OneNote notebooks', defaultPath: fs.existsSync(guess) ? guess : app.getPath('documents'), properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      root = r.filePaths[0];
    }
    return importFolder(root);
  },
  notesExportFolderGuess: () => { const g = path.join(app.getPath('documents'), 'OneNote Notes'); return fs.existsSync(g) ? g : null; },
  notesSyncNow: () => notes.syncAll(),
  notesDrives: () => driveList(),
  // START HYPERSPACE WHEN I SIGN IN: off unless the user flips the switch (Settings > GENERAL > STARTUP).
  // Only an installed copy ever registers itself; dev and test runs never touch the Windows startup list.
  startupGet: () => ({ on: !!config.startup?.onSignIn, available: app.isPackaged && !process.env.HS_SNAPSHOT && !process.env.CLAUDECODE }),
  startupSet: (on) => {
    if (!app.isPackaged || process.env.HS_SNAPSHOT || process.env.CLAUDECODE) throw new Error('only the installed app can start with Windows');
    config.startup = { ...(config.startup || {}), onSignIn: !!on };
    saveConfig();
    applyStartup();
    return api.startupGet();
  },
  notesMirrors: (list) => {
    config.notes.mirrors = notes.mirrors = (list || []).map(String).filter(Boolean);
    saveConfig();
    notes.syncAll().catch(() => {});
    return notesState();
  },
  notesAutoLock: (min) => { config.notes.autoLockMin = notes.autoLockMin = Math.max(0, Math.min(240, +min || 0)); saveConfig(); return notesState(); },
  // ---- TO-DO + quests ----
  todoGet: () => { try { return JSON.parse(fs.readFileSync(TODO_FILE, 'utf8')); } catch { return null; } },
  // for the TO-DO quests' "SPOTTED" hints: is it on this computer? (only yes/no ever leaves here)
  todoDetect: () => {
    const L = process.env.LOCALAPPDATA || '', P = process.env.ProgramFiles || 'C:\\Program Files', P86 = process.env['ProgramFiles(x86)'] || '';
    const any = (...ps) => ps.some((p) => { try { return !!p && fs.existsSync(p); } catch { return false; } });
    const brave = (base) => path.join(base, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe');
    return {
      brave: any(brave(L), brave(P), brave(P86)),
      protonvpn: any(path.join(P, 'Proton', 'VPN'), path.join(P86, 'Proton', 'VPN')),
      signal: any(path.join(L, 'Programs', 'signal-desktop', 'Signal.exe')),
      fromonedrive: any(path.join(app.getPath('documents'), 'From OneDrive')),
      searxng: any(path.join(app.getPath('desktop'), 'searxng-master')),
    };
  },
  todoSave: (s) => { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(TODO_FILE, JSON.stringify(s, null, 1)); tellModules('todo-changed'); return true; }, // (the page saves its own ticks with this and tells no window)
  // CLAUDE tab tools (renderer/claude-tools-lists.js): save, then tell the LISTS tab and dock to reload
  todoSaveNotify: (s) => { if (!s || typeof s !== 'object' || !Array.isArray(s.tasks) || (s.daily != null && !Array.isArray(s.daily)) || s.tasks.some((t) => !t || typeof t !== 'object' || !t.id)) throw new Error('bad to-do data'); api.todoSave(s); broadcast('todo-changed', { from: 'claude' }); return true; },
  ...listsBackup.api, // SETTINGS > BACKUP HEALTH: listsCopies, listsRestore
  ...calendar.api, // NOTES > CALENDAR: calGet, calOps, calImport, calExport
  // side dock LISTS / DAILY: change todo.json here, then tell the LISTS tab (and phones) to reload it, so a later save
  // there can't undo the dock's tick. kind 'task' (tick off a to-do) or 'daily' (today's tick on a daily item).
  todoDockTick: (kind, id, on) => {
    const s = api.todoGet() || {}, day = phoneDay();
    if (kind === 'task') { const t = (s.tasks || []).find((x) => x && x.id === id); if (!t) throw new Error('that item is gone'); t.done = !!on; t.doneAt = Date.now(); }
    else if (kind === 'daily') { const d = (s.daily || []).find((x) => x && x.id === id); if (!d) throw new Error('that item is gone'); d.days = (Array.isArray(d.days) ? d.days : []).filter((x) => x !== day); if (on) d.days = [...d.days, day].slice(-400); }
    else throw new Error('unknown list');
    api.todoSave(s); broadcast('todo-changed', { from: 'dock' });
    return s;
  },
  todoDockAdd: (text) => {
    const t = String(text || '').trim().slice(0, 300);
    if (!t) throw new Error('empty item');
    const s = api.todoGet() || {};
    if (!Array.isArray(s.tasks)) s.tasks = [];
    s.tasks.push({ id: Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), text: t, done: false, at: Date.now(), by: 'me', cat: 'general', star: false });
    api.todoSave(s); broadcast('todo-changed', { from: 'dock' });
    return s;
  },
  liteGet: () => liteState(),
  // into or out of LITE: the parts it leaves out only start (or stop) with a fresh launch
  liteRestart: () => {
    if (!app.isPackaged && process.env.HS_SNAPSHOT) return { restarting: false }; // dev checks never relaunch
    writeConfigNow();
    setTimeout(() => { app.relaunch({ args: [...process.argv.slice(1).filter((a) => a !== '--relaunched'), '--relaunched'] }); app.quit(); }, 300);
    return { restarting: true };
  },
  liteSet: (patch = {}) => {
    const keys = Object.keys(LITE_DEFAULTS);
    if (patch.mode) patch = { ...patch, mode: LITE_OLD[patch.mode] || patch.mode };
    const clean = Object.fromEntries(Object.entries(patch).filter(([k, v]) => keys.includes(k) && (k === 'mode' ? ['auto', 'extra', 'normal', 'lite'].includes(v) : Number.isFinite(+v))).map(([k, v]) => [k, k === 'mode' ? v : +v]));
    config.lite = patch.reset ? {} : { ...(config.lite || {}), ...clean };
    saveConfig();
    const c = liteCfg();
    if (liteBoot) setLite(true, 'switched on');
    else if (c.mode !== 'auto') setLite(lookOff(c.mode), lookOff(c.mode) ? 'switched on' : null);
    else if (softDrawing()) setLite(true, SOFT_WHY);
    else if (lite.why === 'switched on') setLite(false, null); // back to AUTO: start from full looks and let it decide
    broadcast('lite', liteState());
    return liteState();
  },
  remoteInfo: async () => {
    if (network === null) await watchNetwork(true).catch(() => {}); // (with the link off, the network is only looked up here)
    const urls = remote.running ? remote.urls() : [];
    let qr = null;
    if (urls[0]) qr = await require('qrcode').toDataURL(urls[0].url, { margin: 1, width: 280, color: { dark: '#00ff6e', light: '#000400' } });
    // AWAY FROM HOME over Tailscale (see src/remote.js): its own QR code, or a setup hint when Tailscale isn't on
    const awayReady = true; // (over Tailscale no certificate is needed: see src/remote.js)
    // The QR codes never wait on slow checks: the Tailscale name and the firewall look both run PowerShell or the
    // Tailscale app, and when Windows' PowerShell hangs (it did, 2026-11-21) the PHONE LINK window showed no code at
    // all. Each gets 1.5 s; after that the last answer is used and the check finishes in the background.
    const quick = (p, fallback) => Promise.race([p.catch(() => fallback), new Promise((r) => setTimeout(() => r(fallback), 1500))]);
    if (remote.running) remote.tailName = await quick(tailName(), remote.tailName || null);
    // HTTPS was just switched on in the Tailscale account: restart the link once so the anywhere address appears
    // (linkFresh restarts only once the certificate is in hand, and shares one run with PHONE LINK's own call)
    if (remote.running && tsCertOk && tsFull && remote.tailHost !== tsFull && !linkFreshRun && Date.now() - tailRetryAt > 120e3) {
      tailRetryAt = Date.now();
      linkFresh().catch(() => {});
    }
    const awayUrl = remote.running ? remote.awayUrl() : null;
    const awayQr = awayUrl ? await require('qrcode').toDataURL(awayUrl, { margin: 1, width: 220, color: { dark: '#00ff6e', light: '#000400' } }) : null;
    return {
      tailscale: require('./remote').tailscaleAddresses()[0]?.address || null, awayUrl, awayQr, awayReady,
      // ANYWHERE: the code above is the secure Tailscale address (the phone app then works with the laptop off)
      anywhere: !!remote.tailHost, anywhereHost: remote.tailHost || null, tsHttps: tsCertOk, checking: !!linkFreshRun,
      firewall: awayUrl ? await quick(tailscaleFirewall(), tsFw || null) : null,
      enabled: config.remote.enabled, running: remote.running, port: config.remote.port, urls, qr, clients: remote.clients.size, secureUrl: remote.secureUrl(),
      encrypted: !!remote.secure, network, paused: linkPaused(), trusted: config.remote.trusted || [],
      devices: (config.remote.devices || []).filter((d) => !isLoopbackIp(d.ip)).sort((a, b) => b.last - a.last).slice(0, 6),
    };
  },
  // PHONE LINK opened: the fresh Tailscale look + certificate pickup above, then the info as it is now
  remoteFresh: async () => { const r = await linkFresh().catch(() => ({})); return { ...(await api.remoteInfo()), fresh: r }; },
  // PHONE LINK > LET TAILSCALE THROUGH: one firewall rule (see TS_RULE), after Windows' admin prompt
  remoteFirewall: async () => {
    const port = Number(config.remote.port) || 7777;
    if (!Number.isInteger(port) || port < 1024 || port > 65534) throw new Error('the phone link port looks wrong');
    const exe = process.execPath.replace(/'/g, "''");
    const inner = `Remove-NetFirewallRule -DisplayName '${TS_RULE}' -ErrorAction SilentlyContinue; New-NetFirewallRule -DisplayName '${TS_RULE}' -Description 'Lets your own Tailscale devices reach the HYPERSPACE phone remote. Added from PHONE LINK.' -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${port},${port + 1} -RemoteAddress 100.64.0.0/10 -Program '${exe}' -Profile Any | Out-Null`;
    const enc = Buffer.from(inner, 'utf16le').toString('base64');
    const r = await psRun(`Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${enc}'`, 180000);
    const s = await tailscaleFirewall(true);
    return { ...s, ok: s.rule, cancelled: !r.ok && !s.rule };
  },
  // PHONE LINK > TURN ON AWAY MODE: an authority whose fence also takes in Tailscale addresses (the phone installs
  // it once), then the firewall rule if it's missing (Windows asks for admin)
  remoteAway: async () => {
    if (!require('./remote').tailscaleAddresses().length) throw new Error('Tailscale isn\'t running on this laptop');
    let r = { ok: true };
    if (!certMeta()?.caTailnet) r = await applyRemote({ newCa: true });
    const fw = (await tailscaleFirewall(true)).rule ? { ok: true } : await api.remoteFirewall();
    return { ...(await api.remoteInfo()), error: r.ok ? null : r.error, firewallOk: !!fw.ok };
  },
  remoteSet: async ({ enabled, regenerate, trust, untrust } = {}) => {
    // a new key unpairs every phone, so the list of paired devices starts over too
    if (regenerate) { config.remote.key = crypto.randomBytes(18).toString('base64url'); config.remote.devices = []; remote.seen.clear(); remote.forgetAllPhones(); }
    if (enabled != null) config.remote.enabled = !!enabled;
    if (trust && network) config.remote.trusted = [...new Set([...(config.remote.trusted || []), network])];
    if (untrust) config.remote.trusted = (config.remote.trusted || []).filter((n) => n !== untrust);
    saveConfig();
    const r = await applyRemote();
    return { ...(await api.remoteInfo()), error: r.ok ? null : r.error };
  },
  vjDisplays: () => screen.getAllDisplays().map((d, i) => ({
    id: d.id, label: `${i + 1}: ${d.size.width}×${d.size.height}${d.internal ? ' (laptop)' : ''}`, primary: d.id === screen.getPrimaryDisplay().id,
  })),
  vjOut: (displayId) => openVjOut(displayId),
  spoutGet: () => spoutStatus(),
  spoutSet: (patch) => {
    config.spout = { ...spoutCfg(), ...(patch || {}) };
    if (config.spout.name) config.spout.name = String(config.spout.name).replace(/[^\w .\-]/g, '').slice(0, 60) || 'HYPERSPACE';
    saveConfig();
    stopSpout();
    setTimeout(spoutTick, 400);
    return { ...spoutStatus(), running: false };
  },
  spoutInfo: () => ({ port: spout.port, token: spout.token }),
  // custom shortcuts can open an app, file, folder or URL, but only ones saved as a shortcut
  openTarget: async (target) => {
    const saved = (config.shortcuts?.custom || []).some((s) => s.open === target);
    if (!saved) throw new Error('only saved shortcuts can be opened');
    if (/^https?:\/\//i.test(target)) { await shell.openExternal(target); return true; }
    const err = await shell.openPath(target);
    if (err) throw new Error(err);
    return true;
  },
  routerGet: () => ({ ...router.status(), cfg: router.cfg, downloads: app.getPath('downloads'), base: router.base }),
  routerSet: (patch) => {
    config.router = { ...router.cfg, ...(patch || {}), pipeline: config.router?.pipeline };
    saveConfig();
    router.configure(config.router);
    return api.routerGet();
  },
  routerPickFolder: async (title) => {
    const r = await dialog.showOpenDialog(win, { title: title || 'Choose a folder', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  },
  routerUndo: (id) => router.undo(id),
  // pipeGet / pipeSet / pipeOpenFinal / pipeConvertWaiting / pipeCancel: in the VIDEO module (modules/video/main.js)
  ffmpegGet: () => ffmpeg.status(), // the one ffmpeg (src/ffmpeg.js), also ctx.shared.ffmpeg
  usbTree: async () => { const t = await usbTree(coreExe); try { t.newDevices = usbHist.record(t); } catch {} return t; },
  usbHistory: () => usbHist.list(),
  // your own names for the sockets ("LEFT FRONT"): portNames() reads, portNames({ id, name }) sets
  portNames: (set) => {
    if (set && typeof set.id === 'string') {
      const names = { ...(config.ports?.names || {}) };
      const name = String(set.name || '').slice(0, 24).trim();
      if (name) names[set.id.slice(0, 40)] = name; else delete names[set.id];
      config.ports = { ...(config.ports || {}), names };
      saveConfig();
    }
    return config.ports?.names || {};
  },
  taggerGet: () => tagger.status(),
  taggerSet: (patch) => {
    config.tagger = { ...tagger.cfg, ...(patch || {}) };
    delete config.tagger.rules;
    saveConfig();
    tagger.configure(config.tagger);
    return tagger.status();
  },
  taggerUndo: async (id) => { const e = await tagger.undo(id); musicChanged(); return e; },
  routerRunNow: () => router.runNow(),
  routerTest: (name) => router.test(name),
  routerReveal: (id) => {
    const e = router.log.find((x) => x.id === id);
    if (e) shell.showItemInFolder(e.undone ? e.from : e.to);
    else if (moduleShared.videoPipe?.reveal(id)) return true; // a finished HAP conversion (VIDEO module)
    return !!e;
  },
  audioLease: (id, on, source) => {
    if (on) leases.set(String(id), Date.now() + (String(id).startsWith('phone') ? 15000 : 1e12));
    else leases.delete(String(id));
    if (source && !String(id).startsWith('phone')) audioSource = source; // (a phone's own saved source must not switch the laptop's capture)
    return updateCapture();
  },
  audioStatus: () => audioStatus(),
  audioRetry: () => updateCapture(true, true).then(() => audioStatus()),
  wallGet: () => wallStatus(),
  wallSet: (patch) => {
    const before = wallCfg();
    const wasOn = !!config.wallpaper?.enabled;
    patch = patch || {};
    if (patch.per) { // only keep real overrides
      const per = {};
      for (const [id, o] of Object.entries(patch.per)) { const k = Object.fromEntries(Object.entries(o || {}).filter(([kk, v]) => WALL_EFF_KEYS.includes(kk) && v !== '' && v != null)); if (Object.keys(k).length) per[id] = k; }
      patch = { ...patch, per };
    }
    config.wallpaper = { ...before, ...patch };
    delete config.wallpaper.targets;
    saveConfig();
    const after = wallCfg();
    const rebuild = before.enabled !== after.enabled || before.sameOnAll !== after.sameOnAll || before.targets.join() !== after.targets.join();
    if (rebuild) { stopWall(); setTimeout(startWall, 300); }
    else { checkCovered(); broadcast('wallpaper', wallStatus()); } // sliders apply live, no restart
    return { ...wallStatus(), live: rebuild ? 0 : wallStatus().live, restartHint: !wasOn && config.wallpaper.enabled };
  },
  wallPreview: (id) => wallPreview(id),
  regGet: () => regStatus(),
  regSet: (patch) => regSet(patch),
  regHealthRun: () => regHealthRun(),
  keyGet: () => keyStatus(),
  keySet: async (patch) => {
    config.nsKey = { ...nsCfg(), ...(patch || {}) };
    saveConfig();
    return applyKeyAgent(true);
  },
  // open NitroSense on purpose: the helper's --open-nitrosense mode lets it stay open, then launches it
  keyOpenNitro: () => {
    if (!fs.existsSync(coreExe)) return false;
    const env = { ...process.env }; delete env.CLAUDECODE; delete env.CLAUDE_CODE_ENTRYPOINT;
    spawn(coreExe, ['--open-nitrosense'], { detached: true, windowsHide: true, stdio: 'ignore', env }).on('error', () => {}).unref();
    return true;
  },
  libLoad: (refresh) => loadLibrary(refresh),
  // the phone's MUSIC tab: the library without the per-track cue lists (much less to send over Wi-Fi)
  libLite: async () => {
    const L = lib.tracks.length ? { tracks: lib.tracks, playlists: lastPlaylists } : await loadLibrary(false);
    return { tracks: L.tracks.filter((t) => t.exists).map((t) => ({ id: t.id, title: t.title, artist: t.artist, bpm: t.bpm, key: t.key, len: t.len, genre: t.genre, art: !!t.art, rating: t.rating, added: t.added, ...(t.stars || t.tags?.length || t.note ? { stars: t.stars || 0, tags: t.tags || [], note: t.note || '' } : {}) })),
      prepTags: cratePrep.tags(),
      playlists: (L.playlists || []).map((p) => ({ id: p.id, name: p.name, parent: p.parent, kind: p.kind, tracks: p.tracks })) };
  },
  // SET PREP from the laptop or the phone: one track's stars / tags / note (at: when it was changed, for the phone outbox)
  cratePrepSet: async (id, patch, at) => {
    // only tracks that are really in the library (loaded first if it isn't yet)
    if (!lib.tracks.length) await loadLibrary(false).catch(() => {});
    const t = lib.tracks.find((x) => x.id === String(id));
    // (rekordbox not read yet, e.g. HyperCore still starting: try again later rather than say no for good)
    if (!t) throw new Error(libRbReady ? 'that track is gone from the library' : 'the music library is still loading on the laptop');
    const r = cratePrep.set(id, patch, at, t ? prepKey(t) : undefined);
    if (t) { t.stars = r.stars; t.tags = r.tags; t.note = r.note; }
    broadcast('crate-prep', { id: String(id), ...r });
    return { id: String(id), ...r, prepTags: cratePrep.tags() };
  },
  libWave: (id, cols) => (String(id).startsWith('f') ? { ok: false, error: 'not analysed in rekordbox' } : rbLib.call('lib.wave', { id: String(id), cols: Math.min(80000, cols || 1600) })),
  libAddFolder: async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Add a music folder to CRATE', properties: ['openDirectory'] });
    if (r.canceled) return crateCfg().folders;
    config.crate = { ...crateCfg(), folders: [...new Set([...crateCfg().folders, r.filePaths[0]])] };
    saveConfig();
    return config.crate.folders;
  },
  // SCAN MY MUSIC: turn the Music-folder watch on, add every other place that really holds songs, then rescan
  libScanMine: async () => {
    const found = await discoverMusic();
    const c = crateCfg();
    const musicN = (found.find((d) => d.music) || {}).count || 0; // Downloads only counts when the Music folder itself is empty (otherwise the tagger moves finished songs into Music)
    const add = found.filter((d) => !d.music && d.count > 0 && !/rekordbox/i.test(d.label) && (d.label !== 'Downloads' || !musicN)).map((d) => d.path);
    config.crate = { ...c, watchMusic: true, folders: [...new Set([...c.folders, ...add])] };
    saveConfig(); watchMusic();
    const L = await loadLibrary(true);
    return { ok: true, found, count: L.tracks.filter((t) => t.exists).length, scan: L.scan, folders: crateCfg().folders };
  },
  libDiscover: () => discoverMusic(),
  libScanState: () => scanInfo,
  // ADD FOLDER…: one or several folders at once
  libAddFolders: async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Add music folders to CRATE', properties: ['openDirectory', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return crateCfg().folders;
    config.crate = { ...crateCfg(), folders: [...new Set([...crateCfg().folders, ...r.filePaths])] };
    saveConfig();
    return config.crate.folders;
  },
  // ADD FILES…: single song files (kept as a list and scanned together with the folders)
  libAddFiles: async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Add song files to CRATE', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: [...AUDIO_EXT].map((x) => x.slice(1)) }] });
    if (r.canceled || !r.filePaths.length) return { added: 0 };
    return api.libDropPaths(r.filePaths);
  },
  // dropped from Explorer: folders join the scanned folders, song files join the file list
  libDropPaths: async (paths) => {
    const folders = [], files = [];
    for (const p of (Array.isArray(paths) ? paths : []).slice(0, 5000)) {
      try { const st = await fs.promises.stat(String(p)); if (st.isDirectory()) folders.push(String(p)); else if (AUDIO_EXT.has(path.extname(String(p)).toLowerCase())) files.push(String(p)); } catch {}
    }
    const c = crateCfg();
    config.crate = { ...c, folders: [...new Set([...c.folders, ...folders])], files: [...new Set([...(c.files || []), ...files])] };
    saveConfig();
    return { added: folders.length + files.length, folders: folders.length, files: files.length };
  },
  libRemoveFile: (f) => { config.crate = { ...crateCfg(), files: (crateCfg().files || []).filter((x) => x !== f) }; saveConfig(); return true; },
  libRemoveFolder: (dir) => {
    config.crate = { ...crateCfg(), folders: crateCfg().folders.filter((f) => f !== dir) };
    saveConfig();
    return config.crate.folders;
  },
  libReveal: (id) => { const p = lib.paths.get(String(id)); if (p) shell.showItemInFolder(p); return !!p; },
  libPlayed: (id) => {
    const c = crateCfg();
    const plays = { ...c.plays, [id]: (c.plays[id] || 0) + 1 };
    config.crate = { ...c, plays, recent: [String(id), ...c.recent.filter((x) => x !== String(id))].slice(0, 100) };
    saveConfig();
    return { plays: plays[id] };
  },
  crateState: () => crateCfg(),
  libFeatures: () => (rbLib.available ? rbLib.call('lib.features', {}) : {}),
  // ⚑ SET DROP: which = 1 | 2, ms = where (0 forgets it); the drop finder retrains on every mark
  libDropFix: (id, which, ms) => rbLib.call('lib.dropFix', { id: String(id), which: which === 2 ? 2 : 1, ms: Math.max(0, Math.round(ms || 0)) }),
  scStatus: () => sc.status(),
  scFetch: (opts) => {
    if (!lib.tracks.length) throw new Error('open CRATE first so the library is loaded');
    config.crate = { ...crateCfg(), scAuto: true };
    saveConfig();
    return sc.fetchAll(lib.tracks, opts || {});
  },
  // stopping also stops the automatic lookups until you press fetch again
  scStop: () => { config.crate = { ...crateCfg(), scAuto: false }; saveConfig(); return sc.stop(); },
  scSetUrl: async (id, url) => {
    const t = lib.tracks.find((x) => x.id === id);
    if (!t) throw new Error('track not found');
    const m = await sc.setUrl(t, String(url).trim());
    if (sc.artPath(id)) lib.art.set(id, sc.artPath(id));
    embedArt(id, true); // a re-link may swap a cover HYPERSPACE put in earlier, never one that came with the file
    return m;
  },
  scClear: (id) => { sc.clear(id); return null; },
  scEmbedGet: () => crateCfg().scEmbed !== false, // on unless switched off
  scEmbedSet: (on) => { config.crate = { ...crateCfg(), scEmbed: !!on }; saveConfig(); return !!on; },
  assistKeyGet: () => ({ ...assistKey }),
  assistKeySet: (accel) => { accel = String(accel == null ? '' : accel).trim().slice(0, 40); if (/[^\w+ ]/.test(accel)) throw new Error('use letters, digits and +, like CommandOrControl+Space'); config.assistHotkey = accel; saveConfig(); return assistKeyApply(); },
  dockGet: () => dock.status(),
  dockSet: (patch) => { const s = dock.set(patch); if (s.enabled) vpn.start(); return s; },
  dockMouse: (open) => { dock.mouse(open); return true; },
  dockDrag: (phase) => (phase === 'start' ? (dock.dragStart(), true) : dock.dragEnd()),
  dockLayer: () => dock.toggleLayer(),
  dockTyping: (on) => dock.typing(on),
  dockData: (key, value) => {
    dockSend('dock-data', { key, value });
    if (key === 'crate') { crateNow = value; remote.broadcast('crate-now', value); } // phones see the laptop's player too
    return true;
  },
  dockCmd: (key, action, arg) => { if (win && !win.isDestroyed()) win.webContents.send('ev', 'dock-cmd', { key, action, arg }); return true; },
  // the phone driving CRATE on the laptop: toggle / next / prev / seek (s) / play ({ id, ids })
  crateRemote: (action, arg) => { if (win && !win.isDestroyed()) win.webContents.send('ev', 'dock-cmd', { key: 'crate', action, arg }); return true; },
  crateNow: () => crateNow,
  dockSummon: () => { summon(false); return true; },
  // note-usage log shared by the notes page and the dock window (their localStorage is separate): { noteId: [timestamps, last 36 h] }
  notesUse: (id) => {
    if (typeof id !== 'string' || !id || id.length > 80) return false;
    const u = (config.notesUse && typeof config.notesUse === 'object') ? config.notesUse : (config.notesUse = {}), now = Date.now(), cut = now - 36 * 36e5;
    for (const k of Object.keys(u)) { u[k] = (Array.isArray(u[k]) ? u[k] : []).filter((t) => t > cut); if (!u[k].length) delete u[k]; }
    (u[id] ||= []).push(now); saveConfig(); return true;
  },
  notesUseList: () => { const u = (config.notesUse && typeof config.notesUse === 'object') ? config.notesUse : {}, cut = Date.now() - 36 * 36e5, o = {}; for (const k of Object.keys(u)) { const a = (Array.isArray(u[k]) ? u[k] : []).filter((t) => t > cut); if (a.length) o[k] = a; } return o; },
  // a LISTS reminder while HYPERSPACE is in the background: a silent Windows notification; clicking it opens that to-do
  todoRemind: (text, id) => osNotify({ title: 'HYPERSPACE · due now', body: String(text || ''), view: 'todo', item: id }),
  dockOpenView: (v) => { if (win && !win.isDestroyed()) win.webContents.send('ev', 'open-view', String(v)); return true; },
  vpnStatus: () => { vpn.start(); return vpn.state; },
  vpnOpen: (provider) => vpnOpen(provider),
  vpnWgInfo: async () => { const i = wgInfo(); let state = null; if (i.installed && i.profile && core.online) state = (await core.call('vpn.wg', { action: 'status', name: i.profile.name }).catch(() => null))?.state || null; return { installed: i.installed, profile: i.profile, state }; },
  vpnWgImport: (file) => wgImport(file),
  vpnToggle: (on) => vpnToggle(on),
  vpnWgUp: () => wgSwitch(true),
  vpnWgDown: () => wgSwitch(false),
  scOpen: (url) => (/^https:\/\/([\w-]+\.)?soundcloud\.com\//i.test(url) || /^https?:\/\//i.test(url) ? shell.openExternal(url) : null),
  // task manager extras: restart = end it, then start the same program again (as you, never as admin)
  procRestart: async (pid, pids) => {
    let file = null;
    if (core.online) { try { file = (await core.call('proc.info', { pid })).path; } catch {} }
    if (!file) throw new Error("can't see where that program lives");
    for (const p of pids || [pid]) {
      if (core.online) await core.call('proc.kill', { pid: p }); // throws for processes Windows needs
      else try { process.kill(p); } catch {}
    }
    await new Promise((r) => setTimeout(r, 900));
    const err = await shell.openPath(file);
    if (err) throw new Error(err);
    return true;
  },
  procSearch: (name) => shell.openExternal(`https://duckduckgo.com/?q=${encodeURIComponent(`${String(name).replace(/\.exe$/i, '')}.exe process`)}`),
  runTask: (cmd) => {
    const c = String(cmd || '').trim();
    if (!c) throw new Error('nothing to run');
    if (/^https?:\/\//i.test(c)) return shell.openExternal(c);
    // the same as Win+R: Windows finds the program, runs it as you
    spawn('cmd.exe', ['/d', '/s', '/c', `start "" ${c}`], { detached: true, windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore' }).on('error', () => {}).unref();
    return true;
  },
  appInfo: () => ({ version: app.getVersion(), dataDir, logDir: path.join(process.env.LOCALAPPDATA || dataDir, 'HYPERSPACE'), electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node }),
  openDir: (which) => shell.openPath(which === 'logs' ? path.join(process.env.LOCALAPPDATA || dataDir, 'HYPERSPACE') : dataDir),
  vjImages: () => vjImages(),
  vjImageAdd: async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Add pictures to VISUALS', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Pictures', extensions: [...IMG_EXT].map((e) => e.slice(1)) }, { name: 'All files', extensions: ['*'] }] });
    const out = { added: [], errors: [] };
    if (!r.canceled) {
      for (const f of r.filePaths) {
        try { const x = vjImgStore(path.basename(f), fs.readFileSync(f)); if (x.name) out.added.push(x.name); else out.errors.push(`${path.basename(f)}: ${x.error}`); } catch (e) { out.errors.push(`${path.basename(f)}: ${String(e.message || e).slice(0, 120)}`); }
      }
      if (out.added.length) broadcast('vjimages', true);
    }
    return { ...out, list: vjImages() };
  },
  // pictures dropped / pasted / picked in the VJ page arrive as raw bytes (the page cannot see file paths)
  vjImageAddData: (name, bytes) => {
    let buf;
    try { buf = Buffer.isBuffer(bytes) ? bytes : bytes instanceof ArrayBuffer ? Buffer.from(bytes) : ArrayBuffer.isView(bytes) ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) : typeof bytes === 'string' ? Buffer.from(bytes, 'base64') : Buffer.from(bytes || []); } catch { buf = Buffer.alloc(0); }
    const x = vjImgStore(name, buf);
    if (x.name) broadcast('vjimages', true);
    return { ...x, list: vjImages() };
  },
  vjImageRemove: (name) => {
    try { fs.unlinkSync(path.join(vjImgDir, path.basename(String(name)))); } catch {}
    broadcast('vjimages', true);
    return vjImages();
  },
};
// optional extras from the `personal/` folder (absent in the public copy)
// the owner's own defaults, private build only (personal/owner.json; the public copy has no personal/ folder):
// a name for the in-app Claude, and folders inside their own vault. Read here, not by an add-on, so LITE launches get it too.
const owner = (() => { try { const o = JSON.parse(fs.readFileSync(path.join(ROOT, 'personal', 'owner.json'), 'utf8')); return o && typeof o === 'object' ? o : {}; } catch { return {}; } })();
// shared: one plain object every add-on and module gets as ctx.shared, for background pieces one module offers another
// (e.g. VIDEO's video pipeline used by OFFICE's FILE ROUTER, the one ffmpeg). Whoever offers sets a key; users check it.
const moduleShared = {};
// test runs (HS_SNAPSHOT, dev only) never load the private LIFE add-on: opening TO-DO would start its page server.
// HS_SKIP_ADDONS=a,b leaves more out; HS_LIFE_OK=1 lets LIFE load in a test on purpose.
const addonSkip = (!app.isPackaged && process.env.HS_SNAPSHOT) ? [...(process.env.HS_LIFE_OK ? [] : ['life']), ...String(process.env.HS_SKIP_ADDONS || '').split(',').filter(Boolean)] : [];
moduleShared.procTree = () => core.call('procs.tree', {}, 5000); // every process with its parent, read only (MEMORY module)
moduleShared.ffmpeg = ffmpeg; // Core's one ffmpeg finder + quiet GET FFMPEG install (src/ffmpeg.js): VIDEO BENCH, the video pipeline, VJ PLAYER
moduleShared.router = { get base() { return router.base; }, get cfg() { return router.cfg; }, popup: (e) => showPopup(e) }; // the FILE ROUTER (Core for now) for VIDEO's pipe
// for the WATCH module (modules/watch): which network this is and whether it is on the phone link's trusted list (the one
// list, config.remote.trusted), and the few HyperCore calls a linked watch may use. READ-ONLY: it looks the name up for
// itself and never trusts a network, never touches the list or the phone link (no list yet = not trusted).
// Closures only: phoneMedia is made further down.
let watchNet = null;
const WATCH_CORE = new Set(['media.get', 'media.cmd', 'audio.getVolume', 'audio.volume', 'lock', 'keys.lastApp', 'win.find', 'hsw.ble']);
moduleShared.net = { get name() { return watchNet; }, trusted: () => watchNet !== null && Array.isArray(config.remote?.trusted) && config.remote.trusted.includes(watchNet), refresh: () => readNetwork().then((n) => { watchNet = n; }, () => {}) };
moduleShared.coreCall = (cmd, args) => { if (!WATCH_CORE.has(cmd)) throw new Error('not available to modules'); return cmd === 'media.cmd' ? phoneMedia(args) : cmd === 'hsw.ble' ? core.call(cmd, args, 25000) : core.call(cmd, args || {}); };
// TEST MODE (hsw/1 section 10): packets over the USB cable of a linked watch (core/WatchCable.cs). These three calls and its events, nothing else of the core.
moduleShared.cable = watchPort.port;
moduleShared.onChange = (fn) => { changeHooks.add(fn); };
moduleShared.controlled = () => phoneBusy(); // a phone or a watch has the mouse, or had it a moment ago: then nothing is switched ON
// the fans for the watch: the choices of COOLING and one speed by hand, on the same road as that page (src/watch-fans.js)
moduleShared.watchLooks = (on) => watchGpu.set(on); // a watch with its screen on shows the laptop's numbers: keep the GPU fresh for it
moduleShared.watchFans = require('./watch-fans')({ online: () => core.online, elevated: () => !!core.status.elevated, tele: () => lastTelemetry, saved: () => config.fans, save: (f) => api.setConfig({ fans: f }), call: (cmd, args) => { if (cmd !== 'status' && cmd !== 'fans.set') throw new Error('not available'); return core.call(cmd, args, 8000); } });
// HYPERSPACE Watch's pages: the phone's own functions, a short allow-list of them (src/watch-phone.js). A closure: remote.api is made further down.
moduleShared.phone = require('./watch-phone')({ api, phone: () => remote.api });
// RESTART / POWER OFF from the phone or the watch (src/laptop-power.js has every rule). Core's own, so LITE and --server have it too. The watch
// module gets ask / go / stop / gone / state / listen, never the call to Windows: windowsDoor gives null in every dev, snapshot and test run.
const LaptopPower = require('./laptop-power');
const laptopPower = LaptopPower.create({ fire: LaptopPower.windowsDoor({ app }), save: () => saveForShutdown(), log: (m) => console.log(m) });
require('./power-window').create({ power: laptopPower, electron: () => ({ BrowserWindow, screen, globalShortcut }), hidden: () => !app.isPackaged && !!(process.env.HS_SNAPSHOT || process.env.HS_SERVER || process.env.CLAUDECODE) });
laptopPower.listen((s) => { const { name, ...say } = s; remote.broadcast('laptop-power', say); });
remote.power = LaptopPower.phoneDoor(laptopPower, { valid: (hash) => remote.phones().some((p) => p.hash === hash), auto: () => !!config.startup?.onSignIn || serverState().atSignIn });
moduleShared.power = { ask: laptopPower.ask, go: laptopPower.go, stop: laptopPower.stop, gone: laptopPower.gone, state: laptopPower.state, listen: laptopPower.listen };
app.on('before-quit', () => laptopPower.cancel('HYPERSPACE was closed'));
// Windows ends HYPERSPACE without the usual goodbye (Electron has no before-quit or will-quit then), so everything that saves when
// it closes is asked to save now: every page of its own gets the two events it saves on, and this side writes what still waits
async function saveForShutdown() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), mine = /^(file:|https?:\/\/(127\.0\.0\.1|localhost)[:/])/;
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed() || w.hsToast) continue;
    try { for (const f of w.webContents.mainFrame.framesInSubtree) if (mine.test(f.url)) f.executeJavaScript('window.dispatchEvent(new Event("beforeunload")); window.dispatchEvent(new Event("pagehide")); 1').catch(() => {}); } catch {}
  }
  await wait(1200); // (a note is encrypted and written by this side, asked for by the page)
  try { saveThermal(true); } catch {}
  try { cratePrep.saveNow(); } catch {}
  try { clearTimeout(saveTimer); writeConfigNow(); } catch {}
  for (const w of BrowserWindow.getAllWindows()) { try { if (!w.isDestroyed()) w.webContents.session.flushStorageData(); } catch {} }
  await wait(300);
}
// OPEN ON LAPTOP on the watch: one of these pages comes up in the HYPERSPACE window that is open. No window (--server): false.
const WATCH_VIEWS = new Set(['camp', 'whiteboard', 'nexus']);
moduleShared.showView = (view) => {
  if (!WATCH_VIEWS.has(view) || serverBoot || !win || win.isDestroyed()) return false;
  if (!process.env.HS_SNAPSHOT) summon(false);
  setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.send('ev', 'open-view', view); }, 300);
  return true;
};
const addons = liteBoot ? { list: [], api: {} } : loadAddons(ROOT, { shared: moduleShared, app, config, saveConfig, broadcast, dialog, shell, win: () => win, notify: (o) => osNotify(o), dataDir, hwState: () => getHwState(), gpuGuard: (g) => gpuGuards.push(g), snapshot: !app.isPackaged && !!process.env.HS_SNAPSHOT,
  coreExe, sc }, { skip: addonSkip, only: !app.isPackaged && process.env.HS_ADDONS_ONLY ? process.env.HS_ADDONS_ONLY.split(',').map((x) => x.trim()) : null }); // coreExe + sc (the SoundCloud store): for personal/grab (GET A TRACK)
for (const [k, fn] of Object.entries(addons.api)) { if (!Object.hasOwn(api, k)) api[k] = fn; else console.warn('addons: call "' + k + '" dropped (the app already has a call with that name)'); }
for (const [k, fn] of Object.entries(covers.api)) { if (!Object.hasOwn(api, k)) api[k] = fn; else console.warn('covers: call "' + k + '" dropped (the app already has a call with that name)'); }
// installed modules: modules/<id>/module.json (see src/addons.js and modules/README.md). HS_MODULES_DIR (dev only)
// points the loader at another folder, e.g. an empty one to check that Core boots with no modules at all.
const modules = loadModules(ROOT, { shared: moduleShared, app, config, saveConfig, broadcast, dialog, shell, win: () => win, getWin: () => win, notify: (o) => osNotify(o), dataDir, hwState: () => getHwState(),
  gpuGuard: (g) => gpuGuards.push(g), snapshot: !app.isPackaged && !!process.env.HS_SNAPSHOT, getPerf, getProcs: () => getProcesses({ gpu: false }), getTele: () => lastTelemetry, coreExe },
{ lite: liteBoot, coreVersion: app.getVersion(), dir: (!app.isPackaged && process.env.HS_MODULES_DIR) || '' });
for (const [k, fn] of Object.entries(modules.api)) { if (!Object.hasOwn(api, k)) api[k] = fn; else console.warn('modules: call "' + k + '" dropped (the app already has a call with that name)'); }
{ const all = require('./sidedock').MODULES; for (const d of modules.dock) if (!all.includes(d.id)) all.push(d.id); } // module dock cards can be switched on in Settings > SIDE DOCK
// Sidebar order + open tab strip, kept in a plain JSON file as a backup to localStorage (which Chromium writes lazily
// and can lose on a hard quit). Sync read at page start (preload), sync write on every change.
const UI_STATE_FILE = path.join(dataDir, 'ui-state.json');
const readUiState = () => { try { const o = JSON.parse(fs.readFileSync(UI_STATE_FILE, 'utf8')); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
ipcMain.on('uistate-get', (e) => { e.returnValue = ownPage(e.senderFrame?.url) ? readUiState() : {}; });
ipcMain.on('uistate-set', (e, key, val) => {
  if (!ownPage(e.senderFrame?.url) || !['navOrder', 'tabs', 'opsBoard'].includes(key)) return;
  const o = readUiState(); if (val == null) delete o[key]; else o[key] = val;
  try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(UI_STATE_FILE + '.tmp', JSON.stringify(o)); fs.renameSync(UI_STATE_FILE + '.tmp', UI_STATE_FILE); } catch {}
});
ipcMain.on('lite-boot', (e) => { e.returnValue = liteBoot; });
ipcMain.on('addons', (e) => { e.returnValue = ownPage(e.senderFrame?.url) ? addons.list : []; });
ipcMain.on('modules', (e) => { e.returnValue = ownPage(e.senderFrame?.url) ? modules.list : []; });
const phoneNotesApi = require('./phone-notes')({ notes, isPrivate, isDateTitle, notesState: () => notesState(), broadcast: (...a) => broadcast(...a) });
const phoneMobileApi = require('./phone-mobile')({ api, broadcast: (...a) => broadcast(...a), phoneDay: () => phoneDay(),
  // the LIFE folder: config.life.dir, else the private build's default (personal/owner.json), else none
  lifeDir: () => (config.life && config.life.dir) || (owner.lifeDir ? path.resolve(app.getPath('documents'), owner.lifeDir) : '') });
// FILES on the phone: browse / search / open / save / upload in Music, Documents, Downloads, Pictures (src/phone-files.js)
const phoneMedia = require('./phone-media')((cmd, args) => core.call(cmd, args || {}));
// awake = the switch is on, the laptop is plugged in and a phone has been here in the last 12 hours. The screen may
// still turn off, and closing the lid still does whatever Windows is set to do.
// (the last time is kept in config.json, so the 12-hour rule survives a restart or an update)
let phoneSeen = +config.remote?.phoneSeen || 0, awakeId = null, phoneSeenSaved = phoneSeen;
function notePhoneSeen() {
  phoneSeen = Date.now();
  if (phoneSeen - phoneSeenSaved > 60e3) { phoneSeenSaved = phoneSeen; config.remote.phoneSeen = phoneSeen; saveConfig(); } // at most once a minute
}
function keepAwake() {
  const { powerSaveBlocker, powerMonitor } = require('electron');
  const want = !!config.remote?.keepAwake && !!config.remote?.enabled && !powerMonitor.isOnBatteryPower() && Date.now() - phoneSeen < 12 * 3600e3;
  if (want && awakeId == null) awakeId = powerSaveBlocker.start('prevent-app-suspension');
  else if (!want && awakeId != null) { powerSaveBlocker.stop(awakeId); awakeId = null; }
}
function awakeState() { return { on: !!config.remote?.keepAwake, holding: awakeId != null, battery: require('electron').powerMonitor.isOnBatteryPower() }; }
// (dev checks: HS_FILES_HOME gives FILES a throwaway set of folders instead of the real Music / Documents / Downloads / Pictures)
const phoneTest = !app.isPackaged && !!process.env.HS_SNAPSHOT;
// PREVIEWS in FILES: Windows' own thumbnails (the ones Explorer shows, from its cache), else the picture scaled down
async function phoneThumb(file, w) {
  let img = null;
  try { img = await nativeImage.createThumbnailFromPath(file, { width: w, height: w }); } catch {}
  if ((!img || img.isEmpty()) && /\.(jpe?g|png|gif|bmp)$/i.test(file)) {
    try { const st = fs.statSync(file); if (st.size < 40 * 1024 ** 2) { const full = nativeImage.createFromPath(file); if (!full.isEmpty()) img = full.resize(full.getSize().width >= full.getSize().height ? { width: w } : { height: w }); } } catch {}
  }
  return img && !img.isEmpty() ? img.toJPEG(72) : null;
}
// driveStamp: the backup tool's "last good backup" note (private build only, read only)
const phoneFiles = require('./phone-files')({ stateFile: path.join(dataDir, 'phone-files.json'), thumb: phoneThumb, driveStamp: typeof owner.driveBackupStamp === 'string' && path.isAbsolute(owner.driveBackupStamp) ? owner.driveBackupStamp : null, ...(phoneTest && process.env.HS_FILES_HOME ? { home: process.env.HS_FILES_HOME } : {}) });
remote.files = phoneFiles;
// LAPTOP JOBS from the phone: CONVERT & SHRINK, DOWNLOAD ON LAPTOP, SHARED CLIPBOARD (src/phone-jobs.js). Its "job"
// events go to phones only. Dev checks get a pretend clipboard and browser, so a test never touches the real ones.
const phoneTestSide = { clip: '', opened: [] };
const phoneJobs = require('./phone-jobs')({
  files: phoneFiles,
  ffmpeg: () => ffmpeg.find('ffmpeg'),
  send: (ev, data) => remote.broadcast(ev, data),
  clipboard: phoneTest ? { writeText: (t) => { phoneTestSide.clip = t; }, readText: () => phoneTestSide.clip } : require('electron').clipboard,
  openExternal: phoneTest ? (u) => { phoneTestSide.opened.push(u); } : (u) => shell.openExternal(u),
  notify: (m) => broadcast('toast', m),
});
app.on('will-quit', () => phoneJobs.stopAll());
app.on('will-quit', () => cratePrep.saveNow());
// SEARCH INSIDE FILES (src/phone-content.js): the words inside documents in the FILES folders, indexed in the background,
// and everyday NOTES pages searched from memory. Waits while on battery, while a CONVERT job runs, or while the laptop
// is busy (over 60% of the processor for the last few seconds).
const cpuLoad = { at: 0, prev: null, busy: 0 };
function laptopBusy() {
  if (Date.now() - cpuLoad.at < 3000) return cpuLoad.busy;
  const now = os.cpus().reduce((a, c) => { const t = c.times; a.idle += t.idle; a.all += t.user + t.nice + t.sys + t.irq + t.idle; return a; }, { idle: 0, all: 0 });
  if (cpuLoad.prev && now.all > cpuLoad.prev.all) cpuLoad.busy = 1 - (now.idle - cpuLoad.prev.idle) / (now.all - cpuLoad.prev.all);
  cpuLoad.prev = now; cpuLoad.at = Date.now();
  return cpuLoad.busy;
}
const PIC_TAG = /!\[[^\]]*\]\(hs-blob:[^)]*\)/g;
const phoneContent = require('./phone-content')({
  files: phoneFiles,
  cacheFile: path.join(dataDir, 'phone-content.idx'),
  // the index file is sealed with Windows' own per-user protection (like saved passwords in a browser)
  // (asked at save time: Windows only offers it once the app is ready. Not available: the index is kept in memory
  // only, never written as plain text)
  seal: (s) => { const { safeStorage } = require('electron'); return safeStorage.isEncryptionAvailable() && !linuxWeakStore() ? safeStorage.encryptString(s) : null; },
  unseal: (b) => require('electron').safeStorage.decryptString(b),
  // the reader is its own process (a bad document can't reach the app); stopped past 400 MB of memory
  startReader: (file) => {
    const c = require('electron').utilityProcess.fork(file, [], { serviceName: 'HYPERSPACE search reader', stdio: 'ignore', execArgv: ['--max-old-space-size=192'] });
    return { get pid() { return c.pid; }, send: (m) => c.postMessage(m), onMessage: (f) => c.on('message', f), onExit: (f) => c.on('exit', f), kill: () => { try { c.kill(); } catch {} } };
  },
  memOf: (pid) => { const m = pid && app.getAppMetrics().find((x) => x.pid === pid); return m ? m.memory.workingSetSize * 1024 : 0; },
  // everyday NOTES pages only (the same ones the phone may open), or null while NOTES is locked
  notes: () => {
    if (!notes.isOpen) return null;
    const NT = { touch: false };
    return notes.list(NT).filter((l) => !l.deleted && !l.journal && !l.dated && !isPrivate(l.notebook, l.section)).map((l) => {
      const n = notes.get(l.id, NT) || l;
      return n.journal || isPrivate(n.notebook, n.section) ? null : { id: l.id, title: n.title, notebook: n.notebook, updated: l.updated, body: String(n.body || '').replace(PIC_TAG, ' ') };
    }).filter(Boolean);
  },
  paused: () => {
    if (phoneTest && process.env.HS_CONTENT_NOPAUSE) return '';
    if (require('electron').powerMonitor.isOnBatteryPower()) return 'on battery';
    if (phoneJobs.busy()) return 'a CONVERT job is running';
    if (laptopBusy() > 0.6) return 'the laptop is busy';
    return '';
  },
  log: (m) => console.log(m),
});
app.whenReady().then(() => { if (config.remote?.enabled) phoneContent.start(phoneTest ? 1500 : 90e3); });
app.on('will-quit', () => phoneContent.stop());
// FILE MANAGEMENT from the phone (src/phone-manage.js): DELETE into a hidden phone-trash (UNDO, RECENTLY DELETED, then
// the Recycle Bin after 30 days), RENAME, MOVE / COPY, NEW FOLDER, EDIT plain text. Every change shows a notice here.
// Dev checks get a pretend Recycle Bin (the real one is never filled by a test).
phoneTestSide.binned = []; phoneTestSide.notices = [];
const phoneManage = require('./phone-manage')({
  files: phoneFiles, jobs: phoneJobs, content: phoneContent,
  notify: (m) => { if (phoneTest) phoneTestSide.notices.push(m); broadcast('toast', m); },
  trashItem: phoneTest ? async (p) => { phoneTestSide.binned.push(p); } : (p) => shell.trashItem(p),
  // (the phone-trash folder is hidden in Explorer too)
  hideFolder: (d) => new Promise((ok) => { try { spawn('attrib.exe', ['+h', d], { windowsHide: true, stdio: 'ignore' }).on('close', ok).on('error', ok); } catch { ok(); } }),
});
remote.manage = phoneManage;
app.whenReady().then(() => phoneManage.start(phoneTest ? 600e3 : 120e3));
app.on('will-quit', () => phoneManage.stop());
// ONE-TAP BUTTONS (src/phone-buttons.js): made in SETTINGS on the laptop, pressed on the phone by id. Off by default.
// Dev checks get pretend lock / sleep / open (nothing happens to the laptop), and the pretend presses are listed.
phoneTestSide.pressed = [];
const phoneButtons = require('./phone-buttons')({
  getCfg: () => config.phoneButtons, setCfg: (c) => { config.phoneButtons = c; saveConfig(); },
  jobs: phoneJobs, notify: (m) => broadcast('toast', m),
  fenced: () => phoneFiles.roots().map((r) => { try { return phoneFiles.resolve(r.id, ''); } catch { return null; } }).filter(Boolean),
  diskCheck: typeof owner.diskCheck === 'string' && path.isAbsolute(owner.diskCheck) ? owner.diskCheck : null,
  actions: phoneTest ? {
    lock: async () => { phoneTestSide.pressed.push('lock'); }, sleep: async () => { phoneTestSide.pressed.push('sleep'); },
    backupNotes: async () => { phoneTestSide.pressed.push('backup'); }, openPath: async (p) => { phoneTestSide.pressed.push(`open:${path.basename(p)}`); },
  } : {
    lock: async () => {
      try { if (core.online) { await core.call('lock'); return; } } catch {}
      spawn('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
    },
    // Suspend (not hibernate): .NET's SetSuspendState, through a hidden PowerShell
    sleep: async () => {
      spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', 'Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState([System.Windows.Forms.PowerState]::Suspend, $false, $false)'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
    },
    backupNotes: async () => { await notes.syncAll(); },
    openPath: async (p) => { const e = await shell.openPath(p); if (e) throw new Error(e); },
  },
});
Object.assign(api, phoneButtons.laptop);
// (the laptop's own file dialog: the path a button runs never comes from a page)
// (what: 'folder' picks a folder; Windows can't offer files and folders in one dialog)
api.buttonsAdd = (kind, label, what) => phoneButtons.laptop.buttonsAdd(kind, label, async (k) => {
  const r = await dialog.showOpenDialog(win && !win.isDestroyed() ? win : undefined, k === 'script'
    ? { title: 'Pick a script for a phone button', properties: ['openFile'], filters: [{ name: 'Scripts and programs', extensions: ['ps1', 'bat', 'cmd', 'exe'] }] }
    : what === 'folder' ? { title: 'Pick a folder for a phone button', properties: ['openDirectory'] }
      : { title: 'Pick an app or file for a phone button', properties: ['openFile'] });
  return r.canceled ? null : r.filePaths[0];
});
// SEND TO PHONE: files waiting for the phone's INBOX (src/phone-send.js); the phone pulls them with /send/<id>
const phoneSend = require('./phone-send')({ dir: path.join(dataDir, 'phone-outbox'), onChange: () => broadcast('send-changed', {}) });
remote.send = phoneSend; phoneSend.names = () => remote.names();
api.sendToPhone = (paths) => phoneSend.add((Array.isArray(paths) ? paths : []).map(String));
api.sendPick = async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Send to phone', defaultPath: app.getPath('downloads'), properties: ['openFile', 'multiSelections'] });
  return r.canceled ? [] : phoneSend.add(r.filePaths);
};
api.sendOutbox = () => phoneSend.list();
api.sendRemove = (id) => phoneSend.remove(String(id));
// ADD THIS LAPTOP TO A PHONE: a one-time code (src/remote.js pairCode)
api.remotePairCode = () => remote.pairCode();
// "Send to phone" in Explorer's right-click menu (this Windows user only; off until switched on in PHONE LINK)
const SEND_MENU_KEY = 'HKCU\\Software\\Classes\\*\\shell\\HyperspaceSendToPhone';
const regRun = (args) => new Promise((res, rej) => require('child_process').execFile(path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'reg.exe'), args, { windowsHide: true, timeout: 10000 }, (e) => (e ? rej(e) : res())));
api.sendMenu = async (on) => {
  if (typeof on === 'boolean') {
    if (on) {
      if (!app.isPackaged) throw new Error('only the installed HYPERSPACE can add this');
      const exe = process.execPath;
      await regRun(['add', SEND_MENU_KEY, '/ve', '/d', 'Send to phone (HYPERSPACE)', '/f']);
      await regRun(['add', SEND_MENU_KEY, '/v', 'Icon', '/d', `"${exe}",0`, '/f']);
      await regRun(['add', `${SEND_MENU_KEY}\\command`, '/ve', '/d', `"${exe}" --send-to-phone "%1"`, '/f']);
    } else await regRun(['delete', SEND_MENU_KEY, '/f']).catch(() => {});
  }
  return regRun(['query', SEND_MENU_KEY]).then(() => true, () => false);
};
// a right-click > Send to phone launch: quietly add the file, say so in a silent Windows notification
function sendFromArgs(argv) {
  const i = Array.isArray(argv) ? argv.indexOf('--send-to-phone') : -1;
  if (i < 0) return false;
  const files = argv.slice(i + 1).filter((a) => a && !a.startsWith('--'));
  phoneSend.add(files).then((l) => ({ t: 'SENT TO PHONE', b: `${l.map((x) => x.name).join(', ')}: it appears in the phone's INBOX when HYPERSPACE opens there.` }),
    (e) => ({ t: 'COULD NOT SEND TO PHONE', b: e.message }))
    .then(({ t, b }) => { try { const { Notification } = require('electron'); if (Notification.isSupported()) new Notification({ title: t, body: b, silent: true }).show(); } catch {} });
  return true;
}
app.whenReady().then(() => sendFromArgs(process.argv));
remote.api = {
  config: () => phoneConfig(),
  setConfig: async (patch) => { const p = {}; for (const k of ['preset', 'fans']) if (patch && k in patch) p[k] = patch[k]; await api.setConfig(p); return phoneConfig(); },
  core: (cmd, args) => { if (!PHONE_CORE.has(cmd)) throw new Error('not available from the phone'); return cmd === 'media.cmd' ? phoneMedia(args) : core.call(cmd, args || {}); },
  // KEEP THE LAPTOP AWAKE FOR THE PHONE (off until the phone turns it on; only ever while plugged in)
  phoneAwake: (on) => { if (typeof on === 'boolean') { config.remote.keepAwake = on; saveConfig(); keepAwake(); } return awakeState(); },
  // background regulator: read its status, and flip POWER BY LOAD on/off (config.regulator.power auto | off only)
  regGet: () => regPhone(),
  regPower: async (on) => {
    config.regulator = { ...regCfg(), power: on === true ? 'auto' : 'off' };
    saveConfig();
    return regPhone();
  },
  perf: () => { notePhoneSeen(); keepAwake(); return api.perf(); },
  hwState: () => api.hwState(),
  // the phone's MIC / CAM buttons (the soft switch only: the hard camera switch needs the laptop)
  setMic: (on) => api.setMic(!!on),
  setCam: (on) => api.setCam(!!on, false, true), // can't undo the laptop's hard camera kill
  libLite: () => api.libLite(),
  crateNow: () => api.crateNow(),
  crateRemote: (action, arg) => { if (!['play', 'pause', 'toggle', 'next', 'prev', 'seek', 'volume'].includes(action)) throw new Error('not available from the phone'); if (!win || win.isDestroyed()) throw new Error('OPEN HYPERSPACE ON THE LAPTOP FIRST: IT IS RUNNING WITHOUT ITS WINDOW, AND THE MUSIC PLAYER LIVES THERE'); return api.crateRemote(action, arg); },
  vpnStatus: () => api.vpnStatus(),
  // NOTES on the phone link: read, edit, new pages, quick add (src/phone-notes.js)
  ...phoneNotesApi,
  // the MOBILE VERSION: full TO-DO, LIFE check-in, GIG RADAR / VAULT / EXPERTS copies (src/phone-mobile.js)
  ...phoneMobileApi, ...calendar.phone, ...require('./phone-grocery')(path.join(dataDir, 'phone-grocery.json'), () => tellModules('grocery-changed')),
  ...phoneFiles.api,
  ...phoneSend.api, // SEND TO PHONE: what is waiting, and "got it"
  ...require('./phone-budget')({ api }), // BUDGET on the phone (only with the optional budget add-on)
  // LISTS on the phone: open to-dos + today's DAILY items; tick, untick, add (todo.json, read fresh each time)
  phoneLists: () => {
    const s = api.todoGet() || {}, day = phoneDay();
    return { day, tasks: (Array.isArray(s.tasks) ? s.tasks : []).filter((t) => t && !t.done).map(({ id, text, star, due, cat }) => ({ id, text, star: !!star, due: due || null, cat: cat || 'general' })),
      daily: (Array.isArray(s.daily) ? s.daily : []).filter(Boolean).map((d) => ({ id: d.id, text: d.text, done: Array.isArray(d.days) && d.days.includes(day) })) };
  },
  // (day: a tick saved on the phone while the laptop was away counts for the day it was made, up to a week back)
  phoneListTick: (kind, id, on, when) => {
    const s = api.todoGet() || {}, today = phoneDay();
    let day = today;
    if (when != null) {
      // (a tick from more than a week ago, or a date that makes no sense, is left out rather than counted for today)
      if (!/^\d{4}-\d\d-\d\d$/.test(String(when)) || when > today || Date.parse(today) - Date.parse(when) > 7 * 864e5) throw new Error('that tick is too old to count');
      day = when;
    }
    if (kind === 'task') { const t = (s.tasks || []).find((x) => x && x.id === id); if (!t) throw new Error('that item is gone'); t.done = !!on; t.doneAt = Date.now(); }
    else if (kind === 'daily') { const d = (s.daily || []).find((x) => x && x.id === id); if (!d) throw new Error('that item is gone'); d.days = (Array.isArray(d.days) ? d.days : []).filter((x) => x !== day); if (on) d.days = [...d.days, day].slice(-400); }
    else throw new Error('not available from the phone');
    api.todoSave(s); broadcast('todo-changed', { from: 'phone' });
    return remote.api.phoneLists();
  },
  phoneListAdd: (text) => {
    const t = String(text || '').trim().slice(0, 300);
    if (!t) throw new Error('empty item');
    const s = api.todoGet() || {};
    if (!Array.isArray(s.tasks)) s.tasks = [];
    s.tasks.push({ id: Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), text: t, done: false, at: Date.now(), by: 'phone', cat: 'general', star: false });
    api.todoSave(s); broadcast('todo-changed', { from: 'phone' });
    return remote.api.phoneLists();
  },
  // JOBS: jobsList, jobCancel, jobsClear, convertStart, downloadStart, clipSend, clipGet
  ...phoneJobs.api,
  // SEARCH INSIDE FILES (filesFind), ONE-TAP BUTTONS (buttonsList, buttonRun: ids only), SET PREP (cratePrepSet)
  filesFind: (q) => phoneContent.api.filesFind(q),
  // FILE MANAGEMENT: filesDelete, filesUndo, filesTrashList, filesRestore, filesRename, filesNewFolder, filesTransfer,
  // filesTextOpen, filesTrashSweep (the text save has its own door, /files/text)
  ...phoneManage.api,
  ...phoneButtons.phone,
  ...require('./phone-deep')({ api, getTele: () => (core.online ? lastTelemetry : null) }), // DEEP SCAN + OPERATIONS pages (phoneDeep, phoneOps): read-only, numbers and app names only
  ...require('./phone-markets')({ api }), // MARKETS page (read-only; only when the markets module is loaded)
  ...require('./phone-watch')({ api }), // WATCH page (read-only + ring; only when the watch module is loaded)
  ...require('./phone-hardware')({ usb: () => usbTree(coreExe), perf: () => api.perf() }), // HARDWARE page: USB sockets + battery, no serial numbers
  ...require('./phone-extra')({ api }), // add-on pages on the phone (MAPS): read only, trimmed by the add-on itself
  ...require('./phone-camp')({ api }), // CAMP page (phoneCamp): read-only, names / arrivals / load list / requests, no contact details
  ...require('./phone-whiteboard')({ api, dataDir }), // WHITEBOARD page (phoneWhiteboard): read-only, the newest safety copy of a board, no picture data
  ...require('./phone-guitar')({ api }), // GUITAR page (phoneGuitar): read-only lesson path, chord shapes, built-in songs; nothing of the player's own
  cratePrepSet: (id, patch, at) => api.cratePrepSet(id, patch, at),
};
const phoneDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// TRUSTED PHONES list in the PHONE LINK modal (laptop only)
api.remoteTrusted = () => remote.trustedPhones();
// PHONE PASSWORD (laptop only: the phone can log in with it, never set or read it). The password is never logged.
api.phoneLoginState = () => remote.loginState();
api.phoneLoginSet = (pw) => remote.setLoginPassword(typeof pw === 'string' ? pw : '');
api.phoneLoginClear = () => remote.clearLogin();
// BACKGROUND PHONE LINK switch: off unless the user turns it on. On = starts at Windows sign-in (--server, no window)
// and closing HYPERSPACE drops back to it instead of quitting.
api.phoneBackground = (on) => {
  if (typeof on === 'boolean') { config.remote.background = on; saveConfig(); applyServerLogin(); }
  return serverState();
};
// QUIT FULLY: the window and the background phone link both stop (until the next sign-in, if the switch is on)
api.quitFully = () => { setTimeout(() => quitAll(), 200); return true; };
api.remoteForget = (id) => remote.forgetPhone(String(id));
// PHONE MOUSE (src/phone-mouse.js, core/Mouse.cs): the phone as this laptop's touchpad. OFF until switched on HERE. These calls are on
// `api` (this window only) and deliberately NOT in remote.api or PHONE_CORE: nothing a phone can call reads or changes them.
const phoneMouse = require('./phone-mouse')({
  remote,
  other: () => watchMouse.active(),
  enabled: () => config.remote?.mouse === true,
  admin: () => config.remote?.mouseAdmin === true,   // may a press reach a window that runs as admin (only matters when HyperCore itself is admin)
  coreUp: () => core.online,
  elevated: () => !!core.status.elevated,
  valid: (hash) => remote.phones().some((p) => p.hash === hash),
  screen: () => config.remote?.screen === true,
  keys: () => config.remote?.screen === true && config.remote?.keys === true,
  poke: () => phoneScreen.poke(),
  inject: (ops, admin, keys) => core.call('mouse.do', { ops, admin, keys }, 2000),
  release: () => core.call('mouse.release', {}, 2000),
  alive: () => core.call('mouse.alive', {}, 2000),
  onState: (s) => broadcast('phone-mouse', s),
  notify: (kind, who) => {
    if (kind === 'start') broadcast('toast', `PHONE MOUSE · ${who.name.toUpperCase()} IS NOW CONTROLLING THIS LAPTOP'S MOUSE · STOP IT IN PHONE LINK`);
    else { broadcast('toast', `PHONE MOUSE · ${who.name.toUpperCase()} STOPPED CONTROLLING THE MOUSE`); if (config.remote.mouseAdmin) { config.remote.mouseAdmin = false; saveConfig(); } } // (a session ending switches the admin-window tick off again)
    try { // (a Windows notification: it appears without taking focus, in case HYPERSPACE isn't in front)
      const { Notification } = require('electron');
      if (kind === 'start' && !process.env.HS_SNAPSHOT && Notification.isSupported()) new Notification({ title: 'PHONE MOUSE', body: `${who.name} is controlling this laptop's mouse. Stop it in PHONE LINK.`, silent: true }).show();
    } catch {}
  },
});
remote.mouse = phoneMouse;
// HYPERSPACE Watch as the touchpad (src/watch-mouse.js): the phone's rules, helper and line of calls. The module gets these calls, never the
// helper: no admin windows, no keys, whatever it asks for. Allowed by TEST MODE (on the cable) or LET MY WATCH CONTROL THIS LAPTOP (Wi-Fi).
const watchMouse = require('./watch-mouse')({
  allowed: (cable) => (config.watch?.mouse !== false || (cable && config.watch?.mouseCable === true)) && (cable ? config.watch?.test !== false : config.watch?.control === true),
  coreUp: () => core.online,
  others: () => !!phoneMouse.state().who,
  serial: (fn) => phoneMouse.serial(fn),
  inject: (ops) => core.call('mouse.do', { ops, admin: false, keys: false }, 2000),
  release: () => core.call('mouse.release', {}, 2000),
  alive: () => core.call('mouse.alive', {}, 2000),
  onState: (s) => broadcast('watch-mouse', s),
  notify: (kind, who) => {
    broadcast('toast', kind === 'start' ? 'WATCH · NOW CONTROLLING THIS LAPTOP\'S MOUSE · STOP IT ON THE WATCH PAGE' : kind === 'own' ? 'WATCH · IT CAN\'T CLICK ON THE WATCH PAGE · USE THE LAPTOP\'S OWN MOUSE THERE' : kind === 'admin' ? 'WATCH · WINDOWS THAT RUN AS ADMIN CAN\'T BE CLICKED FROM THE WATCH' : 'WATCH · STOPPED CONTROLLING THE MOUSE');
    try { const { Notification } = require('electron'); if (kind === 'start' && !process.env.HS_SNAPSHOT && Notification.isSupported()) new Notification({ title: 'WATCH MOUSE', body: `${who.name} is controlling this laptop's mouse. Stop it on the WATCH page.`, silent: true }).show(); } catch {}
  },
});
moduleShared.watchMouse = watchMouse;
app.on('will-quit', () => watchMouse.stop('HYPERSPACE closed'));
if (config.remote.mouseAdmin) { config.remote.mouseAdmin = false; saveConfig(); } // (the admin-window tick never survives a restart)
api.phoneMouseGet = () => phoneMouse.state();
api.phoneMouseSet = ({ on, admin } = {}) => {
  // a phone could otherwise click these itself: nothing goes ON while a phone is connected or has only just left
  if ((on === true || admin === true) && phoneBusy()) throw new Error('not while a phone is connected: stop it first');
  if (typeof on === 'boolean') config.remote.mouse = on;
  if (on === false) config.remote.keys = false; // (typing never comes back unseen)
  if (typeof admin === 'boolean') config.remote.mouseAdmin = admin;
  saveConfig();
  phoneMouse.setEnabled(); // (off: every live session ends now and every held button is let go)
  return phoneMouse.state();
};
api.phoneMouseStop = () => phoneMouse.stop('stopped on the laptop');
// PHONE SCREEN (src/phone-screen.js, core/Screen.cs): this laptop's screen, live, on the phone. OFF until switched on HERE, like PHONE
// MOUSE, and so is KEYBOARD (typing from the phone; it needs PHONE MOUSE on as well). Laptop only: none of this is in remote.api.
let screenAwake = null;
const phoneScreen = require('./phone-screen')({
  enabled: () => config.remote?.screen === true,
  coreUp: () => core.online,
  valid: (hash) => remote.phones().some((p) => p.hash === hash),
  control: () => config.remote?.mouse === true,
  keys: () => config.remote?.mouse === true && config.remote?.screen === true && config.remote?.keys === true,
  list: () => core.call('screen.list', {}, 3000),
  grab: (a) => core.call('screen.grab', a, 4000),
  finish: () => core.call('screen.end', {}, 2000),
  awake: (on) => { // (the display stays on only while a phone is watching)
    const { powerSaveBlocker } = require('electron');
    if (on && screenAwake == null) screenAwake = powerSaveBlocker.start('prevent-display-sleep');
    else if (!on && screenAwake != null) { powerSaveBlocker.stop(screenAwake); screenAwake = null; }
  },
  onState: (s) => broadcast('phone-screen', s),
  notify: (kind, who) => {
    broadcast('toast', kind === 'start' ? `PHONE SCREEN · ${who.name.toUpperCase()} IS WATCHING THIS SCREEN · STOP IT IN PHONE LINK` : `PHONE SCREEN · ${who.name.toUpperCase()} STOPPED WATCHING`);
    try {
      const { Notification } = require('electron');
      if (kind === 'start' && !process.env.HS_SNAPSHOT && Notification.isSupported()) new Notification({ title: 'PHONE SCREEN', body: `${who.name} is watching this laptop's screen. Stop it in PHONE LINK.`, silent: true }).show();
    } catch {}
  },
});
remote.screen = phoneScreen;
function phoneBusy() { return phoneMouse.busy() || phoneScreen.busy() || watchMouse.busy(); }
const phoneScreenState = () => ({ ...phoneScreen.state(), mouse: config.remote.mouse === true, keys: config.remote.keys === true });
api.phoneScreenGet = () => phoneScreenState();
api.phoneScreenSet = ({ on, keys } = {}) => {
  // a phone that can click could otherwise click these on itself: nothing here goes ON while any phone is connected
  if ((on === true || keys === true) && phoneBusy()) throw new Error('not while a phone is connected: stop it first');
  if (typeof on === 'boolean') config.remote.screen = on;
  if (typeof keys === 'boolean') config.remote.keys = keys;
  if (on === false) config.remote.keys = false;
  saveConfig();
  if (on === false) phoneMouse.stop('PHONE SCREEN was switched off on the laptop'); // (off ends the clicking and typing too)
  phoneScreen.setEnabled();
  return phoneScreenState();
};
api.phoneScreenStop = () => { phoneMouse.stop('stopped on the laptop'); phoneScreen.stop('stopped on the laptop'); return phoneScreenState(); };

// calls that act on the window that made them
const winOf = (e) => BrowserWindow.fromWebContents(e.sender);
const popouts = new Map(); // window id -> { win, view } for tabs living in their own window
let deepWin = null, deepWinWatch = false; // DEEP SCAN's own window (deepOpen below)
const deepWinPlace = require('./deepwin');
const local = {
  win: (e, action) => {
    const w = winOf(e);
    if (!w) return;
    if (action === 'min') w.minimize();
    else if (action === 'max') w.isMaximized() ? w.unmaximize() : w.maximize();
    else if (action === 'close') w.close();
  },
  // a tab dragged out (or ⧉) becomes its own HYPERSPACE window showing that page
  popOut: (e, view, at) => {
    const parent = winOf(e);
    const b = parent ? parent.getBounds() : { x: 100, y: 100, width: 1200, height: 800 };
    const test = !app.isPackaged && !!process.env.HS_SNAPSHOT; // dev checks: never on screen, never focused
    // DEEP SCAN has its own window with remembered place and size: see deepOpen below
    if (at?.deep) return local.deepOpen(e, at.area);
    const w = new BrowserWindow({
      ...(test ? { show: false, focusable: false, skipTaskbar: true } : {}),
      x: at?.x != null ? Math.round(at.x - 200) : b.x + 40, y: at?.y != null ? Math.round(at.y - 20) : b.y + 40,
      width: Math.max(900, Math.round(b.width * 0.8)), height: Math.max(640, Math.round(b.height * 0.85)), minWidth: 720, minHeight: 520,
      frame: false, backgroundColor: '#000400', title: `HYPERSPACE · ${String(view).toUpperCase()}`, icon: path.join(ROOT, 'assets', 'icon.png'),
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: !test },
    });
    w.loadFile(path.join(ROOT, 'renderer', 'index.html'), { query: { view: String(view), intro: 'off', solo: '1' } });
    if (test) { w.setPosition(-32000, -32000); w.showInactive(); }
    const wcId = w.webContents.id;
    popouts.set(w.id, { win: w, view: String(view) });
    w.on('closed', () => { popouts.delete(w.id); for (const k of [...leases.keys()]) if (k.startsWith(`${wcId}:`)) leases.delete(k); updateCapture(); });
    return { ok: true, id: w.id };
  },
  // DEEP SCAN in its own window (the OPEN IN ITS OWN WINDOW button, a side dock row, a click on one of its areas).
  // One window: asking again brings it forward and switches it to the area asked for. It remembers where it was (position,
  // size, which screen, ALWAYS ON TOP, last area) and comes back onto a visible screen if that monitor is unplugged.
  deepOpen: (e, area) => {
    const test = !app.isPackaged && !!process.env.HS_SNAPSHOT; // dev checks: never on screen, never focused
    const AREAS = ['overview', 'cpu', 'gpu', 'memory', 'drives', 'network', 'cooling'];
    area = AREAS.includes(area) ? area : null;
    if (deepWin && !deepWin.isDestroyed()) {
      if (area) deepWin.webContents.send('ev', 'deep-area', area);
      if (!test) { if (deepWin.isMinimized()) deepWin.restore(); deepWin.show(); deepWin.focus(); }
      return { ok: true, id: deepWin.id, reused: true };
    }
    const saved = config.deepWin || {};
    let parent = winOf(e); if (!parent || parent.hsDock) parent = win;
    const mainDisp = parent && !parent.isDestroyed() ? screen.getDisplayMatching(parent.getBounds()).id : screen.getPrimaryDisplay().id;
    const where = deepWinPlace.place(saved, screen.getAllDisplays(), mainDisp);
    const w = new BrowserWindow({
      ...(test ? { show: false, focusable: false, skipTaskbar: true } : {}),
      x: where.x, y: where.y, width: where.width, height: where.height, minWidth: deepWinPlace.MIN_W, minHeight: deepWinPlace.MIN_H,
      frame: false, resizable: true, backgroundColor: '#000400', title: 'HYPERSPACE · DEEP SCAN', icon: path.join(ROOT, 'assets', 'icon.png'),
      alwaysOnTop: !!saved.top && !test,
      // keeps updating while a game covers it (that is what a second screen is for); nothing redraws while it is minimised
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false },
    });
    deepWin = w;
    if (saved.maximized && !test) w.once('ready-to-show', () => { if (!w.isDestroyed()) w.maximize(); });
    const startArea = area || (AREAS.includes(saved.area) ? saved.area : '');
    const query = { view: 'nexus', intro: 'off', solo: '1', deep: '1', ...(startArea ? { area: startArea } : {}) };
    w.loadFile(path.join(ROOT, 'renderer', 'index.html'), { query });
    if (test) { w.setPosition(-32000, -32000); w.showInactive(); }
    else w.once('ready-to-show', () => { if (!w.isDestroyed()) { w.show(); } });
    const wcId = w.webContents.id;
    popouts.set(w.id, { win: w, view: 'nexus' });
    if (!deepWinWatch) { // a monitor unplugged or a resolution change while it is open: back onto a visible screen
      deepWinWatch = true;
      const fix = () => {
        if (!deepWin || deepWin.isDestroyed() || deepWin.isMaximized() || deepWin.isMinimized()) return;
        const r = deepWinPlace.place({ ...deepWin.getBounds(), displayId: config.deepWin?.displayId }, screen.getAllDisplays(), win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()).id : screen.getPrimaryDisplay().id);
        if (r.why !== 'restored') deepWin.setBounds({ x: r.x, y: r.y, width: r.width, height: r.height });
      };
      screen.on('display-removed', fix); screen.on('display-metrics-changed', fix);
    }
    let t = 0;
    const saveNow = () => {
      clearTimeout(t);
      if (w.isDestroyed() || test && !process.env.HS_DEEPWIN_SAVE) return;
      const b = w.isMaximized() || w.isMinimized() ? w.getNormalBounds() : w.getBounds();
      config.deepWin = { ...(config.deepWin || {}), x: b.x, y: b.y, width: b.width, height: b.height, maximized: w.isMaximized(), displayId: screen.getDisplayMatching(b).id, top: w.isAlwaysOnTop() };
      saveConfig();
    };
    const remember = () => { clearTimeout(t); t = setTimeout(saveNow, 500); };
    for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) w.on(ev, remember);
    w.on('close', saveNow); // a move or resize just before closing is kept too
    w.on('app-command', (ev, cmd) => { if (cmd === 'browser-backward' || cmd === 'browser-forward') { try { w.webContents.send('ev', 'deep-nav', cmd === 'browser-forward' ? 'forward' : 'back'); } catch {} } }); // the mouse back / forward buttons
    w.on('closed', () => { if (deepWin === w) deepWin = null; popouts.delete(w.id); for (const k of [...leases.keys()]) if (k.startsWith(`${wcId}:`)) leases.delete(k); updateCapture(); });
    return { ok: true, id: w.id, why: where.why };
  },
  // the window's own state, for its ALWAYS ON TOP switch and the last area it showed
  deepWinState: (e) => ({ top: !!winOf(e)?.isAlwaysOnTop(), area: config.deepWin?.area || 'overview', own: winOf(e) === deepWin }),
  deepWinSet: (e, patch) => {
    const w = winOf(e);
    if (w !== deepWin || !w || w.isDestroyed() || !patch) return false;
    if (typeof patch.top === 'boolean') { w.setAlwaysOnTop(patch.top, 'floating'); config.deepWin = { ...(config.deepWin || {}), top: patch.top }; saveConfig(); }
    if (typeof patch.area === 'string' && /^[a-z]{3,10}$/.test(patch.area)) { config.deepWin = { ...(config.deepWin || {}), area: patch.area }; saveConfig(); }
    return true;
  },
  // a torn-off tab's window follows the cursor while the tab is still being dragged
  moveWin: (e, id, x, y) => {
    const w = popouts.get(id)?.win;
    if (w && !w.isDestroyed()) w.setPosition(Math.round(x - 200), Math.round(y - 20));
  },
  // released: over another HYPERSPACE window the tab joins it, anywhere else it keeps its new window
  tabWinDone: (e, id, at) => {
    const p = popouts.get(id);
    if (!p || p.win.isDestroyed()) return { merged: false };
    if (at) {
      const target = [win, ...[...popouts.values()].map((x) => x.win)].find((w) => {
        // any HYPERSPACE window but the torn-off one, including where the tab came from (dropping it back undoes the tear)
        if (!w || w.isDestroyed() || w === p.win || w === deepWin || w.isMinimized()) return false; // (DEEP SCAN's own window is not a tab window)
        const b = w.getBounds();
        return at.x >= b.x && at.x <= b.x + b.width && at.y >= b.y && at.y <= b.y + 120; // its title bar + tab strip
      });
      if (target) {
        p.win.destroy();
        target.webContents.send('ev', 'tab-adopt', p.view);
        target.focus();
        return { merged: true, view: p.view };
      }
    }
    p.win.focus();
    return { merged: false, view: p.view };
  },
  // audio leases are per window, so one window leaving the VJ page doesn't stop another's visuals
  audioLease: (e, id, on, source) => api.audioLease(`${e.sender.id}:${id}`, on, source),
  isMain: (e) => winOf(e) === win,
  // a window nobody can see gets the last sample back instead of a new one (see seenWin)
  perf: (e) => (seen(e) || !perfCache ? getPerf() : perfCache),
  procs: (e, opts) => (seen(e) || !getProcesses.cache.v ? api.procs(opts) : getProcesses.cache.v),
  hwState: (e) => (seen(e) || !hwCache ? getHwState() : hwCache.v),
  seen: (e) => seen(e),
};
// No window may wander off to another page (a dropped file, a link, a script): it would keep the bridge.
// Links to websites open in the normal browser instead. The SoundCloud helper windows have their own rules.
app.on('web-contents-created', (_e, wc) => {
  const grab = () => BrowserWindow.fromWebContents(wc)?.hsGrab;
  wc.on('will-navigate', (e, u) => {
    if (grab() || ownPage(u)) return;
    e.preventDefault();
    if (/^https:\/\//i.test(u)) shell.openExternal(u);
  });
  wc.on('will-attach-webview', (e) => e.preventDefault());
  wc.setWindowOpenHandler(({ url }) => { if (/^https:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
});

// CLAUDE tab: Claude Code CLI engine; its calls live in `local` (own pages only), never in the phone's allowlist
let claudeEngine = null, apiEngine = null;
try { claudeEngine = require('./claude').attach({ local, dataDir, broadcast, dialog, getWin: () => win, getApiKey: () => (apiEngine ? apiEngine.keyForChild() : ''), hasApiKey: () => !!(apiEngine && apiEngine.hasKey()) }); app.on('will-quit', () => claudeEngine.stopAll()); } catch (e) { console.error('claude tab', e.message); }
// CLAUDE tab, API engine: the user's own Console API key (Settings > CLAUDE API), kept encrypted with safeStorage, main process only.
// Dev runs can swap in a fake client (HS_CLAUDE_API_FAKE = path to a module) so tests never call the real API or spend credit.
try {
  const fake = !app.isPackaged && process.env.HS_CLAUDE_API_FAKE;
  const makeClient = fake ? (k) => new (require(path.resolve(fake)))({ apiKey: k })
    : (k) => { const A = require('@anthropic-ai/sdk'); return new (A.default || A)({ apiKey: k, maxRetries: 2 }); };
  apiEngine = require('./claude-api').attach({ local, dataDir, broadcast, safeStorage, dialog, getWin: () => win, getProjects: () => (claudeEngine ? claudeEngine.projects() : []), makeClient, ownerName: typeof owner.name === 'string' ? owner.name.trim().slice(0, 40) : '' });
  app.on('will-quit', () => apiEngine.stopAll());
} catch (e) { console.error('claude api', e.message); }
// CLAUDE tab > PROMPTER (renderer/claude-prompter.js): the prompter skill's on/off switch, voice-typing names, corrections log
try { require('./prompter').attach({ local, dataDir, logRel: typeof owner.prompterLog === 'string' ? owner.prompterLog : '', section: typeof owner.prompterSection === 'string' ? owner.prompterSection : '' }); } catch (e) { console.error('prompter', e.message); }
// CLAUDE tab's notes tools (renderer/claude-tools.js): the same everyday-notes-only rules as the phone link
// (src/phone-notes.js): never the journal, dated entries, or diary / password sections.
local.claudeNotes = async (_e, op, a, b) => {
  if (op === 'list') {
    const r = await phoneNotesApi.phoneNotes(true); if (r.locked) return r;
    const q = String(a || '').trim();
    if (q) { const ids = new Set(api.notesSearch(q)); r.notes = r.notes.filter((n) => ids.has(n.id)); }
    return { notes: r.notes.slice(0, 40), total: r.notes.length };
  }
  if (op === 'read') return phoneNotesApi.phoneNote(a);
  if (op === 'new') return phoneNotesApi.phoneNoteNew(a, b);
  if (op === 'append') {
    const n = await phoneNotesApi.phoneNote(a); if (n.locked) return n;
    return phoneNotesApi.phoneNoteSave(a, { body: `${String(n.body || '').replace(/\s+$/, '')}\n\n${String(b || '').slice(0, 20000)}\n`, base: n.updated });
  }
  throw new Error('unknown notes call');
};

// CLAUDE BRIDGE (src/claude-bridge.js): Claude threads outside the app read TO-DO / everyday notes. Off unless switched on
// in Settings; `local` only, so the phone link cannot switch it. A test profile keeps its file inside that profile.
const bridge = require('./claude-bridge')({
  dir: app.isPackaged && !process.argv.some((a) => a.startsWith('--user-data-dir')) ? path.join(os.homedir(), '.hyperspace') : dataDir,
  getMode: () => (!liteBoot && require('./claude-bridge').MODES.includes(config.claudeBridge) ? config.claudeBridge : 'off'),
  getTodo: () => api.todoGet(), notesApi: phoneNotesApi, searchIds: (q) => api.notesSearch(q),
});
local.claudeBridgeGet = () => bridge.status();
local.claudeBridgeSet = async (_e, mode) => {
  if (!require('./claude-bridge').MODES.includes(mode)) throw new Error('unknown bridge setting');
  config.claudeBridge = mode; saveConfig();
  await bridge.start();
  return bridge.status();
};
app.on('will-quit', () => bridge.stop());

ipcMain.handle('api', (e, name, args) => {
  if (!ownPage(e.senderFrame?.url)) throw new Error('not allowed from this page');
  if (local[name]) return local[name](e, ...(args || []));
  if (typeof name !== 'string' || !Object.hasOwn(api, name) || typeof api[name] !== 'function') throw new Error('no such call ' + name);
  return api[name](...(args || []));
});
ipcMain.on('win', (e, action) => { if (ownPage(e.senderFrame?.url)) local.win(e, action); });

// ---------- window ----------
function createWindow() {
  // fits small or zoomed screens (1366×768, or 1080p at 150%): never bigger than the space Windows leaves
  const wa = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1500, wa.width), height: Math.min(940, wa.height), minWidth: Math.min(960, wa.width), minHeight: Math.min(560, wa.height),
    frame: false, backgroundColor: '#000400', title: 'HYPERSPACE',
    show: !(!app.isPackaged && process.env.HS_SNAPSHOT),
    icon: path.join(ROOT, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false,
      backgroundThrottling: !process.env.HS_SNAPSHOT, // test captures may run behind other windows
      autoplayPolicy: 'no-user-gesture-required', // the startup animation's synthesized sound
    },
  });
  try { require('./spell').attach(win, local); } catch (e) { console.error('spell check', e.message); }
  win.loadFile(path.join(ROOT, 'renderer', 'index.html'), process.env.HS_SNAPSHOT && !process.env.HS_REALGATE ? { query: { intro: process.env.HS_INTRO || 'silent' } } : {}); // HS_REALGATE (dev only): no ?intro, so the first-run gate (RED PILL START) takes its real path
  win.webContents.on('did-finish-load', () => { if (instantPending) setTimeout(skipIntro, 50); }); // NitroSense key double tap while starting
  // a fresh launch comes up on top too (the intro plays on its own)
  if (!process.env.HS_SNAPSHOT) win.once('ready-to-show', () => summon(false));
  win.on('closed', () => {
    win = null;
    if (vjWin && !vjWin.isDestroyed()) vjWin.close();
    if (popWin && !popWin.isDestroyed()) popWin.destroy(); // hidden windows would keep the app alive
    stopSpout();
    stopWall();
    // closing the main window quits: popped-out tabs go with it
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.destroy();
  });

  // Dev aid: HS_SNAPSHOT=<file.png> saves a screenshot after boot, then quits.
  if (process.env.HS_SNAPSHOT) {
    // dev test runs must never pop up over what you're doing: show the window far off-screen, without taking focus
    // (a hidden window paints too slowly for screenshots). Tests that need real key input call win.show() themselves.
    win.setPosition(-32000, -32000); win.showInactive();
    win.webContents.setAudioMuted(true); // and silent: checks that play a track (HS_LIBCHECK_LOAD) must not make a sound
    const log = [];
    if (process.env.HS_SIZE) { const [w, h] = process.env.HS_SIZE.split(',').map(Number); win.setMinimumSize(320, 480); win.setSize(w, h); }
    win.webContents.on('console-message', (e, level, message) => log.push(e.message || message));
    if (process.env.HS_EVAL || process.env.HS_FX) {
      win.webContents.on('did-finish-load', () => win.webContents.executeJavaScript(
        `${process.env.HS_FX ? `fxLevel='${process.env.HS_FX}';applyFx();` : ''}${process.env.HS_EVAL || ''}`).catch((e) => log.push('eval: ' + e.message)));
    }
    setTimeout(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.HS_SNAPSHOT, img.toPNG());
      log.push('core: ' + JSON.stringify(core.status));
      fs.writeFileSync(process.env.HS_SNAPSHOT + '.log', log.join('\n'));
      app.quit();
    }, Number(process.env.HS_SNAPSHOT_DELAY || 9000));
  }
}

// One HYPERSPACE at a time: a second launch just brings the existing window forward.
// A self-relaunch (GPU switch) may start before the old instance has let go, so it retries briefly.
let gotLock = !!process.env.HS_SNAPSHOT || app.requestSingleInstanceLock();
// The HYPERSPACE holding the lock writes a heartbeat every 3 s. If it has gone quiet for 30 s it's frozen:
// end it and take over, drawing safely (a frozen HYPERSPACE has so far always been the graphics process).
function frozenHolder() {
  try {
    const h = JSON.parse(fs.readFileSync(heartFile, 'utf8'));
    if (!h.pid || h.pid === process.pid || Date.now() - h.t < 30000) return null;
    const out = require('child_process').execFileSync('tasklist', ['/FI', `PID eq ${h.pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 5000 }).toString();
    return /HYPERSPACE\.exe|electron\.exe/i.test(out) ? h.pid : null;
  } catch { return null; }
}
if (!gotLock) {
  const pid = frozenHolder();
  if (pid) {
    try { process.kill(pid); } catch {}
    rememberSafe('the last HYPERSPACE froze');
    if (!safeDrawing) { safeDrawing = true; app.disableHardwareAcceleration(); }
    if (!process.argv.includes('--relaunched')) process.argv.push('--relaunched'); // wait for it to let go of the lock
  }
}
// "--quit" with no HYPERSPACE running: nothing to stop (with one running, it got the message in second-instance)
if (gotLock && process.argv.includes('--quit') && !process.env.HS_SNAPSHOT) { app.exit(0); }
const beat = () => fs.writeFile(heartFile, JSON.stringify({ pid: process.pid, t: Date.now() }), () => {});
if (gotLock && !process.env.HS_SNAPSHOT) { beat.started = true; beat(); setInterval(beat, 3000); }
async function ensureLock() {
  if (gotLock || !process.argv.includes('--relaunched')) return gotLock;
  for (let i = 0; i < 24 && !gotLock; i++) {
    await new Promise((r) => setTimeout(r, 250));
    gotLock = app.requestSingleInstanceLock();
  }
  return gotLock;
}
// Launching again (desktop icon, NitroSense key) summons the window: over whatever you're looking at, focused,
// with the startup animation played again. Windows won't let a background app jump in front on its own, so it
// goes "always on top" for a moment while it takes focus, then back to a normal window.
// The assistant hotkey (default Ctrl+Space) works system-wide while HYPERSPACE is running: it brings the window up
// (restoring it from minimised / the tray) and opens the White Rabbit assistant palette. If another app already owns
// the key, registration fails: we say so in Settings > THE WHITE RABBIT and Ctrl+Space still works inside the app.
let assistKey = { key: '', ok: false, error: '' };
function assistKeyApply() {
  try { if (assistKey.key) globalShortcut.unregister(assistKey.key); } catch {}
  const key = config.assistHotkey === undefined ? 'CommandOrControl+Space' : String(config.assistHotkey || '');
  assistKey = { key, ok: false, error: '' };
  if (!key) return { ...assistKey };
  // the assistant is the White Rabbit's (modules/fun): without that module, leave the key free (LITE keeps it as before)
  if (!liteBoot && !modules.list.some((m) => m.id === 'fun')) { assistKey.error = 'needs the FUN module'; return { ...assistKey }; }
  if (process.env.HS_SNAPSHOT) { assistKey.error = 'off in dev snapshot runs'; return { ...assistKey }; } // never steal focus in tests
  try {
    assistKey.ok = globalShortcut.register(key, assistKeyFire) && globalShortcut.isRegistered(key);
    if (!assistKey.ok) { assistKey.error = 'taken by another app'; console.warn('assistant hotkey', key, 'could not be registered'); }
  } catch (e) { assistKey.error = String(e && e.message || e).slice(0, 80); console.warn('assistant hotkey', e); }
  return { ...assistKey };
}
function assistKeyFire() {
  try {
    if (serverBoot) { becomeFull(); return; }
    if (!win || win.isDestroyed()) { createWindow(); return; }
    const front = win.isVisible() && !win.isMinimized() && win.isFocused();
    if (!front) summon(false);
    win.webContents.executeJavaScript(`window.twr && twr.assistant && twr.assistant.hotkey(${front})`).catch(() => {});
  } catch (e) { console.warn('assistKeyFire', e); }
}
function summon(replay) {
  if (serverBoot) { becomeFull(); return; } // (the background link has no window: the full app opens instead)
  // the main window was closed while the side dock kept the app running: open a fresh one (it summons itself)
  if (!win || win.isDestroyed()) { createWindow(); return; }
  if (win.isMinimized()) win.restore();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.show();
  win.moveTop();
  app.focus({ steal: true });
  win.focus();
  setTimeout(() => { if (win && !win.isDestroyed()) win.setAlwaysOnTop(false); }, 1200);
  if (replay) win.webContents.send('ev', 'summon', {});
}
// Windows notifications from HYPERSPACE (and its add-ons via ctx.notify). A click brings the window forward and opens the
// part it is about: view = a side-menu page, item = something on it (a to-do id in LISTS). onClick (optional) runs after.
// Each one is kept referenced until it is clicked or closed: a garbage-collected Notification ignores its click.
const liveNotes = new Set();
function osNotify({ title, body, silent = true, view, item, onClick } = {}) {
  try {
    const { Notification } = require('electron');
    if (!Notification.isSupported() || (!app.isPackaged && (process.env.HS_SNAPSHOT || process.env.HS_SERVER))) return false; // test runs never pop anything up
    const n = new Notification({ title: String(title || 'HYPERSPACE').slice(0, 120), body: String(body || '').slice(0, 250), silent: silent !== false });
    const drop = () => liveNotes.delete(n);
    n.on('click', () => {
      drop();
      if (view) { // the user clicked it: coming forward is what they asked for
        summon(false);
        setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.send('ev', 'open-target', { view: String(view), item: item == null ? null : String(item) }); }, 300);
      }
      if (onClick) try { onClick(); } catch {}
    });
    n.on('close', drop); n.on('failed', drop);
    liveNotes.add(n); setTimeout(drop, 6 * 3600e3); // Action Center keeps old ones; don't hold them forever
    n.show();
    return true;
  } catch { return false; }
}
// nsKey.action: 'summon' (default) | 'dock' | 'both'. The key agent starts a second HYPERSPACE; its trigger count tells us it was the Nitro key.
let lastKeyTriggers = 0;
// Double tap on the NitroSense key: the key agent launches again with --instant = come up NOW, no intro animation.
// If HYPERSPACE is still starting (first tap opened it), the intro is skipped as soon as the page has loaded.
let instantPending = process.argv.includes('--instant');
function skipIntro() {
  if (!win || win.isDestroyed() || win.webContents.isLoading()) { instantPending = true; return; }
  instantPending = false;
  win.webContents.executeJavaScript('try { window.INTRO && window.INTRO.skipNow(); } catch (e) {}').catch(() => {});
}
app.on('second-instance', (_e, argv) => {
  argv = Array.isArray(argv) ? argv : [];
  // QUIET QUIT (installers, scripts): "HYPERSPACE.exe --quit" stops whatever HYPERSPACE runs, window or background link
  if (argv.includes('--quit')) { quitAll(); return; }
  if (sendFromArgs(argv)) return; // right-click > Send to phone: nothing pops up
  // a sign-in start (--server) while HYPERSPACE already runs: nothing to do
  if (argv.includes('--server')) return;
  // the background link runs and HYPERSPACE was opened normally: swap it for the full app
  if (serverBoot) { becomeFull(); return; }
  if (argv.includes('--instant')) {
    if (!win || win.isDestroyed() || win.webContents.isLoading()) { instantPending = true; return; } // still starting
    summon(false); skipIntro(); setTimeout(() => dock.raise(), 300);
    return;
  }
  // A second launch while HYPERSPACE is still starting or its intro is playing = the second tap of a double tap
  // (the key helper doesn't always see the second NitroSense process): skip the intro, like --instant.
  if (!win || win.isDestroyed() || win.webContents.isLoading()) { instantPending = true; return; }
  win.webContents.executeJavaScript('!!(window.INTRO && window.INTRO.running)').catch(() => false).then((introOn) => {
    if (introOn) { summon(false); skipIntro(); setTimeout(() => dock.raise(), 300); return; }
    const t = keyStatus().triggers || 0, fromKey = t > lastKeyTriggers; lastKeyTriggers = t;
    const act = nsCfg().action || 'summon';
    if (fromKey && act !== 'summon') { dock.toggle(); if (act === 'dock') return; }
    summon(true);
    setTimeout(() => dock.raise(), 1400);
  });
});

// Refuse debugger / V8 switches typed on the launch command line. Checks process.argv (what was actually launched),
// not app.commandLine: LITE adds its own js-flags switch above, and checking that made every LITE launch quit at once (2026-11-23).
const BAD_SWITCH = /^--(remote-debugging-port|remote-debugging-pipe|inspect|inspect-brk|js-flags)(=|$)/i;
if (app.isPackaged && process.argv.slice(1).some((a) => BAD_SWITCH.test(a))) app.exit(1);
app.whenReady().then(async () => {
  if (!process.env.HS_SNAPSHOT && !serverBoot) updater.start(); // (the full app looks for updates; the background link doesn't)
  if (!(await ensureLock())) { app.quit(); return; }
  if (process.argv.includes('--quit')) { app.exit(0); return; } // (took the lock from a frozen one: nothing left to stop)
  if (!process.env.HS_SNAPSHOT && !beat.started) { beat.started = true; beat(); setInterval(beat, 3000); } // (took over a frozen one)
  if (safeDrawing && safeInfo) setTimeout(() => broadcast('toast', `SAFE DRAWING · ${safeInfo.reason.toUpperCase()} · THE GRAPHICS CARD COMES BACK BY ITSELF IN A FEW HOURS`), 6000);
  bridge.start().catch((e) => console.error('claude bridge', e.message)); // (only the copy holding the one-at-a-time lock)
  // no hidden default menu: its accelerators (Ctrl+W closes, Ctrl+R reloads) would steal the tab shortcuts
  Menu.setApplicationMenu(null);
  // NOTES locks itself when Windows locks or the laptop sleeps
  const { powerMonitor } = require('electron');
  powerMonitor.on('lock-screen', () => notes.lock('Windows locked'));
  powerMonitor.on('on-battery', () => keepAwake());
  powerMonitor.on('on-ac', () => keepAwake());
  setInterval(keepAwake, 5 * 60e3).unref?.();
  powerMonitor.on('suspend', () => notes.lock('the laptop went to sleep'));
  for (const ev of ['suspend', 'resume']) powerMonitor.on(ev, () => laptopPower.cancel('Cancelled: the laptop went to sleep')); // (a countdown never goes on after a sleep)
  // Sleep: the phone link stops and forgets which network it was on (it may wake up somewhere else).
  // Waking up: once the Wi-Fi is back and checked, it starts afresh on its own; before, the phone often couldn't
  // reach the laptop again until HYPERSPACE or the PC was restarted.
  powerMonitor.on('suspend', () => { if (!config.remote?.enabled) return; network = null; netSig = null; remote.stop(); });
  powerMonitor.on('resume', () => {
    wokeAt = Date.now();
    setTimeout(() => { if (config.remote?.enabled) watchNetwork(true).catch(() => {}); }, 4000);
  });
  const openNotesNow = () => notes.openNotes().then((ok) => { if (ok) { broadcast('notes-state', notesState()); drainNotesInbox('start').catch((e) => inboxStatus('error ' + e.message)); } else inboxStatus('start: NOTES did not open by itself'); }).catch((e) => inboxStatus('start error ' + e.message));
  if (serverBoot) openNotesNow(); // (with a window: once it is on screen, below)
  setInterval(() => drainNotesInbox().catch((e) => inboxStatus('error ' + e.message)), 30000);
  slowLoop();
  if (config.startup?.onSignIn) applyStartup(); // keeps the entry pointing at this install (never creates one on its own)
  if (serverBoot) {
    // BACKGROUND PHONE LINK: no window, no RAM toasts, no hotkeys. Only what the phone needs.
    // (HyperCore never starts as admin here: that would put a Windows admin prompt on screen at sign-in)
    core.start({ ...config.core, elevate: false, useTask: false });
    applyRemote();
    if (!config.remote?.enabled) console.warn('HYPERSPACE --server: the phone link is off in PHONE LINK, so there is nothing to serve');
    if (!app.isPackaged && process.env.HS_SERVER && process.env.HS_LOCK_AFTER) setTimeout(() => notes.lock('Windows locked'), +process.env.HS_LOCK_AFTER); // dev check: phone NOTES after a lock
    return;
  }
  createWindow();
  // NOTES opens once the window is up: reading its key can wait on KDE Wallet's password box, and that held the window back
  { let t = 0; const once = () => { if (t) { clearTimeout(t); t = 0; openNotesNow(); } }; t = setTimeout(once, 5000); win.once('ready-to-show', () => setTimeout(once, 200)); }
  // RAM >= 85%: a toast on every screen; a click opens OPERATIONS
  require('./ramwatch').start({ dataDir, openOps: () => { if (!process.env.HS_SNAPSHOT) summon(false); setTimeout(() => win && !win.isDestroyed() && win.webContents.send('ev', 'open-view', 'nexus'), 300); }, procs: () => getProcesses({}) });
  core.start(process.env.HS_SNAPSHOT ? { elevate: false } : config.core);
  applyRemote();
  router.configure(config.router);
  tagger.configure(config.tagger);
  if (!liteBoot) watchMusic(); // LITE: MUSIC is off, so its folder watcher stays off too
  // background renderers wait until the launch burst (intro, core start, add-ons) is over: a 4K Spout feed is a
  // second hidden renderer on the graphics card plus a 33 MB copy per frame, and starting it 8 s in made opening
  // HYPERSPACE drag the whole laptop (2026-11-18). 45 s in, nobody is waiting on the window any more.
  if (config.spout?.enabled) { spout.error = null; broadcast('spout', { ...spoutStatus(), enabled: true }); }
  if (!liteBoot) setTimeout(() => { spoutTick(); setInterval(spoutTick, 5000); }, process.env.HS_SNAPSHOT ? +(process.env.HS_SPOUT_DELAY || 0) : 45000);
  // auto-start with HYPERSPACE: off means the wallpaper stays off until switched on again
  if (config.wallpaper?.enabled && config.wallpaper.autostart === false) { config.wallpaper.enabled = false; saveConfig(); }
  wall.battery = powerMonitor.isOnBatteryPower();
  powerMonitor.on('on-battery', () => { wall.battery = true; checkCovered(); });
  powerMonitor.on('on-ac', () => { wall.battery = false; checkCovered(); });
  powerMonitor.on('lock-screen', () => { wall.locked = true; checkCovered(); });
  powerMonitor.on('suspend', () => { wall.locked = true; checkCovered(); });
  powerMonitor.on('unlock-screen', () => { wall.locked = false; checkCovered(); });
  powerMonitor.on('resume', () => { wall.locked = false; checkCovered(); });
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => { broadcast('wallpaper', wallStatus()); wallRebuildSoon(); });
  if (!liteBoot) setTimeout(startWall, process.env.HS_SNAPSHOT ? 0 : 8000); // LITE: no live wallpaper
  if (nsCfg().enabled) { // a key agent left running by an older install keeps the old rules: restart it once per new HyperCore build
    let stamp = ''; try { stamp = String(Math.floor(fs.statSync(coreExe).mtimeMs)); } catch {}
    const same = !stamp || nsCfg().agentStamp === stamp;
    applyKeyAgent(!same).then(() => { if (!same) { config.nsKey = { ...nsCfg(), agentStamp: stamp }; saveConfig(); } }).catch(() => {});
  }
  if (!liteBoot && dock.cfg().enabled && (!process.env.HS_SNAPSHOT || process.env.HS_DOCKTEST)) { // LITE: no side dock window (Ctrl+Alt+D still opens it)
    vpn.start();
    if (process.env.HS_SNAPSHOT) setTimeout(() => dock.apply(), 0);
    else {
      // wait for the intro to finish (body.booting gone), at most 12 s; no wait when the intro is off or lite
      const introOff = false; // intro 'off' / lite: body.booting never appears, so the poll below passes at once
      const t0 = Date.now(); let started = false;
      const go = () => { if (started) return; started = true; dock.apply(); };
      const poll = setInterval(async () => {
        if (started) return clearInterval(poll);
        let done = Date.now() - t0 > 12000 || introOff;
        try { if (!done && win && !win.isDestroyed()) done = await win.webContents.executeJavaScript("document.readyState==='complete' && !!document.body && !document.body.classList.contains('booting')"); } catch {}
        if (done) { clearInterval(poll); setTimeout(go, 600); }
      }, 500);
    }
  }
  try { if (!process.env.HS_SNAPSHOT) globalShortcut.register(config.dockHotkey || 'CommandOrControl+Alt+D', () => dock.toggle()); } catch {}
  assistKeyApply(); // Ctrl+Space (or the user's key) opens the assistant from anywhere
  // the key watcher can be ended from outside (an installer run from a script, Task Manager): bring it back
  if (!process.env.HS_SNAPSHOT) setInterval(() => { if (nsCfg().enabled && !keyStatus().running) applyKeyAgent(false); }, 60000);
  protocol.handle('hsmedia', async (req) => {
    // hsmedia://track/<id> · art/<id> · vjimg/<file> · asset/<file>
    const u = new URL(req.url);
    const id = decodeURIComponent(u.pathname.slice(1));
    const inDir = (dir) => { const p = path.join(dir, path.basename(id)); return fs.existsSync(p) ? p : null; };
    const file = u.host === 'track' ? lib.paths.get(id)
      : u.host === 'art' ? lib.art.get(id) || scArt(id)
        : u.host === 'vjimg' ? inDir(vjImgDir)
          : u.host === 'asset' ? inDir(path.join(ROOT, 'assets')) : null;
    if (!file) return new Response('not in the library', { status: 404 });
    try { return await serveFile(file, req.headers.get('range')); } catch (e) { return new Response(e.message, { status: 404 }); }
  });
  // Global hotkeys: Ctrl+Alt+Shift so they never steal common app shortcuts. Off in snapshot runs.
  if (!process.env.HS_SNAPSHOT) {
    globalShortcut.register('CommandOrControl+Alt+Shift+M', () => broadcast('hotkey', 'mic'));
    globalShortcut.register('CommandOrControl+Alt+Shift+C', () => broadcast('hotkey', 'cam'));
  }
});
app.on('will-quit', () => globalShortcut.unregisterAll());
function shutdown() {
  quitting = true;
  saveThermal(true);
  router.stop();
  if (popWin && !popWin.isDestroyed()) popWin.destroy();
  core.stop(); // core restores fans to auto + clears GPU clock locks when the socket closes
  remote.stop();
  hw.stopHelper();
}
// (switches that belong to one launch only, never carried into the next one)
const ONE_LAUNCH = new Set(['--relaunched', '--instant', '--server', '--quit', '--hs-safe-gpu', '--startup']);
function relaunchAs(server) {
  const args = [...process.argv.slice(1).filter((a) => !ONE_LAUNCH.has(a)), '--relaunched', ...(server ? ['--server'] : [])];
  // (dev test runs write down what would start instead of starting it: a full app would open a window)
  if (!app.isPackaged && process.env.HS_RELAUNCH_LOG) { try { fs.appendFileSync(process.env.HS_RELAUNCH_LOG, JSON.stringify({ at: Date.now(), args }) + '\n'); } catch {} return; }
  app.relaunch({ args });
}
let fullQuit = process.argv.includes('--quit');
app.on('before-quit', () => { fullQuit = true; }); // app.quit() from anywhere (updater, Windows signing out) never drops back
// back to the background phone link instead of quitting: only with the switch on, the link on, no update waiting to
// install, and never from a quit that asked for everything to stop
const dropBack = () => !fullQuit && !serverBoot && !!config.remote?.background && !!config.remote?.enabled && updater.state?.status !== 'ready' && (!process.env.HS_SNAPSHOT || (!app.isPackaged && !!process.env.HS_RELAUNCH_LOG));
app.on('window-all-closed', () => {
  if (serverBoot) return; // (the background link has no windows to close: a stray one closing never quits it)
  const back = dropBack();
  shutdown();
  if (back) relaunchAs(true);
  app.quit();
});
function quitAll() { fullQuit = true; shutdown(); app.quit(); }
// the full app was asked for while the background link runs: hand over to a full launch of the same program
function becomeFull() {
  if (!serverBoot || becomeFull.done) return;
  becomeFull.done = true;
  shutdown();
  relaunchAs(false);
  app.quit();
}
// "starts at Windows sign-in": a Run entry of its own (never touches the HYPERSPACE Key entry), installed app only
const SERVER_LOGIN = 'HYPERSPACE Phone Link';
function applyServerLogin() {
  if (!app.isPackaged || process.env.HS_SNAPSHOT || process.env.CLAUDECODE) return false;
  try { app.setLoginItemSettings({ openAtLogin: !!config.remote?.background, path: process.execPath, args: ['--server'], name: SERVER_LOGIN }); return true; } catch { return false; }
}
function serverState() {
  let atSignIn = false;
  if (app.isPackaged) { try { atSignIn = !!app.getLoginItemSettings({ path: process.execPath, args: ['--server'], name: SERVER_LOGIN }).openAtLogin; } catch {} }
  return { on: !!config.remote?.background, atSignIn, server: serverBoot, linkOn: !!config.remote?.enabled, dev: !app.isPackaged };
}
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_CRATE2) { // dev check: MUSIC section tiles, Alt+1/2/3, coach strip, big play button (off-screen)
  setTimeout(async () => {
    const dir = process.env.HS_CRATE2, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `c2-${n}.png`), (await w.webContents.capturePage()).resize({ width: 900 }).toPNG());
      const alt = (k) => js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', altKey: true, bubbles: true }))`);
      await wait(2500); await js(`document.body.click()`); await wait(1500);
      out.nav = await js(`document.querySelector('.nav[data-view="crate"] span').textContent`);
      await js(`document.querySelector('.nav[data-view="crate"]').click()`); await wait(1500); await shot('1-lib');
      out.coach = await js(`!document.querySelector('#cr-coach').classList.contains('hidden')`);
      await alt('2'); await wait(800); out.dj = await js(`document.querySelector('#view-crate').dataset.section + ' ' + CRATE.C.mode`); await shot('2-dj');
      await alt('3'); await wait(800); out.vj = await js(`document.querySelector('#view-crate').dataset.section + ' ' + HS.inVJ()`); await shot('3-vj');
      await alt('1'); await wait(800); out.lib = await js(`document.querySelector('#view-crate').dataset.section + ' ' + CRATE.C.mode`);
      out.big = await js(`document.querySelector('#cr-playall').textContent`);
      await js(`document.querySelector('#cr-coach-x').click()`); out.coachGone = await js(`document.querySelector('#cr-coach').classList.contains('hidden') + ' ' + localStorage.getItem('hs-crate-coach')`);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'crate2.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}

if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_DJKEYS) { // dev check: DJ PERFORMANCE keyboard control, ADD MUSIC menu, 4 decks (off-screen)
  setTimeout(async () => {
    const dir = process.env.HS_DJKEYS, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `dj-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      const key = (k, o = {}) => js(`(() => { const e = new KeyboardEvent('keydown', Object.assign({ key: ${JSON.stringify(k)}, code: ${JSON.stringify(o.code || '')}, bubbles: true, cancelable: true }, ${JSON.stringify(o.init || {})})); const leaked = []; const l = () => leaked.push(1); document.addEventListener('keydown', l); document.body.dispatchEvent(e); document.removeEventListener('keydown', l); return { prevented: e.defaultPrevented, leaked: leaked.length }; })()`);
      await wait(2500); await js(`document.body.click()`); await wait(1500);
      await js(`document.querySelector('.nav[data-view="crate"]').click()`); await wait(1500);
      await js(`document.getElementById('intro')?.remove(); document.querySelectorAll('.welcome, #welcome, #wn-modal').forEach((x) => x.remove())`); await wait(300);
      await js(`document.querySelector('#cr-add').click()`); await wait(300); await shot('1-addmenu');
      out.menuOpen = await js(`!document.querySelector('.cr-addmenu').classList.contains('hidden')`);
      await js(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
      await js(`document.querySelector('#cr-djcta').click()`); await wait(1000);
      out.mode = await js(`CRATE.C.mode`);
      out.unarmed = await key('x');
      await js(`document.querySelector('#dj-kb .kb-title').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
      out.armed = await js(`document.querySelector('#dj-kb').classList.contains('armed')`);
      out.k = await key('x', { code: 'KeyX' });
      out.k2 = await key('2', { code: 'Digit2' }); out.deck2 = await js(`document.querySelector('#kb-deck').textContent`);
      out.k3 = await key('3', { code: 'Digit3' }); out.deck3 = await js(`document.querySelector('#kb-deck').textContent`);
      await js(`document.querySelector('#dj-adddeck').click(); document.querySelector('#dj-adddeck').click()`); await wait(300);
      out.decks = await js(`CRATE.E.decks.length`);
      await key('4', { code: 'Digit4' }); out.deck4 = await js(`document.querySelector('#kb-deck').textContent`);
      await key('ArrowUp', { code: 'ArrowUp' }); out.skip = await js(`document.querySelector('#kb-skip').textContent`);
      await key('*', { code: 'Digit8', init: { shiftKey: true } }); out.bstep = await js(`document.querySelector('#kb-bpm').textContent`);
      await key('/', { code: 'Slash' }); out.bstep2 = await js(`document.querySelector('#kb-bpm').textContent`);
      await key('+', { code: 'Equal', init: { shiftKey: true } }); out.pitch = await js(`CRATE.E.decks[3].pitch`);
      await shot('2-armed');
      await key('Escape', { code: 'Escape' }); out.afterEsc = await js(`document.querySelector('#dj-kb').classList.contains('armed')`);
      out.after = await key('x', { code: 'KeyX' });
      await js(`document.querySelector('#dj-kb').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
      await js(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
      out.afterOutside = await js(`document.querySelector('#dj-kb').classList.contains('armed')`);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'djkeys.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
// dev check: run an outside test script in the main process (real mouse/key input via sendInputEvent), off-screen only
if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_HARNESS) app.whenReady().then(() => require(process.env.HS_HARNESS)({ app, BrowserWindow }));

if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_LIBCHECK) { // dev check: empty library -> SCAN MY MUSIC / drop -> tracks in LIBRARY and DJ PERFORMANCE -> load, decode, waveform, play (off-screen; use HS_MUSIC_DIR + HS_USERDATA temp dirs)
  setTimeout(async () => {
    const dir = process.env.HS_LIBCHECK, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `lc-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      const state = () => js(`JSON.stringify({ n: CRATE.C.lib && CRATE.C.lib.tracks.length, exists: CRATE.C.lib && CRATE.C.lib.tracks.filter(t => t.exists).length, folderTracks: CRATE.C.lib && CRATE.C.lib.tracks.filter(t => t.folder).length, src: CRATE.C.lib && CRATE.C.lib.source, err: CRATE.C.lib && CRATE.C.lib.error, folders: CRATE.C.lib && CRATE.C.lib.folders.length, files: CRATE.C.lib && CRATE.C.lib.files, scan: CRATE.C.lib && CRATE.C.lib.scan, listLen: CRATE.C.list.length, srcTxt: document.querySelector('#cr-src').textContent, emptyBox: !!document.getElementById('cr-emptybox'), tipShown: !document.getElementById('dj-tip').classList.contains('hidden') })`);
      await wait(2500); await js(`document.body.click()`); await wait(1500);
      await js(`document.getElementById('intro')?.remove(); document.querySelectorAll('.welcome, #welcome, #wn-modal').forEach((x) => x.remove())`);
      const t0 = Date.now();
      await js(`document.querySelector('.nav[data-view="crate"]').click()`);
      for (let k = 0; k < 120; k++) { await wait(500); if (await js(`!!CRATE.C.lib`)) break; }
      out.loadMs = Date.now() - t0; out.musicDir = musicDir + ' exists=' + fs.existsSync(musicDir); await wait(1500);
      out.start = await state(); await shot('1-lib');
      await js(`document.querySelector('#cr-djcta').click()`); await wait(1500);
      out.djStart = await state(); out.djBox = await js(`JSON.stringify(document.querySelector('#cr-body').getBoundingClientRect().height)`); await shot('2-dj');
      if (process.env.HS_LIBCHECK_DROP) { // an Explorer drop of a folder: the API the drop handler calls, then a synthetic drop event for the overlay wiring
        out.dragOverlay = await js(`(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.wav')); document.getElementById('view-crate').dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true })); return document.querySelector('.crate').classList.contains('drop-files'); })()`);
        await js(`document.getElementById('view-crate').dispatchEvent(new DragEvent('dragleave', { bubbles: true }))`);
        out.drop = JSON.stringify(await api.libDropPaths([process.env.HS_LIBCHECK_DROP, path.join(process.env.HS_LIBCHECK_DROP, 'nope.txt')]));
      }
      if (process.env.HS_LIBCHECK_SCAN) {
        await js(`document.querySelector('[data-em="scan"]').click()`); await wait(4000);
        out.afterScan = await state(); await shot('3-scanned');
      } else { await js(`document.querySelector('#cr-refresh').click()`); await wait(2500); out.afterScan = await state(); }
      out.found = await js(`JSON.stringify(CRATE.C.found)`);
      out.rows = await js(`document.querySelectorAll('#cr-rows .cr-tr').length`);
      out.ldBtns = await js(`document.querySelectorAll('#cr-rows .ld button').length`);
      if (process.env.HS_LIBCHECK_LOAD) {
        out.load = await js(`(async () => { const t = CRATE.C.list.find(t => t.exists && /Sine/.test(t.title)) || CRATE.C.list.find(t => t.exists); await CrateDJ.loadFree(t); await new Promise(r => setTimeout(r, 3000)); const d = CRATE.E.decks.find(d => d.track); return JSON.stringify({ title: t.title, deck: d && d.track && d.track.title, dur: d && d.el.duration, wave: !!(d && d.wave), ready: d && d.el.readyState, err: d && d.el.error && d.el.error.message }); })()`);
        out.dbl = await js(`(async () => { const r = document.querySelector('#cr-rows .cr-tr'); r.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await new Promise(r => setTimeout(r, 2500)); return CRATE.E.decks.filter(d => d.track).map(d => d.track.title).join(' | '); })()`);
        await js(`CRATE.E.decks.find(d => d.track).el.play().catch(e => window.__pe = String(e))`); await wait(1500);
        out.play = await js(`JSON.stringify({ ct: CRATE.E.decks.find(d => d.track).el.currentTime, paused: CRATE.E.decks.find(d => d.track).el.paused, pe: window.__pe || null })`);
        await shot('4-loaded');
      }
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'libcheck.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}

if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_BOOTCHECK) { // dev check for the module split: boots, lists modules + add-ons, clicks every menu button and every Settings page, records console errors per stop (off-screen; use HS_USERDATA + HS_NOTES_DIR temp dirs and HS_MODULES_DIR to pick the modules)
  setTimeout(async () => {
    const dir = process.env.HS_BOOTCHECK, out = { errors: [], stops: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    let stop = 'boot';
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.setAudioMuted(true);
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(`[${stop}] ${String(e.message).slice(0, 240)}`); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      await wait(2500); await js(`document.body.click()`); await wait(1000);
      await js(`document.getElementById('intro')?.remove(); document.querySelectorAll('.welcome, #welcome, #wn-modal').forEach((x) => x.remove())`);
      out.modules = await js(`(hs.modules || []).map((m) => m.id)`);
      out.addons = await js(`(hs.addons || []).map((a) => a.id)`);
      out.menu = await js(`[...document.querySelectorAll('.side > .nav')].filter((b) => !b.classList.contains('hidden') && b.offsetParent).map((b) => b.dataset.view)`);
      out.settingsPages = await js(`[...document.querySelectorAll('#set-tabs button')].filter((b) => !b.hidden).map((b) => b.dataset.st)`);
      for (const v of out.menu) {
        stop = v; await js(`document.querySelector('.side > .nav[data-view="${v}"]').click()`); await wait(1300);
        out.stops.push({ v, shown: await js(`HS.view`) });
      }
      await js(`showView('settings')`); await wait(800);
      for (const st of out.settingsPages) { stop = 'settings:' + st; await js(`document.querySelector('#set-tabs [data-st="${st}"]').click()`); await wait(500); }
      stop = 'end'; await js(`showView('nexus')`).catch(() => {}); await wait(800);
      fs.writeFileSync(path.join(dir, 'boot.png'), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'bootcheck.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}

if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_MUSICLIB) { // dev check: music-lib base module. MUSIC > LIBRARY, DJ and VJ render with it, and VJ still runs without it (HS_MODULES_DIR without modules/music-lib); off-screen, use HS_MUSIC_DIR + HS_USERDATA + HS_NOTES_DIR temp dirs
  setTimeout(async () => {
    const dir = process.env.HS_MUSICLIB, out = { errors: [] };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `ml-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      const alt = (k) => js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', altKey: true, bubbles: true }))`);
      const look = () => js(`JSON.stringify({ sec: document.querySelector('#view-crate').dataset.section, mode: window.CRATE ? CRATE.C.mode : null, view: HS.view, vjMode: document.body.classList.contains('vj-mode'), vjCanvas: !!document.querySelector('#vj-canvas'), stageW: Math.round(document.querySelector('#vj-stage')?.getBoundingClientRect().width || 0), rows: document.querySelectorAll('#cr-rows .cr-tr').length, srcTxt: document.querySelector('#cr-src')?.textContent, djDecks: document.querySelectorAll('#cr-dj .dj-deck').length, djShown: !!document.querySelector('#cr-dj') && getComputedStyle(document.querySelector('#cr-dj')).display !== 'none', tiles: [...document.querySelectorAll('#cr-secseg button')].filter(b => !b.hidden).map(b => b.dataset.sec).join(','), musicBar: !!document.querySelector('#view-crate .cr-player')?.offsetParent })`);
      await wait(2500); await js(`document.body.click()`); await wait(1500);
      await js(`document.getElementById('intro')?.remove(); document.querySelectorAll('.welcome, #welcome, #wn-modal').forEach((x) => x.remove())`);
      out.base = await js(`JSON.stringify({ musicLib: !!window.MusicLib, engine: !!window.CrateEngine, crate: !!window.CRATE, dj: !!window.CrateDJ, modules: (hs.modules || []).map(m => m.id), transport: !!(window.MusicLib && MusicLib.transport) })`);
      await js(`document.querySelector('.nav[data-view="crate"]').click()`);
      for (let k = 0; k < 60; k++) { await wait(500); if (await js(`!window.MusicLib || !!MusicLib.S.lib`)) break; }
      await wait(1500);
      out.opened = await look(); // which section MUSIC opened on (the first one whose module is there)
      await alt('1'); await wait(1200); out.lib = await look(); await shot('1-lib');
      out.store = await js(`window.MusicLib ? JSON.stringify({ n: MusicLib.tracks().length, same: window.CRATE ? CRATE.C.lib === MusicLib.S.lib : null, smart: MusicLib.smartLists().length, base: MusicLib.baseList({ kind: 'all' }).list.length, names: MusicLib.tracks()[0] ? MusicLib.names(MusicLib.tracks()[0]) : null, len: MusicLib.fmtLen(125) }) : null`);
      out.events = await js(`(async () => { if (!window.MusicLib) return null; let a = 0, b = 0; const u = MusicLib.on('lib-changed', () => a++); window.addEventListener('hs-crate-lib', () => b++, { once: true }); await MusicLib.load(true); MusicLib.emit('lib-changed', {}); u(); return a + '/' + b; })()`);
      await alt('2'); await wait(1500); out.dj = await look(); await shot('2-dj');
      await alt('3'); await wait(2500); out.vj = await look(); await shot('3-vj');
      // VJ module: the VJ PLAYER panel + bar button, VJ FULL, and whether the stage really draws (bright pixels in a capture)
      out.vjMod = await js(`JSON.stringify({ shell: !!HS.musicShell, vjHook: !!(HS.musicShell && HS.musicShell.vj), vjp: !!document.querySelector('#cr-vjwrap #view-vjplayer #vjp-open'), barBtn: !!document.querySelector('#vj-stage .vj-bar .vjp-barbtn'), help: !!document.querySelector('#vj-help'), photoFx: !!window.PHOTOFX, vjNext: !!(HS.actions && HS.actions.vjNext), scripts: [...document.scripts].map((s) => s.getAttribute('src') || '').filter((s) => /modules\\//.test(s)).map((s) => s.replace(/^.*modules\\//, '')) })`);
      if (await js(`HS.inVJ()`)) {
        const r = await js(`(() => { const s = document.querySelector('#vj-stage').getBoundingClientRect(); return [s.x, s.y, s.width, s.height].map(Math.round); })()`);
        const img = await w.webContents.capturePage({ x: r[0], y: r[1], width: Math.max(1, r[2]), height: Math.max(1, r[3]) }), bm = img.toBitmap(), n = bm.length / 4;
        let lit = 0; for (let i = 0; i < bm.length; i += 4 * 7) if (bm[i] + bm[i + 1] + bm[i + 2] > 90) lit++;
        out.vjDraw = { litPct: Math.round((lit / (n / 7)) * 1000) / 10 };
        await js(`document.querySelector('#cr-fill').click()`); await wait(1500);
        out.vjFull = await js(`JSON.stringify({ full: document.querySelector('.crate').classList.contains('vj-full'), mini: !document.querySelector('#cr-mini').classList.contains('hidden') })`); await shot('3b-vjfull');
        await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await wait(600);
        out.vjAfterEsc = await js(`document.querySelector('.crate').classList.contains('vj-full')`);
        await js(`showView('vjplayer')`); await wait(800); out.vjplayerView = await js(`HS.view + ' ' + HS.crateSection`);
      }
      await alt('5'); await wait(1200); out.photo = await look();
      await js(`showView('deck')`); await wait(1000); out.deck = await look(); await shot('3c-deck');
      await js(`showView('vj')`); await wait(1000); out.showVj = await js(`HS.view + ' ' + HS.crateSection`);
      await js(`document.querySelector('.nav[data-view="settings"]').click()`); await wait(1500);
      out.settings = await js(`(async () => { const btn = document.querySelector('#set-tabs [data-st="crate"]'); const r = { crateBtn: !btn.hidden }; if (!btn.hidden) { btn.click(); await new Promise(z => setTimeout(z, 800)); r.cards = [...document.querySelectorAll('#set-crate .set-card .panel-head')].map(h => h.textContent.replace(/\\s+/g, ' ').trim().slice(0, 24)); const m = document.querySelector('#set-mod-music-lib-display [data-kf="musical"]'); if (m) { m.click(); await new Promise(z => setTimeout(z, 300)); r.afterMusical = { store: MusicLib.S.keyFmt, crate: window.CRATE ? CRATE.C.keyFmt : null, toolbar: document.querySelector('#cr-keyfmt .on')?.dataset.v, saved: JSON.parse(localStorage.getItem('crate')).keyFmt }; if (window.CRATE) document.querySelector('#cr-keyfmt [data-v="camelot"]').click(); else MusicLib.setPrefs({ keyFmt: 'camelot' }); await new Promise(z => setTimeout(z, 300)); r.backViaToolbar = { store: MusicLib.S.keyFmt, card: document.querySelector('#set-mod-music-lib-display .on')?.dataset.kf }; } } return JSON.stringify(r); })()`);
      await shot('4-settings');
      // MUSIC PLAYER module + the private GET A TRACK add-on: + ADD menu entries, the GET modal, the grab* calls, DJ buttons
      out.player = await js(`(async () => { let grab; try { grab = 'jobs ' + (await hs.call('grabJobs')).jobs.length; } catch (e) { grab = 'ERR ' + String(e.message).slice(0, 80); }
        return JSON.stringify({ addMenu: [...document.querySelectorAll('.cr-addmenu [data-am]')].map(b => b.dataset.am).join(','), getModal: !!document.getElementById('get-modal'), grab,
          djcta: !!document.querySelector('#cr-djcta:not(.hidden)'), djModeBtn: !!document.querySelector('#cr-modes [data-mode="dj"]:not(.hidden)'), addons: (hs.addons || []).map(a => a.id).join(','), find: (window.hsModules?.findEntries() || []).map(e => e[0]).join(' | ') }); })()`);
      out.claudeTool = await js(`(async () => { try { const l = window.hsClaudeTools ? await window.hsClaudeTools.lib() : null; return l ? 'tracks ' + (l.tracks ? l.tracks.length : l.length) : 'no claude tools'; } catch (e) { return 'ERR ' + e.message; } })()`);
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'musiclib.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}

if (!app.isPackaged && process.env.HS_SNAPSHOT && process.env.HS_VJUI) { // dev check: VJ category tabs, click-again-to-turn-off, picture drop/paste/load (off-screen)
  setTimeout(async () => {
    const dir = process.env.HS_VJUI, out = { errors: [], pics: {} };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3 || e.level === 'error') out.errors.push(String(e.message).slice(0, 300)); });
      const js = (x) => w.webContents.executeJavaScript(x, true);
      const shot = async (n) => fs.writeFileSync(path.join(dir, `vj-${n}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG());
      const key = (k, o = {}) => js(`window.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: ${JSON.stringify(k)}, code: ${JSON.stringify(o.code || '')}, bubbles: true, cancelable: true }, ${JSON.stringify(o.init || {})})))`);
      const cfg = async () => (await js(`hs.call('config')`)).vj || {};
      const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
      await wait(2500); await js(`document.body.click()`); await wait(1000);
      await js(`document.getElementById('intro')?.remove(); document.querySelectorAll('.welcome, #welcome, #wn-modal').forEach((x) => x.remove())`);
      await js(`document.querySelector('.nav[data-view="crate"]').click()`); await wait(1200);
      await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', altKey: true, bubbles: true }))`); await wait(1000);
      out.inVJ = await js(`HS.inVJ()`);
      out.tabs = await js(`[...document.querySelectorAll('#vjc-tabs button')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join(' ')`);
      out.visibleSecs = await js(`[...document.querySelectorAll('.vjc-sec')].filter((d) => !d.hidden).map((d) => d.dataset.sec).join()`);
      await shot('1-scene');
      // keyboard category jump + remembered
      await key('5', { code: 'Digit5', init: { shiftKey: true } }); out.afterShift5 = await js(`[...document.querySelectorAll('.vjc-sec')].filter((d) => !d.hidden).map((d) => d.dataset.sec).join() + ' / ' + localStorage.getItem('hs-vj-cat')`);
      await shot('2-layers');
      // toggle-off: theme button, layer chip, seg
      await click('[data-cat="SCENE"]');
      const th = await js(`document.querySelector('[data-theme].on').dataset.theme`); out.theme = th;
      await click(`[data-theme="${th}"]`); await wait(300); out.afterThemeClick2 = (await cfg()).off;
      await click(`[data-theme="${th}"]`); await wait(300); out.afterThemeClick3 = (await cfg()).off;
      await click('[data-cat="LAYERS"]');
      await click('[data-lay="backdrop"]'); await wait(200); out.backdropClick = { off: (await cfg()).off, bd: (await cfg()).backdrop, cls: await js(`document.querySelector('[data-lay="backdrop"]').className`) };
      await click('[data-lay="backdrop"]'); await wait(200); out.backdropClick2 = { off: (await cfg()).off, bd: (await cfg()).backdrop };
      await click('[data-seg="kaleido"] [data-v="6"]'); await wait(200); out.k6 = (await cfg()).kaleido;
      await click('[data-seg="kaleido"] [data-v="6"]'); await wait(200); out.k6again = { off: (await cfg()).off, k: (await cfg()).kaleido };
      await click('[data-seg="kaleido"] [data-v="6"]'); await wait(200); out.k6third = (await cfg()).off;
      await click('#vjc-alloff'); await wait(300); out.allOff = (await cfg()).off.length; await shot('3-alloff');
      await click('#vjc-restore'); await wait(300); out.restored = (await cfg()).off;
      await click('[data-pad="blackout"]'); await wait(300); out.blackout = (await cfg()).off; await click('[data-pad="blackout"]'); await wait(200);
      await key('b'); await wait(200); out.bKey = (await cfg()).off; await key('b'); await wait(200);
      // pictures
      await click('[data-cat="PICTURES"]'); await wait(200);
      const files = fs.readdirSync(path.join(dir, 'imgs'));
      for (const f of files) {
        const b64 = fs.readFileSync(path.join(dir, 'imgs', f)).toString('base64');
        out.pics[f] = await js(`(async () => {
          const bin = Uint8Array.from(atob(${JSON.stringify(b64)}), (c) => c.charCodeAt(0));
          const ext = ${JSON.stringify(path.extname(f).toLowerCase())};
          const file = new File([bin], ${JSON.stringify(f)}, { type: { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif' }[ext] || '' });
          const dt = new DataTransfer(); dt.items.add(file);
          const before = (await hs.call('vjImages')).map((x) => x.name);
          document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
          await new Promise((r) => setTimeout(r, 1500));
          const after = (await hs.call('vjImages')).map((x) => x.name);
          const nn = after.filter((n) => !before.includes(n));
          const msg = document.getElementById('vj-imgmsg').textContent;
          let load = null;
          if (nn[0]) load = await new Promise((res) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { try { const c = document.createElement('canvas'); c.width = c.height = 4; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 4, 4); g.getImageData(0, 0, 1, 1);
            const gc = document.createElement('canvas'); const gl = gc.getContext('webgl'); const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); res('ok ' + im.naturalWidth + 'x' + im.naturalHeight + ' gl:' + gl.getError()); } catch (e) { res('TAINT ' + e.name); } }; im.onerror = () => res('LOAD ERROR'); im.src = 'hsmedia://vjimg/' + encodeURIComponent(nn[0]); });
          return { saved: nn, msg, load };
        })()`);
      }
      out.list = await js(`hs.call('vjImages')`);
      await wait(800); await shot('4-pictures');
      out.selected = (await cfg()).img;
      // click selected tile again = picture off
      const sel = (await cfg()).img;
      await js(`document.querySelector('#vj-imgs .img-tile.on').click()`); await wait(300); out.picOff = (await cfg()).img;
      // paste path
      out.paste = await js(`(async () => { const r = await fetch('hsmedia://vjimg/' + encodeURIComponent(${JSON.stringify(sel)})); const bl = await r.blob(); const f = new File([bl], 'image.png', { type: bl.type }); const dt = new DataTransfer(); dt.items.add(f); const ev = new Event('paste', { bubbles: true, cancelable: true }); ev.clipboardData = dt; document.body.dispatchEvent(ev); await new Promise((r2) => setTimeout(r2, 1200)); return (await hs.call('vjImages')).length; })()`);
      await wait(1200); await shot('5-after');
      out.vjDirCount = fs.existsSync(path.join(app.getPath('userData'), 'vj-images')) ? fs.readdirSync(path.join(app.getPath('userData'), 'vj-images')).length : -1;
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'vjui.json'), JSON.stringify(out, null, 1));
    setTimeout(() => app.exit(0), 500);
  }, 8000);
}
