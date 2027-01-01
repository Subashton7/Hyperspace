// OPERATIONS board: where widgets sit. The board is an ORDER, not a set of coordinates: every widget takes the first place
// it fits, reading left to right and top to bottom, so moving one can never leave a hole behind for good. What is left
// between widgets is closed by letting a neighbour stretch into it. No page code in here (scripts/test-opsboard-pack.js
// checks it on its own).
//   list = [{ id, w, h }]  ->  pack() = { at: [{ id, x, y, w, h }], holes: [{ x, y, w, h }], rows }
((root) => {
  // free: enclosed cells (a widget further down in the same column). tail: open cells above the board's bottom edge
  function pack(list, cols, stretch = true) {
    const grid = []; // rows of ids
    const row = (y) => (grid[y] ||= Array(cols).fill(null));
    const open = (x, y, w, h) => { if (x < 0 || y < 0 || x + w > cols) return false; for (let b = y; b < y + h; b++) for (let a = x; a < x + w; a++) if (grid[b]?.[a]) return false; return true; };
    const fill = (r) => { for (let b = r.y; b < r.y + r.h; b++) for (let a = r.x; a < r.x + r.w; a++) row(b)[a] = r.id; };
    const at = list.map((i) => {
      const w = Math.min(cols, i.w), h = i.h;
      for (let y = 0; ; y++) for (let x = 0; x <= cols - w; x++) if (open(x, y, w, h)) { const r = { id: i.id, x, y, w, h }; fill(r); return r; }
    });
    const rows = grid.length;
    const last = Array.from({ length: cols }, (_, x) => { for (let y = rows - 1; y >= 0; y--) if (grid[y][x]) return y; return -1; });
    const gap = (x, y, w, h) => { if (!open(x, y, w, h)) return false; for (let a = x; a < x + w; a++) if (y + h - 1 > last[a]) return false; return true; };
    if (stretch) {
      for (let again = true; again;) {
        again = false;
        for (const r of at) {
          let to = null;
          if (gap(r.x + r.w, r.y, 1, r.h)) to = { ...r, w: r.w + 1 };
          else if (gap(r.x - 1, r.y, 1, r.h)) to = { ...r, x: r.x - 1, w: r.w + 1 };
          else if (gap(r.x, r.y + r.h, r.w, 1)) to = { ...r, h: r.h + 1 };
          else if (gap(r.x, r.y - 1, r.w, 1)) to = { ...r, y: r.y - 1, h: r.h + 1 };
          if (to) { Object.assign(r, to); fill(r); again = true; }
        }
      }
    }
    // what is still free, as a few big boxes
    const seen = new Set(), holes = [], isOpen = (x, y) => x < cols && y < rows && !grid[y][x] && !seen.has(`${x},${y}`);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (!isOpen(x, y)) continue;
      let w = 1, h = 1;
      while (isOpen(x + w, y)) w++;
      while (y + h < rows && Array.from({ length: w }, (_, n) => isOpen(x + n, y + h)).every(Boolean)) h++;
      for (let b = y; b < y + h; b++) for (let a = x; a < x + w; a++) seen.add(`${a},${b}`);
      holes.push({ x, y, w, h, inside: y + h - 1 < last[x] });
    }
    return { at, holes, rows };
  }

  // every different place `item` can take among the others: [{ k (place in the order), me, at, holes, moved }]
  function options(others, item, cols) {
    const base = new Map(pack(others, cols).at.map((r) => [r.id, r])), seen = new Set(), out = [];
    for (let k = 0; k <= others.length; k++) {
      const p = pack([...others.slice(0, k), item, ...others.slice(k)], cols), me = p.at[k];
      const key = p.at.map((r) => `${r.id}:${r.x},${r.y}`).sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      const moved = p.at.reduce((n, r) => { const b = base.get(r.id); return n + (b && (b.x !== r.x || b.y !== r.y) ? 1 : 0); }, 0);
      out.push({ k, me, moved, ...p });
    }
    return out;
  }
  // the option nearest to a point (px,py in cells; a column counts as `wide` rows). `spot` = the corner it should get close to.
  function nearest(opts, { px, py, spot, wide = 4, now = null }) {
    const away = (v, a, b) => (v < a ? a - v : v > b ? v - b : 0);
    const score = (o) => {
      const r = o.me;
      const d = spot ? Math.hypot((r.x - spot.x) * wide, r.y - spot.y)
        : Math.hypot(away(px, r.x, r.x + r.w) * wide, away(py, r.y, r.y + r.h)) + 0.25 * Math.hypot((r.x + r.w / 2 - px) * wide, r.y + r.h / 2 - py);
      return d + o.holes.filter((h) => h.inside).length * 0.5 + o.moved * 0.02 - (o === now ? 0.4 : 0); // stays put unless another place is clearly better
    };
    let best = null, low = Infinity;
    for (const o of opts) { const s = score(o); if (s < low) { low = s; best = o; } }
    return best;
  }
  const api = { pack, options, nearest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.hsBoardPack = api;
})(typeof window === 'undefined' ? globalThis : window);
