// CLAUDE CODE preset (2026-12-02): one click sets PIXELS + Claude Code orange + the retro terminal font together (class hs-ccp);
// one more click puts back whatever look was on before. The chip next to PIXEL and the button in the PIXEL SHADER card do the same thing.
// PIXEL SHADER: the PIXEL chip in the title bar cycles OFF -> TERMINAL -> CRT -> PIXELS; the same choices (plus pixel size and
// the Claude Code colours) live in SETTINGS > GENERAL > PIXEL SHADER. Saved in localStorage 'hs-pixelfx'. Look: pixelfx.css.
(() => {
  if (window.hs && window.hs.remote) return;
  const KEY = 'hs-pixelfx';
  const MODES = [['off', 'OFF'], ['term', 'TERMINAL'], ['crt', 'CRT'], ['pixel', 'PIXELS']];
  const read = () => { try { return { mode: 'off', size: 2, cc: false, ccp: false, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { mode: 'off', size: 2, cc: false, ccp: false }; } };
  let st = read();
  const ns = 'http://www.w3.org/2000/svg';

  // the pixelate filter (flood one dot, tile it over the window, keep the picture only inside the dots, then grow them into blocks)
  let svg = null;
  function filter() {
    if (!svg) {
      svg = document.createElementNS(ns, 'svg'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.cssText = 'position:absolute;pointer-events:none';
      svg.innerHTML = `<filter id="hs-pixelate" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feFlood x="1" y="1" width="1" height="1"/><feComposite width="3" height="3" result="dot"/><feTile in="dot" result="grid"/>
        <feComposite in="SourceGraphic" in2="grid" operator="in" result="cells"/><feMorphology in="cells" operator="dilate" radius="1"/></filter>`;
      document.body.appendChild(svg);
    }
    const n = Math.max(2, Math.min(6, st.size | 0)), f = svg.querySelector('filter');
    const flood = f.querySelector('feFlood'), comp = f.querySelector('feComposite'), mor = f.querySelector('feMorphology');
    flood.setAttribute('x', String(Math.floor(n / 2))); flood.setAttribute('y', String(Math.floor(n / 2)));
    comp.setAttribute('width', String(n)); comp.setAttribute('height', String(n));
    mor.setAttribute('radius', String(n / 2));
  }
  function overlay() {
    let o = document.getElementById('hs-pxfx');
    if (!o) { o = document.createElement('div'); o.id = 'hs-pxfx'; o.setAttribute('aria-hidden', 'true'); document.body.appendChild(o); }
    return o;
  }
  function apply() {
    const b = document.body, m = st.mode;
    overlay();
    b.classList.toggle('hs-term', m === 'term');
    b.classList.toggle('hs-crt', m === 'crt');
    b.classList.toggle('hs-px', m === 'pixel');
    b.classList.toggle('hs-cc', m !== 'off' && !!st.cc && !st.ccp);
    b.classList.toggle('hs-ccp', m !== 'off' && !!st.ccp);
    if (m === 'pixel') filter();
    const btn = document.getElementById('px-btn');
    const cb = document.getElementById('cc-btn'); if (cb) { cb.classList.toggle('on', m !== 'off' && !!st.ccp); cb.textContent = m !== 'off' && st.ccp ? 'CLAUDE CODE: ON' : 'CLAUDE CODE'; }
    const cs = document.getElementById('px-ccp'); if (cs) { const on = m !== 'off' && !!st.ccp; cs.classList.toggle('on', on); cs.textContent = on ? 'CLAUDE CODE LOOK: ON (CLICK TO TURN OFF)' : 'CLAUDE CODE LOOK: ONE CLICK'; }
    if (btn) { btn.textContent = `PIXEL: ${MODES.find((x) => x[0] === m)[1]}`; btn.classList.toggle('on', m !== 'off'); }
    document.querySelectorAll('#px-mode button').forEach((x) => x.classList.toggle('on', x.dataset.v === m));
    document.querySelectorAll('#px-cc button').forEach((x) => x.classList.toggle('on', (x.dataset.v === 'cc') === !!st.cc));
    const sz = document.getElementById('px-size'); if (sz) { sz.value = st.size; const v = document.getElementById('px-sizev'); if (v) v.textContent = st.size + ' px'; sz.disabled = m !== 'pixel'; }
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  const set = (patch) => { st = { ...st, ...patch }; if (patch.mode !== undefined || patch.cc !== undefined) { if (!('ccp' in patch)) st.ccp = false; } save(); apply(); }; // picking a look by hand leaves the preset
  const ccOn = () => st.mode !== 'off' && !!st.ccp;
  // the preset: PIXELS at 2 px (the pixel filter itself is switched off in LITE mode), orange hue turn, terminal font. Off = the look that was there before.
  function claudeCode(on) {
    if (on === undefined) on = !ccOn();
    if (on) { if (!ccOn()) st.prev = { mode: st.mode, size: st.size, cc: st.cc }; set({ mode: 'pixel', size: 2, cc: false, ccp: true }); }
    else { const p = ccOn() && st.prev ? st.prev : { mode: 'off', size: st.size, cc: false }; st.prev = null; set({ ...p, ccp: false }); }
  }
  window.HSPixel = { claudeCode, get: () => ({ ...st }), set, cycle: () => set({ mode: MODES[(MODES.findIndex((x) => x[0] === st.mode) + 1) % MODES.length][0] }) };

  // title bar chips, left of FX: CLAUDE CODE (the one-click preset) then PIXEL (cycles the looks)
  const fx = document.getElementById('fx-btn');
  if (fx && !document.getElementById('px-btn')) {
    const b = document.createElement('button'); b.id = 'px-btn'; b.className = 'chip';
    b.title = 'Pixel shader: OFF → TERMINAL (monospace, flat) → CRT (scanlines, glow) → PIXELS (chunky). Colours and pixel size are in Settings.';
    b.addEventListener('click', () => window.HSPixel.cycle());
    fx.before(b);
    const c = document.createElement('button'); c.id = 'cc-btn'; c.className = 'chip'; c.textContent = 'CLAUDE CODE';
    c.title = 'One click: the whole app looks like Claude Code in a retro terminal (orange on black, pixel font, scanlines). Click again to go back.';
    c.addEventListener('click', () => claudeCode());
    b.before(c);
  }
  // SETTINGS > GENERAL card
  const grid = document.querySelector('#set-general .set-grid');
  if (grid && !document.getElementById('px-mode')) {
    const c = document.createElement('div'); c.className = 'panel set-card px-card';
    c.innerHTML = `<div class="panel-head"><span class="glyph">▦</span> PIXEL SHADER</div><div class="set-body">
      <button class="act" id="px-ccp">CLAUDE CODE LOOK: ONE CLICK</button>
      <p class="dim tiny">Sets PIXELS, Claude Code orange and the retro terminal font together. Click again to go back to how it was.</p>
      <label class="set-l">LOOK</label><div class="seg small" id="px-mode">${MODES.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('')}</div>
      <label class="set-l">COLOURS</label><div class="seg small" id="px-cc"><button data-v="mine">MY COLOURS</button><button data-v="cc">CLAUDE CODE ORANGE</button></div>
      <label class="set-l">PIXEL SIZE <b id="px-sizev"></b></label><input type="range" class="slider" id="px-size" min="2" max="6" step="1" />
      <p class="dim tiny"><b>TERMINAL</b>: monospace text, flat square panels. <b>CRT</b>: adds scanlines, a pixel grid, glow and a vignette. <b>PIXELS</b>: adds chunky pixels (the biggest cost: it re-draws the window through a filter, so it switches itself off in LITE mode; set LOOKS LEVEL to EXTRA to keep it on). The PIXEL button in the title bar cycles the looks.</p>
    </div>`;
    grid.appendChild(c);
    c.querySelector('#px-ccp').addEventListener('click', () => claudeCode());
    c.querySelector('#px-mode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) set({ mode: b.dataset.v }); });
    c.querySelector('#px-cc').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) set({ cc: b.dataset.v === 'cc' }); });
    c.querySelector('#px-size').addEventListener('input', (e) => set({ size: Number(e.target.value) }));
  }
  apply();
})();
