// Safety rules that must keep holding: camera switch, note attachments, old password copies, phone login and links, CLAUDE's
// "allow for this chat", and the public build check. Plain node, made-up data in a throwaway folder, nothing real is touched.
//   node scripts/test-safety-rules.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-rules-'));
let n = 0, bad = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${x}`); };
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

async function camera() {
  const hw = require('../src/hardware');
  let devs, allow, calls, works;
  const cam = () => ({ mic: { allow: true, mute: { muted: false, level: 1 }, apps: [] }, cam: { allow, apps: [], devices: devs.map((d) => ({ ...d })) } });
  const reset = (...st) => { devs = st.map((status, i) => ({ id: 'c' + i, name: 'Cam ' + i, status })); allow = true; calls = []; works = true; };
  hw.setCore({ online: true, status: { user: os.userInfo().username }, call: async (cmd, a) => { if (cmd === 'privacy.set') allow = a.allow; return cam(); } });
  hw.setElevatedCamHook(async (enable, ids) => { calls.push([enable, ids.join()]); if (works) for (const d of devs) if (ids.includes(d.id)) d.status = enable ? 'OK' : 'Error'; return works; });
  let s;
  reset('OK', 'Error'); s = (await hw.getState()).cam; ok('one camera off, one on: still OPEN', s.on && !s.hard);
  reset('Error', 'Error'); s = (await hw.getState()).cam; ok('every camera off: SEALED and hard', !s.on && s.hard);
  reset('OK'); s = (await hw.setCam(false, true)).cam; ok('hard kill that works says hard', !s.on && s.hard);
  reset('OK'); works = false; s = (await hw.setCam(false, true)).cam; ok('hard kill that fails does not say hard', !s.on && !s.hard);
  reset(); s = (await hw.setCam(false, true)).cam; ok('no camera list: does not say hard', process.platform === 'linux' || !s.hard);
  reset('Error'); allow = false; s = (await hw.setCam(true, false, true)).cam; ok('phone ON leaves a hard kill alone', !s.on && s.hard && !calls.length, JSON.stringify(calls));
  reset('Error'); s = (await hw.setCam(true)).cam; ok('laptop ON undoes the hard kill', s.on && calls.length === 1);
  ok('a camera without a status counts as working (Linux)', hw.camState(true, [{ id: 'v' }], []).on);
}

function attachments() {
  const { isRunnableName } = require('../src/note-files');
  for (const f of ['a.exe', 'a.EXE', 'a.exe.', 'a.exe . ', 'a.docm', 'a.xlsm', 'a.chm', 'a.msix', 'a.xll', 'a.py', 'a.iso', 'a.vhdx', 'a.rdp', 'a.jnlp', 'a.settingcontent-ms', 'a.diagcab', 'a.pdf.lnk', 'a.desktop', 'a.exe:x', 'a.wsb']) ok('refused ' + f, isRunnableName(f));
  for (const f of ['a.pdf', 'a.docx', 'a.xlsx', 'a.pptx', 'a.png', 'a.mp3', 'a.txt', 'a.exe.pdf', 'exe', 'a.zip', '']) ok('allowed ' + (f || '(no name)'), !isRunnableName(f));
}

async function oldPasswords() {
  const { NotesVault: Notes } = require('../src/notes');
  const dir = path.join(tmp, 'notes'), ssd = path.join(tmp, 'ssd'), away = path.join(tmp, 'ssd-away');
  const v = new Notes({ dir, mirrors: [ssd], autoLockMin: 0 });
  const A = 'first password 1', B = 'second password 2';
  const { recovery: r1 } = await v.create(A);
  const id = (await v.save({ notebook: 'Notes', section: 'S', title: 'T', html: 'hello' }))?.id;
  await v.syncAll();
  const bk = (d) => { try { return fs.readdirSync(path.join(d, 'vault-backups')).map((f) => path.join(d, 'vault-backups', f)); } catch { return []; } };
  const opens = async (files, how, secret) => { let c = 0; for (const f of files) { try { await v.unwrap(J(f)[how], secret); c++; } catch {} } return c; };
  const clean = (r) => r.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  // what an older version left behind: old copies on the drive too, and one from some other vault
  const first = J(path.join(dir, 'vault.json'));
  for (const d of [dir, ssd]) { fs.mkdirSync(path.join(d, 'vault-backups'), { recursive: true }); fs.writeFileSync(path.join(d, 'vault-backups', 'vault-1.json'), JSON.stringify(first)); fs.writeFileSync(path.join(d, 'vault-backups', 'vault-2.json'), JSON.stringify({ ...first, created: 'another vault' })); }
  ok('the old copy opens with the old password before the change', await opens([path.join(ssd, 'vault-backups', 'vault-1.json')], 'pw', A) === 1);
  fs.renameSync(ssd, away); // the drive is not there during the change
  v.mirrors = [ssd + '-none'];
  await v.setPassword(B);
  const same = (f) => J(f).created === first.created;
  ok('laptop: a working spare of the new lock is kept', await opens(bk(dir).filter(same), 'pw', B) >= 1);
  ok('laptop: no copy of this vault opens with the old password', await opens([path.join(dir, 'vault.json'), ...bk(dir).filter(same)], 'pw', A) === 0);
  ok('laptop: the other vault is left alone', bk(dir).some((f) => !same(f)));
  fs.rmSync(ssd + '-none', { recursive: true, force: true }); fs.renameSync(away, ssd); v.mirrors = [ssd];
  const st = await v.syncOne(ssd);
  ok('drive, plugged in later: copied fine', st.ok, st.error);
  ok('drive: no copy of this vault opens with the old password', await opens([path.join(ssd, 'vault.json'), ...bk(ssd).filter(same)], 'pw', A) === 0);
  ok('drive: the new password opens it', await opens([path.join(ssd, 'vault.json')], 'pw', B) === 1);
  const { recovery: r2 } = await v.newRecoveryKey(B); await v.syncAll();
  const all = [path.join(dir, 'vault.json'), path.join(ssd, 'vault.json'), ...bk(dir).filter(same), ...bk(ssd).filter(same)];
  ok('the old recovery key opens nothing', r1 !== r2 && await opens(all, 'rec', clean(r1)) === 0);
  v.lock('test'); v.nkey = null; v.notes.clear();
  // a copy run by a program that has not opened the vault removes nothing from the drive
  fs.writeFileSync(path.join(ssd, 'vault-backups', 'vault-3.json'), JSON.stringify(first));
  const idle = new Notes({ dir, mirrors: [ssd], autoLockMin: 0 }); await idle.syncOne(ssd); idle.stop();
  ok('drive: nothing is removed before the vault was opened', fs.existsSync(path.join(ssd, 'vault-backups', 'vault-3.json')));
  const { notes } = await v.unlock(B); ok('the page is still there with the new password', notes === 1 && (!id || v.notes.has(id)));
  await v.unlock(r2, { recovery: true }).then(() => ok('the new recovery key works', true), (e) => ok('the new recovery key works', false, e.message));
  const w = new Notes({ dir: path.join(tmp, 'restored'), mirrors: [ssd], autoLockMin: 0 });
  await w.syncOne(ssd); await w.unlock(B).then((r) => ok('a new laptop is filled from the drive', r.notes === 1), (e) => ok('a new laptop is filled from the drive', false, e.message));
  v.stop(); w.stop();
}

async function phone() {
  const { Remote } = require('../src/remote'), port = 7861;
  const r = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: {} });
  const s = await r.start(port, 'k'.repeat(24), '127.0.0.1');
  const login = (host) => new Promise((res, rej) => { const q = http.request({ host: '127.0.0.1', port, path: '/api/login', method: 'POST', headers: { host, 'x-hs-login': '1', 'content-type': 'application/json' } }, (a) => { a.resume(); a.on('end', () => res(a.statusCode)); }); q.on('error', rej); q.end('{"password":"x"}'); });
  ok('login under this laptop\'s own name is heard', await login(`127.0.0.1:${port}`) !== 403, JSON.stringify(s));
  ok('login under the laptop\'s network name is heard', await login(`${os.hostname()}:${port}`) !== 403);
  ok('login under somebody else\'s name is refused', await login(`example.com:${port}`) === 403);
  r.fileTickets.set('a', {}); r.zips.set('b', {}); r.forgetPhone('nobody');
  ok('forgetting a phone ends file and zip links', !r.fileTickets.size && !r.zips.size);
  r.stop();
}

function claude() {
  const { permKey } = require('../src/claude-perm');
  ok('another command asks again', permKey('Bash', { command: 'ls' }) !== permKey('Bash', { command: 'rm x' }) && permKey('Bash', { command: 'ls' }) === permKey('Bash', { command: 'ls' }));
  ok('the same goes for any tool that runs a command', permKey('Monitor', { command: 'a' }) !== permKey('Monitor', { command: 'b' }));
  ok('another web address asks again', permKey('WebFetch', { url: 'https://a' }) !== permKey('WebFetch', { url: 'https://b' }));
}

async function publicBuild() {
  const { check } = require('./check-public-build'), asar = await import('@electron/asar');
  const make = async (name, files) => { const src = path.join(tmp, name), out = path.join(tmp, name + '-out', 'resources'); for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true }); fs.writeFileSync(path.join(src, f), t); } fs.mkdirSync(out, { recursive: true }); await asar.createPackage(src, path.join(out, 'app.asar')); return path.dirname(out); };
  const says = (d) => check(d).then(() => 'fine', (e) => e.message);
  const pub = JSON.stringify({ publicBuild: true });
  ok('a public build passes', await says(await make('p1', { 'package.json': pub, 'src/main.js': '', 'modules/vj/personal.js': '' })) === 'fine');
  ok('a build with private add-ons is stopped', /private files/.test(await says(await make('p2', { 'package.json': pub, 'personal/x/main.js': '' }))));
  ok('a build without the public mark is stopped', /not a public copy/.test(await says(await make('p3', { 'package.json': '{}' }))));
}

(async () => {
  for (const part of [camera, attachments, oldPasswords, phone, claude, publicBuild]) { try { await part(); } catch (e) { ok(part.name + ' ran to the end', false, e.stack); } }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
})();
