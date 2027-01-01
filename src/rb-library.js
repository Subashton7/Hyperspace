// CRATE's rekordbox library: `HyperCore --lib-serve`, an ordinary (non-admin) process of its own, never the hardware core, which may
// run as admin and must not open files any program can change. Started at the first question, ends with HYPERSPACE (stdin closes).
// One JSON line per question {id, cmd, args} on stdin, one per answer {id, ok, data | error} on stdout.
const fs = require('fs');
const { spawn } = require('child_process');

class RbLibrary {
  constructor(exe) { this.exe = exe; this.proc = null; this.seq = 0; this.waiting = new Map(); }

  get available() { return fs.existsSync(this.exe); }

  start() {
    if (this.proc) return this.proc;
    const p = spawn(this.exe, ['--lib-serve'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const mine = new Map(); // this process's own questions: a late 'exit' never drops the next one's
    this.proc = p; this.waiting = mine;
    let parts = [];
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      // (a whole library is one line of several MB: only join the pieces when the line is complete)
      let i;
      while ((i = d.indexOf('\n')) >= 0) {
        const line = parts.join('') + d.slice(0, i);
        parts = []; d = d.slice(i + 1);
        let m = null;
        try { m = JSON.parse(line); } catch { continue; }
        mine.get(m.id)?.(m);
      }
      if (d) parts.push(d);
    });
    const gone = (error) => {
      if (this.proc === p) this.proc = null; // the next question starts a new one
      for (const answer of [...mine.values()]) answer({ ok: false, error });
    };
    p.on('error', (e) => gone(`the rekordbox reader did not start (${e.code || e.message})`));
    p.on('close', () => gone('the rekordbox reader stopped'));
    p.stdin.on('error', () => {});
    return p;
  }

  call(cmd, args = {}, timeout = 20000) {
    return new Promise((resolve, reject) => {
      const p = this.start(), mine = this.waiting, id = ++this.seq;
      const t = setTimeout(() => { mine.delete(id); reject(new Error(`${cmd} timed out`)); }, timeout);
      mine.set(id, (m) => { mine.delete(id); clearTimeout(t); if (m.ok) resolve(m.data); else reject(new Error(m.error)); });
      p.stdin.write(JSON.stringify({ id, cmd, args }) + '\n');
    });
  }

  stop() { try { this.proc?.stdin.end(); } catch {} }
}

module.exports = { RbLibrary };
