// OPERATIONS > DEEP SCAN: the in-depth "what is my laptop doing and why is it loud" readings.
// Runs its own PowerShell (src/deepscan.ps1), separate from the mic / camera helper (hw.ps1), so a slow read can
// never hold that one up. The process only lives while someone is asking (DEEP SCAN on screen or its second-screen
// window open): it quits by itself 25 s after the last request (58 s if it was still starting). Counters come from the PerformanceCounter API,
// not WMI, so WmiPrvSE stays idle during games. Every answer is cached briefly so several windows cost one read.
const { spawn, execFile } = require('child_process');
const path = require('path');
const readline = require('readline');

function attach() {
  let ps = null, warm = false, seq = 0, idleTimer = null, retryAt = 0, fails = 0;
  const pending = new Map();
  // packaged builds keep the script outside the asar archive so PowerShell can read it
  const script = path.join(__dirname, 'deepscan.ps1').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');

  function start() {
    ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    // normal priority on purpose: below normal it never got a turn at 100% CPU, so the page stayed empty just when it was needed
    const me = ps; warm = false;
    readline.createInterface({ input: ps.stdout }).on('line', (line) => {
      const i = line.indexOf('|');
      if (i < 1) return;
      const cb = pending.get(line.slice(0, i));
      if (!cb) return;
      pending.delete(line.slice(0, i)); if (ps === me) warm = true;
      try { cb(JSON.parse(line.slice(i + 1))); } catch { cb({ ok: false, error: 'bad reply' }); }
    });
    ps.on('exit', () => {
      if (ps === me) ps = null;
      for (const cb of pending.values()) cb({ ok: false, error: 'reader stopped' });
      pending.clear();
    });
    ps.on('error', () => { if (ps === me) ps = null; });
  }

  function stop() {
    clearTimeout(idleTimer);
    if (ps) { try { ps.stdin.end(); } catch {} try { ps.kill(); } catch {} ps = null; }
  }

  function ask(cmd) {
    if (process.platform !== 'win32') return Promise.resolve({ ok: false, error: 'DEEP SCAN reads Windows counters: not on Linux yet' });
    if (!ps && Date.now() < retryAt) return Promise.resolve({ ok: false, error: 'resting after a stuck read' });
    if (!ps) start();
    clearTimeout(idleTimer);
    const patience = warm ? 12000 : 45000; // the first answer includes starting PowerShell and its counters: slow on a busy laptop
    idleTimer = setTimeout(stop, patience + 13000);
    return new Promise((resolve) => {
      const id = String(++seq);
      const timer = setTimeout(() => {
        // a read this slow means Windows' counters are stuck: stop and back off instead of piling up requests
        pending.delete(id);
        resolve({ ok: false, error: 'timeout' });
        fails++;
        retryAt = Date.now() + Math.min(10 * 60e3, 30e3 * 2 ** (fails - 1));
        const dead = ps;
        if (dead) { try { execFile('taskkill', ['/PID', String(dead.pid), '/T', '/F'], { windowsHide: true }, () => {}); } catch {} ps = null; }
      }, patience);
      pending.set(id, (r) => { clearTimeout(timer); if (r.ok) fails = 0; resolve(r); });
      try { ps.stdin.write(`${id} ${cmd}\n`); } catch { pending.delete(id); clearTimeout(timer); resolve({ ok: false, error: 'reader not running' }); }
    });
  }

  // one read shared by every window that asks within 1.5 s
  let last = null, lastT = 0, inflight = null;
  function deep() {
    if (last && Date.now() - lastT < 1500) return Promise.resolve(last);
    if (!inflight) inflight = ask('deep').then((r) => { if (r.ok) { last = r; lastT = Date.now(); } return r; }).finally(() => { inflight = null; });
    return inflight;
  }
  // RAM sticks, slots, graphics chips: they don't change while the PC runs
  let facts = null;
  function statics() {
    if (facts) return Promise.resolve(facts);
    return ask('static').then((r) => { if (r.ok) facts = r; return r; });
  }

  return { api: { deepScan: () => deep(), deepStatic: () => statics() }, stop };
}

module.exports = { attach };
