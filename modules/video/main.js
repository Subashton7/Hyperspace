// VIDEO module, background side (2026-11-24). Two pieces:
//  - VIDEO BENCH (videobench/main.js): the ffmpeg bench page; videobench* api calls (same names as the old add-on).
//  - the video pipeline (vidpipe.js): videos the FILE ROUTER drops into "To Convert" become HAP .mov files in
//    "File Router Final". Offered to the router as ctx.shared.videoPipe; pipe* api calls and the 'pipe' / 'pipe-event'
//    broadcasts keep their old names. Its settings stay where they always were: config.router.pipeline.
// ffmpeg comes from Core's one helper, ctx.shared.ffmpeg (src/ffmpeg.js), shared with the VJ PLAYER.
//
// ctx.shared contract with the FILE ROUTER (Core today, the OFFICE module later):
//   the router side offers  ctx.shared.router = { base, cfg, popup(entry) }   (base = its "HYPERSPACE Assets" folder,
//                           cfg.popup = the user's "show a pop-up" switch, popup() = its little corner pop-up)
//   and calls               ctx.shared.videoPipe?.onRouted(entry)              for every routed file.
//   This side offers        ctx.shared.videoPipe = { onRouted, status, reveal(id), add(file), convertWaiting, cancel, configure }
// Everything on the router side is read lazily, so the load order of the two does not matter. Without a router the base
// folder is worked out the same way Core's router does it (Documents\HYPERSPACE Assets, HS_ASSETS in dev runs).
const path = require('path');
const { VidPipe, FORMATS } = require('./vidpipe');

function register(ctx) {
  const { app, config, saveConfig, broadcast, shell } = ctx;
  const sh = ctx.shared || {};
  const ff = sh.ffmpeg || null; // Core's one ffmpeg (src/main.js sets it before modules load)
  const fallbackBase = () => (!app.isPackaged && process.env.HS_ASSETS) || path.join(app.getPath('documents'), 'HYPERSPACE Assets');
  const base = () => (sh.router && sh.router.base) || fallbackBase();

  // ---------- video pipeline ----------
  const pipe = new VidPipe({ base, findFfmpeg: ff ? (override) => ff.find('ffmpeg', override) : undefined });
  pipe.on('change', (s) => broadcast('pipe', s));
  pipe.on('done', (e) => {
    broadcast('pipe-event', e);
    const r = sh.router;
    if (r && r.cfg && r.cfg.popup && typeof r.popup === 'function') r.popup({ id: e.id, glyph: '▶', rule: 'READY FOR RESOLUME', tag: 'HAP .MOV', newName: e.name, to: e.file });
  });
  pipe.on('error', (e) => { broadcast('pipe-event', e); broadcast('router-error', `${e.name}: ${e.message}`); });
  pipe.on('missing', (e) => broadcast('pipe-event', e));
  pipe.on('start', (e) => broadcast('pipe-event', e));
  app.whenReady().then(() => pipe.configure(config.router && config.router.pipeline));
  app.on('will-quit', () => { try { pipe.cancel(); } catch {} });

  sh.videoPipe = {
    onRouted: (e) => pipe.onRouted(e),
    status: () => pipe.status(),
    add: (file) => pipe.add(file),
    convertWaiting: () => pipe.convertWaiting(),
    cancel: (id) => pipe.cancel(id || null),
    configure: (c) => pipe.configure(c),
    // FILE ROUTER's reveal button for a finished conversion: true when this id was one of ours
    reveal: (id) => { const d = pipe.log.find((x) => x.id === id && x.type === 'done'); if (!d) return false; shell.showItemInFolder(d.file); return true; },
  };

  const pipeApi = {
    pipeGet: () => pipe.status(),
    pipeSet: (patch) => {
      const p = patch || {};
      const next = { ...((config.router && config.router.pipeline) || {}) };
      if (typeof p.enabled === 'boolean') next.enabled = p.enabled;
      if (FORMATS.includes(p.hapFormat)) next.hapFormat = p.hapFormat;
      if (typeof p.finalDir === 'string') next.finalDir = p.finalDir.trim();
      if (typeof p.ffmpegPath === 'string') next.ffmpegPath = p.ffmpegPath.trim();
      config.router = { ...((sh.router && sh.router.cfg) || config.router || {}), pipeline: next };
      saveConfig();
      pipe.configure(next);
      return pipe.status();
    },
    pipeOpenFinal: async () => {
      pipe.ensureDirs();
      const err = await shell.openPath(pipe.finalDir);
      if (err) throw new Error(err);
      return true;
    },
    pipeConvertWaiting: () => pipe.convertWaiting(),
    pipeCancel: (id) => pipe.cancel(id || null),
  };

  // ---------- VIDEO BENCH ----------
  let bench = {};
  try { bench = require('./videobench/main.js').register({ ...ctx, ffmpeg: ff }) || {}; } catch (e) { console.error('VIDEO BENCH did not start:', e && e.message); }

  // ---------- dev check (HS_SNAPSHOT + HS_VIDEOCHECK=<folder>): writes video-check.json, touches nothing real ----------
  if (ctx.snapshot && process.env.HS_VIDEOCHECK) {
    const errors = [];
    const hook = setInterval(() => { const w = ctx.getWin && ctx.getWin(); if (!w || w.isDestroyed()) return; clearInterval(hook); w.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errors.push(String(e.message).slice(0, 300)); }); }, 200);
    app.whenReady().then(() => setTimeout(async () => {
      const fs = require('fs');
      const out = { shared: Object.keys(sh), routerBase: sh.router ? sh.router.base : null, base: base(), pipe: null, ffmpeg: null, benchCalls: Object.keys(bench), ui: {}, errors };
      const w = ctx.getWin && ctx.getWin(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const js = (code) => w.webContents.executeJavaScript(code, true).catch((e) => 'ERR ' + e.message);
      try { fs.mkdirSync(process.env.HS_VIDEOCHECK, { recursive: true }); } catch {}
      if (w && !w.isDestroyed()) {
        await js(`document.body.click()`); await wait(1500);
        out.ui.bench = await js(`(() => { const b = document.querySelector('.nav[data-view="videobench"]'); if (!b) return 'no button'; b.click(); return [HS.view, b.dataset.group || '', document.querySelector('#view-videobench > .grp-strip')?.innerText || 'no strip', !!document.querySelector('#vb-frame')]; })()`);
        await wait(4000);
        out.ui.benchMsg = await js(`[document.querySelector('#vb-msg')?.textContent, document.querySelector('#vb-help')?.hidden, document.querySelector('#vb-ff')?.hidden]`);
        out.ui.reel = await js(`(() => { const b = document.querySelector('#view-videobench > .grp-strip button[data-v="reeleditor"]'); if (!b) return 'no reel button'; b.click(); return [HS.view, !!document.querySelector('.nav[data-view="videobench"].active'), document.querySelector('#view-reeleditor > .grp-strip button.on')?.textContent]; })()`);
        await wait(2500);
        out.ui.back = await js(`showView('videobench'); [HS.view, document.querySelector('#view-videobench > .grp-strip button.on')?.textContent]`);
        out.ui.calls = await js(`Promise.all(['ffmpegGet', 'pipeGet', 'vjplayerStatus', 'videobenchFfmpeg'].map((c) => hs.call(c).then((r) => c + ': ' + (r.path || r.ffmpeg || (r.found === false ? 'NOT FOUND' : JSON.stringify(r).slice(0, 80)))).catch((e) => c + ': ERR ' + e.message)))`);
        out.ui.navs = await js(`[...document.querySelectorAll('nav.side > .nav')].filter((b) => !b.classList.contains('hidden')).map((b) => b.dataset.view)`);
        await wait(2500);
        out.ui.look = await js(`(() => { const v = document.querySelector('#view-videobench'), r = v.getBoundingClientRect(), cs = getComputedStyle(v); return [v.className, cs.display, cs.opacity, Math.round(r.width), Math.round(r.height), v.children.length, document.querySelector('#vb-frame')?.src || ''] })()`);
        try { fs.writeFileSync(path.join(process.env.HS_VIDEOCHECK, 'video.png'), (await w.webContents.capturePage()).resize({ width: 1000 }).toPNG()); } catch {}
      }
      try { const s = pipe.status(); out.pipe = { enabled: s.enabled, ffmpeg: s.ffmpeg, finalDir: s.finalDir, queue: s.queue.length }; } catch (e) { out.pipe = 'ERR ' + e.message; }
      try { out.ffmpeg = ff ? await ff.status() : 'no shared helper'; } catch (e) { out.ffmpeg = 'ERR ' + e.message; }
      try { fs.writeFileSync(path.join(process.env.HS_VIDEOCHECK, 'video-check.json'), JSON.stringify(out, null, 1)); } catch {}
      setTimeout(() => app.exit(0), 500);
    }, 9000));
  }

  return { ...pipeApi, ...bench };
}
module.exports = { register };
