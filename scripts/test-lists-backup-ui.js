// Dev check: SETTINGS > BACKUP HEALTH > RESTORE CALENDAR OR TO-DOS, clicked through in an off-screen window, plus the old
// notes checks around it (the file side is in scripts/test-lists-backup.js).
// src/main.js starts it when HS_SNAPSHOT and HS_LISTSTEST (output folder) are set.
// Run it with: node scripts/test-lists-backup-ui.js [width,height]  (throwaway folders, Electron hidden)
const fs = require('fs'), path = require('path');

if (require.main === module) {
  const os = require('os'), { spawn } = require('child_process');
  const size = process.argv[2] || '1400,900', base = fs.mkdtempSync(path.join(process.argv[3] || os.tmpdir(), 'hs-listsui-'));
  const out = path.join(base, 'out'), ud = path.join(base, 'userdata'), notes = path.join(base, 'notes');
  for (const d of [out, ud, notes]) fs.mkdirSync(d, { recursive: true });
  const env = { ...process.env, HS_SNAPSHOT: path.join(base, 'snap.png'), HS_SNAPSHOT_DELAY: '150000', HS_USERDATA: ud, HS_NOTES_DIR: notes, HS_LISTSTEST: out, HS_SIZE: size };
  delete env.ELECTRON_RUN_AS_NODE;
  const p = spawn(require('electron'), ['.'], { cwd: path.join(__dirname, '..'), env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  p.on('exit', (code) => {
    let r; try { r = JSON.parse(fs.readFileSync(path.join(out, 'lists.json'), 'utf8')); } catch { console.log(`no result (exit ${code})\n${log.slice(-1500)}`); process.exit(1); }
    console.log(`${size}: ${r.ok.length} ok, ${r.bad.length} failed`); for (const b of r.bad) console.log(`  FAIL ${b}`); for (const e of r.errors) console.log(`  page error: ${e}`);
    if (r.error) console.log(r.error); console.log(out);
    process.exit(r.bad.length || r.error ? 1 : 0);
  });
  return;
}

module.exports = ({ app, BrowserWindow, api, remoteApi }) => setTimeout(async () => {
  const dir = process.env.HS_LISTSTEST, out = { ok: [], bad: [], errors: [] };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const check = (name, v, info) => { (v ? out.ok.push(name) : out.bad.push(`${name} ${info === undefined ? '' : JSON.stringify(info)}`)); };
  const A = api(), drive = path.join(dir, 'drive', 'HYPERSPACE Notes');
  try {
    let w; for (let k = 0; k < 120 && !w; k++) { w = BrowserWindow.getAllWindows().find((x) => /index\.html/.test(x.webContents.getURL())); if (!w) await wait(500); }
    const wc = w.webContents;
    wc.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) out.errors.push(String(e.message).slice(0, 300)); });
    const js = (x) => wc.executeJavaScript(`(async () => { ${x} })()`, true);
    const shot = async (n) => { await wait(350); fs.writeFileSync(path.join(dir, `${n}.png`), (await wc.capturePage()).toPNG()); };
    const click = async (sel) => { const r = await js(`const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };`);
      if (!r) throw new Error(`nothing at ${sel}`); const z = wc.getZoomFactor(), p = { x: Math.round(r.x * z), y: Math.round(r.y * z), button: 'left', clickCount: 1 };
      wc.sendInputEvent({ type: 'mouseDown', ...p }); wc.sendInputEvent({ type: 'mouseUp', ...p }); await wait(400); };
    const text = (sel) => js(`return document.querySelector(${JSON.stringify(sel)})?.innerText || ''`);
    const go = async (v) => { await js(`document.querySelector('.nav[data-view="${v}"]')?.click()`); await wait(900); };
    await wait(3000);

    // the notes are not set up yet
    await go('settings'); await js(`document.querySelector('[data-st="general"]')?.click()`); await wait(600);
    check('card: waits for NOTES', /waits until NOTES is open/i.test(await text('.backup-card')), await text('.backup-card'));
    await click('#bk-lists'); await shot('00-locked'); check('box: says to open NOTES first', /Open NOTES first/.test(await text('#bk-modal')));
    // (a real press AND release: Esc held for 2 seconds is the PANIC easter egg)
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await wait(300); check('Esc closes it', !(await text('#bk-modal')));

    // a calendar and lists, copied, then changed
    await A.notesCreate('purple monkey dishwasher 42', [drive]);
    const day = new Date(Date.now() + 864e5), iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const add = (id, title, h) => A.calOps([{ a: 'add', u: Date.now(), ev: { id: `test-event-${id}`, title, start: `${iso}T${h}:00`, end: `${iso}T${h}:45` } }]);
    add(1, 'Quokka rehearsal', '10'); add(2, 'Dentist', '13'); add(3, 'Load in', '18'); add(4, 'Sound check', '20'); add(5, 'Set at Echo', '22');
    A.todoSaveNotify({ tasks: [{ id: 'k1', text: 'Buy gaffer tape', at: 1, cat: 'general' }, { id: 'k2', text: 'Call Rosa', done: true, doneAt: 2, at: 1, cat: 'general' }, { id: 'k3', text: 'Old reminder', at: 1, cat: 'general', due: '2026-01-01T10:00:00.000Z' }], daily: [{ id: 'd1', text: 'Stretch', days: [] }], cats: [{ id: 'general', name: 'General', color: '#00ff6e' }], quests: {} });
    await A.notesSyncNow(); await wait(500);
    const files = fs.existsSync(path.join(drive, 'lists')) ? fs.readdirSync(path.join(drive, 'lists')) : [];
    check('COPY NOW path: both lists are on the drive', files.filter((f) => /^calendar-/.test(f)).length === 2 && files.filter((f) => /^todo-/.test(f)).length === 2, files);
    // (as if it was made on another day: yesterday's copy has its own file, like a real one)
    const list0 = await A.listsCopies(); check('four files, two versions', list0.copies.length === 2 && list0.copies.every((c) => c.current), list0);
    await wait(1100); A.calOps([1, 2, 4, 5].map((k) => ({ a: 'del', id: `test-event-${k}`, u: Date.now() })));
    const t = A.todoGet(); t.tasks = t.tasks.slice(0, 1); t.daily = []; A.todoSaveNotify(t);
    await go('notes'); await go('settings'); await js(`document.querySelector('[data-st="general"]')?.click()`); await wait(800);
    check('card: in the copies', /Calendar and to-do lists\s*in every NOTES copy/i.test(await text('.backup-card')), await text('.backup-card'));
    await js(`document.querySelector('.backup-card').scrollIntoView({ block: 'center' })`); await shot('01-card');
    await click('#bk-lists'); await wait(700); await shot('02-box');
    const rows = async () => js(`return [...document.querySelectorAll('#bk-modal .bk-list > div')].map((d) => d.innerText.replace(/\\s+/g, ' '))`);
    let r = await rows();
    check('box: the fuller calendar is offered', r.some((x) => /5 events/.test(x) && /RESTORE/.test(x)) && r.some((x) => /1 event what you have now/.test(x)), r);
    check('box: the fuller to-do list is offered', r.some((x) => /2 to-dos, 1 done, 1 daily/.test(x) && /RESTORE/.test(x)), r);
    const fit = await js(`const b = document.querySelector('#bk-modal .nt-mbox').getBoundingClientRect(); return { l: b.left, r: innerWidth - b.right, side: document.querySelector('#bk-modal .nt-mbox').scrollWidth - document.querySelector('#bk-modal .nt-mbox').clientWidth }`);
    check('box fits the window', fit.l >= 0 && fit.r >= 0 && fit.side <= 1, fit);
    const name = (await A.listsCopies()).copies.find((c) => c.kind === 'calendar' && !c.current).name;
    await click(`[data-back="${name}"]`);
    check('one press only asks', A.calGet().events.filter((e) => !e.deleted).length === 1 && /SWAP IT NOW\?/.test(await text(`[data-back="${name}"]`)));
    await shot('03-sure');
    await click(`[data-back="${name}"]`); await wait(1200);
    check('the second press restores the calendar', A.calGet().events.filter((e) => !e.deleted).length === 5);
    r = await rows(); check('box: what was there before can come back', r.some((x) => /before a restore/.test(x) && /1 event /.test(x)), r);
    await shot('04-after');
    const tn = (await A.listsCopies()).copies.find((c) => c.kind === 'todo' && !c.current).name;
    await click(`[data-back="${tn}"]`); await click(`[data-back="${tn}"]`); await wait(1200);
    const td = A.todoGet(); check('to-dos restored', td.tasks.length === 3 && td.daily.length === 1, td);
    check('an old reminder does not pop up again', td.tasks.find((x) => x.id === 'k3').reminded === true);
    await click('#bk-x'); check('closed', !(await text('#bk-modal')));
    await go('todo'); await shot('05-todo'); check('the TO-DO page shows them', /Buy gaffer tape/.test(await text('#view-todo')), (await text('#view-todo')).slice(0, 400));
    await js(`const b = [...document.querySelectorAll('#view-todo input[type=checkbox], #view-todo .td-check')][0]; b?.click()`); await wait(500);
    check('…and a change there keeps the restored list', A.todoGet().tasks.length === 3 && A.todoGet().daily.length === 1);
    await go('notes'); check('NOTES still opens', !!(await js(`return !!document.querySelector('.nt-app')`)));
    check('the phone link can not reach any of this', !['listsCopies', 'listsRestore'].some((k) => Object.hasOwn(remoteApi(), k)));
  } catch (e) { out.error = e.stack; }
  fs.writeFileSync(path.join(dir, 'lists.json'), JSON.stringify(out, null, 1));
  app.exit(0);
}, 4000);
