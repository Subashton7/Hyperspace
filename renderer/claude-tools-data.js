// CLAUDE tab agent: data_query, one general tool for any "sort / filter / count / group" question, so Claude does not
// need a new tool for each one ("sort my music by key", "8A tracks between 140 and 150 BPM", "which genre do I play
// most", "games I haven't played this month"). It takes the rows from ANY read-only HYPERSPACE tool (or the whole music
// library), then filters, sorts, groups and counts them here. No code is run: the request is plain data (fields and
// operators), so nothing Claude writes can reach the app, files or the network.
(() => {
  if (window.hs && hs.liteBoot) return; // LITE launch: this part stays off to save memory (see LOOKS LEVEL in src/main.js)
  if (typeof hs === 'undefined' || hs.remote || !window.hsClaudeTools) return;
  const T = window.hsClaudeTools, K = T.KIT;
  const OPS = ['eq', 'ne', 'contains', 'not_contains', 'starts', 'gt', 'gte', 'lt', 'lte', 'in', 'empty', 'not_empty'];
  const AGG = ['count', 'sum', 'avg', 'min', 'max', 'list'];
  // sources that may never feed a query: anything that asks ALLOW, notes (need their own consent), the UI tools, itself
  const sourceOk = (n) => n === 'music_library' || (/^[a-z]+_[a-z_]+$/.test(n) && !T.needsOk(n) && !/^(notes_|ui_|data_)/.test(n) && T.defs().some((d) => d.name === n));

  const get = (row, path) => String(path || '').split('.').reduce((o, k) => (o == null ? undefined : o[k]), row);
  // one comparable value: numbers, m:ss lengths, Camelot keys (wheel order), dates, then text
  function sv(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    const s = String(v).trim();
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    let m = /^(\d+):(\d\d)(?::(\d\d))?$/.exec(s); if (m) return m[3] ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
    m = /^(\d{1,2})([AB])$/i.exec(s); if (m) return +m[1] * 2 + (m[2].toUpperCase() === 'B' ? 1 : 0);
    if (/^\d{4}-\d\d-\d\d/.test(s)) { const d = Date.parse(s); if (!isNaN(d)) return d; }
    m = /^(-?\d+(\.\d+)?)\s*(%|°c|gb|mb|min|h|bpm)?$/i.exec(s); if (m) return Number(m[1]);
    return s.toLowerCase();
  }
  const cmp = (a, b) => { const x = sv(a), y = sv(b); if (x === y) return 0; if (x == null) return 1; if (y == null) return -1; if (typeof x === typeof y) return x < y ? -1 : 1; return typeof x === 'number' ? -1 : 1; };
  function test(row, w) {
    const v = get(row, w.field), val = w.value;
    switch (w.op) {
      case 'empty': return v == null || v === '' || (Array.isArray(v) && !v.length);
      case 'not_empty': return !(v == null || v === '' || (Array.isArray(v) && !v.length));
      case 'contains': return String(Array.isArray(v) ? v.join(' ') : v ?? '').toLowerCase().includes(String(val).toLowerCase());
      case 'not_contains': return !String(Array.isArray(v) ? v.join(' ') : v ?? '').toLowerCase().includes(String(val).toLowerCase());
      case 'starts': return String(v ?? '').toLowerCase().startsWith(String(val).toLowerCase());
      case 'in': return String(val).split(',').map((x) => x.trim().toLowerCase()).includes(String(v ?? '').toLowerCase());
      case 'eq': return v != null && cmp(v, val) === 0;
      case 'ne': return v == null || cmp(v, val) !== 0;
      case 'gt': return v != null && v !== '' && cmp(v, val) > 0;
      case 'gte': return v != null && v !== '' && cmp(v, val) >= 0;
      case 'lt': return v != null && v !== '' && cmp(v, val) < 0;
      case 'lte': return v != null && v !== '' && cmp(v, val) <= 0;
    }
    return true;
  }
  // the rows inside a tool's answer: the answer itself if it is a list, else its biggest list of objects
  function rowsOf(x) {
    if (Array.isArray(x)) return x;
    let best = null;
    const look = (o, d) => { if (!o || typeof o !== 'object' || d > 2) return; for (const v of Object.values(o)) { if (Array.isArray(v) && v.some((r) => r && typeof r === 'object') && (!best || v.length > best.length)) best = v; else if (v && typeof v === 'object' && !Array.isArray(v)) look(v, d + 1); } };
    look(x, 0);
    return best || [];
  }
  function agg(rows, a) {
    const vals = rows.map((r) => get(r, a.field)).filter((v) => v != null && v !== '');
    const nums = vals.map(sv).filter((v) => typeof v === 'number');
    switch (a.fn) {
      case 'count': return a.field ? vals.length : rows.length;
      case 'sum': return Math.round(nums.reduce((s, v) => s + v, 0) * 100) / 100;
      case 'avg': return nums.length ? Math.round((nums.reduce((s, v) => s + v, 0) / nums.length) * 100) / 100 : null;
      case 'min': return vals.length ? vals.reduce((m, v) => (cmp(v, m) < 0 ? v : m)) : null;
      case 'max': return vals.length ? vals.reduce((m, v) => (cmp(v, m) > 0 ? v : m)) : null;
      case 'list': return [...new Set(vals.map(String))].slice(0, 30);
    }
    return null;
  }
  const show = (v) => (v == null ? '' : Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v));

  T.add({
    defs: [{
      name: 'data_query', ok: false,
      description: 'Answer ANY sort / filter / count / group / "top N" / statistics question about HYPERSPACE data without a special tool. Read-only. '
        + 'source_tool: "music_library" (EVERY track: id, title, artist, album, genre, length, bpm, key, camelot, plays, missing) or the name of any read-only HYPERSPACE tool (e.g. todo_show, game_list, sys_top_apps, usb_history, files_router_recent, music_playlists); source_input is that tool\'s input as JSON text ("" = {}). '
        + 'The rows are the tool\'s list. Then: where (all must match; ops eq ne contains not_contains starts gt gte lt lte in(comma list) empty not_empty; numbers, m:ss lengths, dates and Camelot keys compare in the right order), '
        + 'sort (fields in order; Camelot keys sort round the wheel 1A 1B 2A…), group_by (a field, "" = none) with aggregate (count sum avg min max list over a field), fields (which fields to return, [] = all), limit (1-500). '
        + 'show_as: "tracks" lays music rows out as a playable list in the chat, "table" as a table, "none" just returns the data. Look at a source first with a small limit if you do not know its field names.',
      input_schema: K.obj({
        source_tool: K.str('"music_library" or a read-only tool name'),
        source_input: K.str('That tool\'s input as JSON text, or ""'),
        where: { type: 'array', description: 'Filters (all must match)', items: K.obj({ field: K.str('Field name (dots for nested)'), op: K.str('Operator', { enum: OPS }), value: K.str('Value as text ("" for empty / not_empty)') }) },
        sort: { type: 'array', description: 'Sort fields, first wins', items: K.obj({ field: K.str('Field name'), desc: { type: 'boolean', description: 'Biggest / latest / Z first' } }) },
        group_by: K.str('Field to group by, or ""'),
        aggregate: { type: 'array', description: 'With group_by (or alone for one total row)', items: K.obj({ fn: K.str('Function', { enum: AGG }), field: K.str('Field ("" for count of rows)') }) },
        fields: { type: 'array', items: { type: 'string' }, description: 'Fields to keep in each row, [] = all' },
        limit: { type: 'integer', description: 'Most rows to return (1-500)' },
        show_as: K.str('How to show it in the chat', { enum: ['none', 'table', 'tracks'] }),
        title: K.str('Heading for the table / track list, or ""'),
      }),
    }],
    async run(name, input, kit, runTool) {
      input = input || {};
      const src = String(input.source_tool || '').trim();
      if (!sourceOk(src)) throw new Error(`"${src}" can't be used as a source. Use "music_library" or a read-only tool's name (not notes, not one that changes things).`);
      let rows;
      if (src === 'music_library') rows = await T.allTracks();
      else {
        let si = {}; if (String(input.source_input || '').trim()) { try { si = JSON.parse(input.source_input); } catch { throw new Error('source_input is not valid JSON.'); } }
        if (!si || typeof si !== 'object' || Array.isArray(si)) throw new Error('source_input must be a JSON object.');
        const r = await runTool(src, si), txt = r && typeof r === 'object' ? r.text : r;
        let data; try { data = JSON.parse(txt); } catch { throw new Error(`${src} did not give a list (it said: ${String(txt).slice(0, 200)})`); }
        rows = rowsOf(data);
      }
      const n0 = rows.length;
      const where = (Array.isArray(input.where) ? input.where : []).slice(0, 12).filter((w) => w && w.field && OPS.includes(w.op));
      rows = rows.filter((r) => r && typeof r === 'object' && where.every((w) => test(r, w)));
      const sorts = (Array.isArray(input.sort) ? input.sort : []).slice(0, 4).filter((x) => x && x.field);
      if (sorts.length) rows = [...rows].sort((a, b) => { for (const x of sorts) { const c = cmp(get(a, x.field), get(b, x.field)); if (c) return x.desc ? -c : c; } return 0; });
      const aggs = (Array.isArray(input.aggregate) ? input.aggregate : []).slice(0, 6).filter((a) => a && AGG.includes(a.fn));
      const lim = K.clamp(input.limit, 1, 500, 100);
      let out, grouped = false;
      if (String(input.group_by || '').trim() || aggs.length) {
        grouped = true;
        const g = String(input.group_by || '').trim(), m = new Map();
        for (const r of rows) { const k = g ? show(get(r, g)) || '(none)' : 'all'; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
        const as = aggs.length ? aggs : [{ fn: 'count', field: '' }];
        out = [...m].map(([k, rs]) => { const o = g ? { [g]: k } : {}; for (const a of as) o[a.fn + (a.field ? '_' + a.field : '')] = agg(rs, a); return o; });
        if (sorts.length) out.sort((a, b) => { for (const x of sorts) { const c = cmp(a[x.field], b[x.field]); if (c) return x.desc ? -c : c; } return 0; });
        else { const k0 = Object.keys(out[0] || {}).find((k) => k !== g); if (k0) out.sort((a, b) => -cmp(a[k0], b[k0])); }
      } else {
        const keep = (Array.isArray(input.fields) ? input.fields : []).filter(Boolean).slice(0, 20);
        out = keep.length ? rows.map((r) => Object.fromEntries([...(src === 'music_library' && !keep.includes('id') ? ['id'] : []), ...keep].map((f) => [f, get(r, f)]))) : rows;
      }
      const matched = out.length; out = out.slice(0, lim);
      const res = { source: src, rows_in_source: n0, matched, returned: out.length, rows: out };
      const text = K.scrub(K.J(res));
      const title = String(input.title || '').slice(0, 80) || (grouped ? 'Summary' : src === 'music_library' ? 'Songs' : 'Results');
      if (input.show_as === 'tracks' && !grouped && src === 'music_library') {
        const ids = out.map((r) => r.id).filter(Boolean).slice(0, 200);
        if (ids.length) return { text: text + `\n(Shown in the chat as a playable list of ${ids.length} tracks.)`, card: { title, ids } };
      }
      if (input.show_as === 'table' && out.length) {
        const cols = Object.keys(out[0]).filter((c) => c !== 'id' || grouped).slice(0, 8);
        return { text, card: { kind: 'table', title, cols: cols.map((c) => c.replace(/_/g, ' ').toUpperCase()), rows: out.slice(0, 200).map((r) => cols.map((c) => K.scrub(show(r[c])))) } };
      }
      return text;
    },
    describe: () => 'Look through HYPERSPACE data',
  });
})();
