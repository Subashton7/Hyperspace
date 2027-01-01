// STORAGE module checks:
//   node modules/storage/test.js rules            what may be moved, the box layout, keeping the map right
//   node modules/storage/test.js move <X:\folder> real moves of THROWAWAY files between the temp folder and a new folder on
//                                                 another drive (made by the test and removed again). Needs HyperCore:
//                                                 HS_CORE=<HyperCore.exe>, or core/dist/HyperCore.exe
//   npx electron modules/storage/test.js          the page with a made-up laptop in a HIDDEN window, with real clicks and drags
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const L = require('./logic.js');
const GB = L.GB, wait = (ms) => new Promise((r) => setTimeout(r, ms));

function rules() {
  const env = { home: 'C:\\Users\\sam', system: 'C:', keep: ['C:\\Users\\sam\\Documents\\HYPERSPACE Notes'], points: ['E:\\Clips\\In'] };
  const no = (p) => assert.ok(L.whyNot(p, env), 'must stay: ' + p), yes = (p) => assert.strictEqual(L.whyNot(p, env), '', 'may go: ' + p);
  ['C:\\Python312\\Lib\\encodings', 'C:\\renders', 'C:\\PROGRA~1\\X', 'C:\\Users\\sam\\APPDAT~1\\x', 'C:\\Users\\sam\\miniconda3\\Lib', 'C:\\', 'C:', 'E:\\', 'C:\\Windows', 'C:\\windows\\Temp', 'C:\\WINDOWS.OLD', 'C:\\Program Files\\X', 'C:\\Program Files (x86)\\X\\y.dll', 'C:\\ProgramData\\X', 'C:\\Users', 'C:\\Users\\sam', 'C:\\Users\\other\\Videos\\x', 'C:\\Users\\sam\\AppData\\Local\\X',
    'C:\\Users\\sam\\.claude\\x', 'C:\\Users\\sam\\ntuser.dat', 'C:\\Users\\sam\\Videos', 'C:\\Users\\sam\\OneDrive\\x', 'C:\\Users\\sam\\OneDrive - Work\\x', 'C:\\pagefile.sys', 'C:\\$Recycle.Bin\\x', 'E:\\$RECYCLE.BIN', 'E:\\System Volume Information',
    'E:\\SteamLibrary\\steamapps\\common\\Game', 'E:\\SteamLibrary', 'E:\\PIONEER', 'E:\\Contents\\Artist', 'C:\\Users\\sam\\Documents', 'C:\\Users\\sam\\Documents\\HYPERSPACE Notes\\a', 'C:\\Users\\sam\\Documents\\HYPERSPACE Notes', 'E:\\Clips', 'E:\\Clips\\In',
    '\\\\server\\share\\x', 'C:\\Users\\sam\\Videos\\..\\..\\..\\Windows', 'C:\\Users\\sam\\Videos\\x:stream', 'C:/Users/sam/Videos/x', 'E:\\x ', 'E:\\x.', '', 'E:\\a.hs-old', null, 5].forEach(no);
  ['C:\\Users\\sam\\Videos\\Loops', 'C:\\Users\\sam\\Downloads\\a.zip', 'c:\\users\\SAM\\Music\\x', 'C:\\Users\\sam\\Renders', 'E:\\renders', 'E:\\Visuals', 'E:\\Clips\\In\\a.mov', 'E:\\Clips\\Out', 'C:\\Users\\sam\\Videos\\it..ok'].forEach(yes);
  assert.ok(L.whyNotInside('E:\\x', { code: true }, env)); assert.ok(L.whyNotInside('C:\\Users\\sam\\Tools', { programs: 1 }, env));
  assert.strictEqual(L.whyNotInside('C:\\Users\\sam\\Downloads\\x', { programs: 4 }, env), '', 'installers in your own folders may go');
  assert.strictEqual(L.destFor('C:\\Users\\sam\\Videos\\Loops', 'E:', env), 'E:\\Videos\\Loops');
  assert.strictEqual(L.destFor('E:\\Videos\\Loops', 'C:', env), 'C:\\Users\\sam\\Videos\\Loops', 'and back to the same place');
  assert.strictEqual(L.destFor('C:\\Users\\sam\\renders\\a', 'E:', env), 'E:\\renders\\a');
  assert.deepStrictEqual(L.outer(['E:\\a\\b', 'E:\\a', 'E:\\ab', 'e:\\A']), ['E:\\a', 'E:\\ab']);

  const D = require('./sample.js').hs(L).maps['C:'], t = D.tree, all = t.s, count = t.c;
  const ok = (n) => { if (L.isFile(n)) return; assert.strictEqual((n.k || []).reduce((a, k) => a + k.s, 0) + (n.r || []).reduce((a, r) => a + r[1], 0), n.s, n.n); (n.k || []).forEach(ok); };
  ok(t);
  const p = 'C:\\Users\\sam\\Videos\\Tunnel loops', node = L.takeOut(t, 'C:\\', p); ok(t); assert.strictEqual(t.s, all - node.s); assert.strictEqual(L.find(t, 'C:\\', p), null);
  L.putIn(t, 'C:\\', 'C:\\Users\\sam\\New\\Deep\\Tunnel loops', node); ok(t); assert.strictEqual(t.s, all); assert.strictEqual(t.c, count);
  assert.strictEqual(L.takeOut(t, 'C:\\', 'C:\\nope\\x'), null); ok(t);
  assert.strictEqual(L.byType(t).reduce((a, b) => a + b, 0), all);

  const W = 1000, H = 600, boxes = L.layout(t, 'C:\\', W, H, 20 * GB), top = boxes.filter((b) => b.depth === 0);
  assert.ok(Math.abs(top.reduce((a, b) => a + b.w * b.h, 0) - W * H) < W * H * 0.01, 'the outer boxes fill the map');
  for (const b of top) assert.ok(Math.abs((b.w * b.h) / (W * H) - b.s / (all + 20 * GB)) < 1e-6, 'area = size');
  for (const a of top) for (const b of top) if (a !== b) assert.ok(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01, 'no overlap');
  for (const b of boxes) assert.ok(b.x >= -0.01 && b.y >= -0.01 && b.x + b.w <= W + 0.01 && b.y + b.h <= H + 0.01);
  assert.deepStrictEqual(L.squarify([], 0, 0, 9, 9), []); assert.strictEqual(L.squarify([{ s: 5 }, { s: 0 }], 0, 0, 9, 9).length, 1);
  console.log('rules, map and layout: ok');
}

async function moves(other) {
  assert.ok(/^[D-Z]:\\/i.test(other || ''), 'give a folder on another drive');
  const exe = process.env.HS_CORE || path.join(__dirname, '..', '..', 'core', 'dist', 'HyperCore.exe'); assert.ok(fs.existsSync(exe), 'no HyperCore at ' + exe);
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'hs-st-')), home = path.join(tmp, 'home'), vids = path.join(home, 'Videos'), far = path.join(other, 'hs-storage-test-' + crypto.randomBytes(4).toString('hex'));
  fs.mkdirSync(vids, { recursive: true }); fs.mkdirSync(far, { recursive: true });
  const D = L.drive(far), heard = []; let hear = () => {};
  process.env.HS_STORAGE_TEST = JSON.stringify({ drives: ['C:', D], home, system: 'C:' });
  const start = () => { delete require.cache[require.resolve('./main.js')]; return require('./main.js').register({ app: { isPackaged: false }, config: {}, dataDir: path.join(tmp, 'data'), coreExe: exe, broadcast: (ev, d) => { heard.push(d); hear(d); }, snapshot: true }); };
  let api = start();
  const put = (f, data) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
  const big = crypto.randomBytes(8 << 20), huge = (f, mb) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const h = fs.openSync(f, 'w'); for (let i = 0; i < mb; i += 8) fs.writeSync(h, big); fs.closeSync(h); };
  const snap = (dir) => { const out = {}; (function w(d, r) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name), k = r + '/' + e.name; if (e.isSymbolicLink()) out[k] = 'link'; else if (e.isDirectory()) { out[k] = 'dir'; w(p, k); } else out[k] = crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex') + ' ' + Math.round(fs.statSync(p).mtimeMs); } })(dir, ''); return out; };
  const over = () => new Promise((r) => { hear = (d) => { if (d.moved) { hear = () => {}; r(d.moved); } }; });
  const plan = (...p) => api.storagePlan(p, D, far), run = async (p, o) => { assert.ok(p.ticket, 'a ticket: ' + JSON.stringify(p)); const e = over(); await api.storageGo(p.ticket, o); return e; };
  const clean = (dir) => assert.ok(!fs.readdirSync(dir).some((n) => /\.hs-/.test(n)), 'nothing half-done left in ' + dir);
  const at = (n) => path.join(vids, n), to = (n) => path.join(far, n);
  try {
    // a folder with everything awkward in it: long paths, other alphabets, hidden, read-only, empty, an extra stream
    const A = at('Löops 映像'); put(path.join(A, 'a.mov'), big); put(path.join(A, 'empty.txt'), ''); put(path.join(A, 'odd', 'size.bin'), crypto.randomBytes(12345)); fs.mkdirSync(path.join(A, 'empty folder'));
    put(path.join(A, ...Array(9).fill('a long folder name to go past the old limit'), 'deep.txt'), 'deep');
    fs.writeFileSync(path.join(A, 'a.mov') + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3'); fs.utimesSync(path.join(A, 'a.mov'), 1e9, 1e9); fs.chmodSync(path.join(A, 'odd', 'size.bin'), 0o444);
    const was = snap(A);
    let p = await plan(A); assert.strictEqual(p.items.length, 1, JSON.stringify(p)); assert.strictEqual(p.frees, p.bytes); assert.strictEqual(p.items[0].to, to('Löops 映像'));
    let r = await run(p, { link: true });
    assert.deepStrictEqual([r.done, r.error, r.left], [1, '', false], JSON.stringify(r));
    assert.deepStrictEqual(snap(to('Löops 映像')), was, 'identical at the new place, dates too');
    assert.match(fs.readFileSync(path.join(to('Löops 映像'), 'a.mov') + ':Zone.Identifier', 'utf8'), /ZoneId=3/, 'the extra stream came along');
    assert.throws(() => fs.writeFileSync(path.join(to('Löops 映像'), 'odd', 'size.bin'), 'x'), 'still read-only');
    assert.ok(fs.lstatSync(A).isSymbolicLink(), 'a signpost'); assert.deepStrictEqual(snap(A), was, 'and it works'); clean(vids); clean(far);
    await assert.rejects(api.storageGo(p.ticket), /too long ago/, 'a ticket works once');
    // and back again
    const id = (await api.storageState()).moves[0].id; p = await api.storageUndo(id); r = await run(p);
    assert.deepStrictEqual([r.done, r.error], [1, ''], JSON.stringify(r)); assert.ok(!fs.lstatSync(A).isSymbolicLink()); assert.deepStrictEqual(snap(A), was); assert.ok(!fs.existsSync(to('Löops 映像'))); clean(vids); clean(far);
    await assert.rejects(api.storageUndo(id), /nothing left/i);
    { // a folder with a program in it that came to the Windows drive can leave again, both ways
      const C = L.drive(tmp), go = async (q) => { assert.deepStrictEqual(q.refused, []); const z = await run(q); assert.deepStrictEqual([z.done, z.error], [1, '']); return q.items[0].to; };
      const P = to('My tool'); put(path.join(P, 'tool.exe'), 'x'); const home1 = await go(await api.storagePlan([P], C)); assert.ok(L.within(home1, home)); assert.ok(!fs.existsSync(P));
      await go(await api.storageUndo((await api.storageState()).moves[0].id)); assert.ok(fs.existsSync(path.join(P, 'tool.exe')), 'MOVE BACK');
      const home2 = await go(await api.storagePlan([P], C)); await go(await plan(home2)); assert.ok(fs.existsSync(path.join(P, 'tool.exe')), 'and as a new move');
      const own = path.join(home, 'Another tool'); put(path.join(own, 'tool.exe'), 'x'); assert.match((await plan(own)).refused[0].why, /Programs are installed/);
      assert.match((await api.storagePlan([P], C, C + '\\somewhere')).refused[0].why, /can't go there/); fs.rmSync(P, { recursive: true });
    }
    console.log('move with signpost, and back: ok');

    // a link inside: refused, and what it leads to is untouched
    const out = path.join(tmp, 'elsewhere'); put(path.join(out, 'precious.txt'), 'keep'); const B = at('linked'); put(path.join(B, 'x.txt'), 'x'); fs.symlinkSync(out, path.join(B, 'way out'), 'junction');
    p = await plan(B); assert.strictEqual(p.items.length, 0); assert.match(p.refused[0].why, /signpost/); assert.ok(!p.ticket);
    p = await plan(path.join(B, 'way out', 'precious.txt')); assert.match(p.refused[0].why, /signpost/, 'nor through a link');
    // a code project; something already there; Windows
    put(path.join(at('code'), '.git', 'HEAD'), 'x'); p = await plan(at('code')); assert.match(p.refused[0].why, /code project/); put(path.join(at('code'), 'art', 'a.png'), 'x'); p = await plan(path.join(at('code'), 'art')); assert.match(p.refused[0].why, /code project/, 'nor a part of one');
    put(path.join(at('twin'), 'x'), 'new'); put(path.join(to('twin'), 'x'), 'old'); p = await plan(at('twin')); assert.match(p.refused[0].why, /already something called/); assert.strictEqual(fs.readFileSync(path.join(to('twin'), 'x'), 'utf8'), 'old');
    p = await plan('C:\\Windows\\System32', at('nope')); assert.strictEqual(p.refused.length, 2); assert.strictEqual(p.items.length, 0);
    // two names for one file: only counts as freed when both go
    const H = at('names'); put(path.join(H, 'in', 'one.bin'), big); fs.linkSync(path.join(H, 'in', 'one.bin'), path.join(H, 'two.bin'));
    p = await plan(path.join(H, 'in')); assert.strictEqual(p.bytes, big.length); assert.strictEqual(p.frees, 0, 'the other name keeps it'); p = await plan(H); assert.strictEqual(p.frees, big.length, 'both names go');
    p = await api.storagePlan([at('code'), H], D, far); assert.strictEqual(p.refused.length, 1); assert.strictEqual(p.items.length, 1); assert.strictEqual(p.frees, big.length);
    console.log('links, code, clashes, shared files: ok');

    // in use: being written, or only open; both leave everything as it was
    const U = at('busy'); put(path.join(U, 'a.bin'), big); put(path.join(U, 'b.txt'), 'b'); const uw = snap(U);
    for (const how of ['r+', 'r']) { p = await plan(U); const h = fs.openSync(path.join(U, 'b.txt'), how); r = await run(p); fs.closeSync(h); assert.strictEqual(r.done, 0); assert.match(r.error, /in use/, how); assert.deepStrictEqual(snap(U), uw); assert.ok(!fs.existsSync(to('busy'))); clean(vids); clean(far); }
    // something changes while it is copied
    const V = at('changing'); huge(path.join(V, 'big.bin'), 400); put(path.join(V, 'z.txt'), 'z');
    p = await plan(V); let e = over(); let seen = new Promise((q) => { const o = hear; hear = (d) => { if (d.move && d.move.moved > 0) q(); o(d); }; }); await api.storageGo(p.ticket); await seen; put(path.join(V, 'new.txt'), 'made meanwhile'); r = await e;
    assert.strictEqual(r.done, 0); assert.match(r.error, /changed/); assert.ok(fs.existsSync(path.join(V, 'new.txt'))); assert.strictEqual(fs.statSync(path.join(V, 'big.bin')).size, 400 << 20); assert.ok(!fs.existsSync(to('changing'))); clean(vids); clean(far);
    // cancel halfway
    const vw = snap(V); p = await plan(V); e = over(); seen = new Promise((q) => { const o = hear; hear = (d) => { if (d.move && d.move.moved > 0) q(); o(d); }; }); await api.storageGo(p.ticket); await seen; await api.storageCancel(); r = await e;
    assert.deepStrictEqual([r.done, r.stopped, r.error], [0, true, '']); assert.deepStrictEqual(snap(V), vw); assert.ok(!fs.existsSync(to('changing'))); clean(vids); clean(far);
    console.log('in use, changed meanwhile, cancelled: ok');

    // the helper is killed halfway (a power cut), then HYPERSPACE starts again
    p = await plan(V); e = over(); const cp = require('child_process'); seen = new Promise((q) => { const o = hear; hear = (d) => { if (d.move && d.move.moved > 0) q(); o(d); }; }); await api.storageGo(p.ticket); await seen;
    api._killForTest(); r = await e; assert.match(r.error, /TIDY UP/);
    api = start(); assert.strictEqual((await api.storageState()).cutOff, 1); assert.ok(fs.existsSync(to('changing.hs-moving')));
    let t = await api.storageTidy(); assert.deepStrictEqual(t.map((x) => x.how), ['back']); assert.deepStrictEqual(snap(V), vw); clean(far); assert.strictEqual((await api.storageState()).cutOff, 0);
    // the later moments of a power cut, made by hand
    const tidy = (from, to_) => JSON.parse(cp.execFileSync(exe, ['--diskmove'], { input: JSON.stringify({ do: 'tidy', items: [{ from, to: to_ }] }) + '\n', windowsHide: true }).toString().trim().split('\n').pop()).tidy;
    put(path.join(at('p1.hs-old'), 'x'), '1'); put(path.join(to('p1.hs-moving'), 'x'), '1'); assert.strictEqual(tidy(at('p1'), to('p1')), 'back'); assert.ok(fs.existsSync(path.join(at('p1'), 'x')) && !fs.existsSync(to('p1.hs-moving')));
    put(path.join(at('p2.hs-old'), 'x'), '1'); put(path.join(to('p2'), 'x'), '1'); assert.strictEqual(tidy(at('p2'), to('p2')), 'both'); assert.ok(fs.existsSync(path.join(at('p2'), 'x')) && fs.existsSync(path.join(to('p2'), 'x')));
    put(path.join(at('p3.hs-delete'), 'x'), '1'); put(path.join(to('p3'), 'x'), '1'); assert.strictEqual(tidy(at('p3'), to('p3')), 'moved'); assert.ok(!fs.existsSync(at('p3.hs-delete')) && fs.existsSync(path.join(to('p3'), 'x')));
    const has = (...ps) => ps.forEach((q) => assert.ok(fs.existsSync(q), 'still there: ' + q));
    put(path.join(at('p4.hs-delete'), 'x'), '1'); assert.strictEqual(tidy(at('p4'), to('p4')), 'stuck', 'no copy there: not deleted, and not called whole'); has(path.join(at('p4.hs-delete'), 'x')); assert.ok(!fs.existsSync(at('p4')));
    put(path.join(at('p5.hs-delete'), 'x'), '1'); put(path.join(to('p5'), 'other'), '1'); assert.strictEqual(tidy(at('p5'), to('p5')), 'stuck', 'the copy lacks something'); has(path.join(at('p5.hs-delete'), 'x'));
    put(path.join(at('p6.hs-delete'), 'x'), '1'); put(path.join(to('p6.hs-moving'), 'x'), '1'); put(path.join(to('p6.hs-moving'), 'y'), '2'); assert.strictEqual(tidy(at('p6'), to('p6')), 'moved', 'the new name got lost'); has(path.join(to('p6'), 'y'));
    put(path.join(to('p7.hs-moving'), 'x'), '1'); assert.strictEqual(tidy(at('p7'), to('p7')), 'stuck', 'the only copy is never deleted'); has(path.join(to('p7.hs-moving'), 'x'));
    put(path.join(at('p11.hs-delete'), 'x'), '1'); put(path.join(to('p11'), 'x'), '2'); assert.strictEqual(tidy(at('p11'), to('p11')), 'stuck', 'same size, other bytes'); has(path.join(at('p11.hs-delete'), 'x'));
    const none = 'QRSTUVWXYZ'.split('').find((x) => !fs.existsSync(x + ':\\')); for (const s of ['.hs-old', '.hs-delete']) { put(path.join(at('p8' + s), 'x'), '1'); assert.strictEqual(tidy(at('p8'), none + ':\\p8'), 'away', 'the other drive is unplugged'); has(path.join(at('p8' + s), 'x')); }
    for (const q of ['p4', 'p5', 'p8', 'p11']) for (const s of ['.hs-old', '.hs-delete']) fs.rmSync(at(q + s), { recursive: true, force: true }); fs.rmSync(to('p7.hs-moving'), { recursive: true });
    // cleaning up fails after a cancel (something holds the half copy): TIDY UP is offered and works; two cut-off moves are both kept
    p = await plan(V); e = over(); seen = new Promise((q) => { const o = hear; hear = (d) => { if (d.move && d.move.moved > (210 << 20)) q(); o(d); }; }); await api.storageGo(p.ticket); await seen; const hold = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { cwd: to('changing.hs-moving'), stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }); await api.storageCancel(); r = await e; assert.strictEqual(r.done, 0);
    has(to('changing.hs-moving')); assert.strictEqual((await api.storageState()).cutOff, 1, 'what could not be cleaned up is remembered'); await new Promise((q) => { hold.on('exit', q); hold.kill(); }); assert.deepStrictEqual(snap(V), vw);
    const mf = path.join(tmp, 'data', 'storage', 'moves.json'), ms = JSON.parse(fs.readFileSync(mf)); put(path.join(at('p9.hs-old'), 'x'), '1'); ms.unshift({ id: 'x', at: 1, state: 'going', items: [{ from: at('p9'), to: to('p9'), bytes: 1, ok: false }, { from: at('p10'), to: none + ':\\p10', bytes: 1, ok: false }] }); fs.writeFileSync(mf, JSON.stringify(ms));
    api = start(); assert.strictEqual((await api.storageState()).cutOff, 2); t = await api.storageTidy(); assert.deepStrictEqual(t.map((x) => x.how), ['back', 'away', 'back']); assert.ok(!fs.existsSync(to('changing.hs-moving'))); has(path.join(at('p9'), 'x')); assert.strictEqual((await api.storageState()).cutOff, 1, 'the unplugged one stays on the list'); assert.deepStrictEqual(snap(V), vw); clean(far);
    console.log('power cut and TIDY UP: ok');

    // too little space: nothing starts. A single file. Two things at once. HYPERSPACE closing.
    const raw = (job) => cp.execFileSync(process.execPath, ['-e', `const p=require('child_process').spawn(${JSON.stringify(exe)},['--diskmove'],{windowsHide:true,stdio:['pipe','inherit','ignore']});p.stdin.write(${JSON.stringify(JSON.stringify(job) + '\n')});p.on('close',()=>process.exit(0));${job.hang ? `setTimeout(()=>p.stdin.end(),${job.hang});` : ''}`], { windowsHide: true }).toString().trim().split('\n').map((x) => JSON.parse(x));
    { const Z = put(at('open.bin'), big), h = fs.openSync(Z, 'r'); p = await plan(Z); r = await run(p); fs.closeSync(h); assert.strictEqual(r.done, 0, 'a single file a program has open'); assert.match(r.error, /in use/); assert.ok(fs.readFileSync(Z).equals(big)); clean(vids); clean(far); }
    t = raw({ do: 'move', items: [{ from: V, to: to('changing') }], reserve: 9e15 }).pop(); assert.match(t.error, /not enough free space/); assert.ok(!fs.existsSync(to('changing')));
    t = raw({ do: 'move', items: [{ from: V, to: to('changing') }], reserve: 0, hang: 120 }).pop(); assert.strictEqual(t.stopped, true, 'closing HYPERSPACE stops it: ' + JSON.stringify(t)); assert.deepStrictEqual(snap(V), vw); clean(vids); clean(far);
    const F = put(at('one file.mov'), big), G = put(path.join(at('second'), 'q'), 'q'); p = await plan(F, path.dirname(G)); r = await run(p, { link: true }); assert.strictEqual(r.done, 2, JSON.stringify(r)); assert.ok(!fs.existsSync(F) && fs.readFileSync(to('one file.mov')).equals(big)); assert.ok(fs.existsSync(G), 'through the signpost');
    // the real scanner on the test folder: right total, a two-named file once, links not walked but written down
    const o = path.join(tmp, 'scan.json'); cp.execFileSync(exe, ['--diskscan', H, '--out', o, '--min', '1000'], { windowsHide: true }); let j = JSON.parse(fs.readFileSync(o)); assert.strictEqual(j.tree.s, big.length); assert.strictEqual(j.tree.h, 2 * big.length);
    cp.execFileSync(exe, ['--diskscan', B, '--out', o, '--min', '0'], { windowsHide: true }); j = JSON.parse(fs.readFileSync(o)); assert.strictEqual(j.links.length, 1); assert.strictEqual(j.links[0][1].toLowerCase(), out.toLowerCase()); assert.strictEqual(j.tree.c, 1);
    console.log('no space, closing, several at once, scanner: ok');
  } finally {
    const gone = (d) => { try { (function free(x) { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const q = path.join(x, e.name); if (e.isSymbolicLink()) fs.unlinkSync(q); else if (e.isDirectory()) free(q); else fs.chmodSync(q, 0o666); } })(d); fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); } catch (e) { console.log('left behind:', d, e.message); } };
    gone(tmp); gone(far);
  }
}

async function page() {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'st-el-'))); await app.whenReady();
  const errs = [], shots = process.env.SHOTS;
  const w = new BrowserWindow({ show: false, width: 1400, height: 860, webPreferences: { offscreen: true, contextIsolation: true, sandbox: true } });
  w.webContents.on('console-message', (e) => { if ((e.level === 'error' || e.level === 'warning') && !/Electron Security Warning/.test(e.message)) errs.push(e.message); });
  const js = (s) => w.webContents.executeJavaScript(s), txt = (s) => js(`document.querySelector(${JSON.stringify(s)}).textContent`), send = (type, x, y, o = {}) => w.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...o });
  const mid = (s, i = 0) => js(`(() => { const r = document.querySelectorAll(${JSON.stringify(s)})[${i}].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const press = async (x, y) => { send('mouseMove', x, y, { button: undefined }); send('mouseDown', x, y); send('mouseUp', x, y); await wait(60); }, click = async (s, i) => press(...await mid(s, i));
  // a spot on the name bar (folder) or inside (file) of a box
  const spot = (p) => js(`(() => { const b = hsStorage.boxes().find((x) => !x.rest && x.path === ${JSON.stringify(p)}), r = document.getElementById('sg-map').getBoundingClientRect(); return [r.x + b.x + Math.min(30, b.w / 2), r.y + b.y + 9]; })()`);
  const shot = async (n) => { if (!shots) return; await wait(250); fs.writeFileSync(path.join(shots, n + '.png'), (await w.webContents.capturePage()).resize({ width: 1400 }).toPNG()); };
  const till = async (s, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(s)) return; await wait(60); } throw new Error('waited for ' + s); };
  await w.loadFile(path.join(__dirname, 'demo.html')); await till('hsStorage.boxes().length > 50'); await wait(300);
  const sam = 'C:\\Users\\sam', loops = sam + '\\Videos\\Tunnel loops';
  assert.strictEqual(await js(`document.querySelectorAll('.sg-drive').length`), 2); await shot('1-map');
  await press(...await spot(loops)); assert.deepStrictEqual(await js('hsStorage.picked()'), [loops]); assert.match(await txt('#sg-tray'), /Tunnel loops/); assert.match(await txt('#sg-tray'), /MOVE TO E:/);
  await wait(450); await press(...await spot(loops)); assert.deepStrictEqual(await js('hsStorage.picked()'), [], 'a second click lets go');
  await press(...await spot('C:\\Windows')); assert.deepStrictEqual(await js('hsStorage.picked()'), []); assert.match(await txt('#sg-tray'), /exactly here/, 'Windows is locked, and says why');
  await click('#sg-tray button');
  // double-click goes in, the path goes back out
  let s = await spot(sam); await press(...s); await press(...s); assert.strictEqual(await js('hsStorage.at()'), sam); await wait(100); await shot('2-inside');
  // drag onto the other drive
  s = await spot(loops); let d = await mid('.sg-drive', 1);
  send('mouseMove', ...s, { button: undefined }); send('mouseDown', ...s); for (let i = 1; i <= 6; i++) { send('mouseMove', s[0] + ((d[0] - s[0]) * i) / 6, s[1] + ((d[1] - s[1]) * i) / 6, { modifiers: ['leftButtonDown'] }); await wait(25); }
  assert.strictEqual(await js(`document.querySelectorAll('.sg-drive')[1].classList.contains('over')`), true); await shot('3-drag'); send('mouseUp', ...d); await till(`!!document.querySelector('.sg-box')`);
  assert.match(await txt('.sg-box'), /goes to E:\\Videos\\Tunnel loops/); await shot('4-question');
  assert.strictEqual(await js('document.activeElement.textContent'), 'CANCEL', 'Enter by accident moves nothing');
  await click('.sg-box label'); await click('#sg-go'); await till(`/Moving to/.test(document.getElementById('sg-tray').textContent)`); await wait(700); await shot('5-moving');
  await till(`/moved/.test(document.getElementById('sg-tray').textContent)`); await wait(100); await shot('6-done');
  assert.strictEqual(await js(`hs.calls.find((c) => c[0] === 'storageGo')[2].link`), true); assert.ok(!(await js(`hsStorage.boxes().some((b) => b.path === ${JSON.stringify(loops)})`)), 'gone from this map');
  await click('.sg-drive', 1); await till(`hsStorage.at() === 'E:\\\\'`); assert.ok(await js(`hsStorage.boxes().some((b) => b.path === 'E:\\\\Videos\\\\Tunnel loops')`), 'and on the other'); await wait(80); await shot('7-other-drive');
  // back again, from the list of moves; then a cancelled one
  await js(`[...document.querySelectorAll('#sg-tray button')].find((b) => /OK/.test(b.textContent))?.click()`); await wait(60); await click('#sg-tray [data-a=log]'); await wait(80); await click('.sg-box [data-undo]'); await till(`!!document.getElementById('sg-go')`); await click('#sg-go'); await till(`/moved back/.test(document.getElementById('sg-tray').textContent)`);
  await click('#sg-tray [data-a=ok]'); await click('.sg-drive', 0); await till(`hsStorage.at() === 'C:\\\\'`); await press(...await spot(loops)); await click('#sg-tray [data-to]'); await till(`!!document.getElementById('sg-go')`); await click('#sg-go'); await till(`!!document.querySelector('#sg-tray [data-a=cancel]')`); await click('#sg-tray [data-a=cancel]'); await till(`/Nothing was moved/.test(document.getElementById('sg-tray').textContent)`);
  // a drop beside the drives does nothing; Escape closes; the list works by keyboard; a narrow window has no sideways scroll
  await click('#sg-tray [data-a=ok]'); const n = await js(`hs.calls.filter((c) => c[0] === 'storagePlan').length`); s = await spot(loops); send('mouseDown', ...s); for (const k of [10, 40, 90]) { send('mouseMove', s[0] + k, s[1] + k, { modifiers: ['leftButtonDown'] }); await wait(20); } send('mouseUp', s[0] + 90, s[1] + 90); await wait(80); assert.strictEqual(await js(`hs.calls.filter((c) => c[0] === 'storagePlan').length`), n);
  w.setSize(760, 800); await wait(300); assert.ok(await js('document.documentElement.scrollWidth <= innerWidth')); await shot('8-narrow');
  // the very first time: "Reading" while it scans, nothing of it left over the boxes afterwards
  const over = `(() => { const e = document.getElementById('sg-empty'); return getComputedStyle(e).display !== 'none' && e.textContent; })()`;
  assert.strictEqual(await js(over), false);
  w.setSize(1400, 900); await w.loadFile(path.join(__dirname, 'demo.html'), { search: 'first' });
  await till(`/Reading C:/.test(${over})`); await till('hsStorage.boxes().length > 50'); await wait(200); assert.strictEqual(await js(over), false, 'the reading text goes away');
  assert.deepStrictEqual(errs, []); console.log('page: ok'); app.exit(0);
}

(async () => {
  if (process.versions.electron) return page();
  const what = process.argv[2];
  if (!what || what === 'rules') rules();
  if (what === 'move') await moves(process.argv[3]);
})().catch((e) => { console.error(e); if (process.versions.electron) require('electron').app.exit(1); else process.exit(1); });
