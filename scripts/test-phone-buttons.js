// ONE-TAP BUTTONS check (src/phone-buttons.js + the JOBS queue in src/phone-jobs.js), no Electron. Lock, sleep,
// back up and open are pretend (nothing happens on the laptop); scripts are tiny throwaway .ps1 / .bat files run
// hidden in a temp folder.   node scripts/test-phone-buttons.js
const fs = require('fs');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`PASS  ${m}`); } else { fail++; console.log(`FAIL  ${m}`); } };
const rejects = async (fn, re, m) => { try { await fn(); ok(false, m); } catch (e) { ok(re.test(e.message), `${m} (${e.message})`); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-buttons-'));
const home = path.join(tmp, 'home'), tools = path.join(tmp, 'my tools');
for (const d of ['Music', 'Documents', 'Downloads', 'Pictures']) fs.mkdirSync(path.join(home, d), { recursive: true });
fs.mkdirSync(tools);
const marker = path.join(tmp, 'ran.txt');
const good = path.join(tools, 'hello.ps1');
fs.writeFileSync(good, `Set-Content -LiteralPath '${marker}' -Value 'ran'\n`);
const bad = path.join(tools, 'fails.ps1'); fs.writeFileSync(bad, 'exit 3\n');
const slow = path.join(tools, 'slow.ps1'); fs.writeFileSync(slow, 'Start-Sleep -Seconds 60\n');
const bat = path.join(tools, 'hi there.bat'); fs.writeFileSync(bat, `@echo off\r\necho bat> "${path.join(tmp, 'bat.txt')}"\r\n`);
const disk = path.join(tools, 'disk-check.ps1'); fs.writeFileSync(disk, 'Write-Output report\n');
const inDownloads = path.join(home, 'Downloads', 'evil.ps1'); fs.writeFileSync(inDownloads, 'exit 0\n');

const did = []; const toasts = [];
const files = require('../src/phone-files')({ home, stateFile: path.join(tmp, 'pf.json') });
const events = [];
const jobs = require('../src/phone-jobs')({ files, ffmpeg: () => null, send: (ev, d) => events.push(d) });
let config = {};
let nextPick = null;
const B = require('../src/phone-buttons')({
  getCfg: () => config.phoneButtons, setCfg: (c) => { config.phoneButtons = JSON.parse(JSON.stringify(c)); },
  jobs, notify: (m) => toasts.push(m), diskCheck: disk, sleepDelay: 200,
  fenced: () => ['Music', 'Documents', 'Downloads', 'Pictures'].map((d) => path.join(home, d)),
  actions: { lock: async () => did.push('lock'), sleep: async () => did.push('sleep'), backupNotes: async () => did.push('backup'), openPath: async (p) => did.push(`open:${path.basename(p)}`) },
});
const pick = async () => nextPick;
const done = async (r) => { for (let i = 0; i < 200; i++) { const j = jobs._jobs.get(r.id); if (j && j.end) return j; await wait(100); } return jobs._jobs.get(r.id); };

(async () => {
  // off by default: the phone sees nothing and can press nothing
  let l = B.phone.buttonsList();
  ok(l.on === false && l.list.length === 0, 'off by default: the phone sees no buttons');
  const lv = B.laptop.buttonsGet();
  ok(lv.list.map((b) => b.kind).join(',') === 'lock,sleep,backup,diskcheck', 'starter buttons: lock, sleep, back up notes, disk check');
  await rejects(() => B.phone.buttonRun(lv.list[0].id), /off on the laptop/, 'off: a press is refused');
  B.laptop.buttonsOn(true);
  l = B.phone.buttonsList();
  ok(l.on && l.list.length === 4 && l.list.every((b) => Object.keys(b).sort().join() === 'icon,id,label'), 'on: the phone gets id, label, icon only (no paths, no commands)');
  ok(!JSON.stringify(l).includes(tools), 'no laptop paths in the phone list');

  const id = (kind) => B.laptop.buttonsGet().list.find((b) => b.kind === kind).id;
  let j = await done(B.phone.buttonRun(id('lock')));
  ok(j.state === 'done' && did.includes('lock') && toasts.some((t) => /PHONE PRESSED · LOCK LAPTOP/.test(t)), 'LOCK: runs as a job, laptop gets a notice');
  j = await done(B.phone.buttonRun(id('backup')));
  ok(j.state === 'done' && did.includes('backup'), 'BACK UP NOTES: runs');
  j = await done(B.phone.buttonRun(id('sleep')));
  ok(j.state === 'done' && !did.includes('sleep'), 'SLEEP: the job says done first…');
  await wait(1900); ok(did.includes('sleep'), '…and the laptop sleeps a moment later');
  did.length = 0;
  const sl = B.phone.buttonRun(id('sleep')); await wait(50); jobs.api.jobCancel(sl.id);
  j = await done(sl); await wait(1900);
  ok(j.state === 'cancelled' && !did.includes('sleep'), 'SLEEP can be cancelled in its first seconds');
  j = await done(B.phone.buttonRun(id('diskcheck')));
  ok(j.state === 'done' && /finished/.test(j.note), 'DISK CHECK: the script runs (hidden), finished');
  await rejects(() => B.phone.buttonRun('nope'), /gone/, 'an unknown id is refused');
  await rejects(() => B.phone.buttonRun({ toString: () => 'x' }), /gone/, 'a non-string id is refused');

  // custom: a picked script, pinned by fingerprint
  nextPick = good; await B.laptop.buttonsAdd('script', 'HELLO', pick);
  j = await done(B.phone.buttonRun(id('script')));
  ok(j.state === 'done' && fs.existsSync(marker), 'custom script: runs unchanged');
  fs.appendFileSync(good, '# changed\n');
  ok(B.laptop.buttonsGet().list.find((b) => b.kind === 'script').changed, 'changed script: the laptop card says so');
  j = await done(B.phone.buttonRun(id('script')));
  ok(j.state === 'failed' && /changed since/.test(j.error), 'changed script: refused until OKed on the laptop');
  B.laptop.buttonsTrust(id('script')); fs.unlinkSync(marker);
  j = await done(B.phone.buttonRun(id('script')));
  ok(j.state === 'done' && fs.existsSync(marker), 'OKed again: runs');

  nextPick = inDownloads;
  await rejects(() => B.laptop.buttonsAdd('script', '', pick), /can.t be a button/, 'a script inside Downloads (phone can write there) is refused');
  nextPick = path.join(home, 'Downloads');
  await B.laptop.buttonsAdd('open', '', pick);
  ok(B.laptop.buttonsGet().list.some((b) => b.kind === 'open' && b.label === 'DOWNLOADS'), 'OPEN a folder (even Downloads): allowed, named after it');
  j = await done(B.phone.buttonRun(B.laptop.buttonsGet().list.find((b) => b.kind === 'open').id));
  ok(j.state === 'done' && did.includes('open:Downloads'), 'OPEN: opened (pretend)');
  nextPick = path.join(tmp, 'notes.txt'); fs.writeFileSync(nextPick, 'x');
  await rejects(() => B.laptop.buttonsAdd('script', '', pick), /\.ps1, \.bat/, 'a .txt is not a script');
  await rejects(() => B.laptop.buttonsAdd('format-c', '', pick), /not a button kind/, 'unknown kind refused');

  // failing, slow (cancel), .bat in a folder with a space
  nextPick = bad; await B.laptop.buttonsAdd('script', 'FAILS', pick);
  j = await done(B.phone.buttonRun(B.laptop.buttonsGet().list.find((b) => b.label === 'FAILS').id));
  ok(j.state === 'failed' && /code 3/.test(j.error), 'a script that fails: FAILED with its code');
  nextPick = bat; await B.laptop.buttonsAdd('script', 'BAT', pick);
  j = await done(B.phone.buttonRun(B.laptop.buttonsGet().list.find((b) => b.label === 'BAT').id));
  ok(j.state === 'done' && fs.existsSync(path.join(tmp, 'bat.txt')), '.bat in a folder with a space: runs');
  nextPick = slow; await B.laptop.buttonsAdd('script', 'SLOW', pick);
  const r = B.phone.buttonRun(B.laptop.buttonsGet().list.find((b) => b.label === 'SLOW').id);
  await wait(1500); jobs.api.jobCancel(r.id);
  j = await done(r);
  ok(j.state === 'cancelled', 'CANCEL stops a running script');

  // the laptop editor: rename, move, remove
  const first = B.laptop.buttonsGet().list[0].id;
  B.laptop.buttonsRename(first, 'LOCK IT <b>');
  ok(B.laptop.buttonsGet().list[0].label === 'LOCK ITb' || B.laptop.buttonsGet().list[0].label === 'LOCK IT b', 'rename (no < > kept)');
  B.laptop.buttonsMove(first, 1); ok(B.laptop.buttonsGet().list[1].id === first, 'move down');
  B.laptop.buttonsRemove(first); ok(!B.laptop.buttonsGet().list.some((b) => b.id === first), 'remove');
  ok(!('buttonsAdd' in B.phone) && !('buttonsOn' in B.phone), 'the phone object has only buttonsList and buttonRun');
  B.laptop.buttonsOn(false); await rejects(() => B.phone.buttonRun(B.laptop.buttonsGet().list[0].id), /off/, 'switched off again: refused');

  console.log(`\n${pass}/${pass + fail} passed`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL  crashed: ' + (e.stack || e)); process.exit(1); });
