// WATCH module: side-dock card (runs in the dock window, renderer/sidedock.html). The watch's battery and a dot that
// is green while the watch is found and linked. Asks the background side at most every 5 s. Switch it on in
// Settings > SIDE DOCK.
(() => {
  if (typeof window.hsDockAdd !== 'function' || typeof hs === 'undefined' || typeof hs.call !== 'function') return;
  let at = 0, st = null;
  window.hsDockAdd('watch', {
    title: 'WATCH',
    mount(el) {
      el.innerHTML = '<div class="m-h">&#9684; WATCH <em></em></div><div class="m-big" style="display:flex;align-items:center;gap:8px"><i style="width:9px;height:9px;border-radius:50%;flex:none"></i><span></span></div><div class="m-sub"></div>';
    },
    update(el) {
      const draw = () => {
        const w = st && st.watches && st.watches[0];
        const live = !!(w && w.found && w.linked);
        const dot = el.querySelector('.m-big i');
        dot.style.background = live ? 'var(--g)' : 'var(--g-dim)';
        dot.style.boxShadow = live ? '0 0 8px var(--g)' : 'none';
        el.querySelector('.m-big span').textContent = !w || typeof w.battery !== 'number' ? '--' : w.battery < 0 ? 'USB' : w.battery + '%';
        el.querySelector('.m-h em').textContent = w && w.charging && w.battery >= 0 ? 'charging' : '';
        el.querySelector('.m-sub').textContent = !w ? 'no watch yet' : live ? 'linked' : w.found ? 'found, not linked' : 'not found';
      };
      if (Date.now() - at > 5000) { at = Date.now(); hs.call('watchState').then((s) => { st = s; draw(); }).catch(() => {}); }
      if (el.querySelector('.m-big')) draw();
    },
  });
})();
