'use strict';
// SKIN: matrix glyph rain + slow sacred-geometry (Metatron's cube / flower of life) on ONE low-cost canvas at ~15 fps,
// the real SUBASHTON logo in the header, and a Skin: Full / Calm / Off switch so it never costs frames during a show.
(() => {
  const root = document.documentElement;
  const LOGO = 'assets/subashton-logo-clear.png';
  const GL = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ΦΨΩ∆◬⟁☉☽✡⚛△▽⌬⏣✺⊛'.split('');
  let mode = 'full';
  try { mode = localStorage.getItem('vj.skin') || 'full'; } catch (e) {}
  if (!['full', 'calm', 'off'].includes(mode)) mode = 'full';

  // ---- canvas (half resolution, scaled up by CSS: cheap)
  const cv = document.createElement('canvas'); cv.id = 'skin-bg';
  const g = cv.getContext('2d', { alpha: false });
  let W = 0, H = 0, cols = [], rot = 0, last = 0, raf = 0, seed = 7;
  const CELL = 14;
  function resize() {
    W = cv.width = Math.max(320, Math.round(innerWidth / 2)); H = cv.height = Math.max(200, Math.round(innerHeight / 2));
    cols = []; const n = Math.floor(W / CELL);
    for (let i = 0; i < n; i += 2) cols.push({ x: i * CELL + 3, y: Math.random() * H, v: 4 + Math.random() * 9, k: i });
    drawFrame(true);
  }
  function hash(a, b) { let h = (a * 374761393 + b * 668265263 + seed * 2246822519) | 0; h = (h ^ (h >>> 13)) * 1274126177; return (h ^ (h >>> 16)) >>> 0; }

  // Metatron's cube: 13 circles (centre + 6 + 6) joined by lines, with the flower-of-life circles as the inner ring
  function geometry() {
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.40, r = R / 2.2;
    const pts = [[0, 0]];
    for (let i = 0; i < 6; i++) { const a = rot + i * Math.PI / 3; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
    for (let i = 0; i < 6; i++) { const a = rot + i * Math.PI / 3; pts.push([Math.cos(a) * r * 2, Math.sin(a) * r * 2]); }
    g.save(); g.translate(cx, cy);
    g.lineWidth = 1; g.strokeStyle = 'rgba(63,242,255,0.16)';
    g.beginPath();
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { g.moveTo(pts[i][0], pts[i][1]); g.lineTo(pts[j][0], pts[j][1]); }
    g.stroke();
    g.strokeStyle = 'rgba(0,255,110,0.24)'; g.beginPath();
    pts.forEach(p => { g.moveTo(p[0] + r * 0.5, p[1]); g.arc(p[0], p[1], r * 0.5, 0, Math.PI * 2); });
    g.stroke();
    g.strokeStyle = 'rgba(155,77,255,0.22)'; g.beginPath(); g.arc(0, 0, R * 1.02, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(155,77,255,0.45)'; pts.slice(7).forEach(p => { g.beginPath(); g.arc(p[0], p[1], 2, 0, Math.PI * 2); g.fill(); });
    g.restore();
  }

  function drawFrame(still) {
    g.globalAlpha = 1; g.fillStyle = '#010a05'; g.fillRect(0, 0, W, H);
    geometry();
    g.font = '12px "Share Tech Mono", monospace'; g.textBaseline = 'top';
    for (const c of cols) {
      const head = Math.floor(c.y / CELL);
      for (let k = 0; k < 12; k++) {
        const row = head - k; const y = row * CELL; if (y < -CELL || y > H) continue;
        const ch = GL[hash(c.k, row + (still ? 0 : Math.floor(performance.now() / 700) * (hash(row, c.k) & 1))) % GL.length];
        if (k === 0) { g.fillStyle = 'rgba(190,255,215,0.95)'; }
        else { g.fillStyle = 'rgba(0,255,110,' + (0.55 * (1 - k / 12)).toFixed(3) + ')'; }
        g.fillText(ch, c.x, y);
      }
    }
  }
  function step(t) {
    raf = requestAnimationFrame(step);
    if (t - last < 66) return; // ~15 fps
    const dt = Math.min(0.2, (t - last) / 1000); last = t;
    rot += 0.045 * dt;
    for (const c of cols) { c.y += c.v * dt * 7; if (c.y - 12 * CELL > H) { c.y = -Math.random() * 6 * CELL; c.v = 4 + Math.random() * 9; } }
    drawFrame(false);
  }
  const start = () => { if (!raf && mode === 'full' && !document.hidden) { last = 0; raf = requestAnimationFrame(step); } };
  const stop = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });
  addEventListener('resize', () => { clearTimeout(resize._t); resize._t = setTimeout(() => { if (mode !== 'off') resize(); }, 150); });

  // ---- header brand with the real logo
  const brand = document.querySelector('.brand'); const brandOrig = brand ? brand.innerHTML : '';
  function setBrand(on) {
    if (!brand) return;
    if (!on) { brand.innerHTML = brandOrig; return; }
    brand.innerHTML = '';
    const img = document.createElement('img'); img.className = 'sk-logo'; img.alt = 'SUBASHTON'; img.src = smallLogo || LOGO;
    const t = document.createElement('div'); t.className = 'sk-title'; t.innerHTML = 'VISUALS<span style="margin-left:.4em">PLAYER</span>';
    brand.append(img, t);
  }
  let smallLogo = '';
  const li = new Image();
  li.onload = () => {
    try { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').drawImage(li, 0, 0, 64, 64); smallLogo = c.toDataURL('image/png'); } catch (e) { smallLogo = ''; }
    const fav = document.createElement('link'); fav.rel = 'icon'; fav.href = smallLogo || LOGO; document.head.appendChild(fav);
    if (mode !== 'off') { const im = document.querySelector('.brand img.sk-logo'); if (im && smallLogo) im.src = smallLogo; }
  };
  li.src = LOGO;
  document.title = 'VISUALS PLAYER · SUBASHTON';

  // ---- Skin: Full / Calm / Off
  const chip = document.createElement('button'); chip.id = 'skinChip'; chip.className = 'chip on';
  const top = document.getElementById('top'); const sp = top && top.querySelector('.spacer'); if (top) top.insertBefore(chip, sp || null);
  function apply() {
    root.classList.toggle('skin-off', mode === 'off'); root.classList.toggle('skin-calm', mode === 'calm');
    chip.textContent = 'SKIN: ' + mode.toUpperCase(); chip.classList.toggle('on', mode !== 'off'); chip.title = 'Click to switch the matrix skin: Full (animated) / Calm (still) / Off (plain, fastest)';
    stop();
    if (mode === 'off') { if (cv.parentNode) cv.remove(); setBrand(false); return; }
    if (!cv.parentNode) document.body.prepend(cv);
    setBrand(true); resize(); if (mode === 'full') start();
  }
  chip.onclick = () => { mode = mode === 'full' ? 'calm' : mode === 'calm' ? 'off' : 'full'; try { localStorage.setItem('vj.skin', mode); } catch (e) {} apply(); };
  apply();
  window.VJSkin = { get mode() { return mode; }, set(m) { mode = m; try { localStorage.setItem('vj.skin', m); } catch (e) {} apply(); } };
})();
