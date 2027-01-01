// PHONE SCREEN rules + finger logic (plain node; made-up pictures, own port, nothing real is touched).  node scripts/test-phone-screen.js
const fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), crypto = require('crypto');
const { Remote } = require('../src/remote'), mk = require('../src/phone-screen'), mkMouse = require('../src/phone-mouse');
const { Touch, Port, typed } = require('../renderer/phone-screen');
const PORT = 7794, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-screen-')), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, bad = 0; const ok = (t, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', t, c ? '' : `-> ${x}`); };
const until = async (f, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await wait(10); } return false; };
const S = { on: true, up: true, mouse: true, keys: true, grabs: [], mode: 'new', size: 30000, ops: [], ended: 0, awake: [], notes: [] };
const remote = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: {} });
const valid = (h) => remote.phones().some((p) => p.hash === h);
const scr = remote.screen = mk({
  enabled: () => S.on, coreUp: () => S.up, valid, control: () => S.mouse, keys: () => S.keys, timing: { authMs: 400, silentMs: 1500, coolMs: 600 },
  list: async () => ({ mons: [[1920, 1080]] }), finish: async () => { S.ended++; }, awake: (v) => S.awake.push(v), notify: (k) => S.notes.push(k),
  grab: async (a) => {
    S.grabs.push(a);
    if (S.mode === 'old') throw new Error('unknown command screen.grab');
    if (S.mode === 'secure') return { secure: true };
    if (S.mode === 'same') return { same: true };
    if (S.mode === 'live') { // (like core/ScreenDup.cs: a picture when something changed, else it holds on for a.wait ms)
      const end = Date.now() + (a.wait || 0); while (S.seen === S.scene && Date.now() < end) await wait(2);
      await wait(S.cost); if (S.seen === S.scene) return { same: true, fast: true }; S.seen = S.scene; S.drawn = Date.now();
    }
    return { ow: a.ow, oh: 500, x: 0, y: 0, w: a.ow, h: 500, jpg: Buffer.alloc(S.size, 7).toString('base64') };
  },
});
const mouse = remote.mouse = mkMouse({ timing: { coolMs: 600 }, remote, enabled: () => S.mouse, screen: () => S.on, keys: () => S.keys, admin: () => false, coreUp: () => S.up, valid,
  inject: async (ops, ad, keys) => { (S.calls ||= []).push(ops.length); if (S.slow) await wait(S.slow); S.ops.push(...ops); S.lastKeys = keys; return {}; }, release: async () => { S.releasedWhileBusy = mouse.busy(); }, alive: async () => {} });

function open(url = '/api/screen', o = {}) {
  return new Promise((res) => {
    const c = { msgs: [], bins: [], status: 0, closed: false, buf: Buffer.alloc(0) }, s = c.sock = net.connect(PORT, '127.0.0.1');
    c.send = (m) => {
      const p = Buffer.from(typeof m === 'string' ? m : JSON.stringify(m)), k = crypto.randomBytes(4);
      const h = p.length < 126 ? Buffer.from([129, 128 | p.length]) : Buffer.from([129, 254, p.length >> 8, p.length & 255]);
      s.write(Buffer.concat([h, k, p.map((b, i) => b ^ k[i & 3])]));
    };
    c.on = (t) => c.msgs.find((m) => m.t === t);
    s.on('error', () => {}); s.on('close', () => { c.closed = true; res(c); });
    s.on('connect', () => s.write(`GET ${url} HTTP/1.1\r\nHost: ${o.host || '127.0.0.1'}:${PORT}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n${o.origin === null ? '' : `Origin: ${o.origin || `http://127.0.0.1:${PORT}`}\r\n`}\r\n`));
    s.on('data', (d) => {
      c.buf = Buffer.concat([c.buf, d]);
      if (!c.status) {
        const i = c.buf.indexOf('\r\n\r\n'); if (i < 0) return;
        c.status = +c.buf.toString('latin1', 9, 12); c.buf = c.buf.subarray(i + 4); res(c);
        if (c.status !== 101) return;
      }
      for (;;) {
        const b = c.buf; if (b.length < 2) return;
        let l = b[1] & 127, h = 2;
        if (l === 126) { if (b.length < 4) return; l = b.readUInt16BE(2); h = 4; } else if (l === 127) { if (b.length < 10) return; l = Number(b.readBigUInt64BE(2)); h = 10; }
        if (b.length < h + l) return;
        const p = b.subarray(h, h + l), op = b[0] & 15; c.buf = b.subarray(h + l);
        if (op === 1) { const m = JSON.parse(p); c.msgs.push(m); if (m.t === 'f' && c.auto) setTimeout(() => c.send({ t: 'ack', n: m.n }), c.auto); }
        else if (op === 2) c.bins.push(p.length); else if (op === 8) c.code = p.readUInt16BE(0);
      }
    });
  });
}
const VIEW = { t: 'view', v: 1, mon: 0, x: 0, y: 0, w: 1, h: 1, ow: 1000 };
const beat = (c) => { const t = setInterval(() => (c.closed ? clearInterval(t) : c.send({ t: 'hb', n: 1 })), 500); };
(async () => {
  await remote.start(PORT, 'k'.repeat(24), '127.0.0.1', null);
  const A = remote.trustPhone('127.0.0.1', 'iPhone'), B = remote.trustPhone('127.0.0.1', 'iPad');
  const login = async (tok = A.token, url, hb = true) => { const c = await open(url); c.send({ t: 'auth', k: tok }); await until(() => c.on('ok') || c.closed || c.on('no')); if (hb && c.on('ok')) beat(c); return c; };
  // ---- who gets in ----
  let c = await open('/api/screen', { origin: 'http://evil.example' }); ok('another web page cannot open the door', c.status === 403, c.status);
  c = await open('/api/screen', { origin: null }); ok('no origin: refused', c.status === 403, c.status);
  c = await open('/api/other'); ok('an unknown door: 404', c.status === 404, c.status);
  c = await open(); await until(() => c.closed, 1500); ok('no key within the time: cut off, nothing sent', c.closed && !c.bins.length && !c.on('ok'));
  c = await login('k'.repeat(24)); ok('the pairing key is not enough, only a trusted phone\'s own token', c.on('no')?.why === 'key' && !c.on('ok'), JSON.stringify(c.msgs));
  c = await open(); c.send(VIEW); await until(() => c.closed); ok('asking for a picture before the key: closed', c.closed && !S.grabs.length);
  S.on = false; c = await login(); ok('switched off: says so, no picture', c.on('no')?.why === 'off' && !S.grabs.length); S.on = true;
  S.up = false; c = await login(); ok('helper not running: says so', c.on('no')?.why === 'helper'); S.up = true;
  S.mode = 'old'; c = await login(); c.send(VIEW); await until(() => c.on('no')); ok('an old helper: refused plainly', c.on('no')?.why === 'old'); S.mode = 'new'; await until(() => !scr.state().who);
  // ---- pictures ----
  S.grabs.length = 0; S.size = 200000; S.awake.length = S.notes.length = 0;
  c = await login(); ok('signed in: monitors, may it click, may it type', c.on('ok').mons[0][0] === 1920 && c.on('ok').control && c.on('ok').keys);
  ok('the laptop is told, and its display is kept on', S.notes[0] === 'start' && S.awake[0] === true);
  await wait(200); ok('no picture is taken before the phone asks for one', !S.grabs.length);
  c.send(VIEW); await wait(700); ok('a phone that never answers gets two pictures and no more (no backlog)', c.bins.length === 2 && c.bins[0] === 200000, c.bins.join());
  c.send({ t: 'ack', n: 1 }); await until(() => c.bins.length === 3, 500); await wait(200); ok('one answer = one more', c.bins.length === 3, c.bins.length);
  c.auto = 5; c.send({ t: 'ack', n: 2 }); c.send({ t: 'ack', n: 3 }); const f0 = c.bins.length; await wait(1000);
  ok('a fast phone gets a steady stream', c.bins.length - f0 >= 8 && c.bins.length - f0 <= 26, c.bins.length - f0); console.log('      pictures a second:', c.bins.length - f0);
  const b2 = await login(B.token); ok('a second phone is told it is busy', b2.on('no')?.why === 'busy');
  c.send({ ...VIEW, v: 2, x: 0.9, w: 0.5, mon: -4, ow: 1e7 }); await until(() => S.grabs.at(-1).w === 0.5);
  ok('numbers out of range are brought back in', S.grabs.at(-1).x === 0.5 && S.grabs.at(-1).mon === 0 && S.grabs.at(-1).ow <= 2560, JSON.stringify(S.grabs.at(-1)));
  S.mode = 'secure'; await until(() => c.on('secure')); const k = c.bins.length; await wait(300); ok('locked laptop: said once, no picture', c.msgs.filter((m) => m.t === 'secure').length === 1 && c.bins.length === k);
  S.grabs.length = 0; S.mode = 'new'; await until(() => c.bins.length > k, 2000); ok('unlocked: the pictures come back, starting with a whole one', c.bins.length > k && S.grabs[0].full === true);
  c.send(VIEW); c.auto = 1000; await until(() => S.grabs.at(-1).q === 40, 9000); ok('a slow connection gets smaller pictures', S.grabs.at(-1).ow === 500, JSON.stringify(S.grabs.at(-1)));
  c.auto = 5; S.mode = 'same'; S.grabs.length = 0; await until(() => S.grabs.at(-1)?.q === 62, 4000); ok('when the screen is still, the sharp picture is asked for', S.grabs.at(-1)?.ow === 1000, JSON.stringify(S.grabs.at(-1)));
  S.on = false; scr.setEnabled(); await until(() => c.closed); ok('the switch going off ends it at once, and the helper forgets the picture', c.code === 4001 && S.ended >= 1 && S.awake.at(-1) === false, c.code); S.on = true; S.mode = 'new';
  c = await login(A.token, undefined, false); c.send(VIEW); await until(() => c.closed, 4000); ok('a phone that goes quiet is cut off', c.code === 4008, c.code);
  c = await login(); c.send({ t: 'run', cmd: 'x' }); await until(() => c.closed); ok('an unknown message closes the door', c.code === 1003, c.code);
  c = await login(); c.send({ ...VIEW, x: 'a' }); await until(() => c.closed); ok('a broken view closes the door', c.code === 1008, c.code);
  c = await login(B.token); remote.forgetPhone(remote.phones().find((p) => p.hash === crypto.createHash('sha256').update(B.token).digest('hex')).id);
  await until(() => c.closed, 1500); ok('FORGET on the laptop ends it at once', c.code === 4002, c.code);
  // ---- clicks and keys through the mouse door ----
  let m = await login(A.token, '/api/mouse'); ok('the mouse door says whether typing is on', m.on('ok').keys === true);
  m.send({ t: 'a', s: 1, x: 0.25, y: 0.5, n: 0 }); m.send({ t: 'b', s: 2, b: 'l', d: 1 }); m.send({ t: 'b', s: 3, b: 'l', d: 0 }); m.send({ t: 'x', s: 4, c: 'hé' }); m.send({ t: 'k', s: 5, k: 'enter' });
  await until(() => S.ops.length === 5); ok('place, click, text, key: in that order', JSON.stringify(S.ops) === '[["a",0.25,0.5,0],["d","l"],["u","l"],["t","hé"],["k","enter"]]' && S.lastKeys === true, JSON.stringify(S.ops));
  S.ops.length = 0; S.keys = false; m.send({ t: 'x', s: 6, c: 'no' }); m.send({ t: 'k', s: 7, k: 'win' }); await until(() => m.on('warn')); await wait(50);
  ok('KEYBOARD off: nothing is typed, the phone is told', !S.ops.length && m.on('warn')?.why === 'keys');
  S.keys = true; S.on = false; m.send({ t: 'a', s: 8, x: 0, y: 0, n: 0 }); await wait(80); ok('PHONE SCREEN off: a place on the screen does nothing', !S.ops.length); S.on = true;
  m.send({ t: 'k', s: 9, k: 'nokey' }); await until(() => m.closed); ok('a key that is not on the list closes the door', m.code === 1008, m.code);
  m = await login(A.token, '/api/mouse'); m.send({ t: 'a', s: 1, x: 1.5, y: 0, n: 0 }); await until(() => m.closed); ok('a place outside the screen closes the door', m.code === 1008, m.code);
  ok('nothing a phone can call names these switches', !/phoneScreen/.test(fs.readFileSync(path.join(__dirname, '../src/remote.js'), 'utf8')) && !Object.keys(remote.api).some((x) => /phoneScreen/.test(x)));
  // ---- press on a switch, then leave: the laptop lets go AFTER the phone is gone, which finishes the click. It must still count as "a phone is here" ----
  await wait(700); ok('nobody here for a while: switches may go on', !mouse.busy() && !scr.busy());
  c = await open(); ok('a stranger who only knocks does not block the switches', !scr.busy() && scr.connected() >= 1); await until(() => c.closed);
  m = await login(A.token, '/api/mouse', false); S.releasedWhileBusy = null; m.send({ t: 'b', s: 1, b: 'l', d: 1 }); m.send({ t: 'bye' }); await until(() => m.closed && S.releasedWhileBusy !== null);
  ok('press, then leave: at the moment the button is let go the switches are still locked', S.releasedWhileBusy === true); await wait(100); ok('...and stay locked a little longer', mouse.busy()); await wait(700); ok('...then open again', !mouse.busy());
  const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8'), fn = (a) => main.slice(main.indexOf(a), main.indexOf('\n};', main.indexOf(a)));
  ok('both switch calls check that before changing anything', ['api.phoneMouseSet =', 'api.phoneScreenSet ='].every((a) => { const f = fn(a); return f.indexOf('phoneBusy()') > 0 && f.indexOf('phoneBusy()') < f.indexOf('config.remote.'); }));
  ok('the settings call cannot turn them on either', /const \{ mouse: _m, mouseAdmin: _a, screen: _s, keys: _k, \.\.\.rest \} = patch\.remote/.test(fn('  setConfig: async').slice(0, 900)));
  // a slow helper: work piled up by a phone that has left must not click once the wait is over
  S.ops.length = 0; S.slow = 1600;
  m = await login(A.token, '/api/mouse', false); m.send({ t: 'k', s: 1, k: 'alttab' }); await until(() => m.on('ok')); await wait(60); m.send({ t: 'bye' }); await until(() => m.closed);
  m = await login(A.token, '/api/mouse', false); m.send({ t: 'b', s: 1, b: 'l', d: 1 }); await wait(60); m.send({ t: 'bye' }); await until(() => m.closed);
  await wait(800); ok('left, but the laptop is still working through it: the switches stay locked', !S.ops.length && mouse.busy(), JSON.stringify(S.ops));
  await until(() => S.ops.length); await wait(300); ok('...what the phone still had waiting is dropped, not clicked later', JSON.stringify(S.ops) === '[["k","alttab"]]', JSON.stringify(S.ops));
  ok('...and the wait counts from the last thing really done', mouse.busy()); await wait(700); ok('...then the switches open again', !mouse.busy());
  // fast typing while the helper is busy: handed over in small pieces, nothing lost
  S.ops.length = 0; S.calls = []; S.slow = 150; m = await login(A.token, '/api/mouse'); for (let i = 1; i <= 20; i++) m.send({ t: 'x', s: i, c: `${i} ` }); await until(() => S.ops.length >= 20, 4000);
  ok('fast typing arrives whole and in order, at most 6 pieces at a time', S.ops.map((o) => o[1]).join('') === Array.from({ length: 20 }, (_, i) => `${i + 1} `).join('') && Math.max(...S.calls) <= 6, JSON.stringify(S.calls)); S.slow = 0; m.sock.destroy();
  // how long from a tap to its picture leaving the laptop (the click changes the screen 5 ms later, a picture costs 20 ms)
  c = await login(); m = await login(A.token, '/api/mouse'); c.auto = 5; S.mode = 'live'; S.cost = 20; S.scene = 1; S.seen = 0; S.size = 20000; c.send(VIEW); await until(() => c.bins.length); await wait(600);
  const lat = []; for (let i = 0; i < 12; i++) { const n0 = c.bins.length, t0 = Date.now(); m.send({ t: 'b', s: i * 2 + 1, b: 'l', d: 1 }); m.send({ t: 'b', s: i * 2 + 2, b: 'l', d: 0 }); setTimeout(() => S.scene++, 5); await until(() => c.bins.length > n0); lat.push(Date.now() - t0); await wait(150 + i * 13); }
  lat.sort((a, b) => a - b); console.log('      tap to picture:', lat[6], 'ms median,', lat[11], 'ms worst'); ok('the answer to a tap leaves the laptop right away', lat[6] <= 100 && lat[11] <= 160, lat.join());
  const g0 = S.grabs.length; await wait(1000); ok('a still screen is not looked at more than about 16 times a second', S.grabs.length - g0 <= 18, S.grabs.length - g0); S.mode = 'new'; m.sock.destroy(); c.sock.destroy(); await until(() => !scr.state().who);
  // ---- fingers ----
  let ev = []; const t = new Touch((e) => ev.push(e)), P = (x, y, id = 1) => ({ id, x, y }), kinds = () => ev.map((e) => e.k + (e.b || '')).join(), fresh = () => { ev = []; t.reset(); };
  t.start([P(50, 50)], 0); t.end([], 80); t.start([P(60, 55)], 200); t.end([], 260);
  ok('two taps close together click twice on the very same spot (a double click)', kinds() === 'clickl,clickl' && ev[1].x === 50 && ev[1].y === 50, JSON.stringify(ev));
  for (const ms of [40, 349, 351, 450, 540]) { fresh(); t.start([P(50, 50)], 0); t.poll(ms - 1); t.end([], ms); ok(`a ${ms} ms press is one click`, kinds() === 'clickl', kinds()); }
  fresh(); t.start([P(50, 50)], 0); t.move([P(58, 57)]); t.end([], 120); ok('a finger that rolls a little still clicks', kinds() === 'clickl', kinds());
  fresh(); t.start([P(50, 50)], 0); t.poll(600); t.end([], 700); ok('press and hold = one right click', kinds() === 'clickr', kinds());
  fresh(); t.start([P(50, 50)], 0); t.move([P(90, 50)]); t.end([], 100); ok('a sliding finger moves the picture and never clicks', kinds() === 'pan', kinds());
  fresh(); t.start([P(50, 50)], 0); t.end([], 50); t.start([P(50, 50)], 150); t.move([P(90, 60)]); t.move([P(120, 60)]); t.end([], 500);
  ok('tap, then hold and slide = a drag from the first spot, let go at the end', kinds() === 'clickl,grab,drag,drag,drop' && ev[1].x === 50 && ev[4].x === 120, kinds());
  fresh(); t.start([P(100, 100)], 0); t.start([P(100, 100), P(140, 100, 2)], 20); t.move([P(80, 100), P(160, 100, 2)]); t.move([P(60, 100), P(180, 100, 2)]); t.end([P(60, 100)], 300); t.move([P(20, 100)]); t.end([], 400);
  ok('two fingers apart = zoom, and lifting them never clicks', kinds() === 'pinch,pinch' && ev[0].r > 1.5, kinds());
  fresh(); t.start([P(100, 100), P(140, 100, 2)], 0); t.move([P(100, 130), P(140, 130, 2)]); t.end([], 300); ok('two fingers together = scroll', kinds() === 'scroll' && ev[0].wy > 0.9 && ev[0].wx === 0, JSON.stringify(ev));
  fresh(); t.start([P(50, 50)], 0); t.end([], 50); t.start([P(50, 50)], 100); t.poll(600); t.cancel(); ok('a drag that is interrupted lets go', kinds() === 'clickl,grab,drop', kinds());
  // ---- zoom ----
  const p = new Port(); p.size(375, 600); p.monitor(1920, 1080); ok('the whole screen fits, in the middle', Math.round(p.w) === 375 && Math.round(p.oy) === 195 && p.region(3).whole, `${p.w} ${p.oy}`);
  ok('a touch beside the picture is not on the laptop\'s screen', p.at(100, 50) === null && p.at(187.5, 300).x === 0.5);
  const at = p.at(300, 320); p.zoom(5, 300, 320); const at2 = p.at(300, 320); ok('zooming keeps the spot between the fingers in place', Math.abs(at.x - at2.x) < 1e-9 && Math.abs(at.y - at2.y) < 1e-6, JSON.stringify([at, at2]));
  const r = p.region(3); ok('zoomed in asks for just the part on show', !r.whole && r.w < 0.21 && r.x > 0.5 && r.ow === 1125, JSON.stringify(r));
  p.pan(9999, 9999); ok('the picture cannot be pushed out of sight', p.ox === 0 && p.oy === 0, `${p.ox} ${p.oy}`);
  p.zoom(1e6, 1, 1); ok('zoom has an end: a laptop pixel is 2.5 points on the phone', Math.abs(p.w / 1920 - 2.5) < 0.01, p.w / 1920); p.zoom(1e-9, 1, 1); ok('...and the other end is the whole screen', p.z === 1);
  const ty = JSON.stringify([typed('teh', 'the '), typed('a', 'ab'), typed('ab😀', 'ab')]); ok('autocorrect: takes back only what changed', ty === '[{"back":2,"add":"he "},{"back":0,"add":"b"},{"back":1,"add":""}]', ty);
  // ---- away from home: the phone arrives on the Tailscale adapter (made up here), over plain http ----
  await until(() => !scr.state().who);
  const realNics = os.networkInterfaces, TS = '100.101.7.7', nic = (address) => [{ address, family: 'IPv4', internal: false }];
  let from = null; remote.server.prependListener('connection', (s) => { if (from) for (const [k, v] of Object.entries(from)) Object.defineProperty(s, k, { value: v }); });
  const away = async (o, tok = A.token) => { const c = await open('/api/screen', o); if (c.status === 101) { c.send({ t: 'auth', k: tok }); await until(() => c.on('ok') || c.on('no') || c.closed); } return c; };
  os.networkInterfaces = () => ({ Tailscale: nic(TS), 'Wi-Fi': nic('192.168.1.50') });
  from = { remoteAddress: '100.90.1.2', localAddress: TS };
  c = await away({ host: TS, origin: `http://${TS}:${PORT}` }); ok('away from home: a trusted phone gets in at the Tailscale address', c.status === 101 && !!c.on('ok'), `${c.status} ${JSON.stringify(c.msgs)}`);
  c.bins.length = 0; c.send(VIEW); await until(() => c.bins.length); ok('...and is sent a picture', c.bins.length > 0); c.sock.destroy(); await until(() => !scr.state().who);
  remote.tailHost = 'my-laptop.tail1234.ts.net';
  c = await away({ host: 'my-laptop', origin: `http://my-laptop:${PORT}` }); ok('...and at the laptop\'s short Tailscale name', c.status === 101 && !!c.on('ok'), c.status); c.sock.destroy(); await until(() => !scr.state().who);
  c = await away({ host: TS, origin: `http://${TS}:${PORT}` }, 'x'.repeat(43)); ok('...but a device without a trusted phone\'s key does not', !c.on('ok') && !c.bins.length); c.sock.destroy();
  from = { remoteAddress: '100.90.1.2', localAddress: '192.168.1.50' };
  c = await away({ host: TS, origin: `http://${TS}:${PORT}` }); ok('a 100.x address that did not come through the Tailscale adapter is cut off', c.status !== 101, c.status);
  from = null; os.networkInterfaces = realNics;
  remote.stop(); console.log(`\n${n - bad}/${n} passed`); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {} process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL  crashed', e); process.exit(1); });
