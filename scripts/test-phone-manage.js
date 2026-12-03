// FILE MANAGEMENT from the phone, checked off-screen against throwaway folders (no Electron, nothing on screen, cleans up):
// DELETE into the phone-trash + UNDO + RECENTLY DELETED + 30-day Recycle Bin (pretend), RENAME, NEW FOLDER, MOVE / COPY
// (quick and as a JOBS entry), EDIT plain text (through the real phone-link server's /files/text door), and every refusal:
// the folder roots, hidden or system items, links / junctions, things outside the folders, the trash itself.
//   node scripts/test-phone-manage.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { Remote } = require('../src/remote');
const phoneFiles = require('../src/phone-files');
const phoneJobs = require('../src/phone-jobs');
const phoneManage = require('../src/phone-manage');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-manage-'));
const home = path.join(tmp, 'home');
const M = path.join(home, 'Music'), D = path.join(home, 'Documents'), DL = path.join(home, 'Downloads'), P = path.join(home, 'Pictures');
for (const d of [M, D, DL, P]) fs.mkdirSync(d, { recursive: true });
const outside = path.join(tmp, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'secret.txt'), 'outside');
const w = (p, data) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); };
w(path.join(D, 'flyer.txt'), 'flyer text');
w(path.join(D, 'track.mp3'), Buffer.alloc(3000, 7));
w(path.join(D, 'Sets', 'friday.txt'), 'friday set');
w(path.join(D, 'Sets', 'Deep', 'b2b.md'), '# b2b');
w(path.join(D, 'notes.txt'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('line one\r\nline two\r\n')]));
w(path.join(D, 'latin.cue'), Buffer.from('TITLE "Caf\xe9"', 'latin1'));
w(path.join(D, 'wide.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('hi', 'utf16le')]));
w(path.join(D, 'big.txt'), Buffer.alloc(1024 * 1024 + 10, 0x61));
w(path.join(D, 'hiddenone.txt'), 'hidden by its mark');
w(path.join(D, 'Stash', 'inside.txt'), 'in a hidden folder');
w(path.join(D, '.dotfile'), 'dot');
for (let i = 1; i <= 7; i++) w(path.join(D, 'Many', `m${i}.txt`), `many ${i}`);
w(path.join(P, 'pic.jpg'), Buffer.alloc(100, 1));
let junction = false;
try { fs.symlinkSync(outside, path.join(D, 'Escape'), 'junction'); junction = true; } catch {}

const KEY = 'k'.repeat(32);
const files = phoneFiles({ home, stateFile: path.join(tmp, 'state.json') });
const toasts = [], binned = [], content = [];
let clock = Date.now();
const remote = new Remote({ root: path.join(__dirname, '..'), api: {}, files });
const jobs = phoneJobs({ files, ffmpeg: () => null, send: (ev, d) => remote.broadcast(ev, d), clipboard: { writeText() {}, readText: () => '' }, openExternal() {}, notify: (m) => toasts.push(m) });
// (pretend hidden marks: "hiddenone.txt" and the "Stash" folder in Documents; pretend Recycle Bin)
const hiddenIn = async (dir) => (path.resolve(dir).toLowerCase() === fs.realpathSync.native(D).toLowerCase() ? new Set(['hiddenone.txt', 'stash']) : new Set());
const fakeContent = { forget: (r, rel) => content.push(['forget', r, rel]), moved: (r, rel, r2, rel2) => content.push(['moved', r, rel, r2, rel2]), touched: (r, rel) => content.push(['touched', r, rel]) };
const manage = phoneManage({ files, jobs, notify: (m) => toasts.push(m), trashItem: async (p) => { binned.push(p); fs.rmSync(p, { recursive: true, force: true }); }, content: fakeContent, now: () => clock, hiddenIn });
remote.manage = manage;
remote.api = { ...files.api, ...jobs.api, ...manage.api };

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + String(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 400)}`); };
function req(port, method, p, { headers = {}, body } = {}) {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (s) => { const b = []; s.on('data', (c) => b.push(c)); s.on('end', () => res({ status: s.statusCode, body: Buffer.concat(b) })); });
    r.on('error', rej); if (body) r.write(body); r.end();
  });
}
let PORT = 0;
const call = async (name, ...args) => JSON.parse((await req(PORT, 'POST', '/api/call', { headers: { 'X-HS-Key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) })).body);
const save = async (it, text, was, op, key = KEY) => {
  const q = new URLSearchParams({ root: it.root, rel: it.rel, size: String(was.size), mtime: String(was.mtime), ...(op ? { op } : {}) });
  const r = await req(PORT, 'POST', `/files/text?${q}`, { headers: { 'X-HS-Key': key, 'Content-Type': 'text/plain; charset=utf-8' }, body: Buffer.from(text, 'utf8') });
  try { return { status: r.status, ...JSON.parse(r.body) }; } catch { return { status: r.status }; }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const has = (p) => fs.existsSync(p);
const names = (d) => fs.readdirSync(d).sort();
const refused = async (name, ...args) => { const r = await call(name, ...args); return r.ok ? '' : r.error; };
const trashOf = (d) => path.join(d, phoneManage.TRASH);

(async () => {
  try {
    PORT = 20000 + Math.floor(Math.random() * 20000);
    await remote.start(PORT, KEY, '127.0.0.1');
    await files.api.filesSearch('flyer'); // (the search index, so its updates can be checked)

    // ---------- refusals ----------
    ok('refused: a FILES folder itself', /main folders/.test(await refused('filesDelete', [{ root: 'documents', rel: '' }])));
    ok('refused: climbing out with ..', !!(await refused('filesDelete', [{ root: 'documents', rel: '../outside/secret.txt' }])) && has(path.join(outside, 'secret.txt')));
    ok('refused: a hidden-marked file', /hidden or system/.test(await refused('filesDelete', [{ root: 'documents', rel: 'hiddenone.txt' }])) && has(path.join(D, 'hiddenone.txt')));
    ok('refused: something inside a hidden-marked folder', /hidden or system/.test(await refused('filesRename', { root: 'documents', rel: 'Stash/inside.txt' }, 'x.txt')));
    ok('refused: a dot-named file', !!(await refused('filesDelete', [{ root: 'documents', rel: '.dotfile' }])) && has(path.join(D, '.dotfile')));
    if (junction) {
      ok('refused: a junction (DELETE would move what it points to)', !!(await refused('filesDelete', [{ root: 'documents', rel: 'Escape' }])) && has(path.join(D, 'Escape')) && has(path.join(outside, 'secret.txt')));
      ok('refused: a file reached through a junction', !!(await refused('filesDelete', [{ root: 'documents', rel: 'Escape/secret.txt' }])) && has(path.join(outside, 'secret.txt')));
      ok('refused: moving into a junction', !!(await refused('filesTransfer', 'move', [{ root: 'documents', rel: 'flyer.txt' }], 'documents', 'Escape')) && has(path.join(D, 'flyer.txt')));
    } else ok('junction checks (skipped: could not make a junction here)', true);
    ok('refused: a made-up folder name', !!(await refused('filesDelete', [{ root: 'nowhere', rel: 'x' }])));
    ok('refused: a file that is not there', /not found/.test(await refused('filesDelete', [{ root: 'documents', rel: 'nope.txt' }])));
    ok('refused: an unknown transfer kind', !!(await refused('filesTransfer', 'shred', [{ root: 'documents', rel: 'flyer.txt' }], 'music', '')));
    ok('refused: more than 500 at once', /at most 500/.test(await refused('filesDelete', Array.from({ length: 501 }, () => ({ root: 'documents', rel: 'flyer.txt' })))));

    // ---------- DELETE + UNDO ----------
    let r = await call('filesDelete', [{ root: 'documents', rel: 'flyer.txt' }, { root: 'documents', rel: 'Sets' }, { root: 'documents', rel: 'Sets/friday.txt' }]);
    ok('delete: a file and a folder (picked twice) go', r.ok && r.data.count === 2 && !has(path.join(D, 'flyer.txt')) && !has(path.join(D, 'Sets')), r);
    const tdirs = fs.readdirSync(trashOf(D));
    ok('delete: into the hidden phone-trash in the same folder, each in its own place', tdirs.length === 2 && tdirs.every((t) => /^[a-f0-9]{16}$/.test(t)), tdirs);
    ok('delete: the folder came whole (with what was inside)', tdirs.some((t) => has(path.join(trashOf(D), t, 'Sets', 'Deep', 'b2b.md'))));
    ok('delete: the phone listing no longer shows them, nor the trash', (await call('filesList', 'documents', '')).data.items.every((x) => !['flyer.txt', 'Sets', '.hs-phone-trash'].includes(x.name)));
    ok('delete: search forgets them at once', !(await files.api.filesSearch('flyer')).items.length && !(await files.api.filesSearch('b2b')).items.length);
    ok('delete: the content index is told', content.some((c) => c[0] === 'forget' && c[2] === 'Sets'));
    ok('delete: the laptop shows a notice', toasts.some((t) => /PHONE DELETED 2 ITEMS · UNDO IN FILES/.test(t)), toasts);
    ok('delete: the trash can\'t be opened from the phone', !(await call('filesList', 'documents', '.hs-phone-trash')).ok);
    let tl = await call('filesTrashList');
    ok('RECENTLY DELETED lists both, 30 days left', tl.ok && tl.data.items.length === 2 && tl.data.items.every((x) => x.days === 30), tl);
    const u = await call('filesUndo', r.data.batch);
    ok('UNDO: both back where they were', u.ok && u.data.count === 2 && has(path.join(D, 'flyer.txt')) && has(path.join(D, 'Sets', 'Deep', 'b2b.md')), u);
    ok('UNDO: the trash is empty again', !fs.readdirSync(trashOf(D)).length);
    ok('UNDO: search finds them again', (await files.api.filesSearch('flyer')).items.length === 1);
    ok('UNDO twice: a plain refusal', /nothing to undo/.test(await refused('filesUndo', r.data.batch)));

    // ---------- RECENTLY DELETED: restore, name taken meanwhile ----------
    r = await call('filesDelete', [{ root: 'documents', rel: 'flyer.txt' }]);
    w(path.join(D, 'flyer.txt'), 'a new flyer');
    tl = await call('filesTrashList');
    const rs = await call('filesRestore', [tl.data.items[0].id]);
    ok('restore: the name was taken meanwhile, so it comes back as "flyer (2).txt" (nothing written over)', rs.ok && fs.readFileSync(path.join(D, 'flyer (2).txt'), 'utf8') === 'flyer text' && fs.readFileSync(path.join(D, 'flyer.txt'), 'utf8') === 'a new flyer', rs);
    ok('restore: a bad id is refused', !!(await refused('filesRestore', ['../../x'])));
    // its folder gone meanwhile: made again
    r = await call('filesDelete', [{ root: 'documents', rel: 'Sets/Deep/b2b.md' }]);
    fs.rmSync(path.join(D, 'Sets', 'Deep'), { recursive: true });
    tl = await call('filesTrashList');
    await call('filesRestore', [tl.data.items[0].id]);
    ok('restore: its folder was gone, so it is made again', has(path.join(D, 'Sets', 'Deep', 'b2b.md')));

    // ---------- RENAME ----------
    await files.api.filesPin('documents', 'track.mp3', true);
    r = await call('filesRename', { root: 'documents', rel: 'track.mp3' }, 'opener');
    ok('rename: the ending is kept when it is left off', r.ok && r.data.name === 'opener.mp3' && has(path.join(D, 'opener.mp3')) && !has(path.join(D, 'track.mp3')), r);
    ok('rename: a pin follows it', (await files.api.filesRoots()).pins.some((p) => p.rel === 'opener.mp3'));
    ok('rename: search shows the new name', (await files.api.filesSearch('opener')).items.length === 1 && !(await files.api.filesSearch('track.mp3')).items.length);
    ok('rename: never over another file', /already something called/.test(await refused('filesRename', { root: 'documents', rel: 'opener.mp3' }, 'flyer.txt')) && fs.readFileSync(path.join(D, 'flyer.txt'), 'utf8') === 'a new flyer');
    r = await call('filesRename', { root: 'documents', rel: 'opener.mp3' }, 'Opener.mp3');
    ok('rename: only the capitals changed', r.ok && names(D).includes('Opener.mp3') && !names(D).includes('opener.mp3'), r);
    r = await call('filesRename', { root: 'documents', rel: 'flyer (2).txt' }, 'run.bat');
    ok('rename: a program ending gets .txt (it can\'t run when double-clicked)', r.ok && r.data.name === 'run.bat.txt', r);
    ok('rename: a / in the name is refused', /can't have/.test(await refused('filesRename', { root: 'documents', rel: 'flyer.txt' }, '../flyer.txt')));
    r = await call('filesRename', { root: 'documents', rel: 'flyer.txt' }, '.hidden');
    ok('rename: a name starting with . is made visible', r.ok && !r.data.name.startsWith('.'), r);
    r = await call('filesRename', { root: 'documents', rel: 'Sets' }, 'Set Lists');
    ok('rename: a folder', r.ok && has(path.join(D, 'Set Lists', 'Deep', 'b2b.md')), r);
    ok('rename: everything inside a renamed folder is found under its new place', (await files.api.filesSearch('b2b')).items.some((x) => x.rel === 'Set Lists/Deep/b2b.md'));
    ok('rename: the content index moves its words along', content.some((c) => c[0] === 'moved' && c[2] === 'Sets' && c[4] === 'Set Lists'));

    // ---------- NEW FOLDER ----------
    r = await call('filesNewFolder', 'documents', 'Set Lists', 'Saturday');
    const r2 = await call('filesNewFolder', 'documents', 'Set Lists', 'Saturday');
    ok('new folder, and a second with the same name becomes "Saturday (2)"', r.ok && r2.ok && r2.data.name === 'Saturday (2)' && has(path.join(D, 'Set Lists', 'Saturday (2)')), [r, r2]);
    ok('new folder: refused inside a hidden folder', /hidden or system/.test(await refused('filesNewFolder', 'documents', 'Stash', 'x')));
    ok('new folder: refused with no name', /type a name/.test(await refused('filesNewFolder', 'documents', '', '   ')));

    // ---------- MOVE / COPY ----------
    r = await call('filesTransfer', 'move', [{ root: 'documents', rel: 'Opener.mp3' }], 'music', '');
    ok('move: quick, to another FILES folder', r.ok && r.data.done && has(path.join(M, 'Opener.mp3')) && !has(path.join(D, 'Opener.mp3')), r);
    ok('move: a pin follows it to the other folder', (await files.api.filesRoots()).pins.some((p) => p.root === 'music' && p.rel === 'Opener.mp3'));
    ok('move: the laptop shows a notice', toasts.some((t) => /PHONE MOVED 1 FILE TO MUSIC/.test(t)), toasts.slice(-3));
    w(path.join(D, 'Opener.mp3'), 'another one');
    r = await call('filesTransfer', 'move', [{ root: 'documents', rel: 'Opener.mp3' }], 'music', '');
    ok('move: a name already there becomes " (2)" (nothing written over)', r.ok && has(path.join(M, 'Opener (2).mp3')) && fs.statSync(path.join(M, 'Opener.mp3')).size === 3000, r);
    ok('move: a folder into itself is refused', /inside itself/.test(await refused('filesTransfer', 'move', [{ root: 'documents', rel: 'Set Lists' }], 'documents', 'Set Lists/Deep')));
    ok('copy: a folder into itself is refused', /inside itself/.test(await refused('filesTransfer', 'copy', [{ root: 'documents', rel: 'Set Lists' }], 'documents', 'Set Lists')));
    ok('move: into the folder it is already in is refused', /already in that folder/.test(await refused('filesTransfer', 'move', [{ root: 'documents', rel: 'latin.cue' }], 'documents', '')));
    ok('move: into a hidden folder is refused', /hidden or system/.test(await refused('filesTransfer', 'move', [{ root: 'documents', rel: 'latin.cue' }], 'documents', 'Stash')));
    r = await call('filesTransfer', 'copy', [{ root: 'documents', rel: 'latin.cue' }], 'documents', '');
    ok('copy: into the same folder makes "latin (2).cue", same bytes, same date', r.ok && fs.readFileSync(path.join(D, 'latin (2).cue')).equals(fs.readFileSync(path.join(D, 'latin.cue'))) && Math.abs(fs.statSync(path.join(D, 'latin (2).cue')).mtimeMs - fs.statSync(path.join(D, 'latin.cue')).mtimeMs) < 2000, r);
    r = await call('filesTransfer', 'copy', [{ root: 'documents', rel: 'Set Lists' }], 'pictures', '');
    ok('copy: a folder, with what is inside it', r.ok && has(path.join(P, 'Set Lists', 'Deep', 'b2b.md')) && has(path.join(D, 'Set Lists', 'Deep', 'b2b.md')), r);
    // many items: a JOBS entry with progress and a result for SHOW IN FILES
    const many = fs.readdirSync(path.join(D, 'Many')).map((f) => ({ root: 'documents', rel: `Many/${f}` }));
    r = await call('filesTransfer', 'copy', many, 'downloads', '');
    ok('copy of 7 items: becomes a JOBS entry', r.ok && r.data.job && r.data.job.kind === 'files', r);
    let j = null; for (let t = 0; t < 100 && !(j = jobs._jobs.get(r.data.job.id))?.end; t++) await wait(100);
    ok('the JOBS entry finishes, all 7 copied, result points at one of them', j && j.state === 'done' && j.result.count === 7 && names(DL).filter((f) => /^m\d\.txt$/.test(f)).length === 7 && j.result.root === 'downloads', j && { s: j.state, e: j.error, r: j.result });
    r = await call('filesTransfer', 'move', many, 'music', '');
    for (let t = 0; t < 100 && !(j = jobs._jobs.get(r.data?.job?.id))?.end; t++) await wait(100);
    ok('move of 7 items as a JOBS entry', j && j.state === 'done' && names(path.join(D, 'Many')).length === 0 && names(M).filter((f) => /^m\d\.txt$/.test(f)).length === 7, j && j.error);

    // ---------- EDIT ----------
    let o = await call('filesTextOpen', { root: 'documents', rel: 'notes.txt' });
    ok('edit: opens as plain text, line breaks as \\n, no BOM in the text', o.ok && o.data.text === 'line one\nline two\n', o);
    let s = await save({ root: 'documents', rel: 'notes.txt' }, 'line one\nline TWO\nline three\n', o.data, 'op-save-1');
    const nb = fs.readFileSync(path.join(D, 'notes.txt'));
    ok('edit: saved, keeping the BOM and the Windows line endings', s.ok && nb.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) && nb.subarray(3).toString() === 'line one\r\nline TWO\r\nline three\r\n', s);
    ok('edit: the old version is in RECENTLY DELETED', (await call('filesTrashList')).data.items.some((x) => x.kind === 'edit' && x.name === 'notes.txt'));
    const again = await save({ root: 'documents', rel: 'notes.txt' }, 'line one\nline TWO\nline three\n', o.data, 'op-save-1');
    ok('edit: the same save sent twice (answer lost) does nothing twice', again.ok && again.data.batch === s.data.batch && !names(D).some((f) => /phone copy/.test(f)), again);
    const und = await call('filesUndo', s.data.batch);
    ok('edit: UNDO puts the old text back under its own name', und.ok && fs.readFileSync(path.join(D, 'notes.txt')).subarray(3).toString() === 'line one\r\nline two\r\n', und);
    o = await call('filesTextOpen', { root: 'documents', rel: 'notes.txt' });
    await wait(30); fs.appendFileSync(path.join(D, 'notes.txt'), 'added on the laptop\r\n');
    s = await save({ root: 'documents', rel: 'notes.txt' }, 'phone version\n', o.data, 'op-save-2');
    ok('edit: changed on the laptop meanwhile, so both are kept', s.ok && s.data.conflict && /added on the laptop/.test(fs.readFileSync(path.join(D, 'notes.txt'), 'utf8')) && fs.readFileSync(path.join(D, 'notes (phone copy).txt'), 'utf8').includes('phone version'), s);
    ok('edit: an older text format (Latin-1 .cue) is refused, never mangled', /UTF-8/.test(await refused('filesTextOpen', { root: 'documents', rel: 'latin.cue' })));
    ok('edit: UTF-16 text is refused', /UTF-16/.test(await refused('filesTextOpen', { root: 'documents', rel: 'wide.txt' })));
    ok('edit: over 1 MB is refused', /1 MB/.test(await refused('filesTextOpen', { root: 'documents', rel: 'big.txt' })));
    ok('edit: not a text kind is refused', /only plain text/.test(await refused('filesTextOpen', { root: 'pictures', rel: 'pic.jpg' })));
    ok('edit: no key, no save', (await save({ root: 'documents', rel: 'notes.txt' }, 'x', o.data, null, 'nope')).status === 401);
    const huge = await save({ root: 'documents', rel: 'notes.txt' }, 'x'.repeat(1024 * 1024 + 70000), { size: 0, mtime: 0 });
    ok('edit: a save over the limit is refused at the door', huge.status === 413 && !/x{100}/.test(fs.readFileSync(path.join(D, 'notes.txt'), 'utf8')), huge.status);
    ok('edit: a save can\'t reach outside the folders', !(await save({ root: 'documents', rel: '../outside/secret.txt' }, 'pwned', { size: 7, mtime: 0 })).ok && fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8') === 'outside');
    ok('no working files left', !names(D).some((f) => /\.part$|\.hs-edit|\.hs-rename/.test(f)));

    // ---------- review fixes ----------
    // the real hidden-mark check (cmd's dir) on a folder whose name could run a command: it must only look, never run it
    const evil = path.join(D, 'x&echo pwned>owned.txt');
    let evilMade = false; try { fs.mkdirSync(evil); fs.writeFileSync(path.join(evil, 'a.txt'), 'a'); evilMade = true; } catch {}
    if (evilMade) {
      const set = await phoneManage.hiddenWin(evil);
      ok('hidden check: a folder named "x&echo …" runs nothing', set instanceof Set && !fs.existsSync(path.join(D, 'owned.txt')) && !fs.existsSync(path.join(process.cwd(), 'owned.txt')), [...(set || [])]);
    } else ok('hidden check (skipped: could not make that folder name here)', true);
    w(path.join(D, 'Sketch', 'config.h'), '#define WIFI_PASS "x"');
    w(path.join(D, 'Sketch', 'sketch.ino'), 'void setup(){}');
    w(path.join(D, 'bank passwords.txt'), 'nope');
    ok('secrets: config.h can\'t be deleted, moved or renamed', /passwords or keys/.test(await refused('filesDelete', [{ root: 'documents', rel: 'Sketch/config.h' }])) && /passwords or keys/.test(await refused('filesRename', { root: 'documents', rel: 'Sketch/config.h' }, 'x.h')));
    ok('secrets: a password file can\'t be opened in the editor', /passwords or keys/.test(await refused('filesTextOpen', { root: 'documents', rel: 'bank passwords.txt' })));
    r = await call('filesTransfer', 'copy', [{ root: 'documents', rel: 'Sketch' }], 'downloads', '');
    ok('secrets: copying a sketch folder leaves config.h behind', r.ok && has(path.join(DL, 'Sketch', 'sketch.ino')) && !has(path.join(DL, 'Sketch', 'config.h')), r);
    w(path.join(D, 'song.mp3'), 'x');
    r = await call('filesRename', { root: 'documents', rel: 'song.mp3' }, 'Mix 2.0');
    ok('rename: "Mix 2.0" keeps .mp3 (".0" is not an ending)', r.ok && r.data.name === 'Mix 2.0.mp3', r);
    w(path.join(D, 'mixed.txt'), 'one\r\ntwo\nthree\r\n');
    ok('edit: mixed line endings are refused, never rewritten', /mixes two kinds/.test(await refused('filesTextOpen', { root: 'documents', rel: 'mixed.txt' })));
    o = await call('filesTextOpen', { root: 'documents', rel: 'flyer.txt' }).catch(() => null);
    if (!o?.ok) { w(path.join(D, 'flyer.txt'), 'flyer'); o = await call('filesTextOpen', { root: 'documents', rel: 'flyer.txt' }); }
    const [s1, s2] = await Promise.all([save({ root: 'documents', rel: 'flyer.txt' }, 'twice at once\n', o.data, 'op-race-1'), save({ root: 'documents', rel: 'flyer.txt' }, 'twice at once\n', o.data, 'op-race-1')]);
    ok('edit: the same save sent twice at the same time is done once', s1.ok && s2.ok && s1.data.batch === s2.data.batch && !names(D).some((f) => /flyer \(phone copy\)/.test(f)), [s1, s2]);
    // a planted trash record pointing up and out is ignored
    const fake = path.join(trashOf(D), 'aaaaaaaaaaaaaaaa'); fs.mkdirSync(fake, { recursive: true });
    fs.writeFileSync(path.join(fake, '.hs-info.json'), JSON.stringify({ id: 'aaaaaaaaaaaaaaaa', batch: 'aaaaaaaaaaaa', root: 'documents', rel: '..', name: '..', dir: true, at: 'soon', kind: 'delete' }));
    manage._reset();
    ok('trash: a planted record with a bad name or date is ignored', !(await call('filesTrashList')).data.items.some((x) => x.id === 'aaaaaaaaaaaaaaaa'));
    fs.rmSync(fake, { recursive: true, force: true }); manage._reset();
    const leak = await refused('filesRename', { root: 'documents', rel: 'nope/not-here.txt' }, 'y.txt');
    ok('errors never show the laptop\'s folders', !!leak && !/[a-z]:\\/i.test(leak), leak);

    // ---------- ZIP / UNZIP ----------
    const zlib = require('zlib');
    const jobDone = async (id) => { let jj = null; for (let t = 0; t < 200 && !(jj = jobs._jobs.get(id))?.end; t++) await wait(100); return jj; };
    w(path.join(D, 'Pack', 'tune.mp3'), Buffer.alloc(50000, 3));
    w(path.join(D, 'Pack', 'Notes', 'readme.txt'), 'hello zip '.repeat(500));
    w(path.join(D, 'Pack', 'Notes', 'config.h'), 'secret');
    w(path.join(D, 'Pack', '.hidden.txt'), 'hidden');
    r = await call('filesZip', [{ root: 'documents', rel: 'Pack' }]);
    let zj = await jobDone(r.data?.job?.id);
    ok('zip: a folder becomes Pack.zip as a JOBS entry', zj && zj.state === 'done' && has(path.join(D, 'Pack.zip')) && zj.result.rel === 'Pack.zip', zj && (zj.error || zj.state));
    const toc = await require('../src/phone-zip').readZip(path.join(D, 'Pack.zip'));
    const zn = toc.entries.map((e) => e.name).sort();
    ok('zip: has the music and the notes, not the hidden or password-like files', zn.includes('Pack/tune.mp3') && zn.includes('Pack/Notes/readme.txt') && !zn.some((n) => /config\.h|hidden/.test(n)), zn);
    // Windows' own tar reads it (a normal zip any app can open)
    const tx = path.join(tmp, 'tarcheck'); fs.mkdirSync(tx);
    const tr = require('child_process').spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', path.join(D, 'Pack.zip'), '-C', tx], { windowsHide: true });
    ok('zip: a normal zip (Windows\' own tar unpacks it, same bytes)', tr.status === 0 && fs.readFileSync(path.join(tx, 'Pack', 'Notes', 'readme.txt'), 'utf8') === 'hello zip '.repeat(500) && fs.readFileSync(path.join(tx, 'Pack', 'tune.mp3')).equals(Buffer.alloc(50000, 3)), String(tr.stderr || tr.error || ''));
    r = await call('filesUnzip', { root: 'documents', rel: 'Pack.zip' });
    zj = await jobDone(r.data?.job?.id);
    ok('unzip: into a new folder "Pack (2)" next to it (Pack is taken), same bytes', zj && zj.state === 'done' && fs.readFileSync(path.join(D, 'Pack (2)', 'Pack', 'Notes', 'readme.txt'), 'utf8') === 'hello zip '.repeat(500), zj && (zj.error || zj.result));
    ok('unzip: the result points at the new folder (SHOW IN FILES)', zj && zj.result.dir && zj.result.rel === 'Pack (2)');
    // a crafted zip: names that try to climb out, a drive letter, a program, a hidden name
    const mkZip = (list) => {
      const locals = [], central = []; let off = 0;
      for (const { name, data, raw, method = 8 } of list) {
        const body = method === 8 ? zlib.deflateRawSync(data) : data, n = Buffer.from(name), crc = zlib.crc32(data) >>> 0;
        const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(raw ?? data.length, 22); lh.writeUInt16LE(n.length, 26);
        const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw ?? data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
        locals.push(lh, n, body); central.push(ch, n); off += 30 + n.length + body.length;
      }
      const cd = Buffer.concat(central), end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
      return Buffer.concat([...locals, cd, end]);
    };
    w(path.join(D, 'evil.zip'), mkZip([{ name: '../../escaped.txt', data: Buffer.from('out') }, { name: 'C:/Windows/evil.txt', data: Buffer.from('c') }, { name: '/abs.txt', data: Buffer.from('a') },
      { name: 'run.bat', data: Buffer.from('@echo hi') }, { name: '.hidden', data: Buffer.from('h') }, { name: 'sub\\..\\..\\up.txt', data: Buffer.from('u') }, { name: 'ok/fine.txt', data: Buffer.from('fine') }]));
    r = await call('filesUnzip', { root: 'documents', rel: 'evil.zip' });
    zj = await jobDone(r.data?.job?.id);
    const ev = path.join(D, 'evil');
    ok('unzip: names that climb out or name a drive are left out; nothing lands outside', zj && zj.state === 'done' && !has(path.join(home, 'escaped.txt')) && !has(path.join(tmp, 'escaped.txt')) && !has(path.join(D, 'escaped.txt')) && !has(path.join(D, 'up.txt')) && has(path.join(ev, 'ok', 'fine.txt')), zj && (zj.error || zj.result));
    ok('unzip: a program comes out as .txt, a hidden name made visible', has(path.join(ev, 'run.bat.txt')) && !has(path.join(ev, 'run.bat')) && !fs.readdirSync(ev).some((f) => f.startsWith('.')), fs.readdirSync(ev));
    // a zip bomb: says 10 bytes, unpacks to 5 MB
    w(path.join(D, 'bomb.zip'), mkZip([{ name: 'small.txt', data: Buffer.alloc(5 * 1024 * 1024, 0x41), raw: 10 }]));
    r = await call('filesUnzip', { root: 'documents', rel: 'bomb.zip' });
    zj = await jobDone(r.data?.job?.id);
    ok('unzip: a zip bomb is stopped and its half-made folder taken away', zj && zj.state === 'failed' && /bigger than it says|damaged/.test(zj.error || '') && !has(path.join(D, 'bomb')), zj && (zj.error || zj.state));
    w(path.join(D, 'notzip.zip'), 'just text');
    ok('unzip: not a zip is a plain refusal', /isn't a zip/.test(await refused('filesUnzip', { root: 'documents', rel: 'notzip.zip' })));
    ok('unzip: only .zip files', /only \.zip/.test(await refused('filesUnzip', { root: 'documents', rel: 'latin.cue' })));
    // a table of contents that claims 3 GB is refused without reading it into memory
    const liar = mkZip([{ name: 'a.txt', data: Buffer.from('a') }]); liar.writeUInt32LE(3 * 1024 ** 3, liar.length - 10);
    w(path.join(D, 'liar.zip'), liar);
    ok('unzip: a zip lying about its table of contents is refused at once', /damaged/.test(await refused('filesUnzip', { root: 'documents', rel: 'liar.zip' })));
    w(path.join(D, 'deep.zip'), mkZip([{ name: `${'d/'.repeat(30)}deep.txt`, data: Buffer.from('deep') }, { name: 'top.txt', data: Buffer.from('top') }]));
    r = await call('filesUnzip', { root: 'documents', rel: 'deep.zip' });
    zj = await jobDone(r.data?.job?.id);
    ok('unzip: a 30-folder-deep path is left out, the rest comes out', zj && zj.state === 'done' && has(path.join(D, 'deep', 'top.txt')) && !has(path.join(D, 'deep', 'd')), zj && (zj.error || zj.result));
    let marked = ''; try { marked = fs.readFileSync(path.join(D, 'deep', 'top.txt:Zone.Identifier'), 'utf8'); } catch {}
    ok('unzip: what comes out is marked "from the internet"', /ZoneId=3/.test(marked), marked);
    w(path.join(D, 'Two', 'x.txt'), 'one'); w(path.join(D, 'Three', 'x.txt'), 'two');
    r = await call('filesZip', [{ root: 'documents', rel: 'Two/x.txt' }, { root: 'documents', rel: 'Three/x.txt' }]);
    zj = await jobDone(r.data?.job?.id);
    const twoNames = zj?.result ? (await require('../src/phone-zip').readZip(path.join(D, ...zj.result.rel.split('/')))).entries.map((e) => e.name).sort() : [];
    ok('zip: two picked files with the same name become x.txt and x (2).txt', JSON.stringify(twoNames) === JSON.stringify(['x (2).txt', 'x.txt']), twoNames);
    ok('zip: no working files left', !names(D).some((f) => /\.part$/.test(f)));

    // ---------- 30 days on: the Recycle Bin ----------
    await call('filesDelete', [{ root: 'documents', rel: 'run.bat.txt' }]);
    const before = (await call('filesTrashList')).data.items.length;
    clock += 31 * 864e5;
    const sw = await call('filesTrashSweep');
    ok('after 30 days the phone-trash goes to the Recycle Bin (pretend), nothing outside the trash', sw.ok && sw.data.binned === before && binned.length === before && binned.every((p) => p.toLowerCase().startsWith(fs.realpathSync.native(home).toLowerCase()) && p.includes(phoneManage.TRASH)), { sw, binned, before });
    ok('and RECENTLY DELETED is empty', (await call('filesTrashList')).data.items.length === 0);
    ok('the laptop says so', toasts.some((t) => /RECYCLE BIN/.test(t)));
    // a fresh start reads RECENTLY DELETED back from the trash folders themselves
    await call('filesDelete', [{ root: 'pictures', rel: 'pic.jpg' }]);
    manage._reset();
    ok('RECENTLY DELETED survives a restart (read from the trash folders)', (await call('filesTrashList')).data.items.some((x) => x.name === 'pic.jpg' && x.root === 'pictures'));
    // the phone link: no key, nothing
    const nokey = await req(PORT, 'POST', '/api/call', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'filesDelete', args: [[{ root: 'documents', rel: 'latin.cue' }]] }) });
    ok('without the pairing key: refused', nokey.status === 401 && has(path.join(D, 'latin.cue')));
    ok('the files outside were never touched', fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8') === 'outside');
  } catch (e) { fails++; console.log('FAIL  crashed', e.stack); }
  remote.stop(); jobs.stopAll(); await wait(300);
  try { if (junction) fs.unlinkSync(path.join(D, 'Escape')); } catch {}
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})();
