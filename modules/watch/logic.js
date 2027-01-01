// WATCH module: the rules of the watch link (wire contract v2.2) in one place. Shared by the background side (link.js),
// the page, the watch simulator and the tests. No DOM and no Electron: it loads in the page as window.hsWatchLogic and
// in Node with require().
//
//   Finding each other (UDP, IPv4 broadcast)
//     laptop -> port 47800, every 3 s:   DIYWATCH 2 <httpPort> <hostName> <laptopId>
//     watch  -> port 47801:              DIYWATCH? 2 <watchName> <watchId> <pairedLaptopId or ->
//   Signatures: the first 16 bytes of HMAC-SHA256(key, message) as 32 lowercase hex characters, where key is the 32 raw
//   bytes of the 64-hex pairing key.
//     /w request        w|<watchId>|<wu>|<c>|<last>       c = 16 hex the watch makes up for each request (a challenge);
//                                                         last = the command nonce the watch holds right now, or nothing
//     /w linked reply   r|<watchId>|<c>|<B>               the reply's last line is rsig=; B = every byte of the reply
//                                                         before it, up to and including the line break in front of "rsig="
//     /cmd              cmd|<do>|<nonce>                  nonce = the one in the newest signature-checked /w reply
//     watch api         <path>|<nonce>|<args>             args = every other query value as name=value, joined with &, in
//                                                         URL order; inside names and values % & = become %25 %26 %3D
//                                                         (only in this signed string). nonce and sig come last in the URL.
//                                                         No other values: the message ends with the pipe (/api/status|<nonce>|)
//   Linking shows a 4-digit check code on both sides, worked out from the key being offered (checkCode below).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.hsWatchLogic = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const PROTO = 2, BEACON_PORT = 47800, HELLO_PORT = 47801, HTTP_PORT = 8765, HTTP_TRIES = 11; // 8765, then 8766..8775
  const SCREEN_W = 233, SCREEN_BYTES = SCREEN_W * SCREEN_W * 2; // 108578: RGB565, little-endian, row by row
  const CMDS = ['play', 'next', 'prev', 'volup', 'voldn', 'mute', 'lock', 'find'];
  const BUZZ = ['tick', 'double', 'long', 'success', 'alert'];
  // what /w hands a linked watch, in this order (win and top are left out on a network that isn't trusted)
  const VITALS = ['host', 'cpu', 'ram', 'ramu', 'ramt', 'disk', 'diskf', 'bat', 'plug', 'batl', 'rx', 'tx', 'up', 'procs', 'top', 'win', 'song', 'artist', 'play', 'vol'];
  const TEXT_VITALS = { host: 23, top: 23, win: 60, song: 47, artist: 39 }; // the rest are numbers
  const PRIVATE_VITALS = ['win', 'top'];

  // The contract does not say which characters a watch id or name may use, so only plain safe ones are accepted:
  // id = letters, digits, _ and -, up to 32; name = printable ASCII without spaces, up to 24.
  const ID_RE = /^[A-Za-z0-9_-]{1,32}$/, NAME_RE = /^[\x21-\x7e]{1,24}$/;
  const LAPTOP_RE = /^[0-9a-f]{8}$/, KEY_RE = /^[0-9a-f]{64}$/, NONCE_RE = /^[0-9a-f]{16}$/, SIG_RE = /^[0-9a-f]{32}$/;

  const crypto = () => require('crypto'); // background side only; the page never signs anything

  // what the watch can draw: one line of plain ASCII
  function ascii(text, max) {
    if (text == null) return '';
    let s = String(text);
    try { s = s.normalize('NFKD'); } catch {}
    // line breaks and tabs become a space; every other character the watch can't draw is dropped (accents fall off: é -> e)
    s = s.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/[^\x20-\x7e]/g, '').replace(/ +/g, ' ').trim();
    return s.slice(0, max || 60).trim();
  }
  const hostName = (raw) => ascii(raw, 80).replace(/\s+/g, '').slice(0, 23) || 'laptop';

  // ---------- finding each other ----------
  const beacon = (httpPort, host, laptopId) => `DIYWATCH ${PROTO} ${httpPort} ${host} ${laptopId}`;
  function parseBeacon(text) {
    const m = /^DIYWATCH 2 (\d{1,5}) (\S{1,23}) ([0-9a-f]{8})$/.exec(String(text).replace(/[\s\0]+$/, ''));
    return m && +m[1] > 0 && +m[1] < 65536 ? { port: +m[1], host: m[2], laptopId: m[3] } : null;
  }
  const hello = (name, id, pairedTo) => `DIYWATCH? ${PROTO} ${name} ${id} ${pairedTo || '-'}`;
  function parseHello(text) {
    const m = /^DIYWATCH\? 2 (\S+) (\S+) (\S+)$/.exec(String(text).replace(/[\s\0]+$/, ''));
    if (!m || !NAME_RE.test(m[1]) || !ID_RE.test(m[2])) return null;
    if (m[3] !== '-' && !LAPTOP_RE.test(m[3])) return null;
    return { name: m[1], id: m[2], pairedTo: m[3] === '-' ? '' : m[3] };
  }
  // 192.168.1.20 + 255.255.255.0 -> 192.168.1.255
  function broadcastAddr(address, netmask) {
    const a = String(address).split('.').map(Number), m = String(netmask).split('.').map(Number);
    if (a.length !== 4 || m.length !== 4 || [...a, ...m].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    return a.map((n, i) => (n | (~m[i] & 255)) & 255).join('.');
  }
  // every active, non-internal IPv4 adapter's broadcast address, plus 255.255.255.255 (ifaces = os.networkInterfaces())
  // (limited: false = leave out 255.255.255.255, which the system sends through whichever adapter it likes best)
  function broadcastTargets(ifaces, { limited = true } = {}) {
    const out = new Set();
    for (const list of Object.values(ifaces || {})) for (const a of list || []) {
      if (!a || a.internal || !(a.family === 'IPv4' || a.family === 4)) continue;
      if (a.netmask === '255.255.255.255' || /^169\.254\./.test(a.address)) continue; // a one-address link (VPN) or no network yet
      const b = broadcastAddr(a.address, a.netmask);
      if (b) out.add(b);
    }
    if (limited) out.add('255.255.255.255');
    return [...out];
  }
  // Which adapters the watch link uses. "Trusted" is the name of the Wi-Fi network, so on a Wi-Fi network only the
  // Wi-Fi adapters count (told by their system name: Wi-Fi, WiFi, WLAN, Wireless..., wlan0, wlp...), never a VPN, a
  // virtual switch or a second wired network that happens to be up as well. network = the network's name as Core
  // reports it ("wired network" when there is no Wi-Fi). No adapter with such a name = all of them, as before.
  const WIFI_ADAPTER_RE = /^(wi-?fi|wlan|wlp|wireless)/i;
  function linkAdapters(ifaces, network) {
    const all = ifaces || {};
    if (network === 'wired network') return { ifaces: all, wifiOnly: false };
    const wifi = {};
    for (const [k, list] of Object.entries(all)) if (WIFI_ADAPTER_RE.test(k) && (list || []).some((a) => a && !a.internal && (a.family === 'IPv4' || a.family === 4))) wifi[k] = list;
    return Object.keys(wifi).length ? { ifaces: wifi, wifiOnly: true } : { ifaces: all, wifiOnly: false };
  }

  // The laptop's own mobile hotspot (Windows: a "Local Area Connection* n" adapter that holds 192.168.137.1), while it is up.
  // Only an already linked HYPERSPACE Watch may come in there (hsw/1), never linking, /w news or a found watch.
  const HOTSPOT_RE = /^(local area connection|lan-verbindung|conexi.n de .rea local|connexion au r.seau local)\s*\*\s*\d+/i;
  function hotspotAdapter(ifaces) {
    const out = {};
    for (const [k, list] of Object.entries(ifaces || {})) {
      const on = (list || []).filter((a) => a && !a.internal && (a.family === 'IPv4' || a.family === 4) && /^192\.168\.137\./.test(a.address) && a.netmask === '255.255.255.0');
      if (HOTSPOT_RE.test(k) && on.length) out[k] = on;
    }
    return out;
  }

  // The adapters that count as the watch's home network: linkAdapters without that hotspot, so also on a wired network
  // nothing can be linked, found or asked the old way over it.
  function homeAdapters(ifaces, network) {
    const all = { ...(ifaces || {}) };
    for (const k of Object.keys(hotspotAdapter(all))) delete all[k];
    return linkAdapters(all, network);
  }

  // ---------- which addresses the laptop will call ----------
  const quad = (ip) => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || '')); const a = m ? m.slice(1).map(Number) : null; return a && a.every((n) => n <= 255) ? a : null; };
  // home-network addresses only: 10.x, 172.16-31.x, 192.168.x (so never loopback, 169.254, multicast or a public address)
  function isPrivateV4(ip) {
    const a = quad(ip);
    return !!a && (a[0] === 10 || (a[0] === 172 && a[1] >= 16 && a[1] <= 31) || (a[0] === 192 && a[1] === 168));
  }
  // is ip on the same subnet as one of this computer's own adapters? (ifaces = os.networkInterfaces())
  function onOwnSubnet(ip, ifaces) {
    const a = quad(ip);
    if (!a) return false;
    for (const list of Object.values(ifaces || {})) for (const i of list || []) {
      if (!i || i.internal || !(i.family === 'IPv4' || i.family === 4)) continue;
      const b = quad(i.address), m = quad(i.netmask);
      if (!b || !m || m.join('.') === '255.255.255.255' || m.every((n) => n === 0)) continue;
      if (a.every((n, k) => (n & m[k]) === (b[k] & m[k])) && a.join('.') !== b.join('.')) return true;
    }
    return false;
  }
  const localWatchAddr = (ip, ifaces) => isPrivateV4(ip) && onOwnSubnet(ip, ifaces);

  // ---------- signatures ----------
  function sign(keyHex, message) {
    if (!KEY_RE.test(keyHex || '')) throw new Error('bad key');
    return crypto().createHmac('sha256', Buffer.from(keyHex, 'hex')).update(String(message), 'utf8').digest().subarray(0, 16).toString('hex');
  }
  function verify(keyHex, message, sig) {
    if (!KEY_RE.test(keyHex || '') || !SIG_RE.test(sig || '')) return false;
    try { return crypto().timingSafeEqual(Buffer.from(sign(keyHex, message), 'hex'), Buffer.from(sig, 'hex')); } catch { return false; }
  }
  const msgW = (watchId, wu, c, last) => `w|${watchId}|${wu}|${c}|${last || ''}`;
  const msgCmd = (cmd, nonce) => `cmd|${cmd}|${nonce}`;
  const msgR = (watchId, c, bodyBefore) => `r|${watchId}|${c}|${bodyBefore}`;
  // inside the signed args string only: % & = are written %25 %26 %3D, so a value can never pass for two values
  const argEsc = (v) => String(v).replace(/%/g, '%25').replace(/&/g, '%26').replace(/=/g, '%3D');
  const argsOf = (params) => Object.entries(params || {}).filter(([k, v]) => v !== undefined && v !== null && k !== 'nonce' && k !== 'sig').map(([k, v]) => `${argEsc(k)}=${argEsc(v)}`).join('&');
  const MAX_ARGS = 1200; // the watch refuses a longer signed args string
  const msgApi = (path, nonce, params) => `${path}|${nonce}|${argsOf(params)}`;
  // the 4-digit code both sides show while linking, so you can see the watch got the key this laptop sent
  function checkCode(keyHex) {
    if (!KEY_RE.test(keyHex || '')) return '';
    const h = crypto().createHash('sha256').update(Buffer.from(keyHex, 'hex')).digest();
    return String(((h[0] << 8) | h[1]) % 10000).padStart(4, '0');
  }
  const newNonce = () => crypto().randomBytes(8).toString('hex');
  const newKey = () => crypto().randomBytes(32).toString('hex');
  const newLaptopId = () => crypto().randomBytes(4).toString('hex');

  // ---------- key=value bodies ----------
  function body(obj) {
    return Object.entries(obj).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}=${ascii(v, 60)}`).join('\n');
  }
  function parseBody(text) {
    const out = {};
    for (const line of String(text).split(/\r?\n/)) { const i = line.indexOf('='); if (i > 0) out[line.slice(0, i)] = line.slice(i + 1); }
    return out;
  }
  const num = (v, d) => (Number.isFinite(+v) && v !== '' && v !== null && v !== undefined ? +v : d);
  // the full answer for a linked watch. v = whatever the laptop could measure; anything missing gets a harmless value
  // key + watchId + c (the request's challenge): the last line is rsig, a signature over everything before it, so the
  // watch knows this exact answer came from its own laptop, for this exact request. "\n" only, under 2000 bytes.
  function vitalsBody(v, { trusted, nonce, t, host, key, watchId, c }) {
    v = v || {};
    const one = (x) => (Math.round(num(x, 0) * 10) / 10).toFixed(1);
    const out = {
      host: hostName(host || v.host),
      cpu: Math.round(Math.max(0, Math.min(100, num(v.cpu, 0)))), ram: Math.round(Math.max(0, Math.min(100, num(v.ram, 0)))),
      ramu: one(v.ramu), ramt: one(v.ramt),
      disk: Math.round(Math.max(0, Math.min(100, num(v.disk, 0)))), diskf: one(v.diskf),
      bat: Math.round(Math.max(-1, Math.min(100, num(v.bat, -1)))), plug: num(v.plug, 1) ? 1 : 0, batl: Math.round(Math.max(-1, num(v.batl, -1))),
      rx: Math.round(Math.max(0, num(v.rx, 0))), tx: Math.round(Math.max(0, num(v.tx, 0))),
      up: Math.round(Math.max(0, num(v.up, 0))), procs: Math.round(Math.max(0, num(v.procs, 0))),
      top: ascii(v.top, TEXT_VITALS.top), win: ascii(v.win, TEXT_VITALS.win),
      song: ascii(v.song, TEXT_VITALS.song), artist: ascii(v.artist, TEXT_VITALS.artist),
      play: [1, 0, -1].includes(num(v.play, -1)) ? num(v.play, -1) : -1, vol: Math.round(Math.max(-1, Math.min(100, num(v.vol, -1)))),
    };
    if (!trusted) for (const k of PRIVATE_VITALS) delete out[k];
    out.paired = 1; out.nonce = nonce; out.t = t;
    let text = body(out);
    for (const k of ['win', 'song', 'artist', 'top']) { if (text.length <= 1900) break; if (out[k]) { out[k] = out[k].slice(0, 16); text = body(out); } }
    if (!key) return text;
    const before = text + '\n';
    return before + 'rsig=' + sign(key, msgR(watchId, c, before));
  }
  // The short answer for a linked watch whose request did not carry the laptop's current nonce (an old request played
  // back, the first one after a restart, the one after a button): no numbers at all, only "ask again with this nonce".
  function againBody({ nonce, t, host, key, watchId, c }) {
    const before = body({ host: hostName(host), paired: 1, again: 1, nonce, t }) + '\n';
    return before + 'rsig=' + sign(key, msgR(watchId, c, before));
  }
  // all an unlinked watch (or anyone else) ever gets
  const unpairedBody = (host) => body({ host: hostName(host), paired: 0 });
  const query = (obj) => Object.entries(obj).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');

  // ---------- the picture of the watch screen ----------
  // src = 108578 bytes of RGB565 (low byte first); out = an RGBA array of 233 x 233 x 4 (canvas ImageData.data)
  function rgb565ToRgba(src, out) {
    const n = Math.min(src.length >> 1, out.length >> 2);
    for (let i = 0, s = 0, d = 0; i < n; i++, s += 2, d += 4) {
      const px = src[s] | (src[s + 1] << 8);
      const r = px >> 11, g = (px >> 5) & 63, b = px & 31;
      out[d] = (r << 3) | (r >> 2); out[d + 1] = (g << 2) | (g >> 4); out[d + 2] = (b << 3) | (b >> 2); out[d + 3] = 255;
    }
    return out;
  }

  // ---------- plain words for the page ----------
  function signalWords(rssi) {
    if (typeof rssi !== 'number' || !Number.isFinite(rssi) || rssi >= 0) return { bars: 0, words: '' };
    if (rssi >= -55) return { bars: 4, words: 'STRONG' };
    if (rssi >= -67) return { bars: 3, words: 'GOOD' };
    if (rssi >= -75) return { bars: 2, words: 'OK' };
    return { bars: 1, words: 'WEAK' };
  }
  function ago(ms) {
    if (!(ms >= 0)) return 'never';
    const s = Math.floor(ms / 1000);
    if (s < 10) return 'just now';
    if (s < 60) return `${s} seconds ago`;
    const m = Math.floor(s / 60);
    if (m < 60) return m === 1 ? '1 minute ago' : `${m} minutes ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return h === 1 ? '1 hour ago' : `${h} hours ago`;
    const d = Math.floor(h / 24);
    return d === 1 ? 'yesterday' : `${d} days ago`;
  }
  const batteryWords = (pct, charging) => (typeof pct !== 'number' ? '' : pct < 0 ? 'ON USB POWER' : `${pct}%${charging ? ' · CHARGING' : ''}`);
  // why something did not work, said plainly (codes come from link.js)
  const WHY = {
    nowhere: 'The watch isn\'t on this Wi-Fi right now.',
    silent: 'The watch didn\'t answer. Is it awake and on Wi-Fi?',
    refused: 'The watch said no. Press FORGET, then link it again.',
    untrusted: 'Linking only works on a trusted Wi-Fi (your home network)',
    'link-late': 'The watch did not ask to be linked. Open LINK on the watch, then press LINK here again.',
    controlled: 'Not while a watch or a phone is using the mouse. Close the touchpad there, wait 10 seconds and try again.',
    'has-key': 'This watch is already linked here. Press FORGET first, then link it again.',
    'not-local': 'The watch isn\'t on the same home network as this laptop.',
    other: 'This watch is linked to another laptop. On the watch: Laptop app > tap the rings > Forget this laptop.',
    stale: 'This watch still holds an old link to this laptop. On the watch: Laptop app > tap the rings > Forget this laptop. Then press LINK again.',
    open: 'Open the Laptop app on the watch first, then press LINK again.',
    'watch-busy': 'The watch is busy with another link request. Wait a moment, then press LINK again.',
    'pair-timeout': 'Nobody tapped Yes on the watch in time. Try again.',
    cancelled: 'Linking stopped.',
    busy: 'Still working on the last thing. Try again in a moment.',
    unknown: 'That watch isn\'t known here.',
    'not-linked': 'Link the watch first.',
    starting: 'HYPERSPACE\'s helper isn\'t ready yet. Try again in a moment.',
    'no-key': 'Press SECURE LINK first.',
    quiet: 'The watch hasn\'t been heard from for a while, so this was not sent.',
    'not-yet': 'HYPERSPACE Watch can\'t do that yet.',
    secured: 'This watch has its secure link already.',
    'sec-no': 'The watch said no, so nothing was kept. Press SECURE LINK to try again.',
    'sec-cancelled': 'Stopped. Nothing was kept.',
    'sec-late': 'That took too long, so nothing was kept. Press SECURE LINK to try again.',
    'sec-gone': 'The watch dropped the connection, so nothing was kept. Press SECURE LINK to try again.',
    'sec-odd': 'Something was not right, so nothing was kept. Press SECURE LINK to try again.',
    bad: 'That didn\'t look right.',
  };
  const why = (code) => WHY[code] || WHY.silent;

  // ---------- the watch on the cable: one line that always tells the truth ----------
  // S = the page's state, w = the watch picked there. null = the cable has nothing to say (off, on Wi-Fi, or an older helper that tells
  // less): the page's usual words count then. Else: head = the line, tell = what to do about it, dot, step = how many of STEPS are done,
  // bad = the next one is stuck, again = LOOK AGAIN helps, row = the words behind the TEST MODE switch.
  const STEPS = ['HELPER', 'CABLE', 'WATCH', 'CONNECTED'];
  const NOW = {
    none: { head: 'NO WATCH ON THE CABLE', tell: 'Plug the watch into this laptop, or wait until it is on this Wi-Fi.', row: 'Plug your watch into this laptop: it then talks over the cable, not Wi-Fi', dot: 'off', step: 1 },
    busy: { head: 'ANOTHER PROGRAM IS USING THE CABLE', tell: 'Close the Serial Monitor of the Arduino program. During an upload just wait, it goes on by itself.', dot: 'wait', step: 1, bad: true },
    fault: { head: 'WINDOWS CAN\'T OPEN THE CABLE', tell: 'Unplug the watch, wait 5 seconds and plug it in again.', dot: 'wait', step: 1, bad: true, again: true },
    listen: { head: 'LISTENING', tell: '', dot: 'wait', step: 2 },
    silent: { head: 'THE WATCH SAYS NOTHING', tell: 'Turn TEST MODE on on the watch. HYPERSPACE listens again every 10 seconds.', dot: 'wait', step: 2, bad: true, again: true },
    other: { head: 'SOMETHING ELSE IS ON THE CABLE', tell: 'It doesn\'t talk like your watch, so it is left alone. Is it your watch? Turn TEST MODE on there, then press LOOK AGAIN.', dot: 'off', step: 2, bad: true, again: true },
    restarts: { head: 'THE WATCH KEEPS RESTARTING', tell: 'So HYPERSPACE leaves it alone. Unplug it and plug it in again, or press LOOK AGAIN.', dot: 'wait', step: 2, bad: true, again: true },
  };
  function cableLine(S, w) {
    const C = S && S.cable; if (!C || !C.on) return null;
    const long = (s) => S.now - C.since > s * 1000, line = (x) => ({ tell: '', dot: 'wait', step: 0, bad: false, again: false, row: '', ...x });
    if (w && w.hsw) return w.cable && w.sec && !w.quiet ? line({ head: 'CONNECTED BY CABLE', dot: 'ok', step: 4, row: 'ON THE CABLE NOW: everything is allowed' }) : null;
    if (C.id && w && w.id === C.id) {
      const f = { step: 3, row: 'YOUR WATCH IS ON THE CABLE' };
      if (w.link || !w.linked) return line({ ...f, head: 'FOUND ON THE CABLE' }); // (LINK and its words are on the page already)
      if (C.why === 'key') return line({ ...f, head: 'THE KEY DOESN\'T FIT', tell: 'Different keys. This fixes itself in a minute. If not: FORGET here, then open LINK on the watch.', bad: true });
      if (C.why === 'broke' && C.fails >= 3) return line({ ...f, head: 'IT KEEPS BREAKING OFF', tell: 'Unplug the watch, wait 5 seconds and plug it in again. Another cable can help too.', bad: true, again: true });
      return line({ ...f, head: 'CONNECTING', tell: C.why === 'wait' ? 'HYPERSPACE is busy for a moment. The watch tries again by itself.' : long(20) ? 'This takes longer than usual. Press LOOK AGAIN, or unplug the watch and plug it in again.' : '', again: long(20) });
    }
    if (w && w.found) return null; // (on Wi-Fi)
    if (C.helper === 'old') return line({ head: 'HYPERSPACE\'S HELPER IS TOO OLD', tell: 'It doesn\'t know the cable yet. It is renewed the next time HYPERSPACE starts.', row: 'The helper is too old for this', bad: true });
    if (C.helper === 'start') return line({ head: 'HYPERSPACE\'S HELPER IS STARTING', tell: long(15) ? 'On a busy laptop this can take a few minutes. The watch connects by itself after that.' : '', row: 'One moment, HYPERSPACE\'s helper is starting' });
    const n = Object.hasOwn(NOW, C.now) ? NOW[C.now] : C.now === 'open' ? NOW.listen : null; if (!n) return null;
    return line({ ...n, row: n.row || n.head[0] + n.head.slice(1).toLowerCase(), ...(n === NOW.listen && long(12) ? { tell: 'Nothing heard yet. Is TEST MODE on on the watch?', again: true } : {}) });
  }
  // "What happened": the words for cable.js's steps
  const DID = { start: 'Helper is starting', helper: 'Helper is ready', old: 'Helper is too old', none: 'No watch on the cable', busy: 'Another program has the cable', fault: 'Windows can\'t open the cable', listen: 'Listening', silent: 'The watch says nothing',
    other: 'Something else is plugged in', restarts: 'It keeps restarting', found: 'Watch found', try: 'Connecting', in: 'Connected by cable', wifi: 'Connected by Wi-Fi', key: 'The key didn\'t fit', wait: 'Busy, the watch tries again', off: 'TEST MODE switched off',
    broke: 'The connection broke off', quiet: 'Nothing heard any more', taken: 'Another login was first', look: 'You pressed LOOK AGAIN' };
  const didWords = (s) => (Object.hasOwn(DID, s.w) ? DID[s.w] : 'Something else') + (s.n > 1 ? ` ×${s.n}` : '');

  return { PROTO, BEACON_PORT, HELLO_PORT, HTTP_PORT, HTTP_TRIES, SCREEN_W, SCREEN_BYTES, CMDS, BUZZ, VITALS, PRIVATE_VITALS,
    ID_RE, NAME_RE, LAPTOP_RE, KEY_RE, NONCE_RE, SIG_RE,
    ascii, hostName, beacon, parseBeacon, hello, parseHello, broadcastAddr, broadcastTargets, linkAdapters, hotspotAdapter, homeAdapters, isPrivateV4, onOwnSubnet, localWatchAddr,
    sign, verify, msgW, msgR, msgCmd, msgApi, argsOf, argEsc, MAX_ARGS, checkCode, newNonce, newKey, newLaptopId,
    body, parseBody, vitalsBody, againBody, unpairedBody, query, rgb565ToRgba, signalWords, ago, batteryWords, why, STEPS, cableLine, didWords };
});
