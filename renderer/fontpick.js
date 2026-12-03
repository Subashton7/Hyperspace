// FONTS: pick the headings font and the text/numbers font from 12 bundled fonts (renderer/fonts, SIL OFL).
// Loaded early in <head>: applies the saved choice to --display / --mono before the page draws, then (on pages that
// have Settings) adds a SETTINGS > FONTS tab with a live preview tile for every font. Saved in localStorage 'hs-fonts';
// other windows (side dock) follow through the storage event.
(() => {
  const KEY = 'hs-fonts';
  const FONTS = [
    ['Orbitron', 'the original headings'], ['Share Tech Mono', 'the original text and numbers'],
    ['Rajdhani', 'thin, techy'], ['Audiowide', 'bold retro sci-fi'], ['Michroma', 'wide, clean space station'],
    ['Exo 2', 'futuristic, very readable'], ['Chakra Petch', 'angular cyber'], ['Space Mono', 'retro computer'],
    ['VT323', 'old terminal pixel'], ['Major Mono Display', 'odd geometric, mystical'], ['Oxanium', 'squared game UI'],
    ['Syncopate', 'wide festival poster'],
  ];
  const DEF = { display: 'Orbitron', mono: 'Share Tech Mono' };
  const known = (f) => FONTS.some((x) => x[0] === f);
  const get = () => { let v = {}; try { v = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch {} return { display: known(v.display) ? v.display : DEF.display, mono: known(v.mono) ? v.mono : DEF.mono }; };
  const apply = (v = get()) => {
    const r = document.documentElement.style;
    r.setProperty('--display', `'${v.display}', 'Share Tech Mono', sans-serif`);
    r.setProperty('--mono', `'${v.mono}', ui-monospace, Consolas, monospace`);
  };
  apply();
  window.addEventListener('storage', (e) => { if (e.key === KEY) { apply(); paint(); } });
  window.hsFonts = { get, apply, FONTS };

  let page = null;
  function paint() {
    if (!page) return;
    const v = get();
    const tile = (slot, [f, d]) => `<button type="button" class="fp-tile${v[slot] === f ? ' on' : ''}" data-slot="${slot}" data-font="${f}" title="Use ${f}">
      <span class="fp-big" style="font-family:'${f}'">HYPERSPACE</span>
      <span class="fp-small" style="font-family:'${f}'">CPU 42% · TEMP 61°C · RAM 9.4 GB</span>
      <span class="fp-name">${f}${v[slot] === f ? ' ✓' : ''} <i>· ${d}</i></span></button>`;
    page.innerHTML = `<div class="panel fp-panel">
      <div class="panel-head"><span class="glyph">Aa</span> FONTS <button type="button" class="chip fp-reset" id="fp-reset">RESET TO ORIGINAL</button></div>
      <p class="dim">Click a tile to switch. It changes the whole app straight away and is remembered.</p>
      <h4 class="fp-h">HEADINGS <span class="dim">· titles, tabs, big numbers · now: ${v.display}</span></h4>
      <div class="fp-grid">${FONTS.map((x) => tile('display', x)).join('')}</div>
      <h4 class="fp-h">TEXT AND NUMBERS <span class="dim">· everything else · now: ${v.mono}</span></h4>
      <div class="fp-grid">${FONTS.map((x) => tile('mono', x)).join('')}</div></div>`;
  }
  function save(slot, f) {
    const v = get(); v[slot] = f;
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {}
    apply(v); paint();
  }
  function mount() {
    const tabs = document.getElementById('set-tabs');
    if (!tabs || page) return;
    const btn = document.createElement('button');
    btn.dataset.st = 'fonts'; btn.textContent = 'FONTS';
    const after = tabs.querySelector('[data-st="display"]');
    tabs.insertBefore(btn, after ? after.nextSibling : null);
    page = document.createElement('div');
    page.className = 'set-page hidden'; page.dataset.page = 'fonts'; page.id = 'set-fonts';
    const disp = document.getElementById('set-display');
    if (disp) disp.parentNode.insertBefore(page, disp.nextSibling); else tabs.parentNode.appendChild(page);
    page.addEventListener('click', (e) => {
      if (e.target.closest('#fp-reset')) { try { localStorage.removeItem(KEY); } catch {} apply(); paint(); return; }
      const t = e.target.closest('.fp-tile'); if (t) save(t.dataset.slot, t.dataset.font);
    });
    paint();
    try { if (localStorage.getItem('settingsTab') === 'fonts') btn.click(); } catch {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
