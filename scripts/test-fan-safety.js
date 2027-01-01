// Fan safety: real HyperCore programs (background regulator, HYPERSPACE's fan part, fan guard) on a PRETEND laptop (core/FanSim.cs).
// Every way HYPERSPACE can end or go wrong must leave the fans driven by something alive, or with the laptop's own control.
// Touches no real fan: refuses to run as admin, own names, throwaway folders. Time runs 10x (HS_FAN_SPEED).
//   node scripts/test-fan-safety.js [HyperCore.exe] [only=part of a name] [lanes=3] [speed=10] [first=0: another number when two runs go at once]
// Default program: core/dist/test/HyperCore.exe (dotnet build core -c Debug -o core/dist/test)
const { spawn, spawnSync, execFile } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(k + '=')); return a ? a.slice(k.length + 1) : d; };
const EXE = path.resolve(process.argv[2] && !/^(only|lanes|speed|first)=/.test(process.argv[2]) ? process.argv[2] : path.join(__dirname, '../core/dist/test/HyperCore.exe'));
const SPEED = +arg('speed', 10), LANES = +arg('lanes', 3), ONLY = arg('only', ''), FIRST = +arg('first', 0);
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-fansafe-'));
const dotnet = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'dotnet');
const env = { ...process.env, HS_FAN_SPEED: String(SPEED) };
if (!env.DOTNET_ROOT && fs.existsSync(dotnet)) env.DOTNET_ROOT = dotnet;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sec = (s) => s * 1000 / SPEED; // seconds of the pretend laptop

const AGGR = { cpu: [[40, 10], [55, 22], [65, 38], [75, 60], [82, 85], [88, 100]], gpu: [[40, 10], [52, 25], [62, 45], [70, 70], [77, 90], [82, 100]] };
const CONFIG = { fans: { mode: 'curve', ...AGGR }, overheat: { enabled: true, cpu: 95, gpu: 89 }, regulator: { enabled: true, power: 'off', healthCheck: false } };

class Laptop {
  constructor(name, lane) {
    this.dir = path.join(base, name.replace(/[^a-z0-9]+/gi, '-').slice(0, 50)); this.lane = lane; this.kids = new Map();
    fs.mkdirSync(this.dir, { recursive: true });
    this.heat(60); this.put('config.json', JSON.stringify(CONFIG));
  }
  p(f) { return path.join(this.dir, f); }
  put(f, t) { for (let i = 0; ; i++) try { fs.writeFileSync(this.p(f), t); return; } catch (e) { if (i > 40) throw e; } }
  del(f) { for (let i = 0; ; i++) try { fs.rmSync(this.p(f), { force: true }); return; } catch (e) { if (i > 40) throw e; } }
  read(f) { for (let i = 0; i < 20; i++) try { return fs.readFileSync(this.p(f), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ''; } return ''; }
  heat(c, g = c - 5) { this.put('sensors.txt', `${c} ${g} -1 -1`); }
  fault(role, what) { what ? this.put(`fault-${role}.txt`, what) : this.del(`fault-${role}.txt`); }
  env(extra) { return { ...env, HS_FAN_LANE: String(this.lane), ...extra }; }
  start(role, args, extra) {
    const c = spawn(EXE, args, { windowsHide: true, stdio: 'ignore', env: this.env(extra) });
    c.gone = false; c.on('exit', (code) => { c.gone = true; c.code = code; });
    this.kids.set(role, c); return c;
  }
  reg() { return this.start('regulator', ['--regulator', '--regulator-test', this.dir]); }
  core(role = 'core') { return this.start(role, ['--fan-core-test', this.dir], { HS_ROLE: role }); }
  kill(role) { this.kids.get(role).kill('SIGKILL'); }
  neverSlow(n) { const slow = this.log().slice(n).filter((x) => x.what === 'auto' || (/^[cg]pu=/.test(x.what) && +x.what.slice(4) < 85)); this.ok(!slow.length, 'not slower for one moment: ' + slow.map((x) => x.role + ' ' + x.what).slice(0, 5)); }
  async freeze(role, on) { const r = await run(this, ['--fan-sim-freeze', String(this.kids.get(role).pid), on ? 'on' : 'off']); this.ok(r.code === 0, 'frozen: ' + r.code); }
  guardPid() { const m = [...this.read('fan-guard.log').matchAll(/start pid=(\d+)/g)]; return m.length ? +m.at(-1)[1] : 0; }
  alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
  mode() { const m = this.read('ec.txt').split(' ')[0]; return { 1: 'auto', 2: 'max', 3: 'custom' }[m] || 'auto'; }
  pct() { return +(this.read('ec.txt').split(' ')[2] || 0); }
  log() { return this.read('ec.log').trim().split('\n').filter(Boolean).map((l) => { const [ms, pid, role, ...w] = l.split(' '); return { ms: +ms, pid: +pid, role, what: w.join(' ') }; }); }
  // who set a curve speed, one entry per stretch: a regulator and a core taking turns at it would show as a, b, a, b
  drivers() { const o = []; for (const l of this.log()) if (/^(custom|cpu=|gpu=)/.test(l.what) && o.at(-1) !== l.role) o.push(l.role); return o; }
  async until(what, f, s = 20) { const end = Date.now() + sec(s) + 4000; while (Date.now() < end) { if (f()) return true; await sleep(25); } throw new Error('not in time: ' + what + ` (mode ${this.mode()} ${this.pct()}%)`); }
  ok(v, what) { if (!v) throw new Error(what + ` (mode ${this.mode()} ${this.pct()}%)`); }
  async driving(role) { await this.until(role + ' drives', () => this.mode() === 'custom' && this.drivers().at(-1) === role, 60); }
  // the proof that something alive drives them: hotter = faster, set by that program
  async follows(role) {
    await this.driving(role);
    this.heat(50); await sleep(sec(6)); await this.until(role + " slows them down when cool", () => this.pct() < 50, 120); const n = this.log().length, was = this.pct();
    this.heat(84); await this.until(role + ' follows the heat', () => this.pct() >= Math.min(80, was + 20), 60);
    const who = new Set(this.log().slice(n).filter((l) => /^(custom|cpu=|gpu=)/.test(l.what)).map((l) => l.role));
    this.ok(who.size === 1 && who.has(role), 'only ' + role + ' sets speeds, not ' + [...who]);
    this.heat(60);
  }
  async guardUp() { await this.until('the guard is there', () => /fan controls reached/.test(this.read('fan-guard.log')) && this.alive(this.guardPid()), 60); }
  async end() {
    for (const c of this.kids.values()) if (!c.gone) c.kill('SIGKILL');
    await sleep(600); // (one may be starting right now)
    for (const pid of this.read('guards.txt').split(/\s+/).filter(Boolean)) try { process.kill(+pid, 'SIGKILL'); } catch {}
    const pids = [...this.kids.values()].map((c) => c.pid).concat(this.read('guards.txt').split(/\s+/).filter(Boolean).map(Number));
    for (let i = 0; i < 100 && pids.some((p) => this.alive(p)); i++) await sleep(50); // (the next case uses the same names)
    await sleep(100);
  }
}
const run = (l, args) => new Promise((r) => execFile(EXE, args, { windowsHide: true, env: l.env(), timeout: 60000 }, (e, out) => r({ code: e ? e.code : 0, out })));

const cases = {
  'normal quit: straight to the regulator': async (l) => {
    l.reg(); await l.driving('regulator'); l.core(); await l.follows('core');
    const n = l.log().length; l.put('close-core', '');
    await l.until('the core is gone', () => l.kids.get('core').gone, 30);
    l.ok(/handed straight/.test(l.read('core.log')), 'the core heard the regulator say yes');
    l.ok(!l.log().slice(n).some((x) => x.what === 'auto'), 'no stop at automatic in between');
    await l.follows('regulator'); l.ok(l.drivers().join() === 'regulator,core,regulator', 'one after the other: ' + l.drivers());
  },
  'quit on a very busy laptop (the 25 December case)': async (l) => {
    l.reg(); await l.driving('regulator'); l.core(); await l.driving('core');
    l.fault('regulator', 'slow ' + sec(2)); l.put('close-core', '');
    await l.until('the core is gone', () => l.kids.get('core').gone, 60);
    l.ok(l.mode() === 'auto' || l.drivers().at(-1) === 'regulator', 'nobody left a speed behind');
    l.fault('regulator'); await l.follows('regulator'); l.ok(l.drivers().join() === 'regulator,core,regulator', 'never two at once: ' + l.drivers());
  },
  'the regulator hangs 40 s in the middle of the hand-over': async (l) => {
    l.reg(); await l.driving('regulator'); l.core(); await l.driving('core');
    l.fault('regulator', 'hang'); l.put('close-core', '');
    await l.until('the core gives them to the laptop instead', () => l.kids.get('core').gone && l.mode() === 'auto', 60); l.ok(/fans back with the laptop/.test(l.read('core.log')) && !/handed straight/.test(l.read('core.log')), 'the core did it itself, not the guard behind it');
    await sleep(sec(40)); l.ok(l.mode() === 'auto', 'still with the laptop');
    l.fault('regulator'); await l.follows('regulator'); l.ok(l.drivers().join() === 'regulator,core,regulator', 'never two at once: ' + l.drivers());
  },
  'quit without a regulator': async (l) => {
    l.put('no-guard', ''); l.core(); await l.driving('core'); l.put('close-core', '');
    await l.until('gone', () => l.kids.get('core').gone); l.ok(l.mode() === 'auto', 'with the laptop'); l.ok(/fans back with the laptop/.test(l.read('core.log')), 'read back');
  },
  'the core crashes': async (l) => {
    l.reg(); await l.driving('regulator'); l.core(); await l.driving('core'); l.put('crash-core', '');
    await l.until('gone', () => l.kids.get('core').gone); await l.follows('regulator');
  },
  'the core is killed': async (l) => {
    l.reg(); await l.driving('regulator'); l.core(); await l.driving('core'); const t = Date.now(); l.kill('core');
    await l.until('the regulator has them', () => l.drivers().at(-1) === 'regulator', 15); l.secs = (Date.now() - t) * SPEED / 1000; await l.follows('regulator');
  },
  'no regulator was ever set up, and the core is killed': async (l) => {
    l.core(); await l.guardUp(); await l.driving('core'); const t = Date.now(); l.kill('core');
    await l.until('the guard gives them to the laptop', () => l.mode() === 'auto' && l.log().at(-1).role === 'guard', 30); l.secs = (Date.now() - t) * SPEED / 1000;
  },
  'no regulator, and the core is ended with everything it started (End process tree)': async (l) => {
    l.core(); await l.guardUp(); await l.driving('core'); const g = l.guardPid(), t = Date.now();
    await new Promise((r) => execFile('taskkill', ['/F', '/T', '/PID', String(l.kids.get('core').pid)], { windowsHide: true }, r));
    await l.until('the core is gone', () => l.kids.get('core').gone); l.ok(l.alive(g), 'the guard is still there');
    await l.until('the guard gives them to the laptop', () => l.mode() === 'auto' && l.log().at(-1).role === 'guard', 30); l.secs = (Date.now() - t) * SPEED / 1000;
  },
  'the core hangs, then wakes up': async (l) => {
    l.reg(); await l.guardUp(); l.core(); await l.driving('core'); await sleep(sec(5)); const t = Date.now(); l.fault('core', 'hang');
    await l.until('the guard gives them to the laptop', () => l.mode() === 'auto', 80); l.secs = (Date.now() - t) * SPEED / 1000;
    l.ok(l.log().at(-1).role === 'guard', 'it was the guard'); l.fault('core'); await l.follows('core');
    await l.until('the guard stands back', () => /looks after the fans again/.test(l.read('fan-guard.log'))); l.ok(!l.drivers().slice(2).includes('regulator'), 'the regulator never drove beside it');
  },
  'the regulator is killed': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); const t = Date.now(); l.kill('regulator');
    await l.until('with the laptop', () => l.mode() === 'auto', 20); l.secs = (Date.now() - t) * SPEED / 1000;
    await l.until('its task is started', () => /would start the regulator/.test(l.read('fan-guard.log'))); l.reg(); await l.follows('regulator');
  },
  'the regulator hangs, then wakes up': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); await sleep(sec(5)); l.fault('regulator', 'hang');
    await l.until('with the laptop', () => l.mode() === 'auto', 80); l.fault('regulator'); await l.follows('regulator');
  },
  'everything is killed at once, then the task starts the regulator': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); l.core(); await l.driving('core');
    l.kill('core'); l.kill('regulator'); process.kill(l.guardPid(), 'SIGKILL'); await sleep(sec(10)); l.ok(l.mode() === 'custom', '(nobody is left: this is the gap)');
    l.reg(); await l.follows('regulator'); await l.until('and a guard again', () => l.alive(l.guardPid()), 30);
  },
  'the guard is killed': async (l) => {
    l.reg(); await l.guardUp(); const old = l.guardPid(); process.kill(old, 'SIGKILL');
    await l.until('a new one', () => l.guardPid() !== old && l.alive(l.guardPid()), 40); await l.follows('regulator');
  },
  'two copies of the core: the second one keeps its hands off': async (l) => {
    l.reg(); await l.driving('regulator'); l.core(); await l.driving('core'); l.core('core2'); await l.until('it says so', () => /leaving them alone/.test(l.read('core2.log')), 60); await sleep(sec(15)); l.put('close-core2', '');
    await l.until('the second is gone', () => l.kids.get('core2').gone, 30);
    l.ok(!l.log().some((x) => x.role === 'core2'), 'not one command from it'); await l.follows('core');
  },
  'two copies of the core: the first closes, the second goes on': async (l) => {
    l.reg(); await l.driving('regulator'); l.core(); await l.driving('core'); l.core('core2'); await sleep(sec(8)); l.put('close-core', '');
    await l.until('the first is gone', () => l.kids.get('core').gone, 40); await l.follows('core2');
    const d = l.drivers(); l.ok(d.lastIndexOf('core') < d.indexOf('core2'), 'never two at once: ' + d);
  },
  'an update: the regulator is stopped and a new one started': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); const r = await run(l, ['--regulator-stop', '--test']); l.ok(r.code === 0, 'stopped: ' + r.code);
    l.ok(l.mode() === 'auto', 'with the laptop'); await l.until('the guard leaves too', () => !l.alive(l.guardPid()), 30); l.ok(l.mode() === 'auto', 'still');
    l.reg(); await l.follows('regulator'); await l.until('with a guard', () => l.alive(l.guardPid()), 30);
  },
  'an update while HYPERSPACE is open': async (l) => {
    l.reg(); await l.driving('regulator'); l.core(); await l.driving('core'); await run(l, ['--regulator-stop', '--test']); await l.follows('core');
    l.reg(); await sleep(sec(15)); await l.follows('core'); l.put('close-core', ''); await l.follows('regulator');
  },
  'sleep and wake': async (l) => {
    l.reg(); await l.driving('regulator'); l.put('sleep', ''); await l.until('the laptop has them', () => l.mode() === 'auto'); await sleep(sec(60)); l.ok(l.mode() === 'auto', 'all night'); l.del('sleep'); await l.follows('regulator');
    l.core(); await l.driving('core'); l.put('sleep', ''); await l.until('from the core too', () => l.mode() === 'auto'); l.del('sleep'); await l.follows('core');
  },
  'Windows shuts down': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); l.core(); await l.driving('core');
    const r = await run(l, ['--fan-sim-endsession']); l.ok(/3 told/.test(r.out), 'all three were told: ' + r.out);
    await l.until('with the laptop', () => l.mode() === 'auto'); await sleep(sec(20)); l.ok(l.mode() === 'auto', 'and nobody takes them again');
  },
  'temperatures can not be read': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); l.fault('regulator', 'blind'); await l.until('the laptop has them', () => l.mode() === 'auto'); await sleep(sec(20)); l.ok(l.mode() === 'auto', 'stays'); l.fault('regulator'); await l.follows('regulator');
  },
  'too hot, then the temperatures are gone': async (l) => {
    l.reg(); await l.driving('regulator'); l.heat(99); await l.until('full speed', () => l.mode() === 'max'); l.fault('regulator', 'blind'); await sleep(sec(60)); l.ok(l.mode() === 'max', 'stays on full speed'); l.fault('regulator'); l.heat(60); await l.follows('regulator');
  },
  'the regulator is killed while it is too hot': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); l.kill('regulator'); l.heat(97); await l.until('the guard goes to full speed', () => l.mode() === 'max', 40); l.heat(60); await l.until('and back when cool', () => l.mode() === 'auto', 80);
  },
  'the laptop refuses to take the fans back': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); l.fault('guard', 'refuse-auto'); l.kill('regulator'); await l.until('full speed instead', () => l.mode() === 'max', 30); l.fault('guard'); await l.until('back once it does', () => l.mode() === 'auto', 30);
  },
  'the fan controls answer nobody': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); for (const r of ['regulator', 'guard']) l.fault(r, 'hang');
    await l.until('less heat by the power mode', () => /power mode to efficiency/.test(l.read('fan-guard.log')), 200); for (const r of ['regulator', 'guard']) l.fault(r); await l.follows('regulator'); await l.until('power mode back', () => /power mode back/.test(l.read('fan-guard.log')), 60);
  },
  'broken settings file': async (l) => {
    l.put('config.json', '{"fans":{"mode":"cur'); l.reg(); await l.until('it runs', () => /start pid/.test(l.read('regulator.log')), 60); await sleep(sec(10)); l.ok(l.mode() === 'auto', 'with the laptop');
    l.put('config.json', JSON.stringify(CONFIG)); await l.follows('regulator'); l.put('config.json', '{"fans":'); await sleep(sec(8)); await l.follows('regulator');
  },
  'a curve that would cook it': async (l) => {
    l.put('config.json', JSON.stringify({ ...CONFIG, fans: { mode: 'curve', cpu: [[40, 60], [60, 0], [100, 0]], gpu: [[40, 0], [100, 0]] } })); l.heat(60); l.reg(); await l.driving('regulator'); await sleep(sec(8));
    const warm = l.pct(); l.heat(87, 70); await l.until('at least half speed at 87 degrees', () => l.pct() >= 50, 60); l.ok(l.pct() >= warm, 'never slower when hotter');
  },
  'regulator switched off, core killed': async (l) => {
    l.put('config.json', JSON.stringify({ ...CONFIG, regulator: { enabled: false } })); l.reg(); l.core(); await l.guardUp(); await l.driving('core'); const t = Date.now(); l.kill('core'); await l.until('with the laptop', () => l.mode() === 'auto', 20); l.secs = (Date.now() - t) * SPEED / 1000; l.ok(!l.drivers().includes('regulator'), 'the regulator stayed out of it');
    await l.until('the guard leaves, so another fan program can do its thing', () => !l.alive(l.guardPid()), 260);
  },
  'an old regulator without a heartbeat is left alone': async (l) => {
    l.put('no-beat', ''); l.reg(); await l.guardUp(); await l.driving('regulator'); await sleep(sec(70)); l.ok(!l.log().some((x) => x.role === 'guard'), 'the guard sent nothing'); await l.follows('regulator');
    l.kill('regulator'); await l.until('and when it is gone the laptop has them', () => l.mode() === 'auto', 20);
  },
  'HYPERSPACE takes the fans while the regulator is in the middle of a round': async (l) => {
    l.put('no-guard', ''); l.reg(); await l.driving('regulator'); await sleep(sec(8)); l.fault('regulator', 'hang-speed'); l.heat(84, 79); await l.until('it is setting a speed', () => fs.existsSync(l.p('hanging-regulator')), 30);
    const n = l.log().length; l.core(); await l.until('the core has the name', () => /waiting for the background/.test(l.read('core.log')), 9); await sleep(sec(25)); l.fault('regulator'); await l.driving('core'); await sleep(sec(5));
    const late = l.log().slice(n).filter((x) => x.role === 'regulator' && /^(custom|cpu=|gpu=|max)/.test(x.what)); l.ok(late.length <= 1, 'only the one command that was on its way, not ' + late.map((x) => x.what)); await l.follows('core');
  },
  'the core is frozen solid, then goes on': async (l) => {
    l.reg(); await l.guardUp(); l.core(); await l.driving('core'); await sleep(sec(5)); await l.freeze('core', true); await l.until('the guard gives them to the laptop', () => l.mode() === 'auto', 90);
    await sleep(sec(30)); l.ok(l.mode() === 'auto', 'stays'); await l.freeze('core', false); await l.follows('core');
  },
  'the regulator is frozen solid, HYPERSPACE opens, then it goes on': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); await sleep(sec(5)); await l.freeze('regulator', true); await l.until('the laptop has them', () => l.mode() === 'auto', 90);
    l.core(); await l.follows('core'); await l.freeze('regulator', false); await sleep(sec(10)); await l.follows('core');
    const n = l.log().length; await sleep(sec(10)); l.ok(!l.log().slice(n).some((x) => x.role === 'regulator'), 'the regulator keeps off'); l.put('close-core', ''); await l.follows('regulator');
  },
  'a new guard, and the core hangs before it said a word': async (l) => {
    l.put('no-guard', ''); l.reg(); await l.driving('regulator'); l.core(); await l.driving('core'); await l.freeze('core', true); l.del('no-guard');
    await l.until('the guard gives them to the laptop', () => l.mode() === 'auto', 120);
  },
  'an old helper hangs and it gets really hot': async (l) => {
    l.put('no-beat', ''); l.reg(); await l.guardUp(); l.core(); await l.driving('core'); await l.freeze('core', true); l.heat(98);
    await l.until('full speed', () => l.mode() === 'max' && l.log().at(-1).role === 'guard', 90);
  },
  'killed on full speed while it is still 88 degrees': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); l.heat(99); await l.until('full speed', () => l.mode() === 'max'); l.heat(88); await sleep(sec(3)); const n = l.log().length; l.kill('regulator');
    await sleep(sec(40)); l.ok(l.mode() === 'max' && !l.log().slice(n).some((x) => x.what === 'auto'), 'not slower for one moment'); l.heat(60); await l.until('automatic when cool', () => l.mode() === 'auto', 80);
  },
  'killed at 97 degrees, the next regulator comes while it is still hot': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); l.heat(97); await l.until('full speed', () => l.mode() === 'max'); l.kill('regulator'); await sleep(sec(8)); l.heat(92, 80); const n = l.log().length;
    l.reg(); await l.driving('regulator'); await sleep(sec(5)); l.neverSlow(n); l.heat(60); await l.follows('regulator'); await l.until('with a guard', () => l.alive(l.guardPid()), 30);
  },
  'HYPERSPACE opens while the guard has full speed on': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); l.kill('regulator'); l.heat(97); await l.until('full speed', () => l.mode() === 'max', 40); l.heat(92, 80); const n = l.log().length;
    l.core(); await l.driving('core'); await sleep(sec(5)); l.neverSlow(n); await l.follows('core');
  },
  'HYPERSPACE opens while the regulator has full speed on': async (l) => {
    l.reg(); await l.driving('regulator'); l.heat(97); await l.until('full speed', () => l.mode() === 'max'); l.heat(92, 80); const n = l.log().length;
    l.core(); await l.driving('core'); await sleep(sec(5)); l.neverSlow(n); await l.follows('core');
  },
  'an update while it is hot': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); l.heat(93); await sleep(sec(5)); await run(l, ['--regulator-stop', '--test']); await l.until('the guard stays, on full speed', () => l.mode() === 'max', 30);
    l.heat(70); l.reg(); await l.follows('regulator'); await l.until('with a new guard', () => l.alive(l.guardPid()), 30);
  },
  'Windows shuts down while the core hangs': async (l) => {
    l.reg(); await l.driving('regulator'); await l.guardUp(); l.core(); await l.driving('core'); await l.freeze('core', true); await run(l, ['--fan-sim-endsession']);
    await l.until('the guard gives them to the laptop', () => l.mode() === 'auto' && l.log().at(-1).role === 'guard', 30);
  },
  'an old helper without a heartbeat is left alone': async (l) => {
    l.reg(); await l.guardUp(); l.put('no-beat', ''); l.core(); await l.driving('core'); await sleep(sec(70)); l.ok(!l.log().some((x) => x.role === 'guard'), 'the guard sent nothing'); l.ok(l.mode() === 'custom', 'still driving');
  },
};

(async () => {
  if (!fs.existsSync(EXE)) { console.error('no program at ' + EXE); process.exit(2); }
  const names = Object.keys(cases).filter((n) => n.includes(ONLY)), left = [...names]; let bad = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(LANES, names.length) }, async (_, lane) => {
    for (let n; (n = left.shift());) {
      const l = new Laptop(n, FIRST + lane), t = Date.now(); let err = null;
      try { await cases[n](l); } catch (e) { err = e; }
      await l.end();
      console.log((err ? 'FAIL  ' : 'ok    ') + n + (l.secs ? ` (safe after ${l.secs.toFixed(0)} s)` : '') + `  [${((Date.now() - t) / 1000).toFixed(1)} s]` + (err ? '\n        ' + err.message + '\n        ' + l.dir : ''));
      if (err) bad++;
    }
  }));
  console.log(`${names.length - bad} of ${names.length} ok in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (!bad) fs.rmSync(base, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
})();
