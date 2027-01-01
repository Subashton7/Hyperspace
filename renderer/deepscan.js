// OPERATIONS > DEEP SCAN (bottom of the page, or its own window with ?deep=1: overview tiles, click an area for its detail view).
// Answers "why is the laptop loud, what is on the graphics card, where did all my RAM go" in plain words, with
// live pictures: an infrared view of the cooling system (heatflow.js), the graphics
// engines as rings, every block of RAM as a map, every processor thread as a tile, and a log of what changed.
// Data: telemetry from HyperCore (temps, watts, fan rpm, who drives the fans), perf (per-thread load), the task
// list (HS.data.procs) and src/deepscan.js (RAM breakdown, graphics engines per app, CPU internals, drives).
// Everything stops while the section can't be seen. window.hsDeepScan.feed() injects a sample (off-screen tests).
(() => {
  if (window.hs && hs.liteBoot) return;
  if (!window.hs || hs.remote) return;
  const view = document.getElementById('view-nexus');
  if (!view) return;
  const qs = new URLSearchParams(location.search);
  const SOLO = qs.get('deep') === '1';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const call = (n, ...a) => hs.call(n, ...a);

  // ---------------- plain-words helpers + reading -> rows (pure, renderer/deepscan-data.js) ----------------
  const DD = window.HSDeepData;
  if (!DD) { console.error('deepscan-data.js missing'); return; }
  const { GB, MB, fmtB, fmtRate, fmtN, r0, clamp, ENGINE, engName, engType, pretty, what, fanBand, lc, FAN_MAX } = DD;
  const hm = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  // ---------------- markup ----------------
  const sec = document.createElement('section');
  sec.className = 'deep';
  sec.id = 'deep';
  sec.innerHTML = `
    <div class="dp-head">
      <div class="dp-title"><span class="glyph">⌖</span><b data-text="DEEP SCAN">DEEP SCAN</b><em>cooling, graphics, memory and processor analysis</em></div>
      <span class="dp-pill" id="dp-pill" data-s="wait">MEASURING</span>
      <div class="seg small" id="dp-rate" title="How often to read the deep numbers. Slower = lighter while gaming"><button data-v="2">2 S</button><button data-v="4">4 S</button><button data-v="8">8 S</button></div>
      <div class="seg small" id="dp-anim" title="Animations: LOW and OFF are lighter on the graphics card"><button data-v="full">FULL</button><button data-v="low">LOW</button><button data-v="off">OFF</button></div>
      <button class="act dp-route" id="dp-route" hidden title="See what is sent to the processor or the graphics card, and why">⇄ ROUTING MAP</button>
      <button class="act dp-pop" id="dp-pop" title="Opens DEEP SCAN in a window of its own that you can drag to another monitor and resize. It remembers where you put it.">⧉ OPEN IN ITS OWN WINDOW</button>
      <button class="act dp-pin" id="dp-pin" hidden aria-pressed="false" title="Keep this window above other windows, for example above a game on your second monitor">▲ ALWAYS ON TOP</button>
    </div>
    <div class="dp-nav" id="dp-nav" hidden>
      <button class="act dp-hb" id="dp-hback" title="Back (Alt+Left)" aria-label="Back">‹</button><button class="act dp-hb" id="dp-hfwd" title="Forward (Alt+Right)" aria-label="Forward">›</button>
      <button class="act dp-back" id="dp-back" title="Back to the overview (Esc)">← OVERVIEW</button>
      <div class="dp-tabs" id="dp-tabs" role="tablist" aria-label="Areas"></div>
    </div>
    <div class="dp-hub" id="dp-hub" hidden>
      <div class="dp-hv"><span class="dp-hvs" id="dp-hvs" data-s="wait">--</span><span class="dp-hvt" id="dp-hvt">Reading sensors…</span><span class="dp-hvh">click an area, or press 1 to 6</span></div>
      <div class="dp-tiles" id="dp-tiles"></div>
    </div>
    <div class="dp-det" id="dp-det" hidden tabindex="-1">
      <div class="dp-hist" id="dp-hist"></div>
      <div class="dp-det-body" id="dp-det-body"></div>
    </div>
    <div class="dp-grid">
      <div class="panel dp-verdict">
        <div class="panel-head"><span class="glyph">☊</span> DIAGNOSIS <span class="hint">causes, largest first</span></div>
        <div class="dp-say" id="dp-say">Reading sensors…</div>
        <ol class="dp-causes" id="dp-causes"></ol>
        <div class="dp-who" id="dp-who"></div>
      </div>
      <div class="panel dp-heat">
        <div class="panel-head"><span class="glyph">♨</span> THERMAL VIEW <span class="hint" title="Measured: CPU and GPU temperature, power and fan speed. Simulated from those: heat spread across the board and pipes, and the air leaving the vents (shown slower than real). Assumes 25°C room air. Layout is a schematic.">measured temperatures, simulated heat and airflow</span></div>
        <div class="dp-cv"><div id="dp-heat-c"></div></div>
        <div class="dp-noise"><em>FAN SPEED</em><b id="dp-noise-word">--</b><div class="dp-nbar"><i id="dp-noise-bar"></i></div><span id="dp-split"></span></div>
      </div>
      <div class="panel dp-gpu">
        <div class="panel-head"><span class="glyph">▣</span> GRAPHICS ENGINES <span class="hint" id="dp-gpu-hint">load of each graphics engine</span></div>
        <div class="dp-gpu-top"><div class="dp-ringcol"><div class="dp-cv dp-rings"><canvas id="dp-gpu-c"></canvas></div><div class="dp-ringleg" id="dp-ring-leg"></div></div><div class="dp-facts" id="dp-gpu-facts"></div></div>
        <div class="dp-table" id="dp-gpu-apps"></div>
      </div>
      <div class="panel dp-ram">
        <div class="panel-head"><span class="glyph">▦</span> MEMORY ALLOCATION <span class="hint" id="dp-ram-hint">each square is a fixed amount of RAM</span></div>
        <div class="dp-cv dp-map"><canvas id="dp-ram-c"></canvas><div class="dp-tip" id="dp-ram-tip" hidden></div></div>
        <div class="dp-legend" id="dp-ram-legend"></div>
        <div class="dp-sticks" id="dp-sticks"></div>
        <div class="dp-facts dp-facts-wide" id="dp-ram-facts"></div>
        <div class="dp-table" id="dp-ram-apps"></div>
      </div>
      <div class="panel dp-cpu">
        <div class="panel-head"><span class="glyph">✺</span> PROCESSOR THREADS <span class="hint" id="dp-cpu-hint">--</span></div>
        <div class="dp-cv dp-cores"><canvas id="dp-cpu-c"></canvas></div>
        <div class="dp-facts dp-facts-wide" id="dp-cpu-facts"></div>
        <div class="dp-table" id="dp-cpu-apps"></div>
      </div>
      <div class="panel dp-disk">
        <div class="panel-head"><span class="glyph">⛁</span> STORAGE ACTIVITY <span class="hint">read and write load by app</span></div>
        <div id="dp-disks"></div>
        <div class="dp-table" id="dp-io-apps"></div>
        <div class="dp-note" id="dp-io-note">Windows counts disk and network traffic together per app, so this list covers both. A split by drive is not available.</div>
      </div>
      <div class="panel dp-log">
        <div class="panel-head"><span class="glyph">⌁</span> EVENT LOG <span class="hint">newest first · last 30 min</span></div>
        <div class="dp-logl" id="dp-log"><div class="dim">No events recorded yet.</div></div>
      </div>
    </div>
    <div class="dp-ticker"><span id="dp-ticker">DEEP SCAN // starting sensors…</span></div>`;
  view.appendChild(sec);
  const heatBox = $('#dp-heat-c', sec);
  if (SOLO) document.body.classList.add('deep-solo');
  // always the last thing on OPERATIONS: add-ons that add their own panels later (FILE ROUTER, SENSES) go above it
  // (only while it sits directly on the page: the widget board may have moved it into a box)
  try { new MutationObserver(() => { if (sec.parentElement === view && view.lastElementChild !== sec) view.appendChild(sec); }).observe(view, { childList: true }); } catch {}

  // ---------------- settings (per window, saved) ----------------
  const ls = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  let rate = Number(ls.get('hs-deep-rate', '4')) || 4;
  // the second screen (usually next to a game) and LITE start on LOW
  let anim = ls.get(SOLO ? 'hs-deep-anim-solo' : 'hs-deep-anim', SOLO || document.body.classList.contains('lite') ? 'low' : 'full');
  const mark = (id, v) => sec.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
  mark('dp-rate', rate); mark('dp-anim', anim);
  $('#dp-rate', sec).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; rate = Number(b.dataset.v); ls.set('hs-deep-rate', rate); mark('dp-rate', rate); });
  $('#dp-anim', sec).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; anim = b.dataset.v; ls.set(SOLO ? 'hs-deep-anim-solo' : 'hs-deep-anim', anim); mark('dp-anim', anim); heat?.mode(anim); kick(); });
  $('#dp-pop', sec).addEventListener('click', async () => {
    try { await call('deepOpen'); } catch (e) { window.toast?.(`COULDN'T OPEN A WINDOW: ${e.message}`, true); }
  });
  if (SOLO) $('#dp-pop', sec).hidden = true;
  // OPERATIONS: each panel gets a small link that opens the own window straight at that area
  if (!SOLO) for (const [sel, a, label] of [['.dp-heat', 'cooling', 'cooling'], ['.dp-gpu', 'gpu', 'graphics'], ['.dp-ram', 'memory', 'memory'], ['.dp-cpu', 'cpu', 'processor'], ['.dp-disk', 'drives', 'storage']]) {
    const h = $(`${sel} .panel-head`, sec); if (!h) continue;
    const b = document.createElement('button'); b.className = 'dp-open'; b.textContent = '↗ OWN WINDOW'; b.title = `Open the ${label} detail view in the DEEP SCAN window`;
    b.addEventListener('click', () => call('deepOpen', a).catch((e) => window.toast?.(`COULDN'T OPEN A WINDOW: ${e.message}`, true)));
    h.append(b);
  }
  // thread "Routing map" provides window.hsRouteMap.open(); the button only shows when it exists
  const routeBtn = $('#dp-route', sec);
  routeBtn.addEventListener('click', () => { try { window.hsRouteMap?.open(); } catch (e) { window.toast?.(`COULDN'T OPEN THE ROUTING MAP: ${e.message}`, true); } });
  const routeCheck = () => { routeBtn.hidden = SOLO || typeof window.hsRouteMap?.open !== 'function'; };
  routeCheck(); setTimeout(routeCheck, 1500); setTimeout(routeCheck, 6000);

  // ---------------- state ----------------
  const S = { tele: null, deep: null, prevDeep: null, perf: null, facts: null, hist: [], log: [], lastHistT: 0, fed: false, phase: 0 };
  let inView = SOLO;
  const visible = () => !document.hidden && (SOLO || (HS.view === 'nexus' && inView));
  try {
    new IntersectionObserver((es) => { inView = es.some((e) => e.isIntersecting); if (visible()) { pull(); kick(); } }, { root: null, threshold: 0 }).observe(sec);
  } catch { inView = true; }

  hs.on('telemetry', (t) => {
    if (S.fed) return;
    S.tele = t;
    const now = Date.now();
    if (now - S.lastHistT >= 1000) {
      S.lastHistT = now;
      S.hist.push({ t: now, ct: t.cpu?.temp, gt: t.gpuTemp, cw: t.cpu?.power, gw: t.gpu?.power, cf: t.cpu?.fanRpm, gf: t.gpuFanRpm, gu: t.gpu?.util, cu: t.cpu?.util });
      if (S.hist.length > 1800) S.hist.shift();
    }
  });

  // ---------------- polling (only while it can be seen) ----------------
  let busy = false, lastPull = 0;
  async function pull(force) {
    if (S.fed || busy || (!force && !visible())) return;
    busy = true;
    try {
      const [d, p] = await Promise.all([call('deepScan').catch(() => null), call('perf').catch(() => null)]);
      if (p) S.perf = p;
      if (d?.ok) { S.prevDeep = S.deep; S.deep = d; pulls++; if (SOLO) sampleHist(); }
      // a failed read tries again in a second instead of waiting a whole interval
      lastPull = d?.ok ? Date.now() : Date.now() - rate * 1000 + 1500;
      if (!S.facts) call('deepStatic').then((f) => { if (f?.ok) { S.facts = f; renderStatic(); renderAll(); } }).catch(() => {});
      renderAll();
    } finally { busy = false; }
  }
  setInterval(() => { if (visible() && Date.now() - lastPull >= rate * 1000 - 150) pull(); }, 500);
  // the verdict follows telemetry (about once a second) between the slower deep reads
  setInterval(() => { if (visible() && (S.tele || S.fed)) { renderVerdict(); renderFans(); } }, 1000);

  // ---------------- shared numbers ----------------
  const tel = () => S.tele || {};
  const procList = () => (S.fed && S.procs) || HS.data.procs || [];
  // the current reading in the shape deepscan-data.js wants
  const R = () => ({ tele: S.tele, deep: S.deep, perf: S.perf, facts: S.facts, procs: procList(), hist: S.hist, get who() { return window.hsFanWho?.(); } }); // (who is only asked for when the diagnosis needs it)
  const groupBy = DD.groupBy;
  const adapters = () => DD.adapters(R());
  const gpuApps = () => DD.gpuApps(R());
  const ramSplit = () => DD.ramSplit(R());

  // ---------------- the "why" engine (deepscan-data.js) ----------------
  let topHeld = '';
  function causes() { const l = DD.causes(R(), topHeld); topHeld = l[0]?.t || ''; return l; }
  const state = () => DD.state(R());

  // ---------------- renderers ----------------
  let lastVerdictKey = '', lastVk = '';
  function glow() {
    for (const el of [$('.dp-verdict', sec), $('#dp-say', sec)]) { el.classList.remove('dp-glow'); void el.offsetWidth; el.classList.add('dp-glow'); }
  }
  function renderVerdict() {
    const st = state(), list = causes(), t = tel();
    const pill = $('#dp-pill', sec);
    pill.dataset.s = st.k; pill.textContent = st.w;
    const rpm = Math.max(t.cpu?.fanRpm || 0, t.gpuFanRpm || 0);
    const fansKnown = t.cpu?.fanRpm != null || t.gpuFanRpm != null;
    const band = fansKnown ? fanBand(rpm)[0] : '';
    const fanSay = !fansKnown ? '' : band === 'OFF' ? '<b>Fans off.</b> ' : `<b>Fan speed ${band.toLowerCase()}.</b> `;
    let say;
    if (!S.tele && !S.fed) say = HS.core?.state === 'online' ? 'Waiting for the first sensor reading…' : 'Temperatures, watts and fan speeds come from HYPERSPACE\'s core, which isn\'t running yet. RAM, graphics engines and the processor below still work.';
    else if (!list.length || st.k === 'calm') say = `${fanSay}No significant load: processor ${r0(t.cpu?.power)} W, graphics card ${r0(t.gpu?.power)} W. Fan speed rises with chip temperature.`;
    else say = `${fanSay}Main cause: <b>${esc(lc(list[0].t))}</b>.`;
    if (t.cpu?.temp == null && S.tele && HS.core?.state === 'online' && !HS.core.elevated) say += ' <span class="dim">(CPU temperature and fan speed need HYPERSPACE as admin: HYPERCORE drawer above.)</span>';
    $('#dp-say', sec).innerHTML = say;
    // the verdict changed (state, fan band or main cause): glow, then fade over 2 s so it can be read
    const vk = `${st.k}|${band}|${list[0]?.t || ''}`;
    if (lastVk && vk !== lastVk) glow();
    lastVk = vk;
    const shown = list.slice(0, 5);
    const title = (c) => `${esc(c.t)}${c.likely ? ' <span class="dp-likely" title="Worked out from the readings, not measured directly">likely</span>' : ''}`;
    const evs = (c) => c.ev.filter(Boolean).map((e) => `<i>${esc(e)}</i>`).join('');
    // the slide-in only plays when a reason appears or goes; a reshuffle of the same reasons just updates in place
    const key = shown.map((c) => c.t).sort().join('|');
    const box = $('#dp-causes', sec);
    if (key !== lastVerdictKey) { box.innerHTML = shown.map((c, i) => `<li data-k="${c.k}" style="--i:${i}"><b>${title(c)}</b><span>${esc(c.why)}</span><div class="dp-ev">${evs(c)}</div></li>`).join(''); lastVerdictKey = key; }
    else box.querySelectorAll('li').forEach((li, i) => { const c = shown[i]; if (!c) return; li.dataset.k = c.k; li.querySelector('b').innerHTML = title(c); li.querySelector('span').textContent = c.why; li.querySelector('.dp-ev').innerHTML = evs(c); });
    const who = window.hsFanWho?.();
    $('#dp-who', sec).innerHTML = who && who.k !== 'wait' ? `<em>FAN CONTROL</em><b>${esc(who.who)}</b>` : '';
    logChanges(list);
  }

  function renderFans() {
    heatUp();
    const t = tel(), rpm = Math.max(t.cpu?.fanRpm || 0, t.gpuFanRpm || 0);
    const known = t.cpu?.fanRpm != null || t.gpuFanRpm != null;
    const [w, d] = known ? fanBand(rpm) : ['UNKNOWN', 'fan speeds need the HYPERSPACE core running as admin'];
    $('#dp-noise-word', sec).textContent = w;
    $('#dp-noise-word', sec).title = d;
    $('#dp-noise-bar', sec).style.width = `${clamp(rpm / FAN_MAX * 100, 0, 100)}%`;
    const cw = t.cpu?.power || 0, gw = t.gpu?.power || 0, sum = cw + gw;
    $('#dp-split', sec).innerHTML = sum > 0 ? `POWER <b class="c">CPU ${r0(cw)} W</b><span class="dp-sbar"><i style="width:${(cw / sum * 100).toFixed(1)}%"></i></span><b class="g">GPU ${r0(gw)} W</b>` : '';
  }

  function table(el, head, rows, empty) {
    el.innerHTML = rows.length ? `<div class="dt-row dt-h">${head.map((h) => `<span title="${esc(h[1] || '')}">${esc(h[0])}</span>`).join('')}</div>${rows.join('')}` : `<div class="dim dt-empty">${esc(empty)}</div>`;
  }
  const bar = (pct, cls = '') => `<span class="dt-bar ${cls}"><i style="width:${clamp(pct, 0, 100).toFixed(1)}%"></i></span>`;

  // the apps behind each ring: name, the engine it leans on most and how hard (real per-app engine load)
  function ringApps(a) {
    const best = new Map();
    for (const k of RING_ORDER) for (const ap of appsOn(a.kind, k, 4)) { const b = best.get(ap.name); if (!b || ap.v > b.v) best.set(ap.name, { ...ap, k }); }
    const l = [...best.values()].sort((x, y) => y.v - x.v).slice(0, 4);
    return l.length ? `<div class="dp-lapps"><em>APPS</em>${l.map((p) => `<span><i style="background:${ENGC[p.k]}"></i>${esc(p.name)} <b>${r0(p.v)}%</b></span>`).join('')}</div>` : '';
  }
  function renderGpu() {
    const ads = adapters(), t = tel(), g = t.gpu || {};
    const card = ads.find((a) => a.kind === 'card'), igp = ads.find((a) => a.kind === 'igpu');
    const f = [];
    const fact = (k, v, tip) => f.push(`<div title="${esc(tip || '')}"><em>${esc(k)}</em><b>${v}</b></div>`);
    if (card) fact('CARD', esc(card.label.replace(/ Laptop GPU/i, '')), 'The graphics card with its own memory (matched by memory use)');
    fact('POWER', g.power != null ? `${r0(g.power)} / ${r0(g.powerLimit) || '?'} W` : '--', 'Watts the card pulls now / the most it is allowed');
    fact('TEMP', t.gpuTemp != null ? `${t.gpuTemp}°C` : '--', 'Throttling begins at about 87°C');
    fact('CORE', g.clock ? `${r0(g.clock)} MHz` : '--', 'Current graphics clock speed');
    fact('MEMORY', g.memClock ? `${r0(g.memClock)} MHz` : '--', 'Speed of the card\'s own memory');
    fact('STATE', g.pstate != null ? `P${g.pstate} ${g.pstate === 0 ? '· full power' : g.pstate >= 8 ? '· idle' : '· intermediate'}` : '--', 'Performance state: P0 = maximum, P8 = idle');
    const bytes = (v) => v == null ? null : v > 1e7 ? v : v * MB; // the core reports bytes; older cores MB
    const vram = card?.ded ?? bytes(g.memUsed);
    const vtot = bytes(g.memTotal) || (S.facts?.gpus || []).find((x) => x.name === card?.label)?.ram;
    fact('VRAM', vram != null ? `${fmtB(vram)}${vtot ? ` / ${fmtB(vtot)}` : ''}` : '--', 'The card\'s own memory: textures, frames, models');
    if (igp) fact('BUILT-IN', `${esc(igp.label.replace(/\(R\)|\(TM\)/g, ''))} · ${r0(igp.busy)}%`, 'The graphics built into the processor: desktop, browser, video');
    fact('SHARED', fmtB((card?.shared || 0) + (igp?.shared || 0)), 'System RAM used by the graphics (slower than VRAM)');
    if (g.throttle?.length) fact('LIMITED BY', esc(g.throttle.join(', ')), 'Active throttle reasons');
    $('#dp-gpu-facts', sec).innerHTML = f.join('');
    // ring legend: outer ring first, one row per chip
    $('#dp-ring-leg', sec).innerHTML = ads.filter((a) => a.kind !== 'other').slice(0, 2).map((a) => {
      const eng = {};
      for (const [k, v] of Object.entries(a.eng || {})) { const t = engType(k); eng[t] = Math.max(eng[t] || 0, v); }
      return `<div><em>${a.kind === 'card' ? 'CARD' : 'BUILT-IN'}</em>${RING_ORDER.filter((k) => k in eng).map((k) => `<span title="${esc(ENGINE[k][1])}"><i style="background:${ENGC[k]}"></i>${esc(engName(k))} <b>${r0(eng[k])}%</b></span>`).join('')}</div>${ringApps(a)}`;
    }).join('');

    const apps = gpuApps().slice(0, 10);
    table($('#dp-gpu-apps', sec), [['APP', ''], ['ON', 'Which graphics chip'], ['ENGINES', 'What part of the chip it uses'], ['VRAM', 'Graphics memory it holds'], ['SHARED', 'System RAM used for graphics']],
      apps.map((a) => {
        const engs = Object.entries(a.eng).filter(([, v]) => v >= 0.5).sort((x, y) => y[1] - x[1]).map(([k, v]) => `<i class="dp-eng" data-e="${esc(k)}" title="${esc((ENGINE[k] || ['', ''])[1])}">${esc(engName(k))} ${r0(v)}%</i>`).join('') || '<i class="dim">holding memory only</i>';
        const on = a.kinds.has('card') && a.kinds.has('igpu') ? 'BOTH' : a.kinds.has('card') ? 'CARD' : a.kinds.has('igpu') ? 'BUILT-IN' : '--';
        return `<div class="dt-row"><span title="${esc(what(a.name))}"><b>${esc(a.name)}</b>${a.n > 1 ? ` <em>×${a.n}</em>` : ''}${what(a.name) ? `<small>${esc(what(a.name))}</small>` : ''}</span><span>${on}</span><span class="dp-engs">${engs}</span><span>${fmtB(a.ded)}</span><span>${fmtB(a.shared)}</span></div>`;
      }), S.deep ? 'Nothing is using the graphics right now.' : 'measuring…');
    $('#dp-gpu-hint', sec).textContent = S.deep?.first ? 'measuring (needs two readings)…' : 'load of each graphics engine';
  }

  const RAMC = ['#00ff6e', '#1de9b6', '#c6ff00', '#64ffda', '#00e5ff', '#b2ff59'];
  let ramCells = [];
  function renderRam() {
    const rs = ramSplit(), m = S.deep?.mem, f = S.facts;
    if (!rs) { $('#dp-ram-facts', sec).innerHTML = '<div class="dim">measuring…</div>'; return; }
    const parts = [
      ...rs.top.map((a, i) => ({ k: `app${i}`, name: a.name, size: a.size, c: RAMC[i], tip: `${a.name}: RAM only this app uses (private working set)${what(a.name) ? ` · ${what(a.name)}` : ''}` })),
      { k: 'rest', name: 'Windows + other apps', size: rs.rest, c: '#0b9b4a', tip: 'Everything else in use: smaller apps, services, shared libraries' },
      { k: 'kern', name: 'Kernel + drivers', size: rs.kernel, c: '#7c4dff', tip: 'Windows\' own memory that can never be paged out (non-paged pool + drivers)' },
      { k: 'comp', name: 'Compressed', size: rs.compressed, c: '#40c4ff', tip: 'Idle memory Windows compressed instead of writing it to the SSD' },
      { k: 'mod', name: 'Modified', size: rs.modified, c: '#ffc400', tip: 'Changed data waiting to be saved to the page file before it can be reused' },
      { k: 'stby', name: 'Standby cache', size: rs.standby, c: '#0d5c46', tip: 'Recently used files kept ready. Counts as available: released immediately when an app needs it' },
      { k: 'free', name: 'Free', size: rs.free, c: '#06210f', tip: 'Completely empty, zeroed and ready' },
      { k: 'hw', name: 'Hardware reserved', size: rs.reserved, c: '#ff2d55', tip: 'Set aside for the built-in graphics and firmware: Windows can\'t use it' },
    ].filter((p) => p.size > 0);
    // cell size: about 300-420 squares on the map
    const step = [32, 64, 128, 256].map((x) => x * MB).find((s) => rs.installed / s <= (SOLO ? 260 : 420)) || 256 * MB;
    const cells = [];
    for (const p of parts) { const n = Math.max(p.size > step / 3 ? 1 : 0, Math.round(p.size / step)); for (let i = 0; i < n; i++) cells.push(p); }
    ramCells = cells;
    $('#dp-ram-hint', sec).textContent = `each square = ${fmtB(step)} · ${fmtB(rs.installed)} installed`;
    sec.querySelectorAll('.dp-stick').forEach((el) => el.style.setProperty('--act', clamp(rs.inUse / rs.total, 0.05, 1).toFixed(2)));
    $('#dp-ram-legend', sec).innerHTML = parts.map((p) => `<span title="${esc(p.tip)}"><i style="background:${p.c}"></i>${esc(p.name)} <b>${fmtB(p.size)}</b></span>`).join('');
    const cp = m.commitLimit ? (m.committed / m.commitLimit) * 100 : 0;
    const pf = (S.deep.pagefile || [])[0], pfs = (f?.pagefiles || [])[0];
    const facts = [
      ['IN USE', `${fmtB(rs.inUse)} · ${r0(rs.inUse / rs.total * 100)}%`, 'Task Manager\'s "In use"'],
      ['AVAILABLE', fmtB(rs.avail), 'Free + standby cache: what new apps can have right away'],
      ['COMMITTED', `${fmtB(m.committed)} / ${fmtB(m.commitLimit)}<span class="dt-bar ${cp > 85 ? 'hot' : ''}"><i style="width:${cp.toFixed(1)}%"></i></span>`, 'Memory reserved by apps (RAM + page file). At the limit, apps fail to allocate memory'],
      ['PAGE FILE', pfs && pf?.pct != null ? `${fmtN(pfs.sizeMb * pf.pct / 100)} MB used of ${fmtN(pfs.sizeMb)} MB · ${pf.pct.toFixed(1)}%` : pfs ? `${fmtN(pfs.sizeMb)} MB` : '--', 'SSD space for memory that is not in active use (used now, of its current size)'],
      ['HARD FAULTS', `${fmtN(m.hardFaults)}/s`, 'Times per second Windows had to fetch memory back from the SSD. Above a few hundred = RAM is too full'],
      ['SOFT FAULTS', `${fmtN(m.faults)}/s`, 'Memory found somewhere else in RAM: low cost and normal'],
      ['CACHE LIFE', m.standbyLife ? `${fmtN(m.standbyLife / 60)} min` : '--', 'How long cached files stay in standby before being discarded. Short = memory pressure'],
      ['PAGED POOL', fmtB(m.pagedPool), 'Windows\' own memory that can be moved to the SSD'],
      ['NON-PAGED', fmtB(m.nonPagedPool), 'Windows + driver memory that must stay in RAM. Steady growth over hours suggests a driver memory leak'],
      ['HANDLES', fmtN(S.deep.handles), 'Open files, keys and objects across all apps'],
    ];
    $('#dp-ram-facts', sec).innerHTML = facts.map(([k, v, tip]) => `<div title="${esc(tip)}"><em>${k}</em><b>${v}</b></div>`).join('');
    const max = rs.apps[0]?.ws || 1;
    table($('#dp-ram-apps', sec), [['APP', ''], ['PRIVATE', 'RAM only this app uses (what Task Manager shows)'], ['SHARED', 'RAM it shares with other apps (libraries, fonts)'], ['COMMITTED', 'Memory reserved for it, including what sits in the page file'], ['FAULTS/S', 'Page faults per second'], ['THREADS', 'Threads in this app']],
      rs.apps.slice(0, 14).map((a) => `<div class="dt-row"><span title="${esc(what(a.name))}"><b>${esc(a.name)}</b>${a.n > 1 ? ` <em>×${a.n}</em>` : ''}${what(a.name) ? `<small>${esc(what(a.name))}</small>` : ''}</span><span>${fmtB(a.priv)}${bar(a.priv / max * 100)}</span><span>${fmtB(Math.max(0, a.ws - a.priv))}</span><span>${fmtB(a.commit)}</span><span>${fmtN(a.faults)}</span><span>${fmtN(a.th)}</span></div>`), 'measuring…');
  }


  // ---- RAM stick drawn like the real module (maker + part number come from the laptop's own scan) ----
  // Known makers get their look (PCB colour, label sticker, chip brand, heat spreader); anything else gets a clean generic SO-DIMM.
  // What each maker's modules look like is partly inferred from the spec (rank/chip count), not from a photo of that exact part.
  const STICK_LOOKS = [
    { re: /crucial|micron|^ct\d/i, pcb: '#1b6a38', label: '#e9eef0', ink: '#1a1f22', word: 'crucial', accent: '#e8641b', chip: 'MICRON' },
    { re: /a-?data|^ao1|xpg/i, pcb: '#1d6a3a', label: '#f2f4f5', ink: '#0b2a6b', word: 'ADATA', accent: '#d41f2a', chip: '' },
    { re: /samsung|^m4\d\d/i, pcb: '#1a6636', label: '#f2f4f5', ink: '#11308a', word: 'SAMSUNG', accent: '#11308a', chip: 'SAMSUNG' },
    { re: /hynix|^hma|^hmc/i, pcb: '#1b6a38', label: '#f2f4f5', ink: '#c8102e', word: 'SK hynix', accent: '#c8102e', chip: 'SK hynix' },
    { re: /kingston|^kv|^kf|^hx/i, pcb: '#1b3a2a', label: '#15191c', ink: '#e8e8e8', word: 'Kingston', accent: '#d41f2a', chip: '' },
    { re: /corsair|^cm[sw]x/i, pcb: '#0e1112', label: '#f5c400', ink: '#0e1112', word: 'CORSAIR', accent: '#f5c400', chip: '', spreader: '#262b2e' },
    { re: /g\.?skill|^f4-/i, pcb: '#0e1112', label: '#c8102e', ink: '#ffffff', word: 'G.SKILL', accent: '#c8102e', chip: '', spreader: '#2a2d30' },
    { re: /patriot|^psd/i, pcb: '#1b6a38', label: '#f2f4f5', ink: '#c8102e', word: 'Patriot', accent: '#c8102e', chip: '' },
    { re: /team|^ted|^tf/i, pcb: '#1b6a38', label: '#f2f4f5', ink: '#d41f2a', word: 'TEAMGROUP', accent: '#d41f2a', chip: '' },
  ];
  const GENERIC_LOOK = { pcb: '#1b6a38', label: '#e9eef0', ink: '#1a1f22', word: '', accent: '#7ee8a8', chip: '' };
  function stickSvg(s, i, TYPE) {
    const hay = `${s.maker || ''} ${s.part || ''}`;
    const L = STICK_LOOKS.find((l) => l.re.test(hay)) || GENERIC_LOOK;
    const gb = Math.round((s.size || 0) / GB), speed = s.conf || s.speed || 0;
    // one rank of x8 chips needs 8 for 16 GB and up; an 8 GB single-rank stick of x16 chips has 4
    const n = gb >= 16 ? 8 : 4;
    const cw = n === 8 ? 29 : 34, gap = n === 8 ? 4 : 10, span = n * cw + (n - 1) * gap, x0 = n === 8 ? 24 : 288 - span;
    const id = `st${i}`;
    let chips = '';
    for (let k = 0; k < n; k++) {
      const cx = x0 + k * (cw + gap);
      chips += `<g><rect x="${cx}" y="16" width="${cw}" height="46" rx="2" fill="#14171a" stroke="#2c3338" stroke-width=".8"/><rect class="act" x="${cx}" y="16" width="${cw}" height="46" rx="2" fill="#00ff6e" style="animation-delay:${(k % 4) * 0.45}s"/><rect x="${cx + 3}" y="19" width="${cw - 6}" height="1.2" fill="#ffffff" opacity=".12"/>${L.chip ? `<text x="${cx + cw / 2}" y="44" font-size="4.4" fill="#b8bfc4" opacity=".75" text-anchor="middle" font-family="monospace">${esc(L.chip)}</text>` : ''}<rect x="${cx + 5}" y="50" width="${cw - 10}" height="1" fill="#b8bfc4" opacity=".25"/><rect x="${cx + 5}" y="53" width="${(cw - 10) * 0.6}" height="1" fill="#b8bfc4" opacity=".2"/></g>`;
    }
    const spread = L.spreader ? `<rect x="10" y="10" width="280" height="64" rx="5" fill="url(#${id}h)" stroke="#555d63" stroke-width=".8"/><path d="M18 24H282M18 34H282M18 44H282" stroke="#fff" opacity=".07"/><text x="150" y="48" text-anchor="middle" font-size="15" font-weight="700" letter-spacing="3" fill="${L.accent}" font-family="sans-serif">${esc(L.word)}</text>` : '';
    // gold contacts with the DDR4 key notch (a little left of centre) and the two clip cut-outs at the short ends
    let pins = '';
    for (let px = 8; px < 292; px += 2.2) { if (px > 100 && px < 108) continue; pins += `<rect x="${px.toFixed(1)}" y="117" width="1.3" height="12" fill="url(#${id}g)"/>`; }
    const label = L.spreader ? '' : `<rect x="20" y="70" width="260" height="38" rx="2.5" fill="${L.label}"/><rect x="20" y="70" width="5" height="38" rx="1" fill="${L.accent}"/><text x="32" y="83" font-size="10.5" font-weight="700" fill="${L.ink}" font-family="sans-serif" letter-spacing=".5">${esc(L.word || s.maker || 'MEMORY')}</text><text x="32" y="94" font-size="7.4" fill="#2a3036" font-family="monospace">${esc((s.part || '').slice(0, 24))}</text><text x="32" y="103.5" font-size="6.2" fill="#4a535a" font-family="monospace">${gb}GB · ${speed ? `PC4-${speed * 8} ` : ''}${TYPE[s.type] || 'DDR4'}-${speed || ''}</text><g fill="#222" opacity=".85">${Array.from({ length: 22 }, (_, b) => `<rect x="${222 + b * 2.4}" y="76" width="${b % 3 ? 1.2 : 0.7}" height="14"/>`).join('')}</g>`;
    return `<svg class="dp-pcb" viewBox="0 0 300 134" role="img" aria-label="${esc(`${s.maker || ''} ${s.part || ''} memory module`)}">
      <defs><linearGradient id="${id}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${L.pcb}"/><stop offset="1" stop-color="${L.pcb}" stop-opacity=".78"/></linearGradient>
      <linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2d675"/><stop offset=".6" stop-color="#c9a227"/><stop offset="1" stop-color="#8a6a12"/></linearGradient>
      <linearGradient id="${id}h" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${L.spreader || '#333'}"/><stop offset=".5" stop-color="#3b4247"/><stop offset="1" stop-color="${L.spreader || '#333'}"/></linearGradient></defs>
      <path d="M6 2H294Q298 2 298 6V124H2V6Q2 2 6 2Z" fill="url(#${id}p)" stroke="#000" stroke-opacity=".5" stroke-width="1"/>
      <path d="M6 3H294" stroke="#fff" stroke-opacity=".18"/>
      <circle cx="2" cy="62" r="6" class="dp-cut"/><circle cx="298" cy="62" r="6" class="dp-cut"/>
      ${L.spreader ? '' : '<rect x="12" y="18" width="7" height="5" fill="#101417"/><rect x="12" y="27" width="3" height="2" fill="#c9c9c9" opacity=".6"/><rect x="16" y="27" width="3" height="2" fill="#c9c9c9" opacity=".6"/>'}
      ${chips}${spread}${label}${pins}
    </svg>`;
  }

  function renderStatic() {
    const f = S.facts;
    if (!f) return;
    const TYPE = { 20: 'DDR', 21: 'DDR2', 24: 'DDR3', 26: 'DDR4', 34: 'DDR5', 35: 'LPDDR5', 30: 'LPDDR4', 29: 'LPDDR3' };
    const sticks = f.sticks || [];
    const sizes = sticks.map((s) => s.size);
    const mixed = sticks.length === 2 && sizes[0] !== sizes[1];
    let chan = '';
    if (sticks.length >= 2) chan = mixed ? `Flex mode: the first ${fmtB(Math.min(...sizes) * 2)} run dual-channel (fast), the last ${fmtB(Math.abs(sizes[0] - sizes[1]))} single-channel` : 'Dual-channel: both modules are accessed in parallel for double the bandwidth';
    else if (sticks.length === 1) chan = 'Single-channel: a second matching stick would roughly double memory bandwidth (helps built-in graphics a lot)';
    $('#dp-sticks', sec).innerHTML = sticks.map((s, i) => `<div class="dp-stick" style="--i:${i}">${stickSvg(s, i, TYPE)}<b>${fmtB(s.size)} ${TYPE[s.type] || ''}-${s.conf || s.speed}</b><span>${esc(s.maker)} · ${esc(s.part)}</span><em>${esc(s.slot)}${s.volt ? ` · ${(s.volt / 1000).toFixed(2)} V` : ''}</em></div>`).join('')
      + (chan ? `<div class="dp-chan">${esc(chan)}${f.slots ? ` · ${sticks.length} of ${f.slots} slots used` : ''}${f.maxRam ? ` · board takes up to ${fmtB(f.maxRam)}` : ''}</div>` : '');
  }

  function renderCpu() {
    const p = S.perf, x = S.deep?.cpu, sy = S.deep?.sys, t = tel(), fc = S.facts?.cpu;
    $('#dp-cpu-hint', sec).textContent = fc ? `${fc.name.replace(/\(R\)|\(TM\)|CPU|\d+th Gen/gi, '').replace(/\s+/g, ' ').trim()} · ${fc.cores} cores · ${fc.threads} threads` : (p ? `${p.cores?.length || '?'} threads` : '--');
    const ghz = x?.freq && x.perfPct ? (x.freq * x.perfPct / 100 / 1000) : null;
    const facts = [
      ['SPEED NOW', ghz ? `${ghz.toFixed(2)} GHz${x.perfPct > 100 ? ' · TURBO' : ''}` : '--', 'Actual clock right now (base clock × performance %). Above base = turbo boost'],
      ['POWER', t.cpu?.power != null ? `${r0(t.cpu.power)} W` : '--', 'Watts the processor pulls: all of it ends up as heat'],
      ['TEMP', t.cpu?.temp != null ? `${t.cpu.temp}°C` : '--', 'Up to ~95°C is allowed for this chip; 100°C is its hard limit'],
      ['QUEUE', sy?.queue != null ? `${r0(sy.queue)} threads` : '--', 'Threads waiting for a free core. Over ~2 per core = the processor is overloaded'],
      ['SWITCHES', sy?.ctx != null ? `${fmtN(sy.ctx)}/s` : '--', 'How often a core swaps from one task to another'],
      ['SYSTEM CALLS', sy?.syscalls != null ? `${fmtN(sy.syscalls)}/s` : '--', 'Requests apps make to Windows every second'],
      ['INTERRUPTS', x?.intrPerSec != null ? `${fmtN(x.intrPerSec)}/s` : '--', 'Hardware requests for processor time (mouse, network, audio, USB)'],
      ['DRIVER TIME', x?.dpc != null ? `${(x.dpc + (x.intr || 0)).toFixed(1)}%` : '--', 'Time spent in drivers. Over ~5% can cause audio crackle or stutter (DPC latency)'],
      ['PROCESSES', fmtN(sy?.processes), 'Programs running, including background ones'],
      ['THREADS', fmtN(sy?.threads), 'Threads across all processes'],
      ['UPTIME', sy?.upSec ? `${Math.floor(sy.upSec / 86400)}d ${Math.floor(sy.upSec % 86400 / 3600)}h ${Math.floor(sy.upSec % 3600 / 60)}m` : '--', 'Since the last real restart (Fast Startup shutdowns don\'t count)'],
    ];
    $('#dp-cpu-facts', sec).innerHTML = facts.map(([k, v, tip]) => `<div title="${esc(tip)}"><em>${k}</em><b>${v}</b></div>`).join('');
    const top = DD.cpuApps(R()).slice(0, 8).map((a) => ({ ...a, mem: a.priv }));
    table($('#dp-cpu-apps', sec), [['APP', ''], ['CPU', 'Share of the whole processor'], ['RAM', 'Memory it uses']],
      top.map((a) => `<div class="dt-row"><span title="${esc(what(a.name))}"><b>${esc(a.name)}</b>${a.n > 1 ? ` <em>×${a.n}</em>` : ''}${what(a.name) ? `<small>${esc(what(a.name))}</small>` : ''}</span><span>${a.cpu.toFixed(1)}%${bar(a.cpu)}</span><span>${fmtB(a.mem)}</span></div>`), 'reading…');
  }

  function renderDisks() {
    const d = S.deep;
    if (!d?.disks) return;
    $('#dp-disks', sec).innerHTML = d.disks.map((k) => `<div class="dp-drive"><b>${esc(k.name.replace(/^\d+\s*/, '').toUpperCase() || k.name)}</b>${bar(d.first ? 0 : k.busy || 0, (k.busy || 0) > 80 ? 'hot' : '')}<span>${d.first ? 'measuring…' : `${r0(k.busy)}% busy · read ${fmtRate(k.read)} · write ${fmtRate(k.write)}${k.lat ? ` · ${(k.lat * 1000).toFixed(1)} ms per request` : ''}`}</span></div>`).join('');
    const io = groupBy(d.ioProcs, ['io']).sort((a, b) => b.io - a.io).slice(0, 6);
    table($('#dp-io-apps', sec), [['APP', ''], ['DISK + NETWORK', 'Bytes it reads and writes per second (files and network together)']],
      io.map((a) => `<div class="dt-row"><span title="${esc(what(a.name))}"><b>${esc(a.name)}</b>${what(a.name) ? `<small>${esc(what(a.name))}</small>` : ''}</span><span>${fmtRate(a.io)}</span></div>`), d.first ? 'measuring…' : 'No significant disk activity.');
  }

  // ---------------- WHAT CHANGED log ----------------
  const seenLog = { causes: '', rpm: null, rpmT: 0, gpuApp: '', ramHi: false, hot: false, thr: '' };
  function addLog(kind, text) {
    S.log.unshift({ t: Date.now(), kind, text });
    S.log = S.log.filter((l) => Date.now() - l.t < 30 * 60e3).slice(0, 80);
    const el = $('#dp-log', sec);
    el.innerHTML = S.log.slice(0, 40).map((l, i) => `<div class="dp-le${i === 0 ? ' new' : ''}" data-k="${l.kind}"><time>${hm(l.t)}</time><span>${esc(l.text)}</span></div>`).join('');
  }
  function logChanges(list) {
    const t = tel(), now = Date.now();
    const rpm = Math.max(t.cpu?.fanRpm || 0, t.gpuFanRpm || 0);
    if (seenLog.rpm == null) { seenLog.rpm = rpm; seenLog.rpmT = now; }
    else if (Math.abs(rpm - seenLog.rpm) >= 1200) {
      const up = rpm > seenLog.rpm;
      addLog('fan', `Fan speed ${up ? 'increased' : 'decreased'} ${fmtN(seenLog.rpm)} → ${fmtN(rpm)} rpm${up && list[0] ? ` · ${lc(list[0].t)}` : ''} (CPU ${r0(t.cpu?.temp)}°C · GPU ${r0(t.gpuTemp)}°C)`);
      seenLog.rpm = rpm; seenLog.rpmT = now;
    }
    const top = list[0]?.t || '';
    if (top && top !== seenLog.causes && list[0].s >= 15) addLog(list[0].k, `Main cause: ${lc(top)}`);
    seenLog.causes = top;
    const ga = gpuApps().filter((a) => a.card3d >= 20).sort((a, b) => b.card3d - a.card3d)[0];
    const gname = ga?.name || '';
    if (gname && gname !== seenLog.gpuApp) addLog('gpu', `${gname} is now the main graphics card load (${r0(ga.card3d)}% 3D)`);
    if (gname || (S.deep && !S.deep.first)) seenLog.gpuApp = gname;
    const hot = (t.cpu?.temp || 0) >= 90 || (t.gpuTemp || 0) >= 85;
    if (hot !== seenLog.hot) { addLog('hot', hot ? `High temperature: CPU ${r0(t.cpu?.temp)}°C · GPU ${r0(t.gpuTemp)}°C` : 'Temperatures back to normal range'); seenLog.hot = hot; }
    const thr = (t.gpu?.throttle || []).join(', ');
    if (thr !== seenLog.thr) { if (thr) addLog('hot', `Graphics card throttling (${thr})`); else if (seenLog.thr) addLog('gpu', 'Graphics card no longer throttling'); seenLog.thr = thr; }
    const rs = ramSplit();
    if (rs) { const hi = rs.inUse / rs.total >= 0.85; if (hi !== seenLog.ramHi) { addLog('ram', hi ? `RAM passed 85% (${rs.apps[0]?.name || '?'} is the biggest at ${fmtB(rs.apps[0]?.priv)})` : 'RAM back under 85%'); seenLog.ramHi = hi; } }
  }

  // ---------------- ticker: one reading at a time ----------------
  let tickN = 0;
  function tickerLine() {
    const d = S.deep, f = S.facts, t = tel(), p = S.perf;
    const L = [];
    if (d?.sys?.ctx) L.push(`context switches: ${fmtN(d.sys.ctx)} per second`);
    if (d?.sys?.syscalls) L.push(`system calls: ${fmtN(d.sys.syscalls)} per second`);
    if (d?.compressed) L.push(`compressed memory: ${fmtB(d.compressed)}`);
    if (d?.mem?.standbyNormal) L.push(`${fmtB((d.mem.standbyNormal || 0) + (d.mem.standbyReserve || 0) + (d.mem.standbyCore || 0))} of recently used files cached in RAM`);
    if (f?.sticks?.length) L.push(`memory modules: ${f.sticks.map((s) => `${fmtB(s.size)} ${s.maker.split(' ')[0]}`).join(' + ')} at ${f.sticks[0].conf || f.sticks[0].speed} MT/s`);
    if (t.cpu?.fanRpm) L.push(`CPU fan: ${fmtN(t.cpu.fanRpm / 60)} revolutions per second`);
    if (t.gpu?.power && t.cpu?.power) L.push(`combined CPU and GPU power: ${r0(t.gpu.power + t.cpu.power)} W`);
    if (d?.sys?.threads) L.push(`${fmtN(d.sys.threads)} threads across ${fmtN(d.sys.processes)} processes on ${p?.cores?.length || '?'} hardware threads`);
    if (d?.handles) L.push(`${fmtN(d.handles)} open handles: files, registry keys, events, windows`);
    if (d?.cpu?.intrPerSec) L.push(`hardware interrupts: ${fmtN(d.cpu.intrPerSec)} per second`);
    const vs = (f?.gpus || []).find((g) => g.hz > 1);
    if (vs) L.push(`${vs.name.replace(/\(R\)|\(TM\)/g, '')} is driving ${vs.res} at ${vs.hz} Hz`);
    if (!L.length) return 'DEEP SCAN // reading the counters…';
    return `DEEP SCAN // ${L[tickN++ % L.length]}`;
  }
  setInterval(() => { if (visible()) { const el = $('#dp-ticker', sec); el.textContent = tickerLine(); el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); } }, 6000);

  function renderAll() {
    routeCheck();
    try { renderVerdict(); } catch (e) { console.error('deep verdict', e); }
    try { renderFans(); } catch (e) { console.error(e); }
    try { renderGpu(); } catch (e) { console.error('deep gpu', e); }
    try { renderRam(); } catch (e) { console.error('deep ram', e); }
    try { renderCpu(); } catch (e) { console.error('deep cpu', e); }
    try { renderDisks(); } catch (e) { console.error('deep disk', e); }
    try { renderSolo(); } catch (e) { console.error('deep solo', e); }
    kick();
  }

  // ================= ANIMATION =================
  function fit(id) {
    const c = $(`#${id}`, sec);
    if (!c || !c.offsetParent) return null; // not on screen (another area is open): nothing to draw
    const r = c.parentElement.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(10, Math.round(r.width * dpr)), h = Math.max(10, Math.round(r.height * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return { c, x: c.getContext('2d'), w, h, dpr };
  }
  const css = getComputedStyle(document.documentElement);
  const G = (css.getPropertyValue('--g') || '#00ff6e').trim();

  // ---- shared canvas helpers ----
  const FONT = '"Share Tech Mono", monospace';
  const ease = (cur, target, dt, k = 3) => (cur == null ? target : cur + (target - cur) * (dt ? 1 - Math.exp(-dt * k) : 1));
  const hexA = (hex, a) => { const n = parseInt(String(hex).replace('#', ''), 16) || 0; return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
  function blob(x, px, py, r, col) { // soft additive glow
    if (!(r > 0.5)) return;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, col(1)); g.addColorStop(0.45, col(0.35)); g.addColorStop(1, col(0));
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fill();
  }

  // ---- HEAT FLOW lives in heatflow.js (fetched the first time DEEP SCAN is on screen; it frees itself when hidden) ----
  let heat = null, heatAsked = false;
  function heatUp() {
    if (SOLO && area !== 'cooling' && !heat) return; // the own window only builds the heat picture when COOLING is open
    if (heat) { const t = tel(); heat.set({ cpuTemp: t.cpu?.temp, gpuTemp: t.gpuTemp, cpuW: t.cpu?.power, gpuW: t.gpu?.power, cpuRpm: t.cpu?.fanRpm, gpuRpm: t.gpuFanRpm }); return; }
    if (heatAsked) return;
    heatAsked = true;
    const s = document.createElement('script');
    s.src = 'heatflow.js';
    s.onload = () => { heat = window.HSHeatFlow.create(heatBox, { mode: anim }); heatUp(); };
    s.onerror = () => { heatAsked = false; };
    document.head.appendChild(s);
  }

  // ---- GRAPHICS ENGINES: one ring per graphics engine, sized by its real load; dots orbiting a ring are the apps using it ----
  const ENGC = { '3d': G, copy: '#c6ff00', videodecode: '#40c4ff', videoencode: '#ff6ec7', compute: '#ffc400' };
  const RING_ORDER = ['3d', 'copy', 'videodecode', 'videoencode', 'compute'];
  const ringS = {};
  // the apps using engine k on chip kind, biggest first (real per-app engine load)
  function appsOn(kind, k, n = 4) {
    return gpuApps().map((a) => ({ name: a.name, v: a.on[kind]?.[k] || 0 })).filter((a) => a.v >= 1).sort((a, b) => b.v - a.v).slice(0, n);
  }
  function drawRings(dt, now) {
    const F = fit('dp-gpu-c'); if (!F) return;
    const { x, w, h, dpr } = F;
    x.clearRect(0, 0, w, h);
    const ads = adapters().filter((a) => a.kind !== 'other').slice(0, 2);
    if (!ads.length) { x.fillStyle = 'rgba(0,255,110,.5)'; x.font = `${11 * dpr}px ${FONT}`; x.textAlign = 'center'; x.fillText(S.deep ? 'no graphics activity' : 'measuring…', w / 2, h / 2); return; }
    const cols = ads.length, R = Math.min(w / cols / 2, h / 2) - 8 * dpr;
    const t = tel();
    ads.forEach((a, ai) => {
      const cx = (w / cols) * (ai + 0.5), cy = h / 2;
      const eng = {};
      for (const [k, v] of Object.entries(a.eng || {})) { const tp = engType(k); eng[tp] = Math.max(eng[tp] || 0, v); }
      const keys = RING_ORDER.filter((k) => k in eng);
      const lw = Math.max(3 * dpr, R * 0.085), step = Math.min(R * 0.17, (R - R * 0.34) / Math.max(1, keys.length - 0.3));
      // faint radar sweep + outer tick marks
      x.strokeStyle = 'rgba(0,255,110,.16)'; x.lineWidth = 1; x.beginPath();
      for (let i = 0; i < 60; i++) { const an = i / 60 * Math.PI * 2, l = i % 5 ? 3 : 6; x.moveTo(cx + Math.cos(an) * (R + 3 * dpr), cy + Math.sin(an) * (R + 3 * dpr)); x.lineTo(cx + Math.cos(an) * (R + (3 + l) * dpr), cy + Math.sin(an) * (R + (3 + l) * dpr)); }
      x.stroke();
      if (anim !== 'off') {
        const sw = (now / 2600) % 1 * Math.PI * 2;
        try { const cg = x.createConicGradient(sw, cx, cy); cg.addColorStop(0, 'rgba(0,255,110,0)'); cg.addColorStop(0.9, 'rgba(0,255,110,0)'); cg.addColorStop(1, 'rgba(0,255,110,.10)'); x.fillStyle = cg; x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2); x.fill(); } catch {}
      }
      let hub = 0;
      keys.forEach((k, i) => {
        const id = `${a.kind}.${k}`, S_ = (ringS[id] = ringS[id] || { v: 0, pk: 0 });
        S_.v = ease(S_.v, clamp(eng[k] || 0, 0, 100) / 100, dt, 4);
        S_.pk = Math.max(S_.v, S_.pk - dt * 0.05);
        const v = S_.v, r = R * 0.98 - i * step, col = ENGC[k] || '#ffc400', a0 = -Math.PI / 2;
        hub = Math.max(hub, v);
        x.lineCap = 'round'; x.lineWidth = lw;
        x.strokeStyle = hexA(col, 0.09); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
        if (v > 0.004) {
          x.save(); x.globalCompositeOperation = 'lighter';
          x.strokeStyle = hexA(col, 0.16 + v * 0.14); x.lineWidth = lw * 2.2; x.beginPath(); x.arc(cx, cy, r, a0, a0 + v * Math.PI * 2); x.stroke(); // glow
          x.restore();
          let stroke = hexA(col, 1);
          try { const cg = x.createConicGradient(a0, cx, cy); cg.addColorStop(0, hexA(col, 0.18)); cg.addColorStop(Math.max(0.01, v), hexA(col, 1)); cg.addColorStop(Math.min(1, v + 0.001), hexA(col, 0)); stroke = cg; } catch {}
          x.strokeStyle = stroke; x.lineWidth = lw; x.beginPath(); x.arc(cx, cy, r, a0, a0 + v * Math.PI * 2); x.stroke();
          const ha = a0 + v * Math.PI * 2; // bright head
          x.globalCompositeOperation = 'lighter'; blob(x, cx + Math.cos(ha) * r, cy + Math.sin(ha) * r, lw * 1.8, (al) => hexA(col, al * 0.9)); x.globalCompositeOperation = 'source-over';
        }
        if (S_.pk > v + 0.02) { const pa = a0 + S_.pk * Math.PI * 2; x.strokeStyle = 'rgba(255,255,255,.6)'; x.lineWidth = 1.2 * dpr; x.beginPath(); x.moveTo(cx + Math.cos(pa) * (r - lw * 0.6), cy + Math.sin(pa) * (r - lw * 0.6)); x.lineTo(cx + Math.cos(pa) * (r + lw * 0.6), cy + Math.sin(pa) * (r + lw * 0.6)); x.stroke(); }
        // dots orbiting the ring = apps using this engine (bigger + faster = more load); one scanner when we have no names
        if (v > 0.01) {
          const who = appsOn(a.kind, k, 3), list = who.length ? who : [{ v: eng[k] }];
          list.forEach((ap, j) => {
            const sp = anim === 'off' ? 0 : (0.25 + ap.v / 100 * 1.8) * (i % 2 ? -1 : 1);
            const ang = a0 + (((now / 1000) * sp + j * 2.1) % (Math.PI * 2));
            const dr = (1.4 + Math.min(2.2, ap.v / 100 * 2.6)) * dpr;
            x.fillStyle = '#fff'; x.beginPath(); x.arc(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, dr, 0, Math.PI * 2); x.fill();
          });
        }
      });
      // hub: real chip load in the middle
      const util = a.kind === 'card' ? (t.gpu?.util ?? a.busy) : a.busy;
      const hr = Math.max(8 * dpr, R * 0.3);
      x.globalCompositeOperation = 'lighter';
      const pulse = anim === 'off' ? 0.5 : 0.5 + 0.5 * Math.sin(now / (700 - hub * 450));
      blob(x, cx, cy, hr * (1.2 + hub * 0.5 + pulse * 0.12 * hub), (al) => hexA(G, al * (0.1 + hub * 0.5)));
      x.globalCompositeOperation = 'source-over';
      x.textAlign = 'center'; x.fillStyle = '#d8ffe6';
      x.font = `${Math.max(11, R * 0.2)}px ${FONT}`; x.fillText(`${Math.round(util || 0)}%`, cx, cy + 2 * dpr);
      x.font = `${Math.max(8, 8.5 * dpr)}px ${FONT}`; x.fillStyle = 'rgba(0,255,110,.7)';
      x.fillText(a.kind === 'card' ? 'CARD' : 'BUILT-IN', cx, cy + 12 * dpr + R * 0.04);
      if (a.kind === 'card' && t.gpu?.power != null) { x.fillStyle = 'rgba(200,255,220,.6)'; x.fillText(`${Math.round(t.gpu.power)} W`, cx, cy + 22 * dpr + R * 0.04); }
    });
  }

  // ---- MEMORY MAP: every square is a slice of RAM ----
  let ramHover = -1, ramGeom = null;
  function drawRam(now) {
    const F = fit('dp-ram-c'); if (!F) return;
    const { x, w, h, dpr } = F;
    x.clearRect(0, 0, w, h);
    const n = ramCells.length;
    if (!n) return;
    // squares as big as fit
    let cols = Math.ceil(Math.sqrt(n * w / h)), rows = Math.ceil(n / cols);
    while (cols * Math.floor(h / (w / cols)) < n && cols < n) { cols++; rows = Math.ceil(n / cols); }
    const s = Math.min(w / cols, h / rows), gap = Math.max(1, s * 0.12);
    ramGeom = { cols, s, dpr };
    for (let i = 0; i < n; i++) {
      const c = ramCells[i], cx = (i % cols) * s, cy = Math.floor(i / cols) * s;
      let a = 0.9;
      if (anim !== 'off') {
        if (c.k === 'stby') a = 0.55 + 0.25 * Math.sin(now / 900 + i * 0.37);
        else if (c.k === 'mod') a = 0.6 + 0.4 * Math.abs(Math.sin(now / 300 + i));
        else if (c.k === 'comp') a = 0.65 + 0.3 * Math.sin(now / 500 + i * 1.7);
        else if (c.k.startsWith('app') && ((i * 7919 + Math.floor(now / 180)) % 97 === 0)) a = 1.4; // a cell "accessed"
      }
      x.globalAlpha = clamp(a, 0, 1);
      x.fillStyle = c.c;
      x.fillRect(cx + gap / 2, cy + gap / 2, s - gap, s - gap);
      if (a > 1 || i === ramHover) { x.globalAlpha = 1; x.strokeStyle = '#fff'; x.lineWidth = 1; x.strokeRect(cx + gap / 2, cy + gap / 2, s - gap, s - gap); }
    }
    x.globalAlpha = 1;
  }
  const ramCv = $('#dp-ram-c', sec), tip = $('#dp-ram-tip', sec);
  ramCv.addEventListener('mousemove', (e) => {
    if (!ramGeom) return;
    const r = ramCv.getBoundingClientRect();
    const px = (e.clientX - r.left) * ramGeom.dpr, py = (e.clientY - r.top) * ramGeom.dpr;
    const col = Math.floor(px / ramGeom.s), row = Math.floor(py / ramGeom.s);
    const i = col < ramGeom.cols ? row * ramGeom.cols + col : -1;
    const c = ramCells[i];
    ramHover = c ? i : -1;
    if (!c) { tip.hidden = true; return; }
    tip.hidden = false;
    tip.innerHTML = `<b>${esc(c.name)}</b> · ${fmtB(c.size)}<br>${esc(c.tip)}`;
    tip.style.left = `${Math.min(e.clientX - r.left + 12, r.width - 240)}px`; tip.style.top = `${e.clientY - r.top + 12}px`;
    if (anim === 'off') drawRam(performance.now());
  });
  ramCv.addEventListener('mouseleave', () => { tip.hidden = true; ramHover = -1; });

  // ---- EVERY THREAD: tiles that fill with load ----
  const coreShow = [];
  function drawCores(dt, now) {
    const F = fit('dp-cpu-c'); if (!F) return;
    const { x, w, h, dpr } = F;
    x.clearRect(0, 0, w, h);
    const cores = S.perf?.cores || [];
    const n = cores.length;
    if (!n) return;
    const cols = n <= 8 ? n : n <= 16 ? 8 : Math.ceil(n / 2), rows = Math.ceil(n / cols);
    const cw = w / cols, ch = h / rows, gap = 4 * dpr;
    for (let i = 0; i < n; i++) {
      coreShow[i] = (coreShow[i] ?? 0) + ((cores[i] || 0) - (coreShow[i] ?? 0)) * Math.min(1, dt * 4); // eased
      const v = clamp(coreShow[i], 0, 100) / 100;
      const cx = (i % cols) * cw + gap / 2, cy = Math.floor(i / cols) * ch + gap / 2, tw = cw - gap, th = ch - gap;
      x.strokeStyle = 'rgba(0,255,110,.28)'; x.lineWidth = 1; x.strokeRect(cx, cy, tw, th);
      const col = v > 0.85 ? '#ff2d55' : v > 0.6 ? '#ffc400' : G;
      const grad = x.createLinearGradient(0, cy + th, 0, cy);
      grad.addColorStop(0, col); grad.addColorStop(1, 'rgba(0,255,110,.15)');
      x.fillStyle = grad; x.globalAlpha = 0.85;
      x.fillRect(cx + 1, cy + th - th * v, tw - 2, th * v);
      x.globalAlpha = 1;
      // a scan line sweeps each busy tile
      if (anim === 'full' && v > 0.05) { const sy = cy + th - ((now / (900 - v * 600) + i * 0.13) % 1) * th * v; x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(cx + 1, sy, tw - 2, 1.2 * dpr); }
      x.fillStyle = 'rgba(200,255,220,.85)'; x.font = `${10 * dpr}px "Share Tech Mono", monospace`; x.textAlign = 'center';
      x.fillText(`${Math.round(cores[i] || 0)}%`, cx + tw / 2, cy + th / 2 + 4 * dpr);
      x.fillStyle = 'rgba(0,255,110,.45)'; x.font = `${8 * dpr}px "Share Tech Mono", monospace`;
      x.fillText(`T${i}`, cx + tw / 2, cy + 10 * dpr);
    }
  }

  // ================= OWN WINDOW: overview tiles and click-in detail views (SOLO only) =================
  // The window opens on an overview of six areas. Click one (or Enter on it, or press 1 to 6) for its detail view in the
  // same window; ← OVERVIEW, Esc and Alt+Left / Alt+Right (or the mouse back button) move between them. The existing
  // panels (thermal view, graphics rings, memory map, thread tiles, drives) are moved into the detail view that needs them.
  // Every number comes from deepscan-data.js (pure), and anything the reading does not contain says "not available".
  const AREA = Object.fromEntries(DD.AREAS.map((a) => [a.id, a]));
  const hub = $('#dp-hub', sec), det = $('#dp-det', sec), detBody = $('#dp-det-body', sec), gridEl = $('.dp-grid', sec), navEl = $('#dp-nav', sec);
  const AH = {}; // 2 minutes of history per area, kept in memory: { area: [{ t, v }] }
  let area = 'overview', pulls = 0, lastSampleT = 0, opener = null;
  const NAV = { stack: ['overview'], i: 0 };
  const PANELS = { cooling: ['.dp-heat', '.dp-verdict', '.dp-log'], gpu: ['.dp-gpu'], memory: ['.dp-ram'], cpu: ['.dp-cpu'], drives: ['.dp-disk'], network: [] };
  const EXTRAS = { cooling: ['cool'], gpu: ['gpu', 'gpumem'], memory: ['mem'], network: ['net'], cpu: [], drives: [] };
  const NA = 'not available';
  const mkX = (id, glyph, title, hint) => { const d = document.createElement('div'); d.className = 'panel dp-x'; d.id = `dpx-${id}`; d.hidden = true; d.innerHTML = `<div class="panel-head"><span class="glyph">${glyph}</span> ${title} <span class="hint">${hint || ''}</span></div><div class="dx-body"></div>`; return d; };
  const X = {
    cool: mkX('cool', '♨', 'TEMPERATURES, FANS AND POWER', 'measured by HYPERSPACE\'s hardware core'),
    gpu: mkX('gpu', '▣', 'WHICH APP USES WHICH ENGINE', 'load per engine, biggest app first'),
    gpumem: mkX('gpumem', '▤', 'VIDEO MEMORY PER APP', 'dedicated memory on the card'),
    mem: mkX('mem', '▦', 'WHO HOLDS THE RAM', 'biggest first'),
    net: mkX('net', '⇅', 'NETWORK ADAPTERS', 'bytes per second, now'),
  };
  const xb = (k) => $('.dx-body', X[k]);
  const PCT = (v) => (v == null || !isFinite(v) ? null : clamp(v, 0, 100));
  const xrow = (name, value, pct, o = {}) => `<div class="dx-row"><span class="dx-n">${esc(name)}${o.n > 1 ? ` <em>×${o.n}</em>` : ''}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span><span class="dx-v">${value}</span>${pct == null ? '' : `<span class="dx-b ${o.cls || ''}"><i style="width:${PCT(pct).toFixed(1)}%"></i></span>`}</div>`;
  const xh = (t, v) => `<div class="dx-h">${esc(t)}${v ? `<b>${v}</b>` : ''}</div>`;
  const xna = (t) => `<div class="dx-na">${esc(t || NA)}</div>`;

  function renderExtras() {
    if (!SOLO || area === 'overview' || !(EXTRAS[area] || []).length) return;
    const r = R();
    const d = DD.detail(r, area, topHeld);
    try {
      if (area === 'cooling' && d) {
        const row = (k, v, pct, cls) => v == null ? xrow(k, NA, null) : xrow(k, v, pct, { cls });
        xb('cool').innerHTML = xh('TEMPERATURE') + row('Processor', d.cpuTemp != null ? `${d.cpuTemp}°C` : null, d.cpuTemp, d.cpuTemp >= 90 ? 'hot' : '') + row('Graphics card', d.gpuTemp != null ? `${d.gpuTemp}°C` : null, d.gpuTemp, d.gpuTemp >= 85 ? 'hot' : '')
          + xh('POWER') + row('Processor', d.cpuW != null ? `${r0(d.cpuW)} W` : null, d.cpuW != null ? d.cpuW / 65 * 100 : null) + row('Graphics card', d.gpuW != null ? `${r0(d.gpuW)} W` : null, d.gpuW != null ? d.gpuW / (r.tele?.gpu?.powerLimit || 80) * 100 : null)
          + xh('FANS', d.fan ? d.fan[0] : '') + row('Processor fan', d.cpuFan != null ? `${fmtN(d.cpuFan)} rpm` : null, d.cpuFan != null ? d.cpuFan / FAN_MAX * 100 : null) + row('Graphics fan', d.gpuFan != null ? `${fmtN(d.gpuFan)} rpm` : null, d.gpuFan != null ? d.gpuFan / FAN_MAX * 100 : null)
          + (d.throttle.length ? xh('LIMITED BY') + `<div class="dx-note">${esc(d.throttle.join(', '))}</div>` : '')
          + `<div class="dx-note">Temperatures, watts and fan speeds are read from the HYPERSPACE core${HS.core?.elevated ? '' : ' (CPU temperature and fan speed need it running as admin)'}. Loudness is not measured.</div>`;
      } else if (area === 'gpu' && d) {
        xb('gpu').innerHTML = d.engines.length ? d.engines.map((e) => xh(`${e.chipLabel} · ${e.name}`, `${r0(e.pct)}%`) + (e.users.length ? e.users.map((u) => xrow(u.name, `${r0(u.v)}%`, u.v, { sub: what(u.name) })).join('') : '<div class="dx-na">no single app: the desktop and system share it</div>')).join('')
          : xna(S.deep?.gpu ? 'No graphics engine is busy right now.' : NA);
        const withMem = d.apps.filter((a) => a.ded > 0 || a.shared > 0).sort((a, b) => b.ded - a.ded || b.shared - a.shared).slice(0, 12);
        const tot = d.vramTotal || d.vram || Math.max(1, ...withMem.map((a) => a.ded));
        $('.hint', X.gpumem).textContent = d.vramTotal ? `of ${fmtB(d.vramTotal)} on the card` : 'dedicated memory on the card';
        xb('gpumem').innerHTML = withMem.length ? withMem.map((a) => xrow(a.name, `${fmtB(a.ded)}${a.shared > 0 ? ` <em>+ ${fmtB(a.shared)} shared</em>` : ''}`, a.ded / tot * 100, { n: a.n, sub: what(a.name) })).join('') + `<div class="dx-note">Shared = system RAM the app uses for graphics (slower than the card's own memory).</div>` : xna(S.deep?.gpu ? 'No app holds graphics memory right now.' : NA);
      } else if (area === 'memory') {
        const m = d;
        xb('mem').innerHTML = !m ? xna() :
          xh('WHERE MEMORY IS', `${fmtB(m.total)} usable`) + m.states.map((x) => xrow(x.name, `${fmtB(x.size)} · ${r0(x.pct)}%`, x.pct, { sub: x.note })).join('')
          + xh('BY KIND OF PROGRAM', 'private RAM') + m.categories.map((c) => xrow(c.name, `${fmtB(c.size)} · ${r0(c.pct)}%`, c.pct, { sub: c.top.length ? c.top.map(pretty).join(', ') : '' })).join('')
          + xh('BIGGEST APPS', 'private RAM') + m.apps.slice(0, 12).map((a) => xrow(a.name, `${fmtB(a.priv)} · ${a.pct.toFixed(1)}%`, a.bar, { n: a.n, sub: `${a.cat}${a.note ? ` · ${a.note}` : ''}` })).join('')
          + xh(m.sticks?.estimate ? 'PER MODULE' : 'MODULES') + (m.sticks && m.sticks.modules.length ? `<div class="dx-note">${m.sticks.estimate ? '<span class="dx-badge">ESTIMATE</span> ' : ''}${esc(m.sticks.note)}</div>`
            + m.sticks.modules.map((s) => xrow(`${s.slot}${s.maker ? ` · ${s.maker}` : ''}`, `${fmtB(s.size)} · in use ${m.sticks.estimate ? '≈ ' : ''}${fmtB(s.estInUse)}`, s.size ? s.estInUse / s.size * 100 : null, { cls: m.sticks.estimate ? 'est' : '', sub: [s.part, s.speed ? `${s.speed} MT/s` : ''].filter(Boolean).join(' · ') })).join('') : xna(m.sticks?.note || NA));
      } else if (area === 'network' && d) {
        xb('net').innerHTML = (d.rx == null && d.tx == null ? xna() : xh('NOW', fmtRate((d.rx || 0) + (d.tx || 0))) + xrow('Download', fmtRate(d.rx), d.link ? (d.rx || 0) / d.link * 100 : null) + xrow('Upload', fmtRate(d.tx), d.link ? (d.tx || 0) / d.link * 100 : null))
          + xh('ADAPTERS') + (d.adapters.length ? d.adapters.map((a) => xrow(a.name, `↓ ${fmtRate(a.rx)} · ↑ ${fmtRate(a.tx)}`, a.pct, { sub: a.link ? `link speed ${fmtRate(a.link)} each way` : 'link speed not reported' })).join('') : xna(S.deep ? 'No adapter reported.' : NA))
          + `<div class="dx-note">${esc(d.procNote)}</div>`;
      }
    } catch (e) { console.error('deep detail', e); }
  }

  // ---- overview tiles ----
  const tileEls = {};
  function buildTiles() {
    const box = $('#dp-tiles', sec);
    DD.AREAS.forEach((a, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'dp-tile'; b.dataset.area = a.id; b.dataset.s = 'na';
      b.title = `${a.title}: ${a.about}. Click, or press ${i + 1}.`;
      b.innerHTML = `<span class="dt-k"><i>${a.glyph}</i>${a.title}<kbd>${i + 1}</kbd></span><b class="dt-big">--</b><span class="dt-sub">${NA}</span><svg class="dt-spark" viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true"><polyline points=""/></svg><span class="dt-top"></span>`;
      b.addEventListener('click', () => { opener = b; go(a.id); });
      box.append(b); tileEls[a.id] = b;
    });
    const tabs = $('#dp-tabs', sec);
    tabs.innerHTML = [['overview', 'OVERVIEW', 0], ...DD.AREAS.map((a, i) => [a.id, a.title, i + 1])].map(([id, t, n]) => `<button type="button" role="tab" data-area="${id}" aria-selected="false"><kbd>${n}</kbd>${t}</button>`).join('');
    tabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.area); });
  }
  function sampleHist(force) {
    const now = Date.now();
    if (!force && now - lastSampleT < 1500) return;
    lastSampleT = now;
    DD.pushHist(AH, now, DD.sample(R()));
  }
  function renderHub() {
    const r = R();
    const v = DD.verdictLine(r, topHeld), st = DD.state(r);
    const vs = $('#dp-hvs', sec), vt = $('#dp-hvt', sec);
    vs.dataset.s = st.k; vs.textContent = st.w;
    const target = v.area && v.k !== 'calm' && v.k !== 'wait' ? v.area : null;
    if (vt.dataset.go !== String(target)) { const el = document.createElement(target ? 'button' : 'span'); el.id = 'dp-hvt'; el.className = 'dp-hvt'; if (target) { el.type = 'button'; el.dataset.go = target; el.title = `Open ${AREA[target]?.title || target}`; el.addEventListener('click', () => go(target)); } else el.dataset.go = 'null'; vt.replaceWith(el); }
    $('#dp-hvt', sec).textContent = v.text;
    for (const a of DD.AREAS) {
      const t = DD.tile(r, a.id), el = tileEls[a.id];
      if (!el) continue;
      el.dataset.s = t.status;
      el.querySelector('.dt-big').textContent = t.big;
      el.querySelector('.dt-sub').textContent = t.sub;
      el.querySelector('.dt-top').innerHTML = t.top ? `<em>TOP</em>${esc(t.top.name)}${t.top.text ? ` <b>${esc(t.top.text)}</b>` : ''}` : t.topNote ? `<em>TOP</em>${esc(t.topNote)}` : '';
      const sp = t.spark || {};
      el.querySelector('.dt-spark polyline').setAttribute('points', DD.sparkPoints(AH[a.id], 120, 30, { min: sp.min, max: sp.max }));
      el.setAttribute('aria-label', `${a.title}: ${t.ok ? `${t.big}, ${t.sub}` : NA}${t.top ? `. Top: ${t.top.name} ${t.top.text}` : ''}. Open details.`);
    }
  }
  function renderHist() {
    const r = R(), t = DD.tile(r, area), arr = AH[area] || [];
    const sp = t.spark || {};
    const vals = arr.map((p) => p.v), lo = vals.length ? Math.min(...vals) : null, hi = vals.length ? Math.max(...vals) : null;
    const unit = area === 'network' ? fmtRate : area === 'cooling' ? (x) => `${r0(x)}°C` : (x) => `${r0(x)}%`;
    const pts = DD.sparkPoints(arr, 600, 34, { min: sp.min, max: sp.max });
    $('#dp-hist', sec).innerHTML = `<b>${AREA[area].long}</b><span class="hv">${esc(t.big)}</span><svg viewBox="0 0 600 34" preserveAspectRatio="none" aria-hidden="true">${pts ? `<polygon points="0,34 ${pts} 600,34"/><polyline points="${pts}"/>` : ''}</svg><em>${esc(AREA[area].about)} · ${arr.length > 1 ? `last 2 minutes: low ${unit(lo)} · high ${unit(hi)}` : 'collecting the last 2 minutes…'}</em>`;
  }
  function renderSolo() {
    if (!SOLO) return;
    if (area === 'overview') { renderHub(); return; }
    renderHist(); renderExtras();
  }
  function show(a) {
    area = a;
    sec.dataset.area = a;
    const want = a === 'overview' ? [] : PANELS[a].map((sel) => $(sel, sec)).filter(Boolean);
    for (const el of [...sec.querySelectorAll('.dp-grid > .panel, #dp-det-body > .panel:not(.dp-x)')]) if (!want.includes(el) && el.parentElement === detBody) gridEl.append(el);
    for (const el of want) detBody.append(el);
    const ex = EXTRAS[a] || [];
    for (const [k, el] of Object.entries(X)) { el.hidden = !ex.includes(k); detBody.append(el); }
    hub.hidden = a !== 'overview'; det.hidden = a === 'overview';
    $('#dp-back', sec).hidden = a === 'overview';
    sec.querySelectorAll('#dp-tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.area === a)));
    $('#dp-hback', sec).disabled = NAV.i <= 0; $('#dp-hfwd', sec).disabled = NAV.i >= NAV.stack.length - 1;
    document.title = a === 'overview' ? 'HYPERSPACE · DEEP SCAN' : `HYPERSPACE · DEEP SCAN · ${AREA[a].title}`;
    if (a === 'overview') det.scrollTop = 0; else { det.scrollTop = 0; heatUp(); }
    renderSolo(); if (a === 'cooling') { renderVerdict(); renderFans(); }
    ls.set('hs-deep-area', a);
    if (SOLO) call('deepWinSet', { area: a }).catch(() => {});
    // keyboard focus follows: the back button inside a detail view, the tile you came from on the overview
    try { if (a === 'overview') (opener || tileEls.cpu)?.focus({ preventScroll: true }); else $('#dp-back', sec).focus({ preventScroll: true }); } catch {}
    renderAll(true);
    kick();
  }
  function go(a, push = true) {
    if (!SOLO) return false;
    if (a !== 'overview' && !AREA[a]) a = 'overview';
    if (push && NAV.stack[NAV.i] !== a) { NAV.stack = NAV.stack.slice(0, NAV.i + 1); NAV.stack.push(a); NAV.i++; }
    show(a);
    return true;
  }
  const back = () => { if (NAV.i > 0) { NAV.i--; show(NAV.stack[NAV.i]); } };
  const fwd = () => { if (NAV.i < NAV.stack.length - 1) { NAV.i++; show(NAV.stack[NAV.i]); } };
  function soloInit() {
    buildTiles();
    navEl.hidden = false;
    navEl.append($('#dp-rate', sec), $('#dp-anim', sec)); // the own window keeps its settings on the navigation row, so the header stays one line
    $('#dp-back', sec).addEventListener('click', () => go('overview'));
    $('#dp-hback', sec).addEventListener('click', back); $('#dp-hfwd', sec).addEventListener('click', fwd);
    hs.on('deep-area', (a) => go(a === 'overview' || AREA[a] ? a : 'overview'));
    hs.on('deep-nav', (d) => (d === 'forward' ? fwd() : back()));
    document.addEventListener('keydown', (e) => {
      const t = e.target;
      if (e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName || '') || t?.isContentEditable) return;
      let done = true;
      if (e.altKey && e.key === 'ArrowLeft') back();
      else if (e.altKey && e.key === 'ArrowRight') fwd();
      else if (e.altKey) done = false;
      else if (e.key === 'Escape' && area !== 'overview') go('overview');
      else if (e.key === 'Backspace') back();
      else if (/^[0-6]$/.test(e.key)) go(e.key === '0' ? 'overview' : DD.AREAS[Number(e.key) - 1].id);
      else done = false;
      if (done) { e.preventDefault(); e.stopPropagation(); }
    }, true);
    // ALWAYS ON TOP: asked of the window, remembered by it
    const pin = $('#dp-pin', sec);
    pin.hidden = false;
    const pinned = (on) => { pin.setAttribute('aria-pressed', String(!!on)); };
    call('deepWinState').then((s) => pinned(s?.top)).catch(() => {});
    pin.addEventListener('click', async () => { const on = pin.getAttribute('aria-pressed') !== 'true'; pinned(on); try { await call('deepWinSet', { top: on }); } catch { pinned(!on); } });
    const start = qs.get('area');
    go(start === 'overview' || AREA[start] ? start : 'overview', false);
  }

  // ---- loop: capped frame rate, nothing while it can't be seen ----
  let raf = 0, lastFrame = 0, lastF = 0;
  function frame(now) {
    raf = 0;
    if (!visible()) return;
    const fps = anim === 'full' ? 30 : anim === 'low' ? 10 : 0;
    const dt = clamp((now - (lastF || now)) / 1000, 0, 0.25);
    if (fps && now - lastFrame < 1000 / fps - 2) { raf = requestAnimationFrame(frame); return; }
    lastFrame = now; lastF = now;
    try { drawRings(fps ? dt : 0, now); drawRam(now); drawCores(fps ? dt : 1, now); } catch (e) { console.error('deep draw', e); }
    if (fps) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && visible()) raf = requestAnimationFrame(frame); }
  document.addEventListener('visibilitychange', kick);
  window.addEventListener('resize', kick);
  HS.onView?.(() => { if (visible()) { pull(); kick(); } });

  // off-screen tests and other modules: inject a sample (stops live updates) or read the current story
  window.hsDeepScan = {
    feed(s) {
      S.fed = true;
      if (s.tele) { S.tele = s.tele; if (s.hist) S.hist = s.hist; }
      if (s.deep) { S.prevDeep = S.deep; S.deep = s.deep; }
      if (s.perf) S.perf = s.perf;
      if (s.facts) { S.facts = s.facts; renderStatic(); }
      if (s.procs) S.procs = s.procs;
      if (SOLO) sampleHist(true);
      renderAll();
    },
    live() { S.fed = false; S.tele = null; S.hist = []; pull(true); },
    seedHist(fn) { const now = Date.now(); for (const a of DD.AREAS) AH[a.id] = Array.from({ length: 40 }, (_, i) => ({ t: now - (40 - i) * 3000, v: fn(a.id, i) })); renderAll(); }, // tests: pretend the last 2 minutes
    go: (a) => go(a), back, fwd, areaState: () => ({ area, stack: NAV.stack.slice(), i: NAV.i, pulls, hist: Object.fromEntries(Object.entries(AH).map(([k, v]) => [k, v.length])), fed: S.fed }),
    causes, state: () => state(), heat: () => heat?.stats() || null, pull: () => pull(true),
  };
  if (SOLO) { soloInit(); setTimeout(() => { pull(true); kick(); }, 300); }
})();
