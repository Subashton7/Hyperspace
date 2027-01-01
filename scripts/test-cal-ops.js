// Calendar logic tests (renderer/cal-ops.js): quick add, repeats, summer time, editing one / following / all, layout,
// reminders, .ics in and out, and the change steps the phone sends. No app, no window:  node scripts/test-cal-ops.js
process.env.TZ = 'America/New_York'; // (set before any date is made, so the summer-time checks mean the same everywhere)
const C = require('../renderer/cal-ops.js');
const assert = require('assert');
let pass = 0, fail = 0;
const ok = (name, c, extra) => { if (c) pass++; else { fail++; console.log('FAIL ', name, extra === undefined ? '' : extra); } };
const eq = (name, a, b) => { let same = true; try { assert.deepStrictEqual(a, b); } catch { same = false; } ok(name, same, `\n        got  ${JSON.stringify(a)}\n        want ${JSON.stringify(b)}`); };

// the zone really took: 2:30 AM on Mar 8 2026 does not exist in New York, the clock jumps to 3:30
ok('test zone is New York', new Date(2026, 2, 8, 2, 30).getHours() === 3 && new Date(2026, 0, 1).getTimezoneOffset() === 300, new Date(2026, 0, 1).getTimezoneOffset());

const NOW = C.toMs('2026-12-10T14:00'); // Thursday, 2 PM
const P = (t, now = NOW) => C.parse(t, now);

// ---------- quick add ----------
const cases = [
  // text, title, start, end, more
  ['gig at Echo sat 10pm-2am', 'Gig', '2026-12-12T22:00', '2026-12-13T02:00', { location: 'Echo', cal: 'gigs' }],
  ['dentist tomorrow at 3', 'Dentist', '2026-12-11T15:00', '2026-12-11T16:00', { cal: 'health', guessed: ['start'] }],
  ['10-2am set', 'Set', '2026-12-10T22:00', '2026-12-11T02:00'],
  ['rehearsal 9-11pm', 'Rehearsal', '2026-12-10T21:00', '2026-12-10T23:00'],
  ['11-1pm lunch', 'Lunch', '2026-12-11T11:00', '2026-12-11T13:00'],
  ['from 9 to 11 planning friday', 'Planning', '2026-12-11T09:00', '2026-12-11T11:00', { guessed: ['start', 'end'] }],
  ['set from 10 to 2 saturday', 'Set', '2026-12-12T22:00', '2026-12-13T02:00', { cal: 'gigs' }], // (a gig without am/pm: the night reading)
  ['standup 7:30pm', 'Standup', '2026-12-10T19:30', '2026-12-10T20:30'],
  ['movie night dec 20 19:00', 'Movie night', '2026-12-20T19:00', '2026-12-20T20:00', { guessed: [] }],
  ['lunch with sam friday noon', 'Lunch with sam', '2026-12-11T12:00', '2026-12-11T13:00'],
  ['party dec 31 at midnight', 'Party', '2027-01-01T00:00', '2027-01-01T01:00'],
  ['nap at 12am', 'Nap', '2026-12-11T00:00', '2026-12-11T01:00'],
  ['call at 12pm tomorrow', 'Call', '2026-12-11T12:00', '2026-12-11T13:00'],
  ['dinner with Mia at Rosa\'s sat 7pm', 'Dinner with Mia', '2026-12-12T19:00', '2026-12-12T20:00', { location: 'Rosa\'s' }],
  ['pick up keys at aisle 5', 'Pick up keys', null, null, { location: 'aisle 5', allDay: true }],
  ['tonight at 1 set', 'Set', '2026-12-11T01:00', '2026-12-11T02:00'], // (1 AM after midnight)
  ['tonight at 11 set at Warehouse', 'Set', '2026-12-10T23:00', '2026-12-11T00:00', { location: 'Warehouse' }],
  ['next fri dinner 7pm', 'Dinner', '2026-12-18T19:00', '2026-12-18T20:00'],
  ['this friday dinner 7pm', 'Dinner', '2026-12-11T19:00', '2026-12-11T20:00'],
  ['friday dinner 7pm', 'Dinner', '2026-12-11T19:00', '2026-12-11T20:00'],
  ['thursday dinner 7pm', 'Dinner', '2026-12-17T19:00', '2026-12-17T20:00'], // (today is Thursday: the next one)
  ['20 dec market', 'Market', '2026-12-20', '2026-12-21', { allDay: true }],
  ['12/20 market', 'Market', '2026-12-20', '2026-12-21', { allDay: true }],
  ['2026-12-20 market', 'Market', '2026-12-20', '2026-12-21', { allDay: true }],
  ['standup jan 4 9:15am', 'Standup', '2027-01-04T09:15', '2027-01-04T10:15'],
  ['the 5th rent', 'Rent', '2027-01-05', '2027-01-06', { allDay: true }],
  ['pay rent in 3 days', 'Pay rent', '2026-12-13', '2026-12-14', { allDay: true }],
  ['3 day trip dec 18', 'Trip', '2026-12-18', '2026-12-21', { allDay: true }],
  ['dec 18-20 festival', 'Festival', '2026-12-18', '2026-12-21', { allDay: true, cal: 'gigs' }],
  ['yoga for 2 hours tomorrow 6pm', 'Yoga', '2026-12-11T18:00', '2026-12-11T20:00'],
  ['studio 2h sat 2pm', 'Studio', '2026-12-12T14:00', '2026-12-12T16:00'],
  ['may contain nuts friday', 'May contain nuts', '2026-12-11', '2026-12-12', { allDay: true }],
  ['sat down with the dev team at 10am tomorrow', 'Sat down with the dev team', '2026-12-11T10:00', '2026-12-11T11:00'],
  ['call mom at 6', 'Call mom', '2026-12-10T18:00', '2026-12-10T19:00', { guessed: ['start'] }],
  ['gym at 7', 'Gym', '2026-12-11T07:00', '2026-12-11T08:00'], // (7 AM today is gone: tomorrow)
  // voice typing
  ['dentist next tuesday at three thirty p.m.', 'Dentist', '2026-12-15T15:30', '2026-12-15T16:30'],
  ['meeting tomorrow at nine', 'Meeting', '2026-12-11T09:00', '2026-12-11T10:00', { guessed: ['start'] }],
  ['gig saturday from ten pm to two am at The Warehouse', 'Gig', '2026-12-12T22:00', '2026-12-13T02:00', { location: 'The Warehouse' }],
  ['doctor friday at half past ten', 'Doctor', '2026-12-11T10:30', '2026-12-11T11:30'],
  ['coffee tomorrow at quarter to four', 'Coffee', '2026-12-11T15:45', '2026-12-11T16:45'],
  ['soundcheck friday at seven o\'clock', 'Soundcheck', '2026-12-11T19:00', '2026-12-11T20:00'],
  ['Meet Dr. Kim tomorrow at 10:15', 'Meet Dr. Kim', '2026-12-11T10:15', '2026-12-11T11:15'],
];
for (const [t, title, start, end, more = {}] of cases) {
  const r = P(t);
  const got = { title: r.title, start: r.start, end: r.end }, want = { title, start: start || r.start, end: end || r.end };
  for (const k of Object.keys(more)) { got[k] = r[k]; want[k] = more[k]; }
  eq(`quick add: "${t}"`, got, want);
}
for (const [t, title, start, end, more = {}] of [ // the "stranger" round: how people really say it
  ['add a gig on saturday from 10 pm to 2 am', 'Gig', '2026-12-12T22:00', '2026-12-13T02:00', { cal: 'gigs' }],
  ['Put gym on my calendar for tomorrow at 7 in the morning', 'Gym', '2026-12-11T07:00', '2026-12-11T08:00'],
  ['remind me to pay rent on the 1st', 'Pay rent', '2027-01-01', '2027-01-02', { allDay: true }],
  ['Doctor appointment next tuesday at 3 30.', 'Doctor appointment', '2026-12-15T15:30', '2026-12-15T16:30'],
  ['meeting in 2 hours', 'Meeting', '2026-12-10T16:00', '2026-12-10T17:00'],
  ['call back in 30 minutes', 'Call back', '2026-12-10T14:30', '2026-12-10T15:30'],
  ['DJ set at Warehouse on New Years Eve 11 PM to 3 AM', 'DJ set', '2026-12-31T23:00', '2027-01-01T03:00', { location: 'Warehouse' }],
  ['christmas dinner at 5', 'Christmas dinner', '2026-12-25T17:00', '2026-12-25T18:00'],
  ['christmas', 'Christmas', '2026-12-25', '2026-12-26', { allDay: true }],
  ['christmas shopping saturday', 'Christmas shopping', '2026-12-12', '2026-12-13'],
  ['haircut a week from saturday at 2', 'Haircut', '2026-12-19T14:00', '2026-12-19T15:00'],
  ['dinner with sam tonight', 'Dinner with sam', '2026-12-10T20:00', '2026-12-10T21:00', { guessed: ['start'] }],
  ['laundry sunday morning', 'Laundry', '2026-12-13T09:00', '2026-12-13T10:00', { guessed: ['start'] }],
  ['show at The Yard 12/19 doors 9pm', 'Show', '2026-12-19T21:00', '2026-12-19T22:00', { location: 'The Yard' }],
  ['sound check tomorrow five pm', 'Sound check', '2026-12-11T17:00', '2026-12-11T18:00', { cal: 'gigs' }],
  ['add up the receipts friday', 'Add up the receipts', '2026-12-11', '2026-12-12'],
  ['trip to denver jan 5 to jan 9', 'Trip to denver', '2027-01-05', '2027-01-10', { allDay: true }],
  ['book van friday noon', 'Book van', '2026-12-11T12:00', '2026-12-11T13:00'],
]) {
  const r = P(t), got = { title: r.title, start: r.start, end: r.end }, want = { title, start, end };
  for (const k of Object.keys(more)) { got[k] = r[k]; want[k] = more[k]; }
  eq(`said: "${t}"`, got, want);
}
eq('a day on screen: no day said = that day', C.parseOn('soundcheck 5pm', '2026-12-19', NOW).start, '2026-12-19T17:00');
eq('a day on screen: a day said wins', C.parseOn('soundcheck tomorrow 5pm', '2026-12-19', NOW).start, '2026-12-11T17:00');
eq('a part of the day still works with a time', P('gym tomorrow morning 6:30').start, '2026-12-11T06:30');
const rules = [
  ['gym every monday 6pm', { freq: 'WEEKLY' }, '2026-12-14T18:00'],
  ['gym mon wed fri 7am', { freq: 'WEEKLY', byday: ['MO', 'WE', 'FR'] }, '2026-12-11T07:00'],
  ['gym every monday wednesday and friday at seven a.m.', { freq: 'WEEKLY', byday: ['MO', 'WE', 'FR'] }, '2026-12-11T07:00'],
  ['guitar lesson every other tuesday 5pm', { freq: 'WEEKLY', interval: 2 }, '2026-12-15T17:00'],
  ['vitamins daily 8am', { freq: 'DAILY' }, '2026-12-10T08:00'],
  ['team sync weekdays 9:30am', { freq: 'WEEKLY', byday: ['MO', 'TU', 'WE', 'TH', 'FR'] }, '2026-12-10T09:30'],
  ['rent every month on the 1st', { freq: 'MONTHLY', bymonthday: [1] }, '2027-01-01'],
  ['payday on the 15th of every month', { freq: 'MONTHLY', bymonthday: [15] }, '2026-12-15'],
  ['residency first friday of every month 10pm', { freq: 'MONTHLY', byday: ['1FR'] }, '2027-01-01T22:00'],
  ['mom birthday dec 20 every year', { freq: 'YEARLY' }, '2026-12-20'],
  ['yoga every monday 6pm for 10 weeks', { freq: 'WEEKLY', until: '2027-02-21' }, '2026-12-14T18:00'],
  ['yoga every monday 6pm until march 1', { freq: 'WEEKLY', until: '2027-03-01' }, '2026-12-14T18:00'],
  ['physio every tuesday 4pm 6 times', { freq: 'WEEKLY', count: 6 }, '2026-12-15T16:00'],
  ['laundry sundays', { freq: 'WEEKLY' }, '2026-12-13'],
];
for (const [t, rule, start] of rules) { const r = P(t); eq(`repeat: "${t}"`, { rule: r.rrule, start: r.start }, { rule, start }); }
// this Friday / next Friday from different days
eq('"next fri" from a Saturday = the coming one', P('next fri dinner', C.toMs('2026-12-12T10:00')).start, '2026-12-18');
eq('"this sat" on a Saturday = today', P('this sat party', C.toMs('2026-12-12T10:00')).start, '2026-12-12');
eq('"sat 10pm" on a Saturday = next week (said without this/today)', P('gig sat 10pm', C.toMs('2026-12-12T10:00')).start, '2026-12-19T22:00');
eq('preview shows the date and both times', P('gig at Echo sat 10pm-2am').preview, 'Sat Dec 12, 10:00 PM – 2:00 AM (next day) · Echo');
eq('preview says a time was guessed', P('call mom at 6').guessNote, '6:00 PM guessed');
eq('preview of a repeat', P('gym every monday 6pm').preview, 'Mon Dec 14, 6:00 PM – 7:00 PM · every week on Mon');
eq('preview of next year shows the year', P('standup jan 4 9am').preview, 'Mon Jan 4, 2027, 9:00 AM – 10:00 AM');
ok('empty text is empty', P('').empty && P('   ').empty);
ok('only a title = all day today', P('buy milk').allDay && P('buy milk').start === '2026-12-10' && P('buy milk').title === 'Buy milk');
for (const t of ['!!!', 'at at at', '99:99', 'every', 'from to', 'dec 45', '13/45', 'sat sun', '🎛️ gig 🎧 sat 10pm']) { let r = null; try { r = P(t); } catch (e) { ok(`never crashes: "${t}"`, false, e.stack); } ok(`never crashes: "${t}"`, !!r && C.validDay(r.start.slice(0, 10))); }
eq('emoji stay in the title', P('🎛️ gig sat 10pm').title, '🎛️ gig');

// ---------- days and times ----------
eq('Dec 20 2026 is Dec 20 (not the day before)', C.dayOf(C.fromMs(C.toMs('2026-12-20T00:00'))), '2026-12-20');
ok('day numbers agree with the calendar', (() => { for (let i = 0; i < 4000; i++) { const d = new Date(Date.UTC(1999, 0, 1 + i * 13)); if (C.dayNum(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()) !== Math.round(d / 864e5)) return false; if (C.keyOfNum(Math.round(d / 864e5)) !== d.toISOString().slice(0, 10)) return false; if (C.dowOf(d.toISOString().slice(0, 10)) !== d.getUTCDay()) return false; } return true; })());
eq('Jan 31 + 1 month = Feb 28', C.addMonths('2026-01-31', 1), '2026-02-28');
eq('weeks start on Monday', [C.weekStart('2026-12-13'), C.weekStart('2026-12-14')], ['2026-12-07', '2026-12-14']);
eq('12 AM / 12 PM words', [C.fmtTime('2026-01-01T00:00'), C.fmtTime('2026-01-01T12:00'), C.fmtTime('2026-01-01T23:59')], ['12:00 AM', '12:00 PM', '11:59 PM']);

// ---------- events and steps ----------
const u0 = 1000;
const mk = (id, o) => ({ a: 'add', u: u0, ev: { id, title: id, ...o } });
const put = (s, ...ops) => ops.forEach((o) => C.apply(s, C.clean(o)));
{
  const s = C.shape({});
  put(s, mk('gig1', { start: '2026-12-12T22:00', end: '2026-12-13T02:00' }));
  put(s, mk('gig1', { start: '2026-12-12T22:00', end: '2026-12-13T02:00' }));
  eq('the same add twice = one event', s.events.length, 1);
  put(s, { a: 'edit', id: 'gig1', u: 2000, set: { title: 'Gig B' } });
  put(s, { a: 'edit', id: 'gig1', u: 1500, set: { title: 'Older' } });
  eq('the newer change wins', s.events[0].title, 'Gig B');
  put(s, { a: 'edit', id: 'gig1', u: 2000, set: { title: 'Gig B' } });
  eq('the same edit twice changes nothing', s.events[0].title, 'Gig B');
  put(s, { a: 'del', id: 'gig1', u: 3000 }); put(s, { a: 'del', id: 'gig1', u: 3000 });
  put(s, { a: 'edit', id: 'gig1', u: 2500, set: { title: 'Late edit' } });
  put(s, { a: 'add', u: 2900, ev: { id: 'gig1', title: 'Late add', start: '2026-12-12T22:00', end: '2026-12-13T02:00' } });
  ok('deleted stays deleted when an older change arrives', !!s.events[0].deleted && C.expand(s, '2026-12-01', '2026-12-31').length === 0);
  put(s, { a: 'undel', id: 'gig1', u: 4000 });
  ok('undo brings it back', !s.events[0].deleted && C.expand(s, '2026-12-01', '2026-12-31').length === 1);
  put(s, { a: 'del', id: 'never-seen', u: 10 });
  put(s, { a: 'add', u: 5, ev: { id: 'never-seen', title: 'x', start: '2026-12-12' } });
  ok('a delete that arrives before the add keeps it out', !C.expand(s, '2026-12-01', '2026-12-31').some((o) => o.id === 'never-seen'));
  let msg = '';
  for (const bad of [{ a: 'add', u: 1, ev: { id: 'x' } }, { a: 'nope', u: 1 }, { a: 'edit', id: 'gig1', u: 1, set: { start: 'tomorrow' } }, null, { a: 'del', id: 'a b', u: 1 }, { a: 'add', ev: { id: 'okid1', start: '2026-12-12' } }]) { try { C.clean(bad); msg += '(accepted)'; } catch (e) { msg += /^bad /.test(e.message) ? '' : e.message; } }
  eq('a change that makes no sense is refused with a plain reason', msg, '');
  put(s, { a: 'add', u: 1, ev: { id: 'allday1', allDay: true, start: '2026-12-12', end: '2026-12-12', title: '' } });
  eq('an all-day event ending the day it starts lasts that day', C.expand(s, '2026-12-12', '2026-12-13').filter((o) => o.id === 'allday1').map((o) => [o.start, o.end]), [['2026-12-12', '2026-12-13']]);
  eq('untitled events say so', C.upcoming(s, C.toMs('2026-12-12T09:00')).map((x) => x.title).includes('(No title)'), true);
  put(s, { a: 'cat', u: 5, cat: { id: 'gigs', name: 'Shows', color: '#123456' } }, { a: 'cat', u: 4, cat: { id: 'gigs', name: 'Old', color: '#000000' } });
  eq('category rename: newer wins', C.catOf(s, 'gigs').name, 'Shows');
  put(s, { a: 'catdel', id: 'gigs', u: 6 });
  eq('a deleted category falls back to the first one', C.catOf(s, 'gigs').id, 'personal');
  put(s, { a: 'set', key: 'reminders', val: false, u: 5 });
  eq('reminders can be turned off', s.settings.reminders, false);
}
// 23:59 and 00:00
{
  const s = C.shape({});
  put(s, mk('eve1', { start: '2026-12-12T23:59', end: '2026-12-13T00:00' }), mk('day1', { start: '2026-12-13T00:00', end: '2026-12-13T01:00' }));
  eq('23:59 and 00:00 land on the right days', C.expand(s, '2026-12-12', '2026-12-13').map((o) => o.id).concat(C.expand(s, '2026-12-13', '2026-12-14').map((o) => o.id)), ['eve1', 'day1']);
  eq('10 PM – 2 AM shows on both its days', (() => { const t = C.shape({}); put(t, mk('gigx', { start: '2026-12-12T22:00', end: '2026-12-13T02:00' })); return [C.expand(t, '2026-12-12', '2026-12-13').length, C.expand(t, '2026-12-13', '2026-12-14').length]; })(), [1, 1]);
}
// ---------- repeats ----------
const days = (s, a, b) => C.expand(s, a, b).map((o) => o.start);
{
  const s = C.shape({});
  put(s, { a: 'add', u: 1, ev: { id: 'six1', title: 'six', start: '2026-02-28T18:00', end: '2026-02-28T19:00', rrule: { freq: 'DAILY' } } });
  const spring = C.expand(s, '2026-03-07', '2026-03-10');
  eq('daily 6 PM across spring (Mar 8 2026): still 6 PM each day', spring.map((o) => o.start), ['2026-03-07T18:00', '2026-03-08T18:00', '2026-03-09T18:00']);
  eq('…and the real gap over the change is 23 h', (C.toMs(spring[1].start) - C.toMs(spring[0].start)) / 36e5, 23);
  const fall = C.expand(s, '2026-10-31', '2026-11-03');
  eq('daily 6 PM across fall (Nov 1 2026): still 6 PM', fall.map((o) => o.start), ['2026-10-31T18:00', '2026-11-01T18:00', '2026-11-02T18:00']);
  eq('…and the real gap over the change is 25 h', (C.toMs(fall[1].start) - C.toMs(fall[0].start)) / 36e5, 25);
  eq('2:30 AM on Mar 8 rolls to 3:30', new Date(C.toMs('2026-03-08T02:30')).getHours(), 3);
  put(s, { a: 'add', u: 1, ev: { id: 'set1', title: 'set', start: '2026-10-31T22:00', end: '2026-11-01T02:00' } });
  eq('a set over the fall change keeps its clock times', C.expand(s, '2026-11-01', '2026-11-02').filter((o) => o.id === 'set1').map((o) => [o.start, o.end]), [['2026-10-31T22:00', '2026-11-01T02:00']]);
}
{
  const s = C.shape({});
  put(s, mk('m31a', { start: '2026-01-31', allDay: true, rrule: { freq: 'MONTHLY' } }));
  eq('monthly on the 31st: months without one are skipped', days(s, '2026-01-01', '2026-08-01'), ['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31']);
  put(s, mk('m-last', { start: '2026-01-31', allDay: true, rrule: { freq: 'MONTHLY', bymonthday: [-1] } }));
  eq('monthly on the last day', C.expand(s, '2026-01-01', '2026-05-01').filter((o) => o.id === 'm-last').map((o) => o.start), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  put(s, mk('leap1', { start: '2024-02-29', allDay: true, rrule: { freq: 'YEARLY' } }));
  eq('yearly on Feb 29: leap years only', C.expand(s, '2024-01-01', '2033-01-01').filter((o) => o.id === 'leap1').map((o) => o.start), ['2024-02-29', '2028-02-29', '2032-02-29']);
  put(s, mk('tue2', { start: '2026-01-13T19:00', end: '2026-01-13T20:00', rrule: { freq: 'MONTHLY', byday: ['2TU'] } }));
  eq('2nd Tuesday', C.expand(s, '2026-01-01', '2026-05-01').filter((o) => o.id === 'tue2').map((o) => o.start.slice(0, 10)), ['2026-01-13', '2026-02-10', '2026-03-10', '2026-04-14']);
  put(s, mk('frl1', { start: '2026-01-30', allDay: true, rrule: { freq: 'MONTHLY', byday: ['-1FR'] } }));
  eq('last Friday', C.expand(s, '2026-01-01', '2026-05-01').filter((o) => o.id === 'frl1').map((o) => o.start), ['2026-01-30', '2026-02-27', '2026-03-27', '2026-04-24']);
}
{
  const s = C.shape({});
  put(s, mk('mwf1', { start: '2026-12-14T07:00', end: '2026-12-14T08:00', rrule: { freq: 'WEEKLY', byday: ['FR', 'MO', 'WE'] } }));
  eq('Mon Wed Fri', days(s, '2026-12-14', '2026-12-28'), ['2026-12-14', '2026-12-16', '2026-12-18', '2026-12-21', '2026-12-23', '2026-12-25'].map((d) => `${d}T07:00`));
  put(s, { a: 'exdate', id: 'mwf1', day: '2026-12-16', u: 5 }, { a: 'exdate', id: 'mwf1', day: '2026-12-16', u: 5 });
  ok('a skipped day is skipped', !days(s, '2026-12-14', '2026-12-28').includes('2026-12-16T07:00'));
  const t = C.shape({});
  put(t, mk('biw1', { start: '2026-12-15T17:00', end: '2026-12-15T18:00', rrule: { freq: 'WEEKLY', interval: 2 } }));
  eq('every other week', days(t, '2026-12-01', '2027-02-01').map((d) => d.slice(0, 10)), ['2026-12-15', '2026-12-29', '2027-01-12', '2027-01-26']);
  const c = C.shape({});
  put(c, mk('cnt1', { start: '2026-12-15T17:00', end: '2026-12-15T18:00', rrule: { freq: 'WEEKLY', count: 3 } }));
  eq('COUNT stops', days(c, '2026-12-01', '2027-06-01').length, 3);
  put(c, { a: 'exdate', id: 'cnt1', day: '2026-12-22', u: 5 });
  eq('a skipped day still counts towards COUNT', days(c, '2026-12-01', '2027-06-01').map((d) => d.slice(0, 10)), ['2026-12-15', '2026-12-29']);
  const n = C.shape({});
  put(n, mk('unt1', { start: '2026-12-15T17:00', end: '2026-12-15T18:00', rrule: { freq: 'DAILY', until: '2026-12-18' } }));
  eq('UNTIL includes its day', days(n, '2026-12-01', '2027-06-01').length, 4);
  const far = C.shape({});
  put(far, mk('day9', { start: '2000-01-01T09:00', end: '2000-01-01T10:00', rrule: { freq: 'DAILY' } }));
  const t0 = Date.now();
  eq('a 26-year-old daily repeat: only what is asked for', days(far, '2026-12-14', '2026-12-21').length, 7);
  ok('…and quickly', Date.now() - t0 < 50, Date.now() - t0);
  ok('never more than the cap', C.occurrences(far.events[0], '2000-01-01', '2100-01-01').length <= 1000);
  const multi = C.shape({});
  put(multi, mk('trip', { allDay: true, start: '2026-12-18', end: '2026-12-21', rrule: { freq: 'WEEKLY', interval: 4 } }));
  eq('a multi-day repeat shows in the middle of its days', C.expand(multi, '2026-12-20', '2026-12-21').length, 1);
}
// ---------- one / this and following / all ----------
const weekly = () => { const s = C.shape({}); put(s, mk('wk01', { title: 'Gym', start: '2026-12-07T18:00', end: '2026-12-07T19:00', cal: 'health', rrule: { freq: 'WEEKLY' } })); return s; };
const occOn = (s, d) => C.expand(s, d, C.addDays(d, 1))[0];
const run = (s, steps) => steps.forEach((o) => C.apply(s, C.clean(o)));
{
  const s = weekly();
  run(s, C.editSteps(s, occOn(s, '2026-12-14'), { start: '2026-12-15T20:00', end: '2026-12-15T21:00', title: 'Gym (moved)' }, 'one', 5000));
  eq('edit only this one', C.expand(s, '2026-12-07', '2026-12-29').map((o) => [o.start, o.ev.title]), [['2026-12-07T18:00', 'Gym'], ['2026-12-15T20:00', 'Gym (moved)'], ['2026-12-21T18:00', 'Gym'], ['2026-12-28T18:00', 'Gym']]);
  // then change all: the changed day keeps its own times
  run(s, C.editSteps(s, occOn(s, '2026-12-21'), { start: '2026-12-21T07:00', end: '2026-12-21T08:00' }, 'all', 6000));
  eq('edit all: every other day moves, the changed one stays', C.expand(s, '2026-12-07', '2026-12-29').map((o) => o.start), ['2026-12-07T07:00', '2026-12-15T20:00', '2026-12-21T07:00', '2026-12-28T07:00']);
  run(s, C.deleteSteps(s, occOn(s, '2026-12-15'), 'one', 7000));
  eq('delete the changed day: the original does not come back', C.expand(s, '2026-12-07', '2026-12-29').map((o) => o.start), ['2026-12-07T07:00', '2026-12-21T07:00', '2026-12-28T07:00']);
}
{
  const s = weekly();
  run(s, C.editSteps(s, occOn(s, '2026-12-21'), { start: '2026-12-22T19:00', end: '2026-12-22T20:00' }, 'following', 5000));
  eq('edit this and following', C.expand(s, '2026-12-07', '2027-01-07').map((o) => o.start), ['2026-12-07T18:00', '2026-12-14T18:00', '2026-12-22T19:00', '2026-12-29T19:00', '2027-01-05T19:00']);
  eq('…two repeats now', s.events.filter((e) => e.rrule).length, 2);
  run(s, C.deleteSteps(s, occOn(s, '2026-12-29'), 'following', 6000));
  eq('delete this and following', C.expand(s, '2026-12-07', '2027-02-07').map((o) => o.start), ['2026-12-07T18:00', '2026-12-14T18:00', '2026-12-22T19:00']);
  run(s, C.deleteSteps(s, occOn(s, '2026-12-14'), 'all', 7000));
  eq('delete all of the first repeat', C.expand(s, '2026-12-07', '2027-02-07').map((o) => o.start), ['2026-12-22T19:00']);
}
{
  const s = weekly();
  run(s, C.editSteps(s, occOn(s, '2026-12-07'), { start: '2026-12-08T18:00', end: '2026-12-08T19:00' }, 'all', 5000));
  eq('move all to another week day', C.expand(s, '2026-12-07', '2026-12-29').map((o) => o.start.slice(0, 10)), ['2026-12-08', '2026-12-15', '2026-12-22']);
  run(s, C.deleteSteps(s, occOn(s, '2026-12-15'), 'one', 6000));
  eq('delete one day', C.expand(s, '2026-12-07', '2026-12-29').map((o) => o.start.slice(0, 10)), ['2026-12-08', '2026-12-22']);
  const c = C.shape({});
  put(c, mk('cnt2', { start: '2026-12-01T09:00', end: '2026-12-01T10:00', rrule: { freq: 'DAILY', count: 10 } }));
  run(c, C.editSteps(c, occOn(c, '2026-12-05'), { title: 'New' }, 'following', 5000));
  eq('COUNT is shared out when a repeat is split', C.expand(c, '2026-12-01', '2027-01-01').map((o) => o.ev.title), ['cnt2', 'cnt2', 'cnt2', 'cnt2', 'New', 'New', 'New', 'New', 'New', 'New']);
  const t = weekly();
  run(t, C.editSteps(t, occOn(t, '2026-12-14'), { start: '2026-12-14T17:00', end: '2026-12-14T18:00' }, 'following', 5000));
  const x = C.editSteps(t, { id: 'nope', start: '2026-12-14', rid: '2026-12-14' }, { title: 'x' }, 'all', 1);
  eq('an event that is gone: nothing to do', x, []);
}
// the same steps arriving twice, or in pieces from two devices
{
  const a = weekly(), b = weekly();
  const steps = C.editSteps(a, occOn(a, '2026-12-14'), { title: 'Once' }, 'one', 5000).map((o) => JSON.parse(JSON.stringify(C.clean(o))));
  run(a, steps); run(a, steps); run(b, steps);
  eq('the same changes twice = once', JSON.stringify(a.events), JSON.stringify(b.events));
  const phone = weekly(), laptop = weekly();
  const pOps = [{ a: 'edit', id: 'wk01', u: 9000, set: { title: 'Phone title' } }], lOps = [{ a: 'edit', id: 'wk01', u: 8000, set: { title: 'Laptop title' } }];
  put(phone, ...pOps); put(laptop, ...lOps); put(laptop, ...pOps); put(phone, ...lOps);
  eq('phone and laptop end up the same (newer wins)', [phone.events[0].title, laptop.events[0].title], ['Phone title', 'Phone title']);
}
// ---------- layout ----------
{
  const L = C.columns([{ id: 'a', s: 600, e: 720 }, { id: 'b', s: 630, e: 660 }, { id: 'c', s: 660, e: 780 }, { id: 'd', s: 900, e: 960 }]);
  eq('overlapping blocks share columns', ['a', 'b', 'c', 'd'].map((k) => [L.get(k).col, L.get(k).cols, L.get(k).k]), [[0, 2, 0], [1, 2, 0], [1, 2, 0], [0, 1, 1]]);
  const M = C.columns([{ id: 'y', s: 600, e: 660 }, { id: 'x', s: 600, e: 660 }]);
  eq('same start: a steady order', [M.get('x').col, M.get('y').col], [0, 1]);
  const s = C.shape({});
  put(s, mk('bar1', { allDay: true, start: '2026-12-15', end: '2026-12-18' }), mk('bar2', { allDay: true, start: '2026-12-16', end: '2026-12-17' }), mk('bar3', { allDay: true, start: '2026-12-10', end: '2026-12-24' }));
  for (let i = 0; i < 5; i++) put(s, mk(`t${i}xx`, { start: `2026-12-16T1${i}:00`, end: `2026-12-16T1${i}:30` }));
  const R = C.weekRow(C.expand(s, '2026-12-14', '2026-12-21'), '2026-12-14', 5);
  const wed = R.cells[2];
  eq('week row: the long bar keeps the top lane and runs on both sides', [R.bars.find((b) => b.o.id === 'bar3').lane, R.bars.find((b) => b.o.id === 'bar3').contL, R.bars.find((b) => b.o.id === 'bar3').contR], [0, true, true]);
  eq('"+N more" counts what does not fit (3 bars + 5 things in 5 lines)', [wed.items.length, wed.more], [1, 4]);
  eq('…all of them are counted', R.bars.filter((b) => b.a <= 2 && b.b >= 2).length + wed.items.length + wed.more, 8);
  eq('a quiet day shows no "+N"', R.cells[0].more, 0);
  const e = C.weekRow([], '2026-12-14', 5);
  eq('an empty month week is fine', [e.bars.length, e.cells.length, e.cells[6].day], [0, 7, '2026-12-20']);
}
// ---------- reminders + next up ----------
{
  const s = C.shape({});
  put(s, mk('rem1', { start: '2026-12-12T22:00', end: '2026-12-13T02:00', remind: 60, location: 'Echo' }));
  const fired = new Set(), at = (k) => C.dueReminders(s, C.toMs(k), fired);
  eq('not yet', at('2026-12-12T20:59').length, 0);
  eq('an hour before: one reminder', at('2026-12-12T21:00').map((r) => [r.title, r.body]), [['rem1', '10:00 PM – 2:00 AM · Echo']]);
  fired.add(at('2026-12-12T21:00')[0].key);
  eq('never twice', at('2026-12-12T21:05').length, 0);
  fired.clear();
  eq('opened late, still before the start: shown', at('2026-12-12T21:50').length, 1);
  eq('laptop asleep until after the start: still shown', at('2026-12-12T22:30').length, 1);
  eq('over: not shown', at('2026-12-13T02:00').length, 0);
  { const x = C.shape({}), u = C.toMs('2026-12-12T22:10'); put(x, { a: 'add', u, ev: { id: 'late1', title: 'now', start: '2026-12-12T22:00', end: '2026-12-13T02:00', remind: 60 } });
    eq('made while it is already on: no reminder', C.dueReminders(x, u + 60e3, new Set()).length, 0);
    put(x, mk('bday', { allDay: true, start: '2026-12-20', remind: 0 }));
    eq('all-day, laptop opened at noon: shown', C.dueReminders(x, C.toMs('2026-12-20T12:00'), new Set()).map((r) => r.title), ['bday']);
    eq('all-day, the day after: not shown', C.dueReminders(x, C.toMs('2026-12-21T08:00'), new Set()).length, 0); }
  ok('a setting called constructor is refused', (() => { try { C.clean({ a: 'set', key: 'constructor', val: 1, u: 1 }); return false; } catch { return true; } })());
  ok('a lone carriage return never makes a new line in an .ics', (() => { const x = C.shape({}); put(x, mk('cret1', { start: '2026-12-12T22:00', end: '2026-12-12T23:00', notes: 'a\rATTENDEE:b' })); return !/[\r\n]ATTENDEE/.test(C.toICS(x)); })());
  put(s, { a: 'set', key: 'reminders', val: false, u: 99 });
  eq('reminders off: nothing', at('2026-12-12T21:10').length, 0);
  put(s, { a: 'set', key: 'reminders', val: true, u: 100 });
  put(s, mk('rem2', { start: '2026-12-10T09:00', end: '2026-12-10T10:00', remind: 0, rrule: { freq: 'DAILY' } }));
  eq('a repeat reminds on its own day', at('2026-12-20T09:00').map((r) => r.occ.start), ['2026-12-20T09:00']);
  put(s, mk('day0', { allDay: true, start: '2026-12-14', remind: 1440 }));
  eq('all-day, one day before: 9 AM the day before', at('2026-12-13T09:00').map((r) => r.title), ['rem2', 'day0']);
  const t = C.shape({});
  put(t, mk('setx', { start: '2026-12-10T22:00', end: '2026-12-11T02:00' }), mk('nowx', { start: '2026-12-10T13:00', end: '2026-12-10T15:00' }), mk('oldx', { start: '2026-12-10T09:00', end: '2026-12-10T10:00' }), mk('tomx', { allDay: true, start: '2026-12-11' }), mk('farx', { start: '2026-12-12T09:00', end: '2026-12-12T10:00' }));
  eq('next up: what is on, then later today, then tomorrow', C.upcoming(t, NOW).map((x) => [x.title, x.when, x.allDay]), [['nowx', 'TODAY 1:00 PM', false], ['setx', 'TODAY 10:00 PM', false], ['tomx', 'TOMORROW', true]]);
  eq('next up on an empty calendar', C.upcoming(C.shape({}), NOW), []);
  eq('after midnight the set that is on still shows', C.upcoming(t, C.toMs('2026-12-11T01:00')).map((x) => x.title)[0], 'setx');
}
// ---------- .ics ----------
{
  const s = C.shape({});
  put(s, mk('gig2', { title: 'Gig, at "Echo"; late 🎛️', start: '2026-12-12T22:00', end: '2026-12-13T02:00', location: 'Echo; Queens, NY', notes: 'Load-in 8pm\nDoors 10\\set', remind: 60, cal: 'gigs' }),
    mk('trip2', { allDay: true, title: 'Trip ünïcödé '.repeat(8), start: '2026-12-18', end: '2026-12-21' }),
    mk('mwf2', { title: 'Gym', start: '2026-12-14T07:00', end: '2026-12-14T08:00', rrule: { freq: 'WEEKLY', byday: ['MO', 'WE', 'FR'], until: '2027-03-01' } }));
  run(s, C.editSteps(s, occOn(s, '2026-12-16'), { start: '2026-12-16T09:00', end: '2026-12-16T10:00', title: 'Gym late' }, 'one', 5000));
  put(s, { a: 'exdate', id: 'mwf2', day: '2026-12-18', u: 5 });
  const text = C.toICS(s, { now: NOW });
  ok('no line over 75 bytes', text.split('\r\n').every((l) => Buffer.byteLength(l) <= 75), text.split('\r\n').filter((l) => Buffer.byteLength(l) > 75));
  ok('no character broken in half', !text.includes('�') && Buffer.from(text).toString().includes('🎛️'));
  ok('all-day: the end is the day after (3 days: 18, 19, 20)', /DTSTART;VALUE=DATE:20261218\r\nDTEND;VALUE=DATE:20261221/.test(text));
  ok('times go out as local times, no zone', /DTSTART:20261212T220000\r\n/.test(text) && !/TZID/.test(text));
  ok('one changed day goes out with its original time', /RECURRENCE-ID:20261216T070000/.test(text));
  const back = C.shape({});
  const r = C.fromICS(text, back, { now: NOW });
  run(back, r.steps);
  const norm = (x) => C.expand(x, '2026-12-01', '2027-03-15').map((o) => [o.ev.title, o.start, o.end, o.allDay, o.ev.location || '', o.ev.notes || '', o.ev.remind ?? null, o.ev.cal]);
  eq('out and back in: every event, time, text, emoji, comma and repeat the same', norm(back), norm(s));
  eq('found, nothing skipped, no warnings', [r.found, r.skipped, r.warnings], [4, 0, []]);
  eq('the same file again adds nothing', C.fromICS(text, back, { now: NOW }).added, 0);
  put(back, { a: 'edit', id: back.events.find((e) => e.title === 'Gym').id, u: Date.now(), set: { title: 'My gym' } });
  run(back, C.fromICS(text, back, { now: NOW }).steps);
  ok('importing again never undoes a change made here', back.events.some((e) => e.title === 'My gym'));
  const other = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Other//EN', 'BEGIN:VTIMEZONE', 'TZID:Europe/London', 'BEGIN:STANDARD', 'DTSTART:19701025T020000', 'END:STANDARD', 'END:VTIMEZONE',
    'BEGIN:VEVENT', 'UID:z1', 'DTSTART:20261220T030000Z', 'DTEND:20261220T040000Z', 'SUMMARY:Utc one', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:z2', 'DTSTART;TZID=Europe/London:20261220T200000', 'DURATION:PT90M', 'SUMMARY:London show', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:z3', 'DTSTART;TZID="Eastern Standard Time":20261220T200000', 'DTEND;TZID="Eastern Standard Time":20261220T210000', 'SUMMARY:Outlook one', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:z4', 'DTSTART;TZID=Nowhere/Town:20261220T200000', 'DTEND;TZID=Nowhere/Town:20261220T210000', 'SUMMARY:Odd zone', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:z5', 'DTSTART;VALUE=DATE:20261224', 'SUMMARY:Eve', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:z6', 'DTSTART;TZID=America/New_York:20260302T180000', 'DTEND;TZID=America/New_York:20260302T190000', 'RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20260324T035959Z', 'EXDATE;TZID=America/New_York:20260316T180000', 'SUMMARY:Class', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:z7', 'STATUS:CANCELLED', 'DTSTART:20261220T030000Z', 'SUMMARY:Gone', 'END:VEVENT',
    'this line makes no sense', 'BEGIN:VEVENT', 'SUMMARY:No date', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:z8', 'DTSTART:20261226T100000', 'DTEND:20261226T110000', 'SUMMARY:Long line that was', '  folded by another app', 'DESCRIPTION:a\\nb\\, c', 'END:VEVENT',
    'END:VCALENDAR'].join('\n'); // (plain \n line ends, as some apps write)
  const x = C.shape({});
  const R2 = C.fromICS(other, x, { now: NOW });
  run(x, R2.steps);
  const by = (t) => x.events.find((e) => e.title === t);
  eq('UTC time comes in as local (3:00Z = 10 PM the day before)', by('Utc one')?.start, '2026-12-19T22:00');
  eq('a London time comes in as local (8 PM there = 3 PM)', [by('London show')?.start, by('London show')?.end], ['2026-12-20T15:00', '2026-12-20T16:30']);
  eq('an Outlook zone name works', by('Outlook one')?.start, '2026-12-20T20:00');
  eq('an unknown zone: time kept, and said so', [by('Odd zone')?.start, R2.warnings.some((w) => /unknown time zone/.test(w))], ['2026-12-20T20:00', true]);
  eq('all-day without an end = one day', [by('Eve')?.allDay, by('Eve')?.start, by('Eve')?.end], [true, '2026-12-24', '2026-12-25']);
  eq('a zoned repeat with UNTIL and EXDATE', C.expand(x, '2026-03-01', '2026-04-01').filter((o) => o.ev.title === 'Class').map((o) => o.start), ['2026-03-02T18:00', '2026-03-09T18:00', '2026-03-23T18:00']);
  ok('cancelled and dateless events are left out', !by('Gone') && !by('No date'));
  ok('a folded line comes back whole', !!by('Long line that was folded by another app') && by('Long line that was folded by another app').notes === 'a\nb, c');
  ok('a line that makes no sense never stops the import', R2.added >= 7, R2);
  let crashed = null;
  for (const t of ['', 'BEGIN:VEVENT', 'x', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:99999999\r\nEND:VEVENT\r\nEND:VCALENDAR', null, undefined]) { try { C.fromICS(t, C.shape({}), { now: NOW }); } catch (e) { crashed = e.stack; } }
  ok('rubbish never crashes the import', !crashed, crashed);
}
// ---------- kept on disk (src/calendar.js, no Electron) ----------
{
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-cal-')), file = path.join(dir, 'sub', 'calendar.json');
  const said = [], told = [];
  const make = () => require('../src/calendar')({ file, broadcast: (ev, d) => told.push([ev, d.from]), notify: (o) => said.push(o), exportDir: () => path.join(dir, 'out') });
  let cal = make();
  eq('a new calendar starts empty with its categories', [cal.api.calGet().events.length, cal.api.calGet().cats.map((c) => c.id)], [0, ['personal', 'gigs', 'work', 'health']]);
  const soon = C.addMin(C.fromMs(Date.now()), 20);
  cal.api.calOps([{ a: 'add', u: Date.now(), ev: { id: 'disk1', title: 'Set at Echo', start: soon, end: C.addMin(soon, 60), remind: 30 } }]);
  ok('saved to its own file', fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).events.length === 1);
  eq('told the page', told, [['cal-changed', 'page']]);
  eq('a reminder shows once, and never again after a restart', [cal.check(), cal.check(), make().check()], [1, 0, 0]);
  ok('…with the event, and a click goes to it', said.length === 1 && said[0].title === 'Set at Echo' && /^in \d+ min · /.test(said[0].body) && said[0].view === 'notes' && said[0].item.startsWith('cal:disk1|'), said);
  cal = make();
  eq('kept after a restart', cal.api.calGet().events.map((e) => e.title), ['Set at Echo']);
  // the phone
  const p = cal.phone.phoneCal();
  eq('the phone gets the events', p.events.map((e) => e.title), ['Set at Echo']);
  ok('asking again with the same version sends nothing', cal.phone.phoneCal(p.rev).same === true);
  const r = cal.phone.phoneCalOps([{ a: 'edit', id: 'disk1', u: Date.now() + 10, set: { title: 'Set at Echo (late)' } }, { a: 'add', u: Date.now(), ev: { id: 'phone1', title: 'From the phone', start: '2030-01-01', allDay: true } }]);
  eq('phone changes land, the answer has them', r.events.map((e) => e.title).sort(), ['From the phone', 'Set at Echo (late)']);
  eq('…and the page hears about it', told[told.length - 1], ['cal-changed', 'phone']);
  cal.phone.phoneCalOps([{ a: 'edit', id: 'disk1', u: Date.now() + 864e7, set: { title: 'From the future' } }]);
  cal.api.calOps([{ a: 'edit', id: 'disk1', u: Date.now() + 120e3, set: { title: 'Laptop again' } }]);
  eq('a phone clock set wrong can not win forever', cal.api.calGet().events.find((e) => e.id === 'disk1').title, 'Laptop again');
  let refused = ''; try { cal.phone.phoneCalOps([{ a: 'rm', id: 'x', u: 1 }]); } catch (e) { refused = e.message; }
  ok('a step the calendar does not know is refused', /^bad /.test(refused), refused);
  // export, then import the same file: nothing doubled
  const ex = cal.api.calExport();
  ok('exported into the folder', fs.existsSync(path.join(dir, 'out', ex.name)) && ex.count === 2, ex);
  ok('a second export never replaces the first', cal.api.calExport().name !== ex.name);
  const im = cal.api.calImport(fs.readFileSync(path.join(dir, 'out', ex.name), 'utf8'));
  const n = cal.api.calGet().events.filter((e) => !e.deleted).length;
  ok('importing our own file twice: the second time adds nothing', cal.api.calImport(fs.readFileSync(path.join(dir, 'out', ex.name), 'utf8')).added === 0 && cal.api.calGet().events.filter((e) => !e.deleted).length === n, [im, n]);
  let nope = ''; try { cal.api.calImport('hello'); } catch (e) { nope = e.message; }
  ok('a file that is not a calendar is refused', /not a calendar/.test(nope));
  // a damaged file: set aside, the copy from before is opened
  fs.writeFileSync(file, '{ broken');
  const cal2 = make();
  ok('damaged file: kept aside, the copy before opens', cal2.api.calGet().events.length > 0 && fs.readdirSync(path.dirname(file)).some((x) => /damaged/.test(x)), fs.readdirSync(path.dirname(file)));
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`${pass} ok, ${fail} failed`);
process.exit(fail ? 1 : 0);
