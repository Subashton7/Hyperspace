// VIDEO BENCH tab (VIDEO module): the ffmpeg bench page (C:\dev\video-bench) in an iframe, with HYPERSPACE's own
// bar on top: ADD FILES (Windows picker, real files, hard-linked in), RESULTS / SOURCES folders, RELOAD.
// The page loads only when the tab is first opened. Main side: ./main.js.
(() => {
  const root = document.getElementById('view-videobench');
  if (!root || typeof hs === 'undefined' || hs.remote) return;
  const clean = (e) => String((e && e.message) || e).replace(/^.*Error:\s*/, '');
  root.innerHTML = `
    <div class="vb-bar">
      <span class="vb-title">VIDEO BENCH</span>
      <span class="vb-sub">ffmpeg tools · one job at a time</span>
      <span class="vb-msg" id="vb-msg"></span>
      <button type="button" class="chip mini" id="vb-add" title="Pick clips from anywhere on this PC (no copy is made on the same drive)">+ ADD FILES</button>
      <button type="button" class="chip mini" id="vb-out" title="Open the folder with the finished results">RESULTS</button>
      <button type="button" class="chip mini" id="vb-in" title="Open the folder with the source clips">SOURCES</button>
      <button type="button" class="chip mini" id="vb-ff" hidden title="ffmpeg is missing. Installs it quietly with Windows' own app installer (winget), once for all of HYPERSPACE (the VJ PLAYER uses the same copy). About 1 to 3 minutes">GET FFMPEG</button>
      <button type="button" class="chip mini" id="vb-reload" title="Reload the bench page">RELOAD</button>
    </div>
    <div class="vb-help" id="vb-help" hidden></div>
    <iframe id="vb-frame" title="VIDEO BENCH" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" referrerpolicy="no-referrer"></iframe>`;
  const q = (id) => root.querySelector('#' + id), frame = q('vb-frame');
  const say = (t, bad) => { const m = q('vb-msg'); m.textContent = t; m.classList.toggle('bad', !!bad); };
  const help = (t) => { const h = q('vb-help'); h.hidden = !t; h.textContent = t || ''; frame.hidden = !!t; };
  let base = '', loaded = false, busy = false;
  const load = (pick) => { frame.src = base + '?embed=1' + (pick ? '&pick=' + encodeURIComponent(pick) : '') + '&t=' + Date.now(); };
  async function start(force) {
    if ((loaded && !force) || busy) return;
    busy = true; help(''); say('Starting…');
    try {
      const r = await hs.call('videobenchStart');
      for (const id of ['vb-add', 'vb-out', 'vb-in']) q(id).hidden = !!r.missing; // (no bench program on this PC: these cannot do anything)
      if (!r.ok) { say(''); help(r.msg); q('vb-reload').textContent = 'RETRY'; return; }
      q('vb-reload').textContent = 'RELOAD';
      base = r.url; loaded = true; say(''); load();
      ffCheck();
    } catch (e) { say(''); help(clean(e)); }
    finally { busy = false; }
  }
  async function ffCheck() { // the one shared ffmpeg (src/ffmpeg.js): show GET FFMPEG only when it is missing
    try { const s = await hs.call('videobenchFfmpeg'); q('vb-ff').hidden = !!s.found; if (s.installing) { q('vb-ff').disabled = true; q('vb-ff').textContent = 'INSTALLING…'; } } catch {}
  }
  q('vb-ff').addEventListener('click', async () => {
    const b = q('vb-ff'); b.disabled = true; b.textContent = 'INSTALLING…'; say('Getting ffmpeg (1 to 3 minutes, no window opens)…');
    try { const r = await hs.call('videobenchInstallFfmpeg'); if (r.ok) { say('ffmpeg is installed'); b.hidden = true; start(true); } else say(r.error || 'The install did not finish', true); }
    catch (e) { say(clean(e), true); }
    finally { b.disabled = false; b.textContent = 'GET FFMPEG'; }
  });
  q('vb-reload').addEventListener('click', () => start(true));
  q('vb-out').addEventListener('click', () => hs.call('videobenchOpenFolder', 'out').catch((e) => say(clean(e), true)));
  q('vb-in').addEventListener('click', () => hs.call('videobenchOpenFolder', 'in').catch((e) => say(clean(e), true)));
  q('vb-add').addEventListener('click', async () => {
    try {
      const added = await hs.call('videobenchAddFiles');
      if (!added.length) return;
      say(added.length === 1 ? 'Added ' + added[0] : 'Added ' + added.length + ' clips');
      if (!loaded) await start(true); else load(added[added.length - 1]);
    } catch (e) { say(clean(e), true); }
  });
  if (window.HS && HS.onView) HS.onView((v) => { if (v === 'videobench') start(false); });
  if (document.getElementById('view-videobench').classList.contains('active')) start(false);
})();
