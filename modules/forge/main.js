// FORGE (HYPERSPACE Core module), background side: where tabs are kept (store.js), how they are served and caged
// (serve.js), and the `forge...` calls the page uses. It never sees the Claude key: writing a tab with Claude goes
// through the CLAUDE tab's own engine (claudeApiSend), which the page calls itself.
'use strict';
const fs = require('fs');
const path = require('path');
const electron = require('electron');
const L = require('./logic.js');
const { createStore } = require('./store.js');
const { createHost, isForgeUrl } = require('./serve.js');

// starters/index.json, then any more in index2.json (and so on): an entry counts only when its page file is really there
const STARTERS = (() => {
  const out = [], dir = path.join(__dirname, 'starters');
  for (const f of ['index.json', 'index2.json']) {
    let list = []; try { list = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch {}
    for (const s of Array.isArray(list) ? list : []) if (s && /^[a-z0-9]{1,20}$/.test(String(s.id)) && !out.some((x) => x.id === s.id) && fs.existsSync(path.join(dir, s.id + '.html'))) out.push(s);
  }
  return out;
})();
const safeName = (s) => String(s).replace(/[^\w .-]+/g, '').trim().slice(0, 40) || 'tab';

exports.register = (ctx) => {
  const { app, broadcast, dialog } = ctx;
  const store = createStore(path.join(ctx.dataDir, 'forge'));
  store.purge(30);
  const memMB = !app.isPackaged && Number(process.env.HS_FORGE_MEM_MB) > 0 ? Number(process.env.HS_FORGE_MEM_MB) : 900;
  const host = createHost({
    app, protocol: electron.protocol, session: electron.session,
    getWins: () => electron.BrowserWindow.getAllWindows(),
    memLimitMB: memMB,
    onKilled: (h, why) => { try { broadcast('forge', { t: 'killed', host: h, why }); } catch {} },
    log: (...a) => console.warn(...a),
  });
  try { app.commandLine.appendSwitch('blink-settings', 'dnsPrefetchingEnabled=false'); } catch {} // a tab's <link rel=dns-prefetch> is the one lookup its CSP cannot stop (module code runs before the app is ready)
  app.whenReady().then(() => host.install());
  app.on('web-contents-created', (_e, wc) => {
    host.guardContents(wc);
    // WebRTC ignores the page's CSP, so a tab could use ICE / STUN / TURN to reach out. Nothing in HYPERSPACE's own windows uses
    // WebRTC, so they are told to use no UDP and no direct connections at all (the browser setting for "hide my IP").
    try { if (wc.getType() === 'window' && wc.session === electron.session.defaultSession) wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'); } catch {}
  });

  const starterHtml = (id) => {
    if (!STARTERS.some((s) => s.id === id)) throw new Error('No such starter.');
    return fs.readFileSync(path.join(__dirname, 'starters', id + '.html'), 'utf8');
  };

  const api = {
    forgeState: () => ({ tabs: store.list(), bin: store.trashed(), starters: STARTERS, limits: { html: L.MAX_HTML, data: L.MAX_DATA, share: L.MAX_SHARE, versions: L.MAX_VERSIONS } }),
    forgeStarterHtml: (id) => starterHtml(String(id)),
    forgeUseStarter: (id) => { const s = STARTERS.find((x) => x.id === id); if (!s) throw new Error('No such starter.'); return store.create({ name: s.name, html: starterHtml(id), origin: 'starter', starter: id, note: s.blurb }); },
    forgeCreate: (o) => { o = o || {}; return store.create({ name: o.name, html: String(o.html || ''), origin: o.origin === 'edit' ? 'edit' : 'ai', note: o.note || '', source: o.origin === 'edit' ? 'edit' : 'ai' }); },
    forgeAddVersion: (id, html, note, source) => store.addVersion(String(id), String(html || ''), note || '', ['ai', 'edit'].includes(source) ? source : 'ai'),
    forgeUndo: (id) => store.undo(String(id)),
    forgeRedo: (id) => store.redo(String(id)),
    forgeSetVersion: (id, n) => store.setCurrent(String(id), Number(n)),
    forgeSource: (id, n) => store.html(String(id), n == null ? undefined : Number(n)),
    forgeRename: (id, name) => store.rename(String(id), name),
    forgePin: (id, on) => store.pin(String(id), !!on),
    forgeDelete: (id) => store.remove(String(id)),
    forgeUndelete: (id) => store.restore(String(id)),
    forgeDataClear: (id) => store.dataClear(String(id)),
    // open = the moment a tab's page comes into existence. Imports are marked opened here, never before.
    forgeOpen: async (id) => {
      id = String(id); store.get(id);
      await host.settled(); // a tab stopped a moment ago is fully gone first
      const html = store.html(id); store.markOpened(id);
      const o = host.open(id, html);
      return { ...o, tab: store.get(id), mainPid: process.pid };
    },
    forgeClose: (h) => host.close(String(h)),
    forgeInfo: (h) => host.info(String(h)),
    forgeKill: async (h) => { const r = host.kill(String(h), 'stopped'); return r; /* the next forgeOpen waits until the process is really gone */ },
    // the tab's own saved data. The tab id comes from the page's record of which window it put the tab in.
    forgeDataLoad: (id) => store.dataLoad(String(id)),
    forgeDataSave: (id, text) => store.dataSave(String(id), text),
    forgeExportText: (id) => store.exportShare(String(id)),
    forgeExport: async (id) => {
      const text = store.exportShare(String(id)), m = store.get(String(id));
      const r = await dialog.showSaveDialog(ctx.getWin(), { title: 'Send this tab to a friend', defaultPath: safeName(m.name) + '.forge.json', filters: [{ name: 'FORGE tab', extensions: ['json'] }] });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(r.filePath, text); return { ok: true, name: path.basename(r.filePath), bytes: text.length };
    },
    forgeImportText: (text) => store.importShare(text),
    forgeImport: async () => {
      const r = await dialog.showOpenDialog(ctx.getWin(), { title: 'Open a FORGE tab from a friend', properties: ['openFile'], filters: [{ name: 'FORGE tab', extensions: ['json'] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      const st = fs.statSync(r.filePaths[0]);
      if (st.size > L.MAX_SHARE) throw new Error('That file is too big to be a tab (limit ' + Math.round(L.MAX_SHARE / 1024) + ' KB).');
      return { ok: true, tab: store.importShare(fs.readFileSync(r.filePaths[0], 'utf8')) };
    },
  };
  exports._t = { store, host, api, STARTERS };
  return api;
};
exports.isForgeUrl = isForgeUrl;
