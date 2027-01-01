// CAMP + WHITEBOARD + GUITAR pages on the phone, off-screen: the real phone server (127.0.0.1:7795, a throwaway profile) with
// MADE-UP data, the phone page in a hidden 375x812 window. Checks what the phone is told (no contact details, no picture data,
// no paths), each page's views, live only while shown, the last copy with its time when the laptop is off, no-hang, no page
// errors, a laptop without the add-on (the tab leaves the drawer).
//   QUIET=1 npx electron scripts/test-phone-pages3.js [screenshots folder]
const { app, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');
const { Remote } = require('../src/remote');
const shots = process.argv.slice(2).filter((a) => !a.startsWith('-') && !/test-phone-pages3/.test(a))[0];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-p3-'));
app.setPath('userData', path.join(tmp, 'profile'));
const PORT = 7795, KEY = 'k'.repeat(32), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0, n = 0; const ok = (name, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', name, c ? '' : x); };
const L = require('../personal/camp/logic.js');
const phoneCamp = require('../src/phone-camp');
const phoneWb = require('../src/phone-whiteboard');
const phoneGuitar = require('../src/phone-guitar');

// ---------- made-up camp ----------
let camp = L.empty();
const act = (a) => { camp = L.apply(camp, a); };
act({ type: 'eventAdd', id: 'ev1', name: 'Sunset <b>Fest</b> Camp', festival: 'Sunset', start: '2026-07-10', end: '2026-07-14', notes: 'GATECODE-9911' });
act({ type: 'eventAdd', id: 'ev2', name: 'Winter Gathering', start: '2026-12-01' });
act({ type: 'layout', id: 'ev1', side: 'plan', items: [{ id: 't1', type: 'tent6', x: 0, y: 0, label: 'Big Tent' }, { id: 't2', type: 'tent2', x: 20, y: 0 }, { id: 'k1', type: 'kitchen', x: 40, y: 0 }] });
const mkc = (o) => act({ type: 'camperAdd', eventId: 'ev1', ...o });
mkc({ id: 'c1', name: 'Ana Rivera', orderId: '#1001', party: 3, phone: '+1 555 0100 SECRETPHONE', email: 'ana-secret@example.com', notes: 'SECRET NOTE gate code', package: 'Tent 6 person', eta: '2026-07-10T16:00', tags: ['VIP'] });
mkc({ id: 'c2', name: '<img src=x onerror=alert(1)>', orderId: '#1002', party: 2, phone: '555', package: 'Tent 2 person', eta: '2026-07-09T09:00' });
mkc({ id: 'c3', name: 'Ben Okafor', orderId: '#1003', party: 1, eta: '2026-07-11T10:30' });
mkc({ id: 'c4', name: 'Cleo Park', orderId: '#1004', party: 4 });
act({ type: 'assign', id: 'c1', spotId: 't1' }); act({ type: 'checkIn', id: 'c3' }); act({ type: 'cancel', id: 'c4' });
act({ type: 'reqAdd', eventId: 'ev1', camperId: 'c1', spotId: 't1', kind: 'request', text: 'Extra firewood please', urgent: true });
act({ type: 'reqAdd', eventId: 'ev1', kind: 'issue', text: 'Water station tap leaks' });
act({ type: 'reqAdd', eventId: 'ev1', reqId: 'r3', kind: 'lost', text: 'Blue jacket found' }); act({ type: 'reqDone', reqId: 'r3' });
let campCalls = 0, campOff = false;
const apiCamp = { campLoad: () => { campCalls++; return { state: camp, dir: 'D:/priv/camp', mirror: 'D:/priv/Documents/HYPERSPACE Camp', report: {}, backups: 3 }; } };

// ---------- made-up whiteboard copies ----------
const dataDir = path.join(tmp, 'data'), wbRoot = path.join(dataDir, 'whiteboard-backups');
const putBoard = (id, file, obj) => { fs.mkdirSync(path.join(wbRoot, id), { recursive: true }); fs.writeFileSync(path.join(wbRoot, id, file), typeof obj === 'string' ? obj : JSON.stringify(obj)); };
const BIG = [{ id: 'n1', type: 'note', x: 0, y: 0, w: 220, h: 120, color: '#00FF88', text: 'Load-in plan <script>alert(1)</script> for Friday' }, { id: 'n2', type: 'note', x: 320, y: 40, w: 220, h: 120, color: '#FF2E9A', text: 'Stage left power', tag: 'TODO' },
  { id: 'r1', type: 'rect', x: 0, y: 220, w: 160, h: 90, color: '#3FF2FF', text: 'Box' }, { id: 'e1', type: 'ellipse', x: 240, y: 220, w: 160, h: 90, color: '#9B4DFF', text: 'Round' }, { id: 'd1', type: 'diamond', x: 460, y: 220, w: 140, h: 100, color: '#FFDC3C', text: 'Yes?' },
  { id: 'a1', type: 'arrow', from: 'n1', to: 'n2', x1: 0, y1: 0, x2: 10, y2: 10, color: '#BEFFD7', text: 'then' }, { id: 'i1', type: 'ink', pts: [[0, 400], [50, 430], [100, 400], [150, 440]], width: 3, color: '#FF2E9A' },
  { id: 'p1', type: 'image', src: 'idb:p123abc', name: 'stage photo.jpg', x: 300, y: 380, w: 200, h: 120, color: '#BEFFD7' }, { id: 'f1', type: 'frame', x: -20, y: -30, w: 640, h: 560, color: '#00FF88', text: 'FRIDAY' }, { id: 't1', type: 'text', x: 0, y: 520, w: 300, h: 40, color: '#00FF88', text: 'A free text line', size: 18 },
  { type: 'script', x: 1, y: 1 }, { id: 'far', type: 'note', x: 1e30, y: -1e30, w: 1e40, h: 5, text: 'far away', color: 'javascript:1' }];
putBoard('b-load', '2026-12-06T09-00-00-000Z.json', { id: 'b-load', name: 'FESTIVAL LOAD-IN', items: BIG.slice(0, 3), view: { x: 0, y: 0, z: 1 } });
putBoard('b-load', '2026-12-07T10-00-00-000Z.json', { id: 'b-load', name: 'FESTIVAL LOAD-IN', items: BIG, view: { x: 0, y: 0, z: 1 }, secretPath: 'C:\\Users\\someone\\secret.png' });
putBoard('b-plan', '2026-12-05T12-00-00-000Z.json', { id: 'b-plan', name: 'Plan <b>B</b>', items: [{ id: 'x1', type: 'note', x: 0, y: 0, w: 200, h: 100, color: '#00FF88', text: 'one' }, { id: 'x2', type: 'note', x: 260, y: 0, w: 200, h: 100, color: '#00FF88', text: 'two' }] });
putBoard('b-third', '2026-12-02T12-00-00-000Z.json', { id: 'b-third', name: 'THIRD BOARD', items: [{ id: 'q', type: 'note', x: 0, y: 0, w: 200, h: 100, color: '#00FF88', text: 'three' }] });
putBoard('b-fourth', '2026-12-01T12-00-00-000Z.json', { id: 'b-fourth', name: 'FOURTH BOARD', items: [{ id: 'q', type: 'note', x: 0, y: 0, w: 200, h: 100, color: '#00FF88', text: 'four' }] });
putBoard('b-gone', '2026-12-04T12-00-00-000Z.json', { id: 'b-gone', name: 'DELETED ONE', items: [{ id: 'z', type: 'note', x: 0, y: 0, w: 1, h: 1, text: 'x' }] });
putBoard('b-gone', '2026-12-04T12-05-00-000Z-deleted.json', { id: 'b-gone', name: 'DELETED ONE', items: [] });
putBoard('b-bad', '2026-12-03T12-00-00-000Z.json', '{not json');
fs.mkdirSync(path.join(wbRoot, '..evil'), { recursive: true });
let wbCalls = 0, gtCalls = 0;
const apiWb = { whiteboardBackupSave: () => true };
const apiGt = { guitarSources: () => ['ug'] };

const campCalls_ = phoneCamp({ api: { campLoad: () => apiCamp.campLoad() } });
const wbCalls_ = phoneWb({ api: apiWb, dataDir });
const gtCalls_ = phoneGuitar({ api: apiGt, dir: path.join(__dirname, '..', 'modules', 'guitar') });
const calls = { phoneCamp: campCalls_.phoneCamp, phoneWhiteboard: async (...a) => { wbCalls++; return wbCalls_.phoneWhiteboard(...a); }, phoneGuitar: async () => { gtCalls++; return gtCalls_.phoneGuitar(); } };
const wrapped = { ...calls, perf: async () => ({ cpu: 1, cores: [1], mem: { used: 1, total: 2 }, net: { rx: 0, tx: 0 }, drives: [], uptime: 5 }), getState: async () => ({}) };

app.whenReady().then(async () => {
  // ---- what the phone is told
  const rc = JSON.stringify(await calls.phoneCamp('ev1'));
  ok('camp: no phone numbers, emails, notes, folders or event notes', !/SECRETPHONE|555|ana-secret|SECRET NOTE|GATECODE|C:\\\\|HYPERSPACE Camp/.test(rc), rc.match(/.{15}(SECRETPHONE|555|secret|GATECODE).{15}/i)?.[0]);
  const cd = JSON.parse(rc);
  ok('camp: counts add up', cd.tally.orders === 3 && cd.tally.people === 6 && cd.tally.checkedIn === 1 && cd.tally.waiting === 2 && cd.tally.cancelled === 1, JSON.stringify(cd.tally));
  ok('camp: two events listed, the first one picked', cd.events.length === 2 && cd.sel === 'ev1');
  ok('camp: a made-up event id is ignored, not trusted', (await calls.phoneCamp('../../x')).sel === 'ev1' && (await calls.phoneCamp('nope')).sel === 'ev1' && (await calls.phoneCamp({})).sel === 'ev1');
  ok('camp: the other event can be asked for', (await calls.phoneCamp('ev2')).sel === 'ev2');
  ok('camp: only the fields the page shows', cd.campers.every((c) => Object.keys(c).sort().join() === 'at,eta,n,o,party,pkg,spot,st,tags') && cd.requests.every((r) => !('camperId' in r)));
  let noCamp = ''; try { await phoneCamp({ api: {} }).phoneCamp(); } catch (e) { noCamp = e.message; } ok('camp: a laptop without the add-on says "no such call"', /no such call/.test(noCamp));
  const wb0 = await calls.phoneWhiteboard(); wbCalls = 0;
  ok('whiteboard: boards listed newest copy first; deleted, broken and odd folders left out', wb0.boards.map((b) => b.id).join() === 'b-load,b-plan,b-third,b-fourth', wb0.boards.map((b) => b.id).join());
  const wb1 = JSON.stringify(await calls.phoneWhiteboard('b-load'));
  ok('whiteboard: no picture data, paths or unknown fields', !/idb:|p123abc|secret|javascript:|"src"/.test(wb1), wb1.match(/.{15}(idb:|secret|javascript:).{15}/)?.[0]);
  const wbb = JSON.parse(wb1).board;
  ok('whiteboard: the newest copy, items checked (a made-up type dropped, numbers clamped)', wbb.items.length === 11 && wbb.n === 11 && !wbb.cut && (await calls.phoneWhiteboard('b-load')).asked === 'b-load' && !wbb.items.some((i) => i.type === 'script') && wbb.items.every((i) => Math.abs(i.x || 0) <= 1e15 && /^#[0-9A-F]{6}$/.test(i.color)), JSON.stringify(wbb.items.length));
  let bad1 = ''; try { await calls.phoneWhiteboard('../../etc'); } catch (e) { bad1 = e.message; } ok('whiteboard: a bad board name is refused', /bad board/.test(bad1));
  let bad2 = ''; try { await calls.phoneWhiteboard({ a: 1 }); } catch (e) { bad2 = e.message; } ok('whiteboard: a non-text board name is refused', /bad board/.test(bad2));
  ok('whiteboard: a board with no copy is simply empty (and the answer says which board it was for)', (await calls.phoneWhiteboard('b-none')).board === null && (await calls.phoneWhiteboard('b-none')).asked === 'b-none' && (await calls.phoneWhiteboard('b-gone')).board === null);
  ok('whiteboard: a long pencil line is thinned', phoneWb.cleanItem({ type: 'ink', pts: Array.from({ length: 5000 }, (_, i) => [i, i]), color: '#00ff88' }).pts.length <= 300);
  let noWb = ''; try { await phoneWb({ api: {}, dataDir }).phoneWhiteboard(); } catch (e) { noWb = e.message; } ok('whiteboard: no module, "no such call"', /no such call/.test(noWb));
  const gd = await calls.phoneGuitar();
  ok('guitar: lessons, songs, chord pictures, tunings', gd.lessons.length >= 15 && gd.songs.length >= 8 && Object.keys(gd.chords).length > 100 && gd.tunings.length >= 5 && gd.roots.length === 12);
  ok('guitar: nothing personal (no plan, ticks, log, paths)', !/hs-guitar|answers|"done"|C:\\\\|Users/.test(JSON.stringify(gd)));
  let noGt = ''; try { await phoneGuitar({ api: {} }).phoneGuitar(); } catch (e) { noGt = e.message; } ok('guitar: no module, "no such call"', /no such call/.test(noGt));
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  ok('wiring: the three calls are in the phone allowlist in main.js, and no write call is', /phone-camp'\)\(\{ api \}\)/.test(mainSrc) && /phone-whiteboard'\)\(\{ api, dataDir \}\)/.test(mainSrc) && /phone-guitar'\)\(\{ api \}\)/.test(mainSrc) && !Object.keys(calls).some((k) => /Do|Save|Write|Set/.test(k)));

  const r = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: wrapped });
  await r.start(PORT, KEY, '127.0.0.1');
  const socks = new Set(); r.server.on('connection', (s) => socks.add(s));
  const w = new BrowserWindow({ show: false, width: 365, height: 806, useContentSize: true, // (this offscreen window is a few px wider inside than asked for: 365x806 gives about 374x812, a hair narrower than a 375 phone, so overflow checks are not looser)
     webPreferences: { offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true);
  const errs = []; w.webContents.on('console-message', (e) => { const m = e.message || ''; if (e.level === 'error' && /Uncaught|SyntaxError|TypeError|ReferenceError/.test(m)) errs.push(m); });
  const js = (s) => w.webContents.executeJavaScript(s);
  const click = (s) => js(`(()=>{const b=document.querySelector(${JSON.stringify(s)});if(b)b.click();return !!b})()`);
  const vis = (s) => js(`!!document.querySelector(${JSON.stringify(s)})?.getClientRects().length`);
  const txt = (s) => js(`document.querySelector(${JSON.stringify(s)})?.innerText||''`);
  const cnt = (s) => js(`document.querySelectorAll(${JSON.stringify(s)}).length`);
  const noWide = () => js(`document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth`);
  const shot = async (name) => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); w.webContents.invalidate(); await wait(500); fs.writeFileSync(path.join(shots, `${name}.png`), (await w.webContents.capturePage()).toPNG()); };
  let P = PORT;
  const load = async (q = '') => { await w.loadURL(`http://127.0.0.1:${P}/renderer/phone.html?mode=laptop${q}#k=${KEY}`); await wait(3500); };
  try {
    await load();
    ok('laptop seen', await js('PhoneUI.up()'));
    ok('the test window is 374-375 wide (not wider than the phone)', (await js('innerWidth')) >= 372 && (await js('innerWidth')) <= 375, String(await js('innerWidth')));
    const noKey = await js(`fetch('/api/call',{method:'POST',body:JSON.stringify({name:'phoneCamp',args:[]})}).then(r=>r.status)`); ok('no pairing key: the calls are refused', noKey === 401, String(noKey));
    await click('#tabs .tb-hub'); await wait(300);
    const groups = await js(`[...document.querySelectorAll('#hub .hb-gh')].map(x=>x.textContent).join()`);
    ok('HOME lists CAMP, WHITEBOARD, GUITAR', await vis('#hub [data-go="camp"]') && await vis('#hub [data-go="whiteboard"]') && await vis('#hub [data-go="guitar"]'), groups);
    await shot('p3-more-drawer');

    // ============ CAMP ============
    await click('#hub [data-go="camp"]'); await wait(2500);
    const cp = '[data-page="camp"]';
    ok('CAMP: event name, counts, LIVE stamp', /Sunset/.test(await txt(cp)) && /1\/3/.test(await txt(`${cp} .nt-tiles`)) && /LIVE/.test(await txt(`${cp} .nt-stamp`)), await txt(cp));
    ok('CAMP: laptop text is escaped (no real element made from a camper name or event name)', (await cnt(`${cp} img`)) === 0 && (await cnt(`${cp} b`)) <= (await cnt(`${cp} .cp-r1 b`)) && /<img src=x/.test(await txt(cp)));
    const order = await js(`[...document.querySelectorAll('${cp} .cp-row .cp-r1 span')].map(x=>x.textContent).join('|')`);
    ok('CAMP: arrivals soonest first, a late one flagged, the checked-in one not in ARRIVALS', order.indexOf('<img') < order.indexOf('Ana') && !/Ben/.test(order) && /LATE/.test(await txt(cp)), order);
    ok('CAMP: no contact details on screen', !/SECRETPHONE|555|ana-secret|SECRET NOTE/.test(await txt(cp)));
    ok('CAMP: nothing wider than the phone, tap targets thumb size', await noWide() && await js(`[...document.querySelectorAll('${cp} .cp-chip')].every(b=>b.offsetHeight>=44)`));
    await shot('p3-camp-arrivals');
    await click(`${cp} [data-sub="in"]`); await wait(300);
    ok('CAMP: HERE lists Ben, and says cancelled orders are not listed', /Ben Okafor/.test(await txt(cp)) && /1 cancelled/.test(await txt(cp)));
    await click(`${cp} [data-sub="load"]`); await wait(300);
    ok('CAMP: LOAD LIST has the tents from the plan', /Tent 6p/.test(await txt(cp)) && /Kitchen/.test(await txt(cp)), await txt(cp));
    await shot('p3-camp-load');
    await click(`${cp} [data-sub="req"]`); await wait(300);
    ok('CAMP: ASKS shows urgent, open and done ones', /URGENT/.test(await txt(cp)) && /Extra firewood/.test(await txt(cp)) && /DONE/.test(await txt(cp)) && /Ana Rivera/.test(await txt(cp)));
    await shot('p3-camp-asks');
    await click(`${cp} [data-ev="ev2"]`); await wait(2500);
    ok('CAMP: the second event can be picked', /Winter Gathering/.test(await txt(`${cp} .card`)), await txt(cp));
    await click(`${cp} [data-ev="ev1"]`); await wait(1500); await click(`${cp} [data-sub="wait"]`);
    ok('CAMP: nothing to change (no buttons that write)', !(await vis(`${cp} [data-act]`)) && /VIEW ONLY/.test(await txt(cp)));
    let c1 = campCalls; await wait(16500); ok('CAMP: live, it asks again while shown', campCalls > c1, `${campCalls - c1}`);

    // ============ WHITEBOARD ============
    await js(`PhoneUI.show('whiteboard')`); await wait(2500);
    const wp = '[data-page="whiteboard"]';
    ok('WHITEBOARD: four boards, newest copy first, LIVE', (await cnt(`${wp} .wb-card`)) === 4 && /FESTIVAL LOAD-IN/.test(await txt(`${wp} .wb-card`)) && /LIVE/.test(await txt(`${wp} .nt-stamp`)), await txt(wp));
    ok('WHITEBOARD: a board name with HTML is text, not markup', /Plan <b>B<\/b>/.test(await txt(wp)) && (await cnt(`${wp} .wb-card b`)) === 0);
    ok('WHITEBOARD: the deleted and broken boards are not listed', !/DELETED/.test(await txt(wp)) && !/b-bad/.test(await txt(wp)));
    await shot('p3-wb-list');
    await click(`${wp} [data-open="b:b-load"]`); await wait(2000);
    ok('WHITEBOARD: the board opens with a BACK button and a drawing', await vis(`${wp} .nt-back`) && (await cnt(`${wp} svg rect`)) >= 5, await txt(wp));
    ok('WHITEBOARD: its text is drawn as text, a picture is only a frame (no <image>), no script', /Load-in plan/.test(await js(`document.querySelector('${wp} svg').textContent`)) && (await cnt(`${wp} svg image`)) === 0 && (await cnt(`${wp} svg script`)) === 0 && /PICTURE: stage photo/.test(await js(`document.querySelector('${wp} svg').textContent`)));
    ok('WHITEBOARD: the stamp says when the copy was made', /safety copy from/.test(await txt(wp)));
    ok('WHITEBOARD: it fits the board at first, within the phone', await noWide() && await js(`(()=>{const v=PhoneWhiteboardView.get();return v.z>0.2&&v.z<5&&v.id==='b-load'})()`), JSON.stringify(await js('PhoneWhiteboardView.get()')));
    await shot('p3-wb-board');
    const z0 = await js('PhoneWhiteboardView.get().z');
    await click(`${wp} [data-z="in"]`); ok('WHITEBOARD: + zooms in', (await js('PhoneWhiteboardView.get().z')) > z0 * 1.4);
    await click(`${wp} [data-z="out"]`); await click(`${wp} [data-z="out"]`); ok('WHITEBOARD: - zooms out', (await js('PhoneWhiteboardView.get().z')) < z0);
    await click(`${wp} [data-z="fit"]`); ok('WHITEBOARD: ◱ fits the board again', Math.abs((await js('PhoneWhiteboardView.get().z')) - z0) / z0 < 0.01);
    const ev = (type, id, x, y) => js(`(()=>{const s=document.querySelector('${wp} svg');const r=s.getBoundingClientRect();s.dispatchEvent(new PointerEvent(${JSON.stringify(type)},{pointerId:${id},clientX:r.left+${x},clientY:r.top+${y},bubbles:true,pointerType:'touch'}))})()`);
    const v0 = await js('PhoneWhiteboardView.get()');
    await ev('pointerdown', 1, 100, 100); await ev('pointermove', 1, 140, 130); await ev('pointerup', 1, 140, 130);
    const v1 = await js('PhoneWhiteboardView.get()'); ok('WHITEBOARD: dragging pans', Math.abs(v1.x - v0.x - 40) < 1 && Math.abs(v1.y - v0.y - 30) < 1, JSON.stringify([v0, v1]));
    await ev('pointerdown', 1, 100, 200); await ev('pointerdown', 2, 160, 200); await ev('pointermove', 2, 260, 200); await ev('pointerup', 1, 100, 200); await ev('pointerup', 2, 260, 200);
    ok('WHITEBOARD: pinching zooms', (await js('PhoneWhiteboardView.get().z')) > v1.z * 1.5, `${v1.z} -> ${await js('PhoneWhiteboardView.get().z')}`);
    await shot('p3-wb-zoomed');
    await js('history.back()'); await wait(400);
    ok("WHITEBOARD: the phone's Back returns to the list", await vis(`${wp} .wb-list`));
    await click(`${wp} [data-open="b:b-plan"]`); await wait(1500);
    ok('WHITEBOARD: a second board opens (its own fit)', /two/.test(await js(`document.querySelector('${wp} svg').textContent`)) && (await js('PhoneWhiteboardView.get().id')) === 'b-plan');
    await js('history.back()'); await wait(300);
    fs.rmSync(path.join(wbRoot, 'b-third'), { recursive: true }); // the laptop loses a board after the phone listed it
    await click(`${wp} [data-open="b:b-third"]`); await wait(2500);
    ok('WHITEBOARD: a board gone from the laptop says so, it does not wait for ever', /NOT ON THE LAPTOP ANY MORE/.test(await txt(wp)) && await vis(`${wp} .nt-back`), await txt(wp));
    await js('history.back()'); await wait(300);

    // ============ GUITAR ============
    await js(`PhoneUI.show('guitar')`); await wait(2500);
    const gp = '[data-page="guitar"]';
    ok('GUITAR: the lesson path in stages, LIVE', /FIRST SOUNDS/.test(await txt(gp)) && /Meet your guitar/.test(await txt(gp)) && /LIVE/.test(await txt(`${gp} .nt-stamp`)), await txt(gp));
    ok('GUITAR: says the personal plan stays on the laptop', /on the laptop/.test(await txt(gp)));
    ok('GUITAR: tap targets thumb size, nothing wider than the phone', await noWide() && await js(`[...document.querySelectorAll('${gp} .gt-chip, ${gp} .gt-les')].every(b=>b.offsetHeight>=44)`));
    await shot('p3-guitar-path');
    await click(`${gp} [data-open="l:em-am"]`); await wait(500);
    ok('GUITAR: a lesson shows its chord pictures and steps', (await cnt(`${gp} .gt-ch svg`)) === 2 && (await cnt(`${gp} .gt-steps li`)) >= 3 && /Em/.test(await txt(gp)));
    await shot('p3-guitar-lesson');
    await js('history.back()'); await wait(300);
    await click(`${gp} [data-sub="songs"]`); await wait(300);
    ok('GUITAR: the songs list', (await cnt(`${gp} .gt-les`)) >= 8 && /Amazing Grace/.test(await txt(gp)));
    await click(`${gp} [data-open="s:amazing-grace"]`); await wait(500);
    ok('GUITAR: a song shows chords over the words, and its chord pictures', /Amazing grace/i.test(await txt(`${gp} .gt-song`)) && (await cnt(`${gp} .gt-song .c`)) >= 5 && (await cnt(`${gp} .gt-dia svg`)) >= 3);
    await shot('p3-guitar-song');
    await js('history.back()'); await wait(300);
    await click(`${gp} [data-sub="chords"]`); await wait(300);
    await click(`${gp} [data-root="F#"]`); await click(`${gp} [data-type="m7"]`); await wait(300);
    ok('GUITAR: any chord: F# minor 7 shows shapes', /F#m7/.test(await txt(`${gp} .card`)) && (await cnt(`${gp} .card svg`)) >= 2, await txt(`${gp} .card`));
    await shot('p3-guitar-chords');
    await click(`${gp} [data-sub="tune"]`); await wait(300);
    ok('GUITAR: tunings listed, and it says why there is no listening tuner', /Drop D/.test(await txt(gp)) && /microphone/.test(await txt(gp)));
    await shot('p3-guitar-tuning');

    // live only while shown: nothing is asked once another tab is up
    await js(`PhoneUI.show('notes')`); await wait(500); const a1 = campCalls, a2 = wbCalls, a3 = gtCalls; await wait(21500);
    ok('another tab: none of the three asks the laptop', campCalls === a1 && wbCalls === a2 && gtCalls === a3, `${campCalls - a1} ${wbCalls - a2} ${gtCalls - a3}`);
    await js(`PhoneUI.show('camp')`); await wait(1500); const h1 = campCalls;
    await js(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))`); await wait(16500);
    ok('screen hidden: CAMP stops asking', campCalls === h1, `${campCalls - h1}`);
    await js(`Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))`); await wait(1500);
    ok('back on screen: it asks again', campCalls > h1);

    // ============ laptop off ============
    await js(`PhoneUI.show('whiteboard')`); await wait(1500); await click(`${wp} [data-open="b:b-load"]`); await wait(1500); await js('history.back()'); await wait(300);
    r.stop(); socks.forEach((s) => s.destroy());
    for (let i = 0; i < 60 && await js('PhoneUI.up()'); i++) await wait(1000);
    ok('phone sees the laptop is off', !(await js('PhoneUI.up()')));
    await wait(1500);
    ok('laptop off: WHITEBOARD keeps the list, stamped AS OF', /AS OF/.test(await txt(`${wp} .nt-stamp`)) && (await cnt(`${wp} .wb-card`)) >= 3, await txt(`${wp} .nt-stamp`));
    await click(`${wp} [data-open="b:b-load"]`); await wait(600);
    ok('laptop off: a board opened before still shows (its own saved copy)', (await cnt(`${wp} svg rect`)) >= 5, await txt(wp));
    await shot('p3-wb-laptop-off');
    await js('history.back()'); await wait(300);
    await click(`${wp} [data-open="b:b-fourth"]`); await wait(600);
    ok('laptop off: a board never opened says so plainly (no hang)', /NOT SAVED ON THIS PHONE/.test(await txt(wp)) && await vis(`${wp} .nt-back`), await txt(wp));
    await js('history.back()'); await wait(300);
    await js(`PhoneUI.show('camp')`); await wait(800);
    ok('laptop off: CAMP keeps its last reading, stamped AS OF', /AS OF/.test(await txt(`${cp} .nt-stamp`)) && /Ana Rivera/.test(await txt(cp)), await txt(`${cp} .nt-stamp`));
    await shot('p3-camp-laptop-off');
    await js(`PhoneUI.show('guitar')`); await wait(800);
    ok('laptop off: GUITAR keeps its copy, stamped AS OF', /AS OF/.test(await txt(`${gp} .nt-stamp`)) && /Amazing Grace|Meet your guitar|ROOT|STRINGS|Drop D/.test(await txt(gp)));
    await js(`(()=>{for (const id of ['camp','whiteboard','guitar']){localStorage.removeItem('hs-m-nat-'+id);const s=PhoneNative.get(id).state;s.data=null;s.at=0;s.live=false;s.err='away';PhoneNative.get(id).draw(true)}})()`); await wait(300);
    for (const [id, name] of [['camp', 'CAMP'], ['whiteboard', 'WHITEBOARD'], ['guitar', 'GUITAR']]) { await js(`PhoneUI.show('${id}')`); await wait(200); ok(`laptop off, nothing saved: ${name} shows the not-connected card, with RECONNECT`, /LAPTOP NOT CONNECTED/.test(await txt(`[data-page="${id}"]`)) && await vis(`[data-page="${id}"] [data-nt="reconnect"]`)); }
    await shot('p3-not-connected');

    // an older laptop (no add-ons): the pages are not offered
    const r3 = new Remote({ root: path.join(__dirname, '..'), trustFile: path.join(tmp, 't.json'), api: { perf: wrapped.perf, getState: wrapped.getState } });
    P = PORT + 3; await r3.start(P, KEY, '127.0.0.1'); await js(`localStorage.clear()`); await load('&x=3');
    for (const id of ['camp', 'whiteboard', 'guitar']) { await js(`PhoneUI.show('${id}')`); await wait(2500); ok(`no add-on: ${id.toUpperCase()} says NOT ON THIS LAPTOP`, /NOT ON THIS LAPTOP/.test(await txt(`[data-page="${id}"]`)), await txt(`[data-page="${id}"]`)); }
    await click('#tabs .tb-hub'); await wait(300);
    ok('no add-on: none of the three is on HOME', !(await vis('#hub [data-go="camp"]')) && !(await vis('#hub [data-go="whiteboard"]')) && !(await vis('#hub [data-go="guitar"]')));
    ok('no page errors', !errs.length, errs.join('\n'));
  } catch (e) { bad++; console.log('FAIL ', e.stack); }
  console.log(bad ? `${bad} FAILED of ${n}` : `ALL ${n} PASS`); app.exit(bad ? 1 : 0);
});
