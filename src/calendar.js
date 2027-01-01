// CALENDAR (NOTES › CALENDAR): where it is kept on the laptop, the calls the page and the phone make, and reminders.
//   calendar.json       next to todo.json, outside the encrypted notes vault; saved whole (temp file, then swapped in),
//                       with the version before in calendar.json.bak. The journal is never written here.
//   calendar-fired.json which reminders were already shown, so a restart never shows one twice
// Changes come as small steps (renderer/cal-ops.js, the same rules the phone uses), each safe to do twice.
// Apart from main.js and without Electron at the top, so tests can load it on its own.
const fs = require('fs');
const path = require('path');
const C = require('../renderer/cal-ops');

module.exports = ({ file, broadcast = () => {}, notify = () => false, exportDir = () => null }) => {
  let S = null, rev = 0, timer = null;
  const firedFile = path.join(path.dirname(file), 'calendar-fired.json');

  function read(f) {
    const t = fs.readFileSync(f, 'utf8');
    const s = JSON.parse(t);
    if (!s || typeof s !== 'object' || !Array.isArray(s.events)) throw new Error('not a calendar file');
    return s;
  }
  function state() {
    if (S) return S;
    try { S = read(file); }
    catch (e) {
      if (e.code !== 'ENOENT') { // damaged: keep it aside, use the copy from before
        try { fs.renameSync(file, `${file}.damaged-${Date.now()}`); } catch {}
        console.error('calendar.json could not be read:', e.message);
      }
      try { S = read(`${file}.bak`); if (e.code !== 'ENOENT') console.error('calendar: opened the copy from before'); } catch { S = {}; }
    }
    C.shape(S);
    rev = Number.isFinite(S.rev) ? S.rev : 0;
    return S;
  }
  function save() {
    C.purge(S);
    S.rev = rev;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(S));
    try { if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak`); } catch {}
    fs.renameSync(tmp, file);
  }
  function applyAll(ops, from) {
    const s = state();
    let changed = false;
    try { for (const o of ops) if (C.apply(s, o)) changed = true; }
    finally { if (changed) { rev = Math.max(rev + 1, Date.now()); save(); broadcast('cal-changed', { rev, from }); } } // (a step that fails halfway: what went in before it is still saved)
    return changed;
  }
  // BACKUP HEALTH › RESTORE (src/lists-backup.js): a whole calendar from a copy takes the place of this one
  function replace(s) {
    state();
    S = C.shape(JSON.parse(JSON.stringify(s)));
    rev = Math.max(rev + 1, Date.now());
    save();
    broadcast('cal-changed', { rev, from: 'restore' });
  }
  const list = (v) => { if (!Array.isArray(v)) throw new Error('bad change list'); return v.slice(0, 5000).map((o) => C.clean(o)); };

  // ---------- the NOTES page ----------
  const api = {
    calGet: () => { const s = state(); return { events: s.events, cats: s.cats, settings: s.settings, rev }; },
    calOps: (ops) => { applyAll(list(ops), 'page'); return api.calGet(); },
    calImport: (text) => {
      if (typeof text !== 'string' || !text.includes('BEGIN:VCALENDAR')) throw new Error('that file is not a calendar (.ics) file');
      if (text.length > 20e6) throw new Error('that calendar file is too big');
      const r = C.fromICS(text, state());
      if (r.steps.length) applyAll(r.steps.map((o) => C.clean(o)), 'import');
      const { steps, ...out } = r;
      return out;
    },
    calExport: () => {
      const dir = exportDir();
      if (!dir) throw new Error('no folder to save in');
      fs.mkdirSync(dir, { recursive: true });
      const name = `HYPERSPACE calendar ${C.todayKey()}`;
      let f = path.join(dir, `${name}.ics`);
      for (let i = 2; fs.existsSync(f); i++) f = path.join(dir, `${name} (${i}).ics`);
      fs.writeFileSync(f, C.toICS(state()), 'utf8');
      return { name: path.basename(f), count: state().events.filter((e) => !e.deleted && !e.series).length };
    },
  };

  // ---------- the phone ----------
  // what the phone keeps: every event (not the deleted ones), categories and settings. have = the version it has.
  function phoneCal(have) {
    const s = state();
    if (have != null && have === rev) return { rev, same: true, at: Date.now() };
    const events = s.events.filter((e) => !e.deleted && e.start).map(({ uid, created, ...e }) => e);
    return { rev, events, cats: s.cats.filter((c) => !c.deleted), settings: { ...s.settings, _u: undefined }, at: Date.now() };
  }
  // changes made on the phone (laptop off at the time or not): the same steps, in order; none is dated in the future
  function phoneCalOps(ops) {
    const now = Date.now();
    applyAll(list(ops).map((o) => ({ ...o, u: Math.min(o.u, now + 60e3) })), 'phone');
    return phoneCal();
  }

  // ---------- reminders ----------
  let fired = null;
  const firedSet = () => {
    if (!fired) { try { fired = new Map(JSON.parse(fs.readFileSync(firedFile, 'utf8'))); } catch { fired = new Map(); } }
    return fired;
  };
  function check(now = Date.now()) {
    const f = firedSet(), due = C.dueReminders(state(), now, f);
    if (!due.length) return 0;
    for (const r of due) {
      f.set(r.key, now);
      const soon = Math.round((C.toMs(r.occ.allDay ? `${r.occ.start}T09:00` : r.occ.start) - now) / 60e3);
      const lead = r.occ.allDay ? '' : soon > 1 ? `in ${soon < 90 ? `${soon} min` : `${Math.round(soon / 60)} h`} · ` : soon >= -1 ? 'now · ' : `started ${-soon < 90 ? `${-soon} min` : `${Math.round(-soon / 60)} h`} ago · `;
      notify({ title: r.title, body: `${lead}${r.body}`, view: 'notes', item: `cal:${r.occ.key}` });
    }
    const cut = now - 14 * 864e5;
    for (const [k, t] of f) if (t < cut) f.delete(k);
    try { fs.writeFileSync(firedFile, JSON.stringify([...f])); } catch {}
    return due.length;
  }
  function start() { if (!timer) { timer = setInterval(() => { try { check(); } catch (e) { console.error('calendar reminders', e.message); } }, 30e3); setTimeout(() => { try { check(); } catch {} }, 8000); } }

  return { api, phone: { phoneCal, phoneCalOps }, check, start, state, replace };
};
