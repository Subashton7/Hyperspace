// RAM warning: when memory use reaches the threshold (85% by default) a small HYPERSPACE toast shows on EVERY screen.
// It never takes focus, hides itself after ~8 s, and a click on it opens OPERATIONS.
// FREE UP RAM on the toast runs the same cleanup as OPERATIONS > VACUUM (HyperCore 'mem.run', through the main
// window's own hs.call, so it honours the same "trim idle apps" setting) and then shows "freed X GB" on the toast.
// A focusable:false window still gets mouse clicks on Windows (it just never becomes the active window).
// It won't nag: after a warning it only re-arms once RAM drops below (threshold - 5)%, and waits 15 min between warnings.
// Setting lives in <userData>/ramwatch.json: { on, threshold }.
// Dev: HS_RAMWATCH_THRESHOLD forces the threshold (e.g. 5 to see it at once), HS_RAMWATCH_SHOT=<png> saves a picture
// of the first toast, HS_RAMWATCH_FREE=1 presses FREE UP RAM with a real (synthetic) mouse click. In any HS_SNAPSHOT run the toasts go to -32000,-32000 (never on a real screen).
const os = require('os');
const fs = require('fs');
const path = require('path');
const { BrowserWindow, screen } = require('electron');

const COOL_MS = 15 * 60e3, SHOW_MS = 8000, POLL_MS = 5000;
let file = '', cfg = { on: true, threshold: 85 }, armed = true, lastAt = 0, timer = null, toasts = [], hideTimer = null;
let openOps = () => {}, freeRam = null, freeing = false, getProcs = null;

// which app uses the most RAM right now (every process of the same program added together, like Task Manager's Apps)
// Windows' own parts (memory compression, system, services) are left out: the toast names something you can close.
const SKIP = /^(system|idle|system idle process|registry|memory compression|svchost|csrss|smss|wininit|winlogon|services|lsass|lsaiso|dwm|fontdrvhost|msmpeng|_total)$/i;
const NICE = { chrome: 'Chrome', msedge: 'Microsoft Edge', msedgewebview2: 'Edge WebView', firefox: 'Firefox', brave: 'Brave', opera: 'Opera', code: 'VS Code',
  explorer: 'Windows Explorer', discord: 'Discord', spotify: 'Spotify', steam: 'Steam', steamwebhelper: 'Steam', obs64: 'OBS Studio', teams: 'Microsoft Teams',
  'ms-teams': 'Microsoft Teams', outlook: 'Outlook', winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint', rekordbox: 'rekordbox', blender: 'Blender',
  resolume: 'Resolume', arena: 'Resolume Arena', hyperspace: 'HYPERSPACE', hypercore: 'HYPERSPACE', electron: 'HYPERSPACE (dev)', claude: 'Claude', node: 'Node.js' };
const niceName = (raw) => { const n = String(raw || '').replace(/\.exe$/i, ''), k = n.toLowerCase(); return NICE[k] || (/^ableton live/.test(k) ? 'Ableton Live' : n.charAt(0).toUpperCase() + n.slice(1)); };
function topApp(list) {
  const by = new Map();
  for (const p of list || []) {
    if (!p || SKIP.test(String(p.name || '').replace(/\.exe$/i, ''))) continue;
    const k = niceName(p.name);
    by.set(k, (by.get(k) || 0) + (p.mem || 0));
  }
  let best = null;
  for (const [name, mem] of by) if (mem > 0 && (!best || mem > best.mem)) best = { name, mem };
  return best;
}
const sizeText = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`);
// at most ~1.5 s: the warning must not wait on a slow process list
async function biggest() {
  if (!getProcs) return null;
  try {
    const r = await Promise.race([getProcs(), new Promise((res) => setTimeout(() => res(null), 1500))]);
    return topApp(r && r.list);
  } catch { return null; }
}

const envThreshold = () => (process.env.HS_RAMWATCH_THRESHOLD ? Number(process.env.HS_RAMWATCH_THRESHOLD) : null);
const threshold = () => envThreshold() ?? cfg.threshold;
const offscreen = () => !!process.env.HS_SNAPSHOT;

function load() { try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {} }
function save() { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(cfg)); } catch {} }

function memPct() { const t = os.totalmem(); return ((t - os.freemem()) / t) * 100; }

function closeToasts() {
  clearTimeout(hideTimer);
  for (const w of toasts) if (!w.isDestroyed()) w.destroy();
  toasts = [];
}

// same path as the OPERATIONS VACUUM button: ask the main HYPERSPACE window to run coreCall('mem.run')
function viaMainWindow() {
  const all = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && !w.hsToast);
  const url = (w) => { try { return w.webContents.getURL(); } catch { return ''; } };
  const main = all.find((w) => /renderer\/index\.html/.test(url(w)) && !/solo=1/.test(url(w))) || all.find((w) => /renderer\/index\.html/.test(url(w)));
  if (!main) return Promise.reject(new Error('HYPERSPACE window is not open'));
  return main.webContents.executeJavaScript(`(async () => {
    try { const r = await hs.call('core', 'mem.run', { trim: !(window.HS && HS.config && HS.config.vacuum && HS.config.vacuum.trim === false) }); return { ok: true, r }; }
    catch (e) { return { ok: false, error: String((e && e.message) || e) }; } })()`);
}

function toastSay(text, ok) {
  for (const w of toasts) if (!w.isDestroyed()) w.webContents.executeJavaScript(`window.hsFreed && window.hsFreed(${JSON.stringify(text)}, ${!!ok})`).catch(() => {});
}

async function runFree() {
  if (freeing) return;
  freeing = true;
  clearTimeout(hideTimer); // keep the toast up while it works
  toastSay('FREEING MEMORY…', true);
  let text, ok = false;
  try {
    const res = freeRam ? { ok: true, r: await freeRam() } : await viaMainWindow();
    if (!res || !res.ok) throw new Error((res && res.error) || 'no answer');
    const freed = (res.r.availableAfter || 0) - (res.r.availableBefore || 0);
    ok = true;
    text = freed > 0 ? `FREED ${(freed / 1024 ** 3).toFixed(freed >= 1024 ** 3 ? 1 : 2)} GB` + (res.r.trimmed ? ` · ${res.r.trimmed} apps trimmed` : '') : 'DONE · nothing more to free right now';
  } catch (e) {
    const m = String(e.message || e);
    text = /admin|elevat|access|offline|not running|core/i.test(m) ? 'NEEDS ADMIN · run the hardware core as admin' : `COULD NOT FREE RAM · ${m.slice(0, 40)}`;
  }
  if (process.env.HS_SNAPSHOT) console.log('[ramwatch] free:', text);
  toastSay(text, ok);
  freeing = false;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(closeToasts, 6000);
}

async function showToasts(pct) {
  const top = await biggest();
  closeToasts();
  const t = os.totalmem(), used = t - os.freemem();
  const gb = (b) => (b / 1024 ** 3).toFixed(1);
  const qo = { pct: String(Math.round(pct)), used: gb(used), total: gb(t), free: gb(t - used) };
  if (top) { qo.top = top.name.slice(0, 40); qo.topMem = sizeText(top.mem); }
  if (process.env.HS_SNAPSHOT) console.log('[ramwatch] biggest app:', top ? `${qo.top} ${qo.topMem}` : 'unknown');
  const q = new URLSearchParams(qo).toString();
  const W = 380, H = top ? 130 : 112;
  for (const d of screen.getAllDisplays()) {
    const wa = d.workArea;
    const x = offscreen() ? -32000 : wa.x + wa.width - W - 16, y = offscreen() ? -32000 : wa.y + wa.height - H - 16;
    const w = new BrowserWindow({
      x, y, width: W, height: H, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, focusable: false, show: false, alwaysOnTop: true, backgroundColor: '#000400',
      title: 'HYPERSPACE RAM warning', webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    w.hsToast = true;
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setVisibleOnAllWorkspaces?.(true);
    // the page sets its title to "open" when clicked: no bridge needed
    w.webContents.on('page-title-updated', (e, title) => {
      if (title === 'open') { closeToasts(); openOps(); }
      else if (/^free/.test(title)) runFree(); // "free:<time>" so each press is a new title
    });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.once('ready-to-show', () => {
      if (w.isDestroyed()) return;
      if (offscreen()) w.setPosition(-32000, -32000);
      w.showInactive(); // never steals focus
      if (process.env.HS_RAMWATCH_SHOT && w === toasts[0]) {
        setTimeout(() => { if (!w.isDestroyed()) w.webContents.capturePage().then((img) => fs.writeFileSync(process.env.HS_RAMWATCH_SHOT, img.toPNG())).catch(() => {}); }, 900);
      }
      // dev check (off-screen runs only): click the toast, which should open OPERATIONS
      if (offscreen() && process.env.HS_RAMWATCH_CLICK && w === toasts[0]) setTimeout(() => { if (!w.isDestroyed()) w.webContents.executeJavaScript('document.body.click()').catch(() => {}); }, 1500);
      // dev check: press FREE UP RAM with a mouse event through the input pipeline (the window stays unfocusable)
      if (offscreen() && process.env.HS_RAMWATCH_FREE && w === toasts[0]) setTimeout(async () => {
        if (w.isDestroyed()) return;
        const r = await w.webContents.executeJavaScript('(() => { const b = document.getElementById("free").getBoundingClientRect(); return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }; })()').catch(() => null);
        if (!r || w.isDestroyed()) return;
        console.log('[ramwatch] clicking FREE UP RAM at', r.x, r.y, 'focusable:', w.isFocusable());
        w.webContents.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 });
        w.webContents.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 });
        if (process.env.HS_RAMWATCH_SHOT) setTimeout(() => { if (!w.isDestroyed()) w.webContents.capturePage().then((img) => fs.writeFileSync(process.env.HS_RAMWATCH_SHOT.replace(/\.png$/i, '-freed.png'), img.toPNG())).catch(() => {}); }, 4000);
      }, 1500);
    });
    w.loadFile(path.join(__dirname, '..', 'renderer', 'ramtoast.html'), { search: q });
    toasts.push(w);
  }
  hideTimer = setTimeout(closeToasts, SHOW_MS);
}

function check() {
  if (!cfg.on && envThreshold() == null) return;
  const pct = memPct(), th = threshold();
  if (!armed && pct < th - 5) armed = true; // hysteresis: RAM came back down, so the next climb may warn again
  if (armed && pct >= th && Date.now() - lastAt >= COOL_MS) {
    armed = false; lastAt = Date.now();
    showToasts(pct).catch((e) => console.warn('ramwatch', e.message));
  }
}

function start(opts) {
  file = path.join(opts.dataDir, 'ramwatch.json');
  openOps = opts.openOps || openOps;
  getProcs = opts.procs || null; // main.js's process list, for "biggest app" on the toast
  freeRam = opts.freeRam || null; // optional: main.js may hand over core.call('mem.run'); otherwise the main window runs it
  load();
  clearInterval(timer);
  timer = setInterval(check, POLL_MS);
  setTimeout(check, process.env.HS_RAMWATCH_THRESHOLD ? 3000 : 20000); // give the app time to start first
}
function stop() { clearInterval(timer); closeToasts(); }

const api = {
  ramWatchGet: () => ({ on: cfg.on, threshold: cfg.threshold, forced: envThreshold(), lastAt, armed }),
  ramWatchSet: (patch) => {
    if (patch && typeof patch.on === 'boolean') cfg.on = patch.on;
    if (patch && Number.isFinite(+patch.threshold)) cfg.threshold = Math.max(60, Math.min(98, Math.round(+patch.threshold)));
    save();
    armed = true; // a new setting gets a fresh chance to warn
    return api.ramWatchGet();
  },
  ramWatchTest: () => { showToasts(memPct()).catch(() => {}); return true; },
};

module.exports = { start, stop, api, topApp };
