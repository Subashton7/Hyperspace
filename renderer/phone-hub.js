// The phone's CLAUDE tab, laid out like the laptop's: CHAT | TIMELINE | THREADS | VAULT | EXPERTS.
//   TIMELINE  every day of the projects (light / mid / heavy), by project or search; tap a day for its story. Kept on the phone.
//   THREADS   what each Claude thread on the laptop is doing now (read-only, needs the laptop)
//   VAULT, EXPERTS  the copies kept on the phone (phone-mobile.js draws them; its list is moved in here)
// A page shows only when the laptop has that add-on. Only CHAT needs an API key.
(() => {
  const $ = (s) => document.querySelector(s);
  const M = window.PhoneMobile, UI = window.PhoneUI, bar = $('#hub-seg');
  if (!M || !UI || !bar) return;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const arr = (x) => (Array.isArray(x) ? x : []);
  const NAMES = { chat: 'CHAT', timeline: 'TIMELINE', threads: 'THREADS', vault: 'VAULT', experts: 'EXPERTS' };
  const LV = { l: 'LIGHT', m: 'MID', h: 'HEAVY' };
  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'], DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const iso = (t) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const nice = (s) => { const t = new Date(`${s}T12:00:00`); return `${DOW[t.getDay()]} ${t.getDate()} ${MON[t.getMonth()]}`; };
  const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

  let has = store.get('hs-m-hub-has', {}), view = store.get('hs-m-hub-view', null);
  let T = null, ready = null, pick = '', q = '', allChips = false, cur = -1, note = '';
  let threads = null, thErr = '', thTimer = null, gen = 0;
  const on = () => UI.tab() === 'claude';
  const shown = (v) => v === 'chat' || !!has[v];
  const now = () => (view && shown(view) ? view : !view && !M.hasKey() && has.timeline ? 'timeline' : 'chat');

  // ---------------- the switch ----------------
  function render() {
    const v = now(), list = Object.keys(NAMES).filter(shown);
    bar.classList.toggle('hidden', list.length < 2);
    bar.innerHTML = list.map((k) => `<button data-hub="${k}" class="${k === v ? 'on' : ''}" aria-pressed="${k === v}">${NAMES[k]}</button>`).join('');
    for (const k of ['chat', 'timeline', 'threads']) $(`#hub-${k}`).classList.toggle('hidden', k !== v);
    const reader = v === 'vault' || v === 'experts';
    $('#hub-reads').classList.toggle('hidden', !reader);
    clearTimeout(thTimer);
    if (!on()) return;
    if (reader) { $('#hub-reads').appendChild($('#rd-box')); M.showReads(v); }
    if (v === 'chat') M.renderClaude();
    if (v === 'timeline') days().then(drawTimeline);
    if (v === 'threads') { drawThreads(); loadThreads(); }
  }
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-hub]'); if (!b) return;
    view = b.dataset.hub; store.set('hs-m-hub-view', view); render(); $('main').scrollTop = 0;
  });

  // ---------------- the copy on the phone ----------------
  const days = () => (ready ||= M.kvGet('timeline').then((x) => { T = x; }));
  let syncing = null;
  const sync = () => (syncing ||= doSync().finally(() => { syncing = null; }));
  async function doSync() {
    if (!window.hs || hs.plain) return;
    const g = gen;
    try {
      await days();
      const r = await hs.call('phoneHub', T?.v || '');
      if (g !== gen) return; // (forgotten meanwhile: nothing goes back on the phone)
      has = r.has || {}; store.set('hs-m-hub-has', has);
      note = r.error ? 'the laptop could not read the timeline' : '';
      if (r.days) { T = { v: r.v, days: r.days, at: Date.now() }; await M.kvSet('timeline', T); if (g !== gen) { T = null; return; } }
      else if (T && !r.error) { T.at = Date.now(); M.kvSet('timeline', T); }
      render();
    } catch (e) { if (on() && /no such call/.test(e.message)) UI.toast('UPDATE HYPERSPACE ON THE LAPTOP FOR TIMELINE', true); }
  }

  // ---------------- TIMELINE ----------------
  const text = (d) => [d.d, d.word, d.line, d.quote, ...arr(d.firsts), ...arr(d.ship).map((s) => `${s[1]} ${s[3]}`), ...arr(d.tiles).map((t) => `${t[0]} ${t[2]}`), ...arr(d.learn), ...arr(d.wait).map((w) => `${w[0]} ${w[1]}`), ...arr(d.tags)].filter(Boolean).join(' · ');
  function drawTimeline() {
    const D = T?.days || [];
    $('#tl-st').textContent = T ? `copy on the phone · updated ${ago(T.at)}${UI.up() ? '' : ' · laptop away'}${note ? ` · ${note}` : ''}` : '';
    if (!D.length) {
      $('#tl-chips').innerHTML = $('#tl-hits').innerHTML = '';
      $('#tl-months').innerHTML = `<div class="pn-msg">${T ? 'No days recorded yet.' : note || (UI.up() ? 'Getting the timeline from the laptop…' : 'No copy on the phone yet. It comes over the next time the phone reaches the laptop.')}</div>`;
      return;
    }
    const count = new Map();
    D.forEach((d) => new Set(arr(d.p).filter(Boolean)).forEach((p) => count.set(p, (count.get(p) || 0) + 1)));
    const ps = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const some = allChips ? ps : ps.filter(([p], i) => i < 6 || p === pick);
    $('#tl-chips').innerHTML = some.map(([p, n]) => `<button class="td-chip ${p === pick ? 'on' : ''}" data-p="${esc(p)}">${esc(p)} ${n}</button>`).join('')
      + (ps.length > 6 ? `<button class="td-chip" data-all="1">${allChips ? 'FEWER' : `+${ps.length - some.length} MORE`}</button>` : '');
    // picked project or search: those days stay lit, and are listed with what was done
    const s = q.trim().toLowerCase(), hits = [];
    if (pick) D.forEach((d, i) => { const t = arr(d.tiles).filter((x, k) => d.p?.[k] === pick).map((x) => x[2]).join(' · '); if (arr(d.p).includes(pick)) hits.push([i, t]); });
    else if (s.length > 1) D.forEach((d, i) => { const t = text(d), at = t.toLowerCase().indexOf(s); if (at >= 0) hits.push([i, (at > 40 ? '…' : '') + t.slice(Math.max(0, at - 40), at + 120)]); });
    const filter = !!pick || s.length > 1, lit = new Set(hits.map((h) => h[0])), last = D.length - 1;
    const row = (i, t) => `<button class="pn-note" data-day="${i}"><b>${esc(nice(D[i].d))}${D[i].lv ? ` <i class="tl-tag lv-${esc(D[i].lv)}">${LV[D[i].lv]}</i>` : ''}</b><span>${esc(t)}</span></button>`;
    $('#tl-hits').innerHTML = filter ? `<div class="td-gh">${hits.length} DAY${hits.length === 1 ? '' : 'S'}${pick ? ` · ${esc(pick)}` : ''}</div>${hits.reverse().slice(0, 40).map(([i, t]) => row(i, t)).join('')}`
      : `<div class="td-gh">NEWEST DAY</div>${row(last, D[last].line || '')}`;
    const at = new Map(D.map((d, i) => [d.d, i])), end = new Date(), today = iso(end), first = D[0].d.slice(0, 7);
    let html = '';
    for (let m = new Date(end.getFullYear(), end.getMonth(), 1, 12); iso(m).slice(0, 7) >= first; m = new Date(m.getFullYear(), m.getMonth() - 1, 1, 12)) {
      const n = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      let cells = '<i class="pad"></i>'.repeat((m.getDay() + 6) % 7);
      for (let k = 1; k <= n; k++) {
        const ds = `${iso(m).slice(0, 8)}${String(k).padStart(2, '0')}`, i = at.get(ds), d = D[i], cls = `${d?.lv ? `lv-${d.lv}` : ''}${ds === today ? ' today' : ''}${ds > today ? ' fut' : ''}${filter && !lit.has(i) ? ' off' : ''}`;
        cells += d?.lv ? `<button class="${cls}" data-day="${i}" aria-label="${esc(nice(ds))}, ${LV[d.lv]}">${k}</button>` : `<i class="${cls}">${k}</i>`;
      }
      html += `<div class="td-gh">${MON[m.getMonth()]} ${m.getFullYear()}</div><div class="tl-cal">${'MTWTFSS'.split('').map((x) => `<em>${x}</em>`).join('')}${cells}</div>`;
    }
    $('#tl-months').innerHTML = html;
  }
  function openDay(i) {
    const d = T?.days?.[i]; if (!d) return;
    cur = i;
    const h = arr(d.h).map((x) => +x || 0), max = Math.max(1, ...h), sec = (t, x) => (x ? `<div class="td-gh">${t}</div>${x}` : '');
    const li = (b, t, c = '') => `<div class="rd-kv ${c}"><b>${esc(b)}</b>${esc(t)}</div>`;
    const n = d.n || {}, nums = ['commits', 'threads', 'versions', 'projects'].filter((k) => n[k] != null).map((k) => `${n[k]} ${k}`).join(' · ');
    $('#rd-t').textContent = `${nice(d.d)}${d.lv ? ` · ${LV[d.lv]}` : ''}${d.word ? ` · ${d.word}` : ''}`;
    $('#rd-b').innerHTML = `<div class="btns tl-nav"><button data-go="-1" ${i ? '' : 'disabled'}>‹ DAY BEFORE</button><button data-go="1" ${i < T.days.length - 1 ? '' : 'disabled'}>DAY AFTER ›</button></div>
      <p class="tl-line">${esc(d.line || '')}</p>
      ${h.some(Boolean) ? `<div class="tl-bars">${h.map((v) => `<i style="height:${v ? Math.max(8, (v / max) * 100) : 2}%"></i>`).join('')}</div><div class="tl-hrs"><span>0:00</span><span>6:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>` : ''}
      <div class="hint">${esc(nums)}</div>
      ${sec('WAITING ON YOU THAT DAY', arr(d.wait).map((w) => li(w[0], w[1], 'tl-wait')).join(''))}
      ${sec('SHIPPED', arr(d.ship).map((s) => li(`${s[0]} · ${s[1]} · ${{ i: 'installed', b: 'built', x: 'dropped' }[s[2]] || ''}`, s[3])).join(''))}
      ${sec('WHERE THE HOURS WENT', arr(d.tiles).map((t) => li(`${t[0]} ${'█'.repeat(Math.max(0, Math.min(10, +t[1] || 0)))}`, t[2])).join(''))}
      ${sec('FIRSTS', arr(d.firsts).map((x) => li('', x)).join(''))}
      ${sec('LEARNED', (d.quote ? li('YOU SAID', d.quote) : '') + arr(d.learn).map((x) => li('', x)).join(''))}`;
    $('#rd-sheet').classList.remove('hidden'); $('#rd-b').scrollTop = 0;
  }
  $('#hub-timeline').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.day) return openDay(+b.dataset.day);
    if (b.dataset.all) allChips = !allChips;
    if (b.dataset.p) { pick = pick === b.dataset.p ? '' : b.dataset.p; q = ''; $('#tl-q').value = ''; }
    drawTimeline();
  });
  $('#tl-q').addEventListener('input', (e) => { q = e.target.value; pick = ''; drawTimeline(); });
  $('#rd-b').addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) openDay(cur + +b.dataset.go); });

  // ---------------- THREADS ----------------
  const ST = { waiting: 'NEEDS YOU', working: 'WORKING', quiet: 'GONE QUIET', done: 'DONE', idle: 'IDLE' }, RANK = Object.keys(ST);
  function drawThreads() {
    const up = UI.up();
    $('#hub-threads').innerHTML = !threads || !up || thErr ? `<div class="pn-msg">${!up ? 'THREADS are live from the laptop. They show when the phone reaches it.' : esc(thErr) || 'Getting the threads from the laptop…'}</div>`
      : `<div class="hint">live from the laptop · ${threads.filter((t) => t.status === 'working').length} working · ${threads.filter((t) => t.status === 'waiting').length} need you</div>`
      + ([...threads].sort((a, b) => RANK.indexOf(a.status) - RANK.indexOf(b.status) || b.at - a.at).map((t) => `<div class="pn-note th-p ${RANK.includes(t.status) ? t.status : ''}"><b>${esc(t.title)}</b><span><i>${ST[t.status] || ''}</i> · ${ago(t.at)}${t.all ? ` · step ${t.done}/${t.all}` : ''}</span>${t.text ? `<span>${esc(t.text)}</span>` : ''}</div>`).join('') || '<div class="pn-msg">No active threads right now.</div>');
  }
  async function loadThreads() {
    clearTimeout(thTimer);
    const g = gen;
    if (UI.up()) {
      try { const r = await hs.call('phoneThreads'); if (g !== gen) return; threads = arr(r); thErr = ''; } catch (e) { thErr = e.message; }
    }
    if (!on() || now() !== 'threads') return;
    drawThreads();
    clearTimeout(thTimer);
    thTimer = setTimeout(() => { if (!document.hidden) loadThreads(); }, 10000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && on() && now() === 'threads') loadThreads(); });

  // ---------------- tabs, pull to refresh, the laptop coming and going ----------------
  addEventListener('hs-tab', (e) => {
    if (e.detail === 'more') $('.page[data-page="more"]').appendChild($('#rd-box')); // (GIG RADAR uses the same list)
    render();
    if (e.detail === 'claude') sync();
  });
  addEventListener('hs-refresh', (e) => {
    if (e.detail.tab !== 'claude') return;
    e.detail.wait.push(sync());
    if (now() === 'threads') e.detail.wait.push(loadThreads());
    if (now() === 'vault' || now() === 'experts') e.detail.wait.push(M.syncReads());
  });
  addEventListener('hs-up', (e) => { if (e.detail) sync(); if (on() && now() === 'threads') loadThreads(); });
  PhoneBox.on('wiped', () => { gen++; T = null; ready = Promise.resolve(); has = {}; view = null; threads = null; pick = q = ''; if (on()) $('#rd-sheet').classList.add('hidden'); render(); });
  render(); sync();
})();
