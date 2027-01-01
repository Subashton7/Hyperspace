// The countdown on the laptop's own screen before a RESTART or POWER OFF (src/laptop-power.js): what, who asked, the seconds and STOP.
// Above other windows, in every kind of HYPERSPACE: the full app, LITE and the windowless --server copy. It never takes the
// keyboard away from what you are typing in; Esc is caught for the whole laptop while it counts, and only then.
// The page has no bridge into the app: a click only changes its title (as the RAM warning does).
// No countdown on screen, no restart: when this window can't open, crashes or is closed, the plan is cancelled.
'use strict';
const path = require('path');
const W = 460, H = 300, LOAD_MS = 5000, SAY_MS = 9000;

// deps: power (laptop-power), electron() -> { BrowserWindow, screen, globalShortcut }, hidden() = a test run: far off the screen, no Esc key
function create({ power, electron, hidden = () => false }) {
  let win = null, loaded = false, timer = null, hideAt = null, esc = false, said = '';
  const busy = () => power.state().st === 'count';
  const lost = (why) => { if (busy()) power.cancel(why); };

  function key(on) {
    const { globalShortcut: g } = electron();
    if (on && !esc && !hidden()) { try { esc = g.register('Escape', () => power.stop('laptop')) && g.isRegistered('Escape'); } catch { esc = false; } }
    if (!on && esc) { esc = false; try { g.unregister('Escape'); } catch {} }
  }
  // Windows can take "above all others" away again (seen on a busy laptop): looked at while it counts, put back without taking the keyboard
  function top() { const w = win; if (w && !w.isDestroyed() && loaded && !w.isAlwaysOnTop()) { w.setAlwaysOnTop(true, 'screen-saver'); w.moveTop(); } }
  function paint(s) {
    if (!win || win.isDestroyed() || !loaded) return;
    const text = JSON.stringify({ st: s.st, k: s.k || '', left: s.left, by: s.by || '', name: s.name || '', m: s.m || '', esc: esc || hidden() });
    if (text === said) return; said = text;
    win.webContents.executeJavaScript(`window.hsPower && window.hsPower(${text})`).catch(() => {});
  }
  function close() {
    clearInterval(timer); clearTimeout(hideAt); timer = hideAt = null; key(false); said = ''; loaded = false;
    const w = win; win = null; if (w && !w.isDestroyed()) w.destroy();
  }
  function open() {
    if (win && !win.isDestroyed()) return;
    const { BrowserWindow, screen } = electron(), wa = screen.getPrimaryDisplay().workArea;
    const at = hidden() ? { x: -32000, y: -32000 } : { x: Math.round(wa.x + (wa.width - W) / 2), y: Math.round(wa.y + (wa.height - H) / 3) };
    const w = win = new BrowserWindow({ ...at, width: W, height: H, useContentSize: true, frame: false, resizable: false, movable: true, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, focusable: false, show: false, alwaysOnTop: true, backgroundColor: '#000400', title: 'HYPERSPACE countdown',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
    loaded = false;
    w.hsToast = true; // (not one of HYPERSPACE's pages: src/ramwatch.js skips it)
    w.setAlwaysOnTop(true, 'screen-saver'); w.setVisibleOnAllWorkspaces?.(true);
    const mine = () => win === w;
    w.webContents.on('page-title-updated', (e, t) => { if (!mine()) return; if (/^stop/.test(t)) power.stop('laptop'); else if (/^close/.test(t) && !power.state().st) close(); });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('did-fail-load', () => { if (mine()) { lost('Cancelled: no countdown on the laptop'); close(); } });
    w.webContents.on('render-process-gone', () => { if (mine()) { lost('Cancelled: no countdown on the laptop'); close(); } });
    w.on('closed', () => { if (mine()) { win = null; lost('Stopped on the laptop'); close(); } });
    w.webContents.once('did-finish-load', () => { if (!mine()) return; loaded = true; paint(power.state()); w.showInactive(); top(); if (hidden()) w.setPosition(-32000, -32000); });
    const t = setTimeout(() => { if (mine() && !loaded) { lost('Cancelled: no countdown on the laptop'); close(); } }, LOAD_MS); t.unref?.();
    w.loadFile(path.join(__dirname, '..', 'renderer', 'powerwin.html')).catch(() => {});
  }
  function on(s) {
    clearTimeout(hideAt); hideAt = null;
    if (s.st) {
      try { open(); } catch { lost('Cancelled: no countdown on the laptop'); return close(); }
      key(power.canStop()); paint(s); // (Esc also while the pages are being saved: until Windows is told, it can be stopped)
      if (!timer) timer = setInterval(() => { const n = power.state(); top(); if (!power.canStop()) key(false); if (n.st) paint(n); }, 200);
      return;
    }
    key(false);
    if (!win) return;
    if (!s.bad) return close();
    paint(s); hideAt = setTimeout(close, SAY_MS); // it did not happen: say why, then go away
  }
  power.listen(on);
  return { close, window: () => win };
}
module.exports = { create, W, H };
