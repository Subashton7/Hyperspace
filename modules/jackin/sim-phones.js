// JACK IN: pretend phones for tests. Real TCP connections to the room's door (127.0.0.x on this computer only), a
// hand-made WebSocket client, and a simple "guest" brain that plays like a person would (paints, flicks, charges,
// votes, taps in each game). Used by test.js; nothing here ever leaves this computer.
'use strict';
const net = require('net');
const crypto = require('crypto');

function maskedFrame(op, payload) {
  const p = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const mask = crypto.randomBytes(4);
  const head = p.length < 126 ? Buffer.from([0x80 | op, 0x80 | p.length]) : Buffer.from([0x80 | op, 0x80 | 126, p.length >> 8, p.length & 255]);
  const body = Buffer.allocUnsafe(p.length); for (let i = 0; i < p.length; i++) body[i] = p[i] ^ mask[i & 3];
  return Buffer.concat([head, mask, body]);
}

// raw: { port, path, host, origin, localAddress, headers (extra), noUpgradeHeader } -> { status, sock, leftover }
function rawUpgrade(o) {
  return new Promise((resolve) => {
    const key = o.key || crypto.randomBytes(16).toString('base64');
    const sock = net.connect({ host: '127.0.0.1', port: o.port, ...(o.localAddress ? { localAddress: o.localAddress } : {}) });
    let buf = Buffer.alloc(0), done = false;
    const fin = (r) => { if (!done) { done = true; resolve(r); } };
    sock.on('connect', () => {
      const h = [`GET ${o.path} HTTP/1.1`, `Host: ${o.host || '127.0.0.1:' + o.port}`, 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Key: ${key}`, 'Sec-WebSocket-Version: 13'];
      if (o.origin !== null) h.push(`Origin: ${o.origin || 'http://127.0.0.1:' + o.port}`);
      for (const [k, v] of Object.entries(o.headers || {})) h.push(`${k}: ${v}`);
      sock.write(h.join('\r\n') + '\r\n\r\n');
    });
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const end = buf.indexOf('\r\n\r\n');
      if (end >= 0 && !done) { const head = buf.subarray(0, end).toString(); fin({ status: parseInt(head.split(' ')[1], 10), head, sock, leftover: buf.subarray(end + 4), key }); }
    });
    sock.on('close', () => fin({ status: 0, dropped: true }));
    sock.on('error', () => fin({ status: 0, dropped: true }));
    setTimeout(() => fin({ status: 0, dropped: true, timeout: true }), 3000);
  });
}

class Phone {
  constructor(sock, key) { this.sock = sock; this.msgs = []; this.closed = null; this.buf = Buffer.alloc(0); this.listeners = []; this.me = null; this.state = null; this.welcome = null; this.bytes = 0; this.start = Date.now();
    sock.on('data', (d) => this.feed(d)); sock.on('close', () => { this.closed = this.closed || { code: 0 }; });
    sock.on('error', () => {}); this.autoPong = true; }
  feed(d) {
    this.bytes += d.length;
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      let len = b[1] & 0x7f, head = 2; if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); head = 4; }
      if (b.length < head + len) return;
      const op = b[0] & 15, data = b.subarray(head, head + len); this.buf = b.subarray(head + len);
      if (op === 8) { this.closed = { code: data.length >= 2 ? data.readUInt16BE(0) : 1005 }; continue; }
      if (op === 1) {
        let m; try { m = JSON.parse(data.toString()); } catch { continue; }
        if (m.t === 'ping' && this.autoPong) this.send({ t: 'pg', n: m.n });
        if (m.t === 'w') this.welcome = m; else if (m.t === 's') this.state = m; else if (m.t === 'me') this.me = m;
        this.msgs.push(m); if (this.msgs.length > 200) this.msgs.shift();
      }
    }
  }
  send(o) { if (!this.sock.destroyed) this.sock.write(maskedFrame(1, typeof o === 'string' ? o : JSON.stringify(o))); }
  raw(buf) { if (!this.sock.destroyed) this.sock.write(buf); }
  close() { try { this.sock.destroy(); } catch {} }
}

// connect + say hi; resolves { phone, status }. opts: port, code, name, token, localAddress, origin, host, path
async function join(o) {
  const r = await rawUpgrade({ port: o.port, path: o.path || `/${o.code}/ws`, host: o.host, origin: o.origin, localAddress: o.localAddress, headers: o.headers });
  if (r.status !== 101) return { phone: null, status: r.status, dropped: r.dropped };
  const ph = new Phone(r.sock, r.key);
  if (r.leftover.length) ph.feed(r.leftover);
  if (o.hi !== false) ph.send({ t: 'hi', n: o.name || 'P', ...(o.token ? { k: o.token } : {}) });
  return { phone: ph, status: 101 };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out waiting for: ' + what); await sleep(15); } }

// a guest's brain: call tickBrain(phone, rand) a few times a second
function brain(ph, rand = Math.random) {
  const s = ph.state; if (!s) return;
  if (s.ph === 'vis') {
    const r = rand();
    if (r < 0.5) { const x = rand(), y = rand(); ph.send({ t: 'p', x, y, s: 1 }); ph.send({ t: 'p', x: Math.min(1, x + 0.1), y, s: 0 }); ph.send({ t: 'p', x: Math.min(1, x + 0.1), y, s: 2 }); }
    else if (r < 0.65) ph.send({ t: 'f', x: rand(), y: rand(), dx: rand() * 2 - 1, dy: rand() * 2 - 1, v: rand() });
    else if (r < 0.75) ph.send({ t: 'c', on: 1 });
    else if (r < 0.9) ph.send({ t: 'c', on: 0 });
    if (s.vote && s.vote.open && rand() < 0.5) ph.send({ t: 'v', i: Math.floor(rand() * 6) });
  } else if (s.ph === 'game' && s.game) {
    const g = s.game;
    if (g.k === 'tug' && g.s === 'play') for (let i = 0; i < 3; i++) ph.send({ t: 'tap', i: 0 });
    else if (g.k === 'beat' && g.s === 'play') ph.send({ t: 'tap', i: 0 });
    else if (g.k === 'last' && g.s === 'call') ph.send({ t: 'tap', i: rand() < 0.8 ? g.target : Math.floor(rand() * 4) });
  }
}

module.exports = { rawUpgrade, join, Phone, brain, sleep, until, maskedFrame };
