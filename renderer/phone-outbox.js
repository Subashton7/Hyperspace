// SAVED ON THE PHONE FIRST: what you write or tick on the phone (NOTES pages, quick notes, LISTS ticks and new items)
// is kept on the phone the moment you type it, then sent to the laptop as soon as it answers. The laptop can be
// asleep, the Wi-Fi can drop, the phone can be locked mid-sentence: nothing is lost, it waits here and goes later.
// Also keeps a copy of the notes list, recently opened pages and LISTS, so they can be read with the laptop away.
// Everyday notes only: the laptop never sends the journal or private sections to the phone. (The copies are plain
// browser storage on the phone, so the phone's own passcode guards them; FORGET on the laptop wipes them.)
// window.PhoneBox: saveNote, newNote, addLine, tick, item, pendingFor, apply, kick, on, state, cache.
(() => {
  const K = { ops: 'hs-outbox', ids: 'hs-outbox-ids', failed: 'hs-outbox-failed', bodies: 'hs-note-cache', list: 'hs-notes-list', lists: 'hs-lists', cursor: 'hs-sync-cursor', syncAt: 'hs-sync-at', fullAt: 'hs-sync-full' };
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  let ops = read(K.ops, []), ids = read(K.ids, {}), failed = read(K.failed, []);
  const S = { sending: false, locked: false, full: false };
  let inflight = null; // the change being sent right now
  const listeners = {};
  const emit = (ev, d) => (listeners[ev] || []).forEach((fn) => { try { fn(d); } catch (e) { console.error(e); } });
  function persist() {
    S.full = !write(K.ops, ops);
    write(K.ids, ids); write(K.failed, failed);
    emit('change', state());
  }
  const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const tmp = () => `tmp-${uid()}`;
  const real = (id) => ids[id] || id; // a page made on the phone gets the laptop's id once it's sent
  const now = () => new Date().toISOString();
  // every change has its own id, and a new one each time its content changes: the laptop does each version once
  const opId = (o, extra = '') => `${o.uid}.${o.rev || 1}${extra}`;

  // ---------- writing (all instant: localStorage only) ----------
  function saveNote(id, base, title, body) {
    id = real(id);
    const o = ops.find((x) => (x.k === 'new' && x.tmp === id) || (x.k === 'save' && x.id === id));
    if (o) { o.title = title; o.body = body; o.rev = (o.rev || 1) + 1; o.at = now(); }
    else ops.push({ k: 'save', uid: uid(), id, base: base || null, title, body, rev: 1, at: now() });
    persist(); kick();
    return id;
  }
  function newNote(title, body) {
    const id = tmp();
    ops.push({ k: 'new', uid: uid(), tmp: id, title, body, rev: 1, at: now() });
    persist(); kick();
    return id;
  }
  function addLine(text) { ops.push({ k: 'add', uid: uid(), text, rev: 1, at: now() }); persist(); kick(); }
  function tick(kind, id, on, day) {
    // a to-do added on the phone and not sent yet: ticking it off just means it isn't sent. If it's being sent right
    // now, it's ticked off on the laptop as soon as it arrives there
    const it = ops.find((x) => x.k === 'item' && x.tmp === id);
    if (it) {
      if (it === inflight) { it.done = on; it.day = day; it.rev = (it.rev || 1) + 1; }
      else if (on) ops = ops.filter((x) => x !== it);
      persist(); return;
    }
    const o = ops.find((x) => x.k === 'tick' && x.kind === kind && x.id === id && x.day === day);
    if (o) { o.on = on; o.at = now(); o.rev = (o.rev || 1) + 1; } else ops.push({ k: 'tick', uid: uid(), kind, id, on, day, rev: 1, at: now() });
    persist(); kick();
  }
  function item(text) { const id = tmp(); ops.push({ k: 'item', uid: uid(), tmp: id, text, rev: 1, at: now() }); persist(); kick(); return id; }
  // the full TO-DO (renderer/todo-ops.js): one step per change; the phone makes the ids, so no waiting for the laptop
  function todo(op) { ops.push({ k: 'todo', uid: uid(), op, t: Date.now(), rev: 1, at: now() }); persist(); kick(); }
  // LIFE check-in for a day: the fields filled in (a later change to the same day joins the one still waiting)
  function life(date, patch) {
    const o = ops.find((x) => x.k === 'life' && x.date === date && x !== inflight);
    if (o) { Object.assign(o.patch, patch); o.rev = (o.rev || 1) + 1; o.at = now(); }
    else ops.push({ k: 'life', uid: uid(), date, patch: { ...patch }, rev: 1, at: now() });
    persist(); kick();
  }
  // SET PREP (phone-prep.js): a track's stars / tags / note. Changes to the same track that haven't gone yet join up;
  // t = when it was last changed here, so a change made offline never beats a newer one made on the laptop
  function prep(id, patch) {
    const o = ops.find((x) => x.k === 'prep' && x.id === id && x !== inflight);
    if (o) { Object.assign(o.patch, patch); o.t = Date.now(); o.rev = (o.rev || 1) + 1; o.at = now(); }
    else ops.push({ k: 'prep', uid: uid(), id, patch: { ...patch }, t: Date.now(), rev: 1, at: now() });
    persist(); kick();
  }
  const pendingPrep = () => { const m = {}; for (const o of ops) if (o.k === 'prep') m[o.id] = { ...(m[o.id] || {}), ...o.patch }; return m; };
  const pendingTodo = () => ops.filter((x) => x.k === 'todo').map((x) => ({ ...x.op, t: x.t }));
  const pendingLife = () => { const m = {}; for (const o of ops) if (o.k === 'life') m[o.date] = { ...(m[o.date] || {}), ...o.patch }; return m; };

  // ---------- reading ----------
  // the newest version of a page that's still waiting here (newer than anything the laptop has)
  function pendingFor(id) { id = real(id); return ops.find((x) => (x.k === 'new' && x.tmp === id) || (x.k === 'save' && x.id === id)) || null; }
  const newPages = () => ops.filter((x) => x.k === 'new');
  // LISTS as they'll be once everything here is sent
  function apply(L) {
    if (!L) return L;
    const out = { ...L, daily: L.daily.map((d) => ({ ...d })), tasks: L.tasks.map((t) => ({ ...t })) };
    for (const o of ops) {
      if (o.k === 'tick' && o.kind === 'daily' && (!o.day || o.day === L.day)) { const d = out.daily.find((x) => x.id === o.id); if (d) { d.done = o.on; d.waiting = true; } }
      if (o.k === 'tick' && o.kind === 'task') { const t = out.tasks.find((x) => x.id === o.id); if (t) { t.done = o.on; t.waiting = true; } }
      if (o.k === 'item') out.tasks.push({ id: o.tmp, text: o.text, star: false, due: null, done: !!o.done, waiting: true });
    }
    return out;
  }
  const state = () => ({ n: ops.length, failed: failed.length, sending: S.sending, locked: S.locked, full: S.full });

  // ---------- EVERY everyday note, kept on the phone ----------
  // All of them live in the phone's own database (IndexedDB: room for thousands of pages), so NOTES opens, searches
  // and edits with the laptop off, from anywhere. sync() brings over what changed on the laptop whenever it can be
  // reached; pages deleted there go here too. (If the phone has no database, e.g. a private tab, the last 25 opened
  // pages are kept the old way.)
  const DB = { db: null, mem: new Map() };
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  DB.ready = (async () => {
    try {
      const o = indexedDB.open('hs-notes', 1);
      o.onupgradeneeded = () => o.result.createObjectStore('notes', { keyPath: 'id' });
      DB.db = await req(o);
      DB.db.onversionchange = () => { try { DB.db.close(); } catch {} DB.db = null; }; // (FORGET wipes it: let go at once)
      for (const n of await req(DB.db.transaction('notes').objectStore('notes').getAll())) DB.mem.set(n.id, n);
    } catch { DB.db = null; }
    // (the older 25-page copy: moved into the database once, then gone; without a database it stays the copy)
    const legacy = Object.values(read(K.bodies, {}));
    for (const n of legacy) if (!DB.mem.has(n.id)) DB.mem.set(n.id, n);
    if (DB.db && legacy.length) { if (await dbDo((st) => legacy.forEach((n) => st.put(n)))) { try { localStorage.removeItem(K.bodies); } catch {} } }
    try { navigator.storage?.persist?.(); } catch {} // ask the phone not to clear it when space runs low
  })();
  // a database write; true once it is really stored (the sync only moves on when the phone kept what it got)
  const dbDo = (fn) => new Promise((res) => {
    if (!DB.db) return res(false);
    try {
      const tx = DB.db.transaction('notes', 'readwrite');
      tx.oncomplete = () => res(true); tx.onerror = () => res(false); tx.onabort = () => res(false);
      fn(tx.objectStore('notes'));
    } catch { res(false); }
  });
  const preview = (b) => String(b || '').replace(/\[picture \d+\]/g, '').replace(/[#*_>`~-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
  const cache = {
    ready: () => DB.ready,
    // the list: every page on the phone, newest first
    list() {
      if (!DB.mem.size) return read(K.list, null);
      const notes = [...DB.mem.values()].map((n) => ({ id: n.id, title: n.title, notebook: n.notebook, section: n.section, updated: n.updated, preview: preview(n.body) }))
        .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
      return { at: read(K.syncAt, null), notes };
    },
    setList: (l) => write(K.list, { at: now(), notes: l }),
    lists: () => read(K.lists, null),
    setLists: (L) => write(K.lists, L),
    note: (id) => DB.mem.get(real(id)) || null,
    body: (id) => DB.mem.get(real(id))?.body || '',
    setNote(n) {
      if (!n || !n.id) return;
      const v = { id: n.id, title: n.title, body: n.body, notebook: n.notebook, section: n.section, updated: n.updated, cut: !!n.cut, t: Date.now() };
      DB.mem.set(n.id, v);
      if (DB.db) { dbDo((st) => st.put(v)); return; }
      if (String(n.body || '').length > 150000) return;
      const all = read(K.bodies, {}); all[n.id] = v;
      // (no database: the 25 most recently opened pages; the oldest go first if the phone runs short of room)
      let keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t);
      for (const k of keys.slice(25)) delete all[k];
      keys = keys.slice(0, 25);
      while (!write(K.bodies, all) && keys.length) delete all[keys.pop()];
    },
  };
  // bring the phone up to date with the laptop (only what changed since last time; all of it the first time)
  let syncing = null;
  function sync() {
    if (syncing) return syncing;
    syncing = (async () => {
      await DB.ready;
      // (start over when the phone keeps no database, its copy is empty, and once a week anyway, in case a page's
      // date went backwards)
      const full = !DB.db || !DB.mem.size || Date.now() - (read(K.fullAt, 0) || 0) > 7 * 864e5;
      let cursor = full ? '' : read(K.cursor, ''), got = 0, r = null;
      for (let i = 0; i < 100; i++) {
        r = await hs.call('phoneNotesSync', cursor);
        if (r.locked) return { locked: true, exists: r.exists };
        // (a page typed on the phone and not sent yet keeps the phone's text in the list and search)
        const pages = (r.notes || []).map((n) => ({ ...n, t: Date.now() }));
        for (const n of pages) { const p = pendingFor(n.id); DB.mem.set(n.id, p ? { ...n, title: p.title, body: p.body } : n); }
        const kept = await dbDo((st) => pages.forEach((n) => st.put(DB.mem.get(n.id))));
        got += pages.length; cursor = r.cursor || cursor;
        if (kept) write(K.cursor, cursor); // (only once the phone has really stored them)
        emit('syncing', { got });
        if (!r.more) break;
      }
      // gone from the laptop (deleted, or moved into a private section): gone here too. Never on an empty or
      // suspiciously short list: a laptop that just opened NOTES (or a bad answer) must not wipe the phone
      const ids = Array.isArray(r?.ids) ? r.ids : null;
      let gone = [];
      if (ids && ids.length) {
        const keep = new Set(ids);
        gone = [...DB.mem.keys()].filter((id) => !keep.has(id) && !pendingFor(id));
        if (gone.length > 20 && gone.length > DB.mem.size * 0.3) gone = []; // (too many at once: wait for a calmer answer)
      }
      gone.forEach((id) => DB.mem.delete(id));
      await dbDo((st) => gone.forEach((id) => st.delete(id)));
      write(K.syncAt, now());
      if (full) write(K.fullAt, Date.now());
      emit('synced', { got, gone: gone.length });
      return { ok: true, got, gone: gone.length };
    })().finally(() => { syncing = null; });
    return syncing;
  }
  // FORGET / new pairing key on the laptop: every note kept here goes
  function wipe() {
    DB.mem.clear();
    try { DB.db?.close(); } catch {}
    DB.db = null;
    try { indexedDB.deleteDatabase('hs-notes'); } catch {}
    for (const k of [K.bodies, K.list, K.lists, K.cursor, K.syncAt, K.fullAt]) { try { localStorage.removeItem(k); } catch {} }
    // (and the MOBILE VERSION's copies: TO-DO, LIFE, GIG RADAR / VAULT / EXPERTS, the CLAUDE chat and its key)
    try { for (const k of Object.keys(localStorage)) if (k.startsWith('hs-m-')) localStorage.removeItem(k); } catch {}
    try { indexedDB.deleteDatabase('hs-more'); } catch {}
    emit('wiped', {});
  }

  // ---------- sending ----------
  let kickT = 0;
  function kick(ms = 300) { clearTimeout(kickT); kickT = setTimeout(flush, ms); }
  const copyTitle = (t) => `${String(t || '').trim() || 'Page'} (phone copy)`.slice(0, 200);
  const gone = (o) => { ops = ops.filter((x) => x !== o); persist(); };
  let sentNotes = false;
  async function flush() {
    if (S.sending || !ops.length || !window.hs || hs.plain || !hs.callOp) return;
    S.sending = true; emit('change', state());
    try {
      while (ops.length) {
        const o = ops[0], rev = o.rev;
        inflight = o;
        let r;
        try { r = await send(o); }
        catch (e) {
          if (e.net || e.refused) break; // the laptop isn't there (or this phone isn't paired): try again later
          // the laptop said no (page deleted there, a date as the title…): the text still isn't thrown away
          r = await rescue(o, e.message);
          if (r === 'stop') break;
        } finally { inflight = null; }
        if (r === 'locked') { S.locked = true; break; }
        S.locked = false;
        if (r?.failed) { gone(o); emit('failed', o); continue; }
        if (o.k === 'save' || o.k === 'new' || o.k === 'add') sentNotes = true;
        if (o.k === 'save' || o.k === 'new') {
          if (o.k === 'new' && r?.id) { ids[o.tmp] = r.id; emit('sent', { k: 'new', tmp: o.tmp, id: r.id, updated: r.updated }); }
          if (r?.copy) emit('sent', { k: 'copy', from: o.k === 'new' ? o.tmp : o.id, id: r.id, updated: r.updated, title: r.title });
          else if (o.k === 'save') emit('sent', { k: 'save', id: o.id, updated: r?.updated });
          // typed more while it was being sent? then that newer text goes next, from the version the laptop has now
          if (o.rev !== rev && r?.id) { Object.assign(o, { k: 'save', id: r.id, base: r.updated }); delete o.tmp; persist(); continue; }
        }
        // ticked again while it was on its way: send the newest tick too
        if (o.k === 'tick' && o.rev !== rev) { persist(); continue; }
        // a phone-made to-do ticked off while it was on its way: tick it off on the laptop now it's there
        if (o.k === 'item' && o.done) {
          const t = [...(r?.lists?.tasks || [])].reverse().find((x) => x.text === o.text);
          if (t) { Object.assign(o, { k: 'tick', kind: 'task', id: t.id, on: true, rev: (o.rev || 1) + 1 }); delete o.tmp; delete o.done; persist(); continue; }
        }
        gone(o);
      }
    } finally {
      S.sending = false; emit('change', state());
      // (notes went to the laptop: pick up the dates it gave them)
      if (sentNotes) { sentNotes = false; sync().catch(() => {}); }
    }
  }
  async function send(o) {
    const id = opId(o);
    if (o.k === 'save') {
      const r = await hs.callOp(id, 'phoneNoteSave', o.id, { title: o.title, body: o.body, base: o.base });
      if (r.locked) return 'locked';
      // changed on the laptop too since the phone last saw it: keep BOTH. The laptop's version stays as it is and
      // the phone's goes next to it as "… (phone copy)" (no question popping up, nothing written over)
      if (r.conflict) return copy(o);
      return r;
    }
    if (o.k === 'new') { const r = await hs.callOp(id, 'phoneNoteNew', o.title, o.body); return r.locked ? 'locked' : r; }
    if (o.k === 'add') { const r = await hs.callOp(id, 'phoneNoteAdd', o.text, o.at); return r.locked ? 'locked' : r; }
    if (o.k === 'tick') {
      // (gone on the laptop, or too old to count: nothing to tick)
      try { emit('lists', await hs.callOp(id, 'phoneListTick', o.kind, o.id, o.on, o.day)); } catch (e) { if (e.net || e.refused) throw e; }
      return {};
    }
    if (o.k === 'item') { const lists = await hs.callOp(id, 'phoneListAdd', o.text); emit('lists', lists); return { lists }; }
    if (o.k === 'todo' || o.k === 'life') {
      try {
        if (o.k === 'todo') emit('todo', await hs.callOp(id, 'phoneTodoOp', o.op, o.t));
        else emit('life', await hs.callOp(id, 'phoneLifeSave', o.date, o.patch));
      } catch (e) {
        // the laptop busy (file in use), not updated yet, LIFE folder away…: keep it and try again later
        if (!e.net && !e.refused && !REFUSED.test(e.message || '')) e.net = true;
        throw e;
      }
      return {};
    }
    if (o.k === 'prep') {
      try { emit('prep', await hs.callOp(id, 'cratePrepSet', o.id, o.patch, o.t)); } catch (e) {
        // (a laptop not updated yet, or busy: kept and tried again later; a real "no" about the change itself is not)
        if (!e.net && !e.refused && !PREP_NO.test(e.message || '')) e.net = true;
        throw e;
      }
      return {};
    }
    return {};
  }
  const PREP_NO = /^(that track is gone|no such track|stars must be|at most \d+ tags|bad tags|bad note|too many tracks)/;
  // a real "no" from the laptop about the change itself (anything else is tried again later)
  const REFUSED = /^(bad |empty |unknown habit|not a LIFE field|nothing filled in|only the last 60|that due date|not available from the phone|too many|LISTS is full)|must be (a whole number|a number)/;
  async function copy(o) {
    const t = copyTitle(o.title);
    const r = await hs.callOp(opId(o, '.copy'), 'phoneNoteNew', t, o.body);
    if (r.locked) return 'locked';
    return { ...r, copy: true, title: t };
  }
  async function rescue(o, why) {
    if (o.k === 'save' || o.k === 'new') {
      try { return await copy(o); } catch (e) { if (e.net || e.refused) return 'stop'; }
    }
    failed.push({ ...o, why }); // kept on the phone, shown as "couldn't send"
    return { failed: true };
  }

  window.PhoneBox = {
    saveNote, newNote, addLine, tick, item, todo, life, prep, pendingPrep, pendingTodo, pendingLife, pendingFor, newPages, apply, cache, state, real, sync, wipe,
    kick: () => kick(0),
    failedList: () => failed.slice(),
    clearFailed: () => { failed = []; persist(); },
    on: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); },
  };
  // older outbox entries (from before ids): give them one
  if (ops.some((o) => !o.uid)) { ops.forEach((o) => { o.uid = o.uid || uid(); o.rev = o.rev || 1; }); persist(); }
  // the laptop came back, or the phone came back to the app: send what's waiting
  // keep up to date: when the laptop comes back, when the phone comes back to the app, and every 3 minutes
  if (window.hs?.on) {
    hs.on('link', (l) => { if (l.connected) { kick(500); setTimeout(() => sync().catch(() => {}), 1500); } });
    hs.on('wake', () => { kick(500); sync().catch(() => {}); });
  }
  setInterval(() => { if (!document.hidden && window.hs && !hs.plain) sync().catch(() => {}); }, 180000);
  setInterval(() => { if (ops.length && !document.hidden) flush(); }, 20000);
  if (ops.length) kick(1500);
})();
