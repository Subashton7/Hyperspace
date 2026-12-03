// FILES previews check (src/phone-files.js), no Electron: folders list their newest pictures from deep inside,
// filesThumbs answers only for files inside the folders, caches, caps the batch, and never shows hidden ones.
//   node scripts/test-phone-previews.js
const fs = require('fs');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`PASS  ${m}`); } else { fail++; console.log(`FAIL  ${m}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-prev-'));
const home = path.join(tmp, 'home');
for (const d of ['Music', 'Documents', 'Downloads', 'Pictures']) fs.mkdirSync(path.join(home, d), { recursive: true });
const pics = path.join(home, 'Pictures');
const deep = path.join(pics, 'Shows', '2025', 'Warehouse', 'Crowd');
fs.mkdirSync(deep, { recursive: true });
const t0 = Date.now() / 1000;
// (real first bytes: previews are only made when a file starts the way its ending says)
const JPG = Buffer.from('ffd8ffe000104a464946000101', 'hex'), PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
['a.jpg', 'b.png', 'c.jpg', 'd.jpg', 'e.jpg'].forEach((n, i) => { const f = path.join(deep, n); fs.writeFileSync(f, n.endsWith('.png') ? PNG : JPG); fs.utimesSync(f, t0 - 1000 + i * 10, t0 - 1000 + i * 10); });
fs.writeFileSync(path.join(pics, 'Shows', 'notes.txt'), 'not a picture');
fs.mkdirSync(path.join(pics, '.hidden')); fs.writeFileSync(path.join(pics, '.hidden', 'x.jpg'), 'x');
fs.writeFileSync(path.join(tmp, 'outside.jpg'), 'x');

let made = 0;
const thumb = async (file, w) => { made++; return Buffer.from(`thumb:${path.basename(file)}:${w}`); };
const F = require('../src/phone-files')({ home, stateFile: path.join(tmp, 'pf.json'), thumb });

(async () => {
  await F.api.filesSearch('warm'); // (runs the background walk once)
  let r = await F.api.filesList('pictures', '');
  const shows = r.items.find((x) => x.name === 'Shows');
  ok(shows && Array.isArray(shows.peek) && shows.peek.length === 4, 'a folder lists 4 pictures from deep inside it');
  ok(shows && shows.peek[0] === 'Shows/2025/Warehouse/Crowd/e.jpg', 'newest first');
  ok(!r.items.some((x) => x.name === '.hidden'), 'hidden folders not listed');
  ok(!JSON.stringify(r).includes('.hidden'), 'hidden pictures never offered as a peek');
  r = await F.api.filesList('pictures', 'Shows/2025');
  ok(r.items[0].peek?.length === 4, 'peeks work at every level');

  const items = [{ root: 'pictures', rel: 'Shows/2025/Warehouse/Crowd/a.jpg' }, { root: 'pictures', rel: 'Shows/notes.txt' }, { root: 'pictures', rel: '../../outside.jpg' }, { root: 'pictures', rel: '.hidden/x.jpg' }, { root: 'nope', rel: 'a.jpg' }];
  let t = await F.api.filesThumbs(items, 160);
  ok(Object.keys(t).length === 1 && t['pictures|Shows/2025/Warehouse/Crowd/a.jpg'] === `data:image/jpeg;base64,${Buffer.from('thumb:a.jpg:160').toString('base64')}`, 'a picture gets a preview; text, outside, hidden and unknown folders get none');
  t = await F.api.filesThumbs(items, 160);
  ok(made === 1, 'asked again: from memory, not made twice');
  t = await F.api.filesThumbs([{ root: 'pictures', rel: 'Shows/2025/Warehouse/Crowd/a.jpg' }], 9999);
  ok(Object.values(t)[0].includes(Buffer.from('thumb:a.jpg:160').toString('base64').slice(0, 10)), 'odd sizes fall back to 160');
  const many = Array.from({ length: 50 }, () => ({ root: 'pictures', rel: 'Shows/2025/Warehouse/Crowd/b.png' }));
  ok(Object.keys(await F.api.filesThumbs(many, 96)).length === 1 && made <= 3, 'a batch is capped (30) and repeats cost nothing');
  fs.writeFileSync(path.join(deep, 'a.jpg'), Buffer.concat([JPG, Buffer.from('changed')]));
  await F.api.filesThumbs([{ root: 'pictures', rel: 'Shows/2025/Warehouse/Crowd/a.jpg' }], 160);
  ok(made === 3, 'a changed picture gets a new preview');
  fs.writeFileSync(path.join(deep, 'fake.jpg'), 'MZ this is a program renamed');
  ok(!Object.keys(await F.api.filesThumbs([{ root: 'pictures', rel: 'Shows/2025/Warehouse/Crowd/fake.jpg' }], 160)).length && made === 3, 'a file that only pretends to be a picture never reaches the picture reader');
  const slow = require('../src/phone-files')({ home, thumb: () => new Promise(() => {}) });
  const s0 = Date.now();
  ok(Object.keys(await slow.api.filesThumbs([{ root: 'pictures', rel: 'Shows/2025/Warehouse/Crowd/c.jpg' }], 160)).length === 0 && Date.now() - s0 < 8000, 'a preview that never comes gives up after a few seconds');
  const s1 = Date.now(); await slow.api.filesThumbs([{ root: 'pictures', rel: 'Shows/2025/Warehouse/Crowd/c.jpg' }], 160);
  ok(Date.now() - s1 < 500, '…and is not tried again for a while');
  let peak = 0, now = 0;
  const busy = require('../src/phone-files')({ home, thumb: async () => { now++; peak = Math.max(peak, now); await new Promise((r) => setTimeout(r, 50)); now--; return Buffer.from('x'); } });
  const all = ['a.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'b.png'].map((n) => ({ root: 'pictures', rel: 'Shows/2025/Warehouse/Crowd/' + n }));
  await Promise.all([busy.api.filesThumbs(all, 96), busy.api.filesThumbs(all, 160), busy.api.filesThumbs(all, 320)]);
  ok(peak <= 3, 'never more than 3 previews made at once, however many calls come in (' + peak + ')');
  const none = require('../src/phone-files')({ home });
  ok(JSON.stringify(await none.api.filesThumbs(items, 160)) === '{}', 'no preview maker: nothing, no error');

  console.log(`\n${pass}/${pass + fail} passed`);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL  crashed: ' + (e.stack || e)); process.exit(1); });
