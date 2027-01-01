// The phone's NOTES > CALENDAR on the real phone server with the real src/calendar.js, in a hidden 375x812 window: quick add,
// editor, month, swipe, repeats, laptop off and back. Throwaway files only:  npx electron scripts/test-phone-cal.js [pictures folder]
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const { Remote } = require('../src/remote');
const C = require('../renderer/cal-ops');
const shots = process.argv.slice(2).filter((a) => !a.startsWith('-') && !/test-phone-cal/.test(a))[0];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-pcal-'));
app.setPath('userData', path.join(tmp, 'profile'));
const PORT = 7793, KEY = 'k'.repeat(32), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let good = 0, bad = 0; const ok = (n, c, x = '') => { if (c) good++; else bad++; console.log(c ? 'ok   ' : 'FAIL ', n, c ? '' : (typeof x === 'string' ? x : JSON.stringify(x))); };
app.whenReady().then(async () => {
  let r, refuse = false; const socks = new Set();
  const cal = require('../src/calendar')({ file: path.join(tmp, 'calendar.json'), broadcast: (ev, d) => { try { r && r.broadcast && r.broadcast(ev, d); } catch {} }, notify() {}, exportDir: () => tmp });
  const mk = () => new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: { ...cal.phone, phoneCalOps: (o) => { if (refuse) throw new Error('bad change list'); return cal.phone.phoneCalOps(o); }, perf: async () => ({ cpu: 12, mem: { used: 8e9, total: 16e9, pct: 50 } }), getState: async () => ({}) } });
  const start = async () => { r = mk(); await r.start(PORT, KEY, '127.0.0.1'); r.server.on('connection', (s) => socks.add(s)); };
  const stop = () => { r.stop(); socks.forEach((s) => s.destroy()); socks.clear(); };
  const t = C.todayKey(), mon = C.weekStart(t), D = (n) => C.addDays(t, n), mk1 = (id, title, d, hm, min, c, location) => ({ a: 'add', u: Date.now() - 9e5, ev: { id, title, start: `${d}T${hm}`, end: C.addMin(`${d}T${hm}`, min), cal: c, location, remind: 30 } });
  cal.api.calOps([mk1('gig-0001', 'Gig at Echo', D(2), '22:00', 240, 'gigs', 'Echo'), mk1('dent-001', 'Dentist', D(1), '14:00', 60, 'health'), mk1('late-001', 'Late set', t, '23:30', 20, 'gigs', 'The Yard with a very long venue name indeed'),
    { ...mk1('gym-0001', 'Gym', mon, '18:00', 60, 'health'), ev: { ...mk1('gym-0001', 'Gym', mon, '18:00', 60, 'health').ev, rrule: { freq: 'WEEKLY', byday: ['MO', 'WE', 'FR'] } } },
    { a: 'add', u: Date.now() - 9e5, ev: { id: 'tour-001', title: 'Tour: north coast', start: D(3), end: D(6), allDay: true, cal: 'gigs' } }]);
  await start();
  const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  const errs = []; w.webContents.on('console-message', (e) => { const m = e.message || ''; if (e.level === 'error' && /Uncaught|SyntaxError|TypeError|ReferenceError/.test(m)) errs.push(m); });
  const js = (s) => w.webContents.executeJavaScript(`(async () => { ${s} })()`);
  const click = async (s) => { const v = await js(`const b = document.querySelector(${JSON.stringify(s)}); if (b) b.click(); return !!b`); if (!v) console.log('note  nothing at', s); await wait(250); return v; };
  const vis = (s) => js(`return !!document.querySelector(${JSON.stringify(s)})?.getClientRects().length`);
  const txt = (s) => js(`return document.querySelector(${JSON.stringify(s)})?.innerText || ''`);
  const set = async (n, v, ev = 'change') => { await js(`const i = document.querySelector('.pc-sheet [name=${n}]'); if (i.type === 'checkbox') i.checked = ${JSON.stringify(v)}; else i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('${ev}', { bubbles: true }))`); await wait(120); };
  const shot = async (n) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); w.webContents.invalidate(); await wait(500); fs.writeFileSync(path.join(shots, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
  const narrow = async () => { const v = { width: 375, height: 812 }; w.webContents.enableDeviceEmulation({ screenPosition: 'mobile', screenSize: v, viewSize: v, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 1, scale: 1 }); await wait(400); }; // (Windows makes the window itself a little wider)
  const load = async () => { await w.loadURL(`http://127.0.0.1:${PORT}/renderer/phone.html?mode=laptop#k=${KEY}`); await wait(3500); };
  const live = () => cal.api.calGet().events.filter((e) => !e.deleted);
  const quick = async (s) => { await js(`const i = document.getElementById('pc-q'); i.focus(); i.value = ${JSON.stringify(s)}; i.dispatchEvent(new Event('input'))`); await wait(150); const p = await txt('#pc-prev'); return p; };
  const open = (title) => js(`const b = [...document.querySelectorAll('.pc-ev')].find((x) => x.textContent.includes(${JSON.stringify(title)})); if (b) b.click(); await new Promise((r) => setTimeout(r, 250)); return !!b`);
  // every visible button in the calendar at least 44 px both ways, nothing wider than the phone
  const fits = () => js(`const bad = []; for (const b of document.querySelectorAll('#pc button, #pc-seg button, .pc-sheet button, .pc-undo button, .pc-sheet input, .pc-sheet select')) { const q = b.getBoundingClientRect(); if (!q.width || b.type === 'checkbox') continue; if (q.height < 43.5 || q.width < 43.5 || q.right > 375.5 || q.left < -0.5) bad.push([b.textContent.slice(0, 14) || b.name, Math.round(q.width), Math.round(q.height), Math.round(q.left), Math.round(q.right)]); } const m = document.querySelector('main'); if (m.scrollWidth > m.clientWidth) bad.push('wide page ' + m.scrollWidth); const s = document.querySelector('.pc-sb'); if (s && s.scrollWidth > s.clientWidth) bad.push('wide sheet'); return bad`);
  try {
    await load(); await narrow(); ok('the page is 375 px wide', (await js('return innerWidth')) === 375, await js('return innerWidth'));
    ok('laptop is seen', await js('return PhoneUI.up()'));
    ok('PhoneCal is there for HOME', await js(`return typeof PhoneCal.open === 'function' && typeof PhoneCal.peek === 'function'`));
    const pk = await js('return PhoneCal.peek()');
    ok('peek: today and tomorrow only, at most 3, with words', pk.length && pk.length <= 3 && pk.every((x) => /^(TODAY|TOMORROW)/.test(x.when) && typeof x.start === 'number' && typeof x.allDay === 'boolean') && !pk.some((x) => /Echo/.test(x.title)), pk);
    ok('no mention of the journal in what the phone gets', !/journal/i.test(JSON.stringify(cal.phone.phoneCal())));
    await js(`PhoneUI.show('notes')`); await wait(500);
    ok('NOTES opens on the notes, with the switch on top', await vis('#qn') && await vis('#pc-seg') && !(await vis('#pc')));
    await click('[data-pc="cal"]');
    ok('CALENDAR takes the whole page', await vis('#pc') && !(await vis('#qn')) && !(await vis('#n-list')));
    ok('agenda first: TODAY on top', /^TODAY/.test(await txt('.pc-day')), await txt('.pc-day'));
    ok('agenda: the gig with its times and place', await js(`const d = document.querySelector('[data-day="${D(2)}"]'); return !!d && /10 PM/.test(d.innerText) && /2 AM/.test(d.innerText) && /Echo/.test(d.innerText)`));
    ok('agenda fits 375 px, big enough to tap', !(await fits()).length, await fits()); await shot('1-agenda');

    // quick add
    let p = await quick('lunch with Mia tomorrow 1pm'); ok('quick add: live preview', /Lunch with Mia/i.test(p) && /1:00 PM/.test(p), p); await shot('2-quick-add');
    await click('[data-a="add"]'); await wait(700);
    ok('quick add reaches the laptop', live().some((e) => /lunch with mia/i.test(e.title) && e.start === `${D(1)}T13:00`), live().map((e) => e.title));
    ok('nothing left waiting', (await js(`return PhoneCal._.queue().length`)) === 0);
    await click('.pc-undo button'); await wait(700); ok('UNDO takes it back on the laptop too', !live().some((e) => /lunch with mia/i.test(e.title)));

    // editor
    ok('tap an event: the sheet opens', await open('Dentist') && await vis('.pc-sheet')); ok('editor fits, big enough to tap', !(await fits()).length, await fits()); await shot('3-editor');
    await set('title', 'Dentist, Dr Lee', 'input'); await set('sd', D(4)); await set('st', '09:30'); ok('end moves along with the start', (await js(`return document.querySelector('.pc-sheet [name=et]').value`)) === '10:30');
    await click('.pc-sheet [data-a="save"]'); await wait(700);
    let e = live().find((x) => x.id === 'dent-001'); ok('moved and renamed on the laptop', e.start === `${D(4)}T09:30` && e.end === `${D(4)}T10:30` && e.title === 'Dentist, Dr Lee', e);
    await open('Gig at Echo'); await set('title', 'Changed by mistake', 'input'); await js('history.back()'); await wait(400);
    ok('phone Back closes the sheet, nothing saved, still in CALENDAR', !(await vis('.pc-sheet')) && await vis('#pc') && live().some((x) => x.title === 'Gig at Echo')); ok('KEEP EDITING is offered', /KEEP EDITING/.test(await txt('.pc-undo')));
    await click('.pc-undo button'); ok('KEEP EDITING brings the typing back', (await js(`return document.querySelector('.pc-sheet [name=title]')?.value`)) === 'Changed by mistake'); await click('.pc-sheet [data-a="close"]');
    await wait(300);

    // month
    await click('.pc-top [data-v="month"]'); if (!(await js(`return !!document.querySelector('.pc-grid [data-d="${D(2)}"]')`))) await click('.pc-mh [data-m="1"]'); /* (the last days of a month: the test's events are on the next page) */ ok('month: 7 columns with dots', await js(`return getComputedStyle(document.querySelector('.pc-grid')).gridTemplateColumns.split(' ').length === 7 && document.querySelectorAll('.pc-grid u').length > 4`));
    await click(`.pc-grid [data-d="${D(2)}"]`); ok('tap a day: its events below', /Gig at Echo/.test(await txt('.pc-day')), await txt('.pc-day')); ok('month fits, big enough to tap', !(await fits()).length, await fits()); await shot('4-month');
    const swipe = (dx, dy) => js(`const g = document.querySelector('.pc-grid'), f = (x, y) => new Touch({ identifier: 1, target: g, clientX: x, clientY: y }); g.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [f(200, 300)], changedTouches: [f(200, 300)] })); g.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [f(200 + ${dx}, 300 + ${dy})], changedTouches: [f(200 + ${dx}, 300 + ${dy})] })); g.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [f(200 + ${dx}, 300 + ${dy})] })); await new Promise((r) => setTimeout(r, 500)); return [document.querySelector('.pc-mh b').textContent, PhoneUI.tab()]`);
    const m0 = await txt('.pc-mh b'), m1 = await swipe(-120, 10), m2 = await swipe(120, 5), m3 = await swipe(-60, 90);
    ok('swipe left = next month, right = back, up and down = nothing', m1[0] !== m0 && m2[0] === m0 && m3[0] === m0, [m0, m1, m2, m3]); ok('a month swipe never changes the tab', m1[1] === 'notes' && m2[1] === 'notes');

    // repeats
    await click(`.pc-grid [data-d="${D(0)}"]`); const gd = C.expand(cal.state(), t, C.addDays(t, 20)).filter((o) => o.ev.id === 'gym-0001').map((o) => o.rid);
    await js(`PhoneCal.open('${gd[1]}')`); await wait(400); ok('PhoneCal.open(day) shows that day', /Gym/.test(await txt('.pc-day')) && (await js(`return document.querySelector('.pc-grid .on').dataset.d`)) === gd[1]);
    await open('Gym'); await click('.pc-sheet [data-a="del"]'); ok('delete a repeat asks which ones', (await js(`return document.querySelectorAll('.pc-sheet [data-scope]').length`)) === 4); ok('the question fits', !(await fits()).length, await fits()); await shot('5-scope');
    await click('.pc-sheet [data-scope="one"]'); await wait(700); const left = C.expand(cal.state(), t, C.addDays(t, 20)).filter((o) => o.ev.id === 'gym-0001').map((o) => o.rid);
    ok('only that one is gone, on the laptop', left.length === gd.length - 1 && !left.includes(gd[1]), left);

    // a change on the laptop shows up here
    cal.api.calOps([mk1('lap-0001', 'Made on the laptop', D(1), '09:00', 30, 'work')]); await wait(1500);
    if (!(await js(`return PhoneCal._.state().events.some((e) => e.id === 'lap-0001')`))) { console.log('note  it did not come by itself, only after asking'); bad++; await js(`await PhoneCal._.pull()`); await wait(300); }
    ok('a change on the laptop comes over by itself', await js(`return PhoneCal._.state().events.some((e) => e.id === 'lap-0001')`));

    // the other mode of the phone page (ON PHONE) has NOTES too
    await js(`document.querySelector('.mode button:not(.on)')?.click()`); await wait(400); const md = await js('return PhoneUI.mode()'); await js(`PhoneUI.show('music'); PhoneCal.open()`); await wait(300);
    ok('PhoneCal.open() works in PHONE mode too', md === 'phone' && (await js('return PhoneUI.tab()')) === 'notes' && await vis('#pc'), md); await js(`document.querySelector('.mode button:not(.on)')?.click()`); await wait(400);

    // laptop off
    await js(`PhoneCal.open(); window.__ch = 0; addEventListener('hs-cal-changed', () => { window.__ch++; })`);
    stop(); for (let i = 0; i < 60 && await js('return PhoneUI.up()'); i++) await wait(1000);
    ok('phone sees the laptop is off', !(await js('return PhoneUI.up()')));
    await quick('soundcheck at The Yard tomorrow 5pm'); await click('[data-a="add"]'); await wait(300);
    ok('offline: added on the phone, HOME is told', /Soundcheck/i.test(await txt('#pc-body')) && (await js('return window.__ch')) > 0); ok('offline: says it waits for the laptop', /sent when the laptop is back/.test(await txt('#pc-wait')));
    ok('offline: peek works', (await js('return PhoneCal.peek()')).some((x) => /Soundcheck|Made on/i.test(x.title)));
    await open('Gig at Echo'); await set('location', 'Echo, main room', 'input'); await click('.pc-sheet [data-a="save"]'); await wait(300); await shot('6-offline');
    ok('offline: the laptop has none of it yet', !live().some((x) => /soundcheck/i.test(x.title)) && live().find((x) => x.id === 'gig-0001').location === 'Echo');
    cal.api.calOps([{ a: 'edit', id: 'late-001', u: Date.now(), set: { title: 'Late set (moved)' } }]); // (changed on the laptop meanwhile)
    let reloaded = true; try { await load(); } catch { reloaded = false; } // (no saved app in this plain-http test window: only the saved copy is checked)
    if (!reloaded) console.log('note  the app itself is not saved over plain http here; the waiting changes are checked after the reload below');
    await start(); await load(); for (let i = 0; i < 20 && !(await js('return PhoneUI.up()').catch(() => false)); i++) await wait(500);
    for (let i = 0; i < 20 && !live().some((x) => /soundcheck/i.test(x.title)); i++) await wait(500);
    ok('back: both phone changes reach the laptop, also after closing the app', live().filter((x) => /soundcheck/i.test(x.title)).length === 1 && live().find((x) => x.id === 'gig-0001').location === 'Echo, main room');
    await wait(500); ok('back: the laptop\'s own change reaches the phone', await js(`return PhoneCal._.state().events.find((e) => e.id === 'late-001').title === 'Late set (moved)'`)); ok('back: nothing left waiting', (await js(`return PhoneCal._.queue().length`)) === 0);

    // a change the laptop will not take is dropped, the next ones still go
    refuse = true; await js(`PhoneCal.open()`); await quick('never lands friday 3pm'); await click('[data-a="add"]'); await wait(900); refuse = false;
    ok('a refused change does not block the line', (await js(`return PhoneCal._.queue().length`)) === 0 && !(await js(`await PhoneCal._.pull(); return PhoneCal._.state().events.some((e) => /never lands/i.test(e.title))`)));
    // back to the notes, and FORGET
    await click('[data-pc="notes"]'); ok('NOTES is back as it was', await vis('#qn') && !(await vis('#pc')));
    await js(`PhoneBox.wipe()`); await wait(300); ok('FORGET clears the calendar from the phone', !(await js(`return localStorage.getItem('hs-m-cal')`)) && (await js('return PhoneCal.peek().length')) === 0);
    ok('no page errors', !errs.length, errs);
  } catch (e) { bad++; console.log('FAIL  stopped:', e && e.stack || e); }
  console.log(`${good} ok, ${bad} failed`);
  try { stop(); } catch {}
  app.exit(bad ? 1 : 0);
});
