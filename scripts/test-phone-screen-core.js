// PHONE SCREEN, the C# half: core/Screen.cs takes real pictures of this laptop's screen (kept in memory, only their sizes are printed, nothing
// is saved) and core/Mouse.cs turns places, text and keys into input that is only written to a log.  node scripts/test-phone-screen-core.js
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-screen-core-'));
let n = 0, bad = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${x}`); };
const dn = [process.env.HS_DOTNET, 'C:/dev/tools/dotnet/dotnet.exe', path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'dotnet', 'dotnet.exe')].find((f) => f && fs.existsSync(f)) || 'dotnet';
const out = path.join(tmp, 'out'), log = path.join(tmp, 'log.txt'), obj = path.join(tmp, 'obj') + path.sep;
const b = spawnSync(dn, ['build', path.join(__dirname, 'screen-core-harness'), '-c', 'Release', '-o', out, `-p:BaseIntermediateOutputPath=${obj}`, `-p:MSBuildProjectExtensionsPath=${obj}`, '-nologo', '-v:q'], { encoding: 'utf8', windowsHide: true, env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1' } });
if (b.status) { console.log('FAIL  build', b.stdout, b.stderr); process.exit(1); }
function start(env = {}) {
  const p = spawn(path.join(out, 'ScreenTest.exe'), [], { env: { ...process.env, HS_TEST_MOUSE_LOG: log, ...env }, windowsHide: true, stdio: ['pipe', 'pipe', process.env.HS_TEST_SCREEN_TIMES ? 'inherit' : 'ignore'] });
  let id = 0, buf = ''; const wait = new Map();
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); wait.get(m.id)?.(m); wait.delete(m.id); } });
  return { call: (cmd, args = {}) => new Promise((r) => { wait.set(++id, r); p.stdin.write(JSON.stringify({ id, cmd, args }) + '\n'); }), end: () => p.stdin.end() };
}
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
(async () => {
  const h = start();
  const l = (await h.call('screen.list')).data;
  ok('the monitors are listed in real pixels', l.mons.length >= 1 && l.mons.every((m) => m[0] >= 800 && m[1] >= 600), JSON.stringify(l));
  console.log('      monitors', JSON.stringify(l.mons));
  const [mw, mh] = l.mons[0], whole = { mon: 0, x: 0, y: 0, w: 1, h: 1, ow: 1200, q: 62 };
  let r = await h.call('screen.grab', { ...whole, full: true }); const d = r.data || {};
  if (d.secure) console.log('SKIP  the laptop is locked right now: no picture can be taken');
  else {
    const jpg = Buffer.from(d.jpg || '', 'base64');
    ok('a whole picture is a real JPEG of the size asked', jpg[0] === 0xff && jpg[1] === 0xd8 && d.ow === 1200 && Math.abs(d.oh - 1200 * mh / mw) < 2 && d.w === d.ow && d.h === d.oh, r.error || JSON.stringify({ ...d, jpg: jpg.length }));
    ok('it is not one flat colour (a black picture is only a few KB)', jpg.length > 12000, jpg.length);
    console.log('      whole picture', Math.round(jpg.length / 1024), 'KB');
    const ts = []; let same = 0, part = 0, kb = 0;
    for (let i = 0; i < 40; i++) {
      const t = process.hrtime.bigint(); r = await h.call('screen.grab', whole); ts.push(Number(process.hrtime.bigint() - t) / 1e6);
      if (r.data.same) same++; else { part++; kb += r.data.jpg.length * 0.75 / 1024; }
    }
    ok('looking again takes well under a tenth of a second', med(ts) < 100, med(ts));
    console.log(`      again: ${med(ts).toFixed(1)} ms median, ${same} unchanged, ${part} changed (${(kb / Math.max(1, part)).toFixed(0)} KB each)`);
    r = await h.call('screen.grab', { mon: 0, x: 0.25, y: 0.25, w: 0.2, h: 0.2, ow: 1920, q: 62 });
    ok('zoomed in: just that part, never more than the real pixels, sent whole', r.data.ow === Math.round(mw * 0.2) && r.data.w === r.data.ow && r.data.h === r.data.oh, JSON.stringify({ ...r.data, jpg: 0 }));
    r = await h.call('screen.grab', { mon: 0, x: 0.8, y: 0.8, w: 0.2, h: 0.2, ow: 1920, q: 62, full: true });
    ok('the far bottom right corner is in the picture too (display scaling cuts nothing off)', r.data.ow === Math.round(mw * 0.2) && r.data.jpg.length * 0.75 > 4000, `${r.data.ow} ${r.data.jpg?.length}`);
    console.log('      corner', Math.round(r.data.jpg.length * 0.75 / 1024), 'KB');
    r = await h.call('screen.grab', { mon: 99, x: 5, y: -3, w: 9, h: 'x', ow: 1e9, q: 1e9, full: true });
    ok('nonsense numbers are brought back to something sane', r.ok && r.data.ow === Math.min(2560, l.mons.at(-1)[0]), r.error || r.data.ow);
  }
  await h.call('screen.end'); h.end();
  // ---- places, text and keys (log only) ----
  const MON = '0,0,1920,1080;-2560,-200,0,1240'; // the main one, and a bigger one to its left
  const run = async (env, args) => {
    fs.writeFileSync(log, ''); const q = start({ HS_TEST_MONITORS: MON, ...env }); const a = await q.call('mouse.do', args); q.end();
    return { a: a.data, log: fs.readFileSync(log, 'utf8').trim().split(/\r?\n/).filter(Boolean) };
  };
  const px = (s) => { const [, x, y] = s.split(' ').map(Number); return [Math.floor(x * 4480 / 65536) - 2560, Math.floor(y * 1440 / 65536) - 200]; };
  let t = await run({}, { ops: [['a', 0, 0, 0], ['a', 1, 1, 0], ['a', 0.5, 0.5, 0], ['a', 0, 0, 1], ['a', 1, 1, 1], ['a', 0.5, 0.5, 7]] });
  ok('a place on a monitor lands on exactly that pixel, on both monitors', JSON.stringify(t.log.map(px)) === '[[0,0],[1919,1079],[960,540],[-2560,-200],[-1,1239]]' && t.a.skipped === 1, JSON.stringify(t.log.map(px)));
  t = await run({}, { ops: [['a', 0.1, 0.1, 0], ['d', 'l'], ['u', 'l'], ['t', 'hi'], ['k', 'enter']] });
  ok('without keys = true text and keys do nothing, the click still works', t.log.length === 3 && t.a.skipped === 2, t.log.join());
  t = await run({}, { keys: true, ops: [['t', 'é\n\u0007x'], ['k', 'copy'], ['k', 'no such key'], ['t', 'a'.repeat(65)]] });
  ok('text goes in as typed, control characters are left out, unknown keys and long text are refused', t.log.slice(0, 4).join() === 'K down u233,K up u233,K down u120,K up u120' && t.a.skipped === 2, t.log.join());
  ok('COPY = Ctrl down, C down, C up, Ctrl up', t.log.slice(4).join() === 'K down v17,K down v67,K up v67,K up v17', t.log.slice(4).join());
  const EL = { HS_TEST_ELEVATED: '1', HS_TEST_MOUSE_ADMIN_UNDER: '1' };
  t = await run(EL, { keys: true, ops: [['t', 'x'], ['k', 'enter'], ['a', 0, 0, 0], ['d', 'l'], ['u', 'l']] });
  ok('typing into, or clicking, a window that runs as admin is blocked', t.log.length === 1 && t.a.blocked === 3, t.log.join());
  t = await run(EL, { keys: true, admin: true, ops: [['k', 'enter']] });
  ok('...unless the admin tick is on', t.log.length === 2, t.log.join());
  const t0 = Date.now(); t = await run({ HS_TEST_ELEVATED: '1', HS_TEST_MOUSE_ADMIN_UNDER: '0' }, { keys: true, ops: [['k', 'alttab'], ['t', 'x']] });
  ok('text right after ALT+TAB waits for the new window before it is checked', t.log.length === 6 && Date.now() - t0 >= 150, `${t.log.length} ${Date.now() - t0}`);
  const w = start({ HS_TEST_MONITORS: MON, HS_TEST_ELEVATED: '1', HS_TEST_MOUSE_ADMIN_UNDER: '0' }), doit = async (...ops) => { const s = Date.now(); await w.call('mouse.do', { keys: true, ops }); return Date.now() - s; };
  await doit(['t', 'x']); const rest = () => new Promise((r) => setTimeout(r, 300)), ms = {};
  ms.plain = await doit(['t', 'a'], ['t', 'b']); await rest(); ms.space = await doit(['t', 'a b'], ['t', 'c']); await rest();
  ms.press = await doit(['d', 'l'], ['t', 'a']); await rest(); await w.call('mouse.release'); ms.release = await doit(['t', 'a']); w.end();
  ok('text also waits after a press, a space, and a button let go by a phone that left; plain typing does not', ms.plain < 100 && ms.space >= 140 && ms.press >= 140 && ms.release >= 120, JSON.stringify(ms));
  t = await run({ HS_TEST_ELEVATED: '1', HS_TEST_MOUSE_ADMIN_UNDER: '0' }, { keys: true, ops: Array.from({ length: 40 }, () => ['k', 'enter']) });
  ok('a flood of those is cut off instead of holding everything up', t.a.blocked > 20 && t.a.applied >= 5, JSON.stringify(t.a));
  console.log(`\n${n - bad}/${n} passed`);
  setTimeout(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} process.exit(bad ? 1 : 0); }, 300);
})();
