// WATCH module: checks for HYPERSPACE Watch (hsw/1): the crypto against the contract's fixed vectors, the connection, SECURE
// LINK, the pages, the switches, the hotspot and the Wi-Fi handover box. All on 127.0.0.1 with throwaway ports and made-up data.
//   node modules/watch/test-hsw.js      (about 12 s; test.js covers everything older and can run at the same time)
//   QUIET=1 npx electron modules/watch/test-hsw.js    only the WATCH page, in a HIDDEN window (show:false, never on screen);
//                                                     SHOTS=<folder> also saves pictures of it
'use strict';
const assert = require('assert');
const crypto = require('crypto');
const dgram = require('dgram');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const L = require('./logic.js');
const Link = require('./link.js');
const P = require('./provision.js');
const { C, zone, OFF_HINT } = require('./hsw.js');
const { createPages, fold, pieces, plain, why } = require('./pages.js');
const { sampleApi, sampleNumbers, samples } = require('./sim-data.js');
const { createWatch, createCable, box: B8 } = require('./sim-hsw.js');
const watchPhone = require('../../src/watch-phone.js');

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); checks++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const end = Date.now() + 4 * ms; /* (a busy laptop: only a real miss takes this long) */ for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out waiting for: ' + what); await sleep(10); } }
const rejects = async (p, code, msg) => { let got = null; try { await p; } catch (e) { got = e.code || e.message; } eq(got, code, msg); };
const seq = (a, n = 32) => Buffer.from(Array.from({ length: n }, (_, i) => (a + i) & 255));
const hex = (a) => seq(a).toString('hex');
const K = hex(0), K2 = hex(32), ID = 'c7773f';

// a laptop with one linked watch. more = { k2, k2new, hsw: {...}, link: {...}, watches }
async function laptop(more = {}) {
  const s = sampleApi(more.now ? { now: more.now } : {}), ran = [], events = [];
  const lap = { s, ran, events, saves: [], trusted: true, pagesOn: true, numbers: sampleNumbers() };
  const phone = watchPhone({ api: s.api, phone: () => s.phone, ...(more.now ? { now: more.now } : {}) });
  lap.pages = createPages({ phone, show: async () => {}, numbers: () => lap.numbers, ...(more.now ? { now: more.now } : {}) });
  lap.link = Link.create({ bind: '127.0.0.1', httpPort: 0, httpTries: 1, helloPort: 0, beaconPort: 1, beaconEvery: 1e6, targets: () => [], addrOk: (ip) => /^127\.0\.0\.[1-9]$/.test(ip), trusted: () => lap.trusted, hostname: 'DEMO',
    vitals: () => ({ cpu: 5, win: 'secret window', top: 'secret program' }), run: async (c) => { ran.push(c); }, emit: (e, d) => events.push([e, d]),
    load: () => JSON.parse(JSON.stringify(lap.saves.at(-1) || { laptopId: 'a1b2c3d4', watches: more.watches || [{ id: ID, name: 'w', key: K, k2: more.k2 || '', k2new: more.k2new || '' }] })), save: (d) => lap.saves.push(JSON.parse(JSON.stringify(d))),
    hsw: { pages: lap.pages, pagesOn: () => lap.pagesOn, numbers: () => lap.numbers, app: () => '0.65.0', media: async (a, v) => { ran.push(`${a} ${v}`); return 'Done'; }, sys: async (a) => { ran.push(a); return 'Done'; }, tick: 50, liveEvery: 100, lookEvery: 150, ...more.hsw }, ...more.link });
  await lap.link.start();
  lap.port = lap.link.ports().http;
  lap.watch = (o = {}) => createWatch({ port: lap.port, id: ID, K, ...o });
  lap.row = () => lap.link.state().watches.find((w) => w.id === ID);
  lap.stop = () => lap.link.stop();
  return lap;
}
const gone = (w, ms = 1500) => Promise.race([w.closed.then(() => true), sleep(ms).then(() => false)]);
// bytes typed by hand: everything that comes back until it is closed (or null when it stays open)
const bare = (port, bytes, { from, wait = 2000 } = {}) => new Promise((resolve) => {
  const s = net.connect({ port, host: '127.0.0.1', ...(from ? { localAddress: from } : {}) }); let got = '';
  const t = setTimeout(() => { s.destroy(); resolve(null); }, wait);
  s.on('data', (d) => { got += d.toString('latin1'); }); s.on('error', () => {}); s.on('close', () => { clearTimeout(t); resolve(got); });
  s.write(bytes);
});

// ---------- the crypto: the contract's own vectors (contract/vectors.txt), word for word ----------
function vectorChecks() {
  const V = {
    M1: '4857010063373737336679a631eede1bf9c98f12032cdeadd0e7a079398fc786b88cc846ec89af85a51a101112131415161718191a1b1c1d1e1faa3ac2fd4d19bfc1060112efa9d3de2c',
    M2: '493e82fc74464a59268817623d2053c5eb8e2cc4a988b4fee179ec6b010d531d202122232425262728292a2b2c2d2e2f084e5cca513de8af6cbe937f25475882',
    M3: '575f89c776bf45254433da264c971bc0', WL: '4cc181e4812270ce55fdcac7687260c206d368ede2a2855e1331eed1ef487213', LW: 'f0ce0ed54ad9bee09c6bd1e0185828f1a4776ba342e5b02bc3b2c985bb353c19',
    ping: '1c00a8b4d141de1c1fa0ddf295d88699b0023fec503fa9994c99473502fa', pong: '2d007ba288dd9038b3dc8a12efe20b15a614f184b0c4680fbad7752772b9d82f15e3b2779f75ed48e58b7bab12afae',
    c: '89a8cd8e5af2bd92e191c7f9fc432831a99f8b81f7a27bf93fb85cd3cd543b00', K2: 'a4e47ea8eb62d1cf1b37db0fdac9b46f727af75e23a30e5b57461ae91aa14cb5', code: '955546',
    b1: '101112131415161718191a1b1c1d1e1f79a631eede1bf9c98f12032cdeadd0e7a079398fc786b88cc846ec89af85a51a782549a6c92911fc882d32dc065fc590', bkey: 'b6dad62a472878eada44c2d0eae2ec2d1ffd63ab97ae6859b7617154c98c463f',
    box: '493e82fc74464a59268817623d2053c5eb8e2cc4a988b4fee179ec6b010d531d303132333435363738393a3b64662dd7d3e844868fd76065f8ff4df880c3e07a77ac06ac214d9b27e2b8753dec110cf0f3120fd9dbbea053005ebffab80dbce2f1201e8d8d8f0ca301181bbb28e622dd' };

  const k = seq(0), pW = seq(0x40), pL = seq(0x80), nW = seq(0x10, 16), eW = C.pubOf(pW), eL = C.pubOf(pL), h = (b) => b.toString('hex');
  const M1 = C.m1(k, ID, eW, nW), M2 = C.m2(k, M1, eL, seq(0x20, 16)), sh = C.dh(pW, eL), ks = C.keys(k, sh, M1, M2);
  eq([h(M1), h(M2), h(C.m3(k, M1, M2)), h(ks.WL), h(ks.LW)], [V.M1, V.M2, V.M3, V.WL, V.LW], 'handshake and keys');
  ok(C.m1ok(k, M1) && C.m2ok(k, M1, M2) && !C.m1ok(seq(1), M1) && !C.m1ok(k, M1.subarray(1)));
  eq([h(C.seal(ks.WL, 0, '{"t":"ping"}')), h(C.seal(ks.LW, 1, '{"t":"pong","utc":1766600000}'))], [V.ping, V.pong], 'sealed frames');
  eq(C.open(ks.WL, 0, Buffer.from(V.ping, 'hex').subarray(2)).toString(), '{"t":"ping"}');
  ok(!C.open(ks.WL, 1, Buffer.from(V.ping, 'hex').subarray(2)) && !C.open(ks.LW, 0, Buffer.from(V.ping, 'hex').subarray(2)) && !C.open(ks.WL, 0, Buffer.alloc(5)), 'another count, another key, too short: refused');
  const eW2 = C.pubOf(seq(0xa0)), eL2 = C.pubOf(seq(0xc0)), c = C.sha(eL2), k2 = C.k2(k, C.dh(seq(0xa0), eL2), c, eW2, eL2);
  eq([h(c), h(k2), C.code(k2)], [V.c, V.K2, V.code], 'the watch\'s own key and its 6 digits');
  const bk = B8.boxKey(k2, sh, nW, eW, eL), box = B8.seal(bk, ID, eL, '{"s":"net","p":"password","ch":6,"b":"aabbccddeeff"}', seq(0x30, 12));
  eq([h(B8.hello(k2, ID, nW, eW)), h(bk), h(box)], [V.b1, V.bkey, V.box], 'the Bluetooth hello and box');
  eq(B8.open(k2, ID, nW, { priv: pW, pub: eW }, box), '{"s":"net","p":"password","ch":6,"b":"aabbccddeeff"}');
  assert.throws(() => C.dh(pW, Buffer.alloc(32))); checks++; // (an all-zero shared secret)
}

// ---------- text, time and the allow-list ----------
const LISTED = 23, BEHIND = 19; // pages in the watch's list, pages that open from another one
async function smallChecks() {
  eq(fold({ t: 'x', x: 'Caf\u00e9 \u201cZo\u00eb\u201d \u2014 \u0141\u00f3d\u017a \u{1F331}\u2026', n: 3, u: undefined }), { t: 'x', x: 'Caf\u00e9 "Zo\u00eb" - L\u00f3dz ...', n: 3 }, 'Latin-1 stays, the rest is folded or dropped');
  eq(fold({ items: [{ k: 'txt', x: 'a\r\n  b\tc\u0007' }, { k: 'row', x: 'a\nb\u00adc' }] }), { items: [{ k: 'txt', x: 'a\n  b c' }, { k: 'row', x: 'a bc' }] }, 'line breaks only in txt');
  ok(/^[\n\x20-\x7e\u00a1-\u00ac\u00ae-\u00ff]*$/.test(fold({ k: 'txt', x: Array.from({ length: 0x3000 }, (_, i) => String.fromCharCode(i)).join('') }).x), 'nothing the watch can\'t draw gets through');
  const long = pieces('word '.repeat(3000));
  ok(long.length > 3 && long.every((p) => p.x.length <= 3500 && !/^\s/.test(p.x)), 'long texts in pieces, cut between words');
  eq(plain('---\ntype: x\n---\n# Title\n- [x] done\n- **bold** [link](http://a) [[a|b]] `c`'), 'Title\n- [x] done\n- bold link b c'.replace('- [x]', '[x]').replace('Title\n[x]', 'Title\n[x]'));
  for (const e of [Object.assign(new Error('ENOENT: C:\\Users\\someone\\x'), { code: 'ENOENT' }), new Error('"Dear diary" is not a number'), 'text', null, undefined]) eq(why(e), 'The laptop could not do this.', 'one fixed sentence for anything not written for the watch');
  eq(why(Object.assign(new Error('That item is gone.'), { plain: true })), 'That item is gone.');
  // the clock: time difference now, and its next change (New York style: 8 Mar 2026 07:00 UTC, 1 Nov 2026 06:00 UTC)
  const a = Date.UTC(2026, 2, 8, 7), b = Date.UTC(2026, 10, 1, 6), ny = (ms) => (ms >= a && ms < b ? -240 : -300);
  eq(zone(Date.UTC(2026, 0, 5), ny), { off: -300, dst: { at: a / 1000, off: -240 } }); eq(zone(Date.UTC(2026, 5, 5), ny), { off: -240, dst: { at: b / 1000, off: -300 } });
  eq(zone(Date.UTC(2026, 11, 5), ny), { off: -300 }, 'no change within a year: left out');
  // src/watch-phone.js: only the list, no deleting, no writing where the phone alone may
  const s = sampleApi(), wp = watchPhone({ api: s.api, phone: () => s.phone });
  ok(wp.has('todo') && wp.has('vault') && !wp.has('phoneTodoOp') && !wp.has('filesDelete') && !wp.has('constructor') && !wp.has('__proto__'));
  for (const n of ['phoneTodoOp', 'phoneNoteSave', 'phoneNoteAdd', 'phoneCalOps', 'phoneBudgetOp', 'phoneAwake', 'jobCancel', 'jobsClear', 'downloadStart', 'clipSend', 'sendList', 'filesList', 'phoneScreen', 'phoneMouse', 'setMic', 'setCam', 'phoneChat', 'setConfig', 'toString', 'perf', 'phoneWatchFind']) await rejects(wp.call(n), 'no such call', n);
  await wp.call('grocery', { v: 1, items: [] }); eq(s.calls, [], 'the grocery list can only be read');
  await rejects(wp.call('lifeSet', '2026-12-24', 'notes', 'x'), 'not available from the watch'); await rejects(wp.call('todoTick', '../x', 1), 'bad item id');
  await rejects(wp.call('maps', 'files'), 'not available from the watch'); await rejects(wp.call('board', '../../x'), 'bad item id'); await rejects(wp.call('camp', { a: 1 }), 'bad item id');
  { const real = s.phone.phoneReads; s.phone.phoneReads = async (h) => ({ ...await real(h), gig: { v: 'v1', data: { contacts: ['Somebody'] } } }); eq(Object.keys(await wp.call('vault')).sort(), ['experts', 'vault'], 'the letters and contacts of GIG RADAR are left out'); s.phone.phoneReads = real; }
  { const asked = []; s.phone.phoneBuys = async (v) => { asked.push(v); return {}; }; await wp.call('company', { type: 'all' }); eq(asked, [{ type: 'company', sym: '[object Object]' }], 'only ever one company'); }
  await wp.call('todoTick', 'task-01', { a: 'del' }); eq(s.calls.at(-1), ['todoOp', { a: 'tick', id: 'task-01', on: true }], 'an odd value can\'t turn into another step');
  delete s.api.mkGet; ok(!wp.has('markets')); s.phone.phoneCamp = undefined; ok(!wp.has('camp'), 'a missing feature is not there');
  ok(!watchPhone({ api: {}, phone: () => undefined }).has('todo'), 'before the phone\'s functions are made: nothing');
  // main.js of the app offers exactly this one hook
  const src = fs.readFileSync(path.join(__dirname, '../../src/main.js'), 'utf8');
  eq((src.match(/moduleShared\.phone = /g) || []).length, 1); ok(/moduleShared\.phone = require\('\.\/watch-phone'\)\(\{ api, phone: \(\) => remote\.api \}\);/.test(src));
  const names = [...fs.readFileSync(path.join(__dirname, '../../src/watch-phone.js'), 'utf8').matchAll(/^ {4}\w+: \['(\w+)'/gm)].map((m) => m[1]);
  ok(names.length > 20 && names.every((n) => n in s.phone || n === 'phoneCamp'), 'and the made-up data covers every one of its calls');
}

// ---------- the pages ----------
async function pageChecks() {
  const T0 = new Date(2026, 11, 24, 14, 20).getTime(); let t = T0;
  const now = () => t, s = sampleApi({ now }), phone = watchPhone({ api: s.api, phone: () => s.phone, now }), pages = createPages({ phone, numbers: sampleNumbers, now });
  const all = await samples(), KINDS = { h: ['x'], row: ['x'], chk: ['id', 'x', 'on', 'a'], bar: ['x', 'v', 's'], kv: ['x', 's'], txt: ['x'], btn: ['id', 'x', 'a'], num: ['id', 'x', 'v', 'lo', 'hi', 'a'], spark: ['x', 'v'], draw: ['h', 'n', 'o'] };
  eq(all.hi.pages.map((p) => p.id).join(' '), 'notes cal todo grocery life jobs music guitar laptop deep ops hw maps buttons vpn budget markets gig camp whiteboard timeline threads vault experts', 'the phone\'s pages, in the phone\'s order');
  for (const p of Object.values(all.pages)) {
    ok(!p.err && p.items.length && p.items.length <= 60 && Buffer.byteLength(JSON.stringify(p)) <= 12000 && /^\{"t":"page"/.test(JSON.stringify(p)), `${p.id}: one page, small enough, "t" first`);
    for (const i of p.items) ok(KINDS[i.k] && KINDS[i.k].every((k) => i[k] !== undefined) && (!i.go || (pages.has(i.go) && i.arg.length < 64)) && (!i.c || /^[gltarm]$/.test(i.c)) && !(i.v || []).some?.((v) => v < 0 || v > 100), `${p.id}: ${JSON.stringify(i)}`);
  }
  // what fits: the reading letters of the watch are equally wide, so every line can be counted (pages.js "What fits on the glass")
  for (const p of Object.values(all.pages)) for (const i of p.items) {
    const n = (v) => (v || '').length, room = i.go || i.a ? 24 : i.ic ? 27 : 31;
    ok(i.k === 'row' ? n(i.s) <= room : i.k === 'chk' ? n(i.s) <= 26 : i.k === 'h' || i.k === 'spark' ? n(i.x) <= 31 : i.k === 'bar' ? n(i.x) + n(i.s) <= 25 && n(i.s) <= 17 : i.k === 'kv' ? n(i.x) + n(i.s) <= 25 || (n(i.s) <= 21 && n(i.x) <= 31) : i.k === 'btn' ? n(i.x) <= 19 : true, `fits: ${p.id} ${JSON.stringify(i)}`);
    ok(!('at' in i) || (Number.isInteger(i.at) && i.at > 1.6e9 && i.at < 4e9), `${p.id}: at in seconds`);
    ok(!(i.k === 'row' && i.c && !i.ic), `${p.id}: a colour needs a picture`);
  }
  { // long everything: titles, names, amounts. Nothing is lost: the full words are on the page itself or on the one behind the row
    const L = 'A very long name that nobody could ever read on one small line of a watch', b = createPages({ phone: watchPhone({ api: s.api, phone: () => ({ ...s.phone, phoneNote: async () => ({ title: L, body: 'x' }),
      phoneThreads: async () => [{ title: L, status: 'waiting', text: `${L}?`, done: 0, all: 0, at: t }, { title: L, status: 'done', text: '', done: 2, all: 2, at: t - 9e7 }], phoneBudget: () => ({ spent: 123456.78, limit: 234567.89, left: 1, coming: 2, todayMisc: 0, weekMisc: 0 }),
      phoneCal: () => ({ events: [{ id: 'e', title: L, start: '2026-12-24T20:00', end: '2026-12-24T21:00', location: L, notes: L, rrule: { freq: 'WEEKLY' } }] }), phoneTodo: () => ({ day: '2026-12-24', cats: [], daily: [], tasks: [{ id: 'q', text: L, note: 'And a note.' }] }) }), now }), now });
    const n = await b.build('note', 'n'), th = await b.build('threads'), one = await Promise.all(th.items.filter((i) => i.go).map((i) => b.build(i.go, i.arg))), ev = await b.build('event', (await b.build('cal')).items[1].arg);
    ok(/\.\.\.$/.test(n.x) && n.x.length < 18 && n.items[0].x === L && n.items.length === 2 && n.more === 0, 'a long title: short on top, whole below');
    ok(one.length === 2 && one[0].items.some((i) => i.x === `${L}?`) && one.every((p) => p.items[0].x === L) && one[1].items.some((i) => i.s === 'DONE'), 'two threads with one name stay apart');
    ok(ev.items.filter((i) => i.x === L).length === 3 && ev.items.some((i) => /every week/.test(i.x)), 'an event: all of its words'); eq((await b.build('budget')).items[0].s, '53%', 'amounts too long for the bar');
    eq((await b.build('tasks')).items.map((i) => i.x), ['TO-DO', L, 'And a note.']);
  }
  { // nothing there: every page says so in words
    const none = { phoneNotes: async () => ({ notes: [] }), phoneGuitar: async () => ({ lessons: [], songs: [], stages: [] }), jobsList: () => ({ jobs: [] }), phoneOps: async () => ({}), phoneDeep: async () => ({}), phoneHardware: async () => ({}), phoneWhiteboard: async () => ({ boards: [] }), phoneMaps: async () => ({}), phoneLife: () => ({ exists: true, habits: [], rows: [] }), phoneBuys: async () => ({}), phoneMarketChart: async () => ({}), phoneMarkets: async () => ({}), phoneCamp: async () => ({}), phoneGig: async () => ({}), phoneThreads: async () => [], phoneHub: async () => ({ v: '1', days: [] }), libLite: async () => ({}), phoneGrocery: () => ({}) };
    const b = createPages({ phone: watchPhone({ api: s.api, phone: () => ({ ...s.phone, ...none }), now }), now });
    for (const [id, arg] of [['notes'], ['guitar'], ['jobs'], ['ops'], ['deep'], ['hw'], ['whiteboard'], ['map', 'audio'], ['map', 'startup'], ['lifeweek'], ['company', 'DEMO'], ['ticker', 'DEMO'], ['markets'], ['camp'], ['gig'], ['threads'], ['timeline'], ['music'], ['grocery'], ['laptop'], ['chords']]) { const p = await b.build(id, arg, 0, { trusted: true }); ok(!p.err && (p.empty ? p.empty.x && p.empty.s : p.items.some((i) => i.k === 'txt')), `${id}: a sentence when there is nothing (${JSON.stringify(p.items[0] || p.err)})`); }
    eq((await b.build('life')).items.filter((i) => i.k === 'num').map((i) => i.v), [-1, -1, -1, -1], 'not filled in = -1, also for sleep, where 0 is a real answer');
  }
  { // for screens that write times and steps themselves: the parts beside the words
    const w = all.pages.threads.items.filter((i) => i.go), k = all.pages.playlist.items, c = all.pages.cal.items.filter((i) => i.go);
    eq(w.map((i) => [i.st, i.n, i.of]), [['wait', 3, 5], ['work', 6, 9], ['done', 4, 4], ['rest', 1, 3]]); eq(w[0].w, 'May I run the build?');
    eq([k[0].x, k[0].s, k[0].n], ['Low Tide', 'Demo Unit', '140 1A']); ok(c.some((i) => i.all === 1 && !('end' in i)) && c.some((i) => i.w === 'Small stage' && i.end > i.at)); eq(all.pages.buttons.items.map((i) => i.ic), ['lock', 'power', 'note', 'bolt']);
  }
  // one read for VAULT and EXPERTS, also when both are asked at the same moment; and neither is read ahead of time
  { let n = 0; const real = s.phone.phoneReads; s.phone.phoneReads = async (h) => { n++; await sleep(20); return real(h); }; const b = createPages({ phone, now }); const [v, e] = await Promise.all([b.build('vault'), b.build('experts')]); ok(v.items.length && e.items.length && !v.err && !e.err); await b.build('expert', e.items[0].arg); eq(n, 1, 'read once');
    const was = t; t += 61e3; eq((await b.build('vault')).rev, v.rev); eq((await b.build('experts')).rev, e.rev); eq(n, 2, 'after a minute: once more, and the unchanged copy stays'); t = was; eq(b.slow(), ['laptop', 'threads', 'timeline']); s.phone.phoneReads = real; }
  // what a check-in says in words, a job's trouble and a file's name do not leave the laptop (the name: only at home)
  ok(!/WRITTEN WITH/.test(JSON.stringify(all)) && !/secret|full/.test(JSON.stringify(all.pages.jobs)) && /soundcheck/.test(JSON.stringify(all.pages.jobs)) && !/soundcheck|poster/.test(JSON.stringify(await pages.build('jobs'))));
  // to-do: taps, and never anything but a tap
  const item = async (id) => (await pages.build('todo')).items.find((i) => i.id === id);
  eq([(await item('task-01')).star, (await item('task-02')).star, (await item('d:habit-2')).on], [1, 0, 0]);
  await pages.act('todo', 'tick', 'task-02', 1); eq((await item('task-02')).on, 1, 'ticked: still there under DONE TODAY');
  await pages.act('todo', 'tick', 'd:habit-2', 1); eq((await item('d:habit-2')).on, 1);
  await pages.act('todo', 'star', 'task-03', 1); eq((await item('task-03')).star, 1);
  eq(await pages.act('todo', 'add', '', ' Call  the venue '), 'Added'); ok((await pages.build('todo')).items.some((i) => i.x === 'Call the venue'));
  ok(s.calls.every(([n, o]) => n !== 'todoOp' || ['tick', 'edit', 'add', 'dtick'].includes(o.a)));
  for (const [p, a, id, v] of [['todo', 'del', 'task-01'], ['todo', 'tick', 'nope', 1], ['todo', 'star', 'd:habit-1', 1], ['todo', 'add', '', '  '], ['nope', 'x'], ['notes', 'del', 'n-101'], ['life', 'set', 'mood', 9], ['life', 'set', 'mood', '3'], ['life', 'set', 'notes', 3], ['constructor', 'x']]) {
    let e = null; try { await pages.act(p, a, id, v); } catch (x) { e = x; } ok(e && e.plain, `refused: ${p} ${a} ${id}`);
  }
  await pages.act('life', 'set', 'focus', 4); await pages.act('life', 'set', 'h:gym', 1); await pages.act('life', 'set', 'h:sun', 0);
  const day = Object.values(s.life)[0]; eq([day.focus, day.habits, day.energy], ['4', 'walk;gym', '4'], 'only what was tapped changes');
  // the laptop's own rules for the rest
  await pages.act('buttons', 'run', '4f1c09ae'); eq(s.calls.at(-1), ['button', '4f1c09ae']);
  // the button list changes just before a tap arrives: the id still means the same button, and one that is gone means none
  const hadButtons = s.phone.buttonsList, before = hadButtons().list; s.phone.buttonsList = () => ({ on: true, list: before.slice(1).reverse() }); const ranBefore = s.calls.length;
  for (const id of ['4f1c09ae', '4f1c09a', '4f1c09ae0', '4F1C09AE', '0', 'b1', '', undefined]) { let e = null; try { await pages.act('buttons', 'run', id); } catch (x) { e = x; } ok(e && e.message === 'That button is gone.', `gone: ${id}`); } eq(s.calls.length, ranBefore, 'and nothing ran');
  await pages.act('buttons', 'run', 'b07d52e3'); eq(s.calls.at(-1), ['button', 'b07d52e3'], 'moved to another place: still itself'); s.phone.buttonsList = hadButtons;
  { // the real list (src/phone-buttons.js) gives every button an id of its own when it is made and keeps it
    const src = fs.readFileSync(path.join(__dirname, '../../src/phone-buttons.js'), 'utf8'); ok(/newId = \(\) => [^\n]*random/.test(src) && !/id: (i|n|k)\b/.test(src)); }
  const list = (await pages.build('music')).items.find((i) => i.go), track = (await pages.build('playlist', list.arg)).items[2];
  ok(/^Playing /.test(await pages.act('playlist', 'play', track.id))); eq([s.calls.at(-1)[1], s.calls.at(-1)[2].id], ['play', 't3']);
  // long notes: 3500 characters at a time, asked for with "off"
  let off = 0, got = '', n = 0; do { const p = await pages.build('note', 'n-104', off); eq(p.items.length, 1); got += p.items[0].x + '\n'; off = p.more; n++; } while (off);
  ok(n > 2 && got.trim() === (await s.phone.phoneNote('n-104')).body, 'the whole note arrives, piece by piece');
  eq((await pages.build('note', 'nope')).items, []); ok((await pages.build('note', 'nope')).err && (await pages.build('nope')).err);
  // many items: 60 at a time, 12 KB at most (measured in bytes: an accent takes two)
  s.phone.phoneNotes = async () => ({ notes: Array.from({ length: 150 }, (_, i) => ({ id: `m${i}`, title: '\u00e9'.repeat(120), section: '\u00e9'.repeat(150), notebook: '' })) });
  const big = await pages.build('notes'); ok(big.more > 10 && big.more < 60 && Buffer.byteLength(JSON.stringify(big)) <= 12000); eq((await pages.build('notes', '', big.more)).items[0].id, `m${big.more}`);
  s.phone.phoneNotes = async () => ({ notes: Array.from({ length: 150 }, (_, i) => ({ id: `m${i}`, title: 'x' })) }); eq((await pages.build('notes')).more, 60);
  s.phone.phoneNotes = async () => ({ locked: true }); ok(/locked/.test((await pages.build('notes')).items[0].x));
  // a network that isn't trusted: no program names
  for (const [p, arg] of [['laptop', ''], ['ops', ''], ['deep', ''], ['map', 'audio'], ['map', 'network'], ['map', 'startup']]) { const home = JSON.stringify(await pages.build(p, arg, 0, { trusted: true })), away = JSON.stringify(await pages.build(p, arg, 0, { trusted: false })); ok(/studio|browser|music player/.test(home) && !/studio|browser|music player|updater|example/.test(away), `${p}: program names stay home`); }
  // alerts: quiet on the first look, then once per change
  for (const p of pages.parts()) if (p !== 'cal') eq((await pages.look(p)).filter((a) => a.src === 'claude'), []);
  s.threads[1].status = 'waiting'; s.threads[1].text = 'Pick one'; const l = await pages.look('threads');
  eq(l.map((a) => [a.x, a.s, a.src, a.buzz]), [['Claude is waiting', 'Light desk scenes \u00b7 Pick one', 'claude', 1]]); eq(await pages.look('threads'), []);
  const door = await pages.build(l[0].go, l[0].arg); ok(door.items.some((i) => i.x === 'Pick one') && l[0].at === Math.floor(t / 1000), 'an alert leads to its own thread');
  { const ids = [0, 1000, 86400e3, 400 * 86400e3].flatMap((d) => { const b = createPages({ now: () => T0 + d }); return Array.from({ length: 40 }, () => b.alert('a', 'b', 'c').id); }); ok(new Set(ids).size === 160 && ids.every((i) => i.length <= 15) && new Set(ids.map((i) => i.slice(0, 12).split('-')[0])).size === 4, 'alert ids: never the same after another start'); }
  s.threads[1].status = 'done'; eq((await pages.look('threads')).map((a) => a.x), ['Claude is finished']);
  s.threads.push({ title: 'Brand new', status: 'waiting', text: '' }); eq(await pages.look('threads'), [], 'seen for the first time: quiet');
  await pages.look('cal'); t = new Date(2026, 11, 24, 16, 31).getTime();
  eq((await pages.look('cal')).map((a) => a.x), ['Sound check'], 'a calendar reminder, when its time comes'); eq(await pages.look('cal'), []);
  t = new Date(2026, 11, 24, 18, 1).getTime(); eq((await pages.look('todo')).map((a) => a.s), ['Send the poster to the printer']); eq(await pages.look('todo'), []);
  // no phone functions at all (an older Core): only the laptop's own numbers
  eq((await createPages({ numbers: sampleNumbers }).list()).map((p) => p.id), ['laptop']);
  s.phone.phoneLife = () => ({ exists: false }); ok(!(await createPages({ phone, now }).list()).some((p) => p.id === 'life'), 'no LIFE folder: no LIFE page');
  s.phone.phoneTodo = () => new Promise(() => {}); ok(/slow/.test((await createPages({ phone, slow: 30 }).build('todo')).err), 'a call that hangs ends in plain words');
}

// ---------- the connection ----------
async function linkChecks() {
  const lap = await laptop({ k2: K2 });
  let w = lap.watch({ K2 });
  ok(await w.connect() && /^HTTP\/1\.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: hsw1$/.test(w.status), 'connected');
  const hi = await w.next('hi');
  eq([hi.v, hi.app, hi.host, hi.sec, hi.pages.length, hi.hint], [1, '0.65.0', 'DEMO', 1, LISTED, undefined]); ok(Math.abs(hi.utc - Date.now() / 1000) < 3 && Number.isInteger(hi.off));
  await until(() => lap.row().hsw, 500, 'the page knows');
  eq([lap.row().found, lap.row().sec, lap.row().battery, lap.row().fw, lap.row().name], [true, true, 87, '0.1.0', 'hyperspace']);
  ok(!JSON.stringify(lap.link.state()).includes(K) && !JSON.stringify(lap.link.state()).includes(K2) && !JSON.stringify(lap.events).includes(K2), 'no key in the state or the events');
  ok((await w.next('glance')).todo.open > 0);
  w.send({ t: 'ping' }); ok((await w.next('pong')).utc);
  // pages, live numbers, taps
  w.send({ t: 'sub', p: 'todo', arg: '', off: 0 }); const p = await w.next('page'); ok(p.id === 'todo' && p.raw.startsWith('{"t":"page"') && p.items.length);
  eq((await w.next('live')).cpu, undefined, 'what is playing comes once by itself'); eq(await w.next('live', 250), null, 'no live numbers while a page is open');
  eq((await w.act('todo', 'tick', 'task-02', 1)).ok, 1); ok((await w.next('page')).items.find((i) => i.id === 'task-02').on === 1, 'and the open page follows at once');
  w.send({ t: 'sub', p: 'home', arg: '', off: 0 }); ok((await w.next('live')).cpu === 22); eq(await w.next('page', 200), null, '"home" is the clock face, not a page');
  w.send({ t: 'st', bat: 50, chg: 1, rssi: -60, scr: 0 }); await sleep(80); while (await w.next('live', 1)); eq(await w.next('live', 300), null, 'screen off: no live numbers');
  lap.numbers.play = { s: 0, x: 'Next one', y: 'B', vol: 10 }; const pl = await w.next('live', 1000); eq([pl.play.x, 'cpu' in pl], ['Next one', false], 'but what is playing comes when it changes');
  eq([lap.row().battery, lap.row().charging], [50, true]);
  w.send({ t: 'st', scr: 1 });
  eq([(await w.act('media', 'vol', '', 30)).ok, (await w.act('sys', 'lock')).ok, (await w.act('sys', 'format')).ok, (await w.act('nope', 'x')).ok], [1, 1, 0, 0]);
  // the same number twice (even at the same moment) is done once and answered twice
  const before = lap.ran.length;
  for (let i = 0; i < 3; i++) w.send({ t: 'act', rid: 900, p: 'sys', a: 'find' });
  for (let i = 0; i < 3; i++) eq([(await w.next('res')).rid], [900]);
  eq(lap.ran.length - before, 1, 'done once');
  for (let i = 0; i < 70; i++) { w.send({ t: 'act', rid: 1000 + i, p: 'media', a: 'next', v: 0 }); await w.next('res'); }
  const m = lap.ran.length; w.send({ t: 'act', rid: 900, p: 'sys', a: 'find' }); eq([(await w.next('res')).ok, lap.ran.length], [0, m], 'a very old number is refused, not done again'); w.rid = 2000;
  // messages from the laptop's page
  await lap.link.notify(ID, 'Dinner', 'Ready'); eq((({ x, s, src }) => ({ x, s, src }))(await w.next('alert', 1000, (a) => a.src === 'laptop')), { x: 'Dinner', s: 'Ready', src: 'laptop' });
  await rejects(lap.link.screen(ID), 'not-yet');
  // the pages switch, while it is connected
  w.send({ t: 'sub', p: 'notes', arg: '', off: 0 }); await w.next('page'); w.msgs.length = 0;
  lap.pagesOn = false; lap.link.switched();
  const shut = await w.next('hi'); eq([shut.pages, shut.hint, shut.sec], [[], OFF_HINT, 1]); eq([(await w.next('page')).err, Object.keys(await w.next('glance'))], [OFF_HINT, ['t']]);
  eq([(await w.act('todo', 'tick', 'task-01', 1)).ok, (await w.act('media', 'play')).ok], [0, 1], 'off: no taps on pages, the music buttons still work');
  lap.s.threads[1].status = 'waiting'; await sleep(700); ok(!w.msgs.some((x) => ['alert', 'glance', 'page'].includes(x.t)), 'off: no alerts, no glance, no pages');
  w.send({ t: 'sub', p: 'home' }); ok((await w.next('live')).ram, 'off: live numbers still come');
  lap.pagesOn = true; lap.link.switched(); eq((await w.next('hi')).pages.length, LISTED);
  // a newer login takes over; a mere M1 played back does not
  const M1 = w.M1; eq(await bare(lap.port, Buffer.concat([Buffer.from(w.head(ID)), C.frame(M1)]), { wait: 300 }), null); ok(w.open, 'an M1 played back changes nothing');
  await lap.watch({ K2 }).connect({ M1, M3: Buffer.alloc(16) }); await sleep(50); ok(w.open && lap.link.hswCount().up === 1, 'and can\'t get further than M2');
  const w2 = lap.watch({ K2 }); await w2.connect(); await w2.next('hi'); ok(await gone(w) && w2.open, 'the newer login closes the older one'); eq(lap.link.hswCount().up, 1);
  // the first sealed message must be hi; a changed, repeated or skipped frame ends it
  for (const [name, bad] of [['no hi first', (x) => x.send({ t: 'ping' })], ['not JSON', (x) => x.write(x.sealed('nope'))], ['another version', (x) => x.send({ t: 'hi', v: 2 })]]) {
    const x = lap.watch({ K2, sayHi: false }); await x.connect(); bad(x); ok(await gone(x), name); eq(x.msgs, [], name);
  }
  for (const [name, bad] of [['replayed', (x) => { const f = x.sealed('{"t":"ping"}'); x.write(Buffer.concat([f, f])); }], ['skipped a count', (x) => { x.skip(); x.send({ t: 'ping' }); }], ['changed', (x) => { const f = x.sealed('{"t":"ping"}'); f[5] ^= 1; x.write(f); }],
    ['length changed', (x) => { const f = x.sealed('{"t":"ping"}'); f.writeUInt16LE(f.length - 3, 0); x.write(f); }], ['empty frame', (x) => x.write(Buffer.from([0, 0]))], ['too long', (x) => x.write(Buffer.from([0x11, 0x40, 1]))]]) {
    const x = lap.watch({ K2 }); await x.connect(); await x.next('hi'); bad(x); ok(await gone(x), name);
  }
  { const x = lap.watch({ K2 }); await x.connect(); await x.next('hi'); x.write(x.sealed(JSON.stringify({ t: 'zzz', pad: 'x'.repeat(16300) }))); x.send({ t: 'ping' }); ok(await x.next('pong'), 'a full-size frame and an unknown message are fine'); await x.close(); }
  // forget: both keys and the connection at once
  const y = lap.watch({ K2 }); await y.connect(); await y.next('hi'); const t0 = Date.now();
  await lap.link.forget(ID); ok(await gone(y, 300) && Date.now() - t0 < 500, 'FORGET closes it at once');
  const d = lap.saves.at(-1).watches[0]; eq([d.key, d.k2, d.k2new], ['', '', '']); eq([await lap.watch({ K2 }).connect(), await lap.watch().connect()], [false, false]);
  lap.stop();
}

// ---------- strangers ----------
async function strangerChecks() {
  const lap = await laptop({ k2: K2, hsw: { handshakeMs: 2000, idleSlotMs: 1000 } });
  const M1 = (k = K2, id = ID) => C.frame(C.m1(Buffer.from(k, 'hex'), id, C.pair().pub, crypto.randomBytes(16)));
  const req = (over = {}) => { const { id = ID, m = 'GET', p = `/hsw1?id=${id}`, host = '127.0.0.1:1', up = 'hsw1', extra = '' } = over; return Buffer.from(`${m} ${p} HTTP/1.1\r\nHost: ${host}\r\nConnection: Upgrade\r\nUpgrade: ${up}\r\n${extra}\r\n`); };
  const cases = { 'unknown watch': [req({ id: 'aaaaaa' }), M1(K2, 'aaaaaa')], 'wrong key': [req(), M1(hex(9))], 'the old key, once there is a better one': [req(), M1(K)], 'another watch inside': [req(), M1(K2, 'aaaaaa')], 'a changed M1': [req(), Buffer.concat([M1().subarray(0, 30), Buffer.from([1]), M1().subarray(31)])],
    'M1 too long': [req(), C.frame(Buffer.alloc(75))], 'M1 too short': [req(), C.frame(Buffer.alloc(73))], 'a name as Host': [req({ host: 'evil.example' }), M1()], websocket: [req({ up: 'websocket' }), M1()], POST: [req({ m: 'POST' }), M1()], 'more in the address': [req({ p: `/hsw1?id=${ID}&x=1` }), M1()],
    'another page': [req({ p: '/w' }), M1()], 'over 1 KB of header': [req({ extra: `X-A: ${'a'.repeat(1000)}\r\n` }), M1()], 'nothing after the request': [req()] };
  for (const trusted of [true, false]) { lap.trusted = trusted; for (const [name, b] of Object.entries(cases)) { eq(await bare(lap.port, Buffer.concat(b), { wait: 4000 }), '', `${name}: closed without a byte`); } }
  lap.trusted = true;
  const x = lap.watch({ K2 }); await x.connect({ M3: Buffer.alloc(16) }); ok(await gone(x) && !lap.row().hsw, 'a wrong M3: closed, and the watch is not "here"');
  // no lockout: after all that (and 30 more wrong keys) the watch gets in at once, and the old lockout does not touch it either
  await Promise.all(Array.from({ length: 30 }, (_, i) => bare(lap.port, Buffer.concat([req(), M1(hex(50 + i))]), { from: `127.0.0.${2 + (i % 8)}` })));
  for (let i = 0; i < 11; i++) await bare(lap.port, `GET /cmd?id=${ID}&do=lock&nonce=0011223344556677&sig=${'0'.repeat(32)} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`);
  eq(await bare(lap.port, `GET /w?id=${ID} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`), '', 'the old road is locked for this address now');
  let w = lap.watch({ K2 }); ok(await w.connect() && await w.next('hi'), 'HYPERSPACE Watch still gets in');
  await sleep(2300); ok(w.open, 'and stays longer than a handshake may take'); await w.close();
  // at most 2 waiting per address, 4 in all
  const hold = (from) => { const s = net.connect({ port: lap.port, host: '127.0.0.1', localAddress: from }); s.on('error', () => {}); s.write(req()); s.over = new Promise((r) => s.on('close', () => r(true))); return s; };
  const h1 = [hold('127.0.0.2'), hold('127.0.0.2')]; await until(() => lap.link.hswCount().all === 2, 1000, 'two waiting');
  const h2 = hold('127.0.0.2'); ok(await Promise.race([h1[0].over, sleep(400)]), 'a third from one address: the oldest silent one goes, at once'); eq(lap.link.hswCount().all, 2); h1.push(h2);
  const h3 = [hold('127.0.0.3'), hold('127.0.0.3')]; await until(() => lap.link.hswCount().all === 4, 1000, 'four waiting'); w = lap.watch({ K2, from: '127.0.0.5' }); ok(await w.connect() && await w.next('hi'), 'all places taken by silent strangers: the real watch gets in without waiting'); await w.close();
  // four who played back an old, valid M1 (they can't go on from there): room after a second
  await Promise.all([...h1, ...h3].map((x) => x.destroy())); await sleep(50); const again = (from) => { const x = net.connect({ port: lap.port, host: '127.0.0.1', localAddress: from }); x.on('error', () => {}); x.resume(); x.write(Buffer.concat([req(), M1()])); x.over = new Promise((q) => x.on('close', () => q(true))); return x; };
  const h5 = ['127.0.0.2', '127.0.0.2', '127.0.0.3', '127.0.0.3'].map(again); await sleep(100); eq(lap.link.hswCount().all, 4); eq(await lap.watch({ K2, from: '127.0.0.5' }).connect(), false); await sleep(1000); w = lap.watch({ K2, from: '127.0.0.5' }); ok(await w.connect() && await w.next('hi'), 'then the real watch'); await w.close(); h1.length = h3.length = 0; h3.push(...h5);
  await Promise.all([...h1, ...h3].map((s) => s.over)); eq(lap.link.hswCount().all, 0, 'and all are gone after the time limit');
  // an untrusted network: the linked watch still gets in; the old road is as silent as ever
  lap.trusted = false; w = lap.watch({ K2 }); ok(await w.connect()); eq((await w.next('hi')).pages.length, LISTED); w.send({ t: 'sub', p: 'laptop', arg: '', off: 0 }); ok(!/studio|browser/.test((await w.next('page')).raw), 'untrusted: no program names');
  lap.stop(); ok(await gone(w, 300), 'closing HYPERSPACE closes the connection');
  // silence, and a watch that doesn't read
  let clock = Date.now(); const quiet = await laptop({ k2: K2, now: () => clock, link: { now: () => clock } }); w = quiet.watch({ K2 }); await w.connect(); await w.next('hi');
  clock += 149e3; await sleep(150); ok(w.open); w.send({ t: 'ping' }); await w.next('pong'); clock += 149e3; await sleep(150); ok(w.open, 'a ping keeps it'); clock += 2e3; ok(await gone(w), '150 s of silence ends it'); quiet.stop();
  // gone without a goodbye: no longer "here", and nothing is reported as sent, until it is heard again
  const lost = await laptop({ k2: K2, hsw: { gotMs: 100 }, now: () => clock, link: { now: () => clock } }); w = lost.watch({ K2, got: false }); await w.connect(); await w.next('hi'); await sleep(60); const row = () => { const r = lost.row(); return [r.hsw, r.found, r.quiet]; }, sent = () => lost.link.notify(ID, 'a', 'b').then(() => 'sent', (e) => e.code);
  clock += 24e3; eq([row(), await sent()], [[true, true, false], 'sent'], 'awake: a ping every 20 s'); clock += 2e3; const evs = lost.events.length; eq([row(), await sent()], [[true, false, true], 'quiet']); await rejects(lost.link.buzz(ID, 'double'), 'quiet'); await rejects(lost.link.find(ID), 'quiet'); await until(() => lost.events.length > evs, 1000, 'the page is told by itself');
  w.msgs.length = 0; w.send({ t: 'st', scr: 0 }); await until(() => lost.row().found, 1000, 'heard again'); eq(await sent(), 'sent'); ok(await w.next('alert', 2000, (x) => x.src === 'laptop')); eq(w.msgs.filter((m) => m.t === 'alert').length, 0, 'what was refused was not sent after all');
  clock += 64e3; eq([row()[1], await sent()], [true, 'sent'], 'screen off: a ping every 60 s'); clock += 2e3; eq([row()[1], await sent()], [false, 'quiet']); ok(/not sent/.test(L.why('quiet'))); await w.close(); lost.stop();
  const slow = await laptop({ k2: K2, hsw: { maxQueue: 20000 } }); w = slow.watch({ K2 }); await w.connect(); await w.next('hi'); w.sock.pause();
  for (let i = 0; i < 4000 && slow.link.hswCount().up; i++) { w.sock.write(Buffer.concat(Array.from({ length: 10 }, (_, j) => w.sealed(JSON.stringify({ t: 'sub', p: 'note', arg: 'n-104', off: j % 2 }))))); if (i % 20 === 19) await sleep(1); }
  await until(() => slow.link.hswCount().up === 0, 5000, 'a watch that stops reading is let go'); checks++; w.sock.destroy(); slow.stop();
}

// ---------- SECURE LINK ----------
async function secureChecks() {
  const lap = await laptop();
  let seen = '', say = true, w = lap.watch({ code: (c) => { seen = c; return say; } });
  await w.connect(); let hi = await w.next('hi');
  eq([hi.sec, hi.pages, hi.hint], [0, [], undefined], 'no key of its own yet'); eq([lap.row().sec, lap.row().secure], [false, false]);
  // nothing private before that: no pages, glance, live, alerts or acts
  const ran = lap.ran.length;
  w.send({ t: 'sub', p: 'todo', arg: '', off: 0 }); w.send({ t: 'act', rid: 1, p: 'sys', a: 'lock' }); w.send({ t: 'act', rid: 2, p: 'media', a: 'play' }); lap.numbers.play = { s: 1, x: 'New' }; w.send({ t: 'ping' }); ok(await w.next('pong')); await sleep(400);
  eq([w.msgs, lap.ran.length], [[], ran]); await rejects(lap.link.notify(ID, 'a', 'b'), 'no-key'); ok(!lap.link.secured().length, 'and no Wi-Fi handover');
  w.send({ t: 'pair2', e: hex(1) }); w.send({ t: 'pair4', ok: 1 }); await sleep(60); eq([w.msgs, lap.link.state().securing], [[], null], 'the watch can\'t start it');
  const code = () => until(() => lap.link.state().securing && lap.link.state().securing.code, 1500, 'the digits');
  // no from the laptop, no from the watch, a dropped connection, too late, odd answers: nothing is kept
  const none = (msg) => eq([lap.row().secure, lap.link.state().securing, JSON.stringify(lap.saves.at(-1) || '').includes('"k2new":"') && !!lap.saves.at(-1).watches[0].k2new], [false, null, false], msg);
  let p = lap.link.secure(ID); p.catch(() => {}); await rejects(lap.link.secure(ID), 'busy'); eq(await code(), await until(() => seen, 500, 'digits on the watch'), 'both screens show the same 6 digits'); ok(/^\d{6}$/.test(seen));
  lap.link.secureAnswer(false); await rejects(p, 'sec-cancelled'); none('CANCEL');
  say = false; p = lap.link.secure(ID); await rejects(p, 'sec-no'); none('No on the watch'); ok(w.open, 'and it can be tried again');
  say = new Promise(() => {}); p = lap.link.secure(ID); p.catch(() => {}); await code(); eq([lap.link.secureAnswer(true), lap.link.secureAnswer(true, '000000x')], [false, false], 'only a yes to the digits shown'); lap.link.secureAnswer(true, lap.link.state().securing?.code); await w.close(); await rejects(p, 'sec-gone'); none('dropped after our yes'); ok(!lap.link.secureAnswer(true, lap.link.state().securing?.code));
  // success: both yes, reconnect with the new key, and from then on the old one is refused
  say = true; w = lap.watch({ code: () => say }); await w.connect(); await w.next('hi'); p = lap.link.secure(ID); await code(); lap.link.secureAnswer(true, lap.link.state().securing?.code); eq(await p, { ok: true }); ok(await gone(w), 'both close');
  ok(w.pending && lap.saves.at(-1).watches[0].k2new === w.pending && !lap.saves.at(-1).watches[0].k2, 'kept as "not proved yet"');
  ok(await w.connect() && (await w.next('hi')).sec === 1 && w.K2 && w.usedKey === w.K2, 'connected with its own key');
  eq([lap.saves.at(-1).watches[0].k2, lap.saves.at(-1).watches[0].k2new], [w.K2, '']); eq(lap.link.secured(), [{ id: ID, k2: w.K2, here: true }]); ok(!JSON.stringify([lap.link.state(), lap.events]).includes(w.K2));
  eq(await lap.watch().connect(), false, 'the old key is refused now'); await rejects(lap.link.secure(ID), 'secured');
  // a restart keeps it
  const again = await laptop({ k2: w.K2 }); eq([await again.watch().connect(), await again.watch({ K2: w.K2 }).connect()], [false, true]); again.stop(); await w.close(); lap.stop();

  // the last moment, 1: the laptop has both yes and keeps the key, but its own yes never reaches the watch, which throws its half away
  const a = await laptop(); w = a.watch(); await w.connect(); await w.next('hi'); p = a.link.secure(ID); await until(() => a.link.state().securing?.code && w.pair?.mine, 1000, 'the watch said yes'); await sleep(50); w.sock.pause(); w.sock.removeAllListeners('data'); a.link.secureAnswer(true, a.link.state().securing?.code); await p; await w.close(); eq(w.pending, '');
  ok(a.saves.at(-1).watches[0].k2new); ok(await w.connect() && (await w.next('hi')).sec === 0, 'the watch still gets in with the old key');
  p = a.link.secure(ID); await until(() => a.link.state().securing?.code, 1000, 'again'); a.link.secureAnswer(true, a.link.state().securing?.code); await p; await gone(w); ok(await w.connect() && (await w.next('hi')).sec === 1, 'and can make a new one'); await w.close(); a.stop();
  // the last moment, 2: the watch has both yes and keeps the key, but its yes never reaches the laptop, which throws its half away
  const b = await laptop(); w = b.watch(); await w.connect(); await w.next('hi'); const send = w.send; w.send = (m) => { if (m.t === 'pair4') return true; return send(m); };
  p = b.link.secure(ID); p.catch(() => {}); await until(() => b.link.state().securing?.code, 1000, 'digits'); b.link.secureAnswer(true, b.link.state().securing?.code); await rejects(p, 'sec-gone'); ok(w.pending && !b.row().secure); w.send = send;
  ok(await w.connect() && w.usedKey === K && (await w.next('hi')).sec === 0, 'its new key is refused once, the old one still works'); await w.close(); b.stop();
  // too late
  let clock = Date.now(); const l = await laptop({ now: () => clock, link: { now: () => clock } }); w = l.watch({ code: () => new Promise(() => {}) }); await w.connect(); await w.next('hi'); p = l.link.secure(ID); p.catch(() => {}); await until(() => l.link.state().securing?.code, 1000, 'digits'); clock += 91e3; await rejects(p, 'sec-late'); ok(!l.row().secure);
  // odd answers
  for (const m of [{ t: 'pair2', e: 'zz' }, { t: 'pair2', e: '0'.repeat(64) }]) { const x = l.watch(); const real = x.send; await x.connect(); await x.next('hi'); x.send = () => {}; p = l.link.secure(ID); p.catch(() => {}); x.send = real; await x.next('pair1'); x.send(m); await rejects(p, 'sec-odd', JSON.stringify(m)); x.sock.destroy(); await sleep(20); }
  { const x = l.watch({ code: () => new Promise(() => {}) }), real = x.send; await x.connect(); await x.next('hi'); x.send = (q) => { if (q.t === 'pair2') real({ t: 'pair4', ok: 1 }); return real(q); };
    p = l.link.secure(ID); p.catch(() => {}); await until(() => l.link.state().securing?.code, 1000, 'digits'); l.link.secureAnswer(true, l.link.state().securing?.code); await sleep(50); ok(l.link.state().securing && !l.row().secure, 'a yes from before the digits never counts'); x.sock.destroy(); await rejects(p, 'sec-gone'); }
  l.stop();

  // the same watch logs in again in the middle of it: that attempt is over at once, its digits are gone, a late yes keeps nothing
  const d = await laptop(); w = d.watch({ code: () => new Promise(() => {}) }); await w.connect(); await w.next('hi'); p = d.link.secure(ID); p.catch(() => {}); await until(() => d.link.state().securing?.code, 1000, 'digits'); const oldCode = d.link.state().securing.code;
  let w9 = d.watch(); await w9.connect(); await w9.next('hi'); await rejects(p, 'sec-gone'); eq([d.link.state().securing, d.link.secureAnswer(true, oldCode)], [null, false], 'a newer login ends it'); ok(!d.saves.at(-1) || !d.saves.at(-1).watches[0].k2new);
  p = d.link.secure(ID); await until(() => d.link.state().securing?.code, 1000, 'digits again'); d.link.secureAnswer(true, d.link.state().securing.code); eq(await p, { ok: true }, 'and it can be started again straight away'); await gone(w9); d.stop();
  // the same, and then nobody is left: nothing lingers
  const d2 = await laptop(); w = d2.watch({ code: () => new Promise(() => {}) }); await w.connect(); await w.next('hi'); p = d2.link.secure(ID); p.catch(() => {}); await until(() => d2.link.state().securing?.code, 1000, 'digits'); w9 = d2.watch(); await w9.connect(); await w9.next('hi'); await w9.close(); await until(() => d2.link.hswCount().all === 0, 1000, 'nobody'); eq(d2.link.state().securing, null, 'nothing lingers'); await rejects(p, 'sec-gone'); d2.stop();

  // somebody in the middle who recorded K: two connections, two keys, so the digits differ and nobody presses CODES MATCH
  const mid = await laptop(), codes = {};
  const evil = createWatch({ port: mid.port, id: ID, K, code: (c) => { codes.evilToLaptop = c; return true; } }); await evil.connect(); await evil.next('hi');
  const fake = await laptop(), real = fake.watch({ code: (c) => { codes.watch = c; return new Promise(() => {}); } }); await real.connect(); await real.next('hi');
  const p1 = mid.link.secure(ID), p2 = fake.link.secure(ID); p1.catch(() => {}); p2.catch(() => {});
  await until(() => codes.watch && mid.link.state().securing?.code, 1500, 'digits'); ok(codes.watch !== mid.link.state().securing.code, 'the watch and the laptop show different digits');
  mid.link.secureAnswer(false); await rejects(p1, 'sec-cancelled'); ok(!mid.row().secure && !mid.saves.some((s) => s.watches[0].k2new), 'CANCEL: nothing kept'); mid.stop(); fake.stop();
  // and a middle that swaps the laptop's key after promising another: the watch notices
  const cheat = createWatch({ port: 1, id: ID, K }); const sent = []; { const e = C.pair(), other = C.pair(), srv = net.createServer((s) => { let st = 0, buf = Buffer.alloc(0), ks, n = 0, r = 0; const e1 = C.pair(), KB = Buffer.from(K, 'hex'); s.on('error', () => {}); s.on('data', (d) => { buf = Buffer.concat([buf, d]);
    if (!st) { const i = buf.indexOf('\r\n\r\n'); if (i < 0 || buf.length < i + 80) return; const M1 = Buffer.from(buf.subarray(i + 6, i + 80)); buf = buf.subarray(i + 80); const M2 = C.m2(KB, M1, e1.pub, crypto.randomBytes(16)); ks = C.keys(KB, C.dh(e1.priv, M1.subarray(10, 42)), M1, M2); s.write(Buffer.concat([Buffer.from('HTTP/1.1 101 x\r\n\r\n'), C.frame(M2)])); st = 1; }
    while (buf.length >= 2 && buf.length >= 2 + buf.readUInt16LE(0)) { const f = buf.subarray(2, 2 + buf.readUInt16LE(0)); buf = buf.subarray(2 + f.length); if (st === 1) { st = 2; s.write(C.seal(ks.LW, n++, JSON.stringify({ t: 'pair1', c: C.sha(e.pub).toString('hex') }))); continue; } const m = JSON.parse(C.open(ks.WL, r++, f)); sent.push(m); if (m.t === 'pair2') s.write(C.seal(ks.LW, n++, JSON.stringify({ t: 'pair3', e: other.pub.toString('hex') }))); } }); });
    await new Promise((q) => srv.listen(0, '127.0.0.1', q)); const c2 = createWatch({ port: srv.address().port, id: ID, K }); await c2.connect(); await until(() => c2.cheated, 1000, 'the watch notices'); await until(() => sent.some((m) => m.t === 'pair4'), 500, 'its no'); eq([sent.at(-1).ok, c2.code, cheat.code], [0, '', ''], 'a broken promise: no digits, no key'); await c2.close(); srv.close(); }
}

// ---------- the hotspot, the older watch, the store, the handover ----------
async function restChecks() {
  const v4 = (address, netmask = '255.255.255.0') => [{ address, netmask, family: 'IPv4', internal: false }];
  const nics = { 'Wi-Fi': v4('192.168.1.20'), 'Local Area Connection* 2': v4('192.168.137.1'), 'vEthernet (WSL)': v4('172.28.0.1') }, hot = L.hotspotAdapter(nics);
  eq(Object.keys(hot), ['Local Area Connection* 2']); eq(L.broadcastTargets(hot, { limited: false }), ['192.168.137.255']); ok(L.localWatchAddr('192.168.137.40', hot) && !L.localWatchAddr('192.168.1.40', hot) && !L.localWatchAddr('192.168.137.1', hot));
  for (const n of [{ 'Ethernet 2': v4('192.168.137.1') }, { 'Local Area Connection* 2': v4('192.168.5.1') }, { 'Local Area Connection* 2': v4('192.168.137.1', '255.255.0.0') }, {}, null]) eq(L.hotspotAdapter(n), {});
  ok(!L.linkAdapters(nics, 'home').ifaces['Local Area Connection* 2'], 'the old rules still see only the Wi-Fi adapter');
  ok(L.linkAdapters(nics, 'wired network').ifaces['Local Area Connection* 2'] && !L.homeAdapters(nics, 'wired network').ifaces['Local Area Connection* 2'] && L.homeAdapters(nics, 'wired network').ifaces['Wi-Fi'], 'nor does it count as home on a wired network');
  ok(!L.localWatchAddr('192.168.137.40', L.homeAdapters({ 'Local Area Connection* 2': v4('192.168.137.1') }, 'x').ifaces) && /const nets = \(\) => L\.homeAdapters\(/.test(fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8')));
  // on the hotspot (127.0.0.5 plays an address there): beacons without a name, hello answered for the linked watch only, no linking, no /w for strangers
  const rx = dgram.createSocket('udp4'), heard = []; rx.on('message', (m) => heard.push(m.toString())); await new Promise((r) => rx.bind(0, '127.0.0.1', r));
  const lap = await laptop({ k2: K2, link: { addrOk: (ip) => ip === '127.0.0.1', hotOk: (ip) => ip === '127.0.0.5', hotTargets: () => ['127.0.0.1'], beaconPort: rx.address().port, beaconEvery: 100 } });
  await until(() => heard.length, 1000, 'a beacon on the hotspot'); eq(heard[0], `DIYWATCH 2 ${lap.port} - a1b2c3d4`);
  const w = lap.watch({ K2, from: '127.0.0.5' }); ok(await w.connect() && await w.next('hi'), 'a linked HYPERSPACE Watch gets in on the hotspot'); w.send({ t: 'sub', p: 'laptop', arg: '', off: 0 }); ok(!/studio/.test((await w.next('page')).raw)); await w.close();
  eq(await lap.watch({ K2, from: '127.0.0.6' }).connect(), false, 'any other address: no');
  eq(await bare(lap.port, `GET /w?id=zzzzzz HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`, { from: '127.0.0.5' }), '', 'unsigned questions there get nothing');
  const tx = dgram.createSocket('udp4'); await new Promise((r) => tx.bind(0, '127.0.0.5', r)); const hello = (id, to) => new Promise((r) => tx.send(L.hello('x', id, to), lap.link.ports().hello, '127.0.0.1', r));
  await hello('newone', ''); await hello(ID, 'a1b2c3d4'); await sleep(100); eq(lap.link.state().watches.length, 1, 'no "found" watch is made from there');
  // the same away from home, where it is really used: nothing is trusted
  lap.trusted = false; const near = dgram.createSocket('udp4'), direct = []; near.on('message', (m) => direct.push(m.toString())); await new Promise((r) => near.bind(rx.address().port, '127.0.0.5', r)); heard.length = 0;
  await until(() => heard.length, 1000, 'still a beacon'); ok(heard.every((h) => h === `DIYWATCH 2 ${lap.port} - a1b2c3d4`));
  await hello('newone', ''); await hello('newone', 'a1b2c3d4'); await hello(ID, 'ffffffff'); await sleep(120); eq(direct, [], 'strangers get no reply there'); await hello(ID, 'a1b2c3d4'); await until(() => direct.length, 1000, 'the linked watch gets one'); eq(direct, [`DIYWATCH 2 ${lap.port} - a1b2c3d4`]);
  const w5 = lap.watch({ K2, from: '127.0.0.5' }); ok(await w5.connect() && (await w5.next('hi')).pages.length === LISTED, 'and logs in'); w5.send({ t: 'sub', p: 'ops', arg: '', off: 0 }); ok(!/studio|browser/.test((await w5.next('page')).raw), 'no program names'); await w5.close();
  const w6 = lap.watch({ from: '127.0.0.5' }); eq(await w6.connect(), false, 'the old key gets nothing there'); near.close(); tx.close(); lap.stop(); rx.close();
  // without hsw (or for an ordinary request) the port behaves as before
  const old = await laptop({ link: { hsw: null } }); ok(/^HTTP\/1\.1 404/.test(await bare(old.port, `GET /hsw1?id=${ID} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`)) && !old.link.hswCount()); await old.link.start; old.stop();
  // the store: all three keys encrypted or not at all, in the same way as K
  const { makeStore, laptopSide } = require('./main.js'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-hsw-')), file = path.join(dir, 'watch.json'); let can = true;
  const safe = () => ({ isEncryptionAvailable: () => can, encryptString: (t) => Buffer.from([...t].reverse().join('')), decryptString: (b) => [...b.toString()].reverse().join('') });
  const row = { laptopId: 'a1b2c3d4', watches: [{ id: ID, name: 'w', ip: '', seen: 1, fw: '', key: K, k2: K2, k2new: hex(64) }] }, disk = () => fs.readFileSync(file, 'utf8');
  makeStore(file, safe).save(row); ok(![K, K2, hex(64)].some((k) => disk().includes(k)) && (disk().match(/"enc"/g) || []).length === 3); const back = makeStore(file, safe).load().watches[0]; eq([back.key, back.k2, back.k2new], [K, K2, hex(64)]);
  can = false; makeStore(file, safe).save(row); ok(!/enc|k2/.test(disk())); fs.writeFileSync(file, JSON.stringify({ laptopId: 'a1b2c3d4', watches: [{ id: ID, k2: K2, k2new: { hex: K2 } }] })); can = true; eq([makeStore(file, safe).load().watches[0].k2, makeStore(file, safe).load().watches[0].k2new], ['', '']);
  // the switches: both off by default, only a real "true" switches one on, no other name
  const app = { isPackaged: true, whenReady: () => Promise.resolve(), once: () => {}, getVersion: () => '9.9.9' }, config = {}; let saved = 0;
  const T = { http: 0, hello: 0, beacon: 1, watch: 1, trust: 1, ran: [], link: { httpPort: 0 } }, api = require('./main.js').register({ dataDir: dir, app, config, saveConfig: () => saved++, shared: {}, broadcast: () => {}, snapshot: false, watchTest: T });
  eq((await api.watchState()).switches, { pages: false, wifi: false, test: true, control: false, mouse: true }); await api.watchSwitch('pages', 'yes'); eq(config.watch, { pages: false }); await api.watchSwitch('wifi', true); eq([(await api.watchState()).switches, saved], [{ pages: false, wifi: true, test: true, control: false, mouse: true }, 2]); eq((await api.watchSwitch('nope', true)).ok, false); eq((await api.watchState()).handover, 'Needs a watch with a SECURE LINK first.', 'no secure watch: not even a scan');
  // the laptop's numbers and music buttons (stand-ins for HyperCore)
  const calls = [], side = laptopSide({ shared: { coreCall: async (c, a) => { calls.push([c, a]); return c === 'media.get' ? { available: true, title: 'S', artist: 'A', status: 'paused' } : c === 'audio.getVolume' ? { level: 0.4, muted: false } : true; } }, getPerf: () => ({ cpu: 12.6, gpu: 3, net: { rx: 2048, tx: 1024 }, temps: { cpu: 55, gpu: 0 }, battery: null }) }, { trusted: () => true });
  side.numbers(); await until(() => side.live.song && side.live.vol >= 0, 1000, 'readings'); const n = side.numbers();
  eq([n.cpu, n.gpu, n.ct, n.gt, n.bat, n.rx, n.play], [13, 3, 55, undefined, undefined, 2, { s: 0, x: 'S', y: 'A', vol: 40 }], 'what isn\'t known is left out'); ok(!calls.some(([c]) => /win|lastApp/.test(c)), 'no window title is read for this');
  calls.length = 0; await side.media('vol', 30); eq(calls[0], ['audio.volume', { level: 0.3, muted: false }]); for (const [a, v] of [['vol', 101], ['vol', '5'], ['vol', NaN], ['seek', 5], ['eject']]) { let e; try { await side.media(a, v); } catch (x) { e = x; } ok(e && e.plain, `${a} ${v}`); }
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---------- a watch with its own key: what the old key still opens (link.js oldOk) ----------
async function oldRoadChecks() {
  const more = { k2: K2, link: { addrOk: (ip) => ip === '127.0.0.1', hotOk: (ip) => ip === '127.0.0.5', watchPort: 9 } };
  const lap = await laptop(more); let n = 0;
  const kv = (t) => Object.fromEntries((t || '').split('\r\n\r\n').slice(1).join('').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const get = (path0, from) => bare(lap.port, `GET ${path0} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`, { from });
  const ask = (last, from) => { const c = (++n).toString(16).padStart(16, '0'); return get(`/w?id=${ID}&n=w&fw=1.2.0&wb=50&wc=0&wr=-50&wu=5&c=${c}&last=${last}&sig=${L.sign(K, L.msgW(ID, '5', c, last))}`, from); };
  const cmd = (nonce, from) => get(`/cmd?id=${ID}&do=lock&nonce=${nonce}&sig=${L.sign(K, L.msgCmd('lock', nonce))}`, from);
  const fresh = async () => { const a = kv(await ask('')); return kv(await ask(a.nonce)); };
  // at home, switch on (how it starts): the old software works as before
  eq(lap.row().old, true, 'on to begin with'); let v = await fresh(); ok(v.paired === '1' && v.cpu === '5' && lap.row().found); ok(/200 OK/.test(await cmd(v.nonce))); await sleep(20); eq(lap.ran, ['lock']);
  v = await fresh();
  // the hotspot, and any network that isn't trusted: not a byte, although the signature is good, and nothing runs or moves
  eq([await ask(v.nonce, '127.0.0.5'), await cmd(v.nonce, '127.0.0.5')], ['', ''], 'hotspot: nothing'); lap.trusted = false; eq([await ask(v.nonce), await cmd(v.nonce)], ['', ''], 'untrusted: nothing');
  ok(!lap.row().found, 'and no unsealed call to it either'); await rejects(lap.link.notify(ID, 'a', 'b'), 'nowhere'); lap.trusted = true; eq([lap.ran.length, lap.row().ip], [1, '127.0.0.1']);
  // a session on hsw/1: a message goes sealed, and what has no sealed form is refused, never sent the old way
  await fresh(); const w = lap.watch({ K2 }); await w.connect(); await w.next('hi'); await fresh();
  await lap.link.notify(ID, 'x', 'y'); ok(await w.next('alert', 1000, (a) => a.src === 'laptop')); for (const f of ['wake', 'setTime', 'status', 'screen']) await rejects(lap.link[f](ID), 'not-yet', f); await w.close();
  // switch off: the same silence at home, no unsealed message, and the new software doesn't notice
  await fresh(); lap.link.setOld(ID, false); eq([lap.row().old, lap.row().found, lap.saves.at(-1).watches[0].old], [false, false, false]); eq([await ask(''), await cmd('0011223344556677')], ['', ''], 'off: nothing'); await rejects(lap.link.notify(ID, 'a', 'b'), 'nowhere');
  const w2 = lap.watch({ K2 }); ok(await w2.connect() && await w2.next('hi')); w2.send({ t: 'act', rid: 1, p: 'sys', a: 'lock' }); eq((await w2.next('res')).ok, 1); await w2.close();   lap.link.setOld(ID, true); for (let q = 0; q < 12; q++) { lap.link.setOld(ID, false); await ask(''); } lap.link.setOld(ID, true); eq((await fresh()).paired, '1', 'on again, and 12 refused good signatures did not count towards the lockout'); lap.stop();
  // a watch without a key of its own is untouched by all this: also on an untrusted network it gets its (short) answer
  const plainLap = await laptop({ link: more.link }); plainLap.trusted = false; const c = 'abcdefabcdefabcd'; ok(/paired=1/.test(await bare(plainLap.port, `GET /w?id=${ID}&wu=5&c=${c}&last=&sig=${L.sign(K, L.msgW(ID, '5', c, ''))} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n`))); plainLap.stop();
}

// ---------- receipts: SENT only when the watch confirmed it ----------
async function mailChecks() {
  let clock = Date.now(); const now = () => clock, mk = (hsw = {}) => laptop({ k2: K2, now, hsw: { gotMs: 700, gotAgainMs: 1000, lookEvery: 1e9, ...hsw }, link: { now } });
  const lap = await mk(), post = (x = 'Dinner') => lap.link.notify(ID, x, 'b').then((r) => r.got, (e) => e.code), mailOf = (l = lap) => l.row().mail, alerts = (w) => w.msgs.filter((m) => m.t === 'alert' && m.src === 'laptop').map((m) => m.x);
  const come = async (o = {}, l = lap) => { const w = l.watch({ K2, ...o }); await w.connect(); await w.next('hi'); await sleep(40); return w; };
  // it confirms: SENT. An unknown id, a repeated or an odd one changes nothing
  let w = await come(); eq([await post(), mailOf()], ['got', undefined]); const id0 = w.msgs.find((m) => m.t === 'alert').id; for (const id of [id0, 'nope', '', 7, null, {}, 'x'.repeat(5000)]) w.send({ t: 'got', id }); w.send({ t: 'ping' }); ok(await w.next('pong')); eq([mailOf(), w.open], [undefined, true]); await w.close();
  // it is known to confirm, but this time nothing comes back: not SENT, and it waits
  w = await come({ got: 'mute' }); eq(await post('One'), 'wait'); eq(mailOf(), { wait: 1, lost: null }); w.send({ t: 'ping' }); await w.next('pong'); clock += 5e3; w.send({ t: 'ping' }); await w.next('pong'); eq(mailOf().wait, 1, 'it says it confirms: strict, whatever else it sends');
  const oneId = w.msgs.find((m) => m.t === 'alert').id; await w.close(); eq(mailOf(), { wait: 1, lost: null }, 'also while it is away');
  // the next connection: once more, same id, after the laptop's hi; confirmed = done, and not a third time
  w = lap.watch({ K2 }); await w.connect(); const a1 = await w.next('alert', 1000, (m) => m.src === 'laptop'); eq([a1.id, a1.x], [oneId, 'One']); await until(() => !mailOf(), 1000, 'confirmed'); await w.close(); w = await come(); eq(alerts(w), []); await w.close();
  // no receipt the second time either: given up and said so; a receipt for something newer clears that line
  w = await come({ got: 'mute' }); const cut0 = post('Two'); await sleep(30); await w.close(); eq(await cut0, 'wait', 'the connection breaks: known at once'); w = await come({ got: 'mute' }); eq(alerts(w), ['Two']); await w.close(); eq(mailOf(), { wait: 0, lost: { n: 1, x: 'Two' } }); w = await come(); eq(alerts(w), [], 'never a third time'); eq(await post(), 'got'); eq(mailOf(), undefined); await w.close();
  // the second one was sent on a connection that stays: given up after a while too
  w = await come({ got: 'mute' }); await post('Three'); await w.close(); w = await come({ got: 'mute' }); clock += 1100; await until(() => mailOf()?.lost, 1000, 'given up'); eq(mailOf().lost.x, 'Three'); await w.close();
  // nobody comes back within 10 minutes: given up by itself, with no watch there; later is too late
  w = await come(); await post(); await w.close(); w = await come({ got: 'mute' }); await post('Four'); await w.close(); clock += 9.9 * 60e3; await sleep(120); eq(mailOf().wait, 1); clock += 7e3; await until(() => mailOf()?.lost, 1000, 'given up while it is away'); eq(mailOf(), { wait: 0, lost: { n: 1, x: 'Four' } }); w = await come(); eq(alerts(w), []);
  // the list is bounded: 20, the oldest goes
  await w.close(); w = await come({ got: 'mute' }); const many = Array.from({ length: 25 }, (_, i) => post(`m${i}`)); await Promise.all(many); eq(mailOf().wait, 20); eq(mailOf().lost.n >= 5, true); await w.close(); w = await come(); eq(alerts(w), Array.from({ length: 20 }, (_, i) => `m${i + 5}`), 'in their order');
  // nothing of it on disk, and FORGET empties it
  await w.close(); w = await come({ got: 'mute' }); const f = post('Private'); await sleep(30); eq(mailOf(), undefined, 'not yet anything to say'); ok(!JSON.stringify(lap.saves).includes('Private') && !JSON.stringify(lap.saves).includes('Four')); await lap.link.forget(ID); eq([await f, mailOf()], ['silent', undefined]); lap.stop();

  // automatic alerts go the same way: the watch walks off without a word, a thread starts waiting, and it hears of it when it is back
  const auto = await mk({ lookEvery: 100 }); clock += 1; w = await come({}, auto); const spin = setInterval(() => { clock += 100; }, 20); auto.s.threads[1].status = 'waiting'; ok(await w.next('alert', 2000, (m) => m.src === 'claude'));
  w.sock.pause(); await sleep(30); auto.s.threads[1].status = 'done'; await until(() => auto.row().mail, 3000, 'one without a receipt'); clearInterval(spin); clock += 60e3; ok(auto.row().quiet); const w2 = auto.watch({ K2 }); await w2.connect(); const again = await w2.next('alert', 2000, (m) => m.src === 'claude'); eq(again.x, 'Claude is finished', 'not lost'); await until(() => !auto.row().mail, 1000, 'confirmed');
  // a message typed on the laptop and given up: a receipt for an automatic alert doesn't take that line away
  await w2.close(); let w4 = await come({ got: 'mute' }, auto); await auto.link.notify(ID, 'Gone', 'x'); await w4.close();
  // (while it waits and no watch is here nothing of the laptop is read)
  let reads = 0; const parts = auto.pages.parts, look = auto.pages.look; auto.pages.parts = () => { reads++; return parts(); }; auto.pages.look = (p) => { reads++; return look(p); }; clock += 60e3; await sleep(250); eq([auto.row().mail.wait, reads], [1, 0]);
  w4 = await come({ got: 'mute' }, auto); ok(reads > 0, 'and with a watch it is'); await w4.close(); eq(auto.row().mail.lost.x, 'Gone'); w4 = await come({}, auto); const n0 = auto.row().mail.lost.n; const spin3 = setInterval(() => { clock += 100; }, 20); auto.s.threads[1].status = 'waiting'; ok(await w4.next('alert', 2000, (m) => m.src === 'claude')); await sleep(60); clearInterval(spin3); eq(auto.row().mail, { wait: 0, lost: { n: n0, x: 'Gone' } });
  await auto.link.notify(ID, 'Newer', 'x'); eq(auto.row().mail, undefined, 'a newer one from the laptop does'); auto.s.threads[1].status = 'done'; await w4.close(); w.sock.destroy();
  // switched off in between: what the pages said doesn't go out any more, the message typed on the laptop does
  let w3 = await come({ got: 'mute' }, auto); const typed = auto.link.notify(ID, 'Typed', 'x'); const spin2 = setInterval(() => { clock += 100; }, 20); auto.s.threads[1].status = 'waiting'; await w3.next('alert', 2000, (m) => m.src === 'claude'); clearInterval(spin2); await typed; await w3.close(); auto.pagesOn = false; auto.link.switched(); w3 = await come({}, auto); eq(w3.msgs.filter((m) => m.t === 'alert').map((m) => m.x), ['Typed']); await w3.close(); auto.stop();

  // a buzz and a find are now or never: said to be not confirmed, never sent again, no line that something waits or was lost
  const nn = await mk(), call = (f, ...x) => nn.link[f](ID, ...x).then((r) => r.got, (e) => e.code); w = await come({}, nn); eq([await call('buzz', 'double'), await call('find')], ['got', 'got']); await w.close();
  w = await come({ got: 'mute' }, nn); eq(await Promise.all([call('buzz', 'double'), call('find')]), ['no', 'no']); eq(nn.row().mail, undefined); await w.close(); w = await come({ got: 'mute' }, nn); eq([alerts(w), nn.row().mail], [[], undefined], 'not repeated');
  const cut1 = call('buzz', 'double'); await sleep(30); await w.close(); eq(await cut1, 'no', 'the connection breaks'); w = await come({}, nn); eq([alerts(w), nn.row().mail], [[], undefined]); await w.close();
  // a late receipt: the page hears which one it was (NO ANSWER YET becomes SENT), a message and a buzz alike; not after 15 s for a buzz
  w = await come({ got: 'mute' }, nn); const r1 = await nn.link.notify(ID, 'Slow', 'x'), r2 = await nn.link.buzz(ID, 'double'), r3 = await nn.link.buzz(ID, 'double'); eq([r1.got, r2.got, r3.got, nn.row().late], ['wait', 'no', 'no', undefined]);
  for (const r of [r1, r2]) w.send({ t: 'got', id: r.id }); await until(() => (nn.row().late || []).length === 2, 1000, 'late receipts'); eq([nn.row().late, nn.row().mail], [[r1.id, r2.id], undefined]);
  clock += 1100; await sleep(150); w.send({ t: 'got', id: r3.id }); w.send({ t: 'ping' }); await w.next('pong'); eq(nn.row().late.length, 2, 'too late'); await w.close(); w = await come({}, nn); eq(alerts(w), [], 'and the message is not repeated'); await nn.link.forget(ID); eq(nn.row()?.late, undefined); nn.stop();

  // software from before receipts (no "got":1 in its hi): exactly as it was, at once and with nothing remembered, whatever it sends
  const old = await mk(), po = (x) => old.link.notify(ID, x, 'b').then((r) => r.got, (e) => e.code);
  for (const hi of [{}, { got: 0 }, { got: true }, { got: '1' }]) { w = await come({ got: false, hi }, old); const t0 = Date.now(); eq([await po('A'), (await old.link.buzz(ID, 'double')).got, (await old.link.find(ID)).got], ['sent', 'sent', 'sent']); ok(Date.now() - t0 < 600, 'no waiting'); for (const m of w.msgs.filter((x) => x.t === 'alert')) w.send({ t: 'got', id: m.id }); clock += 5e3; w.send({ t: 'ping' }); await w.next('pong'); eq([old.row().mail, old.row().late], [undefined, undefined]); await w.close(); }
  w = await come({ got: false }, old); eq([alerts(w), mailOf(old)], [[], undefined], 'nothing is repeated to it'); await w.close();
  // a message that waits, and the watch comes back with older software: given up, not sent without a receipt
  w = await come({ got: 'mute' }, old); eq(await po('C'), 'wait'); await w.close(); w = await come({ got: false }, old); eq([alerts(w), mailOf(old)], [[], { wait: 0, lost: { n: 1, x: 'C' } }]); await w.close();
  old.stop(); eq(old.link.hswCount().all, 0);
}

// ---------- slow pages: read ahead, and the last copy first ----------
async function slowChecks() {
  // a laptop whose THREADS take 900 ms each time and whose program list (LAPTOP) takes 600 ms
  let running = 0, most = 0, calm = false; const asked = [];
  const slowLap = async (hsw) => { const lap = await laptop({ k2: K2, hsw: { warmAfter: 100, tick: 30, lookEvery: 1e6, calm: () => calm, ...hsw } });
    for (const [n, ms] of [['phoneThreads', 900], ['phoneOps', 600]]) { const real = lap.s.phone[n]; lap.s.phone[n] = async (...a) => { asked.push(n); most = Math.max(most, ++running); await sleep(ms); running--; return real(...a); }; } return lap; };
  const time = async (w, p) => { const t = Date.now(); w.send({ t: 'sub', p, arg: '', off: 0 }); const m = await w.next('page', 5000, (x) => x.id === p); return [Date.now() - t, m]; };
  // before: nothing read ahead (this is also what happens on battery)
  let lap = await slowLap(), w = lap.watch({ K2 }); await w.connect(); await w.next('hi'); await w.next('glance', 3000); asked.length = 0; await sleep(500); eq(asked, [], 'on battery nothing is read ahead');
  const cold = (await time(w, 'laptop'))[0]; ok(cold > 500); await w.close(); lap.stop();
  // after: plugged in, a while after connecting
  calm = true; lap = await slowLap(); w = lap.watch({ K2 }); await w.connect(); await w.next('hi'); await w.next('glance', 3000); most = 0; w.msgs.length = 0; await sleep(2300);
  ok(!w.msgs.some((m) => m.t === 'page'), 'nothing is sent for it'); eq(most, 1, 'one at a time');
  const [warmL, a] = await time(w, 'laptop'), [warmT] = await time(w, 'threads'); ok(warmL < 450 && warmT < 450, `the copy comes first (${warmL} and ${warmT} ms, was ${cold})`);
  lap.s.threads[0].title = 'Renamed'; await time(w, 'todo'); const [, first] = await time(w, 'threads'), second = await w.next('page', 3000); ok(!/Renamed/.test(first.raw) && /Renamed/.test(second.raw) && second.id === 'threads', 'then the real one, when it is different');
  // the copy is kept apart for a network that isn't trusted, and thrown away with the switch
  ok(/studio/.test(a.raw)); lap.trusted = false; ok(!/studio/.test((await time(w, 'laptop'))[1].raw), 'no program names from a copy made at home'); lap.trusted = true;
  ok(lap.pages.last('threads', '', 0, { trusted: true })); lap.pagesOn = false; lap.link.switched(); await sleep(1000); eq(lap.pages.last('threads', '', 0, { trusted: true }), null, 'switched off: no copies, also not from a call that was still running');
  await lap.pages.build('notes'); await lap.pages.build('todo'); eq([lap.pages.last('notes'), lap.pages.last('todo')], [null, null], 'notes are never kept'); await w.close(); lap.stop();
  console.log(`  slow stand-in: LAPTOP ${cold} ms cold, ${warmL} ms read ahead; THREADS ${warmT} ms read ahead`);
}

// ---------- handing over the Wi-Fi (provision.js), with a stand-in for core.call('hsw.ble') ----------
async function bleChecks() {
  let t = 1e6, on = false, net0 = null, list = [], answer = { ok: false, why: 'no-watch' }; const asks = [], logs = [], lines = new Set();
  const mk = () => P.create({ enabled: () => on, watches: () => list, network: () => net0, now: () => t, log: (m) => logs.push(m), changed: () => {}, ask: async (a) => { asks.push(a); if (answer instanceof Error) throw answer; return typeof answer === 'function' ? answer() : answer; } });
  let p = mk(); const step = async (ms = 1000) => { t += ms; await p.tick(); lines.add(p.status()); return asks.length; };
  // nothing at all unless: switched on, a proved key, not here, a trusted Wi-Fi
  const mine = { id: ID, k2: K2, here: false }; list = [mine]; net0 = 'Home Net'; eq([await step(), p.status()], [0, '']); on = true; list = []; eq([await step(), p.status()], [0, 'Needs a watch with a SECURE LINK first.']);
  list = [{ ...mine, here: true }]; eq(await step(), 0); ok(/connected/.test(p.status())); list = [mine]; net0 = null; eq(await step(20e3), 0); ok(/trusted Wi-Fi/.test(p.status()));
  net0 = 'Home Net'; eq(await step(), 1); eq(asks[0], { id: ID, k2: K2, ssid: 'Home Net', trusted: true }, 'exactly the call from the guide');
  // calm timing: how many tries in the first 5 minutes and in a later hour when nobody asks
  const during = async (ms) => { const a = asks.length; for (let x = 0; x < ms; x += 1000) await step(); return asks.length - a; };
  eq(await step(29e3), 1, 'not before its time'); eq(await step(), 2); const early = await during(300e3); await during(300e3); const hour = await during(3600e3); ok(early >= 6 && early <= 10 && hour >= 28 && hour <= 31, `${early} tries, then ${hour} an hour`);
  // every answer of the table: when the next try comes (null = not until something changes)
  const next = async (why) => { answer = why === 'ok' ? { ok: true } : { ok: false, why, m: 'x', detail: 'y' }; on = false; await step(); on = true; const a = asks.length; await step(); eq(asks.length, a + 1, why); for (let x = 1; x <= 900; x++) if (await step() > a + 1) return x; return null; };
  for (const [why, sec] of Object.entries({ ok: 60, 'no-watch': 30, 'other-watch': 30, lost: 15, 'no-answer': 30, refused: 30, busy: 20, 'bluetooth-off': 300, 'no-bluetooth': 300, 'no-wifi': 300, 'other-network': 300, failed: 300, 'something new': 300, toString: 300, open: null, enterprise: null, unsupported: null, 'own-hotspot': null, 'no-password': null, 'needs-admin': null, 'not-trusted': null, 'bad-args': null })) eq(await next(why), sec, `after "${why}"`);
  // refused twice: stop; another network or a new key starts again
  answer = { ok: false, why: 'refused' }; on = false; await step(); on = true; let a = asks.length; await during(1200e3); eq(asks.length - a, 2, 'refused: once more, then not again'); ok(/FORGET/.test(p.status()));
  list = [{ ...mine, k2: hex(64) }]; await step(); eq(asks.length - a, 3, 'a new key'); net0 = 'Other Net'; await step(); eq([asks.length - a, asks.at(-1).ssid], [4, 'Other Net'], 'another network');
  // connected and gone again: a fresh start, ten seconds later
  answer = { ok: false, why: 'open' }; net0 = 'Home Net'; list = [mine]; await step(); a = asks.length; await during(60e3); eq(asks.length, a); list = [{ ...mine, here: true }]; await step(); list = [mine]; await during(9e3); eq(asks.length, a); await step(2000); eq(asks.length, a + 1);
  // one at a time; an answer that comes after FORGET changes nothing
  let done; answer = () => new Promise((q) => { done = q; }); on = false; await step(); on = true; t += 1000; const wait1 = p.tick(); a = asks.length; await during(100e3); eq(asks.length, a, 'one at a time'); list = []; await step(); done({ ok: false, why: 'needs-admin' }); await wait1; eq(p.status(), 'Needs a watch with a SECURE LINK first.');
  // HyperCore not running: calm. One that doesn't know the command: said once, never asked again
  list = [mine]; answer = new Error('core offline'); eq(await next0(), 300); async function next0() { on = false; await step(); on = true; await step(); const b = asks.length; for (let x = 1; x < 900; x++) if (await step() > b) return x; return null; }
  answer = new Error('unknown command hsw.ble'); on = false; await step(); on = true; a = asks.length; await during(600e3); on = false; await step(); on = true; await during(600e3); eq([asks.length - a, logs.length], [1, 1], 'an older HyperCore: asked once, logged once'); ok(/HYPERSPACE update/.test(p.status()));
  p = mk(); answer = new Error('not available to modules'); await step(); a = asks.length; await during(100e3); eq(asks.length, a, 'an older Core: the same');
  ok(![...lines, ...logs].some((x) => x.includes(K2) || x.includes('Net') || x.includes('detail')), 'no key and no network name in the status line or the log');
  // Core lets this one command through, with its own time limit, and the phone gets neither it nor the switches
  const src = fs.readFileSync(path.join(__dirname, '../../src/main.js'), 'utf8'); ok(/const WATCH_CORE = new Set\(\[[^\]]*'hsw\.ble'\]\)/.test(src) && /core\.call\(cmd, args, 25000\)/.test(src)); ok(!/const PHONE_CORE = [^\n]*hsw/.test(src));
  ok(!/watchSwitch|watchOld|watchSecure/.test(src + fs.readFileSync(path.join(__dirname, '../../src/phone-watch.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '../../src/watch-phone.js'), 'utf8')), 'no road from the phone or the watch to the switches');
}

// link.js ends every connection after 5 s. A finished login must outlive that, everything else must not.
async function capChecks() {
  const lap = await laptop({ k2: K2, hsw: { handshakeMs: 60e3 } }), w = lap.watch({ K2 }); await w.connect(); await w.next('hi');
  const idle = net.connect({ port: lap.port, host: '127.0.0.1' }); idle.on('error', () => {}); idle.write(w.head(ID)); let shut = false; idle.on('close', () => { shut = true; });
  await sleep(5800); w.send({ t: 'ping' }); ok(w.open && await w.next('pong'), 'still connected after the 5-second cap'); ok(shut, 'one that never logged in is ended by it'); lap.stop();
  // FORGET while the watch isn't connected but the old road could still be telling it: neither key opens anything meanwhile
  const f = await laptop({ k2: K2 }), done = f.link.forget(ID); eq(await Promise.all([f.watch().connect(), f.watch({ K2 }).connect()]), [false, false]); await done; f.stop();
}

// contract/ref.js built the other client (tools/ref-client.js in the watch project): when it is on this computer, it must agree
async function refCheck() {
  let ref; try { ref = require('C:/dev/hyperspace-watch/tools/ref-client.js'); } catch { return 'ref-client not here, skipped'; }
  const lap = await laptop({ k2: K2, hsw: { controlOn: () => true } }), c = await ref.connect({ port: lap.port, id: ID, key: K2 }), r = await ref.record(c); c.close(); lap.stop();
  ok(Object.keys(r.pages).length === LISTED + 1 + BEHIND && Object.values(r.pages).every((p) => p && !p.err) && r.live.cpu && r.glance, 'the independent client reads every page');
  // sim/samples.json (what the watch is built against) has the same shape as what really goes over the wire
  const s = await samples(), keys = (x) => Object.keys(x).filter((k) => k !== 'dst').sort(), kinds = (p) => [...new Set(p.items.map((i) => i.k))].sort();
  for (const k of ['hi', 'live', 'glance']) eq(keys(r[k]), keys(s[k]), `samples: ${k}`); eq(r.hi.pages, s.hi.pages); eq(keys(r.pages), keys(s.pages));
  for (const id of keys(s.pages)) { eq(keys(r.pages[id]), keys(s.pages[id]), id); if (!['cal', 'day', 'note'].includes(id)) eq(kinds(r.pages[id]), kinds(s.pages[id]), `samples: ${id}`); }
  return 'ref-client agrees';
}

// ---------- the WATCH page with a HYPERSPACE Watch, in a hidden window (electron only), on the real main.js ----------
async function pageWindow() {
  const { app, BrowserWindow, ipcMain } = require('electron'), { createSim } = require('./sim-watch.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-hsw-page-')); app.setPath('userData', path.join(tmp, 'profile')); await app.whenReady();
  const probe = dgram.createSocket('udp4'); await new Promise((r) => probe.bind(0, '127.0.0.1', r)); const helloPort = probe.address().port; await new Promise((r) => probe.close(r));
  const sim = await createSim({ id: ID, helloPort, autoAccept: 100, helloEvery: 300 }), s = sampleApi(), config = {}, bleAsks = [], cable = createCable({ wid: 'cab1e0' }), hands = []; cable.plugged = false; let who = null;
  const cl = { on: false, hook: 'no', calls: [] };
  const T = { asks: { on: () => cl.on, set: async (v) => { cl.on = v; cl.calls.push(v); }, list: () => [], listen: () => () => {}, decide: async () => ({ ok: false }), hook: () => cl.hook, wanted: () => cl.on, connect: async (yes) => { if (cl.bad) return { ok: false, error: cl.bad }; cl.calls.push(yes ? 'in' : 'out'); cl.hook = yes ? 'yes' : 'no'; return { ok: true }; } }, http: 0, hello: helloPort, beacon: sim.beaconPort, watch: sim.httpPort, trust: 1, ran: [], ble: async (a) => { bleAsks.push(a); return { ok: false, why: 'no-watch' }; }, link: { pairPoll: 100, httpPort: 0 }, phone: watchPhone({ api: s.api, phone: () => s.phone }), numbers: sampleNumbers, hsw: { tick: 50 }, cable: { port: cable.port }, mouse: { state: () => ({ who }), open: (a) => { who = { name: a.name }; return { ok: true, id: 1 }; }, steps: (i, l) => hands.push(...l), close: () => { who = null; }, stop: () => { hands.push('STOP'); who = null; } } };
  let win = null, skew = 0; T.hsw.now = T.link.now = () => Date.now() + skew;
  const api = require('./main.js').register({ dataDir: tmp, app, config, saveConfig: () => {}, shared: {}, snapshot: false, watchTest: T, broadcast: (ev, d) => { if (win && !win.isDestroyed()) win.webContents.send('ev', ev, d); } });
  ok(Object.keys(api).every((k) => k.startsWith('watch')));
  ipcMain.handle('api', (e, name, args) => api[name](...(args || [])));
  const url = (f) => 'file:///' + path.join(__dirname, f).replace(/\\/g, '/');
  fs.writeFileSync(path.join(tmp, 'preload.js'), `const { contextBridge, ipcRenderer } = require('electron'); const l = {}; ipcRenderer.on('ev', (_e, ev, d) => (l[ev] || []).forEach((f) => f(d)));
    contextBridge.exposeInMainWorld('hs', { remote: false, call: (n, ...a) => ipcRenderer.invoke('api', n, a), on: (ev, f) => { (l[ev] = l[ev] || []).push(f); } });`);
  fs.writeFileSync(path.join(tmp, 'page.html'), `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="${url('../../renderer/styles.css')}"><link rel="stylesheet" href="${url('page.css')}"><style>html, body, main { height: 100%; margin: 0; } main { padding: 12px; box-sizing: border-box; }</style>
    <main><section class="view active" id="view-watch"></section></main><script>Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });</script><script src="${url('logic.js')}"></script><script src="${url('page.js')}"></script>`);
  win = new BrowserWindow({ show: false, width: 1080, height: 600, webPreferences: { preload: path.join(tmp, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false } }); win.webContents.setAudioMuted(true);
  const errors = []; win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errors.push(e.message); });
  await win.loadFile(path.join(tmp, 'page.html'));
  const js = (c) => win.webContents.executeJavaScript(c), text = (q) => js(`(document.querySelector(${JSON.stringify(q)}) || {}).textContent || ''`);
  const click = async (q) => { // a real click; what is under the mouse there must be the element itself, so nothing covers or cuts it
    const r = await js(`(() => { const el = document.querySelector(${JSON.stringify(q)}); if (!el || el.hidden || el.disabled) return null; const b = el.getBoundingClientRect(), x = Math.round(b.left + b.width / 2), y = Math.round(b.top + b.height / 2); return document.elementFromPoint(x, y) === el ? { x, y } : null; })()`);
    ok(r, 'can be clicked: ' + q); for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...r, button: 'left', clickCount: 1 }); await sleep(60);
  };
  const fits = async (what) => eq(await js(`[...document.querySelectorAll('.wt .panel, .wt-side')].filter((p) => p.scrollHeight > p.clientHeight + 1).map((p) => p.className + p.scrollHeight + '/' + p.clientHeight).concat(document.documentElement.scrollHeight > innerHeight ? ['page'] : [])`), [], `${what}: nothing cut off`);
  const shot = async (n) => { if (process.env.SHOTS) await sleep(300); if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, n + '.png'), (await win.webContents.capturePage(), await sleep(200), await win.webContents.capturePage()).toPNG()); };

  await until(() => js(`!!document.querySelector('.wt-link') && !document.querySelector('.wt-link').hidden && !document.querySelector('.wt-link').disabled`), 5000, 'LINK');
  eq(await js(`[...document.querySelectorAll('[data-sw]')].map((b) => [b.checked, b.disabled])`), [[false, false], [false, false], [true, false], [false, false]], 'only TEST MODE is on'); await fits('not linked');
  await click('.wt-link'); await until(async () => (await text('.wt-state b')) === 'FOUND \u00b7 LINKED', 5000, 'linked the old way'); await fits('linked');
  const port = (await api.watchState()).port, key = sim.key; ok(port && key); sim.close();
  let mine; const w = createWatch({ port, id: ID, K: key, code: (c) => { mine = c; return new Promise((r) => { w.yes = r; }); } });
  ok(await w.connect() && (await w.next('hi')).sec === 0); await until(async () => (await text('.wt-over')) === 'CONNECTED, NOT SECURE YET', 3000, 'not secure yet');
  ok(/press SECURE LINK/.test(await text('.wt-note')) && await js(`document.querySelector('[data-act=buzz]').disabled`)); await fits('not secure'); await shot('hsw-1-not-secure');
  await click('.wt-sec'); await until(async () => mine && (await text('.wt-over')) === `${mine.slice(0, 3)} ${mine.slice(3)}`, 3000, 'the same digits on the page'); eq(await js(`[document.querySelector('.wt-yes').disabled, document.querySelector('.wt-sec').disabled, document.querySelector('.wt-match').hidden]`), [true, true, false], 'CODES MATCH is there, but waits'); await fits('digits');
  const spot = (q) => js(`(() => { const b = document.querySelector('${q}').getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; })()`), [A, B] = [await spot('.wt-sec'), await spot('.wt-yes')]; ok(B[2] < A[0] - 50, 'and not in the place of SECURE LINK');
  await js(`document.querySelector('.wt-yes').disabled = false; document.querySelector('.wt-yes').click(); 1`); await sleep(100); ok(!(await api.watchState()).securing.mine, 'pressed too early: no yes, whatever the button looks like');
  await until(() => js(`!document.querySelector('.wt-yes').disabled`), 4000, 'ready after 2 s'); await shot('hsw-2-digits');
  { // another watch is picked in the list meanwhile: CODES MATCH is not for that one
    const tx = dgram.createSocket('udp4'); await new Promise((q) => tx.send(L.hello('second', 'second1', ''), helloPort, '127.0.0.1', q)); tx.close(); await until(() => js(`document.querySelector('.wt-pick').options.length === 2`), 3000, 'a second watch');
    const choose = (id) => js(`(() => { const s = document.querySelector('.wt-pick'); s.value = '${id}'; s.dispatchEvent(new Event('change')); return document.querySelector('.wt-match').hidden; })()`);
    eq(await choose('second1'), true, 'no CODES MATCH there'); await sleep(2100); await js(`document.querySelector('.wt-yes').disabled = false; document.querySelector('.wt-yes').click(); 1`); await sleep(100); ok(!(await api.watchState()).securing.mine, 'and no yes, even when it is pressed');
    eq(await choose(ID), false); ok(await js(`document.querySelector('.wt-yes').disabled`), 'back again: another 2 s to look'); }
  await click('.wt-sec-no'); await until(async () => /^Stopped/.test(await text('.wt-msg')), 2000, 'CANCEL'); w.yes(false); await sleep(50);
  mine = ''; const seen0 = Date.now(), dbl = await js(`(() => { const b = document.querySelector('.wt-sec').getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
  for (let i = 0; i < 6; i++) { for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...dbl, button: 'left', clickCount: 1 }); await sleep(60); } // an impatient hand on SECURE LINK
  await until(async () => mine && (await api.watchState()).securing.code === mine, 3000, 'again'); ok(!(await api.watchState()).securing.mine, 'clicking on and on approves nothing');
  await until(() => js(`!document.querySelector('.wt-match').hidden && !document.querySelector('.wt-yes').disabled`), 4000, 'ready'); ok(Date.now() - seen0 >= 2000); await click('.wt-yes'); await until(async () => /tap Yes/.test(await text('.wt-note')), 2000, 'waiting for the watch'); w.yes(true);
  await until(async () => (await text('.wt-msg')) === 'SECURE LINK MADE', 3000, 'made'); await gone(w); ok(await w.connect()); let hi = await w.next('hi'); eq([hi.sec, hi.pages, hi.hint], [1, [], OFF_HINT], 'secure; pages are still switched off');
  await until(async () => (await text('.wt-over')) === 'CONNECTED' && (await text('.wt-bat')) === '87%', 3000, 'connected'); ok(await js(`document.querySelector('.wt-sec').hidden`)); await fits('connected');
  const disk = fs.readFileSync(path.join(tmp, 'watch.json'), 'utf8'); ok(!disk.includes(key) && !disk.includes(w.K2) && /"k2":\s*\{\s*"enc"/.test(disk), 'both keys encrypted on disk');
  // MY WATCH MAY ANSWER CLAUDE: one press, one yes or no, then both are in. NO changes nothing; when the entry can't be made, the switch stays off; off = at once, the entry goes by its own small link
  const clRow = (q) => js(`!document.querySelector('.wt-cl-${q}').hidden`), clOn = () => js(`document.querySelector('[data-claude]').checked`);
  eq([hi.can.claude, await clOn(), await clRow('ask'), await clRow('hook'), await clRow('out')], [0, false, false, false, false]); await click('[data-claude]'); eq([await clOn(), await clRow('ask'), cl.calls], [false, true, []], 'first the question'); ok(/one entry to Claude's settings.*backup.*Whoever holds the watch can then allow commands/.test(await text('.wt-cl-ask span'))); await fits('the question'); await shot('hsw-claude-1-question');
  await click('.wt-cl-no'); eq([await clRow('ask'), cl.on, cl.hook, cl.calls], [false, false, 'no', []], 'NO: nothing'); cl.bad = 'Nothing was changed.'; await click('[data-claude]'); await click('.wt-cl-yes'); await until(async () => (await text('.wt-msg')) === 'Nothing was changed.', 2000, 'says why'); eq([cl.on, await clOn()], [false, false], 'no entry: no switch'); cl.bad = ''; cl.calls.length = 0;
  await click('[data-claude]'); await click('.wt-cl-yes'); eq((await w.next('hi')).can.claude, 1); eq(cl.calls, ['in', true], 'the entry first, then the switch'); await until(clOn, 2000, 'on'); eq([await clRow('ask'), await clRow('hook'), await clRow('out')], [false, false, false], 'no more words'); await fits('answering Claude'); await shot('hsw-claude-2-on');
  cl.hook = 'old'; await until(() => clRow('hook'), 12000, 'an older entry is said'); eq(await text('.wt-cl-add'), 'UPDATE'); await fits('older entry'); await click('.wt-cl-add'); eq(await text('.wt-cl-yes'), 'YES, ADD IT'); await click('.wt-cl-yes'); await until(async () => cl.hook === 'yes' && !(await clRow('hook')), 2000, 'updated');
  await click('[data-claude]'); eq((await w.next('hi')).can.claude, 0, 'off: at once, no question'); eq(cl.hook, 'yes'); await until(() => clRow('out'), 2000, 'the small link'); await fits('off again'); await shot('hsw-claude-3-off'); await click('.wt-cl-out'); await until(async () => cl.hook === 'no' && !(await clRow('out')), 2000, 'the entry is out');
  await click('[data-sw=pages]'); hi = await w.next('hi'); eq([hi.pages.length, config.watch], [LISTED, { pages: true }], 'the switch works at once'); await click('[data-sw=wifi]'); await until(() => config.watch.wifi === true, 1000, 'saved'); await until(async () => /nothing to do/.test(await text('.wt-ble')), 1500, 'the handover line'); eq(bleAsks, [], 'connected: no Bluetooth');
  ok(await js(`!document.querySelector('.wt-old').hidden && document.querySelector('[data-old]').checked`), 'the old software: allowed to begin with'); await click('[data-old]'); await until(async () => (await api.watchState()).watches[0].old === false, 1000, 'switched off'); ok(/"old":\s*false/.test(fs.readFileSync(path.join(tmp, 'watch.json'), 'utf8'))); await fits('with all three switches'); await shot('hsw-3-connected');
  w.send({ t: 'sub', p: 'todo', arg: '', off: 0 }); ok((await w.next('page')).items.length > 5); eq((await w.act('sys', 'find')).ok, 1); ok(T.ran.includes('find'));
  await click('[data-act=buzz]'); ok(await w.next('alert', 2000, (a) => a.src === 'laptop')); await js(`document.querySelector('.wt-title').value = 'Dinner'; 1`); await click('.wt-go'); eq((await w.next('alert', 2000, (a) => a.src === 'laptop')).x, 'Dinner');
  skew = 30e3; await until(async () => (await text('.wt-over')) === 'NOT HEARD FROM FOR A MOMENT', 3000, 'gone quiet'); skew = 70e3; await until(async () => (await text('.wt-over')) === 'NOT HEARD FROM FOR A MINUTE' && (await text('.wt-state b')).startsWith('NOT FOUND'), 6000, 'for a minute'); ok(await js(`document.querySelector('[data-act=buzz]').disabled && document.querySelector('.wt-go').disabled`), 'nothing can be sent to it'); await fits('quiet'); skew = 0;
  await w.close(); await until(() => bleAsks.length === 1, 14000, 'gone: Bluetooth is tried'); eq([bleAsks[0].id, bleAsks[0].k2, bleAsks[0].ssid], [ID, w.K2, 'test network']); await until(async () => /asking for the Wi-Fi/.test(await text('.wt-ble')), 2000, 'its line'); ok(!(await js('document.documentElement.outerHTML')).includes(w.K2) && !JSON.stringify(await api.watchState()).includes(w.K2), 'the key is nowhere on the page'); await shot('hsw-4-bluetooth'); ok(await w.connect() && await w.next('hi')); await until(async () => (await text('.wt-over')) === 'CONNECTED', 2000, 'back');
  // no receipt: not SENT, a line that it waits, then one that it was given up
  await click('[data-act=buzz]'); await until(async () => (await text('.wt-msg')) === 'BUZZED', 2000, 'confirmed'); await w.close(); const mute = createWatch({ port, id: ID, K2: w.K2, got: 'mute' }); await mute.connect(); await mute.next('hi'); await until(async () => (await text('.wt-over')) === 'CONNECTED', 2000, 'connected');
  await js(`document.querySelector('.wt-title').value = 'Tea'; 1`); await click('.wt-go'); await until(async () => /^NO ANSWER YET/.test(await text('.wt-msg')), 5000, 'not SENT');
  mute.send({ t: 'got', id: (await mute.next('alert', 2000, (a) => a.x === 'Tea')).id }); await until(async () => (await text('.wt-msg')) === 'SENT', 2000, 'a late receipt'); eq(await text('.wt-note').then((t) => /waits|never confirmed/.test(t)), false);
  mute.msgs.length = 0; await click('[data-act=buzz]'); await until(async () => (await text('.wt-msg')) === 'NOT CONFIRMED BY THE WATCH', 5000, 'a buzz'); mute.send({ t: 'got', id: (await mute.next('alert', 2000)).id }); await until(async () => (await text('.wt-msg')) === 'BUZZED', 2000, 'a late buzz');
  await js(`document.querySelector('.wt-title').value = 'Tea'; 1`); await click('.wt-go'); await until(async () => (await text('.wt-msg')) === 'NO ANSWER YET', 5000, 'again'); mute.msgs.length = 0; await mute.close(); await until(async () => (await text('.wt-note')) === '1 message waits for the watch to come back.', 2000, 'it waits'); await fits('waiting');
  await mute.connect(); eq((await mute.next('alert', 2000, (a) => a.src === 'laptop')).x, 'Tea'); await mute.close(); await until(async () => /^The watch never confirmed "Tea"/.test(await text('.wt-note')), 2000, 'given up'); await fits('given up'); await shot('hsw-5-given-up'); ok(await w.connect() && await w.next('hi')); await until(async () => (await text('.wt-over')) === 'CONNECTED', 2000, 'back');
  await click('.wt-forget'); eq(await text('.wt-forget'), 'CLICK AGAIN TO FORGET'); await click('.wt-forget'); ok(await gone(w), 'FORGET ends the connection'); await until(() => !/enc/.test(fs.readFileSync(path.join(tmp, 'watch.json'), 'utf8')), 1000, 'no key left on disk');
  // TEST MODE: a new watch on the cable, on a Wi-Fi that isn't trusted. LINK, the same digits, CODES MATCH; then the touchpad and STOP
  T.trust = 0; cable.event = (e) => T.cableEvent(e); cable.plugged = true; await until(() => js(`[...document.querySelector('.wt-pick').options].some((o) => o.value === 'cab1e0')`), 8000, 'a row for it');
  await js(`(() => { const s = document.querySelector('.wt-pick'); s.value = 'cab1e0'; s.dispatchEvent(new Event('change')); })()`); ok(/Open LINK on the watch/.test(await text('.wt-note'))); await shot('hsw-6-cable-plugged');
  let cm = ''; const cw = createWatch({ cable, id: 'cab1e0', K: '0'.repeat(64), code: (c) => { cm = c; return true; } }); ok(!(await cw.connect()), 'not before LINK was pressed'); await until(() => js(`!document.querySelector('.wt-link').disabled && !document.querySelector('.wt-link').hidden`), 4000, 'LINK'); await fits('on the cable'); await shot('hsw-7-cable-link');
  await click('.wt-link'); await until(async () => (await text('.wt-note')) === 'Open LINK on the watch.', 2000, 'the page says what to do'); ok(await cw.connect()); await until(async () => cm && (await text('.wt-over')) === `${cm.slice(0, 3)} ${cm.slice(3)}`, 3000, 'the digits'); ok(await js(`document.querySelector('.wt-link').hidden && !document.querySelector('.wt-sec-no').hidden`)); await fits('cable digits'); await shot('hsw-8-cable-digits');
  await until(() => js(`!document.querySelector('.wt-yes').disabled`), 4000, '2 s'); await click('.wt-yes'); await until(async () => (await text('.wt-msg')) === 'LINKED', 4000, 'linked'); await gone(cw); ok(await cw.connect()); eq((await cw.next('hi')).can.mouse, 1);
  await until(async () => (await text('.wt-over')) === 'CONNECTED BY CABLE' && /ON THE CABLE NOW/.test(await text('.wt-cable')), 3000, 'the clear line'); ok(!(await js(`document.querySelector('.wt-note').classList.contains('warn')`))); await fits('cable'); await shot('hsw-9-cable');
  cw.send({ t: 'ms', on: 1 }); eq((await cw.next('ms')).ok, 1); await until(() => js(`!document.querySelector('.wt-stop').hidden`), 7000, 'STOP is there'); await fits('stop'); await click('.wt-stop'); await until(() => hands.includes('STOP'), 1000, 'stopped'); await until(() => js(`!document.querySelector('.wt-again').hidden`), 3000, 'AGAIN'); await fits('again'); cw.send({ t: 'ms', on: 1 }); ok(/^Stopped on the laptop/.test((await cw.next('ms', 2000, (m) => !m.ok)).m)); await click('.wt-again'); await until(() => config.watch.mouse === true, 1000, 'allowed again');
  await click('[data-sw=test]'); await gone(cw); eq(config.watch.test, false); await until(async () => /^Off/.test(await text('.wt-cable')), 2000, 'off'); cable.end();
  eq(errors, [], 'no errors in the page'); win.destroy(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}

// ---------- restart and power off (section 11.2), and OPEN ON LAPTOP (11.4) ----------
// Core's own rules (src/laptop-power.js) with a clock moved by hand and a pretend Windows; the watch over Wi-Fi and over the cable
async function powerChecks() {
  const LaptopPower = require('../../src/laptop-power.js'), LATE = 'That was too late. Ask again.';
  const make = async (more = {}) => {
    const t = { m: 1000, w: 1.7e12, fired: [], shown: [], control: true, test: true, tick: null };
    t.power = LaptopPower.create({ mono: () => t.m, now: () => t.w, every: (fn) => { t.tick = fn; return () => { t.tick = null; }; }, fire: async (k) => { t.fired.push(k); return { ok: true, code: 0 }; } });
    t.run = async (sec) => { for (let i = 0; i < sec * 4; i++) { t.m += 250; t.w += 250; if (t.tick) t.tick(); await new Promise((r) => setImmediate(r)); } };
    t.cable = createCable();
    t.lap = await laptop({ k2: K2, ...more, hsw: { power: t.power, controlOn: () => t.control, testOn: () => t.test, ...(more.hsw || {}) }, link: { cable: { port: t.cable.port, on: () => t.test, limits: { silentMs: 500 } } } });
    t.cable.event = (e) => t.lap.link.cable.event(e); t.lap.link.cable.tick(); t.beat = setInterval(() => t.lap.link.cable.tick(), 100); await until(() => t.lap.link.cable.here(), 2000, 'the cable');
    t.stop = () => { clearInterval(t.beat); t.cable.end(); t.lap.stop(); };
    t.wifi = async (o = {}) => { const w = t.lap.watch({ K2, ...o }); ok(await w.connect()); w.hi = await w.next('hi'); return w; };
    t.wire = async (o = {}) => { const w = createWatch({ cable: t.cable, id: ID, K2, ...o }); ok(await w.connect()); w.hi = await w.next('hi'); return w; };
    return t;
  };
  for (const road of ['wifi', 'wire']) {
    const t = await make(), air = road === 'wifi'; let w = await t[road](); eq(w.hi.can.power, 1);
    // on the cable LET MY WATCH CONTROL THIS LAPTOP has no say (section 12): plugged in is enough. Over Wi-Fi it is asked for every time
    if (!air) t.control = false;
    // the whole way: the answer first, then the question's id; again first the answer, then the countdown
    let r = await w.act('power', 'ask', 'restart'); eq([r.ok, r.m], [1, 'Sure?']); const q = await w.next('pw'); eq({ ...q, id: q.id.length }, { t: 'pw', st: 'ask', k: 'restart', id: 8, left: 20 });
    r = await w.act('power', 'go', q.id); eq(r.ok, 1); eq(await w.next('pw'), { t: 'pw', st: 'count', k: 'restart', left: 15, by: 'watch' });
    r = await w.act('power', 'go', q.id); eq([r.ok, r.m], [0, LATE], 'used'); await t.run(17); eq(await w.next('pw'), { t: 'pw', st: 'now', k: 'restart' }); eq(t.fired, ['restart']); await t.run(31); eq((await w.next('pw')).m, 'Still on: a program is holding it back. Look at the laptop.');
    // the same tap sent twice is one question, and gets the same answer
    w.send({ t: 'act', rid: 900, p: 'power', a: 'ask', id: 'off' }); w.send({ t: 'act', rid: 900, p: 'power', a: 'ask', id: 'off' }); await until(() => w.msgs.filter((m) => m.t === 'res').length === 2, 2000, 'both answers'); await sleep(40); eq(w.msgs.filter((m) => m.t === 'res' || m.t === 'pw').map((m) => `${m.t}${m.ok ?? ''}`), ['res1', 'pw', 'res1'], 'the answer goes first'); await w.next('res'); await w.next('res'); w.rid = 900;
    const q2 = await w.next('pw'); eq((await w.act('power', 'go', 'ffffffff')).ok, 0, 'a guess'); eq((await w.act('power', 'go', q2.id)).ok, 0, 'one try');
    // stop, from this watch, with the switch off too
    await w.act('power', 'ask', 'off'); await w.act('power', 'go', (await w.next('pw')).id); await w.next('pw'); t.control = false; t.lap.link.control(); ok(t.power.state().st === 'count', 'a running countdown stays'); if (air) eq((await w.next('hi')).can.power, 0); eq((await w.act('power', 'stop', '')).ok, 1); eq(await w.next('pw'), { t: 'pw', st: '', m: 'Stopped on the watch' }); eq((await w.act('power', 'stop', '')).ok, 0);
    // the switch off: nothing can be asked, TEST MODE or not; other words neither
    if (air) { r = await w.act('power', 'ask', 'off'); eq([r.ok, /LET MY WATCH CONTROL THIS LAPTOP/.test(r.m)], [0, true], road); } for (const a of [...(air ? ['ask'] : []), 'go', 'now', '', '__proto__']) eq((await w.act('power', a, 'off')).ok, 0); eq((await w.act('sys', 'restart', 'off')).ok, 0, 'not through sys'); eq((await w.act('sys', 'off')).ok, 0);
    // off in between: the question is thrown away and said, also when the switch is on again by the time of the yes
    let id = ''; if (air) {
    t.control = true; t.lap.link.control(); eq((await w.next('hi')).can.power, 1); await w.act('power', 'ask', 'off'); id = (await w.next('pw')).id; t.control = false; t.lap.link.control(); eq((await w.next('pw')).m, 'Switched off on the laptop'); t.control = true; t.lap.link.control(); eq((await w.act('power', 'go', id)).ok, 0, 'off in between');
    // ... and when nobody was told: it is looked at again at the yes itself
    t.m += 61e3; t.w += 61e3; await w.act('power', 'ask', 'off'); id = (await w.next('pw')).id; t.control = false; eq((await w.act('power', 'go', id)).ok, 0); t.control = true; eq((await w.act('power', 'go', id)).ok, 0); eq(t.fired, ['restart']);
    } else { t.m += 61e3; t.w += 61e3; }
    // the asker leaves: the question is gone, and a new login of the same watch can't use its id
    await w.act('power', 'ask', 'off'); id = (await w.next('pw')).id; await w.close(); await sleep(30); w = await t[road](); eq((await w.act('power', 'go', id)).ok, 0, 'another session'); ok(!w.msgs.some((m) => m.t === 'pw'));
    // a countdown goes on when he leaves, and a watch that comes back hears of it; one that comes back after the end is told it is over
    await w.act('power', 'ask', 'off'); await w.act('power', 'go', (await w.next('pw')).id); await w.next('pw'); await w.close(); await t.run(4); w = await t[road](); eq(await w.next('pw'), { t: 'pw', st: 'count', k: 'off', left: 11, by: 'watch' }); await w.close(); t.power.stop('laptop'); await sleep(20); w = await t[road](); eq(await w.next('pw'), { t: 'pw', st: '', m: 'Stopped on the laptop' }); eq(t.fired, ['restart']);
    // FORGET throws the question away
    t.m += 61e3; t.w += 61e3; await w.act('power', 'ask', 'off'); id = (await w.next('pw')).id; t.lap.link.forget(ID).catch(() => {}); await gone(w); eq(t.power.go('watch:1', id).ok, false); eq(t.power.ask({ owner: 'x', by: 'phone', kind: 'off' }).ok, true, 'nothing is left of it'); t.stop();
  }
  // the phone and the watch: one plan. The watch hears of the phone's countdown and stops it; it can't use the phone's id
  { const t = await make(), w = await t.wifi(), door = LaptopPower.phoneDoor(t.power, { valid: () => true }), who = { hash: 'h', name: 'phone' }; let q = door.call(who, { a: 'ask', k: 'restart' }); eq((await w.act('power', 'ask', 'off')).m, 'Somebody else is asking right now. Try again.'); eq((await w.act('power', 'go', q.id)).ok, 0); await sleep(30); ok(!w.msgs.some((m) => m.t === 'pw'), 'a question is only between those two');
    door.call(who, { a: 'go', id: q.id }); eq((await w.next('pw')).by, 'phone'); eq((await w.act('power', 'stop', '')).ok, 1); await t.run(20); eq(t.fired, []); eq(door.call(who, { a: 'state' }).m, 'Stopped on the watch'); await w.close(); t.stop(); }
  // STOP and the answer never wait behind a slow page
  { const t = await make(); const real = t.lap.pages.act; t.lap.pages.act = (p, a, ...x) => (a === 'slow' ? new Promise(() => {}) : real(p, a, ...x)); const w = await t.wifi(); for (let i = 0; i < 9; i++) w.send({ t: 'act', rid: 500 + i, p: 'todo', a: 'slow', id: 'x' }); w.rid = 600; eq((await w.act('power', 'ask', 'off')).ok, 1); eq((await w.act('power', 'go', (await w.next('pw')).id)).ok, 1); eq((await w.act('power', 'stop', '')).ok, 1); await w.close(); t.stop(); }
  // a watch without a key of its own gets nothing: no answer, no countdown, no "can"
  { const t = await make({ k2: '' }), w = t.lap.watch({ K }); ok(await w.connect()); eq((await w.next('hi')).can.power, 0); w.send({ t: 'act', rid: 1, p: 'power', a: 'ask', id: 'off' }); w.send({ t: 'act', rid: 2, p: 'power', a: 'stop', id: '' }); t.power.go('x', t.power.ask({ owner: 'x', by: 'phone', kind: 'off' }).id); await sleep(80); ok(!w.msgs.some((m) => m.t === 'res' || m.t === 'pw')); eq(t.power.state().st, 'count'); await w.close(); t.stop(); }
  // a laptop without it (an older HYPERSPACE): not in the list, a plain refusal
  { const l = await laptop({ k2: K2, hsw: { controlOn: () => true } }), w = l.watch({ K2 }); await w.connect(); ok(!('power' in (await w.next('hi')).can)); eq((await w.act('power', 'ask', 'off')).m, 'This laptop can\'t do that'); await w.close(); l.stop(); }
  // OPEN ON LAPTOP: only with control, asked again at every tap
  { const t = await make(), asked = []; t.lap.pages.act = async (p, a) => { asked.push([p, a]); return 'Open on the laptop'; }; const w = await t.wifi(); t.control = false; let r = await w.act('camp', 'show', 'show'); eq([r.ok, /LET MY WATCH CONTROL/.test(r.m), asked.length], [0, true, 0]); t.control = true; eq((await w.act('camp', 'show', 'show')).ok, 1); eq(asked, [['camp', 'show']]); await w.close(); t.stop(); }
  // the numbers stay fresh while a watch shows them (screen on; home, laptop, music or ops), and only then
  for (const road of ['wifi', 'wire']) {
    const looks = [], t = await make({ hsw: { looks: (on) => looks.push(on), pingAwake: 300, pingSlack: 100 } }), w = await t[road](), is = (l, m) => until(() => looks.length >= l.length, 2000, m).then(() => eq(looks.splice(0), l, `${road}: ${m}`)), none = async (m) => { await sleep(60); eq(looks, [], `${road}: ${m}`); };
    w.send({ t: 'st', scr: 1 }); await none('no page open'); w.send({ t: 'sub', p: 'todo' }); await none('TO-DO has no such numbers'); w.send({ t: 'sub', p: 'home' }); await is([true], 'the clock face'); for (const p of ['laptop', 'music', 'ops']) w.send({ t: 'sub', p }); await none('from one to the other: still on');
    w.send({ t: 'st', scr: 0 }); await is([false], 'the screen off'); w.send({ t: 'st', scr: 1 }); await is([true], 'on again'); w.send({ t: 'sub', p: 'todo' }); await is([false], 'another page'); w.send({ t: 'sub', p: 'laptop' }); await is([true], 'back'); await is([false], 'a watch that says nothing any more'); w.send({ t: 'ping' }); await is([true], 'there it is again'); await w.close(); await is([false], 'gone'); t.stop();
  }
  { let on = true, at = 0, load = 40, n = 0, tick = null; const g = require('../../src/watch-gpu.js')({ online: () => on, now: () => at, every: (f) => { tick = f; return () => { tick = null; }; }, procs: async () => { n++; if (load === null) throw new Error('x'); return [{ gpu: load }, { gpu: 5 }, {}]; } }), step = async (ms) => { at += ms; if (tick) tick(); await sleep(1); };
    at = 1e6; eq([g.on(), g.pct(), tick], [false, null, null], 'nobody looks: nothing runs'); g.set(true); g.set(true); await sleep(1); eq([n, g.pct()], [1, null], 'the first look only starts the count'); await step(3100); eq(g.pct(), 45); load = 99; await step(3100); eq(g.pct(), 100); load = null; await step(3100); eq(g.pct(), 100); const tries = n; load = 40; await step(7000); eq([g.pct(), n], [null, tries], 'an old number is no number, and after a failure the core is left alone'); await step(25e3); await step(3100); eq([g.pct(), n], [45, tries + 2], 'then again'); on = false; const was = n; await step(3100); eq(n, was, 'the core is away'); g.set(false); eq([g.on(), tick, g.pct()], [false, null, null]); }
  // main.js: Core's hooks are used, a test run gets only its own stand-ins, no window = a plain no
  { const src = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8'), core = fs.readFileSync(path.join(__dirname, '../../src/main.js'), 'utf8'); ok(/createPages\(\{[^\n]*show \}\)/.test(src) && src.includes("throw oops('Open HYPERSPACE on the laptop first.')")); ok(core.includes("new Set(['camp', 'whiteboard', 'nexus'])") && /if \(!WATCH_VIEWS\.has\(view\) \|\| serverBoot \|\| !win \|\| win\.isDestroyed\(\)\) return false;/.test(core), 'never the WATCH page, never without a window'); }
}

(async () => {
  if (process.versions.electron) {
    const { app } = require('electron');
    try { await pageWindow(); console.log(`watch hsw/1 page: ${checks} checks, all passed`); app.exit(0); } catch (e) { console.error(`watch hsw/1 page: FAILED after ${checks} checks\n`, e); app.exit(1); }
    return;
  }
  try {
    vectorChecks(); await smallChecks(); await pageChecks();
    const [ref] = await Promise.all([refCheck(), linkChecks(), strangerChecks(), secureChecks(), restChecks(), capChecks(), oldRoadChecks(), slowChecks(), bleChecks(), mailChecks(), powerChecks()]);
    console.log(`watch hsw/1: ${checks} checks, all passed (${ref})`); process.exit(0);
  } catch (e) { console.error(`watch hsw/1: FAILED after ${checks} checks\n`, e); process.exit(1); }
})();
