// What the WATCH module (modules/watch) may ask of the phone's own functions (remote.api in main.js): this list and nothing
// else. The watch gets at most what the phone gets, through the very same functions and their exclusions, and less: no
// deleting, no note or calendar changes, no files, no settings, no budget changes, nothing that marks a phone as seen.
// Every call here takes plain values and builds the phone call itself, so a caller can never slip in another step.
//   has(name)          is that feature on this laptop? (a page whose call is missing is not listed on the watch)
//   call(name, ...a)   a promise; it fails with "no such call" for anything not on the list
// phone() is looked up at call time: main.js makes remote.api long after this.
const ID = /^[\w.:-]{1,64}$/;
const id = (v) => { v = String(v ?? ''); if (!ID.test(v)) throw new Error('bad item id'); return v; };

module.exports = function watchPhone({ api, phone, now = Date.now, cal = require('../renderer/cal-ops') }) {
  // name -> [the phone's function, the call of the laptop it needs (missing = the feature isn't here), what it does]
  const LIST = {
    todo: ['phoneTodo', 'todoGet', (p) => p()],
    todoTick: ['phoneTodoOp', 'todoGet', (p, i, on) => p({ a: 'tick', id: id(i), on: !!on })],
    todoStar: ['phoneTodoOp', 'todoGet', (p, i, on) => p({ a: 'edit', id: id(i), star: !!on })],
    todoAdd: ['phoneTodoOp', 'todoGet', (p, text) => p({ a: 'add', id: 'w' + now().toString(36) + Math.random().toString(36).slice(2, 6), text: String(text ?? '').slice(0, 300), cat: 'general', star: false })],
    dailyTick: ['phoneTodoOp', 'todoGet', (p, i, on, day) => p({ a: 'dtick', id: id(i), on: !!on, day: String(day) })],
    cal: ['phoneCal', '', (p, days) => agenda(p(), days)],
    notes: ['phoneNotes', '', (p) => p()],
    note: ['phoneNote', '', (p, i) => p(id(i))],
    grocery: ['phoneGrocery', '', (p) => p()], // (no argument = read; the phone keeps the list, a tick from here would be lost)
    life: ['phoneLife', '', (p) => p()],
    lifeSet: ['phoneLifeSave', '', (p, day, field, v) => { if (!['sleep_hours', 'energy', 'mood', 'focus', 'habits'].includes(field)) throw new Error('not available from the watch'); return p(String(day), { [field]: v }); }],
    library: ['libLite', '', (p) => p()],
    playTrack: ['crateRemote', '', (p, i, ids) => p('play', { id: String(i), ids: (Array.isArray(ids) ? ids : []).slice(0, 2000).map(String) })],
    ops: ['phoneOps', 'perf', (p) => p()],
    deep: ['phoneDeep', 'deepScan', async (p) => { const d = await p(); let verdict = null; try { if (!d.warming) verdict = require('../renderer/phone-deep-calc').verdict(d); } catch {} return { ...d, verdict }; }], // (why it is loud or slow, worked out as the phone does)
    maps: ['phoneMaps', 'phoneMaps', (p, view) => { if (!['audio', 'network', 'startup'].includes(view)) throw new Error('not available from the watch'); return p(view); }],
    jobs: ['jobsList', '', (p) => p()], // (reading only: no stopping, no clearing)
    hardware: ['phoneHardware', '', (p) => p()],
    buttons: ['buttonsList', '', (p) => p()],
    buttonRun: ['buttonRun', '', (p, i) => p(id(i))],
    vpn: ['vpnStatus', 'vpnStatus', (p) => p()],
    threads: ['phoneThreads', 'threadsList', (p) => p()],
    timeline: ['phoneHub', 'timelineDays', (p, have) => p(typeof have === 'string' ? have : '')],
    experts: ['phoneReads', 'expertsList', (p, have) => reads(p, have)],
    vault: ['phoneReads', 'vaultIndex', (p, have) => reads(p, have)],
    gig: ['phoneGig', 'gigradarPhone', (p) => p()],
    markets: ['phoneMarkets', 'mkGet', (p) => p()],
    chart: ['phoneMarketChart', 'mkChart', (p, sym, range) => p(String(sym), String(range))],
    company: ['phoneBuys', 'mkBuyReport', (p, sym) => p({ type: 'company', sym: String(sym) })],
    budget: ['phoneBudget', 'budgetPhone', (p) => p()],
    camp: ['phoneCamp', 'campLoad', (p, event) => (event ? p(id(event)) : p())],
    board: ['phoneWhiteboard', 'whiteboardBackupSave', (p, i) => (i ? p(id(i)) : p())],
    guitar: ['phoneGuitar', 'guitarSources', (p) => p()],
  };
  // the phone's one call for VAULT, EXPERTS and GIG RADAR: it always reads all three, so both that the watch shows are taken from one
  // answer. GIG RADAR (names, addresses, letters) is left out here.
  async function reads(p, have) {
    const v = (k) => (have && typeof have[k] === 'string' ? have[k] : ''), r = await p({ vault: v('vault'), experts: v('experts') });
    return { vault: r.vault, experts: r.experts };
  }
  // the calendar worked out the way the phone does it: what happens from today on, each with its time and reminder
  function agenda(c, days = 30) {
    const s = { events: (c && c.events) || [], cats: (c && c.cats) || [], settings: (c && c.settings) || {} }, t = cal.todayKey(now());
    return cal.expand(s, t, cal.addDays(t, Math.max(1, Math.min(31, days)))).slice(0, 600).map((o) => {
      const at = cal.toMs(o.allDay ? `${cal.dayOf(o.start)}T00:00` : o.start), r = o.ev.remind;
      return { key: `${o.key}|${o.start}`, title: o.ev.title || '(No title)', where: String(o.ev.location || ''), at, end: o.allDay ? null : cal.toMs(o.end), allDay: !!o.allDay, day: cal.dayOf(o.start),
        word: cal.fmtDay(o.start), time: o.allDay ? 'All day' : cal.fmtTime(o.start), till: o.allDay ? '' : cal.fmtTime(o.end), repeat: o.ev.rrule ? cal.ruleText(o.ev.rrule, o.ev.start) : '', notes: String(o.ev.notes || ''),
        remindAt: r == null || s.settings.reminders === false ? null : (o.allDay ? cal.toMs(`${cal.dayOf(o.start)}T09:00`) : at) - r * 60e3 };
    });
  }
  const fn = (name) => { const p = phone() || {}, l = Object.hasOwn(LIST, name) ? LIST[name] : null; return l && Object.hasOwn(p, l[0]) && typeof p[l[0]] === 'function' && (!l[1] || typeof api[l[1]] === 'function') ? (...a) => l[2](p[l[0]], ...a) : null; };
  return {
    has: (name) => { try { return !!fn(name); } catch { return false; } },
    call: async (name, ...a) => { const f = fn(name); if (!f) throw new Error('no such call'); return f(...a); },
  };
};
