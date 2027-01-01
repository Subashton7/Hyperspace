// CRATE's rekordbox reader and the "nothing is unpacked into Temp" rule. A made-up library and a stand-in program: HyperCore itself is never started.
// node scripts/test-core-library.js
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const { unpacked } = require('./bundle-files');
const { RbLibrary } = require('../src/rb-library');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-library-')), root = path.join(__dirname, '..');
let n = 0, bad = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${typeof x === 'string' ? x : JSON.stringify(x)}`); };
const dn = [process.env.HS_DOTNET, 'C:/dev/tools/dotnet/dotnet.exe', path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'dotnet', 'dotnet.exe')].find((f) => f && fs.existsSync(f)) || 'dotnet';
const publish = (name, self, old) => new Promise((res) => {
  const o = path.join(tmp, name), obj = path.join(tmp, name + '-obj') + path.sep;
  const p = spawn(dn, ['publish', path.join(__dirname, 'library-core-harness'), '-c', 'Release', '-r', 'win-x64', '--self-contained', 'true', '-p:PublishSingleFile=true', `-p:IncludeNativeLibrariesForSelfExtract=${self}`,
    `-p:BaseIntermediateOutputPath=${obj}`, `-p:MSBuildProjectExtensionsPath=${obj}`, `-p:BaseOutputPath=${path.join(tmp, name + "-bin") + path.sep}`, ...(old ? ['-p:OLD=1'] : []), '-o', o, '-nologo', '-v:q'], { windowsHide: true, env: { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1' } });
  let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  p.on('close', (c) => { if (c) { console.log('FAIL  build', log); process.exit(1); } res(path.join(o, 'LibraryTest.exe')); });
});
(async () => {
  // the switch comes from the real build script, so putting the old one back fails here
  const self = /IncludeNativeLibrariesForSelfExtract=(\w+)/.exec(fs.readFileSync(path.join(root, 'scripts/build-core.js'), 'utf8').replace(/^\s*\/\/.*$/gm, ''))[1];
  const [exe, oldExe] = await Promise.all([publish('now', self, false), publish('old', 'true', true)]);
  const env = { ...process.env, HS_TEST_LIB_DIR: path.join(tmp, 'lib') };
  const run = (e, a, extra = {}) => spawnSync(e, a, { env: { ...env, ...extra }, encoding: 'utf8', windowsHide: true }).stdout.trim().split(/\r?\n/);

  ok('the build check sees that the old way unpacks the database DLL', unpacked(oldExe).includes('e_sqlcipher.dll'), unpacked(oldExe));
  ok('the build check finds nothing to unpack now', unpacked(exe).length === 0, unpacked(exe));
  // a program without admin rights puts its own file where .NET unpacks
  const x = path.join(tmp, 'extract'), ex = { DOTNET_BUNDLE_EXTRACT_BASE_DIR: x };
  run(oldExe, ['--where', '--old'], ex);
  const sub = path.join(x, 'LibraryTest', fs.readdirSync(path.join(x, 'LibraryTest'))[0]);
  fs.copyFileSync(path.join(sub, 'e_sqlcipher.dll'), path.join(sub, 'iphlpapi.dll'));
  let w = run(oldExe, ['--where', '--old'], ex);
  ok('the hole, the old way: a planted "Windows" DLL is the one that gets loaded', w.some((l) => l.toLowerCase() === path.join(sub, 'iphlpapi.dll').toLowerCase()), w);
  const y = path.join(tmp, 'extract2');
  w = run(exe, ['--where'], { DOTNET_BUNDLE_EXTRACT_BASE_DIR: y });
  ok('now: nothing is unpacked, the Windows DLL is Windows\' own', !fs.existsSync(y) && w.some((l) => /\\windows\\system32\\iphlpapi\.dll$/i.test(l)), w);
  const own = w.find((l) => /e_sqlcipher/i.test(l)) || '';
  ok('now: the database DLL comes from its own folder', own.toLowerCase().startsWith(path.join(tmp, 'lib', 'native').toLowerCase()), w);
  fs.appendFileSync(own, 'x'); const size = fs.statSync(own).size;
  run(exe, ['--where']); ok('a changed database DLL is replaced, not used', fs.statSync(own).size === size - 1);
  const [adm] = run(exe, ['--folders']);
  ok('as admin it only goes to the admin-only folder in Program Files', adm.toLowerCase() === path.join(process.env.ProgramFiles, 'HYPERSPACE Core').toLowerCase(), adm);

  run(exe, ['--make']);
  const had = process.env.HS_TEST_LIB_DIR; process.env.HS_TEST_LIB_DIR = env.HS_TEST_LIB_DIR; // (src/rb-library.js starts the program itself)
  const lib = new RbLibrary(exe);
  const [l, f0] = await Promise.all([lib.call('lib.load', { refresh: true }), lib.call('lib.features')]);
  const t = l.tracks?.[0] || {};
  ok('the library is read from the encrypted database', l.ok && l.tracks.length === 1 && t.title === 'Made up' && t.artist === 'Café Ünïcode' && t.bpm === 140 && t.key === '4A' && t.cues?.[0]?.[4] === -1 && t.cues?.[0]?.[0] === 1000, l);
  ok('playlists too', l.playlists[0]?.name === 'Set' && l.playlists[0].tracks[0] === '101', l.playlists);
  const wv = await lib.call('lib.wave', { id: '101', cols: 400 });
  ok('waveform and beats', wv.ok && wv.kind === 'color' && Buffer.from(wv.data, 'base64').length === 1600 && wv.beats.length === 256, { ...wv, data: 0, beats: 0 });
  ok('the drop is found', f0['101']?.d1 === 32, f0);
  const fx = await lib.call('lib.dropFix', { id: '101', which: 1, ms: 41143 }), f1 = await lib.call('lib.features');
  ok('SET DROP is kept and used', fx.ok && fx.corrections === 1 && f1['101'].fx1 === true && f1['101'].d1 === 24, { fx, f1 });
  ok('an unknown question gets an error, not silence', await lib.call('nope').then(() => false, (e) => /unknown command/.test(e.message)));
  const first = lib.proc; first.kill(); await new Promise((r) => first.once('close', r));
  ok('it starts again after a crash', (await lib.call('lib.wave', { id: '101', cols: 10 })).ok);
  const last = lib.proc, ended = new Promise((r) => { last.once('exit', () => r(true)); setTimeout(() => r(false), 5000); });
  lib.stop(); ok('it ends when HYPERSPACE closes', await ended);
  const none = new RbLibrary(path.join(tmp, 'missing.exe'));
  ok('a missing program is a plain error', !none.available && await none.call('lib.load').then(() => false, (e) => /did not start/.test(e.message)));
  if (had === undefined) delete process.env.HS_TEST_LIB_DIR; else process.env.HS_TEST_LIB_DIR = had;

  const hub = fs.readFileSync(path.join(root, 'core/Hub.cs'), 'utf8'), main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  ok('the hardware core (maybe admin) has no library commands, and the app asks it none', !/"lib\.|new Library|RbSql/.test(hub) && !/core\.call\('lib\./.test(main));
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch {}
  console.log(bad ? `${bad} of ${n} FAILED` : `all ${n} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL ', e); process.exit(1); });
