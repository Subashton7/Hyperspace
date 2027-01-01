// DEEP SCAN + OPERATIONS on the phone, off-screen: the real phone server (127.0.0.1:7792, a throwaway profile) with MADE-UP laptop
// readings, the phone page in a hidden 375x812 window. Checks: what the phone is told (numbers and app names only), the verdict,
// the cards and their detail views, live only while the page shows, nothing asked when the page is hidden, warm-up, laptop off.
//   QUIET=1 npx electron scripts/test-phone-deep.js [screenshots folder]
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const { Remote } = require('../src/remote');
const phoneDeep = require('../src/phone-deep');
const C = require('../renderer/phone-deep-calc');
const shots = process.argv.slice(2).filter((a) => !a.startsWith('-') && !/test-phone-deep/.test(a))[0];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-deep-'));
app.setPath('userData', path.join(tmp, 'profile'));
const PORT = 7792, KEY = 'k'.repeat(32), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0; const ok = (name, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', name, c ? '' : x); };
const GB = 1024 ** 3, MB = 1024 ** 2;

// made-up readings, shaped like the laptop's real ones, with the things a phone must never get (pids, a path, a window title)
const proc = (name, priv, cpu, th = 20) => ({ pid: 4000 + Math.floor(priv / MB), name, priv, ws: priv, commit: priv, cpu, io: 0, faults: 3, th, h: 400, title: 'SECRET WINDOW TITLE', path: 'C:\\Users\\someone\\secret\\app.exe' });
const DEEP = { ok: true, t: Date.now(), first: false,
  mem: { avail: 5 * GB, free: 1 * GB, standbyNormal: 3 * GB, standbyReserve: 0.2 * GB, standbyCore: 0.1 * GB, modified: 0.3 * GB, committed: 14 * GB, commitLimit: 30 * GB, pagedPool: 0.4 * GB, nonPagedPool: 0.5 * GB, driverRes: 0.1 * GB, hardFaults: 20, pagesIn: 12, pagesOut: 3 },
  pagefile: [{ name: 'C:\\pagefile.sys', pct: 9, peak: 14 }], compressed: 1.2 * GB, procCount: 240, handles: 90000,
  procs: [proc('chrome.exe', 2.2 * GB, 12), proc('chrome.exe', 0.9 * GB, 3), proc('Code.exe', 1.1 * GB, 4), proc('Memory Compression', 1.2 * GB, 0), proc('hyperspace.exe', 0.5 * GB, 1), proc('MsMpEng.exe', 0.4 * GB, 9), proc('blender.exe', 3.4 * GB, 40, 60)],
  ioProcs: [{ ...proc('MsMpEng.exe', 1, 1), io: 80 * MB }],
  gpu: { adapters: [{ luid: '0x0_0x1', eng: { '3d': 88, videodecode: 3, compute_0: 4 }, ded: 5.1 * GB, shared: 0.4 * GB }, { luid: '0x0_0x2', eng: { '3d': 12 }, ded: 0.1 * GB, shared: 1.2 * GB }],
    apps: [{ pid: 4010, name: 'blender.exe', luid: '0x0_0x1', eng: { '3d': 85 }, ded: 3.9 * GB, shared: 0.2 * GB }, { pid: 4010, name: 'blender.exe', luid: '0x0_0x2', eng: { '3d': 10 }, ded: 0, shared: 0.3 * GB }, { pid: 4011, name: 'chrome.exe', luid: '0x0_0x1', eng: { videodecode: 3 }, ded: 0.3 * GB, shared: 0 }] },
  cpu: { perfPct: 112, freq: 3600, maxPct: 100, dpc: 0.4, intr: 0.2, intrPerSec: 4000, parked: 0 }, sys: { ctx: 90000, queue: 3, syscalls: 1e5, processes: 240, threads: 3200, upSec: 86400 },
  disks: [{ name: '0 C:', read: 30 * MB, write: 4 * MB, busy: 35, queue: 1, lat: 0.004 }, { name: '1 D:', read: 0, write: 0, busy: 0, queue: 0, lat: 0 }] };
const TELE = { cpu: { temp: 88, power: 54, fanRpm: 4800, clock: 3600, util: 40 }, gpu: { util: 88, power: 120, powerLimit: 140, clock: 1800, memUsed: 5.1 * GB, throttle: [] }, gpuTemp: 79, gpuFanRpm: 4600, fans: { mode: 'auto' }, alarm: { active: false, cpuLimit: 95, gpuLimit: 87 } };
const PERF = { cpu: 41, cores: [90, 55, 12, 8, 3, 0, 44, 61, 20, 18, 70, 5], mem: { used: 11 * GB, total: 16 * GB }, net: { rx: 1000, tx: 500 }, gpu: 88, drives: [{ mount: 'C:', size: 500 * GB, used: 380 * GB }, { mount: 'D:', size: 2000 * GB, used: 1990 * GB }], battery: { pct: 80, charging: true }, uptime: 90000 };
const PROCS = { list: DEEP.procs.map((p) => ({ pid: p.pid, name: p.name, cpu: p.cpu, mem: p.priv })) };

let deepCalls = 0, opsCalls = 0, deepMode = 'ok', teleOn = true;
const api = { deepScan: async () => { deepCalls++; if (deepMode === 'slow') { await wait(30000); } return { ...DEEP, t: Date.now() }; }, perf: async () => PERF, procs: async () => PROCS, config: async () => ({ preset: 'gamer', fans: { mode: 'auto' } }) };
const calls = phoneDeep({ api, getTele: () => (teleOn ? TELE : null) });
const wrapped = { ...calls, phoneOps: async () => { opsCalls++; return calls.phoneOps(); }, perf: async () => PERF, getState: async () => ({}) };

app.whenReady().then(async () => {
  // ---- the pure parts
  const d0 = await calls.phoneDeep();
  const v = C.verdict(d0);
  ok('verdict: heavy load names the graphics card and the app', v.k === 'hot' && /graphics card/i.test(v.say) && /blender/i.test(v.causes[0].why), v.say);
  ok('verdict: causes ranked, processor is one of them', v.causes.some((c) => c.k === 'cpu'));
  ok('cards: five, in order', C.cards(d0).map((c) => c.id).join() === 'cpu,gpu,mem,drives,cool');
  const lowDeep = JSON.parse(JSON.stringify(d0)); lowDeep.cool = { cpuTemp: 45, gpuTemp: 40, cpuFan: 0, gpuFan: 0, cpuW: 5, gpuW: 3, mode: 'auto' }; lowDeep.gpu.util = 2; lowDeep.cpu.pct = 5; lowDeep.battery = null; lowDeep.drives[0].busy = 1; lowDeep.mem.hardFaults = 1;
  ok('verdict: a calm laptop says no significant load', C.verdict(lowDeep).k === 'calm' && /No significant load/.test(C.verdict(lowDeep).say), C.verdict(lowDeep).say);
  const noTele = JSON.parse(JSON.stringify(d0)); noTele.have.tele = false;
  ok('verdict: without sensors it says so', C.verdict(noTele).k === 'wait');
  ok('memory split adds up to no more than the installed RAM (rounding aside)', (() => { const r = C.ramSplit(d0); return r && r.top.length > 0 && r.inUse <= r.total; })());
  ok('adapters: the card is told from the built-in chip', (() => { const a = C.adapters(d0); return a[0].kind === 'card' && a[1].kind === 'igpu'; })());
  ok('apps grouped by name, memory compression left out', !d0.apps.some((a) => /compression/i.test(a.name)) && d0.apps.find((a) => a.name === 'chrome').n === 2);

  // ---- what the phone is told
  const raw = JSON.stringify(d0) + JSON.stringify(await calls.phoneOps());
  ok('no pids, window titles, folders or file names are sent', !/pid|SECRET|C:\\\\|\.exe|secret/i.test(raw), raw.match(/.{20}(pid|SECRET|\.exe).{20}/i)?.[0]);
  ok('phoneDeep: only numbers and app names', (() => { const bad = []; (function walk(o, k) { if (o && typeof o === 'object') Object.entries(o).forEach(([a, b]) => walk(b, a)); else if (typeof o === 'string' && !['name', 'mode', 'mount', 'label'].includes(k) && !/^(throttle|\d+)$/.test(k)) bad.push(k + '=' + o); })(d0, ''); return !bad.length; })());
  teleOn = false; ok('no hardware helper: temps are simply null', (await calls.phoneDeep()).cool.cpuTemp === null); teleOn = true;
  ok('phoneOps: top apps by cpu and by memory', (await calls.phoneOps()).byCpu[0].name === 'blender' && (await calls.phoneOps()).byMem[0].name === 'blender');
  let noApi = null; try { await phoneDeep({ api: {} }).phoneDeep(); } catch (e) { noApi = e.message; } ok('an older laptop: "no such call"', /no such call/.test(noApi || ''));

  const r = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: wrapped });
  await r.start(PORT, KEY, '127.0.0.1');
  const socks = new Set(); r.server.on('connection', (s) => socks.add(s));
  const w = new BrowserWindow({ show: false, width: 375, height: 812, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  const errs = []; w.webContents.on('console-message', (e) => { const m = e.message || ''; if (e.level === 'error' && /Uncaught|SyntaxError|TypeError|ReferenceError/.test(m)) errs.push(m); });
  const js = (s) => w.webContents.executeJavaScript(s);
  const click = (s) => js(`(()=>{const b=document.querySelector(${JSON.stringify(s)});if(b)b.click();return !!b})()`);
  const vis = (s) => js(`!!document.querySelector(${JSON.stringify(s)})?.getClientRects().length`);
  const txt = (s) => js(`document.querySelector(${JSON.stringify(s)})?.innerText||''`);
  const shot = async (name) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); w.webContents.invalidate(); await wait(500); fs.writeFileSync(path.join(shots, `${name}.png`), (await w.webContents.capturePage()).toPNG()); };
  let P = PORT;
  const load = async (q = '') => { await w.loadURL(`http://127.0.0.1:${P}/renderer/phone.html?mode=laptop${q}#k=${KEY}`); await wait(3500); };
  try {
    await load();
    ok('laptop seen', await js('PhoneUI.up()'));
    // MORE drawer: grouped, searchable
    await click('#tabs .tb-hub'); await wait(300);
    const groups = await js(`[...document.querySelectorAll('#hub .hb-gh')].map(x=>x.textContent).join()`);
    ok('HOME is grouped', /EVERYDAY/.test(groups) && /LAPTOP \+ DEVICES/.test(groups), groups);
    ok('DEEP SCAN is on HOME', await vis('#hub [data-go="deep"]'));
    await js(`(()=>{const q=document.querySelector('#hb-q');q.value='deep';q.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    ok('the search narrows HOME to DEEP SCAN', (await js(`document.querySelectorAll('#hub [data-go]').length`)) === 1);
    await js(`(()=>{const q=document.querySelector('#hb-q');q.value='zzzz';q.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    ok('no match says so', /NOTHING MATCHES/.test(await txt('#hub')));
    await js(`(()=>{const q=document.querySelector('#hb-q');q.value='';q.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await shot('more-drawer');
    await click('#hub [data-go="deep"]'); await wait(2500);
    ok('DEEP SCAN opens with the diagnosis', /DIAGNOSIS/.test(await txt('[data-page="deep"]')) && /HIGH LOAD/.test(await txt('[data-page="deep"] .nt-pill')), await txt('[data-page="deep"] .nt-pill'));
    ok('five cards', (await js(`document.querySelectorAll('[data-page="deep"] .nt-card').length`)) === 5);
    ok('LIVE stamp', /LIVE/.test(await txt('[data-page="deep"] .nt-stamp')));
    ok('nothing wider than the phone', await js(`document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth`));
    ok('cards are thumb size', await js(`[...document.querySelectorAll('[data-page="deep"] .nt-card')].every(b=>b.offsetHeight>=60)`));
    await shot('deep-home');
    for (const id of ['cpu', 'gpu', 'mem', 'drives', 'cool']) {
      await click(`[data-page="deep"] [data-open="${id}"]`); await wait(400);
      ok(`${id} detail opens with a BACK button`, await vis('[data-page="deep"] .nt-back'), id);
      await shot(`deep-${id}`);
      if (id === 'cpu') ok('cpu: a tile per processor thread', (await js(`document.querySelectorAll('[data-page="deep"] .nt-t').length`)) === 12);
      if (id === 'gpu') ok('gpu: video memory per app', /blender/.test(await txt('[data-page="deep"]')) && /GB/.test(await txt('[data-page="deep"]')));
      if (id === 'mem') ok('mem: categories and top apps', /STANDBY CACHE/.test(await txt('[data-page="deep"]')) && /chrome/.test(await txt('[data-page="deep"]')));
      await js('history.back()'); await wait(300);
      ok(`${id}: the phone's Back returns to the cards`, await vis('[data-page="deep"] .nt-cards'));
    }
    // live only while shown
    const c1 = deepCalls; await wait(5200); ok('live: it keeps asking while shown', deepCalls - c1 >= 2, `${deepCalls - c1}`);
    await js(`PhoneUI.show('notes')`); await wait(300); const c2 = deepCalls; await wait(5000);
    ok('another tab: it stops asking', deepCalls === c2, `${deepCalls - c2} more`);
    await js(`PhoneUI.show('deep')`); await wait(1500); const c3 = deepCalls;
    await js(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))`); await wait(5000);
    ok('screen hidden: it stops asking', deepCalls === c3, `${deepCalls - c3} more`);
    await js(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))`); await wait(1500);
    ok('back on screen: it asks again', deepCalls > c3);
    // ---- OPERATIONS
    await js(`PhoneUI.show('ops')`); await wait(2500);
    ok('OPERATIONS: temperatures, fans, memory tiles', /CPU TEMP/.test(await txt('[data-page="ops"]')) && /88°/.test(await txt('[data-page="ops"]')) && /4,800/.test(await txt('[data-page="ops"]')) && /MEMORY/.test(await txt('[data-page="ops"]')), await txt('[data-page="ops"]'));
    ok('OPERATIONS: busiest and biggest apps by name', /BUSIEST APPS/.test(await txt('[data-page="ops"]')) && /blender/.test(await txt('[data-page="ops"]')) && /chrome/.test(await txt('[data-page="ops"]')));
    ok('OPERATIONS: it shows the mode, and does not copy the switches', /GAMER/.test(await txt('[data-page="ops"]')) && !(await vis('[data-page="ops"] [data-fan]')) && !(await vis('[data-page="ops"] [data-preset]')));
    ok('OPERATIONS: nothing wider than the phone', await js(`document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth`));
    await shot('ops');
    const o1 = opsCalls; await wait(6500); ok('OPERATIONS: live while shown', opsCalls - o1 >= 2, `${opsCalls - o1}`);
    await click('[data-page="ops"] [data-go="control"]'); await wait(500);
    ok('OPERATIONS: CHANGE ... goes to CONTROL', await vis('[data-page="control"]') && (await js('PhoneUI.tab()')) === 'control', await js('PhoneUI.tab()'));
    const o2 = opsCalls; await wait(6000); ok('OPERATIONS: another tab, no more asking', opsCalls === o2, `${opsCalls - o2}`);
    await js(`PhoneUI.show('ops')`); await wait(800); await click('[data-page="ops"] [data-go="deep"]'); await wait(500);
    ok('OPERATIONS: DEEP SCAN link', (await js('PhoneUI.tab()')) === 'deep');
    // laptop off: the last copy, with its time
    r.stop(); socks.forEach((s) => s.destroy());
    for (let i = 0; i < 60 && await js('PhoneUI.up()'); i++) await wait(1000);
    ok('phone sees the laptop is off', !(await js('PhoneUI.up()')));
    await wait(1500);
    ok('laptop off: the last reading stays, stamped AS OF', /AS OF/.test(await txt('[data-page="deep"] .nt-stamp')) && /DIAGNOSIS/.test(await txt('[data-page="deep"]')), await txt('[data-page="deep"] .nt-stamp'));
    await shot('deep-laptop-off');
    // laptop off and never loaded: the normal card
    await js(`(()=>{localStorage.removeItem('hs-m-nat-deep');const s=PhoneNative.get('deep').state;s.data=null;s.at=0;s.live=false;s.err='away';PhoneNative.get('deep').draw(true)})()`); await wait(300);
    ok('laptop off, nothing saved: the not-connected card, no hang', /LAPTOP NOT CONNECTED/.test(await txt('[data-page="deep"]')), await txt('[data-page="deep"]'));
    ok('RECONNECT button is there', await vis('[data-page="deep"] [data-nt="reconnect"]'));
    await shot('deep-not-connected');
    // warm-up: the laptop is up but the first read is slow
    deepMode = 'slow'; const r2 = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: { ...wrapped, phoneDeep: async () => ({ warming: true }) } });
    await r2.start(PORT, KEY, '127.0.0.1');
    await js(`localStorage.removeItem('hs-m-nat-deep')`); await load('&x=2'); await js(`PhoneUI.show('deep')`); for (let i = 0; i < 25 && !/WARMING UP/.test(await txt('[data-page="deep"]')); i++) await wait(1000);
    ok('warming up says so, not "laptop away"', /WARMING UP/.test(await txt('[data-page="deep"]')), await txt('[data-page="deep"]'));
    // an older laptop: no such call -> the tab leaves the drawer
    r2.stop(); await wait(500);
    const r3 = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: { perf: async () => PERF, getState: async () => ({}) } });
    P = PORT + 1; await r3.start(P, KEY, '127.0.0.1'); await js(`localStorage.clear()`); await load('&x=3'); await js(`PhoneUI.show('deep')`); await wait(4500);
    const nt = await txt('[data-page="deep"]'); ok('older laptop: NOT ON THIS LAPTOP, no spinner', /NOT ON THIS LAPTOP/.test(nt), nt + ' | tab=' + await js('PhoneUI.tab()'));
    await click('#tabs .tb-hub'); await wait(300);
    ok('older laptop: the tab is gone from HOME', !(await vis('#hub [data-go="deep"]')));
    ok('no page errors', !errs.length, errs.join('\n'));
  } catch (e) { bad++; console.log('FAIL ', e.stack); }
  console.log(bad ? `${bad} FAILED of ${n}` : `ALL ${n} PASS`); app.exit(bad ? 1 : 0);
});
