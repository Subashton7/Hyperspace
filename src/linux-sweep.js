// Dev check (HS_LINUXSWEEP=<dir>, with HS_SNAPSHOT, unpackaged only): visit every sidebar tab off-screen, wait,
// screenshot each one and collect renderer console errors per tab, plus the main-process IPC errors seen meanwhile.
// Writes sweep.json + lx-<tab>.png into <dir>. Made for the Kubuntu move; works on Windows too.
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = function linuxSweep({ BrowserWindow, dir }) {
  const out = { platform: process.platform, tabs: [], ipcErrors: [] };
  const origErr = console.error;
  console.error = (...a) => { const s = a.map(String).join(' '); if (/Error occurred in handler/.test(s)) out.ipcErrors.push({ tab: out.cur || null, msg: s.split('\n').slice(0, 2).join(' | ').slice(0, 300) }); origErr(...a); };
  setTimeout(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      let w; for (let k = 0; k < 60 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
      const js = (x) => w.webContents.executeJavaScript(x, true);
      let errs = [];
      w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errs.push(String(e.message).slice(0, 300)); });
      await wait(3000); await js(`document.body.click()`); await wait(800);
      await js(`document.getElementById('intro')?.remove(); document.querySelectorAll('.welcome, #welcome, #wn-modal').forEach((x) => x.remove()); 1`);
      const views = await js(`[...document.querySelectorAll('.nav[data-view]')].map((n) => n.dataset.view)`);
      for (const v of [...new Set(views)]) {
        out.cur = v; errs = [];
        await js(`(() => { const n = document.querySelector('.nav[data-view="${v}"]'); n && n.click(); })()`);
        await wait(4000);
        const text = await js(`(() => { const el = document.querySelector('.view.active, .view:not([hidden])[data-view="${v}"], #view-${v}'); return (el ? el.innerText : document.body.innerText).replace(/\\s+/g, ' ').slice(0, 2000); })()`).catch(() => '');
        const windowsWords = [...new Set((text.match(/\b(Windows[^.,;:]{0,30}|PowerShell|HyperCore|\.exe|registry|NitroSense|C:\\\\[^ ]*)/g) || []).map((s) => s.trim()))].slice(0, 12);
        try { fs.writeFileSync(path.join(dir, `lx-${v}.png`), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG()); } catch (e) { errs.push('shot: ' + e.message); }
        out.tabs.push({ view: v, consoleErrors: errs.slice(0, 8), windowsWords });
      }
    } catch (e) { out.error = e.stack; }
    fs.writeFileSync(path.join(dir, 'sweep.json'), JSON.stringify(out, null, 1));
  }, 5000);
};
