// CALENDAR logic, the same on the laptop (src/calendar.js, renderer/notes-cal.js) and on the phone (renderer/phone-cal.js).
// Works in node and in the browser (like todo-ops.js). Nothing here touches the screen, files or the network.
//
// Times are LOCAL WALL-CLOCK strings: 'YYYY-MM-DDTHH:MM' (timed) or 'YYYY-MM-DD' (all-day; the end day is NOT included,
// so a one-day all-day event runs 'D' to 'D+1'). "10pm-2am" is one event that ends the next day. Day maths runs on
// plain numbers (days since 1970), never on Date objects, so summer time can't move an event. A Date is made in two
// helpers only (toMs / fromMs), to turn a wall-clock time into a moment on this computer and back.
//
// Changes are small steps ("ops"), each safe to do twice; the phone queues them offline, the laptop applies the same
// steps when they arrive. Each event keeps `updated` (ms); the newer change wins (last write wins).
//   add    { ev }                      new event (or the same event again: newer wins)
//   edit   { id, set: {field: value} } change some fields (move = edit of start/end)
//   del    { id }  undel { id }        deleted events stay as a tombstone, so an older change can't bring them back
//   exdate { id, day, on }             skip (or un-skip) one day of a repeating event
//   cat    { cat: {id, name, color} }  catdel { id }      set { key, val }   (calendar settings)
// Every op carries u = when it was made (ms).
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.HSCalOps = make();
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const WEEK_START = 1; // Monday first everywhere: the grids, the mini month and weekly repeats (as the old journal calendar)
  const pad = (n) => String(n).padStart(2, '0');

  // ================= days as plain numbers =================
  function dayNum(y, m, d) { // days since 1970-01-01 (m 1..12)
    y -= m <= 2 ? 1 : 0;
    const era = Math.floor(y / 400), yoe = y - era * 400;
    const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  function civil(n) {
    n += 719468;
    const era = Math.floor(n / 146097), doe = n - era * 146097;
    const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153);
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1, m = mp + (mp < 10 ? 3 : -9);
    return { y: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d };
  }
  const dow = (n) => (((n + 4) % 7) + 7) % 7; // 0 = Sunday
  const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = (y, m) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  function split(k) {
    const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?$/.exec(String(k || ''));
    if (!m) return null;
    return { y: +m[1], m: +m[2], d: +m[3], h: m[4] == null ? 0 : +m[4], mi: m[5] == null ? 0 : +m[5], t: m[4] != null };
  }
  const dkey = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const keyOfNum = (n) => { const c = civil(n); return dkey(c.y, c.m, c.d); };
  const numOfKey = (k) => { const p = split(k); return dayNum(p.y, p.m, p.d); };
  const dayOf = (k) => String(k || '').slice(0, 10);
  const timeOf = (k) => String(k || '').slice(11, 16);
  const addDays = (k, n) => { const p = split(k), c = civil(dayNum(p.y, p.m, p.d) + n); return dkey(c.y, c.m, c.d) + (p.t ? `T${pad(p.h)}:${pad(p.mi)}` : ''); };
  function addMonths(k, n) { // the same day n months on; a day the month doesn't have becomes its last day
    const p = split(k), t = p.m - 1 + n, y = p.y + Math.floor(t / 12), m = ((t % 12) + 12) % 12 + 1;
    return dkey(y, m, Math.min(p.d, dim(y, m))) + (p.t ? `T${pad(p.h)}:${pad(p.mi)}` : '');
  }
  const dowOf = (k) => dow(numOfKey(k));
  const weekStart = (k) => addDays(dayOf(k), -((dowOf(k) - WEEK_START + 7) % 7));
  // wall-clock minutes since 1970-01-01 00:00: "two hours later" on the clock, summer time or not
  const wall = (k) => { const p = split(k); return dayNum(p.y, p.m, p.d) * 1440 + p.h * 60 + p.mi; };
  const fromWall = (w) => { const n = Math.floor(w / 1440), r = w - n * 1440; return `${keyOfNum(n)}T${pad(Math.floor(r / 60))}:${pad(r % 60)}`; };
  const addMin = (k, min) => fromWall(wall(k) + min);
  // the only two places a Date is made
  function toMs(k) { const p = split(k); return new Date(p.y, p.m - 1, p.d, p.h, p.mi).getTime(); }
  function fromMs(ms) { const d = new Date(ms); return `${dkey(d.getFullYear(), d.getMonth() + 1, d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  const todayKey = (ms = Date.now()) => dayOf(fromMs(ms));
  const validDay = (k) => { const p = split(k); return !!p && !p.t && p.y >= 1900 && p.y <= 2200 && p.m >= 1 && p.m <= 12 && p.d >= 1 && p.d <= dim(p.y, p.m); };
  const validDT = (k) => { const p = split(k); return !!p && p.t && validDay(dayOf(k)) && p.h < 24 && p.mi < 60; };

  // ================= words =================
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  function fmtTime(k, short) { const p = split(k); const h = p.h % 12 || 12, ap = p.h < 12 ? 'AM' : 'PM'; return short && !p.mi ? `${h} ${ap}` : `${h}:${pad(p.mi)} ${ap}`; }
  function fmtDay(k, year) { const p = split(k); return `${DOW[dowOf(dayOf(k))]} ${MON[p.m - 1]} ${p.d}${year ? `, ${p.y}` : ''}`; }
  const ord = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
  // "Sat Dec 20, 10:00 PM – 2:00 AM (next day)", "Sat Dec 20 – Mon Dec 22 · all day"
  function describe(ev, nowMs = Date.now()) {
    const y = split(todayKey(nowMs)).y, yr = (k) => split(k).y !== y;
    if (ev.allDay) {
      const last = addDays(dayOf(ev.end), -1);
      return last > dayOf(ev.start) ? `${fmtDay(ev.start, yr(ev.start))} – ${fmtDay(last, yr(last))} · all day` : `${fmtDay(ev.start, yr(ev.start))} · all day`;
    }
    const d0 = dayOf(ev.start), d1 = dayOf(ev.end), gap = numOfKey(d1) - numOfKey(d0);
    const head = `${fmtDay(ev.start, yr(ev.start))}, ${fmtTime(ev.start)} – `;
    if (gap === 0 || (gap === 1 && timeOf(ev.end) === '00:00')) return head + fmtTime(ev.end);
    if (gap === 1) return `${head}${fmtTime(ev.end)} (next day)`;
    return `${head}${fmtDay(ev.end, yr(ev.end))}, ${fmtTime(ev.end)}`;
  }
  function ruleText(r, startKey) {
    if (!r) return '';
    const iv = r.interval || 1, unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[r.freq];
    let t = iv === 1 ? `every ${unit}` : iv === 2 ? `every other ${unit}` : `every ${iv} ${unit}s`;
    const days = (r.byday || []).map((x) => x.slice(-2));
    if (r.freq === 'DAILY' && iv === 1) t = 'every day';
    if (r.freq === 'WEEKLY') {
      const list = days.length ? days : [WD[dowOf(dayOf(startKey))]];
      const s = list.slice().sort((a, b) => ((WD.indexOf(a) - WEEK_START + 7) % 7) - ((WD.indexOf(b) - WEEK_START + 7) % 7)).join();
      if (s === 'MO,TU,WE,TH,FR') t += ' on weekdays';
      else t += ` on ${list.map((x) => DOW[WD.indexOf(x)]).join(', ')}`;
    }
    if (r.freq === 'MONTHLY') {
      if (r.bymonthday) t += ` on the ${r.bymonthday.map((d) => (d === -1 ? 'last day' : ord(d))).join(', ')}`;
      else if (r.byday) t += ` on the ${r.byday.map((x) => { const n = parseInt(x, 10); return `${n === -1 ? 'last' : ord(n)} ${DOW[WD.indexOf(x.slice(-2))]}`; }).join(', ')}`;
      else t += ` on the ${ord(split(startKey).d)}`;
    }
    if (r.freq === 'YEARLY') { const p = split(startKey); t += ` on ${MON[p.m - 1]} ${p.d}`; }
    if (r.count) t += ` · ${r.count} time${r.count > 1 ? 's' : ''}`;
    if (r.until) t += ` · until ${fmtDay(r.until, true)}`;
    return t;
  }

  // ================= clean data =================
  const ID = /^[\w-]{4,64}$/;
  const HEX = /^#[0-9a-f]{6}$/i;
  const str = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n);
  const line = (v, n) => str(v, n).replace(/\s+/g, ' ');
  const DEFAULT_CATS = [
    { id: 'personal', name: 'Personal', color: '#38e8ff' },
    { id: 'gigs', name: 'Gigs', color: '#ff4fd8' },
    { id: 'work', name: 'Work', color: '#ffc400' },
    { id: 'health', name: 'Health', color: '#00ff6e' },
  ];
  const CAT_COLORS = ['#38e8ff', '#ff4fd8', '#ffc400', '#00ff6e', '#a970ff', '#ff8a65', '#c6ff00', '#8ab4ff'];
  const SETTINGS = { reminders: true, remindDefault: 30 };
  const MAX_EVENTS = 20000;
  const REMINDS = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080];
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function cleanRule(r) {
    if (!r) return null;
    if (typeof r === 'string') r = parseRRule(r).rule;
    if (!r || typeof r !== 'object') return null;
    const freq = String(r.freq || '').toUpperCase();
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return null;
    const out = { freq };
    const iv = Math.floor(+r.interval || 1);
    if (iv > 1) out.interval = Math.min(99, iv);
    if (Array.isArray(r.byday) && (freq === 'WEEKLY' || freq === 'MONTHLY')) {
      let b = r.byday.map((x) => String(x).toUpperCase().trim()).filter((x) => /^(-?[1-5])?(SU|MO|TU|WE|TH|FR|SA)$/.test(x));
      if (freq === 'WEEKLY') b = b.map((x) => x.slice(-2));
      b = [...new Set(b)];
      if (b.length) out.byday = b;
    }
    if (Array.isArray(r.bymonthday) && freq === 'MONTHLY' && !out.byday) {
      const b = [...new Set(r.bymonthday.map((x) => Math.trunc(+x)).filter((x) => x && x >= -31 && x <= 31))].sort((a, b2) => a - b2);
      if (b.length) out.bymonthday = b;
    }
    if (r.until && validDay(dayOf(r.until))) out.until = dayOf(r.until); // (UNTIL and COUNT never together: UNTIL wins)
    else if (r.count) out.count = Math.min(1000, Math.max(1, Math.floor(+r.count) || 1));
    return out;
  }
  const cleanDays = (a) => (Array.isArray(a) ? [...new Set(a.map(dayOf).filter(validDay))].sort().slice(-500) : []);
  const remindOf = (v) => { if (v === null || v === undefined || v === '' || v === false) return null; const n = Math.round(+v); return Number.isFinite(n) && n >= 0 && n <= 40320 ? n : null; };

  // a repeat's notes pages, one per day ({ 'YYYY-MM-DD': note id }): a note for one gig of a residency, say
  const NOTE_ID = /^[\w-]{1,80}$/;
  function cleanDayNotes(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const l = Object.entries(o).filter(([d, id]) => validDay(d) && NOTE_ID.test(String(id))).sort().slice(-400);
    return l.length ? Object.fromEntries(l.map(([d, id]) => [d, String(id)])) : null;
  }
  // the notes page linked to an occurrence (null = none)
  const noteOf = (o) => (o.ev.dayNotes && o.ev.dayNotes[o.rid]) || o.ev.noteId || null;

  // one event, checked and tidied; throws with a plain reason when it can't be saved
  function cleanEvent(e) {
    if (!e || typeof e !== 'object') throw new Error('bad event');
    const id = String(e.id || '');
    if (!ID.test(id)) throw new Error('bad event id');
    const allDay = !!e.allDay;
    let start = String(e.start || ''), end = String(e.end || '');
    if (allDay) {
      start = dayOf(start); end = dayOf(end);
      if (!validDay(start)) throw new Error('bad start date');
      if (!validDay(end) || end <= start) end = addDays(start, 1);
      if (numOfKey(end) - numOfKey(start) > 366) end = addDays(start, 366);
    } else {
      if (validDay(start)) start += 'T09:00';
      if (!validDT(start)) throw new Error('bad start time');
      if (validDay(end)) end += `T${timeOf(start)}`;
      if (!validDT(end) || end <= start) end = addMin(start, 60);
      if (wall(end) - wall(start) > 366 * 1440) end = addDays(start, 366);
    }
    const ev = { id, title: line(e.title, 200), start, end, allDay };
    ev.cal = ID.test(String(e.cal || '')) ? String(e.cal) : 'personal';
    const loc = line(e.location, 200); if (loc) ev.location = loc;
    const notes = str(e.notes, 8000); if (notes) ev.notes = notes;
    const rem = remindOf(e.remind); if (rem !== null) ev.remind = rem;
    if (e.series && ID.test(String(e.series)) && validDay(dayOf(e.rid))) { ev.series = String(e.series); ev.rid = dayOf(e.rid); } // one changed day of a repeat
    else {
      const r = cleanRule(e.rrule); if (r) ev.rrule = r;
      const ex = cleanDays(e.exdates); if (r && ex.length) ev.exdates = ex;
    }
    if (e.noteId && NOTE_ID.test(String(e.noteId))) ev.noteId = String(e.noteId);
    const dn = cleanDayNotes(e.dayNotes); if (dn) ev.dayNotes = dn;
    const uid = line(e.uid, 300); if (uid) ev.uid = uid;
    if (Number.isFinite(+e.created) && +e.created > 0) ev.created = +e.created;
    ev.updated = Number.isFinite(+e.updated) && +e.updated > 0 ? +e.updated : 0;
    if (+e.deleted > 0) ev.deleted = +e.deleted;
    return ev;
  }
  const FIELDS = ['title', 'start', 'end', 'allDay', 'cal', 'location', 'notes', 'remind', 'rrule', 'exdates', 'noteId', 'dayNotes', 'series', 'rid'];
  function cleanPatch(set) {
    if (!set || typeof set !== 'object') throw new Error('bad change');
    const out = {};
    for (const k of FIELDS) if (k in set) out[k] = set[k];
    if (!Object.keys(out).length) throw new Error('bad change: nothing to change');
    if ('title' in out) out.title = line(out.title, 200);
    if ('location' in out) out.location = line(out.location, 200);
    if ('notes' in out) out.notes = str(out.notes, 8000);
    if ('rrule' in out) out.rrule = cleanRule(out.rrule);
    if ('exdates' in out) out.exdates = cleanDays(out.exdates);
    if ('remind' in out) out.remind = remindOf(out.remind);
    if ('dayNotes' in out) out.dayNotes = cleanDayNotes(out.dayNotes);
    if ('allDay' in out) out.allDay = !!out.allDay;
    for (const k of ['start', 'end']) if (k in out && !validDay(String(out[k])) && !validDT(String(out[k]))) throw new Error(`bad ${k} time`);
    return out;
  }
  // a step from anywhere (the phone included): checked, tidied, or refused with a plain reason
  function clean(o) {
    if (!o || typeof o !== 'object') throw new Error('bad change');
    const a = String(o.a || ''), u = Math.round(+o.u);
    if (!Number.isFinite(u) || u <= 0) throw new Error('bad change time');
    const idOk = () => { const id = String(o.id || ''); if (!ID.test(id)) throw new Error('bad event id'); return id; };
    switch (a) {
      case 'add': return { a, u, ev: cleanEvent(o.ev) };
      case 'edit': case 'move': return { a: 'edit', id: idOk(), u, set: cleanPatch(o.set) };
      case 'del': case 'undel': return { a, id: idOk(), u };
      case 'exdate': { const id = idOk(), day = dayOf(o.day); if (!validDay(day)) throw new Error('bad day'); return { a, id, u, day, on: o.on !== false }; }
      case 'cat': {
        const c = o.cat || {}, id = String(c.id || ''), name = line(c.name, 40);
        if (!ID.test(id)) throw new Error('bad category id');
        if (!name) throw new Error('bad category: empty name');
        return { a, u, cat: { id, name, color: HEX.test(c.color || '') ? c.color.toLowerCase() : null } };
      }
      case 'catdel': return { a, id: idOk(), u };
      case 'set': {
        const key = String(o.key || '');
        if (!Object.hasOwn(SETTINGS, key)) throw new Error('bad setting');
        let val = o.val;
        if (key === 'reminders') val = !!val;
        if (key === 'remindDefault') val = remindOf(val);
        return { a, u, key, val };
      }
    }
    throw new Error('bad change: not a calendar step');
  }

  // the parts every step needs (an old or empty calendar file)
  function shape(s) {
    s = s && typeof s === 'object' ? s : {};
    if (!Array.isArray(s.events)) s.events = [];
    if (!Array.isArray(s.cats) || !s.cats.length) s.cats = DEFAULT_CATS.map((c) => ({ ...c }));
    if (!s.settings || typeof s.settings !== 'object') s.settings = {};
    for (const [k, v] of Object.entries(SETTINGS)) if (!(k in s.settings)) s.settings[k] = v;
    if (!s.settings._u || typeof s.settings._u !== 'object') s.settings._u = {};
    s.v = 1;
    return s;
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // apply one (clean) step to the whole calendar, in place. Returns true if anything changed.
  function apply(s, o) {
    shape(s);
    const find = (id) => s.events.find((e) => e && e.id === id);
    switch (o.a) {
      case 'add': {
        const cur = find(o.ev.id);
        const ev = { ...o.ev, updated: o.u };
        if (!cur) {
          if (s.events.length >= MAX_EVENTS) throw new Error('the calendar is full');
          ev.created = ev.created || o.u; delete ev.deleted;
          s.events.push(ev); return true;
        }
        if (cur.deleted) { if (o.u <= cur.deleted) return false; } // (deleted later than this was made: stays deleted)
        else if ((cur.updated || 0) > o.u) return false; // (a newer change is already here)
        const before = JSON.stringify(cur);
        for (const k of Object.keys(cur)) delete cur[k];
        Object.assign(cur, ev, { created: JSON.parse(before).created || ev.created || o.u });
        delete cur.deleted;
        return before !== JSON.stringify(cur);
      }
      case 'edit': {
        const cur = find(o.id);
        if (!cur || cur.deleted || (cur.updated || 0) > o.u) return false;
        const merged = { ...cur, ...o.set };
        for (const k of Object.keys(o.set)) if (o.set[k] === null || o.set[k] === '' || (Array.isArray(o.set[k]) && !o.set[k].length)) delete merged[k];
        let ev;
        try { ev = cleanEvent(merged); } catch { return false; }
        ev.updated = o.u; ev.created = cur.created;
        if (same(ev, cur)) return false;
        for (const k of Object.keys(cur)) delete cur[k];
        Object.assign(cur, ev);
        return true;
      }
      case 'del': {
        const cur = find(o.id);
        if (!cur) { s.events.push({ id: o.id, deleted: o.u, updated: o.u }); return true; } // (a tombstone: an older "add" arriving later stays out)
        if (cur.deleted) return false;
        cur.deleted = o.u; return true;
      }
      case 'undel': {
        const cur = find(o.id);
        if (!cur || !cur.deleted || o.u <= cur.deleted || !cur.start) return false;
        delete cur.deleted; cur.updated = Math.max(cur.updated || 0, o.u); return true;
      }
      case 'exdate': {
        const cur = find(o.id);
        if (!cur || !cur.rrule) return false;
        const set = new Set(cur.exdates || []), had = set.has(o.day);
        if (had === o.on) return false;
        if (o.on) set.add(o.day); else set.delete(o.day);
        cur.exdates = [...set].sort();
        if (!cur.exdates.length) delete cur.exdates;
        return true;
      }
      case 'cat': {
        const cur = s.cats.find((c) => c.id === o.cat.id);
        if (cur) {
          if ((cur.u || 0) > o.u) return false;
          const before = JSON.stringify(cur);
          cur.name = o.cat.name; if (o.cat.color) cur.color = o.cat.color; cur.u = o.u; delete cur.deleted;
          return before !== JSON.stringify(cur);
        }
        if (s.cats.length >= 60) throw new Error('too many categories');
        s.cats.push({ id: o.cat.id, name: o.cat.name, color: o.cat.color || CAT_COLORS[s.cats.length % CAT_COLORS.length], u: o.u });
        return true;
      }
      case 'catdel': {
        const cur = s.cats.find((c) => c.id === o.id);
        if (!cur || cur.deleted || (cur.u || 0) > o.u) return false;
        if (s.cats.filter((c) => !c.deleted).length <= 1) return false; // (always keep one)
        cur.deleted = o.u; cur.u = o.u; return true;
      }
      case 'set': {
        if ((s.settings._u[o.key] || 0) > o.u || s.settings[o.key] === o.val) return false;
        s.settings[o.key] = o.val; s.settings._u[o.key] = o.u; return true;
      }
    }
    return false;
  }
  // tombstones older than 90 days go (the laptop does this when it saves)
  function purge(s, nowMs = Date.now()) {
    shape(s);
    const cut = nowMs - 90 * 864e5, n = s.events.length;
    s.events = s.events.filter((e) => !e.deleted || e.deleted > cut);
    return n - s.events.length;
  }
  const catOf = (s, id) => { const live = (s.cats || []).filter((c) => !c.deleted); return live.find((c) => c.id === id) || live[0] || DEFAULT_CATS[0]; };

  // ================= repeats =================
  const LIMIT = 200000;
  // the occurrences of one event that overlap the days [from, to) (to not included). Each is built from the day's
  // y/m/d plus the event's clock time, so 6 PM stays 6 PM across summer time. skip = days left out (EXDATE / changed).
  function occurrences(ev, from, to, opt = {}) {
    const out = [], cap = opt.cap || 1000;
    const fromN = numOfKey(from), toN = numOfKey(to);
    const startN = numOfKey(dayOf(ev.start));
    const timed = !ev.allDay, t0 = timed ? wall(ev.start) - startN * 1440 : 0;
    const dur = timed ? wall(ev.end) - wall(ev.start) : (numOfKey(dayOf(ev.end)) - startN) * 1440;
    const reach = Math.ceil((t0 + dur) / 1440); // days an occurrence can reach past its start day
    const skip = opt.skip;
    const push = (n) => {
      const s = n * 1440 + t0, e = s + dur;
      if (!(s < toN * 1440 && e > fromN * 1440)) return;
      const rid = keyOfNum(n);
      if (skip && skip.has(rid)) return;
      const start = timed ? fromWall(s) : rid, end = timed ? fromWall(e) : keyOfNum(n + dur / 1440);
      out.push({ id: ev.id, key: `${ev.id}|${rid}`, rid, start, end, allDay: !!ev.allDay, ev });
    };
    const r = ev.rrule;
    if (!r) { push(startN); return out; }
    const iv = r.interval || 1, untilN = r.until ? numOfKey(r.until) : Infinity, count = r.count || Infinity;
    const lo = fromN - reach - 1; // the earliest start day that can still reach the range
    let made = 0, stop = false;
    const take = (n) => {
      if (n < startN) return true;
      if (n > untilN || made >= count || n >= toN) { stop = true; return false; }
      made++; // (a skipped day still counts towards COUNT, as in the standard)
      if (n >= lo) { push(n); if (out.length >= cap) { stop = true; return false; } }
      return true;
    };
    const s0 = split(ev.start);
    if (r.freq === 'DAILY') {
      let k = 0;
      if (count === Infinity && lo > startN) k = Math.floor((lo - startN) / iv);
      for (let n = startN + k * iv, i = 0; i < LIMIT && take(n); n += iv, i++);
    } else if (r.freq === 'WEEKLY') {
      const days = r.byday && r.byday.length ? r.byday.map((x) => WD.indexOf(x.slice(-2))) : [dow(startN)];
      const offs = [...new Set(days.map((d) => (d - WEEK_START + 7) % 7))].sort((a, b) => a - b);
      const wk0 = startN - ((dow(startN) - WEEK_START + 7) % 7);
      let w = 0;
      if (count === Infinity && lo > wk0) w = Math.floor((lo - wk0) / (7 * iv));
      for (let i = 0; i < LIMIT && !stop; i++, w++) {
        const base = wk0 + w * 7 * iv;
        if (base >= toN) break;
        for (const o of offs) if (!take(base + o)) break;
      }
    } else if (r.freq === 'MONTHLY') {
      let mi = 0;
      if (count === Infinity) { const lc = civil(lo); const diff = (lc.y - s0.y) * 12 + (lc.m - s0.m) - 1; if (diff > 0) mi = Math.floor(diff / iv) * iv; }
      for (let i = 0; i < LIMIT && !stop; i++, mi += iv) {
        const tot = s0.m - 1 + mi, y = s0.y + Math.floor(tot / 12), m = (tot % 12) + 1;
        if (dayNum(y, m, 1) >= toN) break;
        for (const d of monthDays(r, y, m, s0.d)) if (!take(dayNum(y, m, d))) break;
      }
    } else if (r.freq === 'YEARLY') {
      let yi = 0;
      if (count === Infinity) { const ly = civil(lo).y - s0.y - 1; if (ly > 0) yi = Math.floor(ly / iv) * iv; }
      for (let i = 0; i < LIMIT && !stop; i++, yi += iv) {
        const y = s0.y + yi;
        if (dayNum(y, 1, 1) >= toN) break;
        if (s0.d <= dim(y, s0.m)) take(dayNum(y, s0.m, s0.d)); // (Feb 29: leap years only)
      }
    }
    return out;
  }
  // the days of month y/m a monthly rule lands on (a 31st only in months that have one)
  function monthDays(r, y, m, d0) {
    const n = dim(y, m), out = new Set();
    if (r.bymonthday) for (const x of r.bymonthday) { const d = x > 0 ? x : n + x + 1; if (d >= 1 && d <= n) out.add(d); }
    else if (r.byday) {
      const first = dow(dayNum(y, m, 1));
      for (const x of r.byday) {
        const wd = WD.indexOf(x.slice(-2)), k = parseInt(x, 10), f = 1 + ((wd - first + 7) % 7);
        if (!k) { for (let d = f; d <= n; d += 7) out.add(d); continue; }
        if (k > 0) { const d = f + (k - 1) * 7; if (d <= n) out.add(d); }
        else { const lastDow = dow(dayNum(y, m, n)), l = n - ((lastDow - wd + 7) % 7), d = l + (k + 1) * 7; if (d >= 1) out.add(d); }
      }
    } else if (d0 <= n) out.add(d0);
    return [...out].sort((a, b) => a - b);
  }
  const byTime = (a, b) => (dayOf(a.start) < dayOf(b.start) ? -1 : dayOf(a.start) > dayOf(b.start) ? 1 : 0) || (b.allDay - a.allDay) || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0) || (wall2(b) - wall2(a)) || String(a.key).localeCompare(String(b.key));
  const wall2 = (o) => (o.allDay ? (numOfKey(o.end) - numOfKey(o.start)) * 1440 : wall(o.end) - wall(o.start));
  // every event's occurrences in [from, to), repeats expanded, changed days in place of the days they replace
  function expand(s, from, to, opt = {}) {
    const events = (s && s.events) || [];
    const byId = new Map(events.map((e) => [e.id, e]));
    const changed = new Map(); // master id → the days that have their own (changed or deleted) copy
    for (const e of events) if (e.series && e.rid) { if (!changed.has(e.series)) changed.set(e.series, new Set()); changed.get(e.series).add(e.rid); }
    const out = [];
    for (const e of events) {
      if (!e || e.deleted || !e.start) continue;
      if (opt.cal && !opt.cal(e)) continue;
      if (e.series) {
        const m = byId.get(e.series);
        if (!m || m.deleted) continue; // (the whole repeat was deleted)
        for (const o of occurrences(e, from, to)) out.push({ ...o, key: `${e.series}|${e.rid}`, rid: e.rid, series: e.series });
        continue;
      }
      const skip = new Set([...(e.exdates || []), ...(changed.get(e.id) || [])]);
      for (const o of occurrences(e, from, to, { skip, cap: opt.cap })) out.push(o);
    }
    return out.sort(byTime);
  }
  // ---- what the event editors offer (laptop and phone show the same choices) ----
  function repeatChoices(start) { // [key, words, rule]
    const d = split(start), day = dayOf(start), wd = WD[dowOf(day)], name = DOW[dowOf(day)], n = Math.ceil(d.d / 7), last = d.d + 7 > dim(d.y, d.m);
    return [['', 'Does not repeat', null], ['d', 'Every day', { freq: 'DAILY' }], ['w', `Every week on ${name}`, { freq: 'WEEKLY' }],
      ['wd', 'Every weekday (Mon – Fri)', { freq: 'WEEKLY', byday: ['MO', 'TU', 'WE', 'TH', 'FR'] }], ['w2', 'Every other week', { freq: 'WEEKLY', interval: 2 }],
      ['m', `Every month on the ${ord(d.d)}`, { freq: 'MONTHLY' }], ['mn', `Every month on the ${last ? 'last' : ord(n)} ${name}`, { freq: 'MONTHLY', byday: [`${last ? -1 : n}${wd}`] }], ['y', `Every year on ${MON[d.m - 1]} ${d.d}`, { freq: 'YEARLY' }]];
  }
  // a rule without its end and without what the start already says, to find it back among the choices
  function ruleKey(r, start) {
    if (!r) return '';
    const x = { ...r }; delete x.until; delete x.count;
    if (x.freq === 'WEEKLY' && x.byday && x.byday.length === 1 && x.byday[0] === WD[dowOf(dayOf(start))]) delete x.byday;
    if (x.freq === 'MONTHLY' && x.bymonthday && x.bymonthday.length === 1 && x.bymonthday[0] === split(start).d) delete x.bymonthday;
    return JSON.stringify(cleanRule(x));
  }
  function remindChoices(now, allDay) { // [minutes or '', words]
    const l = [[0, 'When it starts'], [5, '5 minutes before'], [10, '10 minutes before'], [15, '15 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [120, '2 hours before'], [1440, '1 day before'], [2880, '2 days before'], [10080, '1 week before']];
    if (now !== null && now !== undefined && !l.some((x) => x[0] === now)) l.push([now, `${now} minutes before`]);
    return [['', 'No reminder'], ...l.map(([v, t]) => [v, allDay ? (v === 0 ? 'On the day, 9 AM' : `${t}, 9 AM`) : t])];
  }

  // the occurrence numbers before a day (for "this and following" on a COUNT repeat)
  function countBefore(ev, day) {
    if (!ev.rrule || !ev.rrule.count) return 0;
    return occurrences({ ...ev, rrule: { ...ev.rrule } }, dayOf(ev.start), day, { cap: 5000 }).length;
  }

  // ---- changing or deleting one day of a repeat, that day and the ones after it, or all of them ----
  // occ = an occurrence from expand(); patch = the fields to change (start/end are the NEW times of this occurrence).
  // Returns the steps to send. now = the time stamp to use.
  function editSteps(s, occ, patch, scope, now = Date.now()) {
    const ev = s.events.find((e) => e.id === occ.id && !e.deleted);
    if (!ev) return [];
    const master = ev.series ? s.events.find((e) => e.id === ev.series) : ev;
    const p = { ...patch };
    if (!master || !master.rrule || master.deleted) return [{ a: 'edit', id: ev.id, u: now, set: p }];
    if (scope === 'one') {
      if (ev.series) return [{ a: 'edit', id: ev.id, u: now, set: p }];
      const own = { ...master, start: occ.start, end: occ.end, ...p, id: newId(), series: master.id, rid: occ.rid };
      for (const k of ['rrule', 'exdates', 'uid', 'created', 'updated']) delete own[k];
      return [{ a: 'add', u: now, ev: cleanEvent(own) }];
    }
    const firstDay = dayOf(master.start), all = scope === 'all' || occ.rid <= firstDay;
    // new times = the change made to this occurrence, applied to the repeat (its first one, or the one it restarts from)
    const natural = master.allDay ? occ.rid : `${occ.rid}T${timeOf(master.start)}`; // where this day's occurrence sits in the repeat
    const base = all ? master.start : natural;
    const set = { ...p };
    let dayMove = 0;
    if ('start' in p || 'end' in p || 'allDay' in p) {
      const allDay = 'allDay' in p ? !!p.allDay : !!master.allDay, ns = p.start || occ.start, ne = p.end || occ.end;
      dayMove = numOfKey(dayOf(ns)) - numOfKey(dayOf(occ.start));
      if (allDay) {
        set.start = addDays(dayOf(base), dayMove);
        set.end = addDays(set.start, Math.max(1, numOfKey(dayOf(ne)) - numOfKey(dayOf(ns))));
      } else {
        const len = validDT(ns) && validDT(ne) ? Math.max(5, wall(ne) - wall(ns)) : 60;
        const clock = validDT(ns) ? timeOf(ns) : '09:00';
        set.start = `${addDays(dayOf(base), dayMove)}T${clock}`;
        set.end = addMin(set.start, len);
      }
      set.allDay = allDay;
    }
    const r = 'rrule' in p ? p.rrule : master.rrule;
    if (dayMove && r && !('rrule' in p)) {
      if (r.freq === 'WEEKLY' && r.byday) set.rrule = { ...r, byday: r.byday.map((x) => WD[(((WD.indexOf(x) + dayMove) % 7) + 7) % 7]) };
      if (r.freq === 'MONTHLY' && r.bymonthday && r.bymonthday.length === 1 && r.bymonthday[0] > 0) set.rrule = { ...r, bymonthday: [split(set.start).d] };
    }
    const steps = [];
    const kids = s.events.filter((o) => o.series === master.id && !o.deleted);
    if (all) {
      if (dayMove && master.exdates) set.exdates = master.exdates.map((d) => addDays(d, dayMove));
      steps.push({ a: 'edit', id: master.id, u: now, set });
      if (dayMove) for (const o of kids) steps.push({ a: 'edit', id: o.id, u: now, set: { rid: addDays(o.rid, dayMove) } });
      return steps;
    }
    // this and following: the old repeat stops the day before, a new one starts here with the change
    const before = countBefore(master, occ.rid);
    const old = { ...master.rrule };
    if (old.count) old.count = Math.max(1, before); else old.until = addDays(occ.rid, -1);
    steps.push({ a: 'edit', id: master.id, u: now, set: { rrule: old } });
    const nr = { ...(set.rrule || r) };
    if (r && r === master.rrule && r.count) nr.count = Math.max(1, r.count - before);
    const fresh = { ...master, ...set, id: newId(), rrule: nr, start: set.start || natural, end: set.end || addMin2(natural, master), exdates: (master.exdates || []).filter((d) => d >= occ.rid).map((d) => addDays(d, dayMove)) };
    for (const k of ['uid', 'created', 'updated']) delete fresh[k];
    steps.push({ a: 'add', u: now, ev: cleanEvent(fresh) });
    for (const o of kids) if (o.rid >= occ.rid) steps.push({ a: 'edit', id: o.id, u: now, set: { series: fresh.id, rid: addDays(o.rid, dayMove) } });
    return steps;
  }
  const addMin2 = (k, m) => (m.allDay ? addDays(k, numOfKey(dayOf(m.end)) - numOfKey(dayOf(m.start))) : addMin(k, wall(m.end) - wall(m.start)));
  function deleteSteps(s, occ, scope, now = Date.now()) {
    const ev = s.events.find((e) => e.id === occ.id && !e.deleted);
    if (!ev) return [];
    const master = ev.series ? s.events.find((e) => e.id === ev.series) : ev;
    if (!master || !master.rrule) return [{ a: 'del', id: ev.id, u: now }];
    const kids = (from) => s.events.filter((o) => o.series === master.id && !o.deleted && (!from || o.rid >= from)).map((o) => ({ a: 'del', id: o.id, u: now }));
    if (scope === 'one') {
      const steps = [{ a: 'exdate', id: master.id, u: now, day: occ.rid, on: true }];
      if (ev.series) steps.push({ a: 'del', id: ev.id, u: now });
      return steps;
    }
    if (scope === 'all' || occ.rid <= dayOf(master.start)) return [{ a: 'del', id: master.id, u: now }, ...kids()];
    const r = { ...master.rrule }, before = countBefore(master, occ.rid);
    if (r.count) r.count = Math.max(1, before); else { delete r.count; r.until = addDays(occ.rid, -1); }
    return [{ a: 'edit', id: master.id, u: now, set: { rrule: r } }, ...kids(occ.rid)];
  }

  // ================= laying things out =================
  // timed blocks in one day column: items [{ id, s, e }] (minutes). Overlapping ones share the width in columns.
  function columns(items) {
    const a = items.slice().sort((x, y) => x.s - y.s || (y.e - y.s) - (x.e - x.s) || String(x.id).localeCompare(String(y.id)));
    const res = new Map();
    let cluster = [], ends = [], clusterEnd = -Infinity, k = 0;
    const close = () => { for (const it of cluster) res.get(it.id).cols = ends.length; cluster = []; ends = []; clusterEnd = -Infinity; k++; };
    for (const it of a) {
      if (cluster.length && it.s >= clusterEnd) close();
      let c = ends.findIndex((end) => end <= it.s);
      if (c < 0) { c = ends.length; ends.push(it.e); } else ends[c] = it.e;
      res.set(it.id, { col: c, cols: 0, k });
      cluster.push(it); clusterEnd = Math.max(clusterEnd, it.e);
    }
    if (cluster.length) close();
    return res;
  }
  // rows for bars across one week: spans [{ id, a, b }] (day columns 0-6, b included)
  function lanes(spans) {
    const sorted = spans.slice().sort((x, y) => x.a - y.a || (y.b - y.a) - (x.b - x.a) || String(x.id).localeCompare(String(y.id)));
    const rows = [], res = new Map();
    for (const sp of sorted) {
      let r = rows.findIndex((row) => row.every((o) => o.b < sp.a || o.a > sp.b));
      if (r < 0) { r = rows.length; rows.push([]); }
      rows[r].push(sp); res.set(sp.id, r);
    }
    return res;
  }
  // is this occurrence drawn as a bar across days (all-day, or a timed one that covers a whole day in between)?
  const lastDay = (o) => (o.allDay ? addDays(dayOf(o.end), -1) : timeOf(o.end) === '00:00' && dayOf(o.end) > dayOf(o.start) ? addDays(dayOf(o.end), -1) : dayOf(o.end));
  const isBar = (o) => o.allDay || numOfKey(lastDay(o)) - numOfKey(dayOf(o.start)) >= 2;
  // one week row of the month grid. occs = expand() for the week; rows = how many lines fit in a day cell.
  // Bars keep one lane across the week; a day with more than fits shows rows-1 lines and "+N more".
  function weekRow(occs, wk, rows) {
    const w0 = numOfKey(wk), bars = [], singles = [[], [], [], [], [], [], []];
    for (const o of occs) {
      const sN = numOfKey(dayOf(o.start)), eN = numOfKey(lastDay(o));
      if (isBar(o)) {
        const a = Math.max(0, sN - w0), b = Math.min(6, eN - w0);
        if (b < 0 || a > 6) continue;
        bars.push({ o, a, b, contL: sN < w0, contR: eN > w0 + 6 });
      } else { const i = sN - w0; if (i >= 0 && i < 7) singles[i].push(o); }
    }
    const lane = lanes(bars.map((x) => ({ id: x.o.key, a: x.a, b: x.b })));
    bars.forEach((x) => { x.lane = lane.get(x.o.key); });
    const limit = [];
    for (let i = 0; i < 7; i++) {
      const used = new Set(bars.filter((x) => x.a <= i && x.b >= i).map((x) => x.lane));
      let need = used.size ? Math.max(...used) + 1 : 0, free = 0;
      for (let r = 0; r < need; r++) if (!used.has(r)) free++;
      need += Math.max(0, singles[i].length - free);
      limit[i] = need > rows ? rows - 1 : rows;
    }
    const drawn = bars.filter((x) => { for (let i = x.a; i <= x.b; i++) if (x.lane >= limit[i]) return false; return true; });
    const cells = [];
    for (let i = 0; i < 7; i++) {
      const taken = new Set(drawn.filter((x) => x.a <= i && x.b >= i).map((x) => x.lane));
      const hiddenBars = bars.filter((x) => x.a <= i && x.b >= i && !drawn.includes(x)).length;
      const items = [];
      let r = 0;
      for (const o of singles[i].sort(byTime)) {
        while (taken.has(r)) r++;
        if (r >= limit[i]) break;
        items.push({ o, row: r }); r++;
      }
      cells.push({ day: keyOfNum(w0 + i), items, more: hiddenBars + singles[i].length - items.length, count: bars.filter((x) => x.a <= i && x.b >= i).length + singles[i].length });
    }
    return { bars: drawn, cells };
  }

  // ================= reminders + what's next =================
  const startMs = (o) => toMs(o.allDay ? `${dayOf(o.start)}T00:00` : o.start);
  // reminders whose time has come at nowMs (fired = a Set of keys already shown). All-day: 9 AM that day, minus the
  // reminder. A reminder shows from its time until the event starts (or 15 minutes, whichever is later); never twice.
  // Laptop asleep or off then: it still shows on waking until the event is over (all-day: that day), unless the event was made or changed after that time.
  function dueReminders(s, nowMs, fired) {
    shape(s);
    if (s.settings.reminders === false) return [];
    const t = todayKey(nowMs), out = [];
    for (const o of expand(s, addDays(t, -1), addDays(t, 9))) {
      const r = o.ev.remind;
      if (r === undefined || r === null) continue;
      const st = startMs(o), at = (o.allDay ? toMs(`${dayOf(o.start)}T09:00`) : st) - r * 60e3;
      const key = `${o.key}|${o.start}|${r}`;
      if (at > nowMs || (fired && fired.has(key))) continue;
      const normal = Math.max(o.allDay ? 0 : st, at + 15 * 60e3), late = o.allDay ? toMs(`${dayOf(o.start)}T23:59`) : Math.min(toMs(o.end), st + 12 * 36e5);
      if (nowMs >= normal && (nowMs >= late || (o.ev.updated || o.ev.created || 0) >= at)) continue;
      out.push({ key, at, occ: o, title: o.ev.title || '(No title)', body: [o.allDay ? describe(o, nowMs) : `${fmtTime(o.start)} – ${fmtTime(o.end)}`, o.ev.location].filter(Boolean).join(' · ') });
    }
    return out;
  }
  // up to n next things today and tomorrow (still to come or going on now), for a glance
  function upcoming(s, nowMs = Date.now(), n = 3) {
    const t = todayKey(nowMs), tm = addDays(t, 1);
    const list = expand(s || {}, t, addDays(t, 2)).filter((o) => (o.allDay ? dayOf(o.end) > t : toMs(o.end) > nowMs));
    const at = (o) => (o.allDay ? toMs(`${dayOf(o.start) < t ? t : dayOf(o.start)}T00:00`) : startMs(o));
    return list.sort((a, b) => at(a) - at(b) || (b.allDay - a.allDay)).slice(0, n).map((o) => {
      const d = o.allDay ? (dayOf(o.start) <= t ? t : dayOf(o.start)) : dayOf(o.start);
      const word = d <= t ? 'TODAY' : d === tm ? 'TOMORROW' : fmtDay(d).toUpperCase();
      return { title: o.ev.title || '(No title)', when: o.allDay ? word : `${word} ${fmtTime(o.start)}`, start: at(o), allDay: !!o.allDay, id: o.id, day: d, cal: o.ev.cal };
    });
  }

  // ================= quick add: "gig at Echo sat 10pm-2am", "gym every mon wed fri 7am" =================
  const MRE = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
  const WRE = 'mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?';
  const monIdx = (w) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(String(w).slice(0, 3).toLowerCase()) + 1;
  const wdIdx = (w) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(String(w).slice(0, 3).toLowerCase());
  const HW = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve';
  const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30 };
  const MINW = { 'oh five': 5, 'o five': 5, ten: 10, fifteen: 15, twenty: 20, 'twenty five': 25, thirty: 30, 'thirty five': 35, forty: 40, 'forty five': 45, fifty: 50, 'fifty five': 55 };
  const num = (w) => (/^\d+$/.test(w) ? +w : NUMW[String(w).toLowerCase()]);
  // voice typing and loose typing into one tidy form: "seven thirty p.m." → "7:30pm", "tomorrow at nine" → "tomorrow at 9"
  function normalize(t) {
    let s = ` ${String(t || '').replace(/[\u2013\u2014]/g, '-').replace(/\u2019/g, "'").replace(/\s+/g, ' ')} `;
    s = s.replace(/\b([ap])\.\s?m\b\.?/gi, '$1m');
    // the words people say around it: "add a gig …", "put gym on my calendar for …", "remind me to …", a full stop at the end
    s = s.replace(/[\s.!?]+$/, ' ');
    s = s.replace(/^\s*(?:please\s+|(?:hey|ok|okay)\s+)?(?:remind me (?:to|about|that|of)|(?:add(?!\s+up\b)|schedule)(?:\s+(?:an?|the|in))?(?:\s+new)?(?:\s+event)?(?:\s+(?:called|named))?|put(?:\s+(?:an?|in))?(?=.*\b(?:on|in|to) (?:my|the) calendar\b))\s+(?=\S)/i, ' ');
    s = s.replace(/\b(?:on|in|to) (?:my|the) calendar\b(?:\s+(?:for|on)(?=\s))?/gi, ' ');
    s = s.replace(/\b(tmrw|tmr|tmrow|tomorow|tommorow|tommorrow|2moro|tomorrow)\b/gi, 'tomorrow').replace(/\b(tonite|2nite)\b/gi, 'tonight');
    s = s.replace(/\bmid ?day\b/gi, 'noon');
    s = s.replace(new RegExp(`\\bhalf past (${HW}|\\d{1,2})\\b`, 'gi'), (m, h) => `${num(h)}:30`);
    s = s.replace(new RegExp(`\\bquarter past (${HW}|\\d{1,2})\\b`, 'gi'), (m, h) => `${num(h)}:15`);
    s = s.replace(new RegExp(`\\bquarter (?:to|till) (${HW}|\\d{1,2})\\b`, 'gi'), (m, h) => `${(num(h) + 10) % 12 + 1}:45`);
    s = s.replace(new RegExp(`\\b(${HW})[ -](oh five|o five|fifteen|twenty(?:[ -]five)?|thirty(?:[ -]five)?|forty(?:[ -]five)?|fifty(?:[ -]five)?|ten)\\b(?!\\s*(?:days?|weeks?|months?|years?|hours?|minutes?|mins?|times|people)\\b)`, 'gi'), (m, h, mm) => `${num(h)}:${pad(MINW[mm.toLowerCase().replace('-', ' ')])}`);
    s = s.replace(new RegExp(`\\b(${HW}|\\d{1,2}) ?o'? ?clock\\b`, 'gi'), (m, h) => `${num(h)}`);
    s = s.replace(new RegExp(`\\b(${HW})(?=\\s*(?:am|pm)\\b|\\s+(?:in the (?:morning|afternoon|evening)|at night|tonight)\\b)`, 'gi'), (m, h) => num(h));
    s = s.replace(new RegExp(`\\b(at|from|to|till|til|until|around|by|between|and|-)\\s+(${HW})\\b`, 'gi'), (m, w, h) => `${w} ${num(h)}`);
    s = s.replace(new RegExp(`\\b(${HW}|thirteen|fourteen|fifteen|twenty|thirty|an|a)([ -])(days?|weeks?|months?|years?|hours?|hrs?|minutes?|mins?|times)\\b`, 'gi'), (m, n, sep, u) => `${num(n)}${sep}${u}`);
    s = s.replace(/\bhalf an? hour\b/gi, '30 minutes');
    s = s.replace(/\b(\d{1,2}) (\d\d) ?(am|pm)\b/gi, '$1:$2$3');
    s = s.replace(/\b(at|from|around) (1[0-2]|[1-9]) ([0-5]\d)\b(?!\s*(?:\/|am|pm|people|days?|weeks?|minutes?|mins?|hours?))/gi, '$1 $2:$3'); // ("at 3 30")
    s = s.replace(/\b(\d{1,2})(?:[:.](\d\d))? ?(am|pm)\b/gi, (m, h, mm, ap) => `${h}${mm ? ':' + mm : ''}${ap.toLowerCase()}`);
    s = s.replace(/\bnoon\b/gi, '12pm');
    return s;
  }
  // a date written out ("dec 20", "20th of december 2026", "12/20", "2026-12-20") → { y?, m, d }
  function readDate(t) {
    let m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(t);
    if (m) return { y: +m[1], m: +m[2], d: +m[3] };
    m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(t);
    if (m) return { y: m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null, m: +m[1], d: +m[2] };
    m = new RegExp(`^(${MRE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?$`, 'i').exec(t);
    if (m) return { y: m[3] ? +m[3] : null, m: monIdx(m[1]), d: +m[2] };
    m = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MRE})\\.?(?:,?\\s+(\\d{4}))?$`, 'i').exec(t);
    if (m) return { y: m[3] ? +m[3] : null, m: monIdx(m[2]), d: +m[1] };
    return null;
  }
  const DATE_SRC = `\\d{4}-\\d\\d-\\d\\d|\\d{1,2}\\/\\d{1,2}(?:\\/(?:\\d{4}|\\d{2}))?|(?:${MRE})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MRE})\\b\\.?(?:,?\\s+\\d{4})?`;
  // a {y?, m, d} as a day key: no year = the next time that date comes (a date already gone this year = next year)
  function dateKey(r, today) {
    if (!r || r.m < 1 || r.m > 12) return null;
    let y = r.y || split(today).y;
    if (r.d < 1 || r.d > dim(y, r.m)) { if (r.y || !(r.m === 2 && r.d === 29)) return null; }
    let k = r.d <= dim(y, r.m) ? dkey(y, r.m, r.d) : null;
    if (!r.y) { while (!k || k < today) { y++; if (r.d <= dim(y, r.m)) k = dkey(y, r.m, r.d); if (y > split(today).y + 8) return null; } }
    return k;
  }
  const to24 = (h, ap) => (ap === 'am' ? (h === 12 ? 0 : h) : ap === 'pm' ? (h === 12 ? 12 : h + 12) : h);
  const GIG = /\b(sound check|gig|set(?!\s+up)|show|dj|b2b|club|festival|rave|soundcheck|load[- ]?in|booking|residency)\b/i;
  const HEALTH = /\b(gym|workout|run|running|yoga|dentist|doctor|dr\.?|therapy|physio|checkup|check-up|appointment|haircut|swim|climb|walk)\b/i;
  const WORK = /\b(meeting|work|shift|standup|stand-up|interview|deadline|client|review)\b/i;
  const guessCat = (t) => (GIG.test(t) ? 'gigs' : HEALTH.test(t) ? 'health' : WORK.test(t) ? 'work' : null);
  const FREQ = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' };
  const ORDW = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: -1 };

  // text → { title, start, end, allDay, rrule, location, cal, guessed, preview }. nowMs = "now" (a fixed one in tests).
  function parse(text, nowMs = Date.now()) {
    const ref = fromMs(nowMs), today = dayOf(ref);
    let w = normalize(text);
    const SEP = '\u0001';
    const eat = (re, fn) => {
      const m = re.exec(w);
      if (!m) return false;
      const r = fn ? fn(m) : undefined;
      if (r === false) return false;
      w = `${w.slice(0, m.index)} ${SEP} ${typeof r === 'string' ? r : ''} ${w.slice(m.index + m[0].length)}`;
      return true;
    };
    const P = { day: null, dayGiven: false, endDay: null, days: 0, t1: null, t2: null, durMin: 0, hint: null, rule: null, count: null, span: null, until: null, loc: '', tonight: false, explicitToday: false, guessed: [] };

    // ---- repeats ----
    const setRule = (r) => { if (!P.rule) P.rule = r; };
    eat(new RegExp(`\\b(?:every|each)\\s+(other|\\d{1,2})\\s+(${WRE})s?\\b`, 'i'), (m) => setRule({ freq: 'WEEKLY', interval: m[1].toLowerCase() === 'other' ? 2 : +m[1], byday: [WD[wdIdx(m[2])]] }));
    eat(/\b(?:every|each)\s+(other|\d{1,2})\s+(day|week|month|year)s?\b/i, (m) => setRule({ freq: FREQ[m[2].toLowerCase()], interval: m[1].toLowerCase() === 'other' ? 2 : +m[1] }));
    eat(/\b(?:every|each|on)\s+(?:week ?days|work ?days)\b|\bevery\s+weekday\b|\bweekdays\b/i, () => setRule({ freq: 'WEEKLY', byday: ['MO', 'TU', 'WE', 'TH', 'FR'] }));
    eat(/\b(?:every|each|on)\s+weekends?\b|\bweekends\b/i, () => setRule({ freq: 'WEEKLY', byday: ['SA', 'SU'] }));
    eat(new RegExp(`\\b(?:(?:every|each)\\s+|on\\s+the\\s+)?(first|second|third|fourth|last|1st|2nd|3rd|4th)\\s+(${WRE})(?:\\s+of\\s+(?:every|each|the)\\s+month)?\\b`, 'i'), (m) => {
      if (!/^(every|each)/i.test(m[0]) && !/of\s+(every|each|the)\s+month/i.test(m[0])) return false;
      setRule({ freq: 'MONTHLY', byday: [`${ORDW[m[1].toLowerCase()]}${WD[wdIdx(m[2])]}`] });
    });
    eat(/\b(?:on\s+the\s+)?last\s+day\s+of\s+(?:every|each|the)\s+month\b/i, () => setRule({ freq: 'MONTHLY', bymonthday: [-1] }));
    eat(/\b(?:(?:every|each)\s+month|monthly)\s+on\s+the\s+(\d{1,2})(?:st|nd|rd|th)?\b|\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)?\s+of\s+(?:every|each)\s+month\b|\b(?:every|each)\s+(\d{1,2})(?:st|nd|rd|th)(?:\s+of\s+the\s+month)?\b/i, (m) => {
      const d = +(m[1] || m[2] || m[3]); if (d < 1 || d > 31) return false; setRule({ freq: 'MONTHLY', bymonthday: [d] });
    });
    const WL = `(?:${WRE})s?`;
    eat(new RegExp(`\\b(?:(every|each)\\s+(other\\s+)?|on\\s+)?(${WL}(?:\\s*(?:,|and|&|\\/|\\+)?\\s*${WL})*)\\b`, 'i'), (m) => {
      const names = m[3].split(/[\s,&/+]+|\band\b/i).filter((x) => x && wdIdx(x) >= 0 && new RegExp(`^(?:${WRE})s?$`, 'i').test(x));
      const plural = names.some((x) => /s$/i.test(x) && !/^(tues|thurs)$/i.test(x));
      if (!m[1] && names.length < 2 && !plural) return false;
      if (names.length < 2 && !m[1] && /^(mon|wed|sat|sun)s$/i.test(names[0] || '') === false && !/(day)s$/i.test(names[0] || '')) return false;
      setRule({ freq: 'WEEKLY', ...(m[2] ? { interval: 2 } : {}), byday: [...new Set(names.map((x) => WD[wdIdx(x)]))] });
    });
    eat(/\b(daily|every\s?day|each\s+day|every\s+night|nightly)\b/i, () => setRule({ freq: 'DAILY' }));
    eat(/\b(weekly|every\s+week|each\s+week)\b/i, () => setRule({ freq: 'WEEKLY' }));
    eat(/\b(monthly|every\s+month|each\s+month)\b/i, () => setRule({ freq: 'MONTHLY' }));
    eat(/\b(yearly|annually|every\s+year|each\s+year)\b/i, () => setRule({ freq: 'YEARLY' }));
    if (P.rule) {
      eat(/\b(?:for\s+)?(\d{1,3})\s+(times|occurrences)\b/i, (m) => { P.count = +m[1]; });
      eat(/\bfor\s+(?:the\s+next\s+)?(\d{1,3})\s+(days?|weeks?|months?|years?)\b/i, (m) => { P.span = { n: +m[1], unit: m[2].toLowerCase().replace(/s$/, '') }; });
      eat(new RegExp(`\\b(?:until|till|til|through|thru|ending(?:\\s+on)?)\\s+(${DATE_SRC})`, 'i'), (m) => { const k = dateKey(readDate(m[1].trim()), today); if (!k) return false; P.until = k; });
    }

    // ---- dates ----
    const setDay = (k, given = true) => { if (!k || P.day) return false; P.day = k; P.dayGiven = given; return true; };
    eat(new RegExp(`\\b(${MRE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|to|through|thru|until|till)\\s*(?:(${MRE})\\.?\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*(?:am|pm|:))(?:,?\\s+(\\d{4}))?`, 'i'), (m) => {
      if (P.day) return false;
      const y = m[5] ? +m[5] : null, a = dateKey({ y, m: monIdx(m[1]), d: +m[2] }, today);
      if (!a) return false;
      let mb = m[3] ? monIdx(m[3]) : monIdx(m[1]), yb = split(a).y;
      if (!m[3] && +m[4] < +m[2]) mb++;
      if (mb > 12) { mb = 1; yb++; } else if (mb < split(a).m) yb++;
      if (+m[4] > dim(yb, mb)) return false;
      const b = dkey(yb, mb, +m[4]);
      if (b < a) return false;
      setDay(a); P.endDay = b;
    });
    eat(new RegExp(`\\b(?:on\\s+)?(${DATE_SRC})\\b`, 'i'), (m) => {
      if (P.day) return false;
      const k = dateKey(readDate(m[1].trim().replace(/\.$/, '')), today);
      if (!k) return false;
      setDay(k);
    });
    // "in 2 hours", "in 30 minutes": from now, to the next 5 minutes
    eat(/\bin\s+(\d{1,3})\s*(hours?|hrs?|minutes?|mins?)\b/i, (m) => {
      if (P.day) return false;
      const k = fromMs(Math.ceil((nowMs + +m[1] * (/^h/i.test(m[2]) ? 60 : 1) * 60e3) / 300e3) * 300e3), c = split(k);
      setDay(dayOf(k)); P.t1 = { h: c.h % 12 || 12, mi: c.mi, ap: c.h >= 12 ? 'pm' : 'am', midnight: false };
    });
    // days with a name. The word stays in the title ("christmas dinner") unless it was "on christmas"
    eat(/\b(on\s+|for\s+)?(new year'?s eve|new year'?s(?: day)?|christmas eve|christmas(?: day)?|xmas|halloween|valentine'?s(?: day)?|(?:the )?(?:fourth|4th) of july)\b(?!\s+(?:shopping|cards?|gifts?|presents?|tree|lights|costume|decorations?))/i, (m) => {
      if (P.day) return false;
      const n = m[2].toLowerCase(), [mo, d] = /year'?s eve/.test(n) ? [12, 31] : /year/.test(n) ? [1, 1] : /eve/.test(n) ? [12, 24] : /christ|xmas/.test(n) ? [12, 25] : /hallo/.test(n) ? [10, 31] : /valen/.test(n) ? [2, 14] : [7, 4];
      setDay(dateKey({ m: mo, d }, today));
      return m[1] ? '' : m[2];
    });
    eat(new RegExp(`\\b1 week from (${WRE}|today|tomorrow)\\b`, 'i'), (m) => {
      const n = m[1].toLowerCase(), k = n === 'today' ? today : n === 'tomorrow' ? addDays(today, 1) : addDays(today, ((wdIdx(n) - dowOf(today) + 7) % 7) || 7);
      setDay(addDays(k, 7));
    });
    eat(/\bday after tomorrow\b/i, () => setDay(addDays(today, 2)));
    eat(/\btomorrow\s+(morning|afternoon|evening|night)\b/i, (m) => { setDay(addDays(today, 1)); P.hint = /morning/i.test(m[1]) ? 'am' : m[1].toLowerCase() === 'night' ? 'night' : 'pm'; });
    eat(/\btomorrow\b/i, () => setDay(addDays(today, 1)));
    eat(/\btonight\b|\bthis\s+evening\b|\blater\s+tonight\b/i, () => { setDay(today); P.tonight = true; P.hint = 'night'; P.explicitToday = true; });
    eat(/\bthis\s+(morning|afternoon)\b/i, (m) => { setDay(today); P.hint = /morning/i.test(m[1]) ? 'am' : 'pm'; P.explicitToday = true; });
    eat(/\btoday\b/i, () => { setDay(today); P.explicitToday = true; });
    eat(/\bin\s+(\d{1,3})\s+(days?|weeks?|months?)\b/i, (m) => { const n = +m[1], u = m[2][0].toLowerCase(); setDay(u === 'd' ? addDays(today, n) : u === 'w' ? addDays(today, 7 * n) : addMonths(today, n)); });
    eat(/\b(this|next)?\s*weekend\b/i, (m) => {
      if (P.day) return false;
      let sat = addDays(today, (6 - dowOf(today) + 7) % 7);
      if (dowOf(today) === 0) sat = addDays(today, -1); // (Sunday: this weekend is now)
      if (m[1] && m[1].toLowerCase() === 'next') sat = addDays(sat, 7);
      setDay(dowOf(today) === 0 && !(m[1] && m[1].toLowerCase() === 'next') ? today : sat); P.endDay = addDays(sat, 1);
    });
    eat(/\bnext\s+week\b/i, () => setDay(addDays(weekStart(today), 7)));
    eat(/\bnext\s+month\b/i, () => { const p = split(today); setDay(addMonths(dkey(p.y, p.m, 1), 1)); });
    eat(new RegExp(`\\b(this|next|coming|on|by|until|before)?\\s*(${WRE})\\b(?!\\s*s\\b)`, 'i'), (m) => {
      if (P.day) return false;
      const lead = (m[1] || '').toLowerCase(), name = m[2].toLowerCase(), wd = wdIdx(name);
      // "sat", "sun", "mon", "wed" are words too: only a date with a lead-in word or a time right after
      const after = w.slice(m.index + m[0].length), before = w.slice(0, m.index);
      if (/^(mon|wed|sat|sun)$/.test(name) && !lead && !/^\s*(?:\d|at\b|@|from\b|morning|night|evening|afternoon)/i.test(after) && !/\d(?:am|pm)?\s*$/i.test(before) && !/^[\s.!?\u0001]*$/.test(after)) return false;
      const t = dowOf(today);
      let k;
      if (lead === 'this') k = addDays(today, (wd - t + 7) % 7);
      else {
        k = addDays(today, ((wd - t + 7) % 7) || 7); // the next one after today
        if (lead === 'next' && numOfKey(weekStart(k)) === numOfKey(weekStart(today))) k = addDays(k, 7); // "next fri" = Friday of next week
      }
      setDay(k);
    });
    eat(/\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b/i, (m) => {
      if (P.day) return false;
      const d = +m[1], p = split(today);
      let y = p.y, mo = p.m;
      for (let i = 0; i < 14; i++) { if (d <= dim(y, mo) && dkey(y, mo, d) >= today) break; mo++; if (mo > 12) { mo = 1; y++; } }
      if (d > dim(y, mo)) return false;
      setDay(dkey(y, mo, d));
    });
    eat(new RegExp(`${SEP}\\s*(mornings?|afternoons?|evenings?|nights?)\\b`, 'i'), (m) => { P.hint = /^m/i.test(m[1]) ? 'am' : /^n/i.test(m[1]) ? 'night' : 'pm'; });
    eat(/\b(in the|this|tomorrow)\s+(morning)\b|\bin the morning\b/i, () => { P.hint = 'am'; });
    eat(/\bin the (afternoon|evening)\b|\bat night\b/i, (m) => { P.hint = /night/i.test(m[0]) ? 'night' : 'pm'; });

    // ---- times ----
    eat(/\bdoors(?:\s+open)?(?=\s+(?:at\s+)?\d)/i);
    const T = '(\\d{1,2})(?::(\\d\\d))?\\s*(am|pm)?';
    w = w.replace(/\bmidnight\b/gi, '12am\u0002');
    if (!P.t1) eat(new RegExp(`\\b(?:from\\s+|between\\s+|at\\s+|@\\s*)?${T}\\s*(?:-|to|till|til|until|through|thru|and)\\s*${T}\\u0002?(?!\\s*(?:\\/|\\d|st\\b|nd\\b|rd\\b|th\\b|days?\\b|weeks?\\b|months?\\b|people\\b|persons?\\b|times\\b|of\\b))`, 'i'), (m) => {
      const [, h1, m1, a1, h2, m2, a2] = m;
      if (+h1 > 24 || +h2 > 24 || (m1 && +m1 > 59) || (m2 && +m2 > 59)) return false;
      const lead = /^(from|between|at|@)/i.test(m[0]);
      if (!a1 && !a2 && !m1 && !m2 && !lead && !(+h1 <= 12 && +h2 <= 12)) return false;
      if (/\band\b/i.test(m[0]) && !/^between/i.test(m[0])) return false;
      P.t1 = { h: +h1, mi: +(m1 || 0), ap: a1 ? a1.toLowerCase() : null, raw: h1 };
      P.t2 = { h: +h2, mi: +(m2 || 0), ap: a2 ? a2.toLowerCase() : null, raw: h2, midnight: /\u0002/.test(m[0]) };
      P.t1.midnight = false;
    });
    if (!P.t1) eat(new RegExp(`\\b(?:at\\s+|@\\s*|by\\s+|around\\s+|from\\s+)?(\\d{1,2})(?::(\\d\\d))?\\s*(am|pm)\\u0002?`, 'i'), (m) => {
      if (+m[1] > 12 || +m[1] < 1 || (m[2] && +m[2] > 59)) return false;
      P.t1 = { h: +m[1], mi: +(m[2] || 0), ap: m[3].toLowerCase(), midnight: /\u0002/.test(m[0]) };
    });
    if (!P.t1) eat(/\b(?:at\s+|@\s*|by\s+|around\s+|from\s+)?(\d{1,2}):(\d\d)\b/i, (m) => {
      if (+m[1] > 23 || +m[2] > 59) return false;
      P.t1 = { h: +m[1], mi: +m[2], ap: null, raw: m[1] };
    });
    if (!P.t1) eat(/\b(?:at|@|around)\s+(\d{1,2})\b(?!\s*(?:\/|st\b|nd\b|rd\b|th\b|days?\b|weeks?\b|months?\b|people\b|%))/i, (m) => {
      if (+m[1] > 23) return false;
      P.t1 = { h: +m[1], mi: 0, ap: null, raw: m[1] };
    });
    if (!P.t1) eat(new RegExp(`${SEP}\\s*(\\d{1,2})(?=\\s*(?:$|${SEP}))`), (m) => { const h = +m[1]; if (h < 1 || h > 12) return false; P.t1 = { h, mi: 0, ap: null, raw: m[1] }; });
    w = w.replace(/\u0002/g, '');

    // ---- how long ----
    eat(/\bfor\s+(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i, (m) => { P.durMin = Math.round(+m[1] * (/^h/i.test(m[2]) ? 60 : 1)); });
    eat(/\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|h)\b/i, (m) => { if (P.durMin) return false; P.durMin = Math.round(+m[1] * 60); });
    eat(/\b(\d+)\s*(minutes?|mins?)\b/i, (m) => { if (P.durMin) return false; P.durMin = +m[1]; });
    eat(/\b(?:for\s+)?(\d{1,3})[\s-](days?|weeks?|nights?)\b(?:\s+long)?/i, (m) => { if (P.days) return false; const n = +m[1] * (/^w/i.test(m[2]) ? 7 : 1); P.days = /^n/i.test(m[2]) ? n + 1 : n; });

    // ---- where ----
    const cut = (s) => s.replace(new RegExp(`[${SEP}]`, 'g'), ' ').replace(/\s+/g, ' ').trim();
    eat(new RegExp(`(?:^|\\s)(?:at|@)\\s+([^${SEP},;]+)`, 'i'), (m) => {
      const v = m[1].replace(/\s+(with|for|and then)\b.*$/i, '').trim();
      if (!v || /^\d+$/.test(v) || /^(the|a|an|home)$/i.test(v) === false && v.length < 2) return false;
      P.loc = v.replace(/[.\s]+$/, '');
      return m[1].slice(v.length); // ("with Sam" stays in the title)
    });

    // ---- the title is what's left ----
    let title = cut(w);
    const JUNK = /^(?:on|at|from|for|this|next|by|in|and|every|starting|to|the|-|,|:|·|@)\s+|\s+(?:on|at|from|for|this|next|by|in|and|every|starting|to|the|-|,|:|·|@)$/i;
    for (let i = 0; i < 6; i++) title = /\b(load|check|drop|move|sit|log|sign|fly|step|tune)[ -]in$/i.test(title.trim()) ? title.trim() : title.replace(/^[\s,;:\-·]+|[\s,;:\-·]+$/g, '').replace(JUNK, '').trim();
    title = title.replace(/^(?:on|at|from|for|this|next|by|in|and|every|starting|to|the)$/i, '');
    if (title) title = title[0].toUpperCase() + title.slice(1);

    // ---- put it together ----
    const guessed = [];
    let day = P.day;
    // a repeat with week days and no date: the first of those days from today
    if (!day && P.rule && P.rule.byday && P.rule.freq === 'WEEKLY') {
      for (let i = 0; i < 7; i++) { const k = addDays(today, i); if (P.rule.byday.includes(WD[dowOf(k)])) { day = k; break; } }
    }
    if (!day && P.rule && P.rule.bymonthday) {
      const md = P.rule.bymonthday[0], p = split(today);
      let y = p.y, mo = p.m;
      for (let i = 0; i < 24; i++) { const d = md > 0 ? md : dim(y, mo) + md + 1; if (d <= dim(y, mo) && dkey(y, mo, d) >= today) { day = dkey(y, mo, d); break; } mo++; if (mo > 12) { mo = 1; y++; } }
    }
    if (!day && P.rule && P.rule.freq === 'MONTHLY' && P.rule.byday) {
      let y = split(today).y, mo = split(today).m;
      for (let i = 0; i < 3 && !day; i++) { const ds = monthDays(P.rule, y, mo, 1).map((d) => dkey(y, mo, d)).filter((k) => k >= today); if (ds.length) day = ds[0]; mo++; if (mo > 12) { mo = 1; y++; } }
    }
    const dayGiven = !!P.day;
    day = day || today;
    let start, end, allDay = false;
    // "dinner tonight", "laundry sunday morning": no clock time, but a part of the day → a guess, shown as one
    if (!P.t1 && P.hint && !P.durMin) {
      const h = P.hint === 'am' ? 9 : P.hint === 'night' ? (GIG.test(text) ? 22 : 20) : /\bafternoons?\b/i.test(text) ? 14 : 18;
      P.t1 = { h: h > 12 ? h - 12 : h, mi: 0, ap: h >= 12 ? 'pm' : 'am', midnight: false }; guessed.push('start');
    }
    if (P.t1) {
      const night = P.hint === 'night' || P.tonight, gig = GIG.test(text) && !/\b(meeting|lunch|breakfast)\b/i.test(text);
      const single = (t) => { // no am / pm written: guess, and say so
        if (t.ap) return to24(t.h, t.ap);
        if (t.h > 12 || t.h === 0 || /^0\d/.test(t.raw || '')) return t.h;
        guessed.push(t === P.t1 ? 'start' : 'end');
        if (P.hint === 'am') return t.h === 12 ? 0 : t.h;
        if (night) return t.h === 12 ? 24 : t.h <= 5 ? t.h + 24 : t.h + 12; // ("tonight at 1" = 1 AM after midnight)
        if (P.hint === 'pm') return t.h === 12 ? 12 : t.h + 12;
        if (gig && t.h >= 6 && t.h <= 11) return t.h + 12; // (a gig: the night reading; the preview shows it)
        if (gig && t.h === 12) return 24;
        return t.h >= 7 && t.h <= 11 ? t.h : t.h === 12 ? 12 : t.h + 12;
      };
      let h1, h2 = null;
      if (P.t2) {
        const known1 = !!P.t1.ap || P.t1.h > 12 || P.t1.h === 0 || /^0\d/.test(P.t1.raw || ''), known2 = !!P.t2.ap || P.t2.h > 12 || P.t2.h === 0 || /^0\d/.test(P.t2.raw || '');
        const len = (a, b) => { let d = b - a; while (d <= 0) d += 24 * 60; return d; };
        const pick = (fixed, cand, after) => { // the reading of the unmarked side that makes the shortest sensible event
          const opts = cand.map((h) => ({ h, d: after ? len(fixed, h * 60) : len(h * 60, fixed) })).sort((x, y) => x.d - y.d);
          return opts[0].h;
        };
        if (known1 && known2) { h1 = to24(P.t1.h, P.t1.ap); h2 = to24(P.t2.h, P.t2.ap); }
        else if (known2) {
          h2 = to24(P.t2.h, P.t2.ap);
          h1 = pick(h2 * 60 + P.t2.mi - P.t1.mi, [to24(P.t1.h, 'am'), to24(P.t1.h, 'pm')], false);
        } else if (known1) {
          h1 = to24(P.t1.h, P.t1.ap);
          h2 = pick(h1 * 60 + P.t1.mi - P.t2.mi, [to24(P.t2.h, 'am'), to24(P.t2.h, 'pm')], true);
        } else {
          h1 = single(P.t1);
          const base = ((h1 % 24) * 60 + P.t1.mi) - P.t2.mi;
          h2 = pick(base, [to24(P.t2.h, 'am'), to24(P.t2.h, 'pm')], true);
          guessed.push('end');
        }
      } else h1 = single(P.t1);
      // midnight as a start on a given date = the end of that day ("sat at midnight" = Saturday night)
      let d0 = day;
      if (h1 >= 24) { d0 = addDays(d0, 1); h1 -= 24; }
      if (P.t1.midnight && dayGiven && !P.tonight) d0 = addDays(d0, 1);
      if (P.tonight && !P.t2 && h1 < 5 && h1 === to24(P.t1.h, P.t1.ap) && P.t1.ap === 'am') d0 = addDays(d0, 1);
      start = `${d0}T${pad(h1)}:${pad(P.t1.mi)}`;
      if (h2 !== null) {
        end = `${d0}T${pad(h2 % 24)}:${pad(P.t2.mi)}`;
        if (end <= start) end = addDays(end, 1); // (10 PM – 2 AM ends the next day)
      } else end = addMin(start, P.durMin || 60);
      // a time already gone today, no day said: the next time it comes round
      if (!dayGiven && !P.rule && !P.explicitToday && start < ref) { start = addDays(start, 1); end = addDays(end, 1); }
      if (P.days > 1) end = addDays(end, P.days - 1);
    } else {
      allDay = true;
      start = day;
      end = P.endDay ? addDays(P.endDay, 1) : addDays(day, Math.max(1, P.days || 1));
      if (P.durMin && !P.days) { allDay = false; start = `${day}T09:00`; end = addMin(start, P.durMin); guessed.push('start'); }
    }
    // a repeat: check it fits the start, and work out "for 10 weeks" / "until"
    let rule = null;
    if (P.rule) {
      rule = { ...P.rule };
      if (rule.freq === 'WEEKLY' && !rule.byday && P.day) rule.byday = [WD[dowOf(dayOf(start))]];
      if (rule.freq === 'WEEKLY' && rule.byday && !rule.byday.includes(WD[dowOf(dayOf(start))])) {
        let k = dayOf(start); for (let i = 0; i < 7 && !rule.byday.includes(WD[dowOf(k)]); i++) k = addDays(k, 1);
        const sh = numOfKey(k) - numOfKey(dayOf(start)); start = addDays(start, sh); end = addDays(end, sh);
      }
      if (rule.freq === 'WEEKLY' && rule.byday && rule.byday.length === 1 && rule.byday[0] === WD[dowOf(dayOf(start))]) delete rule.byday; // (one day = the day it starts on)
      if (P.count) rule.count = P.count;
      else if (P.until) rule.until = P.until;
      else if (P.span) {
        const s0 = dayOf(start), u = P.span.unit;
        const endK = u === 'day' ? addDays(s0, P.span.n) : u === 'week' ? addDays(s0, 7 * P.span.n) : u === 'month' ? addMonths(s0, P.span.n) : addMonths(s0, 12 * P.span.n);
        rule.until = addDays(endK, -1);
      }
      rule = cleanRule(rule);
    }
    const ev = { title, start, end, allDay, rrule: rule || undefined, location: P.loc || undefined, cal: guessCat(`${title} ${text}`) || undefined };
    const bits = [describe(ev, nowMs)];
    if (rule) bits.push(ruleText(rule, start));
    if (P.loc) bits.push(P.loc);
    const g = guessed.length ? `${[...new Set(guessed)].map((x) => (x === 'start' ? fmtTime(start) : fmtTime(end))).join(', ')} guessed` : '';
    return { ...ev, guessed: [...new Set(guessed)], guessNote: g, preview: bits.join(' · '), dayGiven, timeGiven: !!P.t1, empty: !String(text || '').trim() };
  }

  // the quick-add box while another day is on screen: no day said = the day you are looking at
  function parseOn(text, day, nowMs = Date.now()) {
    const r = parse(text, nowMs);
    return r.dayGiven || r.rrule || !validDay(day) || day === todayKey(nowMs) ? r : parse(text, toMs(`${day}T00:00`));
  }

  // ================= .ics files =================
  const icsEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
  const icsUn = (v) => String(v).replace(/\\([\\;,nN:])/g, (m, c) => (c === 'n' || c === 'N' ? '\n' : c));
  function fold(l) { // lines over 75 bytes continue on the next line after a space (never inside a character)
    let out = '', cur = 0, lim = 75;
    for (const ch of l) {
      const cp = ch.codePointAt(0), b = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      if (cur + b > lim) { out += '\r\n '; cur = 1; lim = 75; }
      out += ch; cur += b;
    }
    return out;
  }
  const icsDate = (k) => dayOf(k).replace(/-/g, '');
  const icsDT = (k) => `${icsDate(k)}T${timeOf(k).replace(':', '')}00`;
  const icsUTC = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  function ruleString(r, allDay, startKey) {
    const p = [`FREQ=${r.freq}`];
    if (r.interval > 1) p.push(`INTERVAL=${r.interval}`);
    if (r.byday) p.push(`BYDAY=${r.byday.join(',')}`);
    if (r.bymonthday) p.push(`BYMONTHDAY=${r.bymonthday.join(',')}`);
    if (r.count) p.push(`COUNT=${r.count}`);
    if (r.until) p.push(`UNTIL=${allDay ? icsDate(r.until) : `${icsDate(r.until)}T235959`}`);
    if (r.freq === 'WEEKLY') p.push('WKST=MO');
    return p.join(';');
  }
  // the whole calendar (or only some events) as an .ics file. Times go out as "floating" local times (no time zone), as
  // they are kept; all-day ends are the day after (as the standard says).
  function toICS(s, opt = {}) {
    shape(s);
    const now = opt.now || Date.now(), L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HYPERSPACE//Calendar//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:HYPERSPACE'];
    const live = s.events.filter((e) => e && !e.deleted && e.start && (!opt.only || opt.only(e)));
    const byId = new Map(s.events.map((e) => [e.id, e]));
    const uidOf = (e) => e.uid || `${e.id}@hyperspace`;
    const when = (name, k, allDay) => (allDay ? `${name};VALUE=DATE:${icsDate(k)}` : `${name}:${icsDT(k)}`);
    for (const e of live) {
      let master = null;
      if (e.series) { master = byId.get(e.series); if (!master || master.deleted) continue; }
      L.push('BEGIN:VEVENT', `UID:${icsEsc(uidOf(master || e))}`, `DTSTAMP:${icsUTC(now)}`, when('DTSTART', e.start, e.allDay), when('DTEND', e.end, e.allDay));
      if (master) L.push(master.allDay ? `RECURRENCE-ID;VALUE=DATE:${icsDate(e.rid)}` : `RECURRENCE-ID:${icsDT(`${e.rid}T${timeOf(master.start)}`)}`);
      L.push(`SUMMARY:${icsEsc(e.title || '')}`);
      if (e.location) L.push(`LOCATION:${icsEsc(e.location)}`);
      if (e.notes) L.push(`DESCRIPTION:${icsEsc(e.notes)}`);
      const c = catOf(s, e.cal); if (c) L.push(`CATEGORIES:${icsEsc(c.name)}`);
      if (e.rrule) {
        L.push(`RRULE:${ruleString(e.rrule, e.allDay, e.start)}`);
        const changedDays = new Set(s.events.filter((x) => x.series === e.id && !x.deleted).map((x) => x.rid));
        const ex = (e.exdates || []).filter((d) => !changedDays.has(d));
        if (ex.length) L.push(e.allDay ? `EXDATE;VALUE=DATE:${ex.map(icsDate).join(',')}` : `EXDATE:${ex.map((d) => icsDT(`${d}T${timeOf(e.start)}`)).join(',')}`);
      }
      if (e.updated) L.push(`LAST-MODIFIED:${icsUTC(e.updated)}`);
      if (e.remind !== undefined && e.remind !== null) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(e.title || 'Reminder')}`, `TRIGGER:-PT${e.remind}M`, 'END:VALARM');
      L.push('END:VEVENT');
    }
    L.push('END:VCALENDAR');
    return L.map(fold).join('\r\n') + '\r\n';
  }
  function hash(str2) { // a short, stable id from text (cyrb53)
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str2.length; i++) { const c = str2.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  const WINZONE = { 'eastern standard time': 'America/New_York', 'central standard time': 'America/Chicago', 'mountain standard time': 'America/Denver', 'us mountain standard time': 'America/Phoenix', 'pacific standard time': 'America/Los_Angeles', 'alaskan standard time': 'America/Anchorage', 'hawaiian standard time': 'Pacific/Honolulu', 'atlantic standard time': 'America/Halifax', 'gmt standard time': 'Europe/London', 'greenwich standard time': 'Etc/GMT', 'w. europe standard time': 'Europe/Berlin', 'romance standard time': 'Europe/Paris', 'central europe standard time': 'Europe/Budapest', 'central european standard time': 'Europe/Warsaw', 'e. europe standard time': 'Europe/Bucharest', 'fle standard time': 'Europe/Helsinki', 'aus eastern standard time': 'Australia/Sydney', 'tokyo standard time': 'Asia/Tokyo', 'india standard time': 'Asia/Kolkata', 'utc': 'UTC', 'coordinated universal time': 'UTC' };
  // a wall-clock time in a named time zone → ms (null when the zone is unknown)
  function zoneMs(k, tz) {
    tz = String(tz || '').replace(/^\/+/, '').trim();
    tz = WINZONE[tz.toLowerCase()] || tz;
    let f;
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return null; }
    const p = split(k), guess = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
    const off = (ms) => { const o = {}; for (const x of f.formatToParts(ms)) o[x.type] = x.value; return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour % 24, +o.minute) - ms; };
    let ms = guess - off(guess); ms = guess - off(ms);
    return ms;
  }
  function icsWhen(value, params, warn) {
    const v = String(value || '').trim();
    let m = /^(\d{4})(\d\d)(\d\d)$/.exec(v);
    if (m || (params && params.VALUE === 'DATE')) { m = m || /^(\d{4})(\d\d)(\d\d)/.exec(v); if (!m) return null; const k = `${m[1]}-${m[2]}-${m[3]}`; return validDay(k) ? { key: k, allDay: true } : null; }
    m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)?(Z)?$/i.exec(v);
    if (!m) return null;
    const wk = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
    if (!validDT(wk)) return null;
    if (m[7]) return { key: fromMs(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))), allDay: false };
    if (params && params.TZID) {
      const ms = zoneMs(wk, params.TZID);
      if (ms !== null) return { key: fromMs(ms), allDay: false };
      if (warn) warn(`unknown time zone "${params.TZID}": times kept as written`);
    }
    return { key: wk, allDay: false };
  }
  function icsDur(v) {
    const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(String(v || '').trim());
    if (!m) return null;
    const min = (+(m[2] || 0)) * 10080 + (+(m[3] || 0)) * 1440 + (+(m[4] || 0)) * 60 + (+(m[5] || 0)) + Math.round(+(m[6] || 0) / 60);
    return m[1] === '-' ? -min : min;
  }
  function parseRRule(v, warn) {
    const r = {}; let odd = false;
    for (const part of String(v || '').split(';')) {
      const i = part.indexOf('='); if (i < 0) continue;
      const k = part.slice(0, i).toUpperCase().trim(), x = part.slice(i + 1).trim();
      if (k === 'FREQ') r.freq = x.toUpperCase();
      else if (k === 'INTERVAL') r.interval = +x;
      else if (k === 'BYDAY') r.byday = x.split(',');
      else if (k === 'BYMONTHDAY') r.bymonthday = x.split(',').map(Number);
      else if (k === 'COUNT') r.count = +x;
      else if (k === 'UNTIL') { const u = icsWhen(x, {}); if (u) r.until = dayOf(u.key); }
      else if (k === 'WKST') { /* Monday-first here */ }
      else if (k === 'BYMONTH' && x.split(',').length === 1) r.bymonth = +x;
      else odd = true;
    }
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(r.freq)) odd = true;
    if (odd && warn) warn('a repeat rule was simpler here than in the file');
    return { rule: cleanRule(r), odd };
  }
  function lines(text) {
    const out = [];
    for (const l of String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
      if (/^[ \t]/.test(l) && out.length) out[out.length - 1] += l.slice(1);
      else if (l.trim()) out.push(l);
    }
    return out;
  }
  function prop(l) {
    let q = false, i = 0;
    for (; i < l.length; i++) { const c = l[i]; if (c === '"') q = !q; else if (c === ':' && !q) break; }
    if (i >= l.length) return null;
    const parts = l.slice(0, i).split(';'), params = {};
    for (const p of parts.slice(1)) { const j = p.indexOf('='); if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1).replace(/^"|"$/g, ''); }
    return { name: parts[0].toUpperCase().trim(), params, value: l.slice(i + 1) };
  }
  // an .ics file → the steps that add its events. The same file twice adds nothing the second time (ids come from
  // the file's UIDs); an event changed here since keeps the change. Bad lines are skipped, never a crash.
  function fromICS(text, s, opt = {}) {
    shape(s);
    const warnings = new Set(), warn = (m) => warnings.add(m), now = opt.now || Date.now();
    const evs = [];
    let cur = null, depth = 0, alarm = null, bad = 0;
    for (const l of lines(text)) {
      let p;
      try { p = prop(l); } catch { p = null; }
      if (!p) { bad++; continue; }
      const v = p.value;
      if (p.name === 'BEGIN') {
        const what = v.toUpperCase().trim();
        if (what === 'VEVENT' && !cur) { cur = { ex: [], cats: [] }; depth = 0; }
        else if (cur && what === 'VALARM') alarm = {};
        else if (cur) depth++;
        continue;
      }
      if (p.name === 'END') {
        const what = v.toUpperCase().trim();
        if (cur && what === 'VALARM') { if (alarm && alarm.trigger != null && cur.remind == null) cur.remind = alarm.trigger; alarm = null; }
        else if (cur && what === 'VEVENT' && depth === 0) { evs.push(cur); cur = null; }
        else if (cur) depth = Math.max(0, depth - 1);
        continue;
      }
      if (!cur || depth) continue;
      try {
        if (alarm) { if (p.name === 'TRIGGER' && !p.params.VALUE) { const d = icsDur(v); if (d !== null && d <= 0) alarm.trigger = -d; } continue; }
        switch (p.name) {
          case 'UID': cur.uid = v.trim(); break;
          case 'SUMMARY': cur.title = icsUn(v); break;
          case 'LOCATION': cur.location = icsUn(v); break;
          case 'DESCRIPTION': cur.notes = icsUn(v); break;
          case 'DTSTART': cur.start = icsWhen(v, p.params, warn); break;
          case 'DTEND': cur.end = icsWhen(v, p.params, warn); break;
          case 'DURATION': cur.dur = icsDur(v); break;
          case 'RRULE': cur.rrule = parseRRule(v, warn).rule; break;
          case 'EXDATE': for (const x of v.split(',')) { const k = icsWhen(x, p.params, warn); if (k) cur.ex.push(dayOf(k.key)); } break;
          case 'RECURRENCE-ID': { const k = icsWhen(v, p.params, warn); if (k) cur.rid = dayOf(k.key); break; }
          case 'STATUS': cur.status = v.trim().toUpperCase(); break;
          case 'CATEGORIES': cur.cats.push(...icsUn(v).split(',').map((x) => x.trim()).filter(Boolean)); break;
          case 'LAST-MODIFIED': { const k = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/i.exec(v.trim()); if (k) cur.mod = Date.UTC(+k[1], +k[2] - 1, +k[3], +k[4], +k[5], +k[6]); break; }
          case 'DTSTAMP': { const k = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/i.exec(v.trim()); if (k) cur.stamp = Date.UTC(+k[1], +k[2] - 1, +k[3], +k[4], +k[5], +k[6]); break; }
          default: break;
        }
      } catch { bad++; }
    }
    if (bad) warn(`${bad} line${bad > 1 ? 's' : ''} could not be read and ${bad > 1 ? 'were' : 'was'} skipped`);
    const steps = [], byUid = new Map();
    const findCat = (names) => { for (const n of names) { const c = s.cats.find((x) => !x.deleted && x.name.toLowerCase() === n.toLowerCase()); if (c) return c.id; } return opt.cal || 'personal'; };
    const masters = [], kids = [];
    for (const x of evs) (x.rid ? kids : masters).push(x);
    let added = 0, same2 = 0, skipped = 0;
    const put = (ev, u) => {
      const cur2 = s.events.find((e) => e.id === ev.id);
      if (cur2 && cur2.deleted) u = Math.max(u, now, cur2.deleted + 1); // (deleted here, and now brought in again on purpose: it comes back)
      else if (cur2 && (cur2.updated || 0) >= u) { same2++; return; }
      steps.push({ a: 'add', u, ev }); added++;
    };
    for (const x of masters.concat(kids)) {
      if (!x.start) { skipped++; continue; }
      const uid = x.uid || `nouid-${hash(`${x.title}|${x.start.key}`)}`;
      // (our own export comes back as the same events, never as copies)
      const own = /^([\w-]{4,64})@hyperspace$/.exec(uid), baseId = own ? own[1] : `ics${hash(uid)}`;
      const id = !x.rid ? baseId : (s.events.find((e) => e.series === baseId && e.rid === x.rid) || {}).id || `ics${hash(`${uid}|${x.rid}`)}`;
      const u = Math.min(now, x.mod || x.stamp || 1);
      if (x.status === 'CANCELLED') {
        if (x.rid) { const mid = byUid.get(uid); if (mid) steps.push({ a: 'exdate', id: mid, u, day: x.rid, on: true }); }
        else skipped++;
        continue;
      }
      const allDay = x.start.allDay;
      let end = x.end ? x.end.key : null;
      if (!end && x.dur != null) end = allDay ? addDays(x.start.key, Math.max(1, Math.round(x.dur / 1440))) : addMin(x.start.key, Math.max(0, x.dur));
      if (!end) end = allDay ? addDays(x.start.key, 1) : x.start.key;
      if (allDay && end.length > 10) end = dayOf(end);
      if (!allDay && end.length === 10) end = `${end}T00:00`;
      const raw = { id, uid, title: x.title || '', start: x.start.key, end, allDay, location: x.location, notes: x.notes, cal: findCat(x.cats), remind: x.remind };
      if (x.rid) {
        const mid = byUid.get(uid);
        if (!mid) { skipped++; continue; } // (a changed day whose repeat isn't in the file)
        raw.series = mid; raw.rid = x.rid; delete raw.uid;
      } else { raw.rrule = x.rrule || null; raw.exdates = x.ex; byUid.set(uid, id); }
      let ev;
      try { ev = cleanEvent(raw); } catch { skipped++; continue; }
      put(ev, u);
    }
    return { steps, added, same: same2, skipped, warnings: [...warnings], found: evs.length };
  }

  return {
    WEEK_START, DEFAULT_CATS, CAT_COLORS, REMINDS, SETTINGS, MON, MONTH, DOW, WD,
    pad, dayNum, civil, dow, dim, split, dkey, keyOfNum, numOfKey, dayOf, timeOf, addDays, addMonths, addMin, dowOf, weekStart, wall, fromWall, toMs, fromMs, todayKey, validDay, validDT,
    fmtTime, fmtDay, describe, ruleText, ord,
    newId, noteOf, cleanEvent, cleanRule, clean, shape, apply, purge, catOf,
    occurrences, expand, monthDays, editSteps, deleteSteps, repeatChoices, ruleKey, remindChoices, parseOn, countBefore,
    columns, lanes, weekRow, isBar, lastDay,
    dueReminders, upcoming,
    normalize, parse, guessCat,
    toICS, fromICS, fold, icsEsc, icsUn, hash, zoneMs, parseRRule,
  };
});
