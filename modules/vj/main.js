// VJ module, background side. Today that is only the VJ PLAYER (vjplayer/main.js: its own window, session, vj:* calls
// and the vjplayerOpen / vjplayerStatus / vjplayerInstallFfmpeg api calls). The vjplayer:// scheme itself is declared
// privileged in src/main.js, because registerSchemesAsPrivileged must run before the app is ready (before modules load).
// The rest of the VJ's background pieces (output window, Spout sender, live wallpaper, VJ pictures) are still in
// src/main.js; see MODULE.md.
function register(ctx) {
  try { return require('./vjplayer/main.js').register(ctx) || {}; } catch (e) { console.error('VJ PLAYER did not start:', e && e.message); return {}; } // a broken VJ PLAYER leaves the visualizer working
}
module.exports = { register };
