// MEMORY: a page inside the CLAUDE tab. ORBIT (threads around the memory core, further out the longer they are left
// alone), the list to clear from, and the TIMELINE of the day. Everything shown comes from main.js (memoryGet); the rules
// live in logic.js. Drawn once per reading, no running animation: it must not cost the memory and power it is watching.
(() => {
  const L = window.MemoryLogic;
  if (!L || typeof hs === 'undefined' || hs.remote || window.__memoryPage) return;
  window.__memoryPage = true;
  const VIEW = 'memory', esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const root = document.createElement('div'); root.id = 'view-' + VIEW; root.title = '';
  const host = document.getElementById('view-claude');
  if (host) {
    const box = document.createElement('div'); box.id = 'cl-' + VIEW; box.className = 'cl-subpage'; box.hidden = true;
    box.appendChild(root); host.appendChild(box);
    (window.hsClaudeTabs = window.hsClaudeTabs || []).push({ view: VIEW, label: 'MEMORY', el: box, root });
    const orig = window.showView; // showView('memory') opens the CLAUDE tab on this page, like THREADS and X-RAY
    if (typeof orig === 'function') window.showView = function (name) {
      if (name !== VIEW) return orig.apply(this, arguments);
      orig('claude');
      setTimeout(() => { if (window.hsClaudeSub) window.hsClaudeSub(VIEW); else window.__clWantSub = VIEW; }, 30);
    };
    if (window.hsModules && hsModules.find) hsModules.find([['MEMORY', 'CLAUDE tab', 'memory ram freeze slow threads clear sleep full leftover', () => window.showView(VIEW)]]);
  } else { const d = document.getElementById('memory-demo'); if (!d) return; d.appendChild(root); }

  root.innerHTML = `<div class="mm-wrap">
    <div class="mm-top"><h2>MEMORY</h2><span id="mm-pct"></span><span id="mm-ram"></span><span id="mm-up"></span></div>
    <div class="mm-tips" id="mm-tips"></div>
    <div class="mm-body">
      <div class="mm-orbit" id="mm-orbit"></div>
      <div class="mm-side">
        <div class="mm-sh"><h3>Quiet, still holding memory</h3><button id="mm-all" class="mm-link">TICK ALL</button></div>
        <ul id="mm-list"></ul>
        <button id="mm-go" class="mm-go" disabled>TICK WHAT TO CLEAR</button>
        <p id="mm-said" role="status"></p>
      </div>
    </div>
    <div class="mm-line"><h3>Since start-up</h3><p id="mm-grew"></p><div id="mm-time"></div></div>
    <div class="mm-set"><label>Quiet after <select id="mm-qh"><option value="1">1 hour</option><option value="2">2 hours</option><option value="4">4 hours</option><option value="8">8 hours</option></select></label>
      <label><input type="checkbox" id="mm-pop"> Corner pop-up when a freeze is close</label></div>
  </div>`;
  const $m = (id) => root.querySelector('#mm-' + id), sel = new Set();
  let S = null, badge = null, busy = false, timer = null, hover = '';
  const css = getComputedStyle(document.documentElement), v = (n, d) => css.getPropertyValue(n).trim() || d;
  const C = { g: v('--g', '#00ff6e'), mint: '#b8ffd0', muted: '#8fc7a2', lime: v('--lime', '#c6ff00'), amber: v('--amber', '#ffc400'), red: v('--red', '#ff2d55'), teal: v('--teal', '#1de9b6') };
  const shown = () => (host ? HS.view === VIEW : true) && !document.hidden;
  const items = () => (S ? [...S.threads.filter((t) => t.state === 'quiet'), ...S.leftovers.map((l) => ({ ...l, left: true }))].sort((a, b) => b.can - a.can || b.h - a.h) : []);

  // ---------- numbers and tips ----------
  function drawTop() {
    $m('pct').className = S.level;
    $m('pct').innerHTML = `<b>${Math.round(S.pct)}%</b> of the freeze limit`;
    $m('pct').title = `Windows has promised ${L.size(S.commit)} of the ${L.size(S.limit)} it can give out. At the limit, programs freeze or crash even if RAM looks free.`;
    $m('ram').innerHTML = `<b>${L.size(S.ramFree)}</b> RAM free`;
    $m('up').innerHTML = `<b>${L.hours(S.upH)}</b> since start-up`;
    const tips = [];
    if (!S.full) tips.push(['warn', 'HYPERSPACE\'s helper is not answering, so threads and leftovers can\'t be shown right now.']);
    if (S.eta) tips.push([S.eta.h < 2 ? 'high' : 'warn', `About ${L.hours(S.eta.h)} until a freeze at this pace.`]);
    if (S.restart) tips.push(['warn', `Restarting the Claude app would give back about ${L.size(S.restart.mb)}, more than clearing threads.`]);
    if (S.vsUsual !== null && S.vsUsual !== undefined && Math.abs(S.vsUsual) >= 500) tips.push([S.vsUsual > 0 ? 'warn' : 'ok', `${L.size(Math.abs(S.vsUsual))} ${S.vsUsual > 0 ? 'above' : 'below'} your usual at this hour.`]);
    $m('tips').innerHTML = tips.map(([k, t]) => `<span class="${k}">${esc(t)}</span>`).join('');
    $m('qh').value = String(S.cfg.quietH); $m('pop').checked = S.cfg.popup;
  }

  // ---------- list ----------
  function drawList() {
    const ul = $m('list'), keep = document.activeElement && ul.contains(document.activeElement) ? [document.activeElement.dataset.k, document.activeElement.className] : null, top = ul.scrollTop, list = items();
    for (const k of sel) if (!list.some((x) => x.key === k && x.can)) sel.delete(k);
    ul.innerHTML = list.map((x) => `<li class="${x.can ? '' : 'no'}${hover === x.key ? ' hov' : ''}" data-li="${esc(x.key)}"><button class="mm-row" data-k="${esc(x.key)}" aria-pressed="${sel.has(x.key)}" ${x.can ? '' : 'disabled'} title="${esc(x.left ? `${x.name}, started by ${x.from || 'a thread'}` : x.name)}"><i></i><span>${esc(x.left ? `${x.name} (leftover)` : x.name)}<small>${esc(
      x.can ? (x.left ? `${x.from ? `left by ${x.from}` : 'its thread is gone'}, idle ${L.hours(x.h)}` : `quiet for ${L.hours(x.h)}`) : `${x.why}, quiet for ${L.hours(x.h)}`)}</small></span><em>${L.size(x.mb)}</em></button><button class="mm-keep" data-k="${esc(x.key)}" aria-pressed="${!!x.shield}" title="${x.shield ? 'On your never-touch list. Click to take it off' : 'Never touch this one'}" aria-label="Never touch ${esc(x.name)}"><svg viewBox="0 0 16 16"><path d="M8 1.5 13.5 4v4c0 3.4-2.3 5.6-5.5 6.8C4.800 13.600 2.500 11.400 2.500 8V4Z"/></svg></button></li>`).join('')
      || `<li class="none">Nothing has been quiet for ${S.cfg.quietH} h or more.</li>`;
    ul.scrollTop = top;
    if (keep && keep[0]) [...ul.querySelectorAll('button')].find((b) => b.dataset.k === keep[0] && b.className === keep[1])?.focus({ preventScroll: true });
    const can = list.filter((x) => x.can), mb = can.filter((x) => sel.has(x.key)).reduce((a, x) => a + x.mb, 0), go = $m('go');
    const th = can.filter((x) => !x.left); $m('all').hidden = th.length < 2; $m('all').textContent = th.length && th.every((x) => sel.has(x.key)) ? 'UNTICK ALL' : 'TICK ALL';
    go.disabled = busy || !sel.size; go.textContent = busy ? 'CLEARING…' : sel.size ? `CLEAR ${sel.size} · ${L.size(mb)}` : can.length ? 'TICK WHAT TO CLEAR' : 'NOTHING TO CLEAR';
  }
  const threads = () => items().filter((x) => x.can && !x.left); // TICK ALL is for threads: a leftover may be something you want running, so it is ticked by hand
  const toggle = (k) => { const x = items().find((i) => i.key === k); if (!x || !x.can || busy) return; if (sel.has(k)) sel.delete(k); else sel.add(k); drawList(); drawOrbit(); };

  // ---------- orbit ----------
  const cut = (s, n) => { const a = [...String(s)]; return a.length > n ? a.slice(0, n - 1).join('').trimEnd() + '…' : a.join(''); };
  function drawOrbit() {
    const el = $m('orbit'), w = el.clientWidth; if (!w || !S) return;
    const wide = w > 520, h = wide ? 540 : Math.min(w + 10, 420), cx = w / 2, cy = h / 2;
    const inner = S.threads.filter((t) => t.state !== 'quiet').sort((a, b) => b.mb - a.mb), outer = items().sort((a, b) => a.h - b.h);
    const RY = h / 2 - (wide ? 40 : 24), kx = wide ? Math.min(1.36, (w / 2 - 66) / RY) : 1; // a wider screen gives the names more room
    const at = (r, a) => [cx + r * kx * Math.cos(a), cy + r * Math.sin(a)], r0 = RY * 0.52, qh = S.cfg.quietH, maxH = Math.max(24, ...outer.map((x) => x.h));
    const far = (hr) => r0 + (RY - r0) * (0.34 + 0.66 * Math.min(1, Math.max(0, Math.log(Math.max(hr, qh) / qh) / Math.log(maxH / qh))));
    const ring = (r, o) => `<ellipse cx="${cx}" cy="${cy}" rx="${r * kx}" ry="${r}" fill="none" stroke="${C.g}" stroke-opacity="${o}"/>`;
    let s = `<defs><radialGradient id="mm-core"><stop offset="0" stop-color="${C.g}" stop-opacity=".22"/><stop offset="1" stop-color="${C.g}" stop-opacity="0"/></radialGradient></defs><ellipse cx="${cx}" cy="${cy}" rx="${r0 * 1.15 * kx}" ry="${r0 * 1.15}" fill="url(#mm-core)"/>`;
    for (const hr of [...new Set([qh, 8, 24])]) if (hr >= qh) { const r = far(hr); s += ring(r, 0.16) + (wide ? `<text x="${cx}" y="${cy - r - 5}" class="hr">${hr} h</text>` : ''); }
    // working threads on a hexagon-like ring; from nine on they step in and out so their names keep clear of each other
    const n = inner.length, pos = new Map(), a0 = -Math.PI / 2;
    inner.forEach((t, i) => pos.set(t.key, at(n > 8 ? r0 * (i % 2 ? 0.74 : 1.04) : r0, a0 + (i * 2 * Math.PI) / Math.max(n, 1))));
    const m = outer.length, off = n && m ? Math.PI / Math.max(n, m) : 0;
    // neighbours in time are not neighbours in space: walk the ring in steps so long names sit apart
    const stepBy = m > 4 ? (m % 2 ? 2 : (m / 2) % 2 ? m / 2 + 2 : m / 2 + 1) : 1, used = new Set(); let slot = 0;
    outer.forEach((t) => { while (used.has(slot % m)) slot++; const k = slot % m; used.add(k); slot = k + stepBy; pos.set(t.key, at(far(t.h), a0 + off + (k * 2 * Math.PI) / m)); });
    if (n > 2 && n < 13) inner.forEach((a, i) => inner.slice(i + 1).forEach((b) => { const p = pos.get(a.key), z = pos.get(b.key); s += `<line x1="${p[0]}" y1="${p[1]}" x2="${z[0]}" y2="${z[1]}" stroke="${C.g}" stroke-opacity="${n > 7 ? 0.08 : 0.17}"/>`; }));
    for (const t of outer) { const p = pos.get(t.key), a = Math.atan2(p[1] - cy, (p[0] - cx) / kx), i = at(r0 * 0.56, a); s += `<line x1="${i[0]}" y1="${i[1]}" x2="${p[0]}" y2="${p[1]}" stroke="${sel.has(t.key) ? C.lime : C.amber}" stroke-opacity="${t.can ? 0.45 : 0.18}" stroke-dasharray="2 6"/>`; }
    const cr = r0 * (n > 8 ? 0.36 : 0.42), len = 2 * Math.PI * cr, hot = S.level === 'high' ? C.red : S.level === 'warn' ? C.amber : C.g;
    s += `<circle cx="${cx}" cy="${cy}" r="${cr}" fill="#000400" stroke="${C.g}" stroke-opacity=".2" stroke-width="7"/><circle cx="${cx}" cy="${cy}" r="${cr}" fill="none" stroke="${hot}" stroke-width="7" stroke-dasharray="${(len * Math.min(100, S.pct)) / 100} ${len}" transform="rotate(-90 ${cx} ${cy})"/><text x="${cx}" y="${cy + cr * 0.2}" class="pct" font-size="${cr * 0.58}">${Math.round(S.pct)}%</text>`;
    const names = wide && n + m <= 30, max = n > 8 || m > 8 ? 13 : 18, taken = [...pos.values()].map(([x, y]) => [x - 14, y - 14, x + 14, y + 14]);
    taken.push([cx - cr - 6, cy - cr - 6, cx + cr + 6, cy + cr + 6]);
    // a name goes under its circle, or above it when that spot is taken; with no room at all it is left to the list and the tooltip
    const label = (t, x, y, r, col) => {
      for (const len of [max, 9]) for (const dy of [r + 15, -r - 6]) {
        const text = cut(t.name, len), half = ([...text].length * 6.8) / 2, tx = Math.max(half + 4, Math.min(w - half - 4, x)), b = [tx - half - 3, y + dy - 11, tx + half + 3, y + dy + 4];
        if (b[1] < 0 || b[3] > h || taken.some((k) => k[0] < b[2] && k[2] > b[0] && k[1] < b[3] && k[3] > b[1])) continue;
        taken.push(b); return `<text x="${tx}" y="${y + dy}" class="nm" fill="${col}">${esc(text)}</text>`;
      }
      return '';
    };
    for (const t of [...inner, ...outer]) {
      const [x, y] = pos.get(t.key), q = t.left || t.state === 'quiet', on = sel.has(t.key), r = (wide ? 1 : 0.72) * Math.min(26, 5 + Math.sqrt(t.mb) * 0.68) * (n + m > 18 ? 0.8 : 1);
      const c = on ? C.lime : q ? C.amber : t.state === 'waiting' ? C.teal : C.g, dim = q && !t.can ? 0.45 : 1;
      s += `<g class="node${hover === t.key ? ' hov' : ''}" data-k="${esc(t.key)}" opacity="${dim}"><title>${esc(t.name)}\n${L.size(t.mb)}, ${q ? `quiet for ${L.hours(t.h)}${t.can ? '' : `, ${esc(t.why)}`}` : t.state === 'waiting' ? 'waiting for your answer' : t.state === 'idle' ? `finished ${L.hours(t.h)} ago` : 'working'}</title><circle cx="${x}" cy="${y}" r="${Math.max(r + 4, 20)}" fill="transparent"/><circle cx="${x}" cy="${y}" r="${r}" fill="#000a04" stroke="${c}" stroke-width="${on ? 3 : 1.6}"${t.left ? ' stroke-dasharray="4 3"' : ''}/><circle cx="${x}" cy="${y}" r="${r * 0.55}" fill="${c}" fill-opacity="${on ? 0.9 : t.state === 'idle' ? 0.15 : q ? 0.3 : 0.5}"/>${
        names ? label(t, x, y, r, on ? C.lime : q ? '#ffe08a' : C.mint) : ''}</g>`;
    }
    if (!n && !m) s += `<text x="${cx}" y="${cy + cr + 34}" class="nm" fill="${C.muted}">${S.full ? 'No Claude threads are open' : ''}</text>`;
    el.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`;
  }

  // ---------- timeline ----------
  function drawTime() {
    const el = $m('time'), w = el.clientWidth; if (!w || !S) return;
    const gr = S.grew, by = gr ? gr.by.filter((x) => x[1] >= 100).sort((a, b) => b[1] - a[1]).slice(0, 3) : [];
    const late = gr && gr.since - S.boot > 20 * L.MIN;
    $m('grew').textContent = !gr ? 'The first readings appear within a few minutes.' : (by.length ? `Grew most: ${by.map(([k, x]) => `${k} +${L.size(x)}`).join(', ')}.` : 'Nothing has grown much yet.') + (late ? ` Counted from ${new Date(gr.since).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}, when HYPERSPACE started looking.` : '');
    const H = 300, l = 46, rt = 14, tp = 26, bt = 30, top = Math.max(S.limit, S.commit) * 1.05, end = Math.max(S.upH, 0.25), X = (h) => l + ((w - l - rt) * h) / end, Y = (mb) => H - bt - ((H - tp - bt) * mb) / top;
    const D = S.series, bands = [['Windows and apps', '#0a5a30'], ['Browser', '#0b7f43'], ["Claude's windows", '#10a85a'], ['Working threads', '#00e865'], ['Quiet', C.amber]];
    let s = ''; const gb = top / 1024, st = gb > 48 ? 16 : gb > 24 ? 10 : 5;
    for (let k = 0; k * st < gb; k++) s += `<line x1="${l}" x2="${w - rt}" y1="${Y(k * st * 1024)}" y2="${Y(k * st * 1024)}" stroke="${C.g}" stroke-opacity=".12"/><text x="${l - 8}" y="${Y(k * st * 1024) + 4}" class="ax e">${k * st}</text>`;
    let base = D.map(() => 0); const names = [];
    if (D.length > 1) bands.forEach(([n, c], i) => {
      const up = base.map((b, j) => b + D[j][i + 1]), P = (a) => a.map((y, j) => `${X(D[j][0]).toFixed(1)},${Y(y).toFixed(1)}`);
      s += `<polygon points="${P(up).join(' ')} ${P(base).reverse().join(' ')}" fill="${c}" fill-opacity="${i === 4 ? 0.85 : 0.62}"/><polyline points="${P(up).join(' ')}" fill="none" stroke="#000400" stroke-width="1.5"/>`;
      const j = D.length - 1, tall = Y(base[j]) - Y(up[j]); if (tall > 15 && X(D[j][0]) - X(D[0][0]) > 170) names.push(`<text x="${w - rt - 10}" y="${(Y(up[j]) + Y(base[j])) / 2 + 5}" class="bn" fill="#eafff0" stroke="#000400" stroke-width="5" paint-order="stroke">${n}</text>`);
      base = up;
    });
    if (D.length > 1) s += `<polyline points="${base.map((y, j) => `${X(D[j][0]).toFixed(1)},${Y(y).toFixed(1)}`).join(' ')}" fill="none" stroke="#eafff0" stroke-width="2"/>`;
    if (S.usual.length > 1) { const u = S.usual; s += `<polyline points="${u.map(([h, c]) => `${X(h).toFixed(1)},${Y(c).toFixed(1)}`).join(' ')}" fill="none" stroke="#000400" stroke-width="4"/><polyline points="${u.map(([h, c]) => `${X(h).toFixed(1)},${Y(c).toFixed(1)}`).join(' ')}" fill="none" stroke="${C.mint}" stroke-width="1.6" stroke-dasharray="3 4"/><text x="${X(u[0][0]) + 6}" y="${Y(u[0][1]) - 8}" class="ax" fill="${C.mint}" stroke="#000400" stroke-width="4" paint-order="stroke">Your usual day</text>`; }
    s += names.join('') + `<line x1="${l}" x2="${w - rt}" y1="${Y(S.limit)}" y2="${Y(S.limit)}" stroke="${C.red}" stroke-width="2" stroke-dasharray="8 6"/><text x="${l + 6}" y="${Y(S.limit) - 7}" class="ax" fill="#ff8aa0">Freeze limit ${L.size(S.limit)}</text>`;
    const tick = end > 30 ? 12 : end > 12 ? 4 : end > 5 ? 2 : end > 2 ? 1 : 0.5;
    for (let h = 0; h < end - tick * 0.45; h += tick) s += `<text x="${X(h)}" y="${H - 9}" class="ax ${h ? 'm' : ''}">${h ? `${h} h` : 'start'}</text>`;
    s += `<text x="${w - rt}" y="${H - 9}" class="ax e">now</text>`;
    el.innerHTML = `<svg width="${w}" height="${H}" viewBox="0 0 ${w} ${H}" role="img" aria-label="Promised memory in GB since start-up">${s}</svg>`;
  }
  const draw = () => { if (!S) return; badge = { n: S.clearable.n, level: S.level }; drawBadge(); drawTop(); drawList(); drawOrbit(); drawTime(); };

  // ---------- readings ----------
  async function read() {
    clearTimeout(timer); timer = null;
    if (!shown()) return;
    if (!busy) try { const x = await hs.call('memoryGet'); if (x && !busy) { S = x; draw(); } } catch (e) { if (!S) $m('said').textContent = 'Memory could not be read. It tries again in a few seconds.'; }
    if (shown() && !timer) timer = setTimeout(read, 10e3);
  }
  const say = (t) => { $m('said').textContent = t; };
  async function clear() {
    if (busy || !sel.size) return;
    busy = true; drawList(); say('');
    try {
      const r = await hs.call('memoryClear', [...sel]);
      sel.clear(); S = r.view;
      const th = r.done.filter((x) => x.thread).length, lf = r.done.length - th;
      say([r.done.length ? `Gave back about ${L.size(r.mb)}.` : 'Nothing was cleared.', th ? `${th} thread${th > 1 ? 's' : ''} asleep: write to one in Claude and it wakes up with its conversation.` : '', lf ? `${lf} leftover${lf > 1 ? 's' : ''} closed.` : '',
        ...r.skipped.slice(0, 4).map((x) => `${cut(x.name, 40)} left alone: it ${x.why}.`), r.skipped.length > 4 ? `${r.skipped.length - 4} more left alone.` : ''].filter(Boolean).join(' '));
    } catch { say('That did not work. Nothing else was touched.'); }
    busy = false; draw();
  }
  $m('go').onclick = clear;
  $m('all').onclick = () => { const th = threads(), all = th.every((x) => sel.has(x.key)); th.forEach((x) => (all ? sel.delete(x.key) : sel.add(x.key))); drawList(); drawOrbit(); };
  $m('list').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.classList.contains('mm-row')) return toggle(b.dataset.k);
    try { S = await hs.call('memoryShield', b.dataset.k, b.getAttribute('aria-pressed') !== 'true') || S; draw(); } catch {}
  };
  $m('orbit').onclick = (e) => {
    const k = e.target.closest('[data-k]')?.dataset.k, t = k && S && S.threads.find((x) => x.key === k); if (!k) return;
    if (items().some((x) => x.key === k && x.can)) return toggle(k);
    if (!t) return;
    const p = $m('said'); p.textContent = `${t.name}: ${L.size(t.mb)}${t.helpers ? `, with ${t.helpers} helper${t.helpers > 1 ? 's' : ''}` : ''}. `;
    if (t.app) { const b = document.createElement('button'); b.className = 'mm-link'; b.textContent = 'OPEN IN CLAUDE'; b.onclick = () => hs.call('memoryOpen', t.key).catch(() => {}); p.append(b); }
  };
  const mark = (k) => { if (k === hover) return; hover = k; root.querySelectorAll('.hov').forEach((x) => x.classList.remove('hov')); if (k) for (const x of root.querySelectorAll('[data-li],.node')) if ((x.dataset.li || x.dataset.k) === k) x.classList.add('hov'); };
  root.addEventListener('mouseover', (e) => mark(e.target.closest('[data-li]')?.dataset.li || e.target.closest('.node')?.dataset.k || ''));
  const set = async (p) => { try { S = await hs.call('memorySet', p) || S; draw(); } catch {} };
  $m('qh').onchange = (e) => set({ quietH: +e.target.value });
  $m('pop').onchange = (e) => set({ popup: e.target.checked });

  // ---------- badge on the MEMORY button of the CLAUDE tab ----------
  function drawBadge() {
    const b = [...document.querySelectorAll('.cl-switch button')].find((x) => (x.dataset.tab ? x.dataset.tab === 'x:' + VIEW : x.textContent.startsWith('MEMORY'))); if (!b) return; // (older builds give the buttons no name)
    let i = b.querySelector('.mm-badge');
    if (!badge || (!badge.n && badge.level !== 'high')) { i?.remove(); return; }
    if (!i) { i = document.createElement('span'); b.append(i); }
    i.className = 'mm-badge' + (badge.level === 'high' ? ' high' : ''); i.textContent = badge.n || '!';
    i.title = badge.level === 'high' ? 'Close to freezing' : `${badge.n} quiet, still holding memory`;
  }
  if (host) {
    hs.on('memory-badge', (d) => { badge = d; drawBadge(); });
    hs.on('memory-open', () => window.showView(VIEW));
    HS.onView((name) => { if (name === 'claude' || name === VIEW) setTimeout(drawBadge, 60); if (name === VIEW) { draw(); read(); } });
    hs.call('memoryBadge').then((d) => { if (d) { badge = d; drawBadge(); } }).catch(() => {});
  } else read();
  document.addEventListener('visibilitychange', () => { if (shown()) read(); });
  let w0 = 0; new ResizeObserver(() => { const w = root.clientWidth; if (w && w !== w0) { w0 = w; if (S) requestAnimationFrame(() => { drawOrbit(); drawTime(); }); } }).observe(root);
})();
