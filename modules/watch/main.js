// WATCH background side: links HYPERSPACE to a DIY watch on the same Wi-Fi (wire contract v2.2, see logic.js).
// link.js does the network part; this file fills in what only the app knows:
//   - the laptop's numbers for the watch (cpu, memory, disk, battery, what is playing, volume)
//   - what the watch's buttons do here (play, next, previous, volume, mute, lock, find this laptop)
//   - whether this Wi-Fi is trusted: the SAME list as the phone link (Core offers it as ctx.shared.net). Read-only:
//     this module never trusts a network or changes that list. No list yet, or network not known = not trusted.
//   - where the pairing key is kept: watch.json in HYPERSPACE's own data folder, encrypted with Windows' own
//     protection (safeStorage), never in the app's settings (those are sent to every page) and never in a log.
//     (HYPERSPACE Watch's own second key is kept the same way.)
//     If Windows can't encrypt, the key is not written at all: the link then lasts until HYPERSPACE closes.
// Nothing starts before the app is ready. Dev test runs (HS_SNAPSHOT) never touch the real network: the link stays off
// unless HS_WATCH_TEST names loopback test ports, and then the buttons from the watch do nothing real.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('./logic.js');
const Link = require('./link.js');
const { createPages, oops } = require('./pages.js');
const Provision = require('./provision.js');

// HS_WATCH_TEST="http=18765,hello=47901,beacon=47900,watch=18080,trust=1" (dev test runs only)
function testPorts(text) {
  const t = {};
  for (const part of String(text || '').split(',')) { const [k, v] = part.split('='); if (/^(http|hello|beacon|watch|trust)$/.test(k) && /^\d{1,5}$/.test(v || '')) t[k] = +v; }
  return t.http && t.hello && t.beacon && t.watch ? t : null;
}

// ---------- the laptop's numbers and what the watch's buttons do ----------
// Its own function so the tests can drive it with stand-ins. T = a test run (see register), trusted() = is this Wi-Fi
// on the trusted list, lockNow = the fallback when HyperCore can't lock the screen.
function laptopSide(ctx, { T = null, trusted = () => false, lockNow = null } = {}) {
  const electron = () => { try { return require('electron'); } catch { return {}; } };
  const core = (cmd, args) => { const f = ctx.shared && ctx.shared.coreCall; return f ? Promise.resolve().then(() => f(cmd, args)) : Promise.reject(new Error('not available')); };
  const live = { top: '', procs: 0, win: '', song: '', artist: '', play: -1, vol: -1 };
  const lastAt = {};
  const due = (k, ms) => { const now = Date.now(); if (now - (lastAt[k] || 0) < ms) return false; lastAt[k] = now; return true; };
  let sampling = false, disk = { at: 0, pct: 0, free: 0 };
  const QUIET = new Set(['idle', 'system', 'system idle process', 'memory compression', 'registry', 'secure system']);
  // the slower readings are fetched in the background, and only while a linked watch is asking; /w never waits for them
  // light = only what is playing and the volume (HYPERSPACE Watch's live numbers): no program list, no window title
  async function sample(light) {
    if (sampling || T) return;
    sampling = true;
    try {
      if (due('media', 2000)) {
        const m = await core('media.get').catch(() => null);
        if (m && m.available) { live.song = m.title || ''; live.artist = m.artist || ''; live.play = m.status === 'playing' ? 1 : 0; }
        else if (m) { live.song = ''; live.artist = ''; live.play = -1; }
      }
      if (due('vol', 2000)) {
        const v = await core('audio.getVolume').catch(() => null);
        if (v && typeof v.level === 'number') live.vol = v.muted ? 0 : Math.round(v.level * 100);
      }
      if (!light && due('procs', 4000) && ctx.getProcs) {
        const p = await Promise.resolve().then(() => ctx.getProcs()).catch(() => null);
        if (p && Array.isArray(p.list) && p.list.length) {
          live.procs = p.total || p.list.length;
          let best = null;
          for (const x of p.list) if (x && x.name && !QUIET.has(String(x.name).toLowerCase()) && (!best || (x.cpu || 0) > (best.cpu || 0))) best = x;
          live.top = best ? String(best.name).replace(/\.exe$/i, '') : '';
        }
      }
      if (!light && trusted() && due('win', 2000)) { // the window you last worked in (HYPERSPACE's own windows don't count)
        const a = await core('keys.lastApp').catch(() => null);
        const f = a && a.app ? await core('win.find', { exe: a.app }).catch(() => null) : null;
        live.win = f && f.ok && f.win && f.win.title ? String(f.win.title) : '';
      }
    } catch {} finally { sampling = false; }
  }
  function vitals(light) {
    if (T && T.vitals) return T.vitals();
    sample(light);
    const now = Date.now();
    if (now - disk.at > 30e3) {
      disk.at = now;
      try { const s = fs.statfsSync((process.env.SystemDrive || 'C:') + '\\'); const size = s.blocks * s.bsize, free = s.bfree * s.bsize; if (size > 0) disk = { at: now, pct: (1 - free / size) * 100, free: free / 2 ** 30 }; } catch {}
    }
    let p = null; try { p = ctx.getPerf ? ctx.getPerf() : null; } catch {}
    const total = os.totalmem(), used = total - os.freemem();
    let plug = 1; try { const pm = electron().powerMonitor; if (pm) plug = pm.isOnBatteryPower() ? 0 : 1; } catch {}
    const bat = p && p.battery && typeof p.battery.pct === 'number' ? p.battery.pct : -1;
    return {
      cpu: p ? p.cpu : 0, ram: (used / total) * 100, ramu: used / 2 ** 30, ramt: total / 2 ** 30,
      disk: disk.pct, diskf: disk.free, bat, plug: bat < 0 ? 1 : plug, batl: -1, // (nothing in the app measures "minutes left")
      rx: p && p.net ? (p.net.rx || 0) / 1024 : 0, tx: p && p.net ? (p.net.tx || 0) / 1024 : 0,
      up: os.uptime(), procs: live.procs, top: live.top, win: live.win, song: live.song, artist: live.artist, play: live.play, vol: live.vol,
    };
  }

  // ---------- the same for HYPERSPACE Watch (hsw/1) ----------
  // Only what is really known: a missing number is left out, never sent as 0. gb = the plain numbers the LAPTOP page adds.
  const past = [];
  function numbers() {
    if (T && T.numbers) return T.numbers();
    const v = vitals(true);
    let p = null; try { p = ctx.getPerf ? ctx.getPerf() : null; } catch {}
    const n = (x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : undefined), t = (p && p.temps) || {};
    if (p && due('past', 10e3)) { past.push(n(p.cpu) || 0); if (past.length > 60) past.shift(); }
    return { cpu: p ? n(p.cpu) : undefined, gpu: p ? n(p.gpu) : undefined, ct: n(t.cpu) || undefined, gt: n(t.gpu) || undefined, ram: n(v.ram), bat: v.bat >= 0 ? n(v.bat) : undefined, plug: v.plug,
      rx: p && p.net ? n(v.rx) : undefined, tx: p && p.net ? n(v.tx) : undefined,
      play: { s: live.play, ...(live.song ? { x: live.song, y: live.artist } : {}), ...(live.vol >= 0 ? { vol: live.vol } : {}) },
      ramu: v.ramu, ramt: v.ramt, disk: v.disk, diskf: v.diskf, up: v.up, past };
  }
  // the music buttons: "vol" sets it (0-100), the rest is what the old buttons do. Nothing here can jump inside a song.
  async function media(a, v) {
    if (a === 'vol') {
      if (typeof v !== 'number' || !(v >= 0 && v <= 100)) throw oops('That volume doesn\'t fit');
      if (T) { if (T.ran) T.ran.push(`vol ${v}`); return 'Volume'; }
      await core('audio.volume', { level: v / 100, muted: false }); live.vol = Math.round(v); return `Volume ${Math.round(v)}%`;
    }
    if (a === 'seek') throw oops('The laptop can\'t jump inside a song');
    if (!['play', 'next', 'prev', 'mute'].includes(a)) throw oops('This laptop doesn\'t know that');
    await run(a); lastAt.media = lastAt.vol = 0; sample(true);
    return 'Done';
  }

  // ---------- the watch's buttons ----------
  async function run(cmd) {
    if (T) { if (T.ran) T.ran.push(cmd); return; } // test runs never lock, beep or change the volume
    if (cmd === 'play') return core('media.cmd', { action: 'toggle' });
    if (cmd === 'next' || cmd === 'prev') return core('media.cmd', { action: cmd });
    if (cmd === 'volup' || cmd === 'voldn') {
      const v = await core('audio.getVolume');
      const level = Math.max(0, Math.min(1, (v.level || 0) + (cmd === 'volup' ? 0.06 : -0.06)));
      return core('audio.volume', cmd === 'volup' ? { level, muted: false } : { level });
    }
    if (cmd === 'mute') { const v = await core('audio.getVolume'); return core('audio.volume', { muted: !v.muted }); }
    if (cmd === 'lock') {
      const fallback = lockNow || (() => { require('child_process').spawn('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {}); });
      return core('lock').catch(fallback);
    }
    if (cmd === 'find') { // "where is my laptop": a Windows notification with its sound, three beeps, a flashing taskbar button
      try { ctx.notify && ctx.notify({ title: 'HYPERSPACE', body: 'Your watch is looking for this laptop.', silent: false, view: 'watch' }); } catch {}
      try { const { shell } = electron(); for (let i = 0; i < 3; i++) setTimeout(() => { try { shell.beep(); } catch {} }, i * 450); } catch {}
      try { const w = ctx.getWin && ctx.getWin(); if (w && !w.isDestroyed()) { w.flashFrame(true); setTimeout(() => { try { if (!w.isDestroyed()) w.flashFrame(false); } catch {} }, 8000); } } catch {}
      try { ctx.broadcast('toast', 'YOUR WATCH IS LOOKING FOR THIS LAPTOP'); } catch {}
    }
  }

  return { vitals, run, sample, live, numbers, media };
}

// ---------- kept on disk ----------
// watch.json: the laptop id and, per watch, id, name, last address, last seen, software and the pairing key. The key
// is only ever written encrypted (safe() = Electron's safeStorage, or nothing). When encryption is not there the key is
// NOT written (it stays in memory for this run), and a key found in the file as plain text is never read.
function makeStore(file, safe, platform = process.platform) {
  const KINDS = ['key', 'k2', 'k2new'];  // the linking key, and HYPERSPACE Watch's own one (proved / not proved yet)
  const sealed = new Map(); // watch id + kind -> { key, enc }: the encrypted copy that is on disk for it
  // Can this computer really encrypt? On Linux without a keyring Electron still says yes, but then "encrypts" with a
  // password everybody knows (backend "basic_text"): that counts as no, and so does a backend it can't name.
  const can = () => {
    try {
      const s = safe();
      if (!s || !s.isEncryptionAvailable()) return false;
      if (platform === 'linux') { const b = typeof s.getSelectedStorageBackend === 'function' ? s.getSelectedStorageBackend() : 'unknown'; if (b === 'basic_text' || b === 'unknown') return false; }
      return true;
    } catch { return false; }
  };
  const load = () => {
    let j; try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
    if (!j || typeof j !== 'object') return null;
    return { laptopId: j.laptopId, watches: (Array.isArray(j.watches) ? j.watches : []).filter((w) => w && typeof w === 'object').map((w) => {
      const out = { ...w };
      for (const k of KINDS) {
        const enc = w[k] && typeof w[k] === 'object' && typeof w[k].enc === 'string' ? w[k].enc : ''; // { hex } is ignored
        let key = '';
        if (enc && can()) { try { key = String(safe().decryptString(Buffer.from(enc, 'base64'))); } catch {} }
        if (L.KEY_RE.test(key)) sealed.set(`${w.id} ${k}`, { key, enc }); else key = '';
        out[k] = key;
      }
      return out;
    }) };
  };
  const save = (s) => {
    const out = { laptopId: s.laptopId, watches: s.watches.map((w) => {
      const row = { id: w.id, name: w.name, ip: w.ip, seen: w.seen, fw: w.fw, ...(w.old === false ? { old: false } : {}), ...(w.chip ? { chip: w.chip } : {}), ...(w.air === false ? { air: false } : {}), ...(w.forgot ? { forgot: true } : {}), ...(w.own ? { own: true } : {}) };
      for (const k of KINDS) {
        const at = `${w.id} ${k}`, key = w[k];
        if (!key) { sealed.delete(at); continue; }
        let have = sealed.get(at);
        if (!have || have.key !== key) { // a new key: encrypt it, or keep it off the disk
          have = null; sealed.delete(at);
          if (can()) { try { have = { key, enc: safe().encryptString(key).toString('base64') }; sealed.set(at, have); } catch {} }
        }
        if (have) row[k] = { enc: have.enc };
      }
      return row;
    }) };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(out, null, 1));
    fs.renameSync(file + '.tmp', file);
  };
  return { load, save, kept: (id) => sealed.has(`${id} key`) }; // kept(id): is this watch's key safely on disk?
}

// ---------- trusted Wi-Fi ----------
// Core's hook ({ name, trusted(), refresh() }, read-only) remembers the network's name from the last time it looked.
// That name is only believed while this computer's adapters and addresses are EXACTLY as they were when that look
// started: the moment anything changes (Wi-Fi dropped, another network joined) the answer is "not trusted" until a new
// look has finished on the changed adapters. hook() -> the hook or null; sigNow() -> the adapters as one string.
// tick() asks for a new look when the adapters changed, once a minute, and every 10 s while the name is not known.
function netGate(hook, sigNow, now = Date.now) {
  let okSig = null, at = -1e12, busy = false;
  const current = () => { try { return okSig !== null && sigNow() === okSig; } catch { return false; } };
  const trusted = () => { try { const n = hook(); return !!n && current() && !!n.trusted(); } catch { return false; } };
  const name = () => { try { const n = hook(); return n && current() ? n.name : null; } catch { return null; } };
  const raw = () => { try { const n = hook(); return n ? n.name : null; } catch { return null; } }; // as last read, believed or not
  function tick(done) {
    let n = null, sig = '';
    try { n = hook(); sig = sigNow(); } catch { return; }
    if (!n || typeof n.refresh !== 'function' || busy) return;
    const t = now();
    if (sig === okSig && !(n.name === null && t - at > 10e3) && t - at < 60e3) return;
    busy = true; at = t;
    // the name counts for the adapters as they were BEFORE the look, and only if they are still the same after it
    Promise.resolve().then(() => n.refresh()).then(() => { let after = null; try { after = sigNow(); } catch {} okSig = after === sig ? sig : null; }, () => { okSig = null; })
      .then(() => { busy = false; if (done) { try { done(); } catch {} } });
  }
  return { trusted, name, raw, tick };
}
const adapterSig = () => Object.entries(os.networkInterfaces()).map(([k, a]) => `${k}=${(a || []).map((x) => `${x.address}/${x.netmask}/${x.mac}`).join(',')}`).sort().join('|');

function register(ctx) {
  const file = path.join(ctx.dataDir, 'watch.json');
  // T = a test run: loopback only, given ports, pretend buttons. ctx.watchTest comes from modules/watch/test.js.
  const T = ctx.watchTest || (ctx.snapshot ? testPorts(process.env.HS_WATCH_TEST) : null);
  // an ordinary dev test run (HS_SNAPSHOT, HS_SERVER, or a dev copy started from a Claude session): no watch link at all
  const dev = !!(ctx.app && ctx.app.isPackaged === false);
  const off = !T && (!!ctx.snapshot || (dev && !!(process.env.HS_SERVER || process.env.CLAUDECODE)));
  const electron = () => { try { return require('electron'); } catch { return {}; } };

  const store = makeStore(file, () => (T && T.noEncrypt ? null : electron().safeStorage)); // (noEncrypt: test.js only)
  // "volatile" = a linked watch whose key could not be saved (no encryption): the page says the link ends when the app closes
  const withFlag = (s) => { if (s && Array.isArray(s.watches)) { s.switches = switches(); s.claude = claudeState(); s.mouse = mouseWho(); s.handover = provision.status(); s.volatile = s.watches.some((w) => w.mine && !store.kept(w.id)); } return s; };

  // ---------- trusted Wi-Fi: the phone link's own list ----------
  // Core's hook, all read-only: refresh() only reads the network's name again (it changes nothing). netGate (above)
  // stops believing that name the moment the adapters change.
  const gate = netGate(() => (ctx.shared && ctx.shared.net) || null, adapterSig);
  const trusted = () => (T ? !!T.trust : gate.trusted());
  const netName = () => (T ? (T.trust ? 'test network' : 'Some Cafe Wi-Fi') : gate.name());
  const netTick = () => gate.tick(() => link.changed());
  // Beacons, hellos and calls stay on the adapter the trusted name belongs to: on a Wi-Fi network only the Wi-Fi
  // adapter, so nothing goes out through (or is believed from) a VPN, a virtual switch or a second network.
  // gate.raw() = the network's name as last read, even while it is not (or not yet again) trusted.
  const nets = () => L.homeAdapters(os.networkInterfaces(), gate.raw());

  const { vitals, run, numbers, media } = laptopSide(ctx, { T, trusted });

  // ---------- HYPERSPACE Watch (hsw/1) ----------
  // The switches on the WATCH page; the phone and the watch have no call that reaches them. All off until switched on there, but one:
  // test = TEST MODE, the watch on this laptop's own USB cable (contract section 10). control = LET MY WATCH CONTROL THIS LAPTOP, for Wi-Fi.
  // mouse = off after STOP, until it is allowed again there. On the cable a STOP lasts until the watch is unplugged (mouseCable, contract section 12).
  const SW = ['pages', 'wifi', 'test', 'control', 'mouse'], ON = new Set(['test', 'mouse']);
  const sw = (k) => { const c = (ctx.config && ctx.config.watch) || {}; return ON.has(k) ? c[k] !== false : c[k] === true; };
  const shared = () => ctx.shared || {};
  // while a watch or a phone has the mouse (or had it a moment ago) nothing is switched on, linked or confirmed: it could be clicking that itself
  const mouse = T ? T.mouse || null : { open: (a) => (shared().watchMouse ? shared().watchMouse.open({ ...a, guard }) : { ok: false, why: 'This laptop can\'t do that' }), steps: (id, l) => shared().watchMouse.steps(id, l), close: (id, why) => shared().watchMouse.close(id, why), stop: () => shared().watchMouse && shared().watchMouse.stop() };
  // A watch must never confirm its own rights with its own pointer: no steps at all while something is being linked, no clicks while the
  // WATCH page is in front (the page says so twice a second, and at once when that changes).
  let frontAt = -1e12;
  const guard = () => (link.linking() ? 'all' : Date.now() - frontAt < 1500 ? 'clicks' : '');
  if (T) { T.guard = guard; T.mouseOn = (c) => mouseOn(c); T.unplugged = () => unplugged(); }
  const free = () => { const f = T ? T.controlled : shared().controlled; if (f && f()) throw Object.assign(new Error('controlled'), { code: 'controlled' }); };
  const mouseWho = () => { const m = T ? T.mouse : shared().watchMouse; return m && m.state ? m.state().who : null; };
  const fans = T ? T.fans || null : shared().watchFans || null; // (a test run never reaches the real fans, mouse or cable)
  const setSw = (k, on) => { if (!SW.includes(k) || !ctx.config) throw new Error('no such switch'); if (on === true) free(); ctx.config.watch = { ...(ctx.config.watch || {}), [k]: on === true }; if (k === 'mouse') delete ctx.config.watch.mouseCable; if (ctx.saveConfig) ctx.saveConfig(); if (k === 'pages') link.switched(); if (k === 'test' || k === 'control' || k === 'mouse') link.control(); link.changed(); };
  const mouseOn = (cable) => sw('mouse') || (!!cable && !!ctx.config && !!ctx.config.watch && ctx.config.watch.mouseCable === true);
  const unplugged = () => { if (!ctx.config || sw('mouse') || mouseOn(true)) return; ctx.config.watch = { ...(ctx.config.watch || {}), mouseCable: true }; if (ctx.saveConfig) ctx.saveConfig(); };
  // Is Windows locked? Then being on the cable is no permission, and nothing is linked by itself. Two ways to know, one is enough: Windows'
  // own lock and unlock events, and its state now (can't tell: counts as locked). Asked for every message, so the state is kept for 150 ms
  let lockSaid = false, lockWas = true, lockAt = -1e12;
  const locked = () => {
    if (T) return !!(T.locked && T.locked());
    if (lockSaid) return true;
    const t = Date.now(); if (t - lockAt < 150 && t >= lockAt) return lockWas;
    lockAt = t; lockWas = true; lockWas = !['active', 'idle'].includes(electron().powerMonitor.getSystemIdleState(3600));
    return lockWas;
  };
  const watchLock = () => { const pm = electron().powerMonitor; for (const [ev, on] of [['lock-screen', true], ['unlock-screen', false]]) pm.on(ev, () => { lockSaid = on; lockAt = -1e12; link.control(); }); };
  const switches = () => Object.fromEntries(SW.map((k) => [k, sw(k)]));
  // the phone's own functions, a short allow-list of them (Core: src/watch-phone.js); an older Core has none: then only LAPTOP is there
  // show(view): OPEN ON LAPTOP, brings a page up in the HYPERSPACE window that is open. hsw.js has checked that this watch may control the laptop
  const show = (view) => { const f = T ? T.show : shared().showView; if (!f || f(view) !== true) throw oops('Open HYPERSPACE on the laptop first.'); return 'Open on the laptop'; };
  const pages = createPages({ phone: (T && T.phone) || (ctx.shared && ctx.shared.phone) || null, fans, numbers, show });
  // restart and power off: Core's own rules and countdown (src/laptop-power.js). A test run only ever gets a stand-in
  const power = T ? T.power || null : shared().power || null;
  // MY WATCH MAY ANSWER CLAUDE (ask.js; the THREADS add-on has the road to Claude, without it there is no such switch). A test run: a stand-in
  const asks = T ? T.asks || null : shared().claudeAsks || null;
  const claudeState = () => (asks ? { on: asks.on() === true, hook: asks.hook(), wanted: !!asks.wanted() } : null);
  const version = () => { try { return ctx.app.getVersion(); } catch { return ''; } };
  // the warm-up of slow pages waits while the laptop runs on its battery (Electron can't tell battery saver apart, so: any time on battery)
  const calm = () => { try { const pm = electron().powerMonitor; return !pm || !pm.isOnBatteryPower(); } catch { return true; } };
  const hsw = { pages, numbers, media, pagesOn: () => sw('pages'), testOn: () => sw('test'), controlOn: () => sw('control'), mouseOn, mouse, power, asks, hasFans: () => !!fans, looks: (on) => { const f = !T && shared().watchLooks; if (f) f(on); }, calm, app: version, sys: (a) => run(a).then(() => (a === 'lock' ? 'Locked' : 'Ringing')), ...((T && T.hsw) || {}) };
  const hot = () => L.hotspotAdapter(os.networkInterfaces());

  const link = Link.create({
    // (a test run talks to the pretend watch on this computer, so there, and only there, 127.0.0.1 is the one allowed address)
    ...(T ? { bind: '127.0.0.1', httpPort: T.http, httpTries: 1, helloPort: T.hello, beaconPort: T.beacon, watchPort: T.watch, targets: () => ['127.0.0.1'], addrOk: (ip) => ip === '127.0.0.1', ...(T.link || {}) }
      : { targets: () => { const n = nets(); return L.broadcastTargets(n.ifaces, { limited: !n.wifiOnly }); }, addrOk: (ip) => L.localWatchAddr(ip, nets().ifaces),
        hotTargets: () => L.broadcastTargets(hot(), { limited: false }), hotOk: (ip) => L.localWatchAddr(ip, hot()) }),
    cable: T ? (T.cable ? { on: () => sw('test'), ...T.cable } : null) : !off && shared().cable ? { on: () => sw('test'), port: shared().cable } : null,
    // (never without a word: whoever sits here sees that something was linked. No sound)
    itself: () => { if (T) { T.told = (T.told || 0) + 1; return; } try { ctx.notify && ctx.notify({ title: 'HYPERSPACE', body: 'Your watch is linked over the cable. Not your watch? Press FORGET on the WATCH page: then it stays out.', silent: true, view: 'watch' }); } catch {} },
    locked, unplugged, hsw, vitals, trusted, netName, netId: T ? () => 'test' : adapterSig, run, load: store.load, save: store.save,
    emit: (ev, data) => { try { ctx.broadcast(ev, ev === 'watch' ? withFlag(data) : data); } catch {} },
    log: (m) => console.warn('watch: ' + m),
  });

  // HAND MY WATCH THE WI-FI (provision.js): only a Wi-Fi on the phone link's trusted list counts. A test run never reaches HyperCore.
  const provision = Provision.create({ enabled: () => sw('wifi'), watches: () => link.secured(), network: () => { const n = trusted() ? netName() : null; return n && n !== 'wired network' ? n : null; },
    ask: async (a) => (T ? (T.ble ? T.ble(a) : Promise.reject(new Error('unknown command'))) : ctx.shared && ctx.shared.coreCall ? ctx.shared.coreCall('hsw.ble', a) : Promise.reject(new Error('not available to modules'))), changed: () => link.changed(), log: (m) => console.warn('watch: ' + m) });
  if (T) T.provision = provision;

  if (!T && !off && shared().cable) shared().cable.listen((e) => { if (link.cable) link.cable.event(e); });
  if (T && T.cable) T.cableEvent = (e) => link.cable.event(e);
  if (!off && shared().onChange) shared().onChange((what) => link.touched(what));
  let lockHeard = false, started = null, netTimer = null, bleTimer = null, cableTimer = null, lockTries = 0;
  // Only the HYPERSPACE that holds the one-at-a-time lock runs the link. A second launch (the desktop icon or the
  // laptop's HYPERSPACE key while it is already open) gets as far as "ready" before it hands over and quits; without
  // this it would open the next port and send a beacon with the wrong port. A relaunch waits for the old one to let go.
  const holdsLock = () => { try { return !ctx.app || typeof ctx.app.hasSingleInstanceLock !== 'function' || ctx.app.hasSingleInstanceLock(); } catch { return true; } };
  function start() {
    if (off || started) return started;
    if (!T && !holdsLock()) { if (lockTries++ < 40) { const t = setTimeout(start, 500); t.unref?.(); } return null; }
    if (!T && !lockHeard) { lockHeard = true; try { watchLock(); } catch (e) { console.warn('watch: no lock events:', e.message); } } // (then the state alone tells)
    started = link.start().catch((e) => console.error('watch: could not start:', e.message));
    bleTimer = setInterval(() => provision.tick(), 1000); bleTimer.unref?.();
    // (again and again: HyperCore can come late or start anew, and saying it twice does nothing. The first time right after the link is up)
    if (link.cable) { started.then(() => link.cable.tick()); cableTimer = setInterval(() => link.cable.tick(), 2000); cableTimer.unref?.(); }
    if (!T) { netTick(); netTimer = setInterval(netTick, 1000); netTimer.unref?.(); }
    return started;
  }
  const ready = () => started || start();
  const app = ctx.app;
  if (app && typeof app.whenReady === 'function') {
    app.whenReady().then(start);
    app.once('quit', () => { clearInterval(netTimer); clearInterval(bleTimer); clearInterval(cableTimer); link.stop(); }); // ('quit' also fires on app.exit)
  }

  // every call answers { ok: true, ... } or { ok: false, error: 'plain words' }: the page shows the words as they are
  const safe = (fn) => async (...a) => {
    if (off) return { ok: false, error: 'The watch link is off in test runs.' };
    try { await ready(); return { ok: true, ...((await fn(...a)) || {}) }; } catch (e) { return { ok: false, code: e.code || '', error: L.why(e.code) }; }
  };
  const id = (v) => (typeof v === 'string' && L.ID_RE.test(v) ? v : '');
  const how = (r) => (r && typeof r.got === 'string' ? { got: r.got, id: r.id } : {}); // did a HYPERSPACE Watch confirm it?
  return {
    watchState: async () => { if (off) return { off: true, running: false, trusted: false, network: '', watches: [], pairing: null, now: Date.now() }; await ready(); return withFlag(link.state()); },
    watchPair: safe((w) => { free(); return link.pair(id(w)); }),
    // STOP: the watch lets go of the mouse now, and stays out until watchSwitch('mouse', true)
    watchMouseStop: safe(() => { if (mouse && mouse.stop) mouse.stop(); setSw('mouse', false); }),
    watchFront: safe((yes) => { frontAt = yes === true ? Date.now() : -1e12; }),
    watchPairCancel: safe(() => { link.pairCancel(); }),
    // SECURE LINK: ends when both screens said yes (or fails with the reason); the 6 digits come with the "watch" event
    watchSecure: safe((w) => { free(); return link.secure(id(w)); }),
    watchSecureAnswer: safe((yes, code) => { if (yes === true) free(); return { done: link.secureAnswer(yes === true, code) }; }),
    watchSwitch: safe((k, on) => { setSw(k, on); return { switches: switches() }; }),
    // MY WATCH MAY ANSWER CLAUDE. On (the page asked yes or no first) = the entry in Claude's settings (personal/threads/hook-install.js) AND the switch, in
    // that order: when the entry can't be made, the switch stays off. Off = the switch, at once; the entry stays until watchClaudeHook(false).
    // Never by the watch's own mouse
    watchClaude: async (on) => { try { if (!asks || off) throw new Error('not here'); if (on === true) { free(); if (asks.hook() !== 'yes') { const r = await asks.connect(true); if (!r.ok) return r; } } await asks.set(on === true); link.control(); link.changed(); return { ok: true }; } catch (e) { return { ok: false, code: e.code || '', error: L.why(e.code) }; } },
    watchClaudeHook: async (yes) => { try { if (!asks || off) throw new Error('not here'); free(); const r = await asks.connect(yes === true); link.changed(); return r; } catch (e) { return { ok: false, code: e.code || '', error: L.why(e.code) }; } },
    // LOOK AGAIN on the page
    watchLook: safe(async () => { if (!(await link.look()).ok) throw Object.assign(new Error('starting'), { code: 'starting' }); }),
    // ALSO LET THE OLD WATCH SOFTWARE IN, per watch
    watchOld: safe((w, on) => { if (on === true) free(); link.setOld(id(w), on); }),
    watchForget: safe((w) => link.forget(id(w))),
    watchStatus: safe(async (w) => ({ status: await link.status(id(w)) })),
    watchScreen: safe(async (w) => ({ data: await link.screen(id(w)) })),
    watchNotify: safe((w, title, text) => link.notify(id(w), title, text).then(how)),
    watchBuzz: safe((w, p) => link.buzz(id(w), typeof p === 'string' ? p : 'double').then(how)),
    watchFind: safe((w) => link.find(id(w)).then(how)),
    watchWake: safe((w) => link.wake(id(w)).then(() => ({}))),
    watchTime: safe((w) => link.setTime(id(w)).then(() => ({}))),
  };
}

module.exports = { register, testPorts, laptopSide, makeStore, netGate };
