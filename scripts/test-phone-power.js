// Phone JOBS check in the real app, off-screen: a throwaway profile (phone link on, port 7792, this network trusted),
// throwaway FILES folders with a test video and pictures, the phone page in a hidden 375x812 window (HS_POWERTEST in
// src/main.js), a pretend clipboard and browser. Nothing opens on screen; the real profile, clipboard and folders are
// never touched. Optional: HS_POWER_DL=<a small public file's link> also checks a real download.
//   node scripts/test-phone-power.js [keep]     (keep = leave the screenshots folder; it is printed)
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const FF = require('../src/ffmpeg').create({}).find();
if (!FF) { console.log('SKIP  ffmpeg not found'); process.exit(0); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-power-'));
const prof = path.join(tmp, 'profile'), notes = path.join(tmp, 'notes'), home = path.join(tmp, 'home'), shots = path.join(tmp, 'shots');
for (const d of [prof, notes, shots, ...['Music', 'Documents', 'Downloads', 'Pictures'].map((x) => path.join(home, x))]) fs.mkdirSync(d, { recursive: true });
const mk = (args) => { const r = spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true }); if (r.status) throw new Error(String(r.stderr)); };
mk(['-f', 'lavfi', '-i', 'testsrc=size=1920x1080:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '4', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', path.join(home, 'Documents', 'clip.mp4')]);
mk(['-f', 'lavfi', '-i', 'testsrc=size=1600x1200', '-frames:v', '1', path.join(home, 'Pictures', 'a.jpg')]);
mk(['-f', 'lavfi', '-i', 'testsrc=size=600x900', '-frames:v', '1', path.join(home, 'Pictures', 'b.png')]);

// the network this laptop is on now, so the phone link isn't paused as "untrusted"
let ssid = '';
try { const o = execFileSync('netsh', ['wlan', 'show', 'interfaces'], { windowsHide: true, encoding: 'utf8', timeout: 8000 }); const m = /^\s*SSID\s*:\s*(.+)$/m.exec(o); if (m) ssid = m[1].trim(); } catch {}
fs.writeFileSync(path.join(prof, 'config.json'), JSON.stringify({ remote: { enabled: true, port: 7792, key: crypto.randomBytes(12).toString('hex'), trusted: [...new Set([ssid, 'wired network'].filter(Boolean))] },
  welcome: { done: true }, intro: false }, null, 1));

const env = { ...process.env, QUIET: '1', HS_SNAPSHOT: path.join(shots, 'boot.png'), HS_SNAPSHOT_DELAY: '300000', HS_USERDATA: prof, HS_NOTES_DIR: notes, HS_FILES_HOME: home, HS_POWERTEST: shots };
const electron = require('electron');
const t0 = Date.now();
const child = spawn(electron, [ROOT], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
const kill = setTimeout(() => { console.log('FAIL  timed out after 5 minutes'); try { child.kill(); } catch {} }, 300000);
child.on('exit', () => {
  clearTimeout(kill);
  let out = null;
  try { out = JSON.parse(fs.readFileSync(path.join(shots, 'power.json'), 'utf8')); } catch {}
  if (!out) { console.log('FAIL  no result (app log below)\n' + log.slice(-3000)); process.exit(1); }
  let fails = 0;
  for (const [k, v] of Object.entries(out.checks)) { if (v !== 'PASS') fails++; console.log(`${v.startsWith('PASS') ? 'PASS' : 'FAIL'}  ${k}${v === 'PASS' ? '' : '  ' + v.slice(5)}`); }
  if (out.error) { fails++; console.log('FAIL  crashed: ' + out.error); }
  console.log(`page width ${out.width} · console errors ${out.errors.length}${out.errors.length ? ': ' + out.errors.slice(0, 5).join(' | ') : ''}`);
  if (out.download) console.log('download row: ' + out.download.replace(/\s+/g, ' '));
  console.log(`\n${Object.keys(out.checks).length - fails + (out.error ? 1 : 0)}/${Object.keys(out.checks).length + (out.error ? 1 : 0)} passed in ${Math.round((Date.now() - t0) / 1000)} s`);
  if (process.argv.includes('keep')) console.log('screenshots: ' + shots);
  else fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
});
