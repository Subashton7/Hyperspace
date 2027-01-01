// TO-DO changes, one small step at a time, the same rules on the phone and on the laptop.
// The phone keeps its own copy of LISTS (todo.json) and records every change as one of these steps. It shows its copy
// with the waiting steps applied at once (laptop off or not); the laptop applies the very same steps when they arrive.
// Every step is safe to do twice (the phone makes the ids), so a step sent again after a dropped connection changes
// nothing. Steps:
//   add  { id, text, cat, star, due, note }     edit { id, text?, cat?, star?, due?, note? }    tick { id, on }
//   del  { id }                                 cadd { id, name, color }
//   dadd { id, text }   dren { id, text }   ddel { id }   dtick { id, on, day }     (DAILY habits)
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.HSTodoOps = make();
})(typeof self !== 'undefined' ? self : this, () => {
  const ID = /^[\w-]{4,40}$/;
  const DAY = /^\d{4}-\d\d-\d\d$/;
  const COLORS = ['#00ff6e', '#38e8ff', '#ff4fd8', '#ffb020', '#a970ff', '#ff5c5c', '#c8ff3a', '#4f8bff'];
  const str = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
  const line = (v, n) => str(v, n).replace(/\s+/g, ' ');
  const dueOf = (v) => { if (v == null || v === '') return null; const ms = Date.parse(v); return isNaN(ms) ? undefined : new Date(ms).toISOString(); };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const dayOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  // make sure the parts every step needs are there (an old or empty todo.json)
  function shape(s) {
    s = s && typeof s === 'object' ? s : {};
    if (!Array.isArray(s.tasks)) s.tasks = [];
    if (!Array.isArray(s.daily)) s.daily = [];
    if (!Array.isArray(s.cats) || !s.cats.length) s.cats = [{ id: 'general', name: 'General', color: COLORS[0] }];
    if (!s.cats.some((c) => c && c.id === 'general')) s.cats.unshift({ id: 'general', name: 'General', color: COLORS[0] });
    return s;
  }
  function setDue(t, due) {
    if (due === null) { delete t.due; delete t.reminded; return; }
    t.due = due;
    // (a time already gone: no reminder pops up for it; a new time: remind again)
    if (Date.parse(due) <= Date.now()) t.reminded = true; else delete t.reminded;
  }

  // Check a step and tidy it up. Returns the clean step, or throws with a plain reason.
  function clean(o) {
    if (!o || typeof o !== 'object') throw new Error('bad change');
    const a = String(o.a || '');
    const id = String(o.id || '');
    if (!ID.test(id)) throw new Error('bad item id');
    const out = { a, id };
    if (a === 'add' || a === 'edit') {
      if (a === 'add' || 'text' in o) { out.text = line(o.text, 300); if (!out.text) throw new Error('empty item'); }
      if ('cat' in o) { out.cat = String(o.cat || 'general'); if (!ID.test(out.cat) && out.cat !== 'general') throw new Error('bad category'); }
      if ('star' in o) out.star = !!o.star;
      if ('due' in o) { out.due = dueOf(o.due); if (out.due === undefined) throw new Error('that due date makes no sense'); }
      if ('note' in o) out.note = str(o.note, 2000);
      return out;
    }
    if (a === 'tick') { out.on = !!o.on; return out; }
    if (a === 'del' || a === 'ddel') return out;
    if (a === 'cadd') { out.name = line(o.name, 40); if (!out.name) throw new Error('empty category name'); out.color = /^#[0-9a-f]{6}$/i.test(o.color || '') ? o.color : null; return out; }
    if (a === 'dadd' || a === 'dren') { out.text = line(o.text, 120); if (!out.text) throw new Error('empty daily item'); return out; }
    if (a === 'dtick') { out.on = !!o.on; out.day = String(o.day || ''); if (!DAY.test(out.day)) throw new Error('bad day'); return out; }
    throw new Error('not available from the phone');
  }

  // Apply one (clean) step to the whole to-do state, in place. ctx.today = 'YYYY-MM-DD' where the step is applied
  // (daily ticks more than a week old, or for a day still to come, don't count). Returns true if anything changed.
  function apply(s, o, ctx = {}) {
    shape(s);
    const today = ctx.today || dayOf();
    const task = s.tasks.find((t) => t && t.id === o.id);
    const daily = s.daily.find((d) => d && d.id === o.id);
    switch (o.a) {
      case 'add': {
        if (task) return false; // (already there: this step arrived twice)
        if (s.tasks.length >= 5000) throw new Error('LISTS is full (5000 items): clear out done ones on the laptop');
        const cat = o.cat && s.cats.some((c) => c.id === o.cat) ? o.cat : 'general';
        const t = { id: o.id, text: o.text, done: false, at: ctx.at || Date.now(), by: 'phone', cat, star: !!o.star };
        if (o.due) setDue(t, o.due);
        if (o.note) t.note = o.note;
        s.tasks.push(t);
        return true;
      }
      case 'edit': {
        if (!task) return false;
        if ('text' in o) task.text = o.text;
        if ('cat' in o) task.cat = s.cats.some((c) => c.id === o.cat) ? o.cat : 'general';
        if ('star' in o) task.star = o.star;
        if ('due' in o) setDue(task, o.due);
        if ('note' in o) { if (o.note) task.note = o.note; else delete task.note; }
        task.changed = ctx.at || Date.now();
        return true;
      }
      case 'tick': {
        if (!task || !!task.done === o.on) return false;
        task.done = o.on; task.doneAt = ctx.at || Date.now(); task.changed = task.doneAt;
        return true;
      }
      case 'del': {
        if (!task) return false;
        s.tasks = s.tasks.filter((t) => t !== task);
        return true;
      }
      case 'cadd': {
        if (s.cats.some((c) => c.id === o.id)) return false;
        if (s.cats.length >= 100) throw new Error('too many categories');
        s.cats.push({ id: o.id, name: o.name, color: o.color || COLORS[s.cats.length % COLORS.length], by: 'phone', made: ctx.at || Date.now() });
        return true;
      }
      case 'dadd': {
        if (daily) return false;
        if (s.daily.length >= 200) throw new Error('too many daily habits');
        s.daily.push({ id: o.id, text: o.text, days: [] });
        return true;
      }
      case 'dren': { if (!daily) return false; daily.text = o.text; return true; }
      case 'ddel': {
        if (!daily) return false;
        s.daily = s.daily.filter((d) => d !== daily);
        return true;
      }
      case 'dtick': {
        if (!daily) return false;
        const tomorrow = dayOf(new Date(Date.parse(`${today}T12:00:00`) + 864e5));
        if (o.day > tomorrow || Date.parse(today) - Date.parse(o.day) > 7 * 864e5) return false;
        const days = (Array.isArray(daily.days) ? daily.days : []).filter((x) => x !== o.day);
        if (o.on) days.push(o.day);
        daily.days = days.sort().slice(-400);
        return true;
      }
    }
    return false;
  }

  // days in a row a DAILY item was ticked, ending today (or yesterday, if today isn't ticked yet)
  function streak(it, today = dayOf()) {
    const set = new Set(Array.isArray(it.days) ? it.days : []);
    const d = new Date(`${today}T12:00:00`);
    if (!set.has(today)) d.setDate(d.getDate() - 1);
    let n = 0;
    while (set.has(dayOf(d)) && n < 1000) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  return { clean, apply, shape, streak, newId, dayOf, COLORS };
});
