// DEV ONLY test harness for RED PILL START (renderer/redpill.js). Loaded by src/main.js when HS_REDPILLTEST=<scenario .js file>
// (never in a packaged app, only with HS_SNAPSHOT, so the window is off-screen, unfocused and silent).
// The scenario file exports `async (h) => result`; h gives it: js(code), wait(ms), shot(file, width), errors (console errors so
// far), size(w, h), startMs (how long the window took to load), win. The result is written as JSON to HS_REDPILLTEST_OUT.
const fs = require('fs');
const path = require('path');

function run({ app, BrowserWindow }) {
  const errors = [];
  const t0 = Date.now();
  let loadedAt = 0;
  app.on('browser-window-created', (_e, w) => {
    w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errors.push(String(e.message).slice(0, 300)); });
    w.webContents.on('did-finish-load', () => { if (!loadedAt) loadedAt = Date.now() - t0; });
  });
  setTimeout(async () => {
    const out = { errors };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 120 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(250); }
      if (!w) throw new Error('no main window');
      const h = {
        win: w, wait, errors, get startMs() { return loadedAt; },
        js: (code) => w.webContents.executeJavaScript(code, true),
        shot: async (file, width) => { const img = await w.webContents.capturePage(); fs.writeFileSync(file, (width ? img.resize({ width }) : img).toPNG()); },
        bitmap: async () => { const img = await w.webContents.capturePage(); return { buf: img.toBitmap(), size: img.getSize() }; },
        size: async (ww, hh) => { // a frameless Windows window reports a slightly bigger page than asked: correct it until the PAGE is exactly ww x hh
          w.setMinimumSize(320, 400); let cw = ww, ch = hh;
          for (let k = 0; k < 4; k++) { w.setContentSize(cw, ch); await wait(350); const [iw, ih] = await w.webContents.executeJavaScript('[innerWidth, innerHeight]'); if (iw === ww && ih === hh) break; cw += ww - iw; ch += hh - ih; }
        },
      };
      const scenario = require(path.resolve(process.env.HS_REDPILLTEST));
      out.result = await scenario(h);
      out.errors = errors;
    } catch (e) { out.error = String((e && e.stack) || e); }
    try { fs.writeFileSync(process.env.HS_REDPILLTEST_OUT, JSON.stringify(out, null, 1)); } catch {}
    setTimeout(() => app.exit(0), 300);
  }, 1000);
}
module.exports = { run };
