// GAMING module, background side: hands HYPERSPACE's main process the gm* api calls from gaming.js (library scan,
// launch, playtime sessions, the two overlay windows) and starts the game watcher once the app is ready.
// Loaded by src/addons.js loadModules (module.json "main"); the api names keep their old gm* prefix ("apiPrefix": "gm").
const { screen, BrowserWindow, globalShortcut } = require('electron');

exports.register = (ctx) => {
  const gaming = require('./gaming')({
    app: ctx.app, shell: ctx.shell, dialog: ctx.dialog, screen, BrowserWindow, globalShortcut, dataDir: ctx.dataDir,
    getWin: ctx.getWin, broadcast: ctx.broadcast, getPerf: ctx.getPerf, getProcs: ctx.getProcs, getTele: ctx.getTele,
  });
  ctx.app.whenReady().then(() => gaming.start()); // modules don't load in LITE at all, so no LITE check here
  return gaming.api;
};
