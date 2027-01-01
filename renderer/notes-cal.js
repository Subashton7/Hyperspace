// NOTES › CALENDAR on the laptop: MONTH, WEEK, DAY and AGENDA, quick add, click and drag, the event panel, repeats,
// to-dos with a due date and (only while the journal is unlocked) journal days. The logic is in cal-ops.js, the file
// and reminders in src/calendar.js. notes.js shows this in its ▦ CALENDAR tab (window.hsCal.mount) and gives it the
// few things it may know about the notes (window.hsNotesBridge). The phone has its own page (phone-cal.js).
(() => {
  if (!window.hs || hs.remote) return;
  const C = window.HSCalOps;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const api = (n, ...a) => hs.call(n, ...a);
  const plain = (e) => String((e && e.message) || e).replace(/^Error invoking remote method 'api': (Error: )?/, '');
  const B = () => window.hsNotesBridge || { ready: () => false, unlocked: () => false, days: () => new Map(), streaks: () => ({ cur: 0, best: 0, all: 0 }), has: () => false };
  const VIEWS = ['month', 'week', 'day', 'agenda'];
  const SNAP = 15; // minutes
  const KEY = 'hs-cal-view';

  // ---------- what is showing ----------
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } })();
  const V = { view: VIEWS.includes(saved.view) ? saved.view : 'month', day: C.todayKey(), mini: null, night: !!saved.night, todo: saved.todo !== false, journal: !!saved.journal, off: Array.isArray(saved.off) ? saved.off : [], strip: false, flash: null, more: 60, scroll: null };
  const remember = () => { try { localStorage.setItem(KEY, JSON.stringify({ view: V.view, night: V.night, todo: V.todo, journal: V.journal, off: V.off })); } catch {} };
  let S = C.shape({}), T = [], host = null, root = null, ED = null, today = C.todayKey(), loaded = false;
  let lastU = 0, rev = 0;
  const take = (r) => { rev = r.rev; S = C.shape(r); }; // (what the main process has, with its version number)
  const stamp = () => { lastU = Math.max(Date.now(), lastU + 1); return lastU; }; // (each change is newer than the one before)
  const $ = (s, el = root) => (el ? el.querySelector(s) : null);
  const $$ = (s, el = root) => (el ? [...el.querySelectorAll(s)] : []);
  const color = (catId) => C.catOf(S, catId).color;
  const liveCats = () => S.cats.filter((c) => !c.deleted);

  // ---------- data ----------
  async function load() {
    try { take(await api('calGet')); loaded = true; } catch (e) { toast(`COULDN'T OPEN THE CALENDAR: ${plain(e)}`, true); }
    draw();
  }
  async function loadTodos() {
    let s = null;
    try { s = await api('todoGet'); } catch {}
    T = s && Array.isArray(s.tasks) ? s.tasks.filter((t) => t && t.id && t.due && !isNaN(Date.parse(t.due))) : [];
    draw();
  }
  // the steps of a change: shown at once, then saved; UNDO puts every event it touched back as it was
  async function commit(steps, label, opt = {}) {
    if (!steps.length) return;
    const ids = new Set(steps.map((o) => (o.ev ? o.ev.id : o.id)).filter(Boolean));
    const before = new Map([...ids].map((id) => { const e = S.events.find((x) => x.id === id); return [id, e ? JSON.parse(JSON.stringify(e)) : null]; }));
    for (const o of steps) { try { C.apply(S, C.clean(o)); } catch {} }
    draw();
    if (label && opt.undo !== false) {
      undoBar(label, () => {
        const u = stamp(), back = [];
        for (const [id, e] of before) back.push(e && !e.deleted ? { a: 'add', u, ev: e } : { a: 'del', id, u });
        return commit(back, 'UNDONE', { undo: false });
      });
    } else if (label) undoBar(label, null);
    try { take(await api('calOps', steps)); draw(); }
    catch (e) { toast(`COULDN'T SAVE: ${plain(e)}`, true); load(); }
  }
  let barT = 0;
  function undoBar(text, undo, word = 'UNDO') {
    const b = $('.nc-undo'); if (!b) return;
    clearTimeout(barT);
    b.innerHTML = `<span>${esc(text)}</span>${undo ? `<button data-undo>${word}</button>` : ''}`;
    b.classList.add('on');
    b.onclick = (e) => { if (!e.target.closest('[data-undo]')) return; b.classList.remove('on'); undo(); };
    barT = setTimeout(() => b.classList.remove('on'), undo ? 9000 : 2500);
  }
  // a repeat was changed: only this day, this and later ones, or all of them? (a small menu where you are)
  function askScope(at, verb, run, allowOne = true) {
    const items = [...(allowOne ? [{ label: 'ONLY THIS ONE', run: () => run('one') }] : []), { label: 'THIS AND THE ONES AFTER', run: () => run('following') }, { label: 'ALL OF THEM', run: () => run('all') }];
    window.hsMenu({ clientX: at.x, clientY: at.y, preventDefault() {}, stopPropagation() {} }, items, verb);
  }
  const repeats = (o) => !!(o.ev.rrule || o.ev.series);

  // ---------- to-dos as calendar rows ----------
  const todoRow = (t) => {
    const k = C.fromMs(Date.parse(t.due));
    return { id: t.id, key: `todo:${t.id}`, start: k, end: C.addMin(k, 30), allDay: false, rid: C.dayOf(k), todo: t, ev: { title: t.text } };
  };
  const todoBetween = (from, to) => (V.todo ? T.map(todoRow).filter((o) => C.dayOf(o.start) >= from && C.dayOf(o.start) < to && (!o.todo.done || C.dayOf(o.start) >= C.addDays(today, -1))) : []);
  const events = (from, to) => C.expand(S, from, to, { cal: (e) => !V.off.includes(C.catOf(S, e.cal).id) });
  async function tickTodo(id, on) {
    const t = T.find((x) => x.id === id); if (t) { t.done = on; t.doneAt = Date.now(); } draw();
    try { await api('todoDockTick', 'task', id, on); } catch (e) { toast(`COULDN'T TICK IT: ${plain(e)}`, true); loadTodos(); }
  }

  // ---------- the page ----------
  function mount(el) {
    if (host === el && root && el.contains(root)) { refresh(); return; }
    host = el;
    el.innerHTML = `<div class="nc">
      <aside class="nc-side">
        <button class="nc-new" data-a="new">+ NEW EVENT</button>
        <div class="nc-mini"></div>
        <div class="nc-lay"></div>
        <div class="nc-foot"><button data-a="rem"></button><button data-a="imp" title="Bring in events from another calendar (.ics file)">IMPORT</button><button data-a="exp" title="Save your calendar as an .ics file in Downloads">EXPORT</button></div>
      </aside>
      <section class="nc-main">
        <div class="nc-quick"><div class="nc-qrow"><input type="text" maxlength="300" placeholder="gig at Echo sat 10pm-2am" spellcheck="true" autocomplete="off"><button data-a="add">ADD</button></div><div class="nc-prev"></div></div>
        <div class="nc-bar"><button class="nc-today" data-a="today">TODAY</button><button class="nc-arrow" data-a="prev" title="Back">‹</button><button class="nc-arrow" data-a="next" title="Forward">›</button><h2></h2><button class="nc-nightb" data-a="night" title="Show the night: 6 PM to 6 AM">NIGHT</button><div class="nc-views">${VIEWS.map((v) => `<button data-view="${v}">${v.toUpperCase()}</button>`).join('')}</div></div>
        <div class="nc-view"></div>
        <div class="nc-undo"></div>
      </section>
      <aside class="nc-ed hidden"></aside>
      <input type="file" class="nc-file" accept=".ics,text/calendar" hidden>
    </div>`;
    root = el.firstElementChild;
    wire();
    refresh();
  }
  async function refresh() { draw(); await load(); loadTodos(); }

  function wire() {
    root.addEventListener('click', onClick);
    root.addEventListener('contextmenu', onMenu);
    root.addEventListener('change', (e) => {
      const c = e.target;
      if (c.matches('[data-layer]')) { const k = c.dataset.layer; if (k === 'todo') V.todo = c.checked; else if (k === 'journal') V.journal = c.checked; else V.off = c.checked ? V.off.filter((x) => x !== k) : [...V.off, k]; remember(); draw(); }
      if (c.matches('.nc-file')) importFile(c);
    });
    const q = $('.nc-quick input');
    q.addEventListener('input', preview);
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); quickAdd(); } if (e.key === 'Escape') { q.value = ''; preview(); q.blur(); } });
    q.addEventListener('focus', preview);
    $('.nc-view').addEventListener('pointerdown', onDown);
    let rt = 0;
    new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { if (root.offsetParent && V.view === 'month') draw(); }, 60); }).observe($('.nc-view'));
  }
  function title() {
    const p = C.split(V.day), tight = root.clientWidth < 960; // (a small window: no room for the year)
    if (V.view === 'month') return `${C.MONTH[p.m - 1]} ${p.y}`;
    if (V.view === 'day') return tight ? C.fmtDay(V.day) : `${C.fmtDay(V.day)}, ${p.y}`;
    if (V.view === 'week') { const a = C.split(C.weekStart(V.day)), b = C.split(C.addDays(C.weekStart(V.day), 6)); if (tight) return `${C.MON[a.m - 1]} ${a.d} – ${a.m === b.m ? '' : `${C.MON[b.m - 1]} `}${b.d}`; return a.m === b.m ? `${C.MON[a.m - 1]} ${a.d} – ${b.d}, ${b.y}` : `${C.MON[a.m - 1]} ${a.d}${a.y !== b.y ? `, ${a.y}` : ''} – ${C.MON[b.m - 1]} ${b.d}, ${b.y}`; }
    return V.day === today ? 'Coming up' : `From ${C.fmtDay(V.day)}, ${p.y}`;
  }
  let drawing = 0, drawT = 0;
  function draw() { cancelAnimationFrame(drawing); clearTimeout(drawT); drawing = requestAnimationFrame(drawNow); drawT = setTimeout(drawNow, 150); } // (the timer: a window that isn't painting right now)
  function drawNow() {
    cancelAnimationFrame(drawing); clearTimeout(drawT);
    if (!root || !root.isConnected || (DG && DG.on)) return;
    if (!root.offsetParent) return; // (not showing: drawn when it is)
    today = C.todayKey();
    if (!V.mini || !V.mini.startsWith(V.day.slice(0, 7))) { if (!V.miniOwn) V.mini = V.day; }
    $('.nc-bar h2').textContent = title();
    $$('.nc-views button').forEach((b) => b.classList.toggle('on', b.dataset.view === V.view));
    $('.nc-nightb').classList.toggle('hidden', V.view !== 'week' && V.view !== 'day');
    $('.nc-nightb').classList.toggle('on', V.night);
    $('.nc-today').classList.toggle('on', V.view === 'month' ? V.day.slice(0, 7) === today.slice(0, 7) : V.view === 'week' ? C.weekStart(V.day) === C.weekStart(today) : V.day === today);
    drawMini(); drawLayers();
    const el = $('.nc-view');
    if (V.view !== (el.dataset.view || '')) { el.innerHTML = ''; el.dataset.view = V.view; V.scroll = null; }
    el.className = `nc-view v-${V.view}`;
    if (V.view === 'month') drawMonth(el);
    else if (V.view === 'agenda') drawAgenda(el);
    else drawGrid(el);
    if (ED && !ED.isNew) $$('[data-key]', el).forEach((x) => { if (x.dataset.key === ED.o.key) x.classList.add('sel'); });
    if (V.flash) { const f = $$('[data-key]', el).filter((x) => x.dataset.key === V.flash); if (f.length) { f.forEach((x) => x.classList.add('flash')); f[0].scrollIntoView({ block: 'nearest' }); setTimeout(() => { if (V.flash) { V.flash = null; } }, 1800); } }
  }

  // ---------- the small month ----------
  function drawMini() {
    const el = $('.nc-mini'), p = C.split(V.mini || V.day), first = C.dkey(p.y, p.m, 1), a = C.weekStart(first), b = C.addDays(a, 42);
    const busy = new Set();
    for (const o of events(a, b)) { const z = C.lastDay(o); for (let d = C.dayOf(o.start) < a ? a : C.dayOf(o.start); d <= z && d < b; d = C.addDays(d, 1)) busy.add(d); }
    for (const o of todoBetween(a, b)) if (!o.todo.done) busy.add(C.dayOf(o.start));
    const inView = (d) => (V.view === 'week' ? C.weekStart(d) === C.weekStart(V.day) : V.view === 'day' || V.view === 'agenda' ? d === V.day : false);
    let h = `<div class="nc-mhead"><button data-mini="-1" title="Month before">‹</button><b>${C.MONTH[p.m - 1]} ${p.y}</b><button data-mini="1" title="Next month">›</button></div><div class="nc-mgrid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w) => `<i>${w}</i>`).join('')}`;
    for (let d = a; d < b; d = C.addDays(d, 1)) h += `<button data-go="${d}" class="${d.slice(0, 7) !== first.slice(0, 7) ? 'off ' : ''}${d === today ? 'today ' : ''}${inView(d) ? 'on ' : ''}${busy.has(d) ? 'nc-busy' : ''}">${+d.slice(8)}</button>`;
    el.innerHTML = `${h}</div>`;
  }
  // ---------- layers: categories, to-dos, journal ----------
  let editCat = null; // the category being renamed ('new' = a new one)
  function drawLayers() {
    if (editCat && $('.nc-cedit')) return; // (typing a name: leave it alone)
    const el = $('.nc-lay'), j = B().unlocked();
    let h = liveCats().map((c) => (editCat === c.id ? catForm(c) : `<div class="nc-l"><label style="--c:${c.color}"><input type="checkbox" data-layer="${esc(c.id)}" ${V.off.includes(c.id) ? '' : 'checked'}><span class="nc-box"></span><span>${esc(c.name)}</span></label><button class="nc-le" data-cat="${esc(c.id)}" title="Rename or change the colour">✎</button></div>`)).join('');
    h += editCat === 'new' ? catForm({ id: 'new', name: '', color: C.CAT_COLORS[liveCats().length % C.CAT_COLORS.length] }) : '<button class="nc-addcat" data-a="newcat">+ CATEGORY</button>';
    h += `<hr><div class="nc-l"><label style="--c:var(--g)"><input type="checkbox" data-layer="todo" ${V.todo ? 'checked' : ''}><span class="nc-box"></span><span>To-dos</span></label></div>`;
    h += `<div class="nc-l"><label style="--c:var(--g-hot)"><input type="checkbox" data-layer="journal" ${V.journal ? 'checked' : ''}><span class="nc-box"></span><span>Journal</span></label>${V.journal && !j ? '<button class="nc-le show" data-a="unlock">UNLOCK</button>' : ''}</div>`;
    if (V.journal && j) { const s = B().streaks(); h += `<div class="nc-streak"><span><b>${s.cur}</b> day streak</span><span><b>${s.best}</b> best</span><span><b>${s.all}</b> entries</span></div>`; }
    el.innerHTML = h;
    const inp = $('.nc-cedit input'); if (inp) { inp.focus(); inp.select(); }
    $('[data-a="rem"]').textContent = `REMINDERS ${S.settings.reminders === false ? 'OFF' : 'ON'}`;
    $('[data-a="rem"]').classList.toggle('off', S.settings.reminders === false);
  }
  const catForm = (c) => `<div class="nc-cedit" data-cid="${esc(c.id)}"><input type="text" maxlength="40" value="${esc(c.name)}" placeholder="name"><div class="nc-sw">${C.CAT_COLORS.map((x) => `<button data-sw="${x}" class="${x === c.color ? 'on' : ''}" style="--c:${x}"></button>`).join('')}</div><div class="nc-cbtns"><button data-a="catok">SAVE</button>${c.id !== 'new' && liveCats().length > 1 ? '<button data-a="catdel" class="bad">DELETE</button>' : ''}<button data-a="catno">✕</button></div></div>`;
  function saveCat(form) {
    const name = $('input', form).value.trim(), id = form.dataset.cid, sw = $('.nc-sw .on', form);
    if (!name) { $('input', form).focus(); return; }
    editCat = null;
    const isNew = id === 'new', cid = isNew ? C.newId() : id;
    form.remove();
    commit([{ a: 'cat', u: stamp(), cat: { id: cid, name, color: sw ? sw.dataset.sw : null } }], null);
  }

  // ---------- journal marks ----------
  const jDays = () => (V.journal ? B().days() : new Map());
  const jMark = (d, days) => (V.journal && B().unlocked() && d <= today ? `<button class="nc-j${days.has(d) ? ' has' : ''}" data-j="${d}" title="${days.has(d) ? 'Open this day\'s journal entry' : 'Start a journal entry for this day'}">✎</button>` : '');

  // ---------- MONTH ----------
  function drawMonth(el) {
    const p = C.split(V.day), first = C.dkey(p.y, p.m, 1), a = C.weekStart(first);
    const weeks = Math.ceil((C.numOfKey(first) - C.numOfKey(a) + C.dim(p.y, p.m)) / 7), b = C.addDays(a, weeks * 7);
    const hh = el.clientHeight - 26, rowH = hh / weeks, rows = Math.max(2, Math.floor((rowH - 28) / 22));
    const occ = [...events(a, b), ...todoBetween(a, b)], days = jDays();
    let h = `<div class="nc-dows">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((w) => `<span>${w}</span>`).join('')}</div><div class="nc-weeks">`;
    for (let w = 0; w < weeks; w++) {
      const wk = C.addDays(a, w * 7);
      const R = C.weekRow(occ.filter((o) => C.dayOf(o.start) < C.addDays(wk, 7) && C.lastDay(o) >= wk), wk, rows);
      h += `<div class="nc-wk" style="--rows:${rows}">`;
      for (let i = 0; i < 7; i++) {
        const d = R.cells[i].day, off = d.slice(0, 7) !== first.slice(0, 7);
        h += `<div class="nc-d${off ? ' off' : ''}${d === today ? ' today' : ''}${i > 4 ? ' we' : ''}" data-day="${d}" style="grid-column:${i + 1}"><button class="nc-n" data-dayview="${d}">${+d.slice(8) === 1 ? `${C.MON[+d.slice(5, 7) - 1]} 1` : +d.slice(8)}</button>${jMark(d, days)}</div>`;
      }
      h += '<div class="nc-items">';
      for (const x of R.bars) h += chip(x.o, `grid-column:${x.a + 1} / ${x.b + 2};grid-row:${x.lane + 2}`, `bar${x.contL ? ' cl' : ''}${x.contR ? ' cr' : ''}`);
      R.cells.forEach((c, i) => {
        for (const it of c.items) h += chip(it.o, `grid-column:${i + 1};grid-row:${it.row + 2}`, 'one');
        if (c.more) h += `<button class="nc-more" data-dayview="${c.day}" style="grid-column:${i + 1};grid-row:${rows + 1}">+${c.more} more</button>`;
      });
      h += '</div></div>';
    }
    el.innerHTML = `${h}</div>`;
  }
  // one thing in a month cell or the all-day strip
  function chip(o, style, cls) {
    if (o.todo) return `<div class="nc-todo one${o.todo.done ? ' done' : ''}" data-key="${esc(o.key)}" style="${style}" title="${esc(`${o.todo.text} · due ${C.fmtTime(o.start)}`)}"><input type="checkbox" data-tick="${esc(o.todo.id)}" ${o.todo.done ? 'checked' : ''}><span data-todo="${esc(o.todo.id)}">${esc(o.todo.text)}</span></div>`;
    const past = (o.allDay ? C.lastDay(o) < today : o.end < C.fromMs(Date.now())) ? ' past' : '';
    const t = o.ev.title || '(No title)';
    return `<div class="nc-ev ${cls}${past}${V.flash === o.key ? ' flash' : ''}" data-key="${esc(o.key)}" style="${style};--c:${color(o.ev.cal)}" title="${esc(`${t} · ${C.describe(o)}${o.ev.location ? ` · ${o.ev.location}` : ''}`)}">${cls.startsWith('bar') ? '' : `<i></i><em>${C.fmtTime(o.start, true)}</em>`}<b>${esc(t)}</b>${C.noteOf(o) ? '<u title="Has a note">≡</u>' : ''}</div>`;
  }

  // ---------- WEEK and DAY ----------
  const HH = () => (V.night ? 60 : 48); // px for an hour
  const win = (d) => { const w0 = C.wall(`${d}T00:00`) + (V.night ? 18 * 60 : 0); return [w0, w0 + (V.night ? 720 : 1440)]; }; // the minutes a column covers
  const cols = () => { if (V.view === 'day') return [V.day]; const a = C.weekStart(V.day); return Array.from({ length: 7 }, (_, i) => C.addDays(a, i)); };
  function drawGrid(el) {
    const D = cols(), a = D[0], b = C.addDays(D[D.length - 1], 1), hh = HH(), len = V.night ? 720 : 1440;
    const all = events(C.addDays(a, -1), C.addDays(b, 1)), days = jDays();
    // the strip on top: all-day things, things longer than a day, to-dos due
    const bars = all.filter((o) => C.isBar(o) && C.dayOf(o.start) < b && C.lastDay(o) >= a);
    const todos = todoBetween(a, b).map((o) => ({ ...o, allDay: true, start: C.dayOf(o.start), end: C.addDays(C.dayOf(o.start), 1), due: o.start }));
    const top = [...bars, ...todos], MAXR = V.strip ? 99 : 3;
    const R = V.view === 'week' ? C.weekRow(top, a, MAXR) : { bars: top.slice(0, MAXR === 99 ? 99 : top.length > 3 ? 2 : 3).map((o, i) => ({ o, a: 0, b: 0, lane: i, contL: C.dayOf(o.start) < a, contR: C.lastDay(o) > a })), cells: [{ day: a, items: [], more: MAXR !== 99 && top.length > 3 ? top.length - 2 : 0 }] };
    const nrow = Math.max(1, ...R.bars.map((x) => x.lane + 1), R.cells.some((c) => c.more) ? MAXR : 1);
    let h = `<div class="nc-heads" style="--n:${D.length}"><span class="nc-gut"></span>${D.map((d) => `<div class="nc-head${d === today ? ' today' : ''}"><button data-dayview="${d}"><span>${C.DOW[C.dowOf(d)]}</span><b>${+d.slice(8)}</b></button>${jMark(d, days)}</div>`).join('')}</div>`;
    h += `<div class="nc-strip" style="--n:${D.length};--rows:${nrow}"><span class="nc-gut">${V.strip ? '<button data-a="strip" title="Show less">▴</button>' : ''}</span><div class="nc-sgrid">${D.map((d, i) => `<div class="nc-sd" data-sday="${d}" style="grid-column:${i + 1}"></div>`).join('')}`;
    for (const x of R.bars) h += x.o.todo ? chip({ ...x.o, start: x.o.due }, `grid-column:${x.a + 1} / ${x.b + 2};grid-row:${x.lane + 1}`, 'one') : chip(x.o, `grid-column:${x.a + 1} / ${x.b + 2};grid-row:${x.lane + 1}`, `bar${x.contL ? ' cl' : ''}${x.contR ? ' cr' : ''}`);
    R.cells.forEach((c, i) => { if (c.more) h += `<button class="nc-more" data-a="strip" style="grid-column:${i + 1};grid-row:${MAXR}">+${c.more} more</button>`; });
    h += '</div></div><div class="nc-scroll"><div class="nc-hours" style="--hh:' + hh + 'px;--hrs:' + len / 60 + ';--n:' + D.length + '"><div class="nc-gutc">';
    const h0 = V.night ? 18 : 0;
    for (let k = 1; k < len / 60; k++) h += `<span style="top:${k * hh}px">${C.fmtTime(`2000-01-01T${C.pad((h0 + k) % 24)}:00`, true)}</span>`;
    h += '</div>';
    const nowW = C.wall(C.fromMs(Date.now()));
    for (const d of D) {
      const [w0, w1] = win(d), list = [];
      for (const o of all) {
        if (C.isBar(o)) continue;
        const s = C.wall(o.start), e = C.wall(o.end);
        if (s >= w1 || e <= w0) continue;
        const ps = Math.max(s, w0) - w0, pe = Math.min(e, w1) - w0;
        list.push({ id: o.key, o, s: ps, e: Math.max(pe, ps + 24), rs: ps, re: pe, up: s < w0, down: e > w1 });
      }
      const L = C.columns(list), hide = new Map();
      h += `<div class="nc-col${d === today ? ' today' : ''}${[0, 6].includes(C.dowOf(d)) ? ' we' : ''}" data-col="${d}">`;
      for (const it of list) {
        const pos = L.get(it.id), maxc = V.view === 'day' ? 8 : 4;
        if (pos.cols > maxc && pos.col >= maxc - 1) { hide.set(pos.k, { n: (hide.get(pos.k)?.n || 0) + 1, s: Math.min(hide.get(pos.k)?.s ?? 1e9, it.s) }); continue; }
        const n = Math.min(pos.cols, maxc), top2 = it.rs / 60 * hh, ht = Math.max(18, (it.re - it.rs) / 60 * hh - 2), o = it.o;
        const past = C.wall(o.end) < nowW ? ' past' : '', small = ht < 42;
        h += `<div class="nc-ev tb${small ? ' sm' : n > 2 && V.view === 'week' ? ' nar' : ''}${it.up ? ' up' : ''}${it.down ? ' down' : ''}${past}" data-key="${esc(it.id)}" style="top:${top2}px;height:${ht}px;left:calc(${pos.col / n * 100}% + 1px);width:calc(${100 / n}% - 3px);--c:${color(o.ev.cal)}" title="${esc(`${o.ev.title || '(No title)'} · ${C.describe(o)}${o.ev.location ? ` · ${o.ev.location}` : ''}`)}"><b>${esc(o.ev.title || '(No title)')}</b>${C.noteOf(o) ? '<u title="Has a note">≡</u>' : ''}<em>${it.up ? `till ${C.fmtTime(o.end, true)}` : small ? C.fmtTime(o.start, true) : `${C.fmtTime(o.start, true)} – ${C.fmtTime(o.end, true)}`}</em>${o.ev.location && ht >= 58 ? `<span>${esc(o.ev.location)}</span>` : ''}<div class="nc-rs"></div></div>`;
      }
      for (const [, x] of hide) h += `<button class="nc-more tb" data-dayview="${d}" style="top:${x.s / 60 * hh}px;left:75%;width:25%">+${x.n}</button>`;
      if (nowW >= w0 && nowW < w1) h += `<div class="nc-now" style="top:${(nowW - w0) / 60 * hh}px"></div>`;
      h += '</div>';
    }
    h += '</div></div>';
    const sc = $('.nc-scroll', el), keep = sc ? sc.scrollTop : V.scroll;
    el.innerHTML = h;
    const sc2 = $('.nc-scroll', el);
    if (keep == null) { // first look: from a bit before now (or the first thing of the day, or 8 AM)
      let at = V.night ? 0 : 8 * 60;
      if (!V.night && D.includes(today)) at = Math.max(0, nowW - win(today)[0] - 120);
      else if (!V.night) { const firsts = all.filter((o) => !C.isBar(o) && C.dayOf(o.start) >= a && C.dayOf(o.start) < b).map((o) => C.wall(o.start) % 1440); if (firsts.length) at = Math.min(8 * 60, ...firsts) - 30; }
      sc2.scrollTop = Math.max(0, at / 60 * hh - 10);
    } else sc2.scrollTop = keep;
    V.scroll = sc2.scrollTop;
    sc2.addEventListener('scroll', () => { V.scroll = sc2.scrollTop; }, { passive: true });
  }

  // ---------- AGENDA ----------
  function drawAgenda(el) {
    const a = V.day, b = C.addDays(a, V.more), days = jDays();
    const list = [...events(a, b), ...todoBetween(a, b)], by = new Map();
    for (const o of list) { const d = C.dayOf(o.start) < a ? a : C.dayOf(o.start); (by.get(d) || by.set(d, []).get(d)).push(o); }
    if (V.journal && B().unlocked()) for (const [d] of days) if (d >= a && d < b && !by.has(d)) by.set(d, []);
    if (a === today && !by.has(today)) by.set(today, []);
    const word = (d) => (d === today ? 'TODAY' : d === C.addDays(today, 1) ? 'TOMORROW' : '');
    let h = '<div class="nc-ag">';
    for (const d of [...by.keys()].sort()) {
      const items = by.get(d).sort((x, y) => (y.allDay - x.allDay) || (x.start < y.start ? -1 : 1));
      h += `<div class="nc-agd${d === today ? ' today' : ''}" data-agday="${d}"><div class="nc-agh"><button data-dayview="${d}"><b>${+d.slice(8)}</b><span>${C.DOW[C.dowOf(d)]} · ${C.MON[+d.slice(5, 7) - 1]}${d.slice(0, 4) !== today.slice(0, 4) ? ` ${d.slice(0, 4)}` : ''}</span></button>${word(d) ? `<i>${word(d)}</i>` : ''}${jMark(d, days)}</div><div class="nc-agl">`;
      if (!items.length) h += '<div class="nc-agn">Nothing on</div>';
      for (const o of items) {
        if (o.todo) { h += `<div class="nc-agr todo${o.todo.done ? ' done' : ''}" data-key="${esc(o.key)}"><em>${C.fmtTime(o.start, true)}</em><input type="checkbox" data-tick="${esc(o.todo.id)}" ${o.todo.done ? 'checked' : ''}><b data-todo="${esc(o.todo.id)}">${esc(o.todo.text)}</b></div>`; continue; }
        const past = (o.allDay ? C.lastDay(o) < today : o.end < C.fromMs(Date.now())) ? ' past' : '';
        const when = o.allDay ? (C.lastDay(o) > C.dayOf(o.start) ? `to ${C.fmtDay(C.lastDay(o))}` : 'All day') : C.dayOf(o.start) < d ? `till ${C.fmtTime(o.end, true)}` : `${C.fmtTime(o.start, true)} – ${C.fmtTime(o.end, true)}`;
        h += `<div class="nc-agr ev${past}" data-key="${esc(o.key)}" style="--c:${color(o.ev.cal)}"><em>${when}</em><i></i><b>${esc(o.ev.title || '(No title)')}</b>${o.ev.location ? `<span>${esc(o.ev.location)}</span>` : ''}${C.noteOf(o) ? '<u title="Has a note">≡</u>' : ''}</div>`;
      }
      h += '</div></div>';
    }
    const keep = el.scrollTop;
    el.innerHTML = `${h}<button class="nc-load" data-a="more">SHOW ${V.more < 365 ? 'MORE' : 'EVEN MORE'}</button></div>`;
    el.scrollTop = keep;
  }

  // ---------- quick add ----------
  let Q = null;
  function preview() {
    const inp = $('.nc-quick input'), el = $('.nc-prev'), t = inp.value;
    if (!t.trim()) { Q = null; el.innerHTML = ''; return; }
    Q = C.parseOn(t, V.view === 'day' ? V.day : null);
    const c = C.catOf(S, Q.cal || lastCat());
    el.innerHTML = `<i style="--c:${c.color}"></i><b>${esc(Q.title || '(No title)')}</b><span>${esc(Q.preview)}</span>${Q.guessNote ? `<em>${esc(Q.guessNote)}</em>` : ''}`;
  }
  const lastCat = () => { try { const id = localStorage.getItem('hs-cal-lastcat'); if (liveCats().some((c) => c.id === id)) return id; } catch {} return liveCats()[0].id; };
  function quickAdd() {
    const inp = $('.nc-quick input');
    if (!inp.value.trim()) { inp.focus(); return; }
    const r = C.parseOn(inp.value, V.view === 'day' ? V.day : null);
    const ev = newEvent({ title: r.title, start: r.start, end: r.end, allDay: r.allDay, rrule: r.rrule, location: r.location, cal: r.cal || lastCat() });
    inp.value = ''; preview();
    addNew(ev);
  }
  const newEvent = (o) => C.cleanEvent({ id: C.newId(), remind: o.allDay ? null : S.settings.remindDefault, ...o });
  function addNew(ev) {
    V.flash = `${ev.id}|${C.dayOf(ev.start)}`;
    V.day = C.dayOf(ev.start); V.miniOwn = false; if (V.off.includes(ev.cal)) { V.off = V.off.filter((x) => x !== ev.cal); remember(); }
    if (V.view === 'week' || V.view === 'day') V.scroll = Math.max(0, (C.wall(ev.start) - win(V.day)[0]) / 60 * HH() - 120);
    commit([{ a: 'add', u: stamp(), ev }], `ADDED · ${C.describe(ev)}`);
  }

  // ---------- the event panel (no pop-up: a panel on the right) ----------
  const occOf = (key) => {
    const [id, rid] = String(key).split('|');
    const e = S.events.find((x) => x.id === id && !x.deleted) || null;
    if (!e) return null;
    return C.expand({ ...S, events: S.events }, C.addDays(rid, -1), C.addDays(rid, 367), { cal: (x) => x.id === id || x.series === id }).find((o) => o.key === key) || null;
  };
  function openEd(o) {
    const was = dirty() ? ED : null;
    const isNew = !o.ev.created && !S.events.some((e) => e.id === o.ev.id);
    ED = { o, isNew, touched: {}, menu: null, d: { title: o.ev.title || '', start: o.start, end: o.end, allDay: !!o.allDay, location: o.ev.location || '', notes: o.ev.notes || '', cal: o.ev.cal || lastCat(), remind: o.ev.remind ?? null, rrule: o.ev.series ? (S.events.find((e) => e.id === o.ev.series) || {}).rrule || null : o.ev.rrule || null } };
    ED.was = JSON.stringify(ED.d);
    drawEd();
    if (isNew) { const t = $('.nc-ed [name="title"]'); t.focus(); }
    if (was && (was.d.title || !was.isNew)) undoBar('NOT SAVED', () => { ED = was; ED.menu = null; drawEd(); }, 'KEEP EDITING');
  }
  function openNew(d) { // d: {start, end, allDay}
    const cal = lastCat();
    openEd({ id: 'new', key: 'new', rid: C.dayOf(d.start), start: d.start, end: d.end, allDay: !!d.allDay, ev: { id: C.newId(), title: '', cal, remind: d.allDay ? null : S.settings.remindDefault, ...d } });
  }
  // the cross or Esc; changes that weren't saved can be had back for a few seconds
  function leaveEd() { const was = dirty() ? ED : null; closeEd(); if (was) undoBar('NOT SAVED', () => { ED = was; ED.menu = null; drawEd(); }, 'KEEP EDITING'); }
  function closeEd() { ED = null; const p = $('.nc-ed'); p.classList.add('hidden'); p.innerHTML = ''; root.classList.remove('ed-on'); draw(); }
  const dirty = () => ED && JSON.stringify(ED.d) !== ED.was;

  const REPEATS = (start) => [...C.repeatChoices(start), ['c', 'Custom…', 'custom']];
  const core = (r) => C.ruleKey(r, ED.d.start);
  function drawEd() {
    const d = ED.d, o = ED.o, p = $('.nc-ed'), opts = REPEATS(d.start), cr = core(d.rrule);
    let sel = opts.find((x) => x[2] !== 'custom' && core(x[2]) === cr); if (!sel) sel = opts[opts.length - 1];
    if (ED.custom && d.rrule) sel = opts[opts.length - 1];
    const part = !!o.ev.series;
    const noteId = !ED.isNew && C.noteOf(o), gig = d.cal === 'gigs' || /^gigs?$/i.test(C.catOf(S, d.cal).name);
    const tf = (k) => `<span class="nc-tf"><input type="text" name="${k}t" maxlength="9" autocomplete="off" value="${C.fmtTime(d[k], true)}"></span>`;
    p.innerHTML = `<div class="nc-edh"><b>${ED.isNew ? 'NEW EVENT' : 'EVENT'}</b><button data-ed="close" title="Close">✕</button></div>
      <div class="nc-edb">
        <input class="nc-t" name="title" maxlength="200" placeholder="Title" value="${esc(d.title)}" autocomplete="off">
        <div class="nc-hint"></div>
        <label class="nc-ad"><input type="checkbox" name="allDay" ${d.allDay ? 'checked' : ''}><span class="nc-box"></span>All day</label>
        <div class="nc-when${d.allDay ? '' : ' timed'}"><input type="date" name="startd" value="${C.dayOf(d.start)}">${d.allDay ? '' : tf('start')}<i>to</i>${d.allDay ? `<input type="date" name="endd" value="${C.addDays(C.dayOf(d.end), -1)}">` : `${tf('end')}<span class="nc-nd">${C.numOfKey(C.dayOf(d.end)) - C.numOfKey(C.dayOf(d.start)) >= 1 ? (C.numOfKey(C.dayOf(d.end)) - C.numOfKey(C.dayOf(d.start)) === 1 ? 'next day' : `+${C.numOfKey(C.dayOf(d.end)) - C.numOfKey(C.dayOf(d.start))} days`) : ''}</span>`}</div>
        <select name="repeat" ${part ? 'disabled title="One changed day of a repeat"' : ''}>${opts.map((x) => `<option value="${x[0]}" ${x === sel ? 'selected' : ''}>${esc(x[0] === 'c' && sel[0] === 'c' && d.rrule ? C.ruleText({ ...d.rrule, until: undefined, count: undefined }, d.start).replace(/^e/, 'E') : x[1])}</option>`).join('')}</select>
        <div class="nc-rep">${d.rrule && !part ? repeatMore(sel[0]) : ''}</div>
        <input name="location" maxlength="200" placeholder="Where" value="${esc(d.location)}" autocomplete="off">
        <div class="nc-cats">${liveCats().map((c) => `<button data-cal="${esc(c.id)}" class="${C.catOf(S, d.cal).id === c.id ? 'on' : ''}" style="--c:${c.color}"><i></i>${esc(c.name)}</button>`).join('')}</div>
        <select name="remind">${C.remindChoices(d.remind, d.allDay).map(([v, l]) => `<option value="${v}" ${String(v) === String(d.remind ?? '') ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <textarea name="notes" rows="3" maxlength="8000" placeholder="Notes">${esc(d.notes)}</textarea>
        ${ED.isNew ? '' : `<button class="nc-note" data-ed="note">${noteId && B().has(noteId) ? 'OPEN NOTE' : gig ? 'MAKE A GIG SHEET' : 'MAKE A NOTE'}</button>`}
      </div>
      <div class="nc-edf">${ED.menu ? `<span>${ED.menu === 'del' ? 'Delete' : 'Change'}</span>${ED.menu === 'del' || !ED.ruleChanged ? `<button data-scope="one">ONLY THIS ONE</button>` : ''}<button data-scope="following">THIS AND THE ONES AFTER</button><button data-scope="all">ALL OF THEM</button><button data-scope="">CANCEL</button>` : `<button class="nc-save" data-ed="save">${ED.isNew ? 'ADD' : 'SAVE'}</button>${ED.isNew ? '' : '<button class="bad" data-ed="del">DELETE</button>'}`}</div>`;
    $$('.nc-view [data-key]').forEach((x) => x.classList.toggle('sel', !ED.isNew && x.dataset.key === o.key));
    p.classList.remove('hidden', 'smart'); p.classList.toggle('scoped', !!ED.menu);
    root.classList.add('ed-on');
    wireEd(p);
  }
  // the second row of a repeat: the custom rule, and when it ends
  function repeatMore(kind) {
    const r = ED.d.rrule, ends = r.until ? 'until' : r.count ? 'count' : '';
    const unit = { DAILY: 'days', WEEKLY: 'weeks', MONTHLY: 'months', YEARLY: 'years' }[r.freq];
    const c = kind === 'c' ? `<div class="nc-cust"><span>Every</span><input type="number" name="ri" min="1" max="99" value="${r.interval || 1}"><select name="ru">${[['DAILY', 'days'], ['WEEKLY', 'weeks'], ['MONTHLY', 'months'], ['YEARLY', 'years']].map(([v, l]) => `<option value="${v}" ${l === unit ? 'selected' : ''}>${l}</option>`).join('')}</select></div>${r.freq === 'WEEKLY' ? `<div class="nc-wds">${['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].map((w) => `<button data-wd="${w}" class="${(r.byday || [C.WD[C.dowOf(C.dayOf(ED.d.start))]]).includes(w) ? 'on' : ''}">${C.DOW[C.WD.indexOf(w)][0]}</button>`).join('')}</div>` : ''}` : '';
    return `${c}<div class="nc-ends"><select name="ends"><option value="">Forever</option><option value="until" ${ends === 'until' ? 'selected' : ''}>Until a date</option><option value="count" ${ends === 'count' ? 'selected' : ''}>A number of times</option></select>${ends === 'until' ? `<input type="date" name="until" value="${r.until}">` : ends === 'count' ? `<input type="number" name="count" min="1" max="999" value="${r.count}">` : ''}</div>`;
  }
  function wireEd(p) {
    const d = ED.d, f = (n) => p.querySelector(`[name="${n}"]`), redraw = (focus) => { drawEd(); if (focus) { const el = $(`.nc-ed [name="${focus}"]`); if (el) { el.focus(); if (el.select && el.type !== 'date' && el.type !== 'time' && el.type !== 'number') { const v = el.value; el.value = ''; el.value = v; } } } };
    const title = f('title');
    const hint = () => {
      const s = ED.smart;
      p.classList.toggle('smart', !!(s && s.timeGiven && !ED.touched.time)); // (the line under the title says when)
      p.querySelector('.nc-hint').textContent = s ? [s.timeGiven && !ED.touched.time ? C.describe(s, C.toMs(`${C.dayOf(ED.o.start)}T00:00`)) : '', s.rrule && !ED.touched.rule ? C.ruleText(s.rrule, s.start) : '', s.location && !ED.touched.loc ? s.location : ''].filter(Boolean).join(' · ') : '';
    };
    hint();
    title.addEventListener('input', () => {
      d.title = title.value;
      if (!ED.isNew) return;
      if (!ED.touched.cal) { // "gig …" is a Gig, "dentist" is Health, until you pick one yourself
        const g = C.guessCat(title.value); ED.cal0 = ED.cal0 || d.cal; d.cal = g && liveCats().some((c) => c.id === g) ? g : ED.cal0;
        p.querySelectorAll('[data-cal]').forEach((b) => b.classList.toggle('on', b.dataset.cal === C.catOf(S, d.cal).id));
      }
      // typing "gig at Echo 10pm-2am" as the title fills in the rest
      const r = C.parse(title.value, C.toMs(`${C.dayOf(ED.o.start)}T00:00`));
      ED.smart = !r.empty && !r.dayGiven && (r.timeGiven || r.rrule || r.location) ? r : null;
      if (!ED.touched.remind) { d.remind = !d.allDay || (ED.smart && ED.smart.timeGiven) ? S.settings.remindDefault : null; f('remind').value = d.remind === null ? '' : String(d.remind); }
      hint();
    });
    f('allDay').addEventListener('change', (e) => {
      ED.touched.time = true;
      d.allDay = e.target.checked;
      if (d.allDay) { d.start = C.dayOf(d.start); d.end = C.addDays(C.dayOf(ED.o.allDay ? d.end : d.start), ED.o.allDay ? 0 : 1); if (d.end <= d.start) d.end = C.addDays(d.start, 1); }
      else { const t = ED.o.allDay ? nextHour(d.start) : C.timeOf(ED.o.start) || '12:00'; d.start = `${C.dayOf(d.start)}T${t}`; d.end = C.addMin(d.start, ED.o.allDay ? 60 : Math.max(15, C.wall(ED.o.end) - C.wall(ED.o.start))); if (d.remind === null && ED.isNew && !ED.touched.remind) d.remind = S.settings.remindDefault; }
      redraw('allDay');
    });
    f('startd').addEventListener('change', (e) => {
      const v = e.target.value; if (!C.validDay(v)) return;
      ED.touched.time = true;
      const mv = C.numOfKey(v) - C.numOfKey(C.dayOf(d.start)); // the end moves along
      d.start = C.addDays(d.start, mv); d.end = C.addDays(d.end, mv); redraw('startd');
    });
    f('endd')?.addEventListener('change', (e) => { const v = e.target.value; if (!C.validDay(v)) return; ED.touched.time = true; d.end = C.addDays(v < C.dayOf(d.start) ? C.dayOf(d.start) : v, 1); redraw('endd'); });
    // a time: type it any way ("10pm", "22:30", "2") or pick it from the list under the box
    const time = (k) => {
      const el = f(`${k}t`); if (!el) return;
      const put = (v) => {
        ED.touched.time = true;
        if (k === 'start') { const len = C.wall(d.end) - C.wall(d.start); d.start = `${C.dayOf(d.start)}T${v}`; d.end = C.addMin(d.start, len); }
        else { d.end = `${C.dayOf(d.start)}T${v}`; if (d.end <= d.start) d.end = C.addDays(d.end, 1); } // (2 AM after 10 PM = the next day)
      };
      const l = document.createElement('div'); l.className = 'nc-tl hidden'; el.parentElement.appendChild(l);
      const fill = () => {
        const s0 = C.wall(d.start), one = (t, extra) => `<button data-t="${t}" class="${t === C.timeOf(d[k]) ? 'on' : ''}">${C.fmtTime(`2000-01-01T${t}`, true)}${extra ? `<i>${extra}</i>` : ''}</button>`;
        let h = '';
        if (k === 'end') for (let m = 30; m <= 720; m += 30) h += one(C.timeOf(C.fromWall(s0 + m)), m < 60 ? `${m} min` : `${m / 60} hr`);
        else for (let m = 0; m < 1440; m += 30) h += one(`${C.pad(Math.floor(m / 60))}:${C.pad(m % 60)}`, '');
        l.innerHTML = h; l.classList.remove('hidden');
        const near = l.querySelector('.on') || (k === 'start' ? l.children[Math.floor((s0 % 1440) / 30)] : null);
        if (near) l.scrollTop = near.offsetTop - 60;
      };
      l.addEventListener('mousedown', (e) => e.preventDefault()); // (the box keeps the cursor)
      l.addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) { put(b.dataset.t); redraw(); } });
      el.addEventListener('focus', () => { el.select(); fill(); });
      el.addEventListener('click', () => { if (l.classList.contains('hidden')) fill(); });
      el.addEventListener('blur', () => l.classList.add('hidden'));
      el.addEventListener('change', () => { const v = readTime(el.value, k === 'end' ? d.start : null, d[k]); if (v) put(v); const me = ED; setTimeout(() => { if (ED === me && ED) redraw(); }, 0); });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); el.blur(); } });
    };
    time('start'); time('end');
    f('repeat').addEventListener('change', (e) => {
      const x = REPEATS(d.start).find((y) => y[0] === e.target.value), old = d.rrule || {};
      ED.custom = x[2] === 'custom';
      d.rrule = x[2] === 'custom' ? C.cleanRule({ ...(d.rrule || { freq: 'WEEKLY' }), interval: (d.rrule && d.rrule.interval) || 1, byday: d.rrule && d.rrule.freq === 'WEEKLY' && d.rrule.byday ? d.rrule.byday : undefined }) : x[2] ? C.cleanRule({ ...x[2], until: old.until, count: old.count }) : null;
      ED.ruleChanged = true; ED.touched.rule = true; redraw('repeat');
    });
    f('ri')?.addEventListener('change', (e) => { d.rrule = C.cleanRule({ ...d.rrule, interval: +e.target.value }); ED.ruleChanged = true; redraw('ri'); });
    f('ru')?.addEventListener('change', (e) => { d.rrule = C.cleanRule({ freq: e.target.value, interval: d.rrule.interval, until: d.rrule.until, count: d.rrule.count }); ED.ruleChanged = true; redraw('ru'); });
    p.querySelectorAll('[data-wd]').forEach((b) => b.addEventListener('click', () => {
      const own = C.WD[C.dowOf(C.dayOf(d.start))]; let l = d.rrule.byday || [own]; l = l.includes(b.dataset.wd) ? l.filter((x) => x !== b.dataset.wd) : [...l, b.dataset.wd];
      if (!l.length) l = [own];
      d.rrule = C.cleanRule({ ...d.rrule, byday: l }); ED.ruleChanged = true; redraw();
    }));
    f('ends')?.addEventListener('change', (e) => { const r = { ...d.rrule }; delete r.until; delete r.count; if (e.target.value === 'until') r.until = C.addMonths(C.dayOf(d.start), 3); if (e.target.value === 'count') r.count = 10; d.rrule = C.cleanRule(r); ED.ruleChanged = true; redraw('ends'); });
    f('until')?.addEventListener('change', (e) => { if (C.validDay(e.target.value)) { d.rrule = C.cleanRule({ ...d.rrule, until: e.target.value }); ED.ruleChanged = true; } });
    f('count')?.addEventListener('change', (e) => { d.rrule = C.cleanRule({ ...d.rrule, count: +e.target.value || 1 }); ED.ruleChanged = true; });
    f('location').addEventListener('input', (e) => { d.location = e.target.value; ED.touched.loc = true; });
    f('notes').addEventListener('input', (e) => { d.notes = e.target.value; });
    f('remind').addEventListener('change', (e) => { d.remind = e.target.value === '' ? null : +e.target.value; ED.touched.remind = true; });
    p.querySelectorAll('[data-cal]').forEach((b) => b.addEventListener('click', () => { d.cal = b.dataset.cal; ED.touched.cal = true; try { localStorage.setItem('hs-cal-lastcat', d.cal); } catch {} redraw(); }));
    p.querySelectorAll('[data-ed]').forEach((b) => b.addEventListener('click', () => { const a = b.dataset.ed; if (a === 'close') leaveEd(); if (a === 'save') saveEd(); if (a === 'del') delEd(); if (a === 'note') noteEd(); }));
    p.querySelectorAll('[data-scope]').forEach((b) => b.addEventListener('click', () => { const s = b.dataset.scope; if (!s) { ED.menu = null; redraw(); return; } if (ED.menu === 'del') doDelete(s); else doSave(s); }));
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveEd(); } });
    f('location').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveEd(); } });
    p.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); leaveEd(); } };
  }
  // "10", "10pm", "10:30 p", "2230", "22:30" to 'HH:MM'. Without am or pm: an end is the next time that number comes
  // after the start, a start keeps the half of the day it was in.
  function readTime(text, after, now) {
    if (/^\s*(noon|midnight)/i.test(text)) return /noon/i.test(text) ? '12:00' : '00:00';
    const m = /^\s*(\d{1,2})(?:[:.]?(\d\d))?\s*([ap])?\.?m?\.?\s*$/i.exec(String(text)); if (!m) return null;
    let h = +m[1]; const mi = +(m[2] || 0), ap = (m[3] || '').toLowerCase();
    if (h > 23 || mi > 59) return null;
    if (ap && h <= 12) h = (h % 12) + (ap === 'p' ? 12 : 0);
    else if (!ap && h >= 1 && h <= 12 && !/^0/.test(text.trim())) {
      const a = (h % 12) * 60 + mi, b = a + 720;
      if (after) { const s = C.wall(after) % 1440, gap = (x) => ((x - s) + 1440) % 1440 || 1440; h = Math.floor((gap(a) < gap(b) ? a : b) / 60); }
      else h = Math.floor((C.split(now).h >= 12 ? b : a) / 60);
    }
    return `${C.pad(h)}:${C.pad(mi)}`;
  }
  const nextHour = (day) => { const n = C.fromMs(Date.now()); return C.dayOf(n) === C.dayOf(day) ? `${C.pad(Math.min(23, C.split(n).h + 1))}:00` : '12:00'; };
  // the title typed for a new event may hold the times, the place and the repeat too
  function settle() {
    const d = ED.d, s = ED.smart;
    if (ED.isNew && s) {
      d.title = s.title;
      if (s.timeGiven && !ED.touched.time) { const mv = C.numOfKey(C.dayOf(s.start)) - C.numOfKey(C.dayOf(ED.o.start)); d.start = mv > 1 ? `${C.dayOf(ED.o.start)}T${C.timeOf(s.start)}` : s.start; d.end = C.addMin(d.start, C.wall(s.end) - C.wall(s.start)); d.allDay = false; }
      if (s.rrule && !ED.touched.rule) d.rrule = s.rrule;
      if (s.location && !ED.touched.loc) d.location = s.location;
      ED.smart = null;
    }
    return d;
  }
  function saveEd() {
    if (!ED) return;
    const d = settle(), o = ED.o;
    if (ED.isNew) {
      const ev = C.cleanEvent({ ...o.ev, ...d });
      ED = null; closeEdKeepView();
      addNew(ev); return;
    }
    if (JSON.stringify(d) === ED.was) { closeEd(); return; }
    if (repeats(o)) { ED.menu = 'save'; drawEd(); return; }
    doSave('all');
  }
  function closeEdKeepView() { const p = $('.nc-ed'); p.classList.add('hidden'); p.innerHTML = ''; root.classList.remove('ed-on'); ED = null; }
  // only what changed goes out
  function patchOf() {
    const w = JSON.parse(ED.was), d = ED.d, out = {};
    if (d.start !== w.start || d.end !== w.end || d.allDay !== w.allDay) { out.start = d.start; out.end = d.end; out.allDay = d.allDay; }
    for (const k of ['title', 'location', 'notes', 'cal', 'remind']) if (d[k] !== w[k]) out[k] = d[k];
    if (JSON.stringify(d.rrule) !== JSON.stringify(w.rrule)) out.rrule = d.rrule;
    return out;
  }
  function doSave(scope) {
    const o = ED.o, p = patchOf();
    const steps = C.editSteps(S, o, p, scope, stamp());
    closeEdKeepView();
    if (p.start) { V.day = C.dayOf(p.start); V.miniOwn = false; }
    commit(steps, 'SAVED');
  }
  function delEd() { const o = ED.o; if (repeats(o)) { ED.menu = 'del'; drawEd(); return; } doDelete('all'); }
  function doDelete(scope) { const o = ED.o; closeEdKeepView(); commit(C.deleteSteps(S, o, scope, stamp()), `DELETED · ${o.ev.title || '(No title)'}`); }
  // a page in NOTES for this event (one per day of a repeat), linked both ways by the event
  async function noteEd() {
    if (dirty()) { toast('SAVE YOUR CHANGES FIRST'); return; }
    const o = ED.o, id = C.noteOf(o);
    if (id && B().has(id)) { closeEdKeepView(); B().open(id); return; }
    const d = C.dayOf(o.start), p = C.split(d), ev = o.ev, gig = C.catOf(S, ev.cal).id === 'gigs' || /^gigs?$/i.test(C.catOf(S, ev.cal).name);
    const name = `${ev.title || (gig ? 'Gig' : 'Event')} · ${C.MON[p.m - 1]} ${p.d}, ${p.y}`;
    const when = C.describe(o);
    const body = gig
      ? `**Venue:** ${ev.location || ''}\n**Set time:** ${when}\n**Load-in:** \n**Contact:** \n**Pay:** \n\n## Setlist\n- [ ] \n\n## Notes\n${ev.notes ? `${ev.notes}\n` : ''}`
      : `**When:** ${when}\n${ev.location ? `**Where:** ${ev.location}\n` : ''}\n## Notes\n${ev.notes ? `${ev.notes}\n` : ''}`;
    let nid = null;
    try { nid = await B().make({ title: name, body }); } catch (e) { toast(`COULDN'T MAKE THE NOTE: ${plain(e)}`, true); return; }
    if (!nid) return;
    const u = stamp(), target = ev.series ? S.events.find((x) => x.id === ev.series) || ev : ev;
    const set = target.rrule ? { dayNotes: { ...(target.dayNotes || {}), [o.rid]: nid } } : { noteId: nid };
    closeEdKeepView();
    await commit([{ a: 'edit', id: target.id, u, set }], null);
    B().open(nid);
  }

  // ---------- clicks ----------
  function go(day, view) {
    V.day = day; V.miniOwn = false; V.more = 60;
    if (view && view !== V.view) { V.view = view; V.scroll = null; remember(); }
    if (V.view === 'agenda') { const el = $('.nc-view'); el.scrollTop = 0; }
    draw();
  }
  function step(n) {
    if (V.view === 'month') go(C.addMonths(`${V.day.slice(0, 7)}-01`, n));
    else if (V.view === 'week') go(C.addDays(V.day, 7 * n));
    else if (V.view === 'day') go(C.addDays(V.day, n));
    else go(C.addDays(V.day, 7 * n));
  }
  function onClick(e) {
    const b = e.target.closest('button, [data-todo]');
    if (!b || b.closest('.nc-ed')) return;
    if (b.dataset.todo) { if (window.openTarget) openTarget({ view: 'todo', item: b.dataset.todo }); return; }
    if (b.dataset.view) { V.view = b.dataset.view; V.scroll = null; remember(); draw(); return; }
    if (b.dataset.mini) { V.mini = C.addMonths(`${(V.mini || V.day).slice(0, 7)}-01`, +b.dataset.mini); V.miniOwn = true; draw(); return; }
    if (b.dataset.go) { go(b.dataset.go); return; }
    if (b.dataset.dayview) { go(b.dataset.dayview, 'day'); return; }
    if (b.dataset.j) { B().openDay(b.dataset.j); return; }
    if (b.dataset.cat) { editCat = b.dataset.cat; const f = $('.nc-cedit'); if (f) f.remove(); drawLayers(); return; }
    if (b.dataset.sw) { $$('.nc-sw button').forEach((x) => x.classList.toggle('on', x === b)); return; }
    switch (b.dataset.a) {
      case 'today': go(today); break;
      case 'prev': step(-1); break;
      case 'next': step(1); break;
      case 'new': { const d = V.view === 'month' && V.day.slice(0, 7) !== today.slice(0, 7) ? V.day : V.view === 'agenda' || V.view === 'month' ? today : V.day; const t = nextHour(d); openNew({ start: `${d}T${t}`, end: C.addMin(`${d}T${t}`, 60), allDay: false }); break; }
      case 'add': quickAdd(); break;
      case 'night': V.night = !V.night; V.scroll = null; remember(); draw(); break;
      case 'strip': V.strip = !V.strip; draw(); break;
      case 'more': V.more += 120; draw(); break;
      case 'rem': commit([{ a: 'set', key: 'reminders', val: S.settings.reminders === false, u: stamp() }], null); break;
      case 'imp': $('.nc-file').click(); break;
      case 'exp': api('calExport').then((r) => undoBar(`SAVED TO DOWNLOADS · ${r.name}`, null)).catch((er) => toast(`COULDN'T EXPORT: ${plain(er)}`, true)); break;
      case 'unlock': B().unlock?.(); break;
      case 'newcat': editCat = 'new'; drawLayers(); break;
      case 'catok': saveCat(b.closest('.nc-cedit')); break;
      case 'catno': editCat = null; $('.nc-cedit').remove(); drawLayers(); break;
      case 'catdel': { const id = b.closest('.nc-cedit').dataset.cid; editCat = null; $('.nc-cedit').remove(); commit([{ a: 'catdel', id, u: stamp() }], null); break; }
      default: break;
    }
  }
  function onMenu(e) {
    const x = e.target.closest('.nc-ev, .nc-agr.ev'); if (!x) return;
    const o = occOf(x.dataset.key); if (!o) return;
    window.hsMenu(e, [{ label: 'Open', run: () => openEd(o) }, { label: 'Make a copy on the next day', run: () => { const ev = C.cleanEvent({ ...o.ev, id: C.newId(), rrule: null, series: undefined, rid: undefined, noteId: undefined, dayNotes: undefined, uid: undefined, created: undefined, start: C.addDays(o.start, 1), end: C.addDays(o.end, 1) }); addNew(ev); } }, '-', { label: 'Delete', danger: true, run: () => (repeats(o) ? askScope({ x: e.clientX, y: e.clientY }, 'DELETE', (s) => commit(C.deleteSteps(S, o, s, stamp()), `DELETED · ${o.ev.title || '(No title)'}`)) : commit(C.deleteSteps(S, o, 'all', stamp()), `DELETED · ${o.ev.title || '(No title)'}`)) }], o.ev.title || '(No title)');
  }
  // ticks and typing in the category form
  document.addEventListener('keydown', (e) => {
    if (!root || !root.offsetParent) return;
    const f = e.target.closest?.('.nc-cedit');
    if (f && e.key === 'Enter') { e.preventDefault(); saveCat(f); }
    if (f && e.key === 'Escape') { editCat = null; f.remove(); drawLayers(); }
    if (e.key === 'Escape' && DG && DG.on) { DG.cancel(); return; }
    if (e.key === 'Escape' && ED && !f && !e.target.closest?.('.nc-ed, .nc-quick')) leaveEd();
  });
  document.addEventListener('change', (e) => { const t = e.target; if (root && root.contains(t) && t.dataset && t.dataset.tick) tickTodo(t.dataset.tick, t.checked); });

  // ---------- dragging (a 4-pixel move tells a drag from a click) ----------
  let DG = null;
  const snap = (m) => Math.round(m / SNAP) * SNAP;
  const colAt = (x, y) => { for (const c of $$('.nc-col')) { const r = c.getBoundingClientRect(); if (x >= r.left && x < r.right) return { day: c.dataset.col, min: Math.max(0, Math.min((V.night ? 720 : 1440), (y - r.top) / HH() * 60)), el: c }; } return null; };
  const cellAt = (x, y) => { const el = document.elementsFromPoint(x, y).find((n) => n.classList && (n.classList.contains('nc-d') || n.classList.contains('nc-sd'))); return el ? { day: el.dataset.day || el.dataset.sday, strip: el.classList.contains('nc-sd'), el } : null; };
  function onDown(e) {
    root.classList.toggle('ed-left', e.clientX > root.getBoundingClientRect().left + root.clientWidth / 2); // (small window: the event panel lies over the half you did not click in)
    if (e.button !== 0 || e.target.closest('button, input, [data-todo], [data-tick]') || e.target.closest('.nc-todo')) return;
    const ev = e.target.closest('.nc-ev'), agr = e.target.closest('.nc-agr.ev');
    if (agr) { const o = occOf(agr.dataset.key); if (o) clickOnly(e, () => openEd(o)); return; }
    let d = null;
    if (ev) {
      const o = occOf(ev.dataset.key); if (!o) return;
      if (e.target.classList.contains('nc-rs')) d = resizeDrag(e, o, ev);
      else if (ev.classList.contains('tb')) d = moveDrag(e, o, ev);
      else d = dayDrag(e, o, ev);
    } else if (V.view === 'month') d = rangeDrag(e);
    else if (V.view === 'week' || V.view === 'day') { const c = e.target.closest('.nc-col'), sd = e.target.closest('.nc-sd'); if (c) d = createDrag(e, c); else if (sd) d = { click: () => openNew({ start: sd.dataset.sday, end: C.addDays(sd.dataset.sday, 1), allDay: true }) }; }
    if (d) startDrag(e, d);
  }
  function clickOnly(e, fn) { startDrag(e, { click: fn }); }
  function startDrag(e, d) {
    const x0 = e.clientX, y0 = e.clientY, view = $('.nc-view');
    const D = DG = { on: false, cancel: () => end(null, true) };
    let raf = 0, last = e;
    const auto = () => { // (near the top or bottom edge: the hours scroll along)
      const sc = $('.nc-scroll'); if (!D.on || !sc) return;
      const r = sc.getBoundingClientRect(), y = last.clientY;
      const v = y < r.top + 36 ? -10 : y > r.bottom - 36 ? 10 : 0;
      if (v) { sc.scrollTop += v; d.move && d.move(last); }
      raf = requestAnimationFrame(auto);
    };
    const move = (ev) => {
      last = ev;
      if (!D.on) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return; if (!d.move) return; D.on = true; document.body.classList.add('nc-dragging'); d.start && d.start(ev); raf = requestAnimationFrame(auto); }
      d.move(ev);
    };
    const end = (ev, cancelled) => {
      cancelAnimationFrame(raf);
      view.removeEventListener('pointermove', move); view.removeEventListener('pointerup', up); view.removeEventListener('pointercancel', stop);
      try { view.releasePointerCapture(e.pointerId); } catch {}
      document.body.classList.remove('nc-dragging');
      const was = D.on; DG = null;
      d.clean && d.clean();
      if (cancelled) { draw(); return; }
      if (was) d.drop && d.drop(ev); else if (d.click) d.click(ev);
    };
    const up = (ev) => end(ev), stop = () => end(null, true);
    try { view.setPointerCapture(e.pointerId); } catch {}
    view.addEventListener('pointermove', move); view.addEventListener('pointerup', up); view.addEventListener('pointercancel', stop);
  }
  const ghost = () => { const g = document.createElement('div'); g.className = 'nc-ghost'; return g; };
  const label = (g, s, e) => { g.innerHTML = `<b>${C.fmtTime(s, true)} – ${C.fmtTime(e, true)}</b>`; };
  // put a ghost block over [s, e) (wall-clock keys) in the columns it touches
  function place(gs, s, e, c) {
    gs.forEach((g) => g.remove()); gs.length = 0;
    const w = C.wall(s), z = C.wall(e);
    for (const col of $$('.nc-col')) {
      const [w0, w1] = win(col.dataset.col);
      if (w >= w1 || z <= w0) continue;
      const g = ghost(); g.style.setProperty('--c', c);
      g.style.top = `${(Math.max(w, w0) - w0) / 60 * HH()}px`; g.style.height = `${Math.max(16, (Math.min(z, w1) - Math.max(w, w0)) / 60 * HH() - 2)}px`;
      label(g, s, e); col.appendChild(g); gs.push(g);
    }
  }
  function createDrag(e, col) {
    const a = colAt(e.clientX, e.clientY), [w0] = win(col.dataset.col), gs = [];
    const s0 = w0 + Math.min(snap(a.min), (V.night ? 720 : 1440) - SNAP); let s = s0, z = s0 + 60;
    return {
      move: (ev) => { const p = colAt(Math.min(Math.max(ev.clientX, col.getBoundingClientRect().left + 1), col.getBoundingClientRect().right - 1), ev.clientY); const m = w0 + snap(p.min); s = Math.min(s0, m); z = Math.max(s0 + SNAP, m); if (m < s0) z = s0 + SNAP; place(gs, C.fromWall(s), C.fromWall(z), 'var(--g)'); },
      clean: () => gs.forEach((g) => g.remove()),
      drop: () => openNew({ start: C.fromWall(s), end: C.fromWall(z), allDay: false }),
      click: () => { const st = w0 + Math.floor(a.min / 30) * 30; openNew({ start: C.fromWall(st), end: C.fromWall(st + 60), allDay: false }); },
    };
  }
  function moveDrag(e, o, el) {
    const p0 = colAt(e.clientX, e.clientY), grab = C.wall(`${p0.day}T00:00`) + (V.night ? 1080 : 0) + p0.min, gs = [], c = color(o.ev.cal);
    let to = null, strip = null, hi = null;
    return {
      start: () => $$(`[data-key="${CSS.escape(o.key)}"]`).forEach((x) => x.classList.add('lift')),
      move: (ev) => {
        const cell = cellAt(ev.clientX, ev.clientY);
        if (hi) hi.classList.remove('drop');
        strip = cell && cell.strip ? cell : null; // (over the all-day strip: becomes all-day there)
        if (strip) { hi = strip.el; hi.classList.add('drop'); gs.forEach((g) => g.remove()); gs.length = 0; return; }
        const p = colAt(ev.clientX, ev.clientY); if (!p) return;
        const now = C.wall(`${p.day}T00:00`) + (V.night ? 1080 : 0) + p.min, d = snap(now - grab);
        to = { start: C.addMin(o.start, d), end: C.addMin(o.end, d) };
        place(gs, to.start, to.end, c);
      },
      clean: () => { gs.forEach((g) => g.remove()); if (hi) hi.classList.remove('drop'); },
      drop: (ev) => { const p = strip ? { start: strip.day, end: C.addDays(strip.day, 1), allDay: true } : to; change(o, p, ev); },
      click: () => openEd(o),
    };
  }
  function resizeDrag(e, o) {
    const gs = [], c = color(o.ev.cal); let z = o.end;
    return {
      start: () => {},
      move: (ev) => { const p = colAt(ev.clientX, ev.clientY); if (!p) return; const w = C.wall(`${p.day}T00:00`) + (V.night ? 1080 : 0) + snap(p.min); z = C.fromWall(Math.max(w, C.wall(o.start) + SNAP)); place(gs, o.start, z, c); },
      clean: () => gs.forEach((g) => g.remove()),
      drop: (ev) => change(o, { start: o.start, end: z }, ev),
      click: () => openEd(o),
    };
  }
  // a bar or a month item: moves by whole days; dragged into the hours it becomes a timed event there
  function dayDrag(e, o, el) {
    const c0 = cellAt(e.clientX, e.clientY), gs = []; let over = null, at = null, hi = null;
    return {
      start: () => el.classList.add('lift'),
      move: (ev) => {
        if (hi) hi.classList.remove('drop');
        at = null; over = null;
        const c = cellAt(ev.clientX, ev.clientY);
        if (c) { over = c; hi = c.el; hi.classList.add('drop'); gs.forEach((g) => g.remove()); gs.length = 0; return; }
        if (V.view === 'month') return;
        const p = colAt(ev.clientX, ev.clientY); if (!p) return;
        const s = C.fromWall(win(p.day)[0] + snap(p.min)); at = { start: s, end: C.addMin(s, 60), allDay: false }; place(gs, s, at.end, color(o.ev.cal));
      },
      clean: () => { gs.forEach((g) => g.remove()); if (hi) hi.classList.remove('drop'); el.classList.remove('lift'); },
      drop: (ev) => {
        if (at) return change(o, at, ev);
        if (!over || !c0) return;
        const n = C.numOfKey(over.day) - C.numOfKey(c0.day); if (!n) return;
        change(o, { start: C.addDays(o.start, n), end: C.addDays(o.end, n), allDay: !!o.allDay }, ev);
      },
      click: () => openEd(o),
    };
  }
  // month: press on an empty day and drag across days = an all-day event over them; a click = that day
  function rangeDrag(e) {
    const c0 = cellAt(e.clientX, e.clientY); if (!c0) return null;
    let a = c0.day, b = c0.day;
    const paint = () => $$('.nc-d').forEach((x) => x.classList.toggle('drop', x.dataset.day >= a && x.dataset.day <= b));
    return {
      move: (ev) => { const c = cellAt(ev.clientX, ev.clientY); if (!c) return; a = c.day < c0.day ? c.day : c0.day; b = c.day < c0.day ? c0.day : c.day; paint(); },
      clean: () => $$('.nc-d.drop').forEach((x) => x.classList.remove('drop')),
      drop: () => openNew({ start: a, end: C.addDays(b, 1), allDay: true }),
      click: () => openNew({ start: c0.day, end: C.addDays(c0.day, 1), allDay: true }),
    };
  }
  // a drag ended: for a repeat, ask which ones (a small menu where you let go)
  function change(o, p, ev) {
    if (!p) return;
    const run = (scope) => commit(C.editSteps(S, o, p, scope, stamp()), `MOVED · ${C.describe(p)}`);
    if (p.start === o.start && p.end === o.end && !!p.allDay === !!o.allDay) return;
    if (p.allDay === undefined) p.allDay = !!o.allDay;
    if (repeats(o)) { drawNow(); const at = { x: ev.clientX, y: ev.clientY }; setTimeout(() => askScope(at, 'MOVE', run), 90); } // (after the redraw's scroll, which would close a menu)
    else run('all');
  }

  // ---------- .ics in ----------
  async function importFile(inp) {
    const f = inp.files && inp.files[0]; inp.value = '';
    if (!f) return;
    let text = '';
    try { text = await f.text(); } catch { toast('THAT FILE COULD NOT BE READ', true); return; }
    await importText(text);
  }
  async function importText(text) {
    const had = new Set(S.events.filter((e) => !e.deleted).map((e) => e.id));
    let r;
    try { r = await api('calImport', text); } catch (e) { toast(plain(e).toUpperCase(), true); return null; }
    await load();
    const fresh = S.events.filter((e) => !had.has(e.id) && !e.deleted).map((e) => e.id);
    undoBar(`${r.added} ADDED${r.same ? ` · ${r.same} YOU ALREADY HAD` : ''}${r.warnings.length ? ` · ${r.warnings[0]}` : ''}`, fresh.length ? () => commit(fresh.map((id) => ({ a: 'del', id, u: stamp() })), 'UNDONE', { undo: false }) : null);
    return r;
  }

  // ---------- staying fresh ----------
  hs.on('cal-changed', (m) => setTimeout(() => { if (!m || m.rev !== rev) load(); }, 200)); // (the phone, or NOTES in a second window; not our own change)
  hs.on('todo-changed', () => loadTodos());
  hs.on('notes-state', () => draw());
  // a reminder was clicked: open that event
  // (NOTES may not have been opened yet this time, or still wants its password: wait for it, then for the events)
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  let waiting = 0;
  hs.on('open-target', async (o) => {
    if (!o || o.view !== 'notes' || !/^cal:/.test(o.item || '')) return;
    const me = ++waiting;
    for (let i = 0; i < 300 && !B().ready(); i++) { await pause(200); if (me !== waiting) return; }
    if (!B().ready() || HS.view !== 'notes') return;
    try { await B().show(); if (!loaded) await load(); openKey(String(o.item).slice(4)); } catch (e) { console.error('calendar', e); }
  });
  HS.onView((v) => { if (v === 'notes' && root && root.offsetParent) { loadTodos(); } });
  setInterval(() => { if (root && root.offsetParent && !DG && (C.todayKey() !== today || V.view === 'week' || V.view === 'day')) { if (!ED) draw(); } }, 60000);
  function openKey(key) {
    const o = occOf(key); if (!o) return false;
    V.flash = key; go(C.dayOf(o.start), V.view === 'month' || V.view === 'agenda' ? V.view : 'day');
    openEd(o);
    return true;
  }

  window.hsCal = { mount, openKey, redraw: draw, journal: (on) => { V.journal = !!on; if (on && V.view === 'agenda') V.view = 'month'; remember(); draw(); }, day: (d, view) => go(d, view), importText, _: { V, state: () => S, todos: () => T, load, loadTodos, loaded: () => loaded } };
})();
