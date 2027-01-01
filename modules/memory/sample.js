// A made-up laptop after 14 hours of use: for demo.html, the web demo and the tests (HS_MEMORY_FAKE=<this file>).
// Invented names and numbers only. The app never loads this file by itself.
((root, make) => {
  const S = make();
  if (typeof module === 'object' && module.exports) module.exports = S; else root.MemorySample = S;
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const HOUR = 3600e3, MB = 1048576, UP_H = 14, LIMIT = 34500;
  const T0 = Date.now(), ft = (ms) => String((BigInt(Math.round(ms)) + 11644473600000n) * 10000n), boot = T0 - UP_H * HOUR;
  // name, MB, hours since it last did something, status, [helpers], where it runs
  const THREADS = [
    ['Website redesign', 420, 0, 'busy', [['node', 180], ['bash', 9]]], ['Photo sorter', 390, 0, 'busy', [['python', 240]]], ['Trip planner', 330, 0.1, 'busy', []],
    ['Podcast notes', 310, 0.2, 'waiting', []], ['Budget sheet', 300, 0.6, 'idle', []], ['Game level editor', 360, 0, 'busy', [['node', 310]]],
    ['Recipe app', 300, 13.5, 'idle', []], ['Invoice tracker', 290, 11, 'idle', []], ['Garden sensor', 320, 9, 'idle', []], ['Email drafts', 280, 6, 'idle', []], ['Kitchen timer', 285, 4.5, 'idle', []],
    ['Backup script', 295, 7, 'idle', [['python', 60]]], ['Resume update', 270, 5, 'idle', [], 'cli'],
  ];
  const rows = [], sess = [];
  let pid = 1000;
  const add = (name, mb, ppid = 4, startH = 0.1, cpu = 5000) => { pid += 4; rows.push([pid, ppid, name + '.exe', ft(boot + startH * HOUR), cpu, mb * MB]); return pid; };
  rows.push([4, 0, 'System', ft(boot), 9e5, 60 * MB]);
  for (let i = 0; i < 14; i++) add('svchost', 90);
  add('explorer', 320); add('Blender', 1500, 4, 6);
  for (let i = 0; i < 9; i++) add('firefox', 460, 4, 1);
  const app = add('claude', 420, 4, 0.2);
  for (const mb of [900, 1700, 1100, 700]) add('claude', mb, app, 0.21);
  THREADS.forEach(([name, mb, h, status, helpers, where], i) => {
    const start = 0.3 + i * 0.05, p = add('claude', mb, app, start);
    add('conhost', 7, p, start + 0.01);
    for (const [n, m] of helpers) add(n, m, p, start + 0.5);
    sess.push({ pid: p, sessionId: `sample-thread-${i + 1}`, procStart: ft(boot + start * HOUR), name, status, statusUpdatedAt: T0 - h * HOUR, entrypoint: where || 'claude-desktop', hostSessionId: where ? undefined : `local_sample-${i + 1}` });
  });
  // a small page server whose thread was closed eight hours ago
  const left = add('python', 96, 4, 2);
  const leftKey = `${left}:${ft(boot + 2 * HOUR)}`, owners = [[leftKey, { engine: '1:1', from: 'Old landing page', active: T0 - 8 * HOUR, goneAt: T0 - 8 * HOUR, cpu: 5000, at: T0 }]];

  // promised memory climbing over the day, and two earlier days that climbed more slowly
  const wob = (i, k) => Math.sin(i * 0.21 + k) * 110 + Math.sin(i * 0.63 + k * 2) * 60, stepUp = (h, list) => list.reduce((a, [at, mb]) => a + mb / (1 + Math.exp(-(h - at) * 6)), 0);
  const day = (from, k, upTo) => { const out = []; for (let i = 0; i / 12 < upTo; i++) { const h = i / 12;
    const g = [2300 + stepUp(h, [[2.5, 900], [8, 900]]) * k + wob(i, 2), 2200 + 190 * h * k + wob(i, 3), 900 + stepUp(h, [[1.5, 700], [4.5, 800], [9, 450]]) * k + wob(i, 4), Math.max(0, stepUp(h, [[5.8, 500], [7.5, 600], [9.5, 650], [11.5, 600]]) * k)].map(Math.round);
    out.push({ t: from + h * HOUR, b: from, c: Math.round(13200 + 520 * h * k + wob(i, 1) + g[0] - 2300 + g[1] - 2200 + g[2] - 900 + g[3]), l: LIMIT, g }); } return out; };
  const history = [...day(boot - 48 * HOUR, 0.72, 15), ...day(boot - 24 * HOUR, 0.86, 16), ...day(boot, 1, UP_H - 0.05)];
  const commit = history[history.length - 1].c + 40, baseMb = 2400;

  const S = {
    history, owners, base: (L) => ({ run: L.build({ tree: rows, sessions: sess, now: T0 }).appRun, mb: baseMb }),
    tree: () => rows, sessions: () => sess, now: () => Date.now(), uptime: () => (Date.now() - boot) / 1000,
    mem: () => { const c = commit - S.freed; return { swapTotal: LIMIT * 1024, swapFree: (LIMIT - c) * 1024, free: (5900 + S.freed) * 1024, total: 32450 * 1024 }; },
    transcript: () => [], freed: 0,
    // what main.js does in the app, for a page with no app behind it
    api(L) {
      const own = new Map(owners.map(([k, o]) => [k, { ...o }])), st = { quietH: 2, popup: true, shield: [], base: S.base(L) };
      const look = () => { const now = Date.now(); return { at: now, boot, full: true, m: { limit: LIMIT, commit: commit - S.freed, ramFree: 5900 + S.freed, ramTotal: 32450, up: (now - boot) / 1000 }, ...L.build({ tree: rows, sessions: sess, owners: own, now, quietH: st.quietH, shield: st.shield }) }; };
      const get = () => L.view(look(), history, st), find = (k) => { const s = look(); return s.threads.find((t) => t.key === k) || s.leftovers.find((x) => x.key === k); };
      return {
        memoryGet: get, memoryBadge: () => { const v = get(); return { n: v.clearable.n, level: v.level }; }, memoryOpen: () => ({ ok: true }),
        memorySet: (p) => { Object.assign(st, p); return get(); },
        memoryShield: (k, on) => { const it = find(k); if (it) { const tag = it.tag || it.key; st.shield = st.shield.filter((x) => x !== tag); if (on) st.shield.push(tag); } return get(); },
        memoryClear: (keys) => { const done = [], skipped = []; for (const k of keys) { const it = find(k); if (!it || !it.can) { skipped.push({ name: it ? it.name : 'One item', why: it ? it.why || 'is in use again' : 'was already gone' }); continue; }
          const gone = it.sid ? [it.pid] : it.parts.map((p) => p.pid); for (let i = rows.length - 1; i >= 0; i--) if (gone.includes(rows[i][0])) rows.splice(i, 1);
          S.freed += it.mb; done.push({ name: it.name, mb: it.mb, thread: !!it.sid }); } return { done, skipped, mb: done.reduce((a, x) => a + x.mb, 0), view: get() }; },
      };
    },
  };
  return S;
});
