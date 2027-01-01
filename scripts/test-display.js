// DISPLAY: node scripts/test-display.js. Parsing, the read-only lock, then one real READ of the connected screens (never a write).
const assert = require('assert');
const { attach, tidy, capValues } = require('../src/display');
const caps = '(prot(monitor)type(LCD)model(X)cmds(01 02 03)vcp(02 04 10 12 14(05 08) 60(01 0F 11) 62 D6(01 04 05) DC(00 02))mccs_ver(2.1))';
assert.deepStrictEqual(capValues(caps, '60'), [1, 15, 17]);
assert.deepStrictEqual(capValues(caps, 'D6'), [1, 4, 5]);
const t = tidy({ key: 'A/B', kind: 'ddc', name: 'M', brightness: [40, 80], input: [17, 18], power: [1, 5], caps });
assert.strictEqual(t.brightness, 50); assert.strictEqual(t.contrast, null); assert.strictEqual(t.input.list[2].name, 'HDMI'); assert.strictEqual(t.power, true);
(async () => {
  const d = attach({ readOnly: true });
  assert.strictEqual(d.api.displaySet('X/Y', 'brightness', 5).ok, false);
  assert.strictEqual(d.api.displayOff().readOnly, true);
  const t0 = Date.now(), q = await d.api.displayList(); console.log(`quick read in ${Date.now() - t0} ms`, q.screens?.map((s) => [s.name, s.brightness]));
  const r = await d.api.displayList(true);
  console.log(`read in ${Date.now() - t0} ms`, JSON.stringify(r, null, 1));
  for (const s of r.screens || []) if (s.brightness != null) assert.strictEqual(d.api.displaySet(s.key, 'brightness', s.brightness).readOnly, true);
  d.stop(); console.log('display: ok');
})().catch((e) => { console.error(e); process.exit(1); });
