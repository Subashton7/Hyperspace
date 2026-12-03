// SET PREP store check (src/crate-prep.js), no Electron: stars / tags / note per track, older changes never win,
// bad input refused, a renamed folder track keeps its prep, the file survives damage.   node scripts/test-crate-prep.js
const fs = require('fs');
const os = require('os');
const path = require('path');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log(`PASS  ${m}`); } else { fail++; console.log(`FAIL  ${m}`); } };
const throws = (fn, re, m) => { try { fn(); ok(false, m); } catch (e) { ok(re.test(e.message), `${m} (${e.message})`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-prep-'));
const file = path.join(tmp, 'crate-prep.json');
let clock = 1_000_000;
const P = () => require('../src/crate-prep')({ file, now: () => clock });

let p = P();
let r = p.set('123', { stars: 4, tags: ['Warmup', 'warmup', '  Peak  Time ', ''], note: 'mix out at the second drop' }, clock - 10);
ok(r.stars === 4 && r.tags.join(',') === 'warmup,peak time' && r.note === 'mix out at the second drop', 'set stars, tags (cleaned, no doubles), note');
r = p.set('123', { stars: 2 }, clock - 100);
ok(r.stars === 4, 'an older change (made earlier on an offline phone) does not win');
r = p.set('123', { stars: 5 }, clock + 999999);
ok(r.stars === 5 && p._data().tracks['123'].at.s === clock, 'a phone clock in the future counts as now');
r = p.set('123', { note: 'a' });
ok(r.note === 'a' && r.stars === 5 && r.tags.length === 2, 'one field changes, the others stay');
throws(() => p.set('123', { stars: 7 }), /0 to 5/, 'stars over 5 refused');
throws(() => p.set('123', { tags: 'x' }), /bad tags/, 'tags not a list refused');
throws(() => p.set('123', { tags: Array.from({ length: 13 }, (_, i) => `t${i}`) }), /at most 12/, '13 tags refused');
throws(() => p.set('', { stars: 1 }), /no such track/, 'no id refused');
throws(() => p.set('a\nb', { stars: 1 }), /no such track/, 'id with control characters refused');
throws(() => p.set('__proto__', { stars: 1, note: 'x' }), /no such track/, '__proto__ as an id refused');
ok(({}).s === undefined && ({}).at === undefined, 'nothing leaked onto shared objects');
r = p.set('456', { note: 'x'.repeat(5000), tags: ['<script>'] });
ok(r.note.length === 2000 && r.tags[0] === 'script', 'note capped at 2000, < > dropped from tags');
p.set('789', { stars: 3 }); p.set('789', { stars: 0 });
ok(!('789' in p._data().tracks), 'cleared back to nothing: the entry goes');

// CRATE gets them on the library's tracks; a renamed folder track (new id, same name + size) keeps its prep
p.set('fOLD', { stars: 3, tags: ['dub'] }, undefined, 'Song.mp3|1234');
const keyOf = (t) => (t.path ? `${path.basename(t.path)}|${t.size}` : null);
const tracks = [{ id: '123' }, { id: 'fNEW', path: 'C:/Music/Moved/Song.mp3', size: 1234 }, { id: '999', stars: 4 }];
p.merge(tracks, keyOf);
ok(tracks[0].stars === 5 && tracks[0].tags.includes('warmup') && tracks[0].note === 'a', 'merge: stars / tags / note on the track');
ok(tracks[1].stars === 3 && !p._data().tracks.fOLD && p._data().tracks.fNEW, 'renamed folder track: prep moved to its new id');
ok(!('stars' in tracks[2]), 'a track without prep gets nothing (old values cleared)');
ok(p.tags()[0].tag === 'warmup' || p.tags().some((t) => t.tag === 'dub'), 'tag list with counts');

// saved, read back; a damaged file falls back to the copy before
p.saveNow();
ok(P().get('123').stars === 5, 'read back from the file');
p.set('123', { stars: 1 }); p.saveNow();
fs.writeFileSync(file, '{ broken');
ok(P().get('123').stars === 5, 'damaged file: the copy from the save before is used');

console.log(`\n${pass}/${pass + fail} passed`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
