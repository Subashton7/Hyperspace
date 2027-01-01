// gigradarPhone (the phone's GIG DESK feed), real gig radar code on a throwaway data folder with a made-up pipeline.
//   node scripts/test-phone-gig.js
const fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-gig-'));
const { register } = require('../personal/gigradar/main');
let bad = 0, n = 0; const ok = (name, c, x = '') => { n++; if (!c) bad++; console.log(c ? 'ok   ' : 'FAIL ', name, c ? '' : x); };
const api = register({ app: { on() {}, whenReady: () => new Promise(() => {}) }, broadcast() {}, shell: {}, dataDir: dir, snapshot: () => ({}), notify() {} });
(async () => {
  const now = Date.now(), day = 864e5;
  const f = path.join(dir, 'gig-radar', 'state.json');
  const st = JSON.parse(fs.readFileSync(f, 'utf8'));
  const mk = (id, name, stage, gig, extra) => ({ id, kind: 'own', ref: '', name, stage, created: now - 9 * day, stageAt: { [stage]: now - 5 * day }, log: [{ at: now - 5 * day, k: 'sent', t: 'SECRET draft text' }], note: 'PRIVATE NOTE a@b.com', retryAt: 0, show: null, gig: gig || {}, prep: {}, flags: {}, drafts: { first: { body: 'SECRET BODY' } }, ...extra });
  st.deals = { a: mk('a', 'Club Nova', 'replied'), b: mk('b', 'Night Shift', 'booked', { date: '2026-12-19', venue: 'The Loft', fee: 300 }), c: mk('c', 'Old Gig', 'played', { date: '2026-11-20', venue: 'Pier 9', fee: 200, received: 50 }), d: mk('d', 'Cold Bar', 'contacted'), e: mk('e', 'Zed zed@x.com https://x.io/y C:' + String.fromCharCode(92) + 'Users' + String.fromCharCode(92) + 'a', 'replied') };
  fs.writeFileSync(f, JSON.stringify(st));
  const g = api.gigradarPhone();
  ok('all eight stages are there, in order', g.order.join() === 'found,contacted,replied,negotiating,booked,played,paid,passed');
  ok('pipeline holds the made-up deals', g.stages.replied[0].name === 'Club Nova' && g.stages.booked[0].venue === 'The Loft' && g.stages.booked[0].fee === 300);
  ok('money owed is fee minus received', g.stages.played[0].owed === 150, JSON.stringify(g.stages.played));
  ok('quiet days counted', g.stages.contacted[0].days >= 4 && g.stages.contacted[0].days <= 6, JSON.stringify(g.stages.contacted));
  ok('today lists the answer to a reply', g.today.some((a) => a.kind === 'answer' && /Club Nova/.test(a.title)), JSON.stringify(g.today.map((a) => a.title)));
  ok('an e-mail address, link or folder inside a name is cut out', !/zed@|x\.io|Users/.test(JSON.stringify(g)) && g.stages.replied.some((x) => /^Zed/.test(x.name)), JSON.stringify(g.stages.replied));
  const raw = JSON.stringify(g);
  ok('no drafts, notes, e-mail addresses or folders', !/SECRET|PRIVATE|@|hs-gig|drafts|gig-radar/i.test(raw), raw.match(/.{15}(SECRET|PRIVATE|@).{15}/)?.[0]);
  ok('read only: the state file was not changed by asking', JSON.stringify(JSON.parse(fs.readFileSync(f, 'utf8')).deals.a.drafts) === JSON.stringify(st.deals.a.drafts));
  console.log(bad ? `${bad} FAILED of ${n}` : `ALL ${n} PASS`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
