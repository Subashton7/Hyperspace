// GAMING module: the CLAUDE tab's game tools (game_list, game_launch, game_stats), moved here from
// renderer/claude-tools-files.js. Loaded only when the CLAUDE tab is there (module.json "claudeTools").
// game_launch waits for the user's ALLOW. Uses only the allowlisted gmGet / gmLaunch calls (renderer/claude-tools.js).
(() => {
  if (typeof hs === 'undefined' || hs.remote || !window.hsClaudeTools || !window.hsModules) return;
  const T = window.hsClaudeTools, K = T.KIT;
  const s = (d, extra) => K.str(d, extra);
  const ID = (d) => s(d);
  const when = (ms) => (ms ? new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
  const ago = (ms) => (ms ? K.ago(ms) : 'never');
  const hrs = (min) => { min = Math.round(Number(min) || 0); return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`; };
  const gameCache = new Map(); // so the (synchronous) ALLOW card can name the game

  async function games() {
    const d = (await K.call('gmGet')) || {}, by = {};
    for (const x of d.sessions || []) { const b = (by[x.game] = by[x.game] || { min: 0, last: 0 }); b.min += (x.end - x.start) / 60000; b.last = Math.max(b.last, x.end); }
    const list = (d.games || []).map((g) => {
      const m = (d.meta || {})[g.id] || {}, t = by[g.id] || { min: 0, last: 0 };
      return { id: g.id, name: K.scrub(m.rename || g.name), launcher: g.launcher, fav: !!m.fav, hidden: !!m.hidden, min: Math.max(g.steamMin || 0, t.min), min2wk: g.steam2wk || 0, last: Math.max(g.last || 0, t.last, m.launched || 0) };
    });
    gameCache.clear(); for (const g of list) gameCache.set(g.id, g.name);
    return { d, list };
  }
  async function gameList(sort) {
    const { d, list } = await games(), shown = list.filter((g) => !g.hidden);
    const cmp = { playtime: (a, b) => b.min - a.min, recent: (a, b) => b.last - a.last, name: (a, b) => a.name.localeCompare(b.name) }[sort];
    shown.sort((a, b) => (b.fav - a.fav) || cmp(a, b) || a.name.localeCompare(b.name));
    const out = shown.slice(0, 100).map((g) => ({ id: g.id, name: g.name, launcher: g.launcher, playtime: hrs(g.min), last_played: g.last ? when(g.last) : 'never', favourite: g.fav || undefined }));
    const note = d.scanning ? 'Still looking for games: ask again in a moment.' : shown.length ? undefined : 'No games found. GAMING > LIBRARY > RESCAN looks again.';
    return { text: K.J({ games: shown.length, hidden: list.length - shown.length || undefined, sorted_by: `favourites first, then ${sort}`, list: out, note }),
      card: { kind: 'list', title: `GAMES (${sort.toUpperCase()})`, note, rows: shown.slice(0, 60).map((g) => ({ title: (g.fav ? '★ ' : '') + g.name, sub: `${hrs(g.min)} played · last ${g.last ? ago(g.last) : 'never'}`, badge: String(g.launcher || '').toUpperCase(), action: { label: 'PLAY', tool: 'game_launch', input: { id: g.id } } })) } };
  }
  async function gameStats() {
    const { d } = await games(), ss = d.sessions || [], now = Date.now(), wk = now - 7 * 864e5, wk2 = now - 14 * 864e5;
    const weekMin = ss.filter((x) => x.end > wk).reduce((a, x) => a + (x.end - Math.max(x.start, wk)) / 60000, 0);
    const all = {};
    for (const p of d.steamPlay || []) all[p.id] = { name: K.scrub(gameCache.get(p.id) || p.name), min: p.min || 0, recent: p.min2wk || 0, tMin: 0, tRecent: 0 };
    for (const x of ss) {
      const a = (all[x.game] = all[x.game] || { name: K.scrub(gameCache.get(x.game) || x.name), min: 0, recent: 0, tMin: 0, tRecent: 0 });
      a.tMin += (x.end - x.start) / 60000; if (x.end > wk2) a.tRecent += (x.end - Math.max(x.start, wk2)) / 60000;
    }
    const top = Object.values(all).map((a) => ({ name: a.name, min: Math.max(a.min, a.tMin), recent: Math.max(a.recent, a.tRecent) })).filter((a) => a.min >= 1).sort((a, b) => b.min - a.min);
    const allMin = top.reduce((t, a) => t + a.min, 0), recentMin = top.reduce((t, a) => t + a.recent, 0);
    const longest = ss.reduce((m, x) => ((x.end - x.start) > (m ? m.end - m.start : 0) ? x : m), null);
    const info = { this_week_tracked: hrs(weekMin), last_2_weeks: hrs(recentMin), all_time: hrs(allMin), sessions_tracked: ss.length,
      longest_session: longest ? { game: K.scrub(longest.name), length: hrs((longest.end - longest.start) / 60000), when: when(longest.start) } : undefined,
      top_games: top.slice(0, 10).map((a) => ({ name: a.name, all_time: hrs(a.min), last_2_weeks: a.recent >= 1 ? hrs(a.recent) : undefined })),
      note: 'All time = Steam\'s own totals plus what HYPERSPACE tracked. This week = HYPERSPACE-tracked sessions only (needs GAMING > tracking on).' };
    return { text: K.J(info), card: { kind: 'stats', title: 'PLAYTIME', note: top.length ? undefined : 'No playtime yet.', items: [
      { label: 'This week', value: hrs(weekMin), sub: 'tracked by HYPERSPACE' },
      { label: 'Last 2 weeks', value: hrs(recentMin) },
      { label: 'All time', value: hrs(allMin), sub: `${top.length} game${top.length === 1 ? '' : 's'}` },
      { label: 'Sessions', value: String(ss.length), sub: longest ? `longest ${hrs((longest.end - longest.start) / 60000)}` : undefined },
      ...top.slice(0, 6).map((a, i) => ({ label: `#${i + 1}`, value: a.name, sub: `${hrs(a.min)}${a.recent >= 1 ? ` · ${hrs(a.recent)} in 2 wk` : ''}` })),
    ] } };
  }

  hsModules.claudeTools({
    defs: [
      { name: 'game_list', ok: false, description: 'The user\'s installed games (id, name, launcher, total playtime, last played, favourite), favourites first. The card has a PLAY button per game. Hidden games are left out.', input_schema: K.obj({ sort: s('Order after favourites', { enum: ['playtime', 'recent', 'name'] }) }) },
      { name: 'game_launch', ok: true, description: 'Start one game by its id (from game_list). Asks the user first.', input_schema: K.obj({ id: ID('The game id from game_list, e.g. steam:730') }) },
      { name: 'game_stats', ok: false, description: 'Playtime summary: this week, last 2 weeks, all time, number of sessions, longest session and the top games. Shows a stats card.', input_schema: K.obj({}) },
    ],
    async run(name, input) {
      input = input || {};
      switch (name) {
        case 'game_list': { const sort = String(input.sort || 'playtime').toLowerCase(); if (!['playtime', 'recent', 'name'].includes(sort)) throw new Error('sort can be: playtime, recent, name.'); return gameList(sort); }
        case 'game_launch': {
          const id = String(input.id || '').trim(); if (!id || id.length > 120) throw new Error('Give a game id from game_list.');
          const { list } = await games(), g = list.find((x) => x.id === id);
          if (!g) throw new Error('No game with that id. Use an id from game_list.');
          const r = await K.call('gmLaunch', id);
          if (r && r.ok === false) throw new Error(`Could not start ${g.name}: ${r.error || 'unknown problem'}.`);
          return `Starting ${g.name}.`;
        }
        case 'game_stats': return gameStats();
      }
      throw new Error('Unknown tool ' + name);
    },
    describe(name, i) {
      i = i || {};
      if (name === 'game_launch') return `Start ${gameCache.get(String(i.id || '')) || `the game "${String(i.id || '').slice(0, 60)}"`}`;
      return name;
    },
  });
})();
