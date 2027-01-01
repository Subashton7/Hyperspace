// NOTES › CALENDAR on the phone: what's coming up, the month, quick add and a big-button editor. The logic is cal-ops.js,
// the same as on the laptop. Everything works from the phone's own copy; changes made here wait in a list on the phone and
// go to the laptop when it answers (src/calendar.js: phoneCal, phoneCalOps). Journal days never come to the phone.
// Others use window.PhoneCal = { open(day), peek() } and the 'hs-cal-changed' event (phone-home.js).
(() => {
  const C = window.HSCalOps, UI = window.PhoneUI, page = document.querySelector('.page[data-page="notes"]'), root = document.getElementById('pc');
  if (!C || !UI || !page || !root) return;
  const $ = (s, r = root) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const COPY = 'hs-m-cal', OUT = 'hs-cal-outbox'; // (hs-m-* goes when the laptop forgets this phone; what wasn't sent yet stays)
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

  // ---------- the phone's copy + what still has to go to the laptop ----------
  let base = read(COPY, null), queue = read(OUT, []), S = null, lastU = 0;
  if (!Array.isArray(queue)) queue = [];
  const stamp = () => { lastU = Math.max(Date.now(), lastU + 1); return lastU; };
  function rebuild(tell) {
    const b = base || {};
    S = C.shape({ events: JSON.parse(JSON.stringify(b.events || [])), cats: JSON.parse(JSON.stringify(b.cats || [])), settings: { ...(b.settings || {}) } });
    for (const q of queue) for (const o of q.ops) { try { C.apply(S, C.clean(o)); } catch {} }
    if (tell) dispatchEvent(new Event('hs-cal-changed'));
    draw();
  }
  function take(r) { // what the laptop answered: its whole calendar, or "same as you have"
    if (!r || r.same || !Array.isArray(r.events)) return false;
    base = { rev: r.rev, events: r.events, cats: r.cats, settings: r.settings, at: Date.now() };
    if (!write(COPY, base)) UI.toast('THE PHONE IS OUT OF ROOM · THE CALENDAR NEEDS THE LAPTOP', true);
    return true;
  }
  let sending = null, again = 0;
  function send() {
    if (sending || !queue.length || !UI.up()) return sending;
    return (sending = (async () => {
      while (queue.length) {
        const q = queue[0];
        let r;
        try { r = await hs.callOp(q.id, 'phoneCalOps', q.ops); }
        catch (e) {
          if (e.net || e.refused || !/^bad |calendar is full/i.test(e.message || '')) { clearTimeout(again); again = setTimeout(send, 20000); return; } // (kept, tried again)
          UI.toast(`A CALENDAR CHANGE WAS NOT ACCEPTED: ${e.message}`, true);
        }
        queue = queue.filter((x) => x.id !== q.id); write(OUT, queue);
        take(r); rebuild(true);
      }
    })().finally(() => { sending = null; }));
  }
  let pulling = null;
  function pull() {
    if (pulling || !UI.up()) return pulling;
    return (pulling = (async () => {
      await send();
      try { if (take(await hs.call('phoneCal', base ? base.rev : null))) rebuild(true); else draw(); } catch {}
    })().finally(() => { pulling = null; }));
  }
  function commit(steps, label, undo = true) {
    if (!steps.length) return;
    const ids = [...new Set(steps.map((o) => (o.ev ? o.ev.id : o.id)).filter(Boolean))];
    const before = ids.map((id) => [id, JSON.parse(JSON.stringify(S.events.find((e) => e.id === id) || null))]);
    queue.push({ id: `cal-${C.newId()}`, ops: steps });
    if (!write(OUT, queue)) UI.toast('THE PHONE IS OUT OF ROOM · KEEP THIS PAGE OPEN', true);
    rebuild(true);
    if (label) bar(label, undo ? () => { const u = stamp(); commit(before.map(([id, e]) => (e && !e.deleted ? { a: 'add', u, ev: e } : { a: 'del', id, u })), 'UNDONE', false); } : null);
    send();
  }

  // ---------- NOTES | CALENDAR ----------
  let on = false, view = 'agenda', day = C.todayKey(), more = 60;
  const seg = document.getElementById('pc-seg');
  function setOn(v) {
    on = !!v;
    page.classList.toggle('pc-on', on); root.classList.toggle('hidden', !on);
    seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.pc === 'cal') === on));
    if (on) { draw(); pull(); }
  }
  seg.addEventListener('click', (e) => { const b = e.target.closest('[data-pc]'); if (b) setOn(b.dataset.pc === 'cal'); });

  root.innerHTML = `<div class="pc-quick"><input id="pc-q" maxlength="300" placeholder="gig at Echo sat 10pm-2am" autocomplete="off" enterkeyhint="done"><button data-a="add">ADD</button></div>
    <div class="pc-prev" id="pc-prev"></div>
    <div class="pc-top"><div class="seg"><button data-v="agenda">AGENDA</button><button data-v="month">MONTH</button></div><button class="pc-new" data-a="new" aria-label="New event">+</button></div>
    <div class="pc-wait hidden" id="pc-wait"></div><div id="pc-body"></div>`;
  const shade = document.createElement('div'); shade.className = 'pc-shade hidden';
  const sheet = document.createElement('div'); sheet.className = 'pc-sheet hidden'; sheet.setAttribute('role', 'dialog');
  const ubar = document.createElement('div'); ubar.className = 'pc-undo hidden';
  document.body.append(shade, sheet, ubar);

  let barT = 0;
  function bar(text, undo) {
    clearTimeout(barT);
    ubar.innerHTML = `<span>${esc(text)}</span>${undo ? '<button>UNDO</button>' : ''}`; ubar.classList.remove('hidden');
    ubar.onclick = (e) => { if (e.target.closest('button')) { ubar.classList.add('hidden'); undo(); } };
    barT = setTimeout(() => ubar.classList.add('hidden'), undo ? 8000 : 2200);
  }

  const color = (id) => C.catOf(S, id).color;
  const expand = (a, b) => C.expand(S, a, b);
  function drawNow() {
    if (!on || !S) return;
    root.querySelectorAll('.pc-top [data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
    const w = document.getElementById('pc-wait'), n = queue.length;
    w.classList.toggle('hidden', !(n && !UI.up()) && !!base);
    w.textContent = !base ? (UI.up() ? 'getting your calendar…' : 'Your calendar comes over the next time the laptop is on.') : `${n} change${n > 1 ? 's' : ''} saved here, sent when the laptop is back`;
    document.getElementById('pc-body').innerHTML = view === 'month' ? monthHTML() : agendaHTML();
  }
  let raf = 0; const draw = () => { clearTimeout(raf); raf = setTimeout(drawNow, 0); };
  const row = (o, d) => {
    const past = (o.allDay ? C.lastDay(o) < C.todayKey() : o.end < C.fromMs(Date.now())) ? ' past' : '';
    const when = o.allDay ? (C.lastDay(o) > C.dayOf(o.start) ? `<b>to</b>${C.MON[+C.lastDay(o).slice(5, 7) - 1]} ${+C.lastDay(o).slice(8)}` : 'all day') : C.dayOf(o.start) < d ? `<b>till</b>${C.fmtTime(o.end, true)}` : `<b>${C.fmtTime(o.start, true)}</b>${C.fmtTime(o.end, true)}`;
    return `<button class="pc-ev${past}" data-key="${esc(o.key)}" style="--c:${color(o.ev.cal)}"><em>${when}</em><i></i><span><b>${esc(o.ev.title || '(No title)')}</b>${o.ev.location ? `<u>${esc(o.ev.location)}</u>` : ''}</span>${C.noteOf(o) ? '<s>≡</s>' : ''}</button>`;
  };
  const inDay = (list, d) => list.filter((o) => C.dayOf(o.start) <= d && C.lastDay(o) >= d).sort((x, y) => (y.allDay - x.allDay) || (x.start < y.start ? -1 : 1));
  function agendaHTML() {
    const t = C.todayKey(), b = C.addDays(t, more), by = new Map([[t, []]]);
    for (const o of expand(t, b)) { const d = C.dayOf(o.start) < t ? t : C.dayOf(o.start); (by.get(d) || by.set(d, []).get(d)).push(o); }
    let h = '';
    for (const d of [...by.keys()].sort()) {
      const l = by.get(d).sort((x, y) => (y.allDay - x.allDay) || (x.start < y.start ? -1 : 1));
      h += `<div class="pc-day${d === t ? ' today' : ''}" data-day="${d}"><h3>${d === t ? 'TODAY' : d === C.addDays(t, 1) ? 'TOMORROW' : ''}<span>${C.fmtDay(d, d.slice(0, 4) !== t.slice(0, 4))}</span></h3>${l.map((o) => row(o, d)).join('') || '<p>Nothing on</p>'}</div>`;
    }
    return `${h}<button class="more" data-a="more">SHOW MORE</button>`;
  }
  function monthHTML() {
    const p = C.split(day), first = C.dkey(p.y, p.m, 1), a = C.weekStart(first), weeks = Math.ceil((C.numOfKey(first) - C.numOfKey(a) + C.dim(p.y, p.m)) / 7), b = C.addDays(a, weeks * 7), t = C.todayKey();
    const list = expand(a, b);
    let h = `<div class="pc-mh"><button data-m="-1" aria-label="Month before">‹</button><b>${C.MONTH[p.m - 1]} ${p.y}</b><button data-m="1" aria-label="Next month">›</button>${first.slice(0, 7) !== t.slice(0, 7) ? '<button class="pc-td" data-a="today">TODAY</button>' : ''}</div>
      <div class="pc-grid no-swipe">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w) => `<i>${w}</i>`).join('')}`;
    for (let d = a; d < b; d = C.addDays(d, 1)) {
      const dots = [...new Set(inDay(list, d).map((o) => color(o.ev.cal)))].slice(0, 4);
      h += `<button data-d="${d}" class="${d.slice(0, 7) !== first.slice(0, 7) ? 'off ' : ''}${d === t ? 'today ' : ''}${d === day ? 'on' : ''}"><b>${+d.slice(8)}</b><span>${dots.map((c) => `<u style="background:${c}"></u>`).join('')}</span></button>`;
    }
    const l = inDay(list, day);
    return `${h}</div><div class="pc-day" data-day="${day}"><h3>${day === t ? 'TODAY' : ''}<span>${C.fmtDay(day)}</span><button data-a="newday" aria-label="New event on this day">+</button></h3>${l.map((o) => row(o, day)).join('') || '<p>Nothing on</p>'}</div>`;
  }

  // ---------- quick add ----------
  const inp = $('#pc-q'), prev = $('#pc-prev');
  const cats = () => S.cats.filter((c) => !c.deleted);
  const lastCat = () => { const id = read('hs-pc-cat', ''); return cats().some((c) => c.id === id) ? id : cats()[0].id; };
  function preview() {
    if (!inp.value.trim()) { prev.innerHTML = ''; return; }
    const r = C.parseOn(inp.value, view === 'month' ? day : null);
    prev.innerHTML = `<i style="background:${color(r.cal || lastCat())}"></i><div><b>${esc(r.title || '(No title)')}</b><span>${esc(r.preview)}</span>${r.guessNote ? `<em>${esc(r.guessNote)}</em>` : ''}</div>`;
  }
  inp.addEventListener('input', preview);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); quick(); } });
  function quick() {
    if (!inp.value.trim()) { inp.focus(); return; }
    const r = C.parseOn(inp.value, view === 'month' ? day : null);
    addNew({ title: r.title, start: r.start, end: r.end, allDay: r.allDay, rrule: r.rrule, location: r.location, cal: r.cal || lastCat(), remind: r.allDay ? null : S.settings.remindDefault });
    inp.value = ''; preview(); inp.blur();
  }
  function addNew(o) {
    const ev = C.cleanEvent({ id: C.newId(), ...o });
    if (view === 'month') day = C.dayOf(ev.start);
    commit([{ a: 'add', u: stamp(), ev }], `ADDED · ${C.describe(ev)}`);
  }

  // ---------- the editor (a sheet from the bottom) ----------
  let ED = null;
  const repeats = (o) => !!(o.ev.rrule || o.ev.series);
  const occOf = (key) => { const rid = String(key).split('|')[1]; return expand(C.addDays(rid, -367), C.addDays(rid, 367)).find((o) => o.key === key) || null; };
  function openEd(o, isNew) {
    const master = o.ev.series ? S.events.find((e) => e.id === o.ev.series) : null;
    ED = { o, isNew, menu: null, d: { title: o.ev.title || '', start: o.start, end: o.end, allDay: !!o.allDay, location: o.ev.location || '', notes: o.ev.notes || '', cal: o.ev.cal, remind: o.ev.remind ?? null, rrule: master ? master.rrule || null : o.ev.rrule || null } };
    ED.was = JSON.stringify(ED.d);
    if (sheet.classList.contains('hidden')) { try { history.pushState({ hsCal: 1 }, ''); } catch {} }
    shade.classList.remove('hidden'); sheet.classList.remove('hidden');
    drawEd(); sheet.querySelector('.pc-sb').scrollTop = 0;
    if (isNew) sheet.querySelector('[name=title]').focus();
  }
  function openNew(d) {
    const n = C.split(C.fromMs(Date.now())), h = d === C.todayKey() ? Math.min(23, n.h + 1) : 12, start = `${d}T${C.pad(h)}:00`;
    openEd({ id: 'new', key: 'new', rid: d, start, end: C.addMin(start, 60), allDay: false, ev: { id: C.newId(), cal: lastCat(), remind: S.settings.remindDefault } }, true);
  }
  function hide() {
    const was = ED && JSON.stringify(ED.d) !== ED.was ? ED : null;
    ED = null; sheet.classList.add('hidden'); shade.classList.add('hidden'); sheet.innerHTML = '';
    return was;
  }
  // (closing also takes the step off the phone's Back button)
  function closeEd() { const was = hide(); if (history.state && history.state.hsCal) history.back(); return was; }
  const leave = (was) => { if (was) { bar('NOT SAVED', () => { openEd(was.o, was.isNew); ED.d = was.d; drawEd(); }); ubar.querySelector('button').textContent = 'KEEP EDITING'; } };
  addEventListener('popstate', () => { if (ED) leave(hide()); });
  shade.addEventListener('click', () => leave(closeEd()));

  function drawEd() {
    const d = ED.d, o = ED.o, ch = C.repeatChoices(d.start), key = C.ruleKey(d.rrule, d.start), part = !!o.ev.series;
    let sel = ch.findIndex((x) => C.ruleKey(x[2], d.start) === key);
    const sc = sheet.querySelector('.pc-sb'), keep = sc ? sc.scrollTop : 0;
    const note = !ED.isNew && C.noteOf(o), days = C.numOfKey(C.dayOf(d.end)) - C.numOfKey(C.dayOf(d.start));
    sheet.innerHTML = `<div class="pc-sh"><b>${ED.isNew ? 'NEW EVENT' : 'EVENT'}</b><button data-a="close" aria-label="Close">✕</button></div>
      <div class="pc-sb">
        <input name="title" maxlength="200" placeholder="Title" value="${esc(d.title)}" autocomplete="off" enterkeyhint="done">
        <label class="pc-ad"><input type="checkbox" name="allDay" ${d.allDay ? 'checked' : ''}> All day</label>
        ${d.allDay ? `<div class="pc-two"><label>From<input type="date" name="sd" value="${C.dayOf(d.start)}"></label><label>To<input type="date" name="ed" value="${C.addDays(C.dayOf(d.end), -1)}"></label></div>`
    : `<label class="pc-f">Date<input type="date" name="sd" value="${C.dayOf(d.start)}"></label><div class="pc-two"><label>From<input type="time" name="st" value="${C.timeOf(d.start)}"></label><label>To${days > 0 ? `<em>${days === 1 ? 'next day' : `+${days} days`}</em>` : ''}<input type="time" name="et" value="${C.timeOf(d.end)}"></label></div>`}
        <div class="pc-cats">${cats().map((c) => `<button data-cal="${esc(c.id)}" class="${C.catOf(S, d.cal).id === c.id ? 'on' : ''}" style="--c:${c.color}"><i></i>${esc(c.name)}</button>`).join('')}</div>
        <input name="location" maxlength="200" placeholder="Where" value="${esc(d.location)}" autocomplete="off">
        <select name="repeat" ${part ? 'disabled' : ''}>${ch.map((x, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}${sel < 0 ? `<option value="-1" selected>${esc(C.ruleText({ ...d.rrule, until: undefined, count: undefined }, d.start))}</option>` : ''}</select>
        ${d.rrule && d.rrule.freq === 'WEEKLY' && !part ? `<div class="pc-wds">${['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].map((w) => `<button data-wd="${w}" class="${(d.rrule.byday || [C.WD[C.dowOf(C.dayOf(d.start))]]).includes(w) ? 'on' : ''}">${C.DOW[C.WD.indexOf(w)][0]}</button>`).join('')}</div>` : ''}
        ${d.rrule && !part ? `<label class="pc-f">Until<input type="date" name="until" value="${d.rrule.until || ''}"></label>` : ''}
        <select name="remind">${C.remindChoices(d.remind, d.allDay).map(([v, l]) => `<option value="${v}" ${String(v) === String(d.remind ?? '') ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <textarea name="notes" rows="3" maxlength="8000" placeholder="Notes">${esc(d.notes)}</textarea>
        ${note ? '<button class="pc-note" data-a="note">OPEN NOTE</button>' : ''}
      </div>
      <div class="pc-sf${ED.menu ? ' ask' : ''}">${ED.menu ? `<span>${ED.menu === 'del' ? 'Delete' : 'Change'}</span><button data-scope="one">ONLY THIS ONE</button><button data-scope="following">THIS AND THE ONES AFTER</button><button data-scope="all">ALL OF THEM</button><button data-scope="">CANCEL</button>` : `${ED.isNew ? '' : '<button class="bad" data-a="del">DELETE</button>'}<button class="go" data-a="save">${ED.isNew ? 'ADD' : 'SAVE'}</button>`}</div>`;
    sheet.querySelector('.pc-sb').scrollTop = keep;
  }
  sheet.addEventListener('input', (e) => { const n = e.target.name; if (ED && ['title', 'location', 'notes'].includes(n)) ED.d[n] = e.target.value;
    if (ED && n === 'title' && ED.isNew && !ED.picked) { // "gig …" is a Gig, "dentist" is Health, until you pick one yourself
      const g = C.guessCat(e.target.value); ED.cal0 = ED.cal0 || ED.d.cal; ED.d.cal = g && cats().some((c) => c.id === g) ? g : ED.cal0;
      sheet.querySelectorAll('[data-cal]').forEach((b) => b.classList.toggle('on', b.dataset.cal === C.catOf(S, ED.d.cal).id));
    }
  });
  sheet.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); e.target.blur(); } });
  sheet.addEventListener('change', (e) => {
    if (!ED) return;
    const d = ED.d, n = e.target.name, v = e.target.value;
    if (n === 'allDay') {
      if (e.target.checked) { ED.t = [d.start, d.end]; d.allDay = true; d.start = C.dayOf(d.start); d.end = C.addDays(d.start, 1); }
      else { d.allDay = false; const t = ED.t ? C.timeOf(ED.t[0]) : '12:00', len = ED.t ? C.wall(ED.t[1]) - C.wall(ED.t[0]) : 60; d.start = `${C.dayOf(d.start)}T${t}`; d.end = C.addMin(d.start, len); }
    } else if (n === 'sd') { if (!C.validDay(v)) return; const mv = C.numOfKey(v) - C.numOfKey(C.dayOf(d.start)); d.start = C.addDays(d.start, mv); d.end = C.addDays(d.end, mv); }
    else if (n === 'ed') { if (!C.validDay(v)) return; d.end = C.addDays(v < C.dayOf(d.start) ? C.dayOf(d.start) : v, 1); }
    else if (n === 'st') { if (!/^\d\d:\d\d/.test(v)) return; const len = C.wall(d.end) - C.wall(d.start); d.start = `${C.dayOf(d.start)}T${v.slice(0, 5)}`; d.end = C.addMin(d.start, len); }
    else if (n === 'et') { if (!/^\d\d:\d\d/.test(v)) return; d.end = `${C.dayOf(d.start)}T${v.slice(0, 5)}`; if (d.end <= d.start) d.end = C.addDays(d.end, 1); }
    else if (n === 'repeat') { if (+v < 0) return; const r = C.repeatChoices(d.start)[+v][2]; d.rrule = r ? C.cleanRule({ ...r, until: d.rrule && d.rrule.until, count: d.rrule && d.rrule.count }) : null; }
    else if (n === 'until') { const r = { ...d.rrule }; delete r.until; delete r.count; if (C.validDay(v)) r.until = v; d.rrule = C.cleanRule(r); }
    else if (n === 'remind') d.remind = v === '' ? null : +v;
    else return;
    if (n !== 'remind') drawEd();
  });
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !ED) return;
    const d = ED.d;
    if (b.dataset.cal) { d.cal = b.dataset.cal; ED.picked = true; write('hs-pc-cat', d.cal); drawEd(); return; }
    if (b.dataset.wd) { const own = C.WD[C.dowOf(C.dayOf(d.start))]; let l = d.rrule.byday || [own]; l = l.includes(b.dataset.wd) ? l.filter((x) => x !== b.dataset.wd) : [...l, b.dataset.wd]; d.rrule = C.cleanRule({ ...d.rrule, byday: l.length ? l : [own] }); drawEd(); return; }
    if (b.dataset.scope !== undefined) { if (!b.dataset.scope) { ED.menu = null; drawEd(); } else finish(ED.menu, b.dataset.scope); return; }
    if (b.dataset.a === 'close') leave(closeEd());
    if (b.dataset.a === 'note') { const id = C.noteOf(ED.o); closeEd(); setOn(false); UI.openNote(id); }
    if (b.dataset.a === 'del') { if (repeats(ED.o)) { ED.menu = 'del'; drawEd(); } else finish('del', 'all'); }
    if (b.dataset.a === 'save') {
      if (ED.isNew) { const o = ED.o; closeEd(); addNew({ ...o.ev, ...d }); return; }
      if (JSON.stringify(d) === ED.was) { closeEd(); return; }
      if (repeats(ED.o)) { ED.menu = 'save'; drawEd(); } else finish('save', 'all');
    }
  });
  function finish(what, scope) {
    const { o, d } = ED, w = JSON.parse(ED.was);
    closeEd();
    if (what === 'del') { commit(C.deleteSteps(S, o, scope, stamp()), `DELETED · ${o.ev.title || '(No title)'}`); return; }
    const p = {};
    if (d.start !== w.start || d.end !== w.end || d.allDay !== w.allDay) { p.start = d.start; p.end = d.end; p.allDay = d.allDay; if (view === 'month') day = C.dayOf(d.start); }
    for (const k of ['title', 'location', 'notes', 'cal', 'remind']) if (d[k] !== w[k]) p[k] = d[k];
    if (JSON.stringify(d.rrule) !== JSON.stringify(w.rrule)) p.rrule = d.rrule;
    commit(C.editSteps(S, o, p, scope, stamp()), 'SAVED');
  }

  // ---------- taps and the month swipe ----------
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.key) { const o = occOf(b.dataset.key); if (o) openEd(o, false); return; }
    if (b.dataset.v) { view = b.dataset.v; if (view === 'month' && day < C.todayKey()) day = C.todayKey(); draw(); return; }
    if (b.dataset.d) { day = b.dataset.d; draw(); return; }
    if (b.dataset.m) { month(+b.dataset.m); return; }
    if (b.dataset.a === 'add') quick();
    if (b.dataset.a === 'new') openNew(view === 'month' ? day : C.todayKey());
    if (b.dataset.a === 'newday') openNew(day);
    if (b.dataset.a === 'today') { day = C.todayKey(); draw(); }
    if (b.dataset.a === 'more') { more += 120; draw(); }
  });
  function month(n) { const m = C.addMonths(`${day.slice(0, 7)}-01`, n), t = C.todayKey(); day = m.slice(0, 7) === t.slice(0, 7) ? t : m; draw(); }
  let sw = null;
  root.addEventListener('touchstart', (e) => { sw = e.touches.length === 1 && e.target.closest('.pc-grid') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  root.addEventListener('touchend', (e) => {
    if (!sw) return; const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y; sw = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (e.cancelable) e.preventDefault(); month(dx < 0 ? 1 : -1); } // (mostly sideways only: scrolling stays scrolling)
  });

  // ---------- staying fresh ----------
  addEventListener('hs-tab', (e) => { if (e.detail === 'notes') { if (on) draw(); pull(); } else { if (ED) leave(closeEd()); ubar.classList.add('hidden'); } });
  addEventListener('hs-up', (e) => { if (e.detail) pull(); draw(); });
  addEventListener('hs-refresh', (e) => { if (e.detail.tab === 'notes' || queue.length) e.detail.wait.push(Promise.resolve(pull())); });
  hs.on?.('cal-changed', () => pull());
  window.PhoneBox?.on?.('wiped', () => { base = null; try { localStorage.removeItem(COPY); } catch {} rebuild(true); });
  let shown = C.todayKey();
  setInterval(() => { const t = C.todayKey(); if (t !== shown) { if (day === shown) day = t; shown = t; dispatchEvent(new Event('hs-cal-changed')); } if (on && !ED && UI.tab() === 'notes') draw(); }, 60000);

  window.PhoneCal = {
    open(d) { UI.show('notes'); if (C.validDay(d)) { view = 'month'; day = d; } else view = 'agenda'; setOn(true); document.querySelector('main').scrollTop = 0; },
    peek: () => C.upcoming(S, Date.now(), 3).map(({ title, when, start, allDay }) => ({ title, when, start, allDay })),
    _: { state: () => S, queue: () => queue, base: () => base, pull },
  };
  rebuild(false);
  dispatchEvent(new Event('hs-cal-changed'));
  if (UI.up()) pull();
})();
