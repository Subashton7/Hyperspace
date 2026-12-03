// ROUTING MAP (2026-12-02): a little box, opened from DEEP SCAN with window.hsRouteMap.open(). Shows which chip does which
// work (CPU / built-in graphics / graphics card), what moved ("was CPU, now graphics card") and why in plain words.
// Data: call('routeLog') from src/route-log.js (recent real choices + the standing rules).
(() => {
  const LANES = [['cpu', 'CPU', 'the main chip', '#1de9b6'], ['igpu', 'BUILT-IN', 'graphics', '#ffc400'], ['gpu', 'GRAPHICS CARD', 'NVIDIA', '#ff4fd8']];
  const NAME = { cpu: 'the CPU', igpu: 'the built-in graphics', gpu: 'the graphics card' };
  const COL = Object.fromEntries(LANES.map((l) => [l[0], l[3]]));
  const X = { cpu: 1 / 6, igpu: 3 / 6, gpu: 5 / 6 };
  let back = null, tab = 'recent', timer = null, data = null;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ago = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };

  function svgFor(e) {
    // curves are stretched SVG (non-scaling strokes); the dots are plain boxes so they stay round at any width
    const W = 300, H = 44, y = 22, a = X[e.was] * W, b = X[e.to] * W, c = COL[e.to], o = COL[e.was];
    const moved = e.was !== e.to, dir = b > a ? -1 : 1;
    let s = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`;
    for (const k of Object.keys(X)) s += `<line x1="${X[k] * W}" y1="2" x2="${X[k] * W}" y2="${H - 2}" stroke="rgba(0,255,110,.12)" vector-effect="non-scaling-stroke"/>`;
    if (moved) s += `<path class="rm-flow" d="M${a} ${y} Q${(a + b) / 2} ${y - 22} ${b + dir * 10} ${y - 3}" fill="none" stroke="#ffc400" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
    s += '</svg>';
    if (moved) s += `<span class="rm-dot ghost" style="left:${X[e.was] * 100}%;border-color:${o}"></span>`;
    return s + `<span class="rm-dot" style="left:${X[e.to] * 100}%;background:${c};box-shadow:0 0 8px ${c}"></span>`;
  }

  function row(e, i) {
    const moved = e.was !== e.to;
    const line = moved ? `was ${NAME[e.was]} → now ${NAME[e.to]}` : `stays on ${NAME[e.to]}`;
    return `<div class="rm-row${i === 0 && e.t ? ' open' : ''}" data-i="${i}"><div class="rm-job"><b>${esc(e.job)}</b>
      <i><span class="rm-tag ${moved ? 'moved' : 'same'}">${moved ? 'MOVED' : 'SAME'}</span>${line}${e.t ? ` · ${ago(e.t)}${e.count > 1 ? ` · ×${e.count}` : ''}` : ''}</i>
      <div class="rm-why">WHY: ${esc(e.why)}</div></div><div class="rm-svg">${svgFor(e)}</div></div>`;
  }

  function paint() {
    if (!back) return;
    const list = tab === 'recent' ? (data?.entries || []) : (data?.rules || []);
    const body = back.querySelector('.rm-body');
    const open = new Set([...body.querySelectorAll('.rm-row.open')].map((r) => r.dataset.i));
    const head = `<div class="rm-lanes"><div></div><div class="rm-lanehead">${LANES.map((l) => `<span class="l-${l[0]}" style="border-color:${l[3]}">${l[1]}<small>${l[2]}</small></span>`).join('')}</div></div>`;
    body.innerHTML = head + (list.length ? list.map(row).join('') : `<div class="rm-empty">Nothing has been routed yet this session. As soon as a phone SHRINK or other job picks a chip, it shows up here with what it used to use and why it moved. The RULES tab lists the usual choices.</div>`);
    if (tab === 'rules') body.querySelectorAll('.rm-row').forEach((r) => r.classList.add('open'));
    else open.forEach((i) => body.querySelector(`.rm-row[data-i="${i}"]`)?.classList.add('open'));
    const live = data?.live;
    back.querySelector('.rm-head em').textContent = live ? `the window itself is drawn on ${live === 'nvidia' ? 'the graphics card' : live === 'integrated' ? 'the built-in graphics' : 'the CPU (safe drawing)'}` : 'what goes where, and why';
    back.querySelectorAll('.rm-tab').forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.t === tab)));
  }

  async function load() {
    try { data = await call('routeLog'); } catch { data = { entries: [], rules: [] }; }
    paint();
  }

  function close() { clearInterval(timer); timer = null; back?.remove(); back = null; document.removeEventListener('keydown', onKey, true); }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }

  function open() {
    if (back) return;
    back = document.createElement('div');
    back.className = 'rm-back';
    back.innerHTML = `<div class="rm-box" role="dialog" aria-label="Routing map"><div class="rm-head"><b>ROUTING MAP</b><em></em><button class="rm-x" data-x>CLOSE</button></div>
      <div class="rm-tabs"><button class="rm-tab" data-t="recent">RECENT CHOICES</button><button class="rm-tab" data-t="rules">THE RULES</button></div>
      <div class="rm-body"></div><div class="rm-note">Click a row to read why. Amber arrows mean the work moved from where it used to go.</div></div>`;
    back.addEventListener('click', (e) => {
      if (e.target === back || e.target.closest('[data-x]')) return close();
      const t = e.target.closest('.rm-tab'); if (t) { tab = t.dataset.t; return paint(); }
      const r = e.target.closest('.rm-row'); if (r) r.classList.toggle('open');
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(back);
    paint(); load();
    timer = setInterval(() => { if (document.hidden) return; load(); }, 4000);
  }

  window.hsRouteMap = { open, close, _state: () => ({ tab, data }) };
})();
