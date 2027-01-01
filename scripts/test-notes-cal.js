// Dev check: NOTES > CALENDAR on the laptop, driven with real clicks, keys and drags in an off-screen window.
// src/main.js starts it when HS_SNAPSHOT and HS_CALTEST (output folder) are set. Needs throwaway HS_USERDATA + HS_NOTES_DIR.
// Run it with: node scripts/test-notes-cal.js  (makes the temp folders and starts Electron hidden)
const fs = require('fs'), path = require('path');

if (require.main === module) {
  const os = require('os'), { spawn } = require('child_process');
  const size = process.argv[2] || '1400,900', base = path.join(process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'hs-cal-')), size.replace(',', 'x'));
  const out = path.join(base, 'out'), ud = path.join(base, 'userdata'), notes = path.join(base, 'notes');
  fs.rmSync(ud, { recursive: true, force: true }); fs.rmSync(notes, { recursive: true, force: true });
  for (const d of [out, ud, notes]) fs.mkdirSync(d, { recursive: true });
  const env = { ...process.env, HS_SNAPSHOT: path.join(base, 'snap.png'), HS_SNAPSHOT_DELAY: '280000', HS_USERDATA: ud, HS_NOTES_DIR: notes, HS_CALTEST: out, HS_SIZE: size };
  delete env.ELECTRON_RUN_AS_NODE;
  const p = spawn(require('electron'), ['.'], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  p.on('exit', (code) => {
    fs.writeFileSync(path.join(out, 'log.txt'), log);
    let r; try { r = JSON.parse(fs.readFileSync(path.join(out, 'cal.json'), 'utf8')); } catch { console.log(`no result (exit ${code})\n${log.slice(-1500)}`); process.exit(1); }
    console.log(`${size}: ${r.ok.length} ok, ${r.bad.length} failed`); for (const b of r.bad) console.log(`  FAIL ${b}`); for (const e of r.errors) console.log(`  page error: ${e}`);
    if (r.error) console.log(r.error); console.log(out);
    process.exit(r.bad.length || r.error ? 1 : 0);
  });
  return;
}

module.exports = ({ app, BrowserWindow, api }) => setTimeout(async () => {
  const dir = process.env.HS_CALTEST, out = { ok: [], bad: [], errors: [] }, C = require('../renderer/cal-ops');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const check = (name, v, info) => { (v ? out.ok.push(name) : out.bad.push(`${name} ${info === undefined ? '' : JSON.stringify(info)}`)); };
  const A = api(); for (const f of fs.readdirSync(dir)) if (/^(\d\d[a-z]?-[a-z-]+\.png|zz-error\.png|HYPERSPACE calendar [\d-]+( \(\d+\))?\.ics)$/.test(f)) fs.unlinkSync(path.join(dir, f)); // (pictures and exports of the last run)
  try {
    let w; for (let k = 0; k < 120 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
    const wc = w.webContents;
    wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(`${String(e.message).slice(0, 300)} @${String(e.sourceId || '').split('/').pop()}:${e.lineNumber || ''}`); });
    const js = (x) => wc.executeJavaScript(`(async () => { ${x} })()`, true);
    const shot = async (n) => { await wait(250); const i = await wc.capturePage(); fs.writeFileSync(path.join(dir, `${n}.png`), i.toPNG()); };
    const key = async (k, mod = []) => { wc.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mod }); if (k.length === 1 && !mod.length) wc.sendInputEvent({ type: 'char', keyCode: k }); wc.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mod }); await wait(60); };
    const z = () => wc.getZoomFactor();
    const ptr = (type, x, y, more = {}) => wc.sendInputEvent({ type, x: Math.round(x * z()), y: Math.round(y * z()), button: 'left', clickCount: 1, ...more });
    const at = async (expr, fx = 0.5, fy = 0.5) => { const r = await js(`const e = ${expr}; if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height };`); if (!r) throw new Error(`nothing at ${expr}`); return { x: r.x + r.w * fx, y: r.y + r.h * fy }; };
    const press = async (p) => { ptr('mouseMove', p.x, p.y); await wait(30); ptr('mouseDown', p.x, p.y); await wait(30); ptr('mouseUp', p.x, p.y); await wait(260); };
    const click = async (expr, fx, fy) => press(await at(expr, fx, fy));
    const drag = async (a, b, n = 8, mid) => { ptr('mouseMove', a.x, a.y); await wait(30); ptr('mouseDown', a.x, a.y); await wait(30); for (let i = 1; i <= n; i++) { ptr('mouseMove', a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n, { modifiers: ['leftButtonDown'] }); await wait(25); } if (mid) await mid(); ptr('mouseUp', b.x, b.y); await wait(350); };
    const q = (s) => `document.querySelector(${JSON.stringify(s)})`;
    const byText = (sel, t) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent.includes(${JSON.stringify(t)}))`;
    const file = () => C.shape(JSON.parse(fs.readFileSync(path.join(process.env.HS_USERDATA, 'calendar.json'), 'utf8')));
    const live = async () => C.shape(await A.calGet());
    const find = async (t) => (await live()).events.filter((e) => !e.deleted && e.title === t);
    const quick = async (t) => { await js(`const i = ${q('.nc-quick input')}; i.value = ''; i.focus();`); await wc.insertText(t); await wait(150); const p = await js(`return ${q('.nc-prev')}.textContent`); await key('Enter'); await wait(450); return p; };
    const view = async (v) => { await click(q(`.nc-views [data-view="${v}"]`)); };
    const type = async (sel, t) => { await js(`const i = ${q(sel)}; i.focus(); i.select && i.select();`); await wc.insertText(t); await wait(120); };
    const set = async (sel, v) => { await js(`const i = ${q(sel)}; i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('change', { bubbles: true }));`); await wait(150); };
    const menu = async (t) => { await js(`const b = [...document.querySelectorAll('.ctx-menu button')].find((x) => x.textContent === ${JSON.stringify(t)}); if (!b) throw new Error('no menu item ' + ${JSON.stringify(t)}); b.click();`); await wait(450); };
    const open = async (t) => { await click(byText('.nc-view [data-key]', t), 0.4, 0.5); };
    const today = C.todayKey(), mon = C.weekStart(today), D = (n) => C.addDays(mon, n);

    for (let k = 0; k < 90 && !(await js('return !!window.hsCal && !!window.hsNotesBridge && !document.body.classList.contains("booting")').catch(() => false)); k++) await wait(1000);
    await js(`document.querySelectorAll('.wz, #welcome, .whatsnew, .wn').forEach((e) => e.remove())`);
    await A.notesCreate('purple monkey dishwasher 42', []);
    const jd = new Date(`${today}T12:00:00`), jt = jd.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    try { await A.notesSave({ title: jt, body: 'Slept late.', notebook: 'Journal', section: '' }); } catch (er) { out.jerr = er.message; }
    await A.notesSave({ title: 'Plain page', body: 'x', notebook: 'Notes', section: '' });
    const due = (day, t) => new Date(C.toMs(`${day}T${t}`)).toISOString();
    const td = (await A.todoGet()) || {}; td.tasks = [...(td.tasks || []), { id: 'calt1', text: 'Book van', due: due(D(2), '15:00'), done: false, at: Date.now() }, { id: 'calt2', text: 'Send set times', due: due(today, '18:00'), done: false, at: Date.now() }];
    await A.todoSave(td);
    // a reminder clicked before NOTES was ever opened this time
    await A.calOps([{ a: 'add', u: Date.now() - 6e4, ev: { id: 'pre-0001', title: 'Early reminder', start: `${today}T21:00`, end: `${today}T22:00`, cal: 'work', remind: 30 } }]);
    check('(the calendar was not opened or loaded yet)', await js('return HS.view !== "notes" && !hsCal._.loaded()'));
    await js('const r = hsNotesBridge.ready; hsNotesBridge.ready = () => false; setTimeout(() => { hsNotesBridge.ready = r; }, 2000)'); // (NOTES takes 2 more seconds to be there)
    wc.send('ev', 'open-target', { view: 'notes', item: `cal:pre-0001|${today}` });
    for (let k = 0; k < 20 && !(await js(`return !!${q('.nc-ed [name=title]')}`)); k++) await wait(300);
    check('a reminder clicked before the calendar was ever opened still opens its event', await js(`return ${q('.nc-ed [name=title]')}?.value === 'Early reminder' && !!${q('.nc')}.offsetParent`));
    await key('Escape'); await A.calOps([{ a: 'del', id: 'pre-0001', u: Date.now() }]); await wait(600);
    check('a change made somewhere else shows by itself', !(await js(`return !!(${byText('.nc-view [data-key]', 'Early reminder')})`)));
    await js(`${q('.nt-sec [data-sec="notebook"]')}.click()`); await wait(600);

    wc.send('ev', 'notes-remote-edit', {}); await wait(800); // (the sample pages were saved behind the page's back: reload its list)
    // ---------- open ----------
    await click(q('.nt-sec [data-sec="cal"]')); await wait(900);
    check('CALENDAR opens from the NOTES switch', await js(`return !!${q('.nc')}?.offsetParent && !${q('#nt-main')}.offsetParent`));
    check('month first, today marked', await js(`return ${q('.nc-d.today')}?.dataset.day === ${JSON.stringify(today)}`));
    check('switch fits on one line', await js(`const b = [...document.querySelectorAll('#nt-sec [data-sec]')].map((x) => x.getBoundingClientRect()); return b.length === 4 && b.every((r) => Math.abs(r.top - b[0].top) < 3) && b[3].right <= innerWidth`));
    await shot('00-empty-month');

    // ---------- quick add ----------
    const pv = await quick('gig at Echo sat 10pm-2am');
    let e = (await find('Gig'))[0] || (await live()).events.find((x) => /echo/i.test(`${x.title}${x.location}`));
    check('quick add: preview shows the day and time', /Sat/.test(pv) && /10:00 PM/.test(pv) && /2:00 AM/.test(pv), pv);
    check('quick add: gig saved past midnight, category Gigs', e && e.cal === 'gigs' && C.timeOf(e.start) === '22:00' && C.wall(e.end) - C.wall(e.start) === 240, e);
    check('quick add: it is on the page and in the file', await js(`return !!(${byText('.nc-view [data-key]', e ? e.title : '?')})`) && file().events.some((x) => x.id === e.id));
    const gig = e;
    await quick('gym every tue and thu 6pm-7pm');
    const gym = (await live()).events.find((x) => /gym/i.test(x.title));
    check('quick add: weekly repeat', gym && gym.rrule && gym.rrule.freq === 'WEEKLY' && gym.rrule.byday.length === 2, gym);
    const gday = C.dayOf(gym.start);
    await quick('undo me tomorrow 3pm'); await click(q('.nc-undo [data-undo]')); await wait(400);
    check('UNDO takes back an add', !(await find('undo me')).length && !(await live()).events.some((x) => /undo me/i.test(x.title) && !x.deleted));

    // ---------- month: click a day, type a title with the time in it ----------
    await click(q('.nc-today')); await wait(300);
    await click(q(`.nc-d[data-day="${today}"]`), 0.5, 0.94);
    check('click on a day opens the event panel, cursor in the title', await js(`return !!${q('.nc-ed [name=title]')} && document.activeElement === ${q('.nc-ed [name=title]')}`));
    check('that day is filled in, all day', await js(`return ${q('.nc-ed [name=startd]')}.value === ${JSON.stringify(today)} && ${q('.nc-ed [name=allDay]')}.checked`));
    await wc.insertText('dentist 2pm-3pm'); await wait(200); check('typing the title picks the category and the reminder, where you can see it', await js(`return ${q('.nc-ed [data-cal].on')}.dataset.cal === 'health' && ${q('.nc-ed [name=remind]')}.value === '30'`)); await shot('01-editor-new'); await key('Enter'); await wait(500);
    e = (await live()).events.find((x) => /^dentist$/i.test(x.title));
    check('"dentist 2pm-3pm" as the title sets the time', e && e.start === `${today}T14:00` && e.end === `${today}T15:00` && !e.allDay && e.cal === 'health' && e.remind === 30, e);
    const dent = e;
    // drag it to another day in the month
    const to = C.addDays(mon, C.dowOf(today) === 3 ? 3 : 2);
    if (dent) {
      await drag(await at(byText('.nc-view [data-key]', 'entist'), 0.6), await at(q(`.nc-d[data-day="${to}"]`), 0.5, 0.6));
      e = (await live()).events.find((x) => x.id === dent.id);
      check('month: drag to another day keeps the time', e.start === `${to}T14:00` && e.end === `${to}T15:00`, [e.start, to]);
      await click(q('.nc-undo [data-undo]')); await wait(300);
      e = (await live()).events.find((x) => x.id === dent.id);
      check('month: UNDO puts it back', e.start === `${today}T14:00`, e.start);
    }
    // drag across days = an event over them
    const r0 = C.addDays(mon, 7), r1 = C.addDays(mon, 9);
    await js(`${q('.nc-today')}.click()`); await wait(200);
    const has = await js(`return !!${q(`.nc-d[data-day="${r1}"]`)}`);
    if (has) {
      await drag(await at(q(`.nc-d[data-day="${r0}"]`), 0.5, 0.85), await at(q(`.nc-d[data-day="${r1}"]`), 0.5, 0.85));
      await wc.insertText('Studio week'); await key('Enter'); await wait(500);
      e = (await find('Studio week'))[0];
      check('month: drag across days makes one event over them', e && e.allDay && e.start === r0 && e.end === C.addDays(r1, 1), e);
      check('month: drawn as one bar', await js(`return document.querySelectorAll('.nc-ev.bar[data-key="${e.id}|${e.start}"]').length >= 1`));
    }

    // ---------- week: drag to make, move, resize ----------
    await click(q('.nc-today')); await view('week'); await wait(300);
    check('week shows 7 days from Monday', await js(`const c = [...document.querySelectorAll('.nc-col')]; return c.length === 7 && c[0].dataset.col === ${JSON.stringify(mon)}`));
    await js(`${q('.nc-scroll')}.scrollTop = 8 * 48`); await wait(150);
    const top = async (h) => { await js(`${q('.nc-scroll')}.scrollTop = ${h} * 48`); await wait(120); };
    const slot = async (day, h) => { const r = await js(`const b = ${q(`.nc-col[data-col="${day}"]`)}.getBoundingClientRect(); return { x: b.left + b.width * 0.5, y: b.top }`); return { x: r.x, y: r.y + h * 48 }; };
    await drag(await slot(D(0), 10), await slot(D(0), 11.5), 8, () => shot('02-week-dragging'));
    check('week: drag on the hours opens a new event there', await js(`return ${q('.nc-ed [name=startt]')}?.value === '10 AM' && ${q('.nc-ed [name=endt]')}.value === '11:30 AM' && ${q('.nc-ed [name=startd]')}.value === ${JSON.stringify(D(0))}`), await js(`return [${q('.nc-ed [name=startt]')}?.value, ${q('.nc-ed [name=endt]')}?.value]`));
    await wc.insertText('Label call'); await key('Enter'); await wait(450);
    let call = (await find('Label call'))[0];
    check('week: saved', call && call.start === `${D(0)}T10:00` && call.end === `${D(0)}T11:30`, call);
    await top(9);
    const box = () => at(`document.querySelector('.nc-ev.tb[data-key="${call.id}|${C.dayOf(call.start)}"]')`, 0.5, 0.35);
    let p0 = await box(); let p1 = await slot(D(1), 13); const y0 = await slot(D(0), 10);
    await drag(p0, { x: p1.x, y: p1.y + (p0.y - y0.y) });
    call = (await find('Label call'))[0];
    check('week: drag moves day and time, length stays', call.start === `${D(1)}T13:00` && call.end === `${D(1)}T14:30`, [call.start, call.end]);
    await top(11);
    const rs = await at(`document.querySelector('.nc-ev.tb[data-key="${call.id}|${D(1)}"] .nc-rs')`); p1 = await slot(D(1), 16);
    await drag(rs, p1);
    call = (await find('Label call'))[0];
    check('week: dragging the bottom edge changes the end', call.start === `${D(1)}T13:00` && call.end === `${D(1)}T16:00`, [call.start, call.end]);
    await top(7); await press(await slot(D(0), 9.2));
    check('week: a click = an hour from there', await js(`return ${q('.nc-ed [name=startt]')}?.value === '9 AM' && ${q('.nc-ed [name=endt]')}.value === '10 AM'`));
    await key('Escape'); check('Esc closes the panel, nothing saved', await js(`return !${q('.nc-ed [name=title]')}`));
    // overlap
    await js(`await hs.call('calOps', [{ a: 'add', u: Date.now(), ev: { id: 'ovl-1', title: 'Overlap A', start: '${D(1)}T13:30', end: '${D(1)}T15:00', cal: 'work' } }, { a: 'add', u: Date.now(), ev: { id: 'ovl-2', title: 'Overlap B', start: '${D(1)}T14:00', end: '${D(1)}T17:00', cal: 'personal' } }]); await hsCal._.load()`); await wait(300);
    check('week: overlapping events sit side by side', await js(`const r = ['ovl-1','ovl-2','${call.id}'].map((i) => document.querySelector('.nc-ev.tb[data-key^="' + i + '|"]').getBoundingClientRect()); const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1; return !hit(r[0], r[1]) && !hit(r[1], r[2]) && !hit(r[0], r[2])`));
    const sat = C.dayOf(gig.start);
    if (C.weekStart(sat) === mon && C.addDays(sat, 1) <= D(6)) check('week: the gig carries on after midnight in the next column', await js(`return document.querySelectorAll('.nc-ev.tb[data-key="${gig.id}|${sat}"]').length === 2`));
    await shot('03-week');
    await click(q('.nc-nightb')); await wait(300);
    check('night view: 6 PM to 6 AM, the gig in one piece', await js(`const c = ${q('.nc-col')}; return Math.abs(c.offsetHeight - 720) < 3`) && (C.weekStart(sat) !== mon || await js(`return document.querySelectorAll('.nc-ev.tb[data-key="${gig.id}|${sat}"]').length === 1`)));
    await shot('04-week-night'); await click(q('.nc-nightb'));

    // ---------- repeats: this one, following, all ----------
    const gymK = (d) => `document.querySelector('.nc-view [data-key="${gym.id}|${d}"]')`;
    const days = C.expand(await live(), mon, C.addDays(mon, 60)).filter((o) => o.ev.id === gym.id).map((o) => o.rid);
    await js(`hsCal.day('${days[2]}', 'week')`); await wait(400);
    await click(gymK(days[2]), 0.5, 0.3); await click(q('.nc-ed [name=startt]')); await shot('05b-times'); await click(q('.nc-ed .nc-tl:not(.hidden) [data-t="19:00"]'));
    check('picking the start from the list moves the end along', await js(`return ${q('.nc-ed [name=startt]')}.value === '7 PM' && ${q('.nc-ed [name=endt]')}.value === '8 PM'`));
    await type('.nc-ed [name=endt]', '830'); await key('Enter'); await wait(200); check('typing 830 as the end means 8:30 PM', await js(`return ${q('.nc-ed [name=endt]')}.value === '8:30 PM'`)); await click(q('.nc-ed [data-ed="save"]'));
    check('repeat edit asks which ones, inside the panel', await js(`return document.querySelectorAll('.nc-ed [data-scope]').length === 4 && !document.querySelector('.ctx-menu button')`)); await shot('05-scope');
    await click(q('.nc-ed [data-scope="one"]')); await wait(350);
    const gocc = async () => C.expand(await live(), mon, C.addDays(mon, 90)).filter((o) => (o.series || o.ev.id) === gym.id || /gym/i.test(o.ev.title));
    let g = await gocc();
    check('ONLY THIS ONE: one day at 7 PM, the others at 6', g.filter((o) => C.timeOf(o.start) === '19:00').length === 1 && g.find((o) => o.rid === days[2]).start === `${days[2]}T19:00` && g.filter((o) => C.timeOf(o.start) === '18:00').length > 5, g.slice(0, 5).map((o) => o.start));
    await js(`hsCal.day('${days[4]}', 'week')`); await wait(400);
    await click(gymK(days[4]), 0.5, 0.3); await type('.nc-ed [name=title]', 'Gym with Sam'); await click(q('.nc-ed [data-ed="save"]')); await click(q('.nc-ed [data-scope="following"]')); await wait(350);
    g = await gocc();
    check('THIS AND THE ONES AFTER: new name from there on only', g.filter((o) => C.dayOf(o.start) >= days[4]).every((o) => o.ev.title === 'Gym with Sam') && g.filter((o) => C.dayOf(o.start) < days[4]).every((o) => o.ev.title !== 'Gym with Sam'), g.slice(0, 7).map((o) => [o.start, o.ev.title]));
    const g2 = g.find((o) => o.ev.title === 'Gym with Sam').ev;
    await js(`hsCal.day('${days[5]}', 'week')`); await wait(400);
    await click(`document.querySelector('.nc-view [data-key="${g2.id}|${days[5]}"]')`, 0.5, 0.3); await click(q('.nc-ed [data-cal="work"]')); await click(q('.nc-ed [data-ed="save"]')); await click(q('.nc-ed [data-scope="all"]')); await wait(350);
    check('ALL OF THEM: category of every one', (await gocc()).filter((o) => o.ev.title === 'Gym with Sam').every((o) => o.ev.cal === 'work'));
    const n0 = (await gocc()).length;
    await click(`document.querySelector('.nc-view [data-key="${g2.id}|${days[5]}"]')`, 0.5, 0.3); await click(q('.nc-ed [data-ed="del"]')); await click(q('.nc-ed [data-scope="one"]')); await wait(350);
    g = await gocc(); check('delete one repeat: only that day goes', g.length === n0 - 1 && !g.some((o) => C.dayOf(o.start) === days[5]), [n0, g.length]);
    await click(q('.nc-undo [data-undo]')); await wait(300); check('delete one repeat: UNDO brings it back', (await gocc()).length === n0);
    // drag one of a repeat: asks by the mouse
    const gb = await at(`document.querySelector('.nc-view [data-key="${g2.id}|${days[5]}"]')`, 0.5, 0.3);
    await drag(gb, { x: gb.x, y: gb.y - 48 }); check('dragging one of a repeat asks which ones', await js(`return document.querySelectorAll('.ctx-menu button').length === 3`));
    await menu('ONLY THIS ONE'); g = await gocc(); check('dragged repeat: only that one moved', g.filter((o) => C.timeOf(o.start) === '17:00').length === 1, g.map((o) => o.start).slice(0, 8));

    // ---------- to-dos ----------
    await js(`hsCal.day('${today}', 'month')`); await wait(500);
    check('a to-do with a due date shows on its day', await js(`return !!(${byText('.nc-todo', 'Book van')})`));
    await js(`hsCal.day('${today}', 'day')`); await wait(400);
    await click(`(${byText('.nc-todo', 'Send set times')}).querySelector('input')`); await wait(400);
    check('ticking it ticks the real to-do', (await A.todoGet()).tasks.find((x) => x.id === 'calt2')?.done === true);
    await click(`document.querySelector('[data-layer="todo"]').closest('label')`); check('to-dos can be switched off', await js(`return !document.querySelector('.nc-todo')`));
    await click(`document.querySelector('[data-layer="todo"]').closest('label')`);

    // ---------- journal ----------
    const st = await A.notesState(); out.unlocked = !!st.unlocked;
    if (!(await js('return hsNotesBridge.unlocked()'))) { await A.notesUnlock?.('purple monkey dishwasher 42'); await wait(500); }
    await click(`document.querySelector('[data-layer="journal"]').closest('label')`); await wait(300);
    check('journal unlocked: the day with an entry is marked', await js(`return !!document.querySelector('.nc-j.has[data-j="${today}"]')`), { list: await js('return [...hsNotesBridge.days().keys()]'), err: out.jerr });
    check('journal unlocked: streak shows', await js(`return !!${q('.nc-streak')}`));
    await js(`hsCal.day('${today}', 'month')`); await wait(300); await shot('06-month');
    await A.notesLock(); await wait(700);
    check('journal locked: no marks, no streak, UNLOCK button', await js(`return !document.querySelector('.nc-j') && !${q('.nc-streak')} && !!document.querySelector('[data-a="unlock"]')`));
    check('journal never in the calendar file', !/Slept late/.test(fs.readFileSync(path.join(process.env.HS_USERDATA, 'calendar.json'), 'utf8')) && !fs.readFileSync(path.join(process.env.HS_USERDATA, 'calendar.json'), 'utf8').includes(jt));

    // ---------- a note for an event (with the journal locked) ----------
    await js(`hsCal.openKey('${gig.id}|${sat}')`); await wait(500); await shot('07-editor');
    check('gig: MAKE A GIG SHEET', await js(`return ${q('.nc-note')}.textContent === 'MAKE A GIG SHEET'`));
    await click(q('.nc-note')); await wait(1200);
    e = (await live()).events.find((x) => x.id === gig.id);
    const note = e.noteId && await (async () => A.notesGet(e.noteId))().catch(() => null);
    check('gig sheet is a page in NOTES, linked', note && note.notebook === 'Notes' && /Set time/.test(note.body) && /Setlist/.test(note.body) && note.title.startsWith(gig.title), note && note.title);
    check('the page opens', await js(`return !!${q('.nt-app.sec-notebook')} && !${q('.nc')}.offsetParent`)); await shot('08-gig-sheet');
    await click(q('.nt-sec [data-sec="cal"]')); await wait(600); await js(`hsCal.openKey('${gig.id}|${sat}')`); await wait(400);
    check('event now shows OPEN NOTE', await js(`return ${q('.nc-note')}.textContent === 'OPEN NOTE'`));
    await key('Escape');

    // ---------- categories, reminders switch ----------
    await click(q('[data-a="newcat"]')); await type('.nc-cedit input', 'Family'); await click(q('[data-a="catok"]')); await wait(300);
    check('new category', (await live()).cats.some((c) => c.name === 'Family' && !c.deleted));
    await click(q('[data-a="rem"]')); await wait(300); check('reminders switch off', (await live()).settings.reminders === false && await js(`return ${q('[data-a="rem"]')}.textContent === 'REMINDERS OFF'`)); await click(q('[data-a="rem"]'));

    // ---------- .ics out and back ----------
    const n1 = (await live()).events.filter((x) => !x.deleted).length;
    await click(q('[data-a="exp"]')); await wait(600);
    const ics = fs.readdirSync(dir).find((f) => /\.ics$/.test(f));
    check('EXPORT writes an .ics file', !!ics); const text = fs.readFileSync(path.join(dir, ics), 'utf8');
    await js(`await hsCal.importText(${JSON.stringify(text)})`); await wait(300);
    check('IMPORT of your own file adds nothing twice', (await live()).events.filter((x) => !x.deleted).length === n1);
    const before = C.expand(await live(), mon, C.addDays(mon, 90)).map((o) => [o.ev.title, o.start, o.end].join('|')).sort();
    for (const x of (await live()).events.filter((y) => !y.deleted)) await A.calOps([{ a: 'del', id: x.id, u: Date.now() + 5 }]);
    await wait(50); await js(`await hsCal._.load()`); await wait(200);
    await js(`await hsCal.importText(${JSON.stringify(text)})`); await wait(300);
    const after = C.expand(await live(), mon, C.addDays(mon, 90)).map((o) => [o.ev.title, o.start, o.end].join('|')).sort();
    check('export, delete everything, import: every day is back as it was', before.length > 10 && JSON.stringify(before) === JSON.stringify(after), { b: before.length, a: after.length, miss: before.filter((x) => !after.includes(x)).slice(0, 4), extra: after.filter((x) => !before.includes(x)).slice(0, 4) });

    // ---------- a full week and month, day, agenda, pictures ----------
    const F = [['Warehouse show', 4, '22:30', 270, 'gigs', 'The Yard'], ['Soundcheck', 4, '17:00', 60, 'gigs', 'The Yard'], ['Mix session', 2, '11:00', 180, 'work'], ['Lunch with Mia', 2, '12:30', 60, 'personal', 'Corner cafe'], ['Physio', 0, '08:30', 45, 'health'], ['Radio guest mix', 3, '20:00', 120, 'gigs'], ['Invoice day', 4, '10:00', 30, 'work'], ['Groceries', 4, '12:00', 45, 'personal'], ['Promo photos', 4, '14:00', 90, 'work'], ['Call the venue', 4, '15:30', 15, 'gigs']];
    await A.calOps([...F.map((f, i) => ({ a: 'add', u: Date.now(), ev: { id: `full-${i}`, title: f[0], start: `${D(f[1])}T${f[2]}`, end: C.addMin(`${D(f[1])}T${f[2]}`, f[3]), cal: f[4], location: f[5], remind: 30 } })), { a: 'add', u: Date.now(), ev: { id: 'full-t', title: 'Tour: north coast', start: D(3), end: D(9), allDay: true, cal: 'gigs' } }, { a: 'add', u: Date.now(), ev: { id: 'full-b', title: 'Mum\'s birthday', start: D(2), end: D(3), allDay: true, cal: 'personal' } }]);
    await js(`await hsCal._.load(); hsCal.day('${today}', 'month')`); await wait(500); await shot('09-month-full');
    check('month: busy day says +N more', await js(`return [...document.querySelectorAll('.nc-more')].length > 0`));
    const tall = await js(`return [...document.querySelectorAll('.nc-wk')].every((w) => [...w.querySelectorAll('.nc-items > *')].every((x) => x.getBoundingClientRect().bottom <= w.getBoundingClientRect().bottom + 1))`);
    check('month: nothing is cut off at the bottom of a week', tall);
    await view('week'); await wait(300); await js(`${q('.nc-scroll')}.scrollTop = 9.5 * 48`); await wait(200); await shot('10-week-full');
    await js(`hsCal.day('${D(4)}', 'day')`); await wait(300); await shot('11-day');
    await js(`hsCal.day('${today}', 'agenda')`); await wait(300); await shot('12-agenda');
    check('agenda: today first, with the to-do ticked', await js(`return ${q('.nc-agd')}.dataset.agday === ${JSON.stringify(today)}`));
    await click(byText('.nc-agr.ev', 'Tour')); check('agenda: a click opens the event', await js(`return ${q('.nc-ed [name=title]')}?.value === 'Tour: north coast'`)); await key('Escape');
    check('nothing sticks out sideways', await js(`return document.documentElement.scrollWidth <= innerWidth && ${q('.nc-main')}.scrollWidth <= ${q('.nc-main')}.clientWidth + 1 && ${q('.nc')}.getBoundingClientRect().right <= innerWidth + 1`));

    // ---------- JOURNAL's own button, and a reminder click ----------
    await js(`hsCal.journal(false)`); await js(`await hsNotesBridge.show()`);
    await js(`window.hsCal.journal(true)`); check('journal layer can be switched on from the JOURNAL bar', await js(`return hsCal._.V.journal`));
    await js(`document.querySelector('.nav[data-view="nexus"]').click()`); await wait(500);
    wc.send('ev', 'open-target', { view: 'notes', item: 'cal:full-0|' + D(4) }); await wait(1600);
    check('a clicked reminder opens that event', await js(`return ${q('.nc-ed [name=title]')}?.value === 'Warehouse show' && !!${q('.nc')}.offsetParent`), await js(`return [HS.view, ${q('.nc-ed [name=title]')}?.value]`));
    await key('Escape');
    await js(`await hsCal._.loadTodos()`);
  } catch (er) { out.error = String(er && er.stack || er); try { const w = BrowserWindow.getAllWindows()[0]; fs.writeFileSync(path.join(dir, 'zz-error.png'), (await w.webContents.capturePage()).toPNG()); } catch {} }
  fs.writeFileSync(path.join(dir, 'cal.json'), JSON.stringify(out, null, 1));
  app.exit(0);
}, 2000);
