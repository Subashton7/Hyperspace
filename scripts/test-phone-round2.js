// Phone round 2 check in the real app, off-screen: SEARCH INSIDE FILES, SET PREP, ONE-TAP buttons, FILE MANAGEMENT, laptop off.
// A throwaway profile (phone link on, port 7792, this network trusted), throwaway FILES folders with test documents,
// a throwaway music folder with two short tones, rekordbox left out, the phone page in a hidden 375x812 window
// (HS_R2TEST in src/main.js). Lock / sleep / open are pretend. Nothing opens on screen; the real profile, notes,
// music and folders are never touched.   node scripts/test-phone-round2.js [keep]   (keep = leave the screenshots)
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn, spawnSync, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const FF = require('../src/ffmpeg').create({}).find();
if (!FF) { console.log('SKIP  ffmpeg not found'); process.exit(0); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-r2-'));
const prof = path.join(tmp, 'profile'), notes = path.join(tmp, 'notes'), home = path.join(tmp, 'home'), shots = path.join(tmp, 'shots');
for (const d of [prof, notes, shots, ...['Music', 'Documents', 'Downloads', 'Pictures'].map((x) => path.join(home, x))]) fs.mkdirSync(d, { recursive: true });
const docs = path.join(home, 'Documents'), music = path.join(home, 'Music');

// documents: a PDF with a text layer, a .docx, a text file holding page code (must show as text)
function zip(entries) {
  const locals = [], central = []; let off = 0;
  for (const [name, data] of entries) {
    const body = zlib.deflateRawSync(data), n = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, body); central.push(ch, n); off += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
function pdf(text) {
  const cs = `BT /F1 18 Tf 72 700 Td (${text}) Tj ET`;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let s = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = s.length;
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(s, 'latin1');
}
fs.writeFileSync(path.join(docs, 'rider.pdf'), pdf('Two pioneer decks and a tangerine smoke machine'));
fs.writeFileSync(path.join(docs, 'contract.docx'), zip([['[Content_Types].xml', Buffer.from('<Types/>')], ['word/document.xml', Buffer.from('<w:document><w:body><w:p><w:r><w:t>The marmalade fee is due on the night</w:t></w:r></w:p></w:body></w:document>')]]));
fs.writeFileSync(path.join(docs, 'bank passwords.txt'), 'zanzibar hunter2');
fs.writeFileSync(path.join(docs, 'odd.txt'), 'xsscheck <img src=x onerror="document.title=\'pwned\'"> <b>bold?</b>');
// FILE MANAGEMENT: its own sub-folder (delete / undo / move / edit / rename / new folder / recently deleted)
const mgd = path.join(docs, 'Manage'); fs.mkdirSync(path.join(mgd, 'Old Sets'), { recursive: true });
fs.writeFileSync(path.join(mgd, 'flyer.txt'), 'flyer for friday');
fs.writeFileSync(path.join(mgd, 'b-side.txt'), 'b side notes');
fs.writeFileSync(path.join(mgd, 'setlist.txt'), '1. intro\r\n2. drop\r\n');
fs.writeFileSync(path.join(mgd, 'Old Sets', 'warmup.txt'), 'warmup');
// pictures five folders deep, for the FILES previews
const gig = path.join(home, 'Pictures', 'Shows', '2025', 'Gig'); fs.mkdirSync(gig, { recursive: true });
for (let i = 1; i <= 5; i++) { const r = spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=800x600:duration=' + i, '-frames:v', '1', path.join(gig, 'shot' + i + '.jpg')], { windowsHide: true }); if (r.status) throw new Error(String(r.stderr)); }
// two short tones as tracks ("Artist - Title")
const tone = (f, hz) => { const r = spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${hz}`, '-t', '6', path.join(music, f)], { windowsHide: true }); if (r.status) throw new Error(String(r.stderr)); };
tone('Test Artist - First Tone.wav', 440); tone('Test Artist - Second Tone.wav', 660);

let ssid = '';
try { const o = execFileSync('netsh', ['wlan', 'show', 'interfaces'], { windowsHide: true, encoding: 'utf8', timeout: 8000 }); const m = /^\s*SSID\s*:\s*(.+)$/m.exec(o); if (m) ssid = m[1].trim(); } catch {}
fs.writeFileSync(path.join(prof, 'config.json'), JSON.stringify({ remote: { enabled: true, port: 7792, key: crypto.randomBytes(12).toString('hex'), trusted: [...new Set([ssid, 'wired network'].filter(Boolean))] },
  welcome: { done: true }, intro: false }, null, 1));

const env = { ...process.env, QUIET: '1', HS_SNAPSHOT: path.join(shots, 'boot.png'), HS_SNAPSHOT_DELAY: '520000', HS_USERDATA: prof, HS_NOTES_DIR: notes, HS_FILES_HOME: home, HS_MUSIC_DIR: music, HS_NO_RB: '1', HS_CONTENT_NOPAUSE: '1', HS_R2TEST: shots };
const electron = require('electron');
const t0 = Date.now();
const child = spawn(electron, [ROOT], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
const kill = setTimeout(() => { console.log('FAIL  timed out after 9 minutes'); try { child.kill(); } catch {} }, 540000);
child.on('exit', () => {
  clearTimeout(kill);
  let out = null;
  try { out = JSON.parse(fs.readFileSync(path.join(shots, 'r2.json'), 'utf8')); } catch {}
  if (!out) { console.log('FAIL  no result (app log below)\n' + log.slice(-3000)); process.exit(1); }
  let fails = 0;
  for (const [k, v] of Object.entries(out.checks)) { if (v !== 'PASS') fails++; console.log(`${v.startsWith('PASS') ? 'PASS' : 'FAIL'}  ${k}${v === 'PASS' ? '' : '  ' + v.slice(5)}`); }
  if (out.error) { fails++; console.log('FAIL  crashed: ' + out.error); }
  console.log(`page width ${out.width} · note made: ${out.noteMade} · search with the laptop off answered in ${out.searchOffMs} ms · console errors ${out.errors.length}${out.errors.length ? ': ' + out.errors.slice(0, 5).join(' | ') : ''}`);
  console.log(`\n${Object.keys(out.checks).length - fails + (out.error ? 1 : 0)}/${Object.keys(out.checks).length + (out.error ? 1 : 0)} passed in ${Math.round((Date.now() - t0) / 1000)} s`);
  if (process.argv.includes('keep')) console.log('screenshots: ' + shots);
  else fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fails ? 1 : 0);
});
