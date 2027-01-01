// FORGE: how forged tabs are served and kept in their cage (plain Node + Electron, no page code).
//  - Every tab is served by the app itself at forge://<random host>/ with its own security headers, only after the
//    user pressed OPEN (nothing exists to load before that). The page puts it in <iframe sandbox="allow-scripts">.
//  - The CSP below lets the page run its own inline code and nothing else: no network of any kind.
//  - Electron side: permission requests from forge frames are refused, frames cannot navigate away, and a watchdog can
//    stop a frame's process (looked up here from the frame tree, never a number given by a page).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SCHEME = 'forge';
const CSP = [
  "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'", 'img-src data:', 'font-src data:',
  "media-src 'none'", "connect-src 'none'", "frame-src 'none'", "child-src 'none'", "worker-src 'none'", "object-src 'none'",
  "manifest-src 'none'", "base-uri 'none'", "form-action 'none'", 'sandbox allow-scripts',
].join('; ');
const PERMISSIONS = 'accelerometer=(), autoplay=(), bluetooth=(), camera=(), clipboard-read=(), clipboard-write=(), display-capture=(), fullscreen=(), geolocation=(), gyroscope=(), hid=(), idle-detection=(), magnetometer=(), microphone=(), midi=(), payment=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), usb=(), xr-spatial-tracking=()';
const BASE_CSS = ':root{--bg:#000400;--fg:#9dffb8;--accent:#00ff6e;--dim:#2a9d5a;--panel:rgba(0,22,9,.62);--edge:rgba(0,255,110,.28);--warn:#ffc400;--bad:#ff2d55;--mono:ui-monospace,"Share Tech Mono",Consolas,monospace;--display:"Orbitron","Share Tech Mono",Consolas,sans-serif}html{color-scheme:dark}body{margin:0;background:var(--bg);color:var(--fg);font-family:var(--mono)}';
const runtimeSrc = fs.readFileSync(path.join(__dirname, 'runtime.js'), 'utf8');

// The tab's page with our small runtime put in front. (A convenience only: see runtime.js.)
function buildDoc(html) {
  const head = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${BASE_CSS}</style><script>${runtimeSrc}</script>`;
  // Always OUR head first, never searched for in the tab's text (a comment or a script placed before <head> must not be able to skip the runtime).
  return '<!doctype html><html><head>' + head + '</head>' + html;
}
const isForgeUrl = (u) => typeof u === 'string' && u.toLowerCase().startsWith(SCHEME + ':');

function createHost({ app, protocol, session, getWins, memLimitMB = 900, onKilled = () => {}, log = () => {} }) {
  const sessions = new Map(); // host -> { tabId, doc }
  const stats = { blockedNav: 0, deniedPerms: 0, kills: 0, nestedFrames: 0 };
  let timer = null;
  const newHost = () => 'f' + crypto.randomBytes(9).toString('hex');

  function open(tabId, html) {
    const host = newHost();
    sessions.set(host, { tabId, doc: buildDoc(html), t: Date.now() });
    startWatch();
    return { host, url: `${SCHEME}://${host}/` };
  }
  function close(host) { sessions.delete(host); if (!sessions.size) stopWatch(); return true; }

  function handle(req) {
    let u; try { u = new URL(req.url); } catch { return new Response('bad', { status: 400 }); }
    const s = sessions.get(u.host);
    if (req.method !== 'GET' || !s || u.pathname !== '/') return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain', 'content-security-policy': "default-src 'none'" } });
    return new Response(s.doc, { status: 200, headers: {
      'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'connection-allowlist': '()', 'permissions-policy': PERMISSIONS, 'cache-control': 'no-store',
      'x-content-type-options': 'nosniff', 'x-dns-prefetch-control': 'off', 'referrer-policy': 'no-referrer' } });
  }

  // ---- the frame tree: find the frames of one session and their real OS processes ----
  let lookupFailed = false; // a window whose frames could not be read just now (a page being swapped): a miss then proves nothing
  const allFrames = () => { const out = []; lookupFailed = false; for (const w of getWins()) { try { const mf = w.webContents.mainFrame; out.push(...mf.framesInSubtree.map((f) => ({ f, main: f === mf }))); } catch { lookupFailed = true; } } return out; };
  const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };
  function framesOf(host) { return allFrames().filter((x) => !x.main && isForgeUrl(x.f.url) && hostOf(x.f.url) === host).map((x) => x.f); }
  // a frame belongs to a tab if it, or any frame above it, is a forge frame (so a page the tab made inside itself counts as the tab's)
  const owned = (f) => { for (let p = f, n = 0; p && n < 20; p = p.parent, n++) if (isForgeUrl(p.url)) return true; return false; };
  // pids that run anything that is NOT part of a tab (every page's own main frame, every other frame)
  const protectedPids = () => new Set(allFrames().filter((x) => x.main || !owned(x.f)).map((x) => x.f.osProcessId));
  function info(host) {
    const fr = framesOf(host)[0]; if (!fr) return { found: false, transient: lookupFailed };
    const pid = fr.osProcessId;
    let mem = 0; try { const m = app.getAppMetrics().find((x) => x.pid === pid); mem = m ? Math.round(m.memory.workingSetSize / 1024) : 0; } catch {}
    return { found: true, pid, separate: !protectedPids().has(pid), memMB: mem };
  }
  // stop the process a forge frame runs in. Refuses if that process also runs any page that is not a forge frame.
  function kill(host, why = 'stopped') {
    const fr = framesOf(host)[0]; if (!fr) return { ok: false, error: 'no such frame' };
    const pid = fr.osProcessId;
    if (!pid || protectedPids().has(pid)) return { ok: false, error: 'not separate' };
    try { process.kill(pid); } catch (e) { return { ok: false, error: String(e.message) }; }
    stats.kills++; settle = waitGone(pid); onKilled(host, why); return { ok: true, pid };
  }
  // after a kill, the process must really be gone (and the browser must have noticed) before another tab is opened, or the new
  // tab can land in the dead one and sit on an error page
  let settle = Promise.resolve();
  const waitGone = async (pid) => {
    const end = Date.now() + 3000;
    for (;;) { try { process.kill(pid, 0); } catch { break; } if (Date.now() > end) break; await new Promise((x) => setTimeout(x, 50)); }
    await new Promise((x) => setTimeout(x, 600));
  };
  function startWatch() {
    if (timer) return;
    timer = setInterval(() => {
      let metrics = []; try { metrics = app.getAppMetrics(); } catch {}
      for (const host of [...sessions.keys()]) {
        const fr = framesOf(host)[0]; if (!fr) continue;
        const m = metrics.find((x) => x.pid === fr.osProcessId);
        if (m && m.memory.workingSetSize / 1024 > memLimitMB) { log('forge: memory limit', host); kill(host, 'memory'); }
      }
    }, 1000);
    if (timer.unref) timer.unref();
  }
  function stopWatch() { clearInterval(timer); timer = null; }

  // ---- Electron guards ----
  function guardContents(wc) {
    // a tab that makes a second page inside itself (iframe, srcdoc, javascript:) is trying to get a clean set of browser functions
    // back (WebRTC, the one thing its CSP cannot stop). It is stopped on the spot.
    wc.on('frame-created', (_e, d) => {
      const fr = d && d.frame, par = fr && fr.parent;
      if (par && isForgeUrl(par.url)) { stats.nestedFrames++; kill(hostOf(par.url), 'frame'); }
    });
    // a forge frame may never go anywhere else (the page makes a fresh frame to reload, never re-points this one)
    wc.on('will-frame-navigate', (e) => {
      const f = e.frame; if (!f || e.isMainFrame) return;
      if (isForgeUrl(f.url)) { e.preventDefault(); stats.blockedNav++; }
    });
  }
  function guardSession(ses) {
    // everything that is not a forge frame gets what Electron gave before (allowed); forge frames get nothing
    ses.setPermissionRequestHandler((_wc, _perm, cb, d) => { const bad = isForgeUrl(d && d.requestingUrl); if (bad) stats.deniedPerms++; cb(!bad); });
    ses.setPermissionCheckHandler((_wc, _perm, _origin, d) => !isForgeUrl(d && d.requestingUrl));
  }
  // hsmedia: (music, covers, VJ pictures) skips every page's CSP, so a tab could read them: refuse it to tab frames and anything inside them
  function guardMedia(ses) { ses.webRequest.onBeforeRequest({ urls: ['hsmedia://*/*'] }, (d, cb) => { let bad = true; try { bad = !d.frame || owned(d.frame); } catch {} cb({ cancel: bad }); }); }
  function install() { protocol.handle(SCHEME, handle); guardSession(session.defaultSession); guardMedia(session.defaultSession); }
  return { open, close, handle, info, kill, settled: () => settle, framesOf, guardContents, guardSession, install, sessions, stats, setMemLimit: (n) => { memLimitMB = n; } };
}
module.exports = { createHost, buildDoc, CSP, PERMISSIONS, SCHEME, isForgeUrl };
