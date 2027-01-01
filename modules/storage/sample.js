// A made-up laptop for demo.html and test.js (never loaded by the app): two drives, scans and moves that only pretend.
(() => {
  const G = 2 ** 30, f = (n, gb, t) => ({ n, s: Math.round(gb * G), t });
  const d = (n, k, r = []) => { const rr = r.map(([t, gb, c]) => [t, Math.round(gb * G), c]); return { n, s: k.reduce((a, x) => a + x.s, 0) + rr.reduce((a, x) => a + x[1], 0), c: k.reduce((a, x) => a + (x.t === undefined ? x.c : 1), 0) + rr.reduce((a, x) => a + x[2], 0), k: k.sort((a, b) => b.s - a.s), r: rr }; };
  const clips = (p, n, gb) => Array.from({ length: n }, (_, i) => f(`${p}_${String(i + 1).padStart(2, '0')}.mov`, gb * (1.6 - i / n), 0));
  const C = () => d('C:\\', [
    d('Users', [d('sam', [
      d('Videos', [d('Tunnel loops', clips('Tunnel', 14, 1.7)), d('Set recordings', [f('Warehouse night.mp4', 14.2, 0), f('Rooftop.mp4', 8.1, 0)]), f('Screen capture.mp4', 3.4, 0)], [[0, 1.1, 38]]),
      d('Downloads', [f('Big installer.exe', 5.2, 3), f('Sample pack.zip', 4.8, 5), f('Linux.iso', 4.4, 5), d('Old zips', [f('Pack A.zip', 2.2, 5), f('Pack B.zip', 1.9, 5)])], [[5, 1.5, 61], [4, 0.6, 240]]),
      d('Music', [d('Library', [d('Bass', [], [[2, 9.8, 1420]]), d('Halftime', [], [[2, 6.1, 880]]), d('Ambient', [], [[2, 3.3, 410]])]), d('Projects', [f('Live set.als', 0.3, 2)], [[2, 5.6, 7300]])]),
      d('Pictures', [d('Phone', [], [[1, 11.4, 5210], [0, 4.2, 180]]), d('Flyers', [f('Poster.psd', 1.2, 1)], [[1, 0.9, 140]])]),
      d('Documents', [], [[4, 2.4, 3100]]),
      d('AppData', [d('Local', [], [[6, 21, 90211], [3, 12.5, 14022]]), d('Roaming', [], [[4, 3.1, 20110], [6, 4.4, 8400]])]),
    ])]),
    d('Windows', [d('WinSxS', [], [[3, 9.4, 61000]]), d('System32', [], [[3, 7.6, 21000], [6, 2.2, 4000]])]),
    d('Program Files', [d('Studio', [], [[3, 8.8, 9000]]), d('Editor', [], [[3, 5.1, 4100], [4, 0.8, 6000]])]),
    f('hiberfil.sys', 12.7, 3), f('pagefile.sys', 6, 3),
  ]);
  const E = () => d('E:\\', [
    d('Visuals', [d('Pack one', clips('Pack1', 10, 3.2)), d('Pack two', clips('Pack2', 16, 1.5)), d('Pack three', clips('Pack3', 7, 2.4))]),
    d('SteamLibrary', [d('steamapps', [d('common', [d('Space game', [], [[3, 31, 900]]), d('Strategy game', [], [[3, 42, 2100]])])])]),
    d('Videos', [d('2025', clips('Trip', 8, 1.9))]), d('Archive', [f('Phone backup.zip', 11, 5)], [[1, 6.5, 2300]]),
  ]);
  const hs_ = (L) => {
    const map = (root, size, tree, extra) => ({ root, label: extra.label, size: size * G, free: size * G - tree.s - extra.lost * G, at: Date.now() - extra.ago * 60e3, whole: true, links: [], tree });
    const maps = { 'C:': map('C:\\', 476, C(), { label: 'Laptop', lost: 21, ago: 12 }), 'E:': map('E:\\', 932, E(), { label: 'Storage', lost: 0.2, ago: 12 }) };
    const env = { home: ['C:', 'Users', 'sam'].join('\\'), system: 'C:', keep: [], points: [] }, on = [], moves = [], calls = []; let move = null, plan = null, n = 0;
    const tell = (e) => on.forEach((f_) => f_(JSON.parse(JSON.stringify(e))));
    const make = (pairs, undo) => {
      const items = [], refused = [];
      for (const { from, to } of pairs) { const a = maps[L.drive(from)], node = L.find(a.tree, a.root, from), why = L.whyNot(from, env) || (!node && 'It is not there any more.'); if (why) refused.push({ from, why }); else items.push({ from, to, bytes: node.s, files: L.files(node), dir: !L.isFile(node) }); }
      if (!items.length) return { refused, items };
      const bytes = items.reduce((t, i) => t + i.bytes, 0), a = maps[L.drive(items[0].from)], b = maps[L.drive(items[0].to)], full = Math.max(0, bytes + (L.drive(items[0].to) === 'C:' ? 15 : 1) * G - b.free);
      plan = { ticket: 't' + ++n, items, undo };
      return { items, refused, bytes, files: 0, frees: bytes, from: L.drive(items[0].from), to: L.drive(items[0].to), fromFree: a.free, toFree: b.free, canLink: !undo && items.some((i) => i.dir), undo, ...(full ? { full } : { ticket: plan.ticket }) };
    };
    const api = {
      storageState: () => ({ env, move, cutOff: 0, moves, drives: Object.entries(maps).map(([id, m]) => ({ id, size: m.size, free: m.free, system: id === 'C:', label: m.label, at: m.at, stale: false, scan: m.scan || null })) }),
      storageMap: (id) => (maps[id].at ? maps[id] : null),
      storageScan: (id) => { const m = maps[id]; m.scan = { files: 0, bytes: 0, top: [] }; let i = 0; const t = setInterval(() => { i++; if (i > 6) { clearInterval(t); m.scan = null; m.at = Date.now(); return tell({ scanned: id, error: '' }); } m.scan = { files: Math.round(m.tree.c * i / 6), bytes: m.tree.s * i / 6, top: [] }; tell({ scan: id, ...m.scan }); }, 250); return true; },
      storageScanStop: () => true,
      storagePlan: (paths, to, folder) => make(L.outer(paths).map((from) => ({ from, to: folder ? L.join(folder, L.parts(from).pop()) : L.destFor(from, to, env) })), null),
      storageUndo: (id) => make(moves.find((m) => m.id === id).items.filter((i) => i.ok && !i.undone).map((i) => ({ from: i.to, to: i.from })), id),
      storageGo: (ticket, opts) => {
        const p = plan; if (!p || p.ticket !== ticket) throw new Error('That was too long ago. Pick the move again.'); plan = null;
        const total = p.items.reduce((t, i) => t + i.bytes, 0), a = maps[L.drive(p.items[0].from)], b = maps[L.drive(p.items[0].to)]; let i = 0;
        move = { moved: 0, total, now: L.parts(p.items[0].from).pop(), from: L.drive(p.items[0].from), to: L.drive(p.items[0].to) };
        const end = (stopped) => {
          clearInterval(move.t); move = null;
          if (!stopped) { for (const x of p.items) { const node = L.takeOut(a.tree, a.root, x.from); L.putIn(b.tree, b.root, x.to, node); a.free += x.bytes; b.free -= x.bytes; } if (p.undo) moves.find((m) => m.id === p.undo).items.forEach((x) => { x.undone = true; }); moves.unshift({ id: 'm' + ++n, at: Date.now(), undo: p.undo, state: 'done', items: p.items.map((x) => ({ ...x, ok: true, link: !!(opts && opts.link) })) }); }
          tell({ moved: { done: stopped ? 0 : p.items.length, of: p.items.length, bytes: stopped ? 0 : total, error: '', stopped, left: false, undo: !!p.undo } });
        };
        Object.defineProperty(move, 't', { value: setInterval(() => { i++; if (i > 20) return end(false); move.moved = (total * i) / 20; tell({ move }); }, 110) }); Object.defineProperty(move, 'end', { value: end }); tell({ move }); return true;
      },
      storageCancel: () => { if (move) move.end(true); return true; }, storagePick: (d_) => d_ + '\\Archive', storageTidy: () => [],
    };
    return { api, maps, calls, on: (ev, f_) => { if (ev === 'storage') on.push(f_); }, call: async (name, ...a) => { calls.push([name, ...a]); return JSON.parse(JSON.stringify(api[name](...a) ?? null)); } };
  };
  const out = { hs: hs_ };
  if (typeof module !== 'undefined' && module.exports) module.exports = out; else window.StorageSample = out;
})();
