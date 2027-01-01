// CHECK MY PHOTOS, server side, off-screen: real folders in a temp dir + the real phone-link server on 127.0.0.1 (no Electron).
// A photo only counts as THERE when its file is really on disk with the right size. node scripts/test-phone-photocheck.js
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { Remote } = require('../src/remote');
const phoneFiles = require('../src/phone-files');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-pcheck-'));
const home = path.join(tmp, 'home');
for (const d of ['Music', 'Documents', 'Downloads', 'Pictures']) fs.mkdirSync(path.join(home, d), { recursive: true });
const stamp = path.join(tmp, 'last-good-backup.txt');
const KEY = 'k'.repeat(32);
const files = phoneFiles({ home, stateFile: path.join(tmp, 'state.json'), driveStamp: stamp });
const remote = new Remote({ root: path.join(__dirname, '..'), api: { ...files.api }, files });
let fails = 0, n = 0;
const ok = (name, c, x = '') => { n++; if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${name}${c ? '' : '  ' + x}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function req(port, method, p, { headers = {}, body } = {}) {
  return new Promise((res, rej) => { const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (s) => { const b = []; s.on('data', (c) => b.push(c)); s.on('end', () => res({ status: s.statusCode, body: Buffer.concat(b) })); }); r.on('error', rej); if (body) r.write(body); r.end(); });
}
const call = async (port, name, ...args) => JSON.parse((await req(port, 'POST', '/api/call', { headers: { 'X-HS-Key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) })).body);
(async () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  await remote.start(port, KEY, '127.0.0.1');
  const BK = path.join(home, 'Pictures', 'iPhone Backup');
  const mk = (n0, len, fill, head = 'ffd8ffe0') => Buffer.concat([Buffer.from(head, 'hex'), Buffer.alloc(len, fill)]);
  const heic = (len, fill) => Buffer.concat([Buffer.from('00000018', 'hex'), Buffer.from('ftypheic'), Buffer.alloc(len, fill)]);
  const photo = (body, name, taken, type = 'image/jpeg') => req(port, 'POST', '/files/photo', { headers: { 'X-HS-Key': KEY, 'Content-Type': type, 'X-HS-Name': encodeURIComponent(name), 'X-HS-Taken': String(taken) }, body }).then((r) => JSON.parse(r.body.toString()));
  const march = new Date(2025, 2, 14).getTime(), april = new Date(2025, 3, 2).getTime();
  const A = mk(1, 3000, 1), B = heic(4000, 2), C = mk(3, 2500, 3);
  ok('three photos go over', (await photo(A, 'IMG_0001.JPG', march)).ok && (await photo(B, 'IMG_0002.HEIC', march, 'image/heic')).ok && (await photo(C, 'IMG_0003.JPG', april)).ok);
  const chk = async (list) => (await call(port, 'photosCheck', list));
  let r = await chk([['IMG_0001.JPG', A.length, march], ['IMG_0002.HEIC', B.length, march], ['IMG_0003.JPG', C.length, april], ['IMG_0099.JPG', 123, march]]);
  ok('what is on disk with the right size is THERE; the stranger is MISSING', r.ok && r.data.r === '0002', JSON.stringify(r));
  ok('the answer is one character per photo: no names, no paths', /^[012]+$/.test(r.data.r) && !/Pictures|iPhone Backup|IMG_/.test(JSON.stringify(r)));
  // iOS hands over the JPEG of a photo saved as HEIC: same name, other ending and size, same month: LIKELY, not THERE
  r = await chk([['IMG_0002.JPG', 3100, march], ['IMG_0002.JPG', 3100, april], ['IMG_0002.JPG', 3100, 0]]);
  ok('a converted copy (other ending and size, same month) is LIKELY', r.data.r[0] === '1', JSON.stringify(r));
  ok('same name in another month, or no date, is not called likely', r.data.r.slice(1) === '22', JSON.stringify(r));
  ok('same name + exact size, only the ending differs: THERE (the file is the same size)', (await chk([['IMG_0001.PNG', A.length, march]])).data.r === '0');
  // recorded but the file is gone
  fs.unlinkSync(path.join(BK, '2025-03', 'IMG_0001.JPG'));
  r = await chk([['IMG_0001.JPG', A.length, march]]);
  ok('remembered but deleted: MISSING (not "already backed up")', r.data.r === '2', JSON.stringify(r));
  // sending it again must keep the new copy: the old record must not make it a duplicate
  const again = await photo(A, 'IMG_0001.JPG', march);
  ok('sending the deleted photo again is kept, not dropped as a duplicate', again.ok && !again.dup && fs.existsSync(path.join(BK, '2025-03', 'IMG_0001.JPG')), JSON.stringify(again));
  ok('and it is THERE again', (await chk([['IMG_0001.JPG', A.length, march]])).data.r === '0');
  // changed on disk (size differs)
  fs.writeFileSync(path.join(BK, '2025-03', 'IMG_0001.JPG'), 'cut short');
  ok('a file cut short (size differs) is not THERE', (await chk([['IMG_0001.JPG', A.length, march]])).data.r !== '0');
  fs.writeFileSync(path.join(BK, '2025-03', 'IMG_0001.JPG'), A);
  // filed somewhere else under Pictures
  fs.mkdirSync(path.join(home, 'Pictures', 'Holiday'), { recursive: true });
  fs.renameSync(path.join(BK, '2025-04', 'IMG_0003.JPG'), path.join(home, 'Pictures', 'Holiday', 'IMG_0003.JPG'));
  files.refresh(); await wait(600);
  ok('moved to another Pictures folder: still THERE (found by name + size)', (await chk([['IMG_0003.JPG', C.length, april]])).data.r === '0');
  const dupe = await photo(C, 'IMG_0003.JPG', april);
  ok('sending a photo that was filed elsewhere is a duplicate, not a second copy', dupe.ok && dupe.dup === true && !fs.existsSync(path.join(BK, '2025-04', 'IMG_0003.JPG')), JSON.stringify(dupe));
  // same name and size, DIFFERENT content, filed elsewhere: never dropped on name + size alone
  const D = Buffer.from(C); D[D.length - 1] ^= 0xff; D[10] ^= 0x55;
  const other = await photo(D, 'IMG_0003.JPG', april);
  ok('same name and size but different content is kept', other.ok && !other.dup && fs.existsSync(path.join(BK, '2025-04', 'IMG_0003.JPG')), JSON.stringify(other));
  ok('and the file kept has the new content', Buffer.compare(fs.readFileSync(path.join(BK, '2025-04', 'IMG_0003.JPG')), D) === 0);
  ok('the filed-away copy was left alone', Buffer.compare(fs.readFileSync(path.join(home, 'Pictures', 'Holiday', 'IMG_0003.JPG')), C) === 0);
  fs.unlinkSync(path.join(BK, '2025-04', 'IMG_0003.JPG')); files.refresh(); await wait(600);
  // same first 64 KB and size, different later bytes: kept; byte-for-byte identical: dropped
  const BIGA = Buffer.alloc(200000, 7), BIGB = Buffer.from(BIGA); BIGB[190000] = 9;
  const up1 = await photo(BIGA, 'IMG_7777.JPG', march), up2 = await photo(BIGB, 'IMG_7777.JPG', march);
  ok('same first 64 KB and size but different later bytes: both kept', up1.ok && up2.ok && !up2.dup, JSON.stringify([up1, up2]));
  const up3 = await photo(BIGA, 'IMG_7777.JPG', march);
  ok('byte-for-byte identical is dropped', up3.ok && up3.dup === true, JSON.stringify(up3));
  // moved OUT of Pictures: missing
  fs.renameSync(path.join(home, 'Pictures', 'Holiday', 'IMG_0003.JPG'), path.join(tmp, 'IMG_0003.JPG'));
  files.refresh(); await wait(600);
  ok('moved out of Pictures: MISSING', (await chk([['IMG_0003.JPG', C.length, april]])).data.r === '2');
  // limits and bad input
  ok('more than a batch is refused', !(await chk(Array.from({ length: 301 }, (_, i) => [`a${i}.jpg`, 1, march]))).ok);
  r = await chk([['', 5, march], [5, 5], ['x.jpg', -1], ['x.jpg', 1.5], ['x.jpg', 'big'], null, 'text', ['a'.repeat(300) + '.jpg', 5, march]]);
  ok('bad entries are MISSING, nothing breaks', r.ok && r.data.r === '22222222', JSON.stringify(r));
  ok('a path-like name only looks the name up', (await chk([['../../../../Windows/win.ini', 5, march]])).data.r === '2');
  ok('needs the pairing key', (await req(port, 'POST', '/api/call', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'photosCheck', args: [[]] }) })).status === 401);
  // thousands in batches
  const big = Array.from({ length: 1500 }, (_, i) => [`IMG_${5000 + i}.JPG`, 1000 + i, march]);
  let there = 0; const t0 = Date.now();
  for (let i = 0; i < big.length; i += 300) there += ((await chk(big.slice(i, i + 300))).data.r.match(/0/g) || []).length;
  ok('1500 checked in five batches, none invented as THERE', there === 0 && Date.now() - t0 < 15000, `${there} ${Date.now() - t0} ms`);
  // the drive line
  let st = (await call(port, 'photosStatus')).data;
  ok('no stamp file: no drive line', st.drive === null, JSON.stringify(st.drive));
  const t = new Date(Date.now() - 2 * 864e5), p2 = (x) => String(x).padStart(2, '0');
  fs.writeFileSync(stamp, `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())} ${p2(t.getHours())}:${p2(t.getMinutes())}\r\n`);
  st = (await call(port, 'photosStatus')).data;
  ok('stamp read: when, days ago, and the photos newer than it', st.drive && Math.abs(st.drive.at - t.setSeconds(0, 0)) < 61000 && st.drive.days === 2 && st.drive.newer >= 2, JSON.stringify(st.drive));
  const before = st.drive.newer;
  await photo(mk(9, 900, 9), 'IMG_7000.JPG', Date.now());
  st = (await call(port, 'photosStatus')).data;
  ok('a photo that arrives after the backup is counted at once', st.drive.newer === before + 1, `${before} -> ${st.drive && st.drive.newer}`);
  ok('the drive path is not sent to the phone', !/last-good|tools|backup\\/i.test(JSON.stringify(st).replace(/iPhone Backup/g, '')));
  fs.writeFileSync(stamp, 'garbage'); ok('a stamp that makes no sense: no line', (await call(port, 'photosStatus')).data.drive === null);
  fs.unlinkSync(stamp); ok('stamp gone: no line', (await call(port, 'photosStatus')).data.drive === null);
  const noCfg = phoneFiles({ home, stateFile: path.join(tmp, 'state.json') });
  ok('no path configured: no line, nothing read', (await noCfg.api.photosStatus()).drive === null);
  ok('laptop file count of the backup folder is given', typeof st.laptopFiles === 'number' && st.laptopFiles >= 3, String(st.laptopFiles));
  remote.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); remote.stop(); process.exit(1); });
