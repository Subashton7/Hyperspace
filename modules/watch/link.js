// WATCH module: the network side of the watch link (wire contract v2.2, see logic.js). Plain Node only (dgram, http,
// os): no Electron in here, so `node modules/watch/test.js` can run all of it against the watch simulator.
//
// What it does:
//   - tells watches where this laptop is (a small UDP message every 3 s, and at once when a watch says hello)
//   - answers the watch over plain http: /w (the laptop's numbers, only for a linked watch, signed) and /cmd (a few buttons)
//   - calls the watch's own http api (status, the screen picture, notify, buzz, find, wake, time, link, unlink)
// Everything the app-specific side knows comes in through `opts` (main.js fills them in; the tests use stand-ins).
// Pairing keys are never logged and never leave through state() (only the 4-digit check code does, while linking).
//
// What is believed, and what is not:
//   - A linked watch (one whose key is kept here) is only ever changed by something SIGNED with that key. Its address
//     for calls comes from its newest FRESH signed /w and from nothing else; a hello (not signed) only gets a beacon back.
//   - A watch that isn't linked is only a "found" entry: made from a hello on a trusted network, 4 at most.
//   - The laptop only calls (and only offers a key to) a home-network address on one of its own subnets.
//   - On a network that isn't trusted the laptop keeps quiet: no regular beacon, no answer to anything but a linked
//     watch's correctly signed request, no linking.
'use strict';
const dgram = require('dgram');
const http = require('http');
const net = require('net');
const os = require('os');
const L = require('./logic.js');
const Hsw = require('./hsw.js');
const Cable = require('./cable.js');

const LOCK_FAILS = 10, LOCK_WINDOW = 10 * 60e3, LOCK_FOR = 10 * 60e3; // 10 bad signatures in 10 minutes = ignored for 10 minutes
const MAX_URL = 1024, MAX_WATCHES = 16, MAX_UNLINKED = 4, MAX_FORGOT = 64, MAX_SOCKET_MS = 5000, SEEN_CHALLENGES = 64;
const QUIET_CALL_MS = 90e3, NONCE_MS = 120e3;
const HOST_RE = /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?$/; // the Host line of a request: a plain IPv4 address, with or without a port
const E = (code) => Object.assign(new Error(code), { code });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cleanIp = (ip) => String(ip || '').replace(/^::ffff:/, '');

function create(opts = {}) {
  const o = {
    bind: '0.0.0.0',                 // where the http server and the hello listener listen
    httpPort: L.HTTP_PORT, httpTries: L.HTTP_TRIES, helloPort: L.HELLO_PORT, beaconPort: L.BEACON_PORT,
    watchPort: 80,                   // the watch's own http port
    beaconEvery: 3000, reqTimeout: 2000, pairWait: 40000, pairPoll: 1000,
    targets: () => L.broadcastTargets(os.networkInterfaces()), // where the regular beacon goes
    hostname: os.hostname(),
    now: Date.now,
    vitals: () => ({}),              // the laptop's numbers for /w
    trusted: () => false,            // is this Wi-Fi on the trusted list?
    // may the laptop call this address? Only a home-network address (10.x, 172.16-31.x, 192.168.x) on one of this
    // computer's own subnets: never loopback, 169.254, multicast or a public address. (Test runs on 127.0.0.1 swap this.)
    addrOk: (ip) => L.localWatchAddr(ip, os.networkInterfaces()),
    lockTable: 500,                  // how many addresses the bad-signature lockout remembers
    netName: () => null,             // its name, for the page's note
    netId: () => '',                 // changes whenever this computer's adapters or addresses change (main.js fills it in)
    run: async () => {},             // run one of logic.CMDS
    emit: () => {},                  // (event, data) -> the page
    load: () => null,                // -> { laptopId, watches: [{ id, name, key, ip, seen, fw }] }
    save: () => {},
    log: () => {},
    // HYPERSPACE Watch (hsw/1, see hsw.js): { pages, pagesOn, numbers, media, sys, app, ...limits }; none = that door is shut
    hsw: null,
    cable: null,                     // TEST MODE on the USB cable: { port, on } (see cable.js); none = never
    locked: () => false,             // is Windows locked right now? (nothing is linked by itself then)
    unplugged: () => {},             // a watch that is linked here was taken off the cable
    itself: () => {},                // a watch was linked by itself just now (main.js says so on the screen)
    hotTargets: () => [],            // where a beacon goes on the laptop's own mobile hotspot, while that is up
    hotOk: () => false,              // is this address on that hotspot? (linked HYPERSPACE Watches only, nothing else)
    ...opts,
  };
  const host = L.hostName(o.hostname);
  const st = { laptopId: '', watches: new Map(), port: 0, running: false, hears: false };
  let server = null, rx = null, tx = null, beaconTimer = null, saveTimer = null, emitTimer = null, pairing = null, stopped = false;
  const fails = new Map(), lockedUntil = new Map(); // by ip
  const isTrusted = () => { try { return !!o.trusted(); } catch { return false; } };
  const okAddr = (ip) => { try { return net.isIPv4(ip) && !!o.addrOk(ip); } catch { return false; } };
  const netId = () => { try { return String(o.netId()); } catch { return '?'; } };
  // The old watch software (v2.2: /w and unsealed calls) for a watch that has a key of its own (K2). The first key once crossed the
  // Wi-Fi readable, so it only counts on the trusted home network, and only while ALSO LET THE OLD WATCH SOFTWARE IN is on.
  const oldOk = (w, home = isTrusted()) => !w.k2 || (home && w.old !== false);
  // May the laptop call this linked watch right now? Only at an address the watch itself has just proved it holds: a
  // FRESH signed /w in this run, under 90 s ago (the watch asks every 20 s at the slowest, so a watch that is there
  // always passes), with this computer's adapters unchanged since. An older address could be anybody's device by
  // now, and an address proved on one network means nothing on another. FOUND for a linked watch is this same test.
  const mayCall = (w) => !!w.key && oldOk(w) && !!w.live && o.now() - w.live.at < QUIET_CALL_MS && w.live.net === netId();
  // the nonce the laptop holds for a watch's next /w or button; one that has been lying around for 2 minutes is dead
  const nonceOf = (w) => (w.nonce && o.now() - (w.nonceAt || 0) < NONCE_MS ? w.nonce : '');
  const newNonceFor = (w) => { w.nonce = L.newNonce(); w.nonceAt = o.now(); return w.nonce; };

  // ---------- what is kept ----------
  function loadState() {
    let s = null;
    try { s = o.load(); } catch (e) { o.log('load failed: ' + e.message); }
    st.laptopId = s && L.LAPTOP_RE.test(s.laptopId || '') ? s.laptopId : L.newLaptopId();
    let loose = 0;
    for (const w of (s && Array.isArray(s.watches) ? s.watches : []).slice(0, MAX_WATCHES + MAX_FORGOT)) {
      if (!w || !L.ID_RE.test(w.id || '')) continue;
      const key = L.KEY_RE.test(w.key || '') ? w.key : '', forgot = !key && w.forgot === true;
      if (!key && !forgot && !w.chip && ++loose > MAX_UNLINKED) continue;
      st.watches.set(w.id, { id: w.id, name: L.NAME_RE.test(w.name || '') ? w.name : '', key,
        ip: net.isIPv4(w.ip || '') ? w.ip : '', seen: +w.seen || 0, fw: L.ascii(w.fw, 12),
        k2: key && L.KEY_RE.test(w.k2 || '') ? w.k2 : '', k2new: key && L.KEY_RE.test(w.k2new || '') ? w.k2new : '', old: w.old !== false,
        chip: /^[0-9a-f]{16}$/.test(w.chip || '') ? w.chip : '', air: w.air !== false, forgot, own: w.own === true || (!!key && w.air !== false) });
    }
    if (!s || s.laptopId !== st.laptopId) persist(true);
  }
  function persist(now) {
    const write = () => {
      saveTimer = null;
      try { o.save({ laptopId: st.laptopId, watches: [...st.watches.values()].map((w) => ({ id: w.id, name: w.name, key: w.key, k2: w.k2 || '', k2new: w.k2new || '', old: w.old !== false, ...(w.chip ? { chip: w.chip } : {}), ...(w.air === false ? { air: false } : {}), ...(w.forgot ? { forgot: true } : {}), ...(w.own ? { own: true } : {}), ip: w.ip, seen: w.seen, fw: w.fw })) }); } catch (e) { o.log('save failed: ' + e.message); }
    };
    if (now) { clearTimeout(saveTimer); return write(); }
    if (!saveTimer) { saveTimer = setTimeout(write, 60e3); saveTimer.unref?.(); } // "last seen" changes all the time: at most one write a minute
  }
  // A "found" entry for a watch that isn't linked (only a hello on a trusted network makes one). 4 at most: the one
  // heard longest ago makes room. A linked watch is never pushed out, and neither is the one being linked right now.
  function foundEntry(id) {
    let w = st.watches.get(id);
    if (w) return w;
    const loose = [...st.watches.values()].filter((x) => !x.key && !x.forgot && !x.chip && !x.own); // (one that was linked here stays on record: see auto)
    if (loose.length >= MAX_UNLINKED || [...st.watches.values()].filter((x) => !x.forgot).length >= MAX_WATCHES) {
      const old = loose.filter((x) => !pairing || pairing.id !== x.id).sort((a, b) => lastHeard(a) - lastHeard(b))[0];
      if (!old) return null;
      st.watches.delete(old.id);
    }
    w = { id, name: '', key: '', ip: '', seen: 0, fw: '' };
    st.watches.set(id, w);
    return w;
  }

  // ---------- what the page gets ----------
  // for a linked watch only one thing counts: its newest FRESH signed /w (seen). What answers at its address is not
  // signed, so an answered call proves nothing about who is there.
  const lastHeard = (w) => (w.key ? w.seen || 0 : Math.max(w.seen || 0, w.reached || 0, w.heard || 0));
  const isLinked = (w) => !!w.key; // linked = its key is kept here. Nothing unsigned can change that; only FORGET does.
  function view(w) {
    const now = o.now(), linked = isLinked(w), h = hsw ? hsw.here(w.id) : null; // h = HYPERSPACE Watch, connected right now
    if (h && h.bare && !linked) return { hsw: true, sec: false, cable: true, bare: true, secure: false, old: false, id: w.id, name: h.info.name || w.name || 'watch', fw: w.fw || '', ip: '', seen: h.at, found: !h.quiet, linked: false, mine: false, elsewhere: false,
      battery: h.info.battery ?? null, charging: !!h.info.charging, rssi: null, uptime: h.info.uptime ?? null };
    const last = h ? Math.max(h.at, lastHeard(w)) : lastHeard(w);
    const m = linked && hsw ? hsw.mail(w.id) : null, late = linked && hsw ? hsw.late(w.id) : null;
    return { hsw: !!h, link: canLink(w), cable: h ? !!h.cable : onCable(w.id), ...(h && h.bare ? { bare: true } : {}), ...(m ? { mail: m } : {}), ...(late ? { late } : {}), secure: !!w.k2, old: w.old !== false, air: w.air !== false, forgot: !!w.forgot, self: onCable(w.id) && auto(w.id, false) !== 'no', ...(h ? { sec: h.sec, quiet: h.quiet } : {}), id: w.id, name: w.name || 'watch', fw: w.fw || '', ip: w.ip || '', seen: last,
      found: linked ? (h ? !h.quiet : mayCall(w)) : last > 0 && now - last < 20e3, linked, mine: linked, elsewhere: !linked && !!w.pairedTo && w.pairedTo !== st.laptopId,
      battery: w.battery ?? null, charging: !!w.charging, rssi: w.rssi ?? null, uptime: w.uptime ?? null, ...(h && !h.bare ? h.info : {}) };
  }
  function state() {
    const now = o.now();
    const trusted = isTrusted();
    let network = null;
    try { network = o.netName(); } catch {}
    // (a forgotten one that isn't there has nothing to show; what FORGET said about it stays)
    const watches = [...st.watches.values()].filter((w) => !w.forgot || onCable(w.id) || now - lastHeard(w) < 120e3).map(view).sort((a, b) => (b.linked - a.linked) || (b.seen - a.seen));
    return { running: st.running, port: st.port, hears: st.hears, host, laptopId: st.laptopId, trusted, network: network || '', now,
      pairing: pairing ? { id: pairing.id, left: Math.max(0, Math.ceil((pairing.until - now) / 1000)), code: pairing.code, cable: !!pairing.cable } : null, securing: hsw ? hsw.asking() : null, cable: cable ? cable.state() : null, watches };
  }
  function changed() {
    road();
    if (emitTimer || stopped) return;
    emitTimer = setTimeout(() => { emitTimer = null; try { o.emit('watch', state()); } catch {} }, 200);
    emitTimer.unref?.();
  }

  // ---------- finding each other ----------
  // hostField "-" = the answer on a network that isn't trusted (the watch gets the real name from the signed /w answer)
  function sendBeacon(to, hostField) {
    if (!tx || !st.port) return;
    try { tx.send(Buffer.from(L.beacon(st.port, hostField || host, st.laptopId), 'ascii'), o.beaconPort, to, () => {}); } catch {}
  }
  function beaconTick() {
    // on the laptop's own hotspot: only while a watch is linked, and without the laptop's name
    if (hsw && [...st.watches.values()].some(isLinked)) { let hot = []; try { hot = o.hotTargets() || []; } catch {} for (const t of hot) sendBeacon(t, '-'); }
    if (!isTrusted()) return; // a network that isn't trusted: this laptop does not announce itself
    let list = [];
    try { list = o.targets() || []; } catch {}
    for (const t of list) sendBeacon(t);
  }
  // A hello is not signed, so it can only do two things: get a beacon sent back to where it came from, and (on a
  // trusted network, for a watch that isn't linked) make or refresh a "found" entry. It never touches a linked watch.
  function onHello(msg, from) {
    const home = okAddr(from.address);
    if (msg.length > 160 || (!home && !okHot(from.address))) return;
    const h = L.parseHello(msg.toString('latin1'));
    if (!h) return;
    const known = st.watches.get(h.id);
    if (!home || !isTrusted()) { // only a watch linked here that names this laptop gets an answer, and the answer has no name in it
      if (known && known.key && h.pairedTo === st.laptopId) sendBeacon(from.address, '-');
      return;
    }
    sendBeacon(from.address); // the instant hook-up: answer this watch directly
    if (known && known.key) return;
    const w = known || foundEntry(h.id);
    if (!w) return;
    w.heard = o.now(); w.pairedTo = h.pairedTo; w.name = h.name;
    if (w.ip !== from.address && !(pairing && pairing.id === w.id)) { w.ip = from.address; persist(); }
    changed();
  }

  // ---------- HYPERSPACE Watch (hsw/1) ----------
  // Its own road on the same port (hsw.js). It gets the two keys of a watch that is linked here and nothing else of this file.
  const okHot = (ip) => { try { return !!hsw && net.isIPv4(ip) && !!o.hotOk(ip); } catch { return false; } };
  const hsw = o.hsw ? Hsw.create({
    now: o.now, log: o.log, host, changed: () => changed(),
    addrOk: (ip) => okAddr(ip) || okHot(ip), trusted: (ip) => isTrusted() && (ip === 'cable' || okAddr(ip)), locked: isLocked, // ('cable' = hsw.js's own word for that road, never an address)
    keys: (id) => { const w = Hsw.WID_RE.test(id) ? st.watches.get(id) : null; return w && w.key && !w.forgetting ? { k: w.key, k2: w.k2 || '', pending: w.k2new || '', air: w.air !== false } : null; },
    lid: () => st.laptopId,
    // fresh = linked over the cable without a key (both people said yes to the same 6 digits): the entry is made or replaced now,
    // with a key of its own that nobody was ever told, so the old v2.2 road can't open with it
    // auto = linked by itself over the cable (section 12): nobody compared digits, so that key is good for the cable only (air)
    auto, plugged: (id) => { const w = st.watches.get(id), h = cable && cable.here(); if (w && w.key && h && h.wid === id && h.chip && w.chip !== h.chip) { w.chip = h.chip; persist(true); } },
    keep: (id, k2, fresh, info, byItself) => {
      let w = st.watches.get(id);
      if (fresh) {
        w = w || foundEntry(id); if (!w) return;
        Object.assign(w, { key: L.newKey(), k2: '', k2new: k2, old: false, pairedTo: '', nonce: '', wnonce: '', cs: [], seen: o.now(), name: (info && info.name) || w.name || 'watch', fw: (info && info.fw) || w.fw || '', air: !byItself, own: !!w.own || !byItself, forgot: false, chip: (onCable(id) && cable.here().chip) || '' });
        delete w.live; delete w.heard; persist(true); if (byItself) { try { o.itself(); } catch {} } return;
      }
      if (w && w.key) { w.k2new = k2; w.air = !byItself; w.own = w.own || !byItself; persist(true); if (byItself) { try { o.itself(); } catch {} } }
    },
    proved: (id) => { const w = st.watches.get(id); if (w && w.k2new) { w.k2 = w.k2new; w.k2new = ''; persist(true); } },
    // (when it was here, its name and software; never its address: calls to the old watch api go by /w alone)
    seen: (id, i) => { const w = st.watches.get(id); if (!w || !w.key) return; w.seen = o.now(); w.name = i.name || w.name; w.fw = i.fw || w.fw; persist(); },
    ...o.hsw,
  }) : null;
  // ---------- plugged in = linked (contract section 12) ----------
  // May the watch on the cable get a key by itself, with nobody pressing LINK or comparing digits? It is recognised by its chip
  // (HyperCore's mark of the whole USB serial number, learned when it was in with its own key), not by the id it calls itself.
  //   'yes'   the watch that is linked here (wiped, or its key got lost), or the very first one ever. Only links that made themselves so far, all
  //           forgotten, count as never had one: a gadget that came first must not shut out the real watch
  //   'wait'  the same, but Windows is locked: whoever plugs something in then may not be the owner
  //   'no'    any other watch or gadget (also when the only watch was forgotten), a device that was forgotten (until LINK and digits), or a helper that can't tell which chip it is
  // proved = it is in with the old, first key (K), so it is that watch.
  function auto(id, proved) {
    const h = cable && cable.here(); if (!h || h.wid !== id || !h.chip) return 'no';
    const w = st.watches.get(id);
    const all = [...st.watches.values()], others = all.filter((x) => x !== w);
    if (all.some((x) => x.forgot && (x === w || (x.chip && x.chip === h.chip)))) return 'no'; // FORGET is a decision
    if (w && w.key) { if (w.chip ? w.chip !== h.chip : !proved) return 'no'; }
    else if (w && w.chip) { if (w.chip !== h.chip || others.some((x) => x.key)) return 'no'; }
    else if ((w && w.own) || others.some((x) => x.key || x.own || (x.chip && !x.forgot))) return 'no'; // (own = ever linked with digits)
    return isLocked() ? 'wait' : 'yes';
  }
  function isLocked() { try { return !!o.locked(); } catch { return true; } }
  // Unplugged ('' = it was not there when HYPERSPACE started). That undoes a STOP of the mouse on the cable (main.js), never a FORGET
  function unplugged(chip) {
    if (![...st.watches.values()].some((w) => w.key && !(chip && w.chip && w.chip !== chip))) return;
    try { o.unplugged(); } catch {}
    changed();
  }
  // TEST MODE: the same connection over the cable. A 'B' there only makes a "found" row on the page, like a hello on the home Wi-Fi.
  const cable = hsw && o.cable ? Cable.create({
    now: o.now, log: o.log, port: o.cable.port, on: o.cable.on, hello: () => `HSWLAPTOP 1 ${st.laptopId} ${host}`, accept: hsw.cable, changed: () => changed(),
    out: unplugged, ready: () => !stopped, known: () => [...st.watches.values()].filter((w) => w.key).map((w) => w.id), ...(o.cable.limits || {}),
    heard: (id, fw, paired) => { const w = st.watches.get(id) || foundEntry(id); if (w && !w.key) { w.heard = o.now(); w.fw = L.ascii(fw, 12); w.pairedTo = paired; w.name = w.name || 'watch'; } },
  }) : null;
  // For "What happened" on the page: which road the watch is on. Also how cable.js learns that a login on it was good.
  let roadWas = '';
  function road() {
    if (!cable) return;
    const l = [...st.watches.values()].map((w) => hsw.here(w.id)).filter(Boolean), now = l.some((h) => h.cable) ? 'cable' : l.length ? 'wifi' : '';
    if (now === 'cable') cable.joined();
    if (now === roadWas) return;
    roadWas = now; if (now === 'wifi') cable.note('wifi');
  }
  const onCable = (id) => { const h = cable && cable.here(); return !!h && h.wid === id; };
  // Can LINK be pressed for the watch on the cable? It is there, not connected, and doesn't say it is linked to this laptop.
  const canLink = (w) => onCable(w.id) && !hsw.here(w.id) && (!w.key || cable.here().paired !== st.laptopId);
  const byHsw = (w) => (hsw && w.key ? hsw.here(w.id) : null);
  // the laptop page's buttons for a watch that is on hsw/1 now: a message or a buzz goes as an alert, the rest isn't there yet
  function tell(w, title, text, once) {
    const h = byHsw(w);
    if (!h.sec) return Promise.reject(E('no-key'));
    if (h.quiet) return Promise.reject(E('quiet')); // (not even tried: it would say SENT for something nobody got)
    const r = hsw.alert(w.id, title, text, once);
    return r ? r.then(({ how, id }) => { if (how === 'dropped') throw E('silent'); return { ok: true, got: how, id }; }) : Promise.reject(E('silent')); // (got: see hsw.js deliver)
  }

  // ---------- the laptop's http server ----------
  function locked(ip) {
    const until = lockedUntil.get(ip);
    if (!until) return false;
    if (o.now() < until) return true;
    lockedUntil.delete(ip);
    return false;
  }
  // both tables are kept in time order (oldest first), so when one is full the oldest entry makes room, never all of them
  const trim = (map) => { while (map.size > Math.max(1, o.lockTable)) map.delete(map.keys().next().value); };
  function badSig(ip) {
    const now = o.now();
    const list = (fails.get(ip) || []).filter((t) => now - t < LOCK_WINDOW);
    list.push(now);
    fails.delete(ip);
    if (list.length >= LOCK_FAILS) {
      for (const [k, until] of lockedUntil) { if (until > now) break; lockedUntil.delete(k); } // locks that ran out
      lockedUntil.delete(ip); lockedUntil.set(ip, now + LOCK_FOR);
      o.log('ignoring one address for 10 minutes (too many bad signatures)');
    } else fails.set(ip, list);
    trim(fails); trim(lockedUntil);
  }
  function send(res, code, text) {
    const buf = Buffer.from(text || '', 'ascii');
    res.writeHead(code, { 'Content-Type': 'text/plain', 'Content-Length': buf.length, 'Cache-Control': 'no-store', Connection: 'close' });
    res.end(buf);
  }
  const drop = (res) => { try { res.socket.destroy(); } catch {} }; // hang up without a word
  function onRequest(req, res) {
    const ip = cleanIp(req.socket.remoteAddress);
    if (locked(ip) || !req.url || req.url.length > MAX_URL) return drop(res);
    // The Host line must be a plain IPv4 address (the watch always sends one). This closes the "DNS rebinding" road: a
    // web page that points its own name at this laptop so the browser lets it READ the answers. A page can still fire
    // a blind request at the bare address, but it cannot read what comes back, and without the watch's key nothing it
    // sends changes anything here.
    const hm = HOST_RE.exec(String(req.headers.host || ''));
    if (!hm || !net.isIPv4(hm[1])) return drop(res);
    // On a network that isn't trusted nobody gets an answer but a linked watch with a correct signature: "say" hangs up.
    // (trusted also means: asked from the trusted network's own subnet, not from another adapter such as a VPN)
    const open = isTrusted() && okAddr(ip);
    const say = (code, text) => (open ? send(res, code, text) : drop(res));
    if (req.method !== 'GET') return say(405, 'ok=0');
    let u;
    try { u = new URL(req.url, 'http://laptop'); } catch { return say(404, ''); }
    const q = u.searchParams;
    if (u.pathname === '/w') return onW(q, ip, res, say, open);
    if (u.pathname === '/cmd') return onCmd(q, ip, res, say, open);
    say(404, '');
  }
  const int = (v, lo, hi) => (/^-?\d{1,10}$/.test(v || '') ? Math.max(lo, Math.min(hi, parseInt(v, 10))) : null);
  function onW(q, ip, res, say, open) {
    const id = q.get('id') || '', sig = q.get('sig') || '', wu = q.get('wu') || '', c = q.get('c') || '', last = q.get('last') || '';
    const w = L.ID_RE.test(id) ? st.watches.get(id) : null;
    const signedOk = !!(w && w.key && /^\d{1,10}$/.test(wu) && L.verify(w.key, L.msgW(id, wu, c, last), sig));
    if (!signedOk) {
      if (w && w.key && sig) badSig(ip); // a linked watch's id with a wrong signature: counts towards the lockout
      // a found watch that isn't linked, asking from the address its hello came from: still here (nothing else changes,
      // and a request like this never makes an entry or moves one)
      else if (open && w && !w.key && w.ip === ip) { w.heard = o.now(); changed(); }
      return say(200, L.unpairedBody(host)); // all anyone without the key gets (on a trusted network; elsewhere nothing)
    }
    if (!oldOk(w, open)) return drop(res); // it has a better key: on this network, or at all, the old one gets nothing
    // The right key. The challenge must be 16 hex and not one of this watch's last 64: an old request played back
    // straight away learns nothing.
    if (!L.NONCE_RE.test(c) || (w.cs || []).includes(c)) return say(200, L.unpairedBody(host));
    (w.cs = w.cs || []).push(c);
    if (w.cs.length > SEEN_CHALLENGES) w.cs.shift();
    const now = o.now(), t = Math.floor(now / 1000);
    // STALE: the request does not carry the nonce this laptop is holding for the watch (an old request played back
    // later, the first one after HYPERSPACE restarted, the one after a button). It gets the short "ask again" answer:
    // no numbers, and NOTHING about the watch changes here (not its address, not when it was seen, not its battery).
    // The nonce in it is the current one (made now if there is none), never a new one in place of an existing one.
    // (a nonce older than 2 minutes counts as none: a request that never arrived can't be played back hours later)
    const held = nonceOf(w);
    if (!last || !held || last !== held) {
      return send(res, 200, L.againBody({ nonce: held || newNonceFor(w), t, host, key: w.key, watchId: id, c }));
    }
    // FRESH: only the watch itself can have signed the current nonce. Now its address and numbers are taken, the nonce
    // changes, and it gets everything.
    const name = q.get('n') || '';
    const ipMoved = w.ip !== ip, was = `${w.name}|${w.fw}`;
    w.seen = now; w.ip = ip; w.live = { at: now, net: netId() };
    if (L.NAME_RE.test(name)) w.name = name;
    w.fw = L.ascii(q.get('fw'), 12) || w.fw;
    w.battery = int(q.get('wb'), -1, 100); w.charging = q.get('wc') === '1'; w.rssi = int(q.get('wr'), -127, 0); w.uptime = +wu;
    newNonceFor(w);
    let v = {};
    try { v = o.vitals() || {}; } catch (e) { o.log('vitals failed: ' + e.message); }
    send(res, 200, L.vitalsBody(v, { trusted: open, nonce: w.nonce, t, host, key: w.key, watchId: id, c })); // signed (rsig last), with a Content-Length
    persist(ipMoved || was !== `${w.name}|${w.fw}`);
    changed();
  }
  function onCmd(q, ip, res, say, open) {
    const id = q.get('id') || '', cmd = q.get('do') || '', nonce = q.get('nonce') || '', sig = q.get('sig') || '';
    const w = L.ID_RE.test(id) ? st.watches.get(id) : null;
    const signedOk = !!(w && w.key && L.NONCE_RE.test(nonce) && /^[a-z]{1,12}$/.test(cmd) && L.verify(w.key, L.msgCmd(cmd, nonce), sig));
    if (!signedOk) { badSig(ip); return say(403, 'ok=0'); }
    if (!oldOk(w, open)) return drop(res); // (see onW)
    // signed by the linked watch, but an old nonce (a replay) or a button that doesn't exist: still no
    if (!nonceOf(w) || nonce !== w.nonce || !L.CMDS.includes(cmd)) return send(res, 403, 'ok=0');
    // Each nonce works once. The watch takes its next one only from a signature-checked /w answer: its next /w comes
    // without a nonce, gets the short "ask again" answer carrying this new one, and then asks again with it. The one
    // sent here is not signed and the watch ignores it.
    newNonceFor(w);
    send(res, 200, L.body({ ok: 1, nonce: w.nonce }));
    Promise.resolve().then(() => o.run(cmd, w.id)).catch((e) => o.log(`"${cmd}" from the watch failed: ${e.message}`));
    try { o.emit('watch-cmd', { id: w.id, cmd, at: o.now() }); } catch {}
  }
  function listen(port, triesLeft) {
    return new Promise((resolve) => {
      // requireHostHeader off: a request without a Host line reaches onRequest and is hung up on there, instead of
      // getting an automatic "400". The same for "Expect:" requests (no automatic "100 Continue").
      const s = http.createServer({ maxHeaderSize: 4096, requireHostHeader: false }, onRequest);
      s.on('checkContinue', (req, res) => drop(res));
      s.on('checkExpectation', (req, res) => drop(res));
      s.headersTimeout = 5000; s.requestTimeout = 5000; s.keepAliveTimeout = 1000; s.maxHeadersCount = 30;
      s.on('clientError', (e, sock) => { try { sock.destroy(); } catch {} });
      // no connection lives longer than 5 s, whatever it is doing (answers are a few hundred bytes)
      s.on('connection', (sock) => { const t = setTimeout(() => sock.destroy(), MAX_SOCKET_MS); t.unref?.(); sock.hsCap = t; sock.on('close', () => clearTimeout(t)); sock.on('error', () => {}); });
      // (hsw.js checks address, request and handshake itself and lifts the 5-second cap, sock.hsCap, only after a good login)
      if (hsw) s.on('upgrade', (req, sock, head) => { try { hsw.upgrade(req, sock, head); } catch { sock.destroy(); } });
      const failed = (e) => {
        s.removeAllListeners('listening');
        try { s.close(); } catch {}
        if (triesLeft > 1 && !stopped) resolve(listen(port + 1, triesLeft - 1));
        else { o.log('could not open a port for the watch: ' + (e.code || e.message)); resolve(null); }
      };
      s.once('error', failed);
      s.listen(port, o.bind, () => {
        s.removeListener('error', failed);
        s.on('error', (e) => o.log('watch server: ' + (e.code || e.message))); // never let a socket error reach the app
        resolve(s);
      });
    });
  }

  // ---------- calling the watch ----------
  function wget(ip, pathAndQuery, binary) {
    return new Promise((resolve, reject) => {
      if (!net.isIPv4(ip)) return reject(E('nowhere'));
      if (!okAddr(ip)) return reject(E('not-local')); // home-network addresses on this computer's own subnets only
      const cap = binary ? L.SCREEN_BYTES + 4096 : 16384;
      let done = false;
      const finish = (fn, v) => { if (done) return; done = true; clearTimeout(hard); fn(v); };
      const req = http.get({ host: ip, port: o.watchPort, path: pathAndQuery, agent: false, timeout: o.reqTimeout, headers: { Connection: 'close' } }, (res) => {
        const chunks = []; let n = 0;
        res.on('data', (c) => { n += c.length; if (n > cap) { req.destroy(); finish(reject, E('silent')); } else chunks.push(c); });
        res.on('end', () => finish(resolve, { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        res.on('error', () => finish(reject, E('silent')));
      });
      req.on('timeout', () => req.destroy());
      req.on('error', () => finish(reject, E('silent')));
      const hard = setTimeout(() => { req.destroy(); finish(reject, E('silent')); }, o.reqTimeout * (binary ? 3 : 1.5)); // a slow trickle still ends
    });
  }
  const jsonOf = (r) => { try { const j = JSON.parse(r.body.toString('utf8')); return j && typeof j === 'object' ? j : null; } catch { return null; } };
  // one call at a time per watch: its nonce changes with every signed call, so two at once would trip over each other
  function enqueue(w, job) {
    if ((w.waiting || 0) >= 8) return Promise.reject(E('busy'));
    w.waiting = (w.waiting || 0) + 1;
    const run = (w.q || Promise.resolve()).then(job).finally(() => { w.waiting--; });
    w.q = run.catch(() => {});
    return run;
  }
  // /api/hello is not signed. For a linked watch it only supplies the nonce for the next signed call (a wrong one just
  // gets that call refused); what it says about the watch is only taken for a watch that isn't linked.
  async function helloNow(w, ip) {
    const r = await wget(ip, '/api/hello');
    const j = r.status === 200 ? jsonOf(r) : null;
    if (!j || j.id !== w.id) throw E('silent'); // nobody, or some other device has that address now
    w.wnonce = L.NONCE_RE.test(j.nonce || '') ? j.nonce : '';
    if (!w.key) {
      w.reached = o.now();
      w.fw = L.ascii(j.fw, 12) || w.fw;
      w.pairedTo = L.LAPTOP_RE.test(j.paired || '') ? j.paired : '';
    }
    return j;
  }
  // Every call but hello and pair is signed with this watch's key: the signature covers the path, the watch's current
  // nonce and every value sent (nonce and sig go last in the address). No key = no call at all. (key and ip are only
  // given while linking: the key on offer, and the one address the offer went to.)
  async function callNow(w, path, params, binary, key = w.key, ip = w.ip) {
    if (!key) throw E('not-linked');
    if (!ip) throw E('nowhere');
    if (key === w.key && hsw && hsw.open(w.id)) throw E('not-yet'); // on hsw/1 now: nothing goes out unsealed, also not what was still waiting in line
    if (key === w.key && !mayCall(w)) throw E('nowhere'); // the watch has not just shown it is here (while linking: the address LINK was pressed for)
    const once = async () => {
      if (!w.wnonce) await helloNow(w, ip);
      if (!w.wnonce) throw E('silent');
      const nonce = w.wnonce;
      w.wnonce = ''; // used
      if (L.argsOf(params).length >= L.MAX_ARGS) throw E('bad'); // the watch refuses a longer signed string
      return wget(ip, `${path}?${L.query({ ...params, nonce, sig: L.sign(key, L.msgApi(path, nonce, params)) })}`, binary);
    };
    let r = await once();
    if (r.status === 403) { w.wnonce = ''; await helloNow(w, ip); r = await once(); } // our nonce was stale: ask for a fresh one, once
    if (r.status === 403) throw E('refused');
    if (r.status !== 200) throw E('silent');
    if (binary) {
      const n = String(r.headers['x-nonce'] || '');
      w.wnonce = L.NONCE_RE.test(n) ? n : '';
      if (r.body.length !== L.SCREEN_BYTES) throw E('silent');
      return r.body;
    }
    const j = jsonOf(r);
    if (!j) throw E('silent');
    w.wnonce = L.NONCE_RE.test(j.nonce || '') ? j.nonce : '';
    return j;
  }
  const watchOf = (id) => { const w = typeof id === 'string' ? st.watches.get(id) : null; if (!w) throw E('unknown'); return w; };
  const call = (id, path, params = {}, binary = false) => { const w = watchOf(id); if (hsw && hsw.open(w.id)) return Promise.reject(E('not-yet')); return enqueue(w, () => callNow(w, path, params, binary)); };

  async function status(id) {
    // The answer is not signed, so nothing in it is kept: the page uses it for this moment only (is the screen on).
    // The watch's battery, signal and name on record come from its own signed /w requests.
    const j = await call(id, '/api/status');
    delete j.nonce;
    return j;
  }
  const screen = (id) => call(id, '/api/screen', {}, true);
  const notify = (id, title, text) => {
    const t = L.ascii(title, 32), b = L.ascii(text, 160);
    if (!t && !b) return Promise.reject(E('bad'));
    if (byHsw(watchOf(id))) return tell(watchOf(id), t || 'HYPERSPACE', b);
    return call(id, '/api/notify', { title: t, body: b, src: 'HYPERSPACE' });
  };
  const buzz = (id, p) => (byHsw(watchOf(id)) ? tell(watchOf(id), 'Buzz', 'From your laptop', true) : L.BUZZ.includes(p) ? call(id, '/api/buzz', { p }) : Promise.reject(E('bad')));
  const wake = (id) => call(id, '/api/wake');
  const find = (id) => (byHsw(watchOf(id)) ? tell(watchOf(id), 'Here I am', 'Your laptop is looking for this watch', true) : call(id, '/api/find'));
  const setTime = (id) => call(id, '/api/time', { utc: Math.floor(o.now() / 1000) });

  // ---------- linking ----------
  // The key goes to the watch in the clear this one time, so this only starts on a trusted network, only to a
  // home-network address on one of this computer's own subnets, and the watch only takes it while its Laptop app is
  // open. Both sides show the same 4-digit check code for the key. A watch whose key is already kept here is never
  // given a new one: FORGET comes first. The key stays "pending" (not saved, watch not shown as linked) until BOTH are
  // true: /api/hello names this laptop, and a signed call that only a linked watch accepts works with the new key
  // (/api/time: an unlinked watch, or one holding another key, answers 403; /api/status would prove nothing, an
  // unlinked watch answers it without looking at the signature). The address is fixed when LINK is pressed.
  async function pair(id) {
    const w = watchOf(id);
    if (canLink(w)) { // on the cable: the 6 digits on both screens, no Wi-Fi in it, so it need not be a trusted one
      if (pairing) throw E('busy');
      const mine = pairing = { id, until: o.now() + 90e3, cancelled: false, code: '', cable: true };
      changed();
      try { return await hsw.arm(id); } finally { if (pairing === mine) pairing = null; changed(); }
    }
    if (!isTrusted()) throw E('untrusted');
    if (w.key) throw E('has-key');
    if (pairing) throw E('busy');
    const ip = w.ip;
    if (!ip) throw E('nowhere');
    if (!okAddr(ip)) throw E('not-local');
    const key = L.newKey();
    const mine = pairing = { id, until: o.now() + o.pairWait, cancelled: false, code: '' };
    changed();
    try {
      const r = await enqueue(w, () => wget(ip, '/api/pair?' + L.query({ id: st.laptopId, name: host, key })));
      const j = jsonOf(r);
      if (r.status === 409) { // linked already (to any laptop, this one included): it has to be forgotten on the watch first
        const stale = w.pairedTo === st.laptopId;
        if (!w.pairedTo) w.pairedTo = 'another';
        throw E(stale ? 'stale' : 'other');
      }
      if (r.status === 423) throw E('open');
      if (r.status === 429) throw E('watch-busy');
      if (r.status !== 200 || !j || !j.ok) throw E('silent');
      mine.code = L.checkCode(key);
      mine.until = o.now() + o.pairWait;
      changed();
      while (o.now() < mine.until && !mine.cancelled && !stopped) {
        await sleep(o.pairPoll);
        if (!isTrusted()) throw E('untrusted'); // the network changed under us: stop, nothing is kept
        changed(); // the page counts down
        const ok = await enqueue(w, async () => {
          const h = await helloNow(w, ip);
          if (h.paired !== st.laptopId) return false;
          await callNow(w, '/api/time', { utc: Math.floor(o.now() / 1000) }, false, key, ip); // the proof (it also sets the watch clock)
          return true;
        }).catch(() => false);
        if (ok && !w.key) {
          w.key = key; w.ip = ip; w.seen = o.now(); w.live = { at: w.seen, net: netId() }; w.pairedTo = ''; w.nonce = ''; w.cs = []; w.k2 = w.k2new = ''; w.old = true; w.air = true; w.own = true; w.forgot = false; w.chip = ''; delete w.heard;
          fails.delete(ip); lockedUntil.delete(ip);
          persist(true);
          return { ok: true };
        }
      }
      throw E(mine.cancelled ? 'cancelled' : 'pair-timeout');
    } finally { if (pairing === mine) pairing = null; changed(); }
  }
  function pairCancel() { if (pairing) { pairing.cancelled = true; if (pairing.cable && !hsw.disarm('cancelled')) hsw.secureAnswer(false); } return true; }
  // unlink: tell the watch if it can be reached, then drop the key here either way
  async function forget(id) {
    const w = watchOf(id);
    let told = false;
    const reach = mayCall(w) && !(hsw && hsw.open(id)); // (decided before the keys go: a watch that has K2 is only told the old way where that is allowed)
    if (hsw) { // HYPERSPACE Watch: both keys and the connection go at once, before anything is waited for
      w.forgetting = true; w.k2 = w.k2new = ''; hsw.drop(id); // (and no new login while the old kind of watch is still being told)
    }
    if (w.key && reach) told = await call(id, '/api/unpair').then((j) => !!j.ok, () => false);
    delete w.forgetting; w.key = ''; w.nonce = ''; w.wnonce = ''; w.cs = []; w.pairedTo = ''; delete w.live;
    // Forgotten is this device, by its id and its chip, for good: plugged in or not, it is only linked again by LINK and digits
    w.forgot = true; w.air = true; if (onCable(id) && cable.here().chip) w.chip = cable.here().chip;
    const l = [...st.watches.values()].filter((x) => x.forgot); if (l.length > MAX_FORGOT) st.watches.delete(l.sort((a, b) => (a.seen || 0) - (b.seen || 0))[0].id);
    persist(true); changed();
    return { ok: true, told };
  }

  // ---------- start / stop ----------
  async function start() {
    stopped = false;
    loadState();
    server = await listen(o.httpPort, Math.max(1, o.httpTries));
    if (stopped) { try { server?.close(); } catch {} return state(); }
    st.port = server ? server.address().port : 0;
    st.running = !!server;
    tx = dgram.createSocket({ type: 'udp4' });
    tx.on('error', (e) => o.log('watch beacon: ' + (e.code || e.message)));
    await new Promise((r) => { tx.once('listening', r); tx.once('error', r); tx.bind(0, o.bind === '127.0.0.1' ? '127.0.0.1' : undefined); });
    try { tx.setBroadcast(true); } catch {}
    rx = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    rx.on('error', (e) => { st.hears = false; o.log('watch hello listener: ' + (e.code || e.message)); });
    rx.on('message', (m, from) => { try { onHello(m, from); } catch {} });
    await new Promise((r) => { rx.once('listening', () => { st.hears = true; r(); }); rx.once('error', r); rx.bind(o.helloPort, o.bind); });
    if (st.running) { beaconTick(); beaconTimer = setInterval(beaconTick, o.beaconEvery); beaconTimer.unref?.(); }
    changed();
    return state();
  }
  function stop() {
    stopped = true;
    clearInterval(beaconTimer); clearTimeout(emitTimer); emitTimer = null;
    if (saveTimer) persist(true);
    if (pairing) pairing.cancelled = true;
    if (cable) cable.off('wait'); // (the other HYPERSPACE may take over: the watch comes back to that one)
    if (hsw) hsw.stop(); // (the http server doesn't know these connections any more)
    for (const s of [rx, tx]) { try { s?.close(); } catch {} }
    try { server?.close(); server?.closeAllConnections?.(); } catch {}
    rx = tx = server = null; st.running = false; st.hears = false;
  }

  return { start, stop, state, changed, pair, pairCancel, forget, status, screen, notify, buzz, wake, find, setTime,
    // SECURE LINK (hsw/1 section 2a): secure(id) ends when both sides said yes, or fails; secureAnswer(true, the digits shown) = CODES MATCH, (false) = CANCEL
    secure: (id) => { watchOf(id); return hsw ? hsw.secure(id) : Promise.reject(E('nowhere')); }, secureAnswer: (yes, code) => (hsw ? hsw.secureAnswer(yes === true, code) : false),
    switched: () => { if (hsw) hsw.switched(); }, linking: () => !!pairing || !!(hsw && hsw.linking()), cable, look: async () => ({ ok: !!(cable && (await cable.look())) }), control: () => { if (hsw) hsw.control(); if (cable) cable.tick(); changed(); }, touched: (what) => { if (hsw) hsw.touched(what); }, hswCount: () => (hsw ? hsw.count() : null),
    // for the Wi-Fi handover only (provision.js): the watches with a proved key of their own. Never sent to the page.
    secured: () => [...st.watches.values()].filter((w) => w.key && w.k2 && w.air !== false).map((w) => ({ id: w.id, k2: w.k2, here: !!(hsw && hsw.open(w.id)) || mayCall(w) })),
    setOld: (id, on) => { watchOf(id).old = on === true; persist(true); changed(); },
    ports: () => ({ http: st.port, hello: rx && st.hears ? rx.address().port : 0 }),
    hasWatch: (id) => st.watches.has(id), isLinked: (id) => { const w = st.watches.get(id); return !!w && isLinked(w); } };
}

module.exports = { create };
