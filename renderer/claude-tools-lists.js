// CLAUDE tab agent tools: LISTS (the TO-DO tab: tasks, categories, DAILY) and a recent-NOTES card.
// TO-DO data is todo.json (src/main.js todoGet / todoSave), the same file renderer/todo.js draws:
//   tasks: [{ id, text, cat, due (ISO), star, done, doneAt, at, note?, reminded? }], cats: [{ id, name, color }],
//   daily: [{ id, text, days: ['YYYY-MM-DD', ...] }]
// Writes re-read todo.json right before changing one item, then make the open LISTS tab (and side dock) reload it
// (todo-changed), so a later tick there can't undo the change. Phone lists (phoneLists) are this same data, so no
// separate tools for them.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (typeof hs === 'undefined' || hs.remote || !window.hsClaudeTools) return;
  const T = window.hsClaudeTools, K = T.KIT;
  const COLORS = ['#00ff6e', '#c6ff00', '#19e6ff', '#ff4fd8', '#b388ff', '#ff8a65', '#ffd54f', '#7fd8a0'];
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dueMs = (t) => { const m = t && t.due ? Date.parse(t.due) : NaN; return isNaN(m) ? Infinity : m; };
  const dueLabel = (t) => { const m = dueMs(t); if (m === Infinity) return ''; const d = new Date(m); return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`; };
  const short = (s, n = 60) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

  // last todo.json seen (describe() is not async, so the ALLOW card text reads this)
  let cache = null;
  async function load() {
    const s = (await K.call('todoGet')) || {};
    if (!Array.isArray(s.tasks)) s.tasks = [];
    if (!Array.isArray(s.daily)) s.daily = [];
    if (!Array.isArray(s.cats) || !s.cats.length) s.cats = [{ id: 'general', name: 'General', color: COLORS[0] }];
    if (!s.cats.some((c) => c.id === 'general')) s.cats.unshift({ id: 'general', name: 'General', color: COLORS[0] });
    cache = s;
    return s;
  }
  const refresh = () => { load().catch(() => {}); };
  refresh();
  if (hs.on) hs.on('todo-changed', refresh);

  // save the whole state, then tell the LISTS tab to reload. todoSaveNotify (if main.js has it) does both; otherwise
  // todoSave + a no-change tick through todoDockTick, which broadcasts todo-changed.
  let noNotify = false; // main.js has no todoSaveNotify (asked once, then not again)
  async function save(s, keepId) {
    if (!noNotify) { try { await K.call('todoSaveNotify', s); return; } catch (e) { if (!/no such call/i.test(String(e && e.message))) throw e; noNotify = true; } }
    await K.call('todoSave', s);
    const t = s.tasks.find((x) => x && x.id === keepId && !x.done) || s.tasks.find((x) => x && !x.done);
    if (t) { await K.call('todoDockTick', 'task', t.id, false); return; }
    const today = ymd(), d = s.daily.find(Boolean);
    if (d) await K.call('todoDockTick', 'daily', d.id, Array.isArray(d.days) && d.days.includes(today));
    // nothing left to nudge with: the tab reloads next time it is opened
  }

  const catById = (s, id) => s.cats.find((c) => c.id === id) || s.cats.find((c) => c.id === 'general');
  const findCat = (s, q) => { q = K.low(q).trim(); return q ? s.cats.find((c) => K.low(c.id) === q || K.low(c.name) === q) : null; };
  // a near miss is still that category ("black friday" for "Black Friday 2026", "project" for "Projects"): only if exactly one fits
  const fuzzCat = (s, q) => { q = K.low(q).trim().replace(/s$/, ''); if (q.length < 3) return null; const m = s.cats.filter((c) => { const n = K.low(c.name).replace(/s$/, ''); return n.includes(q) || q.includes(n); }); return m.length === 1 ? m[0] : null; };
  const catList = (s) => s.cats.map((c) => c.name).join(', ');
  // 'YYYY-MM-DD' (6 pm that day, like the tab's "Today") or 'YYYY-MM-DD HH:MM' -> ISO; '' -> null; bad -> throws
  function parseDue(v) {
    v = String(v ?? '').trim();
    if (!v) return null;
    const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}))?$/);
    if (!m) throw new Error('Due dates look like 2026-11-20 or 2026-11-20 14:30.');
    const d = new Date(+m[1], +m[2] - 1, +m[3], m[4] != null ? +m[4] : 18, m[5] != null ? +m[5] : 0);
    if (isNaN(d.getTime()) || d.getMonth() !== +m[2] - 1 || +m[4] > 23 || +m[5] > 59) throw new Error('That due date is not a real date.');
    return d.toISOString();
  }
  function setDue(t, iso) { delete t.reminded; if (iso) { t.due = iso; if (Date.parse(iso) <= Date.now()) t.reminded = true; } else delete t.due; }
  const cleanText = (v, n) => K.scrub(String(v ?? '').replace(/\s+/g, ' ').trim()).slice(0, n);
  const starVal = (v) => { v = K.low(v).trim(); return v === 'yes' || v === 'true' ? true : v === 'no' || v === 'false' ? false : null; };
  const taskFacts = (s, t) => ({ text: t.text, category: catById(s, t.cat).name, due: t.due ? dueLabel(t) : 'none', star: t.star ? 'yes' : 'no' });

  const defs = [
    { name: 'todo_show', ok: false, description: 'Show the user\'s TO-DO tasks as a list in the chat, each with a DONE button: overdue first, then due in the next 7 days, then starred, then the rest. category = a category name ("" = all); include_done adds the finished ones at the end. Returns the same tasks (id, text, category, due, star) for you.',
      input_schema: K.obj({ category: K.str('Category name, or "" for all'), include_done: { type: 'boolean', description: 'Also list finished tasks' } }) },
    { name: 'todo_add_full', ok: true, description: 'Add a TO-DO task with a category, due date and star. Asks the user first. category = an existing category name ("" = General); a name that does not exist yet is NOT created: the task goes to General and the answer says so (the user makes categories themself, in LISTS). due = "YYYY-MM-DD" (6 pm that day), "YYYY-MM-DD HH:MM", or "" for none.',
      input_schema: K.obj({ text: K.str('What to do'), category: K.str('Category name, or ""'), due: K.str('Due date, or ""'), star: { type: 'boolean', description: 'Priority star (shows first)' } }) },
    { name: 'todo_edit', ok: true, description: 'Change one TO-DO task by id (from todo_show / todo_list). Asks the user first. Empty string = keep as is. category must already exist. due: a date as in todo_add_full, "none" to clear it, "" to keep. star: "yes", "no" or "" to keep.',
      input_schema: K.obj({ id: K.str('Task id'), text: K.str('New text, or ""'), category: K.str('Category name, or ""'), due: K.str('New due date, "none", or ""'), star: K.str('"yes", "no" or ""', { enum: ['yes', 'no', ''] }) }) },
    { name: 'todo_remove', ok: true, description: 'Delete one TO-DO task by id for good (the LISTS tab has no undo; to just finish a task use todo_done). Asks the user first.',
      input_schema: K.obj({ id: K.str('Task id') }) },
    { name: 'todo_categories', ok: false, description: 'The TO-DO categories with how many open and finished tasks each has.',
      input_schema: K.obj({}) },
    { name: 'daily_list', ok: false, description: 'The user\'s DAILY items (things to do every day, they start unticked at midnight): whether each is ticked today and the streak of days in a row. Shown as a list with a TICK button.',
      input_schema: K.obj({}) },
    { name: 'daily_tick', ok: true, description: 'Tick (done = true) or untick (done = false) one DAILY item for today, by id from daily_list. Asks the user first.',
      input_schema: K.obj({ id: K.str('Daily item id'), done: { type: 'boolean', description: 'true = tick for today, false = untick' } }) },
    { name: 'notes_recent_card', ok: false, description: 'Show the user\'s most recently changed everyday NOTES pages as a list in the chat (title, notebook, when it changed). Returns id, title, notebook, section, updated for each (up to 40). Journal and private pages are never included.',
      input_schema: K.obj({}) },
  ];

  function streak(it) {
    const days = new Set(Array.isArray(it.days) ? it.days : []), d = new Date(); let n = 0;
    if (!days.has(ymd(d))) d.setDate(d.getDate() - 1);
    while (days.has(ymd(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  const when = (u) => { const ms = typeof u === 'number' ? u : /^\d+$/.test(String(u)) ? Number(u) : Date.parse(u); return isFinite(ms) ? K.ago(ms) : ''; };

  async function run(name, input) {
    input = input || {};
    switch (name) {
      case 'todo_show': {
        const s = await load(), now = Date.now(), soon = now + 7 * 86400000;
        let cat = null;
        if (String(input.category || '').trim()) { cat = findCat(s, input.category); if (!cat) throw new Error(`No category "${input.category}". Categories: ${catList(s)}.`); }
        const mine = s.tasks.filter((t) => t && (!cat || catById(s, t.cat).id === cat.id));
        const rank = (t) => (dueMs(t) < now ? 0 : dueMs(t) <= soon ? 1 : t.star ? 2 : 3);
        const open = mine.filter((t) => !t.done).sort((a, b) => rank(a) - rank(b) || (rank(a) < 2 ? dueMs(a) - dueMs(b) : (a.at || 0) - (b.at || 0)));
        const fin = input.include_done === true ? mine.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)) : [];
        const list = [...open, ...fin].slice(0, 200);
        const badge = (t) => (t.done ? 'DONE' : rank(t) === 0 ? 'OVERDUE' : rank(t) === 1 ? (new Date(dueMs(t)).toDateString() === new Date().toDateString() ? 'TODAY' : 'SOON') : t.star ? '★' : undefined);
        const rows = list.map((t) => ({ title: (t.star && !t.done ? '★ ' : '') + short(t.text, 140), sub: [catById(s, t.cat).name, t.due ? 'due ' + dueLabel(t) : ''].filter(Boolean).join(' · '), badge: badge(t),
          action: t.done ? undefined : { label: 'DONE', tool: 'todo_done', input: { id: t.id } } }));
        const title = `TO-DO${cat ? ' · ' + cat.name : ''} · ${open.length} open`;
        const text = K.J({ open: open.length, overdue: open.filter((t) => rank(t) === 0).length, shown: list.length,
          tasks: list.map((t) => ({ id: t.id, text: t.text, category: catById(s, t.cat).name, due: t.due ? dueLabel(t) : undefined, star: t.star || undefined, overdue: !t.done && rank(t) === 0 ? true : undefined, done: t.done || undefined })) });
        return { text, card: { kind: 'list', title, rows, note: rows.length ? undefined : 'Nothing to do here.' } };
      }
      case 'todo_add_full': {
        const text = cleanText(input.text, 200); if (!text) throw new Error('The task needs some text.');
        const due = parseDue(input.due), s = await load(), cname = cleanText(input.category, 30);
        let cat = cname ? findCat(s, cname) : catById(s, 'general'), missed = '';
        if (!cat) { cat = fuzzCat(s, cname); if (!cat) { cat = catById(s, 'general'); missed = cname; } } // never invent a category: stray ones piled up this way
        const t = { id: newId(), text, done: false, at: Date.now(), by: 'claude', cat: cat.id, star: input.star === true };
        setDue(t, due);
        s.tasks.push(t);
        await save(s, t.id); cache = s;
        return `Added "${text}" to ${cat.name}${missed ? ` (there is no category called "${missed}", so it went to General; the user can move it, or make that category in LISTS first)` : ''}${due ? ', due ' + dueLabel(t) : ''}${t.star ? ', starred' : ''}. Id ${t.id}.`;
      }
      case 'todo_edit': {
        const s = await load(), t = s.tasks.find((x) => x && x.id === String(input.id || ''));
        if (!t) throw new Error('No task with that id. Use todo_show to get the ids.');
        const text = cleanText(input.text, 200), cname = cleanText(input.category, 30), dv = String(input.due ?? '').trim(), star = String(input.star ?? '').trim() ? starVal(input.star) : null;
        if (String(input.star ?? '').trim() && star === null) throw new Error('star must be "yes", "no" or "".');
        let cat = null;
        if (cname) { cat = findCat(s, cname); if (!cat) throw new Error(`No category "${cname}". Categories: ${catList(s)}.`); }
        const due = dv && K.low(dv) !== 'none' ? parseDue(dv) : null;
        if (!text && !cat && !dv && star === null) throw new Error('Nothing to change.');
        const before = taskFacts(s, t);
        if (text) t.text = text;
        if (cat) t.cat = cat.id;
        if (dv) setDue(t, K.low(dv) === 'none' ? null : due);
        if (star !== null) t.star = star;
        await save(s, t.id); cache = s;
        const after = taskFacts(s, t), ch = Object.keys(after).filter((k) => after[k] !== before[k]).map((k) => `${k}: ${before[k]} → ${after[k]}`);
        return ch.length ? `Changed the task. ${ch.join('; ')}.` : 'The task already looked like that; nothing changed.';
      }
      case 'todo_remove': {
        const s = await load(), id = String(input.id || ''), t = s.tasks.find((x) => x && x.id === id);
        if (!t) throw new Error('No task with that id. Use todo_show to get the ids.');
        s.tasks = s.tasks.filter((x) => !(x && x.id === id));
        await save(s); cache = s;
        return `Deleted "${t.text}" (it was in ${catById(s, t.cat).name}${t.done ? ', already done' : ''}).`;
      }
      case 'todo_categories': {
        const s = await load();
        const rows = s.cats.filter((c) => !(c.id === 'general' && s.hideGeneral && !s.tasks.some((t) => t && catById(s, t.cat).id === 'general'))).map((c) => { const m = s.tasks.filter((t) => t && catById(s, t.cat).id === c.id); return { name: c.name, open: m.filter((t) => !t.done).length, done: m.filter((t) => t.done).length }; });
        return { text: K.J({ categories: rows }), card: { kind: 'table', title: 'TO-DO CATEGORIES', cols: ['CATEGORY', 'OPEN', 'DONE'], rows: rows.map((r) => [r.name, String(r.open), String(r.done)]) } };
      }
      case 'daily_list': {
        const s = await load(), day = ymd();
        const items = s.daily.filter(Boolean).slice(0, 100).map((d) => ({ id: d.id, text: d.text, doneToday: Array.isArray(d.days) && d.days.includes(day), streak: streak(d), daysTotal: (d.days || []).length }));
        const n = items.filter((i) => i.doneToday).length;
        const rows = items.map((i) => ({ title: short(i.text, 140), sub: `${i.streak ? i.streak + ' day' + (i.streak === 1 ? '' : 's') + ' in a row · ' : ''}ticked on ${i.daysTotal} day${i.daysTotal === 1 ? '' : 's'}`, badge: i.doneToday ? 'DONE TODAY' : undefined,
          action: i.doneToday ? { label: 'UNTICK', tool: 'daily_tick', input: { id: i.id, done: false } } : { label: 'TICK', tool: 'daily_tick', input: { id: i.id, done: true } } }));
        return { text: K.J({ today: day, ticked: n, total: items.length, items }), card: { kind: 'list', title: `DAILY · ${n}/${items.length} today`, rows, note: rows.length ? undefined : 'No DAILY items yet. Add them in the LISTS tab.' } };
      }
      case 'daily_tick': {
        if (typeof input.done !== 'boolean') throw new Error('done must be true or false.');
        const s = await load(), d = s.daily.find((x) => x && x.id === String(input.id || ''));
        if (!d) throw new Error('No DAILY item with that id. Use daily_list.');
        await K.call('todoDockTick', 'daily', d.id, input.done); refresh();
        return `${input.done ? 'Ticked' : 'Unticked'} "${d.text}" for today.`;
      }
      case 'notes_recent_card': {
        // claudeNotes is the core's everyday-notes-only door (KIT.call blocks 'claude*', so this uses plain call, list op only)
        const r = await call('claudeNotes', 'list', '');
        if (!r || r.locked) throw new Error('NOTES is locked. The user needs to open the NOTES tab and unlock it first.');
        const pages = (r.notes || []).map(({ id, title, notebook, section, updated }) => ({ id, title: K.scrub(title), notebook, section: section || undefined, updated }));
        const rows = pages.map((p) => ({ title: short(p.title || 'Untitled', 140), sub: [p.notebook || 'Notes', p.section, when(p.updated)].filter(Boolean).join(' · ') }));
        return { text: K.J({ total: r.total, pages }), card: { kind: 'list', title: `RECENT NOTES · ${pages.length}${r.total > pages.length ? ' of ' + r.total : ''}`, rows, note: rows.length ? undefined : 'No everyday pages yet.' } };
      }
    }
    throw new Error('Unknown tool ' + name);
  }

  function describe(name, i) {
    i = i || {};
    const s = cache, t = s && s.tasks.find((x) => x && x.id === String(i.id || ''));
    if (name !== 'todo_add_full') refresh(); // fresher text for the next card
    switch (name) {
      case 'todo_add_full': {
        const c = s && String(i.category || '').trim() ? findCat(s, i.category) : null;
        let due = ''; try { const iso = parseDue(i.due); if (iso) due = ', due ' + dueLabel({ due: iso }); } catch { due = ', due date not valid'; }
        return `Add to TO-DO: "${short(i.text, 80)}" in ${String(i.category || '').trim() ? (c || fuzzCat(s, i.category) ? (c || fuzzCat(s, i.category)).name : `General (no category called ${i.category})`) : 'General'}${due}${i.star ? ', starred' : ''}`;
      }
      case 'todo_edit': {
        if (!t) return `Change TO-DO task ${i.id}`;
        const b = taskFacts(s, t), ch = [];
        if (String(i.text || '').trim()) ch.push(`text "${short(b.text, 50)}" → "${short(i.text, 50)}"`);
        if (String(i.category || '').trim()) { const c = findCat(s, i.category); ch.push(`category ${b.category} → ${c ? c.name : i.category + ' (not found)'}`); }
        if (String(i.due || '').trim()) { let a = 'none'; if (K.low(i.due).trim() !== 'none') { try { a = dueLabel({ due: parseDue(i.due) }); } catch { a = 'not a valid date'; } } ch.push(`due ${b.due} → ${a}`); }
        if (String(i.star || '').trim()) ch.push(`star ${b.star} → ${K.low(i.star)}`);
        return `Change "${short(t.text, 60)}": ${ch.join('; ') || 'nothing'}`;
      }
      case 'todo_remove': return t ? `Delete the TO-DO task "${short(t.text, 80)}" for good` : `Delete TO-DO task ${i.id} for good`;
      case 'daily_tick': {
        const d = s && s.daily.find((x) => x && x.id === String(i.id || ''));
        return `${i.done === false ? 'Untick' : 'Tick'} DAILY "${d ? short(d.text, 60) : i.id}" for today`;
      }
    }
    return name;
  }

  T.add({ defs, run, describe });
})();
