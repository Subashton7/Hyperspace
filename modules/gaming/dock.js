// GAMING module: side-dock card (runs in the dock window, renderer/sidedock.html). Shows the game being played and
// for how long, from the cheap gmNow call (asked at most every 5 s). Switch it on in Settings > SIDE DOCK.
(() => {
  if (typeof window.hsDockAdd !== 'function') return;
  let at = 0, now = null;
  const len = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  window.hsDockAdd('gaming', {
    title: 'GAMING',
    mount(el) { el.innerHTML = '<div class="m-h">\u{1F3AE} GAMING</div><div class="m-big"></div><div class="m-sub"></div>'; },
    update(el) {
      const draw = () => {
        const a = now && now.active;
        el.querySelector('.m-big').textContent = a ? a.name : 'NO GAME';
        el.querySelector('.m-sub').textContent = a ? `playing for ${len(Date.now() - a.start)}` : now && !now.tracking ? 'tracking is off (GAMING > PLAYTIME)' : 'nothing running';
      };
      if (Date.now() - at > 5000) { at = Date.now(); hs.call('gmNow').then((r) => { now = r; draw(); }).catch(() => {}); }
      draw();
    },
  });
})();
