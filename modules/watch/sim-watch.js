// WATCH module: a pretend watch. It speaks the watch side of wire contract v2.2 (see logic.js), so the laptop side can be
// tested and shown without the real watch. Plain Node, loopback only unless told otherwise.
//
//   const sim = await require('./sim-watch.js').createSim({ helloPort, autoAccept: 300 });   // in tests
//   node modules/watch/sim-watch.js --accept          a pretend watch on this computer (127.0.0.1) for the real app:
//                                                     run HYPERSPACE with its watch test ports pointed here, see MODULE.md
//   options: --http <port> (default 8080)  --hello-port <laptop's hello port, default 47801>  --beacon-port <default 47800>
//            --laptop <address, default 127.0.0.1>  --id <watch id>  --name <watch name>
//            --paired <laptopId> --key <64 hex>     start already linked
//            --accept                                tap Yes by itself 1.5 s after a link request (the Laptop app counts as open)
'use strict';
const dgram = require('dgram');
const http = require('http');
const L = require('./logic.js');

// 233 x 233, RGB565 little-endian, 0 outside the round face: a simple clock face (default 10:10) with a battery arc
function face(hour = 10, minute = 10, battery = 82) {
  const W = L.SCREEN_W, buf = Buffer.alloc(L.SCREEN_BYTES), c = (W - 1) / 2, R = W / 2;
  const rgb = (r, g, b) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
  const seg = (px, py, ax, ay, bx, by) => { // distance from a point to a line piece
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  };
  const tip = (turn, len) => [c + Math.sin(turn * 2 * Math.PI) * len, c - Math.cos(turn * 2 * Math.PI) * len];
  const [hx, hy] = tip(((hour % 12) + minute / 60) / 12, 52), [mx, my] = tip(minute / 60, 82);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - c, y - c);
    if (d > R) continue; // outside the round face stays 0
    let px = rgb(0, 14 + Math.round(18 * (1 - d / R)), 8); // dark green glass
    const turn = (Math.atan2(x - c, c - y) / (2 * Math.PI) + 1) % 1; // 0 at 12 o'clock, clockwise
    if (d > 108 && d < 113) px = turn * 100 <= battery ? rgb(0, 255, 110) : rgb(0, 70, 34); // battery arc
    else if (d > 92 && d < 104 && Math.abs(((turn * 12 + 0.5) % 1) - 0.5) * 2 * Math.PI * d / 12 < 2.2) px = rgb(157, 255, 184); // hour marks
    if (seg(x, y, c, c, hx, hy) < 4) px = rgb(230, 255, 240);
    if (seg(x, y, c, c, mx, my) < 2.6) px = rgb(0, 255, 110);
    if (d < 6) px = rgb(255, 255, 255);
    buf.writeUInt16LE(px, (y * W + x) * 2);
  }
  return buf;
}

async function createSim(opts = {}) {
  const o = { name: 'diywatch', id: 'sim-a1b2c3', fw: '1.2.0', bind: '127.0.0.1', httpPort: 0, beaconPort: 0,
    laptop: '127.0.0.1', helloPort: L.HELLO_PORT, helloEvery: 0, autoAccept: false, pairedTo: '', key: '', battery: 82, charging: false, rssi: -58, ...opts };
  const sim = {
    id: o.id, name: o.name, paired: o.pairedTo, key: o.key, nonce: L.newNonce(), pending: null, screenOn: true, battery: o.battery,
    helloLies: false,    // tests: say "linked" in hello without having taken the key
    appOpen: true,       // is the Laptop app open on the watch? (linking only works then)
    accepted: [],        // every nonce a signed call was accepted with
    requests: [],        // { path, status, signed } for every call the laptop made
    notes: [], buzzes: [], finds: 0, wakes: 0, times: [], beacons: [],
    laptop: null,        // { address, port, host, laptopId } from the newest beacon
    laptopNonce: '',     // the command nonce the watch holds: from the newest signature-checked /w answer, gone once used
    started: Date.now(),
  };
  const uptime = () => Math.floor((Date.now() - sim.started) / 1000) + 100;
  const screenBytes = face(10, 10, o.battery);

  // ----- the watch's own http api -----
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://watch'), q = u.searchParams, path = u.pathname;
    const json = (code, obj) => { const b = Buffer.from(JSON.stringify(obj)); sim.requests.push({ path, status: code, signed: q.has('sig') }); res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': b.length, Connection: 'close' }); res.end(b); };
    if (path === '/api/hello') return json(200, { name: 'diywatch', id: sim.id, fw: o.fw, paired: sim.paired || (sim.helloLies && sim.pending ? sim.pending.id : ''), nonce: sim.nonce });
    if (path === '/api/pair') {
      const id = q.get('id') || '', key = q.get('key') || '';
      if (!L.LAPTOP_RE.test(id) || !L.KEY_RE.test(key)) return json(400, { ok: false, error: 'bad' });
      if (sim.paired) return json(409, { ok: false, error: 'paired' }); // linked to any laptop, this one included: Forget on the watch first
      if (!sim.appOpen) return json(423, { ok: false, error: 'open' });  // only while the Laptop app is open on the watch
      if (sim.pending) return json(429, { ok: false, error: 'busy' });
      sim.pending = { id, name: q.get('name') || '', key, code: L.checkCode(key) }; // the watch shows "Link with <name>? <code>"
      if (o.autoAccept !== false) setTimeout(() => sim.accept(), +o.autoAccept || 0).unref?.();
      return json(200, { ok: true, pending: true });
    }
    if (!path.startsWith('/api/')) return json(404, { ok: false });
    // Linked: every other call needs the current nonce and a signature over the path, the nonce and every other value
    // in the address (in order, % & = escaped, under 1200 characters; nonce and sig must come last). The nonce then changes.
    // Not linked: find, time and screen answer 403; status, notify, buzz and wake are the old open api (no signature looked at).
    if (sim.paired) {
      const names = [...q.keys()], args = Object.fromEntries([...q.entries()].filter(([k]) => k !== 'nonce' && k !== 'sig'));
      const last = names.length >= 2 && names[names.length - 2] === 'nonce' && names[names.length - 1] === 'sig';
      if (!last || L.argsOf(args).length >= L.MAX_ARGS || q.get('nonce') !== sim.nonce || !L.verify(sim.key, L.msgApi(path, sim.nonce, args), q.get('sig') || '')) return json(403, { ok: false, error: 'sig' });
      sim.accepted.push(q.get('nonce'));
      sim.nonce = L.newNonce();
    } else if (['/api/find', '/api/time', '/api/screen', '/api/unpair'].includes(path)) return json(403, { ok: false, error: 'unpaired' });
    const nonce = sim.nonce;
    switch (path) {
      case '/api/status': return json(200, { name: sim.name, id: sim.id, fw: o.fw, battery: sim.battery, charging: o.charging, volts: 3.98, wifi: { ssid: 'home', rssi: o.rssi, ip: o.bind }, uptime: uptime(), heap: 181000, fps: 30, cpu: 12, screen: sim.screenOn, unread: sim.notes.length, gps_fix: false, temp: -999, nonce });
      case '/api/notify': sim.notes.push({ title: q.get('title') || '', body: q.get('body') || '', src: q.get('src') || '' }); return json(200, { ok: true, id: sim.notes.length, nonce });
      case '/api/buzz': sim.buzzes.push(q.get('p') || ''); return json(200, { ok: true, nonce });
      case '/api/wake': sim.wakes++; sim.screenOn = true; return json(200, { ok: true, nonce });
      case '/api/find': sim.finds++; return json(200, { ok: true, nonce });
      case '/api/time': sim.times.push(+q.get('utc')); return json(200, { ok: true, nonce });
      case '/api/unpair': sim.paired = ''; sim.key = ''; sim.laptopNonce = ''; return json(200, { ok: true, nonce });
      case '/api/screen':
        sim.requests.push({ path, status: 200, signed: q.has('sig') });
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': screenBytes.length, 'X-Nonce': nonce, Connection: 'close' });
        return res.end(screenBytes);
      default: return json(404, { ok: false });
    }
  });
  server.on('error', () => {});
  await new Promise((r) => server.listen(o.httpPort, o.bind, r));
  sim.httpPort = server.address().port;

  // ----- finding the laptop -----
  const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  udp.on('error', () => {});
  udp.on('message', (m, from) => {
    const b = L.parseBeacon(m.toString('latin1'));
    if (!b) return;
    sim.laptop = { address: from.address, ...b };
    sim.beacons.push({ at: Date.now(), text: m.toString('latin1'), from: from.address, ...b });
    if (sim.beacons.length > 200) sim.beacons.shift();
  });
  await new Promise((r) => udp.bind(o.beaconPort, o.bind, r));
  sim.beaconPort = udp.address().port;
  sim.sendHello = () => new Promise((r) => udp.send(Buffer.from(L.hello(sim.name, sim.id, sim.paired), 'ascii'), o.helloPort, o.laptop, () => r()));
  let helloTimer = null;
  if (o.helloEvery) { sim.sendHello(); helloTimer = setInterval(() => sim.sendHello(), o.helloEvery); }

  // ----- what the person wearing it does -----
  sim.accept = () => { if (!sim.pending) return false; sim.paired = sim.pending.id; sim.key = sim.pending.key; sim.pending = null; sim.nonce = L.newNonce(); sim.laptopNonce = ''; return true; };
  sim.decline = () => { sim.pending = null; };
  sim.staleNonce = () => { sim.nonce = L.newNonce(); }; // the watch restarted: the laptop's remembered nonce is now wrong

  // ----- the watch calling the laptop -----
  const get = (path, from) => new Promise((resolve, reject) => {
    if (!sim.laptop) return reject(new Error('no laptop found yet'));
    const req = http.get({ host: sim.laptop.address, port: sim.laptop.port, path, agent: false, timeout: 2000, headers: { Connection: 'close' }, ...(from ? { localAddress: from } : {}) }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString('latin1'); resolve({ status: res.statusCode, headers: res.headers, text, kv: L.parseBody(text) }); });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
  sim.get = get;
  // One /w request. over = { sig, id, wu, c, last, from } to send something wrong on purpose (c: null = leave the
  // challenge out; from = another address of this computer to ask from).
  const askW = async (over = {}) => {
    const wu = over.wu ?? uptime(), id = over.id ?? sim.id, c = over.c === undefined ? L.newNonce() : over.c, last = over.last ?? sim.laptopNonce;
    const q = { id, n: over.n ?? sim.name, fw: o.fw, wb: over.wb ?? sim.battery, wc: o.charging ? 1 : 0, wr: o.rssi, wu };
    if (c !== null) q.c = c;
    q.last = last;
    const sig = over.sig ?? (sim.paired && sim.key ? L.sign(sim.key, L.msgW(id, wu, c === null ? '' : c, last)) : undefined);
    if (sig !== undefined) q.sig = sig;
    const path = '/w?' + L.query(q);
    const r = await get(path, over.from);
    r.sent = { wu, c, last, sig, path };
    // like the real watch: a "linked" answer only counts when its last line is rsig, a good signature over every byte
    // before it (for this request's challenge), with "\n" only and under 2000 bytes
    const cut = r.text.lastIndexOf('\nrsig=');
    r.signedByLaptop = !!(sim.key && c && cut > 0 && r.text.length < 2000 && !r.text.includes('\r') && /^rsig=[0-9a-f]{32}$/.test(r.text.slice(cut + 1))
      && L.verify(sim.key, L.msgR(id, c, r.text.slice(0, cut + 1)), r.text.slice(cut + 6)) && r.kv.paired === '1');
    if (r.signedByLaptop) sim.laptopNonce = r.kv.nonce; // the command nonce comes ONLY from a signature-checked /w answer
    return r;
  };
  // What the watch does: ask; if the signed answer says again=1 (the laptop did not get its current nonce: after a
  // button, or after HYPERSPACE restarted) ask once more at once, with the nonce from that answer and a new challenge.
  // The answer to the second request is returned, with the first one as .first. over.once = no second request.
  sim.pollW = async (over = {}) => {
    const first = await askW(over);
    if (over.once || !first.signedByLaptop || first.kv.again !== '1') return first;
    const { c, last, sig, ...rest } = over; // the second request is a new one
    const r = await askW(rest);
    r.first = first;
    return r;
  };
  // over = { nonce, sig } to replay or send a wrong signature on purpose
  sim.cmd = async (what, over = {}) => {
    const nonce = over.nonce ?? sim.laptopNonce;
    const sig = over.sig ?? (sim.key ? L.sign(sim.key, L.msgCmd(what, nonce)) : '0'.repeat(32));
    const r = await get('/cmd?' + L.query({ id: sim.id, do: what, nonce, sig }), over.from);
    if (r.status === 200) sim.laptopNonce = ''; // used up; any nonce in this answer is ignored (it isn't signed)
    return r;
  };
  sim.screenBytes = () => screenBytes;
  sim.close = () => { clearInterval(helloTimer); try { udp.close(); } catch {} try { server.close(); server.closeAllConnections?.(); } catch {} };
  return sim;
}

module.exports = { createSim, face };

// ---------- run by itself: a pretend watch for demos ----------
if (require.main === module) {
  const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : d; };
  const has = (k) => process.argv.includes('--' + k);
  (async () => {
    const sim = await createSim({ httpPort: +arg('http', 8080), beaconPort: +arg('beacon-port', L.BEACON_PORT), helloPort: +arg('hello-port', L.HELLO_PORT),
      laptop: arg('laptop', '127.0.0.1'), id: arg('id', 'sim-a1b2c3'), name: arg('name', 'diywatch'), pairedTo: arg('paired', ''), key: arg('key', ''),
      autoAccept: has('accept') ? 1500 : false });
    console.log(`pretend watch "${sim.name}" (${sim.id}) on 127.0.0.1:${sim.httpPort}, waiting for the laptop's beacon on UDP ${sim.beaconPort}`);
    let linked = false, lastHello = 0, said = '';
    const say = (t) => { if (t !== said) { said = t; console.log(t); } };
    setInterval(async () => {
      if (Date.now() - lastHello >= (linked ? 60e3 : 5e3)) { lastHello = Date.now(); sim.sendHello(); }
      if (!sim.laptop) return say('looking for the laptop...');
      try {
        const r = await sim.pollW();
        linked = r.signedByLaptop;
        say(linked ? `linked to ${r.kv.host}: getting its numbers (cpu ${r.kv.cpu}%, ram ${r.kv.ram}%)` : `found ${r.kv.host}, not linked yet${sim.pending ? ' (a link request is waiting: start with --accept to say Yes)' : ''}`);
      } catch { linked = false; say('the laptop stopped answering'); }
    }, 2000);
  })();
}
