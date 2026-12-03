// LAPTOP JOBS check, off-screen: scratch folders, the real phone-link server on 127.0.0.1, the real ffmpeg, a local test
// web server, a pretend clipboard and browser. node scripts/test-phone-jobs.js   (no Electron, nothing on screen, cleans up)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');
const { Remote } = require('../src/remote');
const phoneFiles = require('../src/phone-files');
const phoneJobs = require('../src/phone-jobs');
const { isBlockedIp, checkUrl, downloadName, jpegInfo } = phoneJobs;

const FF = require('../src/ffmpeg').create({}).find();
if (!FF) { console.log('SKIP  ffmpeg not found on this laptop'); process.exit(0); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-jobs-'));
const home = path.join(tmp, 'home');
const M = path.join(home, 'Music'), D = path.join(home, 'Documents'), DL = path.join(home, 'Downloads'), P = path.join(home, 'Pictures');
for (const d of [M, D, DL, P]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(tmp, 'secret.txt'), 'outside');
const mk = (args) => { const r = spawnSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true }); if (r.status) throw new Error(String(r.stderr)); };
mk(['-f', 'lavfi', '-i', 'testsrc=size=1920x1080:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '3', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', path.join(D, 'clip one.mp4')]);
mk(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30', '-t', '2', '-c:v', 'libx264', '-preset', 'ultrafast', path.join(D, 'silent.mp4')]);
mk(['-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30', '-t', '120', '-c:v', 'libx264', '-preset', 'ultrafast', path.join(D, 'long.mp4')]);
mk(['-f', 'lavfi', '-i', 'testsrc=size=3000x2000', '-frames:v', '1', path.join(P, 'big photo.jpg')]);
mk(['-f', 'lavfi', '-i', 'testsrc=size=500x800', '-frames:v', '1', path.join(P, 'tall.png')]);
// a photo saved sideways with "turn me" in its EXIF (orientation 6), like an iPhone portrait
mk(['-f', 'lavfi', '-i', 'testsrc=size=400x200', '-frames:v', '1', path.join(tmp, 'side.jpg')]);
{
  const b = fs.readFileSync(path.join(tmp, 'side.jpg'));
  const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
  const pl = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  fs.writeFileSync(path.join(P, 'sideways.jpg'), Buffer.concat([b.slice(0, 2), Buffer.from([0xff, 0xe1, (pl.length + 2) >> 8, (pl.length + 2) & 255]), pl, b.slice(2)]));
}
// a playlist dressed up as a video: must not make ffmpeg read the file outside the folders
fs.writeFileSync(path.join(D, 'sneaky.mp4'), `#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,\nfile:${path.join(tmp, 'secret.txt')}\n#EXT-X-ENDLIST\n`);
fs.writeFileSync(path.join(D, 'notes.txt'), 'hello');
let junction = true;
try { fs.symlinkSync(tmp, path.join(D, 'escape'), 'junction'); } catch { junction = false; }

const KEY = 'k'.repeat(32);
const files = phoneFiles({ home, stateFile: path.join(tmp, 'state.json') });
const side = { clip: 'laptop words', opened: [], toasts: [] };
const remote = new Remote({ root: path.join(__dirname, '..'), api: {}, files });
// the test web server lives on 127.0.0.1: this copy allows that one address (and only through the names below),
// everything else private stays refused
const names = { 'ok.test': [{ address: '127.0.0.1', family: 4 }], 'evil.test': [{ address: '10.0.0.5', family: 4 }], 'rebind.test': [{ address: '127.0.0.1', family: 4 }, { address: '192.168.1.9', family: 4 }] };
const fakeLookup = (host, opts, cb) => { const a = names[host]; if (!a) { const e = new Error('nope'); e.code = 'ENOTFOUND'; return cb(e); } cb(null, opts.all ? a : a[0].address, a[0].family); };
const jobsOpts = { files, ffmpeg: () => FF, send: (ev, d) => remote.broadcast(ev, d), clipboard: { writeText: (t) => { side.clip = t; }, readText: () => side.clip },
  openExternal: (u) => side.opened.push(u), notify: (m) => side.toasts.push(m) };
const jobs = phoneJobs({ ...jobsOpts, blocked: (ip) => ip !== '127.0.0.1' && isBlockedIp(ip), lookup: fakeLookup });
remote.api = { ...files.api, ...jobs.api };
const strict = phoneJobs({ ...jobsOpts }); // the real rules, for the refusals
const small = phoneJobs({ ...jobsOpts, blocked: (ip) => ip !== '127.0.0.1' && isBlockedIp(ip), lookup: fakeLookup, dlMax: 1000 });

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + String(extra).slice(0, 400)}`); };
const throws = (f) => { try { f(); return ''; } catch (e) { return e.message; } };
function req(port, method, p, { headers = {}, body } = {}) {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (s) => { const b = []; s.on('data', (c) => b.push(c)); s.on('end', () => res({ status: s.statusCode, body: Buffer.concat(b) })); });
    r.on('error', rej); if (body) r.write(body); r.end();
  });
}
let PORT = 0;
const call = async (name, ...args) => JSON.parse((await req(PORT, 'POST', '/api/call', { headers: { 'X-HS-Key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) })).body);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(id, ms = 60000, set = jobs) {
  const t = Date.now();
  for (;;) { const j = set._jobs.get(id); if (j && j.end) return j; if (Date.now() - t > ms) return j; await wait(100); }
}
const leftovers = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.part'));

// the test web server: files, a web page, redirects, a slow one, a big one with no size
const web = http.createServer((q, s) => {
  const u = q.url;
  if (u === '/song.mp3') { s.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': 200000 }); return s.end(Buffer.alloc(200000, 1)); }
  if (u === '/page') { s.writeHead(200, { 'Content-Type': 'text/html' }); return s.end('<h1>hi</h1>'); }
  if (u === '/setup.exe') { s.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': 10 }); return s.end('MZ00000000'); }
  if (u === '/named') { s.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="../../evil\\..\\name.pdf"', 'Content-Length': 5 }); return s.end('%PDF-'); }
  if (u === '/noext') { s.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': 4 }); return s.end('\x89PNG'); }
  if (u === '/hop') { s.writeHead(302, { Location: `http://ok.test:${web.address().port}/song.mp3` }); return s.end(); }
  if (u === '/to-private') { s.writeHead(302, { Location: 'http://10.0.0.1/x' }); return s.end(); }
  if (u === '/to-evil') { s.writeHead(302, { Location: 'http://evil.test/x' }); return s.end(); }
  if (u === '/to-file') { s.writeHead(302, { Location: 'file:///C:/Windows/win.ini' }); return s.end(); }
  if (u === '/loop') { s.writeHead(302, { Location: '/loop' }); return s.end(); }
  if (u === '/missing') { s.writeHead(404); return s.end(); }
  if (u === '/nosize') { s.writeHead(200, { 'Content-Type': 'application/octet-stream' }); s.write(Buffer.alloc(800)); s.write(Buffer.alloc(800)); return s.end(); }
  if (u === '/short') { s.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': 5000 }); s.write(Buffer.alloc(100)); return setTimeout(() => s.destroy(), 200); }
  if (u === '/slow') { s.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': 10000000 }); const t = setInterval(() => { if (!s.write(Buffer.alloc(1000))) {} }, 50); s.on('close', () => clearInterval(t)); return; }
  s.writeHead(404); s.end();
});

(async () => {
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const W = `http://ok.test:${web.address().port}`;
  PORT = 20000 + Math.floor(Math.random() * 20000);
  await remote.start(PORT, KEY, '127.0.0.1');
  // the live feed, to see the "job" events arrive
  const events = [];
  const feed = http.request({ host: '127.0.0.1', port: PORT, path: '/api/events', headers: { 'X-HS-Key': KEY } }, (s) => s.on('data', (c) => { for (const m of String(c).matchAll(/event: job\ndata: (.+)\n/g)) events.push(JSON.parse(m[1])); }));
  feed.on('error', () => {}); feed.end();
  await wait(300);
  try {
    // ---------- which addresses a download may reach ----------
    const bad = ['127.0.0.1', '10.1.2.3', '192.168.1.10', '172.20.0.1', '169.254.1.1', '100.64.0.9', '0.0.0.0', '224.0.0.251', '255.255.255.255', '::1', '::', '::ffff:127.0.0.1', '::ffff:7f00:1', 'fe80::1%12', 'fd7a:115c:a1e0::1', 'fc00::1', '64:ff9b::a00:1', '2002:c0a8:101::1', 'not-an-ip'];
    const good = ['93.184.216.34', '1.1.1.1', '8.8.4.4', '2606:4700:4700::1111', '100.63.255.255', '100.128.0.1'];
    ok('private / local / reserved addresses refused', bad.every(isBlockedIp), bad.filter((a) => !isBlockedIp(a)).join(','));
    ok('public addresses allowed', !good.some(isBlockedIp), good.filter(isBlockedIp).join(','));
    const urls = { 'ftp://x.com/a': /http/, 'file:///C:/x': /http/, 'javascript:alert(1)': /http/, 'http://user:pw@x.com/': /password/, 'http://127.0.0.1/': /private/, 'http://[::1]/': /private/,
      'http://2130706433/': /private/, 'http://0x7f.1/': /private/, 'http://localhost:7777/': /private/, 'http://hyperspace.local/': /private/, 'not a link': /link/ };
    for (const [u, want] of Object.entries(urls)) ok(`link refused: ${u}`, want.test(throws(() => checkUrl(u))), throws(() => checkUrl(u)));
    ok('https link accepted, #part dropped', checkUrl('https://example.com/a.zip#x').href === 'https://example.com/a.zip');
    ok('only plain file types keep their ending', downloadName(new URL('https://x.com/a.iso'), {}) === 'a.iso.txt' && downloadName(new URL('https://x.com/a.appx'), {}) === 'a.appx.txt'
      && downloadName(new URL('https://x.com/b.docm'), {}) === 'b.docm.txt' && downloadName(new URL('https://x.com/set.zip'), {}) === 'set.zip' && downloadName(new URL('https://x.com/x.mp3'), {}) === 'x.mp3');
    const own = Object.values(os.networkInterfaces()).flat().filter((a) => !a.internal && a.cidr);
    ok(`this laptop's own networks are refused (${own.length} addresses)`, own.every((a) => isBlockedIp(a.address)), own.filter((a) => !isBlockedIp(a.address)).map((a) => a.cidr).join(','));
    ok('download names cleaned', downloadName(new URL('https://x.com/a/'), { 'content-disposition': 'attachment; filename="..\\..\\run.bat"' }) === 'run.bat.txt'
      && downloadName(new URL('https://x.com/dl'), { 'content-type': 'application/pdf' }) === 'dl.pdf' && downloadName(new URL('https://x.com/'), {}) === 'download (x.com).txt'
      && downloadName(new URL('https://x.com/.hidden'), {}) === '_hidden.txt' && downloadName(new URL('https://x.com/CON'), {}) === '_CON.txt');

    // ---------- DOWNLOAD ON LAPTOP ----------
    let r = await call('downloadStart', `${W}/song.mp3`);
    ok('download starts and answers at once', r.ok && r.data.id && r.data.kind === 'download', JSON.stringify(r));
    let j = await until(r.data.id);
    ok('download lands in Downloads under its own name', j.state === 'done' && j.result.root === 'downloads' && j.result.rel === 'song.mp3' && fs.statSync(path.join(DL, 'song.mp3')).size === 200000, JSON.stringify(j && { s: j.state, e: j.error, r: j.result }));
    let zone = ''; try { zone = fs.readFileSync(path.join(DL, 'song.mp3:Zone.Identifier'), 'utf8'); } catch {}
    ok('download marked as from the internet (Windows asks before running it)', process.platform !== 'win32' || /ZoneId=3/.test(zone), zone);
    ok('laptop told about the download', side.toasts.some((t) => /DOWNLOAD/.test(t)));
    j = await until((await call('downloadStart', `${W}/song.mp3`)).data.id);
    ok('second download of the same name never overwrites: "(2)"', j.state === 'done' && j.result.name === 'song (2).mp3', JSON.stringify(j.result));
    j = await until((await call('downloadStart', `${W}/hop`)).data.id);
    ok('redirect to an allowed address is followed', j.state === 'done' && /^song \(3\)\.mp3$/.test(j.result.name), JSON.stringify(j && { e: j.error, r: j.result }));
    for (const [p, want] of [['/page', /web page/], ['/to-private', /private/], ['/to-evil', /private/], ['/to-file', /http/], ['/loop', /too many/], ['/missing', /404/], ['/short', /cut short|aborted|socket|ECONNRESET/i]]) {
      j = await until((await call('downloadStart', `${W}${p}`)).data.id);
      ok(`download refused: ${p}`, j.state === 'failed' && want.test(j.error), JSON.stringify({ s: j.state, e: j.error }));
    }
    j = await until((await call('downloadStart', `http://rebind.test:${web.address().port}/song.mp3`)).data.id);
    ok('a name with one private address among its answers is refused', j.state === 'failed' && /private/.test(j.error), j.error);
    j = await until((await call('downloadStart', `${W}/setup.exe`)).data.id);
    ok('a program arrives as .txt (can\'t run by a double-click)', j.state === 'done' && j.result.name === 'setup.exe.txt', JSON.stringify(j.result));
    j = await until((await call('downloadStart', `${W}/named`)).data.id);
    ok('server-given name can\'t climb out of Downloads', j.state === 'done' && j.result.rel === 'name.pdf' && fs.existsSync(path.join(DL, 'name.pdf')), JSON.stringify(j.result));
    j = await until((await call('downloadStart', `${W}/noext`)).data.id);
    ok('a name without an ending gets one from its type', j.state === 'done' && j.result.name === 'noext.png', JSON.stringify(j.result));
    let s = small.api.downloadStart(`${W}/song.mp3`); j = await until(s.id, 10000, small);
    ok('over the size cap (said up front) is refused', j.state === 'failed' && /too big/.test(j.error), j.error);
    s = small.api.downloadStart(`${W}/nosize`); j = await until(s.id, 10000, small);
    ok('over the size cap (no size given) stops and leaves nothing', j.state === 'failed' && /too big/.test(j.error) && !leftovers(DL).length, `${j.error} ${leftovers(DL)}`);
    ok('the real rules refuse this laptop\'s own address', /private/.test(throws(() => strict.api.downloadStart(`${W.replace('ok.test', '127.0.0.1')}/song.mp3`))));
    // (a name that leads to this laptop: refused when it is looked up, after the DNS answer)
    const viaName = phoneJobs({ ...jobsOpts, lookup: (h, o, cb) => cb(null, o.all ? [{ address: '127.0.0.1', family: 4 }] : '127.0.0.1', 4) });
    s = viaName.api.downloadStart(`http://totally-public.example:${web.address().port}/song.mp3`); j = await until(s.id, 10000, viaName);
    ok('the real rules refuse a public-looking name that points at this laptop', j.state === 'failed' && /private/.test(j.error), j.error);
    r = await call('downloadStart', `${W}/slow`); await wait(600);
    const mid = jobs._jobs.get(r.data.id);
    ok('download shows progress while it runs', mid.state === 'running' && mid.pct > 0 && /of/.test(mid.note), JSON.stringify({ s: mid.state, p: mid.pct, n: mid.note }));
    await call('jobCancel', r.data.id); j = await until(r.data.id, 10000);
    ok('CANCEL stops a download and removes the part', j.state === 'cancelled' && !leftovers(DL).length, `${j.state} ${leftovers(DL)}`);
    ok('nothing was opened', side.opened.length === 0);

    // ---------- CONVERT & SHRINK ----------
    r = await call('convertStart', 'shrink', [{ root: 'documents', rel: 'clip one.mp4' }], { where: 'here' });
    ok('shrink starts', r.ok && r.data.state && /SHRINK/.test(r.data.title), JSON.stringify(r));
    j = await until(r.data.id, 120000);
    const probe = (f) => String(spawnSync(FF, ['-hide_banner', '-i', f], { windowsHide: true, encoding: 'utf8' }).stderr);
    const shr = path.join(D, 'clip one (small).mp4');
    ok('shrink: smaller copy next to the video, 1280 wide, with sound', j.state === 'done' && j.result.rel === 'clip one (small).mp4' && /1280x720/.test(probe(shr)) && /Audio: aac/.test(probe(shr)), JSON.stringify(j && { e: j.error, r: j.result }) + probe(shr).slice(-300));
    r = await call('convertStart', 'audio', [{ root: 'documents', rel: 'clip one.mp4' }], { where: 'downloads' });
    j = await until(r.data.id, 60000);
    ok('pull out the audio: an MP3 in Downloads', j.state === 'done' && j.result.root === 'downloads' && /Audio: mp3/.test(probe(path.join(DL, 'clip one.mp3'))), JSON.stringify(j && { e: j.error, r: j.result }));
    j = await until((await call('convertStart', 'audio', [{ root: 'documents', rel: 'silent.mp4' }], {})).data.id, 60000);
    ok('a clip with no sound says so', j.state === 'failed' && /no sound/.test(j.error), j.error);
    j = await until((await call('convertStart', 'resize', [{ root: 'pictures', rel: 'big photo.jpg' }, { root: 'pictures', rel: 'tall.png' }], { size: 1080 })).data.id, 60000);
    const rz = jpegInfo(fs.readFileSync(path.join(P, 'big photo (1080px).jpg')));
    ok('resize: long side 1080, PNG stays PNG, never made bigger', j.state === 'done' && j.result.count === 2 && rz.w === 1080 && rz.h === 720 && /png, .*500x800/.test(probe(path.join(P, 'tall (1080px).png'))), JSON.stringify({ e: j.error, rz }) + probe(path.join(P, 'tall (1080px).png')).slice(-200));
    j = await until((await call('convertStart', 'pdf', [{ root: 'pictures', rel: 'big photo.jpg' }, { root: 'pictures', rel: 'tall.png' }, { root: 'pictures', rel: 'sideways.jpg' }], { where: 'downloads' })).data.id, 60000);
    const pdfFile = j.result && path.join(DL, j.result.rel), pdf = pdfFile && fs.existsSync(pdfFile) ? fs.readFileSync(pdfFile).toString('latin1') : '';
    ok('photos to PDF: one file, 3 pages, ends properly', j.state === 'done' && pdf.startsWith('%PDF-1.4') && /\/Count 3/.test(pdf) && pdf.trimEnd().endsWith('%%EOF') && (pdf.match(/\/Type \/Page /g) || []).length === 3, JSON.stringify({ e: j.error, r: j.result }));
    ok('PDF pages: wide photo landscape, tall ones portrait (the sideways iPhone photo turned upright)', /MediaBox \[0 0 842 595\][^]*MediaBox \[0 0 595 842\][^]*MediaBox \[0 0 595 842\]/.test(pdf) && /\/Width 200 \/Height 400/.test(pdf), (pdf.match(/MediaBox \[[^\]]+\]|\/Width \d+ \/Height \d+/g) || []).join(' '));
    const xref = /startxref\n(\d+)/.exec(pdf);
    ok('PDF cross-reference points at the right place', xref && pdf.slice(+xref[1], +xref[1] + 4) === 'xref');
    r = await call('convertStart', 'shrink', [{ root: 'documents', rel: 'long.mp4' }], {});
    await wait(2500);
    const mj = jobs._jobs.get(r.data.id);
    ok('shrink shows progress', mj.state === 'running' && mj.pct > 0, JSON.stringify({ s: mj.state, p: mj.pct, n: mj.note }));
    await call('jobCancel', r.data.id); j = await until(r.data.id, 15000);
    ok('CANCEL stops ffmpeg and removes the half-made file', j.state === 'cancelled' && !leftovers(D).length && !fs.existsSync(path.join(D, 'long (small).mp4')), `${j.state} ${leftovers(D)}`);
    // two at once: the second waits its turn (one ffmpeg at a time); cancelling it while it waits
    const a1 = await call('convertStart', 'shrink', [{ root: 'documents', rel: 'long.mp4' }], {});
    const a2 = await call('convertStart', 'audio', [{ root: 'documents', rel: 'clip one.mp4' }], {});
    await wait(300);
    ok('one ffmpeg at a time: the second job waits', jobs._jobs.get(a2.data.id).state === 'waiting', jobs._jobs.get(a2.data.id).state);
    await call('jobCancel', a2.data.id); await call('jobCancel', a1.data.id);
    ok('a waiting job cancels at once', jobs._jobs.get(a2.data.id).state === 'cancelled');
    await until(a1.data.id, 15000);
    j = await until((await call('convertStart', 'shrink', [{ root: 'documents', rel: 'sneaky.mp4' }], {})).data.id, 30000);
    ok('a playlist renamed .mp4 can\'t make ffmpeg read outside the folders', j.state === 'failed' && !fs.readdirSync(D).some((f) => /sneaky \(small\)/.test(f)), JSON.stringify({ s: j.state, e: j.error }));
    ok('errors never name the laptop\'s folders', [...jobs._jobs.values()].every((x) => !x.error || !/[a-z]:\\/i.test(x.error)), [...jobs._jobs.values()].map((x) => x.error).filter(Boolean).join(' | '));
    for (const [args, want] of [[['shrink', [{ root: 'documents', rel: '../secret.txt' }], {}], /not available/], [['shrink', [{ root: 'documents', rel: 'escape/secret.txt' }], {}], junction ? /not available/ : /./],
      [['shrink', [{ root: 'documents', rel: 'notes.txt' }], {}], /can't do this/], [['evil', [{ root: 'documents', rel: 'clip one.mp4' }], {}], /not available/], [['__proto__', [], {}], /not available/],
      [['shrink', [{ root: 'nowhere', rel: 'x.mp4' }], {}], /no such folder/], [['shrink', [], {}], /pick a file/], [['shrink', 'C:\\Windows\\win.ini', {}], /pick a file/], [['shrink', [{ root: 'documents', rel: 'clip one.mp4' }, { root: 'documents', rel: 'silent.mp4' }], {}], /at most 1/]]) {
      r = await call('convertStart', ...args);
      ok(`convert refused: ${JSON.stringify(args).slice(0, 70)}`, !r.ok && want.test(r.error), JSON.stringify(r));
    }
    const noFf = phoneJobs({ ...jobsOpts, ffmpeg: () => null });
    ok('no ffmpeg on the laptop: says how to get it', /GET FFMPEG/.test(throws(() => noFf.api.convertStart('shrink', [{ root: 'documents', rel: 'clip one.mp4' }], {}))));

    // ---------- SHARED CLIPBOARD ----------
    r = await call('clipGet');
    ok('laptop clipboard comes to the phone when asked', r.ok && r.data.text === 'laptop words', JSON.stringify(r));
    ok('the laptop is told when the phone reads its clipboard', side.toasts.includes('PHONE READ THE CLIPBOARD'));
    r = await call('clipSend', 'from the phone ✦', false);
    ok('phone text lands on the laptop clipboard (and the laptop is told)', r.ok && side.clip === 'from the phone ✦' && !side.opened.length && side.toasts.includes('PHONE PUT TEXT ON THE CLIPBOARD'));
    r = await call('clipSend', 'https://example.com/path?q=1', true);
    ok('a link opens in the laptop browser (and is on the clipboard)', r.ok && r.data.opened && side.opened[0] === 'https://example.com/path?q=1' && side.clip === 'https://example.com/path?q=1', JSON.stringify(side.opened));
    for (const [t, want] of [['javascript:alert(1)', /http/], ['file:///C:/Windows/System32/calc.exe', /http/], ['C:\\Windows\\System32\\calc.exe', /link/], ['https://a.com run.exe', /single link/],
      ['ms-settings:privacy', /http/], ['https://u:p@a.com/', /password/], ['http://192.168.1.1/admin', /private/], ['http://localhost:7777/', /private/], ['', /nothing/], ['x'.repeat(100001), /too long/]]) {
      const before = side.clip; r = await call('clipSend', t, true);
      ok(`not opened: ${t.slice(0, 40)}`, !r.ok && want.test(r.error) && side.opened.length === 1 && side.clip === before, JSON.stringify(r).slice(0, 200));
    }

    // ---------- the list, events, clear ----------
    r = await call('jobsList');
    ok('JOBS list: newest first, with ffmpeg found', r.ok && r.data.ffmpeg && r.data.jobs.length > 10 && r.data.jobs[0].at >= r.data.jobs[r.data.jobs.length - 1].at, JSON.stringify(r).slice(0, 200));
    ok('job events reach the phone\'s live feed (progress + finished)', events.some((e) => e.state === 'running') && events.some((e) => e.state === 'done') && events.some((e) => e.state === 'cancelled'), events.length);
    ok('events carry folder + name only, never laptop paths', events.every((e) => !/[a-z]:\\/i.test(JSON.stringify(e))));
    r = await call('jobsClear');
    ok('CLEAR FINISHED empties the list', r.ok && r.data.jobs.every((x) => !x.end), JSON.stringify(r.data.jobs.map((x) => x.state)));
    const bogus = await call('jobCancel', 'nope');
    ok('cancel of an unknown job is a plain refusal', !bogus.ok && /gone/.test(bogus.error));
    // no key, no jobs
    const nokey = await req(PORT, 'POST', '/api/call', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'clipGet', args: [] }) });
    ok('without the pairing key: refused', nokey.status === 401);
    ok('no working files left anywhere', [D, DL, P].every((d) => !leftovers(d).length));
  } catch (e) { fails++; console.log('FAIL  crashed', e.stack); }
  remote.stop(); web.close(); try { feed.destroy(); } catch {}
  jobs.stopAll(); await wait(500);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})();
