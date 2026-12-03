// MUSIC LIBRARY settings (music-lib module): its card on Settings > CRATE. The library owns how keys and titles are
// shown (MusicLib.S.keyFmt / clean), so the DISPLAY card lives here; the player's cards (SoundCloud, covers,
// bootlegs, transitions) are drawn by modules/player/player.js on the same page. Changes go through MusicLib.setPrefs,
// which saves them and fires 'prefs' so every screen (player, DJ, this card) redraws.
(() => {
  const ML = window.MusicLib;
  if (!ML || !window.hsModules) return;
  let body = null;
  function sync() {
    if (!body) return;
    body.querySelectorAll('[data-kf]').forEach((b) => b.classList.toggle('on', b.dataset.kf === ML.S.keyFmt));
    const c = body.querySelector('.ml-clean'); if (c) c.checked = !!ML.S.clean;
  }
  hsModules.settingsCard({
    id: 'music-lib-display', page: 'crate', glyph: '◎', title: 'DISPLAY', hint: 'how keys and titles show in MUSIC and DJ',
    render(b) {
      body = b;
      b.innerHTML = `<label class="set-l">KEYS</label><div class="seg small"><button data-kf="camelot">CAMELOT</button><button data-kf="musical">MUSICAL</button></div>
        <label class="check"><input type="checkbox" class="ml-clean" /> clean up titles (display only)</label>`;
      b.addEventListener('click', (e) => { const k = e.target.closest('[data-kf]'); if (k) ML.setPrefs({ keyFmt: k.dataset.kf }); });
      b.querySelector('.ml-clean').addEventListener('change', (e) => ML.setPrefs({ clean: e.target.checked }));
      sync();
    },
  });
  ML.on('prefs', sync);
})();
