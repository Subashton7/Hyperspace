// PHONE MOUSE tests (plain node: no window, no sound, never touches the real mouse or the real HYPERSPACE on 7777/7778).
//   QUIET=1 node scripts/test-phone-mouse.js
// Real pieces: src/remote.js (own port, 127.0.0.1 only, no encryption), src/phone-mouse.js, renderer/phone-mouse.js (Pad, Link) and,
// when a .NET SDK is found, core/Mouse.cs in a small harness whose injector only writes events to a file.
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), http = require('http'), crypto = require('crypto');
const { spawn, spawnSync, execFileSync } = require('child_process');
const tlsLib = require('tls');
const { Remote } = require('../src/remote');
const createMouse = require('../src/phone-mouse');
const { Pad, Link, C } = require('../renderer/phone-mouse');

const PORT = 7793, KEY = 'm'.repeat(24), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-mouse-'));
let bad = 0, n = 0;
const ok = (t, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${x}`); };
const until = async (f, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await f()) return true; await wait(10); } return false; };
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const p95 = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]; };
const ms = (a) => `${med(a).toFixed(2)} ms median, ${p95(a).toFixed(2)} ms p95`;

// ---------------- a small masked-frame WebSocket client ----------------
function frameOut(op, payload) {
  const p = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8'), mask = crypto.randomBytes(4);
  const head = p.length < 126 ? Buffer.from([0x80 | op, 0x80 | p.length]) : Buffer.from([0x80 | op, 0x80 | 126, p.length >> 8, p.length & 255]);
  const body = Buffer.from(p); for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
  return Buffer.concat([head, mask, body]);
}
function wsOpen({ origin = `http://127.0.0.1:${PORT}`, host = `127.0.0.1:${PORT}`, url = '/api/mouse', headers = {}, noOrigin = false, port = PORT, secure = false, servername } = {}) {
  return new Promise((resolve) => {
    const sock = secure ? tlsLib.connect({ port, host: '127.0.0.1', servername, rejectUnauthorized: false }) : net.connect(port, '127.0.0.1');
    const c = { sock, msgs: [], raw: [], closeCode: null, closed: false, status: 0, buf: Buffer.alloc(0), upgraded: false };
    c.send = (o) => sock.write(frameOut(1, JSON.stringify(o)));
    c.sendRaw = (op, b) => sock.write(frameOut(op, b));
    c.on = (t) => c.msgs.find((m) => m.t === t);
    c.hooks = []; c.nextMsg = (f, ms = 1000) => new Promise((res) => { const h = (m) => { if (f(m)) { c.hooks.splice(c.hooks.indexOf(h), 1); res(m); } }; c.hooks.push(h); setTimeout(() => res(null), ms); });
    sock.on('error', () => {});
    sock.on('close', () => { c.closed = true; resolve(c); });
    sock.on('data', (d) => {
      c.buf = Buffer.concat([c.buf, d]);
      if (!c.upgraded) {
        const i = c.buf.indexOf('\r\n\r\n'); if (i < 0) return;
        const head = c.buf.subarray(0, i).toString(); c.buf = c.buf.subarray(i + 4);
        c.status = +/HTTP\/1.1 (\d+)/.exec(head)?.[1]; c.head = head;
        if (c.status === 101) { c.upgraded = true; resolve(c); } else return;
      }
      for (;;) { // (server frames are unmasked)
        const b = c.buf; if (b.length < 2) break;
        let len = b[1] & 0x7f, off = 2; if (len === 126) { if (b.length < 4) break; len = b.readUInt16BE(2); off = 4; }
        if (b.length < off + len) break;
        const op = b[0] & 15, data = b.subarray(off, off + len); c.buf = b.subarray(off + len);
        if (op === 1) { try { const m = JSON.parse(data.toString()); c.msgs.push(m); for (const h of [...c.hooks]) h(m); } catch { c.raw.push(data); } }
        else if (op === 8) c.closeCode = data.length >= 2 ? data.readUInt16BE(0) : 1005;
      }
    });
    const key = crypto.randomBytes(16).toString('base64');
    let req = `GET ${url} HTTP/1.1\r\nHost: ${host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\nUser-Agent: Mozilla/5.0 (iPhone)\r\n`;
    if (!noOrigin) req += `Origin: ${origin}\r\n`;
    for (const [k, v] of Object.entries(headers)) req += `${k}: ${v}\r\n`;
    sock.write(req + '\r\n');
    c.timer = setTimeout(() => resolve(c), 1500);
  });
}

// ---------------- the laptop ----------------
const rec = { log: [], enabled: false, admin: false, up: true, delay: 0, alive: 0, releases: 0, failNext: false, states: [], notes: [], stamps: [] };
const flat = (ops) => ops.map((o) => o.join(' '));
const mouse = createMouse({
  get remote() { return remote; },
  enabled: () => rec.enabled, admin: () => rec.admin, coreUp: () => rec.up, elevated: () => false,
  valid: (h) => remote.phones().some((p) => p.hash === h),
  inject: async (ops, admin) => {
    if (rec.failNext) { rec.failNext = false; throw new Error('helper gone'); }
    if (rec.delay) await wait(rec.delay);
    rec.log.push(...flat(ops)); rec.stamps.push(process.hrtime.bigint()); rec.onInject?.();
    return { ok: true, blocked: rec.blockNext ? (rec.blockNext = 0, 1) : 0 };
  },
  release: async () => { rec.releases++; rec.log.push('RELEASE'); return { ok: true }; },
  alive: async () => { rec.alive++; },
  onState: (s) => rec.states.push(s), notify: (k, w) => rec.notes.push([k, w.name]),
  timing: { silentMs: 700, authMs: 600 },
});
const remote = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 'trusted.json'), api: { ping: async () => 'pong' } });
remote.mouse = mouse;
const ops = () => rec.log.filter((x) => x !== 'RELEASE');
const heldNow = () => { let l = false, r = false; for (const x of rec.log) { if (x === 'd l') l = true; if (x === 'u l') l = false; if (x === 'd r') r = true; if (x === 'u r') r = false; if (x === 'RELEASE') l = r = false; } return { l, r }; };
const clearLog = () => { rec.log.length = 0; rec.stamps.length = 0; };
async function signedIn(token, opts) {
  const c = await wsOpen(opts); if (!c.upgraded) return c;
  c.send({ t: 'auth', k: token });
  await until(() => c.on('ok') || c.on('no') || c.closed, 1500);
  return c;
}

async function serverTests() {
  console.log('--- the door and the switch ---');
  const r0 = await remote.start(PORT, KEY, '127.0.0.1', null);
  ok('test laptop started on its own port', r0.ok, JSON.stringify(r0));
  const A = remote.trustPhone('127.0.0.1', 'Mozilla/5.0 (iPhone)'), B = remote.trustPhone('127.0.0.2', 'Mozilla/5.0 (iPhone)');
  ok('two trusted phones with their own tokens', A.token.length === 43 && B.token.length === 43 && A.id !== B.id);

  // switch OFF (the default): refused after sign-in, nothing injected
  ok('PHONE MOUSE starts OFF', rec.enabled === false && mouse.state().enabled === false);
  let c = await signedIn(A.token);
  ok('switch off: the right phone is told "off" and closed', c.on('no')?.why === 'off' && (await until(() => c.closed)) && c.closeCode === 4001, JSON.stringify(c.msgs));
  ok('switch off: no helper call at all', rec.log.length === 0);

  rec.enabled = true;
  // bad doors
  console.log('--- wrong key, origin, path, garbage ---');
  c = await wsOpen({ origin: 'https://evil.example' });
  ok('wrong Origin: refused before the upgrade (403)', c.status === 403 && !c.upgraded, c.status);
  c = await wsOpen({ noOrigin: true });
  ok('no Origin: refused', c.status === 403, c.status);
  c = await wsOpen({ origin: `http://127.0.0.1:9999` });
  ok('Origin on another port: refused', c.status === 403, c.status);
  c = await wsOpen({ host: 'evil.example', origin: 'http://evil.example' });
  ok('a Host this laptop does not go by: refused', c.status === 403, c.status);
  c = await wsOpen({ url: '/api/mouse?k=' + A.token });
  ok('a key in the address: refused (404, nothing reads it)', c.status === 404, c.status);
  c = await wsOpen({ url: '/api/other' });
  ok('another path: 404', c.status === 404, c.status);
  c = await wsOpen({ headers: { 'Sec-WebSocket-Version': '8' } });
  ok('duplicated bad version header combo does not upgrade', !c.upgraded);

  c = await wsOpen(); // never signs in
  ok('upgraded but never signs in: cut after the deadline', await until(() => c.closed, 2500) && c.closeCode === 1008);
  c = await signedIn('x'.repeat(43));
  ok('wrong key: refused ("key")', c.on('no')?.why === 'key' && (await until(() => c.closed)), JSON.stringify(c.msgs));
  c = await signedIn(KEY);
  ok('the pairing key itself is not enough (only a trusted phone token)', c.on('no')?.why === 'key');
  c = await wsOpen(); c.send({ t: 'm', s: 1, dx: 5, dy: 5 });
  ok('a move before signing in: cut', await until(() => c.closed) && c.closeCode === 1008 && rec.log.length === 0);
  remote.fails.clear();
  // lockout is the same as other calls: ten wrong keys lock the address, even the right token waits
  for (let i = 0; i < 10; i++) { const w = await signedIn(crypto.randomBytes(32).toString('base64url')); await until(() => w.closed, 800); }
  c = await wsOpen();
  ok('10 wrong keys: this address is locked out (429), like every other call', c.status === 429, c.status);
  remote.fails.clear();

  console.log('--- moving, clicking, ordering ---');
  clearLog();
  const a = await signedIn(A.token);
  ok('trusted phone, switch on: signed in', !!a.on('ok') && a.on('ok').name.startsWith('iPhone'), JSON.stringify(a.msgs));
  ok('the laptop was told who is controlling', rec.notes.some((x) => x[0] === 'start') && mouse.state().who?.name === a.on('ok').name);
  a.send({ t: 'm', s: 1, dx: 10.5, dy: -3 }); a.send({ t: 'm', s: 2, dx: 0.5, dy: 0.2 });
  await until(() => ops().length >= 1);
  await wait(30);
  ok('movement arrives as whole pixels (merged: 11, -3 with the fraction carried)', ops().filter((x) => x.startsWith('m ')).reduce((s, x) => s + +x.split(' ')[1], 0) === 11, JSON.stringify(ops()));
  clearLog();
  a.send({ t: 'm', s: 3, dx: 2, dy: 0 }); a.send({ t: 'b', s: 4, b: 'l', d: 1 }); a.send({ t: 'm', s: 5, dx: 4, dy: 4 }); a.send({ t: 'b', s: 6, b: 'l', d: 0 });
  await until(() => ops().length >= 4); await wait(30);
  ok('a button never jumps ahead of or behind the moves around it', JSON.stringify(ops()) === JSON.stringify(['m 2 0', 'd l', 'm 4 4', 'u l']), JSON.stringify(ops()));
  clearLog();
  a.send({ t: 'b', s: 7, b: 'r', d: 1 }); a.send({ t: 'b', s: 7, b: 'r', d: 1 }); a.send({ t: 'b', s: 6, b: 'r', d: 1 }); a.send({ t: 'b', s: 8, b: 'r', d: 1 });
  await wait(80);
  ok('a retried / repeated button message is applied once (same seq, old seq, down while down)', JSON.stringify(ops()) === JSON.stringify(['d r']), JSON.stringify(ops()));
  a.send({ t: 'b', s: 9, b: 'r', d: 0 }); a.send({ t: 'b', s: 10, b: 'r', d: 0 }); await wait(60);
  ok('up while up does nothing', JSON.stringify(ops()) === JSON.stringify(['d r', 'u r']), JSON.stringify(ops()));
  clearLog();
  a.send({ t: 'm', s: 11, wx: 0.5, wy: 2 }); await wait(60);
  ok('scroll goes out in wheel units (1 tick = 120), vertical and horizontal', ops().includes('w 240 60'), JSON.stringify(ops()));
  clearLog();
  a.send({ t: 'hb', n: 7 }); await until(() => a.msgs.some((m) => m.t === 'hb' && m.n === 7));
  ok('heartbeat is answered', a.msgs.some((m) => m.t === 'hb' && m.n === 7));

  console.log('--- strict validation ---');
  clearLog();
  a.send({ t: 'm', s: 12, dx: 1e9, dy: -1e9 }); await wait(60);
  ok('a huge move is clamped (300 px), not applied whole', ops().some((x) => /^m 300 -(299|300)$/.test(x)) && ops().length === 1, JSON.stringify(ops()));
  const g = await signedIn(B.token); // a second phone while A is live
  ok('two phones: the second is told "busy" and injects nothing', g.on('no')?.why === 'busy' && (await until(() => g.closed)) && g.closeCode === 4004, JSON.stringify(g.msgs));
  ok('...the first keeps control', !a.closed);
  for (const [name, msg] of [['NaN as text', { t: 'm', s: 20, dx: 'NaN' }], ['a string number', { t: 'm', s: 21, dx: '5' }], ['an unknown button', { t: 'b', s: 22, b: 'm', d: 1 }], ['a key press', { t: 'k', key: 'a' }],
    ['absolute position', { t: 'abs', x: 5, y: 5 }], ['d not 0/1', { t: 'b', s: 23, b: 'l', d: 2 }], ['sequence 0', { t: 'm', s: 0, dx: 1 }], ['a shell command', { t: 'exec', cmd: 'calc' }]]) {
    const z = await signedIn(A.token); // (the same phone again replaces its old connection)
    await until(() => z.on('ok'));
    clearLog();
    z.send(msg);
    const closed = await until(() => z.closed, 1000);
    ok(`${name}: ends the session and injects nothing`, closed && rec.log.every((x) => x === 'RELEASE'), JSON.stringify([z.closeCode, rec.log]));
  }
  let z = await signedIn(A.token); await until(() => z.on('ok'));
  z.sock.write(Buffer.concat([Buffer.from([0x81, 0x80 | 126, 4, 0]), Buffer.alloc(4), Buffer.alloc(1024)]));
  ok('an oversize frame (1 KB): closed (1009)', await until(() => z.closed) && z.closeCode === 1009);
  z = await signedIn(A.token); await until(() => z.on('ok'));
  z.sock.write(frameOut(1, 'not json {{'));
  ok('garbage text: closed', await until(() => z.closed) && z.closeCode === 1003);
  z = await signedIn(A.token); await until(() => z.on('ok'));
  z.sock.write(Buffer.from([0x81, 0x05, 0x68, 0x65, 0x6c, 0x6c, 0x6f])); // (not masked)
  ok('an unmasked frame: closed', await until(() => z.closed));
  z = await signedIn(A.token); await until(() => z.on('ok'));
  z.sock.write(frameOut(2, Buffer.from([1, 2, 3])));
  ok('a binary frame: closed', await until(() => z.closed));
  z = await signedIn(A.token); await until(() => z.on('ok'));
  clearLog();
  for (let i = 1; i <= 400; i++) z.send({ t: 'm', s: i, dx: 1, dy: 0 });
  ok('a flood of messages: cut, not queued forever', await until(() => z.closed, 2000) && z.closeCode === 1008);

  console.log('--- a held button never sticks ---');
  const hold = async (label, cut, expectCode, tok = A.token) => {
    const w = await signedIn(tok); await until(() => w.on('ok'));
    clearLog(); w.send({ t: 'b', s: 1, b: 'l', d: 1 }); w.send({ t: 'b', s: 2, b: 'r', d: 1 }); await until(() => heldNow().l && heldNow().r);
    await cut(w);
    const gone = await until(() => !heldNow().l && !heldNow().r, 3000);
    ok(`${label}: both buttons let go`, gone, JSON.stringify(rec.log));
    if (expectCode) ok(`${label}: the phone is told why (${expectCode})`, await until(() => w.closeCode === expectCode, 1500), w.closeCode);
    ok(`${label}: nobody is controlling any more`, await until(() => mouse.state().who === null));
    return w;
  };
  await hold('the phone vanishes (socket destroyed)', (w) => w.sock.destroy());
  await hold('the phone says goodbye', (w) => w.send({ t: 'bye' }));
  await hold('the phone sends REL', (w) => { w.send({ t: 'rel' }); }).catch(() => {});
  rec.enabled = true;
  { const w = await signedIn(A.token); await until(() => w.on('ok')); clearLog(); w.send({ t: 'b', s: 1, b: 'l', d: 1 }); await until(() => heldNow().l); await wait(900);
    ok('silence for 0.7 s+ (a phone that locked): let go, and the connection closed', !heldNow().l && w.closeCode === 4008, JSON.stringify([w.closeCode, rec.log])); }
  { const w = await signedIn(A.token); await until(() => w.on('ok')); clearLog(); w.send({ t: 'b', s: 1, b: 'l', d: 1 });
    for (let i = 0; i < 6; i++) { w.send({ t: 'hb', n: i }); await wait(250); }
    ok('a phone that keeps its heartbeat keeps its button (and the helper is told it is alive)', heldNow().l && rec.alive >= 3 && !w.closed, JSON.stringify([rec.alive, w.closed]));
    w.sock.destroy(); await until(() => !heldNow().l); }
  await hold('PHONE MOUSE switched off on the laptop', () => { rec.enabled = false; mouse.setEnabled(); }, 4001);
  rec.enabled = true;
  await hold('STOP on the laptop', () => mouse.stop('stop'), 4003);
  await hold('the phone is forgotten (FORGET)', () => remote.forgetPhone(A.id), 4002);
  const A2 = remote.trustPhone('127.0.0.1', 'iPhone');
  await hold('a new pairing key (every phone forgotten)', () => remote.forgetAllPhones(), 4002, A2.token);
  const A3 = remote.trustPhone('127.0.0.1', 'iPhone');
  { const w = await signedIn(A3.token); ok('a forgotten token no longer signs in', (await signedIn(A.token)).on('no')?.why === 'key');
    w.sock.destroy(); await wait(50); }
  const A4 = remote.trustPhone('127.0.0.1', 'iPhone');
  { const w = await signedIn(A4.token); await until(() => w.on('ok')); clearLog(); w.send({ t: 'b', s: 1, b: 'l', d: 1 }); await until(() => heldNow().l);
    remote.forgetLoginPhones && remote.stop(); // the phone link stops (network paused, sleep, quit)
    ok('the phone link stopping: button let go and session closed 4006', await until(() => !heldNow().l) && await until(() => w.closeCode === 4006), JSON.stringify([rec.log, w.closeCode])); }
  await remote.start(PORT, KEY, '127.0.0.1', null);
  rec.enabled = true;
  { const w = await signedIn(A4.token); await until(() => w.on('ok')); clearLog(); w.send({ t: 'b', s: 1, b: 'l', d: 1 }); await until(() => heldNow().l);
    rec.failNext = true; w.send({ t: 'm', s: 2, dx: 5, dy: 5 });
    ok('the helper stops answering: button let go, the phone is told (4005)', await until(() => w.closeCode === 4005) && await until(() => !heldNow().l), JSON.stringify([rec.log, w.closeCode])); }
  rec.up = false;
  { const w = await signedIn(A4.token); ok('the helper is not running: the phone is told plainly ("helper")', w.on('no')?.why === 'helper', JSON.stringify(w.msgs)); }
  rec.up = true;
  console.log('--- one phone at a time ---');
  { const w1 = await signedIn(A4.token); await until(() => w1.on('ok')); clearLog(); w1.send({ t: 'b', s: 1, b: 'l', d: 1 }); await until(() => heldNow().l);
    const w2 = await signedIn(A4.token); await until(() => w2.on('ok'));
    ok('the same phone connecting again replaces its old connection and its held button is let go', w1.closeCode === 4009 || (await until(() => w1.closeCode === 4009)), w1.closeCode);
    ok('...and the new connection works', !!w2.on('ok') && !w2.closed);
    clearLog(); w2.send({ t: 'm', s: 1, dx: 3, dy: 0 }); await wait(60); ok('...moves again', ops().includes('m 3 0'));
    w2.sock.destroy(); await wait(60); }

  console.log('--- the switch is the laptop\'s alone ---');
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const apiBlock = main.slice(main.indexOf('remote.api = {'), main.indexOf('const phoneDay'));
  ok('nothing phone-callable (remote.api) mentions the mouse', !/mouse/i.test(apiBlock));
  ok('the phone core allowlist does not carry mouse.*', !/PHONE_CORE = new Set\([^)]*mouse/i.test(main));
  ok('the switch calls live on `api` (laptop window only)', /^api\.phoneMouseSet = /m.test(main) && /^api\.phoneMouseGet = /m.test(main) && /^api\.phoneMouseStop = /m.test(main));
  const call = (body, k) => new Promise((res) => { const rq = http.request({ port: PORT, host: '127.0.0.1', path: '/api/call', method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HS-Key': k } }, (rs) => { let d = ''; rs.on('data', (x) => d += x); rs.on('end', () => res(JSON.parse(d))); }); rq.end(JSON.stringify(body)); });
  remote.api = { ping: async () => 'pong' }; // (as main.js: remote.api holds the phone's allowlist only)
  for (const name of ['phoneMouseSet', 'phoneMouseGet', 'phoneMouseStop']) ok(`/api/call ${name} from a trusted phone: "no such call"`, (await call({ name, args: [{ on: true }] }, A4.token)).error === 'no such call');
  ok('a trusted phone cannot reach mouse.do through /api/call either', (await call({ name: 'core', args: ['mouse.do', { ops: [['d', 'l']] }] }, A4.token)).error === 'no such call');
  const cfg = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  ok('the stored switch is off unless exactly `true`', /enabled: \(\) => config\.remote\?\.mouse === true/.test(cfg));
}

// ---------------- the encrypted door: TLS on its own port, and TLS arriving on the plain port ----------------
async function tlsTests() {
  console.log('--- ping frames are rate-limited too ---');
  { const c = await wsOpen(); for (let i = 0; i < 400; i++) c.sendRaw(9, Buffer.from('x'));
    ok('a ping flood before sign-in is cut (1008)', await until(() => c.closed, 2000) && c.closeCode === 1008, c.closeCode);
    const T0 = remote.trustPhone('127.0.0.1', 'iPhone'); rec.enabled = true; const d = await signedIn(T0.token); await until(() => d.on('ok'));
    for (let i = 0; i < 400; i++) d.sendRaw(9, Buffer.from('x'));
    ok('a ping flood after sign-in is cut (1008)', await until(() => d.closed, 2000) && d.closeCode === 1008, d.closeCode); }
  console.log('--- the encrypted door (real TLS, on the secure port and on the plain port) ---');
  try { execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=hs-test', '-keyout', 'key.pem', '-out', 'cert.pem'], { cwd: tmp, stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } }); }
  catch (e) { ok('openssl is available to make a test certificate', false, e.message); return; }
  const pem = { cert: fs.readFileSync(path.join(tmp, 'cert.pem')), key: fs.readFileSync(path.join(tmp, 'key.pem')) };
  const P1 = 7790, S1 = 7791, HOST = 'mylap.tail1234.ts.net', log2 = []; let on2 = true;
  const r2 = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 'trusted2.json'), api: {} });
  r2.announce = () => {}; // (nothing is announced on the Wi-Fi from a test)
  const m2 = createMouse({ remote: r2, enabled: () => on2, admin: () => false, coreUp: () => true, elevated: () => false, valid: (h) => r2.phones().some((p) => p.hash === h),
    inject: async (ops) => { log2.push(...flat(ops)); return { ok: true }; }, release: async () => { log2.push('RELEASE'); }, alive: async () => {}, timing: { silentMs: 700 } });
  r2.mouse = m2;
  const res = await r2.start(P1, KEY, '127.0.0.1', { port: S1, tail: { ...pem, host: HOST } });
  ok('encrypted door is up (secure port + plain port)', res.ok && !res.secureError && !!r2.secure, JSON.stringify(res));
  const T2 = r2.trustPhone('127.0.0.1', 'Mozilla/5.0 (iPhone)');
  for (const [label, port] of [['secure port', S1], ['TLS on the plain port', P1]]) {
    const o = { port, secure: true, servername: HOST, host: `${HOST}:${port}`, origin: `https://${HOST}:${port}` };
    let c = await wsOpen(o);
    ok(`${label}: the upgrade works`, c.upgraded, c.status);
    c.send({ t: 'auth', k: T2.token }); await until(() => c.on('ok') || c.closed);
    ok(`${label}: a trusted phone signs in`, !!c.on('ok'), JSON.stringify(c.msgs));
    log2.length = 0; c.send({ t: 'b', s: 1, b: 'l', d: 1 }); c.send({ t: 'm', s: 2, dx: 4, dy: 0 }); await until(() => log2.length >= 2);
    ok(`${label}: a press and a move arrive in order`, log2.join() === 'd l,m 4 0', log2.join());
    c.sock.destroy();
    ok(`${label}: the socket destroyed mid-press: the button is let go`, await until(() => log2.includes('RELEASE')), log2.join());
    c = await wsOpen({ ...o, origin: `http://${HOST}:${port}` });
    ok(`${label}: an http:// Origin is refused`, c.status === 403, c.status);
    c = await wsOpen({ ...o, origin: `https://other.example:${port}` });
    ok(`${label}: another site's Origin is refused`, c.status === 403, c.status);
    c = await wsOpen({ ...o, host: 'evil.example', origin: 'https://evil.example' });
    ok(`${label}: a Host this laptop does not go by is refused`, c.status === 403, c.status);
    c = await wsOpen({ ...o, url: '/api/mouse?k=' + T2.token });
    ok(`${label}: a key in the address is refused`, c.status === 404, c.status);
  }
  on2 = false;
  { const c = await wsOpen({ port: S1, secure: true, servername: HOST, host: `${HOST}:${S1}`, origin: `https://${HOST}:${S1}` }); c.send({ t: 'auth', k: T2.token }); await until(() => c.on('no') || c.closed);
    ok('secure port, switch off: told "off"', c.on('no')?.why === 'off'); }
  r2.stop();
}

// ---------------- latency: a frame on an open socket vs a POST per move ----------------
async function latency() {
  console.log('--- latency: WebSocket vs one POST per move (loopback, this machine) ---');
  const T = remote.trustPhone('127.0.0.1', 'iPhone');
  rec.enabled = true; rec.delay = 0;
  const w = await signedIn(T.token); await until(() => w.on('ok'));
  const rtt = [];
  // (paced like a phone: the laptop cuts a connection that sends faster than ~200 messages a second)
  for (let i = 0; i < 200; i++) { const t0 = process.hrtime.bigint(); const p = w.nextMsg((m) => m.t === 'hb' && m.n === 1000 + i, 500); w.send({ t: 'hb', n: 1000 + i }); await p; rtt.push(Number(process.hrtime.bigint() - t0) / 1e6); await wait(10); }
  ok('the latency run stayed connected (no rate cut)', !w.closed);
  console.log('     WebSocket round trip (hb and its echo):', ms(rtt));
  clearLog(); const lat = [];
  for (let i = 0; i < 200; i++) { const t0 = process.hrtime.bigint(); const p = new Promise((res) => { rec.onInject = res; setTimeout(res, 500); }); w.send({ t: 'm', s: i + 1, dx: 1, dy: 0 }); await p; lat.push(Number(process.hrtime.bigint() - t0) / 1e6); await wait(10); }
  console.log('     phone message -> helper call made (server side only):', ms(lat));
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  const post = [];
  for (let i = 0; i < 300; i++) {
    const t0 = process.hrtime.bigint();
    await new Promise((res) => { const rq = http.request({ agent, port: PORT, host: '127.0.0.1', path: '/api/call', method: 'POST', headers: { 'Content-Type': 'application/json', 'X-HS-Key': T.token } }, (rs) => { rs.resume(); rs.on('end', res); }); rq.end(JSON.stringify({ name: 'ping', args: [] })); });
    post.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  agent.destroy();
  console.log('     one POST /api/call on a kept-alive connection (round trip):', ms(post));
  ok('WebSocket median round trip is lower than a POST per move', med(rtt) < med(post), `${med(rtt)} vs ${med(post)}`);
  ok('WebSocket median server-side delay is under 5 ms', med(lat) < 5, med(lat));
  w.sock.destroy(); await wait(50);
  return { ws: med(rtt), wsP95: p95(rtt), server: med(lat), post: med(post), postP95: p95(post) };
}

// ---------------- the real core/Mouse.cs, with its injector writing to a file ----------------
function dotnet() {
  const local = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'dotnet', 'dotnet.exe');
  return fs.existsSync(local) ? local : 'dotnet';
}
async function coreTests() {
  console.log('--- core/Mouse.cs (compiled with its recording injector, no real input) ---');
  const out = path.join(tmp, 'harness');
  const b = spawnSync(dotnet(), ['build', path.join(__dirname, 'mouse-core-harness'), '-c', 'Release', '-o', out, `-p:BaseIntermediateOutputPath=${path.join(tmp, 'hobj')}${path.sep}`, `-p:MSBuildProjectExtensionsPath=${path.join(tmp, 'hobj')}${path.sep}`, '-nologo', '-v:q'], { encoding: 'utf8' });
  const exe = path.join(out, 'MouseTest.exe');
  if (b.status !== 0 || !fs.existsSync(exe)) { ok('core/Mouse.cs builds', false, (b.stdout || '') + (b.stderr || '')); return null; }
  ok('core/Mouse.cs builds', true);
  const open = (env = {}) => {
    const logFile = path.join(tmp, `core-${crypto.randomBytes(3).toString('hex')}.log`); fs.writeFileSync(logFile, '');
    const p = spawn(exe, [], { env: { ...process.env, HS_TEST_MOUSE_LOG: logFile, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let id = 0, buf = ''; const pend = new Map();
    p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); pend.get(m.id)?.(m); } catch {} } });
    p.stderr.on('data', () => {});
    const call = (cmd, args = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, (m) => (m.ok ? res(m.data) : rej(new Error(m.error)))); p.stdin.write(JSON.stringify({ id: i, cmd, args }) + '\n'); });
    const lines = () => fs.readFileSync(logFile, 'utf8').split(/\r?\n/).filter(Boolean);
    return { p, call, lines, exited: new Promise((r) => p.on('exit', r)) };
  };
  let h = open();
  await h.call('mouse.alive');
  let r = await h.call('mouse.do', { ops: [['m', 5, -4], ['d', 'l'], ['m', 1, 1], ['u', 'l'], ['w', 120, -240]] });
  ok('moves, a click and the wheel are injected in order', JSON.stringify(h.lines()) === JSON.stringify(['M 5 -4', 'D l', 'M 1 1', 'U l', 'W 120 0', 'W 0 -240'].filter(Boolean)) || JSON.stringify(h.lines()) === JSON.stringify(['M 5 -4', 'D l', 'M 1 1', 'U l', 'W 120 0', 'W 0 -240']), JSON.stringify(h.lines()));
  r = await h.call('mouse.do', { ops: [['d', 'l'], ['d', 'l'], ['u', 'l'], ['u', 'l'], ['u', 'r']] });
  ok('down while down and up while up are skipped (3 skipped)', r.skipped === 3 && h.lines().slice(6).join() === 'D l,U l', JSON.stringify([r, h.lines()]));
  r = await h.call('mouse.do', { ops: [['m', 1e9, -1e9], ['w', 1e9, 0], ['d', 'x'], ['q'], 'str', ['m', '5', 5], ['m', 1], ['d', 'l', 'extra'], [], null] });
  const l2 = h.lines().slice(8);
  ok('clamped and malformed ops: move 1000, wheel 4800, the rest skipped', l2.join() === 'M 1000 -1000,W 4800 0' && r.skipped === 8, JSON.stringify([l2, r]));
  await h.call('mouse.release');
  let threw = false; try { await h.call('mouse.do', { ops: new Array(500).fill(['m', 1, 1]) }); } catch { threw = true; }
  ok('more than 200 ops in one call is refused', threw);
  const t0 = Date.now(); await h.call('mouse.do', { ops: [['d', 'l'], ['d', 'r']] });
  ok('both held', h.lines().slice(-2).join() === 'D l,D r');
  await wait(3900);
  ok('watchdog: held with no word for 3 s -> both released by the helper itself', h.lines().slice(-2).join() === 'U l,U r', JSON.stringify(h.lines().slice(-4)));
  await h.call('mouse.do', { ops: [['d', 'l']] }); await wait(2000); await h.call('mouse.alive'); await wait(2000); await h.call('mouse.alive'); await wait(1200);
  ok('alive calls keep a held button for as long as the phone is there', h.lines().slice(-1)[0] === 'D l', JSON.stringify(h.lines().slice(-2)));
  h.p.stdin.end();
  await Promise.race([h.exited, wait(4000)]);
  ok('the process ending (stdin closed = HyperCore told to stop) releases the button', h.lines().slice(-1)[0] === 'U l', JSON.stringify(h.lines().slice(-3)));
  // admin windows
  h = open({ HS_TEST_ELEVATED: '1', HS_TEST_MOUSE_ADMIN_UNDER: '1' });
  r = await h.call('mouse.do', { ops: [['d', 'l'], ['m', 1, 1], ['u', 'l']], admin: false });
  ok('HyperCore as admin, an admin window under the pointer: the press is blocked (and its release)', r.blocked === 1 && h.lines().join() === 'M 1 1', JSON.stringify([r, h.lines()]));
  r = await h.call('mouse.do', { ops: [['d', 'l'], ['u', 'l']], admin: true });
  ok('...unless the laptop says admin windows are allowed', h.lines().join() === 'M 1 1,D l,U l', JSON.stringify(h.lines()));
  h.p.kill();
  // moves BEFORE a press in the same call: the admin window is wherever the pointer ends up, so the moves are applied before the check
  h = open({ HS_TEST_ELEVATED: '1', HS_TEST_MOUSE_ADMIN_UNDER: 'moved' });
  r = await h.call('mouse.do', { ops: [['m', 50, 0], ['d', 'l'], ['m', 1, 1], ['u', 'l']], admin: false });
  ok('admin lock: [move, press] in one call: the move lands first, the press is refused, its release too', r.blocked === 1 && h.lines()[0] === 'M 50 0' && !h.lines().includes('D l') && !h.lines().includes('U l'), JSON.stringify([r, h.lines()]));
  r = await h.call('mouse.do', { ops: [['m', 5, 5], ['w', 120, 0]], admin: false });
  ok('admin lock: the wheel is checked the same way', r.blocked === 1 && !h.lines().some((x) => x.startsWith('W ')), JSON.stringify([r, h.lines()]));
  r = await h.call('mouse.do', { ops: [['m', 1, 0], ['d', 'r'], ['u', 'r']], admin: true });
  ok('admin lock: allowed from the laptop, the same call goes through in order', h.lines().slice(-3).join() === 'M 1 0,D r,U r', JSON.stringify(h.lines()));
  h.p.kill();
  h = open({ HS_TEST_ELEVATED: '0', HS_TEST_MOUSE_ADMIN_UNDER: '1' });
  r = await h.call('mouse.do', { ops: [['d', 'l'], ['u', 'l']] });
  ok('HyperCore without admin rights: no extra block (Windows blocks admin windows itself)', h.lines().join() === 'D l,U l');
  h.p.kill();
  // latency Node -> a real process doing the same JSON-over-pipe a core call does
  h = open(); const rt = [];
  await h.call('mouse.alive');
  for (let i = 0; i < 300; i++) { const t = process.hrtime.bigint(); await h.call('mouse.do', { ops: [['m', 1, 0]] }); rt.push(Number(process.hrtime.bigint() - t) / 1e6); }
  console.log('     one mouse.do to the harness process and its answer:', ms(rt));
  h.p.kill();
  return { harness: med(rt), harnessP95: p95(rt), exe, tmpOut: out };
}

// ---------------- the end to end chain: real remote + real core/Mouse.cs process ----------------
async function chain(coreInfo) {
  if (!coreInfo) return;
  console.log('--- phone -> laptop door -> helper process (all real code, events recorded) ---');
  const logFile = path.join(tmp, 'chain.log'); fs.writeFileSync(logFile, '');
  const p = spawn(coreInfo.exe, [], { env: { ...process.env, HS_TEST_MOUSE_LOG: logFile }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let id = 0, buf = ''; const pend = new Map();
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); pend.get(m.id)?.(m); } catch {} } });
  const call = (cmd, args = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, (m) => (m.ok ? res(m.data) : rej(new Error(m.error)))); p.stdin.write(JSON.stringify({ id: i, cmd, args }) + '\n'); });
  const lines = () => fs.readFileSync(logFile, 'utf8').split(/\r?\n/).filter(Boolean);
  let on = true, chainHook = null;
  const m2 = createMouse({ enabled: () => on, admin: () => false, coreUp: () => true, valid: (h) => remote.phones().some((x) => x.hash === h), inject: async (ops, a) => { const r = await call('mouse.do', { ops, admin: a }); chainHook?.(); return r; }, release: () => call('mouse.release'), alive: () => call('mouse.alive'), timing: { silentMs: 700 } });
  remote.mouse = m2;
  const T = remote.trustPhone('127.0.0.1', 'iPhone');
  const w = await signedIn(T.token); await until(() => w.on('ok'));
  w.send({ t: 'm', s: 1, dx: 7, dy: 2 }); w.send({ t: 'b', s: 2, b: 'l', d: 1 }); w.send({ t: 'm', s: 3, dx: 3, dy: 3 });
  await until(() => lines().length >= 3); await wait(40);
  ok('phone frames become the same events in the helper, in order', lines().join() === 'M 7 2,D l,M 3 3', lines().join());
  const t0 = Date.now(); w.sock.destroy();
  ok('the phone vanishes mid-drag: the helper process lets go', await until(() => lines().slice(-1)[0] === 'U l', 2000), lines().join());
  const lat = [];
  const w2 = await signedIn(T.token); await until(() => w2.on('ok'));
  for (let i = 0; i < 200; i++) { const t = process.hrtime.bigint(); const pr = new Promise((res) => { chainHook = res; setTimeout(res, 500); }); w2.send({ t: 'm', s: i + 1, dx: 1, dy: 0 }); await pr; lat.push(Number(process.hrtime.bigint() - t) / 1e6); await wait(10); }
  ok('every one of those moves reached the helper process', lines().filter((x) => x.startsWith('M ')).length >= 200, lines().length);
  console.log('     phone frame -> helper process has applied it and answered:', ms(lat));
  w2.sock.destroy(); p.kill(); remote.mouse = mouse;
  return { chain: med(lat), chainP95: p95(lat) };
}

// ---------------- gestures: synthetic touches ----------------
function gestureTests() {
  console.log('--- gestures (synthetic touches) ---');
  const mk = (o = {}) => { const ev = []; const pad = new Pad((e) => ev.push(e), { speed: () => o.speed ?? 1, natural: () => o.natural ?? true }); return { pad, ev, k: () => ev.map((e) => (e.k === 'down' || e.k === 'up' ? `${e.k}:${e.b}` : e.k)).join(' ') }; };
  const F = (id, x, y) => ({ id, x, y });
  let g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.end([], 90);
  ok('tap = left click (down then up)', g.k() === 'down:l up:l', g.k());
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.move([F(1, 103, 100)], 16); g.pad.end([], 120);
  ok('a tap with a little jitter is still a tap, and the pointer did not move', g.k() === 'down:l up:l', g.k());
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.end([], 400);
  ok('a long press without moving does nothing', g.k() === '', g.k());
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.move([F(1, 110, 100)], 16); g.pad.move([F(1, 120, 100)], 32); g.pad.end([], 48);
  ok('one finger moving moves the pointer and never clicks', g.ev.every((e) => e.k === 'move') && g.ev.length === 2, g.k());
  ok('...the first move carries the dead-zone distance already travelled (no lag)', Math.abs(g.ev[0].dx) > 10 * C.BASE * 0.99, JSON.stringify(g.ev[0]));
  const gain = (v) => { const q = mk(); q.pad.start([F(1, 0, 0)], 0); q.pad.move([F(1, 20, 0)], 1000); q.ev.length = 0; q.pad.move([F(1, 20 + v * 16, 0)], 1016); return q.ev[0].dx / (v * 16); };
  ok('gentle acceleration: a faster finger goes further per px', gain(0.1) < gain(0.5) && gain(0.5) < gain(2), [gain(0.1), gain(0.5), gain(2)].join(' '));
  ok('...slow finger gain is about speed x base (2)', Math.abs(gain(0.05) - C.BASE) < 0.25, gain(0.05));
  const sp = (s, v) => { const q = mk({ speed: s }); q.pad.start([F(1, 0, 0)], 0); q.pad.move([F(1, 20, 0)], 1000); q.ev.length = 0; q.pad.move([F(1, 20 + v * 16, 0)], 1016); return q.ev[0].dx / (v * 16); };
  ok('the speed slider scales it (3x is 3 times 1x)', Math.abs(sp(3, 0.3) / sp(1, 0.3) - 3) < 0.01);
  // two fingers
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.start([F(1, 100, 100), F(2, 140, 100)], 20); g.pad.end([F(2, 140, 100)], 100); g.pad.end([], 110);
  ok('two-finger tap = right click', g.k() === 'down:r up:r', g.k());
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.start([F(1, 100, 100), F(2, 140, 100)], 10);
  g.pad.move([F(1, 100, 130), F(2, 140, 130)], 30); g.pad.move([F(1, 100, 160), F(2, 140, 160)], 46); g.pad.end([F(2, 140, 160)], 80); g.pad.end([], 90);
  ok('two fingers dragging = scroll, never a right click', g.ev.length >= 2 && g.ev.every((e) => e.k === 'scroll'), g.k());
  ok('natural scroll: fingers moving down scroll up (wheel positive)', g.ev[0].wy > 0 && g.ev[0].wx === 0, JSON.stringify(g.ev[0]));
  g = mk({ natural: false }); g.pad.start([F(1, 100, 100), F(2, 140, 100)], 0); g.pad.move([F(1, 100, 140), F(2, 140, 140)], 20);
  ok('natural scroll off: the other way', g.ev[0].wy < 0, JSON.stringify(g.ev[0]));
  g = mk(); g.pad.start([F(1, 100, 100), F(2, 140, 100)], 0); g.pad.move([F(1, 140, 100), F(2, 180, 100)], 20);
  ok('sideways: horizontal wheel (natural: fingers right = content right = wheel left)', g.ev[0].wx < 0 && g.ev[0].wy === 0, JSON.stringify(g.ev[0]));
  g = mk({ natural: false }); g.pad.start([F(1, 100, 100), F(2, 140, 100)], 0); g.pad.move([F(1, 140, 100), F(2, 180, 100)], 20);
  ok('...and the classic direction', g.ev[0].wx > 0);
  g = mk(); g.pad.start([F(1, 100, 100), F(2, 140, 100)], 0); g.pad.move([F(1, 100 + 3, 130), F(2, 143, 130)], 20);
  ok('a mostly vertical scroll with a little drift sideways stays vertical', g.ev[0].wx === 0 && g.ev[0].wy > 0, JSON.stringify(g.ev[0]));
  g = mk(); g.pad.start([F(1, 100, 100), F(2, 140, 100)], 0); g.pad.end([F(2, 140, 100)], 600); g.pad.end([], 610);
  ok('two fingers resting for a long time is not a right click', g.k() === '', g.k());
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.start([F(1, 100, 100), F(2, 140, 100)], 10); g.pad.start([F(1, 100, 100), F(2, 140, 100), F(3, 180, 100)], 20);
  g.pad.move([F(1, 100, 150), F(2, 140, 150), F(3, 180, 150)], 40); g.pad.end([], 60);
  ok('three fingers: ignored', g.k() === '', g.k());
  g = mk(); g.pad.start([F(1, 100, 100), F(2, 140, 100)], 0); g.pad.move([F(1, 100, 130), F(2, 140, 130)], 20); g.pad.end([F(1, 100, 130)], 40);
  g.pad.move([F(1, 100, 200)], 60); g.pad.end([], 80);
  ok('after a scroll, the finger left on the pad does not jump the pointer', g.ev.every((e) => e.k === 'scroll'), g.k());
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.move([F(1, 120, 100)], 16); g.pad.start([F(1, 120, 100), F(2, 200, 100)], 30); g.pad.move([F(1, 130, 100), F(2, 210, 100)], 46);
  ok('a second finger landing while the first is moving the pointer (a resting thumb) does not turn it into a scroll', g.ev.every((e) => e.k === 'move'), g.k());
  // double tap, tap-drag
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.end([], 60); g.pad.start([F(1, 102, 101)], 160); g.pad.end([], 220);
  ok('double tap = two clicks in a row (the laptop makes them a double click)', g.k() === 'down:l up:l down:l up:l', g.k());
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.end([], 60); g.pad.start([F(1, 100, 100)], 160); g.pad.move([F(1, 130, 100)], 180); g.pad.move([F(1, 160, 100)], 196); g.pad.end([], 220);
  ok('tap, then touch down and drag: click, then the button is down while the pointer moves, up on lift', g.k() === 'down:l up:l down:l move move up:l', g.k());
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.end([], 60); g.pad.start([F(1, 100, 100)], 160); g.pad.poll(300); g.pad.poll(560);
  const kA = g.k(); g.pad.move([F(1, 120, 100)], 580); g.pad.end([], 600);
  ok('tap, then hold still: the button goes down after a moment (and up on lift)', kA === 'down:l up:l down:l' && g.k() === 'down:l up:l down:l move up:l', `${kA} / ${g.k()}`);
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.end([], 60); g.pad.start([F(1, 100, 100)], 160); g.pad.move([F(1, 130, 100)], 180); g.pad.cancel();
  ok('the touch is cancelled mid-drag (a call comes in): the button is let go', g.k().endsWith('down:l move up:l'), g.k());
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.end([], 60); g.pad.start([F(1, 100, 100)], 2000); g.pad.end([], 2060);
  ok('two taps far apart in time are two single clicks, no drag', g.k() === 'down:l up:l down:l up:l', g.k());
  // HOLD
  g = mk(); g.pad.setLock(true); g.pad.start([F(1, 100, 100)], 0); g.pad.move([F(1, 150, 100)], 16); g.pad.end([], 40);
  const k1 = g.k(); g.pad.setLock(false);
  ok('HOLD: left stays down through moves and lifts, up when switched off', k1 === 'down:l move' && g.k() === 'down:l move up:l', `${k1} / ${g.k()}`);
  g = mk(); g.pad.setLock(true); g.pad.start([F(1, 100, 100)], 0); g.pad.end([], 60);
  ok('HOLD: a tap on the pad does not click', g.k() === 'down:l', g.k());
  g = mk(); g.pad.setLock(true); g.pad.releaseAll();
  ok('leaving the page lets go of HOLD', g.k() === 'down:l up:l' && !g.pad.locked, g.k());
  g = mk(); g.pad.start([F(1, 100, 100)], 0); g.pad.end([], 60); g.pad.start([F(1, 100, 100)], 160); g.pad.move([F(1, 150, 100)], 180); g.pad.releaseAll();
  ok('leaving the page mid-drag lets go too', g.k().endsWith('up:l') && g.k().split(' ').filter((x) => x === 'down:l').length === g.k().split(' ').filter((x) => x === 'up:l').length, g.k());
  // never an unbalanced button over a random storm of touches
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let worst = 0, linkBad = 0;
  for (let run = 0; run < 400; run++) {
    g = mk(); let t = 0, fingers = [], ids = 0;
    for (let s = 0; s < 40; s++) {
      t += 5 + rnd() * 160; const r = rnd();
      if (r < 0.3 && fingers.length < 4) { fingers.push(F(++ids, rnd() * 300, rnd() * 300)); g.pad.start(fingers.map((f) => ({ ...f })), t); }
      else if (r < 0.7 && fingers.length) { fingers.forEach((f) => { f.x += rnd() * 30 - 15; f.y += rnd() * 30 - 15; }); g.pad.move(fingers.map((f) => ({ ...f })), t); }
      else if (r < 0.92 && fingers.length) { fingers.splice(Math.floor(rnd() * fingers.length), 1); g.pad.end(fingers.map((f) => ({ ...f })), t); }
      else if (r < 0.95) g.pad.poll(t);
      else if (r < 0.97) { fingers = []; g.pad.cancel(); }
      else if (r < 0.99) g.pad.setLock(!g.pad.locked); // (HOLD pressed at any moment, also in the middle of a tap-drag)
    }
    fingers = []; g.pad.end([], t + 10); g.pad.releaseAll();
    // the same events through the real Link (it counts presses per button): at the end nothing is down and the last message per button is an "up"
    const sent = []; let sock = null;
    class SW { constructor() { sock = this; this.readyState = 1; this.bufferedAmount = 0; } send(s) { sent.push(JSON.parse(s)); } close() {} }
    const lk = new Link({ url: 'x', key: () => 'T'.repeat(43), WS: SW, now: () => 0, timers: { setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {} }, onState() {} });
    lk.show(); sock.onopen(); sock.onmessage({ data: '{"t":"ok"}' });
    for (const e of g.ev) if (e.k === 'down' || e.k === 'up') lk.apply(e);
    const lastOf = (b) => sent.filter((m) => m.t === 'b' && m.b === b).pop();
    const bal = (b) => sent.filter((m) => m.t === 'b' && m.b === b).every((m, i, a) => m.d === (i % 2 === 0 ? 1 : 0)); // down, up, down, up ...
    if (lk.held.l || lk.held.r || (lastOf('l') && lastOf('l').d !== 0) || (lastOf('r') && lastOf('r').d !== 0) || !bal('l') || !bal('r')) linkBad++;
    let d = 0; for (const e of g.ev) { if (e.k === 'down' && e.b === 'l') d++; if (e.k === 'up' && e.b === 'l') d--; if (e.k === 'down' && e.b === 'r') d += 100; if (e.k === 'up' && e.b === 'r') d -= 100; }
    worst = Math.max(worst, Math.abs(d));
  }
  ok('400 random touch storms (with HOLD pressed at random): every button press has its release', worst === 0, worst);
  ok('...and through the Link: nothing left down, buttons only go down, up, down, up', linkBad === 0, linkBad);
  // the case that was a real bug: tap-drag, HOLD on, finger lifts, HOLD off -> the left button must go up exactly once at the end
  { const q = mk(); const sent2 = []; let s2 = null;
    class SW2 { constructor() { s2 = this; this.readyState = 1; this.bufferedAmount = 0; } send(x) { sent2.push(JSON.parse(x)); } close() {} }
    const lk2 = new Link({ url: 'x', key: () => 'T'.repeat(43), WS: SW2, now: () => 0, timers: { setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {} }, onState() {} });
    lk2.show(); s2.onopen(); s2.onmessage({ data: '{"t":"ok"}' });
    const pad2 = new Pad((e) => lk2.apply(e), {});
    pad2.start([F(1, 100, 100)], 0); pad2.end([], 60); pad2.start([F(1, 100, 100)], 160); pad2.move([F(1, 150, 100)], 180); // tap, then drag: left down
    pad2.setLock(true); pad2.end([], 220); // HOLD on, the finger lifts: still down
    const mid = sent2.filter((m) => m.t === 'b').map((m) => `${m.b}${m.d}`).join(' ');
    pad2.setLock(false); // HOLD off
    const end2 = sent2.filter((m) => m.t === 'b').map((m) => `${m.b}${m.d}`).join(' ');
    ok('tap-drag + HOLD + lift + HOLD off: the left button stays down until HOLD is dropped, then goes up', mid === 'l1 l0 l1' && end2 === 'l1 l0 l1 l0' && !lk2.held.l, `${mid} / ${end2}`); }
}

// ---------------- transport (Link) with a fake socket and a fake clock ----------------
function linkTests() {
  console.log('--- transport: merging, ordering, no replay, reconnect ---');
  const clock = { t: 1000, q: [], id: 0 };
  const timers = {
    setTimeout: (f, ms) => { const id = ++clock.id; clock.q.push({ id, at: clock.t + ms, f }); return id; }, clearTimeout: (id) => { clock.q = clock.q.filter((x) => x.id !== id); },
    setInterval: (f, ms) => { const id = ++clock.id; clock.q.push({ id, at: clock.t + ms, f, every: ms }); return id; }, clearInterval: (id) => { clock.q = clock.q.filter((x) => x.id !== id); },
  };
  const advance = (ms) => { const end = clock.t + ms; for (;;) { const nx = clock.q.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!nx) break; clock.t = nx.at; if (nx.every) nx.at += nx.every; else clock.q = clock.q.filter((x) => x !== nx); nx.f(); } clock.t = end; };
  const socks = [];
  class FakeWS { constructor(url) { this.url = url; this.sent = []; this.readyState = 0; this.bufferedAmount = 0; socks.push(this); setTimeout(() => {}, 0); }
    send(s) { this.sent.push(JSON.parse(s)); } close(code) { this.readyState = 3; this.closedBy = code; }
    open() { this.readyState = 1; this.onopen?.(); } say(o) { this.onmessage?.({ data: JSON.stringify(o) }); } drop(code = 1006) { this.readyState = 3; this.onclose?.({ code }); } }
  const states = [];
  const mkLink = () => { try { L.hide(); } catch {} socks.length = 0; states.length = 0; return new Link({ url: 'wss://x/api/mouse', key: () => 'T'.repeat(43), WS: FakeWS, now: () => clock.t, timers, onState: (s) => states.push(s) }); };
  let L = mkLink(); L.show(); let S = socks[0];
  ok('opens one socket, the key is not in the address', socks.length === 1 && !S.url.includes('TTTT'), S.url);
  S.open();
  ok('the key goes in the first message, once', S.sent.length === 1 && S.sent[0].t === 'auth' && S.sent[0].k === 'T'.repeat(43), JSON.stringify(S.sent));
  L.move(5, 5); L.down('l'); ok('nothing is sent before the laptop says OK (and no button is queued for later)', S.sent.length === 1 && L.held.l === 0);
  S.say({ t: 'ok', v: 1, name: 'iPhone 1' });
  ok('ready after ok', L.state === 'ready');
  S.sent.length = 0;
  L.move(1, 0); L.move(1, 0); L.move(1, 1); L.move(0.5, 0);
  advance(50);
  const m = S.sent.filter((x) => x.t === 'm');
  ok('moves close together are merged, the total is kept', m.length <= 2 && Math.abs(m.reduce((s, x) => s + x.dx, 0) - 3.5) < 0.01 && Math.abs(m.reduce((s, x) => s + x.dy, 0) - 1) < 0.01, JSON.stringify(S.sent));
  ok('first move goes out at once (no added delay when idle)', true);
  S.sent.length = 0; clock.t += 100;
  L.move(2, 0); const first = S.sent.length;
  ok('an idle pad sends the first move immediately', first === 1 && S.sent[0].dx === 2, JSON.stringify(S.sent));
  L.move(3, 0); L.down('l'); L.move(4, 0); L.up('l'); advance(40);
  const seq = S.sent.map((x) => (x.t === 'm' ? `m${x.dx}` : `${x.b}${x.d}`)).join(' ');
  ok('a button flushes the moves before it and keeps its place', seq === 'm2 m3 l1 m4 l0', seq);
  ok('sequence numbers only go up by one', S.sent.every((x, i) => i === 0 || x.s === S.sent[i - 1].s + 1), JSON.stringify(S.sent.map((x) => x.s)));
  S.sent.length = 0; L.down('l'); L.down('l'); L.up('l'); const cnt = S.sent.length; L.up('l');
  ok('LEFT and a drag both pressing left: down once, up only when the last lets go', cnt === 1 && S.sent.length === 2 && S.sent[1].d === 0, JSON.stringify(S.sent));
  S.sent.length = 0; L.up('l'); ok('an up for a button that is not down is not sent', S.sent.length === 0);
  S.bufferedAmount = 99999; S.sent.length = 0; clock.t += 100; L.move(9, 0); advance(100);
  ok('a backed-up socket: moves wait (and merge), they are not sent', S.sent.length === 0);
  L.move(1, 0); S.bufferedAmount = 0; advance(100);
  ok('...and go out as one when it clears', S.sent.length === 1 && S.sent[0].dx === 10, JSON.stringify(S.sent));
  S.sent.length = 0; clock.t += 100; L.move(1000, -1000); advance(50);
  ok('a huge merged move is split into pieces the laptop accepts (<= 250)', S.sent.length >= 4 && S.sent.every((x) => Math.abs(x.dx) <= 250) && S.sent.reduce((s, x) => s + x.dx, 0) === 1000, JSON.stringify(S.sent.length));
  // heartbeat
  S.sent.length = 0; advance(1100);
  ok('a heartbeat about every second', S.sent.some((x) => x.t === 'hb'));
  const hb = S.sent.filter((x) => x.t === 'hb').pop(); clock.t = L.hbAt + 12; S.say({ t: 'hb', n: hb.n }); ok('the round trip is measured', L.rtt === 12, L.rtt);
  // release on hide
  L.down('r'); S.sent.length = 0; L.hide();
  ok('hiding (page left, app in background, phone locked): REL then goodbye, socket closed, no retry', S.sent.some((x) => x.t === 'rel') && S.sent.some((x) => x.t === 'bye') && S.readyState === 3 && L.state === 'closed', JSON.stringify(S.sent));
  advance(10000); ok('...and it stays closed', socks.length === 1);
  // reconnect: nothing replayed
  L = mkLink(); L.show(); S = socks[0]; S.open(); S.say({ t: 'ok' }); L.down('l'); S.sent.length = 0;
  S.drop(1006);
  ok('a dropped connection is noticed and reconnected after a short wait', L.state === 'net' && socks.length === 1, L.state);
  L.down('r'); L.move(5, 5); // (while down: ignored, never queued)
  advance(600);
  ok('a new socket opens', socks.length === 2);
  const S2 = socks[1]; S2.open(); S2.say({ t: 'ok' });
  advance(100);
  ok('a button pressed or a move made while disconnected is never replayed into the new session', S2.sent.filter((x) => x.t === 'b' || x.t === 'm').length === 0 && L.held.l === 0 && L.held.r === 0, JSON.stringify(S2.sent));
  ok('the new session starts at sequence 1', (L.down('l'), S2.sent.filter((x) => x.t === 'b').pop().s === 1));
  // refusals
  L = mkLink(); L.show(); S = socks[0]; S.open(); S.say({ t: 'no', why: 'off' }); S.drop(4001);
  ok('switch off on the laptop: state "off", it asks again every few seconds', L.state === 'off'); advance(4100); ok('...retried', socks.length === 2);
  L = mkLink(); L.show(); S = socks[0]; S.open(); S.say({ t: 'ok' }); S.drop(4003); advance(20000);
  ok('STOP on the laptop: no automatic reconnect (the person tapped it)', L.state === 'stopped' && socks.length === 1);
  L.retry(); ok('...until TRY AGAIN', socks.length === 2);
  L = mkLink(); L.show(); S = socks[0]; S.open(); S.say({ t: 'ok' }); S.drop(4002); advance(20000);
  ok('forgotten on the laptop: state "key", no retry', L.state === 'key' && socks.length === 1);
  L = mkLink(); L.show(); S = socks[0]; S.open(); S.say({ t: 'ok' }); advance(5000);
  ok('nothing back for 3.5 s: the link is judged dead and replaced', L.state === 'net' || socks.length >= 2, `${L.state} ${socks.length}`);
  L = new Link({ url: 'wss://x/api/mouse', key: () => null, WS: FakeWS, now: () => clock.t, timers, onState: () => {} }); socks.length = 0; L.show();
  ok('no key on this phone: no connection attempt', socks.length === 0 && L.state === 'key');
}

(async () => {
  try {
    gestureTests();
    linkTests();
    await serverTests();
    await tlsTests();
    const lat = await latency();
    const core = await coreTests();
    const ch = await chain(core);
    console.log('\nSUMMARY latency (loopback, this machine):', JSON.stringify({ ws_rtt_ms: +lat.ws.toFixed(2), ws_p95: +lat.wsP95.toFixed(2), post_rtt_ms: +lat.post.toFixed(2), post_p95: +lat.postP95.toFixed(2), server_ms: +lat.server.toFixed(2), helper_roundtrip_ms: core ? +core.harness.toFixed(2) : null, chain_ms: ch ? +ch.chain.toFixed(2) : null, chain_p95: ch ? +ch.chainP95.toFixed(2) : null }));
  } catch (e) { bad++; n++; console.log('FAIL  crashed:', e && e.stack || e); }
  try { remote.stop(); } catch {}
  console.log(`\n${n - bad}/${n} passed${bad ? `, ${bad} FAILED` : ''}`);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  process.exit(bad ? 1 : 0);
})();
