// FILES tab check, off-screen: a scratch set of folders + the real phone-link server on 127.0.0.1.
// node scripts/test-phone-files.js   (no Electron, nothing on screen, cleans up after itself)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { Remote } = require('../src/remote');
const phoneFiles = require('../src/phone-files');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-files-'));
const home = path.join(tmp, 'home');
const w = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
w(path.join(tmp, 'secret.txt'), 'outside');
w(path.join(home, 'Music', 'Set 1', 'intro edit.mp3'), Buffer.alloc(5000, 7));
w(path.join(home, 'Documents', 'DJ Set Prep', 'setlist warehouse.txt'), 'track 1\ntrack 2\n');
w(path.join(home, 'Documents', 'évite ✦.md'), '# hi');
w(path.join(home, 'Documents', '.git', 'config'), 'hidden');
w(path.join(home, 'Documents', 'evil.html'), '<script>alert(1)</script>');
w(path.join(home, 'Documents', 'logo.svg'), '<svg onload="alert(1)"/>');
w(path.join(home, 'Pictures', 'flyer.png'), Buffer.from('89504e47', 'hex'));
fs.mkdirSync(path.join(home, 'Downloads'), { recursive: true });
let junction = true;
try { fs.symlinkSync(tmp, path.join(home, 'Documents', 'escape'), 'junction'); } catch { junction = false; }

const KEY = 'k'.repeat(32);
const files = phoneFiles({ home, stateFile: path.join(tmp, 'state.json') });
const remote = new Remote({ root: path.join(__dirname, '..'), api: { ...files.api }, files });

let fails = 0, n = 0;
const ok = (name, cond, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`); };
function req(port, method, p, { headers = {}, body } = {}) {
  return new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (s) => { const b = []; s.on('data', (c) => b.push(c)); s.on('end', () => res({ status: s.statusCode, headers: s.headers, body: Buffer.concat(b) })); });
    r.on('error', rej); if (body) r.write(body); r.end();
  });
}
const call = async (port, name, ...args) => JSON.parse((await req(port, 'POST', '/api/call', { headers: { 'X-HS-Key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args }) })).body);
const ticket = async (port, root, rel, key = KEY) => JSON.parse((await req(port, 'POST', '/files/ticket', { headers: { 'X-HS-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ root, rel }) })).body.toString() || '{}');
let PORT = 0;
const raw = async (root, rel, extra = '') => { const t = await ticket(PORT, root, rel); return t.ok ? `/files/raw/${t.t}/${encodeURIComponent(rel.split('/').pop())}${extra}` : '/files/raw/' + '0'.repeat(32) + '/x'; };

(async () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  await remote.start(port, KEY, '127.0.0.1'); PORT = port;
  try {
    const roots = await call(port, 'filesRoots');
    ok('four folders listed', roots.ok && roots.data.roots.length === 4 && roots.data.roots.every((r) => r.there), JSON.stringify(roots));
    const docs = await call(port, 'filesList', 'documents', '');
    const names = docs.data.items.map((i) => i.name);
    ok('folder lists files and folders, folders first', docs.ok && names[0] === 'DJ Set Prep' && names.includes('evil.html'), names.join(','));
    ok('hidden .git folder not listed', !names.includes('.git'));
    ok('junction leading out not listed', !names.includes('escape'), `junction made: ${junction}`);
    const trav = await call(port, 'filesList', 'documents', '../');
    ok('.. refused in a list', !trav.ok);
    ok('unknown folder refused', !(await call(port, 'filesList', 'system32', '')).ok);
    ok('no ticket for ../secret.txt', !(await ticket(port, 'documents', '../secret.txt')).ok);
    ok('no ticket for ..\\..\\secret.txt', !(await ticket(port, 'documents', '..\\..\\secret.txt')).ok);
    ok('no ticket for a device name', !(await ticket(port, 'documents', 'CON')).ok && !(await ticket(port, 'documents', 'nul.txt')).ok);
    ok('no ticket for an alternate data stream', !(await ticket(port, 'documents', 'evil.html:secret')).ok);
    ok('made-up ticket is 404', (await req(port, 'GET', `/files/raw/${'a'.repeat(32)}/evil.html`)).status === 404);
    ok('the pairing key in the address no longer works', (await req(port, 'GET', `/files/raw/documents/evil.html?k=${KEY}`)).status === 404);
    if (junction) ok('raw through junction is 404', (await req(port, 'GET', await raw('documents', 'escape/secret.txt'))).status === 404);
    ok('raw hidden file is 404', (await req(port, 'GET', await raw('documents', '.git/config'))).status === 404);
    ok('ticket needs the key', (await ticket(port, 'documents', 'evil.html', 'x'.repeat(32))).ok !== true);
    ok('a ticket opens only its own file', await (async () => { const t = await ticket(port, 'documents', 'evil.html'); const r = await req(port, 'GET', `/files/raw/${t.t}/logo.svg`); return r.body.toString().includes('<script>'); })());
    const html = await req(port, 'GET', await raw('documents', 'evil.html'));
    ok('web page comes as a sandboxed download', html.status === 200 && html.headers['content-type'] === 'application/octet-stream' && /^attachment/.test(html.headers['content-disposition']) && /sandbox/.test(html.headers['content-security-policy'] || ''), JSON.stringify(html.headers));
    const svg = await req(port, 'GET', await raw('documents', 'logo.svg'));
    ok('SVG comes as a download, not a picture', svg.headers['content-type'] === 'application/octet-stream' && /^attachment/.test(svg.headers['content-disposition']));
    const txt = await req(port, 'GET', await raw('documents', 'DJ Set Prep/setlist warehouse.txt'));
    ok('text opens as sandboxed plain text', txt.status === 200 && /^text\/plain/.test(txt.headers['content-type']) && /sandbox/.test(txt.headers['content-security-policy'] || '') && txt.body.toString() === 'track 1\ntrack 2\n');
    const png = await req(port, 'GET', await raw('pictures', 'flyer.png'));
    ok('picture opens inline', png.headers['content-type'] === 'image/png' && /^inline/.test(png.headers['content-disposition']));
    const uni = await req(port, 'GET', await raw('documents', 'évite ✦.md'));
    ok('accented / symbol file names work', uni.status === 200 && uni.body.toString() === '# hi');
    const rng = await req(port, 'GET', await raw('music', 'Set 1/intro edit.mp3'), { headers: { Range: 'bytes=100-199' } });
    ok('music seeks (range request)', rng.status === 206 && rng.body.length === 100 && rng.headers['content-range'] === 'bytes 100-199/5000');
    ok('bad range is 416', (await req(port, 'GET', await raw('music', 'Set 1/intro edit.mp3'), { headers: { Range: 'bytes=9000-' } })).status === 416);
    const dl = await req(port, 'GET', await raw('pictures', 'flyer.png', '?dl=1'));
    ok('SAVE TO PHONE sends an attachment', /^attachment/.test(dl.headers['content-disposition']));

    const up = (root, rel, name, body, key = KEY) => req(port, 'POST', `/files/upload?root=${root}&rel=${encodeURIComponent(rel)}&name=${encodeURIComponent(name)}`, { headers: { 'X-HS-Key': key }, body });
    const u1 = JSON.parse((await up('downloads', '', 'photo.jpg', 'one')).body);
    const u2 = JSON.parse((await up('downloads', '', 'photo.jpg', 'two')).body);
    ok('upload saves a new file', u1.ok && fs.readFileSync(path.join(home, 'Downloads', 'photo.jpg'), 'utf8') === 'one', JSON.stringify(u1));
    ok('same name never overwrites: gets (2)', u2.ok && u2.name === 'photo (2).jpg' && fs.readFileSync(path.join(home, 'Downloads', 'photo.jpg'), 'utf8') === 'one');
    const u3 = JSON.parse((await up('downloads', '', '../../evil.txt', 'x')).body);
    ok('upload name with ../ stays in the folder', u3.ok && fs.existsSync(path.join(home, 'Downloads', 'evil.txt')) && !fs.existsSync(path.join(tmp, 'evil.txt')));
    const u4 = JSON.parse((await up('downloads', '../..', 'x.txt', 'x')).body);
    ok('upload into ../.. refused', !u4.ok);
    const u5 = JSON.parse((await up('downloads', '', '.bashrc', 'x')).body);
    ok('upload of a hidden name is made visible', u5.ok && !u5.name.startsWith('.'), JSON.stringify(u5));
    const u6 = JSON.parse((await up('downloads', '', 'setup.exe', 'MZ')).body);
    ok('runnable upload gets .txt added', u6.ok && u6.name === 'setup.exe.txt', JSON.stringify(u6));
    const u7 = JSON.parse((await up('downloads', '', 'con.txt', 'x')).body);
    ok('device-name upload is renamed', u7.ok && u7.name === '_con.txt', JSON.stringify(u7));
    ok('upload shows up in search at once', (await call(port, 'filesSearch', 'setup exe')).data.items.length === 1);
    ok('upload without key is 401', (await up('downloads', '', 'a.txt', 'x', 'nope'.repeat(8))).status === 401);
    ok('upload GET not allowed', (await req(port, 'GET', `/files/upload?root=downloads&name=a&k=${KEY}`)).status === 404);

    const s = await call(port, 'filesSearch', 'setlist');
    ok('search finds a file in a subfolder', s.ok && s.data.items.some((i) => i.rel === 'DJ Set Prep/setlist warehouse.txt'), JSON.stringify(s.data));
    ok('search never finds hidden or outside files', !(await call(port, 'filesSearch', 'secret')).data.items.length && !(await call(port, 'filesSearch', 'config')).data.items.length);
    const rec = await call(port, 'filesRecent');
    ok('recent lists this week\'s files, newest first', rec.ok && rec.data.items.length >= 5 && rec.data.items[0].mtime >= rec.data.items[rec.data.items.length - 1].mtime);
    await call(port, 'filesPin', 'documents', 'DJ Set Prep', true);
    const pins = (await call(port, 'filesRoots')).data.pins;
    ok('pin is saved and shown', pins.length === 1 && pins[0].name === 'DJ Set Prep' && pins[0].dir);
    ok('pinning outside refused', !(await call(port, 'filesPin', 'documents', '../secret.txt', true)).ok);
    const roots2 = (await call(port, 'filesRoots')).data.roots;
    ok('folder sizes filled in', roots2.find((r) => r.id === 'music').files === 1);

    // ---- PHOTO BACKUP ----
    const jpg = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(3000, 1)]);
    const heic = Buffer.concat([Buffer.from('00000018', 'hex'), Buffer.from('ftypheic'), Buffer.alloc(4000, 2)]);
    const photo = (body, h = {}) => req(port, 'POST', '/files/photo', { headers: { 'X-HS-Key': KEY, ...h }, body }).then((r) => ({ status: r.status, j: JSON.parse(r.body.toString() || '{}') }));
    const BK = path.join(home, 'Pictures', 'iPhone Backup');
    const march = String(new Date(2025, 2, 14).getTime());
    const p1 = await photo(jpg, { 'Content-Type': 'image/jpeg', 'X-HS-Name': 'IMG_0001.JPG', 'X-HS-Taken': march });
    ok('button upload lands in iPhone Backup / 2025-03', p1.j.ok && fs.existsSync(path.join(BK, '2025-03', 'IMG_0001.JPG')), JSON.stringify(p1));
    const p2 = await photo(jpg, { 'Content-Type': 'image/jpeg', 'X-HS-Name': 'IMG_0001.JPG', 'X-HS-Taken': march });
    ok('the same photo again is skipped, not doubled', p2.j.dup === true && fs.readdirSync(path.join(BK, '2025-03')).length === 1, JSON.stringify(p2));
    const have = await call(port, 'photosHave', [['IMG_0001.JPG', jpg.length], ['IMG_0002.JPG', 5]]);
    ok('the phone can ask which it already has', have.ok && have.data[0] === true && have.data[1] === false);
    const keyR = await call(port, 'photoKeyNew'); const PK = keyR.data.key;
    ok('backup-only key made', keyR.ok && PK.length >= 30);
    const p3 = await req(port, 'POST', '/files/photo', { headers: { 'X-HS-Photo': PK, 'Content-Type': 'image/heic', 'X-HS-Name': 'IMG_0002', 'X-HS-Taken': encodeURIComponent('Nov 3, 2024 at 4:12 PM') }, body: heic }).then((r) => JSON.parse(r.body.toString()));
    ok('Shortcut upload (no ending, written date) lands as .heic in 2024-11', p3.ok && fs.existsSync(path.join(BK, '2024-11', 'IMG_0002.heic')), JSON.stringify(p3));
    const p3b = await req(port, 'POST', '/files/photo', { headers: { 'X-HS-Photo': PK, 'X-HS-Name': 'IMG_0003' }, body: heic }).then((r) => JSON.parse(r.body.toString()));
    ok('no type sent: the first bytes tell it is a photo', p3b.ok && /IMG_0003\.heic$/.test(p3b.rel), JSON.stringify(p3b));
    ok('backup-only key cannot list or call anything', (await req(port, 'POST', '/api/call', { headers: { 'X-HS-Key': PK, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'filesRoots', args: [] }) })).status === 401);
    ok('backup-only key cannot use normal upload', (await req(port, 'POST', '/files/upload?root=documents&name=a.txt', { headers: { 'X-HS-Key': PK }, body: 'x' })).status === 401);
    ok('backup-only key cannot get file links', (await ticket(port, 'pictures', 'flyer.png', PK)).ok !== true);
    ok('wrong backup key refused', (await req(port, 'POST', '/files/photo', { headers: { 'X-HS-Photo': 'z'.repeat(32) }, body: jpg })).status === 401);
    const p4 = await photo(Buffer.from('just some text'), { 'X-HS-Name': 'notes' });
    ok('non-photo refused', !p4.j.ok, JSON.stringify(p4));
    const p5 = await photo(jpg, { 'Content-Type': 'image/jpeg', 'X-HS-Name': encodeURIComponent('../../escape.jpg'), 'X-HS-Taken': march });
    ok('photo name with ../ stays in the backup folder', p5.j.ok && !fs.existsSync(path.join(home, 'escape.jpg')) && !fs.existsSync(path.join(tmp, 'escape.jpg')), JSON.stringify(p5));
    const p6 = await photo(jpg, { 'Content-Type': 'image/jpeg', 'X-HS-Name': 'run.exe' });
    ok('a photo named .exe gets a picture ending', p6.j.ok && /run\.exe\.jpg$/.test(p6.j.rel), JSON.stringify(p6));
    const jpg2 = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(3000, 9)]);
    const p7 = await photo(jpg2, { 'Content-Type': 'image/jpeg', 'X-HS-Name': 'IMG_0001.JPG', 'X-HS-Taken': march });
    ok('a different photo with the same name + size is kept', p7.j.ok && !p7.j.dup && fs.readdirSync(path.join(BK, '2025-03')).filter((n) => n.startsWith('IMG_0001')).length === 2, JSON.stringify(p7));
    const p8 = await photo(jpg2, { 'Content-Type': 'image/jpeg', 'X-HS-Name': 'odd.jpg', 'X-HS-Taken': '9999-99' });
    const thisM = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    ok('a made-up date goes into this month, no odd folders', p8.j.ok && p8.j.rel.startsWith(`iPhone Backup/${thisM}/`) && fs.readdirSync(BK).every((n) => /^\d{4}-\d\d$/.test(n) && +n.slice(0, 4) >= 2000), JSON.stringify(p8));
    const pst = (await call(port, 'photosStatus')).data;
    ok('status counts what was backed up', pst.count === 7 && pst.auto === true, JSON.stringify(pst));
    await call(port, 'photoKeyOff');
    ok('turning auto backup off stops the key', (await req(port, 'POST', '/files/photo', { headers: { 'X-HS-Photo': PK, 'X-HS-Name': 'IMG_9.jpg' }, body: jpg })).status === 401);
  } finally {
    remote.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\n${n - fails}/${n} passed`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); remote.stop(); process.exit(1); });
