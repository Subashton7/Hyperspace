// WATCH module checks. Everything stays on this computer (127.0.0.1, throwaway ports) and talks to the pretend watch
// in sim-watch.js; nothing is locked, beeped or sent to a real watch.
//   node modules/watch/test.js                    the rules (logic.js), the laptop's numbers and buttons (main.js, with
//                                                 stand-ins) and the network side (link.js) against the pretend watch
//   QUIET=1 npx electron modules/watch/test.js    the same, then the real page in a HIDDEN window (show:false, never on
//                                                 screen, no sound) with real clicks: link, live screen copy, buttons, forget
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const L = require('./logic.js');
const Link = require('./link.js');
const { createSim } = require('./sim-watch.js');

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); checks++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out waiting for: ' + what); await sleep(25); }
}
const rejects = async (p, code, msg) => { let got = null; try { await p; } catch (e) { got = e.code || e.message; } eq(got, code, msg); };
const freeUdpPort = () => new Promise((r) => { const s = dgram.createSocket('udp4'); s.bind(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
// one raw request, for the things the pretend watch never does (POST, odd paths, huge addresses)
// (extra: { localAddress: '127.0.0.2' } = ask from another address of this computer, { headers } = odd headers)
const raw = (port, method, pathname, extra = {}) => new Promise((resolve) => {
  const req = http.request({ host: '127.0.0.1', port, method, path: pathname, agent: false, timeout: 2000, ...extra }, (res) => { let t = ''; res.on('data', (c) => { t += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: t })); });
  req.on('timeout', () => req.destroy());
  req.on('error', () => resolve({ status: 0, dropped: true }));
  req.end();
});
// a request typed by hand on a bare connection: every byte that comes back ('' = hung up without a word)
const bare = (port, text, from) => new Promise((resolve) => {
  const sock = net.connect({ port, host: '127.0.0.1', ...(from ? { localAddress: from } : {}) });
  let got = '';
  sock.on('data', (d) => { got += d; }); sock.on('close', () => resolve(got)); sock.on('error', () => resolve(got));
  sock.write(text);
  setTimeout(() => sock.destroy(), 1500).unref();
});

// ---------- 1. the rules (logic.js) ----------
function logicChecks() {
  // Fixed vectors (contract v2.2), shared with the watch firmware. Key = the 32 bytes 0x00..0x1f. Each expected value
  // was worked out once with plain HMAC-SHA256 over the literal string, first 16 bytes, lowercase hex.
  const KEY = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';
  // /w request: w|<id>|<wu>|<c>|<last>, last = the command nonce the watch holds right now, or nothing
  eq(L.msgW('c7773f', '1234', '0123456789abcdef', '00112233aabbccdd'), 'w|c7773f|1234|0123456789abcdef|00112233aabbccdd');
  eq(L.sign(KEY, L.msgW('c7773f', '1234', '0123456789abcdef', '00112233aabbccdd')), 'd6ad24dba551dcf2192ef8bd49773e0b', '/w request signature, holding a nonce');
  eq(L.msgW('c7773f', '1234', '0123456789abcdef', ''), 'w|c7773f|1234|0123456789abcdef|', 'no nonce held: the message ends with the pipe');
  eq(L.msgW('c7773f', '1234', '0123456789abcdef'), 'w|c7773f|1234|0123456789abcdef|');
  eq(L.sign(KEY, L.msgW('c7773f', '1234', '0123456789abcdef', '')), '6361a4a31e4c29e46476b40076c17701', '/w request signature, no nonce held');
  // the short "ask again" answer (a request without the laptop's current nonce): no numbers, signed the same way
  eq(L.againBody({ nonce: '00112233aabbccdd', t: 1765000000, host: 'PC', key: KEY, watchId: 'c7773f', c: '0123456789abcdef' }),
    'host=PC\npaired=1\nagain=1\nnonce=00112233aabbccdd\nt=1765000000\nrsig=2163a1375001aadca001e6212a9c8be2', 'the "ask again" answer and its rsig');
  // /w reply: r|<id>|<c>|<B>, B = the body up to and including the line break before "rsig="
  const B = 'host=PC\ncpu=5\npaired=1\nnonce=00112233aabbccdd\nt=1765000000\n';
  eq(L.msgR('c7773f', '0123456789abcdef', B), 'r|c7773f|0123456789abcdef|' + B, 'the rsig string');
  eq(L.sign(KEY, L.msgR('c7773f', '0123456789abcdef', B)), 'f455c9dd1f8581b648a661121242ddc9', 'rsig');
  // watch api: <path>|<nonce>|<args>, with % & = escaped inside names and values (% first)
  eq(L.argsOf({ title: 'Hi', body: 'Tea & cake = 100%' }), 'title=Hi&body=Tea %26 cake %3D 100%25', 'the args string');
  eq(L.msgApi('/api/notify', '00112233aabbccdd', { title: 'Hi', body: 'Tea & cake = 100%' }), '/api/notify|00112233aabbccdd|title=Hi&body=Tea %26 cake %3D 100%25');
  eq(L.sign(KEY, L.msgApi('/api/notify', '00112233aabbccdd', { title: 'Hi', body: 'Tea & cake = 100%' })), 'd73d32dd08461eee10b03c08bf0d0a6c', 'signed api call');
  eq(L.argEsc('%26'), '%2526', '% is escaped first');
  eq(L.argsOf({ 'a&b': 'c=d' }), 'a%26b=c%3Dd', 'names are escaped too');
  ok(L.argsOf({ a: 'x', b: 'y&z=1' }) !== L.argsOf({ a: 'x&b=y', z: '1' }), 'one value can never pass for two');
  eq(L.msgApi('/api/status', '00112233aabbccdd', {}), '/api/status|00112233aabbccdd|', 'no other values: ends with the pipe');
  eq(L.msgApi('/api/buzz', 'n', { p: 'tick', nonce: 'x', sig: 'y' }), '/api/buzz|n|p=tick', 'nonce and sig are never part of the args');
  ok(L.argsOf({ body: '%'.repeat(500) }).length > L.MAX_ARGS && L.MAX_ARGS === 1200 && L.argsOf({ title: '%'.repeat(32), body: '&'.repeat(160), src: 'HYPERSPACE' }).length < L.MAX_ARGS, 'the longest message the page can send stays under the watch\'s 1200 limit');
  // /cmd: cmd|<do>|<nonce>
  eq(L.msgCmd('lock', '00112233aabbccdd'), 'cmd|lock|00112233aabbccdd');
  eq(L.sign(KEY, L.msgCmd('lock', '00112233aabbccdd')), '4b9c592a952a195329677636edd23893', '/cmd signature');
  // and the address really ends with nonce then sig
  ok(/&nonce=n&sig=s$/.test(L.query({ title: 'a b', nonce: 'n', sig: 's' })) && L.query({ title: 'a b' }) === 'title=a%20b');
  // the same thing straight from Node's own HMAC
  eq(L.sign(KEY, 'abc'), crypto.createHmac('sha256', Buffer.from(KEY, 'hex')).update('abc').digest('hex').slice(0, 32));
  ok(L.verify(KEY, 'abc', L.sign(KEY, 'abc')) && !L.verify(KEY, 'abd', L.sign(KEY, 'abc')) && !L.verify(KEY, 'abc', 'zz') && !L.verify('', 'abc', L.sign(KEY, 'abc')));
  const good = L.sign(KEY, 'abc');
  ok(!L.verify(KEY, 'abc', good.toUpperCase()) && !L.verify(KEY, 'abc', good.slice(0, 31)) && !L.verify(KEY, 'abc', good + '0') && !L.verify(KEY, 'abc', ' ' + good.slice(1)), 'a signature must be exactly 32 lowercase hex characters');
  assert.throws(() => L.sign('1234', 'abc')); checks++;
  // the 4-digit check code: ((sha256(key)[0] << 8) | sha256(key)[1]) % 10000
  eq(L.checkCode(KEY), '5357');
  eq(L.checkCode('ff'.repeat(32)).length, 4);
  eq(L.checkCode('nope'), '');
  ok(/^[0-9a-f]{64}$/.test(L.newKey()) && /^[0-9a-f]{16}$/.test(L.newNonce()) && /^[0-9a-f]{8}$/.test(L.newLaptopId()));

  // finding each other
  eq(L.beacon(8765, 'MyLaptop', 'a1b2c3d4'), 'DIYWATCH 2 8765 MyLaptop a1b2c3d4');
  eq(L.parseBeacon('DIYWATCH 2 8766 MyLaptop a1b2c3d4\0'), { port: 8766, host: 'MyLaptop', laptopId: 'a1b2c3d4' });
  eq(L.parseBeacon('DIYWATCH 1 8765 MyLaptop'), null, 'the old version 1 beacon is not ours');
  eq(L.hello('diywatch', 'w-01', ''), 'DIYWATCH? 2 diywatch w-01 -');
  eq(L.parseHello('DIYWATCH? 2 diywatch w-01 -'), { name: 'diywatch', id: 'w-01', pairedTo: '' });
  eq(L.parseHello('DIYWATCH? 2 diywatch w-01 a1b2c3d4\r\n'), { name: 'diywatch', id: 'w-01', pairedTo: 'a1b2c3d4' });
  for (const bad of ['DIYWATCH? 1 diywatch w-01 -', 'DIYWATCH? 2 diywatch w/01 -', 'DIYWATCH? 2 diywatch w-01', 'DIYWATCH? 2 a b c d', 'hello', 'DIYWATCH? 2 diywatch w-01 NOTHEX!!']) eq(L.parseHello(bad), null, bad);
  eq(L.hostName('My Test Laptop With A Very Long Name'), 'MyTestLaptopWithAVeryLo');
  eq(L.hostName('  '), 'laptop');
  eq(L.broadcastAddr('192.168.1.20', '255.255.255.0'), '192.168.1.255');
  eq(L.broadcastAddr('10.4.9.7', '255.255.240.0'), '10.4.15.255');
  eq(L.broadcastAddr('nope', '255.0.0.0'), null);
  eq(L.broadcastTargets({ lo: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', internal: true }],
    wifi: [{ address: '192.168.1.20', netmask: '255.255.255.0', family: 'IPv4', internal: false }, { address: 'fe80::1', netmask: 'ffff::', family: 'IPv6', internal: false }],
    vpn: [{ address: '100.80.1.2', netmask: '255.255.255.255', family: 'IPv4', internal: false }] }), ['192.168.1.255', '255.255.255.255']);

  // which adapters the link uses: on a Wi-Fi network only the Wi-Fi adapter (never a VPN, a virtual switch, a second network)
  const v4 = (address, netmask) => [{ address, netmask, family: 'IPv4', internal: false }];
  const NICS = { Tailscale: v4('100.103.1.2', '255.255.255.255'), 'Ethernet 3': v4('25.33.1.2', '255.0.0.0'), 'Wi-Fi': v4('192.168.1.20', '255.255.255.0'),
    'vEthernet (WSL)': v4('172.28.0.1', '255.255.240.0'), lo: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', internal: true }] };
  eq(L.broadcastTargets(NICS), ['25.255.255.255', '192.168.1.255', '172.28.15.255', '255.255.255.255'], 'every adapter (the old way)');
  const home = L.linkAdapters(NICS, 'starlink');
  eq([Object.keys(home.ifaces), home.wifiOnly], [['Wi-Fi'], true], 'a Wi-Fi network: only the Wi-Fi adapter');
  eq(L.broadcastTargets(home.ifaces, { limited: !home.wifiOnly }), ['192.168.1.255'], 'so the beacon goes to the home Wi-Fi only');
  ok(L.localWatchAddr('192.168.1.50', home.ifaces) && !L.localWatchAddr('172.28.0.9', home.ifaces) && L.localWatchAddr('172.28.0.9', NICS), 'and only its subnet is believed and called');
  eq(Object.keys(L.linkAdapters(NICS, null).ifaces), ['Wi-Fi'], 'name not known yet: still only the Wi-Fi adapter');
  eq([Object.keys(L.linkAdapters(NICS, 'wired network').ifaces).length, L.linkAdapters(NICS, 'wired network').wifiOnly], [5, false], 'a wired network: every adapter');
  for (const name of ['WiFi', 'Wi-Fi 2', 'WLAN', 'Wireless Network Connection', 'wlan0', 'wlp3s0']) ok(L.linkAdapters({ [name]: v4('10.0.0.5', '255.255.255.0'), eth0: v4('10.1.0.5', '255.255.255.0') }, 'x').wifiOnly, name);
  eq(L.linkAdapters({ Ethernet: v4('10.1.0.5', '255.255.255.0'), 'Wi-Fi': [{ address: 'fe80::1', netmask: 'ffff::', family: 'IPv6', internal: false }] }, 'x').wifiOnly, false, 'no Wi-Fi adapter with an address: every adapter, as before');
  ok(!L.linkAdapters(null, 'x').wifiOnly && !L.linkAdapters({}, null).wifiOnly);
  // which addresses the laptop will call (and offer a key to): home-network ones on its own subnets, nothing else
  for (const ip of ['192.168.1.50', '10.0.0.7', '172.16.0.9', '172.31.255.1']) ok(L.isPrivateV4(ip), ip);
  for (const ip of ['127.0.0.1', '169.254.10.10', '224.0.0.251', '239.255.255.250', '255.255.255.255', '203.0.113.5', '100.64.0.1', '172.32.0.1', '172.15.0.1', '0.0.0.0', '192.168.1', '::1', '999.1.1.1', 'localhost', '']) ok(!L.isPrivateV4(ip), 'never: ' + ip);
  const IF = { lo: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', internal: true }],
    wifi: [{ address: '192.168.1.20', netmask: '255.255.255.0', family: 'IPv4', internal: false }, { address: 'fe80::1', netmask: 'ffff::', family: 'IPv6', internal: false }],
    vpn: [{ address: '10.8.0.2', netmask: '255.255.255.255', family: 'IPv4', internal: false }] };
  ok(L.localWatchAddr('192.168.1.50', IF), 'a watch on this laptop\'s own Wi-Fi');
  for (const ip of ['192.168.2.50', '192.168.1.20', '10.8.0.2', '10.8.0.9', '127.0.0.1', '203.0.113.5']) ok(!L.localWatchAddr(ip, IF), 'not on an own subnet (or this laptop itself): ' + ip);
  ok(!L.localWatchAddr('192.168.1.50', {}) && !L.localWatchAddr('192.168.1.50', null), 'no adapters = nowhere to call');

  // text the watch can draw, and key=value bodies
  eq(L.ascii('Tëst Söng – ok ✓\n next', 40), 'Test Song ok next');
  eq(L.ascii('x'.repeat(100), 60).length, 60);
  eq(L.parseBody(L.body({ a: 1, b: 'two words', c: null, d: 'x=y' })), { a: '1', b: 'two words', d: 'x=y' });
  eq(L.unpairedBody('My Laptop'), 'host=MyLaptop\npaired=0');
  const fullText = L.vitalsBody({ cpu: 12.4, ram: 48.2, ramu: 15.33, ramt: 31.9, disk: 71, diskf: 120.44, bat: 88, plug: 1, rx: 12.3, tx: 3, up: 99.9, procs: 211, top: 'chrome', win: 'A – window\nwith a break', song: 'S', artist: 'A', play: 1, vol: 40 },
    { trusted: true, nonce: '0123456789abcdef', t: 1765000000, host: 'My Laptop', key: KEY, watchId: 'sim-a1b2c3', c: 'fedcba9876543210' });
  const full = L.parseBody(fullText);
  eq(Object.keys(full), [...L.VITALS, 'paired', 'nonce', 't', 'rsig'], 'every value, in the agreed order, then paired, nonce, t, and rsig last');
  eq([full.host, full.cpu, full.ramu, full.diskf, full.batl, full.win, full.paired], ['MyLaptop', '12', '15.3', '120.4', '-1', 'A window with a break', '1']);
  const cut = fullText.lastIndexOf('rsig=');
  ok(!fullText.includes('\r') && fullText[cut - 1] === '\n' && !fullText.endsWith('\n'), 'line breaks are "\\n" only, rsig is the last line');
  eq(full.rsig, crypto.createHmac('sha256', Buffer.from(KEY, 'hex')).update('r|sim-a1b2c3|fedcba9876543210|' + fullText.slice(0, cut)).digest('hex').slice(0, 32), 'rsig covers every byte before it');
  const shy = L.parseBody(L.vitalsBody({ win: 'secret', top: 'secret' }, { trusted: false, nonce: 'n', t: 1, host: 'h' }));
  ok(!('win' in shy) && !('top' in shy) && shy.play === '-1' && shy.bat === '-1' && shy.plug === '1', 'untrusted: no win / top; missing numbers get harmless values');
  ok(L.vitalsBody({ win: 'w'.repeat(500), song: 's'.repeat(500), artist: 'a'.repeat(500), top: 't'.repeat(500) }, { trusted: true, nonce: 'n', t: 1, host: 'h', key: KEY, watchId: 'x', c: '0'.repeat(16) }).length < 2000, 'the answer stays under 2000 bytes');

  // the screen picture
  const out = new Uint8ClampedArray(8);
  L.rgb565ToRgba(Uint8Array.from([0xff, 0xff, 0x00, 0xf8]), out); // white, then pure red (low byte first)
  eq([...out], [255, 255, 255, 255, 255, 0, 0, 255]);
  eq(L.SCREEN_BYTES, 108578);

  // plain words
  eq(L.signalWords(-50).words, 'STRONG'); eq(L.signalWords(-60).words, 'GOOD'); eq(L.signalWords(-72).words, 'OK'); eq(L.signalWords(-90).words, 'WEAK'); eq(L.signalWords(null).bars, 0);
  eq([L.ago(2000), L.ago(45000), L.ago(60000), L.ago(5 * 60000), L.ago(3 * 3600e3), L.ago(30 * 3600e3)], ['just now', '45 seconds ago', '1 minute ago', '5 minutes ago', '3 hours ago', 'yesterday']);
  eq([L.batteryWords(82, false), L.batteryWords(82, true), L.batteryWords(-1, true), L.batteryWords(null)], ['82%', '82% · CHARGING', 'ON USB POWER', '']);
  ok(/Laptop app/.test(L.why('open')) && /Forget this laptop/.test(L.why('other')) && L.why('whatever') === L.why('silent'));
  eq(L.why('untrusted'), 'Linking only works on a trusted Wi-Fi (your home network)');
  ok(/FORGET/.test(L.why('has-key')) && /FORGET/.test(L.why('refused')) && /home network/.test(L.why('not-local')));
}

// ---------- 1b. the laptop's numbers and the watch's buttons (main.js laptopSide), with stand-ins for HyperCore ----------
async function laptopChecks() {
  const { laptopSide, testPorts } = require('./main.js');
  const calls = [], notes = [], locks = [];
  let vol = { level: 0.5, muted: false }, coreUp = true, trusted = true;
  const coreCall = async (cmd, args) => {
    calls.push([cmd, args]);
    if (!coreUp) throw new Error('core offline');
    if (cmd === 'media.get') return { available: true, title: 'A Söng', artist: 'An Artist', status: 'playing' };
    if (cmd === 'audio.getVolume') return { ...vol };
    if (cmd === 'audio.volume') { vol = { ...vol, ...args }; return vol; }
    if (cmd === 'keys.lastApp') return { app: 'notepad' };
    if (cmd === 'win.find') return { ok: true, win: { title: 'shopping list - Notepad', exe: args.exe } };
    return true;
  };
  const ctx = { shared: { coreCall }, notify: (o) => notes.push(o), broadcast: () => {},
    getPerf: () => ({ cpu: 33.3, net: { rx: 2048, tx: 1024 }, battery: { pct: 77, charging: false } }),
    getProcs: async () => ({ total: 3, list: [{ name: 'System Idle Process', cpu: 90 }, { name: 'chrome.exe', cpu: 12 }, { name: 'node.exe', cpu: 3 }] }) };
  const side = laptopSide(ctx, { trusted: () => trusted, lockNow: () => locks.push('fallback') });
  side.vitals(); // the first ask starts the background readings
  await until(() => side.live.win, 1000, 'the background readings');
  let v = side.vitals();
  eq([v.song, v.artist, v.play, v.vol, v.procs, v.top, v.win], ['A Söng', 'An Artist', 1, 50, 3, 'chrome', 'shopping list - Notepad'], 'what is playing, volume, busiest program, last window');
  eq([Math.round(v.cpu), v.bat, v.batl, Math.round(v.rx), Math.round(v.tx)], [33, 77, -1, 2, 1], 'cpu, battery, KB/s');
  ok(v.ramt > 0 && v.ram > 0 && v.ram <= 100 && v.up > 0 && v.disk >= 0 && v.disk <= 100, 'memory, uptime and disk are real numbers');
  const sent = L.parseBody(L.vitalsBody(v, { trusted: true, nonce: 'n', t: 1, host: 'h' }));
  eq([sent.song, sent.top], ['A Song', 'chrome']);
  // buttons
  calls.length = 0;
  await side.run('play'); await side.run('next'); await side.run('prev');
  eq(calls, [['media.cmd', { action: 'toggle' }], ['media.cmd', { action: 'next' }], ['media.cmd', { action: 'prev' }]]);
  await side.run('volup'); ok(Math.abs(vol.level - 0.56) < 1e-9 && vol.muted === false, 'volume up: 6 steps louder');
  await side.run('voldn'); await side.run('voldn'); ok(Math.abs(vol.level - 0.44) < 1e-9, 'volume down');
  await side.run('mute'); eq(vol.muted, true); await side.run('mute'); eq(vol.muted, false);
  vol.level = 0.98; await side.run('volup'); eq(vol.level, 1, 'never above 100%');
  calls.length = 0;
  await side.run('lock'); eq([calls, locks], [[['lock', undefined]], []], 'lock goes to HyperCore');
  coreUp = false; await side.run('lock'); eq(locks, ['fallback'], 'and falls back when HyperCore is off'); coreUp = true;
  await side.run('find');
  ok(notes.length === 1 && notes[0].silent === false && /looking for this laptop/.test(notes[0].body), 'find: a notification with its sound');
  // an untrusted network: the window title is not even looked up
  trusted = false;
  const shy = laptopSide(ctx, { trusted: () => trusted });
  calls.length = 0; shy.vitals();
  await until(() => shy.live.top, 1000, 'readings');
  ok(shy.live.win === '' && !calls.some(([c]) => c === 'keys.lastApp' || c === 'win.find'), 'untrusted: no window title is read');
  // without Core's hook at all (an older HYPERSPACE): harmless values
  const bare = laptopSide({}, {});
  v = bare.vitals();
  eq([v.play, v.vol, v.top, v.cpu, v.bat], [-1, -1, '', 0, -1]);
  await rejects(bare.run('play'), 'not available');
  // a second launch of HYPERSPACE (it does not hold the one-at-a-time lock) and dev test runs never open any port
  const { register } = require('./main.js');
  const tmpA = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-watch-reg-'));
  const fakeApp = (extra) => ({ isPackaged: true, whenReady: () => Promise.resolve(), on: () => {}, once: () => {}, ...extra });
  const second = register({ dataDir: tmpA, shared: {}, broadcast: () => {}, snapshot: false, app: fakeApp({ hasSingleInstanceLock: () => false }) });
  await sleep(150);
  const s2 = await second.watchState();
  ok(s2.running === false && s2.port === 0 && !fs.existsSync(path.join(tmpA, 'watch.json')), 'a second launch starts nothing');
  const snap = register({ dataDir: tmpA, shared: {}, broadcast: () => {}, snapshot: true, app: fakeApp({ isPackaged: false, hasSingleInstanceLock: () => true }) });
  eq([(await snap.watchState()).off, (await snap.watchBuzz('x')).ok], [true, false], 'an ordinary dev test run: the link is off');
  ok(!fs.existsSync(path.join(tmpA, 'watch.json')));
  try { fs.rmSync(tmpA, { recursive: true, force: true }); } catch {}
  // -- where the key is kept (makeStore): only ever encrypted; without encryption it is not written at all
  const { makeStore } = require('./main.js');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hs-watch-store-')), 'watch.json');
  const KEY1 = 'ab'.repeat(32), KEY2 = 'cd'.repeat(32);
  let avail = true;
  const flip = (t) => [...t].reverse().join(''); // a stand-in for Windows' encryption
  const fakeSafe = { isEncryptionAvailable: () => avail, encryptString: (t) => Buffer.from('ENC:' + flip(t)),
    decryptString: (b) => { const t = b.toString(); if (!t.startsWith('ENC:')) throw new Error('not ours'); return flip(t.slice(4)); } };
  const rows = (key) => ({ laptopId: 'a1b2c3d4', watches: [{ id: 'w1', name: 'diywatch', ip: '192.168.1.50', seen: 5, fw: '1.2.0', key }] });
  const onDisk = () => fs.readFileSync(file, 'utf8');
  let box = makeStore(file, () => fakeSafe);
  eq(box.load(), null, 'no file yet');
  box.save(rows(KEY1));
  ok(/"enc"/.test(onDisk()) && !onDisk().includes(KEY1) && !/"hex"/.test(onDisk()) && box.kept('w1'), 'the key goes to disk encrypted');
  eq(makeStore(file, () => fakeSafe).load().watches[0].key, KEY1, 'and is read back');
  avail = false;
  for (const safe of [() => fakeSafe, () => null, () => { throw new Error('no electron'); }]) {
    fs.rmSync(file);
    box = makeStore(file, safe);
    box.save(rows(KEY2));
    ok(onDisk().includes('"w1"') && !onDisk().includes(KEY2) && !/"key"|"hex"|"enc"/.test(onDisk()) && !box.kept('w1'), 'no encryption: the key is not written at all (the watch itself is remembered)');
    eq(makeStore(file, safe).load().watches[0].key, '', 'so after a restart it is not linked');
  }
  avail = true; makeStore(file, () => fakeSafe).save(rows(KEY1));
  box = makeStore(file, () => fakeSafe); box.load();
  avail = false; box.save(rows(KEY1));
  ok(/"enc"/.test(onDisk()) && box.kept('w1'), 'a key that is on disk encrypted already stays there when encryption is gone for a moment');
  box.save(rows(KEY2));
  ok(!/"key"|"enc"/.test(onDisk()) && !onDisk().includes(KEY2) && !box.kept('w1'), 'but a new key is not written');
  avail = true;
  fs.writeFileSync(file, JSON.stringify({ laptopId: 'a1b2c3d4', watches: [{ id: 'w1', key: { hex: KEY1 } }, { id: 'w2', key: KEY1 }, { id: 'w3', key: { hex: KEY1, enc: 'bm9wZQ==' } }, null, 'junk'] }));
  box = makeStore(file, () => fakeSafe);
  eq(box.load().watches.map((w) => [w.id, w.key]), [['w1', ''], ['w2', ''], ['w3', '']], 'a key written as plain text in the file is never read');
  ok(!box.kept('w1') && !box.kept('w2') && !box.kept('w3'));
  // Linux without a keyring: Electron says it can encrypt, but uses a password everybody knows ("basic_text"). That
  // counts as no encryption: nothing is written, and such a file is not read back either.
  for (const backend of ['basic_text', 'unknown', null]) {
    const linuxSafe = { ...fakeSafe, ...(backend ? { getSelectedStorageBackend: () => backend } : {}) };
    fs.rmSync(file, { force: true });
    box = makeStore(file, () => linuxSafe, 'linux');
    box.save(rows(KEY1));
    ok(!/"key"|"enc"/.test(onDisk()) && !onDisk().includes(KEY1) && !box.kept('w1'), `linux, backend ${backend}: the key is not written`);
    makeStore(file, () => fakeSafe, 'win32').save(rows(KEY1)); // a file with a really encrypted key in it...
    eq(makeStore(file, () => linuxSafe, 'linux').load().watches[0].key, '', '...is not opened with the weak backend');
  }
  fs.rmSync(file, { force: true });
  box = makeStore(file, () => ({ ...fakeSafe, getSelectedStorageBackend: () => 'gnome_libsecret' }), 'linux');
  box.save(rows(KEY1));
  ok(/"enc"/.test(onDisk()) && box.kept('w1'), 'linux with a real keyring: encrypted as usual');
  try { fs.rmSync(path.dirname(file), { recursive: true, force: true }); } catch {}
  // -- trusted Wi-Fi (netGate): Core's remembered network name only counts while the adapters are exactly as they
  //    were when it was read. Any change = not trusted at once, until a new look has finished.
  const { netGate } = require('./main.js');
  let wifi = 'home', adapters = 'wifi=192.168.1.20', clockG = 0, looks = 0, slow = null, changedSeen = 0;
  const hookG = { name: null, trusted: () => hookG.name === 'home',
    refresh: () => { looks++; const read = wifi; const p = slow ? new Promise((res) => { slow = res; }) : Promise.resolve(); return p.then(() => { hookG.name = read; }); } };
  const gate = netGate(() => hookG, () => adapters, () => clockG);
  const settle = () => sleep(5);
  ok(!gate.trusted() && gate.name() === null, 'before the first look: not trusted, name not known');
  gate.tick(() => changedSeen++); await settle();
  ok(gate.trusted() && gate.name() === 'home' && looks === 1 && changedSeen === 1, 'after a look on the home network: trusted');
  gate.tick(); gate.tick(); await settle();
  eq(looks, 1, 'nothing changed: no new look');
  // the laptop joins another network: Core still remembers "home", but the adapters are different
  wifi = 'Some Cafe Wi-Fi'; adapters = 'wifi=10.0.0.44';
  ok(!gate.trusted() && gate.name() === null && hookG.trusted(), 'adapters changed: not trusted at once, before any new look (Core\'s old answer is not believed)');
  gate.tick(); await settle();
  ok(!gate.trusted() && gate.name() === 'Some Cafe Wi-Fi' && looks === 2, 'the new look: a network that isn\'t trusted');
  // back home, but the adapters change again while the look is still running: its answer is not believed
  wifi = 'home'; adapters = 'wifi=192.168.1.20'; slow = true;
  gate.tick(); await settle();
  ok(!gate.trusted() && looks === 3, 'a look that has not finished yet: not trusted');
  gate.tick(); eq(looks, 3, 'one look at a time');
  adapters = 'wifi=192.168.1.21'; slow(); slow = null; await settle();
  ok(hookG.name === 'home' && !gate.trusted(), 'the adapters changed during the look: its answer does not count');
  gate.tick(); await settle();
  ok(gate.trusted() && looks === 4, 'the next look settles it');
  // same adapters for a long time: looked at again once a minute (a network swapped without any address changing)
  clockG += 59e3; gate.tick(); await settle(); eq(looks, 4);
  clockG += 2e3; wifi = 'Evil Twin'; gate.tick(); await settle();
  ok(looks === 5 && !gate.trusted() && gate.name() === 'Evil Twin', 'the once-a-minute look notices a different network on the same addresses');
  // the name is not known yet (Wi-Fi still joining): asked again every 10 s, and never trusted meanwhile
  wifi = null; clockG += 61e3; gate.tick(); await settle();
  ok(!gate.trusted() && gate.name() === null && looks === 6);
  clockG += 9e3; gate.tick(); await settle(); eq(looks, 6);
  clockG += 2e3; wifi = 'home'; gate.tick(); await settle();
  ok(looks === 7 && gate.trusted(), 'not known yet: asked again after 10 s');
  // a look that fails, a hook that throws, no hook at all (an older HYPERSPACE): not trusted
  hookG.refresh = () => Promise.reject(new Error('netsh failed')); clockG += 61e3; gate.tick(); await settle();
  ok(!gate.trusted(), 'a failed look: not trusted');
  ok(!netGate(() => null, () => adapters).trusted() && netGate(() => null, () => adapters).name() === null, 'no hook: not trusted');
  ok(!netGate(() => { throw new Error('x'); }, () => adapters).trusted() && !netGate(() => hookG, () => { throw new Error('x'); }).trusted(), 'anything throwing: not trusted');
  // the dev test switch
  eq(testPorts('http=18765,hello=47901,beacon=47900,watch=18080,trust=1'), { http: 18765, hello: 47901, beacon: 47900, watch: 18080, trust: 1 });
  eq(testPorts('http=18765'), null); eq(testPorts(undefined), null); eq(testPorts('http=1;rm,hello=2,beacon=3,watch=4'), null);
}

// ---------- 2. the network side (link.js) against the pretend watch ----------
async function linkChecks() {
  const helloPort = await freeUdpPort();
  const sim = await createSim({ helloPort, autoAccept: false });
  const ran = [], events = [], saves = [];
  let trusted = true, clock = 0, targets = ['127.0.0.1'], store = null;
  const vit = { cpu: 12.4, ram: 48, ramu: 15.33, ramt: 31.9, disk: 71, diskf: 120.44, bat: 88, plug: 1, batl: -1, rx: 12, tx: 3, up: 123456, procs: 211,
    top: 'chrome', win: 'Secret plans – Notes ✓', song: 'Tëst Söng', artist: 'Someone', play: 1, vol: 40 };
  const make = () => Link.create({ bind: '127.0.0.1', httpPort: 0, httpTries: 1, helloPort, beaconPort: sim.beaconPort, watchPort: sim.httpPort,
    targets: () => targets, beaconEvery: 120, pairPoll: 50, pairWait: 1500, hostname: 'My Test Laptop With A Very Long Name', now: () => Date.now() + clock,
    addrOk: (ip) => ip.startsWith('127.'), // (the real rule never allows this computer's own addresses; see guardChecks)
    vitals: () => vit, trusted: () => trusted, netName: () => (trusted ? 'home' : 'Some Cafe Wi-Fi'), run: async (c) => { ran.push(c); },
    load: () => store, save: (s) => { store = JSON.parse(JSON.stringify(s)); saves.push(store); }, emit: (ev, d) => events.push([ev, d]) });
  let link = make();
  const first = await link.start();
  const port = link.ports().http, laptopId = first.laptopId;
  ok(first.running && port > 0 && link.ports().hello === helloPort && /^[0-9a-f]{8}$/.test(laptopId), 'started');
  eq(store.laptopId, laptopId, 'the laptop id is made once and kept');
  const HOST = 'MyTestLaptopWithAVeryLo';
  const seen = () => link.state().watches.find((w) => w.id === sim.id);

  // -- the regular beacon: right words, right port, every interval
  await until(() => sim.beacons.length >= 3, 2000, 'three beacons');
  for (const b of sim.beacons) eq(b.text, `DIYWATCH 2 ${port} ${HOST} ${laptopId}`, 'beacon format');
  ok(HOST.length === 23 && !/\s/.test(HOST), 'host name: no spaces, 23 characters at most');

  // -- hello -> the laptop answers that watch directly, at once (the regular beacon is switched off for this)
  targets = [];
  await sleep(300); sim.beacons.length = 0; await sleep(300);
  eq(sim.beacons.length, 0, 'no beacons while nobody is targeted');
  eq(link.state().watches.length, 0, 'no watch heard yet');
  await sim.sendHello();
  await until(() => sim.beacons.length === 1, 1000, 'the direct beacon');
  eq(sim.beacons[0].text, `DIYWATCH 2 ${port} ${HOST} ${laptopId}`);
  ok(seen() && seen().found && !seen().linked && seen().name === 'diywatch' && seen().ip === '127.0.0.1', 'the watch counts as found, not linked');
  ok(events.some(([ev]) => ev === 'watch') || (await until(() => events.some(([ev]) => ev === 'watch'), 1000, 'a page event')), 'the page hears about it');
  // junk on the hello port gets no answer
  const junk = dgram.createSocket('udp4');
  for (const text of ['DIYWATCH? 1 diywatch old -', 'x'.repeat(400), 'DIYWATCH? 2 bad name here -']) await new Promise((r) => junk.send(Buffer.from(text), helloPort, '127.0.0.1', r));
  await sleep(250); junk.close();
  eq(sim.beacons.length, 1, 'junk hellos are ignored');

  // -- a watch that isn't linked learns nothing
  let r = await sim.pollW();
  eq([r.status, r.text], [200, `host=${HOST}\npaired=0`], 'unlinked /w: host and paired=0 only');
  ok(/^text\/plain/.test(r.headers['content-type']) && r.headers['content-length'] === String(r.text.length) && !('access-control-allow-origin' in r.headers), 'plain text, a Content-Length, no CORS header');
  r = await sim.pollW({ sig: 'ab'.repeat(16) });
  eq(r.text, `host=${HOST}\npaired=0`, 'a made-up signature changes nothing');
  r = await sim.pollW({ id: 'somebody-else' });
  eq(r.text, `host=${HOST}\npaired=0`);
  eq(link.state().watches.map((w) => w.id), [sim.id], 'a /w request never adds a watch to the list (only a hello does)');
  // a found watch that stops saying hello but keeps asking from the same address still counts as found; the same
  // request from another address changes nothing
  clock += 25e3;
  ok(!seen().found, 'quiet for 25 s: not found');
  await sim.pollW({ from: '127.0.0.2' });
  ok(!seen().found && seen().ip === '127.0.0.1', 'an unsigned /w from somewhere else: nothing changes');
  await sim.pollW();
  ok(seen().found && seen().ip === '127.0.0.1', 'from its own address: found again');
  await rejects(link.status(sim.id), 'not-linked', 'no key = no calls to the watch');
  await rejects(link.screen(sim.id), 'not-linked');
  await rejects(link.status('nobody'), 'unknown');
  eq(sim.requests.length, 0, 'and nothing was sent to it');

  // -- linking is refused on a network that isn't trusted (nothing is sent, so the key never travels)
  trusted = false;
  await rejects(link.pair(sim.id), 'untrusted', 'no linking on an untrusted network');
  eq(sim.requests.filter((x) => x.path === '/api/pair').length, 0);
  ok(link.state().trusted === false && link.state().network === 'Some Cafe Wi-Fi');
  trusted = true;

  // -- linking needs the Laptop app open on the watch
  sim.appOpen = false;
  await rejects(link.pair(sim.id), 'open', '423: open the Laptop app first');
  sim.appOpen = true;

  // -- linking end to end: check code on both sides, key kept only after a signed call works
  let p = link.pair(sim.id);
  await until(() => sim.pending && link.state().pairing && link.state().pairing.code, 1000, 'the link request');
  eq(sim.pending.id, laptopId); eq(sim.pending.name, HOST);
  eq(link.state().pairing.code, sim.pending.code, 'both sides show the same 4-digit check code');
  ok(/^\d{4}$/.test(sim.pending.code) && link.state().pairing.id === sim.id && link.state().pairing.left > 0);
  await sleep(200);
  ok(!seen().linked && !store.watches.some((w) => w.key), 'still pending: not shown as linked, no key saved');
  await rejects(link.pair(sim.id), 'busy', 'one link at a time');
  sim.accept();
  eq(await p, { ok: true });
  eq(sim.paired, laptopId);
  eq(store.watches.find((w) => w.id === sim.id).key, sim.key, 'the key is saved once the watch proved it has it');
  ok(seen().linked && seen().mine && link.state().pairing === null, 'linked');
  ok(sim.requests.some((x) => x.path === '/api/time' && x.status === 200 && x.signed) && sim.times.length === 1, 'the proof was a signed call only a linked watch accepts (/api/time)');
  ok(!JSON.stringify(link.state()).includes(sim.key) && !JSON.stringify(events).includes(sim.key), 'the key never reaches the page');

  // -- /w for the linked watch (v2.2). The first request carries no nonce (the watch holds none yet): the short
  //    "ask again" answer, no numbers, and nothing about the watch is taken from it
  const AGAIN = ['host', 'paired', 'again', 'nonce', 't', 'rsig'];
  const seenBefore = seen().seen;
  await sleep(5);
  let a = await sim.pollW({ once: true, wb: 5 });
  eq([Object.keys(a.kv), a.kv.host, a.kv.paired, a.kv.again, a.sent.last], [AGAIN, HOST, '1', '1', ''], 'no nonce in the request: the short signed answer');
  ok(a.signedByLaptop && L.NONCE_RE.test(a.kv.nonce) && a.text.length < 200 && a.headers['content-length'] === String(a.text.length), 'signed (rsig last), with a Content-Length');
  ok(seen().battery === null && seen().seen === seenBefore, 'a stale request changes nothing about the watch');
  const held = a.kv.nonce;
  a = await sim.pollW({ once: true, last: '' });
  eq([a.kv.again, a.kv.nonce], ['1', held], 'asking again without it: the same nonce, never a new one');
  a = await sim.pollW({ once: true, last: 'f'.repeat(16) });
  eq([a.kv.again, a.kv.nonce], ['1', held], 'nor with a wrong one');
  // ...then, with that nonce: everything, signed by the laptop
  r = await sim.pollW();
  ok(!r.first && r.sent.last === held, 'the next request carries the nonce and is answered in full straight away');
  eq(Object.keys(r.kv), [...L.VITALS, 'paired', 'nonce', 't', 'rsig'], 'all values + paired + nonce + t + rsig');
  eq([r.kv.host, r.kv.cpu, r.kv.ram, r.kv.ramu, r.kv.ramt, r.kv.disk, r.kv.diskf, r.kv.bat, r.kv.plug, r.kv.batl, r.kv.rx, r.kv.tx, r.kv.up, r.kv.procs, r.kv.top, r.kv.win, r.kv.song, r.kv.artist, r.kv.play, r.kv.vol, r.kv.paired],
    [HOST, '12', '48', '15.3', '31.9', '71', '120.4', '88', '1', '-1', '12', '3', '123456', '211', 'chrome', 'Secret plans Notes', 'Test Song', 'Someone', '1', '40', '1']);
  ok(L.NONCE_RE.test(r.kv.nonce) && Math.abs(+r.kv.t - (Date.now() + clock) / 1000) < 5, 'a fresh nonce and the time');
  ok(r.signedByLaptop && L.SIG_RE.test(r.kv.rsig), 'rsig checks out on the watch side');
  eq(r.kv.rsig, crypto.createHmac('sha256', Buffer.from(sim.key, 'hex')).update(`r|${sim.id}|${r.sent.c}|` + r.text.slice(0, r.text.lastIndexOf('rsig='))).digest('hex').slice(0, 32), 'rsig = HMAC over r|id|c| + everything before the rsig line');
  ok(r.text.length < 2000 && r.headers['content-length'] === String(r.text.length) && !r.headers['transfer-encoding'] && !r.text.includes('\r') && r.text.split('\n').every((l) => /^[a-z]+=[\x20-\x7e]*$/.test(l) && l.length < 80), 'one short ASCII key=value per line, "\\n" only, under 2000 bytes, not chunked');
  const n1 = r.kv.nonce;
  ok(n1 !== held, 'a full answer changes the nonce');
  r = await sim.pollW();
  ok(r.kv.nonce !== n1 && r.sent.last === n1 && !r.first, 'a new nonce with every full answer');
  // the challenge: missing or malformed = the "not linked" answer, even with the right key
  r = await sim.pollW({ c: null });
  eq(r.text, `host=${HOST}\npaired=0`, 'a good signature without a challenge learns nothing');
  r = await sim.pollW({ c: 'short' });
  eq(r.text, `host=${HOST}\npaired=0`, 'nor with a short one');
  r = await sim.pollW({ c: 'ABCDEF0123456789' });
  eq(r.text, `host=${HOST}\npaired=0`, 'nor with capitals');
  // -- a request played back. "captured" is a real, fully answered request, word for word (as someone listening on
  //    the Wi-Fi would have it); "forged" is the same with the unsigned parts changed.
  r = await sim.pollW({ c: 'aaaabbbbccccdddd', wu: 777 });
  ok(r.signedByLaptop && !r.first && r.kv.cpu === '12', 'the real one is answered in full');
  const captured = r.sent.path, forged = captured.replace('n=diywatch', 'n=evil').replace('wb=82', 'wb=5');
  ok(forged !== captured && forged.includes('n=evil') && forged.includes('wb=5'));
  ok(seen().found && seen().battery === 82 && seen().rssi === -58 && seen().fw === '1.2.0' && seen().charging === false && seen().uptime >= 100, 'the watch\'s own numbers are remembered');
  const frozen = () => { const w = seen(); return [w.ip, w.name, w.battery, w.seen, w.linked]; };
  let was = frozen();
  // played back at once: the challenge is remembered (the last 64), so it gets the "not linked" answer
  eq((await raw(port, 'GET', captured)).text, `host=${HOST}\npaired=0`, 'a replayed /w gets nothing');
  eq((await raw(port, 'GET', forged, { localAddress: '127.0.0.2' })).text, `host=${HOST}\npaired=0`, 'nor from another address');
  eq(frozen(), was, 'and nothing changed');
  // played back later, when the challenge has dropped out of the last 64: its nonce is long out of date, so it gets
  // the short "ask again" answer: no numbers, and the watch's address, name, battery and "last seen" stay as they were
  for (let i = 0; i < 66; i++) await sim.pollW();
  was = frozen();
  const current = sim.laptopNonce;
  let old = await raw(port, 'GET', forged, { localAddress: '127.0.0.2' });
  eq(Object.keys(L.parseBody(old.text)), AGAIN, 'an old request played back: no numbers');
  ok(!/cpu=|ram=|song=|win=|top=/.test(old.text) && L.parseBody(old.text).nonce === current, 'only "ask again", with the nonce the laptop holds (not a new one)');
  eq(frozen(), was, 'the address did not move to 127.0.0.2, and name / battery / last seen are untouched');
  r = await sim.pollW();
  ok(r.signedByLaptop && !r.first && r.sent.last === current, 'the real watch carries on as if nothing happened');
  r = await sim.pollW({ sig: 'ab'.repeat(16) });
  eq(r.text, `host=${HOST}\npaired=0`, 'linked watch id + wrong signature: nothing');

  // -- an untrusted network: the linked watch is still answered, without the window title and busiest program
  trusted = false;
  r = await sim.pollW();
  ok(r.kv.paired === '1' && r.signedByLaptop && !('win' in r.kv) && !('top' in r.kv) && r.kv.song === 'Test Song', 'untrusted: no win / top');
  // ...and nobody else is answered at all: the connection is closed without a word (more of this in guardChecks)
  ok((await raw(port, 'GET', '/')).dropped && (await raw(port, 'GET', '/w?id=stranger')).dropped && (await raw(port, 'POST', '/w')).dropped, 'untrusted: no answer for anything unsigned');
  ok(await sim.pollW({ sig: 'ab'.repeat(16) }).then(() => false, () => true), 'untrusted: a wrong signature gets no answer either');
  sim.beacons.length = 0;
  await sim.sendHello();
  await until(() => sim.beacons.length === 1, 1000, 'the quiet beacon');
  eq(sim.beacons[0].text, `DIYWATCH 2 ${port} - ${laptopId}`, 'untrusted: the linked watch\'s hello gets a beacon without the laptop\'s name');
  r = await sim.pollW();
  eq(r.kv.host, HOST, 'the watch gets the name from the signed answer');
  trusted = true;

  // -- buttons on the watch
  r = await sim.pollW();
  const nonce = r.kv.nonce;
  r = await sim.cmd('next');
  eq([r.status, r.kv.ok], [200, '1']);
  ok(L.NONCE_RE.test(r.kv.nonce) && r.kv.nonce !== nonce, 'the answer carries the next nonce');
  await until(() => ran.length === 1, 500, 'the action');
  eq(ran, ['next']);
  r = await sim.cmd('next', { nonce }); // the same nonce again, correctly signed
  eq([r.status, r.text], [403, 'ok=0'], 'a replay is refused');
  eq(sim.laptopNonce, '', 'the watch does not take a nonce from a /cmd answer (it is not signed)');
  const after = await sim.pollW(); // the watch holds no nonce now: "ask again" with the new one, then the full answer
  ok(after.first && after.first.sent.last === '' && after.first.kv.again === '1' && after.sent.last === after.first.kv.nonce && after.kv.cpu === '12', 'after a button: one short answer with the new nonce, then the numbers');
  ok(L.NONCE_RE.test(sim.laptopNonce) && sim.laptopNonce !== nonce && after.first.kv.nonce !== nonce, 'and that nonce is a new one');
  r = await sim.cmd('reboot');
  eq(r.status, 403, 'a button that doesn\'t exist is refused');
  r = await sim.cmd('lock', { sig: 'cd'.repeat(16) });
  eq([r.status, r.text], [403, 'ok=0'], 'a wrong signature is refused');
  await sleep(50);
  eq(ran, ['next'], 'and none of those ran anything');
  for (const c of L.CMDS) { await sim.pollW(); r = await sim.cmd(c); eq(r.kv.ok, '1', c); }
  await until(() => ran.length === 1 + L.CMDS.length, 500, 'all buttons');
  eq(ran.slice(1), L.CMDS);

  // -- other addresses, other methods
  eq((await raw(port, 'GET', '/')).status, 404); eq((await raw(port, 'GET', '/w.json')).status, 404, 'any other path: 404');
  eq((await raw(port, 'POST', '/w?id=x')).status, 405, 'GET only');
  for (const p of ['/w?id=', '/cmd?id=']) { const long = await raw(port, 'GET', p + 'a'.repeat(1100)); ok(long.dropped, 'an address over 1 KB is ignored: ' + p); }
  ok((await raw(port, 'GET', '/w?id=' + 'a'.repeat(900))).status === 200, 'a normal-sized one is answered');

  // -- calling the watch: signed, one nonce per call
  sim.requests.length = 0; sim.accepted.length = 0; sim.times.length = 0;
  const st = await link.status(sim.id);
  ok(st.battery === 82 && st.screen === true && st.fw === '1.2.0' && st.wifi.rssi === -58 && !('nonce' in st), 'status');
  await link.notify(sim.id, 'Hëllo', 'Tea time & biscuits = good');
  eq(sim.notes, [{ title: 'Hello', body: 'Tea time & biscuits = good', src: 'HYPERSPACE' }], 'notify (plain ASCII, values with & and = survive the signature)');
  await link.buzz(sim.id, 'double'); eq(sim.buzzes, ['double']);
  await rejects(link.buzz(sim.id, 'earthquake'), 'bad');
  await link.wake(sim.id); await link.find(sim.id); await link.setTime(sim.id);
  eq([sim.wakes, sim.finds, sim.times.length], [1, 1, 1]);
  ok(Math.abs(sim.times[0] - (Date.now() + clock) / 1000) < 5, 'the time sent is now, in UTC seconds');
  const pic = await link.screen(sim.id);
  ok(Buffer.isBuffer(pic) && pic.length === 108578 && pic.equals(sim.screenBytes()), 'the screen picture: exactly 108578 bytes, unchanged');
  const rgba = new Uint8ClampedArray(233 * 233 * 4); L.rgb565ToRgba(pic, rgba);
  eq([[...rgba.slice(0, 3)], [...rgba.slice((116 * 233 + 116) * 4, (116 * 233 + 116) * 4 + 3)]], [[0, 0, 0], [255, 255, 255]], 'outside the round face is black; the middle is drawn');
  await link.status(sim.id); // the nonce from the picture's X-Nonce header works for the next call
  eq(sim.requests.map((x) => `${x.path} ${x.status}`), ['/api/status 200', '/api/notify 200', '/api/buzz 200', '/api/wake 200', '/api/find 200', '/api/time 200', '/api/screen 200', '/api/status 200'], 'no refusals, no extra hellos');
  ok(sim.requests.every((x) => x.signed) && new Set(sim.accepted).size === 8, 'every call signed with its own nonce');
  // the watch restarted, so our nonce is stale: 403, ask hello for a new one, try once more
  sim.requests.length = 0; sim.staleNonce();
  ok((await link.status(sim.id)).battery === 82);
  eq(sim.requests.map((x) => `${x.path} ${x.status}`), ['/api/status 403', '/api/hello 200', '/api/status 200'], '403, then hello, then it works');
  // several things at once (the page's picture, status and a button): queued one by one, nothing refused
  sim.requests.length = 0;
  const many = await Promise.all([link.screen(sim.id), link.status(sim.id), link.buzz(sim.id, 'tick'), link.screen(sim.id), link.status(sim.id), link.wake(sim.id)]);
  ok(many.length === 6 && sim.requests.length === 6 && sim.requests.every((x) => x.status === 200), 'six calls at once: no 403s');
  // a signature for one thing can't be used for another (the watch checks the values too)
  ok(!L.verify(sim.key, L.msgApi('/api/notify', sim.nonce, { title: 'Hello', body: 'pay me' }), L.sign(sim.key, L.msgApi('/api/notify', sim.nonce, { title: 'Hello', body: 'hi' }))));

  // -- restart: the link is still there
  link.stop();
  ok(saves.length > 0 && store.watches[0].key === sim.key);
  link = make();
  const again = await link.start();
  eq(again.laptopId, laptopId, 'same laptop id after a restart');
  ok(again.watches[0].id === sim.id && again.watches[0].linked, 'still linked after a restart');
  // (the old port is gone; the watch learns the new one from the next beacon)
  await sim.sendHello();
  await until(() => sim.laptop && sim.laptop.port === link.ports().http, 1000, 'the new beacon');
  // HYPERSPACE restarted: nothing of the old nonce or the remembered challenges is left. A request recorded before
  // the restart, played back now, still gets no numbers and moves nothing.
  const port2 = link.ports().http;
  was = frozen();
  old = await raw(port2, 'GET', forged, { localAddress: '127.0.0.2' });
  eq(Object.keys(L.parseBody(old.text)), AGAIN, 'after a restart an old request gets "ask again", never the numbers');
  eq(frozen(), was, 'and the watch\'s address, name, battery and last seen are untouched');
  r = await sim.pollW();
  ok(r.signedByLaptop && r.first && r.first.kv.nonce === L.parseBody(old.text).nonce && r.kv.cpu === '12', 'and the watch is answered again (one "ask again", with the same nonce, then the numbers)');
  ok((await link.status(sim.id)).battery === 82, 'and the laptop can call it again');
  // a connection that says nothing is closed within 5 s
  const idleStart = Date.now();
  const idle = new Promise((resolve) => { const sock = require('net').connect(link.ports().http, '127.0.0.1'); sock.on('error', () => {}); sock.on('close', () => resolve(Date.now() - idleStart)); });

  // -- nothing unsigned can move a linked watch or unlink it
  was = frozen();
  const liar = dgram.createSocket('udp4');
  await new Promise((res) => liar.bind(0, '127.0.0.2', res));
  for (const to of ['', 'deadbeef', laptopId]) await new Promise((res) => liar.send(Buffer.from(L.hello('evil', sim.id, to), 'ascii'), helloPort, '127.0.0.1', () => res()));
  await sleep(150); liar.close();
  eq(frozen(), was, 'a hello (not signed) from another address: still linked, same address, same name');
  ok(!seen().elsewhere);
  eq((await raw(port2, 'GET', `/w?id=${sim.id}&n=evil&fw=9.9.9&wb=1&wc=0&wr=-1&wu=5&c=${L.newNonce()}&last=`, { localAddress: '127.0.0.2' })).text, `host=${HOST}\npaired=0`);
  eq(frozen(), was, 'an unsigned /w from another address: the same');
  sim.requests.length = 0;
  ok((await link.status(sim.id)).battery === 82 && sim.requests.length === 1, 'and calls still go to the real watch');
  // only a fully answered signed request moves the address
  r = await sim.pollW({ from: '127.0.0.2' });
  ok(r.signedByLaptop && seen().ip === '127.0.0.2', 'the watch itself asking from a new address: that address is taken');
  r = await sim.pollW();
  eq(seen().ip, '127.0.0.1');

  // -- a watch whose key is kept here is never given a new one: FORGET first (nothing is sent)
  sim.requests.length = 0;
  await rejects(link.pair(sim.id), 'has-key', 'no linking over an existing link');
  eq(sim.requests.length, 0, 'the watch was not even asked');
  eq(store.watches[0].key, sim.key);
  // -- forget: the watch is told, the key is dropped
  const gone = await link.forget(sim.id);
  eq(gone, { ok: true, told: true });
  ok(sim.paired === '' && sim.key === '' && !store.watches[0].key && !seen().linked && !seen().mine, 'forgotten on both sides');
  r = await sim.pollW();
  eq(r.text, `host=${HOST}\npaired=0`);
  // -- linked to another laptop
  sim.paired = 'deadbeef'; sim.key = L.newKey();
  await sim.sendHello(); await sleep(60);
  ok(seen().elsewhere && !seen().linked);
  await rejects(link.pair(sim.id), 'other', '409 from a watch that belongs to another laptop');
  // -- forgotten here, but the watch still holds its old link to this laptop: saying so in a hello does not link it
  sim.paired = laptopId;
  await sim.sendHello(); await sleep(60);
  ok(!seen().linked && !seen().mine && !seen().elsewhere, 'a hello naming this laptop is not a link');
  await rejects(link.pair(sim.id), 'stale', '409 from a watch that still holds an old link to this laptop');
  ok(/Forget this laptop/.test(L.why('stale')));
  sim.paired = ''; sim.key = '';
  await sim.sendHello(); await sleep(60);
  // -- a watch that only SAYS it is linked (hello names this laptop) but never took the key: not linked. An unlinked
  //    watch answers /api/status without looking at the signature, so the proof is /api/time, which it refuses.
  sim.helloLies = true;
  sim.requests.length = 0;
  p = link.pair(sim.id);
  await until(() => sim.pending, 1000, 'the request');
  await rejects(p, 'pair-timeout', 'saying "linked" in hello is not enough');
  ok(sim.requests.some((x) => x.path === '/api/time' && x.status === 403) && !sim.requests.some((x) => x.path === '/api/time' && x.status === 200), 'the signed /api/time proof was refused');
  ok(!store.watches[0].key && !link.isLinked(sim.id), 'so no key was kept');
  sim.helloLies = false; sim.decline();
  // -- nobody taps Yes: it gives up, and no key is kept; cancel works too
  p = link.pair(sim.id);
  await until(() => sim.pending, 1000, 'the request');
  await rejects(p, 'pair-timeout', 'nobody tapped Yes');
  ok(!store.watches[0].key && link.state().pairing === null);
  sim.decline();
  p = link.pair(sim.id);
  await until(() => sim.pending, 1000, 'the request');
  link.pairCancel();
  await rejects(p, 'cancelled');
  sim.decline();
  // the network stops being trusted while the code is on screen: linking stops, and no key is kept
  p = link.pair(sim.id);
  await until(() => sim.pending && link.state().pairing && link.state().pairing.code, 1000, 'the check code');
  trusted = false;
  await rejects(p, 'untrusted', 'linking stops when the network is no longer trusted');
  ok(!store.watches[0].key && !link.isLinked(sim.id) && link.state().pairing === null, 'and nothing was kept');
  trusted = true;
  sim.decline();
  // -- link again, then forget while the watch is off: forgotten here, and the caller is told the watch wasn't
  p = link.pair(sim.id);
  await until(() => sim.pending, 1000, 'the request'); sim.accept();
  eq(await p, { ok: true });
  r = await sim.pollW(); ok(r.signedByLaptop);

  // -- what answers a call is not signed, so nothing in it is kept, and it does not make the watch "found"
  let rec = JSON.stringify(seen());
  sim.battery = 7;
  eq((await link.status(sim.id)).battery, 7, 'the page gets the answer');
  eq(JSON.stringify(seen()), rec, 'but the watch on record is unchanged (battery, last seen)');
  sim.battery = 82;
  clock += 91e3;
  ok(!seen().found, '90 s without a signed request: not found, whatever answers at that address');
  await rejects(link.status(sim.id), 'nowhere', 'and no longer called');
  await rejects(link.notify(sim.id, 'Hi', 'secret'), 'nowhere', 'no message is sent to an address the watch has not just proved');
  // -- a nonce that has been lying around for 2 minutes is dead (a request that never arrived can't be used hours later)
  r = await sim.pollW(); const oldNonce = r.kv.nonce;
  ok(r.signedByLaptop && seen().found);
  clock += 121e3;
  ran.length = 0;
  r = await sim.cmd('next', { nonce: oldNonce });
  eq([r.status, ran], [403, []], 'a button signed with a 2-minute-old nonce is refused');
  r = await sim.pollW({ once: true, last: oldNonce });
  ok(r.signedByLaptop && r.kv.again === '1' && r.kv.nonce !== oldNonce && !('cpu' in r.kv), 'a /w carrying it gets "ask again" with a NEW nonce, no numbers');
  r = await sim.pollW();
  ok(r.signedByLaptop && !r.first && r.kv.cpu === '12', 'and the watch carries on with the new one');

  // -- 10 wrong signatures from one address in 10 minutes: that address is ignored for 10 minutes (run last)
  clock += 11 * 60e3; // earlier wrong signatures in this test are older than the window now
  r = await sim.pollW(); const live = r.kv.nonce;
  for (let i = 0; i < 30; i++) await sim.pollW({ id: 'stranger-' + (i % 3) }); // unlinked watches asking is not an attack
  for (let i = 1; i <= 5; i++) { r = await sim.cmd('lock', { sig: 'ef'.repeat(16) }); eq(r.status, 403, `wrong /cmd signature ${i}`); }
  for (let i = 1; i <= 5; i++) { r = await sim.pollW({ sig: 'ef'.repeat(16) }); eq(r.text, `host=${HOST}\npaired=0`, `wrong /w signature ${i}`); } // these count too
  ok(await sim.cmd('play', { nonce: live }).then(() => false, () => true), 'after 10, that address gets no answer at all');
  ok(await sim.pollW().then(() => false, () => true), 'not even for /w');
  clock += 9 * 60e3;
  ok(await sim.pollW().then(() => false, () => true), 'still ignored after 9 minutes');
  clock += 61e3;
  r = await sim.pollW();
  ok(r.signedByLaptop, 'answered again after 10 minutes');
  ok(!ran.includes('lock') || ran.filter((c) => c === 'lock').length === 1, 'none of the wrong ones ran');

  const idleMs = await idle;
  ok(idleMs < 6500, `a silent connection was closed after ${idleMs} ms (5 s at most)`);

  // -- the watch goes away: calls fail quickly and plainly, forget still works here
  sim.close();
  await rejects(link.status(sim.id), 'silent', 'no watch: "didn\'t answer"');
  eq(await link.forget(sim.id), { ok: true, told: false });
  ok(!store.watches[0].key);
  link.stop();
}

// ---------- 2b. the guards (link.js), with hand-made requests: what a stranger on the network can and cannot do ----------
async function guardChecks() {
  const K = crypto.randomBytes(32).toString('hex'), ME = 'a1b2c3d4';
  const helloPort = await freeUdpPort();
  const heard = [];
  const ears = dgram.createSocket('udp4'); // stands where the watch listens for beacons
  ears.on('message', (m) => heard.push(m.toString('latin1')));
  await new Promise((res) => ears.bind(0, '127.0.0.1', res));
  const voice = dgram.createSocket('udp4'), far = dgram.createSocket('udp4');
  await new Promise((res) => voice.bind(0, '127.0.0.1', res));
  await new Promise((res) => far.bind(0, '127.0.0.2', res));
  const hello = (name, id, to, sock = voice) => new Promise((res) => sock.send(Buffer.from(L.hello(name, id, to), 'ascii'), helloPort, '127.0.0.1', () => res()));
  let trusted = true, targets = [], allow = (ip) => ip.startsWith('127.'), clock = 0, adapters = 'cafe';
  let store = { laptopId: ME, watches: [{ id: 'mine', name: 'diywatch', key: K, ip: '127.0.0.1', seen: 1000, fw: '1.2.0' },
    ...[1, 2, 3, 4, 5, 6].map((i) => ({ id: 'old-' + i, name: 'w' + i, ip: '127.0.0.1', seen: i }))] };
  const link = Link.create({ bind: '127.0.0.1', httpPort: 0, httpTries: 1, helloPort, beaconPort: ears.address().port, watchPort: 1, targets: () => targets, beaconEvery: 60, reqTimeout: 300,
    hostname: 'PC', vitals: () => ({ cpu: 7, top: 'chrome', win: 'Secret plans', song: 'Song' }), trusted: () => trusted, addrOk: (ip) => allow(ip), lockTable: 3, now: () => Date.now() + clock, netId: () => adapters,
    load: () => store, save: (s) => { store = JSON.parse(JSON.stringify(s)); } });
  await link.start();
  const port = link.ports().http;
  const list = () => link.state().watches, ids = () => list().map((w) => w.id), mine = () => list().find((w) => w.id === 'mine');

  // -- found-but-not-linked watches: 4 at most, only from hellos, and a linked watch is never pushed out
  ok(ids().length === 5 && mine().linked && !ids().includes('old-5') && !ids().includes('old-6'), 'from disk: the linked watch and at most 4 others');
  for (let i = 1; i <= 7; i++) { await hello('new', 'new-' + i, ''); await sleep(15); }
  await sleep(120);
  eq(ids().filter((id) => id !== 'mine').sort(), ['new-4', 'new-5', 'new-6', 'new-7'], 'seven new watches said hello: the newest 4 are kept');
  ok(mine().linked, 'and the linked watch is still there');
  eq(heard, Array(7).fill(`DIYWATCH 2 ${port} PC ${ME}`), 'each hello got its direct beacon');
  // -- a hello is not signed: for the linked watch it gets a beacon back and changes nothing
  const still = () => { const w = mine(); return [w.linked, w.found, w.ip, w.name, w.seen, w.elsewhere]; };
  let was = still();
  for (const to of ['', 'deadbeef', ME]) await hello('evil', 'mine', to, far);
  await sleep(120);
  eq(still(), was, 'hellos naming the linked watch: still linked, same address and name, not even "found"');
  ok(mine().linked && !mine().found && mine().ip === '127.0.0.1');

  // -- a network that isn't trusted: silence
  targets = ['127.0.0.1']; heard.length = 0;
  await until(() => heard.length >= 2, 1000, 'the regular beacon on a trusted network');
  trusted = false;
  await sleep(150); heard.length = 0; await sleep(350);
  eq(heard, [], 'untrusted: no regular beacon at all');
  await hello('diywatch', 'stranger', ''); await hello('new', 'new-7', ME); await hello('diywatch', 'mine', ''); await hello('diywatch', 'mine', 'deadbeef');
  await sleep(150);
  eq(heard, [], 'untrusted: hellos are ignored (a stranger, a known unlinked watch, the linked watch not naming this laptop)');
  ok(!ids().includes('stranger'), 'and no watch is added to the list');
  await hello('diywatch', 'mine', ME);
  await until(() => heard.length === 1, 1000, 'the one answer');
  eq(heard[0], `DIYWATCH 2 ${port} - ${ME}`, 'untrusted: only the linked watch naming this laptop is answered, with "-" in place of the laptop\'s name');
  eq(L.parseBeacon(heard[0]), { port, host: '-', laptopId: ME });
  // calling out: the address on file is from somewhere else (home), so on this network nothing is sent to it. ("nowhere"
  // = stopped before any connection; "silent" = the call went out and nobody answered: this test has no watch listening)
  await rejects(link.status('mine'), 'nowhere', 'untrusted: no call to an address the watch has not just proved it holds here');
  await rejects(link.screen('mine'), 'nowhere');
  // http: nothing unsigned gets a single byte
  const sigW = (v = {}) => { const c = v.c || L.newNonce(), wu = '500', last = v.last || '';
    return '/w?' + L.query({ id: 'mine', n: v.n || 'diywatch', fw: '1.2.0', wb: 82, wc: 0, wr: -58, wu, c, last, sig: v.sig || L.sign(K, L.msgW('mine', wu, c, last)) }); };
  const cmdBad = '/cmd?id=mine&do=lock&nonce=' + '0'.repeat(16) + '&sig=' + 'ab'.repeat(16);
  for (const [m, p] of [['GET', '/'], ['GET', '/w'], ['GET', '/w?id=mine'], ['GET', '/w?id=stranger&n=x'], ['GET', '/w?id=new-7&n=new'], ['POST', '/w?id=mine'], ['GET', '/nothing'], ['GET', cmdBad], ['GET', sigW({ sig: 'ab'.repeat(16) })], ['GET', sigW({ c: 'short' })]])
    ok((await raw(port, m, p)).dropped, `untrusted: ${m} ${p.slice(0, 24)} gets no answer`);
  eq(await bare(port, 'GET /w?id=stranger HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n'), '', 'not one byte (no "host=", no "paired=0")');
  // the linked watch with a correct signature is still served: "ask again" first (no nonce yet), then the numbers
  let a = await raw(port, 'GET', sigW());
  const kv = L.parseBody(a.text);
  eq([a.status, Object.keys(kv)], [200, ['host', 'paired', 'again', 'nonce', 't', 'rsig']], 'untrusted: the linked watch still gets its signed answer');
  ok(!mine().found, 'and that stale request did not mark the watch as seen');
  const c1 = L.newNonce();
  a = await raw(port, 'GET', sigW({ last: kv.nonce, c: c1 }));
  const full = L.parseBody(a.text), cut = a.text.lastIndexOf('rsig=');
  ok(full.cpu === '7' && full.song === 'Song' && full.paired === '1' && !('win' in full) && !('top' in full) && !('again' in full), 'then the numbers, without the window title and the busiest program');
  ok(L.verify(K, L.msgR('mine', c1, a.text.slice(0, cut)), full.rsig), 'signed for that request');
  ok(mine().found && mine().battery === 82, 'and now the watch counts as seen');
  ok((await raw(port, 'GET', sigW({ last: kv.nonce, c: c1 }))).dropped, 'untrusted: the same request played back gets no answer');
  ok((await raw(port, 'GET', sigW({ last: full.nonce }).replace(/&c=[0-9a-f]{16}/, ''))).dropped, 'untrusted: nor a request without a challenge');
  // calling out, again: the watch has now proved (fresh signed request) that it is at this address on this network
  await rejects(link.status('mine'), 'silent', 'untrusted: now the watch may be called');
  adapters = 'another network';
  await rejects(link.status('mine'), 'nowhere', 'untrusted: the adapters changed since that request: no call');
  adapters = 'cafe';
  await rejects(link.status('mine'), 'silent');
  clock += 91e3;
  await rejects(link.status('mine'), 'nowhere', 'untrusted: 90 s without a fresh signed request: no call');
  await rejects(link.pair('new-7'), 'untrusted', 'untrusted: no linking');
  trusted = true;

  // -- the Host line must be a plain IPv4 address (closes the web-page-in-a-browser road in)
  const hostTry = (h) => bare(port, `GET /w?id=x HTTP/1.1\r\n${h === null ? '' : `Host: ${h}\r\n`}Connection: close\r\n\r\n`);
  for (const h of ['127.0.0.1', '127.0.0.1:' + port, '192.168.1.20:8765']) ok(/^HTTP\/1\.1 200 /.test(await hostTry(h)), 'answered: Host ' + h);
  for (const h of [null, '', 'localhost', 'localhost:' + port, 'evil.example', 'evil.example:8765', '127.0.0.1.evil.example', '[::1]:' + port, '999.1.1.1', '127.1', '0x7f.0.0.1', '127.0.0.1:port', '127.0.0.1 evil.example'])
    eq(await hostTry(h), '', 'no answer: Host ' + JSON.stringify(h));
  eq(await bare(port, 'GET /w?id=x HTTP/1.0\r\n\r\n'), '', 'no answer without a Host line (old HTTP/1.0)');
  eq(await bare(port, 'GET /w?id=x HTTP/1.1\r\nHost: 127.0.0.1\r\nExpect: 100-continue\r\n\r\n'), '', 'no automatic "100 Continue" either');
  eq(await bare(port, 'GET /w?id=x HTTP/1.1\r\nHost: 127.0.0.1\r\nExpect: something\r\n\r\n'), '');
  ok((await raw(port, 'GET', '/w?id=x', { headers: { Host: 'evil.example' } })).dropped && (await raw(port, 'GET', '/w?id=x')).status === 200);

  // -- who the laptop will call: home-network addresses on its own subnets only
  await rejects(link.pair('mine'), 'has-key', 'a linked watch is never offered a new key');
  // (the watch asks, signed: "ask again" first, then for real. From then on it may be called for 90 s.)
  const proveHere = async (p) => { const a = await raw(p, 'GET', sigW()); const b = await raw(p, 'GET', sigW({ last: L.parseBody(a.text).nonce })); return L.parseBody(b.text); };
  // a trusted network too: an address the watch has not just proved it holds is never called
  await rejects(link.status('mine'), 'nowhere', 'trusted: no call to an address last proved long ago');
  ok((await proveHere(port)).cpu === '7');
  await rejects(link.status('mine'), 'silent', 'trusted: called once the watch has just asked');
  adapters = 'another trusted network';
  ok(!mine().found, 'trusted: the adapters changed since: not found');
  await rejects(link.status('mine'), 'nowhere', 'and not called, until the watch asks again');
  adapters = 'cafe';
  ok(mine().found);
  allow = () => false;
  await rejects(link.status('mine'), 'not-local', 'no call to an address that is not allowed');
  await rejects(link.pair('new-7'), 'not-local', 'and no key is offered to one');
  allow = (ip) => ip.startsWith('127.');
  // the real rule (no stand-in): this computer's own 127.0.0.1 is never called and its hellos are ignored
  const hp2 = await freeUdpPort();
  const real = Link.create({ bind: '127.0.0.1', httpPort: 0, httpTries: 1, helloPort: hp2, beaconPort: ears.address().port, targets: () => [], trusted: () => true, reqTimeout: 300,
    load: () => ({ laptopId: ME, watches: [{ id: 'mine', key: K, ip: '127.0.0.1', seen: 1 }, { id: 'loose', ip: '127.0.0.1', seen: 1 }, { id: 'far', key: K, ip: '203.0.113.5', seen: 1 }] }), save: () => {} });
  await real.start();
  targets = []; await sleep(150); heard.length = 0; // (the first link's regular beacon is off for this)
  await new Promise((res) => voice.send(Buffer.from(L.hello('diywatch', 'brand-new', ''), 'ascii'), hp2, '127.0.0.1', () => res()));
  await sleep(150);
  ok(heard.length === 0 && !real.hasWatch('brand-new'), 'real rule: a hello from 127.0.0.1 is ignored');
  await rejects(real.status('mine'), 'nowhere', 'real rule: an address from the file is not called');
  await rejects(real.status('far'), 'nowhere', 'real rule: nor a public one');
  const proved = await proveHere(real.ports().http);
  ok(proved.paired === '1' && !('win' in proved) && !('top' in proved), 'real rule: a signed request from an address outside the home network is answered, without the private lines');
  await rejects(real.status('mine'), 'not-local', 'real rule: even a watch that has just asked from 127.0.0.1 is not called there');
  eq(await bare(real.ports().http, 'GET /w?id=stranger HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n'), '', 'real rule: an unsigned request from outside the home network gets no answer, trusted or not');
  await rejects(real.pair('loose'), 'not-local', 'real rule: no key offered to 127.0.0.1');
  real.stop();

  // -- the lockout table is full: only the oldest entry makes room (it used to forget every lock at once)
  const bad = (from) => raw(port, 'GET', cmdBad, { localAddress: from });
  for (const from of ['127.0.0.2', '127.0.0.3', '127.0.0.4']) {
    for (let i = 1; i <= 10; i++) eq((await bad(from)).status, 403);
    ok((await bad(from)).dropped, from + ' is ignored after 10 wrong signatures');
  }
  for (let i = 1; i <= 10; i++) await bad('127.0.0.5');
  ok((await bad('127.0.0.5')).dropped && (await bad('127.0.0.4')).dropped && (await bad('127.0.0.3')).dropped, 'a fourth locked address: the newer three stay locked');
  eq((await bad('127.0.0.2')).status, 403, 'only the oldest lock made room');
  ok(!JSON.stringify(link.state()).includes(K), 'the key never shows in what the page gets');
  link.stop(); ears.close(); voice.close(); far.close();
}

// ---------- 3. the real page in a hidden window (electron only) ----------
async function pageChecks() {
  const { app, BrowserWindow, ipcMain } = require('electron');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-watch-test-'));
  app.setPath('userData', path.join(tmp, 'profile'));
  await app.whenReady();
  const helloPort = await freeUdpPort();
  const sim = await createSim({ helloPort, autoAccept: 500, helloEvery: 300 });
  const T = { http: 0, hello: helloPort, beacon: sim.beaconPort, watch: sim.httpPort, trust: 1, ran: [], link: { pairPoll: 100, httpPort: 0 } };
  let win = null;
  const api = require('./main.js').register({ dataDir: tmp, app, shared: {}, snapshot: false, watchTest: T,
    broadcast: (ev, data) => { if (win && !win.isDestroyed()) win.webContents.send('ev', ev, data); } });
  ok(Object.keys(api).every((k) => k.startsWith('watch')), 'every background call starts with "watch"');
  ipcMain.handle('api', (e, name, args) => api[name](...(args || [])));
  const url = (f) => 'file:///' + path.join(__dirname, f).replace(/\\/g, '/');
  fs.writeFileSync(path.join(tmp, 'preload.js'), `const { contextBridge, ipcRenderer } = require('electron'); const l = {};
    ipcRenderer.on('ev', (_e, ev, data) => (l[ev] || []).forEach((fn) => fn(data)));
    contextBridge.exposeInMainWorld('hs', { remote: false, call: (name, ...args) => ipcRenderer.invoke('api', name, args), on: (ev, fn) => { (l[ev] = l[ev] || []).push(fn); } });`);
  // (a hidden window reports itself as not visible, which would pause the screen copy: the test page says "visible")
  fs.writeFileSync(path.join(tmp, 'page.html'), `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${url('../../renderer/styles.css')}"><link rel="stylesheet" href="${url('page.css')}">
    <style>html, body, main { height: 100%; margin: 0; } main { padding: 12px; box-sizing: border-box; }</style>
    <main><section class="view active" id="view-watch"></section></main>
    <script>Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });</script>
    <script src="${url('logic.js')}"></script><script src="${url('page.js')}"></script>`);
  win = new BrowserWindow({ show: false, width: 1080, height: 600, webPreferences: { preload: path.join(tmp, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false } });
  win.webContents.setAudioMuted(true);
  const errors = [];
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errors.push(e.message); });
  await win.loadFile(path.join(tmp, 'page.html'));
  const js = (code) => win.webContents.executeJavaScript(code);
  const text = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
  const click = async (sel) => { // a real mouse click in the middle of the element
    const r = await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el || el.hidden || el.disabled) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
    assert.ok(r, 'cannot click ' + sel);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    await sleep(60);
  };
  const state = () => text('.wt-state b');

  await until(async () => (await state()) === 'FOUND · NOT LINKED', 5000, 'the page to show the watch as found');
  ok(await js(`document.querySelector('.wt-how').hidden`), 'the Wi-Fi hint is gone once a watch was heard');
  ok(/home Wi-Fi/.test(await text('.wt-note')) && /Open the Laptop app on your watch, then press LINK/.test(await text('.wt-note')), 'says: home Wi-Fi, open the Laptop app, press LINK');
  eq(await text('.wt-over'), 'NOT LINKED');
  ok(await js(`document.querySelector('[data-act=buzz]').disabled && document.querySelector('.wt-go').disabled`), 'buttons wait for a linked watch');
  ok(await js(`!document.querySelector('.wt-link').hidden && !document.querySelector('.wt-link').disabled`), 'LINK is ready');
  // a network that isn't trusted: LINK is switched off and says why
  T.trust = 0;
  await until(async () => (await text('.wt-note')).includes('Linking only works on a trusted Wi-Fi (your home network)'), 8000, 'the untrusted words');
  ok(await js(`!document.querySelector('.wt-link').hidden && document.querySelector('.wt-link').disabled`), 'untrusted: LINK is in view and switched off');
  ok(/PHONE LINK/.test(await text('.wt-note')), 'and it says where a network is trusted');
  eq((await api.watchPair(sim.id)).error, 'Linking only works on a trusted Wi-Fi (your home network)', 'the background side refuses too');
  T.trust = 1;
  await until(async () => /Open the Laptop app on your watch, then press LINK/.test(await text('.wt-note')) && (await js(`!document.querySelector('.wt-link').disabled`)), 9000, 'trusted again');
  ok(await js(`document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth`), 'one screen, no scrolling');

  await click('.wt-link');
  await until(async () => /^CODE \d{4} · \d+ s$/.test(await state()), 3000, 'the check code');
  const code = (await state()).slice(5, 9);
  eq(code, sim.pending ? sim.pending.code : L.checkCode(sim.key), 'the page shows the same check code as the watch');
  ok((await text('.wt-note')).includes(`Check the watch shows ${code}, then tap Yes on the watch.`));
  eq(await text('.wt-link'), 'CANCEL');
  await until(async () => (await state()) === 'FOUND · LINKED', 5000, 'linked');
  eq(sim.paired.length, 8);
  await until(async () => (await text('.wt-live')) === 'LIVE', 5000, 'the live screen copy');
  eq(await js(`[...document.querySelector('.wt-canvas').getContext('2d').getImageData(116, 116, 1, 1).data]`), [255, 255, 255, 255], 'the watch screen is drawn');
  eq(await text('.wt-over'), '');
  await sim.pollW(); // the watch reports its own battery and signal
  await until(async () => (await text('.wt-bat')) === '82%', 3000, 'battery');
  ok(/GOOD/.test(await text('.wt-sig')) && (await text('.wt-fw')) === '1.2.0' && (await text('.wt-seen')) === 'just now');
  ok(await js(`document.querySelector('.wt-link').hidden && !document.querySelector('.wt-forget').hidden`), 'LINK is gone, FORGET is there');
  const saved = fs.readFileSync(path.join(tmp, 'watch.json'), 'utf8');
  ok(saved.includes(sim.id) && !saved.includes(sim.key) && /"enc"/.test(saved) && !/"hex"/.test(saved), 'the key on disk is encrypted, not readable text');
  eq(await text('.wt-note'), '', 'nothing to say under a healthy link');

  await click('[data-act=buzz]'); await until(() => sim.buzzes.length === 1, 3000, 'buzz'); eq(sim.buzzes, ['double']);
  await until(async () => (await text('.wt-msg')) === 'BUZZED', 2000, 'BUZZED');
  await click('[data-act=find]'); await until(() => sim.finds === 1, 3000, 'find');
  const timesBefore = sim.times.length; // (linking itself set the clock once: that is the proof call)
  eq(timesBefore, 1);
  await click('[data-act=time]'); await until(() => sim.times.length === timesBefore + 1, 3000, 'time');
  await js(`document.querySelector('.wt-title').value = 'Dinner'; document.querySelector('.wt-text').value = 'Ready in 5 minutes'; 1`);
  await click('.wt-go'); await until(() => sim.notes.length === 1, 3000, 'message');
  eq(sim.notes[0], { title: 'Dinner', body: 'Ready in 5 minutes', src: 'HYPERSPACE' });
  await until(async () => (await text('.wt-msg')) === 'SENT' && (await js(`document.querySelector('.wt-text').value`)) === '', 2000, 'SENT');
  sim.screenOn = false;
  await until(async () => (await text('.wt-over')) === 'WATCH ASLEEP', 6000, 'asleep');
  const before = sim.requests.filter((x) => x.path === '/api/screen').length;
  await sleep(1300);
  ok(sim.requests.filter((x) => x.path === '/api/screen').length === before, 'no screen copies are fetched while the watch sleeps');
  await click('[data-act=wake]'); await until(() => sim.wakes === 1, 3000, 'wake');
  await until(async () => (await text('.wt-over')) === '', 6000, 'awake again');
  // the watch presses a button: it runs here (the test stand-in only writes it down)
  await sim.pollW(); eq((await sim.cmd('next')).kv.ok, '1');
  await until(() => T.ran.includes('next'), 1000, 'the watch button');

  // an untrusted network: one line says so
  T.trust = 0;
  await until(async () => /isn't one of your trusted Wi-Fi networks, so the watch gets less detail here/.test(await text('.wt-note')), 8000, 'the untrusted note');
  T.trust = 1;
  await until(async () => !/trusted/.test(await text('.wt-note')), 8000, 'trusted again');

  await click('.wt-forget'); eq(await text('.wt-forget'), 'CLICK AGAIN TO FORGET'); ok(sim.paired, 'one click does not forget');
  await click('.wt-forget');
  await until(async () => (await state()) === 'FOUND · NOT LINKED', 4000, 'forgotten');
  eq([sim.paired, sim.key], ['', '']);
  ok(!/"key"/.test(fs.readFileSync(path.join(tmp, 'watch.json'), 'utf8')), 'no key left on disk');
  // linking when the Laptop app is closed on the watch: the page says what to do
  sim.appOpen = false;
  await click('.wt-link');
  await until(async () => (await text('.wt-msg')) === 'Open the Laptop app on the watch first, then press LINK again.', 3000, 'the 423 words');
  ok(await js(`document.documentElement.scrollHeight <= innerHeight`), 'still one screen');
  // this computer can't encrypt (pretended): the link works for now, the key is NOT written, and the page says so
  sim.appOpen = true; T.noEncrypt = true;
  await until(() => js(`!document.querySelector('.wt-link').hidden && !document.querySelector('.wt-link').disabled`), 3000, 'LINK ready again');
  await click('.wt-link');
  await until(async () => (await state()) === 'FOUND · LINKED', 6000, 'linked without encryption');
  await until(async () => (await text('.wt-note')) === 'This link will be forgotten when HYPERSPACE closes.', 3000, 'the "forgotten when HYPERSPACE closes" words');
  const bareFile = fs.readFileSync(path.join(tmp, 'watch.json'), 'utf8');
  ok(bareFile.includes(sim.id) && !bareFile.includes(sim.key) && !/"key"|"enc"|"hex"/.test(bareFile), 'no key on disk at all, in any form');
  ok(await js(`document.documentElement.scrollHeight <= innerHeight`), 'still one screen');
  eq(errors, [], 'no errors in the page');
  sim.close(); win.destroy();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}

(async () => {
  const inElectron = !!process.versions.electron;
  try {
    logicChecks();
    await laptopChecks();
    const afterLogic = checks;
    await linkChecks();
    await guardChecks();
    const afterLink = checks;
    if (inElectron) await pageChecks();
    console.log(`watch: ${afterLogic} logic + laptop checks, ${afterLink - afterLogic} link checks${inElectron ? `, ${checks - afterLink} page checks` : ''}: all passed`);
    if (inElectron) require('electron').app.exit(0); else process.exit(0);
  } catch (e) {
    console.error(`watch: FAILED after ${checks} checks\n`, e);
    if (inElectron) require('electron').app.exit(1); else process.exit(1);
  }
})();
