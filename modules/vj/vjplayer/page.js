// VJ PLAYER (VJ module, was a private add-on): the launch panel at the top of MUSIC > VJ CONTROL (#view-vjplayer, made by ../vj-stage.js). One big button opens the VJ Player in its own window (it needs a
// window of its own for the output screen). Also checks for ffmpeg, which converts clips Chromium can't play, and
// offers a quiet one-click install through winget when it is missing.
(() => {
  const root = $('#view-vjplayer');
  if (!root || hs.remote) return;
  root.innerHTML = `
    <div class="vjp-wrap">
      <div><div class="kicker">MUSIC</div><h2 class="glitch" data-text="VISUALS PLAYER">VISUALS PLAYER</h2></div>
      <div class="panel vjp-panel">
        <p class="vjp-lead">Clip grid, layers, effects and an output window for live visuals. Opens in its own window; your project saves itself.</p>
        <button class="vjp-btn big" id="vjp-open">OPEN VISUALS PLAYER</button>
        <div class="vjp-state" id="vjp-state"></div>
      </div>
      <div class="panel vjp-panel" id="vjp-ff">
        <div class="vjp-row"><b>FFMPEG</b><span id="vjp-ffs">checking…</span></div>
        <p class="vjp-note">ffmpeg turns clips Windows video can't play (ProRes, DXV/HAP .mov) into ones it can. Without it those clips stay greyed out.</p>
        <button class="vjp-btn" id="vjp-ffi" hidden>INSTALL FFMPEG (QUIET, ONE CLICK)</button>
        <pre class="vjp-log" id="vjp-log" hidden></pre>
      </div>
    </div>`;
  const $id = (i) => root.querySelector('#' + i);
  async function refresh() {
    let s; try { s = await hs.call('vjplayerStatus'); } catch { return; }
    $id('vjp-state').textContent = s.open ? (s.output ? 'Open, output window on.' : 'Open.') : '';
    $id('vjp-open').textContent = s.open ? 'SHOW VISUALS PLAYER' : 'OPEN VISUALS PLAYER';
    $id('vjp-ffs').textContent = s.installing ? 'installing…' : s.ffmpeg ? 'found' : 'not installed';
    $id('vjp-ffs').className = s.ffmpeg ? 'ok' : 'bad';
    $id('vjp-ffi').hidden = !!s.ffmpeg && !s.installing;
    $id('vjp-ffi').disabled = !!s.installing;
  }
  $id('vjp-open').addEventListener('click', async () => {
    try { await hs.call('vjplayerOpen'); } catch (e) { $id('vjp-state').textContent = 'Could not open: ' + e.message; }
    setTimeout(refresh, 800);
  });
  $id('vjp-ffi').addEventListener('click', async () => {
    const b = $id('vjp-ffi'); b.disabled = true; b.textContent = 'INSTALLING… (about 1–3 minutes)'; $id('vjp-ffs').textContent = 'installing…';
    let r; try { r = await hs.call('vjplayerInstallFfmpeg'); } catch (e) { r = { ok: false, error: e.message }; }
    b.textContent = 'INSTALL FFMPEG (QUIET, ONE CLICK)';
    const log = $id('vjp-log'); log.hidden = r.ok; log.textContent = r.ok ? '' : (r.error || r.log || 'winget did not finish');
    refresh();
  });
  // check when the tab is shown (cheap: one file lookup), and every 5 s while it is on screen
  let timer = null;
  const tick = () => { if (root.classList.contains('active') || root.offsetParent) refresh(); };
  new MutationObserver(tick).observe(root, { attributes: true, attributeFilter: ['class', 'style'] });
  timer = setInterval(tick, 5000);
  refresh();
  // embedded in MUSIC > VJ: also a quick button in the VJ stage's top bar
  if (root.classList.contains('vjp-embed')) {
    const addBar = (n) => {
      const bar = document.querySelector('#vj-stage .vj-bar');
      if (!bar) { if (n < 40) setTimeout(() => addBar(n + 1), 250); return; }
      if (bar.querySelector('.vjp-barbtn')) return;
      const b = document.createElement('button'); b.className = 'chip vjp-barbtn'; b.textContent = '▦ PLAYER';
      b.title = 'Open the VISUALS PLAYER (clip grid, layers, output window) in its own window';
      b.addEventListener('click', () => $id('vjp-open').click());
      bar.insertBefore(b, bar.firstChild);
    };
    addBar(0);
  }
})();
