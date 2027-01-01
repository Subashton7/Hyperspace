// BACKUP of the calendar and to-do lists (src/lists-backup.js): real encrypted notes folders and a pretend drive, all in a
// throwaway temp folder. No app, no window:  node scripts/test-lists-backup.js
const fs = require('fs'), os = require('os'), path = require('path');
const notesMod = require('../src/notes');
const NotesVault = notesMod.NotesVault || notesMod;
const makeCal = require('../src/calendar');
const makeBackup = require('../src/lists-backup');
let pass = 0, fail = 0;
const ok = (name, c, extra) => { if (c) pass++; else { fail++; console.log('FAIL ', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-lists-'));
const drive = path.join(root, 'drive', 'HYPERSPACE Notes');
const PW = 'purple monkey dishwasher 42';
const DAY = 864e5;

// one laptop: its notes folder, calendar, to-do file and backup
function laptop(name, mirrors = [drive]) {
  const data = path.join(root, name, 'data'), L = { name, told: [], clock: new Date(2026, 11, 10, 12).getTime() };
  fs.mkdirSync(data, { recursive: true });
  L.todoFile = path.join(data, 'todo.json'); L.calFile = path.join(data, 'calendar.json');
  L.notes = new NotesVault({ dir: path.join(root, name, 'notes'), mirrors, autoLockMin: 0 });
  L.cal = makeCal({ file: L.calFile, broadcast: (ev, d) => L.told.push(`${ev}:${d.from}`) });
  L.todo = () => { try { return JSON.parse(fs.readFileSync(L.todoFile, 'utf8')); } catch { return null; } };
  L.setTodo = (s) => fs.writeFileSync(L.todoFile, JSON.stringify(s));
  L.b = makeBackup({ notes: L.notes, idFile: path.join(data, 'lists-backup-id'), host: name, now: () => (L.clock += 5),
    get: { calendar: () => L.cal.state(), todo: () => L.todo() }, put: { calendar: (s) => L.cal.replace(s), todo: (s) => L.setTodo(s) } });
  L.notes.beforeCopy = () => L.b.save();
  L.add = (id, title) => L.cal.api.calOps([{ a: 'add', u: Date.now(), ev: { id: `event-${id}`, title, start: '2027-03-01T10:00', end: '2027-03-01T11:00' } }]);
  L.titles = () => L.cal.api.calGet().events.filter((e) => !e.deleted).map((e) => e.title).sort();
  L.files = (d = L.notes.dir) => { try { return fs.readdirSync(path.join(d, 'lists')).sort(); } catch { return []; } };
  L.copies = async (kind) => (await L.b.api.listsCopies()).copies.filter((c) => c.kind === kind);
  return L;
}
const task = (id, text, more = {}) => ({ id, text, done: false, at: 1, cat: 'general', ...more });

(async () => {
  const A = laptop('laptop-a');
  // no notes folder yet: nothing happens, nothing breaks
  A.add('a1', 'Quokka rehearsal'); A.setTodo({ tasks: [task('t1', 'Buy gaffer tape'), task('t2', 'Call Rosa', { done: true })], daily: [{ id: 'd1', text: 'Stretch', days: [] }], quests: { browser: { done: true } } });
  ok('no notes folder: saving is skipped', (await A.b.save()).waiting === true && !A.files().length);
  ok('…and the list says so', (await A.b.api.listsCopies()).open === false);
  let no = ''; try { await A.b.api.listsRestore('calendar-00000000-d1.hsl'); } catch (e) { no = e.message; }
  ok('…and restoring is refused', /locked/.test(no), no);

  await A.notes.create(PW); await A.notes.syncAll();
  ok('a day copy and a month copy of both', A.files().length === 4 && A.files().every((f) => /^(calendar|todo)-[0-9a-f]{8}-(d4|m12)\.hsl$/.test(f)), A.files());
  ok('the drive has the same files', JSON.stringify(A.files(drive)) === JSON.stringify(A.files()), A.files(drive));
  const raw = []; const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else raw.push([f.name, fs.readFileSync(p).toString('latin1')]); } };
  walk(drive);
  ok('nothing readable on the drive', raw.length >= 5 && !raw.some(([, t]) => /Quokka|gaffer|Rosa|Stretch|laptop-a|"events"|"tasks"/.test(t)), raw.map((r) => r[0]));
  await A.notes.syncAll();
  const stamps = () => JSON.stringify([A.notes.dir, drive].map((d) => A.files(d).map((f) => fs.statSync(path.join(d, 'lists', f)).mtimeMs))), s1 = stamps();
  await A.notes.syncAll(); ok('nothing changed: the next run writes nothing', stamps() === s1 && A.notes.sync[drive].pulled === 0, A.notes.sync[drive]);
  ok('the everyday notes key is enough (journal locked)', (A.notes.lock('test'), A.notes.isOpen && !A.notes.unlocked) && (A.add('a2', 'Second thing'), (await A.b.save()).saved.join() === 'calendar'));

  // two changes right after each other both reach the drive
  await A.notes.syncAll(); A.add('a3', 'Third thing'); await A.notes.syncAll();
  const same = A.files().every((f) => fs.readFileSync(path.join(A.notes.dir, 'lists', f)).equals(fs.readFileSync(path.join(drive, 'lists', f))));
  ok('two changes within 2 seconds: the drive has the newer one', same);

  // days later: the older version is still there, and comes back
  A.clock += DAY; A.cal.api.calOps([{ a: 'del', id: 'event-a1', u: Date.now() }]); A.add('a4', 'Fourth thing'); await A.notes.syncAll();
  let list = await A.copies('calendar');
  ok('one line per version, newest first, the newest marked as now', list.length === 2 && list[0].current && !list[1].current && list[0].at > list[1].at && list[1].count.events === 3, list);
  const r = await A.b.api.listsRestore(list[1].name);
  ok('calendar restored', r.kind === 'calendar' && A.titles().join() === 'Quokka rehearsal,Second thing,Third thing', A.titles());
  ok('…the page and phone hear about it', A.told.includes('cal-changed:restore'));
  ok('…and it is on disk, so a restart keeps it', makeCal({ file: A.calFile }).api.calGet().events.some((e) => e.title === 'Quokka rehearsal' && !e.deleted));
  list = await A.copies('calendar');
  const undo = list.find((c) => c.slot === 'undo1');
  ok('what was there before is offered', !!undo && undo.count.events === 3 && list.filter((c) => c.current).length === 1, list);
  await A.b.api.listsRestore(undo.name);
  ok('…and brings it back', A.titles().join() === 'Fourth thing,Second thing,Third thing', A.titles());

  // to-do lists, whole
  A.setTodo({ tasks: [task('t9', 'Only this')], daily: [], quests: {} }); A.clock += DAY; await A.notes.syncAll();
  let todos = await A.copies('todo');
  const old = todos.find((c) => c.count.daily === 1);
  ok('to-dos: the copy says what is in it', !!old && old.count.open === 1 && old.count.done === 1, todos);
  await A.b.api.listsRestore(old.name);
  ok('to-dos, daily items and quests come back', A.todo().tasks.map((t) => t.id).join() === 't1,t2' && A.todo().daily[0].text === 'Stretch' && A.todo().quests.browser.done === true, A.todo());

  // a damaged, missing or emptied list never takes the place of a good copy
  const before = JSON.stringify(A.files());
  for (const [what, text] of [['damaged', '{ broken'], ['wrong shape', '{"tasks":"x"}'], ['empty', '{"tasks":[],"daily":[]}']]) {
    fs.writeFileSync(A.todoFile, text); A.clock += DAY; await A.notes.syncAll();
    ok(`a ${what} to-do file is not copied`, JSON.stringify(A.files()) === before && (await A.copies('todo')).some((c) => c.count.daily === 1), A.files());
  }
  fs.unlinkSync(A.todoFile); await A.notes.syncAll();
  ok('a missing to-do file is not copied', JSON.stringify(A.files()) === before);

  // most of it cleared on the same day it was added
  A.setTodo({ tasks: Array.from({ length: 10 }, (_, i) => task(`b${i}`, `Big ${i}`)), daily: [] }); await A.notes.syncAll();
  A.setTodo({ tasks: [task('b0', 'Big 0')], daily: [] }); await A.notes.syncAll();
  const big = (await A.copies('todo')).find((c) => c.slot === 'big1');
  ok('most of a list cleared the same day: the full one is kept', !!big && big.count.open === 10, await A.copies('todo'));
  A.setTodo({ tasks: [], daily: [] }); await A.notes.syncAll();
  const bigFile = () => fs.statSync(path.join(A.notes.dir, 'lists', A.files().find((f) => /todo-.*-big1/.test(f)))).mtimeMs;
  const t0 = bigFile(); await A.notes.syncAll(); ok('an emptied list is not written again and again', bigFile() === t0);

  // two clear-outs, then two restores in a row: the first version of each is still there
  const ids = (n) => Array.from({ length: n }, (_, i) => task(`c${i}`, `Clear ${i}`));
  for (const n of [100, 40, 10]) { A.setTodo({ tasks: ids(n), daily: [] }); await A.notes.syncAll(); }
  const open = async () => (await A.copies('todo')).map((c) => c.count.open);
  ok('two clear-outs in one day: both fuller lists are kept', (await open()).includes(100) && (await open()).includes(40), await open());
  A.setTodo({ tasks: ids(12), daily: [] }); await A.notes.syncAll();
  for (const n of [100, 40]) await A.b.api.listsRestore((await A.copies('todo')).find((c) => c.count.open === n).name);
  ok('two restores in a row: what was there at first can still come back', A.todo().tasks.length === 40 && (await open()).includes(12), await open());
  const many = () => A.files().filter((f) => /todo-.*-(big|undo)/.test(f)).length;
  for (let k = 0; k < 6; k++) { A.setTodo({ tasks: ids(20 + k), daily: [] }); await A.notes.syncAll(); await A.b.api.listsRestore((await A.copies('todo')).find((c) => !c.current).name); }
  ok('…and they never pile up (three of each)', many() <= 6, A.files());
  A.setTodo({ tasks: ids(3), daily: [] }); await A.notes.syncAll();

  // a new laptop, restored from the drive, with one new event of its own before anything was brought back
  const driveBefore = Object.fromEntries(A.files(drive).map((f) => [f, fs.readFileSync(path.join(drive, 'lists', f)).toString('base64')]));
  const B = laptop('laptop-b'); B.clock = A.clock; B.add('n1', 'New laptop event'); B.setTodo({ tasks: [task('n2', 'New laptop task')], daily: [] });
  await B.notes.syncAll(); await B.notes.unlock(PW); await B.notes.syncAll();
  ok('a new laptop never writes over the old copies', Object.entries(driveBefore).every(([f, t]) => fs.readFileSync(path.join(drive, 'lists', f)).toString('base64') === t) && B.files(drive).length > Object.keys(driveBefore).length);
  ok('…its own list stays as it is until a copy is chosen', B.titles().join() === 'New laptop event');
  const from = (await B.copies('calendar')).filter((c) => !c.mine);
  ok('…the old laptop\'s copies are offered, with its name', from.length >= 2 && from.every((c) => c.host === 'laptop-a'), from);
  await B.b.api.listsRestore(from[0].name);
  ok('…and come back', B.titles().join() === A.titles().join(), B.titles());
  // and the first laptop, syncing again, keeps its own live list
  const had = A.titles().join(); A.add('a9', 'Ninth thing'); await A.notes.syncAll(); await B.notes.syncAll(); await A.notes.syncAll();
  ok('copies from the other laptop never change the live list', A.titles().join() === [...had.split(','), 'Ninth thing'].sort().join(), A.titles());

  // files that don't belong: ignored, refused, never in the way
  const name = A.files().find((f) => /^calendar-.*-d/.test(f)), sealed = fs.readFileSync(path.join(A.notes.dir, 'lists', name));
  const fake = name.replace(/-d\d/, '-m03'); fs.writeFileSync(path.join(A.notes.dir, 'lists', fake), sealed); // a copy under another name
  fs.writeFileSync(path.join(A.notes.dir, 'lists', name.replace(/-d\d/, '-m04')), 'rubbish');
  ok('a renamed or broken copy is left out', !(await A.copies('calendar')).some((c) => /-m0[34]/.test(c.name)));
  for (const bad of ['../vault.json', '..\\..\\x', fake, '', null, 'calendar-00000000-d9.hsl']) { let e = ''; try { await A.b.api.listsRestore(bad); } catch (x) { e = x.message; } ok(`restoring ${JSON.stringify(bad)} is refused`, !!e); }
  ok('…and the calendar is untouched', A.titles().includes('Ninth thing'));
  // a problem with the lists never stops the notes
  const was = console.error; console.error = () => {}; A.notes.beforeCopy = async () => { throw new Error('boom'); };
  const s = await A.notes.syncAll(); console.error = was;
  ok('a problem with the lists never stops the notes copy', s[0].ok === true, s);

  A.notes.stop(); B.notes.stop();
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`${pass} ok, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
