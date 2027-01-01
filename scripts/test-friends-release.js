// What must hold before friends get a build: no admin task nobody asked for, a helper that takes no code from the user's
// environment, a GitHub build that can't be changed from outside, and a public copy that is marked and has nothing private in it.
// The admin rules run the real functions out of src/main.js with a stand-in helper: no task, prompt or window is ever made.
//   node scripts/test-friends-release.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { spawnSync, execFileSync } = require('child_process');
const root = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
let n = 0, bad = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${x}`); };

const main = read('src/main.js');
const cut = (from, to) => { const a = main.indexOf(from), b = main.indexOf(to, a); if (a < 0 || b < 0) throw new Error(`src/main.js changed: "${from}" not found`); return main.slice(a, b + to.length); };

// one run of the app's admin code: publicBuild or not, settings, what Windows already has; gives back what it asked the helper for
function adminCode({ publicBuild, useTask = false, hasTask = false, reg = null, regEnabled = true }) {
  const asked = [], box = {
    asked, config: { core: { useTask, elevate: false } }, process: { env: {}, execPath: 'HYPERSPACE.exe' }, console, broadcast() {}, setTimeout,
    app: { isPackaged: true }, regCfg: () => ({ enabled: regEnabled }), require: () => ({ publicBuild }),
    core: { connFile: 'c', online: true, status: { elevated: true }, taskExists: async () => hasTask, call: async (cmd) => { asked.push(cmd); return cmd === 'regulator.check' ? { task: !!reg, current: reg === 'current' } : {}; } },
  };
  vm.runInNewContext([
    cut('const SILENT_ADMIN =', ';\n'), cut('if (!SILENT_ADMIN && config.core', ';\n'),
    cut('let silentAdminTried', ';\n'), cut('async function dropSilentAdmin', '\n}\n'), cut('async function setupSilentAdmin', '\n}\n'),
    cut('let regEnsured', ';\n'), cut('async function ensureRegulator', '\n}\n'),
    'this.fn = { dropSilentAdmin, setupSilentAdmin, ensureRegulator };',
  ].join('\n'), box);
  return box;
}

async function admin() {
  let b = adminCode({ publicBuild: true, useTask: true });
  await b.fn.setupSilentAdmin(); ok('public: silent admin is never set up, also with an old setting', !b.asked.length && b.config.core.useTask === false, b.asked);
  b = adminCode({ publicBuild: true, hasTask: true });
  await b.fn.dropSilentAdmin(); await b.fn.dropSilentAdmin(); ok('public: a silent admin task from an older version is removed, once', b.asked.join() === 'task.remove', b.asked);
  b = adminCode({ publicBuild: false, useTask: true });
  await b.fn.setupSilentAdmin(); ok('private: silent admin still works when it was chosen', b.asked.join() === 'task.install', b.asked);
  for (const publicBuild of [true, false]) {
    const who = publicBuild ? 'public' : 'private';
    b = adminCode({ publicBuild }); await b.fn.ensureRegulator();
    ok(`${who}: RESTART AS ADMIN alone does not add the background regulator`, !b.asked.includes('regulator.install'), b.asked);
    b = adminCode({ publicBuild }); await b.fn.ensureRegulator(true);
    ok(`${who}: pressing ON adds it`, b.asked.includes('regulator.install'), b.asked);
    b = adminCode({ publicBuild, reg: 'old' }); await b.fn.ensureRegulator();
    ok(`${who}: one that is already there is refreshed after an update`, b.asked.includes('regulator.install'), b.asked);
  }
  ok('public: the SKIP ADMIN PROMPT call is refused', /coreTask: async \(action\) => \{\s*if \(action === 'install' && !SILENT_ADMIN\) throw/.test(main));
}

// a start-up hook is a DLL named in the user's environment that .NET loads before the program itself
function helper() {
  ok('the helper is built without start-up hooks', /<StartupHookSupport>false<\/StartupHookSupport>/.test(read('core/HyperCore.csproj')));
  const exe = [path.join(root, 'core/dist/x64/HyperCore.exe'), path.join(root, 'core/dist/HyperCore.exe')].find((f) => fs.existsSync(f));
  if (process.platform !== 'win32' || !exe) return console.log('skip  the built helper ignores a start-up hook (no helper built here)');
  // --watch-cable-check only counts USB devices. A helper that listens to the variable stops with "startup hook" here
  const r = spawnSync(exe, ['--watch-cable-check'], { env: { ...process.env, DOTNET_STARTUP_HOOKS: path.join(os.tmpdir(), 'hs-no-such-hook.dll') }, encoding: 'utf8', windowsHide: true, timeout: 30000 });
  ok('the built helper ignores a start-up hook', r.status === 0, `${r.status} ${String(r.stderr).slice(0, 200)}`);
}

function camera() {
  const cs = read('core/Privacy.cs'), watch = cs.slice(cs.indexOf('Name = "privacy"') - 3500, cs.indexOf('Name = "privacy"'));
  ok('the camera watcher starts again after an error', /for \(int fails = 0; fails < 10; fails\+\+\)/.test(watch) && /fails = 0;/.test(watch) && /finally/.test(watch));
  ok('the phone asks for the soft switch only', /setCam: \(on\) => api\.setCam\(!!on, false, true\)/.test(main));
  ok('the page does not promise that no app can open the camera', !/so no app can open it/.test(read('renderer/index.html')));
}

function github() {
  const dir = path.join(root, '.github/workflows');
  for (const f of fs.readdirSync(dir)) {
    const y = read('.github/workflows/' + f), uses = [...y.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
    ok(`${f}: every action is pinned to a commit`, uses.every((u) => /@[0-9a-f]{40}$/.test(u)), uses.filter((u) => !/@[0-9a-f]{40}$/.test(u)));
    ok(`${f}: only GitHub's own actions`, uses.every((u) => u.startsWith('actions/')), uses);
    const [top, ...jobs] = y.split(/^(?=  [a-z][\w-]*:\s*$)/m).reduce((a, p) => { if (!a.length || !/^jobs:/m.test(a[0])) { a[0] = (a[0] || '') + p; } else a.push(p); return a; }, []);
    ok(`${f}: read-only unless a job says otherwise`, /^permissions:\n  contents: read$/m.test(top));
    const writers = jobs.filter((j) => /:\s*write\b/.test(j));
    ok(`${f}: one job may write, and it runs no downloaded code`, writers.length <= 1 && writers.every((j) => !/npm |npx |node |dotnet |checkout@/.test(j)), writers.map((j) => j.slice(0, 30)));
  }
}

// 0.55.0 for Linux shipped files every user could change: the build takes that away, and GitHub checks the finished package
async function linuxFiles() {
  const hook = require('./after-pack'), y = read('.github/workflows/build.yml');
  ok('every build goes through after-pack', JSON.parse(read('package.json')).build.afterPack === './scripts/after-pack.js');
  const made = y.indexOf('electron-builder --linux'), check = y.indexOf('Only the owner may change the installed files'), kept = y.indexOf('upload-artifact', made);
  ok('GitHub checks the finished .deb and AppImage before they are kept', made > 0 && check > made && kept > check);
  let seen = null; const pub = require.resolve('./check-public-build'), pkg = require(path.join(root, 'package.json')), was = pkg.publicBuild, real = require(pub).default;
  require(pub).default = async (c) => { seen = c; };
  await hook.default({ electronPlatformName: 'win32' }); const quiet = seen; pkg.publicBuild = true; await hook.default({ electronPlatformName: 'win32' });
  pkg.publicBuild = was; require(pub).default = real;
  ok('after-pack looks for private files in a public build', quiet === null === !was && !!seen);
  if (process.platform === 'win32') return console.log('skip  file rights themselves (Windows has no rwx: run this on Linux)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-modes-')), f = (n, m) => { fs.writeFileSync(path.join(dir, n), ''); fs.chmodSync(path.join(dir, n), m); };
  fs.mkdirSync(path.join(dir, 'sub')); fs.chmodSync(path.join(dir, 'sub'), 0o777); f('app', 0o777); f('sub/data', 0o666); f('fine', 0o644);
  const mode = (n) => (fs.statSync(path.join(dir, n)).mode & 0o777).toString(8);
  ok('open files and folders are closed, the rest is left alone', hook.ownerWritesOnly(dir) === 3 && [mode('app'), mode('sub'), mode('sub/data'), mode('fine')].join() === '755,755,644,644');
  fs.rmSync(dir, { recursive: true, force: true });
}

// the real export into an empty folder, then a look at what came out
function publicCopy() {
  const script = path.join(root, 'scripts/export-public.js');
  if (!fs.existsSync(script)) return console.log('skip  public copy (this is the public copy)');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-public-'));
  try {
    const r = spawnSync(process.execPath, [script, '--version=0.55.1', out], { cwd: root, encoding: 'utf8', maxBuffer: 64e6, windowsHide: true });
    ok('the export finds nothing private and finishes', r.status === 0, (r.stdout + r.stderr).split('\n').filter((l) => /PRIVATE|Error|Fix/.test(l)).slice(0, 5).join(' | '));
    if (r.status !== 0) return;
    const p = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
    ok('public copy: marked as public, with the check on every build', p.publicBuild === true && /after-pack/.test(p.build.afterPack) && ['after-pack.js', 'check-public-build.js'].every((f) => fs.existsSync(path.join(out, 'scripts', f))));
    ok('public copy: no vault step before a build', !p.build.beforePack && !p.scripts['vault-train']);
    const top = fs.readdirSync(out);
    ok('public copy: no private folders', !['personal', '_to-install', 'notes-inbox', 'CLAUDE.md'].some((f) => top.includes(f)), top);
    ok('public copy: no security notes', !execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').some((f) => /security-check/i.test(f) && fs.existsSync(path.join(out, f))));
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
}

(async () => {
  ok('the private build is not marked as public', !fs.existsSync(path.join(root, 'personal')) || !JSON.parse(read('package.json')).publicBuild);
  for (const part of [admin, helper, camera, github, linuxFiles, publicCopy]) { try { await part(); } catch (e) { ok(part.name + ' ran to the end', false, e.stack); } }
  console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0);
})();
