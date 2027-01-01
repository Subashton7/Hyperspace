// JACK IN: a small WebSocket (RFC 6455) server side, because HYPERSPACE bundles no WebSocket library. It only does what
// phones need: the handshake, masked text frames up to a small size, ping / pong, close. No fragments, no extensions
// (so no compression), no binary, no 64-bit lengths. Anything else closes the connection.
'use strict';
const crypto = require('crypto');
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const acceptKey = (key) => crypto.createHash('sha1').update(key + GUID).digest('base64');
// a valid client key is 16 random bytes in base64: 24 characters ending in ==
const KEY_RE = /^[A-Za-z0-9+/]{22}==$/;

class WsError extends Error { constructor(code, msg) { super(msg); this.closeCode = code; } }

class Parser {
  constructor(maxPayload, maxFramesPerPush = 400) { this.max = maxPayload; this.maxFrames = maxFramesPerPush; this.buf = Buffer.alloc(0); }
  // bytes in -> [{ op, data }]; throws WsError (with the close code to answer with) on anything not allowed
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    for (;;) {
      const b = this.buf;
      if (b.length < 2) break;
      const op = b[0] & 0x0f, fin = b[0] & 0x80, rsv = b[0] & 0x70, masked = b[1] & 0x80;
      let len = b[1] & 0x7f, head = 2;
      if (rsv) throw new WsError(1002, 'reserved bits');
      if (!masked) throw new WsError(1002, 'unmasked');
      if (!fin || op === 0) throw new WsError(1003, 'fragments');
      if (op !== 1 && op !== 8 && op !== 9 && op !== 10) throw new WsError(1003, 'opcode');
      if (len === 127) throw new WsError(1009, 'too big');
      if (len === 126) { if (b.length < 4) break; len = b.readUInt16BE(2); head = 4; }
      if (op >= 8 && len > 125) throw new WsError(1002, 'control frame too long');
      if (len > this.max) throw new WsError(1009, 'too big');
      if (b.length < head + 4 + len) break;
      const mask = b.subarray(head, head + 4), data = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) data[i] = b[head + 4 + i] ^ mask[i & 3];
      out.push({ op, data });
      if (out.length > this.maxFrames) throw new WsError(1008, 'flood');
      this.buf = b.subarray(head + 4 + len);
    }
    if (this.buf.length > this.max + 14) throw new WsError(1009, 'too big');
    return out;
  }
}

function frame(op, payload) { // server -> client, never masked
  const p = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  if (p.length > 65535) throw new Error('frame too big');
  const head = p.length < 126 ? Buffer.from([0x80 | op, p.length]) : Buffer.from([0x80 | op, 126, p.length >> 8, p.length & 255]);
  return Buffer.concat([head, p]);
}
const text = (s) => frame(1, s);
const close = (code, why = '') => { const r = Buffer.from(String(why).slice(0, 60), 'utf8'); const b = Buffer.alloc(2 + r.length); b.writeUInt16BE(code); r.copy(b, 2); return frame(8, b); };

module.exports = { acceptKey, KEY_RE, Parser, WsError, frame, text, close };
