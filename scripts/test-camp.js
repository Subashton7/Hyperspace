// Tests for the CAMP add-on (personal/camp): rules, CSV import, safety (journal, backups, self-repair). Made-up campers only.
// Run: node scripts/test-camp.js
const fs = require('fs'); const os = require('os'); const path = require('path');
const L = require('../personal/camp/logic.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const throws = (fn, m) => { try { fn(); fail++; console.log('FAIL (no throw)', m); } catch { pass++; } };

// ---------- rules ----------
let s = L.empty();
s = L.apply(s, { type: 'eventAdd', id: 'e1', name: 'Test Fest', site: { w: 100, h: 60 } });
s = L.apply(s, { type: 'camperAdd', id: 'c1', eventId: 'e1', name: 'Alex Rivera', orderId: '#1001', phone: '555-0101', party: 2 });
s = L.apply(s, { type: 'camperAdd', id: 'c2', eventId: 'e1', name: 'Sam Lee', orderId: '1002', email: 'sam@example.com' });
ok(s.campers[0].orderId === '1001', 'order # normalised');
throws(() => L.apply(s, { type: 'camperAdd', eventId: 'e1' }), 'no name and no order');
throws(() => L.apply(s, { type: 'camperAdd', eventId: 'nope', name: 'x' }), 'unknown event');
throws(() => L.apply(s, { type: 'bogus' }), 'unknown action');
let t = L.tally(s, 'e1');
ok(t.orders === 2 && t.people === 3 && t.needsSpot === 2 && t.checkedIn === 0, 'tally basic');
s = L.apply(s, { type: 'layout', id: 'e1', side: 'plan', items: [{ id: 't1', type: 'tent2', x: 10, y: 10 }, { id: 'tr', type: 'tree', x: 12, y: 12 }] });
ok(L.clashes(s.events[0].plan).length === 1, 'tent on a tree clashes');
s = L.apply(s, { type: 'assign', id: 'c1', spotId: 't1' });
s = L.apply(s, { type: 'assign', id: 'c2', spotId: 't1' });
t = L.tally(s, 'e1');
ok(t.onMap === 2 && t.flags.some((f) => f.kind === 'overfull'), 'over-full tent flagged (3 people, 2 beds)');
throws(() => L.apply(s, { type: 'assign', id: 'c1', spotId: 'zzz' }), 'assign to missing spot');
s = L.apply(s, { type: 'startSetup', id: 'e1' });
ok(s.events[0].live.length === 2 && s.events[0].live[0].id === 't1', 'setup copies plan with same ids');
throws(() => L.apply(s, { type: 'startSetup', id: 'e1' }), 'second setup refused');
// remove the tent from the live map: both campers must show up as needing a spot, never vanish
s = L.apply(s, { type: 'layout', id: 'e1', side: 'live', items: [{ id: 'tr', type: 'tree', x: 12, y: 12 }] });
t = L.tally(s, 'e1');
ok(t.needsSpot === 2 && t.flags.filter((f) => f.kind === 'lostSpot').length === 2, 'removed spot -> lostSpot flags');
ok(s.events[0].plan.length === 2, 'plan untouched by on-site edits');
// plan edits after setup don't strip spots
s = L.apply(s, { type: 'layout', id: 'e1', side: 'live', items: [{ id: 't9', type: 'tent4', x: 40, y: 10 }] });
s = L.apply(s, { type: 'assign', id: 'c1', spotId: 't9' });
s = L.apply(s, { type: 'layout', id: 'e1', side: 'plan', items: [] });
ok(s.campers.find((c) => c.id === 'c1').spotId === 't9', 'plan edit after setup keeps on-site spots');
s = L.apply(s, { type: 'checkIn', id: 'c1' });
s = L.apply(s, { type: 'cancel', id: 'c2', reason: 'refund' });
throws(() => L.apply(s, { type: 'checkIn', id: 'c2' }), 'cancelled cannot check in');
t = L.tally(s, 'e1');
ok(t.orders === 1 && t.cancelled === 1 && t.checkedIn === 1, 'cancel keeps the record, counts move');
ok(s.campers.length === 2, 'nothing deleted');
s = L.apply(s, { type: 'restore', id: 'c2' });
ok(L.tally(s, 'e1').orders === 2, 'restore');
s = L.apply(s, { type: 'camperAdd', id: 'c3', eventId: 'e1', name: 'alex  rivera', orderId: '1001' });
t = L.tally(s, 'e1');
ok(t.flags.some((f) => f.kind === 'dupOrder') && t.flags.some((f) => f.kind === 'dupName'), 'duplicates flagged');
ok(L.overlaps({ x: 0, y: 0, w: 10, h: 2, rot: 90 }, { x: 4, y: -3, w: 2, h: 2, rot: 0 }), 'rotated overlap');
ok(!L.overlaps({ x: 0, y: 0, w: 10, h: 2, rot: 0 }, { x: 0, y: 5, w: 2, h: 2, rot: 0 }), 'no overlap');

// ---------- v2: zones, safety gaps, auto-assign, packing list, requests, check-out, old saves ----------
let v = L.empty();
v = L.apply(v, { type: 'eventAdd', id: 'e2', name: 'Two', site: { w: 100, h: 60 }, settings: { spacing: 4 } });
v = L.apply(v, { type: 'layout', id: 'e2', side: 'plan', items: [
  { id: 'a', type: 'tent4', x: 0, y: 0 }, { id: 'b', type: 'tent4', x: 12, y: 0 }, { id: 'c', type: 'tent2', x: 40, y: 0 },
  { id: 'z', type: 'zone', pts: [[60, 0], [80, 0], [70, 20]], label: 'Mud' }, { id: 'k', type: 'kitchen', x: 70, y: 2 },
  { id: 'cu', type: 'custom', x: 0, y: 30, w: 12, h: 12, beds: 3, label: 'Yurt', color: '#93B77A' }] });
const ev2 = v.events[0];
ok(ev2.plan.find((i) => i.id === 'z').w === 20 && ev2.plan.find((i) => i.id === 'z').h === 20, 'zone bbox from points');
ok(ev2.plan.find((i) => i.id === 'cu').color === '#93b77a' && L.bedsOf(ev2.plan.find((i) => i.id === 'cu')) === 3, 'custom piece colour + beds');
ok(L.clashes(ev2.plan).some((p) => p.includes('z') && p.includes('k')), 'kitchen on a drawn zone clashes');
ok(L.tooClose(ev2.plan, 4).some((p) => p.includes('a') && p.includes('b')), 'tents 2 ft apart break a 4 ft gap');
ok(!L.tooClose(ev2.plan, 4).some((p) => p.includes('c')), 'far tent is fine');
ok(L.tally(v, 'e2').flags.some((f) => f.kind === 'spacing'), 'gap flagged in tally');
v = L.apply(v, { type: 'camperAdd', id: 'p1', eventId: 'e2', name: 'Big Group', party: 4, phone: '1' });
v = L.apply(v, { type: 'camperAdd', id: 'p2', eventId: 'e2', name: 'Duo', party: 2, phone: '1' });
v = L.apply(v, { type: 'camperAdd', id: 'p3', eventId: 'e2', name: 'Trio', party: 3, phone: '1' });
v = L.apply(v, { type: 'camperAdd', id: 'p4', eventId: 'e2', name: 'Huge', party: 9, phone: '1' });
const aa = L.planAutoAssign(v, 'e2');
ok(aa.moves.find((m) => m.id === 'p2').spotId === 'c', 'duo gets the 2-bed tent (tightest fit)');
ok(aa.moves.find((m) => m.id === 'p3').spotId === 'cu', 'trio gets the 3-bed yurt');
ok(aa.left.includes('p4'), 'nobody fits 9: left over, not forced');
for (const m of aa.moves) v = L.apply(v, { type: 'assign', id: m.id, spotId: m.spotId });
ok(L.tally(v, 'e2').needsSpot === 1, 'only the 9 still needs a spot');
const pl = L.packList(v.events[0]);
ok(pl.find((r) => r.key === 'tent4').need === 2 && !pl.some((r) => r.key === 'zone'), 'packing list counts map pieces, not ground');
ok(pl.some((r) => r.key === 'custom:Yurt'), 'custom piece on the packing list');
v = L.apply(v, { type: 'gearAdd', id: 'e2', gearId: 'g1', name: 'Chairs', need: 12 });
v = L.apply(v, { type: 'gearSet', id: 'e2', key: 'g1', field: 'packed', value: 10 });
v = L.apply(v, { type: 'gearSet', id: 'e2', key: 'tent4', field: 'loaded', value: 2 });
const pl2 = L.packList(v.events[0]);
ok(pl2.find((r) => r.key === 'g1').packed === 10 && pl2.find((r) => r.key === 'tent4').loaded === 2, 'gear counts saved');
throws(() => L.apply(v, { type: 'gearSet', id: 'e2', key: 'tent4', field: 'need', value: 5 }), 'map rows: need comes from the map');
ok(/"Chairs","12","10"/.test(L.gearCsv(v.events[0])), 'packing list sheet');
v = L.apply(v, { type: 'startSetup', id: 'e2' });
ok(v.events[0].live.every((i) => i.state === 'todo'), 'setup starts as not up');
const lv = v.events[0].live.map((i) => (i.id === 'a' ? { ...i, state: 'up' } : i.id === 'b' ? { ...i, state: 'ok' } : i));
v = L.apply(v, { type: 'layout', id: 'e2', side: 'live', items: lv });
const tv = L.tally(v, 'e2');
ok(tv.built === 2 && tv.inspected === 1 && tv.buildable === 5, 'setup progress counts (ground and zones not counted): ' + tv.built + '/' + tv.buildable);
ok(L.packList(v.events[0]).find((r) => r.key === 'tent4').up === 2, 'packing list sees what is set up');
throws(() => L.apply(v, { type: 'checkOut', id: 'p1' }), 'cannot check out before check-in');
v = L.apply(v, { type: 'checkIn', id: 'p1' }); v = L.apply(v, { type: 'checkOut', id: 'p1' });
ok(L.tally(v, 'e2').checkedOut === 1, 'check-out counted');
v = L.apply(v, { type: 'reqAdd', reqId: 'r1', eventId: 'e2', camperId: 'p1', kind: 'damage', text: 'Zip broken', urgent: true });
throws(() => L.apply(v, { type: 'reqAdd', eventId: 'e2', text: '' }), 'empty request refused');
ok(L.tally(v, 'e2').urgentOpen === 1, 'urgent request counted');
v = L.apply(v, { type: 'reqDone', reqId: 'r1', note: 'swapped tent' });
ok(L.tally(v, 'e2').requestsOpen === 0 && v.requests.length === 1, 'done request kept, not deleted');
v = L.apply(v, { type: 'camperEdit', id: 'p2', eta: '2020-01-01T10:00', tags: ['VIP', 'Dietary'] });
ok(L.tally(v, 'e2').flags.some((f) => f.kind === 'late' && f.ids[0] === 'p2'), 'late arrival flagged');
ok(v.campers.find((c) => c.id === 'p2').tags.length === 2, 'tags saved');
const old = { version: 1, seq: 3, events: [{ id: 'o', name: 'Old', site: { w: 50, h: 50, north: 0 }, plan: [], live: [] }], campers: [{ id: 'oc', eventId: 'o', name: 'X', status: 'booked', party: 1 }] };
const up = L.apply(old, { type: 'checkIn', id: 'oc' });
ok(up.requests.length === 0 && up.events[0].settings.grid === 1 && Array.isArray(up.campers[0].tags), 'version 1 saves upgrade cleanly');

// ---------- CSV import (store export: one row per item, "Name" = order number) ----------
const store = 'Name,Email,Financial Status,Lineitem quantity,Lineitem name,Billing Name,Billing Phone,Cancelled at\n' +
  '#1001,alex@example.com,paid,1,"Instant Camp, Bass Canyon",Alex Rivera,555-0101,\n' +
  '#1001,,,2,Extra chair,,,\n' +
  '#1003,jo@example.com,paid,1,Dream Camp,"Jo ""JJ"" Park",555-0103,\n' +
  '#1004,kim@example.com,refunded,1,Dream Camp,Kim Ode,,2026-11-01\n' +
  '#1002,sam@example.com,refunded,1,Dream Camp,Sam Lee,,2026-11-02\n';
const r = L.readOrders(store);
ok(r.rows.length === 4, 'grouped by order: ' + r.rows.length);
const o1 = r.rows.find((x) => x.orderId === '1001');
ok(o1 && o1.name === 'Alex Rivera' && /Instant Camp, Bass Canyon; Extra chair x2/.test(o1.package), 'items joined: ' + (o1 && o1.package));
ok(r.rows.find((x) => x.orderId === '1003').name === 'Jo "JJ" Park', 'quoted quotes');
const plan = L.planImport(s, 'e1', r.rows);
ok(plan.add.length === 1 && plan.add[0].orderId === '1003', 'only the new, live order is added');
ok(plan.have.length === 2, 'existing orders left alone');
ok(plan.cancelledInStore.length === 2 && plan.cancelledInStore.some((x) => x.camper && x.camper.id === 'c2'), 'store cancellations found');
const simple = L.readOrders('Name,Phone,Package\nPat Doe,555,Instant\n,,\n');
ok(simple.rows.length === 1 && simple.rows[0].name === 'Pat Doe' && !simple.rows[0].orderId, 'plain sheet: Name is the camper');
ok(L.readOrders('foo,bar\n1,2\n').problems.length === 1, 'unknown header reported');
ok(/"Alex Rivera"/.test(L.toCsv(s, 'e1')), 'csv out');

// ---------- safety: journal, backups, self-repair (main.js with a fake app) ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'camp-test-'));
const fakeApp = { getPath: (k) => path.join(tmp, k) };
const mkMain = () => { delete require.cache[require.resolve('../personal/camp/main.js')]; return require('../personal/camp/main.js').register({ app: fakeApp, broadcast: () => {}, shell: {}, dataDir: tmp, snapshot: true }); };
let api = mkMain();
ok(api.campDo({ type: 'eventAdd', id: 'e1', name: 'Safe Fest' }).ok, 'main: event');
for (let i = 0; i < 5; i++) api.campDo({ type: 'camperAdd', id: 'k' + i, eventId: 'e1', name: 'Camper ' + i });
ok(api.campDo({ type: 'nope' }).ok === false, 'main: bad action refused');
const DIR = path.join(tmp, 'camp');
ok(fs.readFileSync(path.join(DIR, 'journal.jsonl'), 'utf8').trim().split('\n').length === 6, 'journal has every change');
ok(api.campBackups().length >= 1, 'a backup exists');
ok(fs.existsSync(path.join(DIR, 'mirror-test', 'camp-latest.json')), 'mirror copy written');
// crash between journal and save: journal has a change the file does not
fs.appendFileSync(path.join(DIR, 'journal.jsonl'), JSON.stringify({ seq: 7, t: 'x', a: { type: 'camperAdd', id: 'late', eventId: 'e1', name: 'Late Arrival' } }) + '\n');
api = mkMain();
ok(api.campLoad().state.campers.some((c) => c.id === 'late'), 'replays journal lines the file missed');
// the file is destroyed: rebuilt from backup + journal
fs.writeFileSync(path.join(DIR, 'camp.json'), '{ broken');
api = mkMain();
const st = api.campLoad();
ok(st.state.campers.length === 6 && st.report.repaired, 'rebuilt after a broken file: ' + st.state.campers.length);
ok(fs.readdirSync(DIR).some((f) => f.startsWith('camp-broken-')), 'broken file kept aside');
// restore an old backup: current state is backed up first, nothing lost
const before = api.campBackups().length;
const oldest = api.campBackups().slice(-1)[0].file;
const rr = api.campRestore(oldest);
ok(rr.ok && api.campBackups().length > before, 'restore makes a backup first');
api = mkMain();
ok(api.campLoad().state.seq === rr.state.seq, 'restore survives a restart');
ok(api.campRestore('../evil.json').ok === false, 'restore refuses odd names');
fs.rmSync(tmp, { recursive: true, force: true });

console.log(`camp: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
