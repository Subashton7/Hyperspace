// WATCH module: TEST MODE in SETTINGS > GENERAL as well, the same switch as on the WATCH page (main.js keeps it).
(() => {
  if (!window.hsModules || !window.hs || hs.remote) return;
  hsModules.settingsCard({
    id: 'watch-test', page: 'general', glyph: '◔', title: 'WATCH TEST MODE', hint: 'the watch on this laptop\'s USB cable',
    render(body) {
      body.innerHTML = '<label class="tiny" style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" class="wt-set-test" disabled> <span>TEST MODE</span></label>'
        + '<p class="dim tiny">On: while your watch is plugged into this laptop it talks over the cable instead of Wi-Fi, and may show your pages, change the fans and move the mouse. Off: the cable only charges it.</p><p class="tiny wt-set-msg"></p>';
      const b = body.querySelector('.wt-set-test'), msg = body.querySelector('.wt-set-msg');
      const show = (s) => { if (s && s.switches) { b.checked = s.switches.test !== false; b.disabled = false; } };
      hs.call('watchState').then(show).catch(() => {});
      hs.on('watch', show);
      b.addEventListener('change', async () => { const r = await hs.call('watchSwitch', 'test', b.checked).catch(() => ({ ok: false, error: 'That didn\'t work.' })); msg.textContent = r.ok ? '' : r.error; hs.call('watchState').then(show).catch(() => {}); });
    },
  });
})();
