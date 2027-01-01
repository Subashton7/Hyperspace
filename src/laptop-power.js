// RESTART / POWER OFF this laptop from the phone or HYPERSPACE Watch (2026-12-25, watch contract section 11.2). Every rule is in this
// file; src/main.js only wires it up, src/power-window.js draws the countdown on the laptop.
//
//   ask  -> a one-use id, good for 20 s, for the one who asked and nobody else (a watch session, or one trusted phone)
//   go   -> with that id: a countdown of 15 s, on the laptop, the phones and the watches. Anybody of them can STOP it
//   zero -> HYPERSPACE's own pages save, then a NORMAL shutdown.exe (no /f, no /t above 0: Windows would force programs shut)
//
//   - ONE plan at a time for everybody, in memory only: closing or restarting HYPERSPACE forgets it
//   - never late: a sleep, a changed clock or a program that hung for seconds during the wait cancels it, it does not fire afterwards
//   - never claims what did not happen: Windows says no, or the laptop is still on 30 s later -> that is said
//   - the real Windows call exists only in the installed app: windowsDoor() gives null in every dev, snapshot and test run, and looks
//     again right before the call
'use strict';
const crypto = require('crypto');
const path = require('path');

const FLAG = Object.freeze({ restart: '/r', off: '/s' }); // the only two things this can ever do
const LIMITS = { askMs: 20e3, countMs: 15e3, tickMs: 250, gapMs: 3000, saveMs: 3000, stuckMs: 30e3, lastMs: 120e3, asksPerMin: 6, asksPerMinAll: 12 };

const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
const sameId = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

// deps: fire(kind) -> Promise<{ ok, code }> or null (a test run: nothing happens), save() -> Promise (HYPERSPACE's own pages),
//       now() the clock on the wall, mono() a clock that only runs forward, every(fn, ms) -> stop(), later(fn), limits, log(m)
function create(deps = {}) {
  const o = { ...LIMITS, ...(deps.limits || {}) };
  const now = deps.now || Date.now, mono = deps.mono || (() => performance.now());
  const every = deps.every || ((fn, ms) => { const t = setInterval(fn, ms); return () => clearInterval(t); });
  const later = deps.later || setImmediate; // (told after the answer to the one who asked is on its way)
  const log = deps.log || (() => {});
  const ears = new Set(), asks = new Map(); // asks: who -> the times they asked
  let plan = null, last = null, stopTick = null;

  // ---------- what the others are told: never the id, never who holds it ----------
  const left = () => (plan ? Math.max(0, Math.ceil(((plan.st === 'ask' ? o.askMs : o.countMs) - (mono() - plan.m0)) / 1000)) : 0);
  function state() {
    if (plan && plan.st === 'count') return { st: 'count', k: plan.kind, left: left(), by: plan.by, name: plan.name };
    if (plan && plan.st !== 'ask') return { st: 'now', k: plan.kind, by: plan.by, name: plan.name };
    return { st: '', ...(last && mono() - last.at < o.lastMs ? { m: last.m, ...(last.bad ? { bad: 1 } : {}) } : {}) };
  }
  const tell = () => { const s = state(); for (const fn of ears) later(() => { try { fn(s); } catch {} }); };

  function put(p) { plan = p; if (!stopTick) stopTick = every(tick, o.tickMs); }
  // the end of a plan. bad = something that went wrong, not a STOP
  function end(why, bad) {
    const p = plan; if (!p) return;
    plan = null; p.id = null; if (stopTick) { stopTick(); stopTick = null; }
    if (p.st === 'ask') { if (why) later(() => { try { p.ended(why); } catch {} }); return; } // (only the asker ever knew of it)
    last = { m: why, at: mono(), bad: !!bad }; log(`power: ${p.kind} ended: ${why}`); tell();
  }

  // ---------- time ----------
  // Two clocks. Both must have moved the same little bit since the last look: otherwise the laptop slept, hung or got another time.
  function slipped(p) {
    const m = mono(), w = now(), dm = m - p.mAt, dw = w - p.wAt;
    p.mAt = m; p.wAt = w;
    return dm > o.gapMs || dm < 0 || Math.abs(dw - dm) > o.gapMs || Math.abs((w - p.w0) - (m - p.m0)) > o.gapMs;
  }
  function tick() {
    const p = plan; if (!p) return;
    const gone = mono() - p.m0;
    if (p.st === 'sent') { if (gone >= o.stuckMs) end('Still on: a program is holding it back. Look at the laptop.', true); return; }
    if (slipped(p)) return end(p.st === 'ask' ? 'Too late. Ask again.' : 'Cancelled: the laptop was asleep or too busy', true);
    if (p.st === 'ask') { if (gone >= o.askMs) end('Too late. Ask again.'); return; }
    if (p.st === 'count') { if (gone >= o.countMs) save(p); return; }
    if (p.saved || gone >= o.saveMs) fire(p);
  }
  const restart = (p, st) => { p.st = st; p.m0 = p.mAt = mono(); p.w0 = p.wAt = now(); };
  function save(p) {
    restart(p, 'save'); tell();
    Promise.resolve().then(() => (deps.save ? deps.save() : null)).catch(() => {}).then(() => { p.saved = true; if (plan === p) tick(); });
  }
  function fire(p) {
    if (plan !== p || p.st !== 'save') return;
    restart(p, 'sent');
    if (!deps.fire) return end('Test run: nothing happens to the laptop', true);
    log(`power: ${p.kind}, asked by the ${p.by}`);
    Promise.resolve().then(() => deps.fire(p.kind)).then((r) => { if (plan === p && !(r && r.ok)) end(windowsSaid(r && r.code), true); }, () => { if (plan === p) end(windowsSaid(0), true); });
  }

  // ---------- asking ----------
  const no = (m) => ({ ok: false, m });
  function tooMany(key) {
    const t = mono(); let all = 0;
    for (const [k, l] of asks) { const f = l.filter((x) => t - x < 60e3); if (f.length) asks.set(k, f); else asks.delete(k); all += f.length; }
    const mine = asks.get(key) || [];
    if (mine.length >= o.asksPerMin || all >= o.asksPerMinAll) return true;
    asks.set(key, [...mine, t]); return false;
  }
  // a = { owner: who may say go (a session, a phone), key: whom the limit counts for, by: 'watch' | 'phone', name, kind, ended(why) }
  function ask(a) {
    if (!a || typeof a.owner !== 'string' || !a.owner || typeof a.kind !== 'string' || !Object.hasOwn(FLAG, a.kind)) return no('This laptop doesn\'t know that');
    tick();
    if (plan && !(plan.st === 'ask' && plan.owner === a.owner)) return no(plan.st === 'ask' ? 'Somebody else is asking right now. Try again.' : 'It is already counting down');
    if (tooMany(String(a.key || a.owner))) return no('Too many tries. Wait a minute.');
    end(''); // (their own older question)
    const id = crypto.randomBytes(4).toString('hex');
    const p = { kind: a.kind, owner: a.owner, by: a.by === 'phone' ? 'phone' : 'watch', name: String(a.name || a.by || '').replace(/[^\x20-\x7e\u00a1-\u00ff]/g, '').slice(0, 24), id, ended: a.ended || (() => {}), saved: false };
    restart(p, 'ask'); put(p);
    return { ok: true, id, left: left() };
  }
  function go(owner, id) {
    tick();
    if (!plan || plan.st !== 'ask' || plan.owner !== owner || !plan.id) return no('That was too late. Ask again.'); // (somebody else's question is left alone)
    if (typeof id !== 'string' || !sameId(id, plan.id)) { end(''); return no('That was too late. Ask again.'); } // one try per question
    plan.id = null; last = null; restart(plan, 'count'); log(`power: counting down, ${plan.kind}, by the ${plan.by}`); tell();
    return { ok: true, left: left() };
  }
  // from any side. A question that is not counting yet can only be taken back by the one who asked it
  function stop(by, owner) {
    if (!plan || (plan.st === 'ask' && plan.owner !== owner)) return no('Nothing is counting down');
    if (plan.st === 'ask') { end(''); return { ok: true }; }
    if (plan.st === 'sent') return no('Too late, Windows is already closing');
    end(`Stopped on the ${['watch', 'phone'].includes(by) ? by : 'laptop'}`);
    return { ok: true };
  }

  return {
    ask, go, stop, state,
    // the asker left, was forgotten or may not any more: the question goes, a running countdown stays (a restart is exactly when one leaves)
    gone: (owner, why = '') => { if (plan && plan.st === 'ask' && plan.owner === owner) end(why); },
    canStop: () => !!plan && (plan.st === 'count' || plan.st === 'save'),
    // sleep, no countdown window, HYPERSPACE closing: over, whoever asked. What Windows was told already can't be taken back
    cancel: (why) => { if (plan && plan.st !== 'sent') end(why, true); },
    listen: (fn) => { ears.add(fn); return () => ears.delete(fn); },
  };
}

// what shutdown.exe gives back when it did not start (Windows' own error numbers)
function windowsSaid(code) {
  if (code === 5 || code === 1314) return 'Windows did not allow it';
  if (code === 1115 || code === 1190) return 'Windows is already busy closing';
  if (code === 1271) return 'Windows won\'t do it while the laptop is locked';
  return `Windows said no${Number.isInteger(code) && code ? ` (${code})` : ''}. The laptop stays on.`;
}

// ---------- the one door to Windows ----------
const TEST_ENV = ['HS_SNAPSHOT', 'HS_SERVER', 'CLAUDECODE', 'HS_USERDATA', 'HS_WATCH_TEST'];
// only the installed app on Windows, started by its user: anything else, or anything unknown, is a no
function isReal({ app, env, platform, argv }) {
  try { return !!app && app.isPackaged === true && platform === 'win32' && !!env && !TEST_ENV.some((k) => env[k]) && Array.isArray(argv) && !argv.some((a) => /^--user-data-dir/.test(a)); } catch { return false; }
}
// -> fire(kind), or null when nothing may happen. run = the tests' stand-in for child_process.spawn; without one the running
// program itself is looked at again, right before the call, whatever was handed in here
function windowsDoor({ app, env = process.env, platform = process.platform, argv = process.argv, run = null } = {}) {
  if (!isReal({ app, env, platform, argv })) return null;
  return (kind) => new Promise((resolve, reject) => {
    if (typeof kind !== 'string' || !Object.hasOwn(FLAG, kind)) return reject(new Error('no such thing'));
    if (!run && !isReal({ app: require('electron').app, env: process.env, platform: process.platform, argv: process.argv })) return reject(new Error('not in a test run'));
    const exe = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'shutdown.exe');
    const c = (run || require('child_process').spawn)(exe, [FLAG[kind], '/t', '0'], { windowsHide: true, stdio: 'ignore' });
    c.on('error', reject);
    c.on('exit', (code) => resolve({ ok: code === 0, code }));
  });
}

// ---------- the phone's side (src/remote.js calls it for POST /api/power, after its gates and its own-token check) ----------
// who = { hash, name }: the trusted phone. valid(hash) = is it still trusted; auto() = does HYPERSPACE start by itself after signing in
function phoneDoor(power, { valid, auto = () => false }) {
  let asker = '';
  const own = (hash) => `phone:${hash}`;
  return {
    call(who, b) {
      const a = b && typeof b === 'object' ? b.a : '', me = own(who.hash);
      if (a === 'state') return { ok: true, ...power.state(), auto: !!auto() };
      if (a === 'ask') { const r = power.ask({ owner: me, key: me, by: 'phone', name: who.name, kind: b.k }); if (r.ok) asker = who.hash; return r; }
      if (a === 'go') return power.go(me, b.id);
      if (a === 'drop') { power.gone(me); return { ok: true }; }
      if (a === 'stop') return power.stop('phone', me);
      return { ok: false, m: 'This laptop doesn\'t know that' };
    },
    // a phone was forgotten on the laptop, or the key changed
    revalidate() { if (asker && !valid(asker)) { power.gone(own(asker)); asker = ''; } },
  };
}

module.exports = { create, windowsDoor, isReal, phoneDoor, windowsSaid, FLAG, LIMITS };
