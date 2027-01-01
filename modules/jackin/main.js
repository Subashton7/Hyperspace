// JACK IN background side. Off until the host presses START; listens only until STOP or the app quits.
//
// This file is the ONLY place that touches HYPERSPACE (ctx). The guest door (server.js, room.js, games.js, ws.js,
// protocol.js) is plain Node with no way back in: it hands out one clean frame object per tick (for the big screen)
// and nothing else, and it takes in only the fixed list of messages protocol.js allows. The calls below are the
// host's own (they come from HYPERSPACE's window, never from a phone) and are all named jackin*.
//   - separate from the phone remote: its own server, its own port (47900 up), its own random room code per session;
//     it shares no pairing key, route, handler or cookie with src/remote.js and never uses ctx.shared.net
//   - 'jackin' / 'jackin-state' events are NOT in Core's PHONE_EVENTS, so they never go to a paired phone either
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('./protocol.js');
const { Room } = require('./room.js');
const Server = require('./server.js');

const readFiles = () => { const f = {}; for (const n of Object.keys(Server.FILES)) f[n] = fs.readFileSync(path.join(__dirname, n)); return f; };

function register(ctx) {
  // T = a test run (modules/jackin/test.js): loopback allowed, a chosen adapter, no QR library needed
  const T = ctx.jackinTest || null;
  let srv = null, room = null, info = null, qr = '', hidden = false, note = '', timer = null, startedAt = 0;
  const emit = (ev, d) => { try { ctx.broadcast(ev, d); } catch {} };

  const adapterList = () => (T && T.adapters) || Server.adapters(os.networkInterfaces());
  const state = () => {
    const i = srv ? srv.info() : null;
    return {
      running: !!srv, url: srv ? info.url : '', ip: info ? info.ip : '', port: info ? info.port : 0, adapter: info ? info.adapter : '', qr: srv ? qr : '',
      hidden, locked: room ? room.locked : false, scene: room ? room.scene : 0, scenes: P.SCENES, games: P.GAME_NAMES, autoVote: room ? room.autoVote : true,
      hits: i ? i.hits : 0, joinedEver: i ? i.joinedEver : 0, startedAt, now: Date.now(), maxGuests: room ? room.maxGuests : 30, note,
      adapters: adapterList().map((a) => ({ name: a.name, ip: a.ip, wifi: a.wifi, virtual: a.virtual })),
    };
  };
  const push = () => emit('jackin-state', state());

  async function start(o) {
    if (srv) return { ok: false, error: 'JACK IN is already on.' };
    const list = adapterList();
    if (!list.length) return { ok: false, error: 'No Wi-Fi or network connection found. Connect this laptop to your Wi-Fi first, then press START again.' };
    const asked = o && typeof o.ip === 'string' && o.ip ? o.ip : '';
    const want = asked ? list.find((a) => a.ip === asked) : null;
    if (asked && !want) return { ok: false, error: 'The network you picked is not there any more. Choose again, or reconnect to your Wi-Fi.' };
    const ad = want || list.find((a) => !a.virtual); // (the list is sorted, a real Wi-Fi first; a VPN or virtual switch is only ever used when the host picks it by hand)
    if (!ad) return { ok: false, error: 'Only a VPN or virtual network was found, not your Wi-Fi. Connect to Wi-Fi, or pick the network by hand in the list.' };
    const max = o && Number.isInteger(o.maxGuests) ? Math.max(2, Math.min(40, o.maxGuests)) : 30;
    room = new Room({ maxGuests: max });
    srv = Server.create({ room, files: readFiles(), allowLoopback: !!(T && T.loopback), limits: T && T.limits, log: (m) => console.warn('jackin: ' + m),
      onFrame: (fr) => emit('jackin', fr) });
    try {
      info = await srv.start(ad, T && T.port !== undefined ? T.port : undefined);
      info.adapter = ad.name; info.mask = ad.mask;
    } catch (e) { srv = null; room = null; info = null; return { ok: false, error: 'Could not open the room: ' + (e && e.message) }; }
    try { qr = T && T.noQr ? '' : await require('qrcode').toDataURL(info.url, { margin: 2, width: 560, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }); } catch (e) { qr = ''; console.warn('jackin: no QR picture: ' + (e && e.message)); }
    startedAt = Date.now(); hidden = false; note = '';
    clearInterval(timer);
    if (!(T && T.noWatch)) { // the Wi-Fi moved or went away: the room closes rather than stay open on the wrong network
      timer = setInterval(() => { if (srv && !adapterList().some((a) => a.ip === info.ip && a.name === info.adapter && a.mask === info.mask)) stop('The network changed, so JACK IN stopped. Press START to open a new room.'); }, (T && T.watchMs) || 5000);
      timer.unref && timer.unref();
    }
    push();
    return { ok: true, ...state() };
  }
  function stop(why) {
    clearInterval(timer); timer = null;
    if (srv) { try { srv.stop(); } catch {} }
    srv = null; room = null; info = null; qr = ''; startedAt = 0; note = why || '';
    push();
    return { ok: true, ...state() };
  }
  if (ctx.app && typeof ctx.app.once === 'function') ctx.app.once('quit', () => { if (srv) stop(); });
  // the laptop going to sleep ends the room too: it may wake up on another network that hands out the same address
  try { const pm = !T && require('electron').powerMonitor; if (pm) pm.on('suspend', () => { if (srv) stop('The laptop went to sleep, so JACK IN stopped. Press START to open a new room.'); }); } catch {}

  const num = (v) => (Number.isInteger(v) ? v : -1);
  return {
    jackinState: async () => state(),
    jackinStart: (o) => start(o && typeof o === 'object' ? o : {}),
    jackinStop: async () => stop(),
    jackinScene: async (i) => { if (!room || !room.setScene(num(i), Date.now())) return { ok: false }; push(); return { ok: true }; },
    jackinGame: async (kind) => {
      if (!room) return { ok: false, error: 'Press START first.' };
      if (kind === 'stop') { room.stopGame(Date.now()); return { ok: true }; }
      const e = room.startGame(typeof kind === 'string' ? kind : '', Date.now());
      return e ? { ok: false, error: e } : { ok: true };
    },
    jackinLock: async (b) => { if (!room) return { ok: false }; room.setLocked(b === true); push(); return { ok: true }; },
    jackinHide: async (b) => { hidden = b === true; push(); return { ok: true }; },
    jackinAuto: async (b) => { if (!room) return { ok: false }; room.autoVote = b === true; push(); return { ok: true }; },
    jackinVoteNow: async () => { if (!room) return { ok: false }; room.voteNow(Date.now()); return { ok: true }; },
    jackinKick: async (id) => { if (!srv || num(id) < 1) return { ok: false }; return { ok: srv.kick(id) }; },
  };
}

module.exports = { register };
