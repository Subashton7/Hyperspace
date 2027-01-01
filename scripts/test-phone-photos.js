// CHECK MY PHOTOS on the phone page, off-screen: the real phone server (127.0.0.1:7792) over a throwaway Pictures folder, the page in a
// hidden 375x812 window, "picked" photos made up inside the page (made-up bytes, nobody's photos). Nothing opens on screen.
//   QUIET=1 npx electron scripts/test-phone-photos.js [screenshots folder]
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { Remote } = require('../src/remote');
const phoneFiles = require('../src/phone-files');
const shots = process.argv.slice(2).filter((a) => !a.startsWith('-') && !/test-phone-photos/.test(a))[0];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-photos-'));
app.setPath('userData', path.join(tmp, 'profile'));
const home = path.join(tmp, 'home'); for (const d of ['Music', 'Documents', 'Downloads', 'Pictures']) fs.mkdirSync(path.join(home, d), { recursive: true });
const stamp = path.join(tmp, 'last-good-backup.txt');
const PORT = 7792, KEY = 'k'.repeat(32), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0; const ok = (name, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', name, c ? '' : x); };
const files = phoneFiles({ home, stateFile: path.join(tmp, 'state.json'), driveStamp: stamp });
let checkCalls = 0, busyOnce = 1, sockets = new Set();
const api = { ...files.api, photosCheck: async (l) => { checkCalls++; return files.api.photosCheck(l); }, perf: async () => ({ cpu: 5, mem: { used: 1, total: 2 } }), getState: async () => ({}) };
const wrapped = { ...files, uploadPhoto: async (...a) => { if (busyOnce-- > 0) throw new Error('another upload is still going: try again in a moment'); return files.uploadPhoto(...a); } };
const mkRemote = () => new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api, files: wrapped });
function post(buf, name, taken) { return new Promise((res, rej) => { const r = http.request({ host: '127.0.0.1', port: PORT, method: 'POST', path: '/files/photo', headers: { 'X-HS-Key': KEY, 'Content-Type': 'image/jpeg', 'X-HS-Name': encodeURIComponent(name), 'X-HS-Taken': String(taken) } }, (s) => { const b = []; s.on('data', (c) => b.push(c)); s.on('end', () => res(JSON.parse(Buffer.concat(b)))); }); r.on('error', rej); r.end(buf); }); }
const march = new Date(2025, 2, 14).getTime();
const jpg = (len, fill) => Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(len, fill)]);

app.whenReady().then(async () => {
  let r = mkRemote(); await r.start(PORT, KEY, '127.0.0.1'); r.server.on('connection', (s) => sockets.add(s));
  const BK = path.join(home, 'Pictures', 'iPhone Backup', '2025-03');
  busyOnce = 0;
  const A = jpg(3000, 1), B = jpg(4000, 2), C = jpg(2500, 3);
  for (const [b, nm] of [[A, 'IMG_0001.JPG'], [B, 'IMG_0002.HEIC'], [C, 'IMG_0003.JPG']]) await post(b, nm, march);
  const d = new Date(Date.now() - 3 * 864e5), p2 = (x) => String(x).padStart(2, '0');
  fs.writeFileSync(stamp, `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`);
  const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  const errs = []; w.webContents.on('console-message', (e) => { const m = e.message || ''; if (e.level === 'error' && /Uncaught|SyntaxError|TypeError|ReferenceError/.test(m)) errs.push(m); });
  const js = (s) => w.webContents.executeJavaScript(s);
  const click = (s) => js(`(()=>{const b=document.querySelector(${JSON.stringify(s)});if(b)b.click();return !!b})()`);
  const vis = (s) => js(`!!document.querySelector(${JSON.stringify(s)})?.getClientRects().length`);
  const txt = (s) => js(`document.querySelector(${JSON.stringify(s)})?.innerText||''`);
  const shot = async (name) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); w.webContents.invalidate(); await wait(500); fs.writeFileSync(path.join(shots, `${name}.png`), (await w.webContents.capturePage()).toPNG()); };
  const load = async (q = '') => { await w.loadURL(`http://127.0.0.1:${PORT}/renderer/phone.html?mode=laptop${q}#k=${KEY}`); await wait(3500); };
  // "pick" made-up photos: [name, size, fill, lastModified]
  const pickFiles = (list) => js(`(()=>{const dt=new DataTransfer();for(const [n,s,f,t] of ${JSON.stringify(list)}){const b=new Uint8Array(s).fill(f);b.set([0xff,0xd8,0xff,0xe0]);dt.items.add(new File([b],n,{type:'image/jpeg',lastModified:t}))}const p=document.querySelector('#ph-pick');p.files=dt.files;p.dispatchEvent(new Event('change'))})()`);
  const until = async (f, ms = 20000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await wait(250); } return false; };
  try {
    await load();
    // ---- the cards: home (laptop mode), PHONE vitals, FILES
    await js(`PhoneUI.show('files')`); await wait(1500); await js(`PhoneUI.show('home')`); await wait(1500);
    ok('home page has the CHECK MY PHOTOS button', await vis('#ph-home-a [data-ph="check"]'));
    ok('home card shows the drive line with the photos newer than it', /DRIVE · last good backup/.test(await txt('#ph-home-a')) && /newer than that backup: plug in the drive and run Back Up Laptop/.test(await txt('#ph-home-a')), await txt('#ph-home-a'));
    await shot('photos-home');
    await js(`PhoneUI.show('files')`); await wait(1200);
    ok('FILES has CHECK MY PHOTOS and BACK UP PHOTOS', await vis('#fx-ph-check') && await vis('#fx-ph-go'));
    await shot('photos-files');
    await click('#fx-ph-check'); await wait(500);
    ok('the sheet opens with the instruction and the honest scope line', await vis('#ph-sheet') && /Select All/.test(await txt('#ph-b')) && /not your whole library/.test(await txt('#ph-b')), await txt('#ph-b'));
    await shot('photos-intro');
    // ---- 3 there, 1 converted, 1 new
    await pickFiles([['IMG_0001.JPG', A.length, 1, march], ['IMG_0002.HEIC', B.length, 2, march], ['IMG_0003.JPG', C.length, 3, march], ['IMG_0002.JPG', 3100, 7, march], ['IMG_0500.JPG', 2222, 5, march]]);
    ok('result: 1 missing', await until(async () => /1 MISSING/.test(await txt('#ph-b'))), await txt('#ph-b'));
    const t1 = await txt('#ph-b');
    ok('result says 3 on the laptop, 1 probably, 1 missing', /FOUND BY NAME \+ SIZE\s*3/.test(t1) && /PROBABLY THERE\s*1/.test(t1) && /MISSING\s*1/.test(t1), t1);
    ok('never claims "all your photos"', !/all your photos/i.test(await txt('#sheetless') + t1));
    ok('BACK THEM UP (1) and the probables button', await vis('#ph-send') && /\(1\)/.test(await txt('#ph-send')) && await vis('#ph-sendlikely'));
    await shot('photos-result');
    // ---- send: the laptop says "busy" once, the phone waits and tries again; then the disk is looked at again
    busyOnce = 1;
    await click('#ph-send');
    ok('sent, looked at again, VERIFIED', await until(async () => /VERIFIED/.test(await txt('#ph-b')), 30000), await txt('#ph-b'));
    ok('the busy answer was not counted as a failure', !/could not go/.test(await txt('#ph-b')));
    ok('the photo really is on the laptop disk with the right size', fs.existsSync(path.join(BK, 'IMG_0500.JPG')) && fs.statSync(path.join(BK, 'IMG_0500.JPG')).size === 2222);
    await shot('photos-done');
    // home card remembers
    await click('#ph-close2'); await js(`PhoneUI.show('home')`); await wait(1200);
    ok('home card shows the last check', /LAST CHECK/.test(await txt('#ph-home-a')) && /5 picked/.test(await txt('#ph-home-a')), await txt('#ph-home-a'));
    // ---- all there
    await click('#ph-home-a [data-ph="check"]'); await wait(300);
    await pickFiles([['IMG_0001.JPG', A.length, 1, march], ['IMG_0500.JPG', 2222, 5, march]]);
    ok('everything picked is there: ALL FOUND, with the sentence', await until(async () => /ALL FOUND/.test(await txt('#ph-b'))) && /All 2 you picked have a file of the same name and the same size/.test(await txt('#ph-b')), await txt('#ph-b'));
    ok('no send button when nothing is missing', !(await vis('#ph-send')));
    await js(`document.querySelector('#ph-x').click()`);
    // ---- a deleted photo counts as missing again
    fs.unlinkSync(path.join(BK, 'IMG_0500.JPG'));
    await click('[data-ph="check"]'); await wait(300);
    await pickFiles([['IMG_0500.JPG', 2222, 5, march]]);
    ok('recorded earlier but deleted since: MISSING', await until(async () => /1 MISSING/.test(await txt('#ph-b'))), await txt('#ph-b'));
    await js(`document.querySelector('#ph-x').click()`);
    // ---- thousands in batches, with progress
    await js(`PhonePhotos.open(false)`); await wait(300);
    const c0 = checkCalls;
    await pickFiles(Array.from({ length: 700 }, (_, i) => [`IMG_${8000 + i}.JPG`, 100 + i, 9, march]));
    ok('700 picked: checked in three batches', await until(async () => /700 MISSING/.test(await txt('#ph-b')), 30000) && checkCalls - c0 === 3, `${checkCalls - c0} ${await txt('#ph-b')}`);
    await js(`document.querySelector('#ph-x').click()`);
    // ---- the laptop is lost while sending: it pauses and carries on by itself
    busyOnce = 0;
    await js(`PhonePhotos.open(false)`); await wait(300);
    await pickFiles([['IMG_0600.JPG', 1500, 6, march], ['IMG_0601.JPG', 1600, 6, march]]);
    await until(async () => /2 MISSING/.test(await txt('#ph-b')));
    r.stop(); sockets.forEach((s) => s.destroy()); await wait(300);
    await click('#ph-send');
    ok('laptop lost: the page says it is waiting and carrying on', await until(async () => /lost the laptop/.test(await txt('#ph-b')), 15000), await txt('#ph-b'));
    r = mkRemote(); await r.start(PORT, KEY, '127.0.0.1'); r.server.on('connection', (s) => sockets.add(s));
    ok('laptop back: it carries on by itself and verifies', await until(async () => /VERIFIED/.test(await txt('#ph-b')), 40000), await txt('#ph-b'));
    ok('both are on the laptop disk', fs.existsSync(path.join(BK, 'IMG_0600.JPG')) && fs.existsSync(path.join(BK, 'IMG_0601.JPG')));
    await js(`document.querySelector('#ph-close2').click()`);
    // ---- the stop button
    await js(`PhonePhotos.open(false)`); await wait(300);
    await pickFiles([['IMG_0700.JPG', 1500, 8, march]]);
    await until(async () => /1 MISSING/.test(await txt('#ph-b')));
    ok('nothing wider than the phone', await js(`document.querySelector('#ph-b').scrollWidth<=document.querySelector('#ph-b').clientWidth+1`));
    ok('buttons are thumb size', await js(`[...document.querySelectorAll('#ph-b button')].every(b=>b.offsetHeight>=44)`));
    ok('no page errors', !errs.length, errs.join('\n'));
  } catch (e) { bad++; console.log('FAIL ', e.stack); }
  console.log(bad ? `${bad} FAILED of ${n}` : `ALL ${n} PASS`); app.exit(bad ? 1 : 0);
});
