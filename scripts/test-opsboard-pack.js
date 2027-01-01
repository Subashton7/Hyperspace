// node scripts/test-opsboard-pack.js   The OPERATIONS board's packing, on its own: thousands of random boards and moves.
const { pack, options, nearest } = require('../renderer/opsboard-pack.js');
const DIM = [[1, 2], [2, 2], [1, 4], [4, 2], [2, 4], [4, 4], [4, 8], [4, 1]];
let seed = 7; const rnd = (n) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
let boards = 0, inside = 0, worst = 0; const bad = [];
const check = (p, list, cols, what) => {
  const used = new Set();
  for (const r of p.at) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    const k = `${x},${y}`; if (used.has(k) || x < 0 || x >= cols || y < 0) bad.push(`${what}: overlap or outside at ${k}`); used.add(k);
  }
  if (p.at.length !== list.length) bad.push(`${what}: a widget was lost`);
  for (const r of p.at) { const i = list.find((a) => a.id === r.id); if (r.w < Math.min(cols, i.w) || r.h < i.h) bad.push(`${what}: ${r.id} is smaller than its size`); }
  for (const h of p.holes) for (let y = h.y; y < h.y + h.h; y++) for (let x = h.x; x < h.x + h.w; x++) used.add(`${x},${y}`);
  if (used.size !== p.rows * cols) bad.push(`${what}: ${p.rows * cols - used.size} cells are neither a widget nor a box to fill`);
};
for (let n = 0; n < 1500; n++) {
  const cols = n % 4 ? 4 : 2, list = Array.from({ length: 1 + rnd(16) }, (_, i) => { const [w, h] = DIM[rnd(DIM.length)]; return { id: `w${i}`, w, h }; });
  const p = pack(list, cols); boards++; check(p, list, cols, `board ${n}`);
  if (p.holes.some((h) => h.inside)) inside++;
  const item = list[rnd(list.length)], others = list.filter((i) => i !== item), t = process.hrtime.bigint(), o = options(others, item, cols);
  worst = Math.max(worst, Number(process.hrtime.bigint() - t) / 1e6);
  for (const x of o) { boards++; check(x, list, cols, `move in ${n}`); }
  // asking for the place it already has keeps it there
  const now = pack(list, cols).at.find((r) => r.id === item.id), pick = nearest(o, { spot: now });
  if (Math.abs(pick.me.x - now.x) * 4 + Math.abs(pick.me.y - now.y) > 1) bad.push(`board ${n}: ${item.id} jumped from ${now.x},${now.y} to ${pick.me.x},${pick.me.y}`);
}
console.log(`${boards} layouts checked · ${inside} of 1500 boards kept a hole between widgets · slowest set of moves ${worst.toFixed(1)} ms · ${bad.length} problems`);
bad.slice(0, 10).forEach((b) => console.log(' ', b));
process.exit(bad.length ? 1 : 0);
