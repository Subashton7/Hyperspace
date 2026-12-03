// DJ DECKS (CRATE sub-tab): two decks on the CRATE engine. Scrolling beat-gridded waveforms, overviews,
// CUE / PLAY / SYNC, rekordbox hot cues, pitch with key lock, a 3-band isolator with kills, filter sweep,
// channel faders with meters, equal-power crossfader, and AUTO DROP LINE-UP for doubles: the other deck takes
// the MASTER deck's tempo and starts so both drops land on the same beat. ⚑ SET DROP marks a drop by hand,
// which that track uses from then on and which retrains the drop finder for every other track.
// KEYBOARD CONTROL (the box at the top): click it to arm, then every key goes to the DJ page only. See kbKey below.
// DJ MODULE (modules/dj, was renderer/crate-dj.js): a "base" script, so it runs early, right after the MUSIC PLAYER's
// crate.js (module.json "needs": music-lib, player). The #cr-dj box it fills is still in Core's index.html.
// Without the player (window.CRATE) or the library (window.MusicLib) it does nothing and window.CrateDJ stays null;
// crate.js only ever calls it as window.CrateDJ?.x().
window.CrateDJ = (() => {
  if (window.hs && hs.liteBoot) return null; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  const box = document.getElementById('cr-dj');
  if (!box || !window.CRATE || !window.CRATE.C || !window.CRATE.E || !window.MusicLib) return null; // decks + player state come from the player, the library from music-lib
  const ML = window.MusicLib;
  // C.lib / C.byId / C.state / C.feats are music-lib's (read them, never replace them except C.feats via ML.features);
  // C.cur / C.mix / C.deck are the player's, and this page may set them only while it drives the decks (see modules/music-lib/MODULE.md)
  const { C, E, names, keyLabel, camelot, keyHue, art, fmtLen, fetchWave, trackUrl, CUE_COLORS } = window.CRATE;
  const DK = { A: E.A, B: E.B };
  let nDecks = 2;
  const ACTIVE = () => 'ABCD'.slice(0, nDecks).split('');
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const deckHtml = (x) => `
    <div class="dj-deck" data-deck="${x}">
      <div class="dj-head"><span class="dj-letter">${x}</span><span class="dj-art"></span>
        <div class="dj-names"><b class="dj-title">drop a track here</b><span class="dj-artist">${x === 'A' ? "or press a row's letter below" : x === 'B' ? "or Shift + a row's letter below" : `or press ${x} on a row below`}</span></div>
        <div class="dj-stats"><b class="dj-bpm">—</b><span class="dj-key"></span><span class="dj-time">0:00 / −0:00</span><span class="dj-gridtag"></span></div></div>
      <div class="dj-over"><canvas></canvas></div>
      <div class="dj-trans">
        <button class="dj-btn cue" data-a="cue" title="Cue: jump back and wait · while stopped, sets the cue">CUE</button>
        <button class="dj-btn play" data-a="play">▶</button>
        <button class="dj-btn" data-a="sync" title="Follow the MASTER deck's tempo (BPM × tempo) and line the beats up · press again to let go">SYNC</button>
        <button class="dj-btn" data-a="lock" title="Key lock: change tempo without changing pitch">KEY LOCK</button>
        <button class="dj-btn master" data-a="master" title="The master deck sets the tempo and the drop the other deck lines up to">MASTER</button>
        <button class="dj-btn autodrop" data-a="autodrop" title="This deck jumps to the master's tempo and drop (on the master deck: the other deck follows)">⇆ AUTO DROP</button>
        <button class="dj-btn setdrop" data-a="setdrop" title="Mark the drop at the playhead (snaps to the bar). Shift-click: DROP 2 · Alt-click: forget your marks. Every mark teaches the drop finder.">⚑ SET DROP</button>
        <div class="dj-pitch"><span>TEMPO <b class="dj-pv">0.0%</b></span><input type="range" class="slider" data-a="pitch" min="-8" max="8" step="0.05" value="0" /></div>
      </div>
      <div class="dj-pads"></div>
    </div>`;
  const chHtml = (x) => `
    <div class="dj-ch" data-ch="${x}">
      <div class="dj-chl">${x}</div>
      ${['high', 'mid', 'low'].map((b) => `<div class="dj-eq"><span>${b === 'high' ? 'HI' : b === 'mid' ? 'MID' : 'LOW'}</span><input type="range" class="slider" data-eq="${b}" min="-26" max="6" step="0.5" value="0" title="Double-click to reset" /><button class="dj-kill" data-kill="${b}" title="Kill the ${b}s">K</button></div>`).join('')}
      <div class="dj-eq"><span>FILTER</span><input type="range" class="slider" data-filter min="-1" max="1" step="0.01" value="0" title="Left: low-pass · right: high-pass · double-click resets" /></div>
      <div class="dj-fader"><div class="dj-vu"><i></i></div><input type="range" class="vfader" data-fader min="0" max="1" step="0.01" value="1" /></div>
    </div>`;
  const tipOn = () => { try { return !localStorage.getItem('hs-dj-tip-x'); } catch { return true; } };
  box.innerHTML = `
    <div class="dj-top">
    <div class="dj-tip" id="dj-tip"><b>NO TRACKS YET?</b> press <button class="act" data-em="scan">⟳ SCAN MY MUSIC</button> and your library shows up in the TRACK BROWSER below. Then press a row's yellow letter to load it on deck A (Shift + letter for deck B), or double-click it. You can also drag song files from Explorer onto this page. <button class="chip mini" id="dj-tip-x">GOT IT</button></div>
    <div class="dj-kb" id="dj-kb" tabindex="0">
      <div class="kb-top">
        <b class="kb-title">⌨ KEYBOARD CONTROL</b><span class="kb-state" id="kb-state">CLICK HERE TO LOCK DJ MODE</span>
        <span class="kb-lamp" id="kb-caps" title="Caps Lock is the SHIFT LAYER: this lamp matches your keyboard light"><i></i>CAPS · SHIFT LAYER</span>
        <span class="kb-read">DECK <b id="kb-deck">A</b> · SKIP <b id="kb-skip">4 s</b> · BPM STEP <b id="kb-bpm">0.1</b> · RANGE ±<b id="kb-range">8</b>%</span>
        <span class="kb-next" id="kb-next"></span><span class="kb-btns"><button class="chip mini" id="dj-help-btn" title="Every key, the deck layout, the grid lines and a 5-step first mix (or press ?)">? KEYS + HOW TO MIX</button><button class="chip mini js-addmusic" title="Add music: a folder, a SoundCloud track, or rescan">＋ ADD MUSIC</button><button class="chip mini" id="dj-adddeck" title="Add deck 3, then deck 4">＋ ADD DECK</button></span>
      </div>
      <div class="kb-legend">
        <div><em>KEYS</em> <kbd>A</kbd>-<kbd>Z</kbd> load the lettered row on deck A (<kbd>SHIFT</kbd> + letter: deck B) · <kbd>▲</kbd><kbd>▼</kbd> pick a row · <kbd>ENTER</kbd> load it on the active deck · <kbd>1</kbd>-<kbd>4</kbd> active deck · <kbd>SPACE</kbd> play/pause · <kbd>◀</kbd><kbd>▶</kbd> skip · <kbd>[</kbd><kbd>]</kbd> skip step · <kbd>+</kbd><kbd>−</kbd> BPM · <kbd>/</kbd><kbd>*</kbd> BPM step · <kbd>5</kbd>-<kbd>9</kbd> hot cue 1-5 · <kbd>?</kbd> all keys · <kbd>ESC</kbd> exit DJ mode</div>
        <div class="sh"><em>CAPS LOCK ON = SHIFT LAYER</em> <kbd>SPACE</kbd> cue · <kbd>◀</kbd><kbd>▶</kbd> jump 8 bars · <kbd>▲</kbd><kbd>▼</kbd> channel fader · <kbd>ENTER</kbd> load on the next deck · <kbd>+</kbd><kbd>−</kbd> tempo range 4/8/16/50% · <kbd>/</kbd> reset tempo · <kbd>*</kbd> sync · <kbd>5</kbd>-<kbd>9</kbd> SET hot cue 1-5 here</div>
      </div>
    </div>
    <div class="dj-waves"><div class="dj-zoom" data-z="A"><canvas></canvas><span>A</span></div><div class="dj-zoom" data-z="B"><canvas></canvas><span>B</span></div><div class="dj-zoom hidden" data-z="C"><canvas></canvas><span>C</span></div><div class="dj-zoom hidden" data-z="D"><canvas></canvas><span>D</span></div></div>
    <div class="dj-row">
      ${deckHtml('A')}
      <div class="dj-mixer">
        <div class="dj-chs">${chHtml('A')}${chHtml('B')}</div>
        <div class="dj-xf"><span>A</span><input type="range" class="slider" id="dj-xf" min="0" max="1" step="0.005" value="0" title="Crossfader · double-click to centre" /><span>B</span></div>
        <div class="dj-tools"><button class="act" id="dj-drops" title="Match the other deck's tempo to the MASTER and start it so both drops hit on the same beat">⇆ AUTO DROP LINE-UP</button><button class="act" id="dj-dbl" title="Show doubles for the playing deck">DOUBLES</button></div>
        <div class="dj-lock" title="Time to each deck's next drop: lights up when they'll hit together"><span data-l="A">A —</span><span data-l="B">B —</span></div>
        <div class="dj-phase"><i class="pa"></i><i class="pb"></i></div>
      </div>
      ${deckHtml('B')}
    </div>
    <div class="dj-row dj-row2 hidden">
      ${deckHtml('C')}
      <div class="dj-mixer"><div class="dj-chs">${chHtml('C')}${chHtml('D')}</div></div>
      ${deckHtml('D')}
    </div>
    </div>
    <div class="djb" id="djb">
      <div class="djb-src" id="djb-src"></div>
      <div class="djb-main">
        <div class="djb-top"><b class="djb-title" id="djb-title">ALL TRACKS</b><span class="djb-count" id="djb-count"></span>
          <input class="rt-input djb-q" id="djb-q" placeholder="search…  bpm:140  key:8A  genre:dubstep" spellcheck="false" />
          <span class="djb-btns" id="djb-btns"></span></div>
        <div class="djb-head" id="djb-head"><span title="Press this letter to load the row on deck A · Shift + letter: deck B">⌨</span><span></span><span data-bs="color" title="rekordbox colour">●</span><span data-bs="title">TITLE</span><span data-bs="artist">ARTIST</span><span title="Whole-track overview: tall = loud, warm = bass, cyan = bright highs">WAVE</span><span data-bs="bpm">BPM</span><span data-bs="key">KEY</span><span data-bs="len">TIME</span><span data-bs="rating" title="rekordbox rating">RATING</span><span>ON</span><span></span></div>
        <div class="djb-body" id="djb-body"><div class="djb-rows" id="djb-rows"></div></div>
        <div class="djb-hint" id="djb-hint"></div>
      </div>
    </div>`;
  const deckEl = (x) => box.querySelector(`.dj-deck[data-deck="${x}"]`);
  const chEl = (x) => box.querySelector(`.dj-ch[data-ch="${x}"]`);
  const zoomEl = (x) => box.querySelector(`.dj-zoom[data-z="${x}"]`);

  // ---------------- 2 to 4 decks ----------------
  function applyDecks() {
    for (let i = 0; i < nDecks; i++) DK['ABCD'[i]] = E.decks[i] || E.addDeck();
    for (const x of 'CD') {
      const on = ACTIVE().includes(x);
      deckEl(x).classList.toggle('hidden', !on); chEl(x).classList.toggle('hidden', !on); zoomEl(x).classList.toggle('hidden', !on);
    }
    box.querySelector('.dj-row2').classList.toggle('hidden', nDecks < 3);
    document.getElementById('view-crate').dataset.nd = String(nDecks); // the A B C D load buttons on track rows follow the deck count
    const ad = box.querySelector('#dj-adddeck');
    ad.disabled = nDecks >= 4; ad.textContent = nDecks >= 4 ? '4 DECKS (MAX)' : `＋ ADD DECK ${'ABCD'[nDecks]}`;
    for (const x of ACTIVE()) { renderDeck(x); syncPitch(x); }
    lsSet('dj-ndecks', nDecks);
    if (nDecks <= 2 && 'CD'.includes(kbDeck)) kbDeck = 'A';
    paintKb();
  }
  function addDeck() { if (nDecks >= 4) return; nDecks++; applyDecks(); toast(`DECK ${'ABCD'[nDecks - 1]} ADDED`); }

  // ---------------- hot cues: rekordbox's, plus your own (keyboard SHIFT LAYER + 5-9), saved per track ----------------
  let HC = {};
  try { HC = JSON.parse(lsGet('dj-hotcues') || '{}') || {}; } catch { HC = {}; }
  // { 1: {ms, col, mine}, ... 8 }
  function hotMap(t) {
    const m = {};
    for (const c of t?.cues || []) if (c[1] > 0 && c[1] <= 8) m[c[1]] = { ms: c[0], col: c[2] || c[1] };
    for (const [n, ms] of Object.entries(HC[t?.id] || {})) m[n] = { ms, col: +n, mine: true };
    return m;
  }
  function setHot(x, n) {
    const d = DK[x];
    if (!d?.track) return toast(`LOAD A TRACK ON DECK ${x} FIRST`, true);
    (HC[d.track.id] = HC[d.track.id] || {})[n] = Math.round(d.el.currentTime * 1000);
    lsSet('dj-hotcues', JSON.stringify(HC));
    renderDeck(x);
    toast(`DECK ${x} · HOT CUE ${n} SET AT ${fmtLen(d.el.currentTime)}`);
  }

  // ---------------- loading ----------------
  async function load(x, t) {
    if (!t?.exists) return toast('THAT FILE IS MISSING', true);
    const d = DK[x];
    if (!d.el.paused && !confirmLoad(x)) return;
    d.el.pause();
    if (C.mix) C.mix = null;
    E.resetDeck(d);
    d.gridState = 'busy';
    const p = E.load(d, t, trackUrl(t));
    // show it on the deck at once (the waveform and grid follow), and flash the deck so you see where it went
    if (C.deck === d) C.cur = t;
    d.feat = C.feats[t.id] || null;
    renderDeck(x); flashDeck(x); brRender(true);
    toast(`DECK ${x} · ${names(t).title.toUpperCase()}`);
    ML.emit('load-on-deck', { deck: x, track: t });
    try { document.dispatchEvent(new CustomEvent('hs-dj-loaded', { detail: { deck: x, id: t.id, same: ACTIVE().some((y) => y !== x && DK[y] && DK[y].track && DK[y].track.id === t.id) } })); } catch {} // eggs.js
    await p;
    if (d.track !== t) return;
    if (d.el.error) { d.gridState = 'none'; renderDeck(x); return toast(`DECK ${x} · COULDN'T PLAY THAT FILE`, true); }
    // the grid first: rekordbox's, else one HYPERSPACE already worked out for the browser preview
    const mw = MW.get(mwKey(t));
    if (mw?.grid && !d.grid) { d.grid = gridBeats(mw.grid, d.el.duration || t.len || mw.len); d.gridFocus = 'mid'; if (!t.bpm) d.nbpm = mw.grid.bpm; }
    const lo = await fetchWave(t).catch(() => null);
    if (d.track !== t) return;
    d.wave = lo;
    if (!E.gridOf(d)?.length) await E.ensureGrid(d, 'mid', trackUrl(t));
    if (d.track !== t) return;
    d.gridState = E.gridOf(d)?.length ? 'ok' : 'none';
    const first = E.gridOf(d)?.find((b) => b[1] === 1);
    if (d.el.paused && d.el.currentTime < 0.5) { d.cue = first ? first[0] / 1000 : 0; d.el.currentTime = d.cue; }
    renderDeck(x);
    if (t.wave) fetchWave(t, Math.min(80000, Math.round((t.len || 300) * 75))).then((w) => { if (d.track === t) d.hi = w; }).catch(() => {});
  }
  function flashDeck(x) {
    const el = deckEl(x);
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    zoomEl(x).classList.remove('flash'); void zoomEl(x).offsetWidth; zoomEl(x).classList.add('flash');
  }
  let armed = null;
  function confirmLoad(x) {
    if (armed === x) { armed = null; return true; }
    armed = x;
    setTimeout(() => { if (armed === x) armed = null; }, 2500);
    toast(`DECK ${x} IS PLAYING · LOAD AGAIN TO REPLACE IT`, true);
    return false;
  }
  // the deck that isn't carrying the music
  function loadFree(t) {
    const x = E.A.el.paused && !(E.A.track && !E.B.track) ? 'A' : E.B.el.paused ? 'B' : 'A';
    return load(!E.A.track ? 'A' : !E.B.track ? 'B' : x, t);
  }
  for (const x of ['A', 'B', 'C', 'D']) {
    const el = deckEl(x);
    el.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/hs-track')) { e.preventDefault(); el.classList.add('drop'); } });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop'); const t = C.byId.get(e.dataTransfer.getData('text/hs-track')); if (t) { armed = x; load(x, t); } });
  }

  function renderDeck(x) {
    const d = DK[x], t = d.track, el = deckEl(x);
    if (!t) return;
    const n = names(t);
    el.querySelector('.dj-art').innerHTML = art(t, 'dj-artimg');
    el.querySelector('.dj-title').textContent = n.title;
    el.querySelector('.dj-artist').textContent = n.artist || '';
    const cam = camelot(t.key);
    el.querySelector('.dj-key').innerHTML = t.key ? `<i class="kb" style="--kh:${keyHue(cam)}">${keyLabel(t)}</i>` : '';
    el.querySelector('.dj-gridtag').textContent = d.gridState === 'none' ? 'NO GRID: not analysed' : d.gridState === 'busy' ? 'finding the beat…' : (d.wave?.beats?.length ? 'GRID: rekordbox' : 'GRID: HYPERSPACE');
    el.querySelector('.dj-gridtag').className = `dj-gridtag ${d.gridState || ''}`;
    const hot = hotMap(t);
    el.querySelector('.dj-pads').innerHTML = [...Array(8)].map((_, i) => {
      const c = hot[i + 1];
      return `<button class="dj-pad${c ? ' set' : ''}" data-pad="${i + 1}"${c ? ` data-ms="${c.ms}" style="--cc:${CUE_COLORS[c.col % 8]}" title="${fmtLen(c.ms / 1000)}${c.mine ? ' (yours)' : ''}${i < 5 ? ` · keyboard: ${i + 5}` : ''}"` : ` title="empty${i < 5 ? ` · keyboard: caps lock + ${i + 5} sets it` : ''}"`}>${String.fromCharCode(65 + i)}${i < 5 ? `<sub>${i + 5}</sub>` : ''}</button>`;
    }).join('');
    el.querySelector('[data-a="lock"]').classList.toggle('on', d.el.preservesPitch);
  }

  // ---------------- controls ----------------
  box.addEventListener('click', (e) => {
    const deck = e.target.closest('.dj-deck');
    if (deck) {
      const x = deck.dataset.deck, d = DK[x];
      const a = e.target.closest('[data-a]')?.dataset.a;
      const pad = e.target.closest('[data-pad]');
      if (!d.track && (a || pad)) return toast(`LOAD A TRACK ON DECK ${x} FIRST`, true);
      E.resume();
      if (a === 'play') { d.el.paused ? d.el.play() : d.el.pause(); }
      else if (a === 'cue') {
        if (!d.el.paused) { d.el.pause(); d.el.currentTime = d.cue; }
        else { // set the cue here, snapped to the nearest beat
          const p = E.phase(d);
          d.cue = Math.max(0, p ? d.el.currentTime - (p.frac < 0.5 ? p.frac : p.frac - 1) * p.len : d.el.currentTime);
          d.el.currentTime = d.cue;
          toast(`CUE ${x} · ${fmtLen(d.cue)}`);
        }
      } else if (a === 'sync') doSync(x);
      else if (a === 'master') { setMaster(x, true); toast(`DECK ${x} IS MASTER · SYNCED DECKS FOLLOW ITS TEMPO`); }
      else if (a === 'autodrop') lineUpDrops(x);
      else if (a === 'setdrop') setDrop(x, e.shiftKey ? 2 : null, e.altKey);
      else if (a === 'lock') { E.setKeyLock(d, !d.el.preservesPitch); renderDeck(x); }
      else if (pad?.dataset.ms) { d.el.currentTime = +pad.dataset.ms / 1000; if (d.el.paused) d.el.play(); }
      const ov = e.target.closest('.dj-over');
      if (ov && d.track) { const r = ov.getBoundingClientRect(); d.el.currentTime = ((e.clientX - r.left) / r.width) * (d.el.duration || d.track.len || 0); }
      return;
    }
    const kill = e.target.closest('[data-kill]');
    if (kill) { const x = kill.closest('.dj-ch').dataset.ch, d = DK[x], b = kill.dataset.kill; E.setKill(d, b, !d.kill[b]); kill.classList.toggle('on', d.kill[b]); return; }
    if (e.target.id === 'dj-drops') lineUpDrops();
    if (e.target.id === 'dj-dbl') brSetSource({ kind: 'doubles' }); // the TRACK BROWSER lists doubles for the playing deck
  });
  box.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.a === 'pitch') { const x = t.closest('.dj-deck').dataset.deck; unsyncByHand(x); E.setPitch(DK[x], +t.value); syncPitch(x); }
    else if (t.dataset.eq) E.setEq(DK[t.closest('.dj-ch').dataset.ch], t.dataset.eq, +t.value);
    else if ('filter' in t.dataset) E.setFilter(DK[t.closest('.dj-ch').dataset.ch], +t.value);
    else if ('fader' in t.dataset) E.setFader(DK[t.closest('.dj-ch').dataset.ch], +t.value);
    else if (t.id === 'dj-xf') E.setXf(+t.value);
  });
  box.addEventListener('dblclick', (e) => { // knobs snap home
    const t = e.target;
    if (t.id === 'dj-xf') { t.value = 0.5; E.setXf(0.5); }
    else if (t.dataset.eq) { t.value = 0; E.setEq(DK[t.closest('.dj-ch').dataset.ch], t.dataset.eq, 0); }
    else if ('filter' in t.dataset) { t.value = 0; E.setFilter(DK[t.closest('.dj-ch').dataset.ch], 0); }
    else if (t.dataset.a === 'pitch') { const x = t.closest('.dj-deck').dataset.deck; unsyncByHand(x); t.value = 0; E.setPitch(DK[x], 0); syncPitch(x); }
  });
  function syncPitch(x) {
    const d = DK[x], el = deckEl(x);
    el.querySelector('[data-a="pitch"]').value = d.pitch;
    el.querySelector('.dj-pv').textContent = `${d.pitch >= 0 ? '+' : ''}${d.pitch.toFixed(1)}%`;
  }

  // ---------------- MASTER + AUTO DROP LINE-UP ----------------
  // Exactly one deck is MASTER: the tempo every SYNCed deck follows. Press MASTER on a deck to move it there.
  // Nobody picked one (or the master deck is empty): the first deck playing takes it, then the first loaded one.
  let master = 'A', masterByHand = false;
  try { const v = localStorage.getItem('dj-master'); if (/^[ABCD]$/.test(v || '')) master = v; } catch {}
  function markMaster() {
    if (lsGet('dj-master') !== master) lsSet('dj-master', master);
    E.masterDeck = DK[master] || null;
    for (const x of 'ABCD') {
      deckEl(x).querySelector('[data-a="master"]').classList.toggle('on', x === master);
      deckEl(x).querySelector('[data-a="sync"]').classList.toggle('on', !!DK[x]?.synced && x !== master);
    }
  }
  function setMaster(x, byHand) {
    if (byHand) masterByHand = true;
    if (master === x) return markMaster();
    master = x;
    if (DK[x]) DK[x].synced = false; // the master leads; it doesn't follow anyone
    markMaster();
    E.follow();
  }
  function ensureMaster() {
    const ds = ACTIVE(), has = (y) => ds.includes(y) && DK[y]?.track;
    const playing = ds.find((y) => DK[y]?.track && !DK[y].el.paused);
    if (!has(master)) { const p = playing || ds.find((y) => DK[y]?.track); if (p) setMaster(p); else E.masterDeck = DK[master] || null; return; }
    // the first deck to start playing takes MASTER, unless you picked one by hand
    if (!masterByHand && DK[master].el.paused && playing && playing !== master) setMaster(playing);
    E.masterDeck = DK[master];
  }
  // SYNC: this deck's tempo follows the master (effective BPM = track BPM × tempo), beats lined up; press again to let go
  function doSync(x) {
    const d = DK[x];
    if (!d?.track) return toast(`LOAD A TRACK ON DECK ${x} FIRST`, true);
    ensureMaster();
    if (d.synced) { d.synced = false; markMaster(); return toast(`DECK ${x} SYNC OFF`); }
    if (master === x) { // SYNC on the master: the other deck becomes master and this one follows it
      const ds = ACTIVE().filter((y) => y !== x && DK[y]?.track);
      const o = ds.find((y) => !DK[y].el.paused) || ds[0];
      if (!o) return toast('NOTHING ON ANOTHER DECK TO SYNC TO', true);
      setMaster(o, true);
      toast(`MASTER MOVED TO DECK ${o}`);
    }
    const m = DK[master];
    d.synced = true;
    markMaster();
    if (!E.bpmNative(d) || !E.bpmNative(m)) return toast(`SYNC ON · WAITING FOR THE BPM OF DECK ${E.bpmNative(d) ? m.name : x} (still finding the beat)`);
    E.sync(d, m);
    fitRange(x); syncPitch(x);
    toast(`DECK ${x} SYNCED TO MASTER ${m.name} · ${E.bpmNow(m).toFixed(1)} BPM`);
  }
  // moving a synced deck's tempo by hand lets go of SYNC (the master's tempo is yours to change)
  function unsyncByHand(x) {
    const d = DK[x];
    if (d?.synced && x !== master) { d.synced = false; markMaster(); toast(`DECK ${x} SYNC OFF (you moved its tempo)`); }
  }
  // a synced deck can need more than its tempo range (e.g. +12% on a ±8% slider): widen the range to fit
  function fitRange(x) {
    const need = Math.abs(DK[x].pitch);
    if (need <= rangeOf[x] + 1e-9) return;
    rangeOf[x] = RANGES.find((r) => r >= need - 1e-9) || RANGES[RANGES.length - 1];
    applyRange(x); paintKb();
  }
  E.followGate = () => C.mode === 'dj';
  E.onTempo = () => { for (const x of ACTIVE()) if (DK[x]?.synced) { fitRange(x); syncPitch(x); } };
  const drops = (t) => { const f = t && C.feats[t.id]; return [f?.d1ms, f?.d2ms].filter((v) => v > 0).map((v) => v / 1000); };
  const downbeats = (d) => (d.wave?.beats || []).filter((b) => b[1] === 1).map((b) => b[0] / 1000);

  // One press: the following deck takes the master's tempo and jumps so its drop lands on the master's next
  // drop, or, when the master has no drop ahead, on the master's next 16-bar phrase (then 8, then 4).
  // follow = the deck that moves (its own ⇆ AUTO DROP button); pressed on the master, the other deck moves.
  // Master stopped: it's cued 16 bars before its drop and both start together.
  function lineUpDrops(follow) {
    let s = follow ? DK[follow] : E.other(DK[master]);
    let m = E.other(s);
    if (follow && follow === master) { s = E.other(DK[follow]); m = DK[follow]; }
    if (!m.track || !s.track) return toast('LOAD A TRACK ON BOTH DECKS', true);
    if (m !== DK[master]) setMaster(m.name, true);
    const md = drops(m.track), sd = drops(s.track);
    if (!sd.length) return toast(`NO DROP KNOWN ON DECK ${s.name} · PLAY TO IT AND PRESS ⚑ SET DROP`, true);
    E.resume();
    const db = downbeats(m);
    if (m.el.paused && md.length) {
      const i = db.findIndex((t) => t >= md[0] - 0.05);
      m.el.currentTime = i >= 16 ? db[i - 16] : Math.max(0, md[0] - 16 * 4 * 60 / (m.track.bpm || 140));
    }
    s.synced = true; markMaster(); E.sync(s, m); fitRange(s.name); syncPitch(s.name);
    const now = m.el.currentTime, rateM = m.el.playbackRate || 1, rateS = s.el.playbackRate || 1;
    const lead = 2.5; // seconds of warning at least
    // where the master can take a drop: its own drops first, then phrase lines counted from its first drop
    const anchor = md.length ? Math.max(0, db.findIndex((t) => t >= md[0] - 0.05)) : 0;
    const spots = [...md.filter((t) => t - now >= lead).map((t) => ({ t, kind: 'drop' }))];
    for (const step of [16, 8, 4]) for (let i = 0; i < db.length; i++) if (((i - anchor) % step + step) % step === 0 && db[i] - now >= lead) spots.push({ t: db[i], kind: `${step}-bar phrase` });
    let pick = null;
    for (const sp of spots) {
      const wait = (sp.t - now) / rateM;
      const sDrop = sd.find((x) => x - wait * rateS >= 0); // its build-up has to fit before the drop
      if (sDrop != null) { pick = { ...sp, wait, sDrop }; break; }
    }
    if (!pick) return toast(`NOTHING FITS · DECK ${m.name} HAS LESS THAN ${lead} s TO GO`, true);
    s.el.currentTime = pick.sDrop - pick.wait * rateS;
    if (m.el.paused) m.el.play();
    if (s.el.paused) s.el.play();
    lock = { m: m.name, s: s.name, mAt: pick.t, sAt: pick.sDrop };
    toast(`${s.name} FOLLOWS ${m.name} · ${E.bpmNow(m).toFixed(1)} BPM · DROP ${pick.kind === 'drop' ? 'ON ITS DROP' : `ON ITS NEXT ${pick.kind.toUpperCase()}`} IN ${pick.wait.toFixed(1)} s`);
  }
  let lock = null;
  // the countdown under the button: seconds to each deck's next drop (or locked target)
  function drawLock() {
    for (const x of ['A', 'B']) {
      const d = DK[x], el = box.querySelector(`.dj-lock [data-l="${x}"]`);
      if (!d.track) { el.textContent = `${x} —`; el.className = ''; continue; }
      const now = d.el.currentTime, rate = d.el.playbackRate || 1;
      const mine = lock && (lock.m === x ? lock.mAt : lock.s === x ? lock.sAt : null);
      const next = mine != null && mine > now ? mine : drops(d.track).find((t) => t > now);
      const secs = next != null ? (next - now) / rate : null;
      el.dataset.s = secs ?? '';
      el.textContent = `${x}${x === master ? ' ★' : ''} ${secs != null ? `DROP ${secs.toFixed(1)} s` : 'no drop ahead'}`;
    }
    const a = parseFloat(box.querySelector('.dj-lock [data-l="A"]').dataset.s), b = parseFloat(box.querySelector('.dj-lock [data-l="B"]').dataset.s);
    box.querySelector('.dj-lock').classList.toggle('locked', !E.A.el.paused && !E.B.el.paused && Math.abs(a - b) < 0.08);
    if (lock && (DK[lock.m].el.currentTime > lock.mAt + 1)) lock = null;
  }

  // ---------------- drop corrections (they teach the finder) ----------------
  async function setDrop(x, which, clear) {
    const d = DK[x], t = d.track;
    if (!t || String(t.id).startsWith('f')) return toast('ONLY TRACKS ANALYSED IN REKORDBOX', true);
    const now = d.el.currentTime, f = C.feats[t.id] || {};
    if (!which) { // the nearer of the two drops (or DROP 2 when well past DROP 1 and there's no DROP 2 yet)
      const d1 = f.d1ms > 0 ? f.d1ms / 1000 : null, d2 = f.d2ms > 0 ? f.d2ms / 1000 : null;
      which = d1 == null ? 1 : d2 != null ? (Math.abs(now - d2) < Math.abs(now - d1) ? 2 : 1) : (now - d1 > 40 ? 2 : 1);
    }
    try {
      if (clear) { await hs.call('libDropFix', t.id, 1, 0); await hs.call('libDropFix', t.id, 2, 0); }
      const r = clear ? null : await hs.call('libDropFix', t.id, which, Math.round(now * 1000));
      await ML.features(); // the store re-reads the drop numbers (C.feats is the store's)
      toast(clear ? 'YOUR DROP MARKS FOR THIS TRACK ARE GONE' : `DROP ${which} SET AT ${fmtLen(r.ms / 1000)} · THE FINDER HAS LEARNED FROM ${r.corrections} TRACK${r.corrections === 1 ? '' : 'S'}`);
    } catch (e) { toast(e.message, true); }
  }

  // ---------------- drawing ----------------
  function fit(cv) {
    const r = cv.parentElement.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(r.width * dpr)), h = Math.max(2, Math.round(r.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return { ctx: cv.getContext('2d'), W: w, H: h, dpr };
  }
  const SPAN = 9; // seconds of track across a zoomed waveform
  function drawZoom(x) {
    const d = DK[x], cv = box.querySelector(`.dj-zoom[data-z="${x}"] canvas`);
    const { ctx, W, H, dpr } = fit(cv);
    ctx.clearRect(0, 0, W, H);
    const w = d.hi?.bytes ? d.hi : d.wave;
    if (!d.track) { ctx.fillStyle = 'rgba(0,255,110,0.25)'; ctx.font = `${11 * dpr}px "Share Tech Mono", monospace`; ctx.textBaseline = 'middle'; ctx.fillText(`deck ${x} empty`, 22 * dpr, H / 2); return; }
    ctx.textBaseline = 'alphabetic';
    const dur = d.el.duration || d.track.len || 1, cps = w?.bytes ? w.cols / dur : 0, pps = W / SPAN, now = d.el.currentTime, t0 = now - SPAN / 2;
    const mid = H / 2;
    if (!w?.bytes) { ctx.fillStyle = 'rgba(0,255,110,0.35)'; ctx.font = `${10 * dpr}px "Share Tech Mono", monospace`; ctx.fillText('reading waveform…', 22 * dpr, mid + 4 * dpr); }
    if (w?.bytes) for (let px = 0; px < W; px += 2 * dpr) {
      const t = t0 + px / pps;
      if (t < 0 || t > dur) continue;
      const c = Math.floor(t * cps) * 4;
      const h = (w.bytes[c + 3] / 255) * mid * 0.92;
      ctx.fillStyle = `rgba(${w.bytes[c]},${w.bytes[c + 1]},${w.bytes[c + 2]},${t < now ? 0.55 : 1})`;
      ctx.fillRect(px, mid - h, 2 * dpr, h * 2);
    }
    // beat grid: a line on every beat, a stronger full-height line with the bar number on each bar (beat 1)
    const grid = E.gridOf(d) || [];
    let bar = 0;
    for (const [ms, beat] of grid) {
      if (beat === 1) bar++;
      const bx = Math.round((ms / 1000 - t0) * pps);
      if (bx < -2 || bx > W + 2) continue;
      const tk = Math.max(3 * dpr, H * 0.18); // rekordbox-style ticks top and bottom, so the grid reads even over loud parts
      if (beat === 1) {
        ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(bx - 2 * dpr, 0, 4 * dpr, H);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(bx - dpr, 0, 2 * dpr, H);
        ctx.fillStyle = '#ffc400'; ctx.fillRect(bx - 2 * dpr, 0, 4 * dpr, tk); ctx.fillRect(bx - 2 * dpr, H - tk, 4 * dpr, tk);
        if (H > 30 * dpr) { ctx.font = `bold ${8 * dpr}px "Share Tech Mono", monospace`; ctx.fillText(String(bar), bx + 4 * dpr, 9 * dpr); }
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(bx, 0, dpr, H);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(bx - dpr, 0, 2 * dpr, tk * 0.7); ctx.fillRect(bx - dpr, H - tk * 0.7, 2 * dpr, tk * 0.7);
      }
    }
    if (!grid.length) { ctx.fillStyle = d.gridState === 'none' ? '#ff8fa5' : 'rgba(255,196,0,.8)'; ctx.font = `bold ${9 * dpr}px "Share Tech Mono", monospace`; ctx.fillText(d.gridState === 'none' ? 'NO GRID: not analysed' : 'finding the beat…', W - 150 * dpr, 11 * dpr); }
    for (const [n, h] of Object.entries(hotMap(d.track))) {
      const cx = (h.ms / 1000 - t0) * pps;
      if (cx < 0 || cx > W) continue;
      ctx.fillStyle = CUE_COLORS[h.col % 8];
      ctx.fillRect(cx, 0, 2 * dpr, H); ctx.fillRect(cx, 0, 12 * dpr, 12 * dpr);
      ctx.fillStyle = '#001a08'; ctx.font = `bold ${9 * dpr}px "Share Tech Mono", monospace`; ctx.fillText(String.fromCharCode(64 + +n), cx + 3 * dpr, 9 * dpr);
    }
    // drop markers: gold = found by the finder, magenta ✓ = your mark
    const f = C.feats[d.track.id];
    [[f?.d1ms, f?.fx1, 1], [f?.d2ms, f?.fx2, 2]].forEach(([ms, mine, n]) => {
      if (!(ms > 0)) return;
      const dx = (ms / 1000 - t0) * pps;
      if (dx < 0 || dx > W) return;
      ctx.fillStyle = mine ? '#ff4fd8' : '#ffc400';
      ctx.fillRect(dx, 0, 3 * dpr, H);
      ctx.font = `bold ${10 * dpr}px "Share Tech Mono", monospace`;
      ctx.fillText(`DROP ${n}${mine ? ' ✓' : ''}`, dx + 5 * dpr, H - 5 * dpr);
    });
    const cueX = (d.cue - t0) * pps;
    if (cueX >= 0 && cueX <= W) { ctx.fillStyle = '#ff9a1f'; ctx.beginPath(); ctx.moveTo(cueX, H); ctx.lineTo(cueX - 5 * dpr, H - 8 * dpr); ctx.lineTo(cueX + 5 * dpr, H - 8 * dpr); ctx.fill(); }
    ctx.fillStyle = '#eafff0';
    ctx.fillRect(W / 2 - dpr, 0, 2 * dpr, H);
  }
  function drawOver(x) {
    const d = DK[x], cv = deckEl(x).querySelector('.dj-over canvas');
    const { ctx, W, H, dpr } = fit(cv);
    ctx.clearRect(0, 0, W, H);
    const w = d.wave;
    if (!d.track || !w?.bytes) return;
    const dur = d.el.duration || d.track.len || 1, pos = d.el.currentTime / dur;
    for (let px = 0; px < W; px += 2 * dpr) {
      const c = Math.floor((px / W) * w.cols) * 4, h = (w.bytes[c + 3] / 255) * H * 0.9;
      ctx.fillStyle = `rgba(${w.bytes[c]},${w.bytes[c + 1]},${w.bytes[c + 2]},${px / W < pos ? 0.4 : 0.9})`;
      ctx.fillRect(px, H - h, 1.5 * dpr, h);
    }
    const og = E.gridOf(d);
    if (og?.length) { // whole track: bars when there's room, else 4-bar phrases, else 16-bar sections
      const pxBar = (W / dur) * 240 / (og[0][2] || E.bpmNative(d) || 120), each = pxBar >= 4 * dpr ? 1 : pxBar * 4 >= 4 * dpr ? 4 : 16;
      let n = 0;
      ctx.fillStyle = 'rgba(255,255,255,.3)';
      for (const [ms, b] of og) { if (b !== 1) continue; if (n++ % each) continue; ctx.fillRect(Math.round((ms / 1000 / dur) * W), 0, dpr, H); }
    }
    const f = C.feats[d.track.id];
    [[f?.d1ms, f?.fx1], [f?.d2ms, f?.fx2]].forEach(([ms, mine]) => {
      if (!(ms > 0)) return;
      ctx.fillStyle = mine ? '#ff4fd8' : '#ffc400';
      const dx = (ms / 1000 / dur) * W;
      ctx.fillRect(dx - dpr, 0, 2 * dpr, H);
      ctx.beginPath(); ctx.moveTo(dx - 4 * dpr, 0); ctx.lineTo(dx + 4 * dpr, 0); ctx.lineTo(dx, 6 * dpr); ctx.fill();
    });
    ctx.fillStyle = '#eafff0';
    ctx.fillRect(pos * W - dpr, 0, 2 * dpr, H);
  }
  let framing = false;
  function frame() {
    if (HS.view !== 'crate') { framing = false; return; } // another tab: no frames (HS.onView restarts the loop)
    requestAnimationFrame(frame);
    if (C.mode !== 'dj') return;
    for (const x of ACTIVE()) {
      const d = DK[x], el = deckEl(x);
      drawZoom(x); drawOver(x);
      if (d.track) {
        const dur = d.el.duration || d.track.len || 0;
        el.querySelector('.dj-time').textContent = `${fmtLen(d.el.currentTime)} / −${fmtLen(dur - d.el.currentTime)}`;
        el.querySelector('.dj-bpm').textContent = E.bpmNow(d) ? E.bpmNow(d).toFixed(1) : '—';
      }
      el.querySelector('[data-a="play"]').textContent = d.el.paused ? '▶' : '❚❚';
      el.querySelector('[data-a="play"]').classList.toggle('on', !d.el.paused);
      el.classList.toggle('live', !d.el.paused);
      chEl(x).querySelector('.dj-vu i').style.height = `${Math.round(E.level(d) * 100)}%`;
    }
    // beat phase of both decks: when the two marks line up, the beats are together
    const pa = E.phase(E.A), pb = E.phase(E.B);
    box.querySelector('.dj-phase .pa').style.left = pa ? `${((pa.inBar - 1 + pa.frac) / 4) * 100}%` : '-10%';
    box.querySelector('.dj-phase .pb').style.left = pb ? `${((pb.inBar - 1 + pb.frac) / 4) * 100}%` : '-10%';
    box.querySelector('#dj-xf').value = E.xf;
    drawLock();
    if (++nsTick % 15 === 0) { nextStep(); ensureMaster(); E.follow(); markMaster(); } // a BPM found late, or a deck that started: keep SYNC locked
  }
  let nsTick = 0;
  const startFrames = () => { if (!framing && HS.view === 'crate') { framing = true; requestAnimationFrame(frame); } };
  HS.onView(startFrames);
  startFrames();

  // ---------------- KEYBOARD CONTROL: DJ MODE LOCK ----------------
  // Click the keyboard bar (or press ⌨ LOCK) to lock DJ mode. While locked, every key drives the decks and nothing
  // else in HYPERSPACE hears it. ONLY Esc unlocks: clicks, double-clicks, loading tracks, switching MUSIC sections or
  // tabs, dialogs and the window losing focus all leave the lock on. Typing in a text box (search) goes to the box while
  // it has the cursor; Esc there just leaves the box, a second Esc unlocks. Caps Lock is the SHIFT LAYER.
  const kb = box.querySelector('#dj-kb');
  const SKIPS = [1, 2, 4, 8, 16, 32, 'bar', '4bars'], BSTEPS = [0.01, 0.05, 0.1, 0.5, 1, 2], RANGES = [4, 8, 16, 50];
  let kbArmed = false, kbDeck = 'A', skipI = 2, bstepI = 2, caps = false;
  const rangeOf = { A: 8, B: 8, C: 8, D: 8 };
  const skipLabel = (i) => (typeof SKIPS[i] === 'number' ? `${SKIPS[i]} s` : SKIPS[i] === 'bar' ? '1 BAR' : '4 BARS');
  const isText = (el) => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(el.type)));
  // the app-wide badge: you always know the keyboard belongs to the decks
  const badge = document.createElement('div');
  badge.id = 'dj-lockbadge'; badge.className = 'dj-lockbadge hidden';
  badge.innerHTML = '<i></i><b>DJ MODE LOCKED</b><span>Esc to exit · ? for keys</span>';
  badge.title = 'Every key drives the decks. Press Esc to give the keyboard back.';
  document.body.appendChild(badge);
  function paintKb() {
    kb.classList.toggle('armed', kbArmed);
    kb.classList.toggle('shift', caps);
    box.querySelector('#kb-state').textContent = kbArmed ? 'DJ MODE LOCKED · ESC TO EXIT' : 'CLICK HERE TO LOCK DJ MODE';
    box.querySelector('#kb-caps').classList.toggle('on', caps);
    box.querySelector('#kb-deck').textContent = kbDeck;
    box.querySelector('#kb-skip').textContent = skipLabel(skipI);
    box.querySelector('#kb-bpm').textContent = BSTEPS[bstepI];
    box.querySelector('#kb-range').textContent = rangeOf[kbDeck];
    for (const x of ACTIVE()) { deckEl(x).classList.toggle('kbact', x === kbDeck); zoomEl(x).classList.toggle('kbact', x === kbDeck); }
    badge.classList.toggle('hidden', !kbArmed);
    document.body.classList.toggle('dj-locked', kbArmed);
    brHint(); nextStep(true);
  }
  function kbArm(on) { if (kbArmed === on) return; kbArmed = on; paintKb(); toast(on ? 'DJ MODE LOCKED · THE KEYBOARD DRIVES THE DECKS · ESC TO EXIT' : 'DJ MODE UNLOCKED · KEYBOARD IS BACK TO NORMAL'); }
  document.addEventListener('pointerdown', (e) => { // clicking the keyboard bar locks; no click anywhere ever unlocks
    if (!kb.contains(e.target) || C.mode !== 'dj' || e.target.closest('button')) return;
    kbArm(true);
    caps = !!e.getModifierState?.('CapsLock'); paintKb();
  }, true);
  // first-run helper: shown while the library has no playable tracks (until dismissed)
  const updateTip = () => { const none = !!C.lib && !(C.lib.tracks || []).some((t) => t.exists); document.getElementById('dj-tip').classList.toggle('hidden', !(none && tipOn())); };
  window.addEventListener('hs-crate-lib', updateTip); window.addEventListener('hs-crate-mode', updateTip);
  document.getElementById('dj-tip-x').addEventListener('click', () => { lsSet('hs-dj-tip-x', '1'); updateTip(); });
  updateTip();
  // ---------------- NEXT STEP: one plain line that always says what to do now ----------------
  let lastNext = '';
  function nextStep(force) {
    const el = box.querySelector('#kb-next');
    if (!el) return;
    const A = DK.A, B = DK.B, lock = kbArmed ? '' : ' · <em>click this bar to lock DJ mode so the keys drive the decks</em>';
    const t = (n, msg) => `<b>NEXT ${n}/5</b> ${msg}`;
    let h;
    if (C.lib && !(C.lib.tracks || []).some((x) => x.exists)) h = '<b>NEXT</b> press ⟳ SCAN MY MUSIC (＋ ADD MUSIC) or drag songs onto this page';
    else if (!A.track) h = t(1, 'load deck A: press a <kbd>yellow letter</kbd> in the list below, or double-click a song');
    else if (A.el.paused && !B.track) h = t(2, 'start deck A: <kbd>1</kbd> then <kbd>SPACE</kbd> (or ▶ on deck A)');
    else if (!B.track) h = t(3, 'load deck B: <kbd>SHIFT</kbd> + a yellow letter');
    else if (A.el.paused === B.el.paused && A.el.paused) h = t(4, 'press <kbd>SPACE</kbd> to start the active deck, or ⇆ AUTO DROP to start both on the beat');
    else {
      const out = !A.el.paused ? A : B, inn = out === A ? B : A;
      const synced = Math.abs(E.bpmNow(A) - E.bpmNow(B)) < 0.05;
      if (!synced) h = t(4, `match deck ${inn.name} to deck ${out.name}: <kbd>${inn.name === 'A' ? 1 : 2}</kbd> then CAPS + <kbd>*</kbd> (SYNC), or press ⇆ AUTO DROP on deck ${inn.name}`);
      else if (inn.el.paused) h = t(4, `start deck ${inn.name} on a bar line: <kbd>${inn.name === 'A' ? 1 : 2}</kbd> then <kbd>SPACE</kbd> when the big white bar line crosses the middle`);
      else h = t(5, `blend: slide the crossfader toward ${inn.name} and cut deck ${out.name}'s LOW (K) so the two basses don't fight. Watch the phase bars line up`);
    }
    h += lock;
    if (force || h !== lastNext) { lastNext = h; el.innerHTML = h; }
  }

  // ---------------- CHEAT SHEET (? key / button): every key, the layout, the grid, a first mix ----------------
  const help = document.createElement('div');
  help.id = 'dj-help'; help.className = 'dj-help hidden';
  help.innerHTML = `<div class="dh-card" role="dialog" aria-label="DJ cheat sheet">
    <div class="dh-top"><b>DJ PERFORMANCE · CHEAT SHEET</b><span class="dh-x">Esc or ? closes this sheet (DJ mode stays on)</span>
      <button class="chip mini" id="dh-print" title="Print it or pick 'Microsoft Print to PDF' to save it">⎙ PRINT CHEAT SHEET</button><button class="chip mini" id="dh-close">CLOSE</button></div>
    <div class="dh-grid">
      <section><h4>LOCK</h4><p>Click the <b>⌨ KEYBOARD CONTROL</b> bar to <b>lock DJ mode</b>. Locked, every key drives the decks, wherever you click. <b>Only Esc unlocks.</b> Typing in the search box goes to the box; Esc leaves the box, Esc again unlocks.</p>
        <h4>LOADING</h4><table>
        <tr><td><kbd>A</kbd>-<kbd>Z</kbd></td><td>load that lettered row on deck A</td></tr>
        <tr><td><kbd>SHIFT</kbd>+letter</td><td>load it on deck B</td></tr>
        <tr><td><kbd>▲</kbd><kbd>▼</kbd> <kbd>PG UP/DN</kbd></td><td>move the pick in the list</td></tr>
        <tr><td><kbd>ENTER</kbd></td><td>load the pick on the active deck (CAPS: the next deck)</td></tr>
        <tr><td colspan="2">Double-click a row, drag it onto a deck or press LOAD A / LOAD B: these load too, and the lock stays on.</td></tr></table></section>
      <section><h4>DECKS</h4><table>
        <tr><td><kbd>1</kbd>-<kbd>4</kbd></td><td>pick the active deck (yellow outline)</td></tr>
        <tr><td><kbd>SPACE</kbd></td><td>play / pause</td></tr>
        <tr><td><kbd>◀</kbd><kbd>▶</kbd></td><td>skip back / forward</td></tr>
        <tr><td><kbd>[</kbd><kbd>]</kbd></td><td>skip step smaller / bigger (1 s … 4 bars)</td></tr>
        <tr><td><kbd>+</kbd><kbd>−</kbd></td><td>tempo up / down by the BPM step</td></tr>
        <tr><td><kbd>/</kbd><kbd>*</kbd></td><td>BPM step smaller / bigger</td></tr>
        <tr><td><kbd>5</kbd>-<kbd>9</kbd></td><td>jump to hot cue 1-5</td></tr>
        <tr><td><kbd>?</kbd></td><td>this sheet</td></tr><tr><td><kbd>ESC</kbd></td><td>exit DJ mode</td></tr></table></section>
      <section><h4>CAPS LOCK = SHIFT LAYER</h4><table>
        <tr><td><kbd>SPACE</kbd></td><td>cue (jump back and wait)</td></tr>
        <tr><td><kbd>◀</kbd><kbd>▶</kbd></td><td>jump 8 bars</td></tr>
        <tr><td><kbd>▲</kbd><kbd>▼</kbd></td><td>channel fader up / down</td></tr>
        <tr><td><kbd>+</kbd><kbd>−</kbd></td><td>tempo range ±4 / 8 / 16 / 50%</td></tr>
        <tr><td><kbd>/</kbd></td><td>reset tempo</td></tr><tr><td><kbd>*</kbd></td><td>SYNC to the other deck</td></tr>
        <tr><td><kbd>5</kbd>-<kbd>9</kbd></td><td>set hot cue 1-5 here</td></tr></table></section>
      <section><h4>THE SCREEN</h4><div class="dh-map"><span class="w">WAVEFORMS A / B (zoomed, playhead in the middle)</span><span class="d">DECK A<br><small>title · BPM · key · CUE ▶ SYNC · tempo · hot cues</small></span><span class="m">MIXER<br><small>EQ HI MID LOW · K = kill · FILTER · faders · crossfader · AUTO DROP</small></span><span class="d">DECK B</span><span class="b">TRACK BROWSER · yellow letters load rows</span></div>
        <h4>GRID LINES</h4><p>Thin white lines = <b>every beat</b>. Thick white lines with a number = <b>a bar</b> (every 4 beats). Mix on the thick lines: start the new track when a bar line crosses the middle. The grid is rekordbox's when the track was analysed there, otherwise HYPERSPACE listens and finds it. <b>NO GRID: not analysed</b> = no steady beat was found. Gold / pink lines are drops.</p></section>
      <section class="dh-steps"><h4>YOUR FIRST MIX IN 5 STEPS</h4><ol>
        <li><b>Load deck A:</b> press a yellow letter.</li>
        <li><b>Play it:</b> <kbd>1</kbd> then <kbd>SPACE</kbd>. Crossfader all the way to A.</li>
        <li><b>Load deck B:</b> <kbd>SHIFT</kbd> + a letter. Pick one with a similar BPM and a key the same colour.</li>
        <li><b>Match it:</b> <kbd>2</kbd>, then CAPS + <kbd>*</kbd> to SYNC (or ⇆ AUTO DROP), and start B with <kbd>SPACE</kbd> as a thick bar line on A passes the middle.</li>
        <li><b>Blend:</b> slide the crossfader to B over 8-16 bars, cutting A's LOW (K) halfway so the basses never stack. Done: now load the next one on A.</li></ol></section>
    </div></div>`;
  document.body.appendChild(help);
  const helpOpen = () => !help.classList.contains('hidden');
  function helpShow(on) { help.classList.toggle('hidden', !on); }
  help.addEventListener('click', (e) => {
    if (e.target === help || e.target.id === 'dh-close') helpShow(false);
    else if (e.target.id === 'dh-print') { // prints just this sheet (pick "Microsoft Print to PDF" to save it)
      document.body.classList.add('dj-printing');
      setTimeout(() => { try { window.print(); } finally { document.body.classList.remove('dj-printing'); } }, 50);
    }
  });
  box.querySelector('#dj-help-btn').addEventListener('click', () => helpShow(true));

  const barSec = (d) => 240 / (E.bpmNative(d) || 120);
  const skipSec = (d, i) => (typeof SKIPS[i] === 'number' ? SKIPS[i] : barSec(d) * (SKIPS[i] === 'bar' ? 1 : 4));
  const eat = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  function kbKey(e) {
    const live = HS.view === 'crate' && C.mode === 'dj';
    if (e.getModifierState && caps !== e.getModifierState('CapsLock') && (live || kbArmed)) { caps = e.getModifierState('CapsLock'); paintKb(); }
    // the cheat sheet: ? opens / closes it, Esc closes only it
    if (helpOpen()) {
      if (e.type === 'keydown' && (e.key === 'Escape' || e.key === '?')) { eat(e); return helpShow(false); }
      if (kbArmed) eat(e);
      return;
    }
    const tg = e.target;
    if (isText(tg)) { // typing in a box: keys go to the box; Esc only leaves the box
      if (kbArmed && e.type === 'keydown' && e.key === 'Escape') { eat(e); tg.blur(); toast('LEFT THE TEXT BOX · ESC AGAIN EXITS DJ MODE'); }
      return;
    }
    if ((live || kbArmed) && e.type === 'keydown' && e.key === '?' && !e.ctrlKey && !e.altKey) { eat(e); return helpShow(true); }
    if (live && brKey(e)) return; // TRACK BROWSER: letters load rows (locked or not); arrows / Enter browse
    if (!kbArmed) return;
    eat(e);
    if (e.type !== 'keydown') return;
    const sh = caps;
    if (e.key === 'Escape') return kbArm(false);
    if (['CapsLock', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    if (e.key === '[' || e.key === ']') { if (!e.repeat) { skipI = Math.max(0, Math.min(SKIPS.length - 1, skipI + (e.key === ']' ? 1 : -1))); toast(`SKIP STEP ${skipLabel(skipI)}`); paintKb(); } return; }
    E.resume();
    const key = e.key, code = e.code, x = kbDeck, d = DK[x], rep = e.repeat;
    const dm = /^Digit([0-9])$/.exec(code) || (/^[0-9]$/.test(key) ? /^Numpad([0-9])$/.exec(code) : null);
    const n = dm ? +dm[1] : -1;
    const setBStep = (v) => { bstepI = Math.max(0, Math.min(BSTEPS.length - 1, v)); toast(`BPM STEP ${BSTEPS[bstepI]}`); };
    if (key === '*' || code === 'NumpadMultiply') {
      if (rep) return;
      if (!sh) setBStep(bstepI + 1);
      else doSync(x);
    } else if (key === '/' || code === 'NumpadDivide') {
      if (rep) return;
      if (sh) { unsyncByHand(x); E.setPitch(d, 0); syncPitch(x); toast(`DECK ${x} TEMPO RESET`); } else setBStep(bstepI - 1);
    } else if (key === '+' || key === '=' || code === 'NumpadAdd' || key === '-' || key === '_' || code === 'NumpadSubtract') {
      const dir = (key === '+' || key === '=' || code === 'NumpadAdd') ? 1 : -1;
      if (sh) {
        if (rep) return;
        const i = Math.max(0, Math.min(RANGES.length - 1, RANGES.indexOf(rangeOf[x]) + dir));
        rangeOf[x] = RANGES[i]; applyRange(x); toast(`DECK ${x} TEMPO RANGE ±${rangeOf[x]}%`);
      } else {
        unsyncByHand(x);
        const nat = E.bpmNative(d) || 120;
        E.setPitch(d, Math.max(-rangeOf[x], Math.min(rangeOf[x], d.pitch + dir * BSTEPS[bstepI] / nat * 100)));
        syncPitch(x);
      }
    } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      if (!d.track) return toast(`LOAD A TRACK ON DECK ${x} FIRST`, true);
      const dir = key === 'ArrowRight' ? 1 : -1, dist = sh ? barSec(d) * 8 : skipSec(d, skipI);
      d.el.currentTime = Math.max(0, Math.min((d.el.duration || 1e9) - 0.1, d.el.currentTime + dir * dist));
    } else if (key === 'ArrowUp' || key === 'ArrowDown') {
      const up = key === 'ArrowUp';
      if (sh) {
        const f = Math.max(0, Math.min(1, d.fader + (up ? 0.1 : -0.1)));
        E.setFader(d, f); chEl(x).querySelector('[data-fader]').value = f; toast(`DECK ${x} FADER ${Math.round(f * 100)}%`);
      } else if (HS.view === 'crate' && C.mode === 'dj') brPick(BR.sel + (up ? -1 : 1)); // move the pick in the TRACK BROWSER
    } else if (key === 'PageUp' || key === 'PageDown' || key === 'Home' || key === 'End') {
      if (HS.view === 'crate' && C.mode === 'dj') brPick(key === 'Home' ? 0 : key === 'End' ? BR.list.length - 1 : BR.sel + (key === 'PageDown' ? 1 : -1) * Math.max(1, Math.floor(brBody.clientHeight / BR_H) - 1));
    } else if (key === 'Enter') { // load the picked row on the active deck (Shift / Caps: the next deck)
      if (rep || !(HS.view === 'crate' && C.mode === 'dj')) return;
      const tx = (sh || e.shiftKey) ? ACTIVE()[(ACTIVE().indexOf(x) + 1) % nDecks] : x;
      brLoad(tx, BR.sel);
    } else if (key === ' ') {
      if (rep) return;
      deckEl(x).querySelector(`[data-a="${sh ? 'cue' : 'play'}"]`).click();
    } else if (n >= 1 && n <= 4) {
      if (rep) return;
      if (n > nDecks) return toast(`NO DECK ${n} YET · PRESS ＋ ADD DECK`, true);
      kbDeck = 'ABCD'[n - 1]; toast(`ACTIVE DECK ${kbDeck}`);
    } else if (n >= 5 && n <= 9) {
      if (rep) return;
      const h = n - 4;
      if (sh) setHot(x, h);
      else {
        const c = d.track && hotMap(d.track)[h];
        if (!c) return toast(d.track ? `NO HOT CUE ${h} · CAPS LOCK + ${n} SETS ONE HERE` : `LOAD A TRACK ON DECK ${x} FIRST`, true);
        d.el.currentTime = c.ms / 1000; if (d.el.paused) d.el.play();
      }
    }
    paintKb();
  }
  function applyRange(x) {
    const r = rangeOf[x], sl = deckEl(x).querySelector('[data-a="pitch"]'), d = DK[x];
    sl.min = -r; sl.max = r;
    if (Math.abs(d.pitch) > r) E.setPitch(d, Math.max(-r, Math.min(r, d.pitch)));
    syncPitch(x);
  }
  window.addEventListener('keydown', kbKey, true);
  window.addEventListener('keyup', kbKey, true);
  window.addEventListener('keypress', (e) => { if (kbArmed && !isText(e.target)) eat(e); }, true);
  // ---------------- TRACK BROWSER: rekordbox colour + rating, mini overview waveforms ----------------
  // Colours and ratings come from the rekordbox library HYPERSPACE already reads (never written back).
  // Waveforms: rekordbox's own colour waveform when it analysed the track (read-only), otherwise the file is decoded
  // once at low quality in the background, two at a time, only for rows on screen. Decoded ones are kept in
  // IndexedDB (inside HYPERSPACE's own data folder), so each file is decoded once.
  const RB_COL = { 1: ['#ff4fa3', 'pink'], 2: ['#ff3b3b', 'red'], 3: ['#ff9a1f', 'orange'], 4: ['#ffe11f', 'yellow'], 5: ['#2ef06a', 'green'], 6: ['#22e4e4', 'aqua'], 7: ['#3c7dff', 'blue'], 8: ['#a64dff', 'purple'] };
  const stars = (r) => { r = Math.max(0, Math.min(5, r || 0)); return r ? `<b>${'★'.repeat(r)}</b>${'☆'.repeat(5 - r)}` : ''; };
  const MW_COLS = 120;
  const MW = new Map(); // key -> { cols, bytes } or null (could not be read)
  const mwKey = (t) => `v2|${t.id}|${t.size || 0}`; // v2: entries carry a beat grid
  // a steady grid (HYPERSPACE's own analysis) as rekordbox-style beats: [ms, beat in bar 1-4, bpm]
  function gridBeats(g, dur) {
    if (!g?.bpm) return null;
    const step = 60000 / g.bpm, out = [];
    const k0 = -Math.floor(g.first / step);
    for (let k = k0, ms = g.first + k0 * step; ms <= dur * 1000; k++, ms += step) out.push([Math.round(ms), ((((g.firstBeat || 1) - 1 + k) % 4) + 4) % 4 + 1, g.bpm]);
    return out;
  }
  let mwDb = null;
  const mwOpen = () => mwDb || (mwDb = new Promise((res) => {
    try {
      const r = indexedDB.open('hs-dj-waves', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('w');
      r.onsuccess = () => res(r.result); r.onerror = () => res(null);
    } catch { res(null); }
  }));
  const mwGet = async (k) => { const db = await mwOpen(); if (!db) return undefined; return new Promise((res) => { try { const q = db.transaction('w').objectStore('w').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); } catch { res(undefined); } }); };
  const mwPut = async (k, v) => { const db = await mwOpen(); if (!db) return; try { db.transaction('w', 'readwrite').objectStore('w').put(v, k); } catch {} };
  let mwQueue = [], mwBusy = 0;
  async function mwFetch(t) {
    const k = mwKey(t);
    const hit = await mwGet(k);
    if (hit !== undefined) return hit;
    let w = null;
    if (t.wave) { // rekordbox already drew it: ask for a tiny copy (its beat grid comes with it)
      try {
        const r = await hs.call('libWave', t.id, MW_COLS);
        if (r?.ok) { const raw = atob(r.data), b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i); w = { cols: r.cols || Math.floor(b.length / 4), bytes: b, rb: true, beats: r.beats?.length ? r.beats : null }; }
      } catch {}
      if (w?.beats) return w; // not stored: rekordbox may re-analyse it
    }
    if (!t.exists || t.size > 30e6) return w ? { ...w, nogrid: true } : null; // big files: no whole-file decode just for a preview (placeholder stays)
    let o = null;
    try { o = await E.overview(trackUrl(t), MW_COLS, t.bpm || 0); } catch { o = null; }
    // rekordbox's picture when there is one, HYPERSPACE's grid when rekordbox has none
    const out = o ? { cols: w ? w.cols : o.cols, bytes: w ? w.bytes : o.bytes, grid: o.grid, len: o.len, nogrid: !o.grid } : w ? { ...w, nogrid: true } : null;
    mwPut(k, out); // null too: an unreadable file isn't tried again
    return out;
  }
  // the preview decodes are heavy: hold them while any deck plays or a mix runs, pick up again a moment after it stops
  let mwWait = 0;
  const mwHold = () => !!C.mix || E.decks.some((x) => x.track && !x.el.paused);
  function mwPump() {
    if (mwQueue.length && mwHold()) { if (!mwWait) mwWait = setTimeout(() => { mwWait = 0; mwPump(); }, 1500); return; }
    while (mwBusy < 2 && mwQueue.length) {
      const t = mwQueue.shift(), k = mwKey(t);
      if (MW.has(k)) continue;
      mwBusy++;
      mwFetch(t).then((w) => { MW.set(k, w); mwPaintTrack(t); }, () => MW.set(k, null))
        .finally(() => { mwBusy--; setTimeout(mwPump, 30); });
    }
  }
  // called after each list render: queue only the rows you can see (scrolling away drops the rest)
  function mwVisible(first, last) {
    const top = Math.floor(brBody.scrollTop / BR_H), bot = Math.ceil((brBody.scrollTop + brBody.clientHeight) / BR_H);
    const want = [];
    for (let i = Math.max(first, top); i < Math.min(last, bot + 1); i++) { const t = BR.list[i]; if (t && !MW.has(mwKey(t))) want.push(t); }
    mwQueue = want;
    brRows.querySelectorAll('.djb-tr').forEach((r) => mwPaint(r, BR.list[+r.dataset.i]));
    mwPump();
  }
  function mwPaintTrack(t) { brRows.querySelectorAll('.djb-tr').forEach((r) => { if (BR.list[+r.dataset.i] === t) mwPaint(r, t); }); }
  function mwPaint(row, t) {
    const cv = row.querySelector('.djb-wv canvas');
    if (!cv || !t) return;
    const w = MW.get(mwKey(t)), wv = row.querySelector('.djb-wv');
    if (!w?.bytes) { wv.classList.toggle('none', MW.has(mwKey(t))); return; }
    wv.classList.toggle('nogrid', !!w.nogrid);
    wv.title = w.nogrid ? 'NO GRID: not analysed (no steady beat found)' : `beat grid: ${w.beats ? 'rekordbox' : 'HYPERSPACE analysis'} · thin line = every 4 bars here, the deck shows every beat`;
    const dpr = Math.min(window.devicePixelRatio || 1, 2), W = Math.max(2, Math.round(cv.clientWidth * dpr)), H = Math.max(2, Math.round(cv.clientHeight * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const ctx = cv.getContext('2d'), mid = H / 2;
    ctx.clearRect(0, 0, W, H);
    const bars = Math.max(1, Math.floor(W / dpr / 1.5));
    for (let i = 0; i < bars; i++) {
      const c = Math.floor((i / bars) * w.cols) * 4, h = Math.max(dpr * 0.5, (w.bytes[c + 3] / 255) * mid * 0.95);
      ctx.fillStyle = `rgb(${w.bytes[c]},${w.bytes[c + 1]},${w.bytes[c + 2]})`;
      ctx.fillRect((i * W) / bars, mid - h, Math.max(1, W / bars - 0.4 * dpr), h * 2);
    }
    // grid: as fine as the space allows (beats, else bars, else 4-bar phrases), drawn where the beats fall
    const dur = t.len || w.len || 0, beats = w.beats || (w.grid && dur ? (w.gb || (w.gb = gridBeats(w.grid, dur))) : null);
    if (beats?.length && dur) {
      const pxBeat = (W / dur) * (60 / (beats[0][2] || 120));
      const every = pxBeat >= 4 * dpr ? 1 : pxBeat * 4 >= 4 * dpr ? 4 : 16;
      let n = 0;
      for (const [ms, b] of beats) {
        if (b === 1) n++;
        if (every > 1 && (b !== 1 || (every === 16 && (n - 1) % 4))) continue;
        const bx = Math.round((ms / 1000 / dur) * W);
        ctx.fillStyle = b === 1 ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.22)';
        ctx.fillRect(bx, 0, Math.max(1, dpr * (b === 1 ? 1 : 0.6)), H);
      }
    }
    wv.classList.add('ok');
    if (!t.bpm && w.grid?.bpm) { const b = row.querySelector('.djb-bpm'); if (b) { b.textContent = w.grid.bpm.toFixed(1); b.title = 'BPM found by HYPERSPACE (not in the file or rekordbox)'; b.classList.add('est'); } }
  }

  // ---------------- TRACK BROWSER (XDJ style) ----------------
  // Left: where the music comes from (library lists, DOUBLES, smart lists, rekordbox playlists + history, folders).
  // Right: a dense track list. Every row you can fully see wears a yellow letter A-Z, top to bottom; press it to load
  // that track on deck A, Shift + letter on deck B. The letters move with the list as you scroll or change source.
  // Letters work whether KEYBOARD CONTROL is armed or not (it never uses letters). Not armed: ▲▼ move the pick,
  // ◀ ▶ load it on deck A / B, Enter loads it on a free deck. Click picks a row, double-click loads, drag onto a deck.
  let BR_H = 30; // row height comes from the CSS (--rh): rows get shorter on small laptop screens
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const BR = { src: { kind: 'all' }, list: [], sel: 0, q: '', sort: null, letters: new Map(), open: new Set(), empty: '' };
  try { BR.open = new Set(JSON.parse(lsGet('dj-br-open') || '[]')); } catch {}
  try { const s = JSON.parse(lsGet('dj-br-src') || 'null'); if (s && s.kind) BR.src = s; } catch {}
  const brBody = box.querySelector('#djb-body'), brRows = box.querySelector('#djb-rows'), brSrcEl = box.querySelector('#djb-src');
  const sameSrc = (a, b) => a.kind === b.kind && (a.id || null) === (b.id || null);
  const deckTrack = () => { const ds = ACTIVE().map((x) => DK[x]); return (DK[master]?.track ? DK[master] : ds.find((d) => d.track && !d.el.paused) || ds.find((d) => d.track))?.track || null; };
  function brSources() {
    const L = C.lib;
    if (!L) { brSrcEl.innerHTML = '<div class="djb-sec">LOADING…</div>'; return; }
    const it = (v, label, n, depth = 0) => `<button class="djb-s${sameSrc(v, BR.src) ? ' on' : ''}" data-src="${esc(JSON.stringify(v))}" style="--d:${depth}"><span>${label}</span>${n != null ? `<em>${n}</em>` : ''}</button>`;
    const S = window.CRATE;
    let h = '<div class="djb-sec">LIBRARY</div>' + it({ kind: 'all' }, '◎ ALL TRACKS', L.tracks.length) + it({ kind: 'new' }, '★ NEW MUSIC') +
      it({ kind: 'added' }, '✦ RECENTLY ADDED') + it({ kind: 'recent' }, '◷ PLAYED IN HYPERSPACE', (C.state.recent || []).length) +
      it({ kind: 'liked' }, '♥ LIKED', (C.state.loved || []).length) + it({ kind: 'doubles' }, '⇉ DOUBLES FOR THE DECK');
    const sm = S.smartList ? S.smartList() : [];
    if (sm.length) h += '<div class="djb-sec">SMART LISTS</div>' + sm.map((s) => it({ kind: 'smart', id: s.id }, `⚡ ${esc(s.name)}`)).join('');
    const kids = new Map();
    for (const p of L.playlists || []) { const k = p.parent || 'root'; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(p); }
    const tree = (parent, depth) => (kids.get(parent) || []).map((p) => {
      if (p.kind !== 1) return it({ kind: 'pl', id: p.id }, `${p.kind === 4 ? '⚙' : '≡'} ${esc(p.name)}`, p.tracks.length, depth);
      const open = BR.open.has(p.id);
      return `<button class="djb-s fold" data-fold="${esc(p.id)}" style="--d:${depth}"><span>${open ? '▾' : '▸'} ${esc(p.name)}</span><em>${(kids.get(p.id) || []).length}</em></button>${open ? tree(p.id, depth + 1) : ''}`;
    }).join('');
    if (L.playlists?.length) h += '<div class="djb-sec">REKORDBOX PLAYLISTS</div>' + tree('root', 0);
    if (L.history?.length) h += '<div class="djb-sec">REKORDBOX HISTORY</div>' + L.history.slice(0, 12).map((x) => it({ kind: 'hist', id: x.id }, `◴ ${esc(x.name || x.date)}`, x.tracks.length)).join('');
    if ((L.folders || []).length) h += '<div class="djb-sec">FOLDERS</div>' + L.folders.map((f) => it({ kind: 'folder', id: f }, `▸ ${esc(f.split(/[\\/]/).pop())}`)).join('');
    const sc = brSrcEl.scrollTop;
    brSrcEl.innerHTML = h;
    brSrcEl.scrollTop = sc;
  }
  function brCompute() {
    if (!C.lib) { BR.list = []; return 'LOADING…'; }
    const S = window.CRATE;
    let b;
    if (BR.src.kind === 'doubles') {
      const t = deckTrack();
      b = { title: t ? `DOUBLES FOR ${names(t).title}` : 'DOUBLES', list: t ? S.doubles(t).map((x) => x.o || x) : [] };
      BR.empty = t ? 'no doubles found for that track' : 'load a track on a deck first: this list shows what layers well on top of it';
    } else {
      try { b = S.baseList(BR.src); } catch { BR.src = { kind: 'all' }; b = S.baseList(BR.src); }
      BR.empty = 'nothing in this list yet: pick ◎ ALL TRACKS on the left';
    }
    let list = (b.list || []).filter(Boolean);
    const q = BR.q.toLowerCase().split(/\s+/).filter(Boolean);
    if (q.length) list = list.filter((t) => S.matches(t, q));
    if (BR.sort) {
      const { k, dir } = BR.sort;
      const val = (t) => (k === 'title' ? names(t).title.toLowerCase() : k === 'artist' ? (names(t).artist || '').toLowerCase() : k === 'key' ? (camelot(t.key) || 'zz').padStart(3, '0') : t[k] || 0);
      list = [...list].sort((x, y) => { const a = val(x), c = val(y); return (a < c ? -1 : a > c ? 1 : 0) * dir; });
    }
    BR.list = list;
    return b.title || 'TRACKS';
  }
  function brRefresh(keepScroll = false) {
    const title = brCompute();
    box.querySelector('#djb-title').textContent = String(title).toUpperCase();
    box.querySelector('#djb-count').textContent = C.lib ? `${BR.list.length} track${BR.list.length === 1 ? '' : 's'}${BR.q ? ' · filtered' : ''}` : '';
    box.querySelectorAll('#djb-head [data-bs]').forEach((h) => { h.classList.toggle('asc', BR.sort?.k === h.dataset.bs && BR.sort.dir > 0); h.classList.toggle('desc', BR.sort?.k === h.dataset.bs && BR.sort.dir < 0); });
    if (!keepScroll) { brBody.scrollTop = 0; BR.sel = 0; }
    BR.sel = Math.max(0, Math.min(BR.list.length - 1, BR.sel));
    brRender(true);
  }
  function brSetSource(v) {
    BR.src = v; lsSet('dj-br-src', JSON.stringify(v));
    brSources(); brRefresh();
  }
  let brLast = '';
  function brRender(force = false) {
    const top = brBody.scrollTop, hgt = brBody.clientHeight;
    const first = Math.max(0, Math.floor(top / BR_H) - 4), last = Math.min(BR.list.length, Math.ceil((top + hgt) / BR_H) + 4);
    const on = ACTIVE().map((x) => `${x}${DK[x].track?.id || ''}`).join(',');
    const key = `${first}:${last}:${BR.list.length}:${BR.sel}:${C.keyFmt}:${C.clean}:${on}`;
    if (force || key !== brLast) {
      brLast = key;
      brRows.style.height = `${BR.list.length * BR_H}px`;
      const ld = ACTIVE().map((x) => `<button data-bl="${x}" title="Load on deck ${x}">${x}</button>`).join('');
      let h = '';
      for (let i = first; i < last; i++) {
        const t = BR.list[i], n = names(t), cam = camelot(t.key);
        const decks = ACTIVE().filter((x) => DK[x].track === t);
        h += `<div class="djb-tr${i === BR.sel ? ' sel' : ''}${t.exists ? '' : ' gone'}${decks.length ? ' loaded' : ''}" data-i="${i}" draggable="true" style="top:${i * BR_H}px">
          <span class="djb-let"></span>${art(t, 'cr-art djb-art')}<span class="djb-col"${RB_COL[t.color] ? ` style="--tc:${RB_COL[t.color][0]}" title="rekordbox colour: ${RB_COL[t.color][1]}"` : ''}></span><b class="djb-ti">${esc(n.title)}</b><span class="djb-ar">${esc(n.artist || t.album || '')}</span>
          <span class="djb-wv"><canvas></canvas></span>
          <span class="djb-bpm">${t.bpm ? t.bpm.toFixed(t.bpm % 1 ? 1 : 0) : '—'}</span>
          <span class="djb-key">${t.key || cam ? `<i class="kb" style="--kh:${keyHue(cam)}">${esc(keyLabel(t))}</i>` : '—'}</span>
          <span class="djb-len">${t.len ? fmtLen(t.len) : '—'}</span>
          <span class="djb-rt"${t.rating ? ` title="rated ${Math.min(5, t.rating)} of 5 in rekordbox"` : ''}>${stars(t.rating)}</span>
          <span class="djb-on">${decks.map((x) => `<i>${x}</i>`).join('')}</span><span class="djb-ld">${ld}</span></div>`;
      }
      brRows.innerHTML = h || `<div class="djb-empty">${!C.lib ? 'loading your library…'
        : !C.lib.tracks.length ? 'NO MUSIC YET · <button class="act" data-em="scan">⟳ SCAN MY MUSIC</button> or drag song files and folders onto this page'
        : BR.q ? 'nothing matches that search' : esc(BR.empty)}</div>`;
      mwVisible(first, last);
    }
    brLetters();
  }
  // letters go to the rows you can fully see, top to bottom
  function brLetters() {
    const top = brBody.scrollTop, bottom = top + brBody.clientHeight;
    BR.letters = new Map();
    const byI = new Map();
    for (let i = Math.max(0, Math.ceil(top / BR_H - 0.05)), k = 0; i < BR.list.length && k < LETTERS.length && (i + 1) * BR_H <= bottom + 1; i++, k++) { BR.letters.set(LETTERS[k], i); byI.set(i, LETTERS[k]); }
    brRows.querySelectorAll('.djb-tr').forEach((r) => {
      const l = byI.get(+r.dataset.i) || '', s = r.firstElementChild;
      if (s.textContent !== l) s.textContent = l;
      r.classList.toggle('lt', !!l);
    });
  }
  function brPick(i) {
    if (!BR.list.length) return;
    BR.sel = Math.max(0, Math.min(BR.list.length - 1, i));
    const y = BR.sel * BR_H;
    if (y < brBody.scrollTop) brBody.scrollTop = y;
    else if (y + BR_H > brBody.scrollTop + brBody.clientHeight) brBody.scrollTop = y + BR_H - brBody.clientHeight;
    brRender(true);
  }
  function brLoad(x, i) {
    const t = BR.list[i];
    if (!t) return toast('NO TRACK PICKED', true);
    BR.sel = i; brRender(true);
    if (!x) return loadFree(t);
    if (!ACTIVE().includes(x)) return toast(`NO DECK ${x} YET · PRESS ＋ ADD DECK`, true);
    return load(x, t);
  }
  function brHint() {
    const el = box.querySelector('#djb-hint');
    if (!el) return;
    el.innerHTML = kbArmed
      ? `<b>DJ MODE LOCKED</b> · <b>LETTER</b> loads that row on deck A · <b>SHIFT + LETTER</b> deck B · <b>▲▼</b> pick · <b>ENTER</b> load on deck ${kbDeck} · <b>◀ ▶</b> skip · <b>?</b> all keys · <b>ESC</b> exit`
      : '<b>LETTER</b> loads that row on deck A · <b>SHIFT + LETTER</b> deck B · <b>▲▼</b> move · <b>◀ ▶</b> load on A / B · <b>ENTER</b> free deck · double-click / drag a row · click the keyboard bar to lock DJ mode · <b>?</b> all keys';
    box.querySelector('#djb-btns').innerHTML = ACTIVE().map((x) => `<button class="djb-btn" data-bl="${x}" title="Load the picked track on deck ${x}">LOAD ${x}</button>`).join('');
  }
  // the keyboard: called from kbKey (window, capture phase) before KEYBOARD CONTROL sees the key
  function brKey(e) {
    if (e.type !== 'keydown' || e.ctrlKey || e.altKey || e.metaKey) return false;
    if (HS.view !== 'crate' || C.mode !== 'dj' || HS.crateSection !== 'lib') return false;
    const tg = e.target;
    if (tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName))) return false;
    if (document.querySelector('.modal:not(.hidden), .cr-addmenu:not(.hidden), #hk-root.on')) return false;
    const ch = /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : (/^Key([A-Z])$/.exec(e.code || '') || [])[1];
    const k = e.key;
    if (ch) {
      const i = BR.letters.get(ch);
      if (i == null) return false;
      if (!e.repeat) { brLoad(e.shiftKey ? 'B' : 'A', i); try { document.dispatchEvent(new CustomEvent('hs-dj-letter', { detail: { key: ch } })); } catch {} } // eggs.js
    } else if (kbArmed) return false;
    else if (k === 'ArrowDown' || k === 'ArrowUp') brPick(BR.sel + (k === 'ArrowDown' ? 1 : -1));
    else if (k === 'PageDown' || k === 'PageUp') brPick(BR.sel + (k === 'PageDown' ? 1 : -1) * Math.max(1, Math.floor(brBody.clientHeight / BR_H) - 1));
    else if (k === 'Home' || k === 'End') brPick(k === 'Home' ? 0 : BR.list.length - 1);
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { if (!e.repeat) brLoad(k === 'ArrowLeft' ? 'A' : 'B', BR.sel); }
    else if (k === 'Enter' && !(tg && tg.tagName === 'BUTTON')) { if (!e.repeat) brLoad(null, BR.sel); }
    else return false;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    return true;
  }
  brSrcEl.addEventListener('click', (e) => {
    const f = e.target.closest('[data-fold]');
    if (f) { const id = f.dataset.fold; if (BR.open.has(id)) BR.open.delete(id); else BR.open.add(id); lsSet('dj-br-open', JSON.stringify([...BR.open])); return brSources(); }
    const s = e.target.closest('[data-src]');
    if (s) { try { brSetSource(JSON.parse(s.dataset.src)); } catch {} }
  });
  brRows.addEventListener('click', (e) => {
    const r = e.target.closest('.djb-tr');
    if (!r) return;
    const i = +r.dataset.i, b = e.target.closest('[data-bl]');
    if (b) return brLoad(b.dataset.bl, i);
    BR.sel = i;
    brRows.querySelectorAll('.djb-tr.sel').forEach((x) => x.classList.remove('sel')); // in place, so a double-click keeps its element
    r.classList.add('sel');
  });
  brRows.addEventListener('dblclick', (e) => { const r = e.target.closest('.djb-tr'); if (r && !e.target.closest('[data-bl]')) brLoad(null, +r.dataset.i); });
  brRows.addEventListener('dragstart', (e) => { const r = e.target.closest('.djb-tr'); if (r && BR.list[+r.dataset.i]) e.dataTransfer.setData('text/hs-track', BR.list[+r.dataset.i].id); });
  box.querySelector('#djb-btns').addEventListener('click', (e) => { const b = e.target.closest('[data-bl]'); if (b) brLoad(b.dataset.bl, BR.sel); });
  box.querySelector('#djb-head').addEventListener('click', (e) => {
    const h = e.target.closest('[data-bs]');
    if (!h) return;
    const k = h.dataset.bs;
    BR.sort = BR.sort?.k === k ? (BR.sort.dir > 0 ? { k, dir: -1 } : null) : { k, dir: ['bpm', 'len', 'rating', 'color'].includes(k) ? -1 : 1 };
    brRefresh();
  });
  let brQT;
  const brQ = box.querySelector('#djb-q');
  brQ.addEventListener('input', () => { clearTimeout(brQT); brQT = setTimeout(() => { BR.q = brQ.value.trim(); brRefresh(); }, 120); });
  brQ.addEventListener('keydown', (e) => { // Enter / Esc / ▼ hand the keys back to the list, so the letters work again
    if (e.key === 'Escape' && brQ.value) { brQ.value = ''; BR.q = ''; brRefresh(); }
    if (['Enter', 'Escape', 'ArrowDown'].includes(e.key)) { e.preventDefault(); brQ.blur(); }
  });
  brBody.addEventListener('scroll', () => brRender());
  new ResizeObserver(() => {
    const rh = parseFloat(getComputedStyle(brBody).getPropertyValue('--rh')) || 30;
    if (rh !== BR_H) { const keep = brBody.scrollTop / BR_H; BR_H = rh; brBody.scrollTop = keep * BR_H; }
    brRender(true);
  }).observe(brBody);
  window.addEventListener('hs-crate-lib', () => { brSources(); brRefresh(true); });
  window.addEventListener('hs-crate-mode', () => { if (C.mode === 'dj') { brSources(); brRefresh(true); } });
  brSources(); brRefresh(true);

  box.querySelector('#dj-adddeck').addEventListener('click', addDeck);
  nDecks = Math.max(2, Math.min(4, +lsGet('dj-ndecks') || 2));
  applyDecks();

  return {
    load, loadFree, addDeck,
    show() { lsSet('hs-dj-seen', '1'); brSources(); brRefresh(true); document.getElementById('cr-djtile')?.classList.add('seen'); for (const x of ACTIVE()) { renderDeck(x); syncPitch(x); } markMaster(); box.querySelector('#dj-xf').value = E.xf; },
  };
})();
