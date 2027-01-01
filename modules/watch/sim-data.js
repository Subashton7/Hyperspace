// WATCH module: made-up data in the shape of the phone's own functions (remote.api in src/main.js), for the tests, the
// simulators and the sample messages of HYPERSPACE Watch. Nothing here is real: no real names, notes, amounts or tracks.
//   sampleApi({ now, bare })  -> { api, phone, calls }   bare: true = one board with one empty box and no camp, 'all' = no board either; phone = stand-in remote.api, api = the names Core looks for, calls = what was changed
//   node modules/watch/sim-data.js <samples.json>  writes one example of every message and page (hi, live, glance, alert, pages)
'use strict';
const path = require('path');
const HOUR = 36e5, DAY = 24 * HOUR;
const key = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const named = (rows, ...names) => rows.map((r) => Object.fromEntries(names.map((n, i) => [n, r[i]])));

function sampleApi({ now = Date.now, bare = false } = {}) {
  const T = now(), t0 = new Date(T); t0.setHours(0, 0, 0, 0);
  const at = (d, h, m = 0) => { const x = new Date(t0); x.setDate(x.getDate() + d); x.setHours(h, m); return x.getTime(); };
  const on = (d) => key(at(d, 12));
  const dt = (ms) => { const d = new Date(ms); return `${key(ms)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const iso = (...a) => new Date(at(...a)).toISOString();
  const today = key(T), calls = [], did = (...a) => { calls.push(a); };

  const todo = {
    cats: [{ id: 'general', name: 'General' }, { id: 'music', name: 'Music' }, { id: 'home', name: 'Home' }],
    tasks: [
      { id: 'task-01', text: 'Send the poster to the printer', star: true, due: iso(0, 18), cat: 'music', at: T - 9e6 },
      { id: 'task-02', text: 'Buy oat milk', at: T - 8e6 },
      { id: 'task-03', text: 'Fix the squeaky door in the hallway before the guests arrive on Saturday evening', cat: 'home', at: T - 7e6, note: 'Oil is under the sink.\nThe top hinge, not the lower one.' },
      { id: 'task-04', text: 'Back up the synth patches', due: iso(-1, 9), cat: 'music', at: T - 6e6, reminded: true },
      { id: 'task-05', text: 'Caf\u00e9 with Zo\u00eb \u{1F331}', due: iso(2, 11, 30), at: T - 5e6 },
      { id: 'task-06', text: 'Order new guitar strings', done: true, doneAt: T - 60e3, at: T - 4e6 },
    ],
    daily: [{ id: 'habit-1', text: 'Stretch', days: [on(-2), on(-1), today] }, { id: 'habit-2', text: 'Practice 20 minutes', days: [] }, { id: 'habit-3', text: 'Walk outside', days: [today] }, { id: 'habit-4', text: 'Water the plants', days: [] }],
  };
  const allTodo = () => ({ day: today, cats: todo.cats, tasks: todo.tasks.map((t) => ({ cat: 'general', star: false, due: null, done: false, doneAt: 0, ...t })), daily: todo.daily, at: T });
  function todoOp(o) {
    did('todoOp', o);
    const t = todo.tasks.find((x) => x.id === o.id), d = todo.daily.find((x) => x.id === o.id);
    if (o.a === 'tick' && t) { t.done = o.on; t.doneAt = T; }
    if (o.a === 'edit' && t) t.star = o.star;
    if (o.a === 'add') todo.tasks.push({ id: o.id, text: o.text, at: T });
    if (o.a === 'dtick' && d) d.days = [...d.days.filter((x) => x !== o.day), ...(o.on ? [o.day] : [])];
    return allTodo();
  }

  const ev = (id, title, a, b, more) => ({ id, title, start: dt(a), end: dt(b), ...more });
  const events = [
    ev('e1', 'Sound check', at(0, 17), at(0, 18), { location: 'Small stage', remind: 30 }),
    ev('e2', 'Gig at the Lantern', at(0, 21), at(0, 23, 30), { location: 'The Lantern', remind: 120 }),
    ev('e3', 'Dentist', at(1, 9, 15), at(1, 10), { remind: 60 }),
    { id: 'e4', title: 'Day off', allDay: true, start: on(3), end: on(4) },
    ev('e5', 'Band practice', at(-7, 19), at(-7, 21), { rrule: { freq: 'WEEKLY' }, location: 'Garage' }),
    ev('e6', 'Coffee with Sam', at(6, 10), at(6, 11)),
    ev('e7', 'Festival planning call', at(12, 15), at(12, 16), { remind: 15, notes: 'Bring the **stage plan**.\nAsk about power on the small stage.' }),
  ];

  const long = Array.from({ length: 90 }, (_, i) => `Line ${i + 1}. This is made-up text that fills more than one page on the watch, so scrolling and asking for more can be tried.`).join('\n');
  const notes = named([
    ['n-101', 'Set ideas for spring', 'Music', 'Open slow, 140 to 150 over the first ten minutes.\n\n- **Intro:** rain and a low drone\n- [ ] find a vocal\n- [x] pick the first three\n\nThe middle needs one breath before the big one.'],
    ['n-102', 'Packing list', 'Trips', '# Bag\n- charger\n- ear plugs\n- rain jacket\n\n# Truck\n- two tables\n- the long cable'],
    ['n-103', 'Soup that worked', 'Kitchen', 'Two onions, one squash, ginger. Roast first.\nBlend, then lime.'],
    ['n-104', 'Long read', 'Notes', long],
    ['n-105', 'Phone notes', 'Notes', '**24 Dec, 09:10** try the new cable\n\n**24 Dec, 13:02** call back about the lamp'],
  ], 'id', 'title', 'section', 'body').map((n, i) => ({ ...n, notebook: 'Notes', updated: new Date(T - i * 2 * DAY).toISOString() }));

  const life = { [today]: { date: today, energy: '4', mood: '3', focus: '', sleep_hours: '7', habits: 'walk;sun', spend: '', creative_min: '', notes: '' } };
  for (const [i, e, m, f, h] of [[1, 3, 4, 2, 6.5], [2, 5, 4, 4, 8], [4, 2, 3, 3, 7]]) life[on(-i)] = { date: on(-i), energy: String(e), mood: String(m), focus: String(f), sleep_hours: String(h), habits: 'walk', spend: String(i * 5), creative_min: '45', notes: 'WRITTEN WITH A CHECK-IN' };
  function lifeSave(d, p) { did('lifeSave', d, p); life[d] = { ...life[d], date: d }; for (const [k, v] of Object.entries(p)) life[d][k] = Array.isArray(v) ? v.join(';') : String(v); return { ok: true }; }

  const titles = ['Low Tide', 'Copper Sky', 'Night Bus', 'Paper Moons', 'Static Garden', 'Slow Comet', 'Glass River'], artists = ['Demo Unit', 'The Placeholders', 'Test Signal'];
  const tracks = Array.from({ length: 14 }, (_, i) => ({ id: `t${i + 1}`, title: titles[i % 7] + (i > 6 ? ' (Remix)' : ''), artist: artists[i % 3], bpm: 140 + i, key: `${1 + (i % 12)}A` }));
  const ids = (a, b) => tracks.slice(a, b).map((t) => t.id);
  const playlists = named([['f1', 'SETS', 'root', 1, []], ['p1', 'Warm up', 'f1', 0, ids(0, 8)], ['p2', 'Peak hour', 'f1', 0, ids(5, 14)], ['p3', 'Sunday kitchen', 'root', 0, ids(2, 6)]], 'id', 'name', 'parent', 'kind', 'tracks');

  const usb = (name, speed, maxMa, more) => ({ name, speed, maxMa, drives: [], ...more });
  const hub = usb('USB hub', '5 Gb/s', 100, { hub: { ports: [{ port: 1, device: usb('Audio interface', '480 Mb/s', 500) }, { port: 2, device: usb('USB stick', '5 Gb/s', 200, { drives: [{ letter: 'E:' }] }) }, { port: 3, device: null }] } });

  const days = Array.from({ length: 20 }, (_, i) => ({
    d: on(-19 + i), word: ['Shipping', 'Quiet', 'Building', 'Fixing', 'Studio'][i % 5], lv: ['h', 'l', 'm', 'm', ''][i % 5], n: { commits: 12 - (i % 9), threads: 3 },
    line: ['Two versions went out and the lights finally matched the music.', 'A short day: some notes and a walk.', 'The new page came together before lunch.'][i % 3],
    h: Array.from({ length: 24 }, (_x, h) => (h < 9 || h > 22 ? 0 : (h * 7 + i * 3) % 6)),
    tiles: [['Light desk', 6, 'New scenes and a faster start'], ['Website', 3, 'Fixed the menu on phones']],
    ship: [['Light desk', '1.4', 'i', 'Scenes can be copied'], ['Website', '2.0', 'b', 'New front page']],
    wait: i % 4 === 3 ? [['Website', 'Pick a photo for the front page']] : [], firsts: i % 5 === 4 ? ['First show run entirely from the new desk'] : [], learn: ['Cables labelled at both ends save an hour'], p: [],
  }));

  const experts = named([
    ['x1', 'Mira', 'Light desk', 'Stage lighting designer', '## How to think\nStart from the darkest cue.\n\n## Ask\n- What does the back row see?'],
    ['x2', 'Otto', 'Website', 'Plain-words editor', 'Read it out loud. Cut the first sentence.'],
  ], 'dir', 'name', 'project', 'title', 'body');
  const vault = named([
    ['ideas/fog.md', 'Fog on a budget', 'ideas', 'Cheap fog needs still air.\n\n- close the doors\n- low fan'],
    ['projects/light-desk.md', 'Light desk', 'projects', '# Light desk\nStatus: version 1.4 is out.\nNext: scene folders. See [[fog|the fog note]].'],
    ['learnings/d\u00e9j\u00e0 vu.md', 'D\u00e9j\u00e0 vu bug', 'learnings', 'The same cue fired twice: the clock ran on two timers.'],
  ], 'rel', 'title', 'folder', 'body').map((n, i) => ({ ...n, mtime: T - i * DAY }));
  const read = (have, k, data) => (have && have[k] === 'v1' ? { v: 'v1', same: true } : { v: 'v1', data });

  const threads = [['Website: new front page', 'waiting', 'May I run the build?', 3, 5, 4], ['Light desk scenes', 'working', 'Testing scene copy', 6, 9, 0], ['Tidy the sample folder', 'done', '', 4, 4, 35], ['Poster draft', 'quiet', '', 1, 3, 190]]
    .map(([title, status, text, done, all, min]) => ({ title, status, text, done, all, at: T - min * 60e3 }));
  const quotes = named([['DEMO', 'Demo Industries', 128.4, 1.24], ['TEST', 'Test & Sons', 47.15, -0.82], ['SMPL', 'Sample Index', 5120.5, 0.3]], 's', 'name', 'price', 'chg')
    .map((q, n) => ({ ...q, cur: 'USD', spark: Array.from({ length: 30 }, (_, i) => q.price * (1 + Math.sin(i / (3 + n)) / 50 + (i * q.chg) / 3000)) }));
  const GB = 2 ** 30;
  // boards as src/phone-whiteboard.js hands them out: every number there, colours checked
  const box = (id, type, x, y, w, h, color, text, more) => ({ type, color, s: 1, x, y, w, h, text, id, ...more }), ink = (color, pts, width = 3) => ({ type: 'ink', color, s: 1, pts, width });
  const wave = Array.from({ length: 160 }, (_, i) => [60 + i * 5.2, 640 + Math.sin(i / 9) * 26 + Math.sin(i / 2.3) * 1.5]), ring = Array.from({ length: 70 }, (_, i) => [830 + Math.cos(i / 10.6) * 74, 480 + Math.sin(i / 11) * 44]);
  const boards = [{ id: 'wb-1', name: 'Stage plan', items: [box('fr', 'frame', 0, 0, 960, 560, '#3FF2FF', 'STAGE'), ink('#C6FF00', wave, 4), ink('#FF5AC8', ring),
    box('n1', 'note', 60, 70, 220, 130, '#00FF88', 'Fog left, haze right', { tag: 'lights' }), box('d1', 'diamond', 370, 60, 230, 150, '#FFC83D', 'Rain?'), box('r1', 'rect', 690, 80, 210, 110, '#3FF2FF', 'Tent over the desk'), box('e1', 'ellipse', 380, 300, 210, 120, '#B48CFF', 'Doors open'),
    { type: 'arrow', color: '#2FA866', s: 1, x1: 0, y1: 0, x2: 0, y2: 0, text: '', from: 'n1', to: 'd1' }, { type: 'arrow', color: '#2FA866', s: 1, x1: 0, y1: 0, x2: 0, y2: 0, text: 'yes', from: 'd1', to: 'r1' }, { type: 'arrow', color: '#2FA866', s: 1, x1: 0, y1: 0, x2: 0, y2: 0, text: 'no', from: 'd1', to: 'e1' },
    box('p1', 'image', 60, 260, 240, 160, '#00FF88', 'photo.jpg'), box('t1', 'text', 640, 260, 280, 60, '#E6FFF1', 'Doors at seven', { size: 26 })] },
  { id: 'wb-2', name: 'Ideas', items: [ink('#00FF88', wave.map(([x, y]) => [x, y / 2]))] }];
  const blankBoard = { id: 'wb-3', name: 'BOARD 1', items: [box('b1', 'note', 540, 310, 200, 120, '#00FF88', '')] };

  const phone = {
    phoneTodo: allTodo, phoneTodoOp: todoOp,
    phoneCal: () => ({ rev: 1, cats: [], settings: {}, events }),
    phoneNotes: async () => ({ notes: notes.map(({ body, ...n }) => ({ ...n, preview: body.slice(0, 60) })) }),
    phoneNote: async (id) => { const n = notes.find((x) => x.id === id); if (!n) throw new Error('not available from the phone'); return n; },
    phoneGrocery: (s) => { if (s !== undefined) { did('grocery', s); return { ok: true }; } return { v: 1, items: [['Oat milk', false], ['Lemons', false], ['Rice', false], ['Coffee beans', false], ['Tomatoes', true], ['Bread', true]].map(([n, got]) => ({ k: n.toLowerCase(), n, on: got })) }; },
    phoneLife: () => ({ exists: true, fields: [], habits: ['gym', 'walk', 'sun', 'caffeine', 'social', 'late-night', 'meditate'], today, rows: Object.values(life) }), phoneLifeSave: lifeSave,
    libLite: async () => ({ tracks, playlists }), crateRemote: (a, arg) => { did('crate', a, arg); return true; },
    phoneOps: async () => ({ temps: { cpu: 61, gpu: 48, alarm: false }, fans: { cpu: 2300, gpu: 1900, mode: 'auto', preset: 'balanced' }, power: { cpuW: 28.4, gpuW: 14 }, cpu: { pct: 22 }, gpu: { pct: 9 }, mem: { used: 17.4 * GB, total: 32 * GB }, net: { rx: 215000, tx: 14300 }, battery: { pct: 80, charging: false }, uptime: 268000, sensors: true,
      byCpu: named([['browser', 9.4, 2.1e9], ['studio', 6.2, 3.4e9], ['HYPERSPACE', 2.1, 6e8], ['music player', 1.2, 4e8]], 'name', 'cpu', 'mem'), byMem: named([['studio', 6.2, 3.4e9], ['browser', 9.4, 2.1e9]], 'name', 'cpu', 'mem') }),
    phoneDeep: async () => ({ cpu: { pct: 22, temp: 61, power: 28.4, clock: 3400, cores: [31, 12, 44, 8, 20, 15, 9, 37], queue: 1, procs: 312, threads: 4870 }, gpu: { util: 9, temp: 48, power: 14, clock: 1200, throttle: [], adapters: [], apps: [] }, cool: { cpuTemp: 61, gpuTemp: 48, cpuW: 28.4, gpuW: 14, cpuFan: 2300, gpuFan: 1900, mode: 'auto', alarm: false }, have: { tele: true, fans: true },
      mem: { total: 32 * GB, used: 17.4 * GB, committed: 24 * GB, commitLimit: 48 * GB, avail: 14 * GB, free: 2 * GB, standby: 11 * GB, compressed: 1.2 * GB, hardFaults: 3.1 }, drives: [{ name: 'Main SSD', busy: 4.2, read: 3e5, write: 1.4e6 }, { name: 'Music SSD', busy: 78, read: 9e7, write: 2e5 }],
      space: [{ mount: 'C:', size: 1e12, used: 7.1e11 }, { mount: 'D:', size: 2e12, used: 1.86e12 }], apps: [{ name: 'studio', mem: 3.4e9 }, { name: 'browser', mem: 2.1e9 }, { name: 'HYPERSPACE', mem: 6e8 }], appsCpu: [{ name: 'browser', n: 9, cpu: 9.4, mem: 2.1e9 }, { name: 'studio', n: 1, cpu: 6.2, mem: 3.4e9 }], io: [{ name: 'studio', io: 8.8e7 }] }),
    phoneMaps: async (view) => ({ view, at: T, rows: view === 'audio' ? [{ app: 'music player', device: 'Headphones', open: true, peak: 0.4 }, { app: 'browser', device: 'Headphones', open: false, peak: 0 }] : [],
      apps: view === 'network' ? [{ app: 'browser', listening: 0, internet: 14, lan: 0, hosts: ['example.com', 'example.org'] }, { app: 'HYPERSPACE', listening: 2, internet: 0, lan: 2, hosts: [] }] : [], items: view === 'startup' ? [{ name: 'music player', kind: 'run', who: 'Demo Unit', on: true }, { name: 'updater', kind: 'task', who: 'Test Signal', on: false }] : [] }),
    jobsList: () => ({ ffmpeg: true, jobs: [{ id: 'j3', kind: 'convert', title: 'AUDIO \u00b7 soundcheck.mp4', state: 'running', pct: 0.42, note: 'x', at: T - 90e3, end: 0 }, { id: 'j2', kind: 'button', title: 'BACK UP NOTES', state: 'done', pct: 1, at: T - 9e5, end: T - 8.8e5 }, { id: 'j1', kind: 'download', title: 'DOWNLOAD \u00b7 poster.pdf', state: 'failed', pct: null, error: 'C:/secret/place is full', at: T - 5e6, end: T - 4.9e6 }] }),
    phoneHardware: async () => ({ usb: true, error: '', totalMa: 900, builtin: [usb('Camera', '480 Mb/s', 200)], sockets: [{ label: 'LEFT USB-C', kind: 'usb-c', usedMa: 800, supplyMa: 3000, device: hub }, { label: 'RIGHT USB-A', kind: 'usb-a', device: usb('Wireless mouse', '12 Mb/s', 100) }, { label: 'BACK USB-A', kind: 'usb-a', device: null }],
      batteries: [{ pct: 80, charging: false, plugged: false, watts: 18.2, volts: 15.4, remainWh: 60, fullWh: 75, minutesLeft: 164, health: 88, cycles: 212 }] }),
    buttonsList: () => ({ on: true, list: [['4f1c09ae', 'LOCK LAPTOP', '\u{1F512}'], ['b07d52e3', 'SLEEP', '\u263e'], ['19e6aa70', 'BACK UP NOTES', '\u21ea'], ['c35b8f14', 'STUDIO LIGHTS', '\u25b6']].map(([id, label, icon]) => ({ id, label, icon })) }),
    buttonRun: (id) => { did('button', id); return { id: 'job1', state: 'waiting' }; },
    vpnStatus: () => ({ on: true, provider: 'Example VPN', adapter: 'tun0', ip: '10.9.8.7', since: T - 3 * HOUR, apps: ['Example VPN'] }),
    phoneThreads: async () => threads.map((t) => ({ ...t })),
    phoneHub: async (have) => ({ has: { timeline: true }, v: 'v1', ...(have === 'v1' ? {} : { days }) }),
    phoneReads: async (have) => ({ experts: read(have, 'experts', { ok: true, experts }), vault: read(have, 'vault', { notes: vault }) }),
    phoneGig: async () => ({ due: 2, order: ['talking', 'booked', 'played'], today: [{ kind: 'reply', title: 'Answer the Lantern', why: 'They asked for a stage plan' }, { kind: 'nudge', title: 'Nudge River Fest', why: 'Quiet for 9 days', quiet: true }],
      stages: { talking: [{ name: 'River Fest', date: on(160), venue: 'Main field', fee: null, owed: 0 }], booked: [{ name: 'The Lantern', date: today, venue: 'The Lantern', fee: 300, owed: 150, days: 6 }], played: [] } }),
    phoneMarkets: async () => ({ quotes, buys: { report: { groups: [{ cur: 'USD', worth: 1240.5, gain: 90.5, pct: 7.87 }] }, companies: [{ sym: 'HELD', groups: [{ cur: 'USD', worth: 1240.5, gain: 90.5, pct: 7.87 }] }] } }),
    phoneMarketChart: async (s, range) => { const q = quotes.find((x) => x.s === s); if (!q) throw new Error('That does not look like a ticker symbol.'); return { s, range, c: Array.from({ length: 90 }, (_, i) => q.price * (1 + Math.sin(i / 7) / 30)), meta: { name: q.name, cur: 'USD', price: q.price, chg: q.chg, dayHigh: q.price * 1.01, dayLow: q.price * 0.99, high52: q.price * 1.3, low52: q.price * 0.7 } }; },
    phoneBuys: async (v) => ({ asked: v, groups: [{ cur: 'USD', paid: 1150, worth: 1240.5, gain: 90.5, pct: 7.87, shares: 9.6612, buyPrice: 119.03, nowPrice: 128.4 }], rows: [{ id: 'b1', sym: v.sym, date: on(-40), cost: 1150, gain: 90.5, pct: 7.87, shares: 9.6612 }] }),
    phoneBudget: () => ({ spent: 812.5, limit: 1200, left: 387.5, coming: 140, todayMisc: 12.4, weekMisc: 96, soon: [{ name: 'Phone plan', price: 25, date: on(3) }, { name: 'Cloud storage', price: 3, date: on(6) }],
      recent: [{ kind: 'Coffee', amount: 4.4, date: today }, { kind: 'Parts', sub: 'Cables', amount: 38, date: on(-1), note: 'two long ones' }],
      bills: 640, wants: 172.5, logged: 96, yearTotal: 14400, upcoming: [{ id: 'i1', name: 'Phone plan', price: 25, date: on(3) }], paid: [{ id: 'i2', name: 'Studio rent', price: 480, date: on(-10) }], monthCats: [{ name: 'Home', cap: 700, used: 505 }, { name: 'Music', cap: 200, used: 188.5 }, { name: 'Other', cap: null, used: 44 }],
      wishes: [{ id: 'w1', name: 'Longer cable', price: 40, fits: true, wait: null }, { id: 'w2', name: 'Second fog machine', price: 420, fits: false, wait: null }], areas: [{ id: 'a1', name: 'Light show', planned: 900, spent: 310 }], year: { perMonth: 1200, monthlyYear: 14400, wishTotal: 1500, wishSpent: 310 } }),
    phoneCamp: async (id) => (bare ? { t: T, events: [], sel: '', event: null } : { events: [{ id: 'c-1', name: 'Lantern Camp', festival: 'Lantern Fest', start: on(160), end: on(164) }, { id: 'c-2', name: 'Hill Camp', festival: 'Hill Fest', start: on(200), end: on(203) }], sel: id || 'c-1', flags: [{ k: 'spot', text: 'Two orders have no spot yet.' }], event: id === 'c-2' ? { name: 'Hill Camp', festival: 'Hill Fest', start: on(200), end: on(203) } : { name: 'Lantern Camp', festival: 'Lantern Fest', start: on(160), end: on(164), on: false }, tally: { orders: 12, people: 31, checkedIn: 5, waiting: 7, needsSpot: 2, beds: 34, urgentOpen: 1, built: 3, buildable: 9 },
      requests: [{ kind: 'request', text: 'Shade for the kitchen', open: true, urgent: true, who: 'Camper Two', spot: 'B2' }], load: [{ label: 'Canopies', need: 6, packed: 4 }, { label: 'Tables', need: 8, packed: 8 }],
      campers: [{ n: 'Camper One', party: 3, st: 'in', spot: 'A1', pkg: 'Tent' }, { n: 'Camper Two', party: 2, st: 'wait', spot: 'B2', pkg: 'RV' }] }),
    phoneWhiteboard: async (id) => { const l = bare === 'all' ? [] : bare ? [blankBoard] : boards, b = l.find((x) => x.id === id); return { t: T, boards: l.map((x, i) => ({ id: x.id, name: x.name, n: x.items.length, at: T - (1 + 2 * i) * DAY })), asked: id || '', board: b ? { ...b, at: T - DAY, n: b.items.length, cut: false } : null }; },
    phoneGuitar: async () => ({ roots: ['C', 'G'], types: [{ suf: '', label: 'MAJOR' }, { suf: 'm', label: 'MINOR' }], tunings: [{ id: 'std', name: 'Standard', notes: ['E', 'A', 'D', 'G', 'B', 'E'] }],
      chords: { C: [{ f: [-1, 3, 2, 0, 1, 0] }], G: [{ f: [3, 2, 0, 0, 0, 3] }], Em: [{ f: [0, 2, 2, 0, 0, 0] }], Gm: [{ f: [3, 5, 5, 3, 3, 3] }], Cm: [{ f: [-1, 3, 5, 5, 4, 3] }] }, stages: ['FIRST SOUNDS', 'RHYTHM AND SONGS'],
      lessons: [{ id: 'l-one', stage: 1, title: 'Hold it well', mins: 10, why: 'A calm hand plays longer.', steps: ['Sit tall.', 'Rest the thumb behind the neck.', 'Play each string once, slowly.'], chords: [] },
        { id: 'l-two', stage: 2, title: 'Two chords, one song', mins: 15, why: 'Changing in time matters more than speed.', steps: ['Strum Em four times.', 'Change to G on the next one.'], chords: ['Em', 'G'] }],
      songs: [{ id: 's-one', title: 'Made-up Waltz', artist: 'Nobody', key: 'G', bpm: 92, lines: [{ k: 's', t: 'VERSE' }, { k: 'c', ch: [{ n: 'G', c: 0 }, { n: 'Em', c: 12 }], ly: 'La la la la la la la' }, { k: 'b' }, { k: 'c', ch: [{ n: 'C', c: 0 }, { n: 'D', c: 8 }], ly: 'Na na na na na' }] }] }),
  };
  const api = Object.fromEntries(['todoGet', 'perf', 'deepScan', 'vpnStatus', 'threadsList', 'timelineDays', 'expertsList', 'vaultIndex', 'gigradarPhone', 'mkGet', 'budgetPhone', 'campLoad', 'guitarSources', 'phoneMaps', 'mkChart', 'mkBuyReport', 'whiteboardBackupSave'].map((k) => [k, () => null]));
  return { api, phone, calls, todo, threads, events, life };
}
const sampleNumbers = () => ({ cpu: 22, gpu: 9, ram: 54, ramu: 17.4, ramt: 32, ct: 61, gt: 48, disk: 71, diskf: 290, bat: 80, plug: 0, rx: 210, tx: 14, up: 268000,
  past: Array.from({ length: 40 }, (_, i) => Math.round(24 + 18 * Math.sin(i / 4) + (i % 5) * 3)), play: { s: 1, x: 'Low Tide', y: 'Demo Unit', vol: 40 } });

// one example of everything, for the watch simulator
async function samples() {
  const { createPages, fold } = require('./pages.js'), now = () => new Date(2026, 11, 24, 14, 20).getTime(), s = sampleApi({ now });
  const pages = createPages({ phone: require('../../src/watch-phone.js')({ api: s.api, phone: () => s.phone, now }), numbers: sampleNumbers, now, show: async () => {} });
  const o = { trusted: true }, list = await pages.list(), out = {};
  for (const { id } of list) out[id] = await pages.build(id, '', 0, o);
  // the pages opened from another one: the first link of each kind (note: the long one, so "more" can be tried)
  for (const p of Object.values({ ...out })) for (const i of p.items) if (i.go && (!out[i.go] || i.x === 'Long read')) out[i.go] = await pages.build(i.go, i.arg, 0, o);
  for (const p of pages.parts()) await pages.look(p);
  const { cpu, ram, gpu, ct, gt, bat, plug, rx, tx, play } = sampleNumbers();
  // the same pages with nothing on them: no camp, one board with one empty box, no board at all (their items can be buttons only, so not in `pages`)
  const none = async (bare, id, arg = '') => { const e = sampleApi({ now, bare }); return createPages({ phone: require('../../src/watch-phone.js')({ api: e.api, phone: () => e.phone, now }), now, show: async () => {} }).build(id, arg, 0, o); };
  const empty = { camp: await none(true, 'camp'), board: await none(true, 'board', 'wb-3'), whiteboard: await none('all', 'whiteboard') };
  return fold({ empty, hi: { t: 'hi', v: 1, app: '0.65.0', host: 'DEMO', sec: 1, can: { test: 0, mouse: 0, fans: 0 }, utc: Math.floor(now() / 1000), off: -360, dst: { at: Date.UTC(2027, 2, 14, 8) / 1000, off: -300 }, pages: list },
    live: { t: 'live', cpu, ram, gpu, ct, gt, bat, plug, rx, tx, play }, glance: pages.glance(), alert: pages.alert('Claude is waiting', 'Website: new front page \u00b7 May I run the build?', 'claude', { go: 'thread', arg: out.threads.items.find((i) => i.go).arg }), pages: out });
}
module.exports = { sampleApi, sampleNumbers, samples };
if (require.main === module) {
  samples().then((s) => {
    require('fs').writeFileSync(path.resolve(process.argv[2] || 'samples.json'), JSON.stringify(s, null, 1) + '\n');
    console.log(`${Object.keys(s.pages).length} pages: ${Object.values(s.pages).map((p) => `${p.id} ${p.items.length}${p.err ? ` ERROR ${p.err}` : ''}`).join(', ')}`);
    if (Object.values(s.pages).some((p) => p.err)) process.exitCode = 1;
  });
}
