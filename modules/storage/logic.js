// STORAGE module, the rules without any screen or disk: what may be moved and where to, the box layout, keeping the map
// right after a move. Loads in the page (window.StorageLogic) and in Node (main.js, test.js).
(() => {
  // same order as the types in core/DiskScan.cs. Colours checked for colour-blind readers on the app's dark panel.
  const TYPES = [
    { label: 'Video', color: '#d55181' },
    { label: 'Pictures', color: '#3987e5' },
    { label: 'Music and sound', color: '#9085e9' },
    { label: 'Programs and games', color: '#c98500' },
    { label: 'Documents and code', color: '#199e70' },
    { label: 'Zips and installers', color: '#d95926' },
    { label: 'Everything else', color: '#6d7a72' },
  ];
  const GB = 2 ** 30, MB = 2 ** 20;
  const size = (b) => (b >= 1000 * GB ? (b / GB / 1024).toFixed(2) + ' TB' : b >= 100 * GB ? Math.round(b / GB) + ' GB' : b >= GB ? (b / GB).toFixed(1) + ' GB' : b >= MB ? Math.round(b / MB) + ' MB' : b > 0 ? '1 MB or less' : '0 MB');

  // ---------- paths (Windows ones, always with backslashes) ----------
  const join = (a, b) => (a.endsWith('\\') ? a + b : a + '\\' + b);
  const parts = (p) => p.split('\\').filter(Boolean);
  const drive = (p) => p.slice(0, 2).toUpperCase();
  const within = (p, dir) => { const a = p.toLowerCase().replace(/\\+$/, ''), b = dir.toLowerCase().replace(/\\+$/, ''); return a === b || a.startsWith(b + '\\'); };
  const NICE = /^[a-z]:\\(?!.*(^|\\)\.\.?(\\|$))[^/:*?"<>|\x00-\x1f]+$/i;

  // ---------- what may be moved ----------
  // An allow-list: on the Windows drive only things in your own folders, and things on the other drives. Everything else stays: programs and
  // Windows look for it exactly where it is. env = { home, system: 'C:', keep: [HYPERSPACE's own folders], points: [folders its settings name] }
  // -> '' (fine) or the reason why not
  const SHELL = /^(desktop|documents|downloads|music|pictures|videos|favorites|links|contacts|searches|saved games|3d objects)$/i;
  const SYSTEM_TOP = /^(\$.*|windows.*|program files.*|programdata|recovery|perflogs|users|documents and settings|system volume information|boot|efi|efstmpwp|config\.msi|msocache|oem|intel|amd|nvidia|drivers|xboxgames|windowsapps|onedrivetemp|inetpub|temp|found\.\d+|pagefile\.sys|hiberfil\.sys|swapfile\.sys|dumpstack.*|bootmgr|bootnxt|msdia80\.dll)$/i;
  const LAUNCHER = /^(steamlibrary|steamapps|steam|gog galaxy|epic games|xboxgames|windowsapps|wpsystem)$/i;
  function whyNot(p, env) {
    if (typeof p !== 'string' || p.length > 4000 || !NICE.test(p) || /[ .]$/.test(p)) return 'This one can\'t be moved from here.';
    const bits = parts(p).slice(1), sys = drive(p) === env.system.toUpperCase();
    if (!bits.length) return 'A whole drive can\'t be moved.';
    if (bits.some((b) => LAUNCHER.test(b))) return 'A game launcher looks after this. Move the game inside the launcher (Steam: Properties > Installed files).';
    if (bits.some((b) => /\.hs-(moving|old|delete)$/i.test(b))) return 'Left over from a move that was cut off.';
    if (/^(pioneer|contents)$/i.test(bits[0]) && !sys) return 'rekordbox expects this folder exactly here.';
    if ((env.keep || []).some((k) => k && (within(k, p) || within(p, k)))) return 'HYPERSPACE itself uses this.';
    const point = (env.points || []).find((k) => within(k, p));
    if (point) return `HYPERSPACE is set to use "${parts(point).pop()}" exactly here. Change that in its settings first.`;
    if (SYSTEM_TOP.test(bits[0])) { if (!sys || !within(p, env.home) || within(env.home, p)) return 'Windows or programs expect this exactly here.'; }
    if (!sys) return '';
    if (bits.some((b) => /^[^ .]{1,8}~\d+(\.[^.]{1,3})?$/.test(b))) return 'This one can\'t be moved from here.'; // PROGRA~1: another name for something locked
    if (!within(p, env.home)) return 'On the Windows drive only things in your own folders (Videos, Downloads, Music...) can be moved.';
    {
      const mine = bits.slice(parts(env.home).length - 1);
      if (/^(appdata|\.|ntuser)/i.test(mine[0]) || /^(application data|local settings|cookies|nethood|printhood|recent|sendto|templates|start menu|my documents)$/i.test(mine[0])) return 'Programs keep their settings here and expect it exactly here.';
      if (/^onedrive/i.test(mine[0])) return 'OneDrive looks after this folder.';
      if (/^(scoop|(mini|ana)conda\d*|mambaforge|miniforge\d*|go|bin|node_modules|python.*|perl\d*|ruby.*|vcpkg|emsdk|esp|zephyr.*|platformio|virtualbox vms|dotnet)$/i.test(mine[0])) return 'Tools are installed here and expect it exactly here.';
      if (mine.length === 1 && SHELL.test(mine[0])) return 'Windows needs this folder. Open it and move what is inside.';
    }
    return '';
  }
  // after looking inside: { code, programs, dir } from the helper
  function whyNotInside(p, look, env) {
    if (look.code) return 'There is a code project in it. Other tools remember where it lives, so it stays.';
    if (look.programs && within(p, env.home) && !SHELL.test(parts(p)[parts(env.home).length])) return 'Programs are installed in it, so it stays.';
    return '';
  }

  // where it goes by itself: the same folder names on the other drive. Your own folders leave your user folder behind, and
  // things coming back to the Windows drive go into your own folders.
  function destFor(p, toDrive, env) {
    const sys = env.system.toUpperCase(), to = toDrive.toUpperCase().slice(0, 2);
    const rel = within(p, env.home) ? parts(p).slice(parts(env.home).length) : parts(p).slice(1);
    return [to === sys ? env.home : to, ...rel].join('\\');
  }
  // the chosen things without those that already sit inside another chosen one
  const outer = (list) => list.filter((p, i) => !list.some((q, j) => i !== j && within(p, q) && (p.length > q.length || j < i)));

  // ---------- the map ----------
  function find(tree, root, p) { // -> the node for a path, or null
    if (!within(p, root)) return null;
    let n = tree;
    for (const b of parts(p).slice(parts(root).length)) { n = (n.k || []).find((k) => k.n.toLowerCase() === b.toLowerCase()); if (!n) return null; }
    return n;
  }
  const isFile = (n) => n.t !== undefined;
  const files = (n) => (isFile(n) ? 1 : n.c || 0);
  function takeOut(tree, root, p) { // -> the node, now gone from the tree and from all totals above it
    const bits = parts(p).slice(parts(root).length), line = [tree];
    for (const b of bits) { const n = (line[line.length - 1].k || []).find((k) => k.n.toLowerCase() === b.toLowerCase()); if (!n) return null; line.push(n); }
    const n = line.pop();
    line[line.length - 1].k = line[line.length - 1].k.filter((k) => k !== n);
    for (const a of line) { a.s -= n.s; a.c -= files(n); if (n.h && a.h) a.h = Math.max(0, a.h - n.h); }
    return n;
  }
  function putIn(tree, root, p, node) {
    const bits = parts(p).slice(parts(root).length), name = bits.pop(), line = [tree];
    for (const b of bits) {
      const at = line[line.length - 1]; at.k = at.k || [];
      let n = at.k.find((k) => k.n.toLowerCase() === b.toLowerCase());
      if (!n) at.k.push(n = { n: b, s: 0, c: 0 });
      line.push(n);
    }
    const at = line[line.length - 1]; at.k = at.k || []; at.k.push({ ...node, n: name });
    for (const a of line) { a.s += node.s; a.c = (a.c || 0) + files(node); a.k.sort((x, y) => y.s - x.s); }
  }
  // bytes per type of everything in a node
  function byType(n) {
    const out = TYPES.map(() => 0);
    (function walk(x) { if (isFile(x)) { out[x.t] += x.s; return; } for (const r of x.r || []) out[r[0]] += r[1]; for (const k of x.k || []) walk(k); })(n);
    return out;
  }

  // ---------- box layout (squarified: boxes as square as they can be) ----------
  // list = [{ s }] big to small -> the same entries with x, y, w, h
  function squarify(list, x, y, w, h) {
    list = list.filter((n) => n.s > 0);
    const total = list.reduce((t, n) => t + n.s, 0), out = [];
    if (!(total > 0) || w <= 0 || h <= 0) return out;
    const f = (w * h) / total;
    let i = 0;
    while (i < list.length) {
      const side = Math.min(w, h);
      let sum = list[i].s * f, max = sum, min = sum, j = i + 1;
      const worst = (s, a, b) => Math.max((side * side * a) / (s * s), (s * s) / (side * side * b));
      while (j < list.length) {
        const a = list[j].s * f; if (!(a > 0)) { j = list.length; break; }
        if (worst(sum + a, Math.max(max, a), Math.min(min, a)) > worst(sum, max, min)) break;
        sum += a; max = Math.max(max, a); min = Math.min(min, a); j++;
      }
      const thick = sum / side; let at = 0;
      for (; i < j; i++) {
        const len = (list[i].s * f) / thick || 0;
        out.push(w >= h ? { ...list[i], x, y: y + at, w: thick, h: len } : { ...list[i], x: x + at, y, w: len, h: thick });
        at += len;
      }
      if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
      if (w < 0.01 || h < 0.01) break;
    }
    return out;
  }
  const HEAD = 18, MIN = 5;
  // every box to draw for a node, outside in: { node, path, x, y, w, h, depth, head, rest: [type, bytes, files] | undefined, lost }
  // lost = bytes in use that nobody may read (only for a whole drive)
  function layout(node, path, w, h, lost = 0) {
    const out = [];
    const inside = (n, p, x, y, ww, hh, depth) => {
      const list = (n.k || []).map((k) => ({ s: k.s, node: k, path: join(p, k.n) })).concat((n.r || []).map((r) => ({ s: r[1], rest: r, path: p })));
      if (depth === 0 && lost > 0) list.push({ s: lost, lost: true, path: p });
      list.sort((a, b) => b.s - a.s);
      for (const b of squarify(list, x, y, ww, hh)) {
        if (b.w < 1.5 || b.h < 1.5) continue;
        const folder = b.node && !isFile(b.node), head = folder && b.w > 46 && b.h > HEAD + 14;
        out.push({ ...b, depth, head });
        if (!folder || b.w < MIN * 2 || b.h < MIN * 2) continue;
        if (head) inside(b.node, b.path, b.x + 3, b.y + HEAD, b.w - 6, b.h - HEAD - 3, depth + 1);
        else inside(b.node, b.path, b.x + 1, b.y + 1, b.w - 2, b.h - 2, depth + 1);
      }
    };
    inside(node, path, 0, 0, w, h, 0);
    return out;
  }
  const hit = (boxes, x, y) => { let r = null; for (const b of boxes) if (x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h) r = b; return r; }; // the innermost: they come outside in
  // the type that fills most of a folder too small to look into
  const mainType = (n) => { if (isFile(n)) return n.t; const t = byType(n); return t.indexOf(Math.max(...t)); };

  const ago = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const api = { TYPES, GB, MB, size, join, parts, drive, within, whyNot, whyNotInside, destFor, outer, find, takeOut, putIn, byType, squarify, layout, hit, mainType, isFile, files, ago };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.StorageLogic = api;
})();
