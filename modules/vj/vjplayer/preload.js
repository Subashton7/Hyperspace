// VJ PLAYER addon: bridge for the VJ Player window only (sandboxed, its own session). Same `window.vjapi` the
// standalone VJ Player has, minus edit mode, plus mediaUrl (clips load through vjplayer://app/media/, not file:///).
const { contextBridge, webUtils, ipcRenderer } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('vjapi', {
  inHyperspace: true,
  mediaUrl: (p) => 'vjplayer://app/media/' + encodeURIComponent(String(p)),
  pathFor: (file) => webUtils.getPathForFile(file),
  convert: (p) => call('vj:convert', p),
  dxvStart: (id, file, opts) => call('vj:dxvStart', id, file, opts),
  dxvStop: (id) => call('vj:dxvStop', id),
  onDxvFrame: (cb) => ipcRenderer.on('vj:dxvFrame', (_e, id, buf) => cb(id, buf)),
  onProgress: (cb) => ipcRenderer.on('vj:progress', (_e, p, pct) => cb(p, pct)),
  onGpuLost: (cb) => ipcRenderer.on('vj:gpuLost', (_e, reason, code) => cb(reason, code)),
  listSources: () => call('vj:listSources'),
  pickSource: (id) => call('vj:pickSource', id),
  saveState: (t) => call('vj:saveState', t),
  saveStateSync: (t) => ipcRenderer.sendSync('vj:saveStateSync', t),
  loadStateSync: () => ipcRenderer.sendSync('vj:loadStateSync'),
  cacheList: () => call('vj:cacheList'),
  cacheDelete: (n) => call('vj:cacheDelete', n),
  exists: (f) => call('vj:exists', f),
  ffmpegStatus: () => call('vj:ffmpegStatus'),
  ffmpegInstall: () => call('vj:ffmpegInstall'),
  onFfmpegProgress: (cb) => ipcRenderer.on('vj:ffmpegProgress', (_e, line) => cb(String(line))),
  npHsLibrary: () => call('vj:np:hsLibrary'),
  npStat: (paths) => call('vj:np:stat', paths),
  npScan: (dir) => call('vj:np:scan', dir),
  npDecode: (file, maxSec) => call('vj:np:decode', file, maxSec),
  npTags: (file) => call('vj:np:tags', file),
  outputFullscreen: (on) => call('vj:outputFullscreen', on),
  rec: (cmd, ...a) => call('vj:rec', cmd, ...a),
  viz: (cmd, ...a) => call('vj:viz', cmd, ...a), // VJ VISUALIZER (2026-12-03)
  onViz: (cb) => { ipcRenderer.removeAllListeners('vj:vizev'); ipcRenderer.on('vj:vizev', (_e, ev, d) => cb(ev, d)); },
});
