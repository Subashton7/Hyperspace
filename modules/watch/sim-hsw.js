// WATCH module: a pretend HYPERSPACE Watch (the watch side of hsw/1, see hsw.js), for tests and demos. Plain Node, 127.0.0.1.
//
//   const w = createWatch({ port, id, K, K2 });  await w.connect();  w.send({ t: 'sub', p: 'todo' });  await w.next('page')
//   node modules/watch/sim-hsw.js --laptop [--port 18765]     a pretend LAPTOP with made-up data (sim-data.js) to try a watch
//                                                             or tools/ref-client.js against; its watch id is c7773f and
//                                                             its keys are the test ones: K = 00..1f, K2 = 20..3f
'use strict';
const net = require('net');
const crypto = require('crypto');
const { C } = require('./hsw.js');

// opts.got = confirm every alert (false: software from before receipts; 'mute': says it does, but never does)
// opts.auto = it links itself on the cable (contract section 12; false: software from before that)
// opts.code(digits) -> true / false: does the person see the same 6 digits on both screens? (default yes; a promise is fine)
function createWatch(opts = {}) {
  const o = { host: '127.0.0.1', port: 0, id: 'c7773f', K: '', K2: '', pending: '', from: undefined, hi: {}, sayHi: true, got: true, auto: true, code: () => true, cable: null, ...opts }; // cable = a createCable() below: then no Wi-Fi at all
  const w = { opts: o, id: o.id, K: o.K, K2: o.K2, pending: o.pending, msgs: [], open: false, sock: null, code: '', usedKey: '', bytesIn: 0, closed: null };
  let wake = [], at = 0;
  const poke = () => { const l = wake; wake = []; for (const f of l) f(); };
  const head = (id) => `GET /hsw1?id=${id} HTTP/1.1\r\nHost: ${o.host}:${o.port}\r\nConnection: Upgrade\r\nUpgrade: hsw1\r\n\r\n`;
  w.head = head;

  // one try with one key; resolves true once M2 proved the laptop, false when it closed. over = { M1, M3, wid } to send something wrong
  function dial(hex, over = {}) {
    const K = Buffer.from(hex, 'hex'), e = C.pair(), nW = crypto.randomBytes(16), M1 = over.M1 || C.m1(K, over.wid || o.id, e.pub, nW);
    let buf = Buffer.alloc(0), state = o.cable ? 'm2' : 'head', kOut, kIn, nOut = 0, nIn = 0;
    w.bytesIn = 0; w.msgs = []; at = 0; w.open = false; w.M1 = M1;
    return new Promise((resolve) => {
      const s = o.cable ? o.cable.dial(o.id, M1) : net.connect({ host: o.host, port: o.port, ...(o.from ? { localAddress: o.from } : {}) });
      w.sock = s; w.closed = new Promise((r) => s.on('close', () => { w.open = false; w.pair = null; r(Date.now()); poke(); resolve(false); }));
      s.on('error', () => {});
      if (!o.cable) s.on('connect', () => s.write(Buffer.concat([Buffer.from(head(over.getId || o.id)), C.frame(M1)])));
      s.on('data', (b) => {
        w.bytesIn += b.length; buf = Buffer.concat([buf, b]);
        if (state === 'head') { const i = buf.indexOf('\r\n\r\n'); if (i < 0) return; w.status = buf.toString('latin1', 0, i); buf = buf.subarray(i + 4); state = 'm2'; }
        while (buf.length >= 2 && buf.length >= 2 + buf.readUInt16LE(0)) {
          const n = buf.readUInt16LE(0), f = Buffer.from(buf.subarray(2, 2 + n)); buf = buf.subarray(2 + n);
          if (state === 'm2') {
            if (!C.m2ok(K, M1, f)) return s.destroy();
            const k = C.keys(K, C.dh(e.priv, f.subarray(0, 32)), M1, f); kOut = k.WL; kIn = k.LW; state = 'up';
            w.M3 = over.M3 || C.m3(K, M1, f); s.write(C.frame(w.M3)); w.open = true; w.usedKey = hex;
            w.sealed = (text) => C.seal(kOut, nOut++, text); w.skip = () => { nOut++; };
            if (o.sayHi) w.send({ t: 'hi', v: 1, fw: '0.1.0', name: 'hyperspace', bat: 87, chg: 0, rssi: -50, up: 123, ...(o.got ? { got: 1 } : {}), ...(o.auto && o.cable ? { auto: 1 } : {}), ...o.hi });
            resolve(true);
          } else {
            const p = C.open(kIn, nIn++, f); if (!p) return s.destroy();
            const text = p.toString('utf8'), m = JSON.parse(text); Object.defineProperty(m, 'raw', { value: text });
            if (m.t === 'alert' && o.got === true) w.send({ t: 'got', id: m.id });
            w.msgs.push(m); if (/^pair/.test(m.t)) pairing(m); poke();
          }
        }
      });
    });
  }
  // a pending K2 first, then K once (the laptop may have thrown its half away); with a proved K2 only that
  w.connect = async (over) => {
    if (w.K2) return dial(w.K2, over);
    if (w.pending) { if (await dial(w.pending, over)) { w.K2 = w.pending; w.pending = ''; return true; } }
    return dial(w.K, over);
  };
  w.write = (b) => w.sock.write(b);
  w.send = (m) => w.sock.write(w.sealed(JSON.stringify(m)));
  w.close = () => { if (w.sock) w.sock.destroy(); return w.closed; };
  // the next message of a kind that was not taken yet; null when the time is up or the connection is gone
  w.next = async (t, ms = 2000, test = () => true) => {
    const end = Date.now() + ms;
    for (;;) {
      for (let i = at; i < w.msgs.length; i++) if (w.msgs[i].t === t && test(w.msgs[i])) { const m = w.msgs[i]; w.msgs.splice(i, 1); return m; }
      const left = end - Date.now(); if (left <= 0 || !w.sock || w.sock.destroyed) return null;
      await new Promise((r) => { const x = setTimeout(r, left); wake.push(() => { clearTimeout(x); r(); }); });
    }
  };
  w.rid = 0;
  w.act = async (p, a, id, v) => { const n = ++w.rid; w.send({ t: 'act', rid: n, p, a, id, v }); return w.next('res', 3000, (m) => m.rid === n); };

  // section 2a, the watch's side: the laptop's promise, both keys, the 6 digits, a yes from each side
  async function pairing(m) {
    if (m.t === 'pair1') { const e = C.pair(); w.pair = { c: Buffer.from(m.c, 'hex'), e, mine: false, theirs: false, K2: null, auto: m.auto === 1 && o.auto && !!o.cable }; w.code = ''; return w.send({ t: 'pair2', e: e.pub.toString('hex') }); }
    const p = w.pair; if (!p) return;
    if (m.t === 'pair3') {
      const eL = Buffer.from(m.e, 'hex');
      if (!C.same(C.sha(eL), p.c)) { w.pair = null; w.cheated = true; return w.send({ t: 'pair4', ok: 0 }); }
      p.K2 = C.k2(Buffer.from(w.usedKey, 'hex'), C.dh(p.e.priv, eL), p.c, p.e.pub, eL); if (!p.auto) w.code = C.code(p.K2); poke();
      const yes = p.auto || await o.code(w.code); if (w.pair !== p) return;
      if (!yes) { w.pair = null; return w.send({ t: 'pair4', ok: 0 }); }
      p.mine = true; w.send({ t: 'pair4', ok: 1 });
    } else if (m.t === 'pair4') { if (m.ok !== 1) { w.pair = null; return; } p.theirs = true; }
    if (p.mine && p.theirs) { w.pending = p.K2.toString('hex'); w.K2 = ''; w.pair = null; w.sock.end(); }
  }
  return w;
}
// ---------- section 10: the watch's end of the USB cable, and HyperCore's (WatchCable.cs) in between ----------
// .port = what cable.js calls, .event = where its events go (set by the test). Bytes really go through a window of 2048.
const { EventEmitter } = require('events');
// chip = HyperCore's mark for the chip ('' = an older helper, or it can't tell)
function createCable({ wid = 'c7773f', fw = '1.0.0', paired = '-', lag = 1, chip = '' } = {}) {
  const c = { chip, hellos: 0, starts: 0, stops: 0, sent: [], event: () => {}, plugged: true, on: false, ack: true, most: 0, sid: 0, s: null };
  const up = (type, b) => setTimeout(() => { if (c.on && c.plugged) c.event({ p: [type, Buffer.from(b).toString('base64')], ...(type === 'B' ? { chip: c.chip } : {}) }); }, lag);
  c.up = up;
  c.beat = () => { if (c.plugged && c.on) { if (!c.open) { c.open = true; c.event({ st: 'open', why: '' }); } up('B', `HSWCABLE 1 ${wid} ${fw} ${paired}`); } };
  c.timer = setInterval(() => c.beat(), 100);
  c.port = {
    start: async (hello) => { c.starts++; c.hello = hello; const was = c.on; c.on = true; if (!was) c.beat(); return { on: true, open: c.open }; },
    stop: async () => { c.stops++; c.on = c.open = false; if (c.s) c.s.shut(); },
    send: async (l) => { await new Promise((r) => setTimeout(r, lag)); if (!c.plugged || !c.on) return { ok: false }; for (const [t, d] of l) down(t, Buffer.from(d, 'base64')); return { ok: true }; },
  };
  function down(t, b) {
    c.sent.push([t, b]); const s = c.s; if (!s || b[0] !== s.sid) return;
    if (t === 'C') { c.why = b.toString('latin1', 1); return s.shut(); }
    s.got += b.length - 1; c.most = Math.max(c.most, s.got - s.acked); s.emit('data', Buffer.from(b.subarray(1)));
    if (c.ack) s.took();
  }
  c.dial = (id, M1) => {
    const s = c.s = new EventEmitter(); s.sid = c.sid = (c.sid + 1) & 255; s.got = s.acked = 0; s.destroyed = false; c.why = '';
    s.took = () => { s.acked = s.got; const a = Buffer.alloc(5); a[0] = s.sid; a.writeUInt32LE(s.got, 1); up('A', a); };
    s.shut = () => { if (s.destroyed) return; s.destroyed = true; if (c.s === s) c.s = null; setImmediate(() => s.emit('close')); };
    s.write = (d) => { for (let i = 0; i < d.length; i += 500) up('D', Buffer.concat([Buffer.from([s.sid]), d.subarray(i, i + 500)])); };
    s.end = s.destroy = () => { if (!s.destroyed) up('C', Buffer.concat([Buffer.from([s.sid]), Buffer.from('bye')])); s.shut(); };
    up('O', Buffer.concat([Buffer.from([s.sid]), Buffer.from(id), M1])); return s;
  };
  c.unplug = () => { c.plugged = c.open = false; if (c.s) c.s.shut(); c.event({ st: 'closed', why: 'lost' }); if (c.chip) c.event({ st: 'out', chip: c.chip }); };
  c.end = () => clearInterval(c.timer);
  return c;
}
// ---------- section 8: the watch's Bluetooth hello and the sealed box ----------
// The laptop's half of this is HyperCore's (core/WatchBle.cs). Here only so the contract's fixed values are checked in Node too.
const hello = (K2, wid, nW, ephW) => Buffer.concat([nW, ephW, C.mac16(K2, 'hsw1 b1', wid, nW, ephW)]);
const helloOk = (K2, wid, h) => h.length === 64 && C.same(h.subarray(48), C.mac16(K2, 'hsw1 b1', wid, h.subarray(0, 16), h.subarray(16, 48)));
const boxKey = (K2, shared, nW, ephW, ephL) => C.hkdf(Buffer.concat([shared, K2]), C.sha(nW, ephW, ephL), 'hsw1 ble', 32);
function seal(key, wid, ephL, plain, nonce = crypto.randomBytes(12)) {
  const c = crypto.createCipheriv('aes-256-gcm', key, nonce); c.setAAD(Buffer.from('hsw1 b2' + wid));
  return Buffer.concat([ephL, nonce, c.update(Buffer.from(plain)), c.final(), c.getAuthTag()]);
}
// the watch's side of it (for the simulator and the tests): the plain text, or null
function open(K2, wid, nW, eph, box) {
  try {
    const ephL = box.subarray(0, 32), d = crypto.createDecipheriv('aes-256-gcm', boxKey(K2, C.dh(eph.priv, ephL), nW, eph.pub, ephL), box.subarray(32, 44), { authTagLength: 16 });
    d.setAAD(Buffer.from('hsw1 b2' + wid)); d.setAuthTag(box.subarray(box.length - 16));
    return Buffer.concat([d.update(box.subarray(44, box.length - 16)), d.final()]).toString('utf8');
  } catch { return null; }
}
module.exports = { createWatch, createCable, box: { hello, helloOk, boxKey, seal, open } };

if (require.main === module) {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : d; };
  if (!process.argv.includes('--laptop')) { console.log('node modules/watch/sim-hsw.js --laptop [--port 18765]'); process.exit(1); }
  const { sampleApi, sampleNumbers } = require('./sim-data.js'), { createPages } = require('./pages.js'), s = sampleApi();
  const seq = (a) => Buffer.from(Array.from({ length: 32 }, (_, i) => a + i)).toString('hex');
  const pages = createPages({ phone: require('../../src/watch-phone.js')({ api: s.api, phone: () => s.phone }), numbers: sampleNumbers });
  require('./link.js').create({ bind: '127.0.0.1', httpPort: +arg('port', 18765), httpTries: 1, helloPort: 0, beaconPort: 47900, targets: () => [], addrOk: (ip) => ip === '127.0.0.1', trusted: () => true, hostname: 'DEMO',
    load: () => ({ laptopId: 'a1b2c3d4', watches: [{ id: 'c7773f', name: 'hyperspace', key: seq(0), k2: seq(32) }] }),
    hsw: { pages, pagesOn: () => true, numbers: sampleNumbers, media: async () => 'Done', sys: async () => 'Done', app: () => '0.65.0' } })
    .start().then((st) => console.log(st.running ? `pretend laptop on 127.0.0.1:${st.port}, watch id c7773f` : 'that port is taken'));
}
