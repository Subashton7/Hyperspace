// On the laptop: PHONE SCREEN in the PHONE LINK modal (src/phone-screen.js; the phone's SCREEN page). Two switches, both OFF until switched
// on here and only here: seeing the screen, and typing from the phone. Sits right under PHONE MOUSE (renderer/remote.js).
(() => {
  if (!window.hs || window.hs.remote) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let st = null, err = '';
  const modal = () => { const m = document.getElementById('link-modal'); return m && !m.classList.contains('hidden') ? m : null; };
  function box() {
    const m = modal(); if (!m) return null;
    let b = document.getElementById('link-screen');
    if (!b) {
      b = document.createElement('div'); b.id = 'link-screen'; b.className = 'link-sec';
      b.addEventListener('click', async (e) => {
        const t = e.target.closest('button'); if (!t) return;
        err = '';
        try {
          if (t.id === 'ps-sw') st = await hs.call('phoneScreenSet', { on: !st?.enabled });
          else if (t.id === 'ps-keys') st = await hs.call('phoneScreenSet', { keys: !st?.keys });
          else if (t.id === 'ps-stop') st = await hs.call('phoneScreenStop');
        } catch { err = 'A phone is connected right now, or was a moment ago: close its MOUSE or SCREEN page (or press STOP), wait 10 seconds, then turn this on.'; }
        draw();
      });
    }
    const after = document.getElementById('link-mouse') || document.getElementById('link-phones');
    if (after ? after.nextSibling !== b : !b.parentNode) after ? after.parentNode.insertBefore(b, after.nextSibling) : m.querySelector('.link-body')?.appendChild(b);
    return b;
  }
  async function draw() {
    if (!modal()) return;
    try { st = await hs.call('phoneScreenGet'); } catch { st = null; }
    const b = box(); if (!b) return;
    if (!st) { b.innerHTML = ''; return; }
    b.innerHTML = `<div class="ls-row ${st.enabled ? 'ok' : ''}">🖥 PHONE SCREEN <span class="dim">· ${st.enabled ? 'ON: a trusted phone can see this screen, live' : 'OFF: the phone can\'t see this screen'}</span><button class="act sm" id="ps-sw">${st.enabled ? 'TURN OFF' : 'TURN ON'}</button></div>`
      + (st.enabled ? `<div class="ls-row ${st.keys ? 'ok' : ''}">⌨ KEYBOARD <span class="dim">· ${st.keys ? 'ON: the phone can type on this laptop' : 'OFF: the phone can\'t type'}</span><button class="act sm" id="ps-keys">${st.keys ? 'TURN OFF' : 'TURN ON'}</button></div>` : '')
      + (st.enabled && !st.mouse ? '<div class="ls-list dim"><span>PHONE MOUSE is off, so the phone can only look. Turn it on above to click and type.</span></div>' : '')
      + (st.who ? `<div class="ls-row bad">📱 ${esc(st.who.name)} (${esc(st.who.ip)}) IS WATCHING THIS SCREEN NOW <button class="act sm" id="ps-stop">STOP</button></div>` : '')
      + (err ? `<div class="ls-row bad">${esc(err)}</div>` : '')
      + '<div class="ls-list dim"><span>The phone sees everything that is on this screen, an open journal or password list included. With PHONE MOUSE and KEYBOARD on, whoever holds your unlocked phone can use this laptop as if they sat at it. Lost the phone? FORGET it above: that ends it at once. The lock screen and admin prompts never reach the phone.</span></div>';
  }
  hs.on?.('phone-screen', () => draw());
  hs.on?.('phone-mouse', () => setTimeout(draw, 50));
  const start = () => {
    const m = document.getElementById('link-modal'); if (!m) return;
    new MutationObserver(() => { if (modal()) draw(); else err = ''; }).observe(m, { attributes: true, attributeFilter: ['class'] });
    draw();
  };
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
})();
