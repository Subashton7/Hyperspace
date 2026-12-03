// SEARCH INSIDE FILES check (src/phone-content.js + src/content-worker.js), without Electron, on throwaway folders:
// txt / md / csv / docx / pdf read and found with a highlighted snippet, hidden files and a junction leading out
// skipped, NOTES searched from memory and never written to the index file, pauses on "battery", picks up a changed
// file, a broken PDF doesn't stop it.   node scripts/test-phone-content.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`PASS  ${m}`); } else { fail++; console.log(`FAIL  ${m}`); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-content-'));
const home = path.join(tmp, 'home'), outside = path.join(tmp, 'outside');
for (const d of ['Music', 'Documents', 'Downloads', 'Pictures']) fs.mkdirSync(path.join(home, d), { recursive: true });
fs.mkdirSync(outside);
const docs = path.join(home, 'Documents');

// a .docx: a zip holding word/document.xml (stored + deflated parts, made by hand)
function zip(entries) {
  const locals = [], central = []; let off = 0;
  for (const [name, data, deflate] of entries) {
    const body = deflate ? zlib.deflateRawSync(data) : data, n = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(deflate ? 8 : 0, 8);
    lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(deflate ? 8 : 0, 10);
    ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, body); central.push(ch, n); off += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
// a one-page PDF with real text (Helvetica, one line)
function pdf(text) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>'];
  const cs = `BT /F1 18 Tf 72 700 Td (${text}) Tj ET`;
  objs.push(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let s = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = s.length;
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(s, 'latin1');
}
fs.writeFileSync(path.join(docs, 'setlist.txt'), 'Warehouse night\nopen with the purple wobble edit, then the zebra riddim at 140\n');
fs.writeFileSync(path.join(docs, 'ideas.md'), '# Ideas\nA **lighthouse** visual for the drop.\n');
fs.writeFileSync(path.join(docs, 'gear.csv'), 'item,price\ncrossfader,89\n');
fs.writeFileSync(path.join(docs, 'contract.docx'), zip([['[Content_Types].xml', Buffer.from('<Types/>'), false],
  ['word/document.xml', Buffer.from('<w:document><w:body><w:p><w:r><w:t>The promoter &amp; the venue agree the </w:t></w:r><w:r><w:t>marmalade fee</w:t></w:r></w:p></w:body></w:document>'), true]]));
fs.mkdirSync(path.join(docs, 'Rider'));
fs.writeFileSync(path.join(docs, 'Rider', 'rider.pdf'), pdf('Two pioneer decks and a tangerine smoke machine'));
fs.writeFileSync(path.join(docs, 'broken.pdf'), Buffer.from('%PDF-1.7 this is not really a pdf'));
fs.writeFileSync(path.join(docs, '.secret.txt'), 'zanzibar hidden by its name');
fs.writeFileSync(path.join(docs, 'quiet.txt'), 'zanzibar hidden by its attribute');
fs.mkdirSync(path.join(docs, 'Private'));
fs.writeFileSync(path.join(docs, 'Private', 'inner.txt'), 'zanzibar inside a hidden folder');
fs.writeFileSync(path.join(outside, 'leak.txt'), 'zanzibar outside the folders');
fs.writeFileSync(path.join(docs, 'My Passwords.txt'), 'zanzibar netflix hunter2');
// a tiny .docx that unpacks into 7 MB of '<' with no '>' (used to make a tag-stripping regex take forever)
fs.writeFileSync(path.join(docs, 'bomb.docx'), zip([['word/document.xml', Buffer.alloc(7 * 1024 * 1024, '<'), true]]));
let attribs = false;
try { execFileSync('attrib', ['+h', path.join(docs, 'quiet.txt')], { windowsHide: true }); execFileSync('attrib', ['+h', path.join(docs, 'Private')], { windowsHide: true }); attribs = true; } catch {}
try { fs.symlinkSync(outside, path.join(docs, 'link-out'), 'junction'); } catch {}

const files = require('../src/phone-files')({ home, stateFile: path.join(tmp, 'pf.json') });
let onBattery = false;
const NOTES = [{ id: 'n1', title: 'Gig ideas', notebook: 'Notes', body: 'Ask about the quokka backdrop for Friday', updated: '2026-11-30' }];
let notesOpen = true;
const cacheFile = path.join(tmp, 'phone-content.idx');
// (a pretend seal, so the test can see the file is never written as plain text)
const seal = (t) => Buffer.from(Buffer.from(t, 'utf8').toString('base64'), 'latin1'), unseal = (b) => Buffer.from(b.toString('latin1'), 'base64').toString('utf8');
const content = require('../src/phone-content')({ files, cacheFile, watch: true, seal, unseal, notes: () => (notesOpen ? NOTES : null), paused: () => (onBattery ? 'on battery' : '') });

(async () => {
  content.start(0);
  for (let i = 0; i < 120 && !(content._st.lastWalk && !content._st.queue.length && !content._st.running); i++) await wait(250);
  const find = (q) => content.api.filesFind(q);

  let r = await find('zebra riddim');
  ok(r.items.length === 1 && r.items[0].name === 'setlist.txt', 'txt: found by its words');
  const it = r.items[0];
  ok(it && it.hits.length === 2 && it.hits.every(([a, n]) => /zebra|riddim/i.test(it.snip.substr(a, n))), 'snippet marks each word (as offsets, not HTML)');
  ok(it && !('real' in it) && !JSON.stringify(r).includes(home), 'no laptop folder names in the answer');
  r = await find('lighthouse'); ok(r.items[0]?.name === 'ideas.md', 'md: found');
  r = await find('crossfader'); ok(r.items[0]?.name === 'gear.csv', 'csv: found');
  r = await find('marmalade fee'); ok(r.items[0]?.name === 'contract.docx' && /promoter & the venue/.test(r.items[0].snip), 'docx: found, text and &amp; decoded');
  r = await find('tangerine smoke'); ok(r.items[0]?.name === 'rider.pdf' && r.items[0].rel === 'Rider/rider.pdf', 'pdf: text layer found (pdf.js), in a sub-folder');
  ok(content._st.failed.has('documents|broken.pdf'), 'a broken PDF is skipped, the rest still indexed');
  r = await find('zanzibar');
  const names = r.items.map((x) => x.name);
  ok(!names.includes('.secret.txt'), 'hidden by name (.secret): skipped');
  ok(!names.includes('leak.txt'), 'junction leading out of the folders: not followed');
  ok(!names.includes('My Passwords.txt') && ![...content._ix.values()].some((x) => /passwords/i.test(x.name)), 'a file named like passwords is never read');
  ok(content._ix.has('documents|bomb.docx') || content._st.failed.has('documents|bomb.docx'), 'a .docx bomb (7 MB of "<") is dealt with quickly, the rest carries on');
  if (attribs) { ok(!names.includes('quiet.txt'), 'hidden by Windows attribute: skipped'); ok(!names.includes('inner.txt'), 'inside a hidden folder: skipped'); }
  r = await find('quokka backdrop');
  ok(r.notes.length === 1 && r.notes[0].id === 'n1' && r.notes[0].hits.length === 2, 'NOTES: everyday page found with marks');
  notesOpen = false; r = await find('quokka'); ok(r.notes.length === 0 && r.notesNote === 'locked', 'NOTES locked: nothing, says locked'); notesOpen = true;
  r = await find('a'); ok(r.items.length === 0, 'one-letter search: nothing');

  // the index file: file text yes, note text never
  content.save(); // (normally a minute after a change)
  const saved = fs.existsSync(cacheFile) ? fs.readFileSync(cacheFile, 'latin1') : '';
  ok(saved.length > 0 && !saved.includes('zebra') && unseal(fs.readFileSync(cacheFile)).includes('zebra riddim'), 'index file written sealed (no plain text in it)');
  ok(!unseal(fs.readFileSync(cacheFile)).includes('quokka'), 'note text never written to the index file');
  ok(!fs.existsSync(`${cacheFile}.bak`), 'no backup copy of the index lying around');

  // pause on battery: a new file waits; back on power it is read
  onBattery = true;
  fs.writeFileSync(path.join(docs, 'later.txt'), 'the walrus waltz');
  for (let i = 0; i < 40 && !content._st.queue.length && !content._st.running; i++) await wait(250); // (watcher, 5 s debounce)
  await wait(1500);
  r = await find('walrus');
  ok(r.items.length === 0 && content._st.pause === 'on battery', 'on battery: indexing pauses (new file not read yet)');
  onBattery = false;
  for (let i = 0; i < 200 && !(await find('walrus')).items.length; i++) await wait(250);
  ok((await find('walrus')).items.length === 1, 'back on power: the new file is found (watcher)');

  // a changed file: old words gone, new words found
  fs.writeFileSync(path.join(docs, 'setlist.txt'), 'now it opens with the aardvark dub');
  for (let i = 0; i < 120 && !(await find('aardvark')).items.length; i++) await wait(250);
  ok((await find('aardvark')).items.length === 1 && !(await find('zebra')).items.length, 'changed file: re-read');
  fs.unlinkSync(path.join(docs, 'ideas.md'));
  await content.reconcile();
  ok(!(await find('lighthouse')).items.length, 'deleted file: dropped from the index');

  // a fresh start reads the saved index (no re-reading)
  content.save();
  content.stop();
  const again = require('../src/phone-content')({ files, cacheFile, watch: false, notes: () => [], seal, unseal });
  again.start(1e9); // (loads the file, but no hidden-files check yet)
  ok((await again.api.filesFind('tangerine')).items.length === 0, 'restart: nothing is searched until this run has checked for hidden files');
  await again.reconcile();
  for (let i = 0; i < 40 && (again._st.running || again._st.queue.length); i++) await wait(250);
  ok((await again.api.filesFind('tangerine')).items.length === 1 && again._st.done === 0, 'restart: index read back from its file, nothing read again');
  again.stop();
  // the hidden-files check fails: nothing is read, nothing searched (it never fails open)
  fs.rmSync(cacheFile, { force: true });
  const blind = require('../src/phone-content')({ files, cacheFile, watch: false, notes: () => [], hiddenList: async () => null });
  blind.start(1e9); await blind.reconcile(); await wait(500);
  ok(blind._ix.size === 0 && !blind._st.queue.length && !(await blind.api.filesFind('tangerine')).items.length, 'hidden-files check failed: nothing read, nothing found');
  blind.stop();

  console.log(`\n${pass}/${pass + fail} passed`);
  if (fail) for (const [k, v] of content._st.failed) console.log("  failed:", k, v.why);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FAIL  crashed: ' + (e.stack || e)); process.exit(1); });
