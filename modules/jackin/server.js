// JACK IN: the guest door. Its own http + WebSocket server, started only between START and STOP, bound to ONE chosen
// LAN address (never every adapter). Plain Node: it knows nothing about HYPERSPACE, Electron, its files, the Claude
// agent or its IPC; the only thing that ever leaves it is the clean frame handed to opts.onFrame (for the big screen),
// and the only things it accepts from a phone are the messages protocol.parse lets through, handed to the room.
//
// Locks, in the order a stranger meets them: the address must be on the adapter's own subnet and not banned / over its
// connection or request budget; the Host header must be exactly <ip>:<port>; the path must start with this session's
// random room code; Origin (if sent) must be our own, and is REQUIRED on the WebSocket; only a fixed in-memory list of
// files is ever served; every message is size-capped, rate-capped and schema-checked; idle phones are dropped.
// No cookies, no keys shared with the phone remote, no firewall changes.
'use strict';
const http = require('http');
const crypto = require('crypto');
const P = require('./protocol.js');
const W = require('./ws.js');

const LIM = {
  perAddrWs: 3,          // phones (WebSocket connections) per address
  perAddrSockets: 8,     // all open connections per address
  totalSockets: 120,
  pendingWs: 12,         // connected but not yet joined
  helloMs: 5000,         // time to send the first message
  idleMs: 40000,         // nothing heard at all
  pingMs: 2500,
  pingWaitMs: 7000,       // a slow phone gets this long to answer one ping before a new one replaces it
  rate: 60, burst: 100,  // messages per second, bucket size
  strikes: 25,           // messages dropped for rate before the phone is cut off
  reqPer10s: 60,         // http requests per address
  badCodes: 10,          // wrong codes of the right length before the address is shut out
  banMs: 60000,
  sendBacklog: 64 * 1024, // bytes queued in OUR memory for one phone before it is cut off
  unackedMax: 96 * 1024,  // bytes sent since the phone last PROVED it was reading (a ping answered); the OS socket buffer cannot hide a stuck phone
  pongMs: 15000,          // a joined phone must answer a ping at least this often
};
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'; // no 0/O, 1/I/L
const FILES = { 'phone.html': 'text/html; charset=utf-8', 'phone.js': 'text/javascript; charset=utf-8', 'phone.css': 'text/css; charset=utf-8', 'phone2.js': 'text/javascript; charset=utf-8' };

const makeCode = (len = 10) => { const b = crypto.randomBytes(len); let s = ''; for (let i = 0; i < len; i++) s += CODE_ALPHABET[b[i] % CODE_ALPHABET.length]; return s; };
const cleanAddr = (a) => String(a || '').replace(/^::ffff:/i, '');
const ip4 = (s) => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s); if (!m) return null; const p = m.slice(1).map(Number); return p.some((n) => n > 255) ? null : ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0; };
const privateV4 = (s) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(s);
const VIRTUAL_RE = /nordlynx|wireguard|^wg|proton|mullvad|vpn|tailscale|zerotier|virtual|vethernet|vmware|vbox|hyper-v|wsl|docker|loopback|bluetooth|tap-|tun/i;
const WIFI_RE = /^(wi-?fi|wlan|wlp|wireless)/i;

// Which adapters could host the room: private IPv4 only, never 169.254 or a VPN-looking one first. wifi = looks like Wi-Fi.
function adapters(ifaces) {
  const out = [];
  for (const [name, list] of Object.entries(ifaces || {})) {
    for (const a of list || []) {
      if (!a || a.internal || !(a.family === 'IPv4' || a.family === 4) || !privateV4(a.address) || !ip4(a.netmask || '')) continue;
      out.push({ name, ip: a.address, mask: a.netmask, wifi: WIFI_RE.test(name), virtual: VIRTUAL_RE.test(name) });
    }
  }
  out.sort((a, b) => (a.virtual - b.virtual) || (b.wifi - a.wifi));
  return out;
}

function create(opts) {
  const room = opts.room;
  const clock = opts.clock || Date.now;
  const log = opts.log || (() => {});
  const lim = { ...LIM, ...(opts.limits || {}) };
  const files = opts.files; // { 'phone.html': Buffer, ... } read once by the caller; nothing else is ever served
  let srv = null, tickT = null, phoneT = null, ip = '', mask = 0, hostPort = '', code = '', started = 0, hits = 0, joinedEver = 0;
  const socks = new Set(), conns = new Map(), perAddr = new Map(), reqs = new Map(), bad = new Map(), banned = new Map(), kickedAddr = new Set();
  let peakUnacked = 0, peakQueued = 0, sentRv = 0, rosterAt = 0, sweepAt = 0, sweeps = 0;

  const nowMs = () => clock();
  const addrOk = (a) => {
    if (opts.allowLoopback && /^127\./.test(a)) return true;
    const n = ip4(a); if (n === null) return false;
    return (n & mask) >>> 0 === (ip4(ip) & mask) >>> 0;
  };
  const isBanned = (a) => { const t = banned.get(a); if (!t) return kickedAddr.has(a); if (t < nowMs()) { banned.delete(a); return false; } return true; };
  const ban = (a) => { banned.set(a, nowMs() + lim.banMs); };
  const count = (m, a, d) => { const n = (m.get(a) || 0) + d; if (n > 0) m.set(a, n); else m.delete(a); return n; };

  // ---------- http ----------
  const csp = () => `default-src 'none'; script-src 'self'; style-src 'self'; connect-src ws://${hostPort}; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
  const headers = (type, len) => ({ 'Content-Type': type, 'Content-Length': len, 'Content-Security-Policy': csp(), 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin', Connection: 'close' });
  const notFound = (res) => { res.writeHead(404, headers('text/plain; charset=utf-8', 0)); res.end(); };

  // the one gate for both http and WebSocket: -> path pieces after the code, or null (already answered / cut off)
  function gate(req, sock) {
    const a = cleanAddr(req.socket.remoteAddress);
    if (isBanned(a)) { sock.destroy(); return null; }
    const w = nowMs(), r = reqs.get(a) || { t: w, n: 0 };
    if (w - r.t > 10000) { r.t = w; r.n = 0; }
    if (++r.n > lim.reqPer10s) { ban(a); sock.destroy(); return null; }
    reqs.set(a, r);
    if (String(req.headers.host || '').toLowerCase() !== hostPort) { sock.destroy(); return null; }
    const o = req.headers.origin;
    if (o !== undefined && o !== 'http://' + hostPort) { sock.destroy(); return null; }
    const url = String(req.url || '');
    if (url.length > 120 || url[0] !== '/') { sock.destroy(); return null; }
    const path = url.split('?')[0], seg = path.split('/');
    const given = seg[1] || '';
    let ok = false;
    const gb = Buffer.from(given), cb = Buffer.from(code);
    if (gb.length === cb.length) { ok = crypto.timingSafeEqual(gb, cb); if (!ok) { if (count(bad, a, 1) >= lim.badCodes) { ban(a); bad.delete(a); sock.destroy(); return null; } } }
    return ok ? { rest: seg.slice(2).join('/'), addr: a, hadSlash: path.length > code.length + 1 } : false;
  }

  function onRequest(req, res) {
    const g = gate(req, req.socket);
    if (g === null) return;
    if (!g || req.method !== 'GET') return notFound(res);
    if (!g.hadSlash) { res.writeHead(302, { Location: '/' + code + '/', 'Content-Length': 0, 'Cache-Control': 'no-store', Connection: 'close' }); return res.end(); }
    const name = g.rest === '' ? 'phone.html' : g.rest;
    if (!Object.prototype.hasOwnProperty.call(FILES, name) || !files[name]) return notFound(res);
    if (name === 'phone.html') hits++;
    res.writeHead(200, headers(FILES[name], files[name].length));
    res.end(files[name]);
  }

  // ---------- websocket ----------
  function onUpgrade(req, sock, head) {
    const g = gate(req, sock);
    if (g === null) return;
    const h = req.headers, key = h['sec-websocket-key'];
    if (!g || g.rest !== 'ws' || req.method !== 'GET' || h.origin !== 'http://' + hostPort || String(h.upgrade || '').toLowerCase() !== 'websocket' || !/(^|,\s*)upgrade(\s*,|$)/i.test(String(h.connection || '')) || h['sec-websocket-version'] !== '13' || typeof key !== 'string' || !W.KEY_RE.test(key)) { sock.destroy(); return; }
    let pending = 0, mine = 0; for (const c of conns.values()) { if (!c.gid) pending++; if (c.addr === g.addr) mine++; }
    if (mine >= lim.perAddrWs) { sock.destroy(); return; }
    if (pending >= lim.pendingWs) { let old = null; for (const c of conns.values()) if (!c.gid && (!old || c.t0 < old.t0)) old = c; if (old) shut(old, 1001, 'busy'); } // a waiting line that never says hello makes room for a real phone
    sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + W.acceptKey(key) + '\r\n\r\n');
    sock.setTimeout(0); sock.setNoDelay(true);
    const c = { sock, addr: g.addr, gid: 0, parser: new W.Parser(P.MAX_MSG), tokens: lim.burst, tokAt: nowMs(), strikes: 0, strikeAt: 0, lastIn: nowMs(), t0: nowMs(), pingN: 0, pingAt: 0, pingMark: 0, lastPong: nowMs(), sent: 0, acked: 0, lastMe: '', dead: false };
    conns.set(sock, c);
    sock.on('data', (d) => onData(c, d));
    sock.on('close', () => drop(c, false));
    sock.on('error', () => {});
    if (head && head.length) onData(c, head);
  }
  function send(c, buf) {
    if (c.dead) return;
    if (c.sock.writableLength > lim.sendBacklog || c.sent - c.acked > lim.unackedMax) { drop(c, true); return; }
    c.sent += buf.length; if (c.sent - c.acked > peakUnacked) peakUnacked = c.sent - c.acked; if (c.sock.writableLength > peakQueued) peakQueued = c.sock.writableLength;
    try { c.sock.write(buf); } catch { drop(c, true); }
  }
  function shut(c, code_, why) { // say why, let it go out, then cut the line
    if (c.dead) return;
    const sock = c.sock; try { sock.write(W.close(code_, why)); } catch {}
    drop(c, false); const t = setTimeout(() => { try { sock.destroy(); } catch {} }, 400); t.unref && t.unref();
  }
  function drop(c, hard) {
    if (c.dead) return;
    c.dead = true; conns.delete(c.sock);
    if (c.gid && !stillOn(c)) room.setOn(c.gid, false, nowMs());
    try { hard ? c.sock.destroy() : c.sock.end(); } catch {}
  }
  const stillOn = (c) => { for (const o of conns.values()) if (o.gid === c.gid && !o.dead) return true; return false; };
  function onData(c, chunk) {
    if (c.dead) return;
    let frames;
    try { frames = c.parser.push(chunk); } catch (e) { return shut(c, e.closeCode || 1002, ''); }
    const w = nowMs();
    for (const f of frames) {
      if (c.dead) return;
      c.lastIn = w;
      c.tokens = Math.min(lim.burst, c.tokens + ((w - c.tokAt) / 1000) * lim.rate); c.tokAt = w;
      if (f.op === 8) return shut(c, 1000, '');
      if (c.tokens < 1) { if (w - c.strikeAt > 3000) c.strikes = 0; c.strikeAt = w; if (++c.strikes > lim.strikes) return shut(c, 1008, 'too fast'); continue; }
      c.tokens -= 1;
      if (f.op === 9) { send(c, W.frame(10, f.data.subarray(0, 125))); continue; }
      if (f.op === 10) continue;
      const m = P.parse(f.data.toString('utf8'));
      if (!m) { if (!c.gid) return shut(c, 1008, 'bad'); continue; }
      if (!c.gid) { if (m.t !== 'hi') return shut(c, 1008, 'hi first'); join(c, m, w); continue; }
      if (m.t === 'hi') continue;
      if (m.t === 'pg') { if (m.n === c.pingN && c.pingAt) { room.pong(c.gid, w - c.pingAt); c.pingAt = 0; c.acked = c.pingMark; c.lastPong = w; } continue; }
      room.input(c.gid, m, w);
    }
  }
  function join(c, m, w) {
    const r = room.join(m.n, m.k, w, c.addr);
    if (r.err) { send(c, W.text(JSON.stringify({ t: 'err', c: r.err }))); return shut(c, 1008, r.err); }
    const g = r.g;
    for (const o of [...conns.values()]) if (o !== c && o.gid === g.id) { o.gid = 0; shut(o, 4000, 'joined from another tab'); } // (the old line goes quietly: it must not mark the guest away)
    c.gid = g.id;
    if (!r.resumed) joinedEver++;
    send(c, W.text(JSON.stringify({ t: 'w', id: g.id, token: g.token, name: g.name, hue: g.hue, glyph: g.glyph, scenes: P.SCENES, glyphs: P.GLYPHS, games: P.GAME_NAMES, resumed: r.resumed })));
    send(c, W.text(JSON.stringify(room.phoneView(w))));
    send(c, W.text(JSON.stringify(room.me(g))));
  }

  // ---------- the clock ----------
  function tick() {
    const w = nowMs();
    if (w - sweepAt > 15000) { sweepAt = w; if (++sweeps % 4 === 0) bad.clear(); for (const [a, r] of reqs) if (w - r.t > 10000) reqs.delete(a); for (const [a, t] of banned) if (t < w) banned.delete(a); }
    room.tick(w);
    const fr = room.frame(w);
    if (fr.rv !== sentRv || w - rosterAt > 2000) { fr.ro = room.roster(); sentRv = fr.rv; rosterAt = w; }
    try { opts.onFrame && opts.onFrame(fr); } catch (e) { log('frame sink: ' + e.message); }
    for (const [sock, c] of conns) {
      if (w - c.lastIn > lim.idleMs || (!c.gid && w - c.t0 > lim.helloMs)) { shut(c, 1001, 'idle'); continue; }
      if (c.gid && w - c.lastPong > lim.pongMs) { shut(c, 1001, 'not answering'); continue; }
      if (c.gid && w - (c.pingSent || 0) > lim.pingMs && (!c.pingAt || w - c.pingAt > lim.pingWaitMs)) { c.pingSent = w; c.pingN = (crypto.randomBytes(4).readUInt32BE(0) & 0x7fffffff) || 1; c.pingAt = w; send(c, W.text('{"t":"ping","n":' + c.pingN + '}')); c.pingMark = c.sent; }
    }
  }
  function phoneTick() {
    const w = nowMs();
    const s = W.text(JSON.stringify(room.phoneView(w)));
    for (const c of conns.values()) {
      if (!c.gid) continue;
      send(c, s);
      const g = room.byId(c.gid); if (!g) { shut(c, 4001, 'removed'); continue; }
      const me = JSON.stringify(room.me(g)); if (me !== c.lastMe) { c.lastMe = me; send(c, W.text(me)); }
    }
    // guests the room dropped (away too long, kicked) lose their line
    for (const c of [...conns.values()]) if (c.gid && !room.byId(c.gid)) shut(c, 4001, 'removed');
  }

  // ---------- start / stop ----------
  async function start(adapter, wantPort) {
    if (srv) throw new Error('already running');
    ip = adapter.ip; mask = ip4(adapter.mask) >>> 0; code = makeCode(); started = nowMs(); hits = 0; joinedEver = 0; sentRv = 0; kickedAddr.clear(); banned.clear();
    srv = http.createServer({ maxHeaderSize: 4096, keepAlive: false, requestTimeout: 5000, headersTimeout: 5000, connectionsCheckingInterval: 1000 }, onRequest); // (without the checking interval Node only looks every 30 s)
    srv.keepAliveTimeout = 1000; srv.maxRequestsPerSocket = 20;
    srv.on('upgrade', onUpgrade);
    srv.on('clientError', (e, s) => { try { s.destroy(); } catch {} });
    srv.on('connection', (s) => {
      const a = cleanAddr(s.remoteAddress);
      const n = count(perAddr, a, 1);
      if (!addrOk(a) || isBanned(a) || socks.size >= lim.totalSockets || n > lim.perAddrSockets) { count(perAddr, a, -1); s.destroy(); return; }
      socks.add(s); s.setTimeout(30000, () => s.destroy());
      s.on('close', () => { socks.delete(s); count(perAddr, a, -1); });
      s.on('error', () => {});
    });
    const ports = wantPort === undefined ? [47900, 47901, 47902, 47903, 47904, 47905, 47906, 47907, 47908, 47909, 0] : [wantPort];
    let bound = false, lastErr = null;
    for (const p of ports) {
      try { await new Promise((ok, no) => { const onE = (e) => { srv.removeListener('listening', onL); no(e); }; const onL = () => { srv.removeListener('error', onE); ok(); }; srv.once('error', onE); srv.once('listening', onL); srv.listen({ host: ip, port: p, exclusive: true }); }); bound = true; break; } catch (e) { lastErr = e; }
    }
    if (!bound) { try { srv.close(); } catch {} srv = null; throw lastErr || new Error('no port'); }
    srv.on('error', (e) => log('server: ' + e.message));
    const port = srv.address().port;
    hostPort = `${ip}:${port}`;
    tickT = setInterval(tick, 33); phoneT = setInterval(phoneTick, opts.phoneMs || 200);
    return { ip, port, code, url: `http://${hostPort}/${code}` };
  }
  function stop() {
    clearInterval(tickT); clearInterval(phoneT); tickT = phoneT = null;
    for (const c of [...conns.values()]) { c.dead = true; const sk = c.sock; try { sk.end(W.close(1001, 'room closed')); } catch {} const t = setTimeout(() => { try { sk.destroy(); } catch {} }, 300); t.unref && t.unref(); }
    conns.clear();
    for (const s of socks) { try { s.destroy(); } catch {} }
    socks.clear(); perAddr.clear(); reqs.clear(); bad.clear(); banned.clear();
    if (srv) { try { srv.close(); } catch {} srv = null; }
    ip = hostPort = code = '';
  }
  function kick(id) { // ban the device (its address), cut every line from it (joined, away or half-open), drop all its seats
    const g = room.byId(id), live = [...conns.values()].find((c) => c.gid === id), addr = live ? live.addr : g && g.addr; // the address it is on now
    if (addr) kickedAddr.add(addr);
    for (const c of [...conns.values()]) if (c.gid === id || (addr && c.addr === addr)) { c.gid = 0; shut(c, 4002, 'kicked'); }
    if (addr) for (const sk of socks) if (cleanAddr(sk.remoteAddress) === addr) { try { sk.destroy(); } catch {} }
    return room.kick(id);
  }
  const info = () => ({ peakUnacked, peakQueued, running: !!srv, ip, port: srv ? srv.address().port : 0, code, hits, joinedEver, startedAt: started, sockets: socks.size, phones: [...conns.values()].filter((c) => c.gid).length });
  return { start, stop, kick, info, LIM: lim };
}

module.exports = { create, adapters, makeCode, LIM, CODE_ALPHABET, FILES };
