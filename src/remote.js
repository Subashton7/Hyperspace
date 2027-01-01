// Phone link: serves the same UI over the LAN and exposes the app API behind a pairing key.
// The key travels in the URL fragment (never sent to the server by the browser) and then as a header.
// Two doors: http://<ip>:7777 (what the QR code opens, no setup) and https://hyperspace.local:7778, the secure
// one an iPhone needs to keep HYPERSPACE on its home screen and run it offline. The name hyperspace.local is
// announced on the Wi-Fi by this server itself (mDNS), so it stays the same when the laptop's address changes.
const http = require('http');
const https = require('https');
const net = require('net');
const tlsLib = require('tls');
const { Duplex } = require('stream');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.aif': 'audio/aiff', '.aiff': 'audio/aiff',
};

// ---- SAVE TO FILES: real copies of tracks for the phone's Files app, packed as a plain (stored) .zip ----
// A plain zip tops out at 4 GB and 65535 files, so bigger lists come back in parts.
const ZIP_PART = 3.5 * 1024 ** 3, ZIP_FILES = 60000;
const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const dosTime = (d) => ({
  time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
  date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
});
async function crcOf(file, size) {
  let c = 0;
  for await (const chunk of fs.createReadStream(file, { start: 0, end: size - 1, highWaterMark: 1 << 20 })) c = zlib.crc32(chunk, c);
  return c >>> 0;
}
const zipSize = (entries) => entries.reduce((s, e) => s + 76 + 2 * Buffer.byteLength(e.name) + e.size, 22);
async function sendZip(res, entries, filename) {
  res.writeHead(200, {
    'Content-Type': 'application/zip', 'Content-Length': String(zipSize(entries)), 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
  });
  const put = (buf) => new Promise((ok) => { if (res.destroyed || res.write(buf)) return ok(); res.once('drain', ok); res.once('close', ok); });
  const central = [];
  let off = 0;
  for (const e of entries) {
    if (res.destroyed) return;
    const name = Buffer.from(e.name), crc = await crcOf(e.file, e.size), { time, date } = dosTime(e.mtime);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); // version 2.0, UTF-8 names
    h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(e.size, 18); h.writeUInt32LE(e.size, 22); h.writeUInt16LE(name.length, 26);
    await put(Buffer.concat([h, name]));
    await pipeline(fs.createReadStream(e.file, { start: 0, end: e.size - 1 }), res, { end: false });
    central.push({ name, crc, time, date, size: e.size, off });
    off += 30 + name.length + e.size;
  }
  const dir = Buffer.concat(central.map((c) => {
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(20, 6); h.writeUInt16LE(0x0800, 8);
    h.writeUInt16LE(c.time, 12); h.writeUInt16LE(c.date, 14); h.writeUInt32LE(c.crc, 16);
    h.writeUInt32LE(c.size, 20); h.writeUInt32LE(c.size, 24); h.writeUInt16LE(c.name.length, 28); h.writeUInt32LE(c.off, 42);
    return Buffer.concat([h, c.name]);
  }));
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(off, 16);
  await put(Buffer.concat([dir, end]));
  res.end();
}

function lanAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (/vethernet|virtualbox|vmware|loopback|wsl|hyper-v|tailscale/i.test(name)) continue; // (Tailscale: see below)
    // 169.254.x is Windows' "no network here" fallback: a phone can never reach it
    for (const a of addrs || []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push({ name, address: a.address });
  }
  return out.sort((a, b) => (/wi-?fi|wlan/i.test(b.name) ? 1 : 0) - (/wi-?fi|wlan/i.test(a.name) ? 1 : 0));
}

// AWAY FROM HOME: Tailscale is a free app that joins your own devices into one private network, encrypted end to
// end, so the phone can reach the laptop on mobile data or another Wi-Fi without anything being opened to the
// internet. Its adapter gets an address in 100.64.0.0/10. Only the adapter named Tailscale counts: phone companies
// use the same 100.x range for their shared networks, and those must never get in.
const isTailnetIp = (ip) => { const m = /^100\.(\d+)\.\d+\.\d+$/.exec(ip); return !!m && +m[1] >= 64 && +m[1] <= 127; };
function tailscaleAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    if (!/tailscale/i.test(name)) continue;
    for (const a of addrs || []) if (a.family === 'IPv4' && !a.internal && isTailnetIp(a.address)) out.push({ name, address: a.address });
  }
  return out;
}

// ---- who may talk to the phone link ----
// Only devices on the same local network: loopback, private IPv4 ranges, IPv6 link-local / unique-local.
const LOCAL = [/^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./, /^::1$/, /^fe[89ab][0-9a-f]:/i, /^f[cd][0-9a-f]{2}:/i];
const peer = (req) => String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
const isLocal = (ip) => LOCAL.some((r) => r.test(ip));
const isLoopback = (ip) => ip === '::1' || ip.startsWith('127.');
const here = (req) => String(req.socket.localAddress || '').replace(/^::ffff:/, '');
// a Tailscale device: a 100.x sender that came in through this laptop's own Tailscale adapter (both ends checked)
const viaTailnet = (req) => isTailnetIp(peer(req)) && tailscaleAddresses().some((a) => a.address === here(req));
// wrong pairing keys: 10 within 10 minutes locks that address out for 15 minutes
const FAIL_MAX = 10, FAIL_WINDOW = 10 * 60e3, LOCKOUT = 15 * 60e3;

class Remote {
  constructor({ root, api, media, onDevice, trustFile, files, loginFile }) {
    this.root = root;
    this.loginFile = loginFile || null; // PHONE PASSWORD: a salted scrypt hash only (see the block below the class)
    this.loginFails = new Map(); // ip -> { n, first, until } for wrong phone passwords (its own count: never locks out a working token)
    this.loginAll = { n: 0, first: 0, until: 0 }; // wrong passwords from every address together
    this.loginRun = Promise.resolve(); // one password check at a time
    this.files = files || null; // FILES tab: src/phone-files.js (resolve / upload / contentType), set by main.js
    this.manage = null; // FILES file management: src/phone-manage.js (the /files/text save door), set by main.js
    this.fileTickets = new Map(); // FILES: ticket -> { root, rel, until }: one file's address, so the pairing key never sits in a URL
    this.trustFile = trustFile || null; // TRUSTED PHONES: one long-lived token per phone (see the block below the class)
    this.api = api;
    this.media = media || (() => null); // (kind, id) → a file on disk (CRATE tracks and covers)
    this.onDevice = onDevice || (() => {}); // (ip, userAgent): a paired device this server hasn't seen yet
    this.clients = new Set();
    this.fails = new Map(); // ip → { n, first, until }
    this.seen = new Set();
    this.zips = new Map(); // SAVE TO FILES tickets: token → the files of one .zip
    this.ops = new Map(); // phone outbox changes already done: id → their answer (see /api/call)
    this.server = null;
    this.key = null;
    this.port = 7777;
  }

  get running() { return !!this.server; }

  // tls: { pfx, passphrase, port, dir } for the secure door (optional)
  async start(port, key, host = '0.0.0.0', tls = null) {
    this.stop();
    const gen = this.gen = (this.gen || 0) + 1; // (a newer start while this one waits wins; this one gives up)
    this.port = port;
    this.key = key;
    this.tls = tls;
    this.tailCtx = null; this.tailHost = null; // (set again below when the anywhere certificate is in)
    const handler = (secure) => (req, res) => this.handle(req, res, secure).catch((e) => { if (!res.headersSent) this.json(res, 500, { ok: false, error: e.message }); else res.destroy(); });
    const listen = (srv, p) => new Promise((resolve) => {
      srv.once('error', (e) => resolve({ ok: false, error: e.message }));
      srv.listen(p, host, () => resolve({ ok: true }));
    });
    // The plain door also answers encrypted requests. Phone browsers such as Chrome and Brave quietly turn
    // http:// into https:// for addresses outside the home network (Tailscale's 100.x ones), which used to end
    // in "can't provide a secure connection". The first byte tells them apart (22 starts every TLS hello), and an
    // encrypted request is handed to the secure door's server, so it gets exactly the same rules as port 7778.
    const plain = http.createServer(handler(false));
    plain.on('upgrade', (req, sock, head) => this.onUpgrade(req, sock, head, false)); // PHONE MOUSE (see the block at the end)
    this.server = net.createServer((sock) => {
      sock.on('error', () => {});
      sock.setTimeout(20000, () => sock.destroy()); // (connected but silent: let it go)
      sock.once('data', (buf) => {
        sock.pause();
        if (buf[0] === 0x16 && this.secure) { sock.setTimeout(0); return this.upgrade(sock, buf); }
        // (plain requests are short; a connection idle for a minute is let go, as a listening server would)
        sock.setTimeout(60000, () => sock.destroy());
        sock.unshift(buf);
        plain.emit('connection', sock);
        sock.resume();
      });
    });
    this.server.maxConnections = 200;
    // the live feed pings every 15 s: the phone can tell a quiet laptop from a dead connection (and a
    // quiet feed on the plain door is never cut by its 60 s idle rule). A phone that's gone is dropped.
    this.beat = setInterval(() => {
      for (const c of this.clients) { try { c.res.write(': ping\n\n'); } catch { this.clients.delete(c); } }
    }, 15000);
    this.beat.unref?.();
    this.server.on('close', () => plain.close());
    const r = await listen(this.server, port);
    if (gen !== this.gen) return { ok: false, error: 'restarted' };
    if (!r.ok) { this.server = null; return r; }
    if (tls?.pfx || (tls?.tail?.cert && tls?.tail?.key)) {
      try {
        // ANYWHERE ADDRESS (main.js tailCert): asked for by its Tailscale name, the door shows Tailscale's real
        // certificate (phones trust it as is); asked any other way, the home certificate as before
        this.tailCtx = null; this.tailHost = null;
        if (tls.tail?.cert && tls.tail?.key) {
          try { this.tailCtx = tlsLib.createSecureContext({ cert: tls.tail.cert, key: tls.tail.key, minVersion: 'TLSv1.2' }); this.tailHost = String(tls.tail.host).toLowerCase(); } catch { this.tailCtx = null; }
        }
        // (no home certificate, e.g. it couldn't be made: the door still opens with Tailscale's alone, so the
        // anywhere address works anyway)
        if (!tls.pfx && !this.tailCtx) throw new Error('no certificate');
        this.tlsCtx = tls.pfx ? tlsLib.createSecureContext({ pfx: tls.pfx, passphrase: tls.passphrase, minVersion: 'TLSv1.2' }) : this.tailCtx;
        this.sni = (name, cb) => cb(null, this.tailCtx && String(name || '').toLowerCase() === this.tailHost ? this.tailCtx : this.tlsCtx);
        const base = tls.pfx ? { pfx: tls.pfx, passphrase: tls.passphrase } : { cert: tls.tail.cert, key: tls.tail.key };
        this.secure = https.createServer({ ...base, minVersion: 'TLSv1.2', SNICallback: this.sni }, handler(true));
        this.secure.on('upgrade', (req, sock, head) => this.onUpgrade(req, sock, head, true));
        const s = await listen(this.secure, tls.port);
        if (gen !== this.gen) return { ok: false, error: 'restarted' };
        if (!s.ok) { this.secure = null; r.secureError = s.error; }
      } catch (e) { this.secure = null; r.secureError = e.message; }
      if (this.secure) this.announce();
    }
    return r;
  }

  // an encrypted request that arrived on the plain door: run the encryption here (Node's own TLS server reads the
  // connection directly and would miss the first bytes already read), keep the real sender's address on it for the
  // who-may-talk checks, then hand it to the secure door's server
  upgrade(sock, first) {
    if (!this.tlsCtx) { sock.destroy(); return; }
    const pipe = new Duplex({
      read() { sock.resume(); },
      write(chunk, enc, cb) { sock.write(chunk, cb); },
      final(cb) { sock.end(); cb(); },
      destroy(err, cb) { sock.destroy(); cb(err); },
    });
    pipe.on('error', () => sock.destroy());
    pipe.push(first);
    sock.on('data', (c) => { if (!pipe.push(c)) sock.pause(); });
    sock.on('end', () => pipe.push(null));
    sock.on('close', () => pipe.destroy());
    const t = new tlsLib.TLSSocket(pipe, { isServer: true, secureContext: this.tlsCtx, SNICallback: this.sni, server: this.secure });
    for (const k of ['remoteAddress', 'remotePort', 'remoteFamily', 'localAddress', 'localPort']) Object.defineProperty(t, k, { value: sock[k] });
    t.on('error', () => sock.destroy());
    t.setTimeout(20000, () => t.destroy()); // (a handshake that never finishes)
    t.once('secure', () => { t.setTimeout(0); if (this.secure) this.secure.emit('secureConnection', t); else t.destroy(); });
  }

  // after a sleep or a Wi-Fi rejoin the old "who is hyperspace.local?" listener can stop hearing the Wi-Fi
  // (Windows drops it from the network): start a fresh one
  reannounce() {
    if (!this.secure) return;
    if (this.mdns) { try { this.mdns.destroy(); } catch {} this.mdns = null; }
    this.announce();
  }

  stop() {
    clearInterval(this.beat); this.beat = null;
    this.screen?.closeAll(4006, 'the phone link stopped'); // PHONE SCREEN: the same
    this.mouse?.closeAll(4006, 'the phone link stopped'); // PHONE MOUSE: a live mouse session never outlives the link
    for (const c of this.clients) c.res.end();
    this.clients.clear();
    if (this.server) { this.server.close(); this.server = null; }
    if (this.secure) { this.secure.close(); this.secure = null; }
    if (this.mdns) { try { this.mdns.destroy(); } catch {} this.mdns = null; }
  }

  // answer "who is hyperspace.local?" on the Wi-Fi with this laptop's address(es)
  announce() {
    try {
      this.mdns = require('multicast-dns')({ reuseAddr: true });
      this.mdns.on('error', () => {});
      this.mdns.on('query', (q) => {
        const want = (q.questions || []).some((x) => String(x.name).toLowerCase() === Remote.HOST && (x.type === 'A' || x.type === 'ANY'));
        if (!want) return;
        const answers = lanAddresses().map((a) => ({ name: Remote.HOST, type: 'A', ttl: 120, flush: true, data: a.address }));
        if (answers.length) this.mdns.respond({ answers });
      });
    } catch { this.mdns = null; }
  }

  authed(req, fromQuery = false) {
    // <audio> and <img> can't send headers, so music and covers carry the key in the query instead
    const k = String((fromQuery ? new URL(req.url, 'http://x').searchParams.get('k') : req.headers['x-hs-key']) || '');
    const ip = peer(req), now = Date.now();
    const f = this.fails.get(ip);
    if (f?.until > now) return false; // locked out: even the right key waits
    const ok = (!!this.key && k.length === this.key.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(this.key))) || this.phoneByToken(k, ip);
    if (!ok) {
      const g = f && now - f.first < FAIL_WINDOW ? f : { n: 0, first: now, until: 0 };
      if (++g.n >= FAIL_MAX) g.until = now + LOCKOUT;
      this.fails.set(ip, g);
      return false;
    }
    if (!this.seen.has(ip)) { this.seen.add(ip); this.onDevice(ip, String(req.headers['user-agent'] || '')); }
    return true;
  }
  lockedOut(req) { return this.fails.get(peer(req))?.until > Date.now(); }

  json(res, code, obj) {
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  }

  async handle(req, res, secure) {
    const url = new URL(req.url, 'http://x');
    const ip = peer(req);
    // nothing outside this Wi-Fi (or your own Tailscale devices) gets an answer, even if a router forwards the port
    if (!isLocal(ip) && !viaTailnet(req)) { req.socket.destroy(); return; }
    // and anything that came in through the Tailscale adapter must be a Tailscale device (not a forwarded LAN address)
    if (!isTailnetIp(ip) && tailscaleAddresses().some((a) => a.address === here(req))) { req.socket.destroy(); return; }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    // OTHER LAPTOPS: the phone app (served by the laptop it was installed from) may also talk to this laptop, but only
    // from a page on one of your own Tailscale devices; the key/token in the header is still what lets it in.
    // (before the lockout, so a locked-out phone can read why instead of seeing a dead connection)
    const origin = String(req.headers.origin || '');
    if (origin && (secure || isLoopback(ip) || viaTailnet(req)) && this.otherLaptopOrigin(origin, req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-HS-Key, X-HS-Code');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, X-HS-Name');
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    }
    if (this.lockedOut(req)) return this.json(res, 429, { ok: false, error: 'too many wrong pairing keys: try again in 15 minutes' });
    // Encrypted only: the plain door (what a brand-new phone's QR code opens) hands out the certificate, the
    // setup guide and the app's files, nothing private. The pairing key, music and controls only travel
    // over the encrypted door, so nobody else on the Wi-Fi can read them.
    // Over Tailscale the plain door is private too: Tailscale encrypts everything between your own devices with
    // keys only they hold (viaTailnet checks it really came that way), so no certificate is needed there. That's
    // what lets Brave on an iPhone work: it ignores certificates you install yourself.
    const tailnet = !secure && viaTailnet(req);
    if (!secure) res.setHeader('Set-Cookie', `hs-tailnet=${tailnet ? 1 : 0}; Path=/; Max-Age=31536000; SameSite=Strict`); // (tells the page; the check is here)
    if (!secure && !isLoopback(ip) && !tailnet && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/') || url.pathname.startsWith('/files/') || url.pathname.startsWith('/send/') || url.searchParams.has('k'))) {
      return this.json(res, 403, { ok: false, error: 'encrypted connection required' });
    }
    // ADD THIS LAPTOP TO A PHONE: the short code shown in PHONE LINK swaps for this laptop's own long-lived token.
    // One use, 10 minutes; wrong codes count toward the same lockout as wrong keys
    if (url.pathname === '/api/pair-code' && req.method === 'POST') {
      const c = String(req.headers['x-hs-code'] || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const pc = this.pairCodeNow, live = !!pc && pc.until > Date.now(), ok = live && c.length === pc.code.length && crypto.timingSafeEqual(Buffer.from(c), Buffer.from(pc.code));
      if (!ok) {
        const now = Date.now(), f = this.fails.get(ip), g = f && now - f.first < FAIL_WINDOW ? f : { n: 0, first: now, until: 0 };
        if (++g.n >= FAIL_MAX) g.until = now + LOCKOUT;
        this.fails.set(ip, g);
        return this.json(res, 401, { ok: false, error: live ? 'that code is wrong: check it against the laptop' : 'that code has run out (each works once, for 10 minutes): tap NEW CODE on the laptop' });
      }
      this.pairCodeNow = null;
      try { return this.json(res, 200, { ok: true, laptop: os.hostname(), ...this.trustPhone(ip, String(req.headers['user-agent'] || '')) }); }
      catch (e) { return this.json(res, 200, { ok: false, error: e.message }); }
    }
    // SEND TO PHONE: one waiting file (fetched with the key in the header, so it never sits in an address)
    const sm = url.pathname.match(/^\/send\/([0-9a-f]{24})$/);
    if (sm && req.method === 'GET') {
      if (!this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad pairing key' });
      const f = this.send?.file(sm[1]);
      if (!f) return this.json(res, 404, { ok: false, error: 'that file is gone from the laptop' });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': f.size, 'Cache-Control': 'no-store',
        'X-HS-Name': encodeURIComponent(f.name), 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` });
      const s = fs.createReadStream(f.path);
      s.on('error', () => res.destroy());
      req.on('close', () => s.destroy());
      return s.pipe(res);
    }
    if (url.pathname === '/') { res.writeHead(302, { Location: '/renderer/phone.html' }); return res.end(); }

    // the certificate the phone installs once (public: a certificate is not a secret, its key stays here)
    if (url.pathname === '/setup/hyperspace-ca.cer' && this.tls?.dir) {
      const f = path.join(this.tls.dir, 'hyperspace-ca.cer');
      if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': 'attachment; filename="HYPERSPACE.cer"', 'Cache-Control': 'no-store' });
      return fs.createReadStream(f).pipe(res);
    }
    // the home-screen app's description, carrying the pairing key when asked with it: on an iPhone the
    // installed app gets its own storage, so it has to start already paired
    if (url.pathname === '/renderer/manifest.webmanifest' && url.searchParams.get('k')) {
      if (!this.authed(req, true)) { res.writeHead(401); return res.end(); }
      const m = JSON.parse(fs.readFileSync(path.join(this.root, 'renderer', 'manifest.webmanifest'), 'utf8'));
      m.start_url = `/renderer/phone.html?mode=phone#k=${encodeURIComponent(url.searchParams.get('k'))}`; // the asker's own key (a trusted phone's token)
      res.writeHead(200, { 'Content-Type': TYPES['.webmanifest'], 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(m));
    }
    // where to find the secure door (the phone asks before offering MOBILE MODE)
    // (open to other addresses: the setup guide on the plain door asks the secure door whether the phone can reach it)
    if (url.pathname === '/setup/info') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      // (asked over Tailscale, the laptop's Tailscale address comes first: hyperspace.local can't be found from away)
      const ips = [...(viaTailnet(req) ? [here(req)] : []), ...lanAddresses().map((a) => a.address)];
      // (tail: where the Tailscale door is, so a phone stuck on the home address can switch over)
      const ts = tailscaleAddresses()[0];
      // (secure: the anywhere address, Tailscale's real certificate on the encrypted door)
      const tail = ts ? (this.secure && this.tailCtx ? { host: this.tailHost, port: this.tls.port, secure: true } : { host: this.tailName || ts.address, port: this.port }) : null;
      return this.json(res, 200, { secure: !!this.secure, port: this.tls?.port || null, host: Remote.HOST, ips, tail });
    }

    // CRATE on the phone: /media/track/<id>?k=… streams the file (with seeking), /media/art/<id>?k=… its cover
    const mm = url.pathname.match(/^\/media\/(track|art)\/([^/]+)$/);
    if (mm) {
      if (!this.authed(req, true)) { res.writeHead(401); return res.end(); }
      const file = this.media(mm[1], decodeURIComponent(mm[2]));
      if (!file || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
      const size = fs.statSync(file).size, type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
      const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      let start = 0, end = size - 1;
      if (r) { if (r[1]) { start = +r[1]; if (r[2]) end = Math.min(+r[2], end); } else if (r[2]) start = Math.max(0, size - +r[2]); }
      const head = { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes', 'Cache-Control': mm[1] === 'art' ? 'max-age=86400' : 'no-cache' };
      if (r) head['Content-Range'] = `bytes ${start}-${end}/${size}`;
      // ?dl=1: SAVE TO FILES for one track, the file itself under its own name
      if (url.searchParams.get('dl')) head['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`;
      res.writeHead(r ? 206 : 200, head);
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }

    // FILES: /files/raw/<folder>/<path…>?k=… streams one file from the chosen laptop folders (with seeking). Only
    // pictures, audio, video, PDFs and plain text open in the browser; anything else (web pages, SVG, scripts…)
    // comes down as a download, and text/downloads are sandboxed, so nothing in a folder can run inside this page
    // The address carries a ticket for that one file (from /files/ticket), never the pairing key: these addresses end up
    // in the browser's history, downloads list and share sheet
    if (url.pathname === '/files/ticket' && req.method === 'POST' && this.files) {
      if (!this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad pairing key' });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 1e5) throw new Error('too large'); }
      const { root, rel } = JSON.parse(body || '{}');
      try { this.files.resolve(String(root), String(rel)); } catch (e) { return this.json(res, 200, { ok: false, error: e.message }); }
      const now = Date.now();
      for (const [t, v] of this.fileTickets) if (v.until < now) this.fileTickets.delete(t);
      while (this.fileTickets.size >= 500) this.fileTickets.delete(this.fileTickets.keys().next().value);
      const t = crypto.randomBytes(16).toString('hex');
      this.fileTickets.set(t, { root: String(root), rel: String(rel), until: now + 6 * 3600e3 }); // (long enough to play a whole mix)
      return this.json(res, 200, { ok: true, t });
    }
    const fr = url.pathname.match(/^\/files\/raw\/([0-9a-f]{32})\/[^/]+$/);
    if (fr && this.files && (req.method === 'GET' || req.method === 'HEAD')) {
      const tk = this.fileTickets.get(fr[1]);
      if (!tk || tk.until < Date.now()) { res.writeHead(404); return res.end('this link has expired: open the file again in FILES'); }
      let file;
      try { file = this.files.resolve(tk.root, tk.rel); } catch { res.writeHead(404); return res.end(); }
      let st; try { st = fs.statSync(file); } catch { res.writeHead(404); return res.end(); }
      if (!st.isFile()) { res.writeHead(404); return res.end(); }
      const { type, inline } = this.files.contentType(file);
      const size = st.size, r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      let start = 0, end = size - 1;
      if (r) { if (r[1]) { start = +r[1]; if (r[2]) end = Math.min(+r[2], end); } else if (r[2]) start = Math.max(0, size - +r[2]); }
      if (size && (start > end || start >= size)) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
      const dl = url.searchParams.get('dl') || !inline;
      const head = { 'Content-Type': type, 'Content-Length': String(size ? end - start + 1 : 0), 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store',
        'Content-Disposition': `${dl ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(path.basename(file)).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}` };
      // (PDFs are left unsandboxed on purpose: some browsers' PDF viewers break under sandbox, and none run a PDF's
      // scripts inside this page)
      if (dl || type.startsWith('text/')) head['Content-Security-Policy'] = "sandbox; default-src 'none'";
      if (r && size) head['Content-Range'] = `bytes ${start}-${end}/${size}`;
      res.writeHead(r && size ? 206 : 200, head);
      if (req.method === 'HEAD' || !size) return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    // FILES: UPLOAD from the phone into one of those folders (key in the header; a new file, never over one)
    if (url.pathname === '/files/upload' && req.method === 'POST' && this.files) {
      if (!this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad pairing key' });
      req.setTimeout(60e3, () => req.destroy()); // (a stalled upload lets go of the file after a minute)
      try { return this.json(res, 200, await this.files.upload(url.searchParams.get('root'), url.searchParams.get('rel') || '', url.searchParams.get('name'), req, undefined, +req.headers['content-length'] || 0)); }
      catch (e) { return this.json(res, 200, { ok: false, error: e.message }); }
    }
    // FILES EDIT: save a plain text file from the phone's editor (src/phone-manage.js textSave). Its own door because the
    // text can be up to 1 MB; same key; the file's size and date from when it was opened come with it, so a file changed
    // on the laptop meanwhile is never written over. op: a one-time id, so a retried save never makes a second copy
    if (url.pathname === '/files/text' && req.method === 'POST' && this.manage) {
      if (!this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad pairing key' });
      req.setTimeout(60e3, () => req.destroy());
      const max = this.manage.TEXT_MAX + 64 * 1024, parts = []; let len = 0;
      for await (const chunk of req) {
        len += chunk.length;
        if (len > max) { res.setHeader('Connection', 'close'); return this.json(res, 413, { ok: false, error: 'too big to save from the phone (the most is 1 MB)' }); }
        parts.push(chunk);
      }
      const q = url.searchParams;
      try {
        return this.json(res, 200, { ok: true, data: await this.manage.textSave({ root: String(q.get('root') || ''), rel: String(q.get('rel') || '') }, Buffer.concat(parts).toString('utf8'),
          { size: +q.get('size'), mtime: +q.get('mtime') }, q.get('op') ? `${String(req.headers['x-hs-key'] || '').slice(0, 12)}:${q.get('op')}` : null) });
      } catch (e) { return this.json(res, 200, { ok: false, error: e.message }); }
    }
    // PHOTO BACKUP: one photo or video into Pictures / iPhone Backup / <month>, each only once. Takes the pairing key
    // (the BACK UP PHOTOS button) or the backup-only key (X-HS-Photo, the iPhone Shortcut), which can do nothing else.
    // Name and date can come in headers (X-HS-Name / X-HS-Taken): easier to set in Shortcuts than a query.
    // ONE-TAP BACKUP (photoSince in src/phone-files.js): the Shortcut asks first which photos are new. Plain text, so Shortcuts turns it
    // into a date with "Get Dates from Input". Same two keys as the upload below; it answers nothing but a date.
    if (url.pathname === '/files/photo/since' && req.method === 'GET' && this.files?.photoSince) {
      const pk = req.headers['x-hs-photo'], viaKey = !!(pk && this.files.photoTokenOk(String(pk)));
      if (!viaKey && !this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad key' });
      if (viaKey) try { this.files.photoShortcutSeen?.(false); } catch {}
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(this.files.photoSince().text);
    }
    if (url.pathname === '/files/photo' && req.method === 'POST' && this.files?.uploadPhoto) {
      const pk = req.headers['x-hs-photo'];
      if (!(pk && this.files.photoTokenOk(String(pk))) && !this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad key' });
      req.setTimeout(60e3, () => req.destroy());
      const hv = (h) => { try { return decodeURIComponent(String(req.headers[h] || '')); } catch { return String(req.headers[h] || ''); } };
      try {
        const out = await this.files.uploadPhoto(url.searchParams.get('name') || hv('x-hs-name'), url.searchParams.get('taken') || hv('x-hs-taken'),
          req.headers['content-type'], req, +req.headers['content-length'] || 0);
        if (pk && out && out.ok && this.files.photoTokenOk(String(pk))) try { this.files.photoShortcutSeen?.(!out.dup); } catch {}
        return this.json(res, 200, out);
      } catch (e) {
        // (stopped before the whole photo arrived: answer, then let go of the connection instead of waiting it out)
        res.setHeader('Connection', 'close');
        res.on('finish', () => { if (!req.readableEnded) req.destroy(); });
        return this.json(res, 200, { ok: false, error: e.message });
      }
    }

    // SAVE TO FILES for a list: the phone posts the track ids (with the key) and gets download links back, one per
    // .zip part. The link's ticket is the permission, so the key never sits in a download address
    if (url.pathname === '/media/zip' && req.method === 'POST') {
      if (!this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad pairing key' });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 4e6) throw new Error('too large'); }
      const { ids, name } = JSON.parse(body || '{}');
      return this.json(res, 200, { ok: true, ...this.zipParts(Array.isArray(ids) ? ids : [], name) });
    }
    const zm = url.pathname.match(/^\/media\/zip\/([0-9a-f]{32})\/[^/]+$/);
    if (zm) {
      const z = this.zips.get(zm[1]);
      if (!z || z.until < Date.now()) { res.writeHead(404); return res.end('this download has expired: tap SAVE TO FILES again'); }
      return sendZip(res, z.files, `${z.folder}.zip`).catch(() => res.destroy());
    }

    // PHONE PASSWORD: a phone with no key (a new address, or the browser cleared it) logs in instead of scanning the QR
    // code again, and gets its own long-lived TRUSTED PHONES token. Same doors as every /api/ call (encrypted, or
    // Tailscale, or this laptop); its own lockout; the password itself is never kept, logged or sent back.
    if (url.pathname === '/api/login' && req.method === 'GET') return this.json(res, 200, { ok: true, set: this.loginSet() });
    if (url.pathname === '/api/login' && req.method === 'POST') {
      // (only the phone page itself: a custom header and JSON make a browser ask first, which this server never
      // allows, and a request that says it comes from another site is refused, so a web page can't guess for it)
      const origin = req.headers.origin;
      let sameSite = true;
      if (origin) { try { sameSite = new URL(origin).host === String(req.headers.host || ''); } catch { sameSite = false; } }
      // (and only under a name this laptop really has: a web page can point its own name at this address)
      if (!this.hostKnown(String(req.headers.host || '').toLowerCase())) return this.json(res, 403, { ok: false, error: 'refused: open the address that PHONE LINK shows on the laptop' });
      if (req.headers['x-hs-login'] !== '1' || !/^application\/json\b/i.test(String(req.headers['content-type'] || '')) || !sameSite) return this.json(res, 403, { ok: false, error: 'refused' });
      const wait = this.loginLocked(ip);
      if (wait) return this.json(res, 429, { ok: false, error: `too many wrong passwords: try again in ${Math.ceil(wait / 60e3)} min` });
      if (this.loginQueued >= 3) return this.json(res, 429, { ok: false, error: 'busy: try again in a moment' });
      if (!this.loginSet()) return this.json(res, 200, { ok: false, error: 'no phone password is set: set one in PHONE LINK on the laptop, or scan the QR code' });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 2000) { res.setHeader('Connection', 'close'); return this.json(res, 413, { ok: false, error: 'too large' }); } }
      let pw = '';
      try { pw = String(JSON.parse(body || '{}').password || ''); } catch {}
      body = '';
      // every try counts as wrong BEFORE the slow check runs (a right one takes it back), so a burst of guesses sent
      // at once can't all slip past the lockout while they wait their turn
      this.loginFailed(ip);
      const good = pw.length > 0 && pw.length <= 200 && await this.checkLogin(pw, ip);
      pw = '';
      if (good === 'locked') return this.json(res, 429, { ok: false, error: 'too many wrong passwords: try again in 15 min' });
      if (!good) return this.json(res, 401, { ok: false, error: 'wrong password' });
      this.loginFails.delete(ip); this.loginUndo();
      try { return this.json(res, 200, { ok: true, ...this.trustPhone(ip, String(req.headers['user-agent'] || ''), 'login') }); }
      catch (e) { return this.json(res, 200, { ok: false, error: e.message }); }
    }

    // MASTER LINK: a phone holding the pairing key swaps it for its own long-lived token (encrypted door only, like all /api/)
    if (url.pathname === '/api/pair-phone' && req.method === 'POST') {
      if (!this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad pairing key' });
      const k = String(req.headers['x-hs-key'] || '');
      const master = k.length === this.key.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(this.key));
      if (!master) return this.json(res, 200, { ok: true, already: true }); // already a trusted phone: no second token
      try { return this.json(res, 200, { ok: true, ...this.trustPhone(ip, String(req.headers['user-agent'] || '')) }); }
      catch (e) { return this.json(res, 200, { ok: false, error: e.message }); }
    }

    // RESTART / POWER OFF (src/laptop-power.js holds the rules): its own door and not one of the calls below, because those don't know
    // who asks and the pairing key opens them. Here only a trusted phone's own token counts, from a page this laptop served itself.
    if (url.pathname === '/api/power') return this.powerDoor(req, res, secure);

    if (url.pathname === '/api/call' && req.method === 'POST') {
      if (!this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad pairing key' });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 1e6) throw new Error('too large'); }
      const { name, args, op } = JSON.parse(body || '{}');
      // this.api is the phone's own allowlist (main.js); own properties only, so 'constructor' and friends don't count
      if (typeof name !== 'string' || !Object.hasOwn(this.api, name) || typeof this.api[name] !== 'function') return this.json(res, 404, { ok: false, error: 'no such call' });
      const run = async () => { try { return { ok: true, data: await this.api[name](...(Array.isArray(args) ? args : [])) }; } catch (e) { return { ok: false, error: e.message }; } };
      // a change from the phone's outbox carries a one-time id: if its answer got lost on the way and the phone sends
      // it again, it gets the same answer instead of a second page / line / to-do (the last 500, per phone)
      if (typeof op !== 'string' || !/^[\w.-]{6,80}$/.test(op)) return this.json(res, 200, await run());
      const k = `${String(req.headers['x-hs-key'] || '').slice(0, 12)}:${name}:${op}`;
      if (!this.ops.has(k)) {
        this.ops.set(k, run().then((r) => { if (!r.ok || r.data?.locked) this.ops.delete(k); return r; })); // (a refusal can be tried again)
        while (this.ops.size > 500) this.ops.delete(this.ops.keys().next().value);
      }
      return this.json(res, 200, await this.ops.get(k));
    }

    if (url.pathname === '/api/events') {
      if (!this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad pairing key' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(': hello\n\n');
      const client = { res, lastAudio: 0, who: sha(String(req.headers['x-hs-key'] || '')).toString('hex') };
      this.clients.add(client);
      req.on('close', () => this.clients.delete(client));
      return;
    }

    if (url.pathname.startsWith('/modules/')) return require('./phone-modules').serve(this.root, req, url.pathname, res); // (a module's page inside the phone app)

    // static files: only the renderer folder and the bundled fonts
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(this.root, rel));
    const allowed = [path.join(this.root, 'renderer'), path.join(this.root, 'node_modules', '@fontsource'), path.join(this.root, 'assets')];
    if (!allowed.some((dir) => file.startsWith(dir + path.sep)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  }

  // the tracks' files on disk, under their own names, in one folder per .zip (unzipping gives that folder)
  zipParts(ids, name) {
    const folder = safeName(name) || 'HYPERSPACE';
    const files = [], taken = new Set();
    let missing = 0;
    for (const id of ids) {
      const file = this.media('track', String(id));
      const st = file && fs.existsSync(file) ? fs.statSync(file) : null;
      if (!st || !st.size || st.size >= 0xffffffff) { missing++; continue; }
      const ext = path.extname(file), stem = safeName(path.basename(file, ext)) || 'track';
      let base = stem + ext;
      for (let n = 2; taken.has(base.toLowerCase()); n++) base = `${stem} (${n})${ext}`;
      taken.add(base.toLowerCase());
      files.push({ file, base, size: st.size, mtime: st.mtime });
    }
    const groups = [];
    let cur = [], sum = 0;
    for (const f of files) {
      if (cur.length && (sum + f.size > ZIP_PART || cur.length >= ZIP_FILES)) { groups.push(cur); cur = []; sum = 0; }
      cur.push(f); sum += f.size;
    }
    if (cur.length) groups.push(cur);
    const now = Date.now();
    for (const [t, z] of this.zips) if (z.until < now) this.zips.delete(t);
    const parts = groups.map((g, i) => {
      const label = groups.length > 1 ? `${folder} (${i + 1} of ${groups.length})` : folder;
      const entries = g.map((f) => ({ ...f, name: `${label}/${f.base}` }));
      const token = crypto.randomBytes(16).toString('hex');
      this.zips.set(token, { files: entries, folder: label, until: now + 3600e3 });
      return { url: `/media/zip/${token}/${encodeURIComponent(label)}.zip`, name: `${label}.zip`, count: g.length, size: zipSize(entries) };
    });
    return { parts, missing };
  }

  broadcast(ev, data) {
    if (!this.clients.size) return;
    const now = Date.now();
    const line = `event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of this.clients) {
      if (ev === 'audio') { if (now - c.lastAudio < 33) continue; c.lastAudio = now; } // 30 fps is plenty over Wi-Fi
      c.res.write(line);
    }
  }

  urls() {
    return lanAddresses().map((a) => ({ ...a, url: `http://${a.address}:${this.port}/renderer/phone.html#k=${this.key}` }));
  }
  // a page from another of your laptops, reached over Tailscale: its secure name in the same tailnet
  // (https://<name>.<tailnet>.ts.net[:port]) only
  otherLaptopOrigin(origin, req) {
    let u; try { u = new URL(origin); } catch { return false; }
    const h = u.hostname.toLowerCase();
    const suffix = this.tailHost && this.tailHost.includes('.') ? this.tailHost.slice(this.tailHost.indexOf('.')) : '';
    if (u.protocol === 'https:' && suffix && h.endsWith(suffix) && /^[a-z0-9-]+$/.test(h.slice(0, -suffix.length))) return true;
    return false; // (http pages are never let in: the phone only adds other laptops from the secure app)
  }
  // every name this laptop goes by, so a paired phone can tell it apart from a second laptop
  names() {
    return [...new Set([os.hostname(), this.tailHost, this.tailHost?.split('.')[0], this.tailName, Remote.HOST, ...tailscaleAddresses().map((a) => a.address)].filter(Boolean).map((x) => String(x).toLowerCase()))];
  }
  // ADD THIS LAPTOP TO A PHONE (PHONE LINK on the laptop): a fresh 8-character code, one use, 10 minutes
  pairCode() {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from(crypto.randomBytes(8), (b) => A[b % A.length]).join('');
    this.pairCodeNow = { code, until: Date.now() + 10 * 60e3 };
    const t = tailscaleAddresses()[0];
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, until: this.pairCodeNow.until,
      name: this.tailHost ? this.tailHost.split('.')[0] : (this.tailName || (t && t.address) || ''), secure: !!(this.secure && this.tailCtx), tailscale: !!t };
  }
  secureUrl() { return this.secure && this.tls?.pfx ? `https://${Remote.HOST}:${this.tls.port}/renderer/phone.html#k=${this.key}` : null; }
  // AWAY FROM HOME: the plain door at the laptop's Tailscale address, like the home QR code. Nothing private goes
  // over it: its page sends the phone on to the encrypted door at the same address, or walks a phone that has never
  // been set up through the one-time setup first. (null without Tailscale, or when the encrypted door isn't running)
  // It uses the laptop's short Tailscale name (MagicDNS, e.g. http://mylaptop:7777) when known: phone browsers
  // force https onto 100.x numbers, but leave short private names alone.
  awayUrl() {
    const t = tailscaleAddresses()[0];
    // the anywhere address when Tailscale's certificate is in: secure, so the phone app keeps itself and the notes
    if (t && this.secure && this.tailCtx) return `https://${this.tailHost}:${this.tls.port}/renderer/phone.html#k=${this.key}`;
    return t ? `http://${this.tailName || t.address}:${this.port}/renderer/phone.html#k=${this.key}` : null;
  }
}
Remote.HOST = 'hyperspace.local';

// ---- TRUSTED PHONES ("master link": pair once, never scan again) ----
// A phone that arrives with the pairing key gets its own random 256-bit token and forgets the key. The token works
// across restarts and new laptop addresses, but only through the same doors and checks as the key (local network,
// encrypted door, wrong-key lockout). The laptop keeps only a SHA-256 of each token in <userData>/trusted-phones.json,
// compares in constant time, and FORGET (or NEW PAIRING KEY) revokes it.
const PHONE_MAX = 12;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const phoneKind = (ua) => (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android phone' : /Windows/.test(ua) ? 'Windows PC' : /Mac/.test(ua) ? 'Mac' : 'device');
Object.assign(Remote.prototype, {
  phones() {
    if (this._phones) return this._phones;
    let l = [];
    try { l = JSON.parse(fs.readFileSync(this.trustFile, 'utf8')); } catch {}
    return (this._phones = (Array.isArray(l) ? l : []).filter((p) => p && /^[0-9a-f]{16}$/.test(p.id) && /^[0-9a-f]{64}$/.test(p.hash)));
  },
  savePhones() {
    if (!this.trustFile) return;
    try { fs.mkdirSync(path.dirname(this.trustFile), { recursive: true }); fs.writeFileSync(this.trustFile + '.tmp', JSON.stringify(this._phones, null, 1)); fs.renameSync(this.trustFile + '.tmp', this.trustFile); } catch {}
  },
  // a presented key → is it a trusted phone's token? (every entry is compared, so the time taken says nothing)
  phoneByToken(k, ip) {
    if (!this.trustFile || k.length !== 43) return false;
    const h = sha(k);
    let hit = null;
    for (const p of this.phones()) if (crypto.timingSafeEqual(h, Buffer.from(p.hash, 'hex'))) hit = p;
    if (!hit) return false;
    const now = Date.now();
    if (hit.ip !== ip || now - (hit.last || 0) > 10 * 60e3) { hit.ip = ip; hit.last = now; this.savePhones(); }
    return true;
  },
  trustPhone(ip, ua, via = 'key') {
    if (!this.trustFile) throw new Error('trusted phones are off');
    let list = this.phones();
    // (a phone whose browser keeps clearing its storage logs in again and again: the oldest password login makes room)
    // (and logins fill the list only up to 10: the last 2 places stay free for a phone paired by QR code)
    if (via === 'login' && list.length >= PHONE_MAX - 2) {
      const old = list.filter((x) => x.via === 'login').sort((a, b) => (a.last || 0) - (b.last || 0))[0];
      if (!old) throw new Error('no room for another phone: forget one in PHONE LINK on the laptop, or scan the QR code');
      list = this._phones = list.filter((x) => x !== old);
      this.dropClients(old.hash);
    }
    if (list.length >= PHONE_MAX) throw new Error(`already ${PHONE_MAX} trusted phones: forget one in PHONE LINK on the laptop`);
    const token = crypto.randomBytes(32).toString('base64url'); // 256 bits, 43 characters
    const kind = phoneKind(ua), now = Date.now();
    const p = { id: crypto.randomBytes(8).toString('hex'), name: `${kind} ${list.filter((x) => x.name.startsWith(kind)).length + 1}`, kind, hash: sha(token).toString('hex'), added: now, last: now, ip, via: via === 'login' ? 'login' : 'key' };
    list.push(p); this.savePhones();
    return { token, id: p.id, name: p.name };
  },
  trustedPhones() { return this.phones().map(({ id, name, kind, added, last, ip, via }) => ({ id, name, kind, added, last, ip, via: via || 'key' })); },
  // FORGET: the token stops working at once; an open live connection from that phone is closed too
  // (file and .zip links carry their own permission, not the phone's: they all end too; the phones that stay just ask again)
  forgetPhone(id) {
    this.fileTickets.clear(); this.zips.clear();
    const before = this.phones().length;
    this._phones = this.phones().filter((p) => p.id !== id);
    if (this._phones.length !== before) { this.savePhones(); this.dropClients(); }
    return this.trustedPhones();
  },
  forgetAllPhones() { this.fileTickets.clear(); this.zips.clear(); this._phones = []; this.savePhones(); this.dropClients(); return []; },
  // (hash: only that phone's live feed; none: every one)
  dropClients(hash) {
    this.screen?.revalidate();
    this.mouse?.revalidate(); // PHONE MOUSE: a phone that is no longer trusted loses its mouse session now
    this.power?.revalidate(); // (and its question to restart this laptop)
    for (const c of [...this.clients]) {
      if (hash && c.who !== hash) continue;
      try { c.res.end(); } catch {}
      this.clients.delete(c);
    }
  },
  // forget every phone that came in with the password (key-paired phones stay)
  forgetLoginPhones() {
    this.fileTickets.clear(); this.zips.clear();
    const gone = this.phones().filter((p) => p.via === 'login');
    if (!gone.length) return;
    this._phones = this.phones().filter((p) => p.via !== 'login');
    this.savePhones();
    for (const p of gone) this.dropClients(p.hash);
  },
});

// ---- PHONE PASSWORD (log in instead of scanning again) ----
// The user sets it once in PHONE LINK on the laptop. Only a salted scrypt hash is kept, in <userData>/phone-login.json
// (never in config.json, which other parts of the app read and send around). Checks run one at a time, compare in
// constant time, and wrong guesses lock out: 5 from one address within 15 minutes lock that address for 15 minutes,
// 60 from all addresses together within an hour lock every login for 15 minutes (the QR code still pairs then).
// A new password (or none) logs out every phone that came in with the old one. A token from a login is an ordinary
// TRUSTED PHONES entry: FORGET or NEW PAIRING KEY takes it back.
const SCRYPT = { N: 1 << 15, r: 8, p: 1 }, SCRYPT_MEM = 96 * 1024 * 1024, LOGIN_MIN = 10, LOGIN_MAX = 200;
const LOGIN_IP = { max: 5, window: 15 * 60e3, lock: 15 * 60e3 }, LOGIN_ALL = { max: 60, window: 3600e3, lock: 15 * 60e3 };
const scryptAsync = (pw, salt, o) => new Promise((ok, no) => crypto.scrypt(pw, salt, 32, { N: o.N, r: o.r, p: o.p, maxmem: SCRYPT_MEM }, (e, k) => (e ? no(e) : ok(k))));
Object.assign(Remote.prototype, {
  loginRecord() {
    if (!this.loginFile) return null;
    if (this._login !== undefined) return this._login;
    let j = null;
    try { j = JSON.parse(fs.readFileSync(this.loginFile, 'utf8')); } catch {}
    const ok = j && /^[0-9a-f]{32}$/.test(j.salt) && /^[0-9a-f]{64}$/.test(j.hash) && [j.N, j.r, j.p].every(Number.isInteger) && j.N >= 1 << 14 && j.N <= 1 << 17 && j.r >= 8 && j.r <= 16 && j.p >= 1 && j.p <= 4;
    return (this._login = ok ? j : null);
  },
  loginSet() { return !!this.loginRecord(); },
  loginState() { const j = this.loginRecord(); return { set: !!j, at: j?.at || null }; },
  async setLoginPassword(pw) {
    if (!this.loginFile) throw new Error('phone password is off');
    pw = String(pw ?? '');
    if (pw.length < LOGIN_MIN) throw new Error(`use at least ${LOGIN_MIN} characters`);
    if (pw.length > LOGIN_MAX) throw new Error('that password is too long');
    const salt = crypto.randomBytes(16);
    const hash = await scryptAsync(pw, salt, SCRYPT);
    const j = { v: 1, salt: salt.toString('hex'), hash: hash.toString('hex'), ...SCRYPT, at: Date.now() };
    fs.mkdirSync(path.dirname(this.loginFile), { recursive: true });
    fs.writeFileSync(this.loginFile + '.tmp', JSON.stringify(j));
    fs.renameSync(this.loginFile + '.tmp', this.loginFile);
    this._login = j; this.loginFails.clear(); this.loginAll = { n: 0, first: 0, until: 0 };
    this.forgetLoginPhones();
    return this.loginState();
  },
  clearLogin() {
    if (this.loginFile) { try { fs.unlinkSync(this.loginFile); } catch {} }
    this._login = null;
    this.forgetLoginPhones();
    return this.loginState();
  },
  checkLogin(pw, ip) {
    // (one at a time: a burst of guesses waits its turn instead of running many slow hashes at once; locked out while
    // waiting = not checked at all)
    this.loginQueued = (this.loginQueued || 0) + 1;
    const run = this.loginRun.then(async () => {
      const j = this.loginRecord();
      if (!j) return false;
      if (ip && (this.loginFails.get(ip)?.until > Date.now() || this.loginAll.until > Date.now())) return 'locked';
      const got = await scryptAsync(pw, Buffer.from(j.salt, 'hex'), j);
      return crypto.timingSafeEqual(got, Buffer.from(j.hash, 'hex'));
    });
    this.loginRun = run.catch(() => {});
    return run.catch(() => false).finally(() => { this.loginQueued--; });
  },
  // a right password: the try counted up front comes off the all-addresses count again
  loginUndo() { if (this.loginAll.n > 0) this.loginAll.n--; },
  loginLocked(ip) {
    const now = Date.now();
    return Math.max(0, (this.loginFails.get(ip)?.until || 0) - now, this.loginAll.until - now);
  },
  loginFailed(ip) {
    const now = Date.now();
    const f = this.loginFails.get(ip);
    const g = f && now - f.first < LOGIN_IP.window ? f : { n: 0, first: now, until: 0 };
    if (++g.n >= LOGIN_IP.max) g.until = now + LOGIN_IP.lock;
    this.loginFails.set(ip, g);
    if (this.loginFails.size > 1000) this.loginFails.delete(this.loginFails.keys().next().value);
    const a = now - this.loginAll.first < LOGIN_ALL.window ? this.loginAll : (this.loginAll = { n: 0, first: now, until: 0 });
    if (++a.n >= LOGIN_ALL.max) a.until = now + LOGIN_ALL.lock;
  },
});

// ---- PHONE MOUSE door (src/phone-mouse.js holds the rules): a WebSocket upgrade on /api/mouse, same-origin only ----
// An upgrade skips handle(), so the same gates are applied here again: this Wi-Fi or your own Tailscale devices only, the
// encrypted door (or Tailscale's private plain one, or this laptop itself), the wrong-key lockout. The key is never in the
// address: the first frame carries it, and only a trusted phone's own token counts (not the pairing key).
Object.assign(Remote.prototype, {
  onUpgrade(req, sock, head, secure) {
    sock.on('error', () => {});
    try { this.mouseUpgrade(req, sock, head, secure); } catch { sock.destroy(); }
  },
  mouseUpgrade(req, sock, head, secure) {
    const ip = peer(req);
    const deny = (code, msg) => { try { sock.end(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch {} const t = setTimeout(() => sock.destroy(), 400); t.unref?.(); };
    const door = req.url === '/api/screen' ? this.screen : this.mouse; // PHONE SCREEN (src/phone-screen.js) stands behind the same gates
    if (!door || !this.server) return sock.destroy();
    if (!isLocal(ip) && !viaTailnet(req)) return sock.destroy();
    if (!isTailnetIp(ip) && tailscaleAddresses().some((a) => a.address === here(req))) return sock.destroy();
    if (req.url !== '/api/mouse' && req.url !== '/api/screen') return deny(404, 'Not Found');
    if (this.lockedOut(req)) return deny(429, 'Too Many Requests');
    if (!secure && !isLoopback(ip) && !viaTailnet(req)) return deny(403, 'Forbidden');
    // same origin only: the page that opens this door is one this laptop served, at the address it was reached by
    if (!this.ownOrigin(req, secure)) return deny(403, 'Forbidden');
    door.accept(req, sock, head, { ip, auth: (k) => this.mouseAuth(req, String(k)) });
  },
  ownOrigin(req, secure) {
    const host = String(req.headers.host || '').toLowerCase(), origin = String(req.headers.origin || '').toLowerCase();
    return !!host && origin === `${secure ? 'https' : 'http'}://${host}` && this.hostKnown(host);
  },
  // POST /api/power { a, k, id }, after handle()'s gates (this Wi-Fi or Tailscale, encrypted, not locked out)
  async powerDoor(req, res, secure) {
    if (req.method !== 'POST' || !this.power) return this.json(res, 404, { ok: false, error: 'no such call' });
    if (!this.ownOrigin(req, secure) || !/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) return this.json(res, 403, { ok: false, error: 'refused' });
    if (!this.authed(req)) return this.json(res, 401, { ok: false, error: 'bad pairing key' }); // (a wrong key counts towards the usual lockout)
    const who = this.mouseAuth(req, String(req.headers['x-hs-key'] || '')); if (!who) return this.json(res, 403, { ok: false, error: 'only a trusted phone can do this' }); // (the pairing key itself)
    let body = '', b = null;
    for await (const chunk of req) { body += chunk; if (body.length > 300) { res.setHeader('Connection', 'close'); return this.json(res, 413, { ok: false, error: 'too large' }); } }
    try { b = JSON.parse(body); } catch {}
    if (!this.phones().some((p) => p.hash === who.hash)) return this.json(res, 401, { ok: false, error: 'bad pairing key' }); // (forgotten while its words were still coming)
    return this.json(res, 200, this.power.call(who, b));
  },
  hostKnown(host) {
    const h = host.replace(/:\d+$/, '');
    return ['127.0.0.1', 'localhost', '[::1]', `${os.hostname()}.local`, ...this.names(), ...lanAddresses().map((a) => a.address)].some((n) => String(n).toLowerCase() === h);
  },
  // a trusted phone's own token, checked like every other call (same lockout); the pairing key itself is refused here
  mouseAuth(req, k) {
    const asked = { headers: { 'x-hs-key': k, 'user-agent': String(req.headers['user-agent'] || '') }, socket: req.socket, url: '/' };
    if (!this.authed(asked) || k.length !== 43) return null;
    const hash = sha(k).toString('hex'), p = this.phones().find((x) => x.hash === hash);
    return p ? { hash, name: p.name, id: p.id } : null;
  },
});

module.exports = { Remote, lanAddresses, tailscaleAddresses };
