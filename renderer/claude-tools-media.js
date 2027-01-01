// CLAUDE tab agent tools: MUSIC (HYPERSPACE's own player, renderer/crate.js), VJ (renderer/vj.js) and the SYSTEM media
// (Spotify, a browser... as shown on DECK, read through HyperCore). Claude gets titles, artists and ids, never file paths.
// music_search / music_artists / music_show stay in claude-tools.js.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (typeof hs === 'undefined' || hs.remote || !window.hsClaudeTools) return;
  const T = window.hsClaudeTools, K = T.KIT;
  const ids = (d) => ({ type: 'array', items: { type: 'string' }, description: d });

  // the VJ output window: vj.js keeps this to itself, so follow the same broadcast it listens to
  let vjOutOpen = false;
  hs.on('vj-out', (d) => { vjOutOpen = !!d?.open; });

  const CR = () => { if (!window.CRATE?.ensureLib) throw new Error('The MUSIC player is not available.'); return window.CRATE; };
  async function lib() { const l = await T.lib(); return l; }
  const au = () => CR().C.deck?.el;
  function info(t) {
    const n = CR().names(t), len = Number(t.len) || 0;
    return { id: t.id, title: n.title, artist: n.artist || undefined, length: len ? CR().fmtLen(len) : undefined, bpm: t.bpm ? Math.round(t.bpm) : undefined };
  }
  const label = (t) => { const n = CR().names(t); return n.artist ? `${n.artist} - ${n.title}` : n.title; };
  const fmt = (s) => CR().fmtLen(Math.max(0, Math.round(Number(s) || 0)));
  const vjPresets = () => { try { const l = JSON.parse(localStorage.getItem('hs-vj-presets') || '[]'); return Array.isArray(l) ? l.filter((p) => p && p.name && p.s) : []; } catch { return []; } };
  const coreOnline = () => HS.core?.state === 'online';
  const CORE_OFF = 'HyperCore (HYPERSPACE\'s hardware helper) is offline, so Windows\' media (Spotify, browsers...) can\'t be reached right now. HYPERSPACE\'s own MUSIC player still works.';
  const appName = (a) => String(a || '').split('.')[0].split('!')[0].replace(/\.exe$/i, '') || 'an app';

  T.add({
    defs: [
      { name: 'music_now', ok: false, description: 'What HYPERSPACE\'s MUSIC player is playing right now: title, artist, position / length, paused or playing, plus the next few songs in its queue. Read-only. For Spotify or a browser use media_now instead.',
        input_schema: K.obj({}) },
      { name: 'music_queue', ok: false, description: 'The MUSIC player\'s whole queue from the current song onward (ids, titles, artists), shown in the chat as a playable track list. Read-only.',
        input_schema: K.obj({}) },
      { name: 'music_control', ok: true, description: 'Play, pause, skip to the next song or go back on HYPERSPACE\'s MUSIC player. Asks the user first. "previous" restarts the song when more than 3 seconds in.',
        input_schema: K.obj({ action: K.str('What to do', { enum: ['play', 'pause', 'next', 'previous'] }) }) },
      { name: 'music_play', ok: true, description: 'Play these songs in HYPERSPACE\'s MUSIC player. mode "now" replaces the queue and starts the first one; "queue" adds them to the end of the queue (songs already queued are skipped). Asks the user first. Give track ids from music_search (max 500).',
        input_schema: K.obj({ ids: ids('Track ids from music_search, in play order'), mode: K.str('now or queue', { enum: ['now', 'queue'] }) }) },
      { name: 'music_stats', ok: false, description: 'A summary of the user\'s music library: number of tracks, total hours, top artists, top genres, BPM spread and the most played songs. Read-only. Good for "what do I listen to most".',
        input_schema: K.obj({}) },
      { name: 'music_playlists', ok: false, description: 'The user\'s playlists in MUSIC (rekordbox playlists, rekordbox history, their LIKED songs). With an empty id it lists them (id, name, folder, track count); with an id it returns that playlist\'s songs and shows them as a playable list. Read-only.',
        input_schema: K.obj({ id: K.str('A playlist id from the list, or empty to list them all') }) },
      { name: 'vj_status', ok: false, description: 'The VJ visuals right now: whether the VJ is on screen, the current theme / look, colour palette, auto theme change, saved show presets (slot numbers for vj_scene recall), the output window, screens, Spout sender and live wallpaper. Read-only.',
        input_schema: K.obj({}) },
      { name: 'vj_scene', ok: true, description: 'Change the VJ look. action "next" = next theme, "random" = a random look, "recall" = load a saved show preset by its slot number (1 = first, see vj_status; use 0 for next/random). Asks the user first.',
        input_schema: K.obj({ action: K.str('next, random or recall', { enum: ['next', 'random', 'recall'] }), slot: K.int('Show preset slot for recall, 0 otherwise', 0, 99) }) },
      { name: 'media_now', ok: false, description: 'What the laptop says is playing outside HYPERSPACE (Spotify, a browser, any media app, as on the DECK panel): title, artist, album, app, playing or paused. Read-only. Needs HyperCore running.',
        input_schema: K.obj({}) },
      { name: 'media_control', ok: true, description: 'Play / pause, next or previous for the laptop media session (Spotify, a browser...), like the DECK buttons. Asks the user first. Not for HYPERSPACE\'s own MUSIC player (use music_control).',
        input_schema: K.obj({ action: K.str('What to do', { enum: ['play_pause', 'next', 'previous'] }) }) },
    ],

    async run(name, input) {
      input = input || {};
      switch (name) {
        case 'music_now': {
          const C = CR().C, t = C.cur;
          if (!t) return { text: K.J({ playing: null, note: 'Nothing is loaded in the MUSIC player.' }), card: { kind: 'stats', title: 'MUSIC · NOW PLAYING', items: [{ label: 'Player', value: 'Nothing loaded' }] } };
          const el = au(), pos = el?.currentTime || 0, len = el?.duration || t.len || 0, paused = !el || el.paused;
          const next = C.queue.slice(C.qi + 1, C.qi + 6).map((id) => C.byId.get(id)).filter(Boolean);
          const n = CR().names(t);
          const text = K.J({ now: { ...info(t), position: fmt(pos), paused, mode: C.mode === 'dj' ? 'DJ' : 'player' }, up_next: next.map(info), queue_left: Math.max(0, C.queue.length - C.qi - 1), shuffle: !!C.shuffle, repeat: C.repeat });
          const rows = [{ title: n.title, sub: [n.artist, `${fmt(pos)} / ${fmt(len)}`].filter(Boolean).join(' · '), badge: paused ? 'PAUSED' : 'PLAYING' },
            ...next.map((x, k) => ({ title: CR().names(x).title, sub: CR().names(x).artist || '', badge: `NEXT ${k + 1}` }))];
          return { text, card: { kind: 'list', title: 'MUSIC · NOW PLAYING', rows, note: next.length ? '' : 'Nothing else in the queue.' } };
        }
        case 'music_queue': {
          const C = CR().C;
          const q = C.queue.slice(Math.max(0, C.qi)).filter((id) => C.byId.has(id));
          if (!q.length) return 'The MUSIC queue is empty.';
          const shown = q.slice(0, 200);
          const text = K.J({ total: q.length, shown: shown.length, current: C.cur ? C.cur.id : null, tracks: shown.map((id) => info(C.byId.get(id))) });
          return { text, card: { kind: 'tracks', title: `Queue · ${q.length} song${q.length > 1 ? 's' : ''}`, ids: shown } };
        }
        case 'music_control': {
          const a = String(input.action || ''), cr = CR();
          if (!['play', 'pause', 'next', 'previous'].includes(a)) throw new Error('action must be play, pause, next or previous.');
          if (a === 'play') {
            await cr.ensureLib();
            if (!cr.C.cur && !cr.C.list?.length) throw new Error('There is nothing to play yet. Pick songs with music_search and music_play.');
            if (!cr.C.cur || au()?.paused) cr.toggle();
            return cr.C.cur ? `Playing ${label(cr.C.cur)}.` : 'Started the MUSIC player.';
          }
          if (!cr.C.cur) throw new Error('Nothing is loaded in the MUSIC player.');
          if (a === 'pause') { if (!au()?.paused) cr.toggle(); return 'Paused the MUSIC player.'; }
          if (a === 'next') { if (cr.C.qi + 1 >= cr.C.queue.length && cr.C.repeat !== 'all') throw new Error('That was the last song in the queue.'); cr.next(); return 'Skipped to the next song.'; }
          cr.prev(); return 'Went back (or restarted the song).';
        }
        case 'music_play': {
          const mode = String(input.mode || '');
          if (!['now', 'queue'].includes(mode)) throw new Error('mode must be now or queue.');
          const all = await lib(), byId = new Map(all.map((t) => [t.id, t]));
          const list = [...new Set((Array.isArray(input.ids) ? input.ids : []).map(String))].filter((id) => byId.get(id)?.exists).slice(0, 500);
          if (!list.length) throw new Error('None of those ids are playable songs in the library. Use ids from music_search.');
          if (mode === 'now') { if (!CR().playIds(list, 0)) throw new Error('The MUSIC player could not start those songs.'); return `Playing ${list.length} song${list.length > 1 ? 's' : ''}, starting with ${label(byId.get(list[0]))}.`; }
          const n = CR().queueIds(list);
          return n ? `Added ${n} song${n > 1 ? 's' : ''} to the queue.` : 'Those songs were already in the queue.';
        }
        case 'music_stats': {
          const all = await lib(), cr = CR();
          const count = (f) => { const m = new Map(); for (const t of all) { const k = f(t); if (k) m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
          const artists = count((t) => cr.names(t).artist), genres = count((t) => String(t.genre || '').trim());
          const bpms = all.map((t) => Number(t.bpm) || 0).filter((b) => b > 40 && b < 250);
          const B = [['under 100', 0, 100], ['100-119', 100, 120], ['120-134', 120, 135], ['135-149', 135, 150], ['150-164', 150, 165], ['165-179', 165, 180], ['180+', 180, 999]];
          const spread = B.map(([l, a, b]) => [l, bpms.filter((x) => x >= a && x < b).length]).filter((x) => x[1]);
          const top = all.filter((t) => cr.plays(t) > 0).sort((a, b) => cr.plays(b) - cr.plays(a)).slice(0, 10);
          const secs = all.reduce((s, t) => s + (Number(t.len) || 0), 0), missing = all.filter((t) => !t.exists).length;
          const med = bpms.length ? [...bpms].sort((a, b) => a - b)[bpms.length >> 1] : 0;
          const text = K.J({ tracks: all.length, hours: Math.round(secs / 360) / 10, missing_files: missing || undefined, artists: artists.length,
            top_artists: artists.slice(0, 10).map(([artist, tracks]) => ({ artist, tracks })), top_genres: genres.slice(0, 10).map(([genre, tracks]) => ({ genre, tracks })),
            bpm: bpms.length ? { tracks_with_bpm: bpms.length, median: Math.round(med), spread: Object.fromEntries(spread) } : null,
            most_played: top.map((t) => ({ ...info(t), plays: cr.plays(t) })) });
          const items = [
            { label: 'Tracks', value: String(all.length), sub: `${Math.round(secs / 3600)} hours${missing ? ` · ${missing} missing` : ''}` },
            { label: 'Artists', value: String(artists.length), sub: artists.slice(0, 3).map(([a, n]) => `${a} (${n})`).join(', ') },
            { label: 'Top genre', value: genres[0] ? genres[0][0] : '—', sub: genres.slice(1, 4).map(([g, n]) => `${g} (${n})`).join(', ') },
            { label: 'Typical BPM', value: med ? String(Math.round(med)) : '—', sub: spread.sort((a, b) => b[1] - a[1]).slice(0, 2).map(([l, n]) => `${l}: ${n}`).join(' · ') },
            { label: 'Most played', value: top[0] ? cr.names(top[0]).title : 'nothing yet', sub: top[0] ? `${cr.plays(top[0])} plays${cr.names(top[0]).artist ? ' · ' + cr.names(top[0]).artist : ''}` : '' },
          ];
          return { text, card: { kind: 'stats', title: 'MUSIC LIBRARY', items } };
        }
        case 'music_playlists': {
          const l = await T.lib().then(() => CR().C.lib), cr = CR(), st = cr.C.state || {};
          const pls = (l.playlists || []), byId = new Map(pls.map((p) => [p.id, p]));
          const lists = [
            ...pls.filter((p) => p.kind !== 1).map((p) => ({ id: 'pl:' + p.id, name: p.name, folder: p.parent && byId.get(p.parent) ? byId.get(p.parent).name : undefined, type: p.kind === 4 ? 'rekordbox smart' : 'rekordbox', tracks: (p.tracks || []).length, ids: p.tracks || [] })),
            ...(l.history || []).slice(0, 30).map((h) => ({ id: 'hist:' + h.id, name: h.name || h.date, type: 'rekordbox history', tracks: (h.tracks || []).length, ids: h.tracks || [] })),
            { id: 'liked', name: 'LIKED', type: 'HYPERSPACE', tracks: (st.loved || []).length, ids: st.loved || [] },
            { id: 'recent', name: 'PLAYED IN HYPERSPACE', type: 'HYPERSPACE', tracks: (st.recent || []).length, ids: st.recent || [] },
          ];
          const id = String(input.id || '').trim();
          if (!id) {
            const text = K.J({ playlists: lists.map(({ ids: _, ...p }) => p) });
            const rows = lists.slice(0, 80).map((p) => ({ title: p.name, sub: [p.folder, p.type].filter(Boolean).join(' · '), badge: `${p.tracks}`, action: p.tracks ? { label: 'SHOW', tool: 'music_playlists', input: { id: p.id } } : undefined }));
            return { text, card: { kind: 'list', title: 'PLAYLISTS', rows, note: lists.length > 80 ? `${lists.length - 80} more not shown` : '' } };
          }
          const p = lists.find((x) => x.id === id);
          if (!p) throw new Error('No playlist with that id. Call music_playlists with an empty id to list them.');
          const good = p.ids.map(String).filter((x) => cr.C.byId.has(x));
          if (!good.length) return `"${p.name}" is empty.`;
          const shown = good.slice(0, 200);
          return { text: K.J({ name: p.name, total: good.length, shown: shown.length, tracks: shown.map((x) => info(cr.C.byId.get(x))) }), card: { kind: 'tracks', title: p.name, ids: shown } };
        }
        case 'vj_status': {
          const cfg = HS.config?.vj || {}, shows = vjPresets();
          const look = (document.getElementById('vj-theme-name')?.textContent || cfg.theme || '').trim();
          let sp = null, ds = [], wp = null;
          try { sp = await K.call('spoutGet'); } catch {}
          try { ds = await K.call('vjDisplays'); } catch {}
          try { wp = await K.call('wallGet'); } catch {}
          const spState = !sp ? 'unknown' : !sp.enabled ? 'off' : sp.running ? `sending as "${sp.name || 'HYPERSPACE'}"` : sp.error ? `on, not sending: ${sp.error}` : sp.waiting ? 'on, waiting for a VJ app' : 'on, starting';
          const visible = !!(HS.inVJ && HS.inVJ());
          const text = K.J({ vj_on_screen: visible, look, palette: cfg.palette || 'matrix', auto_change: cfg.auto ? `every ${cfg.autoBeats || 32} beats (${cfg.autoMode || 'seq'})` : 'off', listens_to_music: cfg.listen !== false,
            show_presets: shows.map((p, i) => ({ slot: i + 1, name: p.name })), output_window: vjOutOpen ? 'open' : 'closed', screens: ds.map((d) => d.label),
            spout: spState, spout_fps: sp?.running ? sp.fps : undefined, live_wallpaper: wp ? (wp.enabled ? 'on' : 'off') : 'unknown' });
          const items = [
            { label: 'VISUALS', value: visible ? 'On screen' : 'Not showing', sub: 'MUSIC > VISUALS', level: visible ? 'ok' : undefined },
            { label: 'Look', value: look || '—', sub: `palette ${cfg.palette || 'matrix'}${cfg.auto ? ' · auto change on' : ''}` },
            { label: 'Show presets', value: String(shows.length), sub: shows.slice(0, 4).map((p, i) => `${i + 1}: ${p.name}`).join(', ') },
            { label: 'Output window', value: vjOutOpen ? 'Open' : 'Closed', sub: `${ds.length} screen${ds.length === 1 ? '' : 's'}`, level: vjOutOpen ? 'ok' : undefined },
            { label: 'Spout', value: !sp ? '?' : sp.enabled ? (sp.running ? 'Sending' : 'On') : 'Off', sub: sp?.error ? sp.error : sp?.enabled ? spState : '', level: sp?.error ? 'warn' : sp?.running ? 'ok' : undefined },
            { label: 'Live wallpaper', value: wp ? (wp.enabled ? 'On' : 'Off') : '?' },
          ];
          return { text, card: { kind: 'stats', title: 'VISUALS', items } };
        }
        case 'vj_scene': {
          const a = String(input.action || ''), A = HS.actions || {};
          if (!['next', 'random', 'recall'].includes(a)) throw new Error('action must be next, random or recall.');
          if (a === 'recall') {
            const shows = vjPresets(), slot = K.clamp(input.slot, 0, 99, 0);
            if (!shows.length) throw new Error('There are no saved show presets yet (VISUALS CONTROL > SHOW PRESETS > SAVE).');
            if (slot < 1 || slot > shows.length) throw new Error(`slot must be 1-${shows.length}.`);
            if (!A.vjRecall) throw new Error('The VISUALS section is not loaded.');
            A.vjRecall(slot - 1); return `Loaded show preset ${slot}: ${shows[slot - 1].name}.`;
          }
          const f = a === 'next' ? A.vjNext : A.vjRandom;
          if (!f) throw new Error('The VISUALS section is not loaded.');
          f();
          await new Promise((r) => setTimeout(r, 50));
          const look = (document.getElementById('vj-theme-name')?.textContent || '').trim();
          return `${a === 'next' ? 'Next theme' : 'Random look'}${look ? `: ${look}` : ''}.`;
        }
        case 'media_now': {
          if (!coreOnline()) throw new Error(CORE_OFF);
          const m = await K.call('core', 'media.get');
          if (!m || !m.available) return { text: K.J({ playing: null, note: 'The laptop reports no media app playing.' }), card: { kind: 'stats', title: 'LAPTOP MEDIA', items: [{ label: 'Now playing', value: 'Nothing' }] } };
          const out = { title: K.scrub(m.title) || 'unknown track', artist: K.scrub(m.artist) || undefined, album: K.scrub(m.album) || undefined, app: appName(m.app), status: m.status };
          return { text: K.J(out), card: { kind: 'stats', title: 'LAPTOP MEDIA', items: [
            { label: 'Now playing', value: out.title, sub: [out.artist, out.album].filter(Boolean).join(' · ') },
            { label: 'App', value: out.app },
            { label: 'State', value: String(m.status || '?').toUpperCase(), level: m.status === 'playing' ? 'ok' : undefined },
          ] } };
        }
        case 'media_control': {
          const map = { play_pause: 'toggle', next: 'next', previous: 'prev' }, a = map[String(input.action || '')];
          if (!a) throw new Error('action must be play_pause, next or previous.');
          if (!coreOnline()) throw new Error(CORE_OFF);
          const m = await K.call('core', 'media.cmd', { action: a });
          if (m && m.available === false) return 'The laptop reports no media app to control.';
          return `Sent ${input.action.replace('_', '/')} to ${m && m.app ? appName(m.app) : 'the media app'}.`;
        }
      }
      throw new Error('Unknown tool ' + name);
    },

    describe(name, i) {
      i = i || {};
      switch (name) {
        case 'music_control': return { play: 'Play MUSIC', pause: 'Pause MUSIC', next: 'Skip to the next song in MUSIC', previous: 'Go back a song in MUSIC' }[i.action] || 'Control the MUSIC player';
        case 'music_play': {
          const list = Array.isArray(i.ids) ? [...new Set(i.ids.map(String))] : [], n = list.length;
          let first = ''; try { const t = T.tracks(list.slice(0, 1)); if (t && t[0]) first = label(t[0]); } catch {}
          const s = `${n} song${n === 1 ? '' : 's'}`;
          return (i.mode === 'queue' ? `Add ${s} to the MUSIC queue` : `Play ${s} now in MUSIC (replaces the queue)`) + (first ? `, first: "${first}"` : '');
        }
        case 'vj_scene': return i.action === 'recall' ? `Load VISUALS show preset ${i.slot}${vjPresets()[i.slot - 1] ? ` (${vjPresets()[i.slot - 1].name})` : ''}` : i.action === 'random' ? 'Switch the VJ to a random look' : 'Switch the VJ to the next theme';
        case 'media_control': return { play_pause: 'Play / pause the media app (Spotify, browser...)', next: 'Next track in the media app', previous: 'Previous track in the media app' }[i.action] || 'Control the media app';
      }
      return name;
    },
  });
})();
