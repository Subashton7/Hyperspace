// MEMORY module: the rules, with no DOM and no Windows calls, so they run in the app, in the page and in plain Node tests.
// Sizes are MB of PROMISED memory (what Windows has reserved for a program, in RAM or in the page file). That is the
// number that freezes a laptop when it reaches its limit, even while RAM still looks free.
((root, make) => { if (typeof module === 'object' && module.exports) module.exports = make(); else root.MemoryLogic = make(); })(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const HOUR = 3600e3, MIN = 60e3;
  const BROWSERS = /^(brave|chrome|msedge|firefox|opera|vivaldi|librewolf|zen)$/i;
  // the only programs ever offered as LEFTOVER. Anything with a window of its own (Blender, a game, an editor) may hold
  // unsaved work, so it is never on this list, and neither is a group that contains one.
  const TOOLS = /^(node|bun|deno|npm|npx|python|py|uv|uvx|bash|sh|cmd|powershell|pwsh|conhost|git|rg|tail|sleep|esbuild|ffmpeg|ruby|perl)$/i;
  const bare = (n) => String(n || '').replace(/\.exe$/i, '');
  const idOf = (p) => `${p.pid}:${p.start}`;
  const older = (a, b) => { try { return BigInt(a) <= BigInt(b); } catch { return false; } }; // start times are too long for a number

  const rowsOf = (tree) => (Array.isArray(tree) ? tree : []).map(([pid, ppid, name, start, cpu, bytes]) => ({ pid, ppid, name: bare(name), start: String(start), cpu: +cpu || 0, mb: (+bytes || 0) / 1048576 }));

  // sessions = Claude Code's own small record per running thread (~/.claude/sessions/<pid>.json)
  // owners   = Map we keep between looks: program -> the thread that started it (a helper outlives its thread, and under
  //            Git Bash the program in between ends, so "its parent is gone" says nothing on its own)
  function build({ tree, sessions = [], owners = new Map(), now = Date.now(), quietH = 2, leftoverH = 1, shield = [] }) {
    const rows = rowsOf(tree), byPid = new Map(rows.map((r) => [r.pid, r])), safe = new Set(shield);
    const engines = new Map(); // program id -> thread
    for (const s of sessions) {
      const r = s && byPid.get(s.pid);
      if (!r || !s.sessionId || r.start !== String(s.procStart) || !/^claude$/i.test(r.name)) continue; // an old record whose number now belongs to something else
      engines.set(idOf(r), { s, r, helpers: [] });
    }
    const parent = (r) => { const p = byPid.get(r.ppid); return p && p !== r && older(p.start, r.start) ? p : null; };
    const engineOf = (r) => { for (let p = parent(r), i = 0; p && i < 40; p = parent(p), i++) if (engines.has(idOf(p))) return idOf(p); return null; };

    const alive = new Set(), orphans = [];
    for (const r of rows) {
      const id = idOf(r);
      if (engines.has(id)) continue;
      const e = engineOf(r);
      let o = owners.get(id);
      if (e) { o = { ...(o || {}), engine: e, from: engines.get(e).s.name || '' }; owners.set(id, o); }
      if (!o) continue;
      alive.add(id);
      const spent = r.cpu - (o.cpu ?? r.cpu), wall = now - (o.at ?? now);
      if (o.active === undefined || wall > 5 * MIN || spent > Math.max(200, wall * 0.01)) o.active = now; // more than 1% of one core = doing something. A long gap (laptop asleep, HYPERSPACE closed) tells nothing: count from now
      o.cpu = r.cpu; o.at = now;
      if (engines.has(o.engine)) { engines.get(o.engine).helpers.push(r); o.goneAt = undefined; } else { o.goneAt ??= now; orphans.push(r); }
    }
    if (rows.length) for (const k of owners.keys()) if (!alive.has(k)) owners.delete(k);

    const threads = [...engines.values()].map(({ s, r, helpers }) => {
      const real = helpers.filter((h) => !/^conhost$/i.test(h.name)), since = +s.statusUpdatedAt || 0, h = since ? Math.max(0, (now - since) / HOUR) : 0;
      const app = s.entrypoint === 'claude-desktop' && /^local_[\w-]{1,64}$/.test(s.hostSessionId || ''), key = 't:' + s.sessionId;
      let state = s.status === 'busy' ? 'working' : s.status === 'waiting' ? 'waiting' : s.status === 'idle' && since ? (h >= quietH ? 'quiet' : 'idle') : 'working';
      const why = state !== 'quiet' ? '' : safe.has(key) ? 'on your never-touch list' : !app ? 'open in a terminal' : real.length ? `still running ${[...new Set(real.map((x) => x.name))].slice(0, 3).join(', ')}` : '';
      return { key, sid: s.sessionId, host: app ? s.hostSessionId : '', name: tidy(s.name) || 'Untitled thread', state, h, pid: r.pid, start: r.start,
        mb: r.mb + helpers.reduce((a, x) => a + x.mb, 0), own: r.mb, helpers: real.length, can: state === 'quiet' && !why, why, shield: safe.has(key) };
    }).sort((a, b) => b.h - a.h || b.mb - a.mb);

    // LEFTOVER: its thread has been gone for a while AND it did nothing in that time AND it is a plain tool
    const orphanIds = new Set(orphans.map(idOf)), leftovers = [];
    const kids = new Map();
    for (const r of rows) { const p = parent(r); if (p) { const k = idOf(p); if (!kids.has(k)) kids.set(k, []); kids.get(k).push(r); } }
    const family = (r) => [r, ...(kids.get(idOf(r)) || []).flatMap(family)];
    for (const r of orphans) {
      const p = parent(r);
      if (p && orphanIds.has(idOf(p))) continue; // counted with its parent
      const all = family(r), o = owners.get(idOf(r));
      const calm = all.every((x) => { const y = owners.get(idOf(x)); return y && y.goneAt !== undefined && now - Math.max(y.goneAt, y.active) >= leftoverH * HOUR; });
      if (!calm || !all.every((x) => TOOLS.test(x.name))) continue;
      const mb = all.reduce((a, x) => a + x.mb, 0);
      if (mb < 20) continue;
      const big = all.reduce((a, x) => (x.mb > a.mb ? x : a)), key = 'p:' + idOf(r), tag = 'n:' + big.name.toLowerCase();
      const blocked = safe.has(tag);
      leftovers.push({ key, tag, name: big.name, from: tidy(o.from), h: (now - Math.max(o.goneAt, o.active)) / HOUR, mb, parts: all.map((x) => ({ pid: x.pid, start: x.start })), can: !blocked, why: blocked ? 'on your never-touch list' : '', shield: blocked });
    }

    const left = new Set(leftovers.flatMap((l) => l.parts.map((x) => `${x.pid}:${x.start}`)));
    const g = { browser: 0, windows: 0, working: 0, quiet: 0 };
    for (const t of threads) g[t.state === 'quiet' ? 'quiet' : 'working'] += t.mb;
    let app = null; // the Claude app itself: its oldest program tells one run of the app from the next
    for (const r of rows) {
      const id = idOf(r);
      if (left.has(id)) g.quiet += r.mb;
      else if (engines.has(id) || (owners.has(id) && engines.has(owners.get(id).engine))) continue;
      else if (/^claude$/i.test(r.name)) { g.windows += r.mb; if (!app || !older(app.start, r.start)) app = r; } else if (BROWSERS.test(r.name)) g.browser += r.mb;
    }
    const canClear = [...threads, ...leftovers].filter((x) => x.can);
    return { threads, leftovers, groups: g, appRun: app ? idOf(app) : '', appStart: app ? fileTime(app.start) : 0, clearable: { n: canClear.length, mb: canClear.reduce((a, x) => a + x.mb, 0) } };
  }
  const fileTime = (s) => { try { return Number(BigInt(s) / 10000n) - 11644473600000; } catch { return 0; } };
  // thread names often start with a small picture (emoji): fine in a list, clutter inside the orbit
  const tidy = (n) => String(n || '').replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim().slice(0, 120);

  // hours until the promised memory reaches its limit at the pace of the last two hours; null = not climbing, or too little to go on
  function eta(samples, commit, limit, now) {
    const s = samples.filter((x) => now - x.t <= 2 * HOUR);
    if (s.length < 5 || now - s[0].t < 45 * MIN || !(limit > commit)) return null;
    const mt = s.reduce((a, x) => a + x.t, 0) / s.length, mc = s.reduce((a, x) => a + x.c, 0) / s.length;
    let up = 0, dn = 0;
    for (const x of s) { up += (x.t - mt) * (x.c - mc); dn += (x.t - mt) ** 2; }
    const perHour = dn ? (up / dn) * HOUR : 0;
    if (perHour < 200) return null;
    const h = (limit - commit) / perHour;
    return h <= 24 ? { h, perHour } : null;
  }

  // one run of the laptop = samples whose start-up moment is the same (within 5 minutes: clocks get corrected)
  function runs(hist) {
    const out = [];
    for (const x of hist) { const r = out[out.length - 1]; if (r && Math.abs(r.boot - x.b) < 5 * MIN) r.s.push(x); else out.push({ boot: x.b, s: [x] }); }
    return out;
  }
  // your usual line: the middle value of up to five earlier runs, at the same number of hours after start-up
  function usual(hist, boot, upH) {
    const old = runs(hist).filter((r) => Math.abs(r.boot - boot) >= 5 * MIN).slice(-5), out = [];
    for (let h = 0; h <= upH + 0.01; h += 0.5) {
      const v = old.map((r) => { let best = null, d = 0.5; for (const x of r.s) { const e = Math.abs((x.t - r.boot) / HOUR - h); if (e < d) { d = e; best = x.c; } } return best; }).filter((x) => x !== null).sort((a, b) => a - b);
      if (v.length >= 2) out.push([h, v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2]);
    }
    return out;
  }
  const vsUsual = (line, upH, commit) => { const p = line[line.length - 1]; return p && upH - p[0] <= 0.5 ? commit - p[1] : null; };

  // restarting the Claude app only helps with what its own windows grew by since it was opened
  const restartTip = (windowsMb, baseMb, clearableMb) => { const gain = baseMb ? windowsMb - baseMb : 0; return gain >= 1500 && gain > clearableMb ? { mb: gain } : null; };

  const level = (p, pct = Math.round(p)) => (pct >= 93 ? 'high' : pct >= 85 ? 'warn' : 'ok');
  // the corner pop-up: two looks in a row at 93% or more, then quiet until it has dropped under 90%, and never twice in 30 minutes
  function popup(st, pct, now) {
    if (pct < 90) { st.armed = true; st.hits = 0; return false; }
    st.hits = pct >= 93 ? (st.hits || 0) + 1 : 0;
    if (st.armed === false || st.hits < 2 || now - (st.last || 0) < 30 * MIN) return false;
    st.armed = false; st.last = now; st.hits = 0;
    return true;
  }

  // one kept reading: time, start-up moment, promised, limit, and the four parts (what is left is Windows and other apps)
  const PARTS = ['browser', 'windows', 'working', 'quiet'];
  const sample = (s) => ({ t: s.at, b: Math.round(s.boot), c: Math.round(s.m.commit), l: Math.round(s.m.limit), ...(s.full ? { g: PARTS.map((k) => Math.round(s.groups[k])) } : {}) });
  // everything the page draws. s = a look ({ at, boot, full, m, ...build() }), hist = kept readings, st = settings
  function view(s, hist, st) {
    const upH = s.m.up / 3600, mine = hist.filter((x) => Math.abs(x.b - s.boot) < 5 * MIN).concat(sample(s)), step = Math.max(1, Math.ceil(mine.length / 150));
    const line = usual(hist, s.boot, upH), apps = (x) => Math.max(0, x.c - (x.g || []).reduce((a, v) => a + v, 0));
    const withParts = mine.filter((x) => x.g), first = withParts[0], end = withParts[withParts.length - 1], pct = (s.m.commit / s.m.limit) * 100;
    const pick = ({ key, name, state, h, mb, helpers, can, why, shield, host, from }) => ({ key, name, state, h, mb, helpers, can, why, shield, app: !!host, from });
    return {
      now: s.at, boot: s.boot, upH, full: s.full, commit: s.m.commit, limit: s.m.limit, ramFree: s.m.ramFree, ramTotal: s.m.ramTotal, pct, level: level(pct),
      threads: s.threads.map(pick), leftovers: s.leftovers.map(pick), clearable: s.clearable,
      series: withParts.filter((x, i) => i % step === 0 || x === end).map((x) => [(x.t - s.boot) / HOUR, apps(x), ...x.g]),
      grew: first ? { since: first.t, by: [['Windows and apps', apps(end) - apps(first)], ...['Browser', "Claude's windows", 'Working threads', 'Quiet'].map((n, i) => [n, end.g[i] - first.g[i]])] } : null,
      usual: line, vsUsual: vsUsual(line, upH, s.m.commit), eta: eta(mine, s.m.commit, s.m.limit, s.at),
      restart: s.full ? restartTip(s.groups.windows, st.base && st.base.mb, s.clearable.mb) : null, cfg: { quietH: st.quietH, popup: st.popup },
    };
  }

  // reads a thread's whole conversation line by line and says what would be lost with its program: a timer set inside it
  // (it only lives as long as the program), or a question / tool that never got its answer
  function scanner() {
    const set = new Map(), tail = []; let wake = 0;
    const parts = (line) => { try { const e = JSON.parse(line), c = e.message?.content; return [Date.parse(e.timestamp || '') || 0, Array.isArray(c) ? c : []]; } catch { return [0, []]; } };
    return {
      line(line) {
        tail.push(line); if (tail.length > 200) tail.shift();
        if (!/"(CronCreate|CronDelete|ScheduleWakeup)"/.test(line) && ![...set].some(([id, x]) => !x.said && line.includes(id))) return;
        const [at, list] = parts(line);
        for (const c of list) {
          if (c.type === 'tool_result' && set.has(c.tool_use_id)) { const x = set.get(c.tool_use_id); x.said = JSON.stringify(c.content || '-'); if (c.is_error) set.delete(c.tool_use_id); }
          if (c.type !== 'tool_use') continue;
          if (c.name === 'CronCreate') set.set(c.id, { at, i: c.input || {}, said: '' });
          if (c.name === 'CronDelete' && c.input?.id) for (const [id, x] of set) if (x.said.includes(c.input.id)) set.delete(id); // its number is in the answer to CronCreate
          if (c.name === 'ScheduleWakeup') wake = c.input?.stop ? 0 : at + (Math.min(3600, +c.input?.delaySeconds || 3600) + 60) * 1000;
        }
      },
      end(now) {
        const asked = [], answered = new Set();
        for (const l of tail) for (const c of parts(l)[1]) { if (c.type === 'tool_use') asked.push(c.id); if (c.type === 'tool_result') answered.add(c.tool_use_id); }
        const timer = wake > now || [...set.values()].some(({ at, i }) => {
          if (i.recurring !== false) return now - at < 31 * 24 * HOUR; // recurring ones end by themselves after 30 days
          const [m, h, d, mo] = String(i.cron || '').split(/\s+/).map(Number);
          if (![m, h, d, mo].every(Number.isInteger)) return now - at < 24 * HOUR;
          const w = new Date(at); w.setMonth(mo - 1, d); w.setHours(h, m, 0, 0);
          if (w.getTime() < at - MIN) w.setFullYear(w.getFullYear() + 1);
          return w.getTime() > now - MIN;
        });
        return timer ? 'has a timer set, which would be lost' : asked.length && !answered.has(asked[asked.length - 1]) ? 'has something open that needs an answer' : '';
      },
    };
  }

  const size = (mb) => (mb >= 1000 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`);
  const hours = (h) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h < 10 ? +h.toFixed(1) : Math.round(h)} h` : `${Math.round(h / 24)} days`);
  return { build, eta, runs, usual, vsUsual, restartTip, level, popup, sample, view, scanner, size, hours, tidy, idOf, HOUR, MIN };
});
