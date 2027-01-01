// What the DEEP SCAN reader (src/deepscan.ps1) costs: starts it, asks for `deep` every <ms> for <n> reads, then prints the
// time of the first answer, the average / worst answer time, the PowerShell process CPU time used per read, and its memory.
// Usage: node scripts/deepscan-cost.js [path-to-ps1] [reads=30] [everyMs=2000]. Hidden window, no sound, nothing is written.
const { spawn, execFileSync } = require('child_process');
const path = require('path'), readline = require('readline');
const script = path.resolve(process.argv[2] || path.join(__dirname, '..', 'src', 'deepscan.ps1'));
const N = Number(process.argv[3]) || 30, EVERY = Number(process.argv[4]) || 2000;
const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
const pending = new Map(); let seq = 0;
readline.createInterface({ input: ps.stdout }).on('line', (l) => { const i = l.indexOf('|'); const cb = pending.get(l.slice(0, i)); if (cb) { pending.delete(l.slice(0, i)); cb(l.slice(i + 1)); } });
const ask = (cmd) => new Promise((res) => { const id = String(++seq), t0 = process.hrtime.bigint(); pending.set(id, (txt) => res({ ms: Number(process.hrtime.bigint() - t0) / 1e6, bytes: txt.length, txt })); ps.stdin.write(`${id} ${cmd}\n`); });
const proc = () => { try { const o = execFileSync('powershell.exe', ['-NoProfile', '-Command', `$p = Get-Process -Id ${ps.pid}; "$($p.TotalProcessorTime.TotalMilliseconds)|$($p.WorkingSet64)"`], { windowsHide: true }).toString().trim().split('|'); return { cpuMs: Number(o[0]), ws: Number(o[1]) }; } catch { return null; } };
(async () => {
  const first = await ask('deep');
  const p0 = proc(); const lat = [], sizes = [];
  for (let k = 0; k < N; k++) { await new Promise((r) => setTimeout(r, EVERY)); const r = await ask('deep'); lat.push(r.ms); sizes.push(r.bytes); }
  const p1 = proc();
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const out = { script: path.basename(script), reads: N, everyMs: EVERY, firstAnswerMs: Math.round(first.ms), avgAnswerMs: Math.round(avg(lat)), worstAnswerMs: Math.round(Math.max(...lat)), replyKB: Math.round(avg(sizes) / 102.4) / 10,
    cpuMsPerRead: p0 && p1 ? Math.round((p1.cpuMs - p0.cpuMs) / N) : null, cpuPctAtThisRate: p0 && p1 ? Math.round((p1.cpuMs - p0.cpuMs) / (N * EVERY) * 1000) / 10 : null, workingSetMB: p1 ? Math.round(p1.ws / 1048576) : null };
  console.log(JSON.stringify(out));
  try { ps.stdin.end(); ps.kill(); } catch {}
  process.exit(0);
})();
