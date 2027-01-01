// Plain Node check of renderer/deepscan-data.js (the pure part of DEEP SCAN): made-up reading, an empty reading and,
// when given, one real reader reading. Usage: node scripts/test-deepscan-data.js [path-to-real-reading.json]
const fs = require('fs');
const D = require('../renderer/deepscan-data.js');
let ok = 0, bad = [];
const check = (n, v, info) => { if (v) ok++; else bad.push(n + (info === undefined ? '' : ' ' + JSON.stringify(info).slice(0, 300))); };
const GB = 1024 ** 3;
const procs = [['chrome', 3, 11], ['brave', 2, 6], ['RelicCardinal', 6, 38], ['claude', 1, 3], ['MsMpEng', 0.5, 8], ['dwm', 0.3, 2], ['Memory Compression', 0.1, 0]].map((p, i) => ({ pid: i + 1, name: p[0], priv: p[1] * GB, ws: p[1] * 1.1 * GB, commit: p[1] * 1.2 * GB, cpu: p[2], io: (i + 1) * 1e5, faults: 5, th: 20, h: 100 }));
const deep = { ok: true, first: false, procs, topCpu: procs.slice(0, 3), ioProcs: procs.slice(0, 3), compressed: 1 * GB, handles: 5000,
  mem: { avail: 3 * GB, free: 0.5 * GB, standbyNormal: 2 * GB, standbyReserve: 0, standbyCore: 0, modified: 0.2 * GB, committed: 10 * GB, commitLimit: 20 * GB, nonPagedPool: 0.5 * GB, driverRes: 0.2 * GB, hardFaults: 5, faults: 900 },
  gpu: { adapters: [{ luid: 'a', eng: { '3d': 90, videoencode: 30 }, ded: 3 * GB, shared: 0.3 * GB }, { luid: 'b', eng: { '3d': 8 }, ded: 0, shared: 0.8 * GB }], apps: [{ pid: 3, name: 'RelicCardinal', luid: 'a', eng: { '3d': 90 }, ded: 2 * GB, shared: 0.1 * GB }, { pid: 1, name: 'chrome', luid: 'b', eng: { '3d': 8 }, ded: 0, shared: 0.5 * GB }] },
  cpu: { perfPct: 110, freq: 2300 }, sys: { queue: 1, ctx: 5000 }, disks: [{ name: '0 c:', read: 1e6, write: 2e6, busy: 40 }], net: [{ name: 'wifi', rx: 1e6, tx: 1e5, bw: 8e8 }] };
const R = { deep, perf: { cpu: 55, cores: [10, 90, 30, 40], mem: { used: 12 * GB, total: 16 * GB }, net: { rx: 1e6, tx: 1e5 } }, tele: { cpu: { temp: 80, power: 40, fanRpm: 4000 }, gpuTemp: 70, gpuFanRpm: 3500, gpu: { power: 60, powerLimit: 80, util: 90, memUsed: 3 * GB } },
  facts: { installed: 16 * GB, sticks: [{ size: 8 * GB, slot: 'A', maker: 'X', part: 'P' }, { size: 8 * GB, slot: 'B', maker: 'X', part: 'P' }], gpus: [{ name: 'NVIDIA GeForce RTX 3060' }, { name: 'Intel UHD' }] } };

const noBad = (name, o) => { const t = JSON.stringify(o); check(`${name}: no NaN / undefined / Infinity in the output`, !/NaN|undefined|Infinity/.test(t), t.match(/.{30}(NaN|undefined|Infinity).{10}/)?.[0]); };
const run = (label, R) => {
  const ov = D.overview(R);
  check(`${label}: six tiles in order`, ov.map((t) => t.id).join() === 'cpu,gpu,memory,drives,network,cooling', ov.map((t) => t.id));
  noBad(`${label} overview`, ov);
  for (const id of D.AREA_IDS) { const d = D.detail(R, id); noBad(`${label} detail ${id}`, d); }
  noBad(`${label} verdict`, D.verdictLine(R)); noBad(`${label} sample`, D.sample(R));
};
run('made-up', R);
const ov = D.overview(R);
check('CPU tile: value, clock and the top app', ov[0].big === '55%' && /2\.\d GHz/.test(ov[0].sub) && ov[0].top.name === 'RelicCardinal', ov[0]);
check('GPU tile: top app is the game on the 3D engine', ov[1].top.name === 'RelicCardinal' && /3D/.test(ov[1].top.text), ov[1].top);
check('MEMORY tile: biggest app', ov[2].top.name === 'RelicCardinal' && /GB/.test(ov[2].top.text), ov[2]);
check('NETWORK tile says per-app is not available', ov[4].topNote === 'per app: not available' && ov[4].top === null, ov[4]);
check('verdict names the main cause', /graphics card|processor/i.test(D.verdictLine(R).text), D.verdictLine(R));
const mem = D.detail(R, 'memory');
check('memory: categories include browsers and games', mem.categories.some((c) => /Browsers/.test(c.name)) && mem.categories.some((c) => /Games/.test(c.name)), mem.categories.map((c) => c.name));
check('memory: apps biggest first', mem.apps.every((a, i) => i === 0 || mem.apps[i - 1].priv >= a.priv));
check('memory: no category is bigger than the RAM', mem.categories.every((c) => c.size <= mem.total));
check('memory: module split is labelled ESTIMATE', mem.sticks.estimate === true && /^ESTIMATE/.test(mem.sticks.note) && mem.sticks.modules.length === 2, mem.sticks);
check('memory: module estimates add up to what is in use', Math.abs(mem.sticks.modules.reduce((a, m) => a + m.estInUse, 0) - mem.inUse) < 1024);
const one = D.detail({ ...R, facts: { sticks: [{ size: 16 * GB }] } }, 'memory'); check('one module: not called an estimate', one.sticks.estimate === false && one.sticks.mode === 'single', one.sticks);
const none = D.detail({ ...R, facts: null }, 'memory'); check('no module info: says so, no numbers invented', none.sticks.modules.length === 0 && none.sticks.mode === 'unknown', none.sticks);
const gpu = D.detail(R, 'gpu'); check('gpu: engines list which app uses which', gpu.engines.some((e) => e.key === '3d' && e.users[0].name === 'RelicCardinal'), gpu.engines.map((e) => [e.name, e.users.map((u) => u.name)]));
check('gpu: video memory per app', gpu.apps.find((a) => a.name === 'RelicCardinal').ded === 2 * GB);
const cpu = D.detail(R, 'cpu'); check('cpu: per-thread load and top processes', cpu.threads.length === 4 && cpu.apps[0].name === 'RelicCardinal' && cpu.ghz > 2, cpu);
const net = D.detail(R, 'network'); check('network: adapter with link speed', net.adapters[0].link === 1e8 && net.adapters[0].pct > 0, net.adapters);

// an empty reading: everything says "not available", nothing is invented
const E = { deep: null, perf: null, tele: null, facts: null };
const eo = D.overview(E);
check('empty: no tile claims a value', eo.every((t) => !t.ok && t.big === '--'), eo.map((t) => t.big));
check('empty: sub line says not available (or why)', eo.every((t) => /not available|needs the HYPERSPACE core/.test(t.sub)), eo.map((t) => t.sub));
run('empty', E);
check('empty: verdict does not claim a load', D.verdictLine(E).k === 'wait');
const half = { deep: null, perf: { cpu: 10, cores: [1], mem: { used: 4 * GB, total: 16 * GB } }, tele: null };
check('perf only: CPU and RAM tiles work, GPU says not available', D.tile(half, 'cpu').ok && D.tile(half, 'memory').ok && !D.tile(half, 'gpu').ok, [D.tile(half, 'cpu'), D.tile(half, 'gpu')]);

// the 2-minute history
const H = {};
for (let t = 0; t <= 200000; t += 2000) D.pushHist(H, t, { cpu: t / 2000, gpu: null, memory: 5, drives: 1, network: 1, cooling: 1 });
check('history keeps 2 minutes', H.cpu[H.cpu.length - 1].t - H.cpu[0].t <= 120000 && H.cpu.length >= 59 && H.cpu.length <= 62, H.cpu.length);
check('history skips missing values', !H.gpu.length);
const pts = D.sparkPoints(H.cpu, 120, 30, { min: 0, max: 100 });
check('sparkline points are inside the box', pts.split(' ').every((p) => { const [x, y] = p.split(',').map(Number); return x >= 0 && x <= 120 && y >= 0 && y <= 30; }));
check('sparkline of 1 point is empty', D.sparkPoints([{ t: 1, v: 1 }], 120, 30) === '');

// one real reading from the reader
if (process.argv[2] && fs.existsSync(process.argv[2])) {
  const real = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const RR = { deep: real, perf: { cpu: 20, cores: Array.from({ length: 16 }, (_, i) => i * 3), mem: { used: 20 * GB, total: 31.7 * GB }, net: { rx: 1000, tx: 100 } }, tele: { cpu: { temp: 60, power: 12, fanRpm: 2500 }, gpuTemp: 48, gpu: { power: 9, util: 3 } }, facts: null };
  run('real', RR);
  const rm = D.detail(RR, 'memory');
  check('real: memory detail has apps, categories and states', rm && rm.apps.length > 5 && rm.categories.length >= 3 && rm.states.length === 4, rm && [rm.apps.length, rm.categories.length]);
  check('real: network adapters and top CPU processes came from the reader', D.detail(RR, 'network').adapters.length >= 1 && D.detail(RR, 'cpu').apps.length >= 1);
  console.log('real tiles:', D.overview(RR).map((t) => `${t.title} ${t.big} | ${t.sub}${t.top ? ' | ' + t.top.name : ''}`).join('\n  '));
}
console.log(`${ok} ok, ${bad.length} bad`); if (bad.length) console.log(bad.join('\n')); process.exit(bad.length ? 1 : 0);
