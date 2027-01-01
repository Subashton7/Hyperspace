// Bridge to HyperCore.exe (C#): launches it (elevated when allowed), then speaks newline-delimited JSON
// over a localhost socket. The core must present the per-launch token before anything else is accepted.
//
// Starting it: silent-admin task, else an admin prompt, else without admin rights; each only when the one before really didn't come.
// "Didn't come" = nothing connected in time. One that has connected but is still saying hello is on its way (an older HyperCore first
// reads its own 170 MB file for the fingerprint, which took over 10 s and got a second copy started beside it): it gets up to
// `greet` ms. Each launch has a token of its own, all of them are good for one hello in total, and the hello says which launch won.
// After "online" the core may still be busy asking for the fan hardware (`ready` false, minutes at worst): calls simply wait in line there.
const net = require('net');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const EventEmitter = require('events');

const TASK = 'HYPERSPACE Core';

function run(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, code: err ? err.code : 0, stdout, stderr }));
  });
}
const AT_START = new Set(['fans.set', 'overheat.set', 'mem.exclude', 'task.install', 'regulator.check', 'regulator.install']);
// PowerShell treats the curly single quotes as quotes too: double every one of them
const psQuote = (s) => `'${String(s).replace(/['‘’‚‛]/g, '$&$&')}'`;

class Core extends EventEmitter {
  // waits (ms): task, admin, plain = how long each launch may take to connect; greet = for a connected one to say hello; settings = what
  // the app sends by itself at every start, while the core isn't ready
  constructor({ exe, dataDir, waits = {} }) {
    super();
    this.waits = { task: 10000, admin: 15000, plain: 10000, greet: 90000, settings: 6 * 60e3, ...waits };
    this.tokens = new Map(); // token -> which launch it was given to
    this.greeting = new Set(); // connected, no hello yet
    this.gen = 0; // counts start() and stop(): a launch that was overtaken by either gives up
    this.exe = exe;
    this.dataDir = dataDir;
    this.connFile = path.join(dataDir, 'core-conn.json');
    this.status = { state: 'offline', elevated: false, mode: null, error: null, ready: false };
    this.pending = new Map();
    this.seq = 0;
    this.sock = null;
    this.server = null;
    this.exeHash(); // start fingerprinting the helper now, so it is ready when the silent-admin copy says hello
  }

  setStatus(patch) {
    Object.assign(this.status, patch);
    this.emit('status', { ...this.status });
  }

  get online() { return this.status.state === 'online'; }

  listen() {
    return (this.listening ||= new Promise((r) => {
      this.server = net.createServer((sock) => this.onSocket(sock));
      this.server.listen(0, '127.0.0.1', () => { this.port = this.server.address().port; r(); });
    }));
  }

  async start({ elevate = true, useTask = false } = {}) {
    if (process.platform === 'linux') return this.startLinux();
    if (!fs.existsSync(this.exe)) { this.setStatus({ state: 'offline', error: 'HyperCore.exe is missing (an antivirus may have removed it: reinstall HYPERSPACE)' }); return; }
    const gen = ++this.gen;
    await this.listen();
    if (gen !== this.gen) return;
    this.forgetLaunches();
    this.setStatus({ state: 'starting', error: null });
    const mine = () => gen === this.gen, there = () => !mine() || this.online;
    // one launch: go(token) starts it and answers false when it could not; true = no further launch is needed
    const launch = async (mode, ms, go) => {
      if (there()) return true;
      const token = crypto.randomBytes(24).toString('hex');
      this.tokens.set(token, mode);
      const ok = await go(token);
      if (there()) return true;
      if (ok === false) { this.tokens.delete(token); return false; } // (it never ran)
      return (await this.waitOnline(ms, true)) || !mine();
    };

    if (useTask && (await this.taskExists()) && await launch('task', this.waits.task, async (token) => {
      fs.writeFileSync(this.connFile, JSON.stringify({ port: this.port, token }));
      return (await run('schtasks.exe', ['/run', '/tn', TASK])).ok;
    })) return;
    if (elevate && await launch('uac', this.waits.admin, async (token) => {
      const cmd = `Start-Process -FilePath ${psQuote(this.exe)} -ArgumentList '--port','${this.port}','--token','${token}' -Verb RunAs -WindowStyle Hidden`;
      return (await run('powershell.exe', ['-NoProfile', '-Command', cmd])).ok;
    })) return;
    if (await launch('limited', this.waits.plain, async (token) => {
      this.child = spawn(this.exe, ['--port', String(this.port), '--token', token], { windowsHide: true, stdio: 'ignore' });
      this.child.on('error', (e) => { if (mine() && !this.online) this.setStatus({ state: 'offline', error: e.message }); });
    })) return;
    this.setStatus({ state: 'offline', error: 'core did not connect' });
  }

  // Linux: the helper is src/linux-core.js, run as an Electron utility process (plain Node, as the user, never
  // root). Not ELECTRON_RUN_AS_NODE: the packaged app has that fuse switched off (package.json electronFuses).
  async startLinux() {
    const gen = ++this.gen;
    await this.listen();
    if (gen !== this.gen) return;
    this.forgetLaunches();
    this.setStatus({ state: 'starting', error: null });
    const token = crypto.randomBytes(24).toString('hex');
    this.tokens.set(token, 'linux');
    const { utilityProcess } = require('electron');
    const child = this.child = utilityProcess.fork(path.join(__dirname, 'linux-core.js'), ['--port', String(this.port), '--token', token], { stdio: ['ignore', 'ignore', 'pipe'], serviceName: 'HYPERSPACE Linux core' });
    let lastErr = '';
    child.stderr?.on('data', (d) => { lastErr = String(d).slice(-400); });
    child.on('exit', () => { if (this.child === child) this.child = null; });
    if ((await this.waitOnline(this.waits.plain)) || gen !== this.gen) return;
    this.setStatus({ state: 'offline', error: 'Linux helper did not connect' + (lastErr ? ': ' + lastErr : '') });
  }

  // Nothing that was started before may still say hello.
  forgetLaunches() {
    this.tokens.clear();
    for (const s of this.greeting) s.destroy();
    this.greeting.clear();
  }

  // greet: one that has connected by then gets longer to say hello. One that still says nothing is hung up on, so it goes away by itself
  // and can't come in later beside the next launch.
  waitOnline(ms, greet = false) {
    if (this.online) return Promise.resolve(true);
    const gen = this.gen;
    return new Promise((resolve) => {
      let t = null;
      const end = (v) => { clearTimeout(t); this.off('online', yes); this.off('greeting', look); this.off('stopped', no); resolve(v); };
      const yes = () => end(true), no = () => end(false);
      const last = Date.now() + ms, limit = () => Math.max(last, ...[...this.greeting].map((s) => s.since + this.waits.greet));
      const look = () => {
        clearTimeout(t);
        if (gen !== this.gen) return no();
        const left = (greet ? limit() : last) - Date.now();
        if (left > 0) { t = setTimeout(look, left); return; }
        if (greet) { for (const s of this.greeting) s.destroy(); this.greeting.clear(); }
        no();
      };
      this.once('online', yes); this.once('stopped', no);
      if (greet) this.on('greeting', look); // somebody connected, or left again without a word
      look();
    });
  }

  onSocket(sock) {
    let buf = '';
    let authed = false;
    sock.setEncoding('utf8');
    if (!this.tokens.size) { sock.on('error', () => {}); sock.destroy(); return; } // nobody is expected
    sock.since = Date.now();
    this.greeting.add(sock);
    this.emit('greeting');
    sock.on('data', (chunk) => {
      buf += chunk;
      if (!authed && buf.length > 4096) { sock.destroy(); return; } // a stranger sending junk
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (!authed) {
          const token = typeof msg.hello === 'string' && [...this.tokens.keys()].find((t) => t.length === msg.hello.length && crypto.timingSafeEqual(Buffer.from(msg.hello), Buffer.from(t)));
          if (!token) { sock.destroy(); return; }
          const mode = this.tokens.get(token);
          this.tokens.clear(); // one use, for all of them: nobody can take over the connection later, and a launch that comes too late goes away
          authed = true;
          this.greeting.delete(sock);
          if (this.sock) this.sock.destroy();
          this.sock = sock;
          try { fs.unlinkSync(this.connFile); } catch {}
          // hashLater: the fingerprint follows as "core.hash", and "core.ready" when the hardware is there. An older core sends the
          // fingerprint along and says nothing about being ready.
          this.fingerprint = new Promise((r) => { this.gotHash = r; });
          this.firstIsReady = !msg.hashLater; // (its first answer to anything says so then)
          if (!msg.hashLater) this.gotHash(msg.hash);
          this.setStatus({ state: 'online', mode, elevated: !!msg.elevated, pid: msg.pid, path: msg.path || null, user: typeof msg.user === 'string' ? msg.user : null, stale: false, ready: false, error: null });
          this.checkStale(sock);
          this.emit('online');
          continue;
        }
        if (msg.id) {
          if (this.firstIsReady && !this.status.ready) { this.status.ready = true; this.emit('ready'); }
          const p = this.pending.get(msg.id);
          if (p) { this.pending.delete(msg.id); p(msg); }
        } else if (msg.ev === 'core.hash') this.gotHash(msg.data && msg.data.hash);
        else if (msg.ev === 'core.ready') { this.status.ready = true; this.emit('ready'); } // (no "status": what listens there does its work once per start)
        else if (msg.ev) this.emit('event', msg.ev, msg.data);
      }
    });
    sock.on('close', () => {
      if (this.greeting.delete(sock)) this.emit('greeting');
      if (sock !== this.sock) return;
      this.sock = null;
      this.dropCalls();
      this.setStatus({ state: 'offline', error: 'core exited', ready: false });
    });
    sock.on('error', () => {});
  }

  dropCalls() {
    for (const p of this.pending.values()) p({ ok: false, error: 'core disconnected' });
    this.pending.clear();
    this.gotHash?.(null);
  }

  // Is this the HyperCore that belongs to this HYPERSPACE? Known once both fingerprints are there; "status" says it then.
  async checkStale(sock) {
    const theirs = await this.fingerprint, own = theirs ? await this.exeHash(true) : null;
    if (sock === this.sock && theirs && own && theirs !== own) this.setStatus({ stale: true });
  }

  async call(cmd, args = {}, timeout = 20000) {
    if (!this.sock) throw new Error('core offline');
    // Admin set-up copies this very core to Program Files: not before it is known that it is the right one.
    if (/^(regulator|task)\.(check|install)$/.test(cmd)) {
      const sock = this.sock;
      await Promise.race([this.fingerprint.then((h) => h && this.exeHash(true)), new Promise((r) => { const t = setTimeout(r, 60e3); t.unref?.(); })]);
      if (sock !== this.sock) throw new Error('core disconnected');
      if (this.status.stale && cmd.startsWith('regulator.')) throw new Error('this HyperCore is from an older HYPERSPACE');
    }
    // what the app sends by itself at every start (the saved fan settings, admin set-up): not given up while the core still asks for the hardware
    if (!this.status.ready && AT_START.has(cmd)) timeout = Math.max(timeout, this.waits.settings);
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`${cmd} timed out`)); }, timeout);
      this.pending.set(id, (m) => { clearTimeout(t); m.ok ? resolve(m.data) : reject(new Error(m.error)); });
      this.sock.write(JSON.stringify({ id, cmd, args }) + '\n');
    });
  }

  async restart(opts) {
    this.stop();
    await new Promise((r) => setTimeout(r, 800));
    return this.start(opts);
  }

  stop() {
    this.gen++;
    this.forgetLaunches();
    if (this.sock) { this.sock.end(); this.sock = null; this.dropCalls(); }
    this.emit('stopped');
    this.setStatus({ state: 'offline', mode: null, ready: false });
  }

  // ----- optional: a scheduled task that starts the core elevated without a UAC prompt each launch -----
  async taskExists() { return (await run('schtasks.exe', ['/query', '/tn', TASK])).ok; }

  // Both run the core itself through one UAC prompt (no script file in between that anything could edit first).
  // The core copies itself to Program Files\HYPERSPACE Core and registers the task on that copy.
  async installTask(app) {
    await this.elevatedCore(['--task-install', '--conn', this.connFile, '--app', app]);
    return this.taskExists();
  }

  async removeTask() {
    await this.elevatedCore(['--task-remove']);
    return !(await this.taskExists());
  }

  async elevatedCore(args) {
    const list = args.map((a) => psQuote(`"${a}"`)).join(',');
    const r = await run('powershell.exe', ['-NoProfile', '-Command', `Start-Process -FilePath ${psQuote(this.exe)} -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList ${list}`]);
    return r.ok;
  }

  // the core build this app shipped with, to spot a silent-admin copy left over from an older version
  // (worked out in the background: hashing ~100 MB at once would freeze the window for a moment). null = not known yet;
  // wait = a promise for it instead (null then means it can't be read)
  exeHash(wait = false) {
    let k = '';
    try { const st = fs.statSync(this.exe); k = `${st.size}:${st.mtimeMs}`; } catch { return wait ? Promise.resolve(null) : null; }
    if (!this._hash || this._hash.k !== k) {
      const me = this._hash = { k, h: null };
      me.done = new Promise((resolve) => {
        const h = crypto.createHash('sha256');
        fs.createReadStream(this.exe).on('data', (d) => h.update(d)).on('end', () => resolve(me.h = h.digest('hex').toUpperCase())).on('error', () => { if (this._hash === me) this._hash = null; resolve(null); });
      });
    }
    return wait ? this._hash.done : this._hash.h;
  }
}

module.exports = { Core };
